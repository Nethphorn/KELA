"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.useQuizSession = useQuizSession;
const react_1 = require("react");
const quiz_1 = require("@/domain/quiz");
const QUESTIONS_PER_SESSION = 10;
function progressPercent(index, total) {
    if (total === 0) {
        return 0;
    }
    return Math.round((index / total) * 100);
}
function startSession(lesson) {
    return (0, quiz_1.createSession)(lesson.questions, QUESTIONS_PER_SESSION);
}
function advanceSession(session, selected) {
    const question = (0, quiz_1.currentQuestion)(session);
    if (question === undefined) {
        return session;
    }
    return (0, quiz_1.advance)(session, (0, quiz_1.isCorrect)(question, selected ?? ''));
}
function buildController(session, selected, actions) {
    const result = (0, quiz_1.toResult)(session);
    return {
        question: (0, quiz_1.currentQuestion)(session),
        selected,
        finished: (0, quiz_1.isFinished)(session),
        total: result.total,
        correct: result.correct,
        progress: progressPercent(session.index, result.total),
        isLast: session.index + 1 >= result.total,
        select: actions.select,
        next: actions.next,
        restart: actions.restart,
    };
}
function useQuizSession(lesson) {
    const [session, setSession] = (0, react_1.useState)(() => startSession(lesson));
    const [selected, setSelected] = (0, react_1.useState)(null);
    const next = () => {
        setSession(advanceSession(session, selected));
        setSelected(null);
    };
    const restart = () => {
        setSession(startSession(lesson));
        setSelected(null);
    };
    return buildController(session, selected, {
        select: (choice) => {
            setSelected(choice);
        },
        next,
        restart,
    });
}
