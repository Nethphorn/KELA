// Confidence-aware choice between the local Khmer CTC transcript and the Gemini fallback.
//
//   child speaks -> local CTC ASR (+ calibrated confidence tier from speech/asr_service.py)
//     high / medium / uncalibrated  -> use the local transcript (no Gemini call: no cost, no extra latency)
//     low / unintelligible          -> ask Gemini (if configured), then CHECK Gemini's transcript against the audio
//                                      with the local model (POST /v1/audio/verify: CTC forced-alignment cost)
//        Gemini text fits the audio           -> use Gemini's transcript
//        local and Gemini agree closely       -> use Gemini's transcript (two independent systems agree)
//        otherwise / Gemini unavailable       -> ask the child to repeat; both hypotheses are kept in the metadata
//
// Never "pick the longest", never trust Gemini blindly: a fluent LLM transcript of audio it could not hear is the
// failure this guards against.
//
// Env: STT_FALLBACK_TIERS (default "low,unintelligible"), STT_LOW_CONFIDENCE_ACTION ("repeat" | "accept", what to do
// with a low-tier local transcript when Gemini cannot help; default repeat), STT_AGREE_SIMILARITY (default 0.8).

export const CLARIFY_KM = 'សុំទោស កូនអាចនិយាយម្តងទៀតបានទេ? កេលាស្តាប់មិនទាន់ច្បាស់ទេ។';
export const CLARIFY_EN = "Sorry, could you say that again? KELA didn't quite catch it.";

const list = (v, d) => String(v ?? d).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

export function fallbackPolicy(env = {}) {
  return {
    tiers: list(env.STT_FALLBACK_TIERS, 'low,unintelligible'),
    lowAction: env.STT_LOW_CONFIDENCE_ACTION === 'accept' ? 'accept' : 'repeat',
    agree: Number(env.STT_AGREE_SIMILARITY ?? 0.8),
  };
}

/** Letters only (no spaces, punctuation or zero-width characters), NFC, Latin lower-cased. */
export function normalizeForCompare(text) {
  return String(text || '').normalize('NFC').toLowerCase()
    .replace(/[​-‍⁠﻿]/g, '')
    .replace(/[\s?？!！។៕៖,，.:;"'“”‘’«»()[\]{}…–—\-_/|]+/g, '');
}

/** 1 - character edit distance / longer length, on normalized text. 1 = identical. */
export function similarity(a, b) {
  const x = [...normalizeForCompare(a)], y = [...normalizeForCompare(b)];
  if (!x.length && !y.length) return 1;
  if (!x.length || !y.length) return 0;
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[y.length] / Math.max(x.length, y.length);
}

/** Does this local result need the fallback? Uncalibrated or missing confidence keeps the old behaviour (no). */
export function needsFallback(local, policy) {
  const tier = local?.confidence?.tier;
  if (!local?.text?.trim()) return true;
  return Boolean(tier) && policy.tiers.includes(tier);
}

/**
 * @param {{text:string, confidence?:{tier:string}}} local
 * @param {{text:string}|null} gemini  null = not configured, failed or empty
 * @param {{fits:boolean, extra_cost_per_frame:number|null}|null} verify  null = could not be checked
 * @returns {{choice:'local'|'gemini'|null, needs_repeat:boolean, reason:string, similarity:number|null}}
 */
export function chooseTranscript({ local, gemini, verify, policy }) {
  const tier = local?.confidence?.tier || 'uncalibrated';
  if (!gemini?.text?.trim()) {
    if (tier === 'low' && local?.text?.trim() && policy.lowAction === 'accept') {
      return { choice: 'local', needs_repeat: false, reason: 'low confidence, no fallback available, policy accepts', similarity: null };
    }
    return { choice: null, needs_repeat: true, reason: `local ${tier} and no usable fallback transcript`, similarity: null };
  }
  const sim = local?.text?.trim() ? similarity(local.text, gemini.text) : 0;
  if (verify?.fits) return { choice: 'gemini', needs_repeat: false, reason: `fallback transcript fits the audio (extra cost ${verify.extra_cost_per_frame}/frame)`, similarity: sim };
  if (sim >= policy.agree) return { choice: 'gemini', needs_repeat: false, reason: `local and fallback agree (similarity ${sim.toFixed(2)})`, similarity: sim };
  if (verify && !verify.fits) return { choice: null, needs_repeat: true, reason: `fallback transcript does not fit the audio (extra cost ${verify.extra_cost_per_frame}/frame)`, similarity: sim };
  return { choice: null, needs_repeat: true, reason: 'fallback transcript could not be checked and disagrees with local', similarity: sim };
}
