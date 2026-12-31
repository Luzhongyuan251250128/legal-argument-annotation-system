/**
 * 指南与标签接口（BE-Q1(c) 冻结）
 *
 * 只读保留（**不 410**）：`GET /labels`（旧四数组形态）、`GET /tasks/:taskId/labels`（任务级快照）。
 * 指南只读（P2 起新页面可用；`GET /guides` 非 admin 仅返回 `PUBLISHED`，`GET /guides/:versionId`
 * 非 admin 读非 PUBLISHED → 403 `FORBIDDEN_NOT_GUIDE_ADMIN`）：
 * - `GET /guides` → `{items:[{id, versionNo, status, sourceFileName, notes, importedBy, importedAt, publishedBy, publishedAt}]}`；
 * - `GET /guides/:versionId` → `GuidelineVersionDTO`（含 `elementTypes[]`/`relationTypes[]`）。
 * 指南写（`POST /guides`、`publish`、`PATCH …/element-types/:typeId`、`POST …/disable`）在 P4 T19 指南管理页接入。
 *
 * 已清零并删除（P2 写批 410 `GONE_LABELS_MANAGED_BY_GUIDE`，T8）：`addLabel`（`POST /labels`）、
 * `deleteLabel`（`DELETE /labels/:code`）——标注页内嵌写按钮已移除，类型只读展示。
 */
import { http } from './http.js';

/** 全局标签（只读保留，不 410；数据源为最新 PUBLISHED 版本 v1.2 的 `annotation_enabled=1` 行） */
export const listLabels = () => http.get('/labels');
/** 任务级标签快照（只读保留，不 410）→ `{primary, secondary, locked:true, guidelineVersionId, versionNo}` */
export const taskLabels = (id) => http.get(`/tasks/${id}/labels`);
/** 指南版本列表（只读；query `status?`） */
export const listGuides = (params) => http.get('/guides', { params });
/** 指南版本详情（`GuidelineVersionDTO`，含要素类型与关系类型） */
export const getGuide = (versionId) => http.get(`/guides/${versionId}`);

export const guidesApi = { listLabels, taskLabels, listGuides, getGuide };

export default guidesApi;
