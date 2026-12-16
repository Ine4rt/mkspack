<?php
/*
 * Vérification « hors ligne » appelée par une tâche planifiée (facultatif).
 *   https://brodeuses.ineart.be/api/cron.php?key=<CRON_KEY>
 * Ou en ligne de commande :  php api/cron.php
 * Utile si TOUT l'atelier tombe (plus aucun appareil pour déclencher la vérification).
 */

declare(strict_types=1);

require __DIR__ . '/../lib/bootstrap.php';
require __DIR__ . '/../lib/monitor.php';

if (PHP_SAPI !== 'cli') {
    $key = (string) (param('key') ?? '');
    if (CRON_KEY === '' || !hash_equals(CRON_KEY, $key)) {
        json_out(['ok' => false, 'error' => 'clé invalide'], 403);
    }
}
$alerts = check_offline(true);
json_out(['ok' => true, 'alerts' => count($alerts)]);
