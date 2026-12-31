'use strict';

const {
  createAdjudicationRepo,
  createAdjudicationItemRepo,
  createExpertReferralRepo,
} = require('./repo');
const {
  createAdjudicationService,
  createExpertReferralService,
  createPendingBlockChecker,
} = require('./service');
const { createAdjudicationRouters } = require('./api');

/**
 * adjudication 模块出口（唯一对外可见面）。
 *
 * 边界（设计 §3.2、表 3-3、spec §1.2 / §1.3）：
 * - 本模块 **不提供跨模块端口**（端口清单为空）：裁定过程（adjudications / adjudication_items /
 *   expert_referrals）由本模块独占，结果集读写一律走 annotation 的端口
 *   （AnnotationQueryPort / AnnotationReadPort / AnnotationResultPort）与 task 的
 *   WorkflowPort / TaskDocumentQueryPort；禁止 import 其他模块 repo 或直接读写其表（ADR-05/07）；
 * - 状态迁移只经 task 模块 `WorkflowPort.apply`（E04～E08、E11、E12），本模块不写 tasks /
 *   task_documents；
 * - adjudication 位于依赖 DAG 第 4 层：kernel/domain ← guide ← task ← annotation ← adjudication。
 *
 * 负责 RID/UC：RID-F3-17、RID-F4（UC-10～UC-13、UC-11 命题裁定、UC-12 关系裁定）；
 * BR-44～BR-60；验收基线 TC-UC11-10 与 TC-UC12-01～17（P3 全量）。
 */

/** 本模块不提供跨模块端口（跨模块调用方为 export 只读其 exports 表，不经本模块）。 */
const PORTS = Object.freeze([]);

/**
 * 装配 adjudication 模块：repo → service（含 PendingBlockChecker）→ router。
 *
 * @param {object} [deps] 由 server/container.js 注入：
 *   `{ pool, http, txKernel, permissionService, auditService, snapshotService, taskAccessPort,
 *      taskDocumentQueryPort, workflowPort, guideQueryPort, annotationQueryPort, annotationReadPort,
 *      annotationResultPort, send }`
 * @returns {{name:string, ports:object, service:object, routers:Array<{path:string, router:object}>}}
 */
function createAdjudicationModule(deps = {}) {
  const adjudicationRepo = createAdjudicationRepo();
  const adjudicationItemRepo = createAdjudicationItemRepo();
  const expertReferralRepo = createExpertReferralRepo();

  const pendingBlockChecker = createPendingBlockChecker({
    ...deps,
    expertReferralRepo,
  });
  const adjudicationService = createAdjudicationService({
    ...deps,
    adjudicationRepo,
    adjudicationItemRepo,
    expertReferralRepo,
    pendingBlockChecker,
  });
  const expertReferralService = createExpertReferralService({
    ...deps,
    adjudicationRepo,
    adjudicationItemRepo,
    expertReferralRepo,
  });
  const routers = createAdjudicationRouters({
    ...deps,
    adjudicationService,
    expertReferralService,
  });

  return {
    name: 'adjudication',
    ports: {},
    service: { adjudicationService, expertReferralService, pendingBlockChecker },
    routers,
  };
}

module.exports = { createAdjudicationModule, PORTS };
