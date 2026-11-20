#!/usr/bin/env node
// Phase 1 build: legacy data/lesson_N.json  ->  curriculum/content/ (public) + curriculum/answer_keys/ (backend only)
//
//   node scripts/build-curriculum.mjs            # write curriculum/
//   node scripts/build-curriculum.mjs --check    # exit 1 if curriculum/ is out of date (CI)
//
// Safe to re-run: anything a human marked explanation_km_status = "reviewed" is never overwritten.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { solve } from '../lib/solver.js';
import { explain, diagnose } from '../lib/explain.js';
import { difficultyOf, DIFFICULTY_BASIS } from '../lib/difficulty.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const stable = (obj) => `${JSON.stringify(obj, null, 2)}\n`;
const pickDefined = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));

export function containsAnswer(text, answerText) {
  const squash = (s) => String(s).replace(/\s+/g, '');
  const raw = squash(answerText);
  const a = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Only guard digit boundaries when the answer itself starts/ends with a digit ("3 000" must not match inside "93 000").
  const before = /^\d/.test(raw) ? '(?<!\\d)' : '';
  const after = /\d$/.test(raw) ? '(?!\\d)' : '';
  return new RegExp(`${before}${a}${after}`).test(squash(text));
}

export function buildCurriculum({
  dataDir = path.join(root, 'data'),
  metaPath = path.join(root, 'curriculum/authoring/lesson_meta.json'),
  outDir = path.join(root, 'curriculum'),
} = {}) {
  const meta = readJson(metaPath);
  const files = fs.readdirSync(dataDir).filter((f) => /^lesson_\d+\.json$/.test(f)).sort();
  const outputs = new Map(); // relative path -> text
  const allKeys = []; // { id, answer_text } across lessons, for the card leak map
  const changes = [];

  for (const file of files) {
    const src = readJson(path.join(dataDir, file));
    const lessonMeta = meta[String(src.id)];
    if (!lessonMeta) throw new Error(`lesson_meta.json has no entry for lesson ${src.id}`);

    const keyPath = path.join(outDir, 'answer_keys', `lesson_${src.id}.json`);
    const previousKeys = fs.existsSync(keyPath)
      ? new Map(readJson(keyPath).keys.map((k) => [k.id, k]))
      : new Map();
    const objectiveByTopic = new Map(lessonMeta.objectives.flatMap((o) => o.topics.map((t) => [t, o.id])));

    const questions = [];
    const keys = [];
    for (const q of src.questions) {
      const solved = solve(q);
      if (!solved) throw new Error(`${q.id}: no solver recognises "${q.prompt_en}". Add a template to lib/solver.js.`);
      const topic = q.topic || solved.type;
      const objectiveId = objectiveByTopic.get(topic);
      if (!objectiveId) throw new Error(`${q.id}: topic "${topic}" is not mapped to an objective in lesson_meta.json`);
      const tpl = explain(solved);
      const section = (src.sections || []).find((s) => s.topics.includes(topic));

      questions.push(pickDefined({
        id: q.id,
        lesson_id: src.id,
        section_id: section?.id,
        type: q.type,
        topic,
        objective_ids: [objectiveId],
        difficulty: lessonMeta.difficulty_overrides?.[q.id] ?? difficultyOf(solved),
        difficulty_basis: lessonMeta.difficulty_overrides?.[q.id] ? 'manual' : DIFFICULTY_BASIS,
        source: q.source,
        prompt_km: q.prompt_km,
        prompt_en: q.prompt_en,
        visual: q.visual,
        options: q.options,
        tts_text: q.tts_text,
      }));

      const answerText = q.options[q.answer];
      const override = lessonMeta.explanation_overrides?.[q.id];
      const legacy = q.explanation_en;
      let explanationEn = override ?? legacy;
      let legacyEn;
      if (!override && !(legacy && containsAnswer(legacy, answerText))) {
        explanationEn = tpl.explanation_en;
        legacyEn = legacy;
        changes.push(`${q.id}: explanation_en did not state the answer ("${legacy}") -> replaced with a step-by-step explanation`);
      }

      const prev = previousKeys.get(q.id);
      const keepKm = prev?.explanation_km_status === 'reviewed';
      const misconceptions = {};
      q.options.forEach((opt, i) => {
        if (i === q.answer) return;
        const d = diagnose(solved, opt);
        if (d) misconceptions[String(i)] = d;
      });

      keys.push(pickDefined({
        id: q.id,
        answer: q.answer,
        answer_text: answerText,
        explanation_en: explanationEn,
        legacy_explanation_en: legacyEn,
        explanation_km: keepKm ? prev.explanation_km : tpl.explanation_km,
        explanation_km_status: keepKm ? 'reviewed' : 'auto_template',
        steps_en: tpl.steps_en,
        steps_km: keepKm && prev.steps_km ? prev.steps_km : tpl.steps_km,
        misconceptions: Object.keys(misconceptions).length ? misconceptions : undefined,
        verify_against_book: q.verify_against_book ? true : undefined,
      }));
    }

    const lesson = pickDefined({
      id: src.id,
      owner: src.owner,
      status: lessonMeta.status,
      title_km: src.title_km,
      title_en: src.title_en,
      subject_en: src.subject_en,
      description_en: src.description_en,
      source: src.source,
      questions_per_session: src.questions_per_session,
      pass_percent: src.pass_percent,
      objectives: lessonMeta.objectives,
      sections: src.sections,
      notes: src.notes,
      questions,
    });
    keys.forEach((k) => allKeys.push({ id: k.id, answer_text: k.answer_text }));
    outputs.set(`content/lesson_${src.id}.json`, stable(lesson));
    outputs.set(`answer_keys/lesson_${src.id}.json`, stable(pickDefined({
      lesson_id: src.id,
      reference_tables: src.rounding_table_p6_ex2 ? { rounding_table_p6_ex2: src.rounding_table_p6_ex2 } : undefined,
      keys,
    })));
  }
  const authoredPath = path.join(outDir, 'authoring/concepts.authored.json');
  if (fs.existsSync(authoredPath)) {
    outputs.set('knowledge/concepts.json', stable(buildConcepts(readJson(authoredPath), allKeys)));
  }
  return { outputs, changes, outDir };
}

/** Numbers/symbols short enough to appear by accident are ignored when mapping which questions a card would give away. */
const LEAK_MIN_LENGTH = 3;

export function buildConcepts(authored, allKeys) {
  const cards = authored.cards.map((card) => {
    const out = { ...card };
    if (card.worked_example) {
      const ex = card.worked_example;
      const solved = solve({ prompt_en: ex.prompt_en, visual: ex.visual });
      if (!solved) throw new Error(`${card.id}: worked example "${ex.prompt_en}" is not recognised by lib/solver.js`);
      const tpl = explain(solved);
      out.worked_example = { prompt_en: ex.prompt_en, prompt_km: ex.prompt_km, visual: ex.visual, answer: solved.answer, steps_en: tpl.steps_en, steps_km: tpl.steps_km };
    }
    const text = [card.title_en, card.title_km, card.summary_en, card.summary_km,
      ...card.hints.flatMap((h) => [h.en, h.km]), ...card.common_mistakes.flatMap((m) => [m.en, m.km])].join(' ');
    out.leaks_for = allKeys
      .filter((k) => k.answer_text.replace(/\s+/g, '').length >= LEAK_MIN_LENGTH && /\d/.test(k.answer_text) && containsAnswer(text, k.answer_text))
      .map((k) => k.id)
      .sort();
    return pickDefined(out);
  });
  return pickDefined({ _readme: authored._readme, cards });
}

function main() {
  const check = process.argv.includes('--check');
  const { outputs, changes, outDir } = buildCurriculum();
  let stale = 0;
  for (const [rel, text] of outputs) {
    const target = path.join(outDir, rel);
    const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
    if (current === text) continue;
    stale += 1;
    if (check) { console.error(`out of date: curriculum/${rel}`); continue; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
    console.log(`wrote curriculum/${rel}`);
  }
  for (const c of changes) console.log(`note: ${c}`);
  if (check && stale) process.exit(1);
  if (!stale) console.log('curriculum/ is up to date');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
