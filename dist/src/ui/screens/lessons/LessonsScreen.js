"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LessonsScreen = LessonsScreen;
const jsx_runtime_1 = require("react/jsx-runtime");
const LessonQuestsPanel_1 = require("./LessonQuestsPanel");
const LessonSidebar_1 = require("./LessonSidebar");
const lessonCatalog_1 = require("@/domain/content/lessonCatalog");
const AppShell_1 = require("@/ui/layout/AppShell");
function LessonsScreen() {
    return ((0, jsx_runtime_1.jsx)(AppShell_1.AppShell, { section: "Lessons", children: (0, jsx_runtime_1.jsxs)("div", { className: "grid grid-cols-1 gap-space-lg md:grid-cols-[1.55fr_1fr]", children: [(0, jsx_runtime_1.jsx)(LessonQuestsPanel_1.LessonQuestsPanel, { activeCount: lessonCatalog_1.LESSON_HUB.activeCount, items: lessonCatalog_1.LESSON_HUB.items }), (0, jsx_runtime_1.jsx)(LessonSidebar_1.LessonSidebar, { sidebar: lessonCatalog_1.LESSON_HUB.sidebar })] }) }));
}
