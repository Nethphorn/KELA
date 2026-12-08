"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LessonMeta = LessonMeta;
const jsx_runtime_1 = require("react/jsx-runtime");
const StepIndicators_1 = require("./StepIndicators");
const lesson_1 = require("@/domain/content/lesson");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
function ProgressMeter({ value }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex w-full items-center gap-space-sm", children: [(0, jsx_runtime_1.jsx)("div", { className: "flex-1 overflow-hidden rounded-full bg-surface-container p-0.5", children: (0, jsx_runtime_1.jsx)("div", { className: "h-full rounded-full bg-primary-container transition-all duration-500 ease-out", style: { width: `${String(value)}%` } }) }), (0, jsx_runtime_1.jsxs)("span", { className: "text-label-badge font-bold text-primary-container", children: [value, "%"] })] }));
}
function XpPill({ reward }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex flex-shrink-0 animate-pulse items-center gap-1.5 rounded-full bg-tertiary-fixed px-3 py-1.5 shadow-sm", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[18px] text-tertiary", filled: true, name: "stars" }), (0, jsx_runtime_1.jsx)("span", { className: "text-title-sm font-bold text-on-tertiary-fixed", children: reward })] }));
}
function LessonTitleRow() {
    const { grade, lessonLabel, titleKm, titleEn, xpReward } = lesson_1.LESSON_CONTENT;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between gap-space-xs", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex min-w-0 flex-col", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-space-xs", children: [(0, jsx_runtime_1.jsx)("span", { className: "rounded-full bg-surface-container px-space-xs py-0.5 text-label-badge uppercase text-primary", children: grade }), (0, jsx_runtime_1.jsx)("span", { className: "text-body-sm text-outline", children: lessonLabel })] }), (0, jsx_runtime_1.jsxs)("h2", { className: "truncate text-headline-md text-on-surface", children: [titleKm, ' ', (0, jsx_runtime_1.jsx)("span", { className: "text-body-sm font-normal text-on-surface-variant", children: titleEn })] })] }), (0, jsx_runtime_1.jsx)(XpPill, { reward: xpReward })] }));
}
function LessonMeta({ progress }) {
    const value = progress ?? lesson_1.LESSON_CONTENT.progress;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex w-full flex-col gap-space-sm pb-space-md pt-space-sm", children: [(0, jsx_runtime_1.jsx)(LessonTitleRow, {}), (0, jsx_runtime_1.jsx)(ProgressMeter, { value: value }), (0, jsx_runtime_1.jsx)(StepIndicators_1.StepIndicators, {})] }));
}
