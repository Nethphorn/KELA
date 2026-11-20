// Append-only learning-event store (JSON Lines). Zero dependencies, readable by Python for Phase 5.
//
// Privacy by design: students are pseudonymous random ids made by the browser (no names, no contact
// details). Audio is never stored. Transcripts of children's speech are stored only when
// STORE_TRANSCRIPTS=1. Use deleteStudent() to honour a deletion request.
//
// To move to MongoDB/Postgres later, keep this interface (append / events / forStudent / deleteStudent)
// and swap the implementation.
import fs from 'node:fs';
import path from 'node:path';

export const STUDENT_ID = /^[A-Za-z0-9_-]{8,64}$/;

const int = (v) => Number.isInteger(v);
const SCHEMAS = {
  answer: { student_id: 'id', question_id: 'str', topic: 'str', difficulty: 'int', correct: 'bool', selected: 'int', attempt: 'int', hints_used: 'int' },
  hint: { student_id: 'id', question_id: 'str', level: 'int', source: 'str' },
  tutor_turn: { mode: 'str', source: 'str', latency_ms: 'int' },
  voice_turn: { stt_provider: 'str', llm_source: 'str', timings: 'obj' },
};
const CHECKS = {
  id: (v) => typeof v === 'string' && STUDENT_ID.test(v),
  str: (v) => typeof v === 'string' && v.length > 0 && v.length <= 200,
  int, bool: (v) => typeof v === 'boolean', obj: (v) => v && typeof v === 'object' && !Array.isArray(v),
};

export class EventError extends Error {}

export function validateEvent(e) {
  const schema = SCHEMAS[e?.type];
  if (!schema) throw new EventError(`unknown event type "${e?.type}"`);
  for (const [field, kind] of Object.entries(schema)) {
    if (!CHECKS[kind](e[field])) throw new EventError(`${e.type}.${field} must be ${kind}`);
  }
  if ('student_id' in e && e.student_id != null && !CHECKS.id(e.student_id)) throw new EventError('student_id is invalid');
}

export function createStore({ file, storeTranscripts = false } = {}) {
  let events = null;
  let corrupt = 0;

  function load() {
    if (events) return;
    events = [];
    if (!file || !fs.existsSync(file)) return;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { events.push(JSON.parse(line)); } catch { corrupt += 1; }
    }
  }

  return {
    storeTranscripts,
    get corruptLines() { load(); return corrupt; },
    append(event) {
      load();
      const e = { v: 1, ts: new Date().toISOString(), ...event };
      validateEvent(e);
      if (!storeTranscripts) delete e.transcript;
      events.push(e);
      if (file) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.appendFileSync(file, `${JSON.stringify(e)}\n`);
      }
      return e;
    },
    events() { load(); return events; },
    forStudent(id) { load(); return events.filter((e) => e.student_id === id); },
    /** Attempt number and hints used since the child's previous answer to this question. */
    nextAttempt(studentId, questionId) {
      load();
      let attempt = 1; let hints = 0;
      for (const e of events) {
        if (e.student_id !== studentId || e.question_id !== questionId) continue;
        if (e.type === 'answer') { attempt += 1; hints = 0; } else if (e.type === 'hint') hints += 1;
      }
      return { attempt, hints };
    },
    deleteStudent(id) {
      load();
      const before = events.length;
      events = events.filter((e) => e.student_id !== id);
      if (file && fs.existsSync(file)) fs.writeFileSync(file, events.map((e) => JSON.stringify(e)).join('\n') + (events.length ? '\n' : ''));
      return before - events.length;
    },
  };
}
