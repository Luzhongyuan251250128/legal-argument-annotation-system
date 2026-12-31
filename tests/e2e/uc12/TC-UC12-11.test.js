'use strict';

/**
 * tests/e2e/uc12/TC-UC12-11.test.js —— TC-UC12-11 动作驱动理由过短（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-11）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B（条目类 422：
 *      `data = {issues: ValidationIssue[]}`，顶层 `bizCode = issues[0].bizCode`；`ValidationIssue` 基字段
 *      `{bizCode, itemKey, targetKey?, field, minLength, actualLength}`）、§2.5-C（422 → FAILED）。
 *
 * 场景（表 7-1，基线 B）：提交条目中第一条理由为「同意」（去空白后 2 字 < 10）：
 *   `{itemType:'RELATION', targetKey:'S|p1|p2', action:'ADOPT', adoptedVersionId:31, reason:'同意'}`。
 * 预期：422 `VALIDATION_REASON_TOO_SHORT`；`issues[0] = {bizCode:'VALIDATION_REASON_TOO_SHORT', itemKey:'S|p1|p2',
 *   field:'reason', minLength:10, actualLength:2}`；回滚（无唯一集/快照/幂等；doc/草稿不变）；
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

const ITEMS = adj.itemsWith({
  'S|p1|p2': { reason: '同意' },
});

before(() => h.start());
after(() => h.stop());

test('TC-UC12-11 理由「同意」→ 422 VALIDATION_REASON_TOO_SHORT（issues[0]: itemKey/field/minLength/actualLength，回滚）', async () => {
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
    const data = A.assertErrorEnvelope(res, { status: 422, bizCode: 'VALIDATION_REASON_TOO_SHORT' });
    assert.ok(Array.isArray(data.issues) && data.issues.length >= 1, 'data.issues 应为非空数组');
    const issue = data.issues[0];
    A.assertValidationIssue(issue, {
      bizCode: 'VALIDATION_REASON_TOO_SHORT',
      itemKey: 'S|p1|p2',
      field: 'reason',
      minLength: 10,
      actualLength: 2,
    });
    assert.equal(data.issues.length, 1, '仅第一条条目理由过短（其余条目理由均 ≥10 字）');

    // ---------- 回滚 ----------
    assert.equal(await h.count('unique_relation_sets'), 0, '不得残留唯一关系集');
    assert.equal(await h.count('unique_relations'), 0, '不得残留唯一关系');
    assert.equal(await h.count('unique_relation_endpoints'), 0, '不得残留端点');
    assert.equal(await h.count('export_snapshots'), 0, '不得残留快照');
    assert.equal(await h.count('idempotency_records'), 0, '失败不写幂等记录');
    assert.equal(await h.count('adjudication_items'), 0, '不得写入条目');

    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(td.version), 8);
    const [adjRow] = await h.rows('SELECT status, version, unique_relation_set_id FROM adjudications WHERE id = 55');
    assert.equal(adjRow.status, 'DRAFT');
    assert.equal(Number(adjRow.version), 1);
    assert.equal(adjRow.unique_relation_set_id, null);

    const audits = await h.expectAuditDelta(auditBase, 1, '理由过短 422 审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 422,
        bizCode: 'VALIDATION_REASON_TOO_SHORT',
      }),
    );
    assert.equal(audits[0].event_type, 'RELATION_ADJUDICATION');
    assert.equal(audits[0].result, 'FAILED');
    assert.equal(audits[0].trace_id, res.body.traceId);
  } finally {
    await h.cleanup();
  }
});
