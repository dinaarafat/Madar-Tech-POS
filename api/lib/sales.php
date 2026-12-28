<?php

declare(strict_types=1);

// A sale, for the cashier (invoices.php) and the subscriptions screen
// (subscriptions.php): one paid invoice, made once for each request key.
// Needs lib/inventory.php (input_id, parse_number, format_quantity).

const MAX_SUBTOTAL = 999999999;   // In agorot.

/** invoice type => [the settings row that holds its last number, prefix, line type, the line's column] */
const SALE_TYPES = [
    'cafe' => ['invoice.last_cafe_no', 'C', 'product', 'product_id'],
    'subscription' => ['invoice.last_subscription_no', 'S', 'subscription_plan', 'plan_id'],
];

/** What every sale sends: key, customer_id, discount, discount_reason, payment_method, expected_total. */
function input_sale(array $user): array
{
    $sale = [
        'key' => input_key(request_body()['key'] ?? null),
        'customer_id' => input_id('customer_id') ?? send_error('اختر العميل أولاً.', 422, 'customer'),
        'discount' => input_amount('discount') ?? 0,
        'expected' => input_amount('expected_total') ?? send_error('البيانات المرسلة غير صالحة.', 400),
        'reason' => input_text('discount_reason'),
        'method' => input_text('payment_method'),
    ];

    if ($sale['discount'] > 0) {
        if (!in_array('discounts.apply', $user['permissions'], true)) {
            send_error('ليس لديك صلاحية لمنح خصم.', 403);
        }
        if ($sale['reason'] === '' || mb_strlen($sale['reason']) > 255) {
            send_error('اكتب سبب الخصم (255 حرفاً على الأكثر).', 422, 'discount_reason');
        }
    }
    return $sale;
}

/**
 * Inside a transaction: the paid invoice of a sale. Returns [invoice id, is new];
 * the same key again gives the invoice it already made.
 * $priced returns the lines [[product or plan id, name, quantity, price in agorot], ...],
 * with the prices of the database.
 */
function record_sale(string $type, array $sale, array $user, callable $priced): array
{
    // First, so sales run one after the other: the numbers have no gaps,
    // and the same request sent twice finds the invoice of the first.
    lock_sales($type);
    if ($existing = find_by_key($sale['key'], $type, $user)) {
        return [$existing, false];
    }

    $customer = db_row('SELECT id FROM customers WHERE id = ? FOR UPDATE', [$sale['customer_id']])
        ?? refuse('هذا العميل غير موجود. اختره من جديد.', 422, 'customer');
    $method = db_row('SELECT id, code FROM payment_methods WHERE code = ? AND is_active = TRUE FOR SHARE', [$sale['method']])
        ?? refuse('اختر طريقة الدفع.', 422, 'payment');

    $lines = $priced();
    $subtotal = array_sum(array_map(fn (array $line): int => $line[2] * $line[3], $lines));
    $total = $subtotal - $sale['discount'];

    if ($subtotal > MAX_SUBTOTAL) {
        refuse('مجموع الفاتورة أكبر من المسموح.');
    }
    if ($total < 0) {
        refuse('الخصم أكبر من مجموع الفاتورة.', 422, 'discount');
    }
    if ($sale['expected'] !== $total) {
        refuse(
            'تغيّرت الأسعار. مجموع الفاتورة الآن ' . format_money($subtotal)
                . '. راجع المبلغ مع العميل ثم أكّد من جديد.',
            409,
            'price_changed'
        );
    }

    $number = next_invoice_number($type);
    $id = insert_paid_invoice($type, $number, $lines, $total, (int) $customer['id'], (int) $method['id'], $sale, $user);

    audit('invoices.create', 'invoice', $id, [
        'number' => $number,
        'customer_id' => (int) $customer['id'],
        'total' => money($total),
        'payment' => $method['code'],
    ] + ($sale['discount'] > 0
        ? ['discount' => money($sale['discount']), 'discount_reason' => $sale['reason']]
        : []), (int) $user['id']);

    return [$id, true];
}

/** Holds the number counter of this type until the transaction ends. */
function lock_sales(string $type): void
{
    lock_counter(SALE_TYPES[$type][0]);
}

/** Holds a counter in settings; made at zero the first time. */
function lock_counter(string $counter): void
{
    db_query(
        'INSERT INTO settings (setting_key, setting_value) VALUES (?, 0)
         ON DUPLICATE KEY UPDATE setting_value = setting_value',
        [$counter]
    );
}

function find_by_key(string $key, string $type, array $user): ?int
{
    $row = db_row('SELECT id, created_by, invoice_type FROM invoices WHERE request_key = ?', [$key]);
    if ($row && ((int) $row['created_by'] !== (int) $user['id'] || $row['invoice_type'] !== $type)) {
        refuse('هذا الطلب مسجل باسم موظف آخر. ابدأ فاتورة جديدة.', 409, 'key_used');
    }
    return $row ? (int) $row['id'] : null;
}

/** The invoice id of ?key=, for a request whose reply was lost; null when it made none. */
function sale_of_query_key(string $type, array $user): ?int
{
    $key = input_key($_GET['key'] ?? null);
    try {
        return find_by_key($key, $type, $user);
    } catch (Refusal $e) {
        send_error($e->getMessage(), $e->getCode(), $e->replyCode);
    }
}

/** The next number, inside the sale's transaction: a refused sale gives it back. */
function next_invoice_number(string $type): string
{
    [$counter, $prefix] = SALE_TYPES[$type];
    return next_number($counter, $prefix);
}

function next_number(string $counter, string $prefix): string
{
    db_query('UPDATE settings SET setting_value = CAST(setting_value AS UNSIGNED) + 1 WHERE setting_key = ?', [$counter]);
    $last = db_query('SELECT setting_value FROM settings WHERE setting_key = ?', [$counter])->fetchColumn();
    return sprintf('%s-%05d', $prefix, $last);
}

/** The steps the triggers ask for: draft, lines, discount, awaiting payment, payment. */
function insert_paid_invoice(
    string $type,
    string $number,
    array $lines,
    int $total,
    int $customerId,
    int $methodId,
    array $sale,
    array $user
): int {
    [, , $lineType, $column] = SALE_TYPES[$type];

    db_query(
        'INSERT INTO invoices (invoice_no, request_key, invoice_type, customer_id, created_by) VALUES (?, ?, ?, ?, ?)',
        [$number, $sale['key'], $type, $customerId, $user['id']]
    );
    $id = (int) db()->lastInsertId();

    foreach ($lines as [$itemId, $name, $quantity, $price]) {
        db_query(
            "INSERT INTO invoice_lines (invoice_id, line_type, $column, item_name_snapshot, quantity, unit_price)
             VALUES (?, ?, ?, ?, ?, ?)",
            [$id, $lineType, $itemId, $name, $quantity, money($price)]
        );
    }
    if ($sale['discount'] > 0) {
        db_query(
            'UPDATE invoices SET discount_amount = ?, discount_reason = ?, discount_by = ? WHERE id = ?',
            [money($sale['discount']), $sale['reason'], $user['id'], $id]
        );
    }

    db_query("UPDATE invoices SET status = 'awaiting_payment' WHERE id = ?", [$id]);
    db_query(
        "INSERT INTO payments (invoice_id, payment_method_id, amount, status, created_by, confirmed_by, confirmed_at)
         VALUES (?, ?, ?, 'confirmed', ?, ?, NOW())",
        [$id, $methodId, money($total), $user['id'], $user['id']]
    );
    return $id;
}

// ---------------------------------------------------------------------
// Input and money
// ---------------------------------------------------------------------

function input_key(mixed $key): string
{
    if (!is_string($key) || !preg_match('/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/Di', $key)) {
        send_error('البيانات المرسلة غير صالحة.', 400);
    }
    return strtolower($key);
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
