"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BottomNav = BottomNav;
const jsx_runtime_1 = require("react/jsx-runtime");
const react_router_dom_1 = require("react-router-dom");
const nav_1 = require("@/domain/content/nav");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
function BottomNav() {
    return ((0, jsx_runtime_1.jsx)("nav", { className: "fixed bottom-0 z-50 w-full pb-safe bg-surface-container-lowest/90 backdrop-blur-xl shadow-[0_-4px_16px_rgba(19,27,46,0.04)]", children: (0, jsx_runtime_1.jsx)("div", { className: "flex h-16 items-center justify-around px-gutter", children: nav_1.NAV_ITEMS.map((item) => ((0, jsx_runtime_1.jsxs)(react_router_dom_1.NavLink, { className: ({ isActive }) => `flex min-h-[48px] min-w-[56px] flex-col items-center justify-center ${isActive
                    ? 'font-bold text-primary'
                    : 'text-on-surface-variant hover:text-on-surface'}`, to: item.path, children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[24px]", name: item.icon }), (0, jsx_runtime_1.jsx)("span", { className: "mt-0.5 text-label-badge", children: item.label })] }, item.path))) }) }));
}
