<?php
/*
 * État envoyé par une prise Shelly.
 *   GET /api/machine.php?id=1&state=stopped&power=3.2&event=change&token=<DEVICE_TOKEN>
 *   state : running | stopped | unknown      event : change | heartbeat | boot
 * Quand une machine passe de « en marche » à « arrêtée », une notification push est envoyée.
 */

declare(strict_types=1);

require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/monitor.php';

$json = json_body();
require_device_token($json);
$id = machine_id_or_fail(param('id', $json));

$state = param('state', $json) ?? 'unknown';
if (!in_array($state, ['running', 'stopped', 'unknown'], true)) {
    json_out(['ok' => false, 'error' => 'état invalide'], 400);
}
$powerRaw = param('power', $json);
$power = ($powerRaw !== null && is_numeric($powerRaw)) ? (float) $powerRaw : null;
$event = substr(preg_replace('/[^a-z_]/', '', (string) (param('event', $json) ?? 'change')), 0, 20);

$now = time();
$pdo = db();
$m = machine_row($id);
if (!$m) {
    json_out(['ok' => false, 'error' => 'machine inconnue'], 404);
}

$pdo->prepare('UPDATE machines SET shelly_last_seen = ?, power = COALESCE(?, power) WHERE id = ?')
    ->execute([$now, $power, $id]);

$changed = false;
$notify = false;
if ($state !== 'unknown' && $state !== $m['state']) {
    // Mise à jour conditionnelle : si deux requêtes arrivent en même temps, une seule « gagne »
    $st = $pdo->prepare('UPDATE machines SET state = ?, state_since = ? WHERE id = ? AND state = ?');
    $st->execute([$state, $now, $id, $m['state']]);
    $changed = $st->rowCount() === 1;
    if ($changed) {
        log_event($id, 'state', $m['state'] . ' -> ' . $state . " ($event)", $power);
        // Notification seulement pour un vrai arrêt (pas au tout premier signal de la prise)
        $notify = $state === 'stopped' && $m['state'] === 'running';
    }
}

json_out_and_continue(['ok' => true, 'changed' => $changed, 'state' => $state]);

if ($notify) {
    $duration = $m['state_since'] ? intdiv($now - (int) $m['state_since'], 60) : null;
    $body = 'Arrêtée à ' . date('H:i') . ($duration !== null ? " après $duration min de broderie" : '') . '.';
    send_push_all($m['name'] . ' arrêtée', $body, $id, 'machine-' . $id);
}
mark_back_online($m, 'shelly');
check_offline();
