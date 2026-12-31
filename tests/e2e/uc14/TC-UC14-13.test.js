'use strict';

/**
 * tests/e2e/uc14/TC-UC14-13.test.js —— TC-UC14-13 任务导出未就绪（部分文书未裁定）（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC14-13）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B（409
 *      `CONFLICT_EXPORT_TASK_NOT_READY`：`data{taskId, notReadyDocumentIds}`）、§2.5-C（业务 409 → `EXPORT` +
 *      `DENIED`，action=`export.create`）。
 *
 * 场景（表 7-1，基线 C）：任务 #89 两份文书 —— td#43（document #4）`ADJUDICATED`（快照 #902、唯一关系集 #704）、
 *   td#44（document #5）`RELATION_ADJUDICATING` 且无 FORM 唯一命题集（未裁定）；
 *   导出人 #8 POST /tasks/89/exports（K14，format JSON）。
 * 预期：409 `CONFLICT_EXPORT_TASK_NOT_READY`，`data{taskId:89, notReadyDocumentIds:[44]}`；
 *   无新增 `exports`/`export_snapshots`；td#43 不变（仍 ADJUDICATED v9）；审计 `EXPORT`/`DENIED` +1。
 *
 * 补充用例（T10「任务未就绪」另一入口，非表 7-1 正式行）：未裁定文书的结果查阅
 *   `GET /tasks/89/documents/5/result`（成员 #11）→ 409 `CONFLICT_RESULT_NOT_AVAILABLE` +
 *   审计 `RESULT_VIEW/DENIED`（`result.view`，`recordOutsideTx`）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const TWO_DOC_TASK_ID = ids.C.TASK_TWO_DOCUMENTS_ID; // 89
const READY_TD_ID = ids.C.TASK_DOCUMENT_IDS[0]; // 43
const NOT_READY_TD_ID = ids.C.TASK_DOCUMENT_IDS[1]; // 44

before(() => h.start());
after(() => h.stop());

test('TC-UC14-13 任务 #89 两份文书一未裁定 → 409 CONFLICT_EXPORT_TASK_NOT_READY（notReadyDocumentIds:[44]，无新增 exports）', async () => {
  await h.setup('C');
  try {
    // 前置确认（基线 C）：#43 已裁定（快照 #902）、#44 未裁定
    const [td43Before] = await h.rows('SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = ?', [READY_TD_ID]);
    assert.equal(td43Before.doc_state, 'ADJUDICATED');
    assert.equal(Number(td43Before.version), 9);
    assert.equal(Number(td43Before.active_unique_rel_set_id), 704);
    const [td44Before] = await h.rows('SELECT doc_state, version, active_unique_prop_set_id, active_unique_rel_set_id FROM task_documents WHERE id = ?', [NOT_READY_TD_ID]);
    assert.equal(td44Before.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(td44Before.version), 1);
    assert.equal(td44Before.active_unique_rel_set_id, null);
    assert.equal(await h.count('export_snapshots'), 1, 'C 基线快照 1 行（#902）');
    assert.equal(await h.count('exports'), 0, 'C 基线无导出记录');

    const creator = await h.loginAs(ids.USERS.CREATOR);
    const auditBase = await h.auditMaxId();

    const res = await h.request({
      method: 'POST',
      path: `/tasks/${TWO_DOC_TASK_ID}/exports`,
      token: creator,
      headers: adj.idemHeaders('K14'),
      body: { idempotencyKey: 'K14', format: 'JSON' },
    });
    const data = A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_EXPORT_TASK_NOT_READY' });
    assert.equal(Number(data.taskId), TWO_DOC_TASK_ID, 'data.taskId 应为 89');
    assert.deepEqual(
      (data.notReadyDocumentIds || []).map(Number),
      [NOT_READY_TD_ID],
      'data.notReadyDocumentIds 应仅含未裁定的 task_document #44',
    );

    // 无新增 exports / 快照；状态不变
    assert.equal(await h.count('exports'), 0, '409 不得新增 exports 记录');
    assert.equal(await h.count('export_snapshots'), 1, '409 不得新增快照');
    assert.equal(await h.count('idempotency_records'), 0, '409 不得写幂等记录');
    const [td43After] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [READY_TD_ID]);
    assert.equal(td43After.doc_state, 'ADJUDICATED', '#43 不应被改成 EXPORTED（部分未就绪 → 整体拒绝）');
    assert.equal(Number(td43After.version), 9, '#43 版本不变');
    const [td44After] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [NOT_READY_TD_ID]);
    assert.equal(td44After.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(td44After.version), 1);
    const [taskRow] = await h.rows('SELECT status FROM tasks WHERE id = ?', [TWO_DOC_TASK_ID]);
    assert.equal(taskRow.status, 'PENDING_RELATION_ADJUDICATION', '任务态不变');

    const audits = await h.expectAuditDelta(auditBase, 1, '导出未就绪 409 审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({
        endpointKey: 'tasks:exports-create',
        httpStatus: 409,
        bizCode: 'CONFLICT_EXPORT_TASK_NOT_READY',
      }),
    );
    assert.equal(audits[0].event_type, 'EXPORT');
    assert.equal(audits[0].action, 'export.create');
    assert.equal(audits[0].result, 'DENIED');
    assert.equal(Number(audits[0].task_id), TWO_DOC_TASK_ID);
    assert.equal(audits[0].trace_id, res.body.traceId);
  } finally {
    await h.cleanup();
  }
});

test('TC-UC14-13（补充）未裁定文书的结果查阅 → 409 CONFLICT_RESULT_NOT_AVAILABLE + RESULT_VIEW/DENIED 审计', async () => {
  await h.setup('C');
  try {
    // 未裁定文书：task_document #44 对应的 document（C 基线 #44 → document #5；从库回读避免硬编码映射）
    const [tdRow] = await h.rows('SELECT document_id FROM task_documents WHERE id = ?', [NOT_READY_TD_ID]);
    const notReadyDocumentId = Number(tdRow.document_id);

    const annotator = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const auditBase = await h.auditMaxId();

    const res = await h.request({
      method: 'GET',
      path: `/tasks/${TWO_DOC_TASK_ID}/documents/${notReadyDocumentId}/result`,
      token: annotator,
    });
    const data = A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_RESULT_NOT_AVAILABLE' });
    assert.equal(
      Number(data.taskDocumentId),
      NOT_READY_TD_ID,
      'data.taskDocumentId 应为未裁定的 #44（document #5）',
    );
    assert.equal(data.docState, 'RELATION_ADJUDICATING', 'data.docState 应为当前文书态');

    const audits = await h.expectAuditDelta(auditBase, 1, '结果查阅未就绪 409 审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({
        endpointKey: 'documents:result',
        httpStatus: 409,
        bizCode: 'CONFLICT_RESULT_NOT_AVAILABLE',
      }),
    );
    assert.equal(audits[0].event_type, 'RESULT_VIEW');
    assert.equal(audits[0].action, 'result.view');
    assert.equal(audits[0].result, 'DENIED');
    assert.equal(audits[0].trace_id, res.body.traceId);
  } finally {
    await h.cleanup();
  }
});
