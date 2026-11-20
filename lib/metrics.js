// Text-error metrics for speech evaluation. Khmer is written without spaces between words, so
// character error rate (CER) is the primary metric; WER on Khmer depends on a word segmenter and is unreliable.
import { khmerDigitsToWestern } from './khmer.js';

export function normalizeForAsr(s) {
  return khmerDigitsToWestern(String(s ?? '')).normalize('NFC')
    .replace(/[​-‍﻿]/g, '')      // zero-width characters used inconsistently in Khmer
    .replace(/[.,!?។៕\-]/g, ' ').replace(/(?<=\d)\s+(?=\d)/g, '').replace(/\s+/g, '').toLowerCase();
}

export function editDistance(a, b) {
  const x = Array.from(a); const y = Array.from(b);
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}

export function cer(reference, hypothesis) {
  const r = normalizeForAsr(reference); const h = normalizeForAsr(hypothesis);
  if (!r.length) return h.length ? 1 : 0;
  return editDistance(r, h) / Array.from(r).length;
}

export function percentile(values, p) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}

/** Wilson 95% interval for a proportion. */
export function wilson(k, n, z = 1.96) {
  if (!n) return [null, null];
  const p = k / n; const d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d; const m = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [Math.max(0, c - m), Math.min(1, c + m)];
}
