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
 *  - Reconnexion Wi-Fi automatique, redémarrage si les envois échouent trop.
 *
 *  Carte à choisir dans l'Arduino IDE : « M5TimerCAM » (paquet esp32 d'Espressif)
 *  ou « ESP32 Dev Module » avec PSRAM : Enabled.
 *  Partition : « Huge APP (3MB No OTA) » ou défaut — les deux conviennent.
 * =====================================================================
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include "esp_camera.h"
#include "esp_http_server.h"
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"

// ======================= RÉGLAGES À MODIFIER =========================

// Wi-Fi de l'atelier (2,4 GHz uniquement : l'ESP32 ne voit pas le 5 GHz)
const char* WIFI_SSID     = "NOM_DU_WIFI";
const char* WIFI_PASSWORD = "MOT_DE_PASSE_WIFI";

// Adresse du serveur et token (le même que DEVICE_TOKEN dans config.php)
const char* SERVER_URL    = "https://brodeuses.ineart.be/api/upload.php";
const char* DEVICE_TOKEN  = "COLLEZ_ICI_LE_DEVICE_TOKEN";

// Numéro de la caméra = numéro de la brodeuse (1, 2 ou 3) — à changer pour chaque caméra !
const int CAMERA_ID = 1;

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

// Voyant rouge : clignote brièvement à chaque envoi réussi (false = toujours éteint)
const bool LED_ACTIVITY = false;

// =====================================================================


#define FIRMWARE_VERSION "1.0.0"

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
  char page[900];
  String ip = WiFi.localIP().toString();
  snprintf(page, sizeof(page),
           "<!DOCTYPE html><html lang='fr'><head><meta charset='utf-8'>"
           "<meta name='viewport' content='width=device-width,initial-scale=1'>"
           "<title>Caméra %d</title><style>body{margin:0;background:#000;color:#ccc;font-family:sans-serif}"
           "img{width:100%%;height:auto;display:block}p{padding:8px;margin:0;font-size:14px}</style></head>"
           "<body><img src='http://%s:81/stream'><p>Caméra %d &middot; %s &middot; Wi-Fi %d dBm &middot; v%s "
           "&middot; un seul spectateur à la fois</p></body></html>",
           CAMERA_ID, ip.c_str(), CAMERA_ID, ip.c_str(), WiFi.RSSI(), FIRMWARE_VERSION);
  httpd_resp_set_type(req, "text/html; charset=utf-8");
  return httpd_resp_send(req, page, strlen(page));
}

static esp_err_t statusHandler(httpd_req_t* req) {
  char json[200];
  snprintf(json, sizeof(json),
           "{\"id\":%d,\"rssi\":%d,\"uptime_s\":%lu,\"uploads_ok\":%lu,\"fails\":%d,\"version\":\"%s\"}",
           CAMERA_ID, WiFi.RSSI(), (unsigned long)(millis() / 1000), (unsigned long)uploadsOk,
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
//  Wi-Fi
// =====================================================================

void connectWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);             // indispensable pour un flux fluide
  char hostname[24];
  snprintf(hostname, sizeof(hostname), "brodeuse-cam-%d", CAMERA_ID);
  WiFi.setHostname(hostname);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  Serial.printf("Connexion au Wi-Fi « %s »", WIFI_SSID);
  uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
    digitalWrite(LED_PIN, !digitalRead(LED_PIN));
    if (millis() - start > 30000) {
      Serial.println("\nWi-Fi introuvable après 30 s : redémarrage");
      ESP.restart();
    }
  }
  digitalWrite(LED_PIN, LOW);
  Serial.printf("\nConnecté ! IP locale : %s  (signal %d dBm)\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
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
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  }
  if (now - wifiLostSinceMs > WIFI_LOST_REBOOT_MS) {
    Serial.println("Wi-Fi absent depuis trop longtemps : redémarrage");
    ESP.restart();
  }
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
  bool ok = useHttps ? http.begin(secureClient, SERVER_URL) : http.begin(plainClient, SERVER_URL);
  if (!ok) {
    Serial.println("URL du serveur invalide");
    return false;
  }
  http.setTimeout(10000);
  http.addHeader("Content-Type", "image/jpeg");
  http.addHeader("X-Camera-Id", String(CAMERA_ID));
  http.addHeader("X-Token", DEVICE_TOKEN);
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
  Serial.printf("\n=== Caméra brodeuse %d — firmware %s ===\n", CAMERA_ID, FIRMWARE_VERSION);

  camMutex = xSemaphoreCreateMutex();
  if (!initCamera()) {
    Serial.println("Caméra non initialisée : redémarrage dans 5 s");
    delay(5000);
    ESP.restart();
  }

  connectWiFi();

  useHttps = strncmp(SERVER_URL, "https://", 8) == 0;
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
