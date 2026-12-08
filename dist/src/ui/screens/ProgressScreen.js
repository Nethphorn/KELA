"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProgressScreen = ProgressScreen;
const jsx_runtime_1 = require("react/jsx-runtime");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
const AppShell_1 = require("@/ui/layout/AppShell");
function ProgressScreen() {
    return ((0, jsx_runtime_1.jsx)(AppShell_1.AppShell, { section: "Progress", children: (0, jsx_runtime_1.jsxs)("section", { className: "mt-4 flex flex-col items-center gap-space-md rounded-3xl bg-surface-container-lowest p-space-lg text-center shadow-sm", children: [(0, jsx_runtime_1.jsx)("div", { className: "flex h-16 w-16 items-center justify-center rounded-full bg-primary-fixed text-primary", children: (0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[32px]", filled: true, name: "military_tech" }) }), (0, jsx_runtime_1.jsx)("h2", { className: "text-headline-lg-mobile text-on-surface", children: "Progress Tracker" }), (0, jsx_runtime_1.jsx)("p", { className: "text-body-md text-on-surface-variant", children: "Your Learning Journey hub is coming soon! Track lessons, badges and XP." })] }) }));
}
