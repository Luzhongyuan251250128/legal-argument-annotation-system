'use strict';

/**
 * 标签只读接口（保留只读过渡，spec §2.2(c)、§2.3 第 8–9 行；plans T3/T4/T12）。
 *
 * - `GET /labels`：**保留只读、不 410**；旧四数组形态
 *   `{primary, secondary, primaryCatalog, secondaryCatalog}`；数据源为最新 PUBLISHED 指南版本
 *   （v1.2 #1）的 `guideline_element_types` 中 `annotation_enabled=1` 行（经 GuideQueryPort 读取）。
 * - `POST /labels`、`DELETE /labels/:code`：批次 `labels` 启用后返回 410
 *   `GONE_LABELS_MANAGED_BY_GUIDE`（替代端点见 data.replacementEndpoints）；
 *   T12（P3）已清理旧实现（旧 `labels` 表在 v2 不存在）；批次未启用时落到 kernel 404。
 *
 * P3 起统一 kernel/http 信封 `{code,bizCode,message,data,traceId}`。
 *
 * @param {{pool: object, guideQueryPort: object, legacy410?: {handlerFor: Function}}} deps
 * @returns {object} express.Router
 */
function createLabelsRouter(deps = {}) {
  const { pool, guideQueryPort, legacy410 } = deps;
  if (!pool) throw new TypeError('createLabelsRouter requires pool');

  const express = require('express');
  const router = express.Router();
  const { send, ServiceResult } = require('../kernel/http');
  const { authRequired } = require('../middleware/auth');

  const traceIdOf = (req) => (req && typeof req.traceId === 'string' ? req.traceId : '');
  const ok = (res, req, data) => send(res, ServiceResult.ok(data, traceIdOf(req)), traceIdOf(req));
  const failBiz = (res, req, status, bizCode, message, data) =>
    send(res, ServiceResult.fail(status, bizCode, message, data === undefined ? null : data, traceIdOf(req)), traceIdOf(req));

  /** 410 批次开关：启用时直接返回 410，未启用时放行（旧实现已清理 → kernel 404）。 */
  const gate = (entryId) => (req, res, next) => {
    const handler = legacy410 && typeof legacy410.handlerFor === 'function' ? legacy410.handlerFor(entryId) : null;
    if (handler) return handler(req, res);
    return next();
  };

  // 标签体系（全局只读；数据源：最新 PUBLISHED 指南版本的 annotation_enabled=1 类型）
  router.get('/', authRequired, async (req, res) => {
    try {
      if (!guideQueryPort) return failBiz(res, req, 500, 'INTERNAL_ERROR', '指南端口未就绪');
      const guideline = await guideQueryPort.findPublishedVersion(pool);
      if (!guideline) return failBiz(res, req, 404, 'NOT_FOUND_TASK', '尚未发布指南版本', { resource: 'GUIDELINE_VERSION', id: null });
      const enabled = (guideline.elementTypes || []).filter((t) => t.annotationEnabled);
      const primary = [];
      const secondary = [];
      const primaryCatalog = [];
      const secondaryCatalog = [];
      for (const type of enabled) {
        const item = { code: type.code, name: type.name, parentCode: type.parentCode || null };
        if (type.level === 'primary') {
          primary.push(item);
          primaryCatalog.push(item);
        } else if (type.level === 'secondary') {
          secondary.push(item);
          secondaryCatalog.push(item);
        }
      }
      return ok(res, req, { primary, secondary, primaryCatalog, secondaryCatalog });
    } catch (e) {
      return send(res, e, traceIdOf(req));
    }
  });

  // 旧标签写接口（批次 labels 启用后 410；未启用 → 404，旧实现已清理）
  router.post('/', gate(8), authRequired);
  router.delete('/:code', gate(9), authRequired);

  return router;
}

module.exports = createLabelsRouter;
