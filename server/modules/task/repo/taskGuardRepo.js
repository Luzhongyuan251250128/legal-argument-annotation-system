'use strict';

/**
 * 任务终止/重置守卫的只读统计（E14 / reset 共用；spec §3.2、B5/G-07）。
 *
 * 为什么在本模块：E14 守卫要求"无 FROZEN/SUBMITTED 版本、无裁定行、无导出/快照数据"，
 * 而这三类数据分别归 annotation / adjudication / export 所有；adjudication 按设计不提供跨模块端口、
 * export 的只读端口在 P3 才落地。为不阻塞 P2 的 terminate/reset 守卫、且不修改冻结端口签名，
 * 本文件以**只读计数**方式跨表统计（**无任何写操作**、不修改对方数据、不参与业务写路径）。
 * 已在交付报告中登记为契约缺口的最小实现；后续如 lead/kernel 提供统一端口，可整体替换本文件。
 *
 * 文件名遵循 `server/modules/task/**` 内约定；SQL 仅 SELECT COUNT(*)。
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

/** 取 COUNT(*) 结果。 */
function countOf(raw) {
  const row = rowsOf(raw)[0];
  if (!row) return 0;
  const value = row.cnt === undefined ? Object.values(row)[0] : row.cnt;
  return Number(value || 0);
}

/**
 * @returns {object} TaskGuardRepo（只读统计）
 */
function createTaskGuardRepo() {
  return {
    /**
     * 任务下 FROZEN/SUBMITTED 的标注版本数（任一 stage）。
     * @param {object} conn
     * @param {number} taskId
     * @returns {Promise<number>}
     */
    async countFrozenOrSubmittedVersions(conn, taskId) {
      const raw = await conn.query(
        "SELECT COUNT(*) AS cnt FROM annotation_versions av " +
          'JOIN task_documents td ON td.id = av.task_document_id ' +
          "WHERE td.task_id = ? AND av.status IN ('FROZEN', 'SUBMITTED')",
        [taskId],
      );
      return countOf(raw);
    },

    /**
     * 任务下裁定会话行数（命题/关系任一阶段）。
     * @param {object} conn
     * @param {number} taskId
     * @returns {Promise<number>}
     */
    async countAdjudications(conn, taskId) {
      const raw = await conn.query(
        'SELECT COUNT(*) AS cnt FROM adjudications a ' +
          'JOIN task_documents td ON td.id = a.task_document_id WHERE td.task_id = ?',
        [taskId],
      );
      return countOf(raw);
    },

    /**
     * 任务下导出与快照数据行数（exports + export_snapshots 合计）。
     * @param {object} conn
     * @param {number} taskId
     * @returns {Promise<number>}
     */
    async countExportData(conn, taskId) {
      const exportRaw = await conn.query('SELECT COUNT(*) AS cnt FROM exports WHERE task_id = ?', [taskId]);
      const snapRaw = await conn.query('SELECT COUNT(*) AS cnt FROM export_snapshots WHERE task_id = ?', [taskId]);
      return countOf(exportRaw) + countOf(snapRaw);
    },
  };
}

module.exports = { createTaskGuardRepo, countOf };
