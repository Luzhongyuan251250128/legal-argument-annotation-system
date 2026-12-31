'use strict';

/**
 * 幂等存储（见 docs/specs/kernel-domain.md §3.2、KD-Q1 §1.2、KD-Q4 §4.1）。
 *
 * - `find(tx, { scope, scopeKey, idemKey }) -> Promise<IdempotencyRecord|null>`
 * - `save(tx, { scope, scopeKey, idemKey, requestHash, resultJson }) -> Promise<void>`
 *
 * 列（与 `database/schema_v2.sql` `idempotency_records` 逐字一致，无额外列）：
 *   `id, scope, scope_key, idem_key, request_hash, result_json, created_at`
 *   `UNIQUE(scope, scope_key, idem_key)`
 */

const { DomainError } = require('../http/errors');

/** 7 个冻结 scope（顺序即冻结顺序） */
const IDEMPOTENCY_SCOPES = Object.freeze([
  'RELATION_ADJUDICATION',
  'PROPOSITION_ADJUDICATION',
  'RELATION_VERSION_SUBMIT',
  'PROPOSITION_FINALIZE',
  'EXPORT',
  'GUIDE_PUBLISH',
  'PRACTICE_PUBLISH',
]);

/** scope → `scopeKey` 来源字段名（供 backend 按表取值，值一律 `String(...)`） */
const IDEMPOTENCY_SCOPE_KEY_FIELDS = Object.freeze({
  RELATION_ADJUDICATION: 'taskDocumentId',
  PROPOSITION_ADJUDICATION: 'taskDocumentId',
  RELATION_VERSION_SUBMIT: 'taskDocumentId',
  PROPOSITION_FINALIZE: 'taskDocumentId',
  EXPORT: 'taskId',
  GUIDE_PUBLISH: 'guidelineVersionId',
  PRACTICE_PUBLISH: 'practiceId',
});

const HASH_PATTERN = /^[0-9a-f]{64}$/;

/**
 * scope 是否合法（编程错误校验用）。
 * @param {any} scope
 * @returns {boolean}
 */
function isKnownScope(scope) {
  return typeof scope === 'string' && IDEMPOTENCY_SCOPES.includes(scope);
}

/**
 * 幂等键前置校验：字符串、`trim()` 后非空、长度 ≤64；否则抛 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`。
 * @param {any} value
 * @returns {void}
 */
function assertIdempotencyKey(value) {
  if (typeof value === 'string' && value.trim().length > 0 && value.length <= 64) return;
  throw new DomainError(422, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED', { field: 'idempotencyKey' });
}

/**
 * 按 scope 取 `scopeKey`（`String(<对应业务 id>)`）；不合法入参抛 `Error`（编程错误）。
 * @param {string} scope
 * @param {{ taskDocumentId?: any, taskId?: any, guidelineVersionId?: any, practiceId?: any }} ids
 * @returns {string}
 */
function scopeKeyOf(scope, ids) {
  if (!isKnownScope(scope)) throw new Error(`Unknown idempotency scope: ${String(scope)}`);
  const field = IDEMPOTENCY_SCOPE_KEY_FIELDS[scope];
  const raw = ids ? ids[field] : undefined;
  if (raw === null || raw === undefined || raw === '') {
    throw new Error(`scopeKey for scope ${scope} requires ids.${field}`);
  }
  return String(raw);
}

/**
 * 归一化 `query` 结果（mysql2 返回 `[rows, fields]`；测试替身可能直接返回 rows）。
 * @param {any} raw
 * @returns {any[]}
 */
function normalizeRows(raw) {
  if (Array.isArray(raw)) {
    if (raw.length === 0) return [];
    if (Array.isArray(raw[0])) return raw[0];
    return raw;
  }
  return [];
}

/**
 * `result_json` 解析（字符串 → JSON；已是对象则原样）。
 * @param {any} value
 */
function parseResultJson(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch (err) {
      throw new Error(`idempotency_records.result_json is not valid JSON: ${err.message}`);
    }
  }
  return value;
}

/**
 * `created_at` → ISO 字符串或 null。
 * @param {any} value
 * @returns {string|null}
 */
function toIsoString(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return String(value);
}

/**
 * snake_case 行 → `IdempotencyRecord`。
 * @param {any} row
 */
function mapRecord(row) {
  return {
    id: row.id,
    scope: row.scope,
    scopeKey: row.scope_key,
    idemKey: row.idem_key,
    requestHash: row.request_hash,
    resultJson: parseResultJson(row.result_json),
    createdAt: toIsoString(row.created_at),
  };
}

/**
 * 判断 DB 异常是否为唯一键冲突（mysql2 `ER_DUP_ENTRY` / errno 1062）。
 * @param {any} err
 * @returns {boolean}
 */
function isDuplicateEntry(err) {
  if (!err) return false;
  return err.code === 'ER_DUP_ENTRY' || err.errno === 1062 || err.number === 1062;
}

/**
 * 创建幂等存储（内部工厂，由 `createTxKernel(pool)` 装配）。
 * @returns {{ find: (tx: any, params: any) => Promise<any>, save: (tx: any, params: any) => Promise<void> }}
 */
function createIdempotencyStore() {
  async function find(tx, params) {
    if (!tx || typeof tx.query !== 'function') throw new TypeError('idempotencyStore.find requires a tx with query()');
    const { scope, scopeKey, idemKey } = params || {};
    if (!isKnownScope(scope)) throw new Error(`Unknown idempotency scope: ${String(scope)}`);
    if (scopeKey === null || scopeKey === undefined || scopeKey === '') throw new TypeError('idempotencyStore.find requires scopeKey');
    if (idemKey === null || idemKey === undefined || idemKey === '') throw new TypeError('idempotencyStore.find requires idemKey');

    const sql =
      'SELECT id, scope, scope_key, idem_key, request_hash, result_json, created_at ' +
      'FROM idempotency_records WHERE scope = ? AND scope_key = ? AND idem_key = ? LIMIT 1';
    const raw = await tx.query(sql, [scope, String(scopeKey), String(idemKey)]);
    const rows = normalizeRows(raw);
    return rows.length ? mapRecord(rows[0]) : null;
  }

  async function save(tx, params) {
    if (!tx || typeof tx.query !== 'function') throw new TypeError('idempotencyStore.save requires a tx with query()');
    const { scope, scopeKey, idemKey, requestHash, resultJson } = params || {};
    assertIdempotencyKey(idemKey);
    if (!isKnownScope(scope)) throw new Error(`Unknown idempotency scope: ${String(scope)}`);
    if (typeof requestHash !== 'string' || !HASH_PATTERN.test(requestHash)) {
      throw new Error('idempotencyStore.save requires requestHash as 64-char lowercase hex');
    }
    if (typeof scopeKey !== 'string' || scopeKey === '') {
      throw new Error('idempotencyStore.save requires scopeKey as non-empty string');
    }

    const sql =
      'INSERT INTO idempotency_records (scope, scope_key, idem_key, request_hash, result_json) VALUES (?, ?, ?, ?, ?)';
    try {
      await tx.query(sql, [scope, scopeKey, idemKey, requestHash, JSON.stringify(resultJson === undefined ? null : resultJson)]);
      return;
    } catch (err) {
      if (!isDuplicateEntry(err)) throw err;
      // 并发/防御分支：回读该唯一键行，按 request_hash 判定“已存在”或“异 hash 409”
      const existing = await find(tx, { scope, scopeKey, idemKey });
      if (!existing) throw err;
      if (existing.requestHash === requestHash) return; // 同 hash：视为已存在，不覆盖首条
      throw new DomainError(409, 'CONFLICT_IDEMPOTENCY_KEY_REUSED', null);
    }
  }

  return { find, save };
}

module.exports = {
  IDEMPOTENCY_SCOPES,
  IDEMPOTENCY_SCOPE_KEY_FIELDS,
  assertIdempotencyKey,
  scopeKeyOf,
  isKnownScope,
  createIdempotencyStore,
};
