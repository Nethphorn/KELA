"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.App = App;
const jsx_runtime_1 = require("react/jsx-runtime");
const react_router_dom_1 = require("react-router-dom");
const LessonScreen_1 = require("@/ui/screens/LessonScreen");
const ProgressScreen_1 = require("@/ui/screens/ProgressScreen");
const LessonsScreen_1 = require("@/ui/screens/lessons/LessonsScreen");
function App() {
    return ((0, jsx_runtime_1.jsxs)(react_router_dom_1.Routes, { children: [(0, jsx_runtime_1.jsx)(react_router_dom_1.Route, { element: (0, jsx_runtime_1.jsx)(react_router_dom_1.Navigate, { replace: true, to: "/lessons" }), path: "/" }), (0, jsx_runtime_1.jsx)(react_router_dom_1.Route, { element: (0, jsx_runtime_1.jsx)(LessonsScreen_1.LessonsScreen, {}), path: "/lessons" }), (0, jsx_runtime_1.jsx)(react_router_dom_1.Route, { element: (0, jsx_runtime_1.jsx)(LessonScreen_1.LessonScreen, {}), path: "/lesson/:id" }), (0, jsx_runtime_1.jsx)(react_router_dom_1.Route, { element: (0, jsx_runtime_1.jsx)(ProgressScreen_1.ProgressScreen, {}), path: "/progress" }), (0, jsx_runtime_1.jsx)(react_router_dom_1.Route, { element: (0, jsx_runtime_1.jsx)(react_router_dom_1.Navigate, { replace: true, to: "/lessons" }), path: "*" })] }));
}
