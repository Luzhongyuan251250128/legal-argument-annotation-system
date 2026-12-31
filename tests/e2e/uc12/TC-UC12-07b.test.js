'use strict';

/**
 * tests/e2e/uc12/TC-UC12-07b.test.js —— TC-UC12-07b 非裁定人 / 无裁定角色的成员 → 403（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-07b）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B（403 data{reason,conflictRole}）、
 *      §2.5-C；docs/decisions/answers/backend-modules.md BE-Q4 4.1（KD-Q1 冻结）：
 *        「'OPEN'|'SAVE_DRAFT'|'SUBMIT'|'REVISE_PROPOSITION_SET'：成员且 member_role='ADJUDICATOR' → allowed；
 *          非成员 NOT_MEMBER；成员非 ADJUDICATOR → NOT_ADJUDICATOR；… 优先级 NOT_MEMBER → NOT_ADJUDICATOR → INDEPENDENCE」；
 *      docs/specs/kernel-domain.md §3.3（`NOT_MEMBER→FORBIDDEN_NOT_MEMBER`、`NOT_ADJUDICATOR→FORBIDDEN_NOT_ADJUDICATOR`）。
 *
 * 场景（基线 A′；DRAFT 草稿 #55 v1 存在；#31 在 A/A′/B 无成员行）：
 *   子例 1：userId=31（`00_seed_base.sql` 固定 roles `['annotator','adjudicator']`，但非本文书成员）
 *           → 非成员按 BE-Q4 4.1 优先次序命中 `NOT_MEMBER` → 403 FORBIDDEN_NOT_MEMBER（data.reason='NOT_MEMBER'）。
 *           ⚠ 表 7-1 / qa spec §2.3 本行文案写 `FORBIDDEN_NOT_ADJUDICATOR`；与 BE-Q4 4.1/kernel 的
 *           「非成员先 NOT_MEMBER」冲突（与 TC-UC12-07a 同一 403 码）；已记 tests/GAPS.md GAP-016 请 lead/docs 裁定。
 *   子例 2：userId=12（本文书 ANNOTATOR 成员，无裁定角色）→ 403 FORBIDDEN_NOT_ADJUDICATOR（data.reason='NOT_ADJUDICATOR'）。
 * 两者均：0 业务写入；审计 ACCESS_DENIED / access.denied / DENIED +1（各子例独立重建基线）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const WORKSPACE_PATH = '/tasks/88/documents/1/relation-adjudication/workspace';

before(() => h.start());
after(() => h.stop());

async function assertForbiddenWithAudit(userId, expect) {
  const token = await h.loginAs(userId);
  const auditBase = await h.auditMaxId();
  const res = await h.request({ method: 'GET', path: WORKSPACE_PATH, token });

  const data = A.assertErrorEnvelope(res, { status: 403, bizCode: expect.bizCode });
  A.assertDataIncludes(data, { reason: expect.reason, conflictRole: null });

  assert.equal(await h.count('task_document_members', 'task_document_id = 42'), 3, '0 业务写入');
  assert.equal(await h.count('annotation_versions'), 4);
  assert.equal(await h.count('relations'), 3);
  assert.equal(await h.count('adjudications'), 1);
  assert.equal(await h.count('unique_relation_sets'), 0);
  assert.equal(await h.count('export_snapshots'), 0);
  const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
  assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
  assert.equal(Number(td.version), 8);

  const audits = await h.expectAuditDelta(auditBase, 1, 'ACCESS_DENIED 审计');
  A.assertAuditRow(audits[0], { eventType: 'ACCESS_DENIED', action: 'access.denied', result: 'DENIED' });
  assert.equal(Number(audits[0].operator_id), userId);
  assert.equal(audits[0].trace_id, res.body.traceId, 'audit_logs.trace_id 应等于响应 traceId');
}

test('TC-UC12-07b/1：userId=#31（有 adjudicator 角色但非本文书成员）→ 非成员先命中 NOT_MEMBER → 403 FORBIDDEN_NOT_MEMBER（与表 7-1 文案冲突，GAP-016）', async () => {
  await h.setup('Aprime');
  try {
    const memberRows = await h.count('task_document_members', 'task_document_id = 42 AND user_id = ?', [
      ids.USERS.DUAL_ROLE,
    ]);
    assert.equal(memberRows, 0, 'A′ 基线 #31 无成员行（00_seed_base 固定口径）');
    await assertForbiddenWithAudit(ids.USERS.DUAL_ROLE, { bizCode: 'FORBIDDEN_NOT_MEMBER', reason: 'NOT_MEMBER' });
  } finally {
    await h.cleanup();
  }
});

test('TC-UC12-07b/2：userId=#12（本文书 ANNOTATOR 成员、无裁定角色）→ 403 FORBIDDEN_NOT_ADJUDICATOR（data.reason=NOT_ADJUDICATOR）', async () => {
  await h.setup('Aprime');
  try {
    const [member] = await h.rows(
      'SELECT member_role FROM task_document_members WHERE task_document_id = 42 AND user_id = ?',
      [ids.USERS.ANNOTATOR_B],
    );
    assert.equal(member && member.member_role, 'ANNOTATOR', 'A′ 基线 #12 为本文书 ANNOTATOR 成员');
    await assertForbiddenWithAudit(ids.USERS.ANNOTATOR_B, {
      bizCode: 'FORBIDDEN_NOT_ADJUDICATOR',
      reason: 'NOT_ADJUDICATOR',
    });
  } finally {
    await h.cleanup();
  }
});
