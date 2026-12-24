<?php

declare(strict_types=1);

// Product categories: seen with the inventory, changed with products.manage.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';

run_action([
    'list' => ['GET', 'list_categories'],
    'create' => ['POST', 'create_category'],
    'update' => ['POST', 'update_category'],
    'delete' => ['POST', 'delete_category'],
]);

function list_categories(): never
{
    require_permission('inventory.read');

    $rows = db_query(
        'SELECT c.id, c.code, c.name, COUNT(p.id) AS products
         FROM product_categories AS c
         LEFT JOIN products AS p ON p.category_id = c.id
         GROUP BY c.id, c.code, c.name, c.sort_order
         ORDER BY c.sort_order, c.id'
    )->fetchAll();

    send_ok(array_map(fn (array $row): array => [
        'id' => (int) $row['id'],
        'code' => $row['code'],
        'name' => $row['name'],
        'products' => (int) $row['products'],
    ], $rows));
}

function create_category(): never
{
    $user = require_permission('products.manage');
    $name = input_category_name();

    $id = unless_name_taken(fn (): int => db_transaction(function () use ($user, $name): int {
        db_query(
            'INSERT INTO product_categories (code, name, sort_order)
             SELECT ?, ?, COALESCE(MAX(sort_order), 0) + 1 FROM product_categories',
            ['cat-' . bin2hex(random_bytes(6)), $name]
        );
        $id = (int) db()->lastInsertId();
        audit('categories.create', 'product_category', $id, ['name' => $name], (int) $user['id']);
        return $id;
    }));

    send_ok(['id' => $id], 201);
}

function update_category(): never
{
    $user = require_permission('products.manage');
    $name = input_category_name();

    $id = unless_name_taken(fn (): int => transact(function () use ($user, $name): int {
        $category = lock_category();
        $id = (int) $category['id'];
        if ($category['name'] !== $name) {
            db_query('UPDATE product_categories SET name = ? WHERE id = ?', [$name, $id]);
            audit('categories.update', 'product_category', $id,
                ['name' => ['from' => $category['name'], 'to' => $name]], (int) $user['id']);
        }
        return $id;
    }));

    send_ok(['id' => $id]);
}

function delete_category(): never
{
    $user = require_permission('products.manage');

    transact(function () use ($user): void {
        // Locked: no product can join it until this ends.
        $category = lock_category();
        $id = (int) $category['id'];
        $count = (int) db_query('SELECT COUNT(*) FROM products WHERE category_id = ?', [$id])->fetchColumn();
        if ($count > 0) {
            refuse("لا يمكن حذف \"{$category['name']}\": فيه منتجات ({$count}، مع المعطّلة). انقلها إلى تصنيف آخر أولاً.", 409);
        }
        db_query('DELETE FROM product_categories WHERE id = ?', [$id]);
        audit('categories.delete', 'product_category', $id, ['name' => $category['name']], (int) $user['id']);
    });

    send_ok();
}

function lock_category(): array
{
    return db_row('SELECT id, name FROM product_categories WHERE id = ? FOR UPDATE', [input_id()])
        ?? refuse('هذا التصنيف غير موجود.', 404);
}

function input_category_name(): string
{
    $name = input_text('name');
    if ($name === '' || mb_strlen($name) > 60) {
        send_error('اكتب اسم التصنيف (60 حرفاً على الأكثر).');
    }
    return $name;
}

function unless_name_taken(callable $work): int
{
    try {
        return $work();
    } catch (PDOException $e) {
        if (is_duplicate_key($e)) {
            send_error('يوجد تصنيف بهذا الاسم.', 409);
        }
        throw $e;
    }
}
