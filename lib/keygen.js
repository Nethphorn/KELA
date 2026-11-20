// Derives an answer-key-shaped object for a question (real or generated) from the solver + templates.
import { solve } from './solver.js';
import { explain, diagnose } from './explain.js';
import { normalizeOption } from './numbers.js';

export function deriveKey(q, answerIndex = q.answer) {
  const solved = solve(q);
  if (!solved || solved.answer === null) throw new Error(`${q.id}: cannot solve "${q.prompt_en}"`);
  const answerText = q.options[answerIndex];
  if (normalizeOption(solved.answer) !== normalizeOption(answerText)) throw new Error(`${q.id}: key "${answerText}" != computed "${solved.answer}"`);
  const tpl = explain(solved);
  const misconceptions = {};
  q.options.forEach((opt, i) => {
    if (i === answerIndex) return;
    const d = diagnose(solved, opt);
    if (d) misconceptions[String(i)] = d;
  });
  return { id: q.id, answer: answerIndex, answer_text: answerText, ...tpl, misconceptions, solved };
}
