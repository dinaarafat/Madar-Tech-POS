<?php

declare(strict_types=1);

// Subscriptions: the state worked out from the dates, and a subscription with
// its cards as the pages read it. Shared by subscriptions.php and customers.php.

/** "Ending soon": the last day is within this many days. */
const SOON_DAYS = 3;

/** A renewal that has not started yet is active, however short it is. */
const SUBSCRIPTION_STATUS_SQL =
    "CASE
       WHEN s.status = 'voided' THEN 'voided'
       WHEN s.ends_on < CURRENT_DATE THEN 'expired'
       WHEN s.starts_on > CURRENT_DATE THEN 'active'
       WHEN s.ends_on <= CURRENT_DATE + INTERVAL " . SOON_DAYS . " DAY THEN 'soon'
       ELSE 'active'
     END";

/** The valid renewal of a subscription; only a cancelled one leaves room for another. */
const RENEWED_SQL = "EXISTS (SELECT 1 FROM subscriptions AS r WHERE r.renewal_of_id = s.id AND r.status = 'valid')";

const SUBSCRIPTION_SQL =
    'SELECT s.id, s.customer_id, s.card_count, s.starts_on, s.ends_on, s.renewal_of_id, s.void_reason,
            ' . SUBSCRIPTION_STATUS_SQL . ' AS state, ' . RENEWED_SQL . ' AS is_renewed,
            pl.code AS plan_code, pl.name AS plan, pl.duration_days,
            c.full_name AS customer, c.phone, c.member_no,
            i.id AS invoice_id, i.invoice_no, i.total_amount
     FROM subscriptions AS s
     JOIN subscription_plans AS pl ON pl.id = s.plan_id
     JOIN customers AS c ON c.id = s.customer_id
     JOIN invoice_lines AS il ON il.id = s.invoice_line_id
     JOIN invoices AS i ON i.id = il.invoice_id';

function subscription_view(array $row): array
{
    return [
        'id' => (int) $row['id'],
        'customer_id' => (int) $row['customer_id'],
        'customer' => $row['customer'],
        'phone' => $row['phone'],
        'member_no' => $row['member_no'] === null ? null : (int) $row['member_no'],
        'plan_code' => $row['plan_code'],
        'plan' => $row['plan'],
        'days' => (int) $row['duration_days'],
        'card_count' => (int) $row['card_count'],
        'starts' => $row['starts_on'],
        'ends' => $row['ends_on'],
        'status' => $row['state'],
        'void_reason' => $row['void_reason'],
        'is_renewal' => $row['renewal_of_id'] !== null,
        'is_renewed' => (bool) $row['is_renewed'],
        'invoice' => $row['invoice_no'],
        'total' => (float) $row['total_amount'],
    ];
}

/**
 * Adds "cards" to views, with the internet sign-ins. Only for a user with
 * subscriptions.read; the sign-ins never go to audit_logs or to a log file.
 */
function with_cards(array $views): array
{
    if (!$views) {
        return [];
    }
    $ids = array_column($views, 'id');
    $cards = [];
    $rows = db_query(
        'SELECT id, subscription_id, card_number, holder_name, internet_username, internet_password, print_count, last_printed_at
         FROM subscription_cards WHERE subscription_id IN (' . placeholders($ids) . ') ORDER BY id',
        $ids
    );
    foreach ($rows as $row) {
        $cards[$row['subscription_id']][] = [
            'id' => (int) $row['id'],
            'number' => $row['card_number'],
            'holder' => $row['holder_name'] ?? '',
            'username' => $row['internet_username'],
            'password' => $row['internet_password'],
            'prints' => (int) $row['print_count'],
            'last_printed' => $row['last_printed_at'] === null ? null : date(DATE_ATOM, strtotime($row['last_printed_at'])),
        ];
    }
    return array_map(fn (array $view): array => $view + ['cards' => $cards[$view['id']] ?? []], $views);
}
