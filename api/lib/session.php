<?php

declare(strict_types=1);

function start_session(): void
{
    $dir = STORAGE_DIR . '/sessions';
    if (!is_dir($dir)) {
        mkdir($dir, 0770, true);
    }

    // Our own folder: another site on this server must not clean up our
    // sessions by its shorter lifetime.
    session_save_path($dir);
    ini_set('session.gc_maxlifetime', (string) (config('session_idle_minutes') * 60 + 300));
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_name('MADARSESSID');

    // /madarpos/api/auth.php -> /madarpos/
    $root = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'], 2)), '/') . '/';
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => $root,
        'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    session_start();

    $lastSeen = $_SESSION['last_seen'] ?? null;
    if ($lastSeen !== null && time() - $lastSeen > config('session_idle_minutes') * 60) {
        end_session();
        return;
    }
    if (isset($_SESSION['user_id'])) {
        $_SESSION['last_seen'] = time();
    }
}

/** Ties the session to the current password: changing it ends the others. */
function password_fingerprint(string $passwordHash): string
{
    return hash('sha256', $passwordHash);
}

function sign_in_session(int $userId, string $passwordHash): void
{
    session_regenerate_id(true);
    $_SESSION = [
        'user_id' => $userId,
        'fingerprint' => password_fingerprint($passwordHash),
        'signed_in_at' => $_SESSION['signed_in_at'] ?? time(),
        'last_seen' => time(),
    ];
}

function end_session(): void
{
    $_SESSION = [];
    if (session_status() === PHP_SESSION_ACTIVE) {
        $cookie = session_get_cookie_params();
        unset($cookie['lifetime']);
        setcookie(session_name(), '', ['expires' => 1] + $cookie);
        session_destroy();
    }
}
