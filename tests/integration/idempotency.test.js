'use strict';

/**
 * tests/integration/idempotency.test.js —— L2 集成：Idempotency-Key 规程 / 幂等重放 / 异 hash / 次序守卫
 * （qa-verify 所有；只经 HTTP + SQL 断言，不 require server/modules/**、server/routes/**）
 *
 * 依据：docs/specs/qa-verify.md §2.5-E（幂等 7 scope、key 1–64 字符非空白、requestHash 64 hex、
 *      find 先于状态/版本守卫）、§2.4.3（校验次序：认证→权限预检→幂等键格式→事务/锁→权限复检→幂等 find→
 *      状态/版本→…）、§3「并发」行、docs/plans/qa-verify.md T7；
 *      docs/decisions/decided-baseline.md §5（幂等/事务/scopeKey）；设计文档 §6.1、I-4（伪代码 6-1）。
 *
 * 断言目标：
 *   - 缺失 / 超长（65）/ 纯空白 Idempotency-Key → 422 VALIDATION_IDEMPOTENCY_KEY_REQUIRED {field:'idempotencyKey'}；
 *   - 403 权限预检先于幂等键 422；失败整体回滚不写 idempotency_records；
 *   - 同 key 同 hash → 200 replayed:true 且 data 除 replayed 外逐字段相同、不新增业务行/审计；
 *   - 同 key 异 hash → 409 CONFLICT_IDEMPOTENCY_KEY_REUSED；
 *   - 已裁定后新 key → 409 CONFLICT_STATE_DOCUMENT_LOCKED（幂等 find 先于状态守卫，但新 key 未命中后走状态守卫）。
 *
 * 备注：relation-adjudication/submit 依赖 backend P2 后半（T10）；未就绪时本文件失败并记 GAPS（不 skip）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../helpers/case');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

// 终态关系载荷：`valueJson.relation`（AdjudicationItemInput.valueJson 为可选对象，表 6-4b）随 ADOPT 一起提交，
// 使唯一关系集能按 3 条关系落库（S|p1|p2、A|p3|r1 嵌套、J|p2|p4|p5）。
// 注：ADOPT/AUTO_PASS 不带 valueJson.relation 的候选解析已由 backend 支持（GAP-023 CLOSED，见
// tests/integration/workflow.test.js 的 E12 ADOPT-only 用例）；本文件聚焦幂等/重放规则，故显式带 valueJson。
const ITEMS_WITH_RELATION = [
  {
    itemType: 'RELATION',
    targetKey: 'S|p1|p2',
    action: 'ADOPT',
    adoptedVersionId: 31,
    reason: '核对一致，采纳版本31',
    valueJson: {
      relation: {
        typeCode: 'S',
        endpoints: [
          { kind: 'PROPOSITION', ref: 'p1' },
          { kind: 'PROPOSITION', ref: 'p2' },
        ],
      },
    },
  },
  {
    itemType: 'RELATION',
    targetKey: 'A|p3|r1',
    action: 'ADOPT',
    adoptedVersionId: 31,
    reason: '核对一致，采纳版本31',
    valueJson: {
      relation: {
        typeCode: 'A',
        endpoints: [
          { kind: 'PROPOSITION', ref: 'p3' },
          { kind: 'RELATION', ref: 'r1' },
        ],
      },
    },
  },
  {
    itemType: 'RELATION',
    targetKey: 'J|p2|p4|p5',
    action: 'ADOPT',
    adoptedVersionId: 31,
    reason: '核对一致，采纳版本31',
    valueJson: {
      relation: {
        typeCode: 'J',
        endpoints: [
          { kind: 'PROPOSITION', ref: 'p2' },
          { kind: 'PROPOSITION', ref: 'p4' },
          { kind: 'PROPOSITION', ref: 'p5' },
        ],
      },
    },
  },
];

function submitBody(overrides) {
  return {
    baseVersion: 1,
    basedOnVersionIds: [31, 32],
    expectedDocVersion: 8,
    items: ITEMS_WITH_RELATION,
    declareNoRelation: false,
    ...(overrides || {}),
  };
}

const SUBMIT_PATH = '/tasks/88/documents/1/relation-adjudication/submit';

before(() => h.start());
after(() => h.stop());

test('幂等键缺失：POST relation-adjudication/submit 无 Idempotency-Key → 422 VALIDATION_IDEMPOTENCY_KEY_REQUIRED {field:idempotencyKey}', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({ method: 'POST', path: SUBMIT_PATH, token, body: submitBody() });

    const data = A.assertErrorEnvelope(res, { status: 422, bizCode: 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED' });
    A.assertDataIncludes(data, { field: 'idempotencyKey' });

    assert.equal(await h.count('idempotency_records'), 0, '失败不得写幂等记录');
    assert.equal(await h.count('unique_relation_sets'), 0);
    assert.equal(await h.count('export_snapshots'), 0);
    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(td.version), 8);
    const audits = await h.expectAuditDelta(auditBase, 1, '422 审计（RELATION_ADJUDICATION/FAILED）');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 422, bizCode: 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED' }),
    );
  } finally {
    await h.cleanup();
  }
});

test('幂等键超长（65 字符）→ 422 VALIDATION_IDEMPOTENCY_KEY_REQUIRED，无业务写入', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const longKey = 'k'.repeat(65);
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: { 'Idempotency-Key': longKey },
      body: submitBody({ idempotencyKey: longKey }),
    });
    const data = A.assertErrorEnvelope(res, { status: 422, bizCode: 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED' });
    A.assertDataIncludes(data, { field: 'idempotencyKey' });
    assert.equal(await h.count('idempotency_records'), 0);
    assert.equal(await h.count('unique_relation_sets'), 0);
    assert.equal(await h.count('export_snapshots'), 0);
    const [adj] = await h.rows('SELECT status, version FROM adjudications WHERE id = 55');
    assert.equal(adj.status, 'DRAFT');
    assert.equal(Number(adj.version), 1);
  } finally {
    await h.cleanup();
  }
});

test('幂等键纯空白 → 422 VALIDATION_IDEMPOTENCY_KEY_REQUIRED（非空白校验）', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const blankKey = '   ';
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: { 'Idempotency-Key': blankKey },
      body: submitBody({ idempotencyKey: blankKey }),
    });
    const data = A.assertErrorEnvelope(res, { status: 422, bizCode: 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED' });
    A.assertDataIncludes(data, { field: 'idempotencyKey' });
    assert.equal(await h.count('idempotency_records'), 0);
  } finally {
    await h.cleanup();
  }
});

test('权限预检先于幂等键：非成员（#99）无 Idempotency-Key 提交 → 403 FORBIDDEN_NOT_MEMBER（不是 422）', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.NON_MEMBER_ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({ method: 'POST', path: SUBMIT_PATH, token, body: submitBody() });
    const data = A.assertErrorEnvelope(res, { status: 403, bizCode: 'FORBIDDEN_NOT_MEMBER' });
    A.assertDataIncludes(data, { reason: 'NOT_MEMBER', conflictRole: null });
    assert.equal(await h.count('idempotency_records'), 0);
    assert.equal(await h.count('unique_relation_sets'), 0);
    const audits = await h.expectAuditDelta(auditBase, 1, 'ACCESS_DENIED 审计');
    A.assertAuditRow(audits[0], { eventType: 'ACCESS_DENIED', action: 'access.denied', result: 'DENIED' });
  } finally {
    await h.cleanup();
  }
});

test('幂等重放：同 key 同 payload 二次提交 → 200 replayed:true，data 除 replayed 外逐字段一致，业务行不新增、不新增审计', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const body = submitBody({ idempotencyKey: 'K1' });

    const auditFirst = await h.auditMaxId();
    const first = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: { 'Idempotency-Key': 'K1' },
      body,
    });
    const vo1 = A.assertOkEnvelope(first);
    A.assertRelationAdjudicationResultVO(vo1, { relationCount: 3, docStatus: 'ADJUDICATED', replayed: false });
    const auditFirstRows = await h.expectAuditDelta(auditFirst, 1, '首次提交审计');
    A.assertAuditRow(
      auditFirstRows[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 200 }),
    );

    const countsBefore = {
      sets: await h.count('unique_relation_sets'),
      snaps: await h.count('export_snapshots'),
      idem: await h.count('idempotency_records'),
      items: await h.count('adjudication_items'),
    };
    assert.deepEqual(countsBefore, { sets: 1, snaps: 1, idem: 1, items: 3 });
    const [idemRow] = await h.rows('SELECT scope, scope_key, idem_key, request_hash FROM idempotency_records');
    assert.equal(idemRow.scope, 'RELATION_ADJUDICATION');
    assert.equal(idemRow.scope_key, String(ids.MAIN.TASK_DOCUMENT_ID));
    assert.equal(idemRow.idem_key, 'K1');
    assert.match(String(idemRow.request_hash), /^[0-9a-f]{64}$/, 'request_hash 应为 64 位小写 hex');

    const auditReplay = await h.auditMaxId();
    const second = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: { 'Idempotency-Key': 'K1' },
      body,
    });
    const vo2 = A.assertOkEnvelope(second);
    assert.equal(vo2.replayed, true);
    for (const key of Object.keys(vo1)) {
      if (key === 'replayed') continue;
      assert.deepEqual(vo2[key], vo1[key], `重放 data.${key} 应与首次逐字段一致`);
    }
    await h.expectAuditDelta(auditReplay, 0, '幂等重放不新增审计');
    assert.deepEqual(
      {
        sets: await h.count('unique_relation_sets'),
        snaps: await h.count('export_snapshots'),
        idem: await h.count('idempotency_records'),
        items: await h.count('adjudication_items'),
      },
      countsBefore,
      '重放不得新增任何业务行/幂等行',
    );
  } finally {
    await h.cleanup();
  }
});

test('幂等异 hash：同 key 改 payload → 409 CONFLICT_IDEMPOTENCY_KEY_REUSED，业务行不新增、审计 DENIED', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const body = submitBody({ idempotencyKey: 'K1' });
    const first = await h.request({ method: 'POST', path: SUBMIT_PATH, token, headers: { 'Idempotency-Key': 'K1' }, body });
    A.assertOkEnvelope(first);

    const countsBefore = {
      sets: await h.count('unique_relation_sets'),
      snaps: await h.count('export_snapshots'),
      idem: await h.count('idempotency_records'),
      items: await h.count('adjudication_items'),
    };

    const changed = submitBody({ idempotencyKey: 'K1', baseVersion: 2 });
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: { 'Idempotency-Key': 'K1' },
      body: changed,
    });
    A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_IDEMPOTENCY_KEY_REUSED' });

    assert.deepEqual(
      {
        sets: await h.count('unique_relation_sets'),
        snaps: await h.count('export_snapshots'),
        idem: await h.count('idempotency_records'),
        items: await h.count('adjudication_items'),
      },
      countsBefore,
    );
    const audits = await h.expectAuditDelta(auditBase, 1, '异 hash 409 审计');
    A.assertAuditRow(audits[0], { eventType: 'RELATION_ADJUDICATION', result: 'DENIED' });
  } finally {
    await h.cleanup();
  }
});

test('已裁定后新 key：幂等未命中 → 状态守卫 409 CONFLICT_STATE_DOCUMENT_LOCKED，无写入、审计 DENIED', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const first = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: { 'Idempotency-Key': 'K1' },
      body: submitBody({ idempotencyKey: 'K1' }),
    });
    A.assertOkEnvelope(first);
    const countsBefore = {
      sets: await h.count('unique_relation_sets'),
      snaps: await h.count('export_snapshots'),
      idem: await h.count('idempotency_records'),
    };

    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: { 'Idempotency-Key': 'K2' },
      body: submitBody({ idempotencyKey: 'K2' }),
    });
    A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_STATE_DOCUMENT_LOCKED' });
    assert.deepEqual(
      {
        sets: await h.count('unique_relation_sets'),
        snaps: await h.count('export_snapshots'),
        idem: await h.count('idempotency_records'),
      },
      countsBefore,
    );
    const audits = await h.expectAuditDelta(auditBase, 1, '已裁定后新 key 409 审计');
    A.assertAuditRow(audits[0], { eventType: 'RELATION_ADJUDICATION', result: 'DENIED' });
  } finally {
    await h.cleanup();
  }
});

/* ==========================================================================
 * P3 追加：EXPORT scope（scopeKey=String(taskId)）幂等与异 hash 复用
 * ========================================================================== */

test('EXPORT 幂等：同 key 同 payload 重放 → 200 replayed:true 且**不新增** exports 行（与「新 key 重复导出」不同）', async () => {
  await h.setupVariant(ids.P3_VARIANTS.FINAL);
  try {
    const token = await h.loginAs(ids.USERS.CREATOR);
    const exportPath = '/tasks/88/exports';

    const first = await h.request({
      method: 'POST',
      path: exportPath,
      token,
      headers: { 'Idempotency-Key': 'EK1' },
      body: { idempotencyKey: 'EK1', format: 'JSON' },
    });
    const vo1 = A.assertOkEnvelope(first);
    assert.equal(vo1.replayed, false);
    assert.equal(await h.count('exports'), 1, '首次导出新增 1 行 exports');
    const idemRows = await h.rows('SELECT scope, scope_key, idem_key, request_hash FROM idempotency_records ORDER BY id');
    const exportIdem = idemRows.filter((r) => r.scope === 'EXPORT');
    assert.equal(exportIdem.length, 1, 'EXPORT 幂等 1 行');
    assert.equal(exportIdem[0].scope_key, '88', 'EXPORT scopeKey 应为 String(taskId)');
    assert.equal(exportIdem[0].idem_key, 'EK1');
    assert.match(String(exportIdem[0].request_hash), /^[0-9a-f]{64}$/);

    const auditBase = await h.auditMaxId();
    const replay = await h.request({
      method: 'POST',
      path: exportPath,
      token,
      headers: { 'Idempotency-Key': 'EK1' },
      body: { idempotencyKey: 'EK1', format: 'JSON' },
    });
    const vo2 = A.assertOkEnvelope(replay);
    assert.equal(vo2.replayed, true, '同 key 同 payload 重放应 replayed:true');
    assert.equal(Number(vo2.exportId), Number(vo1.exportId), '幂等重放返回同一 exportId');
    assert.equal(await h.count('exports'), 1, '幂等重放**不新增** exports 行（区别于新 key 的重复导出）');
    await h.expectAuditDelta(auditBase, 0, 'EXPORT 幂等重放不新增审计');

    // 同 key 异 payload（format 不同）→ 409 CONFLICT_IDEMPOTENCY_KEY_REUSED
    const auditConflict = await h.auditMaxId();
    const conflict = await h.request({
      method: 'POST',
      path: exportPath,
      token,
      headers: { 'Idempotency-Key': 'EK1' },
      body: { idempotencyKey: 'EK1', format: 'SVG' },
    });
    A.assertErrorEnvelope(conflict, { status: 409, bizCode: 'CONFLICT_IDEMPOTENCY_KEY_REUSED' });
    assert.equal(await h.count('exports'), 1, '异 hash 409 不得新增 exports 行');
    const conflictAudits = await h.expectAuditDelta(auditConflict, 1, 'EXPORT 异 hash 409 审计');
    A.assertAuditRow(conflictAudits[0], { eventType: 'EXPORT', result: 'DENIED' });
  } finally {
    await h.cleanup();
  }
});
