'use strict';

/**
 * server/container.js —— 唯一装配点（组合根，spec §5.1、plans T15）。
 *
 * 职责（且仅此）：
 * 1. 构造 kernel 公共能力：`createTxKernel(pool)`、`createPermissionService({pool, taskAccessPort})`、
 *    `createAuditService({pool})`、`createSnapshotService({pool})`、`send` / `ServiceResult` /
 *    `DomainError`（全部来自 `server/kernel/*`，本文件不复制实现、不写 SQL）；
 * 2. 按依赖 DAG 顺序装配 6 个业务模块（guide → task → annotation → adjudication → export → teaching），
 *    跨模块**只注入对方 index.js 暴露的端口**（表 6-4），不注入 repo；
 * 3. 汇总 6 个模块的 router 与全量端口，交给 `app.js` 的 `createApp(deps)` 挂载。
 *
 * 依赖方向（ADR-03、图 3-1）：kernel/* 与 server/domain/* ← guide ← task ← annotation ←
 * adjudication ← export；teaching 仅依赖 guide / annotation 只读端口。本文件是唯一允许同时
 * 看到全部模块的位置。
 *
 * 依赖倒置（两处跨模块只读桥接，均不改变冻结端口签名）：
 * - task 的 `WorkflowPort`（E03/E10 守卫）与 `TaskAccessPort.check`（独立性）需要 annotation 拥有的
 *   `annotation_versions` 数据：由本文件以懒加载代理注入 `annotationVersionQuery`；
 * - `TaskDocumentQueryPort.listSubmittedVersionIds` 委派给 `taskDocumentQueryBridge`（同一 annotation 端口）。
 *
 * 测试注入：`createContainer({ pool })` 传入测试 pool；`createContainer({ container })` 直接注入替身。
 */

/** 把「稍后才有」的依赖包装成可按属性访问的对象（仅 container 内部使用）。 */
function defer(getTarget, label) {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        const real = getTarget();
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

/** 加载 kernel 公共能力（缺失时给出可定位的错误）。 */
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
    throw new Error(`[container] kernel 尚未就绪：缺少 ${missing.join('、')}`);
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

  const txKernelCore = kernel.tx.createTxKernel(pool);
  // 把 kernel/tx 的纯函数挂到 txKernel 上，便于 service 单点注入（`txKernel.requestHash` /
  // `txKernel.assertIdempotencyKey` / `txKernel.assertVersion`），实现仍是 kernel 的唯一实现。
  const txKernel = {
    ...txKernelCore,
    requestHash: kernel.tx.requestHash,
    assertIdempotencyKey: kernel.tx.assertIdempotencyKey,
    assertVersion: kernel.tx.assertVersion,
    scopeKeyOf: kernel.tx.scopeKeyOf,
  };
  const auditService = kernel.audit.createAuditService({ pool });
  const snapshotService = kernel.snapshot.createSnapshotService({ pool });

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
    // 共享领域规则（纯函数）
    domain: {
      get proposition() {
        return require('./domain/proposition');
      },
      get relation() {
        return require('./domain/relation');
      },
      get diagram() {
        return require('./domain/diagram');
      },
      get granularity() {
        return require('./domain/granularity');
      },
    },
  };

  // PermissionService 依赖 task 模块实现的 TaskAccessPort，而 task/guide 又要回注 PermissionService
  // （构造环）——用 defer 打破：先建各模块，拿到 taskAccessPort 后再构造 permissionService。
  let permissionService = null;
  const deferredPermission = defer(() => permissionService, 'kernel/identity.permissionService');

  // ① guide（DAG 第 1 层）
  const guideModule = require('./modules/guide').createGuideModule({
    ...shared,
    permissionService: deferredPermission,
  });
  const { guideQueryPort } = guideModule.ports;

  // ② task（DAG 第 2 层）：TaskAccessPort 由 task 实现并注入 kernel/identity.PermissionService。

  // annotation 模块在 task 之后构造；task 需要的 annotation 只读查询以懒加载代理注入。
  let annotationModule = null;
  const annotationVersionQuery = {
    listLatestVersionStatuses: (conn, taskDocumentId, roundNo, stage) =>
      annotationModule.ports.annotationQueryPort.listLatestVersionStatuses(conn, taskDocumentId, roundNo, stage),
    listSubmittedVersionIds: (conn, taskDocumentId, roundNo, stage) =>
      annotationModule.ports.annotationQueryPort.listSubmittedVersionIds(conn, taskDocumentId, roundNo, stage),
    hasAnnotatorVersion: (conn, taskDocumentId, annotatorId) =>
      annotationModule.ports.annotationQueryPort.hasAnnotatorVersion(conn, taskDocumentId, annotatorId),
    listLockedVersionIds: (conn, taskDocumentId, annotatorId) =>
      annotationModule.ports.annotationQueryPort.listLockedVersionIds(conn, taskDocumentId, annotatorId),
    deleteDraftVersions: (tx, taskDocumentId, annotatorId) =>
      annotationModule.ports.annotationQueryPort.deleteDraftVersions(tx, taskDocumentId, annotatorId),
  };

  const taskModule = require('./modules/task').createTaskModule({
    ...shared,
    guideQueryPort,
    permissionService: deferredPermission,
    annotationVersionQuery,
    taskDocumentQueryBridge: annotationVersionQuery,
  });
  const { workflowPort, taskDocumentQueryPort, taskAccessPort } = taskModule.ports;

  permissionService = kernel.identity.createPermissionService({ pool, taskAccessPort });

  // ③ annotation（DAG 第 3 层）
  annotationModule = require('./modules/annotation').createAnnotationModule({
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
