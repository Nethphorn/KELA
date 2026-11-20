// Khmer text helpers: digits, place names, and number-word parsing.
// Used by the validator (independent math checks) and by explanation templates.

const KH_ZERO = 0x17e0;

export function khmerDigitsToWestern(text) {
  return String(text).replace(/[០-៩]/g, (ch) => String(ch.codePointAt(0) - KH_ZERO));
}

export function westernDigitsToKhmer(text) {
  return String(text).replace(/\d/g, (d) => String.fromCodePoint(KH_ZERO + Number(d)));
}

export function hasKhmer(text) {
  return /[ក-៿]/.test(String(text));
}

/** Share of letters (non-space, non-digit, non-punctuation) that are Khmer script. */
export function khmerLetterRatio(text) {
  const letters = [...String(text)].filter((ch) => /\p{L}|\p{M}/u.test(ch));
  if (!letters.length) return 0;
  return letters.filter((ch) => /[ក-៿]/.test(ch)).length / letters.length;
}

/** Place names indexed by exponent of ten (0 = ones). */
export const PLACES = [
  { exp: 0, key: 'ones', en: 'ones', en_target: 'one', km: 'ឯកតា', km_place: 'ខ្ទង់ឯកតា' },
  { exp: 1, key: 'tens', en: 'tens', en_target: 'ten', km: 'ដប់', km_place: 'ខ្ទង់ដប់' },
  { exp: 2, key: 'hundreds', en: 'hundreds', en_target: 'hundred', km: 'រយ', km_place: 'ខ្ទង់រយ' },
  { exp: 3, key: 'thousands', en: 'thousands', en_target: 'thousand', km: 'ពាន់', km_place: 'ខ្ទង់ពាន់' },
  { exp: 4, key: 'ten-thousands', en: 'ten-thousands', en_target: 'ten-thousand', km: 'ម៉ឺន', km_place: 'ខ្ទង់ម៉ឺន' },
];

export function placeByEnglish(name) {
  const n = String(name).toLowerCase();
  return PLACES.find((p) => p.en === n || p.en_target === n || p.key === n) || null;
}

// ---- Khmer number words -------------------------------------------------

const KH_SMALL = {
  'មួយ': 1, 'ពីរ': 2, 'បី': 3, 'បួន': 4, 'ប្រាំ': 5,
  'ប្រាំមួយ': 6, 'ប្រាំពីរ': 7, 'ប្រាំបី': 8, 'ប្រាំបួន': 9,
};
const KH_TENS = {
  'ដប់': 10, 'ម្ភៃ': 20, 'សាមសិប': 30, 'សែសិប': 40, 'ហាសិប': 50,
  'ហុកសិប': 60, 'ចិតសិប': 70, 'ប៉ែតសិប': 80, 'កៅសិប': 90,
};
const KH_SCALE = { 'ម៉ឺន': 10000, 'ពាន់': 1000, 'រយ': 100, 'សែន': 100000 };

const VOCAB = [
  ...Object.entries(KH_SMALL).map(([w, v]) => [w, 'small', v]),
  ...Object.entries(KH_TENS).map(([w, v]) => [w, 'tens', v]),
  ...Object.entries(KH_SCALE).map(([w, v]) => [w, 'scale', v]),
].sort((a, b) => b[0].length - a[0].length);

/**
 * Parse a Khmer number phrase such as "ប្រាំមួយម៉ឺនពីរពាន់ហាសិបប្រាំ" or
 * "៦ម៉ឺន ២ពាន់ ហាសិបប្រាំ". Returns an integer, or null if any part is unknown.
 */
export function parseKhmerNumberWords(input) {
  const text = khmerDigitsToWestern(input).replace(/\s+/g, '');
  let i = 0;
  let acc = 0;
  let total = 0;
  while (i < text.length) {
    const digit = /^\d/.exec(text.slice(i));
    if (digit) {
      acc += Number(digit[0]);
      i += 1;
      continue;
    }
    const hit = VOCAB.find(([w]) => text.startsWith(w, i));
    if (!hit) return null;
    const [word, kind, value] = hit;
    if (kind === 'scale') {
      total += (acc || 1) * value;
      acc = 0;
    } else {
      acc += value;
    }
    i += word.length;
  }
  return total + acc;
}

// ---- English number words ----------------------------------------------

const EN_UNITS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const EN_TENS = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

export function parseEnglishNumberWords(input) {
  const tokens = String(input).toLowerCase().replace(/[“”"]/g, '').replace(/-/g, ' ').split(/\s+/).filter(Boolean);
  let total = 0;
  let current = 0;
  for (const t of tokens) {
    if (t === 'and') continue;
    if (t in EN_UNITS) current += EN_UNITS[t];
    else if (t in EN_TENS) current += EN_TENS[t];
    else if (t === 'hundred') current = (current || 1) * 100;
    else if (t === 'thousand') { total += (current || 1) * 1000; current = 0; }
    else return null;
  }
  return total + current;
}
