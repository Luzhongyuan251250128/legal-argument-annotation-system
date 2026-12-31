'use strict';

/**
 * guide 模块数据访问层（GuidelineRepo）。
 *
 * 归属表（设计表 3-1 / 附录 A）：guideline_versions、guideline_element_types、guideline_relation_types。
 * 分层约束（ADR-02 / spec §1.2）：
 * - 本模块唯一 SQL 位置（api 层 0 条 SQL）；
 * - 每个方法显式接收 tx / conn，不持有 pool，不 commit / rollback；
 * - 不返回业务码（失败直接抛出驱动异常，由 service 决定是否转 DomainError）；
 * - 不访问其他模块拥有的表（跨模块数据一律经端口，表 6-4）。
 *
 * 列名以 db-migration 的 `database/schema_v2.sql`（附录 B）为唯一真源。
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

/** 取 INSERT/UPDATE 结果包（兼容 `[packet, fields]` 与直接 packet）。 */
function packetOf(raw) {
  const packet = Array.isArray(raw) ? raw[0] : raw;
  return packet && typeof packet === 'object' ? packet : {};
}

const VERSION_COLUMNS =
  'id, version_no, status, source_file_name, source_hash, notes, imported_by, imported_at, ' +
  'published_by, published_at, version';

const ELEMENT_TYPE_COLUMNS =
  'id, guideline_version_id, code, name, parent_code, level, annotation_enabled, definition, ' +
  'marker_expression, sort_order';

const RELATION_TYPE_COLUMNS =
  'id, guideline_version_id, code, name, notation, diagram_feature, logic_meaning, min_arity, ' +
  'max_arity, ordered, sort_order';

/** 可更新的 guideline_element_types 列白名单（camelCase → 列名）。 */
const ELEMENT_TYPE_PATCH_COLUMNS = Object.freeze({
  code: 'code',
  name: 'name',
  parentCode: 'parent_code',
  level: 'level',
  annotationEnabled: 'annotation_enabled',
  definition: 'definition',
  markerExpression: 'marker_expression',
  sortOrder: 'sort_order',
});

/** 可更新的 guideline_versions 列白名单（camelCase → 列名）。 */
const VERSION_PATCH_COLUMNS = Object.freeze({
  status: 'status',
  versionNo: 'version_no',
  notes: 'notes',
  publishedBy: 'published_by',
  publishedAt: 'published_at',
});

/**
 * 由 patch 对象拼出 `col = ?` 片段与参数（白名单过滤，空 patch 返回 null）。
 * @param {Record<string, any>} patch
 * @param {Record<string, string>} columns
 * @returns {{sets: string, params: any[]}|null}
 */
function buildSetClause(patch, columns) {
  const sets = [];
  const params = [];
  for (const key of Object.keys(columns)) {
    if (patch[key] === undefined) continue;
    sets.push(`${columns[key]} = ?`);
    params.push(patch[key]);
  }
  if (sets.length === 0) return null;
  return { sets: sets.join(', '), params };
}

/**
 * @returns {object} GuidelineRepo
 */
function createGuidelineRepo() {
  return {
    /* ---------------- guideline_versions ---------------- */

    /**
     * @param {object} conn pool 或事务连接
     * @param {{status?: string}} [filter]
     * @returns {Promise<object[]>} 版本表行（不含类型子表）
     */
    async listVersions(conn, filter) {
      const status = filter && typeof filter.status === 'string' ? filter.status : null;
      if (status) {
        const raw = await conn.query(
          `SELECT ${VERSION_COLUMNS} FROM guideline_versions WHERE status = ? ORDER BY id DESC`,
          [status],
        );
        return rowsOf(raw);
      }
      const raw = await conn.query(
        `SELECT ${VERSION_COLUMNS} FROM guideline_versions ORDER BY id DESC`,
      );
      return rowsOf(raw);
    },

    /**
     * @param {object} conn
     * @param {number} versionId
     * @returns {Promise<object|null>}
     */
    async findVersionById(conn, versionId) {
      const raw = await conn.query(
        `SELECT ${VERSION_COLUMNS} FROM guideline_versions WHERE id = ? LIMIT 1`,
        [versionId],
      );
      return rowsOf(raw)[0] || null;
    },

    /**
     * @param {object} conn
     * @param {string} versionNo
     * @returns {Promise<object|null>}
     */
    async findVersionByNo(conn, versionNo) {
      const raw = await conn.query(
        `SELECT ${VERSION_COLUMNS} FROM guideline_versions WHERE version_no = ? LIMIT 1`,
        [versionNo],
      );
      return rowsOf(raw)[0] || null;
    },

    /**
     * 最新 PUBLISHED 版本（spec §2.2(c)：`GET /labels` 数据源，v1.2 #1）。
     * @param {object} conn
     * @returns {Promise<object|null>}
     */
    async findLatestPublished(conn) {
      const raw = await conn.query(
        `SELECT ${VERSION_COLUMNS} FROM guideline_versions WHERE status = 'PUBLISHED' ` +
          'ORDER BY published_at DESC, id DESC LIMIT 1',
      );
      return rowsOf(raw)[0] || null;
    },

    /**
     * @param {object} tx
     * @param {{versionNo:string, status:string, sourceFileName:string, sourceHash:string,
     *   notes?:string|null, importedBy:number}} row
     * @returns {Promise<number>} 新版本 id
     */
    async insertVersion(tx, row) {
      const raw = await tx.query(
        'INSERT INTO guideline_versions (version_no, status, source_file_name, source_hash, notes, imported_by) ' +
          'VALUES (?, ?, ?, ?, ?, ?)',
        [
          row.versionNo,
          row.status,
          row.sourceFileName,
          row.sourceHash,
          row.notes === undefined ? null : row.notes,
          row.importedBy,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    /**
     * 状态/发布信息更新（PENDING_CONFIRM→PUBLISHED、PUBLISHED→DISABLED）。
     * @param {object} tx
     * @param {number} versionId
     * @param {object} patch 例：{status, versionNo?, notes?, publishedBy?, publishedAt?}
     * @returns {Promise<number>} 受影响行数
     */
    async updateVersion(tx, versionId, patch) {
      const clause = buildSetClause(patch, VERSION_PATCH_COLUMNS);
      if (!clause) return 0;
      const raw = await tx.query(
        `UPDATE guideline_versions SET ${clause.sets} WHERE id = ?`,
        [...clause.params, versionId],
      );
      return Number(packetOf(raw).affectedRows || 0);
    },

    /* ---------------- guideline_element_types ---------------- */

    /**
     * @param {object} conn
     * @param {number} versionId
     * @returns {Promise<object[]>} ElementType 行（含 annotation_enabled / level / sort_order）
     */
    async listElementTypes(conn, versionId) {
      const raw = await conn.query(
        `SELECT ${ELEMENT_TYPE_COLUMNS} FROM guideline_element_types WHERE guideline_version_id = ? ` +
          'ORDER BY sort_order ASC, id ASC',
        [versionId],
      );
      return rowsOf(raw);
    },

    /**
     * @param {object} conn
     * @param {number} versionId
     * @param {number} typeId
     * @returns {Promise<object|null>}
     */
    async findElementTypeById(conn, versionId, typeId) {
      const raw = await conn.query(
        `SELECT ${ELEMENT_TYPE_COLUMNS} FROM guideline_element_types ` +
          'WHERE guideline_version_id = ? AND id = ? LIMIT 1',
        [versionId, typeId],
      );
      return rowsOf(raw)[0] || null;
    },

    /**
     * @param {object} tx
     * @param {object} row
     * @returns {Promise<number>} 新要素类型 id
     */
    async insertElementType(tx, row) {
      const raw = await tx.query(
        'INSERT INTO guideline_element_types (guideline_version_id, code, name, parent_code, level, ' +
          'annotation_enabled, definition, marker_expression, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          row.guidelineVersionId,
          row.code,
          row.name,
          row.parentCode === undefined ? null : row.parentCode,
          row.level,
          row.annotationEnabled === undefined ? 1 : row.annotationEnabled,
          row.definition === undefined ? null : row.definition,
          row.markerExpression === undefined ? null : row.markerExpression,
          row.sortOrder === undefined ? 0 : row.sortOrder,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    /**
     * @param {object} tx
     * @param {number} versionId
     * @param {number} typeId
     * @param {object} patch
     * @returns {Promise<number>} 受影响行数
     */
    async updateElementType(tx, versionId, typeId, patch) {
      const clause = buildSetClause(patch, ELEMENT_TYPE_PATCH_COLUMNS);
      if (!clause) return 0;
      const raw = await tx.query(
        `UPDATE guideline_element_types SET ${clause.sets} WHERE guideline_version_id = ? AND id = ?`,
        [...clause.params, versionId, typeId],
      );
      return Number(packetOf(raw).affectedRows || 0);
    },

    /* ---------------- guideline_relation_types ---------------- */

    /**
     * @param {object} conn
     * @param {number} versionId
     * @returns {Promise<object[]>} 关系类型行（code ∈ S/A/M/J/I；min_arity / max_arity / ordered）
     */
    async listRelationTypes(conn, versionId) {
      const raw = await conn.query(
        `SELECT ${RELATION_TYPE_COLUMNS} FROM guideline_relation_types WHERE guideline_version_id = ? ` +
          'ORDER BY sort_order ASC, id ASC',
        [versionId],
      );
      return rowsOf(raw);
    },

    /**
     * @param {object} tx
     * @param {object} row
     * @returns {Promise<number>} 新关系类型 id
     */
    async insertRelationType(tx, row) {
      const raw = await tx.query(
        'INSERT INTO guideline_relation_types (guideline_version_id, code, name, min_arity, max_arity, ordered, sort_order) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          row.guidelineVersionId,
          row.code,
          row.name,
          row.minArity === undefined ? 2 : row.minArity,
          row.maxArity === undefined ? null : row.maxArity,
          row.ordered === undefined ? 0 : row.ordered,
          row.sortOrder === undefined ? 0 : row.sortOrder,
        ],
      );
      return Number(packetOf(raw).insertId);
    },
  };
}

module.exports = { createGuidelineRepo, rowsOf, packetOf };
