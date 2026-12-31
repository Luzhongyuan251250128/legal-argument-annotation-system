'use strict';

/**
 * 旧导出接口（过渡 410，spec §2.3 第 10 行；plans T3/T11/T12）。
 *
 * - `POST /exports`：批次 `exports`（**与 P3 T11 新导出端点同批启用**，默认空批次可回退）启用后
 *   返回 410 `GONE_USE_TASK_EXPORT_API`；替代端点：
 *   `POST /tasks/:taskId/exports`、`GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`。
 * - T11/T12（P3）：旧实现（读活表 + 静态目录 + 同名覆盖写）与 `server/app.js` 的 `/exports` 静态目录
 *   一并清理；批次未启用时落到 kernel `notFoundHandler`（404），不再生成旧格式导出文件。
 *
 * @param {{legacy410?: {handlerFor: Function}}} [deps]
 * @returns {object} express.Router
 */
function createLegacyExportsRouter(deps = {}) {
  const legacy410 = deps.legacy410;
  const express = require('express');
  const router = express.Router();

  const gate = (entryId) => (req, res, next) => {
    const handler = legacy410 && typeof legacy410.handlerFor === 'function' ? legacy410.handlerFor(entryId) : null;
    if (handler) return handler(req, res);
    return next();
  };

  router.post('/', gate(10));

  return router;
}

module.exports = createLegacyExportsRouter;
