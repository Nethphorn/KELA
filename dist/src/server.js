"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const node_path_1 = __importDefault(require("node:path"));
const app = (0, express_1.default)();
app.disable('x-powered-by');
const port = Number(process.env.PORT ?? 3000);
const clientDir = node_path_1.default.resolve(process.cwd(), 'dist', 'client');
app.use(express_1.default.static(clientDir));
app.get('/*splat', (_req, res) => {
    res.sendFile(node_path_1.default.join(clientDir, 'index.html'));
});
app.listen(port);
