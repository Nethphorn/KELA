"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HardcodedLesson = HardcodedLesson;
const jsx_runtime_1 = require("react/jsx-runtime");
const react_1 = require("react");
const ExerciseArena_1 = require("./ExerciseArena");
const GalleryStrip_1 = require("./GalleryStrip");
const LessonMeta_1 = require("./LessonMeta");
const TutorCard_1 = require("./TutorCard");
const lesson_1 = require("@/domain/content/lesson");
const SOLVED_SPEECH_KM = '«ពូកែណាស់! ១ (ត្រាទុក) + ២ + ១ = ៤។ ចម្លើយសរុបគឺ ៤២!»';
const SOLVED_SPEECH_EN = 'Now sum the tens: 1 (carry) + 2 + 1 = 4!';
function resolveSpeech(solved, hintShown) {
    if (solved) {
        return { km: SOLVED_SPEECH_KM, en: SOLVED_SPEECH_EN };
    }
    if (hintShown) {
        return {
            km: lesson_1.LESSON_CONTENT.tutor.hintKm,
            en: lesson_1.LESSON_CONTENT.tutor.speechEn,
        };
    }
    return {
        km: lesson_1.LESSON_CONTENT.tutor.speechKm,
        en: lesson_1.LESSON_CONTENT.tutor.speechEn,
    };
}
function HardcodedLesson() {
    const [solved, setSolved] = (0, react_1.useState)(false);
    const [hintShown, setHintShown] = (0, react_1.useState)(false);
    const speech = resolveSpeech(solved, hintShown);
    return ((0, jsx_runtime_1.jsxs)("main", { className: "flex flex-1 flex-col px-gutter-mobile pb-space-xl pt-16", children: [(0, jsx_runtime_1.jsx)(LessonMeta_1.LessonMeta, {}), (0, jsx_runtime_1.jsx)(ExerciseArena_1.ExerciseArena, { onSolve: () => {
                    setSolved(true);
                }, solved: solved }), (0, jsx_runtime_1.jsx)(TutorCard_1.TutorCard, { onHint: () => {
                    setHintShown(true);
                }, speechEn: speech.en, speechKm: speech.km }), (0, jsx_runtime_1.jsx)(GalleryStrip_1.GalleryStrip, {})] }));
}
