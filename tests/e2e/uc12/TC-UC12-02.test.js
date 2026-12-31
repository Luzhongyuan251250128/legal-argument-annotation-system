'use strict';

/**
 * tests/e2e/uc12/TC-UC12-02.test.js —— TC-UC12-02 关系裁定提交形成唯一关系集（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-02）；docs/specs/qa-verify.md §2.3 TC 表、§2.4（HTTP+DB 双断言、
 *      每条 TC 独立重建）、§2.5-A/C/D（统一信封、审计映射、RelationAdjudicationResultVO）；
 *      database/README.md §11.2（`c_tc_uc12_final.sql` 覆盖 TC-UC12-02/03 的**终态断言参照**）。
 *
 * 场景（表 7-1）：基线 A′（单版本候选：全部关系行在版本 #31；#55 DRAFT v1、td#42 v8、唯一命题集 #3）；
 *   裁定人 #21 POST …/relation-adjudication/submit（Idempotency-Key K1，baseVersion:1，basedOnVersionIds:[31,32]，
 *   三条候选 ADOPT 到 #31，不带 valueJson.relation）。
 * 预期：200 OK + `RelationAdjudicationResultVO{uniqueRelationSetId, snapshotId, relationCount:3,
 *   docStatus:'ADJUDICATED', replayed:false}`；DB：唯一关系集 FORM、unique_relations 3、端点 7（含 1 嵌套）、
 *   doc v9 ADJUDICATED、tasks.status='ADJUDICATED'、快照 1、幂等 1、审计 `RELATION_ADJUDICATION/SUCCESS`
 *   （`relation.adjudication.submit`）。
 *
 * 说明：
 *   1) HTTP 流程在**基线 A′**上执行（响应/落库 id 由本次提交实际产生，回查相等）；表 7-1 的 `#701/#901/#711–#713`
 *      是 `c_tc_uc12_final.sql` 夹具的固定终态 id，第二个用例对夹具终态逐条断言（不把夹具 id 写成 HTTP 返回值）。
 *   2) `ADOPT` 自带 `adoptedVersionId:31`（仅引用版本 #31），A′ 的单版本口径与 TC-UC12-03 的 B 多版本（#31/#32）对应。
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

test('TC-UC12-02 关系裁定提交（A′ 单版本，ADOPT-only）→ 200 RelationAdjudicationResultVO + 唯一关系集/快照/幂等/审计', async () => {
  await h.setup('Aprime');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();

    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K1' }),
    });
    const vo = A.assertOkEnvelope(res);
    A.assertRelationAdjudicationResultVO(vo, {
      relationCount: 3,
      docStatus: 'ADJUDICATED',
      replayed: false,
      docVersion: 9,
    });
    assert.equal(vo.ok, true, 'VO.ok 应为 true（ServiceResult 判别字段）');
    assert.equal(Number(vo.taskId), 88);
    assert.equal(Number(vo.taskDocumentId), ids.MAIN.TASK_DOCUMENT_ID);
    assert.equal(Number(vo.adjudicationId), ids.MAIN.DRAFT_ADJUDICATION_ID);
    assert.equal(vo.taskStatus, 'ADJUDICATED');
    assert.equal(vo.declareNoRelation, false);

    // ---------- DB：唯一关系集 / 唯一关系 / 端点 ----------
    const sets = await h.rows(
      'SELECT id, status, revision_no, unique_proposition_set_id, declare_no_relation, no_relation_reason FROM unique_relation_sets',
    );
    assert.equal(sets.length, 1, '唯一关系集 1 行');
    assert.equal(Number(sets[0].id), Number(vo.uniqueRelationSetId), '响应 uniqueRelationSetId 应与库内行回查相等');
    assert.equal(sets[0].status, 'FORMED');
    assert.equal(Number(sets[0].revision_no), 1);
    assert.equal(Number(sets[0].unique_proposition_set_id), ids.MAIN.PROPOSITION_SET_ID);
    assert.equal(Number(sets[0].declare_no_relation), 0);

    const rels = await h.rows(
      'SELECT id, rel_code, type_code, dedup_key FROM unique_relations WHERE unique_relation_set_id = ? ORDER BY rel_code',
      [Number(sets[0].id)],
    );
    assert.equal(rels.length, 3, 'unique_relations 3 行');
    assert.deepEqual(
      rels.map((r) => r.dedup_key),
      ['S|p1|p2', 'A|p3|r1', 'J|p2|p4|p5'],
      '终态关系类型/端点与候选一致',
    );

    const eps = await h.rows(
      'SELECT unique_relation_id, endpoint_type, unique_proposition_id, child_unique_relation_id, baseline_prop_set_id FROM unique_relation_endpoints ORDER BY unique_relation_id, ordinal',
    );
    assert.equal(eps.length, 7, '端点 7 行（S 2 + A 2 + J 3）');
    for (const ep of eps) {
      assert.equal(Number(ep.baseline_prop_set_id), ids.MAIN.PROPOSITION_SET_ID, 'baseline_prop_set_id 应为 #3');
      if (ep.unique_proposition_id === null) {
        assert.equal(ep.endpoint_type, 'UNIQUE_RELATION');
        assert.ok(ep.child_unique_relation_id, '嵌套端点 child_unique_relation_id 非空');
      } else {
        assert.ok(
          ids.MAIN.PROPOSITION_IDS.includes(Number(ep.unique_proposition_id)),
          `端点 unique_proposition_id 应属 #101..#105，实际 ${ep.unique_proposition_id}`,
        );
      }
    }
    assert.equal(eps.filter((ep) => ep.child_unique_relation_id !== null).length, 1, '嵌套端点恰 1 行');

    // ---------- DB：文书/任务态 ----------
    const [td] = await h.rows('SELECT doc_state, version, active_unique_rel_set_id, active_unique_prop_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'ADJUDICATED');
    assert.equal(Number(td.version), 9, '终态 task_documents.version 应为 9（v8+1）');
    assert.equal(Number(td.active_unique_rel_set_id), Number(sets[0].id), 'td.active_unique_rel_set_id 指向结果集');
    assert.equal(Number(td.active_unique_prop_set_id), ids.MAIN.PROPOSITION_SET_ID);
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'ADJUDICATED', "tasks.status 应为 'ADJUDICATED'（9 态投影）");
    const [adjRow] = await h.rows('SELECT status, version, unique_relation_set_id, submitted_at FROM adjudications WHERE id = 55');
    assert.equal(adjRow.status, 'SUBMITTED');
    assert.equal(Number(adjRow.version), 2, '#55 由 DRAFT v1 → SUBMITTED v2');
    assert.equal(Number(adjRow.unique_relation_set_id), Number(sets[0].id));
    assert.ok(adjRow.submitted_at, 'SUBMITTED 应写 submitted_at');

    // ---------- DB：快照 / 幂等 ----------
    const snaps = await h.rows('SELECT id, content_hash, snapshot_json FROM export_snapshots');
    assert.equal(snaps.length, 1, '快照 1 行');
    assert.equal(Number(snaps[0].id), Number(vo.snapshotId), '响应 snapshotId 应与库内快照回查相等');
    assert.equal(String(snaps[0].content_hash), vo.snapshotHash, '响应 snapshotHash 应等于 export_snapshots.content_hash');
    const snapJson = typeof snaps[0].snapshot_json === 'string' ? JSON.parse(snaps[0].snapshot_json) : snaps[0].snapshot_json;
    assert.equal(Number(snapJson.uniqueRelationSetId), Number(sets[0].id), '快照内唯一关系集 id 应与库一致');
    assert.equal(snapJson.propositions.length, 5, '快照应含 5 条唯一命题');
    assert.equal(snapJson.relations.length, 3, '快照应含 3 条终态关系');

    const idem = await h.rows('SELECT scope, scope_key, idem_key, request_hash FROM idempotency_records');
    assert.equal(idem.length, 1, '幂等 1 行');
    assert.equal(idem[0].scope, 'RELATION_ADJUDICATION');
    assert.equal(idem[0].scope_key, String(ids.MAIN.TASK_DOCUMENT_ID));
    assert.equal(idem[0].idem_key, 'K1');
    assert.match(String(idem[0].request_hash), /^[0-9a-f]{64}$/, 'request_hash 应为 64 位小写 hex');

    // ---------- 审计 ----------
    const audits = await h.expectAuditDelta(auditBase, 1, '关系裁定提交成功审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 200 }),
    );
    assert.equal(audits[0].event_type, 'RELATION_ADJUDICATION');
    assert.equal(audits[0].action, 'relation.adjudication.submit');
    assert.equal(audits[0].result, 'SUCCESS');
    assert.equal(Number(audits[0].operator_id), ids.USERS.ADJUDICATOR);
    assert.equal(Number(audits[0].task_document_id), ids.MAIN.TASK_DOCUMENT_ID);
    assert.equal(audits[0].trace_id, res.body.traceId, 'audit_logs.trace_id 应等于响应 traceId');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC12-02 终态参照（c_tc_uc12_final 夹具）：#701 唯一关系集 / #711–#713 / #901 快照 / #55 SUBMITTED / 幂等 K1 / 审计 1 行', async () => {
  await h.setupVariant(ids.P3_VARIANTS.FINAL);
  try {
    const [urs] = await h.rows('SELECT id, status, unique_proposition_set_id FROM unique_relation_sets WHERE id = 701');
    assert.ok(urs, '唯一关系集 #701 应存在（表 7-1 固定 id）');
    assert.equal(urs.status, 'FORMED');
    assert.equal(Number(urs.unique_proposition_set_id), ids.MAIN.PROPOSITION_SET_ID);

    const rels = await h.rows('SELECT id, dedup_key FROM unique_relations WHERE unique_relation_set_id = 701 ORDER BY id');
    assert.deepEqual(rels.map((r) => Number(r.id)), [711, 712, 713], 'unique_relations 固定 #711–#713');
    assert.deepEqual(
      rels.map((r) => r.dedup_key),
      ['S|p1|p2', 'A|p3|r1', 'J|p2|p4|p5'],
    );

    const nested = await h.rows(
      'SELECT unique_relation_id, child_unique_relation_id FROM unique_relation_endpoints WHERE child_unique_relation_id IS NOT NULL',
    );
    assert.equal(nested.length, 1);
    assert.equal(Number(nested[0].child_unique_relation_id), 711, '嵌套子关系为 #711（属 #701）');
    assert.equal(Number(nested[0].unique_relation_id), 712, '嵌套端点挂在 A(p3,r1)=#712 上');

    const [snap] = await h.rows('SELECT id, unique_relation_set_id, unique_proposition_set_id FROM export_snapshots WHERE id = 901');
    assert.ok(snap, '快照 #901 应存在（表 7-1 固定 id）');
    assert.equal(Number(snap.unique_relation_set_id), 701);
    assert.equal(Number(snap.unique_proposition_set_id), ids.MAIN.PROPOSITION_SET_ID);

    const [td] = await h.rows('SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'ADJUDICATED');
    assert.equal(Number(td.version), 9);
    assert.equal(Number(td.active_unique_rel_set_id), 701);
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'ADJUDICATED');

    const [adjRow] = await h.rows('SELECT status, version, unique_relation_set_id FROM adjudications WHERE id = 55');
    assert.equal(adjRow.status, 'SUBMITTED');
    assert.equal(Number(adjRow.version), 2);
    assert.equal(Number(adjRow.unique_relation_set_id), 701);

    const idem = await h.rows('SELECT scope, scope_key, idem_key FROM idempotency_records');
    assert.deepEqual(
      idem.map((r) => `${r.scope}/${r.scope_key}/${r.idem_key}`),
      [`RELATION_ADJUDICATION/${ids.MAIN.TASK_DOCUMENT_ID}/${ids.P3.FINAL_IDEM_KEY}`],
    );
    const audits = await h.rows('SELECT event_type, action, result FROM audit_logs');
    assert.deepEqual(
      audits.map((a) => `${a.event_type}/${a.action}/${a.result}`),
      ['RELATION_ADJUDICATION/relation.adjudication.submit/SUCCESS'],
      '终态夹具审计恰 1 行 RELATION_ADJUDICATION/SUCCESS',
    );
  } finally {
    await h.cleanup();
  }
});
