'use strict';

/**
 * tests/db/constraints.test.js —— L0 约束边界门禁（qa-verify 所有，仅做门禁/适配）
 *
 * 依据：docs/specs/qa-verify.md §3 L0、§5、docs/decisions/answers/db-migration.md（夹具与约束脚本唯一归属）。
 * 口径：
 *   - 约束边界测试唯一实现：database/fixtures/run_constraint_tests.py（db-migration 所有，qa 不复制约束 SQL）；
 *     db 交付清单（2026-12-31 复跑）：正向夹具 8 + N1–N13 16 例 + ①–⑫ 23 例 + 参考 REF-* 4 例 + JSON-0..JSON-3 4 例 = 55 例；
 *     `JSON-*` 校验 database/fixtures/legacy-docs.sample.json（纯 JSON，不写库、不产生 errno）；
 *     N7b/N11b/N11c 等子项含在 N 系列内；⑬ 悬空指针归 db verify_migration.sql；
 *   - 本文件只 spawn 该脚本（cwd=仓库根），把 TEST_DB_* 映射为 MYSQL_* + TEST_DB_NAME，按退出码与输出判定：
 *     退出码 0、末行 ALL_PASS、无 [FAIL]/SOME_FAILED、合计行 PASS==总数/FAIL==0、[PASS] 项数不少于清单下限；
 *   - 不自行重建测试库（脚本自带重建与收尾：结束为 schema+seed only）；
 *   - errno 对齐 db 清单：允许集合 {0,1048,1062,1265,1364,1452,3819,1142}，且 1062/1452/3819/1265 必须出现；
 *   - 前后比对受保护库（argument_annotator / argument_annotator_v2）的 information_schema 元数据，确认未被触碰；
 *   - 脚本缺失 / 缺凭据 → 直接失败并给出 GAP 文案（不 skip、不空跑、不计通过）。
 *   - 并发约定：同一 *_test 库不能与其它 DB 门禁并行重建，`test:db` 必须 `--test-concurrency=1` 串行执行。
 */

const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const env = require('../config/env');
const dbHelper = require('../helpers/db');

const SCRIPT_ABS = path.join(env.REPO_ROOT, env.CONSTRAINT_TEST_SCRIPT_RELPATH);

/**
 * 清单下限（db 交付清单：正向夹具 8 + N1–N13 16 + ①–⑫ 23 + 参考 REF-* 4 + JSON-0..JSON-3 4 = 55）。
 * 只作下限断言：db 增补用例后此处保持通过，减少项则失败并需与 db 核对。
 * 非 SQL 类用例（FIX / POS / JSON）不产生 errno；errno 断言只解析 N 系列、①–⑫、REF-* 行给出的期望码。
 */
const MIN_PASS_COUNT = 55;

/**
 * errno 允许集合（对齐 db 清单）：
 *   0（应成功）/ 1048（显式 NULL）/ 1062（重复键）/ 1265（数据截断，非法枚举）/
 *   1364（strict 无默认 NOT NULL）/ 1452（外键）/ 3819（CHECK）；1142 为 P3 应用账号授权项保留。
 */
const ALLOWED_ERRNOS = [0, 1048, 1062, 1265, 1364, 1452, 3819, 1142];
/** 必须出现的 errno（重复键 / 外键 / CHECK / 数据截断）。 */
const REQUIRED_ERRNOS = [1062, 1452, 3819, 1265];

function buildChildEnv() {
  const cfg = env.requireDbConfig({ forLabel: 'tests/db/constraints.test.js' });
  const dbName = env.assertSafeTestDbName(cfg.database);
  const childEnv = {
    ...process.env,
    // db 脚本读 MYSQL_* + TEST_DB_NAME
    MYSQL_HOST: cfg.host,
    MYSQL_PORT: String(cfg.port),
    MYSQL_USER: cfg.user,
    MYSQL_PASSWORD: cfg.password,
    TEST_DB_NAME: dbName,
    // Windows 控制台编码，避免中文输出乱码影响解析
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
  };
  if (process.env.MYSQL_BIN) childEnv.MYSQL_BIN = process.env.MYSQL_BIN;
  return { childEnv, dbName };
}

function parseCounts(stdout) {
  const passLines = stdout.split(/\r?\n/).filter((line) => /\[PASS\]/.test(line));
  const failLines = stdout.split(/\r?\n/).filter((line) => /\[FAIL\]/.test(line));
  return { passCount: passLines.length, failLines, passLines };
}

describe('L0 约束边界门禁：database/fixtures/run_constraint_tests.py（唯一实现）', () => {
  let runResult = null;
  let beforeSnapshot = null;
  let afterSnapshot = null;
  let childEnv = null;
  let dbName = null;

  before(async () => {
    if (!fs.existsSync(SCRIPT_ABS)) {
      throw new env.DdlGapError(
        `[GAP-005][BLOCKED-DB] 缺少约束边界测试唯一实现 ${env.CONSTRAINT_TEST_SCRIPT_RELPATH}（应由 db-migration 交付）。` +
          '本门禁不以 skip 或自写约束用例替代；待 db 交付后重跑 `npm --prefix tests run test:db`。',
      );
    }
    const built = buildChildEnv();
    childEnv = built.childEnv;
    dbName = built.dbName;

    // 受保护库元数据快照（只读 information_schema，不连接那两个库）
    const admin = await dbHelper.createAdminConnection();
    try {
      beforeSnapshot = await dbHelper.snapshotProtectedSchemas(admin);
    } finally {
      await admin.end().catch(() => {});
    }

    const pythonCandidates = process.env.PYTHON
      ? [process.env.PYTHON]
      : process.platform === 'win32'
        ? ['python', 'python3', 'py']
        : ['python3', 'python'];
    const python = pythonCandidates.find((cmd) => {
      const probe = spawnSync(cmd, ['--version'], { encoding: 'utf8', timeout: 5000 });
      return !probe.error && probe.status === 0;
    });
    if (!python) {
      throw new Error(
        `找不到可用的 Python 解释器（尝试：${pythonCandidates.join(', ')}）；可用 PYTHON 环境变量指定。`,
      );
    }
    runResult = spawnSync(python, [SCRIPT_ABS], {
      cwd: env.REPO_ROOT,
      env: childEnv,
      encoding: 'utf8',
      timeout: 300000,
      maxBuffer: 32 * 1024 * 1024,
    });

    const adminAfter = await dbHelper.createAdminConnection();
    try {
      afterSnapshot = await dbHelper.snapshotProtectedSchemas(adminAfter);
      // 脚本运行后测试库仍应存在且为「schema + seed only」可用的 27 表库
      const tables = await dbHelper.listTables(adminAfter, dbName);
      assert.equal(
        tables.length,
        env.EXPECTED_TABLE_COUNT,
        `约束门禁结束后测试库表数=${tables.length}（期望 ${env.EXPECTED_TABLE_COUNT}）`,
      );
    } finally {
      await adminAfter.end().catch(() => {});
    }
  });

  test('脚本可执行：退出码 0（任一用例 FAIL 即非 0）', () => {
    assert.ok(runResult, '未执行约束脚本');
    assert.equal(runResult.error, undefined, `spawn 失败：${runResult.error && runResult.error.message}`);
    assert.equal(
      runResult.status,
      0,
      `退出码=${runResult.status}（期望 0）。stdout 尾部：\n${(runResult.stdout || '').split(/\r?\n/).slice(-25).join('\n')}\nstderr 尾部：\n${(runResult.stderr || '').split(/\r?\n/).slice(-15).join('\n')}`,
    );
  });

  test('输出末行 ALL_PASS、合计一致（PASS == 总数、FAIL == 0）且无 [FAIL] / SOME_FAILED', () => {
    const stdout = runResult.stdout || '';
    const { failLines } = parseCounts(stdout);
    assert.deepEqual(failLines, [], `存在 [FAIL] 行：${failLines.join(' | ')}`);
    assert.doesNotMatch(stdout, /SOME_FAILED/, '输出含 SOME_FAILED');
    assert.match(stdout, /^ALL_PASS/m, '输出缺少 ALL_PASS 末行');
    const total = stdout.match(/==\s*合计\s*(\d+)\s*例：PASS\s*(\d+)\s*\/\s*FAIL\s*(\d+)\s*==/);
    assert.ok(total, '输出缺少「== 合计 N 例：PASS x / FAIL y ==」汇总行');
    assert.equal(Number(total[2]), Number(total[1]), 'PASS 数与总数不一致');
    assert.equal(Number(total[3]), 0, 'FAIL 数应为 0');
    assert.equal(runResult.stderr ? runResult.stderr.trim() : '', '', 'stderr 应为空（脚本异常会写 stderr）');
  });

  test(`[PASS] 项数 ≥ ${MIN_PASS_COUNT}（正向夹具 8 + N1–N13 16 + ①–⑫ 23 + REF 4 + JSON 4）`, () => {
    const { passCount } = parseCounts(runResult.stdout || '');
    // 实际数量由 db 交付清单核定；此处只保留下限断言，超出部分不视为异常
    assert.ok(
      passCount >= MIN_PASS_COUNT,
      `[PASS] 项数=${passCount}，低于清单下限 ${MIN_PASS_COUNT}（db 清单：正向夹具 8 + N1–N13 16 + ①–⑫ 23 + REF 4 + JSON 4）`,
    );
  });

  test('errno 与 db 清单对齐（允许集合内，且 1062/1452/3819/1265 必须出现）', () => {
    const stdout = runResult.stdout || '';
    const observed = new Set();
    for (const re of [/→\s*(\d+)/g, /ERROR\s+(\d+)/g]) {
      re.lastIndex = 0;
      let m = re.exec(stdout);
      while (m) {
        observed.add(Number(m[1]));
        m = re.exec(stdout);
      }
    }
    assert.ok(observed.size > 0, '未能从输出解析出任何期望 errno（脚本输出格式已变？）');
    const outside = [...observed].filter((code) => !ALLOWED_ERRNOS.includes(code));
    assert.deepEqual(
      outside,
      [],
      `输出出现允许集合外的 errno：${outside.join(',')}（允许：${ALLOWED_ERRNOS.join('/')}）`,
    );
    for (const required of REQUIRED_ERRNOS) {
      assert.ok(
        observed.has(required),
        `输出未出现必须覆盖的 errno ${required}（1062 重复键 / 1452 外键 / 3819 CHECK / 1265 数据截断），实际=${[...observed].join(',')}`,
      );
    }
  });

  test('门禁确实作用于测试库（输出 target db = 校验后的 *_test 库）', () => {
    const stdout = runResult.stdout || '';
    assert.match(
      stdout,
      new RegExp(`target db\\s*:\\s*${dbName}\\b`),
      `未在输出中看到 target db : ${dbName}（可能未按 TEST_DB_NAME 运行）`,
    );
    for (const protectedName of env.PROTECTED_DB_NAMES) {
      assert.ok(
        !new RegExp(`target db\\s*:\\s*${protectedName}\\b`).test(stdout),
        `约束脚本目标库为受保护库 ${protectedName}`,
      );
    }
  });

  test('受保护库（argument_annotator / argument_annotator_v2）元数据未被触碰', () => {
    const diffs = dbHelper.diffSnapshots(beforeSnapshot, afterSnapshot);
    assert.deepEqual(diffs, [], `受保护库元数据发生变化：${diffs.join('; ')}`);
  });
});
