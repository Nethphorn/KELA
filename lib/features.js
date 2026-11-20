// Features for the learning-recommendation model. ONE definition used both to build the training set and at
// runtime, so training and serving cannot drift apart. Only past answers are used (no look-ahead).
export const TOPICS = ['addition', 'compare', 'expanded_form', 'order', 'place_value', 'read_number', 'rounding', 'sequence', 'subtraction'];
export const NUMERIC = [
  'n_answers', 'n_questions', 'acc_all', 'acc_last3', 'acc_last5', 'first_try_acc', 'mean_attempts', 'hints_per_answer',
  'mean_difficulty', 'trend', 'correct_streak', 'wrong_streak', 'global_acc',
];
export const FEATURES = [...NUMERIC, ...TOPICS.map((t) => `topic_${t}`)];
export const LABELS = ['needs_more_practice', 'progressing', 'ready_for_next_topic'];
export const MIN_ANSWERS = 3;

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const r4 = (v) => Math.round(v * 1e4) / 1e4;

/**
 * @param topicAnswers answer events for ONE topic, oldest first (fields: question_id, correct, attempt, hints_used, difficulty)
 * @param globalAnswers answer events for the same student across all topics, oldest first, up to the same moment
 */
export function computeFeatures(topic, topicAnswers, globalAnswers = topicAnswers) {
  const a = topicAnswers; const n = a.length;
  const last = (k) => a.slice(-k);
  const acc = (xs) => mean(xs.map((e) => (e.correct ? 1 : 0)));
  const earlier = a.slice(0, Math.max(0, n - 3));
  let cs = 0; for (let i = n - 1; i >= 0 && a[i].correct; i--) cs++;
  let ws = 0; for (let i = n - 1; i >= 0 && !a[i].correct; i--) ws++;
  const firstTry = a.filter((e) => e.attempt === 1);
  const f = {
    n_answers: n,
    n_questions: new Set(a.map((e) => e.question_id)).size,
    acc_all: acc(a),
    acc_last3: acc(last(3)),
    acc_last5: acc(last(5)),
    first_try_acc: firstTry.length ? acc(firstTry) : acc(a),
    mean_attempts: mean(a.map((e) => e.attempt)),
    hints_per_answer: mean(a.map((e) => e.hints_used)),
    mean_difficulty: mean(a.map((e) => e.difficulty)),
    trend: earlier.length ? acc(last(3)) - acc(earlier) : 0,
    correct_streak: cs,
    wrong_streak: ws,
    global_acc: globalAnswers.length ? acc(globalAnswers) : 0,
  };
  for (const t of TOPICS) f[`topic_${t}`] = t === topic ? 1 : 0;
  for (const k of Object.keys(f)) f[k] = r4(f[k]);
  return f;
}

export const toVector = (f) => FEATURES.map((k) => f[k]);

/** Outcome label from the next answers on the same topic (training only; never available at serve time). */
export function futureLabel(futureAnswers) {
  const acc = mean(futureAnswers.map((e) => (e.correct ? 1 : 0)));
  return acc >= 0.8 ? 'ready_for_next_topic' : acc < 0.5 ? 'needs_more_practice' : 'progressing';
}
export const FUTURE_WINDOW = 5;

/** Group a student's chronological events into per-topic answer lists. */
export function answersByTopic(events) {
  const out = new Map();
  for (const e of events) if (e.type === 'answer') { if (!out.has(e.topic)) out.set(e.topic, []); out.get(e.topic).push(e); }
  return out;
}
