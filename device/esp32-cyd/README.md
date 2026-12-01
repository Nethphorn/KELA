# KELA on the ESP32-2432S028R ("Cheap Yellow Display")

A touch app in the **KELA web app's design**, built with LVGL 8: cream paper, purple brand colour, ink outlines,
chunky answer cards on a hard ink shadow, the KELA cat (happy, talking, thinking, listening, oops) and the kbach motif.
Khmer comes first, with Nunito for numbers. It talks to the same KELA server as the web app.

| Home | Lessons | Quiz | Talk |
|---|---|---|---|
| ![](sim/shots/01-home.png) | ![](sim/shots/02-lessons.png) | ![](sim/shots/05-quiz-grid.png) | ![](sim/shots/13-talk-speaking.png) |
| ![](sim/shots/03-practice.png) | ![](sim/shots/04-progress.png) | ![](sim/shots/07-quiz-right.png) | ![](sim/shots/10-result.png) |

These screenshots come from the real UI code (`sim/build.sh`), at the screen's actual 320×240 resolution.

## How Khmer gets on the screen

LVGL, like every microcontroller GUI library, cannot *shape* Khmer: subscript consonants (ស្ត្រី), vowels drawn before
their consonant (សេរ) and stacked signs. So Khmer is always a picture:

* **Fixed labels** (navigation, buttons, feedback, the voice states) are drawn at build time by
  `scripts/build-device-assets.mjs` with HarfBuzz shaping and the web app's font, Kantumruy Pro. They are compiled into
  `src/assets/km_labels.c`.
* **Changing text** (lesson titles, questions, hints, tutor replies) is drawn by the server on demand:
  `POST /api/device/km` (`lib/khmer-render.js`). Lines break at Khmer word boundaries (ICU), and the board receives
  4-bit alpha bitmaps that LVGL recolours.

## Screens

| Screen | What it does | Server call |
|---|---|---|
| Home | greeting, KELA, and a continue card for the next course | `GET /api/device/lessons` (once) |
| Lessons | course list, section journey, completion stars and best section scores | |
| Lesson flow | Explore an example → Discover objectives → Learn the key idea → Practice 3 → Challenge 5 → Earn stars | section-filtered `questions`, `km`, `answer`, `hint`, `say` |
| Practice | mixed questions or objective/topic practice; filter by difficulty; retry questions missed on this board | `GET /api/device/questions` with topic, difficulty or missed-ID filters |
| Progress | XP, answers, stars and best scores by section (stored on the board) | |
| Quiz | progress dots, big number visual, Khmer question, 2×2 cards (or 4 rows for long answers) | `questions`, `km`, `answer` |
| | 🔊 reads the question aloud; 💡 gives a hint from the tutor (yellow card, spoken) | `say`, `hint` |
| | correct: mint card and a bouncing KELA; wrong: coral card that shakes, then try again. Up to 24 missed question IDs are kept in board storage until answered correctly. | |
| Result | stars, score, +XP, play again or home | |
| Talk | hold KELA, speak Khmer, let go → listening → thinking → KELA explains (chat bubbles) | `talk`, `km`, `say` |

## Parts and wiring

* An ESP32-2432S028R.
* A small 8 Ω speaker on the **SPEAK** connector.
* For Mac/Bluetooth music, use the separate [CYD Bluetooth Speaker firmware](../../firmware/cyd-speaker/README.md); it replaces the touchscreen app while flashed.
* An **INMP441** I2S microphone:

| INMP441 | CYD pin |
|---|---|
| VDD | 3.3V |
| GND | GND |
| SCK | GPIO22 |
| WS | GPIO27 |
| SD | GPIO35 |
| L/R | GND |

## Build and flash

```bash
cd device/esp32-cyd
cp include/secrets.example.h include/secrets.h   # Wi-Fi, KELA_HOST, DEVICE_KEY (same as .env.cloud), ROOT_CA
pio run -t upload && pio device monitor
```

Checked on 2026-11-30: it compiles to 21.7 % RAM and 43.9 % flash. It has **not** run on a real board yet, so expect to
calibrate:

* **Touch is off or mirrored:** set `TOUCH_DEBUG 1` in `src/main.cpp`, read the raw values at the screen corners, and
  set `TOUCH_X/Y_MIN/MAX` from them.
* **Colours inverted or a blank screen:** your board is the ST7789 variant. In `platformio.ini`, use
  `-DST7789_DRIVER=1 -DTFT_INVERSION_ON=1` instead of `ILI9341_2_DRIVER`.
* **The microphone records silence:** tie L/R to 3.3V, or set `MIC_CHANNEL_FMT` to `I2S_CHANNEL_FMT_ONLY_RIGHT`.
  Adjust loudness with `MIC_SHIFT`.
* **HTTPS:** an empty `ROOT_CA` skips the certificate check. Paste the Let's Encrypt roots before handing the board out.

## Changing the design

| You change | Then run |
|---|---|
| a screen, layout or colour: `src/ui/kela_ui.cpp` (tokens at the top mirror `styles.css`) | `./sim/build.sh` to look at it, then `pio run` |
| a Khmer label, an icon, the mascot in `app.js`, the fonts | `node scripts/build-device-assets.mjs` (from the repo root) |

`sim/build.sh` compiles the real `src/ui` code with LVGL on your computer and saves every screen to `sim/shots/`.
It needs node with the repo's dependencies installed, ffmpeg and a C compiler. It downloads LVGL 8.3.11 and
ArduinoJson the first time.

Code layout: `src/ui/` holds the screens (pure LVGL, no hardware code), `src/main.cpp` the display, touch, Wi-Fi,
HTTPS, speaker, microphone and storage, and `src/assets/` the generated images and fonts.

## Test against your Mac (no cloud)

```bash
# .env: add DEVICE_KEY=...    then:
HOST=0.0.0.0 npm start             # plus the model servers as usual
```

In `secrets.h`, set `KELA_HOST "<your Mac's LAN IP>"`, `KELA_PORT 8000` and `KELA_HTTPS 0`.

Fonts: Kantumruy Pro and Nunito, SIL Open Font License (`assets/fonts/OFL-*.txt`).
