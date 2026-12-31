'use strict';

const { notImplemented } = require('../../shared/notImplemented');

/**
 * task 模块应用服务层。包含六组协作对象（设计表 5-3、表 6-3/6-4，spec §1.1）：
 *
 * 1. WorkflowPort（**状态唯一写入口**，ADR-04）：apply / resetToDraft；
 * 2. TaskDocumentQueryPort（表 6-4，5 方法）：getTaskDocument / lockTaskDocument /
 *    switchActivePropositionSet / switchActiveRelationSet / listSubmittedVersionIds；
 * 3. TaskAccessPort（表 6-4，2 方法，供 kernel/identity.PermissionService 构造注入，KD-Q1 G-11）：
 *    resolveTaskDocumentId / check；
 * 4. AssignmentPolicy：checkExclusive（成员兼任检查，U-R3-01 每文书恰 1 名裁定人、无兼任）；
 * 5. TaskService：任务容器端点（spec §2.2(a)/(b)，T6）；
 * 6. DocumentService：数据池文书与 correctReason（表 6-3、spec §2.2(d)，T6）。
 *
 * 分层约束（ADR-02 / spec §1.2）：service 负责编排、withTransaction(fn)、调端口与共享 domain，
 * 返回 ServiceResult<T>；不写 SQL（SQL 只在 repo）；不复制领域规则（复用 server/domain 与 kernel）。
 *
 * 落地任务：T5（WorkflowPort、TaskDocumentQueryPort）、T6（TaskAccessPort、AssignmentPolicy、
 * TaskService、DocumentService）。
 */

/* ==========================================================================
 * 1. WorkflowPort —— tasks.status / task_documents.doc_state 唯一写入口
 * ========================================================================== */

/**
 * 构造 WorkflowPort（表 6-4、设计表 5-1/5-2）。
 *
 * T5 落地时从 deps 取用：`{ pool, http, taskDocumentRepo, taskMemberRepo, taskRepo }`
 *
 * @param {object} [deps]
 * @returns {{apply: Function, resetToDraft: Function}} WorkflowPort
 */
function createWorkflowPort(deps = {}) {
  void deps; // 骨架期占位：T5 落地时使用

  return {
    /**
     * 应用一个 DocEvent：校验迁移与守卫 → 写 doc_state → 同事务 rollupStatus 写任务投影。
     *
     * 事件（15 个，冻结）：E01 TASK_SUBMITTED、E02 PROPOSITION_DRAFT_SAVED、E03 PROPOSITION_FINALIZED、
     * E04 PROPOSITION_ADJUDICATION_OPENED、E05 PROPOSITION_FINALIZE_REOPENED、E06 PROPOSITION_FINALIZE_RELOCKED、
     * E07 PROPOSITION_ADJUDICATION_SUBMITTED、E08 PROPOSITION_SET_REVISED、E09 RELATION_ANNOTATION_STARTED、
     * E10 RELATION_VERSION_SUBMITTED、E11 RELATION_ADJUDICATION_OPENED、E12 RELATION_ADJUDICATION_SUBMITTED、
     * E13 TASK_EXPORTED、E14 TASK_TERMINATED、E15 RELATION_DRAFT_SAVED。
     *
     * @param {object} tx 调用方事务连接（不使用独立连接，不 commit / rollback）
     * @param {number} taskDocumentId
     * @param {string} event DocEvent
     * @param {number} actor 操作人 userId
     * @param {{setId?:number}} [payload] E08 切活动唯一命题集指针用
     * @returns {Promise<{taskDocumentId:number, docStatus:string, taskStatus:string, docVersion:number}>}
     * @throws {Error} 非法迁移 → DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED')；
     *   守卫失败按 spec §2.2(a)/(c) 对应码（如 E01：409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED /
     *   422 VALIDATION_REQUIRED_FIELD_MISSING / 403 FORBIDDEN_INDEPENDENCE）。
     */
    async apply(tx, taskDocumentId, event, actor, payload) {
      return notImplemented('task.WorkflowPort.apply', 'T5');
    },

    /**
     * 任务回退为 DRAFT（**仅** POST /tasks/:taskId/reset 使用；不新增 DocEvent，仍属状态唯一写入口，B5/G-09）。
     * 迁移：任务态 → DRAFT，其配置行已由 TaskService.resetTask 清理；不物理删任何结果表/快照。
     *
     * @param {object} tx
     * @param {number} taskId
     * @param {number} actor
     * @returns {Promise<{taskId:number, taskStatus:'DRAFT'}>}
     * @throws {Error} 非 DRAFT/PENDING_ANNOTATION 或存在 FROZEN/SUBMITTED/裁定/导出快照数据 →
     *   DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED')
     */
    async resetToDraft(tx, taskId, actor) {
      return notImplemented('task.WorkflowPort.resetToDraft', 'T5');
    },
  };
}

/* ==========================================================================
 * 2. TaskDocumentQueryPort —— 文书读取/锁定/指针切换（表 6-4）
 * ========================================================================== */

/**
 * 构造 TaskDocumentQueryPort（跨模块端口，表 6-4；消费方 annotation / adjudication / export）。
 *
 * @param {object} [deps] T5/T6 落地时取用 `{ taskDocumentRepo, annotationQuery? }`
 * @returns {object} TaskDocumentQueryPort
 */
function createTaskDocumentQueryPort(deps = {}) {
  void deps; // 骨架期占位：T5/T6 落地时使用

  return {
    /**
     * @param {number} taskId
     * @param {number} documentId
     * @returns {Promise<object|null>} TaskDocumentDTO
     *   {id, taskId, documentId, guidelineVersionId, docState, taskStatus, currentRound,
     *    version, activeUniquePropSetId, activeUniqueRelSetId}；不存在返回 null
     */
    async getTaskDocument(taskId, documentId) {
      return notImplemented('task.TaskDocumentQueryPort.getTaskDocument', 'T6');
    },

    /**
     * 事务内锁单文书行（`SELECT ... FOR UPDATE task_documents`）。
     * @param {object} tx
     * @param {number} taskId
     * @param {number} documentId
     * @returns {Promise<object|null>} TaskDocumentDTO；不存在返回 null（服务映射 404 NOT_FOUND_TASK_DOCUMENT）
     */
    async lockTaskDocument(tx, taskId, documentId) {
      return notImplemented('task.TaskDocumentQueryPort.lockTaskDocument', 'T6');
    },

    /**
     * 只切活动唯一命题集指针，不改 doc_state（E08 / spec §3.2）。
     * @returns {Promise<void>}
     */
    async switchActivePropositionSet(tx, taskDocumentId, setId) {
      return notImplemented('task.TaskDocumentQueryPort.switchActivePropositionSet', 'T5');
    },

    /**
     * 只切活动唯一关系集指针，不改 doc_state（E12；无 E* 事件）。
     * @returns {Promise<void>}
     */
    async switchActiveRelationSet(tx, taskDocumentId, setId) {
      return notImplemented('task.TaskDocumentQueryPort.switchActiveRelationSet', 'T5');
    },

    /**
     * 本轮某阶段已提交/冻结的标注版本 id 列表（裁定候选列输入）。
     * 注：数据落在 `annotation_versions`（归 annotation 所有，DAG 禁止 task → annotation 反向依赖），
     * T5/T6 落地时按依赖倒置由 container 注入查询实现（或由 annotation 只读端口提供），
     * 见 T1 交付说明的契约缺口；端口签名按表 6-4 冻结不变。
     *
     * @param {object} conn
     * @param {number} taskDocumentId
     * @param {number} roundNo
     * @param {'PROPOSITION'|'RELATION'} stage
     * @returns {Promise<number[]>}
     */
    async listSubmittedVersionIds(conn, taskDocumentId, roundNo, stage) {
      return notImplemented('task.TaskDocumentQueryPort.listSubmittedVersionIds', 'T6');
    },
  };
}

/* ==========================================================================
 * 3. TaskAccessPort —— kernel/identity.PermissionService 的依赖倒置端口（2 方法）
 * ========================================================================== */

/**
 * 构造 TaskAccessPort（声明在 kernel/identity，由 task 模块实现并在 server/container.js 注入，KD-Q1 G-11）。
 *
 * 注意：**没有** isTaskCreator；`assertCanManageTask` / `assertCanExport` 为账号级口径（spec §2.1），
 * 不按 `tasks.created_by` 逐任务校验归属。
 *
 * @param {object} [deps] T6 落地时取用 `{ pool, taskRepo, taskDocumentRepo, taskMemberRepo }`
 * @returns {{resolveTaskDocumentId: Function, check: Function}} TaskAccessPort
 */
function createTaskAccessPort(deps = {}) {
  void deps; // 骨架期占位：T6 落地时使用

  return {
    /**
     * `taskId + documentId` → `task_documents.id`（业务 ID 到内部 ID 的唯一解析入口）。
     * SQL 落在 TaskDocumentRepo.resolveTaskDocumentId（service 不拼 SQL）；不存在返回 null。
     *
     * @param {number} taskId
     * @param {number} documentId
     * @returns {Promise<number|null>} 不存在返回 null（由 PermissionService 映射 404 NOT_FOUND_TASK_DOCUMENT）
     */
    async resolveTaskDocumentId(taskId, documentId) {
      return notImplemented('task.TaskAccessPort.resolveTaskDocumentId', 'T6');
    },

    /**
     * 文书级访问判定（成员 / 角色 / 独立性 / 状态快照）。
     *
     * @param {number} userId
     * @param {number} taskDocumentId
     * @param {'OPEN'|'SAVE_DRAFT'|'SUBMIT'|'REVISE_PROPOSITION_SET'|'ANNOTATE'|'MANAGE'|'EXPORT'|'VIEW'} action
     * @returns {Promise<{allowed:boolean, reason:string|null, conflictRole:'ANNOTATOR'|null,
     *   docState:string, docVersion:number, taskStatus:string, roundNo:number}>} AccessDecision
     *   - VIEW：成员（ANNOTATOR/ADJUDICATOR）→ allowed，否则 NOT_MEMBER；
     *   - ANNOTATE：成员且 member_role='ANNOTATOR'，否则 NOT_MEMBER / NOT_ANNOTATOR；
     *   - OPEN|SAVE_DRAFT|SUBMIT|REVISE_PROPOSITION_SET：成员且 member_role='ADJUDICATOR'，否则
     *     NOT_MEMBER / NOT_ADJUDICATOR；该用户曾/正在本文书任 ANNOTATOR（annotation_versions.annotator_id
     *     有记录或脏数据成员行）→ reason:'INDEPENDENCE'、conflictRole:'ANNOTATOR'；
     *     优先级 NOT_MEMBER → NOT_ADJUDICATOR → INDEPENDENCE；
     *     注：`annotation_versions` 归 annotation 所有，task 反向读取违反 DAG（E-02 方向为 annotation → task），
     *     T6 落地前需确认由 container 注入只读查询或由 annotation 提供（见 T1 交付说明的契约缺口）。
     *   - MANAGE|EXPORT：文档级防御（userId===tasks.created_by 才 allowed，否则 NOT_CREATOR），
     *     不决定授权结果（kernel 7 方法为账号级）。
     *   allowed:true 时 reason=null、conflictRole=null。
     */
    async check(userId, taskDocumentId, action) {
      return notImplemented('task.TaskAccessPort.check', 'T6');
    },
  };
}

/* ==========================================================================
 * 4. AssignmentPolicy —— 成员兼任/角色约束（U-R3-01）
 * ========================================================================== */

/**
 * 构造 AssignmentPolicy。
 *
 * @param {object} [deps] T6 落地时取用 `{ taskMemberRepo, userDirectory? }`
 * @returns {{checkExclusive: Function}} AssignmentPolicy
 */
function createAssignmentPolicy(deps = {}) {
  void deps; // 骨架期占位：T6 落地时使用

  return {
    /**
     * 每文书恰 1 名裁定人、无兼任（同一 userId 不得同时为 ANNOTATOR 与 ADJUDICATOR）；
     * 违反 → 403 FORBIDDEN_INDEPENDENCE（data:{userId, conflictRole:'ANNOTATOR'}）。
     *
     * @param {number} taskDocumentId
     * @param {number[]} annotatorIds
     * @param {number|number[]} adjudicatorIds 单值或数组（每文书恰 1 名，U-R3-01）
     * @returns {Promise<{ok:boolean, conflictUserId?:number}>} 不抛业务异常，由调用方映射 bizCode
     */
    async checkExclusive(taskDocumentId, annotatorIds, adjudicatorIds) {
      return notImplemented('task.AssignmentPolicy.checkExclusive', 'T6');
    },
  };
}

/* ==========================================================================
 * 5. TaskService —— 任务容器端点（spec §2.2(a)/(b)，T6）
 * ========================================================================== */

/**
 * 构造 TaskService。方法名为模块内部约定（T6 落地），端点路径 / DTO / bizCode 按 spec §2.2 冻结。
 *
 * T6 落地时从 deps 取用：`{ pool, http, txKernel, permissionService, auditService,
 *   workflowPort, taskDocumentQueryPort, guideQueryPort, taskRepo, taskDocumentRepo,
 *   taskMemberRepo, assignmentPolicy }`
 *
 * @param {object} [deps]
 * @returns {object} TaskService
 */
function createTaskService(deps = {}) {
  void deps; // 骨架期占位：T6 落地时使用

  return {
    /** GET /tasks —— `{items: TaskDTO[]}`（全部任务，updated_at DESC，含 taskDocuments 与过渡兼容字段）。 */
    async listTasks(operator, query) {
      return notImplemented('task.TaskService.listTasks', 'T6');
    },

    /** GET /tasks/my（`/my-tasks` 别名）—— 仅成员任务，且 taskDocuments 过滤为 myRoles.length>0。 */
    async listMyTasks(operator, query) {
      return notImplemented('task.TaskService.listMyTasks', 'T6');
    },

    /** GET /tasks/:taskId —— TaskDTO；不存在 404 NOT_FOUND_TASK。 */
    async getTask(operator, taskId) {
      return notImplemented('task.TaskService.getTask', 'T6');
    },

    /** GET /tasks/:taskId/documents/:documentId —— TaskDocumentDetailDTO（含 reasonText 派生）。
     *  权限：本文书成员或账号级 creator/admin，否则 403 FORBIDDEN_NOT_MEMBER；404 NOT_FOUND_TASK_DOCUMENT。 */
    async getTaskDocumentDetail(operator, taskId, documentId) {
      return notImplemented('task.TaskService.getTaskDocumentDetail', 'T6');
    },

    /** POST /tasks —— 建草稿任务（`INSERT tasks(status='DRAFT')` 为状态写入口唯一显式例外）。
     *  权限 assertCanCreateTask → 403 FORBIDDEN_NOT_CREATOR；422 VALIDATION_TARGET_UNKNOWN /
     *  VALIDATION_REQUIRED_FIELD_MISSING / VALIDATION_ACTION_NOT_ALLOWED（documentIds 重复）；
     *  409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED（指南非 PUBLISHED）。 */
    async createTask(operator, cmd) {
      return notImplemented('task.TaskService.createTask', 'T6');
    },

    /** PUT /tasks/:taskId —— 仅 DRAFT 可改；documentIds 给定时整体替换配置行；专家开关/期限变更
     *  审计 MEMBER_PERMISSION / task.expert-switch.update（D-13）；非 DRAFT → 409。 */
    async updateTaskConfig(operator, taskId, cmd) {
      return notImplemented('task.TaskService.updateTaskConfig', 'T6');
    },

    /** POST /tasks/:taskId/submit —— E01 TASK_SUBMITTED 守卫与逐文书 WorkflowPort.apply；不带幂等键。 */
    async submitTask(operator, taskId) {
      return notImplemented('task.TaskService.submitTask', 'T6');
    },

    /** POST /tasks/:taskId/terminate —— E14 TASK_TERMINATED（`confirm:true` 必填）；
     *  审计 TASK_TERMINATE / task.terminate。 */
    async terminateTask(operator, taskId, cmd) {
      return notImplemented('task.TaskService.terminateTask', 'T6');
    },

    /** POST /tasks/:taskId/reset —— 收紧语义（B5/G-07）：仅 DRAFT/PENDING_ANNOTATION 且无
     *  FROZEN/SUBMITTED 版本、无裁定行、无导出/快照数据；只删 task_document_members/task_documents
     *  配置行；状态回 DRAFT 经 WorkflowPort.resetToDraft；审计 MEMBER_PERMISSION / task.reset。 */
    async resetTask(operator, taskId) {
      return notImplemented('task.TaskService.resetTask', 'T6');
    },

    /** PUT /tasks/:taskId/documents/:documentId/members —— 替换式成员分配（spec §2.2(b)）：
     *  硬删除成员行 + 级联删除其本文书 DRAFT 个人版本；拥有 FROZEN/SUBMITTED 数据 → 409
     *  CONFLICT_OWNER_LOCKED；兼任 403 FORBIDDEN_INDEPENDENCE；审计 MEMBER_PERMISSION / member.update。 */
    async updateTaskDocumentMembers(operator, taskId, documentId, cmd) {
      return notImplemented('task.TaskService.updateTaskDocumentMembers', 'T6');
    },

    /** GET /tasks/:taskId/labels —— 按 tasks.guideline_version_id 经 GuideQueryPort 读
     *  `annotation_enabled=1` 类型；返回 {primary, secondary, locked:true, guidelineVersionId, versionNo}；
     *  只读保留，不 410。 */
    async getTaskLabels(operator, taskId) {
      return notImplemented('task.TaskService.getTaskLabels', 'T6');
    },
  };
}

/* ==========================================================================
 * 6. DocumentService —— 数据池文书与 correctReason（表 6-3、spec §2.2(d)，T6）
 * ========================================================================== */

/**
 * 构造 DocumentService（表 6-3：importDocument / correctReason / findByHash）。
 *
 * T6 落地时从 deps 取用：`{ pool, http, txKernel, permissionService, auditService,
 *   documentRepo, taskDocumentQueryPort, taskAccessPort }`
 *
 * @param {object} [deps]
 * @returns {object} DocumentService
 */
function createDocumentService(deps = {}) {
  void deps; // 骨架期占位：T6 落地时使用

  return {
    /**
     * POST /documents —— 写入 documents 数据池。
     *
     * @param {number} operatorId
     * @param {{fileName:string, contentBase64?:string, text?:string, caseType?:'ordinary'|'guiding'|'reference',
     *   title?:string, docType?:string}} cmd
     * @returns {Promise<object>} ServiceResult<DocumentDTO>；403 FORBIDDEN_NOT_CREATOR；
     *   409 CONFLICT_DOCUMENT_HASH_EXISTS（data:{existingDocumentId}）；422 VALIDATION_UNSUPPORTED_FORMAT /
     *   VALIDATION_REQUIRED_FIELD_MISSING。写 source_text / text_length_utf16=source_text.length /
     *   source_hash=sha256(source_text) / reason_status='AUTO' / version=1。
     */
    async importDocument(operatorId, cmd) {
      return notImplemented('task.DocumentService.importDocument', 'T6');
    },

    /**
     * PUT /tasks/:taskId/documents/:documentId/reason —— correctReason 最终路径。
     *
     * @param {number} taskId
     * @param {number} documentId
     * @param {number} operatorId
     * @param {{reasonStart:number, reasonEnd:number, expectedVersion?:number}} cmd
     * @returns {Promise<object>} ServiceResult<DocumentDTO>；范围/原文校验 422 VALIDATION_OUT_OF_RANGE /
     *   VALIDATION_REQUIRED_FIELD_MISSING；expectedVersion 失配 409 CONFLICT_VERSION_STALE；
     *   仅 doc_state='PENDING_ANNOTATION' 且 task.status ∈ {DRAFT,PENDING_ANNOTATION} 可改，否则 409
     *   （已裁定/已导出/已终止 → CONFLICT_STATE_DOCUMENT_LOCKED）。写 reason_start/end、reason_status='MANUAL'、
     *   documents.version+1（不改 task_documents.version）。
     */
    async correctReason(taskId, documentId, operatorId, cmd) {
      return notImplemented('task.DocumentService.correctReason', 'T6');
    },

    /**
     * @param {object} conn
     * @param {string} sourceHash sha256(utf8 hex)
     * @returns {Promise<object|null>} DocumentDTO；不存在返回 null
     */
    async findByHash(conn, sourceHash) {
      return notImplemented('task.DocumentService.findByHash', 'T6');
    },

    /**
     * POST /documents/parse —— 文书解析（保留改造：返回 {text, filename, textLengthUtf16}，
     * 文本清洗 CRLF→LF、≥3 连续空行压为 2、首尾 trim；仅登录、不写库）。
     * 解析沿用现有 unpdf / mammoth（kernel/files 本期不实现）。
     *
     * @param {{buffer:Buffer, filename:string}} file
     * @returns {Promise<object>} ServiceResult<{text:string, filename:string, textLengthUtf16:number}>；
     *   422 VALIDATION_UNSUPPORTED_FORMAT / VALIDATION_REQUIRED_FIELD_MISSING
     */
    async parseDocument(file) {
      return notImplemented('task.DocumentService.parseDocument', 'T6');
    },

    /**
     * POST /documents/extract-reason —— 提取裁判理由区间（保留改造，不再 `UPDATE tasks`）。
     * 传 taskId+documentId 时以库内 documents.source_text 为准（忽略请求 text），命中经
     * DocumentService.correctReason 写 reason_start/end（reason_status='AUTO'）；未传时纯计算不写库。
     *
     * @param {number} operatorId
     * @param {{text?:string, strategy?:string, caseType?:string, taskId?:number, documentId?:number}} cmd
     * @returns {Promise<object>} ServiceResult<{start:number, end:number, text:string, method:string}>
     *   start/end 为基于 source_text 的 UTF-16 码元闭开区间；未命中 {start:0,end:0,text:'',method:'未匹配'}
     */
    async extractReason(operatorId, cmd) {
      return notImplemented('task.DocumentService.extractReason', 'T6');
    },
  };
}

module.exports = {
  createWorkflowPort,
  createTaskDocumentQueryPort,
  createTaskAccessPort,
  createAssignmentPolicy,
  createTaskService,
  createDocumentService,
};
