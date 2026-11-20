// Deterministic difficulty rubric (1 = easy, 2 = medium, 3 = hard).
// These are *a-priori* levels based on the structure of each problem. They should be recalibrated
// from real student response data once KELA has it; per-question overrides live in lesson_meta.json.
export const DIFFICULTY_BASIS = 'rubric-v1';

export function difficultyOf(solved) {
  const { type, problem: p } = solved;
  const cap = (n) => Math.max(1, Math.min(3, n));
  switch (type) {
    case 'read_number':
      if (p.kind === 'times_ten' || p.kind === 'largest_five_digit') return 1;
      return String(p.n).includes('0') ? 3 : 2; // skipped place (e.g. 62 055) is the tricky case
    case 'sequence':
      return Math.abs(p.step) === 10000 ? 1 : 2;
    case 'place_value':
      return p.digit === 0 ? 3 : p.occurrences >= 2 ? 2 : 1;
    case 'expanded_form':
      return cap(1 + p.zeros);
    case 'compare':
      if (p.lenA !== p.lenB || p.diffExp === null) return 1;
      return p.diffExp >= 3 ? 1 : 2;
    case 'order': {
      const lens = new Set(p.nums.map((n) => String(n).length));
      return lens.size === 1 ? 3 : 2;
    }
    case 'rounding':
      return cap((p.place.exp >= 3 ? 2 : 1) + (p.carry ? 1 : 0));
    case 'addition':
      if (p.a >= 100 || p.b >= 100) return p.carries ? 3 : 2;
      return p.result > 10 ? 2 : 1;
    case 'addition_word':
      return 3;
    case 'fraction_compare':
      return p.a === p.c || p.den >= 10 ? 2 : 1;
    case 'fraction_order':
      return 2;
    case 'fraction_equivalent':
      return p.d < p.b ? 3 : 2; // simplifying (dividing) is harder than multiplying up
    case 'fraction_add_sub':
      return p.op === '+' ? 1 : 2;
    case 'fraction_word':
      return 3;
    case 'subtraction':
      return p.result === 0 ? 1 : p.a >= 11 ? 2 : 1;
    default:
      return 2;
  }
}
