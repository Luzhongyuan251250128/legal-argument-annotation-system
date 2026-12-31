/**
 * LAAS 前端 HTTP 层（P1 抽取自 frontend/index.html:4257-4316）
 *
 * 保留抽取前的行为与契约：
 * - `API_BASE=''`（同域部署）、`resolveDownloadUrl(url)`；
 * - `auth_token` 键名、`auth:unauthorized` 事件名不变；请求头自动附加 `Authorization: Bearer <token>`；
 * - 响应 `code === 0` 解包返回 `data`，非 0 抛错（`e.message` 语义不变）。
 *
 * P1 起新增（spec §2.2 技术债 3、§4.1、FE-Q1 #6）：
 * - 双形态信封兼容：新统一信封 `{code,bizCode,message,data,traceId}` 与旧 `{code,message,data}`
 *   一律以 `code === 0` 判成功；不含 `code` 的响应原样返回（兼容未迁移旧路由与文件/下载类响应）；
 * - 失败统一为 `Error` 并挂 `bizCode`/`data`/`status`/`traceId`（保留 `message`，旧页面只读 `e.message` 不受影响）；
 * - `401` 仍清 `auth_token` 并派发 `auth:unauthorized`；
 * - `newIdempotencyKey()`（≤64 字符）与 `withIdempotency()` 占位（P2 起新提交类接口启用，当前无调用方）；
 * - `?mock=1` / `localStorage.laas_mock=1` 时仅 `api/mock/` 覆盖的路径走 mock，默认关闭（spec §4.5）。
 *
 * 浏览器与 Node 均可 import：不裸 `import 'axios'`，不直接读 `localStorage`/`window`，
 * 由 `configureHttp()`/`createHttpClient()` 注入（浏览器默认取全局 `axios`/`localStorage`/`window`）。
 */
import { configureMockEnv, isMockEnabled, resolveMockRequest } from './mock/index.js';

/** 后端基址：同域部署填 ''；前后端不同域时填后端地址 */
export const API_BASE = '';

/** 登录态存储键（不得更名） */
export const AUTH_TOKEN_KEY = 'auth_token';

/** 401 事件名（不得更名） */
export const AUTH_UNAUTHORIZED_EVENT = 'auth:unauthorized';

/** 请求超时（与抽取前一致） */
export const HTTP_TIMEOUT_MS = 15000;

/** 幂等键请求头与长度上限（设计 §6.1、BE-Q2 #4） */
export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const MAX_IDEMPOTENCY_KEY_LENGTH = 64;

/**
 * 把后端返回的下载地址解析为可访问的完整 URL。
 * 后端已返回完整 http(s) URL 直接使用；相对路径拼上 API_BASE；同域部署时行为与抽取前一致。
 * @param {string} url
 * @param {string} [base]
 * @returns {string}
 */
export function resolveDownloadUrl(url, base = API_BASE) {
  if (!url) return '';
  const s = String(url);
  if (/^https?:\/\//i.test(s)) return s;
  const prefix = (base || '').replace(/\/+$/, '');
  return prefix + (s.charAt(0) === '/' ? s : '/' + s);
}

/**
 * 是否为响应信封（含 `code` 字段的普通对象）。
 * @param {*} body
 * @returns {boolean}
 */
export function isEnvelope(body) {
  return !!body && typeof body === 'object' && !Array.isArray(body) && 'code' in body;
}

/**
 * 构造带业务字段的错误对象（`message` 语义与抽取前 `new Error(msg)` 一致）。
 * @param {{message?:string,bizCode?:string|null,data?:*,status?:number|null,traceId?:string|null,isNetworkError?:boolean}} info
 * @returns {Error}
 */
export function createHttpError(info = {}) {
  const err = new Error(info.message || '请求失败');
  err.name = 'HttpError';
  err.bizCode = info.bizCode === undefined ? null : info.bizCode;
  err.data = info.data === undefined ? null : info.data;
  err.status = info.status === undefined ? null : info.status;
  err.traceId = info.traceId === undefined ? null : info.traceId;
  err.isNetworkError = !!info.isNetworkError;
  return err;
}

function pickErrorData(body) {
  if (body && typeof body === 'object' && !Array.isArray(body) && 'data' in body) return body.data;
  return null;
}

/**
 * 解包成功响应：信封 `code === 0` 返回 `data`；非 0 抛出携带 `bizCode/data/status/traceId` 的错误；
 * 不含 `code` 的响应原样返回。
 * @param {*} body 响应体
 * @param {number|null} [httpStatus] HTTP 状态
 * @returns {*} 业务 DTO
 */
export function unwrapEnvelope(body, httpStatus) {
  if (!isEnvelope(body)) return body;
  if (body.code === 0) return body.data;
  throw createHttpError({
    message: body.message || '业务错误',
    bizCode: body.bizCode === undefined ? null : body.bizCode,
    data: pickErrorData(body),
    status: httpStatus === undefined || httpStatus === null
      ? (typeof body.code === 'number' ? body.code : null)
      : httpStatus,
    traceId: body.traceId === undefined ? null : body.traceId
  });
}

/**
 * 把 axios 异常映射为统一错误（统一信封与旧信封同形处理）。
 * 无 `response` 视为网络错误（`isNetworkError=true`），写请求不自动重试。
 * @param {*} err
 * @returns {Error}
 */
export function toHttpError(err) {
  if (err && err.name === 'HttpError') return err;
  const response = err && err.response ? err.response : null;
  const status = response && typeof response.status === 'number' ? response.status : null;
  const body = response ? response.data : null;
  const headers = response && response.headers ? response.headers : null;
  const headerTraceId = headers ? (headers['x-trace-id'] || headers['X-Trace-Id'] || null) : null;
  const message = (body && typeof body === 'object' && body.message)
    || (err && err.message)
    || '网络请求失败';
  return createHttpError({
    message,
    bizCode: isEnvelope(body) && body.bizCode !== undefined ? body.bizCode : null,
    data: pickErrorData(body),
    status,
    traceId: (body && typeof body === 'object' && body.traceId) || headerTraceId || null,
    isNetworkError: !response
  });
}

/* ---------------------------------------------------------------------------
 * 运行期环境（浏览器默认取全局对象；Node 单测通过 configureHttp 注入）
 * ------------------------------------------------------------------------- */

const runtimeEnv = { storage: null, eventTarget: null };

function detectStorage() {
  try {
    return typeof globalThis !== 'undefined' && globalThis.localStorage ? globalThis.localStorage : null;
  } catch (e) {
    return null;
  }
}

function detectEventTarget() {
  return typeof globalThis !== 'undefined' && globalThis.window ? globalThis.window : null;
}

/** @returns {Storage|null} */
export function getStorage() {
  return runtimeEnv.storage || detectStorage();
}

/** @returns {Window|EventTarget|null} */
export function getEventTarget() {
  return runtimeEnv.eventTarget || detectEventTarget();
}

/** 读取登录 token */
export function readAuthToken() {
  const storage = getStorage();
  return storage ? storage.getItem(AUTH_TOKEN_KEY) : null;
}

/** 清除登录 token（401 时调用） */
export function clearAuthToken() {
  const storage = getStorage();
  if (storage) storage.removeItem(AUTH_TOKEN_KEY);
}

/** 派发 `auth:unauthorized`（401 时调用） */
export function notifyUnauthorized() {
  const target = getEventTarget();
  if (target && typeof target.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    target.dispatchEvent(new CustomEvent(AUTH_UNAUTHORIZED_EVENT));
  }
}

function handleUnauthorized() {
  clearAuthToken();
  notifyUnauthorized();
}

/* ---------------------------------------------------------------------------
 * axios 实例与拦截器
 * ------------------------------------------------------------------------- */

/**
 * 创建 axios 实例（含 JWT 注入与双形态信封拦截器）。
 * @param {{axios?:object, baseURL?:string, timeout?:number}} [options]
 * @returns {object} axios 实例
 */
export function createHttpClient(options = {}) {
  const axiosLib = options.axios || (typeof globalThis !== 'undefined' ? globalThis.axios : null);
  if (!axiosLib || typeof axiosLib.create !== 'function') {
    throw new Error('axios 未加载：请检查 index.html 的 axios CDN 脚本');
  }
  const baseURL = options.baseURL === undefined ? API_BASE : options.baseURL;
  const instance = axiosLib.create({
    baseURL,
    timeout: options.timeout === undefined ? HTTP_TIMEOUT_MS : options.timeout,
    headers: { 'Content-Type': 'application/json' }
  });

  // 请求头自动附加 token
  instance.interceptors.request.use(cfg => {
    const token = readAuthToken();
    if (token) cfg.headers.Authorization = 'Bearer ' + token;
    return cfg;
  }, err => Promise.reject(err));

  // 统一解包：code === 0 返回 data；401 触发登出
  instance.interceptors.response.use(
    res => unwrapEnvelope(res.data, res.status),
    err => {
      const mapped = toHttpError(err);
      if (mapped.status === 401) handleUnauthorized();
      return Promise.reject(mapped);
    }
  );

  return instance;
}

let client = null;

/**
 * 配置并重建 HTTP 客户端（单测注入 fake axios/storage/eventTarget；浏览器零参调用亦可）。
 * @param {{axios?:object, baseURL?:string, timeout?:number, storage?:*, eventTarget?:*, search?:string}} [options]
 * @returns {object} axios 实例
 */
export function configureHttp(options = {}) {
  if (options.storage !== undefined) runtimeEnv.storage = options.storage;
  if (options.eventTarget !== undefined) runtimeEnv.eventTarget = options.eventTarget;
  configureMockEnv({
    search: options.search,
    storage: options.storage
  });
  client = createHttpClient(options);
  return client;
}

/** 取（必要时惰性创建）浏览器默认客户端 */
export function getHttpClient() {
  if (!client) client = createHttpClient();
  return client;
}

/** 重置单例与运行期环境（仅单测使用） */
export function resetHttpClient() {
  client = null;
  runtimeEnv.storage = null;
  runtimeEnv.eventTarget = null;
  configureMockEnv(null);
}

/* ---------------------------------------------------------------------------
 * 请求入口：mock 命中优先，其余直通真实后端
 * ------------------------------------------------------------------------- */

function settleMock(hit) {
  const status = hit && typeof hit.status === 'number' ? hit.status : 200;
  const body = hit ? hit.body : null;
  if (status >= 200 && status < 300) {
    try {
      return Promise.resolve(unwrapEnvelope(body, status));
    } catch (err) {
      return Promise.reject(err);
    }
  }
  const mapped = createHttpError({
    message: (body && body.message) || '请求失败',
    bizCode: isEnvelope(body) && body.bizCode !== undefined ? body.bizCode : null,
    data: pickErrorData(body),
    status,
    traceId: body && body.traceId ? body.traceId : null
  });
  if (status === 401) handleUnauthorized();
  return Promise.reject(mapped);
}

/**
 * 统一请求入口。
 * @param {string} method
 * @param {string} url
 * @param {*} [data] 请求体
 * @param {object} [config] axios 配置（params/headers 等）
 * @returns {Promise<*>} 解包后的业务 DTO
 */
export function request(method, url, data, config) {
  const verb = String(method || 'GET').toUpperCase();
  if (isMockEnabled()) {
    const hit = resolveMockRequest({
      method: verb,
      url,
      data,
      params: config && config.params,
      headers: (config && config.headers) || {}
    });
    if (hit) return settleMock(hit);
  }
  const instance = getHttpClient();
  if (verb === 'GET' || verb === 'HEAD') return instance.get(url, config);
  if (verb === 'DELETE') return instance.delete(url, config);
  return instance.request({ ...(config || {}), method: verb, url, data });
}

/** 与抽取前 `http` 同形的方法集（get/post/put/patch/delete） */
export const http = {
  request,
  get: (url, config) => request('GET', url, undefined, config),
  delete: (url, config) => request('DELETE', url, undefined, config),
  post: (url, data, config) => request('POST', url, data, config),
  put: (url, data, config) => request('PUT', url, data, config),
  patch: (url, data, config) => request('PATCH', url, data, config)
};

/* ---------------------------------------------------------------------------
 * 幂等键（P2 起提交类接口启用；P1 仅提供工具与占位，不改任何现有调用）
 * ------------------------------------------------------------------------- */

/**
 * 生成指定长度的随机小写 hex 串（优先 `crypto.getRandomValues`）。
 * @param {number} [length]
 * @returns {string}
 */
export function randomHex(length = 32) {
  const n = Math.max(1, Math.floor(length));
  const cryptoLib = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  if (cryptoLib && typeof cryptoLib.getRandomValues === 'function') {
    const bytes = new Uint8Array(Math.ceil(n / 2));
    cryptoLib.getRandomValues(bytes);
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, n);
  }
  let out = '';
  while (out.length < n) out += Math.floor(Math.random() * 16).toString(16);
  return out.slice(0, n);
}

/**
 * 生成幂等键（1–64 字符，满足 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED` 约束）。
 * @param {string} [prefix] 可选前缀（仅保留字母数字下划线连字符）
 * @returns {string}
 */
export function newIdempotencyKey(prefix = '') {
  const cryptoLib = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  const raw = cryptoLib && typeof cryptoLib.randomUUID === 'function'
    ? String(cryptoLib.randomUUID()).replace(/-/g, '')
    : randomHex(32);
  const head = prefix ? String(prefix).replace(/[^A-Za-z0-9_-]/g, '') + '-' : '';
  return (head + raw).slice(0, MAX_IDEMPOTENCY_KEY_LENGTH);
}

/**
 * 幂等键请求头。
 * @param {string} key
 * @returns {Record<string,string>}
 */
export function idempotencyHeaders(key) {
  return { [IDEMPOTENCY_HEADER]: key };
}

/**
 * 幂等提交占位（spec §5 P1 第 1 条：暂不启用新接口）。
 * 语义：同一幂等键重放；仅网络错误（无响应）按同一 key 重试一次，业务失败不重试。
 * @template T
 * @param {(key:string)=>Promise<T>} send 发起请求的函数（接收幂等键）
 * @param {string} [existingKey] 已有幂等键（重试复用）
 * @returns {{key:string, headers:Record<string,string>, run:()=>Promise<T>}}
 */
export function withIdempotency(send, existingKey) {
  const key = existingKey
    ? String(existingKey).slice(0, MAX_IDEMPOTENCY_KEY_LENGTH)
    : newIdempotencyKey();
  return {
    key,
    headers: idempotencyHeaders(key),
    async run() {
      try {
        return await send(key);
      } catch (err) {
        if (err && err.isNetworkError) return await send(key);
        throw err;
      }
    }
  };
}
