// Arithmetic a child asks in everyday chat ("តើប្រាំបូកប្រាំស្មើប៉ុន្មាន?", "why is 3 times 4 twelve?", "7 + 8 = ?"),
// computed in code so KELA's answer is always right. The small tutor model is given the verified result and its reply
// is rejected if it states a different one (lib/tutor.js); if it still fails, the curated sentence from here is used.
import { khmerDigitsToWestern, parseKhmerNumberWords, parseEnglishNumberWords } from './khmer.js';

const OPS = [
  // longest first so "គុណនឹង" wins over "គុណ"
  ['គុណនឹង', '×'], ['ចែកនឹង', '÷'], ['បូក', '+'], ['ដក', '-'], ['គុណ', '×'], ['ចែក', '÷'],
  ['multiplied by', '×'], ['divided by', '÷'], ['times', '×'], ['plus', '+'], ['minus', '-'], ['take away', '-'],
  ['+', '+'], ['−', '-'], ['–', '-'], ['-', '-'], ['×', '×'], ['*', '×'], ['÷', '÷'], ['/', '÷'],
];
const OP_WORD_KM = { '+': 'បូក', '-': 'ដក', '×': 'គុណនឹង', '÷': 'ចែកនឹង' };
const OP_WORD_EN = { '+': 'plus', '-': 'minus', '×': 'times', '÷': 'divided by' };
const EQUALS = /^(?:ស្មើនឹង|ស្មើ|គឺស្មើ|គឺ|ជា|បាន|=|equals|is|makes|gives)/i;

/** A number written with digits (Western or Khmer, "38 000" style), Khmer words or English words, or null. */
function parseNum(s) {
  const t = khmerDigitsToWestern(String(s)).trim();
  if (!t) return null;
  if (/^\d{1,3}(?:[ ,  ]\d{3})+$|^\d+$/.test(t)) return Number(t.replace(/[ ,  ]/g, ''));
  // Khmer number words only when Khmer letters are present: "5 5" (two numbers) must not parse as 10
  if (/[ក-៿]/.test(t) && /^[ក-៿\d]+$/.test(t.replace(/\s+/g, ''))) {
    if (t.replace(/\s+/g, '') === 'សូន្យ') return 0;
    return parseKhmerNumberWords(t);
  }
  if (/^[a-z\s-]+$/i.test(t)) return t.toLowerCase() === 'zero' ? 0 : parseEnglishNumberWords(t);
  return null;
}

/** Longest suffix (left operand) or prefix (right operand) of `text` that is a number. */
function numberAtEdge(text, fromEnd) {
  const s = text.trimEnd().trimStart();
  for (let len = Math.min(s.length, 40); len > 0; len--) {
    const piece = fromEnd ? s.slice(s.length - len) : s.slice(0, len);
    if (fromEnd && /^[\s,]/.test(piece)) continue;
    const v = parseNum(piece);
    if (v !== null && Number.isFinite(v)) return { value: v, text: piece, rest: fromEnd ? s.slice(0, s.length - len) : s.slice(len) };
  }
  return null;
}

/** Every "a op b [= c]" in a text, with operands in digits (Western/Khmer), Khmer words or English words. */
/** Repairs the slips the Khmer speech model makes on arithmetic: it drops the final រ of ពីរ ("two") and hears ស្មើ as ស្មា. */
export function repairAsrMath(s) {
  return String(s || '')
    .replace(/ពី(?=\s*(?:បូក|ដក|គុណ|ចែក))/g, 'ពីរ')
    .replace(/(បូក|ដក|គុណនឹង|គុណ|ចែកនឹង|ចែក)(\s*)ពី(?=\s|$|ស្ម|[?។|])/g, '$1$2ពីរ')
    .replace(/ស្មា(?=\s*ប៉ុន្មាន)/g, 'ស្មើ')
    // Seen on board audio of "ពីរបូកបីស្មើប៉ុន្មាន": ពីរ->ទី, បូក->របួស, ស្មើ->ស្មៅ. Narrow on purpose: only inside a sum.
    .replace(/ទីរបួស/g, 'ពីរបូក')
    .replace(/ស្មៅ(?=\s*ប៉ុន្មាន)/g, 'ស្មើ');
}

export function statedEquations(textIn) {
  // sentence ends become a barrier, not a space, so numbers in different sentences never merge
  const text = khmerDigitsToWestern(repairAsrMath(textIn)).replace(/[?？!។;:]/g, ' | ').replace(/[\u200b-\u200d]/g, '')
    .replace(/(\d)\s*[xX]\s*(?=\d)/g, '$1 × ');
  const lower = text.toLowerCase();
  const out = [];
  const taken = new Set();
  for (const [word, op] of OPS) {
    let from = 0, at;
    while ((at = lower.indexOf(word, from)) >= 0) {
      from = at + word.length;
      if ([...Array(word.length).keys()].some((k) => taken.has(at + k))) continue; // "គុណ" inside a matched "គុណនឹង"
      // English words must stand alone ("plus", not "surplus")
      if (/^[a-z]/i.test(word) && (/[a-z]$/i.test(lower.slice(0, at)) || /^[a-z]/i.test(lower.slice(at + word.length)))) continue;
      const left = numberAtEdge(text.slice(0, at), true);
      const right = numberAtEdge(text.slice(at + word.length).replace(/^\s*(?:នឹង|by)\s*/i, ''), false);
      if (!left || !right) continue;
      // part of a chain such as "4 + 4 + 4 = 12": lib/mathcheck.js checks those whole
      if (/[+\-−–×*÷/]\s*$/.test(left.rest) || /^\s*[+\-−–×*÷/]/.test(right.rest)) continue;
      for (let k = 0; k < word.length; k++) taken.add(at + k);
      const a = left.value, b = right.value;
      let claimed = null;
      const eq = right.rest.trim().match(EQUALS);
      if (eq) {
        const c = numberAtEdge(right.rest.trim().slice(eq[0].length), false);
        // "3 គុណ 4 គឺ 4 + 4 + 4 = 12": what follows "គឺ" is an expression, not a claimed result
        claimed = c && !/^\s*[+\-−–×*÷/]|^\s*(?:បូក|ដក|គុណ|ចែក)/.test(c.rest) ? c.value : null;
      }
      out.push({ a, op, b, claimed, at });
    }
  }
  return out.sort((x, y) => x.at - y.at);
}

function compute(a, op, b) {
  if (op === '÷') return b === 0 ? null : Math.floor(a / b);
  return op === '+' ? a + b : op === '-' ? a - b : a * b;
}

/**
 * The first arithmetic question in a child's message, computed.
 * @returns {{a:number, op:'+'|'-'|'×'|'÷', b:number, result:number|null, remainder:number|null, claimed:number|null, divideByZero?:boolean}|null}
 */
export function detectArithmetic(message) {
  const e = statedEquations(message)[0];
  if (!e) return null;
  if (e.op === '÷' && e.b === 0) return { a: e.a, op: e.op, b: e.b, result: null, remainder: null, claimed: null, divideByZero: true };
  return { a: e.a, op: e.op, b: e.b, result: compute(e.a, e.op, e.b), remainder: e.op === '÷' ? (e.a % e.b) || null : null, claimed: e.claimed };
}

/**
 * Why a reply to a sum question is not acceptable, or null.
 *   wrong_arithmetic         it states an equation that is false ("៥ បូកនឹង ៨ គឺ ១៣")
 *   wrong_operands           it answers a different sum than the child asked ("4 បូកនឹង 5 គឺ 9" for 2 + 3)
 *   missing_verified_result  it never states the right result
 */
export function arithmeticProblem(reply, calc) {
  for (const e of statedEquations(reply)) {
    if (e.claimed !== null && e.op !== '÷' && compute(e.a, e.op, e.b) !== e.claimed) return 'wrong_arithmetic';
    if (e.claimed !== null && e.op === '÷' && e.b && e.a / e.b !== e.claimed && Math.floor(e.a / e.b) !== e.claimed) return 'wrong_arithmetic';
    if (calc && e.op === calc.op) {
      const same = (e.a === calc.a && e.b === calc.b) || ((e.op === '+' || e.op === '×') && e.a === calc.b && e.b === calc.a);
      if (!same && e.claimed !== null) return 'wrong_operands';
    }
  }
  if (calc && !statesResult(reply, calc)) return 'missing_verified_result';
  return null;
}

const ONES = ['', 'មួយ', 'ពីរ', 'បី', 'បួន', 'ប្រាំ', 'ប្រាំមួយ', 'ប្រាំពីរ', 'ប្រាំបី', 'ប្រាំបួន'];
const TENS = ['', 'ដប់', 'ម្ភៃ', 'សាមសិប', 'សែសិប', 'ហាសិប', 'ហុកសិប', 'ចិតសិប', 'ប៉ែតសិប', 'កៅសិប'];
function below1000(n) {
  return (n >= 100 ? ONES[Math.floor(n / 100)] + 'រយ' : '') + TENS[Math.floor((n % 100) / 10)] + ONES[n % 10];
}
/** Ways a Khmer speaker writes n in words (ពាន់-style and ម៉ឺន-style), for checking a reply states the result. */
export function khmerNumberWords(n) {
  if (!Number.isInteger(n) || n < 0 || n >= 1_000_000) return [];
  if (n === 0) return ['សូន្យ'];
  const thousands = (n >= 1000 ? below1000(Math.floor(n / 1000)) + 'ពាន់' : '') + below1000(n % 1000);
  let m = n, myriad = '';
  for (const [v, w] of [[100000, 'សែន'], [10000, 'ម៉ឺន'], [1000, 'ពាន់']]) if (m >= v) { myriad += ONES[Math.floor(m / v)] + w; m %= v; }
  return [...new Set([thousands, myriad + below1000(m)])];
}

/** Does this reply state the verified result (digits, Khmer digits or Khmer words)? */
export function statesResult(reply, calc) {
  if (calc?.result === null || calc?.result === undefined) return true;
  const t = khmerDigitsToWestern(String(reply)).replace(/(\d)[ ,  ](?=\d{3}\b)/g, '$1');
  const nums = (t.match(/-?\d+/g) || []).map(Number);
  if (nums.includes(calc.result)) return true;
  const squashed = String(reply).replace(/\s+/g, '');
  return khmerNumberWords(calc.result).some((w) => squashed.includes(w))
    || (calc.result >= 0 && calc.result < 1000 && new RegExp(`\\b${['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][calc.result] ?? '#'}\\b`, 'i').test(reply));
}

/** The line added to the tutor prompt: the model explains, the code decides the number. */
export function calcFact(calc) {
  if (calc.divideByZero) return 'Verified fact: a number cannot be divided by 0. Explain this kindly.';
  const eq = `${calc.a} ${calc.op} ${calc.b} = ${calc.result}${calc.remainder ? ` remainder ${calc.remainder}` : ''}`;
  const claim = calc.claimed !== null && calc.claimed !== calc.result
    ? ` The child said the answer is ${calc.claimed}, which is NOT correct: kindly say the right answer is ${calc.result}.`
    : calc.claimed !== null ? ' The child\'s answer is correct: say so and explain why.' : '';
  const rep = calc.op === '×' ? repeatedAddition(calc.a, calc.b) : null;
  const why = rep ? ` To explain why, use repeated addition: ${rep} = ${calc.result}.` : '';
  return `Verified calculation (use exactly this result, do not compute your own): ${eq}.${claim}${why} Say the result in your FIRST sentence, then explain briefly; at most 3 short sentences.`;
}

/** "4 + 4 + 4" for 3 x 4: the fewer copies of the bigger number, at most 4 (more reads as stuck repetition). */
function repeatedAddition(a, b) {
  const [count, value] = a <= b ? [a, b] : [b, a];
  return count >= 2 && count <= 4 ? Array(count).fill(value).join(' + ') : null;
}

/** Why the result is right, in one short sentence a 7-10 year old follows (small numbers only). */
function explanation(calc, lang) {
  const { a, op, b, result } = calc;
  const km = lang === 'km';
  if (op === '+' && a <= 20 && b <= 20) return km ? `យើងចាប់ផ្តើមពី ${a} ហើយរាប់បន្ថែម ${b} ទៀត បាន ${result}។` : `Start at ${a} and count on ${b} more to get ${result}.`;
  if (op === '+') return km ? `យើងបូកខ្ទង់រាយមុន រួចខ្ទង់ដប់ ហើយបាន ${result}។` : `Add the ones first, then the tens, and you get ${result}.`;
  if (op === '-' && a <= 20) return km ? `យើងមាន ${a} យកចេញ ${b} នៅសល់ ${result}។` : `We have ${a}, take away ${b}, and ${result} are left.`;
  if (op === '-') return km ? `ផ្ទៀងផ្ទាត់៖ ${result} បូក ${b} ស្មើ ${a}។` : `Check: ${result} plus ${b} is ${a}.`;
  if (op === '×' && a > 0 && b > 0) {
    const rep = repeatedAddition(a, b);
    if (rep) return km ? `ព្រោះ ${rep} = ${result}។` : `That is ${rep} = ${result}.`;
    return km ? `${a} ក្រុម ដែលក្រុមនីមួយៗមាន ${b} គឺ ${result}។` : `That is ${a} groups of ${b}, which makes ${result}.`;
  }
  if (op === '÷' && b > 0 && result <= 20) return km ? `ចែក ${a} ជា ${b} ក្រុមស្មើគ្នា ក្រុមនីមួយៗបាន ${result}${calc.remainder ? ` ហើយសល់ ${calc.remainder}` : ''}។` : `Share ${a} into ${b} equal groups: each group gets ${result}${calc.remainder ? ` and ${calc.remainder} are left over` : ''}.`;
  return '';
}

/**
 * KELA's reply to a sum: always correct, short, with one sentence of explanation. A wrong answer from the child is
 * named and corrected kindly ("Good try! But 7 plus 8 is not 14. 7 plus 8 equals 15.").
 */
export function calcReply(calc, lang) {
  const km = lang === 'km';
  if (calc.divideByZero) return km ? 'យើងមិនអាចចែកនឹងសូន្យបានទេ។ សាកល្បងចែកនឹងលេខផ្សេងមើល។' : 'We cannot divide by zero. Try dividing by another number.';
  const word = km ? OP_WORD_KM[calc.op] : OP_WORD_EN[calc.op];
  const rem = calc.remainder ? (km ? ` សល់ ${calc.remainder}` : ` remainder ${calc.remainder}`) : '';
  const answer = km ? `${calc.a} ${word} ${calc.b} ស្មើ ${calc.result}${rem}។` : `${calc.a} ${word} ${calc.b} is ${calc.result}${rem}.`;
  const why = explanation(calc, lang);
  if (calc.claimed !== null && calc.claimed !== calc.result) {
    return km ? `សាកល្បងបានល្អ ប៉ុន្តែ ${calc.a} ${word} ${calc.b} មិនមែន ${calc.claimed} ទេ។ ${answer} ${why}`.trim()
      : `Good try, but ${calc.a} ${word} ${calc.b} is not ${calc.claimed}. ${answer} ${why}`.trim();
  }
  if (calc.claimed !== null) return (km ? `ត្រូវហើយ! ${answer} ${why}` : `Yes, that is right! ${answer} ${why}`).trim();
  return `${answer} ${why}`.trim();
}
