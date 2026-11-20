#!/usr/bin/env node
// Smoke-test the model KELA is configured to use, with real tutor prompts (loads .env if present).
//   node --env-file-if-exists=.env scripts/check-tutor-model.mjs [--n 6]
// Prints each reply, latency, and automatic flags: answer leaked in a hint, wrong language, too long, empty.
// Passing this is a sanity check, not a quality evaluation: have a Khmer-speaking teacher read the replies.
import { loadCurriculum } from '../lib/curriculum.js';
import { createLlm } from '../lib/llm.js';
import { createTutor } from '../lib/tutor.js';
import { containsAnswerText } from '../lib/answer-guard.js';
import { hasKhmer } from '../lib/khmer.js';

export async function runChecks({ llm, curriculum = loadCurriculum(), n = 6, log = console.log } = {}) {
  const logger = { error: (...a) => log('  (tutor fell back to curated text:', ...a, ')') };
  const tutor = createTutor({ curriculum, llm, logger });
  const ids = [...curriculum.questions.keys()].filter((_, i) => i % Math.max(1, Math.floor(curriculum.questions.size / n)) === 0).slice(0, n);
  const results = [];
  for (const id of ids) {
    const key = curriculum.keys.get(id);
    const wrong = [...curriculum.questions.get(id).options.keys()].find((i) => i !== key.answer);
    for (const lang of ['km', 'en']) {
      for (const [label, call] of [['hint', { mode: 'hint', hintLevel: 1 }], ['explain_wrong', { mode: 'explain_wrong', selectedAnswer: wrong }], ['praise', { mode: 'praise_correct', selectedAnswer: key.answer }]]) {
        const t0 = performance.now();
        const out = await tutor.respond({ ...call, questionId: id, lang });
        const ms = Math.round(performance.now() - t0);
        const flags = [];
        if (out.source !== 'model') flags.push(`NOT FROM MODEL (${out.guard || out.source})`);
        if (label === 'hint' && containsAnswerText(out.reply, key.answer_text)) flags.push('LEAKS ANSWER');
        if ((lang === 'km') !== hasKhmer(out.reply)) flags.push('WRONG LANGUAGE');
        if (out.reply.length > 600) flags.push('TOO LONG');
        results.push({ id, lang, label, ms, source: out.source, flags, reply: out.reply });
        log(`\n[${id} ${lang} ${label}] ${ms} ms ${flags.length ? '⚠ ' + flags.join(', ') : 'ok'}\n${out.reply}`);
      }
    }
  }
  const fromModel = results.filter((r) => r.source === 'model').length;
  const bad = results.filter((r) => r.flags.some((f) => !f.startsWith('NOT FROM')));
  log(`\n${results.length} replies, ${fromModel} from the model, ${bad.length} with problems. median latency ${[...results.map((r) => r.ms)].sort((a, b) => a - b)[Math.floor(results.length / 2)]} ms`);
  return { results, fromModel, problems: bad.length };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const llm = createLlm(process.env);
  if (!llm) { console.error('No model configured. Set TUTOR_BACKEND=openai-compatible, GEMMA_BASE_URL and GEMMA_MODEL (see docs/LOCAL_GEMMA.md).'); process.exit(2); }
  console.log(`Testing ${llm.name}`);
  const i = process.argv.indexOf('--n');
  const r = await runChecks({ llm, n: i >= 0 ? Number(process.argv[i + 1]) : 6 });
  process.exit(r.fromModel === 0 || r.problems ? 1 : 0);
}
