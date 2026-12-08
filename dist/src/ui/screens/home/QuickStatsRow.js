"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuickStatsRow = QuickStatsRow;
const jsx_runtime_1 = require("react/jsx-runtime");
const home_1 = require("@/domain/content/home");
const tones_1 = require("@/ui/lib/tones");
function QuickStatsRow() {
    return ((0, jsx_runtime_1.jsx)("section", { className: "grid grid-cols-3 gap-2", children: home_1.HOME_CONTENT.quickStats.map((stat) => ((0, jsx_runtime_1.jsxs)("div", { className: "flex flex-col items-center justify-center rounded-2xl bg-surface-container-lowest p-2.5 text-center shadow-sm", children: [(0, jsx_runtime_1.jsx)("span", { className: "mb-0.5 text-xl", children: stat.icon }), (0, jsx_runtime_1.jsx)("span", { className: `text-headline-md leading-none ${tones_1.STAT_TONE_CLASS[stat.tone]}`, children: stat.value }), (0, jsx_runtime_1.jsx)("span", { className: "mt-1 text-label-badge text-on-surface-variant", children: stat.label })] }, stat.id))) }));
}
