/**
 * 裁定接口（P2 T9 切命题裁定 4 条端点；冻结依据 表 6-1 :410-416、表 6-3 :439-442、BE-Q3）
 *
 * 已切换（P2，命题裁定 UC-11）：
 * - `GET …/proposition-adjudication/workspace` → `PropositionWorkspaceDTO`；
 * - `PUT …/proposition-adjudication/draft` → `DraftSaveVO`（不走幂等）；
 * - `POST …/proposition-adjudication/submit`（`Idempotency-Key` 必填，scope `PROPOSITION_ADJUDICATION`）
 *   → `PropositionAdjudicationResultVO`；
 * - `POST …/proposition-adjudication/reopen-personal-finalization` → `ReopenResultVO`。
 *
 * 已清零并删除（P2 写批 410）：
 * - `adjudicate`（`POST /tasks/:id/adjudicate`，`GONE_USE_PHASED_ADJUDICATION`，T9/T14）；
 * - `getReview`（`GET /tasks/:id/review`，旧“双人切割比对”；前端并排数据统一用 workspace `columns`，
 *   不调用单独 `/review`，T8/T9 清零）。
 *
 * 关系裁定 6 条端点（`relation-adjudication/*`）在 P3 T11/T12 接入，此处暂不声明。
 */
import { http, idempotencyHeaders } from './http.js';

/* ---------------------------------------------------------------------------
 * 命题裁定（P2，UC-11）
 * ------------------------------------------------------------------------- */

/** 命题裁定工作台（`PropositionWorkspaceDTO`；只读不改状态） */
export const getPropositionWorkspace = (taskId, documentId) =>
  http.get(`/tasks/${taskId}/documents/${documentId}/proposition-adjudication/workspace`);

/**
 * 保存命题裁定草稿 → `DraftSaveVO{adjudicationId, status:'DRAFT', version, docStatus, docVersion, savedItems, savedAt}`
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{baseVersion:number,basedOnVersionIds?:number[],expectedDocVersion?:number,items:Array<object>}} payload
 */
export const savePropositionDraft = (taskId, documentId, payload) =>
  http.put(`/tasks/${taskId}/documents/${documentId}/proposition-adjudication/draft`, payload);

/**
 * 提交命题裁定（`Idempotency-Key` 必填）→ `PropositionAdjudicationResultVO`
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{baseVersion:number,basedOnVersionIds?:number[],expectedDocVersion?:number,items:Array<object>}} payload
 * @param {string} idempotencyKey
 */
export const submitPropositionAdjudication = (taskId, documentId, payload, idempotencyKey) =>
  http.post(
    `/tasks/${taskId}/documents/${documentId}/proposition-adjudication/submit`,
    { ...(payload || {}), idempotencyKey },
    { headers: idempotencyHeaders(idempotencyKey) }
  );

/**
 * 重开个人定版（命题裁定期间）→ `ReopenResultVO`
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{annotatorId:number,reason:string}} payload
 */
export const reopenPersonalFinalization = (taskId, documentId, payload) =>
  http.post(`/tasks/${taskId}/documents/${documentId}/proposition-adjudication/reopen-personal-finalization`, payload);

export const adjudicationApi = {
  getPropositionWorkspace,
  savePropositionDraft,
  submitPropositionAdjudication,
  reopenPersonalFinalization
};

export default adjudicationApi;
