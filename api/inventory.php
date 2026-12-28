<?php

declare(strict_types=1);

// Stock movements. Each one is recorded under the signed-in user and is never
// edited or deleted; a mistake is corrected by a stock count.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';

const MOVEMENTS_PAGE = 50;

run_action([
    'movements' => ['GET', 'list_movements'],
    'operation' => ['POST', 'record_operation'],
    'count' => ['POST', 'record_count'],
]);

/** Newest first. product_id: one product only. before: the last id already shown. */
function list_movements(): never
{
    require_permission('inventory.read');

    $positive = ['options' => ['min_range' => 1]];
    $productId = filter_input(INPUT_GET, 'product_id', FILTER_VALIDATE_INT, $positive) ?: null;
    $before = filter_input(INPUT_GET, 'before', FILTER_VALIDATE_INT, $positive) ?: null;

    $total = (int) db_query(
        'SELECT COUNT(*) FROM inventory_movements' . ($productId ? ' WHERE product_id = ?' : ''),
        $productId ? [$productId] : []
    )->fetchColumn();

    $where = array_filter(['m.product_id = ?' => $productId, 'm.id < ?' => $before]);
    $rows = db_query(
        MOVEMENT_SQL
        . ($where ? ' WHERE ' . implode(' AND ', array_keys($where)) : '')
        . ' ORDER BY m.id DESC LIMIT ' . (MOVEMENTS_PAGE + 1),
        array_values($where)
    )->fetchAll();

    send_ok([
        'total' => $total,
        'more' => count($rows) > MOVEMENTS_PAGE,
        'items' => array_map(movement_view(...), array_slice($rows, 0, MOVEMENTS_PAGE)),
    ]);
}

/** Internal consumption or damage: takes the quantity out of the stock. */
function record_operation(): never
{
    $user = require_permission('inventory.operations.manage');
    $type = input_text('type');
    $notes = input_notes();
    $date = input_text('date');

    if (!in_array($type, ['internal_consumption', 'damaged'], true)) {
        send_error('اختر نوع الحركة.');
    }
    $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $date);
    if (!$parsed || $parsed->format('Y-m-d') !== $date || $date < '2020-01-01') {
        send_error('التاريخ غير صالح.');
    }
    if ($date > date('Y-m-d')) {
        send_error('التاريخ لا يكون في المستقبل.');
    }

    $quantity = transact(function () use ($user, $type, $notes, $date): float {
        $row = lock_stocked_product();
        $quantity = input_quantity('quantity', product_kind($row));
        $stock = (float) $row['quantity_on_hand'];
        if ($quantity <= 0) {
            refuse('الكمية أكبر من صفر.');
        }
        if ($quantity > $stock) {
            refuse('الكمية أكبر من المتوفر (' . format_quantity($stock) . ').', 409);
        }

        $id = post_operation($type, (int) $row['id'], $quantity, $date, $notes, (int) $user['id']);
        audit("inventory.$type", 'inventory_operation', $id, [
            'product_id' => (int) $row['id'], 'product' => $row['name'], 'quantity' => $quantity, 'date' => $date,
        ], (int) $user['id']);
        return round($stock - $quantity, 3);
    });

    send_ok(['quantity' => $quantity], 201);
}

/** A stock count of one product. "expected" is the quantity the employee saw. */
function record_count(): never
{
    $user = require_permission('inventory.count.manage');
    $notes = input_notes();

    [$from, $to] = transact(function () use ($user, $notes): array {
        $row = lock_stocked_product();
        $counted = input_quantity('counted', product_kind($row));
        $stock = (float) $row['quantity_on_hand'];
        if (parse_number(request_body()['expected'] ?? null, 1e11, 3) !== $stock) {
            refuse('تغيّرت كمية المنتج وأنت تسجّل الجرد، وهي الآن ' . format_quantity($stock) . '. راجع العدد ثم أعد التسجيل.',
                409, 'stock_changed');
        }

        $id = post_stock_count([[(int) $row['id'], $stock, $counted]], $notes, (int) $user['id']);
        audit('inventory.stock_count', 'stock_count', $id, [
            'product_id' => (int) $row['id'], 'product' => $row['name'], 'from' => $stock, 'to' => $counted,
        ], (int) $user['id']);
        return [$stock, $counted];
    });

    send_ok(['from' => $from, 'quantity' => $to], 201);
}

function lock_stocked_product(): array
{
    $row = lock_product(input_id('product_id'));
    if (product_kind($row) === 'drink') {
        refuse('المشروب بلا مخزون. سجّل الحركة على مواده، مثل البن والأكواب.');
    }
    if (!$row['is_active']) {
        refuse('هذا المنتج معطّل. أعد تفعيله أولاً.');
    }
    return $row;
}
