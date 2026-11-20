import test from 'node:test';
import assert from 'node:assert/strict';
import { solve, roundTo } from '../lib/solver.js';
import { parseKhmerNumberWords, parseEnglishNumberWords, khmerDigitsToWestern } from '../lib/khmer.js';
import { fmt, parseNumber } from '../lib/numbers.js';
import { containsAnswerText } from '../lib/answer-guard.js';

test('rounding follows the 0-4 down / 5-9 up rule and carries', () => {
  assert.equal(roundTo(37920, 3).result, 38000);
  assert.equal(roundTo(65370, 3).result, 65000);
  assert.equal(roundTo(99756, 3).result, 100000);
  assert.equal(roundTo(78045, 1).result, 78050);
  assert.equal(roundTo(16780, 1).result, 16780); // already a multiple of ten
});

test('solver reads the question text and ignores any stored key', () => {
  const q = { prompt_en: 'Round 22 674 to the nearest ten-thousand.', visual: '22 674', answer: 3, options: ['x'] };
  assert.equal(solve(q).answer, '20 000');
});

test('solver covers every question type', () => {
  const cases = [
    [{ prompt_en: 'In 77 896, what is the value of the digit 7 in the thousands place?' }, '7 000'],
    [{ prompt_en: 'Write 80 960 in expanded form.' }, '80 000 + 0 + 900 + 60 + 0'],
    [{ prompt_en: 'Compare 98 745 and 7 865.' }, '>'],
    [{ prompt_en: 'Order 98 745 ; 99 443 ; 7 865 from biggest to smallest.' }, '99 443 ; 98 745 ; 7 865'],
    [{ prompt_en: 'Fill in the missing number in the pattern.', visual: '10 001 ; 10 003 ; … ; 10 007 ; 10 009' }, '10 005'],
    [{ prompt_en: '10 000 times ten is…' }, '100 000'],
    [{ prompt_en: 'Which numeral is “sixty-two thousand fifty-five”?', visual: '៦ម៉ឺន ២ពាន់ ហាសិបប្រាំ' }, '62 055'],
    [{ prompt_en: '12 − 5 = ?' }, '7'],
    [{ prompt_en: '6 + 4 = ?' }, '10'],
  ];
  for (const [q, expected] of cases) assert.equal(solve(q)?.answer, expected, q.prompt_en);
});

test('an inconsistent number pattern yields no answer instead of a guess', () => {
  const s = solve({ prompt_en: 'Fill in the missing number in the pattern.', visual: '10 000 ; 20 000 ; … ; 35 000' });
  assert.equal(s.answer, null);
});

test('Khmer and English number words agree', () => {
  assert.equal(parseKhmerNumberWords('ប្រាំមួយម៉ឺនពីរពាន់ហាសិបប្រាំ'), 62055);
  assert.equal(parseKhmerNumberWords('៣ម៉ឺន ៩ពាន់ ៨រយ ចិតសិបប្រាំបួន'), 39879);
  assert.equal(parseKhmerNumberWords('xyz'), null);
  assert.equal(parseEnglishNumberWords('thirty-nine thousand eight hundred seventy-nine'), 39879);
  assert.equal(khmerDigitsToWestern('១២៣'), '123');
});

test('number formatting matches the curriculum style', () => {
  assert.equal(fmt(46306), '46 306');
  assert.equal(fmt(3456), '3 456');
  assert.equal(fmt(70), '70');
  assert.equal(parseNumber('100 000'), 100000);
  assert.equal(parseNumber('1 00'), null);
});

test('answer guard blocks long answers on digit boundaries only', () => {
  assert.equal(containsAnswerText('The answer is 38 000.', '38 000'), true);
  assert.equal(containsAnswerText('It is 138 000 now', '38 000'), false);
  assert.equal(containsAnswerText('ចម្លើយគឺ ៣៨ ០០០', '38 000'), true); // Khmer digits
  assert.equal(containsAnswerText('5 or more', '5'), false); // too short to guard
});

test('lesson 2 fractions: same-denominator compare, order, equal fractions, add/subtract, word problems', () => {
  assert.equal(solve({ prompt_en: 'Compare 9/12 and 12/12.' }).answer, '<');
  assert.equal(solve({ prompt_en: 'Compare 4/9 and 4/9.' }).answer, '=');
  assert.equal(solve({ prompt_en: 'Compare 1/2 and 1/3.' }), null); // different denominators are not taught yet
  assert.equal(solve({ prompt_en: 'Order 5/10 ; 3/10 ; 7/10 ; 6/10 from biggest to smallest.' }).answer, '7/10 ; 6/10 ; 5/10 ; 3/10');
  assert.equal(solve({ prompt_en: 'Fill in the blank: 3/4 = ?/8.' }).answer, '6');
  assert.equal(solve({ prompt_en: 'Fill in the blank: 2/8 = ?/4.' }).answer, '1');
  assert.equal(solve({ prompt_en: 'Which fraction is equal to 1/2?', options: ['2/4', '2/8', '1/4', '1/8'] }).answer, '2/4');
  assert.equal(solve({ prompt_en: '8/10 - 5/10 = ?' }).answer, '3/10');
  assert.equal(solve({ prompt_en: 'Mother cuts a cake into 8 equal pieces. She gives 2/8 to Socheata and 3/8 to her older sister. What fraction is left?' }).answer, '3/8');
  assert.equal(solve({ prompt_en: 'They work in the rice field for 3 days: 2/10 on day 1, 3/10 on day 2 and 1/10 on day 3. What fraction do they do in the 3 days altogether?' }).answer, '6/10');
});

test('lesson 3 addition: grouped numbers, carrying, and word problems', () => {
  const s = solve({ prompt_en: '25 150 + 50 = ?' });
  assert.equal(s.answer, '25 200');
  assert.equal(s.problem.carries, 1); // tens: 5 + 5 = 10, carry 1 into the hundreds
  assert.equal(solve({ prompt_en: '0 + 5 = ?' }).answer, '5');
  assert.equal(solve({ prompt_en: 'A farming family harvests cassava: the first field gives 25 335 kg and the second field gives 9 560 kg. How many kilograms is that altogether?' }).answer, '34 895');
});
