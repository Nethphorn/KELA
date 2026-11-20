// Speech-to-text and text-to-speech provider chains.
//
//   STT_PROVIDERS=local,gemini     try your own model first, fall back to Gemini
//   TTS_PROVIDERS=local,gemini
//
// "local" = any server speaking the OpenAI audio API (faster-whisper-server / speaches, whisper.cpp
// server, or speech/local_speech_server.py in this repo for MMS-style models):
//   STT_BASE_URL, STT_MODEL, STT_LANGUAGE (default km), STT_API_KEY
//   TTS_BASE_URL, TTS_MODEL, TTS_VOICE, TTS_API_KEY
// "gemini" = the hosted Gemini API (needs GEMINI_API_KEY). Unconfigured providers are skipped.
import { khmerDigitsToWestern, parseKhmerNumberWords, parseEnglishNumberWords } from './khmer.js';
import { parseNumber, normalizeOption } from './numbers.js';

const PROVIDER_TIMEOUT_MS = 20_000;

export class SpeechError extends Error {
  constructor(message, attempts = []) { super(message); this.status = 502; this.attempts = attempts; }
}

const list = (v, d) => String(v || d).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

async function responseError(res, provider) {
  const body = (await res.text()).trim();
  let detail = body;
  if (body) {
    try {
      const parsed = JSON.parse(body);
      if (typeof parsed.error === 'string') detail = parsed.error;
    } catch {}
  }
  return new Error(`${provider} HTTP ${res.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`);
}

export function createSpeech({ env = process.env, geminiGenerate = null, pcmToWav = null } = {}) {
  const log = [];
  const sttOrder = list(env.STT_PROVIDERS, 'gemini');
  const ttsOrder = list(env.TTS_PROVIDERS, 'gemini');

  const stt = {
    local: env.STT_BASE_URL && {
      async run({ buffer, mimeType, language }) {
        const form = new FormData();
        form.append('file', new Blob([buffer], { type: mimeType || 'audio/webm' }), `audio.${(mimeType || 'audio/webm').split('/')[1]?.split(';')[0] || 'webm'}`);
        form.append('model', env.STT_MODEL || 'whisper-1');
        form.append('language', language || env.STT_LANGUAGE || 'km');
        form.append('response_format', 'json');
        const res = await fetch(`${env.STT_BASE_URL.replace(/\/+$/, '')}/audio/transcriptions`, {
          method: 'POST', body: form, headers: env.STT_API_KEY ? { Authorization: `Bearer ${env.STT_API_KEY}` } : {}, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        });
        if (!res.ok) throw await responseError(res, 'local STT');
        return String((await res.json()).text || '').trim();
      },
    },
    gemini: env.GEMINI_API_KEY && geminiGenerate && {
      async run({ buffer, mimeType, language }) {
        const result = await geminiGenerate(env.GEMINI_STT_MODEL || env.GEMINI_TUTOR_MODEL || 'gemini-2.5-flash-lite', {
          contents: [{ parts: [
            { text: `Transcribe this child's speech exactly as spoken (${language === 'en' ? 'English' : 'Khmer'} or mixed). Write numbers as digits. Return only the transcript, nothing else. If there is no speech, return an empty string.` },
            { inlineData: { mimeType: (mimeType || 'audio/webm').split(';')[0], data: buffer.toString('base64') } },
          ] }],
          generationConfig: { maxOutputTokens: 200, temperature: 0 },
        });
        return (result.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
      },
    },
  };

  const tts = {
    local: env.TTS_BASE_URL && {
      async run({ text }) {
        const res = await fetch(`${env.TTS_BASE_URL.replace(/\/+$/, '')}/audio/speech`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', ...(env.TTS_API_KEY ? { Authorization: `Bearer ${env.TTS_API_KEY}` } : {}) },
          body: JSON.stringify({ model: env.TTS_MODEL || 'tts-1', input: text, voice: env.TTS_VOICE || 'default', response_format: 'wav' }), signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        });
        if (!res.ok) throw new Error(`local TTS HTTP ${res.status}`);
        const buffer = Buffer.from(await res.arrayBuffer());
        if (!buffer.length) throw new Error('local TTS returned no audio');
        return { buffer, mimeType: res.headers.get('content-type') || 'audio/wav' };
      },
    },
    gemini: env.GEMINI_API_KEY && geminiGenerate && pcmToWav && {
      async run({ text }) {
        const result = await geminiGenerate(env.GEMINI_TTS_MODEL || 'gemini-3.1-flash-tts-preview', {
          contents: [{ parts: [{ text }] }],
          generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: env.GEMINI_TTS_VOICE || 'Kore' } } } },
        });
        const part = result.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
        if (!part) throw new Error('Gemini returned no audio');
        const mimeType = part.inlineData.mimeType || 'audio/L16;rate=24000';
        const raw = Buffer.from(part.inlineData.data, 'base64');
        return mimeType.toLowerCase().startsWith('audio/l16') ? { buffer: pcmToWav(raw, mimeType), mimeType: 'audio/wav' } : { buffer: raw, mimeType };
      },
    },
  };

  async function chain(kind, order, table, input, accept) {
    const attempts = [];
    for (const name of order) {
      const provider = table[name];
      if (!provider) { attempts.push({ provider: name, error: 'not configured' }); continue; }
      const t0 = performance.now();
      try {
        const out = await provider.run(input);
        const ms = Math.round(performance.now() - t0);
        if (!accept(out)) { attempts.push({ provider: name, error: 'empty result', ms }); continue; }
        return { out, provider: name, ms, fallback_used: attempts.length > 0, attempts };
      } catch (error) {
        attempts.push({ provider: name, error: error.message, ms: Math.round(performance.now() - t0) });
      }
    }
    throw new SpeechError(`No ${kind} provider succeeded (${attempts.map((a) => `${a.provider}: ${a.error}`).join('; ') || 'none configured'})`, attempts);
  }

  return {
    sttOrder, ttsOrder,
    configured: { stt: Object.entries(stt).filter(([, v]) => v).map(([k]) => k), tts: Object.entries(tts).filter(([, v]) => v).map(([k]) => k) },
    /** @returns {{text:string, provider:string, ms:number, fallback_used:boolean, attempts:object[]}} */
    async transcribe({ buffer, mimeType, language }) {
      const r = await chain('speech-to-text', sttOrder, stt, { buffer, mimeType, language }, (t) => typeof t === 'string' && t.trim().length > 0);
      return { text: r.out, provider: r.provider, ms: r.ms, fallback_used: r.fallback_used, attempts: r.attempts };
    },
    async synthesize({ text }) {
      const r = await chain('text-to-speech', ttsOrder, tts, { text }, (a) => a?.buffer?.length > 0);
      return { ...r.out, provider: r.provider, ms: r.ms, fallback_used: r.fallback_used, attempts: r.attempts };
    },
    /**
     * Constrained recognition on the local server: which option did the child say? It scores every way of saying each
     * option instead of string-matching a free transcript. Returns null when no local server is configured or it fails.
     * @returns {Promise<{text:string, optionIndex:number|null, posterior:number[], ms:number}|null>}
     */
    async matchOption({ buffer, mimeType, options }) {
      if (!env.STT_BASE_URL || !sttOrder.includes('local')) return null;
      const t0 = performance.now();
      try {
        const form = new FormData();
        form.append('file', new Blob([buffer], { type: mimeType || 'audio/webm' }), 'answer');
        form.append('options', JSON.stringify(options));
        const res = await fetch(`${env.STT_BASE_URL.replace(/\/+$/, '')}/audio/match`, {
          method: 'POST', body: form, headers: env.STT_API_KEY ? { Authorization: `Bearer ${env.STT_API_KEY}` } : {}, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        });
        if (!res.ok) throw await responseError(res, 'local match');
        const out = await res.json();
        return { text: String(out.text || '').trim(), optionIndex: Number.isInteger(out.option_index) ? out.option_index : null, posterior: out.posterior || [], ms: Math.round(performance.now() - t0) };
      } catch (error) {
        log.push({ kind: 'match', error: error.message });
        return null;
      }
    },
    hasChain: { stt: Boolean(env.STT_PROVIDERS), tts: Boolean(env.TTS_PROVIDERS) },
    log,
  };
}

// ---- matching a spoken answer to the displayed options -----------------------------------------------------

const SYMBOLS = [
  [/(greater|bigger|more than|ធំជាង)/i, '>'], [/(less|smaller|fewer than|តូចជាង)/i, '<'], [/(equal|same as|ស្មើ)/i, '='],
];
const LETTERS = { a: 0, b: 1, c: 2, d: 3, 'ក': 0, 'ខ': 1, 'គ': 2, 'ឃ': 3 };

/** Map a transcript to an option index, or null if it is missing or ambiguous. */
export function matchSpokenOption(transcript, options) {
  const raw = khmerDigitsToWestern(String(transcript || '')).trim();
  if (!raw) return null;
  const norm = options.map(normalizeOption);
  const unique = (idxs) => (idxs.length === 1 ? idxs[0] : null);

  const squashed = normalizeOption(raw.replace(/[.,!?។]+$/g, ''));
  const exact = unique(norm.map((o, i) => (o === squashed ? i : -1)).filter((i) => i >= 0));
  if (exact !== null) return exact;

  const letter = /^(?:option|answer|letter|ជម្រើស|ចម្លើយ)?\s*([abcdក-ឃ])\.?$/i.exec(raw);
  if (letter && LETTERS[letter[1].toLowerCase()] < options.length) return LETTERS[letter[1].toLowerCase()];

  const words = parseKhmerNumberWords(raw) ?? parseEnglishNumberWords(raw);
  if (words) {
    const byValue = unique(options.map((o, i) => (parseNumber(o) === words ? i : -1)).filter((i) => i >= 0));
    if (byValue !== null) return byValue;
  }
  const symbolOptions = options.map((o, i) => (['>', '<', '='].includes(o.trim()) ? i : -1)).filter((i) => i >= 0);
  if (symbolOptions.length) {
    for (const [re, sym] of SYMBOLS) if (re.test(raw)) { const i = options.findIndex((o) => o.trim() === sym); return i >= 0 ? i : null; }
  }
  // A number embedded in a sentence, e.g. "I think it is 38 000"
  const nums = raw.match(/\d[\d\s]*\d|\d/g)?.map((s) => s.replace(/\s+/g, ''));
  if (nums?.length === 1) return unique(norm.map((o, i) => (o === nums[0] ? i : -1)).filter((i) => i >= 0));
  return null;
}
