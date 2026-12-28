<?php

declare(strict_types=1);

// The eight reports. Each one is the same shape, so the screen, the Excel file
// and the printed page are all made from it:
//   totals:   [{label, value, type, note}]
//   sections: [{title, note, columns: [{title, type}], rows: [[...], ...]}]
// Column types: text, date, time, money, number, percent, status.
//
// Sales are dated by their payment and counted after the discount; a cancelled
// invoice is listed and never counted, so cancelling an old one lowers its own
// day. Purchases count once received, paid or due, by their date.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';
require __DIR__ . '/lib/customers.php';
require __DIR__ . '/lib/purchases.php';
require __DIR__ . '/lib/subscriptions.php';

/** name => [permission, handler]. */
const REPORTS = [
    'sales' => ['reports.sales', 'sales_report'],
    'revenue' => ['reports.revenue', 'revenue_report'],
    'subscriptions' => ['reports.subscriptions', 'subscriptions_report'],
    'payments' => ['reports.payments', 'payments_report'],
    'purchases' => ['reports.purchases', 'purchases_report'],
    'expenses' => ['reports.expenses', 'expenses_report'],
    'stock' => ['reports.inventory', 'stock_report'],
    'staff' => ['reports.employee_operations', 'staff_report'],
];

const MAX_REPORT_DAYS = 366;
const MAX_REPORT_ROWS = 20000;

const PAID_IN_PERIOD = "i.status = 'paid' AND i.paid_at >= ? AND i.paid_at < ? + INTERVAL 1 DAY";
/** Cancelled invoices too: they keep the time of their payment. */
const SOLD_IN_PERIOD = "i.status IN ('paid', 'cancelled') AND i.paid_at >= ? AND i.paid_at < ? + INTERVAL 1 DAY";
const MINUTE_SQL = "'%Y-%m-%d %H:%i'";

run_action([
    'view' => ['GET', 'view_report'],
    'export' => ['GET', 'export_report'],
]);

/** ?report=&from=&to= (dates, both included). */
function view_report(): never
{
    send_ok(build_report());
}

/** The same report, for an Excel file or a printed page. */
function export_report(): never
{
    require_permission('reports.export');
    send_ok(build_report());
}

function build_report(): array
{
    require_login();
    [$permission, $handler] = REPORTS[query_text('report')] ?? send_error('التقرير غير معروف.', 404);
    require_permission($permission);

    $from = query_date('from') ?? send_error('اختر تاريخ البداية.');
    $to = query_date('to') ?? send_error('اختر تاريخ النهاية.');
    if ($from > $to) {
        send_error('تاريخ البداية بعد تاريخ النهاية.');
    }
    if ((new DateTimeImmutable($from))->diff(new DateTimeImmutable($to))->days >= MAX_REPORT_DAYS) {
        send_error('اختر فترة لا تزيد على سنة.');
    }

    return ['report' => query_text('report'), 'from' => $from, 'to' => $to] + $handler($from, $to);
}

// ---------------------------------------------------------------------
// The shape
// ---------------------------------------------------------------------

function total(string $label, float|int $value, string $type = 'money', string $note = ''): array
{
    return ['label' => $label, 'value' => $value, 'type' => $type, 'note' => $note];
}

/** $columns: title => type, in the order of the values of each row. */
function section(string $title, array $columns, array $rows, string $note = ''): array
{
    $types = array_values($columns);
    $rows = array_map(fn (array $row): array => array_map(
        fn (mixed $value, string $type): mixed => match (true) {
            $value === null => null,
            in_array($type, ['money', 'percent'], true) => round((float) $value, 2),
            $type === 'number' => round((float) $value, 3),
            default => (string) $value,
        },
        array_values($row),
        $types
    ), $rows);

    return [
        'title' => $title,
        'note' => $note,
        'columns' => array_map(fn (string $name, string $type): array => ['title' => $name, 'type' => $type],
            array_keys($columns), $types),
        'rows' => $rows,
    ];
}

function report_rows(string $sql, array $params): array
{
    $rows = db_query($sql . ' LIMIT ' . (MAX_REPORT_ROWS + 1), $params)->fetchAll(PDO::FETCH_NUM);
    if (count($rows) > MAX_REPORT_ROWS) {
        send_error('السجلات في هذه الفترة كثيرة جداً. اختر فترة أقصر.');
    }
    return $rows;
}

/** Adds each row's share of the sum of one column, in percent. */
function with_share(array $rows, int $column): array
{
    $sum = array_sum(array_map(floatval(...), array_column($rows, $column)));
    return array_map(fn (array $row): array => [...$row, $sum > 0 ? $row[$column] / $sum * 100 : 0], $rows);
}

// ---------------------------------------------------------------------
// Sales, with the discounts
// ---------------------------------------------------------------------

function sales_report(string $from, string $to): array
{
    $span = [$from, $to];
    $sum = db_row(
        "SELECT COALESCE(SUM(i.status = 'paid'), 0) AS count,
                COALESCE(SUM(IF(i.status = 'paid', i.subtotal_amount, 0)), 0) AS subtotal,
                COALESCE(SUM(IF(i.status = 'paid', i.discount_amount, 0)), 0) AS discounts,
                COALESCE(SUM(i.status = 'paid' AND i.discount_amount > 0), 0) AS discounted,
                COALESCE(SUM(IF(i.status = 'paid', i.total_amount, 0)), 0) AS total,
                COALESCE(SUM(i.status = 'cancelled'), 0) AS cancelled,
                COALESCE(SUM(IF(i.status = 'cancelled', i.total_amount, 0)), 0) AS cancelled_amount
         FROM invoices AS i WHERE " . SOLD_IN_PERIOD,
        $span
    );

    // A long invoice would be cut at 1024 bytes.
    db_query('SET SESSION group_concat_max_len = 100000');

    return [
        'totals' => [
            total('صافي المبيعات', (float) $sum['total'], 'money', 'بعد الخصم'),
            total('قبل الخصم', (float) $sum['subtotal']),
            total('الخصومات', (float) $sum['discounts'], 'money', "على {$sum['discounted']} من الفواتير"),
            total('الفواتير المدفوعة', (int) $sum['count'], 'number'),
            total('الفواتير الملغاة', (int) $sum['cancelled'], 'number', 'قيمتها ' . format_quantity((float) $sum['cancelled_amount']) . ' ₪، غير محسوبة'),
        ],
        'sections' => [
            section('الأصناف المباعة', ['الصنف' => 'text', 'التصنيف' => 'text', 'الكمية' => 'number', 'المبلغ قبل الخصم' => 'money'], report_rows(
                "SELECT MAX(COALESCE(p.name, pl.name)), IF(l.plan_id IS NOT NULL, 'الاشتراكات', COALESCE(MAX(c.name), 'بلا تصنيف')),
                        SUM(l.quantity) AS quantity, SUM(l.line_total) AS amount
                 FROM invoices AS i
                 JOIN invoice_lines AS l ON l.invoice_id = i.id
                 LEFT JOIN products AS p ON p.id = l.product_id
                 LEFT JOIN product_categories AS c ON c.id = p.category_id
                 LEFT JOIN subscription_plans AS pl ON pl.id = l.plan_id
                 WHERE " . PAID_IN_PERIOD . '
                 GROUP BY l.product_id, l.plan_id ORDER BY quantity DESC, amount DESC',
                $span
            ), 'الأكثر مبيعاً أولاً'),
            section('الخصومات حسب الموظف', ['من أعطى الخصم' => 'text', 'عدد الفواتير' => 'number', 'مجموع الخصم' => 'money'], report_rows(
                'SELECT u.full_name, COUNT(*), SUM(i.discount_amount) AS amount
                 FROM invoices AS i JOIN users AS u ON u.id = i.discount_by
                 WHERE i.discount_amount > 0 AND ' . PAID_IN_PERIOD . ' GROUP BY u.id ORDER BY amount DESC',
                $span
            )),
            section('أسباب الخصم', ['السبب' => 'text', 'عدد الفواتير' => 'number', 'مجموع الخصم' => 'money'], report_rows(
                'SELECT MAX(TRIM(i.discount_reason)), COUNT(*), SUM(i.discount_amount) AS amount
                 FROM invoices AS i
                 WHERE i.discount_amount > 0 AND ' . PAID_IN_PERIOD . ' GROUP BY TRIM(i.discount_reason) ORDER BY amount DESC',
                $span
            )),
            section('فواتير عليها خصم', [
                'الفاتورة' => 'text', 'التاريخ' => 'time', 'العميل' => 'text', 'من أعطى الخصم' => 'text', 'السبب' => 'text',
                'قبل الخصم' => 'money', 'الخصم' => 'money', 'الإجمالي' => 'money',
            ], report_rows(
                'SELECT i.invoice_no, DATE_FORMAT(i.paid_at, ' . MINUTE_SQL . '), c.full_name, u.full_name, i.discount_reason,
                        i.subtotal_amount, i.discount_amount, i.total_amount
                 FROM invoices AS i
                 JOIN customers AS c ON c.id = i.customer_id
                 JOIN users AS u ON u.id = i.discount_by
                 WHERE i.discount_amount > 0 AND ' . PAID_IN_PERIOD . ' ORDER BY i.paid_at DESC, i.id DESC',
                $span
            )),
            section('الفواتير', [
                'الفاتورة' => 'text', 'التاريخ' => 'time', 'النوع' => 'text', 'العميل' => 'text', 'الأصناف' => 'text',
                'الدفع' => 'text', 'الموظف' => 'text', 'قبل الخصم' => 'money', 'الخصم' => 'money', 'الإجمالي' => 'money', 'الحالة' => 'status',
            ], report_rows(
                "SELECT i.invoice_no, DATE_FORMAT(i.paid_at, " . MINUTE_SQL . "), IF(i.invoice_type = 'cafe', 'كافيه', 'اشتراك'), c.full_name,
                        (SELECT GROUP_CONCAT(CONCAT(l.item_name_snapshot, ' × ', CAST(l.quantity AS DOUBLE)) ORDER BY l.id SEPARATOR '، ')
                         FROM invoice_lines AS l WHERE l.invoice_id = i.id),
                        m.display_name, u.full_name, i.subtotal_amount, i.discount_amount, i.total_amount,
                        IF(i.status = 'paid', 'مدفوعة', 'ملغاة')
                 FROM invoices AS i
                 JOIN customers AS c ON c.id = i.customer_id
                 JOIN users AS u ON u.id = i.created_by
                 LEFT JOIN payments AS p ON p.confirmed_invoice_id = i.id
                 LEFT JOIN payment_methods AS m ON m.id = p.payment_method_id
                 WHERE " . SOLD_IN_PERIOD . ' ORDER BY i.paid_at DESC, i.id DESC',
                $span
            ), 'الملغاة تظهر ولا تُحسب في المجاميع'),
        ],
    ];
}

// ---------------------------------------------------------------------
// Revenue, and what is left of it
// ---------------------------------------------------------------------

function revenue_report(string $from, string $to): array
{
    $span = [$from, $to];
    $days = [];
    $add = function (string $sql, int $place) use (&$days, $span): void {
        foreach (db_query($sql, $span)->fetchAll(PDO::FETCH_NUM) as [$day, $amount]) {
            $days[$day] ??= [$day, 0.0, 0.0, 0.0, 0.0];
            $days[$day][$place] = (float) $amount;
        }
    };
    foreach (['cafe' => 1, 'subscription' => 2] as $type => $place) {
        $add("SELECT DATE(i.paid_at) AS day, SUM(i.total_amount) FROM invoices AS i
              WHERE i.invoice_type = '$type' AND " . PAID_IN_PERIOD . ' GROUP BY day', $place);
    }
    $add("SELECT purchase_date, SUM(total_cost) FROM purchases
          WHERE status = 'received' AND purchase_date BETWEEN ? AND ? GROUP BY purchase_date", 3);
    $add('SELECT expense_date, SUM(amount) FROM expenses
          WHERE cancelled_at IS NULL AND expense_date BETWEEN ? AND ? GROUP BY expense_date', 4);
    ksort($days);

    [$cafe, $subscriptions, $purchases, $expenses] = array_map(
        fn (int $place): float => round(array_sum(array_column($days, $place)), 2),
        [1, 2, 3, 4]
    );
    $revenue = round($cafe + $subscriptions, 2);

    $length = (new DateTimeImmutable($from))->diff(new DateTimeImmutable($to))->days + 1;
    $previous = (float) db_query(
        'SELECT COALESCE(SUM(i.total_amount), 0) FROM invoices AS i WHERE ' . PAID_IN_PERIOD,
        [date('Y-m-d', strtotime("$from -$length days")), date('Y-m-d', strtotime("$from -1 day"))]
    )->fetchColumn();

    return [
        'totals' => [
            total('الإيرادات', $revenue, 'money', 'بعد الخصم'),
            total('الكافيه', $cafe),
            total('الاشتراكات', $subscriptions),
            total('المشتريات', $purchases, 'money', 'ومنها الآجلة'),
            total('المصروفات', $expenses),
            total('الصافي التقديري', round($revenue - $purchases - $expenses, 2), 'money', 'الإيرادات ناقص المشتريات والمصروفات'),
        ],
        'previous' => $previous,
        'chart' => array_values(array_map(
            fn (array $day): array => ['date' => $day[0], 'amount' => round($day[1] + $day[2], 2)],
            $days
        )),
        'sections' => [
            section('مصادر الإيرادات', ['المصدر' => 'text', 'المبلغ' => 'money', 'النسبة' => 'percent'],
                with_share(revenue_sources($span, $revenue), 1), 'بعد توزيع الخصم على أصناف الفاتورة'),
            section('حسب اليوم', [
                'اليوم' => 'date', 'الكافيه' => 'money', 'الاشتراكات' => 'money', 'الإيرادات' => 'money',
                'المشتريات' => 'money', 'المصروفات' => 'money', 'الصافي' => 'money',
            ], array_map(fn (array $day): array => [
                $day[0], $day[1], $day[2], $day[1] + $day[2], $day[3], $day[4], $day[1] + $day[2] - $day[3] - $day[4],
            ], array_reverse(array_values($days))), 'الأيام التي فيها حركة فقط'),
        ],
    ];
}

/** [[source, amount], ...]: the subscriptions, then each product category. Adds up to $revenue exactly. */
function revenue_sources(array $span, float $revenue): array
{
    $rows = db_query(
        "SELECT IF(l.plan_id IS NOT NULL, 'الاشتراكات', COALESCE(c.name, 'بلا تصنيف')) AS source,
                SUM(IF(i.subtotal_amount = 0, 0, l.line_total * i.total_amount / i.subtotal_amount)) AS amount
         FROM invoices AS i
         JOIN invoice_lines AS l ON l.invoice_id = i.id
         LEFT JOIN products AS p ON p.id = l.product_id
         LEFT JOIN product_categories AS c ON c.id = p.category_id
         WHERE " . PAID_IN_PERIOD . ' GROUP BY source ORDER BY amount DESC',
        $span
    )->fetchAll(PDO::FETCH_NUM);

    $rows = array_map(fn (array $row): array => [$row[0], round((float) $row[1], 2)], $rows);
    if ($rows) {
        // Sharing a discount leaves an agora here or there: it goes to the largest source.
        $rows[0][1] = round($rows[0][1] + $revenue - array_sum(array_column($rows, 1)), 2);
    }
    return $rows;
}

// ---------------------------------------------------------------------
// Subscriptions: never the internet sign-ins
// ---------------------------------------------------------------------

function subscriptions_report(string $from, string $to): array
{
    $span = [$from, $to];
    $tables = 'FROM subscriptions AS s
         JOIN subscription_plans AS pl ON pl.id = s.plan_id
         JOIN invoice_lines AS il ON il.id = s.invoice_line_id
         JOIN invoices AS i ON i.id = il.invoice_id';
    $sum = db_row(
        "SELECT COALESCE(SUM(i.status = 'paid' AND s.renewal_of_id IS NULL), 0) AS fresh,
                COALESCE(SUM(i.status = 'paid' AND s.renewal_of_id IS NOT NULL), 0) AS renewed,
                COALESCE(SUM(IF(i.status = 'paid', s.card_count, 0)), 0) AS cards,
                COALESCE(SUM(IF(i.status = 'paid', i.total_amount, 0)), 0) AS amount,
                COALESCE(SUM(i.status = 'cancelled'), 0) AS cancelled
         $tables WHERE " . SOLD_IN_PERIOD,
        $span
    );
    $states = "CASE " . SUBSCRIPTION_STATUS_SQL . " WHEN 'voided' THEN 'لاغٍ' WHEN 'expired' THEN 'منتهٍ'
                    WHEN 'soon' THEN 'ينتهي قريباً' ELSE 'فعّال' END";

    return [
        'totals' => [
            total('إيراد الاشتراكات', (float) $sum['amount'], 'money', 'بعد الخصم'),
            total('اشتراكات جديدة', (int) $sum['fresh'], 'number'),
            total('تجديدات', (int) $sum['renewed'], 'number'),
            total('البطاقات', (int) $sum['cards'], 'number'),
            total('الملغاة', (int) $sum['cancelled'], 'number', 'غير محسوبة'),
        ],
        'sections' => [
            section('حسب الخطة', [
                'الخطة' => 'text', 'جديد' => 'number', 'تجديد' => 'number', 'البطاقات' => 'number', 'المبلغ' => 'money', 'النسبة' => 'percent',
            ], with_share(report_rows(
                "SELECT pl.name, SUM(s.renewal_of_id IS NULL), SUM(s.renewal_of_id IS NOT NULL), SUM(s.card_count), SUM(i.total_amount)
                 $tables WHERE " . PAID_IN_PERIOD . ' GROUP BY pl.id ORDER BY pl.sort_order, pl.id',
                $span
            ), 4)),
            section('الاشتراكات المباعة', [
                'الفاتورة' => 'text', 'التاريخ' => 'time', 'العميل' => 'text', 'الخطة' => 'text', 'النوع' => 'text', 'البطاقات' => 'number',
                'من' => 'date', 'إلى' => 'date', 'الموظف' => 'text', 'المبلغ' => 'money', 'الحالة اليوم' => 'status',
            ], report_rows(
                'SELECT i.invoice_no, DATE_FORMAT(i.paid_at, ' . MINUTE_SQL . "), c.full_name, pl.name,
                        IF(s.renewal_of_id IS NULL, 'جديد', 'تجديد'), s.card_count, s.starts_on, s.ends_on, u.full_name, i.total_amount, $states
                 $tables
                 JOIN customers AS c ON c.id = s.customer_id
                 JOIN users AS u ON u.id = i.created_by
                 WHERE " . SOLD_IN_PERIOD . ' ORDER BY i.paid_at DESC, i.id DESC',
                $span
            ), 'اللاغي يظهر ولا يُحسب في المجاميع'),
        ],
    ];
}

// ---------------------------------------------------------------------
// Payments by method
// ---------------------------------------------------------------------

function payments_report(string $from, string $to): array
{
    $span = [$from, $to];
    $tables = 'FROM invoices AS i
         JOIN payments AS p ON p.confirmed_invoice_id = i.id
         JOIN payment_methods AS m ON m.id = p.payment_method_id';
    $methods = report_rows(
        "SELECT m.display_name, COUNT(*), SUM(IF(i.invoice_type = 'cafe', p.amount, 0)),
                SUM(IF(i.invoice_type = 'subscription', p.amount, 0)), SUM(p.amount) AS amount
         $tables WHERE " . PAID_IN_PERIOD . ' GROUP BY m.id ORDER BY amount DESC',
        $span
    );

    return [
        'totals' => [
            total('مجموع المدفوعات', round(array_sum(array_column($methods, 4)), 2), 'money', 'من العملاء، بعد الخصم'),
            total('عدد المدفوعات', (int) array_sum(array_column($methods, 1)), 'number'),
            ...array_map(fn (array $row): array => total($row[0], (float) $row[4], 'money', "{$row[1]} من المدفوعات"), $methods),
        ],
        'sections' => [
            section('حسب وسيلة الدفع', [
                'وسيلة الدفع' => 'text', 'العدد' => 'number', 'الكافيه' => 'money', 'الاشتراكات' => 'money', 'المجموع' => 'money', 'النسبة' => 'percent',
            ], with_share($methods, 4)),
            section('المدفوعات', [
                'وسيلة الدفع' => 'text', 'الفاتورة' => 'text', 'التاريخ' => 'time', 'العميل' => 'text', 'الموظف' => 'text', 'المبلغ' => 'money',
            ], report_rows(
                'SELECT m.display_name, i.invoice_no, DATE_FORMAT(i.paid_at, ' . MINUTE_SQL . "), c.full_name, u.full_name, p.amount
                 $tables
                 JOIN customers AS c ON c.id = i.customer_id
                 JOIN users AS u ON u.id = p.confirmed_by
                 WHERE " . PAID_IN_PERIOD . ' ORDER BY m.sort_order, m.id, i.paid_at DESC, i.id DESC',
                $span
            ), 'بدون الفواتير الملغاة'),
        ],
    ];
}

// ---------------------------------------------------------------------
// Purchases and expenses
// ---------------------------------------------------------------------

function purchases_report(string $from, string $to): array
{
    $span = [$from, $to];
    $received = "p.status = 'received' AND p.purchase_date BETWEEN ? AND ?";
    $sum = db_row(
        "SELECT COALESCE(SUM(status = 'received'), 0) AS count, COALESCE(SUM(status = 'cancelled'), 0) AS cancelled,
                COALESCE(SUM(IF(status = 'received', total_cost, 0)), 0) AS amount,
                COALESCE(SUM(IF(status = 'received' AND payment_status = 'due', total_cost, 0)), 0) AS due
         FROM purchases WHERE status IN ('received', 'cancelled') AND purchase_date BETWEEN ? AND ?",
        $span
    );

    return [
        'totals' => [
            total('مجموع المشتريات', (float) $sum['amount']),
            total('المدفوع منها', round((float) $sum['amount'] - (float) $sum['due'], 2)),
            total('الآجل منها', (float) $sum['due'], 'money', 'لم يُدفع بعد'),
            total('فواتير الشراء', (int) $sum['count'], 'number'),
            total('الملغاة', (int) $sum['cancelled'], 'number', 'غير محسوبة'),
        ],
        'sections' => [
            section('حسب المورد', ['المورد' => 'text', 'الفواتير' => 'number', 'المجموع' => 'money', 'الآجل' => 'money', 'النسبة' => 'percent'],
                supplier_rows($received, $span)),
            section('حسب الصنف', ['الصنف' => 'text', 'الوحدة' => 'text', 'الكمية' => 'number', 'متوسط التكلفة' => 'money', 'المجموع' => 'money'], report_rows(
                "SELECT pr.name, pr.unit_name, SUM(l.quantity), SUM(l.line_total) / SUM(l.quantity), SUM(l.line_total) AS amount
                 FROM purchases AS p
                 JOIN purchase_lines AS l ON l.purchase_id = p.id
                 JOIN products AS pr ON pr.id = l.product_id
                 WHERE $received GROUP BY pr.id ORDER BY amount DESC",
                $span
            )),
            section('بنود فواتير الشراء', [
                'الفاتورة' => 'text', 'التاريخ' => 'date', 'المورد' => 'text', 'فاتورة المورد' => 'text', 'الصنف' => 'text',
                'الكمية' => 'number', 'تكلفة الوحدة' => 'money', 'المبلغ' => 'money', 'الموظف' => 'text', 'الحالة' => 'status',
            ], report_rows(
                "SELECT p.purchase_no, p.purchase_date, s.name, p.supplier_reference, pr.name, l.quantity, l.unit_cost, l.line_total, u.full_name,
                        CASE WHEN p.status = 'cancelled' THEN 'ملغاة' WHEN p.payment_status = 'due' THEN 'آجلة' ELSE 'مدفوعة' END
                 FROM purchases AS p
                 JOIN suppliers AS s ON s.id = p.supplier_id
                 JOIN users AS u ON u.id = p.created_by
                 JOIN purchase_lines AS l ON l.purchase_id = p.id
                 JOIN products AS pr ON pr.id = l.product_id
                 WHERE p.status IN ('received', 'cancelled') AND p.purchase_date BETWEEN ? AND ?
                 ORDER BY p.purchase_date DESC, p.id DESC, l.id",
                $span
            ), 'الملغاة تظهر ولا تُحسب في المجاميع'),
        ],
    ];
}

/** [[supplier, invoices, amount, due, share], ...] */
function supplier_rows(string $received, array $span): array
{
    return with_share(report_rows(
        "SELECT s.name, COUNT(*), SUM(p.total_cost) AS amount, SUM(IF(p.payment_status = 'due', p.total_cost, 0))
         FROM purchases AS p JOIN suppliers AS s ON s.id = p.supplier_id
         WHERE $received GROUP BY s.id ORDER BY amount DESC",
        $span
    ), 2);
}

function expenses_report(string $from, string $to): array
{
    $span = [$from, $to];
    $sum = db_row(
        'SELECT COALESCE(SUM(cancelled_at IS NULL), 0) AS count, COALESCE(SUM(IF(cancelled_at IS NULL, amount, 0)), 0) AS amount,
                COALESCE(SUM(IF(cancelled_at IS NULL AND is_recurring, amount, 0)), 0) AS recurring,
                COALESCE(SUM(cancelled_at IS NOT NULL), 0) AS cancelled
         FROM expenses WHERE expense_date BETWEEN ? AND ?',
        $span
    );

    return [
        'totals' => [
            total('مجموع المصروفات', (float) $sum['amount']),
            total('الثابتة الشهرية منها', (float) $sum['recurring']),
            total('عدد المصروفات', (int) $sum['count'], 'number'),
            total('الملغاة', (int) $sum['cancelled'], 'number', 'غير محسوبة'),
        ],
        'sections' => [
            section('حسب التصنيف', ['التصنيف' => 'text', 'العدد' => 'number', 'المجموع' => 'money', 'النسبة' => 'percent'], with_share(report_rows(
                'SELECT c.name, COUNT(*), SUM(e.amount) AS amount
                 FROM expenses AS e JOIN expense_categories AS c ON c.id = e.category_id
                 WHERE e.cancelled_at IS NULL AND e.expense_date BETWEEN ? AND ? GROUP BY c.id ORDER BY amount DESC',
                $span
            ), 2)),
            section('المصروفات', [
                'التاريخ' => 'date', 'المصروف' => 'text', 'التصنيف' => 'text', 'الدفع' => 'text', 'ثابت شهري' => 'text',
                'الموظف' => 'text', 'ملاحظات' => 'text', 'المبلغ' => 'money', 'الحالة' => 'status',
            ], report_rows(
                "SELECT e.expense_date, e.title, c.name, m.display_name, IF(e.is_recurring, 'نعم', 'لا'), u.full_name,
                        IF(e.cancelled_at IS NULL, e.notes, CONCAT('سبب الإلغاء: ', e.cancel_reason)), e.amount,
                        IF(e.cancelled_at IS NULL, 'محسوب', 'ملغى')
                 FROM expenses AS e
                 JOIN expense_categories AS c ON c.id = e.category_id
                 JOIN payment_methods AS m ON m.id = e.payment_method_id
                 JOIN users AS u ON u.id = e.created_by
                 WHERE e.expense_date BETWEEN ? AND ? ORDER BY e.expense_date DESC, e.id DESC",
                $span
            ), 'الملغى يظهر ولا يُحسب في المجاميع'),
        ],
    ];
}

// ---------------------------------------------------------------------
// Stock movement
// ---------------------------------------------------------------------

function stock_report(string $from, string $to): array
{
    $moves = 'SELECT m.product_id, m.movement_type AS type, m.quantity_delta AS delta, '
        . MOVEMENT_DATE_SQL . ' AS moved_on ' . MOVEMENT_FROM_SQL;
    $moved = fn (string $types): string => "SUM(IF(x.moved_on >= ? AND x.type IN ($types), x.delta, 0))";

    // Opening + every movement of the period = closing, for each product.
    $products = report_rows(
        "SELECT p.name, p.unit_name, SUM(IF(x.moved_on < ?, x.delta, 0)),
                {$moved("'purchase', 'purchase_cancellation'")}, {$moved("'sale', 'sale_cancellation'")},
                {$moved("'internal_consumption'")}, {$moved("'damaged'")}, {$moved("'stock_count'")}, SUM(x.delta)
         FROM ($moves) AS x JOIN products AS p ON p.id = x.product_id
         WHERE x.moved_on <= ?
         GROUP BY p.id HAVING SUM(x.moved_on >= ?) > 0 ORDER BY p.name, p.id",
        [...array_fill(0, 6, $from), $to, $from]
    );
    $movements = report_rows(
        "SELECT x.moved_on, x.product, x.kind, x.delta, x.unit, x.balance, x.employee, x.notes FROM (
           SELECT m.id, " . MOVEMENT_DATE_SQL . " AS moved_on, p.name AS product, p.unit_name AS unit, u.full_name AS employee,
                  CASE m.movement_type WHEN 'purchase' THEN 'شراء' WHEN 'purchase_cancellation' THEN 'إلغاء شراء' WHEN 'sale' THEN 'بيع'
                    WHEN 'sale_cancellation' THEN 'إلغاء بيع' WHEN 'internal_consumption' THEN 'استهلاك داخلي'
                    WHEN 'damaged' THEN 'تالف' ELSE 'جرد وتسوية' END AS kind,
                  m.quantity_delta AS delta, SUM(m.quantity_delta) OVER (PARTITION BY m.product_id ORDER BY m.id) AS balance,
                  " . MOVEMENT_NOTES_SQL . ' AS notes ' . MOVEMENT_FROM_SQL . '
         ) AS x WHERE x.moved_on BETWEEN ? AND ? ORDER BY x.moved_on DESC, x.id DESC',
        [$from, $to]
    );
    $alerts = (int) db_query(
        'SELECT COUNT(*) FROM products AS p JOIN product_stock AS s ON s.product_id = p.id WHERE ' . STOCK_ALERT_SQL
    )->fetchColumn();

    return [
        'totals' => [
            total('الحركات', count($movements), 'number'),
            total('أصناف تحركت', count($products), 'number'),
            total('تنبيهات المخزون الآن', $alerts, 'number', 'نافد أو عند الحد الأدنى'),
        ],
        'sections' => [
            section('ملخص الأصناف', [
                'الصنف' => 'text', 'الوحدة' => 'text', 'أول الفترة' => 'number', 'الشراء' => 'number', 'البيع' => 'number',
                'الاستهلاك' => 'number', 'التالف' => 'number', 'الجرد' => 'number', 'آخر الفترة' => 'number',
            ], $products, 'الشراء والبيع بعد طرح ما أُلغي'),
            section('الحركات', [
                'التاريخ' => 'date', 'الصنف' => 'text', 'الحركة' => 'text', 'الكمية' => 'number', 'الوحدة' => 'text',
                'الرصيد بعدها' => 'number', 'الموظف' => 'text', 'ملاحظات' => 'text',
            ], $movements),
        ],
    ];
}

// ---------------------------------------------------------------------
// Employees: from the invoices, purchases, expenses and stock themselves, by
// the time of recording. The audit log is for the admin only.
// ---------------------------------------------------------------------

function staff_report(string $from, string $to): array
{
    // Each: the time, the user, the operation, the details, the amount; FROM and WHERE.
    $parts = [
        ['i.created_at', 'i.created_by', "IF(i.invoice_type = 'cafe', 'بيع كافيه', 'بيع اشتراك')",
            "IF(i.status = 'cancelled', CONCAT(i.invoice_no, '، أُلغيت لاحقاً'), i.invoice_no)", "IF(i.status = 'paid', i.total_amount, 0)",
            "invoices AS i WHERE i.status IN ('paid', 'cancelled')"],
        ['i.created_at', 'i.discount_by', "'خصم'", "CONCAT(i.invoice_no, '، ', i.discount_reason)", 'i.discount_amount',
            "invoices AS i WHERE i.status = 'paid' AND i.discount_amount > 0"],
        ['i.cancelled_at', 'i.cancelled_by', "'إلغاء فاتورة'", "CONCAT(i.invoice_no, '، ', i.cancel_reason)", 'i.total_amount',
            "invoices AS i WHERE i.status = 'cancelled'"],
        ['p.created_at', 'p.created_by', "'تسجيل شراء'",
            "CONCAT(p.purchase_no, '، ', s.name, IF(p.status = 'cancelled', '، أُلغيت لاحقاً', ''))", "IF(p.status = 'received', p.total_cost, 0)",
            "purchases AS p JOIN suppliers AS s ON s.id = p.supplier_id WHERE p.status IN ('received', 'cancelled')"],
        // A purchase paid when it was recorded is not a second operation.
        ['TIMESTAMP(p.paid_on)', 'p.paid_by', "'دفع شراء آجل'", "CONCAT(p.purchase_no, '، ', s.name)", 'p.total_cost',
            "purchases AS p JOIN suppliers AS s ON s.id = p.supplier_id
             WHERE p.status = 'received' AND p.payment_status = 'paid' AND (p.paid_by <> p.created_by OR p.paid_on <> p.purchase_date)"],
        ['p.cancelled_at', 'p.cancelled_by', "'إلغاء شراء'", "CONCAT(p.purchase_no, '، ', p.cancel_reason)", 'p.total_cost',
            "purchases AS p WHERE p.status = 'cancelled'"],
        ['e.created_at', 'e.created_by', "'تسجيل مصروف'", "CONCAT(e.title, IF(e.cancelled_at IS NULL, '', '، أُلغي لاحقاً'))",
            'IF(e.cancelled_at IS NULL, e.amount, 0)', 'expenses AS e WHERE TRUE'],
        ['e.cancelled_at', 'e.cancelled_by', "'إلغاء مصروف'", "CONCAT(e.title, '، ', e.cancel_reason)", 'e.amount',
            'expenses AS e WHERE e.cancelled_at IS NOT NULL'],
        ['o.posted_at', 'o.posted_by', "IF(o.operation_type = 'damaged', 'تسجيل تالف', 'استهلاك داخلي')",
            "CONCAT(p.name, ' × ', CAST(l.quantity AS DOUBLE))", 'NULL',
            "inventory_operations AS o JOIN inventory_operation_lines AS l ON l.operation_id = o.id
             JOIN products AS p ON p.id = l.product_id WHERE o.status = 'posted'"],
        ['t.posted_at', 't.posted_by', "'جرد وتسوية'",
            "CONCAT(p.name, '، من ', CAST(l.expected_quantity AS DOUBLE), ' إلى ', CAST(l.counted_quantity AS DOUBLE))", 'NULL',
            "stock_counts AS t JOIN stock_count_lines AS l ON l.stock_count_id = t.id
             JOIN products AS p ON p.id = l.product_id WHERE t.status = 'posted'"],
        ['c.created_at', 'c.created_by', "'إضافة عميل'", 'c.full_name', 'NULL', 'customers AS c WHERE c.created_by IS NOT NULL'],
    ];

    $union = implode("\nUNION ALL\n", array_map(
        fn (array $part): string => "SELECT {$part[0]} AS at, {$part[1]} AS user_id, {$part[2]} AS operation, {$part[3]} AS details,
            {$part[4]} AS amount FROM {$part[5]} AND {$part[0]} >= ? AND {$part[0]} < ? + INTERVAL 1 DAY",
        $parts
    ));
    $rows = report_rows(
        'SELECT u.full_name, DATE_FORMAT(x.at, ' . MINUTE_SQL . "), x.operation, x.details, x.amount
         FROM ($union) AS x JOIN users AS u ON u.id = x.user_id ORDER BY x.at DESC, u.full_name, x.operation",
        array_merge(...array_fill(0, count($parts), [$from, $to]))
    );

    $summary = [];
    foreach ($rows as [$employee, , $operation, , $amount]) {
        $line = &$summary[$employee][$operation];
        $line ??= [$employee, $operation, 0, null];
        $line[2]++;
        if ($amount !== null) {
            $line[3] = round(($line[3] ?? 0) + (float) $amount, 2);
        }
        unset($line);
    }
    ksort($summary);

    return [
        'totals' => [
            total('العمليات', count($rows), 'number'),
            total('الموظفون', count($summary), 'number', 'من لهم عمليات في الفترة'),
        ],
        'sections' => [
            section('ملخص كل موظف', ['الموظف' => 'text', 'العملية' => 'text', 'العدد' => 'number', 'المبلغ' => 'money'],
                array_merge(...array_map(array_values(...), array_values($summary))), 'ما أُلغي لا يُحسب مبلغه مع البيع أو الشراء'),
            section('العمليات', ['الموظف' => 'text', 'الوقت' => 'time', 'العملية' => 'text', 'التفاصيل' => 'text', 'المبلغ' => 'money'], $rows),
        ],
    ];
}
