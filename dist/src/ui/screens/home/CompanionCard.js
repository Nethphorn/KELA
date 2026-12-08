"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CompanionCard = CompanionCard;
const jsx_runtime_1 = require("react/jsx-runtime");
const react_1 = require("react");
const home_1 = require("@/domain/content/home");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
function CompanionImage({ companion }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "relative flex h-16 w-16 flex-shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-primary-fixed", children: [(0, jsx_runtime_1.jsx)("img", { alt: companion.imageAlt, className: "h-full w-full object-cover", src: companion.imageUrl }), (0, jsx_runtime_1.jsx)("span", { className: "absolute bottom-0 right-0 rounded-tl-lg bg-primary px-1.5 py-0.5 text-[10px] font-bold text-on-primary", children: companion.level })] }));
}
function CompanionDetails({ companion }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex min-w-0 flex-1 flex-col", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-1", children: [(0, jsx_runtime_1.jsx)("span", { className: "truncate text-title-sm font-bold text-on-surface", children: companion.name }), (0, jsx_runtime_1.jsx)("span", { className: "text-sm", children: "\u2728" })] }), (0, jsx_runtime_1.jsxs)("div", { className: "mt-0.5 flex w-fit items-center gap-1 rounded-md bg-tertiary-fixed px-2 py-0.5 text-label-badge text-tertiary-container", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-xs", name: "bolt" }), (0, jsx_runtime_1.jsx)("span", { children: companion.boost })] }), (0, jsx_runtime_1.jsx)("span", { className: "mt-1 text-body-sm text-on-surface-variant", children: companion.status })] }));
}
function CompanionProfile({ companion }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-space-md rounded-2xl bg-surface-container-lowest p-3 shadow-sm", children: [(0, jsx_runtime_1.jsx)(CompanionImage, { companion: companion }), (0, jsx_runtime_1.jsx)(CompanionDetails, { companion: companion })] }));
}
function FeedButton() {
    const [fed, setFed] = (0, react_1.useState)(false);
    const handleFeed = () => {
        setFed(true);
        setTimeout(() => {
            setFed(false);
        }, 1500);
    };
    const toneClass = fed
        ? 'bg-secondary-fixed'
        : 'bg-surface-container-lowest text-on-surface hover:bg-surface-container-high';
    return ((0, jsx_runtime_1.jsxs)("button", { className: `flex items-center justify-center gap-1.5 rounded-2xl px-space-sm py-2.5 text-label-badge shadow-sm transition-colors active:scale-95 ${toneClass}`, onClick: handleFeed, type: "button", children: [(0, jsx_runtime_1.jsx)("span", { className: "text-base", children: fed ? '✨' : '🍎' }), (0, jsx_runtime_1.jsx)("span", { className: "font-bold", children: fed ? 'Sparky +20 XP!' : 'Feed Sparky' })] }));
}
function SanctuaryButton() {
    return ((0, jsx_runtime_1.jsxs)("button", { className: "flex items-center justify-center gap-1.5 rounded-2xl bg-secondary px-space-sm py-2.5 text-label-badge text-on-secondary shadow-[0_3px_0_0_#750043] transition-all active:translate-y-0.5 active:shadow-[0_1px_0_0_#750043]", type: "button", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-base", name: "cottage" }), (0, jsx_runtime_1.jsx)("span", { className: "font-bold", children: "Pet Sanctuary \uD83D\uDC3E" })] }));
}
function CompanionActions() {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "grid grid-cols-2 gap-space-sm pt-1", children: [(0, jsx_runtime_1.jsx)(FeedButton, {}), (0, jsx_runtime_1.jsx)(SanctuaryButton, {})] }));
}
function CompanionCard() {
    const { companion } = home_1.HOME_CONTENT;
    return ((0, jsx_runtime_1.jsxs)("section", { className: "relative flex flex-col gap-space-sm overflow-hidden rounded-3xl bg-surface-container-low p-space-lg shadow-sm", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-1.5", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-xl text-secondary", name: "pets" }), (0, jsx_runtime_1.jsx)("h3", { className: "text-headline-md text-on-surface", children: "Math Buddy" })] }), (0, jsx_runtime_1.jsx)("span", { className: "rounded-full bg-secondary-fixed px-2.5 py-1 text-label-badge font-bold text-on-secondary-fixed", children: "Active Companion" })] }), (0, jsx_runtime_1.jsx)(CompanionProfile, { companion: companion }), (0, jsx_runtime_1.jsx)(CompanionActions, {})] }));
}
