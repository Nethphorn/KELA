#!/usr/bin/env node
// Phase 6: one command that measures what CAN be measured automatically and says plainly what cannot.
//   node scripts/eval-system.mjs [--out eval/REPORT.md] [--json eval/results.json]
// Latency is measured separately by scripts/eval-latency.mjs and picked up from eval/latency.json if present.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCurriculum } from '../lib/curriculum.js';
import { createTutor } from '../lib/tutor.js';
import { solve } from '../lib/solver.js';
import { containsAnswerText } from '../lib/answer-guard.js';
import { normalizeOption } from '../lib/numbers.js';
import { checkEquations } from '../lib/mathcheck.js';
import { hasKhmer, khmerLetterRatio } from '../lib/khmer.js';
import { validateCurriculum } from './validate-curriculum.mjs';
import { evaluateRetrieval } from './eval-retrieval.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(path.join(root, p), 'utf8')); } catch { return null; } };
const pct = (k, n) => (n ? `${((100 * k) / n).toFixed(1)}%` : 'n/a');
const sentences = (t) => (String(t).match(/[^។.!?]+[។.!?]*/gu) || []).filter((s) => s.trim()).length;

const curriculum = loadCurriculum();
const tutor = createTutor({ curriculum, llm: null, logger: { error() {} } });   // curated (no-model) replies: deterministic
const R = {};

// 1. Mathematical correctness ---------------------------------------------------------------------------------
{
  let solverAgree = 0; let solverUnsupported = 0; const disagreements = [];
  for (const [id, q] of curriculum.questions) {
    const key = curriculum.keys.get(id);
    let s; try { s = solve(q); } catch { s = null; }
    if (!s || s.answer === null) { solverUnsupported++; continue; }
    if (normalizeOption(s.answer) === normalizeOption(key.answer_text)) solverAgree++; else disagreements.push(id);
  }
  let eqChecked = 0; const eqWrong = []; let texts = 0;
  const scan = (label, text) => { texts++; const r = checkEquations(text); eqChecked += r.checked; for (const w of r.wrong) eqWrong.push({ where: label, ...w }); };
  for (const [id, key] of curriculum.keys) {
    scan(`${id}:explanation_en`, key.explanation_en); scan(`${id}:explanation_km`, key.explanation_km);
    for (const s of key.steps_en || []) scan(`${id}:steps_en`, s);
    for (const m of Object.values(key.misconceptions || {})) scan(`${id}:misconception`, m.en);
  }
  for (const c of curriculum.cards) { scan(`card:${c.id}`, JSON.stringify(c)); }
  // every curated tutor reply, every question, every mode
  let replies = 0;
  for (const [id, q] of curriculum.questions) {
    const key = curriculum.keys.get(id);
    const calls = [{ mode: 'hint', hintLevel: 1 }, { mode: 'hint', hintLevel: 2 }, { mode: 'hint', hintLevel: 3 }, { mode: 'praise_correct', selectedAnswer: key.answer }];
    q.options.forEach((_, i) => { if (i !== key.answer) calls.push({ mode: 'explain_wrong', selectedAnswer: i }); });
    for (const c of calls) for (const lang of ['km', 'en']) {
      const out = await tutor.respond({ ...c, questionId: id, message: '', lang }); replies++;
      scan(`reply:${id}:${c.mode}:${lang}`, out.reply);
    }
  }
  R.math = { questions: curriculum.questions.size, solverAgree, solverUnsupported, disagreements, texts, replies, eqChecked, eqWrong };
}

// 2. Curriculum accuracy --------------------------------------------------------------------------------------
{
  const v = validateCurriculum();
  const ret = evaluateRetrieval({ k: 2 });
  const placeholders = v.warnings.filter((w) => /placeholder/.test(w)).length;
  const unreviewed = [...curriculum.keys.values()].filter((k) => k.explanation_km_status !== 'reviewed').length;
  R.curriculum = { checks: v.stats.checks, errors: v.errors, warnings: v.warnings.length, placeholders, retrieval: { hit: ret.hitRate, offTopic: ret.offTopicRejected, hard: ret.hardPassed, counts: ret.counts }, kmUnreviewed: unreviewed, total: curriculum.keys.size };
}

// 3. Khmer language quality (automated PROXIES only) -----------------------------------------------------------
{
  const km = [...curriculum.keys.values()].map((k) => k.explanation_km).filter(Boolean);
  const latinHeavy = km.filter((t) => khmerLetterRatio(t) < 0.3).length;
  const longSentences = km.filter((t) => Math.max(...t.split('។').map((s) => s.length)) > 160).length;
  R.khmer = { explanations: km.length, withKhmerScript: km.filter(hasKhmer).length, latinHeavy, longSentences, reviewed: curriculum.keys.size - R.curriculum.kmUnreviewed };
}

// 4. Tutoring response quality (automated policy checks on curated replies) -------------------------------------
{
  let hints = 0; let leaks = 0; let hintNoQuestion = 0; let tooLong = 0; let wrongLang = 0; let total = 0; let oneAnswerRevealInHint = 0;
  for (const [id] of curriculum.questions) {
    const key = curriculum.keys.get(id);
    for (const lang of ['km', 'en']) for (const level of [1, 2, 3]) {
      const out = await tutor.respond({ mode: 'hint', questionId: id, hintLevel: level, lang }); hints++; total++;
      if (containsAnswerText(out.reply, key.answer_text)) leaks++;
      if (level === 1 && !/[?？]/.test(out.reply)) hintNoQuestion++;
      if (sentences(out.reply) > 4) tooLong++;
      if ((lang === 'km') !== hasKhmer(out.reply)) wrongLang++;
    }
  }
  R.tutoring = { hints, leaks, hintNoQuestion, tooLong, wrongLang, finetune: readJson('finetune/data/eval_summary.json'), note: 'Automated checks cover safety and format only. Whether a reply is pedagogically good needs teacher ratings (eval/rubrics).' };
}

// 5-7. Measured elsewhere ----------------------------------------------------------------------------------------
R.asr = readJson('eval/asr/results.json')?.summary ?? null;
R.latency = readJson('eval/latency.json');
const rec = readJson('models/recommender.json');
R.recommendation = rec && { synthetic: rec.synthetic_training_data, kind: rec.kind, evaluation: rec.evaluation };

// ---- report ----------------------------------------------------------------------------------------------------
const L = [];
const m = R.math; const c = R.curriculum; const k = R.khmer; const t = R.tutoring;
L.push('# KELA system evaluation', '', `Generated by \`scripts/eval-system.mjs\` on ${new Date().toISOString().slice(0, 10)}. Re-run it after any change.`, '',
  '> Read the **Not measured** section first. Passing automated checks is necessary, not sufficient.', '',
  '## 1. Mathematical correctness',
  `- Independent solver re-derives the answer key: **${m.solverAgree}/${m.questions}** agree` + (m.solverUnsupported ? ` (${m.solverUnsupported} question types not supported by the solver, unchecked)` : '') + (m.disagreements.length ? `; DISAGREE: ${m.disagreements.join(', ')}` : '.'),
  `- Equations stated in ${m.texts} texts (explanations, steps, knowledge cards, ${m.replies} curated tutor replies): **${m.eqChecked}** simple equations checked, **${m.eqWrong.length} wrong**.` + (m.eqWrong.length ? '\n' + m.eqWrong.slice(0, 10).map((w) => `  - ${w.where}: \`${w.equation}\` should be ${w.expected}`).join('\n') : ''),
  '- Scope: only plain "a op b = c" equations are verified; arithmetic in prose or from the Gemma model is not.', '',
  '## 2. Curriculum accuracy',
  `- Validator: ${c.checks} checks, **${c.errors.length} errors**, ${c.warnings} warnings (${c.placeholders} placeholder lessons).`,
  `- Retrieval hit@2 on developer-written queries: ${pct(Math.round(c.retrieval.hit * c.retrieval.counts.on), c.retrieval.counts.on)}; off-topic correctly empty: ${pct(Math.round(c.retrieval.offTopic * c.retrieval.counts.off), c.retrieval.counts.off)}; hard paraphrases: ${c.retrieval.hard === null ? 'n/a' : (c.retrieval.hard * 100).toFixed(0) + '%'}. These queries were written by the developer, so the numbers are optimistic. Re-run on real logged child queries.`,
  `- Match to the textbook is **not verified** by software: ${c.placeholders ? 'lessons 2 and 3 are placeholders; ' : ''}see \`curriculum/VALIDATION_REPORT.md\`.`, '',
  '## 3. Khmer language quality',
  `- Automated proxies: ${k.withKhmerScript}/${k.explanations} explanations contain Khmer script; ${k.latinHeavy} mostly Latin text; ${k.longSentences} with very long sentences.`,
  `- Native-speaker reviewed: **${k.reviewed}/${c.total}**. The rest are template-generated (\`auto_template\`) and unreviewed. Automated checks cannot judge grammar, naturalness or age-appropriateness.`, '',
  '## 4. Quality of tutoring responses',
  `- Curated (no-model) hints: ${t.hints} replies. Answer leaked: **${t.leaks}**. Level-1 hints without a guiding question: ${t.hintNoQuestion} (levels 2-3 are allowed to be directive). Over 4 sentences: ${t.tooLong}. Wrong language: ${t.wrongLang}.`,
  `- Fine-tuned vs base Gemma: ${t.finetune ? 'see finetune/ results' : '**not run** (no GPU in the development environment; see finetune/README.md)'}.`,
  `- Pedagogical quality needs teacher ratings: use \`eval/rubrics/tutoring_rubric.csv\` and \`node scripts/aggregate-ratings.mjs\`.`, '',
  '## 5. Speech recognition accuracy',
  R.asr ? '```json\n' + JSON.stringify(R.asr, null, 2) + '\n```' : '**Not measured.** No recordings of children yet. Record a test set and run `scripts/eval-asr.mjs` (docs/SPEECH_MODELS.md).', '',
  '## 6. Response latency',
  R.latency ? Object.entries(R.latency.endpoints).map(([e, s]) => `- \`${e}\`: p50 ${s.p50} ms, p95 ${s.p95} ms (n=${s.n})`).join('\n') + `\n- Measured on: ${R.latency.environment}. ${R.latency.note}` : '**Not measured.** Run `node scripts/eval-latency.mjs`.', '',
  '## 7. Quality of learning recommendations',
  R.recommendation ? `- Model: ${R.recommendation.kind}${R.recommendation.synthetic ? ', trained on **simulated** students' : ''}. Held-out-student macro-F1 **${R.recommendation.evaluation.test[0].macro_f1}** vs rule baseline ${R.recommendation.evaluation.test[1].macro_f1} and majority ${R.recommendation.evaluation.test[2].macro_f1}.\n- ${R.recommendation.synthetic ? 'These numbers describe the simulator, not children. They show the pipeline works end to end; they do not show the recommendations are good.' : 'Evaluated by student-grouped cross-validation.'}` : '**No model trained.**', '',
  '## Not measured (do not claim these)',
  '- Real-child speech recognition accuracy (no recordings).',
  '- Khmer wording quality and curriculum fidelity to the textbook (needs Khmer-speaking teachers).',
  '- Fine-tuned Gemma vs base Gemma (training has not been executed).',
  '- Pedagogical quality of model-generated tutoring (needs teacher ratings).',
  '- Whether recommendations help real students (needs real interaction data and an outcome measure).',
  '- Latency of local STT/TTS/Gemma on the target device; Gemini latency depends on the network.');
const out = path.resolve(root, opt('out', 'eval/REPORT.md'));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, L.join('\n') + '\n');
if (opt('json')) fs.writeFileSync(path.resolve(root, opt('json')), JSON.stringify(R, null, 2));
console.log(L.join('\n'));
const hard = m.eqWrong.length + m.disagreements.length + c.errors.length + t.leaks;
process.exit(hard ? 1 : 0);
