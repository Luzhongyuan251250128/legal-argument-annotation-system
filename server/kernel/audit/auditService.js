'use strict';

/**
 * 审计服务（9 类业务事件 + ACCESS_DENIED；只增不改；见 docs/specs/kernel-domain.md §3.4、KD-Q1 §1.4）。
 *
 * - `record(tx, event) -> Promise<{auditId}>`：用调用方 `tx`（与业务同事务），DB 异常**向上冒泡**（随事务回滚→500）；
 * - `recordDeniedOutsideTx(conn, event)` / `recordOutsideTx(conn, event)`：`conn` 缺失回退工厂注入的 `pool`，
 *   返回 `undefined`，内部异常仅 `console.error` 不外抛（不阻塞主响应）；
 * - `traceId` 兜底：`event.traceId`（合法 32 hex，转小写）→ `getCurrentTraceId()` → `newTraceId()`，恒写 32 位小写 hex。
 */

const { createAuditRepo, AUDIT_EVENT_TYPES, AUDIT_RESULTS } = require('./auditRepo');
const { newTraceId } = require('../http/errors');
const { getCurrentTraceId } = require('../http/handlers');

const TRACE_ID_PATTERN = /^[0-9a-f]{32}$/i;
const MAX_ACTION_LENGTH = 64;
const MAX_OPERATOR_ROLE_LENGTH = 32;
const MAX_ENTITY_TYPE_LENGTH = 32;
const MAX_IP_LENGTH = 45;

/** 合法 32 hex → 小写；否则 null */
function normalizeTraceId(value) {
  if (typeof value !== 'string') return null;
  return TRACE_ID_PATTERN.test(value) ? value.toLowerCase() : null;
}

/**
 * 校验并归一化事件 → 13 字段审计行。
 * 必填：`eventType/action/operatorId/entityType/result`（`operatorId` 值可为 `null`，但键必须存在）。
 * @param {any} event
 */
function normalizeEvent(event) {
  if (!event || typeof event !== 'object') throw new TypeError('audit event must be an object');

  if (!AUDIT_EVENT_TYPES.includes(event.eventType)) {
    throw new TypeError(`audit event.eventType must be one of [${AUDIT_EVENT_TYPES.join(', ')}], got ${String(event.eventType)}`);
  }
  if (typeof event.action !== 'string' || event.action === '') {
    throw new TypeError('audit event.action must be a non-empty string');
  }
  if (event.action.length > MAX_ACTION_LENGTH) {
    throw new TypeError(`audit event.action must be ≤${MAX_ACTION_LENGTH} chars`);
  }
  if (!('operatorId' in event) || event.operatorId === undefined) {
    throw new TypeError('audit event.operatorId is required (value may be null)');
  }
  if (event.operatorId !== null && typeof event.operatorId !== 'number') {
    throw new TypeError('audit event.operatorId must be a number or null');
  }
  if (typeof event.entityType !== 'string' || event.entityType === '') {
    throw new TypeError('audit event.entityType must be a non-empty string');
  }
  if (event.entityType.length > MAX_ENTITY_TYPE_LENGTH) {
    throw new TypeError(`audit event.entityType must be ≤${MAX_ENTITY_TYPE_LENGTH} chars`);
  }
  if (!AUDIT_RESULTS.includes(event.result)) {
    throw new TypeError(`audit event.result must be one of [${AUDIT_RESULTS.join(', ')}], got ${String(event.result)}`);
  }
  if (event.operatorRole !== undefined && event.operatorRole !== null) {
    if (typeof event.operatorRole !== 'string' || event.operatorRole.length > MAX_OPERATOR_ROLE_LENGTH) {
      throw new TypeError(`audit event.operatorRole must be a string ≤${MAX_OPERATOR_ROLE_LENGTH} chars or null`);
    }
  }
  if (event.ip !== undefined && event.ip !== null) {
    if (typeof event.ip !== 'string' || event.ip.length > MAX_IP_LENGTH) {
      throw new TypeError(`audit event.ip must be a string ≤${MAX_IP_LENGTH} chars or null`);
    }
  }

  const traceId = normalizeTraceId(event.traceId) || normalizeTraceId(getCurrentTraceId()) || newTraceId();

  return {
    eventType: event.eventType,
    action: event.action,
    operatorId: event.operatorId,
    operatorRole: event.operatorRole === undefined ? null : event.operatorRole,
    taskId: event.taskId === undefined ? null : event.taskId,
    taskDocumentId: event.taskDocumentId === undefined ? null : event.taskDocumentId,
    entityType: event.entityType,
    entityId: event.entityId === undefined ? null : event.entityId,
    before: event.before === undefined ? null : event.before,
    after: event.after === undefined ? null : event.after,
    result: event.result,
    traceId,
    ip: event.ip === undefined ? null : event.ip,
  };
}

/**
 * @param {{ pool: { query: Function } }} deps 工厂注入的连接池（`recordDeniedOutsideTx/recordOutsideTx` 的 conn 缺失回退）
 */
function createAuditService(deps) {
  const { pool } = deps || {};
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('createAuditService({ pool }) requires a pool with query()');
  }
  const repo = createAuditRepo();

  /**
   * 同事务写入（失败即冒泡，随业务事务回滚）。
   * @param {any} tx
   * @param {any} event
   * @returns {Promise<{auditId: number}>}
   */
  async function record(tx, event) {
    if (!tx || typeof tx.query !== 'function') throw new TypeError('auditService.record(tx, event) requires a tx with query()');
    const row = normalizeEvent(event);
    return repo.append(tx, row);
  }

  /**
   * 独立连接写入（拒绝/失败/只读查阅）；`conn` 缺失回退 `pool`；内部异常仅运行日志。
   * @param {any} conn
   * @param {any} event
   * @returns {Promise<undefined>}
   */
  async function recordOutside(conn, event) {
    try {
      const row = normalizeEvent(event);
      const target = conn && typeof conn.query === 'function' ? conn : pool;
      await repo.appendDetached(target, row);
    } catch (err) {
      console.error('[kernel/audit] outside-tx audit write failed:', err && err.message ? err.message : err);
    }
    return undefined;
  }

  /** 拒绝事件（401/403：`ACCESS_DENIED` / `DENIED`）独立连接写入 */
  async function recordDeniedOutsideTx(conn, event) {
    return recordOutside(conn, event);
  }

  /** 只读查阅（`RESULT_VIEW`）/失败等独立连接写入 */
  async function recordOutsideTx(conn, event) {
    return recordOutside(conn, event);
  }

  return { record, recordDeniedOutsideTx, recordOutsideTx };
}

module.exports = { createAuditService, normalizeEvent };
