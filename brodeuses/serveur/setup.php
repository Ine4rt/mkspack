<?php
/*
 * Page d'installation et de diagnostic.
 * Ouvrez https://brodeuses.ineart.be/setup.php après l'upload.
 * Quand tout est vert : mettez SETUP_ENABLED à false dans config.php.
 */

declare(strict_types=1);

define('APP_ROOT_SETUP', __DIR__);

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');

$configOk = is_file(__DIR__ . '/config.php');
if ($configOk) {
    require __DIR__ . '/lib/bootstrap.php';
    restore_exception_handler();
    if (!SETUP_ENABLED) {
        http_response_code(403);
        exit('Page désactivée (SETUP_ENABLED = false dans config.php).');
    }
}

function h(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
}

$checks = [];
function check(string $label, bool $ok, string $hint = '', bool $warnOnly = false): void
{
    global $checks;
    $checks[] = [$label, $ok ? 'ok' : ($warnOnly ? 'warn' : 'ko'), $hint];
}

$message = '';

// --- Action : créer les tables ---
if ($configOk && ($_POST['action'] ?? '') === 'create_tables') {
    try {
        $sql = file_get_contents(__DIR__ . '/sql/schema.sql');
        $sql = preg_replace('/^\s*--.*$/m', '', (string) $sql);
        foreach (array_filter(array_map('trim', explode(';', $sql))) as $stmt) {
            db()->exec($stmt);
        }
        $message = 'Tables créées (ou déjà présentes).';
    } catch (Throwable $e) {
        $message = 'Erreur : ' . $e->getMessage();
    }
}

// --- Vérifications ---
check('PHP 8.1 ou plus récent (actuel : ' . PHP_VERSION . ')', version_compare(PHP_VERSION, '8.1.0', '>='),
    'Dans le panneau One.com : Paramètres avancés > Version PHP, choisissez 8.2 ou 8.3.');
foreach (['pdo_mysql', 'curl', 'openssl', 'mbstring', 'json'] as $ext) {
    check("Extension PHP $ext", extension_loaded($ext));
}
check('Extension PHP gmp (facultative, accélère le chiffrement)', extension_loaded('gmp'), 'Pas grave si absente.', true);
check('config.php présent', $configOk, 'Copiez config.exemple.php en config.php.');

$dbOk = false;
$tablesOk = false;
if ($configOk) {
    check('DEVICE_TOKEN modifié (8 caractères minimum)', !str_starts_with(DEVICE_TOKEN, 'CHANGEZ_MOI') && strlen(DEVICE_TOKEN) >= 8,
        'Mettez un token d\'au moins 8 lettres/chiffres (suggestion plus bas).');
    check('DEVICE_TOKEN long (16 caractères ou plus, conseillé)', strlen(DEVICE_TOKEN) >= 16,
        'Un token court est plus facile à deviner. Facultatif.', true);
    check('DEVICE_TOKEN : lettres et chiffres uniquement', (bool) preg_match('/^[A-Za-z0-9]+$/', DEVICE_TOKEN));
    check('DASHBOARD_CODE modifié', DASHBOARD_CODE !== 'CHANGEZ_MOI' && strlen(DASHBOARD_CODE) >= 6,
        'Au moins 6 caractères.');
    check('CRON_KEY modifiée', !str_starts_with(CRON_KEY, 'CHANGEZ_MOI'), '', true);
    check('Dossier data/ accessible en écriture', is_writable(DATA_DIR),
        'Dans FileZilla : clic droit sur data > Droits d\'accès au fichier > 755 (ou 775).');
    try {
        db()->query('SELECT 1');
        $dbOk = true;
    } catch (Throwable $e) {
        $dbErr = $e->getMessage();
    }
    check('Connexion à la base MySQL', $dbOk, isset($dbErr) ? 'Vérifiez DB_HOST / DB_NAME / DB_USER / DB_PASS. Détail : ' . $dbErr : '');
    if ($dbOk) {
        try {
            $n = db()->query("SELECT COUNT(*) FROM machines")->fetchColumn();
            db()->query("SELECT COUNT(*) FROM push_subscriptions, settings, auth_tokens, login_attempts, events LIMIT 1");
            $tablesOk = true;
        } catch (Throwable $e) {
        }
        check('Tables créées', $tablesOk, 'Importez sql/schema.sql dans phpMyAdmin, ou cliquez sur le bouton ci-dessous.');
    }
    $vendorOk = is_file(APP_ROOT . '/vendor/autoload.php');
    check('Librairie web-push (dossier vendor/)', $vendorOk, 'Uploadez le dossier vendor/ complet.');
    check('Clés VAPID renseignées', VAPID_PUBLIC_KEY !== '' && VAPID_PRIVATE_KEY !== '', 'Copiez les clés générées plus bas dans config.php.');
    check('VAPID_SUBJECT = votre adresse e-mail', !str_contains(VAPID_SUBJECT, 'exemple.be'), 'Ex. mailto:contact@votredomaine.be', true);
    check('Site servi en HTTPS', (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https'),
        'Activez le certificat SSL du sous-domaine dans One.com (obligatoire pour la PWA).');
}

// --- Suggestions de secrets ---
$suggestToken = bin2hex(random_bytes(20));
$suggestCron = bin2hex(random_bytes(12));
$vapid = null;
$vapidErr = '';
if ($configOk && is_file(APP_ROOT . '/vendor/autoload.php') && VAPID_PUBLIC_KEY === '') {
    try {
        require_once APP_ROOT . '/vendor/autoload.php';
        $vapid = \Minishlink\WebPush\VAPID::createVapidKeys();
    } catch (Throwable $e) {
        $vapidErr = $e->getMessage();
    }
}

$base = (is_https_setup() ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? 'brodeuses.ineart.be')
      . rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/'), '/');
function is_https_setup(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}
?><!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Installation – Brodeuses</title>
<style>
  body { font-family: system-ui, sans-serif; background:#111418; color:#e8eaed; margin:0; padding:16px; line-height:1.45 }
  main { max-width: 780px; margin: 0 auto }
  h1 { font-size: 1.4rem } h2 { font-size: 1.1rem; margin-top: 28px }
  li { margin: 6px 0; list-style: none }
  ul { padding: 0 }
  .ok::before { content: "✔ "; color:#22c55e } .ko::before { content: "✘ "; color:#ef4444 } .warn::before { content: "! "; color:#f59e0b }
  .hint { color:#9aa0a6; font-size: .9em; display:block; margin-left: 1.3em }
  code, pre { background:#1f242b; padding: 2px 6px; border-radius: 6px; word-break: break-all; white-space: pre-wrap }
  pre { padding: 10px }
  button { background:#2563eb; color:#fff; border:0; border-radius:8px; padding:10px 16px; font-size:1rem }
  .msg { background:#1e3a5f; padding:10px; border-radius:8px }
</style>
</head>
<body><main>
<h1>Installation du dashboard brodeuses</h1>
<?php if ($message): ?><p class="msg"><?= h($message) ?></p><?php endif; ?>

<h2>1. Vérifications</h2>
<ul>
<?php foreach ($checks as [$label, $cls, $hint]): ?>
  <li class="<?= $cls ?>"><?= h($label) ?><?php if ($cls !== 'ok' && $hint): ?><span class="hint"><?= h($hint) ?></span><?php endif; ?></li>
<?php endforeach; ?>
</ul>

<?php if ($dbOk && !$tablesOk): ?>
<form method="post"><input type="hidden" name="action" value="create_tables">
  <button>Créer les tables maintenant</button></form>
<?php endif; ?>

<h2>2. Clés VAPID (notifications)</h2>
<?php if ($vapid): ?>
  <p>Copiez ces deux lignes dans <code>config.php</code> (à la place des lignes VAPID vides), puis rechargez cette page.
     <strong>Ne les régénérez plus ensuite</strong> : sinon les téléphones déjà abonnés devront se réabonner.</p>
  <pre>define('VAPID_PUBLIC_KEY',  '<?= h($vapid['publicKey']) ?>');
define('VAPID_PRIVATE_KEY', '<?= h($vapid['privateKey']) ?>');</pre>
<?php elseif ($configOk && VAPID_PUBLIC_KEY !== ''): ?>
  <p class="ok">Clés déjà configurées.</p>
<?php else: ?>
  <p class="ko">Génération impossible pour l'instant <?= $vapidErr ? '(' . h($vapidErr) . ')' : '(config.php ou vendor/ manquant)' ?>.</p>
<?php endif; ?>

<h2>3. Secrets suggérés (aléatoires)</h2>
<p>Si vous n'avez pas encore choisi vos secrets, vous pouvez utiliser ceux-ci :</p>
<pre>define('DEVICE_TOKEN', '<?= h($suggestToken) ?>');
define('CRON_KEY', '<?= h($suggestCron) ?>');</pre>

<?php if ($configOk): ?>
<h2>4. Adresses à mettre dans les appareils</h2>
<ul>
  <li>Caméras (firmware) : <code><?= h($base) ?>/api/upload.php</code></li>
  <li>Prises Shelly (script) : <code><?= h($base) ?>/api/machine.php</code></li>
  <li>Tâche planifiée (facultatif) : <code><?= h($base) ?>/api/cron.php?key=VOTRE_CRON_KEY</code></li>
  <li>Dashboard : <a href="./" style="color:#60a5fa"><?= h($base) ?>/</a></li>
</ul>
<?php endif; ?>

<h2>5. Quand tout est vert</h2>
<p>Dans <code>config.php</code>, passez <code>define('SETUP_ENABLED', false);</code> pour désactiver cette page.</p>
</main></body></html>
