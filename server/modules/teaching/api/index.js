'use strict';

/**
 * teaching 模块 api 层（薄控制器，P4）。
 *
 * 分层约束（ADR-02 / spec §1.2）：只取参、鉴权/角色中间件、调本模块 service、
 * 用 kernel/http `send(res, resultOrError, req.traceId)` 映射；不写 SQL、不开事务、不判业务。
 *
 * 计划端点（spec §2.2(g) 最小集，P4 T13 细化冻结；路径沿用根路径，无 /api/v1 前缀）：
 *   GET  /teaching/practices
 *   POST /teaching/practices
 *   POST /teaching/practices/:practiceId/publish
 *   GET  /teaching/practices/:practiceId
 *   POST /teaching/practices/:practiceId/submissions
 *   GET  /teaching/practices/:practiceId/submissions
 *   POST /teaching/submissions/:submissionId/reviews
 *   GET  /teaching/practices/:practiceId/stats
 *   GET  /teaching/practices/:practiceId/stats/export?format=CSV|PDF
 *
 * 旧接口过渡（spec §2.3 第 14 行）：`GET /teaching/practice`、`POST /teaching/practice`（单数路径）
 *   在 P4 教学模块上线时定为 410 或 404（**不套用既有 4 个 GONE_* 码，含新增第 60 码**；
 *   前端现未调用，旧表已归档 `teaching_practices_legacy`）。
 */

/**
 * 构造 teaching 模块路由（P4 落地；P1 T1 仅返回空 Router，避免与旧 routes/teaching.js 冲突）。
 *
 * @param {object} [deps] P4 落地时取用 `{ teachingService, send }`
 * @returns {Array<{path: string, router: object}>}
 */
function createTeachingRouters(deps = {}) {
  void deps; // 骨架期占位：P4 落地时使用
  // 延迟 require：保证 P1 骨架在未安装 node_modules 时也能被 require（T1 完成标准）。
  const express = require('express');
  const teachingRouter = express.Router();

  // P4 在 teachingRouter 上注册上述端点；所有 handler 结构固定：
  // 取参 → 调 teachingService → send(res, result, req.traceId)。

  return [{ path: '/teaching', router: teachingRouter }];
}

module.exports = { createTeachingRouters };
