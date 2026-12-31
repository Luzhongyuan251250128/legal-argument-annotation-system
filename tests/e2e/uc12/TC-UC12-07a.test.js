'use strict';

/**
 * tests/e2e/uc12/TC-UC12-07a.test.js —— TC-UC12-07a 非成员访问 → 403 FORBIDDEN_NOT_MEMBER（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-07a）；docs/specs/qa-verify.md §2.3 TC 表、§2.4、§2.5-A/B/C；
 *      docs/decisions/decided-baseline.md §4（权限 7 方法与 403 次序：NOT_MEMBER → NOT_ADJUDICATOR → INDEPENDENCE）、
 *      docs/specs/backend-modules.md §2.6（PermissionService 失败 data={reason, conflictRole}）、§3.6。
 *
 * 场景：基线 A′；userId=99（无 task_document_members 行）调 GET …/relation-adjudication/workspace。
 * 预期：403 FORBIDDEN_NOT_MEMBER；data{reason:'NOT_MEMBER', conflictRole:null}；未进入业务事务（业务表不变）；
 *   审计 ACCESS_DENIED / access.denied / DENIED（外置）+1。
 * 附加子例（同一判据）：POST …/submit 不带 Idempotency-Key 仍先 403（权限预检先于幂等键 422，§6.1 固定次序）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const WORKSPACE_PATH = '/tasks/88/documents/1/relation-adjudication/workspace';
const SUBMIT_PATH = '/tasks/88/documents/1/relation-adjudication/submit';

before(() => h.start());
after(() => h.stop());

test('TC-UC12-07a 非成员访问 workspace → 403 FORBIDDEN_NOT_MEMBER（data{reason:NOT_MEMBER, conflictRole:null}）+ ACCESS_DENIED 审计', async () => {
  await h.setup('Aprime');
  try {
    const token = await h.loginAs(ids.USERS.NON_MEMBER_ADJUDICATOR);
    const auditBase = await h.auditMaxId();

    const res = await h.request({ method: 'GET', path: WORKSPACE_PATH, token });
    const data = A.assertErrorEnvelope(res, { status: 403, bizCode: 'FORBIDDEN_NOT_MEMBER' });
    A.assertDataIncludes(data, { reason: 'NOT_MEMBER', conflictRole: null });

    // 未进入业务事务：业务表保持基线行数/状态
    assert.equal(await h.count('task_document_members', 'task_document_id = 42'), 3);
    assert.equal(await h.count('annotation_versions'), 4);
    assert.equal(await h.count('relations'), 3);
    assert.equal(await h.count('adjudications'), 1);
    assert.equal(await h.count('unique_relation_sets'), 0);
    assert.equal(await h.count('export_snapshots'), 0);
    assert.equal(await h.count('idempotency_records'), 0);
    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(td.version), 8);

    const audits = await h.expectAuditDelta(auditBase, 1, 'ACCESS_DENIED 审计');
    A.assertAuditRow(audits[0], {
      eventType: 'ACCESS_DENIED',
      action: 'access.denied',
      result: 'DENIED',
    });
    assert.equal(Number(audits[0].operator_id), ids.USERS.NON_MEMBER_ADJUDICATOR);
    assert.equal(audits[0].trace_id, res.body.traceId, 'audit_logs.trace_id 应等于响应 traceId');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC12-07a（次序）：非成员 POST submit 无 Idempotency-Key → 仍 403 FORBIDDEN_NOT_MEMBER（权限预检先于幂等键 422）', async () => {
  await h.setup('Aprime');
  try {
    const token = await h.loginAs(ids.USERS.NON_MEMBER_ADJUDICATOR);
    const auditBase = await h.auditMaxId();

    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      body: { baseVersion: 1, expectedDocVersion: 8, items: [] },
    });
    const data = A.assertErrorEnvelope(res, { status: 403, bizCode: 'FORBIDDEN_NOT_MEMBER' });
    A.assertDataIncludes(data, { reason: 'NOT_MEMBER', conflictRole: null });

    assert.equal(await h.count('idempotency_records'), 0);
    assert.equal(await h.count('unique_relation_sets'), 0);
    assert.equal(await h.count('export_snapshots'), 0);
    const audits = await h.expectAuditDelta(auditBase, 1, 'ACCESS_DENIED 审计');
    A.assertAuditRow(audits[0], {
      eventType: 'ACCESS_DENIED',
      action: 'access.denied',
      result: 'DENIED',
    });
  } finally {
    await h.cleanup();
  }
});
