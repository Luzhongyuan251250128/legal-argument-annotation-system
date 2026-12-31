'use strict';

/**
 * tests/db/ddl.test.js —— L0 DDL 门禁（qa-verify 所有）
 *
 * 依据：docs/specs/qa-verify.md §3 L0、§4 P1 验收标志、§5。
 * 断言口径：
 *   - DDL 唯一真源 database/schema_v2.sql（token 替换库名）→ 重建测试库 → 默认 27 张表（P4 可选缓存 28 张）；
 *   - 结构断言由 DDL 文本与 information_schema 实际状态双向比对（CHECK / FK / UNIQUE / STORED 生成列），
 *     防止「DDL 写了但库内未生效」（MySQL < 8.0.16 时 CHECK 静默失效）；
 *   - 种子唯一一份：admin #1、指南 v1.2 #1（PUBLISHED）、要素类型 12（可标注 10）、关系类型 5；
 *   - 缺凭据 / 缺 DDL → 直接失败并给出 GAP 文案，不 skip、不空跑。
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');

const ddlSource = require('./ddl-source');
const env = require('../config/env');
const dbHelper = require('../helpers/db');
const ids = require('../fixtures/ids');
const { bootstrap } = require('./bootstrap');

const DDL_TEXT = ddlSource.readDdlFile(env.DDL_SOURCE_RELPATH).text;
const DDL_BODY = ddlSource.stripSqlComments(DDL_TEXT);

function parseDdlChecks(sql) {
  const names = [];
  const re = /CONSTRAINT\s+(chk_[A-Za-z0-9_]+)\s+CHECK/gi;
  let m = re.exec(sql);
  while (m) {
    names.push(m[1]);
    m = re.exec(sql);
  }
  return names;
}

function parseDdlForeignKeys(sql) {
  const names = [];
  const re = /CONSTRAINT\s+(fk_[A-Za-z0-9_]+)\s+FOREIGN KEY/gi;
  let m = re.exec(sql);
  while (m) {
    names.push(m[1]);
    m = re.exec(sql);
  }
  return names;
}

function parseDdlUniqueKeys(sql) {
  const result = new Map();
  const re = /UNIQUE\s+KEY\s+`?([A-Za-z0-9_]+)`?\s*\(([^)]*)\)/gi;
  let m = re.exec(sql);
  while (m) {
    const cols = m[2]
      .split(',')
      .map((part) => part.trim().replace(/`/g, '').replace(/\s+(ASC|DESC)$/i, ''))
      .map((part) => part.replace(/\(\d+\)$/, ''))
      .filter(Boolean);
    result.set(m[1], cols);
    m = re.exec(sql);
  }
  return result;
}

function parseDdlGeneratedColumns(sql) {
  const result = new Map();
  const lineRe = /^\s*`?([A-Za-z0-9_]+)`?\s+[^,\n]*GENERATED\s+ALWAYS\s+AS\s*\([^\n]*?\b(STORED|VIRTUAL)\b/gim;
  let m = lineRe.exec(sql);
  while (m) {
    result.set(m[1], m[2].toUpperCase());
    m = lineRe.exec(sql);
  }
  return result;
}

const DDL_CHECKS = parseDdlChecks(DDL_BODY);
const DDL_FKS = parseDdlForeignKeys(DDL_BODY);
const DDL_UNIQUE_KEYS = parseDdlUniqueKeys(DDL_BODY);
const DDL_GENERATED = parseDdlGeneratedColumns(DDL_BODY);

describe('L0 DDL 门禁：database/schema_v2.sql → 测试库', () => {
  let pool;
  let info;

  before(async () => {
    // 重建测试库（缺凭据/缺 DDL 时抛出 GAP 文案 → 本文件失败，不 skip）
    info = await bootstrap({ quiet: true });
    pool = dbHelper.createPool();
  });

  after(async () => {
    await dbHelper.closePool(pool);
  });

  test('L0-01 DDL 源唯一（database/schema_v2.sql）且解析表数 = 27', () => {
    assert.equal(info.ddlSource, env.DDL_SOURCE_RELPATH);
    assert.match(info.ddlSha256, /^[0-9a-f]{64}$/);
    const parsed = ddlSource.extractTableNames(DDL_TEXT);
    assert.equal(
      parsed.length,
      env.EXPECTED_TABLE_COUNT,
      `DDL 解析表数=${parsed.length}，口径=${env.EXPECTED_TABLE_COUNT}：${parsed.join(',')}`,
    );
  });

  test('L0-02 建库后表数 = 27，且表名与 DDL 完全一致（默认不建可选缓存表）', async () => {
    const tables = await dbHelper.listTables(pool, info.database);
    assert.equal(tables.length, env.EXPECTED_TABLE_COUNT, `实际表数=${tables.length}：${tables.join(',')}`);
    assert.deepEqual(
      tables.slice().sort(),
      ddlSource.extractTableNames(DDL_TEXT).slice().sort(),
      '库内表集合与 DDL 解析结果不一致',
    );
    assert.ok(
      !tables.includes('granularity_comparisons'),
      'granularity_comparisons 为 P4 可选缓存表（第 28 张），默认 27 表口径下不应存在',
    );
  });

  test('L0-03 全部表 InnoDB + utf8mb4_unicode_ci', async () => {
    const rows = await dbHelper.fetchRows(
      pool,
      'SELECT TABLE_NAME AS name, ENGINE AS engine, TABLE_COLLATION AS collation FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME',
      [info.database],
    );
    const bad = rows.filter((row) => row.engine !== 'InnoDB' || row.collation !== 'utf8mb4_unicode_ci');
    assert.deepEqual(
      bad.map((row) => `${row.name}:${row.engine}/${row.collation}`),
      [],
      '存在非 InnoDB 或非 utf8mb4_unicode_ci 的表',
    );
  });

  test('L0-04 DDL 声明的 CHECK 约束在库内全部生效（MySQL ≥8.0.16 才强制）', async () => {
    assert.ok(DDL_CHECKS.length >= 20, `解析到 CHECK 约束仅 ${DDL_CHECKS.length} 个，解析可能失准`);
    const rows = await dbHelper.fetchRows(
      pool,
      "SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = ? AND CONSTRAINT_TYPE = 'CHECK'",
      [info.database],
    );
    const present = new Set(rows.map((row) => row.name));
    const missing = DDL_CHECKS.filter((name) => !present.has(name));
    assert.deepEqual(missing, [], '库内缺失 CHECK 约束（DDL 与库不一致或服务端未强制 CHECK）');
    assert.ok(present.has('chk_item_autopass'), '缺少 adjudication_items.chk_item_autopass（TC-16 兜底约束）');
    assert.ok(present.has('chk_item_reason'), '缺少 adjudication_items.chk_item_reason（BR-52 兜底约束）');
  });

  test('L0-05 DDL 声明的外键在库内全部存在（含 unique_relation_endpoints 复合 FK）', async () => {
    assert.ok(DDL_FKS.length >= 30, `解析到 FK 仅 ${DDL_FKS.length} 个，解析可能失准`);
    const rows = await dbHelper.fetchRows(
      pool,
      'SELECT CONSTRAINT_NAME AS name FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ?',
      [info.database],
    );
    const present = new Set(rows.map((row) => row.name));
    const missing = DDL_FKS.filter((name) => !present.has(name));
    assert.deepEqual(missing, [], '库内缺失外键约束');

    const [fk] = await dbHelper.fetchRows(
      pool,
      'SELECT COUNT(*) AS c FROM information_schema.KEY_COLUMN_USAGE WHERE CONSTRAINT_SCHEMA = ? AND CONSTRAINT_NAME = ?',
      [info.database, 'fk_ure_set_base'],
    );
    assert.equal(
      Number(fk.c),
      Number(ids.DDL_FK_URE_SET_BASE_COLUMNS),
      'fk_ure_set_base 应为复合外键 (unique_relation_set_id, baseline_prop_set_id)',
    );
  });

  test('L0-06 DDL 声明的 UNIQUE 键（含生成列唯一键 uk_rel_active_dedup / uk_idem_scope）列序一致', async () => {
    assert.ok(DDL_UNIQUE_KEYS.size >= 20, `解析到 UNIQUE 键仅 ${DDL_UNIQUE_KEYS.size} 个，解析可能失准`);
    const rows = await dbHelper.fetchRows(
      pool,
      'SELECT INDEX_NAME AS name, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS cols FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND NON_UNIQUE = 0 AND INDEX_NAME <> \'PRIMARY\' GROUP BY INDEX_NAME',
      [info.database],
    );
    const present = new Map(rows.map((row) => [row.name, String(row.cols).split(',')]));
    const diffs = [];
    for (const [name, cols] of DDL_UNIQUE_KEYS) {
      if (!present.has(name)) {
        diffs.push(`缺失 ${name}`);
        continue;
      }
      const actual = present.get(name);
      if (actual.join(',') !== cols.join(',')) {
        diffs.push(`${name} 列序 DDL=[${cols.join(',')}] 库内=[${actual.join(',')}]`);
      }
    }
    assert.deepEqual(diffs, [], 'UNIQUE 键缺失或列序不一致');
    assert.deepEqual(present.get('uk_idem_scope'), ['scope', 'scope_key', 'idem_key']);
    assert.deepEqual(present.get('uk_rel_active_dedup'), ['annotation_version_id', 'active_dedup_key']);
    assert.deepEqual(present.get('uk_snap_urs'), ['unique_relation_set_id']);
  });

  test('L0-07 STORED 生成列存在且为 STORED（adjudicator_slot / formed_flag / active_dedup_key）', async () => {
    assert.ok(DDL_GENERATED.size >= 3, `解析到生成列仅 ${DDL_GENERATED.size} 个，解析可能失准`);
    const rows = await dbHelper.fetchRows(
      pool,
      "SELECT TABLE_NAME AS tbl, COLUMN_NAME AS name, EXTRA AS extra FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND EXTRA LIKE '%GENERATED%'",
      [info.database],
    );
    const present = new Map(rows.map((row) => [row.name, row.extra]));
    const diffs = [];
    for (const [name, kind] of DDL_GENERATED) {
      if (!present.has(name)) {
        diffs.push(`缺失生成列 ${name}`);
        continue;
      }
      const extra = String(present.get(name)).toUpperCase();
      if (!extra.includes(kind) || !extra.includes('GENERATED')) {
        diffs.push(`${name} 期望 ${kind}，实际 EXTRA=${extra}`);
      }
    }
    assert.deepEqual(diffs, [], '生成列缺失或存储方式不符');
    for (const name of ['adjudicator_slot', 'formed_flag', 'active_dedup_key']) {
      assert.ok(present.has(name), `缺少关键生成列 ${name}`);
    }
  });

  test('L0-08 种子唯一一份且已加载（admin #1 / 指南 v1.2 #1 PUBLISHED / 要素类型 12 / 关系类型 5）', async () => {
    const admin = await dbHelper.fetchRows(pool, 'SELECT id, username, roles, teaching_role, can_export FROM users');
    assert.equal(admin.length, 1, 'schema 种子应只含 admin #1；夹具用户由 database/fixtures/00_seed_base.sql 提供');
    assert.equal(Number(admin[0].id), ids.SEED_ADMIN_USER_ID);
    assert.equal(admin[0].username, ids.SEED_ADMIN_USERNAME);

    const guidelines = await dbHelper.fetchRows(
      pool,
      'SELECT id, version_no, status, published_at FROM guideline_versions ORDER BY id',
    );
    assert.equal(guidelines.length, 1);
    assert.equal(Number(guidelines[0].id), ids.SEED_GUIDELINE_VERSION_ID);
    assert.equal(guidelines[0].version_no, ids.SEED_GUIDELINE_VERSION_NO);
    assert.equal(guidelines[0].status, 'PUBLISHED');
    assert.ok(guidelines[0].published_at, 'PUBLISHED 指南应有 published_at（chk_gv_pub）');

    const elementTypes = await dbHelper.countRows(pool, 'guideline_element_types');
    assert.equal(elementTypes, ids.SEED_ELEMENT_TYPE_COUNT);
    const annotatable = await dbHelper.countRows(
      pool,
      'guideline_element_types',
      'annotation_enabled = 1',
    );
    assert.equal(annotatable, ids.SEED_ELEMENT_TYPE_ANNOTATABLE_COUNT);

    const relationTypes = await dbHelper.countRows(pool, 'guideline_relation_types');
    assert.equal(relationTypes, ids.SEED_RELATION_TYPE_COUNT);
  });

  test('L0-09 DDL token 替换后不含受保护库名残留（不会误触 argument_annotator / argument_annotator_v2）', () => {
    const replaced = ddlSource.replaceDatabaseToken(DDL_TEXT, info.database);
    const leftover = ddlSource.stripSqlComments(replaced).match(/\bargument_annotator_v2\b/);
    assert.equal(leftover, null, 'DDL 替换后仍残留受保护库名 token');
    assert.ok(
      replaced.includes(`USE ${info.database};`),
      'DDL 的 USE 语句应指向测试库',
    );
  });

  test('L0-10 P4 可选缓存表（schema_v2_optional_cache.sql）可建第 28 张表，随后恢复默认 27 表', async () => {
    let cached;
    try {
      cached = await bootstrap({ quiet: true, withCache: true });
      assert.equal(cached.tableCount, env.EXPECTED_TABLE_COUNT_WITH_CACHE);
      const tables = await dbHelper.listTables(pool, cached.database);
      assert.ok(tables.includes('granularity_comparisons'), '可选缓存表 granularity_comparisons 未创建');
      assert.equal(tables.length, env.EXPECTED_TABLE_COUNT_WITH_CACHE);
    } finally {
      // 清理：恢复默认 27 表状态（schema + seed only），避免影响后续门禁
      await bootstrap({ quiet: true });
      const restored = await dbHelper.listTables(pool, env.getDbName());
      assert.equal(restored.length, env.EXPECTED_TABLE_COUNT);
      assert.ok(!restored.includes('granularity_comparisons'));
    }
  });
});
