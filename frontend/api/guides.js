/**
 * 指南与标签接口
 *
 * 现状（P1 保留）：`GET /labels`、`GET /tasks/:taskId/labels` 只读保留**不 410**（BE-Q1(c)、BE-Q2）；
 * `POST /labels`、`DELETE /labels/:code` 属 P2 写批 410（`GONE_LABELS_MANAGED_BY_GUIDE`），
 * 由 T8（移除标注页内嵌写按钮）或 T19（指南管理页）清零后删除本文件对应方法。
 * P2/P4 新页面改用 `GET /guides`、`GET /guides/:versionId`（T19 接入，当前未实现）。
 */
import { http } from './http.js';

export const listLabels = () => http.get('/labels');
/** @deprecated P2 写批 410（`GONE_LABELS_MANAGED_BY_GUIDE`），T8/T19 清零后删除 */
export const addLabel = (d) => http.post('/labels', d);
/** @deprecated P2 写批 410（`GONE_LABELS_MANAGED_BY_GUIDE`），T8/T19 清零后删除 */
export const deleteLabel = (code) => http.delete(`/labels/${code}`);
/** 任务级标签快照（只读保留，不 410） */
export const taskLabels = (id) => http.get(`/tasks/${id}/labels`);

export const guidesApi = { listLabels, addLabel, deleteLabel, taskLabels };

export default guidesApi;
