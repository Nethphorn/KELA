"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const jsx_runtime_1 = require("react/jsx-runtime");
const globals_1 = require("@jest/globals");
const react_1 = require("@testing-library/react");
const react_router_dom_1 = require("react-router-dom");
const LessonsScreen_1 = require("../src/ui/screens/lessons/LessonsScreen");
function renderLessons() {
    return (0, react_1.render)((0, jsx_runtime_1.jsx)(react_router_dom_1.MemoryRouter, { children: (0, jsx_runtime_1.jsx)(LessonsScreen_1.LessonsScreen, {}) }));
}
(0, globals_1.describe)('LessonsScreen', () => {
    (0, globals_1.it)('renders the lesson selection heading', () => {
        renderLessons();
        (0, globals_1.expect)(react_1.screen.getByText(/Today's Quests/)).toBeTruthy();
    });
    (0, globals_1.it)('renders the lesson catalog titles', () => {
        renderLessons();
        (0, globals_1.expect)(react_1.screen.getByText('ចំនួនដល់ 100 000')).toBeTruthy();
        (0, globals_1.expect)(react_1.screen.getByText('ប្រភាគ')).toBeTruthy();
        (0, globals_1.expect)(react_1.screen.getByText('វិធីបូក')).toBeTruthy();
    });
    (0, globals_1.it)('marks all three playable lessons with a start hint', () => {
        renderLessons();
        (0, globals_1.expect)(react_1.screen.getAllByText(/Tap to start lesson/)).toHaveLength(3);
    });
});
