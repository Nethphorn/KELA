// What the KELA screens need from the outside world. main.cpp implements it on the board (Wi-Fi + HTTPS to the KELA
// server, speaker, microphone, flash storage); sim/sim_main.cpp implements it on a desktop to render screenshots.
#pragma once
#include <ArduinoJson.h>
#include <string>
#include "lvgl.h"

struct KmItem {             // one Khmer text the server should draw (POST /api/device/km)
  const char *text;
  int w;                    // max line width, px
  int size;                 // font size, px
  int weight;               // 100-700
  const char *align;        // "left" | "center" | "right"
  int lines;                // max lines (extra text ends with "…")
};

class Backend {
 public:
  virtual ~Backend() {}
  virtual bool lessons(JsonDocument &out) = 0;                                  // GET  /api/device/lessons
  virtual bool questions(const char *lesson, const char *section, const char *topics, int difficulty,
                        const char *ids, const char *exclude, int n, JsonDocument &out) = 0; // GET /api/device/questions
  virtual bool answer(const char *qid, int selected, JsonDocument &out) = 0;    // POST /api/device/answer
  virtual bool hint(const char *qid, int level, JsonDocument &out) = 0;         // POST /api/device/hint
  // POST /api/device/km: fills out[0..n-1] with images made by kmParse(); free each with kmFree()
  virtual bool khmer(const KmItem *items, int n, lv_img_dsc_t **out) = 0;
  virtual bool speak(const char *text) = 0;  // plays server TTS; blocks, calling pump(); a tap on the screen stops it
  virtual bool talk(JsonDocument &out) = 0;  // records while the screen is held, sends it, returns {heard, say}
  virtual int32_t load(const char *key, int32_t def) = 0;  // small persistent counters (XP, stars...)
  virtual void save(const char *key, int32_t value) = 0;
  virtual std::string loadText(const char *key) = 0;
  virtual void saveText(const char *key, const std::string &value) = 0;
  virtual void pump() = 0;                   // run LVGL (ticks, timers, redraw) during blocking work
};

// "KM" reply -> LVGL 4-bit alpha images (one malloc per image: descriptor + pixels). Returns how many were parsed.
int kmParse(const uint8_t *buf, size_t len, lv_img_dsc_t **out, int max);
void kmFree(lv_img_dsc_t *img);
