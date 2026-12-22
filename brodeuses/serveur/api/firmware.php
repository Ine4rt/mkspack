<?php
/*
 * Téléchargement du firmware des caméras (mise à jour par Wi-Fi).
 *   GET /api/firmware.php?id=1&token=<DEVICE_TOKEN>
 * Fichiers : firmware/camera.bin et firmware/version.txt
 */

declare(strict_types=1);

require __DIR__ . '/../lib/bootstrap.php';

require_device_token();
$id = machine_id_or_fail(param('id'));

$bin = APP_ROOT . '/firmware/camera.bin';
if (!is_file($bin)) {
    json_out(['ok' => false, 'error' => 'aucun firmware disponible'], 404);
}
$current = header_value('x-ESP32-version');
$available = firmware_version();
if ($current !== null && $available !== null && $current === $available) {
    http_response_code(304);
    exit;
}
app_log("FIRMWARE caméra $id : mise à jour " . ($current ?? '?') . ' -> ' . ($available ?? '?'));
header('Content-Type: application/octet-stream');
header('Content-Disposition: attachment; filename=camera.bin');
header('Content-Length: ' . filesize($bin));
header('x-MD5: ' . md5_file($bin));
readfile($bin);
