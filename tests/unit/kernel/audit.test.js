'use strict';

/**
 * tests/unit/kernel/audit.test.js —— T8 kernel/audit（13 列映射、10 事件、4 结果、traceId 兜底、同事务/独立连接）
 * 依据：docs/specs/kernel-domain.md §3.4、§5；KD-Q1 §1.4；KD-Q4 §4.2；KD-Q3 §3.3 F。
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { createAuditService, createAuditRepo, AUDIT_EVENT_TYPES, AUDIT_RESULTS } = require('../../../server/kernel/audit');
const { runWithTrace } = require('../../../server/kernel/http');

const TRACE_ID_PATTERN = /^[0-9a-f]{32}$/;
const INSERT_PREFIXES = 'INSERT INTO audit_logs (event_type, action, operator_id, operator_role, task_id, task_document_id, ';
const TRACE_A = 'a'.repeat(32);

function createFakeConn(options = {}) {
  const calls = [];
  return {
    calls,
    conn: {
      async query(sql, params) {
        calls.push({ sql, params });
        if (options.error) throw options.error;
        return [{ insertId: options.insertId === undefined ? 42 : options.insertId }, []];
      },
    },
  };
}

const baseEvent = (over = {}) => ({
  eventType: 'RELATION_ADJUDICATION',
  action: 'relation.adjudication.submit',
  operatorId: 7,
  operatorRole: 'adjudicator',
  taskId: 3,
  taskDocumentId: 11,
  entityType: 'adjudication',
  entityId: 21,
  before: { status: 'RELATION_ADJUDICATING' },
  after: { status: 'ADJUDICATED' },
  result: 'SUCCESS',
  traceId: TRACE_A,
  ip: '127.0.0.1',
  ...over,
});

/** 静音 console.error（独立连接失败仅运行日志） */
function withSilencedConsoleError(fn) {
  const original = console.error;
  const messages = [];
  console.error = (...args) => messages.push(args);
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      console.error = original;
    })
    .then((result) => result);
}

// ---------------------------------------------------------------------------
// 常量与仓储
// ---------------------------------------------------------------------------

test('AUDIT_EVENT_TYPES（10 值）/ AUDIT_RESULTS（4 值）冻结且与 DDL 逐字', () => {
  assert.equal(Object.isFrozen(AUDIT_EVENT_TYPES), true);
  assert.deepEqual(AUDIT_EVENT_TYPES.slice(), [
    'GUIDELINE',
    'MEMBER_PERMISSION',
    'TASK_TERMINATE',
    'PROPOSITION_FINALIZE',
    'PROPOSITION_ADJUDICATION',
    'RELATION_ADJUDICATION',
    'EXPERT_BACKFILL',
    'EXPORT',
    'RESULT_VIEW',
    'ACCESS_DENIED',
  ]);
  assert.equal(AUDIT_EVENT_TYPES.length, 10);
  assert.equal(Object.isFrozen(AUDIT_RESULTS), true);
  assert.deepEqual(AUDIT_RESULTS.slice(), ['SUCCESS', 'FAILED', 'DENIED', 'REJECTED']);
});

test('createAuditRepo: 只导出 append/appendDetached（无 UPDATE/DELETE）；13 列 snake_case 映射与参数顺序', async () => {
  const repo = createAuditRepo();
  assert.deepEqual(Object.keys(repo).sort(), ['append', 'appendDetached']);
  assert.equal(JSON.stringify(Object.keys(repo)).toLowerCase().includes('update'), false);
  assert.equal(JSON.stringify(Object.keys(repo)).toLowerCase().includes('delete'), false);

  const { conn, calls } = createFakeConn({ insertId: 77 });
  const result = await repo.append(conn, {
    eventType: 'EXPORT',
    action: 'task.export',
    operatorId: 7,
    operatorRole: 'creator',
    taskId: 3,
    taskDocumentId: 11,
    entityType: 'export',
    entityId: 21,
    before: { a: 1 },
    after: { b: 2 },
    result: 'SUCCESS',
    traceId: TRACE_A,
    ip: '10.0.0.1',
  });

  assert.deepEqual(result, { auditId: 77 });
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].sql,
    `${INSERT_PREFIXES}entity_type, entity_id, before_json, after_json, result, trace_id, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  assert.deepEqual(calls[0].params, [
    'EXPORT',
    'task.export',
    7,
    'creator',
    3,
    11,
    'export',
    21,
    JSON.stringify({ a: 1 }),
    JSON.stringify({ b: 2 }),
    'SUCCESS',
    TRACE_A,
    '10.0.0.1',
  ]);

  // appendDetached 同样映射；before/after 为 null → 绑定 null（SQL NULL）
  const detached = createFakeConn({ insertId: 78 });
  const detachedResult = await repo.appendDetached(detached.conn, {
    eventType: 'RESULT_VIEW',
    action: 'result.view',
    operatorId: null,
    operatorRole: null,
    taskId: 3,
    taskDocumentId: 11,
    entityType: 'result',
    entityId: null,
    before: null,
    after: null,
    result: 'SUCCESS',
    traceId: TRACE_A,
    ip: null,
  });
  assert.deepEqual(detachedResult, { auditId: 78 });
  assert.deepEqual(detached.calls[0].params, ['RESULT_VIEW', 'result.view', null, null, 3, 11, 'result', null, null, null, 'SUCCESS', TRACE_A, null]);
});

test('createAuditRepo: 非法行（事件类型/结果/traceId/action）→ TypeError', async () => {
  const repo = createAuditRepo();
  const { conn } = createFakeConn();
  const valid = {
    eventType: 'EXPORT',
    action: 'task.export',
    operatorId: 1,
    operatorRole: null,
    taskId: null,
    taskDocumentId: null,
    entityType: 'export',
    entityId: null,
    before: null,
    after: null,
    result: 'SUCCESS',
    traceId: TRACE_A,
    ip: null,
  };
  await assert.rejects(() => repo.append(conn, { ...valid, eventType: 'NOT_A_TYPE' }), TypeError);
  await assert.rejects(() => repo.append(conn, { ...valid, result: 'OK' }), TypeError);
  await assert.rejects(() => repo.append(conn, { ...valid, traceId: 'abc' }), TypeError);
  await assert.rejects(() => repo.append(conn, { ...valid, traceId: TRACE_A.toUpperCase() }), TypeError);
  await assert.rejects(() => repo.append(conn, { ...valid, action: '' }), TypeError);
  await assert.rejects(() => repo.append(null, valid), TypeError);
  await assert.rejects(() => repo.appendDetached(undefined, valid), TypeError);
});

// ---------------------------------------------------------------------------
// 服务：同事务 record
// ---------------------------------------------------------------------------

test('createAuditService: 入参校验（缺 pool.query → TypeError）', () => {
  assert.throws(() => createAuditService(), TypeError);
  assert.throws(() => createAuditService({}), TypeError);
});

test('record: 使用传入 tx、返回 {auditId}、13 列映射；repo 异常冒泡不吞', async () => {
  const { conn: pool } = createFakeConn();
  const service = createAuditService({ pool });
  const { conn: tx, calls } = createFakeConn({ insertId: 101 });

  const result = await service.record(tx, baseEvent());
  assert.deepEqual(result, { auditId: 101 });
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /^INSERT INTO audit_logs \(event_type, action, operator_id, operator_role, task_id, task_document_id, entity_type, entity_id, before_json, after_json, result, trace_id, ip\) VALUES/);
  assert.deepEqual(calls[0].params, [
    'RELATION_ADJUDICATION',
    'relation.adjudication.submit',
    7,
    'adjudicator',
    3,
    11,
    'adjudication',
    21,
    JSON.stringify({ status: 'RELATION_ADJUDICATING' }),
    JSON.stringify({ status: 'ADJUDICATED' }),
    'SUCCESS',
    TRACE_A,
    '127.0.0.1',
  ]);

  // 异常冒泡（随事务回滚 → 500）
  const boom = Object.assign(new Error('insert failed'), { code: 'ER_LOCK_DEADLOCK' });
  const { conn: failingTx } = createFakeConn({ error: boom });
  await assert.rejects(
    () => service.record(failingTx, baseEvent()),
    (err) => err === boom
  );

  // 缺 tx → TypeError
  await assert.rejects(() => service.record(null, baseEvent()), TypeError);
});

test('record: 10 个 eventType 与 4 个 result 均可映射', async () => {
  const { conn: pool } = createFakeConn();
  const service = createAuditService({ pool });
  const { conn: tx, calls } = createFakeConn();

  for (const eventType of AUDIT_EVENT_TYPES) {
    await service.record(tx, baseEvent({ eventType }));
  }
  assert.equal(calls.length, AUDIT_EVENT_TYPES.length);
  assert.deepEqual(calls.map((c) => c.params[0]), AUDIT_EVENT_TYPES.slice());

  calls.length = 0;
  for (const result of AUDIT_RESULTS) {
    await service.record(tx, baseEvent({ result }));
  }
  assert.deepEqual(calls.map((c) => c.params[10]), AUDIT_RESULTS.slice());
});

test('record: 必填字段校验（eventType/action/operatorId/entityType/result），operatorId 可为 null', async () => {
  const { conn: pool } = createFakeConn();
  const service = createAuditService({ pool });
  const { conn: tx, calls } = createFakeConn();

  // operatorId 为 null 合法
  await service.record(tx, baseEvent({ operatorId: null }));
  assert.equal(calls[0].params[2], null);

  const badEvents = [
    baseEvent({ eventType: 'NOPE' }),
    baseEvent({ action: '' }),
    baseEvent({ action: undefined }),
    baseEvent({ entityType: '' }),
    baseEvent({ entityType: undefined }),
    baseEvent({ result: 'OK' }),
    baseEvent({ result: undefined }),
  ];
  for (const event of badEvents) {
    await assert.rejects(() => service.record(tx, event), TypeError);
  }

  // operatorId 键缺失（非 null）→ TypeError
  const missingOperator = baseEvent();
  delete missingOperator.operatorId;
  await assert.rejects(() => service.record(tx, missingOperator), TypeError);

  // 长度越界
  await assert.rejects(() => service.record(tx, baseEvent({ action: 'a'.repeat(65) })), TypeError);
  await assert.rejects(() => service.record(tx, baseEvent({ entityType: 'e'.repeat(33) })), TypeError);
  await assert.rejects(() => service.record(tx, baseEvent({ operatorRole: 'r'.repeat(33) })), TypeError);
  await assert.rejects(() => service.record(tx, baseEvent({ ip: 'i'.repeat(46) })), TypeError);
});

test('record: traceId 兜底顺序（event.traceId → getCurrentTraceId() → newTraceId()），恒写 32 位小写 hex', async () => {
  const { conn: pool } = createFakeConn();
  const service = createAuditService({ pool });
  const { conn: tx, calls } = createFakeConn();

  // ① event.traceId（大小写归一为小写）
  await service.record(tx, baseEvent({ traceId: 'ABCDEF0123456789ABCDEF0123456789' }));
  assert.equal(calls[0].params[11], 'abcdef0123456789abcdef0123456789');

  // ② 上下文 traceId（runWithTrace 注入）
  await runWithTrace('b'.repeat(32), () => service.record(tx, baseEvent({ traceId: undefined })));
  assert.equal(calls[1].params[11], 'b'.repeat(32));

  // ③ 都缺失 → 新生成 32-hex
  await service.record(tx, baseEvent({ traceId: undefined }));
  assert.match(calls[2].params[11], TRACE_ID_PATTERN);

  // event.traceId 非法 → 忽略并走上下文/新生成
  await runWithTrace('c'.repeat(32), () => service.record(tx, baseEvent({ traceId: 'bad-trace' })));
  assert.equal(calls[3].params[11], 'c'.repeat(32));
});

// ---------------------------------------------------------------------------
// 服务：独立连接写入
// ---------------------------------------------------------------------------

test('recordDeniedOutsideTx / recordOutsideTx: 用传入 conn、返回 undefined', async () => {
  const { conn: pool, calls: poolCalls } = createFakeConn();
  const service = createAuditService({ pool });
  const { conn, calls } = createFakeConn({ insertId: 55 });

  const deniedResult = await service.recordDeniedOutsideTx(
    conn,
    baseEvent({ eventType: 'ACCESS_DENIED', action: 'access.denied', result: 'DENIED', operatorId: null })
  );
  assert.equal(deniedResult, undefined);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].params[0], 'ACCESS_DENIED');
  assert.equal(calls[0].params[10], 'DENIED');
  assert.equal(poolCalls.length, 0); // 未回退 pool

  const viewResult = await service.recordOutsideTx(conn, baseEvent({ eventType: 'RESULT_VIEW', action: 'result.view' }));
  assert.equal(viewResult, undefined);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].params[0], 'RESULT_VIEW');
});

test('recordDeniedOutsideTx / recordOutsideTx: conn 缺失回退注入的 pool', async () => {
  const { conn: pool, calls } = createFakeConn({ insertId: 66 });
  const service = createAuditService({ pool });

  assert.equal(await service.recordDeniedOutsideTx(null, baseEvent({ eventType: 'ACCESS_DENIED', result: 'DENIED' })), undefined);
  assert.equal(await service.recordOutsideTx(undefined, baseEvent({ eventType: 'RESULT_VIEW' })), undefined);
  assert.equal(await service.recordOutsideTx({}, baseEvent({ eventType: 'RESULT_VIEW' })), undefined); // 非连接对象同样回退

  assert.equal(calls.length, 3);
  for (const call of calls) assert.match(call.sql, /^INSERT INTO audit_logs \(/);
});

test('recordDeniedOutsideTx / recordOutsideTx: 内部异常仅 console.error，不外抛', async () => {
  const dbError = Object.assign(new Error('connection lost'), { code: 'PROTOCOL_CONNECTION_LOST' });
  const { conn: pool } = createFakeConn({ error: dbError });
  const service = createAuditService({ pool });

  await withSilencedConsoleError(async () => {
    assert.equal(await service.recordDeniedOutsideTx(null, baseEvent()), undefined);
    assert.equal(await service.recordOutsideTx(null, baseEvent()), undefined);
    // 事件非法同样不外抛
    assert.equal(await service.recordOutsideTx(null, { eventType: 'NOPE' }), undefined);
  });

  // 对照：同事务 record 遇到相同 DB 错误必须冒泡
  const { conn: tx } = createFakeConn({ error: dbError });
  await assert.rejects(
    () => service.record(tx, baseEvent()),
    (err) => err === dbError
  );
});
