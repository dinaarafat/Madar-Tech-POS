<?php

declare(strict_types=1);

// Suppliers. One that has purchases is disabled, never deleted.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';
require __DIR__ . '/lib/customers.php';
require __DIR__ . '/lib/purchases.php';

run_action([
    'list' => ['GET', 'list_suppliers'],
    'create' => ['POST', 'create_supplier'],
    'update' => ['POST', 'update_supplier'],
    'set_active' => ['POST', 'set_supplier_active'],
    'delete' => ['POST', 'delete_supplier'],
]);

/** All of them, the active first, with their purchases and what is owed to each. */
function list_suppliers(): never
{
    require_permission('purchases.read');
    $rows = db_query(
        "SELECT s.*, COUNT(p.id) AS used, COALESCE(SUM(p.status = 'received'), 0) AS purchases,
                COALESCE(SUM(IF(p.status = 'received' AND p.payment_status = 'due', p.total_cost, 0)), 0) AS owed
         FROM suppliers AS s LEFT JOIN purchases AS p ON p.supplier_id = s.id
         GROUP BY s.id ORDER BY s.is_active DESC, s.name, s.id"
    )->fetchAll();

    send_ok(array_map(fn (array $row): array => [
        'id' => (int) $row['id'],
        'name' => $row['name'],
        'phone' => $row['phone'] ?? '',
        'supplies' => $row['supplies'] ?? '',
        'notes' => $row['notes'] ?? '',
        'active' => (bool) $row['is_active'],
        'used' => (int) $row['used'] > 0,
        'purchases' => (int) $row['purchases'],
        'owed' => (float) $row['owed'],
    ], $rows));
}

/** {name, phone, supplies, notes} as the columns of suppliers. */
function input_supplier(): array
{
    $phone = normalize_phone(input_text('phone'));
    if (!preg_match('/^0\d{8,9}$/D', $phone)) {
        send_error('رقم الهاتف 9 أو 10 أرقام ويبدأ بـ 0.', 422, 'phone');
    }
    return [
        'name' => input_limited('name', 'اسم المورد', 150) ?? send_error('اكتب اسم المورد.', 422, 'name'),
        'phone' => $phone,
        'supplies' => input_limited('supplies', 'ماذا يورّد', 255),
        'notes' => input_notes(),
    ];
}

/** Locks the name too, so two employees cannot add the same supplier together. */
function refuse_taken_name(string $name, int $exceptId): void
{
    $other = db_row('SELECT is_active FROM suppliers WHERE name = ? AND id <> ? LIMIT 1 FOR UPDATE', [$name, $exceptId]);
    if ($other) {
        refuse($other['is_active'] ? 'يوجد مورد بهذا الاسم.' : 'يوجد مورد معطّل بهذا الاسم. أعد تفعيله.', 409, 'name');
    }
}

function lock_supplier(): array
{
    return db_row('SELECT * FROM suppliers WHERE id = ? FOR UPDATE', [input_id()]) ?? refuse('هذا المورد غير موجود.', 404);
}

function create_supplier(): never
{
    $user = require_permission('suppliers.manage');
    $values = input_supplier();

    $id = transact(function () use ($user, $values): int {
        refuse_taken_name($values['name'], 0);
        db_query('INSERT INTO suppliers (name, phone, supplies, notes) VALUES (?, ?, ?, ?)', array_values($values));
        $id = (int) db()->lastInsertId();
        audit('suppliers.create', 'supplier', $id, $values, (int) $user['id']);
        return $id;
    }, 3);

    send_ok(['id' => $id, 'name' => $values['name']], 201);
}

function update_supplier(): never
{
    $user = require_permission('suppliers.manage');
    $values = input_supplier();

    transact(function () use ($user, $values): void {
        $before = lock_supplier();
        refuse_taken_name($values['name'], (int) $before['id']);
        $changes = [];
        foreach ($values as $column => $value) {
            if ($before[$column] !== $value) {
                $changes[$column] = ['from' => $before[$column], 'to' => $value];
            }
        }
        if ($changes) {
            db_query('UPDATE suppliers SET name = ?, phone = ?, supplies = ?, notes = ? WHERE id = ?',
                [...array_values($values), $before['id']]);
            audit('suppliers.update', 'supplier', (int) $before['id'], $changes, (int) $user['id']);
        }
    }, 3);

    send_ok(['name' => $values['name']]);
}

/** {id, active}. A disabled supplier keeps their purchases, and what is owed can still be paid. */
function set_supplier_active(): never
{
    $user = require_permission('suppliers.manage');
    $active = request_body()['active'] ?? null;
    if (!is_bool($active)) {
        send_error('البيانات المرسلة غير صالحة.', 400);
    }

    transact(function () use ($user, $active): void {
        $supplier = lock_supplier();
        if ((bool) $supplier['is_active'] !== $active) {
            db_query('UPDATE suppliers SET is_active = ? WHERE id = ?', [(int) $active, $supplier['id']]);
            audit($active ? 'suppliers.activate' : 'suppliers.deactivate', 'supplier', (int) $supplier['id'],
                ['name' => $supplier['name']], (int) $user['id']);
        }
    });
    send_ok();
}

function delete_supplier(): never
{
    $user = require_permission('suppliers.manage');

    transact(function () use ($user): void {
        $supplier = lock_supplier();
        if (db_row('SELECT 1 FROM purchases WHERE supplier_id = ? LIMIT 1', [$supplier['id']])) {
            refuse('لهذا المورد مشتريات مسجلة، فلا يُحذف. عطّله بدلاً من ذلك.', 409, 'used');
        }
        db_query('DELETE FROM suppliers WHERE id = ?', [$supplier['id']]);
        audit('suppliers.delete', 'supplier', (int) $supplier['id'], ['name' => $supplier['name']], (int) $user['id']);
    });
    send_ok();
}
