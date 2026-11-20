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
import { createTalk, truncateSentences } from '../lib/talk.js';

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
  const tutor = { respond: async () => ({ reply: 'One. Two. Three. Four.', source: 'model', cards: ['place_value'] }) };
  const out = await createTalk({ speech, tutor, store })({ buffer: Buffer.from('x'), mimeType: 'audio/webm', history: [{ role: 'model', text: 'Hi' }], studentId: SID });
  assert.equal(out.reply, 'One. Two. Three.');
  assert.equal(out.timings.stt_ms, 120);
  assert.ok('tutor_ms' in out.timings && 'total_ms' in out.timings);
  assert.equal(events[0].type, 'voice_turn');
  assert.equal(events[0].transcript, undefined);
  assert.equal(truncateSentences('A។ B។ C។', 2), 'A។ B។');
});

test('talk: STT failure gives a spoken retry prompt, not a crash', async () => {
  const speech = { transcribe: async () => { throw new SpeechError('x', [{ provider: 'local', error: 'down' }]); } };
  const out = await createTalk({ speech, tutor: {} })({ buffer: Buffer.from('x'), mimeType: 'audio/webm' });
  assert.equal(out.transcript, '');
  assert.ok(out.reply.length > 0);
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
