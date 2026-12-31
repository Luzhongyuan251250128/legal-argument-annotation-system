/**
 * 裁定接口（P2 T9 切命题裁定 4 条端点；P3 T11/T12 切关系裁定 6 条端点）
 * 冻结依据 表 6-1 :410-416、表 6-3 :439-447、表 6-4b、BE-Q3
 *
 * 命题裁定（P2，UC-11）：
 * - `GET …/proposition-adjudication/workspace` → `PropositionWorkspaceDTO`；
 * - `PUT …/proposition-adjudication/draft` → `DraftSaveVO`（不走幂等）；
 * - `POST …/proposition-adjudication/submit`（`Idempotency-Key` 必填，scope `PROPOSITION_ADJUDICATION`）
 *   → `PropositionAdjudicationResultVO`；
 * - `POST …/proposition-adjudication/reopen-personal-finalization` → `ReopenResultVO`。
 *
 * 关系裁定（P3 T11/T12，UC-12/UC-13）：
 * - `GET …/relation-adjudication/workspace` → `RelationWorkspaceDTO`（`columns/uniquePropositionSet/
 *   blockingItems/warnings/draft/editable/singleVersionFlag/docVersion/granularityHint?`）；
 * - `PUT …/relation-adjudication/draft`（`{baseVersion, basedOnVersionIds?, expectedDocVersion?, items,
 *   declareNoRelation?, noRelationReason?}`）→ `DraftSaveVO`；
 * - `POST …/relation-adjudication/submit`（`Idempotency-Key` 必填，scope `RELATION_ADJUDICATION`）
 *   → `RelationAdjudicationResultVO`（`replayed`）；409 `CONFLICT_PENDING_ITEMS` 带 `data.blockingItems`；
 * - `POST …/relation-adjudication/proposition-revisions`（`{baseVersion, baseRevisionNo, kind, payload,
 *   changeReason≥10 字}`，五 `kind`）→ `RevisionResultVO`；`PENDING_REMAP` 仅 warning；
 * - `PUT …/relation-adjudication/diagram`（`{layoutJson, layoutVersion?}`）→ `WorkbenchDiagramVO`；
 * - `POST …/relation-adjudication/expert-referrals`（`{op:'CREATE'|'BACKFILL'|'WITHDRAW', …}`）
 *   → `ExpertReferralVO`；409 `CONFLICT_EXPERT_REFERRAL_DISABLED`/`CONFLICT_REFERRAL_STATE`。
 *
 * 已清零并删除（P2 写批 410）：
 * - `adjudicate`（`POST /tasks/:id/adjudicate`，`GONE_USE_PHASED_ADJUDICATION`，T9/T14）；
 * - `getReview`（`GET /tasks/:id/review`，旧“双人切割比对”；前端并排数据统一用 workspace `columns`，
 *   不调用单独 `/review`，T8/T9 清零）。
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

/* ---------------------------------------------------------------------------
 * 关系裁定（P3 T11/T12，UC-12/UC-13）
 * ------------------------------------------------------------------------- */

/** 关系裁定工作台（`RelationWorkspaceDTO`；只读不改状态） */
export const getRelationWorkspace = (taskId, documentId) =>
  http.get(`/tasks/${taskId}/documents/${documentId}/relation-adjudication/workspace`);

/**
 * 保存关系裁定草稿（含 `RESOLVE_RELABEL`/`REJECT` 清零动作）→ `DraftSaveVO`
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{baseVersion:number,basedOnVersionIds?:number[],expectedDocVersion?:number,items:Array<object>,declareNoRelation?:boolean,noRelationReason?:string}} payload
 */
export const saveRelationDraft = (taskId, documentId, payload) =>
  http.put(`/tasks/${taskId}/documents/${documentId}/relation-adjudication/draft`, payload);

/**
 * 提交关系裁定（`Idempotency-Key` 必填，scope `RELATION_ADJUDICATION`）→ `RelationAdjudicationResultVO`
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{baseVersion:number,basedOnVersionIds?:number[],expectedDocVersion?:number,items:Array<object>,declareNoRelation?:boolean,noRelationReason?:string}} payload
 * @param {string} idempotencyKey
 */
export const submitRelationAdjudication = (taskId, documentId, payload, idempotencyKey) =>
  http.post(
    `/tasks/${taskId}/documents/${documentId}/relation-adjudication/submit`,
    { ...(payload || {}), idempotencyKey },
    { headers: idempotencyHeaders(idempotencyKey) }
  );

/**
 * 修订唯一命题集（BR-82）→ `RevisionResultVO`
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{baseVersion:number,baseRevisionNo:number,expectedDocVersion?:number,kind:'ADD'|'REMOVE'|'MERGE'|'UPDATE_BOUNDARY'|'RELABEL_TYPE',payload:{uniquePropositionId?:number,uniquePropositionIds?:number[],changes?:object,newProposition?:object},changeReason:string}} payload
 */
export const reviseUniquePropositionSet = (taskId, documentId, payload) =>
  http.post(`/tasks/${taskId}/documents/${documentId}/relation-adjudication/proposition-revisions`, payload);

/**
 * 保存关系裁定工作台布局（`layoutVersion` 乐观锁，失配 409 提示重载）→ `WorkbenchDiagramVO`
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{layoutJson:{nodes:Array<object>,edges:Array<object>,canvasW?:number,canvasH?:number,zoom?:number},layoutVersion?:number}} payload
 */
export const saveRelationAdjudicationDiagram = (taskId, documentId, payload) =>
  http.put(`/tasks/${taskId}/documents/${documentId}/relation-adjudication/diagram`, payload);

/**
 * 专家裁决登记/回填/撤回（专家不是系统角色，仅登记结论）→ `ExpertReferralVO`
 * `CREATE`: `{op,targetKey,disputePoint,question}`；`BACKFILL`: `{op,referralId,conclusion,attachmentPath?}`；
 * `WITHDRAW`: `{op,referralId}`。
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{op:'CREATE'|'BACKFILL'|'WITHDRAW',targetKey?:string,disputePoint?:string,question?:string,referralId?:number,conclusion?:string,attachmentPath?:string}} payload
 */
export const submitExpertReferral = (taskId, documentId, payload) =>
  http.post(`/tasks/${taskId}/documents/${documentId}/relation-adjudication/expert-referrals`, payload);

export const adjudicationApi = {
  getPropositionWorkspace,
  savePropositionDraft,
  submitPropositionAdjudication,
  reopenPersonalFinalization,
  getRelationWorkspace,
  saveRelationDraft,
  submitRelationAdjudication,
  reviseUniquePropositionSet,
  saveRelationAdjudicationDiagram,
  submitExpertReferral
};

export default adjudicationApi;
