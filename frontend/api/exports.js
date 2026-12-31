/**
 * 导出与结果只读查阅接口（P3 T15/T16；冻结依据 表 6-1 :418-419、表 6-3 :444-445、表 6-4b :473-475）
 *
 * 已切换（P3）：
 * - `POST /tasks/:taskId/exports`（`Idempotency-Key` 必填，scope `EXPORT`、scopeKey `String(taskId)`；
 *   body `{idempotencyKey, format:'JSON'|'EXCEL'|'SVG'|'PNG'|'JPG', filename?}`）→ `ExportResultVO`；
 * - `GET /tasks/:taskId/exports` → `ExportListVO{items: ExportResultVO[]}`；
 * - `GET /exports/:exportId/download` → 受控下载（流式文件；`blob` 响应，成功审计 `RESULT_VIEW`）；
 * - `GET /tasks/:taskId/documents/:documentId/result` → `FinalResultDTO`（只读，服务端记 `RESULT_VIEW`）。
 *
 * 布局取服务端快照、**不接受 `positions`**（§6.8.3）；导出 `guideline_version` 文本快照与
 * `manifest_json.snapshot_ids[]`（`ExportResultVO.snapshotIds`）。
 *
 * 已清零并删除（P3 读/导出批 410 `GONE_USE_TASK_EXPORT_API`，T15）：
 * `exportPrepare`（旧 `POST /exports`，含 `positions` 入参）。
 */
import { http, idempotencyHeaders } from './http.js';

/* ---------------------------------------------------------------------------
 * 任务级导出（UC-14）
 * ------------------------------------------------------------------------- */

/**
 * 创建任务级导出（`Idempotency-Key` 必填；同 key 同 hash 返回 `replayed:true`）
 * @param {string|number} taskId
 * @param {{format:string, filename?:string}} payload
 * @param {string} idempotencyKey
 * @returns {Promise<object>} `ExportResultVO{exportId, taskId, format, filename, snapshotIds, downloadUrl, replayed, createdAt}`
 */
export const createTaskExport = (taskId, payload, idempotencyKey) =>
  http.post(
    `/tasks/${taskId}/exports`,
    { ...(payload || {}), idempotencyKey },
    { headers: idempotencyHeaders(idempotencyKey) }
  );

/**
 * 导出记录列表
 * @param {string|number} taskId
 * @returns {Promise<object>} `ExportListVO{items: ExportResultVO[]}`
 */
export const listTaskExports = (taskId) => http.get(`/tasks/${taskId}/exports`);

/**
 * 受控下载（`GET /exports/:exportId/download`）：成功分支由服务端流式回写文件，前端以 `blob` 接收；
 * 失败分支仍是统一信封（HTTP 4xx/5xx，`http.js` 抛带 `bizCode/status/traceId` 的错误）。
 * @param {string|number} exportId
 * @returns {Promise<Blob|object>} 文件流（或 `ExportDownloadVO`，取决于服务端响应）
 */
export const downloadExport = (exportId) =>
  http.get(`/exports/${exportId}/download`, { responseType: 'blob' });

/* ---------------------------------------------------------------------------
 * 结果只读查阅（UC-15）
 * ------------------------------------------------------------------------- */

/**
 * 只读查阅最终结果（已裁定/已导出；仅任务成员或账号级 creator/admin）
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @returns {Promise<object>} `FinalResultDTO{taskId, taskDocumentId, docState, guidelineVersion,
 *   uniquePropositionSet, uniqueRelationSet, diagramLayout, snapshotId|null}`（展示字段见 `domain/resultView.js`）
 */
export const getFinalResult = (taskId, documentId) =>
  http.get(`/tasks/${taskId}/documents/${documentId}/result`);

export const exportsApi = {
  createTaskExport,
  listTaskExports,
  downloadExport,
  getFinalResult
};

export default exportsApi;
