<?php

declare(strict_types=1);

// Subscriptions: selling and renewing with the cards, the list, the alerts of
// the bell, and printing. A subscription is never cancelled or refunded here:
// only cancelling its wrong invoice (invoices.php) voids it and its cards.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';
require __DIR__ . '/lib/customers.php';
require __DIR__ . '/lib/invoices.php';
require __DIR__ . '/lib/sales.php';
require __DIR__ . '/lib/subscriptions.php';

const SUBSCRIPTIONS_PAGE = 50;
const MAX_CARDS = 50;

run_action([
    'create' => ['POST', 'create_subscription'],
    'by_key' => ['GET', 'subscription_by_key'],
    'list' => ['GET', 'list_subscriptions'],
    'get' => ['GET', 'get_subscription'],
    'summary' => ['GET', 'summarize_subscriptions'],
    'alerts' => ['GET', 'subscription_alerts'],
    'print' => ['POST', 'print_cards'],
]);

// ---------------------------------------------------------------------
// Selling and renewing
// ---------------------------------------------------------------------

/**
 * {key, customer_id, plan (code), renew_id, cards: [{username, password, holder}],
 *  discount, discount_reason, payment_method, expected_total}.
 * renew_id: the subscription this one follows, or null for a new one.
 */
function create_subscription(): never
{
    $user = require_permission('subscriptions.manage');
    require_permission('payments.confirm');

    $sale = input_sale($user);
    $cards = input_cards();
    $planCode = input_text('plan');
    $renewId = input_id('renew_id');
    if ($renewId === null && isset(request_body()['renew_id'])) {
        send_error('البيانات المرسلة غير صالحة.', 400);
    }

    [$invoiceId, $isNew] = transact(function () use ($user, $sale, $cards, $planCode, $renewId): array {
        $plan = null;
        [$invoiceId, $isNew] = record_sale('subscription', $sale, $user, function () use ($planCode, $cards, &$plan): array {
            $plan = db_row('SELECT * FROM subscription_plans WHERE code = ? AND is_active = TRUE FOR SHARE', [$planCode])
                ?? refuse('اختر نوع الاشتراك.', 422, 'plan');
            return [[(int) $plan['id'], $plan['name'], count($cards), agorot($plan['price'])]];
        });
        if ($isNew) {
            check_usernames($cards, $sale['customer_id']);
            $starts = $renewId === null ? date('Y-m-d') : renewal_start($renewId, $sale['customer_id']);
            insert_subscription($invoiceId, $plan, $starts, $renewId, $cards, $sale['customer_id'], (int) $user['id']);
        }
        return [$invoiceId, $isNew];
    }, 3);

    send_ok(sale_reply($invoiceId), $isNew ? 201 : 200);
}

function subscription_by_key(): never
{
    $user = require_permission('subscriptions.manage');
    $id = sale_of_query_key('subscription', $user);
    send_ok($id === null ? null : sale_reply($id));
}

/** The invoice for the receipt, and the subscription with its cards. */
function sale_reply(int $invoiceId): array
{
    $row = db_row(SUBSCRIPTION_SQL . ' WHERE i.id = ?', [$invoiceId]);
    return ['invoice' => invoice_by_id($invoiceId), 'subscription' => with_cards([subscription_view($row)])[0]];
}

/** The day after the old one ends, or today when it has ended. */
function renewal_start(int $id, int $customerId): string
{
    $old = db_row('SELECT * FROM subscriptions WHERE id = ? AND customer_id = ? FOR UPDATE', [$id, $customerId])
        ?? refuse('الاشتراك المراد تجديده غير موجود لهذا العميل.', 409, 'renewal');
    if ($old['status'] !== 'valid') {
        refuse('هذا الاشتراك لاغٍ لأن فاتورته أُلغيت. أضف اشتراكاً جديداً.', 409, 'renewal');
    }
    if (db_row("SELECT id FROM subscriptions WHERE renewal_of_id = ? AND status = 'valid' FOR SHARE", [$id])) {
        refuse('هذا الاشتراك جُدِّد من قبل. حدّث الصفحة لترى التجديد.', 409, 'renewal');
    }

    $today = date('Y-m-d');
    return $old['ends_on'] >= $today ? date('Y-m-d', strtotime("{$old['ends_on']} +1 day")) : $today;
}

/** A sign-in belongs to one customer for as long as its card is good. */
function check_usernames(array $cards, int $customerId): void
{
    $names = array_column($cards, 'username');
    $taken = db_row(
        "SELECT k.internet_username, k.card_number, c.full_name
         FROM subscription_cards AS k
         JOIN subscriptions AS s ON s.id = k.subscription_id
         JOIN customers AS c ON c.id = s.customer_id
         WHERE k.internet_username IN (" . placeholders($names) . ")
           AND s.status = 'valid' AND s.ends_on >= CURRENT_DATE AND s.customer_id <> ?
         LIMIT 1",
        [...$names, $customerId]
    );
    if ($taken) {
        refuse(
            "اسم المستخدم {$taken['internet_username']} على البطاقة السارية {$taken['card_number']} للعميل {$taken['full_name']}. اكتب اسماً آخر.",
            409,
            'username_taken'
        );
    }
}

function insert_subscription(
    int $invoiceId,
    array $plan,
    string $starts,
    ?int $renewId,
    array $cards,
    int $customerId,
    int $userId
): void {
    $lineId = db_query('SELECT id FROM invoice_lines WHERE invoice_id = ?', [$invoiceId])->fetchColumn();
    $ends = date('Y-m-d', strtotime("$starts +" . ($plan['duration_days'] - 1) . ' days'));

    db_query(
        'INSERT INTO subscriptions (customer_id, plan_id, invoice_line_id, renewal_of_id, card_count, starts_on, ends_on, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [$customerId, $plan['id'], $lineId, $renewId, count($cards), $starts, $ends, $userId]
    );
    $id = (int) db()->lastInsertId();

    $numbers = [];
    foreach (next_card_numbers($customerId, count($cards)) as $index => $number) {
        $card = $cards[$index];
        db_query(
            'INSERT INTO subscription_cards (subscription_id, card_number, holder_name, internet_username, internet_password)
             VALUES (?, ?, ?, ?, ?)',
            [$id, $number, $card['holder'], $card['username'], $card['password']]
        );
        $numbers[] = $number;
    }

    // Never the sign-ins.
    audit($renewId === null ? 'subscriptions.create' : 'subscriptions.renew', 'subscription', $id, [
        'customer_id' => $customerId,
        'plan' => $plan['code'],
        'starts' => $starts,
        'ends' => $ends,
        'cards' => $numbers,
    ] + ($renewId === null ? [] : ['renewal_of' => $renewId]), $userId);
}

/** MDR-0475-03: the customer's member number, given at the first subscription, then their card's. */
function next_card_numbers(int $customerId, int $count): array
{
    $member = db_query('SELECT member_no FROM customers WHERE id = ?', [$customerId])->fetchColumn();
    if ($member === null) {
        // Subscription sales run one after the other (lock_sales).
        $member = db_query('SELECT COALESCE(MAX(member_no), 0) + 1 FROM customers')->fetchColumn();
        db_query('UPDATE customers SET member_no = ? WHERE id = ?', [$member, $customerId]);
    }
    $issued = (int) db_query(
        'SELECT COUNT(*) FROM subscription_cards AS k JOIN subscriptions AS s ON s.id = k.subscription_id WHERE s.customer_id = ?',
        [$customerId]
    )->fetchColumn();

    return array_map(
        fn (int $next): string => sprintf('MDR-%04d-%02d', $member, $next),
        range($issued + 1, $issued + $count)
    );
}

/** [[username, password, holder or null], ...]: one of each for every card. */
function input_cards(): array
{
    $entries = request_body()['cards'] ?? null;
    if (!is_array($entries) || !$entries || !array_is_list($entries)) {
        send_error('عدد البطاقات رقم صحيح من 1 فأكثر.', 422, 'cards');
    }
    if (count($entries) > MAX_CARDS) {
        send_error('الفاتورة الواحدة ' . MAX_CARDS . ' بطاقة على الأكثر.', 422, 'cards');
    }

    $cards = [];
    $seen = [];
    foreach ($entries as $index => $entry) {
        $place = 'البطاقة ' . ($index + 1) . ': ';
        $text = fn (string $key): string => is_array($entry) && is_string($entry[$key] ?? null) ? trim($entry[$key]) : '';
        $card = ['username' => $text('username'), 'password' => $text('password'), 'holder' => $text('holder')];

        if ($card['username'] === '' || $card['password'] === '') {
            send_error("{$place}اكتب اسم مستخدم الإنترنت وكلمة مروره.", 422, 'cards');
        }
        foreach ($card as $value) {
            if (mb_strlen($value) > 100 || preg_match('/[\x00-\x1F\x7F]/', $value)) {
                send_error("{$place}كل حقل 100 حرف على الأكثر، في سطر واحد.", 422, 'cards');
            }
        }
        $name = mb_strtolower($card['username']);
        if (isset($seen[$name])) {
            send_error("{$place}اسم المستخدم مكرر في البطاقة {$seen[$name]}.", 422, 'cards');
        }
        $seen[$name] = $index + 1;

        $card['holder'] = $card['holder'] === '' ? null : $card['holder'];
        $cards[] = $card;
    }
    return $cards;
}

// ---------------------------------------------------------------------
// The subscriptions screen
// ---------------------------------------------------------------------

/**
 * ?q=&status=active|soon|expired&plan=<code>&customer=<id>&offset=: the
 * subscriptions that have no renewal yet (the renewal takes their place),
 * ending soon first, then ended, then active.
 */
function list_subscriptions(): never
{
    require_permission('subscriptions.read');
    $get = fn (string $key): string => is_string($_GET[$key] ?? null) ? trim($_GET[$key]) : '';

    $where = ["s.status = 'valid'", 'NOT ' . RENEWED_SQL];
    $params = [];
    if (($search = $get('q')) !== '') {
        $phone = phone_pattern($search);
        $where[] = '(c.full_name LIKE ? OR EXISTS (SELECT 1 FROM subscription_cards AS k WHERE k.subscription_id = s.id AND k.card_number LIKE ?)'
            . ($phone === null ? ')' : ' OR c.phone LIKE ?)');
        array_push($params, like_pattern($search), like_pattern($search), ...($phone === null ? [] : [$phone]));
    }
    if (($plan = $get('plan')) !== '') {
        $where[] = 'pl.code = ?';
        $params[] = $plan;
    }
    if ($customer = (int) $get('customer')) {
        $where[] = 's.customer_id = ?';
        $params[] = $customer;
    }

    $list = '(' . SUBSCRIPTION_SQL . ' WHERE ' . implode(' AND ', $where) . ') AS l';
    $counts = db_row(
        "SELECT COUNT(*) AS `all`, COALESCE(SUM(l.state = 'active'), 0) AS active,
                COALESCE(SUM(l.state = 'soon'), 0) AS soon, COALESCE(SUM(l.state = 'expired'), 0) AS expired
         FROM $list",
        $params
    );

    $status = $get('status');
    $rows = db_query(
        "SELECT l.* FROM $list" . ($status === '' ? '' : ' WHERE l.state = ?') . "
         ORDER BY FIELD(l.state, 'soon', 'expired', 'active'),
                  IF(l.state = 'expired', DATEDIFF(CURRENT_DATE, l.ends_on), DATEDIFF(l.ends_on, CURRENT_DATE)), l.id
         LIMIT " . (SUBSCRIPTIONS_PAGE + 1) . ' OFFSET ' . max(0, (int) $get('offset')),
        $status === '' ? $params : [...$params, $status]
    )->fetchAll();

    send_ok([
        'items' => array_map(subscription_view(...), array_slice($rows, 0, SUBSCRIPTIONS_PAGE)),
        'more' => count($rows) > SUBSCRIPTIONS_PAGE,
        'counts' => array_map(intval(...), $counts),
    ]);
}

/** One subscription with its cards. */
function get_subscription(): never
{
    require_permission('subscriptions.read');
    $id = is_string($_GET['id'] ?? null) ? (int) $_GET['id'] : 0;
    $row = db_row(SUBSCRIPTION_SQL . ' WHERE s.id = ?', [$id]) ?? send_error('هذا الاشتراك غير موجود.', 404);
    send_ok(with_cards([subscription_view($row)])[0]);
}

/** The tiles and the plans: live subscriptions of each, and the money of this month and the last. */
function summarize_subscriptions(): never
{
    $user = require_permission('subscriptions.read');

    $counts = db_row(
        "SELECT COALESCE(SUM(l.state = 'active'), 0) AS active, COALESCE(SUM(l.state = 'soon'), 0) AS soon,
                COALESCE(SUM(l.state = 'expired'), 0) AS expired
         FROM (SELECT " . SUBSCRIPTION_STATUS_SQL . " AS state FROM subscriptions AS s
               WHERE s.status = 'valid' AND NOT " . RENEWED_SQL . ') AS l'
    );
    $plans = db_query(
        "SELECT pl.code, pl.name, pl.duration_days AS days, pl.price,
                (SELECT COUNT(DISTINCT s.customer_id) FROM subscriptions AS s
                 WHERE s.plan_id = pl.id AND s.status = 'valid' AND CURRENT_DATE BETWEEN s.starts_on AND s.ends_on) AS members
         FROM subscription_plans AS pl WHERE pl.is_active = TRUE ORDER BY pl.sort_order, pl.id"
    )->fetchAll();

    // The same invoices as on the invoices screen: an employee's own, or all.
    [$scope, $params] = invoice_scope($user);
    $revenue = db_row(
        "SELECT COALESCE(SUM(IF(i.created_at >= ?, i.total_amount, 0)), 0) AS this_month,
                COALESCE(SUM(IF(i.created_at < ?, i.total_amount, 0)), 0) AS last_month
         FROM invoices AS i
         WHERE $scope AND i.invoice_type = 'subscription' AND i.status = 'paid' AND i.created_at >= ?",
        [date('Y-m-01'), date('Y-m-01'), ...$params, date('Y-m-01', strtotime('first day of last month'))]
    );

    send_ok([
        'counts' => array_map(intval(...), $counts),
        'plans' => array_map(fn (array $plan): array => [
            'code' => $plan['code'], 'name' => $plan['name'], 'days' => (int) $plan['days'],
            'price' => (float) $plan['price'], 'members' => (int) $plan['members'],
        ], $plans),
        'revenue' => [
            'this_month' => (float) $revenue['this_month'],
            'last_month' => (float) $revenue['last_month'],
            'is_own' => !sees_all_invoices($user),
        ],
    ]);
}

/**
 * For the bell: running, ending within SOON_DAYS and not renewed, the nearest
 * first. One-day plans are left out: they always end on the day they are sold.
 */
function subscription_alerts(): never
{
    require_permission('subscriptions.read');
    $rows = db_query(
        SUBSCRIPTION_SQL . " WHERE s.status = 'valid' AND s.starts_on <= CURRENT_DATE
            AND s.ends_on BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL " . SOON_DAYS . ' DAY
            AND pl.duration_days > 1
            AND NOT ' . RENEWED_SQL . ' ORDER BY s.ends_on, s.id'
    )->fetchAll();
    send_ok(array_map(subscription_view(...), $rows));
}

// ---------------------------------------------------------------------
// Printing
// ---------------------------------------------------------------------

/** {id: subscription, cards: [card id, ...]}: counts the print, and returns the subscription with its cards. */
function print_cards(): never
{
    $user = require_permission('cards.print');
    require_permission('subscriptions.read');

    $id = input_id();
    $cardIds = request_body()['cards'] ?? null;
    if (!is_array($cardIds) || !$cardIds || count($cardIds) > MAX_CARDS || array_filter($cardIds, is_int(...)) !== $cardIds) {
        send_error('اختر بطاقة واحدة على الأقل.');
    }
    $cardIds = array_values(array_unique($cardIds));

    transact(function () use ($user, $id, $cardIds): void {
        $subscription = db_row('SELECT id, status FROM subscriptions WHERE id = ? FOR SHARE', [$id])
            ?? refuse('هذا الاشتراك غير موجود.', 404);
        if ($subscription['status'] !== 'valid') {
            refuse('هذه البطاقات لاغية لأن فاتورتها أُلغيت.', 409);
        }
        $cards = db_query(
            'SELECT id, card_number, print_count FROM subscription_cards
             WHERE subscription_id = ? AND id IN (' . placeholders($cardIds) . ') ORDER BY id FOR UPDATE',
            [$id, ...$cardIds]
        )->fetchAll();
        if (count($cards) !== count($cardIds)) {
            refuse('إحدى البطاقات غير موجودة في هذا الاشتراك.', 404);
        }
        db_query(
            'UPDATE subscription_cards SET print_count = print_count + 1, last_printed_at = NOW()
             WHERE id IN (' . placeholders($cardIds) . ')',
            $cardIds
        );
        audit('cards.print', 'subscription', $id, [
            'cards' => array_column($cards, 'card_number'),
            'reprint' => max(array_column($cards, 'print_count')) > 0,
        ], (int) $user['id']);
    });

    send_ok(with_cards([subscription_view(db_row(SUBSCRIPTION_SQL . ' WHERE s.id = ?', [$id]))])[0]);
}
