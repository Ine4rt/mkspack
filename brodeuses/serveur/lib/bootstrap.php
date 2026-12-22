<?php
/*
 * Chargé par toutes les pages PHP : configuration, base de données, utilitaires.
 */

declare(strict_types=1);

define('APP_ROOT', dirname(__DIR__));
define('DATA_DIR', APP_ROOT . '/data');

if (!is_file(APP_ROOT . '/config.php')) {
    http_response_code(500);
    header('Content-Type: text/plain; charset=utf-8');
    exit("config.php introuvable : copiez config.exemple.php en config.php et remplissez-le.\n");
}
require APP_ROOT . '/config.php';

date_default_timezone_set(defined('TIMEZONE') ? TIMEZONE : 'Europe/Brussels');
ini_set('display_errors', '0');
error_reporting(E_ALL);

/** Connexion PDO unique. */
function db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4';
        $pdo = new PDO($dsn, DB_USER, DB_PASS, [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]);
    }
    return $pdo;
}

/** Réponse JSON puis fin du script. */
function json_out(array $data, int $code = 200): never
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/**
 * Envoie la réponse JSON au client et ferme la connexion, mais laisse le
 * script continuer (pour envoyer les notifications sans faire attendre l'appareil).
 */
function json_out_and_continue(array $data, int $code = 200): void
{
    $body = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    ignore_user_abort(true);
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('Content-Length: ' . strlen($body));
    header('Connection: close');
    echo $body;
    if (function_exists('fastcgi_finish_request')) {
        fastcgi_finish_request();
    } else {
        while (ob_get_level() > 0) {
            ob_end_flush();
        }
        flush();
    }
}

/** Corps JSON de la requête (tableau vide si absent). */
function json_body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') {
        return [];
    }
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

/** Paramètre GET ou POST (formulaire ou JSON). */
function param(string $name, ?array $json = null): ?string
{
    if (isset($_GET[$name])) {
        return (string) $_GET[$name];
    }
    if (isset($_POST[$name])) {
        return (string) $_POST[$name];
    }
    if ($json !== null && isset($json[$name]) && is_scalar($json[$name])) {
        return (string) $json[$name];
    }
    return null;
}

/** En-tête HTTP (ex. "X-Token"). */
function header_value(string $name): ?string
{
    $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
    return isset($_SERVER[$key]) ? (string) $_SERVER[$key] : null;
}

/** Vérifie le token secret des appareils (en-tête X-Token ou paramètre token). */
function require_device_token(?array $json = null): void
{
    $token = header_value('X-Token') ?? param('token', $json) ?? '';
    if (DEVICE_TOKEN === '' || !hash_equals(DEVICE_TOKEN, $token)) {
        json_out(['ok' => false, 'error' => 'token invalide'], 403);
    }
}

/** Identifiant de machine valide (1..NB_MACHINES) ou erreur 400. */
function machine_id_or_fail(?string $raw): int
{
    $id = filter_var($raw, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => NB_MACHINES]]);
    if ($id === false || $id === null) {
        json_out(['ok' => false, 'error' => 'identifiant de machine invalide'], 400);
    }
    return $id;
}

/** IP publique du client (One.com passe parfois par un proxy). */
function client_ip(): string
{
    foreach (['HTTP_X_FORWARDED_FOR', 'HTTP_X_REAL_IP', 'REMOTE_ADDR'] as $k) {
        if (!empty($_SERVER[$k])) {
            $ip = trim(explode(',', (string) $_SERVER[$k])[0]);
            if (filter_var($ip, FILTER_VALIDATE_IP)) {
                return $ip;
            }
        }
    }
    return '';
}

function setting_get(string $k, string $default = ''): string
{
    $st = db()->prepare('SELECT v FROM settings WHERE k = ?');
    $st->execute([$k]);
    $v = $st->fetchColumn();
    return $v === false ? $default : (string) $v;
}

function setting_set(string $k, string $v): void
{
    $st = db()->prepare('INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)');
    $st->execute([$k, $v]);
}

/** Crée les lignes manquantes si NB_MACHINES a été augmenté (ex. 4e prise). */
function ensure_machines(): void
{
    $st = db()->prepare('INSERT IGNORE INTO machines (id, name) VALUES (?, ?)');
    for ($i = 1; $i <= NB_MACHINES; $i++) {
        $st->execute([$i, 'Brodeuse ' . $i]);
    }
}

function machine_row(int $id): ?array
{
    $st = db()->prepare('SELECT * FROM machines WHERE id = ?');
    $st->execute([$id]);
    $row = $st->fetch();
    if (!$row) {
        ensure_machines();
        $st->execute([$id]);
        $row = $st->fetch();
    }
    return $row ?: null;
}

function log_event(int $machineId, string $type, ?string $detail = null, ?float $power = null): void
{
    $st = db()->prepare('INSERT INTO events (machine_id, type, detail, power, created_at) VALUES (?, ?, ?, ?, ?)');
    $st->execute([$machineId, $type, $detail, $power, time()]);
}

/** Petit fichier de log pour le diagnostic (data/log.txt, limité à ~200 Ko). */
function app_log(string $msg): void
{
    $file = DATA_DIR . '/log.txt';
    if (is_file($file) && filesize($file) > 200000) {
        @rename($file, DATA_DIR . '/log.old.txt');
    }
    @file_put_contents($file, date('Y-m-d H:i:s') . ' ' . $msg . "\n", FILE_APPEND | LOCK_EX);
}

/** Version du firmware caméra proposée en mise à jour (firmware/version.txt), ou null. */
function firmware_version(): ?string
{
    $file = APP_ROOT . '/firmware/version.txt';
    if (!is_file($file) || !is_file(APP_ROOT . '/firmware/camera.bin')) {
        return null;
    }
    $v = trim((string) file_get_contents($file));
    return preg_match('/^[0-9A-Za-z.\-]{1,20}$/', $v) ? $v : null;
}

/** Toute exception non gérée renvoie un JSON propre (et est notée dans data/log.txt). */
set_exception_handler(function (Throwable $e): void {
    app_log('ERREUR ' . get_class($e) . ': ' . $e->getMessage() . ' @' . basename($e->getFile()) . ':' . $e->getLine());
    if (!headers_sent()) {
        json_out(['ok' => false, 'error' => 'erreur serveur (voir data/log.txt)'], 500);
    }
});
