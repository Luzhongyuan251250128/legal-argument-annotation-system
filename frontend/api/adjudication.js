/**
 * 裁定接口（旧两阶段契约，P1 行为不变）
 *
 * - `getReview`（`GET /tasks/:id/review`，旧“双人切割比对”）：前端 FE-Q1 已明确新并排数据统一用
 *   workspace 的 `columns`、不调用单独 `/review`；旧路径归 P3 读批 410，T8/T9 清零后删除；
 * - `adjudicate`（`POST /tasks/:id/adjudicate`）：P2 写批 410（`GONE_USE_PHASED_ADJUDICATION`），
 *   T9/T14 切换为命题裁定 4 条 + 关系裁定 6 条端点后删除。
 */
import { http } from './http.js';

/** @deprecated 旧切割比对读路径，P3 读批 410（`GONE_USE_VERSIONED_ANNOTATION_API`），T8/T9 清零后删除 */
export const getReview = (id) => http.get(`/tasks/${id}/review`);
/** @deprecated 旧两阶段裁定提交，P2 写批 410（`GONE_USE_PHASED_ADJUDICATION`），T9/T14 清零后删除 */
export const adjudicate = (id, d) => http.post(`/tasks/${id}/adjudicate`, d);

export const adjudicationApi = { getReview, adjudicate };

export default adjudicationApi;
