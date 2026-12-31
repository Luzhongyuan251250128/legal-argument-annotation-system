'use strict';

/**
 * adjudication 模块 api 层（薄控制器）。
 *
 * 分层约束（ADR-02 / spec §1.2）：只取参、鉴权中间件、调本模块 service、
 * 用 kernel/http `send(res, resultOrError, req.traceId)` 映射；**不写 SQL、不开事务、不判业务**。
 *
 * 计划端点（设计表 6-1 / 6-3，spec §2.2；P2 T9 命题裁定、P2→P3 T10 关系裁定）：
 * 命题裁定（4）：
 *   GET  /tasks/:taskId/documents/:documentId/proposition-adjudication/workspace
 *   PUT  /tasks/:taskId/documents/:documentId/proposition-adjudication/draft
 *   POST /tasks/:taskId/documents/:documentId/proposition-adjudication/submit
 *   POST /tasks/:taskId/documents/:documentId/proposition-adjudication/reopen-personal-finalization
 * 关系裁定（6）：
 *   GET  /tasks/:taskId/documents/:documentId/relation-adjudication/workspace
 *   PUT  /tasks/:taskId/documents/:documentId/relation-adjudication/draft
 *   POST /tasks/:taskId/documents/:documentId/relation-adjudication/submit
 *   POST /tasks/:taskId/documents/:documentId/relation-adjudication/proposition-revisions
 *   PUT  /tasks/:taskId/documents/:documentId/relation-adjudication/diagram
 *   POST /tasks/:taskId/documents/:documentId/relation-adjudication/expert-referrals
 *
 * 旧接口过渡（spec §2.3 第 7 行，由 T3 统一 410 handler 在 server/routes/adjudications.js 承接）：
 *   `POST /tasks/:id/adjudicate` → P2 起 410 GONE_USE_PHASED_ADJUDICATION，
 *   `data.replacementEndpoints` = 上述 10 条（元素格式 `"METHOD /path"`，保留 `:taskId`/`:documentId`）；
 *   P3 随旧裁定路由与 `server/utils/finalVersion.js` 一并删除（此后 404）。
 *   410 handler 不进入业务写逻辑、不写业务审计。
 *
 * 请求处理顺序（spec §2.1）：鉴权 401 → 权限预检 403 → 幂等键格式 422（仅 submit）→
 *   事务/行锁 task_documents → 权限复检 403 → 幂等查找 → 状态/版本 409 →
 *   阻断 409 → 条目/结构 422 → 图示 422 → 落库/快照/状态/审计 → 提交。
 */

/**
 * 构造 adjudication 模块路由（T9/T10 逐条挂接端点；P1 T1 仅返回空 Router，
 * 避免与旧 routes/adjudications.js 冲突）。
 *
 * @param {object} [deps] T9/T10 落地时取用 `{ adjudicationService, expertReferralService, send }`
 * @returns {Array<{path: string, router: object}>}
 */
function createAdjudicationRouters(deps = {}) {
  void deps; // 骨架期占位：T9/T10 落地时使用
  // 延迟 require：保证 P1 骨架在未安装 node_modules 时也能被 require（T1 完成标准）。
  const express = require('express');
  const tasksRouter = express.Router();

  // T9/T10 在 tasksRouter 上注册上述 10 个端点；
  // 所有 handler 结构固定：取参 → 调 service → send(res, result, req.traceId)。

  return [{ path: '/tasks', router: tasksRouter }];
}

module.exports = { createAdjudicationRouters };
