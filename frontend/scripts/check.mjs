#!/usr/bin/env node
/**
 * frontend 静态检查（spec §6 自动检查、FE-Q2）
 *
 * 对 `frontend/{api,domain,components,stores,views,scripts}` 与 `frontend/main.js`
 * 逐文件执行 `node --check`（零依赖、无需 `npm install`）；任一文件失败即以非 0 退出。
 *
 * 用法：`npm --prefix frontend run check` 或 `node frontend/scripts/check.mjs`
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(here, '..');

/** 扫描目录（不含 node_modules 与隐藏目录） */
const DIRS = ['api', 'domain', 'components', 'stores', 'views', 'scripts'];
/** 单文件入口（存在才检查；P4 切 Vite 后新增的 main.js） */
const FILES = ['main.js'];
const EXTENSIONS = new Set(['.js', '.mjs']);

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (EXTENSIONS.has(path.extname(entry.name))) out.push(full);
  }
  return out;
}

const targets = [];
for (const dir of DIRS) targets.push(...walk(path.join(frontendRoot, dir)));
for (const file of FILES) {
  const full = path.join(frontendRoot, file);
  if (fs.existsSync(full)) targets.push(full);
}
targets.sort();

if (!targets.length) {
  console.error('未找到待检查文件：frontend/api|domain|components|stores|views|scripts 与 frontend/main.js 均不存在');
  process.exit(1);
}

let failed = 0;
for (const file of targets) {
  const rel = path.relative(frontendRoot, file).replace(/\\/g, '/');
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: ['ignore', 'ignore', 'pipe'] });
    console.log(`ok   ${rel}`);
  } catch (err) {
    failed += 1;
    const detail = (err.stderr ? err.stderr.toString() : '') || err.message;
    console.error(`FAIL ${rel}\n${detail}`);
  }
}

console.log(`\n共检查 ${targets.length} 个文件，失败 ${failed} 个`);
process.exit(failed ? 1 : 0);
