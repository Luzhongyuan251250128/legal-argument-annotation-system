'use strict';

/**
 * 第一层账号级权限 + 第二层数据级委托（见 docs/specs/kernel-domain.md §3.3、KD-Q1 §1.3、B2 已裁决）。
 *
 * 7 个方法统一 `({ userId, ..., inTx? }) -> Promise<ServiceResult<T>>`：
 *  - 成功 resolve 成功信封；
 *  - 权限/身份失败：`inTx !== true` resolve 失败信封；`inTx === true` 抛 `DomainError(status, bizCode, data)`（事务内复检）；
 *  - 失败 `data` 统一 `{ reason: AccessReason|null, conflictRole: 'ANNOTATOR'|null }`（401/404 为 null）；
 *  - `stage`/`action` 非法枚举属编程错误 → `TypeError`（不走 422）。
 *
 * kernel 只读 `users`（`SELECT id, roles, status, can_export FROM users WHERE id = ? LIMIT 1`），
 * 不直读 tasks/task_documents/task_document_members（一律经 TaskAccessPort）。
 */

const { DomainError, ServiceResult } = require('../http/errors');
const { getCurrentTraceId } = require('../http/handlers');
const { ACCESS_ACTIONS, ACCESS_REASONS } = require('./taskAccessPort');

const ADJUDICATE_ACTIONS = Object.freeze(['OPEN', 'SAVE_DRAFT', 'SUBMIT', 'REVISE_PROPOSITION_SET']);
const ANNOTATE_ACTIONS = Object.freeze(['ANNOTATE', 'OPEN', 'SAVE_DRAFT', 'SUBMIT']);
const MEMBER_ACTIONS = Object.freeze(['VIEW']);
const STAGES = Object.freeze(['PROPOSITION', 'RELATION']);

const USERS_SQL = 'SELECT id, roles, status, can_export FROM users WHERE id = ? LIMIT 1';

/** 归一化 mysql2 query 返回（`[rows, fields]` 或纯 rows） */
function normalizeRows(raw) {
  if (Array.isArray(raw)) {
    if (raw.length === 0) return [];
    if (Array.isArray(raw[0])) return raw[0];
    return raw;
  }
  return [];
}

/** roles 兼容 JSON 数组或 JSON 字符串；解析失败按 [] */
function parseRoles(value) {
  if (Array.isArray(value)) return value.filter((r) => typeof r === 'string');
  if (typeof value === 'string' && value !== '') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.filter((r) => typeof r === 'string') : [];
    } catch (err) {
      return [];
    }
  }
  return [];
}

/**
 * 校验枚举入参（非法 → TypeError）。
 * @param {any} value
 * @param {ReadonlyArray<string>} allowed
 * @param {string} field
 */
function assertEnum(value, allowed, field) {
  if (!allowed.includes(value)) {
    throw new TypeError(`${field} must be one of [${allowed.join(', ')}], got ${String(value)}`);
  }
}

/**
 * @param {{ pool: { query: Function }, taskAccessPort: { resolveTaskDocumentId: Function, check: Function } }} deps
 */
function createPermissionService(deps) {
  const { pool, taskAccessPort } = deps || {};
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('createPermissionService({ pool, taskAccessPort }) requires a pool with query()');
  }
  if (!taskAccessPort || typeof taskAccessPort !== 'object') {
    throw new TypeError('createPermissionService({ pool, taskAccessPort }) requires a taskAccessPort object');
  }

  const traceIdOf = () => {
    const tid = getCurrentTraceId();
    return typeof tid === 'string' ? tid : '';
  };

  /**
   * 构造本次调用的结果出口（统一 inTx 策略）。
   * @param {boolean|undefined} inTx
   */
  function outcomeFor(inTx) {
    const inTxMode = inTx === true;
    return {
      ok(data) {
        return ServiceResult.ok(data, traceIdOf());
      },
      fail(status, bizCode, data = null) {
        if (inTxMode) throw new DomainError(status, bizCode, data === undefined ? null : data);
        return ServiceResult.fail(status, bizCode, '', data === undefined ? null : data, traceIdOf());
      },
    };
  }

  /**
   * 读 users（只读表）；返回 `{ user }` 或 `{ failure }`（401）。
   * @param {number} userId
   */
  async function loadActiveUser(userId) {
    const rows = normalizeRows(await pool.query(USERS_SQL, [userId]));
    const row = rows[0];
    if (!row) return { failure: { status: 401, bizCode: 'AUTH_REQUIRED', data: null } };
    if (Number(row.status) !== 1) return { failure: { status: 401, bizCode: 'ACCOUNT_DISABLED', data: null } };
    return {
      user: {
        id: row.id,
        roles: parseRoles(row.roles),
        status: Number(row.status),
        canExport: Number(row.can_export) === 1,
      },
    };
  }

  /**
   * 经端口解析 task_documents.id（无对应 → 404）。
   * @param {{ userId: number, taskId: number, documentId: number }} input
   * @param {any} outcome
   */
  async function resolveTaskDocument(input, outcome) {
    if (typeof taskAccessPort.resolveTaskDocumentId !== 'function') {
      throw new TypeError('taskAccessPort.resolveTaskDocumentId is required');
    }
    const taskDocumentId = await taskAccessPort.resolveTaskDocumentId(input.taskId, input.documentId);
    if (taskDocumentId === null || taskDocumentId === undefined) {
      return { failure: outcome.fail(404, 'NOT_FOUND_TASK_DOCUMENT', null) };
    }
    return { taskDocumentId };
  }

  /**
   * 经端口做数据级判定。
   * @param {number} userId
   * @param {number} taskDocumentId
   * @param {string} action
   */
  async function checkAccess(userId, taskDocumentId, action) {
    if (typeof taskAccessPort.check !== 'function') {
      throw new TypeError('taskAccessPort.check is required');
    }
    const decision = await taskAccessPort.check(userId, taskDocumentId, action);
    return decision && typeof decision === 'object' ? decision : { allowed: false, reason: null, conflictRole: null };
  }

  /** 构造失败 data：`{ reason, conflictRole }` */
  const conflictData = (reason, conflictRole = null) => ({ reason: reason === undefined ? null : reason, conflictRole });

  /**
   * 1. 裁定人权限（`stage`/`action` 冻结；`action` 缺省 `'OPEN'`）。
   * 判定顺序：读 users（401）→ resolveTaskDocumentId（404）→ check → reason 映射 → users.roles 含 'adjudicator'。
   */
  async function assertCanAdjudicate(input) {
    const { userId, taskId, documentId, stage } = input || {};
    const action = input && input.action !== undefined && input.action !== null ? input.action : 'OPEN';
    assertEnum(stage, STAGES, 'stage');
    assertEnum(action, ADJUDICATE_ACTIONS, 'action');
    const outcome = outcomeFor(input && input.inTx);

    const { user, failure } = await loadActiveUser(userId);
    if (failure) return outcome.fail(failure.status, failure.bizCode, failure.data);

    const resolved = await resolveTaskDocument({ userId, taskId, documentId }, outcome);
    if (resolved.failure !== undefined) return resolved.failure;

    const decision = await checkAccess(userId, resolved.taskDocumentId, action);
    if (!decision.allowed) {
      const reason = decision.reason === undefined ? null : decision.reason;
      if (reason === 'NOT_MEMBER') return outcome.fail(403, 'FORBIDDEN_NOT_MEMBER', conflictData('NOT_MEMBER'));
      if (reason === 'INDEPENDENCE') {
        return outcome.fail(403, 'FORBIDDEN_INDEPENDENCE', conflictData('INDEPENDENCE', decision.conflictRole || 'ANNOTATOR'));
      }
      if (reason === 'NOT_ADJUDICATOR') return outcome.fail(403, 'FORBIDDEN_NOT_ADJUDICATOR', conflictData('NOT_ADJUDICATOR'));
      // 其他/缺失 → 兜底
      return outcome.fail(403, 'FORBIDDEN_NOT_ADJUDICATOR', conflictData(reason === null ? 'NOT_ADJUDICATOR' : reason));
    }

    if (!user.roles.includes('adjudicator')) {
      return outcome.fail(403, 'FORBIDDEN_NOT_ADJUDICATOR', conflictData('NOT_ADJUDICATOR'));
    }

    return outcome.ok({
      userId,
      taskId,
      documentId,
      taskDocumentId: resolved.taskDocumentId,
      role: 'ADJUDICATOR',
      docState: decision.docState,
      docVersion: decision.docVersion,
      taskStatus: decision.taskStatus === undefined ? null : decision.taskStatus,
      roundNo: decision.roundNo,
    });
  }

  /**
   * 2. 标注人权限（`action` 缺省 `'ANNOTATE'`）。
   */
  async function assertCanAnnotate(input) {
    const { userId, taskId, documentId } = input || {};
    const action = input && input.action !== undefined && input.action !== null ? input.action : 'ANNOTATE';
    assertEnum(action, ANNOTATE_ACTIONS, 'action');
    const outcome = outcomeFor(input && input.inTx);

    const { user, failure } = await loadActiveUser(userId);
    if (failure) return outcome.fail(failure.status, failure.bizCode, failure.data);

    const resolved = await resolveTaskDocument({ userId, taskId, documentId }, outcome);
    if (resolved.failure !== undefined) return resolved.failure;

    const decision = await checkAccess(userId, resolved.taskDocumentId, action);
    if (!decision.allowed) {
      const reason = decision.reason === undefined ? null : decision.reason;
      if (reason === 'NOT_MEMBER') return outcome.fail(403, 'FORBIDDEN_NOT_MEMBER', conflictData('NOT_MEMBER'));
      if (reason === 'INDEPENDENCE') {
        return outcome.fail(403, 'FORBIDDEN_INDEPENDENCE', conflictData('INDEPENDENCE', decision.conflictRole || 'ANNOTATOR'));
      }
      if (reason === 'NOT_ANNOTATOR') return outcome.fail(403, 'FORBIDDEN_NOT_ANNOTATOR', conflictData('NOT_ANNOTATOR'));
      return outcome.fail(403, 'FORBIDDEN_NOT_ANNOTATOR', conflictData(reason === null ? 'NOT_ANNOTATOR' : reason));
    }

    if (!user.roles.includes('annotator')) {
      return outcome.fail(403, 'FORBIDDEN_NOT_ANNOTATOR', conflictData('NOT_ANNOTATOR'));
    }

    return outcome.ok({
      userId,
      taskId,
      documentId,
      taskDocumentId: resolved.taskDocumentId,
      role: 'ANNOTATOR',
      docState: decision.docState,
      docVersion: decision.docVersion,
      taskStatus: decision.taskStatus === undefined ? null : decision.taskStatus,
      roundNo: decision.roundNo,
    });
  }

  /**
   * 3. 文书成员（任意成员，`action` 固定 `'VIEW'`）。
   */
  async function assertTaskMember(input) {
    const { userId, taskId, documentId } = input || {};
    const action = input && input.action !== undefined && input.action !== null ? input.action : 'VIEW';
    assertEnum(action, MEMBER_ACTIONS, 'action');
    const outcome = outcomeFor(input && input.inTx);

    const { failure } = await loadActiveUser(userId);
    if (failure) return outcome.fail(failure.status, failure.bizCode, failure.data);

    const resolved = await resolveTaskDocument({ userId, taskId, documentId }, outcome);
    if (resolved.failure !== undefined) return resolved.failure;

    const decision = await checkAccess(userId, resolved.taskDocumentId, action);
    if (!decision.allowed) {
      const reason = decision.reason === undefined || decision.reason === null ? 'NOT_MEMBER' : decision.reason;
      return outcome.fail(403, 'FORBIDDEN_NOT_MEMBER', conflictData(reason, decision.conflictRole || null));
    }

    return outcome.ok({
      userId,
      taskId,
      documentId,
      taskDocumentId: resolved.taskDocumentId,
      docState: decision.docState,
      docVersion: decision.docVersion,
      taskStatus: decision.taskStatus === undefined ? null : decision.taskStatus,
      roundNo: decision.roundNo,
    });
  }

  /**
   * 4. 任务管理（账号级：roles 含 creator 或 admin）。
   */
  async function assertCanManageTask(input) {
    const { userId, taskId } = input || {};
    const outcome = outcomeFor(input && input.inTx);

    const { user, failure } = await loadActiveUser(userId);
    if (failure) return outcome.fail(failure.status, failure.bizCode, failure.data);

    if (!user.roles.includes('creator') && !user.roles.includes('admin')) {
      return outcome.fail(403, 'FORBIDDEN_NOT_CREATOR', conflictData('NOT_CREATOR'));
    }
    return outcome.ok({ userId, taskId });
  }

  /**
   * 5. 创建任务（账号级：roles 含 creator 或 admin）。
   */
  async function assertCanCreateTask(input) {
    const { userId } = input || {};
    const outcome = outcomeFor(input && input.inTx);

    const { user, failure } = await loadActiveUser(userId);
    if (failure) return outcome.fail(failure.status, failure.bizCode, failure.data);

    if (!user.roles.includes('creator') && !user.roles.includes('admin')) {
      return outcome.fail(403, 'FORBIDDEN_NOT_CREATOR', conflictData('NOT_CREATOR'));
    }
    return outcome.ok({ userId });
  }

  /**
   * 6. 导出（账号级：can_export===1 或 roles 含 creator；admin 无额外豁免）。
   */
  async function assertCanExport(input) {
    const { userId, taskId } = input || {};
    const outcome = outcomeFor(input && input.inTx);

    const { user, failure } = await loadActiveUser(userId);
    if (failure) return outcome.fail(failure.status, failure.bizCode, failure.data);

    if (!(user.canExport === true || user.roles.includes('creator'))) {
      return outcome.fail(403, 'FORBIDDEN_CANNOT_EXPORT', conflictData('NOT_CREATOR'));
    }
    return outcome.ok({ userId, taskId });
  }

  /**
   * 7. 指南管理（账号级：仅 roles 含 admin）。
   */
  async function assertGuideAdmin(input) {
    const { userId } = input || {};
    const outcome = outcomeFor(input && input.inTx);

    const { user, failure } = await loadActiveUser(userId);
    if (failure) return outcome.fail(failure.status, failure.bizCode, failure.data);

    if (!user.roles.includes('admin')) {
      return outcome.fail(403, 'FORBIDDEN_NOT_GUIDE_ADMIN', { reason: null, conflictRole: null });
    }
    return outcome.ok({ userId });
  }

  return {
    assertCanAdjudicate,
    assertCanAnnotate,
    assertTaskMember,
    assertCanManageTask,
    assertCanCreateTask,
    assertCanExport,
    assertGuideAdmin,
  };
}

module.exports = {
  createPermissionService,
  ACCESS_ACTIONS,
  ACCESS_REASONS,
  ADJUDICATE_ACTIONS,
  ANNOTATE_ACTIONS,
  MEMBER_ACTIONS,
  STAGES,
  USERS_SQL,
};
