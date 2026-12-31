'use strict';

/**
 * 模块内共享的审计/结果小工具（backend-modules 自用，非 kernel 能力复制）。
 *
 * 只做两件事：
 * 1. `auditAccessDenied`：401/403 拒绝写 `ACCESS_DENIED / access.denied / DENIED`（外置连接，
 *    经 kernel `AuditService.recordDeniedOutsideTx`，本文件不写 SQL、不拼信封）；
 * 2. `normalizeOperator` / `toIso`：operator 上下文与时间字段归一化（各模块复用，避免重复实现）。
 */

/** operator 归一化：允许传 number（userId）或 `{userId, traceId, ip}`。 */
function normalizeOperator(operator) {
  if (typeof operator === 'number') return { userId: operator, traceId: '', ip: null };
  if (operator && typeof operator === 'object') {
    return {
      userId: operator.userId === undefined ? null : operator.userId,
      traceId: typeof operator.traceId === 'string' ? operator.traceId : '',
      ip: operator.ip === undefined ? null : operator.ip,
    };
  }
  return { userId: null, traceId: '', ip: null };
}

/** 时间列 → ISO 8601 字符串或 null。 */
function toIso(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return String(value);
}

/**
 * 401/403 拒绝审计（外置连接，不阻断主流程）。
 *
 * @param {{recordDeniedOutsideTx: Function}} auditService kernel AuditService
 * @param {object} conn 独立连接/连接池（可传 pool）
 * @param {{operatorId:number|null, taskId?:number|null, taskDocumentId?:number|null, entityType?:string,
 *   entityId?:number|null, traceId?:string, ip?:string|null, before?:any, after?:any}} ctx
 */
async function auditAccessDenied(auditService, conn, ctx) {
  if (!auditService || typeof auditService.recordDeniedOutsideTx !== 'function') return;
  await auditService.recordDeniedOutsideTx(conn, {
    eventType: 'ACCESS_DENIED',
    action: 'access.denied',
    operatorId: ctx.operatorId === undefined ? null : ctx.operatorId,
    operatorRole: ctx.operatorRole === undefined ? null : ctx.operatorRole,
    taskId: ctx.taskId === undefined ? null : ctx.taskId,
    taskDocumentId: ctx.taskDocumentId === undefined ? null : ctx.taskDocumentId,
    entityType: ctx.entityType === undefined ? 'task' : ctx.entityType,
    entityId: ctx.entityId === undefined ? null : ctx.entityId,
    before: ctx.before === undefined ? null : ctx.before,
    after: ctx.after === undefined ? null : ctx.after,
    result: 'DENIED',
    traceId: ctx.traceId,
    ip: ctx.ip === undefined ? null : ctx.ip,
  });
}

/**
 * 业务失败审计（外置连接）：401/403 → `ACCESS_DENIED / access.denied / DENIED`（spec §3.6 统一规则）；
 * 409 → DENIED（除非显式 REJECTED）；422/500 → FAILED。
 *
 * @param {{recordDeniedOutsideTx: Function}} auditService
 * @param {object} conn
 * @param {{status?:number, eventType:string, action:string, operatorId:number|null, operatorRole?:string|null,
 *   taskId?:number|null, taskDocumentId?:number|null, entityType:string, entityId?:number|null,
 *   before?:any, after?:any, result:string, traceId?:string, ip?:string|null}} event
 */
async function auditBusinessFailure(auditService, conn, event) {
  if (!auditService || typeof auditService.recordDeniedOutsideTx !== 'function') return;
  const isAccessDenied = event.status === 401 || event.status === 403;
  await auditService.recordDeniedOutsideTx(conn, {
    ...event,
    eventType: isAccessDenied ? 'ACCESS_DENIED' : event.eventType,
    action: isAccessDenied ? 'access.denied' : event.action,
    result: isAccessDenied ? 'DENIED' : event.result,
    operatorRole: event.operatorRole === undefined ? null : event.operatorRole,
    taskId: event.taskId === undefined ? null : event.taskId,
    taskDocumentId: event.taskDocumentId === undefined ? null : event.taskDocumentId,
    entityId: event.entityId === undefined ? null : event.entityId,
    before: event.before === undefined ? null : event.before,
    after: event.after === undefined ? null : event.after,
  });
}

/** 生成业务短码（task_code / doc_code）；长度 ≤32。 */
function generateCode(prefix) {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${stamp}${rand}`.slice(0, 32);
}

module.exports = { normalizeOperator, toIso, auditAccessDenied, auditBusinessFailure, generateCode };
