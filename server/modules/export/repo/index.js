'use strict';

const { notImplemented } = require('../../shared/notImplemented');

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
 *
 * 列名以 db-migration 的 `database/schema_v2.sql` 为唯一真源；
 * 方法签名属模块内部接口，T11 落地时可按需要调整。
 */

/**
 * @returns {object} ExportRepo（exports 表）
 */
function createExportRepo() {
  return {
    /**
     * 写入一条导出记录（manifest_json 含 snapshot_ids[]、guideline_version_id 与版本文本快照）。
     *
     * @param {object} tx
     * @param {{taskId:number, format:string, filename:string, filePath:string, manifestJson:object,
     *   guidelineVersionId:number, guidelineVersionText:string, createdBy:number}} row
     * @returns {Promise<number>} exportId
     */
    async insert(tx, row) {
      return notImplemented('export.ExportRepo.insert', 'T11');
    },

    /**
     * @param {object} conn
     * @param {number} exportId
     * @returns {Promise<object|null>} 导出记录（不含 file_path 以外的敏感信息）
     */
    async findById(conn, exportId) {
      return notImplemented('export.ExportRepo.findById', 'T11');
    },

    /**
     * GET /tasks/:taskId/exports —— 任务级导出记录列表（created_at DESC）。
     * @returns {Promise<object[]>}
     */
    async listByTask(conn, taskId) {
      return notImplemented('export.ExportRepo.listByTask', 'T11');
    },
  };
}

module.exports = { createExportRepo };
