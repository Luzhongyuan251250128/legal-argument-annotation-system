/**
 * 教学接口（现状仅声明、页面未调用；P4 T18 按 BE-Q1(g) 最小集替换）
 *
 * 旧 `GET/POST /teaching/practice` 由 P4 定为 410 或 404（不套用现有 4 个 `GONE_*`）。
 */
import { http } from './http.js';

/** @deprecated P4 下线（`/teaching/practice`），当前页面未调用 */
export const listPractice = () => http.get('/teaching/practice');
/** @deprecated P4 下线（`/teaching/practice`），当前页面未调用 */
export const publishPractice = (d) => http.post('/teaching/practice', d);

export const teachingApi = { listPractice, publishPractice };

export default teachingApi;
