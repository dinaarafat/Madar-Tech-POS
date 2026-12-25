<?php

declare(strict_types=1);

// Invoices: what each user may see, and an invoice as the pages read it.
// Shared by invoices.php and customers.php.

const INVOICE_SQL =
    'SELECT i.id, i.invoice_no, i.invoice_type, i.status, i.customer_id, i.subtotal_amount, i.discount_amount,
            i.discount_reason, i.total_amount, i.created_at, i.cancelled_at, i.cancel_reason,
            c.full_name AS customer, c.phone, u.full_name AS cashier, d.full_name AS discount_by,
            x.full_name AS cancelled_by, m.display_name AS payment, m.code AS payment_code
     FROM invoices AS i
     JOIN customers AS c ON c.id = i.customer_id
     JOIN users AS u ON u.id = i.created_by
     LEFT JOIN users AS d ON d.id = i.discount_by
     LEFT JOIN users AS x ON x.id = i.cancelled_by
     LEFT JOIN payments AS p ON p.confirmed_invoice_id = i.id
     LEFT JOIN payment_methods AS m ON m.id = p.payment_method_id';

/** Admin and finance follow all the money; anyone else sees the invoices they made. */
function sees_all_invoices(array $user): bool
{
    return in_array('payments.read', $user['permissions'], true);
}

/** The condition that limits "invoices AS i" to what the user may see: [sql, params]. */
function invoice_scope(array $user): array
{
    $types = array_keys(array_filter(
        ['cafe' => 'invoices.cafe.read', 'subscription' => 'invoices.subscription.read'],
        fn (string $permission): bool => in_array($permission, $user['permissions'], true)
    ));
    if (!$types) {
        return ['FALSE', []];
    }

    $sql = "i.status IN ('paid', 'cancelled') AND i.invoice_type IN (" . placeholders($types) . ')';
    return sees_all_invoices($user)
        ? [$sql, $types]
        : ["$sql AND i.created_by = ?", [...$types, (int) $user['id']]];
}

/** "?, ?, ?" for an IN list. */
function placeholders(array $values): string
{
    return implode(', ', array_fill(0, count($values), '?'));
}

/** Rows of INVOICE_SQL with their lines, as the pages read them. */
function invoice_views(array $rows): array
{
    if (!$rows) {
        return [];
    }

    $ids = array_column($rows, 'id');
    $items = [];
    $lines = db_query(
        'SELECT invoice_id, item_name_snapshot, quantity, unit_price, line_total
         FROM invoice_lines WHERE invoice_id IN (' . placeholders($ids) . ') ORDER BY id',
        $ids
    );
    foreach ($lines as $line) {
        $items[$line['invoice_id']][] = [
            'name' => $line['item_name_snapshot'],
            'quantity' => (float) $line['quantity'],
            'price' => (float) $line['unit_price'],
            'total' => (float) $line['line_total'],
        ];
    }

    $time = fn (?string $value): ?string => $value === null ? null : date(DATE_ATOM, strtotime($value));

    return array_map(fn (array $row): array => [
        'id' => (int) $row['id'],
        'number' => $row['invoice_no'],
        'type' => $row['invoice_type'],
        'status' => $row['status'],
        'customer_id' => (int) $row['customer_id'],
        'customer' => $row['customer'],
        'phone' => $row['phone'],
        'items' => $items[$row['id']] ?? [],
        'subtotal' => (float) $row['subtotal_amount'],
        'discount' => (float) $row['discount_amount'],
        'discount_reason' => $row['discount_reason'],
        'discount_by' => $row['discount_by'],
        'total' => (float) $row['total_amount'],
        'payment' => $row['payment'] ?? '',
        'payment_code' => $row['payment_code'] ?? '',
        'cashier' => $row['cashier'],
        'createdAt' => $time($row['created_at']),
        'cancelledAt' => $time($row['cancelled_at']),
        'cancelled_by' => $row['cancelled_by'],
        'cancel_reason' => $row['cancel_reason'],
    ], $rows);
}

function invoice_by_id(int $id): array
{
    return invoice_views([db_row(INVOICE_SQL . ' WHERE i.id = ?', [$id])])[0];
}
