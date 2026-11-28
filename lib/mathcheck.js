// Checks the arithmetic stated in a piece of text. Finds simple equations such as
//   "46 306 + 1 000 = 47 306",  "83 000 − 38 000 = 45 000",  "3 × 4 = 12"
// and verifies each one. Anything that is not a plain two-operand equation is counted as "unchecked",
// so a clean result means "no wrong equations found", not "everything in the text is true".
import { khmerDigitsToWestern } from './khmer.js';

const NUM = String.raw`\d{1,3}(?:[   ]\d{3})+|\d+`;
const OP = String.raw`[+\-−–×x*÷/]`;
// A whole chain "4 + 4 + 4 = 12" (not just its last two operands), not preceded by another operand or operator.
const RE = new RegExp(String.raw`(?<![\d+\-−–×x*÷/]\s*)((?:${NUM})(?:\s*${OP}\s*(?:${NUM}))+)\s*=\s*(${NUM})`, 'gu');
const TOKENS = new RegExp(String.raw`${NUM}|${OP}`, 'gu');
const toN = (s) => Number(s.replace(/[   ]/g, ''));

/** Evaluate "a op b op c ..." with × ÷ before + −. */
function evaluate(expr) {
  const toks = expr.match(TOKENS);
  const nums = [toN(toks[0])]; const ops = [];
  for (let i = 1; i < toks.length; i += 2) {
    const op = toks[i]; const y = toN(toks[i + 1]);
    if ('×x*'.includes(op)) nums.push(nums.pop() * y);
    else if ('÷/'.includes(op)) { const x = nums.pop(); nums.push(y ? x / y : NaN); }
    else { ops.push(op === '+' ? 1 : -1); nums.push(y); }
  }
  return nums.slice(1).reduce((acc, n, i) => acc + ops[i] * n, nums[0]);
}

export function checkEquations(text) {
  const t = khmerDigitsToWestern(String(text));
  const found = []; const wrong = [];
  for (const m of t.matchAll(RE)) {
    const truth = evaluate(m[1]); const z = toN(m[2]);
    found.push(m[0]);
    if (truth !== z) wrong.push({ equation: m[0].trim(), expected: truth });
  }
  return { checked: found.length, wrong };
}
