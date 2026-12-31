'use strict';

/**
 * tests/integration/permission.test.js —— L2 集成：账号级权限 / 文书成员权限 / 独立性 / 成员替换守卫
 * （qa-verify 所有；只经 HTTP + SQL 断言，不 require server/modules/**、server/routes/**）
 *
 * 依据：docs/specs/qa-verify.md §2.4、§2.5-A/B/C、§3 L2 行、docs/plans/qa-verify.md T7；
 *      docs/decisions/decided-baseline.md §4（账号级权限：users.roles 含 creator/admin；不按 tasks.created_by 逐任务校验）；
 *      docs/specs/backend-modules.md §2.1、§2.2(a)/(b)、§3.4、§3.6（审计映射）。
 *
 * 覆盖：
 *   - POST /tasks 账号级 assertCanCreateTask（creator/admin 通过；annotator 403 FORBIDDEN_NOT_CREATOR）；
 *   - PUT /tasks/:taskId 账号级 assertCanManageTask（admin 非 tasks.created_by 也通过；annotator 403 先于状态 409）；
 *   - PUT …/members：非 creator 403、兼任 403 FORBIDDEN_INDEPENDENCE、角色不符 422 VALIDATION_ACTION_NOT_ALLOWED、
 *     正常替换 200（members 行 + task_documents.version+1 + member.update 审计）、状态守卫 409、拥有 FROZEN/SUBMITTED
 *     数据成员被移除 409 CONFLICT_OWNER_LOCKED；
 *   - GET /tasks/:taskId/documents/:documentId 非成员 403 FORBIDDEN_NOT_MEMBER。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../helpers/case');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

before(() => h.start());
after(() => h.stop());

async function createDraftTask(token, name) {
  const res = await h.request({
    method: 'POST',
    path: '/tasks',
    token,
    body: { name, documentIds: [ids.MAIN.DOCUMENT_ID] },
  });
  const task = A.assertOkEnvelope(res);
  return { taskId: Number(task.id), task };
}

test('账号级权限：annotator 调 POST /tasks → 403 FORBIDDEN_NOT_CREATOR（data{reason,conflictRole}）+ ACCESS_DENIED 审计', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const auditBase = await h.auditMaxId();
    const res = await h.request({ method: 'POST', path: '/tasks', token, body: { name: 'QA 越权创建任务' } });

    const data = A.assertErrorEnvelope(res, { status: 403, bizCode: 'FORBIDDEN_NOT_CREATOR' });
    A.assertDataIncludes(data, { reason: 'NOT_CREATOR', conflictRole: null });
    assert.equal(await h.count('tasks'), 1, '403 不得新增任务');
    const audits = await h.expectAuditDelta(auditBase, 1, 'ACCESS_DENIED 审计');
    A.assertAuditRow(audits[0], { eventType: 'ACCESS_DENIED', action: 'access.denied', result: 'DENIED' });
    assert.equal(Number(audits[0].operator_id), ids.USERS.ANNOTATOR_A);
  } finally {
    await h.cleanup();
  }
});

test('账号级权限：creator（#8）调 POST /tasks → 200 DRAFT（不按 tasks.created_by 逐任务校验归属）', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const auditBase = await h.auditMaxId();
    const { task } = await createDraftTask(token, 'QA creator 创建任务');
    assert.equal(task.status, 'DRAFT');
    const [row] = await h.rows('SELECT id, status, created_by FROM tasks ORDER BY id DESC LIMIT 1');
    assert.equal(row.status, 'DRAFT');
    assert.equal(Number(row.created_by), ids.USERS.CREATOR);
    await h.expectAuditDelta(auditBase, 0, '任务创建不写业务审计');
  } finally {
    await h.cleanup();
  }
});

test('账号级权限：admin（非 tasks.created_by）PUT /tasks/88 命中状态守卫 409 而非 403', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAdmin();
    const res = await h.request({ method: 'PUT', path: '/tasks/88', token, body: { name: 'QA 改名' } });
    A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED' });
    const [task] = await h.rows('SELECT name, status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'PENDING_RELATION_ADJUDICATION');
    assert.ok(String(task.name).includes('夹具任务88'), '非 DRAFT 任务名称不得被修改');
  } finally {
    await h.cleanup();
  }
});

test('权限预检先于状态守卫：annotator PUT /tasks/88 → 403 FORBIDDEN_NOT_CREATOR（不是 409）', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const auditBase = await h.auditMaxId();
    const res = await h.request({ method: 'PUT', path: '/tasks/88', token, body: { name: 'QA 越权改名' } });
    const data = A.assertErrorEnvelope(res, { status: 403, bizCode: 'FORBIDDEN_NOT_CREATOR' });
    A.assertDataIncludes(data, { reason: 'NOT_CREATOR', conflictRole: null });
    const [task] = await h.rows('SELECT name FROM tasks WHERE id = 88');
    assert.ok(String(task.name).includes('夹具任务88'));
    const audits = await h.expectAuditDelta(auditBase, 1, 'ACCESS_DENIED 审计');
    A.assertAuditRow(audits[0], { eventType: 'ACCESS_DENIED', action: 'access.denied', result: 'DENIED' });
  } finally {
    await h.cleanup();
  }
});

test('PUT members：非 creator/admin（annotator）→ 403 FORBIDDEN_NOT_CREATOR，无业务写入', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'PUT',
      path: '/tasks/88/documents/1/members',
      token,
      body: { annotatorIds: [ids.USERS.ANNOTATOR_A], adjudicatorId: ids.USERS.ADJUDICATOR },
    });
    const data = A.assertErrorEnvelope(res, { status: 403, bizCode: 'FORBIDDEN_NOT_CREATOR' });
    A.assertDataIncludes(data, { reason: 'NOT_CREATOR', conflictRole: null });
    assert.equal(await h.count('task_document_members', 'task_document_id = 42'), 3);
    assert.equal(await h.count('task_document_members', 'user_id = ?', [ids.USERS.NON_MEMBER_ADJUDICATOR]), 0);
    const audits = await h.expectAuditDelta(auditBase, 1, 'ACCESS_DENIED 审计');
    A.assertAuditRow(audits[0], { eventType: 'ACCESS_DENIED', result: 'DENIED' });
  } finally {
    await h.cleanup();
  }
});

test('PUT members：同一 userId 兼任标注与裁定 → 403 FORBIDDEN_INDEPENDENCE（data{userId, conflictRole:ANNOTATOR}）', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const { taskId } = await createDraftTask(token, 'QA 兼任校验任务');
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'PUT',
      path: `/tasks/${taskId}/documents/${ids.MAIN.DOCUMENT_ID}/members`,
      token,
      body: { annotatorIds: [ids.USERS.ANNOTATOR_A], adjudicatorId: ids.USERS.ANNOTATOR_A },
    });
    const data = A.assertErrorEnvelope(res, { status: 403, bizCode: 'FORBIDDEN_INDEPENDENCE' });
    A.assertDataIncludes(data, { userId: ids.USERS.ANNOTATOR_A, conflictRole: 'ANNOTATOR' });
    assert.equal(await h.count('task_document_members', 'task_document_id IN (SELECT id FROM task_documents WHERE task_id = ?)', [taskId]), 0);
    const audits = await h.expectAuditDelta(auditBase, 1, 'ACCESS_DENIED 审计');
    A.assertAuditRow(audits[0], { eventType: 'ACCESS_DENIED', action: 'access.denied', result: 'DENIED' });
  } finally {
    await h.cleanup();
  }
});

test('PUT members：目标用户不具备对应角色（adjudicatorId 用 annotator 账号）→ 422 VALIDATION_ACTION_NOT_ALLOWED', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const { taskId } = await createDraftTask(token, 'QA 角色不符任务');
    const res = await h.request({
      method: 'PUT',
      path: `/tasks/${taskId}/documents/${ids.MAIN.DOCUMENT_ID}/members`,
      token,
      body: { annotatorIds: [ids.USERS.ANNOTATOR_B], adjudicatorId: ids.USERS.ANNOTATOR_A },
    });
    const data = A.assertErrorEnvelope(res, { status: 422, bizCode: 'VALIDATION_ACTION_NOT_ALLOWED' });
    assert.ok(data && typeof data === 'object');
    assert.equal(Number(data.userId), ids.USERS.ANNOTATOR_A);
    assert.ok('requiredRole' in data, 'data 应含 requiredRole（backend spec §2.2(b)）');
    assert.equal(await h.count('task_document_members', 'task_document_id IN (SELECT id FROM task_documents WHERE task_id = ?)', [taskId]), 0);
  } finally {
    await h.cleanup();
  }
});

test('PUT members 正向：替换成员 → 200、members 行与 td.version+1、审计 MEMBER_PERMISSION/member.update SUCCESS', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const { taskId } = await createDraftTask(token, 'QA 成员替换任务');
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'PUT',
      path: `/tasks/${taskId}/documents/${ids.MAIN.DOCUMENT_ID}/members`,
      token,
      body: { annotatorIds: [ids.USERS.ANNOTATOR_A, ids.USERS.ANNOTATOR_B], adjudicatorId: ids.USERS.ADJUDICATOR },
    });
    const data = A.assertOkEnvelope(res);
    const taskDocumentId = Number(data.taskDocumentId);
    assert.equal(Number(data.documentId), ids.MAIN.DOCUMENT_ID);
    assert.equal(data.docState, 'PENDING_ANNOTATION');
    assert.equal(Number(data.members.adjudicator.userId), ids.USERS.ADJUDICATOR);
    assert.deepEqual(
      data.members.annotators.map((u) => Number(u.userId)),
      [ids.USERS.ANNOTATOR_A, ids.USERS.ANNOTATOR_B],
    );
    assert.deepEqual(data.removedUserIds, []);
    assert.deepEqual(data.cleanedDraftVersionIds, []);

    const rows = await h.rows(
      'SELECT user_id, member_role FROM task_document_members WHERE task_document_id = ? ORDER BY user_id',
      [taskDocumentId],
    );
    assert.deepEqual(
      rows.map((r) => `${r.user_id}:${r.member_role}`),
      [
        `${ids.USERS.ANNOTATOR_A}:ANNOTATOR`,
        `${ids.USERS.ANNOTATOR_B}:ANNOTATOR`,
        `${ids.USERS.ADJUDICATOR}:ADJUDICATOR`,
      ],
    );
    const [td] = await h.rows('SELECT version FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(Number(td.version), 2, '成员变更应使 task_documents.version+1');
    const audits = await h.expectAuditDelta(auditBase, 1, 'member.update 审计');
    A.assertAuditRow(audits[0], A.expectedAuditOutcome({ endpointKey: 'members:update', httpStatus: 200 }));
    assert.equal(audits[0].entity_type, 'task_document');
    assert.equal(Number(audits[0].entity_id), taskDocumentId);
  } finally {
    await h.cleanup();
  }
});

test('PUT members 状态守卫：doc_state=RELATION_ADJUDICATING → 409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED', async () => {
  await h.setup('Aprime');
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'PUT',
      path: '/tasks/88/documents/1/members',
      token,
      body: { annotatorIds: [ids.USERS.ANNOTATOR_A], adjudicatorId: ids.USERS.ADJUDICATOR },
    });
    A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED' });
    assert.equal(await h.count('task_document_members', 'task_document_id = 42'), 3);
    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(td.version), 8);
    const audits = await h.expectAuditDelta(auditBase, 1, 'MEMBER_PERMISSION 409 审计');
    A.assertAuditRow(audits[0], { eventType: 'MEMBER_PERMISSION', result: 'DENIED' });
  } finally {
    await h.cleanup();
  }
});

test('PUT members：移除拥有 FROZEN/SUBMITTED 数据的成员 → 409 CONFLICT_OWNER_LOCKED（data{userId,taskDocumentId,versionIds}）', async () => {
  await h.setup('Aprime');
  try {
    // 允许状态（PENDING_PROPOSITION_ADJUDICATION）下 #11 拥有 #30(FROZEN)/#31(SUBMITTED) → 不可移除
    await h.applySql(
      "UPDATE task_documents SET doc_state = 'PENDING_PROPOSITION_ADJUDICATION' WHERE id = 42;" +
        "UPDATE tasks SET status = 'PENDING_PROPOSITION_ADJUDICATION' WHERE id = 88;",
    );
    const token = await h.loginAs(ids.USERS.CREATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'PUT',
      path: '/tasks/88/documents/1/members',
      token,
      body: { annotatorIds: [ids.USERS.ANNOTATOR_B], adjudicatorId: ids.USERS.ADJUDICATOR },
    });
    const data = A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_OWNER_LOCKED' });
    assert.equal(Number(data.userId), ids.USERS.ANNOTATOR_A);
    assert.equal(Number(data.taskDocumentId), ids.MAIN.TASK_DOCUMENT_ID);
    assert.ok(Array.isArray(data.versionIds), 'data.versionIds 应为数组');
    const versionIds = data.versionIds.map(Number).sort((a, b) => a - b);
    assert.deepEqual(versionIds, [30, 31], '应列出 #11 在本文书的 FROZEN/SUBMITTED 版本 #30/#31');

    assert.equal(await h.count('task_document_members', 'task_document_id = 42'), 3, '成员行不得被删除');
    const audits = await h.expectAuditDelta(auditBase, 1, 'MEMBER_PERMISSION 409 审计');
    A.assertAuditRow(audits[0], { eventType: 'MEMBER_PERMISSION', result: 'DENIED' });
  } finally {
    await h.cleanup();
  }
});

test('GET /tasks/:taskId/documents/:documentId：非成员（#99）→ 403 FORBIDDEN_NOT_MEMBER + ACCESS_DENIED 审计', async () => {
  await h.setup('Aprime');
  try {
    const token = await h.loginAs(ids.USERS.NON_MEMBER_ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({ method: 'GET', path: '/tasks/88/documents/1', token });
    const data = A.assertErrorEnvelope(res, { status: 403, bizCode: 'FORBIDDEN_NOT_MEMBER' });
    A.assertDataIncludes(data, { reason: 'NOT_MEMBER', conflictRole: null });
    const audits = await h.expectAuditDelta(auditBase, 1, 'ACCESS_DENIED 审计');
    A.assertAuditRow(audits[0], { eventType: 'ACCESS_DENIED', action: 'access.denied', result: 'DENIED' });
  } finally {
    await h.cleanup();
  }
});
