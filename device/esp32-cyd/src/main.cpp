// KELA maths tutor on the ESP32-2432S028R ("Cheap Yellow Display"), LVGL 8 version.
//
// This file is the hardware + network half: display/touch drivers for LVGL, Wi-Fi, HTTPS calls to the KELA device API
// (lib/device.js), speaker, microphone and flash storage. All screens are in ui/kela_ui.cpp (same design as the web
// app); `pio run` builds both, and sim/build.sh previews the screens on a computer.
//
// Hardware: the CYD + a small speaker on the "SPEAK" connector (GPIO26, on-board amp) + an INMP441 I2S microphone:
// SCK -> GPIO22, WS -> GPIO27, SD -> GPIO35, L/R -> GND, VDD -> 3.3V, GND -> GND (CN1 + P3 connectors).
#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <SPI.h>
#include <TFT_eSPI.h>
#include <XPT2046_Touchscreen.h>
#include <driver/i2s.h>
#include <lvgl.h>

#include "secrets.h"
#include "ui/kela_ui.h"

// ---------------------------------------------------------------- pins (CYD)
#define XPT_IRQ 36
#define XPT_MOSI 32
#define XPT_MISO 39
#define XPT_CLK 25
#define XPT_CS 33
#define MIC_BCLK 22
#define MIC_WS 27
#define MIC_SD 35
// If the microphone records silence, tie its L/R pin to 3.3V instead, or swap this to I2S_CHANNEL_FMT_ONLY_RIGHT.
#define MIC_CHANNEL_FMT I2S_CHANNEL_FMT_ONLY_LEFT
#define MIC_SHIFT 14            // INMP441 gives 24-bit samples in 32-bit words: >>14 = 16-bit with x4 gain
#define MAX_TALK_SECONDS 8

// Raw touch range -> screen pixels. Set TOUCH_DEBUG 1, watch the serial monitor while touching the corners, adjust.
#define TOUCH_DEBUG 0
#define TOUCH_X_MIN 200
#define TOUCH_X_MAX 3700
#define TOUCH_Y_MIN 240
#define TOUCH_Y_MAX 3800

#define RATE 16000
#define SCR_W 320
#define SCR_H 240

TFT_eSPI tft;
SPIClass touchSpi(VSPI);
XPT2046_Touchscreen ts(XPT_CS, XPT_IRQ);
WiFiClientSecure tlsClient;
WiFiClient plainClient;
Preferences prefs;
String studentId;

// ---------------------------------------------------------------- LVGL glue
static lv_disp_draw_buf_t drawBuf;
static lv_color_t lvBuf[SCR_W * 24];   // 24 lines per flush (15 KB)
static uint32_t lastTick = 0;

static void flushCb(lv_disp_drv_t *drv, const lv_area_t *a, lv_color_t *px) {
  uint32_t w = a->x2 - a->x1 + 1, h = a->y2 - a->y1 + 1;
  tft.startWrite();
  tft.setAddrWindow(a->x1, a->y1, w, h);
  tft.pushColors((uint16_t *)&px->full, w * h, true);   // LV_COLOR_16_SWAP 0: swap here for the panel
  tft.endWrite();
  lv_disp_flush_ready(drv);
}
static void touchCb(lv_indev_drv_t *, lv_indev_data_t *data) {
  if (!ts.touched()) { data->state = LV_INDEV_STATE_REL; return; }
  TS_Point r = ts.getPoint();
  if (TOUCH_DEBUG) Serial.printf("touch raw %d,%d z=%d\n", r.x, r.y, r.z);
  data->point.x = constrain(map(r.x, TOUCH_X_MIN, TOUCH_X_MAX, 0, SCR_W), 0, SCR_W - 1);
  data->point.y = constrain(map(r.y, TOUCH_Y_MIN, TOUCH_Y_MAX, 0, SCR_H), 0, SCR_H - 1);
  data->state = LV_INDEV_STATE_PR;
}
static void lvPump() {          // ticks + timers + redraw; safe to call from blocking audio/network loops
  uint32_t now = millis();
  lv_tick_inc(now - lastTick);
  lastTick = now;
  lv_timer_handler();
}
static void lvglBegin() {
  lv_init();
  lv_disp_draw_buf_init(&drawBuf, lvBuf, nullptr, SCR_W * 24);
  static lv_disp_drv_t disp;
  lv_disp_drv_init(&disp);
  disp.hor_res = SCR_W;
  disp.ver_res = SCR_H;
  disp.flush_cb = flushCb;
  disp.draw_buf = &drawBuf;
  lv_disp_drv_register(&disp);
  static lv_indev_drv_t indev;
  lv_indev_drv_init(&indev);
  indev.type = LV_INDEV_TYPE_POINTER;
  indev.read_cb = touchCb;
  lv_indev_drv_register(&indev);
  lastTick = millis();
}

// ---------------------------------------------------------------- network
static WiFiClient &client() {   // HTTPClient::begin needs a WiFiClient (WiFiClientSecure is one)
  return KELA_HTTPS ? (WiFiClient &)tlsClient : plainClient;
}
static String url(const char *path) {
  return String(KELA_HTTPS ? "https://" : "http://") + KELA_HOST + ":" + KELA_PORT + path;
}
static void ensureWifi() {
  if (WiFi.status() == WL_CONNECTED) return;
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  for (int i = 0; i < 60 && WiFi.status() != WL_CONNECTED; i++) { delay(250); lvPump(); }
}

// GET or POST JSON; fills `out`. Returns the HTTP status (or a negative HTTPClient error).
static int apiJson(const char *method, const String &path, const String &body, JsonDocument &out) {
  ensureWifi();
  HTTPClient http;
  http.setTimeout(60000);
  if (!http.begin(client(), url(path.c_str()))) return -1;
  http.addHeader("X-Device-Key", DEVICE_KEY);
  if (body.length()) http.addHeader("Content-Type", "application/json");
  int code = body.length() ? http.sendRequest(method, body) : http.sendRequest(method);
  if (code == 200) {
    DeserializationError err = deserializeJson(out, http.getStream());
    if (err) { Serial.printf("%s %s: JSON %s\n", method, path.c_str(), err.c_str()); code = -2; }
  }
  http.end();
  Serial.printf("%s %s -> %d (heap %u)\n", method, path.c_str(), code, ESP.getFreeHeap());
  return code;
}

// ---------------------------------------------------------------- speaker (I2S0 -> built-in DAC, GPIO26)
static void audioOutBegin() {
  i2s_config_t cfg = {};
  cfg.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_TX | I2S_MODE_DAC_BUILT_IN);
  cfg.sample_rate = RATE;
  cfg.bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT;
  cfg.channel_format = I2S_CHANNEL_FMT_RIGHT_LEFT;
  cfg.communication_format = I2S_COMM_FORMAT_STAND_MSB;
  cfg.intr_alloc_flags = ESP_INTR_FLAG_LEVEL1;
  cfg.dma_buf_count = 8;
  cfg.dma_buf_len = 512;
  cfg.tx_desc_auto_clear = true;
  i2s_driver_install(I2S_NUM_0, &cfg, 0, nullptr);
  // Left DAC channel only (GPIO26 = speaker). Do NOT call i2s_set_pin(NULL): it enables GPIO25 too, the touch clock.
  i2s_set_dac_mode(I2S_DAC_CHANNEL_LEFT_EN);
  esp_err_t clockError = i2s_set_clk(I2S_NUM_0, RATE, I2S_BITS_PER_SAMPLE_16BIT, I2S_CHANNEL_STEREO);
  if (clockError != ESP_OK) Serial.printf("speaker I2S clock setup failed: %d\n", (int)clockError);
  i2s_stop(I2S_NUM_0);
}
static void writeSilence(int ms) {
  static uint16_t mid[256];
  for (auto &s : mid) s = 0x8000;
  size_t w;
  for (int i = 0; i < ms * RATE / 1000 / 128; i++) i2s_write(I2S_NUM_0, mid, sizeof(mid), &w, portMAX_DELAY);
}
// ---------------------------------------------------------------- microphone (I2S1, INMP441)
static void micBegin() {
  i2s_config_t cfg = {};
  cfg.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX);
  cfg.sample_rate = RATE;
  cfg.bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT;
  cfg.channel_format = MIC_CHANNEL_FMT;
  cfg.communication_format = I2S_COMM_FORMAT_STAND_I2S;
  cfg.intr_alloc_flags = ESP_INTR_FLAG_LEVEL1;
  cfg.dma_buf_count = 16;        // ~0.5 s of slack while a chunk goes out over TLS / the screen redraws
  cfg.dma_buf_len = 512;
  i2s_driver_install(I2S_NUM_1, &cfg, 0, nullptr);
  i2s_pin_config_t pins = {};
  pins.mck_io_num = I2S_PIN_NO_CHANGE;
  pins.bck_io_num = MIC_BCLK;
  pins.ws_io_num = MIC_WS;
  pins.data_out_num = I2S_PIN_NO_CHANGE;
  pins.data_in_num = MIC_SD;
  i2s_set_pin(I2S_NUM_1, &pins);
  i2s_stop(I2S_NUM_1);
}

// ---------------------------------------------------------------- the backend the screens use
class BoardBackend : public Backend {
 public:
  bool lessons(JsonDocument &out) override { return apiJson("GET", "/api/device/lessons", "", out) == 200; }
  bool questions(const char *lesson, const char *section, const char *topics, int difficulty,
                 const char *ids, const char *exclude, int n, JsonDocument &out) override {
    String path = String("/api/device/questions?lesson=") + lesson + "&n=" + n;
    if (section && *section) path += String("&section=") + section;
    if (topics && *topics) path += String("&topics=") + topics;
    if (difficulty > 0) path += String("&difficulty=") + difficulty;
    if (ids && *ids) path += String("&ids=") + ids;
    if (exclude && *exclude) path += String("&exclude=") + exclude;
    return apiJson("GET", path, "", out) == 200;
  }
  bool answer(const char *qid, int selected, JsonDocument &out) override {
    JsonDocument req; req["questionId"] = qid; req["selected"] = selected; req["studentId"] = studentId;
    String body; serializeJson(req, body);
    return apiJson("POST", "/api/device/answer", body, out) == 200;
  }
  bool hint(const char *qid, int level, JsonDocument &out) override {
    JsonDocument req; req["questionId"] = qid; req["level"] = level;
    String body; serializeJson(req, body);
    return apiJson("POST", "/api/device/hint", body, out) == 200;
  }

  // POST /api/device/km -> "KM" images (4-bit alpha), parsed straight into LVGL image descriptors
  bool khmer(const KmItem *items, int n, lv_img_dsc_t **out) override {
    ensureWifi();
    JsonDocument req;
    JsonArray arr = req["items"].to<JsonArray>();
    for (int i = 0; i < n; i++) {
      JsonObject o = arr.add<JsonObject>();
      o["text"] = items[i].text; o["w"] = items[i].w; o["size"] = items[i].size;
      o["weight"] = items[i].weight; o["align"] = items[i].align; o["lines"] = items[i].lines;
    }
    String body; serializeJson(req, body);
    HTTPClient http;
    http.setTimeout(30000);
    http.begin(client(), url("/api/device/km"));
    http.addHeader("X-Device-Key", DEVICE_KEY);
    http.addHeader("Content-Type", "application/json");
    int code = http.POST(body);
    int size = http.getSize();
    bool ok = false;
    if (code == 200 && size > 3 && size < 200000) {
      uint8_t *buf = (uint8_t *)malloc(size);
      if (buf) {
        WiFiClient *s = http.getStreamPtr();
        int got = 0; uint32_t t0 = millis();
        while (got < size && millis() - t0 < 15000) {
          int a = s->available();
          if (a > 0) got += s->readBytes(buf + got, min(a, size - got)); else delay(1);
        }
        ok = got == size && kmParse(buf, size, out, n) == n;
        free(buf);
      }
    }
    http.end();
    Serial.printf("km x%d -> %d, %d bytes (heap %u)\n", n, code, size, ESP.getFreeHeap());
    return ok;
  }

  // Stream server TTS to the speaker as it downloads (unsigned 8-bit, 16 kHz). The screen keeps animating; a tap stops it.
  bool speak(const char *text) override {
    if (!text || !*text) return false;
    ensureWifi();
    HTTPClient http;
    http.setTimeout(60000);
    const char *responseHeaders[] = {"X-Sample-Rate", "X-Source-Sample-Rate", "X-Source-Channels",
                                     "X-Source-Bits-Per-Sample", "X-Source-Format", "X-TTS-Provider"};
    http.collectHeaders(responseHeaders, 6);
    http.begin(client(), url("/api/device/say"));
    http.addHeader("X-Device-Key", DEVICE_KEY);
    http.addHeader("Content-Type", "application/json");
    JsonDocument req; req["text"] = text;
    String body; serializeJson(req, body);
    int code = http.POST(body);
    if (code != 200) { Serial.printf("say -> %d\n", code); http.end(); return false; }
    WiFiClient *s = http.getStreamPtr();
    int responseLength = http.getSize();
    int remaining = responseLength;
    String sampleRate = http.header("X-Sample-Rate");
    String sourceRate = http.header("X-Source-Sample-Rate");
    String sourceChannels = http.header("X-Source-Channels");
    String sourceBits = http.header("X-Source-Bits-Per-Sample");
    String sourceFormat = http.header("X-Source-Format");
    String provider = http.header("X-TTS-Provider");
    static uint8_t in[512];
    static uint16_t out[1024];
    uint32_t last = millis(), lastPump = 0;
    uint32_t started = millis(), received = 0, queued = 0, writeMs = 0;
    esp_err_t writeError = ESP_OK;
    bool stopped = false;
    i2s_start(I2S_NUM_0);
    while (remaining != 0 && millis() - last < 8000) {
      if (millis() - lastPump > 40) { lvPump(); lastPump = millis(); }
      size_t avail = s->available();
      if (!avail) { if (!http.connected()) break; delay(2); continue; }
      int n = s->readBytes(in, min(avail, sizeof(in)));
      if (n <= 0) continue;
      last = millis();
      received += n;
      for (int i = 0; i < n; i++) out[2 * i] = out[2 * i + 1] = (uint16_t)in[i] << 8;
      size_t sent = 0;
      while (sent < (size_t)n * 4) {
        size_t w = 0;
        uint32_t writeStarted = millis();
        writeError = i2s_write(I2S_NUM_0, (const char *)out + sent, (size_t)n * 4 - sent, &w, portMAX_DELAY);
        writeMs += millis() - writeStarted;
        queued += w;
        sent += w;
        if (writeError != ESP_OK || w == 0) break;
      }
      if (writeError != ESP_OK || sent < (size_t)n * 4) break;
      if (remaining > 0) remaining -= n;
      if (ts.touched()) { stopped = true; break; }
    }
    http.end();
    writeSilence(150);
    uint32_t i2sRate = (uint32_t)(i2s_get_clk(I2S_NUM_0) + 0.5f);
    if (!i2sRate) i2sRate = RATE;
    uint32_t duration = (uint32_t)(queued / 4 * 1000UL / i2sRate);
    uint32_t playbackWait = 0;
    while (!stopped && writeError == ESP_OK && millis() - started < duration) {
      lvPump();
      if (ts.touched()) { stopped = true; break; }
      uint32_t remainingMs = duration - (millis() - started);
      playbackWait += min(remainingMs, (uint32_t)10);
      delay(min(remainingMs, (uint32_t)10));
    }
    i2s_stop(I2S_NUM_0);
    Serial.printf("say src=%sHz/%sch/%sbit/fmt%s out=%sHz clk=%uHz tts=%s len=%d pcm=%u i2s=%u duration=%u ms elapsed=%u ms wait=%u ms writes=%u ms err=%d stopped=%d\n",
                  sourceRate.c_str(), sourceChannels.c_str(), sourceBits.c_str(), sourceFormat.c_str(),
                  sampleRate.c_str(), i2sRate, provider.c_str(), responseLength, received, queued,
                  duration, millis() - started, playbackWait, writeMs, (int)writeError, stopped);
    if (stopped) while (ts.touched()) { delay(10); }
    return true;
  }

  // Hold-to-talk: streams the recording to POST /api/device/talk (chunked raw PCM) WHILE the child speaks, so no
  // big buffer is needed. Returns {heard, say, needs_repeat}.
  bool talk(JsonDocument &out) override {
    ensureWifi();
    WiFiClient &c = client();
    // WiFiClient::setTimeout takes SECONDS on core 2.x; through the Client& base it would be Stream's milliseconds
    if (KELA_HTTPS) tlsClient.setTimeout(60); else plainClient.setTimeout(60);
    if (!c.connect(KELA_HOST, KELA_PORT)) return false;
    c.printf("POST /api/device/talk HTTP/1.1\r\nHost: %s\r\nX-Device-Key: %s\r\nX-Student-Id: %s\r\n"
             "Content-Type: application/octet-stream\r\nX-Sample-Rate: %d\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n",
             KELA_HOST, DEVICE_KEY, studentId.c_str(), RATE);
    static int32_t raw[512];
    static int16_t pcm[512];
    i2s_start(I2S_NUM_1);
    size_t got;
    for (int i = 0; i < 4; i++) i2s_read(I2S_NUM_1, raw, sizeof(raw), &got, portMAX_DELAY);  // mic warm-up (~130 ms)
    float prevIn = 0, prevOut = 0;   // high-pass: removes the INMP441's DC offset
    uint32_t samples = 0;
    while (ts.touched() && samples < (uint32_t)MAX_TALK_SECONDS * RATE) {
      i2s_read(I2S_NUM_1, raw, sizeof(raw), &got, portMAX_DELAY);
      int n = got / 4;
      for (int i = 0; i < n; i++) {
        float x = (float)(raw[i] >> MIC_SHIFT);
        float y = x - prevIn + 0.995f * prevOut;
        prevIn = x; prevOut = y;
        pcm[i] = (int16_t)constrain((int)y, -32768, 32767);
      }
      c.printf("%X\r\n", n * 2);
      c.write((const uint8_t *)pcm, n * 2);
      c.print("\r\n");
      samples += n;
      lvPump();   // the listening animation keeps moving
    }
    i2s_stop(I2S_NUM_1);
    c.print("0\r\n\r\n");
    ui::setTalkState(ui::T_THINKING);
    lvPump();

    String statusLine = c.readStringUntil('\n');         // "HTTP/1.1 200 OK"
    int code = statusLine.substring(9, 12).toInt();
    bool chunked = false;
    while (c.connected() || c.available()) {             // headers
      String h = c.readStringUntil('\n');
      h.trim();
      if (!h.length()) break;
      h.toLowerCase();
      if (h.startsWith("transfer-encoding:") && h.indexOf("chunked") > 0) chunked = true;
    }
    String body;
    if (chunked) {
      while (true) {
        String len = c.readStringUntil('\n');
        int n = strtol(len.c_str(), nullptr, 16);
        if (n <= 0) break;
        while (n-- > 0) { int ch = c.read(); if (ch < 0) { delay(1); if (!c.connected()) break; n++; continue; } body += (char)ch; }
        c.readStringUntil('\n');
      }
    } else {
      body = c.readString();
    }
    c.stop();
    Serial.printf("talk: %u samples -> %d %s\n", samples, code, body.c_str());
    return code == 200 && !deserializeJson(out, body);
  }

  int32_t load(const char *key, int32_t def) override { return prefs.getInt(key, def); }
  void save(const char *key, int32_t value) override { prefs.putInt(key, value); }
  std::string loadText(const char *key) override {
    String value = prefs.getString(key, "");
    return std::string(value.c_str());
  }
  void saveText(const char *key, const std::string &value) override { prefs.putString(key, value.c_str()); }
  void pump() override { lvPump(); }
};
static BoardBackend board;

// ---------------------------------------------------------------- setup / loop
void setup() {
  Serial.begin(115200);
  tft.init();
  tft.setRotation(1);
  audioOutBegin();            // before touch: the DAC setup must not keep GPIO25 (touch clock)
  micBegin();
  touchSpi.begin(XPT_CLK, XPT_MISO, XPT_MOSI, XPT_CS);
  ts.begin(touchSpi);
  ts.setRotation(1);
  prefs.begin("kela", false);
  lvglBegin();

  WiFi.mode(WIFI_STA);
  if (strlen(ROOT_CA)) tlsClient.setCACert(ROOT_CA); else tlsClient.setInsecure();
  String mac = WiFi.macAddress();
  mac.replace(":", "");
  studentId = "esp32-" + mac;
  ui::begin(&board);          // boot screen -> Wi-Fi -> lessons -> Home (or the "can't connect" screen)
}

void loop() {
  lvPump();
  ui::runPending();
  delay(5);
}
