'use strict';

/**
 * tests/contract/http-probe.test.js —— L4 契约：/health 信封时点 / 未知路由 404（kernel notFoundHandler）/ Trace-Id / 静态 /exports 分期
 * （qa-verify 所有；只经 HTTP，不 require server/modules/**、server/routes/**）
 *
 * 依据：docs/specs/qa-verify.md §2.5-A（`/health` P1–P2 旧信封只断 HTTP 200 + code===0 + data.ts，GAP-004；
 *      未知路由 404 自 P2 起走 kernel `notFoundHandler`：`code:404`、`bizCode:'NOT_FOUND_TASK'`、`data:{method,path}`、
 *      `traceId` 32 hex 且 `X-Trace-Id` 同值；入站合法 X-Trace-Id 复用）、§3 L4 行、docs/plans/qa-verify.md T8；
 *      docs/specs/backend-modules.md §2.1（统一信封切点：/health P3 切新形；`/exports` 静态目录 P3 移除）。
 *
 * 断言口径（P2）：
 *   1) `/health`：HTTP 200 + `code === 0` + `data.ts` 为数字；**不**写死 bizCode/traceId（GAP-004，P3 再收紧）；
 *   2) 未知路由：HTTP 404 + `code:404` + `bizCode:'NOT_FOUND_TASK'` + `data:{method,path}` + `traceId`（与 `X-Trace-Id` 一致）；
 *   3) 入站合法 `X-Trace-Id`（32 hex）被复用（traceMiddleware 路由前挂载，旧路由也生效）；
 *   4) `GET /exports/*` 静态目录 P2 仍保留（P3 才移除 → 不提前出现 kernel 404）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const env = require('../config/env');
const http = require('../helpers/http');
const A = require('../helpers/assert');
const { bootstrap } = require('../db/bootstrap');

const UNKNOWN_PATH = '/__qa_unknown_route__';

let server;

before(async () => {
  await bootstrap({ quiet: true, databaseName: env.getDbName() });
  server = await http.startTestServer();
});

after(async () => {
  if (server) await server.close();
  await http.closeTrackedDefaultPools();
});

test('/health：P1–P2 旧信封，仅断 HTTP 200 + code===0 + data.ts（不写死 bizCode/traceId，GAP-004）', async () => {
  const res = await server.client.request({ method: 'GET', path: '/health' });
  assert.equal(res.status, 200, `/health 应 HTTP 200，实际 ${res.status} body=${JSON.stringify(res.body)}`);
  const body = res.body || {};
  assert.equal(body.code, 0, `/health body.code 应为 0，实际 ${body.code}`);
  assert.ok(body.data && typeof body.data === 'object', '/health body.data 应为对象');
  assert.equal(typeof body.data.ts, 'number', `/health data.ts 应为数字（时间戳），实际 ${typeof body.data.ts}`);
});

test('未知路由 404：P2 起走 kernel notFoundHandler（code:404 / bizCode:NOT_FOUND_TASK / data{method,path} / traceId）', async () => {
  const res = await server.client.request({ method: 'GET', path: UNKNOWN_PATH });
  const data = A.assertErrorEnvelope(res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
  assert.ok(data && typeof data === 'object', 'data 应为对象');
  assert.deepEqual(data, { method: 'GET', path: UNKNOWN_PATH }, '未知路由 data 应为 {method, path}');
  assert.match(String(res.body.traceId), A.TRACE_ID_PATTERN, 'traceId 应为 32 位小写 hex');
  assert.equal(res.headers['x-trace-id'], res.body.traceId, '响应头 X-Trace-Id 应与 body.traceId 同值');
});

test('入站合法 X-Trace-Id 复用：未知路由 404 回显同一 traceId（traceMiddleware 对旧路由也生效）', async () => {
  const inbound = '0123456789abcdef0123456789abcdef';
  const res = await server.client.request({
    method: 'GET',
    path: UNKNOWN_PATH,
    headers: { 'X-Trace-Id': inbound },
  });
  assert.equal(res.status, 404, `应 404，实际 ${res.status} body=${JSON.stringify(res.body).slice(0, 200)}`);
  assert.equal(
    res.body && res.body.traceId,
    inbound,
    `入站合法 X-Trace-Id 应被复用，实际 body.traceId=${res.body && res.body.traceId}`,
  );
  assert.equal(res.headers['x-trace-id'], inbound, '响应头 X-Trace-Id 应回显复用的 traceId');
});

test('/exports/* 静态目录：P2 仍保留（P3 才移除并改走 kernel 404），P2 不得提前出现 kernel NOT_FOUND_TASK 404', async () => {
  const res = await server.client.request({ method: 'GET', path: '/exports/__qa_missing__.json' });
  assert.notEqual(res.status, 410, '/exports/* 不应 410');
  const body = res.body || {};
  const kernelNotFound = res.status === 404 && body.bizCode === 'NOT_FOUND_TASK' && body.data && body.data.path;
  assert.equal(
    kernelNotFound,
    false,
    `P2 阶段 /exports 静态挂载仍保留（P3 才移除）；实际 ${res.status} ${JSON.stringify(body).slice(0, 200)}`,
  );
});
