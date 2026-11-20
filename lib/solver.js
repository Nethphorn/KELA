// Independent solver for KELA question types.
//
// It re-derives the correct answer from the *question text* (prompt_en / visual), never from the
// stored answer key. The validator compares its result with the key; the explanation templates and
// the training-data generator reuse the structured `problem` it returns.
import { fmt, parseNumber, digitsOf } from './numbers.js';
import { PLACES, placeByEnglish, parseKhmerNumberWords, parseEnglishNumberWords } from './khmer.js';

const NUM = '(\\d{1,3}(?: \\d{3})+|\\d+)';

export function roundTo(n, exp) {
  const unit = 10 ** exp;
  const digit = Math.floor(n / (unit / 10)) % 10; // digit one place to the right
  const down = Math.floor(n / unit) * unit;
  const up = down + unit;
  return { result: digit >= 5 ? up : down, direction: digit >= 5 ? 'up' : 'down', rightDigit: digit, down, up };
}

export function expandedParts(n) {
  return digitsOf(n).map((d, i) => d * 10 ** (4 - i)); // always 5 places, zeros kept
}

function symbolFor(a, b) { return a > b ? '>' : a < b ? '<' : '='; }

const FRAC = '(\\d+)\\/(\\d+)';
const fracText = (top, den) => `${top}/${den}`;
export const parseFraction = (text) => { const m = /^(\d+)\/(\d+)$/.exec(String(text).trim()); return m ? { top: Number(m[1]), den: Number(m[2]) } : null; };

/** Column addition, ones first: what each place adds up to and what it carries. */
export function columnAdd(a, b) {
  const columns = [];
  let carry = 0;
  for (let exp = 0; exp < Math.max(String(a).length, String(b).length); exp++) {
    const da = Math.floor(a / 10 ** exp) % 10; const db = Math.floor(b / 10 ** exp) % 10;
    const sum = da + db + carry;
    columns.push({ exp, da, db, carryIn: carry, sum, digit: sum % 10, carryOut: sum >= 10 ? 1 : 0 });
    carry = sum >= 10 ? 1 : 0;
  }
  return columns;
}

/** Lesson 2 (fractions): the book only uses fractions with the same denominator, so other shapes are not recognised. */
function solveFraction(q, en) {
  let m;
  if ((m = new RegExp(`^Compare ${FRAC} and ${FRAC}\\.?$`).exec(en))) {
    const [a, b, c, d] = m.slice(1).map(Number);
    if (b !== d || !b) return null;
    return { type: 'fraction_compare', answer: symbolFor(a, c), problem: { a, c, den: b, symbol: symbolFor(a, c) } };
  }
  if ((m = /^Order (.+) from (smallest to biggest|biggest to smallest)\.?$/.exec(en)) && m[1].includes('/')) {
    const fr = m[1].split(';').map(parseFraction);
    if (fr.some((f) => !f) || fr.some((f) => f.den !== fr[0].den)) return null;
    const ascending = m[2] === 'smallest to biggest';
    const nums = fr.map((f) => f.top);
    const sorted = [...nums].sort((x, y) => (ascending ? x - y : y - x));
    return { type: 'fraction_order', answer: sorted.map((t) => fracText(t, fr[0].den)).join(' ; '), problem: { nums, den: fr[0].den, ascending, sorted } };
  }
  if ((m = new RegExp(`^Fill in the blank: ${FRAC} = \\?\\/(\\d+)\\.?$`).exec(en))) {
    const [a, b, d] = m.slice(1).map(Number);
    const top = (a * d) / b;
    if (!Number.isInteger(top)) return null;
    return { type: 'fraction_equivalent', answer: String(top), problem: { kind: 'missing', a, b, d, top } };
  }
  if ((m = new RegExp(`^Which fraction is equal to ${FRAC}\\?$`).exec(en)) && Array.isArray(q.options)) {
    const [a, b] = m.slice(1).map(Number);
    const equal = q.options.map(parseFraction).filter((f) => f && f.top * b === a * f.den);
    if (equal.length !== 1) return null;
    const { top, den: d } = equal[0];
    return { type: 'fraction_equivalent', answer: fracText(top, d), problem: { kind: 'which', a, b, d, top } };
  }
  if ((m = new RegExp(`^${FRAC} ([+−-]) ${FRAC} = \\?$`).exec(en))) {
    const [a, b] = [Number(m[1]), Number(m[2])]; const [c, d] = [Number(m[4]), Number(m[5])];
    const op = m[3] === '+' ? '+' : '−';
    const top = op === '+' ? a + c : a - c;
    if (b !== d || top < 0) return null;
    return { type: 'fraction_add_sub', answer: fracText(top, b), problem: { a, c, den: b, op, top } };
  }
  if (/(What fraction is left|altogether)\?$/.test(en)) {
    const fr = [...en.matchAll(/(\d+)\/(\d+)/g)].map((x) => ({ top: Number(x[1]), den: Number(x[2]) }));
    if (!fr.length || fr.some((f) => f.den !== fr[0].den)) return null;
    const den = fr[0].den;
    const used = fr.reduce((s, f) => s + f.top, 0);
    const left = /left\?$/.test(en);
    const top = left ? den - used : used;
    if (top < 0) return null;
    return { type: 'fraction_word', answer: fracText(top, den), problem: { parts: fr.map((f) => f.top), den, used, left, top } };
  }
  return null;
}

/**
 * @returns {{type:string, answer:string, problem:object}|null}  null when the text is not recognised.
 */
export function solve(q) {
  const en = String(q.prompt_en || '');
  let m;

  if (en.includes('/')) return solveFraction(q, en);

  if ((m = new RegExp(`^Round ${NUM} to the nearest (ten-thousand|thousand|hundred|ten)\\.?$`).exec(en))) {
    const n = parseNumber(m[1]);
    const place = placeByEnglish(m[2]);
    const r = roundTo(n, place.exp);
    const targetDigit = Math.floor(n / 10 ** place.exp) % 10;
    return {
      type: 'rounding',
      answer: fmt(r.result),
      problem: { n, place, rightPlace: PLACES[place.exp - 1], ...r, targetDigit, carry: r.direction === 'up' && targetDigit === 9 },
    };
  }

  if ((m = new RegExp(`^In ${NUM}, what is the value of the digit (\\d) in the (ten-thousands|thousands|hundreds|tens|ones) place\\?$`).exec(en))) {
    const n = parseNumber(m[1]);
    const place = placeByEnglish(m[3]);
    const digit = Number(m[2]);
    const actual = Math.floor(n / 10 ** place.exp) % 10;
    const occurrences = [...String(n)].filter((c) => Number(c) === digit).length;
    return {
      type: 'place_value',
      answer: fmt(actual * 10 ** place.exp),
      problem: { n, place, digit, actualDigit: actual, digitMatches: actual === digit, occurrences, value: actual * 10 ** place.exp },
    };
  }

  if ((m = new RegExp(`^Write ${NUM} in expanded form\\.?$`).exec(en))) {
    const n = parseNumber(m[1]);
    const parts = expandedParts(n);
    return {
      type: 'expanded_form',
      answer: parts.map(fmt).join(' + '),
      problem: { n, parts, zeros: parts.filter((p) => p === 0).length },
    };
  }

  if ((m = new RegExp(`^Compare ${NUM} and ${NUM}\\.?$`).exec(en))) {
    const a = parseNumber(m[1]);
    const b = parseNumber(m[2]);
    const sa = String(a); const sb = String(b);
    let firstDiff = null;
    if (sa.length === sb.length) firstDiff = [...sa].findIndex((c, i) => c !== sb[i]);
    const diffExp = firstDiff === null || firstDiff < 0 ? null : sa.length - 1 - firstDiff;
    return {
      type: 'compare',
      answer: symbolFor(a, b),
      problem: { a, b, symbol: symbolFor(a, b), lenA: sa.length, lenB: sb.length, diffExp, diffDigits: diffExp === null ? null : [Number(sa[firstDiff]), Number(sb[firstDiff])] },
    };
  }

  if ((m = /^Order (.+) from (smallest to biggest|biggest to smallest)\.?$/.exec(en))) {
    const nums = m[1].split(';').map((s) => parseNumber(s.trim()));
    if (nums.some((x) => x === null)) return null;
    const ascending = m[2] === 'smallest to biggest';
    const sorted = [...nums].sort((x, y) => (ascending ? x - y : y - x));
    return { type: 'order', answer: sorted.map(fmt).join(' ; '), problem: { nums, ascending, sorted } };
  }

  if (/pattern/i.test(en) && typeof q.visual === 'string' && q.visual.includes('…')) {
    const cells = q.visual.split(';').map((s) => s.trim());
    const gap = cells.indexOf('…');
    const known = cells.map((c, i) => [i, c === '…' ? null : parseNumber(c)]).filter(([, v]) => v !== null);
    if (known.length < 2 || gap < 0) return null;
    const [i0, v0] = known[0];
    const [i1, v1] = known[1];
    const step = (v1 - v0) / (i1 - i0);
    if (!Number.isInteger(step) || step === 0) return null;
    const consistent = known.every(([i, v]) => v === v0 + (i - i0) * step);
    if (!consistent) return { type: 'sequence', answer: null, problem: { cells, step, consistent } };
    const missing = v0 + (gap - i0) * step;
    return { type: 'sequence', answer: fmt(missing), problem: { cells, gap, step, missing, previous: missing - step, consistent } };
  }

  if ((m = new RegExp(`^${NUM} times ten`, 'i').exec(en))) {
    const n = parseNumber(m[1]);
    return { type: 'read_number', answer: fmt(n * 10), problem: { kind: 'times_ten', n, result: n * 10 } };
  }

  if ((m = /“([^”]+)”/.exec(en)) && /numeral/i.test(en)) {
    const fromEn = parseEnglishNumberWords(m[1]);
    const fromKm = parseKhmerNumberWords(q.visual || '');
    return { type: 'read_number', answer: fmt(fromEn), problem: { kind: 'words', n: fromEn, fromEn, fromKm, words: m[1] } };
  }

  if (/numeral/i.test(en) && /largest 5-digit/i.test(en)) {
    const fromKm = parseKhmerNumberWords(q.visual || '');
    return { type: 'read_number', answer: fmt(99999), problem: { kind: 'largest_five_digit', n: 99999, fromKm } };
  }

  if ((m = new RegExp(`^${NUM} ([+−-]) ${NUM} = \\?$`).exec(en))) {
    const a = parseNumber(m[1]); const b = parseNumber(m[3]);
    if (m[2] !== '+') return { type: 'subtraction', answer: fmt(a - b), problem: { a, b, result: a - b } };
    const columns = columnAdd(a, b);
    return { type: 'addition', answer: fmt(a + b), problem: { a, b, result: a + b, columns, carries: columns.filter((c) => c.carryOut).length } };
  }

  // Word problem with exactly two amounts to put together ("How many kilograms is that altogether?").
  if (/altogether\?$/.test(en)) {
    const nums = [...en.matchAll(new RegExp(NUM, 'g'))].map((x) => parseNumber(x[1]));
    if (nums.length !== 2) return null;
    const [a, b] = nums;
    const unit = /\d kg\b/.test(en) ? 'kg' : null;
    const columns = columnAdd(a, b);
    return { type: 'addition_word', answer: fmt(a + b), problem: { a, b, result: a + b, unit, columns, carries: columns.filter((c) => c.carryOut).length } };
  }

  return null;
}
