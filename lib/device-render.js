// Pixel renderer for small devices (ESP32 + 320x240 display running LVGL).
// Microcontroller font engines cannot shape Khmer script, so a hidden Chromium draws the text with the web app's fonts
// (Kantumruy Pro / Nunito) and the device receives ready-to-draw bitmaps.
//
// Binary format (little endian):  u16 width, u16 height, then pixels
//   text   -> 1 byte per pixel  (alpha, LVGL LV_IMG_CF_ALPHA_8BIT; the device tints it)
//   mascot -> 3 bytes per pixel (RGB565 low byte, high byte, alpha; LVGL LV_IMG_CF_TRUE_COLOR_ALPHA)
import fs from 'node:fs';
import path from 'node:path';
import { findBrowser } from './device-screen.js';

const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Kantumruy+Pro:wght@400;500;600;700&family=Nunito:wght@600;700;800;900&display=block';
const MAX_W = 320;
const MAX_H = 240;

function mascotSvg(root, mood) {
  const src = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const m = src.match(/const MASCOT_SVG = `([\s\S]*?)`;/);
  if (!m) throw new Error('MASCOT_SVG not found in app.js');
  let svg = m[1].replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" ');
  // The web app hides these parts with CSS depending on mood; do the same here.
  if (mood !== 'think') svg = svg.replace(/<g class="k-think">[\s\S]*?<\/g>/, '');
  if (mood === 'cheer') svg = svg.replace(/<path class="k-smile"[^>]*\/>/, '');
  else svg = svg.replace(/<ellipse class="k-mouth-open"[^>]*\/>/, '');
  return svg;
}

const PAGE_JS = `
window.renderText = async ({ text, size, weight, family, maxW, maxLines, align }) => {
  const fam = family === 'math'
    ? '"Nunito","Kantumruy Pro","Khmer UI","Leelawadee UI",sans-serif'
    : '"Kantumruy Pro","Nunito","Khmer UI","Leelawadee UI",sans-serif';
  const font = weight + ' ' + size + 'px ' + fam;
  try { await document.fonts.load(font, text); } catch {}
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  g.font = font;
  // Khmer has no spaces between words: break on ICU word boundaries.
  const seg = new Intl.Segmenter('km', { granularity: 'word' });
  const lines = [];
  for (const para of String(text).split('\\n')) {
    let line = '';
    for (const { segment } of seg.segment(para)) {
      const trial = line + segment;
      if (line && g.measureText(trial).width > maxW) { lines.push(line.trimEnd()); line = segment.trimStart(); }
      else line = trial;
    }
    lines.push(line);
  }
  let shown = lines.slice(0, maxLines);
  if (lines.length > maxLines) {
    let last = shown[maxLines - 1];
    while (last && g.measureText(last + '…').width > maxW) last = last.slice(0, -1);
    shown[maxLines - 1] = last + '…';
  }
  const lineH = Math.ceil(size * 1.55);
  const textW = Math.ceil(Math.max(1, ...shown.map((l) => g.measureText(l).width))) + 2;
  const w = align === 'left' ? textW : Math.min(maxW, textW);
  const width = align === 'center' ? maxW : Math.min(w, maxW);
  const h = lineH * shown.length;
  c.width = width; c.height = h;
  g.font = font; g.fillStyle = '#000'; g.textBaseline = 'middle';
  g.textAlign = align === 'center' ? 'center' : 'left';
  shown.forEach((l, i) => g.fillText(l, align === 'center' ? width / 2 : 1, i * lineH + lineH / 2 + size * 0.05));
  const px = g.getImageData(0, 0, width, h).data;
  const out = new Uint8Array(width * h);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4 + 3];
  let s = ''; for (let i = 0; i < out.length; i += 8192) s += String.fromCharCode.apply(null, out.subarray(i, i + 8192));
  return { w: width, h, b64: btoa(s) };
};
window.renderSvg = async (svg, size) => {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0, size, size);
  const px = g.getImageData(0, 0, size, size).data;
  const out = new Uint8Array(size * size * 3);
  for (let i = 0, j = 0; i < px.length; i += 4, j += 3) {
    const v = ((px[i] >> 3) << 11) | ((px[i + 1] >> 2) << 5) | (px[i + 2] >> 3);
    out[j] = v & 255; out[j + 1] = v >> 8; out[j + 2] = px[i + 3];
  }
  let s = ''; for (let i = 0; i < out.length; i += 8192) s += String.fromCharCode.apply(null, out.subarray(i, i + 8192));
  return { w: size, h: size, b64: btoa(s) };
};`;

function pack({ w, h, b64 }) {
  const body = Buffer.from(b64, 'base64');
  const head = Buffer.alloc(4);
  head.writeUInt16LE(w, 0);
  head.writeUInt16LE(h, 2);
  return Buffer.concat([head, body]);
}

export function createDeviceRenderer({ root }) {
  let ready = null;
  let queue = Promise.resolve();
  const cache = new Map();

  async function start() {
    const exe = findBrowser();
    if (!exe) throw new Error('No Chromium/Chrome/Edge found. Set CHROME_PATH to a browser executable.');
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ executablePath: exe, headless: true });
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${FONT_CSS}"></head><body></body></html>`, { waitUntil: 'load', timeout: 15000 }).catch(() => {});
    await page.addScriptTag({ content: PAGE_JS });
    return { browser, page };
  }

  function run(key, fn) {
    if (cache.has(key)) return Promise.resolve(cache.get(key));
    const job = queue.then(async () => {
      if (cache.has(key)) return cache.get(key);
      if (!ready) ready = start().catch((e) => { ready = null; throw e; });
      const buf = pack(await fn((await ready).page));
      if (cache.size >= 400) cache.delete(cache.keys().next().value);
      cache.set(key, buf);
      return buf;
    });
    queue = job.catch(() => {});
    return job;
  }

  return {
    text(opts) {
      const o = {
        text: String(opts.text ?? '').slice(0, 600),
        size: clamp(opts.size, 8, 64, 16),
        weight: clamp(opts.weight, 300, 900, 600),
        family: opts.family === 'math' ? 'math' : 'km',
        maxW: clamp(opts.maxW, 8, MAX_W, 300),
        maxLines: clamp(opts.maxLines, 1, 12, 2),
        align: ['left', 'center'].includes(opts.align) ? opts.align : 'left',
      };
      if (!o.text.trim()) o.text = ' ';
      if (Math.ceil(o.size * 1.55) * o.maxLines > MAX_H) o.maxLines = Math.max(1, Math.floor(MAX_H / Math.ceil(o.size * 1.55)));
      return run('t' + JSON.stringify(o), (page) => page.evaluate((a) => window.renderText(a), o));
    },
    mascot(opts) {
      const size = clamp(opts.size, 16, 160, 48);
      const mood = ['happy', 'cheer', 'think'].includes(opts.mood) ? opts.mood : 'happy';
      return run(`m${size}${mood}`, (page) => page.evaluate(([svg, s]) => window.renderSvg(svg, s), [mascotSvg(root, mood), size]));
    },
  };
}

function clamp(v, lo, hi, def) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
}
