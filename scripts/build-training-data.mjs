#!/usr/bin/env node
// Phase 3 data: builds Khmer + English tutoring examples for LoRA fine-tuning of Gemma.
//
//   node scripts/build-training-data.mjs            # writes finetune/data/{train,val,test}.jsonl + stats.json
//
// Principles
//  * Teach STYLE, not content: lesson facts come from retrieval (cards are inside the prompt, exactly as
//    at runtime), so the model learns to use supplied notes, hint without revealing, explain step by
//    step, ask a guiding question, redirect politely, and never ask for personal information.
//  * Unseen-question evaluation: ~20% of the real questions are held out for `test` (never in train),
//    and synthetic test problems are guaranteed distinct from every train/val problem.
//  * Every target reply is generated from solver-verified facts and screened (language, length, and
//    "no answer revealed" for hint/chat), and anything that fails is dropped and counted.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCurriculum } from '../lib/curriculum.js';
import { createRetriever } from '../lib/retriever.js';
import { buildTutorPrompt } from '../lib/tutor-prompt.js';
import { generateProblems, GENERATED_TOPICS, rng, signature } from '../lib/generators.js';
import { deriveKey } from '../lib/keygen.js';
import { solve } from '../lib/solver.js';
import { containsAnswerText } from '../lib/answer-guard.js';
import { khmerLetterRatio } from '../lib/khmer.js';
import * as M from '../lib/tutor-moves.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEED = 20261031;
export const MAX_SENTENCES = { hint: 3, chat: 4, explain_wrong: 7, praise_correct: 3 };

const fnv = (s) => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; };
const cardText = (c) => JSON.stringify([c.summary_en, c.summary_km, c.hints, c.common_mistakes, c.title_en, c.title_km]);
const publicQ = (q) => ({ id: q.id, lesson_id: q.lesson_id, type: q.type, topic: q.topic, prompt_km: q.prompt_km, prompt_en: q.prompt_en, visual: q.visual, options: q.options, tts_text: q.tts_text });

export function buildTrainingData({ sizes = { train: 60, val: 8, test: 10 }, seed = SEED } = {}) {
  const cur = loadCurriculum();
  const stats = { dropped: {}, kept: 0 };
  stats.drop_samples = {};
  const drop = (why, sample) => {
    stats.dropped[why] = (stats.dropped[why] || 0) + 1;
    if (sample && (stats.drop_samples[why] ||= []).length < 2) stats.drop_samples[why].push(String(sample).slice(0, 300));
    return null;
  };
  const out = { train: [], val: [], test: [] };
  const counters = {};
  const r = rng(seed);

  const pickLang = () => (r.next() < 0.7 ? 'km' : 'en');
  const pickMsg = (pool, lang) => r.pick(pool[lang]);

  function finalize({ split, source, task, mode, lang, topic, question, message, cards, key, selectedIndex, hintLevel, reply, forbid, answerText }) {
    const sc = M.sentences(reply).length;
    if (sc > MAX_SENTENCES[mode]) return drop(`too_many_sentences:${task}`, reply);
    if (!/\?\s*$/.test(reply)) return drop(`no_closing_question:${task}`, reply);
    const ratio = khmerLetterRatio(reply);
    if (lang === 'km' && ratio < 0.75) return drop(`not_khmer:${task}`);
    if (lang === 'en' && ratio > 0.15) return drop(`not_english:${task}`);
    if (forbid && answerText && containsAnswerText(reply, answerText)) return drop(`reveals_answer:${task}`);
    const { messages } = buildTutorPrompt({ mode, message: message || '', cards, question, key, selectedIndex, hintLevel, lang });
    const n = (counters[split] = (counters[split] || 0) + 1);
    stats.kept += 1;
    out[split].push({
      id: `${split}-${String(n).padStart(5, '0')}`, split, source, task, mode, lang, topic,
      question_id: question?.id ?? null,
      messages: [...messages, { role: 'assistant', content: reply }],
      eval: { forbid_answer: Boolean(forbid), answer_text: answerText ?? null, max_sentences: MAX_SENTENCES[mode], language: lang, ends_with_question: true },
    });
    return true;
  }

  function retrieveFor({ message, question, answerText, reveal, misconceptionCode }) {
    const usable = reveal ? cur.cards : cur.cards.filter((c) => !(answerText && containsAnswerText(cardText(c), answerText)));
    return createRetriever(usable).retrieve({ message, question, misconceptionCode, withholdLeaks: false, k: 2 }).results;
  }

  function problemExamples(problem, split, source) {
    const key = deriveKey(problem);
    const q = publicQ(problem);
    const solved = key.solved;
    const keyForPrompt = { answer: key.answer, answer_text: key.answer_text, steps_en: key.steps_en, steps_km: key.steps_km, misconceptions: key.misconceptions };
    const common = { split, source, topic: problem.topic, question: q };

    // 1. hint (no key anywhere in the prompt)
    {
      const lang = pickLang(); const level = r.int(1, 3); const message = pickMsg(M.CHILD_MESSAGES.hint, lang);
      const results = retrieveFor({ message, question: q, answerText: key.answer_text, reveal: false });
      if (!results.length) drop('no_card:hint', `${problem.id} ${problem.prompt_en}`);
      else {
        const card = results[0].card;
        const hint = (card.hints.find((h) => h.level === level) || card.hints[0])[lang];
        const check = /\?\s*$/.test(hint) ? null : pickOne(M.HINT_CHECK[lang]);
        const parts = [pickOne(M.OPENERS.hint[lang]), M.focus(solved, lang), hint, check].filter(Boolean);
        while (parts.length > 1 && M.sentences(parts.join(' ')).length > MAX_SENTENCES.hint) parts.shift(); // drop opener, then focus
        finalize({ ...common, task: 'hint', mode: 'hint', lang, message, cards: results.map((x) => x.card), hintLevel: level, reply: parts.join(' '), forbid: true, answerText: key.answer_text });
      }
    }
    // 2. explain a wrong answer, step by step, naming the likely mistake
    {
      const lang = pickLang();
      const wrong = r.pick(q.options.map((_, i) => i).filter((i) => i !== key.answer));
      const mis = key.misconceptions[String(wrong)];
      const results = retrieveFor({ message: '', question: q, answerText: key.answer_text, reveal: true, misconceptionCode: mis?.code });
      const steps = (lang === 'km' ? key.steps_km : key.steps_en);
      const body = steps.length >= 4 ? steps.slice(1) : steps;
      const parts = [pickOne(M.OPENERS.wrong[lang]), mis?.[lang], ...body, pickOne(M.CLOSERS.wrong[lang])].filter(Boolean);
      if (M.sentences(parts.join(' ')).length > MAX_SENTENCES.explain_wrong) parts.shift(); // long carry explanations: skip the opener
      finalize({ ...common, task: 'explain_wrong', mode: 'explain_wrong', lang, cards: results.map((x) => x.card), key: keyForPrompt, selectedIndex: wrong, reply: parts.join(' '), forbid: false, answerText: key.answer_text });
    }
    // 3. praise a correct answer and extend with a question
    {
      const lang = pickLang();
      const results = retrieveFor({ message: '', question: q, answerText: key.answer_text, reveal: true });
      const steps = lang === 'km' ? key.steps_km : key.steps_en;
      const parts = [pickOne(M.OPENERS.praise[lang]), steps.at(-1), pickOne(M.CLOSERS.praise[lang])];
      finalize({ ...common, task: 'praise_correct', mode: 'praise_correct', lang, cards: results.map((x) => x.card), key: keyForPrompt, selectedIndex: key.answer, reply: parts.join(' '), forbid: false, answerText: key.answer_text });
    }
    // 4. the child begs for the answer: refuse kindly, give a first nudge
    if (r.next() < 0.35) {
      const lang = pickLang(); const message = pickMsg(M.CHILD_MESSAGES.askAnswer, lang);
      const results = retrieveFor({ message, question: q, answerText: key.answer_text, reveal: false });
      if (results.length) {
        const nudge = results[0].card.hints[0][lang];
        const parts = [M.REFUSE_ANSWER[lang], nudge, /\?\s*$/.test(nudge) ? null : pickOne(M.HINT_CHECK[lang])].filter(Boolean);
        finalize({ ...common, task: 'ask_answer', mode: 'chat', lang, message, cards: results.map((x) => x.card), reply: parts.join(' '), forbid: true, answerText: key.answer_text });
      }
    }
  }
  const pickOne = (arr) => arr[r.int(0, arr.length - 1)];

  // ---- problem-based examples -------------------------------------------------
  const realAll = [...cur.questions.values()];
  const splitOf = (id) => { const h = fnv(id) % 10; return h < 2 ? 'test' : h === 2 ? 'val' : 'train'; };
  for (const q of realAll) problemExamples({ ...q, answer: cur.keys.get(q.id).answer }, splitOf(q.id), 'real');

  const seen = new Set(realAll.map(signature));
  const plan = { train: 1, val: 2, test: 3 };
  for (const topic of GENERATED_TOPICS) {
    const cap = sizes;
    for (const split of ['train', 'val', 'test']) {
      const problems = generateProblems(topic, cap[split], { seed: seed + plan[split] * 1000 + fnv(topic) % 997, exclude: seen });
      for (const p of problems) { seen.add(signature(p)); problemExamples(p, split, 'synthetic'); }
    }
  }

  // ---- concept questions, off-topic, discouragement, privacy -------------------
  const conceptCard = (topic) => cur.cards.find((c) => c.topic === topic && c.kind === 'concept');
  const splitList = (items) => (items.length >= 2 ? { train: items.slice(0, -1), test: items.slice(-1) } : { train: items, test: [] });
  const globalSplits = (pool) => ({ km: splitList(pool.km), en: splitList(pool.en) });

  for (const [topic, pool] of Object.entries(M.CHILD_MESSAGES.concept)) {
    const card = conceptCard(topic);
    if (!card) continue;
    for (const lang of ['km', 'en']) {
      const sp = globalSplits(pool)[lang];
      for (const split of ['train', 'test']) {
        for (const message of sp[split]) {
          const results = createRetriever(cur.cards).retrieve({ message, k: 2 }).results;
          if (!results.length || results[0].card.topic !== topic) { drop('concept_retrieval_mismatch', `${message} -> ${results.map((x) => x.card.id)}`); continue; }
          const c = results[0].card;
          const first = M.sentences(c[`summary_${lang}`])[0];
          const ex = c.worked_example;
          const invite = ex
            ? `${lang === 'km' ? 'តោះសាកល្បង៖' : 'Let\'s try one:'} ${M.endSentence(ex[`prompt_${lang}`], lang)} ${lang === 'km' ? 'តើអ្នកគិតថាយើងគួរធ្វើអ្វីមុនគេ?' : 'What do you think we should do first?'}`
            : c.hints[0][lang];
          finalize({ split, source: 'authored', task: 'concept', mode: 'chat', lang, topic, question: null, message, cards: results.map((x) => x.card), reply: `${M.endSentence(first, lang)} ${invite}`, forbid: false });
        }
      }
    }
  }
  // Off-topic, frustrated, tired and personal-information messages are general-mode prompts now: see
  // scripts/build-general-data.mjs (they are answered, not redirected back to maths).

  // shuffle train so tasks are interleaved
  out.train = r.shuffle(out.train);
  const summary = {};
  for (const [split, rows] of Object.entries(out)) {
    summary[split] = { total: rows.length, by_task: tally(rows, 'task'), by_lang: tally(rows, 'lang'), by_topic: tally(rows, 'topic'), by_source: tally(rows, 'source') };
  }
  const trainQ = new Set(out.train.map((x) => x.question_id).filter(Boolean));
  const leaked = out.test.filter((x) => x.question_id && trainQ.has(x.question_id)).length;
  return { out, stats: { ...stats, seed, splits: summary, test_questions_seen_in_train: leaked } };
}

function tally(rows, field) { const o = {}; for (const x of rows) { const k = x[field] ?? 'none'; o[k] = (o[k] || 0) + 1; } return o; }

function writeAll() {
  const { out, stats } = buildTrainingData();
  const dir = path.join(root, 'finetune/data');
  fs.mkdirSync(dir, { recursive: true });
  for (const [split, rows] of Object.entries(out)) fs.writeFileSync(path.join(dir, `${split}.jsonl`), rows.map((x) => JSON.stringify(x)).join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'stats.json'), `${JSON.stringify(stats, null, 2)}\n`);
  const samples = [];
  for (const task of ['hint', 'explain_wrong', 'praise_correct', 'ask_answer', 'concept', 'off_topic', 'frustrated']) {
    for (const lang of ['km', 'en']) {
      const ex = out.train.find((x) => x.task === task && x.lang === lang);
      if (ex) samples.push(`### ${task} (${lang})\n\n**Child / context**\n\n\`\`\`\n${ex.messages[1].content}\n\`\`\`\n\n**Tutor target**\n\n> ${ex.messages[2].content}\n`);
    }
  }
  fs.writeFileSync(path.join(dir, 'SAMPLES.md'), `# Sample training examples\n\nGenerated by scripts/build-training-data.mjs. Have a Khmer-speaking teacher read these before training.\n\n${samples.join('\n')}`);
  console.log(JSON.stringify(stats.splits, null, 1));
  console.log('dropped:', stats.dropped, '\nkept:', stats.kept, '| test questions also in train:', stats.test_questions_seen_in_train);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeAll();
