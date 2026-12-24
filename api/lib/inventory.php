<?php

declare(strict_types=1);

// Products and stock: the rules shared by products.php, inventory.php,
// categories.php and import.php.

/**
 * The three kinds of product, as two columns of `products`:
 * ready-made leaves the stock with each sale, a drink holds no stock, and a
 * drink supply is not sold: it leaves by internal consumption.
 */
const PRODUCT_KINDS = [
    'ready' => ['label' => 'جاهز', 'is_sellable' => 1, 'deduct_on_sale' => 1],
    'drink' => ['label' => 'مشروب', 'is_sellable' => 1, 'deduct_on_sale' => 0],
    'supply' => ['label' => 'مادة مشروبات', 'is_sellable' => 0, 'deduct_on_sale' => 0],
];

const MAX_QUANTITY = 999999;
const MAX_PRICE = 99999;
const DEFAULT_UNIT = 'حبة';
const DEFAULT_MINIMUM = 10;
const UPLOADS_PATH = 'assets/images/Products/uploads/';
const PROJECT_ROOT = API_ROOT . '/..';

function product_kind(array $row): string
{
    return match (true) {
        !$row['is_sellable'] => 'supply',
        (bool) $row['deduct_on_sale'] => 'ready',
        default => 'drink',
    };
}

/** Only products that hold stock have a state, alerts and movements. */
const TRACKED_SQL = '(p.deduct_on_sale = TRUE OR p.is_sellable = FALSE)';

const PRODUCT_SQL =
    'SELECT p.id, p.sku, p.name, p.search_alias, p.unit_name, p.selling_price, p.image_path, p.reorder_level,
            p.is_sellable, p.deduct_on_sale, p.is_active, p.category_id,
            c.name AS category_name, c.code AS category_code, s.quantity_on_hand
     FROM products AS p
     JOIN product_stock AS s ON s.product_id = p.id
     LEFT JOIN product_categories AS c ON c.id = p.category_id';

/** A product as the pages read it. */
function product_view(array $row): array
{
    return [
        'id' => (int) $row['id'],
        'sku' => $row['sku'],
        'name' => $row['name'],
        'alias' => $row['search_alias'] ?? '',
        'kind' => product_kind($row),
        'category_id' => $row['category_id'] === null ? null : (int) $row['category_id'],
        'category' => $row['category_name'] ?? '',
        'category_code' => $row['category_code'] ?? '',
        'unit' => $row['unit_name'],
        'price' => $row['selling_price'] === null ? null : (float) $row['selling_price'],
        'quantity' => (float) $row['quantity_on_hand'],
        'minimum' => (float) $row['reorder_level'],
        'image' => $row['image_path'] ?? '',
        'active' => (bool) $row['is_active'],
    ];
}

/** Locks one product and its stock until the transaction ends. */
function lock_product(?int $id): array
{
    $row = $id === null ? null : db_row(PRODUCT_SQL . ' WHERE p.id = ? FOR UPDATE OF p, s', [$id]);
    return $row ?? refuse('هذا المنتج غير موجود.', 404);
}

function input_id(string $key = 'id'): ?int
{
    $id = filter_var(request_body()[$key] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    return $id === false ? null : $id;
}

/** "1.5" or 1.5 as a number from 0 to $max with at most $decimals decimals; null when it is not one. */
function parse_number(mixed $value, float $max, int $decimals): ?float
{
    if (!is_int($value) && !is_float($value) && !is_string($value)) {
        return null;
    }
    if (is_string($value) && !preg_match('/^\d+(\.\d+)?$/D', $value)) {
        return null;
    }
    $number = (float) $value;
    if (!is_finite($number) || $number < 0 || $number > $max || abs(round($number, $decimals) - $number) > 1e-9) {
        return null;
    }
    return round($number, $decimals);
}

/** Supplies can be weighed (1.5 kg); a ready-made item is counted in whole pieces. */
function quantity_decimals(string $kind): int
{
    return $kind === 'supply' ? 3 : 0;
}

/** 12.000 -> "12", 1.500 -> "1.5". */
function format_quantity(float $quantity): string
{
    return rtrim(rtrim(number_format($quantity, 3, '.', ''), '0'), '.');
}

function input_quantity(string $key, string $kind): float
{
    $decimals = quantity_decimals($kind);
    return parse_number(request_body()[$key] ?? null, MAX_QUANTITY, $decimals)
        ?? refuse($decimals === 0 ? 'الكمية عدد صحيح، من صفر فأكثر.' : 'الكمية رقم من صفر فأكثر، بثلاث منازل عشرية على الأكثر.');
}

function input_notes(): ?string
{
    $notes = input_text('notes');
    if (mb_strlen($notes) > 255) {
        send_error('الملاحظة 255 حرفاً على الأكثر.');
    }
    return $notes === '' ? null : $notes;
}

function name_is_taken(string $name, ?int $categoryId, int $exceptId): bool
{
    return db_row(
        'SELECT 1 FROM products WHERE name = ? AND category_id <=> ? AND id <> ? AND is_active = TRUE LIMIT 1',
        [$name, $categoryId, $exceptId]
    ) !== null;
}

// ---------------------------------------------------------------------
// Stock changes. Call inside a transaction, with the products locked. The
// triggers write inventory_movements and product_stock.
// ---------------------------------------------------------------------

/** Internal consumption or damage of one product. Returns the operation's id. */
function post_operation(string $type, int $productId, float $quantity, string $date, ?string $notes, int $userId): int
{
    db_query(
        'INSERT INTO inventory_operations (operation_type, operation_date, notes, created_by) VALUES (?, ?, ?, ?)',
        [$type, $date, $notes, $userId]
    );
    $id = (int) db()->lastInsertId();
    db_query(
        'INSERT INTO inventory_operation_lines (operation_id, product_id, quantity) VALUES (?, ?, ?)',
        [$id, $productId, $quantity]
    );
    db_query(
        "UPDATE inventory_operations SET status = 'posted', posted_by = ?, posted_at = NOW() WHERE id = ?",
        [$userId, $id]
    );
    return $id;
}

/**
 * A stock count: sets each product to what was counted.
 * $lines: [[product id, quantity in stock now, counted quantity], ...]
 */
function post_stock_count(array $lines, ?string $notes, int $userId): int
{
    db_query('INSERT INTO stock_counts (notes, created_by) VALUES (?, ?)', [$notes, $userId]);
    $id = (int) db()->lastInsertId();
    foreach ($lines as [$productId, $expected, $counted]) {
        db_query(
            'INSERT INTO stock_count_lines (stock_count_id, product_id, expected_quantity, counted_quantity)
             VALUES (?, ?, ?, ?)',
            [$id, $productId, $expected, $counted]
        );
    }
    db_query(
        "UPDATE stock_counts SET status = 'posted', posted_by = ?, posted_at = NOW() WHERE id = ?",
        [$userId, $id]
    );
    return $id;
}

// ---------------------------------------------------------------------
// Checks shared by the product form and the Excel import: the problem, or null
// ---------------------------------------------------------------------

function sku_problem(string $sku): ?string
{
    if (!preg_match('/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/D', $sku)) {
        return 'رمز SKU أحرف إنجليزية وأرقام و . _ - فقط، دون مسافات (80 على الأكثر).';
    }
    // sub-day, sub-week, sub-month: the subscription plans on the cashier.
    if (stripos($sku, 'sub-') === 0) {
        return 'رمز SKU لا يبدأ بـ sub- لأنه محجوز للاشتراكات.';
    }
    return null;
}

function kind_change_problem(string $kind, float $quantity): ?string
{
    if ($kind === 'drink' && $quantity > 0) {
        return 'المشروب بلا مخزون. سجّل جرداً بكمية صفر أولاً، ثم غيّر النوع.';
    }
    if ($kind === 'ready' && floor($quantity) !== $quantity) {
        return 'المنتج الجاهز كميته عدد صحيح. صحّح الكمية بالجرد أولاً، ثم غيّر النوع.';
    }
    return null;
}
