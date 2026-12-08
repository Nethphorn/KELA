"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const globals_1 = require("@jest/globals");
const quiz_1 = require("../src/domain/quiz");
const ALWAYS_ZERO = () => 0;
function makeQuestion(index) {
    return {
        id: `q${String(index)}`,
        prompt: `prompt ${String(index)}`,
        choices: ['a', 'b', 'c'],
        answer: 'a',
        image: null,
        audioText: null,
    };
}
function makeQuestions(count) {
    const questions = [];
    for (let i = 0; i < count; i += 1) {
        questions.push(makeQuestion(i));
    }
    return questions;
}
(0, globals_1.describe)('createSession', () => {
    (0, globals_1.it)('caps the session at the requested number of questions', () => {
        const session = (0, quiz_1.createSession)(makeQuestions(28), 10, ALWAYS_ZERO);
        (0, globals_1.expect)(session.questions).toHaveLength(10);
    });
    (0, globals_1.it)('never repeats a question', () => {
        const session = (0, quiz_1.createSession)(makeQuestions(28), 10, ALWAYS_ZERO);
        const ids = new Set(session.questions.map((question) => question.id));
        (0, globals_1.expect)(ids.size).toBe(10);
    });
    (0, globals_1.it)('keeps the answer among the shuffled choices', () => {
        const session = (0, quiz_1.createSession)(makeQuestions(3), 3, ALWAYS_ZERO);
        for (const question of session.questions) {
            (0, globals_1.expect)(question.choices).toContain(question.answer);
        }
    });
});
(0, globals_1.describe)('answering', () => {
    (0, globals_1.it)('checks the selected choice against the answer', () => {
        const question = makeQuestion(0);
        (0, globals_1.expect)((0, quiz_1.isCorrect)(question, 'a')).toBe(true);
        (0, globals_1.expect)((0, quiz_1.isCorrect)(question, 'b')).toBe(false);
    });
    (0, globals_1.it)('advances and scores correct answers', () => {
        let session = (0, quiz_1.createSession)(makeQuestions(5), 5, ALWAYS_ZERO);
        const question = (0, quiz_1.currentQuestion)(session);
        if (question === undefined) {
            throw new Error('expected a question');
        }
        session = (0, quiz_1.advance)(session, (0, quiz_1.isCorrect)(question, 'a'));
        (0, globals_1.expect)(session.index).toBe(1);
        (0, globals_1.expect)(session.correct).toBe(1);
        (0, globals_1.expect)((0, quiz_1.isFinished)(session)).toBe(false);
    });
    (0, globals_1.it)('reports a finished session and final result', () => {
        let session = (0, quiz_1.createSession)(makeQuestions(2), 2, ALWAYS_ZERO);
        session = (0, quiz_1.advance)(session, true);
        session = (0, quiz_1.advance)(session, false);
        (0, globals_1.expect)((0, quiz_1.isFinished)(session)).toBe(true);
        (0, globals_1.expect)((0, quiz_1.toResult)(session)).toEqual({ total: 2, correct: 1 });
    });
});
