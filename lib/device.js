// Small-screen device API (ESP32-2432S028 "Cheap Yellow Display", see device/esp32-cyd/).
//
// The ESP32 cannot run the web app (no browser, 520 KB RAM) and cannot shape Khmer script itself, so it gets its own
// compact endpoints. Khmer is shown as bitmaps the server draws (POST /api/device/km, lib/khmer-render.js) and spoken
// through POST /api/device/say. Numbers and option text stay ASCII so the board draws them with its own Nunito font.
//
//   GET  /api/device/lessons                         [{id, km, title, questions}]          km = Khmer title
//   GET  /api/device/questions?lesson=1|all&section=s1&topics=a,b&difficulty=1&ids=x,y&n=8
//                                                    section/topic/difficulty/missed-ID filters are optional
//                                                    -> [{id, km, prompt, visual, options[], say}]
//                                                    km = Khmer question, prompt = English line ('' if none)
//   POST /api/device/km  {items:[{text, w, size, weight, align, lines}]}  -> "KM" + 4-bit alpha images (max 8)
//   POST /api/device/answer   {questionId, selected, studentId?}  -> {correct, text, say}
//   POST /api/device/hint     {questionId, level}                 -> {say, source}
//   POST /api/device/talk     body = audio/wav, or raw s16le mono PCM (application/octet-stream, X-Sample-Rate,
//                             default 16000; may be sent chunked while the child is still talking)
//                                                                 -> {heard, say, needs_repeat}
//   POST /api/device/say      {text}  -> application/octet-stream: unsigned 8-bit PCM, mono, 16 000 Hz
//
// Every route needs the header  X-Device-Key: <DEVICE_KEY>. Without DEVICE_KEY in the environment they answer 503.
import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import { renderKhmerCached, packImages } from './khmer-render.js';

export const DEVICE_RATE = 16000;
const MAX_SAY_SECONDS = 20; // the board buffers nothing long-term, but keep a runaway TTS from streaming forever

// Display text for a 320x240 screen with ASCII bitmap fonts. Khmer digits become 0-9; anything still not ASCII
// (Khmer words) makes the question unusable on the device, and it is skipped.
const KHMER_DIGITS = '០១២៣៤៥៦៧៨៩';
const SWAPS = [[/[“”]/g, '"'], [/[‘’]/g, "'"], [/…/g, '...'], [/×/g, 'x'], [/÷/g, '/'], [/▢/g, '[ ]'], [/½/g, '1/2'], [/ /g, ' ']];
export function asciiText(s) {
  let out = String(s ?? '');
  for (const [re, to] of SWAPS) out = out.replace(re, to);
  out = out.replace(/[០-៩]/g, (d) => String(KHMER_DIGITS.indexOf(d)));
  return /^[\x20-\x7e\n]*$/.test(out) ? out : null;
}

export function deviceQuestion(q) {
  const options = q.options.map(asciiText);
  if (options.some((o) => o === null) || !q.prompt_km) return null;
  const visual = q.visual ? asciiText(q.visual) : '';
  return {
    id: q.id,
    km: q.visual && visual === null ? `${q.visual}\n${q.prompt_km}` : q.prompt_km,  // a Khmer "visual" joins the Khmer text
    prompt: asciiText(q.prompt_en) ?? '',
    visual: visual ?? '',
    options,
    say: q.tts_text || q.prompt_km,
  };
}

/** Parse a RIFF/WAVE buffer (PCM 8/16/24/32-bit or float32, any channel count) into mono Float32 samples. */
export function decodeWav(buf) {
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let fmt = null; let data = null;
  for (let off = 12; off + 8 <= buf.length;) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ') {
      let format = buf.readUInt16LE(body);
      if (format === 0xfffe && size >= 26) format = buf.readUInt16LE(body + 24); // WAVE_FORMAT_EXTENSIBLE: real format in the GUID
      fmt = { format, channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    } else if (id === 'data') {
      // streamed WAVs often carry size 0 or 0xFFFFFFFF: take the rest of the buffer
      data = buf.subarray(body, size && body + size <= buf.length ? body + size : buf.length);
    }
    off = body + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('WAV has no fmt or data chunk');
  const { format, channels, rate, bits } = fmt;
  const bytes = bits / 8;
  const frames = Math.floor(data.length / (bytes * channels));
  const read = format === 3 && bits === 32 ? (o) => data.readFloatLE(o)
    : format === 1 && bits === 16 ? (o) => data.readInt16LE(o) / 32768
    : format === 1 && bits === 8 ? (o) => (data[o] - 128) / 128
    : format === 1 && bits === 24 ? (o) => data.readIntLE(o, 3) / 8388608
    : format === 1 && bits === 32 ? (o) => data.readInt32LE(o) / 2147483648
    : null;
  if (!read) throw new Error(`unsupported WAV format ${format}/${bits}-bit`);
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += read((i * channels + c) * bytes);
    out[i] = sum / channels;
  }
  return { samples: out, rate };
}

/** Raw signed 16-bit little-endian mono PCM -> a WAV file the speech servers accept. */
export function pcm16ToWav(pcm, rate = DEVICE_RATE) {
  const data = pcm.subarray(0, pcm.length - (pcm.length % 2));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** Mono float samples -> unsigned 8-bit PCM at `rate` (linear resampling, peak-normalised to ~90 %). */
export function toDevicePcm({ samples, rate }, { outRate = DEVICE_RATE, maxSeconds = MAX_SAY_SECONDS } = {}) {
  const n = Math.min(Math.floor(samples.length * outRate / rate), outRate * maxSeconds);
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  const gain = peak > 0.01 ? 0.9 / peak : 1;
  const out = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    const pos = i * rate / outRate;
    const j = Math.floor(pos);
    const a = samples[j] ?? 0; const b = samples[j + 1] ?? a;
    const v = Math.max(-1, Math.min(1, (a + (b - a) * (pos - j)) * gain));
    out[i] = Math.round(v * 127) + 128;
  }
  return out;
}

/**
 * Split text for sentence-by-sentence speech: Khmer ។ ៕ ? ! and Latin . end a sentence. Long sentences are cut at a
 * space (or a Khmer comma) near 90 characters, so the first piece is short and the board starts talking quickly.
 */
export function splitSentences(text, maxLen = 90) {
  const raw = String(text).split(/(?<=[។៕?!？！]|\.(?=\s))\s*/u).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (let s of raw) {
    while (s.length > maxLen) {
      const window = s.slice(0, maxLen);
      const cut = Math.max(window.lastIndexOf(' '), window.lastIndexOf(','), window.lastIndexOf('៖'));
      const at = cut > maxLen / 3 ? cut + 1 : maxLen;
      out.push(s.slice(0, at).trim());
      s = s.slice(at).trim();
    }
    if (s) out.push(s);
  }
  return out.length ? out : [String(text).trim()];
}

export function deviceKeyCheck(expected) {
  const want = expected ? Buffer.from(expected) : null;
  return (req, res, next) => {
    if (!want) return res.status(503).json({ error: 'Device API is off: set DEVICE_KEY in .env' });
    const got = Buffer.from(String(req.get('x-device-key') || ''));
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return res.status(401).json({ error: 'Bad device key' });
    next();
  };
}

const PRAISE_KM = 'ពូកែណាស់! អ្នកឆ្លើយត្រូវហើយ។';
const RETRY_KM = 'មិនទាន់ត្រូវទេ។ សាកម្តងទៀត ឬចុចជំនួយ។';

// "Talk with KELA" on the board is a conversation: the last few turns go back to the tutor, like the web voice mode's
// history. Kept in memory per board (student id), forgotten after TALK_IDLE_MS without talking. Audio is never kept.
const TALK_HISTORY_TURNS = 3;
const TALK_IDLE_MS = 5 * 60_000;
const MAX_CONVERSATIONS = 200;

export function createDeviceRouter({ curriculum, tutor, talk, speech, record, validStudent, deviceKey }) {
  const conversations = new Map();
  function talkHistory(studentId) {
    if (!studentId) return null;
    const now = Date.now();
    for (const [id, c] of conversations) if (now - c.at > TALK_IDLE_MS) conversations.delete(id);
    let c = conversations.get(studentId);
    if (!c) {
      if (conversations.size >= MAX_CONVERSATIONS) conversations.delete(conversations.keys().next().value);
      c = { turns: [], at: now };
      conversations.set(studentId, c);
    }
    c.at = now;
    return c;
  }
  const router = express.Router();
  router.use(deviceKeyCheck(deviceKey));

  // Khmer "key idea" for a section: the human-reviewed Khmer summary of the first concept card on the section's topics.
  const keyIdeaKm = (lessonId, topics) => curriculum.cards?.find(
    (c) => String(c.lesson_id) === String(lessonId) && c.kind === 'concept' && c.summary_km && topics.includes(c.topic),
  )?.summary_km ?? '';

  router.get('/lessons', (req, res) => {
    res.json([...curriculum.lessons.values()].map((l) => ({
      id: l.id, km: l.title_km, title: asciiText(l.title_en) ?? `Lesson ${l.id}`, questions: l.questions.filter((q) => deviceQuestion(q)).length,
      objectives: l.objectives.map(({ id, topics, title_km, title_en }) => ({ id, topics, title_km, title_en })),
      sections: l.sections.map(({ id, topics, title_km, title_en, note_page }) => ({
        id, topics, title_km, title_en, note_page,
        key_km: keyIdeaKm(l.id, topics),
        questions: l.questions.filter((q) => topics.includes(q.topic) && deviceQuestion(q)).length,
      })),
      notes: l.notes.map(({ page, title_km }) => ({ page, title_km })),
    })));
  });

  router.get('/questions', (req, res) => {
    const all = req.query.lesson === 'all';  // mixed practice across every lesson
    const lesson = all ? null : curriculum.lessons.get(String(req.query.lesson ?? ''));
    if (!all && !lesson) return res.status(404).json({ error: 'Lesson not found' });
    const n = Math.max(1, Math.min(Number.parseInt(req.query.n, 10) || lesson?.questions_per_session || 8, 12));
    const base = all ? [...curriculum.questions.values()] : lesson.questions;
    const sectionId = typeof req.query.section === 'string' ? req.query.section : '';
    const section = sectionId && lesson?.sections.find((s) => s.id === sectionId);
    if (sectionId && !section) return res.status(404).json({ error: 'Section not found' });

    const topics = typeof req.query.topics === 'string' && req.query.topics
      ? [...new Set(req.query.topics.split(',').filter(Boolean))]
      : [];
    const availableTopics = new Set(base.map((q) => q.topic).filter(Boolean));
    if (topics.some((topic) => !availableTopics.has(topic))) return res.status(400).json({ error: 'Unknown topic' });

    let difficulty = 0;
    if (req.query.difficulty !== undefined && req.query.difficulty !== 'all') {
      difficulty = Number(req.query.difficulty);
      if (!Number.isInteger(difficulty) || difficulty < 1 || difficulty > 3) {
        return res.status(400).json({ error: 'Difficulty must be 1, 2, or 3' });
      }
    }

    const ids = typeof req.query.ids === 'string' && req.query.ids
      ? [...new Set(req.query.ids.split(',').filter(Boolean))]
      : [];
    if (ids.length > 32 || ids.some((id) => !/^[\w-]{1,32}$/.test(id))) {
      return res.status(400).json({ error: 'ids must contain at most 32 question IDs' });
    }
    const excludeIds = typeof req.query.exclude === 'string' && req.query.exclude
      ? [...new Set(req.query.exclude.split(',').filter(Boolean))]
      : [];
    if (excludeIds.length > 32 || excludeIds.some((id) => !/^[\w-]{1,32}$/.test(id))) {
      return res.status(400).json({ error: 'exclude must contain at most 32 question IDs' });
    }
    const idSet = ids.length ? new Set(ids) : null;
    const excludeSet = new Set(excludeIds);
    const topicSet = new Set(topics);
    const pool = base.filter((q) => {
      const qDifficulty = Number.isInteger(q.difficulty) ? q.difficulty : (q.difficulty?.level ?? 1);
      return (!section || section.topics.includes(q.topic))
        && (!topicSet.size || topicSet.has(q.topic))
        && (!difficulty || qDifficulty === difficulty)
        && (!idSet || idSet.has(q.id))
        && !excludeSet.has(q.id);
    }).map(deviceQuestion).filter(Boolean);
    for (let i = pool.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    res.json(pool.slice(0, n));
  });

  router.post('/answer', express.json({ limit: '4kb' }), (req, res) => {
    const graded = curriculum.grade(req.body?.questionId, req.body?.selected);
    if (graded.status !== 200) return res.status(graded.status).json({ error: graded.status === 404 ? 'Question not found' : 'Invalid answer selection' });
    const { correct, key, question } = graded;
    const studentId = validStudent(req.body?.studentId);
    if (studentId) {
      record({ type: 'answer', student_id: studentId, question_id: question.id, topic: question.topic ?? 'unknown',
        difficulty: Number.isInteger(question.difficulty) ? question.difficulty : 1, correct, selected: graded.index, attempt: 1, hints_used: 0 });
    }
    res.json({
      correct,
      text: correct ? 'Correct! Well done!' : 'Not quite. Try again or tap Hint.',
      say: correct ? [PRAISE_KM, key.explanation_km].filter(Boolean).join(' ') : RETRY_KM,
    });
  });

  router.post('/hint', express.json({ limit: '4kb' }), async (req, res, next) => {
    try {
      if (!curriculum.questions.has(req.body?.questionId)) return res.status(404).json({ error: 'Question not found' });
      const level = [1, 2, 3].includes(req.body?.level) ? req.body.level : 1;
      const out = await tutor.respond({ mode: 'hint', message: '', questionId: req.body.questionId, hintLevel: level, history: [], lang: 'km' });
      res.json({ say: out.reply, source: out.source });
    } catch (error) { next(error); }
  });

  router.post('/talk', express.raw({ type: ['audio/wav', 'audio/x-wav', 'application/octet-stream'], limit: '1mb' }), async (req, res, next) => {
    try {
      if (!Buffer.isBuffer(req.body) || req.body.length < 1000) return res.status(400).json({ error: 'Send a WAV recording as the request body' });
      const isWav = req.body.toString('ascii', 0, 4) === 'RIFF';
      const rate = Number.parseInt(req.get('x-sample-rate'), 10) || DEVICE_RATE;
      if (!isWav && (rate < 8000 || rate > 48000)) return res.status(400).json({ error: 'X-Sample-Rate must be 8000-48000' });
      const wav = isWav ? req.body : pcm16ToWav(req.body, rate);
      // Debugging the microphone: DEVICE_SAVE_LAST_AUDIO=var/device-last.wav keeps only the latest recording (overwritten).
      if (process.env.DEVICE_SAVE_LAST_AUDIO) fs.promises.writeFile(process.env.DEVICE_SAVE_LAST_AUDIO, wav).catch(() => {});
      const studentId = validStudent(req.get('x-student-id'));
      const convo = talkHistory(studentId);
      const out = await talk({ buffer: wav, mimeType: 'audio/wav', history: convo ? convo.turns : [], studentId });
      const needsRepeat = Boolean(out.needs_repeat || !out.transcript);
      if (convo && !needsRepeat) {
        convo.turns.push({ role: 'user', text: out.transcript }, { role: 'model', text: out.reply });
        convo.turns.splice(0, Math.max(0, convo.turns.length - TALK_HISTORY_TURNS * 2));
      }
      res.json({ heard: out.transcript ?? '', say: out.reply, needs_repeat: needsRepeat });
    } catch (error) { next(error); }
  });

  router.post('/km', express.json({ limit: '16kb' }), (req, res) => {
    const items = req.body?.items;
    if (!Array.isArray(items) || !items.length || items.length > 8) return res.status(400).json({ error: 'items: 1-8 texts' });
    const clamp = (v, lo, hi, d) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d);
    const images = [];
    for (const it of items) {
      if (typeof it?.text !== 'string' || !it.text.trim() || it.text.length > 600) return res.status(400).json({ error: 'each text: 1-600 characters' });
      images.push(renderKhmerCached({
        text: it.text.trim(), width: clamp(it.w, 16, 320, 300), size: clamp(it.size, 10, 40, 16), weight: clamp(it.weight, 100, 700, 500),
        align: ['left', 'center', 'right'].includes(it.align) ? it.align : 'left', maxLines: clamp(it.lines, 1, 8, 4), fit: it.fit !== false,
      }));
    }
    res.set('Content-Type', 'application/octet-stream').send(packImages(images));
  });

  // Speaks sentence by sentence: the first sentence is sent as soon as it is synthesised (about 2 s instead of waiting
  // for the whole reply), and the next one is synthesised while the board plays the current one. No Content-Length, so
  // the board must request with HTTP/1.0 (it does): Node then streams the raw bytes and closes, with no chunk framing.
  router.post('/say', express.json({ limit: '8kb' }), async (req, res, next) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text || text.length > 1000) return res.status(400).json({ error: 'Text must be 1-1000 characters' });
      if (!speech.hasChain.tts) return res.status(503).json({ error: 'No text-to-speech configured (TTS_PROVIDERS)' });
      const parts = splitSentences(text);
      const synth = (t) => speech.synthesize({ text: t }).then((out) => ({ out, pcm: toDevicePcm(decodeWav(out.buffer)) }));
      let pending = synth(parts[0]);
      let sentSeconds = 0;
      for (let i = 0; i < parts.length; i++) {
        let done;
        try { done = await pending; } catch (error) {
          if (i === 0) throw error;   // nothing sent yet: a normal error response
          break;                      // keep what was already spoken
        }
        if (i + 1 < parts.length) pending = synth(parts[i + 1]);
        if (i === 0) res.set({ 'Content-Type': 'application/octet-stream', 'X-Sample-Rate': String(DEVICE_RATE), 'X-TTS-Provider': done.out.provider });
        const room = MAX_SAY_SECONDS * DEVICE_RATE - Math.round(sentSeconds * DEVICE_RATE);
        if (room <= 0) break;
        const chunk = done.pcm.length > room ? done.pcm.subarray(0, room) : done.pcm;
        res.write(chunk);
        sentSeconds += chunk.length / DEVICE_RATE;
        if (res.destroyed) break;
      }
      pending?.catch(() => {});
      res.end();
    } catch (error) { next(error); }
  });

  return router;
}
