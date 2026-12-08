"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LessonQuestCard = LessonQuestCard;
const jsx_runtime_1 = require("react/jsx-runtime");
const useLessonLink_1 = require("./useLessonLink");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
const lessonAccents_1 = require("@/ui/lib/lessonAccents");
/** Top row: icon tile + optional status pill. */
function QuestHeaderRow({ item, styles }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-start justify-between", children: [(0, jsx_runtime_1.jsx)("div", { className: `grid h-14 w-14 place-items-center rounded-2xl ${styles.tileBg}`, children: (0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: `text-[28px] ${styles.tileText}`, filled: true, name: item.icon }) }), item.statusLabel === '' ? null : ((0, jsx_runtime_1.jsxs)("span", { className: `flex items-center gap-1.5 rounded-full px-3 py-1 text-title-sm font-bold ${styles.statusPill}`, children: [item.status === 'completed' ? ((0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[16px]", filled: true, name: "check_circle" })) : null, (0, jsx_runtime_1.jsx)("span", { className: "font-khmer", children: item.statusLabel })] }))] }));
}
/** Unit label + lesson count row. */
function QuestUnitRow({ item, styles }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "mt-4 flex items-center justify-between", children: [(0, jsx_runtime_1.jsx)("span", { className: `text-body-sm font-bold font-khmer ${styles.unitText}`, children: item.unitLabel }), (0, jsx_runtime_1.jsx)("span", { className: "text-body-sm font-semibold text-on-surface-variant font-khmer", children: item.lessonCountLabel })] }));
}
/** Khmer title, Latin subtitle, and optional description. */
function QuestTitleBlock({ item, styles }) {
    return ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)("h3", { className: "mt-1 text-headline-md font-extrabold text-on-surface font-khmer", children: item.titleKhmer }), (0, jsx_runtime_1.jsx)("p", { className: `mt-0.5 text-body-sm font-bold ${styles.unitText}`, children: item.subtitleLatin }), item.description === undefined ? null : ((0, jsx_runtime_1.jsx)("p", { className: "mt-1 text-body-sm text-on-surface-variant font-khmer", children: item.description }))] }));
}
/** Progress bar plus the optional label/fraction row beneath it. */
function QuestProgress({ item, styles }) {
    const hasLabels = item.progressLabelKhmer !== '' || item.progressFractionLabel !== '';
    return ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsx)("div", { className: "mt-5 h-2.5 w-full overflow-hidden rounded-full bg-surface-container-high", children: (0, jsx_runtime_1.jsx)("div", { className: `h-full rounded-full ${styles.bar}`, style: { width: `${String(item.progressPercent)}%` } }) }), hasLabels ? ((0, jsx_runtime_1.jsxs)("div", { className: "mt-2 flex items-center justify-between", children: [(0, jsx_runtime_1.jsx)("span", { className: `text-body-sm font-bold font-khmer ${styles.fractionText}`, children: item.progressLabelKhmer }), (0, jsx_runtime_1.jsx)("span", { className: `text-body-sm font-extrabold ${styles.fractionText}`, children: item.progressFractionLabel })] })) : null] }));
}
/** The static inner content shared by clickable and plain cards. */
function QuestCardBody({ item, styles }) {
    return ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [item.ribbonLabel === undefined ? null : ((0, jsx_runtime_1.jsx)("div", { className: "absolute right-0 top-0 flex items-center gap-1 rounded-bl-xl bg-gradient-to-r from-quest-orange to-secondary px-3 py-1.5 text-label-badge font-bold text-on-secondary", children: (0, jsx_runtime_1.jsx)("span", { className: "font-khmer", children: item.ribbonLabel }) })), (0, jsx_runtime_1.jsx)(QuestHeaderRow, { item: item, styles: styles }), (0, jsx_runtime_1.jsx)(QuestUnitRow, { item: item, styles: styles }), (0, jsx_runtime_1.jsx)(QuestTitleBlock, { item: item, styles: styles }), (0, jsx_runtime_1.jsx)(QuestProgress, { item: item, styles: styles }), item.lessonId === undefined ? null : ((0, jsx_runtime_1.jsx)("p", { className: "mt-4 text-body-sm font-extrabold text-quest-orange font-khmer", children: "\u1785\u17BB\u1785\u178A\u17BE\u1798\u17D2\u1794\u17B8\u1785\u17B6\u1794\u17CB\u1795\u17D2\u178F\u17BE\u1798\u1798\u17C1\u179A\u17C0\u1793 \u2022 Tap to start lesson \u2192" }))] }));
}
function LessonQuestCard({ item }) {
    const styles = lessonAccents_1.LESSON_ACCENT[item.accent];
    const isCurrent = item.status === 'current';
    const { hasLesson, linkProps } = (0, useLessonLink_1.useLessonLink)(item.lessonId);
    const ring = isCurrent ? 'ring-2 ring-primary/40' : 'ring-1 ring-black/5';
    const clickable = hasLesson
        ? 'cursor-pointer transition hover:-translate-y-0.5 hover:ring-2 hover:ring-quest-orange focus-within:ring-2 focus-within:ring-quest-orange'
        : '';
    return ((0, jsx_runtime_1.jsx)("article", { className: `relative overflow-hidden rounded-2xl bg-surface-container-lowest p-space-md ${ring} ${clickable}`, ...linkProps, children: (0, jsx_runtime_1.jsx)(QuestCardBody, { item: item, styles: styles }) }));
}
