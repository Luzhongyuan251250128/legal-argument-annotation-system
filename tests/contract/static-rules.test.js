'use strict';

/**
 * tests/contract/static-rules.test.js —— L4 静态规则自检（ESLint / dependency-cruiser）
 * （qa-verify 所有；只读执行，不改业务源码）
 *
 * 依据：docs/specs/qa-verify.md §3「lint/依赖规则」与 L4 行、docs/plans/qa-verify.md T4 完成标准
 *      「规则可检出 api 层 SQL、domain 越界依赖与非 WorkflowPort 状态列写入；执行只读，不改业务文件」。
 *
 * 做法：
 *   1) ESLint：用 `--stdin --stdin-filename <虚拟路径>` 喂入违规样本，检查规则按虚拟路径的 scope 生效
 *      （不落盘、不改 server/）。覆盖：api 层内嵌 SQL、api require mysql2、非 WorkflowPort 位置
 *      UPDATE tasks 状态列、domain require mysql2、WorkflowPort 文件豁免；
 *   2) dependency-cruiser：在系统临时目录构造违规依赖树（不改仓库），断言命中的规则名集合；
 *   3) 真实 server/：断言 P1 阶段 0 error（warn/info 为报告基线），并记录条数。
 *
 * 阶段口径：P1 全部 depcruise 规则 severity='warn'（报告不卡门禁）；P2 起转 error 后
 *     本文件「真实 server/ 0 error」断言即成为门禁。
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const env = require('../config/env');

const ESLINT_BIN = path.join(env.TESTS_DIR, 'node_modules', 'eslint', 'bin', 'eslint.js');
const DEPCRUISE_BIN = path.join(
  env.TESTS_DIR,
  'node_modules',
  'dependency-cruiser',
  'bin',
  'dependency-cruise.mjs',
);
const ESLINT_CONFIG = path.join(env.REPO_ROOT, 'eslint.config.js');
const DEPCRUISE_CONFIG = path.join(env.REPO_ROOT, '.dependency-cruiser.cjs');

function runEslintStdin(virtualPath, code) {
  const result = spawnSync(
    process.execPath,
    [ESLINT_BIN, '--config', ESLINT_CONFIG, '--stdin', '--stdin-filename', virtualPath, '--format', 'json'],
    { cwd: env.REPO_ROOT, input: code, encoding: 'utf8', timeout: 120000 },
  );
  let parsed = null;
  try {
    parsed = JSON.parse(result.stdout);
  } catch (_e) {
    parsed = null;
  }
  return { result, parsed, messages: parsed && parsed[0] ? parsed[0].messages : [] };
}

function runEslintServer() {
  const result = spawnSync(
    process.execPath,
    [ESLINT_BIN, '--config', ESLINT_CONFIG, '--format', 'json', 'server'],
    { cwd: env.REPO_ROOT, encoding: 'utf8', timeout: 180000, maxBuffer: 32 * 1024 * 1024 },
  );
  let parsed = [];
  try {
    parsed = JSON.parse(result.stdout);
  } catch (_e) {
    parsed = [];
  }
  const totals = parsed.reduce(
    (acc, item) => ({
      errors: acc.errors + Number(item.errorCount || 0),
      warnings: acc.warnings + Number(item.warningCount || 0),
    }),
    { errors: 0, warnings: 0 },
  );
  return { result, parsed, totals };
}

function runDepcruise(cwd, target) {
  const result = spawnSync(
    process.execPath,
    [DEPCRUISE_BIN, '--config', DEPCRUISE_CONFIG, '--output-type', 'json', target],
    { cwd, encoding: 'utf8', timeout: 180000, maxBuffer: 32 * 1024 * 1024 },
  );
  let parsed = null;
  try {
    parsed = JSON.parse(result.stdout);
  } catch (_e) {
    parsed = null;
  }
  return { result, parsed };
}

/** 汇总 depcruise JSON 里的命中规则：`${ruleName}` → 依赖字符串数组。 */
function collectRuleHits(parsed) {
  const hits = new Map();
  const modules = (parsed && parsed.modules) || [];
  for (const mod of modules) {
    for (const dep of mod.dependencies || []) {
      for (const rule of dep.rules || []) {
        if (!hits.has(rule.name)) hits.set(rule.name, []);
        hits.get(rule.name).push(`${mod.source} → ${dep.resolved}`);
      }
    }
  }
  return hits;
}

describe('L4 静态规则自检：ESLint（api 层 0 SQL / 状态列写入口 / domain 纯规则层）', () => {
  test('api 层内嵌 SQL 被检出为 error（ADR-02/ADR-06）', () => {
    const { messages } = runEslintStdin(
      'server/modules/adjudication/api/probe.js',
      'const sql = "SELECT * FROM tasks WHERE id = ?";\nmodule.exports = sql;\n',
    );
    const hit = messages.find(
      (m) => m.ruleId === 'no-restricted-syntax' && /api 层禁止内嵌 SQL/.test(m.message),
    );
    assert.ok(hit, `未检出 api 层 SQL，实际 messages=${JSON.stringify(messages.map((m) => m.ruleId))}`);
    assert.equal(hit.severity, 2, 'api 层 SQL 应为 error 级');
  });

  test('api 层 require(mysql2) 被检出为 error', () => {
    const { messages } = runEslintStdin(
      'server/modules/adjudication/api/probe.js',
      "const mysql = require('mysql2');\nmodule.exports = mysql;\n",
    );
    const hit = messages.find((m) => /api 层不得直接 require mysql2/.test(m.message));
    assert.ok(hit, 'api 层 require(mysql2) 未检出');
    assert.equal(hit.severity, 2);
  });

  test('非 WorkflowPort 位置 UPDATE tasks 状态列被检出（ADR-04），WorkflowPort 文件豁免', () => {
    const code = "const sql = 'UPDATE tasks SET status = ? WHERE id = ?';\nmodule.exports = sql;\n";

    const nonWorkflow = runEslintStdin('server/modules/adjudication/service/probe.js', code);
    const hit = nonWorkflow.messages.find((m) => /WorkflowPort/.test(m.message));
    assert.ok(hit, '非 WorkflowPort 的 UPDATE tasks 状态列未被检出');

    const workflowPort = runEslintStdin('server/modules/task/service/workflowPort.js', code);
    assert.deepEqual(
      workflowPort.messages.filter((m) => /WorkflowPort/.test(m.message)),
      [],
      'WorkflowPort 文件应豁免状态列写入口检查',
    );
  });

  test('domain / kernel require(mysql2|express|db) 被检出为 error（纯规则层）', () => {
    for (const virtualPath of ['server/domain/probe.js', 'server/kernel/audit/probe.js']) {
      const { messages } = runEslintStdin(virtualPath, "const mysql = require('mysql2');\nmodule.exports = mysql;\n");
      const hit = messages.find((m) => /domain\/kernel 不得依赖/.test(m.message));
      assert.ok(hit, `${virtualPath} 的 require(mysql2) 未检出`);
      assert.equal(hit.severity, 2);
    }
  });

  test('既有 server/ 旧代码 P1 为 warn 基线：0 error（不阻断门禁）', () => {
    const { result, totals } = runEslintServer();
    assert.equal(result.error, undefined, `eslint spawn 失败：${result.error && result.error.message}`);
    assert.equal(result.status, 0, `eslint 对 server 退出码=${result.status}（期望 0，0 error）\n${String(result.stderr).slice(0, 600)}`);
    assert.equal(totals.errors, 0, `server/ 存在 ${totals.errors} 个 error（P1 基线应为 0 error）`);
    // 基线应有告警（旧路由直接 SQL 等）；不把数量写死，仅确保统计有效
    assert.ok(Number.isInteger(totals.warnings) && totals.warnings >= 0);
  });
});

describe('L4 静态规则自检：dependency-cruiser（DAG / 跨模块端口 / api 无 DB 依赖）', () => {
  let tmpDir = null;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'laas-depcruise-'));
    const write = (rel, content) => {
      const abs = path.join(tmpDir, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content, 'utf8');
    };
    // 假 node_modules（让 require('mysql2'/'express') 可解析，uniq 包名）
    write('package.json', '{"name":"depcruise-selfcheck","version":"1.0.0"}\n');
    write('node_modules/mysql2/package.json', '{"name":"mysql2","version":"1.0.0","main":"index.js"}\n');
    write('node_modules/mysql2/index.js', 'module.exports = {};\n');
    write('node_modules/express/package.json', '{"name":"express","version":"1.0.0","main":"index.js"}\n');
    write('node_modules/express/index.js', 'module.exports = {};\n');

    write('server/db.js', 'module.exports = {};\n');
    write('server/modules/task/service/workflowPort.js', 'module.exports = { apply() {} };\n');
    write('server/modules/annotation/repo/relRepo.js', 'module.exports = { find() {} };\n');
    write('server/modules/adjudication/repo/adjRepo.js', "const r = require('../../annotation/repo/relRepo.js');\nmodule.exports = { r };\n");
    write('server/modules/export/service/exportService.js', "const r = require('../../adjudication/repo/adjRepo.js');\nmodule.exports = { r };\n");
    // domain 越界：依赖 mysql2 + 业务模块
    write('server/domain/probe.js', "const m = require('mysql2');\nconst t = require('../modules/task/service/workflowPort.js');\nmodule.exports = { m, t };\n");
    // api 越界：require mysql2/express、require server/db、跨模块直连 task service
    write(
      'server/modules/adjudication/api/probe.js',
      "const m = require('mysql2');\nconst e = require('express');\nconst t = require('../../task/service/workflowPort.js');\nmodule.exports = { m, e, t };\n",
    );
    write('server/modules/adjudication/api/dbProbe.js', "const db = require('../../../db.js');\nmodule.exports = db;\n");
  });

  after(() => {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('违规依赖树命中预期规则（api 0 SQL/DB、跨模块端口、export 越层、domain 越界）', () => {
    const { result, parsed } = runDepcruise(tmpDir, 'server');
    assert.equal(result.error, undefined, `depcruise spawn 失败：${result.error && result.error.message}`);
    assert.ok(parsed, `depcruise 输出不可解析：\n${String(result.stderr).slice(0, 600)}`);
    const hits = collectRuleHits(parsed);
    const expected = [
      'api-no-db-dependency',
      'api-no-server-db',
      'cross-module-task-only-index',
      'cross-module-annotation-only-index',
      'export-not-to-adjudication',
      'kernel-domain-not-to-modules',
      'domain-kernel-no-npm-db-http',
      'domain-not-to-kernel-modules',
    ];
    const missing = expected.filter((name) => !hits.has(name));
    assert.deepEqual(
      missing,
      [],
      `以下规则未命中预期违规依赖：${missing.join(', ')}；实际命中：${[...hits.keys()].join(', ')}`,
    );
  });

  test('真实 server/（P1 报告基线）：0 error，可读地列出 warn/info 计数', () => {
    const { result, parsed } = runDepcruise(env.REPO_ROOT, 'server');
    assert.equal(result.error, undefined, `depcruise spawn 失败：${result.error && result.error.message}`);
    assert.ok(parsed, `depcruise 输出不可解析：\n${String(result.stderr).slice(0, 600)}`);
    assert.ok(
      Array.isArray(parsed.modules) && parsed.modules.length > 0,
      'depcruise 未巡航任何模块（路径或配置有误）',
    );
    const violations = (parsed.summary && parsed.summary.violations) || [];
    const errors = violations.filter((v) => v.rule && v.rule.severity === 'error');
    assert.deepEqual(
      errors.map((v) => `${v.rule.name}: ${v.from} → ${v.to}`),
      [],
      'P1 存在 error 级依赖违规（P1 全部规则为 warn/info，出现 error 说明配置被误改）',
    );
    // 记录当前 warn/info 数量（P2 转 error 后此处应变为 0 violation）
    const warnings = violations.filter((v) => v.rule && v.rule.severity === 'warn');
    assert.ok(Number.isInteger(warnings.length));
  });
});
