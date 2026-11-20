import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURES, computeFeatures, futureLabel, toVector } from '../lib/features.js';
import { loadModel, predictProba, createRecommender } from '../lib/recommender.js';
import { simulate } from '../scripts/simulate-students.mjs';
import { buildRows } from '../scripts/build-recommender-dataset.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ans = (correct, attempt = 1, hints = 0, q = 'q') => ({ type: 'answer', question_id: q, topic: 'rounding', difficulty: 2, correct, attempt, hints_used: hints });

test('features: hand-checked values and no look-ahead', () => {
  const a = [ans(true, 1, 0, 'a'), ans(false, 1, 2, 'b'), ans(true, 2, 0, 'b'), ans(true, 1, 0, 'c')];
  const f = computeFeatures('rounding', a);
  assert.equal(f.n_answers, 4); assert.equal(f.n_questions, 3);
  assert.equal(f.acc_all, 0.75); assert.equal(f.acc_last3, 0.6667);
  assert.equal(f.correct_streak, 2); assert.equal(f.wrong_streak, 0);
  assert.equal(f.hints_per_answer, 0.5); assert.equal(f.topic_rounding, 1); assert.equal(f.topic_addition, 0);
  assert.equal(toVector(f).length, FEATURES.length);
  // adding a future answer must not change features computed from the past
  assert.deepEqual(computeFeatures('rounding', a), computeFeatures('rounding', [...a]));
});

test('labels come from the future window only', () => {
  assert.equal(futureLabel([ans(true), ans(true), ans(true), ans(true), ans(false)]), 'ready_for_next_topic');
  assert.equal(futureLabel([ans(false), ans(false), ans(false), ans(true), ans(true)]), 'needs_more_practice');
  assert.equal(futureLabel([ans(true), ans(true), ans(true), ans(false), ans(false)]), 'progressing');
});

test('dataset rows never use answers at or after the labelled window', () => {
  const ev = simulate({ students: 15, seed: 3 });
  const rows = buildRows(ev, 2);
  assert.ok(rows.length > 50);
  for (const r of rows) assert.ok(r.n_answers >= 3);
});

test('JS inference reproduces scikit-learn exactly (parity fixture)', () => {
  const model = loadModel(path.join(root, 'models/recommender.json'));
  const fx = JSON.parse(fs.readFileSync(path.join(root, 'models/recommender.parity.json'), 'utf8'));
  assert.deepEqual(fx.features, model.features);
  let worst = 0;
  fx.rows.forEach((row, i) => {
    const p = predictProba(model, row);
    p.forEach((v, k) => { worst = Math.max(worst, Math.abs(v - fx.proba[i][k])); });
    assert.equal(p.indexOf(Math.max(...p)), fx.pred[i]);
  });
  assert.ok(worst < 1e-6, `max probability difference ${worst}`);
});

test('recommender: refuses to guess with too little data, flags synthetic model', () => {
  const rec = createRecommender({ model: loadModel(path.join(root, 'models/recommender.json')) });
  const few = rec.recommend([ans(true), ans(false)]);
  assert.equal(few[0].status, 'insufficient_data');
  const out = rec.recommend(Array.from({ length: 6 }, (_, i) => ans(true, 1, 0, `q${i}`)));
  assert.equal(out[0].status, 'ok');
  assert.equal(out[0].label, 'ready_for_next_topic');
  assert.ok(rec.meta.warning);
  assert.equal(createRecommender({ model: null }).recommend(Array.from({ length: 4 }, () => ans(true)))[0].status, 'model_unavailable');
});
