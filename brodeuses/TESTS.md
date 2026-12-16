# Checklist de tests

Cochez chaque ligne. Gardez le téléphone à côté de vous et le dashboard ouvert sur un autre appareil
si possible.

## A. Installation

- [ ] `setup.php` : toutes les lignes obligatoires en vert
- [ ] Le dashboard s'ouvre en HTTPS, le code faux est refusé, le bon code ouvre les 3 cartes
- [ ] L'appli s'installe sur l'écran d'accueil (Android et/ou iPhone) et s'ouvre en plein écran
- [ ] ⚙ > « Envoyer une notification de test » : notification reçue
- [ ] Renommer une machine : le nouveau nom apparaît sur la carte et dans les notifications suivantes
- [ ] `setup.php` désactivé (`SETUP_ENABLED = false`) : la page répond « Page désactivée »

## B. Machine qui s'arrête

- [ ] Lancer une broderie : badge **vert « En broderie »** en moins de 10 s, puissance affichée
- [ ] « En broderie depuis … » compte correctement
- [ ] Coupe-fil / changement de couleur pendant la broderie : **pas** de fausse alerte
- [ ] Arrêter la machine (bouton stop) : après `DELAI_ARRET_S`, badge **rouge « Arrêtée »**
- [ ] Notification « *Nom* arrêtée » reçue, avec l'heure et la durée de broderie
- [ ] Fin normale d'une broderie : notification reçue aussi (comportement voulu)
- [ ] Simuler une casse de fil (la machine s'arrête d'elle-même) : notification reçue
- [ ] Appui sur la notification : le dashboard s'ouvre et la carte concernée est mise en avant (cadre jaune)
- [ ] Machine éteinte à l'interrupteur pendant une broderie : notification d'arrêt

## C. Caméras

- [ ] Les 3 photos se mettent à jour toutes les 2-3 s quand le dashboard est ouvert
- [ ] Heure de la photo affichée ; elle passe en orange si la photo date de plus d'une minute
- [ ] Appui sur une image : affichage en grand ; nouvel appui : zoom ; ✕ ou bouton retour : fermeture
- [ ] Sur le Wi-Fi de l'atelier : « ● DIRECT » s'affiche (ou le lien « Ouvrir le direct » fonctionne)
- [ ] Bouton « Revenir aux photos » / « Voir en direct » bascule bien
- [ ] En 4G (Wi-Fi coupé sur le téléphone) : photos normales, pas de tentative de direct

## D. Caméra débranchée

- [ ] Débrancher la caméra 2 : après ~3 min, bandeau « Caméra hors ligne » sur la carte, image grisée
- [ ] Notification « *Nom* : caméra hors ligne » reçue **une seule fois**
- [ ] Rebrancher : la photo revient en ~15 s, notification « caméra de nouveau en ligne »

## E. Prise débranchée

- [ ] Débrancher la prise Shelly 3 : après ~12 min, badge **gris « Hors ligne »**
- [ ] Notification « *Nom* : prise hors ligne » reçue
- [ ] Rebrancher : la prise redémarre, le script repart seul (Run on startup), badge correct en < 1 min

## F. Wi-Fi coupé

- [ ] Éteindre la box de l'atelier 15 min :
  - avec tâche planifiée (cron) : notifications « hors ligne » pour caméras et prises
  - sans tâche planifiée : le dashboard ouvert affiche les appareils « hors ligne » (l'alerte part à
    l'ouverture du dashboard)
- [ ] Rallumer la box : les caméras se reconnectent seules (ou redémarrent après 2 min), les prises
      aussi ; tout redevient normal sans intervention
- [ ] Moniteur série de la caméra : `Wi-Fi perdu, tentative de reconnexion…` puis reprise des envois

## G. Notification téléphone verrouillé

- [ ] Fermer complètement l'appli, verrouiller le téléphone, arrêter une machine :
      la notification s'affiche sur l'écran verrouillé, avec vibration
- [ ] Même test après une nuit (le téléphone en veille profonde la reçoit toujours)
- [ ] Android : si rien n'arrive, Réglages > Applis > Chrome > Batterie > « Sans restriction »
- [ ] iPhone : Réglages > Notifications > Brodeuses > autoriser, y compris sur l'écran verrouillé

## H. Robustesse

- [ ] Coupure de courant de l'atelier : tout redémarre seul (caméras, prises, scripts)
- [ ] Serveur inaccessible quelques minutes : la caméra réessaie, puis redémarre après 10 échecs ;
      la prise renvoie le changement d'état toutes les 30 s jusqu'à réussite
- [ ] Deux téléphones abonnés : les deux reçoivent les notifications
- [ ] Espace disque : `data/` ne contient que `latest_1.jpg`, `latest_2.jpg`, `latest_3.jpg` et les logs
