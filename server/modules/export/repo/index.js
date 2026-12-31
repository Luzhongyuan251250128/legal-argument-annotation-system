'use strict';

/**
 * export 模块数据访问层（ExportRepo）。
 *
 * 归属表（设计表 3-1、spec §3.3）：`exports`（只增不改不删，BR-64）。
 * `export_snapshots` 归 kernel/snapshot（读经 `SnapshotService.findActiveByDocument` /
 * `loadByUniqueRelationSet`，本模块不直读该表 DDL；导出只读快照、不读活表）。
 * 分层约束（ADR-02 / spec §1.2）：本模块唯一 SQL 位置；只收 tx / conn；不 commit / rollback；
 * 不返回业务码。
 *
 * 应用账号权限（P3，database/grants/app_account_grants.sql）：`exports` 与 `export_snapshots`
 * 对 `laas_app` 仅 `SELECT, INSERT`（越权 UPDATE/DELETE 应 1142）；因此本 repo 只提供
 * INSERT / SELECT 语义方法，不提供 UPDATE / DELETE。
 */

/** 归一化 mysql2 query 返回（`[rows, fields]` 或纯 rows）。 */
function rowsOf(raw) {
  if (Array.isArray(raw)) {
    if (raw.length === 0) return [];
    if (Array.isArray(raw[0])) return raw[0];
    return raw;
  }
  return [];
}

/** 取 INSERT/UPDATE 结果包。 */
function packetOf(raw) {
  const packet = Array.isArray(raw) ? raw[0] : raw;
  return packet && typeof packet === 'object' ? packet : {};
}

function parseJson(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch (err) {
      return null;
    }
  }
  return value;
}

function numOrNull(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const EXPORT_COLUMNS =
  'id, task_id, task_document_id, snapshot_id, manifest_json, filename, format, guideline_version_id, ' +
  'guideline_version, file_path, download_url, file_hash, created_by, created_at';

/** exports 行 → 对象（camelCase，对齐设计表 6-6 列）。 */
function mapExportRow(row) {
  return {
    id: Number(row.id),
    taskId: Number(row.task_id),
    taskDocumentId: numOrNull(row.task_document_id),
    snapshotId: numOrNull(row.snapshot_id),
    manifestJson: parseJson(row.manifest_json),
    filename: row.filename,
    format: row.format,
    guidelineVersionId: Number(row.guideline_version_id),
    guidelineVersion: row.guideline_version,
    filePath: row.file_path,
    downloadUrl: row.download_url === undefined ? null : row.download_url,
    fileHash: row.file_hash === undefined ? null : row.file_hash,
    createdBy: Number(row.created_by),
    createdAt: row.created_at,
  };
}

/**
 * @returns {object} ExportRepo（exports 表）
 */
function createExportRepo() {
  return {
    /**
     * 预取下一 exportId（用于 `file_path` 含 exportId 不覆盖；事务内 `FOR UPDATE` 串行化）。
     * @param {object} tx
     * @returns {Promise<number>}
     */
    async nextId(tx) {
      const raw = await tx.query('SELECT COALESCE(MAX(id), 0) + 1 AS nextId FROM exports FOR UPDATE');
      const row = rowsOf(raw)[0];
      return row ? Number(row.nextId) : 1;
    },

    /**
     * 写入一条导出记录（manifest_json 含 snapshot_ids[]、guideline_version_id 与版本文本快照）。
     *
     * @param {object} tx
     * @param {{id?:number, taskId:number, format:string, filename:string, filePath:string, manifestJson:object,
     *   guidelineVersionId:number, guidelineVersionText:string, fileHash?:string|null,
     *   downloadUrl?:string|null, createdBy:number}} row
     * @returns {Promise<number>} exportId
     */
    async insert(tx, row) {
      const hasId = row.id !== undefined && row.id !== null;
      const cols = [];
      const marks = [];
      const params = [];
      const col = (name, value) => {
        cols.push(name);
        if (value === null) {
          marks.push('NULL');
        } else {
          marks.push('?');
          params.push(value);
        }
      };
      if (hasId) col('id', Number(row.id));
      col('task_id', row.taskId);
      col('task_document_id', null);
      col('snapshot_id', null);
      col(
        'manifest_json',
        row.manifestJson === undefined || row.manifestJson === null ? null : JSON.stringify(row.manifestJson),
      );
      col('filename', row.filename);
      col('format', row.format);
      col('guideline_version_id', row.guidelineVersionId);
      col('guideline_version', row.guidelineVersionText);
      col('file_path', row.filePath);
      col('download_url', row.downloadUrl === undefined ? null : row.downloadUrl);
      col('file_hash', row.fileHash === undefined ? null : row.fileHash);
      col('created_by', row.createdBy);
      const raw = await tx.query(
        `INSERT INTO exports (${cols.join(', ')}) VALUES (${marks.join(', ')})`,
        params,
      );
      const packet = packetOf(raw);
      return packet.insertId !== undefined && Number(packet.insertId) > 0
        ? Number(packet.insertId)
        : Number(row.id);
    },

    /**
     * @param {object} conn
     * @param {number} exportId
     * @returns {Promise<object|null>} 导出记录
     */
    async findById(conn, exportId) {
      const raw = await conn.query(`SELECT ${EXPORT_COLUMNS} FROM exports WHERE id = ? LIMIT 1`, [exportId]);
      const row = rowsOf(raw)[0];
      return row ? mapExportRow(row) : null;
    },

    /**
     * GET /tasks/:taskId/exports —— 任务级导出记录列表（created_at DESC）。
     * @returns {Promise<object[]>}
     */
    async listByTask(conn, taskId) {
      const raw = await conn.query(
        `SELECT ${EXPORT_COLUMNS} FROM exports WHERE task_id = ? ORDER BY created_at DESC, id DESC`,
        [taskId],
      );
      return rowsOf(raw).map(mapExportRow);
    },
  };
}

module.exports = { createExportRepo, mapExportRow };
