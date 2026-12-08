"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuestCard = QuestCard;
const jsx_runtime_1 = require("react/jsx-runtime");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
const ProgressBar_1 = require("@/ui/components/ProgressBar");
const tones_1 = require("@/ui/lib/tones");
function QuestBody({ quest }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex min-w-0 flex-col", children: [quest.unit === undefined ? null : ((0, jsx_runtime_1.jsx)("span", { className: "text-label-badge text-on-surface-variant", children: quest.unit })), (0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-1.5", children: [(0, jsx_runtime_1.jsx)("span", { className: "truncate text-title-sm font-bold text-on-surface", children: quest.title }), quest.reward === undefined ? null : ((0, jsx_runtime_1.jsx)("span", { className: "rounded-full bg-tertiary px-1.5 py-0.5 text-[10px] font-bold text-on-tertiary", children: quest.reward }))] }), (0, jsx_runtime_1.jsx)("span", { className: "truncate text-body-sm text-on-surface-variant", children: quest.subtitle })] }));
}
function QuestTrailing({ quest }) {
    if (quest.progress === undefined) {
        return ((0, jsx_runtime_1.jsx)("button", { className: "flex-shrink-0 rounded-full bg-tertiary px-3 py-2 text-label-badge font-bold text-on-tertiary shadow-[0_3px_0_0_#492c00] transition-all active:translate-y-0.5 active:shadow-[0_1px_0_0_#492c00]", type: "button", children: quest.action }));
    }
    if (quest.completed) {
        return ((0, jsx_runtime_1.jsxs)("div", { className: "flex flex-shrink-0 items-center gap-1 rounded-full bg-surface-container-high px-2.5 py-1 text-label-badge font-bold text-primary", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-sm", filled: true, name: "check_circle" }), (0, jsx_runtime_1.jsxs)("span", { children: [quest.progress.percent, "%"] })] }));
    }
    return ((0, jsx_runtime_1.jsxs)("span", { className: "flex-shrink-0 rounded-full bg-secondary-fixed px-2.5 py-1 text-label-badge font-bold text-on-secondary-fixed", children: [quest.progress.percent, "% Done"] }));
}
function QuestCard({ quest }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "relative flex flex-col gap-space-sm rounded-3xl bg-surface-container-lowest p-space-md shadow-sm", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex min-w-0 items-center gap-space-sm", children: [(0, jsx_runtime_1.jsx)("div", { className: `flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl ${tones_1.ICON_TONE_CLASS[quest.tone]}`, children: (0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-2xl", filled: true, name: quest.icon }) }), (0, jsx_runtime_1.jsx)(QuestBody, { quest: quest })] }), (0, jsx_runtime_1.jsx)(QuestTrailing, { quest: quest })] }), quest.progress === undefined ? null : ((0, jsx_runtime_1.jsx)(ProgressBar_1.ProgressBar, { heightClass: "h-2", tone: quest.tone, value: quest.progress.percent }))] }));
}
