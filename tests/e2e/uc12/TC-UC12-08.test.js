'use strict';

/**
 * tests/e2e/uc12/TC-UC12-08.test.js —— TC-UC12-08 裁定人兼任本文书标注人员（独立性）→ 403 FORBIDDEN_INDEPENDENCE
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-08）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B
 *      （`TC-08 reason:'INDEPENDENCE' + conflictRole:'ANNOTATOR'`）、§2.5-C（ACCESS_DENIED/DENIED）；
 *      docs/decisions/decided-baseline.md §4（`TaskAccessPort.check` 独立性判定：annotation_versions.annotator_id 有记录/脏数据成员行）。
 *
 * 场景（基线 C，脏/历史数据）：task_document_members(42,31,'ANNOTATOR')（#31 由 00_seed_base.sql 固定
 *   roles `['annotator','adjudicator']`；受 uk_tdm_td_user 约束 c_base 只写一行 member_role='ANNOTATOR'）
 *   + annotation_versions #34（annotator_id=31）；userId=31 调 GET …/relation-adjudication/workspace。
 * 预期：403 FORBIDDEN_INDEPENDENCE；data{reason:'INDEPENDENCE', conflictRole:'ANNOTATOR'}；
 *   0 业务写入；审计 ACCESS_DENIED / access.denied / DENIED +1（独立连接）。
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

test('TC-UC12-08 兼任独立性冲突 → 403 FORBIDDEN_INDEPENDENCE（data{reason:INDEPENDENCE, conflictRole:ANNOTATOR}）且 0 业务写入', async () => {
  await h.setup('C');
  try {
    // 夹具前置确认：C 基线 #31 = ANNOTATOR 成员行 + 历史标注版本 #34
    const [member] = await h.rows(
      'SELECT member_role FROM task_document_members WHERE task_document_id = 42 AND user_id = ?',
      [ids.USERS.DUAL_ROLE],
    );
    assert.equal(member && member.member_role, 'ANNOTATOR', 'C 基线 #31 为 td#42 的 ANNOTATOR 成员行');
    const [av] = await h.rows(
      'SELECT id FROM annotation_versions WHERE annotator_id = ? AND task_document_id = 42 ORDER BY id LIMIT 1',
      [ids.USERS.DUAL_ROLE],
    );
    assert.ok(av && Number(av.id) > 0, 'C 基线应有 #31 在本文书的历史 annotation_versions 行');

    const token = await h.loginAs(ids.USERS.DUAL_ROLE);
    const auditBase = await h.auditMaxId();
    const res = await h.request({ method: 'GET', path: WORKSPACE_PATH, token });

    const data = A.assertErrorEnvelope(res, { status: 403, bizCode: 'FORBIDDEN_INDEPENDENCE' });
    A.assertDataIncludes(data, { reason: 'INDEPENDENCE', conflictRole: 'ANNOTATOR' });

    // 0 业务写入（不进入业务事务）：C 基线行数/状态不变
    assert.equal(await h.count('task_document_members'), 11);
    assert.equal(await h.count('annotation_versions'), 8);
    assert.equal(await h.count('relations'), 6);
    assert.equal(await h.count('adjudications'), 4);
    assert.equal(await h.count('expert_referrals'), 4);
    assert.equal(await h.count('unique_relation_sets'), 1);
    assert.equal(await h.count('export_snapshots'), 1);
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
    assert.equal(Number(audits[0].operator_id), ids.USERS.DUAL_ROLE);
    assert.equal(audits[0].trace_id, res.body.traceId, 'audit_logs.trace_id 应等于响应 traceId');
  } finally {
    await h.cleanup();
  }
});
