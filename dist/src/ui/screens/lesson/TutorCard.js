"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TutorCard = TutorCard;
const jsx_runtime_1 = require("react/jsx-runtime");
const lesson_1 = require("@/domain/content/lesson");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
function TutorAvatar() {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "relative flex-shrink-0", children: [(0, jsx_runtime_1.jsx)("div", { className: "flex h-12 w-12 items-center justify-center rounded-full bg-primary-fixed shadow-sm", children: (0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[28px] text-primary", filled: true, name: "smart_toy" }) }), (0, jsx_runtime_1.jsx)("div", { className: "absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-tertiary-fixed shadow-sm", children: (0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[12px] text-tertiary", name: "volume_up" }) })] }));
}
function SpeechBox({ speechKm, speechEn }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "mt-1 rounded-2xl bg-surface-container-low p-space-sm", children: [(0, jsx_runtime_1.jsx)("p", { className: "text-body-md leading-snug text-on-surface", children: speechKm }), (0, jsx_runtime_1.jsx)("p", { className: "mt-1 text-body-sm text-on-surface-variant", children: speechEn })] }));
}
function TutorActions({ onHint, onReadAloud }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-space-xs pt-1", children: [(0, jsx_runtime_1.jsxs)("button", { className: "flex flex-1 items-center justify-center gap-1 rounded-full bg-surface-container px-3 py-2 text-title-sm text-on-surface transition-all hover:bg-surface-container-high active:scale-95", onClick: onHint, type: "button", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[18px] text-tertiary", name: "lightbulb" }), (0, jsx_runtime_1.jsx)("span", { children: "\u179F\u17BB\u17C6\u1787\u17C6\u1793\u17BD\u1799 (Hint)" })] }), (0, jsx_runtime_1.jsxs)("button", { className: "flex flex-1 items-center justify-center gap-1 rounded-full bg-primary-fixed px-3 py-2 text-title-sm text-on-primary-fixed transition-all hover:bg-primary-fixed-dim active:scale-95", onClick: onReadAloud, type: "button", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[18px] text-primary", name: "volume_up" }), (0, jsx_runtime_1.jsx)("span", { children: "\u17A2\u17B6\u1793\u1787\u17B6\u179F\u17C6\u17A1\u17C1\u1784" })] })] }));
}
function TutorCard({ speechKm, speechEn, onHint, onReadAloud, }) {
    const { tutor } = lesson_1.LESSON_CONTENT;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "relative mt-space-md flex w-full flex-col gap-space-sm overflow-hidden rounded-3xl bg-surface-container-lowest p-space-md shadow-md", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-start gap-space-sm", children: [(0, jsx_runtime_1.jsx)(TutorAvatar, {}), (0, jsx_runtime_1.jsxs)("div", { className: "min-w-0 flex-1", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between", children: [(0, jsx_runtime_1.jsx)("span", { className: "text-title-sm font-bold text-primary", children: tutor.name }), (0, jsx_runtime_1.jsx)("span", { className: "rounded-full bg-secondary-fixed px-2 py-0.5 text-label-badge font-semibold text-on-secondary-fixed", children: tutor.badge })] }), (0, jsx_runtime_1.jsx)(SpeechBox, { speechEn: speechEn, speechKm: speechKm })] })] }), (0, jsx_runtime_1.jsx)(TutorActions, { onHint: onHint, onReadAloud: onReadAloud })] }));
}
