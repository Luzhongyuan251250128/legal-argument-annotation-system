'use strict';

/**
 * TaskAccessPort 端口声明（第二层数据级权限；见 docs/specs/kernel-domain.md §3.3、KD-Q1 §1.3）。
 *
 * 本文件仅含 JSDoc 契约与常量，不含实现：
 *  - 实现归 task 模块（`server/modules/task/...`），以依赖注入方式传入 `createPermissionService({ pool, taskAccessPort })`；
 *  - kernel **不直读** `tasks`/`task_documents`/`task_document_members` 等业务表，只经本端口取数据级判定。
 *
 * @typedef {'OPEN'|'SAVE_DRAFT'|'SUBMIT'|'REVISE_PROPOSITION_SET'|'ANNOTATE'|'MANAGE'|'EXPORT'|'VIEW'} AccessAction
 * @typedef {'NOT_MEMBER'|'NOT_ADJUDICATOR'|'NOT_ANNOTATOR'|'INDEPENDENCE'|'NOT_CREATOR'} AccessReason
 *
 * @typedef {Object} AccessDecision
 * @property {boolean} allowed 是否允许
 * @property {AccessReason|null} reason allowed=true 时为 null
 * @property {'ANNOTATOR'|null} conflictRole allowed=true 时为 null；独立性冲突时为 'ANNOTATOR'
 * @property {string} docState 文书状态（DocState 11 值）
 * @property {number} docVersion 文书乐观锁版本
 * @property {string} taskStatus 任务状态（TaskStatus 9 态）——**必需补充字段**，kernel 不直读 tasks，由端口返回
 * @property {number} roundNo 当前轮次
 *
 * @typedef {Object} TaskAccessPort
 * @property {(taskId: number, documentId: number) => Promise<number|null>} resolveTaskDocumentId 按 (task_id, document_id) 返回 task_documents.id；无对应返回 null（PermissionService 映射 404 NOT_FOUND_TASK_DOCUMENT）
 * @property {(userId: number, taskDocumentId: number, action: AccessAction) => Promise<AccessDecision>} check 数据级判定：是否该文书成员 / 角色 / 独立性
 */

/** 8 个冻结 AccessAction（按冻结顺序） */
const ACCESS_ACTIONS = Object.freeze([
  'OPEN',
  'SAVE_DRAFT',
  'SUBMIT',
  'REVISE_PROPOSITION_SET',
  'ANNOTATE',
  'MANAGE',
  'EXPORT',
  'VIEW',
]);

/** 5 个冻结 AccessReason（按冻结顺序） */
const ACCESS_REASONS = Object.freeze(['NOT_MEMBER', 'NOT_ADJUDICATOR', 'NOT_ANNOTATOR', 'INDEPENDENCE', 'NOT_CREATOR']);

module.exports = { ACCESS_ACTIONS, ACCESS_REASONS };
