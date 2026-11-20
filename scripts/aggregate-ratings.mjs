#!/usr/bin/env node
// Summarises teacher ratings: per-criterion mean, share of 4-5 scores, worst items, and agreement between raters.
//   node scripts/aggregate-ratings.mjs [eval/rubrics/khmer_quality.csv eval/rubrics/tutoring_rubric.csv]
import fs from 'node:fs';

function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') inQ = false; else cell += ch; }
    else if (ch === '"') inQ = true; else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [h, ...b] = rows.filter((r) => r.some(Boolean));
  return b.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ''])));
}
const files = process.argv.slice(2).length ? process.argv.slice(2) : ['eval/rubrics/khmer_quality.csv', 'eval/rubrics/tutoring_rubric.csv'];
for (const f of files) {
  if (!fs.existsSync(f)) { console.log(`${f}: missing (run scripts/make-rating-sheets.mjs)`); continue; }
  const rows = parseCsv(fs.readFileSync(f, 'utf8'));
  const cols = Object.keys(rows[0] || {}).filter((k) => k.endsWith('_1to5'));
  const rated = rows.filter((r) => r.rater_id && cols.some((c) => r[c]));
  console.log(`\n${f}: ${rated.length} rated rows of ${rows.length}, ${new Set(rated.map((r) => r.rater_id)).size} rater(s)`);
  if (!rated.length) { console.log('  No ratings yet - nothing to report.'); continue; }
  for (const c of cols) {
    const v = rated.map((r) => Number(r[c])).filter((x) => x >= 1 && x <= 5);
    if (v.length) console.log(`  ${c.padEnd(28)} n=${String(v.length).padEnd(4)} mean ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)}   scored 4-5: ${((100 * v.filter((x) => x >= 4).length) / v.length).toFixed(0)}%`);
  }
  const by = new Map();
  for (const r of rated) { const m = cols.map((c) => Number(r[c])).filter(Boolean); if (m.length) by.set(r.item_id, [...(by.get(r.item_id) || []), m.reduce((a, b) => a + b, 0) / m.length]); }
  const worst = [...by].map(([id, v]) => [id, v.reduce((a, b) => a + b, 0) / v.length]).sort((a, b) => a[1] - b[1]).slice(0, 5);
  console.log('  lowest-rated items:', worst.map(([id, s]) => `${id} (${s.toFixed(1)})`).join(', '));
  const multi = [...by].filter(([, v]) => v.length > 1);
  if (multi.length) console.log(`  rater agreement: mean absolute gap between raters ${(multi.map(([, v]) => Math.max(...v) - Math.min(...v)).reduce((a, b) => a + b, 0) / multi.length).toFixed(2)} points (${multi.length} items rated twice+)`);
}
