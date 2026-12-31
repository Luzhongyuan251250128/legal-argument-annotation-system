'use strict';

/**
 * task 模块 api 层（薄控制器）。
 *
 * 分层约束（ADR-02 / spec §1.2）：只取参、挂鉴权中间件、调本模块 service、
 * 用 kernel/http `send(res, resultOrError, req.traceId)` 映射；**不写 SQL、不开事务、不判业务**。
 *
 * 计划端点（spec §2.2(a)/(b)/(d)，P2 T6 落地；路径沿用根路径，无 /api/v1 前缀）：
 *   GET    /tasks
 *   GET    /tasks/my（app.js 另有 `/my-tasks` 兼容重写别名）
 *   GET    /tasks/:taskId
 *   GET    /tasks/:taskId/documents/:documentId
 *   POST   /tasks
 *   PUT    /tasks/:taskId
 *   POST   /tasks/:taskId/submit
 *   POST   /tasks/:taskId/terminate
 *   POST   /tasks/:taskId/reset
 *   GET    /tasks/:taskId/labels                    （只读保留，不 410）
 *   PUT    /tasks/:taskId/documents/:documentId/members
 *   PUT    /tasks/:taskId/documents/:documentId/reason
 *   POST   /documents/parse                         （保留改造，增 textLengthUtf16）
 *   POST   /documents
 *   GET    /documents
 *   GET    /documents/:documentId
 *   POST   /documents/extract-reason                （保留改造，不再直写 tasks 表）
 *
 * 旧接口过渡（spec §2.3，由 T3 统一 410 handler 在 server/routes/*.js 承接，不在本文件）：
 *   PUT  /tasks/:id/assignees、PUT /tasks/:id/adjudicators、POST /tasks/bulk-assign、
 *   POST /tasks/bulk-adjudicators → 410 GONE_TASK_LEVEL_ASSIGNMENT（P2 写批）；
 *   不 410：POST /tasks/:id/reset、PUT /tasks/:id（改新语义）、POST /tasks、POST /documents/parse、
 *   POST /documents/extract-reason、GET /tasks/:id/labels。
 *
 * 请求处理顺序（spec §2.1，除标注类外）：鉴权 401 → 权限预检 403 → 幂等键格式 422（本模块端点无幂等键）
 *   → 事务/行锁 task_documents → 权限复检 403 → 状态/版本 409 → 结构 422 → 落库/审计 → 提交。
 */

/**
 * 构造 task 模块路由（T6 逐条挂接端点；P1 T1 仅返回空 Router，避免与旧 routes/tasks.js、
 * routes/documents.js 冲突）。
 *
 * @param {object} [deps] T6 落地时取用 `{ taskService, documentService, send, authRequired }`
 * @returns {Array<{path: string, router: object}>} 需由 app/container 以 authRequired 挂载的路由
 */
function createTaskRouters(deps = {}) {
  void deps; // 骨架期占位：T6 落地时使用
  // 延迟 require：保证 P1 骨架在未安装 node_modules 时也能被 require（T1 完成标准）。
  const express = require('express');
  const tasksRouter = express.Router();
  const documentsRouter = express.Router();

  // T6 在 tasksRouter / documentsRouter 上注册端点；
  // 所有 handler 结构固定：取参 → 调 taskService/documentService → send(res, result, req.traceId)。

  return [
    { path: '/tasks', router: tasksRouter },
    { path: '/documents', router: documentsRouter },
  ];
}

module.exports = { createTaskRouters };
