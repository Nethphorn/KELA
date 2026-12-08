"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MaterialIcon = MaterialIcon;
const jsx_runtime_1 = require("react/jsx-runtime");
function MaterialIcon({ name, className, filled }) {
    return ((0, jsx_runtime_1.jsx)("span", { "aria-hidden": "true", className: `material-symbols-outlined${className === undefined ? '' : ` ${className}`}`, style: filled === true ? { fontVariationSettings: "'FILL' 1" } : undefined, children: name }));
}
