'use strict';

/**
 * annotation 模块 api 层（薄控制器）。
 *
 * 分层约束（ADR-02 / spec §1.2）：只取参、挂鉴权中间件、调本模块 service、
 * 用 kernel/http `send(res, resultOrError, req.traceId)` 映射；**不写 SQL、不开事务、不判业务**。
 *
 * 端点（spec §2.2(e)/(f)，P2 T7/T8 落地；路径沿用根路径，无 /api/v1 前缀）：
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
 *     410 GONE_USE_VERSIONED_ANNOTATION_API；
 *   - P3 读路径批：GET /tasks/:id/annotations、GET /tasks/:id/final、GET /tasks/:id/review → 同码。
 */

/**
 * 构造 annotation 模块路由。
 *
 * @param {object} deps `{ annotationService, send }`
 * @returns {Array<{path: string, router: object}>}
 */
function createAnnotationRouters(deps = {}) {
  const { annotationService, send } = deps;
  if (!annotationService) throw new TypeError('createAnnotationRouters requires annotationService');
  if (typeof send !== 'function') throw new TypeError('createAnnotationRouters requires send');

  const express = require('express');
  const tasksRouter = express.Router();

  const operatorOf = (req) => ({
    userId: req.user && req.user.id !== undefined ? Number(req.user.id) : null,
    traceId: typeof req.traceId === 'string' ? req.traceId : '',
    ip: req.ip === undefined ? null : req.ip,
  });

  const respond = (res, req, promise) =>
    Promise.resolve(promise).then(
      (result) => send(res, result, req.traceId),
      (err) => send(res, err, req.traceId),
    );

  /** 取 Idempotency-Key 头并合入 body（提交类接口）。 */
  const withIdempotencyKey = (req) => {
    const body = { ...(req.body || {}) };
    const header = req.headers['idempotency-key'];
    if (typeof header === 'string' && header !== '' && body.idempotencyKey === undefined) {
      body.idempotencyKey = header;
    }
    return body;
  };

  const base = '/:taskId/documents/:documentId';

  tasksRouter.get(`${base}/proposition-versions/current`, (req, res) =>
    respond(
      res,
      req,
      annotationService.getPropositionVersion(Number(req.params.taskId), Number(req.params.documentId), operatorOf(req)),
    ),
  );

  tasksRouter.put(`${base}/proposition-versions/current`, (req, res) =>
    respond(
      res,
      req,
      annotationService.savePropositionDraft(
        Number(req.params.taskId),
        Number(req.params.documentId),
        operatorOf(req),
        req.body || {},
      ),
    ),
  );

  tasksRouter.post(`${base}/proposition-versions/finalize`, (req, res) =>
    respond(
      res,
      req,
      annotationService.finalizePropositionVersion(
        Number(req.params.taskId),
        Number(req.params.documentId),
        operatorOf(req),
        withIdempotencyKey(req),
      ),
    ),
  );

  tasksRouter.get(`${base}/relation-versions/current`, (req, res) =>
    respond(
      res,
      req,
      annotationService.getRelationVersion(Number(req.params.taskId), Number(req.params.documentId), operatorOf(req)),
    ),
  );

  tasksRouter.put(`${base}/relation-versions/current`, (req, res) =>
    respond(
      res,
      req,
      annotationService.saveRelationDraft(
        Number(req.params.taskId),
        Number(req.params.documentId),
        operatorOf(req),
        req.body || {},
      ),
    ),
  );

  tasksRouter.post(`${base}/relation-versions/submit`, (req, res) =>
    respond(
      res,
      req,
      annotationService.submitRelationVersion(
        Number(req.params.taskId),
        Number(req.params.documentId),
        operatorOf(req),
        withIdempotencyKey(req),
      ),
    ),
  );

  tasksRouter.put(`${base}/annotation-diagram`, (req, res) =>
    respond(
      res,
      req,
      annotationService.saveAnnotationDiagram(
        Number(req.params.taskId),
        Number(req.params.documentId),
        operatorOf(req),
        req.body || {},
      ),
    ),
  );

  tasksRouter.get(`${base}/review`, (req, res) =>
    respond(
      res,
      req,
      annotationService.getReview(Number(req.params.taskId), Number(req.params.documentId), operatorOf(req)),
    ),
  );

  return [{ path: '/tasks', router: tasksRouter }];
}

module.exports = { createAnnotationRouters };
