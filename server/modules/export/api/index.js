'use strict';

/**
 * export 模块 api 层（薄控制器）。
 *
 * 分层约束（ADR-02 / spec §1.2）：只取参、鉴权中间件、调本模块 service、
 * 用 kernel/http `send(res, resultOrError, req.traceId)` 映射；**不写 SQL、不开事务、不判业务**。
 *
 * 端点（设计表 6-1/6-3，spec §2.2/§3.4；P3 T11）：
 *   POST /tasks/:taskId/exports
 *   GET  /tasks/:taskId/exports
 *   GET  /exports/:exportId/download            （受控下载，审计 RESULT_VIEW / export.download）
 *   GET  /tasks/:taskId/documents/:documentId/result
 *
 * 旧接口过渡（spec §2.3 第 10 行，由 T3 统一 410 handler 在 server/routes/exports.js 承接）：
 *   `POST /exports` → 410 GONE_USE_TASK_EXPORT_API（批次 `exports` 启用；默认空批次可回退）。
 *   `/exports` 静态目录已在 P3 从 app.js 移除；`GET /exports/*` 未命中时走 kernel `notFoundHandler`。
 */

/**
 * 构造 export 模块路由。
 *
 * @param {object} deps `{ exportService, resultQueryService, send }`
 * @returns {Array<{path: string, router: object}>}
 */
function createExportRouters(deps = {}) {
  const { exportService, resultQueryService, send } = deps;
  if (!exportService) throw new TypeError('createExportRouters requires exportService');
  if (!resultQueryService) throw new TypeError('createExportRouters requires resultQueryService');
  if (typeof send !== 'function') throw new TypeError('createExportRouters requires send');

  const express = require('express');
  const tasksRouter = express.Router();
  const exportsRouter = express.Router();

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

  /** 取 Idempotency-Key 头并合入 body（导出提交必填）。 */
  const withIdempotencyKey = (req) => {
    const body = { ...(req.body || {}) };
    const header = req.headers['idempotency-key'];
    if (typeof header === 'string' && header !== '' && body.idempotencyKey === undefined) {
      body.idempotencyKey = header;
    }
    return body;
  };

  // POST /tasks/:taskId/exports —— 任务级导出
  tasksRouter.post('/:taskId/exports', (req, res) =>
    respond(
      res,
      req,
      exportService.export(Number(req.params.taskId), operatorOf(req), withIdempotencyKey(req)),
    ),
  );

  // GET /tasks/:taskId/exports —— 导出记录列表
  tasksRouter.get('/:taskId/exports', (req, res) =>
    respond(res, req, exportService.listExports(Number(req.params.taskId), operatorOf(req))),
  );

  // GET /tasks/:taskId/documents/:documentId/result —— 只读最终结果
  tasksRouter.get('/:taskId/documents/:documentId/result', (req, res) =>
    respond(
      res,
      req,
      resultQueryService.getFinalResult(
        Number(req.params.taskId),
        Number(req.params.documentId),
        operatorOf(req),
      ),
    ),
  );

  // GET /exports/:exportId/download —— 受控下载（成功分支流式回写文件）
  exportsRouter.get('/:exportId/download', (req, res) => {
    const resultPromise = Promise.resolve(exportService.download(Number(req.params.exportId), operatorOf(req)));
    return resultPromise.then(
      (result) => {
        if (result && result.ok === true && result.data && result.data.filePath) {
          if (typeof res.setHeader === 'function') {
            res.setHeader('Content-Type', result.data.contentType || 'application/octet-stream');
            res.setHeader(
              'Content-Disposition',
              `attachment; filename*=UTF-8''${encodeURIComponent(result.data.filename || 'export')}`,
            );
            res.setHeader('X-Trace-Id', result.traceId || req.traceId || '');
          }
          return res.sendFile(result.data.filePath);
        }
        return send(res, result, req.traceId);
      },
      (err) => send(res, err, req.traceId),
    );
  });

  return [
    { path: '/tasks', router: tasksRouter },
    { path: '/exports', router: exportsRouter },
  ];
}

module.exports = { createExportRouters };
