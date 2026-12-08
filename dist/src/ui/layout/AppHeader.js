"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppHeader = AppHeader;
const jsx_runtime_1 = require("react/jsx-runtime");
const assets_1 = require("@/domain/content/assets");
const nav_1 = require("@/domain/content/nav");
const tones_1 = require("@/ui/lib/tones");
function BrandBlock({ section }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-space-xs", children: [(0, jsx_runtime_1.jsx)("img", { alt: "KELA Math Mascot Logo", className: "h-8 w-auto object-contain", src: assets_1.LOGO_URL }), (0, jsx_runtime_1.jsxs)("div", { className: "flex flex-col", children: [(0, jsx_runtime_1.jsx)("span", { className: "text-headline-md leading-none text-primary", children: "KELA Kids" }), (0, jsx_runtime_1.jsx)("span", { className: "mt-0.5 text-label-badge leading-none text-on-surface-variant", children: section })] })] }));
}
function HeaderStats() {
    return ((0, jsx_runtime_1.jsx)("div", { className: "flex items-center gap-space-xs overflow-x-auto py-1", children: nav_1.HEADER_STATS.map((stat) => ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-1 rounded-full bg-surface-container-lowest px-2 py-1 shadow-[0_1px_4px_rgba(0,0,0,0.04)]", children: [(0, jsx_runtime_1.jsx)("span", { className: "text-sm", children: stat.icon }), (0, jsx_runtime_1.jsx)("span", { className: `text-label-badge font-bold ${tones_1.STAT_TONE_CLASS[stat.tone]}`, children: stat.value })] }, stat.id))) }));
}
function ProfileAvatar() {
    return ((0, jsx_runtime_1.jsx)("div", { className: "relative flex-shrink-0", children: (0, jsx_runtime_1.jsx)("div", { className: "rounded-full bg-surface-container-high p-0.5", children: (0, jsx_runtime_1.jsx)("img", { alt: "Profile", className: "h-8 w-8 rounded-full object-cover", src: assets_1.PROFILE_URL }) }) }));
}
function AppHeader({ section }) {
    return ((0, jsx_runtime_1.jsx)("header", { className: "fixed top-0 z-50 w-full pt-safe bg-surface/85 backdrop-blur-xl shadow-[0_2px_12px_rgba(19,27,46,0.03)]", children: (0, jsx_runtime_1.jsxs)("div", { className: "flex h-20 items-center justify-between gap-space-sm px-margin-mobile", children: [(0, jsx_runtime_1.jsx)(BrandBlock, { section: section }), (0, jsx_runtime_1.jsx)(HeaderStats, {}), (0, jsx_runtime_1.jsx)(ProfileAvatar, {})] }) }));
}
