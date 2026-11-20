#!/usr/bin/env node
// Creates blank rating sheets for Khmer-speaking teachers from the current curriculum and curated tutor replies.
//   node scripts/make-rating-sheets.mjs        -> eval/rubrics/khmer_quality.csv, eval/rubrics/tutoring_rubric.csv
// Teachers fill the 1-5 columns (leave a row blank to skip). Then: node scripts/aggregate-ratings.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCurriculum } from '../lib/curriculum.js';
import { createTutor } from '../lib/tutor.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
const c = loadCurriculum();
const tutor = createTutor({ curriculum: c, llm: null, logger: { error() {} } });
const dir = path.join(root, 'eval/rubrics'); fs.mkdirSync(dir, { recursive: true });

// 1-5 scales: 1 = unusable, 3 = acceptable with edits, 5 = ready for children.
fs.writeFileSync(path.join(dir, 'khmer_quality.csv'), [
  'item_id,text_km,rater_id,correct_khmer_1to5,natural_1to5,child_level_1to5,maths_terms_1to5,suggested_fix',
  ...[...c.keys.values()].map((k) => [k.id, q(k.explanation_km), '', '', '', '', '', ''].join(',')),
].join('\n') + '\n');

const rows = [];
for (const [id, question] of c.questions) {
  const key = c.keys.get(id);
  const wrong = question.options.findIndex((_, i) => i !== key.answer);
  for (const [label, call] of [['hint1', { mode: 'hint', hintLevel: 1 }], ['hint2', { mode: 'hint', hintLevel: 2 }], ['explain_wrong', { mode: 'explain_wrong', selectedAnswer: wrong }], ['praise', { mode: 'praise_correct', selectedAnswer: key.answer }]]) {
    const out = await tutor.respond({ ...call, questionId: id, lang: 'km' });
    rows.push([`${id}:${label}`, q(question.prompt_km), q(out.reply), out.source, '', '', '', '', '', ''].join(','));
  }
}
fs.writeFileSync(path.join(dir, 'tutoring_rubric.csv'), ['item_id,question_km,reply_km,source,rater_id,maths_correct_1to5,helpful_step_1to5,guides_not_tells_1to5,child_appropriate_1to5,notes', ...rows].join('\n') + '\n');
console.log(`wrote ${c.keys.size} Khmer-quality rows and ${rows.length} tutoring rows to eval/rubrics/`);
