'use strict';

const { notImplemented } = require('../../shared/notImplemented');

/**
 * export 模块应用服务层：ExportService（导出/列表/受控下载）与 ResultQueryService（只读查阅已定版结果）。
 *
 * 分层约束（ADR-02 / spec §1.2、§3.3）：
 * - 导出只读 `export_snapshots`（经 kernel `SnapshotService.findActiveByDocument`）与
 *   `TaskDocumentQueryPort`，**不读活表**、不接受客户端 `positions` 覆盖；
 * - 任务级导出聚合各文书快照 `manifest_json.snapshot_ids[]`；部分文书未裁定/无快照 →
 *   409 CONFLICT_EXPORT_TASK_NOT_READY；
 * - 导出与下载仅账号级导出资格（`assertCanExport`：`users.can_export===1` 或 `roles` 含 `'creator'`，
 *   否则 403 FORBIDDEN_CANNOT_EXPORT；admin 无 `creator` 且 `can_export=0` 时被拒，G-05/U-10）；
 *   任务成员只读下载不开放；
 * - 导出走幂等（scope EXPORT、scopeKey String(taskId)，`Idempotency-Key` 必填 → 缺失 422
 *   VALIDATION_IDEMPOTENCY_KEY_REQUIRED；同 key 同 hash 200 `replayed:true`；异 hash 409
 *   CONFLICT_IDEMPOTENCY_KEY_REUSED）；
 * - 状态迁移只经 `WorkflowPort.apply(…, 'TASK_EXPORTED', actor)`（E13，逐文书推 EXPORTED）；
 * - 审计（spec §3.6）：导出成功 EXPORT / export.create（同事务）；下载成功 RESULT_VIEW /
 *   export.download（`recordOutsideTx`）；查阅 RESULT_VIEW / result.view（`recordOutsideTx`）；
 * - `exports` 只增不改不删（BR-64），不提供 DELETE 导出端点。
 *
 * 负责 RID/UC：RID-F5（UC-14/UC-15）；BR-61～BR-68；验收 TC-UC14-12/13。
 * 落地任务：T11（P3）。
 */

/**
 * 构造 ExportService。
 *
 * T11 落地时从 deps 取用：`{ pool, http, txKernel, permissionService, auditService,
 *   snapshotService, taskDocumentQueryPort, workflowPort, guideQueryPort, exportRepo,
 *   annotationQueryPort }`
 *
 * @param {object} [deps]
 * @returns {object} ExportService
 */
function createExportService(deps = {}) {
  void deps; // 骨架期占位：T11 落地时使用

  return {
    /**
     * POST /tasks/:taskId/exports —— 任务级导出（只读快照聚合；格式 JSON/EXCEL/SVG/PNG/JPG）。
     *
     * @param {number} taskId
     * @param {number} operatorId
     * @param {{idempotencyKey:string, format:'JSON'|'EXCEL'|'SVG'|'PNG'|'JPG', filename?:string}} cmd
     * @returns {Promise<object>} ServiceResult<ExportResultVO>
     *   {exportId, taskId, format, filename, snapshotIds, downloadUrl, replayed, createdAt}
     *   403 FORBIDDEN_CANNOT_EXPORT；404 NOT_FOUND_TASK；409 CONFLICT_EXPORT_TASK_NOT_READY /
     *   CONFLICT_IDEMPOTENCY_KEY_REUSED；422 VALIDATION_UNSUPPORTED_FORMAT /
     *   VALIDATION_IDEMPOTENCY_KEY_REQUIRED；审计 EXPORT / export.create（失败 EXPORT/DENIED|FAILED）
     */
    async export(taskId, operatorId, cmd) {
      return notImplemented('export.ExportService.export', 'T11');
    },

    /**
     * GET /tasks/:taskId/exports —— 导出记录列表。
     *
     * @param {number} taskId
     * @param {number} operatorId
     * @param {object} [opts]
     * @returns {Promise<object>} ServiceResult<ExportListVO>（`{items: ExportResultVO[]}`）
     *   403 FORBIDDEN_CANNOT_EXPORT
     */
    async listExports(taskId, operatorId, opts) {
      return notImplemented('export.ExportService.listExports', 'T11');
    },

    /**
     * GET /exports/:exportId/download —— 受控下载（不暴露静态目录；旧 `/exports` 静态目录 P3 移除）。
     *
     * @param {number} exportId
     * @param {number} operatorId
     * @returns {Promise<object>} ServiceResult<ExportDownloadVO>
     *   {exportId, filename, contentType, filePath}（由 api 层流式回写响应）
     *   403 FORBIDDEN_CANNOT_EXPORT；404 NOT_FOUND_TASK（`data:{resource:'EXPORT', id}`）；
     *   成功审计 RESULT_VIEW / export.download（recordOutsideTx）；失败 RESULT_VIEW / DENIED（外置）
     */
    async download(exportId, operatorId) {
      return notImplemented('export.ExportService.download', 'T11');
    },
  };
}

/**
 * 构造 ResultQueryService（`getFinalResult`，设计表 6-3、表 6-4）。
 *
 * 只读：唯一命题集 / 唯一关系集 / 快照 / 布局 / 指南版本；不改状态。
 * 权限：文书成员或账号级 creator/admin，否则 403 FORBIDDEN_NOT_MEMBER；
 * 尚未裁定/无快照 → 409 CONFLICT_RESULT_NOT_AVAILABLE；
 * 只读查阅审计 RESULT_VIEW / result.view（`recordOutsideTx`）。
 *
 * @param {object} [deps] T11 落地时取用 `{ pool, http, permissionService, auditService,
 *   taskAccessPort, taskDocumentQueryPort, snapshotService, annotationQueryPort, guideQueryPort }`
 * @returns {{getFinalResult: Function}} ResultQueryService
 */
function createResultQueryService(deps = {}) {
  void deps; // 骨架期占位：T11 落地时使用

  return {
    /**
     * GET /tasks/:taskId/documents/:documentId/result —— 只读最终结果。
     *
     * @param {number} taskId
     * @param {number} documentId
     * @param {number} operatorId
     * @returns {Promise<object>} ServiceResult<FinalResultDTO>
     *   {taskId, taskDocumentId, docState, guidelineVersion, uniquePropositionSet,
     *    uniqueRelationSet, diagramLayout, snapshotId|null}
     *   403 非成员；404 NOT_FOUND_TASK_DOCUMENT；409 CONFLICT_RESULT_NOT_AVAILABLE；
     *   成功审计 RESULT_VIEW / result.view（recordOutsideTx）
     */
    async getFinalResult(taskId, documentId, operatorId) {
      return notImplemented('export.ResultQueryService.getFinalResult', 'T11');
    },
  };
}

module.exports = { createExportService, createResultQueryService };
