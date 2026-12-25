<?php

declare(strict_types=1);

// Customers: the rules shared by customers.php and invoices.php.

const CUSTOMER_COLUMNS = 'c.id, c.full_name, c.phone, c.email, c.joined_on, c.member_no';

function customer_view(array $row): array
{
    return [
        'id' => (int) $row['id'],
        'name' => $row['full_name'],
        'phone' => $row['phone'],
        'email' => $row['email'] ?? '',
        'joined' => $row['joined_on'],
        'member_no' => $row['member_no'] === null ? null : (int) $row['member_no'],
    ];
}

/** ٠٥٩ or ۰۵۹ -> 059. */
function western_digits(string $text): string
{
    return strtr($text, array_combine(
        mb_str_split('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'),
        str_split('01234567890123456789')
    ));
}

/**
 * The phone as the database keeps it (05XXXXXXXX), by the database's own
 * rule, fn_normalize_phone. A part of a phone comes back as it is.
 */
function normalize_phone(string $phone): string
{
    $phone = western_digits($phone);
    return mb_strlen($phone) > 30 ? $phone : (string) db_query('SELECT fn_normalize_phone(?)', [$phone])->fetchColumn();
}

function like_pattern(string $text): string
{
    return '%' . addcslashes($text, '\\%_') . '%';
}

/** The phone pattern of a search made of digits, or null when it is a name. */
function phone_pattern(string $search): ?string
{
    return preg_match('/^\+?[\d\s().-]*\d[\d\s().-]*$/D', western_digits($search))
        ? like_pattern(normalize_phone($search))
        : null;
}
