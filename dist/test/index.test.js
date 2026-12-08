"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const globals_1 = require("@jest/globals");
const index_1 = require("../src/index");
(0, globals_1.describe)('👋 greet function', () => {
    (0, globals_1.it)('👋 should print a greeting message', () => {
        const consoleSpy = globals_1.jest.spyOn(console, 'log');
        const name = 'User';
        (0, index_1.greet)(name);
        (0, globals_1.expect)(consoleSpy).toHaveBeenCalledWith(`Hello, ${name}! 👋 Welcome to my project template.`);
        consoleSpy.mockRestore();
    });
});
