// =====================================================================
//  Script Shelly Plug M Gen3 — détection d'arrêt d'une brodeuse
// =====================================================================
//  - mesure la puissance (apower) toutes les 2 secondes ;
//  - « en marche » quand la puissance dépasse SEUIL_MARCHE_W pendant DELAI_MARCHE_S ;
//  - « arrêtée » quand elle reste sous SEUIL_ARRET_W pendant DELAI_ARRET_S ;
//  - à chaque changement : appel HTTP vers /api/machine.php (réessayé si échec) ;
//  - battement de cœur toutes les 5 minutes.
//  À installer : appli Shelly ou page web de la prise > Scripts > Créer un script.
//  Puis activer « Run on startup » (démarrage automatique).
// =====================================================================

// ======================= RÉGLAGES À MODIFIER =========================
let CONFIG = {
  MACHINE_ID: 1,                 // 1, 2 ou 3 : la brodeuse branchée sur cette prise
  SERVER_URL: "https://brodeuses.ineart.be/api/machine.php",
  TOKEN: "COLLEZ_ICI_LE_DEVICE_TOKEN",

  SEUIL_MARCHE_W: 40,            // au-dessus : la machine brode
  SEUIL_ARRET_W: 25,             // en dessous : la machine est à l'arrêt / en veille
  DELAI_ARRET_S: 45,             // durée sous le seuil avant de déclarer l'arrêt (anti-rebond)
  DELAI_MARCHE_S: 5,             // durée au-dessus du seuil avant de déclarer la marche

  HEARTBEAT_S: 300,              // battement de cœur (5 min)
  MESURE_S: 2,                   // fréquence de lecture de la puissance
  RETRY_S: 30,                   // nouvel essai si l'envoi d'un changement a échoué
  DEBUG: true                    // affiche la puissance dans la console (pour régler les seuils)
};
// =====================================================================

let etat = "unknown";        // "unknown" | "running" | "stopped"
let depuisHaut = 0;          // instant (s) où la puissance est passée au-dessus du seuil
let depuisBas = 0;           // instant (s) où la puissance est passée sous le seuil
let puissance = 0;
let envoiEnAttente = false;  // un changement d'état n'a pas encore été reçu par le serveur
let requeteEnCours = false;
let requeteDepuis = 0;
let dernierHeartbeat = 0;
let dernierEssai = 0;
let dernierLog = 0;

function maintenant() {
  return Shelly.getUptimeMs() / 1000;
}

function arrondi(x) {
  return Math.round(x * 10) / 10;
}

function envoyer(evenement) {
  let t = maintenant();
  // Une seule requête à la fois (sécurité : on libère au bout de 20 s si pas de réponse)
  if (requeteEnCours && t - requeteDepuis < 20) {
    if (evenement === "change") envoiEnAttente = true;
    return;
  }
  requeteEnCours = true;
  requeteDepuis = t;
  dernierEssai = t;

  let url = CONFIG.SERVER_URL +
    "?id=" + JSON.stringify(CONFIG.MACHINE_ID) +
    "&state=" + etat +
    "&power=" + JSON.stringify(arrondi(puissance)) +
    "&event=" + evenement +
    "&token=" + CONFIG.TOKEN;

  Shelly.call("HTTP.GET", { url: url, timeout: 15 }, function (res, errCode, errMsg, ev) {
    requeteEnCours = false;
    let ok = errCode === 0 && res && res.code === 200;
    if (ok) {
      if (ev === "change") envoiEnAttente = false;
      if (CONFIG.DEBUG) print("Envoyé au serveur : " + ev + " / " + etat + " / " + arrondi(puissance) + " W");
    } else {
      if (ev === "change") envoiEnAttente = true;
      print("ÉCHEC envoi (" + ev + ") : " + (errCode !== 0 ? errMsg : ("HTTP " + (res ? res.code : "?"))));
    }
  }, evenement);
}

function changerEtat(nouvel) {
  if (nouvel === etat) return;
  print("Changement d'état : " + etat + " -> " + nouvel + " (" + arrondi(puissance) + " W)");
  etat = nouvel;
  envoiEnAttente = true;
  envoyer("change");
}

function mesurer() {
  let st = Shelly.getComponentStatus("switch", 0);
  if (!st) return;
  // Prise coupée (relais ouvert) : la machine n'a plus de courant => 0 W
  puissance = (st.output && typeof st.apower === "number") ? st.apower : 0;
  let t = maintenant();

  if (puissance >= CONFIG.SEUIL_MARCHE_W) {
    depuisBas = 0;
    if (depuisHaut === 0) depuisHaut = t;
    if (etat !== "running" && t - depuisHaut >= CONFIG.DELAI_MARCHE_S) changerEtat("running");
  } else if (puissance < CONFIG.SEUIL_ARRET_W) {
    depuisHaut = 0;
    if (depuisBas === 0) depuisBas = t;
    if (etat !== "stopped" && t - depuisBas >= CONFIG.DELAI_ARRET_S) changerEtat("stopped");
  } else {
    // Zone intermédiaire (entre les deux seuils) : on ne change rien
    depuisHaut = 0;
    depuisBas = 0;
  }

  // Changement pas encore reçu par le serveur : on réessaie
  if (envoiEnAttente && !requeteEnCours && t - dernierEssai >= CONFIG.RETRY_S) {
    envoyer("change");
  }

  // Battement de cœur
  if (t - dernierHeartbeat >= CONFIG.HEARTBEAT_S) {
    dernierHeartbeat = t;
    envoyer("heartbeat");
  }

  if (CONFIG.DEBUG && t - dernierLog >= 10) {
    dernierLog = t;
    print("Puissance : " + arrondi(puissance) + " W — état : " + etat);
  }
}

print("Script brodeuse " + JSON.stringify(CONFIG.MACHINE_ID) + " démarré");
// Premier battement de cœur rapide (signale la prise comme « en ligne »)
dernierHeartbeat = maintenant() - CONFIG.HEARTBEAT_S + 3;
Timer.set(CONFIG.MESURE_S * 1000, true, mesurer);
