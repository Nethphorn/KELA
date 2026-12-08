"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LessonScreen = LessonScreen;
const jsx_runtime_1 = require("react/jsx-runtime");
const react_router_dom_1 = require("react-router-dom");
const HardcodedLesson_1 = require("./lesson/HardcodedLesson");
const QuizLesson_1 = require("./lesson/QuizLesson");
const lessons_1 = require("@/domain/content/lessons");
const LessonHeader_1 = require("@/ui/layout/LessonHeader");
function LessonScreen() {
    const { id } = (0, react_router_dom_1.useParams)();
    const lessonId = id === undefined ? Number.NaN : Number(id);
    const lesson = (0, lessons_1.getLessonQuiz)(lessonId);
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex min-h-dvh flex-col", "data-lesson-id": id, children: [(0, jsx_runtime_1.jsx)(LessonHeader_1.LessonHeader, {}), lesson === undefined ? ((0, jsx_runtime_1.jsx)(HardcodedLesson_1.HardcodedLesson, {})) : ((0, jsx_runtime_1.jsx)(QuizLesson_1.QuizLesson, { lesson: lesson }))] }));
}
