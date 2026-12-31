'use strict';

/**
 * server/container.js —— 唯一装配点（组合根，spec §5.1、plans T15）。
 *
 * 职责（且仅此）：
 * 1. 构造 kernel 公共能力：`createTxKernel(pool)`、`createPermissionService({pool, taskAccessPort})`、
 *    `createAuditService({pool})`、`createSnapshotService({pool})`、`send` / `ServiceResult` /
 *    `DomainError`（全部来自 `server/kernel/*`，本文件不复制实现）；
 * 2. 按依赖 DAG 顺序装配 6 个业务模块（guide → task → annotation → adjudication → export → teaching），
 *    跨模块**只注入对方 index.js 暴露的端口**（表 6-4），不注入 repo；
 * 3. 汇总 6 个模块的 router 与全量端口，交给 `app.js` 的 `createApp(deps)` 挂载。
 *
 * 依赖方向（ADR-03、图 3-1）：kernel/* 与 server/domain/* ← guide ← task ← annotation ←
 * adjudication ← export；teaching 仅依赖 guide / annotation 只读端口。本文件是唯一允许同时
 * 看到全部模块的位置。
 *
 * 当前状态（P1 T1）：装配顺序已按 T15 落位；但 `server/kernel/{http,tx,identity,audit,snapshot}`、
 * `server/domain/*` 由 kernel-domain 分批交付，缺失时 `createContainer()` 抛出明确的未就绪错误。
 * T1 阶段 `server/app.js` 仍保持旧装配、**不 require 本文件**（保证现有系统可启动）；
 * T15 完成时以本文件替换 `app.js` 的旧接线并做真实联调。
 *
 * 测试注入（T15 / qa）：`createContainer({ pool })` 传入测试 pool；
 * `createContainer({ container })` 直接注入整套替身 container。
 */

/** 把「稍后才有」的依赖包装成可按属性访问的对象（仅 container 内部使用）。 */
function defer(getTarget, label) {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        let real;
        try {
          real = getTarget();
        } catch (err) {
          throw new Error(`[container] 依赖 ${label || String(prop)} 尚未就绪：${err.message}`);
        }
        if (!real) throw new Error(`[container] 依赖 ${label || String(prop)} 尚未初始化`);
        const value = real[prop];
        return typeof value === 'function' ? value.bind(real) : value;
      },
      has(_target, prop) {
        try {
          const real = getTarget();
          return Boolean(real) && prop in real;
        } catch (err) {
          return false;
        }
      },
    },
  );
}

/** 延迟 require 一个 kernel/domain 包（P1 期间尚未交付时不阻塞 container 文件加载）。 */
function lazyRequire(id) {
  return () => require(id);
}

/**
 * 加载 kernel 公共能力（延迟 require；缺失时给出可定位的错误）。
 *
 * @returns {{http:object, tx:object, identity:object, audit:object, snapshot:Function}}
 */
function loadKernel() {
  const missing = [];
  const load = (id) => {
    try {
      return require(id);
    } catch (err) {
      if (err && err.code === 'MODULE_NOT_FOUND') {
        missing.push(id);
        return null;
      }
      throw err;
    }
  };

  const http = load('./kernel/http');
  const tx = load('./kernel/tx');
  const identity = load('./kernel/identity');
  const audit = load('./kernel/audit');
  const snapshot = load('./kernel/snapshot');

  if (missing.length > 0) {
    throw new Error(
      `[container] kernel 尚未就绪（T15 接入）：缺少 ${missing.join('、')}；` +
        'P1 阶段 server/app.js 仍走旧装配，不 require 本文件',
    );
  }

  return { http, tx, identity, audit, snapshot };
}

/**
 * 装配全部依赖，返回组合根对象。
 *
 * @param {object} [overrides]
 * @param {object} [overrides.pool] 测试注入的 mysql2 连接池（默认 require('./db')）
 * @param {object} [overrides.container] 直接注入整套 container 替身（原样返回）
 * @returns {object} container
 */
function createContainer(overrides = {}) {
  if (overrides.container) return overrides.container;

  const kernel = loadKernel();
  // eslint-disable-next-line global-require
  const pool = overrides.pool || require('./db');

  const txKernel = kernel.tx.createTxKernel(pool);
  const auditService = kernel.audit.createAuditService({ pool });
  // snapshot 归 kernel-domain P3 交付；P3 前若被调用会得到明确错误（T11 才使用）。
  const snapshotService = kernel.snapshot
    ? kernel.snapshot.createSnapshotService({ pool })
    : defer(lazyRequire('./kernel/snapshot'), 'kernel/snapshot');

  // 公共依赖（注入给 6 个模块；模块只按需取用自己声明的字段）
  const shared = {
    pool,
    http: kernel.http,
    send: kernel.http.send,
    ServiceResult: kernel.http.ServiceResult,
    DomainError: kernel.http.DomainError,
    txKernel,
    auditService,
    snapshotService,
    requestHash: kernel.tx.requestHash,
    assertIdempotencyKey: kernel.tx.assertIdempotencyKey,
    assertVersion: kernel.tx.assertVersion,
    idempotencyScopes: kernel.tx.IDEMPOTENCY_SCOPES,
    // 共享领域规则（纯函数，函数体内按需 require，避免 container 在 P1 阶段即失败）
    domain: {
      get proposition() {
        return require('../domain/proposition');
      },
      get relation() {
        return require('../domain/relation');
      },
      get diagram() {
        return require('../domain/diagram');
      },
      get granularity() {
        return require('../domain/granularity');
      },
    },
  };

  // ① guide（DAG 第 1 层）
  const guideModule = require('./modules/guide').createGuideModule(shared);
  const { guideQueryPort } = guideModule.ports;

  // ② task（DAG 第 2 层）：TaskAccessPort 由 task 实现并注入 kernel/identity.PermissionService，
  //    而 PermissionService 又要回注给 task 的 service（构造环）——用 defer 打破：
  //    先装配 task 模块（拿到 taskAccessPort），再构造 permissionService，service 经 defer 读到它。
  let permissionService = null;
  const deferredPermission = defer(() => permissionService, 'kernel/identity.permissionService');

  const taskModule = require('./modules/task').createTaskModule({
    ...shared,
    guideQueryPort,
    permissionService: deferredPermission,
  });
  const { workflowPort, taskDocumentQueryPort, taskAccessPort } = taskModule.ports;

  permissionService = kernel.identity.createPermissionService({ pool, taskAccessPort });

  // ③ annotation（DAG 第 3 层）
  const annotationModule = require('./modules/annotation').createAnnotationModule({
    ...shared,
    permissionService,
    guideQueryPort,
    workflowPort,
    taskDocumentQueryPort,
    taskAccessPort,
  });
  const { annotationQueryPort, annotationReadPort, annotationResultPort } = annotationModule.ports;

  // ④ adjudication（DAG 第 4 层）
  const adjudicationModule = require('./modules/adjudication').createAdjudicationModule({
    ...shared,
    permissionService,
    guideQueryPort,
    workflowPort,
    taskDocumentQueryPort,
    taskAccessPort,
    annotationQueryPort,
    annotationReadPort,
    annotationResultPort,
  });

  // ⑤ export（DAG 第 5 层）
  const exportModule = require('./modules/export').createExportModule({
    ...shared,
    permissionService,
    guideQueryPort,
    workflowPort,
    taskDocumentQueryPort,
    taskAccessPort,
    annotationQueryPort,
  });

  // ⑥ teaching（P4；只依赖 guide 与 annotation 只读端口）
  const teachingModule = require('./modules/teaching').createTeachingModule({
    ...shared,
    permissionService,
    guideQueryPort,
    annotationQueryPort,
  });

  const modules = {
    guide: guideModule,
    task: taskModule,
    annotation: annotationModule,
    adjudication: adjudicationModule,
    export: exportModule,
    teaching: teachingModule,
  };

  return {
    pool,
    kernel,
    txKernel,
    taskAccessPort,
    permissionService,
    auditService,
    snapshotService,
    send: kernel.http.send,
    ServiceResult: kernel.http.ServiceResult,
    DomainError: kernel.http.DomainError,
    modules,
    // 表 6-4 全量端口（供 app 与测试断言只看端口）
    ports: {
      guideQueryPort,
      workflowPort,
      taskDocumentQueryPort,
      taskAccessPort,
      annotationQueryPort,
      annotationReadPort,
      annotationResultPort,
    },
    // 6 个模块的 router（由 createApp 以 authRequired 挂载）
    routers: Object.values(modules).flatMap((mod) => mod.routers || []),
  };
}

module.exports = { createContainer, loadKernel };
