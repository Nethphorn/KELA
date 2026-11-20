// Runtime quality gate for model replies: the same checks the fine-tuning data and evaluation use
// (finetune/common.py score_reply), so "what we train for" and "what we let through" agree.
// A reply that fails goes to the next model in the chain (Gemini fallback), then to curated text.
import { khmerDigitsToWestern, khmerLetterRatio } from './khmer.js';

// Scripts a Khmer/English tutor never needs. Small models drift into neighbouring scripts (Lao, Thai) mid-reply.
const FOREIGN_SCRIPT = /[฀-໿က-႟ऀ-෿぀-ヿ一-鿿가-힯Ѐ-ӿ֐-ۿ]/u;
const DEGENERATE_REPEAT = /(.{2,15}?)\1{3,}/su;
// Small models also drift into Latin-script words mid-Khmer ("xanh", "ciel", "cậu"), leave a broken character, or
// prefix a label ("Khmer: ..."). Latin words the child or the prompt used (e.g. "hello", "kg") are allowed.
const BROKEN = /\uFFFD|^\s*(?:Khmer|English|KELA)\s*:/i;
const LATIN_WORD = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]{2,}/gu; // Latin incl. Vietnamese letters, not Khmer (U+1780-17FF)
const NUMBER = /\d{1,3}(?:[ , ]\d{3})+(?!\d)|\d+/g;

const numbersIn = (text) => new Set((khmerDigitsToWestern(text).match(NUMBER) || []).map((n) => n.replace(/[ , ]/g, '')));

/**
 * @param {string} reply
 * @param {{lang:'km'|'en', prompt:string, grounded?:boolean}} ctx   prompt = everything the model was shown (notes, question,
 *   solution); grounded = false for general questions, which have no lesson notes to check numbers against
 * @returns {string|null} the first failed check, or null if the reply is fine
 */
export function replyProblem(reply, { lang, prompt, grounded = true }) {
  if (FOREIGN_SCRIPT.test(reply) || BROKEN.test(reply)) return 'foreign_script';
  if (DEGENERATE_REPEAT.test(reply)) return 'repetition';
  const ratio = khmerLetterRatio(reply);
  if (lang === 'km' ? ratio < 0.6 : ratio > 0.15) return 'wrong_language';
  if (lang === 'km') {
    const allowed = new Set([...(prompt.match(LATIN_WORD) || []), 'KELA', 'kg'].map((w) => w.toLowerCase()));
    if ((reply.match(LATIN_WORD) || []).some((w) => !allowed.has(w.toLowerCase()))) return 'foreign_words';
  }
  if (!grounded) return null;
  const known = numbersIn(prompt);
  if ([...numbersIn(reply)].some((n) => n.length >= 2 && !known.has(n))) return 'ungrounded_number';
  return null;
}
