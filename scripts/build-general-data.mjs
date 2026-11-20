#!/usr/bin/env node
// General-question prompts for fine-tuning KELA's voice tutor beyond maths.
//
//   node scripts/build-general-data.mjs      # writes finetune/data/general/{train,valid,test}.jsonl
//
// Prompts are built with the same buildTutorPrompt the server uses in 'general' mode. Targets are the hand-written
// answers in lib/general-questions.js (not model output: see the note there) and KELA's curated replies for feelings,
// tiredness and personal information. ~15% of questions are held out for test, ~10% for val, by a hash of the text.
// Train/val are written in mlx-lm's layout (train.jsonl / valid.jsonl), ready for merge_improved.py.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTutorPrompt } from '../lib/tutor-prompt.js';
import { GENERAL_QA } from '../lib/general-questions.js';
import * as M from '../lib/tutor-moves.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fnv = (s) => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; };
const splitOf = (text) => { const h = fnv(text) % 20; return h < 3 ? 'test' : h < 5 ? 'val' : 'train'; };

export function buildGeneralData() {
  const items = [];
  for (const lang of ['km', 'en']) {
    for (const [message, target] of GENERAL_QA[lang]) items.push({ task: 'general', lang, message, target });
    for (const [task, pool, reply] of [['frustrated', M.CHILD_MESSAGES.frustrated, M.ENCOURAGE], ['tired', M.CHILD_MESSAGES.tired, M.REST], ['personal_info', M.CHILD_MESSAGES.personal, M.PRIVACY]]) {
      for (const message of pool[lang]) items.push({ task, lang, message, target: reply[lang] });
    }
  }
  const out = { train: [], val: [], test: [] };
  for (const it of items) {
    const split = splitOf(it.message);
    const { messages } = buildTutorPrompt({ mode: 'general', message: it.message, lang: it.lang });
    out[split].push({
      id: `general-${split}-${String(out[split].length + 1).padStart(4, '0')}`, split, source: 'authored', task: it.task, mode: 'general',
      lang: it.lang, topic: null, question_id: null,
      messages: [...messages, { role: 'assistant', content: it.target }],
      eval: { forbid_answer: false, answer_text: null, max_sentences: 4, language: it.lang, ends_with_question: false },
    });
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = buildGeneralData();
  const dir = path.join(root, 'finetune/data/general');
  fs.mkdirSync(dir, { recursive: true });
  for (const [split, rows] of Object.entries(out)) {
    fs.writeFileSync(path.join(dir, `${split === 'val' ? 'valid' : split}.jsonl`), rows.map((x) => JSON.stringify(x)).join('\n') + '\n');
  }
  console.log(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])));
}
