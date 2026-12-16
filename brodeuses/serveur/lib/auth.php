<?php
/*
 * Connexion au dashboard : un code d'accès, puis un cookie valable 1 an
 * (pratique pour l'appli installée sur l'écran d'accueil).
 */

declare(strict_types=1);

const AUTH_COOKIE = 'brodeuses_auth';
const AUTH_LIFETIME = 365 * 24 * 3600;
const LOGIN_MAX_FAILS = 8;        // essais ratés autorisés...
const LOGIN_WINDOW_S = 15 * 60;   // ...par tranche de 15 minutes

function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
        || (($_SERVER['SERVER_PORT'] ?? '') === '443');
}

function set_auth_cookie(string $value, int $expires): void
{
    setcookie(AUTH_COOKIE, $value, [
        'expires'  => $expires,
        'path'     => '/',
        'secure'   => is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function is_logged_in(): bool
{
    $token = $_COOKIE[AUTH_COOKIE] ?? '';
    if (!is_string($token) || strlen($token) !== 64 || !ctype_xdigit($token)) {
        return false;
    }
    $hash = hash('sha256', $token);
    $st = db()->prepare('SELECT last_used FROM auth_tokens WHERE token_hash = ?');
    $st->execute([$hash]);
    $last = $st->fetchColumn();
    if ($last === false) {
        return false;
    }
    if ((int) $last < time() - AUTH_LIFETIME) {
        db()->prepare('DELETE FROM auth_tokens WHERE token_hash = ?')->execute([$hash]);
        return false;
    }
    // On prolonge (au plus une fois par heure pour limiter les écritures)
    if ((int) $last < time() - 3600) {
        db()->prepare('UPDATE auth_tokens SET last_used = ? WHERE token_hash = ?')->execute([time(), $hash]);
        set_auth_cookie($token, time() + AUTH_LIFETIME);
    }
    return true;
}

function require_login(): void
{
    if (!is_logged_in()) {
        json_out(['ok' => false, 'error' => 'non connecté', 'login' => true], 401);
    }
}

/** Renvoie true si le code est bon (et pose le cookie), false sinon. */
function attempt_login(string $code): bool
{
    $ip = client_ip();
    $pdo = db();
    $pdo->prepare('DELETE FROM login_attempts WHERE created_at < ?')->execute([time() - LOGIN_WINDOW_S]);
    $st = $pdo->prepare('SELECT COUNT(*) FROM login_attempts WHERE ip = ?');
    $st->execute([$ip]);
    if ((int) $st->fetchColumn() >= LOGIN_MAX_FAILS) {
        json_out(['ok' => false, 'error' => 'Trop d\'essais. Réessayez dans 15 minutes.'], 429);
    }

    if (DASHBOARD_CODE === '' || !hash_equals(DASHBOARD_CODE, $code)) {
        $pdo->prepare('INSERT INTO login_attempts (ip, created_at) VALUES (?, ?)')->execute([$ip, time()]);
        usleep(400000); // ralentit les essais automatiques
        return false;
    }

    $token = bin2hex(random_bytes(32));
    $ua = substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255);
    $pdo->prepare('INSERT INTO auth_tokens (token_hash, created_at, last_used, user_agent) VALUES (?, ?, ?, ?)')
        ->execute([hash('sha256', $token), time(), time(), $ua]);
    $pdo->prepare('DELETE FROM login_attempts WHERE ip = ?')->execute([$ip]);
    set_auth_cookie($token, time() + AUTH_LIFETIME);
    return true;
}

function logout(): void
{
    $token = $_COOKIE[AUTH_COOKIE] ?? '';
    if (is_string($token) && $token !== '') {
        db()->prepare('DELETE FROM auth_tokens WHERE token_hash = ?')->execute([hash('sha256', $token)]);
    }
    set_auth_cookie('', time() - 3600);
}
