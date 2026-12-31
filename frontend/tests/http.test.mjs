/**
 * api/http.js 单测（T1 验收）：双形态信封、错误字段、401 分支、请求头、幂等键工具与 mock 开关。
 * 零依赖：不连库、不 import axios（用 fake axios 注入）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  API_BASE,
  AUTH_TOKEN_KEY,
  AUTH_UNAUTHORIZED_EVENT,
  HTTP_TIMEOUT_MS,
  IDEMPOTENCY_HEADER,
  MAX_IDEMPOTENCY_KEY_LENGTH,
  resolveDownloadUrl,
  isEnvelope,
  createHttpError,
  unwrapEnvelope,
  toHttpError,
  configureHttp,
  getHttpClient,
  resetHttpClient,
  request,
  http,
  newIdempotencyKey,
  idempotencyHeaders,
  withIdempotency,
  randomHex,
  readAuthToken
} from '../api/http.js';

/* ------------------------------------------------------------------ 测试替身 */

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
    dump: () => Object.fromEntries(map)
  };
}

function makeEventTarget() {
  const events = [];
  return {
    events,
    dispatchEvent(event) { events.push(event); return true; }
  };
}

function makeFakeAxios() {
  const instances = [];
  const calls = [];
  return {
    instances,
    calls,
    create(config) {
      const instance = {
        config,
        interceptors: {
          request: { use: fn => { instance.requestInterceptor = fn; } },
          response: { use: (onOk, onErr) => { instance.responseOk = onOk; instance.responseErr = onErr; } }
        },
        get: (url, cfg) => { calls.push({ method: 'GET', url, config: cfg }); return Promise.resolve({ data: { code: 0, data: null } }); },
        delete: (url, cfg) => { calls.push({ method: 'DELETE', url, config: cfg }); return Promise.resolve({ data: { code: 0, data: null } }); },
        request: cfg => { calls.push(cfg); return Promise.resolve({ data: { code: 0, data: null } }); }
      };
      instances.push(instance);
      return instance;
    }
  };
}

function setup() {
  const storage = makeStorage();
  const eventTarget = makeEventTarget();
  const axios = makeFakeAxios();
  configureHttp({ axios, storage, eventTarget, search: '' });
  return { storage, eventTarget, axios, client: axios.instances[0] };
}

/* ------------------------------------------------------------------ 基础工具 */

test('API_BASE 常量与抽取前一致（同域部署为空串）', () => {
  assert.equal(API_BASE, '');
  assert.equal(AUTH_TOKEN_KEY, 'auth_token');
  assert.equal(AUTH_UNAUTHORIZED_EVENT, 'auth:unauthorized');
  assert.equal(HTTP_TIMEOUT_MS, 15000);
});

test('resolveDownloadUrl：绝对地址原样、相对地址拼 API_BASE、空值返回空串', () => {
  assert.equal(resolveDownloadUrl(''), '');
  assert.equal(resolveDownloadUrl(null), '');
  assert.equal(resolveDownloadUrl('https://cdn.example.com/a.json'), 'https://cdn.example.com/a.json');
  assert.equal(resolveDownloadUrl('/exports/1.json'), '/exports/1.json');
  assert.equal(resolveDownloadUrl('exports/1.json'), '/exports/1.json');
  assert.equal(resolveDownloadUrl('/exports/1.json', 'http://localhost:3000/'), 'http://localhost:3000/exports/1.json');
});

test('isEnvelope：仅含 code 的普通对象算信封', () => {
  assert.equal(isEnvelope({ code: 0, data: 1 }), true);
  assert.equal(isEnvelope({ data: 1 }), false);
  assert.equal(isEnvelope(null), false);
  assert.equal(isEnvelope([]), false);
  assert.equal(isEnvelope('text'), false);
});

test('axios 实例参数与抽取前一致（baseURL/timeout/JSON 头）', () => {
  const { client } = setup();
  assert.equal(client.config.baseURL, '');
  assert.equal(client.config.timeout, 15000);
  assert.deepEqual(client.config.headers, { 'Content-Type': 'application/json' });
});

test('请求拦截器：有 token 时附加 Authorization: Bearer，无 token 不附加', () => {
  const storage = makeStorage();
  const axios = makeFakeAxios();
  configureHttp({ axios, storage, eventTarget: makeEventTarget(), search: '' });
  const client = axios.instances[0];

  const withoutToken = client.requestInterceptor({ headers: {} });
  assert.equal(withoutToken.headers.Authorization, undefined);

  storage.setItem('auth_token', 'tk-123');
  const withToken = client.requestInterceptor({ headers: {} });
  assert.equal(withToken.headers.Authorization, 'Bearer tk-123');
  assert.equal(readAuthToken(), 'tk-123');
});

/* ------------------------------------------------------------------ 双形态信封解包 */

test('响应拦截器：旧信封 code===0 解包返回 data', () => {
  const { client } = setup();
  const payload = { items: [{ id: 1 }] };
  assert.deepEqual(client.responseOk({ status: 200, data: { code: 0, message: 'ok', data: payload } }), payload);
});

test('响应拦截器：统一信封 code===0 + bizCode OK 解包返回 data', () => {
  const { client } = setup();
  const payload = { taskId: 1 };
  const out = client.responseOk({
    status: 200,
    data: { code: 0, bizCode: 'OK', message: 'OK', data: payload, traceId: 'a'.repeat(32) }
  });
  assert.deepEqual(out, payload);
});

test('响应拦截器：不含 code 的响应原样返回（兼容文件/下载类响应）', () => {
  const { client } = setup();
  const body = { raw: true };
  assert.deepEqual(client.responseOk({ status: 200, data: body }), body);
  assert.equal(client.responseOk({ status: 200, data: 'plain-text' }), 'plain-text');
});

test('响应拦截器：旧信封 HTTP 200 + 非 0 code 抛错且保留 message', () => {
  const { client } = setup();
  assert.throws(
    () => client.responseOk({ status: 200, data: { code: 1, message: '任务不存在', data: null } }),
    err => {
      assert.equal(err.message, '任务不存在');
      assert.equal(err.bizCode, null);
      assert.equal(err.status, 200);
      assert.equal(err.traceId, null);
      return true;
    }
  );
});

test('响应拦截器：统一信封失败码携带 bizCode/data/status/traceId', () => {
  const { client } = setup();
  const traceId = '0123456789abcdef0123456789abcdef';
  assert.throws(
    () => client.responseOk({
      status: 200,
      data: {
        code: 409,
        bizCode: 'CONFLICT_PENDING_ITEMS',
        message: '存在未清零的阻断项',
        data: { blockingItems: [{ kind: 'PENDING_RELABEL', targetKey: 'r1' }] },
        traceId
      }
    }),
    err => {
      assert.equal(err.message, '存在未清零的阻断项');
      assert.equal(err.bizCode, 'CONFLICT_PENDING_ITEMS');
      assert.equal(err.status, 200);
      assert.equal(err.traceId, traceId);
      assert.equal(err.data.blockingItems[0].kind, 'PENDING_RELABEL');
      return true;
    }
  );
});

/* ------------------------------------------------------------------ HTTP 错误分支 */

test('错误分支：HTTP 409 统一信封映射 bizCode/data/status/traceId，message 取响应体', async () => {
  const { client } = setup();
  const traceId = 'f'.repeat(32);
  await assert.rejects(
    () => client.responseErr({
      message: 'Request failed with status code 409',
      response: {
        status: 409,
        data: {
          code: 409,
          bizCode: 'CONFLICT_VERSION_STALE',
          message: '版本已变更，请刷新重载',
          data: { expected: 1, current: 2, field: 'layoutVersion' },
          traceId
        }
      }
    }),
    err => {
      assert.equal(err.message, '版本已变更，请刷新重载');
      assert.equal(err.bizCode, 'CONFLICT_VERSION_STALE');
      assert.equal(err.status, 409);
      assert.equal(err.traceId, traceId);
      assert.equal(err.data.field, 'layoutVersion');
      assert.equal(err.isNetworkError, false);
      return true;
    }
  );
});

test('错误分支：旧版 fail()（HTTP 200 + code 1）同样按失败处理', async () => {
  const { client } = setup();
  await assert.rejects(
    () => client.responseErr({
      message: 'Request failed with status code 200',
      response: { status: 200, data: { code: 1, message: '无权限', data: null } }
    }),
    err => {
      assert.equal(err.message, '无权限');
      assert.equal(err.bizCode, null);
      assert.equal(err.status, 200);
      return true;
    }
  );
});

test('错误分支：401 清 auth_token 并派发 auth:unauthorized', async () => {
  const storage = makeStorage({ auth_token: 'tk-abc' });
  const eventTarget = makeEventTarget();
  const axios = makeFakeAxios();
  configureHttp({ axios, storage, eventTarget, search: '' });
  const client = axios.instances[0];

  await assert.rejects(() => client.responseErr({
    message: 'Unauthorized',
    response: {
      status: 401,
      data: { code: 401, bizCode: 'AUTH_EXPIRED', message: '登录已过期', data: null, traceId: 'b'.repeat(32) }
    }
  }), err => err.status === 401 && err.bizCode === 'AUTH_EXPIRED');

  assert.equal(storage.getItem('auth_token'), null);
  assert.equal(eventTarget.events.length, 1);
  assert.equal(eventTarget.events[0].type, 'auth:unauthorized');
});

test('错误分支：无 response 视为网络错误（isNetworkError=true，不派发 401）', async () => {
  const { client, eventTarget } = setup();
  await assert.rejects(
    () => client.responseErr({ message: 'Network Error' }),
    err => {
      assert.equal(err.message, 'Network Error');
      assert.equal(err.status, null);
      assert.equal(err.isNetworkError, true);
      return true;
    }
  );
  assert.equal(eventTarget.events.length, 0);
});

test('toHttpError：响应体无 traceId 时回落 X-Trace-Id 响应头', () => {
  const err = toHttpError({
    message: 'boom',
    response: { status: 500, data: { code: 500, bizCode: 'INTERNAL_ERROR', message: '服务器内部错误' }, headers: { 'x-trace-id': 'c'.repeat(32) } }
  });
  assert.equal(err.traceId, 'c'.repeat(32));
  assert.equal(err.bizCode, 'INTERNAL_ERROR');
});

test('unwrapEnvelope 与 createHttpError 单独可用（无 axios 依赖）', () => {
  assert.deepEqual(unwrapEnvelope({ code: 0, data: { a: 1 } }, 200), { a: 1 });
  assert.deepEqual(unwrapEnvelope({ a: 1 }, 200), { a: 1 });
  const err = createHttpError({ message: 'x', bizCode: 'B', data: { d: 1 }, status: 409, traceId: 't' });
  assert.equal(err.name, 'HttpError');
  assert.equal(err.status, 409);
  assert.equal(err.bizCode, 'B');
  assert.deepEqual(err.data, { d: 1 });
});

/* ------------------------------------------------------------------ http 方法映射 */

test('http.get/delete/post/put/patch 透传 url/data/config 到 axios', async () => {
  const { axios } = setup();
  await http.get('/tasks', { params: { page: 1 } });
  await http.delete('/labels/p1');
  await http.post('/tasks', { name: 't1' });
  await http.put('/tasks/1', { name: 't2' });
  await http.patch('/tasks/1', { name: 't3' });
  await http.post('/documents/parse', 'form', { headers: { 'Content-Type': 'multipart/form-data' } });

  const calls = axios.calls;
  assert.deepEqual(calls[0], { method: 'GET', url: '/tasks', config: { params: { page: 1 } } });
  assert.deepEqual(calls[1], { method: 'DELETE', url: '/labels/p1', config: undefined });
  assert.equal(calls[2].method, 'POST');
  assert.equal(calls[2].url, '/tasks');
  assert.deepEqual(calls[2].data, { name: 't1' });
  assert.equal(calls[3].method, 'PUT');
  assert.equal(calls[4].method, 'PATCH');
  assert.equal(calls[5].data, 'form');
  assert.deepEqual(calls[5].headers, { 'Content-Type': 'multipart/form-data' });
});

test('未开启 mock 时 GET /auth/me 直通真实后端（默认关闭）', async () => {
  const { axios } = setup();
  await request('GET', '/auth/me');
  assert.equal(axios.calls.length, 1);
  assert.equal(axios.calls[0].url, '/auth/me');
});

/* ------------------------------------------------------------------ mock 开关 */

test('?mock=1 时被覆盖路径走 mock（不触发 axios），默认关闭', async () => {
  const storage = makeStorage();
  const axios = makeFakeAxios();
  configureHttp({ axios, storage, eventTarget: makeEventTarget(), search: '?mock=1' });

  const dto = await http.post(
    '/tasks/1/documents/2/proposition-versions/finalize',
    { baseVersion: 0 },
    { headers: { [IDEMPOTENCY_HEADER]: 'key-1' } }
  );
  assert.equal(dto.status, 'FROZEN');
  assert.equal(dto.stage, 'PROPOSITION');
  assert.equal(axios.calls.length, 0);
});

test('mock 失败信封映射为带 bizCode/status/traceId 的错误（traceId 32 位 hex）', async () => {
  const axios = makeFakeAxios();
  configureHttp({ axios, storage: makeStorage(), eventTarget: makeEventTarget(), search: '?mock=1' });

  await assert.rejects(
    () => http.post('/tasks/1/documents/2/proposition-versions/finalize', { baseVersion: 0 }),
    err => {
      assert.equal(err.status, 422);
      assert.equal(err.bizCode, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED');
      assert.match(err.traceId, /^[0-9a-f]{32}$/);
      assert.equal(err.data.issues[0].bizCode, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED');
      return true;
    }
  );
  assert.equal(axios.calls.length, 0);
});

test('?mock=0 优先于 localStorage.laas_mock=1（关闭 mock）', async () => {
  const storage = makeStorage({ laas_mock: '1' });
  const axios = makeFakeAxios();
  configureHttp({ axios, storage, eventTarget: makeEventTarget(), search: '?mock=0' });

  await http.post('/tasks/1/exports', { format: 'JSON' });
  assert.equal(axios.calls.length, 1);
});

test('仅 localStorage.laas_mock=1 也开启 mock', async () => {
  const storage = makeStorage({ laas_mock: '1' });
  const axios = makeFakeAxios();
  configureHttp({ axios, storage, eventTarget: makeEventTarget(), search: '' });

  const dto = await http.get('/tasks/1/exports');
  assert.ok(Array.isArray(dto.items));
  assert.equal(axios.calls.length, 0);
});

/* ------------------------------------------------------------------ 幂等键工具 */

test('newIdempotencyKey：1–64 字符、非空、两次不同', () => {
  const a = newIdempotencyKey();
  const b = newIdempotencyKey();
  assert.ok(a.length > 0 && a.length <= MAX_IDEMPOTENCY_KEY_LENGTH);
  assert.notEqual(a, b);
  assert.match(a, /^[0-9a-f]+$/);
  const prefixed = newIdempotencyKey('export');
  assert.ok(prefixed.startsWith('export-'));
  assert.ok(prefixed.length <= MAX_IDEMPOTENCY_KEY_LENGTH);
});

test('idempotencyHeaders 与 randomHex 形状', () => {
  assert.deepEqual(idempotencyHeaders('k1'), { 'Idempotency-Key': 'k1' });
  assert.match(randomHex(32), /^[0-9a-f]{32}$/);
  assert.match(randomHex(64), /^[0-9a-f]{64}$/);
});

test('withIdempotency：网络错误按同一 key 重试一次，业务错误不重试', async () => {
  const keys = [];
  const network = withIdempotency(async key => {
    keys.push(key);
    if (keys.length === 1) {
      const err = new Error('Network Error');
      err.isNetworkError = true;
      throw err;
    }
    return 'ok';
  });
  assert.equal(await network.run(), 'ok');
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.equal(network.headers['Idempotency-Key'], network.key);

  let businessCalls = 0;
  const business = withIdempotency(async () => {
    businessCalls += 1;
    throw createHttpError({ message: '冲突', status: 409, bizCode: 'CONFLICT_PENDING_ITEMS' });
  }, 'fixed-key');
  await assert.rejects(() => business.run(), err => err.bizCode === 'CONFLICT_PENDING_ITEMS');
  assert.equal(businessCalls, 1);
  assert.equal(business.key, 'fixed-key');
});

test('getHttpClient 惰性创建与 resetHttpClient 复位（单测隔离）', () => {
  resetHttpClient();
  const axios = makeFakeAxios();
  configureHttp({ axios, storage: makeStorage(), eventTarget: makeEventTarget(), search: '' });
  assert.equal(getHttpClient(), axios.instances[0]);
  resetHttpClient();
});
