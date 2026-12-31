'use strict';

/**
 * tests/unit/kernel/http.test.js —— T1 kernel/http（60 码全表、信封、traceId、中间件）
 * 依据：docs/specs/kernel-domain.md §3.1、§5；KD-Q1 §1.1；KD-Q3 §3.3 F。
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  BIZ_CODE_HTTP,
  httpStatusOf,
  DomainError,
  ServiceResult,
  newTraceId,
  send,
  traceMiddleware,
  runWithTrace,
  getCurrentTraceId,
  notFoundHandler,
  errorHandler,
} = require('../../../server/kernel/http');

/** 分组计数（60 码：401×3、403×7、404×5、409×17、410×5、422×22、500×1） */
const EXPECTED_COUNTS = { 401: 3, 403: 7, 404: 5, 409: 17, 410: 5, 422: 22, 500: 1 };
const TRACE_ID_PATTERN = /^[0-9a-f]{32}$/;

function createRes() {
  return {
    statusCode: 0,
    body: null,
    headers: {},
    headersSent: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      this.headersSent = true;
      return this;
    },
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value;
    },
  };
}

test('BIZ_CODE_HTTP 覆盖全 60 码且分组计数一致', () => {
  const codes = Object.keys(BIZ_CODE_HTTP);
  assert.equal(codes.length, 60);
  assert.equal(Object.isFrozen(BIZ_CODE_HTTP), true);

  const counts = {};
  for (const code of codes) counts[BIZ_CODE_HTTP[code]] = (counts[BIZ_CODE_HTTP[code]] || 0) + 1;
  assert.deepEqual(counts, EXPECTED_COUNTS);

  // 第 60 码（B2 补充登记）
  assert.equal(BIZ_CODE_HTTP.GONE_USE_VERSIONED_ANNOTATION_API, 410);
  assert.equal(BIZ_CODE_HTTP.NOT_FOUND_UNIQUE_SET, 404);
  assert.equal(BIZ_CODE_HTTP.FORBIDDEN_CANNOT_EXPORT, 403);
});

test('httpStatusOf 覆盖全表；未知码抛 Error', () => {
  for (const [code, status] of Object.entries(BIZ_CODE_HTTP)) {
    assert.equal(httpStatusOf(code), status);
  }
  assert.throws(() => httpStatusOf('NOT_A_REAL_CODE'), Error);
  assert.throws(() => httpStatusOf('OK'), Error); // 'OK' 不在 60 码表内
  assert.throws(() => httpStatusOf(undefined), Error);
});

test('DomainError: 字段、默认 message、data、message 覆盖', () => {
  const err = new DomainError(422, 'VALIDATION_OVERLAP');
  assert.equal(err instanceof Error, true);
  assert.equal(err.name, 'DomainError');
  assert.equal(err.status, 422);
  assert.equal(err.bizCode, 'VALIDATION_OVERLAP');
  assert.equal(err.message, 'VALIDATION_OVERLAP');
  assert.equal(err.data, null);

  const withData = new DomainError(409, 'CONFLICT_VERSION_STALE', { expected: 1, current: 2, field: 'docVersion' });
  assert.deepEqual(withData.data, { expected: 1, current: 2, field: 'docVersion' });

  const withMessage = new DomainError(404, 'NOT_FOUND_TASK', null, '任务不存在');
  assert.equal(withMessage.message, '任务不存在');
});

test('DomainError: 状态与 bizCode 不匹配 / 未知码 → 抛 Error（编程错误）', () => {
  assert.throws(() => new DomainError(409, 'VALIDATION_OVERLAP'), Error);
  assert.throws(() => new DomainError(422, 'NOT_A_REAL_CODE'), Error);
  assert.throws(() => new DomainError(200, 'VALIDATION_OVERLAP'), Error);
});

test('ServiceResult.ok / fail 形状', () => {
  const okResult = ServiceResult.ok({ id: 1 });
  assert.deepEqual(okResult, { ok: true, code: 0, bizCode: 'OK', message: 'OK', data: { id: 1 }, traceId: '' });

  const okTraced = ServiceResult.ok(null, 'a'.repeat(32));
  assert.equal(okTraced.data, null);
  assert.equal(okTraced.traceId, 'a'.repeat(32));

  const failResult = ServiceResult.fail(422, 'VALIDATION_OVERLAP', '命题重叠', { range: [0, 5] }, 'b'.repeat(32));
  assert.deepEqual(failResult, {
    ok: false,
    httpStatus: 422,
    code: 422,
    bizCode: 'VALIDATION_OVERLAP',
    message: '命题重叠',
    data: { range: [0, 5] },
    traceId: 'b'.repeat(32),
  });

  const defaults = ServiceResult.fail(409, 'CONFLICT_PENDING_ITEMS');
  assert.equal(defaults.message, '');
  assert.equal(defaults.data, null);
  assert.equal(defaults.code, defaults.httpStatus);

  // 失败信封 code === httpStatus === httpStatusOf(bizCode)（遍历全表）
  for (const [bizCode, status] of Object.entries(BIZ_CODE_HTTP)) {
    const r = ServiceResult.fail(status, bizCode);
    assert.equal(r.ok, false);
    assert.equal(r.httpStatus, status);
    assert.equal(r.code, status);
    assert.equal(r.code, httpStatusOf(bizCode));
  }
});

test('ServiceResult.fail: 未知码或 httpStatus 失配抛 Error', () => {
  assert.throws(() => ServiceResult.fail(422, 'NOT_A_REAL_CODE'), Error);
  assert.throws(() => ServiceResult.fail(409, 'VALIDATION_OVERLAP'), Error);
  assert.throws(() => ServiceResult.fail(500, 'CONFLICT_VERSION_STALE'), Error);
});

test('newTraceId 为 32 位小写 hex，且不重复', () => {
  const ids = new Set();
  for (let i = 0; i < 50; i += 1) {
    const id = newTraceId();
    assert.match(id, TRACE_ID_PATTERN);
    ids.add(id);
  }
  assert.equal(ids.size, 50);
});

test('send 分支 1：DomainError → 失败信封', () => {
  const res = createRes();
  const err = new DomainError(409, 'CONFLICT_VERSION_STALE', { expected: 1, current: 2, field: 'docVersion' });
  const body = send(res, err, 'c'.repeat(32));

  assert.equal(res.statusCode, 409);
  assert.equal(res.headers['x-trace-id'], 'c'.repeat(32));
  assert.deepEqual(body, {
    ok: false,
    httpStatus: 409,
    code: 409,
    bizCode: 'CONFLICT_VERSION_STALE',
    message: 'CONFLICT_VERSION_STALE',
    data: { expected: 1, current: 2, field: 'docVersion' },
    traceId: 'c'.repeat(32),
  });
  assert.deepEqual(res.body, body);
});

test('send 分支 2：普通 Error → 500 INTERNAL_ERROR，不泄漏堆栈且必带 32-hex traceId', () => {
  const res = createRes();
  const err = new Error('boom secret stack');
  const body = send(res, err);

  assert.equal(res.statusCode, 500);
  assert.equal(body.ok, false);
  assert.equal(body.code, 500);
  assert.equal(body.bizCode, 'INTERNAL_ERROR');
  assert.equal(body.message, '内部错误');
  assert.equal(body.data, null);
  assert.match(body.traceId, TRACE_ID_PATTERN);
  assert.equal(JSON.stringify(body).includes('boom secret stack'), false);
  assert.equal(res.headers['x-trace-id'], body.traceId);
});

test('send 分支 3：成功信封 → HTTP 200', () => {
  const res = createRes();
  const result = ServiceResult.ok({ replayed: false }, 'd'.repeat(32));
  const body = send(res, result, 'd'.repeat(32));

  assert.equal(res.statusCode, 200);
  assert.deepEqual(body, {
    ok: true,
    code: 0,
    bizCode: 'OK',
    message: 'OK',
    data: { replayed: false },
    traceId: 'd'.repeat(32),
  });

  // message 为空时回退 'OK'
  const res2 = createRes();
  const body2 = send(res2, { ok: true, message: '', data: null, traceId: 'e'.repeat(32) }, '');
  assert.equal(body2.message, 'OK');
  assert.equal(body2.traceId, 'e'.repeat(32));
});

test('send 分支 4：失败信封 → code 等于实际 HTTP 状态，非法/失配回退', () => {
  // 正常
  const res = createRes();
  const body = send(res, ServiceResult.fail(403, 'FORBIDDEN_INDEPENDENCE', '', { reason: 'INDEPENDENCE', conflictRole: 'ANNOTATOR' }, 'f'.repeat(32)));
  assert.equal(res.statusCode, 403);
  assert.equal(body.code, 403);
  assert.equal(body.httpStatus, 403);
  assert.equal(body.bizCode, 'FORBIDDEN_INDEPENDENCE');

  // httpStatus 失配 → 回退 httpStatusOf(bizCode)
  const res2 = createRes();
  const mismatched = send(res2, { ok: false, httpStatus: 500, bizCode: 'VALIDATION_OVERLAP', message: 'x', data: null, traceId: '' });
  assert.equal(res2.statusCode, 422);
  assert.equal(mismatched.httpStatus, 422);
  assert.equal(mismatched.code, 422);

  // httpStatus 缺失 → 回退 httpStatusOf(bizCode)
  const res3 = createRes();
  const missingStatus = send(res3, { ok: false, bizCode: 'NOT_FOUND_TASK', message: '', data: null, traceId: '' });
  assert.equal(res3.statusCode, 404);
  assert.equal(missingStatus.code, 404);

  // bizCode 缺失/未知 → INTERNAL_ERROR + 500
  const res4 = createRes();
  const unknownBiz = send(res4, { ok: false, httpStatus: 422, bizCode: 'NOT_A_CODE', message: '', data: null, traceId: '' });
  assert.equal(res4.statusCode, 500);
  assert.equal(unknownBiz.bizCode, 'INTERNAL_ERROR');
  assert.equal(unknownBiz.code, 500);

  // data 缺省 → null
  const res5 = createRes();
  const noData = send(res5, { ok: false, httpStatus: 409, bizCode: 'CONFLICT_PENDING_ITEMS', message: '' });
  assert.equal(noData.data, null);
});

test('send: traceId 取值顺序（第 3 参 → result.traceId → 新生成）', () => {
  const res = createRes();
  const b1 = send(res, ServiceResult.ok({}, 'a'.repeat(32)), 'b'.repeat(32));
  assert.equal(b1.traceId, 'b'.repeat(32));

  const res2 = createRes();
  const b2 = send(res2, ServiceResult.ok({}, 'a'.repeat(32)), '');
  assert.equal(b2.traceId, 'a'.repeat(32));

  const res3 = createRes();
  const b3 = send(res3, ServiceResult.ok({}, ''), undefined);
  assert.match(b3.traceId, TRACE_ID_PATTERN);
  assert.equal(res3.headers['x-trace-id'], b3.traceId);
});

test('send: headersSent 为真时不二次写入并返回 null', () => {
  const res = createRes();
  res.headersSent = true;
  const result = send(res, ServiceResult.ok({ id: 1 }));
  assert.equal(result, null);
  assert.equal(res.statusCode, 0);
  assert.equal(res.body, null);
});

test('traceMiddleware: 合法入站 X-Trace-Id 复用并转小写、写入 req.traceId 与响应头', () => {
  const incoming = 'ABCDEF0123456789ABCDEF0123456789';
  const req = { headers: { 'x-trace-id': incoming } };
  const res = createRes();
  let seenInside = null;
  const returned = traceMiddleware(req, res, () => {
    seenInside = getCurrentTraceId();
    return 'next-called';
  });

  assert.equal(returned, 'next-called');
  assert.equal(req.traceId, incoming.toLowerCase());
  assert.equal(res.headers['x-trace-id'], incoming.toLowerCase());
  assert.equal(seenInside, incoming.toLowerCase());
  assert.equal(getCurrentTraceId(), null); // 离开上下文后为 null
});

test('traceMiddleware: 缺失/非法入站 → 重建 32-hex', () => {
  for (const headerValue of [undefined, 'not-a-trace', 'abc', 'g'.repeat(32), 'a'.repeat(31)]) {
    const req = { headers: headerValue === undefined ? {} : { 'x-trace-id': headerValue } };
    const res = createRes();
    traceMiddleware(req, res, () => {});
    assert.match(req.traceId, TRACE_ID_PATTERN);
    assert.equal(res.headers['x-trace-id'], req.traceId);
  }
});

test('runWithTrace / getCurrentTraceId', () => {
  assert.equal(getCurrentTraceId(), null);

  const id = '1'.repeat(32);
  const value = runWithTrace(id, () => getCurrentTraceId());
  assert.equal(value, id);
  assert.equal(getCurrentTraceId(), null);

  // 非法 traceId → 重建合法 32-hex
  const generated = runWithTrace('bad', () => getCurrentTraceId());
  assert.match(generated, TRACE_ID_PATTERN);

  // 异步链路保留上下文
  return runWithTrace(id, async () => {
    await new Promise((resolve) => setTimeout(resolve, 1));
    assert.equal(getCurrentTraceId(), id);
  });
});

test('notFoundHandler: 404 NOT_FOUND_TASK + data{method, path}', () => {
  const req = { method: 'GET', path: '/tasks/1/nope', traceId: '2'.repeat(32) };
  const res = createRes();
  const body = notFoundHandler(req, res);

  assert.equal(res.statusCode, 404);
  assert.equal(body.ok, false);
  assert.equal(body.code, 404);
  assert.equal(body.bizCode, 'NOT_FOUND_TASK');
  assert.deepEqual(body.data, { method: 'GET', path: '/tasks/1/nope' });
  assert.equal(body.traceId, '2'.repeat(32));
});

test('errorHandler: 未发送 → send；headersSent → 交还 next(err)', () => {
  const req = { traceId: '3'.repeat(32) };
  const res = createRes();
  const err = new DomainError(401, 'AUTH_REQUIRED');
  const body = errorHandler(err, req, res);
  assert.equal(res.statusCode, 401);
  assert.equal(body.bizCode, 'AUTH_REQUIRED');

  const res2 = createRes();
  res2.headersSent = true;
  let forwarded = null;
  errorHandler(new Error('late'), req, res2, (e) => {
    forwarded = e;
  });
  assert.ok(forwarded instanceof Error);
  assert.equal(res2.body, null);
});
