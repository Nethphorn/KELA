#!/usr/bin/env node
// Measures how well the keyword retriever finds the right knowledge card.
//   node scripts/eval-retrieval.mjs [--k 2] [--min-hit 0.9] [--json]
// Use it as the trigger for adding a vector database: if hit@k on REAL logged child queries falls
// below your bar, or the card count grows past a few hundred, embeddings are worth their cost.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCurriculum } from '../lib/curriculum.js';
import { createRetriever } from '../lib/retriever.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function evaluateRetrieval({ k = 2, queriesFile = path.join(root, 'tests/fixtures/retrieval_queries.json') } = {}) {
  const { cards } = loadCurriculum();
  const { retrieve } = createRetriever(cards);
  const { queries } = JSON.parse(fs.readFileSync(queriesFile, 'utf8'));
  const rows = queries.map((item) => {
    const got = retrieve({ message: item.q, k }).results.map((r) => r.card.id);
    const ok = item.expect.length ? got.some((id) => item.expect.includes(id)) : got.length === 0;
    return { ...item, got, ok };
  });
  const rate = (rs) => (rs.length ? rs.filter((r) => r.ok).length / rs.length : null);
  const on = rows.filter((r) => r.expect.length && !r.hard);
  const off = rows.filter((r) => !r.expect.length && !r.hard);
  const hard = rows.filter((r) => r.hard);
  return { k, rows, hitRate: rate(on), offTopicRejected: rate(off), hardPassed: rate(hard), counts: { on: on.length, off: off.length, hard: hard.length } };
}

function main() {
  const arg = (name, d) => { const i = process.argv.indexOf(name); return i > -1 ? Number(process.argv[i + 1]) : d; };
  const r = evaluateRetrieval({ k: arg('--k', 2) });
  const pct = (x) => (x === null ? 'n/a' : `${(x * 100).toFixed(0)}%`);
  console.log(`hit@${r.k} on-topic queries : ${pct(r.hitRate)} (${r.counts.on})`);
  console.log(`off-topic correctly empty : ${pct(r.offTopicRejected)} (${r.counts.off})`);
  console.log(`hard paraphrases          : ${pct(r.hardPassed)} (${r.counts.hard})  <- these motivate a vector DB`);
  for (const row of r.rows.filter((x) => !x.ok)) console.log(`${row.hard ? 'hard-miss' : 'MISS'}  "${row.q}"  expected ${JSON.stringify(row.expect)} got ${JSON.stringify(row.got)}`);
  const minHit = arg('--min-hit', 0.9);
  if (r.hitRate < minHit || r.offTopicRejected < 1) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
