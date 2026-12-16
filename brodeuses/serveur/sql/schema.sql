-- ============================================================
--  Dashboard brodeuses : création des tables (MySQL / MariaDB)
--  À importer une seule fois dans phpMyAdmin (onglet « Importer »).
--  Toutes les heures sont stockées en secondes Unix (UTC).
-- ============================================================

SET NAMES utf8mb4;

-- Une ligne par brodeuse
CREATE TABLE IF NOT EXISTS machines (
  id                      TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  name                    VARCHAR(40)  NOT NULL,
  state                   ENUM('unknown','running','stopped') NOT NULL DEFAULT 'unknown',
  state_since             INT UNSIGNED NULL,
  power                   FLOAT        NULL,
  shelly_last_seen        INT UNSIGNED NULL,
  shelly_offline_alerted  TINYINT(1)   NOT NULL DEFAULT 0,
  camera_last_seen        INT UNSIGNED NULL,
  camera_offline_alerted  TINYINT(1)   NOT NULL DEFAULT 0,
  photo_ts                INT UNSIGNED NULL,
  camera_local_ip         VARCHAR(45)  NULL,
  camera_public_ip        VARCHAR(45)  NULL,
  camera_rssi             SMALLINT     NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO machines (id, name) VALUES
  (1, 'PR620'),
  (2, 'PR1050X'),
  (3, 'Brodeuse 3');

-- Historique (changements d'état, hors ligne...) ; purgé automatiquement
CREATE TABLE IF NOT EXISTS events (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  machine_id  TINYINT UNSIGNED NOT NULL,
  type        VARCHAR(20)  NOT NULL,
  detail      VARCHAR(100) NULL,
  power       FLOAT        NULL,
  created_at  INT UNSIGNED NOT NULL,
  KEY idx_created (created_at),
  KEY idx_machine (machine_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Abonnements aux notifications push (un par téléphone / navigateur)
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  endpoint_hash  CHAR(64)     NOT NULL,
  endpoint       TEXT         NOT NULL,
  p256dh         VARCHAR(255) NOT NULL,
  auth           VARCHAR(255) NOT NULL,
  user_agent     VARCHAR(255) NULL,
  created_at     INT UNSIGNED NOT NULL,
  last_ok        INT UNSIGNED NULL,
  UNIQUE KEY uq_endpoint (endpoint_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Connexions au dashboard (cookie « se souvenir de moi »)
CREATE TABLE IF NOT EXISTS auth_tokens (
  token_hash  CHAR(64)     NOT NULL PRIMARY KEY,
  created_at  INT UNSIGNED NOT NULL,
  last_used   INT UNSIGNED NOT NULL,
  user_agent  VARCHAR(255) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Anti force brute sur le code d'accès
CREATE TABLE IF NOT EXISTS login_attempts (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  ip          VARCHAR(45)  NOT NULL,
  created_at  INT UNSIGNED NOT NULL,
  KEY idx_ip (ip, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Petites valeurs internes (dernière vérification, dernier affichage...)
CREATE TABLE IF NOT EXISTS settings (
  k  VARCHAR(40) NOT NULL PRIMARY KEY,
  v  VARCHAR(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO settings (k, v) VALUES
  ('last_offline_check', '0'),
  ('last_view', '0'),
  ('last_purge', '0');
