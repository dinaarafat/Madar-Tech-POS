<?php

declare(strict_types=1);

const USERNAME_PATTERN = '/^[a-z0-9._-]{3,20}$/D';

/** The problem with a new password, or null when it is fine. */
function password_problem(string $password): ?string
{
    if (mb_strlen($password) < 8) {
        return 'كلمة المرور 8 أحرف على الأقل.';
    }
    // bcrypt ignores everything after 72 bytes.
    if (strlen($password) > 72) {
        return 'كلمة المرور طويلة جداً. اختر كلمة أقصر.';
    }
    if (preg_match('/[\x00-\x1F\x7F]/', $password)) {
        return 'كلمة المرور فيها رمز غير مسموح.';
    }
    return null;
}

// ---------------------------------------------------------------------
// Guessing: wrong passwords are counted in audit_logs, per username.
// Unknown usernames count too, so the reply never tells which ones exist.
// ---------------------------------------------------------------------

/** Unknown usernames are logged by this key only: people type passwords there by mistake. */
function username_key(string $username): string
{
    return hash('sha256', $username);
}

/**
 * Stops with 429 after too many wrong passwords. Also holds a lock until the
 * request ends, so parallel guesses are counted one after the other.
 */
function stop_if_paused(string $username): void
{
    $key = username_key($username);
    if ((int) db_query('SELECT GET_LOCK(?, 10)', ['madar_' . substr($key, 0, 40)])->fetchColumn() !== 1) {
        send_error('الخادم مشغول. حاول بعد لحظات.', 503);
    }

    $max = config('login_max_failures');
    $window = config('login_window_minutes') * 60;

    // Failures since the last success or the last password set by the admin.
    $ages = db_query(
        "SELECT TIMESTAMPDIFF(SECOND, f.created_at, NOW())
         FROM audit_logs AS f
         WHERE f.action IN ('auth.login_failed', 'auth.password_change_failed')
           AND f.created_at > NOW() - INTERVAL ? SECOND
           AND JSON_UNQUOTE(JSON_EXTRACT(f.details, '$.username_key')) = ?
           AND f.id > COALESCE((
             SELECT MAX(s.id)
             FROM audit_logs AS s
             JOIN users AS u ON u.id = s.entity_id
             WHERE s.entity_type = 'user'
               AND u.username = ?
               AND s.action IN ('auth.login', 'auth.password_changed', 'users.password_reset')
           ), 0)
         ORDER BY f.id DESC",
        [$window, $key, $username]
    )->fetchAll(PDO::FETCH_COLUMN);

    if (count($ages) >= $max) {
        $minutes = max(1, (int) ceil(($window - (int) $ages[$max - 1]) / 60));
        $wait = match (true) {
            $minutes === 1 => 'دقيقة',
            $minutes === 2 => 'دقيقتين',
            $minutes <= 10 => "$minutes دقائق",
            default => "$minutes دقيقة",
        };
        header('Retry-After: ' . $minutes * 60);
        send_error("محاولات خاطئة كثيرة. حاول مرة أخرى بعد $wait.", 429);
    }
}

function record_wrong_password(string $action, string $username, ?array $user): void
{
    audit(
        $action,
        'user',
        $user ? (int) $user['id'] : null,
        ['username_key' => username_key($username)] + ($user ? ['username' => $user['username']] : [])
    );
}
