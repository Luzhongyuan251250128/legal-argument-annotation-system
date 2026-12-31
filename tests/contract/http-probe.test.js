'use strict';

/**
 * tests/contract/http-probe.test.js —— L4 契约：/health 统一信封 / 未知路由 404（kernel notFoundHandler）/
 * Trace-Id / `/exports` 静态目录已下线（P3）/ 保留路由统一信封（GAP-004）
 * （qa-verify 所有；只经 HTTP，不 require server/modules/**、server/routes/**）
 *
 * 依据：docs/specs/qa-verify.md §2.5-A（`/health` 自 P3 起统一信封 `{code:0,bizCode:'OK',traceId}`；
 *      未知路由 404 走 kernel `notFoundHandler`：`code:404`、`bizCode:'NOT_FOUND_TASK'`、`data:{method,path}`、
 *      `traceId` 32 hex 且 `X-Trace-Id` 同值；入站合法 X-Trace-Id 复用）、§3 L4 行、docs/plans/qa-verify.md T8；
 *      docs/specs/backend-modules.md §2.1（统一信封切点：/health P3 切新形；`/exports` 静态目录 P3 移除）。
 *
 * 断言口径（P3）：
 *   1) `/health`：HTTP 200 + 统一信封（`code:0` / `bizCode:'OK'` / `data.ts` 数字 / `traceId` 32 hex 且与 `X-Trace-Id` 同值）；
 *   2) 未知路由：HTTP 404 + `code:404` + `bizCode:'NOT_FOUND_TASK'` + `data:{method,path}` + `traceId`（与 `X-Trace-Id` 一致）；
 *   3) 入站合法 `X-Trace-Id`（32 hex）被复用（traceMiddleware 路由前挂载，旧路由也生效）；
 *   4) `GET /exports/*` 静态目录**已于 P3 移除**：静态文件不可访问（无 token → 401 统一信封 AUTH_REQUIRED，
 *      说明静态挂载不在鉴权之前；带 token → kernel 404 NOT_FOUND_TASK）；
 *   5) 保留路由（`GET /labels`、`GET /admin/users`）P3 起统一信封（GAP-004 关闭依据）；`/admin/*` 非管理员
 *      403 统一 `FORBIDDEN_NOT_GUIDE_ADMIN`。
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');

const env = require('../config/env');
const http = require('../helpers/http');
const A = require('../helpers/assert');
const ids = require('../fixtures/ids');
const { bootstrap } = require('../db/bootstrap');

const UNKNOWN_PATH = '/__qa_unknown_route__';

let server;
let adminToken;
let annotatorToken;

before(async () => {
  await bootstrap({ quiet: true, databaseName: env.getDbName() });
  server = await http.startTestServer();
  const admin = await http.loginWithClient(server.client, ids.SEED.ADMIN_USERNAME, ids.SEED.ADMIN_PASSWORD);
  adminToken = admin.token;
  // 夹具用户（#11）在 00_seed_base 之后才有；契约套件不加载夹具 → 用种子 admin 验证保留路由；
  // 非管理员 403 用注册新账号（roles=[]）构造，避免依赖夹具。
});

after(async () => {
  if (server) await server.close();
  await http.closeTrackedDefaultPools();
});

describe('L4 HTTP 探针：/health 与未知路由', () => {
  test('/health：P3 统一信封（code:0 / bizCode:OK / data.ts 数字 / traceId 32 hex 与 X-Trace-Id 同值）', async () => {
    const res = await server.client.request({ method: 'GET', path: '/health' });
    const data = A.assertOkEnvelope(res);
    assert.equal(typeof data.ts, 'number', `/health data.ts 应为数字（时间戳），实际 ${typeof data.ts}`);
  });

  test('未知路由 404：走 kernel notFoundHandler（code:404 / bizCode:NOT_FOUND_TASK / data{method,path} / traceId）', async () => {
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
});

describe('L4 HTTP 探针：/exports 静态目录 P3 已下线', () => {
  test('GET /exports/*（无 token）→ 401 AUTH_REQUIRED（静态挂载已移除，不再先于鉴权吐文件）', async () => {
    const res = await server.client.request({ method: 'GET', path: '/exports/__qa_missing__.json' });
    assert.notEqual(res.status, 200, '/exports 静态目录已下线，不得再返回 200 文件内容');
    A.assertErrorEnvelope(res, { status: 401, bizCode: 'AUTH_REQUIRED' });
  });

  test('GET /exports/*（带 token）→ 404 NOT_FOUND_TASK（kernel notFoundHandler，无静态兜底）', async () => {
    const res = await server.client.request({
      method: 'GET',
      path: '/exports/__qa_missing__.json',
      token: adminToken,
    });
    assert.notEqual(res.status, 410, '/exports/* 不在 410 清单内（#10 仅 POST /exports）');
    const data = A.assertErrorEnvelope(res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
    assert.deepEqual(data, { method: 'GET', path: '/exports/__qa_missing__.json' });
  });

  test('GET /exports/1/download 未被静态目录截获：走受控下载端点（导出不存在 → 404 + RESULT_VIEW 审计）', async () => {
    const res = await server.client.request({ method: 'GET', path: '/exports/999/download', token: adminToken });
    A.assertErrorEnvelope(res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
    const data = res.body.data;
    assert.equal(data && data.resource, 'EXPORT', '受控下载找不到导出时应返回 data{resource:EXPORT,id}');
  });
});

describe('L4 HTTP 探针：保留路由 P3 统一信封（GAP-004）与 admin 403 码', () => {
  test('GET /labels（保留路由）→ 统一成功信封 {code:0,bizCode:OK,traceId}', async () => {
    const res = await server.client.request({ method: 'GET', path: '/labels', token: adminToken });
    const data = A.assertOkEnvelope(res);
    assert.ok(Array.isArray(data.primary) && Array.isArray(data.secondary), 'GET /labels 保留四数组形态');
  });

  test('GET /labels 未登录 → 401 AUTH_REQUIRED 统一失败信封（保留路由不再回旧信封）', async () => {
    const res = await server.client.request({ method: 'GET', path: '/labels' });
    A.assertErrorEnvelope(res, { status: 401, bizCode: 'AUTH_REQUIRED' });
  });

  test('GET /admin/users 非管理员 → 403 FORBIDDEN_NOT_GUIDE_ADMIN（统一 403 码）', async () => {
    const username = `qa_nonadmin_${Date.now()}`;
    const reg = await server.client.request({
      method: 'POST',
      path: '/auth/register',
      body: { username, password: 'QaPassw0rd!', displayName: 'QA 非管理员' },
    });
    const regData = resDataOrFail(reg, 'POST /auth/register');
    assert.ok(regData && regData.id, '注册应返回新用户 id');
    const login = await http.loginWithClient(server.client, username, 'QaPassw0rd!');
    annotatorToken = login.token;
    const res = await server.client.request({ method: 'GET', path: '/admin/users', token: annotatorToken });
    A.assertErrorEnvelope(res, { status: 403, bizCode: 'FORBIDDEN_NOT_GUIDE_ADMIN' });
  });

  test('GET /admin/users 管理员 → 统一成功信封', async () => {
    const res = await server.client.request({ method: 'GET', path: '/admin/users', token: adminToken });
    const data = A.assertOkEnvelope(res);
    assert.ok(Array.isArray(data.items), 'admin 用户列表 data.items 应为数组');
  });

  test('POST /auth/login 成功 → 保留路由统一信封（data.token 存在）', async () => {
    const res = await server.client.request({
      method: 'POST',
      path: '/auth/login',
      body: { username: ids.SEED.ADMIN_USERNAME, password: ids.SEED.ADMIN_PASSWORD },
    });
    const data = A.assertOkEnvelope(res);
    assert.ok(data.token, '登录成功 data.token 应存在');
  });
});


describe('P4 静态前端托管：frontend/dist 优先、回退 frontend/ 源码目录（T20/T21）', () => {
  test('resolveFrontendStaticRoot：有 dist/index.html → dist；无 → 回退前端根目录；默认按仓库现状解析', () => {
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const appModule = require('../../server/app.js');
    const resolve = appModule.resolveFrontendStaticRoot;
    assert.equal(typeof resolve, 'function', 'server/app.js 应导出 resolveFrontendStaticRoot（P4/T20）');

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'laas-static-'));
    try {
      const root = path.join(tmp, 'frontend');
      fs.mkdirSync(root, { recursive: true });
      // 无 dist → 回退 frontend 根目录（源码开发模式不变）
      assert.equal(resolve(root), root, '无 frontend/dist 时应回退前端根目录');
      // 有 dist 但无 index.html → 仍回退根目录（不托管空 dist）
      fs.mkdirSync(path.join(root, 'dist'));
      assert.equal(resolve(root), root, 'dist 无 index.html 时应回退前端根目录');
      // dist/index.html 存在 → 优先托管 dist（Vite 产物）
      fs.writeFileSync(path.join(root, 'dist', 'index.html'), '<!doctype html><div id="app"></div>');
      assert.equal(resolve(root), path.join(root, 'dist'), 'frontend/dist/index.html 存在时应优先托管 dist');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }

    // 仓库实际 frontend 目录：按 dist/index.html 是否存在决定（backend-test CI 未构建时回退源码目录）
    const fs2 = require('node:fs');
    const path2 = require('node:path');
    const realFrontend = path2.join(env.REPO_ROOT, 'frontend');
    const hasDistIndex = fs2.existsSync(path2.join(realFrontend, 'dist', 'index.html'));
    assert.equal(
      resolve(),
      hasDistIndex ? path2.join(realFrontend, 'dist') : realFrontend,
      `默认静态根应与 frontend/dist/index.html 是否存在一致（当前 exists=${hasDistIndex}）`,
    );
  });

  test('GET / 返回前端 index.html（200 + text/html + Vue 挂载点 id="app"）', async () => {
    const res = await server.client.request({ method: 'GET', path: '/' });
    assert.equal(res.status, 200, `GET / 应 200，实际 ${res.status}`);
    assert.match(String(res.headers['content-type']), /text\/html/i, 'GET / 的 Content-Type 应为 text/html');
    const html = typeof res.text === 'string' ? res.text : typeof res.body === 'string' ? res.body : '';
    assert.ok(/<html/i.test(html), 'GET / 应返回 index.html（含 <html>）');
    assert.ok(/id="app"/.test(html), 'index.html 应含 Vue 挂载点 id="app"');
  });
});

function resDataOrFail(res, label) {
  if (res.status !== 200) {
    assert.fail(`${label} 期望 200，实际 ${res.status} body=${JSON.stringify(res.body).slice(0, 300)}`);
  }
  return res.body && res.body.data;
}
