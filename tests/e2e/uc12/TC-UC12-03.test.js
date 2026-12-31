'use strict';

/**
 * tests/e2e/uc12/TC-UC12-03.test.js —— TC-UC12-03 多版本关系候选提交形成唯一关系集（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-03）；docs/specs/qa-verify.md §2.3 TC 表、§2.4、§2.5-A/C/D；
 *      database/README.md §11.2（`c_tc_uc12_final.sql` 为 TC-02/03 终态断言参照）。
 *
 * 场景（表 7-1）：基线 B（多版本 #31/#32 均已 SUBMITTED、#55 DRAFT v1、td#42 v8、草稿布局 1 行）；
 *   裁定人 #21 POST …/relation-adjudication/submit（K1，baseVersion:1，basedOnVersionIds:[31,32]，
 *   三条候选 ADOPT 到 #31 → 终态含嵌套 r2=A(p3,r1)）。
 * 预期：200 OK（RelationAdjudicationResultVO 同 TC-02）；
 *   DB 断言：端点 `unique_proposition_id ∈ #101..#105`、`child_unique_relation_id` 属本次结果集（夹具终态 #711 属 #701）、
 *   `adjudications #55.status='SUBMITTED'`、审计 `RELATION_ADJUDICATION/SUCCESS` 1 行。
 *
 * 说明：HTTP 流程在基线 B 上重放（结果集/快照 id 由本次提交产生，与响应回查相等）；表 7-1 的 `#701/#711/#901`
 *   是 `c_tc_uc12_final.sql` 的固定终态 id，第二用例逐条断言（夹具 id 不写成 HTTP 返回值）。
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

test('TC-UC12-03 多版本（#31/#32）提交 → 200 + 嵌套 r2=A(p3,r1) 落库 + 端点命题 ∈ #101..#105 + #55 SUBMITTED + 审计 SUCCESS', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();

    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K1', basedOnVersionIds: [31, 32] }),
    });
    const vo = A.assertOkEnvelope(res);
    A.assertRelationAdjudicationResultVO(vo, {
      relationCount: 3,
      docStatus: 'ADJUDICATED',
      replayed: false,
      docVersion: 9,
    });

    const [urs] = await h.rows(
      'SELECT id, status, revision_no, based_on_version_ids FROM unique_relation_sets WHERE id = ?',
      [Number(vo.uniqueRelationSetId)],
    );
    assert.ok(urs, '唯一关系集应按响应 id 回查存在');
    assert.equal(urs.status, 'FORMED');
    assert.equal(Number(urs.revision_no), 1);
    const basedOn = typeof urs.based_on_version_ids === 'string' ? JSON.parse(urs.based_on_version_ids) : urs.based_on_version_ids;
    assert.deepEqual((basedOn || []).map(Number).sort((a, b) => a - b), [31, 32], '结果集 based_on_version_ids 应为 [31,32]（多版本）');

    const rels = await h.rows(
      'SELECT id, rel_code, type_code, dedup_key FROM unique_relations WHERE unique_relation_set_id = ? ORDER BY rel_code',
      [Number(urs.id)],
    );
    assert.deepEqual(
      rels.map((r) => `${r.rel_code}:${r.type_code}:${r.dedup_key}`),
      ['r1:S:S|p1|p2', 'r2:A:A|p3|r1', 'r3:J:J|p2|p4|p5'],
      '终态关系应为 r1:S(p1,p2) / r2:A(p3,r1) 嵌套 / r3:J(p2,p4,p5)',
    );
    const relIdByCode = new Map(rels.map((r) => [r.rel_code, Number(r.id)]));

    const eps = await h.rows(
      'SELECT unique_relation_id, endpoint_type, unique_proposition_id, child_unique_relation_id FROM unique_relation_endpoints ORDER BY unique_relation_id, ordinal',
    );
    assert.equal(eps.length, 7, '端点 7 行');
    for (const ep of eps) {
      if (ep.endpoint_type === 'UNIQUE_PROPOSITION') {
        assert.ok(
          ids.MAIN.PROPOSITION_IDS.includes(Number(ep.unique_proposition_id)),
          `端点 unique_proposition_id 应属 #101..#105，实际 ${ep.unique_proposition_id}`,
        );
      } else {
        assert.equal(ep.endpoint_type, 'UNIQUE_RELATION');
      }
    }
    const nested = eps.filter((ep) => ep.child_unique_relation_id !== null);
    assert.equal(nested.length, 1, '嵌套端点恰 1 行');
    assert.equal(
      Number(nested[0].unique_relation_id),
      relIdByCode.get('r2'),
      '嵌套端点应挂在 r2=A(p3,r1) 上',
    );
    assert.equal(
      Number(nested[0].child_unique_relation_id),
      relIdByCode.get('r1'),
      '嵌套端点 child_unique_relation_id 应指向同结果集的 r1（属同一唯一关系集）',
    );
    const [childRow] = await h.rows('SELECT unique_relation_set_id FROM unique_relations WHERE id = ?', [
      Number(nested[0].child_unique_relation_id),
    ]);
    assert.equal(Number(childRow.unique_relation_set_id), Number(urs.id), '子关系必须属于同一唯一关系集');

    const [adjRow] = await h.rows(
      'SELECT stage, status, version, unique_relation_set_id, declare_no_relation FROM adjudications WHERE id = 55',
    );
    assert.equal(adjRow.stage, 'RELATION');
    assert.equal(adjRow.status, 'SUBMITTED', "adjudications #55.status 应为 'SUBMITTED'");
    assert.equal(Number(adjRow.version), 2, '#55 由 DRAFT v1 → SUBMITTED v2（乐观锁 version+1）');
    assert.equal(Number(adjRow.unique_relation_set_id), Number(urs.id));
    assert.equal(Number(adjRow.declare_no_relation), 0);

    const [td] = await h.rows('SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'ADJUDICATED');
    assert.equal(Number(td.version), 9);
    assert.equal(Number(td.active_unique_rel_set_id), Number(urs.id));
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'ADJUDICATED');

    assert.equal(await h.count('export_snapshots'), 1, '快照 1 行');
    assert.equal(await h.count('idempotency_records'), 1, '幂等 1 行');

    const audits = await h.expectAuditDelta(auditBase, 1, '关系裁定提交成功审计（1 行）');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 200 }),
    );
    assert.equal(audits[0].action, 'relation.adjudication.submit');
    assert.equal(audits[0].result, 'SUCCESS');
    assert.equal(audits[0].trace_id, res.body.traceId);
  } finally {
    await h.cleanup();
  }
});

test('TC-UC12-03 终态参照（c_tc_uc12_final）：端点命题 ∈ #101..#105、child_unique_relation_id=#711 属 #701、#55 SUBMITTED', async () => {
  await h.setupVariant(ids.P3_VARIANTS.FINAL);
  try {
    const eps = await h.rows(
      'SELECT unique_relation_id, endpoint_type, unique_proposition_id, child_unique_relation_id FROM unique_relation_endpoints WHERE unique_relation_set_id = 701 ORDER BY unique_relation_id, ordinal',
    );
    assert.equal(eps.length, 7, '结果集 #701 下端点 7 行');
    for (const ep of eps) {
      if (ep.endpoint_type === 'UNIQUE_PROPOSITION') {
        assert.ok(
          ids.MAIN.PROPOSITION_IDS.includes(Number(ep.unique_proposition_id)),
          `端点 unique_proposition_id 应属 #101..#105，实际 ${ep.unique_proposition_id}`,
        );
      }
    }
    const nested = eps.filter((ep) => ep.child_unique_relation_id !== null);
    assert.equal(nested.length, 1);
    assert.equal(
      Number(nested[0].child_unique_relation_id),
      ids.P3.NESTED_RELATION_ID,
      'child_unique_relation_id 应为 #711',
    );
    const [child] = await h.rows('SELECT unique_relation_set_id, type_code FROM unique_relations WHERE id = 711');
    assert.equal(Number(child.unique_relation_set_id), ids.P3.UNIQUE_RELATION_SET_ID, '#711 应属 #701');
    assert.equal(child.type_code, 'S');

    const [adjRow] = await h.rows('SELECT status, unique_relation_set_id FROM adjudications WHERE id = 55');
    assert.equal(adjRow.status, 'SUBMITTED');
    assert.equal(Number(adjRow.unique_relation_set_id), ids.P3.UNIQUE_RELATION_SET_ID);
  } finally {
    await h.cleanup();
  }
});
