'use strict';

/**
 * server/app.js —— 应用工厂（spec §2「server/app.js（装配）」、plans T15）。
 *
 * - `createApp({ pool?, container? })` 返回 express 应用；`module.exports = app` 兼容旧入口，
 *   同时导出 `module.exports.createApp = createApp`；**仅 `require.main === module` 时 `app.listen`**
 *   （import 不 listen；`npm start` 仍为 `node app.js`）。
 * - 中间件顺序：trust proxy → kernel `traceMiddleware`（写 `req.traceId`、回 `X-Trace-Id`，旧路由也生效）
 *   → cors → json/urlencoded → `/health` → 静态前端 → 路由 → kernel `notFoundHandler` + `errorHandler`。
 * - 路由装配：保留路由（auth/users/admin/labels）+ 旧过渡路由（410 批次开关）+
 *   6 个模块 router（task/annotation/adjudication/export/teaching/guide，均以 authRequired 挂载）。
 * - P3（T11/T12）：`/exports` 静态目录**已移除**（`GET /exports/*` 未命中走 kernel 404）；
 *   旧裁定路由 `POST /tasks/:id/adjudicate` 已删除（404）；保留路由与 `/health` 统一切
 *   kernel/http 信封 `{code,bizCode,message,data,traceId}`。
 * - P4（T13）：旧教学路由 `server/routes/teaching.js`（`GET/POST /teaching/practice`）已删除，
 *   教学端点整体由 teaching 模块 router 承接（`/teaching/practices…`）；旧单数路径走 kernel 404。
 * - 静态前端托管（P4/T20）：`frontend/dist/index.html` 存在时优先托管 Vite 产物目录 `frontend/dist`，
 *   否则回退现有 `frontend/`（源码开发模式不变）；不影响 `/api` 与同源业务路由。
 * - 旧接口 410 批次：环境变量 `LEGACY_410_BATCHES`（默认空 = 全部未启用）；
 *   可用批次见 `server/routes/legacy410.js`（P3 建议值见 `server/.env.example`）。
 */

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');

const { createContainer, loadKernel } = require('./container');
const { createLegacy410, resolveBatches } = require('./routes/legacy410');
const { authRequired } = require('./middleware/auth');

/**
 * 解析前端静态托管根目录（P4/T20）：`<frontendDir>/dist/index.html` 存在 → 托管 `dist`，
 * 否则回退现有源码目录（不影响 `/api` 与同源业务路由）。
 * @param {string} [frontendDir] 前端根目录（缺省 `server/../frontend`；测试可注入临时目录验证两分支）
 * @returns {string} 绝对目录路径
 */
function resolveFrontendStaticRoot(frontendDir) {
  const root = typeof frontendDir === 'string' && frontendDir !== '' ? frontendDir : path.join(__dirname, '..', 'frontend');
  const distDir = path.join(root, 'dist');
  return fs.existsSync(path.join(distDir, 'index.html')) ? distDir : root;
}

/**
 * 构造 express 应用。
 *
 * @param {object} [deps]
 * @param {object} [deps.pool] 测试注入的连接池（默认 require('./db')）
 * @param {object} [deps.container] 测试注入的 container 替身
 * @param {string} [deps.legacy410Batches] 410 批次（默认取 process.env.LEGACY_410_BATCHES）
 * @returns {object} express app
 */
function createApp(deps = {}) {
  const container = deps.container || createContainer({ pool: deps.pool });
  const kernel = container.kernel || loadKernel();
  const { send, ServiceResult } = container;

  const legacy410 = createLegacy410({
    send,
    ServiceResult,
    batches: resolveBatches(
      deps.legacy410Batches === undefined ? process.env.LEGACY_410_BATCHES : deps.legacy410Batches,
    ),
  });

  const app = express();

  // 部署在 nginx / 负载均衡后面时，正确识别 https 协议与客户端 IP
  // 影响 req.protocol（导出时拼下载地址）与 req.ip（审计日志）
  app.set('trust proxy', 1);

  // trace 上下文（路由前；旧路由也生效）
  app.use(kernel.http.traceMiddleware);

  // 基础中间件
  app.use(cors({ origin: process.env.CORS_ORIGIN || '*' }));
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  // 健康检查（P3 起统一信封：{code:0,bizCode:'OK',message:'ok',data:{ts},traceId}）
  app.get('/health', (req, res) =>
    send(
      res,
      { ...ServiceResult.ok({ ts: Date.now() }, req.traceId), message: 'ok' },
      req.traceId,
    ),
  );

  // 前端静态页面：`frontend/dist/index.html` 存在时优先托管 Vite 构建产物，否则回退现有 `frontend/`
  const staticRoot = resolveFrontendStaticRoot();
  app.use('/', express.static(staticRoot));

  /* ---------------- 保留路由（P3 统一切 kernel/http 信封） ---------------- */

  app.use('/auth', require('./routes/auth'));
  app.use('/users', authRequired, require('./routes/users').createUsersRouter({
    pool: container.pool,
    txKernel: container.txKernel,
    auditService: container.auditService,
  }));
  app.use('/admin', authRequired, require('./routes/admin').createAdminRouter({
    pool: container.pool,
    txKernel: container.txKernel,
    auditService: container.auditService,
    permissionService: container.permissionService,
  }));
  app.use('/labels', authRequired, require('./routes/labels')({
    pool: container.pool,
    guideQueryPort: container.ports.guideQueryPort,
    legacy410,
  }));
  // P4：旧 `routes/teaching.js`（GET/POST /teaching/practice）已删除；教学端点由 teaching 模块 router 承接

  /* ---------------- 旧过渡路由（410 批次开关；P3 清理旧实现，未启用时 kernel 404） ---------------- */

  app.use('/tasks', authRequired, require('./routes/tasks')({ legacy410 }));
  app.use('/tasks', authRequired, require('./routes/annotations')({ legacy410 }));
  app.use('/exports', authRequired, require('./routes/exports')({ legacy410 }));

  /* ---------------- 6 个模块 router ---------------- */

  for (const entry of container.routers) {
    app.use(entry.path, authRequired, entry.router);
  }

  // 「我的任务」兼容别名：/my-tasks → task 模块的 /tasks/my
  const taskModuleRouter = container.modules
    ? (container.modules.task.routers || []).find((entry) => entry.path === '/tasks')
    : null;
  if (taskModuleRouter) {
    app.use('/my-tasks', authRequired, (req, res, next) => {
      req.url = '/my';
      return taskModuleRouter.router(req, res, next);
    });
  }

  /* ---------------- 未知路由 404 / 异常 500（kernel/http） ---------------- */

  app.use(kernel.http.notFoundHandler);
  app.use(kernel.http.errorHandler);

  return app;
}

const app = createApp();

const PORT = Number(process.env.PORT || 3000);
if (require.main === module) {
  app.listen(PORT, () => {
    console.log('论证标注工作台后端已启动: http://localhost:' + PORT);
  });
}

module.exports = app;
module.exports.createApp = createApp;
module.exports.resolveFrontendStaticRoot = resolveFrontendStaticRoot;
