'use strict';

/**
 * 快照服务（不可变只读快照的记录、去重与读取；见 docs/specs/kernel-domain.md §3.5、KD-Q1 §1.5、B5 已裁决）。
 *
 * - `freeze(tx, source)`：**只用调用方 `tx`**（不自行 begin/commit/rollback），只 INSERT/SELECT；
 *   首次 `reused:false`；同 `unique_relation_set_id` 复用返回 `reused:true`（不新增、不覆盖）；
 *   1062 并发回读 `reused:true`；外键 1452 或缺唯一集 → 404 `NOT_FOUND_UNIQUE_SET`；
 * - `loadByUniqueRelationSet(conn, id)` / `findActiveByDocument(conn, taskDocumentId)`：命中返回 VO（`reused:true`），无则 `null`；
 * - 持久化 `snapshot_json = { ...source.snapshotJson, diagramHash: source.diagramHash }`；
 *   `content_hash` 直接存 `source.contentHash`（kernel 不重算、不改写）；`frozen_by = source.frozenBy`；
 * - `export_snapshots` **不加 `diagram_hash` 列**（`diagramHash` 只在 `snapshot_json` 内）。
 */

const { DomainError } = require('../http/errors');
const { createSnapshotRepo } = require('./snapshotRepo');

const HASH_64 = /^[0-9a-f]{64}$/;

const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;

/** mysql2 唯一键冲突（1062） */
function isDuplicateEntry(err) {
  if (!err) return false;
  return err.code === 'ER_DUP_ENTRY' || err.errno === 1062 || err.number === 1062;
}

/** mysql2 外键目标缺失（1452） */
function isForeignKeyMissing(err) {
  if (!err) return false;
  return err.code === 'ER_NO_REFERENCED_ROW_2' || err.errno === 1452 || err.number === 1452;
}

/**
 * @param {{ pool: { query: Function } }} deps 工厂注入的连接池（`loadBy*` 在 `conn` 缺失时回退使用）
 */
function createSnapshotService(deps) {
  const { pool } = deps || {};
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('createSnapshotService({ pool }) requires a pool with query()');
  }
  const repo = createSnapshotRepo();
  const connOf = (conn) => (conn && typeof conn.query === 'function' ? conn : pool);

  /**
   * 在调用方事务内冻结快照（UC-12 提交事务内调用）。
   * @param {any} tx 事务连接（`tx.query`）
   * @param {{ taskId:number, taskDocumentId:number, guidelineVersionId:number, uniquePropositionSetId:number, uniqueRelationSetId:number, snapshotJson:object, contentHash:string, diagramHash:string, frozenBy:number }} source SnapshotSource（9 字段）
   * @returns {Promise<any>} SnapshotVO（10 字段）
   */
  async function freeze(tx, source) {
    if (!tx || typeof tx.query !== 'function') {
      throw new TypeError('snapshotService.freeze(tx, source) requires a tx with query()');
    }

    // 1. 缺唯一集（source 缺失/非对象 或 uniqueRelationSetId 非正整数）→ 404
    if (!source || typeof source !== 'object' || !isPositiveInteger(source.uniqueRelationSetId)) {
      const raw = source && typeof source === 'object' && source.uniqueRelationSetId !== undefined ? source.uniqueRelationSetId : null;
      throw new DomainError(404, 'NOT_FOUND_UNIQUE_SET', { uniqueRelationSetId: raw });
    }

    // 2. 其余字段为编程错误（TypeError）
    for (const field of ['taskId', 'taskDocumentId', 'uniquePropositionSetId', 'guidelineVersionId', 'frozenBy']) {
      if (!isPositiveInteger(source[field])) {
        throw new TypeError(`snapshotService.freeze requires source.${field} as a positive integer`);
      }
    }
    if (typeof source.contentHash !== 'string' || !HASH_64.test(source.contentHash)) {
      throw new TypeError('snapshotService.freeze requires source.contentHash as 64-char lowercase hex');
    }
    if (typeof source.diagramHash !== 'string' || !HASH_64.test(source.diagramHash)) {
      throw new TypeError('snapshotService.freeze requires source.diagramHash as 64-char lowercase hex');
    }
    if (!source.snapshotJson || typeof source.snapshotJson !== 'object' || Array.isArray(source.snapshotJson)) {
      throw new TypeError('snapshotService.freeze requires source.snapshotJson as an object');
    }

    // 3. 已存在同唯一集快照 → 复用（不新增、不覆盖）
    const existing = await repo.findByUniqueRelationSet(tx, source.uniqueRelationSetId);
    if (existing) return { ...existing, reused: true };

    // 4. 持久化内容：diagramHash 恒进 snapshot_json；content_hash 原样存 source.contentHash
    const snapshotJson = { ...source.snapshotJson, diagramHash: source.diagramHash };
    const row = {
      taskId: source.taskId,
      taskDocumentId: source.taskDocumentId,
      uniquePropositionSetId: source.uniquePropositionSetId,
      uniqueRelationSetId: source.uniqueRelationSetId,
      guidelineVersionId: source.guidelineVersionId,
      snapshotJson,
      contentHash: source.contentHash,
      frozenBy: source.frozenBy,
    };

    let inserted;
    try {
      inserted = await repo.insert(tx, row);
    } catch (err) {
      if (isDuplicateEntry(err)) {
        // 并发幂等：回读已存在的首条快照
        const concurrent = await repo.findByUniqueRelationSet(tx, source.uniqueRelationSetId);
        if (concurrent) return { ...concurrent, reused: true };
        throw err;
      }
      if (isForeignKeyMissing(err)) {
        throw new DomainError(404, 'NOT_FOUND_UNIQUE_SET', { uniqueRelationSetId: source.uniqueRelationSetId });
      }
      throw err;
    }

    return {
      snapshotId: inserted.id,
      taskId: source.taskId,
      taskDocumentId: source.taskDocumentId,
      uniquePropositionSetId: source.uniquePropositionSetId,
      uniqueRelationSetId: source.uniqueRelationSetId,
      guidelineVersionId: source.guidelineVersionId,
      contentHash: source.contentHash,
      frozenAt: new Date().toISOString(),
      snapshotJson,
      reused: false,
    };
  }

  /**
   * 按唯一关系集读快照（导出/查询路径）；命中 `reused:true`，无则 `null`。
   * @param {any} conn 连接/事务/池（缺失回退注入的 pool）
   * @param {number} uniqueRelationSetId
   */
  async function loadByUniqueRelationSet(conn, uniqueRelationSetId) {
    if (!isPositiveInteger(uniqueRelationSetId)) {
      throw new TypeError('snapshotService.loadByUniqueRelationSet(conn, uniqueRelationSetId) requires a positive integer id');
    }
    return repo.findByUniqueRelationSet(connOf(conn), uniqueRelationSetId);
  }

  /**
   * 读某文书当前生效快照（`ORDER BY id DESC LIMIT 1`）；无则 `null`。
   * @param {any} conn 连接/事务/池（缺失回退注入的 pool）
   * @param {number} taskDocumentId
   */
  async function findActiveByDocument(conn, taskDocumentId) {
    if (!isPositiveInteger(taskDocumentId)) {
      throw new TypeError('snapshotService.findActiveByDocument(conn, taskDocumentId) requires a positive integer id');
    }
    return repo.findActiveByDocument(connOf(conn), taskDocumentId);
  }

  return { freeze, loadByUniqueRelationSet, findActiveByDocument };
}

module.exports = { createSnapshotService };
