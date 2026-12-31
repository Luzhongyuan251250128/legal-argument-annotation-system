'use strict';

/**
 * task 模块 api 层（薄控制器）。
 *
 * 分层约束（ADR-02 / spec §1.2）：只取参、挂鉴权中间件、调本模块 service、
 * 用 kernel/http `send(res, resultOrError, req.traceId)` 映射；**不写 SQL、不开事务、不判业务**。
 *
 * 端点（spec §2.2(a)/(b)/(d)，P2 T6 落地；路径沿用根路径，无 /api/v1 前缀）：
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
 *   POST /tasks/bulk-adjudicators → 410 GONE_TASK_LEVEL_ASSIGNMENT（P2 写批）。
 */

/**
 * 构造 task 模块路由。
 *
 * @param {object} deps `{ taskService, documentService, send }`
 * @returns {Array<{path: string, router: object}>}
 */
function createTaskRouters(deps = {}) {
  const { taskService, documentService, send } = deps;
  if (!taskService) throw new TypeError('createTaskRouters requires taskService');
  if (!documentService) throw new TypeError('createTaskRouters requires documentService');
  if (typeof send !== 'function') throw new TypeError('createTaskRouters requires send');

  const express = require('express');
  const multer = require('multer');
  const tasksRouter = express.Router();
  const documentsRouter = express.Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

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

  /* ---------------- /tasks ---------------- */

  tasksRouter.get('/', (req, res) => respond(res, req, taskService.listTasks(operatorOf(req), req.query)));

  tasksRouter.get('/my', (req, res) => respond(res, req, taskService.listMyTasks(operatorOf(req), req.query)));

  tasksRouter.get('/:taskId/labels', (req, res) =>
    respond(res, req, taskService.getTaskLabels(operatorOf(req), Number(req.params.taskId))),
  );

  tasksRouter.get('/:taskId/documents/:documentId', (req, res) =>
    respond(
      res,
      req,
      taskService.getTaskDocumentDetail(operatorOf(req), Number(req.params.taskId), Number(req.params.documentId)),
    ),
  );

  tasksRouter.get('/:taskId', (req, res) =>
    respond(res, req, taskService.getTask(operatorOf(req), Number(req.params.taskId))),
  );

  tasksRouter.post('/', (req, res) => respond(res, req, taskService.createTask(operatorOf(req), req.body || {})));

  tasksRouter.put('/:taskId', (req, res) =>
    respond(res, req, taskService.updateTaskConfig(operatorOf(req), Number(req.params.taskId), req.body || {})),
  );

  tasksRouter.post('/:taskId/submit', (req, res) =>
    respond(res, req, taskService.submitTask(operatorOf(req), Number(req.params.taskId))),
  );

  tasksRouter.post('/:taskId/terminate', (req, res) =>
    respond(res, req, taskService.terminateTask(operatorOf(req), Number(req.params.taskId), req.body || {})),
  );

  tasksRouter.post('/:taskId/reset', (req, res) =>
    respond(res, req, taskService.resetTask(operatorOf(req), Number(req.params.taskId))),
  );

  tasksRouter.put('/:taskId/documents/:documentId/members', (req, res) =>
    respond(
      res,
      req,
      taskService.updateTaskDocumentMembers(
        operatorOf(req),
        Number(req.params.taskId),
        Number(req.params.documentId),
        req.body || {},
      ),
    ),
  );

  tasksRouter.put('/:taskId/documents/:documentId/reason', (req, res) =>
    respond(
      res,
      req,
      documentService.correctReason(
        Number(req.params.taskId),
        Number(req.params.documentId),
        operatorOf(req),
        req.body || {},
      ),
    ),
  );

  /* ---------------- /documents ---------------- */

  documentsRouter.post('/parse', upload.single('file'), (req, res) =>
    respond(res, req, documentService.parseDocument(req.file)),
  );

  documentsRouter.post('/extract-reason', (req, res) =>
    respond(res, req, documentService.extractReason(operatorOf(req), req.body || {})),
  );

  documentsRouter.post('/', (req, res) =>
    respond(res, req, documentService.importDocument(operatorOf(req), req.body || {})),
  );

  documentsRouter.get('/', (req, res) =>
    respond(res, req, documentService.listDocuments(operatorOf(req), req.query)),
  );

  documentsRouter.get('/:documentId', (req, res) =>
    respond(res, req, documentService.getDocument(operatorOf(req), Number(req.params.documentId))),
  );

  return [
    { path: '/tasks', router: tasksRouter },
    { path: '/documents', router: documentsRouter },
  ];
}

module.exports = { createTaskRouters };
