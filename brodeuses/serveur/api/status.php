<?php
/*
 * État des machines pour le dashboard (JSON). Nécessite d'être connecté.
 */

declare(strict_types=1);

require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/auth.php';
require __DIR__ . '/../lib/monitor.php';

require_login();

$now = time();
// On note que le dashboard est regardé (les caméras passent au rythme rapide)
if ((int) setting_get('last_view', '0') < $now - 10) {
    setting_set('last_view', (string) $now);
}
ensure_machines();
check_offline();

json_out([
    'ok'       => true,
    'now'      => $now,
    'machines' => machines_status(),
    'push'     => push_available(),
    'thresholds' => ['shelly_offline_min' => SHELLY_OFFLINE_MIN, 'camera_offline_min' => CAMERA_OFFLINE_MIN],
]);
