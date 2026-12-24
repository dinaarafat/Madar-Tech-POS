<?php

declare(strict_types=1);

// Products. The quantity is never edited here: it changes by movements only,
// and a new product's opening quantity is recorded as a stock count.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';

const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_EXTENSIONS = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];

/** The tables that keep a product from being deleted. */
const PRODUCT_USES = [
    'inventory_movements', 'invoice_lines', 'purchase_lines', 'inventory_operation_lines', 'stock_count_lines',
];

run_action([
    'list' => ['GET', 'list_products'],
    'pos' => ['GET', 'list_for_sale'],
    'alerts' => ['GET', 'list_alerts'],
    'create' => ['POST', 'create_product'],
    'update' => ['POST', 'update_product'],
    'delete' => ['POST', 'delete_product'],
    'set_active' => ['POST', 'set_product_active'],
    'upload_image' => ['POST', 'upload_image'],
]);

/**
 * Filters, all optional: q (name, SKU or search words), category (id), kind,
 * state (available | low | out), active (1 by default, 0, all).
 */
function list_products(): never
{
    require_permission('inventory.read');

    $where = [];
    $params = [];
    $filter = fn (string $key): string => is_string($_GET[$key] ?? null) ? trim($_GET[$key]) : '';

    if (($q = $filter('q')) !== '') {
        $like = '%' . addcslashes($q, '\\%_') . '%';
        $where[] = '(p.name LIKE ? OR p.sku LIKE ? OR p.search_alias LIKE ?)';
        array_push($params, $like, $like, $like);
    }
    if (($category = $filter('category')) !== '') {
        $where[] = 'p.category_id = ?';
        $params[] = (int) $category;
    }
    if (($kind = $filter('kind')) !== '') {
        $flags = PRODUCT_KINDS[$kind] ?? send_error('نوع المنتج غير معروف.');
        $where[] = 'p.is_sellable = ? AND p.deduct_on_sale = ?';
        array_push($params, $flags['is_sellable'], $flags['deduct_on_sale']);
    }
    if (($state = $filter('state')) !== '') {
        $where[] = TRACKED_SQL . ' AND ' . match ($state) {
            'available' => 's.quantity_on_hand > 0 AND s.quantity_on_hand > p.reorder_level',
            'low' => 's.quantity_on_hand > 0 AND s.quantity_on_hand <= p.reorder_level',
            'out' => 's.quantity_on_hand = 0',
            default => send_error('حالة المخزون غير معروفة.'),
        };
    }
    if (($active = $filter('active')) !== 'all') {
        $where[] = 'p.is_active = ?';
        $params[] = $active === '0' ? 0 : 1;
    }

    $used = implode(' OR ', array_map(
        fn (string $table): string => "EXISTS (SELECT 1 FROM $table AS u WHERE u.product_id = p.id)",
        PRODUCT_USES
    ));
    $rows = db_query(
        str_replace('s.quantity_on_hand', "s.quantity_on_hand, ($used) AS used", PRODUCT_SQL)
        . ($where ? ' WHERE ' . implode(' AND ', $where) : '')
        . ' ORDER BY c.sort_order IS NULL, c.sort_order, p.id',
        $params
    )->fetchAll();

    send_ok(array_map(fn (array $row): array => product_view($row) + ['used' => (bool) $row['used']], $rows));
}

/** The cashier's grid: active products for sale, and their categories. */
function list_for_sale(): never
{
    require_permission('pos.sell');

    $rows = db_query(
        PRODUCT_SQL . ' WHERE p.is_active = TRUE AND p.is_sellable = TRUE
         ORDER BY c.sort_order IS NULL, c.sort_order, p.id'
    )->fetchAll();

    $categories = [];
    foreach ($rows as $row) {
        if ($row['category_id'] !== null) {
            $categories[$row['category_id']] ??= ['id' => (int) $row['category_id'], 'name' => $row['category_name']];
        }
    }

    send_ok(['products' => array_map(product_view(...), $rows), 'categories' => array_values($categories)]);
}

/** Items at or under their minimum, the emptiest first: the bell and the sidebar counter. */
function list_alerts(): never
{
    require_permission('inventory.read');

    $rows = db_query(
        PRODUCT_SQL . ' WHERE p.is_active = TRUE AND ' . TRACKED_SQL . '
           AND (s.quantity_on_hand = 0 OR s.quantity_on_hand <= p.reorder_level)
         ORDER BY s.quantity_on_hand, p.id'
    )->fetchAll();

    send_ok(array_map(product_view(...), $rows));
}

function create_product(): never
{
    $user = require_permission('products.manage');

    try {
        $id = transact(function () use ($user): int {
            $data = input_product(null);
            $quantity = $data['kind'] === 'drink' ? 0.0 : input_quantity('quantity', $data['kind']);
            if ($quantity > 0 && !in_array('inventory.count.manage', $user['permissions'], true)) {
                refuse('ليس لديك صلاحية لتحديد الكمية.', 403);
            }

            $columns = product_columns($data);
            db_query(
                'INSERT INTO products (' . implode(', ', array_keys($columns)) . ')
                 VALUES (' . implode(', ', array_fill(0, count($columns), '?')) . ')',
                array_values($columns)
            );
            $id = (int) db()->lastInsertId();
            if ($quantity > 0) {
                post_stock_count([[$id, 0, $quantity]], 'الكمية الافتتاحية', (int) $user['id']);
            }
            audit('products.create', 'product', $id, $columns + ['quantity' => $quantity], (int) $user['id']);
            return $id;
        });
    } catch (PDOException $e) {
        sku_taken_or_throw($e);
    }

    send_ok(['id' => $id], 201);
}

function update_product(): never
{
    $user = require_permission('products.manage');

    try {
        [$id, $oldImage] = transact(function () use ($user): array {
            $row = lock_product(input_id());
            $id = (int) $row['id'];
            $data = input_product($row);
            check_kind_change($row, $data['kind']);

            $columns = product_columns($data);
            $changes = [];
            foreach ($columns as $column => $value) {
                $same = (is_int($value) || is_float($value)) && is_numeric($row[$column])
                    ? (float) $value === (float) $row[$column]
                    : $value === $row[$column];
                if (!$same) {
                    $changes[$column] = ['from' => $row[$column], 'to' => $value];
                }
            }
            if ($changes) {
                db_query(
                    'UPDATE products SET ' . implode(', ', array_map(fn ($c) => "$c = ?", array_keys($changes)))
                    . ' WHERE id = ?',
                    [...array_column($changes, 'to'), $id]
                );
                audit('products.update', 'product', $id, $changes, (int) $user['id']);
            }
            return [$id, isset($changes['image_path']) ? $row['image_path'] : null];
        });
    } catch (PDOException $e) {
        sku_taken_or_throw($e);
    }

    remove_unused_image($oldImage);
    send_ok(['id' => $id]);
}

/** Deletes a product that was never used; one with movements or invoices is deactivated instead. */
function delete_product(): never
{
    $user = require_permission('products.manage');

    [$result, $image] = transact(function () use ($user): array {
        $row = lock_product(input_id());
        $id = (int) $row['id'];

        foreach (PRODUCT_USES as $table) {
            if (db_row("SELECT 1 FROM $table WHERE product_id = ? LIMIT 1", [$id])) {
                save_product_active($row, false, (int) $user['id']);
                return ['deactivated', null];
            }
        }

        db_query('DELETE FROM product_stock WHERE product_id = ?', [$id]);
        db_query('DELETE FROM products WHERE id = ?', [$id]);
        audit('products.delete', 'product', $id, ['sku' => $row['sku'], 'name' => $row['name']], (int) $user['id']);
        return ['deleted', $row['image_path']];
    });

    remove_unused_image($image);
    send_ok(['result' => $result]);
}

function set_product_active(): never
{
    $user = require_permission('products.manage');
    $active = request_body()['active'] ?? null;
    if (!is_bool($active)) {
        send_error('حالة المنتج غير صالحة.');
    }

    transact(function () use ($user, $active): void {
        $row = lock_product(input_id());
        if ($active && name_is_taken($row['name'], $row['category_id'] === null ? null : (int) $row['category_id'], (int) $row['id'])) {
            refuse('يوجد منتج مفعّل بهذا الاسم في التصنيف نفسه.', 409);
        }
        save_product_active($row, $active, (int) $user['id']);
    });

    send_ok();
}

function save_product_active(array $row, bool $active, int $userId): void
{
    if ($active === (bool) $row['is_active']) {
        return;
    }
    db_query('UPDATE products SET is_active = ? WHERE id = ?', [(int) $active, $row['id']]);
    audit($active ? 'products.activate' : 'products.deactivate', 'product', (int) $row['id'], [], $userId);
}

// ---------------------------------------------------------------------
// The product form
// ---------------------------------------------------------------------

/** The checked form; $current is the product being edited. */
function input_product(?array $current): array
{
    $body = request_body();

    $name = input_text('name');
    if ($name === '' || mb_strlen($name) > 150) {
        refuse('اكتب اسم المنتج (150 حرفاً على الأكثر).');
    }

    $kind = input_text('kind');
    if (!isset(PRODUCT_KINDS[$kind])) {
        refuse('اختر نوع المنتج.');
    }

    // Shared lock: the category cannot be deleted before this is saved.
    $category = db_row('SELECT id FROM product_categories WHERE id = ? FOR SHARE', [input_id('category_id')])
        ?? refuse('اختر التصنيف.');

    $price = null;
    if ($kind !== 'supply') {
        $price = parse_number($body['price'] ?? null, MAX_PRICE, 2);
        if (!$price) {
            refuse('سعر البيع رقم أكبر من صفر، بمنزلتين عشريتين على الأكثر.');
        }
    }

    $minimum = $kind === 'drink'
        ? (float) ($current['reorder_level'] ?? DEFAULT_MINIMUM)
        : parse_number($body['minimum'] ?? null, MAX_QUANTITY, quantity_decimals($kind))
            ?? refuse('الحد الأدنى رقم من صفر فأكثر، وعدد صحيح للمنتج الجاهز.');

    $sku = input_text('sku');
    if ($sku === '') {
        $sku = $current['sku'] ?? 'p-' . bin2hex(random_bytes(4));
    } elseif ($sku !== ($current['sku'] ?? null) && ($problem = sku_problem($sku))) {
        refuse($problem);
    }

    $unit = input_text('unit') ?: DEFAULT_UNIT;
    $alias = input_text('alias');
    if (mb_strlen($unit) > 40 || mb_strlen($alias) > 150) {
        refuse('الوحدة أو كلمات البحث أطول من المسموح.');
    }

    if (name_is_taken($name, (int) $category['id'], (int) ($current['id'] ?? 0))) {
        refuse('يوجد منتج بهذا الاسم في التصنيف نفسه.', 409);
    }

    return [
        'category_id' => (int) $category['id'],
        'sku' => $sku,
        'name' => $name,
        'alias' => $alias === '' ? null : $alias,
        'unit' => $unit,
        'price' => $price,
        'image' => input_image($current['image_path'] ?? null),
        'minimum' => $minimum,
        'kind' => $kind,
    ];
}

function product_columns(array $data): array
{
    return [
        'category_id' => $data['category_id'],
        'sku' => $data['sku'],
        'name' => $data['name'],
        'search_alias' => $data['alias'],
        'unit_name' => $data['unit'],
        'selling_price' => $data['price'],
        'image_path' => $data['image'],
        'reorder_level' => $data['minimum'],
        'is_sellable' => PRODUCT_KINDS[$data['kind']]['is_sellable'],
        'deduct_on_sale' => PRODUCT_KINDS[$data['kind']]['deduct_on_sale'],
    ];
}

function check_kind_change(array $row, string $kind): void
{
    if ($problem = kind_change_problem($kind, (float) $row['quantity_on_hand'])) {
        refuse($problem);
    }
}

function sku_taken_or_throw(PDOException $e): never
{
    if (is_duplicate_key($e)) {
        send_error('رمز SKU مستخدم لمنتج آخر.', 409);
    }
    throw $e;
}

// ---------------------------------------------------------------------
// Photos. The page uploads the file first and gets its path, then sends the
// path with the product.
// ---------------------------------------------------------------------

function upload_image(): never
{
    require_permission('products.manage');

    $file = $_FILES['image'] ?? null;
    $error = is_array($file) && is_int($file['error']) ? $file['error'] : UPLOAD_ERR_NO_FILE;
    if ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE
        || ($error === UPLOAD_ERR_OK && $file['size'] > IMAGE_MAX_BYTES)) {
        send_error('حجم الصورة أكبر من 5 ميغابايت. اختر صورة أصغر.', 413);
    }
    if ($error !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'])) {
        send_error('لم تصل الصورة. حاول مرة أخرى.', 400);
    }

    // From the file's content; its name and the type sent with it are not trusted.
    $type = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
    $size = @getimagesize($file['tmp_name']);
    if (!isset(IMAGE_EXTENSIONS[$type]) || !$size || $size['mime'] !== $type || $size[0] < 1 || $size[1] < 1) {
        send_error('الملف ليس صورة صالحة. اختر صورة JPG أو PNG أو WEBP.', 415);
    }

    remove_abandoned_images();

    $path = UPLOADS_PATH . bin2hex(random_bytes(16)) . '.' . IMAGE_EXTENSIONS[$type];
    if (!move_uploaded_file($file['tmp_name'], PROJECT_ROOT . '/' . $path)) {
        throw new RuntimeException('The uploaded photo could not be saved: check the uploads folder.');
    }

    send_ok(['path' => $path], 201);
}

function is_uploaded_path(string $path): bool
{
    return preg_match('~^' . preg_quote(UPLOADS_PATH, '~') . '[a-f0-9]{32}\.(jpg|png|webp)$~D', $path) === 1;
}

/** The product's photo: the current one when the form leaves "image" out or sends it back, none when it is ''. */
function input_image(?string $current): ?string
{
    $image = request_body()['image'] ?? null;
    if ($image === null || $image === $current) {
        return $current;
    }
    if ($image === '') {
        return null;
    }
    if (!is_string($image) || !is_uploaded_path($image) || !is_file(PROJECT_ROOT . '/' . $image)) {
        refuse('الصورة غير موجودة على الخادم. اخترها من جديد.');
    }
    return $image;
}

/** Deletes a replaced photo. The photos that came with the project stay. */
function remove_unused_image(?string $path): void
{
    if ($path !== null && is_uploaded_path($path)
        && !db_row('SELECT 1 FROM products WHERE image_path = ? LIMIT 1', [$path])) {
        @unlink(PROJECT_ROOT . '/' . $path);
    }
}

/** Photos uploaded more than a day ago whose product was never saved. */
function remove_abandoned_images(): void
{
    foreach (glob(PROJECT_ROOT . '/' . UPLOADS_PATH . '*.*') ?: [] as $file) {
        if (@filemtime($file) < time() - 86400) {
            remove_unused_image(UPLOADS_PATH . basename($file));
        }
    }
}
