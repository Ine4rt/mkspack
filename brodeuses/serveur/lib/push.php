<?php
/*
 * Envoi des notifications Web Push (librairie minishlink/web-push, dossier vendor/).
 */

declare(strict_types=1);

use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\WebPush;

function push_available(): bool
{
    return is_file(APP_ROOT . '/vendor/autoload.php') && VAPID_PUBLIC_KEY !== '' && VAPID_PRIVATE_KEY !== '';
}

/**
 * Envoie une notification à tous les téléphones abonnés.
 *
 * @param string   $title     Titre (ex. "PR620 arrêtée")
 * @param string   $body      Texte
 * @param int|null $machineId Machine concernée (l'appui ouvre le dashboard sur elle)
 * @param string   $tag       Les notifications de même tag se remplacent
 * @return array{sent:int, failed:int, removed:int}
 */
function send_push_all(string $title, string $body, ?int $machineId = null, string $tag = 'brodeuses'): array
{
    $result = ['sent' => 0, 'failed' => 0, 'removed' => 0];
    if (!push_available()) {
        app_log('PUSH non configuré, notification ignorée : ' . $title);
        return $result;
    }
    require_once APP_ROOT . '/vendor/autoload.php';

    $subs = db()->query('SELECT id, endpoint, p256dh, auth FROM push_subscriptions')->fetchAll();
    if (!$subs) {
        return $result;
    }

    $webPush = new WebPush([
        'VAPID' => [
            'subject'    => VAPID_SUBJECT,
            'publicKey'  => VAPID_PUBLIC_KEY,
            'privateKey' => VAPID_PRIVATE_KEY,
        ],
    ], ['TTL' => 3600, 'urgency' => 'high'], 10);
    $webPush->setReuseVAPIDHeaders(true);

    $payload = json_encode([
        'title'   => $title,
        'body'    => $body,
        'tag'     => $tag,
        'machine' => $machineId,
        'url'     => './' . ($machineId ? '?machine=' . $machineId : ''),
        'ts'      => time(),
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

    $byEndpoint = [];
    foreach ($subs as $s) {
        $byEndpoint[$s['endpoint']] = (int) $s['id'];
        $webPush->queueNotification(
            Subscription::create([
                'endpoint' => $s['endpoint'],
                'keys'     => ['p256dh' => $s['p256dh'], 'auth' => $s['auth']],
                'contentEncoding' => 'aes128gcm', // format moderne (Chrome, Firefox, Safari/iPhone)
            ]),
            $payload
        );
    }

    $del = db()->prepare('DELETE FROM push_subscriptions WHERE id = ?');
    $ok  = db()->prepare('UPDATE push_subscriptions SET last_ok = ? WHERE id = ?');
    foreach ($webPush->flush() as $report) {
        $endpoint = $report->getEndpoint();
        $id = $byEndpoint[$endpoint] ?? null;
        if ($report->isSuccess()) {
            $result['sent']++;
            if ($id) {
                $ok->execute([time(), $id]);
            }
        } else {
            $result['failed']++;
            app_log('PUSH échec ' . substr($endpoint, 0, 60) . '… : ' . $report->getReason());
            // 404 / 410 : abonnement expiré (téléphone désabonné ou appli supprimée)
            if ($report->isSubscriptionExpired() && $id) {
                $del->execute([$id]);
                $result['removed']++;
            }
        }
    }
    app_log("PUSH « $title » : {$result['sent']} envoyée(s), {$result['failed']} échec(s)");
    return $result;
}
