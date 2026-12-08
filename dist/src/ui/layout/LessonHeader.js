"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LessonHeader = LessonHeader;
const jsx_runtime_1 = require("react/jsx-runtime");
const react_router_dom_1 = require("react-router-dom");
const assets_1 = require("@/domain/content/assets");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
function BackToolbar() {
    const navigate = (0, react_router_dom_1.useNavigate)();
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-space-sm", children: [(0, jsx_runtime_1.jsx)("button", { "aria-label": "Go back", className: "flex h-12 w-12 items-center justify-center rounded-full bg-surface-container transition-colors hover:bg-surface-container-high active:scale-95", onClick: () => {
                    void navigate(-1);
                }, type: "button", children: (0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[24px] text-primary", name: "arrow_back" }) }), (0, jsx_runtime_1.jsxs)("div", { className: "flex items-center gap-space-xs", children: [(0, jsx_runtime_1.jsx)("img", { alt: "KELA Math Mascot Logo", className: "h-8 w-auto object-contain", src: assets_1.LOGO_URL }), (0, jsx_runtime_1.jsx)("h1", { className: "text-headline-md text-on-surface", children: "Lesson Arena" })] })] }));
}
function ProfileLink() {
    return ((0, jsx_runtime_1.jsx)("div", { className: "rounded-full bg-surface-container-high p-0.5", children: (0, jsx_runtime_1.jsx)("img", { alt: "Profile", className: "h-8 w-8 rounded-full object-cover", src: assets_1.PROFILE_URL }) }));
}
function LessonHeader() {
    return ((0, jsx_runtime_1.jsx)("header", { className: "fixed top-0 z-50 w-full pt-safe bg-surface/85 backdrop-blur-xl shadow-[0_2px_12px_rgba(19,27,46,0.03)]", children: (0, jsx_runtime_1.jsxs)("div", { className: "flex h-16 items-center justify-between px-gutter-mobile", children: [(0, jsx_runtime_1.jsx)(BackToolbar, {}), (0, jsx_runtime_1.jsx)(ProfileLink, {})] }) }));
}
