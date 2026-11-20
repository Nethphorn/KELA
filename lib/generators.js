// Seeded generators for NEW practice problems (same shapes as the curriculum bank).
// Used to build the fine-tuning set: the model must learn how to *teach*, so we need many correct
// problems it has never seen, including ones that never appear in the curriculum. Every problem is
// re-solved by lib/solver.js before it is emitted, so a generator bug cannot create a wrong example.
import { fmt, normalizeOption } from './numbers.js';
import { PLACES, westernDigitsToKhmer } from './khmer.js';
import { solve, roundTo, expandedParts, columnAdd } from './solver.js';
import { difficultyOf } from './difficulty.js';

export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = (arr) => arr[int(0, arr.length - 1)];
  const shuffle = (arr) => { const o = [...arr]; for (let i = o.length - 1; i > 0; i--) { const j = int(0, i); [o[i], o[j]] = [o[j], o[i]]; } return o; };
  return { next, int, pick, shuffle };
}

// ---- number words ---------------------------------------------------------
const EN_ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const enBelow100 = (n) => (n < 20 ? EN_ONES[n] : EN_TENS[Math.floor(n / 10)] + (n % 10 ? `-${EN_ONES[n % 10]}` : ''));
export function numberToEnglish(n) {
  const parts = [];
  const th = Math.floor(n / 1000); const rest = n % 1000;
  if (th) parts.push(`${enBelow100(th)} thousand`);
  if (Math.floor(rest / 100)) parts.push(`${EN_ONES[Math.floor(rest / 100)]} hundred`);
  if (rest % 100) parts.push(enBelow100(rest % 100));
  return parts.join(' ');
}

const KM_UNITS = ['', 'មួយ', 'ពីរ', 'បី', 'បួន', 'ប្រាំ', 'ប្រាំមួយ', 'ប្រាំពីរ', 'ប្រាំបី', 'ប្រាំបួន'];
const KM_TENS = ['', 'ដប់', 'ម្ភៃ', 'សាមសិប', 'សែសិប', 'ហាសិប', 'ហុកសិប', 'ចិតសិប', 'ប៉ែតសិប', 'កៅសិប'];
const kmBelow100 = (n) => KM_TENS[Math.floor(n / 10)] + KM_UNITS[n % 10];
/** Full words, e.g. ប្រាំមួយម៉ឺនពីរពាន់ហាសិបប្រាំ */
export function numberToKhmerWords(n) {
  const d = [Math.floor(n / 10000), Math.floor(n / 1000) % 10, Math.floor(n / 100) % 10];
  return (d[0] ? KM_UNITS[d[0]] + 'ម៉ឺន' : '') + (d[1] ? KM_UNITS[d[1]] + 'ពាន់' : '') + (d[2] ? KM_UNITS[d[2]] + 'រយ' : '') + (n % 100 ? kmBelow100(n % 100) : '');
}
/** Textbook "visual" style, e.g. ៦ម៉ឺន ២ពាន់ ហាសិបប្រាំ */
export function numberToKhmerVisual(n) {
  const d = [Math.floor(n / 10000), Math.floor(n / 1000) % 10, Math.floor(n / 100) % 10];
  const out = [];
  if (d[0]) out.push(`${westernDigitsToKhmer(d[0])}ម៉ឺន`);
  if (d[1]) out.push(`${westernDigitsToKhmer(d[1])}ពាន់`);
  if (d[2]) out.push(`${westernDigitsToKhmer(d[2])}រយ`);
  if (n % 100) out.push(kmBelow100(n % 100));
  return out.join(' ');
}

// ---- helpers ----------------------------------------------------------------
function finish(r, base, correctText, distractors, solvedExpect) {
  const uniq = [];
  const seen = new Set([normalizeOption(correctText)]);
  for (const d of distractors) {
    const k = normalizeOption(d);
    if (!seen.has(k)) { seen.add(k); uniq.push(d); }
  }
  if (uniq.length < 3) return null;
  const options = r.shuffle([correctText, ...uniq.slice(0, 3)]);
  const q = { ...base, options, answer: options.indexOf(correctText) };
  const s = solve(q);
  if (!s || normalizeOption(s.answer) !== normalizeOption(correctText) || (solvedExpect && s.type !== solvedExpect)) return null;
  q.difficulty = difficultyOf(s);
  return q;
}

const KM = {
  expanded: (n) => `ចូរសរសេរចំនួន ${fmt(n)} ជាទម្រង់ពង្រាយ`,
  round: (n, p) => `ចូរបង្គត់ចំនួន ${fmt(n)} ត្រឹម${p.km_place}`,
  place: (n, d, p) => `ក្នុងចំនួន ${fmt(n)} លេខ ${d} នៅ${p.km_place} មានតម្លៃស្មើនឹងប៉ុន្មាន?`,
  compare: (a, b) => `ចូរប្រៀបធៀបចំនួន ${fmt(a)} និង ${fmt(b)}`,
  order: (nums, asc) => `ចូររៀបចំនួន ${nums.map(fmt).join(' ; ')} តាមលំដាប់${asc ? 'ពីតូចទៅធំ' : 'ពីធំទៅតូច'}`,
  sequence: 'ចូរបំពេញចំនួនដែលបាត់តាមលំនាំ',
  read: (n) => `${numberToKhmerWords(n)} គឺជាចំនួនអ្វី?`,
};

// ---- per-topic generators ---------------------------------------------------
const GENERATORS = {
  rounding(r) {
    const place = r.pick(PLACES.slice(1));
    const lo = place.exp === 4 ? 10000 : 10 ** place.exp;
    const n = r.int(lo, 99999);
    const correct = roundTo(n, place.exp);
    const wrongWay = correct.direction === 'up' ? correct.down : correct.up;
    const others = PLACES.slice(1).filter((p) => p.exp !== place.exp).map((p) => roundTo(n, p.exp).result);
    const cand = [wrongWay, ...r.shuffle(others), n, correct.result + 10 ** place.exp, Math.max(0, correct.result - 10 ** place.exp)].map(fmt);
    return finish(r, { topic: 'rounding', prompt_en: `Round ${fmt(n)} to the nearest ${place.en_target}.`, prompt_km: KM.round(n, place), visual: fmt(n) }, fmt(correct.result), cand, 'rounding');
  },
  place_value(r) {
    const n = r.int(10000, 99999);
    const place = r.pick(PLACES);
    const digit = Math.floor(n / 10 ** place.exp) % 10;
    const cand = PLACES.filter((p) => p.exp !== place.exp).map((p) => fmt(digit * 10 ** p.exp));
    return finish(r, { topic: 'place_value', prompt_en: `In ${fmt(n)}, what is the value of the digit ${digit} in the ${place.en} place?`, prompt_km: KM.place(n, digit, place), visual: fmt(n) }, fmt(digit * 10 ** place.exp), r.shuffle(cand), 'place_value');
  },
  expanded_form(r) {
    let n = r.int(10000, 99999);
    if (r.next() < 0.4) { const z = r.int(0, 3); n = Number(String(n).split('').map((c, i) => (i === z + 1 ? '0' : c)).join('')); }
    const parts = expandedParts(n);
    const digits = String(n).split('').map(Number);
    const fmtParts = (ps) => ps.map(fmt).join(' + ');
    const swap = (i) => { const d = [...digits]; [d[i], d[i + 1]] = [d[i + 1], d[i]]; return fmtParts(d.map((x, k) => x * 10 ** (4 - k))); };
    const noPlace = fmtParts(digits.map((x, k) => (k < 4 ? x * 10 ** (3 - k) : x)));
    const reversed = fmtParts([...digits].reverse().map((x, k) => x * 10 ** (4 - k)));
    const cand = [swap(r.int(0, 3)), swap(r.int(0, 3)), noPlace, reversed, swap(0), swap(1), swap(2)];
    return finish(r, { topic: 'expanded_form', prompt_en: `Write ${fmt(n)} in expanded form.`, prompt_km: KM.expanded(n), visual: fmt(n) }, fmtParts(parts), cand, 'expanded_form');
  },
  compare(r) {
    const a = r.int(1000, 99999);
    const mode = r.int(0, 2);
    let b;
    if (mode === 0) b = r.int(1000, 99999);
    else if (mode === 1) { const s = String(a).split(''); const k = r.int(2, s.length - 1); s[k] = String((Number(s[k]) + r.int(1, 8)) % 10); b = Number(s.join('')); }
    else b = r.int(100, 9999);
    if (a === b) return null;
    const correct = a > b ? '>' : '<';
    const q = { topic: 'compare', prompt_en: `Compare ${fmt(a)} and ${fmt(b)}.`, prompt_km: KM.compare(a, b), visual: `${fmt(a)}  ?  ${fmt(b)}` };
    const options = r.shuffle(['>', '<', '=']);
    const full = { ...q, options, answer: options.indexOf(correct) };
    const s = solve(full);
    if (!s || s.answer !== correct) return null;
    full.difficulty = difficultyOf(s);
    return full;
  },
  order(r) {
    const nums = new Set();
    while (nums.size < 3) nums.add(r.int(1000, 99999));
    const list = [...nums];
    const asc = r.next() < 0.5;
    const sorted = [...list].sort((x, y) => (asc ? x - y : y - x));
    const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].map((p) => p.map((i) => list[i]).map(fmt).join(' ; '));
    return finish(r, { topic: 'order', prompt_en: `Order ${list.map(fmt).join(' ; ')} from ${asc ? 'smallest to biggest' : 'biggest to smallest'}.`, prompt_km: KM.order(list, asc), visual: list.map(fmt).join('  ') }, sorted.map(fmt).join(' ; '), r.shuffle(perms), 'order');
  },
  sequence(r) {
    const step = r.pick([2, 5, 10, 100, 500, 1000, 2000, 5000, 10000, 20000]);
    const len = r.int(4, 6);
    const start = r.int(1, Math.max(1, Math.floor((99000 - step * len) / Math.max(step, 1)))) * (step >= 10 ? step : 1) + (step < 10 ? 10000 : 0);
    const seq = Array.from({ length: len }, (_, i) => start + i * step);
    const gap = r.int(1, len - 2);
    const missing = seq[gap];
    if (seq.at(-1) > 100000) return null;
    const cells = seq.map((v, i) => (i === gap ? '…' : fmt(v)));
    const cand = [missing + step, missing - step, missing + 2 * step, missing - 2 * step, missing + 1].filter((x) => x > 0).map(fmt);
    return finish(r, { topic: 'sequence', prompt_en: 'Fill in the missing number in the pattern.', prompt_km: KM.sequence, visual: cells.join(' ; ') }, fmt(missing), cand, 'sequence');
  },
  read_number(r) {
    const n = r.int(10001, 99999);
    if (n % 1000 === 0) return null;
    const d = [Math.floor(n / 10000), Math.floor(n / 1000) % 10, Math.floor(n / 100) % 10, n % 100];
    const noZero = Number(`${d[0]}${d[1]}${d[2] || ''}${d[3] || ''}`);
    const swapped = Number(`${d[0]}${d[2]}${d[1]}${String(d[3]).padStart(2, '0')}`);
    const cand = [noZero, swapped, n + 1000, n - 1000, Math.floor(n / 10), n * 10 > 99999 ? n + 10 : n * 10].filter((x) => x > 0 && x !== n).map(fmt);
    return finish(r, { topic: 'read_number', prompt_en: `Which numeral is “${numberToEnglish(n)}”?`, prompt_km: KM.read(n), visual: numberToKhmerVisual(n) }, fmt(n), cand, 'read_number');
  },
  // ---- lesson 3: addition --------------------------------------------------
  addition(r) {
    let a; let b;
    if (r.next() < 0.3) { a = r.int(0, 10); b = r.int(1, 10); } else { a = r.int(1000, 89999); b = r.int(10, Math.min(20000, 99999 - a)); }
    const c = a + b;
    const noCarry = columnAdd(a, b).reduce((s, col) => s + ((col.da + col.db) % 10) * 10 ** col.exp, 0);
    const cand = c <= 20
      ? [c - 1, c + 1, c + 2, c - 2]
      : [noCarry, a - b, a + b * 10, c + 100, c - 100, c + 1000, c - 10];
    const sum = `${fmt(a)} + ${fmt(b)}`;
    return finish(r, { topic: 'addition', prompt_en: `${sum} = ?`, prompt_km: `គណនា ៖ ${sum} = ?`, visual: sum }, fmt(c), cand.filter((x) => x >= 0).map(fmt), 'addition');
  },
  addition_word(r) {
    const a = r.int(1000, 60000); const b = r.int(100, 30000);
    const c = a + b;
    const cand = [a - b, columnAdd(a, b).reduce((s, col) => s + ((col.da + col.db) % 10) * 10 ** col.exp, 0), c + 100, c - 1000, c + 10].filter((x) => x > 0).map(fmt);
    const story = r.pick([
      () => { const crop = r.pick([['cassava', 'ដំឡូងមី'], ['rice', 'ស្រូវ'], ['mangoes', 'ស្វាយ'], ['corn', 'ពោត']]); return {
        en: `A farm harvests ${fmt(a)} kg of ${crop[0]} in the first field and ${fmt(b)} kg in the second field. How many kilograms is that altogether?`,
        km: `កសិដ្ឋានមួយប្រមូលផល${crop[1]} ${fmt(a)}kg នៅចម្ការទី១ និង ${fmt(b)}kg នៅចម្ការទី២។ តើទាំងអស់បានប៉ុន្មានគីឡូក្រាម?`, visual: `${fmt(a)} kg + ${fmt(b)} kg` }; },
      () => ({
        en: `A library has ${fmt(a)} books and gets ${fmt(b)} more books. How many books are there altogether?`,
        km: `បណ្ណាល័យមួយមានសៀវភៅ ${fmt(a)} ក្បាល ហើយទទួលបានថែម ${fmt(b)} ក្បាល។ តើមានសៀវភៅទាំងអស់ប៉ុន្មានក្បាល?`, visual: `${fmt(a)} + ${fmt(b)}` }),
    ])();
    return finish(r, { topic: 'addition_word', prompt_en: story.en, prompt_km: story.km, visual: story.visual }, fmt(c), cand, 'addition_word');
  },

  // ---- lesson 2: fractions with the same denominator --------------------------
  fraction_compare(r) {
    const den = r.int(3, 16); const a = r.int(1, den);
    const c = r.next() < 0.1 ? a : r.int(1, den);
    const correct = a > c ? '>' : a < c ? '<' : '=';
    const options = r.shuffle(['<', '>', '=']);
    const q = { topic: 'fraction_compare', prompt_en: `Compare ${a}/${den} and ${c}/${den}.`, prompt_km: `តើសញ្ញាណាមួយត្រូវបំពេញចន្លោះ ៖ ${a}/${den} ▢ ${c}/${den} ?`, visual: `${a}/${den} ▢ ${c}/${den}`, options, answer: options.indexOf(correct) };
    const s = solve(q);
    if (!s || s.answer !== correct) return null;
    q.difficulty = difficultyOf(s);
    return q;
  },
  fraction_order(r) {
    const den = r.int(4, 12);
    const tops = new Set();
    while (tops.size < 4) tops.add(r.int(1, den));
    const list = [...tops];
    const asc = r.next() < 0.5;
    const sorted = [...list].sort((x, y) => (asc ? x - y : y - x));
    const show = (xs) => xs.map((t) => `${t}/${den}`).join(' ; ');
    const swap = (i) => { const o = [...sorted]; [o[i], o[i + 1]] = [o[i + 1], o[i]]; return show(o); };
    const cand = [show([...sorted].reverse()), swap(r.int(0, 2)), swap(r.int(0, 2)), show(list), show(r.shuffle(list)), swap(0), swap(1), swap(2)];
    return finish(r, { topic: 'fraction_order', prompt_en: `Order ${show(list)} from ${asc ? 'smallest to biggest' : 'biggest to smallest'}.`, prompt_km: `រៀបលំដាប់ប្រភាគ${asc ? 'ពីតូចទៅធំ' : 'ពីធំទៅតូច'} ៖ ${show(list)}`, visual: show(list) }, show(sorted), cand, 'fraction_order');
  },
  fraction_equivalent(r) {
    const k = r.int(2, 5);
    const kind = r.pick(['up', 'down', 'which']);
    if (kind === 'which') {
      const b = r.int(2, 6); const a = r.int(1, b - 1);
      const right = `${a * k}/${b * k}`;
      const cand = [`${a * k}/${b}`, `${a}/${b * k}`, `${a + k}/${b + k}`, `${a * k}/${b * k + 1}`, `${a}/${b + k}`];
      return finish(r, { topic: 'fraction_equivalent', prompt_en: `Which fraction is equal to ${a}/${b}?`, prompt_km: `តើប្រភាគ ${a}/${b} ស្មើនឹងប្រភាគខាងក្រោមណា ?`, visual: `${a}/${b}` }, right, cand, 'fraction_equivalent');
    }
    let a; let b; let d; let top;
    if (kind === 'up') { b = r.int(2, 9); a = r.int(1, b - 1); d = b * k; top = a * k; } else { d = r.int(2, 9); top = r.int(1, d - 1); b = d * k; a = top * k; }
    const blank = `${a}/${b} = ?/${d}`;
    const cand = [a, d, b, top + 1, top - 1, top + k].filter((x) => x > 0).map(String);
    return finish(r, { topic: 'fraction_equivalent', prompt_en: `Fill in the blank: ${blank}.`, prompt_km: `បំពេញចន្លោះ ៖ ${blank}`, visual: blank }, String(top), cand, 'fraction_equivalent');
  },
  fraction_add_sub(r) {
    const den = r.int(3, 12);
    const add = r.next() < 0.5;
    let a; let c;
    if (add) { a = r.int(1, den - 1); c = r.int(1, den - a); } else { a = r.int(2, den); c = r.int(1, a - 1); }
    const top = add ? a + c : a - c;
    const other = add ? Math.abs(a - c) : a + c;
    const cand = [`${top}/${den * 2}`, ...(add ? [] : [`${top}/0`]), `${other}/${den}`, `${top + 1}/${den}`, `${top - 1}/${den}`].filter((x) => !x.startsWith('-'));
    const sum = `${a}/${den} ${add ? '+' : '-'} ${c}/${den}`;
    return finish(r, { topic: 'fraction_add_sub', prompt_en: `${sum} = ?`, prompt_km: `គណនា ៖ ${sum} = ?`, visual: sum }, `${top}/${den}`, cand, 'fraction_add_sub');
  },
  fraction_word(r) {
    const den = r.int(4, 12);
    const [n1, n2] = r.shuffle([['Dara', 'ដារ៉ា'], ['Sophy', 'សុភី'], ['Bopha', 'បុប្ផា'], ['Vibol', 'វិបុល'], ['Chenda', 'ចិន្តា']]);
    const left = r.next() < 0.5;
    const parts = left ? [r.int(1, den - 2)] : [r.int(1, den - 2)];
    parts.push(r.int(1, den - 1 - parts[0]));
    if (!left && r.next() < 0.4 && parts[0] + parts[1] < den) parts.push(r.int(1, den - parts[0] - parts[1]));
    const used = parts.reduce((s, x) => s + x, 0);
    const top = left ? den - used : used;
    const f = (t) => `${t}/${den}`;
    let en; let km;
    if (left) {
      const item = r.pick([['A cake', 'នំខេកមួយ'], ['A pizza', 'នំភីហ្សាមួយ'], ['A garden', 'សួនច្បារមួយ'], ['A chocolate bar', 'សូកូឡាមួយដុំ']]);
      en = `${item[0]} is cut into ${den} equal pieces. ${n1[0]} gets ${f(parts[0])} and ${n2[0]} gets ${f(parts[1])}. What fraction is left?`;
      km = `${item[1]}ចែកជា ${den} ចំណែកស្មើគ្នា ។ ${n1[1]}បាន ${f(parts[0])} និង${n2[1]}បាន ${f(parts[1])} ។ តើនៅសល់ប៉ុន្មានភាគ ?`;
    } else {
      const days = parts.length;
      const enDays = parts.map((t, i) => `${f(t)} on day ${i + 1}`);
      en = `They paint a wall over ${days} days: ${enDays.slice(0, -1).join(', ')} and ${enDays.at(-1)}. What fraction do they paint altogether?`;
      km = `ពួកគេលាបថ្នាំជញ្ជាំង ${days} ថ្ងៃ ។ ${parts.map((t, i) => `ថ្ងៃទី${i + 1} បាន ${f(t)}`).join(' ')} ។ តើទាំង ${days} ថ្ងៃបានប៉ុន្មានភាគ ?`;
    }
    const cand = [f(used), f(den), `${top}/${den * parts.length}`, f(top + 1), f(top - 1)].filter((x) => !x.startsWith('-') && x !== f(top));
    return finish(r, { topic: 'fraction_word', prompt_en: en, prompt_km: km, visual: parts.map(f).join(' ; ') }, f(top), cand, 'fraction_word');
  },
};

const LESSON_OF_TOPIC = { addition: 3, addition_word: 3, fraction_compare: 2, fraction_order: 2, fraction_equivalent: 2, fraction_add_sub: 2, fraction_word: 2 };

export const GENERATED_TOPICS = Object.keys(GENERATORS);

/**
 * @param {string} topic
 * @param {number} count
 * @param {object} o
 * @param {number} o.seed
 * @param {Set<string>} [o.exclude]   signatures (topic|prompt_en|visual) that must not be produced
 */
export function generateProblems(topic, count, { seed, exclude = new Set() }) {
  const gen = GENERATORS[topic];
  if (!gen) throw new Error(`no generator for topic ${topic}`);
  const r = rng(seed);
  const out = [];
  const used = new Set(exclude);
  let guard = 0;
  while (out.length < count && guard++ < count * 200) {
    const q = gen(r);
    if (!q) continue;
    const sig = signature(q);
    if (used.has(sig)) continue;
    used.add(sig);
    out.push({ ...q, id: `syn-${topic}-${seed}-${out.length + 1}`, lesson_id: LESSON_OF_TOPIC[topic] ?? 1, type: 'choice', tts_text: q.prompt_km });
  }
  if (out.length < count) throw new Error(`could only generate ${out.length}/${count} unique ${topic} problems`);
  return out;
}

export const signature = (q) => `${q.topic}|${q.prompt_en}|${q.visual}`;
