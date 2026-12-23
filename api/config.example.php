<?php

// Copy this file to config.local.php and write the password of the
// database user there. config.local.php is in .gitignore: never commit it.

return [
    'db' => [
        'host' => 'localhost',
        'port' => 3306,
        'name' => 'madar_pos',
        'user' => 'madar_app',
        'password' => '',
    ],

    'timezone' => 'Asia/Gaza',

    // Signed out after this many minutes without activity.
    'session_idle_minutes' => 60,

    // Sign-in pauses after this many wrong passwords within the window.
    'login_max_failures' => 5,
    'login_window_minutes' => 10,
];
