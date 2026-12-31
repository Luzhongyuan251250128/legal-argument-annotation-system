'use strict';

/**
 * annotation 模块 api 层（薄控制器）。
 *
 * 分层约束（ADR-02 / spec §1.2）：只取参、鉴权中间件、调本模块 service、
 * 用 kernel/http `send(res, resultOrError, req.traceId)` 映射；**不写 SQL、不开事务、不判业务**。
 *
 * 计划端点（spec §2.2(e)/(f)，P2 T7/T8 落地；路径沿用根路径，无 /api/v1 前缀）：
 *   GET    /tasks/:taskId/documents/:documentId/proposition-versions/current
 *   PUT    /tasks/:taskId/documents/:documentId/proposition-versions/current
 *   POST   /tasks/:taskId/documents/:documentId/proposition-versions/finalize
 *   GET    /tasks/:taskId/documents/:documentId/relation-versions/current
 *   PUT    /tasks/:taskId/documents/:documentId/relation-versions/current
 *   POST   /tasks/:taskId/documents/:documentId/relation-versions/submit
 *   PUT    /tasks/:taskId/documents/:documentId/annotation-diagram
 *   GET    /tasks/:taskId/documents/:documentId/review
 *
 * 旧接口过渡（spec §2.3，由 T3 统一 410 handler 在 server/routes/annotations.js 承接，不在本文件）：
 *   - P2 写批：PUT /tasks/:id/annotations、POST /tasks/:id/annotations/submit →
 *     410 GONE_USE_VERSIONED_ANNOTATION_API（第 60 码，待 kernel 补入 BIZ_CODE_HTTP）；
 *   - P3 读路径批：GET /tasks/:id/annotations、GET /tasks/:id/final、GET /tasks/:id/review →
 *     同码；P1–P2 保留旧实现旧 DTO，旧标注页/结果页仍依赖。
 *
 * 请求处理顺序（spec §2.1，标注类）：鉴权 401 → 权限预检 403 → 幂等键格式 422（仅 finalize /
 *   submitRelationVersion）→ 事务/行锁 task_documents → 权限复检 403 → 幂等查找 →
 *   状态/版本 409 → 结构校验 422 → 落库/状态迁移/审计 → 提交。
 */

/**
 * 构造 annotation 模块路由（T7/T8 逐条挂接端点；P1 T1 仅返回空 Router，
 * 避免与旧 routes/annotations.js 冲突）。
 *
 * @param {object} [deps] T7/T8 落地时取用 `{ annotationService, send }`
 * @returns {Array<{path: string, router: object}>}
 */
function createAnnotationRouters(deps = {}) {
  void deps; // 骨架期占位：T7/T8 落地时使用
  // 延迟 require：保证 P1 骨架在未安装 node_modules 时也能被 require（T1 完成标准）。
  const express = require('express');
  const tasksRouter = express.Router();

  // T7/T8 在 tasksRouter 上注册上述端点；
  // 所有 handler 结构固定：取参 → 调 annotationService → send(res, result, req.traceId)。

  return [{ path: '/tasks', router: tasksRouter }];
}

module.exports = { createAnnotationRouters };
