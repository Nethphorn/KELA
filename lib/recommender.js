// Inference for the scikit-learn Decision Tree / Random Forest exported by ml/train_recommender.py.
// No dependencies. sklearn casts inputs to float32 before comparing with thresholds, so we do too.
import fs from 'node:fs';
import { FEATURES, LABELS, MIN_ANSWERS, answersByTopic, computeFeatures, toVector } from './features.js';

const GUIDANCE = {
  needs_more_practice: { en: 'Needs more practice on this topic. Try easier questions and offer hints.', km: 'ត្រូវការអនុវត្តបន្ថែមលើប្រធានបទនេះ។ ព្យាយាមសំណួរងាយៗ និងផ្តល់ជំនួយ។' },
  progressing: { en: 'Making progress. Keep practising this topic.', km: 'កំពុងរីកចម្រើន។ បន្តអនុវត្តប្រធានបទនេះ។' },
  ready_for_next_topic: { en: 'Looks ready to move to the next topic.', km: 'ហាក់ដូចជាพร้อมទៅប្រធានបទបន្ទាប់។' },
};
GUIDANCE.ready_for_next_topic.km = 'ហាក់ដូចជាត្រៀមខ្លួនរួចរាល់ទៅប្រធានបទបន្ទាប់។';

export function loadModel(file) {
  if (!file || !fs.existsSync(file)) return null;
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (m.format !== 1 || JSON.stringify(m.features) !== JSON.stringify(FEATURES) || JSON.stringify(m.classes) !== JSON.stringify(LABELS)) {
    throw new Error(`${file} does not match lib/features.js (retrain the model after changing features)`);
  }
  return m;
}

export function predictProba(model, vector) {
  const x = Float32Array.from(vector);
  const sum = new Array(model.classes.length).fill(0);
  for (const t of model.trees) {
    let n = 0;
    while (t.left[n] !== -1) n = x[t.feature[n]] <= t.threshold[n] ? t.left[n] : t.right[n];
    t.proba[n].forEach((p, i) => { sum[i] += p; });
  }
  return sum.map((s) => s / model.trees.length);
}

export function createRecommender({ model }) {
  return {
    available: Boolean(model),
    meta: model && { kind: model.kind, synthetic_training_data: model.synthetic_training_data, warning: model.warning, test_macro_f1: model.evaluation?.test?.[0]?.macro_f1 },
    /** @param events one student's events, oldest first */
    recommend(events, { topic = null } = {}) {
      const byTopic = answersByTopic(events);
      const all = events.filter((e) => e.type === 'answer');
      const topics = topic ? [topic] : [...byTopic.keys()];
      return topics.map((t) => {
        const answers = byTopic.get(t) || [];
        if (answers.length < MIN_ANSWERS) return { topic: t, status: 'insufficient_data', answers: answers.length, needed: MIN_ANSWERS };
        if (!model) return { topic: t, status: 'model_unavailable', answers: answers.length };
        const features = computeFeatures(t, answers, all);
        const p = predictProba(model, toVector(features));
        const best = p.indexOf(Math.max(...p));
        const label = model.classes[best];
        return { topic: t, status: 'ok', label, confidence: +p[best].toFixed(3), probabilities: Object.fromEntries(model.classes.map((c, i) => [c, +p[i].toFixed(3)])), guidance: GUIDANCE[label], features, answers: answers.length };
      });
    },
  };
}
