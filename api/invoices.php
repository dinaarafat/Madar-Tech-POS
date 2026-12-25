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

const INVOICES_PAGE = 50;
const MAX_LINES = 100;
const MAX_LINE_QUANTITY = 999;
const MAX_SUBTOTAL = 999999999;   // In agorot.

/** The settings row that holds the last cafe invoice number. */
const CAFE_COUNTER = 'invoice.last_cafe_no';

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

    $key = input_key(request_body()['key'] ?? null);
    $customerId = input_id('customer_id') ?? send_error('اختر العميل أولاً.', 422, 'customer');
    $quantities = input_lines();
    $discount = input_amount('discount') ?? 0;
    $expected = input_amount('expected_total') ?? send_error('البيانات المرسلة غير صالحة.', 400);
    $reason = input_text('discount_reason');
    $methodCode = input_text('payment_method');

    if ($discount > 0) {
        if (!in_array('discounts.apply', $user['permissions'], true)) {
            send_error('ليس لديك صلاحية لمنح خصم.', 403);
        }
        if ($reason === '' || mb_strlen($reason) > 255) {
            send_error('اكتب سبب الخصم (255 حرفاً على الأكثر).', 422, 'discount_reason');
        }
    }

    [$id, $isNew] = transact(function () use (
        $user, $key, $customerId, $quantities, $discount, $expected, $reason, $methodCode
    ): array {
        // First, so sales run one after the other: the numbers have no gaps,
        // and the same request sent twice finds the invoice of the first.
        db_query(
            'INSERT INTO settings (setting_key, setting_value) VALUES (?, 0)
             ON DUPLICATE KEY UPDATE setting_value = setting_value',
            [CAFE_COUNTER]
        );
        if ($existing = find_by_key($key, $user)) {
            return [$existing, false];
        }

        $customer = db_row('SELECT id, full_name FROM customers WHERE id = ? FOR SHARE', [$customerId])
            ?? refuse('هذا العميل غير موجود. اختره من جديد.', 422, 'customer');
        $method = db_row('SELECT id, code FROM payment_methods WHERE code = ? AND is_active = TRUE FOR SHARE', [$methodCode])
            ?? refuse('اختر طريقة الدفع.', 422, 'payment');

        [$lines, $subtotal] = priced_lines($quantities);

        if ($expected !== $subtotal - $discount) {
            refuse(
                'تغيّرت أسعار بعض الأصناف. مجموع الفاتورة الآن ' . format_money($subtotal)
                    . '. راجع المبلغ مع العميل ثم أكّد من جديد.',
                409,
                'price_changed'
            );
        }
        if ($discount > $subtotal) {
            refuse('الخصم أكبر من مجموع الفاتورة.', 422, 'discount');
        }

        $number = next_cafe_number();
        $id = insert_paid_invoice($number, $key, $lines, (int) $customer['id'], (int) $method['id'], $discount, $reason, $user);

        audit('invoices.create', 'invoice', $id, [
            'number' => $number,
            'customer_id' => (int) $customer['id'],
            'total' => money($subtotal - $discount),
            'payment' => $method['code'],
        ] + ($discount > 0 ? ['discount' => money($discount), 'discount_reason' => $reason] : []), (int) $user['id']);

        return [$id, true];
    }, 3);

    send_ok(invoice_by_id($id), $isNew ? 201 : 200);
}

/** ?key=: the invoice of a request whose reply was lost, or null when it made none. */
function invoice_by_key(): never
{
    $user = require_permission('pos.sell');
    $key = input_key($_GET['key'] ?? null);

    try {
        $id = find_by_key($key, $user);
    } catch (Refusal $e) {
        send_error($e->getMessage(), $e->getCode(), $e->replyCode);
    }
    send_ok($id === null ? null : invoice_by_id($id));
}

function find_by_key(string $key, array $user): ?int
{
    $row = db_row('SELECT id, created_by FROM invoices WHERE request_key = ?', [$key]);
    if ($row && (int) $row['created_by'] !== (int) $user['id']) {
        refuse('هذا الطلب مسجل باسم موظف آخر. ابدأ فاتورة جديدة.', 409, 'key_used');
    }
    return $row ? (int) $row['id'] : null;
}

/**
 * Locks the products and reads their names and prices.
 * Returns [[[product id, name, quantity, price in agorot], ...], subtotal in agorot].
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
    $subtotal = 0;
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
        $subtotal += $quantity * $price;
    }

    if ($short) {
        refuse('الكمية لا تكفي: ' . implode('، ', $short) . '. لم تُسجَّل الفاتورة.', 409, 'stock');
    }
    if ($subtotal > MAX_SUBTOTAL) {
        refuse('مجموع الفاتورة أكبر من المسموح.');
    }
    return [$lines, $subtotal];
}

/** The next number, inside the sale's transaction: a refused sale gives it back. */
function next_cafe_number(): string
{
    db_query('UPDATE settings SET setting_value = CAST(setting_value AS UNSIGNED) + 1 WHERE setting_key = ?', [CAFE_COUNTER]);
    $last = db_query('SELECT setting_value FROM settings WHERE setting_key = ?', [CAFE_COUNTER])->fetchColumn();
    return sprintf('C-%05d', $last);
}

/** The steps the triggers ask for: draft, lines, discount, awaiting payment, payment. */
function insert_paid_invoice(
    string $number,
    string $key,
    array $lines,
    int $customerId,
    int $methodId,
    int $discount,
    string $reason,
    array $user
): int {
    db_query(
        "INSERT INTO invoices (invoice_no, request_key, invoice_type, customer_id, created_by) VALUES (?, ?, 'cafe', ?, ?)",
        [$number, $key, $customerId, $user['id']]
    );
    $id = (int) db()->lastInsertId();

    foreach ($lines as [$productId, $name, $quantity, $price]) {
        db_query(
            "INSERT INTO invoice_lines (invoice_id, line_type, product_id, item_name_snapshot, quantity, unit_price)
             VALUES (?, 'product', ?, ?, ?, ?)",
            [$id, $productId, $name, $quantity, money($price)]
        );
    }
    if ($discount > 0) {
        db_query(
            'UPDATE invoices SET discount_amount = ?, discount_reason = ?, discount_by = ? WHERE id = ?',
            [money($discount), $reason, $user['id'], $id]
        );
    }

    db_query("UPDATE invoices SET status = 'awaiting_payment' WHERE id = ?", [$id]);
    $total = array_sum(array_map(fn (array $line): int => $line[2] * $line[3], $lines)) - $discount;
    db_query(
        "INSERT INTO payments (invoice_id, payment_method_id, amount, status, created_by, confirmed_by, confirmed_at)
         VALUES (?, ?, ?, 'confirmed', ?, ?, NOW())",
        [$id, $methodId, money($total), $user['id'], $user['id']]
    );
    return $id;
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

/** {id, reason}: the stock comes back; the money is given back by hand. */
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
        if ($invoice['invoice_type'] !== 'cafe') {
            refuse('إلغاء فواتير الاشتراكات غير متاح بعد.');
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

// ---------------------------------------------------------------------
// Input and money
// ---------------------------------------------------------------------

function require_invoices(): array
{
    $user = require_login();
    if (!array_intersect(['invoices.cafe.read', 'invoices.subscription.read'], $user['permissions'])) {
        send_error('ليس لديك صلاحية لهذه العملية.', 403);
    }
    return $user;
}

function input_key(mixed $key): string
{
    if (!is_string($key) || !preg_match('/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/Di', $key)) {
        send_error('البيانات المرسلة غير صالحة.', 400);
    }
    return strtolower($key);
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

/** An amount in shekels of the request, in agorot; null when it is missing. */
function input_amount(string $key): ?int
{
    $value = request_body()[$key] ?? null;
    if ($value === null) {
        return null;
    }
    $amount = parse_number($value, MAX_SUBTOTAL / 100, 2)
        ?? send_error('المبلغ رقم من صفر فأكثر، بمنزلتين عشريتين على الأكثر.', 422, $key);
    return agorot($amount);
}

// Money is added up in agorot (whole numbers), so nothing is lost to rounding.
function agorot(string|float|int $shekels): int
{
    return (int) round((float) $shekels * 100);
}

/** 1250 -> "12.50", for the database. */
function money(int $agorot): string
{
    return sprintf('%d.%02d', intdiv($agorot, 100), $agorot % 100);
}

/** 1250 -> "12.5 ₪". */
function format_money(int $agorot): string
{
    return format_quantity($agorot / 100) . ' ₪';
}
