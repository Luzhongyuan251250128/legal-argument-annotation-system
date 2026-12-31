'use strict';

/**
 * tests/e2e/uc12/TC-UC12-05a.test.js —— TC-UC12-05a 空关系未声明（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-05a）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B（DiagramCheckReport
 *      bizCode 优先级① `VALIDATION_EMPTY_RELATION_NOT_DECLARED` > ② `VALIDATION_ROLE_GRAPH_INVALID` > ③
 *      `VALIDATION_DIAGRAM_INCONSISTENT`）、§2.5-C（422 → FAILED）；
 *      database/README.md §11.2（`c_tc_uc12_empty_relations.sql`：关系候选集为空、5 命题图元 0 关系图元）。
 *
 * 场景：自包含夹具 `c_tc_uc12_empty_relations.sql`（**不叠加基线**）：td#42 RELATION_ADJUDICATING v8、#55 DRAFT v1、
 *   关系版本 #31/#32 均 SUBMITTED 但**零 relations 行**、草稿布局 5 命题图元 + 0 边；
 *   裁定人 POST submit（K1、baseVersion:1、expectedDocVersion:8、`items:[]`、`declareNoRelation:false`）。
 * 预期：422 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`；`data = DiagramCheckReport{failedChecks:['BR-56.EMPTY_DECLARATION'],
 *   propositionNodeCount:5, relationNodeCount:0, layoutPropNodeCount:5, layoutRelNodeCount:0, bizCode:...}`；
 *   无唯一关系集/快照/幂等行；文书/草稿不变；审计 `RELATION_ADJUDICATION/FAILED` +1。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const { relationSubmit: SUBMIT_PATH } = adj.MAIN_PATHS;

before(() => h.start());
after(() => h.stop());

test('TC-UC12-05a 空关系未声明 → 422 VALIDATION_EMPTY_RELATION_NOT_DECLARED（BR-56.EMPTY_DECLARATION，无落库）', async () => {
  await h.setupVariant(ids.P3_VARIANTS.EMPTY_RELATIONS);
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();

    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1'),
      body: adj.relationSubmitBody({
        idempotencyKey: 'K1',
        expectedDocVersion: 8,
        items: [],
        declareNoRelation: false,
      }),
    });
    const report = A.assertErrorEnvelope(res, {
      status: 422,
      bizCode: 'VALIDATION_EMPTY_RELATION_NOT_DECLARED',
    });
    A.assertDiagramCheckReport(report, {
      failedChecks: ['BR-56.EMPTY_DECLARATION'],
      bizCode: 'VALIDATION_EMPTY_RELATION_NOT_DECLARED',
      propositionNodeCount: 5,
      layoutPropNodeCount: 5,
    });
    assert.equal(report.consistent, false);
    assert.equal(Number(report.relationNodeCount), 0, '终态关系数 0');
    assert.equal(Number(report.layoutRelNodeCount), 0, '草稿布局关系图元 0');
    assert.deepEqual(report.isolated, [], '空关系时 isolated 应为空数组（NO_ISOLATED 跳过）');

    // ---------- 无落库 ----------
    assert.equal(await h.count('unique_relation_sets'), 0, '不得残留唯一关系集（空关系集应回滚）');
    assert.equal(await h.count('unique_relations'), 0);
    assert.equal(await h.count('unique_relation_endpoints'), 0);
    assert.equal(await h.count('export_snapshots'), 0);
    assert.equal(await h.count('idempotency_records'), 0, '失败不写幂等记录');

    const [td] = await h.rows('SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(td.version), 8);
    assert.equal(td.active_unique_rel_set_id, null);
    const [adjRow] = await h.rows('SELECT status, version, declare_no_relation, no_relation_reason FROM adjudications WHERE id = 55');
    assert.equal(adjRow.status, 'DRAFT');
    assert.equal(Number(adjRow.version), 1);
    assert.equal(Number(adjRow.declare_no_relation), 0);
    assert.equal(adjRow.no_relation_reason, null);

    const audits = await h.expectAuditDelta(auditBase, 1, '空关系未声明审计（422 → FAILED）');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 422,
        bizCode: 'VALIDATION_EMPTY_RELATION_NOT_DECLARED',
      }),
    );
    assert.equal(audits[0].result, 'FAILED');
    assert.equal(audits[0].trace_id, res.body.traceId);
  } finally {
    await h.cleanup();
  }
});
