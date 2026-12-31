'use strict';

/**
 * TaskAccessPort 实现（task 模块 → 注入 kernel/identity.PermissionService；表 6-4、KD-Q1 §1.3、G-11）。
 *
 * 端口仅两方法（**无 isTaskCreator**）：
 * - `resolveTaskDocumentId(taskId, documentId) → Promise<number|null>`
 * - `check(userId, taskDocumentId, action) → Promise<AccessDecision>`
 *   AccessDecision = {allowed, reason: AccessReason|null, conflictRole:'ANNOTATOR'|null,
 *   docState, docVersion, taskStatus, roundNo}
 *
 * action 语义（8 值冻结）：
 * - 'VIEW'：成员（ANNOTATOR/ADJUDICATOR）→ allowed，否则 NOT_MEMBER；
 * - 'ANNOTATE'：成员且 member_role='ANNOTATOR' → allowed；否则 NOT_MEMBER / NOT_ANNOTATOR；
 * - 'OPEN'|'SAVE_DRAFT'|'SUBMIT'|'REVISE_PROPOSITION_SET'：成员且 member_role='ADJUDICATOR' → allowed；
 *   优先级 **NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR**（lead 2026-12-31 裁决，表 7-1 TC-UC12-08）：
 *   ① 非成员一律 NOT_MEMBER；② 成员且该用户曾/正在本文书任 ANNOTATOR（脏数据成员行或
 *   annotation_versions.annotator_id 有记录）且账号 `users.roles` 含 'adjudicator' →
 *   INDEPENDENCE + conflictRole='ANNOTATOR'（TC-UC12-08 优先于 NOT_ADJUDICATOR）；
 *   ③ 其余非 ADJUDICATOR 成员（含纯标注账号如 #12）→ NOT_ADJUDICATOR（TC-UC12-07b/2）；
 * - 'MANAGE'|'EXPORT'：文档级防御（allowed 仅当 userId === tasks.created_by，否则 NOT_CREATOR），
 *   不决定授权结果（kernel 7 方法为账号级）。
 *
 * 独立性数据（annotation_versions）归 annotation 所有：本端口不直接读该表，而是经 container 注入的
 * 只读查询 `annotationVersionQuery.hasAnnotatorVersion(conn, taskDocumentId, userId)` 取得（依赖倒置）；
 * 账号角色经 `taskMemberRepo.findUserAuth` 只读 users.roles（判定是否以裁定人身份触发独立性）。
 */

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

const ADJUDICATOR_ACTIONS = Object.freeze(['OPEN', 'SAVE_DRAFT', 'SUBMIT', 'REVISE_PROPOSITION_SET']);

/**
 * @param {object} deps `{ pool, taskRepo, taskDocumentRepo, taskMemberRepo, annotationVersionQuery }`
 * @returns {{resolveTaskDocumentId: Function, check: Function}} TaskAccessPort
 */
function createTaskAccessPort(deps = {}) {
  const { pool, taskRepo, taskDocumentRepo, taskMemberRepo, annotationVersionQuery } = deps;
  if (!pool) throw new TypeError('createTaskAccessPort requires pool');
  if (!taskDocumentRepo) throw new TypeError('createTaskAccessPort requires taskDocumentRepo');
  if (!taskMemberRepo) throw new TypeError('createTaskAccessPort requires taskMemberRepo');

  /** 兜底判定（文书不存在等异常输入）。 */
  const deny = (reason, conflictRole, doc) => ({
    allowed: false,
    reason,
    conflictRole: conflictRole === undefined ? null : conflictRole,
    docState: doc ? doc.docState : null,
    docVersion: doc ? doc.version : 0,
    taskStatus: doc ? doc.taskStatus : null,
    roundNo: doc ? doc.currentRound : 0,
  });

  return {
    /**
     * `taskId + documentId` → `task_documents.id`（业务 ID 到内部 ID 的唯一解析入口）。
     * 不存在返回 null（由 PermissionService 映射 404 NOT_FOUND_TASK_DOCUMENT）。
     *
     * @param {number} taskId
     * @param {number} documentId
     * @returns {Promise<number|null>}
     */
    async resolveTaskDocumentId(taskId, documentId) {
      const id = await taskDocumentRepo.resolveTaskDocumentId(pool, taskId, documentId);
      return id === null || id === undefined ? null : Number(id);
    },

    /**
     * 文书级访问判定。
     *
     * @param {number} userId
     * @param {number} taskDocumentId
     * @param {string} action 8 个 AccessAction 之一
     * @returns {Promise<{allowed:boolean, reason:string|null, conflictRole:'ANNOTATOR'|null,
     *   docState:string|null, docVersion:number, taskStatus:string|null, roundNo:number}>} AccessDecision
     */
    async check(userId, taskDocumentId, action) {
      if (!ACCESS_ACTIONS.includes(action)) {
        throw new TypeError(`Unknown AccessAction: ${String(action)}`);
      }
      const doc = await taskDocumentRepo.findById(pool, taskDocumentId);
      if (!doc) return deny('NOT_MEMBER', null, null);

      const uid = Number(userId);

      if (action === 'MANAGE' || action === 'EXPORT') {
        const task = taskRepo ? await taskRepo.findById(pool, doc.taskId) : null;
        const createdBy = task && task.created_by !== null && task.created_by !== undefined ? Number(task.created_by) : null;
        const allowed = createdBy !== null && createdBy === uid;
        return {
          allowed,
          reason: allowed ? null : 'NOT_CREATOR',
          conflictRole: null,
          docState: doc.docState,
          docVersion: doc.version,
          taskStatus: doc.taskStatus,
          roundNo: doc.currentRound,
        };
      }

      const members = await taskMemberRepo.listMembers(pool, taskDocumentId);
      const mine = members.filter((m) => Number(m.userId) === uid);
      const isAnnotator = mine.some((m) => m.memberRole === 'ANNOTATOR');
      const isAdjudicator = mine.some((m) => m.memberRole === 'ADJUDICATOR');

      if (action === 'VIEW') {
        if (mine.length === 0) return deny('NOT_MEMBER', null, doc);
        return {
          allowed: true,
          reason: null,
          conflictRole: null,
          docState: doc.docState,
          docVersion: doc.version,
          taskStatus: doc.taskStatus,
          roundNo: doc.currentRound,
        };
      }

      if (action === 'ANNOTATE') {
        if (mine.length === 0) return deny('NOT_MEMBER', null, doc);
        if (!isAnnotator) return deny('NOT_ANNOTATOR', null, doc);
        return {
          allowed: true,
          reason: null,
          conflictRole: null,
          docState: doc.docState,
          docVersion: doc.version,
          taskStatus: doc.taskStatus,
          roundNo: doc.currentRound,
        };
      }

      // ADJUDICATOR_ACTIONS：NOT_MEMBER →（成员且曾/正在本文书任 ANNOTATOR → INDEPENDENCE）→ NOT_ADJUDICATOR
      // 表 7-1 TC-UC12-08（lead 2026-12-31 裁决）：
      // - 非成员永远先 NOT_MEMBER（A′ #31 仍 NOT_MEMBER）；
      // - 成员为 ANNOTATOR（脏数据成员行）或有 annotation_versions 历史，且账号具备 adjudicator 角色
      //   （即确实在尝试以裁定人身份操作）→ INDEPENDENCE 优先于 NOT_ADJUDICATOR；
      // - 纯标注账号（roles 不含 adjudicator，如 #12）仍按 NOT_ADJUDICATOR（TC-UC12-07b/2）。
      if (mine.length === 0) return deny('NOT_MEMBER', null, doc);
      const everAnnotator = isAnnotator
        ? true
        : annotationVersionQuery && typeof annotationVersionQuery.hasAnnotatorVersion === 'function'
          ? await annotationVersionQuery.hasAnnotatorVersion(pool, taskDocumentId, uid)
          : false;
      if (everAnnotator) {
        const auth = typeof taskMemberRepo.findUserAuth === 'function' ? await taskMemberRepo.findUserAuth(pool, uid) : null;
        const roles = auth && Array.isArray(auth.roles) ? auth.roles : [];
        if (!roles.includes('adjudicator')) return deny('NOT_ADJUDICATOR', null, doc);
        return deny('INDEPENDENCE', 'ANNOTATOR', doc);
      }
      if (!isAdjudicator) return deny('NOT_ADJUDICATOR', null, doc);
      return {
        allowed: true,
        reason: null,
        conflictRole: null,
        docState: doc.docState,
        docVersion: doc.version,
        taskStatus: doc.taskStatus,
        roundNo: doc.currentRound,
      };
    },
  };
}

module.exports = { createTaskAccessPort, ACCESS_ACTIONS, ADJUDICATOR_ACTIONS };
