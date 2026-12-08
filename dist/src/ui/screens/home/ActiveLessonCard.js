"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ActiveLessonCard = ActiveLessonCard;
const jsx_runtime_1 = require("react/jsx-runtime");
const home_1 = require("@/domain/content/home");
const ChunkyButton_1 = require("@/ui/components/ChunkyButton");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
const ProgressBar_1 = require("@/ui/components/ProgressBar");
function LessonStateRow() {
    const { activeLesson } = home_1.HOME_CONTENT;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-2", children: [(0, jsx_runtime_1.jsx)("span", { className: "h-2.5 w-2.5 animate-pulse rounded-full bg-secondary-container" }), (0, jsx_runtime_1.jsx)("span", { className: "text-label-badge font-bold uppercase tracking-wide text-secondary", children: "\u1780\u17C6\u1796\u17BB\u1784\u179F\u17B7\u1780\u17D2\u179F\u17B6 \u2022 Continue Active Lesson" })] }), (0, jsx_runtime_1.jsx)("span", { className: "rounded-full bg-secondary-fixed px-2.5 py-1 text-label-badge font-bold text-on-secondary-fixed", children: activeLesson.unit })] }));
}
function LessonIdentity() {
    const { activeLesson } = home_1.HOME_CONTENT;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "mt-1 flex items-start gap-space-sm", children: [(0, jsx_runtime_1.jsx)("div", { className: "flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-primary-fixed text-primary shadow-sm", children: (0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-2xl", filled: true, name: activeLesson.icon }) }), (0, jsx_runtime_1.jsxs)("div", { className: "flex min-w-0 flex-1 flex-col", children: [(0, jsx_runtime_1.jsx)("h2", { className: "truncate text-headline-md text-on-surface", children: activeLesson.titleKm }), (0, jsx_runtime_1.jsx)("span", { className: "truncate text-body-sm text-on-surface-variant", children: activeLesson.titleEn })] })] }));
}
function LessonProgress() {
    const { activeLesson } = home_1.HOME_CONTENT;
    const { progress } = activeLesson;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "mt-2 flex flex-col gap-1.5", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between text-label-badge", children: [(0, jsx_runtime_1.jsx)("span", { className: "text-on-surface-variant", children: activeLesson.subtitle }), (0, jsx_runtime_1.jsxs)("span", { className: "font-bold text-primary", children: [progress.percent, "% (", progress.done, "/", progress.total, ")"] })] }), (0, jsx_runtime_1.jsx)(ProgressBar_1.ProgressBar, { value: progress.percent })] }));
}
function ActiveLessonCard() {
    return ((0, jsx_runtime_1.jsxs)("section", { className: "relative flex flex-col gap-space-sm overflow-hidden rounded-3xl bg-surface-container-lowest p-space-lg shadow-sm", children: [(0, jsx_runtime_1.jsx)(LessonStateRow, {}), (0, jsx_runtime_1.jsx)(LessonIdentity, {}), (0, jsx_runtime_1.jsx)(LessonProgress, {}), (0, jsx_runtime_1.jsx)(ChunkyButton_1.ChunkyButton, { className: "mt-2 w-full py-3", icon: "play_arrow", iconFilled: true, children: "Resume Lesson \u2022 \u1794\u1793\u17D2\u178F\u1780\u17B6\u179A\u179A\u17C0\u1793" })] }));
}
