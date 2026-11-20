// Detects whether a piece of text states a given answer. Used to stop the tutor revealing the answer
// to the question on screen, and by the evaluation scripts.
//
// Answers shorter than 3 characters ("0", "5", ">") are not guarded: they occur in ordinary sentences
// ("5 or more") and would block almost every reply. For those the protection is that the model is
// never shown the key in hint/chat mode.
import { khmerDigitsToWestern } from './khmer.js';

export const GUARD_MIN_LENGTH = 3;

export function containsAnswerText(text, answerText) {
  const squash = (s) => khmerDigitsToWestern(String(s)).replace(/[\s ]+/g, '');
  const a = squash(answerText);
  if (a.length < GUARD_MIN_LENGTH) return false;
  const esc = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const before = /^\d/.test(a) ? '(?<!\\d)' : '';
  const after = /\d$/.test(a) ? '(?!\\d)' : '';
  return new RegExp(`${before}${esc}${after}`).test(squash(text));
}
