<?php

declare(strict_types=1);

function db(): PDO
{
    static $pdo = null;

    if ($pdo === null) {
        $db = config('db');
        $pdo = new PDO(
            "mysql:host={$db['host']};port={$db['port']};dbname={$db['name']};charset=utf8mb4",
            $db['user'],
            $db['password'],
            [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]
        );
        // The same clock as PHP, whatever the server's own setting is.
        db_query('SET time_zone = ?', [date('P')], $pdo);
    }

    return $pdo;
}

/** Runs a prepared statement. Values go in $params, never inside the SQL. */
function db_query(string $sql, array $params = [], ?PDO $pdo = null): PDOStatement
{
    $statement = ($pdo ?? db())->prepare($sql);
    $statement->execute($params);
    return $statement;
}

function db_row(string $sql, array $params = []): ?array
{
    return db_query($sql, $params)->fetch() ?: null;
}

/** All or nothing: rolls back when $work throws. */
function db_transaction(callable $work): mixed
{
    db()->beginTransaction();
    try {
        $result = $work();
        db()->commit();
        return $result;
    } catch (Throwable $e) {
        if (db()->inTransaction()) {
            db()->rollBack();
        }
        throw $e;
    }
}

/**
 * A transaction that replies with the message when $work calls refuse().
 * $attempts: tries again when MySQL stops it to break a deadlock.
 */
function transact(callable $work, int $attempts = 1): mixed
{
    try {
        return db_transaction($work);
    } catch (Refusal $e) {
        send_error($e->getMessage(), $e->getCode(), $e->replyCode);
    } catch (PDOException $e) {
        if ($attempts > 1 && ($e->errorInfo[1] ?? null) === 1213) {
            return transact($work, $attempts - 1);
        }
        throw $e;
    }
}

function is_duplicate_key(PDOException $e): bool
{
    return ($e->errorInfo[1] ?? null) === 1062;
}
