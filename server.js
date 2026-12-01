import express from 'express';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCurriculum } from './lib/curriculum.js';
import { createLlm, createFallbackLlm } from './lib/llm.js';
import { createTutor } from './lib/tutor.js';
import { createStore, STUDENT_ID, EventError } from './lib/store.js';
import { createSpeech, matchSpokenOption } from './lib/speech.js';
import { createTalk, createTalkStream } from './lib/talk.js';
import { createRecommender, loadModel } from './lib/recommender.js';
import { createDeviceRouter } from './lib/device.js';

// GEMINI_DISABLED=1 guarantees nothing is ever sent to Gemini, even if a key is present in the environment.
if (process.env.GEMINI_DISABLED === '1') delete process.env.GEMINI_API_KEY;

const app = express();
const port = Number(process.env.PORT || 8000);
const root = path.dirname(fileURLToPath(import.meta.url));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

app.use(express.json({ limit: '1mb' }));

// Public questions and answer keys are loaded into separate maps (see lib/curriculum.js).
// Only the answer/explanation routes below touch the keys; they never leave the server.
const curriculum = loadCurriculum();
const llm = createLlm(process.env);
const fallbackLlm = createFallbackLlm(process.env);
const tutor = createTutor({ curriculum, llm, fallbackLlm, chatMath: process.env.CHAT_MATH === 'model' ? 'model' : 'verified' });
// Mistake explanations: from the tutor (your Gemma, or curated text) unless Gemini is explicitly chosen.
const explanationSource = (process.env.EXPLANATION_SOURCE
  || (process.env.GEMINI_API_KEY && !llm ? 'gemini' : 'tutor')).toLowerCase();
const store = createStore({
  file: process.env.EVENTS_FILE === 'off' ? null : path.resolve(root, process.env.EVENTS_FILE || 'var/events.jsonl'),
  storeTranscripts: process.env.STORE_TRANSCRIPTS === '1',
});
const recommender = createRecommender({ model: loadModel(path.resolve(root, process.env.RECOMMENDER_MODEL || 'models/recommender.json')) });
const validStudent = (id) => (typeof id === 'string' && STUDENT_ID.test(id) ? id : null);
function record(event) {
  try { return store.append(event); } catch (error) {
    if (!(error instanceof EventError)) console.error('event store failed:', error.message);
    return null;
  }
}

async function generateContent(model, body) {
  if (!process.env.GEMINI_API_KEY) {
    const error = new Error('Set GEMINI_API_KEY in .env to enable Gemini features');
    error.status = 503;
    throw error;
  }

  let response;
  try {
    response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      },
    );
  } catch (cause) {
    const timedOut = cause?.name === 'TimeoutError';
    const code = cause?.cause?.code;
    const error = new Error(timedOut
      ? `Gemini request timed out for ${model}. Please try again.`
      : `Could not connect to Gemini API${code ? ` (${code})` : ''}. Check the server's internet connection, DNS, or proxy and try again.`);
    error.status = timedOut ? 504 : 503;
    console.error('Gemini API network request failed', {
      model,
      code: code || 'unknown',
      name: cause?.name || 'unknown',
    });
    throw error;
  }
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(
      `Gemini request with model ${model} failed: ${result.error?.message || 'Gemini request failed'}`,
    );
    error.status = response.status;
    throw error;
  }
  return result;
}

app.get('/api/courses/:id', (req, res) => {
  const course = curriculum.publicCourse(req.params.id);
  if (!course) return res.status(404).json({ error: 'Course not found' });
  res.json(course);
});

app.get('/api/lessons/:id', (req, res) => {
  const question = curriculum.questions.get(req.params.id);
  if (!question) return res.status(404).json({ error: 'Lesson question not found' });
  res.json(question);
});

app.post('/api/lessons/:id/answer', (req, res) => {
  const graded = curriculum.grade(req.params.id, req.body?.selectedAnswer);
  if (graded.status === 404) return res.status(404).json({ error: 'Question not found' });
  if (graded.status === 400) return res.status(400).json({ error: 'Invalid answer selection' });

  const { correct, key } = graded;
  const studentId = validStudent(req.body?.studentId);
  if (studentId) {
    const q = curriculum.questions.get(req.params.id);
    const { attempt, hints } = store.nextAttempt(studentId, req.params.id);
    record({
      type: 'answer', student_id: studentId, question_id: req.params.id, topic: q.topic ?? q.concept ?? q.lesson_id ?? 'unknown',
      difficulty: Number.isInteger(q.difficulty) ? q.difficulty : (q.difficulty?.level ?? 1),
      correct, selected: graded.index ?? req.body.selectedAnswer, attempt, hints_used: hints,
    });
  }
  res.json({
    correct,
    feedback: correct ? 'Correct! Well done!' : 'Not quite. Let’s understand it together.',
    explanation: correct ? key.explanation_en || null : null,
    explanation_km: correct ? key.explanation_km || null : null,
  });
});

app.post('/api/lessons/:id/explanation', async (req, res, next) => {
  try {
    const graded = curriculum.grade(req.params.id, req.body?.selectedAnswer);
    if (graded.status === 404) return res.status(404).json({ error: 'Question not found' });
    if (graded.status === 400) return res.status(400).json({ error: 'Invalid answer selection' });
    if (graded.correct) {
      return res.status(400).json({ error: 'Explanations are only generated for incorrect answers' });
    }
    const { question, key, index: optionIndex } = graded;

    if (explanationSource !== 'gemini') {
      const out = await tutor.respond({ mode: 'explain_wrong', questionId: req.params.id, selectedAnswer: req.body.selectedAnswer, lang: req.body?.lang === 'en' ? 'en' : 'km' });
      return res.json({ explanation: out.reply, source: out.source });
    }

    const result = await generateContent(process.env.GEMINI_EXPLANATION_MODEL || 'gemini-2.5-flash', {
      contents: [{
        parts: [{
          text: [
            'Explain the learner’s mistake to an elementary-school student in simple Khmer.',
            'Keep it short, kind, and focused on the learning idea. Do not just reveal the answer.',
            `Question: ${question.prompt_en || question.prompt_km}`,
            `Topic: ${question.topic || 'general mathematics'}`,
            `Question visual or number: ${question.visual || 'not provided'}`,
            `Learner's selected answer: ${question.options[optionIndex]}`,
            `Verified answer: ${key.answer_text}`,
            `Verified explanation: ${key.explanation_en || 'not provided'}`,
          ].join('\n'),
        }],
      }],
    });
    const explanation = result.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join('')
      .trim();
    if (!explanation) {
      const error = new Error('Gemini returned no answer explanation');
      error.status = 502;
      throw error;
    }
    res.json({ explanation });
  } catch (error) {
    next(error);
  }
});

function pcmToWav(pcm, mimeType) {
  const sampleRate = Number(mimeType.match(/rate=(\d+)/i)?.[1] || 24000);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const speech = createSpeech({ env: process.env, geminiGenerate: generateContent, pcmToWav });
const talkReplyLanguage = process.env.TALK_REPLY_LANGUAGE === 'en' ? 'en' : 'km';
const talkPipeline = createTalk({ speech, tutor, store, replyLanguage: talkReplyLanguage });
const talkStream = createTalkStream({ speech, tutor, store, lessonNotes: process.env.VOICE_LESSON_NOTES !== '0', replyLanguage: talkReplyLanguage });

// ESP32 touchscreen client (device/esp32-cyd): compact JSON + raw 8-bit audio, guarded by X-Device-Key = DEVICE_KEY.
app.use('/api/device', createDeviceRouter({ curriculum, tutor, talk: talkPipeline, speech, record, validStudent, deviceKey: process.env.DEVICE_KEY }));

// Voice mode: one spoken turn, answered as a stream of newline-delimited JSON events (transcript, then each sentence
// as soon as Gemma has written and the checks have passed it, then done). Lesson notes only when a topic matched.
// Streaming ASR: the browser posts the audio heard so far (every ~0.7 s while the child talks, and once more the
// moment they pause) and shows the words as a live caption. Local STT only; {enabled:false} tells the browser to
// stop asking and fall back to transcribing the whole turn at the end.
app.post('/api/talk/partial', upload.single('audio'), async (req, res) => {
  if (!speech.canStreamStt) return res.json({ enabled: false, text: '' });
  if (!req.file || !req.file.mimetype.startsWith('audio/')) return res.status(400).json({ error: 'Send audio' });
  try {
    const out = await speech.transcribePartial({ buffer: req.file.buffer, mimeType: req.file.mimetype });
    res.json({ enabled: true, text: out?.text ?? '', tier: out?.tier ?? null, ms: out?.ms ?? null });
  } catch (error) {
    res.json({ enabled: true, text: '', error: error.message }); // a failed partial is not fatal: the turn sends audio
  }
});

app.post('/api/talk/stream', upload.single('audio'), async (req, res, next) => {
  // Either the turn's audio, or the transcript streaming ASR already produced for it (then STT is skipped).
  const transcript = typeof req.body?.transcript === 'string' ? req.body.transcript.trim() : '';
  if (transcript.length > 500) return res.status(400).json({ error: 'Transcript is too long' });
  if (!transcript && (!req.file || !req.file.mimetype.startsWith('audio/'))) return res.status(400).json({ error: 'Record a voice message first' });
  let hist;
  try { hist = JSON.parse(req.body.history || '[]'); } catch { return res.status(400).json({ error: 'Conversation history is invalid' }); }
  if (!Array.isArray(hist) || hist.length > 8 || hist.some((m) => !m || !['user', 'model'].includes(m.role) || typeof m.text !== 'string' || !m.text.trim() || m.text.length > 1000)) {
    return res.status(400).json({ error: 'Conversation history is invalid' });
  }
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
  let closed = false;
  res.on('close', () => { closed = true; });
  try {
    for await (const event of talkStream({ buffer: req.file?.buffer, mimeType: req.file?.mimetype, transcript: transcript || null, history: hist, studentId: validStudent(req.body.studentId) })) {
      if (closed) break; // the child interrupted or ended the call: stop generating
      res.write(JSON.stringify(event) + '\n');
    }
  } catch (error) {
    if (!closed) res.write(JSON.stringify({ type: 'error', error: error.message }) + '\n');
  }
  res.end();
});

app.post('/api/tts', async (req, res, next) => {
  try {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 2000) return res.status(400).json({ error: 'Text must be 1–2000 characters' });

    if (speech.hasChain.tts) {
      const out = await speech.synthesize({ text });
      res.set('X-TTS-Provider', out.provider).set('X-TTS-Fallback', String(out.fallback_used));
      return res.type(out.mimeType).send(out.buffer);
    }

    const result = await generateContent(process.env.GEMINI_TTS_MODEL || 'gemini-3.1-flash-tts-preview', {
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: process.env.GEMINI_TTS_VOICE || 'Kore' },
          },
        },
      },
    });
    const audioPart = result.candidates?.[0]?.content?.parts?.find((part) => part.inlineData?.data);
    if (!audioPart) return res.status(502).json({ error: 'Gemini returned no audio' });
    const mimeType = audioPart.inlineData.mimeType || 'audio/L16;rate=24000';
    const audio = Buffer.from(audioPart.inlineData.data, 'base64');
    if (mimeType.toLowerCase().startsWith('audio/l16')) {
      res.type('wav').send(pcmToWav(audio, mimeType));
    } else {
      res.type(mimeType).send(audio);
    }
  } catch (error) {
    next(error);
  }
});

app.post('/api/talk', upload.single('audio'), async (req, res, next) => {
  try {
    if (!req.file || !req.file.mimetype.startsWith('audio/')) {
      return res.status(400).json({ error: 'Record a voice message first' });
    }

    if (process.env.TALK_PIPELINE === 'modular') {
      let hist;
      try { hist = JSON.parse(req.body.history || '[]'); } catch { return res.status(400).json({ error: 'Conversation history is invalid' }); }
      if (!Array.isArray(hist) || hist.length > 8 || hist.some((m) => !m || !['user', 'model'].includes(m.role) || typeof m.text !== 'string' || !m.text.trim() || m.text.length > 1000)) {
        return res.status(400).json({ error: 'Conversation history is invalid' });
      }
      const out = await talkPipeline({ buffer: req.file.buffer, mimeType: req.file.mimetype, history: hist, studentId: validStudent(req.body.studentId) });
      return res.json(out);
    }

    let history;
    try {
      history = JSON.parse(req.body.history || '[]');
    } catch {
      return res.status(400).json({ error: 'Conversation history is invalid' });
    }
    if (!Array.isArray(history) || history.length > 8 || history.some((message) => (
      !message
      || !['user', 'model'].includes(message.role)
      || typeof message.text !== 'string'
      || !message.text.trim()
      || message.text.length > 1000
    ))) {
      return res.status(400).json({ error: 'Conversation history is invalid' });
    }

    const courseTitle = typeof req.body.courseTitle === 'string' ? req.body.courseTitle.trim() : '';
    if (courseTitle.length > 120) {
      return res.status(400).json({ error: 'Course title is too long' });
    }
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: 'Set GEMINI_API_KEY in .env to enable Gemini voice features' });
    }

    const contents = history.map(({ role, text }) => ({
      role,
      parts: [{ text }],
    }));
    contents.push({
      role: 'user',
      parts: [
        {
          text: [
            'Transcribe the learner’s audio and reply as a friendly math tutor in simple Khmer, in one short sentence.',
            'Be encouraging, explain one small step, and never ask for personal information.',
            'If unclear, ask them to repeat. For unrelated topics, gently redirect to math.',
            'Return JSON with transcript and reply.',
          ].join(' '),
        },
        {
          inlineData: {
            mimeType: req.file.mimetype.split(';')[0],
            data: req.file.buffer.toString('base64'),
          },
        },
      ],
    });
    const tutorModel = process.env.GEMINI_TUTOR_MODEL || 'gemini-2.5-flash-lite';
    const thinkingConfig = tutorModel.startsWith('gemini-3.')
      ? { thinkingLevel: 'minimal' }
      : { thinkingBudget: 0 };
    const result = await generateContent(tutorModel, {
      systemInstruction: {
        parts: [{
          text: [
            'You are KELA, a warm, friendly math tutor for a young child.',
            courseTitle ? `Current course context: ${courseTitle}.` : '',
          ].filter(Boolean).join(' '),
        }],
      },
      contents,
      generationConfig: {
        maxOutputTokens: 80,
        thinkingConfig,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            transcript: { type: 'STRING' },
            reply: { type: 'STRING' },
          },
          required: ['transcript', 'reply'],
        },
      },
    });
    const responseText = result.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join('')
      .trim();
    if (!responseText) {
      const error = new Error('Gemini returned no tutor response');
      error.status = 502;
      throw error;
    }
    const { transcript, reply } = JSON.parse(responseText);
    if (
      typeof transcript !== 'string'
      || !transcript.trim()
      || transcript.length > 1000
      || typeof reply !== 'string'
      || !reply.trim()
      || reply.length > 1000
    ) {
      const error = new Error('Gemini returned an invalid tutor response');
      error.status = 502;
      throw error;
    }

    res.json({ transcript: transcript.trim(), reply: reply.trim() });
  } catch (error) {
    next(error);
  }
});

// Plain speech-to-text with the confidence-aware local -> Gemini fallback (lib/asr-fallback.js). confidence is null
// unless the local server has a calibration file; needs_repeat=true means "ask the child to say it again".
app.post('/api/asr/transcribe', upload.single('audio'), async (req, res, next) => {
  if (!req.file || !req.file.mimetype.startsWith('audio/')) return res.status(400).json({ success: false, error: 'Send audio' });
  const t0 = performance.now();
  try {
    const r = await speech.transcribe({ buffer: req.file.buffer, mimeType: req.file.mimetype });
    const calibrated = r.confidence && r.confidence.tier !== 'uncalibrated';
    res.json({
      success: true, language: 'km', transcription: r.text,
      model: r.provider === 'local' ? 'kela-khmer-asr' : r.provider, fallback_used: r.fallback_used,
      confidence: calibrated ? { tier: r.confidence.tier, score: r.confidence.score, calibrated_on: r.confidence.calibration?.calibrated_on ?? null } : null,
      needs_repeat: r.needs_repeat, decision: r.decision, hypotheses: r.hypotheses,
      processing_time_ms: Math.round(performance.now() - t0),
    });
  } catch (error) {
    if (error.attempts) return res.status(502).json({ success: false, error: error.message, attempts: error.attempts });
    next(error);
  }
});

app.post('/api/transcribe', upload.single('audio'), async (req, res, next) => {
  try {
    if (!req.file || !req.file.mimetype.startsWith('audio/')) {
      return res.status(400).json({ error: 'Record an audio answer first' });
    }
    let options;
    try {
      options = JSON.parse(req.body.options);
    } catch {
      return res.status(400).json({ error: 'Answer options are missing or invalid' });
    }
    if (!Array.isArray(options) || options.length < 2 || options.length > 8 || options.some((option) => typeof option !== 'string')) {
      return res.status(400).json({ error: 'Answer options are invalid' });
    }

    if (speech.hasChain.stt) {
      const matched = await speech.matchOption({ buffer: req.file.buffer, mimeType: req.file.mimetype, options });
      if (matched) {
        const optionIndex = matched.optionIndex ?? matchSpokenOption(matched.text, options);
        return res.json({ transcript: optionIndex === null ? matched.text : options[optionIndex], heard: matched.text, optionIndex, provider: 'local', fallback_used: false });
      }
      const stt = await speech.transcribe({ buffer: req.file.buffer, mimeType: req.file.mimetype });
      return res.json({ transcript: stt.text, optionIndex: matchSpokenOption(stt.text, options), provider: stt.provider, fallback_used: stt.fallback_used });
    }

    const prompt = [
      'Listen to the audio and transcribe the learner’s answer, preserving the language they spoke.',
      'Match what they said to one of the answer options below. Do not solve the question or choose an answer they did not say.',
      'Return only JSON with keys "transcript" (string) and "optionIndex" (zero-based integer, or null if unclear).',
      `Options: ${JSON.stringify(options)}`,
    ].join('\n');
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: 'Set GEMINI_API_KEY in .env to enable Gemini voice features' });
    }
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const interaction = await ai.interactions.create({
      model: process.env.GEMINI_ASR_MODEL || 'gemini-3.8-flash',
      input: [
        { type: 'text', text: prompt },
        {
          type: 'audio',
          data: req.file.buffer.toString('base64'),
          mime_type: req.file.mimetype.split(';')[0],
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            transcript: { type: 'string' },
            optionIndex: { type: 'integer', nullable: true },
          },
          required: ['transcript', 'optionIndex'],
        },
      },
      store: false,
    });
    const text = interaction.output_text?.trim();
    if (!text) return res.status(502).json({ error: 'Gemini returned no transcription' });
    const parsed = JSON.parse(text);
    const optionIndex = Number.isInteger(parsed.optionIndex) && parsed.optionIndex >= 0 && parsed.optionIndex < options.length
      ? parsed.optionIndex
      : null;
    res.json({ transcript: String(parsed.transcript || ''), optionIndex });
  } catch (error) {
    next(error);
  }
});

// Retrieval-augmented tutor (Gemma). Modes: chat | hint | explain_wrong | praise_correct.
// Hint/chat replies are generated without the answer key and screened for the answer before sending.
const hintCache = new Map(); // key -> { at, promise }: an in-flight prefetch is shared with the tap that follows it
const HINT_TTL_MS = 60 * 60 * 1000; // an hour: a model swap reaches hints within the hour without a restart
app.post('/api/tutor', async (req, res, next) => {
  try {
    const { mode, message, questionId, selectedAnswer, hintLevel, history, lang, prefetch } = req.body ?? {};
    const t0 = performance.now();
    const ask = () => tutor.respond({
      mode,
      message: message ?? '',
      questionId: questionId ?? null,
      selectedAnswer: selectedAnswer ?? null,
      hintLevel: hintLevel ?? 1,
      history: history ?? [],
      lang: lang === 'km' || lang === 'en' ? lang : undefined,
    });
    // A hint depends only on question + level + language (nothing the child said), so a checked model hint is cached:
    // the app prefetches level 1 when a question appears, and the tap on 💡 then answers instantly.
    const hintKey = mode === 'hint' && questionId && !message ? `${questionId}|${hintLevel ?? 1}|${lang ?? ''}` : null;
    let result;
    if (hintKey) {
      let entry = hintCache.get(hintKey);
      if (!entry || Date.now() - entry.at > HINT_TTL_MS) {
        if (hintCache.size >= 1000) hintCache.delete(hintCache.keys().next().value);
        entry = { at: Date.now(), promise: ask() };
        hintCache.set(hintKey, entry);
      }
      try { result = await entry.promise; } catch (e) { hintCache.delete(hintKey); throw e; }
      if (result.source === 'curriculum') hintCache.delete(hintKey); // fallback (model down): try the model next time
    } else {
      result = await ask();
    }
    if (prefetch) return res.json(result); // nothing happened yet: the child has not asked for the hint
    const studentId = validStudent(req.body?.studentId);
    if (studentId && mode === 'hint' && questionId) {
      record({ type: 'hint', student_id: studentId, question_id: questionId, level: hintLevel ?? 1, source: result.source });
    }
    record({ type: 'tutor_turn', ...(studentId ? { student_id: studentId } : {}), mode: result.mode, source: result.source, latency_ms: Math.round(performance.now() - t0), guard: result.guard ?? null });
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// Learning recommendation for one student (advice for teachers/app, not a grade). Needs real activity to mean anything.
app.get('/api/recommendation', (req, res) => {
  const id = validStudent(req.query.studentId);
  if (!id) return res.status(400).json({ error: 'studentId is required' });
  const topic = typeof req.query.topic === 'string' ? req.query.topic : null;
  res.json({ student_id: id, model: recommender.meta ?? null, recommendations: recommender.recommend(store.forStudent(id), { topic }) });
});

// Right to deletion: removes every stored event for one pseudonymous student id.
app.delete('/api/students/:id', (req, res) => {
  if (!validStudent(req.params.id)) return res.status(400).json({ error: 'Invalid student id' });
  res.json({ deleted: store.deleteStudent(req.params.id) });
});

// Only the three front-end files are public. Everything else in the project folder
// (answer keys, curriculum sources, scripts, server code, .env) is never served.
const publicFiles = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/app.js', 'app.js'],
  ['/voice-mode.js', 'voice-mode.js'],
  ['/styles.css', 'styles.css'],
]);
app.get(/.*/, (req, res, next) => {
  const file = publicFiles.get(req.path);
  if (!file) return next();
  res.sendFile(path.join(root, file), { dotfiles: 'deny' });
});
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.status || (error instanceof multer.MulterError ? 400 : 500);
  res.status(status).json({ error: status >= 500 ? error.message || 'Server error' : error.message });
});

// HOST=0.0.0.0 only for testing a device on your own network; in the cloud Caddy (HTTPS) sits in front of 127.0.0.1.
app.listen(port, process.env.HOST || '127.0.0.1', () => {
  console.log([
    `Tutor: ${llm ? llm.name : 'curated text only (no model configured)'}${fallbackLlm ? ` > ${fallbackLlm.name}` : ''} > curated`,
    `explanations: ${explanationSource}`,
    `STT: ${process.env.TALK_PIPELINE === 'modular' || speech.hasChain.stt ? speech.sttOrder.join('>') : 'gemini (legacy)'}`,
    `TTS: ${speech.hasChain.tts ? speech.ttsOrder.join('>') : 'gemini (legacy)'}`,
    `streaming ASR: ${speech.canStreamStt ? 'on' : 'off'}`,
    `Gemini key: ${process.env.GEMINI_API_KEY ? 'present' : 'absent'}`,
    `device API: ${process.env.DEVICE_KEY ? 'on' : 'off (no DEVICE_KEY)'}`,
  ].join(' | '));
  console.log(`KELA server listening at http://localhost:${port}`);
});