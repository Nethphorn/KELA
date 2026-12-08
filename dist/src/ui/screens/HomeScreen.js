"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HomeScreen = HomeScreen;
const jsx_runtime_1 = require("react/jsx-runtime");
const ActiveLessonCard_1 = require("./home/ActiveLessonCard");
const CoachBanner_1 = require("./home/CoachBanner");
const CompanionCard_1 = require("./home/CompanionCard");
const LevelCard_1 = require("./home/LevelCard");
const QuestCard_1 = require("./home/QuestCard");
const QuickStatsRow_1 = require("./home/QuickStatsRow");
const home_1 = require("@/domain/content/home");
const AppShell_1 = require("@/ui/layout/AppShell");
function HomeScreen() {
    return ((0, jsx_runtime_1.jsxs)(AppShell_1.AppShell, { section: "Home", children: [(0, jsx_runtime_1.jsx)(LevelCard_1.LevelCard, {}), (0, jsx_runtime_1.jsx)(QuickStatsRow_1.QuickStatsRow, {}), (0, jsx_runtime_1.jsx)(ActiveLessonCard_1.ActiveLessonCard, {}), (0, jsx_runtime_1.jsx)(CompanionCard_1.CompanionCard, {}), (0, jsx_runtime_1.jsxs)("section", { className: "flex flex-col gap-space-sm", children: [(0, jsx_runtime_1.jsxs)("div", { className: "flex items-center justify-between px-1", children: [(0, jsx_runtime_1.jsx)("h3", { className: "text-headline-lg-mobile text-on-surface", children: "Today's Quests & Worlds" }), (0, jsx_runtime_1.jsx)("span", { className: "rounded-full bg-primary-fixed-dim px-2.5 py-1 text-label-badge font-bold text-on-primary-fixed-variant", children: "3 Active" })] }), home_1.HOME_CONTENT.quests.map((quest) => ((0, jsx_runtime_1.jsx)(QuestCard_1.QuestCard, { quest: quest }, quest.id)))] }), (0, jsx_runtime_1.jsx)(CoachBanner_1.CoachBanner, {})] }));
}
