'use strict';

/**
 * tests/scripts/require-tests.js —— 套件前置守卫：无测试文件时明确失败（qa-verify 所有）
 *
 * 背景：`node --test` 传入的 glob 在 0 个匹配文件时会以退出码 0 结束（tests 0 / pass 0），
 * 容易被误读成「通过」。本守卫在此情况下非 0 退出并打印「未启用 / 不计通过」，对应
 * docs/specs/qa-verify.md「不把 skip/未运行/未导入当通过」与 tests/GAPS.md 的登记要求。
 *
 * 用法：node scripts/require-tests.js <套件名> <glob>（cwd 由本文件按 tests/ 计算，不依赖调用方 cwd）
 */

const fs = require('node:fs');

const env = require('../config/env');

const suite = process.argv[2] || '(未命名套件)';
const pattern = process.argv[3];

if (!pattern) {
  console.error('用法：node scripts/require-tests.js <套件名> <glob>');
  process.exit(2);
}

if (typeof fs.globSync !== 'function') {
  console.error(
    `[未启用] ${suite}：当前 Node ${process.version} 不支持 fs.globSync（要求 ≥ Node 22，见 tests/package.json engines）。`,
  );
  process.exit(2);
}

const files = fs.globSync(pattern, { cwd: env.TESTS_DIR }).sort();

if (files.length === 0) {
  console.error(`[未启用] ${suite}：tests/ 下无匹配 "${pattern}" 的测试文件 —— 0 个测试不计通过。`);
  console.error('请见 tests/GAPS.md（对应阶段的测试文件由谁交付、何时启用）；本步骤不得写成 PASS。');
  process.exit(1);
}

console.log(`[suite] ${suite}: ${files.length} 个测试文件`);
for (const file of files) console.log(`  - ${file.split('\\').join('/')}`);
