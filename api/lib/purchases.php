<?php

declare(strict_types=1);

// Purchases and suppliers: what purchases.php, suppliers.php and expenses.php
// share. Needs lib/inventory.php and lib/customers.php.

const PURCHASE_SQL =
    'SELECT p.id, p.purchase_no, p.supplier_id, p.supplier_reference, p.purchase_date, p.status, p.payment_status,
            p.paid_on, p.notes, p.total_cost, p.created_at, p.cancelled_at, p.cancel_reason,
            s.name AS supplier, s.phone AS supplier_phone, u.full_name AS employee,
            m.code AS payment_code, m.display_name AS payment, b.full_name AS paid_by, x.full_name AS cancelled_by
     FROM purchases AS p
     JOIN suppliers AS s ON s.id = p.supplier_id
     JOIN users AS u ON u.id = p.created_by
     LEFT JOIN payment_methods AS m ON m.id = p.payment_method_id
     LEFT JOIN users AS b ON b.id = p.paid_by
     LEFT JOIN users AS x ON x.id = p.cancelled_by';

/** Rows of PURCHASE_SQL with their lines, as the page reads them. */
function purchase_views(array $rows): array
{
    if (!$rows) {
        return [];
    }

    $ids = array_column($rows, 'id');
    $items = [];
    $lines = db_query(
        'SELECT l.purchase_id, l.product_id, l.quantity, l.unit_cost, l.line_total, p.name, p.unit_name
         FROM purchase_lines AS l JOIN products AS p ON p.id = l.product_id
         WHERE l.purchase_id IN (' . implode(', ', array_fill(0, count($ids), '?')) . ') ORDER BY l.id',
        $ids
    );
    foreach ($lines as $line) {
        $items[$line['purchase_id']][] = [
            'product_id' => (int) $line['product_id'],
            'name' => $line['name'],
            'unit' => $line['unit_name'],
            'quantity' => (float) $line['quantity'],
            'cost' => (float) $line['unit_cost'],
            'total' => (float) $line['line_total'],
        ];
    }

    return array_map(fn (array $row): array => [
        'id' => (int) $row['id'],
        'number' => $row['purchase_no'],
        'supplier_id' => (int) $row['supplier_id'],
        'supplier' => $row['supplier'],
        'supplier_phone' => $row['supplier_phone'] ?? '',
        'reference' => $row['supplier_reference'] ?? '',
        'date' => $row['purchase_date'],
        // One state for the page: cancelled, or how it stands with the supplier.
        'status' => $row['status'] === 'cancelled' ? 'cancelled' : $row['payment_status'],
        'paid_on' => $row['paid_on'],
        'payment' => $row['payment'] ?? '',
        'paid_by' => $row['paid_by'],
        'items' => $items[$row['id']] ?? [],
        'total' => (float) $row['total_cost'],
        'notes' => $row['notes'] ?? '',
        'employee' => $row['employee'],
        'cancelled_on' => $row['cancelled_at'] === null ? null : substr($row['cancelled_at'], 0, 10),
        'cancelled_by' => $row['cancelled_by'],
        'cancel_reason' => $row['cancel_reason'],
    ], $rows);
}

function purchase_by_id(int $id): array
{
    return purchase_views([db_row(PURCHASE_SQL . ' WHERE p.id = ?', [$id])])[0];
}

/** The active payment methods, for the choices of a form. */
function payment_choices(): array
{
    return db_query('SELECT code, display_name AS name FROM payment_methods WHERE is_active = TRUE ORDER BY sort_order, id')
        ->fetchAll();
}

/** Inside a transaction: the active method with this code. */
function payment_method_id(string $code): int
{
    $method = db_row('SELECT id FROM payment_methods WHERE code = ? AND is_active = TRUE FOR SHARE', [$code])
        ?? refuse('اختر طريقة الدفع.', 422, 'payment');
    return (int) $method['id'];
}

/** A date of the request, from $earliest to today. */
function input_past_date(string $key, string $label, string $earliest = '2020-01-01'): string
{
    $date = input_text($key);
    $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
    if (!$parsed || $parsed->format('Y-m-d') !== $date || $date < '2020-01-01') {
        refuse("{$label} غير صالح.", 422, $key);
    }
    if ($date > date('Y-m-d')) {
        refuse("{$label} لا يكون في المستقبل.", 422, $key);
    }
    if ($date < $earliest) {
        refuse("{$label} لا يكون قبل " . implode('/', array_reverse(explode('-', $earliest))) . '.', 422, $key);
    }
    return $date;
}

/** A trimmed text of the request with a longest length; null when empty. */
function input_limited(string $key, string $label, int $longest): ?string
{
    $text = input_text($key);
    if (mb_strlen($text) > $longest) {
        send_error("{$label}: {$longest} حرفاً على الأكثر.", 422, $key);
    }
    return $text === '' ? null : $text;
}

/** The reason every cancelling needs. */
function input_reason(): string
{
    return input_limited('reason', 'سبب الإلغاء', 255) ?? send_error('اكتب سبب الإلغاء.', 422, 'reason');
}

/** A date filter of the address, or null when it is not set. */
function query_date(string $key): ?string
{
    $date = is_string($_GET[$key] ?? null) ? $_GET[$key] : '';
    if ($date === '') {
        return null;
    }
    $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
    return $parsed && $parsed->format('Y-m-d') === $date ? $date : send_error('التاريخ غير صحيح.');
}

function query_text(string $key): string
{
    return is_string($_GET[$key] ?? null) ? trim($_GET[$key]) : '';
}
