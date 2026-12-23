<?php

declare(strict_types=1);

// The employees' accounts, for the admin only (users.manage). An account is
// deactivated, never deleted: its past operations stay in the records.

require __DIR__ . '/bootstrap.php';

run_action([
    'list' => ['GET', 'list_users'],
    'create' => ['POST', 'create_user'],
    'update' => ['POST', 'update_user'],
    'set_active' => ['POST', 'set_active'],
]);

function list_users(): never
{
    require_permission('users.manage');

    $users = db_query(
        'SELECT u.id, u.username, u.full_name, r.code AS role, u.is_active, u.must_change_password, u.last_login_at
         FROM users AS u
         JOIN roles AS r ON r.id = u.role_id
         ORDER BY u.id'
    )->fetchAll();

    $roles = db_query('SELECT id, code, label, description FROM roles ORDER BY id')->fetchAll();

    send_ok([
        'users' => array_map(fn (array $user): array => [
            'id' => (int) $user['id'],
            'username' => $user['username'],
            'name' => $user['full_name'],
            'role' => $user['role'],
            'active' => (bool) $user['is_active'],
            'must_change_password' => (bool) $user['must_change_password'],
            'last_login_at' => $user['last_login_at'],
        ], $users),
        'roles' => array_map(fn (array $role): array => [
            'code' => $role['code'],
            'label' => $role['label'],
            'description' => $role['description'],
            'permissions' => role_permissions((int) $role['id']),
        ], $roles),
    ]);
}

function create_user(): never
{
    $admin = require_permission('users.manage');
    $name = input_name();
    $role = input_role();
    $username = strtolower(input_text('username'));
    $password = input_password('password');
    $active = input_active();

    if (!preg_match(USERNAME_PATTERN, $username)) {
        send_error('اسم المستخدم 3 إلى 20 حرفاً إنجليزياً أو رقماً.');
    }
    if ($problem = password_problem($password)) {
        send_error($problem);
    }

    $hash = password_hash($password, PASSWORD_DEFAULT);

    try {
        $id = db_transaction(function () use ($admin, $name, $role, $username, $hash, $active): int {
            db_query(
                'INSERT INTO users (role_id, username, full_name, password_hash, must_change_password, is_active)
                 VALUES (?, ?, ?, ?, TRUE, ?)',
                [$role['id'], $username, $name, $hash, (int) $active]
            );
            $id = (int) db()->lastInsertId();
            audit('users.create', 'user', $id, [
                'username' => $username, 'name' => $name, 'role' => $role['code'], 'active' => $active,
            ], (int) $admin['id']);
            return $id;
        });
    } catch (PDOException $e) {
        if (is_duplicate_key($e)) {
            send_error('اسم المستخدم مستخدم من قبل.', 409);
        }
        throw $e;
    }

    send_ok(['id' => $id], 201);
}

/** Name, role and state together; a password, when sent, is a temporary one. */
function update_user(): never
{
    $admin = require_permission('users.manage');
    $name = input_name();
    $role = input_role();
    $active = input_active();
    $password = input_password('password');

    if ($password !== '' && ($problem = password_problem($password))) {
        send_error($problem);
    }
    $hash = $password === '' ? null : password_hash($password, PASSWORD_DEFAULT);

    change_user($admin, function (array $user) use ($admin, $name, $role, $active, $hash): void {
        $id = (int) $user['id'];
        $isSelf = $id === (int) $admin['id'];

        if ($isSelf && $role['code'] !== $user['role']) {
            refuse('لا يمكنك تغيير دورك. اطلب ذلك من مدير نظام آخر.');
        }
        if ($isSelf && $hash !== null) {
            refuse('لتغيير كلمة مرورك استخدم صفحة تغيير كلمة المرور.');
        }

        $changes = [];
        if ($name !== $user['full_name']) {
            $changes['name'] = ['from' => $user['full_name'], 'to' => $name];
        }
        if ($role['code'] !== $user['role']) {
            $changes['role'] = ['from' => $user['role'], 'to' => $role['code']];
        }
        if ($changes) {
            db_query('UPDATE users SET full_name = ?, role_id = ? WHERE id = ?', [$name, $role['id'], $id]);
            audit('users.update', 'user', $id, $changes, (int) $admin['id']);
        }

        if ($hash !== null) {
            db_query('UPDATE users SET password_hash = ?, must_change_password = TRUE WHERE id = ?', [$hash, $id]);
            audit('users.password_reset', 'user', $id, [], (int) $admin['id']);
        }

        save_active($admin, $user, $active);
    });
}

function set_active(): never
{
    $admin = require_permission('users.manage');
    $active = input_active();

    change_user($admin, fn (array $user) => save_active($admin, $user, $active));
}

// ---------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------

/** A refusal inside a transaction: rolls it back, then replies with the message. */
final class Refusal extends RuntimeException
{
}

function refuse(string $message, int $status = 422): never
{
    throw new Refusal($message, $status);
}

/** Locks the user in the request's "id" and applies $change. The admin making the change stays active, so one always remains. */
function change_user(array $admin, callable $change): never
{
    $id = filter_var(request_body()['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);

    try {
        db_transaction(function () use ($admin, $id, $change): void {
            // Locked first and in one order, so two admins cannot stop each other at once.
            $admins = db_query(
                "SELECT u.id FROM users AS u JOIN roles AS r ON r.id = u.role_id
                 WHERE r.code = 'admin' AND u.is_active = TRUE ORDER BY u.id FOR UPDATE OF u"
            )->fetchAll(PDO::FETCH_COLUMN);
            if (!in_array((int) $admin['id'], array_map(intval(...), $admins), true)) {
                refuse('ليس لديك صلاحية لهذه العملية.', 403);
            }

            $user = $id ? db_row(
                'SELECT u.id, u.username, u.full_name, u.is_active, r.code AS role
                 FROM users AS u JOIN roles AS r ON r.id = u.role_id
                 WHERE u.id = ? FOR UPDATE OF u',
                [$id]
            ) : null;
            if (!$user) {
                refuse('هذا المستخدم غير موجود.', 404);
            }

            $change($user);
        });
    } catch (Refusal $e) {
        send_error($e->getMessage(), $e->getCode());
    }

    send_ok(['id' => $id]);
}

function save_active(array $admin, array $user, bool $active): void
{
    $id = (int) $user['id'];

    if ($active === (bool) $user['is_active']) {
        return;
    }
    if (!$active && $id === (int) $admin['id']) {
        refuse('لا يمكنك إيقاف حسابك.');
    }

    db_query('UPDATE users SET is_active = ? WHERE id = ?', [(int) $active, $id]);
    audit($active ? 'users.activate' : 'users.deactivate', 'user', $id, [], (int) $admin['id']);
}

function input_name(): string
{
    $name = input_text('name');
    if ($name === '' || mb_strlen($name) > 40) {
        send_error('اكتب اسم الموظف (40 حرفاً على الأكثر).');
    }
    return $name;
}

function input_role(): array
{
    return db_row('SELECT id, code FROM roles WHERE code = ?', [input_text('role')])
        ?? send_error('اختر الدور.');
}

function input_active(): bool
{
    $active = request_body()['active'] ?? null;
    if (!is_bool($active)) {
        send_error('حالة الحساب غير صالحة.');
    }
    return $active;
}
