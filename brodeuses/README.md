# Surveillance des brodeuses — guide complet

Dashboard sur téléphone (PWA) pour 3 brodeuses Brother : état en direct, photo de la broderie
toutes les 2-3 s, alerte push à chaque arrêt, alerte si une caméra ou une prise ne répond plus.
Tout passe par l'hébergement One.com (PHP + MySQL). Aucun ordinateur ne reste allumé à l'atelier.

```
 Atelier (Wi-Fi)                                   One.com (brodeuses.ineart.be)          Téléphone
 ┌───────────────────────┐   photo JPEG / 2,5 s   ┌──────────────────────────┐   polling   ┌──────────┐
 │ Timer Camera X  (×3)  │ ─────────────────────► │ api/upload.php           │ ◄────────── │ PWA      │
 │  + flux local :81     │ ◄─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─│ api/status.php  (JSON)   │   push      │          │
 │ Shelly Plug M (×3)    │ ─── état + heartbeat ─►│ api/machine.php ─────────┼───────────► │ notif    │
 └───────────────────────┘                        │ MySQL                    │             └──────────┘
        ▲  flux MJPEG direct (seulement sur le Wi-Fi de l'atelier)  ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘
```

---

## 1. Arborescence

```
brodeuses/
├── README.md                     ← ce guide
├── TESTS.md                      ← checklist de tests
├── firmware/
│   ├── timer_camera_brodeuse/
│   │   └── timer_camera_brodeuse.ino   ← code source du firmware des caméras (Arduino)
│   └── binaires/
│       ├── camera-brodeuse-1.1.0-complet.bin      ← à flasher par USB (1re installation)
│       └── camera-brodeuse-1.1.0-mise-a-jour.bin  ← pour les mises à jour par Wi-Fi
├── shelly/
│   └── brodeuse_shelly.js        ← script des prises Shelly
└── serveur/                      ← TOUT ce dossier part sur One.com
    ├── .htaccess                 ← HTTPS forcé, fichiers sensibles protégés
    ├── config.exemple.php        ← à copier en config.php et à remplir
    ├── setup.php                 ← page d'installation / diagnostic / clés VAPID
    ├── index.html                ← le dashboard
    ├── app.js                    ← logique du dashboard
    ├── style.css                 ← design (mode sombre)
    ├── sw.js                     ← service worker (appli installable + notifications)
    ├── manifest.json             ← description de l'appli pour l'écran d'accueil
    ├── icons/                    ← icônes de l'appli
    ├── api/
    │   ├── upload.php            ← reçoit les photos des caméras
    │   ├── machine.php           ← reçoit l'état des prises, envoie la notif d'arrêt
    │   ├── status.php            ← état des 3 machines (JSON) pour le dashboard
    │   ├── image.php             ← sert la dernière photo (connexion requise)
    │   ├── login.php             ← connexion / déconnexion
    │   ├── machines.php          ← renommer une machine
    │   ├── subscribe.php         ← abonnement aux notifications
    │   ├── cron.php              ← vérification « hors ligne » (tâche planifiée, facultatif)
    │   └── firmware.php          ← mise à jour des caméras par Wi-Fi
    ├── firmware/                 ← y déposer camera.bin + version.txt pour mettre à jour les caméras
    ├── lib/                      ← code commun (base, connexion, push, surveillance)
    ├── sql/schema.sql            ← création des tables
    ├── data/                     ← latest_1.jpg, latest_2.jpg, latest_3.jpg + log.txt
    ├── vendor/                   ← librairie minishlink/web-push (déjà installée)
    └── composer.json
```

Seule la **dernière photo** de chaque caméra est gardée (`data/latest_<id>.jpg`, écrasée à chaque envoi) :
l'espace disque reste stable (~50 Ko par caméra).

---

## 2. Mise en place pas à pas

Comptez environ 2 heures la première fois. Suivez les étapes dans l'ordre.

### Étape 0 — Créer le sous-domaine (One.com)

1. Connectez-vous au panneau de contrôle One.com.
2. **Domaines** (ou « DNS / Sous-domaines ») > **Créer un sous-domaine** : `brodeuses`.
3. One.com crée un dossier pour ce sous-domaine (souvent `brodeuses.ineart.be/` à la racine de votre
   espace FTP). **Notez le nom exact de ce dossier**, c'est là qu'ira le contenu de `serveur/`.
4. Vérifiez que le **SSL (HTTPS)** est actif pour le sous-domaine (One.com l'active en général
   automatiquement après quelques minutes ou heures). C'est **obligatoire** : sans HTTPS, pas d'appli
   installable ni de notifications.
5. **Paramètres avancés > Version PHP** : choisissez **PHP 8.2 ou 8.3** (minimum 8.1).

### Étape 1 — Créer la base de données

1. Panneau One.com > **Bases de données MySQL** > **Créer une base**.
2. Notez les 4 informations affichées : **serveur (host)**, **nom de la base**, **utilisateur**,
   **mot de passe**. Sur One.com, le nom et l'utilisateur sont souvent identiques
   (ex. `ineart_bebrodeuses`), et le serveur ressemble à `ineart.be.mysql`.
3. Cliquez sur **phpMyAdmin**, sélectionnez la base à gauche, onglet **Importer**, choisissez le
   fichier `serveur/sql/schema.sql`, bouton **Exécuter**. Vous devez voir 6 tables
   (`machines`, `events`, `push_subscriptions`, `auth_tokens`, `login_attempts`, `settings`).
   *(Variante : la page `setup.php` de l'étape 4 a un bouton « Créer les tables ».)*

### Étape 2 — Préparer `config.php` (sur votre ordinateur)

1. Dans `serveur/`, copiez `config.exemple.php` et renommez la copie **`config.php`**.
2. Ouvrez-le avec un éditeur de texte (Bloc-notes, ou mieux Notepad++ / VS Code) et remplissez :
   - `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASS` : les infos de l'étape 1 ;
   - `DEVICE_TOKEN` : un secret de **lettres et chiffres uniquement** (au moins 8 caractères, 16 ou plus conseillé).
     Il sera recopié dans les 3 caméras et les 3 prises. La page `setup.php` en propose un aléatoire ;
   - `DASHBOARD_CODE` : le code que vous taperez sur le téléphone (au moins 6 caractères) ;
   - `CRON_KEY` : un autre secret (lettres et chiffres) ;
   - `VAPID_SUBJECT` : `mailto:` suivi de votre vraie adresse e-mail ;
   - laissez `VAPID_PUBLIC_KEY` et `VAPID_PRIVATE_KEY` vides pour l'instant (étape 4).
3. Les autres réglages (délais hors ligne, rythme des photos) peuvent rester tels quels.

### Étape 3 — Envoyer les fichiers sur One.com (FTP)

1. Installez **FileZilla Client** (gratuit, filezilla-project.org).
2. Dans le panneau One.com, cherchez **FTP / SFTP** : vous y trouvez l'hôte, l'utilisateur et le mot de
   passe (à définir si besoin). Dans FileZilla : **Fichier > Gestionnaire de sites > Nouveau site**,
   protocole **SFTP** (port 22) si proposé, sinon FTP, et entrez ces infos. **Connexion**.
3. À droite (serveur), ouvrez le dossier du sous-domaine noté à l'étape 0.
4. À gauche (votre PC), ouvrez le dossier `serveur/`, sélectionnez **tout son contenu**
   (y compris `.htaccess` : dans FileZilla, menu **Serveur > Forcer l'affichage des fichiers cachés**)
   et glissez-le à droite. Le dossier `vendor/` contient ~1 300 fichiers : comptez quelques minutes.
5. Résultat attendu côté serveur : `index.html`, `setup.php`, `config.php`, `api/`, `lib/`, `vendor/`…
   directement dans le dossier du sous-domaine (et **pas** dans un sous-dossier `serveur/`).
6. Droits du dossier `data/` : clic droit > **Droits d'accès au fichier** > `755`
   (si `setup.php` dit ensuite qu'il n'est pas accessible en écriture, essayez `775`).

> **À propos de Composer / `vendor/`** : la librairie `minishlink/web-push` est **déjà installée** dans
> `serveur/vendor/` (préparée pour PHP 8.1+). Vous n'avez rien à installer. Si un jour vous voulez la
> mettre à jour : installez PHP + Composer sur votre PC, ouvrez un terminal dans `serveur/`, tapez
> `composer update --no-dev`, puis ré-uploadez le dossier `vendor/` complet. Un mutualisé One.com n'a
> pas d'accès SSH pour lancer Composer sur le serveur : c'est pour ça qu'on l'envoie tout prêt.

### Étape 4 — Page d'installation et clés VAPID

1. Ouvrez **`https://brodeuses.ineart.be/setup.php`** dans un navigateur.
2. Chaque ligne doit être verte (✔). Les lignes orange (!) sont facultatives. Corrigez les rouges (✘)
   en suivant l'indication sous chacune.
3. Section **Clés VAPID** : la page affiche deux lignes `define('VAPID_PUBLIC_KEY', …)` et
   `define('VAPID_PRIVATE_KEY', …)`. Copiez-les dans votre `config.php` (à la place des lignes vides),
   ré-uploadez `config.php`, rechargez `setup.php` : « Clés déjà configurées ».
   **Ne changez plus ces clés ensuite** (sinon chaque téléphone devra réactiver les notifications).
4. La section 4 de la page vous donne les adresses exactes à mettre dans les caméras et les prises.
5. Quand tout est vert : dans `config.php`, mettez `define('SETUP_ENABLED', false);` et ré-uploadez.

### Étape 5 — Installer le dashboard sur le téléphone

1. Ouvrez `https://brodeuses.ineart.be/` et entrez votre code d'accès (le téléphone reste connecté 1 an).
2. **Android (Chrome)** : menu ⋮ > **Installer l'application** (ou « Ajouter à l'écran d'accueil »).
3. **iPhone (Safari, iOS 16.4 minimum)** : bouton **Partager** ⬆ > **Sur l'écran d'accueil**.
   Sur iPhone, les notifications ne fonctionnent **que depuis l'icône** de l'écran d'accueil.
4. Ouvrez l'appli depuis l'icône, appuyez sur **Activer les notifications**, acceptez.
5. ⚙ Réglages > **Envoyer une notification de test** : elle doit arriver.
6. ⚙ Réglages > **Noms des machines** : mettez « PR620 », « PR1050X », etc.

Les cartes indiquent « Hors ligne » tant que les prises n'ont pas été installées : c'est normal.

### Étape 6 — Installer les caméras (Timer Camera X)

Le **même fichier** sert pour les 3 caméras. Le Wi-Fi, le token et le numéro de caméra se règlent
ensuite **depuis le téléphone**. Le câble USB n'est nécessaire qu'**une seule fois par caméra** :
une caméra neuve contient le logiciel d'usine de M5Stack et n'accepte un nouveau logiciel que par USB.
Ensuite, les mises à jour passent par le Wi-Fi.

**6.1 — Copier le firmware dans la caméra (une fois, ~2 min par caméra)**

Fichier à utiliser : `firmware/binaires/camera-brodeuse-1.1.0-complet.bin`
(sur GitHub : ouvrez le fichier puis bouton **Download raw file**).

Il vous faut **Chrome ou Edge** et un **câble USB-C qui transmet les données** (certains câbles ne
font que charger).

- **Avec un téléphone Android** (à essayer, ça ne marche pas sur tous les modèles) : branchez la
  caméra au téléphone avec un câble USB-C ↔ USB-C (ou un adaptateur OTG), ouvrez Chrome.
  Si aucun port n'apparaît à l'étape « Connect », votre téléphone ne le permet pas : passez par un ordinateur.
- **Avec un iPhone** : impossible (Safari ne sait pas parler aux appareils USB). Utilisez un ordinateur.
- **Avec un ordinateur** (Windows, Mac, Linux, même emprunté pour 10 minutes) : branchez la caméra.
  Si aucun port n'apparaît, installez le pilote « CH9102 » (page Téléchargements de M5Stack :
  https://docs.m5stack.com/en/download) ; les exemplaires plus anciens utilisent une puce FTDI
  (pilote « FTDI VCP »).

Puis :
1. Ouvrez **https://espressif.github.io/esptool-js/**
2. **Baudrate** : 921600 (si erreur, réessayez avec 115200). Bouton **Connect**, choisissez le port
   de la caméra (souvent « USB Serial », « CH9102 » ou « CP210x »), **Connexion**.
3. Dans la zone *Program* : **Flash Address** `0x0`, choisissez le fichier
   `camera-brodeuse-1.1.0-complet.bin`.
4. Facultatif mais conseillé la première fois : **Erase Flash** (efface le logiciel d'usine).
5. Bouton **Program**. Attendez 100 % puis « Leaving… / Hard resetting ».
6. Débranchez la caméra, rebranchez-la sur un chargeur USB (5 V, 1 A minimum).

**6.2 — Configurer la caméra depuis le téléphone**

1. Au démarrage, la caméra crée un Wi-Fi nommé **`Brodeuse-cam-XXXX`** (le voyant clignote lentement).
2. Sur le téléphone : Réglages > Wi-Fi > `Brodeuse-cam-XXXX`, mot de passe **`brodeuses`**.
3. La page de configuration s'ouvre toute seule (sinon, ouvrez **http://192.168.4.1** dans le navigateur).
   Si le téléphone dit « pas d'accès Internet », choisissez **Rester connecté**.
4. Remplissez :
   - **Wi-Fi de l'atelier** (choisissez-le dans la liste ; **2,4 GHz** uniquement) et son mot de passe ;
   - **Numéro de la caméra** : 1, 2 ou 3, le même que la brodeuse et que la prise Shelly ;
   - **Token** : le `DEVICE_TOKEN` de `config.php` (copiez-collez) ;
   - **Adresse du serveur** : déjà remplie (`https://brodeuses.ineart.be/api/upload.php`).
5. **Enregistrer et redémarrer**. Reconnectez le téléphone à votre Wi-Fi habituel, ouvrez le
   dashboard : la photo de la machine apparaît dans la minute.
6. Montez la caméra sur le bras flexible, à ~30 cm au-dessus du cadre, alimentée en continu.

Si la caméra ne trouve pas le Wi-Fi (mot de passe faux, box éteinte), elle recrée `Brodeuse-cam-XXXX`
pendant 3 minutes pour que vous puissiez corriger, puis réessaie. Pour changer la configuration plus
tard (nouveau Wi-Fi, nouveau token) : depuis le Wi-Fi de l'atelier, ouvrez `http://IP_DE_LA_CAMERA/config`
(l'IP est indiquée par le lien « Ouvrir le direct » du dashboard), entrez le token actuel : la caméra
repasse en mode configuration.

**6.3 — Mises à jour par Wi-Fi (plus jamais de câble)**

Quand une nouvelle version du firmware est disponible (fichier `camera-brodeuse-X.Y.Z-mise-a-jour.bin`) :
1. Renommez-le `camera.bin` et déposez-le par FTP dans le dossier `firmware/` du serveur.
2. Dans ce même dossier, créez `version.txt` contenant uniquement le numéro, par ex. `1.2.0`.
Chaque caméra le voit lors de son prochain envoi de photo, se met à jour et redémarre (~1 min).
Une version qui échoue deux fois n'est plus retentée.

**Résolution** : le firmware utilise **SVGA 800×600, qualité 12**. À 30 cm, on voit nettement le
motif et un fil cassé ou une zone non brodée, pour ~35-60 Ko par photo. Plus haut (XGA 1024×768)
alourdit l'envoi toutes les 2,5 s ; demandez-moi une version modifiée si besoin.

**Mode économie (activé par défaut)** : quand personne ne regarde le dashboard, le serveur demande aux
caméras une photo toutes les **30 s** au lieu de 2,5 s. Dès que vous ouvrez l'appli, elles repassent à
2,5 s en moins de 30 s. Sans cela, 3 caméras × 50 Ko × toutes les 2,5 s ≈ **5 Go par jour** de trafic
vers One.com. Pour garder 2,5 s en permanence : mettez `CAMERA_INTERVAL_IDLE_MS` à `2500` dans `config.php`.

**Conseil** : dans votre box, faites une « réservation DHCP » pour chaque caméra (IP fixe). Ce n'est
pas obligatoire : la caméra communique elle-même son IP au serveur pour le mode direct.

**Pour les bricoleurs : compiler soi-même** (Arduino IDE 2) — ajoutez l'URL de cartes
`https://espressif.github.io/arduino-esp32/package_esp32_index.json`, installez « esp32 » d'Espressif,
ouvrez `firmware/timer_camera_brodeuse/timer_camera_brodeuse.ino`, carte **M5Stack-Timer-CAM**,
**Partition Scheme : Minimal SPIFFS (1.9MB APP with OTA)**, PSRAM **Enabled**, puis Téléverser.
**Croquis > Exporter les binaires compilés** produit le fichier de mise à jour. Moniteur série à 115200
pour voir ce que fait la caméra.

### Étape 7 — Prises Shelly et script

**Installer la prise**

1. Ajoutez chaque Shelly Plug M Gen3 dans l'appli **Shelly Smart Control** (Wi-Fi de l'atelier).
2. Mettez à jour le firmware de la prise si l'appli le propose.
3. Réglages de la prise :
   - **État après coupure de courant** (*Power on default*) : **Allumé** (ou « Restaurer ») ;
   - pas de minuterie d'extinction automatique ;
   - éventuellement **verrouillage du bouton** (*child lock*) pour éviter de couper la machine par erreur.
4. Branchez la brodeuse sur la prise.

**Mesurer les bonnes valeurs de puissance**

Dans l'appli Shelly, la page de la prise affiche la puissance en watts (W) en direct. Notez :

| Situation                                   | Exemple  | Votre mesure |
|---------------------------------------------|----------|--------------|
| Machine éteinte                             | 0 W      |              |
| Allumée, à l'arrêt / en veille (écran allumé)| 10-20 W |              |
| En broderie (regardez plusieurs minutes)    | 60-200 W |              |
| Coupe-fil / changement de couleur           | variable |              |

- **`SEUIL_ARRET_W`** : un peu au-dessus de la veille (veille 15 W → seuil 25 W).
- **`SEUIL_MARCHE_W`** : nettement en dessous du minimum observé en broderie, et au-dessus du seuil
  d'arrêt (ex. 40 W).
- **`DELAI_ARRET_S`** : plus long que les pauses normales pendant une broderie (coupe-fil, changement
  d'aiguille automatique). 45 s par défaut ; augmentez si vous recevez des fausses alertes.

Astuce : le script, avec `DEBUG: true`, écrit la puissance toutes les 10 s dans sa **console** (voir
ci-dessous) : c'est le moyen le plus précis pour observer une broderie complète.

**Installer le script** (pour chaque prise)

1. Trouvez l'IP de la prise (appli Shelly > prise > Paramètres > Infos appareil), ouvrez
   `http://IP_DE_LA_PRISE` dans un navigateur connecté au Wi-Fi de l'atelier.
   *(L'appli Shelly propose aussi un menu « Scripts » sur les modèles Gen3.)*
2. Menu **Scripts** > **Create script**, nom : `brodeuse`.
3. Collez tout le contenu de `shelly/brodeuse_shelly.js`, puis modifiez le bloc **RÉGLAGES** :
   `MACHINE_ID` (1, 2 ou 3 — même numéro que la caméra de cette machine), `SERVER_URL`
   (`https://brodeuses.ineart.be/api/machine.php`), `TOKEN` (le `DEVICE_TOKEN`), puis les seuils.
4. **Save**, puis **Start**. En bas, la console affiche `Script brodeuse 1 démarré`,
   puis `Envoyé au serveur : heartbeat …`.
5. Activez **Run on startup** (interrupteur à côté du script) : il redémarrera tout seul après une
   coupure de courant.
6. Quand les seuils sont validés, vous pouvez passer `DEBUG: false` (moins de messages).

Si la console affiche `ÉCHEC envoi … HTTP 403` : le token ne correspond pas à `config.php`.
Si elle affiche une erreur de certificat/TLS : vérifiez que le HTTPS du sous-domaine fonctionne dans
un navigateur.

### Étape 8 — Alerte « hors ligne » (choisir une solution)

Le serveur ne tourne pas en continu. La vérification « un appareil ne répond plus » est lancée :

- **automatiquement** à chaque photo reçue d'une caméra et à chaque message d'une prise (au plus une
  fois par minute) : tant qu'au moins un appareil de l'atelier fonctionne, les pannes des autres sont
  détectées en 3 min (caméra) ou 12 min (prise) ;
- à chaque ouverture du dashboard ;
- **en option, par une tâche planifiée**, pour être prévenu même si **tout** l'atelier tombe
  (coupure de courant ou de box) :
  - si votre offre One.com propose des **tâches planifiées / cron** dans le panneau, programmez toutes
    les 5 min l'appel de `https://brodeuses.ineart.be/api/cron.php?key=VOTRE_CRON_KEY` ;
  - sinon, utilisez un service gratuit comme **cron-job.org** : créez un compte, « Create cronjob »,
    collez cette même URL, toutes les 5 minutes.

Les délais se règlent dans `config.php` (`SHELLY_OFFLINE_MIN`, `CAMERA_OFFLINE_MIN`). Une seule alerte
est envoyée par panne, puis une notification « de nouveau en ligne » au retour
(`NOTIFY_BACK_ONLINE`).

### Étape 9 — Test de bout en bout

1. Lancez une broderie sur la machine 1. Après ~5 s, la carte passe au vert « En broderie ».
2. Arrêtez la machine (ou attendez la fin). Après `DELAI_ARRET_S` (45 s), la carte passe au rouge
   « Arrêtée » et le téléphone reçoit « PR620 arrêtée ».
3. Appuyez sur la notification : le dashboard s'ouvre et met la carte de cette machine en avant.
4. Déroulez ensuite toute la checklist de [`TESTS.md`](TESTS.md).

---

## 3. Le mode direct (vidéo en temps réel)

Chaque caméra diffuse une vraie vidéo sur le réseau local : `http://IP_CAMERA:81/stream`
(et une petite page sur `http://IP_CAMERA/`).

- Le serveur compare l'adresse internet du téléphone et celle de la caméra : si elles sont identiques,
  vous êtes sur le Wi-Fi de l'atelier et le dashboard tente le direct automatiquement
  (désactivable dans ⚙ Réglages). Le bouton **Voir en direct / Revenir aux photos** bascule à la main.
- **Limite des navigateurs** : le dashboard est en HTTPS et la caméra en HTTP local. Selon le
  téléphone, le navigateur peut bloquer la vidéo dans la page (contenu « mixte ») ou demander
  l'autorisation « d'accéder aux appareils du réseau local » (acceptez-la). Si le direct ne s'affiche
  pas dans la carte (fréquent sur iPhone), le lien **Ouvrir le direct** ouvre la page de la caméra
  directement dans le navigateur : ça fonctionne toujours sur le Wi-Fi de l'atelier.
- La caméra ne sert qu'**un spectateur à la fois**. Le dashboard ferme le flux dès que l'appli passe en
  arrière-plan. L'envoi des photos au serveur continue pendant le direct.
- Si votre box isole les appareils Wi-Fi entre eux (« isolation client », fréquent sur les Wi-Fi
  invités), le direct ne marchera pas : utilisez le Wi-Fi principal.

---

## 4. Sécurité

- Les appareils s'identifient avec `DEVICE_TOKEN` (en-tête pour les caméras, paramètre d'URL pour les
  Shelly). Tout passe en HTTPS, le token est donc chiffré en transit.
- Le dashboard demande un code ; 8 erreurs en 15 min bloquent l'adresse pendant 15 min. La session est
  un cookie sécurisé valable 1 an (déconnexion possible dans ⚙ Réglages).
- Les photos ne sont pas accessibles directement : `data/`, `lib/`, `sql/`, `vendor/` et `config.php`
  sont protégés par `.htaccess`, et `api/image.php` vérifie la connexion.
- Les caméras ne vérifient pas le certificat du serveur (`setInsecure()`) pour éviter d'avoir à mettre à
  jour un certificat dans le firmware : choix de simplicité acceptable pour cet usage.
- Le flux direct local n'a pas de mot de passe : il n'est visible que depuis le Wi-Fi de l'atelier.

---

## 5. Dépannage

| Symptôme | Piste |
|---|---|
| `setup.php` affiche une page blanche / erreur 500 | `config.php` mal recopié (apostrophe manquante) ; version PHP < 8.1 |
| La caméra recrée `Brodeuse-cam-XXXX` en boucle | Mauvais mot de passe Wi-Fi, Wi-Fi 5 GHz uniquement, caméra trop loin de la box : reconnectez-vous-y et corrigez |
| Caméra : `Envoi raté : HTTP 403` | `DEVICE_TOKEN` différent de `config.php` |
| Caméra : `Envoi raté : HTTP -1` / `-11` | Connexion au serveur impossible : URL, HTTPS du sous-domaine, Wi-Fi faible (voir `X-RSSI`) |
| Caméra : `Erreur d'initialisation caméra` | Mauvaise carte sélectionnée, PSRAM désactivée (si compilé soi-même) |
| Pas de Wi-Fi `Brodeuse-cam-XXXX` après le flash | Débranchez/rebranchez la caméra ; refaites le flash avec « Erase Flash » |
| esptool-js : aucun port proposé | Câble « charge seule », pilote CH9102 manquant, ou téléphone non compatible |
| Resets aléatoires de la caméra | Câble USB / alimentation trop faible : utilisez un bloc 5 V 1 A minimum |
| Notification non reçue | ⚙ > notification de test ; iPhone : appli ouverte depuis l'icône ; Android : économie de batterie désactivée pour Chrome |
| Fausses alertes d'arrêt | Augmentez `DELAI_ARRET_S` ou baissez `SEUIL_ARRET_W` |
| Pas d'alerte d'arrêt | Seuils trop hauts : regardez la console du script Shelly |
| Le journal | `data/log.txt` (téléchargeable par FTP) note les envois push et les erreurs |

Ajouter la 4e prise plus tard : `NB_MACHINES` à `4` dans `config.php`, une 4e caméra configurée
avec le numéro 4, un script Shelly avec `MACHINE_ID: 4`. La carte apparaît toute seule.
