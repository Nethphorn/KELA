// Orchestrates one tutor turn: retrieve lesson cards -> build prompt -> call Gemma -> safety checks.
//
// Hybrid chain: the fine-tuned Gemma answers first. A reply that fails a check (answer leak, foreign script,
// repetition, wrong language, a number not in the lesson notes) goes to the optional fallback model (Gemini) with
// the SAME retrieval prompt, then to curated curriculum text. RAG is the core either way: facts come from the
// retrieved cards and the solver-verified key, never from the model's memory.
//
// Safety rules enforced in code (not just in the prompt):
//   * hint / chat modes are never given the answer key, so the model cannot leak what it never saw
//   * if a reply still contains the correct answer for the question on screen, it is replaced
//   * if no model is configured, or it fails, the child still gets curated curriculum text
import { createRetriever } from './retriever.js';
import { buildTutorPrompt, detectLanguage, MODES } from './tutor-prompt.js';
import { containsAnswerText } from './answer-guard.js';
import { replyProblem } from './reply-check.js';
import { checkEquations } from './mathcheck.js';
import { detectArithmetic, calcFact, calcReply, arithmeticProblem } from './chat-math.js';
import { detectIdentityQuestion, identityReply } from './identity.js';
import { curatedAnswer } from './curated-answers.js';

const MAX_REPLY_CHARS = 700;
// General questions (no lesson card matched) get short spoken-length answers: faster, and the voice reads 3 sentences.
const GENERAL_MAX_TOKENS = 160;

export class TutorInputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

function cleanReply(text) {
  return String(text).replace(/```[\s\S]*?```/g, '').replace(/[*_#>`]+/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_REPLY_CHARS);
}

// "សួស្តី! កុំបារម្ភអី យើងនឹងដឹងជាមួយគ្នា។ …" - a stock opener costs ~2 s of speech before the hint itself starts.
// Lesson turns drop a leading greeting; hints also drop a leading "don't worry" sentence. Chat/general (voice mode)
// keep a greeting only when the child greeted - "សួស្តី!" on every spoken turn sounds robotic. Nothing is dropped if
// it would leave no reply.
const GREETING = /^\s*(?:សួស្តី|ជំរាបសួរ|Hello|Hi)(?:\s+[^\s!។,.?]{1,12})?\s*[!។,.]\s*/iu;
const DONT_WORRY = /^\s*(?:កុំបារម្ភ|អត់អីទេ|Don['’]t worry|It['’]s (?:OK|okay))[^។!?.\n]*[។!.]\s*/iu;
const CHILD_GREETED = /សួស្តី|ជំរាបសួរ|\b(?:hello|hi|hey|good (?:morning|afternoon|evening))\b/iu;
export function trimOpener(reply, mode, message = '') {
  const lesson = ['hint', 'explain_wrong', 'praise_correct'].includes(mode);
  if (!lesson && CHILD_GREETED.test(message)) return reply;
  let out = reply.replace(GREETING, '');
  if (mode === 'hint') out = out.replace(DONT_WORRY, '');
  return out.trim() ? out.trim() : reply;
}

function firstSentences(text, n) {
  const parts = String(text).replace(/\s*\n+\s*/g, ' ').match(/[^។.!?]+[។.!?]*\s*/gu) || [text];
  return parts.slice(0, n).join('').trim();
}

// "explain again" / "I don't understand" right after a sum or a maths question
const FOLLOW_UP = /ពន្យល់(?:ម្តង|ម្ដង)ទៀត|និយាយ(?:ម្តង|ម្ដង)ទៀត|មិន(?:ទាន់)?យល់|\bagain\b|don'?t understand|explain/iu;
const AGAIN = { km: 'មិនអីទេ ចាំកេលាពន្យល់ម្តងទៀត៖ ', en: 'No problem, let me explain again: ' }; // no full stop: replies stay <= 3 spoken sentences

/**
 * @param {object} o
 * @param {'verified'|'model'} [o.chatMath]  sums in free chat: 'verified' (default) answers from lib/chat-math.js
 *   (always correct, fixed wording); 'model' lets the tutor model word it, given the verified result and checked.
 */
export function createTutor({ curriculum, llm = null, fallbackLlm = null, logger = console, chatMath = 'verified' }) {
  const retriever = createRetriever(curriculum.cards);

  /**
   * Free-chat turns answered from fixed, checked text: who KELA is, safety, reviewed Q&A and maths concepts, sums,
   * and "explain again" after one of those. Returns {reply, source} or {calc} (sum for the model) or null.
   */
  function fixedTurn(message, history, lang) {
    const who = detectIdentityQuestion(message);
    if (who) return { reply: identityReply(who, lang), source: 'identity' };
    const fixed = curatedAnswer(message, lang);
    if (fixed) return { reply: fixed.reply, source: fixed.kind };
    const calc = detectArithmetic(message);
    if (calc) return chatMath === 'model' ? { calc } : { reply: calcReply(calc, lang), source: 'verified_math' };
    if (FOLLOW_UP.test(message) && message.length <= 60) {
      const prev = [...history].reverse().find((h) => h.role === 'user')?.content;
      const prevCalc = prev && detectArithmetic(prev);
      if (prevCalc) return { reply: AGAIN[lang === 'en' ? 'en' : 'km'] + calcReply({ ...prevCalc, claimed: null }, lang), source: 'verified_math' };
      const prevFixed = prev && curatedAnswer(prev, lang);
      if (prevFixed?.kind === 'reviewed_qa') return { reply: AGAIN[lang === 'en' ? 'en' : 'km'] + prevFixed.reply, source: 'reviewed_qa' };
    }
    return null;
  }
  const lessonTitles = (lang) => [...curriculum.lessons.values()].map((l) => (lang === 'km' ? l.title_km : l.title_en));

  function curatedReply({ mode, lang, cards, key, selectedIndex, hintLevel, question, calc }) {
    if (calc && (mode === 'chat' || mode === 'general')) return calcReply(calc, lang);
    const card = cards[0]?.card;
    if (mode === 'hint') {
      const hint = card?.hints.find((h) => h.level === hintLevel) || card?.hints[0];
      if (hint) return hint[lang];
      return lang === 'km' ? 'សូមអានសំណួរម្តងទៀតយឺតៗ រួចប្រាប់ខ្ញុំថាអ្នកដឹងអ្វីខ្លះរួចហើយ។' : 'Read the question again slowly. What do you already know?';
    }
    if (mode === 'explain_wrong') {
      const m = key.misconceptions?.[String(selectedIndex)];
      const lead = lang === 'km' ? 'កុំបារម្ភ ចាំយើងរៀនជាមួយគ្នា។' : 'No worries, let us learn it together.';
      return [lead, m?.[lang], lang === 'km' ? key.explanation_km : key.explanation_en].filter(Boolean).join(' ');
    }
    if (mode === 'praise_correct') {
      return [lang === 'km' ? 'ពូកែណាស់! អ្នកឆ្លើយត្រូវហើយ។' : 'Great job! That is correct.', lang === 'km' ? key.explanation_km : key.explanation_en].join(' ');
    }
    if (card) return `${card[`summary_${lang}`]} ${card.hints[0][lang]}`;
    const unsure = mode === 'general' ? (lang === 'km' ? 'ខ្ញុំមិនប្រាកដអំពីរឿងនោះទេ។ ' : 'I am not sure about that one. ') : '';
    return lang === 'km'
      ? `${unsure}ខ្ញុំអាចជួយអ្នកអំពីមេរៀន៖ ${lessonTitles('km').join(', ')}។ តើអ្នកចង់រៀនមួយណា?`
      : `${unsure}I can help with these lessons: ${lessonTitles('en').join(', ')}. Which one would you like?`;
  }

  /**
   * @returns {Promise<{reply:string, mode:string, source:'model'|'curriculum', cards:string[], guard?:string, lang:string}>}
   */
  async function respond({ mode = 'chat', message = '', questionId = null, selectedAnswer = null, hintLevel = 1, history = [], lang: forcedLang } = {}) {
    if (!MODES.includes(mode)) throw new TutorInputError(`mode must be one of ${MODES.join(', ')}`);
    if (typeof message !== 'string' || message.length > 500) throw new TutorInputError('message must be text of at most 500 characters');
    if (!Number.isInteger(hintLevel) || hintLevel < 1 || hintLevel > 3) throw new TutorInputError('hintLevel must be 1, 2 or 3');
    if (!Array.isArray(history) || history.length > 8 || history.some((h) => !h || !['user', 'assistant'].includes(h.role) || typeof h.content !== 'string' || !h.content.trim() || h.content.length > 1000)) {
      throw new TutorInputError('history is invalid');
    }
    if (mode !== 'chat' && mode !== 'general' && !questionId) throw new TutorInputError(`${mode} needs a questionId`);
    if (!message.trim() && (mode === 'chat' || mode === 'general')) throw new TutorInputError(`message is required in ${mode} mode`);

    let question = null; let key = null; let selectedIndex = null;
    if (questionId) {
      question = curriculum.questions.get(questionId);
      if (!question) throw new TutorInputError('Question not found', 404);
    }
    if (mode === 'explain_wrong' || mode === 'praise_correct') {
      const graded = curriculum.grade(questionId, selectedAnswer);
      if (graded.status !== 200) throw new TutorInputError('Invalid answer selection');
      if (mode === 'explain_wrong' && graded.correct) throw new TutorInputError('explain_wrong is only for incorrect answers');
      if (mode === 'praise_correct' && !graded.correct) throw new TutorInputError('praise_correct is only for correct answers');
      key = graded.key; selectedIndex = graded.index;
    }

    const lang = forcedLang || detectLanguage(message);
    // Free chat (no quiz question on screen): who KELA is comes from fixed text, and sums are computed in code.
    let calc = null;
    if ((mode === 'chat' || mode === 'general') && !question) {
      const f = fixedTurn(message, history, lang);
      if (f?.reply) return { mode: 'general', lang, cards: [], reply: f.reply, source: f.source };
      calc = f?.calc ?? null;
    }
    const revealAllowed = mode === 'explain_wrong' || mode === 'praise_correct';
    const misconceptionCode = key && selectedIndex !== null ? key.misconceptions?.[String(selectedIndex)]?.code ?? null : null;
    // 'general' (voice chat) skips the lesson lookup entirely: a quick chatbot answer from the model's own knowledge.
    // a sum needs no lesson notes: the verified result is the fact, and a matched card pulls the reply off topic
    const cards = mode === 'general' || calc ? [] : retriever.retrieve({ message, question, misconceptionCode, withholdLeaks: !revealAllowed, k: 2 }).results;
    // Chat that matches no lesson card is a general question: answered from the model's own knowledge, not RAG.
    if (mode === 'chat' && !cards.length) mode = 'general';

    const base = { mode, lang, cards: cards.map((c) => c.card.id) };
    const ctx = { mode, lang, cards, key, selectedIndex, hintLevel, question, calc };
    const chain = [['model', llm], ['gemini', fallbackLlm]].filter(([, m]) => m);
    if (!chain.length) return { ...base, reply: curatedReply(ctx), source: 'curriculum' };

    const { messages } = buildTutorPrompt({
      mode, message, cards: cards.map((c) => c.card), question, key, selectedIndex, hintLevel, lang,
      history: history.map(({ role, content }) => ({ role, content })), facts: calc ? [calcFact(calc)] : [],
    });
    const prompt = messages.map((m) => m.content).join('\n');
    const answerText = !revealAllowed && question ? curriculum.keys.get(question.id)?.answer_text : null;

    const failures = [];
    for (const [source, model] of chain) {
      let reply;
      try {
        reply = trimOpener(cleanReply(await model.generate(messages, mode === 'general' ? { maxTokens: GENERAL_MAX_TOKENS } : {})), mode, message);
      } catch (error) {
        logger.error?.(`Tutor ${source} failed:`, error.message);
        failures.push('model_unavailable');
        continue;
      }
      const problem = !reply ? 'empty_reply'
        : answerText && containsAnswerText(reply, answerText) ? 'answer_leak_blocked'
          : checkEquations(reply).wrong.length ? 'wrong_arithmetic'
            : arithmeticProblem(reply, calc)
              || replyProblem(reply, { lang, prompt, grounded: mode !== 'general' });
      if (!problem) {
        // spoken replies to sums: at most 3 sentences, and never cut the sentence that states the answer
        const short = calc ? firstSentences(reply, 3) : reply;
        const final = calc && arithmeticProblem(short, calc) ? calcReply(calc, lang) : short;
        return { ...base, reply: final, source, ...(failures.length ? { guard: failures[0] } : {}) };
      }
      failures.push(problem);
    }
    const curatedMode = failures[0] === 'answer_leak_blocked' && mode === 'chat' ? 'hint' : mode;
    return { ...base, reply: curatedReply({ ...ctx, mode: curatedMode }), source: 'curriculum', guard: failures[0] };
  }

  /**
   * Voice chat, streamed: yields each checked sentence as soon as Gemma finishes writing it, so KELA starts speaking
   * after the first sentence instead of the whole reply. A question about a lesson topic gets that lesson's notes
   * (the lookup takes ~0.1 ms, and without notes the 2B model answers maths topics wrongly, e.g. "a fraction is an
   * experiment"); anything else is answered as a plain chatbot (general mode). lessonNotes=false skips the lookup
   * entirely (env VOICE_LESSON_NOTES=0). Each sentence passes
   * the same script/language/repetition checks; a failing sentence ends the reply there. If nothing usable streams
   * (model down, first sentence fails), the normal non-streamed chain answers instead (Gemini fallback, then text).
   * @returns {AsyncGenerator<{text:string, source:string, guard?:string}>}
   */
  async function* chatStream({ message = '', history = [], lang: forcedLang, maxSentences = 3, lessonNotes = true } = {}) {
    if (typeof message !== 'string' || !message.trim() || message.length > 500) throw new TutorInputError('message must be text of at most 500 characters');
    const lang = forcedLang || detectLanguage(message);
    const f = fixedTurn(message, history, lang);
    if (f?.reply) { yield { text: f.reply, source: f.source }; return; }
    if (f?.calc) { // CHAT_MATH=model: a sum must be checked as a whole reply, so it is not streamed
      const r = await respond({ mode: 'chat', message, history, lang });
      yield { text: r.reply, source: r.source, ...(r.guard ? { guard: r.guard } : {}) };
      return;
    }
    let sent = 0, guard = null;
    if (llm?.stream) {
      const cards = lessonNotes ? retriever.retrieve({ message, withholdLeaks: true, k: 2 }).results.map((c) => c.card) : [];
      const { messages } = buildTutorPrompt({ mode: cards.length ? 'chat' : 'general', message, cards, lang, history });
      const prompt = messages.map((m) => m.content).join('\n');
      const check = (text) => {
        if (checkEquations(text).wrong.length || arithmeticProblem(text, null)) return 'wrong_arithmetic';
        const problem = replyProblem(text, { lang, prompt, grounded: false });
        const letters = [...text].filter((ch) => /\p{L}/u.test(ch)).length;
        return problem === 'wrong_language' && letters < 4 ? null : problem; // "10 + 5 = 15។" has no language
      };
      let buf = '', done = false;
      const emit = function* (raw) {
        let text = cleanReply(raw);
        if (sent === 0 && !CHILD_GREETED.test(message)) text = text.replace(GREETING, '').trim(); // "Hello!" alone is dropped
        if (!text) return;
        const problem = check(text);
        if (problem) { guard = problem; done = true; return; }
        sent++;
        yield { text, source: 'model' };
        if (sent >= maxSentences) done = true;
      };
      try {
        for await (const piece of llm.stream(messages, { maxTokens: GENERAL_MAX_TOKENS })) {
          buf += piece;
          let m;
          // a sentence is complete once its end mark is followed by something else
          while (!done && (m = buf.match(/^([\s\S]*?(?:[។!?]+|\n))(?=[^។!?\n])/u))) {
            buf = buf.slice(m[0].length);
            yield* emit(m[1]);
          }
          if (done) break;
        }
        if (!done && buf.trim()) yield* emit(buf);
      } catch (error) {
        logger.error?.('Tutor stream failed:', error.message);
        guard = guard || 'model_unavailable';
      }
    }
    if (sent === 0) {
      const r = await respond({ mode: lessonNotes ? 'chat' : 'general', message, history, lang }); // chat -> general if no card
      yield { text: r.reply, source: r.source, ...(guard || r.guard ? { guard: guard || r.guard } : {}) };
    }
  }

  return { respond, chatStream, retriever };
}
