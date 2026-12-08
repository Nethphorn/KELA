"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuizArena = QuizArena;
const jsx_runtime_1 = require("react/jsx-runtime");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
const CHOICE_STYLE = {
    idle: 'bg-surface-container-lowest text-on-surface hover:bg-surface-container',
    correct: 'bg-emerald-100 text-emerald-900 ring-2 ring-emerald-500',
    wrong: 'bg-rose-100 text-rose-900 ring-2 ring-rose-500',
    muted: 'bg-surface-container-low text-on-surface-variant opacity-70',
};
function resolveState(label, answer, selected) {
    if (selected === null) {
        return 'idle';
    }
    if (label === answer) {
        return 'correct';
    }
    if (label === selected) {
        return 'wrong';
    }
    return 'muted';
}
function ChoiceButton({ label, state, disabled, onSelect }) {
    return ((0, jsx_runtime_1.jsx)("button", { className: `flex min-h-[64px] w-full items-center justify-center rounded-2xl px-4 py-4 text-center text-headline-md font-semibold shadow-sm transition-all active:scale-[0.99] disabled:cursor-default ${CHOICE_STYLE[state]}`, disabled: disabled, onClick: onSelect, type: "button", children: label }));
}
function ChoiceList({ question, selected, onSelect }) {
    return ((0, jsx_runtime_1.jsx)("div", { className: "grid w-full grid-cols-2 gap-space-sm", children: question.choices.map((choice) => ((0, jsx_runtime_1.jsx)(ChoiceButton, { disabled: selected !== null, label: choice, onSelect: () => {
                onSelect(choice);
            }, state: resolveState(choice, question.answer, selected) }, choice))) }));
}
function FeedbackRow({ correct }) {
    const style = correct
        ? 'bg-emerald-100 text-emerald-800'
        : 'bg-rose-100 text-rose-800';
    const label = correct ? 'ត្រូវហើយ! • Correct' : 'មិនត្រូវទេ • Not quite';
    const icon = correct ? 'check_circle' : 'cancel';
    return ((0, jsx_runtime_1.jsxs)("div", { className: `flex items-center gap-1.5 rounded-full px-3 py-1.5 text-label-badge font-bold ${style}`, children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[18px]", filled: true, name: icon }), (0, jsx_runtime_1.jsx)("span", { children: label })] }));
}
function NextButton({ isLast, disabled, onNext }) {
    return ((0, jsx_runtime_1.jsxs)("button", { className: "flex w-full max-w-xs items-center justify-center gap-space-xs rounded-full bg-primary px-space-lg py-3.5 text-title-sm font-bold text-on-primary shadow-lg transition-all hover:bg-primary-container active:translate-y-1 disabled:opacity-40", disabled: disabled, onClick: onNext, type: "button", children: [(0, jsx_runtime_1.jsx)("span", { children: isLast ? 'មើលពិន្ទុ • See score' : 'បន្ត • Next' }), (0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[20px]", name: "arrow_forward" })] }));
}
function ArenaBadge() {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "inline-flex items-center gap-1.5 rounded-full bg-tertiary-fixed px-3 py-1 text-label-badge text-on-tertiary-fixed shadow-sm", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[16px] text-tertiary-container", filled: true, name: "auto_awesome" }), (0, jsx_runtime_1.jsx)("span", { children: "\u1787\u17D2\u179A\u17BE\u179F\u179A\u17BE\u179F\u1785\u1798\u17D2\u179B\u17BE\u1799 \u2022 Choose the answer" })] }));
}
/** Hint + read-aloud controls anchored to the bottom of the arena card. */
function ArenaActions({ onHint, onReadAloud }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex w-full items-center gap-space-xs border-t border-outline-variant/40 pt-space-md", children: [(0, jsx_runtime_1.jsxs)("button", { className: "flex flex-1 items-center justify-center gap-1 rounded-full bg-surface-container px-3 py-2 text-title-sm text-on-surface transition-all hover:bg-surface-container-high active:scale-95", onClick: onHint, type: "button", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[18px] text-tertiary", name: "lightbulb" }), (0, jsx_runtime_1.jsx)("span", { children: "\u179F\u17BB\u17C6\u1787\u17C6\u1793\u17BD\u1799 (Hint)" })] }), (0, jsx_runtime_1.jsxs)("button", { className: "flex flex-1 items-center justify-center gap-1 rounded-full bg-primary-fixed px-3 py-2 text-title-sm text-on-primary-fixed transition-all hover:bg-primary-fixed-dim active:scale-95", onClick: onReadAloud, type: "button", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[18px] text-primary", name: "volume_up" }), (0, jsx_runtime_1.jsx)("span", { children: "\u17A2\u17B6\u1793\u1787\u17B6\u179F\u17C6\u17A1\u17C1\u1784" })] })] }));
}
function QuizArena({ question, selected, onSelect, onNext, onHint, onReadAloud, isLast, }) {
    const answered = selected !== null;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "relative flex w-full flex-col items-center gap-space-lg overflow-hidden rounded-3xl bg-surface-container-lowest p-space-lg shadow-xl", children: [(0, jsx_runtime_1.jsx)(ArenaBadge, {}), (0, jsx_runtime_1.jsx)("h3", { className: "text-center text-headline-md leading-snug text-on-surface", children: question.prompt }), (0, jsx_runtime_1.jsx)(ChoiceList, { question: question, selected: selected, onSelect: onSelect }), answered ? (0, jsx_runtime_1.jsx)(FeedbackRow, { correct: selected === question.answer }) : null, (0, jsx_runtime_1.jsx)(NextButton, { disabled: !answered, isLast: isLast, onNext: onNext }), (0, jsx_runtime_1.jsx)(ArenaActions, { onHint: onHint, onReadAloud: onReadAloud })] }));
}
