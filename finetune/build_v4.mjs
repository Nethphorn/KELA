#!/usr/bin/env node
// Final tutor dataset (v4) = earlier verified examples (data/improved_v3) re-rendered with the prompt the server sends
// TODAY + the everyday-conversation set (data/everyday, weighted x3).
//
//   node finetune/build_everyday.mjs && node finetune/build_v4.mjs     # -> finetune/data/improved_v4/{train,valid}.jsonl
//
// Re-rendering: improved_v3 was built with an older system prompt (no KELA identity) and an older "Mode: general"
// line. Training on those would teach a prompt the app no longer sends, so both are replaced with the current text
// from lib/tutor-prompt.js. Replies (the trained part) are unchanged.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SYSTEM_PROMPT, buildTutorPrompt } from '../lib/tutor-prompt.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const D = path.join(root, 'finetune/data');
const read = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const GENERAL_NOW = buildTutorPrompt({ mode: 'general', message: 'x', lang: 'km' }).messages.at(-1).content.split('\n\n')[0];
const OLD_GENERAL = /^Mode: general\.[^\n]*/;

function rerender(ex) {
  const messages = ex.messages.map((m, i) => {
    if (i === 0 && m.role === 'system') return { ...m, content: SYSTEM_PROMPT };
    if (m.role === 'user' && OLD_GENERAL.test(m.content)) return { ...m, content: m.content.replace(OLD_GENERAL, GENERAL_NOW) };
    return m;
  });
  return { messages };
}

// stable pseudo-random sample, balanced across modes so the replay keeps every skill
function sample(rows, n, seed) {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const byMode = {};
  for (const r of rows) (byMode[r.messages.at(-2).content.split('.')[0]] ||= []).push(r);
  const modes = Object.values(byMode);
  const out = [];
  for (const group of modes) {
    const g = [...group].sort(() => rnd() - 0.5);
    out.push(...g.slice(0, Math.round((n * group.length) / rows.length)));
  }
  return out;
}

const args = process.argv.slice(2);
const replay = Number(args[args.indexOf('--replay') + 1]) || 1200;
const v3train = read(path.join(D, 'improved_v3/train.jsonl')).map(rerender);
const v3valid = read(path.join(D, 'improved_v3/valid.jsonl')).map(rerender);
const evTrain = read(path.join(D, 'everyday/train.jsonl'));
const evValid = read(path.join(D, 'everyday/valid.jsonl'));

const train = [...sample(v3train, replay, 7), ...evTrain, ...evTrain, ...evTrain];
const valid = [...sample(v3valid, 100, 11), ...evValid];
// shuffle so new and replay examples interleave
let s = 99; const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
train.sort(() => rnd() - 0.5);

const out = path.join(D, 'improved_v4');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'train.jsonl'), train.map((r) => JSON.stringify(r)).join('\n') + '\n');
fs.writeFileSync(path.join(out, 'valid.jsonl'), valid.map((r) => JSON.stringify(r)).join('\n') + '\n');
const stale = [...train, ...valid].filter((r) => r.messages[0].content !== SYSTEM_PROMPT || OLD_GENERAL.test(r.messages.at(-2).content) && !r.messages.at(-2).content.startsWith(GENERAL_NOW)).length;
console.log(`train ${train.length} (replay ${train.length - 3 * evTrain.length} + everyday ${evTrain.length} x3), valid ${valid.length}; stale prompts: ${stale}`);
