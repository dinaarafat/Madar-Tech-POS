<?php

declare(strict_types=1);

// The operations log (audit_logs), for the admin only. Read-only.
// The page never gets the saved details as they are: each operation is
// described here from the fields named for it, so passwords, IP addresses,
// phone numbers and account numbers stay out, whatever is saved later.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';
require __DIR__ . '/lib/customers.php';
require __DIR__ . '/lib/purchases.php';

const AUDIT_PAGE = 50;

/** group => [label, [operation => label]]. */
const AUDIT_GROUPS = [
    'auth' => ['الدخول وكلمات المرور', [
        'auth.login' => 'تسجيل دخول',
        'auth.logout' => 'تسجيل خروج',
        'auth.login_failed' => 'محاولة دخول فاشلة',
        'auth.login_inactive' => 'محاولة دخول بحساب موقوف',
        'auth.password_changed' => 'تغيير كلمة المرور',
        'auth.password_change_failed' => 'محاولة تغيير كلمة مرور فاشلة',
        'users.password_reset' => 'تعيين كلمة مرور مؤقتة',
    ]],
    'users' => ['المستخدمون', [
        'users.create' => 'إضافة مستخدم',
        'users.update' => 'تعديل مستخدم',
        'users.activate' => 'تفعيل حساب',
        'users.deactivate' => 'إيقاف حساب',
    ]],
    'invoices' => ['الفواتير', [
        'invoices.create' => 'إصدار فاتورة',
        'invoices.cancel' => 'إلغاء فاتورة',
    ]],
    'subscriptions' => ['الاشتراكات والبطاقات', [
        'subscriptions.create' => 'اشتراك جديد',
        'subscriptions.renew' => 'تجديد اشتراك',
        'cards.print' => 'طباعة بطاقات',
    ]],
    'customers' => ['العملاء', [
        'customers.create' => 'إضافة عميل',
        'customers.update' => 'تعديل عميل',
    ]],
    'products' => ['المنتجات والتصنيفات', [
        'products.create' => 'إضافة منتج',
        'products.update' => 'تعديل منتج',
        'products.activate' => 'تفعيل منتج',
        'products.deactivate' => 'تعطيل منتج',
        'products.delete' => 'حذف منتج',
        'products.import' => 'استيراد من Excel',
        'categories.create' => 'إضافة تصنيف',
        'categories.update' => 'تعديل تصنيف',
        'categories.delete' => 'حذف تصنيف',
    ]],
    'inventory' => ['المخزون', [
        'inventory.internal_consumption' => 'استهلاك داخلي',
        'inventory.damaged' => 'تسجيل تالف',
        'inventory.stock_count' => 'جرد وتسوية',
    ]],
    'purchases' => ['المشتريات والموردون', [
        'purchases.create' => 'تسجيل شراء',
        'purchases.pay' => 'دفع شراء آجل',
        'purchases.cancel' => 'إلغاء شراء',
        'suppliers.create' => 'إضافة مورد',
        'suppliers.update' => 'تعديل مورد',
        'suppliers.activate' => 'تفعيل مورد',
        'suppliers.deactivate' => 'تعطيل مورد',
        'suppliers.delete' => 'حذف مورد',
    ]],
    'expenses' => ['المصروفات', [
        'expenses.create' => 'تسجيل مصروف',
        'expenses.update' => 'تعديل مصروف',
        'expenses.cancel' => 'إلغاء مصروف',
    ]],
    'settings' => ['الإعدادات', [
        'settings.update' => 'تعديل بيانات المكان',
        'payment_methods.update' => 'تعديل حساب دفع',
        'subscription_plans.update' => 'تعديل سعر اشتراك',
    ]],
];

/** The names of changed fields. A changed value is shown only where a description asks for it. */
const AUDIT_FIELDS = [
    'name' => 'الاسم', 'full_name' => 'الاسم', 'phone' => 'رقم الجوال', 'email' => 'البريد', 'role' => 'الدور',
    'sku' => 'الرمز', 'search_alias' => 'كلمات البحث', 'unit_name' => 'الوحدة', 'selling_price' => 'السعر',
    'image_path' => 'الصورة', 'reorder_level' => 'الحد الأدنى', 'category_id' => 'التصنيف',
    'is_sellable' => 'النوع', 'deduct_on_sale' => 'النوع', 'supplies' => 'ما يورّده', 'notes' => 'الملاحظات',
    'title' => 'اسم المصروف', 'amount' => 'المبلغ', 'expense_date' => 'التاريخ', 'payment_method_id' => 'طريقة الدفع',
    'is_recurring' => 'التكرار الشهري', 'account' => 'رقم الحساب', 'holder' => 'اسم صاحب الحساب',
    'business.name' => 'اسم المكان', 'business.tagline' => 'الوصف', 'business.phone' => 'الهاتف',
    'business.address' => 'العنوان', 'receipt.note' => 'رسالة الإيصال',
];

run_action([
    'list' => ['GET', 'list_operations'],
    'filters' => ['GET', 'list_filters'],
]);

/** ?from=&to= (dates), user (id), type (a group or one operation), before (id): newest first. */
function list_operations(): never
{
    require_permission('audit.read');
    $where = ['TRUE'];
    $params = [];
    $add = function (string $condition, mixed ...$values) use (&$where, &$params): void {
        $where[] = $condition;
        array_push($params, ...$values);
    };

    if ($from = query_date('from')) {
        $add('a.created_at >= ?', $from);
    }
    if ($to = query_date('to')) {
        $add('a.created_at < ? + INTERVAL 1 DAY', $to);
    }
    if ($userId = (int) query_text('user')) {
        // A failed sign-in has no signed-in user: it belongs to the account it was tried on.
        $add("(a.user_id = ? OR (a.user_id IS NULL AND a.entity_type = 'user' AND a.entity_id = ?))", $userId, $userId);
    }
    if (($type = query_text('type')) !== '') {
        $actions = isset(AUDIT_GROUPS[$type]) ? array_keys(AUDIT_GROUPS[$type][1]) : [$type];
        $add('a.action IN (' . implode(', ', array_fill(0, count($actions), '?')) . ')', ...$actions);
    }

    $total = (int) db_query('SELECT COUNT(*) FROM audit_logs AS a WHERE ' . implode(' AND ', $where), $params)->fetchColumn();
    if ($before = (int) query_text('before')) {
        $add('a.id < ?', $before);
    }

    $rows = db_query(
        "SELECT a.id, a.action, a.entity_id, a.details, a.created_at, a.user_id,
                COALESCE(u.full_name, IF(a.entity_type = 'user', t.full_name, NULL)) AS employee,
                t.full_name AS target, c.full_name AS customer, p.name AS product
         FROM audit_logs AS a
         LEFT JOIN users AS u ON u.id = a.user_id
         LEFT JOIN users AS t ON a.entity_type = 'user' AND t.id = a.entity_id
         LEFT JOIN customers AS c ON c.id = IF(a.entity_type = 'customer', a.entity_id, a.details->>'$.customer_id')
         LEFT JOIN products AS p ON a.entity_type = 'product' AND p.id = a.entity_id
         WHERE " . implode(' AND ', $where) . ' ORDER BY a.id DESC LIMIT ' . (AUDIT_PAGE + 1),
        $params
    )->fetchAll();

    send_ok([
        'total' => $total,
        'more' => count($rows) > AUDIT_PAGE,
        'items' => array_map(operation_view(...), array_slice($rows, 0, AUDIT_PAGE)),
    ]);
}

function list_filters(): never
{
    require_permission('audit.read');
    $groups = [];
    foreach (AUDIT_GROUPS as $code => [$label, $actions]) {
        $groups[] = [
            'code' => $code,
            'label' => $label,
            'actions' => array_map(fn (string $action, string $name): array => ['code' => $action, 'label' => $name],
                array_keys($actions), $actions),
        ];
    }
    send_ok([
        'users' => db_query('SELECT id, full_name AS name FROM users ORDER BY full_name, id')->fetchAll(),
        'groups' => $groups,
    ]);
}

function operation_view(array $row): array
{
    $group = null;
    $label = 'عملية أخرى';
    foreach (AUDIT_GROUPS as [$name, $actions]) {
        if (isset($actions[$row['action']])) {
            [$group, $label] = [$name, $actions[$row['action']]];
            break;
        }
    }

    return [
        'id' => (int) $row['id'],
        'at' => date(DATE_ATOM, strtotime($row['created_at'])),
        'employee' => $row['employee'] ?? 'غير معروف',
        'group' => $group ?? 'أخرى',
        'operation' => $label,
        'tone' => match (true) {
            (bool) preg_match('/(cancel|delete|deactivate|failed|inactive|damaged)/', $row['action']) => 'danger',
            (bool) preg_match('/(update|password|stock_count|pay$)/', $row['action']) => 'warning',
            (bool) preg_match('/(create|renew|import|activate)/', $row['action']) => 'success',
            default => '',
        },
        'details' => $group === null ? '' : describe_operation($row, json_decode($row['details'] ?? '[]', true) ?: []),
    ];
}

// ---------------------------------------------------------------------
// Descriptions
// ---------------------------------------------------------------------

function describe_operation(array $row, array $details): string
{
    // Only plain values: anything else in the details is left out.
    $text = fn (string $key): ?string => is_scalar($details[$key] ?? null) && $details[$key] !== '' ? (string) $details[$key] : null;
    $money = fn (string $key): ?string => is_numeric($details[$key] ?? null) ? shekels($details[$key]) : null;
    $day = fn (string $key): ?string => $text($key) === null ? null : implode('/', array_reverse(explode('-', $text($key))));
    $because = fn (string $key): ?string => $text($key) === null ? null : 'السبب: ' . $text($key);
    $cards = is_array($details['cards'] ?? null) ? count($details['cards']) : 0;

    $parts = match ($row['action']) {
        'auth.login_failed' => [$row['target'] === null ? 'اسم مستخدم غير موجود' : null],
        'users.password_reset', 'users.activate', 'users.deactivate' => [$row['target']],
        'users.create' => [$text('name'), role_name($text('role'))],
        'users.update' => [$row['target'], from_to('الاسم', $details['name'] ?? null),
            from_to('الدور', array_map(role_name(...), array_intersect_key((array) ($details['role'] ?? []), ['from' => 0, 'to' => 0])))],

        'invoices.create' => [$text('number'), $row['customer'], $money('total'),
            $money('discount') === null ? null : "خصم {$money('discount')} (" . $text('discount_reason') . ')'],
        'invoices.cancel' => [$text('number'), $money('total'), $because('reason')],

        'subscriptions.create', 'subscriptions.renew' => [$row['customer'], plan_name($text('plan')),
            "من {$day('starts')} إلى {$day('ends')}", card_words($cards)],
        'cards.print' => [card_words($cards), ($details['reprint'] ?? false) === true ? 'إعادة طباعة' : null],

        'customers.create' => [$row['customer']],
        'customers.update' => [$row['customer'], changed_fields($details)],

        'products.create' => [$text('name')],
        'products.update' => [$row['product'], from_to('السعر', $details['selling_price'] ?? null, ' ₪'),
            changed_fields(array_diff_key($details, ['selling_price' => 0]))],
        'products.activate', 'products.deactivate' => [$row['product']],
        'products.delete', 'categories.create', 'categories.delete' => [$text('name')],
        'categories.update' => [from_to('الاسم', $details['name'] ?? null)],
        'products.import' => [$text('file'), is_array($details['products'] ?? null) ? count($details['products']) . ' من المنتجات' : null],

        'inventory.internal_consumption', 'inventory.damaged' => [$text('product'), 'الكمية ' . $text('quantity')],
        'inventory.stock_count' => [$text('product'), "من {$text('from')} إلى {$text('to')}"],

        'purchases.create' => [$text('number'), $text('supplier'), $money('total'), $text('status') === 'due' ? 'آجلة' : 'مدفوعة'],
        'purchases.pay' => [$text('number'), $money('total'), 'بتاريخ ' . $day('date')],
        'purchases.cancel' => [$text('number'), $money('total'), $because('reason')],
        'suppliers.create', 'suppliers.activate', 'suppliers.deactivate', 'suppliers.delete' => [$text('name')],
        'suppliers.update' => [supplier_name((int) $row['entity_id']), changed_fields($details)],

        'expenses.create' => [$text('title'), $money('amount')],
        'expenses.update' => [$text('title'), from_to('المبلغ', $details['changes']['amount'] ?? null, ' ₪'),
            changed_fields(array_diff_key((array) ($details['changes'] ?? []), ['amount' => 0]))],
        'expenses.cancel' => [$text('title'), $money('amount'), $because('reason')],

        'settings.update' => [changed_fields($details)],
        'payment_methods.update' => [method_name($text('method')), changed_fields($details)],
        'subscription_plans.update' => [plan_name($text('plan')), from_to('السعر', $details['price'] ?? null, ' ₪')],
        default => [],
    };

    // The mark keeps a number after "C-00012" in its place in the Arabic line.
    return implode("\u{200F}، ", array_filter($parts, fn (?string $part): bool => $part !== null && $part !== ''));
}

function shekels(mixed $amount): string
{
    return format_quantity((float) $amount) . ' ₪';
}

function card_words(int $count): string
{
    return match (true) {
        $count === 1 => 'بطاقة واحدة',
        $count === 2 => 'بطاقتان',
        $count <= 10 => "$count بطاقات",
        default => "$count بطاقة",
    };
}

/** "السعر من 10 إلى 12 ₪", or null when it did not change. */
function from_to(string $label, mixed $change, string $unit = ''): ?string
{
    if (!is_array($change) || !is_scalar($change['to'] ?? null)) {
        return null;
    }
    $show = fn (mixed $value): string => match (true) {
        !is_scalar($value) || $value === '' => 'فارغ',
        $unit !== '' && is_numeric($value) => format_quantity((float) $value),
        default => (string) $value,
    };
    return "$label من {$show($change['from'] ?? null)} إلى {$show($change['to'])}$unit";
}

/** "تغيّر: رقم الجوال، البريد": the names of the changed fields, never their values. */
function changed_fields(array $changes): ?string
{
    $names = [];
    foreach ($changes as $field => $change) {
        if (is_array($change) && array_key_exists('to', $change) && isset(AUDIT_FIELDS[$field]) && $change['to'] !== ($change['from'] ?? null)) {
            $names[] = AUDIT_FIELDS[$field];
        }
    }
    return $names ? 'تغيّر: ' . implode('، ', array_unique($names)) : null;
}

/** The label of a code from a small table, read once. */
function label_of(string $sql, ?string $code): ?string
{
    static $labels = [];
    $labels[$sql] ??= db_query($sql)->fetchAll(PDO::FETCH_KEY_PAIR);
    return $code === null ? null : $labels[$sql][$code] ?? null;
}

function role_name(?string $code): ?string
{
    return label_of('SELECT code, label FROM roles', $code);
}

function plan_name(?string $code): ?string
{
    return label_of('SELECT code, name FROM subscription_plans', $code);
}

function method_name(?string $code): ?string
{
    return label_of('SELECT code, display_name FROM payment_methods', $code);
}

function supplier_name(int $id): ?string
{
    return label_of('SELECT id, name FROM suppliers', (string) $id);
}
