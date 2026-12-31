'use strict';

/**
 * Express 中间件与处理器（冻结契约，见 docs/specs/kernel-domain.md §3.1）。
 *
 * - `traceMiddleware(req, res, next)`：入站 `X-Trace-Id` 合法（`/^[0-9a-f]{32}$/i`）则复用并转小写，否则重建；
 *   写 `req.traceId`、回写响应头 `X-Trace-Id`，并以 AsyncLocalStorage 保存本次请求上下文。
 * - `runWithTrace(traceId, fn)` / `getCurrentTraceId()`：上下文读写（供 AuditService 兜底）。
 * - `notFoundHandler(req, res)`：404 `NOT_FOUND_TASK` + `data:{method, path}`。
 * - `errorHandler(err, req, res, next)`：`headersSent` 交还 `next(err)`，否则 `send(res, err, req.traceId)`。
 */

const { AsyncLocalStorage } = require('node:async_hooks');
const { ServiceResult, newTraceId } = require('./errors');
const { send } = require('./response');

const TRACE_ID_PATTERN = /^[0-9a-f]{32}$/i;
const traceStorage = new AsyncLocalStorage();

/**
 * 合法 32 位 hex（大小写不敏感）→ 小写；否则 null。
 * @param {any} value
 * @returns {string|null}
 */
function normalizeTraceId(value) {
  if (typeof value !== 'string') return null;
  return TRACE_ID_PATTERN.test(value) ? value.toLowerCase() : null;
}

/**
 * 读取请求头中的 X-Trace-Id（兼容大小写与数组值）。
 * @param {any} req
 */
function readIncomingTraceId(req) {
  if (!req || !req.headers) return null;
  const raw = req.headers['x-trace-id'] !== undefined ? req.headers['x-trace-id'] : req.headers['X-Trace-Id'];
  if (Array.isArray(raw)) return raw.length ? raw[0] : null;
  return raw;
}

/**
 * 请求上下文中间件。
 * @param {any} req
 * @param {any} res
 * @param {Function} [next]
 * @returns {any} 有 next 时返回 next() 的返回值；否则返回 traceId
 */
function traceMiddleware(req, res, next) {
  const traceId = normalizeTraceId(readIncomingTraceId(req)) || newTraceId();
  if (req) req.traceId = traceId;
  if (res && typeof res.setHeader === 'function') {
    try {
      res.setHeader('X-Trace-Id', traceId);
    } catch (err) {
      /* 测试替身可能不支持 setHeader；忽略 */
    }
  }
  const store = { traceId };
  if (typeof next === 'function') {
    return traceStorage.run(store, () => next());
  }
  return traceId;
}

/**
 * 在指定 traceId 的上下文中执行 fn（供非请求链路/单测使用）。
 * @template T
 * @param {string} traceId
 * @param {() => T} fn
 * @returns {T}
 */
function runWithTrace(traceId, fn) {
  const id = normalizeTraceId(traceId) || newTraceId();
  return traceStorage.run({ traceId: id }, fn);
}

/**
 * 当前异步上下文中的 traceId；无上下文返回 null。
 * @returns {string|null}
 */
function getCurrentTraceId() {
  const store = traceStorage.getStore();
  return store && typeof store.traceId === 'string' ? store.traceId : null;
}

/**
 * 404 兜底处理器（复用 404 码，不新增码）。
 * @param {any} req
 * @param {any} res
 */
function notFoundHandler(req, res) {
  const method = req && typeof req.method === 'string' ? req.method : '';
  const path = req
    ? typeof req.path === 'string'
      ? req.path
      : typeof req.url === 'string'
        ? req.url
        : ''
    : '';
  const traceId = req && typeof req.traceId === 'string' && req.traceId !== '' ? req.traceId : newTraceId();
  const result = ServiceResult.fail(404, 'NOT_FOUND_TASK', '未找到资源', { method, path }, traceId);
  return send(res, result, traceId);
}

/**
 * 统一错误处理器。
 * @param {any} err
 * @param {any} req
 * @param {any} res
 * @param {Function} [next]
 */
function errorHandler(err, req, res, next) {
  if (res && res.headersSent) {
    return typeof next === 'function' ? next(err) : undefined;
  }
  const traceId = req && typeof req.traceId === 'string' && req.traceId !== '' ? req.traceId : undefined;
  return send(res, err, traceId);
}

module.exports = {
  traceMiddleware,
  runWithTrace,
  getCurrentTraceId,
  notFoundHandler,
  errorHandler,
};
