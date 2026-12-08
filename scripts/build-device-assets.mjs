#!/usr/bin/env node
// Builds the ESP32 (LVGL 8) design assets from the web app's design: device/esp32-cyd/src/assets/*.c + kela_assets.h
//
//   node scripts/build-device-assets.mjs
//
//   * Khmer UI labels  -> 4-bit alpha images (shaped by Skia/HarfBuzz with Kantumruy Pro; LVGL recolours them)
//   * icons            -> 4-bit alpha images (same stroke style as the web app's SVG icons)
//   * KELA mascot      -> RGB565 + alpha images, one per mood (the web app's MASCOT_SVG, moods as in styles.css)
//   * stars, kbach     -> RGB565 + alpha images
//   * Nunito fonts     -> LVGL fonts (lv_font_conv), ASCII + a few symbols, for numbers and English
// Re-run after changing a label here or the mascot in app.js. Output is committed so the firmware builds without Node.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createCanvas, Image, Path2D } from '@napi-rs/canvas';
import { renderKhmer, toAlpha4 } from '../lib/khmer-render.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'device/esp32-cyd/src/assets');
const FONTS = path.join(root, 'assets/fonts');
fs.mkdirSync(OUT, { recursive: true });

const INK = '#2A2350';

// ------------------------------------------------------------------ Khmer labels (copy taken from the web app)
// key: [text, size px, weight, wrap width]
const LABELS = {
  brand_sub: ['គណិតវិទ្យា', 12, 500],
  nav_home: ['ទំព័រដើម', 11, 600], nav_learn: ['មេរៀន', 11, 600], nav_practice: ['ហាត់រៀន', 11, 600],
  nav_talk: ['និយាយ', 11, 600], nav_progress: ['សមិទ្ធផល', 11, 600],
  hello: ['សួស្តី!', 26, 700],
  lead: ['តោះរៀនគណិតវិទ្យាជាមួយគ្នា!', 13, 500, 180],
  bubble_home: ['តោះរៀនជាមួយគ្នា!', 12, 600],
  continue: ['បន្តការរៀន', 12, 600],
  btn_start: ['ចាប់ផ្តើម', 14, 700],
  learn_title: ['មេរៀនទាំងអស់', 18, 700],
  learn_lead: ['ជ្រើសរើសមេរៀនដែលអ្នកចង់រៀន', 12, 500],
  practice_title: ['ហាត់ចម្រុះ', 18, 700],
  practice_lead: ['សំណួរពីគ្រប់មេរៀន។ បើពិបាក សូមសួរ កេឡា រកតម្រុយ។', 12, 500, 200],
  missed_title: ['សំណួរដែលខុស', 11, 600],
  st_done: ['បានបញ្ចប់', 11, 600], st_new: ['មិនទាន់រៀន', 11, 600], st_next: ['ត្រៀមរៀនបន្ត', 11, 600],
  tool_listen: ['ស្តាប់', 13, 600], tool_hint: ['តម្រុយ', 13, 600],
  key_0: ['ក', 14, 700], key_1: ['ខ', 14, 700], key_2: ['គ', 14, 700], key_3: ['ឃ', 14, 700],
  ok_0: ['ល្អណាស់!', 16, 700], ok_1: ['ត្រឹមត្រូវ!', 16, 700], ok_2: ['ពូកែណាស់!', 16, 700], ok_3: ['អស្ចារ្យ!', 16, 700],
  ok_found: ['រកឃើញហើយ!', 16, 700],
  no_0: ['ជិតត្រូវហើយ! តោះមើលម្តងទៀត។', 14, 700, 190], no_1: ['មិនអីទេ តោះស្វែងយល់ជាមួយគ្នា។', 14, 700, 190],
  no_2: ['មិនទាន់ត្រូវទេ។ អ្នកអាចធ្វើបាន!', 14, 700, 190],
  btn_next: ['បន្ទាប់', 14, 700], btn_finish: ['បញ្ចប់', 14, 700],
  res_pass: ['ពូកែណាស់!', 24, 700], res_fail: ['ហាត់បន្តទៀត!', 24, 700],
  res_reward: ['ទទួលបាន', 13, 500], res_again: ['លេងម្តងទៀត', 14, 700], res_home: ['ទំព័រដើម', 14, 700],
  talk_title: ['និយាយជាមួយ កេឡា', 16, 700],
  talk_idle: ['ចុចឱ្យជាប់ដើម្បីនិយាយ', 14, 700], talk_listening: ['ខ្ញុំកំពុងស្តាប់…', 14, 700],
  talk_thinking: ['ចាំខ្ញុំគិតបន្តិច!', 14, 700], talk_speaking: ['កេឡា កំពុងពន្យល់…', 14, 700],
  talk_again: ['អូ! តោះសាកម្តងទៀត។', 14, 700],
  talk_hello: ['សួស្តី! តើអ្នកចង់រៀនអ្វីថ្ងៃនេះ?', 13, 500, 128],
  progress_title: ['សមិទ្ធផលរបស់ខ្ញុំ', 18, 700],
  fig_answered: ['សំណួរបានឆ្លើយ', 11, 500], fig_correct: ['ឆ្លើយត្រូវ', 11, 500], fig_stars: ['ផ្កាយ', 11, 500],
  questions: ['សំណួរ', 14, 600],
  loading: ['កំពុងផ្ទុក…', 14, 600], wifi: ['កំពុងភ្ជាប់វ៉ាយហ្វាយ…', 14, 600],
  err_net: ['មិនអាចភ្ជាប់ម៉ាស៊ីនមេបានទេ', 14, 700, 220], err_tap: ['ចុចដើម្បីសាកម្តងទៀត', 12, 500],
  // Khmer-only UI: brand, units, levels and captions that used to be English
  brand: ['កេឡា', 20, 900], brand_big: ['កេឡា', 28, 900],
  xp_unit: ['ពិន្ទុ', 13, 700],
  lvl_all: ['ទាំងអស់', 13, 700], lvl_easy: ['ងាយ', 13, 700], lvl_med: ['មធ្យម', 13, 700], lvl_hard: ['ពិបាក', 13, 700],
  intro_example: ['សូមមើលឧទាហរណ៍នេះ។ តើអ្នកសង្កេតឃើញអ្វី?', 12, 500, 270],
  intro_goals: ['គោលដៅសិក្សាសម្រាប់ផ្នែកនេះ', 12, 500, 270],
  intro_idea: ['គំនិតសំខាន់', 12, 500],
  desc_practice: ['សាកល្បងសំណួរ ៣ ជាមួយតម្រុយ និងអាចសាកម្តងទៀត។', 12, 500, 270],
  desc_challenge: ['ឆ្លើយសំណួរ ៥ ដើម្បីបញ្ចប់ផ្នែកនេះ។', 12, 500, 270],
  first_try: ['ត្រូវពេលដំបូង', 14, 700],
  sections_done: ['ផ្នែកបានបញ្ចប់', 11, 500], sections_unit: ['ផ្នែក', 11, 500],
};

// ------------------------------------------------------------------ icons: SVG paths on a 24x24 grid, web stroke style
const ICONS = {
  mic: { d: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3' },
  speaker: { d: 'M4 9.5v5h3.5L12 18V6L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11', fill: 'M4 9.5v5h3.5L12 18V6L7.5 9.5z' },
  bulb: { d: 'M9.5 18h5M10.5 21h3M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z' },
  close: { d: 'M6 6l12 12M18 6L6 18', w: 2.8 },
  back: { d: 'M15 5l-7 7 7 7', w: 2.8 },
  next: { d: 'M5 12h14M13 6l6 6-6 6', w: 2.6 },
  home: { d: 'M3.5 11L12 4l8.5 7v8.5a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z' },
  book: { d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5V5.5M20 18v3H6.5' },
  pencil: { d: 'M4 20h4.5L19.5 9 15 4.5 4 15.5zM13.5 6l4.5 4.5' },
  chart: { d: 'M5 20V11M11 20V5M17 20v-6M3 20.5h18' },
  check: { d: 'M5 12.5l4.5 4.5L19 7', w: 3 },
  refresh: { d: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v5h-5', w: 2.6 },
  wifi_off: { d: 'M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.7M14 10.3A10 10 0 0 1 19 13M2 9.5a15 15 0 0 1 4.5-2.8M11 5.6a15 15 0 0 1 11 3.9', w: 2.2 },
  star: { d: 'M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z', fill: 'M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z', w: 1.6 },
};
const ICON_SIZES = { mic: [20, 30], speaker: [16], bulb: [16], close: [16], back: [16], next: [14], home: [18], book: [18], pencil: [18], chart: [18], check: [14], refresh: [14], wifi_off: [28], star: [14] };

function iconAlpha(spec, size) {
  const c = createCanvas(size, size); const x = c.getContext('2d');
  x.scale(size / 24, size / 24);
  x.strokeStyle = '#000'; x.fillStyle = '#000'; x.lineWidth = spec.w ?? 2.3; x.lineCap = 'round'; x.lineJoin = 'round';
  if (spec.fill) x.fill(new Path2D(spec.fill));
  x.stroke(new Path2D(spec.d));
  return { w: size, h: size, data: toAlpha4(x.getImageData(0, 0, size, size).data, size, size) };
}

// ------------------------------------------------------------------ mascot moods (styles.css [data-mood] rules)
function mascotSvg(mood) {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  let svg = app.match(/const MASCOT_SVG = `([\s\S]*?)`;/)[1];
  const drop = (re) => { svg = svg.replace(re, ''); };
  if (mood !== 'talk' && mood !== 'cheer') drop(/<ellipse class="k-mouth-open"[^>]*\/>/);
  if (mood === 'talk' || mood === 'cheer') drop(/<path class="k-smile"[^>]*\/>/);
  if (mood !== 'think') drop(/<g class="k-think">[\s\S]*?<\/g>\n?/);
  const ear = { listen: [-8, 8], oops: [14, -14] }[mood];
  if (ear) {
    svg = svg.replace('<g class="k-ear-l">', `<g class="k-ear-l" transform="rotate(${ear[0]} 60 62)">`)
      .replace('<g class="k-ear-r">', `<g class="k-ear-r" transform="rotate(${ear[1]} 60 62)">`);
  }
  if (mood === 'think') svg = svg.replace('<g class="k-pupils">', '<g class="k-pupils" transform="translate(2 -3)">');
  return svg;
}
// 'cheer' is the happy cat bouncing (styles.css k-bounce): done with an LVGL animation, no separate image
const MASCOTS = { happy: [28, 48, 92], talk: [92], think: [92], listen: [92], oops: [48, 92] };

function rasterSvg(svg, w, h) {
  const img = new Image();
  img.src = Buffer.from(svg.replace('<svg ', `<svg width="${w}" height="${h}" `));
  const c = createCanvas(w, h); const x = c.getContext('2d');
  x.drawImage(img, 0, 0, w, h);
  return x.getImageData(0, 0, w, h).data;
}

// RGBA (straight alpha) -> LV_IMG_CF_TRUE_COLOR_ALPHA with 16-bit colour, LV_COLOR_16_SWAP=0: [lo, hi, alpha]
function toRgb565A8(rgba, w, h) {
  const out = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2], a = rgba[i * 4 + 3];
    const v = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
    out[i * 3] = v & 0xff; out[i * 3 + 1] = v >> 8; out[i * 3 + 2] = a;
  }
  return out;
}

const STAR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" fill="FILL" stroke="#2A2350" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const KBACH = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 14"><path d="M16 1.5C19.5 4.5 19.5 9.5 16 12.5 12.5 9.5 12.5 4.5 16 1.5Z" fill="#FFD76A" stroke="#7555D9" stroke-width="1"/><circle cx="16" cy="7" r="1.3" fill="#7555D9"/><path d="M2 7h9M21 7h9" stroke="#7555D9" stroke-width="1.2" stroke-linecap="round"/><circle cx="1.5" cy="7" r="1.5" fill="#FF9D91"/></svg>';

// ------------------------------------------------------------------ C output
const decls = [];
function cImage(name, { w, h, data }, cf) {
  decls.push(`LV_IMG_DECLARE(${name});`);
  const hex = [];
  for (let i = 0; i < data.length; i += 24) hex.push('  ' + [...data.subarray(i, i + 24)].map((v) => `0x${v.toString(16).padStart(2, '0')}`).join(','));
  return `static const uint8_t ${name}_map[] = {\n${hex.join(',\n')}\n};\nconst lv_img_dsc_t ${name} = {\n  .header.cf = ${cf},\n  .header.always_zero = 0,\n  .header.reserved = 0,\n  .header.w = ${w},\n  .header.h = ${h},\n  .data_size = ${data.length},\n  .data = ${name}_map,\n};\n`;
}
const HEAD = '// GENERATED by scripts/build-device-assets.mjs - do not edit\n#include "lvgl.h"\n\n';

let km = HEAD;
for (const [key, [text, size, weight, width]] of Object.entries(LABELS)) {
  km += cImage(`km_${key}`, renderKhmer({ text, size, weight, width: width ?? 300, maxLines: 3 }), 'LV_IMG_CF_ALPHA_4BIT');
}
fs.writeFileSync(path.join(OUT, 'km_labels.c'), km);

let icons = HEAD;
for (const [name, sizes] of Object.entries(ICON_SIZES)) for (const s of sizes) icons += cImage(`ic_${name}_${s}`, iconAlpha(ICONS[name], s), 'LV_IMG_CF_ALPHA_4BIT');
fs.writeFileSync(path.join(OUT, 'icons.c'), icons);

let art = HEAD;
for (const [mood, sizes] of Object.entries(MASCOTS)) {
  for (const s of sizes) art += cImage(`kela_${mood}_${s}`, { w: s, h: s, data: toRgb565A8(rasterSvg(mascotSvg(mood), s, s), s, s) }, 'LV_IMG_CF_TRUE_COLOR_ALPHA');
}
art += cImage('star_on_30', { w: 30, h: 30, data: toRgb565A8(rasterSvg(STAR.replace('FILL', '#FFD76A'), 30, 30), 30, 30) }, 'LV_IMG_CF_TRUE_COLOR_ALPHA');
art += cImage('star_off_30', { w: 30, h: 30, data: toRgb565A8(rasterSvg(STAR.replace('FILL', '#EFE9DC'), 30, 30), 30, 30) }, 'LV_IMG_CF_TRUE_COLOR_ALPHA');
art += cImage('kbach_tile', { w: 32, h: 14, data: toRgb565A8(rasterSvg(KBACH, 32, 14), 32, 14) }, 'LV_IMG_CF_TRUE_COLOR_ALPHA');
fs.writeFileSync(path.join(OUT, 'art.c'), art);

// ------------------------------------------------------------------ Nunito (numbers + English) as LVGL fonts
const FONT_SET = [[700, 12], [800, 14], [900, 16], [900, 20], [900, 28], [900, 44]];
const conv = path.join(root, 'node_modules/.bin/lv_font_conv' + (process.platform === 'win32' ? '.cmd' : ''));
for (const [weight, size] of FONT_SET) {
  const name = `nunito_${weight}_${size}`;
  execFileSync(conv, ['--font', path.join(FONTS, `Nunito-${weight}.ttf`), '-r', '0x20-0x7E,0xB7,0xD7,0xF7,0x2026,0x2212',
    '--size', String(size), '--format', 'lvgl', '--bpp', '4', '--no-compress', '--lv-include', 'lvgl.h', '-o', path.join(OUT, `${name}.c`)], process.platform === 'win32' ? { shell: true } : {});
  decls.push(`LV_FONT_DECLARE(${name});`);
}

fs.writeFileSync(path.join(OUT, 'kela_assets.h'), `// GENERATED by scripts/build-device-assets.mjs - do not edit
#pragma once
#include "lvgl.h"
#ifdef __cplusplus
extern "C" {
#endif
${decls.join('\n')}
#ifdef __cplusplus
}
#endif
`);
const kb = (f) => Math.round(fs.statSync(path.join(OUT, f)).size / 1024);
console.log(`assets -> ${path.relative(root, OUT)}: ${Object.keys(LABELS).length} Khmer labels, ${decls.filter((d) => d.includes('ic_')).length} icons, `
  + `${decls.filter((d) => d.includes('kela_')).length} mascot images, ${FONT_SET.length} fonts (C source: km ${kb('km_labels.c')} KB, art ${kb('art.c')} KB)`);
