<?php

declare(strict_types=1);

// Invoices: the cafe sale from the cashier, the list, and cancelling.
// The browser sends products and quantities; prices, totals and stock are
// read here. The database triggers take the stock out when an invoice is
// paid and give it back when it is cancelled.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';
require __DIR__ . '/lib/customers.php';
require __DIR__ . '/lib/invoices.php';
require __DIR__ . '/lib/sales.php';

const INVOICES_PAGE = 50;
const MAX_LINES = 100;
const MAX_LINE_QUANTITY = 999;

run_action([
    'create' => ['POST', 'create_invoice'],
    'by_key' => ['GET', 'invoice_by_key'],
    'list' => ['GET', 'list_invoices'],
    'summary' => ['GET', 'summarize_invoices'],
    'cancel' => ['POST', 'cancel_invoice'],
]);

// ---------------------------------------------------------------------
// The cafe sale
// ---------------------------------------------------------------------

/**
 * {key, customer_id, lines: [{product_id, quantity}], discount, discount_reason,
 *  payment_method, expected_total}. expected_total is only compared with the
 * total computed here. The same key again returns the invoice it already made.
 */
function create_invoice(): never
{
    $user = require_permission('pos.sell');
    require_permission('payments.confirm');

    $sale = input_sale($user);
    $quantities = input_lines();

    [$id, $isNew] = transact(
        fn (): array => record_sale('cafe', $sale, $user, fn (): array => priced_lines($quantities)),
        3
    );

    send_ok(invoice_by_id($id), $isNew ? 201 : 200);
}

/** ?key=: the invoice of a request whose reply was lost, or null when it made none. */
function invoice_by_key(): never
{
    $user = require_permission('pos.sell');
    $id = sale_of_query_key('cafe', $user);
    send_ok($id === null ? null : invoice_by_id($id));
}

/**
 * Locks the products and reads their names and prices.
 * Returns [[product id, name, quantity, price in agorot], ...].
 */
function priced_lines(array $quantities): array
{
    $ids = array_keys($quantities);
    $products = db_query(
        PRODUCT_SQL . ' WHERE p.id IN (' . placeholders($ids) . ') ORDER BY p.id FOR UPDATE OF p, s',
        $ids
    )->fetchAll();
    $products = array_column($products, null, 'id');

    $lines = [];
    $short = [];

    foreach ($quantities as $id => $quantity) {
        $product = $products[$id] ?? refuse('أحد الأصناف لم يعد موجوداً. احذفه من الفاتورة.', 409, 'product');
        $price = agorot($product['selling_price'] ?? 0);

        if (!$product['is_active'] || !$product['is_sellable'] || $price <= 0) {
            refuse("{$product['name']} لم يعد متاحاً للبيع. احذفه من الفاتورة.", 409, 'product');
        }
        if ($product['deduct_on_sale'] && $quantity > (float) $product['quantity_on_hand']) {
            $available = format_quantity((float) $product['quantity_on_hand']);
            $short[] = (float) $available > 0
                ? "{$product['name']} (المتوفر {$available}، والمطلوب {$quantity})"
                : "{$product['name']} (نافد)";
        }

        $lines[] = [$id, $product['name'], $quantity, $price];
    }

    if ($short) {
        refuse('الكمية لا تكفي: ' . implode('، ', $short) . '. لم تُسجَّل الفاتورة.', 409, 'stock');
    }
    return $lines;
}

// ---------------------------------------------------------------------
// The invoices screen
// ---------------------------------------------------------------------

/**
 * ?from=&to= (dates), type, status, payment (code), user (id), q (number,
 * customer or phone), before (id): newest first. The counts of each status
 * leave the status filter out.
 */
function list_invoices(): never
{
    $user = require_invoices();
    [$scope, $params] = invoice_scope($user);
    $where = [$scope];

    $filter = fn (string $key): string => is_string($_GET[$key] ?? null) ? trim($_GET[$key]) : '';
    $add = function (string $condition, mixed ...$values) use (&$where, &$params): void {
        $where[] = $condition;
        array_push($params, ...$values);
    };

    foreach (['from' => 'i.created_at >= ?', 'to' => 'i.created_at < ? + INTERVAL 1 DAY'] as $key => $condition) {
        if (($date = $filter($key)) !== '') {
            $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
            if (!$parsed || $parsed->format('Y-m-d') !== $date) {
                send_error('التاريخ غير صحيح.');
            }
            $add($condition, $date);
        }
    }
    if (($type = $filter('type')) !== '') {
        $add('i.invoice_type = ?', $type);
    }
    if (($payment = $filter('payment')) !== '') {
        $add('m.code = ?', $payment);
    }
    if (($employee = $filter('user')) !== '') {
        $add('i.created_by = ?', (int) $employee);
    }
    if (($search = $filter('q')) !== '') {
        $like = like_pattern($search);
        $phone = phone_pattern($search);
        $phone === null
            ? $add('(i.invoice_no LIKE ? OR c.full_name LIKE ?)', $like, $like)
            : $add('(i.invoice_no LIKE ? OR c.full_name LIKE ? OR c.phone LIKE ?)', $like, $like, $phone);
    }

    $from = substr(INVOICE_SQL, strpos(INVOICE_SQL, 'FROM invoices AS i'));
    $counts = db_row(
        "SELECT COUNT(*) AS total, COALESCE(SUM(i.status = 'paid'), 0) AS paid,
                COALESCE(SUM(i.status = 'cancelled'), 0) AS cancelled,
                COALESCE(SUM(IF(i.status = 'paid', i.total_amount, 0)), 0) AS amount
         $from WHERE " . implode(' AND ', $where),
        $params
    );

    if (($status = $filter('status')) !== '') {
        $add('i.status = ?', $status);
    }
    if ($before = (int) $filter('before')) {
        $add('i.id < ?', $before);
    }
    $rows = db_query(
        INVOICE_SQL . ' WHERE ' . implode(' AND ', $where) . ' ORDER BY i.id DESC LIMIT ' . (INVOICES_PAGE + 1),
        $params
    )->fetchAll();

    send_ok([
        'items' => invoice_views(array_slice($rows, 0, INVOICES_PAGE)),
        'more' => count($rows) > INVOICES_PAGE,
        'counts' => ['all' => (int) $counts['total'], 'paid' => (int) $counts['paid'], 'cancelled' => (int) $counts['cancelled']],
        'amount' => (float) $counts['amount'],
    ]);
}

/** The tiles, and the choices of the filters. */
function summarize_invoices(): never
{
    $user = require_invoices();
    [$scope, $params] = invoice_scope($user);

    // The week starts on Saturday.
    $week = date('Y-m-d', strtotime('-' . ((int) date('w') + 1) % 7 . ' days'));
    $starts = ['today' => date('Y-m-d'), 'week' => $week, 'month' => date('Y-m-01')];

    $periods = [];
    foreach ($starts as $name => $start) {
        $row = db_row(
            "SELECT COUNT(*) AS paid, COALESCE(SUM(i.total_amount), 0) AS amount, COALESCE(MAX(i.total_amount), 0) AS largest
             FROM invoices AS i WHERE $scope AND i.status = 'paid' AND i.created_at >= ?",
            [...$params, $start]
        );
        $periods[$name] = [
            'count' => (int) $row['paid'], 'amount' => (float) $row['amount'], 'largest' => (float) $row['largest'],
        ];
    }

    $cancelled = db_row(
        "SELECT COUNT(*) AS total, COALESCE(SUM(i.status = 'cancelled'), 0) AS cancelled,
                COALESCE(SUM(IF(i.status = 'cancelled', i.total_amount, 0)), 0) AS amount
         FROM invoices AS i WHERE $scope",
        $params
    );

    send_ok($periods + [
        'total' => (int) $cancelled['total'],
        'cancelled' => ['count' => (int) $cancelled['cancelled'], 'amount' => (float) $cancelled['amount']],
        'payments' => db_query('SELECT code, display_name AS name FROM payment_methods ORDER BY sort_order, id')->fetchAll(),
        'employees' => sees_all_invoices($user)
            ? db_query('SELECT id, full_name AS name FROM users WHERE id IN (SELECT created_by FROM invoices) ORDER BY full_name')->fetchAll()
            : null,
    ]);
}

/**
 * {id, reason}: the stock comes back, or the subscription and its cards become
 * void (the database triggers do both); the money is given back by hand.
 */
function cancel_invoice(): never
{
    $user = require_permission('invoices.cancel');
    $id = input_id();
    $reason = input_text('reason');
    if ($reason === '' || mb_strlen($reason) > 255) {
        send_error('اكتب سبب الإلغاء (255 حرفاً على الأكثر).', 422, 'reason');
    }

    transact(function () use ($user, $id, $reason): void {
        $invoice = db_row('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [$id])
            ?? refuse('هذه الفاتورة غير موجودة.', 404);
        if ($invoice['status'] === 'cancelled') {
            refuse('هذه الفاتورة ملغاة من قبل.', 409);
        }
        if ($invoice['invoice_type'] === 'subscription') {
            refuse_with_waiting_renewal($id);
        }

        // In the same order as a sale, so the two never wait for each other.
        db_query(
            'SELECT p.id FROM products AS p JOIN product_stock AS s ON s.product_id = p.id
             WHERE p.id IN (SELECT product_id FROM invoice_lines WHERE invoice_id = ?)
             ORDER BY p.id FOR UPDATE OF p, s',
            [$id]
        )->fetchAll();

        db_query(
            "UPDATE invoices SET status = 'cancelled', cancelled_at = NOW(), cancelled_by = ?, cancel_reason = ? WHERE id = ?",
            [$user['id'], $reason, $id]
        );
        audit('invoices.cancel', 'invoice', $id, [
            'number' => $invoice['invoice_no'], 'total' => $invoice['total_amount'], 'reason' => $reason,
        ], (int) $user['id']);
    }, 3);

    send_ok(invoice_by_id($id));
}

/** Without the old one, the customer would have nothing until the renewal starts. */
function refuse_with_waiting_renewal(int $invoiceId): void
{
    lock_sales('subscription');   // No renewal is sold meanwhile.
    $renewal = db_query(
        "SELECT ri.invoice_no
         FROM invoice_lines AS il
         JOIN subscriptions AS s ON s.invoice_line_id = il.id
         JOIN subscriptions AS r ON r.renewal_of_id = s.id AND r.status = 'valid' AND r.starts_on > CURRENT_DATE
         JOIN invoice_lines AS rl ON rl.id = r.invoice_line_id
         JOIN invoices AS ri ON ri.id = rl.invoice_id
         WHERE il.invoice_id = ?",
        [$invoiceId]
    )->fetchColumn();
    if ($renewal !== false) {
        refuse("لهذا الاشتراك تجديد لم يبدأ بعد. ألغِ فاتورة التجديد {$renewal} أولاً.", 409, 'renewed');
    }
}

// ---------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------

function require_invoices(): array
{
    $user = require_login();
    if (!array_intersect(['invoices.cafe.read', 'invoices.subscription.read'], $user['permissions'])) {
        send_error('ليس لديك صلاحية لهذه العملية.', 403);
    }
    return $user;
}

/** product id => quantity, with repeated products added up. */
function input_lines(): array
{
    $lines = request_body()['lines'] ?? null;
    if (!is_array($lines) || !$lines) {
        send_error('الفاتورة فارغة.');
    }
    if (count($lines) > MAX_LINES) {
        send_error('الفاتورة الواحدة ' . MAX_LINES . ' صنف على الأكثر.');
    }

    $quantities = [];
    foreach ($lines as $line) {
        $id = is_array($line) ? $line['product_id'] ?? null : null;
        $quantity = is_array($line) ? $line['quantity'] ?? null : null;
        if (!is_int($id) || $id < 1) {
            send_error('البيانات المرسلة غير صالحة.', 400);
        }
        if (!is_int($quantity) || $quantity < 1 || ($quantities[$id] ?? 0) + $quantity > MAX_LINE_QUANTITY) {
            send_error('الكمية عدد صحيح من 1 إلى ' . MAX_LINE_QUANTITY . '.');
        }
        $quantities[$id] = ($quantities[$id] ?? 0) + $quantity;
    }
    return $quantities;
}
