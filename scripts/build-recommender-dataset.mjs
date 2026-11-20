#!/usr/bin/env node
// events.jsonl -> CSV of (past-only features, future-outcome label), one row per student/topic/moment.
//   node scripts/build-recommender-dataset.mjs var/synthetic_events.jsonl ml/data/dataset.csv [--step 2]
import fs from 'node:fs';
import path from 'node:path';
import { FEATURES, LABELS, MIN_ANSWERS, FUTURE_WINDOW, computeFeatures, futureLabel } from '../lib/features.js';

export function buildRows(events, step = 2) {
  const byStudent = new Map();
  for (const e of events) if (e.type === 'answer' && e.student_id) { if (!byStudent.has(e.student_id)) byStudent.set(e.student_id, []); byStudent.get(e.student_id).push(e); }
  const rows = [];
  for (const [student, all] of byStudent) {
    const topics = new Map();
    all.forEach((e, idx) => { if (!topics.has(e.topic)) topics.set(e.topic, []); topics.get(e.topic).push({ e, idx }); });
    for (const [topic, items] of topics) {
      for (let k = MIN_ANSWERS; k + FUTURE_WINDOW <= items.length; k += step) {
        const past = items.slice(0, k).map((x) => x.e);
        const globalPast = all.slice(0, items[k - 1].idx + 1);
        const f = computeFeatures(topic, past, globalPast);
        rows.push({ student_id: student, topic, ...f, label: futureLabel(items.slice(k, k + FUTURE_WINDOW).map((x) => x.e)) });
      }
    }
  }
  return rows;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const [inp, out] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const si = process.argv.indexOf('--step'); const step = si >= 0 ? Number(process.argv[si + 1]) : 2;
  if (!inp || !out) { console.error('Usage: build-recommender-dataset.mjs <events.jsonl> <out.csv> [--step N]'); process.exit(2); }
  const events = fs.readFileSync(inp, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const rows = buildRows(events, step);
  const head = ['student_id', 'topic', ...FEATURES, 'label'];
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, [head.join(','), ...rows.map((r) => head.map((h) => r[h]).join(','))].join('\n') + '\n');
  const dist = Object.fromEntries(LABELS.map((l) => [l, rows.filter((r) => r.label === l).length]));
  console.log(`wrote ${rows.length} rows, ${new Set(rows.map((r) => r.student_id)).size} students -> ${out}`, dist);
}
