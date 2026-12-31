'use strict';

const { createExportRepo } = require('./repo');
const { createExportService, createResultQueryService } = require('./service');
const { createExportRouters } = require('./api');

/**
 * export 模块出口（唯一对外可见面）。
 *
 * 边界（设计 §3.2、表 3-3、spec §1.2 / §1.3）：
 * - 本模块 **不提供跨模块端口**：导出/查阅只被其他模块的端口与 kernel 服务喂数据
 *   （task `TaskDocumentQueryPort` / `WorkflowPort`、guide `GuideQueryPort`、
 *   annotation `AnnotationQueryPort`、kernel `SnapshotService`）；禁止 import 其他模块 repo
 *   或直接读写其表（读取 export_snapshots 一律经 kernel `SnapshotService`）；
 * - 导出只读快照、不读活表、不接受客户端 `positions`；`exports` 只增不改不删（BR-64）；
 * - export 位于依赖 DAG 第 5 层：... ← adjudication ← export。
 *
 * 负责 RID/UC：RID-F5（UC-14 导出、UC-15 只读查阅）；BR-61～BR-68；TC-UC14-12/13。
 */

/** 本模块不提供跨模块端口。 */
const PORTS = Object.freeze([]);

/**
 * 装配 export 模块：repo → service → router。
 *
 * @param {object} [deps] 由 server/container.js 注入：
 *   `{ pool, http, txKernel, permissionService, auditService, snapshotService,
 *      taskAccessPort, taskDocumentQueryPort, workflowPort, guideQueryPort,
 *      annotationQueryPort, send }`
 * @returns {{name:string, ports:object, service:object, routers:Array<{path:string, router:object}>}}
 */
function createExportModule(deps = {}) {
  const exportRepo = createExportRepo();
  const exportService = createExportService({ ...deps, exportRepo });
  const resultQueryService = createResultQueryService({ ...deps });
  const routers = createExportRouters({ ...deps, exportService, resultQueryService });

  return {
    name: 'export',
    ports: {},
    service: { exportService, resultQueryService },
    routers,
  };
}

module.exports = { createExportModule, PORTS };
