<?php
/*
 * Renommer une machine depuis le dashboard.
 *   POST {"id":2,"name":"PR1050X"}
 */

declare(strict_types=1);

require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/auth.php';

require_login();
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_out(['ok' => false, 'error' => 'POST attendu'], 405);
}
$json = json_body();
$id = machine_id_or_fail(isset($json['id']) ? (string) $json['id'] : null);
$name = trim(preg_replace('/\s+/u', ' ', (string) ($json['name'] ?? '')));
if ($name === '' || mb_strlen($name) > 40) {
    json_out(['ok' => false, 'error' => 'Nom vide ou trop long (40 caractères max).'], 400);
}
ensure_machines();
db()->prepare('UPDATE machines SET name = ? WHERE id = ?')->execute([$name, $id]);
json_out(['ok' => true, 'id' => $id, 'name' => $name]);
