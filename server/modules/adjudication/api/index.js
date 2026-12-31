'use strict';

/**
 * adjudication 模块 api 层（薄控制器）。
 *
 * 分层约束（ADR-02 / spec §1.2）：只取参、挂鉴权中间件、调本模块 service、
 * 用 kernel/http `send(res, resultOrError, req.traceId)` 映射；**不写 SQL、不开事务、不判业务**。
 *
 * 端点（设计表 6-1 / 6-3，spec §2.2；P2 T9 命题裁定、P2→P3 T10 关系裁定）：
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
 *   `POST /tasks/:id/adjudicate` → 410 GONE_USE_PHASED_ADJUDICATION（replacementEndpoints 10 条）。
 */

/**
 * 构造 adjudication 模块路由。
 *
 * @param {object} deps `{ adjudicationService, expertReferralService, send }`
 * @returns {Array<{path: string, router: object}>}
 */
function createAdjudicationRouters(deps = {}) {
  const { adjudicationService, expertReferralService, send } = deps;
  if (!adjudicationService) throw new TypeError('createAdjudicationRouters requires adjudicationService');
  if (typeof send !== 'function') throw new TypeError('createAdjudicationRouters requires send');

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

  const withIdempotencyKey = (req) => {
    const body = { ...(req.body || {}) };
    const header = req.headers['idempotency-key'];
    if (typeof header === 'string' && header !== '' && body.idempotencyKey === undefined) {
      body.idempotencyKey = header;
    }
    return body;
  };

  const base = '/:taskId/documents/:documentId';
  const idsOf = (req) => [Number(req.params.taskId), Number(req.params.documentId)];

  /* ---------------- 命题裁定 ---------------- */

  tasksRouter.get(`${base}/proposition-adjudication/workspace`, (req, res) => {
    const [taskId, documentId] = idsOf(req);
    return respond(
      res,
      req,
      adjudicationService.getPropositionWorkspace(taskId, documentId, operatorOf(req), {
        includeGranularityHint: req.query.includeGranularityHint === 'true',
      }),
    );
  });

  tasksRouter.put(`${base}/proposition-adjudication/draft`, (req, res) => {
    const [taskId, documentId] = idsOf(req);
    return respond(
      res,
      req,
      adjudicationService.savePropositionDecisions(taskId, documentId, operatorOf(req), req.body || {}),
    );
  });

  tasksRouter.post(`${base}/proposition-adjudication/submit`, (req, res) => {
    const [taskId, documentId] = idsOf(req);
    return respond(
      res,
      req,
      adjudicationService.submitPropositionAdjudication(taskId, documentId, operatorOf(req), withIdempotencyKey(req)),
    );
  });

  tasksRouter.post(`${base}/proposition-adjudication/reopen-personal-finalization`, (req, res) => {
    const [taskId, documentId] = idsOf(req);
    return respond(
      res,
      req,
      adjudicationService.reopenPersonalFinalization(taskId, documentId, operatorOf(req), req.body || {}),
    );
  });

  /* ---------------- 关系裁定 ---------------- */

  tasksRouter.get(`${base}/relation-adjudication/workspace`, (req, res) => {
    const [taskId, documentId] = idsOf(req);
    return respond(
      res,
      req,
      adjudicationService.getRelationWorkspace(taskId, documentId, operatorOf(req), {
        includeGranularityHint: req.query.includeGranularityHint === 'true',
      }),
    );
  });

  tasksRouter.put(`${base}/relation-adjudication/draft`, (req, res) => {
    const [taskId, documentId] = idsOf(req);
    return respond(
      res,
      req,
      adjudicationService.saveRelationDecisions(taskId, documentId, operatorOf(req), req.body || {}),
    );
  });

  tasksRouter.post(`${base}/relation-adjudication/submit`, (req, res) => {
    const [taskId, documentId] = idsOf(req);
    return respond(
      res,
      req,
      adjudicationService.submitRelationAdjudication(taskId, documentId, operatorOf(req), withIdempotencyKey(req)),
    );
  });

  tasksRouter.post(`${base}/relation-adjudication/proposition-revisions`, (req, res) => {
    const [taskId, documentId] = idsOf(req);
    return respond(
      res,
      req,
      adjudicationService.revisePropositionSet(taskId, documentId, operatorOf(req), req.body || {}),
    );
  });

  tasksRouter.put(`${base}/relation-adjudication/diagram`, (req, res) => {
    const [taskId, documentId] = idsOf(req);
    return respond(
      res,
      req,
      adjudicationService.saveWorkbenchDiagram(taskId, documentId, operatorOf(req), req.body || {}),
    );
  });

  tasksRouter.post(`${base}/relation-adjudication/expert-referrals`, (req, res) => {
    const [taskId, documentId] = idsOf(req);
    if (!expertReferralService) {
      return respond(res, req, Promise.reject(new Error('expertReferralService is not wired')));
    }
    return respond(
      res,
      req,
      expertReferralService.createOrBackfill(taskId, documentId, operatorOf(req), req.body || {}),
    );
  });

  return [{ path: '/tasks', router: tasksRouter }];
}

module.exports = { createAdjudicationRouters };
