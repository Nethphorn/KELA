"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LessonSidebar = LessonSidebar;
const jsx_runtime_1 = require("react/jsx-runtime");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
/** XP progress label + bar for the companion. */
function XpProgress({ current, max }) {
    const pct = Math.round((current / max) * 100);
    return ((0, jsx_runtime_1.jsxs)(jsx_runtime_1.Fragment, { children: [(0, jsx_runtime_1.jsxs)("div", { className: "mt-4 flex items-center justify-between", children: [(0, jsx_runtime_1.jsx)("span", { className: "text-body-sm font-bold text-on-surface-variant", children: "XP Progress" }), (0, jsx_runtime_1.jsxs)("span", { className: "text-body-sm font-extrabold text-on-surface", children: [current, " / ", max, " XP"] })] }), (0, jsx_runtime_1.jsx)("div", { className: "mt-2 h-2.5 w-full overflow-hidden rounded-full bg-surface-container-high", children: (0, jsx_runtime_1.jsx)("div", { className: "h-full rounded-full bg-gradient-to-r from-secondary-fixed-dim to-secondary", style: { width: `${String(pct)}%` } }) })] }));
}
/** Equipped-pet row inside the Math Pets card. */
function EquippedPetRow({ sidebar }) {
    const { equippedPet } = sidebar;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "mt-4 flex items-center gap-3 rounded-2xl bg-surface-container-lowest p-3 ring-1 ring-black/5", children: [(0, jsx_runtime_1.jsxs)("div", { className: "relative", children: [(0, jsx_runtime_1.jsx)("div", { className: "grid h-12 w-12 place-items-center rounded-xl bg-gradient-to-br from-sky-200 to-indigo-200 text-xl", children: equippedPet.emoji }), (0, jsx_runtime_1.jsx)("span", { className: "absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-brand-blue text-[10px] font-bold text-on-primary ring-2 ring-white", children: equippedPet.level })] }), (0, jsx_runtime_1.jsxs)("div", { className: "min-w-0", children: [(0, jsx_runtime_1.jsx)("span", { className: "inline-flex items-center gap-1 rounded-full bg-quest-green-soft px-2 py-0.5 text-body-sm font-bold text-quest-green", children: "Equipped \u2694\uFE0F" }), (0, jsx_runtime_1.jsx)("p", { className: "mt-1 text-body-sm font-bold text-on-surface", children: equippedPet.name })] })] }));
}
/** Math Pets title row with the active-count pill. */
function PetsHeaderRow({ sidebar }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between", children: [(0, jsx_runtime_1.jsxs)("h2", { className: "flex items-center gap-1.5 text-headline-md font-extrabold text-on-surface", children: ["My Math Pets", (0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[18px] text-brand-blue", filled: true, name: "pets" })] }), (0, jsx_runtime_1.jsxs)("span", { className: "rounded-full bg-brand-blue-soft px-3 py-1 text-body-sm font-bold text-brand-blue", children: [sidebar.petsActiveCount, " Active"] })] }));
}
/** Companion avatar row with name and role. */
function CompanionHeader({ sidebar }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-3", children: [(0, jsx_runtime_1.jsxs)("div", { className: "relative", children: [(0, jsx_runtime_1.jsx)("div", { className: "grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-sky-200 to-indigo-200 text-2xl", children: "\uD83D\uDC32" }), (0, jsx_runtime_1.jsx)("span", { className: "absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-brand-blue text-[10px] font-bold text-on-primary ring-2 ring-white", children: sidebar.companionLevel })] }), (0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsxs)("p", { className: "flex items-center gap-1 text-title-sm font-extrabold text-on-surface", children: [sidebar.companionName, " ", (0, jsx_runtime_1.jsx)("span", { className: "text-body-sm", children: "\u2728" })] }), (0, jsx_runtime_1.jsx)("p", { className: "text-body-sm font-bold text-brand-blue", children: sidebar.companionRole })] })] }));
}
/** "My Math Pets" card: equipped pet row, boost pill, sanctuary CTA. */
function PetsCard({ sidebar }) {
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rounded-3xl bg-primary-fixed/60 p-space-lg ring-1 ring-primary-fixed-dim/60", children: [(0, jsx_runtime_1.jsx)(PetsHeaderRow, { sidebar: sidebar }), (0, jsx_runtime_1.jsx)(EquippedPetRow, { sidebar: sidebar }), (0, jsx_runtime_1.jsxs)("div", { className: "mt-3 flex items-center gap-2 rounded-xl bg-surface-container-lowest/70 px-3 py-2.5 ring-1 ring-black/5", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[18px] text-secondary", filled: true, name: "bolt" }), (0, jsx_runtime_1.jsx)("span", { className: "text-body-sm font-bold text-on-surface-variant", children: sidebar.boostLabel })] }), (0, jsx_runtime_1.jsx)("button", { className: "mt-4 w-full rounded-xl bg-brand-blue py-3 text-body-sm font-extrabold text-on-primary shadow-sm transition hover:bg-primary-container", type: "button", children: "Visit Pet Sanctuary \uD83C\uDFF0" })] }));
}
/** "Up Next" card showing the next scheduled challenge. */
function UpNextCard({ sidebar }) {
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rounded-3xl bg-surface-container-lowest p-space-lg ring-1 ring-black/5", children: [(0, jsx_runtime_1.jsx)("h2", { className: "text-label-badge font-extrabold uppercase tracking-wider text-on-surface-variant", children: "Up Next" }), (0, jsx_runtime_1.jsxs)("div", { className: "mt-3 flex items-center gap-3 rounded-2xl bg-secondary-fixed/60 p-3 ring-1 ring-secondary-fixed", children: [(0, jsx_runtime_1.jsx)("div", { className: "grid h-11 w-11 place-items-center rounded-xl bg-secondary-fixed", children: (0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[20px] text-secondary", filled: true, name: "bolt" }) }), (0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsx)("p", { className: "text-title-sm font-extrabold text-on-surface", children: sidebar.upNextTitle }), (0, jsx_runtime_1.jsx)("p", { className: "text-body-sm font-semibold text-on-surface-variant", children: sidebar.upNextSubtitle })] })] })] }));
}
/** Companion card with avatar, role, and XP progress bar. */
function CompanionCard({ sidebar }) {
    return ((0, jsx_runtime_1.jsxs)("section", { className: "rounded-3xl bg-surface-container-lowest p-space-lg ring-1 ring-black/5", children: [(0, jsx_runtime_1.jsx)(CompanionHeader, { sidebar: sidebar }), (0, jsx_runtime_1.jsx)(XpProgress, { current: sidebar.companionXpCurrent, max: sidebar.companionXpMax })] }));
}
function LessonSidebar({ sidebar }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex flex-col gap-space-lg", children: [(0, jsx_runtime_1.jsx)(PetsCard, { sidebar: sidebar }), (0, jsx_runtime_1.jsx)(UpNextCard, { sidebar: sidebar }), (0, jsx_runtime_1.jsx)(CompanionCard, { sidebar: sidebar })] }));
}
