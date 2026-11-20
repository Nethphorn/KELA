#!/usr/bin/env node
// Phase 1 validator: questions, answer keys, explanations, objectives, knowledge cards.
//
//   node scripts/validate-curriculum.mjs            # print findings, exit 1 on errors
//   node scripts/validate-curriculum.mjs --report   # also write curriculum/VALIDATION_REPORT.md
//
// The key idea: every answer is re-derived from the question text by lib/solver.js (which never
// reads the answer key) and compared with the key. A wrong key, a duplicated correct option, or an
// explanation that disagrees with the key shows up here instead of in front of a child.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSchema } from '../lib/schema.js';
import { solve } from '../lib/solver.js';
import { difficultyOf, DIFFICULTY_BASIS } from '../lib/difficulty.js';
import { extractNumbers, normalizeOption } from '../lib/numbers.js';
import { hasKhmer, khmerLetterRatio } from '../lib/khmer.js';
import { containsAnswer } from './build-curriculum.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

export function validateCurriculum({ dir = path.join(root, 'curriculum') } = {}) {
  const errors = [];
  const warnings = [];
  const infos = [];
  const stats = { lessons: [], checks: 0 };
  const E = (where, msg) => errors.push(`${where}: ${msg}`);
  const W = (where, msg) => warnings.push(`${where}: ${msg}`);
  const check = (cond, where, msg) => { stats.checks += 1; if (!cond) E(where, msg); return cond; };

  const schemas = {
    lesson: readJson(path.join(dir, 'schema/lesson.schema.json')),
    key: readJson(path.join(dir, 'schema/answer_key.schema.json')),
    concepts: readJson(path.join(dir, 'schema/concepts.schema.json')),
  };
  const contentDir = path.join(dir, 'content');
  const files = fs.readdirSync(contentDir).filter((f) => /^lesson_\d+\.json$/.test(f)).sort();
  const allQuestions = []; // { q, key, lessonId }
  const questionIds = new Set();

  for (const file of files) {
    const n = Number(file.match(/\d+/)[0]);
    const where = `lesson_${n}`;
    const lesson = readJson(path.join(contentDir, file));
    const keyFile = path.join(dir, 'answer_keys', file);
    if (!check(fs.existsSync(keyFile), where, `missing answer key file answer_keys/${file}`)) continue;
    const keyDoc = readJson(keyFile);

    for (const e of validateSchema(schemas.lesson, lesson)) E(where, `schema: ${e}`);
    for (const e of validateSchema(schemas.key, keyDoc)) E(`${where} (answer key)`, `schema: ${e}`);
    check(lesson.id === n, where, `id ${lesson.id} does not match file name`);
    check(keyDoc.lesson_id === n, where, `answer key lesson_id ${keyDoc.lesson_id} does not match`);
    check(lesson.questions_per_session <= lesson.questions.length, where, `questions_per_session (${lesson.questions_per_session}) exceeds question count (${lesson.questions.length})`);

    const keys = new Map(keyDoc.keys.map((k) => [k.id, k]));
    check(keys.size === keyDoc.keys.length, where, 'duplicate ids in answer keys');
    const ids = lesson.questions.map((q) => q.id);
    check(new Set(ids).size === ids.length, where, 'duplicate question ids');
    for (const id of keys.keys()) check(ids.includes(id), where, `answer key ${id} has no question (orphan)`);

    const objectives = new Map(lesson.objectives.map((o) => [o.id, o]));
    check(objectives.size === lesson.objectives.length, where, 'duplicate objective ids');
    for (const o of lesson.objectives) check(o.id.startsWith(`LO${n}.`), where, `objective ${o.id} should start with LO${n}.`);
    const sectionIds = new Set((lesson.sections || []).map((s) => s.id));
    const seenPrompts = new Map();
    const byTopic = {}; const byObjective = {}; const byDifficulty = { 1: 0, 2: 0, 3: 0 }; const answerPos = {};
    const reviewQueue = []; const bookChecks = [];
    const rounding = keyDoc.reference_tables?.rounding_table_p6_ex2;

    for (const q of lesson.questions) {
      const w = q.id;
      const key = keys.get(q.id);
      if (!check(key, w, 'no answer key for this question')) continue;
      allQuestions.push({ q, key, lessonId: n });
      questionIds.add(q.id);

      check(q.lesson_id === n && q.id.startsWith(`${n}-`), w, `id/lesson_id do not match lesson ${n}`);
      if (q.section_id) check(sectionIds.has(q.section_id), w, `unknown section ${q.section_id}`);
      for (const oid of q.objective_ids) {
        const o = objectives.get(oid);
        if (check(o, w, `unknown objective ${oid}`)) check(o.topics.includes(q.topic), w, `topic "${q.topic}" is not covered by objective ${oid}`);
        byObjective[oid] = (byObjective[oid] || 0) + 1;
      }
      byTopic[q.topic] = (byTopic[q.topic] || 0) + 1;
      byDifficulty[q.difficulty] = (byDifficulty[q.difficulty] || 0) + 1;
      answerPos[key.answer] = (answerPos[key.answer] || 0) + 1;

      // --- options & key -------------------------------------------------
      const norm = q.options.map(normalizeOption);
      check(new Set(norm).size === norm.length, w, 'two options are the same once spacing/digits are normalised');
      check(key.answer < q.options.length, w, `answer index ${key.answer} is outside the ${q.options.length} options`);
      check(q.options[key.answer] === key.answer_text, w, `answer_text "${key.answer_text}" differs from options[${key.answer}] "${q.options[key.answer]}"`);

      // --- independent recomputation -------------------------------------
      const solved = solve(q);
      if (!solved) {
        W(w, `no solver recognises "${q.prompt_en}" - answer NOT independently verified`);
      } else {
        if (check(solved.answer !== null, w, `pattern is inconsistent (${JSON.stringify(solved.problem.cells)})`)) {
          const matches = norm.filter((o) => o === normalizeOption(solved.answer)).length;
          check(matches === 1, w, `the computed answer "${solved.answer}" matches ${matches} options (need exactly 1)`);
          check(normalizeOption(solved.answer) === normalizeOption(key.answer_text), w, `KEY IS WRONG? computed "${solved.answer}" but key says "${key.answer_text}"`);
        }
        if (solved.type === 'read_number' && solved.problem.fromKm !== undefined && solved.problem.fromEn !== undefined) {
          check(solved.problem.fromKm === solved.problem.fromEn, w, `Khmer number words in "visual" = ${solved.problem.fromKm} but the English words = ${solved.problem.fromEn}`);
        }
        if (q.difficulty_basis === DIFFICULTY_BASIS) {
          check(q.difficulty === difficultyOf(solved), w, `difficulty ${q.difficulty} differs from rubric (${difficultyOf(solved)}); use difficulty_overrides in lesson_meta.json`);
        }
        if (solved.type === 'rounding' && rounding) {
          const row = rounding[q.prompt_en.match(/Round ([\d ]+) to/)?.[1]];
          if (row) check(row[solved.problem.place.en_target === 'ten-thousand' ? 'ten-thousands' : `${solved.problem.place.en_target}s`] === key.answer_text, w, 'disagrees with the textbook rounding table');
        }
      }

      // --- text quality ----------------------------------------------------
      check(hasKhmer(q.prompt_km), w, 'prompt_km has no Khmer text');
      check(hasKhmer(q.tts_text), w, 'tts_text has no Khmer text');
      if (lesson.status === 'published' && q.tts_text !== q.prompt_km) W(w, 'tts_text differs from prompt_km');
      const enNums = extractNumbers(q.prompt_en); const kmNums = extractNumbers(q.prompt_km);
      if (enNums.length && kmNums.length) {
        check(enNums.every((x) => kmNums.includes(x)), w, `numbers in prompt_en (${enNums}) are not all in prompt_km (${kmNums})`);
      }
      const dupKey = `${q.prompt_en}|${q.visual}`;
      if (seenPrompts.has(dupKey)) E(w, `duplicate of ${seenPrompts.get(dupKey)}`); else seenPrompts.set(dupKey, q.id);

      // --- explanations ----------------------------------------------------
      check(containsAnswer(key.explanation_en, key.answer_text), w, `explanation_en does not state the answer "${key.answer_text}"`);
      check(containsAnswer(key.explanation_km, key.answer_text), w, `explanation_km does not state the answer "${key.answer_text}"`);
      check(khmerLetterRatio(key.explanation_km) >= 0.9, w, 'explanation_km is not (almost) entirely Khmer');
      check(key.steps_km.every((s) => hasKhmer(s)), w, 'a steps_km entry has no Khmer');
      for (const idx of Object.keys(key.misconceptions || {})) {
        check(Number(idx) !== key.answer && Number(idx) < q.options.length, w, `misconception for option ${idx} which is the answer or out of range`);
      }
      if (key.explanation_km_status !== 'reviewed') reviewQueue.push(q.id);
      if (key.verify_against_book) bookChecks.push(q.id);
    }

    // --- lesson-level coverage ---------------------------------------------
    for (const o of lesson.objectives) check(byObjective[o.id] > 0, where, `objective ${o.id} has no questions`);
    for (const [topic, count] of Object.entries(byTopic)) if (count < 3) W(where, `topic "${topic}" has only ${count} question(s); aim for at least 3`);
    for (const o of lesson.objectives) {
      const levels = new Set(lesson.questions.filter((q) => q.objective_ids.includes(o.id)).map((q) => q.difficulty));
      if ((byObjective[o.id] || 0) >= 4 && levels.size === 1) W(where, `objective ${o.id} has a single difficulty level (${[...levels]}); add easier/harder items`);
    }
    const total = lesson.questions.length;
    for (const [pos, c] of Object.entries(answerPos)) if (total >= 8 && c / total > 0.4) W(where, `${Math.round((c / total) * 100)}% of correct answers are option ${'ABCD'[pos]}; shuffle to avoid a guessing pattern`);
    if (lesson.status === 'placeholder') W(where, `placeholder lesson (${total} sample questions) - replace with the real extracted lesson`);
    if (reviewQueue.length) infos.push(`${where}: ${reviewQueue.length}/${total} Khmer explanations are auto-generated and need native-speaker review`);
    if (bookChecks.length) W(where, `wording not yet checked against the textbook: ${bookChecks.join(', ')}`);
    stats.lessons.push({ id: n, title_en: lesson.title_en, status: lesson.status, questions: total, byTopic, byDifficulty, byObjective, answerPos, reviewQueue: reviewQueue.length, bookChecks });
  }

  // --- knowledge cards -----------------------------------------------------
  const conceptsFile = path.join(dir, 'knowledge/concepts.json');
  stats.cards = 0;
  if (!check(fs.existsSync(conceptsFile), 'knowledge', 'knowledge/concepts.json is missing (run build-curriculum)')) return finish();
  const concepts = readJson(conceptsFile);
  for (const e of validateSchema(schemas.concepts, concepts)) E('knowledge', `schema: ${e}`);
  stats.cards = concepts.cards.length;
  const lessonDocs = new Map(files.map((f) => [Number(f.match(/\d+/)[0]), readJson(path.join(contentDir, f))]));
  const cardIds = new Set();
  const subjectNumbers = new Set(allQuestions.flatMap(({ q }) => extractNumbers(`${q.prompt_en} ${q.visual}`)).filter((x) => x >= 100));
  const answerTexts = new Set(allQuestions.map(({ key }) => normalizeOption(key.answer_text)).filter((a) => a.length >= 3));
  const topicsCovered = new Set();

  for (const c of concepts.cards) {
    const w = `card ${c.id}`;
    check(!cardIds.has(c.id), w, 'duplicate card id'); cardIds.add(c.id);
    const lesson = lessonDocs.get(c.lesson_id);
    if (!check(lesson, w, `unknown lesson ${c.lesson_id}`)) continue;
    for (const oid of c.objective_ids) {
      const o = lesson.objectives.find((x) => x.id === oid);
      if (check(o, w, `unknown objective ${oid}`)) check(o.topics.includes(c.topic), w, `topic "${c.topic}" not in objective ${oid}`);
    }
    topicsCovered.add(c.topic);
    check([1, 2, 3].every((l) => c.hints.some((h) => h.level === l)), w, 'needs hints for levels 1, 2 and 3');
    check(hasKhmer(c.summary_km) && c.hints.every((h) => hasKhmer(h.km)) && c.common_mistakes.every((m) => hasKhmer(m.km)), w, 'a Khmer field has no Khmer text');
    if (c.leaks_for.length) infos.push(`${w}: contains the answer to ${c.leaks_for.join(', ')} - withheld for those questions in hint mode`);
    for (const id of c.leaks_for) check(questionIds.has(id), w, `leaks_for lists unknown question ${id}`);

    const ex = c.worked_example;
    if (ex) {
      const solved = solve({ prompt_en: ex.prompt_en, visual: ex.visual });
      if (check(solved, w, `worked example "${ex.prompt_en}" is not recognised by the solver`)) {
        check(normalizeOption(solved.answer) === normalizeOption(ex.answer), w, `worked example answer "${ex.answer}" differs from computed "${solved.answer}"`);
        if (solved.type === 'read_number' && solved.problem.fromKm !== undefined) check(solved.problem.fromKm === solved.problem.fromEn, w, 'worked example: Khmer words and English words disagree');
        const subj = extractNumbers(`${ex.prompt_en} ${ex.visual}`).filter((x) => x >= 100);
        check(!subj.some((x) => subjectNumbers.has(x)), w, `worked example reuses a number from a real question (${subj.filter((x) => subjectNumbers.has(x))})`);
        check(!answerTexts.has(normalizeOption(ex.answer)), w, `worked example answer "${ex.answer}" is also the answer to a real question`);
        check(containsAnswer(ex.steps_km.join(' '), ex.answer), w, 'worked example Khmer steps do not state the answer');
      }
    }
  }
  for (const [id, lesson] of lessonDocs) {
    for (const o of lesson.objectives) for (const t of o.topics) check(topicsCovered.has(t), `lesson_${id}`, `no knowledge card covers topic "${t}"`);
  }
  return finish();

  function finish() {
    return { errors, warnings, infos, stats };
  }
}

function renderReport({ errors, warnings, infos, stats }) {
  const L = [];
  L.push('# KELA curriculum validation report', '', '_Generated by `node scripts/validate-curriculum.mjs --report`. Do not edit by hand._', '');
  L.push(`**Result: ${errors.length ? 'FAILED' : 'PASSED'}** — ${stats.checks} checks, ${errors.length} error(s), ${warnings.length} warning(s). ${stats.cards} knowledge cards.`, '');
  L.push('## Lessons', '', '| Lesson | Status | Questions | Easy / Medium / Hard | Auto-Khmer awaiting review |', '|---|---|---:|---|---:|');
  for (const l of stats.lessons) L.push(`| ${l.id} — ${l.title_en} | ${l.status} | ${l.questions} | ${l.byDifficulty[1]} / ${l.byDifficulty[2]} / ${l.byDifficulty[3]} | ${l.reviewQueue} |`);
  L.push('', '## Coverage by topic', '');
  for (const l of stats.lessons) L.push(`- **Lesson ${l.id}:** ${Object.entries(l.byTopic).map(([t, c]) => `${t} ${c}`).join(', ')}`);
  const section = (title, list) => { if (list.length) { L.push('', `## ${title}`, '', ...list.map((x) => `- ${x}`)); } };
  section('Errors', errors); section('Warnings', warnings); section('Notes', infos);
  L.push('');
  return L.join('\n');
}

function main() {
  const result = validateCurriculum();
  for (const e of result.errors) console.error(`ERROR   ${e}`);
  for (const w of result.warnings) console.warn(`warning ${w}`);
  for (const i of result.infos) console.log(`note    ${i}`);
  console.log(`\n${result.stats.checks} checks · ${result.errors.length} error(s) · ${result.warnings.length} warning(s)`);
  if (process.argv.includes('--report')) {
    fs.writeFileSync(path.join(root, 'curriculum/VALIDATION_REPORT.md'), renderReport(result));
    console.log('wrote curriculum/VALIDATION_REPORT.md');
  }
  process.exit(result.errors.length ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
