// Device API for the ESP32 touchscreen (lib/device.js): auth, ASCII-only questions, no answer leaks, audio conversion.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { asciiText, decodeWav, toDevicePcm, deviceQuestion, pcm16ToWav, splitSentences } from '../lib/device.js';
import { loadCurriculum } from '../lib/curriculum.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KEY = 'test-device-key-123';
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

function wav({ rate = 22050, seconds = 0.5, channels = 1, freq = 440 } = {}) {
  const frames = Math.round(rate * seconds);
  const pcm = Buffer.alloc(frames * channels * 2);
  for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) pcm.writeInt16LE(Math.round(Math.sin(2 * Math.PI * freq * i / rate) * 16000), (i * channels + c) * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

let server; let off; let tts; let base;
async function start(env) {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], { cwd: root, env: { PATH: process.env.PATH, PORT: String(port), EVENTS_FILE: 'off', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 10_000);
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) { clearTimeout(timer); resolve(); } });
    child.stderr.on('data', (d) => process.stderr.write(d));
  });
  return { child, base: `http://127.0.0.1:${port}` };
}

before(async () => {
  // fake local TTS server: OpenAI-style /audio/speech returning a 22.05 kHz stereo WAV
  tts = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.setHeader('Content-Type', 'audio/wav'); res.end(wav({ channels: 2 })); }); });
  await new Promise((r) => tts.listen(0, '127.0.0.1', r));
  server = await start({ DEVICE_KEY: KEY, TTS_PROVIDERS: 'local', TTS_BASE_URL: `http://127.0.0.1:${tts.address().port}/v1` });
  off = await start({});
  base = server.base;
});
after(() => { server?.child.kill(); off?.child.kill(); tts?.close(); });

const dev = (p, init = {}) => fetch(base + p, { ...init, headers: { 'X-Device-Key': KEY, ...(init.headers || {}) } });
const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('device routes need the right key, and are off without DEVICE_KEY', async () => {
  assert.equal((await fetch(`${base}/api/device/lessons`)).status, 401);
  assert.equal((await fetch(`${base}/api/device/lessons`, { headers: { 'X-Device-Key': 'wrong' } })).status, 401);
  assert.equal((await fetch(`${off.base}/api/device/lessons`, { headers: { 'X-Device-Key': KEY } })).status, 503);
  assert.equal((await dev('/api/device/lessons')).status, 200);
});

test('questions are ASCII-only, sized for the screen, and never carry answers', async () => {
  const lessons = await (await dev('/api/device/lessons')).json();
  assert.deepEqual(lessons.map((l) => l.id), [1, 2, 3]);
  assert.ok(lessons.every((l) => l.sections.length && l.objectives.length && l.notes.length));
  for (const l of lessons) {
    const res = await dev(`/api/device/questions?lesson=${l.id}&n=12`);
    const text = await res.text();
    for (const forbidden of ['"answer"', 'explanation']) assert.ok(!text.includes(forbidden));
    const qs = JSON.parse(text);
    assert.ok(qs.length > 0 && qs.length <= 12);
    for (const q of qs) {
      assert.match([q.prompt, q.visual, ...q.options].join('\n'), /^[\x20-\x7e\n]*$/);
      assert.match(q.km, /[\u1780-\u17FF]/, 'every question carries its Khmer text');
      assert.ok(q.options.length >= 2 && q.say.length > 0);
    }
  }
  assert.equal((await dev('/api/device/questions?lesson=99')).status, 404);
  const mixed = await (await dev('/api/device/questions?lesson=all&n=12')).json();
  assert.equal(mixed.length, 12);
  assert.ok(lessons.every((l) => /[\u1780-\u17FF]/.test(l.km)));
  assert.equal(lessons.reduce((n, l) => n + l.questions, 0), 95, 'no question is skipped any more');
});

test('device questions support section, topic, difficulty and missed-ID filters', async () => {
  const cur = loadCurriculum();
  const lesson = cur.lessons.get('1');
  const section = lesson.sections[0];
  const bySection = await (await dev(`/api/device/questions?lesson=1&section=${section.id}&n=12`)).json();
  assert.ok(bySection.length > 0);
  assert.ok(bySection.every((q) => section.topics.includes(cur.questions.get(q.id).topic)));

  const topics = section.topics.join(',');
  const byTopic = await (await dev(`/api/device/questions?lesson=1&topics=${topics}&n=12`)).json();
  assert.ok(byTopic.length > 0);
  assert.ok(byTopic.every((q) => section.topics.includes(cur.questions.get(q.id).topic)));

  const firstQuestion = lesson.questions.find((q) => deviceQuestion(q));
  const rawDifficulty = firstQuestion.difficulty;
  const level = Number.isInteger(rawDifficulty) ? rawDifficulty : rawDifficulty?.level ?? 1;
  const byDifficulty = await (await dev(`/api/device/questions?lesson=1&difficulty=${level}&n=12`)).json();
  assert.ok(byDifficulty.length > 0);
  assert.ok(byDifficulty.every((q) => {
    const d = cur.questions.get(q.id).difficulty;
    return (Number.isInteger(d) ? d : d?.level ?? 1) === level;
  }));

  const ids = bySection.slice(0, 2).map((q) => q.id);
  const missed = await (await dev(`/api/device/questions?lesson=all&ids=${ids.join(',')}&n=12`)).json();
  assert.deepEqual(new Set(missed.map((q) => q.id)), new Set(ids));
  const excluding = await (await dev(`/api/device/questions?lesson=1&section=${section.id}&exclude=${ids[0]}&n=12`)).json();
  assert.ok(excluding.every((q) => q.id !== ids[0]));
  assert.equal((await dev('/api/device/questions?lesson=1&difficulty=4')).status, 400);
  assert.equal((await dev('/api/device/questions?lesson=1&section=missing')).status, 404);
});

test('grading matches the answer key and speaks Khmer feedback', async () => {
  const cur = loadCurriculum();
  const id = [...cur.questions.keys()].find((k) => deviceQuestion(cur.questions.get(k)));
  const right = cur.keys.get(id).answer;
  const ok = await (await dev('/api/device/answer', json({ questionId: id, selected: right }))).json();
  const bad = await (await dev('/api/device/answer', json({ questionId: id, selected: (right + 1) % cur.questions.get(id).options.length }))).json();
  assert.equal(ok.correct, true); assert.equal(bad.correct, false);
  assert.match(ok.say, /[ក-៿]/);
  assert.equal((await dev('/api/device/answer', json({ questionId: id, selected: 9 }))).status, 400);
});

test('/say returns 16 kHz unsigned 8-bit mono PCM', async () => {
  const res = await dev('/api/device/say', json({ text: 'សួស្តី' }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-sample-rate'), '16000');
  const pcm = Buffer.from(await res.arrayBuffer());
  assert.equal(pcm.length, 8000); // 0.5 s of 22.05 kHz stereo -> 0.5 s at 16 kHz mono
  assert.ok(Math.max(...pcm) > 200 && Math.min(...pcm) < 56, 'tone is audible after normalisation');
});

test('/talk rejects a missing recording', async () => {
  const res = await dev('/api/device/talk', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: Buffer.alloc(10) });
  assert.equal(res.status, 400);
});

test('asciiText maps Khmer digits and typography, refuses Khmer words', () => {
  assert.equal(asciiText('៣ × ៤ = ▢ …'), '3 x 4 = [ ] ...');
  assert.equal(asciiText('ប្រាំ'), null);
});

test('decodeWav + toDevicePcm handle 16-bit and float WAVs', () => {
  const pcm = toDevicePcm(decodeWav(wav({ rate: 16000, seconds: 1 })));
  assert.equal(pcm.length, 16000);
  const f = Buffer.alloc(44 + 400);
  f.write('RIFF', 0); f.writeUInt32LE(36 + 400, 4); f.write('WAVEfmt ', 8); f.writeUInt32LE(16, 16); f.writeUInt16LE(3, 20); f.writeUInt16LE(1, 22);
  f.writeUInt32LE(8000, 24); f.writeUInt32LE(32000, 28); f.writeUInt16LE(4, 32); f.writeUInt16LE(32, 34); f.write('data', 36); f.writeUInt32LE(400, 40);
  for (let i = 0; i < 100; i++) f.writeFloatLE(i % 2 ? 0.5 : -0.5, 44 + i * 4);
  const out = toDevicePcm(decodeWav(f));
  assert.equal(out.length, 200);
  assert.throws(() => decodeWav(Buffer.from('not a wav at all')), /not a WAV/);
});

test('raw PCM from the board is wrapped into a valid 16 kHz WAV', () => {
  const pcm = Buffer.alloc(32001); // odd byte count: the trailing half-sample is dropped
  const w = pcm16ToWav(pcm);
  const { samples, rate } = decodeWav(w);
  assert.equal(rate, 16000); assert.equal(samples.length, 16000);
});

test('/km returns 4-bit alpha images of wrapped Khmer text', async () => {
  const res = await dev('/api/device/km', json({ items: [
    { text: 'សួស្តី!', size: 24, weight: 700 },
    { text: 'ចូរសរសេរចំនួន 46 306 ជាទម្រង់ពង្រាយ ចូរសរសេរចំនួន 46 306 ជាទម្រង់ពង្រាយ', w: 150, size: 16, lines: 2 },
  ] }));
  assert.equal(res.status, 200);
  const b = Buffer.from(await res.arrayBuffer());
  assert.equal(b.toString('ascii', 0, 2), 'KM'); assert.equal(b[2], 2);
  let off = 3; const imgs = [];
  for (let i = 0; i < 2; i++) {
    const w = b.readUInt16LE(off), h = b.readUInt16LE(off + 2), n = b.readUInt32LE(off + 4);
    imgs.push({ w, h, data: b.subarray(off + 8, off + 8 + n) }); off += 8 + n;
    assert.equal(n, ((w + 1) >> 1) * h);
  }
  assert.equal(off, b.length);
  assert.ok(imgs[0].w > 20 && imgs[0].h >= 36 && imgs[0].data.some((v) => v === 0xff), 'glyphs have solid pixels');
  assert.ok(imgs[1].w <= 150 && imgs[1].h === 2 * Math.round(16 * 1.6), 'long text wraps to exactly 2 lines');
  assert.equal((await dev('/api/device/km', json({ items: [] }))).status, 400);
});

test('splitSentences cuts Khmer replies at sentence ends and keeps pieces short', () => {
  assert.deepEqual(splitSentences('សួស្តី។ តើអ្នកសុខសប្បាយទេ? ល្អណាស់!'), ['សួស្តី។', 'តើអ្នកសុខសប្បាយទេ?', 'ល្អណាស់!']);
  assert.deepEqual(splitSentences('Hello there. 3.5 is a number'), ['Hello there.', '3.5 is a number']);
  const long = 'ក'.repeat(50) + ' ' + 'ខ'.repeat(60);
  const parts = splitSentences(long);
  assert.ok(parts.length === 2 && parts.every((p) => p.length <= 90), JSON.stringify(parts.map((p) => p.length)));
  assert.equal(parts.join(' '), long);
});