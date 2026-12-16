<?php
/*
 * Connexion / déconnexion du dashboard.
 *   POST {"code":"..."}            -> connexion
 *   POST {"action":"logout"}       -> déconnexion
 *   GET                            -> {"logged_in":true|false}
 */

declare(strict_types=1);

require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/auth.php';

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    json_out(['ok' => true, 'logged_in' => is_logged_in()]);
}

$json = json_body();
if (($json['action'] ?? '') === 'logout') {
    logout();
    json_out(['ok' => true]);
}

$code = trim((string) ($json['code'] ?? ''));
if ($code === '') {
    json_out(['ok' => false, 'error' => 'Entrez le code.'], 400);
}
if (!attempt_login($code)) {
    json_out(['ok' => false, 'error' => 'Code incorrect.'], 403);
}
json_out(['ok' => true]);
