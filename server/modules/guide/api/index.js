'use strict';

/**
 * guide 模块 api 层（薄控制器）。
 *
 * 分层约束（ADR-02 / spec §1.2）：
 * - 只做四件事：取参、鉴权中间件、调本模块 service、用 kernel/http `send(res, resultOrError, req.traceId)` 映射；
 * - **不写 SQL、不开事务、不判业务**（业务判断与错误码全部由 service / kernel 决定）；
 * - 新模块端点响应失败用 HTTP 状态码 + 冻结 bizCode（spec §2.1），不使用旧 utils/response.js 的 `fail()`。
 *
 * 端点（spec §2.2(c)，P2 T4 落地；路径沿用根路径，无 /api/v1 前缀）：
 *   GET    /guides
 *   GET    /guides/:versionId
 *   POST   /guides
 *   POST   /guides/:versionId/publish
 *   PATCH  /guides/:versionId/element-types/:typeId
 *   POST   /guides/:versionId/disable
 * 相关旧接口过渡（spec §2.3，由 T3 统一 410 handler 承接，不在本模块 api 内）：
 *   GET  /labels          保留只读，P2 起经 GuideQueryPort 读取（server/routes/labels.js）；
 *   POST /labels、DELETE /labels/:code → 410 GONE_LABELS_MANAGED_BY_GUIDE。
 */

/**
 * 构造 guide 模块路由。
 *
 * @param {object} [deps] `{ guideService, send }`
 * @returns {Array<{path: string, router: object}>} 需由 app/container 以 authRequired 挂载的路由
 */
function createGuideRouters(deps = {}) {
  const { guideService, send } = deps;
  if (!guideService) throw new TypeError('createGuideRouters requires guideService');
  if (typeof send !== 'function') throw new TypeError('createGuideRouters requires send');

  const express = require('express');
  const router = express.Router();

  /** 由 req 派生 operator 上下文（userId + traceId + ip）。 */
  const operatorOf = (req) => ({
    userId: req.user && req.user.id !== undefined ? Number(req.user.id) : null,
    traceId: typeof req.traceId === 'string' ? req.traceId : '',
    ip: req.ip === undefined ? null : req.ip,
  });

  /** 统一出口：调 service 并 send；service 抛出的非 DomainError 由 kernel send 归 500。 */
  const respond = (res, req, promise) =>
    Promise.resolve(promise).then(
      (result) => send(res, result, req.traceId),
      (err) => send(res, err, req.traceId),
    );

  router.get('/', (req, res) =>
    respond(res, req, guideService.listVersions(operatorOf(req), { status: req.query.status })),
  );

  router.get('/:versionId', (req, res) =>
    respond(res, req, guideService.getVersionDetail(operatorOf(req), Number(req.params.versionId))),
  );

  router.post('/', (req, res) => respond(res, req, guideService.importVersion(operatorOf(req), req.body || {})));

  router.post('/:versionId/publish', (req, res) => {
    const body = { ...(req.body || {}) };
    const idemKey = req.headers['idempotency-key'];
    if (typeof idemKey === 'string' && idemKey !== '') body.idempotencyKey = idemKey;
    return respond(
      res,
      req,
      guideService.publish(Number(req.params.versionId), operatorOf(req), body),
    );
  });

  router.patch('/:versionId/element-types/:typeId', (req, res) =>
    respond(
      res,
      req,
      guideService.upsertElementType(
        Number(req.params.versionId),
        Number(req.params.typeId),
        operatorOf(req),
        req.body || {},
      ),
    ),
  );

  router.post('/:versionId/disable', (req, res) =>
    respond(res, req, guideService.disable(Number(req.params.versionId), operatorOf(req), req.body || {})),
  );

  return [{ path: '/guides', router }];
}

module.exports = { createGuideRouters };
