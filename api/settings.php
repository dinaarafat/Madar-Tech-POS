<?php

declare(strict_types=1);

// The place's details on the receipts, the payment accounts and the prices of
// the subscription plans. Any employee reads them; only the admin changes them.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';

/** The only settings this file reads and writes: field => [key, label, required, longest]. */
const BUSINESS_FIELDS = [
    'name' => ['business.name', 'اسم المكان', true, 40],
    'tagline' => ['business.tagline', 'الوصف', false, 60],
    'phone' => ['business.phone', 'الهاتف', false, 30],
    'address' => ['business.address', 'العنوان', false, 80],
    'receiptNote' => ['receipt.note', 'رسالة الإيصال', false, 120],
];

run_action([
    'get' => ['GET', 'get_settings'],
    'save_business' => ['POST', 'save_business'],
    'save_payments' => ['POST', 'save_payments'],
    'save_plans' => ['POST', 'save_plans'],
]);

function get_settings(): never
{
    require_login();
    send_ok(settings_view());
}

function settings_view(): array
{
    $stored = db_query("SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE 'business.%' OR setting_key = 'receipt.note'")
        ->fetchAll(PDO::FETCH_KEY_PAIR);

    return [
        'business' => array_map(fn (array $field): string => $stored[$field[0]] ?? '', BUSINESS_FIELDS),
        'payments' => array_map(fn (array $row): array => [
            'code' => $row['code'],
            'name' => $row['display_name'],
            'account' => $row['account_identifier'] ?? '',
            'holder' => $row['account_holder'] ?? '',
            'logo' => $row['logo_path'] ?? '',
        ], db_query('SELECT * FROM payment_methods WHERE is_active = TRUE ORDER BY sort_order, id')->fetchAll()),
        'plans' => array_map(fn (array $row): array => [
            'code' => $row['code'],
            'name' => $row['name'],
            'days' => (int) $row['duration_days'],
            'price' => (float) $row['price'],
        ], db_query('SELECT * FROM subscription_plans WHERE is_active = TRUE ORDER BY sort_order, id')->fetchAll()),
    ];
}

function save_business(): never
{
    $user = require_permission('settings.manage');

    $values = [];
    foreach (BUSINESS_FIELDS as $field => [$key, $label, $required, $longest]) {
        $value = input_text($field);
        if ($required && $value === '') {
            send_error("اكتب {$label}.");
        }
        if (mb_strlen($value) > $longest) {
            send_error("{$label}: {$longest} حرفاً على الأكثر.");
        }
        $values[$key] = $value;
    }

    db_transaction(function () use ($values, $user): void {
        $changes = [];
        foreach ($values as $key => $value) {
            $before = db_row('SELECT setting_value FROM settings WHERE setting_key = ? FOR UPDATE', [$key]);
            if ($before && $before['setting_value'] === $value) {
                continue;
            }
            db_query(
                'INSERT INTO settings (setting_key, setting_value, updated_by) VALUES (?, ?, ?) AS new
                 ON DUPLICATE KEY UPDATE setting_value = new.setting_value, updated_by = new.updated_by',
                [$key, $value, $user['id']]
            );
            $changes[$key] = ['from' => $before['setting_value'] ?? null, 'to' => $value];
        }
        if ($changes) {
            audit('settings.update', 'settings', null, $changes, (int) $user['id']);
        }
    });

    send_ok(settings_view());
}

/** {accounts: [{code, account, holder}]}: the electronic methods; cash has no account. */
function save_payments(): never
{
    $user = require_permission('payment_methods.manage');
    $accounts = request_body()['accounts'] ?? null;
    if (!is_array($accounts) || !$accounts) {
        send_error('البيانات المرسلة غير صالحة.', 400);
    }

    transact(function () use ($accounts, $user): void {
        foreach ($accounts as $entry) {
            $text = fn (string $key): string => is_array($entry) && is_string($entry[$key] ?? null) ? trim($entry[$key]) : '';
            $method = db_row(
                "SELECT * FROM payment_methods WHERE code = ? AND code <> 'CASH' FOR UPDATE",
                [$text('code')]
            ) ?? refuse('طريقة الدفع غير معروفة.');
            $account = $text('account');
            $holder = $text('holder');

            if ($account === '') {
                refuse("اكتب رقم حساب {$method['display_name']}.");
            }
            if (mb_strlen($account) > 40 || mb_strlen($holder) > 40) {
                refuse("حساب {$method['display_name']}: الرقم والاسم 40 حرفاً على الأكثر.");
            }

            if ($account === $method['account_identifier'] && $holder === ($method['account_holder'] ?? '')) {
                continue;
            }
            db_query(
                'UPDATE payment_methods SET account_identifier = ?, account_holder = ? WHERE id = ?',
                [$account, $holder === '' ? null : $holder, $method['id']]
            );
            audit('payment_methods.update', 'payment_method', (int) $method['id'], [
                'method' => $method['code'],
                'account' => ['from' => $method['account_identifier'], 'to' => $account],
                'holder' => ['from' => $method['account_holder'], 'to' => $holder],
            ], (int) $user['id']);
        }
    });

    send_ok(settings_view());
}

/** {prices: {<plan code>: price}}: for the sales from now on; what was sold keeps its price. */
function save_plans(): never
{
    $user = require_permission('settings.manage');
    $prices = request_body()['prices'] ?? null;
    if (!is_array($prices) || !$prices) {
        send_error('البيانات المرسلة غير صالحة.', 400);
    }

    transact(function () use ($prices, $user): void {
        foreach ($prices as $code => $value) {
            $plan = db_row('SELECT * FROM subscription_plans WHERE code = ? FOR UPDATE', [(string) $code])
                ?? refuse('نوع الاشتراك غير معروف.');
            $price = parse_number($value, MAX_PRICE, 2);
            if (!$price) {
                refuse("سعر {$plan['name']} رقم أكبر من صفر، بمنزلتين عشريتين على الأكثر.");
            }
            if ($price === (float) $plan['price']) {
                continue;
            }
            db_query('UPDATE subscription_plans SET price = ? WHERE id = ?', [$price, $plan['id']]);
            audit('subscription_plans.update', 'subscription_plan', (int) $plan['id'], [
                'plan' => $plan['code'],
                'price' => ['from' => (float) $plan['price'], 'to' => $price],
            ], (int) $user['id']);
        }
    });

    send_ok(settings_view());
}
