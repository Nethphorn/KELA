import test from 'node:test';
import assert from 'node:assert/strict';
import { generateProblems, GENERATED_TOPICS, numberToEnglish, numberToKhmerWords, numberToKhmerVisual, rng, signature } from '../lib/generators.js';
import { parseEnglishNumberWords, parseKhmerNumberWords } from '../lib/khmer.js';
import { solve } from '../lib/solver.js';
import { deriveKey } from '../lib/keygen.js';
import { normalizeOption } from '../lib/numbers.js';
import { loadCurriculum } from '../lib/curriculum.js';

test('number words round-trip through the independent parsers (all of 1..99 999 sampled densely)', () => {
  for (let n = 1; n < 100000; n += n < 2000 ? 1 : 37) {
    assert.equal(parseEnglishNumberWords(numberToEnglish(n)), n, `en ${n}`);
    assert.equal(parseKhmerNumberWords(numberToKhmerWords(n)), n, `km words ${n}`);
    assert.equal(parseKhmerNumberWords(numberToKhmerVisual(n)), n, `km visual ${n}`);
  }
});

test('generators are deterministic for a seed', () => {
  const a = generateProblems('rounding', 20, { seed: 7 }).map((q) => q.prompt_en);
  const b = generateProblems('rounding', 20, { seed: 7 }).map((q) => q.prompt_en);
  const c = generateProblems('rounding', 20, { seed: 8 }).map((q) => q.prompt_en);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.equal(rng(1).next(), rng(1).next());
});

for (const topic of GENERATED_TOPICS) {
  test(`generated ${topic} problems have exactly one correct, distinct option and a derivable key`, () => {
    const problems = generateProblems(topic, topic === 'addition' ? 30 : 150, { seed: 11 }); // only 45 sums <= 10 exist
    assert.equal(new Set(problems.map(signature)).size, problems.length, 'duplicates');
    for (const q of problems) {
      assert.ok(q.options.length === 3 || q.options.length === 4);
      assert.equal(new Set(q.options.map(normalizeOption)).size, q.options.length, q.prompt_en);
      const solved = solve(q);
      assert.equal(normalizeOption(solved.answer), normalizeOption(q.options[q.answer]));
      const matches = q.options.filter((o) => normalizeOption(o) === normalizeOption(solved.answer));
      assert.equal(matches.length, 1);
      const key = deriveKey(q);
      assert.ok(key.steps_km.length >= 1 && key.steps_en.length >= 1);
    }
  });
}

test('the generator never reproduces a real bank question when told to exclude them', () => {
  const { questions } = loadCurriculum();
  const exclude = new Set([...questions.values()].map(signature));
  for (const topic of GENERATED_TOPICS) {
    for (const q of generateProblems(topic, 30, { seed: 3, exclude })) assert.ok(!exclude.has(signature(q)));
  }
});
