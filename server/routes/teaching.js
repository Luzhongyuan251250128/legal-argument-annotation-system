'use strict';

/**
 * 旧教学练习接口（P4 才迁 `server/modules/teaching` 与 `teaching_*` 独立表；spec §2.2(g)、§2.3 第 14 行）。
 *
 * P3 T12 最小改造：统一 kernel/http 信封；旧 `teaching_practices` 表已归档为
 * `teaching_practices_legacy`（v2 无旧表名），P4 教学模块上线时本路由整体 410 或 404 下线。
 */

const express = require('express');
const pool = require('../db');
const { send, ServiceResult } = require('../kernel/http');
const { authRequired } = require('../middleware/auth');

const router = express.Router();

const traceIdOf = (req) => (req && typeof req.traceId === 'string' ? req.traceId : '');
const ok = (res, req, data) => send(res, ServiceResult.ok(data, traceIdOf(req)), traceIdOf(req));
const failBiz = (res, req, status, bizCode, message) =>
  send(res, ServiceResult.fail(status, bizCode, message, null, traceIdOf(req)), traceIdOf(req));

// 拉取练习列表（P4 迁 teaching_* 表；当前旧表不存在时返回空列表并保持只读语义）
router.get('/practice', authRequired, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, title, description, source_text, standard_annotation_json, published_by, published_at FROM teaching_practices ORDER BY published_at DESC',
    );
    return ok(res, req, {
      items: rows.map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        sourceText: r.source_text,
        standard: (function () {
          try {
            return typeof r.standard_annotation_json === 'string'
              ? JSON.parse(r.standard_annotation_json)
              : r.standard_annotation_json;
          } catch (e) {
            return null;
          }
        })(),
        publishedBy: r.published_by,
        publishedAt: r.published_at,
      })),
    });
  } catch (e) {
    if (e && (e.code === 'ER_NO_SUCH_TABLE' || e.errno === 1146)) {
      return ok(res, req, { items: [] });
    }
    return send(res, e, traceIdOf(req));
  }
});

// 发布练习（P4 由 teaching 模块替代）
router.post('/practice', authRequired, async (req, res) => {
  const { title, description, sourceText, standard } = req.body || {};
  if (!title) return failBiz(res, req, 422, 'VALIDATION_REQUIRED_FIELD_MISSING', '缺少标题');
  try {
    const [r] = await pool.query(
      'INSERT INTO teaching_practices (title, description, source_text, standard_annotation_json, published_by) VALUES (?, ?, ?, ?, ?)',
      [title, description || null, sourceText || null, JSON.stringify(standard || {}), req.user.id],
    );
    return ok(res, req, { id: r.insertId });
  } catch (e) {
    if (e && (e.code === 'ER_NO_SUCH_TABLE' || e.errno === 1146)) {
      return failBiz(res, req, 404, 'NOT_FOUND_TASK', '教学模块将在 P4 上线（旧表已归档 legacy）');
    }
    return send(res, e, traceIdOf(req));
  }
});

module.exports = router;
