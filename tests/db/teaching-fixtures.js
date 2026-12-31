'use strict';

/**
 * tests/db/teaching-fixtures.js —— P4 教学表与教学底座夹具 loader（qa-verify 所有；只加载，不复制数据）
 *
 * 依据：database/README.md §12/§13（teaching_schema.sql 15 表 + fixtures/teaching_demo.sql 最小底座）、
 *      docs/specs/qa-verify.md §3（DDL 源 / 夹具唯一归属 database/fixtures/）、docs/plans/qa-verify.md T11。
 *
 * 加载顺序（database/README.md §13.1）：
 *   1) bootstrap（schema_v2.sql，27 表 + 种子 admin #1 / 指南 v1.2 #1 / 要素类型 1–12 / 关系类型 1–5）
 *   2) database/teaching_schema.sql（库名 token `argument_annotator_v2` → 测试库；+15 表 → 42）
 *   3) database/fixtures/00_seed_base.sql（纯数据；夹具用户 #8/#11/#12/#21/#31/#99）
 *   4) [可选] 生产夹具（如 c_tc_uc12_final.sql，供 REUSED_RESULT 复用已形成唯一关系集）
 *   5) database/fixtures/teaching_demo.sql（纯数据 INSERT IGNORE；班级 #1/#2、成员 #1–#8、知识点 #1–#5）
 *
 * 清理：`cleanupTeaching()` 重新 bootstrap → 回到「schema + seed only」27 表（教学表随库重建消失）。
 * 约束：
 *   - 只作用于通过 env.assertSafeTestDbName 校验的 *_test 库，绝不触碰 argument_annotator(_v2)；
 *   - 夹具文件必须是纯数据 INSERT（复用 tests/db/fixtures.js#assertPureDataFixture 校验，出现
 *     USE/CREATE/DROP/ALTER/TRUNCATE/DELETE/UPDATE 直接拒绝）；teaching_schema.sql 为 db 交付 DDL，
 *     仅做库名 token 替换后整文件执行（不改写内容）；
 *   - 缺夹具 / 缺 DDL / 缺凭据 → 立即抛错（不 skip、不空跑）。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const env = require('../config/env');
const dbHelper = require('../helpers/db');
const ids = require('../fixtures/ids');
const { bootstrap } = require('./bootstrap');
const fixtures = require('./fixtures');

const FIXTURE_DIR = fixtures.FIXTURE_DIR;

/** 教学 DDL 文件绝对路径（缺失 → GAP-005 文案，不 skip）。 */
function teachingSchemaPath() {
  const abs = path.join(env.REPO_ROOT, env.DDL_TEACHING_SOURCE_RELPATH);
  if (!fs.existsSync(abs)) {
    throw new env.DdlGapError(
      `[GAP-005][BLOCKED-DB] 缺少 P4 教学 DDL ${env.DDL_TEACHING_SOURCE_RELPATH}（应由 db-migration 交付）。` +
        '本 loader 不复制 DDL，也不会以 skip 充通过。',
    );
  }
  return abs;
}

/** 读取 teaching_schema.sql 并把库名 token 替换为测试库名（与 schema_v2.sql 同一测试引导口径）。 */
function readTeachingSchema({ databaseName } = {}) {
  const dbName = env.assertSafeTestDbName(databaseName || env.getDbName());
  const abs = teachingSchemaPath();
  const raw = fs.readFileSync(abs, 'utf8');
  const token = env.DDL_DATABASE_TOKEN; // argument_annotator_v2
  const sql = raw.split(token).join(dbName);
  const sha256 = crypto.createHash('sha256').update(raw).digest('hex');
  return { relPath: env.DDL_TEACHING_SOURCE_RELPATH, absPath: abs, raw, sql, sha256, database: dbName };
}

/**
 * 在已 bootstrap 的测试库上加载 teaching_schema.sql（15 张 teaching_* 表）。
 * @param {{databaseName?: string, connection?: object}} [options]
 * @returns {Promise<{relPath:string, sha256:string, database:string, tables:number}>}
 */
async function loadTeachingSchema(options) {
  const opts = options || {};
  const ddl = readTeachingSchema({ databaseName: opts.databaseName });
  const ownConn = !opts.connection;
  const conn = opts.connection || (await dbHelper.createMultiStatementConnection(ddl.database));
  try {
    await conn.query(ddl.sql);
    const teachingTables = await listTeachingTables(conn, ddl.database);
    return {
      relPath: ddl.relPath,
      sha256: ddl.sha256,
      database: ddl.database,
      tables: teachingTables.length,
      teachingTables,
    };
  } finally {
    if (ownConn) await conn.end().catch(() => {});
  }
}

/** 教学表名（`teaching_%` 且排除 `%_legacy`；README §12.2 口径）。 */
async function listTeachingTables(conn, database) {
  const dbName = env.assertSafeTestDbName(database || env.getDbName());
  const [rows] = await conn.query(
    "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME LIKE 'teaching\\_%' AND TABLE_NAME NOT LIKE '%\\_legacy' ORDER BY TABLE_NAME",
    [dbName],
  );
  return rows.map((row) => row.name);
}

/** 附录 B 表数（排除 `teaching_%` 与 `%_legacy`；README §12.2 口径）。 */
async function countAppendixBTables(conn, database) {
  const dbName = env.assertSafeTestDbName(database || env.getDbName());
  const [rows] = await conn.query(
    "SELECT COUNT(*) AS c FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME NOT LIKE 'teaching\\_%' AND TABLE_NAME NOT LIKE '%\\_legacy'",
    [dbName],
  );
  return Number(rows[0].c);
}

/**
 * 建立 P4 教学测试底座：bootstrap（27 表）→ teaching_schema（+15）→ 00_seed_base.sql
 * → [productionFixtures] → teaching_demo.sql。
 *
 * @param {{databaseName?: string, productionFixtures?: string[], withDemo?: boolean}} [options]
 * @returns {Promise<{database:string, files:string[], teachingDdl:object, users:object, ids:object}>}
 */
async function setupTeaching(options) {
  const opts = options || {};
  const dbName = env.assertSafeTestDbName(opts.databaseName || env.getDbName());

  // 1) 重建测试库（schema_v2.sql + 种子，27 表）
  await bootstrap({ quiet: true, databaseName: dbName });

  const conn = await dbHelper.createMultiStatementConnection(dbName);
  const files = [];
  try {
    // 2) 教学物理表 DDL（库名 token 替换）
    const ddl = readTeachingSchema({ databaseName: dbName });
    await conn.query(ddl.sql);
    files.push(`${ddl.relPath} (sha256=${ddl.sha256.slice(0, 8)})`);

    // 3) 夹具用户（纯数据）
    files.push(await fixtures.applySqlFile(conn, env.FIXTURE_SEED_FILE));

    // 4) 可选生产夹具（纯数据；如 c_tc_uc12_final.sql）
    for (const extra of opts.productionFixtures || []) {
      files.push(await fixtures.applySqlFile(conn, extra));
    }

    // 5) 教学演示底座（纯数据 INSERT IGNORE；班级/成员/知识点）
    if (opts.withDemo !== false) {
      files.push(await fixtures.applySqlFile(conn, ids.FIXTURE_FILES.TEACHING_DEMO));
    }

    const users = await dbHelper.readUsers(conn);
    return {
      database: dbName,
      mode: 'teaching',
      files,
      teachingDdl: { relPath: ddl.relPath, sha256: ddl.sha256 },
      users,
      ids: fixtures.buildIds(users),
    };
  } finally {
    await conn.end().catch(() => {});
  }
}

/** 清理：重新 bootstrap → 回到 schema + seed only（27 表；教学表随库重建消失）。 */
async function cleanupTeaching(options) {
  const opts = options || {};
  const dbName = env.assertSafeTestDbName(opts.databaseName || env.getDbName());
  const info = await bootstrap({ quiet: true, databaseName: dbName });
  const conn = await dbHelper.createAdminConnection();
  try {
    const tables = await dbHelper.listTables(conn, dbName);
    const teachingTables = await listTeachingTables(conn, dbName);
    if (tables.length !== env.EXPECTED_TABLE_COUNT || teachingTables.length !== 0) {
      throw new env.ConfigError(
        `cleanupTeaching 后表数=${tables.length}（期望 ${env.EXPECTED_TABLE_COUNT}）、teaching_* 表数=${
          teachingTables.length
        }（期望 0），测试库未回到「schema + seed only」。`,
        'CLEANUP_TEACHING_STATE',
      );
    }
  } finally {
    await conn.end().catch(() => {});
  }
  return { database: dbName, tables: info.tableCount, teachingTables: 0 };
}

/** 夹具路径辅助（tests/db/teaching-fixtures.test.js 用）。 */
function fixtureAbsPath(fileName) {
  const abs = path.join(FIXTURE_DIR, fileName);
  if (!fs.existsSync(abs)) {
    throw new env.DdlGapError(`[GAP-005][BLOCKED-DB] 缺少夹具文件 ${env.FIXTURES_DIR_RELPATH}/${fileName}。`);
  }
  return abs;
}

module.exports = {
  FIXTURE_DIR,
  teachingSchemaPath,
  readTeachingSchema,
  loadTeachingSchema,
  listTeachingTables,
  countAppendixBTables,
  setupTeaching,
  cleanupTeaching,
  fixtureAbsPath,
};
