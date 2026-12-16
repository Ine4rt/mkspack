<?php
/*
 * Détection des appareils hors ligne et construction de l'état des machines.
 *
 * Pas de processus permanent sur un mutualisé : la vérification est lancée
 *  - à chaque envoi d'une caméra ou d'une prise (au plus une fois par minute),
 *  - à chaque ouverture du dashboard,
 *  - et, en option, par une tâche planifiée externe (api/cron.php).
 */

declare(strict_types=1);

require_once __DIR__ . '/push.php';

const OFFLINE_CHECK_EVERY_S = 60;

function shelly_online(array $m, int $now): bool
{
    return $m['shelly_last_seen'] !== null && $now - (int) $m['shelly_last_seen'] < SHELLY_OFFLINE_MIN * 60;
}

function camera_online(array $m, int $now): bool
{
    return $m['camera_last_seen'] !== null && $now - (int) $m['camera_last_seen'] < CAMERA_OFFLINE_MIN * 60;
}

/**
 * Vérifie les appareils silencieux et envoie une alerte (une seule fois par panne).
 * Retourne la liste des alertes envoyées.
 */
function check_offline(bool $force = false): array
{
    $now = time();
    $pdo = db();

    if (!$force) {
        // Verrou « au plus une fois par minute », sûr même avec plusieurs requêtes simultanées.
        $st = $pdo->prepare("UPDATE settings SET v = ? WHERE k = 'last_offline_check' AND CAST(v AS UNSIGNED) <= ?");
        $st->execute([(string) $now, $now - OFFLINE_CHECK_EVERY_S]);
        if ($st->rowCount() === 0) {
            return [];
        }
    } else {
        setting_set('last_offline_check', (string) $now);
    }

    $alerts = [];
    $machines = $pdo->query('SELECT * FROM machines WHERE id <= ' . (int) NB_MACHINES . ' ORDER BY id')->fetchAll();
    foreach ($machines as $m) {
        $id = (int) $m['id'];
        $name = $m['name'];

        // Prise Shelly : alerte seulement si elle a déjà été vue au moins une fois
        if ($m['shelly_last_seen'] !== null && !shelly_online($m, $now) && !(int) $m['shelly_offline_alerted']) {
            $mins = intdiv($now - (int) $m['shelly_last_seen'], 60);
            $pdo->prepare('UPDATE machines SET shelly_offline_alerted = 1 WHERE id = ?')->execute([$id]);
            log_event($id, 'shelly_offline', "silence depuis $mins min");
            $alerts[] = [$id, "$name : prise hors ligne", "Plus de nouvelles de la prise depuis $mins min (Wi-Fi ou courant coupé ?)", "offline-shelly-$id"];
        }

        // Caméra
        if ($m['camera_last_seen'] !== null && !camera_online($m, $now) && !(int) $m['camera_offline_alerted']) {
            $mins = intdiv($now - (int) $m['camera_last_seen'], 60);
            $pdo->prepare('UPDATE machines SET camera_offline_alerted = 1 WHERE id = ?')->execute([$id]);
            log_event($id, 'camera_offline', "silence depuis $mins min");
            $alerts[] = [$id, "$name : caméra hors ligne", "Plus de photo depuis $mins min (caméra débranchée ou Wi-Fi coupé ?)", "offline-camera-$id"];
        }
    }

    foreach ($alerts as [$id, $title, $body, $tag]) {
        send_push_all($title, $body, $id, $tag);
    }

    // Purge de l'historique, une fois par jour
    if ((int) setting_get('last_purge', '0') < $now - 86400) {
        setting_set('last_purge', (string) $now);
        $pdo->prepare('DELETE FROM events WHERE created_at < ?')->execute([$now - EVENTS_KEEP_DAYS * 86400]);
        $pdo->prepare('DELETE FROM auth_tokens WHERE last_used < ?')->execute([$now - 365 * 86400]);
    }

    return $alerts;
}

/**
 * Un appareil vient de donner signe de vie : si une alerte « hors ligne » avait été
 * envoyée, on la lève (et on prévient, si NOTIFY_BACK_ONLINE).
 */
function mark_back_online(array $m, string $device): void
{
    $col = $device === 'camera' ? 'camera_offline_alerted' : 'shelly_offline_alerted';
    if (!(int) $m[$col]) {
        return;
    }
    $st = db()->prepare("UPDATE machines SET $col = 0 WHERE id = ? AND $col = 1");
    $st->execute([(int) $m['id']]);
    if ($st->rowCount() === 0) {
        return; // une autre requête s'en est déjà occupée
    }
    log_event((int) $m['id'], $device . '_online');
    if (NOTIFY_BACK_ONLINE) {
        $what = $device === 'camera' ? 'caméra' : 'prise';
        send_push_all($m['name'] . " : $what de nouveau en ligne", 'Le signal est revenu.', (int) $m['id'], "offline-$device-" . $m['id']);
    }
}

/** État de toutes les machines, au format renvoyé par api/status.php. */
function machines_status(): array
{
    $now = time();
    $rows = db()->query('SELECT * FROM machines WHERE id <= ' . (int) NB_MACHINES . ' ORDER BY id')->fetchAll();
    $clientIp = client_ip();
    $out = [];
    foreach ($rows as $m) {
        $shellyOn = shelly_online($m, $now);
        $cameraOn = camera_online($m, $now);
        $state = $m['state'];
        $status = !$shellyOn ? 'offline' : ($state === 'running' ? 'running' : ($state === 'stopped' ? 'stopped' : 'unknown'));
        $out[] = [
            'id'               => (int) $m['id'],
            'name'             => $m['name'],
            'status'           => $status,           // running | stopped | offline | unknown
            'state'            => $state,            // dernier état connu envoyé par la prise
            'state_since'      => $m['state_since'] !== null ? (int) $m['state_since'] : null,
            'power'            => $m['power'] !== null ? round((float) $m['power'], 1) : null,
            'shelly_online'    => $shellyOn,
            'shelly_last_seen' => $m['shelly_last_seen'] !== null ? (int) $m['shelly_last_seen'] : null,
            'camera_online'    => $cameraOn,
            'camera_last_seen' => $m['camera_last_seen'] !== null ? (int) $m['camera_last_seen'] : null,
            'photo_ts'         => $m['photo_ts'] !== null ? (int) $m['photo_ts'] : null,
            'camera_local_ip'  => $m['camera_local_ip'],
            'camera_rssi'      => $m['camera_rssi'] !== null ? (int) $m['camera_rssi'] : null,
            // Même IP publique que la caméra => le téléphone est sans doute sur le Wi-Fi de l'atelier
            'same_network'     => $clientIp !== '' && $clientIp === $m['camera_public_ip'],
        ];
    }
    return $out;
}
