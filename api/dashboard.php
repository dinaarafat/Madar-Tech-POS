<?php

declare(strict_types=1);

// The dashboard: each user gets only the numbers of their own work, chosen
// here by their permissions. A part the user may not see is null.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';
require __DIR__ . '/lib/invoices.php';
require __DIR__ . '/lib/subscriptions.php';

const DASHBOARD_ROWS = 5;

run_action(['view' => ['GET', 'view_dashboard']]);

/** ?period=today|week|month. The week starts on Saturday. */
function view_dashboard(): never
{
    $user = require_login();
    $can = fn (string $code): bool => in_array($code, $user['permissions'], true);
    $period = dashboard_period(is_string($_GET['period'] ?? null) ? $_GET['period'] : 'month');

    $hasInvoices = $can('invoices.cafe.read') || $can('invoices.subscription.read');
    // The cashier reads the stock too, but following it is not the cashier's work.
    $hasStock = $can('reports.inventory');

    if (!$hasInvoices && !$can('purchases.read') && !$hasStock) {
        send_error('ليس لديك صلاحية لهذه العملية.', 403);
    }

    send_ok([
        'period' => $period['name'],
        'revenue' => $hasInvoices ? revenue_part($user, $period, $can('reports.revenue')) : null,
        'purchases' => !$hasInvoices && $can('purchases.read') ? purchases_part($period) : null,
        'subscriptions' => $can('subscriptions.read') || $can('reports.subscriptions') ? subscription_counts() : null,
        'stock' => $hasStock ? stock_part() : null,
        'invoices' => $hasInvoices ? latest_invoices($user) : null,
    ]);
}

/**
 * Dates and times as MySQL reads them. The comparison is with the same stretch
 * of the period before: this month until now, last month until the same day and hour.
 */
function dashboard_period(string $name): array
{
    $now = new DateTimeImmutable();
    $today = $now->setTime(0, 0);

    [$start, $end, $previous] = match ($name) {
        'today' => [$today, $today->modify('+1 day'), $today->modify('-1 day')],
        'week' => (function () use ($today): array {
            $start = $today->modify('-' . ((int) $today->format('w') + 1) % 7 . ' days');
            return [$start, $start->modify('+7 days'), $start->modify('-7 days')];
        })(),
        'month' => (function () use ($today): array {
            $start = $today->modify('first day of this month');
            return [$start, $start->modify('+1 month'), $start->modify('-1 month')];
        })(),
        default => send_error('الفترة غير معروفة.'),
    };

    $days = $start->diff($today)->days;
    // The 31st has no match in a shorter month: the whole of it counts.
    $previousEnd = min($previous->modify("+$days days")->setTime((int) $now->format('H'), (int) $now->format('i')), $start);

    return [
        'name' => $name,
        'start' => $start,
        'end' => $end,
        'today' => $today,
        'hour' => (int) $now->format('G'),
        'previous' => $previous,
        'previous_end' => $previousEnd,
    ];
}

function sql_time(DateTimeImmutable $time): string
{
    return $time->format('Y-m-d H:i:s');
}

/**
 * Paid invoices by the time of payment, after the discount. Everything for the
 * admin and finance; anyone else, the invoices they made.
 */
function revenue_part(array $user, array $period, bool $withCosts): array
{
    [$scope, $params] = invoice_scope($user);
    $isAll = sees_all_invoices($user);
    $from = "FROM invoices AS i WHERE $scope AND i.status = 'paid' AND i.paid_at >= ? AND i.paid_at < ?";
    $span = [...$params, sql_time($period['start']), sql_time($period['end'])];

    $row = db_row(
        "SELECT COUNT(*) AS count, COALESCE(SUM(i.total_amount), 0) AS amount, COALESCE(MAX(i.total_amount), 0) AS largest,
                COALESCE(SUM(i.discount_amount), 0) AS discounts,
                COALESCE(SUM(i.invoice_type = 'cafe'), 0) AS cafe_count,
                COALESCE(SUM(IF(i.invoice_type = 'cafe', i.total_amount, 0)), 0) AS cafe,
                COALESCE(SUM(i.invoice_type = 'subscription'), 0) AS subscription_count,
                COALESCE(SUM(IF(i.invoice_type = 'subscription', i.total_amount, 0)), 0) AS subscription
         $from",
        $span
    );
    $previous = db_query(
        "SELECT COALESCE(SUM(i.total_amount), 0) $from",
        [...$params, sql_time($period['previous']), sql_time($period['previous_end'])]
    )->fetchColumn();

    $unit = $period['name'] === 'today' ? 'HOUR(i.paid_at)' : 'DATE(i.paid_at)';
    $amounts = db_query("SELECT $unit AS slot, SUM(i.total_amount) AS amount $from GROUP BY slot", $span)
        ->fetchAll(PDO::FETCH_KEY_PAIR);

    $costs = null;
    if ($withCosts) {
        $dates = [$period['start']->format('Y-m-d'), $period['end']->format('Y-m-d')];
        $purchases = (float) db_query(
            "SELECT COALESCE(SUM(total_cost), 0) FROM purchases
             WHERE status = 'received' AND purchase_date >= ? AND purchase_date < ?",
            $dates
        )->fetchColumn();
        $expenses = (float) db_query(
            'SELECT COALESCE(SUM(amount), 0) FROM expenses
             WHERE cancelled_at IS NULL AND expense_date >= ? AND expense_date < ?',
            $dates
        )->fetchColumn();
        $costs = [
            'purchases' => $purchases,
            'expenses' => $expenses,
            'net' => round((float) $row['amount'] - $purchases - $expenses, 2),
        ];
    }

    return [
        'is_own' => !$isAll,
        'amount' => (float) $row['amount'],
        'count' => (int) $row['count'],
        'largest' => (float) $row['largest'],
        'discounts' => (float) $row['discounts'],
        'sources' => $isAll ? [
            ['name' => 'الاشتراكات', 'amount' => (float) $row['subscription'], 'count' => (int) $row['subscription_count']],
            ['name' => 'الكافيه', 'amount' => (float) $row['cafe'], 'count' => (int) $row['cafe_count']],
        ] : null,
        'costs' => $costs,
        'previous' => (float) $previous,
        'chart' => $period['name'] === 'today' ? hours_chart($amounts, $period['hour']) : days_chart($amounts, $period),
    ];
}

/** Received purchases by their date, with what is still owed. */
function purchases_part(array $period): array
{
    $sum = fn (DateTimeImmutable $from, DateTimeImmutable $to): array => db_row(
        "SELECT COUNT(*) AS count, COALESCE(SUM(total_cost), 0) AS amount, COUNT(DISTINCT supplier_id) AS suppliers,
                COALESCE(SUM(IF(payment_status = 'due', total_cost, 0)), 0) AS due
         FROM purchases WHERE status = 'received' AND purchase_date BETWEEN ? AND ?",
        [$from->format('Y-m-d'), $to->format('Y-m-d')]
    );
    $row = $sum($period['start'], $period['today']);
    $days = $period['start']->diff($period['today'])->days;
    $previousEnd = min($period['previous']->modify("+$days days"), $period['start']->modify('-1 day'));

    // A purchase has a date and no hour: today is shown at the end of its last seven days.
    $chart = $period['name'] === 'today'
        ? ['start' => $period['today']->modify('-6 days'), 'end' => $period['end']] + $period
        : $period;
    $amounts = db_query(
        "SELECT purchase_date, SUM(total_cost) FROM purchases
         WHERE status = 'received' AND purchase_date >= ? AND purchase_date < ? GROUP BY purchase_date",
        [$chart['start']->format('Y-m-d'), $chart['end']->format('Y-m-d')]
    )->fetchAll(PDO::FETCH_KEY_PAIR);

    $allDue = db_row(
        "SELECT COUNT(*) AS count, COALESCE(SUM(total_cost), 0) AS amount
         FROM purchases WHERE status = 'received' AND payment_status = 'due'"
    );

    return [
        'amount' => (float) $row['amount'],
        'count' => (int) $row['count'],
        'suppliers' => (int) $row['suppliers'],
        'due' => (float) $row['due'],
        'all_due' => ['count' => (int) $allDue['count'], 'amount' => (float) $allDue['amount']],
        'previous' => (float) $sum($period['previous'], $previousEnd)['amount'],
        'chart' => days_chart($amounts, $chart),
    ];
}

/** From 8 in the morning, or the first sale when it was earlier, to now. */
function hours_chart(array $amounts, int $hour): array
{
    $first = min([8, $hour, ...array_keys($amounts)]);
    $last = max([18, $hour, ...array_keys($amounts)]);
    $points = [];
    for ($slot = $first; $slot <= $last; $slot++) {
        $points[] = ['at' => $slot, 'amount' => (float) ($amounts[$slot] ?? 0)];
    }
    return ['unit' => 'hour', 'current' => $hour - $first, 'points' => $points];
}

function days_chart(array $amounts, array $period): array
{
    $points = [];
    for ($day = $period['start']; $day < $period['end']; $day = $day->modify('+1 day')) {
        $date = $day->format('Y-m-d');
        $points[] = ['at' => $date, 'amount' => (float) ($amounts[$date] ?? 0)];
    }
    return ['unit' => 'day', 'current' => $period['start']->diff($period['today'])->days, 'points' => $points];
}

function stock_part(): array
{
    $counts = db_row(
        'SELECT COUNT(*) AS total, COALESCE(SUM(s.quantity_on_hand = 0), 0) AS out_of_stock,
                COALESCE(SUM(s.quantity_on_hand > 0 AND s.quantity_on_hand <= p.reorder_level), 0) AS low
         FROM products AS p JOIN product_stock AS s ON s.product_id = p.id
         WHERE p.is_active = TRUE AND ' . TRACKED_SQL
    );
    $alerts = db_query(
        PRODUCT_SQL . ' WHERE ' . STOCK_ALERT_SQL . ' ORDER BY s.quantity_on_hand, p.id LIMIT ' . DASHBOARD_ROWS
    )->fetchAll();
    $movements = db_query(MOVEMENT_SQL . ' ORDER BY m.id DESC LIMIT ' . DASHBOARD_ROWS)->fetchAll();

    return [
        'total' => (int) $counts['total'],
        'alerts' => (int) $counts['out_of_stock'] + (int) $counts['low'],
        'out' => (int) $counts['out_of_stock'],
        'items' => array_map(product_view(...), $alerts),
        'movements' => array_map(movement_view(...), $movements),
    ];
}

function latest_invoices(array $user): array
{
    [$scope, $params] = invoice_scope($user);
    return invoice_views(
        db_query(INVOICE_SQL . " WHERE $scope ORDER BY i.id DESC LIMIT " . DASHBOARD_ROWS, $params)->fetchAll()
    );
}
