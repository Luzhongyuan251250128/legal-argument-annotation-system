'use strict';

/**
 * export 模块 api 层（薄控制器）。
 *
 * 分层约束（ADR-02 / spec §1.2）：只取参、鉴权中间件、调本模块 service、
 * 用 kernel/http `send(res, resultOrError, req.traceId)` 映射；**不写 SQL、不开事务、不判业务**。
 *
 * 计划端点（设计表 6-1/6-3，spec §2.2/§3.4；P3 T11 落地）：
 *   POST /tasks/:taskId/exports
 *   GET  /tasks/:taskId/exports
 *   GET  /exports/:exportId/download            （受控下载，审计 RESULT_VIEW / export.download）
 *   GET  /tasks/:taskId/documents/:documentId/result
 *
 * 旧接口过渡（spec §2.3 第 10 行，由 T3 统一 410 handler 在 server/routes/exports.js 承接）：
 *   `POST /exports` → 410 GONE_USE_TASK_EXPORT_API（**P3 与 T11 新导出端点同批启用**，
 *   `replacementEndpoints` = 上述前 3 条）；同批移除 `server/app.js` 的 `/exports` 静态目录，
 *   此后 `GET /exports/*` 走 kernel `notFoundHandler`。
 *   注：受控下载 handler 需在移除静态目录前就绪，避免下载空窗。
 *
 * 请求处理顺序（spec §2.1）：鉴权 401 → 权限预检 403（账号级 assertCanExport）→ 幂等键格式 422
 *   → 事务/锁 → 权限复检 403 → 幂等查找 → 状态 409 → 落库/审计 → 提交。
 */

/**
 * 构造 export 模块路由（T11 逐条挂接端点；P1 T1 仅返回空 Router，避免与旧 routes/exports.js
 * 及静态 `/exports` 目录冲突）。
 *
 * @param {object} [deps] T11 落地时取用 `{ exportService, resultQueryService, send }`
 * @returns {Array<{path: string, router: object}>}
 */
function createExportRouters(deps = {}) {
  void deps; // 骨架期占位：T11 落地时使用
  // 延迟 require：保证 P1 骨架在未安装 node_modules 时也能被 require（T1 完成标准）。
  const express = require('express');
  const tasksRouter = express.Router();
  const exportsRouter = express.Router();

  // T11 在 tasksRouter / exportsRouter 上注册上述端点；
  // 所有 handler 结构固定：取参 → 调 service → send(res, result, req.traceId)
  //（download 成功分支由 api 层按 ExportDownloadVO 回写文件流，失败分支仍走 send）。

  return [
    { path: '/tasks', router: tasksRouter },
    { path: '/exports', router: exportsRouter },
  ];
}

module.exports = { createExportRouters };
