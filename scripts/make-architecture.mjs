// Renders a simple, icon-based KELA architecture diagram to docs/kela-architecture.png
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
GlobalFonts.registerFromPath(path.join(root, 'assets/fonts/Nunito-700.ttf'), 'Nunito');
GlobalFonts.registerFromPath(path.join(root, 'assets/fonts/Nunito-900.ttf'), 'NunitoBlack');

const S = 2, W = 2000, H = 1150;
const c = createCanvas(W * S, H * S);
const g = c.getContext('2d');
g.scale(S, S);

const C = {
  bg: '#fdf6ec', ink: '#26224a', muted: '#6a668c',
  purple: '#5b3fd0', purpleSoft: '#ece6ff', apiFill: '#f4f0ff',
  green: '#2f7d3b', greenSoft: '#e8f4e4',
  orange: '#e0652b', orangeSoft: '#fff0e8', grey: '#8d8aa8',
};
g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
g.lineCap = 'round'; g.lineJoin = 'round';

// ---------- helpers
function box(x, y, w, h, { fill = '#fff', stroke = C.ink, lw = 3, dash = false, r = 18 } = {}) {
  g.beginPath(); g.roundRect(x, y, w, h, r);
  g.fillStyle = fill; g.fill();
  g.setLineDash(dash ? [10, 8] : []); g.lineWidth = lw; g.strokeStyle = stroke; g.stroke(); g.setLineDash([]);
}
function text(t, x, y, { size = 22, font = 'Nunito', color = C.ink, align = 'left', maxW = 9999 } = {}) {
  let s = size; g.font = `${s}px ${font}`;
  while (g.measureText(t).width > maxW && s > 14) { s--; g.font = `${s}px ${font}`; }
  g.fillStyle = color; g.textAlign = align; g.fillText(t, x, y);
}
function arrow(x1, y1, x2, y2, { color = C.purple, both = false, dash = false, label = '' } = {}) {
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 4; g.setLineDash(dash ? [10, 8] : []);
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.setLineDash([]);
  const head = (x, y, d) => { g.beginPath(); g.moveTo(x, y); g.lineTo(x - d * 16, y - 9); g.lineTo(x - d * 16, y + 9); g.closePath(); g.fill(); };
  head(x2, y2, Math.sign(x2 - x1)); if (both) head(x1, y1, Math.sign(x1 - x2));
  if (label) text(label, (x1 + x2) / 2, y1 - 12, { size: 18, color: C.muted, align: 'center' });
}

// ---------- icons (white line art on a coloured disc)
const ICONS = {
  browser(s) { g.strokeRect(-s, -s * .75, s * 2, s * 1.5); g.beginPath(); g.moveTo(-s, -s * .3); g.lineTo(s, -s * .3); g.stroke(); dot(-s * .7, -s * .52); dot(-s * .4, -s * .52); },
  chip(s) { g.strokeRect(-s * .6, -s * .6, s * 1.2, s * 1.2); for (const p of [-.3, .3]) { g.beginPath(); g.moveTo(p * s, -s * .6); g.lineTo(p * s, -s); g.moveTo(p * s, s * .6); g.lineTo(p * s, s); g.moveTo(-s * .6, p * s); g.lineTo(-s, p * s); g.moveTo(s * .6, p * s); g.lineTo(s, p * s); g.stroke(); } },
  server(s) { for (const y of [-s * .85, s * .1]) { g.strokeRect(-s, y, s * 2, s * .75); dot(-s * .6, y + s * .375); dot(-s * .3, y + s * .375); } },
  check(s) { g.beginPath(); g.arc(0, 0, s, 0, 7); g.stroke(); g.beginPath(); g.moveTo(-s * .45, 0); g.lineTo(-s * .1, s * .35); g.lineTo(s * .5, -s * .3); g.stroke(); },
  chat(s) { g.beginPath(); g.roundRect(-s, -s * .8, s * 2, s * 1.3, 8); g.stroke(); g.beginPath(); g.moveTo(-s * .4, s * .5); g.lineTo(-s * .5, s * .95); g.lineTo(s * .05, s * .5); g.stroke(); },
  mic(s) { g.beginPath(); g.roundRect(-s * .3, -s, s * .6, s * 1.3, s * .3); g.stroke(); g.beginPath(); g.arc(0, 0, s * .6, 0.1 * Math.PI, 0.9 * Math.PI); g.stroke(); g.beginPath(); g.moveTo(0, s * .6); g.lineTo(0, s * .95); g.stroke(); },
  chart(s) { [[-.7, .4], [-.15, .9], [.4, .65]].forEach(([x, h]) => g.strokeRect(x * s, s * .8 - h * s * 1.6, s * .4, h * s * 1.6)); },
  book(s) { g.beginPath(); g.moveTo(0, -s * .6); g.quadraticCurveTo(-s * .6, -s * .9, -s, -s * .6); g.lineTo(-s, s * .7); g.quadraticCurveTo(-s * .6, s * .4, 0, s * .7); g.quadraticCurveTo(s * .6, s * .4, s, s * .7); g.lineTo(s, -s * .6); g.quadraticCurveTo(s * .6, -s * .9, 0, -s * .6); g.lineTo(0, s * .7); g.stroke(); },
  spark(s) { const star = (x, y, r) => { g.beginPath(); g.moveTo(x, y - r); g.quadraticCurveTo(x, y, x + r, y); g.quadraticCurveTo(x, y, x, y + r); g.quadraticCurveTo(x, y, x - r, y); g.quadraticCurveTo(x, y, x, y - r); g.closePath(); g.stroke(); }; star(-s * .15, s * .1, s * .8); star(s * .6, -s * .6, s * .35); },
  wave(s) { [.3, .7, 1, .6, .85, .4].forEach((h, i) => { const x = (-.9 + i * .36) * s; g.beginPath(); g.moveTo(x, -h * s * .8); g.lineTo(x, h * s * .8); g.stroke(); }); },
  db(s) { const e = (y) => { g.beginPath(); g.ellipse(0, y, s * .8, s * .28, 0, 0, 7); g.stroke(); }; g.beginPath(); g.moveTo(-s * .8, -s * .6); g.lineTo(-s * .8, s * .6); g.moveTo(s * .8, -s * .6); g.lineTo(s * .8, s * .6); g.stroke(); e(-s * .6); g.beginPath(); g.ellipse(0, s * .6, s * .8, s * .28, 0, 0, Math.PI); g.stroke(); g.beginPath(); g.ellipse(0, 0, s * .8, s * .28, 0, 0, Math.PI); g.stroke(); },
  cloud(s) { g.beginPath(); g.arc(-s * .4, s * .1, s * .45, Math.PI * .5, Math.PI * 1.5); g.arc(0, -s * .2, s * .6, Math.PI, Math.PI * 2); g.arc(s * .45, s * .1, s * .45, Math.PI * 1.5, Math.PI * .5); g.closePath(); g.stroke(); },
  lock(s) { g.strokeRect(-s * .7, -s * .1, s * 1.4, s * .95); g.beginPath(); g.arc(0, -s * .1, s * .45, Math.PI, 0); g.stroke(); },
  user(s) { g.beginPath(); g.arc(0, -s * .4, s * .35, 0, 7); g.stroke(); g.beginPath(); g.arc(0, s * .85, s * .8, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); },
};
function dot(x, y) { g.beginPath(); g.arc(x, y, 2.5, 0, 7); g.fillStyle = g.strokeStyle; g.fill(); }
function icon(name, cx, cy, { r = 34, color = C.purple } = {}) {
  g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fillStyle = color; g.fill();
  g.save(); g.translate(cx, cy); g.strokeStyle = '#fff'; g.lineWidth = 3.2; g.setLineDash([]);
  ICONS[name](r * .5); g.restore();
}
// A card: icon disc on the left, bold title, one short subtitle.
function card(x, y, w, h, { ic, title, sub, color, fill, stroke, dash = false, badge = false }) {
  box(x, y, w, h, { fill, stroke, dash });
  icon(ic, x + 56, y + h / 2, { color });
  text(title, x + 108, y + h / 2 - 4, { size: 28, font: 'NunitoBlack', color: C.ink, maxW: w - 124 });
  text(sub, x + 108, y + h / 2 + 28, { size: 21, color: C.muted, maxW: w - 124 });
  if (badge) { icon('lock', x + w - 6, y + 6, { r: 22, color: C.orange }); }
}

// ---------- title
text('KELA System Architecture', 40, 62, { size: 48, font: 'NunitoBlack' });
text('How the app, the board and the AI models connect', 40, 100, { size: 24, color: C.muted });

// ---------- geometry
const top = 200, pitch = 150, rh = 122;
const rowY = (i) => top + i * pitch;
const cx = 30, cw = 300, kx = 380, kw = 90, ax = 520, aw = 800, rx = 545, rw = 750, sx = 1470, sw = 480;
const bottomRow = rowY(4) + rh;

text('CLIENTS', cx, 178, { size: 20, font: 'NunitoBlack', color: C.purple });
text('SERVER', ax, 178, { size: 20, font: 'NunitoBlack', color: C.purple });
text('MODELS AND DATA', sx, 178, { size: 20, font: 'NunitoBlack', color: C.green });

// ---------- clients
const webH = rowY(2) + rh - top;
box(cx, top, cw, webH, { fill: C.purpleSoft, stroke: C.purple });
icon('browser', cx + cw / 2, top + 100, { r: 54 });
text('Web app', cx + cw / 2, top + 215, { size: 32, font: 'NunitoBlack', align: 'center' });
text('Runs in the browser', cx + cw / 2, top + 250, { size: 21, color: C.muted, align: 'center' });
text('Progress saved on', cx + cw / 2, top + 320, { size: 20, color: C.orange, align: 'center' });
text('this device only', cx + cw / 2, top + 346, { size: 20, color: C.orange, align: 'center' });

const espY = rowY(3);
box(cx, espY, cw, rh, { fill: C.purpleSoft, stroke: C.purple });
icon('chip', cx + 56, espY + rh / 2, { r: 36 });
text('ESP32 board', cx + 108, espY + rh / 2 - 4, { size: 28, font: 'NunitoBlack', maxW: 180 });
text('Touchscreen', cx + 108, espY + rh / 2 + 28, { size: 21, color: C.muted });

// ---------- Caddy (cloud only)
const kh = espY + rh - top;
box(kx, top, kw, kh, { fill: '#fff', stroke: C.grey, dash: true });
icon('lock', kx + kw / 2, top + kh / 2 - 60, { r: 30, color: C.grey });
g.save(); g.translate(kx + kw / 2 + 6, top + kh / 2 + 105); g.rotate(-Math.PI / 2);
text('HTTPS (cloud only)', 0, 0, { size: 21, font: 'NunitoBlack', color: C.muted, align: 'center' }); g.restore();

// ---------- server container
box(ax, 130, aw, bottomRow - 130 + 25, { fill: C.apiFill, stroke: C.purple, lw: 4, r: 24 });
icon('server', ax + 52, 163, { r: 26 });
text('KELA API', ax + 92, 175, { size: 30, font: 'NunitoBlack', color: C.purple });
text('Node.js + Express', ax + 270, 174, { size: 21, color: C.muted });

const rows = [
  ['check', 'Lessons & answers', 'Checks answers on the server'],
  ['chat', 'Tutor', 'Hints and chat'],
  ['mic', 'Voice', 'Talk, listen, speak'],
  ['chip', 'Device API', 'Routes for the board'],
  ['chart', 'Progress', 'Event log and recommendations'],
];
rows.forEach(([ic, title, sub], i) => card(rx, rowY(i), rw, rh, { ic, title, sub, color: C.purple, fill: '#fff', stroke: C.purple }));

// ---------- services
const svcs = [
  ['book', 'Curriculum', 'Questions and private answer keys', true],
  ['spark', 'Gemma tutor', 'Local model with KELA LoRA', false],
  ['wave', 'Khmer speech', 'Speech to text and text to speech', false],
  ['cloud', 'Gemini (optional)', 'Fallback, currently off', false],
  ['db', 'Local files', 'Event log and recommender', false],
];
svcs.forEach(([ic, title, sub, badge], i) => {
  const y = rowY(i);
  if (i === 3) card(sx, y, sw, rh, { ic, title, sub, color: C.grey, fill: '#fff', stroke: C.grey, dash: true });
  else card(sx, y, sw, rh, { ic, title, sub, color: C.green, fill: C.greenSoft, stroke: C.green, badge });
});
// arrows from server rows to services
[[0, 'read', false], [1, 'ask', true], [2, 'audio', true], [4, 'save', false]].forEach(([i, label, both]) =>
  arrow(rx + rw, rowY(i) + rh / 2, sx, rowY(i) + rh / 2, { color: C.green, both, label }));
// dashed Gemini links to tutor and speech
g.strokeStyle = C.grey; g.lineWidth = 3.5; g.setLineDash([10, 8]);
const gx = sx + sw + 22;
g.beginPath(); g.moveTo(sx + sw, rowY(3) + rh / 2); g.lineTo(gx, rowY(3) + rh / 2); g.lineTo(gx, rowY(1) + rh / 2); g.lineTo(sx + sw, rowY(1) + rh / 2); g.stroke();
g.beginPath(); g.moveTo(gx, rowY(2) + rh / 2); g.lineTo(sx + sw, rowY(2) + rh / 2); g.stroke(); g.setLineDash([]);

// ---------- client arrows (drawn last, over the borders)
arrow(cx + cw, rowY(1) + rh / 2, kx, rowY(1) + rh / 2, { label: '' });
arrow(kx + kw, rowY(1) + rh / 2, ax, rowY(1) + rh / 2);
arrow(cx + cw, espY + rh / 2, kx, espY + rh / 2);
arrow(kx + kw, espY + rh / 2, rx, espY + rh / 2);

// ---------- facts strip
const by = bottomRow + 80, bw = 465, bh = 100, gap = 20;
[
  ['lock', 'Answer keys never', 'leave the server', C.orange],
  ['user', 'No accounts or', 'login yet', C.purple],
  ['cloud', 'Caddy adds HTTPS', 'in the cloud setup', C.grey],
  ['chart', 'Recommendations', 'use demo data', C.green],
].forEach(([ic, a, b, col], i) => {
  const x = 30 + i * (bw + gap);
  box(x, by, bw, bh, { fill: '#fff', stroke: col, lw: 2.5 });
  icon(ic, x + 52, by + bh / 2, { r: 30, color: col });
  text(a, x + 100, by + bh / 2 - 4, { size: 23, font: 'NunitoBlack', maxW: bw - 116 });
  text(b, x + 100, by + bh / 2 + 24, { size: 21, color: C.muted, maxW: bw - 116 });
});

const out = path.join(root, 'docs/kela-architecture.png');
fs.writeFileSync(out, c.toBuffer('image/png'));
console.log('wrote', out);
