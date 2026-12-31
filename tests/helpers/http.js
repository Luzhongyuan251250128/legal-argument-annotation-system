'use strict';

/**
 * tests/helpers/http.js —— HTTP 调用封装（qa-verify 所有）
 *
 * 依据：docs/specs/qa-verify.md §3 L3 行、§2.5-A（B5 已确认：app 导出 app/createApp 且 require 不 listen）、
 *      docs/decisions/decisions-baseline.md B5、docs/decisions/decided-baseline.md §1 B5。
 *
 * 三条调用路径：
 *   1) 进程内（P2 起，需 B5 导出契约）：`loadApp({pool})` 在 require 前注入 DB_NAME=TEST_DB_NAME、
 *      DB_HOST/PORT/USER/PASSWORD=TEST_DB_*、JWT_SECRET；用 `supertest(createApp({pool}))` 或导出 app；
 *      不占端口、不 listen、不连非测试库。
 *   2) 子进程探活（P1–P2 无导出契约时）：`startTestServer()` 在独立子进程中 `node server/app.js`
 *      （随机端口 + 测试库 env），用 fetch 探活；不 require 旧 app（避免在测试进程内 listen）。
 *   3) `fetcher({baseUrl})` 直接对 `TEST_BASE_URL` 发请求（P1 `/health` 探活用）。
 *
 * 约束：
 *   - 所有请求 mock 关闭、走真实后端 + 测试库；
 *   - 只经 HTTP 调用，不 require server/modules/**、server/routes/** 及任何 service/repo 内部名；
 *   - `Authorization: Bearer <token>`；登录凭据来自夹具常量，不在本文件硬编码用户口令；
 *   - 若 server/app.js 仍为「require 即 listen」的旧实现（未满足 B5），`loadApp()` 在 require **之前**
 *     直接抛 ConfigError（避免测试进程意外监听端口或连到旧库）。
 */

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

const env = require('../config/env');

const DEFAULT_TIMEOUT_MS = 20000;
const SERVER_APP_PATH = env.REPO_ROOT_POSIX + '/server/app.js';
const SERVER_APP_PATH_NATIVE = path.join(env.REPO_ROOT, 'server', 'app.js');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 进程内模式下 server/app.js 的旧保留路由（auth/users/admin/tasks/annotations/…）在模块顶层
 * `const pool = require('../db')` 捕获 `server/db.js` 的单例池；该池不在 container 注入范围内。
 * 测试库每条用例会 DROP/CREATE DATABASE，旧连接上的默认库失效（1049），因此这里跟踪该单例池并在
 * 用例收尾/重建时 end() 释放（同时避免 node --test 因空闲连接不退出）。
 */
const trackedDefaultPools = new Set();

function defaultDbModulePath() {
  return require.resolve('../../server/db.js');
}

function rememberDefaultPool() {
  try {
    const dbPath = defaultDbModulePath();
    const entry = require.cache[dbPath];
    const pool = entry && entry.exports;
    if (pool && typeof pool.end === 'function') trackedDefaultPools.add(pool);
  } catch (_e) {
    /* ignore */
  }
}

/** 清除旧路由/鉴权中间件/app 的 require 缓存（它们捕获了 server/db 的池引用），以便重挂新池。 */
function purgeLegacyRouteCaches() {
  const routesDir = path.join(env.REPO_ROOT, 'server', 'routes') + path.sep;
  const targets = [
    path.join(env.REPO_ROOT, 'server', 'middleware', 'auth.js'),
    path.join(env.REPO_ROOT, 'server', 'app.js'),
  ];
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(routesDir)) targets.push(key);
  }
  for (const key of targets) {
    try {
      delete require.cache[key];
    } catch (_e) {
      /* ignore */
    }
  }
}

/** 结束并移除当前缓存的 server/db.js 单例池（重建测试库后必须换新池，避免旧连接 1049）。 */
async function closeCachedDefaultPool() {
  let dbPath;
  try {
    dbPath = defaultDbModulePath();
  } catch (_e) {
    return;
  }
  const entry = require.cache[dbPath];
  if (!entry) return;
  const pool = entry.exports;
  trackedDefaultPools.delete(pool);
  try {
    delete require.cache[dbPath];
  } catch (_e) {
    /* ignore */
  }
  if (pool && typeof pool.end === 'function') {
    try {
      await pool.end();
    } catch (_e) {
      /* ignore */
    }
  }
}

/** 结束所有已跟踪的 server/db.js 单例池（进程收尾用，避免 node --test 挂起）。 */
async function closeTrackedDefaultPools() {
  const pools = Array.from(trackedDefaultPools);
  trackedDefaultPools.clear();
  for (const pool of pools) {
    try {
      await pool.end();
    } catch (_e) {
      /* ignore */
    }
  }
}

/** 重建进程内 app 前的清理：结束旧单例池 + 清旧路由缓存（调用方随后 loadApp）。 */
async function resetInProcessAppCaches() {
  await closeCachedDefaultPool();
  purgeLegacyRouteCaches();
}

/**
 * 静态检查 server/app.js 是否满足 B5 导出契约：
 *   - 导出 app / createApp（`module.exports = app` + `createApp`，或 `module.exports = {app, createApp}`）；
 *   - listen 受 `require.main === module` 守卫（require 不 listen）。
 * 只读文件，不 require、不执行，避免旧 app.js 在测试进程里 app.listen。
 * @returns {{ready: boolean, reason: string|null}}
 */
function inspectAppExport() {
  let source = '';
  try {
    source = fs.readFileSync(SERVER_APP_PATH_NATIVE, 'utf8');
  } catch (err) {
    return { ready: false, reason: `无法读取 server/app.js：${err.message}` };
  }
  const hasCreateAppDef = /(function\s+createApp\b|(?:const|let|var)\s+createApp\s*=)/.test(source);
  const exportsApp =
    /module\.exports\s*=\s*app\b/.test(source) ||
    /module\.exports\s*=\s*\{[^}]*\bcreateApp\b[^}]*\}/.test(source);
  const listenGuarded = /require\.main\s*===\s*module/.test(source);
  if (!hasCreateAppDef || !exportsApp) {
    return {
      ready: false,
      reason:
        'server/app.js 未导出 app / createApp（B5 冻结契约：`module.exports = app; module.exports.createApp = createApp;`，P2 落地；' +
        '当前仍是旧 app.js，require 即 app.listen）。',
    };
  }
  if (!listenGuarded) {
    return {
      ready: false,
      reason: 'server/app.js 仍有未受 `require.main === module` 守卫的 listen（B5：require 不 listen）。',
    };
  }
  return { ready: true, reason: null };
}

/** 进程内模式前置断言：不满足 B5 导出契约时抛 ConfigError（不 require、不连库、不 listen）。 */
function assertInProcessAppReady() {
  const state = inspectAppExport();
  if (!state.ready) {
    throw new env.ConfigError(
      `[B5/P2][BLOCKED-BACKEND] 进程内 app 尚不可用：${state.reason} ` +
        '因此 L2/L3 的 supertest 用例无法执行（不计通过，见 tests/GAPS.md GAP-009/GAP-013）。',
      'APP_NOT_EXPORTED',
    );
  }
  return state;
}

/**
 * 注入测试进程环境（require server/app 之前调用）：
 *   DB_NAME=TEST_DB_NAME；DB_HOST/PORT/USER/PASSWORD 强制映射自 TEST_DB_*（不允许连开发/生产库）；
 *   JWT_SECRET 未设置时用测试常量。
 *
 * 返回 `restore()`：仅把 `DB_NAME` 恢复为调用前的值（`server/db.js` 只在模块加载创建 pool 时读它；
 * 若不恢复，后续 `config/env.js#assertSafeTestDbName` 会误判「TEST_DB_NAME 等于开发者 DB_NAME」而拒绝连库；
 * `DB_HOST/...` 与 `JWT_SECRET` 保留，供运行期鉴权/连接使用）。
 */
function injectServerTestEnv() {
  const dbName = env.assertSafeTestDbName(env.getDbName());
  const creds = env.getCredentialState();
  const previousDbName = process.env.DB_NAME;
  if (creds.host) process.env.DB_HOST = creds.host;
  if (creds.port) process.env.DB_PORT = creds.port;
  if (creds.user) process.env.DB_USER = creds.user;
  if (creds.password) process.env.DB_PASSWORD = creds.password;
  process.env.DB_NAME = dbName;
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = env.TEST_JWT_SECRET;
  return {
    DB_NAME: dbName,
    JWT_SECRET_SET: Boolean(process.env.JWT_SECRET),
    restore() {
      if (previousDbName === undefined) delete process.env.DB_NAME;
      else process.env.DB_NAME = previousDbName;
    },
  };
}

/**
 * 进程内加载 app（P2 起可用；依赖 B5 导出契约）。
 * 返回 `{app, createApp, mode}`：能拿到 createApp 时以 `createApp({pool})` 创建实例。
 * @param {{pool?: object, container?: object}} [options]
 */
function loadApp(options) {
  const opts = options || {};
  assertInProcessAppReady();
  const injected = injectServerTestEnv();
  try {
    const serverAppPath = require.resolve('../../server/app.js');
    delete require.cache[serverAppPath];
    const loaded = require('../../server/app.js');
    rememberDefaultPool();

    const createApp = typeof loaded === 'function' && loaded.createApp ? loaded.createApp : loaded.createApp;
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
  } finally {
    injected.restore();
  }
}

/** supertest 封装（仅进程内模式）：`const res = await request(app).post(path).set(headers).send(body)`。 */
function supertestFor(app) {
  const supertest = require('supertest');
  return supertest(app);
}

/**
 * 统一响应形状：{status, headers, body}（body 非 JSON 时为文本）。
 * `headers` 兼容 fetch Headers / 二进制头数组 / 普通对象，一律转小写键。
 */
function normalizeResponse(status, headers, text) {
  let body = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (_e) {
    body = text;
  }
  return { status, headers: collectHeaders(headers), body };
}

function collectHeaders(headers) {
  const lower = {};
  if (!headers) return lower;
  if (typeof headers.forEach === 'function' && typeof headers.get === 'function') {
    headers.forEach((value, key) => {
      lower[String(key).toLowerCase()] = value;
    });
    return lower;
  }
  if (Array.isArray(headers)) {
    for (const pair of headers) {
      if (Array.isArray(pair) && pair.length >= 2) lower[String(pair[0]).toLowerCase()] = String(pair[1]);
    }
    return lower;
  }
  for (const [key, value] of Object.entries(headers)) {
    lower[String(key).toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
  }
  return lower;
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

/**
 * supertest 客户端：与 fetcher 同样的 `{status, headers, body}` 形状，便于两模式互换。
 * @param {object} app express app
 */
function createSupertestClient(app) {
  const agent = supertestFor(app);
  return {
    async request(req) {
      const method = String(req.method || 'GET').toLowerCase();
      let handle = agent[method](req.path);
      for (const [key, value] of Object.entries(req.headers || {})) handle = handle.set(key, value);
      if (req.token) handle = handle.set('authorization', `Bearer ${req.token}`);
      if (req.binary === true) {
        // 二进制/原文响应（CSV BOM、PDF 字节）：原样收集 Buffer 到 res.body，便于断言字节与头
        handle = handle.buffer(true).parse((res, cb) => {
          const chunks = [];
          res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      }
      if (req.body !== undefined) handle = handle.send(req.body);
      const res = await handle;
      return { status: res.status, headers: collectHeaders(res.headers), body: res.body, text: res.text };
    },
  };
}

/** 进程内客户端登录（supertest，不占端口）。 */
async function loginWithClient(client, username, password) {
  const res = await client.request({
    method: 'POST',
    path: '/auth/login',
    body: { username, password },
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

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

/**
 * 启动一个供 L4 契约测试使用的 HTTP 服务：
 *   - 若 server/app.js 已满足 B5 契约 → 进程内 createApp() + supertest（不占端口）；
 *   - 否则 → 独立子进程 `node server/app.js`（随机端口 + 测试库 env），不 require 旧 app。
 * @param {{startupTimeoutMs?: number}} [options]
 * @returns {Promise<{mode:'in-process'|'subprocess', client:object, baseUrl?:string, close:Function}>}
 */
async function startTestServer(options) {
  const opts = options || {};
  if (inspectAppExport().ready) {
    // 进程内：自建测试连接池（仅测试库）注入 createApp，close() 时 end() 释放，避免 node --test 因空闲连接不退出
    const dbHelper = require('./db');
    const pool = dbHelper.createPool();
    let loaded;
    try {
      loaded = loadApp({ pool });
    } catch (err) {
      await dbHelper.closePool(pool).catch(() => {});
      throw err;
    }
    return {
      mode: 'in-process',
      client: createSupertestClient(loaded.app),
      close: async () => {
        await dbHelper.closePool(pool).catch(() => {});
      },
    };
  }

  const dbName = env.assertSafeTestDbName(env.getDbName());
  env.requireDbConfig({ forLabel: 'tests/helpers/http#startTestServer' });
  const creds = env.getCredentialState();
  const port = await getFreePort();
  const childEnv = {
    ...process.env,
    PORT: String(port),
    DB_HOST: creds.host,
    DB_PORT: creds.port,
    DB_USER: creds.user,
    DB_PASSWORD: creds.password,
    DB_NAME: dbName,
    JWT_SECRET: process.env.JWT_SECRET || env.TEST_JWT_SECRET,
  };
  const child = spawn(process.execPath, [SERVER_APP_PATH], {
    cwd: env.REPO_ROOT,
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (chunk) => {
    logs += String(chunk);
  });
  child.stderr.on('data', (chunk) => {
    logs += String(chunk);
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + (opts.startupTimeoutMs || 20000);
  let ready = false;
  let lastError = null;
  while (!ready && Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new env.ConfigError(
        `测试服务子进程提前退出（exit=${child.exitCode}）：${logs.slice(0, 500)}`,
        'SERVER_EXITED',
      );
    }
    try {
      const res = await fetcher({ baseUrl, path: '/health', timeoutMs: 800 });
      if (res.status >= 200 && res.status < 500) ready = true;
    } catch (err) {
      lastError = err;
      await sleep(150);
    }
  }
  if (!ready) {
    try {
      child.kill();
    } catch (_e) {
      /* ignore */
    }
    throw new env.ConfigError(
      `测试服务未在超时内就绪（baseUrl=${baseUrl}，lastError=${lastError ? lastError.message : 'n/a'}）：${logs.slice(0, 500)}`,
      'SERVER_NOT_READY',
    );
  }

  return {
    mode: 'subprocess',
    baseUrl,
    client: {
      request: (req) => fetcher({ baseUrl, ...req }),
    },
    close: async () => {
      if (child.exitCode !== null) return;
      child.kill();
      const stopAt = Date.now() + 3000;
      while (child.exitCode === null && Date.now() < stopAt) await sleep(50);
      if (child.exitCode === null) child.kill('SIGKILL');
    },
  };
}

module.exports = {
  DEFAULT_TIMEOUT_MS,
  SERVER_APP_PATH,
  inspectAppExport,
  assertInProcessAppReady,
  injectServerTestEnv,
  loadApp,
  resetInProcessAppCaches,
  closeCachedDefaultPool,
  closeTrackedDefaultPools,
  supertestFor,
  normalizeResponse,
  collectHeaders,
  fetcher,
  probeHealth,
  login,
  createSupertestClient,
  loginWithClient,
  startTestServer,
};
