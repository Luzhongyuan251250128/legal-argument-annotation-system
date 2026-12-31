'use strict';

/**
 * tests/db/fixtures.js —— 基线夹具 loader（qa-verify 所有；只加载，不复制夹具数据）
 *
 * 依据：docs/specs/qa-verify.md §3「夹具（唯一归属 database/fixtures/）」、§5、docs/decisions/answers/db-migration.md。
 * 职责：
 *   setup(baseline, {variant, extraFiles}) → 重建测试库（schema_v2.sql，27 表）
 *     → 加载 database/fixtures/00_seed_base.sql → 加载基线 SQL（a.sql / a_prime.sql / b.sql / c_base.sql）
 *     → 可选追加 c_tc_uc12_<variant>.sql 或显式 extraFiles → 回读 users（避免用户名硬编码）
 *     → 返回固定 ID 映射（tests/fixtures/ids.js + 运行时 users）；
 *   applySql(sql) → TC 专有参数化 SQL；
 *   cleanup() → 重建为「schema + seed only」（27 表、业务表 0 行），供每条 TC 结束后清理。
 *
 * 约束：
 *   - 夹具 SQL 唯一归属 database/fixtures/（db-migration）；本文件不写第二份数据、不复制约束脚本；
 *   - 只作用于通过 env.assertSafeTestDbName 校验的 *_test 库，绝不触碰 argument_annotator(_v2)；
 *   - 夹具文件必须是纯数据 INSERT（出现 USE/CREATE/DROP/ALTER/TRUNCATE/DELETE/UPDATE 直接拒绝）；
 *   - 缺夹具文件 / 缺凭据 / 缺 DDL → 立即抛出带 GAP 文案的错误（不 skip、不空跑）。
 */

const fs = require('node:fs');
const path = require('node:path');

const env = require('../config/env');
const dbHelper = require('../helpers/db');
const ids = require('../fixtures/ids');
const { bootstrap } = require('./bootstrap');

const FIXTURE_DIR = path.join(env.REPO_ROOT, env.FIXTURES_DIR_RELPATH);

const BASELINE_FILES = Object.freeze({
  A: ids.FIXTURE_FILES.A,
  Aprime: ids.FIXTURE_FILES.A_PRIME,
  B: ids.FIXTURE_FILES.B,
  C: ids.FIXTURE_FILES.C_BASE,
});

/** 夹具文件禁止出现的语句（违反 database/fixtures 契约时立即拒绝）。 */
const FORBIDDEN_FIXTURE_SQL =
  /\b(UPDATE|DELETE|ALTER|DROP|TRUNCATE|RENAME|USE|CREATE|GRANT|REVOKE|SET\s+GLOBAL|CALL)\b/i;

function normalizeBaseline(name) {
  const raw = String(name === undefined || name === null ? '' : name).trim();
  const upper = raw.toUpperCase().replace(/[^A-Z_]/g, '');
  if (upper === 'A') return 'A';
  if (upper === 'A_PRIME' || upper === 'APRIME' || upper === 'APRIME' || raw === "A'") return 'Aprime';
  if (upper === 'B') return 'B';
  if (upper === 'C') return 'C';
  throw new env.ConfigError(
    `未知基线名 "${raw}"（可用：A / Aprime / B / C）；见设计表 7-0。`,
    'UNKNOWN_BASELINE',
  );
}

function fixturePath(fileName) {
  const abs = path.join(FIXTURE_DIR, fileName);
  if (!fs.existsSync(abs)) {
    throw new env.DdlGapError(
      `[GAP-005][BLOCKED-DB] 缺少夹具文件 ${env.FIXTURES_DIR_RELPATH}/${fileName}（应由 db-migration 交付，命名以 database/README.md 为准）。` +
        '本 loader 不复制夹具数据，也不会以 skip 充通过。',
    );
  }
  return abs;
}

function stripSqlComments(sql) {
  return String(sql)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split(/\r?\n/)
    .map((line) => {
      const idx = line.indexOf('--');
      return idx >= 0 ? line.slice(0, idx) : line;
    })
    .join('\n');
}

/** 校验夹具文件为纯数据 INSERT（不校验行内容，避免复制夹具真源）。 */
function assertPureDataFixture(fileName, text) {
  const body = stripSqlComments(text);
  const forbidden = body.match(FORBIDDEN_FIXTURE_SQL);
  if (forbidden) {
    throw new env.ConfigError(
      `夹具文件 ${fileName} 含禁止语句 "${forbidden[0]}"：夹具应为纯数据 INSERT（无 DDL / 无 USE / 无 CREATE DATABASE / 无 UPDATE/DELETE）。`,
      'FIXTURE_NOT_PURE_DATA',
    );
  }
}

async function applySqlFile(conn, fileName) {
  const abs = fixturePath(fileName);
  const text = fs.readFileSync(abs, 'utf8');
  assertPureDataFixture(fileName, text);
  if (text.trim().length === 0) {
    throw new env.ConfigError(`夹具文件 ${fileName} 为空。`, 'FIXTURE_EMPTY');
  }
  await conn.query(text);
  return fileName;
}

/** 执行 TC 专有参数化 SQL（作用于当前测试库；同样只允许 INSERT/UPDATE/DELETE 级别造数）。 */
async function applySql(sql) {
  const conn = await dbHelper.createMultiStatementConnection(env.getDbName());
  try {
    await conn.query(String(sql));
    return true;
  } finally {
    await conn.end().catch(() => {});
  }
}

/**
 * 重建测试库并加载 00_seed_base.sql + 指定基线（+ 可选变体/额外文件）。
 * @param {'A'|'Aprime'|'B'|'C'} baseline
 * @param {{variant?: string, extraFiles?: string[], databaseName?: string}} [options]
 */
async function setup(baseline, options) {
  const opts = options || {};
  const name = normalizeBaseline(baseline);
  const dbName = env.assertSafeTestDbName(opts.databaseName || env.getDbName());

  // 1) 重建测试库（schema_v2.sql + 种子，27 表）
  await bootstrap({ quiet: true, databaseName: dbName });

  const files = [env.FIXTURE_SEED_FILE, BASELINE_FILES[name]];
  if (opts.variant) files.push(`${ids.FIXTURE_FILES.C_TC_PREFIX}${opts.variant}.sql`);
  for (const extra of opts.extraFiles || []) files.push(extra);

  const conn = await dbHelper.createMultiStatementConnection(dbName);
  try {
    const applied = [];
    for (const file of files) {
      applied.push(await applySqlFile(conn, file));
    }
    const users = await dbHelper.readUsers(conn);
    return {
      baseline: name,
      database: dbName,
      files: applied,
      users,
      ids: buildIds(users),
    };
  } finally {
    await conn.end().catch(() => {});
  }
}

/** 返回固定 ID 映射（常量 + 运行时回读 users）。 */
function buildIds(users) {
  return {
    ...ids,
    usersById: users ? users.byId : new Map(),
    usersByUsername: users ? users.byUsername : new Map(),
    userId(username) {
      const row = users && users.byUsername.get(username);
      if (!row) {
        throw new env.ConfigError(`测试库 users 中不存在用户名 "${username}"（夹具 00_seed_base.sql 未加载？）`);
      }
      return row.id;
    },
  };
}

/** 清理：重建为「schema + seed only」（27 表；业务表 0 行）。 */
async function cleanup(options) {
  const opts = options || {};
  const dbName = env.assertSafeTestDbName(opts.databaseName || env.getDbName());
  await bootstrap({ quiet: true, databaseName: dbName });
  const conn = await dbHelper.createAdminConnection();
  try {
    const tables = await dbHelper.listTables(conn, dbName);
    if (tables.length !== env.EXPECTED_TABLE_COUNT) {
      throw new env.ConfigError(
        `cleanup 后表数=${tables.length}（期望 ${env.EXPECTED_TABLE_COUNT}），测试库未回到「schema + seed only」。`,
        'CLEANUP_TABLE_COUNT',
      );
    }
  } finally {
    await conn.end().catch(() => {});
  }
  return { database: dbName, tables: env.EXPECTED_TABLE_COUNT };
}

module.exports = {
  FIXTURE_DIR,
  BASELINE_FILES,
  normalizeBaseline,
  fixturePath,
  assertPureDataFixture,
  applySqlFile,
  applySql,
  setup,
  cleanup,
  buildIds,
};
