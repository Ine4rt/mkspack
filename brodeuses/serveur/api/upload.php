<?php
/*
 * Réception d'une photo envoyée par une caméra.
 *   POST /api/upload.php   corps = JPEG brut (Content-Type: image/jpeg)
 *   En-têtes : X-Camera-Id: 1   X-Token: <DEVICE_TOKEN>
 *   Facultatifs : X-Local-IP, X-RSSI
 * Réponse : {"ok":true,"next_ms":2500}  (la caméra adapte son rythme)
 */

declare(strict_types=1);

require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/monitor.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_out(['ok' => false, 'error' => 'POST attendu'], 405);
}
require_device_token();
$id = machine_id_or_fail(header_value('X-Camera-Id') ?? param('id'));

$jpeg = file_get_contents('php://input');
$len = $jpeg === false ? 0 : strlen($jpeg);
if ($len < 100 || $len > MAX_IMAGE_KB * 1024) {
    json_out(['ok' => false, 'error' => "taille d'image invalide ($len octets)"], 400);
}
// Un JPEG commence par FF D8
if ($jpeg[0] !== "\xFF" || $jpeg[1] !== "\xD8") {
    json_out(['ok' => false, 'error' => "ce n'est pas un JPEG"], 400);
}

// Écriture atomique : fichier temporaire puis renommage (jamais d'image à moitié écrite)
$final = DATA_DIR . "/latest_$id.jpg";
$tmp = DATA_DIR . "/.latest_$id." . bin2hex(random_bytes(4)) . '.tmp';
if (file_put_contents($tmp, $jpeg) !== $len || !rename($tmp, $final)) {
    @unlink($tmp);
    app_log("UPLOAD caméra $id : écriture impossible dans data/ (droits ?)");
    json_out(['ok' => false, 'error' => 'écriture impossible'], 500);
}

$now = time();
$localIp = header_value('X-Local-IP');
$localIp = ($localIp !== null && filter_var($localIp, FILTER_VALIDATE_IP)) ? $localIp : null;
$rssi = header_value('X-RSSI');
$rssi = ($rssi !== null && is_numeric($rssi)) ? (int) $rssi : null;

$m = machine_row($id);
db()->prepare('UPDATE machines SET camera_last_seen = ?, photo_ts = ?, camera_local_ip = COALESCE(?, camera_local_ip),
               camera_public_ip = ?, camera_rssi = ? WHERE id = ?')
    ->execute([$now, $now, $localIp, client_ip(), $rssi, $id]);

// Rythme conseillé : rapide si quelqu'un regarde le dashboard, sinon mode économie
$watched = (int) setting_get('last_view', '0') > $now - VIEWER_TIMEOUT_S;
$next = $watched ? CAMERA_INTERVAL_ACTIVE_MS : CAMERA_INTERVAL_IDLE_MS;

$resp = ['ok' => true, 'next_ms' => $next];
$fw = firmware_version();
if ($fw !== null) {
    $resp['fw'] = $fw; // la caméra se met à jour si sa version est différente
}
json_out_and_continue($resp);

// Après la réponse : levée d'alerte éventuelle + vérification des autres appareils
if ($m) {
    mark_back_online($m, 'camera');
}
check_offline();
