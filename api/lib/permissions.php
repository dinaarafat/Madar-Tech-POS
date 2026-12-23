<?php

declare(strict_types=1);

/**
 * The signed-in user with role and permissions, or null. Read from the
 * database on every request, so deactivating an account or changing its
 * role takes effect at once.
 */
function current_user(): ?array
{
    static $user = null;

    if ($user !== null || !isset($_SESSION['user_id'])) {
        return $user;
    }

    $row = db_row(
        'SELECT u.id, u.username, u.full_name, u.password_hash, u.must_change_password, u.is_active,
                u.role_id, r.code AS role_code, r.label AS role_label
         FROM users AS u
         JOIN roles AS r ON r.id = u.role_id
         WHERE u.id = ?',
        [$_SESSION['user_id']]
    );

    if (!$row || !$row['is_active']
        || !hash_equals($_SESSION['fingerprint'], password_fingerprint($row['password_hash']))) {
        end_session();
        return null;
    }

    $row['permissions'] = role_permissions((int) $row['role_id']);
    return $user = $row;
}

function role_permissions(int $roleId): array
{
    return db_query(
        'SELECT p.code
         FROM role_permissions AS rp
         JOIN permissions AS p ON p.id = rp.permission_id
         WHERE rp.role_id = ?
         ORDER BY p.code',
        [$roleId]
    )->fetchAll(PDO::FETCH_COLUMN);
}

/** What the pages may know about the user. */
function user_profile(array $user): array
{
    return [
        'id' => (int) $user['id'],
        'username' => $user['username'],
        'name' => $user['full_name'],
        'role' => $user['role_code'],
        'role_label' => $user['role_label'],
        'permissions' => $user['permissions'],
        'must_change_password' => (bool) $user['must_change_password'],
        'signed_in_at' => date(DATE_ATOM, $_SESSION['signed_in_at']),
    ];
}

/** Stops with 401 without a session, and with 403 until a temporary password is changed. */
function require_login(bool $allowTemporaryPassword = false): array
{
    $user = current_user();

    if (!$user) {
        send_error('انتهت الجلسة. سجّل الدخول من جديد.', 401);
    }
    if ($user['must_change_password'] && !$allowTemporaryPassword) {
        send_error('غيّر كلمة المرور المؤقتة أولاً.', 403, 'password_change_required');
    }

    return $user;
}

/** Call at the start of every API action. Returns the signed-in user. */
function require_permission(string $code): array
{
    $user = require_login();

    if (!in_array($code, $user['permissions'], true)) {
        send_error('ليس لديك صلاحية لهذه العملية.', 403);
    }

    return $user;
}
