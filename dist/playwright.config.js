"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const test_1 = require("@playwright/test");
exports.default = (0, test_1.defineConfig)({
    testDir: './playwright-tests',
    timeout: 30_000,
    expect: {
        timeout: 5_000,
    },
    retries: process.env.CI === 'true' ? 2 : 0,
    reporter: [['html', { outputFolder: 'playwright-report' }]],
    use: {
        baseURL: 'http://localhost:3000',
        trace: 'on-first-retry',
    },
    projects: [
        {
            name: 'chromium',
            use: { ...test_1.devices['Desktop Chrome'] },
        },
    ],
    webServer: {
        command: 'pnpm start',
        url: 'http://localhost:3000',
        reuseExistingServer: process.env.CI !== 'true',
        timeout: 60_000,
    },
});
