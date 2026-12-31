'use strict';

/**
 * tests/e2e/uc12/TC-UC12-04b.test.js —— TC-UC12-04b 图示一致性硬校验：REJECT 组合关系导致孤立命题（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-04b）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B（DiagramCheckReport：
 *      `failedChecks:['BR-56.NO_ISOLATED']`、`isolated:['p4','p5']`）、§2.5-C（422 → FAILED）；§2.4（HTTP+DB）。
 *
 * 场景（表 7-1）：基线 B（草稿布局 p1..p5 + r1..r3）；提交条目：S|p1|p2 与 A|p3|r1 ADOPT，
 *   J|p2|p4|p5 **REJECT** → 终态仅 2 条关系（r1 S、r2 A 嵌套 r1），命题 p4/p5 成孤立节点。
 * 预期：422 `VALIDATION_DIAGRAM_INCONSISTENT`，`failedChecks:['BR-56.NO_ISOLATED']`，`isolated:['p4','p5']`；
 *   整体回滚（无唯一集/快照/幂等；doc/草稿不变；#303 仍 ACTIVE，不被 REJECT 持久化）；
 *   审计 `RELATION_ADJUDICATION/FAILED` +1。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const { relationSubmit: SUBMIT_PATH } = adj.MAIN_PATHS;

/** 三条候选：S、A ADOPT，J REJECT（REJECT 条目必须带 ≥10 字理由）。 */
const ITEMS = adj.itemsWith({
  'J|p2|p4|p5': { action: 'REJECT', reason: '三元组合不成立，予以拒绝该条候选关系' },
});

before(() => h.start());
after(() => h.stop());

test('TC-UC12-04b REJECT #303 → 422 VALIDATION_DIAGRAM_INCONSISTENT（BR-56.NO_ISOLATED，isolated=[p4,p5]，整体回滚）', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();

    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K1', items: ITEMS }),
    });
    const report = A.assertErrorEnvelope(res, { status: 422, bizCode: 'VALIDATION_DIAGRAM_INCONSISTENT' });
    A.assertDiagramCheckReport(report, {
      failedChecks: ['BR-56.NO_ISOLATED'],
      bizCode: 'VALIDATION_DIAGRAM_INCONSISTENT',
      isolated: ['p4', 'p5'],
    });
    assert.equal(report.consistent, false);
    assert.equal(Number(report.propositionNodeCount), 5, '终态命题数 5');
    assert.equal(Number(report.relationNodeCount), 2, 'REJECT 后终态关系仅 2 条（S、A）');
    assert.equal(Number(report.layoutPropNodeCount), 5, '草稿布局命题图元数 5');
    assert.equal(Number(report.layoutRelNodeCount), 2, '草稿布局关系图元数 2（r3 因不在终态被剔除）');
    assert.deepEqual(report.missingEdges, [], '边应完全匹配（无缺边）');
    assert.deepEqual(report.dangling, [], '边应完全匹配（无悬空边）');

    // ---------- 整体回滚 ----------
    assert.equal(await h.count('unique_relation_sets'), 0, '不得残留唯一关系集');
    assert.equal(await h.count('unique_relations'), 0, '不得残留唯一关系');
    assert.equal(await h.count('unique_relation_endpoints'), 0, '不得残留端点');
    assert.equal(await h.count('export_snapshots'), 0, '不得残留快照');
    assert.equal(await h.count('idempotency_records'), 0, '失败不写幂等记录');

    const rels = await h.rows('SELECT id, status, active_dedup_key FROM relations ORDER BY id');
    assert.deepEqual(
      rels.map((r) => `${r.id}:${r.status}`),
      ['301:ACTIVE', '302:ACTIVE', '303:ACTIVE'],
      'REJECT 的补救写入应随事务回滚（#303 仍 ACTIVE）',
    );
    assert.equal(rels[2].active_dedup_key, 'J|p2|p4|p5', '#303 active_dedup_key 保持基线值');

    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(td.version), 8);
    const [adjRow] = await h.rows('SELECT status, version, unique_relation_set_id, declare_no_relation FROM adjudications WHERE id = 55');
    assert.equal(adjRow.status, 'DRAFT');
    assert.equal(Number(adjRow.version), 1);
    assert.equal(adjRow.unique_relation_set_id, null);
    assert.equal(Number(adjRow.declare_no_relation), 0);

    const audits = await h.expectAuditDelta(auditBase, 1, '图示校验失败审计（422 → FAILED）');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 422,
        bizCode: 'VALIDATION_DIAGRAM_INCONSISTENT',
      }),
    );
    assert.equal(audits[0].result, 'FAILED');
    assert.equal(audits[0].trace_id, res.body.traceId);
  } finally {
    await h.cleanup();
  }
});
