'use strict';

/**
 * tests/e2e/uc12/TC-UC12-01.test.js —— TC-UC12-01 唯一命题集未形成被拒（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-01）；docs/specs/qa-verify.md §2.3 TC 表、§2.4（双断言/独立基线）、
 *      §2.5-A/B/C（信封、错误 data 形状、审计 RELATION_ADJUDICATION/DENIED）；§2.5-E（幂等 scope）；
 *      docs/plans/qa-verify.md T9（P2 状态/权限子集）。
 *
 * 场景（表 7-1）：基线 C：doc_state='RELATION_ADJUDICATING', version=8，#55 DRAFT v1 存在，
 *   active_unique_prop_set_id=NULL 且无 FORM 唯一命题集；裁定人 #21 POST …/relation-adjudication/submit
 *   （Idempotency-Key K1，baseVersion:1，expectedDocVersion:8）。
 * 预期：409 CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED；data{taskDocumentId:#42, requiredUseCase:'UC-11'}；
 *   无新增 unique_relation_sets / export_snapshots / idempotency_records；文书仍 RELATION_ADJUDICATING v8；
 *   审计 RELATION_ADJUDICATION（result DENIED，独立连接）+1。
 *
 * 夹具说明：P3 参数化夹具 `c_tc_uc12_01.sql` 未交付（GAP-014），本用例以 c_base.sql 为底、
 *   在测试内追加 TC 专有参数化 SQL（唯一命题集 #3 置 SUPERSEDED → 无 FORM 集；active_unique_prop_set_id=NULL；
 *   #55.unique_proposition_set_id=NULL），与表 7-1 初始状态等价。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

before(() => h.start());
after(() => h.stop());

test('TC-UC12-01 唯一命题集未形成 → 409 CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED（data 含 taskDocumentId/requiredUseCase，整体回滚）', async () => {
  await h.setup('C');
  try {
    await h.applySql(
      "UPDATE unique_proposition_sets SET status = 'SUPERSEDED', supersedes_set_id = NULL WHERE id = 3;" +
        'UPDATE task_documents SET active_unique_prop_set_id = NULL WHERE id = 42;' +
        'UPDATE adjudications SET unique_proposition_set_id = NULL WHERE id = 55;',
    );
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();

    const res = await h.request({
      method: 'POST',
      path: '/tasks/88/documents/1/relation-adjudication/submit',
      token,
      headers: { 'Idempotency-Key': 'K1' },
      body: { idempotencyKey: 'K1', baseVersion: 1, expectedDocVersion: 8, items: [] },
    });

    const data = A.assertErrorEnvelope(res, {
      status: 409,
      bizCode: 'CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED',
    });
    A.assertDataIncludes(data, {
      taskDocumentId: ids.MAIN.TASK_DOCUMENT_ID,
      requiredUseCase: 'UC-11',
    });

    // DB：无新增关系集/快照/幂等行；文书/草稿/任务状态不变
    assert.equal(
      await h.count('unique_relation_sets', 'task_document_id = ?', [ids.MAIN.TASK_DOCUMENT_ID]),
      0,
      '不得为 tc#42 新增唯一关系集',
    );
    assert.equal(await h.count('unique_relation_sets'), 1, 'C 基线仅 #704（td#43）；本次不得新增');
    assert.equal(await h.count('export_snapshots'), 1, 'C 基线仅 #902；本次不得新增快照');
    assert.equal(await h.count('idempotency_records'), 0, '失败整体回滚，不写幂等记录');
    const [td] = await h.rows('SELECT doc_state, version, active_unique_prop_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(td.version), 8);
    assert.equal(td.active_unique_prop_set_id, null);
    const [adj] = await h.rows('SELECT status, version FROM adjudications WHERE id = 55');
    assert.equal(adj.status, 'DRAFT');
    assert.equal(Number(adj.version), 1);
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'PENDING_RELATION_ADJUDICATION');

    // 审计：RELATION_ADJUDICATION / DENIED（BE-Q4 4.6：submit 非 pending 的 409 → DENIED）
    const audits = await h.expectAuditDelta(auditBase, 1, 'RELATION_ADJUDICATION/DENIED 审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 409,
        bizCode: 'CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED',
      }),
    );
    assert.equal(Number(audits[0].operator_id), ids.USERS.ADJUDICATOR);
    assert.equal(audits[0].trace_id, res.body.traceId, 'audit_logs.trace_id 应等于响应 traceId');
  } finally {
    await h.cleanup();
  }
});
