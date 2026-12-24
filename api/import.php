<?php

declare(strict_types=1);

// Products from an Excel file. The page reads the file and sends its rows;
// every row is checked here, for the preview and again when confirming.
//
//   preview  what each row will do. Changes nothing. Returns a token.
//   confirm  the same rows with the token: all of them in one transaction, or
//            none. Refused when anything changed since the preview.
//
// Rows match products by SKU. An empty cell leaves an existing product's value
// as it is. Quantities are recorded as one stock count.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';

const IMPORT_MAX_ROWS = 1000;

run_action([
    'preview' => ['POST', 'preview_import'],
    'confirm' => ['POST', 'confirm_import'],
]);

function preview_import(): never
{
    require_import_permission();
    $plan = plan_import(input_rows(), false);

    send_ok([
        'rows' => array_map(fn (array $row): array => array_diff_key($row, ['columns' => 0, 'id' => 0]), $plan),
        'counts' => plan_counts($plan),
        'token' => plan_token($plan),
    ]);
}

function confirm_import(): never
{
    $user = require_import_permission();
    $rows = input_rows();
    $token = input_text('token');
    $file = mb_substr(input_text('file'), 0, 100);

    try {
        $counts = transact(function () use ($user, $rows, $token, $file): array {
            $plan = plan_import($rows, true);
            $counts = plan_counts($plan);

            if (!hash_equals(plan_token($plan), $token)) {
                refuse('تغيّرت المنتجات أو الكميات بعد المعاينة، فلم يُستورد شيء. راجع المعاينة الجديدة ثم أكّد.', 409, 'preview_outdated');
            }
            if ($counts['error'] > 0) {
                refuse('في الملف أخطاء. صحّحها ثم أعد رفعه.');
            }
            if ($counts['create'] + $counts['update'] === 0) {
                refuse('لا يوجد في الملف ما يتغيّر.');
            }

            apply_import($plan, $file, $counts, (int) $user['id']);
            return $counts;
        });
    } catch (PDOException $e) {
        // The same SKU was added by someone else at this moment.
        if (is_duplicate_key($e)) {
            send_error('أُضيف منتج بالرمز نفسه أثناء الاستيراد، فلم يُستورد شيء. راجع المعاينة الجديدة ثم أكّد.', 409, 'preview_outdated');
        }
        throw $e;
    }

    send_ok($counts);
}

function require_import_permission(): array
{
    require_permission('products.manage');
    return require_permission('inventory.count.manage');
}

function apply_import(array $plan, string $file, array $counts, int $userId): void
{
    $lines = [];
    $log = [];

    foreach ($plan as $row) {
        if ($row['action'] === 'same') {
            continue;
        }
        $columns = $row['columns'];
        $id = $row['id'];
        if ($row['action'] === 'create') {
            db_query(
                'INSERT INTO products (' . implode(', ', array_keys($columns)) . ')
                 VALUES (' . implode(', ', array_fill(0, count($columns), '?')) . ')',
                array_values($columns)
            );
            $id = (int) db()->lastInsertId();
        } elseif ($columns) {
            db_query(
                'UPDATE products SET ' . implode(', ', array_map(fn ($c) => "$c = ?", array_keys($columns))) . ' WHERE id = ?',
                [...array_values($columns), $id]
            );
        }

        if ($row['quantity']['to'] !== $row['quantity']['from']) {
            $lines[] = [$id, $row['quantity']['from'], $row['quantity']['to']];
        }
        $log[] = ['id' => $id, 'sku' => $row['sku'], 'action' => $row['action'], 'changes' => $row['changes']]
            + ($row['action'] === 'create' ? ['columns' => $columns, 'quantity' => $row['quantity']['to']] : []);
    }

    $countId = $lines
        ? post_stock_count($lines, 'استيراد من Excel' . ($file === '' ? '' : ": $file"), $userId)
        : null;

    audit('products.import', 'stock_count', $countId, ['file' => $file, 'counts' => $counts, 'products' => $log], $userId);
}

// ---------------------------------------------------------------------
// The plan: what each row does
// ---------------------------------------------------------------------

function plan_counts(array $plan): array
{
    return array_count_values(array_column($plan, 'action')) + ['create' => 0, 'update' => 0, 'same' => 0, 'error' => 0];
}

function plan_token(array $plan): string
{
    return hash('sha256', json_encode($plan, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION));
}

/** The rows as sent: [['row' => 2, 'sku' => '...', ...], ...], every cell as trimmed text. */
function input_rows(): array
{
    $rows = request_body()['rows'] ?? null;
    if (!is_array($rows) || !array_is_list($rows) || !$rows) {
        send_error('لا توجد صفوف في الملف.');
    }
    if (count($rows) > IMPORT_MAX_ROWS) {
        send_error('الملف أكبر من ' . IMPORT_MAX_ROWS . ' صف. قسّمه إلى ملفات أصغر.');
    }

    $result = [];
    foreach ($rows as $row) {
        if (!is_array($row) || !is_int($row['row'] ?? null)) {
            send_error('البيانات المرسلة غير صالحة.', 400);
        }
        $clean = ['row' => $row['row']];
        foreach (['sku', 'name', 'kind', 'category', 'price', 'minimum', 'quantity'] as $key) {
            $cell = $row[$key] ?? '';
            $clean[$key] = is_scalar($cell) ? clean_cell((string) $cell) : '';
        }
        $result[] = $clean;
    }
    return $result;
}

function clean_cell(string $text): string
{
    // Spaces of every kind and the invisible direction marks Excel files carry.
    $text = preg_replace('/[\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{FEFF}]/u', '', $text) ?? '';
    return trim(preg_replace('/[\s\x{00A0}]+/u', ' ', $text) ?? '');
}

/** A number cell, with Arabic digits allowed: "١٢٫٥" is 12.5. */
function number_cell(string $text, float $max, int $decimals): ?float
{
    return parse_number(strtr($text, [
        '٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4',
        '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9', '٫' => '.',
    ]), $max, $decimals);
}

function text_key(string $text): string
{
    return mb_strtolower(clean_cell($text));
}

function plan_import(array $rows, bool $lock): array
{
    $categories = [];
    foreach (db_query('SELECT id, code, name FROM product_categories' . ($lock ? ' FOR SHARE' : ''))->fetchAll() as $category) {
        $categories[text_key($category['name'])] = $category;
    }
    $categoryById = array_column($categories, null, 'id');

    $products = [];
    foreach (db_query(PRODUCT_SQL . ' ORDER BY p.id' . ($lock ? ' FOR UPDATE OF p, s' : ''))->fetchAll() as $product) {
        $products[text_key($product['sku'])] = $product;
    }

    $kinds = [];
    foreach (PRODUCT_KINDS as $key => $kind) {
        $kinds[text_key($kind['label'])] = $key;
    }

    $firstRow = [];
    $plan = [];
    foreach ($rows as $row) {
        $key = text_key($row['sku']);
        $plan[] = plan_row($row, $products[$key] ?? null, $categories, $categoryById, $kinds, $firstRow[$key] ?? null);
        if ($key !== '') {
            $firstRow[$key] ??= $row['row'];
        }
    }

    return mark_repeated_names($plan, $products);
}

function plan_row(array $row, ?array $product, array $categories, array $categoryById, array $kinds, ?int $repeatOf): array
{
    $errors = [];
    $sku = $product['sku'] ?? $row['sku'];

    if ($row['sku'] === '') {
        $errors[] = 'رمز SKU فارغ.';
    } elseif ($repeatOf !== null) {
        $errors[] = "رمز SKU مكرر في الصف $repeatOf.";
    } elseif (!$product && ($problem = sku_problem($sku))) {
        $errors[] = $problem;
    }
    if ($product && !$product['is_active']) {
        $errors[] = 'هذا المنتج معطّل. أعد تفعيله من شاشة المخزون أولاً.';
    }

    $name = $row['name'] !== '' ? $row['name'] : ($product['name'] ?? '');
    if ($name === '' || mb_strlen($name) > 150) {
        $errors[] = $name === '' ? 'الاسم فارغ.' : 'الاسم أطول من 150 حرفاً.';
    }

    $category = $product && $product['category_id'] !== null ? $categoryById[$product['category_id']] : null;
    if ($row['category'] !== '') {
        $category = $categories[text_key($row['category'])] ?? null;
        if (!$category) {
            $errors[] = "التصنيف \"{$row['category']}\" غير موجود. أضفه من شاشة المخزون أو صحّح اسمه.";
        }
    } elseif (!$category) {
        $errors[] = 'التصنيف فارغ.';
    }

    // An empty kind: the product's own, or a suggestion for a new one.
    $suggested = false;
    if ($row['kind'] !== '') {
        $kind = $kinds[text_key($row['kind'])] ?? null;
        if ($kind === null) {
            $errors[] = "النوع \"{$row['kind']}\" غير معروف. القيم: " . implode('، ', array_column(PRODUCT_KINDS, 'label')) . '.';
        }
    } elseif ($product) {
        $kind = product_kind($product);
    } else {
        $suggested = true;
        $kind = match (true) {
            $row['price'] === '' => 'supply',
            ($category['code'] ?? '') === 'drinks' => 'drink',
            default => 'ready',
        };
    }

    $oldPrice = isset($product['selling_price']) ? (float) $product['selling_price'] : null;
    $price = $oldPrice;
    if ($kind === 'supply') {
        $price = null;
        if ($row['price'] !== '') {
            $errors[] = 'مادة المشروبات لا تُباع: اترك السعر فارغاً، أو غيّر النوع.';
        }
    } elseif ($row['price'] !== '') {
        $price = number_cell($row['price'], MAX_PRICE, 2);
        if (!$price) {
            $errors[] = 'السعر رقم أكبر من صفر، بمنزلتين عشريتين على الأكثر.';
        }
    } elseif ($kind !== null && !$price) {
        $errors[] = 'السعر فارغ.';
    }

    $decimals = quantity_decimals($kind ?? 'supply');
    $oldMinimum = $product ? (float) $product['reorder_level'] : null;
    $minimum = $oldMinimum ?? (float) DEFAULT_MINIMUM;
    if ($row['minimum'] !== '') {
        $minimum = number_cell($row['minimum'], MAX_QUANTITY, $decimals);
        if ($minimum === null) {
            $errors[] = 'الحد الأدنى ' . ($decimals ? 'رقم من صفر فأكثر.' : 'عدد صحيح من صفر فأكثر.');
        }
    }

    $from = $product ? (float) $product['quantity_on_hand'] : 0.0;
    $to = $from;
    if ($row['quantity'] !== '') {
        $to = number_cell($row['quantity'], MAX_QUANTITY, $decimals);
        if ($to === null) {
            $errors[] = 'الكمية ' . ($decimals ? 'رقم من صفر فأكثر.' : 'عدد صحيح من صفر فأكثر.');
        }
    }
    if ($kind !== null && $to !== null && ($problem = kind_change_problem($kind, $to))) {
        $errors[] = $kind === 'drink' ? 'المشروب بلا مخزون: اترك الكمية فارغة أو صفراً.' : $problem;
    }

    $result = [
        'row' => $row['row'],
        'sku' => $sku,
        'name' => $name,
        'category' => $category['name'] ?? $row['category'],
        'kind' => $kind,
        'kind_suggested' => $suggested,
        'price' => $price,
        'minimum' => $minimum,
        'quantity' => ['from' => $from, 'to' => $to],
        'changes' => [],
        'errors' => $errors,
        'id' => $product ? (int) $product['id'] : null,
        'columns' => [],
    ];
    if ($errors) {
        return ['action' => 'error'] + $result;
    }

    $flags = ['is_sellable' => PRODUCT_KINDS[$kind]['is_sellable'], 'deduct_on_sale' => PRODUCT_KINDS[$kind]['deduct_on_sale']];
    if (!$product) {
        $result['columns'] = [
            'category_id' => (int) $category['id'], 'sku' => $sku, 'name' => $name,
            'selling_price' => $price, 'reorder_level' => $minimum,
        ] + $flags;
        return ['action' => 'create'] + $result;
    }

    $change = function (string $label, mixed $old, mixed $new, array $columns) use (&$result): void {
        if ($old !== $new) {
            $result['changes'][] = ['field' => $label, 'from' => $old, 'to' => $new];
            $result['columns'] += $columns;
        }
    };
    $change('الاسم', $product['name'], $name, ['name' => $name]);
    $change('التصنيف', $product['category_name'], $category['name'], ['category_id' => (int) $category['id']]);
    $change('النوع', PRODUCT_KINDS[product_kind($product)]['label'], PRODUCT_KINDS[$kind]['label'], $flags);
    $change('السعر', $oldPrice, $price, ['selling_price' => $price]);
    $change('الحد الأدنى', $oldMinimum, $minimum, ['reorder_level' => $minimum]);
    $change('الكمية', $from, $to, []);

    return ['action' => $result['changes'] ? 'update' : 'same'] + $result;
}

/** Two active products of one category cannot end up with the same name. */
function mark_repeated_names(array $plan, array $products): array
{
    $nameKey = fn (string $name, string $category): string => text_key($name) . "\n" . text_key($category);

    $taken = [];
    foreach ($products as $product) {
        if ($product['is_active']) {
            $taken[$nameKey($product['name'], $product['category_name'] ?? '')][(int) $product['id']] = 'منتج موجود';
        }
    }
    // The names as they will be after the import.
    foreach ($plan as $row) {
        $product = $row['action'] === 'error' ? null : $products[text_key($row['sku'])] ?? null;
        if ($product) {
            unset($taken[$nameKey($product['name'], $product['category_name'] ?? '')][$row['id']]);
        }
    }
    foreach ($plan as $row) {
        if ($row['action'] !== 'error') {
            $taken[$nameKey($row['name'], $row['category'])][$row['id'] ?? "row{$row['row']}"] = "الصف {$row['row']}";
        }
    }

    foreach ($plan as &$row) {
        $renamed = $row['action'] === 'create'
            || array_intersect(['الاسم', 'التصنيف'], array_column($row['changes'], 'field'));
        if ($row['action'] === 'error' || !$renamed) {
            continue;
        }
        $others = array_diff_key(
            $taken[$nameKey($row['name'], $row['category'])],
            [$row['id'] ?? "row{$row['row']}" => 0]
        );
        if ($others) {
            $row['action'] = 'error';
            $row['errors'][] = 'يوجد منتج آخر بهذا الاسم في التصنيف نفسه (' . reset($others) . ').';
        }
    }
    unset($row);

    return $plan;
}
