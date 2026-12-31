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
 * 未覆盖（E04/E05/E06/E07/E08/E09/E13/E15）在 tests/GAPS.md GAP-015 如实登记（不计通过）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../helpers/case');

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
