/**
 * 标注接口（旧两阶段契约，P1 行为不变）
 *
 * 现状为旧契约（一文书一版本、`PUT /tasks/:id/annotations` + `POST …/submit`），
 * 待 P2 T8/T10 切换为 `proposition-versions/current`+`finalize`、`relation-versions/current`+`submit`：
 * - 写路径（P2 写批 410，`GONE_USE_VERSIONED_ANNOTATION_API`）：`saveAnnotations`、`submitAnnotations`；
 * - 读路径（P3 读批 410，`GONE_USE_VERSIONED_ANNOTATION_API`）：`getAnnotations`、`getFinalAnnotations`。
 */
import { http } from './http.js';

/** 读当前标注（旧契约；P3 读批 410，T8/T16 清零后删除） */
export const getAnnotations = (id) => http.get(`/tasks/${id}/annotations`);
/** 保存标注草稿（旧契约；P2 写批 410，T8/T10 清零后删除） */
export const saveAnnotations = (id, d) => http.put(`/tasks/${id}/annotations`, d);
/** 提交标注（旧契约；P2 写批 410，T8/T10 清零后删除） */
export const submitAnnotations = (id) => http.post(`/tasks/${id}/annotations/submit`);
/** 读最终裁定结果（旧契约；P3 读批 410，T16 清零后删除，改用 `GET …/result`） */
export const getFinalAnnotations = (id) => http.get(`/tasks/${id}/final`);

export const annotationApi = {
  getAnnotations,
  saveAnnotations,
  submitAnnotations,
  getFinalAnnotations
};

export default annotationApi;
