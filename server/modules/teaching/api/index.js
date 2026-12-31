'use strict';

/**
 * teaching 模块 api 层（薄控制器，P4 T13）。
 *
 * 分层约束（ADR-02 / spec §1.2）：只取参、鉴权中间件、调本模块 service、
 * 用 kernel/http `send(res, resultOrError, req.traceId)` 映射；不写 SQL、不开事务、不判业务。
 *
 * 冻结端点（spec §2.2(g)，路径沿用根路径，无 /api/v1 前缀；均以 `/teaching` 为前缀）：
 *   GET  /teaching/practices                                          练习列表（教师/学生各自视图）
 *   POST /teaching/practices                                          教师建练习草稿
 *   GET  /teaching/practices/:practiceId                              详情 + 标准答案版本
 *   POST /teaching/practices/:practiceId/answer-versions              教师确认标准答案版本（新标 / 复用结果）
 *   POST /teaching/practices/:practiceId/publish                      发布（Idempotency-Key 必填）
 *   POST /teaching/practices/:practiceId/unpublish                    下架
 *   POST /teaching/practices/:practiceId/archive                      归档
 *   POST /teaching/practices/:practiceId/submissions                  学生作答提交（机器差异只列不判）
 *   GET  /teaching/practices/:practiceId/submissions                  作答列表（教师全部 / 学生本人）
 *   POST /teaching/submissions/:submissionId/reviews                  教师复评（双轨）
 *   GET  /teaching/practices/:practiceId/stats                        四维统计 + 10% 差异度提示
 *   GET  /teaching/practices/:practiceId/stats/export?format=CSV|PDF  统计导出（原样回写文件字节）
 *   POST /teaching/practices/:practiceId/targeted-practices           针对性练习（薄弱知识点 → 新练习草稿）
 *
 * 旧接口下线（spec §2.3 第 14 行 + lead P4 裁决）：`GET /teaching/practice`、`POST /teaching/practice`
 *   在 P4 下线为 **404**（旧路由 `server/routes/teaching.js` 已删除，未命中时由 kernel `notFoundHandler`
 *   返回 404 `NOT_FOUND_TASK`；不套用 4 个 `GONE_*` 码与第 60 码）。
 */

/** 路径参数 → 正整数（非法返回 null，由 service 走 404 分支）。 */
function numericParam(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * 构造 teaching 模块路由。
 *
 * @param {object} deps `{ teachingService, send }`
 * @returns {Array<{path: string, router: object}>}
 */
function createTeachingRouters(deps = {}) {
  const { teachingService, send } = deps;
  if (!teachingService) throw new TypeError('createTeachingRouters requires teachingService');
  if (typeof send !== 'function') throw new TypeError('createTeachingRouters requires send');

  const express = require('express');
  const teachingRouter = express.Router();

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

  /** 把 `Idempotency-Key` 头并入 body（发布幂等键必填，缺头由 service 判 422）。 */
  const withIdempotencyKey = (req) => {
    const body = { ...(req.body || {}) };
    const header = req.headers['idempotency-key'];
    if (typeof header === 'string' && header !== '' && body.idempotencyKey === undefined) {
      body.idempotencyKey = header;
    }
    return body;
  };

  // GET /teaching/classes —— 当前用户的教学班级（外部班级只读镜像；不建班/加人/分组）
  teachingRouter.get('/classes', (req, res) =>
    respond(res, req, teachingService.listClasses(operatorOf(req))),
  );

  // GET /teaching/practices —— 练习列表
  teachingRouter.get('/practices', (req, res) =>
    respond(res, req, teachingService.listPractices(operatorOf(req), req.query || {})),
  );

  // POST /teaching/practices —— 教师建练习草稿
  teachingRouter.post('/practices', (req, res) =>
    respond(res, req, teachingService.createPractice(operatorOf(req), req.body || {})),
  );

  // GET /teaching/practices/:practiceId —— 详情 + 标准答案版本
  teachingRouter.get('/practices/:practiceId', (req, res) =>
    respond(res, req, teachingService.getPractice(numericParam(req.params.practiceId), operatorOf(req))),
  );

  // POST /teaching/practices/:practiceId/answer-versions —— 标准答案版本
  teachingRouter.post('/practices/:practiceId/answer-versions', (req, res) =>
    respond(
      res,
      req,
      teachingService.createAnswerVersion(numericParam(req.params.practiceId), operatorOf(req), req.body || {}),
    ),
  );

  // POST /teaching/practices/:practiceId/publish —— 发布（幂等 scope PRACTICE_PUBLISH）
  teachingRouter.post('/practices/:practiceId/publish', (req, res) =>
    respond(
      res,
      req,
      teachingService.publishPractice(numericParam(req.params.practiceId), operatorOf(req), withIdempotencyKey(req)),
    ),
  );

  // POST /teaching/practices/:practiceId/unpublish —— 下架
  teachingRouter.post('/practices/:practiceId/unpublish', (req, res) =>
    respond(res, req, teachingService.unpublishPractice(numericParam(req.params.practiceId), operatorOf(req))),
  );

  // POST /teaching/practices/:practiceId/archive —— 归档
  teachingRouter.post('/practices/:practiceId/archive', (req, res) =>
    respond(res, req, teachingService.archivePractice(numericParam(req.params.practiceId), operatorOf(req))),
  );

  // POST /teaching/practices/:practiceId/submissions —— 学生作答提交
  teachingRouter.post('/practices/:practiceId/submissions', (req, res) =>
    respond(
      res,
      req,
      teachingService.submitPractice(numericParam(req.params.practiceId), operatorOf(req), req.body || {}),
    ),
  );

  // GET /teaching/practices/:practiceId/submissions —— 作答列表（教师全部 / 学生本人）
  teachingRouter.get('/practices/:practiceId/submissions', (req, res) =>
    respond(res, req, teachingService.listSubmissions(numericParam(req.params.practiceId), operatorOf(req))),
  );

  // POST /teaching/submissions/:submissionId/reviews —— 教师复评（双轨）
  teachingRouter.post('/submissions/:submissionId/reviews', (req, res) =>
    respond(
      res,
      req,
      teachingService.reviewSubmission(numericParam(req.params.submissionId), operatorOf(req), req.body || {}),
    ),
  );

  // GET /teaching/practices/:practiceId/stats/export —— 统计导出（文件字节直写）
  teachingRouter.get('/practices/:practiceId/stats/export', (req, res) => {
    const resultPromise = Promise.resolve(
      teachingService.exportPracticeStats(numericParam(req.params.practiceId), operatorOf(req), req.query || {}),
    );
    return resultPromise.then(
      (result) => {
        if (result && result.ok === true && result.data && Buffer.isBuffer(result.data.content)) {
          if (typeof res.setHeader === 'function') {
            res.setHeader('Content-Type', result.data.contentType || 'application/octet-stream');
            res.setHeader(
              'Content-Disposition',
              `attachment; filename*=UTF-8''${encodeURIComponent(result.data.filename || 'teaching-stats')}`,
            );
            res.setHeader('X-Trace-Id', result.traceId || req.traceId || '');
          }
          return res.send(result.data.content);
        }
        return send(res, result, req.traceId);
      },
      (err) => send(res, err, req.traceId),
    );
  });

  // GET /teaching/practices/:practiceId/stats —— 四维统计
  teachingRouter.get('/practices/:practiceId/stats', (req, res) =>
    respond(res, req, teachingService.getPracticeStats(numericParam(req.params.practiceId), operatorOf(req))),
  );

  // POST /teaching/practices/:practiceId/targeted-practices —— 针对性练习草稿
  teachingRouter.post('/practices/:practiceId/targeted-practices', (req, res) =>
    respond(
      res,
      req,
      teachingService.createTargetedPractice(numericParam(req.params.practiceId), operatorOf(req), req.body || {}),
    ),
  );

  return [{ path: '/teaching', router: teachingRouter }];
}

module.exports = { createTeachingRouters, numericParam };
