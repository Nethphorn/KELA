"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProgressBar = ProgressBar;
const jsx_runtime_1 = require("react/jsx-runtime");
const TONE_CLASS = {
    primary: 'bg-primary',
    secondary: 'bg-secondary',
    tertiary: 'bg-tertiary-fixed-dim',
    outline: 'bg-outline',
};
function ProgressBar({ value, tone = 'primary', gradient = false, heightClass = 'h-2.5', trackClass = 'bg-surface-container-high', }) {
    const fillClass = gradient
        ? 'bg-gradient-to-r from-primary-fixed-dim via-primary to-primary'
        : TONE_CLASS[tone];
    return ((0, jsx_runtime_1.jsx)("div", { className: `w-full overflow-hidden rounded-full ${heightClass} ${trackClass}`, children: (0, jsx_runtime_1.jsx)("div", { className: `h-full rounded-full transition-all duration-500 ${fillClass}`, style: { width: `${String(value)}%` } }) }));
}
