#!/usr/bin/env bash
# Desktop preview: compiles the real KELA screens (src/ui) + LVGL 8.3 for your computer and saves screenshots of every
# screen to sim/shots/. Needs a C/C++ compiler, node (repo dependencies installed) and ffmpeg.
#   ./sim/build.sh            (from device/esp32-cyd)
#   LVGL_DIR=/path/to/lvgl-8.3 ./sim/build.sh
set -euo pipefail
cd "$(dirname "$0")/.."
HERE=$(pwd)
BUILD=${BUILD:-$HERE/sim/.build}
mkdir -p "$BUILD/obj" sim/shots

LVGL_DIR=${LVGL_DIR:-$BUILD/lvgl}
[[ -d "$LVGL_DIR/src" ]] || git clone -q --depth 1 -b v8.3.11 https://github.com/lvgl/lvgl "$LVGL_DIR"
AJ=${ARDUINOJSON_DIR:-$BUILD/ArduinoJson}
[[ -d "$AJ/src" ]] || git clone -q --depth 1 -b v7.2.1 https://github.com/bblanchon/ArduinoJson "$AJ"

INC=(-I"$HERE/include" -I"$LVGL_DIR" -I"$LVGL_DIR/.." -I"$AJ/src" -DLV_CONF_INCLUDE_SIMPLE)
# LVGL itself only when missing or lv_conf.h changed
if [[ ! -f "$BUILD/liblvgl.a" || include/lv_conf.h -nt "$BUILD/liblvgl.a" ]]; then
  find "$LVGL_DIR/src" -name '*.c' | while read -r f; do
    o="$BUILD/obj/$(echo "$f" | sed "s|$LVGL_DIR/||; s|/|_|g").o"
    cc -O1 -w -c "${INC[@]}" "$f" -o "$o"
  done
  ar rcs "$BUILD/liblvgl.a" "$BUILD"/obj/*.o
fi
for f in src/assets/*.c; do cc -O1 -w -c "${INC[@]}" "$f" -o "$BUILD/$(basename "$f").o"; done
c++ -std=c++17 -O1 -Wall -Wno-unused-function "${INC[@]}" sim/sim_main.cpp src/ui/kela_ui.cpp "$BUILD"/*.c.o "$BUILD/liblvgl.a" -o "$BUILD/kela-sim"
perl -e "alarm 300; exec @ARGV" "$BUILD/kela-sim" "$HERE/sim" "$HERE/sim/shots"   # 5 min guard
