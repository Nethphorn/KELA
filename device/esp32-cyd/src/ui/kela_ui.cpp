// KELA on a 320x240 screen, designed after the web app (index.html + styles.css).
//
//  ┌ topbar 34 ─ cat · KELA · គណិតវិទ្យា ──────────── 120 XP ┐   Home / Lessons / Practice / Progress
//  │ content 162                                               │
//  └ bottom nav 44 ─ ទំព័រដើម  មេរៀន  (mic)  ហាត់រៀន  សមិទ្ធផល ┘
//  Quiz, Result and Talk use the whole screen, like the web app's focused quiz and voice mode.
//
// Khmer text is always an image: fixed labels are compiled in (assets/km_labels.c), lesson titles, questions, hints
// and tutor replies are drawn by the server (Backend::khmer). LVGL recolours these 4-bit alpha images.
#include "kela_ui.h"

#include <algorithm>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <string>
#include <vector>

#include "../assets/kela_assets.h"

namespace ui {

// ------------------------------------------------------------------ design tokens (styles.css :root)
enum : uint32_t {
  PURPLE = 0x7555D9, PURPLE_DK = 0x4B33A8, LAV = 0xEEE9FF, LAV2 = 0xF7F4FF,
  YELLOW = 0xFFD76A, YELLOW_SOFT = 0xFFF5D6, YELLOW_INK = 0x7A5600, GOLD = 0xD9A21B,
  SKY_SOFT = 0xE6F6FD, MINT = 0xA8E6CF, MINT_SOFT = 0xE8F8F1, MINT_INK = 0x156B4B,
  CORAL = 0xFF9D91, CORAL_SOFT = 0xFFEDEA, CORAL_INK = 0xA3372A,
  CREAM = 0xFFFCF5, PAPER = 0xFFFFFF, INK = 0x2A2350, MUTED = 0x6B6585, RULE = 0xE8E1D3, RULE2 = 0xEFE9DC, DASH = 0xB9B0CF,
};
static inline lv_color_t C(uint32_t hex) { return lv_color_hex(hex); }

static const int W = 320, H = 240, TOP = 34, NAV = 44;

// ------------------------------------------------------------------ state
static Backend *be = nullptr;
static lv_obj_t *scr, *topbar, *content, *nav, *xpLabel;
static Page page = BOOT;
static std::vector<lv_img_dsc_t *> pageImgs;     // server-drawn Khmer for the current page, freed on page change
static lv_img_dsc_t *lessonTitle[8] = {};         // lesson titles (kept for the whole session)
static JsonDocument lessonsDoc, quizDoc;
static std::string quizLesson;
static int qi = 0, score = 0, hintLevel = 0;
static bool firstTry = true, answered = false;
static int quizResults[12];                       // per question: 0 not yet, 1 right first time, 2 wrong first
static lv_timer_t *animTimer = nullptr;
static bool busy = false;
static int selectedCourse = -1, flowCourse = -1, flowSection = -1, flowStage = 0;
static int practiceDifficulty = 0, flowPracticeScore = 0, flowPracticeTotal = 0, flowChallengeScore = 0, flowChallengeTotal = 0;
static bool flowPracticeDone = false, flowChallengeDone = false;
static JsonDocument exampleDoc;
static std::string exampleQuestionId;
static std::vector<std::string> missedIds;
static std::vector<std::string> flowPracticeIds;
static std::string sessionSection, sessionTopics, sessionIds, sessionExclude;
static int sessionDifficulty = 0, sessionCount = 8;

enum SessionKind { SESSION_GENERAL, SESSION_TOPIC, SESSION_MISSED, SESSION_LESSON_PRACTICE, SESSION_LESSON_CHALLENGE };
static SessionKind sessionKind = SESSION_GENERAL;

struct PracticeTarget {
  int course;
  std::string topics;
  std::string titleKm;
  std::string titleEn;
};
static std::vector<PracticeTarget> practiceTargets;

enum Action {
  A_NONE, A_START_QUIZ, A_ANSWER, A_HINT, A_LISTEN, A_NEXT, A_TALK, A_RETRY, A_GO, A_DROP_SHEET,
  A_OPEN_COURSE, A_OPEN_SECTION, A_LESSON_BACK, A_LESSON_NEXT, A_START_LESSON_PRACTICE,
  A_START_LESSON_CHALLENGE, A_START_TOPIC, A_RETRY_MISSED, A_SET_DIFFICULTY, A_RESTART, A_SAY
};
static Action pending = A_NONE;
static int pendingArg = 0;
static std::string pendingStr;

static void queue(Action a, int arg = 0, const char *s = nullptr) {
  if (busy) return;
  pending = a; pendingArg = arg; pendingStr = s ? s : "";
}

// ------------------------------------------------------------------ small builders
static lv_obj_t *rect(lv_obj_t *p, int x, int y, int w, int h, uint32_t bg, int radius = 0) {
  lv_obj_t *o = lv_obj_create(p);
  lv_obj_remove_style_all(o);
  lv_obj_clear_flag(o, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_set_pos(o, x, y);
  lv_obj_set_size(o, w, h);
  lv_obj_set_style_bg_color(o, C(bg), 0);
  lv_obj_set_style_bg_opa(o, LV_OPA_COVER, 0);
  lv_obj_set_style_radius(o, radius, 0);
  return o;
}
static lv_obj_t *frame(lv_obj_t *p, int x, int y, int w, int h) {  // invisible container
  lv_obj_t *o = rect(p, x, y, w, h, CREAM);
  lv_obj_set_style_bg_opa(o, LV_OPA_TRANSP, 0);
  return o;
}
static void border(lv_obj_t *o, uint32_t col, int width = 2) {
  lv_obj_set_style_border_color(o, C(col), 0);
  lv_obj_set_style_border_width(o, width, 0);
  lv_obj_set_style_border_opa(o, LV_OPA_COVER, 0);
}
static lv_obj_t *img(lv_obj_t *p, const lv_img_dsc_t *src, uint32_t col = INK) {
  lv_obj_t *o = lv_img_create(p);
  lv_img_set_src(o, src);
  if (src->header.cf == LV_IMG_CF_ALPHA_4BIT) {  // alpha-only image: the recolour IS its colour (LVGL 8 needs the opa too)
    lv_obj_set_style_img_recolor(o, C(col), 0);
    lv_obj_set_style_img_recolor_opa(o, LV_OPA_COVER, 0);
  }
  return o;
}
static lv_obj_t *text(lv_obj_t *p, const char *s, const lv_font_t *f, uint32_t col = INK) {
  lv_obj_t *o = lv_label_create(p);
  lv_label_set_text(o, s);
  lv_obj_set_style_text_font(o, f, 0);
  lv_obj_set_style_text_color(o, C(col), 0);
  return o;
}
static void oneLine(lv_obj_t *label, int w) {  // single line, cut with "..." (LVGL needs a fixed height for that)
  lv_obj_set_size(label, w, lv_font_get_line_height(lv_obj_get_style_text_font(label, 0)));
  lv_label_set_long_mode(label, LV_LABEL_LONG_DOT);
}
// KELA cheers: the happy cat bounces twice (web @keyframes k-bounce)
static void bounce(lv_obj_t *o) {
  lv_anim_t a; lv_anim_init(&a);
  lv_anim_set_var(&a, o);
  lv_anim_set_exec_cb(&a, [](void *ob, int32_t v) { lv_obj_set_style_translate_y((lv_obj_t *)ob, v, 0); });
  lv_anim_set_values(&a, 0, -8);
  lv_anim_set_time(&a, 220);
  lv_anim_set_playback_time(&a, 260);
  lv_anim_set_repeat_count(&a, 2);
  lv_anim_set_path_cb(&a, lv_anim_path_ease_out);
  lv_anim_start(&a);
}
static void onClick(lv_obj_t *o, lv_event_cb_t cb, void *data = nullptr) {
  lv_obj_add_flag(o, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_add_event_cb(o, cb, LV_EVENT_CLICKED, data);
}
// Kbach motif strip (web .kbach): the 32x14 tile repeats across the width.
static lv_obj_t *kbach(lv_obj_t *p, int x, int y, int w) {
  lv_obj_t *o = img(p, &kbach_tile);
  lv_obj_set_pos(o, x, y);
  lv_obj_set_size(o, w, 14);
  return o;
}

// A chunky card on a hard shadow (web: border 2px ink + box-shadow 0 4px 0 ink). It sinks when pressed.
// The shadow object is kept in the face's user_data so states can recolour it.
static lv_obj_t *chunky(lv_obj_t *p, int x, int y, int w, int h, uint32_t face, uint32_t edge, int sh, int radius, uint32_t line = INK) {
  lv_obj_t *s = rect(p, x, y + sh, w, h, edge, radius);
  lv_obj_t *f = rect(p, x, y, w, h, face, radius);
  if (line) border(f, line);
  lv_obj_set_user_data(f, s);
  lv_obj_set_style_translate_y(f, sh - 1, LV_STATE_PRESSED);
  return f;
}
static void chunkyColors(lv_obj_t *f, uint32_t face, uint32_t edge, uint32_t line) {
  lv_obj_set_style_bg_color(f, C(face), 0);
  lv_obj_set_style_border_color(f, C(line), 0);
  lv_obj_set_style_bg_color((lv_obj_t *)lv_obj_get_user_data(f), C(edge), 0);
}

// Primary button: purple, white Khmer label, purple-dark shadow (web .btn-primary)
static lv_obj_t *primaryBtn(lv_obj_t *p, int x, int y, int w, const lv_img_dsc_t *label, const lv_img_dsc_t *icon = nullptr) {
  lv_obj_t *b = chunky(p, x, y, w, 34, PURPLE, PURPLE_DK, 3, 10, 0);
  lv_obj_t *row = frame(b, 0, 0, w, 34);
  lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
  lv_obj_set_flex_align(row, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
  lv_obj_set_style_pad_column(row, 6, 0);
  lv_obj_clear_flag(row, LV_OBJ_FLAG_CLICKABLE);
  img(row, label, PAPER);
  if (icon) img(row, icon, PAPER);
  return b;
}
// Line button: transparent with a 2px ink outline (web .btn-line)
static lv_obj_t *lineBtn(lv_obj_t *p, int x, int y, int w, const lv_img_dsc_t *label, const lv_img_dsc_t *icon = nullptr) {
  lv_obj_t *b = rect(p, x, y, w, 34, PAPER, 10);
  border(b, INK);
  lv_obj_set_style_translate_y(b, 2, LV_STATE_PRESSED);
  lv_obj_set_flex_flow(b, LV_FLEX_FLOW_ROW);
  lv_obj_set_flex_align(b, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
  lv_obj_set_style_pad_column(b, 6, 0);
  if (icon) img(b, icon, INK);
  img(b, label, INK);
  return b;
}
// Round icon button (web .icon-btn)
static lv_obj_t *iconBtn(lv_obj_t *p, int x, int y, const lv_img_dsc_t *icon, uint32_t bg = PAPER, uint32_t line = RULE) {
  lv_obj_t *b = rect(p, x, y, 28, 28, bg, LV_RADIUS_CIRCLE);
  border(b, line);
  lv_obj_t *i = img(b, icon, INK);
  lv_obj_center(i);
  lv_obj_set_style_translate_y(b, 2, LV_STATE_PRESSED);
  return b;
}

static void freePageImages() {
  for (auto *d : pageImgs) kmFree(d);
  pageImgs.clear();
}
// Ask the server to draw Khmer text; the images live until the page changes.
static bool khmer(const KmItem *items, int n, lv_img_dsc_t **out) {
  for (int i = 0; i < n; i++) out[i] = nullptr;
  if (!be->khmer(items, n, out)) return false;
  for (int i = 0; i < n; i++) if (out[i]) pageImgs.push_back(out[i]);
  return true;
}

static lv_obj_t *sheet = nullptr, *hintPanel = nullptr;  // quiz overlays (children of content)
static lv_timer_t *sheetTimer = nullptr;
static void stopAnim() {
  if (animTimer) { lv_timer_del(animTimer); animTimer = nullptr; }
  if (sheetTimer) { lv_timer_del(sheetTimer); sheetTimer = nullptr; }
}
static void clearContent(bool full) {
  stopAnim();
  lv_anim_del_all();
  lv_obj_clean(content);
  sheet = hintPanel = nullptr;
  freePageImages();
  if (full) {
    lv_obj_add_flag(topbar, LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_flag(nav, LV_OBJ_FLAG_HIDDEN);
    lv_obj_set_pos(content, 0, 0);
    lv_obj_set_size(content, W, H);
  } else {
    lv_obj_clear_flag(topbar, LV_OBJ_FLAG_HIDDEN);
    lv_obj_clear_flag(nav, LV_OBJ_FLAG_HIDDEN);
    lv_obj_set_pos(content, 0, TOP);
    lv_obj_set_size(content, W, H - TOP - NAV);
  }
}

// ------------------------------------------------------------------ progress (stored on the board)
static int32_t xp() { return be->load("xp", 0); }
static int sectionStars(int lesson, const char *section) {
  char k[16]; snprintf(k, sizeof k, "st%d_%s", lesson, section);
  return be->load(k, 0);
}
static int sectionBestPct(int lesson, const char *section) {
  char k[16]; snprintf(k, sizeof k, "bp%d_%s", lesson, section);
  return be->load(k, -1);
}
static void refreshXp() {
  if (xpLabel) { lv_label_set_text_fmt(xpLabel, "%ld", (long)xp()); lv_obj_align(xpLabel, LV_ALIGN_RIGHT_MID, -(14 + (int)km_xp_unit.header.w), 0); }
}
static int starsFor(int pct, int pass) { return pct < pass ? 0 : pct == 100 ? 3 : pct >= 80 ? 2 : 1; }
static int lessonCount() { return (int)lessonsDoc.as<JsonArray>().size(); }
static JsonObject courseAt(int i) { return lessonsDoc[i].as<JsonObject>(); }
static JsonObject sectionAt(int course, int section) { return lessonsDoc[course]["sections"][section].as<JsonObject>(); }
static int sectionCount(int course) { return (int)lessonsDoc[course]["sections"].as<JsonArray>().size(); }
static int nextSectionIndex(int course) {
  for (int s = 0; s < sectionCount(course); s++) {
    JsonObject sec = sectionAt(course, s);
    if (sectionBestPct(lessonsDoc[course]["id"].as<int>(), sec["id"] | "") < 60) return s;
  }
  return 0;
}
static int nextLessonIndex() {
  for (int i = 0; i < lessonCount(); i++) {
    bool complete = sectionCount(i) > 0;
    for (int s = 0; s < sectionCount(i); s++) {
      JsonObject sec = sectionAt(i, s);
      if (sectionBestPct(lessonsDoc[i]["id"].as<int>(), sec["id"] | "") < 60) complete = false;
    }
    if (!complete) return i;
  }
  return 0;
}

static void loadMissed() {
  missedIds.clear();
  std::string saved = be->loadText("missed");
  size_t start = 0;
  while (start < saved.size()) {
    size_t end = saved.find(',', start);
    std::string id = saved.substr(start, end == std::string::npos ? std::string::npos : end - start);
    if (!id.empty()) missedIds.push_back(id);
    if (end == std::string::npos) break;
    start = end + 1;
  }
}
static void saveMissed() {
  std::string saved;
  for (const auto &id : missedIds) {
    if (!saved.empty()) saved += ',';
    saved += id;
  }
  be->saveText("missed", saved);
}
static void markMissed(const char *id, bool missed) {
  if (!id || !*id) return;
  missedIds.erase(std::remove(missedIds.begin(), missedIds.end(), id), missedIds.end());
  if (missed) {
    missedIds.push_back(id);
    if (missedIds.size() > 24) missedIds.erase(missedIds.begin());
  }
  saveMissed();
}

// ------------------------------------------------------------------ shell: topbar + bottom nav
static void navClick(lv_event_t *e) { queue(A_GO, (int)(intptr_t)lv_event_get_user_data(e)); }
static void talkPress(lv_event_t *e) { queue(A_GO, TALK); }

static void buildShell() {
  scr = lv_scr_act();
  lv_obj_set_style_bg_color(scr, C(CREAM), 0);
  lv_obj_set_style_bg_opa(scr, LV_OPA_COVER, 0);
  lv_obj_clear_flag(scr, LV_OBJ_FLAG_SCROLLABLE);

  content = frame(scr, 0, TOP, W, H - TOP - NAV);

  topbar = rect(scr, 0, 0, W, TOP, CREAM);
  lv_obj_set_style_border_side(topbar, LV_BORDER_SIDE_BOTTOM, 0);
  border(topbar, RULE, 1);
  lv_obj_t *cat = img(topbar, &kela_happy_28);
  lv_obj_set_pos(cat, 8, 3);
  lv_obj_t *brand = img(topbar, &km_brand, PURPLE_DK);
  lv_obj_set_pos(brand, 40, 4);
  lv_obj_t *sub = img(topbar, &km_brand_sub, MUTED);
  lv_obj_set_pos(sub, 40 + km_brand.header.w + 8, 6);
  lv_obj_t *xpUnit = img(topbar, &km_xp_unit, MUTED);
  lv_obj_align(xpUnit, LV_ALIGN_RIGHT_MID, -10, 0);
  xpLabel = text(topbar, "0", &nunito_800_14, INK);
  lv_obj_align(xpLabel, LV_ALIGN_RIGHT_MID, -(14 + (int)km_xp_unit.header.w), 0);

  nav = rect(scr, 0, H - NAV, W, NAV, CREAM);
  lv_obj_set_style_border_side(nav, LV_BORDER_SIDE_TOP, 0);
  border(nav, RULE, 1);
  lv_obj_add_flag(nav, LV_OBJ_FLAG_OVERFLOW_VISIBLE);
  struct Slot { Page p; const lv_img_dsc_t *icon, *label; };
  const Slot slots[5] = {{HOME, &ic_home_18, &km_nav_home}, {LEARN, &ic_book_18, &km_nav_learn}, {TALK, nullptr, &km_nav_talk},
                         {PRACTICE, &ic_pencil_18, &km_nav_practice}, {PROGRESS, &ic_chart_18, &km_nav_progress}};
  for (int i = 0; i < 5; i++) {
    lv_obj_t *s = frame(nav, i * 64, 0, 64, NAV);
    lv_obj_set_user_data(s, (void *)(intptr_t)slots[i].p);
    if (slots[i].p == TALK) {  // raised purple mic (web .bn-talk)
      lv_obj_add_flag(s, LV_OBJ_FLAG_OVERFLOW_VISIBLE);
      lv_obj_t *b = rect(s, 11, -16, 42, 42, PURPLE, LV_RADIUS_CIRCLE);
      border(b, INK, 3);
      lv_obj_t *m = img(b, &ic_mic_20, PAPER);
      lv_obj_center(m);
      lv_obj_add_flag(b, LV_OBJ_FLAG_EVENT_BUBBLE);
      onClick(s, talkPress);
      continue;
    }
    lv_obj_t *pill = rect(s, 3, 3, 58, NAV - 6, YELLOW_SOFT, 10);
    lv_obj_add_flag(pill, LV_OBJ_FLAG_HIDDEN);
    lv_obj_t *ic = img(s, slots[i].icon, MUTED);
    lv_obj_align(ic, LV_ALIGN_CENTER, 0, 0);
    onClick(s, navClick, (void *)(intptr_t)slots[i].p);
  }
}
static void setNavActive(Page p) {
  for (uint32_t i = 0; i < lv_obj_get_child_cnt(nav); i++) {
    lv_obj_t *s = lv_obj_get_child(nav, i);
    if ((Page)(intptr_t)lv_obj_get_user_data(s) == TALK) continue;
    bool on = (Page)(intptr_t)lv_obj_get_user_data(s) == p;
    lv_obj_t *pill = lv_obj_get_child(s, 0);
    if (on) lv_obj_clear_flag(pill, LV_OBJ_FLAG_HIDDEN); else lv_obj_add_flag(pill, LV_OBJ_FLAG_HIDDEN);
    lv_obj_set_style_img_recolor(lv_obj_get_child(s, 1), C(on ? INK : MUTED), 0);
  }
}

// ------------------------------------------------------------------ boot / error
static void buildBoot(const lv_img_dsc_t *status) {
  clearContent(true);
  lv_obj_t *cat = img(content, &kela_happy_92);
  lv_obj_align(cat, LV_ALIGN_CENTER, 0, -40);
  lv_obj_t *t = img(content, &km_brand_big, PURPLE_DK);
  lv_obj_align(t, LV_ALIGN_CENTER, 0, 24);
  lv_obj_t *s = img(content, status, MUTED);
  lv_obj_align(s, LV_ALIGN_CENTER, 0, 58);
  kbach(content, 96, 210, 128);
}
static void retryClick(lv_event_t *) { queue(A_RETRY); }
static void buildError() {
  clearContent(true);
  lv_obj_t *cat = img(content, &kela_oops_48);
  lv_obj_align(cat, LV_ALIGN_CENTER, -24, -58);
  lv_obj_t *wifi = img(content, &ic_wifi_off_28, CORAL_INK);
  lv_obj_align(wifi, LV_ALIGN_CENTER, 28, -58);
  lv_obj_t *msg = img(content, &km_err_net, CORAL_INK);
  lv_obj_align(msg, LV_ALIGN_CENTER, 0, -8);
  lv_obj_t *b = primaryBtn(content, 90, 150, 140, &km_err_tap, &ic_refresh_14);
  onClick(b, retryClick);
  onClick(content, retryClick);
}

// ------------------------------------------------------------------ home (web .welcome + .continue)
static void openCourseClick(lv_event_t *e) { queue(A_OPEN_COURSE, (int)(intptr_t)lv_event_get_user_data(e)); }
static void openSectionClick(lv_event_t *e) { queue(A_OPEN_SECTION, (int)(intptr_t)lv_event_get_user_data(e)); }
static void topicPracticeClick(lv_event_t *e) { queue(A_START_TOPIC, (int)(intptr_t)lv_event_get_user_data(e)); }
static void retryMissedClick(lv_event_t *) { queue(A_RETRY_MISSED); }
static void difficultyClick(lv_event_t *e) { queue(A_SET_DIFFICULTY, (int)(intptr_t)lv_event_get_user_data(e)); }
static void backCoursesClick(lv_event_t *) { queue(A_OPEN_COURSE, -1); }
static void lessonBackClick(lv_event_t *) { queue(A_LESSON_BACK); }
static void lessonNextClick(lv_event_t *) { queue(A_LESSON_NEXT); }
static void lessonPracticeClick(lv_event_t *) { queue(A_START_LESSON_PRACTICE); }
static void lessonChallengeClick(lv_event_t *) { queue(A_START_LESSON_CHALLENGE); }
static void restartClick(lv_event_t *) { queue(A_RESTART); }
static void sayClick(lv_event_t *e) { queue(A_SAY, 0, (const char *)lv_event_get_user_data(e)); }
static char lessonIds[8][6];
static const char *lessonIdStr(int i) {
  snprintf(lessonIds[i], sizeof lessonIds[i], "%d", lessonsDoc[i]["id"].as<int>());
  return lessonIds[i];
}
static void starRow(lv_obj_t *p, int x, int y, int n) {
  for (int i = 0; i < 3; i++) {
    lv_obj_t *s = img(p, &ic_star_14, i < n ? GOLD : RULE);
    lv_obj_set_pos(s, x + i * 15, y);
  }
}

static void buildHome() {
  clearContent(false);
  setNavActive(HOME);
  lv_obj_t *hello = img(content, &km_hello, INK);
  lv_obj_set_pos(hello, 14, 0);
  lv_obj_t *lead = img(content, &km_lead, MUTED);
  lv_obj_set_pos(lead, 14, 40);
  // KELA says hi (web .say bubble + mascot)
  lv_obj_t *bubble = rect(content, 196, 4, 0, 0, PAPER, 10);
  lv_obj_set_size(bubble, LV_SIZE_CONTENT, LV_SIZE_CONTENT);
  lv_obj_set_style_pad_hor(bubble, 7, 0);
  lv_obj_set_style_pad_ver(bubble, 1, 0);
  border(bubble, INK);
  img(bubble, &km_bubble_home, INK);
  lv_obj_set_pos(bubble, 186, 2);
  lv_obj_t *cat = img(content, &kela_happy_48);
  lv_obj_set_pos(cat, 262, 30);
  kbach(content, 14, 66, 224);

  // continue card: lavender band across the screen
  int li = nextLessonIndex();
  lv_obj_t *band = rect(content, 0, 84, W, 78, LAV);
  lv_obj_t *kick = img(band, &km_continue, PURPLE_DK);
  lv_obj_set_pos(kick, 14, 4);
  if (li < lessonCount() && lessonTitle[li]) {
    lv_obj_t *title = img(band, lessonTitle[li], INK);
    lv_obj_set_pos(title, 14, 22);
  }
  char en[48];
  int id = lessonsDoc[li]["id"].as<int>();
  int done = 0;
  for (int s = 0; s < sectionCount(li); s++) {
    JsonObject sec = sectionAt(li, s);
    if (sectionBestPct(id, sec["id"] | "") >= 60) done++;
  }
  snprintf(en, sizeof en, "%d/%d", done, sectionCount(li));
  lv_obj_t *t = text(band, en, &nunito_700_12, MUTED);
  lv_obj_set_pos(t, 14, 50);
  lv_obj_update_layout(t);
  lv_obj_t *tu = img(band, &km_sections_done, MUTED);
  lv_obj_align_to(tu, t, LV_ALIGN_OUT_RIGHT_MID, 5, 0);
  int earned = 0;
  for (int s = 0; s < sectionCount(li); s++) {
    JsonObject sec = sectionAt(li, s);
    earned += sectionStars(id, sec["id"] | "");
  }
  starRow(band, 168, 49, std::min(earned, 3));
  lv_obj_t *go = primaryBtn(band, 214, 20, 94, &km_btn_start, &ic_next_14);
  onClick(go, openCourseClick, (void *)(intptr_t)li);
}

// ------------------------------------------------------------------ lessons (web .lessons rows)
static void buildLearn() {
  clearContent(false);
  setNavActive(LEARN);
  lv_obj_t *list = frame(content, 0, 32, W, 130);
  lv_obj_set_style_border_side(list, LV_BORDER_SIDE_TOP, 0);
  border(list, INK, 2);
  lv_obj_set_flex_flow(list, LV_FLEX_FLOW_COLUMN);
  lv_obj_add_flag(list, LV_OBJ_FLAG_SCROLLABLE);
  int next = nextLessonIndex();
  if (selectedCourse < 0) {
    lv_obj_t *h = img(content, &km_learn_title, INK);
    lv_obj_set_pos(h, 14, 0);
    lv_obj_t *lead = img(content, &km_learn_lead, MUTED);
    lv_obj_set_pos(lead, 132, 7);
    for (int i = 0; i < lessonCount(); i++) {
      int id = lessonsDoc[i]["id"].as<int>(), done = 0;
      for (int s = 0; s < sectionCount(i); s++) {
        JsonObject sec = sectionAt(i, s);
        if (sectionBestPct(id, sec["id"] | "") >= 60) done++;
      }
      lv_obj_t *row = frame(list, 0, 0, W, 42);
      lv_obj_set_style_border_side(row, LV_BORDER_SIDE_BOTTOM, 0);
      border(row, RULE, 1);
      uint32_t fill = done == sectionCount(i) ? MINT : i == next ? PURPLE : CREAM;
      lv_obj_t *n = rect(row, 12, 6, 30, 30, fill, LV_RADIUS_CIRCLE);
      border(n, done || i == next ? INK : DASH, 2);
      char num[4]; snprintf(num, sizeof num, "%d", id);
      lv_obj_t *nl = text(n, num, &nunito_900_16, i == next && !done ? PAPER : done ? INK : MUTED);
      lv_obj_center(nl);
      if (lessonTitle[i]) { lv_obj_t *t = img(row, lessonTitle[i], INK); lv_obj_set_pos(t, 52, 0); }
      char progress[24]; snprintf(progress, sizeof progress, "%d/%d", done, sectionCount(i));
      lv_obj_t *en = text(row, progress, &nunito_700_12, MUTED);
      lv_obj_set_pos(en, 52, 25);
      lv_obj_update_layout(en);
      lv_obj_t *enu = img(row, &km_sections_unit, MUTED);
      lv_obj_align_to(enu, en, LV_ALIGN_OUT_RIGHT_MID, 5, 0);
      if (done == sectionCount(i)) starRow(row, 262, 14, 3);
      else { lv_obj_t *s = img(row, i == next ? &km_st_next : &km_st_new, i == next ? PURPLE_DK : MUTED); lv_obj_align(s, LV_ALIGN_RIGHT_MID, -12, 0); }
      onClick(row, openCourseClick, (void *)(intptr_t)i);
    }
    return;
  }

  lv_obj_t *back = iconBtn(content, 2, 0, &ic_back_16);
  onClick(back, backCoursesClick);
  if (lessonTitle[selectedCourse]) {
    lv_obj_t *h = img(content, lessonTitle[selectedCourse], INK);
    lv_obj_set_pos(h, 38, 4);
  }
  JsonArray secs = lessonsDoc[selectedCourse]["sections"].as<JsonArray>();
  int count = sectionCount(selectedCourse);
  if (count > 8) count = 8;
  int nextSection = nextSectionIndex(selectedCourse);
  KmItem items[8]; lv_img_dsc_t *titles[8] = {};
  for (int i = 0; i < count; i++) {
    JsonObject sec = secs[i];
    items[i] = {sec["title_km"] | "", 200, 14, 600, "left", 1};
  }
  khmer(items, count, titles);
  for (int i = 0; i < count; i++) {
    JsonObject sec = secs[i];
    int id = lessonsDoc[selectedCourse]["id"].as<int>();
    int st = sectionStars(id, sec["id"] | ""), pct = sectionBestPct(id, sec["id"] | "");
    lv_obj_t *row = frame(list, 0, 0, W, 42);
    lv_obj_set_style_border_side(row, LV_BORDER_SIDE_BOTTOM, 0);
    border(row, RULE, 1);
    uint32_t fill = pct >= 60 ? MINT : i == nextSection ? PURPLE : CREAM;
    lv_obj_t *n = rect(row, 10, 6, 30, 30, fill, LV_RADIUS_CIRCLE);
    border(n, pct >= 60 || i == nextSection ? INK : DASH, 2);
    char num[4]; snprintf(num, sizeof num, "%d", i + 1);
    lv_obj_t *nl = text(n, num, &nunito_900_16, pct < 0 && i == nextSection ? PAPER : INK);
    lv_obj_center(nl);
    if (titles[i]) { lv_obj_t *t = img(row, titles[i], INK); lv_obj_set_pos(t, 50, 0); }
    if (st) starRow(row, 262, 14, st);
    else {
      char qCount[12]; snprintf(qCount, sizeof qCount, "%d", sec["questions"] | 0);
      lv_obj_t *qUnit = img(row, &km_questions, MUTED);
      lv_obj_align(qUnit, LV_ALIGN_RIGHT_MID, -10, 0);
      lv_obj_t *countLabel = text(row, qCount, &nunito_800_14, MUTED);
      lv_obj_align(countLabel, LV_ALIGN_RIGHT_MID, -(14 + (int)km_questions.header.w), 0);
    }
    onClick(row, openSectionClick, (void *)(intptr_t)i);
  }
}

// ------------------------------------------------------------------ practice (web: mixed practice)
static void buildPractice() {
  clearContent(false);
  setNavActive(PRACTICE);
  lv_obj_t *h = img(content, &km_practice_title, INK);
  lv_obj_set_pos(h, 12, 0);
  if (!missedIds.empty()) {
    lv_obj_t *retry = lineBtn(content, 178, 0, 132, &km_missed_title, &ic_refresh_14);
    lv_obj_set_height(retry, 26);
    onClick(retry, retryMissedClick);
    lv_obj_t *n = text(retry, std::to_string(missedIds.size()).c_str(), &nunito_800_14, INK);
    lv_obj_align(n, LV_ALIGN_RIGHT_MID, -8, 0);
  }
  const lv_img_dsc_t *levels[4] = {&km_lvl_all, &km_lvl_easy, &km_lvl_med, &km_lvl_hard};
  // one joined 4-part bar: same place on every visit, 74x26 touch targets, selected part filled purple
  lv_obj_t *seg = rect(content, 10, 30, 300, 30, PAPER, 10);
  border(seg, INK, 2);
  lv_obj_set_style_pad_all(seg, 0, 0);
  for (int i = 0; i < 4; i++) {
    bool on = practiceDifficulty == i;
    lv_obj_t *b = rect(seg, i * 74, 0, 74, 26, on ? PURPLE : PAPER, 8);
    lv_obj_set_style_border_width(b, 0, 0);
    lv_obj_t *label = img(b, levels[i], on ? PAPER : INK);
    lv_obj_center(label);
    onClick(b, difficultyClick, (void *)(intptr_t)i);
  }
  lv_obj_t *list = frame(content, 0, 66, W, 96);
  lv_obj_set_style_border_side(list, LV_BORDER_SIDE_TOP, 0);
  border(list, RULE, 1);
  lv_obj_set_flex_flow(list, LV_FLEX_FLOW_COLUMN);
  lv_obj_add_flag(list, LV_OBJ_FLAG_SCROLLABLE);

  practiceTargets.clear();
  practiceTargets.push_back({-1, "", "ហាត់ចម្រុះគ្រប់ប្រធានបទ", "Mixed practice · all topics"});
  for (int c = 0; c < lessonCount(); c++) {
    JsonArray objectives = lessonsDoc[c]["objectives"].as<JsonArray>();
    for (JsonObject obj : objectives) {
      PracticeTarget target;
      target.course = lessonsDoc[c]["id"].as<int>();
      target.titleKm = obj["title_km"] | "";
      target.titleEn = obj["title_en"] | "";
      for (JsonVariant topic : obj["topics"].as<JsonArray>()) {
        if (!target.topics.empty()) target.topics += ',';
        target.topics += topic.as<const char *>();
      }
      if (!target.topics.empty()) practiceTargets.push_back(target);
    }
  }
  std::vector<lv_obj_t *> rows;
  for (size_t i = 0; i < practiceTargets.size(); i++) {
    lv_obj_t *row = frame(list, 0, 0, W, 38);
    lv_obj_set_style_border_side(row, LV_BORDER_SIDE_BOTTOM, 0);
    border(row, RULE, 1);
    onClick(row, topicPracticeClick, (void *)(intptr_t)i);
    rows.push_back(row);
  }
  for (size_t base = 0; base < practiceTargets.size(); base += 8) {
    int n = (int)std::min<size_t>(8, practiceTargets.size() - base);
    KmItem items[8]; lv_img_dsc_t *images[8] = {};
    for (int i = 0; i < n; i++) items[i] = {practiceTargets[base + i].titleKm.c_str(), 280, 14, 600, "left", 1};
    khmer(items, n, images);
    for (int i = 0; i < n; i++) if (images[i]) {
      lv_obj_t *title = img(rows[base + i], images[i], INK);
      lv_obj_align(title, LV_ALIGN_LEFT_MID, 10, 0);
    }
  }
}

// ------------------------------------------------------------------ progress (web .figures + .bars)
static void buildProgress() {
  clearContent(false);
  setNavActive(PROGRESS);
  lv_obj_t *h = img(content, &km_progress_title, INK);
  lv_obj_set_pos(h, 14, 0);
  int32_t ans = be->load("ans", 0), cor = be->load("cor", 0), st = 0;
  for (int i = 0; i < lessonCount(); i++) {
    int id = lessonsDoc[i]["id"].as<int>();
    for (int s = 0; s < sectionCount(i); s++) {
      JsonObject sec = sectionAt(i, s);
      st += sectionStars(id, sec["id"] | "");
    }
  }
  char v[3][16];
  snprintf(v[0], 16, "%ld", (long)xp()); snprintf(v[1], 16, "%ld", (long)ans); snprintf(v[2], 16, "%ld", (long)st);
  const lv_img_dsc_t *labels[3] = {nullptr, &km_fig_answered, &km_fig_stars};
  for (int i = 0; i < 3; i++) {
    lv_obj_t *f = frame(content, 14 + i * 102, 30, 96, 50);
    if (i) { lv_obj_set_style_border_side(f, LV_BORDER_SIDE_LEFT, 0); border(f, RULE, 1); }
    lv_obj_t *b = text(f, v[i], &nunito_900_28, PURPLE_DK);
    lv_obj_set_pos(b, i ? 10 : 0, 0);
    if (labels[i]) { lv_obj_t *l = img(f, labels[i], MUTED); lv_obj_set_pos(l, i ? 10 : 0, 32); }
    else { lv_obj_t *l = img(f, &km_xp_unit, MUTED); lv_obj_set_pos(l, 0, 32); }
  }
  (void)cor;
  for (int i = 0; i < lessonCount(); i++) {
    int id = lessonsDoc[i]["id"].as<int>(), pctTotal = 0, pctCount = 0;
    for (int s = 0; s < sectionCount(i); s++) {
      JsonObject sec = sectionAt(i, s);
      int p = sectionBestPct(id, sec["id"] | "");
      if (p >= 0) { pctTotal += p; pctCount++; }
    }
    int pct = pctCount ? pctTotal / pctCount : -1;
    int y = 84 + i * 26;
    char num[4]; snprintf(num, sizeof num, "%d", id);
    lv_obj_t *n = rect(content, 14, y + 3, 18, 18, pct >= 0 ? MINT : CREAM, LV_RADIUS_CIRCLE);
    border(n, pct >= 0 ? INK : DASH, 2);
    lv_obj_t *nl = text(n, num, &nunito_700_12, INK); lv_obj_center(nl);
    if (lessonTitle[i]) { lv_obj_t *t = img(content, lessonTitle[i], INK); lv_obj_set_pos(t, 38, y); }
    lv_obj_t *bar = lv_bar_create(content);
    lv_obj_remove_style_all(bar);
    lv_obj_set_pos(bar, 172, y + 7);
    lv_obj_set_size(bar, 96, 10);
    lv_obj_set_style_bg_color(bar, C(RULE2), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(bar, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_radius(bar, 5, LV_PART_MAIN);
    lv_obj_set_style_bg_color(bar, C(pct >= 60 ? MINT_INK : PURPLE), LV_PART_INDICATOR);
    lv_obj_set_style_bg_opa(bar, LV_OPA_COVER, LV_PART_INDICATOR);
    lv_obj_set_style_radius(bar, 5, LV_PART_INDICATOR);
    lv_bar_set_value(bar, pct < 0 ? 0 : pct, LV_ANIM_OFF);
    char p[8]; snprintf(p, sizeof p, pct < 0 ? "-" : "%d%%", pct);
    lv_obj_t *pl = text(content, p, &nunito_800_14, INK);
    lv_obj_align(pl, LV_ALIGN_TOP_RIGHT, -12, y + 2);
  }
}

// ------------------------------------------------------------------ quiz (web .quiz-head, .question, .options)
static lv_obj_t *optFace[4], *dots[12];
static void optClick(lv_event_t *e) { queue(A_ANSWER, (int)(intptr_t)lv_event_get_user_data(e)); }
static void closeQuiz(lv_event_t *) { queue(A_GO, HOME); }
static void listenClick(lv_event_t *) { queue(A_LISTEN); }
static void hintClick(lv_event_t *) { queue(A_HINT); }
static void nextClick(lv_event_t *) { queue(A_NEXT); }

static void paintDots() {
  int n = (int)quizDoc.as<JsonArray>().size();
  for (int i = 0; i < n && i < 12; i++) {
    uint32_t c = i == qi ? PURPLE : quizResults[i] == 1 ? MINT : quizResults[i] == 2 ? CORAL : PAPER;
    lv_obj_set_style_bg_color(dots[i], C(c), 0);
  }
}

static void buildQuestion() {
  clearContent(true);
  sheet = hintPanel = nullptr;
  JsonObject q = quizDoc[qi];
  int n = (int)quizDoc.as<JsonArray>().size();

  // head: close · counter · dots · score · listen · hint
  lv_obj_t *x = iconBtn(content, 6, 4, &ic_close_16);
  onClick(x, closeQuiz);
  char cnt[12]; snprintf(cnt, sizeof cnt, "%d/%d", qi + 1, n);
  lv_obj_t *c = text(content, cnt, &nunito_800_14, INK);
  lv_obj_set_pos(c, 40, 9);
  for (int i = 0; i < n && i < 12; i++) {
    dots[i] = rect(content, 82 + i * 14, 13, 10, 10, PAPER, LV_RADIUS_CIRCLE);
    border(dots[i], INK, 2);
  }
  paintDots();
  lv_obj_t *star = img(content, &ic_star_14, GOLD);
  lv_obj_set_pos(star, 200, 11);
  char sc[8]; snprintf(sc, sizeof sc, "%d", score);
  lv_obj_t *s = text(content, sc, &nunito_800_14, YELLOW_INK);
  lv_obj_set_pos(s, 216, 9);
  lv_obj_t *ls = iconBtn(content, 252, 4, &ic_speaker_16);
  onClick(ls, listenClick);
  lv_obj_t *hb = iconBtn(content, 286, 4, &ic_bulb_16, YELLOW_SOFT, INK);
  onClick(hb, hintClick);

  // options: 2x2 cards when the answers are short, a column of 4 when they are long (expanded forms)
  int nopt = (int)q["options"].size(); if (nopt > 4) nopt = 4;
  bool grid = true;
  for (int i = 0; i < nopt; i++) {
    const char *o = q["options"][i] | "";
    if (lv_txt_get_width(o, strlen(o), &nunito_900_16, 0, LV_TEXT_FLAG_NONE) > 104) grid = false;
  }
  int optTop = grid ? 140 : 104;

  // question: visual (big Nunito) + Khmer text (server-drawn) + English line
  lv_obj_t *qbox = frame(content, 8, 34, W - 16, optTop - 38);
  lv_obj_set_flex_flow(qbox, LV_FLEX_FLOW_COLUMN);
  lv_obj_set_flex_align(qbox, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
  const char *visual = q["visual"] | "";
  const char *km = q["km"] | "";
  bool hasVisual = *visual && (grid || !strstr(km, visual));  // web: the big purple visual above the Khmer question
  if (hasVisual) text(qbox, visual, &nunito_900_28, PURPLE_DK);
  lv_img_dsc_t *kmImg = nullptr;
  KmItem item = {km, W - 20, 16, 600, "center", hasVisual || !grid ? 2 : 3};
  if (*km && khmer(&item, 1, &kmImg) && kmImg) img(qbox, kmImg, INK);

  static const lv_img_dsc_t *keys[4] = {&km_key_0, &km_key_1, &km_key_2, &km_key_3};
  for (int i = 0; i < nopt; i++) {
    int w = grid ? 148 : W - 16, h = grid ? 42 : 28;
    int ox = grid ? 8 + (i % 2) * 156 : 8, oy = grid ? optTop + (i / 2) * 50 : optTop + i * 34;
    lv_obj_t *f = chunky(content, ox, oy, w, h, PAPER, INK, 3, grid ? 14 : 10);
    optFace[i] = f;
    int kd = grid ? 26 : 20;
    lv_obj_t *k = rect(f, 6, (h - 4 - kd) / 2, kd, kd, LAV, LV_RADIUS_CIRCLE);
    lv_obj_t *kl = img(k, keys[i], PURPLE_DK);
    lv_obj_center(kl);
    lv_obj_t *t = text(f, q["options"][i] | "", &nunito_900_16, INK);
    lv_obj_align(t, LV_ALIGN_LEFT_MID, kd + 12, -1);
    oneLine(t, w - kd - 22);
    onClick(f, optClick, (void *)(intptr_t)i);
  }
}

// Option states (web .opt.correct / .opt.wrong / .opt.dim)
static void markOption(int i, bool ok) {
  lv_obj_t *f = optFace[i];
  if (ok) {
    chunkyColors(f, MINT, INK, INK);
    lv_obj_t *k = lv_obj_get_child(f, 0);
    lv_obj_set_style_bg_color(k, C(INK), 0);
    lv_obj_set_style_img_recolor(lv_obj_get_child(k, 0), C(PAPER), 0);
    lv_obj_set_style_img_recolor_opa(lv_obj_get_child(k, 0), LV_OPA_COVER, 0);
  } else {
    chunkyColors(f, CORAL_SOFT, CORAL_INK, CORAL_INK);
    lv_obj_set_style_opa(f, LV_OPA_70, 0);
    lv_obj_clear_flag(f, LV_OBJ_FLAG_CLICKABLE);
  }
}
static void shakeX(void *obj, int32_t v) {
  lv_obj_set_style_translate_x((lv_obj_t *)obj, v, 0);
  lv_obj_set_style_translate_x((lv_obj_t *)lv_obj_get_user_data((lv_obj_t *)obj), v, 0);
}
static void shake(lv_obj_t *f) {  // web @keyframes shake
  lv_anim_t a; lv_anim_init(&a);
  lv_anim_set_var(&a, f);
  lv_anim_set_exec_cb(&a, shakeX);
  lv_anim_set_values(&a, -6, 6);
  lv_anim_set_time(&a, 70);
  lv_anim_set_playback_time(&a, 70);
  lv_anim_set_repeat_count(&a, 2);
  lv_anim_set_path_cb(&a, lv_anim_path_ease_in_out);
  lv_anim_set_ready_cb(&a, [](lv_anim_t *an) { shakeX(an->var, 0); });
  lv_anim_start(&a);
}
static void slideUp(lv_obj_t *o, int to) {
  lv_anim_t a; lv_anim_init(&a);
  lv_anim_set_var(&a, o);
  lv_anim_set_exec_cb(&a, [](void *ob, int32_t v) { lv_obj_set_y((lv_obj_t *)ob, v); });
  lv_anim_set_values(&a, H, to);
  lv_anim_set_time(&a, 260);
  lv_anim_set_path_cb(&a, lv_anim_path_ease_out);
  lv_anim_start(&a);
}

// Feedback sheet (web .feedback.ok / .no) with KELA's reaction
static void dropSheet(lv_timer_t *) {
  sheetTimer = nullptr;  // one-shot timers delete themselves
  if (sheet) { lv_obj_del(sheet); sheet = nullptr; }
}
static void showFeedback(bool ok, bool first) {
  if (sheetTimer) { lv_timer_del(sheetTimer); sheetTimer = nullptr; }
  if (sheet) lv_obj_del(sheet);
  sheet = rect(content, 0, H - 64, W, 64, ok ? MINT_SOFT : CORAL_SOFT, 0);
  lv_obj_set_style_border_side(sheet, LV_BORDER_SIDE_TOP, 0);
  border(sheet, ok ? MINT_INK : CORAL_INK, 2);
  lv_obj_t *cat = img(sheet, ok ? &kela_happy_48 : &kela_oops_48);
  lv_obj_set_pos(cat, 8, 6);
  if (ok) bounce(cat);
  static const lv_img_dsc_t *okL[4] = {&km_ok_0, &km_ok_1, &km_ok_2, &km_ok_3};
  static const lv_img_dsc_t *noL[3] = {&km_no_0, &km_no_1, &km_no_2};
  const lv_img_dsc_t *msg = ok ? (first ? okL[qi % 4] : &km_ok_found) : noL[qi % 3];
  lv_obj_t *m = img(sheet, msg, ok ? MINT_INK : CORAL_INK);
  lv_obj_align(m, LV_ALIGN_LEFT_MID, 62, 0);
  if (ok || sessionKind == SESSION_LESSON_CHALLENGE) {
    bool last = qi + 1 >= (int)quizDoc.as<JsonArray>().size();
    lv_obj_t *b = primaryBtn(sheet, 206, 13, 104, last ? &km_btn_finish : &km_btn_next, &ic_next_14);
    onClick(b, nextClick);
  } else {  // web practice mode: try another answer; the sheet slides away after a moment
    onClick(sheet, [](lv_event_t *) { queue(A_DROP_SHEET); });
    sheetTimer = lv_timer_create(dropSheet, 2200, nullptr);
    lv_timer_set_repeat_count(sheetTimer, 1);
  }
  slideUp(sheet, H - 64);
}

static void closeHint(lv_event_t *e) {
  if (!hintPanel) return;
  if (e) { lv_obj_add_flag(hintPanel, LV_OBJ_FLAG_HIDDEN); return; }  // inside its own click event: hide, delete later
  lv_obj_del(hintPanel); hintPanel = nullptr;
}
// Hint card (web .hint: yellow-soft, gold left border) over the question
static void showHintPanel(lv_img_dsc_t *km) {
  if (hintPanel) lv_obj_del(hintPanel);
  hintPanel = nullptr;
  hintPanel = rect(content, 8, 36, W - 16, 0, YELLOW_SOFT, 8);
  lv_obj_set_height(hintPanel, LV_SIZE_CONTENT);
  lv_obj_set_style_border_side(hintPanel, LV_BORDER_SIDE_LEFT, 0);
  border(hintPanel, GOLD, 5);
  lv_obj_set_style_pad_all(hintPanel, 8, 0);
  lv_obj_set_style_pad_left(hintPanel, 12, 0);
  lv_obj_set_flex_flow(hintPanel, LV_FLEX_FLOW_ROW);
  lv_obj_set_style_pad_column(hintPanel, 8, 0);
  lv_obj_t *col = frame(hintPanel, 0, 0, 18, 18);
  img(col, &ic_bulb_16, YELLOW_INK);
  if (km) img(hintPanel, km, INK);
  else img(hintPanel, &km_loading, MUTED);
  onClick(hintPanel, closeHint);
}

static void buildResult() {
  clearContent(true);
  int n = (int)quizDoc.as<JsonArray>().size();
  int pct = n ? score * 100 / n : 0;
  bool lesson = sessionKind == SESSION_GENERAL && quizLesson != "all";
  int pass = 60;
  int st = lesson ? starsFor(pct, pass) : (pct >= 60 ? (pct == 100 ? 3 : pct >= 80 ? 2 : 1) : 0);
  for (int i = 0; i < 3; i++) {
    lv_obj_t *s = img(content, i < st ? &star_on_30 : &star_off_30);
    lv_obj_set_pos(s, 112 + i * 34, i == 1 ? 6 : 12);
  }
  lv_obj_t *cat = img(content, &kela_happy_92);
  lv_obj_set_pos(cat, 8, 58);
  if (pct >= pass) bounce(cat);
  lv_obj_t *t = img(content, pct >= pass ? &km_res_pass : &km_res_fail, INK);
  lv_obj_set_pos(t, 112, 46);
  char b[8]; snprintf(b, sizeof b, "%d", score);
  lv_obj_t *big = text(content, b, &nunito_900_44, PURPLE_DK);
  lv_obj_set_pos(big, 116, 84);
  char tot[8]; snprintf(tot, sizeof tot, "/%d", n);
  lv_obj_t *tl = text(content, tot, &nunito_800_14, MUTED);
  lv_obj_align_to(tl, big, LV_ALIGN_OUT_RIGHT_BOTTOM, 4, -10);
  lv_obj_t *rw = img(content, &km_res_reward, INK);
  lv_obj_set_pos(rw, 116, 146);
  char gain[16]; snprintf(gain, sizeof gain, "+%d XP", score * 10);
  lv_obj_t *g = text(content, gain, &nunito_900_16, YELLOW_INK);
  lv_obj_align_to(g, rw, LV_ALIGN_OUT_RIGHT_MID, 6, 0);
  lv_obj_t *again = lineBtn(content, 14, 192, 140, &km_res_again, &ic_refresh_14);
  onClick(again, restartClick);
  lv_obj_t *home = primaryBtn(content, 166, 190, 140, &km_res_home, &ic_home_18);
  onClick(home, [](lv_event_t *) { queue(A_GO, HOME); });
}

static void buildLessonFlow() {
  if (flowCourse < 0 || flowCourse >= lessonCount() || flowSection < 0 || flowSection >= sectionCount(flowCourse)) {
    go(ERROR); return;
  }
  clearContent(true);
  JsonObject course = courseAt(flowCourse);
  JsonObject section = sectionAt(flowCourse, flowSection);
  const char *stageKm[6] = {"រុករក", "ស្វែងយល់", "រៀន", "ហាត់", "សាកល្បង", "រង្វាន់"};

  char counter[8]; snprintf(counter, sizeof counter, "%d/6", flowStage + 1);
  lv_obj_t *count = text(content, counter, &nunito_800_14, MUTED);
  lv_obj_set_pos(count, 12, 8);
  KmItem stageItem = {stageKm[flowStage], 150, 15, 700, "left", 1};
  lv_img_dsc_t *stageImage = nullptr;
  if (khmer(&stageItem, 1, &stageImage) && stageImage) {
    lv_obj_t *title = img(content, stageImage, INK);
    lv_obj_set_pos(title, 55, 5);
  }

  lv_obj_t *card = rect(content, 8, 34, 304, 156, PAPER, 10);
  border(card, RULE, 1);
  lv_obj_set_style_pad_all(card, 8, 0);
  lv_obj_add_flag(card, LV_OBJ_FLAG_SCROLLABLE);

  // Narrower than the card so a long title never runs under the speaker button (top right), and everything below
  // the title moves down by `dy` when the title wraps to 2 lines.
  KmItem sectionItem = {section["title_km"] | "", 228, 15, 700, "center", 2};
  lv_img_dsc_t *sectionImage = nullptr;
  int titleH = 22;
  if (khmer(&sectionItem, 1, &sectionImage) && sectionImage) {
    lv_obj_t *title = img(card, sectionImage, PURPLE_DK);
    lv_obj_align(title, LV_ALIGN_TOP_MID, 0, 0);
    titleH = sectionImage->header.h;
  }
  const int dy = std::max(0, titleH + 8 - 36);

  if (flowStage == 0) {
    lv_obj_t *intro = img(card, &km_intro_example, MUTED);
    lv_obj_set_pos(intro, 4, 36 + dy);
    JsonObject example = exampleDoc[0].as<JsonObject>();
    const char *visual = example["visual"] | "";
    if (*visual) {
      lv_obj_t *v = text(card, visual, &nunito_900_28, PURPLE_DK);
      lv_obj_align(v, LV_ALIGN_TOP_MID, 0, 54 + dy);
    }
    const char *prompt = example["km"] | "";
    if (*prompt) {
      KmItem item = {prompt, 270, 13, 600, "center", 2};
      lv_img_dsc_t *im = nullptr;
      if (khmer(&item, 1, &im) && im) {
        lv_obj_t *q = img(card, im, INK);
        lv_obj_align(q, LV_ALIGN_TOP_MID, 0, (*visual ? 94 : 62) + dy);
      }
    }
    lv_obj_t *listen = iconBtn(card, 260, 2, &ic_speaker_16);
    onClick(listen, sayClick, (void *)(example["say"] | ""));
  } else if (flowStage == 1) {
    lv_obj_t *intro = img(card, &km_intro_goals, MUTED);
    lv_obj_set_pos(intro, 4, 36 + dy);
    JsonArray sectionTopics = section["topics"].as<JsonArray>();
    std::vector<std::string> titles, english;
    for (JsonObject objective : course["objectives"].as<JsonArray>()) {
      bool match = false;
      for (JsonVariant topic : objective["topics"].as<JsonArray>()) {
        for (JsonVariant sectionTopic : sectionTopics) {
          if (!strcmp(topic.as<const char *>(), sectionTopic.as<const char *>())) match = true;
        }
      }
      if (match) {
        titles.push_back(objective["title_km"] | "");
        english.push_back(objective["title_en"] | "");
      }
    }
    // One row per learning goal, stacked under the "goals" label. Each row is as tall as its rendered Khmer line,
    // so rows never sit on top of each other (they used to all be created at y = 0, over the section title).
    std::vector<lv_img_dsc_t *> goalImages(titles.size(), nullptr);
    for (size_t base = 0; base < titles.size(); base += 8) {
      int n = (int)std::min<size_t>(8, titles.size() - base);
      KmItem items[8];
      for (int i = 0; i < n; i++) items[i] = {titles[base + i].c_str(), 270, 13, 600, "left", 2};
      khmer(items, n, &goalImages[base]);
    }
    int y = 58 + dy;
    for (size_t i = 0; i < titles.size(); i++) {
      int h = goalImages[i] ? goalImages[i]->header.h : 20;
      lv_obj_t *row = frame(card, 0, y, 278, h + 8);
      lv_obj_set_style_border_side(row, LV_BORDER_SIDE_BOTTOM, 0);
      border(row, RULE, 1);
      if (goalImages[i]) {
        lv_obj_t *title = img(row, goalImages[i], INK);
        lv_obj_set_pos(title, 2, 4);
      }
      y += h + 8;
    }
  } else if (flowStage == 2) {
    JsonObject note;
    int notePage = section["note_page"] | 0;
    for (JsonObject item : course["notes"].as<JsonArray>()) {
      if ((item["page"] | 0) == notePage) { note = item; break; }
    }
    lv_obj_t *intro = img(card, &km_intro_idea, MUTED);
    lv_obj_set_pos(intro, 4, 36 + dy);
    const char *idea = note["title_km"] | section["title_km"] | "";
    KmItem item = {idea, 270, 14, 500, "left", 5};
    lv_img_dsc_t *im = nullptr;
    if (khmer(&item, 1, &im) && im) {
      lv_obj_t *body = img(card, im, INK);
      lv_obj_align(body, LV_ALIGN_TOP_LEFT, 4, 58 + dy);
    }
    lv_obj_t *listen = iconBtn(card, 260, 2, &ic_speaker_16);
    onClick(listen, sayClick, (void *)(note["title_km"] | section["title_km"] | ""));
  } else if (flowStage == 3 || flowStage == 4) {
    bool practice = flowStage == 3;
    bool done = practice ? flowPracticeDone : flowChallengeDone;
    const lv_img_dsc_t *desc = practice ? &km_desc_practice : &km_desc_challenge;
    lv_obj_t *intro = img(card, desc, MUTED);
    lv_obj_align(intro, LV_ALIGN_TOP_MID, 0, 48 + dy);
    if (done) {
      char result[32];
      snprintf(result, sizeof result, "%d / %d", practice ? flowPracticeScore : flowChallengeScore,
               practice ? flowPracticeTotal : flowChallengeTotal);
      lv_obj_t *firstTry = img(card, &km_first_try, MUTED);
      lv_obj_align(firstTry, LV_ALIGN_TOP_MID, 0, 66 + dy);
      lv_obj_t *summary = text(card, result, &nunito_900_20, PURPLE_DK);
      lv_obj_align(summary, LV_ALIGN_TOP_MID, 0, 84 + dy);
    }
    lv_obj_t *start = primaryBtn(card, 76, 110 + dy, 136, done ? &km_res_again : &km_btn_start, &ic_next_14);
    onClick(start, practice ? lessonPracticeClick : lessonChallengeClick);
  } else {
    int pct = flowChallengeTotal ? flowChallengeScore * 100 / flowChallengeTotal : 0;
    int pass = course["pass_percent"] | 60;
    int starsEarned = starsFor(pct, pass);
    for (int i = 0; i < 3; i++) {
      lv_obj_t *star = img(card, i < starsEarned ? &star_on_30 : &star_off_30);
      lv_obj_set_pos(star, 84 + i * 42, 42 + dy);
    }
    char result[32]; snprintf(result, sizeof result, "%d / %d correct", flowChallengeScore, flowChallengeTotal);
    lv_obj_t *summary = text(card, result, &nunito_900_28, PURPLE_DK);
    lv_obj_align(summary, LV_ALIGN_TOP_MID, 0, 82 + dy);
    char xpGain[24]; snprintf(xpGain, sizeof xpGain, "+%d XP", flowChallengeScore * 10);
    lv_obj_t *reward = text(card, xpGain, &nunito_800_14, YELLOW_INK);
    lv_obj_align(reward, LV_ALIGN_TOP_MID, 0, 118 + dy);
  }

  if (flowStage > 0) {
    lv_obj_t *prev = iconBtn(content, 10, 202, &ic_back_16);
    onClick(prev, lessonBackClick);
  } else {
    lv_obj_t *prev = iconBtn(content, 10, 202, &ic_back_16);
    onClick(prev, [](lv_event_t *) { queue(A_OPEN_COURSE, flowCourse); });
  }
  if (flowStage < 5) {
    lv_obj_t *next = primaryBtn(content, 222, 198, 88, &km_btn_next, &ic_next_14);
    onClick(next, lessonNextClick);
  } else {
    lv_obj_t *home = primaryBtn(content, 188, 198, 122, &km_res_home, &ic_home_18);
    onClick(home, [](lv_event_t *) { queue(A_GO, HOME); });
  }
}

// ------------------------------------------------------------------ talk (web voice mode: orb, states, captions)
static const char *TALK_HELLO_KM = "សួស្តី! តើអ្នកចង់រៀនអ្វីថ្ងៃនេះ?";   // same words as the km_talk_hello bubble
static lv_obj_t *orb, *orbCat, *stateKm, *stateEn, *chat, *bars[7];
static TalkState talkState = T_IDLE;
static uint32_t animTick = 0;

static void talkAnim(lv_timer_t *) {  // waves, mouth, breathing ring
  animTick++;
  static const uint8_t wave[12] = {2, 8, 16, 24, 28, 24, 16, 8, 2, 12, 20, 6};
  for (int i = 0; i < 7; i++) {
    int hgt = 6;
    if (talkState == T_LISTENING || talkState == T_SPEAKING) hgt = 6 + wave[(animTick + i * 5) % 12];
    lv_obj_set_height(bars[i], hgt);
    lv_obj_set_y(bars[i], 34 - hgt);
  }
  if (talkState == T_SPEAKING) lv_img_set_src(orbCat, animTick & 1 ? &kela_talk_92 : &kela_happy_92);
  if (talkState == T_THINKING) {
    int s = 120 + ((animTick % 8) < 4 ? (int)(animTick % 4) : 4 - (int)(animTick % 4)) * 2;
    lv_obj_set_size(orb, s, s);
  }
}
void setTalkState(TalkState s) {
  talkState = s;
  if (page != TALK || !orb) return;
  struct Look { uint32_t ring, line; int lw; const lv_img_dsc_t *cat, *km; const char *en; uint32_t wave; };
  static const Look looks[] = {
      {LAV, INK, 3, &kela_happy_92, &km_talk_idle, "", PURPLE},
      {LAV, PURPLE, 5, &kela_listen_92, &km_talk_listening, "", PURPLE},
      {LAV, INK, 3, &kela_think_92, &km_talk_thinking, "", PURPLE},
      {YELLOW_SOFT, INK, 3, &kela_talk_92, &km_talk_speaking, "", GOLD},
      {CORAL_SOFT, INK, 3, &kela_oops_92, &km_talk_again, "", CORAL},
  };
  const Look &l = looks[s];
  lv_obj_set_size(orb, 124, 124);
  lv_obj_set_style_bg_color(orb, C(l.ring), 0);
  lv_obj_set_style_border_color(orb, C(l.line), 0);
  lv_obj_set_style_border_width(orb, l.lw, 0);
  lv_img_set_src(orbCat, l.cat);
  lv_img_set_src(stateKm, l.km);
  lv_label_set_text(stateEn, l.en);
  for (int i = 0; i < 7; i++) lv_obj_set_style_bg_color(bars[i], C(l.wave), 0);
}

// Chat rows on the Talk page with the server image each one shows (nullptr = built-in image). Only the last
// MAX_TALK_ROWS stay: each server image is a heap block, and a long conversation would run the board out of memory.
static std::vector<std::pair<lv_obj_t *, lv_img_dsc_t *>> talkRows;
static const size_t MAX_TALK_ROWS = 8;
static void addBubble(lv_img_dsc_t *km, bool kela, bool owned = false) {  // web .kela-b (left, outlined) / .you-b (right, sky)
  while (talkRows.size() >= MAX_TALK_ROWS) {
    auto old = talkRows.front();
    talkRows.erase(talkRows.begin());
    lv_obj_del(old.first);
    if (old.second) {
      for (auto it = pageImgs.begin(); it != pageImgs.end(); ++it) if (*it == old.second) { pageImgs.erase(it); break; }
      kmFree(old.second);
    }
  }
  lv_obj_t *row = frame(chat, 0, 0, 148, 10);
  talkRows.push_back({row, owned ? km : nullptr});
  lv_obj_set_height(row, LV_SIZE_CONTENT);
  lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
  lv_obj_set_flex_align(row, kela ? LV_FLEX_ALIGN_START : LV_FLEX_ALIGN_END, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
  lv_obj_t *b = rect(row, 0, 0, LV_SIZE_CONTENT, LV_SIZE_CONTENT, kela ? PAPER : SKY_SOFT, 12);
  lv_obj_set_size(b, LV_SIZE_CONTENT, LV_SIZE_CONTENT);
  if (kela) border(b, INK);
  lv_obj_set_style_pad_hor(b, 8, 0);
  lv_obj_set_style_pad_ver(b, 3, 0);
  img(b, km, INK);
  lv_obj_update_layout(chat);
  lv_obj_scroll_to_view(row, LV_ANIM_OFF);
}
static void orbPress(lv_event_t *) { queue(A_TALK); }

static void buildTalk() {
  clearContent(true);
  lv_obj_t *back = iconBtn(content, 6, 4, &ic_back_16);
  onClick(back, [](lv_event_t *) { queue(A_GO, HOME); });
  lv_obj_t *title = img(content, &km_talk_title, INK);
  lv_obj_set_pos(title, 42, 4);

  lv_obj_t *left = frame(content, 0, 34, 158, 206);
  lv_obj_add_flag(left, LV_OBJ_FLAG_OVERFLOW_VISIBLE);
  orb = rect(left, 0, 0, 124, 124, LAV, LV_RADIUS_CIRCLE);
  lv_obj_align(orb, LV_ALIGN_TOP_MID, 0, 6);
  border(orb, INK, 3);
  orbCat = img(orb, &kela_happy_92);
  lv_obj_center(orbCat);
  lv_obj_add_flag(orbCat, LV_OBJ_FLAG_EVENT_BUBBLE);
  lv_obj_add_flag(orb, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_add_event_cb(orb, orbPress, LV_EVENT_PRESSED, nullptr);
  lv_obj_t *mic = rect(left, 104, 102, 30, 30, PURPLE, LV_RADIUS_CIRCLE);  // mic badge (web .mic-btn)
  border(mic, INK, 2);
  lv_obj_t *mi = img(mic, &ic_mic_20, PAPER);
  lv_obj_center(mi);
  stateKm = img(left, &km_talk_idle, INK);
  lv_obj_align(stateKm, LV_ALIGN_TOP_MID, 0, 134);
  stateEn = text(left, "", &nunito_700_12, MUTED);
  lv_obj_align(stateEn, LV_ALIGN_TOP_MID, 0, 156);
  lv_obj_t *wave = frame(left, 37, 168, 84, 36);
  for (int i = 0; i < 7; i++) {
    bars[i] = rect(wave, i * 12, 28, 6, 6, PURPLE, 3);
  }

  chat = frame(content, 160, 34, 154, 202);
  lv_obj_set_flex_flow(chat, LV_FLEX_FLOW_COLUMN);
  lv_obj_set_style_pad_row(chat, 8, 0);
  lv_obj_set_style_pad_top(chat, 6, 0);
  lv_obj_add_flag(chat, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_set_scrollbar_mode(chat, LV_SCROLLBAR_MODE_OFF);
  talkRows.clear();   // clearContent() deleted the old rows and freed their images
  addBubble((lv_img_dsc_t *)&km_talk_hello, true);

  animTimer = lv_timer_create(talkAnim, 140, nullptr);
  setTalkState(T_IDLE);
  // KELA greets out loud, like the web voice mode. Runs right after this page is built (runPending is busy now).
  pending = A_SAY; pendingArg = 0; pendingStr = TALK_HELLO_KM;
}
void showTalkTurn(const char *heard, const char *reply) {
  KmItem items[2] = {{heard, 124, 13, 500, "left", 4}, {reply, 124, 13, 500, "left", 7}};
  lv_img_dsc_t *im[2] = {};
  int n = 0;
  if (heard && *heard) { if (khmer(&items[0], 1, &im[0]) && im[0]) { addBubble(im[0], false, true); n++; } }
  if (reply && *reply) { if (khmer(&items[1], 1, &im[1]) && im[1]) addBubble(im[1], true, true); }
  (void)n;
}

// ------------------------------------------------------------------ navigation + actions
void go(Page p) {
  page = p;
  switch (p) {
    case HOME: buildHome(); break;
    case LEARN: buildLearn(); break;
    case PRACTICE: buildPractice(); break;
    case PROGRESS: buildProgress(); break;
    case LESSON_FLOW: buildLessonFlow(); break;
    case TALK: buildTalk(); break;
    case RESULT: buildResult(); break;
    case ERROR: buildError(); break;
    case QUIZ: buildQuestion(); break;
    case BOOT: buildBoot(&km_loading); break;
  }
  refreshXp();
}

static void showBusy(const lv_img_dsc_t *msg) {  // small "loading" pill while the network works
  lv_obj_t *p = rect(lv_layer_top(), 100, 100, 120, 40, PAPER, 12);
  border(p, INK);
  lv_obj_t *m = img(p, msg, MUTED);
  lv_obj_center(m);
  lv_refr_now(nullptr);
}
static void hideBusy() { lv_obj_clean(lv_layer_top()); }

static void startFilteredQuiz(const char *lesson, const char *section, const char *topics, int difficulty,
                              const char *ids, const char *exclude, int n, SessionKind kind) {
  quizLesson = lesson;
  sessionSection = section ? section : "";
  sessionTopics = topics ? topics : "";
  sessionIds = ids ? ids : "";
  sessionExclude = exclude ? exclude : "";
  sessionDifficulty = difficulty;
  sessionCount = n;
  sessionKind = kind;
  showBusy(&km_loading);
  quizDoc.clear();
  bool ok = be->questions(lesson, sessionSection.c_str(), sessionTopics.c_str(), difficulty,
                          sessionIds.c_str(), exclude, n, quizDoc) && quizDoc.as<JsonArray>().size() > 0;
  hideBusy();
  if (!ok) { go(ERROR); return; }
  if (kind == SESSION_LESSON_PRACTICE) {
    flowPracticeIds.clear();
    for (JsonObject q : quizDoc.as<JsonArray>()) flowPracticeIds.push_back(q["id"] | "");
  }
  qi = 0; score = 0; hintLevel = 0; firstTry = true; answered = false;
  memset(quizResults, 0, sizeof quizResults);
  page = QUIZ;
  buildQuestion();
  be->speak(quizDoc[qi]["say"] | "");
}

void startQuiz(const char *lesson) {
  startFilteredQuiz(lesson, "", "", 0, "", "", 8, SESSION_GENERAL);
}

static void startLessonFlow(int sectionIndex) {
  flowCourse = selectedCourse;
  flowSection = sectionIndex;
  flowStage = 0;
  flowPracticeDone = flowChallengeDone = false;
  flowPracticeScore = flowPracticeTotal = flowChallengeScore = flowChallengeTotal = 0;
  flowPracticeIds.clear();
  exampleDoc.clear();
  JsonObject section = sectionAt(flowCourse, flowSection);
  const char *sectionId = section["id"] | "";
  bool ok = be->questions(lessonIdStr(flowCourse), sectionId, "", 0, "", "", 1, exampleDoc)
    && exampleDoc.as<JsonArray>().size() > 0;
  if (!ok) { go(ERROR); return; }
  exampleQuestionId = exampleDoc[0]["id"] | "";
  go(LESSON_FLOW);
}

int courseCount() { return lessonCount(); }
int sectionCountOf(int course) { return sectionCount(course); }
void showLessonStage(int course, int section, int stage) {
  selectedCourse = course;
  startLessonFlow(section);
  if (page != LESSON_FLOW) return;
  flowStage = stage;
  go(LESSON_FLOW);
}

void chooseOption(int i) {
  if (answered) return;
  JsonDocument res;
  if (!be->answer(quizDoc[qi]["id"] | "", i, res)) { go(ERROR); return; }
  bool ok = res["correct"] | false;
  be->save("ans", be->load("ans", 0) + 1);
  const char *questionId = quizDoc[qi]["id"] | "";
  markMissed(questionId, !ok);
  if (sessionKind == SESSION_LESSON_CHALLENGE) {
    answered = true;
    for (int k = 0; k < 4; k++) if (optFace[k] && k != i) lv_obj_clear_flag(optFace[k], LV_OBJ_FLAG_CLICKABLE);
  }
  if (ok) {
    if (firstTry) { score++; quizResults[qi] = 1; be->save("cor", be->load("cor", 0) + 1); }
    answered = true;
    for (int k = 0; k < 4; k++) if (optFace[k] && k != i) lv_obj_clear_flag(optFace[k], LV_OBJ_FLAG_CLICKABLE);
  } else {
    if (firstTry) quizResults[qi] = 2;
    shake(optFace[i]);
  }
  markOption(i, ok);
  paintDots();
  showFeedback(ok, firstTry);
  firstTry = false;
  be->speak(res["say"] | "");
}

void showHint() {
  hintLevel = hintLevel < 3 ? hintLevel + 1 : 3;
  showHintPanel(nullptr);
  lv_refr_now(nullptr);
  JsonDocument res;
  if (!be->hint(quizDoc[qi]["id"] | "", hintLevel, res)) { closeHint(nullptr); return; }
  const char *say = res["say"] | "";
  KmItem item = {say, W - 60, 14, 500, "left", 5};
  lv_img_dsc_t *im = nullptr;
  khmer(&item, 1, &im);
  showHintPanel(im);
  be->speak(say);
}

static void finishQuiz() {
  int n = (int)quizDoc.as<JsonArray>().size();
  int pct = n ? score * 100 / n : 0;
  be->save("xp", xp() + score * 10);
  if (sessionKind == SESSION_LESSON_PRACTICE) {
    flowPracticeScore = score;
    flowPracticeTotal = n;
    flowPracticeDone = true;
    flowStage = 3;
    go(LESSON_FLOW);
    refreshXp();
    return;
  }
  if (sessionKind == SESSION_LESSON_CHALLENGE) {
    flowChallengeScore = score;
    flowChallengeTotal = n;
    flowChallengeDone = true;
    flowStage = 5;
    int id = atoi(quizLesson.c_str());
    JsonObject section = sectionAt(flowCourse, flowSection);
    const char *sectionId = section["id"] | "";
    char starsKey[16], bestKey[16];
    snprintf(starsKey, sizeof starsKey, "st%d_%s", id, sectionId);
    snprintf(bestKey, sizeof bestKey, "bp%d_%s", id, sectionId);
    int pass = lessonsDoc[flowCourse]["pass_percent"] | 60;
    int earned = starsFor(pct, pass);
    if (earned > be->load(starsKey, 0)) be->save(starsKey, earned);
    if (pct > be->load(bestKey, -1)) be->save(bestKey, pct);
    go(LESSON_FLOW);
    refreshXp();
    be->speak(pct >= pass ? "ពូកែណាស់! អ្នកបានបញ្ចប់មេរៀនហើយ។" : "ហាត់បន្តទៀត! អ្នកអាចធ្វើបាន។");
    return;
  }
  if (sessionKind == SESSION_GENERAL && quizLesson != "all") {
    int id = atoi(quizLesson.c_str());
    char k[8];
    snprintf(k, sizeof k, "s%d", id); if (starsFor(pct, 60) > be->load(k, 0)) be->save(k, starsFor(pct, 60));
    snprintf(k, sizeof k, "p%d", id); if (pct > be->load(k, -1)) be->save(k, pct);
  }
  page = RESULT;
  buildResult();
  refreshXp();
  be->speak(pct >= 60 ? "ពូកែណាស់! អ្នកបានបញ្ចប់មេរៀនហើយ។" : "ហាត់បន្តទៀត! អ្នកអាចធ្វើបាន។");
}

void nextQuestion() {
  if (qi + 1 >= (int)quizDoc.as<JsonArray>().size()) { finishQuiz(); return; }
  qi++; hintLevel = 0; firstTry = true; answered = false;
  buildQuestion();
  be->speak(quizDoc[qi]["say"] | "");
}

static void doTalk() {
  setTalkState(T_LISTENING);
  JsonDocument res;
  bool ok = be->talk(res);        // records while held (pumps LVGL)
  if (!ok) { setTalkState(T_AGAIN); return; }
  setTalkState(T_THINKING);
  be->pump();
  if (res["needs_repeat"] | false) {   // still a turn of the conversation: show KELA asking again, then say it
    showTalkTurn("", res["say"] | "");
    setTalkState(T_AGAIN);
    be->speak(res["say"] | "");
    return;
  }
  showTalkTurn(res["heard"] | "", res["say"] | "");
  setTalkState(T_SPEAKING);
  be->speak(res["say"] | "");
  setTalkState(T_IDLE);
}

static bool loadLessons() {
  lessonsDoc.clear();
  if (!be->lessons(lessonsDoc) || lessonCount() == 0) return false;
  int n = lessonCount() < 8 ? lessonCount() : 8;
  KmItem items[8];
  for (int i = 0; i < n; i++) items[i] = {lessonsDoc[i]["km"] | "", 190, 15, 700, "left", 1};
  for (auto *&t : lessonTitle) { if (t) kmFree(t); t = nullptr; }
  return be->khmer(items, n, lessonTitle);
}

void begin(Backend *backend) {
  be = backend;
  loadMissed();
  buildShell();
  go(BOOT);
  be->pump();
  if (!loadLessons()) { go(ERROR); return; }
  go(HOME);
}

void runPending() {
  if (pending == A_NONE || busy) return;
  Action a = pending; int arg = pendingArg; std::string s = pendingStr;
  pending = A_NONE;
  busy = true;
  switch (a) {
    case A_GO:
      if (arg == HOME && lessonCount() == 0) { if (loadLessons()) go(HOME); else go(ERROR); }
      else { if (arg == LEARN) selectedCourse = -1; go((Page)arg); }
      break;
    case A_START_QUIZ: startQuiz(s.c_str()); break;
    case A_OPEN_COURSE: selectedCourse = arg; go(LEARN); break;
    case A_OPEN_SECTION: startLessonFlow(arg); break;
    case A_LESSON_BACK:
      if (flowStage > 0) { flowStage--; go(LESSON_FLOW); }
      else go(LEARN);
      break;
    case A_LESSON_NEXT:
      if (flowStage == 4 && !flowChallengeDone) {
        JsonObject section = sectionAt(flowCourse, flowSection);
        std::string excluded = exampleQuestionId;
        for (const auto &id : flowPracticeIds) { if (!excluded.empty()) excluded += ','; excluded += id; }
        startFilteredQuiz(lessonIdStr(flowCourse),
                          section["id"] | "", "", 0, "", excluded.c_str(), 5, SESSION_LESSON_CHALLENGE);
      } else if (flowStage < 5) { flowStage++; go(LESSON_FLOW); }
      break;
    case A_START_LESSON_PRACTICE: {
      JsonObject section = sectionAt(flowCourse, flowSection);
      startFilteredQuiz(lessonIdStr(flowCourse), section["id"] | "", "", 0, "",
                        exampleQuestionId.c_str(), 3, SESSION_LESSON_PRACTICE);
      break;
    }
    case A_START_LESSON_CHALLENGE: {
      JsonObject section = sectionAt(flowCourse, flowSection);
      std::string excluded = exampleQuestionId;
      for (const auto &id : flowPracticeIds) { if (!excluded.empty()) excluded += ','; excluded += id; }
      startFilteredQuiz(lessonIdStr(flowCourse), section["id"] | "", "", 0, "",
                        excluded.c_str(), 5, SESSION_LESSON_CHALLENGE);
      break;
    }
    case A_START_TOPIC:
      if (arg >= 0 && (size_t)arg < practiceTargets.size()) {
        const char *lesson = practiceTargets[arg].course < 0 ? "all" : nullptr;
        char lessonId[8];
        if (!lesson) { snprintf(lessonId, sizeof lessonId, "%d", practiceTargets[arg].course); lesson = lessonId; }
        startFilteredQuiz(lesson, "", practiceTargets[arg].topics.c_str(), practiceDifficulty,
                          "", "", practiceTargets[arg].course < 0 ? 8 : 6, SESSION_TOPIC);
      }
      break;
    case A_RETRY_MISSED: {
      if (missedIds.empty()) { go(PRACTICE); break; }
      std::string ids;
      for (size_t i = 0; i < missedIds.size() && i < 24; i++) {
        if (!ids.empty()) ids += ',';
        ids += missedIds[i];
      }
      startFilteredQuiz("all", "", "", 0, ids.c_str(), "", 12, SESSION_MISSED);
      break;
    }
    case A_SET_DIFFICULTY: practiceDifficulty = arg; go(PRACTICE); break;
    case A_RESTART:
      if (sessionKind == SESSION_MISSED) {
        pending = A_RETRY_MISSED;
      } else {
        startFilteredQuiz(quizLesson.c_str(), sessionSection.c_str(), sessionTopics.c_str(),
                          sessionDifficulty, sessionIds.c_str(), sessionExclude.c_str(), sessionCount, sessionKind);
      }
      break;
    case A_SAY: if (!s.empty()) be->speak(s.c_str()); break;
    case A_ANSWER: chooseOption(arg); break;
    case A_HINT: showHint(); break;
    case A_LISTEN: be->speak(quizDoc[qi]["say"] | ""); break;
    case A_NEXT: nextQuestion(); break;
    case A_DROP_SHEET: if (sheetTimer) { lv_timer_del(sheetTimer); } dropSheet(nullptr); break;
    case A_TALK: doTalk(); break;
    case A_RETRY: go(BOOT); be->pump(); if (loadLessons()) { loadMissed(); go(HOME); } else go(ERROR); break;
    default: break;
  }
  busy = false;
}

}  // namespace ui

// ------------------------------------------------------------------ "KM" image parsing (shared by board + sim)
int kmParse(const uint8_t *buf, size_t len, lv_img_dsc_t **out, int max) {
  if (len < 3 || buf[0] != 'K' || buf[1] != 'M') return 0;
  int count = buf[2], got = 0;
  size_t off = 3;
  for (int i = 0; i < count && i < max; i++) {
    if (off + 8 > len) break;
    uint16_t w = buf[off] | buf[off + 1] << 8, h = buf[off + 2] | buf[off + 3] << 8;
    uint32_t n = buf[off + 4] | buf[off + 5] << 8 | buf[off + 6] << 16 | (uint32_t)buf[off + 7] << 24;
    off += 8;
    if (off + n > len || n != (uint32_t)((w + 1) / 2) * h) break;
    lv_img_dsc_t *d = (lv_img_dsc_t *)malloc(sizeof(lv_img_dsc_t) + n);
    if (!d) break;
    memset(d, 0, sizeof *d);
    d->header.cf = LV_IMG_CF_ALPHA_4BIT;
    d->header.w = w;
    d->header.h = h;
    d->data_size = n;
    memcpy((uint8_t *)(d + 1), buf + off, n);
    d->data = (const uint8_t *)(d + 1);
    out[i] = d;
    off += n;
    got++;
  }
  return got;
}
void kmFree(lv_img_dsc_t *img) { free(img); }
