'use strict';

/**
 * 审计仓储（只增不改；见 docs/specs/kernel-domain.md §3.4、KD-Q1 §1.4、KD-Q4 §4.2）。
 *
 * 只提供 `append` / `appendDetached` 两个 INSERT（**无 UPDATE / DELETE 导出**）。
 * 13 个业务列（与 `database/schema_v2.sql` `audit_logs` 逐字一致，无额外列）：
 *   event_type, action, operator_id, operator_role, task_id, task_document_id,
 *   entity_type, entity_id, before_json, after_json, result, trace_id, ip
 */

/** 10 个冻结审计事件类型（与 DDL ENUM 逐字） */
const AUDIT_EVENT_TYPES = Object.freeze([
  'GUIDELINE',
  'MEMBER_PERMISSION',
  'TASK_TERMINATE',
  'PROPOSITION_FINALIZE',
  'PROPOSITION_ADJUDICATION',
  'RELATION_ADJUDICATION',
  'EXPERT_BACKFILL',
  'EXPORT',
  'RESULT_VIEW',
  'ACCESS_DENIED',
]);

/** 4 个冻结结果值 */
const AUDIT_RESULTS = Object.freeze(['SUCCESS', 'FAILED', 'DENIED', 'REJECTED']);

const INSERT_SQL =
  'INSERT INTO audit_logs (event_type, action, operator_id, operator_role, task_id, task_document_id, ' +
  'entity_type, entity_id, before_json, after_json, result, trace_id, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';

const TRACE_ID_PATTERN = /^[0-9a-f]{32}$/;

/**
 * 归一化内部行（13 个 camelCase 字段）→ INSERT 参数（snake_case 列序）。
 * @param {any} row
 * @returns {any[]}
 */
function toInsertParams(row) {
  if (!row || typeof row !== 'object') throw new TypeError('auditRepo.append requires a normalized row object');
  if (!AUDIT_EVENT_TYPES.includes(row.eventType)) {
    throw new TypeError(`audit eventType must be one of [${AUDIT_EVENT_TYPES.join(', ')}], got ${String(row.eventType)}`);
  }
  if (!AUDIT_RESULTS.includes(row.result)) {
    throw new TypeError(`audit result must be one of [${AUDIT_RESULTS.join(', ')}], got ${String(row.result)}`);
  }
  if (typeof row.action !== 'string' || row.action === '') throw new TypeError('audit action must be a non-empty string');
  if (typeof row.traceId !== 'string' || !TRACE_ID_PATTERN.test(row.traceId)) {
    throw new TypeError('audit traceId must be 32-char lowercase hex');
  }
  return [
    row.eventType,
    row.action,
    row.operatorId === undefined ? null : row.operatorId,
    row.operatorRole === undefined ? null : row.operatorRole,
    row.taskId === undefined ? null : row.taskId,
    row.taskDocumentId === undefined ? null : row.taskDocumentId,
    row.entityType === undefined ? null : row.entityType,
    row.entityId === undefined ? null : row.entityId,
    row.before === undefined || row.before === null ? null : JSON.stringify(row.before),
    row.after === undefined || row.after === null ? null : JSON.stringify(row.after),
    row.result,
    row.traceId,
    row.ip === undefined ? null : row.ip,
  ];
}

/**
 * 取 INSERT 返回的 insertId（兼容 mysql2 `[resultPacket, fields]` 与直接 packet）。
 * @param {any} raw
 * @returns {{ auditId: number }}
 */
function extractAuditId(raw) {
  const packet = Array.isArray(raw) ? raw[0] : raw;
  const insertId = packet && packet.insertId !== undefined ? Number(packet.insertId) : NaN;
  if (!Number.isFinite(insertId)) throw new Error('audit_logs INSERT did not return insertId');
  return { auditId: insertId };
}

/**
 * 创建审计仓储（只 INSERT）。
 * @returns {{ append: (tx: any, row: any) => Promise<{auditId:number}>, appendDetached: (conn: any, row: any) => Promise<{auditId:number}> }}
 */
function createAuditRepo() {
  /**
   * @param {any} tx 事务连接（`tx.query`）
   * @param {any} row 归一化审计行（13 个 camelCase 字段）
   */
  async function append(tx, row) {
    if (!tx || typeof tx.query !== 'function') throw new TypeError('auditRepo.append requires a tx with query()');
    const params = toInsertParams(row);
    const raw = await tx.query(INSERT_SQL, params);
    return extractAuditId(raw);
  }

  /**
   * @param {any} conn 独立连接/连接池（`conn.query`）
   * @param {any} row 归一化审计行（13 个 camelCase 字段）
   */
  async function appendDetached(conn, row) {
    if (!conn || typeof conn.query !== 'function') {
      throw new TypeError('auditRepo.appendDetached requires a conn with query()');
    }
    const params = toInsertParams(row);
    const raw = await conn.query(INSERT_SQL, params);
    return extractAuditId(raw);
  }

  return { append, appendDetached };
}

module.exports = {
  createAuditRepo,
  AUDIT_EVENT_TYPES,
  AUDIT_RESULTS,
  INSERT_SQL,
  toInsertParams,
};
