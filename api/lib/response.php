<?php

declare(strict_types=1);

// Replies: {"ok": true, "data": ...} or {"ok": false, "error": "رسالة"}.
// "code" is added only where the page must act on the error.

function send_json(array $payload, int $status): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    exit;
}

function send_ok(mixed $data = null, int $status = 200): never
{
    send_json(['ok' => true, 'data' => $data], $status);
}

function send_error(string $message, int $status = 422, ?string $code = null): never
{
    send_json(['ok' => false, 'error' => $message] + ($code ? ['code' => $code] : []), $status);
}

/** A refusal inside a transaction: rolls it back, then replies with the message. */
final class Refusal extends RuntimeException
{
    public function __construct(string $message, int $status, public readonly ?string $replyCode = null)
    {
        parent::__construct($message, $status);
    }
}

function refuse(string $message, int $status = 422, ?string $code = null): never
{
    throw new Refusal($message, $status, $code);
}

/** Runs the handler of ?action=, after checking its method. */
function run_action(array $actions): never
{
    $name = $_GET['action'] ?? '';
    if (!is_string($name) || !isset($actions[$name])) {
        send_error('الطلب غير معروف.', 404);
    }

    [$method, $handler] = $actions[$name];
    if ($_SERVER['REQUEST_METHOD'] !== $method) {
        header("Allow: $method");
        send_error('طريقة الطلب غير صحيحة.', 405);
    }

    $handler();
    throw new LogicException("Action $name sent no reply.");
}

// ---------------------------------------------------------------------
// Request
// ---------------------------------------------------------------------

/**
 * A form on another site cannot send this header without the browser asking
 * this server first, so a signed-in employee cannot be tricked into a change.
 */
function check_request_origin(): void
{
    if ($_SERVER['REQUEST_METHOD'] !== 'GET' && ($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') !== 'madar') {
        send_error('الطلب مرفوض.', 403);
    }
}

function request_body(): array
{
    static $body = null;

    if ($body === null) {
        $body = json_decode(file_get_contents('php://input') ?: '{}', true);
        if (!is_array($body)) {
            send_error('البيانات المرسلة غير صالحة.', 400);
        }
    }

    return $body;
}

/** A trimmed text value of the request body; '' when missing. */
function input_text(string $key): string
{
    $value = request_body()[$key] ?? '';
    return is_string($value) ? trim($value) : '';
}

/** A password: exactly as typed. */
function input_password(string $key): string
{
    $value = request_body()[$key] ?? '';
    return is_string($value) ? $value : '';
}

// ---------------------------------------------------------------------
// Technical errors: to api/storage/logs, never to the user
// ---------------------------------------------------------------------

function log_error(string $message): void
{
    $dir = STORAGE_DIR . '/logs';
    if (!is_dir($dir)) {
        @mkdir($dir, 0770, true);
    }
    $request = ($_SERVER['REQUEST_METHOD'] ?? '-') . ' ' . ($_SERVER['REQUEST_URI'] ?? '-');
    $line = sprintf("[%s] %s | %s\n", date('Y-m-d H:i:s'), $request, $message);
    // Falls back to PHP's own log when the folder is not writable.
    if (@file_put_contents($dir . '/' . date('Y-m') . '.log', $line, FILE_APPEND | LOCK_EX) === false) {
        error_log($line);
    }
}

function register_error_handlers(): void
{
    set_error_handler(function (int $level, string $message, string $file, int $line): bool {
        if (!(error_reporting() & $level)) {
            return true; // Silenced with @.
        }
        if ($level & (E_DEPRECATED | E_USER_DEPRECATED)) {
            log_error("Deprecated: $message at $file:$line");
            return true;
        }
        throw new ErrorException($message, 0, $level, $file, $line);
    });

    // No stack trace in the log: its arguments could hold a password.
    set_exception_handler(function (Throwable $e): void {
        log_error(sprintf('%s: %s at %s:%d', $e::class, $e->getMessage(), $e->getFile(), $e->getLine()));
        send_error('حدث خطأ في الخادم. حاول مرة أخرى، وإن تكرر أبلغ مدير النظام.', 500);
    });

    register_shutdown_function(function (): void {
        $error = error_get_last();
        if ($error && ($error['type'] & (E_ERROR | E_CORE_ERROR | E_COMPILE_ERROR))) {
            log_error("Fatal: {$error['message']} at {$error['file']}:{$error['line']}");
            if (!headers_sent()) {
                send_error('حدث خطأ في الخادم. حاول مرة أخرى، وإن تكرر أبلغ مدير النظام.', 500);
            }
        }
    });
}
