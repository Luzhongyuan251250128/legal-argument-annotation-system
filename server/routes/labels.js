'use strict';

/**
 * 标签只读接口（保留只读过渡，spec §2.2(c)、§2.3 第 8–9 行；plans T3/T4）。
 *
 * - `GET /labels`：**保留只读、不 410**；旧四数组形态
 *   `{primary, secondary, primaryCatalog, secondaryCatalog}`；数据源为最新 PUBLISHED 指南版本
 *   （v1.2 #1）的 `guideline_element_types` 中 `annotation_enabled=1` 行（经 GuideQueryPort 读取，
 *   不再读旧 `labels` 表）。
 * - `POST /labels`、`DELETE /labels/:code`：批次 `labels` 启用后返回 410
 *   `GONE_LABELS_MANAGED_BY_GUIDE`（替代端点见 data.replacementEndpoints）；
 *   未启用时继续走旧实现（旧库连接期旧页面可用）。
 *
 * 保留路由在 P3（T12）统一切 `{code,bizCode,message,data,traceId}` 信封；P1–P2 保持旧
 * `{code,message,data}`（成功 code:0）。
 *
 * @param {{pool: object, guideQueryPort: object, legacy410?: {handlerFor: Function}}} deps
 * @returns {object} express.Router
 */
function createLabelsRouter(deps = {}) {
  const { pool, guideQueryPort, legacy410 } = deps;
  if (!pool) throw new TypeError('createLabelsRouter requires pool');

  const express = require('express');
  const router = express.Router();
  const { ok, fail } = require('../utils/response');
  const { authRequired } = require('../middleware/auth');

  /** 410 批次开关：启用时直接返回 410，未启用时放行到旧实现。 */
  const gate = (entryId) => (req, res, next) => {
    const handler = legacy410 && typeof legacy410.handlerFor === 'function' ? legacy410.handlerFor(entryId) : null;
    if (handler) return handler(req, res);
    return next();
  };

  // 标签体系（全局只读；数据源：最新 PUBLISHED 指南版本的 annotation_enabled=1 类型）
  router.get('/', authRequired, async (req, res) => {
    try {
      if (!guideQueryPort) return fail(res, '指南端口未就绪');
      const guideline = await guideQueryPort.findPublishedVersion(pool);
      if (!guideline) return fail(res, '尚未发布指南版本');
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
      ok(res, { primary, secondary, primaryCatalog, secondaryCatalog });
    } catch (e) {
      fail(res, '查询失败：' + e.message);
    }
  });

  // 新增标签（旧实现，批次 labels 启用后 410）
  router.post('/', gate(8), authRequired, async (req, res) => {
    const { code, name, parentCode, level } = req.body || {};
    if (!code || !name || !level) return fail(res, '缺少必要字段');
    try {
      await pool.query(
        'INSERT INTO labels (code, name, parent_code, level, enabled) VALUES (?, ?, ?, ?, 1) ' +
          'ON DUPLICATE KEY UPDATE enabled = 1, name = VALUES(name), parent_code = VALUES(parent_code)',
        [code, name, parentCode || null, level],
      );
      ok(res, { ok: true });
    } catch (e) {
      fail(res, '新增失败：' + e.message);
    }
  });

  // 删除标签（旧实现，批次 labels 启用后 410）
  router.delete('/:code', gate(9), authRequired, async (req, res) => {
    const { code } = req.params;
    try {
      await pool.query('UPDATE labels SET enabled = 0 WHERE code = ?', [code]);
      ok(res, { ok: true });
    } catch (e) {
      fail(res, '删除失败：' + e.message);
    }
  });

  return router;
}

module.exports = createLabelsRouter;
