/**
 * 指南与标签接口（BE-Q1(c) 冻结）
 *
 * 只读保留（**不 410**）：`GET /labels`（旧四数组形态）、`GET /tasks/:taskId/labels`（任务级快照）。
 * 指南只读：`GET /guides`（非 admin 仅返回 `PUBLISHED`）、`GET /guides/:versionId`（`GuidelineVersionDTO`
 * 含 `elementTypes[]`/`relationTypes[]`；非 admin 读非 PUBLISHED → 403 `FORBIDDEN_NOT_GUIDE_ADMIN`）。
 * 指南写（P3 T19 指南管理页接入；非 admin 403 `FORBIDDEN_NOT_GUIDE_ADMIN`）：
 * - `POST /guides` body `{fileName, sourceHash, parsed?:{versionNo, elementTypes, relationTypes, notes}}`
 *   （初始 `PENDING_CONFIRM`）→ `GuidelineVersionDTO`；版本冲突 409 `CONFLICT_GUIDELINE_VERSION_EXISTS`；
 * - `POST /guides/:versionId/publish` body `{versionNo?, confirmConflicts?}`（`Idempotency-Key` 可选，
 *   scope `GUIDE_PUBLISH`）；
 * - `PATCH /guides/:versionId/element-types/:typeId` body
 *   `{code?, name?, parentCode?, level?, annotationEnabled?, definition?, markerExpression?, sortOrder?}`
 *   （`:typeId=0` 表示新增；仅非 PUBLISHED 版本可改）；
 * - `POST /guides/:versionId/disable` body `{}`（仅 PUBLISHED→DISABLED）；
 *   未知目标 422 `VALIDATION_TARGET_UNKNOWN`。
 *
 * 已清零并删除（P2 写批 410 `GONE_LABELS_MANAGED_BY_GUIDE`，T8）：`addLabel`（`POST /labels`）、
 * `deleteLabel`（`DELETE /labels/:code`）——标注页内嵌写按钮已移除，类型只读展示。
 */
import { http, idempotencyHeaders } from './http.js';

/* ---------------------------------------------------------------------------
 * 只读（不 410）
 * ------------------------------------------------------------------------- */

/** 全局标签（只读保留，不 410；数据源为最新 PUBLISHED 版本 v1.2 的 `annotation_enabled=1` 行） */
export const listLabels = () => http.get('/labels');
/** 任务级标签快照（只读保留，不 410）→ `{primary, secondary, locked:true, guidelineVersionId, versionNo}` */
export const taskLabels = (id) => http.get(`/tasks/${id}/labels`);
/** 指南版本列表（只读；query `status?`）→ `{items:[{id, versionNo, status, sourceFileName, notes, importedBy, importedAt, publishedBy, publishedAt}]}` */
export const listGuides = (params) => http.get('/guides', { params });
/** 指南版本详情（`GuidelineVersionDTO`，含要素类型与关系类型） */
export const getGuide = (versionId) => http.get(`/guides/${versionId}`);

/* ---------------------------------------------------------------------------
 * 写（T19；仅系统管理员，403 `FORBIDDEN_NOT_GUIDE_ADMIN`）
 * ------------------------------------------------------------------------- */

/**
 * 导入指南版本（初始 `PENDING_CONFIRM`）→ `GuidelineVersionDTO`
 * @param {{fileName:string, sourceHash:string, parsed?:{versionNo?:string, elementTypes?:Array<object>, relationTypes?:Array<object>, notes?:string}}} payload
 */
export const createGuide = (payload) => http.post('/guides', payload);

/**
 * 发布指南版本（`Idempotency-Key` 可选，scope `GUIDE_PUBLISH`）
 * @param {string|number} versionId
 * @param {{versionNo?:string, confirmConflicts?:object}} [payload]
 * @param {string} [idempotencyKey]
 */
export const publishGuide = (versionId, payload, idempotencyKey) => {
  const body = { ...(payload || {}) };
  const config = idempotencyKey ? { headers: idempotencyHeaders(idempotencyKey) } : undefined;
  if (idempotencyKey) body.idempotencyKey = idempotencyKey;
  return http.post(`/guides/${versionId}/publish`, body, config);
};

/**
 * 新增/更新要素类型（`:typeId=0` 表示新增；仅非 PUBLISHED 版本可改）
 * @param {string|number} versionId
 * @param {string|number} typeId
 * @param {object} payload `{code?, name?, parentCode?, level?, annotationEnabled?, definition?, markerExpression?, sortOrder?}`
 */
export const upsertElementType = (versionId, typeId, payload) =>
  http.patch(`/guides/${versionId}/element-types/${typeId}`, payload);

/**
 * 停用指南版本（仅 `PUBLISHED` → `DISABLED`，仅影响新选用）
 * @param {string|number} versionId
 */
export const disableGuide = (versionId) => http.post(`/guides/${versionId}/disable`, {});

export const guidesApi = {
  listLabels,
  taskLabels,
  listGuides,
  getGuide,
  createGuide,
  publishGuide,
  upsertElementType,
  disableGuide
};

export default guidesApi;
