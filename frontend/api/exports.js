/**
 * 导出接口（旧契约，P1 行为不变）
 *
 * `exportPrepare`（`POST /exports`，含旧 `positions` 入参）归 P3 读/导出批 410
 * （`GONE_USE_TASK_EXPORT_API`）；T15 改为 `POST/GET /tasks/:taskId/exports` 与
 * `GET /exports/:exportId/download` 后删除本方法（新导出端点届时可用，见 spec §4.4）。
 */
import { http } from './http.js';

/** @deprecated 旧导出准备接口，P3 批 410（`GONE_USE_TASK_EXPORT_API`），T15 清零后删除 */
export const exportPrepare = (d) => http.post('/exports', d);

export const exportsApi = { exportPrepare };

export default exportsApi;
