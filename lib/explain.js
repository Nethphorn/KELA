// Bilingual (Khmer + English) step-by-step explanation templates and distractor diagnosis.
// Khmer text here is machine-authored and must go through native-speaker review before release;
// build-curriculum marks every generated string with a review status.
import { fmt, parseNumber, normalizeOption } from './numbers.js';
import { PLACES, placeByEnglish } from './khmer.js';
import { roundTo, expandedParts, parseFraction } from './solver.js';

const P = (exp) => PLACES[exp];
const sentence = (s) => `${s}។`;

/** Build {steps_en, steps_km, explanation_en, explanation_km} from a solver result. */
export function explain(solved) {
  const { type, problem: p, answer } = solved;
  let en = [];
  let km = [];

  switch (type) {
    case 'rounding': {
      const T = p.place; const R = p.rightPlace;
      en = [
        `We need to round ${fmt(p.n)} to the nearest ${T.en_target}.`,
        `Look at the digit one place to the right, in the ${R.en} place: it is ${p.rightDigit}.`,
        p.direction === 'up'
          ? `${p.rightDigit} is 5 or more, so we round up.`
          : `${p.rightDigit} is less than 5, so we round down (the ${T.en_target} digit stays the same).`,
        ...(p.carry ? [`The ${T.en_target} digit is 9, so adding one carries over to the next place.`] : []),
        `The answer is ${answer}.`,
      ];
      km = [
        sentence(`យើងត្រូវបង្គត់ ${fmt(p.n)} ត្រឹម${T.km_place}`),
        sentence(`មើលលេខនៅ${R.km_place} (ខាងស្តាំ${T.km_place}) គឺលេខ ${p.rightDigit}`),
        p.direction === 'up'
          ? sentence(`${p.rightDigit} ធំជាង ឬស្មើ 5 ដូច្នេះយើងបង្គត់ឡើង`)
          : sentence(`${p.rightDigit} តូចជាង 5 ដូច្នេះយើងបង្គត់ចុះ (លេខនៅ${T.km_place}នៅដដែល)`),
        ...(p.carry ? [sentence(`លេខនៅ${T.km_place}ជា 9 ដូច្នេះពេលបូកមួយ វាបន្តទៅខ្ទង់ខាងឆ្វេង`)] : []),
        sentence(`ចម្លើយគឺ ${answer}`),
      ];
      break;
    }
    case 'place_value': {
      const T = p.place;
      en = [
        `In ${fmt(p.n)}, look at the ${T.en} place.`,
        `The digit in the ${T.en} place is ${p.actualDigit}.`,
        `${p.actualDigit} in the ${T.en} place is worth ${fmt(p.value)}.`,
      ];
      km = [
        sentence(`ក្នុងចំនួន ${fmt(p.n)} សូមមើល${T.km_place}`),
        sentence(`លេខនៅ${T.km_place}គឺ ${p.actualDigit}`),
        sentence(`លេខ ${p.actualDigit} នៅ${T.km_place}មានតម្លៃ ${fmt(p.value)}`),
      ];
      break;
    }
    case 'expanded_form': {
      en = [
        `Write the value of each place, from the biggest place to the ones place.`,
        `${fmt(p.n)} = ${answer}.`,
      ];
      km = [
        sentence('សរសេរតម្លៃនៃខ្ទង់នីមួយៗ ចាប់ពីខ្ទង់ធំបំផុតទៅខ្ទង់ឯកតា'),
        sentence(`${fmt(p.n)} = ${answer}`),
      ];
      if (p.zeros > 0) {
        en.push('A place that holds the digit 0 is worth 0.');
        km.push(sentence('ខ្ទង់ដែលមានលេខ 0 មានតម្លៃ 0'));
      }
      break;
    }
    case 'compare': {
      if (p.lenA !== p.lenB) {
        const bigger = p.a > p.b ? fmt(p.a) : fmt(p.b);
        en = [
          `${fmt(p.a)} has ${p.lenA} digits and ${fmt(p.b)} has ${p.lenB} digits.`,
          `The number with more digits is bigger, so ${bigger} is bigger.`,
          `${fmt(p.a)} ${p.symbol} ${fmt(p.b)}.`,
        ];
        km = [
          sentence(`${fmt(p.a)} មាន ${p.lenA} ខ្ទង់ ហើយ ${fmt(p.b)} មាន ${p.lenB} ខ្ទង់`),
          sentence(`ចំនួនដែលមានខ្ទង់ច្រើនជាងគឺធំជាង ដូច្នេះ ${bigger} ធំជាង`),
          sentence(`${fmt(p.a)} ${p.symbol} ${fmt(p.b)}`),
        ];
      } else if (p.diffExp === null) {
        en = [`Both numbers are the same, so ${fmt(p.a)} = ${fmt(p.b)}.`];
        km = [sentence(`ចំនួនទាំងពីរដូចគ្នា ដូច្នេះ ${fmt(p.a)} = ${fmt(p.b)}`)];
      } else {
        const D = P(p.diffExp);
        const [x, y] = p.diffDigits;
        en = [
          `Both numbers have ${p.lenA} digits, so compare from the left.`,
          `The first place that is different is the ${D.en} place: ${x} and ${y}.`,
          `${x} ${x > y ? 'is bigger than' : 'is smaller than'} ${y}, so ${fmt(p.a)} ${p.symbol} ${fmt(p.b)}.`,
        ];
        km = [
          sentence(`ចំនួនទាំងពីរមាន ${p.lenA} ខ្ទង់ ដូច្នេះប្រៀបធៀបពីខាងឆ្វេង`),
          sentence(`${D.km_place}ជាខ្ទង់ដំបូងដែលខុសគ្នា៖ ${x} និង ${y}`),
          sentence(`${x} ${x > y ? 'ធំជាង' : 'តូចជាង'} ${y} ដូច្នេះ ${fmt(p.a)} ${p.symbol} ${fmt(p.b)}`),
        ];
      }
      break;
    }
    case 'order': {
      const word = p.ascending ? 'smallest to biggest' : 'biggest to smallest';
      const wordKm = p.ascending ? 'ពីតូចទៅធំ' : 'ពីធំទៅតូច';
      en = [
        'Compare two numbers at a time: more digits means bigger; with the same digits, compare from the left.',
        `From ${word}: ${answer}.`,
      ];
      km = [
        sentence('ប្រៀបធៀបចំនួនម្តងពីរ៖ ចំនួនដែលមានខ្ទង់ច្រើនជាងគឺធំជាង បើខ្ទង់ស្មើគ្នា ប្រៀបធៀបពីខាងឆ្វេង'),
        sentence(`តាមលំដាប់${wordKm}៖ ${answer}`),
      ];
      break;
    }
    case 'sequence': {
      const dir = p.step > 0 ? 'goes up' : 'goes down';
      const dirKm = p.step > 0 ? 'កើនឡើង' : 'ថយចុះ';
      en = [
        `Find the jump between neighbouring numbers: the pattern ${dir} by ${fmt(Math.abs(p.step))} each time.`,
        `${fmt(p.previous)} ${p.step > 0 ? '+' : '−'} ${fmt(Math.abs(p.step))} = ${answer}.`,
        `The missing number is ${answer}.`,
      ];
      km = [
        sentence(`រកចម្ងាយរវាងចំនួនជិតគ្នា៖ លំនាំនេះ${dirKm}ម្តងៗ ${fmt(Math.abs(p.step))}`),
        sentence(`${fmt(p.previous)} ${p.step > 0 ? '+' : '−'} ${fmt(Math.abs(p.step))} = ${answer}`),
        sentence(`ចំនួនដែលបាត់គឺ ${answer}`),
      ];
      break;
    }
    case 'read_number': {
      if (p.kind === 'times_ten') {
        en = [`Ten times ${fmt(p.n)} is ${answer}. Ten ten-thousands make one hundred thousand.`];
        km = [sentence(`ដប់ដងនៃ ${fmt(p.n)} គឺ ${answer} ដប់ម៉ឺនស្មើមួយសែន`)];
      } else if (p.kind === 'largest_five_digit') {
        en = ['The biggest 5-digit number has the digit 9 in every place.', `It is ${answer}.`];
        km = [sentence('ចំនួនប្រាំខ្ទង់ដែលធំបំផុតមានលេខ 9 គ្រប់ខ្ទង់'), sentence(`ចំនួននោះគឺ ${answer}`)];
      } else {
        const groups = groupParts(p.n);
        en = [`Split the words into parts: ${groups.map(fmt).join(' + ')}.`, `Add them: ${answer}.`];
        km = [sentence(`បំបែកជាផ្នែក៖ ${groups.map(fmt).join(' + ')}`), sentence(`បូកគ្នា ស្មើ ${answer}`)];
      }
      break;
    }
    case 'addition':
    case 'addition_word': {
      const sum = `${fmt(p.a)} + ${fmt(p.b)} = ${answer}${p.unit ? ` ${p.unit}` : ''}`;
      if (p.a >= 100 || p.b >= 100 || (p.a >= 10 && p.b >= 10)) { // column method; counting on is for small numbers
        const carries = p.columns.filter((c) => c.carryOut && P(c.exp));
        en = [
          'Write the numbers in columns so the ones line up.',
          'Add each place from the right: ones, tens, hundreds, then thousands.',
          ...carries.map((c) => `In the ${P(c.exp).en} place, ${c.da} + ${c.db}${c.carryIn ? ' + 1' : ''} = ${c.sum}: write ${c.digit} and carry 1.`),
          `${sum}.`,
        ];
        km = [
          sentence('សរសេរចំនួនជាជួរឈរ ឲ្យខ្ទង់ឯកតាត្រង់គ្នា'),
          sentence('បូកខ្ទង់នីមួយៗពីស្តាំ៖ ឯកតា ដប់ រយ រួចពាន់'),
          ...carries.map((c) => sentence(`នៅ${P(c.exp).km_place} ${c.da} + ${c.db}${c.carryIn ? ' + 1' : ''} = ${c.sum}៖ សរសេរ ${c.digit} ហើយត្រាទុក 1`)),
          sentence(sum),
        ];
      } else if (p.a === 0 || p.b === 0) {
        en = ['Adding 0 does not change a number.', `${sum}.`];
        km = [sentence('បូកនឹង 0 ចំនួននៅដដែល'), sentence(sum)];
      } else {
        en = [`Start at ${p.a} and count up ${p.b} more.`, `${sum}.`];
        km = [sentence(`ចាប់ផ្តើមពី ${p.a} រួចរាប់បន្ថែម ${p.b}`), sentence(sum)];
      }
      if (type === 'addition_word') {
        en.unshift('"Altogether" means we add the two amounts.');
        km.unshift(sentence('ពាក្យ «ទាំងអស់» មានន័យថាយើងត្រូវបូកចំនួនទាំងពីរ'));
      }
      break;
    }
    case 'fraction_compare': {
      const [A, C] = [`${p.a}/${p.den}`, `${p.c}/${p.den}`];
      en = [
        `Both fractions have the same denominator, ${p.den}.`,
        `So compare the numerators: ${p.a} and ${p.c}.`,
        p.a === p.c ? `The numerators are equal, so ${A} = ${C}.` : `${p.a} ${p.a > p.c ? 'is bigger than' : 'is smaller than'} ${p.c}, so ${A} ${p.symbol} ${C}.`,
      ];
      km = [
        sentence(`ប្រភាគទាំងពីរមានភាគបែងដូចគ្នា គឺ ${p.den}`),
        sentence(`ដូច្នេះប្រៀបធៀបភាគយក៖ ${p.a} និង ${p.c}`),
        sentence(p.a === p.c ? `ភាគយកស្មើគ្នា ដូច្នេះ ${A} = ${C}` : `${p.a} ${p.a > p.c ? 'ធំជាង' : 'តូចជាង'} ${p.c} ដូច្នេះ ${A} ${p.symbol} ${C}`),
      ];
      break;
    }
    case 'fraction_order': {
      en = ['All the fractions have the same denominator, so compare the numerators.', `From ${p.ascending ? 'smallest to biggest' : 'biggest to smallest'}: ${answer}.`];
      km = [sentence('ប្រភាគទាំងអស់មានភាគបែងដូចគ្នា ដូច្នេះប្រៀបធៀបភាគយក'), sentence(`តាមលំដាប់${p.ascending ? 'ពីតូចទៅធំ' : 'ពីធំទៅតូច'}៖ ${answer}`)];
      break;
    }
    case 'fraction_equivalent': {
      const up = p.d >= p.b;
      const k = up ? p.d / p.b : p.b / p.d;
      const [opEn, opKm, sym] = up ? ['Multiply', 'គុណ', '×'] : ['Divide', 'ចែក', '÷'];
      const result = `${p.a}/${p.b} = ${p.top}/${p.d}`;
      if (!Number.isInteger(k)) {
        en = ['Equal fractions: multiply or divide the numerator and the denominator by the same number.', `${result}.`];
        km = [sentence('ប្រភាគស្មើគ្នា៖ គុណ ឬចែកភាគយក និងភាគបែងនឹងចំនួនដូចគ្នា'), sentence(result)];
        break;
      }
      en = [
        `The denominator changes from ${p.b} to ${p.d}: ${p.b} ${sym} ${k} = ${p.d}.`,
        `${opEn} the numerator by the same number: ${p.a} ${sym} ${k} = ${p.top}.`,
        `So ${result}.`,
      ];
      km = [
        sentence(`ភាគបែងប្តូរពី ${p.b} ទៅ ${p.d}៖ ${p.b} ${sym} ${k} = ${p.d}`),
        sentence(`${opKm}ភាគយកនឹងចំនួនដូចគ្នា៖ ${p.a} ${sym} ${k} = ${p.top}`),
        sentence(`ដូច្នេះ ${result}`),
      ];
      break;
    }
    case 'fraction_add_sub': {
      const add = p.op === '+';
      const result = `${p.a}/${p.den} ${p.op} ${p.c}/${p.den} = ${answer}`;
      en = [`The denominators are the same (${p.den}), so the denominator stays ${p.den}.`, `${add ? 'Add' : 'Subtract'} the numerators: ${p.a} ${p.op} ${p.c} = ${p.top}.`, `So ${result}.`];
      km = [sentence(`ភាគបែងដូចគ្នា (${p.den}) ដូច្នេះភាគបែងនៅតែ ${p.den}`), sentence(`${add ? 'បូក' : 'ដក'}ភាគយក៖ ${p.a} ${p.op} ${p.c} = ${p.top}`), sentence(`ដូច្នេះ ${result}`)];
      break;
    }
    case 'fraction_word': {
      const list = p.parts.map((t) => `${t}/${p.den}`).join(' + ');
      const W = `${p.den}/${p.den}`;
      if (p.left) {
        en = [`The whole is ${W}.`, `The parts given away: ${list} = ${p.used}/${p.den}.`, `What is left: ${W} − ${p.used}/${p.den} = ${answer}.`];
        km = [sentence(`ទាំងមូលគឺ ${W}`), sentence(`ចំណែកដែលឲ្យទៅ៖ ${list} = ${p.used}/${p.den}`), sentence(`ចំណែកនៅសល់៖ ${W} − ${p.used}/${p.den} = ${answer}`)];
      } else {
        en = [`Add the parts together; the denominator stays ${p.den}.`, `${list} = ${answer}.`];
        km = [sentence(`បូកចំណែកទាំងអស់បញ្ចូលគ្នា ភាគបែងនៅតែ ${p.den}`), sentence(`${list} = ${answer}`)];
      }
      break;
    }
    case 'subtraction': {
      en = p.result === 0
        ? [`Taking away all ${p.a} leaves nothing.`, `${p.a} − ${p.b} = 0.`]
        : [`Start at ${p.a} and take away ${p.b}.`, `${p.a} − ${p.b} = ${p.result}.`];
      km = p.result === 0
        ? [sentence(`ដក ${p.b} ចេញពី ${p.a} អស់ គឺនៅសល់ 0`), sentence(`${p.a} − ${p.b} = 0`)]
        : [sentence(`ចាប់ផ្តើមពី ${p.a} រួចដកចេញ ${p.b}`), sentence(`${p.a} − ${p.b} = ${p.result}`)];
      break;
    }
    default:
      return null;
  }
  return { steps_en: en, steps_km: km, explanation_en: en.join(' '), explanation_km: km.join(' ') };
}

/** 62 055 -> [60 000, 2 000, 55] (non-zero scale groups, as the number is read aloud). */
function groupParts(n) {
  const out = [];
  const tenK = Math.floor(n / 10000) * 10000;
  const k = Math.floor((n % 10000) / 1000) * 1000;
  const h = Math.floor((n % 1000) / 100) * 100;
  const rest = n % 100;
  for (const v of [tenK, k, h, rest]) if (v) out.push(v);
  return out;
}

/**
 * Explain why a specific wrong option might have been chosen. Returns null when we cannot tell.
 * { code, en, km } -- `code` is machine-readable so tutoring data can condition on it.
 */
export function diagnose(solved, optionText) {
  const { type, problem: p } = solved;
  const val = parseNumber(optionText);
  const same = (a, b) => normalizeOption(a) === normalizeOption(b);
  if (same(optionText, solved.answer)) return null;

  if (type === 'rounding') {
    if (val === p.n) {
      return { code: 'not_rounded', en: 'The number was not rounded at all.', km: 'ចំនួននេះមិនទាន់បានបង្គត់ទេ។' };
    }
    const wrongWay = p.direction === 'up' ? p.down : p.up;
    if (val === wrongWay) {
      return p.direction === 'up'
        ? { code: 'rounded_down_instead_of_up', en: `The digit to the right is ${p.rightDigit}, which is 5 or more, so we round up, not down.`, km: `លេខខាងស្តាំគឺ ${p.rightDigit} ធំជាង ឬស្មើ 5 ដូច្នេះត្រូវបង្គត់ឡើង មិនមែនចុះទេ។` }
        : { code: 'rounded_up_instead_of_down', en: `The digit to the right is ${p.rightDigit}, which is less than 5, so we round down, not up.`, km: `លេខខាងស្តាំគឺ ${p.rightDigit} តូចជាង 5 ដូច្នេះត្រូវបង្គត់ចុះ មិនមែនឡើងទេ។` };
    }
    for (const other of PLACES.slice(1)) {
      if (other.exp !== p.place.exp && val === roundTo(p.n, other.exp).result) {
        return {
          code: 'wrong_place',
          en: `That is ${fmt(p.n)} rounded to the nearest ${other.en_target}, but the question asks for the nearest ${p.place.en_target}.`,
          km: `នោះជាការបង្គត់ត្រឹម${other.km_place} ប៉ុន្តែសំណួរសុំឱ្យបង្គត់ត្រឹម${p.place.km_place}។`,
        };
      }
    }
    return null;
  }

  if (type === 'place_value' && val !== null) {
    for (const other of PLACES) {
      if (other.exp !== p.place.exp && val === p.digit * 10 ** other.exp) {
        return {
          code: 'wrong_place_value',
          en: `${fmt(val)} is what the digit ${p.digit} is worth in the ${other.en} place, but the question asks about the ${p.place.en} place.`,
          km: `${fmt(val)} ជាតម្លៃនៃលេខ ${p.digit} នៅ${other.km_place} ប៉ុន្តែសំណួរសួរអំពី${p.place.km_place}។`,
        };
      }
    }
    return null;
  }

  if (type === 'expanded_form') {
    const wrong = optionText.split('+').map((s) => parseNumber(s.trim()));
    if (wrong.length === 5 && wrong.every((x) => x !== null)) {
      const right = p.parts;
      const bad = wrong.map((x, i) => (x === right[i] ? null : i)).filter((i) => i !== null);
      if (bad.length) {
        const exp = 4 - bad[0];
        return {
          code: 'expanded_part_wrong',
          en: `Check the ${PLACES[exp].en} place: it should be worth ${fmt(right[bad[0]])}.`,
          km: `សូមពិនិត្យ${PLACES[exp].km_place}៖ តម្លៃត្រូវតែជា ${fmt(right[bad[0]])}។`,
        };
      }
    }
    return null;
  }

  if (type === 'compare') {
    return { code: 'compare_wrong_symbol', en: 'Compare the number of digits first, then the digits from the left.', km: 'ប្រៀបធៀបចំនួនខ្ទង់ជាមុន រួចប្រៀបធៀបលេខពីខាងឆ្វេង។' };
  }

  if ((type === 'addition' || type === 'addition_word') && val !== null) {
    const diff = Math.abs(val - p.result);
    if (val === p.a - p.b) return { code: 'subtracted_instead_of_added', en: 'That is the difference. To put the amounts together we add.', km: 'នោះជាផលដក។ ដើម្បីបញ្ចូលចំនួនចូលគ្នា យើងត្រូវបូក។' };
    const noCarry = p.columns.reduce((s, c) => s + ((c.da + c.db) % 10) * 10 ** c.exp, 0);
    if (p.carries && val === noCarry) return { code: 'forgot_carry', en: 'When a place adds up to 10 or more, carry 1 to the next place on the left.', km: 'ពេលខ្ទង់មួយបូកបាន 10 ឬលើស ត្រូវត្រាទុក 1 ទៅខ្ទង់ខាងឆ្វេង។' };
    for (let k = 1; k <= 3; k++) {
      if (val === p.a + p.b * 10 ** k || val === p.b + p.a * 10 ** k) {
        return { code: 'misaligned_columns', en: 'Line up the places first: ones under ones, tens under tens.', km: 'តម្រៀបខ្ទង់ឲ្យត្រង់គ្នាជាមុន៖ ឯកតាក្រោមឯកតា ដប់ក្រោមដប់។' };
      }
    }
    if (diff === 1 && p.result <= 20) return { code: 'counted_off_by_one', en: 'Count on carefully, one step at a time.', km: 'រាប់បន្ថែមដោយប្រុងប្រយ័ត្ន ម្តងមួយៗ។' };
    const exp = Math.log10(diff);
    if (Number.isInteger(exp) && PLACES[exp]) {
      return { code: 'place_slip', en: `Check the ${PLACES[exp].en} place again.`, km: `សូមពិនិត្យ${PLACES[exp].km_place}ម្តងទៀត។` };
    }
    return null;
  }

  if (type === 'fraction_compare') {
    return { code: 'fraction_compare_wrong_symbol', en: 'When the denominators are the same, the fraction with the bigger numerator is bigger.', km: 'បើភាគបែងដូចគ្នា ប្រភាគណាមានភាគយកធំជាង ប្រភាគនោះធំជាង។' };
  }

  if (type === 'fraction_order') {
    const reversed = [...p.sorted].reverse().map((t) => `${t}/${p.den}`).join(' ; ');
    if (same(optionText, reversed)) return { code: 'fraction_order_reversed', en: 'Those are in the opposite order. Check whether the question asks smallest to biggest or biggest to smallest.', km: 'លំដាប់នោះបញ្ច្រាស។ សូមពិនិត្យថាសំណួរសុំពីតូចទៅធំ ឬពីធំទៅតូច។' };
    return { code: 'fraction_order_wrong', en: 'Compare the numerators two at a time and check every neighbour.', km: 'ប្រៀបធៀបភាគយកម្តងពីរ ហើយពិនិត្យប្រភាគជាប់គ្នាទាំងអស់។' };
  }

  if (type === 'fraction_equivalent') {
    return { code: 'fraction_not_equivalent', en: 'Equal fractions: multiply or divide the numerator and the denominator by the same number.', km: 'ប្រភាគស្មើគ្នា៖ គុណ ឬចែកភាគយក និងភាគបែងនឹងចំនួនដូចគ្នា។' };
  }

  if (type === 'fraction_add_sub' || type === 'fraction_word') {
    const f = parseFraction(optionText);
    if (!f) return null;
    const denominatorsAdded = type === 'fraction_add_sub' ? p.den * 2 : p.den * p.parts.length;
    if (f.den === denominatorsAdded) return { code: 'added_denominators', en: 'Only the numerators are added or subtracted; the denominator stays the same.', km: 'យើងបូក ឬដកតែភាគយកប៉ុណ្ណោះ ភាគបែងនៅដដែល។' };
    if (f.den === 0) return { code: 'subtracted_denominators', en: 'The denominator never becomes 0: it stays the same when we subtract.', km: 'ភាគបែងមិនអាចជា 0 ទេ៖ ពេលដក ភាគបែងនៅដដែល។' };
    if (type === 'fraction_add_sub' && p.op === '−' && f.den === p.den && f.top === p.a + p.c) return { code: 'added_instead_of_subtracted', en: 'This question takes away, so subtract the numerators.', km: 'សំណួរនេះជាការដក ដូច្នេះត្រូវដកភាគយក។' };
    if (type === 'fraction_word' && p.left && f.den === p.den && f.top === p.used) return { code: 'gave_away_not_left', en: `${p.used}/${p.den} is the part given away; the question asks what is left.`, km: `${p.used}/${p.den} ជាចំណែកដែលឲ្យទៅ ប៉ុន្តែសំណួរសួររកចំណែកដែលនៅសល់។` };
    if (type === 'fraction_word' && p.left && f.den === p.den && f.top === p.den) return { code: 'whole_not_subtracted', en: 'That is the whole. Take away the parts that were given.', km: 'នោះជាទាំងមូល។ ត្រូវដកចំណែកដែលបានឲ្យទៅចេញ។' };
    return null;
  }

  if (type === 'sequence' && val !== null) {
    return { code: 'sequence_wrong_step', en: `Check the jump between neighbouring numbers: it is ${fmt(Math.abs(p.step))} each time.`, km: `សូមពិនិត្យចម្ងាយរវាងចំនួនជិតគ្នា៖ ម្តងៗ ${fmt(Math.abs(p.step))}។` };
  }

  return null;
}
