<?php

declare(strict_types=1);

/** Adds a row to audit_logs. Never put a password in $details. */
function audit(string $action, string $entityType, ?int $entityId, array $details = [], ?int $userId = null): void
{
    db_query(
        'INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?)',
        [
            $userId,
            $action,
            $entityType,
            $entityId,
            json_encode(
                $details + ['ip' => $_SERVER['REMOTE_ADDR'] ?? null],
                JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR
            ),
        ]
    );
}
