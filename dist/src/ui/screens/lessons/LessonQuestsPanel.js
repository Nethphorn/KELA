"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LessonQuestsPanel = LessonQuestsPanel;
const jsx_runtime_1 = require("react/jsx-runtime");
const LessonQuestCard_1 = require("./LessonQuestCard");
/** Left column: scrollable list of lesson quest cards under a header. */
function LessonQuestsPanel({ items, activeCount, }) {
    return ((0, jsx_runtime_1.jsxs)("section", { className: "flex min-h-0 flex-col rounded-3xl bg-surface-container-lowest/80 p-space-lg ring-1 ring-black/5", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between", children: [(0, jsx_runtime_1.jsx)("h2", { className: "text-headline-md font-extrabold text-on-surface", children: "Today's Quests & Worlds" }), (0, jsx_runtime_1.jsxs)("span", { className: "rounded-full bg-quest-green-soft px-3 py-1 text-title-sm font-bold text-quest-green", children: [activeCount, " Active"] })] }), (0, jsx_runtime_1.jsx)("div", { className: "mt-4 flex flex-col gap-space-md", children: items.map((item) => ((0, jsx_runtime_1.jsx)(LessonQuestCard_1.LessonQuestCard, { item: item }, item.id))) })] }));
}
