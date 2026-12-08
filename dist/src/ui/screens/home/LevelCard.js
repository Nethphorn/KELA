"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LevelCard = LevelCard;
const jsx_runtime_1 = require("react/jsx-runtime");
const home_1 = require("@/domain/content/home");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
const ProgressBar_1 = require("@/ui/components/ProgressBar");
function LevelGreeting() {
    const { greetingKm, greetingEn, level } = home_1.HOME_CONTENT;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "mb-space-sm flex items-center justify-between gap-space-sm", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex min-w-0 flex-col", children: [(0, jsx_runtime_1.jsx)("span", { className: "truncate text-headline-lg-mobile text-on-surface", children: greetingKm }), (0, jsx_runtime_1.jsx)("span", { className: "text-body-md text-on-surface-variant", children: greetingEn })] }), (0, jsx_runtime_1.jsxs)("div", { className: "flex flex-shrink-0 items-center gap-1 rounded-full bg-primary-fixed px-3 py-1 text-on-primary-fixed shadow-sm", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-sm text-primary", filled: true, name: "auto_awesome" }), (0, jsx_runtime_1.jsx)("span", { className: "text-label-badge uppercase tracking-wider", children: level })] })] }));
}
function LevelExperience() {
    const { levelTitle, xp } = home_1.HOME_CONTENT;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "mt-1 flex flex-col gap-1.5", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between text-label-badge text-on-surface-variant", children: [(0, jsx_runtime_1.jsx)("span", { className: "font-semibold text-primary", children: levelTitle }), (0, jsx_runtime_1.jsxs)("span", { children: [(0, jsx_runtime_1.jsx)("strong", { className: "text-on-surface", children: xp.done }), " / ", xp.total, " XP"] })] }), (0, jsx_runtime_1.jsx)(ProgressBar_1.ProgressBar, { gradient: true, heightClass: "h-3", trackClass: "bg-surface-container", value: xp.percent })] }));
}
function LevelCard() {
    return ((0, jsx_runtime_1.jsxs)("section", { className: "flex flex-col rounded-3xl bg-surface-container-lowest p-space-lg shadow-sm", children: [(0, jsx_runtime_1.jsx)(LevelGreeting, {}), (0, jsx_runtime_1.jsx)(LevelExperience, {})] }));
}
