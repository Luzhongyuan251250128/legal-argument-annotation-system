'use strict';

/**
 * tests/e2e/uc12/TC-UC12-04a.test.js —— TC-UC12-04a 图示一致性硬校验：ghost 命题图元（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-04a）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B（DiagramCheckReport
 *      14 字段与 bizCode 三级优先级）、§2.5-C（422 → 业务事件 FAILED）；§2.4（HTTP+DB 双断言）。
 *
 * 场景（表 7-1）：基线 B（#55 DRAFT v1、td#42 v8、草稿布局 p1..p5 + r1..r3）；
 *   裁定人先 PUT …/relation-adjudication/diagram 写入含 **ghost 命题图元 p6** 的草稿布局（→ layoutPropNodeCount=6）；
 *   再 POST …/relation-adjudication/submit（K1、baseVersion:1、expectedDocVersion:8、3 条 ADOPT）。
 * 预期：422 `VALIDATION_DIAGRAM_INCONSISTENT`；`data = DiagramCheckReport{failedChecks:['BR-56.PROP_NODE_COUNT'],
 *   layoutPropNodeCount:6, propositionNodeCount:5, bizCode:'VALIDATION_DIAGRAM_INCONSISTENT'}`；
 *   整体回滚：无唯一集/唯一关系/端点/快照/幂等行；doc 仍 RELATION_ADJUDICATING v8；草稿仍 DRAFT v1；
 *   个人关系 #301–#303 仍 ACTIVE；审计 `RELATION_ADJUDICATION/FAILED` +1。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const { relationSubmit: SUBMIT_PATH, relationDiagram: DIAGRAM_PATH } = adj.MAIN_PATHS;

/** 基线 B 的草稿布局 + ghost 命题图元 p6（图元数 6 vs 命题数 5）。 */
const GHOST_LAYOUT = {
  canvas: { width: 1000, height: 720 },
  zoom: 1,
  nodes: [
    { id: 'p1', kind: 'proposition', x: 120, y: 120 },
    { id: 'p2', kind: 'proposition', x: 360, y: 120 },
    { id: 'p3', kind: 'proposition', x: 120, y: 300 },
    { id: 'p4', kind: 'proposition', x: 360, y: 300 },
    { id: 'p5', kind: 'proposition', x: 600, y: 300 },
    { id: 'p6', kind: 'proposition', x: 840, y: 300 },
    { id: 'r1', kind: 'relation', x: 240, y: 60 },
    { id: 'r2', kind: 'relation', x: 240, y: 240 },
    { id: 'r3', kind: 'relation', x: 480, y: 360 },
  ],
  edges: [
    { from: 'p1', to: 'r1' },
    { from: 'r1', to: 'p2' },
    { from: 'p3', to: 'r2' },
    { from: 'r2', to: 'r1' },
    { from: 'p2', to: 'r3' },
    { from: 'r3', to: 'p4' },
    { from: 'r3', to: 'p5' },
  ],
};

before(() => h.start());
after(() => h.stop());

test('TC-UC12-04a ghost 命题图元 → 422 VALIDATION_DIAGRAM_INCONSISTENT（BR-56.PROP_NODE_COUNT，6 vs 5，整体回滚）', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);

    // 前置：写入含 ghost 图元的草稿布局（合法动作：PUT diagram → 200 + relation.adjudication.diagram SUCCESS）
    const auditDiagram = await h.auditMaxId();
    const diagramRes = await h.request({
      method: 'PUT',
      path: DIAGRAM_PATH,
      token,
      body: { layoutJson: GHOST_LAYOUT },
    });
    const saved = A.assertOkEnvelope(diagramRes);
    assert.ok(Number(saved.layoutVersion) >= 2, 'PUT diagram 后 layoutVersion 应递增（B 基线为 1）');
    const diagramAudits = await h.expectAuditDelta(auditDiagram, 1, 'PUT diagram 审计');
    A.assertAuditRow(
      diagramAudits[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:diagram', httpStatus: 200 }),
    );

    // 提交 → 图示硬校验失败
    const auditSubmit = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K1' }),
    });
    const report = A.assertErrorEnvelope(res, { status: 422, bizCode: 'VALIDATION_DIAGRAM_INCONSISTENT' });
    A.assertDiagramCheckReport(report, {
      failedChecks: ['BR-56.PROP_NODE_COUNT'],
      bizCode: 'VALIDATION_DIAGRAM_INCONSISTENT',
      propositionNodeCount: 5,
      layoutPropNodeCount: 6,
    });
    assert.equal(report.consistent, false);
    assert.deepEqual(report.isolated, [], '本子例不应有孤立命题（失败面只应落在图元数）');

    // ---------- 整体回滚：无唯一集/唯一关系/端点/快照/幂等 ----------
    assert.equal(await h.count('unique_relation_sets'), 0, '不得残留唯一关系集');
    assert.equal(await h.count('unique_relations'), 0, '不得残留唯一关系');
    assert.equal(await h.count('unique_relation_endpoints'), 0, '不得残留唯一关系端点');
    assert.equal(await h.count('export_snapshots'), 0, '不得残留快照');
    assert.equal(await h.count('idempotency_records'), 0, '失败整体回滚不写幂等记录');
    assert.equal(
      await h.count('diagram_layouts', "owner_type = 'UNIQUE_RELATION_SET'"),
      0,
      '失败不应写终态布局（UNIQUE_RELATION_SET）',
    );

    const [td] = await h.rows('SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'RELATION_ADJUDICATING', '文书仍 RELATION_ADJUDICATING');
    assert.equal(Number(td.version), 8, '文书版本应仍为 8');
    assert.equal(td.active_unique_rel_set_id, null);

    const [adjRow] = await h.rows('SELECT status, version, unique_relation_set_id, submitted_at FROM adjudications WHERE id = 55');
    assert.equal(adjRow.status, 'DRAFT', '草稿仍 DRAFT');
    assert.equal(Number(adjRow.version), 1, '草稿版本应仍为 1（v1）');
    assert.equal(adjRow.unique_relation_set_id, null);
    assert.equal(adjRow.submitted_at, null);

    const rels = await h.rows('SELECT id, status FROM relations ORDER BY id');
    assert.deepEqual(
      rels.map((r) => `${r.id}:${r.status}`),
      ['301:ACTIVE', '302:ACTIVE', '303:ACTIVE'],
      '个人关系状态应回滚为基线（全部 ACTIVE）',
    );
    assert.equal(await h.count('adjudication_items'), 0, '草稿项不应被写入（提交事务回滚）');

    const audits = await h.expectAuditDelta(auditSubmit, 1, '图示校验失败审计（422 → FAILED）');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 422,
        bizCode: 'VALIDATION_DIAGRAM_INCONSISTENT',
      }),
    );
    assert.equal(audits[0].event_type, 'RELATION_ADJUDICATION');
    assert.equal(audits[0].result, 'FAILED');
    assert.equal(audits[0].trace_id, res.body.traceId);
  } finally {
    await h.cleanup();
  }
});
