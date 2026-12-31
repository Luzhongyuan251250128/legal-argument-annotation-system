'use strict';

/**
 * tests/e2e/uc12/TC-UC12-05b.test.js —— TC-UC12-05b 全 REJECT + 显式无关系声明 → 200 形成「空关系集」（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-05b）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-A/C/D（统一信封、
 *      成功审计 `RELATION_ADJUDICATION/SUCCESS`、RelationAdjudicationResultVO 的 `declareNoRelation`/`relationCount`）；
 *      database/README.md §11.2（`c_tc_uc12_empty_relations.sql`）。
 *
 * 场景：自包含夹具 `c_tc_uc12_empty_relations.sql`（**不叠加基线**：关系候选为空、草稿布局 5 命题图元 0 边）；
 *   裁定人 POST submit（K1、baseVersion:1、expectedDocVersion:8、`items:[]`、`declareNoRelation:true`、
 *   `noRelationReason`（去空白后 ≥10 字））。
 * 预期：200 OK；VO `relationCount:0, declareNoRelation:true, docStatus:'ADJUDICATED', replayed:false`；
 *   DB：`unique_relation_sets.declare_no_relation=1` 且理由非空；`unique_relations` 0 行；快照存在；
 *   doc v9 ADJUDICATED、tasks.status='ADJUDICATED'；审计 `RELATION_ADJUDICATION/SUCCESS` +1。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const { relationSubmit: SUBMIT_PATH } = adj.MAIN_PATHS;

const NO_RELATION_REASON = '本文书经逐条核对确认不存在任何成立的关系';

before(() => h.start());
after(() => h.stop());

test('TC-UC12-05b 空关系 + 显式声明 → 200 relationCount:0/declareNoRelation:true + 空关系集落库 + 快照 + 审计 SUCCESS', async () => {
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
        declareNoRelation: true,
        noRelationReason: NO_RELATION_REASON,
      }),
    });
    const vo = A.assertOkEnvelope(res);
    A.assertRelationAdjudicationResultVO(vo, {
      relationCount: 0,
      declareNoRelation: true,
      docStatus: 'ADJUDICATED',
      taskStatus: 'ADJUDICATED',
      replayed: false,
      docVersion: 9,
    });

    // ---------- DB：空关系集（显式声明） ----------
    const sets = await h.rows(
      'SELECT id, status, revision_no, declare_no_relation, no_relation_reason, unique_proposition_set_id FROM unique_relation_sets',
    );
    assert.equal(sets.length, 1, '唯一关系集 1 行（空关系集仍形成集头）');
    assert.equal(Number(sets[0].id), Number(vo.uniqueRelationSetId), '响应 uniqueRelationSetId 应与库内回查相等');
    assert.equal(sets[0].status, 'FORMED');
    assert.equal(Number(sets[0].revision_no), 1);
    assert.equal(Number(sets[0].declare_no_relation), 1, 'unique_relation_sets.declare_no_relation 应为 1');
    assert.ok(
      String(sets[0].no_relation_reason || '').trim().length >= 10,
      `no_relation_reason 应非空且 ≥10 字，实际 "${sets[0].no_relation_reason}"`,
    );
    assert.equal(Number(sets[0].unique_proposition_set_id), ids.MAIN.PROPOSITION_SET_ID);

    assert.equal(await h.count('unique_relations'), 0, '唯一关系 0 行');
    assert.equal(await h.count('unique_relation_endpoints'), 0, '唯一关系端点 0 行');

    // ---------- DB：快照 / 幂等 / 状态 ----------
    const snaps = await h.rows('SELECT id, snapshot_json, content_hash FROM export_snapshots');
    assert.equal(snaps.length, 1, '快照 1 行（空关系也冻结快照）');
    assert.equal(Number(snaps[0].id), Number(vo.snapshotId));
    assert.equal(String(snaps[0].content_hash), vo.snapshotHash);
    const snapJson = typeof snaps[0].snapshot_json === 'string' ? JSON.parse(snaps[0].snapshot_json) : snaps[0].snapshot_json;
    assert.equal(snapJson.declareNoRelation, true, '快照应记录 declareNoRelation:true');
    assert.equal((snapJson.relations || []).length, 0, '快照 relations 应为空数组');
    assert.equal((snapJson.propositions || []).length, 5, '快照应含 5 条唯一命题');

    assert.equal(await h.count('idempotency_records'), 1, '幂等 1 行');

    const [td] = await h.rows('SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'ADJUDICATED');
    assert.equal(Number(td.version), 9);
    assert.equal(Number(td.active_unique_rel_set_id), Number(sets[0].id), 'active 指针应指向空关系集');
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'ADJUDICATED');
    const [adjRow] = await h.rows('SELECT status, version, declare_no_relation, unique_relation_set_id FROM adjudications WHERE id = 55');
    assert.equal(adjRow.status, 'SUBMITTED');
    assert.equal(Number(adjRow.version), 2);
    assert.equal(Number(adjRow.declare_no_relation), 1);
    assert.equal(Number(adjRow.unique_relation_set_id), Number(sets[0].id));

    // ---------- 审计 ----------
    const audits = await h.expectAuditDelta(auditBase, 1, '空关系声明提交成功审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 200 }),
    );
    assert.equal(audits[0].event_type, 'RELATION_ADJUDICATION');
    assert.equal(audits[0].action, 'relation.adjudication.submit');
    assert.equal(audits[0].result, 'SUCCESS');
    assert.equal(audits[0].trace_id, res.body.traceId);
  } finally {
    await h.cleanup();
  }
});
