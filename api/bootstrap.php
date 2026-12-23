<?php

declare(strict_types=1);

// Every API file starts with: require __DIR__ . '/bootstrap.php';

const API_ROOT = __DIR__;
const STORAGE_DIR = __DIR__ . '/storage';

ini_set('display_errors', '0');
error_reporting(E_ALL);

require __DIR__ . '/lib/response.php';
register_error_handlers();

require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/audit.php';
require __DIR__ . '/lib/session.php';
require __DIR__ . '/lib/permissions.php';
require __DIR__ . '/lib/passwords.php';

/** One value of config.local.php, or the whole array without a key. */
function config(?string $key = null): mixed
{
    static $config = null;

    if ($config === null) {
        $file = API_ROOT . '/config.local.php';
        if (!is_file($file)) {
            throw new RuntimeException('api/config.local.php is missing: copy config.example.php.');
        }
        $config = array_replace_recursive(require API_ROOT . '/config.example.php', require $file);
    }

    return $key === null ? $config : $config[$key];
}

date_default_timezone_set(config('timezone'));

header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

check_request_origin();
start_session();
