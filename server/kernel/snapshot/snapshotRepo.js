'use strict';

/**
 * 快照仓储（只 INSERT/SELECT；见 docs/specs/kernel-domain.md §3.5、KD-Q1 §1.5、KD-Q4）。
 *
 * 表 `export_snapshots` 10 列（`database/schema_v2.sql`，**无 `diagram_hash` 列**）：
 *   id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id,
 *   guideline_version_id, snapshot_json, content_hash, frozen_by, frozen_at
 * 唯一键：`UNIQUE(unique_relation_set_id)`。
 */

const SELECT_COLUMNS =
  'SELECT id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id, ' +
  'guideline_version_id, snapshot_json, content_hash, frozen_by, frozen_at FROM export_snapshots';

const INSERT_SQL =
  'INSERT INTO export_snapshots (task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id, ' +
  'guideline_version_id, snapshot_json, content_hash, frozen_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';

const SELECT_BY_UNIQUE_RELATION_SET_SQL = `${SELECT_COLUMNS} WHERE unique_relation_set_id = ? LIMIT 1`;
const SELECT_ACTIVE_BY_DOCUMENT_SQL = `${SELECT_COLUMNS} WHERE task_document_id = ? ORDER BY id DESC LIMIT 1`;

const TRACE_ID_PATTERN = /^[0-9a-f]{64}$/;

/** 归一化 query 返回（`[rows, fields]` 或纯 rows） */
function normalizeRows(raw) {
  if (Array.isArray(raw)) {
    if (raw.length === 0) return [];
    if (Array.isArray(raw[0])) return raw[0];
    return raw;
  }
  return [];
}

/** `snapshot_json` 解析（字符串 → JSON；已是对象则原样） */
function parseSnapshotJson(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch (err) {
      throw new Error(`export_snapshots.snapshot_json is not valid JSON: ${err.message}`);
    }
  }
  return value;
}

/** `frozen_at` → ISO 8601 字符串或 null */
function toIsoString(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  return String(value);
}

/**
 * 行 → `SnapshotVO`（10 字段，冻结；`reused` 由读取语义置 true）。
 * @param {any} row
 */
function mapRow(row) {
  return {
    snapshotId: row.id,
    taskId: row.task_id,
    taskDocumentId: row.task_document_id,
    uniquePropositionSetId: row.unique_proposition_set_id,
    uniqueRelationSetId: row.unique_relation_set_id,
    guidelineVersionId: row.guideline_version_id,
    contentHash: row.content_hash,
    frozenAt: toIsoString(row.frozen_at),
    snapshotJson: parseSnapshotJson(row.snapshot_json),
    reused: true,
  };
}

/** 取 insertId（兼容 mysql2 `[packet, fields]` 与直接 packet） */
function extractInsertId(raw) {
  const packet = Array.isArray(raw) ? raw[0] : raw;
  const insertId = packet && packet.insertId !== undefined ? Number(packet.insertId) : NaN;
  if (!Number.isFinite(insertId)) throw new Error('export_snapshots INSERT did not return insertId');
  return insertId;
}

/**
 * 创建快照仓储（内部；只 INSERT/SELECT）。
 * @returns {{ insert: Function, findByUniqueRelationSet: Function, findActiveByDocument: Function }}
 */
function createSnapshotRepo() {
  /**
   * @param {any} tx 事务连接
   * @param {{ taskId:number, taskDocumentId:number, uniquePropositionSetId:number, uniqueRelationSetId:number, guidelineVersionId:number, snapshotJson:object, contentHash:string, frozenBy:number }} row
   * @returns {Promise<{ id: number }>}
   */
  async function insert(tx, row) {
    if (!tx || typeof tx.query !== 'function') throw new TypeError('snapshotRepo.insert requires a tx with query()');
    if (!row || typeof row !== 'object') throw new TypeError('snapshotRepo.insert requires a row object');
    if (typeof row.contentHash !== 'string' || !TRACE_ID_PATTERN.test(row.contentHash)) {
      throw new TypeError('snapshotRepo.insert requires contentHash as 64-char lowercase hex');
    }
    if (!row.snapshotJson || typeof row.snapshotJson !== 'object') {
      throw new TypeError('snapshotRepo.insert requires snapshotJson as an object');
    }
    const params = [
      row.taskId,
      row.taskDocumentId,
      row.uniquePropositionSetId,
      row.uniqueRelationSetId,
      row.guidelineVersionId,
      JSON.stringify(row.snapshotJson),
      row.contentHash,
      row.frozenBy,
    ];
    const raw = await tx.query(INSERT_SQL, params);
    return { id: extractInsertId(raw) };
  }

  /**
   * @param {any} conn 事务连接或独立连接/池
   * @param {number} uniqueRelationSetId
   * @returns {Promise<any|null>} SnapshotVO（reused:true）或 null
   */
  async function findByUniqueRelationSet(conn, uniqueRelationSetId) {
    if (!conn || typeof conn.query !== 'function') {
      throw new TypeError('snapshotRepo.findByUniqueRelationSet requires a conn with query()');
    }
    const raw = await conn.query(SELECT_BY_UNIQUE_RELATION_SET_SQL, [uniqueRelationSetId]);
    const rows = normalizeRows(raw);
    return rows.length ? mapRow(rows[0]) : null;
  }

  /**
   * @param {any} conn 事务连接或独立连接/池
   * @param {number} taskDocumentId
   * @returns {Promise<any|null>} 最新快照 SnapshotVO（reused:true）或 null
   */
  async function findActiveByDocument(conn, taskDocumentId) {
    if (!conn || typeof conn.query !== 'function') {
      throw new TypeError('snapshotRepo.findActiveByDocument requires a conn with query()');
    }
    const raw = await conn.query(SELECT_ACTIVE_BY_DOCUMENT_SQL, [taskDocumentId]);
    const rows = normalizeRows(raw);
    return rows.length ? mapRow(rows[0]) : null;
  }

  return { insert, findByUniqueRelationSet, findActiveByDocument };
}

module.exports = {
  createSnapshotRepo,
  INSERT_SQL,
  SELECT_BY_UNIQUE_RELATION_SET_SQL,
  SELECT_ACTIVE_BY_DOCUMENT_SQL,
  mapRow,
};
