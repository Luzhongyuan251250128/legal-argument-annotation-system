'use strict';

/**
 * tests/helpers/http.js —— HTTP 调用封装（qa-verify 所有）
 *
 * 依据：docs/specs/qa-verify.md §3 L3 行、§2.5-B（B5 已确认：app 导出 app/createApp 且 require 不 listen）、
 *      docs/decisions/decisions-baseline.md B5。
 *
 * 两条调用路径：
 *   1) 进程内（P2 起）：`loadApp()` 在 require 前注入 `DB_NAME=TEST_DB_NAME` 与 `JWT_SECRET`，
 *      用 `supertest(createApp({pool}))` 或导出 `app`；不占端口、不 listen。
 *   2) 子进程探活（P1 可用）：`fetcher()` 直接用 `TEST_BASE_URL` + fetch；P2 前只用于 `/health` 探活。
 *
 * 约束：
 *   - 所有请求 mock 关闭、走真实后端 + 测试库；
 *   - 只经 HTTP 调用，不 require server/modules/**, server/routes/** 及任何 service/repo 内部名；
 *   - `Authorization: Bearer <token>`；登录凭据来自夹具（tests/fixtures/ids.js 常量），不在本文件硬编码用户口令。
 */

const env = require('../config/env');

const DEFAULT_TIMEOUT_MS = 20000;

/** 注入测试进程环境（require server/app 之前调用）：DB_NAME=TEST_DB_NAME、JWT_SECRET（未设置时用测试常量）。 */
function injectServerTestEnv() {
  const dbName = env.assertSafeTestDbName(env.getDbName());
  process.env.DB_NAME = dbName;
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = env.TEST_JWT_SECRET;
  return { DB_NAME: dbName, JWT_SECRET_SET: Boolean(process.env.JWT_SECRET) };
}

/**
 * 进程内加载 app（P2 起可用；依赖 B5 导出契约）。
 * 返回 `{app, createApp, mode}`：能拿到 createApp 时以 `createApp({pool})` 创建实例。
 * @param {{pool?: object, container?: object}} [options]
 */
function loadApp(options) {
  const opts = options || {};
  injectServerTestEnv();
  const serverAppPath = require.resolve('../../server/app.js');
  delete require.cache[serverAppPath];
  const loaded = require('../../server/app.js');

  const createApp = typeof loaded === 'function' ? loaded.createApp : loaded.createApp;
  if (typeof createApp === 'function') {
    return { app: createApp(opts), createApp, mode: 'createApp' };
  }
  if (typeof loaded === 'function' && typeof loaded.handle === 'function') {
    // express app 本身是 function 且有 handle
    return { app: loaded, createApp: null, mode: 'exported-app' };
  }
  throw new env.ConfigError(
    'server/app.js 未导出可用的 app / createApp（B5 冻结契约，P2 落地）；' +
      'P2 前只能使用子进程探活（fetcher）。见 tests/GAPS.md。',
    'APP_NOT_EXPORTED',
  );
}

/** supertest 封装（仅进程内模式）：`const res = await request(app).post(path).set(headers).send(body)`。 */
function supertestFor(app) {
  const supertest = require('supertest');
  return supertest(app);
}

/** 统一响应形状：{status, headers, body}（body 非 JSON 时为文本）。 */
function normalizeResponse(status, headers, text) {
  let body = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (_e) {
    body = text;
  }
  const lowerHeaders = {};
  for (const [key, value] of Object.entries(headers || {})) lowerHeaders[key.toLowerCase()] = value;
  return { status, headers: lowerHeaders, body };
}

/**
 * 子进程/外部服务模式：fetch 调用。
 * @param {{baseUrl?: string, method?: string, path: string, body?: object, token?: string, headers?: object, timeoutMs?: number}} req
 */
async function fetcher(req) {
  const baseUrl = (req.baseUrl || env.getBaseUrl()).replace(/\/+$/, '');
  const url = `${baseUrl}${req.path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.timeoutMs || DEFAULT_TIMEOUT_MS);
  try {
    const headers = {
      accept: 'application/json',
      ...(req.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(req.token ? { authorization: `Bearer ${req.token}` } : {}),
      ...(req.headers || {}),
    };
    const response = await fetch(url, {
      method: req.method || 'GET',
      headers,
      body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
      signal: controller.signal,
    });
    const text = await response.text();
    return normalizeResponse(response.status, response.headers, text);
  } finally {
    clearTimeout(timer);
  }
}

/** P2 前的探活：只断言能连通并返回 JSON（旧信封只断 HTTP 200 + code===0，见 GAP-004）。 */
async function probeHealth(options) {
  const opts = options || {};
  return fetcher({
    path: opts.path || '/health',
    baseUrl: opts.baseUrl,
    timeoutMs: opts.timeoutMs || 5000,
  });
}

/** 登录并取 token（旧/新端点同路径 POST /auth/login）。 */
async function login(username, password, options) {
  const opts = options || {};
  const res = await fetcher({
    method: 'POST',
    path: '/auth/login',
    body: { username, password },
    baseUrl: opts.baseUrl,
  });
  const data = res.body && res.body.data;
  const token = (data && (data.token || data.accessToken)) || (res.body && res.body.token);
  if (!token) {
    throw new env.ConfigError(
      `登录失败：HTTP ${res.status}；body=${JSON.stringify(res.body).slice(0, 300)}`,
      'LOGIN_FAILED',
    );
  }
  return { token, user: data && data.user, response: res };
}

module.exports = {
  DEFAULT_TIMEOUT_MS,
  injectServerTestEnv,
  loadApp,
  supertestFor,
  normalizeResponse,
  fetcher,
  probeHealth,
  login,
};
