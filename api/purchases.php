<?php

declare(strict_types=1);

// Purchases from suppliers. Recording one receives it at once: the database
// triggers add its quantities to the stock, and take them out again when the
// admin cancels it.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';
require __DIR__ . '/lib/customers.php';
require __DIR__ . '/lib/sales.php';
require __DIR__ . '/lib/purchases.php';

const PURCHASES_PAGE = 50;
const MAX_PURCHASE_LINES = 100;
const PURCHASE_COUNTER = 'purchase.last_no';

run_action([
    'create' => ['POST', 'create_purchase'],
    'by_key' => ['GET', 'purchase_by_key'],
    'list' => ['GET', 'list_purchases'],
    'summary' => ['GET', 'summarize_purchases'],
    'pay' => ['POST', 'pay_purchase'],
    'cancel' => ['POST', 'cancel_purchase'],
]);

// ---------------------------------------------------------------------
// Recording a purchase
// ---------------------------------------------------------------------

/**
 * {key, supplier_id, date, reference, status: paid | due, payment_method (when paid),
 *  lines: [{product_id, quantity, cost}], notes}. The same key again returns the
 * purchase it already made.
 */
function create_purchase(): never
{
    $user = require_permission('purchases.manage');

    $key = input_key(request_body()['key'] ?? null);
    $reference = input_limited('reference', 'رقم فاتورة المورد', 80);
    $notes = input_notes();
    $status = input_text('status');
    if (!in_array($status, ['paid', 'due'], true)) {
        send_error('اختر حالة الدفع.');
    }
    $input = input_purchase_lines();

    [$id, $isNew] = transact(function () use ($user, $key, $reference, $notes, $status, $input): array {
        // First, so the same request sent twice finds the purchase of the first.
        lock_counter(PURCHASE_COUNTER);
        if ($existing = find_purchase_by_key($key, $user)) {
            return [$existing, false];
        }

        $date = input_past_date('date', 'تاريخ الشراء');
        $supplier = db_row('SELECT id, name, is_active FROM suppliers WHERE id = ? FOR SHARE', [input_id('supplier_id')])
            ?? refuse('اختر المورد.', 422, 'supplier');
        if (!$supplier['is_active']) {
            refuse('هذا المورد معطّل. أعد تفعيله أولاً.', 409, 'supplier');
        }
        $methodId = $status === 'paid' ? payment_method_id(input_text('payment_method')) : null;
        $lines = checked_lines($input);

        $number = next_number(PURCHASE_COUNTER, 'P');
        db_query(
            'INSERT INTO purchases (purchase_no, request_key, supplier_id, supplier_reference, purchase_date,
                                    payment_status, paid_on, payment_method_id, paid_by, notes, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$number, $key, $supplier['id'], $reference, $date, $status, $methodId ? $date : null, $methodId,
                $methodId ? $user['id'] : null, $notes, $user['id']]
        );
        $id = (int) db()->lastInsertId();
        foreach ($lines as [$productId, $quantity, $cost]) {
            db_query(
                'INSERT INTO purchase_lines (purchase_id, product_id, quantity, unit_cost) VALUES (?, ?, ?, ?)',
                [$id, $productId, $quantity, money($cost)]
            );
        }
        db_query(
            "UPDATE purchases SET status = 'received', received_by = ?, received_at = NOW() WHERE id = ?",
            [$user['id'], $id]
        );

        audit('purchases.create', 'purchase', $id, [
            'number' => $number,
            'supplier' => $supplier['name'],
            'date' => $date,
            'total' => db_query('SELECT total_cost FROM purchases WHERE id = ?', [$id])->fetchColumn(),
            'status' => $status,
        ], (int) $user['id']);
        return [$id, true];
    }, 3);

    send_ok(purchase_by_id($id), $isNew ? 201 : 200);
}

/** ?key=: the purchase of a request whose reply was lost, or null when it made none. */
function purchase_by_key(): never
{
    $user = require_permission('purchases.manage');
    $key = input_key($_GET['key'] ?? null);
    $id = transact(fn (): ?int => find_purchase_by_key($key, $user));
    send_ok($id === null ? null : purchase_by_id($id));
}

function find_purchase_by_key(string $key, array $user): ?int
{
    $row = db_row('SELECT id, created_by FROM purchases WHERE request_key = ?', [$key]);
    if ($row && (int) $row['created_by'] !== (int) $user['id']) {
        refuse('هذا الطلب مسجل باسم موظف آخر. ابدأ فاتورة جديدة.', 409, 'key_used');
    }
    return $row ? (int) $row['id'] : null;
}

/** product id => [quantity, cost], as sent. */
function input_purchase_lines(): array
{
    $lines = request_body()['lines'] ?? null;
    if (!is_array($lines) || !$lines) {
        send_error('أضف صنفاً واحداً على الأقل.');
    }
    if (count($lines) > MAX_PURCHASE_LINES) {
        send_error('فاتورة الشراء ' . MAX_PURCHASE_LINES . ' صنف على الأكثر.');
    }

    $input = [];
    foreach ($lines as $line) {
        $id = is_array($line) ? $line['product_id'] ?? null : null;
        if (!is_int($id) || $id < 1) {
            send_error('اختر الصنف في كل سطر.');
        }
        if (isset($input[$id])) {
            send_error('الصنف مكرر. اجمع كميته في سطر واحد.');
        }
        $input[$id] = [$line['quantity'] ?? null, $line['cost'] ?? null];
    }
    return $input;
}

/** Locks the products. Returns [[product id, quantity, cost in agorot], ...]. */
function checked_lines(array $input): array
{
    $products = lock_products(array_keys($input));
    $lines = [];
    $total = 0.0;

    foreach ($input as $id => [$quantity, $cost]) {
        $product = $products[$id] ?? refuse('أحد الأصناف لم يعد موجوداً. احذفه من الفاتورة.', 409);
        $name = $product['name'];
        $kind = product_kind($product);

        if ($kind === 'drink') {
            refuse("{$name} مشروب بلا مخزون. سجّل شراء مواده، مثل البن والأكواب.");
        }
        if (!$product['is_active']) {
            refuse("{$name} معطّل. أعد تفعيله من المخزون أولاً.", 409);
        }
        $quantity = parse_number($quantity, MAX_QUANTITY, quantity_decimals($kind));
        if ($quantity === null || $quantity <= 0) {
            refuse($kind === 'supply'
                ? "كمية {$name} رقم أكبر من صفر، بثلاث منازل عشرية على الأكثر."
                : "كمية {$name} عدد صحيح أكبر من صفر.");
        }
        $cost = parse_number($cost, MAX_PRICE, 2)
            ?? refuse("تكلفة {$name} رقم من صفر فأكثر، بمنزلتين عشريتين على الأكثر.");

        $lines[] = [$id, $quantity, agorot($cost)];
        $total += $quantity * $cost;
    }
    if ($total > MAX_SUBTOTAL / 100) {
        refuse('مجموع الفاتورة أكبر من المسموح.');
    }
    return $lines;
}

/** Products and their stock, by id, in the same order as a sale so the two never wait for each other. */
function lock_products(array $ids): array
{
    $rows = db_query(
        PRODUCT_SQL . ' WHERE p.id IN (' . implode(', ', array_fill(0, count($ids), '?')) . ')
         ORDER BY p.id FOR UPDATE OF p, s',
        $ids
    )->fetchAll();
    return array_column($rows, null, 'id');
}

// ---------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------

/**
 * ?from=&to= (dates), supplier (id), status (paid | due | cancelled), q (number,
 * supplier, their invoice number or an item), before (id): newest first.
 */
function list_purchases(): never
{
    require_permission('purchases.read');
    $where = ["p.status <> 'draft'"];
    $params = [];
    $add = function (string $condition, mixed ...$values) use (&$where, &$params): void {
        $where[] = $condition;
        array_push($params, ...$values);
    };

    if ($from = query_date('from')) {
        $add('p.purchase_date >= ?', $from);
    }
    if ($to = query_date('to')) {
        $add('p.purchase_date <= ?', $to);
    }
    if ($supplier = (int) query_text('supplier')) {
        $add('p.supplier_id = ?', $supplier);
    }
    if (($search = query_text('q')) !== '') {
        $like = like_pattern($search);
        $add('(p.purchase_no LIKE ? OR p.supplier_reference LIKE ? OR s.name LIKE ? OR EXISTS (
                SELECT 1 FROM purchase_lines AS l JOIN products AS i ON i.id = l.product_id
                WHERE l.purchase_id = p.id AND i.name LIKE ?))', $like, $like, $like, $like);
    }

    $counts = db_row(
        "SELECT COUNT(*) AS total, COALESCE(SUM(p.status = 'cancelled'), 0) AS cancelled,
                COALESCE(SUM(p.status = 'received' AND p.payment_status = 'paid'), 0) AS paid,
                COALESCE(SUM(p.status = 'received' AND p.payment_status = 'due'), 0) AS due,
                COALESCE(SUM(IF(p.status = 'received' AND p.payment_status = 'paid', p.total_cost, 0)), 0) AS paid_amount,
                COALESCE(SUM(IF(p.status = 'received' AND p.payment_status = 'due', p.total_cost, 0)), 0) AS due_amount
         FROM purchases AS p JOIN suppliers AS s ON s.id = p.supplier_id WHERE " . implode(' AND ', $where),
        $params
    );

    $add(match (query_text('status')) {
        '' => 'TRUE',
        'paid' => "p.status = 'received' AND p.payment_status = 'paid'",
        'due' => "p.status = 'received' AND p.payment_status = 'due'",
        'cancelled' => "p.status = 'cancelled'",
        default => send_error('حالة الفاتورة غير معروفة.'),
    });
    if ($before = (int) query_text('before')) {
        $add('(p.purchase_date, p.id) < (SELECT b.purchase_date, b.id FROM purchases AS b WHERE b.id = ?)', $before);
    }
    $rows = db_query(
        PURCHASE_SQL . ' WHERE ' . implode(' AND ', $where)
            . ' ORDER BY p.purchase_date DESC, p.id DESC LIMIT ' . (PURCHASES_PAGE + 1),
        $params
    )->fetchAll();

    send_ok([
        'items' => purchase_views(array_slice($rows, 0, PURCHASES_PAGE)),
        'more' => count($rows) > PURCHASES_PAGE,
        'counts' => ['all' => (int) $counts['total'], 'paid' => (int) $counts['paid'],
            'due' => (int) $counts['due'], 'cancelled' => (int) $counts['cancelled']],
        'amounts' => ['paid' => (float) $counts['paid_amount'], 'due' => (float) $counts['due_amount']],
    ]);
}

/** The tiles, the last supplier and cost of each product, and the payment methods. */
function summarize_purchases(): never
{
    require_permission('purchases.read');

    $month = db_row(
        "SELECT COUNT(*) AS count, COALESCE(SUM(total_cost), 0) AS amount,
                COALESCE(SUM(IF(payment_status = 'paid', total_cost, 0)), 0) AS paid,
                COUNT(DISTINCT supplier_id) AS suppliers
         FROM purchases WHERE status = 'received' AND purchase_date >= ?",
        [date('Y-m-01')]
    );
    $due = db_row(
        "SELECT COUNT(*) AS count, COALESCE(SUM(total_cost), 0) AS amount, COUNT(DISTINCT supplier_id) AS suppliers
         FROM purchases WHERE status = 'received' AND payment_status = 'due'"
    );
    $last = db_query(
        "SELECT product_id, supplier_id, unit_cost FROM (
           SELECT l.product_id, p.supplier_id, l.unit_cost,
                  ROW_NUMBER() OVER (PARTITION BY l.product_id ORDER BY p.purchase_date DESC, p.id DESC) AS place
           FROM purchase_lines AS l JOIN purchases AS p ON p.id = l.purchase_id
           WHERE p.status = 'received') AS ranked
         WHERE place = 1"
    )->fetchAll();

    $numbers = fn (array $row): array => array_map(floatval(...), $row);
    send_ok([
        'month' => $numbers($month),
        'due' => $numbers($due),
        'last' => array_map(fn (array $row): array => [
            'product_id' => (int) $row['product_id'],
            'supplier_id' => (int) $row['supplier_id'],
            'cost' => (float) $row['unit_cost'],
        ], $last),
        'payments' => payment_choices(),
    ]);
}

// ---------------------------------------------------------------------
// Paying what is owed, and cancelling
// ---------------------------------------------------------------------

function lock_purchase(): array
{
    $purchase = db_row("SELECT * FROM purchases WHERE id = ? AND status <> 'draft' FOR UPDATE", [input_id()])
        ?? refuse('فاتورة الشراء غير موجودة.', 404);
    if ($purchase['status'] === 'cancelled') {
        refuse('فاتورة الشراء ملغاة من قبل.', 409);
    }
    return $purchase;
}

/** {id, paid_on, payment_method}: a due purchase becomes paid. */
function pay_purchase(): never
{
    $user = require_permission('purchases.pay');

    $id = transact(function () use ($user): int {
        $purchase = lock_purchase();
        if ($purchase['payment_status'] !== 'due') {
            refuse('فاتورة الشراء مدفوعة من قبل.', 409);
        }
        $date = input_past_date('paid_on', 'تاريخ الدفع', $purchase['purchase_date']);
        $methodId = payment_method_id(input_text('payment_method'));

        db_query(
            "UPDATE purchases SET payment_status = 'paid', paid_on = ?, payment_method_id = ?, paid_by = ? WHERE id = ?",
            [$date, $methodId, $user['id'], $purchase['id']]
        );
        audit('purchases.pay', 'purchase', (int) $purchase['id'], [
            'number' => $purchase['purchase_no'], 'total' => $purchase['total_cost'],
            'date' => $date, 'payment' => input_text('payment_method'),
        ], (int) $user['id']);
        return (int) $purchase['id'];
    });

    send_ok(purchase_by_id($id));
}

/** {id, reason}: its quantities leave the stock; refused when some were already used. */
function cancel_purchase(): never
{
    $user = require_permission('purchases.cancel');
    $reason = input_reason();

    $id = transact(function () use ($user, $reason): int {
        $purchase = lock_purchase();
        $lines = db_query('SELECT product_id, quantity FROM purchase_lines WHERE purchase_id = ?', [$purchase['id']])
            ->fetchAll(PDO::FETCH_KEY_PAIR);

        $short = [];
        foreach (lock_products(array_keys($lines)) as $productId => $product) {
            if ((float) $product['quantity_on_hand'] < (float) $lines[$productId]) {
                $short[] = sprintf('%s (المتوفر %s، وفي الفاتورة %s)', $product['name'],
                    format_quantity((float) $product['quantity_on_hand']), format_quantity((float) $lines[$productId]));
            }
        }
        if ($short) {
            refuse('لا يمكن الإلغاء، لأن جزءاً من الكمية خرج من المخزون: ' . implode('، ', $short) . '.', 409, 'stock');
        }

        db_query(
            "UPDATE purchases SET status = 'cancelled', cancelled_at = NOW(), cancelled_by = ?, cancel_reason = ? WHERE id = ?",
            [$user['id'], $reason, $purchase['id']]
        );
        audit('purchases.cancel', 'purchase', (int) $purchase['id'], [
            'number' => $purchase['purchase_no'], 'total' => $purchase['total_cost'], 'reason' => $reason,
        ], (int) $user['id']);
        return (int) $purchase['id'];
    }, 3);

    send_ok(purchase_by_id($id));
}
