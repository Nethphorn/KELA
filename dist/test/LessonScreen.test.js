"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const jsx_runtime_1 = require("react/jsx-runtime");
const globals_1 = require("@jest/globals");
const react_1 = require("@testing-library/react");
const react_router_dom_1 = require("react-router-dom");
const LessonScreen_1 = require("../src/ui/screens/LessonScreen");
function renderLesson(path) {
    return (0, react_1.render)((0, jsx_runtime_1.jsx)(react_router_dom_1.MemoryRouter, { initialEntries: [path], children: (0, jsx_runtime_1.jsx)(react_router_dom_1.Routes, { children: (0, jsx_runtime_1.jsx)(react_router_dom_1.Route, { element: (0, jsx_runtime_1.jsx)(LessonScreen_1.LessonScreen, {}), path: "/lesson/:id" }) }) }));
}
(0, globals_1.describe)('LessonScreen', () => {
    (0, globals_1.it)('renders the lesson 2 quiz from data', () => {
        renderLesson('/lesson/2');
        (0, globals_1.expect)(react_1.screen.getByText(/Choose the answer/)).toBeTruthy();
    });
    (0, globals_1.it)('renders the lesson 3 addition quiz from data', () => {
        renderLesson('/lesson/3');
        (0, globals_1.expect)(react_1.screen.getByText(/Choose the answer/)).toBeTruthy();
    });
    (0, globals_1.it)('falls back to the hardcoded lesson for unknown ids', () => {
        renderLesson('/lesson/99');
        (0, globals_1.expect)(react_1.screen.getByText('Lesson Arena')).toBeTruthy();
    });
});
