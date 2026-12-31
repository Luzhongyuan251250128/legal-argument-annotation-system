'use strict';

/**
 * tests/integration/audit.test.js —— L2 集成：审计 10 事件 / 4 result 映射单点与落库字段
 * （qa-verify 所有；只经 HTTP + SQL 断言，不 require server/modules/**、server/routes/**）
 *
 * 依据：docs/specs/qa-verify.md §2.5-C（审计事件与 action，BE-Q4 4.6 唯一口径；映射集中 helpers/assert.js）、
 *      §2.4.2（审计行按 (event_type, action, result) 映射核对增量）、§3 L2 行；
 *      docs/specs/backend-modules.md §3.6（端点 → 审计事件映射）、§3.5（admin 审计改造）。
 *
 * 覆盖（P2 可执行部分）：
 *   - 映射表自检（10 event_type / 4 result / 各状态码规则的唯一出口）；
 *   - ACCESS_DENIED（403）落库字段（event_type/action/result/operator_id/trace_id 与响应 traceId 一致）；
 *   - GUIDELINE / guideline.import SUCCESS（POST /guides）与 422 失败（缺 `parsed.versionNo`，GAP-020 冻结）；
 *   - MEMBER_PERMISSION / user.can-export.grant SUCCESS（PUT /admin/users/:id/can-export）；
 *   - 只读 GET 不写业务审计。
 * 未覆盖：EXPORT/RESULT_VIEW（P3 导出）、RELATION_ADJUDICATION/SUCCESS 与 EXPERT_BACKFILL（P3 T10）、
 *   PROPOSITION_ADJUDICATION（TC-UC11-10 待 P2 后半）→ tests/GAPS.md GAP-015/GAP-013。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../helpers/case');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

before(() => h.start());
after(() => h.stop());

test('审计映射单点自检：10 个 event_type / 4 个 result / BE-Q4 4.6 统一规则', () => {
  assert.equal(A.AUDIT_EVENT_TYPES.length, 10, 'event_type 枚举应为 9 类业务事件 + ACCESS_DENIED');
  assert.deepEqual(A.AUDIT_RESULTS.slice(), ['SUCCESS', 'FAILED', 'DENIED', 'REJECTED']);

  // 401/403 → ACCESS_DENIED / access.denied / DENIED（任何端点）
  assert.deepEqual(A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 401 }), {
    eventType: 'ACCESS_DENIED',
    action: 'access.denied',
    result: 'DENIED',
  });
  assert.deepEqual(A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 403 }), {
    eventType: 'ACCESS_DENIED',
    action: 'access.denied',
    result: 'DENIED',
  });
  // 409 CONFLICT_PENDING_ITEMS → 业务事件 / REJECTED，action 精确为 relation.adjudication.rejected（唯一失败的定名 action）
  assert.deepEqual(
    A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 409, bizCode: 'CONFLICT_PENDING_ITEMS' }),
    { eventType: 'RELATION_ADJUDICATION', action: 'relation.adjudication.rejected', result: 'REJECTED' },
  );
  // 其余 409 → 业务事件 / DENIED（QA-Q2 5：其余失败只断 event_type + result，不断 action）
  assert.deepEqual(
    A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 409, bizCode: 'CONFLICT_STATE_DOCUMENT_LOCKED' }),
    { eventType: 'RELATION_ADJUDICATION', action: null, result: 'DENIED' },
  );
  // 422/500 → 业务事件 / FAILED
  assert.deepEqual(
    A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 422, bizCode: 'VALIDATION_DIAGRAM_INCONSISTENT' }),
    { eventType: 'RELATION_ADJUDICATION', action: null, result: 'FAILED' },
  );
  assert.deepEqual(A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 500 }), {
    eventType: 'RELATION_ADJUDICATION',
    action: null,
    result: 'FAILED',
  });
  // 成功 → SUCCESS + 端点 action
  assert.deepEqual(A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 200 }), {
    eventType: 'RELATION_ADJUDICATION',
    action: 'relation.adjudication.submit',
    result: 'SUCCESS',
  });
  // 标注类：除 401/403 外不写业务审计
  assert.deepEqual(A.expectedAuditOutcome({ endpointKey: 'relation-versions:submit', httpStatus: 200 }), {
    eventType: null,
    action: null,
    result: null,
  });
  assert.deepEqual(A.expectedAuditOutcome({ endpointKey: 'relation-versions:submit', httpStatus: 409 }), {
    eventType: null,
    action: null,
    result: null,
  });
  assert.deepEqual(A.expectedAuditOutcome({ endpointKey: 'relation-versions:submit', httpStatus: 403 }), {
    eventType: 'ACCESS_DENIED',
    action: 'access.denied',
    result: 'DENIED',
  });

  // AUDIT_MAP 必须覆盖 9 类业务事件（ACCESS_DENIED 走 401/403 统一规则）
  const covered = new Set(Object.values(A.AUDIT_MAP).map((entry) => entry.eventType).filter(Boolean));
  for (const eventType of A.AUDIT_EVENT_TYPES) {
    if (eventType === 'ACCESS_DENIED') continue;
    assert.ok(covered.has(eventType), `AUDIT_MAP 缺少业务事件 ${eventType} 的端点映射`);
  }
});

test('ACCESS_DENIED 落库：403 响应 traceId == audit_logs.trace_id，operator_id/action/result 正确', async () => {
  await h.setup('Aprime');
  try {
    const token = await h.loginAs(ids.USERS.NON_MEMBER_ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'GET',
      path: '/tasks/88/documents/1/relation-adjudication/workspace',
      token,
    });
    A.assertErrorEnvelope(res, { status: 403, bizCode: 'FORBIDDEN_NOT_MEMBER' });

    const audits = await h.expectAuditDelta(auditBase, 1, 'ACCESS_DENIED 审计');
    const row = audits[0];
    A.assertAuditRow(row, { eventType: 'ACCESS_DENIED', action: 'access.denied', result: 'DENIED' });
    assert.equal(Number(row.operator_id), ids.USERS.NON_MEMBER_ADJUDICATOR);
    assert.equal(row.trace_id, res.body.traceId, 'audit_logs.trace_id 应等于响应信封 traceId');
    assert.match(String(row.trace_id), A.TRACE_ID_PATTERN);
  } finally {
    await h.cleanup();
  }
});

test('GUIDELINE / guideline.import：admin 创建指南版本 → 审计 SUCCESS 且行落新 audit_logs 列', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAdmin();
    const auditBase = await h.auditMaxId();
    // GAP-020 已冻结：`POST /guides` 要求 `parsed.versionNo` 必填（parsed 至少含 versionNo），正向见下条
    const res = await h.request({
      method: 'POST',
      path: '/guides',
      token,
      body: {
        fileName: 'qa-guide-v1.3.pdf',
        sourceHash: 'a'.repeat(64),
        parsed: { versionNo: 'v1.3', elementTypes: [], relationTypes: [] },
      },
    });
    const data = A.assertOkEnvelope(res);
    assert.equal(data.status, 'PENDING_CONFIRM');
    assert.ok(Number(data.id) > 0);

    const audits = await h.expectAuditDelta(auditBase, 1, 'GUIDELINE/guideline.import 审计');
    A.assertAuditRow(audits[0], {
      eventType: 'GUIDELINE',
      action: 'guideline.import',
      result: 'SUCCESS',
    });
    assert.equal(audits[0].trace_id, res.body.traceId);
  } finally {
    await h.cleanup();
  }
});

test('GAP-020 冻结：POST /guides 缺 parsed.versionNo → 422 VALIDATION_REQUIRED_FIELD_MISSING（field=parsed.versionNo）+ 审计 FAILED、不建版本行', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAdmin();
    const versionsBefore = await h.count('guideline_versions');
    const auditBase = await h.auditMaxId();
    // 两种缺失形态：① 整个 parsed 缺失；② parsed 存在但无 versionNo
    for (const body of [
      { fileName: 'qa-guide-no-version.pdf', sourceHash: 'b'.repeat(64) },
      {
        fileName: 'qa-guide-no-version.pdf',
        sourceHash: 'b'.repeat(64),
        parsed: { elementTypes: [], relationTypes: [] },
      },
    ]) {
      const res = await h.request({ method: 'POST', path: '/guides', token, body });
      const data = A.assertErrorEnvelope(res, {
        status: 422,
        bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
      });
      assert.ok(data && Array.isArray(data.issues) && data.issues.length >= 1, 'data.issues 应为非空数组');
      assert.equal(data.issues[0].field, 'parsed.versionNo', 'issues[0].field 应为 parsed.versionNo');
      assert.equal(data.issues[0].bizCode, 'VALIDATION_REQUIRED_FIELD_MISSING');
    }
    assert.equal(await h.count('guideline_versions'), versionsBefore, '422 不得新增 guideline_versions 行');
    // §2.5-C：422 → 业务事件 + FAILED（指南写端点属审计端点），两次请求各 1 行
    const audits = await h.expectAuditDelta(auditBase, 2, 'GUIDELINE 422 审计');
    for (const row of audits) {
      A.assertAuditRow(row, { eventType: 'GUIDELINE', action: 'guideline.import', result: 'FAILED' });
    }
  } finally {
    await h.cleanup();
  }
});

test('MEMBER_PERMISSION / user.can-export.grant：PUT /admin/users/:id/can-export {grant:true} → users.can_export=1 + 审计 SUCCESS', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAdmin();
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'PUT',
      path: `/admin/users/${ids.USERS.ANNOTATOR_A}/can-export`,
      token,
      body: { grant: true },
    });
    assert.equal(
      res.status,
      200,
      `PUT /admin/users/:id/can-export 应返回 200，实际 ${res.status} body=${JSON.stringify(res.body).slice(0, 200)}`,
    );
    const [user] = await h.rows('SELECT can_export FROM users WHERE id = ?', [ids.USERS.ANNOTATOR_A]);
    assert.equal(Number(user.can_export), 1, 'users.can_export 应写为 1');

    const audits = await h.expectAuditDelta(auditBase, 1, 'user.can-export.grant 审计');
    A.assertAuditRow(audits[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'user.can-export.grant',
      result: 'SUCCESS',
    });
  } finally {
    await h.cleanup();
  }
});

test('只读 GET（GET /tasks、GET /tasks/88、GET /tasks/88/documents/1）不写业务审计', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const auditBase = await h.auditMaxId();
    const list = await h.request({ method: 'GET', path: '/tasks', token });
    A.assertOkEnvelope(list);
    const detail = await h.request({ method: 'GET', path: '/tasks/88', token });
    A.assertOkEnvelope(detail);
    const doc = await h.request({ method: 'GET', path: '/tasks/88/documents/1', token });
    A.assertOkEnvelope(doc);
    await h.expectAuditDelta(auditBase, 0, '只读 GET 不写业务审计');
  } finally {
    await h.cleanup();
  }
});
