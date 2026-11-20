#!/usr/bin/env node
// SYNTHETIC student simulator. Produces events in the same schema as the live event store.
// It exists ONLY to exercise the Phase 5 pipeline end to end. Nothing it produces is evidence about real
// children: the labels the model learns are a function of this simulator's own assumptions.
//   node scripts/simulate-students.mjs --students 600 --seed 7 --out var/synthetic_events.jsonl
import fs from 'node:fs';
import path from 'node:path';
import { loadCurriculum } from '../lib/curriculum.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

export function simulate({ students = 600, seed = 7 } = {}) {
  const r = rng(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const c = loadCurriculum();
  const byTopic = new Map();
  for (const q of c.questions.values()) { if (!byTopic.has(q.topic)) byTopic.set(q.topic, []); byTopic.get(q.topic).push(q); }
  const topics = [...byTopic.keys()];
  const events = []; let clock = Date.parse('2026-01-05T08:00:00Z');
  for (let s = 0; s < students; s++) {
    const id = `sim_${String(s).padStart(5, '0')}`;
    const ability = gauss() * 0.9;                       // general maths ability
    const learn = 0.05 + r() * 0.25;                     // how quickly practice helps
    const hintProp = 0.1 + r() * 0.7;                    // how readily this child asks for hints
    const guess = 0.15 + r() * 0.15;                     // chance of a lucky guess
    const skill = Object.fromEntries(topics.map((t) => [t, ability + gauss() * 0.6 - 0.3]));
    const sessions = 3 + Math.floor(r() * 6);
    for (let ses = 0; ses < sessions; ses++) {
      clock += 86_400_000 * (1 + Math.floor(r() * 3));
      const chosen = topics.filter(() => r() < 0.5); if (!chosen.length) chosen.push(topics[Math.floor(r() * topics.length)]);
      for (const t of chosen) {
        const pool = [...byTopic.get(t)].sort(() => r() - 0.5).slice(0, 3 + Math.floor(r() * 5));
        for (const q of pool) {
          let attempt = 1; let hints = 0;
          for (;;) {
            if (r() < hintProp * sigmoid(-skill[t] + q.difficulty - 2)) { hints++; events.push({ v: 1, ts: new Date(clock += 20_000).toISOString(), type: 'hint', student_id: id, question_id: q.id, level: Math.min(3, hints), source: 'sim' }); }
            const p = guess + (1 - guess) * sigmoid(1.6 * (skill[t] + 0.35 * hints - 0.8 * (q.difficulty - 1.8)));
            const correct = r() < p;
            events.push({ v: 1, ts: new Date(clock += 30_000).toISOString(), type: 'answer', student_id: id, question_id: q.id, topic: t, difficulty: q.difficulty, correct, selected: 0, attempt, hints_used: hints });
            skill[t] += learn * (correct ? 0.5 : 1) * 0.35;      // practice helps, especially after mistakes
            if (correct || attempt >= 3 || r() < 0.35) break;
            attempt++; hints = 0;
          }
        }
      }
    }
  }
  return events;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const out = path.resolve(opt('out', 'var/synthetic_events.jsonl'));
  const ev = simulate({ students: Number(opt('students', 600)), seed: Number(opt('seed', 7)) });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, ev.map((e) => JSON.stringify(e)).join('\n') + '\n');
  console.log(`wrote ${ev.length} synthetic events (${new Set(ev.map((e) => e.student_id)).size} students) to ${out}  [SYNTHETIC - not real children]`);
}
