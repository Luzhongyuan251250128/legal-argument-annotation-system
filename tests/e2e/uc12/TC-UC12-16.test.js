'use strict';

/**
 * tests/e2e/uc12/TC-UC12-16.test.js —— TC-UC12-16 AUTO_PASS 携带 reason（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-16）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B（BE-Q3 冻结：422 +
 *      `bizCode:'VALIDATION_ACTION_NOT_ALLOWED'` + `issues[0] = {bizCode, itemKey, targetKey, field:'reason',
 *      action:'AUTO_PASS', reason:'must be empty', detail?}`——`action/reason` 为服务层扩展字段，GAP-003 跟踪）、
 *      §2.5-C（422 → FAILED）。
 *
 * 场景（表 7-1，基线 B）：提交条目 `{itemType:'RELATION', targetKey:'A|p3|r1', action:'AUTO_PASS', reason:'同意'}
 *   （AUTO_PASS 不得携带 reason）。
 * 预期：422 `VALIDATION_ACTION_NOT_ALLOWED`；`issues[0]` 精确命中冻结形状；回滚（无唯一集/快照/幂等）；
 *   审计 `RELATION_ADJUDICATION/FAILED` +1。
 * 注：DB 层 `chk_item_autopass`（3819）兜底在 L0 约束测试 N7 覆盖，不在本用例经 HTTP 触发（表 7-1 说明）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const { relationSubmit: SUBMIT_PATH } = adj.MAIN_PATHS;

/** 第一条 AUTO_PASS 带 reason（非法）；其余两条合法。 */
const ITEMS = [
  { itemType: 'RELATION', targetKey: 'A|p3|r1', action: 'AUTO_PASS', reason: '同意' },
  { itemType: 'RELATION', targetKey: 'S|p1|p2', action: 'ADOPT', adoptedVersionId: 31, reason: '核对一致，采纳版本31' },
  { itemType: 'RELATION', targetKey: 'J|p2|p4|p5', action: 'AUTO_PASS' },
];

before(() => h.start());
after(() => h.stop());

test('TC-UC12-16 AUTO_PASS 带 reason → 422 VALIDATION_ACTION_NOT_ALLOWED（issues[0] 冻结形状，回滚，审计 FAILED）', async () => {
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
    const data = A.assertErrorEnvelope(res, { status: 422, bizCode: 'VALIDATION_ACTION_NOT_ALLOWED' });
    assert.ok(Array.isArray(data.issues) && data.issues.length >= 1, 'data.issues 应为非空数组');
    // BE-Q3 冻结形状（GAP-003）：基字段 + 服务层扩展 action/reason
    A.assertValidationIssue(data.issues[0], {
      bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
      itemKey: 'A|p3|r1',
      targetKey: 'A|p3|r1',
      field: 'reason',
      action: 'AUTO_PASS',
      reason: 'must be empty',
    });
    assert.equal(data.issues.length, 1, '仅第一条非法（第三条 AUTO_PASS 不带 reason 合法）');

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
    const [adjRow] = await h.rows('SELECT status, version FROM adjudications WHERE id = 55');
    assert.equal(adjRow.status, 'DRAFT');
    assert.equal(Number(adjRow.version), 1);

    const audits = await h.expectAuditDelta(auditBase, 1, 'AUTO_PASS 带 reason 422 审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 422,
        bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
      }),
    );
    assert.equal(audits[0].event_type, 'RELATION_ADJUDICATION');
    assert.equal(audits[0].result, 'FAILED');
    assert.equal(audits[0].trace_id, res.body.traceId);
  } finally {
    await h.cleanup();
  }
});
