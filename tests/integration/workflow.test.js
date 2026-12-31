'use strict';

/**
 * tests/integration/workflow.test.js —— L2 集成：任务状态机 / DocEvent 守卫 / 11 态与 9 态投影
 * （qa-verify 所有；只经 HTTP + SQL 断言，不 require server/modules/**、server/routes/**）
 *
 * 依据：docs/specs/qa-verify.md §2.4（HTTP+DB 双断言、TC/T 独立重建）、§2.5-A/B/C/D（冻结契约）、
 *      §3 L2 行、docs/plans/qa-verify.md T7；设计文档 v1.1 表 5-1/5-2/表 7-1、§6.1 校验次序、
 *      docs/specs/backend-modules.md §2.2(a)/(b)/(d)/(i)、§3.2、§3.6。
 *
 * P2 可覆盖范围（依赖 backend P2 task/annotation 模块端点）：
 *   - E01 `TASK_SUBMITTED`（POST /tasks → PUT members → POST /tasks/:id/submit）正/负向；
 *   - E14 `TASK_TERMINATED`（POST /tasks/:id/terminate）正/负向；
 *   - reset（WorkflowPort.resetToDraft，不新增 DocEvent）正/负向；
 *   - E02/E03（命题草稿保存 → 定版 FROZEN）经命题版本端点；
 *   - E10 迟到关系版本被拒（409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`，与 TC-UC12-14a 同源规则）；
 *   - E12 关系裁定提交（`ADOPT`/`AUTO_PASS` 不带 `valueJson.relation`，由 `adoptedVersionId`/候选解析终态关系）→ ADJUDICATED；
 *   - TaskDTO / TaskDocumentDetailDTO / GET /tasks/my 读取与投影。
 *
 * P3 追加（2026-12-31）：E09/E15（关系标注草稿首存/续存）、E11（关系裁定草稿首存）、E04/E05（命题裁定草稿 +
 *   重开个人定版）、多文书任务 9 态/11 态投影。**E06（`PROPOSITION_FINALIZE_RELOCKED`）经 HTTP 不可达**
 *   （重开后标注人草稿/定版均 409，`WorkflowPort` 的 E06 分支无调用点）→ `tests/GAPS.md` GAP-024；E13 由
 *   `tests/e2e/uc14/TC-UC14-12.test.js` 覆盖（导出端点经公开 API）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../helpers/case');
const adj = require('../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

before(() => h.start());
after(() => h.stop());

test('E01 守卫：非 DRAFT 任务提交 → 409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED（状态/版本不变、无业务审计）', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const auditBase = await h.auditMaxId();

    const res = await h.request({ method: 'POST', path: '/tasks/88/submit', token, body: {} });
    A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED' });

    const [task] = await h.rows('SELECT status, version FROM tasks WHERE id = 88');
    assert.equal(task.status, 'PENDING_RELATION_ADJUDICATION');
    assert.equal(Number(task.version), 1);
    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'PENDING_RELATION_ADJUDICATION');
    assert.equal(Number(td.version), 7);
    await h.expectAuditDelta(auditBase, 0, 'E01 409（任务 CRUD/E01 不写业务审计）');
  } finally {
    await h.cleanup();
  }
});

test('E01 正向：POST /tasks → PUT members → POST submit → 200 PENDING_ANNOTATION（投影与审计）', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const created = await h.request({
      method: 'POST',
      path: '/tasks',
      token,
      body: { name: 'QA-E01 正向任务', documentIds: [ids.MAIN.DOCUMENT_ID] },
    });
    const task = A.assertOkEnvelope(created);
    assert.equal(task.status, 'DRAFT');
    const taskId = Number(task.id);
    assert.ok(taskId > 0, 'TaskDTO.id 应为正整数');
    assert.ok(Array.isArray(task.taskDocuments) && task.taskDocuments.length === 1);
    assert.equal(Number(task.taskDocuments[0].documentId), ids.MAIN.DOCUMENT_ID);

    const auditMembers = await h.auditMaxId();
    const membersRes = await h.request({
      method: 'PUT',
      path: `/tasks/${taskId}/documents/${ids.MAIN.DOCUMENT_ID}/members`,
      token,
      body: { annotatorIds: [ids.USERS.ANNOTATOR_A], adjudicatorId: ids.USERS.ADJUDICATOR },
    });
    const members = A.assertOkEnvelope(membersRes);
    const taskDocumentId = Number(members.taskDocumentId);
    assert.ok(taskDocumentId > 0);
    assert.equal(Number(members.documentId), ids.MAIN.DOCUMENT_ID);
    assert.equal(Number(members.members.adjudicator.userId), ids.USERS.ADJUDICATOR);
    assert.deepEqual(
      members.members.annotators.map((u) => Number(u.userId)),
      [ids.USERS.ANNOTATOR_A],
    );
    assert.equal(await h.count('task_document_members', 'task_document_id = ?', [taskDocumentId]), 2);
    const memberAudits = await h.expectAuditDelta(auditMembers, 1, 'member.update 审计');
    A.assertAuditRow(memberAudits[0], A.expectedAuditOutcome({ endpointKey: 'members:update', httpStatus: 200 }));
    const [tdAfterMembers] = await h.rows('SELECT version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(Number(tdAfterMembers.version), 2, '成员变更应使 task_documents.version+1');

    const auditSubmit = await h.auditMaxId();
    const submitRes = await h.request({ method: 'POST', path: `/tasks/${taskId}/submit`, token, body: {} });
    const submitted = A.assertOkEnvelope(submitRes);
    assert.equal(submitted.status, 'PENDING_ANNOTATION');
    assert.ok(Array.isArray(submitted.taskDocuments) && submitted.taskDocuments.length === 1);
    assert.equal(submitted.taskDocuments[0].docState, 'PENDING_ANNOTATION');

    const [taskRow] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskRow.status, 'PENDING_ANNOTATION');
    const [tdRow] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdRow.doc_state, 'PENDING_ANNOTATION');
    assert.ok(Number(tdRow.version) >= 2, `E01 后 task_documents.version 不应回退，实际 ${tdRow.version}`);
    assert.equal(
      Number(submitted.taskDocuments[0].docVersion),
      Number(tdRow.version),
      '响应 docVersion 应与库内 task_documents.version 一致',
    );
    await h.expectAuditDelta(auditSubmit, 0, 'E01 成功（任务 CRUD/E01 不写业务审计）');
  } finally {
    await h.cleanup();
  }
});

test('E01 守卫：DRAFT 任务未分配成员 → 422 VALIDATION_REQUIRED_FIELD_MISSING（issues 指向 annotatorIds/adjudicatorId）', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const created = await h.request({
      method: 'POST',
      path: '/tasks',
      token,
      body: { name: 'QA-E01 无成员任务', documentIds: [ids.MAIN.DOCUMENT_ID] },
    });
    const task = A.assertOkEnvelope(created);
    const taskId = Number(task.id);

    const auditBase = await h.auditMaxId();
    const res = await h.request({ method: 'POST', path: `/tasks/${taskId}/submit`, token, body: {} });
    const data = A.assertErrorEnvelope(res, { status: 422, bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING' });
    assert.ok(data && Array.isArray(data.issues) && data.issues.length >= 1, 'data.issues 应为非空数组');
    const issue = data.issues[0];
    assert.ok(
      ['annotatorIds', 'adjudicatorId'].includes(issue.field),
      `issues[0].field 应为 annotatorIds/adjudicatorId，实际 ${issue.field}`,
    );

    const [taskRow] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskRow.status, 'DRAFT', 'E01 守卫失败应保持 DRAFT');
    const [tdRow] = await h.rows('SELECT doc_state, version FROM task_documents WHERE task_id = ?', [taskId]);
    assert.equal(tdRow.doc_state, 'PENDING_ANNOTATION');
    await h.expectAuditDelta(auditBase, 0, 'E01 422（任务 CRUD/E01 不写业务审计）');
  } finally {
    await h.cleanup();
  }
});

test('E01 守卫：DRAFT 任务无文书 → 409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const created = await h.request({ method: 'POST', path: '/tasks', token, body: { name: 'QA-E01 无文书任务' } });
    const task = A.assertOkEnvelope(created);
    const taskId = Number(task.id);

    const res = await h.request({ method: 'POST', path: `/tasks/${taskId}/submit`, token, body: {} });
    A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED' });
    const [taskRow] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskRow.status, 'DRAFT');
    assert.equal(await h.count('task_documents', 'task_id = ?', [taskId]), 0);
  } finally {
    await h.cleanup();
  }
});

test('E14 terminate 守卫：非 DRAFT/PENDING_ANNOTATION（有定版数据）→ 409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: '/tasks/88/terminate',
      token,
      body: { confirm: true },
    });
    A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED' });

    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'PENDING_RELATION_ADJUDICATION');
    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'PENDING_RELATION_ADJUDICATION');
    assert.equal(Number(td.version), 7);
    // §3.6：TASK_TERMINATE 端点 409 → 业务事件 TASK_TERMINATE / DENIED（外置审计）
    const audits = await h.expectAuditDelta(auditBase, 1, 'TASK_TERMINATE 409 审计');
    A.assertAuditRow(audits[0], { eventType: 'TASK_TERMINATE', result: 'DENIED' });
  } finally {
    await h.cleanup();
  }
});

test('E14 terminate 正向：DRAFT 任务 → 200 TERMINATED，文书 TERMINATED，审计 TASK_TERMINATE SUCCESS（task.terminate）', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const created = await h.request({
      method: 'POST',
      path: '/tasks',
      token,
      body: { name: 'QA-E14 终止任务', documentIds: [ids.MAIN.DOCUMENT_ID] },
    });
    const task = A.assertOkEnvelope(created);
    const taskId = Number(task.id);

    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: `/tasks/${taskId}/terminate`,
      token,
      body: { confirm: true },
    });
    const data = A.assertOkEnvelope(res);
    assert.equal(data.status, 'TERMINATED');

    const [taskRow] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskRow.status, 'TERMINATED');
    const [tdRow] = await h.rows('SELECT doc_state FROM task_documents WHERE task_id = ?', [taskId]);
    assert.equal(tdRow.doc_state, 'TERMINATED');
    const audits = await h.expectAuditDelta(auditBase, 1, 'TASK_TERMINATE 审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({ endpointKey: 'tasks:terminate', httpStatus: 200 }),
    );
    assert.equal(Number(audits[0].task_id), taskId);
    assert.equal(audits[0].trace_id, res.body.traceId, 'audit_logs.trace_id 应等于响应 traceId');
  } finally {
    await h.cleanup();
  }
});

test('E14 terminate 守卫：缺 confirm:true → 422 VALIDATION_REQUIRED_FIELD_MISSING {field:confirm}', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const created = await h.request({
      method: 'POST',
      path: '/tasks',
      token,
      body: { name: 'QA-E14 confirm 守卫', documentIds: [ids.MAIN.DOCUMENT_ID] },
    });
    const task = A.assertOkEnvelope(created);
    const taskId = Number(task.id);

    const auditBase = await h.auditMaxId();
    const res = await h.request({ method: 'POST', path: `/tasks/${taskId}/terminate`, token, body: {} });
    const data = A.assertErrorEnvelope(res, { status: 422, bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING' });
    assert.ok(data && Array.isArray(data.issues) && data.issues.length >= 1);
    assert.equal(data.issues[0].field, 'confirm');

    const [taskRow] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskRow.status, 'DRAFT');
    // §3.6：TASK_TERMINATE 端点 422 → 业务事件 TASK_TERMINATE / FAILED
    const audits = await h.expectAuditDelta(auditBase, 1, 'TASK_TERMINATE 422 审计');
    A.assertAuditRow(audits[0], { eventType: 'TASK_TERMINATE', result: 'FAILED' });
  } finally {
    await h.cleanup();
  }
});

test('reset 守卫：有定版/提交数据 → 409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED（不删结果表）', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({ method: 'POST', path: '/tasks/88/reset', token, body: {} });
    A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED' });

    assert.equal(await h.count('annotation_versions'), 3);
    assert.equal(await h.count('relations'), 3);
    assert.equal(await h.count('task_documents', 'task_id = 88'), 1);
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'PENDING_RELATION_ADJUDICATION');
    // §3.6：reset 端点 409 → MEMBER_PERMISSION/DENIED（reset 属审计端点，不是「任务 CRUD 不审计」）
    const audits = await h.expectAuditDelta(auditBase, 1, 'reset 409 审计');
    A.assertAuditRow(audits[0], { eventType: 'MEMBER_PERMISSION', result: 'DENIED' });
  } finally {
    await h.cleanup();
  }
});

test('reset 正向：DRAFT 任务 → 删除配置行、保留数据池文书、状态回 DRAFT、审计 MEMBER_PERMISSION/task.reset', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const created = await h.request({
      method: 'POST',
      path: '/tasks',
      token,
      body: { name: 'QA reset 任务', documentIds: [ids.MAIN.DOCUMENT_ID] },
    });
    const task = A.assertOkEnvelope(created);
    const taskId = Number(task.id);
    await h.request({
      method: 'PUT',
      path: `/tasks/${taskId}/documents/${ids.MAIN.DOCUMENT_ID}/members`,
      token,
      body: { annotatorIds: [ids.USERS.ANNOTATOR_A], adjudicatorId: ids.USERS.ADJUDICATOR },
    });

    const auditBase = await h.auditMaxId();
    const res = await h.request({ method: 'POST', path: `/tasks/${taskId}/reset`, token, body: {} });
    const data = A.assertOkEnvelope(res);
    assert.equal(data.status, 'DRAFT');

    const [taskRow] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskRow.status, 'DRAFT');
    assert.equal(await h.count('task_documents', 'task_id = ?', [taskId]), 0, 'reset 只删配置行');
    assert.equal(await h.count('task_document_members', 'task_document_id = (SELECT id FROM task_documents WHERE task_id = ?)', [taskId]), 0);
    assert.equal(await h.count('documents', 'id = ?', [ids.MAIN.DOCUMENT_ID]), 1, '数据池文书保留');
    const audits = await h.expectAuditDelta(auditBase, 1, 'task.reset 审计');
    A.assertAuditRow(audits[0], A.expectedAuditOutcome({ endpointKey: 'tasks:reset', httpStatus: 200 }));
  } finally {
    await h.cleanup();
  }
});

test('任务/文书读取：GET /tasks/:id 与 GET /tasks/:id/documents/:documentId（TaskDTO / 详情，reasonText 由 slice 派生）', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const res = await h.request({ method: 'GET', path: '/tasks/88', token });
    const task = A.assertOkEnvelope(res);
    assert.equal(Number(task.id), 88);
    assert.equal(task.status, 'PENDING_RELATION_ADJUDICATION');
    assert.ok(Array.isArray(task.taskDocuments) && task.taskDocuments.length === 1);
    const item = task.taskDocuments[0];
    assert.equal(Number(item.taskDocumentId), ids.MAIN.TASK_DOCUMENT_ID);
    assert.equal(Number(item.documentId), ids.MAIN.DOCUMENT_ID);
    assert.equal(item.docState, 'PENDING_RELATION_ADJUDICATION');
    assert.equal(Number(item.docVersion), 7);
    assert.equal(Number(item.currentRound), 1);
    assert.equal(Number(item.activeUniquePropSetId), ids.MAIN.PROPOSITION_SET_ID);
    assert.equal(Number(item.textLengthUtf16), ids.LEGACY_TEXT.TEXT_LENGTH_UTF16);
    assert.deepEqual(item.myRoles, ['ANNOTATOR']);

    const detailRes = await h.request({ method: 'GET', path: '/tasks/88/documents/1', token });
    const detail = A.assertOkEnvelope(detailRes);
    assert.equal(Number(detail.taskId), 88);
    assert.equal(Number(detail.taskDocumentId), ids.MAIN.TASK_DOCUMENT_ID);
    assert.equal(Number(detail.documentId), ids.MAIN.DOCUMENT_ID);
    assert.equal(detail.docState, 'PENDING_RELATION_ADJUDICATION');
    assert.ok(detail.document && typeof detail.document === 'object');
    const [doc] = await h.rows('SELECT source_text, reason_start, reason_end FROM documents WHERE id = 1');
    assert.equal(Number(detail.document.reasonStart), Number(doc.reason_start));
    assert.equal(Number(detail.document.reasonEnd), Number(doc.reason_end));
    assert.equal(
      detail.document.reasonText,
      doc.source_text.slice(Number(doc.reason_start), Number(doc.reason_end)),
      'reasonText 必须由 source_text.slice(reason_start, reason_end) 派生（不落库）',
    );
    assert.deepEqual(detail.myRoles, ['ANNOTATOR']);
  } finally {
    await h.cleanup();
  }
});

test('GET /tasks/my（/my-tasks 别名）：仅成员任务，taskDocuments[] 仅保留 myRoles.length>0 的文书', async () => {
  await h.setup('C');
  try {
    const token = await h.loginAs(ids.USERS.ANNOTATOR_B);
    for (const path of ['/tasks/my', '/my-tasks']) {
      const res = await h.request({ method: 'GET', path, token });
      const data = A.assertOkEnvelope(res);
      assert.ok(Array.isArray(data.items), `${path} data.items 应为数组`);
      const taskIds = data.items.map((t) => Number(t.id)).sort((a, b) => a - b);
      assert.deepEqual(
        taskIds,
        [ids.C.TASK_EXPERT_DISABLED_ID, ids.MAIN.TASK_ID],
        `${path} 应只返回 #12 为成员的任务（#87/#88），不含 #89`,
      );
      for (const t of data.items) {
        assert.ok(Array.isArray(t.taskDocuments) && t.taskDocuments.length > 0);
        for (const td of t.taskDocuments) {
          assert.ok(
            Array.isArray(td.myRoles) && td.myRoles.length > 0,
            `${path}：taskDocuments[] 只能保留 myRoles.length>0 的文书`,
          );
          assert.ok(td.myRoles.includes('ANNOTATOR'));
        }
      }
    }
  } finally {
    await h.cleanup();
  }
});

test('E10 迟到关系版本：PENDING_RELATION_ADJUDICATION 下 POST relation-versions/submit → 409 CONFLICT_STATE_NOT_RELATION_ADJUDICATING，无写入/无业务审计', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.ANNOTATOR_B);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: '/tasks/88/documents/1/relation-versions/submit',
      token,
      headers: { 'Idempotency-Key': 'K10' },
      body: {
        idempotencyKey: 'K10',
        expectedDocVersion: 7,
        relations: [
          {
            typeCode: 'S',
            endpoints: [
              { kind: 'PROPOSITION', ref: 'p1' },
              { kind: 'PROPOSITION', ref: 'p2' },
            ],
          },
        ],
        declareNoRelation: false,
      },
    });
    // 注：表 7-1 / backend spec §3.2 文案写 CONFLICT_STATE_NOT_RELATION_ANNOTATING，但 60 码表（kernel errors）
    // 未注册该码、只注册 CONFLICT_STATE_NOT_RELATION_ADJUDICATING → 以冻结码表断言（tests/GAPS.md GAP-018）
    A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_STATE_NOT_RELATION_ADJUDICATING' });

    assert.equal(await h.count('annotation_versions'), 3, '不得新增 annotation_versions');
    assert.equal(await h.count('relations'), 3, '不得新增 relations');
    assert.equal(await h.count('relation_endpoints'), 7, '不得新增 relation_endpoints');
    assert.equal(await h.count('idempotency_records'), 0, '失败整体回滚不写幂等记录');
    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'PENDING_RELATION_ADJUDICATION');
    assert.equal(Number(td.version), 7);
    await h.expectAuditDelta(auditBase, 0, '标注类（relation-versions/submit）不写业务审计');
  } finally {
    await h.cleanup();
  }
});

test('E02/E03 正向：命题草稿保存 → 定版 FROZEN → 文书/任务投影 + 幂等记录 + PROPOSITION_FINALIZE 审计', async () => {
  await h.setup('A');
  try {
    const creator = await h.loginAs(ids.USERS.CREATOR);
    const created = await h.request({
      method: 'POST',
      path: '/tasks',
      token: creator,
      body: { name: 'QA-E02E03 命题标注任务', documentIds: [ids.MAIN.DOCUMENT_ID] },
    });
    const task = A.assertOkEnvelope(created);
    const taskId = Number(task.id);
    const membersRes = await h.request({
      method: 'PUT',
      path: `/tasks/${taskId}/documents/${ids.MAIN.DOCUMENT_ID}/members`,
      token: creator,
      body: { annotatorIds: [ids.USERS.ANNOTATOR_A], adjudicatorId: ids.USERS.ADJUDICATOR },
    });
    const members = A.assertOkEnvelope(membersRes);
    const taskDocumentId = Number(members.taskDocumentId);
    const submitRes = await h.request({ method: 'POST', path: `/tasks/${taskId}/submit`, token: creator, body: {} });
    A.assertOkEnvelope(submitRes);

    const annotator = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const [tdBefore] = await h.rows('SELECT version FROM task_documents WHERE id = ?', [taskDocumentId]);
    const auditDraft = await h.auditMaxId();
    const draftRes = await h.request({
      method: 'PUT',
      path: `/tasks/${taskId}/documents/${ids.MAIN.DOCUMENT_ID}/proposition-versions/current`,
      token: annotator,
      body: {
        baseVersion: 0,
        expectedDocVersion: Number(tdBefore.version),
        propositions: [
          { start: 4, end: 13, text: ids.LEGACY_TEXT.SLICE_EXPECTED, primaryTypeId: 2, secondaryTypeId: 8 },
          { start: 14, end: 18, text: '判决如下', primaryTypeId: 2, secondaryTypeId: 8 },
        ],
      },
    });
    const version = A.assertOkEnvelope(draftRes);
    assert.equal(version.stage, 'PROPOSITION');
    assert.equal(version.status, 'DRAFT');
    assert.equal(Number(version.versionNo), 1);
    const annotationVersionId = Number(version.annotationVersionId);
    assert.ok(annotationVersionId > 0);

    // E02：PENDING_ANNOTATION → PROPOSITION_ANNOTATING；任务投影 ANNOTATING
    const [tdDraft] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdDraft.doc_state, 'PROPOSITION_ANNOTATING');
    const [taskDraft] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskDraft.status, 'ANNOTATING');
    const [avRow] = await h.rows('SELECT status, stage, annotator_id FROM annotation_versions WHERE id = ?', [
      annotationVersionId,
    ]);
    assert.equal(avRow.stage, 'PROPOSITION');
    assert.equal(avRow.status, 'DRAFT');
    assert.equal(Number(avRow.annotator_id), ids.USERS.ANNOTATOR_A);
    const props = await h.rows(
      'SELECT start_index, end_index FROM propositions WHERE annotation_version_id = ? ORDER BY start_index',
      [annotationVersionId],
    );
    assert.deepEqual(
      props.map((p) => [Number(p.start_index), Number(p.end_index)]),
      [
        [4, 13],
        [14, 18],
      ],
      '命题区间按 UTF-16 码元 [start,end) 落库',
    );
    assert.equal(await h.count('idempotency_records'), 0, '草稿保存不写幂等表');
    await h.expectAuditDelta(auditDraft, 0, '命题草稿保存（标注类不写业务审计）');

    const auditFinalize = await h.auditMaxId();
    const finalizeRes = await h.request({
      method: 'POST',
      path: `/tasks/${taskId}/documents/${ids.MAIN.DOCUMENT_ID}/proposition-versions/finalize`,
      token: annotator,
      headers: { 'Idempotency-Key': 'K3' },
      body: { idempotencyKey: 'K3', baseVersion: Number(version.versionNo) },
    });
    const frozen = A.assertOkEnvelope(finalizeRes);
    assert.equal(frozen.status, 'FROZEN');

    const [tdFinal] = await h.rows('SELECT doc_state FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdFinal.doc_state, 'PENDING_PROPOSITION_ADJUDICATION');
    const [taskFinal] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskFinal.status, 'PENDING_PROPOSITION_ADJUDICATION');
    const [avFinal] = await h.rows('SELECT status, frozen_at FROM annotation_versions WHERE id = ?', [
      annotationVersionId,
    ]);
    assert.equal(avFinal.status, 'FROZEN');
    assert.ok(avFinal.frozen_at, 'FROZEN 版本应写 frozen_at');

    const idem = await h.rows('SELECT scope, scope_key, idem_key, request_hash FROM idempotency_records');
    assert.equal(idem.length, 1, 'finalize 应写 1 行幂等记录');
    assert.equal(idem[0].scope, 'PROPOSITION_FINALIZE');
    assert.equal(idem[0].scope_key, String(taskDocumentId));
    assert.equal(idem[0].idem_key, 'K3');
    assert.match(String(idem[0].request_hash), /^[0-9a-f]{64}$/);

    const finalizeAudits = await h.expectAuditDelta(auditFinalize, 1, 'PROPOSITION_FINALIZE 审计');
    A.assertAuditRow(
      finalizeAudits[0],
      A.expectedAuditOutcome({ endpointKey: 'proposition-versions:finalize', httpStatus: 200 }),
    );
  } finally {
    await h.cleanup();
  }
});

/**
 * E12 关系裁定提交（`ADOPT`/`AUTO_PASS` 不带 `valueJson.relation`）：终态关系应由 `adoptedVersionId`/候选集解析
 * （GAP-023 关闭依据；表 7-1 的 TC-UC12-02/03/09 即以 ADOPT/AUTO_PASS 写法构造条目）。
 * 本用例刻意不附 `valueJson.relation`，仅给 `targetKey` + `action` + `adoptedVersionId` + `reason`。
 */
test('E12 关系裁定提交：ADOPT/AUTO_PASS 无 valueJson.relation → 候选解析终态关系（3 条/7 端点含 1 嵌套）→ 200 ADJUDICATED + 审计 SUCCESS', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: '/tasks/88/documents/1/relation-adjudication/submit',
      token,
      headers: { 'Idempotency-Key': 'K-ADOPT-ONLY' },
      body: {
        idempotencyKey: 'K-ADOPT-ONLY',
        baseVersion: 1,
        basedOnVersionIds: [31, 32],
        expectedDocVersion: 8,
        declareNoRelation: false,
        items: [
          {
            itemType: 'RELATION',
            targetKey: 'S|p1|p2',
            action: 'ADOPT',
            adoptedVersionId: 31,
            reason: '核对一致，采纳版本31',
          },
          {
            itemType: 'RELATION',
            targetKey: 'A|p3|r1',
            action: 'ADOPT',
            adoptedVersionId: 31,
            reason: '核对一致，采纳版本31',
          },
          {
            itemType: 'RELATION',
            targetKey: 'J|p2|p4|p5',
            action: 'AUTO_PASS',
          },
        ],
      },
    });
    const vo = A.assertOkEnvelope(res);
    assert.equal(vo.docStatus, 'ADJUDICATED');
    assert.equal(Number(vo.relationCount), 3, 'ADOPT/AUTO_PASS 无 valueJson 也应解析出 3 条终态关系');
    assert.equal(vo.replayed, false);

    assert.equal(await h.count('unique_relation_sets'), 1, '唯一关系集 1 行');
    assert.equal(await h.count('unique_relations'), 3, 'unique_relations 应 3 行（S/A/J）');
    assert.equal(await h.count('unique_relation_endpoints'), 7, '端点应 7 行（S 2 + A 2 + J 3）');
    const rels = await h.rows('SELECT rel_code, type_code FROM unique_relations ORDER BY rel_code');
    assert.deepEqual(
      rels.map((r) => r.type_code),
      ['S', 'A', 'J'],
      '终态关系类型应按候选解析结果落库（S、A、J 各 1 条）',
    );
    const nested = await h.rows(
      'SELECT COUNT(*) AS c FROM unique_relation_endpoints WHERE child_unique_relation_id IS NOT NULL',
    );
    assert.equal(Number(nested[0].c), 1, 'A(p3,r1) 的嵌套端点应解析为 1 行 child_unique_relation_id 非空');

    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'ADJUDICATED');
    assert.equal(Number(td.version), 9, '终态 task_documents.version 应为 9（v8+1）');
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'ADJUDICATED');

    const audits = await h.expectAuditDelta(auditBase, 1, 'E12 关系裁定提交成功审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 200 }),
    );
  } finally {
    await h.cleanup();
  }
});

/* ==========================================================================
 * P3 追加（T7 剩余 L2 覆盖）：E09 / E11 / E15 / E04 / E05 与 9 态·11 态投影
 * ========================================================================== */

test('E11 关系裁定草稿首存（基线 A，PENDING_RELATION_ADJUDICATION）→ doc RELATION_ADJUDICATING（v7→v8）+ 草稿 DRAFT v1 + 审计 draft', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();

    const res = await h.request({
      method: 'PUT',
      path: '/tasks/88/documents/1/relation-adjudication/draft',
      token,
      body: {
        baseVersion: 0,
        basedOnVersionIds: [31, 32],
        expectedDocVersion: 7,
        items: [
          { itemType: 'RELATION', targetKey: 'S|p1|p2', action: 'ADOPT', adoptedVersionId: 31, reason: '核对一致，采纳版本31' },
          { itemType: 'RELATION', targetKey: 'A|p3|r1', action: 'ADOPT', adoptedVersionId: 31, reason: '核对一致，采纳版本31' },
          { itemType: 'RELATION', targetKey: 'J|p2|p4|p5', action: 'ADOPT', adoptedVersionId: 31, reason: '核对一致，采纳版本31' },
        ],
      },
    });
    const draft = A.assertOkEnvelope(res);
    assert.equal(draft.status, 'DRAFT');
    assert.equal(Number(draft.version), 1, '基线 A 无草稿 → 首存建 DRAFT v1');
    assert.equal(draft.docStatus, 'RELATION_ADJUDICATING', 'E11 后文书应进入 RELATION_ADJUDICATING');
    assert.equal(Number(draft.savedItems), 3);

    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(td.version), 8, 'E11 使 task_documents.version 7 → 8');
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(
      task.status,
      'PENDING_RELATION_ADJUDICATION',
      'RELATION_ADJUDICATING 的 9 态投影仍为 PENDING_RELATION_ADJUDICATION（表 5-1）',
    );
    const [adjRow] = await h.rows('SELECT stage, status, version, adjudicator_id FROM adjudications ORDER BY id LIMIT 1');
    assert.equal(adjRow.stage, 'RELATION');
    assert.equal(adjRow.status, 'DRAFT');
    assert.equal(Number(adjRow.version), 1);
    assert.equal(Number(adjRow.adjudicator_id), ids.USERS.ADJUDICATOR);
    const items = await h.rows('SELECT action, target_key FROM adjudication_items ORDER BY id');
    assert.equal(items.length, 3, '草稿项 3 行落库');

    const audits = await h.expectAuditDelta(auditBase, 1, 'E11 草稿保存审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:draft', httpStatus: 200 }),
    );
  } finally {
    await h.cleanup();
  }
});

test('E09/E15 关系标注草稿：首存触发 E09、续存触发 E15（doc 保持 RELATION_ANNOTATING，标注类不写业务审计）', async () => {
  await h.setup('A');
  try {
    // TC 专有参数化 SQL：把基线 A 置为「关系标注开始前」状态（去掉已有的关系版本/关系行，
    // 文书切 RELATION_ANNOTATING、活动唯一命题集仍为 #3）
    await h.applySql(
      'DELETE FROM relation_endpoints; DELETE FROM relations;' +
        "DELETE FROM annotation_versions WHERE stage = 'RELATION';" +
        "UPDATE task_documents SET doc_state = 'RELATION_ANNOTATING', active_unique_prop_set_id = 3, version = 8 WHERE id = 42;" +
        "UPDATE tasks SET status = 'RELATION_ANNOTATING' WHERE id = 88;",
    );

    const token = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const payload = {
      expectedDocVersion: 8,
      declareNoRelation: false,
      relations: [
        {
          typeCode: 'S',
          endpoints: [
            { kind: 'PROPOSITION', ref: 'p1' },
            { kind: 'PROPOSITION', ref: 'p2' },
          ],
        },
      ],
    };

    // 首存 → E09 RELATION_ANNOTATION_STARTED（新建 DRAFT v1）
    const audit1 = await h.auditMaxId();
    const first = await h.request({
      method: 'PUT',
      path: '/tasks/88/documents/1/relation-versions/current',
      token,
      body: { baseVersion: 0, ...payload },
    });
    const version1 = A.assertOkEnvelope(first);
    assert.equal(version1.stage, 'RELATION');
    assert.equal(version1.status, 'DRAFT');
    assert.equal(Number(version1.versionNo), 1);
    const versionId = Number(version1.annotationVersionId);
    const [td1] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td1.doc_state, 'RELATION_ANNOTATING', 'E09 后文书保持 RELATION_ANNOTATING');
    assert.equal(Number(td1.version), 8, 'E09 无状态变化 → 文书版本不变');
    const [task1] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task1.status, 'RELATION_ANNOTATING', '9 态投影应为 RELATION_ANNOTATING');
    const rels1 = await h.rows('SELECT type_code, dedup_key, status FROM relations WHERE annotation_version_id = ?', [versionId]);
    assert.deepEqual(
      rels1.map((r) => `${r.type_code}:${r.dedup_key}:${r.status}`),
      ['S:S|p1|p2:ACTIVE'],
      '关系行按 F3 校验后落库',
    );
    await h.expectAuditDelta(audit1, 0, '关系标注草稿（标注类不写业务审计）');

    // 续存 → E15 RELATION_DRAFT_SAVED（同版本 bumpDraft）
    const audit2 = await h.auditMaxId();
    const second = await h.request({
      method: 'PUT',
      path: '/tasks/88/documents/1/relation-versions/current',
      token,
      body: { baseVersion: 1, ...payload },
    });
    const version2 = A.assertOkEnvelope(second);
    assert.equal(Number(version2.annotationVersionId), versionId, '续存落在同一 DRAFT 版本行');
    assert.equal(version2.status, 'DRAFT');
    const [td2] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td2.doc_state, 'RELATION_ANNOTATING');
    assert.equal(Number(td2.version), 8, 'E15 无状态变化 → 文书版本不变');
    await h.expectAuditDelta(audit2, 0, '关系标注续存（标注类不写业务审计）');
  } finally {
    await h.cleanup();
  }
});

test('E04/E05 命题裁定：draft 首存 → PROPOSITION_ADJUDICATING；reopen-personal-finalization → PROP_ADJ_SUSPENDED（任务投影不变）', async () => {
  await h.setup('A');
  try {
    const creator = await h.loginAs(ids.USERS.CREATOR);
    const created = await h.request({
      method: 'POST',
      path: '/tasks',
      token: creator,
      body: { name: 'QA-E04E05 命题裁定与重开', documentIds: [ids.MAIN.DOCUMENT_ID] },
    });
    const task = A.assertOkEnvelope(created);
    const taskId = Number(task.id);
    const membersRes = await h.request({
      method: 'PUT',
      path: `/tasks/${taskId}/documents/${ids.MAIN.DOCUMENT_ID}/members`,
      token: creator,
      body: { annotatorIds: [ids.USERS.ANNOTATOR_A], adjudicatorId: ids.USERS.ADJUDICATOR },
    });
    const members = A.assertOkEnvelope(membersRes);
    const taskDocumentId = Number(members.taskDocumentId);
    await h.request({ method: 'POST', path: `/tasks/${taskId}/submit`, token: creator, body: {} });

    const base = `/tasks/${taskId}/documents/${ids.MAIN.DOCUMENT_ID}`;
    const annotator = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const draftRes = await h.request({
      method: 'PUT',
      path: `${base}/proposition-versions/current`,
      token: annotator,
      body: {
        baseVersion: 0,
        propositions: [
          { start: 4, end: 13, text: ids.LEGACY_TEXT.SLICE_EXPECTED, primaryTypeId: 2, secondaryTypeId: 8 },
        ],
      },
    });
    const version = A.assertOkEnvelope(draftRes);
    const versionId = Number(version.annotationVersionId);
    const finalizeRes = await h.request({
      method: 'POST',
      path: `${base}/proposition-versions/finalize`,
      token: annotator,
      headers: { 'Idempotency-Key': 'K-FZ1' },
      body: { idempotencyKey: 'K-FZ1', baseVersion: 1 },
    });
    A.assertOkEnvelope(finalizeRes);
    const [tdFrozen] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdFrozen.doc_state, 'PENDING_PROPOSITION_ADJUDICATION', '唯一标注人定版 → 待命题裁定');

    /* ---------- E04：命题裁定草稿首存 ---------- */
    const adjudicator = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditE04 = await h.auditMaxId();
    const propDraftRes = await h.request({
      method: 'PUT',
      path: `${base}/proposition-adjudication/draft`,
      token: adjudicator,
      body: { baseVersion: 0, basedOnVersionIds: [versionId], expectedDocVersion: Number(tdFrozen.version), items: [] },
    });
    const propDraft = A.assertOkEnvelope(propDraftRes);
    assert.equal(propDraft.status, 'DRAFT');
    assert.equal(Number(propDraft.version), 1);
    assert.equal(propDraft.docStatus, 'PROPOSITION_ADJUDICATING', 'E04 后文书进入 PROPOSITION_ADJUDICATING');
    const [tdE04] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdE04.doc_state, 'PROPOSITION_ADJUDICATING');
    assert.equal(Number(tdE04.version), Number(tdFrozen.version) + 1, 'E04 使文书版本 +1');
    const [taskE04] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskE04.status, 'PENDING_PROPOSITION_ADJUDICATION', 'PROPOSITION_ADJUDICATING 的 9 态投影');
    const auditsE04 = await h.expectAuditDelta(auditE04, 1, 'E04 命题裁定草稿审计');
    A.assertAuditRow(
      auditsE04[0],
      A.expectedAuditOutcome({ endpointKey: 'proposition-adjudication:draft', httpStatus: 200 }),
    );

    /* ---------- E05：重开个人定版 → PROP_ADJ_SUSPENDED ---------- */
    const auditE05 = await h.auditMaxId();
    const reopenRes = await h.request({
      method: 'POST',
      path: `${base}/proposition-adjudication/reopen-personal-finalization`,
      token: adjudicator,
      body: { annotatorId: ids.USERS.ANNOTATOR_A, reason: '标注人请求重开个人命题定版以补充遗漏的命题' },
    });
    const reopened = A.assertOkEnvelope(reopenRes);
    assert.equal(reopened.docStatus, 'PROP_ADJ_SUSPENDED', 'E05 后文书应为 PROP_ADJ_SUSPENDED');
    assert.equal(Number(reopened.annotatorId), ids.USERS.ANNOTATOR_A);

    const [tdE05] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdE05.doc_state, 'PROP_ADJ_SUSPENDED');
    assert.equal(Number(tdE05.version), Number(tdE04.version) + 1, 'E05 使文书版本 +1');
    const [taskE05] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(
      taskE05.status,
      'PENDING_PROPOSITION_ADJUDICATION',
      'PROP_ADJ_SUSPENDED 与 PROPOSITION_ADJUDICATING 同属 rank 2 → 任务态不变',
    );
    const versions = await h.rows(
      "SELECT id, status, version_no FROM annotation_versions WHERE task_document_id = ? AND stage = 'PROPOSITION' ORDER BY version_no",
      [taskDocumentId],
    );
    assert.deepEqual(
      versions.map((v) => `${v.version_no}:${v.status}`),
      ['1:SUPERSEDED', '2:DRAFT'],
      '重开：旧 FROZEN 置 SUPERSEDED，新建 DRAFT 版本（version_no+1）',
    );
    const [propAdj] = await h.rows(
      "SELECT status, version FROM adjudications WHERE task_document_id = ? AND stage = 'PROPOSITION'",
      [taskDocumentId],
    );
    assert.equal(propAdj.status, 'SUSPENDED', '挂起的命题裁定草稿应为 SUSPENDED');
    const auditsE05 = await h.expectAuditDelta(auditE05, 1, 'E05 重开审计');
    A.assertAuditRow(
      auditsE05[0],
      A.expectedAuditOutcome({ endpointKey: 'proposition-versions:reopen-personal-finalization', httpStatus: 200 }),
    );
    assert.equal(auditsE05[0].event_type, 'PROPOSITION_FINALIZE');
    assert.equal(auditsE05[0].action, 'proposition.adjudication.reopen');
    assert.equal(auditsE05[0].result, 'SUCCESS');

    // E05 → E06（PROPOSITION_FINALIZE_RELOCKED）的续链由下一个用例覆盖（GAP-024 修复后已可经 HTTP 重锁）。
    void versionId;
  } finally {
    await h.cleanup();
  }
});

/**
 * E06 `PROPOSITION_FINALIZE_RELOCKED` 回归（GAP-024 关闭依据）。
 *
 * 依据：设计表 5-2 DocEvent 清单（E05 重开 → 标注人重填 → E06 重锁回待命题裁定）、
 *      docs/specs/qa-verify.md §2.3/§2.4（HTTP + DB 双断言）、§2.5-C（`PROPOSITION_FINALIZE/proposition.finalize/SUCCESS`）。
 *
 * 步骤（GAP-024 修复口径）：
 *   ① E01 → E02/E03（唯一标注人 #11 定版 FROZEN）→ PENDING_PROPOSITION_ADJUDICATION；
 *   ② 裁定人 PUT 命题裁定草稿（E04）→ PROPOSITION_ADJUDICATING（草稿 v1）；
 *   ③ 裁定人 reopen-personal-finalization（E05）→ `PROP_ADJ_SUSPENDED`（旧 FROZEN → SUPERSEDED，新 DRAFT v2，
 *      命题裁定草稿 → SUSPENDED）；
 *   ④ 标注人在挂起态 `PUT proposition-versions/current` 保存草稿 → 200，**文书态保持 `PROP_ADJ_SUSPENDED`、
 *      文书 version 不变、不写业务审计**（不触发 E02）；
 *   ⑤ 标注人 `POST proposition-versions/finalize`（新 key K-RL1）→ 200 **`docStatus:'PENDING_PROPOSITION_ADJUDICATION'`**（E06：
 *      全员 FROZEN → 回到待命题裁定）、新版本 FROZEN、文书 version +1、任务投影 `PENDING_PROPOSITION_ADJUDICATION`、
 *      审计 `PROPOSITION_FINALIZE/proposition.finalize/SUCCESS` +1；
 *   ⑥ 同 key K-RL1 同 payload 重放 → 200 `replayed:true`（不新增审计/版本）；新 key K-RL2 再次 finalize → 409
 *      （最新版本已 FROZEN，不可重复定版）；
 *   ⑦ 裁定人 PUT 命题裁定草稿（`baseVersion` = 挂起草稿版本）→ 200 **SUSPENDED → DRAFT**（`status:'DRAFT'`，version +1，
 *      `docStatus:'PROPOSITION_ADJUDICATING'`（E04）），审计 `PROPOSITION_ADJUDICATION/proposition.adjudication.draft/SUCCESS`；
 *   ⑧ 裁定人 POST 命题裁定提交（E07）→ 200 `docStatus:'RELATION_ANNOTATING'`、`taskStatus:'RELATION_ANNOTATING'`、
 *      14 字段 `PropositionAdjudicationResultVO`；文书 `RELATION_ANNOTATING`、活动命题集指针 = 新 FORM 集、任务投影
 *      `RELATION_ANNOTATING`；审计 `PROPOSITION_ADJUDICATION/proposition.adjudication.submit/SUCCESS`。
 */
test('E06 重锁：E05 挂起 → 标注人挂起态保存草稿（态不变、无审计）→ finalize 回 PENDING_PROPOSITION_ADJUDICATION（重放 replayed:true / 新 key 409）→ 裁定人续存 SUSPENDED→DRAFT（E04）→ 提交（E07）RELATION_ANNOTATING', async () => {
  await h.setup('A');
  try {
    const creator = await h.loginAs(ids.USERS.CREATOR);
    const created = await h.request({
      method: 'POST',
      path: '/tasks',
      token: creator,
      body: { name: 'QA-E06 重锁回归', documentIds: [ids.MAIN.DOCUMENT_ID] },
    });
    const task = A.assertOkEnvelope(created);
    const taskId = Number(task.id);
    const membersRes = await h.request({
      method: 'PUT',
      path: `/tasks/${taskId}/documents/${ids.MAIN.DOCUMENT_ID}/members`,
      token: creator,
      body: { annotatorIds: [ids.USERS.ANNOTATOR_A], adjudicatorId: ids.USERS.ADJUDICATOR },
    });
    const members = A.assertOkEnvelope(membersRes);
    const taskDocumentId = Number(members.taskDocumentId);
    await h.request({ method: 'POST', path: `/tasks/${taskId}/submit`, token: creator, body: {} });

    const base = `/tasks/${taskId}/documents/${ids.MAIN.DOCUMENT_ID}`;
    const annotator = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const adjudicator = await h.loginAs(ids.USERS.ADJUDICATOR);

    /* ---------- ① E02/E03：唯一标注人定版 ---------- */
    const draft1 = await h.request({
      method: 'PUT',
      path: `${base}/proposition-versions/current`,
      token: annotator,
      body: {
        baseVersion: 0,
        propositions: [
          { start: 4, end: 13, text: ids.LEGACY_TEXT.SLICE_EXPECTED, primaryTypeId: 2, secondaryTypeId: 8 },
        ],
      },
    });
    const version1 = A.assertOkEnvelope(draft1);
    assert.equal(Number(version1.versionNo), 1);
    const finalize1 = await h.request({
      method: 'POST',
      path: `${base}/proposition-versions/finalize`,
      token: annotator,
      headers: { 'Idempotency-Key': 'K-FZ1' },
      body: { idempotencyKey: 'K-FZ1', baseVersion: 1 },
    });
    const frozen1 = A.assertOkEnvelope(finalize1);
    assert.equal(frozen1.status, 'FROZEN');
    assert.equal(frozen1.docStatus, 'PENDING_PROPOSITION_ADJUDICATION');
    const [tdAfterFinalize1] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdAfterFinalize1.doc_state, 'PENDING_PROPOSITION_ADJUDICATION');

    /* ---------- ② E04：命题裁定草稿首存 ---------- */
    const propDraft1 = await h.request({
      method: 'PUT',
      path: `${base}/proposition-adjudication/draft`,
      token: adjudicator,
      body: { baseVersion: 0, expectedDocVersion: Number(tdAfterFinalize1.version), items: [] },
    });
    const pd1 = A.assertOkEnvelope(propDraft1);
    assert.equal(pd1.status, 'DRAFT');
    assert.equal(Number(pd1.version), 1);
    assert.equal(pd1.docStatus, 'PROPOSITION_ADJUDICATING');

    /* ---------- ③ E05：重开个人定版 → PROP_ADJ_SUSPENDED ---------- */
    const reopenRes = await h.request({
      method: 'POST',
      path: `${base}/proposition-adjudication/reopen-personal-finalization`,
      token: adjudicator,
      body: { annotatorId: ids.USERS.ANNOTATOR_A, reason: '标注人请求重开个人命题定版以补充遗漏的命题' },
    });
    const reopened = A.assertOkEnvelope(reopenRes);
    assert.equal(reopened.docStatus, 'PROP_ADJ_SUSPENDED', 'E05 后文书应为 PROP_ADJ_SUSPENDED');
    assert.equal(Number(reopened.annotatorId), ids.USERS.ANNOTATOR_A);
    const newVersionId = Number(reopened.newPropositionVersionId);
    assert.ok(newVersionId > 0 && newVersionId !== Number(version1.annotationVersionId), '重开应新建 DRAFT 版本行');

    const [tdSuspended] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdSuspended.doc_state, 'PROP_ADJ_SUSPENDED');
    const suspendedDocVersion = Number(tdSuspended.version);
    const [propAdjSuspended] = await h.rows(
      "SELECT id, status, version FROM adjudications WHERE task_document_id = ? AND stage = 'PROPOSITION'",
      [taskDocumentId],
    );
    assert.equal(propAdjSuspended.status, 'SUSPENDED', 'E05 后命题裁定草稿应为 SUSPENDED');
    assert.equal(Number(propAdjSuspended.version), 2);

    /* ---------- ④ 标注人挂起态保存草稿：态不变、不写审计 ---------- */
    // 草稿乐观锁 `baseVersion` = 该 annotation_versions 行的 `version` 列（重开新建的 DRAFT 行为 1）
    const [draftRowBefore] = await h.rows('SELECT version, status FROM annotation_versions WHERE id = ?', [newVersionId]);
    assert.equal(draftRowBefore.status, 'DRAFT');
    assert.equal(Number(draftRowBefore.version), 1, '重开新建的 DRAFT 版本行 version 列应为 1');
    const auditDraft2 = await h.auditMaxId();
    const draft2 = await h.request({
      method: 'PUT',
      path: `${base}/proposition-versions/current`,
      token: annotator,
      body: {
        baseVersion: Number(draftRowBefore.version),
        expectedDocVersion: suspendedDocVersion,
        propositions: [
          { start: 4, end: 13, text: ids.LEGACY_TEXT.SLICE_EXPECTED, primaryTypeId: 2, secondaryTypeId: 8 },
          { start: 14, end: 18, text: '判决如下', primaryTypeId: 2, secondaryTypeId: 8 },
        ],
      },
    });
    const version2 = A.assertOkEnvelope(draft2);
    assert.equal(version2.stage, 'PROPOSITION');
    assert.equal(version2.status, 'DRAFT');
    assert.equal(Number(version2.versionNo), 2, '重开后的新版本版本号应为 2');
    assert.equal(Number(version2.annotationVersionId), newVersionId, '续存落在重开新建的 DRAFT 版本行');
    assert.equal(Number(version2.baseVersion), 2, 'DTO.baseVersion 暴露版本行乐观锁列（保存后为 2）');
    // 注：命题版本 DTO 不含 docStatus/docVersion → 文书态与版本以 DB 回查断言（下）

    const [tdAfterDraft2] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdAfterDraft2.doc_state, 'PROP_ADJ_SUSPENDED');
    assert.equal(Number(tdAfterDraft2.version), suspendedDocVersion);
    const [taskAfterDraft2] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskAfterDraft2.status, 'PENDING_PROPOSITION_ADJUDICATION', '任务投影仍为 PENDING_PROPOSITION_ADJUDICATION');
    const props = await h.rows(
      'SELECT start_index, end_index FROM propositions WHERE annotation_version_id = ? ORDER BY start_index',
      [newVersionId],
    );
    assert.deepEqual(
      props.map((p) => [Number(p.start_index), Number(p.end_index)]),
      [
        [4, 13],
        [14, 18],
      ],
      '草稿命题应按 UTF-16 码元落库',
    );
    await h.expectAuditDelta(auditDraft2, 0, '④ 挂起态保存命题草稿（标注类不写业务审计）');

    /* ---------- ⑤ E06：finalize → 回 PENDING_PROPOSITION_ADJUDICATION ---------- */
    // 草稿保存后该版本行 `version` 列 +1；finalize 的 `baseVersion` 取该值
    const [draftRowAfterSave] = await h.rows('SELECT version FROM annotation_versions WHERE id = ?', [newVersionId]);
    assert.equal(Number(draftRowAfterSave.version), 2, '草稿保存后版本行 version 列应为 2（乐观锁 +1）');
    const finalizeBody = {
      idempotencyKey: 'K-RL1',
      baseVersion: Number(draftRowAfterSave.version),
      expectedDocVersion: suspendedDocVersion,
    };
    const auditE06 = await h.auditMaxId();
    const finalize2 = await h.request({
      method: 'POST',
      path: `${base}/proposition-versions/finalize`,
      token: annotator,
      headers: { 'Idempotency-Key': 'K-RL1' },
      body: finalizeBody,
    });
    const relocked = A.assertOkEnvelope(finalize2);
    assert.equal(relocked.status, 'FROZEN', '重锁后新版本应 FROZEN');
    assert.equal(
      relocked.docStatus,
      'PENDING_PROPOSITION_ADJUDICATION',
      'E06：全员 FROZEN → 文书回到 PENDING_PROPOSITION_ADJUDICATION',
    );
    assert.equal(Number(relocked.docVersion), suspendedDocVersion + 1, 'E06 使文书版本 +1');
    assert.equal(relocked.replayed, false, '首次重锁 replayed 应为 false');

    const [tdAfterE06] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdAfterE06.doc_state, 'PENDING_PROPOSITION_ADJUDICATION');
    assert.equal(Number(tdAfterE06.version), suspendedDocVersion + 1);
    const [taskAfterE06] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskAfterE06.status, 'PENDING_PROPOSITION_ADJUDICATION', '任务 9 态投影应为 PENDING_PROPOSITION_ADJUDICATION');
    const versions = await h.rows(
      "SELECT id, status, version_no FROM annotation_versions WHERE task_document_id = ? AND stage = 'PROPOSITION' ORDER BY version_no",
      [taskDocumentId],
    );
    assert.deepEqual(
      versions.map((v) => `${v.version_no}:${v.status}`),
      ['1:SUPERSEDED', '2:FROZEN'],
      '重开后新版本定版为 FROZEN，旧版本保持 SUPERSEDED',
    );

    const auditsE06 = await h.expectAuditDelta(auditE06, 1, '⑤ E06 重锁审计');
    A.assertAuditRow(
      auditsE06[0],
      A.expectedAuditOutcome({ endpointKey: 'proposition-versions:finalize', httpStatus: 200 }),
    );
    assert.equal(auditsE06[0].event_type, 'PROPOSITION_FINALIZE');
    assert.equal(auditsE06[0].action, 'proposition.finalize');
    assert.equal(auditsE06[0].result, 'SUCCESS');
    assert.equal(Number(auditsE06[0].operator_id), ids.USERS.ANNOTATOR_A);

    /* ---------- ⑥ 幂等重放 + 新 key 拒绝 ---------- */
    const auditReplay = await h.auditMaxId();
    const replay = await h.request({
      method: 'POST',
      path: `${base}/proposition-versions/finalize`,
      token: annotator,
      headers: { 'Idempotency-Key': 'K-RL1' },
      body: finalizeBody,
    });
    const replayed = A.assertOkEnvelope(replay);
    assert.equal(replayed.replayed, true, '同 key 同 payload 重放应 replayed:true');
    assert.equal(replayed.status, 'FROZEN');
    assert.equal(replayed.docStatus, 'PENDING_PROPOSITION_ADJUDICATION');
    await h.expectAuditDelta(auditReplay, 0, '⑥ 幂等重放不新增审计');
    const [tdAfterReplay] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(Number(tdAfterReplay.version), suspendedDocVersion + 1, '重放不推进文书版本');

    const auditNewKey = await h.auditMaxId();
    const again = await h.request({
      method: 'POST',
      path: `${base}/proposition-versions/finalize`,
      token: annotator,
      headers: { 'Idempotency-Key': 'K-RL2' },
      body: { idempotencyKey: 'K-RL2', baseVersion: 3, expectedDocVersion: suspendedDocVersion + 1 },
    });
    A.assertErrorEnvelope(again, { status: 409, bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED' });
    const auditsNewKey = await h.expectAuditDelta(auditNewKey, 1, '⑥ 新 key 重复 finalize 409 审计');
    assert.equal(auditsNewKey[0].event_type, 'PROPOSITION_FINALIZE');
    assert.equal(auditsNewKey[0].result, 'DENIED', '非 CONFLICT_PENDING_ITEMS 的 409 → 业务事件 DENIED（B1 口径）');
    const [tdAfterNewKey] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdAfterNewKey.doc_state, 'PENDING_PROPOSITION_ADJUDICATION');
    assert.equal(Number(tdAfterNewKey.version), suspendedDocVersion + 1, '409 不推进文书版本');

    /* ---------- ⑦ 裁定人续存草稿：SUSPENDED → DRAFT（E04） ---------- */
    const candidateKey = adj.propositionTargetKey({ text: ids.LEGACY_TEXT.SLICE_EXPECTED, start: 4, end: 13 });
    const candidateKey2 = adj.propositionTargetKey({ text: '判决如下', start: 14, end: 18 });
    const finalItems = [
      { itemType: 'PROPOSITION', targetKey: candidateKey, action: 'ADOPT', adoptedVersionId: newVersionId, reason: '重开后按新版本采纳该命题' },
      { itemType: 'PROPOSITION', targetKey: candidateKey2, action: 'ADOPT', adoptedVersionId: newVersionId, reason: '重开后按新版本采纳该命题' },
    ];
    const auditResume = await h.auditMaxId();
    const draftResume = await h.request({
      method: 'PUT',
      path: `${base}/proposition-adjudication/draft`,
      token: adjudicator,
      body: {
        baseVersion: Number(propAdjSuspended.version),
        basedOnVersionIds: [newVersionId],
        expectedDocVersion: suspendedDocVersion + 1,
        items: finalItems,
      },
    });
    const resumed = A.assertOkEnvelope(draftResume);
    assert.equal(resumed.status, 'DRAFT', 'E06 后裁定人续存草稿：SUSPENDED → DRAFT');
    assert.equal(Number(resumed.version), Number(propAdjSuspended.version) + 1, '续存使草稿版本 +1');
    assert.equal(resumed.docStatus, 'PROPOSITION_ADJUDICATING', 'E04：PENDING_PROPOSITION_ADJUDICATION → PROPOSITION_ADJUDICATING');
    assert.equal(Number(resumed.savedItems), 2);
    const [propAdjResumed] = await h.rows(
      'SELECT status, version, based_on_version_ids FROM adjudications WHERE id = ?',
      [Number(propAdjSuspended.id)],
    );
    assert.equal(propAdjResumed.status, 'DRAFT', '命题裁定行应回到 DRAFT');
    const basedOn = typeof propAdjResumed.based_on_version_ids === 'string'
      ? JSON.parse(propAdjResumed.based_on_version_ids)
      : propAdjResumed.based_on_version_ids;
    assert.deepEqual((basedOn || []).map(Number), [newVersionId], 'based_on_version_ids 应刷新为新的 FROZEN 版本');
    const [tdAfterResume] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdAfterResume.doc_state, 'PROPOSITION_ADJUDICATING');
    assert.equal(Number(tdAfterResume.version), suspendedDocVersion + 2, 'E04 使文书版本再 +1');
    const auditsResume = await h.expectAuditDelta(auditResume, 1, '⑦ 续存草稿审计');
    A.assertAuditRow(
      auditsResume[0],
      A.expectedAuditOutcome({ endpointKey: 'proposition-adjudication:draft', httpStatus: 200 }),
    );

    /* ---------- ⑧ E07 提交 → RELATION_ANNOTATING ---------- */
    const auditSubmit = await h.auditMaxId();
    const submitRes = await h.request({
      method: 'POST',
      path: `${base}/proposition-adjudication/submit`,
      token: adjudicator,
      headers: { 'Idempotency-Key': 'K-RL-SUB' },
      body: {
        idempotencyKey: 'K-RL-SUB',
        baseVersion: Number(resumed.version),
        basedOnVersionIds: [newVersionId],
        expectedDocVersion: suspendedDocVersion + 2,
        items: finalItems,
      },
    });
    const vo = A.assertOkEnvelope(submitRes);
    A.assertPropositionAdjudicationResultVO(vo, {
      revisionNo: 1,
      propositionCount: 2,
      docStatus: 'RELATION_ANNOTATING',
      replayed: false,
    });
    assert.equal(vo.taskStatus, 'RELATION_ANNOTATING', '任务 9 态投影应为 RELATION_ANNOTATING');
    assert.equal(Number(vo.mappingCount), 2, '2 条个人命题各 1 行映射');
    assert.equal(Number(vo.mappingPendingCount), 0, '无 REJECT → 无 PENDING_REMAP');

    const newSetId = Number(vo.uniquePropositionSetId);
    const [setRow] = await h.rows(
      'SELECT status, revision_no, based_on_version_ids FROM unique_proposition_sets WHERE id = ?',
      [newSetId],
    );
    assert.equal(setRow.status, 'FORMED');
    assert.equal(Number(setRow.revision_no), 1);
    const setBasedOn = typeof setRow.based_on_version_ids === 'string'
      ? JSON.parse(setRow.based_on_version_ids)
      : setRow.based_on_version_ids;
    assert.deepEqual((setBasedOn || []).map(Number), [newVersionId], '命题集 based_on_version_ids 应为重锁后的 FROZEN 版本');
    assert.equal(await h.count('unique_propositions', 'unique_proposition_set_id = ?', [newSetId]), 2);

    const [tdAfterE07] = await h.rows('SELECT doc_state, version, active_unique_prop_set_id FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdAfterE07.doc_state, 'RELATION_ANNOTATING');
    assert.equal(Number(tdAfterE07.version), suspendedDocVersion + 3, 'E07 使文书版本再 +1');
    assert.equal(Number(tdAfterE07.active_unique_prop_set_id), newSetId, '活动命题集指针 = 新 FORM 集');
    const [taskAfterE07] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskAfterE07.status, 'RELATION_ANNOTATING', '任务投影 RELATION_ANNOTATING');

    const auditsSubmit = await h.expectAuditDelta(auditSubmit, 1, '⑧ 命题裁定提交审计');
    A.assertAuditRow(
      auditsSubmit[0],
      A.expectedAuditOutcome({ endpointKey: 'proposition-adjudication:submit', httpStatus: 200 }),
    );
    assert.equal(auditsSubmit[0].event_type, 'PROPOSITION_ADJUDICATION');
    assert.equal(auditsSubmit[0].action, 'proposition.adjudication.submit');
    assert.equal(auditsSubmit[0].result, 'SUCCESS');
  } finally {
    await h.cleanup();
  }
});

test('9 态/11 态投影（多文书任务 #89）：ADJUDICATED + RELATION_ADJUDICATING → 取最落后阶段 PENDING_RELATION_ADJUDICATION', async () => {
  await h.setup('C');
  try {
    const states = await h.rows('SELECT id, task_id, doc_state FROM task_documents WHERE task_id = 89 ORDER BY id');
    assert.deepEqual(
      states.map((s) => `${s.id}:${s.doc_state}`),
      ['43:ADJUDICATED', '44:RELATION_ADJUDICATING'],
      'C 基线任务 #89 两份文书：已裁定 + 待关系裁定中',
    );
    const [task89] = await h.rows('SELECT status FROM tasks WHERE id = 89');
    assert.equal(
      task89.status,
      'PENDING_RELATION_ADJUDICATION',
      '表 5-1 投影：按阶段序取未终止文书中最落后阶段（RELATION_ADJUDICATING rank 4 > ADJUDICATED rank 5）',
    );

    const token = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const res = await h.request({ method: 'GET', path: '/tasks/89', token });
    const dto = A.assertOkEnvelope(res);
    assert.equal(dto.status, 'PENDING_RELATION_ADJUDICATION');
    assert.equal(dto.taskDocuments.length, 2, 'TaskDTO.taskDocuments 应列出两份文书');
    assert.deepEqual(
      dto.taskDocuments.map((d) => `${d.taskDocumentId}:${d.docState}`),
      ['43:ADJUDICATED', '44:RELATION_ADJUDICATING'],
      'TaskDocumentItem.docState 应逐份投影',
    );
    const byId = new Map(dto.taskDocuments.map((d) => [Number(d.taskDocumentId), d]));
    assert.equal(Number(byId.get(43).docVersion), 9, 'td#43 版本号 9');
    assert.equal(Number(byId.get(44).docVersion), 1, 'td#44 版本号 1');
    assert.equal(Number(byId.get(43).activeUniqueRelSetId), 704, 'td#43 活动唯一关系集 #704');
    assert.equal(byId.get(44).activeUniqueRelSetId, null, 'td#44 尚无活动唯一关系集');
  } finally {
    await h.cleanup();
  }
});
