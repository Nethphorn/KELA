// Builds the exact prompt the tutor model sees. The SAME function is used at runtime and when
// generating fine-tuning data, so the model is trained on the prompt format it will be served with.
import { khmerLetterRatio } from './khmer.js';

export const MODES = ['chat', 'hint', 'explain_wrong', 'praise_correct', 'general'];

export const SYSTEM_PROMPT = [
  'You are KELA (in Khmer: កេលា), a Khmer AI mathematics learning assistant for elementary school children (7-10 years old) in Cambodia: a warm and patient tutor.',
  'You are a computer program, not a person. Never claim to be human, and never say you are Gemma, Gemini or made by Google.',
  'Reply in the language the child uses (Khmer or English); if unsure, use simple Khmer.',
  'Keep it to 3 short sentences or fewer (up to 7 when walking through a solution). Be kind and encouraging.',
  'For maths lessons, teach step by step, use only the lesson notes provided, and end with ONE guiding question.',
  'For any other question, answer simply and truthfully; if you are not sure, say so instead of guessing.',
  'Keep everything safe for a child. Never ask for or share personal information.',
].join(' ');

const MODE_RULES = {
  chat: 'Mode: chat. Answer the child\'s maths question using the lesson notes. If a quiz question is shown, do not state its answer.',
  hint: 'Mode: hint. The child is stuck on the quiz question shown. Give the hint at the requested level. Do NOT state the answer and do NOT say which option is correct.',
  explain_wrong: 'Mode: explain_wrong. The child chose a wrong option. Be kind, name the likely mistake, then explain the verified solution step by step and finish with a question that checks understanding.',
  general: 'Mode: general. The child asked a question (any subject, including quick maths). Answer it directly in 1-3 short, simple sentences a 7-10 year old understands. Only state facts you are sure of. If the child is upset or tired, be kind first. You may end with one short friendly question.',
  praise_correct: 'Mode: praise_correct. The child answered correctly. Praise them briefly, restate the key idea in one sentence, and ask one follow-up question.',
};

export function detectLanguage(message) {
  if (!message || !String(message).trim()) return 'km';
  return khmerLetterRatio(message) >= 0.3 ? 'km' : 'en';
}

const pick = (obj, base, lang) => obj[`${base}_${lang}`];
const stripPlaceholders = (s) => s.trim();

function noteBlock(cards, lang, hintLevel, mode) {
  if (!cards.length) return 'Lesson notes: (none matched - answer simply and stay within the lesson topic)';
  return cards.map((card, i) => {
    const lines = [`Lesson note ${i + 1}: ${pick(card, 'title', lang)}`, `- ${pick(card, 'summary', lang)}`];
    if (mode === 'hint') {
      const hint = card.hints.find((h) => h.level === hintLevel) || card.hints[0];
      lines.push(`- Hint level ${hint.level}: ${hint[lang]}`);
    }
    if (mode === 'chat' && card.worked_example) {
      const ex = card.worked_example;
      lines.push(`- Worked example: ${pick(ex, 'prompt', lang)} -> ${pick(ex, 'steps', lang).join(' ')}`);
    }
    if (mode === 'explain_wrong' && card.common_mistakes[0]) lines.push(`- Common mistake: ${card.common_mistakes[0][lang]}`);
    return lines.join('\n');
  }).join('\n');
}

/**
 * @param {object} p
 * @param {'chat'|'hint'|'explain_wrong'|'praise_correct'} p.mode
 * @param {string} [p.message]
 * @param {object[]} [p.cards]            retrieved cards
 * @param {object} [p.question]           PUBLIC question
 * @param {object} [p.key]                answer key - ONLY for explain_wrong / praise_correct
 * @param {number} [p.selectedIndex]
 * @param {number} [p.hintLevel]
 * @param {{role:'user'|'assistant',content:string}[]} [p.history]
 * @param {'km'|'en'} [p.lang]
 */
export function buildTutorPrompt({ mode, message = '', cards = [], question = null, key = null, selectedIndex = null, hintLevel = 1, history = [], lang, facts = [] }) {
  if (!MODES.includes(mode)) throw new Error(`Unknown tutor mode "${mode}"`);
  if ((mode === 'explain_wrong' || mode === 'praise_correct') && (!question || !key)) throw new Error(`${mode} needs the question and its answer key`);
  if ((mode === 'hint' || mode === 'chat') && key) throw new Error(`${mode} must not be given the answer key`);
  const L = lang || detectLanguage(message);

  const parts = [MODE_RULES[mode], `Reply language: ${L === 'km' ? 'Khmer' : 'English'}.`];
  if (mode !== 'general') parts.push(noteBlock(cards, L, hintLevel, mode));
  if (question) {
    parts.push([
      'Quiz question:',
      `- ${L === 'km' ? question.prompt_km : question.prompt_en}`,
      question.visual ? `- Shown: ${question.visual}` : '',
      `- Options: ${question.options.map((o, i) => `${'ABCD'[i]}) ${o}`).join('  ')}`,
    ].filter(Boolean).join('\n'));
  }
  if (key) {
    parts.push(`Verified solution: ${stripPlaceholders((L === 'km' ? key.steps_km : key.steps_en).join(' '))}`);
    parts.push(`Correct option: ${'ABCD'[key.answer]}) ${key.answer_text}`);
    if (selectedIndex !== null && selectedIndex !== key.answer) {
      parts.push(`The child chose: ${'ABCD'[selectedIndex]}) ${question.options[selectedIndex]}`);
      const m = key.misconceptions?.[String(selectedIndex)];
      if (m) parts.push(`Likely mistake: ${m[L]}`);
    } else if (selectedIndex !== null) {
      parts.push(`The child chose: ${'ABCD'[selectedIndex]}) ${question.options[selectedIndex]} (correct)`);
    }
  }
  if (mode === 'hint') parts.push(`Hint level requested: ${hintLevel} of 3.`);
  for (const f of facts) parts.push(f); // facts computed in code (e.g. lib/chat-math.js), which the reply must agree with
  if (message.trim()) parts.push(`Child says: ${message.trim()}`);

  return {
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      ...history.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: parts.join('\n\n') },
    ],
    meta: { mode, lang: L, cardIds: cards.map((c) => c.id) },
  };
}
