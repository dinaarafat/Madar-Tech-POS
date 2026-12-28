<?php

declare(strict_types=1);

// Sign in, sign out, the signed-in user, and changing one's own password.

require __DIR__ . '/bootstrap.php';

run_action([
    'login' => ['POST', 'login'],
    'logout' => ['POST', 'logout'],
    'me' => ['GET', 'me'],
    'change_password' => ['POST', 'change_password'],
]);

function login(): never
{
    $username = strtolower(input_text('username'));
    $password = input_password('password');

    if ($username === '' || $password === '') {
        send_error('اكتب اسم المستخدم وكلمة المرور.');
    }

    stop_if_paused($username);

    $user = preg_match(USERNAME_PATTERN, $username)
        ? db_row('SELECT id, username, password_hash, is_active FROM users WHERE username = ?', [$username])
        : null;

    // Check a hash either way, so an unknown name takes as long as a known one.
    $valid = password_verify(
        $password,
        $user['password_hash'] ?? '$2y$12$14V2CX9zPk.nd7Nq.TUgIuxg1lj5wkf13lQrKEAI65Mf3mpiPqXtC'
    );

    if (!$user || !$valid) {
        record_wrong_password('auth.login_failed', $username, $user);
        send_error('اسم المستخدم أو كلمة المرور غير صحيحة.', 401);
    }

    $id = (int) $user['id'];

    if (!$user['is_active']) {
        audit('auth.login_inactive', 'user', $id);
        send_error('هذا الحساب موقوف. اطلب من مدير النظام تفعيله.', 403);
    }

    db_transaction(function () use ($id): void {
        db_query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [$id]);
        audit('auth.login', 'user', $id, [], $id);
    });

    unset($_SESSION['signed_in_at']);
    sign_in_session($id, $user['password_hash']);
    send_ok(user_profile(current_user()));
}

function logout(): never
{
    $user = current_user();
    if ($user) {
        audit('auth.logout', 'user', (int) $user['id'], [], (int) $user['id']);
    }
    end_session();
    send_ok();
}

function me(): never
{
    send_ok(user_profile(require_login(allowTemporaryPassword: true)));
}

function change_password(): never
{
    $user = require_login(allowTemporaryPassword: true);
    $id = (int) $user['id'];
    $current = input_password('current_password');
    $new = input_password('new_password');

    if ($current === '') {
        send_error('اكتب كلمة المرور الحالية.');
    }

    stop_if_paused($user['username']);

    if (!password_verify($current, $user['password_hash'])) {
        record_wrong_password('auth.password_change_failed', $user['username'], $user);
        send_error('كلمة المرور الحالية غير صحيحة.');
    }
    if ($problem = password_problem($new)) {
        send_error($problem);
    }
    if ($new === $current) {
        send_error('اختر كلمة مرور مختلفة عن الحالية.');
    }

    $hash = password_hash($new, PASSWORD_DEFAULT);

    db_transaction(function () use ($id, $hash): void {
        db_query('UPDATE users SET password_hash = ?, must_change_password = FALSE WHERE id = ?', [$hash, $id]);
        audit('auth.password_changed', 'user', $id, [], $id);
    });

    // After a temporary password: sign in again, so a slip in typing the new
    // one shows now and not the next day.
    $signedOut = (bool) $user['must_change_password'];
    $reply = ['must_change_password' => false, 'signed_out' => $signedOut] + user_profile($user);

    if ($signedOut) {
        audit('auth.logout', 'user', $id, [], $id);
        end_session();
    } else {
        sign_in_session($id, $hash);
    }

    send_ok($reply);
}
