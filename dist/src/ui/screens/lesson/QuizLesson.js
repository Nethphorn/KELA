"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuizLesson = QuizLesson;
const jsx_runtime_1 = require("react/jsx-runtime");
const LessonMeta_1 = require("./LessonMeta");
const QuizArena_1 = require("./QuizArena");
const QuizResult_1 = require("./QuizResult");
const useQuizSession_1 = require("@/ui/lib/useQuizSession");
const useTextToSpeech_1 = require("@/ui/lib/useTextToSpeech");
const IDLE_SPEECH_KM = 'សាកគិតមើល! ជ្រើសរើសចម្លើយដែលត្រឹមត្រូវ។';
function QuizShell({ children, progress }) {
    return ((0, jsx_runtime_1.jsxs)("main", { className: "flex flex-1 flex-col px-gutter-mobile pb-space-xl pt-16", children: [(0, jsx_runtime_1.jsx)(LessonMeta_1.LessonMeta, { progress: progress }), children] }));
}
function QuizPlaying({ quiz, onReadAloud }) {
    if (quiz.question === undefined) {
        return null;
    }
    return ((0, jsx_runtime_1.jsx)(QuizShell, { progress: quiz.progress, children: (0, jsx_runtime_1.jsx)(QuizArena_1.QuizArena, { isLast: quiz.isLast, onHint: onReadAloud, onNext: quiz.next, onReadAloud: onReadAloud, onSelect: quiz.select, question: quiz.question, selected: quiz.selected }) }));
}
function QuizDone({ quiz }) {
    return ((0, jsx_runtime_1.jsx)(QuizShell, { progress: quiz.progress, children: (0, jsx_runtime_1.jsx)(QuizResult_1.QuizResult, { correct: quiz.correct, onReplay: quiz.restart, total: quiz.total }) }));
}
function QuizLesson({ lesson }) {
    const quiz = (0, useQuizSession_1.useQuizSession)(lesson);
    const readAloud = (0, useTextToSpeech_1.useTextToSpeech)();
    const speechText = quiz.question?.prompt ?? IDLE_SPEECH_KM;
    const readCurrent = () => {
        readAloud(speechText);
    };
    if (quiz.finished) {
        return (0, jsx_runtime_1.jsx)(QuizDone, { quiz: quiz });
    }
    return (0, jsx_runtime_1.jsx)(QuizPlaying, { onReadAloud: readCurrent, quiz: quiz });
}
