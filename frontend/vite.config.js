/**
 * Vite 构建配置（P4 T20；已裁决 B2：P1–P3 原生 ESM 零构建 → P4 切 Vite，产物 `frontend/dist`）
 *
 * 口径：
 * - 入口即 `frontend/index.html`（`<script type="module">` 内联脚本，Vite 构建时抽为独立 chunk）；
 *   Vue 3 与 axios 仍由 index.html `<head>` 的 CDN 脚本提供（global，零打包改动，P1–P3 行为不变）；
 * - `base: './'`：产物使用相对资源路径，可由后端在任意静态前缀下同域托管（`API_BASE=''` 同域部署）；
 * - `build.outDir: 'dist'`、`emptyOutDir: true`：每次构建覆盖 `frontend/dist`（已在 `.gitignore`）；
 * - 不引入 Vue 之外的框架、不加 TypeScript、不改 `server/`（静态托管目录调整由 team-lead 协调后端）。
 *
 * 开发/预览代理：`npm --prefix frontend run dev|preview` 时把后端 API 前缀转发到本机后端
 * （默认 `http://localhost:3000`，可用环境变量 `LAAS_API_TARGET` 覆盖），使同域 `API_BASE=''` 在本地可走通；
 * 生产构建不使用代理（由后端同域托管）。
 */
import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendRoot = path.dirname(fileURLToPath(import.meta.url));
const apiTarget = process.env.LAAS_API_TARGET || 'http://localhost:3000';

/** 需要转发到后端的路径前缀（与 server/app.js 挂载路径一致，均无 /api/v1 前缀） */
const API_PREFIXES = [
  '/auth',
  '/users',
  '/admin',
  '/labels',
  '/guides',
  '/documents',
  '/tasks',
  '/exports',
  '/teaching',
  '/health'
];

const proxy = {};
for (const prefix of API_PREFIXES) {
  proxy[prefix] = { target: apiTarget, changeOrigin: true };
}

export default defineConfig({
  root: frontendRoot,
  base: './',
  server: {
    port: 5173,
    strictPort: false,
    proxy
  },
  preview: {
    port: 4173,
    strictPort: false,
    proxy
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 1500
  }
});
