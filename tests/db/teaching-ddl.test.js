'use strict';

/**
 * tests/db/teaching-ddl.test.js —— P4 L0 教学 DDL / 教学底座夹具门禁（qa-verify 所有）
 *
 * 依据：database/teaching_schema.sql（15 张 teaching_*，附录 B 27/28 表之外、与生产表零 FK 交叉）、
 *      database/README.md §12（表清单/加载顺序/计数口径/核对 SQL）与 §13（fixtures/teaching_demo.sql）、
 *      database/fixtures/teaching_demo.sql 头注（固定 id / 跨班布局 / 纯数据 / 可重复加载）、
 *      docs/specs/qa-verify.md §3 L0 行、docs/plans/qa-verify.md T11。
 *
 * 断言口径（只用 db 交付的 DDL/夹具，不复制数据）：
 *   - teaching_schema.sql 建 15 张教学表 → 库内总表 42（27 + 15）；附录 B 口径（排除 `teaching_%`/`%_legacy`）仍 27；
 *   - 教学表与生产表 **零跨表 FK**（双向 0 行）；教学内部 FK 22 个 / 13 张表带 FK；
 *   - 15 张表 InnoDB + utf8mb4_unicode_ci；无视图/触发器/存储过程；
 *   - teaching_schema.sql 幂等：重复加载 rc=0，表数与既有数据不变；DDL 文本不含 DROP/TRUNCATE/
 *     SET FOREIGN_KEY_CHECKS=0/视图/触发器/存储过程，且全部 `CREATE TABLE IF NOT EXISTS`；
 *   - teaching_demo.sql 为纯数据 INSERT IGNORE（不写生产表、不含 DDL/USE/UPDATE/DELETE），
 *     固定 id（班级 #1/#2、成员 #1–#8 跨班布局、知识点 #1–#5）、下游 0 行、可重复加载且不覆盖既有行；
 *   - 可选缓存 `schema_v2_optional_cache.sql` + teaching → 28 + 15 = 43（附录 B 28 / 教学 15）；测试后恢复 27 表。
 *
 * 缺凭据 / 缺 DDL → 直接失败（GAP-001 / GAP-005 文案），不 skip、不空跑。
 * 结束 cleanupTeaching() → 重新 bootstrap 回到「schema + seed only」27 表（教学表随库重建消失）。
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const env = require('../config/env');
const dbHelper = require('../helpers/db');
const ids = require('../fixtures/ids');
const fixtures = require('./fixtures');
const ddlSource = require('./ddl-source');
const { bootstrap } = require('./bootstrap');
const teaching = require('./teaching-fixtures');

const T = ids.TEACHING;

async function fkRows(pool, database) {
  return dbHelper.fetchRows(
    pool,
    'SELECT TABLE_NAME AS tbl, COLUMN_NAME AS col, REFERENCED_TABLE_NAME AS refTbl, CONSTRAINT_NAME AS name ' +
      'FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL ' +
      "AND TABLE_NAME NOT LIKE '%\\_legacy' AND REFERENCED_TABLE_NAME NOT LIKE '%\\_legacy' " +
      'ORDER BY TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION',
    [database],
  );
}

describe('P4 L0 教学 DDL 门禁：database/teaching_schema.sql（15 张 teaching_*）', () => {
  let pool;
  let info;

  before(async () => {
    // 重建测试库（27 表）→ 加载教学 DDL（+15）
    info = await bootstrap({ quiet: true });
    await teaching.loadTeachingSchema({ databaseName: info.database });
    pool = dbHelper.createPool();
  });

  after(async () => {
    await dbHelper.closePool(pool);
    // 回到 bootstrap 态（27 表，无 teaching_*）
    await teaching.cleanupTeaching();
  });

  test('P4-DDL-01 teaching_schema.sql 建 15 张教学表（总表数 42；附录 B 口径仍 27）', async () => {
    const tables = await dbHelper.listTables(pool, info.database);
    const teachingTables = await teaching.listTeachingTables(pool, info.database);
    assert.equal(
      teachingTables.length,
      T.TABLE_COUNT,
      `教学表数应为 ${T.TABLE_COUNT}，实际 ${teachingTables.length}：${teachingTables.join(', ')}`,
    );
    assert.deepEqual(
      teachingTables.slice().sort(),
      T.TABLE_NAMES.slice().sort(),
      '教学表名与 teaching_schema.sql 表清单（ids.TEACHING.TABLE_NAMES）不一致',
    );
    assert.equal(
      tables.length,
      T.TOTAL_TABLES_WITH_TEACHING,
      `库内总表数应为 ${T.TOTAL_TABLES_WITH_TEACHING}（27 + 15），实际 ${tables.length}`,
    );
    const appendixB = await teaching.countAppendixBTables(pool, info.database);
    assert.equal(appendixB, env.EXPECTED_TABLE_COUNT, '附录 B 口径（排除 teaching_%/%_legacy）应仍为 27 表');
    assert.ok(
      !tables.includes('teaching_practices_legacy'),
      'teaching_practices_legacy 为旧表归档（已迁移库产物），测试库不应存在',
    );
  });

  test('P4-DDL-02 教学表与生产表零跨表 FK（双向 0 行）；教学内部 FK 22 个 / 13 张表带 FK', async () => {
    const all = await fkRows(pool, info.database);
    const cross = all.filter((row) => {
      const childTeaching = String(row.tbl).startsWith('teaching_');
      const parentTeaching = String(row.refTbl).startsWith('teaching_');
      return childTeaching !== parentTeaching;
    });
    assert.deepEqual(
      cross.map((row) => `${row.tbl}.${row.col}→${row.refTbl}(${row.name})`),
      [],
      '教学表与生产表之间存在跨表 FK（应零 FK 交叉，引用生产对象只落逻辑引用列）',
    );

    const internal = all.filter(
      (row) => String(row.tbl).startsWith('teaching_') && String(row.refTbl).startsWith('teaching_'),
    );
    const fkNames = new Set(internal.map((row) => row.name));
    assert.equal(
      fkNames.size,
      T.INTERNAL_FK_COUNT,
      `教学内部 FK 应为 ${T.INTERNAL_FK_COUNT} 个，实际 ${fkNames.size}：${Array.from(fkNames).sort().join(', ')}`,
    );
    const tablesWithFk = new Set(internal.map((row) => row.tbl));
    assert.equal(
      tablesWithFk.size,
      T.TABLES_WITH_FK_COUNT,
      `带 FK 的教学表应为 ${T.TABLES_WITH_FK_COUNT} 张，实际 ${tablesWithFk.size}：${Array.from(tablesWithFk).sort().join(', ')}`,
    );
    // 被引用父表：teaching_classes / teaching_knowledge_points 等；断言父表均属教学表
    for (const row of internal) {
      assert.ok(String(row.refTbl).startsWith('teaching_'), `FK ${row.name} 的父表 ${row.refTbl} 非教学表`);
    }
    // 关键复合 FK（端点域/结果集/比对）存在
    for (const name of [
      'fk_tre_relation',
      'fk_tre_prop',
      'fk_tre_child',
      'fk_tcmp_student',
      'fk_tcmp_standard',
      'fk_tpub_exercise',
      'fk_trs_exercise',
      'fk_trs_item',
      'fk_trs_pub',
    ]) {
      assert.ok(fkNames.has(name), `缺少教学内部外键 ${name}`);
    }
  });

  test('P4-DDL-03 15 张教学表 InnoDB + utf8mb4_unicode_ci；无视图/触发器/存储过程', async () => {
    const rows = await dbHelper.fetchRows(
      pool,
      "SELECT TABLE_NAME AS name, ENGINE AS engine, TABLE_COLLATION AS collation FROM information_schema.TABLES " +
        "WHERE TABLE_SCHEMA = ? AND TABLE_NAME LIKE 'teaching\\_%' AND TABLE_NAME NOT LIKE '%\\_legacy' ORDER BY TABLE_NAME",
      [info.database],
    );
    assert.equal(rows.length, T.TABLE_COUNT, `教学表应为 ${T.TABLE_COUNT} 行，实际 ${rows.length}`);
    const bad = rows.filter((row) => row.engine !== 'InnoDB' || row.collation !== 'utf8mb4_unicode_ci');
    assert.deepEqual(
      bad.map((row) => `${row.name}:${row.engine}/${row.collation}`),
      [],
      '存在非 InnoDB 或非 utf8mb4_unicode_ci 的教学表',
    );

    const [counts] = await dbHelper.fetchRows(
      pool,
      'SELECT (SELECT COUNT(*) FROM information_schema.VIEWS WHERE TABLE_SCHEMA = ?) AS views_cnt, ' +
        '(SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ?) AS triggers_cnt, ' +
        '(SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ?) AS routines_cnt',
      [info.database, info.database, info.database],
    );
    assert.equal(Number(counts.views_cnt), 0, '教学 DDL 不应创建视图（库内应为 0）');
    assert.equal(Number(counts.triggers_cnt), 0, '教学 DDL 不应创建触发器（库内应为 0）');
    assert.equal(Number(counts.routines_cnt), 0, '教学 DDL 不应创建存储过程/函数（库内应为 0）');

    // 关键生成列（STORED）与 CHECK 约束在库内生效（README §12.1 表清单）
    const generated = await dbHelper.fetchRows(
      pool,
      "SELECT TABLE_NAME AS tbl, COLUMN_NAME AS name, EXTRA AS extra FROM information_schema.COLUMNS " +
        "WHERE TABLE_SCHEMA = ? AND EXTRA LIKE '%GENERATED%' AND TABLE_NAME IN ('teaching_result_sets','teaching_relations')",
      [info.database],
    );
    const gmap = new Map(generated.map((row) => [row.name, String(row.extra).toUpperCase()]));
    for (const name of ['effective_flag', 'active_dedup_key']) {
      assert.ok(gmap.has(name), `缺少教学 STORED 生成列 ${name}`);
      assert.match(gmap.get(name), /STORED/, `${name} 应为 STORED 生成列`);
    }
    const checks = await dbHelper.fetchRows(
      pool,
      "SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS " +
        "WHERE TABLE_SCHEMA = ? AND CONSTRAINT_TYPE = 'CHECK' AND CONSTRAINT_NAME LIKE 'chk_t%'",
      [info.database],
    );
    const checkNames = new Set(checks.map((row) => row.name));
    for (const name of [
      'chk_tex_published',
      'chk_tei_range',
      'chk_trs_kind_owner',
      'chk_trs_source',
      'chk_trs_reused',
      'chk_trs_locked',
      'chk_trs_confirmed',
      'chk_trel_type_code',
      'chk_tre_kind',
      'chk_tre_role',
      'chk_tre_noself',
      'chk_tcmp_distinct',
      'chk_tcmp_reviewed',
      'chk_tdi_objects',
      'chk_trev_actor',
    ]) {
      assert.ok(checkNames.has(name), `缺少教学 CHECK 约束 ${name}（MySQL ≥8.0.16 才强制生效）`);
    }
  });

  test('P4-DDL-04 teaching_schema.sql 幂等（重复加载 rc=0）、无破坏性语句、既有数据不变', async () => {
    const ddl = teaching.readTeachingSchema({ databaseName: info.database });
    // 文本口径（去注释后）：全部 CREATE TABLE IF NOT EXISTS；不含 DROP/TRUNCATE/SET FOREIGN_KEY_CHECKS=0/视图/触发器/存储过程
    const body = ddlSource.stripSqlComments(ddl.raw);
    const createTables = body.match(/CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?/gi) || [];
    assert.equal(createTables.length, T.TABLE_COUNT, `CREATE TABLE 语句应 ${T.TABLE_COUNT} 条`);
    assert.ok(
      createTables.every((stmt) => /IF\s+NOT\s+EXISTS/i.test(stmt)),
      'teaching_schema.sql 的建表语句应全部为 CREATE TABLE IF NOT EXISTS（幂等）',
    );
    const forbidden = body.match(
      /\b(DROP\s+TABLE|TRUNCATE|SET\s+FOREIGN_KEY_CHECKS|CREATE\s+(OR\s+REPLACE\s+)?(VIEW|TRIGGER|PROCEDURE|FUNCTION|EVENT)|DELETE\s+FROM|UPDATE\s+teaching|SET\s+GLOBAL)\b/i,
    );
    assert.equal(forbidden, null, `teaching_schema.sql 不应含破坏性/非 DDL 语句（命中 ${forbidden && forbidden[0]}）`);

    // 写入一行既有数据 → 重复加载 DDL → 表数/数据均不变
    await fixtures.applySql(
      `INSERT INTO teaching_classes (id, external_class_id, class_name, term) VALUES (900, 'EXT-KEEP-900', '幂等保留班', '2026-2027-9')`,
    );
    const conn = await dbHelper.createMultiStatementConnection(info.database);
    try {
      const again = await teaching.loadTeachingSchema({ databaseName: info.database, connection: conn });
      assert.equal(again.tables, T.TABLE_COUNT, '重复加载后教学表数应仍为 15');
    } finally {
      await conn.end().catch(() => {});
    }
    const tables = await dbHelper.listTables(pool, info.database);
    assert.equal(tables.length, T.TOTAL_TABLES_WITH_TEACHING, '重复加载后总表数应仍为 42');
    const keep = await dbHelper.fetchRows(pool, 'SELECT id, external_class_id, class_name FROM teaching_classes WHERE id = 900');
    assert.equal(keep.length, 1, '重复加载 DDL 不得删除既有数据行');
    assert.equal(keep[0].external_class_id, 'EXT-KEEP-900');
    await fixtures.applySql('DELETE FROM teaching_classes WHERE id = 900');
  });

  test('P4-DDL-05 可选缓存 schema_v2_optional_cache.sql + teaching → 28 + 15 = 43（附录 B 28 / 教学 15）；随后恢复 27', async () => {
    try {
      const cached = await bootstrap({ quiet: true, withCache: true });
      assert.equal(cached.tableCount, env.EXPECTED_TABLE_COUNT_WITH_CACHE);
      await teaching.loadTeachingSchema({ databaseName: cached.database });
      const tables = await dbHelper.listTables(pool, cached.database);
      assert.equal(tables.length, T.TOTAL_TABLES_WITH_TEACHING_AND_CACHE, `可选缓存 + 教学应 43 表，实际 ${tables.length}`);
      assert.ok(tables.includes('granularity_comparisons'), '缺少可选缓存表 granularity_comparisons');
      const appendixB = await teaching.countAppendixBTables(pool, cached.database);
      assert.equal(appendixB, env.EXPECTED_TABLE_COUNT_WITH_CACHE, '附录 B 口径（排除 teaching_%）应为 28');
      const teachingTables = await teaching.listTeachingTables(pool, cached.database);
      assert.equal(teachingTables.length, T.TABLE_COUNT, '教学表仍应为 15');
    } finally {
      // 恢复默认 27 表（schema + seed only）
      await bootstrap({ quiet: true });
      const restored = await dbHelper.listTables(pool, env.getDbName());
      assert.equal(restored.length, env.EXPECTED_TABLE_COUNT);
      assert.equal((await teaching.listTeachingTables(pool, env.getDbName())).length, 0);
    }
  });
});

describe('P4 教学演示夹具 teaching_demo.sql（纯数据 + 固定 id + 跨班布局）', () => {
  let pool;
  let ctx;

  before(async () => {
    // bootstrap（27）→ teaching_schema（+15）→ 00_seed_base.sql → teaching_demo.sql
    ctx = await teaching.setupTeaching();
    pool = dbHelper.createPool();
  });

  after(async () => {
    await dbHelper.closePool(pool);
    await teaching.cleanupTeaching();
  });

  test('P4-FIX-01 teaching_demo.sql 为纯数据、可加载；固定 id 与跨班布局符合 §13.2；下游 0 行', async () => {
    const abs = teaching.fixtureAbsPath(ids.FIXTURE_FILES.TEACHING_DEMO);
    const text = fs.readFileSync(abs, 'utf8');
    const body = ddlSource.stripSqlComments(text);
    // 纯数据：复用 loader 的禁止语句校验（拒绝 USE/CREATE/DROP/ALTER/TRUNCATE/DELETE/UPDATE 等）
    fixtures.assertPureDataFixture(ids.FIXTURE_FILES.TEACHING_DEMO, text);
    // 不得 INSERT 任何生产表（只写 teaching_*）
    const insertTargets = new Set();
    const re = /INSERT\s+(?:IGNORE\s+)?INTO\s+`?([A-Za-z0-9_]+)`?/gi;
    let m = re.exec(body);
    while (m) {
      insertTargets.add(m[1]);
      m = re.exec(body);
    }
    assert.ok(insertTargets.size > 0, 'teaching_demo.sql 应含 INSERT 语句');
    const nonTeaching = Array.from(insertTargets).filter((name) => !name.startsWith('teaching_'));
    assert.deepEqual(nonTeaching, [], `teaching_demo.sql 不应写入非教学表：${nonTeaching.join(', ')}`);
    assert.ok(
      (body.match(/INSERT\s+IGNORE\s+INTO/gi) || []).length === insertTargets.size,
      'teaching_demo.sql 应全部使用 INSERT IGNORE（可重复加载）',
    );
    assert.ok(!/\bSET\s+FOREIGN_KEY_CHECKS\b/i.test(body), 'teaching_demo.sql 不应关闭外键检查');
    assert.ok(!/\bCREATE\s+DATABASE\b/i.test(body), 'teaching_demo.sql 不应建库');

    // 计数：classes 2 / members 8 / knowledge_points 5；下游 0 行（README §13.2）
    assert.deepEqual(ctx.files.slice(-1), [ids.FIXTURE_FILES.TEACHING_DEMO], 'demo 应为最后一个加载的夹具文件');
    for (const [table, expected] of [
      ['teaching_classes', 2],
      ['teaching_class_members', 8],
      ['teaching_knowledge_points', 5],
      ['teaching_exercises', 0],
      ['teaching_exercise_items', 0],
      ['teaching_publications', 0],
      ['teaching_result_sets', 0],
      ['teaching_comparisons', 0],
    ]) {
      assert.equal(await dbHelper.countRows(pool, table), expected, `${table} 行数应为 ${expected}`);
    }

    // 班级固定 id / external_class_id / term
    const classes = await dbHelper.fetchRows(pool, 'SELECT id, external_class_id, class_name, term FROM teaching_classes ORDER BY id');
    assert.deepEqual(
      classes.map((row) => [Number(row.id), row.external_class_id, row.term]),
      [
        [T.CLASS_A_ID, T.CLASS_A_EXTERNAL_ID, T.CLASS_A_TERM],
        [T.CLASS_B_ID, T.CLASS_B_EXTERNAL_ID, T.CLASS_B_TERM],
      ],
    );
    assert.equal(classes[0].class_name, T.CLASS_A_NAME);
    assert.equal(classes[1].class_name, T.CLASS_B_NAME);

    // 成员固定 id / 跨班布局（成员行逐行比对）
    const members = await dbHelper.fetchRows(
      pool,
      'SELECT id, class_id, user_id, member_role, status FROM teaching_class_members ORDER BY id',
    );
    assert.deepEqual(
      members.map((row) => ({
        id: Number(row.id),
        classId: Number(row.class_id),
        userId: Number(row.user_id),
        memberRole: row.member_role,
        status: Number(row.status),
      })),
      T.MEMBER_ROWS.map((row) => ({ ...row, status: 1 })),
      '成员行（id/class_id/user_id/member_role）与 §13.2 跨班布局不一致',
    );
    // 名册学生数：class1=3（#8/#11/#12）、class2=2（#31/#99）——参与率分母来源 CLASS_ROSTER
    const roster = await dbHelper.fetchRows(
      pool,
      'SELECT class_id, SUM(member_role = \'teacher\') AS teachers, SUM(member_role = \'student\') AS students ' +
        'FROM teaching_class_members GROUP BY class_id ORDER BY class_id',
    );
    assert.deepEqual(
      roster.map((row) => [Number(row.class_id), Number(row.teachers), Number(row.students)]),
      [
        [T.CLASS_A_ID, 2, T.CLASS_A_STUDENT_COUNT],
        [T.CLASS_B_ID, 1, T.CLASS_B_STUDENT_COUNT],
      ],
    );
    // 成员 user_id 均存在于 users（逻辑引用、无 FK）且 users.teaching_role 与 member_role 一致（README §13 核对 SQL 3b 应 0 行）
    const mismatched = await dbHelper.fetchRows(
      pool,
      'SELECT m.id, m.user_id, m.member_role, u.id AS user_id_ref, u.teaching_role ' +
        'FROM teaching_class_members m LEFT JOIN users u ON u.id = m.user_id ' +
        'WHERE u.id IS NULL OR u.teaching_role <> m.member_role',
    );
    assert.deepEqual(
      mismatched,
      [],
      `成员 user_id 悬空或 users.teaching_role 与 member_role 不一致：${JSON.stringify(mismatched)}`,
    );

    // 知识点固定 id / kp_code / element_type_code（对应指南 v1.2 要素类型 code）
    const kps = await dbHelper.fetchRows(
      pool,
      'SELECT id, kp_code, difficulty, element_type_code FROM teaching_knowledge_points ORDER BY id',
    );
    assert.deepEqual(
      kps.map((row) => [Number(row.id), row.kp_code, row.element_type_code, row.difficulty]),
      T.KNOWLEDGE_POINTS.map((kp) => [kp.id, kp.kpCode, kp.elementTypeCode, kp.difficulty]),
    );
    const kpHit = await dbHelper.fetchRows(
      pool,
      'SELECT k.id, k.kp_code, e.code AS guideline_type_code FROM teaching_knowledge_points k ' +
        'LEFT JOIN guideline_element_types e ON e.guideline_version_id = 1 AND e.code = k.element_type_code ' +
        'WHERE e.id IS NULL',
    );
    assert.deepEqual(kpHit, [], '教学知识点 element_type_code 应全部命中指南 v1.2 要素类型 code');
  });

  test('P4-FIX-02 teaching_demo.sql 只写教学表（生产表 0 变化）；重复加载幂等且不覆盖既有行；自增计数器推进', async () => {
    const before = {};
    for (const table of [
      'users',
      'documents',
      'tasks',
      'task_documents',
      'task_document_members',
      'annotation_versions',
      'unique_relation_sets',
      'export_snapshots',
      'audit_logs',
      'idempotency_records',
    ]) {
      before[table] = await dbHelper.countRows(pool, table);
    }

    // 重复加载（双语句连接）：rc=0 且计数不变
    const conn = await dbHelper.createMultiStatementConnection(env.getDbName());
    try {
      await fixtures.applySqlFile(conn, ids.FIXTURE_FILES.TEACHING_DEMO);
    } finally {
      await conn.end().catch(() => {});
    }
    assert.equal(await dbHelper.countRows(pool, 'teaching_classes'), 2, '重复加载后 classes 应仍为 2');
    assert.equal(await dbHelper.countRows(pool, 'teaching_class_members'), 8, '重复加载后 members 应仍为 8');
    assert.equal(await dbHelper.countRows(pool, 'teaching_knowledge_points'), 5, '重复加载后 knowledge_points 应仍为 5');

    // 不覆盖既有行：改一行后重载，修改值保留（INSERT IGNORE 语义，见 teaching_demo.sql 口径 2）
    await fixtures.applySql("UPDATE teaching_classes SET class_name = '教师改名后的班级' WHERE id = 1");
    const conn2 = await dbHelper.createMultiStatementConnection(env.getDbName());
    try {
      await fixtures.applySqlFile(conn2, ids.FIXTURE_FILES.TEACHING_DEMO);
    } finally {
      await conn2.end().catch(() => {});
    }
    const kept = await dbHelper.fetchRows(pool, 'SELECT class_name FROM teaching_classes WHERE id = 1');
    assert.equal(kept[0].class_name, '教师改名后的班级', 'teaching_demo.sql 的 INSERT IGNORE 不应覆盖既有行值');

    // 生产表行数 0 变化（users 不新增；仅 00_seed_base 的 6 用户 + admin）
    for (const [table, expected] of Object.entries(before)) {
      assert.equal(await dbHelper.countRows(pool, table), expected, `teaching_demo.sql 改动了生产表 ${table}`);
    }
    assert.equal(await dbHelper.countRows(pool, 'users'), 7, 'users 应为种子 admin #1 + 夹具用户 6 个（#8/#11/#12/#21/#31/#99）');

    // 自增计数器已推进（显式固定 id 插入后 MySQL 自动推进；API 新建不撞号）
    const [status] = await dbHelper.fetchRows(
      pool,
      "SELECT AUTO_INCREMENT AS nextId FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'teaching_classes'",
    );
    assert.ok(Number(status.nextId) > T.CLASS_B_ID, `teaching_classes AUTO_INCREMENT 应 > ${T.CLASS_B_ID}`);
    const [memberStatus] = await dbHelper.fetchRows(
      pool,
      "SELECT AUTO_INCREMENT AS nextId FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'teaching_class_members'",
    );
    assert.ok(Number(memberStatus.nextId) > 8, 'teaching_class_members AUTO_INCREMENT 应 > 8');
  });
});
