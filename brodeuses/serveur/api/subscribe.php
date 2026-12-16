<?php
/*
 * Abonnement aux notifications push.
 *   GET                                         -> clé publique VAPID
 *   POST {"action":"subscribe","subscription":{endpoint, keys:{p256dh, auth}}}
 *   POST {"action":"unsubscribe","endpoint":"..."}
 *   POST {"action":"test"}                      -> notification de test à tous les abonnés
 */

declare(strict_types=1);

require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/auth.php';
require __DIR__ . '/../lib/push.php';

require_login();

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $count = (int) db()->query('SELECT COUNT(*) FROM push_subscriptions')->fetchColumn();
    json_out(['ok' => true, 'publicKey' => VAPID_PUBLIC_KEY, 'available' => push_available(), 'subscribers' => $count]);
}

$json = json_body();
$action = $json['action'] ?? '';

if ($action === 'subscribe') {
    $sub = $json['subscription'] ?? null;
    $endpoint = is_array($sub) ? (string) ($sub['endpoint'] ?? '') : '';
    $p256dh = is_array($sub) ? (string) ($sub['keys']['p256dh'] ?? '') : '';
    $auth = is_array($sub) ? (string) ($sub['keys']['auth'] ?? '') : '';
    if (!preg_match('#^https://#', $endpoint) || $p256dh === '' || $auth === '' || strlen($endpoint) > 2000) {
        json_out(['ok' => false, 'error' => 'abonnement invalide'], 400);
    }
    $ua = substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255);
    db()->prepare('INSERT INTO push_subscriptions (endpoint_hash, endpoint, p256dh, auth, user_agent, created_at)
                   VALUES (?, ?, ?, ?, ?, ?)
                   ON DUPLICATE KEY UPDATE p256dh = VALUES(p256dh), auth = VALUES(auth), user_agent = VALUES(user_agent)')
        ->execute([hash('sha256', $endpoint), $endpoint, $p256dh, $auth, $ua, time()]);
    json_out(['ok' => true]);
}

if ($action === 'unsubscribe') {
    $endpoint = (string) ($json['endpoint'] ?? '');
    db()->prepare('DELETE FROM push_subscriptions WHERE endpoint_hash = ?')->execute([hash('sha256', $endpoint)]);
    json_out(['ok' => true]);
}

if ($action === 'test') {
    $r = send_push_all('Test des notifications', 'Si vous lisez ceci, les alertes fonctionnent ✔', null, 'test');
    json_out(['ok' => true] + $r);
}

json_out(['ok' => false, 'error' => 'action inconnue'], 400);
