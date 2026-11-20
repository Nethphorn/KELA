// End-to-end: starts the real Express server and checks what a browser (or an attacker) can see.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

async function startServer(env = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { PATH: process.env.PATH, PORT: String(port), ...env }, // no GEMINI_API_KEY, no inherited secrets
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 10_000);
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) { clearTimeout(timer); resolve(); } });
    child.stderr.on('data', (d) => process.stderr.write(d));
    child.on('exit', (code) => reject(new Error(`server exited early (${code})`)));
  });
  const base = `http://127.0.0.1:${port}`;
  const get = (p) => fetch(base + p);
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { child, base, get, post, stop: () => child.kill() };
}

let plain; let withModel; let mock; const received = [];
let mockReply = 'Look at the digit to the right.';

before(async () => {
  mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      received.push(JSON.parse(body));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: mockReply } }] }));
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  plain = await startServer();
  withModel = await startServer({ TUTOR_BACKEND: 'openai-compatible', GEMMA_BASE_URL: `http://127.0.0.1:${mock.address().port}/v1`, GEMMA_MODEL: 'kela-gemma-test' });
});
after(() => { plain?.stop(); withModel?.stop(); mock?.close(); });

test('public course data never contains answers, explanations or keys', async () => {
  for (const id of [1, 2, 3]) {
    const text = await (await plain.get(`/api/courses/${id}`)).text();
    for (const forbidden of ['"answer"', 'answer_text', 'explanation_en', 'explanation_km', 'misconceptions', 'steps_km', 'steps_en', 'legacy_explanation']) {
      assert.ok(!text.includes(forbidden), `course ${id} leaks ${forbidden}`);
    }
  }
  const single = await (await plain.get('/api/lessons/1-06')).text();
  assert.ok(!single.includes('"answer"') && !single.includes('explanation'));
});

test('the public course now carries objectives and difficulty', async () => {
  const course = await (await plain.get('/api/courses/1')).json();
  assert.equal(course.objectives.length, 7);
  assert.ok(course.questions.every((q) => q.difficulty >= 1 && q.objective_ids.length >= 1));
});

test('answer checking is done on the server', async () => {
  const ok = await (await plain.post('/api/lessons/1-06/answer', { selectedAnswer: 1 })).json();
  assert.equal(ok.correct, true);
  assert.match(ok.explanation_km, /70 000/);
  assert.match(ok.explanation, /70 000/);
  const bad = await (await plain.post('/api/lessons/1-06/answer', { selectedAnswer: 0 })).json();
  assert.deepEqual([bad.correct, bad.explanation, bad.explanation_km], [false, null, null]);
  assert.equal((await plain.post('/api/lessons/1-06/answer', { selectedAnswer: 'B' })).status, 200);
  assert.equal((await plain.post('/api/lessons/1-06/answer', { selectedAnswer: 7 })).status, 400);
  assert.equal((await plain.post('/api/lessons/9-99/answer', { selectedAnswer: 0 })).status, 404);
});

test('source, secrets, answer keys and data files are not downloadable', async () => {
  for (const p of ['/server.js', '/copy/server.js', '/package.json', '/.env', '/.env.example', '/README.md', '/data/lesson_1.json',
    '/curriculum/answer_keys/lesson_1.json', '/curriculum/content/lesson_1.json', '/lib/tutor.js', '/finetune/README.md', '/node_modules/express/package.json',
    '/..%2fserver.js', '/%2e%2e/server.js', '/curriculum/../server.js']) {
    const res = await plain.get(p);
    assert.equal(res.status, 404, `${p} was served (status ${res.status})`);
  }
});

test('the front-end files are still served', async () => {
  for (const p of ['/', '/index.html', '/app.js', '/styles.css']) assert.equal((await plain.get(p)).status, 200, p);
});

test('tutor endpoint answers from the curriculum when no model is configured', async () => {
  const res = await plain.post('/api/tutor', { mode: 'hint', questionId: '1-30', hintLevel: 2 });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.source, 'curriculum');
  assert.deepEqual(body.cards, ['rounding.rule']);
});

test('tutor endpoint rejects malformed requests with 4xx, not 5xx', async () => {
  for (const body of [{}, { mode: 'hint' }, { mode: 'chat', message: '' }, { mode: 'explain_wrong', questionId: '1-30', selectedAnswer: 1 }, { mode: 'chat', message: 'hi', history: 'x' }]) {
    const res = await plain.post('/api/tutor', body);
    assert.ok(res.status >= 400 && res.status < 500, `${JSON.stringify(body)} -> ${res.status}`);
  }
});

test('with a model: hint prompt carries retrieved notes but no key; a leaky reply is blocked', async () => {
  received.length = 0;
  mockReply = 'Look at the hundreds digit, it is 9. So the answer is 38 000.';
  const body = await (await withModel.post('/api/tutor', { mode: 'hint', questionId: '1-30', hintLevel: 1 })).json();
  assert.equal(body.guard, 'answer_leak_blocked');
  assert.ok(!/38 ?000/.test(body.reply));
  const sent = JSON.stringify(received[0]);
  assert.match(sent, /Lesson note 1/);
  assert.ok(!/Verified solution|Correct option/.test(sent));
  assert.equal(received[0].model, 'kela-gemma-test');
});

test('with a model: explain_wrong sends the verified solution and returns the model text', async () => {
  received.length = 0;
  mockReply = 'ជិតហើយ! សូមមើលលេខនៅខ្ទង់រយ។ តើវាធំជាង 5 ដែរឬទេ?';
  const body = await (await withModel.post('/api/tutor', { mode: 'explain_wrong', questionId: '1-30', selectedAnswer: 0 })).json();
  assert.equal(body.source, 'model');
  assert.match(body.reply, /ខ្ទង់រយ/);
  assert.match(JSON.stringify(received[0]), /Correct option: B\) 38 000/);
});

test('mistake explanations come from the tutor model (not Gemini) and Gemini can be switched off', async () => {
  const gem = await startServer({ GEMINI_API_KEY: 'would-be-secret', GEMINI_DISABLED: '1', TUTOR_BACKEND: 'openai-compatible', GEMMA_BASE_URL: `http://127.0.0.1:${mock.address().port}/v1`, GEMMA_MODEL: 'kela-gemma-test' });
  try {
    mockReply = 'តោះមើលខ្ទង់ពាន់ជាមួយគ្នា។ តើលេខនៅខ្ទង់ពាន់ជាអ្វី?';
    received.length = 0;
    const q = await (await gem.get('/api/lessons/1-05')).json();
    // find a wrong option via the grading endpoint
    let wrongIdx = null;
    for (let i = 0; i < q.options.length; i++) { const r = await (await gem.post('/api/lessons/1-05/answer', { selectedAnswer: i })).json(); if (!r.correct) { wrongIdx = i; break; } }
    assert.notEqual(wrongIdx, null);
    const res = await gem.post('/api/lessons/1-05/explanation', { selectedAnswer: wrongIdx });
    assert.equal(res.status, 200);
    const j = await res.json();
    assert.equal(j.source, 'model');
    assert.match(j.explanation, /ខ្ទង់ពាន់/);
    assert.equal(received.length, 1, 'exactly one call, to the local model');
    // voice endpoints must not try Gemini either
    const tts = await gem.post('/api/tts', { text: 'hello' });
    assert.equal(tts.status, 503);
  } finally { gem.stop(); }
});

test('explanations without any model or key fall back to curated text instead of failing', async () => {
  const q = await (await plain.get('/api/lessons/1-05')).json();
  let wrongIdx = null;
  for (let i = 0; i < q.options.length; i++) { const r = await (await plain.post('/api/lessons/1-05/answer', { selectedAnswer: i })).json(); if (!r.correct) { wrongIdx = i; break; } }
  const res = await plain.post('/api/lessons/1-05/explanation', { selectedAnswer: wrongIdx });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.source, 'curriculum');
  assert.ok(j.explanation.length > 10);
});
