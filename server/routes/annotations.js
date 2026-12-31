'use strict';

/**
 * 旧标注接口（过渡 410，spec §2.3 第 5–6、11–13 行；plans T3/T12）。
 *
 * - 写路径（批次 `annotations-write`，P2 写批）：`PUT /tasks/:id/annotations`（#5）、
 *   `POST /tasks/:id/annotations/submit`（#6）→ 410 `GONE_USE_VERSIONED_ANNOTATION_API`；
 * - 读路径（批次 `annotations-read`，P3 读路径批）：`GET /tasks/:id/annotations`（#11）、
 *   `GET /tasks/:id/final`（#12）、`GET /tasks/:id/review`（#13）→ 同码 410；
 * - T12（P3）：旧实现（直连旧库列 `tasks.source_text/is_created/annotation_submitted/adjudicated/
 *   final_annotation_version_id`、旧 `propositions.primary_label`/`relations.type` 等）已随 v2 切库清理；
 *   批次未启用时落到 kernel `notFoundHandler`（404）。
 *
 * 新端点由 annotation 模块（server/modules/annotation/api）提供。
 *
 * @param {{legacy410?: {handlerFor: Function}}} [deps]
 * @returns {object} express.Router
 */
function createLegacyAnnotationsRouter(deps = {}) {
  const legacy410 = deps.legacy410;
  const express = require('express');
  const router = express.Router();

  const gate = (entryId) => (req, res, next) => {
    const handler = legacy410 && typeof legacy410.handlerFor === 'function' ? legacy410.handlerFor(entryId) : null;
    if (handler) return handler(req, res);
    return next();
  };

  router.get('/:id/annotations', gate(11));
  router.put('/:id/annotations', gate(5));
  router.post('/:id/annotations/submit', gate(6));
  router.get('/:id/final', gate(12));
  router.get('/:id/review', gate(13));

  return router;
}

module.exports = createLegacyAnnotationsRouter;
