"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppShell = AppShell;
const jsx_runtime_1 = require("react/jsx-runtime");
const AppHeader_1 = require("./AppHeader");
const BottomNav_1 = require("./BottomNav");
function AppShell({ section, children }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex min-h-dvh flex-col", children: [(0, jsx_runtime_1.jsx)(AppHeader_1.AppHeader, { section: section }), (0, jsx_runtime_1.jsx)("main", { className: "flex flex-1 flex-col gap-space-md px-margin-mobile pt-24 pb-24", children: children }), (0, jsx_runtime_1.jsx)(BottomNav_1.BottomNav, {})] }));
}
