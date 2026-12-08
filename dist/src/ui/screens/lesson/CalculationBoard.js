"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CalculationBoard = CalculationBoard;
const jsx_runtime_1 = require("react/jsx-runtime");
const lesson_1 = require("@/domain/content/lesson");
const MaterialIcon_1 = require("@/ui/components/MaterialIcon");
function ColumnHeader({ columns }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "grid w-full grid-cols-3 pb-2 text-center", children: [(0, jsx_runtime_1.jsx)("div", { className: "w-10" }), (0, jsx_runtime_1.jsxs)("div", { className: "flex flex-col items-center", children: [(0, jsx_runtime_1.jsx)("span", { className: "text-title-sm font-bold text-tertiary-container", children: columns.tensKm }), (0, jsx_runtime_1.jsx)("span", { className: "text-label-badge text-outline", children: columns.tensEn })] }), (0, jsx_runtime_1.jsxs)("div", { className: "flex flex-col items-center", children: [(0, jsx_runtime_1.jsx)("span", { className: "text-title-sm font-bold text-primary", children: columns.onesKm }), (0, jsx_runtime_1.jsx)("span", { className: "text-label-badge text-outline", children: columns.onesEn })] })] }));
}
function CarryRow({ carry }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "grid w-full grid-cols-3 items-center", children: [(0, jsx_runtime_1.jsx)("div", { className: "w-10" }), (0, jsx_runtime_1.jsx)("div", { className: "flex items-center justify-center", children: (0, jsx_runtime_1.jsx)("div", { className: "flex h-9 w-9 animate-bounce items-center justify-center rounded-full bg-tertiary-container text-title-sm font-bold text-on-tertiary shadow-md", children: carry }) }), (0, jsx_runtime_1.jsx)("div", { className: "flex items-center justify-center", children: (0, jsx_runtime_1.jsxs)("span", { className: "rounded-full bg-tertiary-fixed px-2 py-0.5 text-label-badge font-medium text-tertiary", children: ["\u178F\u17D2\u179A\u17B6\u1791\u17BB\u1780 ", carry] }) })] }));
}
function NumberRow({ first, tens, ones }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "grid w-full grid-cols-3 items-center text-math-display text-on-surface", children: [(0, jsx_runtime_1.jsx)("div", { className: "flex w-10 justify-center text-headline-lg font-bold text-primary", children: first }), (0, jsx_runtime_1.jsx)("div", { className: "flex items-center justify-center", children: tens }), (0, jsx_runtime_1.jsx)("div", { className: "flex items-center justify-center", children: ones })] }));
}
function ResultRow({ solved, onSolve, tens, ones }) {
    const solvedStyle = 'flex h-12 w-12 items-center justify-center rounded-full bg-primary-container text-headline-lg-mobile font-bold text-on-primary-container shadow-md';
    const pendingStyle = 'flex h-12 w-12 items-center justify-center rounded-full bg-surface-container-highest text-headline-lg-mobile font-bold text-primary shadow-inner transition-transform active:scale-95';
    return ((0, jsx_runtime_1.jsxs)("div", { className: "grid w-full grid-cols-3 items-center pt-1", children: [(0, jsx_runtime_1.jsx)("div", { className: "w-10" }), (0, jsx_runtime_1.jsx)("div", { className: "flex items-center justify-center", children: solved ? ((0, jsx_runtime_1.jsx)("div", { className: solvedStyle, children: tens })) : ((0, jsx_runtime_1.jsx)("button", { className: pendingStyle, onClick: onSolve, type: "button", children: "?" })) }), (0, jsx_runtime_1.jsx)("div", { className: "flex items-center justify-center", children: (0, jsx_runtime_1.jsx)("div", { className: "flex h-12 w-12 items-center justify-center rounded-full bg-secondary-fixed text-headline-lg-mobile font-bold text-on-secondary-fixed shadow-md", children: ones }) })] }));
}
function tensDigit(value) {
    return Math.floor(value / 10);
}
function onesDigit(value) {
    return value % 10;
}
function CalculationRows({ carry, solved, onSolve }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex w-full flex-col gap-2 pb-3 pt-1", children: [(0, jsx_runtime_1.jsx)(CarryRow, { carry: carry.carry }), (0, jsx_runtime_1.jsx)(NumberRow, { first: "", ones: onesDigit(carry.topNumber), tens: tensDigit(carry.topNumber) }), (0, jsx_runtime_1.jsx)(NumberRow, { first: "+", ones: onesDigit(carry.bottomNumber), tens: tensDigit(carry.bottomNumber) }), (0, jsx_runtime_1.jsx)("div", { className: "my-1 h-1.5 w-full rounded-full bg-on-surface" }), (0, jsx_runtime_1.jsx)(ResultRow, { ones: carry.ones, onSolve: onSolve, solved: solved, tens: tensDigit(carry.total) })] }));
}
function CalculationBoard({ solved, onSolve }) {
    const { carry, columns, validation } = lesson_1.LESSON_CONTENT;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "flex w-full max-w-xs flex-col items-center rounded-2xl bg-surface-container-low p-space-lg shadow-sm", children: [(0, jsx_runtime_1.jsx)(ColumnHeader, { columns: columns }), (0, jsx_runtime_1.jsx)(CalculationRows, { carry: carry, onSolve: onSolve, solved: solved }), (0, jsx_runtime_1.jsx)(ValidationPill, { validation: validation })] }));
}
function ValidationPill({ validation }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "mt-2 flex w-full items-center justify-center gap-1.5 rounded-full bg-surface-container px-3 py-1.5 text-label-badge text-on-surface-variant shadow-inner", children: [(0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { className: "text-[16px] text-primary", filled: true, name: "check_circle" }), (0, jsx_runtime_1.jsx)("span", { children: validation })] }));
}
