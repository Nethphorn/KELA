// KELA screens for a 320x240 touch display, in the web app's design (styles.css): cream paper, ink outlines,
// purple brand, chunky cards on a hard ink shadow, the KELA cat, Khmer first with Nunito numbers.
#pragma once
#include "backend.h"

namespace ui {

void begin(Backend *backend);  // boot screen, loads lessons, then Home. Call once, outside lv_timer_handler().
void runPending();             // call from loop() right after lv_timer_handler(): runs network/audio work queued by taps

// Pages, for the desktop preview (sim) and tests.
enum Page { BOOT, HOME, LEARN, PRACTICE, PROGRESS, LESSON_FLOW, QUIZ, RESULT, TALK, ERROR };
void go(Page page);
void startQuiz(const char *lesson);   // "1".."3" or "all" (mixed practice)
void chooseOption(int index);         // as if the option were tapped
void showHint();
void nextQuestion();
enum TalkState { T_IDLE, T_LISTENING, T_THINKING, T_SPEAKING, T_AGAIN };
void setTalkState(TalkState s);
void showTalkTurn(const char *heard, const char *reply);
// Desktop preview: open a lesson section at one of its 6 stages (0 = explore ... 5 = reward).
int courseCount();
int sectionCountOf(int course);
void showLessonStage(int course, int section, int stage);

}  // namespace ui
