#!/usr/bin/env node
// Khmer sentences a child may say to KELA, for training the speech recogniser (speech/build_asr_synth.py):
// lesson questions read aloud, the answer options, the hand-written general questions and the child-message pools.
//   node scripts/export-asr-text.mjs > data/asr/texts.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GENERAL_QA } from '../lib/general-questions.js';
import { CHILD_MESSAGES } from '../lib/tutor-moves.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = { lesson: [], options: [], general: GENERAL_QA.km.map(([q]) => q), child: [] };
for (const f of fs.readdirSync(path.join(root, 'data')).filter((f) => /^lesson_\d+\.json$/.test(f))) {
  const lesson = JSON.parse(fs.readFileSync(path.join(root, 'data', f), 'utf8'));
  for (const q of lesson.questions) {
    if (q.tts_text || q.prompt_km) out.lesson.push(q.tts_text || q.prompt_km);
    for (const o of q.options || []) out.options.push(typeof o === 'string' ? o : o.text ?? o.km ?? '');
  }
}
for (const [k, v] of Object.entries(CHILD_MESSAGES)) {
  if (k === 'concept') for (const t of Object.values(v)) out.child.push(...t.km);
  else out.child.push(...v.km);
}
for (const k of Object.keys(out)) out[k] = [...new Set(out[k].map((s) => String(s).trim()).filter(Boolean))];
process.stdout.write(JSON.stringify(out, null, 1));
