// "Talk with KELA": child speaks -> STT -> backend -> curriculum retrieval -> Gemma -> (client calls TTS).
// Every stage is timed so latency can be measured per stage (see scripts/eval-latency.mjs).
import { CLARIFY_KM } from './asr-fallback.js';
const NO_SPEECH = {
  km: 'ខ្ញុំស្តាប់មិនច្បាស់ទេ។ តើអ្នកអាចនិយាយម្តងទៀតបានទេ?',
  en: 'I could not hear you clearly. Could you say it again?',
};

/** Keep spoken replies short: at most n sentences. */
export function truncateSentences(text, n) {
  const parts = String(text).match(/[^។.!?]+[។.!?]*\s*/gu) || [text];
  return parts.slice(0, n).join('').trim();
}

// Analytics must never break a conversation: a record that fails validation is reported and dropped.
function logTurn(store, event) {
  if (!store) return;
  try { store.append(event); } catch (error) { console.warn(`voice_turn not stored: ${error.message}`); }
}

export function createTalk({ speech, tutor, store = null, maxSpokenSentences = 3, replyLanguage = 'km', clock = () => performance.now() }) {
  return async function talk({ buffer, mimeType, history = [], studentId = null }) {
    const timings = {};
    const t0 = clock();
    let stt;
    try {
      stt = await speech.transcribe({ buffer, mimeType });
    } catch (error) {
      if (!error.attempts) throw error;
      timings.stt_ms = Math.round(clock() - t0);
      return { transcript: '', reply: NO_SPEECH.km, timings, providers: { stt: null }, fallback_used: false, error: error.message, source: 'none' };
    }
    timings.stt_ms = Math.round(stt.ms);
    if (stt.needs_repeat) { // neither the local model nor the fallback heard it reliably: ask, do not guess
      logTurn(store, { type: 'voice_turn', ...(studentId ? { student_id: studentId } : {}), stt_provider: stt.provider || 'none', llm_source: 'clarify', needs_repeat: true, asr_decision: stt.decision, fallback_used: stt.fallback_used, timings });
      return { transcript: '', reply: CLARIFY_KM, timings, providers: { stt: null }, fallback_used: stt.fallback_used, needs_repeat: true, source: 'clarify' };
    }

    const lang = replyLanguage === 'en' ? 'en' : 'km';
    const t1 = clock();
    const turn = await tutor.respond({
      mode: 'chat', message: stt.text.slice(0, 500), lang,
      history: history.map((h) => ({ role: h.role === 'model' ? 'assistant' : h.role, content: h.text ?? h.content })),
    });
    timings.tutor_ms = Math.round(clock() - t1);
    timings.total_ms = Math.round(clock() - t0);

    const reply = truncateSentences(turn.reply, maxSpokenSentences);
    logTurn(store, {
      type: 'voice_turn', ...(studentId ? { student_id: studentId } : {}),
      stt_provider: stt.provider, llm_source: turn.source, guard: turn.guard ?? null, cards: turn.cards, lang,
      fallback_used: stt.fallback_used, timings,
      ...(store?.storeTranscripts ? { transcript: stt.text } : {}),
    });
    return { transcript: stt.text, reply, timings, providers: { stt: stt.provider }, fallback_used: stt.fallback_used, source: turn.source, cards: turn.cards };
  };
}

/**
 * Voice mode (hands-free chat), streamed: child speaks -> STT -> Gemma (lesson notes only if a lesson topic matched) ->
 * each sentence is yielded as soon as it is written and checked, so the browser starts speaking it while Gemma is
 * still writing the next. Events: {type:'transcript'}, {type:'sentence'} (1-3 of them), {type:'done', timings}.
 * Pass `transcript` (from streaming ASR) instead of audio to skip the STT stage.
 */
export function createTalkStream({ speech, tutor, store = null, maxSpokenSentences = 3, lessonNotes = true, replyLanguage = 'km', clock = () => performance.now() }) {
  return async function* talkStream({ buffer, mimeType, transcript = null, history = [], studentId = null }) {
    const t0 = clock();
    const timings = {};
    let stt;
    try {
      // Streaming ASR: the browser transcribed the turn while the child was talking (POST /api/talk/partial) and the
      // last partial covered all of the speech, so it sends that text instead of audio and STT costs nothing here.
      stt = typeof transcript === 'string' && transcript.trim()
        ? { text: transcript.trim(), provider: 'streaming', ms: 0, fallback_used: false }
        : await speech.transcribe({ buffer, mimeType });
    } catch (error) {
      if (!error.attempts) throw error;
      timings.stt_ms = Math.round(clock() - t0);
      yield { type: 'transcript', text: '' };
      yield { type: 'sentence', text: NO_SPEECH.km };
      yield { type: 'done', timings, source: 'none' };
      return;
    }
    timings.stt_ms = Math.round(stt.ms);
    if (stt.needs_repeat) {
      yield { type: 'transcript', text: '', needs_repeat: true };
      yield { type: 'sentence', text: CLARIFY_KM };
      logTurn(store, { type: 'voice_turn', ...(studentId ? { student_id: studentId } : {}), stream: true, stt_provider: stt.provider || 'none', llm_source: 'clarify', needs_repeat: true, asr_decision: stt.decision, fallback_used: stt.fallback_used, timings });
      yield { type: 'done', timings, source: 'clarify' };
      return;
    }
    yield { type: 'transcript', text: stt.text };

    const lang = replyLanguage === 'en' ? 'en' : 'km';
    const t1 = clock();
    let source = null, guard = null;
    for await (const s of tutor.chatStream({
      message: stt.text.slice(0, 500), lang, maxSentences: maxSpokenSentences, lessonNotes,
      history: history.map((h) => ({ role: h.role === 'model' ? 'assistant' : h.role, content: h.text ?? h.content })),
    })) {
      if (timings.first_sentence_ms === undefined) timings.first_sentence_ms = Math.round(clock() - t1);
      source = s.source; guard = s.guard ?? guard;
      yield { type: 'sentence', text: s.text };
    }
    timings.tutor_ms = Math.round(clock() - t1);
    timings.total_ms = Math.round(clock() - t0);
    logTurn(store, {
      type: 'voice_turn', ...(studentId ? { student_id: studentId } : {}), stream: true,
      stt_provider: stt.provider, llm_source: source, guard, lang, fallback_used: stt.fallback_used, timings,
      ...(store?.storeTranscripts ? { transcript: stt.text } : {}),
    });
    yield { type: 'done', timings, source };
  };
}
