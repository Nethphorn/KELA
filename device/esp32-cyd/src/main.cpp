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
#include <ESPmDNS.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <SPI.h>
#include <TFT_eSPI.h>
#include <XPT2046_Touchscreen.h>
#include <driver/i2s.h>
#include <driver/dac.h>
#include <driver/rtc_io.h>
#include <soc/sens_reg.h>
#include <soc/rtc_io_reg.h>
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
#define MIC_CHANNEL_FMT I2S_CHANNEL_FMT_ONLY_RIGHT   // L/R tied to GND; this ESP32 I2S driver swaps the slots (measured with the "m" probe)
#define MIC_SHIFT 13            // INMP441 gives 24-bit samples in 32-bit words: >>13 = 16-bit with x8 gain. >>14 was too quiet (the server's silence gate dropped speech), >>12 clipped (peaks at full scale)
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
// Server choice: the laptop directly over the same Wi-Fi (plain HTTP, ~0.1 s per request) when it answers,
// else the public HTTPS address from secrets.h (Tailscale Funnel: a new TLS handshake costs ~3 s per request).
static String apiHost = KELA_HOST;
static int apiPort = KELA_PORT;
static bool apiTls = KELA_HTTPS;
static void usePublicServer() {
  if (apiHost != KELA_HOST) Serial.printf("server: public https://%s\n", KELA_HOST);
  apiHost = KELA_HOST; apiPort = KELA_PORT; apiTls = KELA_HTTPS;
}
static void pickServer() {
#ifdef KELA_LAN_HOST
  static bool mdnsUp = false;
  if (!mdnsUp) mdnsUp = MDNS.begin("kela-board");
  IPAddress ip = mdnsUp ? MDNS.queryHost(KELA_LAN_HOST, 1500) : IPAddress();
  if ((uint32_t)ip != 0) {
    WiFiClient probe;
    if (probe.connect(ip, KELA_LAN_PORT, 800)) {
      probe.stop();
      apiHost = ip.toString(); apiPort = KELA_LAN_PORT; apiTls = false;
      Serial.printf("server: same Wi-Fi as %s.local -> http://%s:%d\n", KELA_LAN_HOST, apiHost.c_str(), apiPort);
      return;
    }
  }
  Serial.printf("server: %s.local not on this Wi-Fi\n", KELA_LAN_HOST);
#endif
  usePublicServer();
}
// A failed request on the local address (laptop left the network): switch to the public one for the next request.
static void serverFailed() { if (!apiTls && apiHost != KELA_HOST) usePublicServer(); }

static WiFiClient &client() {   // HTTPClient::begin needs a WiFiClient (WiFiClientSecure is one)
  return apiTls ? (WiFiClient &)tlsClient : plainClient;
}
static String url(const char *path) {
  return String(apiTls ? "https://" : "http://") + apiHost + ":" + apiPort + path;
}
// Waits up to `ms` for the connection, keeping the screen alive.
static bool waitWifi(uint32_t ms) {
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < ms) { delay(250); lvPump(); }
  return WiFi.status() == WL_CONNECTED;
}
// Joins the Wi-Fi written in secrets.h (WIFI_SSID / WIFI_PASS). Nothing is saved in flash, so every start is a fresh connect.
static void ensureWifi() {
  if (WiFi.status() == WL_CONNECTED) return;
  WiFi.mode(WIFI_STA);
  WiFi.persistent(false);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  waitWifi(15000);
  if (WiFi.status() == WL_CONNECTED) {
    WiFi.setSleep(false);   // re-applied after every (re)connect
    Serial.printf("WiFi: joined %s, IP %s\n", WiFi.SSID().c_str(), WiFi.localIP().toString().c_str());
    pickServer();
  } else {
    Serial.printf("WiFi: %s failed (status %d). Networks seen:\n", WIFI_SSID, WiFi.status());
    int n = WiFi.scanNetworks();
    for (int i = 0; i < n; i++)
      Serial.printf("  %s ch%d %ddBm auth%d\n", WiFi.SSID(i).c_str(), WiFi.channel(i), WiFi.RSSI(i), WiFi.encryptionType(i));
    WiFi.scanDelete();
  }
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
  if (code < 0 && code != -2 && !apiTls && apiHost != KELA_HOST) {   // laptop gone from this Wi-Fi: retry on the public address
    serverFailed();
    return apiJson(method, path, body, out);
  }
  return code;
}

// ---------------------------------------------------------------- speaker (built-in DAC on GPIO26, timer driven)
// The speaker amplifier of the CYD is fed by DAC channel 2 (GPIO26). DAC channel 1 is GPIO25 = touch clock: never enable it.
// The I2S "built-in DAC" mode played the 16 kHz audio about 5.5x too fast on this board (measured from a video: pitch and
// duration both x5.5), so samples are written by a 16 kHz hardware timer instead. The rate is then exact by construction.
static bool speakIgnoreTouch = false;        // set by the serial test command so a stray touch cannot cut the test short
#define DAC_RING 8192                         // power of two: 0.5 s of audio
#define DAC_PREBUFFER 4096                    // start playing after 0.25 s is buffered
static uint8_t dacRing[DAC_RING];
static volatile uint16_t dacHead = 0, dacTail = 0;
static volatile uint32_t dacUnderruns = 0;
static volatile bool dacRunning = false;
static hw_timer_t *dacTimer = nullptr;

static inline void dacOut(uint8_t v) {
  SET_PERI_REG_BITS(RTC_IO_PAD_DAC2_REG, RTC_IO_PDAC2_DAC, v, RTC_IO_PDAC2_DAC_S);
}
static void IRAM_ATTR onDacTimer() {
  uint16_t t = dacTail;
  if (t != dacHead) { dacOut(dacRing[t]); dacTail = (t + 1) & (DAC_RING - 1); }
  else { dacOut(128); dacUnderruns++; }
}
static inline uint16_t dacBuffered() { return (uint16_t)((dacHead - dacTail) & (DAC_RING - 1)); }
static inline uint16_t dacFree() { return (uint16_t)(DAC_RING - 1 - dacBuffered()); }
static inline void dacPush(uint8_t v) { uint16_t h = dacHead; dacRing[h] = v; dacHead = (h + 1) & (DAC_RING - 1); }
static void dacFlush() { dacTail = dacHead; dacUnderruns = 0; }
// The CYD speaker amplifier is always powered. If the DAC idles at mid-level (128), its output buffer carries supply and
// digital noise (Wi-Fi bursts, SPI to the screen/touch) straight into the amp, and the speaker beeps/buzzes while nothing
// plays. So the DAC is only switched on during playback; when idle GPIO26 is a normal GPIO driven LOW (quiet amp input).
// The level is ramped 0 <-> 128 so switching does not click.
static void dacPowerOn() {
  dac_output_enable(DAC_CHANNEL_2);           // re-routes GPIO26 to the DAC pad
  for (int v = 0; v <= 128; v += 2) { dacOut((uint8_t)v); delayMicroseconds(80); }
}
static void dacPowerOff() {
  for (int v = 128; v >= 0; v -= 2) { dacOut((uint8_t)v); delayMicroseconds(80); }
  dac_output_disable(DAC_CHANNEL_2);
  rtc_gpio_deinit(GPIO_NUM_26);               // back to digital GPIO (a disabled DAC pad floats and picks up noise)
  pinMode(26, OUTPUT);
  digitalWrite(26, LOW);
}
static void audioOutBegin() {
  dac_output_enable(DAC_CHANNEL_2);           // GPIO26 only
  // dacOut() writes the DAC register directly (fast enough for the 16 kHz timer ISR), but after reset the DAC is routed to
  // its cosine generator (SENS_DAC_CW_EN2 = 1) and direct writes are ignored: the speaker stays silent.
  // dac_output_voltage() clears that routing (and the digital/I2S DAC mode), exactly as ESP-IDF does before every write.
  CLEAR_PERI_REG_MASK(SENS_SAR_DAC_CTRL1_REG, SENS_SW_TONE_EN);
  CLEAR_PERI_REG_MASK(SENS_SAR_DAC_CTRL2_REG, SENS_DAC_CW_EN2 | SENS_DAC_DIG_FORCE);
  dac_output_voltage(DAC_CHANNEL_2, 0);
  dacOut(0);
  dacTimer = timerBegin(2, 8, true);          // 80 MHz / 8 = 10 MHz
  timerAttachInterrupt(dacTimer, &onDacTimer, true);
  timerAlarmWrite(dacTimer, 10000000UL / RATE, true);  // 625 ticks = exactly 16 kHz
  dacPowerOff();                              // idle = speaker input held LOW
}
static void dacStart() { if (!dacRunning) { dacPowerOn(); timerAlarmEnable(dacTimer); dacRunning = true; } }
static void dacStop() {
  bool wasRunning = dacRunning;
  if (dacRunning) { timerAlarmDisable(dacTimer); dacRunning = false; }
  dacFlush();
  if (wasRunning) { dacOut(128); dacPowerOff(); }
}
// ---------------------------------------------------------------- microphone (I2S1, INMP441)
static i2s_channel_fmt_t micFmt = MIC_CHANNEL_FMT;  // can be switched by the serial mic probe
static void micBegin() {
  i2s_config_t cfg = {};
  cfg.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX);
  cfg.sample_rate = RATE;
  cfg.bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT;
  cfg.channel_format = micFmt;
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

// Serial "kela:mic": record 0.5 s with each channel setting and print the raw levels, to find a silent microphone's cause.
// Any channel with nonzero samples has the mic on it. All channels zero = no data: check SD->IO35, SCK->IO22, WS->IO27, 3.3V.
static void micProbe() {
  const i2s_channel_fmt_t fmts[] = {I2S_CHANNEL_FMT_ONLY_LEFT, I2S_CHANNEL_FMT_ONLY_RIGHT};
  const char *names[] = {"ONLY_LEFT", "ONLY_RIGHT"};
  static int32_t raw[512];
  for (int k = 0; k < 2; k++) {
    i2s_driver_uninstall(I2S_NUM_1);
    micFmt = fmts[k];
    micBegin();
    i2s_start(I2S_NUM_1);
    size_t got;
    for (int i = 0; i < 4; i++) i2s_read(I2S_NUM_1, raw, sizeof(raw), &got, portMAX_DELAY);
    int32_t mn = INT32_MAX, mx = INT32_MIN; uint32_t nonzero = 0, n = 0; double sum = 0, sq = 0;
    for (int b = 0; b < 16; b++) {
      i2s_read(I2S_NUM_1, raw, sizeof(raw), &got, portMAX_DELAY);
      for (size_t i = 0; i < got / 4; i++) {
        int32_t v = raw[i] >> 8;  // 24-bit sample
        mn = min(mn, v); mx = max(mx, v); if (raw[i]) nonzero++; sum += v; sq += (double)v * v; n++;
      }
    }
    i2s_stop(I2S_NUM_1);
    double mean = n ? sum / n : 0, rms = n ? sqrt(sq / n - mean * mean) : 0;
    Serial.printf("mic %s: samples=%u nonzero=%u min=%d max=%d mean=%.0f ac_rms=%.0f\n", names[k], n, nonzero, mn, mx, mean, rms);
  }
  i2s_driver_uninstall(I2S_NUM_1);
  micFmt = MIC_CHANNEL_FMT;
  micBegin();
  Serial.println("mic probe done");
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
    if (code < 0) serverFailed();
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
    uint32_t tCall = millis();
    ensureWifi();
    uint32_t tWifi = millis();
    HTTPClient http;
    http.setTimeout(60000);
    http.useHTTP10(true);   // the server streams speech sentence by sentence with no length; HTTP/1.0 = raw bytes, no chunk framing
    const char *responseHeaders[] = {"X-Sample-Rate", "X-Source-Sample-Rate", "X-Source-Channels",
                                     "X-Source-Bits-Per-Sample", "X-Source-Format", "X-TTS-Provider"};
    http.collectHeaders(responseHeaders, 6);
    http.begin(client(), url("/api/device/say"));
    http.addHeader("X-Device-Key", DEVICE_KEY);
    http.addHeader("Content-Type", "application/json");
    JsonDocument req; req["text"] = text;
    String body; serializeJson(req, body);
    int code = http.POST(body);
    uint32_t tReply = millis();
    Serial.printf("say timing: wifi %u ms, connect+TLS+reply %u ms\n", tWifi - tCall, tReply - tWifi);
    if (code != 200) { Serial.printf("say -> %d\n", code); if (code < 0) serverFailed(); http.end(); return false; }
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
    uint32_t last = millis(), lastPump = 0;
    uint32_t started = millis(), received = 0;
    bool stopped = false, playing = false;
    // The server sends unsigned 8-bit mono at exactly 16 kHz. A hardware timer feeds the DAC at that rate,
    // so the speed never depends on I2S clock settings. Playback starts once ~0.25 s is buffered.
    // A tap that is still down when playback starts (the tap on the speaker button) must not cancel it; only a new press does.
    bool released = false;
    auto touchStop = [&]() { if (speakIgnoreTouch) return false; bool down = ts.touched(); if (!down) released = true; return down && released; };
    dacFlush();
    while (remaining != 0 && millis() - last < 8000) {
      if (millis() - lastPump > 40) { lvPump(); lastPump = millis(); }
      size_t avail = s->available();
      if (!avail) { if (!http.connected()) break; delay(2); continue; }
      int n = s->readBytes(in, min(avail, sizeof(in)));
      if (n <= 0) continue;
      last = millis();
      received += n;
      for (int i = 0; i < n && !stopped; i++) {
        while (dacFree() == 0) {                 // buffer full: playback is draining it
          if (!playing) { dacStart(); playing = true; }
          if (millis() - lastPump > 40) { lvPump(); lastPump = millis(); }
          if (touchStop()) { stopped = true; break; }
          delay(1);
        }
        if (stopped) break;
        dacPush(in[i]);
      }
      if (!playing && dacBuffered() >= DAC_PREBUFFER) { dacStart(); playing = true; }
      if (remaining > 0) remaining -= n;
      if (stopped || touchStop()) { stopped = true; break; }
    }
    http.end();
    if (!playing && !stopped) { dacStart(); playing = true; }
    while (!stopped && dacBuffered() > 0) {      // let the last samples play out
      lvPump();
      if (touchStop()) { stopped = true; break; }
      delay(5);
    }
    dacStop();
    uint32_t expectedMs = (uint32_t)((uint64_t)received * 1000 / RATE);
    Serial.printf("say src=%sHz/%sch/%sbit/fmt%s out=%sHz tts=%s len=%d pcm=%u expected=%u ms elapsed=%u ms underruns=%u stopped=%d\n",
                  sourceRate.c_str(), sourceChannels.c_str(), sourceBits.c_str(), sourceFormat.c_str(),
                  sampleRate.c_str(), provider.c_str(), responseLength, received,
                  expectedMs, millis() - started, (unsigned)dacUnderruns, stopped);
    if (stopped) while (ts.touched()) { delay(10); lvPump(); }   // keep LVGL reading touch so the tap still reaches the button under it
    return true;
  }

  // Hold-to-talk: streams the recording to POST /api/device/talk (chunked raw PCM) WHILE the child speaks, so no
  // big buffer is needed. Returns {heard, say, needs_repeat}.
  bool talk(JsonDocument &out) override {
    ensureWifi();
    WiFiClient &c = client();
    // WiFiClient::setTimeout takes SECONDS on core 2.x; through the Client& base it would be Stream's milliseconds
    if (apiTls) tlsClient.setTimeout(60); else plainClient.setTimeout(60);
    if (!c.connect(apiHost.c_str(), apiPort)) { serverFailed(); return false; }
    c.printf("POST /api/device/talk HTTP/1.1\r\nHost: %s\r\nX-Device-Key: %s\r\nX-Student-Id: %s\r\n"
             "Content-Type: application/octet-stream\r\nX-Sample-Rate: %d\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n",
             apiHost.c_str(), DEVICE_KEY, studentId.c_str(), RATE);
    static int32_t raw[512];
    static int16_t pcm[512];
    i2s_start(I2S_NUM_1);
    size_t got;
    for (int i = 0; i < 4; i++) i2s_read(I2S_NUM_1, raw, sizeof(raw), &got, portMAX_DELAY);  // mic warm-up (~130 ms)
    float prevIn = 0, prevOut = 0;   // high-pass: removes the INMP441's DC offset
    uint32_t samples = 0;
    // Tap to talk, like a voice assistant: one tap starts listening; it stops by itself after the child stops speaking
    // (END_SILENCE_MS of quiet after speech), on a second tap, after NO_SPEECH_MS with no speech, or at MAX_TALK_SECONDS.
    // Holding the finger down also works (a hold never counts as the "second tap").
    const uint32_t END_SILENCE_MS = 900, NO_SPEECH_MS = 5000, MIN_TALK_MS = 600;
    uint32_t t0 = millis(), lastVoice = 0, releasedAt = 0;
    bool released = false, heardSpeech = false;
    float floorRms = 1e9f; int loudRun = 0, blocks = 0;
    while (samples < (uint32_t)MAX_TALK_SECONDS * RATE) {
      bool down = ts.touched();
      if (!down && !released) { released = true; releasedAt = millis(); }
      if (down && released && millis() - releasedAt > 150 && millis() - t0 > MIN_TALK_MS) break;   // second tap = stop
      if (heardSpeech && millis() - lastVoice > END_SILENCE_MS && !down) break;
      if (!heardSpeech && millis() - t0 > NO_SPEECH_MS) break;
      i2s_read(I2S_NUM_1, raw, sizeof(raw), &got, portMAX_DELAY);
      int n = got / 4;
      for (int i = 0; i < n; i++) {
        float x = (float)(raw[i] >> MIC_SHIFT);
        float y = x - prevIn + 0.995f * prevOut;
        prevIn = x; prevOut = y;
        pcm[i] = (int16_t)constrain((int)y, -32768, 32767);
      }
      // energy-based speech detection on this 32 ms block: noise floor from the quietest of the first blocks
      double e = 0; for (int i = 0; i < n; i++) e += (double)pcm[i] * pcm[i];
      float rms = n ? sqrtf(e / n) : 0;
      if (blocks++ < 8 && rms < floorRms) floorRms = rms;
      float thresh = max(700.0f, 3.0f * max(floorRms, 150.0f));
      if (rms > thresh) { if (++loudRun >= 2) { heardSpeech = true; lastVoice = millis(); } } else loudRun = 0;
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
    int contentLength = -1;
    while (c.connected() || c.available()) {             // headers
      String h = c.readStringUntil('\n');
      h.trim();
      if (!h.length()) break;
      h.toLowerCase();
      if (h.startsWith("transfer-encoding:") && h.indexOf("chunked") > 0) chunked = true;
      if (h.startsWith("content-length:")) contentLength = h.substring(15).toInt();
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
      // Read exactly Content-Length bytes (or until the server closes). Stream::readString() waits for its full timeout
      // (60 s here) even after the server has closed the socket: that was the one-minute pause after every Talk turn.
      uint32_t t0 = millis();
      while ((contentLength < 0 || (int)body.length() < contentLength) && millis() - t0 < 60000) {
        int a = c.available();
        if (a > 0) { while (a-- > 0) body += (char)c.read(); t0 = millis(); }
        else if (!c.connected()) break;
        else delay(1);
      }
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
  // Modem sleep (the ESP32 default) parks the radio between beacons: every round trip waited 100-300 ms (ping 141 ms avg,
  // 270 ms max), and one screen makes several requests. Always on costs ~80 mA more, fine on USB power.
  WiFi.setSleep(false);
  if (strlen(ROOT_CA)) tlsClient.setCACert(ROOT_CA); else tlsClient.setInsecure();
  String mac = WiFi.macAddress();
  mac.replace(":", "");
  studentId = "esp32-" + mac;
  ensureWifi();
  ui::begin(&board);          // boot screen -> Wi-Fi -> lessons -> Home (or the "can't connect" screen)
}

void loop() {
  // Serial test: send "kela:say" to speak a fixed Khmer sentence with touch cancel disabled (used to check playback speed).
  // Send "kela:beep" for a loud 1 kHz full-swing beep (1.5 s) on the same DAC: if this is silent, the fault is the speaker wiring.
  // Serial test commands are whole lines ("kela:say", "kela:mic", "kela:beep"). They used to be single letters, and a
  // stray "t" on the USB line (a PC program probing COM ports) made the board say the test sentence out of nowhere.
  static String cmd;
  while (Serial.available()) {
    char ch = (char)Serial.read();
    if (ch != '\n' && ch != '\r') { if (cmd.length() < 24) cmd += ch; continue; }
    String c = cmd; cmd = ""; c.trim();
    if (c == "kela:say") { speakIgnoreTouch = true; board.speak("ចូរបំពេញចំនួនដែលបាត់តាមលំនាំ"); speakIgnoreTouch = false; }
    if (c == "kela:mic") micProbe();
    if (c == "kela:beep") {
      dacFlush();
      dacStart();
      for (uint32_t i = 0; i < (uint32_t)RATE * 3 / 2; i++) {
        while (dacFree() == 0) delay(1);
        dacPush((i / (RATE / 2000)) & 1 ? 250 : 5);
      }
      while (dacBuffered() > 0) delay(5);
      dacStop();
      Serial.println("beep done");
    }
  }
  lvPump();
  ui::runPending();
  delay(5);
}
