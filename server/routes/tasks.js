'use strict';

/**
 * 旧任务级分配接口（过渡 410，spec §2.3 第 1–4 行；plans T3/T12）。
 *
 * - `PUT /tasks/:id/assignees`（#1）、`PUT /tasks/:id/adjudicators`（#2）、
 *   `POST /tasks/bulk-assign`（#3）、`POST /tasks/bulk-adjudicators`（#4）
 *   → 批次 `task-assign` 启用后返回 410 `GONE_TASK_LEVEL_ASSIGNMENT`（替代端点
 *   `PUT /tasks/:taskId/documents/:documentId/members`）。
 * - T12（P3）：旧实现（直连旧库列 `task_assignees`/`task_adjudicators`/`tasks.*`）已随 v2 切库清理；
 *   批次未启用时不再服务旧实现，落到 kernel `notFoundHandler`（404）。
 *
 * @param {{legacy410?: {handlerFor: Function}}} [deps]
 * @returns {object} express.Router
 */
function createLegacyTasksRouter(deps = {}) {
  const legacy410 = deps.legacy410;
  const express = require('express');
  const router = express.Router();

  /** 410 批次开关：启用时直接返回 410；未启用时 404（旧实现已清理，可回退处理见 §2.3）。 */
  const gate = (entryId) => (req, res, next) => {
    const handler = legacy410 && typeof legacy410.handlerFor === 'function' ? legacy410.handlerFor(entryId) : null;
    if (handler) return handler(req, res);
    return next();
  };

  router.put('/:id/assignees', gate(1));
  router.put('/:id/adjudicators', gate(2));
  router.post('/bulk-assign', gate(3));
  router.post('/bulk-adjudicators', gate(4));

  return router;
}

module.exports = createLegacyTasksRouter;
