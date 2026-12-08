// Renders the 4-phase project timeline as a slide-friendly PNG: docs/kela-roadmap.png
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
GlobalFonts.registerFromPath(path.join(root, 'assets/fonts/Nunito-700.ttf'), 'Nunito');
GlobalFonts.registerFromPath(path.join(root, 'assets/fonts/Nunito-900.ttf'), 'NunitoBlack');

// Each phase spans one month step: Aug->Sep, Sep->Oct, Oct->Nov, Nov->Dec.
// Task start/end are fractions (0-1) of that month, so bars stay short.
const months = ['Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const phases = [
  { name: 'Phase 1', title: 'Market Research', tasks: [
    ['Interview', 0, 0.55], ['Analyze target audience', 0.45, 1]] },
  { name: 'Phase 2', title: 'Ideation Design', tasks: [
    ['Initialize solution', 0, 0.4], ['Figma design', 0.25, 0.7],
    ['Feature implementation', 0.5, 1], ['Methodology', 0.7, 1]] },
  { name: 'Phase 3', title: 'Prototype Set Up', tasks: [
    ['Implement the whole feature on web base', 0, 1], ['3D print design', 0.4, 1]] },
  { name: 'Phase 4', title: 'IoT Integration', tasks: [
    ['Buy components', 0, 0.45], ['Component integration', 0.3, 0.85],
    ['Testing stage & hosting', 0.5, 1]] },
];

const S = 2;                       // pixel scale for sharp output
const W = 1900, left = 250, right = 40, top = 90, rowH = 34, barH = 24, axisH = 50;
const rows = phases.reduce((n, p) => n + p.tasks.length, 0);
const H = top + rows * rowH + phases.length * 14 + axisH;
const monthW = (W - left - right) / (months.length - 1);

const c = createCanvas(W * S, H * S);
const g = c.getContext('2d');
g.scale(S, S);
g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);

g.fillStyle = '#1f3d1f'; g.font = '30px NunitoBlack'; g.textAlign = 'center';
g.fillText('KELA Development Roadmap', W / 2, 46);

const xAt = (m, f) => left + (m + f) * monthW;
const bandColors = ['#e6f0e0', '#ffffff'];
const barColors = ['#2e6b2e', '#2e6b2e', '#2e6b2e', '#2e6b2e'];

let y = top;
const bodyTop = top;
phases.forEach((p, i) => {
  const h = p.tasks.length * rowH + 14;
  g.fillStyle = bandColors[i % 2]; g.fillRect(12, y, W - 24, h);

  g.textAlign = 'left'; g.fillStyle = '#0b3d91'; g.font = '19px NunitoBlack';
  g.fillText(p.name, 28, y + h / 2 - 4);
  g.fillStyle = '#1f3d1f'; g.font = '16px Nunito';
  g.fillText(p.title, 28, y + h / 2 + 18);

  p.tasks.forEach(([label, a, b], k) => {
    const x1 = xAt(i, a), x2 = xAt(i, b), by = y + 7 + k * rowH + (rowH - barH) / 2;
    g.fillStyle = barColors[i]; g.strokeStyle = '#1b4a1b'; g.lineWidth = 1.5;
    g.beginPath(); g.roundRect(x1, by, x2 - x1, barH, 5); g.fill(); g.stroke();
    g.font = '14px Nunito'; g.textAlign = 'left';
    const tw = g.measureText(label).width;
    if (tw + 16 <= x2 - x1) { g.fillStyle = '#fff'; g.fillText(label, x1 + 8, by + barH / 2 + 5); }
    else if (x2 + tw + 14 < W - right) { g.fillStyle = '#1f3d1f'; g.fillText(label, x2 + 8, by + barH / 2 + 5); }
    else { g.fillStyle = '#1f3d1f'; g.textAlign = 'right'; g.fillText(label, x1 - 8, by + barH / 2 + 5); }
  });
  y += h;
});

// Month gridlines and axis labels
g.strokeStyle = '#555'; g.lineWidth = 1; g.textAlign = 'center';
months.forEach((m, i) => {
  const x = xAt(i, 0);
  g.beginPath(); g.moveTo(x, bodyTop - 6); g.lineTo(x, y + 8); g.stroke();
  g.fillStyle = '#222'; g.font = '17px Nunito'; g.fillText(m, x, y + 32);
});

const out = path.join(root, 'docs/kela-roadmap.png');
fs.writeFileSync(out, c.toBuffer('image/png'));
console.log(`wrote ${out} (${W * S}x${H * S})`);
