"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ChunkyButton = ChunkyButton;
const jsx_runtime_1 = require("react/jsx-runtime");
const MaterialIcon_1 = require("./MaterialIcon");
const TONE_CLASS = {
    primary: 'bg-primary text-on-primary shadow-[0_4px_0_0_#004d62] active:shadow-[0_1px_0_0_#004d62]',
    secondary: 'bg-secondary text-on-secondary shadow-[0_4px_0_0_#8c0053] active:shadow-[0_1px_0_0_#8c0053]',
    tertiary: 'bg-tertiary text-on-tertiary shadow-[0_3px_0_0_#492c00] active:shadow-[0_1px_0_0_#492c00]',
    success: 'bg-emerald-600 text-white shadow-[0_3px_0_0_#065f46] active:shadow-[0_1px_0_0_#065f46]',
};
function ChunkyButton({ children, onClick, tone = 'primary', icon, iconFilled, className = '', type = 'button', ariaLabel, }) {
    return ((0, jsx_runtime_1.jsxs)("button", { "aria-label": ariaLabel, className: `flex items-center justify-center gap-2 rounded-full px-4 py-3 text-title-sm transition-all active:translate-y-1 ${TONE_CLASS[tone]} ${className}`, onClick: onClick, type: type, children: [(0, jsx_runtime_1.jsx)("span", { children: children }), icon === undefined ? null : ((0, jsx_runtime_1.jsx)(MaterialIcon_1.MaterialIcon, { filled: iconFilled, name: icon }))] }));
}
