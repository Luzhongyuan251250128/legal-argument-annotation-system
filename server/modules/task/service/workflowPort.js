'use strict';

/**
 * WorkflowPort —— tasks.status / task_documents.doc_state 的**唯一写入口**（ADR-04、spec §3.2）。
 *
 * 覆盖 15 个冻结 DocEvent（设计表 5-2）与任务 9 态/文书 11 态投影（表 5-1 最落后阶段规则）：
 *   E01 TASK_SUBMITTED、E02 PROPOSITION_DRAFT_SAVED、E03 PROPOSITION_FINALIZED、
 *   E04 PROPOSITION_ADJUDICATION_OPENED、E05 PROPOSITION_FINALIZE_REOPENED、
 *   E06 PROPOSITION_FINALIZE_RELOCKED、E07 PROPOSITION_ADJUDICATION_SUBMITTED、
 *   E08 PROPOSITION_SET_REVISED、E09 RELATION_ANNOTATION_STARTED、E10 RELATION_VERSION_SUBMITTED、
 *   E11 RELATION_ADJUDICATION_OPENED、E12 RELATION_ADJUDICATION_SUBMITTED、E13 TASK_EXPORTED、
 *   E14 TASK_TERMINATED、E15 RELATION_DRAFT_SAVED。
 *
 * 分层：本文件只做编排与守卫，SQL 全部在 `repo/workflowRepo.js`（状态列）与
 * `repo/index.js` / `repo/taskGuardRepo.js`（读取与守卫统计）。
 * 文件名遵循 `server/modules/task 下的 workflow*.js 文件` 约定（eslint 静态规则豁免位）。
 */

/** 15 个冻结 DocEvent（顺序即设计表 5-2 顺序）。 */
const DOC_EVENTS = Object.freeze([
  'TASK_SUBMITTED',
  'PROPOSITION_DRAFT_SAVED',
  'PROPOSITION_FINALIZED',
  'PROPOSITION_ADJUDICATION_OPENED',
  'PROPOSITION_FINALIZE_REOPENED',
  'PROPOSITION_FINALIZE_RELOCKED',
  'PROPOSITION_ADJUDICATION_SUBMITTED',
  'PROPOSITION_SET_REVISED',
  'RELATION_ANNOTATION_STARTED',
  'RELATION_VERSION_SUBMITTED',
  'RELATION_ADJUDICATION_OPENED',
  'RELATION_ADJUDICATION_SUBMITTED',
  'TASK_EXPORTED',
  'TASK_TERMINATED',
  'RELATION_DRAFT_SAVED',
]);

/** 任务 9 态（设计表 5-1）。 */
const TASK_STATUSES = Object.freeze([
  'DRAFT',
  'PENDING_ANNOTATION',
  'ANNOTATING',
  'PENDING_PROPOSITION_ADJUDICATION',
  'RELATION_ANNOTATING',
  'PENDING_RELATION_ADJUDICATION',
  'ADJUDICATED',
  'EXPORTED',
  'TERMINATED',
]);

/** 文书 11 态（设计表 5-1）。 */
const DOC_STATES = Object.freeze([
  'PENDING_ANNOTATION',
  'PROPOSITION_ANNOTATING',
  'PENDING_PROPOSITION_ADJUDICATION',
  'PROPOSITION_ADJUDICATING',
  'PROP_ADJ_SUSPENDED',
  'RELATION_ANNOTATING',
  'PENDING_RELATION_ADJUDICATION',
  'RELATION_ADJUDICATING',
  'ADJUDICATED',
  'EXPORTED',
  'TERMINATED',
]);

/**
 * 文书态 → 任务态唯一映射（表 5-1）。值为 `{rank, taskStatus}`；rank 越小越"落后"。
 * 全部 ADJUDICATED→ADJUDICATED、全部 EXPORTED→EXPORTED 由 rank 比较自然得到。
 */
const DOC_STATE_PROJECTION = Object.freeze({
  PENDING_ANNOTATION: { rank: 0, taskStatus: 'PENDING_ANNOTATION' },
  PROPOSITION_ANNOTATING: { rank: 1, taskStatus: 'ANNOTATING' },
  PENDING_PROPOSITION_ADJUDICATION: { rank: 2, taskStatus: 'PENDING_PROPOSITION_ADJUDICATION' },
  PROPOSITION_ADJUDICATING: { rank: 2, taskStatus: 'PENDING_PROPOSITION_ADJUDICATION' },
  PROP_ADJ_SUSPENDED: { rank: 2, taskStatus: 'PENDING_PROPOSITION_ADJUDICATION' },
  RELATION_ANNOTATING: { rank: 3, taskStatus: 'RELATION_ANNOTATING' },
  PENDING_RELATION_ADJUDICATION: { rank: 4, taskStatus: 'PENDING_RELATION_ADJUDICATION' },
  RELATION_ADJUDICATING: { rank: 4, taskStatus: 'PENDING_RELATION_ADJUDICATION' },
  ADJUDICATED: { rank: 5, taskStatus: 'ADJUDICATED' },
  EXPORTED: { rank: 6, taskStatus: 'EXPORTED' },
  TERMINATED: { rank: 7, taskStatus: 'TERMINATED' },
});

/** 关系裁定阶段及其之后的文书态（迟到版本判定用）。 */
const RELATION_ADJUDICATION_OR_LATER = Object.freeze([
  'PENDING_RELATION_ADJUDICATION',
  'RELATION_ADJUDICATING',
  'ADJUDICATED',
  'EXPORTED',
  'TERMINATED',
]);

/**
 * 任务态投影（表 5-1）：按阶段序取未终止文书中最落后阶段；全部终止 → TERMINATED；
 * 无文书 → 返回 null（保持现状，DRAFT 仅 E01 前存在）。
 *
 * @param {Array<{id:number, docState:string}>} docs
 * @returns {string|null} 任务 9 态之一或 null
 */
function projectTaskStatus(docs) {
  if (!Array.isArray(docs) || docs.length === 0) return null;
  const active = docs.filter((doc) => doc.docState !== 'TERMINATED');
  if (active.length === 0) return 'TERMINATED';
  let best = null;
  for (const doc of active) {
    const projection = DOC_STATE_PROJECTION[doc.docState];
    if (!projection) {
      throw new Error(`Unknown doc_state: ${String(doc.docState)}`);
    }
    if (!best || projection.rank < best.rank) best = projection;
  }
  return best ? best.taskStatus : null;
}

/**
 * 构造 WorkflowPort。
 *
 * @param {object} deps `{ http, taskRepo, taskDocumentRepo, taskMemberRepo, workflowRepo,
 *   taskGuardRepo, guideQueryPort, annotationVersionQuery }`
 *   - `annotationVersionQuery`：由 container 以懒加载方式注入的 annotation 只读查询（依赖倒置；
 *     task 不得直接依赖 annotation 模块），提供 `listLatestVersionStatuses(conn, taskDocumentId,
 *     roundNo, stage)` 与 `listSubmittedVersionIds(conn, taskDocumentId, roundNo, stage)`。
 * @returns {{apply: Function, resetToDraft: Function}}
 */
function createWorkflowPort(deps = {}) {
  const {
    http,
    taskDocumentRepo,
    taskMemberRepo,
    workflowRepo,
    taskGuardRepo,
    guideQueryPort,
    annotationVersionQuery,
  } = deps;
  if (!http) throw new TypeError('createWorkflowPort requires kernel http helpers');
  if (!workflowRepo) throw new TypeError('createWorkflowPort requires workflowRepo');
  if (!taskDocumentRepo) throw new TypeError('createWorkflowPort requires taskDocumentRepo');
  if (!taskMemberRepo) throw new TypeError('createWorkflowPort requires taskMemberRepo');
  const { DomainError } = http;

  /** 非法迁移（409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED）。 */
  const illegalTransition = (detail) =>
    new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', detail || null);

  /** 关系裁定阶段迟到版本（409 CONFLICT_STATE_NOT_RELATION_ADJUDICATING）。 */
  const lateRelationVersion = () =>
    new DomainError(409, 'CONFLICT_STATE_NOT_RELATION_ADJUDICATING', { docState: null });

  /**
   * 全部标注人最新版本是否已达目标状态（单版本视为已齐，BR-45/BR-49）。
   * @param {object} conn
   * @param {object} doc 文书行（含 id / currentRound）
   * @param {'PROPOSITION'|'RELATION'} stage
   * @param {string[]} targetStatuses
   * @returns {Promise<boolean>}
   */
  async function allAnnotatorsReached(conn, doc, stage, targetStatuses) {
    const members = await taskMemberRepo.listMembers(conn, doc.id);
    const annotatorIds = members.filter((m) => m.memberRole === 'ANNOTATOR').map((m) => m.userId);
    if (annotatorIds.length === 0) return false;
    if (!annotationVersionQuery) return false;
    const latest = await annotationVersionQuery.listLatestVersionStatuses(
      conn,
      doc.id,
      doc.currentRound,
      stage,
    );
    const byAnnotator = new Map();
    for (const row of latest || []) {
      byAnnotator.set(Number(row.annotatorId), row.status);
    }
    return annotatorIds.every((userId) => targetStatuses.includes(byAnnotator.get(Number(userId))));
  }

  /** 任务态投影写入（仅在变化时写）。 */
  async function rollupTaskStatus(tx, taskId) {
    const docs = await workflowRepo.listDocStatesByTask(tx, taskId);
    const projected = projectTaskStatus(docs);
    const current = await workflowRepo.findTaskStatus(tx, taskId);
    if (!projected) return current;
    if (current !== projected) {
      await workflowRepo.writeTaskStatus(tx, taskId, projected);
    }
    return projected;
  }

  /**
   * E01 守卫：DRAFT；≥1 文书；每文书 ≥1 ANNOTATOR 且恰 1 ADJUDICATOR；无兼任；指南 PUBLISHED。
   * @param {object} tx
   * @param {object} task 任务行（已锁）
   */
  async function guardTaskSubmitted(tx, task) {
    if (task.status !== 'DRAFT') {
      throw illegalTransition({ status: task.status, requiredStatus: 'DRAFT' });
    }
    const docs = await taskDocumentRepo.listByTask(tx, task.id);
    if (docs.length === 0) {
      throw illegalTransition({ detail: '任务至少需要 1 份文书' });
    }
    if (guideQueryPort) {
      const guideline = await guideQueryPort.getVersionWithTypes(tx, task.guidelineVersionId);
      if (!guideline || guideline.status !== 'PUBLISHED') {
        throw illegalTransition({
          guidelineVersionId: task.guidelineVersionId,
          guidelineStatus: guideline ? guideline.status : null,
        });
      }
    }
    const members = await taskMemberRepo.listMembersByTask(tx, task.id);
    const byDoc = new Map();
    for (const member of members) {
      if (!byDoc.has(member.taskDocumentId)) byDoc.set(member.taskDocumentId, []);
      byDoc.get(member.taskDocumentId).push(member);
    }
    const issues = [];
    for (const doc of docs) {
      const docMembers = byDoc.get(doc.id) || [];
      const annotators = docMembers.filter((m) => m.memberRole === 'ANNOTATOR');
      const adjudicators = docMembers.filter((m) => m.memberRole === 'ADJUDICATOR');
      if (annotators.length === 0) {
        issues.push({
          bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
          field: 'annotatorIds',
          detail: `文书 ${doc.id} 至少需要 1 名标注人`,
        });
      }
      if (adjudicators.length !== 1) {
        issues.push({
          bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
          field: 'adjudicatorId',
          detail: `文书 ${doc.id} 必须恰有 1 名裁定人`,
        });
      }
      // 无兼任（脏数据：同一 userId 双角色）
      const annotatorIds = new Set(annotators.map((m) => m.userId));
      for (const adjudicator of adjudicators) {
        if (annotatorIds.has(adjudicator.userId)) {
          throw new DomainError(403, 'FORBIDDEN_INDEPENDENCE', {
            userId: adjudicator.userId,
            conflictRole: 'ANNOTATOR',
          });
        }
      }
    }
    if (issues.length > 0) {
      throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', { issues });
    }
  }

  /**
   * E14 / reset 守卫：任务态 ∈ {DRAFT, PENDING_ANNOTATION}，且无 FROZEN/SUBMITTED 版本、
   * 无裁定行、无导出/快照数据。
   * @param {object} conn
   * @param {object} task 任务行
   */
  async function guardTerminableOrResettable(conn, task) {
    if (task.status !== 'DRAFT' && task.status !== 'PENDING_ANNOTATION') {
      throw illegalTransition({ status: task.status, allowedStatuses: ['DRAFT', 'PENDING_ANNOTATION'] });
    }
    if (!taskGuardRepo) return;
    const versionCount = await taskGuardRepo.countFrozenOrSubmittedVersions(conn, task.id);
    if (versionCount > 0) {
      throw illegalTransition({ detail: '存在 FROZEN/SUBMITTED 标注版本，不可终止/重置', versionCount });
    }
    const adjudicationCount = await taskGuardRepo.countAdjudications(conn, task.id);
    if (adjudicationCount > 0) {
      throw illegalTransition({ detail: '存在裁定数据，不可终止/重置', adjudicationCount });
    }
    const exportCount = await taskGuardRepo.countExportData(conn, task.id);
    if (exportCount > 0) {
      throw illegalTransition({ detail: '存在导出/快照数据，不可终止/重置', exportCount });
    }
  }

  return {
    /**
     * 应用一个 DocEvent：校验迁移与守卫 → 写 doc_state → 同事务 rollupStatus 写任务投影。
     *
     * @param {object} tx 调用方事务连接
     * @param {number} taskDocumentId
     * @param {string} event DocEvent（15 个之一）
     * @param {number} actor 操作人 userId
     * @param {{setId?:number}} [payload] E07/E08 切活动唯一命题集指针用
     * @returns {Promise<{taskDocumentId:number, docStatus:string, taskStatus:string, docVersion:number}>}
     */
    async apply(tx, taskDocumentId, event, actor, payload) {
      if (!DOC_EVENTS.includes(event)) {
        throw new Error(`Unknown DocEvent: ${String(event)}`);
      }
      const doc = await workflowRepo.lockTaskDocumentById(tx, taskDocumentId);
      if (!doc) {
        throw new DomainError(404, 'NOT_FOUND_TASK_DOCUMENT', null);
      }

      const task = await workflowRepo.lockTaskById(tx, doc.taskId);
      if (!task) {
        throw new DomainError(404, 'NOT_FOUND_TASK', null);
      }

      let toState = doc.docState;
      const pointerPatch = {};

      switch (event) {
        case 'TASK_SUBMITTED': {
          await guardTaskSubmitted(tx, task);
          // 草稿 → 待标注：文书态保持 PENDING_ANNOTATION（建行时默认值），任务投影由 rollup 完成
          toState = 'PENDING_ANNOTATION';
          break;
        }
        case 'PROPOSITION_DRAFT_SAVED': {
          if (doc.docState === 'PENDING_ANNOTATION') toState = 'PROPOSITION_ANNOTATING';
          else if (doc.docState !== 'PROPOSITION_ANNOTATING') {
            throw illegalTransition({ docState: doc.docState, event });
          }
          break;
        }
        case 'PROPOSITION_FINALIZED': {
          if (doc.docState === 'PROPOSITION_ANNOTATING') {
            const allFrozen = await allAnnotatorsReached(tx, doc, 'PROPOSITION', ['FROZEN']);
            toState = allFrozen ? 'PENDING_PROPOSITION_ADJUDICATION' : 'PROPOSITION_ANNOTATING';
          } else if (doc.docState !== 'PENDING_PROPOSITION_ADJUDICATION') {
            throw illegalTransition({ docState: doc.docState, event });
          }
          break;
        }
        case 'PROPOSITION_ADJUDICATION_OPENED': {
          if (doc.docState === 'PENDING_PROPOSITION_ADJUDICATION') toState = 'PROPOSITION_ADJUDICATING';
          else if (doc.docState !== 'PROPOSITION_ADJUDICATING') {
            throw illegalTransition({ docState: doc.docState, event });
          }
          break;
        }
        case 'PROPOSITION_FINALIZE_REOPENED': {
          if (doc.docState !== 'PROPOSITION_ADJUDICATING') {
            throw illegalTransition({ docState: doc.docState, event });
          }
          toState = 'PROP_ADJ_SUSPENDED';
          break;
        }
        case 'PROPOSITION_FINALIZE_RELOCKED': {
          if (doc.docState !== 'PROP_ADJ_SUSPENDED') {
            throw illegalTransition({ docState: doc.docState, event });
          }
          const allFrozen = await allAnnotatorsReached(tx, doc, 'PROPOSITION', ['FROZEN']);
          toState = allFrozen ? 'PENDING_PROPOSITION_ADJUDICATION' : 'PROP_ADJ_SUSPENDED';
          break;
        }
        case 'PROPOSITION_ADJUDICATION_SUBMITTED': {
          if (doc.docState !== 'PROPOSITION_ADJUDICATING') {
            throw illegalTransition({ docState: doc.docState, event });
          }
          toState = 'RELATION_ANNOTATING';
          if (payload && payload.setId !== undefined && payload.setId !== null) {
            pointerPatch.activeUniquePropSetId = Number(payload.setId);
          }
          break;
        }
        case 'PROPOSITION_SET_REVISED': {
          if (doc.docState !== 'RELATION_ADJUDICATING') {
            throw illegalTransition({ docState: doc.docState, event });
          }
          if (payload && payload.setId !== undefined && payload.setId !== null) {
            pointerPatch.activeUniquePropSetId = Number(payload.setId);
          }
          break;
        }
        case 'RELATION_ANNOTATION_STARTED': {
          if (doc.docState !== 'RELATION_ANNOTATING') {
            if (RELATION_ADJUDICATION_OR_LATER.includes(doc.docState)) throw lateRelationVersion();
            throw illegalTransition({ docState: doc.docState, event });
          }
          break;
        }
        case 'RELATION_VERSION_SUBMITTED': {
          if (doc.docState !== 'RELATION_ANNOTATING') {
            if (RELATION_ADJUDICATION_OR_LATER.includes(doc.docState)) throw lateRelationVersion();
            throw illegalTransition({ docState: doc.docState, event });
          }
          const allSubmitted = await allAnnotatorsReached(tx, doc, 'RELATION', ['SUBMITTED']);
          toState = allSubmitted ? 'PENDING_RELATION_ADJUDICATION' : 'RELATION_ANNOTATING';
          break;
        }
        case 'RELATION_DRAFT_SAVED': {
          if (doc.docState !== 'RELATION_ANNOTATING') {
            if (RELATION_ADJUDICATION_OR_LATER.includes(doc.docState)) throw lateRelationVersion();
            throw illegalTransition({ docState: doc.docState, event });
          }
          break;
        }
        case 'RELATION_ADJUDICATION_OPENED': {
          if (doc.docState === 'PENDING_RELATION_ADJUDICATION') toState = 'RELATION_ADJUDICATING';
          else if (doc.docState !== 'RELATION_ADJUDICATING') {
            throw illegalTransition({ docState: doc.docState, event });
          }
          break;
        }
        case 'RELATION_ADJUDICATION_SUBMITTED': {
          if (doc.docState !== 'RELATION_ADJUDICATING') {
            throw illegalTransition({ docState: doc.docState, event });
          }
          toState = 'ADJUDICATED';
          break;
        }
        case 'TASK_EXPORTED': {
          if (doc.docState !== 'ADJUDICATED') {
            throw illegalTransition({ docState: doc.docState, event });
          }
          toState = 'EXPORTED';
          break;
        }
        case 'TASK_TERMINATED': {
          await guardTerminableOrResettable(tx, task);
          toState = 'TERMINATED';
          break;
        }
        default:
          throw new Error(`Unhandled DocEvent: ${String(event)}`);
      }

      let docVersion = doc.version;
      if (toState !== doc.docState || Object.keys(pointerPatch).length > 0) {
        const affected = await workflowRepo.writeDocState(
          tx,
          doc.id,
          doc.version,
          toState,
          pointerPatch,
        );
        if (affected === 0) {
          throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
            expected: doc.version,
            current: null,
            field: 'docVersion',
          });
        }
        docVersion = doc.version + 1;
      }

      // 无文书任务（DRAFT 直接终止）：由 WorkflowPort 直接写任务态
      const taskStatus = await rollupTaskStatus(tx, doc.taskId);
      void actor;

      return {
        taskDocumentId: doc.id,
        docStatus: toState,
        taskStatus,
        docVersion,
      };
    },

    /**
     * 任务回退为 DRAFT（**仅** POST /tasks/:taskId/reset 使用；不新增 DocEvent，B5/G-09）。
     * 守卫：任务态 ∈ {DRAFT, PENDING_ANNOTATION} 且无 FROZEN/SUBMITTED 版本、无裁定行、无导出/快照数据。
     *
     * @param {object} tx
     * @param {number} taskId
     * @param {number} actor
     * @returns {Promise<{taskId:number, taskStatus:'DRAFT'}>}
     */
    async resetToDraft(tx, taskId, actor) {
      const task = await workflowRepo.lockTaskById(tx, taskId);
      if (!task) {
        throw new DomainError(404, 'NOT_FOUND_TASK', null);
      }
      await guardTerminableOrResettable(tx, task);
      if (task.status !== 'DRAFT') {
        await workflowRepo.resetTaskStatusToDraft(tx, taskId);
      }
      void actor;
      return { taskId, taskStatus: 'DRAFT' };
    },

    /** 供 task 服务复用的守卫（terminate 用；语义与 E14 一致）。 */
    async guardTerminable(tx, taskId) {
      const task = await workflowRepo.lockTaskById(tx, taskId);
      if (!task) {
        throw new DomainError(404, 'NOT_FOUND_TASK', null);
      }
      await guardTerminableOrResettable(tx, task);
      return task;
    },

    /**
     * E14 的无文书分支：DRAFT 任务没有任何 `task_documents` 行时，直接写 `tasks.status='TERMINATED'`
     * （spec §2.2(a)：「DRAFT 无文书任务由 WorkflowPort 直接写 tasks.status='TERMINATED'」）。
     * 仍属状态唯一写入口，SQL 落在 `repo/workflowRepo.js`。
     *
     * @param {object} tx
     * @param {number} taskId
     * @param {number} actor
     * @returns {Promise<{taskId:number, taskStatus:'TERMINATED'}>}
     */
    async terminateWithoutDocuments(tx, taskId, actor) {
      const task = await workflowRepo.lockTaskById(tx, taskId);
      if (!task) {
        throw new DomainError(404, 'NOT_FOUND_TASK', null);
      }
      await guardTerminableOrResettable(tx, task);
      await workflowRepo.writeTaskStatus(tx, taskId, 'TERMINATED');
      void actor;
      return { taskId, taskStatus: 'TERMINATED' };
    },
  };
}

module.exports = {
  createWorkflowPort,
  DOC_EVENTS,
  TASK_STATUSES,
  DOC_STATES,
  DOC_STATE_PROJECTION,
  projectTaskStatus,
};
