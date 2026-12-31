'use strict';

/**
 * tests/db/fixtures.test.js —— 基线夹具 loader 冒烟与表 7-0 固定 ID 校验（qa-verify 所有）
 *
 * 依据：docs/specs/qa-verify.md §2.3/§2.4（基线 A/A′/B/C 与固定 ID）、表 7-0、§5。
 * 断言口径：
 *   - 每条基线从「重建测试库 → 00_seed_base.sql → 基线 SQL」独立构造，结束后 cleanup() 回到 schema+seed；
 *   - 固定 ID 与关键状态以表 7-0 为准（指南 #1、task #88、task_document #42、成员 #11/#12/#21、#31 仅 C 有成员行、
 *     A′ 草稿 #55、C task #87/#89、td #43/#44、expert_referrals #71–#74）；
 *   - users 从测试库回读（不硬编码用户名）；夹具口令为常量，不在本文件做登录；
 *   - 缺夹具 / 缺凭据 → 直接失败（GAP-005 / GAP-001），不 skip。
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const env = require('../config/env');
const dbHelper = require('../helpers/db');
const fixtures = require('./fixtures');
const ids = require('../fixtures/ids');

const BUSINESS_TABLES = [
  'documents',
  'tasks',
  'task_documents',
  'task_document_members',
  'unique_proposition_sets',
  'unique_propositions',
  'annotation_versions',
  'propositions',
  'relations',
  'relation_endpoints',
  'unique_relation_sets',
  'unique_relations',
  'unique_relation_endpoints',
  'adjudications',
  'adjudication_items',
  'expert_referrals',
  'export_snapshots',
  'idempotency_records',
  'diagram_layouts',
  'proposition_mappings',
];

async function withPool(fn) {
  const pool = dbHelper.createPool();
  try {
    return await fn(pool);
  } finally {
    await dbHelper.closePool(pool);
  }
}

async function countAll(pool) {
  const counts = {};
  for (const table of BUSINESS_TABLES) {
    counts[table] = await dbHelper.countRows(pool, table);
  }
  return counts;
}

function assertCounts(actual, expected, label) {
  const diffs = [];
  for (const [table, want] of Object.entries(expected)) {
    if (actual[table] !== want) diffs.push(`${table}: 期望 ${want} 实际 ${actual[table]}`);
  }
  assert.deepEqual(diffs, [], `${label} 行数与表 7-0/夹具不一致：${diffs.join('; ')}`);
}

const EXPECTED_COUNTS = {
  A: {
    documents: 1,
    tasks: 1,
    task_documents: 1,
    task_document_members: 3,
    unique_proposition_sets: 1,
    unique_propositions: 5,
    annotation_versions: 3, // #30 PROPOSITION + #31/#32 RELATION
    propositions: 1, // #1001
    relations: 3, // #301/#302/#303
    relation_endpoints: 7,
    unique_relation_sets: 0,
    unique_relations: 0,
    unique_relation_endpoints: 0,
    adjudications: 0,
    adjudication_items: 0,
    expert_referrals: 0,
    export_snapshots: 0,
    idempotency_records: 0,
    diagram_layouts: 0,
    proposition_mappings: 0,
  },
  Aprime: {
    documents: 2, // #1 + 代理对样例 #2
    tasks: 2, // #88 + #90
    task_documents: 2, // #42 + #45
    task_document_members: 3,
    unique_proposition_sets: 1,
    unique_propositions: 5,
    annotation_versions: 4, // #30/#31/#32 + #33
    propositions: 2, // #1001 + #1002
    relations: 3,
    relation_endpoints: 7,
    unique_relation_sets: 0,
    unique_relations: 0,
    unique_relation_endpoints: 0,
    adjudications: 1, // #55 DRAFT v1
    adjudication_items: 0,
    expert_referrals: 0,
    export_snapshots: 0,
    idempotency_records: 0,
    diagram_layouts: 0,
    proposition_mappings: 0,
  },
  B: {
    documents: 2,
    tasks: 2,
    task_documents: 2,
    task_document_members: 3,
    unique_proposition_sets: 1,
    unique_propositions: 5,
    annotation_versions: 4,
    propositions: 2,
    relations: 3,
    relation_endpoints: 7,
    unique_relation_sets: 0,
    unique_relations: 0,
    unique_relation_endpoints: 0,
    adjudications: 1, // #55 DRAFT v1
    adjudication_items: 0,
    expert_referrals: 0,
    export_snapshots: 0,
    idempotency_records: 0,
    diagram_layouts: 1, // ADJUDICATION_DRAFT #55
    proposition_mappings: 0,
  },
  C: {
    documents: 4, // #1/#3/#4/#5
    tasks: 3, // #88/#87/#89
    task_documents: 4, // #42/#41/#43/#44
    task_document_members: 11, // td#42 四人（含 #31）/ td#41 三人 / td#43+#44 四人
    unique_proposition_sets: 3, // #3/#5/#6
    unique_propositions: 15,
    annotation_versions: 8, // #30/#31/#32/#34/#35/#36/#37/#38
    propositions: 1, // #1001
    relations: 6, // #301–#304 + #311/#312
    relation_endpoints: 14,
    unique_relation_sets: 1, // #704（空关系显式声明）
    unique_relations: 0,
    unique_relation_endpoints: 0,
    adjudications: 4, // #55/#56/#57/#58
    adjudication_items: 0,
    expert_referrals: 4, // #71–#74
    export_snapshots: 1, // #902
    idempotency_records: 0,
    diagram_layouts: 0,
    proposition_mappings: 0,
  },
};

describe('基线夹具 loader：基线 A（待关系裁定）', () => {
  test('setup("A") → 表 7-0 固定 ID 与状态', async () => {
    const ctx = await fixtures.setup('A');
    try {
      assert.deepEqual(ctx.files, [ids.FIXTURE_FILES.SEED_BASE, ids.FIXTURE_FILES.A]);

      await withPool(async (pool) => {
        assertCounts(await countAll(pool), EXPECTED_COUNTS.A, '基线 A');

        const td = await dbHelper.fetchRows(
          pool,
          'SELECT id, task_id, doc_state, version, current_round, active_unique_prop_set_id, active_unique_rel_set_id FROM task_documents WHERE id = ?',
          [ids.MAIN.TASK_DOCUMENT_ID],
        );
        assert.equal(td.length, 1);
        assert.equal(td[0].task_id, ids.MAIN.TASK_ID);
        assert.equal(td[0].doc_state, 'PENDING_RELATION_ADJUDICATION');
        assert.equal(Number(td[0].version), 7);
        assert.equal(Number(td[0].current_round), 1);
        assert.equal(Number(td[0].active_unique_prop_set_id), ids.MAIN.PROPOSITION_SET_ID);
        assert.equal(td[0].active_unique_rel_set_id, null);

        const task = await dbHelper.fetchRows(pool, 'SELECT id, status FROM tasks WHERE id = ?', [
          ids.MAIN.TASK_ID,
        ]);
        assert.equal(task[0].status, 'PENDING_RELATION_ADJUDICATION');

        const members = await dbHelper.fetchRows(
          pool,
          'SELECT user_id, member_role FROM task_document_members WHERE task_document_id = ? ORDER BY user_id',
          [ids.MAIN.TASK_DOCUMENT_ID],
        );
        assert.deepEqual(
          members.map((row) => `${row.user_id}:${row.member_role}`),
          [
            `${ids.USERS.ANNOTATOR_A}:ANNOTATOR`,
            `${ids.USERS.ANNOTATOR_B}:ANNOTATOR`,
            `${ids.USERS.ADJUDICATOR}:ADJUDICATOR`,
          ],
          '基线 A 成员应为 #11/#12 ANNOTATOR + #21 ADJUDICATOR，且不含 #31 成员行',
        );

        const ups = await dbHelper.fetchRows(
          pool,
          'SELECT id, status, revision_no FROM unique_proposition_sets WHERE id = ?',
          [ids.MAIN.PROPOSITION_SET_ID],
        );
        assert.equal(ups[0].status, 'FORMED');
        assert.equal(Number(ups[0].revision_no), 1);

        const relVersions = await dbHelper.fetchRows(
          pool,
          "SELECT id, status FROM annotation_versions WHERE stage = 'RELATION' ORDER BY id",
        );
        assert.deepEqual(
          relVersions.map((row) => `${row.id}:${row.status}`),
          ['31:SUBMITTED', '32:SUBMITTED'],
        );

        const rels = await dbHelper.fetchRows(pool, 'SELECT id, status, dedup_key FROM relations ORDER BY id');
        assert.deepEqual(
          rels.map((row) => `${row.id}:${row.status}:${row.dedup_key}`),
          ['301:ACTIVE:S|p1|p2', '302:ACTIVE:A|p3|r1', '303:ACTIVE:J|p2|p4|p5'],
          '基线 A 无 relations 非 ACTIVE 行，dedup_key 为冻结逻辑格式',
        );

        // 夹具用户回读（不硬编码用户名）与角色/导出权限
        assert.equal(ctx.ids.userId('creator'), ids.USERS.CREATOR);
        assert.equal(ctx.ids.userId('dual31'), ids.USERS.DUAL_ROLE);
        assert.deepEqual(ctx.users.byId.get(ids.USERS.DUAL_ROLE).roles.slice().sort(), [
          'adjudicator',
          'annotator',
        ]);
        assert.equal(ctx.users.byId.get(ids.USERS.DUAL_ROLE).canExport, 0);
        assert.equal(ctx.users.byId.get(ids.USERS.CREATOR).canExport, 1);
      });
    } finally {
      await fixtures.cleanup();
    }
  });

  test('documents #1 与 propositions #1001 的 UTF-16 切片与长度（旧文书回归基线）', async () => {
    await fixtures.setup('A');
    try {
      await withPool(async (pool) => {
        const [doc] = await dbHelper.fetchRows(
          pool,
          'SELECT id, source_text, text_length_utf16 FROM documents WHERE id = ?',
          [ids.LEGACY_TEXT.DOCUMENT_ID],
        );
        assert.equal(
          Number(doc.text_length_utf16),
          ids.LEGACY_TEXT.TEXT_LENGTH_UTF16,
          'documents #1 text_length_utf16 应为 33（db 修正原 27 笔误）',
        );
        assert.equal(doc.source_text.length, ids.LEGACY_TEXT.TEXT_LENGTH_UTF16, 'JS 码元长度应与 text_length_utf16 相等');

        const [prop] = await dbHelper.fetchRows(
          pool,
          'SELECT id, start_index, end_index, text FROM propositions WHERE id = ?',
          [ids.LEGACY_TEXT.PROPOSITION_ID],
        );
        assert.equal(Number(prop.start_index), ids.LEGACY_TEXT.START_INDEX);
        assert.equal(Number(prop.end_index), ids.LEGACY_TEXT.END_INDEX);
        assert.equal(
          doc.source_text.slice(Number(prop.start_index), Number(prop.end_index)),
          ids.LEGACY_TEXT.SLICE_EXPECTED,
          'propositions #1001 slice 应等于期望串（[4,13)，R-DB-01：原 spec 写 [4,12) 不成立）',
        );
        assert.equal(prop.text, '被告应当支付欠款');
      });
    } finally {
      await fixtures.cleanup();
    }
  });
});

describe('基线夹具 loader：基线 A′（关系裁定草稿中）', () => {
  test('setup("Aprime") → #55 DRAFT v1、doc v8、#31/#32 均在（单/多版本同文件）', async () => {
    const ctx = await fixtures.setup('Aprime');
    try {
      assert.deepEqual(ctx.files, [ids.FIXTURE_FILES.SEED_BASE, ids.FIXTURE_FILES.A_PRIME]);
      await withPool(async (pool) => {
        assertCounts(await countAll(pool), EXPECTED_COUNTS.Aprime, '基线 A′');

        const [td] = await dbHelper.fetchRows(
          pool,
          'SELECT doc_state, version, active_unique_prop_set_id FROM task_documents WHERE id = ?',
          [ids.MAIN.TASK_DOCUMENT_ID],
        );
        assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
        assert.equal(Number(td.version), 8);
        assert.equal(Number(td.active_unique_prop_set_id), ids.MAIN.PROPOSITION_SET_ID);

        const [adj] = await dbHelper.fetchRows(
          pool,
          'SELECT id, stage, status, version, unique_proposition_set_id, adjudicator_id FROM adjudications WHERE id = ?',
          [ids.MAIN.DRAFT_ADJUDICATION_ID],
        );
        assert.equal(adj.stage, 'RELATION');
        assert.equal(adj.status, 'DRAFT');
        assert.equal(Number(adj.version), 1);
        assert.equal(Number(adj.unique_proposition_set_id), ids.MAIN.PROPOSITION_SET_ID);
        assert.equal(Number(adj.adjudicator_id), ids.USERS.ADJUDICATOR);

        // A′ 中 #31 无成员行（供 TC-07b 子例 1：有裁定角色但非本文书成员）
        const dualMembers = await dbHelper.countRows(
          pool,
          'task_document_members',
          'user_id = ?',
          [ids.USERS.DUAL_ROLE],
        );
        assert.equal(dualMembers, 0, 'A/A′/B 不建 #31 成员行（c_base.sql 才写）');

        // 代理对样例（a_prime.sql：documents #2 / propositions #1002）
        const [doc2] = await dbHelper.fetchRows(
          pool,
          'SELECT source_text, text_length_utf16 FROM documents WHERE id = ?',
          [ids.LEGACY_TEXT.SUPPLEMENTARY_DOCUMENT_ID],
        );
        assert.equal(Number(doc2.text_length_utf16), 16, '含 emoji 代理对的文书应按 UTF-16 码元计 16');
        assert.equal(doc2.source_text.length, 16);
        const [prop2] = await dbHelper.fetchRows(
          pool,
          'SELECT start_index, end_index FROM propositions WHERE id = ?',
          [ids.LEGACY_TEXT.SUPPLEMENTARY_PROPOSITION_ID],
        );
        assert.equal(
          doc2.source_text.slice(Number(prop2.start_index), Number(prop2.end_index)),
          '被告😀应当支付欠款',
        );
      });
    } finally {
      await fixtures.cleanup();
    }
  });
});

describe('基线夹具 loader：基线 B（草稿 + 草稿布局）', () => {
  test('setup("B") → 同 A′ + diagram_layouts(ADJUDICATION_DRAFT, #55) 1 行', async () => {
    const ctx = await fixtures.setup('B');
    try {
      assert.deepEqual(ctx.files, [ids.FIXTURE_FILES.SEED_BASE, ids.FIXTURE_FILES.B]);
      await withPool(async (pool) => {
        assertCounts(await countAll(pool), EXPECTED_COUNTS.B, '基线 B');
        const layouts = await dbHelper.fetchRows(
          pool,
          "SELECT owner_type, owner_id, layout_version FROM diagram_layouts WHERE owner_type = 'ADJUDICATION_DRAFT'",
        );
        assert.equal(layouts.length, 1);
        assert.equal(Number(layouts[0].owner_id), ids.MAIN.DRAFT_ADJUDICATION_ID);
      });
    } finally {
      await fixtures.cleanup();
    }
  });
});

describe('基线夹具 loader：基线 C（脏/边界）', () => {
  test('setup("C") → #31 兼任成员行、脏关系、专家四态、task #87/#89、td #43/#44', async () => {
    const ctx = await fixtures.setup('C');
    try {
      assert.deepEqual(ctx.files, [ids.FIXTURE_FILES.SEED_BASE, ids.FIXTURE_FILES.C_BASE]);
      await withPool(async (pool) => {
        assertCounts(await countAll(pool), EXPECTED_COUNTS.C, '基线 C');

        // ① task #88 / td #42：草稿 #55 + 脏关系
        const rels = await dbHelper.fetchRows(
          pool,
          'SELECT id, type_code, status, status_reason FROM relations WHERE annotation_version_id IN (31, 32) ORDER BY id',
        );
        assert.deepEqual(
          rels.map((row) => `${row.id}:${row.type_code}:${row.status}`),
          ['301:S:PENDING_RELABEL', '302:A:ACTIVE', '303:J:PENDING_TIE', '304:M:PENDING_TIE'],
          'C 基线应有 PENDING_RELABEL/PENDING_TIE 脏数据与 J/M 并存',
        );

        const tieRels = rels.filter((row) => row.status === 'PENDING_TIE');
        assert.ok(tieRels.some((row) => row.type_code === 'J') && tieRels.some((row) => row.type_code === 'M'));

        // ② #31 同时具备 adjudicator 账户角色与 ANNOTATOR 成员行（TC-08 独立性冲突）
        const dualMember = await dbHelper.fetchRows(
          pool,
          "SELECT member_role FROM task_document_members WHERE task_document_id = ? AND user_id = ?",
          [ids.MAIN.TASK_DOCUMENT_ID, ids.USERS.DUAL_ROLE],
        );
        assert.equal(dualMember.length, 1);
        assert.equal(dualMember[0].member_role, 'ANNOTATOR');
        assert.ok(ctx.users.byId.get(ids.USERS.DUAL_ROLE).roles.includes('adjudicator'));
        const dualAnnotation = await dbHelper.countRows(
          pool,
          'annotation_versions',
          'annotator_id = ?',
          [ids.USERS.DUAL_ROLE],
        );
        assert.ok(dualAnnotation >= 1, 'C 基线应有 annotation_versions.annotator_id=#31 的历史行（TC-08 conflictRole=ANNOTATOR）');

        // ③ 专家裁决四态 #71–#74
        const referrals = await dbHelper.fetchRows(
          pool,
          'SELECT id, status, resolved_by, resolved_at FROM expert_referrals ORDER BY id',
        );
        assert.deepEqual(
          referrals.map((row) => `${row.id}:${row.status}`),
          ['71:PENDING', '72:SUSPENDED', '73:RESOLVED', '74:WITHDRAWN'],
        );
        const resolved = referrals.find((row) => row.id === 73);
        assert.equal(Number(resolved.resolved_by), ids.USERS.ADJUDICATOR);
        assert.ok(resolved.resolved_at, 'RESOLVED 行 resolved_at 非空（chk_er_resolved）');

        // ④ task #87（专家开关=0）/ td #41
        const [task87] = await dbHelper.fetchRows(
          pool,
          'SELECT id, expert_referral_enabled FROM tasks WHERE id = ?',
          [ids.C.TASK_EXPERT_DISABLED_ID],
        );
        assert.equal(Number(task87.expert_referral_enabled), 0);
        const [td41] = await dbHelper.fetchRows(
          pool,
          'SELECT task_id, doc_state FROM task_documents WHERE task_id = ?',
          [ids.C.TASK_EXPERT_DISABLED_ID],
        );
        assert.equal(Number(td41.task_id), ids.C.TASK_EXPERT_DISABLED_ID);

        // ⑤ task #89 双文书：td #43 ADJUDICATED（urs #704 + 快照 #902）/ td #44 RELATION_ADJUDICATING 无 FORM 集
        const [td43] = await dbHelper.fetchRows(
          pool,
          'SELECT doc_state, active_unique_prop_set_id, active_unique_rel_set_id FROM task_documents WHERE id = ?',
          [ids.C.TASK_DOCUMENT_IDS[0]],
        );
        assert.equal(td43.doc_state, 'ADJUDICATED');
        assert.equal(Number(td43.active_unique_rel_set_id), 704);
        const [urs704] = await dbHelper.fetchRows(
          pool,
          'SELECT declare_no_relation, no_relation_reason FROM unique_relation_sets WHERE id = 704',
        );
        assert.equal(Number(urs704.declare_no_relation), 1);
        assert.ok(String(urs704.no_relation_reason).trim().length >= 10);
        assert.equal(
          await dbHelper.countRows(pool, 'export_snapshots', 'id = 902'),
          1,
          '快照 #902 应存在',
        );

        const [td44] = await dbHelper.fetchRows(
          pool,
          'SELECT doc_state, active_unique_prop_set_id FROM task_documents WHERE id = ?',
          [ids.C.TASK_DOCUMENT_IDS[1]],
        );
        assert.equal(td44.doc_state, 'RELATION_ADJUDICATING');
        assert.equal(td44.active_unique_prop_set_id, null, 'td #44 为「无 FORM 集」脏数据（TC-UC12-01/UC14-13）');
        assert.equal(
          await dbHelper.countRows(pool, 'unique_proposition_sets', 'task_document_id = ?', [
            ids.C.TASK_DOCUMENT_IDS[1],
          ]),
          0,
        );
      });
    } finally {
      await fixtures.cleanup();
    }
  });
});

/** P3 自包含变体（database/fixtures/c_tc_uc12_*.sql；**不叠加基线**，见 database/README.md §11.2）。 */
const P3_VARIANT_COUNTS = {
  final: {
    documents: 1,
    tasks: 1,
    task_documents: 1,
    task_document_members: 3,
    unique_proposition_sets: 1,
    unique_propositions: 5,
    annotation_versions: 3,
    propositions: 1,
    relations: 3,
    relation_endpoints: 7,
    unique_relation_sets: 1, // #701 FORMED
    unique_relations: 3, // #711/#712/#713
    unique_relation_endpoints: 7,
    adjudications: 1, // #55 SUBMITTED v2
    adjudication_items: 3, // 3 × AUTO_PASS
    expert_referrals: 0,
    export_snapshots: 1, // #901
    idempotency_records: 1, // K1
    diagram_layouts: 1, // UNIQUE_RELATION_SET #701
    proposition_mappings: 0,
  },
  revision: {
    documents: 1,
    tasks: 1,
    task_documents: 1,
    task_document_members: 3,
    unique_proposition_sets: 2, // #3 SUPERSEDED + #4 FORMED
    unique_propositions: 10, // #101–#105 + #201–#205
    annotation_versions: 3,
    propositions: 1,
    relations: 5, // #301–#303 + #311 REJECTED / #312（键不变）
    relation_endpoints: 11,
    unique_relation_sets: 1, // #702
    unique_relations: 3,
    unique_relation_endpoints: 7,
    adjudications: 1, // #55 SUBMITTED v3
    adjudication_items: 4, // 2×RESOLVE_RELABEL + ADOPT + REJECT
    expert_referrals: 0,
    export_snapshots: 1, // #901
    idempotency_records: 1, // K7
    diagram_layouts: 1,
    proposition_mappings: 0,
  },
  role_cycle: {
    documents: 1,
    tasks: 1,
    task_documents: 1,
    task_document_members: 3,
    unique_proposition_sets: 1,
    unique_propositions: 3, // #101–#103（3 命题闭环）
    annotation_versions: 3,
    propositions: 1,
    relations: 6, // 两版本各有 A(p1,p2)/S(p2,p3)/S(p3,p1)
    relation_endpoints: 12,
    unique_relation_sets: 0,
    unique_relations: 0,
    unique_relation_endpoints: 0,
    adjudications: 1, // #55 DRAFT v1
    adjudication_items: 0,
    expert_referrals: 0,
    export_snapshots: 0,
    idempotency_records: 0,
    diagram_layouts: 1, // 草稿布局 3 命题 + 3 关系图元
    proposition_mappings: 0,
  },
  empty_relations: {
    documents: 1,
    tasks: 1,
    task_documents: 1,
    task_document_members: 3,
    unique_proposition_sets: 1,
    unique_propositions: 5,
    annotation_versions: 3,
    propositions: 1,
    relations: 0, // 关系候选集为空
    relation_endpoints: 0,
    unique_relation_sets: 0,
    unique_relations: 0,
    unique_relation_endpoints: 0,
    adjudications: 1, // #55 DRAFT v1
    adjudication_items: 0,
    expert_referrals: 0,
    export_snapshots: 0,
    idempotency_records: 0,
    diagram_layouts: 1, // 5 命题图元 + 0 关系统图元
    proposition_mappings: 0,
  },
};

describe('P3 自包含变体夹具（c_tc_uc12_*，不叠加基线）', () => {
  test('c_tc_uc12_final：终态 #701/#711–#713/#901、#55 SUBMITTED v2、幂等 K1、审计 1 行', async () => {
    const ctx = await fixtures.setupVariant(ids.P3_VARIANTS.FINAL);
    try {
      assert.deepEqual(
        ctx.files,
        [ids.FIXTURE_FILES.SEED_BASE, ids.FIXTURE_FILES.P3_FINAL],
        'P3 变体只加载 00_seed_base.sql + 单个变体文件（不叠加基线）',
      );
      assert.equal(ctx.selfContained, true);
      assert.equal(ctx.variant, ids.P3_VARIANTS.FINAL);

      await withPool(async (pool) => {
        assertCounts(await countAll(pool), P3_VARIANT_COUNTS.final, 'c_tc_uc12_final');
        assert.equal(await dbHelper.countRows(pool, 'audit_logs'), ids.P3.FINAL_AUDIT_ROWS);
        assert.equal(
          await dbHelper.countRows(pool, 'unique_proposition_revisions'),
          0,
          'final 变体无修订映射行',
        );

        const [td] = await dbHelper.fetchRows(
          pool,
          'SELECT doc_state, version, active_unique_prop_set_id, active_unique_rel_set_id FROM task_documents WHERE id = ?',
          [ids.MAIN.TASK_DOCUMENT_ID],
        );
        assert.equal(td.doc_state, 'ADJUDICATED');
        assert.equal(Number(td.version), 9);
        assert.equal(Number(td.active_unique_rel_set_id), ids.P3.UNIQUE_RELATION_SET_ID);
        const [task] = await dbHelper.fetchRows(pool, 'SELECT status FROM tasks WHERE id = ?', [ids.MAIN.TASK_ID]);
        assert.equal(task.status, 'ADJUDICATED');

        const [adj] = await dbHelper.fetchRows(
          pool,
          'SELECT status, version, unique_relation_set_id, unique_proposition_set_id FROM adjudications WHERE id = ?',
          [ids.MAIN.DRAFT_ADJUDICATION_ID],
        );
        assert.equal(adj.status, 'SUBMITTED');
        assert.equal(Number(adj.version), 2);
        assert.equal(Number(adj.unique_relation_set_id), ids.P3.UNIQUE_RELATION_SET_ID);

        const [urs] = await dbHelper.fetchRows(
          pool,
          'SELECT status, unique_proposition_set_id, declare_no_relation, revision_no FROM unique_relation_sets WHERE id = ?',
          [ids.P3.UNIQUE_RELATION_SET_ID],
        );
        assert.equal(urs.status, 'FORMED');
        assert.equal(Number(urs.unique_proposition_set_id), ids.MAIN.PROPOSITION_SET_ID);
        assert.equal(Number(urs.declare_no_relation), 0);

        const rels = await dbHelper.fetchRows(
          pool,
          'SELECT id, rel_code, type_code, dedup_key FROM unique_relations WHERE unique_relation_set_id = ? ORDER BY id',
          [ids.P3.UNIQUE_RELATION_SET_ID],
        );
        assert.deepEqual(
          rels.map((r) => Number(r.id)),
          [...ids.P3.UNIQUE_RELATION_IDS],
          'unique_relations 固定 #711/#712/#713',
        );
        assert.deepEqual(
          rels.map((r) => r.dedup_key),
          ['S|p1|p2', 'A|p3|r1', 'J|p2|p4|p5'],
        );

        const eps = await dbHelper.fetchRows(
          pool,
          'SELECT unique_relation_id, ordinal, endpoint_type, baseline_prop_set_id, unique_proposition_id, child_unique_relation_id FROM unique_relation_endpoints ORDER BY unique_relation_id, ordinal',
        );
        assert.equal(eps.length, 7, '端点 7 行（S 2 + A 2 + J 3）');
        for (const ep of eps) {
          assert.equal(Number(ep.baseline_prop_set_id), ids.MAIN.PROPOSITION_SET_ID, '端点 baseline_prop_set_id=#3');
          if (ep.unique_proposition_id !== null) {
            assert.equal(ep.endpoint_type, 'UNIQUE_PROPOSITION');
            assert.ok(
              ids.MAIN.PROPOSITION_IDS.includes(Number(ep.unique_proposition_id)),
              `端点 unique_proposition_id 应属 #101..#105，实际 ${ep.unique_proposition_id}`,
            );
          } else {
            assert.equal(ep.endpoint_type, 'UNIQUE_RELATION');
            assert.equal(Number(ep.child_unique_relation_id), ids.P3.NESTED_RELATION_ID);
          }
        }
        const nested = eps.filter((ep) => ep.child_unique_relation_id !== null);
        assert.equal(nested.length, 1, '嵌套端点恰 1 行');
        assert.equal(Number(nested[0].unique_relation_id), 712, '嵌套端点在 A(p3,r1)=#712 上');
        assert.equal(Number(nested[0].child_unique_relation_id), ids.P3.NESTED_RELATION_ID);

        const [snap] = await dbHelper.fetchRows(
          pool,
          'SELECT id, task_document_id, unique_proposition_set_id, unique_relation_set_id FROM export_snapshots WHERE id = ?',
          [ids.P3.SNAPSHOT_ID],
        );
        assert.equal(Number(snap.unique_relation_set_id), ids.P3.UNIQUE_RELATION_SET_ID);

        const idem = await dbHelper.fetchRows(
          pool,
          'SELECT scope, scope_key, idem_key FROM idempotency_records',
        );
        assert.deepEqual(
          idem.map((r) => `${r.scope}/${r.scope_key}/${r.idem_key}`),
          [`RELATION_ADJUDICATION/${ids.MAIN.TASK_DOCUMENT_ID}/${ids.P3.FINAL_IDEM_KEY}`],
        );

        const items = await dbHelper.fetchRows(
          pool,
          'SELECT action, reason FROM adjudication_items WHERE adjudication_id = ? ORDER BY id',
          [ids.MAIN.DRAFT_ADJUDICATION_ID],
        );
        assert.deepEqual(items.map((i) => i.action), [...ids.P3.FINAL_ITEM_ACTIONS]);
        assert.deepEqual(
          items.filter((i) => i.reason !== null),
          [],
          'AUTO_PASS 条目不得携带 reason（chk_item_autopass）',
        );

        const audits = await dbHelper.fetchRows(pool, 'SELECT event_type, action, result FROM audit_logs');
        assert.deepEqual(
          audits.map((a) => `${a.event_type}/${a.action}/${a.result}`),
          ['RELATION_ADJUDICATION/relation.adjudication.submit/SUCCESS'],
        );

        const layouts = await dbHelper.fetchRows(
          pool,
          "SELECT owner_type, owner_id FROM diagram_layouts ORDER BY owner_type",
        );
        assert.deepEqual(
          layouts.map((l) => `${l.owner_type}#${l.owner_id}`),
          [`UNIQUE_RELATION_SET#${ids.P3.UNIQUE_RELATION_SET_ID}`],
        );
      });
    } finally {
      await fixtures.cleanup();
    }
  });

  test('c_tc_uc12_revision：BR-82 修订终态 #3 SUPERSEDED/#4 FORMED、#201–#205、修订映射 5 行、#702/#901、K7、审计 4 行', async () => {
    await fixtures.setupVariant(ids.P3_VARIANTS.REVISION);
    try {
      await withPool(async (pool) => {
        assertCounts(await countAll(pool), P3_VARIANT_COUNTS.revision, 'c_tc_uc12_revision');
        assert.equal(await dbHelper.countRows(pool, 'audit_logs'), ids.P3.REVISION_AUDIT_ROWS);
        assert.equal(
          await dbHelper.countRows(pool, 'unique_proposition_revisions'),
          ids.P3.REVISION_MAPPING_ROWS,
        );

        const sets = await dbHelper.fetchRows(
          pool,
          'SELECT id, status, revision_no, supersedes_set_id FROM unique_proposition_sets ORDER BY id',
        );
        assert.deepEqual(
          sets.map((s) => `${s.id}:${s.status}:${s.revision_no}:${s.supersedes_set_id}`),
          [
            `${ids.P3.REVISION_BASE_SET_ID}:SUPERSEDED:1:null`,
            `${ids.P3.REVISION_SET_ID}:FORMED:2:${ids.P3.REVISION_BASE_SET_ID}`,
          ],
          '修订后 #3 保留为 SUPERSEDED，#4 为 FORM（revision_no=2）',
        );

        const up4 = await dbHelper.fetchRows(
          pool,
          'SELECT id, prop_code FROM unique_propositions WHERE unique_proposition_set_id = ? ORDER BY id',
          [ids.P3.REVISION_SET_ID],
        );
        assert.deepEqual(up4.map((p) => Number(p.id)), [...ids.P3.REVISION_UNIQUE_PROPOSITION_IDS]);
        const [relabeled] = await dbHelper.fetchRows(
          pool,
          'SELECT provenance FROM unique_propositions WHERE id = ?',
          [ids.P3.REVISION_RELABELED_PROPOSITION_ID],
        );
        assert.equal(relabeled.provenance, 'RELABELED');

        const revs = await dbHelper.fetchRows(
          pool,
          'SELECT from_proposition_id, to_proposition_id, action FROM unique_proposition_revisions ORDER BY from_proposition_id',
        );
        assert.deepEqual(
          revs.map((r) => `${r.from_proposition_id}->${r.to_proposition_id}:${r.action}`),
          [
            '101->201:KEPT',
            '102->202:RELABELED',
            '103->203:KEPT',
            '104->204:KEPT',
            '105->205:KEPT',
          ],
        );

        const rels = await dbHelper.fetchRows(
          pool,
          'SELECT id, status, dedup_key, active_dedup_key FROM relations ORDER BY id',
        );
        const byId = new Map(rels.map((r) => [Number(r.id), r]));
        assert.equal(byId.get(301).status, 'ACTIVE', '#301 修订后已清零待重标（ACTIVE）');
        assert.equal(byId.get(303).status, 'ACTIVE', '#303 修订后已清零待重标（ACTIVE）');
        assert.equal(byId.get(311).status, 'REJECTED', '#311（版本 #32 的 S|p1|p2）已 REJECTED');
        assert.equal(byId.get(311).active_dedup_key, null, '#311 active_dedup_key 应为 NULL（生成列）');
        assert.equal(byId.get(302).status, 'ACTIVE');
        assert.equal(byId.get(302).dedup_key, 'A|p3|r1', '#302 键在修订中不变');
        assert.equal(byId.get(312).status, 'ACTIVE');
        assert.equal(byId.get(312).dedup_key, 'A|p3|p4', '#312 的键在修订中不变');

        const [urs] = await dbHelper.fetchRows(
          pool,
          'SELECT status, unique_proposition_set_id FROM unique_relation_sets WHERE id = ?',
          [ids.P3.REVISION_UNIQUE_RELATION_SET_ID],
        );
        assert.equal(urs.status, 'FORMED');
        assert.equal(Number(urs.unique_proposition_set_id), ids.P3.REVISION_SET_ID, '修订终态关系集基线为 #4');

        const eps = await dbHelper.fetchRows(
          pool,
          'SELECT baseline_prop_set_id, unique_proposition_id, child_unique_relation_id FROM unique_relation_endpoints',
        );
        assert.equal(eps.length, 7);
        for (const ep of eps) {
          assert.equal(Number(ep.baseline_prop_set_id), ids.P3.REVISION_SET_ID, '端点 baseline_prop_set_id 应为 #4');
        }
        const epPropIds = eps.filter((ep) => ep.unique_proposition_id !== null).map((ep) => Number(ep.unique_proposition_id));
        assert.equal(epPropIds.length, 6);
        for (const id of epPropIds) {
          assert.ok(ids.P3.REVISION_UNIQUE_PROPOSITION_IDS.includes(id), `端点命题应属 #201–#205，实际 ${id}`);
        }

        const [td] = await dbHelper.fetchRows(
          pool,
          'SELECT doc_state, version, active_unique_prop_set_id, active_unique_rel_set_id FROM task_documents WHERE id = ?',
          [ids.MAIN.TASK_DOCUMENT_ID],
        );
        assert.equal(td.doc_state, 'ADJUDICATED');
        assert.equal(Number(td.version), 10);
        assert.equal(Number(td.active_unique_prop_set_id), ids.P3.REVISION_SET_ID);
        assert.equal(Number(td.active_unique_rel_set_id), ids.P3.REVISION_UNIQUE_RELATION_SET_ID);

        const [adj] = await dbHelper.fetchRows(
          pool,
          'SELECT status, version, unique_proposition_set_id, unique_relation_set_id FROM adjudications WHERE id = ?',
          [ids.MAIN.DRAFT_ADJUDICATION_ID],
        );
        assert.equal(adj.status, 'SUBMITTED');
        assert.equal(Number(adj.version), 3);
        assert.equal(Number(adj.unique_proposition_set_id), ids.P3.REVISION_SET_ID);
        assert.equal(Number(adj.unique_relation_set_id), ids.P3.REVISION_UNIQUE_RELATION_SET_ID);

        const items = await dbHelper.fetchRows(
          pool,
          'SELECT action, reason FROM adjudication_items WHERE adjudication_id = ? ORDER BY id',
          [ids.MAIN.DRAFT_ADJUDICATION_ID],
        );
        assert.deepEqual(items.map((i) => i.action), [...ids.P3.REVISION_ITEM_ACTIONS]);
        for (const item of items) {
          assert.ok(
            String(item.reason || '').trim().length >= 10,
            `非 AUTO_PASS 条目理由须 ≥10 字（实际 "${item.reason}"）`,
          );
        }

        const audits = await dbHelper.fetchRows(pool, 'SELECT event_type, action, result FROM audit_logs ORDER BY id');
        assert.deepEqual(
          audits.map((a) => `${a.event_type}/${a.action}/${a.result}`),
          [
            'RELATION_ADJUDICATION/relation.adjudication.revise-propositions/SUCCESS',
            'RELATION_ADJUDICATION/relation.adjudication.rejected/REJECTED',
            'RELATION_ADJUDICATION/relation.adjudication.draft/SUCCESS',
            'RELATION_ADJUDICATION/relation.adjudication.submit/SUCCESS',
          ],
        );

        const idem = await dbHelper.fetchRows(pool, 'SELECT scope, scope_key, idem_key FROM idempotency_records');
        assert.deepEqual(
          idem.map((r) => `${r.scope}/${r.scope_key}/${r.idem_key}`),
          [`RELATION_ADJUDICATION/${ids.MAIN.TASK_DOCUMENT_ID}/${ids.P3.REVISION_IDEM_KEY}`],
        );

        const [snap] = await dbHelper.fetchRows(
          pool,
          'SELECT unique_proposition_set_id, unique_relation_set_id FROM export_snapshots WHERE id = ?',
          [ids.P3.SNAPSHOT_ID],
        );
        assert.equal(Number(snap.unique_proposition_set_id), ids.P3.REVISION_SET_ID);
        assert.equal(Number(snap.unique_relation_set_id), ids.P3.REVISION_UNIQUE_RELATION_SET_ID);
      });
    } finally {
      await fixtures.cleanup();
    }
  });

  test('c_tc_uc12_role_cycle：仅 BR-87 相关的 3 命题闭环（无孤立节点、无结果集/快照/幂等行）', async () => {
    await fixtures.setupVariant(ids.P3_VARIANTS.ROLE_CYCLE);
    try {
      await withPool(async (pool) => {
        assertCounts(await countAll(pool), P3_VARIANT_COUNTS.role_cycle, 'c_tc_uc12_role_cycle');
        assert.equal(await dbHelper.countRows(pool, 'audit_logs'), 0);
        assert.equal(await dbHelper.countRows(pool, 'unique_proposition_revisions'), 0);

        const ups = await dbHelper.fetchRows(
          pool,
          'SELECT id FROM unique_propositions WHERE unique_proposition_set_id = ? ORDER BY id',
          [ids.MAIN.PROPOSITION_SET_ID],
        );
        assert.deepEqual(ups.map((p) => Number(p.id)), [...ids.P3.ROLE_CYCLE_PROPOSITION_IDS]);

        const rels = await dbHelper.fetchRows(
          pool,
          'SELECT annotation_version_id, rel_code, type_code, dedup_key FROM relations WHERE annotation_version_id = 31 ORDER BY id',
        );
        assert.deepEqual(
          rels.map((r) => `${r.rel_code}:${r.dedup_key}`),
          ['r1:A|p1|p2', 'r2:S|p2|p3', 'r3:S|p3|p1'],
          'p1→p2→p3→p1 角色图闭环（两版本各自成环）',
        );
        assert.deepEqual(
          rels.map((r) => r.dedup_key),
          [...ids.P3.ROLE_CYCLE_RELATION_KEYS],
        );

        const [td] = await dbHelper.fetchRows(
          pool,
          'SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = ?',
          [ids.MAIN.TASK_DOCUMENT_ID],
        );
        assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
        assert.equal(Number(td.version), 8);
        assert.equal(td.active_unique_rel_set_id, null);
        const [task] = await dbHelper.fetchRows(pool, 'SELECT status FROM tasks WHERE id = ?', [ids.MAIN.TASK_ID]);
        assert.equal(task.status, 'PENDING_RELATION_ADJUDICATION');

        const [adj] = await dbHelper.fetchRows(
          pool,
          'SELECT stage, status, version FROM adjudications WHERE id = ?',
          [ids.MAIN.DRAFT_ADJUDICATION_ID],
        );
        assert.equal(adj.stage, 'RELATION');
        assert.equal(adj.status, 'DRAFT');
        assert.equal(Number(adj.version), 1);

        const [layout] = await dbHelper.fetchRows(
          pool,
          "SELECT layout_json FROM diagram_layouts WHERE owner_type = 'ADJUDICATION_DRAFT' AND owner_id = ?",
          [ids.MAIN.DRAFT_ADJUDICATION_ID],
        );
        const layoutJson = typeof layout.layout_json === 'string' ? JSON.parse(layout.layout_json) : layout.layout_json;
        assert.equal(layoutJson.nodes.length, 6, '草稿布局 3 命题图元 + 3 关系图元（无孤立节点）');
        assert.equal(layoutJson.edges.length, 6);
      });
    } finally {
      await fixtures.cleanup();
    }
  });

  test('c_tc_uc12_empty_relations：关系候选集为空（relations 0 行）、#55 DRAFT、布局 5 命题图元 0 关系图元', async () => {
    await fixtures.setupVariant(ids.P3_VARIANTS.EMPTY_RELATIONS);
    try {
      await withPool(async (pool) => {
        assertCounts(await countAll(pool), P3_VARIANT_COUNTS.empty_relations, 'c_tc_uc12_empty_relations');
        assert.equal(await dbHelper.countRows(pool, 'audit_logs'), 0);

        const av = await dbHelper.fetchRows(
          pool,
          "SELECT id, status, unique_proposition_set_id FROM annotation_versions WHERE stage = 'RELATION' ORDER BY id",
        );
        assert.deepEqual(
          av.map((r) => `${r.id}:${r.status}`),
          ['31:SUBMITTED', '32:SUBMITTED'],
          '关系版本均已 SUBMITTED 但无 relations 行（空关系候选）',
        );

        const [adj] = await dbHelper.fetchRows(
          pool,
          'SELECT status, version, declare_no_relation, no_relation_reason FROM adjudications WHERE id = ?',
          [ids.MAIN.DRAFT_ADJUDICATION_ID],
        );
        assert.equal(adj.status, 'DRAFT');
        assert.equal(Number(adj.version), 1);
        assert.equal(Number(adj.declare_no_relation), 0);
        assert.equal(adj.no_relation_reason, null);

        const [td] = await dbHelper.fetchRows(
          pool,
          'SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = ?',
          [ids.MAIN.TASK_DOCUMENT_ID],
        );
        assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
        assert.equal(Number(td.version), 8);
        assert.equal(td.active_unique_rel_set_id, null);

        const [layout] = await dbHelper.fetchRows(
          pool,
          "SELECT layout_json FROM diagram_layouts WHERE owner_type = 'ADJUDICATION_DRAFT' AND owner_id = ?",
          [ids.MAIN.DRAFT_ADJUDICATION_ID],
        );
        const layoutJson = typeof layout.layout_json === 'string' ? JSON.parse(layout.layout_json) : layout.layout_json;
        assert.equal(layoutJson.nodes.length, 5, '草稿布局应为 5 命题图元 + 0 关系图元');
        assert.equal(layoutJson.edges.length, 0);
      });
    } finally {
      await fixtures.cleanup();
    }
  });

  test('loader 拒绝未知变体名（不静默回落到基线）', () => {
    assert.throws(
      () => fixtures.normalizeVariant('nope'),
      /未知 P3 夹具变体/,
      '未知变体名应直接抛 ConfigError（避免误加载基线）',
    );
  });

  test('变体与基线互不叠加：setupVariant 后不含基线 A′/B 的独立链（tasks #90 / task_documents #45）', async () => {
    await fixtures.setupVariant(ids.P3_VARIANTS.FINAL);
    try {
      await withPool(async (pool) => {
        assert.equal(await dbHelper.countRows(pool, 'tasks', 'id = 90'), 0, 'P3 变体不应含基线 A′/B 的 task #90');
        assert.equal(
          await dbHelper.countRows(pool, 'task_documents', 'id = 45'),
          0,
          'P3 变体不应含基线 A′/B 的 task_document #45',
        );
        assert.equal(await dbHelper.countRows(pool, 'tasks', 'id = ?', [ids.MAIN.TASK_ID]), 1);
      });
    } finally {
      await fixtures.cleanup();
    }
  });
});

describe('基线夹具 loader：cleanup 与独立性', () => {
  test('cleanup() 后仅余 schema + seed（27 表、业务表 0 行、种子完好）', async () => {
    await fixtures.setup('C');
    const result = await fixtures.cleanup();
    assert.equal(result.tables, env.EXPECTED_TABLE_COUNT);

    await withPool(async (pool) => {
      const counts = await countAll(pool);
      const nonZero = Object.entries(counts).filter(([, value]) => value !== 0);
      assert.deepEqual(nonZero, [], `cleanup 后业务表应全部 0 行，实际非零：${JSON.stringify(nonZero)}`);

      assert.equal(await dbHelper.countRows(pool, 'users'), 1, '种子 admin #1 应保留');
      assert.equal(await dbHelper.countRows(pool, 'guideline_versions'), 1);
      assert.equal(await dbHelper.countRows(pool, 'guideline_element_types'), ids.SEED.ELEMENT_TYPE_COUNT);
      assert.equal(await dbHelper.countRows(pool, 'guideline_relation_types'), ids.SEED.RELATION_TYPE_COUNT);
    });
  });

  test('两次 setup 互不影响（每条 TC 独立重建；不依赖执行顺序）', async () => {
    await fixtures.setup('A');
    await withPool(async (pool) => {
      assert.equal(await dbHelper.countRows(pool, 'adjudications'), 0, '基线 A 无草稿行');
    });

    const ctxB = await fixtures.setup('B');
    try {
      await withPool(async (pool) => {
        assert.equal(await dbHelper.countRows(pool, 'adjudications'), EXPECTED_COUNTS.B.adjudications);
        assert.equal(ctxB.baseline, 'B');
        // 前一次 A 的夹具 ID 不残留：再用 A 重建
      });
    } finally {
      await fixtures.cleanup();
    }
    await fixtures.setup('A');
    await fixtures.cleanup();
    await withPool(async (pool) => {
      assert.equal(await dbHelper.countRows(pool, 'tasks'), 0);
    });
  });
});
