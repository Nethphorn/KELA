"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GalleryStrip = GalleryStrip;
const jsx_runtime_1 = require("react/jsx-runtime");
const lesson_1 = require("@/domain/content/lesson");
function GalleryStrip() {
    return ((0, jsx_runtime_1.jsx)("div", { className: "mt-space-md grid w-full grid-cols-2 gap-space-sm", children: lesson_1.LESSON_CONTENT.gallery.map((item) => ((0, jsx_runtime_1.jsxs)("div", { className: "flex flex-col items-center gap-1 rounded-2xl bg-surface-container-low p-space-sm text-center", children: [(0, jsx_runtime_1.jsx)("img", { alt: item.imageAlt, className: "h-20 w-full rounded-2xl object-cover shadow-sm", src: item.imageUrl }), (0, jsx_runtime_1.jsx)("span", { className: "mt-1 text-label-badge text-on-surface", children: item.caption })] }, item.id))) }));
}
