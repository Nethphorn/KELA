#!/usr/bin/env node
// Response-latency measurement against a real server process.
//   node scripts/eval-latency.mjs [--n 200] [--use-env]        (--use-env passes your .env/STT/TTS/TUTOR settings through)
// Without --use-env it starts the server with NO external model, so it measures only KELA's own overhead
// (grading, retrieval, curated reply, recommendation) on this machine. It says nothing about Gemma, STT or TTS latency:
// run it with --use-env on the target device to include those.
import { spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { percentile } from '../lib/metrics.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const n = Number(args[args.indexOf('--n') + 1]) || 200;
const useEnv = args.includes('--use-env');
const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const env = useEnv ? { ...process.env, PORT: String(port), EVENTS_FILE: 'off' } : { PATH: process.env.PATH, PORT: String(port), EVENTS_FILE: 'off' };
const child = spawn(process.execPath, useEnv ? ['--env-file-if-exists=.env', 'server.js'] : ['server.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('server did not start')), 15000); child.stdout.on('data', (d) => { if (String(d).includes('listening')) { clearTimeout(t); res(); } }); });
const base = `http://127.0.0.1:${port}`;
const json = (b) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const sid = 'latency_probe_01';
const cases = {
  'GET /api/lessons/:id': () => fetch(`${base}/api/lessons/1-05`),
  'POST /api/lessons/:id/answer': () => fetch(`${base}/api/lessons/1-05/answer`, json({ selectedAnswer: 1, studentId: sid })),
  'POST /api/tutor (hint)': () => fetch(`${base}/api/tutor`, json({ mode: 'hint', questionId: '1-05', hintLevel: 1, studentId: sid })),
  'POST /api/tutor (chat)': () => fetch(`${base}/api/tutor`, json({ mode: 'chat', message: 'How do I round a number?', studentId: sid })),
  'GET /api/recommendation': () => fetch(`${base}/api/recommendation?studentId=${sid}`),
};
const endpoints = {};
try {
  for (const [name, fn] of Object.entries(cases)) {
    const times = []; let bad = 0;
    for (let i = 0; i < n + 10; i++) { const t0 = performance.now(); const r = await fn(); await r.arrayBuffer(); const ms = performance.now() - t0; if (i >= 10) times.push(ms); if (!r.ok) bad++; }
    endpoints[name] = { n: times.length, p50: +percentile(times, 50).toFixed(1), p95: +percentile(times, 95).toFixed(1), max: +Math.max(...times).toFixed(1), non2xx: bad };
  }
} finally { child.kill(); }
const out = {
  environment: `${os.cpus()[0]?.model ?? 'cpu'} x${os.cpus().length}, Node ${process.version}, localhost`,
  mode: useEnv ? 'with configured models' : 'no external models (server overhead only)',
  note: useEnv ? 'Includes whatever LLM/STT/TTS your .env configures.' : 'Does NOT include Gemma, STT or TTS time; those depend on the model and device.',
  endpoints,
};
fs.mkdirSync(path.join(root, 'eval'), { recursive: true });
fs.writeFileSync(path.join(root, 'eval/latency.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
