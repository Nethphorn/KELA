// Board "Talk with KELA": greetings and the speech model's misheard arithmetic must get a real answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectArithmetic } from '../lib/chat-math.js';
import { detectIdentityQuestion, identityReply } from '../lib/identity.js';
import { loadCurriculum } from '../lib/curriculum.js';
import { createTutor } from '../lib/tutor.js';

test('misheard "ពីរបូកបីស្មើប៉ុន្មាន" (heard as ទីរបួសបីស្មៅប៉ុន្មាន) is still 2 + 3', () => {
  const calc = detectArithmetic('ទីរបួសបីស្មៅប៉ុន្មាន');
  assert.deepEqual([calc?.a, calc?.op, calc?.b, calc?.result], [2, '+', 3, 5]);
});

test('the repair stays narrow: words that only look similar are not turned into sums', () => {
  assert.equal(detectArithmetic('ស្មៅ'), null);
  assert.equal(detectArithmetic('ខ្ញុំមានរបួស'), null);
});

test('greetings get a fixed Khmer hello; greeting + question still goes to the maths path', () => {
  for (const m of ['សួស្តី KELA', 'សួស្តី', 'ជំរាបសួរ', 'hello', 'Hi KELA!']) assert.equal(detectIdentityQuestion(m), 'hello', m);
  for (const m of ['សួស្តី តើ ២ បូក ៣ ស្មើប៉ុន្មាន', 'hello what is 2 plus 3']) assert.notEqual(detectIdentityQuestion(m), 'hello', m);
  assert.match(identityReply('hello', 'km'), /^សួស្តី/);
});

test('tutor answers a greeting and a misheard sum without calling the model', async () => {
  let calls = 0;
  const llm = { async generate() { calls++; return 'model reply'; } };
  const tutor = createTutor({ curriculum: loadCurriculum(), llm });
  const hi = await tutor.respond({ mode: 'chat', message: 'សួស្តី KELA', lang: 'km' });
  assert.equal(hi.source, 'identity');
  const sum = await tutor.respond({ mode: 'chat', message: 'ទីរបួសបីស្មៅប៉ុន្មាន', lang: 'km' });
  assert.equal(sum.source, 'verified_math');
  assert.match(sum.reply, /5/);
  assert.equal(calls, 0);
});
