"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const jsx_runtime_1 = require("react/jsx-runtime");
const globals_1 = require("@jest/globals");
const react_1 = require("@testing-library/react");
const react_router_dom_1 = require("react-router-dom");
const HomeScreen_1 = require("../src/ui/screens/HomeScreen");
(0, globals_1.describe)('HomeScreen', () => {
    (0, globals_1.it)('renders the greeting and level card', () => {
        (0, react_1.render)((0, jsx_runtime_1.jsx)(react_router_dom_1.MemoryRouter, { children: (0, jsx_runtime_1.jsx)(HomeScreen_1.HomeScreen, {}) }));
        (0, globals_1.expect)(react_1.screen.getByText('Ready to discover math magic today?')).toBeTruthy();
        (0, globals_1.expect)(react_1.screen.getByText('Lv. 4 Math Explorer')).toBeTruthy();
    });
});
