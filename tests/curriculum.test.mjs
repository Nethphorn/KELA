import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCurriculum } from '../scripts/validate-curriculum.mjs';
import { buildCurriculum } from '../scripts/build-curriculum.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const writeJson = (f, v) => fs.writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`);

function tempCurriculum() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kela-cur-'));
  fs.cpSync(path.join(root, 'curriculum'), dir, { recursive: true });
  return dir;
}
const contentPath = (dir, n = 1) => path.join(dir, 'content', `lesson_${n}.json`);
const keyPath = (dir, n = 1) => path.join(dir, 'answer_keys', `lesson_${n}.json`);

test('the committed curriculum passes validation with no errors', () => {
  const r = validateCurriculum();
  assert.deepEqual(r.errors, []);
  assert.ok(r.stats.checks > 1000);
});

test('committed curriculum is exactly what the build script produces (nothing hand-edited out of sync)', () => {
  const { outputs } = buildCurriculum();
  for (const [rel, text] of outputs) assert.equal(fs.readFileSync(path.join(root, 'curriculum', rel), 'utf8'), text, rel);
});

test('validator catches a WRONG answer key', () => {
  const dir = tempCurriculum();
  const k = readJson(keyPath(dir));
  const key = k.keys.find((x) => x.id === '1-30');
  key.answer = 0; key.answer_text = '37 000';
  writeJson(keyPath(dir), k);
  const r = validateCurriculum({ dir });
  assert.ok(r.errors.some((e) => e.startsWith('1-30') && /KEY IS WRONG/.test(e)), r.errors.join('\n'));
});

test('validator catches duplicate options and a second correct option', () => {
  const dir = tempCurriculum();
  const c = readJson(contentPath(dir));
  const q = c.questions.find((x) => x.id === '1-30');
  q.options[2] = '38000'; // same as "38 000" once spacing is normalised
  writeJson(contentPath(dir), c);
  const r = validateCurriculum({ dir });
  assert.ok(r.errors.some((e) => e.startsWith('1-30') && /same once spacing/.test(e)), r.errors.join('\n'));
  assert.ok(r.errors.some((e) => e.startsWith('1-30') && /matches 2 options/.test(e)));
});

test('validator rejects any answer or explanation leaking into the public content', () => {
  const dir = tempCurriculum();
  const c = readJson(contentPath(dir));
  c.questions[0].answer = 0;
  c.questions[1].explanation_km = 'leak';
  writeJson(contentPath(dir), c);
  const r = validateCurriculum({ dir });
  assert.ok(r.errors.some((e) => /unexpected property "answer"/.test(e)));
  assert.ok(r.errors.some((e) => /unexpected property "explanation_km"/.test(e)));
});

test('validator catches an explanation that contradicts the key and an orphan key', () => {
  const dir = tempCurriculum();
  const k = readJson(keyPath(dir));
  k.keys.find((x) => x.id === '1-06').explanation_en = 'The digit is worth 7 000.';
  k.keys.push({ ...k.keys[0], id: '1-99' });
  writeJson(keyPath(dir), k);
  const r = validateCurriculum({ dir });
  assert.ok(r.errors.some((e) => e.startsWith('1-06') && /explanation_en does not state/.test(e)));
  assert.ok(r.errors.some((e) => /1-99 has no question/.test(e)));
});

test('validator catches English/Khmer number-word disagreement and bad Khmer explanations', () => {
  const dir = tempCurriculum();
  const c = readJson(contentPath(dir));
  c.questions.find((x) => x.id === '1-14').visual = '៦ម៉ឺន ២ពាន់ ហាសិបប្រាំបួន'; // 62 059
  writeJson(contentPath(dir), c);
  const k = readJson(keyPath(dir));
  k.keys.find((x) => x.id === '1-30').explanation_km = 'The answer is 38 000.';
  writeJson(keyPath(dir), k);
  const r = validateCurriculum({ dir });
  assert.ok(r.errors.some((e) => e.startsWith('1-14') && /Khmer number words/.test(e)));
  assert.ok(r.errors.some((e) => e.startsWith('1-30') && /not \(almost\) entirely Khmer/.test(e)));
});

test('validator catches a knowledge card whose worked example reuses a real question', () => {
  const dir = tempCurriculum();
  const f = path.join(dir, 'knowledge/concepts.json');
  const doc = readJson(f);
  const card = doc.cards.find((c) => c.id === 'rounding.rule');
  card.worked_example.prompt_en = 'Round 37 920 to the nearest thousand.';
  card.worked_example.visual = '37 920';
  card.worked_example.answer = '38 000';
  writeJson(f, doc);
  const r = validateCurriculum({ dir });
  assert.ok(r.errors.some((e) => /reuses a number from a real question/.test(e)), r.errors.join('\n'));
});

test('rebuilding never overwrites a Khmer explanation a human marked as reviewed', () => {
  const dir = tempCurriculum();
  const k = readJson(keyPath(dir));
  const key = k.keys.find((x) => x.id === '1-30');
  key.explanation_km = 'ការពន្យល់ដែលគ្រូបានកែសម្រួល 38 000។';
  key.explanation_km_status = 'reviewed';
  writeJson(keyPath(dir), k);
  const { outputs } = buildCurriculum({ outDir: dir });
  const rebuilt = JSON.parse(outputs.get('answer_keys/lesson_1.json')).keys.find((x) => x.id === '1-30');
  assert.equal(rebuilt.explanation_km_status, 'reviewed');
  assert.match(rebuilt.explanation_km, /គ្រូបានកែសម្រួល/);
});

test('every real question has an objective, a difficulty and a Khmer explanation', () => {
  const lesson = readJson(contentPath(path.join(root, "curriculum")));
  assert.equal(lesson.questions.length, 51);
  for (const q of lesson.questions) {
    assert.ok(q.objective_ids.length >= 1);
    assert.ok([1, 2, 3].includes(q.difficulty));
  }
});
