// Checks the arithmetic stated in a piece of text. Finds simple equations such as
//   "46 306 + 1 000 = 47 306",  "83 000 − 38 000 = 45 000",  "3 × 4 = 12"
// and verifies each one. Anything that is not a plain two-operand equation is counted as "unchecked",
// so a clean result means "no wrong equations found", not "everything in the text is true".
import { khmerDigitsToWestern } from './khmer.js';

const NUM = String.raw`\d{1,3}(?:[   ]\d{3})+|\d+`;
const RE = new RegExp(String.raw`(${NUM})\s*([+\-−–×x*÷/])\s*(${NUM})\s*=\s*(${NUM})`, 'gu');
const toN = (s) => Number(s.replace(/[   ]/g, ''));

export function checkEquations(text) {
  const t = khmerDigitsToWestern(String(text));
  const found = []; const wrong = [];
  for (const m of t.matchAll(RE)) {
    const [, a, op, b, c] = m; const x = toN(a); const y = toN(b); const z = toN(c);
    const truth = { '+': x + y, '-': x - y, '−': x - y, '–': x - y, '×': x * y, x: x * y, '*': x * y, '÷': y ? x / y : NaN, '/': y ? x / y : NaN }[op];
    found.push(m[0]);
    if (truth !== z) wrong.push({ equation: m[0].trim(), expected: truth });
  }
  return { checked: found.length, wrong };
}
