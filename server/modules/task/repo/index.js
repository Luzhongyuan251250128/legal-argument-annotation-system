'use strict';

const { notImplemented } = require('../../shared/notImplemented');

/**
 * task 模块数据访问层（TaskRepo / TaskDocumentRepo / TaskMemberRepo / DocumentRepo）。
 *
 * 归属表（设计表 3-1、表 5-3）：tasks、task_documents、task_document_members、documents（数据池）。
 * 分层约束（ADR-02 / spec §1.2、设计 6.5）：
 * - 本模块唯一 SQL 位置（api 层 0 条 SQL）；
 * - 每个方法显式接收 tx / conn，不持有 pool、不 commit / rollback、不返回业务码；
 * - **状态列唯一写入口**：`task_documents.doc_state` / `tasks.status` 只允许由
 *   `TaskDocumentRepo.updateDocState` 与 `rollupStatus`（由 WorkflowPort.apply 内部调用）写入；
 *   全仓库不得出现其他 `UPDATE tasks` / `UPDATE task_documents` 的状态赋值（spec §3.2 / R-04）；
 * - `INSERT tasks(status='DRAFT')` 是上述规则的唯一显式例外（仅 INSERT，见 `TaskRepo.insertDraftTask`）。
 *
 * 列名以 db-migration 的 `database/schema_v2.sql` 为唯一真源；
 * 方法签名属模块内部接口，T5/T6 落地时可按需要调整（跨模块调用方看不到 repo）。
 */

/**
 * @returns {object} TaskRepo（tasks 表）
 */
function createTaskRepo() {
  return {
    /**
     * 创建草稿任务。`INSERT tasks(status='DRAFT')` —— 状态写入的唯一显式例外（B5/G-09）。
     * @param {object} tx
     * @param {{name:string, guidelineVersionId:number, expertReferralEnabled:boolean,
     *   expertBackfillDays:number, createdBy:number}} row
     * @returns {Promise<number>} taskId
     */
    async insertDraftTask(tx, row) {
      return notImplemented('task.TaskRepo.insertDraftTask', 'T6');
    },

    /** @returns {Promise<object|null>} tasks 行（不含 task_documents） */
    async findById(conn, taskId) {
      return notImplemented('task.TaskRepo.findById', 'T6');
    },

    /** 事务内锁任务行（任务级变更用；单文书变更锁 task_documents，规范 R-07）。 */
    async lockTask(tx, taskId) {
      return notImplemented('task.TaskRepo.lockTask', 'T6');
    },

    /**
     * GET /tasks / GET /tasks/my 列表查询（`updated_at DESC`；my 需按成员关系过滤）。
     * @param {object} conn
     * @param {{statuses?:string[], memberUserId?:number}} [filter]
     * @returns {Promise<object[]>}
     */
    async listTasks(conn, filter) {
      return notImplemented('task.TaskRepo.listTasks', 'T6');
    },

    /**
     * 更新任务配置（名称、指南版本、专家开关/期限）。不改 status（状态见 WorkflowPort）。
     * @returns {Promise<number>} 受影响行数
     */
    async updateConfig(tx, taskId, patch) {
      return notImplemented('task.TaskRepo.updateConfig', 'T6');
    },

    /**
     * 任务级 version 递增（并发控制 / 乐观锁）。
     * @returns {Promise<number>} 受影响行数（0 视为版本失配）
     */
    async bumpVersion(tx, taskId, expectedVersion) {
      return notImplemented('task.TaskRepo.bumpVersion', 'T6');
    },
  };
}

/**
 * @returns {object} TaskDocumentRepo（task_documents 表）
 */
function createTaskDocumentRepo() {
  return {
    /**
     * @returns {Promise<object|null>} TaskDocumentDTO
     *   {id, taskId, documentId, guidelineVersionId, docState, taskStatus, currentRound,
     *    version, activeUniquePropSetId, activeUniqueRelSetId}（表 6-4）
     */
    async findTaskDocument(conn, taskId, documentId) {
      return notImplemented('task.TaskDocumentRepo.findTaskDocument', 'T6');
    },

    /** 按业务 ID 解析内部 taskDocumentId（TaskAccessPort.resolveTaskDocumentId 的实现基础）。 */
    async resolveTaskDocumentId(conn, taskId, documentId) {
      return notImplemented('task.TaskDocumentRepo.resolveTaskDocumentId', 'T6');
    },

    /** @returns {Promise<object|null>} 按内部 id 读取文书（含 task_id / doc_state / version） */
    async findById(conn, taskDocumentId) {
      return notImplemented('task.TaskDocumentRepo.findById', 'T6');
    },

    /** `SELECT ... FOR UPDATE` 锁单文书行（所有文书级写事务的第一步，spec §3.4）。 */
    async lockTaskDocument(tx, taskId, documentId) {
      return notImplemented('task.TaskDocumentRepo.lockTaskDocument', 'T6');
    },

    /** 按内部 id 锁行（WorkflowPort.apply 内部使用）。 */
    async lockById(tx, taskDocumentId) {
      return notImplemented('task.TaskDocumentRepo.lockById', 'T5');
    },

    /**
     * **状态列唯一写入方法**（只由 WorkflowPort.apply 调用）。
     * @param {object} tx
     * @param {number} taskDocumentId
     * @param {number} expectedVersion
     * @param {string} toState 文书 11 态之一
     * @returns {Promise<number>} 受影响行数（0 → 版本失配 409）
     */
    async updateDocState(tx, taskDocumentId, expectedVersion, toState) {
      return notImplemented('task.TaskDocumentRepo.updateDocState', 'T5');
    },

    /**
     * **任务态投影唯一写入方法**（同事务 rollupStatus，由 WorkflowPort 内部调用；表 5-1 最落后阶段规则）。
     * @returns {Promise<string>} 投影后的任务态（9 态之一）
     */
    async rollupStatus(tx, taskId) {
      return notImplemented('task.TaskDocumentRepo.rollupStatus', 'T5');
    },

    /** 仅切活动唯一命题集指针，不改 doc_state（E08 语义，spec §3.2）。 */
    async switchActivePropositionSet(tx, taskDocumentId, setId) {
      return notImplemented('task.TaskDocumentRepo.switchActivePropositionSet', 'T5');
    },

    /** 仅切活动唯一关系集指针，不改 doc_state。 */
    async switchActiveRelationSet(tx, taskDocumentId, setId) {
      return notImplemented('task.TaskDocumentRepo.switchActiveRelationSet', 'T5');
    },

    /** 任务下全部文书（GET /tasks、GET /tasks/:taskId 装配 TaskDTO 用）。 */
    async listByTask(conn, taskId) {
      return notImplemented('task.TaskDocumentRepo.listByTask', 'T6');
    },

    /** POST /tasks、PUT /tasks/:taskId 的配置行写入（sequence_no 从 1 递增）。 */
    async insertTaskDocument(tx, row) {
      return notImplemented('task.TaskDocumentRepo.insertTaskDocument', 'T6');
    },

    /** PUT /tasks/:taskId、POST /tasks/:taskId/reset 的配置行清理（不删 documents 池）。 */
    async deleteByTask(tx, taskId) {
      return notImplemented('task.TaskDocumentRepo.deleteByTask', 'T6');
    },

    /** 未终止文书的最小阶段（rollupStatus 输入；全部终止 → 空）。 */
    async listStatesByTask(conn, taskId) {
      return notImplemented('task.TaskDocumentRepo.listStatesByTask', 'T5');
    },
  };
}

/**
 * @returns {object} TaskMemberRepo（task_document_members 表）
 */
function createTaskMemberRepo() {
  return {
    /** @returns {Promise<object[]>} 成员行（member_role ∈ ANNOTATOR/ADJUDICATOR，adjudicator_slot） */
    async listMembers(conn, taskDocumentId) {
      return notImplemented('task.TaskMemberRepo.listMembers', 'T6');
    },

    /** 按任务汇总各文书成员（E01 守卫、只需按 task 过滤时一次查全）。 */
    async listMembersByTask(conn, taskId) {
      return notImplemented('task.TaskMemberRepo.listMembersByTask', 'T6');
    },

    /** 替换式写入：先硬删除本文书成员行，再按请求插入（B5/G-08，PUT …/members）。 */
    async replaceMembers(tx, taskDocumentId, members) {
      return notImplemented('task.TaskMemberRepo.replaceMembers', 'T6');
    },

    /** 清理任务下全部成员行（PUT /tasks/:taskId 替换配置行、reset）。 */
    async deleteByTask(tx, taskId) {
      return notImplemented('task.TaskMemberRepo.deleteByTask', 'T6');
    },

    /** 用户是否曾在该文书拥有成员行（独立性检查输入之一）。 */
    async hasAnyMembership(conn, taskDocumentId, userId) {
      return notImplemented('task.TaskMemberRepo.hasAnyMembership', 'T6');
    },
  };
}

/**
 * @returns {object} DocumentRepo（documents 数据池，task 模块拥有）
 */
function createDocumentRepo() {
  return {
    /** POST /documents —— 写入数据池文书（source_hash 唯一判重）。 */
    async insert(tx, row) {
      return notImplemented('task.DocumentRepo.insert', 'T6');
    },

    /** 按 source_hash 判重（409 CONFLICT_DOCUMENT_HASH_EXISTS，data:{existingDocumentId}）。 */
    async findBySourceHash(conn, sourceHash) {
      return notImplemented('task.DocumentRepo.findBySourceHash', 'T6');
    },

    /** @returns {Promise<object|null>} documents 行（含 source_text） */
    async findById(conn, documentId) {
      return notImplemented('task.DocumentRepo.findById', 'T6');
    },

    /** GET /documents —— 数据池列表（不带 source_text 全文）。 */
    async list(conn, filter) {
      return notImplemented('task.DocumentRepo.list', 'T6');
    },

    /**
     * 写裁判理由区间（reason_start/reason_end/reason_status）并 `version+1`。
     * 不改 task_documents.version（spec §2.2(d)）。
     * @returns {Promise<number>} 受影响行数（0 → 409 CONFLICT_VERSION_STALE）
     */
    async updateReason(tx, documentId, patch) {
      return notImplemented('task.DocumentRepo.updateReason', 'T6');
    },
  };
}

module.exports = {
  createTaskRepo,
  createTaskDocumentRepo,
  createTaskMemberRepo,
  createDocumentRepo,
};
