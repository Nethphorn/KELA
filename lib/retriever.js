// Phase 2: simple, explainable topic-based retrieval over the curriculum knowledge cards.
//
// Signals, strongest first:
//   1. the topic of the question the child is looking at (from the public question record)
//   2. misconception code of the wrong option they picked (explain_wrong mode)
//   3. structural signals of the current problem (e.g. rounding that carries, a 0 digit)
//   4. keywords in the child's own words (Khmer substring match, English whole-word match)
//
// No embeddings and no vector database: the corpus is a few dozen cards and every score can be explained.
// See finetune/../README "When to add a vector database" for the trigger conditions.
import { khmerDigitsToWestern } from './khmer.js';
import { solve } from './solver.js';

const W = { topic: 10, code: 9, signal: 8, kmKeyword: 3, enPhrase: 3, enWord: 2, lesson: 1 };
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function questionSignals(question) {
  const signals = new Set();
  const solved = question ? solve(question) : null;
  if (!solved) return signals;
  const p = solved.problem;
  if (solved.type === 'rounding' && p.carry) signals.add('carry');
  if (solved.type === 'place_value' && p.digit === 0) signals.add('zero_digit');
  if (solved.type === 'expanded_form' && p.zeros > 0) signals.add('zero_in_expanded');
  return signals;
}

export function createRetriever(cards) {
  const compiled = cards.map((card) => ({
    card,
    en: card.keywords_en
      .filter((k) => !/^[\d\s]+$/.test(k))
      .map((k) => ({ k, re: new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(k.toLowerCase())}(?![\\p{L}\\p{N}])`, 'u'), phrase: /\s/.test(k) })),
    km: card.keywords_km.filter((k) => !/^[\d\s]+$/.test(k)).map((k) => khmerDigitsToWestern(k)),
  }));

  /**
   * @param {object} p
   * @param {string} [p.message]            what the child said or typed
   * @param {object} [p.question]           PUBLIC question record (never the answer key)
   * @param {number|string} [p.lessonId]
   * @param {string} [p.misconceptionCode]  from the answer key, explain_wrong mode only
   * @param {boolean} [p.withholdLeaks]     drop cards that contain this question's answer (hint/chat modes)
   * @param {number} [p.k]
   */
  function retrieve({ message = '', question = null, lessonId = null, misconceptionCode = null, withholdLeaks = true, k = 2 } = {}) {
    const text = khmerDigitsToWestern(String(message)).toLowerCase();
    const signals = questionSignals(question);
    const lesson = lessonId ?? question?.lesson_id ?? null;
    const scored = [];

    for (const { card, en, km } of compiled) {
      if (withholdLeaks && question && card.leaks_for.includes(question.id)) continue;
      let score = 0;
      const why = [];
      if (question?.topic === card.topic) {
        if (card.kind === 'concept') { score += W.topic; why.push(`topic:${card.topic}`); }
        else if (card.signals?.some((s) => signals.has(s))) { score += W.topic; why.push(`topic:${card.topic}`); }
      }
      if (misconceptionCode && card.misconception_codes?.includes(misconceptionCode)) { score += W.code; why.push(`misconception:${misconceptionCode}`); }
      for (const s of card.signals || []) if (signals.has(s)) { score += W.signal; why.push(`signal:${s}`); }
      for (const { k: kw, re, phrase } of en) if (re.test(text)) { score += phrase ? W.enPhrase : W.enWord; why.push(`kw:${kw}`); }
      for (const kw of km) if (text.includes(kw)) { score += W.kmKeyword; why.push(`kw:${kw}`); }
      if (score > 0 && lesson !== null && String(card.lesson_id) === String(lesson)) score += W.lesson;
      if (score > 0) scored.push({ card, score, why });
    }

    scored.sort((a, b) => b.score - a.score || (a.card.kind === 'concept' ? -1 : 1) - (b.card.kind === 'concept' ? -1 : 1) || a.card.id.localeCompare(b.card.id));
    return { method: 'topic+keyword', signals: [...signals], results: scored.slice(0, k) };
  }

  return { retrieve };
}
