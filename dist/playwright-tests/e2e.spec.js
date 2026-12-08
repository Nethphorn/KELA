"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const test_1 = require("@playwright/test");
(0, test_1.test)('root redirects to the lessons page', async ({ page }) => {
    await page.goto('/');
    await (0, test_1.expect)(page).toHaveURL(/\/lessons$/);
    await (0, test_1.expect)(page.getByText('KELA Kids')).toBeVisible();
    await (0, test_1.expect)(page.getByText(/Today's Quests/)).toBeVisible();
});
