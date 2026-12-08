"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const jsx_runtime_1 = require("react/jsx-runtime");
const globals_1 = require("@jest/globals");
const react_1 = require("@testing-library/react");
const react_router_dom_1 = require("react-router-dom");
const App_1 = require("../src/App");
function renderAt(path) {
    return (0, react_1.render)((0, jsx_runtime_1.jsx)(react_router_dom_1.MemoryRouter, { initialEntries: [path], children: (0, jsx_runtime_1.jsx)(App_1.App, {}) }));
}
(0, globals_1.describe)('App routing', () => {
    (0, globals_1.it)('redirects / to the lessons page', () => {
        renderAt('/');
        (0, globals_1.expect)(react_1.screen.getByText(/Today's Quests/)).toBeTruthy();
    });
    (0, globals_1.it)('redirects removed routes to the lessons page', () => {
        renderAt('/subjects');
        (0, globals_1.expect)(react_1.screen.getByText(/Today's Quests/)).toBeTruthy();
    });
    (0, globals_1.it)('keeps the progress page', () => {
        renderAt('/progress');
        (0, globals_1.expect)(react_1.screen.getByText('Progress Tracker')).toBeTruthy();
    });
    (0, globals_1.it)('no longer offers Home, Subjects or Avatar Studio in the nav', () => {
        renderAt('/lessons');
        (0, globals_1.expect)(react_1.screen.queryByText('Home')).toBeNull();
        (0, globals_1.expect)(react_1.screen.queryByText('Subjects')).toBeNull();
        (0, globals_1.expect)(react_1.screen.queryByText('Avatar Studio')).toBeNull();
        (0, globals_1.expect)(react_1.screen.getByText('Progress')).toBeTruthy();
    });
});
