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
