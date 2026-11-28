// Speech-to-text and text-to-speech provider chains.
//
//   STT_PROVIDERS=local,gemini     try your own model first, fall back to Gemini
//   TTS_PROVIDERS=local,gemini
//
// "local" = any server speaking the OpenAI audio API (faster-whisper-server / speaches, whisper.cpp
// server, or speech/local_speech_server.py in this repo for MMS-style models):
//   STT_BASE_URL, STT_MODEL, STT_LANGUAGE (default km), STT_API_KEY
//   STT_TRANSCRIBE_URL (optional): send only /audio/transcriptions here (e.g. Qwen3-ASR on :8101)
//   TTS_BASE_URL, TTS_MODEL, TTS_VOICE, TTS_API_KEY
// "gemini" = the hosted Gemini API (needs GEMINI_API_KEY). Unconfigured providers are skipped.
import { khmerDigitsToWestern, parseKhmerNumberWords, parseEnglishNumberWords } from './khmer.js';
import { parseNumber, normalizeOption } from './numbers.js';
import { fallbackPolicy, needsFallback, chooseTranscript } from './asr-fallback.js';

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
  const policy = fallbackPolicy(env);
  const ttsOrder = list(env.TTS_PROVIDERS, 'gemini');

  const stt = {
    local: env.STT_BASE_URL && {
      async run({ buffer, mimeType, language }) {
        const form = new FormData();
        form.append('file', new Blob([buffer], { type: mimeType || 'audio/webm' }), `audio.${(mimeType || 'audio/webm').split('/')[1]?.split(';')[0] || 'webm'}`);
        form.append('model', env.STT_MODEL || 'whisper-1');
        form.append('language', language || env.STT_LANGUAGE || 'km');
        form.append('response_format', 'json');
        // STT_TRANSCRIBE_URL: free transcription on a different server (e.g. speech/qwen_asr_server.py) while
        // /audio/verify and /audio/match stay on STT_BASE_URL (they need the CTC model)
        const res = await fetch(`${(env.STT_TRANSCRIBE_URL || env.STT_BASE_URL).replace(/\/+$/, '')}/audio/transcriptions`, {
          method: 'POST', body: form, headers: env.STT_API_KEY ? { Authorization: `Bearer ${env.STT_API_KEY}` } : {}, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        });
        if (!res.ok) throw await responseError(res, 'local STT');
        const out = await res.json();
        // speech/local_speech_server.py adds confidence {tier, score, features}, decoder and model; other
        // OpenAI-style servers only send text, which keeps the old behaviour (no confidence -> no fallback decision).
        return { text: String(out.text || '').trim(), confidence: out.confidence || null, decoder: out.decoder || null, model: out.model || null };
      },
      /** Does an external transcript fit this audio? (local model's CTC alignment cost). null if not supported. */
      async verify({ buffer, mimeType, text }) {
        try {
          const form = new FormData();
          form.append('file', new Blob([buffer], { type: mimeType || 'audio/webm' }), 'audio');
          form.append('text', text);
          const res = await fetch(`${env.STT_BASE_URL.replace(/\/+$/, '')}/audio/verify`, {
            method: 'POST', body: form, headers: env.STT_API_KEY ? { Authorization: `Bearer ${env.STT_API_KEY}` } : {}, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
          });
          if (!res.ok) return null;
          return await res.json();
        } catch { return null; }
      },
    },
    gemini: env.GEMINI_API_KEY && geminiGenerate && {
      async run({ buffer, mimeType, language }) {
        const result = await geminiGenerate(env.GEMINI_ASR_MODEL || env.GEMINI_STT_MODEL || env.GEMINI_TUTOR_MODEL || 'gemini-2.5-flash-lite', {
          contents: [{ parts: [
            { text: `Transcribe this child's speech exactly as spoken (${language === 'en' ? 'English' : 'Khmer'} or mixed). Write numbers as digits. Return only the transcript, nothing else. If there is no speech, return an empty string.` },
            { inlineData: { mimeType: (mimeType || 'audio/webm').split(';')[0], data: buffer.toString('base64') } },
          ] }],
          generationConfig: { maxOutputTokens: 200, temperature: 0 },
        });
        return { text: (result.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim() };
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
    /**
     * Local first. When the local model says its own transcript is unreliable (calibrated tier low/unintelligible),
     * ask the next provider and check its answer against the audio (lib/asr-fallback.js). If nothing reliable is
     * left, needs_repeat is true and text is '' (callers ask the child to say it again).
     * @returns {{text:string, provider:string|null, ms:number, fallback_used:boolean, attempts:object[],
     *            confidence:object|null, needs_repeat:boolean, hypotheses:object[], decision:string|null}}
     */
    async transcribe({ buffer, mimeType, language }) {
      const input = { buffer, mimeType, language };
      const t0 = performance.now();
      if (sttOrder[0] === 'local' && stt.local) {
        let local = null; const attempts = [];
        try { local = await stt.local.run(input); } catch (error) { attempts.push({ provider: 'local', error: error.message, ms: Math.round(performance.now() - t0) }); }
        if (local && !needsFallback(local, policy)) {
          return { text: local.text, provider: 'local', ms: Math.round(performance.now() - t0), fallback_used: false, attempts, confidence: local.confidence, needs_repeat: false, hypotheses: [], decision: null };
        }
        if (local) {
          attempts.push({ provider: 'local', error: local.text ? `confidence ${local.confidence?.tier}` : 'empty result', ms: Math.round(performance.now() - t0) });
          // the local model answered but is unsure: ask the rest of the chain, then cross-check
          let fb = null, fbName = null;
          for (const name of sttOrder.slice(1)) {
            if (!stt[name]) { attempts.push({ provider: name, error: 'not configured' }); continue; }
            const t1 = performance.now();
            try {
              const out = await stt[name].run(input);
              attempts.push({ provider: name, ms: Math.round(performance.now() - t1), ...(out.text ? {} : { error: 'empty result' }) });
              if (out.text) { fb = out; fbName = name; break; }
            } catch (error) { attempts.push({ provider: name, error: error.message, ms: Math.round(performance.now() - t1) }); }
          }
          const verify = fb ? await stt.local.verify({ buffer, mimeType, text: fb.text }) : null;
          const d = chooseTranscript({ local, gemini: fb, verify, policy });
          const hypotheses = [{ provider: 'local', text: local.text, confidence: local.confidence?.tier ?? null },
            ...(fb ? [{ provider: fbName, text: fb.text, verify }] : [])];
          const chosen = d.choice === 'local' ? local : d.choice ? fb : null;
          return { text: chosen?.text ?? '', provider: d.choice === 'local' ? 'local' : d.choice ? fbName : null, ms: Math.round(performance.now() - t0),
            fallback_used: Boolean(fb), attempts, confidence: local.confidence, needs_repeat: d.needs_repeat, hypotheses, decision: d.reason };
        }
        // local failed outright (server down): plain chain over the remaining providers, as before
        const rest = sttOrder.slice(1);
        if (!rest.length) throw new SpeechError(`No speech-to-text provider succeeded (${attempts.map((a) => `${a.provider}: ${a.error}`).join('; ')})`, attempts);
        try {
          const r = await chain('speech-to-text', rest, stt, input, (o) => typeof o?.text === 'string' && o.text.trim().length > 0);
          return { text: r.out.text, provider: r.provider, ms: Math.round(performance.now() - t0), fallback_used: true, attempts: [...attempts, ...r.attempts], confidence: null, needs_repeat: false, hypotheses: [], decision: null };
        } catch (error) {
          throw new SpeechError(error.message, [...attempts, ...(error.attempts || [])]);
        }
      }
      const r = await chain('speech-to-text', sttOrder, stt, input, (o) => typeof o?.text === 'string' && o.text.trim().length > 0);
      return { text: r.out.text, provider: r.provider, ms: r.ms, fallback_used: r.fallback_used, attempts: r.attempts, confidence: r.out.confidence ?? null, needs_repeat: false, hypotheses: [], decision: null };
    },
    /**
     * Streaming ASR support: a quick transcript of the audio heard so far, while the child is still talking. Local
     * model only (it is called every ~0.7 s, so it must never reach a paid API); null when there is no local STT.
     * @returns {Promise<{text:string, ms:number}|null>}
     */
    async transcribePartial({ buffer, mimeType, language }) {
      if (!stt.local || !sttOrder.includes('local')) return null;
      const t0 = performance.now();
      const out = await stt.local.run({ buffer, mimeType, language });
      return { text: out.text, tier: out.confidence?.tier ?? null, ms: Math.round(performance.now() - t0) };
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
    canStreamStt: Boolean(stt.local && sttOrder.includes('local')) && env.STREAMING_ASR !== '0',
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
