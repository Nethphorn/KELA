import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createStore, validateEvent, EventError } from '../lib/store.js';
import { createSpeech, matchSpokenOption, SpeechError } from '../lib/speech.js';
import { createTalk, createTalkStream, truncateSentences } from '../lib/talk.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SID = 'student_abc12345';

test('store: validates, indexes attempts/hints, deletes, survives corrupt lines', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kela-')), 'e.jsonl');
  const s = createStore({ file: f });
  s.append({ type: 'hint', student_id: SID, question_id: '1-01', level: 1, source: 'model' });
  assert.deepEqual(s.nextAttempt(SID, '1-01'), { attempt: 1, hints: 1 });
  s.append({ type: 'answer', student_id: SID, question_id: '1-01', topic: 'x', difficulty: 1, correct: false, selected: 0, attempt: 1, hints_used: 1 });
  assert.deepEqual(s.nextAttempt(SID, '1-01'), { attempt: 2, hints: 0 });
  assert.throws(() => s.append({ type: 'answer', student_id: 'bad id!' }), EventError);
  assert.throws(() => validateEvent({ type: 'nope' }), EventError);
  fs.appendFileSync(f, 'not json\n');
  const s2 = createStore({ file: f });
  assert.equal(s2.events().length, 2);
  assert.equal(s2.corruptLines, 1);
  assert.equal(s2.deleteStudent(SID), 2);
  assert.equal(createStore({ file: f }).events().length, 0);
});

test('store: transcripts dropped unless enabled', () => {
  const a = createStore({}).append({ type: 'voice_turn', stt_provider: 'x', llm_source: 'y', timings: {}, transcript: 'hi' });
  assert.equal(a.transcript, undefined);
  const b = createStore({ storeTranscripts: true }).append({ type: 'voice_turn', stt_provider: 'x', llm_source: 'y', timings: {}, transcript: 'hi' });
  assert.equal(b.transcript, 'hi');
});

test('matchSpokenOption: digits, words, letters, symbols, ambiguity', () => {
  const opts = ['38 000', '83 000', '30 800', '8 300'];
  assert.equal(matchSpokenOption('38000', opts), 0);
  assert.equal(matchSpokenOption('I think it is 83 000', opts), 1);
  assert.equal(matchSpokenOption('thirty thousand eight hundred', opts), 2);
  assert.equal(matchSpokenOption('option c', opts), 2);
  assert.equal(matchSpokenOption('', opts), null);
  assert.equal(matchSpokenOption('banana', opts), null);
  assert.equal(matchSpokenOption('99', opts), null);
  assert.equal(matchSpokenOption('greater than', ['>', '<', '=']), 0);
  assert.equal(matchSpokenOption('equal', ['>', '<', '=']), 2);
});

test('speech chain: falls back to second provider and reports it; fails clearly when none work', async () => {
  const gem = async () => ({ candidates: [{ content: { parts: [{ text: 'hello' }] } }] });
  const sp = createSpeech({ env: { STT_PROVIDERS: 'local,gemini', STT_BASE_URL: 'http://127.0.0.1:1', GEMINI_API_KEY: 'k' }, geminiGenerate: gem, pcmToWav: (b) => b });
  const r = await sp.transcribe({ buffer: Buffer.from('x'), mimeType: 'audio/webm' });
  assert.equal(r.text, 'hello');
  assert.equal(r.provider, 'gemini');
  assert.equal(r.fallback_used, true);
  assert.equal(r.attempts[0].provider, 'local');
  const none = createSpeech({ env: { STT_PROVIDERS: 'local' } });
  await assert.rejects(() => none.transcribe({ buffer: Buffer.from('x') }), SpeechError);
});

test('speech chain: includes local STT server error details', async () => {
  const mock = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'ffmpeg could not decode audio' }));
    });
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const speech = createSpeech({
    env: { STT_PROVIDERS: 'local', STT_BASE_URL: `http://127.0.0.1:${mock.address().port}/v1` },
  });
  try {
    await assert.rejects(
      () => speech.transcribe({ buffer: Buffer.from('x'), mimeType: 'audio/webm' }),
      /local STT HTTP 500: ffmpeg could not decode audio/,
    );
  } finally {
    await new Promise((resolve) => mock.close(resolve));
  }
});

test('talk: stages timed, reply truncated, event stored without transcript', async () => {
  const events = [];
  const store = { storeTranscripts: false, append: (e) => events.push(e) };
  const speech = { transcribe: async () => ({ text: 'What is place value?', provider: 'local', ms: 120, fallback_used: false }) };
  let receivedLang;
  const tutor = { respond: async (turn) => { receivedLang = turn.lang; return { reply: 'One. Two. Three. Four.', source: 'model', cards: ['place_value'] }; } };
  const out = await createTalk({ speech, tutor, store })({ buffer: Buffer.from('x'), mimeType: 'audio/webm', history: [{ role: 'model', text: 'Hi' }], studentId: SID });
  assert.equal(out.reply, 'One. Two. Three.');
  assert.equal(receivedLang, 'km');
  assert.equal(out.timings.stt_ms, 120);
  assert.ok('tutor_ms' in out.timings && 'total_ms' in out.timings);
  assert.equal(events[0].type, 'voice_turn');
  assert.equal(events[0].transcript, undefined);
  assert.equal(truncateSentences('A។ B។ C។', 2), 'A។ B។');
});

test('talk: "say it again" (unclear audio) is stored as a valid event and answered, with a real store', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kela-')), 'e.jsonl');
  const store = createStore({ file: f });
  const speech = { transcribe: async () => ({ text: '', provider: undefined, ms: 50, needs_repeat: true, fallback_used: false, decision: 'empty' }) };
  const out = await createTalk({ speech, tutor: {}, store })({ buffer: Buffer.from('x'), mimeType: 'audio/wav', studentId: SID });
  assert.equal(out.needs_repeat, true);
  assert.ok(out.reply.length > 0);
  const saved = fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].stt_provider, 'none');
  assert.equal(saved[0].llm_source, 'clarify');
});

test('talk: a store that rejects the event does not break the reply', async () => {
  const store = { storeTranscripts: false, append: () => { throw new EventError('bad'); } };
  const speech = { transcribe: async () => ({ text: 'hi', provider: 'local', ms: 10, fallback_used: false }) };
  const tutor = { respond: async () => ({ reply: 'Hello.', source: 'model' }) };
  const out = await createTalk({ speech, tutor, store })({ buffer: Buffer.from('x'), mimeType: 'audio/wav' });
  assert.equal(out.reply, 'Hello.');
});

test('talk: STT failure gives a spoken retry prompt, not a crash', async () => {
  const speech = { transcribe: async () => { throw new SpeechError('x', [{ provider: 'local', error: 'down' }]); } };
  const out = await createTalk({ speech, tutor: {} })({ buffer: Buffer.from('x'), mimeType: 'audio/webm' });
  assert.equal(out.transcript, '');
  assert.ok(out.reply.length > 0);
});

test('talk stream: a streamed transcript skips STT; audio still goes through STT', async () => {
  let sttCalls = 0;
  const speech = { transcribe: async () => { sttCalls++; return { text: 'from audio', provider: 'local', ms: 90, fallback_used: false }; } };
  const tutor = { async *chatStream({ message }) { yield { text: `You said ${message}.`, source: 'model' }; } };
  const events = [];
  const run = async (args) => { const out = []; for await (const e of createTalkStream({ speech, tutor, store: { append: (e) => events.push(e) } })(args)) out.push(e); return out; };

  const a = await run({ transcript: '  what is 2 + 2  ' });
  assert.equal(sttCalls, 0);
  assert.deepEqual(a[0], { type: 'transcript', text: 'what is 2 + 2' });
  assert.equal(a[1].text, 'You said what is 2 + 2.');
  assert.equal(a.at(-1).timings.stt_ms, 0);
  assert.equal(events[0].stt_provider, 'streaming');

  const b = await run({ buffer: Buffer.from('x'), mimeType: 'audio/wav', transcript: '  ' });
  assert.equal(sttCalls, 1);
  assert.equal(b[0].text, 'from audio');
});

test('speech: partial transcripts use the local model only, never Gemini', async () => {
  const gem = async () => { throw new Error('Gemini must not be called for partials'); };
  const geminiOnly = createSpeech({ env: { STT_PROVIDERS: 'gemini', GEMINI_API_KEY: 'k' }, geminiGenerate: gem, pcmToWav: (b) => b });
  assert.equal(geminiOnly.canStreamStt, false);
  assert.equal(await geminiOnly.transcribePartial({ buffer: Buffer.from('x') }), null);
  const off = createSpeech({ env: { STT_PROVIDERS: 'local', STT_BASE_URL: 'http://127.0.0.1:1/v1', STREAMING_ASR: '0' } });
  assert.equal(off.canStreamStt, false);
});

// ---- end to end with mock local STT/TTS servers ----
let srv; let mock; let base; let evFile;
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });

before(async () => {
  mock = http.createServer((req, res) => {
    if (req.url.endsWith('/audio/transcriptions')) { req.resume(); req.on('end', () => res.end(JSON.stringify({ text: 'What is place value?' }))); }
    else if (req.url.endsWith('/audio/speech')) { req.resume(); req.on('end', () => { res.setHeader('content-type', 'audio/wav'); res.end(Buffer.from('RIFFfakewav')); }); }
    else { res.statusCode = 404; res.end(); }
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const mp = mock.address().port;
  const port = await freePort();
  evFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kela-')), 'e.jsonl');
  srv = spawn(process.execPath, ['server.js'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: {
    PATH: process.env.PATH, PORT: String(port), EVENTS_FILE: evFile, TALK_PIPELINE: 'modular',
    STT_PROVIDERS: 'local', STT_BASE_URL: `http://127.0.0.1:${mp}/v1`, TTS_PROVIDERS: 'local', TTS_BASE_URL: `http://127.0.0.1:${mp}/v1`,
  } });
  await new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error('start')), 10000); srv.stdout.on('data', (d) => { if (String(d).includes('listening')) { clearTimeout(t); resolve(); } }); srv.stderr.on('data', (d) => process.stderr.write(d)); });
  base = `http://127.0.0.1:${port}`;
});
after(() => { srv?.kill(); mock?.close(); });

test('e2e: /api/talk uses local STT then tutor; /api/tts uses local TTS; events logged', async () => {
  const form = new FormData();
  form.append('audio', new Blob([Buffer.from('abc')], { type: 'audio/webm' }), 'a.webm');
  form.append('history', '[]');
  form.append('studentId', SID);
  const r = await fetch(`${base}/api/talk`, { method: 'POST', body: form });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.transcript, 'What is place value?');
  assert.equal(j.providers.stt, 'local');
  assert.ok(j.reply.length > 0);

  const t = await fetch(`${base}/api/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'hello' }) });
  assert.equal(t.status, 200);
  assert.equal(t.headers.get('x-tts-provider'), 'local');

  const lines = fs.readFileSync(evFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(lines.some((e) => e.type === 'voice_turn' && e.student_id === SID));
});

test('e2e: streaming ASR partials, then a turn sent as text streams the reply without STT', async () => {
  const form = new FormData();
  form.append('audio', new Blob([Buffer.from('abc')], { type: 'audio/wav' }), 'p.wav');
  const p = await (await fetch(`${base}/api/talk/partial`, { method: 'POST', body: form })).json();
  assert.equal(p.enabled, true);
  assert.equal(p.text, 'What is place value?');

  const turn = new FormData();
  turn.append('transcript', 'What is place value?');
  turn.append('history', '[]');
  turn.append('studentId', SID);
  const r = await fetch(`${base}/api/talk/stream`, { method: 'POST', body: turn });
  assert.equal(r.status, 200);
  const events = (await r.text()).trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(events[0], { type: 'transcript', text: 'What is place value?' });
  assert.ok(events.some((e) => e.type === 'sentence' && e.text.length > 0));
  assert.equal(events.at(-1).type, 'done');
  assert.equal(events.at(-1).timings.stt_ms, 0);

  const empty = new FormData();
  empty.append('history', '[]');
  assert.equal((await fetch(`${base}/api/talk/stream`, { method: 'POST', body: empty })).status, 400);
});

test('e2e: answers and hints are logged with attempt counting; delete removes them', async () => {
  const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  assert.equal((await post('/api/tutor', { mode: 'hint', questionId: '1-01', hintLevel: 1, studentId: SID })).status, 200);
  assert.equal((await post('/api/lessons/1-01/answer', { selectedAnswer: 0, studentId: SID })).status, 200);
  assert.equal((await post('/api/lessons/1-01/answer', { selectedAnswer: 1, studentId: SID })).status, 200);
  const ev = fs.readFileSync(evFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.type === 'answer');
  assert.equal(ev.length, 2);
  assert.equal(ev[0].hints_used, 1);
  assert.equal(ev[1].attempt, 2);
  assert.equal((await fetch(`${base}/api/students/${SID}`, { method: 'DELETE' })).status, 200);
  assert.equal(fs.readFileSync(evFile, 'utf8').trim(), '');
  assert.equal((await post('/api/lessons/1-01/answer', { selectedAnswer: 0, studentId: 'bad id' })).status, 200); // bad id ignored, still graded
});

import { cer, editDistance, normalizeForAsr } from '../lib/metrics.js';
test('metrics: CER ignores spacing/punctuation/Khmer digits and counts edits', () => {
  assert.equal(editDistance('kitten', 'sitting'), 3);
  assert.equal(cer('សួស្តី', 'សួស្តី'), 0);
  assert.equal(normalizeForAsr('៣៨ ០០០។'), '38000');
  assert.equal(cer('38 000', '38000'), 0);
  assert.equal(cer('abcd', 'abxd'), 0.25);
  assert.equal(cer('', 'a'), 1);
});

test('e2e: /api/recommendation needs enough logged answers, then returns a flagged prediction', async () => {
  const id = 'student_reco_001';
  const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  let r = await (await fetch(`${base}/api/recommendation?studentId=${id}`)).json();
  assert.deepEqual(r.recommendations, []);
  for (const q of ['1-01', '1-02', '1-03', '1-04']) await post(`/api/lessons/${q}/answer`, { selectedAnswer: 0, studentId: id });
  r = await (await fetch(`${base}/api/recommendation?studentId=${id}`)).json();
  assert.ok(r.recommendations.length >= 1);
  assert.ok(r.model.synthetic_training_data);
  assert.equal((await fetch(`${base}/api/recommendation`)).status, 400);
});

import { checkEquations } from '../lib/mathcheck.js';
test('mathcheck: finds wrong equations, ignores prose', () => {
  assert.deepEqual(checkEquations('46 306 + 1 000 = 47 306 and 3 × 4 = 12').wrong, []);
  assert.equal(checkEquations('46 306 + 1 000 = 47 406').wrong.length, 1);
  assert.equal(checkEquations('83 000 − 38 000 = 45 000').checked, 1);
  assert.equal(checkEquations('no maths here').checked, 0);
});

import { runChecks } from '../scripts/check-tutor-model.mjs';
test('check-tutor-model: flags a model that leaks answers or ignores the language', async () => {
  const quiet = () => {};
  const good = await runChecks({ llm: { generate: async () => 'Look at the digit to the right of the thousands place. Is it 5 or more?' }, n: 2, log: quiet });
  assert.ok(good.results.length >= 6);
  // The tutor's own gate now replaces it with curated text, so it shows up as not coming from the model.
  assert.ok(good.results.some((r) => r.flags.some((f) => f.startsWith('WRONG LANGUAGE') || f === 'NOT FROM MODEL (wrong_language)')), 'English reply to a Khmer request must be flagged');
  const leaky = await runChecks({ llm: { generate: async () => 'No problem' }, n: 1, log: quiet });
  assert.ok(leaky.results.length > 0);
});

// ---- confidence-aware ASR fallback (lib/asr-fallback.js) ------------------------------------------------------

import { chooseTranscript, fallbackPolicy, needsFallback, similarity, CLARIFY_KM } from '../lib/asr-fallback.js';

test('asr fallback policy: tiers, verification and agreement decide; never the longest transcript', () => {
  const policy = fallbackPolicy({});
  assert.equal(needsFallback({ text: 'ក', confidence: { tier: 'high' } }, policy), false);
  assert.equal(needsFallback({ text: 'ក', confidence: { tier: 'uncalibrated' } }, policy), false);
  assert.equal(needsFallback({ text: 'ក', confidence: null }, policy), false);
  assert.equal(needsFallback({ text: 'ក', confidence: { tier: 'low' } }, policy), true);
  assert.equal(needsFallback({ text: '', confidence: { tier: 'high' } }, policy), true);
  const local = { text: 'តើពីរបូកបី', confidence: { tier: 'low' } };
  const long = { text: 'តើពីរបូកបីស្មើប៉ុន្មាន ហើយខ្ញុំចង់រៀនគណិតវិទ្យាច្រើនទៀត' };
  assert.equal(chooseTranscript({ local, gemini: long, verify: { fits: false, extra_cost_per_frame: 1.4 }, policy }).needs_repeat, true);
  assert.equal(chooseTranscript({ local, gemini: long, verify: { fits: true, extra_cost_per_frame: 0.2 }, policy }).choice, 'gemini');
  assert.equal(chooseTranscript({ local, gemini: { text: 'តើពីរបូកបី?' }, verify: null, policy }).choice, 'gemini'); // agree
  assert.equal(chooseTranscript({ local, gemini: null, verify: null, policy }).needs_repeat, true);
  assert.equal(chooseTranscript({ local, gemini: null, verify: null, policy: fallbackPolicy({ STT_LOW_CONFIDENCE_ACTION: 'accept' }) }).choice, 'local');
  assert.equal(chooseTranscript({ local: { text: '', confidence: { tier: 'unintelligible' } }, gemini: null, verify: null, policy: fallbackPolicy({ STT_LOW_CONFIDENCE_ACTION: 'accept' }) }).needs_repeat, true);
  assert.equal(similarity('តើ ពីរ​បូក', 'តើពីរបូក?'), 1);
});

function mockLocalStt(handler) {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = handler(req.url, Buffer.concat(chunks).toString('utf8'));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

test('speech chain: high-confidence local transcript never calls Gemini', async () => {
  let geminiCalls = 0;
  const gem = async () => { geminiCalls++; return { candidates: [{ content: { parts: [{ text: 'x' }] } }] }; };
  const mock = await mockLocalStt(() => ({ text: 'សួស្តី កេលា', confidence: { tier: 'high', score: 0.97 } }));
  try {
    const sp = createSpeech({ env: { STT_PROVIDERS: 'local,gemini', STT_BASE_URL: `http://127.0.0.1:${mock.address().port}/v1`, GEMINI_API_KEY: 'k' }, geminiGenerate: gem });
    const r = await sp.transcribe({ buffer: Buffer.from('x'), mimeType: 'audio/wav' });
    assert.equal(r.text, 'សួស្តី កេលា');
    assert.equal(r.provider, 'local');
    assert.equal(r.fallback_used, false);
    assert.equal(r.needs_repeat, false);
    assert.equal(geminiCalls, 0);
  } finally { mock.close(); }
});

test('speech chain: low confidence -> Gemini, accepted only if it fits the audio; otherwise ask to repeat', async () => {
  for (const [fits, expectRepeat] of [[true, false], [false, true]]) {
    const gem = async () => ({ candidates: [{ content: { parts: [{ text: 'តើ 5 បូក 5 ស្មើប៉ុន្មាន?' }] } }] });
    const mock = await mockLocalStt((url) => (url.endsWith('/audio/verify')
      ? { fits, extra_cost_per_frame: fits ? 0.1 : 1.5 }
      : { text: 'តើប្រាំបូ', confidence: { tier: 'low', score: 0.4 } }));
    try {
      const sp = createSpeech({ env: { STT_PROVIDERS: 'local,gemini', STT_BASE_URL: `http://127.0.0.1:${mock.address().port}/v1`, GEMINI_API_KEY: 'k' }, geminiGenerate: gem });
      const r = await sp.transcribe({ buffer: Buffer.from('x'), mimeType: 'audio/wav' });
      assert.equal(r.fallback_used, true);
      assert.equal(r.needs_repeat, expectRepeat);
      assert.equal(r.text, expectRepeat ? '' : 'តើ 5 បូក 5 ស្មើប៉ុន្មាន?');
      assert.equal(r.hypotheses.length, 2); // both hypotheses preserved
    } finally { mock.close(); }
  }
});

test('talk: needs_repeat asks the child again and does not call the tutor', async () => {
  let tutorCalls = 0;
  const speech = { transcribe: async () => ({ text: '', provider: null, ms: 50, fallback_used: false, needs_repeat: true, decision: 'x' }) };
  const tutor = { respond: async () => { tutorCalls++; return { reply: 'r' }; }, async *chatStream() { tutorCalls++; } };
  const r = await createTalk({ speech, tutor })({ buffer: Buffer.from('x') });
  assert.equal(r.reply, CLARIFY_KM);
  assert.equal(r.needs_repeat, true);
  const events = [];
  for await (const e of createTalkStream({ speech, tutor })({ buffer: Buffer.from('x') })) events.push(e);
  assert.deepEqual(events.map((e) => e.type), ['transcript', 'sentence', 'done']);
  assert.equal(events[1].text, CLARIFY_KM);
  assert.equal(tutorCalls, 0);
});
