'use strict';

/**
 * guide 模块 api 层（薄控制器）。
 *
 * 分层约束（ADR-02 / spec §1.2）：
 * - 只做四件事：取参、鉴权中间件、调本模块 service、用 kernel/http `send(res, resultOrError, req.traceId)` 映射；
 * - **不写 SQL、不开事务、不判业务**（业务判断与错误码全部由 service / kernel 决定）；
 * - 新模块端点响应失败用 HTTP 状态码 + 冻结 bizCode（spec §2.1），不使用旧 utils/response.js 的 `fail()`。
 *
 * 计划端点（spec §2.2(c)，P2 T4 落地；路径沿用根路径，无 /api/v1 前缀）：
 *   GET    /guides
 *   GET    /guides/:versionId
 *   POST   /guides
 *   POST   /guides/:versionId/publish
 *   PATCH  /guides/:versionId/element-types/:typeId
 *   POST   /guides/:versionId/disable
 * 相关旧接口过渡（spec §2.3，由 T3 统一 410 handler 承接，不在本模块 api 内）：
 *   GET  /labels          保留只读，P2 起经 GuideQueryPort 读取（server/routes/labels.js）；
 *   POST /labels、DELETE /labels/:code → 410 GONE_LABELS_MANAGED_BY_GUIDE。
 *
 * 请求处理顺序（spec §2.1）：鉴权 401 → 权限预检 403 → 幂等键格式 422（仅 publish 可选键）
 *   → 事务/锁 → 权限复检 403 → 幂等查找 → 状态 409 → 落库/审计 → 提交。
 */

/**
 * 构造 guide 模块路由（T4 逐条挂接端点；P1 T1 仅返回空 Router，避免与旧 routes/labels.js 冲突）。
 *
 * @param {object} [deps] T4 落地时取用 `{ guideService, send }`
 * @returns {Array<{path: string, router: object}>} 需由 app/container 以 authRequired 挂载的路由
 */
function createGuideRouters(deps = {}) {
  void deps; // 骨架期占位：T4 落地时使用
  // 延迟 require：保证 P1 骨架在未安装 node_modules 时也能被 require（T1 完成标准）。
  const express = require('express');
  const router = express.Router();

  // T4 在此注册端点（例：router.get('/', ...)、router.post('/:versionId/publish', ...)）。
  // 所有 handler 结构固定：取参 → 调 guideService → send(res, result, req.traceId)。

  return [{ path: '/guides', router }];
}

module.exports = { createGuideRouters };
