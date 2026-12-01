// Renders Khmer (and mixed Khmer/Latin) text to small alpha bitmaps for the ESP32 screen.
//
// Microcontroller GUI libraries (LVGL, TFT_eSPI) cannot shape Khmer: subscript consonants (coeng), vowels written
// before the consonant they follow, stacked signs. Skia + HarfBuzz (@napi-rs/canvas) can, so the server draws the text
// with the web app's own font (Kantumruy Pro) and the board just blits the pixels, recoloured by LVGL.
//
// Output: LVGL 8 LV_IMG_CF_ALPHA_4BIT = 2 pixels per byte, first pixel in the HIGH nibble, rows padded to whole bytes.
// Line breaks: Khmer has no spaces between words, so lines are broken at ICU word boundaries (Intl.Segmenter 'km').
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';

const FONT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts');
const FAMILY = 'KantumruyPro';
let registered = false;
function ensureFont() {
  if (registered) return;
  GlobalFonts.registerFromPath(path.join(FONT_DIR, 'KantumruyPro[wght].ttf'), FAMILY);
  registered = true;
}

const segmenter = new Intl.Segmenter('km', { granularity: 'word' });
const scratch = createCanvas(8, 8).getContext('2d');

/** Greedy line breaking at word boundaries; a single word wider than the line is split by grapheme. */
function wrap(ctx, text, width) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const { segment } of segmenter.segment(para)) {
      const trial = line + segment;
      if (!line || ctx.measureText(trial).width <= width) { line = trial; continue; }
      lines.push(line.trimEnd());
      line = segment.trimStart();
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

function ellipsize(ctx, line, width) {
  const graphemes = [...new Intl.Segmenter('km', { granularity: 'grapheme' }).segment(line)].map((g) => g.segment);
  while (graphemes.length && ctx.measureText(graphemes.join('') + '…').width > width) graphemes.pop();
  return graphemes.join('') + '…';
}

/**
 * @param {object} o
 * @param {string} o.text
 * @param {number} [o.width=300]     maximum line width in pixels
 * @param {number} [o.size=16]       font size in px
 * @param {number} [o.weight=500]    100-700 (Kantumruy Pro is a variable font)
 * @param {'left'|'center'|'right'} [o.align='left']
 * @param {number} [o.maxLines=6]    extra lines are dropped and the last one ends with "…"
 * @param {number} [o.lineHeight]    px; default 1.6 x size (Khmer needs room above and below)
 * @param {boolean} [o.fit=true]     shrink the image to the widest line instead of `width`
 * @returns {{w:number, h:number, lines:number, data:Buffer}}  data = 4-bit alpha, LVGL layout
 */
export function renderKhmer({ text, width = 300, size = 16, weight = 500, align = 'left', maxLines = 6, lineHeight, fit = true }) {
  ensureFont();
  const font = `${weight} ${size}px ${FAMILY}`;
  scratch.font = font;
  let lines = wrap(scratch, text, width);
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    lines[maxLines - 1] = ellipsize(scratch, lines[maxLines - 1], width);
  }
  const lh = Math.round(lineHeight ?? size * 1.6);
  const widths = lines.map((l) => scratch.measureText(l).width);
  const w = Math.max(1, Math.min(width, Math.ceil(fit ? Math.max(...widths, 1) : width) + 1));
  const h = Math.max(1, lh * lines.length);

  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.font = font;
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => {
    const x = align === 'center' ? (w - widths[i]) / 2 : align === 'right' ? w - widths[i] : 0;
    ctx.fillText(line, Math.max(0, x), i * lh + lh / 2 + size * 0.06);
  });
  return { w, h, lines: lines.length, data: toAlpha4(ctx.getImageData(0, 0, w, h).data, w, h) };
}

export function toAlpha4(rgba, w, h) {
  const stride = (w + 1) >> 1;
  const out = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = rgba[(y * w + x) * 4 + 3];
      const nib = (a * 15 + 127) / 255 | 0;
      out[y * stride + (x >> 1)] |= x & 1 ? nib : nib << 4;
    }
  }
  return out;
}

/** Small LRU cache: the same lesson titles, prompts and labels are asked for again and again. */
const cache = new Map();
export function renderKhmerCached(opts) {
  const key = JSON.stringify([opts.text, opts.width, opts.size, opts.weight, opts.align, opts.maxLines, opts.lineHeight, opts.fit]);
  let hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  hit = renderKhmer(opts);
  cache.set(key, hit);
  if (cache.size > 800) cache.delete(cache.keys().next().value);
  return hit;
}

/** Binary reply for the board: "KM" u8 count, then per image u16 w, u16 h, u32 bytes, data (little-endian). */
export function packImages(images) {
  const parts = [Buffer.from([0x4b, 0x4d, images.length])];
  for (const im of images) {
    const head = Buffer.alloc(8);
    head.writeUInt16LE(im.w, 0); head.writeUInt16LE(im.h, 2); head.writeUInt32LE(im.data.length, 4);
    parts.push(head, im.data);
  }
  return Buffer.concat(parts);
}
