'use strict';

/**
 * tests/e2e/uc12/TC-UC12-04c.test.js —— TC-UC12-04c 角色图硬校验：关系成环（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-04c）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B（DiagramCheckReport：
 *      `failedChecks:['BR-87.ROLE_GRAPH']`、`roleGraph.cycles` 非空、bizCode 优先级②→`VALIDATION_ROLE_GRAPH_INVALID`）；
 *      database/README.md §11.2（`c_tc_uc12_role_cycle.sql`：仅 BR-87 失败，3 命题/3 关系闭环、无孤立节点）。
 *
 * 场景：自包含夹具 `c_tc_uc12_role_cycle.sql`（`00_seed_base.sql` + 该变体，**不叠加基线**）：
 *   td#42 RELATION_ADJUDICATING v8、#55 DRAFT v1、唯一命题集 #3 仅 3 条（#101–#103）、
 *   两版本各有 A(p1,p2) / S(p2,p3) / S(p3,p1)（p1→p2→p3→p1 闭环）、草稿布局 3 命题 + 3 关系图元（无孤立）。
 * 预期：422 `VALIDATION_ROLE_GRAPH_INVALID`；`data = DiagramCheckReport{failedChecks:['BR-87.ROLE_GRAPH'],
 *   roleGraph.cycles 非空}`（图元数/边数/孤立检查均应通过）；
 *   回滚无落库（无结果集/快照/幂等）；审计 `RELATION_ADJUDICATION/FAILED` +1。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const { relationSubmit: SUBMIT_PATH } = adj.MAIN_PATHS;

/** 三条闭环关系（两版本同键；采纳版本 #31）。 */
const ITEMS = [
  { itemType: 'RELATION', targetKey: 'A|p1|p2', action: 'ADOPT', adoptedVersionId: 31, reason: '核对一致，采纳版本31' },
  { itemType: 'RELATION', targetKey: 'S|p2|p3', action: 'ADOPT', adoptedVersionId: 31, reason: '核对一致，采纳版本31' },
  { itemType: 'RELATION', targetKey: 'S|p3|p1', action: 'ADOPT', adoptedVersionId: 31, reason: '核对一致，采纳版本31' },
];

before(() => h.start());
after(() => h.stop());

test('TC-UC12-04c 角色图成环 → 422 VALIDATION_ROLE_GRAPH_INVALID（BR-87.ROLE_GRAPH，cycles 非空，无落库）', async () => {
  await h.setupVariant(ids.P3_VARIANTS.ROLE_CYCLE);
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();

    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K1', expectedDocVersion: 8, items: ITEMS }),
    });
    const report = A.assertErrorEnvelope(res, {
      status: 422,
      bizCode: 'VALIDATION_ROLE_GRAPH_INVALID',
    });
    A.assertDiagramCheckReport(report, {
      failedChecks: ['BR-87.ROLE_GRAPH'],
      bizCode: 'VALIDATION_ROLE_GRAPH_INVALID',
    });
    assert.equal(report.consistent, false);
    // 失败面必须收敛到 ROLE_GRAPH：图元数/边数/孤立节点/空关系声明均通过
    assert.equal(Number(report.propositionNodeCount), 3, '夹具 3 命题');
    assert.equal(Number(report.relationNodeCount), 3, '终态 3 关系');
    assert.equal(Number(report.layoutPropNodeCount), 3, '草稿布局 3 命题图元');
    assert.equal(Number(report.layoutRelNodeCount), 3, '草稿布局 3 关系图元');
    assert.deepEqual(report.isolated, [], '无孤立命题（p1/p2/p3 均被引用）');
    assert.deepEqual(report.missingEdges, [], '边与终态关系一致（无缺边）');
    assert.deepEqual(report.dangling, [], '边与终态关系一致（无悬空边）');
    assert.ok(
      report.roleGraph && Array.isArray(report.roleGraph.cycles) && report.roleGraph.cycles.length > 0,
      `roleGraph.cycles 应非空，实际 ${JSON.stringify(report.roleGraph)}`,
    );

    // ---------- 回滚：无落库 ----------
    assert.equal(await h.count('unique_relation_sets'), 0, '不得残留唯一关系集');
    assert.equal(await h.count('unique_relations'), 0, '不得残留唯一关系');
    assert.equal(await h.count('unique_relation_endpoints'), 0, '不得残留端点');
    assert.equal(await h.count('export_snapshots'), 0, '不得残留快照');
    assert.equal(await h.count('idempotency_records'), 0, '失败不写幂等记录');
    assert.equal(
      await h.count('diagram_layouts', "owner_type = 'UNIQUE_RELATION_SET'"),
      0,
      '失败不写终态布局',
    );

    const [td] = await h.rows('SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(td.version), 8);
    assert.equal(td.active_unique_rel_set_id, null);
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'PENDING_RELATION_ADJUDICATION');
    const [adjRow] = await h.rows('SELECT status, version, unique_relation_set_id FROM adjudications WHERE id = 55');
    assert.equal(adjRow.status, 'DRAFT');
    assert.equal(Number(adjRow.version), 1);
    assert.equal(adjRow.unique_relation_set_id, null);

    const rels = await h.rows('SELECT id, status FROM relations ORDER BY id');
    assert.equal(rels.length, 6, '个人关系 6 行不变');
    for (const rel of rels) assert.equal(rel.status, 'ACTIVE', `#${rel.id} 应保持 ACTIVE`);

    const audits = await h.expectAuditDelta(auditBase, 1, '角色图校验失败审计（422 → FAILED）');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 422,
        bizCode: 'VALIDATION_ROLE_GRAPH_INVALID',
      }),
    );
    assert.equal(audits[0].result, 'FAILED');
    assert.equal(audits[0].trace_id, res.body.traceId);
  } finally {
    await h.cleanup();
  }
});
