"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.StepIndicators = StepIndicators;
const jsx_runtime_1 = require("react/jsx-runtime");
const lesson_1 = require("@/domain/content/lesson");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
function stepPillClass(step) {
    if (step.state === 'active') {
        return 'bg-primary text-on-primary shadow-sm';
    }
    if (step.state === 'done') {
        return 'bg-surface-container text-on-surface-variant opacity-80';
    }
    return 'bg-surface-container text-on-surface-variant opacity-60';
}
function StepIndicators() {
    return ((0, jsx_runtime_1.jsx)("div", { className: "no-scrollbar flex items-center gap-2 overflow-x-auto py-1", children: lesson_1.LESSON_CONTENT.steps.map((step) => ((0, jsx_runtime_1.jsxs)("div", { className: `flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-label-badge ${stepPillClass(step)}`, children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[14px]", filled: step.state === 'active', name: step.icon }), (0, jsx_runtime_1.jsxs)("span", { children: [step.id, ". ", step.label] })] }, step.id))) }));
}
