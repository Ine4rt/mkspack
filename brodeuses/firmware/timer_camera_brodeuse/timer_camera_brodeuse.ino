/*
 * =====================================================================
 *  Caméra de surveillance de brodeuse — M5Stack Timer Camera X (OV3660)
 * =====================================================================
 *  - Photo JPEG envoyée au serveur (POST /api/upload.php) toutes les 2,5 s
 *    (ou au rythme demandé par le serveur : 30 s quand personne ne regarde)
 *  - Flux vidéo MJPEG en direct sur le réseau local :
 *        http://IP_CAMERA:81/stream    (flux seul)
 *        http://IP_CAMERA/             (petite page avec le flux)
 *        http://IP_CAMERA/capture      (une photo)
 *        http://IP_CAMERA/config       (revenir en mode configuration)
 *  - Configuration depuis le téléphone, sans modifier le code :
 *    au premier démarrage, la caméra crée le Wi-Fi « Brodeuse-cam-XXXX »
 *    (mot de passe : brodeuses). On s'y connecte, une page s'ouvre, on entre
 *    le Wi-Fi de l'atelier, le token et le numéro de la caméra.
 *  - Mises à jour automatiques par Wi-Fi : si un nouveau firmware est déposé
 *    sur le serveur (dossier firmware/), la caméra l'installe toute seule.
 *  - Reconnexion Wi-Fi automatique, redémarrage si les envois échouent trop.
 *
 *  Le même firmware sert pour les 3 caméras.
 *  Compilation (Arduino IDE) : carte « M5Stack-Timer-CAM »,
 *  Partition Scheme : « Minimal SPIFFS (1.9MB APP with OTA) » (obligatoire
 *  pour les mises à jour par Wi-Fi), PSRAM : Enabled.
 * =====================================================================
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <HTTPUpdate.h>
#include <Preferences.h>
#include <WebServer.h>
#include <DNSServer.h>
#include "esp_camera.h"
#include "esp_http_server.h"
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"

// ======================= RÉGLAGES (facultatifs) ======================
// Le Wi-Fi, le token et le numéro de caméra se règlent depuis le téléphone.
// Rien n'est obligatoire ici.

// Adresse du serveur proposée par défaut dans la page de configuration
const char* DEFAULT_SERVER_URL = "https://brodeuses.ineart.be/api/upload.php";

// Mot de passe du Wi-Fi de configuration « Brodeuse-cam-XXXX » (8 caractères minimum)
const char* SETUP_AP_PASSWORD = "brodeuses";

// Intervalle entre deux photos (ms). Le serveur peut le modifier (mode économie).
uint32_t UPLOAD_INTERVAL_MS = 2500;
const bool FOLLOW_SERVER_INTERVAL = true;   // false = toujours UPLOAD_INTERVAL_MS

// Résolution et qualité JPEG
//   FRAMESIZE_VGA  (640x480)   ~25-40 Ko  : léger, détails moyens
//   FRAMESIZE_SVGA (800x600)   ~35-60 Ko  : CONSEILLÉ à 30 cm
//   FRAMESIZE_XGA  (1024x768)  ~60-100 Ko : plus de détails, upload plus lourd
//   FRAMESIZE_HD   (1280x720)  ~70-120 Ko
const framesize_t FRAME_SIZE = FRAMESIZE_SVGA;
const int JPEG_QUALITY = 12;                 // 10 = meilleure qualité / plus lourd ... 20 = plus léger

// Orientation de l'image (selon le montage sur le bras flexible)
const bool FLIP_VERTICAL   = true;
const bool MIRROR_HORIZONTAL = false;

// Sécurité de fonctionnement
const int  MAX_FAILS_BEFORE_REBOOT = 10;     // envois ratés d'affilée avant redémarrage
const uint32_t WIFI_LOST_REBOOT_MS = 120000; // Wi-Fi perdu depuis 2 min => redémarrage
const uint32_t WIFI_CONNECT_TIMEOUT_MS = 30000;
const uint32_t PORTAL_TIMEOUT_MS = 180000;   // Wi-Fi introuvable : page de config ouverte 3 min, puis nouvel essai

// Voyant rouge : clignote brièvement à chaque envoi réussi (false = toujours éteint)
const bool LED_ACTIVITY = false;

// =====================================================================

#define FIRMWARE_VERSION "1.1.0"

// ---- Broches de la M5Stack Timer Camera X ----
#define PWDN_GPIO_NUM    -1
#define RESET_GPIO_NUM   15
#define XCLK_GPIO_NUM    27
#define SIOD_GPIO_NUM    25
#define SIOC_GPIO_NUM    23
#define Y9_GPIO_NUM      19
#define Y8_GPIO_NUM      36
#define Y7_GPIO_NUM      18
#define Y6_GPIO_NUM      39
#define Y5_GPIO_NUM       5
#define Y4_GPIO_NUM      34
#define Y3_GPIO_NUM      35
#define Y2_GPIO_NUM      32
#define VSYNC_GPIO_NUM   22
#define HREF_GPIO_NUM    26
#define PCLK_GPIO_NUM    21
#define LED_PIN           2
#define BAT_HOLD_PIN     33   // maintient l'alimentation sur batterie

// ---- Configuration enregistrée dans la caméra (mémoire flash) ----
static Preferences prefs;
static String cfgSsid, cfgPass, cfgToken, cfgServer;
static int cfgId = 0;

// ---- État global ----
static httpd_handle_t streamHttpd = NULL;
static httpd_handle_t webHttpd = NULL;
static SemaphoreHandle_t camMutex = NULL;

static uint8_t* uploadBuf = NULL;   // copie de la photo (en PSRAM) pendant l'envoi
static size_t uploadBufCap = 0;

static WiFiClientSecure secureClient;
static WiFiClient plainClient;
static HTTPClient http;
static bool useHttps = false;

static uint32_t lastUploadMs = 0;
static uint32_t wifiLostSinceMs = 0;
static uint32_t lastReconnectTryMs = 0;
static int consecutiveFails = 0;
static uint32_t uploadsOk = 0;
static bool otaTried = false;        // une seule tentative de mise à jour par démarrage

// =====================================================================
//  Configuration (mémoire flash)
// =====================================================================

void loadConfig() {
  prefs.begin("brodeuse", true);
  cfgSsid   = prefs.getString("ssid", "");
  cfgPass   = prefs.getString("pass", "");
  cfgToken  = prefs.getString("token", "");
  cfgServer = prefs.getString("server", DEFAULT_SERVER_URL);
  cfgId     = prefs.getInt("id", 0);
  prefs.end();
}

bool isConfigured() {
  return cfgSsid.length() > 0 && cfgToken.length() > 0 && cfgId > 0 && cfgServer.startsWith("http");
}

bool portalRequested() {
  prefs.begin("brodeuse", true);
  bool r = prefs.getBool("portal", false);
  prefs.end();
  return r;
}

void setPortalFlag(bool v) {
  prefs.begin("brodeuse", false);
  prefs.putBool("portal", v);
  prefs.end();
}

String apName() {
  uint64_t mac = ESP.getEfuseMac();
  char name[32];
  snprintf(name, sizeof(name), "Brodeuse-cam-%04X", (unsigned)((mac >> 32) & 0xFFFF));
  return String(name);
}
// =====================================================================
//  Caméra
// =====================================================================

bool initCamera() {
  camera_config_t config = {};
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer   = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk  = XCLK_GPIO_NUM;
  config.pin_pclk  = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href  = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn  = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size   = FRAME_SIZE;
  config.jpeg_quality = JPEG_QUALITY;
  config.fb_count     = 2;
  config.fb_location  = CAMERA_FB_IN_PSRAM;
  config.grab_mode    = CAMERA_GRAB_LATEST;   // toujours l'image la plus récente

  if (!psramFound()) {
    Serial.println("ATTENTION : PSRAM non détectée (vérifiez la carte choisie / PSRAM Enabled)");
    config.fb_location = CAMERA_FB_IN_DRAM;
    config.fb_count = 1;
    if (config.frame_size > FRAMESIZE_SVGA) config.frame_size = FRAMESIZE_SVGA;
  }

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Erreur d'initialisation caméra 0x%x\n", err);
    return false;
  }

  sensor_t* s = esp_camera_sensor_get();
  if (s) {
    s->set_vflip(s, FLIP_VERTICAL ? 1 : 0);
    s->set_hmirror(s, MIRROR_HORIZONTAL ? 1 : 0);
    // Réglages OV3660 pour une scène intérieure éclairée
    s->set_brightness(s, 1);
    s->set_saturation(s, 0);
    s->set_whitebal(s, 1);
    s->set_awb_gain(s, 1);
    s->set_exposure_ctrl(s, 1);
    s->set_gain_ctrl(s, 1);
    s->set_lenc(s, 1);
    Serial.printf("Capteur détecté : PID 0x%x\n", s->id.PID);
  }

  // On jette les premières images (balance des blancs pas encore stabilisée)
  for (int i = 0; i < 4; i++) {
    camera_fb_t* fb = esp_camera_fb_get();
    if (fb) esp_camera_fb_return(fb);
    delay(100);
  }
  return true;
}

// Prend une photo de façon sûre (le flux et l'envoi tournent en parallèle)
camera_fb_t* grabFrame() {
  if (xSemaphoreTake(camMutex, pdMS_TO_TICKS(3000)) != pdTRUE) return NULL;
  camera_fb_t* fb = esp_camera_fb_get();
  xSemaphoreGive(camMutex);
  return fb;
}

// =====================================================================
//  Serveur web local (flux MJPEG)
// =====================================================================

#define PART_BOUNDARY "brodeuseframe"
static const char* STREAM_CONTENT_TYPE = "multipart/x-mixed-replace;boundary=" PART_BOUNDARY;
static const char* STREAM_BOUNDARY = "\r\n--" PART_BOUNDARY "\r\n";
static const char* STREAM_PART = "Content-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n";

static esp_err_t streamHandler(httpd_req_t* req) {
  char partBuf[64];
  httpd_resp_set_type(req, STREAM_CONTENT_TYPE);
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
  Serial.println("Flux direct : un spectateur connecté");

  esp_err_t res = ESP_OK;
  while (res == ESP_OK) {
    camera_fb_t* fb = grabFrame();
    if (!fb) {
      delay(50);
      continue;
    }
    size_t hlen = snprintf(partBuf, sizeof(partBuf), STREAM_PART, fb->len);
    res = httpd_resp_send_chunk(req, STREAM_BOUNDARY, strlen(STREAM_BOUNDARY));
    if (res == ESP_OK) res = httpd_resp_send_chunk(req, partBuf, hlen);
    if (res == ESP_OK) res = httpd_resp_send_chunk(req, (const char*)fb->buf, fb->len);
    esp_camera_fb_return(fb);
    delay(30);   // ~10-15 images/s, laisse du temps à l'envoi vers le serveur
  }
  Serial.println("Flux direct : spectateur déconnecté");
  return res;
}

static esp_err_t captureHandler(httpd_req_t* req) {
  camera_fb_t* fb = grabFrame();
  if (!fb) {
    httpd_resp_send_500(req);
    return ESP_FAIL;
  }
  httpd_resp_set_type(req, "image/jpeg");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
  esp_err_t res = httpd_resp_send(req, (const char*)fb->buf, fb->len);
  esp_camera_fb_return(fb);
  return res;
}


static esp_err_t indexHandler(httpd_req_t* req) {
  char page[1100];
  String ip = WiFi.localIP().toString();
  snprintf(page, sizeof(page),
           "<!DOCTYPE html><html lang='fr'><head><meta charset='utf-8'>"
           "<meta name='viewport' content='width=device-width,initial-scale=1'>"
           "<title>Caméra %d</title><style>body{margin:0;background:#000;color:#ccc;font-family:sans-serif}"
           "img{width:100%%;height:auto;display:block}p{padding:8px;margin:0;font-size:14px}a{color:#93c5fd}</style></head>"
           "<body><img src='http://%s:81/stream'><p>Caméra %d &middot; %s &middot; Wi-Fi %d dBm &middot; v%s "
           "&middot; un seul spectateur à la fois &middot; <a href='/config'>configuration</a></p></body></html>",
           cfgId, ip.c_str(), cfgId, ip.c_str(), WiFi.RSSI(), FIRMWARE_VERSION);
  httpd_resp_set_type(req, "text/html; charset=utf-8");
  return httpd_resp_send(req, page, strlen(page));
}

// /config : redémarre la caméra en mode configuration (il faut le token actuel)
static esp_err_t configHandler(httpd_req_t* req) {
  char query[160] = {0};
  char token[100] = {0};
  bool ok = false;
  if (httpd_req_get_url_query_str(req, query, sizeof(query)) == ESP_OK &&
      httpd_query_key_value(query, "token", token, sizeof(token)) == ESP_OK) {
    ok = cfgToken.length() > 0 && cfgToken.equals(token);
  }
  String page = "<!DOCTYPE html><html lang='fr'><head><meta charset='utf-8'>"
                "<meta name='viewport' content='width=device-width,initial-scale=1'><title>Configuration</title>"
                "<style>body{background:#111418;color:#e8eaed;font-family:sans-serif;padding:20px}"
                "input,button{font-size:18px;padding:10px;width:100%;margin:6px 0;box-sizing:border-box}</style></head><body>";
  if (ok) {
    page += "<h2>Redémarrage en mode configuration…</h2><p>Connectez le téléphone au Wi-Fi <b>" + apName() +
            "</b> (mot de passe : " + String(SETUP_AP_PASSWORD) + ").</p></body></html>";
  } else {
    page += "<h2>Caméra " + String(cfgId) + " : configuration</h2>"
            "<p>Pour changer le Wi-Fi, le token ou le numéro, entrez le token actuel. "
            "La caméra redémarrera en mode configuration.</p>"
            "<form><input name='token' type='password' placeholder='Token actuel'><button>Continuer</button></form>";
    if (token[0]) page += "<p style='color:#fca5a5'>Token incorrect.</p>";
    page += "</body></html>";
  }
  httpd_resp_set_type(req, "text/html; charset=utf-8");
  httpd_resp_send(req, page.c_str(), page.length());
  if (ok) {
    setPortalFlag(true);
    delay(1500);
    ESP.restart();
  }
  return ESP_OK;
}
static esp_err_t statusHandler(httpd_req_t* req) {
  char json[200];
  snprintf(json, sizeof(json),
           "{\"id\":%d,\"rssi\":%d,\"uptime_s\":%lu,\"uploads_ok\":%lu,\"fails\":%d,\"version\":\"%s\"}",
           cfgId, WiFi.RSSI(), (unsigned long)(millis() / 1000), (unsigned long)uploadsOk,
           consecutiveFails, FIRMWARE_VERSION);
  httpd_resp_set_type(req, "application/json");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  return httpd_resp_send(req, json, strlen(json));
}

void startWebServers() {
  // Port 80 : page, photo, statut
  httpd_config_t cfg = HTTPD_DEFAULT_CONFIG();
  cfg.server_port = 80;
  cfg.ctrl_port = 32768;
  cfg.max_open_sockets = 3;
  cfg.max_uri_handlers = 8;
  cfg.lru_purge_enable = true;
  if (httpd_start(&webHttpd, &cfg) == ESP_OK) {
    httpd_uri_t idx = {};
    idx.uri = "/"; idx.method = HTTP_GET; idx.handler = indexHandler;
    httpd_uri_t cap = {};
    cap.uri = "/capture"; cap.method = HTTP_GET; cap.handler = captureHandler;
    httpd_uri_t sta = {};
    sta.uri = "/status"; sta.method = HTTP_GET; sta.handler = statusHandler;
    httpd_register_uri_handler(webHttpd, &idx);
    httpd_register_uri_handler(webHttpd, &cap);
    httpd_register_uri_handler(webHttpd, &sta);
    httpd_uri_t cfgUri = {};
    cfgUri.uri = "/config"; cfgUri.method = HTTP_GET; cfgUri.handler = configHandler;
    httpd_register_uri_handler(webHttpd, &cfgUri);
  }

  // Port 81 : flux vidéo (un spectateur à la fois)
  httpd_config_t scfg = HTTPD_DEFAULT_CONFIG();
  scfg.server_port = 81;
  scfg.ctrl_port = 32769;
  scfg.max_open_sockets = 2;
  scfg.lru_purge_enable = true;      // un nouveau spectateur remplace l'ancien bloqué
  scfg.send_wait_timeout = 3;        // spectateur parti => on libère vite
  if (httpd_start(&streamHttpd, &scfg) == ESP_OK) {
    httpd_uri_t str = {};
    str.uri = "/stream"; str.method = HTTP_GET; str.handler = streamHandler;
    httpd_register_uri_handler(streamHttpd, &str);
  }
}


// =====================================================================
//  Mode configuration (depuis le téléphone)
// =====================================================================
//  La caméra crée le Wi-Fi « Brodeuse-cam-XXXX ». Le téléphone s'y connecte,
//  la page de configuration s'ouvre toute seule (sinon : http://192.168.4.1).

static String htmlEscape(const String& in) {
  String out;
  for (size_t i = 0; i < in.length(); i++) {
    char c = in[i];
    if (c == '&') out += "&amp;";
    else if (c == '<') out += "&lt;";
    else if (c == '>') out += "&gt;";
    else if (c == '"') out += "&quot;";
    else if (c == '\'') out += "&#39;";
    else out += c;
  }
  return out;
}

static bool isAlnum(const String& s) {
  for (size_t i = 0; i < s.length(); i++) {
    if (!isalnum((unsigned char)s[i])) return false;
  }
  return true;
}

static const char* PORTAL_STYLE =
  "<style>body{background:#111418;color:#e8eaed;font-family:system-ui,sans-serif;padding:16px;margin:0}"
  "h1{font-size:22px}label{display:block;margin-top:14px;color:#9aa0a6}"
  "input,select,button{font-size:18px;padding:12px;width:100%;box-sizing:border-box;border-radius:10px;"
  "border:1px solid #2a3038;background:#1b1f25;color:#e8eaed;margin-top:4px}"
  "button{background:#2563eb;color:#fff;border:0;margin-top:22px}"
  ".note{color:#9aa0a6;font-size:14px}.err{color:#fca5a5}</style>";

void runPortal(uint32_t timeoutMs) {
  Serial.printf("Mode configuration : Wi-Fi « %s », mot de passe « %s », page http://192.168.4.1\n",
                apName().c_str(), SETUP_AP_PASSWORD);
  WiFi.disconnect(true);
  delay(100);
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(apName().c_str(), SETUP_AP_PASSWORD);
  delay(200);

  // Liste des Wi-Fi visibles (pour choisir celui de l'atelier)
  String options;
  int n = WiFi.scanNetworks();
  for (int i = 0; i < n && i < 20; i++) {
    String s = WiFi.SSID(i);
    if (s.length() == 0 || options.indexOf("value=\"" + htmlEscape(s) + "\"") >= 0) continue;
    options += "<option value=\"" + htmlEscape(s) + "\">" + htmlEscape(s) + " (" + String(WiFi.RSSI(i)) + " dBm)</option>";
  }

  DNSServer dns;
  dns.start(53, "*", WiFi.softAPIP());   // toutes les adresses mènent à la page de config
  WebServer server(80);

  auto sendForm = [&](const String& error) {
    String p = "<!DOCTYPE html><html lang='fr'><head><meta charset='utf-8'>"
               "<meta name='viewport' content='width=device-width,initial-scale=1'><title>Configuration caméra</title>";
    p += PORTAL_STYLE;
    p += "</head><body><h1>Configuration de la caméra</h1>";
    if (error.length()) p += "<p class='err'>" + error + "</p>";
    p += "<form method='post' action='/save'>";
    p += "<label>Wi-Fi de l'atelier (2,4 GHz)</label><input name='ssid' list='nets' required value=\"" + htmlEscape(cfgSsid) + "\">";
    p += "<datalist id='nets'>" + options + "</datalist>";
    p += "<label>Mot de passe du Wi-Fi</label><input name='pass' type='password' placeholder='";
    p += cfgPass.length() ? "(inchangé si vide)" : "mot de passe";
    p += "'>";
    p += "<label>Numéro de la caméra (= numéro de la brodeuse)</label><select name='id'>";
    for (int i = 1; i <= 6; i++) {
      p += "<option value='" + String(i) + "'" + (i == cfgId ? " selected" : "") + ">Caméra " + String(i) + "</option>";
    }
    p += "</select>";
    p += "<label>Token (DEVICE_TOKEN de config.php)</label><input name='token' type='password' autocomplete='off' placeholder='";
    p += cfgToken.length() ? "(inchangé si vide)" : "collez le token";
    p += "'>";
    p += "<label>Adresse du serveur</label><input name='server' type='url' required value=\"" + htmlEscape(cfgServer) + "\">";
    p += "<button>Enregistrer et redémarrer</button></form>";
    p += "<p class='note'>Firmware " FIRMWARE_VERSION ". Après l'enregistrement, reconnectez votre téléphone à votre Wi-Fi habituel.</p>";
    p += "</body></html>";
    server.send(200, "text/html; charset=utf-8", p);
  };

  server.on("/", HTTP_GET, [&]() { sendForm(""); });
  server.on("/save", HTTP_POST, [&]() {
    String ssid = server.arg("ssid"); ssid.trim();
    String pass = server.arg("pass");
    String token = server.arg("token"); token.trim();
    String srv = server.arg("server"); srv.trim();
    int id = server.arg("id").toInt();
    if (pass.length() == 0 && ssid == cfgSsid) pass = cfgPass;    // mot de passe inchangé
    if (token.length() == 0) token = cfgToken;                     // token inchangé
    String err;
    if (ssid.length() == 0) err = "Indiquez le nom du Wi-Fi.";
    else if (id < 1 || id > 6) err = "Numéro de caméra invalide.";
    else if (token.length() < 8 || !isAlnum(token)) err = "Token invalide (lettres et chiffres uniquement, 8 caractères minimum).";
    else if (!srv.startsWith("http://") && !srv.startsWith("https://")) err = "Adresse du serveur invalide.";
    if (err.length()) { sendForm(err); return; }

    prefs.begin("brodeuse", false);
    prefs.putString("ssid", ssid);
    prefs.putString("pass", pass);
    prefs.putString("token", token);
    prefs.putString("server", srv);
    prefs.putInt("id", id);
    prefs.putBool("portal", false);
    prefs.end();

    String p = "<!DOCTYPE html><html lang='fr'><head><meta charset='utf-8'>"
               "<meta name='viewport' content='width=device-width,initial-scale=1'>";
    p += PORTAL_STYLE;
    p += "</head><body><h1>Enregistré ✔</h1><p>La caméra " + String(id) + " redémarre et se connecte à <b>" +
         htmlEscape(ssid) + "</b>.</p><p>Reconnectez votre téléphone à votre Wi-Fi habituel, puis ouvrez le "
         "dashboard : la photo doit apparaître dans la minute.</p>"
         "<p class='note'>Si la caméra ne trouve pas le Wi-Fi, elle recrée « " + apName() + " » après 30 secondes.</p></body></html>";
    server.send(200, "text/html; charset=utf-8", p);
    delay(2000);
    ESP.restart();
  });
  // Détection « portail captif » des téléphones : tout renvoie vers la page
  server.onNotFound([&]() {
    server.sendHeader("Location", "http://192.168.4.1/", true);
    server.send(302, "text/plain", "");
  });
  server.begin();

  uint32_t start = millis();
  uint32_t lastBlink = 0;
  while (true) {
    dns.processNextRequest();
    server.handleClient();
    if (millis() - lastBlink > 1000) {          // voyant : clignotement lent = mode configuration
      lastBlink = millis();
      digitalWrite(LED_PIN, !digitalRead(LED_PIN));
    }
    if (timeoutMs > 0 && millis() - start > timeoutMs) {
      // Personne ne s'est connecté : on retente le Wi-Fi enregistré (utile si la box redémarrait)
      if (WiFi.softAPgetStationNum() == 0) {
        Serial.println("Fin du mode configuration : redémarrage");
        setPortalFlag(false);
        ESP.restart();
      }
      start = millis();                          // quelqu'un est connecté : on attend encore
    }
    delay(5);
  }
}

// =====================================================================
//  Wi-Fi
// =====================================================================

bool connectWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);             // indispensable pour un flux fluide
  char hostname[24];
  snprintf(hostname, sizeof(hostname), "brodeuse-cam-%d", cfgId);
  WiFi.setHostname(hostname);
  WiFi.setAutoReconnect(true);
  WiFi.begin(cfgSsid.c_str(), cfgPass.c_str());

  Serial.printf("Connexion au Wi-Fi « %s »", cfgSsid.c_str());
  uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
    digitalWrite(LED_PIN, !digitalRead(LED_PIN));
    if (millis() - start > WIFI_CONNECT_TIMEOUT_MS) {
      Serial.println("\nWi-Fi introuvable");
      digitalWrite(LED_PIN, LOW);
      return false;
    }
  }
  digitalWrite(LED_PIN, LOW);
  Serial.printf("\nConnecté ! IP locale : %s  (signal %d dBm)\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
  return true;
}

void checkWiFi() {
  if (WiFi.status() == WL_CONNECTED) {
    wifiLostSinceMs = 0;
    return;
  }
  uint32_t now = millis();
  if (wifiLostSinceMs == 0) {
    wifiLostSinceMs = now;
    Serial.println("Wi-Fi perdu, tentative de reconnexion…");
  }
  if (now - lastReconnectTryMs > 10000) {
    lastReconnectTryMs = now;
    WiFi.disconnect();
    WiFi.begin(cfgSsid.c_str(), cfgPass.c_str());
  }
  if (now - wifiLostSinceMs > WIFI_LOST_REBOOT_MS) {
    Serial.println("Wi-Fi absent depuis trop longtemps : redémarrage");
    ESP.restart();
  }
}

// =====================================================================
//  Mise à jour automatique du firmware (par Wi-Fi)
// =====================================================================
//  Le serveur indique dans sa réponse la version disponible : {"fw":"1.2.0"}.
//  Si elle diffère, la caméra télécharge api/firmware.php et redémarre.

void checkFirmwareUpdate(const String& body) {
  if (otaTried) return;
  int p = body.indexOf("\"fw\":\"");
  if (p < 0) return;
  int e = body.indexOf('"', p + 6);
  if (e < 0) return;
  String v = body.substring(p + 6, e);
  if (v.length() == 0 || v == FIRMWARE_VERSION) return;
  otaTried = true;

  // Protection anti-boucle : on ne retente pas indéfiniment la même version
  prefs.begin("brodeuse", false);
  String lastTry = prefs.getString("otatry", "");
  int tries = prefs.getInt("otatries", 0);
  if (lastTry != v) tries = 0;
  if (tries >= 2) {
    prefs.end();
    Serial.printf("Mise à jour %s déjà tentée 2 fois : ignorée\n", v.c_str());
    return;
  }
  prefs.putString("otatry", v);
  prefs.putInt("otatries", tries + 1);
  prefs.end();

  String url = cfgServer;
  url.replace("upload.php", "firmware.php");
  url += "?id=" + String(cfgId) + "&token=" + cfgToken;
  Serial.printf("Nouveau firmware %s disponible (actuel %s) : téléchargement…\n", v.c_str(), FIRMWARE_VERSION);

  secureClient.stop();
  plainClient.stop();
  httpUpdate.rebootOnUpdate(true);
  t_httpUpdate_return r = useHttps ? httpUpdate.update(secureClient, url, FIRMWARE_VERSION)
                                   : httpUpdate.update(plainClient, url, FIRMWARE_VERSION);
  if (r == HTTP_UPDATE_FAILED) {
    Serial.printf("Mise à jour ratée : %s\n", httpUpdate.getLastErrorString().c_str());
  } else if (r == HTTP_UPDATE_NO_UPDATES) {
    Serial.println("Pas de mise à jour");
  }
  secureClient.stop();
}

// =====================================================================
//  Envoi vers le serveur
// =====================================================================

bool uploadPhoto() {
  // 1. Photo copiée en PSRAM puis rendue tout de suite (le flux direct n'est pas bloqué)
  camera_fb_t* fb = grabFrame();
  if (!fb) {
    Serial.println("Photo impossible");
    return false;
  }
  size_t len = fb->len;
  if (len > uploadBufCap) {
    if (uploadBuf) free(uploadBuf);
    uploadBufCap = len + 32768;
    uploadBuf = (uint8_t*)(psramFound() ? ps_malloc(uploadBufCap) : malloc(uploadBufCap));
    if (!uploadBuf) {
      uploadBufCap = 0;
      esp_camera_fb_return(fb);
      Serial.println("Mémoire insuffisante");
      return false;
    }
  }
  memcpy(uploadBuf, fb->buf, len);
  esp_camera_fb_return(fb);

  // 2. Envoi (connexion gardée ouverte d'une photo à l'autre)
  bool ok = useHttps ? http.begin(secureClient, cfgServer) : http.begin(plainClient, cfgServer);
  if (!ok) {
    Serial.println("URL du serveur invalide");
    return false;
  }
  http.setTimeout(10000);
  http.addHeader("Content-Type", "image/jpeg");
  http.addHeader("X-Camera-Id", String(cfgId));
  http.addHeader("X-Token", cfgToken);
  http.addHeader("X-Local-IP", WiFi.localIP().toString());
  http.addHeader("X-RSSI", String(WiFi.RSSI()));
  http.addHeader("X-Firmware", FIRMWARE_VERSION);

  uint32_t t0 = millis();
  int code = http.POST(uploadBuf, len);
  String body = code > 0 ? http.getString() : String();
  http.end();

  if (code != 200) {
    Serial.printf("Envoi raté : HTTP %d %s %s\n", code, code < 0 ? http.errorToString(code).c_str() : "", body.c_str());
    return false;
  }

  // 3. Le serveur peut demander un autre rythme : {"ok":true,"next_ms":30000}
  if (FOLLOW_SERVER_INTERVAL) {
    int p = body.indexOf("\"next_ms\":");
    if (p >= 0) {
      long next = body.substring(p + 10).toInt();
      if (next >= 1000 && next <= 600000) UPLOAD_INTERVAL_MS = (uint32_t)next;
    }
  }
  checkFirmwareUpdate(body);
  uploadsOk++;
  Serial.printf("Photo envoyée : %u octets en %lu ms (prochaine dans %lu ms)\n",
                (unsigned)len, (unsigned long)(millis() - t0), (unsigned long)UPLOAD_INTERVAL_MS);
  return true;
}


// =====================================================================

void setup() {
  // Désactive la détection de sous-tension (provoque des resets sur ce modèle)
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);

  pinMode(BAT_HOLD_PIN, OUTPUT);
  digitalWrite(BAT_HOLD_PIN, HIGH);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);

  Serial.begin(115200);
  delay(200);
  loadConfig();
  Serial.printf("\n=== Caméra brodeuse %d — firmware %s ===\n", cfgId, FIRMWARE_VERSION);

  // Pas encore configurée : page de configuration jusqu'à l'enregistrement
  if (!isConfigured()) runPortal(0);
  // Configuration demandée depuis http://IP_CAMERA/config : 10 min maximum
  if (portalRequested()) runPortal(600000);

  camMutex = xSemaphoreCreateMutex();
  if (!initCamera()) {
    Serial.println("Caméra non initialisée : redémarrage dans 5 s");
    delay(5000);
    ESP.restart();
  }

  // Wi-Fi introuvable : on ouvre la page de configuration 3 min (au cas où il aurait changé)
  if (!connectWiFi()) runPortal(PORTAL_TIMEOUT_MS);

  useHttps = cfgServer.startsWith("https://");
  // Pas de vérification du certificat : plus simple (pas de certificat à mettre à jour).
  // Le token reste chiffré dans la connexion HTTPS.
  secureClient.setInsecure();
  http.setReuse(true);

  startWebServers();
  Serial.printf("Direct local : http://%s/   (flux : http://%s:81/stream)\n",
                WiFi.localIP().toString().c_str(), WiFi.localIP().toString().c_str());
}

void loop() {
  checkWiFi();
  if (WiFi.status() != WL_CONNECTED) {
    delay(200);
    return;
  }

  uint32_t now = millis();
  if (lastUploadMs != 0 && now - lastUploadMs < UPLOAD_INTERVAL_MS) {
    delay(20);
    return;
  }
  lastUploadMs = now;

  if (uploadPhoto()) {
    consecutiveFails = 0;
    if (LED_ACTIVITY) {
      digitalWrite(LED_PIN, HIGH);
      delay(30);
      digitalWrite(LED_PIN, LOW);
    }
  } else {
    consecutiveFails++;
    // Après un échec, on repart sur une connexion neuve
    secureClient.stop();
    plainClient.stop();
    if (consecutiveFails >= MAX_FAILS_BEFORE_REBOOT) {
      Serial.printf("%d envois ratés d'affilée : redémarrage\n", consecutiveFails);
      delay(500);
      ESP.restart();
    }
    // En cas d'échec, on réessaie un peu plus lentement (max 15 s)
    lastUploadMs = millis() - UPLOAD_INTERVAL_MS + min((uint32_t)15000, (uint32_t)(2000 * consecutiveFails));
  }
}
