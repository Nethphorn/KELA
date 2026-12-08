"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const vite_1 = __importDefault(require("@tailwindcss/vite"));
const plugin_react_1 = __importDefault(require("@vitejs/plugin-react"));
const node_path_1 = __importDefault(require("node:path"));
const vite_2 = require("vite");
exports.default = (0, vite_2.defineConfig)({
    plugins: [(0, plugin_react_1.default)({}), (0, vite_1.default)()],
    resolve: {
        alias: {
            '@': node_path_1.default.resolve(process.cwd(), 'src'),
        },
    },
    server: {
        host: true,
        open: true,
        port: 3000,
    },
    build: {
        outDir: 'dist/client',
        emptyOutDir: true,
    },
});
