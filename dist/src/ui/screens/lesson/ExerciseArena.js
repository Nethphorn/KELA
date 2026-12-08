"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ExerciseArena = ExerciseArena;
const jsx_runtime_1 = require("react/jsx-runtime");
const CalculationBoard_1 = require("./CalculationBoard");
const lesson_1 = require("@/domain/content/lesson");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
function ExercisePrompt() {
    const { stepTag, promptKm, promptEn } = lesson_1.LESSON_CONTENT;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex w-full flex-col items-center gap-space-xs text-center", children: [(0, jsx_runtime_1.jsxs)("div", { className: "inline-flex items-center gap-1.5 rounded-full bg-tertiary-fixed px-3 py-1 text-label-badge text-on-tertiary-fixed shadow-sm", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[16px] text-tertiary-container", filled: true, name: "auto_awesome" }), (0, jsx_runtime_1.jsx)("span", { children: stepTag })] }), (0, jsx_runtime_1.jsx)("h3", { className: "mt-1 text-display-hero-mobile text-on-surface", children: promptKm }), (0, jsx_runtime_1.jsx)("p", { className: "max-w-sm text-body-md text-on-surface-variant", children: promptEn })] }));
}
function ExerciseArena({ solved, onSolve }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "relative flex w-full flex-col items-center gap-space-lg overflow-hidden rounded-3xl bg-surface-container-lowest p-space-lg shadow-xl", children: [(0, jsx_runtime_1.jsx)(ExercisePrompt, {}), (0, jsx_runtime_1.jsx)(CalculationBoard_1.CalculationBoard, { onSolve: onSolve, solved: solved }), (0, jsx_runtime_1.jsxs)("button", { className: "flex w-full max-w-xs items-center justify-center gap-space-xs rounded-full bg-primary px-space-lg py-3.5 text-title-sm font-bold text-on-primary shadow-lg transition-all hover:bg-primary-container active:translate-y-1", onClick: onSolve, type: "button", children: [(0, jsx_runtime_1.jsx)("span", { children: solved ? 'បន្តទៅលំហាត់បន្ទាប់ • Next Quest' : 'យល់ហើយ! • Got it!' }), (0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[20px]", name: solved ? 'celebration' : 'arrow_forward' })] })] }));
}
