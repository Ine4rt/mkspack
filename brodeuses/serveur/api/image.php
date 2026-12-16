<?php
/*
 * Dernière photo d'une caméra :  /api/image.php?id=1
 * Les photos sont dans data/ (inaccessible directement) : il faut être connecté.
 */

declare(strict_types=1);

require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/auth.php';

require_login();
$id = machine_id_or_fail(param('id'));
$file = DATA_DIR . "/latest_$id.jpg";

clearstatcache(true, $file);
if (!is_file($file)) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    exit('Pas encore de photo');
}

$mtime = (int) filemtime($file);
$size = (int) filesize($file);
$etag = '"' . $mtime . '-' . $size . '"';
header('Cache-Control: private, no-cache');
header('ETag: ' . $etag);
header('Last-Modified: ' . gmdate('D, d M Y H:i:s', $mtime) . ' GMT');
if (trim((string) ($_SERVER['HTTP_IF_NONE_MATCH'] ?? '')) === $etag) {
    http_response_code(304);
    exit;
}
header('Content-Type: image/jpeg');
header('Content-Length: ' . $size);
readfile($file);
