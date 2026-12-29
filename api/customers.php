<?php

declare(strict_types=1);

// Customers: search for the cashier, the list and the file of the customers
// screen, add and edit. A customer is never deleted: invoices keep them.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';
require __DIR__ . '/lib/customers.php';
require __DIR__ . '/lib/invoices.php';
require __DIR__ . '/lib/subscriptions.php';

const SEARCH_LIMIT = 8;
const CUSTOMERS_PAGE = 50;
const FILE_INVOICES = 100;

/** The customers with the last day of their valid subscriptions, and its state. */
const CUSTOMER_LIST_SQL =
    "SELECT " . CUSTOMER_COLUMNS . ", s.ends_on,
            CASE
              WHEN s.ends_on IS NULL THEN 'none'
              WHEN s.ends_on < CURRENT_DATE THEN 'expired'
              WHEN s.last_start > CURRENT_DATE THEN 'active'
              WHEN s.ends_on <= CURRENT_DATE + INTERVAL " . SOON_DAYS . " DAY THEN 'soon'
              ELSE 'active'
            END AS subscription_status
     FROM customers AS c
     LEFT JOIN (
       SELECT customer_id, MAX(ends_on) AS ends_on, MAX(starts_on) AS last_start FROM subscriptions WHERE status = 'valid' GROUP BY customer_id
     ) AS s ON s.customer_id = c.id";

run_action([
    'search' => ['GET', 'search_customers'],
    'list' => ['GET', 'list_customers'],
    'get' => ['GET', 'get_customer'],
    'invoices' => ['GET', 'older_invoices'],
    'create' => ['POST', 'create_customer'],
    'update' => ['POST', 'update_customer'],
]);

/** The first matches of a name or a phone, while it is being typed. */
function search_customers(): never
{
    require_permission('customers.read');

    $search = query_text('q');
    if ($search === '') {
        send_ok([]);
    }

    [$condition, $params] = customer_search($search);
    $rows = db_query(
        'SELECT ' . CUSTOMER_COLUMNS . " FROM customers AS c WHERE $condition ORDER BY c.full_name, c.id LIMIT " . SEARCH_LIMIT,
        $params
    )->fetchAll();

    send_ok(array_map(customer_view(...), $rows));
}

/** ?q=&status=active|soon|expired|none&group=new|subscribed&before=<id>: newest first. */
function list_customers(): never
{
    $user = require_permission('customers.read');
    $where = ['TRUE'];
    $params = [];

    if (($search = query_text('q')) !== '') {
        [$where[], $params] = customer_search($search);
    }
    if (($status = query_text('status')) !== '') {
        $where[] = 'l.subscription_status = ?';
        $params[] = $status;
    }
    $where[] = match (query_text('group')) {
        '' => 'TRUE',
        'new' => "l.joined_on >= DATE_FORMAT(CURRENT_DATE, '%Y-%m-01')",
        'subscribed' => "l.subscription_status <> 'none'",
        default => send_error('التصفية غير معروفة.'),
    };
    $condition = str_replace('c.', 'l.', implode(' AND ', $where));
    $list = '(' . CUSTOMER_LIST_SQL . ') AS l';

    $matched = (int) db_query("SELECT COUNT(*) FROM $list WHERE $condition", $params)->fetchColumn();

    if ($before = (int) query_text('before')) {
        $condition .= ' AND l.id < ?';
        $params[] = $before;
    }
    $rows = db_query(
        "SELECT l.* FROM $list WHERE $condition ORDER BY l.id DESC LIMIT " . (CUSTOMERS_PAGE + 1),
        $params
    )->fetchAll();
    $more = count($rows) > CUSTOMERS_PAGE;
    $rows = array_slice($rows, 0, CUSTOMERS_PAGE);

    $counts = db_row(
        "SELECT COUNT(*) AS total,
                COALESCE(SUM(l.joined_on >= DATE_FORMAT(CURRENT_DATE, '%Y-%m-01')), 0) AS new,
                COALESCE(SUM(l.subscription_status = 'active'), 0) AS active,
                COALESCE(SUM(l.subscription_status = 'soon'), 0) AS soon,
                COALESCE(SUM(l.subscription_status = 'expired'), 0) AS expired,
                COALESCE(SUM(l.subscription_status = 'none'), 0) AS none
         FROM $list"
    );

    $totals = invoice_totals($user, array_column($rows, 'id'));
    send_ok([
        'items' => array_map(fn (array $row): array => list_view($row, $totals), $rows),
        'matched' => $matched,
        'more' => $more,
        'counts' => array_map(intval(...), $counts),
    ]);
}

/** One customer with their invoices (those the user may see); subscriptions and cards for subscriptions.read. */
function get_customer(): never
{
    $user = require_permission('customers.read');
    $id = (int) query_text('id');

    $row = db_row(CUSTOMER_LIST_SQL . ' WHERE c.id = ?', [$id]) ?? send_error('هذا العميل غير موجود.', 404);

    $subscriptions = [];
    if (in_array('subscriptions.read', $user['permissions'], true)) {
        $rows = db_query(SUBSCRIPTION_SQL . ' WHERE s.customer_id = ? ORDER BY s.starts_on DESC, s.id DESC', [$id])->fetchAll();
        $subscriptions = with_cards(array_map(subscription_view(...), $rows));
    }

    send_ok(list_view($row, invoice_totals($user, [$id])) + [
        ...customer_invoices($user, $id),
        'subscriptions' => $subscriptions,
    ]);
}

/** ?id=&before=<invoice id>: the invoices before those that "get" sent, for the history. */
function older_invoices(): never
{
    $user = require_permission('customers.read');
    send_ok(customer_invoices($user, (int) query_text('id'), (int) query_text('before')));
}

function create_customer(): never
{
    $user = require_permission('customers.create');
    $values = customer_input() + ['email' => null, 'joined_on' => date('Y-m-d')];

    $id = save_customer($values, function () use ($values, $user): int {
        db_query(
            'INSERT INTO customers (full_name, phone, email, joined_on, created_by) VALUES (?, ?, ?, ?, ?)',
            [$values['full_name'], $values['phone'], $values['email'], $values['joined_on'], $user['id']]
        );
        $id = (int) db()->lastInsertId();
        audit('customers.create', 'customer', $id, $values, (int) $user['id']);
        return $id;
    });

    send_ok(find_customer($id), 201);
}

function update_customer(): never
{
    $user = require_permission('customers.manage');
    $id = input_id();
    $values = customer_input();

    save_customer($values, function () use ($values, $user, $id): void {
        $before = db_row('SELECT * FROM customers WHERE id = ? FOR UPDATE', [$id])
            ?? refuse('هذا العميل غير موجود.', 404);

        $changes = [];
        foreach ($values as $column => $value) {
            if ($value !== $before[$column]) {
                $changes[$column] = ['from' => $before[$column], 'to' => $value];
            }
        }
        if (!$changes) {
            return;
        }

        $set = implode(', ', array_map(fn (string $column): string => "$column = ?", array_keys($changes)));
        db_query("UPDATE customers SET $set WHERE id = ?", [...array_column($changes, 'to'), $id]);
        audit('customers.update', 'customer', $id, $changes, (int) $user['id']);
    });

    send_ok(find_customer($id));
}

// ---------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------

function query_text(string $key): string
{
    $value = $_GET[$key] ?? '';
    return is_string($value) ? trim($value) : '';
}

/** [condition, params] of a search by name or phone. */
function customer_search(string $search): array
{
    $phone = phone_pattern($search);
    return $phone === null
        ? ['c.full_name LIKE ?', [like_pattern($search)]]
        : ['(c.full_name LIKE ? OR c.phone LIKE ?)', [like_pattern($search), $phone]];
}

/** The newest invoices of a customer (those the user may see), and if there are older ones. */
function customer_invoices(array $user, int $id, int $before = 0): array
{
    [$scope, $params] = invoice_scope($user);
    $rows = db_query(
        INVOICE_SQL . " WHERE i.customer_id = ? AND $scope" . ($before ? ' AND i.id < ?' : '')
            . ' ORDER BY i.id DESC LIMIT ' . (FILE_INVOICES + 1),
        [$id, ...$params, ...($before ? [$before] : [])]
    )->fetchAll();

    return [
        'invoices' => invoice_views(array_slice($rows, 0, FILE_INVOICES)),
        'more_invoices' => count($rows) > FILE_INVOICES,
    ];
}

function list_view(array $row, array $totals): array
{
    return customer_view($row) + [
        'status' => $row['subscription_status'],
        'ends' => $row['ends_on'],
        'paid' => $totals[$row['id']]['paid'] ?? 0.0,
        'invoice_count' => $totals[$row['id']]['count'] ?? 0,
    ];
}

/** Paid invoices the user may see: customer id => [paid, count]. */
function invoice_totals(array $user, array $customerIds): array
{
    if (!$customerIds) {
        return [];
    }
    [$scope, $params] = invoice_scope($user);
    $rows = db_query(
        "SELECT i.customer_id, SUM(i.total_amount) AS paid, COUNT(*) AS invoice_count
         FROM invoices AS i
         WHERE $scope AND i.status = 'paid' AND i.customer_id IN (" . placeholders($customerIds) . ')
         GROUP BY i.customer_id',
        [...$params, ...$customerIds]
    );

    $totals = [];
    foreach ($rows as $row) {
        $totals[$row['customer_id']] = ['paid' => (float) $row['paid'], 'count' => (int) $row['invoice_count']];
    }
    return $totals;
}

function find_customer(int $id): array
{
    return customer_view(db_row('SELECT ' . CUSTOMER_COLUMNS . ' FROM customers AS c WHERE c.id = ?', [$id]));
}

/** Name and phone always; email and joining date only when the form sends them. */
function customer_input(): array
{
    $name = preg_replace('/\s+/u', ' ', input_text('name'));
    if ($name === '' || $name === null || mb_strlen($name) > 100) {
        send_error('اكتب اسم العميل (100 حرف على الأكثر).', 422, 'name');
    }

    $phone = normalize_phone(input_text('phone'));
    if (!preg_match('/^05\d{8}$/D', $phone)) {
        send_error('رقم الجوال 10 أرقام ويبدأ بـ 05.', 422, 'phone');
    }

    $values = ['full_name' => $name, 'phone' => $phone];

    if (array_key_exists('email', request_body())) {
        $email = input_text('email');
        if ($email !== '' && (strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL))) {
            send_error('البريد الإلكتروني غير صحيح. صحّحه أو اتركه فارغاً.', 422, 'email');
        }
        $values['email'] = $email === '' ? null : $email;
    }

    if (($joined = input_text('joined')) !== '') {
        $date = DateTimeImmutable::createFromFormat('!Y-m-d', $joined);
        if (!$date || $date->format('Y-m-d') !== $joined || $joined > date('Y-m-d') || $joined < '2000-01-01') {
            send_error('تاريخ التسجيل غير صحيح.', 422, 'joined');
        }
        $values['joined_on'] = $joined;
    }

    return $values;
}

/** Runs $save; a phone that is already registered is refused with its owner's name. */
function save_customer(array $values, callable $save): mixed
{
    try {
        return transact($save);
    } catch (PDOException $e) {
        if (!is_duplicate_key($e)) {
            throw $e;
        }
        $owner = db_query('SELECT full_name FROM customers WHERE phone = ?', [$values['phone']])->fetchColumn();
        send_error("هذا الرقم مسجل باسم {$owner}.", 409, 'phone_taken');
    }
}
