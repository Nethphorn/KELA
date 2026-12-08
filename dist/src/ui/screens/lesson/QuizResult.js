"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuizResult = QuizResult;
const jsx_runtime_1 = require("react/jsx-runtime");
const react_router_dom_1 = require("react-router-dom");
const ChunkyButton_1 = require("@/ui/components/ChunkyButton");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
function starsFor(correct, total) {
    if (total === 0) {
        return 0;
    }
    const ratio = correct / total;
    if (ratio >= 1) {
        return 3;
    }
    if (ratio >= 0.7) {
        return 2;
    }
    if (ratio >= 0.4) {
        return 1;
    }
    return 0;
}
function Stars({ count }) {
    return ((0, jsx_runtime_1.jsx)("div", { className: "flex items-center gap-1", children: [0, 1, 2].map((slot) => ((0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: `text-[36px] ${slot < count ? 'text-tertiary' : 'text-outline-variant'}`, filled: slot < count, name: "star" }, slot))) }));
}
function ResultScore({ correct, total }) {
    return ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[56px] text-tertiary", filled: true, name: "emoji_events" }), (0, jsx_runtime_1.jsx)("h3", { className: "text-headline-md text-on-surface", children: "\u1785\u1794\u17CB\u1798\u17C1\u179A\u17C0\u1793! \u2022 Lesson complete" }), (0, jsx_runtime_1.jsxs)("p", { className: "text-display-hero-mobile font-extrabold text-primary", children: [correct, " / ", total] })] }));
}
function ResultActions({ onReplay }) {
    const navigate = (0, react_router_dom_1.useNavigate)();
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex w-full max-w-xs flex-col gap-space-xs", children: [(0, jsx_runtime_1.jsx)(ChunkyButton_1.ChunkyButton, { className: "w-full", icon: "replay", onClick: onReplay, tone: "primary", children: "\u179B\u17C1\u1784\u1798\u17D2\u178F\u1784\u1791\u17C0\u178F \u2022 Play again" }), (0, jsx_runtime_1.jsx)("button", { className: "w-full rounded-full bg-surface-container px-4 py-3 text-title-sm font-semibold text-on-surface transition-all hover:bg-surface-container-high active:scale-95", onClick: () => {
                    void navigate(-1);
                }, type: "button", children: "\u178F\u17D2\u179A\u17A1\u1794\u17CB\u1780\u17D2\u179A\u17C4\u1799 \u2022 Back" })] }));
}
function QuizResult({ total, correct, onReplay }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "relative flex w-full flex-col items-center gap-space-lg overflow-hidden rounded-3xl bg-surface-container-lowest p-space-lg text-center shadow-xl", children: [(0, jsx_runtime_1.jsx)(ResultScore, { correct: correct, total: total }), (0, jsx_runtime_1.jsx)(Stars, { count: starsFor(correct, total) }), (0, jsx_runtime_1.jsx)(ResultActions, { onReplay: onReplay })] }));
}
