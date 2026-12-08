"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CoachBanner = CoachBanner;
const jsx_runtime_1 = require("react/jsx-runtime");
const home_1 = require("@/domain/content/home");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
function CoachBanner() {
    return ((0, jsx_runtime_1.jsxs)("section", { className: "mt-1 flex items-center justify-between gap-space-sm rounded-3xl bg-gradient-to-r from-primary-fixed-dim/30 to-surface-container-high p-space-md shadow-sm", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex min-w-0 items-center gap-space-sm", children: [(0, jsx_runtime_1.jsx)("div", { className: "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-surface-container-lowest text-primary shadow-sm", children: (0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-xl", name: "smart_toy" }) }), (0, jsx_runtime_1.jsxs)("div", { className: "flex min-w-0 flex-col", children: [(0, jsx_runtime_1.jsx)("span", { className: "truncate text-title-sm font-bold text-on-surface", children: home_1.HOME_CONTENT.coachTitle }), (0, jsx_runtime_1.jsx)("span", { className: "truncate text-body-sm text-on-surface-variant", children: home_1.HOME_CONTENT.coachSubtitle })] })] }), (0, jsx_runtime_1.jsx)("button", { className: "flex-shrink-0 rounded-full bg-surface-container-lowest p-2.5 text-primary shadow-sm transition-colors hover:bg-surface-container", type: "button", children: (0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-lg", name: "forum" }) })] }));
}
