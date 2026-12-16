/* =========================================================
 *  Dashboard brodeuses – application PWA
 * ========================================================= */
'use strict';

const APP_VERSION = '1.0.0';
const API = 'api/';
const POLL_MS = 3000;          // interrogation du serveur (état + nouvelle photo)
const POLL_ERROR_MS = 10000;   // en cas d'erreur réseau
const LIVE_TIMEOUT_MS = 5000;  // délai pour que le flux local réponde
const LIVE_PORT = 81;          // port du flux MJPEG des caméras

const $ = (sel, root = document) => root.querySelector(sel);

const app = {
  machines: [],
  offsetMs: 0,          // décalage horloge serveur - téléphone
  pollTimer: null,
  loggedIn: false,
  pushAvailable: false,
  focusMachine: null,   // machine à mettre en avant (lien de notification)
  lastOk: 0,
};

/** Une entrée par carte : éléments DOM + état local */
const cards = new Map();

const prefs = loadPrefs();
function loadPrefs() {
  try {
    return Object.assign({ autolive: true, liveOff: {}, bannerClosed: false },
      JSON.parse(localStorage.getItem('brodeuses_prefs') || '{}'));
  } catch (e) {
    return { autolive: true, liveOff: {}, bannerClosed: false };
  }
}
function savePrefs() {
  localStorage.setItem('brodeuses_prefs', JSON.stringify(prefs));
}

/* ---------------- Utilitaires ---------------- */

function nowS() {
  return (Date.now() + app.offsetMs) / 1000;
}

function duration(sec) {
  sec = Math.max(0, Math.floor(sec));
  if (sec < 60) return `${sec} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${String(min % 60).padStart(2, '0')}`;
  const d = Math.floor(h / 24);
  return `${d} j ${h % 24} h`;
}

function clock(ts) {
  const d = new Date(ts * 1000);
  const today = new Date();
  const time = d.toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  if (d.toDateString() === today.toDateString()) return time;
  return d.toLocaleDateString('fr-BE', { day: 'numeric', month: 'short' }) + ' ' + time;
}

let toastTimer = null;
function toast(msg, ms = 4000) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

async function api(path, options = {}) {
  const opts = { credentials: 'same-origin', cache: 'no-store', ...options };
  if (opts.json !== undefined) {
    opts.method = opts.method || 'POST';
    opts.headers = { 'Content-Type': 'application/json' };
    opts.body = JSON.stringify(opts.json);
    delete opts.json;
  }
  const res = await fetch(API + path, opts);
  let data = {};
  try { data = await res.json(); } catch (e) { /* réponse non JSON */ }
  if (res.status === 401) {
    showLogin();
    const err = new Error('non connecté');
    err.auth = true;
    throw err;
  }
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Erreur ${res.status}`);
  }
  return data;
}

/* ---------------- Connexion ---------------- */

function showLogin() {
  app.loggedIn = false;
  stopPolling();
  stopAllLive();
  $('#login').hidden = false;
  $('#cards').hidden = true;
  $('#btn-settings').hidden = true;
  $('#notif-banner').hidden = true;
  setTimeout(() => $('#login-code').focus(), 50);
}

function showDashboard() {
  app.loggedIn = true;
  $('#login').hidden = true;
  $('#cards').hidden = false;
  $('#btn-settings').hidden = false;
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('#login-code').value.trim();
  $('#login-error').textContent = '';
  try {
    await api('login.php', { json: { code } });
    $('#login-code').value = '';
    showDashboard();
    await poll();
    syncPushSubscription();
  } catch (err) {
    $('#login-error').textContent = err.message;
  }
});

/* ---------------- Cartes ---------------- */

function getCard(m) {
  let c = cards.get(m.id);
  if (c) return c;
  const el = $('#card-tpl').content.firstElementChild.cloneNode(true);
  el.dataset.id = m.id;
  el.id = 'machine-' + m.id;
  c = {
    id: m.id,
    el,
    data: m,
    photoTs: null,
    loadingTs: null,
    live: { active: false, trying: false, failed: false, manual: false, timer: null, ip: null },
    r: {
      media: $('.media', el), photo: $('.photo', el), liveImg: $('.live', el),
      liveTag: $('.live-tag', el), camOff: $('.cam-offline', el), close: $('.close-full', el),
      name: $('.name', el), badge: $('.badge', el), since: $('.since', el),
      photoTime: $('.photo-time', el), power: $('.power', el),
      liveRow: $('.live-row', el), liveToggle: $('.live-toggle', el), liveLink: $('.live-link', el),
    },
  };
  c.r.media.addEventListener('click', (ev) => {
    if (ev.target === c.r.close) return;
    if (el.classList.contains('full')) c.r.media.classList.toggle('zoomed');
    else openFull(c);
  });
  c.r.media.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') openFull(c); });
  c.r.close.addEventListener('click', (ev) => { ev.stopPropagation(); history.back(); });
  c.r.liveToggle.addEventListener('click', () => toggleLive(c));
  c.r.photo.addEventListener('error', () => { c.r.photo.removeAttribute('src'); c.photoTs = null; });
  cards.set(m.id, c);
  $('#cards').appendChild(el);
  return c;
}

const STATUS_LABEL = {
  running: 'En broderie',
  stopped: 'Arrêtée',
  offline: 'Hors ligne',
  unknown: 'En attente',
};

function renderCard(m) {
  const c = getCard(m);
  c.data = m;
  const r = c.r;
  r.name.textContent = m.name;
  r.badge.textContent = STATUS_LABEL[m.status] || m.status;
  r.badge.className = 'badge ' + m.status;
  c.el.classList.toggle('status-stopped', m.status === 'stopped');
  r.power.textContent = m.power !== null && m.shelly_online ? `${Math.round(m.power)} W` : '';
  r.camOff.hidden = m.camera_online || m.camera_last_seen === null;
  r.media.classList.toggle('stale', !m.camera_online);

  // Nouvelle photo ? (seulement si on n'est pas en direct)
  if (!c.live.active && m.photo_ts && m.photo_ts !== c.photoTs && m.photo_ts !== c.loadingTs) {
    loadPhoto(c, m.photo_ts);
  }

  updateLive(c, m);
  updateTimes(c);
}

/** Précharge la photo puis l'affiche (pas de clignotement). */
function loadPhoto(c, ts) {
  c.loadingTs = ts;
  const url = `${API}image.php?id=${c.id}&t=${ts}`;
  const img = new Image();
  img.onload = () => {
    if (c.loadingTs !== ts) return;
    c.r.photo.src = url;
    c.photoTs = ts;
    c.loadingTs = null;
  };
  img.onerror = () => { if (c.loadingTs === ts) c.loadingTs = null; };
  img.src = url;
}

/** Textes qui dépendent de l'heure (rafraîchis chaque seconde). */
function updateTimes(c) {
  const m = c.data;
  const now = nowS();
  let since = '';
  if (m.status === 'offline') {
    since = m.shelly_last_seen
      ? `Prise silencieuse depuis ${duration(now - m.shelly_last_seen)}`
      : 'Prise jamais connectée';
  } else if (m.status === 'unknown') {
    since = 'En attente du premier signal de la prise';
  } else if (m.state_since) {
    const label = m.status === 'running' ? 'En broderie depuis' : 'Arrêtée depuis';
    since = `${label} ${duration(now - m.state_since)}`;
  }
  c.r.since.textContent = since;

  if (c.live.active) {
    c.r.photoTime.textContent = 'Vidéo en direct (Wi-Fi atelier)';
    c.r.photoTime.classList.remove('late');
  } else if (m.photo_ts) {
    const age = now - m.photo_ts;
    c.r.photoTime.textContent = `Photo : ${clock(m.photo_ts)}` + (age > 8 ? ` (il y a ${duration(age)})` : '');
    c.r.photoTime.classList.toggle('late', age > 60);
  } else {
    c.r.photoTime.textContent = 'Aucune photo reçue';
  }
}

setInterval(() => { cards.forEach(updateTimes); }, 1000);

/* ---------------- Image en grand ---------------- */

function openFull(c) {
  closeFull(true);
  c.el.classList.add('full');
  c.r.close.hidden = false;
  document.body.classList.add('has-full');
  history.pushState({ full: c.id }, '');
}

function closeFull(silent) {
  cards.forEach((c) => {
    c.el.classList.remove('full');
    c.r.media.classList.remove('zoomed');
    c.r.close.hidden = true;
  });
  document.body.classList.remove('has-full');
}

window.addEventListener('popstate', () => closeFull());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('has-full')) history.back(); });

/* ---------------- Vidéo en direct (réseau local) ----------------
 * Le flux MJPEG de la caméra (http://IP:81/stream) n'est joignable que depuis
 * le Wi-Fi de l'atelier. Le serveur indique "same_network" quand le téléphone a
 * la même IP publique que la caméra : on tente alors le direct automatiquement.
 */

function liveWanted(c, m) {
  if (!m.camera_local_ip || !m.camera_online || document.hidden) return false;
  if (c.live.manual) return true;
  return prefs.autolive && m.same_network && !prefs.liveOff[m.id];
}

function updateLive(c, m) {
  const r = c.r;
  const ip = m.camera_local_ip;
  r.liveRow.hidden = !ip;
  if (ip) r.liveLink.href = `http://${ip}/`;
  r.liveToggle.textContent = c.live.active || c.live.trying ? 'Revenir aux photos' : 'Voir en direct';

  // L'IP de la caméra a changé : on repart de zéro
  if (c.live.ip && c.live.ip !== ip) { stopLive(c); c.live.failed = false; }

  if (liveWanted(c, m)) {
    if (!c.live.active && !c.live.trying && !c.live.failed) startLive(c, ip);
  } else if (c.live.active || c.live.trying) {
    stopLive(c);
  }
}

function startLive(c, ip) {
  const img = c.r.liveImg;
  c.live.trying = true;
  c.live.ip = ip;
  const done = (ok) => {
    if (!c.live.trying) return;
    clearInterval(c.live.timer);
    clearTimeout(c.live.timeout);
    c.live.trying = false;
    if (ok) {
      c.live.active = true;
      img.hidden = false;
      c.r.photo.hidden = true;
      c.r.liveTag.hidden = false;
    } else {
      stopLive(c);
      c.live.failed = true;
      if (c.live.manual) {
        c.live.manual = false;
        toast('Direct indisponible. Êtes-vous sur le Wi-Fi de l\'atelier ? Essayez « Ouvrir le direct ».', 6000);
      }
    }
    updateTimes(c);
    c.r.liveToggle.textContent = c.live.active ? 'Revenir aux photos' : 'Voir en direct';
  };
  img.onload = () => done(true);
  img.onerror = () => done(false);
  // Certains navigateurs ne déclenchent pas "load" sur un flux MJPEG : on vérifie la taille
  c.live.timer = setInterval(() => { if (img.naturalWidth > 0) done(true); }, 300);
  c.live.timeout = setTimeout(() => done(img.naturalWidth > 0), LIVE_TIMEOUT_MS);
  img.src = `http://${ip}:${LIVE_PORT}/stream?t=${Date.now()}`;
}

function stopLive(c) {
  clearInterval(c.live.timer);
  clearTimeout(c.live.timeout);
  const img = c.r.liveImg;
  img.onload = img.onerror = null;
  img.removeAttribute('src');   // ferme la connexion : la caméra n'accepte qu'un spectateur
  img.hidden = true;
  c.r.photo.hidden = false;
  c.r.liveTag.hidden = true;
  c.live.active = false;
  c.live.trying = false;
  c.photoTs = null;             // recharge la dernière photo
}

function stopAllLive() {
  cards.forEach(stopLive);
}

function toggleLive(c) {
  if (c.live.active || c.live.trying) {
    c.live.manual = false;
    prefs.liveOff[c.id] = true;
    savePrefs();
    stopLive(c);
  } else {
    c.live.manual = true;
    c.live.failed = false;
    delete prefs.liveOff[c.id];
    savePrefs();
  }
  renderCard(c.data);
}

/* ---------------- Interrogation du serveur ---------------- */

async function poll() {
  clearTimeout(app.pollTimer);
  if (document.hidden || !app.loggedIn) return;
  let next = POLL_MS;
  try {
    const data = await api('status.php');
    app.offsetMs = data.now * 1000 - Date.now();
    app.pushAvailable = !!data.push;
    app.lastOk = Date.now();
    $('#conn').className = 'conn ok';
    const firstRender = cards.size === 0;
    data.machines.forEach((m) => {
      const prev = cards.get(m.id);
      // Retour sur le Wi-Fi de l'atelier : on autorise un nouvel essai du direct
      if (prev && prev.data && !prev.data.same_network && m.same_network) prev.live.failed = false;
      renderCard(m);
    });
    app.machines = data.machines;
    if (firstRender) {
      renderNames();
      updateNotifUI();
    }
    if (app.focusMachine) focusMachine(app.focusMachine);
  } catch (err) {
    if (err.auth) return;
    next = POLL_ERROR_MS;
    $('#conn').className = 'conn err';
    if (Date.now() - app.lastOk > 20000) toast('Serveur injoignable, nouvel essai dans quelques secondes…');
  }
  if (app.loggedIn) app.pollTimer = setTimeout(poll, next);
}

function stopPolling() {
  clearTimeout(app.pollTimer);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopPolling();
    stopAllLive();     // libère le flux de la caméra
  } else if (app.loggedIn) {
    poll();
  }
});

/** Met une machine en avant (ouverture depuis une notification). */
function focusMachine(id) {
  const c = cards.get(Number(id));
  if (!c) return;
  app.focusMachine = null;
  c.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  c.el.classList.add('highlight');
  setTimeout(() => c.el.classList.remove('highlight'), 4000);
  if (history.replaceState) history.replaceState(null, '', location.pathname);
}

/* ---------------- Notifications push ---------------- */

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((ch) => ch.charCodeAt(0)));
}

async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

async function updateNotifUI() {
  const banner = $('#notif-banner');
  const text = $('#notif-banner-text');
  const btn = $('#btn-notif');
  const state = $('#notif-state');
  const btn2 = $('#btn-notif-2');
  const off = $('#btn-notif-off');
  let msg = '';
  let canEnable = false;
  let subscribed = false;

  if (isIOS && !isStandalone) {
    msg = 'Sur iPhone, ajoutez d\'abord l\'appli à l\'écran d\'accueil (bouton Partager, puis « Sur l\'écran d\'accueil »), puis ouvrez-la depuis l\'icône.';
  } else if (!pushSupported()) {
    msg = 'Ce navigateur ne gère pas les notifications push.';
  } else if (!app.pushAvailable) {
    msg = 'Notifications pas encore configurées sur le serveur (clés VAPID).';
  } else if (Notification.permission === 'denied') {
    msg = 'Notifications bloquées : autorisez-les dans les réglages du téléphone pour ce site.';
  } else {
    const sub = await currentSubscription().catch(() => null);
    subscribed = !!sub && Notification.permission === 'granted';
    msg = subscribed ? 'Notifications activées sur ce téléphone ✔' : 'Notifications non activées sur ce téléphone.';
    canEnable = !subscribed;
  }

  state.textContent = msg;
  btn2.hidden = !canEnable;
  off.hidden = !subscribed;
  $('#btn-notif-test').hidden = !subscribed;

  const showBanner = !prefs.bannerClosed && !subscribed && (canEnable || (isIOS && !isStandalone));
  banner.hidden = !showBanner || !app.loggedIn;
  text.textContent = canEnable ? 'Recevez une alerte quand une machine s\'arrête.' : msg;
  btn.hidden = !canEnable;
}

async function enablePush() {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      toast('Notifications refusées.');
      return updateNotifUI();
    }
    const { publicKey } = await api('subscribe.php');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    const key = urlBase64ToUint8Array(publicKey);
    // Abonnement créé avec d'anciennes clés VAPID ? On le refait.
    if (sub && sub.options && sub.options.applicationServerKey) {
      const old = new Uint8Array(sub.options.applicationServerKey);
      if (old.length !== key.length || old.some((v, i) => v !== key[i])) {
        await sub.unsubscribe();
        sub = null;
      }
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await api('subscribe.php', { json: { action: 'subscribe', subscription: sub.toJSON() } });
    toast('Notifications activées ✔');
  } catch (err) {
    toast('Impossible d\'activer les notifications : ' + err.message, 6000);
  }
  updateNotifUI();
}

async function disablePush() {
  try {
    const sub = await currentSubscription();
    if (sub) {
      await api('subscribe.php', { json: { action: 'unsubscribe', endpoint: sub.endpoint } });
      await sub.unsubscribe();
    }
    toast('Notifications désactivées sur ce téléphone.');
  } catch (err) {
    toast(err.message);
  }
  updateNotifUI();
}

/** Renvoie l'abonnement au serveur au démarrage (au cas où la base aurait été vidée). */
async function syncPushSubscription() {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  try {
    const sub = await currentSubscription();
    if (sub) await api('subscribe.php', { json: { action: 'subscribe', subscription: sub.toJSON() } });
  } catch (e) { /* sans importance */ }
}

$('#btn-notif').addEventListener('click', enablePush);
$('#btn-banner-close').addEventListener('click', () => {
  prefs.bannerClosed = true;
  savePrefs();
  $('#notif-banner').hidden = true;
});
$('#btn-notif-2').addEventListener('click', enablePush);
$('#btn-notif-off').addEventListener('click', disablePush);
$('#btn-notif-test').addEventListener('click', async () => {
  try {
    const r = await api('subscribe.php', { json: { action: 'test' } });
    toast(`Notification de test envoyée (${r.sent} téléphone(s)${r.failed ? ', ' + r.failed + ' échec(s)' : ''}).`);
  } catch (err) {
    toast(err.message);
  }
});

/* ---------------- Réglages ---------------- */

const dialog = $('#settings');
$('#btn-settings').addEventListener('click', () => {
  renderNames();
  updateNotifUI();
  $('#opt-autolive').checked = prefs.autolive;
  $('#version').textContent = 'Version ' + APP_VERSION;
  dialog.showModal();
});

$('#opt-autolive').addEventListener('change', (e) => {
  prefs.autolive = e.target.checked;
  if (prefs.autolive) prefs.liveOff = {};
  savePrefs();
  cards.forEach((c) => { c.live.failed = false; renderCard(c.data); });
});

function renderNames() {
  const box = $('#names');
  box.innerHTML = '';
  app.machines.forEach((m) => {
    const row = document.createElement('div');
    row.className = 'name-row';
    const input = document.createElement('input');
    input.value = m.name;
    input.maxLength = 40;
    input.setAttribute('aria-label', `Nom de la machine ${m.id}`);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small';
    btn.textContent = 'Enregistrer';
    btn.addEventListener('click', async () => {
      try {
        const r = await api('machines.php', { json: { id: m.id, name: input.value } });
        m.name = r.name;
        renderCard(m);
        toast('Nom enregistré.');
      } catch (err) {
        toast(err.message);
      }
    });
    row.append(input, btn);
    box.appendChild(row);
  });
}

$('#btn-logout').addEventListener('click', async () => {
  try { await api('login.php', { json: { action: 'logout' } }); } catch (e) { /* ignore */ }
  dialog.close();
  showLogin();
});

/* ---------------- Démarrage ---------------- */

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker :', e));
  // Appui sur une notification alors que l'appli est déjà ouverte
  navigator.serviceWorker.addEventListener('message', (ev) => {
    if (ev.data && ev.data.type === 'open-machine') {
      closeFull();
      app.focusMachine = ev.data.machine;
      poll();
    }
  });
}

(function start() {
  const params = new URLSearchParams(location.search);
  if (params.get('machine')) app.focusMachine = params.get('machine');
  showDashboard();
  $('#conn').className = 'conn';
  poll().then(() => { if (app.loggedIn) syncPushSubscription(); });
})();
