// Loads the built curriculum (curriculum/content + curriculum/answer_keys + knowledge cards).
//
// Public data (safe for the browser) and answer keys (server only) are kept in separate maps so a
// route has to ask for the key explicitly. Nothing in `lessons` or `questions` can leak an answer.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'curriculum');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

export function loadCurriculum({ dir = defaultDir } = {}) {
  const lessons = new Map();   // "1" -> public lesson
  const questions = new Map(); // "1-06" -> public question
  const keys = new Map();      // "1-06" -> answer key (BACKEND ONLY)
  const referenceTables = new Map();

  for (const file of fs.readdirSync(path.join(dir, 'content')).filter((f) => /^lesson_\d+\.json$/.test(f)).sort()) {
    const lesson = readJson(path.join(dir, 'content', file));
    const keyDoc = readJson(path.join(dir, 'answer_keys', file));
    lessons.set(String(lesson.id), lesson);
    for (const q of lesson.questions) questions.set(q.id, q);
    for (const k of keyDoc.keys) keys.set(k.id, k);
    if (keyDoc.reference_tables) referenceTables.set(String(lesson.id), keyDoc.reference_tables);
  }

  const conceptsFile = path.join(dir, 'knowledge/concepts.json');
  const cards = fs.existsSync(conceptsFile) ? readJson(conceptsFile).cards : [];

  return {
    lessons, questions, keys, cards, referenceTables,

    /** Public lesson summary as sent by GET /api/courses/:id. */
    publicCourse(id) {
      const l = lessons.get(String(id));
      if (!l) return null;
      const { id: lid, title_km, title_en, subject_en, description_en, questions_per_session, pass_percent, objectives, sections, notes } = l;
      return { id: lid, title_km, title_en, subject_en, description_en, questions_per_session, pass_percent, objectives, sections, notes, questions: l.questions };
    },

    /** Grade a selection. `selectedAnswer` is a zero-based index or an A-D letter. */
    grade(questionId, selectedAnswer) {
      const q = questions.get(questionId);
      const key = keys.get(questionId);
      if (!q || !key) return { status: 404 };
      const idx = typeof selectedAnswer === 'string' && /^[A-D]$/.test(selectedAnswer) ? selectedAnswer.charCodeAt(0) - 65 : selectedAnswer;
      if (!Number.isInteger(idx) || idx < 0 || idx >= q.options.length) return { status: 400 };
      return { status: 200, correct: idx === key.answer, index: idx, question: q, key };
    },
  };
}
