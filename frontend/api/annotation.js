/**
 * 标注接口（P2 T8/T10 切版本化契约；冻结依据 表 6-1 :416-417、表 6-3 :443/:448、BE-Q1(e)）
 *
 * 已切换（P2）：
 * - 命题：`GET/PUT …/proposition-versions/current`、`POST …/proposition-versions/finalize`（`Idempotency-Key` 必填）；
 * - 关系：`GET/PUT …/relation-versions/current`、`POST …/relation-versions/submit`（`Idempotency-Key` 必填）；
 * - 标注布局：`PUT /tasks/:taskId/documents/:documentId/annotation-diagram`（`AnnotationDiagramVO`，`layoutVersion` 乐观锁）。
 *
 * 旧写方法 `saveAnnotations`（`PUT /tasks/:id/annotations`）与 `submitAnnotations`
 * （`POST /tasks/:id/annotations/submit`）已随 T8/T10 清零并删除（P2 写批 410 `GONE_USE_VERSIONED_ANNOTATION_API`）。
 *
 * 旧读方法 `getAnnotations`（`GET /tasks/:id/annotations`）与 `getFinalAnnotations`
 * （`GET /tasks/:id/final`）已随 T16 清零并删除（P3 读/导出批 410 `GONE_USE_VERSIONED_ANNOTATION_API`）：
 * 结果只读查阅改走 `GET /tasks/:taskId/documents/:documentId/result`（见 `api/exports.js`）。
 */
import { http, idempotencyHeaders } from './http.js';

/* ---------------------------------------------------------------------------
 * 新契约（P2）：命题标注 / 关系标注 / 标注布局
 * ------------------------------------------------------------------------- */

/** 读当前命题版本（`PropositionVersionDTO`） */
export const getPropositionVersionCurrent = (taskId, documentId) =>
  http.get(`/tasks/${taskId}/documents/${documentId}/proposition-versions/current`);

/**
 * 保存命题草稿
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{baseVersion:number,expectedDocVersion?:number,propositions:Array<object>}} payload
 */
export const savePropositionVersionCurrent = (taskId, documentId, payload) =>
  http.put(`/tasks/${taskId}/documents/${documentId}/proposition-versions/current`, payload);

/**
 * 命题定版（`Idempotency-Key` 必填；scope `PROPOSITION_FINALIZE`）
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{baseVersion:number}} payload
 * @param {string} idempotencyKey
 */
export const finalizePropositionVersion = (taskId, documentId, payload, idempotencyKey) =>
  http.post(
    `/tasks/${taskId}/documents/${documentId}/proposition-versions/finalize`,
    { ...(payload || {}), idempotencyKey },
    { headers: idempotencyHeaders(idempotencyKey) }
  );

/** 读当前关系版本（`PropositionVersionDTO`，`stage='RELATION'`） */
export const getRelationVersionCurrent = (taskId, documentId) =>
  http.get(`/tasks/${taskId}/documents/${documentId}/relation-versions/current`);

/**
 * 保存关系草稿
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{baseVersion:number,expectedDocVersion?:number,relations:Array<object>,declareNoRelation?:boolean,noRelationReason?:string}} payload
 */
export const saveRelationVersionCurrent = (taskId, documentId, payload) =>
  http.put(`/tasks/${taskId}/documents/${documentId}/relation-versions/current`, payload);

/**
 * 关系提交（`Idempotency-Key` 必填；scope `RELATION_VERSION_SUBMIT`）→ `RelationVersionSubmitVO`
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{baseVersion:number,expectedDocVersion?:number,relations:Array<object>,declareNoRelation:boolean,noRelationReason?:string}} payload
 * @param {string} idempotencyKey
 */
export const submitRelationVersion = (taskId, documentId, payload, idempotencyKey) =>
  http.post(
    `/tasks/${taskId}/documents/${documentId}/relation-versions/submit`,
    { ...(payload || {}), idempotencyKey },
    { headers: idempotencyHeaders(idempotencyKey) }
  );

/**
 * 保存标注布局（BE-Q1(e)）→ `AnnotationDiagramVO{layoutJson, layoutVersion, diagramHash?, savedAt}`
 * 只传 `{layoutJson:{nodes,edges,canvasW?,canvasH?,zoom?}, layoutVersion?}`；不走幂等。
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{layoutJson:object,layoutVersion?:number}} payload
 */
export const saveAnnotationDiagram = (taskId, documentId, payload) =>
  http.put(`/tasks/${taskId}/documents/${documentId}/annotation-diagram`, payload);

/* ---------------------------------------------------------------------------
 * 旧读路径已清零（P3 读/导出批 410；T16 删除）
 *
 * `getAnnotations`（`GET /tasks/:id/annotations`）与 `getFinalAnnotations`（`GET /tasks/:id/final`）
 * 已随 T16 清零并删除：结果只读查阅改走 `GET /tasks/:taskId/documents/:documentId/result`
 * （`api/exports.js` 的 `getFinalResult`）。
 * ------------------------------------------------------------------------- */

export const annotationApi = {
  getPropositionVersionCurrent,
  savePropositionVersionCurrent,
  finalizePropositionVersion,
  getRelationVersionCurrent,
  saveRelationVersionCurrent,
  submitRelationVersion,
  saveAnnotationDiagram
};

export default annotationApi;
