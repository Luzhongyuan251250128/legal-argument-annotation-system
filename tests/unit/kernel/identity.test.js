'use strict';

/**
 * tests/unit/kernel/identity.test.js —— T7 kernel/identity（7 方法、两层权限、inTx 策略、端口计数）
 * 依据：docs/specs/kernel-domain.md §3.3、§5；KD-Q1 §1.3；KD-Q3 §3.3 F；B2 已裁决。
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { createPermissionService, ACCESS_ACTIONS, ACCESS_REASONS } = require('../../../server/kernel/identity');
const { DomainError } = require('../../../server/kernel/http');

const USERS = {
  1: { id: 1, roles: ['creator', 'adjudicator'], status: 1, can_export: 0 },
  2: { id: 2, roles: ['annotator'], status: 1, can_export: 0 },
  3: { id: 3, roles: ['admin'], status: 1, can_export: 0 },
  4: { id: 4, roles: ['adjudicator'], status: 1, can_export: 1 },
  5: { id: 5, roles: '["adjudicator","annotator"]', status: 1, can_export: 0 }, // roles 为 JSON 字符串
  6: { id: 6, roles: 'not-json', status: 1, can_export: 0 }, // 解析失败按 []
  7: { id: 7, roles: ['adjudicator'], status: 0, can_export: 0 }, // 账号禁用
};

function createFakePool() {
  const queries = [];
  return {
    queries,
    pool: {
      async query(sql, params) {
        queries.push({ sql, params });
        const rows = Object.prototype.hasOwnProperty.call(USERS, params[0]) ? [USERS[params[0]]] : [];
        return [rows, []];
      },
    },
  };
}

const ALLOWED_DECISION = {
  allowed: true,
  reason: null,
  conflictRole: null,
  docState: 'PROPOSITION_ANNOTATING',
  docVersion: 7,
  taskStatus: 'IN_PROGRESS',
  roundNo: 2,
};

function createFakePort(options = {}) {
  const calls = { resolveTaskDocumentId: [], check: [] };
  const taskDocumentId = options.taskDocumentId === undefined ? 500 : options.taskDocumentId;
  const decision = options.decision === undefined ? ALLOWED_DECISION : options.decision;
  return {
    calls,
    port: {
      async resolveTaskDocumentId(taskId, documentId) {
        calls.resolveTaskDocumentId.push([taskId, documentId]);
        return typeof taskDocumentId === 'function' ? taskDocumentId(taskId, documentId) : taskDocumentId;
      },
      async check(userId, tdId, action) {
        calls.check.push([userId, tdId, action]);
        return typeof decision === 'function' ? decision(userId, tdId, action) : decision;
      },
    },
  };
}

function setup(options = {}) {
  const { pool, queries } = createFakePool();
  const { port, calls } = createFakePort(options);
  const service = createPermissionService({ pool, taskAccessPort: port });
  return { service, pool, queries, port, calls };
}

const adjudicateInput = (over = {}) => ({ userId: 1, taskId: 9, documentId: 11, stage: 'PROPOSITION', ...over });

// ---------------------------------------------------------------------------
// 常量与构造
// ---------------------------------------------------------------------------

test('ACCESS_ACTIONS（8 值）/ ACCESS_REASONS（5 值）冻结且顺序固定', () => {
  assert.equal(Object.isFrozen(ACCESS_ACTIONS), true);
  assert.deepEqual(ACCESS_ACTIONS.slice(), [
    'OPEN',
    'SAVE_DRAFT',
    'SUBMIT',
    'REVISE_PROPOSITION_SET',
    'ANNOTATE',
    'MANAGE',
    'EXPORT',
    'VIEW',
  ]);
  assert.equal(Object.isFrozen(ACCESS_REASONS), true);
  assert.deepEqual(ACCESS_REASONS.slice(), ['NOT_MEMBER', 'NOT_ADJUDICATOR', 'NOT_ANNOTATOR', 'INDEPENDENCE', 'NOT_CREATOR']);
});

test('createPermissionService: 缺 pool.query 或缺 taskAccessPort → TypeError', () => {
  assert.throws(() => createPermissionService(), TypeError);
  assert.throws(() => createPermissionService({ pool: {}, taskAccessPort: {} }), TypeError);
  assert.throws(() => createPermissionService({ pool: createFakePool().pool }), TypeError);
  const { port } = createFakePort();
  assert.throws(() => createPermissionService({ pool: {}, taskAccessPort: port }), TypeError);
});

// ---------------------------------------------------------------------------
// assertCanAdjudicate
// ---------------------------------------------------------------------------

test('assertCanAdjudicate: 成功 → PermissionGrant 9 字段；缺省 action=OPEN；端口入参正确', async () => {
  const { service, calls, queries } = setup();
  const grant = await service.assertCanAdjudicate(adjudicateInput());

  assert.equal(grant.ok, true);
  assert.equal(grant.code, 0);
  assert.equal(grant.bizCode, 'OK');
  assert.deepEqual(Object.keys(grant.data).sort(), [
    'docState',
    'docVersion',
    'documentId',
    'role',
    'roundNo',
    'taskDocumentId',
    'taskId',
    'taskStatus',
    'userId',
  ]);
  assert.deepEqual(grant.data, {
    userId: 1,
    taskId: 9,
    documentId: 11,
    taskDocumentId: 500,
    role: 'ADJUDICATOR',
    docState: 'PROPOSITION_ANNOTATING',
    docVersion: 7,
    taskStatus: 'IN_PROGRESS',
    roundNo: 2,
  });

  assert.deepEqual(calls.resolveTaskDocumentId, [[9, 11]]);
  assert.deepEqual(calls.check, [[1, 500, 'OPEN']]);
  // kernel 只读 users 表
  assert.equal(queries.length, 1);
  assert.match(queries[0].sql, /^SELECT id, roles, status, can_export FROM users WHERE id = \? LIMIT 1$/);
  assert.deepEqual(queries[0].params, [1]);
});

test('assertCanAdjudicate: 显式 action/stage 透传（stage 仅校验枚举，action 传端口）', async () => {
  const { service, calls } = setup();
  const grant = await service.assertCanAdjudicate(adjudicateInput({ action: 'SUBMIT', stage: 'RELATION' }));
  assert.equal(grant.ok, true);
  assert.deepEqual(calls.check, [[1, 500, 'SUBMIT']]);
});

test('assertCanAdjudicate: 401 AUTH_REQUIRED / ACCOUNT_DISABLED（不调用端口）', async () => {
  {
    const { service, calls } = setup();
    const result = await service.assertCanAdjudicate(adjudicateInput({ userId: 999 }));
    assert.equal(result.ok, false);
    assert.equal(result.httpStatus, 401);
    assert.equal(result.code, 401);
    assert.equal(result.bizCode, 'AUTH_REQUIRED');
    assert.equal(result.data, null);
    assert.deepEqual(calls.resolveTaskDocumentId, []);
    assert.deepEqual(calls.check, []);
  }
  {
    const { service } = setup();
    const result = await service.assertCanAdjudicate(adjudicateInput({ userId: 7 }));
    assert.equal(result.bizCode, 'ACCOUNT_DISABLED');
    assert.equal(result.httpStatus, 401);
  }
});

test('assertCanAdjudicate: 404 NOT_FOUND_TASK_DOCUMENT（resolveTaskDocumentId 返回 null）', async () => {
  const { service, calls } = setup({ taskDocumentId: null });
  const result = await service.assertCanAdjudicate(adjudicateInput());
  assert.equal(result.ok, false);
  assert.equal(result.httpStatus, 404);
  assert.equal(result.bizCode, 'NOT_FOUND_TASK_DOCUMENT');
  assert.equal(result.data, null);
  assert.deepEqual(calls.check, []); // 404 先于 check
});

test('assertCanAdjudicate: 403 三分支次序与 data（NOT_MEMBER → NOT_ADJUDICATOR → INDEPENDENCE）', async () => {
  const denied = (reason, conflictRole = null) => ({ ...ALLOWED_DECISION, allowed: false, reason, conflictRole });

  {
    const { service } = setup({ decision: denied('NOT_MEMBER') });
    const result = await service.assertCanAdjudicate(adjudicateInput());
    assert.equal(result.httpStatus, 403);
    assert.equal(result.bizCode, 'FORBIDDEN_NOT_MEMBER');
    assert.deepEqual(result.data, { reason: 'NOT_MEMBER', conflictRole: null });
  }
  {
    const { service } = setup({ decision: denied('NOT_ADJUDICATOR') });
    const result = await service.assertCanAdjudicate(adjudicateInput());
    assert.equal(result.bizCode, 'FORBIDDEN_NOT_ADJUDICATOR');
    assert.deepEqual(result.data, { reason: 'NOT_ADJUDICATOR', conflictRole: null });
  }
  {
    const { service } = setup({ decision: denied('INDEPENDENCE', 'ANNOTATOR') });
    const result = await service.assertCanAdjudicate(adjudicateInput());
    assert.equal(result.bizCode, 'FORBIDDEN_INDEPENDENCE');
    assert.deepEqual(result.data, { reason: 'INDEPENDENCE', conflictRole: 'ANNOTATOR' });
  }
  {
    // 其他/缺失 reason → 兜底 FORBIDDEN_NOT_ADJUDICATOR
    const { service } = setup({ decision: denied(null) });
    const result = await service.assertCanAdjudicate(adjudicateInput());
    assert.equal(result.bizCode, 'FORBIDDEN_NOT_ADJUDICATOR');
    assert.deepEqual(result.data, { reason: 'NOT_ADJUDICATOR', conflictRole: null });
  }
});

test('assertCanAdjudicate: 端口通过但 users.roles 缺 adjudicator → 403 FORBIDDEN_NOT_ADJUDICATOR', async () => {
  const { service, calls } = setup();
  const result = await service.assertCanAdjudicate(adjudicateInput({ userId: 2 })); // 仅 annotator
  assert.equal(result.ok, false);
  assert.equal(result.bizCode, 'FORBIDDEN_NOT_ADJUDICATOR');
  assert.deepEqual(result.data, { reason: 'NOT_ADJUDICATOR', conflictRole: null });
  assert.equal(calls.check.length, 1); // 非成员仍先报 NOT_MEMBER：端口确实先被调用

  // roles 为 JSON 字符串亦可
  const stringRoles = await service.assertCanAdjudicate(adjudicateInput({ userId: 5 }));
  assert.equal(stringRoles.ok, true);

  // roles 解析失败按 []
  const badRoles = await service.assertCanAdjudicate(adjudicateInput({ userId: 6 }));
  assert.equal(badRoles.bizCode, 'FORBIDDEN_NOT_ADJUDICATOR');
});

test('assertCanAdjudicate: inTx:true 失败抛 DomainError；缺省 resolve 失败信封', async () => {
  const { service } = setup({ decision: { ...ALLOWED_DECISION, allowed: false, reason: 'NOT_MEMBER' } });

  const resolved = await service.assertCanAdjudicate(adjudicateInput());
  assert.equal(resolved.ok, false);
  assert.equal(resolved.bizCode, 'FORBIDDEN_NOT_MEMBER');

  await assert.rejects(
    () => service.assertCanAdjudicate(adjudicateInput({ inTx: true })),
    (err) => {
      assert.ok(err instanceof DomainError);
      assert.equal(err.status, 403);
      assert.equal(err.bizCode, 'FORBIDDEN_NOT_MEMBER');
      assert.deepEqual(err.data, { reason: 'NOT_MEMBER', conflictRole: null });
      return true;
    }
  );

  // 401 / 404 同样遵守 inTx 策略
  await assert.rejects(
    () => service.assertCanAdjudicate(adjudicateInput({ userId: 999, inTx: true })),
    (err) => err instanceof DomainError && err.bizCode === 'AUTH_REQUIRED'
  );
  const { service: nullDoc } = setup({ taskDocumentId: null });
  await assert.rejects(
    () => nullDoc.assertCanAdjudicate(adjudicateInput({ inTx: true })),
    (err) => err instanceof DomainError && err.status === 404 && err.bizCode === 'NOT_FOUND_TASK_DOCUMENT'
  );
});

test('assertCanAdjudicate: 非法 stage / action → TypeError（编程错误，不走 422）', async () => {
  const { service } = setup();
  await assert.rejects(() => service.assertCanAdjudicate(adjudicateInput({ stage: 'F4' })), TypeError);
  await assert.rejects(() => service.assertCanAdjudicate(adjudicateInput({ stage: undefined })), TypeError);
  await assert.rejects(() => service.assertCanAdjudicate(adjudicateInput({ action: 'ANNOTATE' })), TypeError);
  await assert.rejects(() => service.assertCanAdjudicate(adjudicateInput({ action: 'MANAGE' })), TypeError);
});

// ---------------------------------------------------------------------------
// assertCanAnnotate
// ---------------------------------------------------------------------------

test('assertCanAnnotate: 成功 AnnotatorGrant 9 字段；缺省 action=ANNOTATE', async () => {
  const { service, calls } = setup();
  const grant = await service.assertCanAnnotate({ userId: 2, taskId: 9, documentId: 11 });
  assert.equal(grant.ok, true);
  assert.deepEqual(grant.data, {
    userId: 2,
    taskId: 9,
    documentId: 11,
    taskDocumentId: 500,
    role: 'ANNOTATOR',
    docState: 'PROPOSITION_ANNOTATING',
    docVersion: 7,
    taskStatus: 'IN_PROGRESS',
    roundNo: 2,
  });
  assert.equal(Object.keys(grant.data).length, 9);
  assert.deepEqual(calls.check, [[2, 500, 'ANNOTATE']]);

  // 显式 action 透传
  await service.assertCanAnnotate({ userId: 2, taskId: 9, documentId: 11, action: 'SUBMIT' });
  assert.deepEqual(calls.check[1], [2, 500, 'SUBMIT']);
});

test('assertCanAnnotate: 403 分支（NOT_MEMBER / NOT_ANNOTATOR / INDEPENDENCE / roles 缺 annotator）', async () => {
  const denied = (reason, conflictRole = null) => ({ ...ALLOWED_DECISION, allowed: false, reason, conflictRole });

  {
    const { service } = setup({ decision: denied('NOT_MEMBER') });
    const result = await service.assertCanAnnotate({ userId: 2, taskId: 9, documentId: 11 });
    assert.equal(result.bizCode, 'FORBIDDEN_NOT_MEMBER');
    assert.deepEqual(result.data, { reason: 'NOT_MEMBER', conflictRole: null });
  }
  {
    const { service } = setup({ decision: denied('NOT_ANNOTATOR') });
    const result = await service.assertCanAnnotate({ userId: 2, taskId: 9, documentId: 11 });
    assert.equal(result.bizCode, 'FORBIDDEN_NOT_ANNOTATOR');
    assert.deepEqual(result.data, { reason: 'NOT_ANNOTATOR', conflictRole: null });
  }
  {
    const { service } = setup({ decision: denied('INDEPENDENCE', 'ANNOTATOR') });
    const result = await service.assertCanAnnotate({ userId: 2, taskId: 9, documentId: 11 });
    assert.equal(result.bizCode, 'FORBIDDEN_INDEPENDENCE');
    assert.deepEqual(result.data, { reason: 'INDEPENDENCE', conflictRole: 'ANNOTATOR' });
  }
  {
    // 端口通过但 users.roles 缺 annotator（userId 1 为 creator+adjudicator）
    const { service } = setup();
    const result = await service.assertCanAnnotate({ userId: 1, taskId: 9, documentId: 11 });
    assert.equal(result.bizCode, 'FORBIDDEN_NOT_ANNOTATOR');
    assert.deepEqual(result.data, { reason: 'NOT_ANNOTATOR', conflictRole: null });
  }
  {
    const { service } = setup({ decision: denied('NOT_ANNOTATOR') });
    await assert.rejects(
      () => service.assertCanAnnotate({ userId: 2, taskId: 9, documentId: 11, inTx: true }),
      (err) => err instanceof DomainError && err.status === 403 && err.bizCode === 'FORBIDDEN_NOT_ANNOTATOR'
    );
  }
});

test('assertCanAnnotate: 非法 action → TypeError', async () => {
  const { service } = setup();
  await assert.rejects(() => service.assertCanAnnotate({ userId: 2, taskId: 9, documentId: 11, action: 'ANNOTATE_X' }), TypeError);
});

// ---------------------------------------------------------------------------
// assertTaskMember
// ---------------------------------------------------------------------------

test('assertTaskMember: 成功 TaskMemberGrant 8 字段（action 缺省 VIEW）；拒绝一律 FORBIDDEN_NOT_MEMBER', async () => {
  const { service, calls } = setup();
  const grant = await service.assertTaskMember({ userId: 2, taskId: 9, documentId: 11 });
  assert.equal(grant.ok, true);
  assert.deepEqual(Object.keys(grant.data).sort(), [
    'docState',
    'docVersion',
    'documentId',
    'roundNo',
    'taskDocumentId',
    'taskId',
    'taskStatus',
    'userId',
  ]);
  assert.equal(Object.keys(grant.data).length, 8);
  assert.equal('role' in grant.data, false);
  assert.deepEqual(grant.data, {
    userId: 2,
    taskId: 9,
    documentId: 11,
    taskDocumentId: 500,
    docState: 'PROPOSITION_ANNOTATING',
    docVersion: 7,
    taskStatus: 'IN_PROGRESS',
    roundNo: 2,
  });
  assert.deepEqual(calls.check, [[2, 500, 'VIEW']]);

  // 拒绝：data.reason = decision.reason ?? 'NOT_MEMBER'
  {
    const { service: deniedService } = setup({ decision: { ...ALLOWED_DECISION, allowed: false, reason: 'NOT_MEMBER' } });
    const result = await deniedService.assertTaskMember({ userId: 2, taskId: 9, documentId: 11 });
    assert.equal(result.bizCode, 'FORBIDDEN_NOT_MEMBER');
    assert.deepEqual(result.data, { reason: 'NOT_MEMBER', conflictRole: null });
  }
  {
    const { service: noReason } = setup({ decision: { ...ALLOWED_DECISION, allowed: false, reason: null } });
    const result = await noReason.assertTaskMember({ userId: 2, taskId: 9, documentId: 11 });
    assert.equal(result.bizCode, 'FORBIDDEN_NOT_MEMBER');
    assert.equal(result.data.reason, 'NOT_MEMBER');
  }

  // 401 / 404
  const { service: missingUser } = setup();
  assert.equal((await missingUser.assertTaskMember({ userId: 999, taskId: 9, documentId: 11 })).bizCode, 'AUTH_REQUIRED');
  const { service: noDoc } = setup({ taskDocumentId: null });
  assert.equal((await noDoc.assertTaskMember({ userId: 2, taskId: 9, documentId: 11 })).bizCode, 'NOT_FOUND_TASK_DOCUMENT');

  // 非法 action（仅 VIEW 允许）
  await assert.rejects(() => service.assertTaskMember({ userId: 2, taskId: 9, documentId: 11, action: 'OPEN' }), TypeError);
});

// ---------------------------------------------------------------------------
// 账号级方法
// ---------------------------------------------------------------------------

test('assertCanCreateTask / assertCanManageTask: roles 含 creator 或 admin 通过；否则 403 FORBIDDEN_NOT_CREATOR', async () => {
  const { service, calls } = setup();

  assert.deepEqual((await service.assertCanCreateTask({ userId: 1 })).data, { userId: 1 }); // creator
  assert.deepEqual((await service.assertCanCreateTask({ userId: 3 })).data, { userId: 3 }); // admin
  assert.deepEqual((await service.assertCanManageTask({ userId: 1, taskId: 9 })).data, { userId: 1, taskId: 9 });
  assert.deepEqual((await service.assertCanManageTask({ userId: 3, taskId: 9 })).data, { userId: 3, taskId: 9 });

  const deniedCreate = await service.assertCanCreateTask({ userId: 2 }); // 仅 annotator
  assert.equal(deniedCreate.ok, false);
  assert.equal(deniedCreate.httpStatus, 403);
  assert.equal(deniedCreate.bizCode, 'FORBIDDEN_NOT_CREATOR');
  assert.deepEqual(deniedCreate.data, { reason: 'NOT_CREATOR', conflictRole: null });

  const deniedManage = await service.assertCanManageTask({ userId: 2, taskId: 9 });
  assert.equal(deniedManage.bizCode, 'FORBIDDEN_NOT_CREATOR');
  assert.deepEqual(deniedManage.data, { reason: 'NOT_CREATOR', conflictRole: null });

  assert.equal((await service.assertCanCreateTask({ userId: 999 })).bizCode, 'AUTH_REQUIRED');
  assert.equal((await service.assertCanManageTask({ userId: 7, taskId: 9 })).bizCode, 'ACCOUNT_DISABLED');
  await assert.rejects(
    () => service.assertCanManageTask({ userId: 2, taskId: 9, inTx: true }),
    (err) => err instanceof DomainError && err.bizCode === 'FORBIDDEN_NOT_CREATOR'
  );

  // 账号级方法不触碰 taskAccessPort
  assert.deepEqual(calls.resolveTaskDocumentId, []);
  assert.deepEqual(calls.check, []);
});

test('assertCanExport: 账号级（can_export=1 或 creator；admin 无豁免）→ 否则 403 FORBIDDEN_CANNOT_EXPORT', async () => {
  const { service, calls } = setup();

  // can_export = 1
  assert.deepEqual((await service.assertCanExport({ userId: 4, taskId: 9 })).data, { userId: 4, taskId: 9 });
  // creator
  assert.deepEqual((await service.assertCanExport({ userId: 1, taskId: 9 })).data, { userId: 1, taskId: 9 });
  // admin 且 can_export=0 且无 creator → 拒绝（无豁免）
  const adminDenied = await service.assertCanExport({ userId: 3, taskId: 9 });
  assert.equal(adminDenied.ok, false);
  assert.equal(adminDenied.httpStatus, 403);
  assert.equal(adminDenied.bizCode, 'FORBIDDEN_CANNOT_EXPORT');
  assert.deepEqual(adminDenied.data, { reason: 'NOT_CREATOR', conflictRole: null });
  // annotator 且 can_export=0 → 拒绝
  assert.equal((await service.assertCanExport({ userId: 2, taskId: 9 })).bizCode, 'FORBIDDEN_CANNOT_EXPORT');
  // 401
  assert.equal((await service.assertCanExport({ userId: 999, taskId: 9 })).bizCode, 'AUTH_REQUIRED');
  assert.equal((await service.assertCanExport({ userId: 7, taskId: 9 })).bizCode, 'ACCOUNT_DISABLED');
  // inTx
  await assert.rejects(
    () => service.assertCanExport({ userId: 3, taskId: 9, inTx: true }),
    (err) => err instanceof DomainError && err.status === 403 && err.bizCode === 'FORBIDDEN_CANNOT_EXPORT'
  );

  assert.deepEqual(calls.resolveTaskDocumentId, []);
  assert.deepEqual(calls.check, []);
});

test('assertGuideAdmin: 仅 admin 通过；否则 403 FORBIDDEN_NOT_GUIDE_ADMIN', async () => {
  const { service, calls } = setup();
  assert.deepEqual((await service.assertGuideAdmin({ userId: 3 })).data, { userId: 3 });

  const creatorDenied = await service.assertGuideAdmin({ userId: 1 });
  assert.equal(creatorDenied.ok, false);
  assert.equal(creatorDenied.httpStatus, 403);
  assert.equal(creatorDenied.bizCode, 'FORBIDDEN_NOT_GUIDE_ADMIN');
  assert.deepEqual(creatorDenied.data, { reason: null, conflictRole: null });

  assert.equal((await service.assertGuideAdmin({ userId: 999 })).bizCode, 'AUTH_REQUIRED');
  await assert.rejects(
    () => service.assertGuideAdmin({ userId: 1, inTx: true }),
    (err) => err instanceof DomainError && err.bizCode === 'FORBIDDEN_NOT_GUIDE_ADMIN'
  );
  assert.deepEqual(calls.resolveTaskDocumentId, []);
  assert.deepEqual(calls.check, []);
});

test('kernel 不直读业务表：所有 SQL 仅查 users，数据级判定全部经 TaskAccessPort', async () => {
  const { service, queries, calls } = setup();
  await service.assertCanAdjudicate(adjudicateInput());
  await service.assertCanAnnotate({ userId: 2, taskId: 9, documentId: 11 });
  await service.assertTaskMember({ userId: 2, taskId: 9, documentId: 11 });
  await service.assertCanManageTask({ userId: 1, taskId: 9 });
  await service.assertCanCreateTask({ userId: 1 });
  await service.assertCanExport({ userId: 4, taskId: 9 });
  await service.assertGuideAdmin({ userId: 3 });

  assert.equal(queries.length, 7);
  for (const q of queries) {
    assert.match(q.sql, /FROM users WHERE id = \? LIMIT 1$/);
    for (const forbidden of ['tasks', 'task_documents', 'task_document_members']) {
      assert.equal(q.sql.includes(forbidden), false, `SQL 不应触达 ${forbidden}: ${q.sql}`);
    }
  }
  // 数据级方法与端口调用一一对应
  assert.equal(calls.resolveTaskDocumentId.length, 3);
  assert.equal(calls.check.length, 3);
});
