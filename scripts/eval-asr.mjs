#!/usr/bin/env node
// Measure speech recognition on REAL recordings of children (or adults reading the script).
//   node scripts/eval-asr.mjs eval/asr/manifest.csv [--providers local,gemini] [--out eval/asr/results.json]
// manifest.csv columns:  audio_path,reference_text,speaker_id,kind        (kind: answer | question)
//   answer rows may add option_index and options (JSON array) to also score spoken-answer matching.
// Reports CER overall and by kind, option-match accuracy, and latency p50/p95. No recordings => nothing to report.
import fs from 'node:fs';
import path from 'node:path';
import { createSpeech, matchSpokenOption } from '../lib/speech.js';
import { cer, percentile, wilson } from '../lib/metrics.js';

function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some(Boolean));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}

const args = process.argv.slice(2);
const manifest = args.find((a) => !a.startsWith('--'));
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : null; };
if (!manifest || !fs.existsSync(manifest)) {
  console.error('Usage: node scripts/eval-asr.mjs <manifest.csv> [--providers local,gemini] [--out results.json]\nSee docs/SPEECH_MODELS.md for how to record the evaluation set. No manifest found.');
  process.exit(2);
}
const env = { ...process.env, STT_PROVIDERS: opt('providers') || process.env.STT_PROVIDERS || 'local' };
const rows = parseCsv(fs.readFileSync(manifest, 'utf8'));
const base = path.dirname(manifest);
const results = [];
for (const providers of env.STT_PROVIDERS.split(',')) {
  const speech = createSpeech({ env: { ...env, STT_PROVIDERS: providers }, geminiGenerate: null });
  for (const r of rows) {
    const file = path.resolve(base, r.audio_path);
    const ext = path.extname(file).slice(1) || 'wav';
    const t0 = performance.now();
    let hyp = ''; let err = null;
    try { hyp = (await speech.transcribe({ buffer: fs.readFileSync(file), mimeType: `audio/${ext}` })).text; } catch (e) { err = e.message; }
    const row = { provider: providers, audio: r.audio_path, kind: r.kind || 'answer', speaker: r.speaker_id, ref: r.reference_text, hyp, cer: err ? 1 : cer(r.reference_text, hyp), ms: Math.round(performance.now() - t0), error: err };
    if (r.options && r.option_index !== '') {
      const options = JSON.parse(r.options);
      row.option_ok = matchSpokenOption(hyp, options) === Number(r.option_index);
    }
    results.push(row);
  }
}
const summary = {};
for (const p of new Set(results.map((r) => r.provider))) {
  const rs = results.filter((r) => r.provider === p);
  const opts = rs.filter((r) => 'option_ok' in r);
  const ok = opts.filter((r) => r.option_ok).length;
  summary[p] = {
    n: rs.length, speakers: new Set(rs.map((r) => r.speaker)).size,
    cer_mean: +(rs.reduce((a, r) => a + r.cer, 0) / rs.length).toFixed(4),
    cer_median: +percentile(rs.map((r) => r.cer), 50).toFixed(4),
    option_match: opts.length ? { correct: ok, n: opts.length, rate: +(ok / opts.length).toFixed(3), wilson95: wilson(ok, opts.length).map((v) => +v.toFixed(3)) } : null,
    latency_ms: { p50: percentile(rs.map((r) => r.ms), 50), p95: percentile(rs.map((r) => r.ms), 95) },
    errors: rs.filter((r) => r.error).length,
  };
}
console.log(JSON.stringify(summary, null, 2));
const out = opt('out');
if (out) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify({ summary, results }, null, 2)); }
