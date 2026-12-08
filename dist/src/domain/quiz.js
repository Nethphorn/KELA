"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createSession = createSession;
exports.currentQuestion = currentQuestion;
exports.isCorrect = isCorrect;
exports.advance = advance;
exports.isFinished = isFinished;
exports.toResult = toResult;
function shuffle(items, random) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        const swap = copy[i];
        copy[i] = copy[j];
        copy[j] = swap;
    }
    return copy;
}
function prepare(question, random) {
    return { ...question, choices: shuffle(question.choices, random) };
}
function createSession(questions, count, random = Math.random) {
    const picked = shuffle(questions, random).slice(0, count);
    return {
        questions: picked.map((question) => prepare(question, random)),
        index: 0,
        correct: 0,
    };
}
function currentQuestion(session) {
    return session.questions[session.index];
}
function isCorrect(question, choice) {
    return question.answer === choice;
}
function advance(session, wasCorrect) {
    const score = wasCorrect ? session.correct + 1 : session.correct;
    return { ...session, index: session.index + 1, correct: score };
}
function isFinished(session) {
    return session.index >= session.questions.length;
}
function toResult(session) {
    return { total: session.questions.length, correct: session.correct };
}
