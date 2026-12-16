<?php
/*
 * ============================================================
 *  CONFIGURATION DU DASHBOARD BRODEUSES
 * ============================================================
 *  1. Copiez ce fichier sous le nom  config.php  (même dossier).
 *  2. Remplissez les valeurs ci-dessous.
 *  3. Ne partagez jamais config.php : il contient vos mots de passe.
 */

// ---------- Base de données MySQL (infos du panneau One.com) ----------
define('DB_HOST', 'xxxxx.mysql.db');      // ex. "ineart.be.mysql" (voir One.com > Base de données)
define('DB_NAME', 'ineart_bebrodeuses');  // nom de la base
define('DB_USER', 'ineart_bebrodeuses');  // utilisateur (souvent identique au nom)
define('DB_PASS', 'MOT_DE_PASSE_DE_LA_BASE');

// ---------- Sécurité ----------
// Token partagé par les caméras et les prises Shelly.
// Uniquement lettres et chiffres, 32 caractères ou plus. Exemple : générez-le sur setup.php
define('DEVICE_TOKEN', 'CHANGEZ_MOI_token_appareils_0123456789abcdef');

// Code d'accès au dashboard (ce que vous taperez sur le téléphone).
define('DASHBOARD_CODE', 'CHANGEZ_MOI');

// Clé pour l'URL de vérification « cron » (lettres et chiffres).
define('CRON_KEY', 'CHANGEZ_MOI_cle_cron_123456');

// ---------- Notifications push (VAPID) ----------
// Générez les clés sur la page setup.php, puis collez-les ici.
define('VAPID_PUBLIC_KEY',  '');
define('VAPID_PRIVATE_KEY', '');
define('VAPID_SUBJECT', 'mailto:votre-adresse@exemple.be'); // votre vraie adresse e-mail

// ---------- Machines ----------
define('NB_MACHINES', 3);

// ---------- Détection « hors ligne » (en minutes) ----------
// La Shelly envoie un battement de cœur toutes les 5 min : 12 min = 2 battements ratés.
define('SHELLY_OFFLINE_MIN', 12);
// La caméra envoie une photo toutes les 2,5 s (ou 30 s en mode économie) : 3 min suffit.
define('CAMERA_OFFLINE_MIN', 3);
// Envoyer aussi une notification quand un appareil revient en ligne ?
define('NOTIFY_BACK_ONLINE', true);

// ---------- Rythme des photos (en millisecondes) ----------
// Quand quelqu'un regarde le dashboard : une photo toutes les 2,5 s.
define('CAMERA_INTERVAL_ACTIVE_MS', 2500);
// Quand personne ne regarde : une photo toutes les 30 s (économise la bande passante).
// Mettez la même valeur que ci-dessus pour garder 2,5 s en permanence.
define('CAMERA_INTERVAL_IDLE_MS', 30000);
// Durée (s) pendant laquelle le dashboard est considéré « regardé » après sa dernière requête.
define('VIEWER_TIMEOUT_S', 90);

// ---------- Divers ----------
define('TIMEZONE', 'Europe/Brussels');
define('MAX_IMAGE_KB', 1500);          // taille max d'une photo acceptée
define('EVENTS_KEEP_DAYS', 30);        // historique des événements conservé

// Page d'installation setup.php : mettez false quand tout fonctionne.
define('SETUP_ENABLED', true);
