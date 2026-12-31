'use strict';

const {
  createTaskRepo,
  createTaskDocumentRepo,
  createTaskMemberRepo,
  createDocumentRepo,
} = require('./repo');
const { createWorkflowRepo } = require('./repo/workflowRepo');
const { createTaskGuardRepo } = require('./repo/taskGuardRepo');
const {
  createWorkflowPort,
  createTaskDocumentQueryPort,
  createTaskAccessPort,
  createAssignmentPolicy,
  createTaskService,
  createDocumentService,
} = require('./service');
const { createTaskRouters } = require('./api');

/**
 * task 模块出口（唯一对外可见面）。
 *
 * 边界（设计 §3.2、表 3-3、spec §1.2 / §1.3）：
 * - 跨模块**只能**经 `ports` 调用（表 6-4）；禁止 import 本模块 repo、禁止直接读写
 *   tasks / task_documents / task_document_members / documents（表 5-3 归属 task）；
 * - **状态唯一写入口**：tasks.status 与 task_documents.doc_state 只经 `ports.workflowPort`
 *   （apply / resetToDraft）写入；状态列赋值 SQL 集中在 `repo/workflowRepo.js`；
 * - `ports.taskAccessPort` 由 `server/container.js` 注入 kernel 的
 *   `createPermissionService({ pool, taskAccessPort })`（依赖倒置，G-11）；
 * - task 位于依赖 DAG 第 2 层：kernel/domain ← guide ← task ← annotation ← adjudication ← export。
 *
 * 负责 RID/UC：RID-F2（任务容器、文书、成员、状态机）、UC-03/UC-03.1/UC-04/UC-05；
 * BR-08～BR-20（指南版本绑定、成员与独立性、状态流转）；E01/E14 守卫。
 */

/** 表 6-4 声明的跨模块端口名（跨模块唯一可见面）。 */
const PORTS = Object.freeze(['workflowPort', 'taskDocumentQueryPort', 'taskAccessPort']);

/**
 * 装配 task 模块：repo → service/端口 → router。
 *
 * @param {object} [deps] 由 server/container.js 注入：
 *   `{ pool, http, txKernel, permissionService, auditService, guideQueryPort, send,
 *      annotationVersionQuery, taskDocumentQueryBridge }`
 *   - `annotationVersionQuery`：annotation 只读查询（懒加载注入），供 E03/E10 守卫与独立性/改派清理使用；
 *   - `taskDocumentQueryBridge`：供 TaskDocumentQueryPort.listSubmittedVersionIds 委派（表 6-4 签名不变）。
 * @returns {{name:string, ports:object, service:object, routers:Array<{path:string, router:object}>}}
 */
function createTaskModule(deps = {}) {
  const taskRepo = createTaskRepo();
  const taskDocumentRepo = createTaskDocumentRepo();
  const taskMemberRepo = createTaskMemberRepo();
  const documentRepo = createDocumentRepo();
  const workflowRepo = createWorkflowRepo();
  const taskGuardRepo = createTaskGuardRepo();

  const repos = {
    taskRepo,
    taskDocumentRepo,
    taskMemberRepo,
    documentRepo,
    workflowRepo,
    taskGuardRepo,
  };

  const workflowPort = createWorkflowPort({ ...deps, ...repos });
  const taskDocumentQueryPort = createTaskDocumentQueryPort({ ...deps, taskDocumentRepo, taskRepo, documentRepo });
  const taskAccessPort = createTaskAccessPort({ ...deps, taskRepo, taskDocumentRepo, taskMemberRepo });
  const assignmentPolicy = createAssignmentPolicy({ ...deps, taskMemberRepo });
  const taskService = createTaskService({
    ...deps,
    ...repos,
    workflowPort,
    taskDocumentQueryPort,
    assignmentPolicy,
  });
  const documentService = createDocumentService({
    ...deps,
    documentRepo,
    taskDocumentRepo,
    taskRepo,
    taskDocumentQueryPort,
    taskAccessPort,
  });
  const routers = createTaskRouters({ ...deps, taskService, documentService });

  return {
    name: 'task',
    ports: { workflowPort, taskDocumentQueryPort, taskAccessPort },
    service: { taskService, documentService, assignmentPolicy },
    routers,
  };
}

module.exports = { createTaskModule, PORTS };
