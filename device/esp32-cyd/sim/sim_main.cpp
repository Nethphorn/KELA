// Desktop preview of the KELA screens: runs the real ui/kela_ui.cpp + LVGL on your computer and saves a 320x240
// screenshot of every screen (sim/shots/*.png). No board needed.   ./sim/build.sh
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <map>
#include <string>

#include "../src/ui/kela_ui.h"

static uint16_t fb[320 * 240];
static std::string simDir, outDir;

static void flush(lv_disp_drv_t *d, const lv_area_t *a, lv_color_t *px) {
  for (int y = a->y1; y <= a->y2; y++)
    for (int x = a->x1; x <= a->x2; x++) fb[y * 320 + x] = (px++)->full;
  lv_disp_flush_ready(d);
}

static std::string run(const std::string &args) {
  std::string cmd = "node '" + simDir + "/fake-api.mjs' " + args;
  FILE *p = popen(cmd.c_str(), "r");
  std::string s;
  char buf[4096];
  size_t n;
  while ((n = fread(buf, 1, sizeof buf, p)) > 0) s.append(buf, n);
  pclose(p);
  return s;
}

class SimBackend : public Backend {
 public:
  std::map<std::string, int32_t> store;
  std::map<std::string, std::string> textStore;
  bool lessons(JsonDocument &out) override { return !deserializeJson(out, run("lessons")); }
  bool questions(const char *lesson, const char *section, const char *topics, int difficulty,
                 const char *ids, const char *exclude, int n, JsonDocument &out) override {
    auto arg = [](const char *v) { return std::string(v && *v ? v : "-"); };   // "" would shift the other arguments
    return !deserializeJson(out, run(std::string("questions ") + lesson + " " + std::to_string(n) + " "
      + arg(section) + " " + arg(topics) + " " + std::to_string(difficulty) + " "
      + arg(ids) + " " + arg(exclude)));
  }
  bool answer(const char *qid, int sel, JsonDocument &out) override {
    return !deserializeJson(out, run(std::string("answer ") + qid + " " + std::to_string(sel)));
  }
  bool hint(const char *, int, JsonDocument &out) override { return !deserializeJson(out, run("hint")); }
  bool khmer(const KmItem *items, int n, lv_img_dsc_t **out) override {
    JsonDocument d;
    for (int i = 0; i < n; i++) {
      JsonObject o = d.add<JsonObject>();
      o["text"] = items[i].text; o["w"] = items[i].w; o["size"] = items[i].size;
      o["weight"] = items[i].weight; o["align"] = items[i].align; o["lines"] = items[i].lines;
    }
    std::string path = outDir + "/km.json";
    FILE *f = fopen(path.c_str(), "w");
    std::string js; serializeJson(d, js); fputs(js.c_str(), f); fclose(f);
    std::string bin = run("km '" + path + "'");
    remove(path.c_str());
    return kmParse((const uint8_t *)bin.data(), bin.size(), out, n) == n;
  }
  bool speak(const char *) override { return true; }
  bool talk(JsonDocument &) override { return false; }
  int32_t load(const char *k, int32_t def) override { auto it = store.find(k); return it == store.end() ? def : it->second; }
  void save(const char *k, int32_t v) override { store[k] = v; }
  std::string loadText(const char *k) override { auto it = textStore.find(k); return it == textStore.end() ? "" : it->second; }
  void saveText(const char *k, const std::string &v) override { textStore[k] = v; }
  void pump() override { lv_tick_inc(20); lv_timer_handler(); }
};

static void settle(int ms = 600) {
  for (int t = 0; t < ms; t += 20) { lv_tick_inc(20); lv_timer_handler(); }
  lv_refr_now(nullptr);
}
static void shot(const char *name) {
  settle();
  std::string raw = outDir + "/" + name + ".raw", png = outDir + "/" + name + ".png";
  FILE *f = fopen(raw.c_str(), "wb"); fwrite(fb, 2, 320 * 240, f); fclose(f);
  std::string cmd = "ffmpeg -v error -y -f rawvideo -pix_fmt rgb565le -s 320x240 -i '" + raw + "' '" + png + "' && rm '" + raw + "'";
  if (system(cmd.c_str()) == 0) printf("  %s\n", png.c_str());
}

int main(int argc, char **argv) {
  simDir = argc > 1 ? argv[1] : ".";
  outDir = argc > 2 ? argv[2] : "shots";
  lv_init();
  static lv_disp_draw_buf_t db;
  static lv_color_t buf[320 * 40];
  lv_disp_draw_buf_init(&db, buf, nullptr, 320 * 40);
  static lv_disp_drv_t drv;
  lv_disp_drv_init(&drv);
  drv.hor_res = 320; drv.ver_res = 240; drv.flush_cb = flush; drv.draw_buf = &db;
  lv_disp_drv_register(&drv);

  SimBackend be;
  be.save("xp", 120); be.save("ans", 34); be.save("cor", 27); be.save("s1", 2); be.save("p1", 88);
  ui::begin(&be);
  shot("01-home");
  ui::go(ui::LEARN); shot("02-lessons");
  ui::go(ui::PRACTICE); shot("03-practice");
  ui::go(ui::PROGRESS); shot("04-progress");

  ui::startQuiz("3"); shot("05-quiz-grid");
  JsonDocument q; deserializeJson(q, run("questions 3 8"));
  JsonDocument a; deserializeJson(a, run(std::string("answer ") + (q[0]["id"] | "") + " 0"));
  int right = a["right"] | 0;
  ui::chooseOption((right + 1) % 4); shot("06-quiz-wrong");
  ui::chooseOption(right); shot("07-quiz-right");
  ui::nextQuestion();
  ui::showHint(); shot("08-quiz-hint");

  ui::startQuiz("1"); shot("09-quiz-list");
  for (int i = 0; i < 8; i++) {
    JsonDocument qq; deserializeJson(qq, run("questions 1 8"));
    JsonDocument aa; deserializeJson(aa, run(std::string("answer ") + (qq[i]["id"] | "") + " 0"));
    ui::chooseOption(i == 3 ? ((aa["right"] | 0) + 1) % 4 : aa["right"] | 0);
    if (i == 3) ui::chooseOption(aa["right"] | 0);
    ui::nextQuestion();
  }
  shot("10-result");

  ui::go(ui::TALK); shot("11-talk-idle");
  ui::setTalkState(ui::T_LISTENING); shot("12-talk-listening");
  ui::showTalkTurn("តើ 1/2 ធំជាង 1/4 ទេ?", "បាទ! 1/2 ធំជាង 1/4។ បើចែកនំជា 2 ចំណែក ចំណែកនីមួយៗធំជាងចែកជា 4 ចំណែក។");
  ui::setTalkState(ui::T_SPEAKING); shot("13-talk-speaking");
  ui::go(ui::ERROR); shot("14-error");

  // Every lesson section at every stage: layout check for long Khmer titles (SIM_FLOW=0 skips, it is slow).
  const char *flow = getenv("SIM_FLOW");
  if (!flow || strcmp(flow, "0")) {
    for (int c = 0; c < ui::courseCount(); c++)
      for (int s = 0; s < ui::sectionCountOf(c); s++)
        for (int st = 0; st < 6; st++) {
          char name[48]; snprintf(name, sizeof name, "flow-c%d-s%02d-stage%d", c + 1, s + 1, st + 1);
          ui::showLessonStage(c, s, st); shot(name);
        }
  }
  return 0;
}
