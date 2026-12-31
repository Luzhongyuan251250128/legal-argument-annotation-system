'use strict';

const {
  createTaskRepo,
  createTaskDocumentRepo,
  createTaskMemberRepo,
  createDocumentRepo,
} = require('./repo');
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
 *   （apply / resetToDraft）写入，全仓库不得出现其他状态赋值 SQL（ADR-04、spec §3.2、R-04）；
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
 * 端口签名登记（设计表 6-4 / spec §2.6；实现见 service/index.js）：
 *
 * WorkflowPort（**状态唯一写入口**，ADR-04）：
 * - `workflowPort.apply(tx, taskDocumentId, event, actor, payload?:{setId?:number}) →
 *    Promise<{taskDocumentId, docStatus, taskStatus, docVersion}>`
 *   15 个 DocEvent；非法迁移 409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED；同事务 rollupStatus 写任务投影。
 * - `workflowPort.resetToDraft(tx, taskId, actor) → Promise<{taskId, taskStatus:'DRAFT'}>`
 *   仅 POST /tasks/:taskId/reset 使用；不新增 DocEvent（B5/G-09）。
 *
 * TaskDocumentQueryPort：
 * - `getTaskDocument(taskId, documentId) → Promise<TaskDocumentDTO|null>`
 * - `lockTaskDocument(tx, taskId, documentId) → Promise<TaskDocumentDTO|null>`
 * - `switchActivePropositionSet(tx, taskDocumentId, setId) → Promise<void>`（不改 doc_state）
 * - `switchActiveRelationSet(tx, taskDocumentId, setId) → Promise<void>`（不改 doc_state）
 * - `listSubmittedVersionIds(conn, taskDocumentId, roundNo, stage) → Promise<number[]>`
 *   TaskDocumentDTO = {id, taskId, documentId, guidelineVersionId, docState, taskStatus,
 *   currentRound, version, activeUniquePropSetId, activeUniqueRelSetId}。
 *
 * TaskAccessPort（注入 kernel/identity.PermissionService；**无 isTaskCreator**）：
 * - `resolveTaskDocumentId(taskId, documentId) → Promise<number|null>`（null → 404 NOT_FOUND_TASK_DOCUMENT）
 * - `check(userId, taskDocumentId, action) → Promise<AccessDecision>`
 *   action ∈ ACCESS_ACTIONS 8 值（OPEN, SAVE_DRAFT, SUBMIT, REVISE_PROPOSITION_SET, ANNOTATE,
 *   MANAGE, EXPORT, VIEW）；AccessDecision = {allowed, reason, conflictRole, docState, docVersion,
 *   taskStatus, roundNo}。
 */

/**
 * 装配 task 模块：repo → service/端口 → router。
 *
 * @param {object} [deps] 由 server/container.js 注入：
 *   `{ pool, http, txKernel, permissionService, auditService, guideQueryPort, send }`
 * @returns {{name:string, ports:object, service:object, routers:Array<{path:string, router:object}>}}
 */
function createTaskModule(deps = {}) {
  const taskRepo = createTaskRepo();
  const taskDocumentRepo = createTaskDocumentRepo();
  const taskMemberRepo = createTaskMemberRepo();
  const documentRepo = createDocumentRepo();

  const workflowPort = createWorkflowPort({
    ...deps,
    taskRepo,
    taskDocumentRepo,
    taskMemberRepo,
  });
  const taskDocumentQueryPort = createTaskDocumentQueryPort({ ...deps, taskDocumentRepo });
  const taskAccessPort = createTaskAccessPort({
    ...deps,
    taskRepo,
    taskDocumentRepo,
    taskMemberRepo,
  });
  const assignmentPolicy = createAssignmentPolicy({ ...deps, taskMemberRepo });
  const taskService = createTaskService({
    ...deps,
    workflowPort,
    taskDocumentQueryPort,
    taskRepo,
    taskDocumentRepo,
    taskMemberRepo,
    assignmentPolicy,
  });
  const documentService = createDocumentService({
    ...deps,
    documentRepo,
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
