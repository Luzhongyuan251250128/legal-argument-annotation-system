'use strict';

/**
 * adjudication 模块应用服务层。
 *
 * 包含三组对象（设计表 5-3 / 6-3、spec §1.1）：
 * 1. AdjudicationService：命题裁定（workspace / draft / submit / reopen-personal-finalization）与
 *    关系裁定（workspace / draft / submit / proposition-revisions / diagram）共 9 方法；
 * 2. ExpertReferralService：专家争议登记 / 回填 / 撤回（专家不是系统角色、无账号）；
 * 3. PendingBlockChecker：阻断集合聚合（PENDING_RELABEL / PENDING_TIE / PENDING_EXPERT）。
 *
 * 分层约束（ADR-02 / ADR-05 / ADR-07 / spec §1.2）：
 * - 不写 SQL（SQL 只在 repo）；不直连 annotation 结果集表，结果集写入只调 `annotationResultPort`
 *    六方法并只用调用方 tx；
 * - 状态迁移只经 task 模块 `WorkflowPort.apply`（E04/E05/E06/E07/E08/E11/E12）；
 * - 规则不复制：条目校验复用 `server/domain/proposition`；关系结构用
 *   `RelationValidator.validate(stage:'F4', mode:'SUBMIT')`；图示/角色用
 *   `DiagramConsistencyChecker.check(stage:'F4')`；
 * - 422 校验失败 `data` 形状（spec §2.4）：条目类 `{issues: ValidationIssue[]}`（顶层
 *   `bizCode = issues[0].bizCode`）；关系结构类 `ValidationReport`；图示类 `DiagramCheckReport`；
 * - 审计（spec §3.6）：成功同事务 `auditService.record(tx, event)`；失败/拒绝
 *   `recordDeniedOutsideTx(pool, event)`；401/403 → ACCESS_DENIED / access.denied / DENIED；
 *   409 CONFLICT_PENDING_ITEMS → REJECTED；其余 409 → DENIED；422/500 → FAILED。
 */

const { normalizeOperator, toIso, auditAccessDenied, auditBusinessFailure } = require('../../shared/audit');

const PROPOSITION_ITEM_ACTIONS = Object.freeze(['ADOPT', 'RELABEL', 'MERGE', 'NEW', 'REJECT', 'AUTO_PASS']);
const RELATION_ITEM_ACTIONS = Object.freeze([
  'ADOPT',
  'NEW',
  'MERGE',
  'REJECT',
  'AUTO_PASS',
  'RESOLVE_RELABEL',
  'EXPERT_REF',
  'EXPERT_RESOLVED',
]);

/** 命题裁定可读/可写文书态。 */
const PROPOSITION_ADJ_STATES = Object.freeze([
  'PENDING_PROPOSITION_ADJUDICATION',
  'PROPOSITION_ADJUDICATING',
  'PROP_ADJ_SUSPENDED',
]);
/** 命题裁定可编辑文书态。 */
const PROPOSITION_ADJ_EDITABLE_STATES = Object.freeze([
  'PENDING_PROPOSITION_ADJUDICATION',
  'PROPOSITION_ADJUDICATING',
]);
/** 关系裁定可读文书态（已裁定/已导出仍可读）。 */
const RELATION_ADJ_STATES = Object.freeze([
  'PENDING_RELATION_ADJUDICATION',
  'RELATION_ADJUDICATING',
  'ADJUDICATED',
  'EXPORTED',
]);
/** 关系裁定可编辑文书态。 */
const RELATION_ADJ_EDITABLE_STATES = Object.freeze(['PENDING_RELATION_ADJUDICATION', 'RELATION_ADJUDICATING']);

const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';

/** 命题行 → DTO。 */
function toPropositionDTO(row) {
  return {
    id: Number(row.id),
    propCode: row.propCode,
    text: row.text,
    start: row.start,
    end: row.end,
    primaryTypeId: row.primaryTypeId === undefined ? null : row.primaryTypeId,
    secondaryTypeId: row.secondaryTypeId === undefined ? null : row.secondaryTypeId,
    primaryCode: row.primaryCode === undefined ? null : row.primaryCode,
    secondaryCode: row.secondaryCode === undefined ? null : row.secondaryCode,
    sortOrder: row.sortOrder === undefined ? 0 : row.sortOrder,
  };
}

/** 关系行 → DTO。 */
function toRelationDTO(row) {
  return {
    id: Number(row.id),
    relCode: row.relCode,
    typeCode: row.typeCode,
    relationTypeId: Number(row.relationTypeId),
    status: row.status,
    dedupKey: row.dedupKey,
    endpoints: (row.endpoints || []).map((ep) => ({
      ordinal: Number(ep.ordinal),
      endpointRole: ep.endpointRole,
      endpointType: ep.endpointType,
      propositionId: ep.propositionId === undefined ? null : ep.propositionId,
      childRelationId: ep.childRelationId === undefined ? null : ep.childRelationId,
    })),
  };
}

/* ==========================================================================
 * 1. AdjudicationService
 * ========================================================================== */

/**
 * 构造 AdjudicationService。
 *
 * @param {object} deps `{ pool, http, txKernel, permissionService, auditService, snapshotService,
 *   taskDocumentQueryPort, workflowPort, guideQueryPort, annotationQueryPort, annotationReadPort,
 *   annotationResultPort, adjudicationRepo, adjudicationItemRepo, expertReferralRepo,
 *   pendingBlockChecker, domain }`
 */
function createAdjudicationService(deps = {}) {
  const {
    pool,
    http,
    txKernel,
    permissionService,
    auditService,
    snapshotService,
    taskDocumentQueryPort,
    workflowPort,
    guideQueryPort,
    annotationQueryPort,
    annotationReadPort,
    annotationResultPort,
    adjudicationRepo,
    adjudicationItemRepo,
    expertReferralRepo,
    pendingBlockChecker,
    domain,
  } = deps;
  if (!http) throw new TypeError('createAdjudicationService requires kernel http helpers');
  if (!adjudicationRepo || !adjudicationItemRepo) {
    throw new TypeError('createAdjudicationService requires adjudication repos');
  }
  const { ServiceResult, DomainError } = http;

  /* ------------------------------ 审计与错误 ------------------------------ */

  async function deniedFromPrecheck(pre, op, ctx = {}) {
    if (pre.httpStatus === 403 || pre.httpStatus === 401) {
      await auditAccessDenied(auditService, pool, {
        operatorId: op.userId,
        taskId: ctx.taskId === undefined ? null : ctx.taskId,
        taskDocumentId: ctx.taskDocumentId === undefined ? null : ctx.taskDocumentId,
        entityType: ctx.entityType || 'task_document',
        entityId: ctx.entityId === undefined ? null : ctx.entityId,
        traceId: op.traceId,
        ip: op.ip,
        after: { bizCode: pre.bizCode, reason: pre.data && pre.data.reason ? pre.data.reason : null },
      });
    }
    return ServiceResult.fail(pre.httpStatus, pre.bizCode, pre.message, pre.data, op.traceId);
  }

  /**
   * 业务失败外置审计 + 失败信封。
   * 409 CONFLICT_PENDING_ITEMS → REJECTED；其它 409 → DENIED；422/500 → FAILED。
   */
  async function failWithAudit(err, op, ctx = {}) {
    if (!(err instanceof DomainError)) throw err;
    if (ctx.eventType) {
      const result =
        err.bizCode === 'CONFLICT_PENDING_ITEMS' ? 'REJECTED' : err.status === 409 ? 'DENIED' : 'FAILED';
      // spec §3.6：`POST …/relation-adjudication/submit` 失败统一 action=`relation.adjudication.rejected`
      // （409 pending → REJECTED；其它 409 → DENIED；422/500 → FAILED）；401/403 由 deniedFromPrecheck 走 ACCESS_DENIED。
      const action = ctx.rejectedAction ? ctx.rejectedAction : ctx.action || 'access.denied';
      await auditBusinessFailure(auditService, pool, {
        status: err.status,
        eventType: ctx.eventType,
        action,
        operatorId: op.userId,
        operatorRole: 'adjudicator',
        taskId: ctx.taskId === undefined ? null : ctx.taskId,
        taskDocumentId: ctx.taskDocumentId === undefined ? null : ctx.taskDocumentId,
        entityType: 'adjudication',
        entityId: ctx.entityId === undefined ? null : ctx.entityId,
        before: null,
        after: { bizCode: err.bizCode, data: err.data },
        result,
        traceId: op.traceId,
        ip: op.ip,
      });
    }
    return ServiceResult.fail(err.status, err.bizCode, err.message, err.data, op.traceId);
  }

  /* ------------------------------ 公共读取 ------------------------------ */

  async function loadDocContext(conn, taskId, documentId) {
    if (!taskDocumentQueryPort || typeof taskDocumentQueryPort.getDocumentContext !== 'function') {
      throw new Error('TaskDocumentQueryPort.getDocumentContext is required by adjudication module');
    }
    const ctx = await taskDocumentQueryPort.getDocumentContext(conn, taskId, documentId);
    if (!ctx) throw new DomainError(404, 'NOT_FOUND_TASK_DOCUMENT', { taskId, documentId });
    return ctx;
  }

  async function lockDoc(tx, taskId, documentId) {
    const locked = await taskDocumentQueryPort.lockTaskDocument(tx, taskId, documentId);
    if (!locked) throw new DomainError(404, 'NOT_FOUND_TASK_DOCUMENT', { taskId, documentId });
    return loadDocContext(tx, taskId, documentId);
  }

  /** 指南类型目录。 */
  async function loadGuideline(conn, guidelineVersionId) {
    const guideline = guideQueryPort ? await guideQueryPort.getVersionWithTypes(conn, guidelineVersionId) : null;
    if (!guideline) {
      throw new DomainError(404, 'NOT_FOUND_TASK', { resource: 'GUIDELINE_VERSION', id: guidelineVersionId });
    }
    return {
      guideline,
      primaryById: new Map(
        (guideline.elementTypes || [])
          .filter((t) => t.level === 'primary' && t.annotationEnabled)
          .map((t) => [Number(t.id), t]),
      ),
      secondaryById: new Map(
        (guideline.elementTypes || [])
          .filter((t) => t.level === 'secondary' && t.annotationEnabled)
          .map((t) => [Number(t.id), t]),
      ),
    };
  }

  /* ---------------------------- 条目校验（validateItems） ---------------------------- */

  /**
   * 条目校验（spec §2.4 的 422 `data.issues` 形状）。
   * @param {Array<object>} items 请求条目
   * @param {{stage:'PROPOSITION'|'RELATION', candidateKeys:Set<string>, docCtx:object,
   *   guidelineInfo?:object}} ctx
   * @returns {Array<object>} issues（空数组表示通过）
   */
  function validateItems(items, ctx) {
    const issues = [];
    const list = Array.isArray(items) ? items : [];
    const allowed = ctx.stage === 'PROPOSITION' ? PROPOSITION_ITEM_ACTIONS : RELATION_ITEM_ACTIONS;
    const expectedType = ctx.stage;

    for (const item of list) {
      if (!item || typeof item !== 'object') {
        issues.push({
          bizCode: 'VALIDATION_ITEMS_INCOMPLETE',
          detail: '裁定条目必须为对象',
        });
        continue;
      }
      const itemKey = item.targetKey === undefined ? null : String(item.targetKey);
      const action = item.action;

      if (item.itemType !== undefined && item.itemType !== expectedType) {
        issues.push({
          bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
          itemKey,
          targetKey: itemKey,
          field: 'itemType',
          detail: `当前阶段仅接受 ${expectedType} 条目`,
        });
        continue;
      }
      if (!allowed.includes(action)) {
        issues.push({
          bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
          itemKey,
          targetKey: itemKey,
          field: 'action',
          action: action === undefined ? null : String(action),
          detail: `动作 ${String(action)} 不适用于 ${expectedType} 条目`,
        });
        continue;
      }

      // AUTO_PASS 不得携带 reason（TC-UC12-16 形状）
      if (action === 'AUTO_PASS') {
        const hasReason = item.reason !== undefined && item.reason !== null && String(item.reason) !== '';
        if (hasReason) {
          issues.push({
            bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
            itemKey,
            targetKey: itemKey,
            field: 'reason',
            detail: 'AUTO_PASS 不允许携带 reason',
            action: 'AUTO_PASS',
            reason: 'must be empty',
          });
          continue;
        }
      } else {
        const reason = isNonEmptyString(item.reason) ? item.reason.trim() : '';
        if (reason.length < 10) {
          issues.push({
            bizCode: 'VALIDATION_REASON_TOO_SHORT',
            itemKey,
            field: 'reason',
            minLength: 10,
            actualLength: reason.length,
            detail: '动作驱动理由去空白后须 ≥10 字',
          });
          continue;
        }
      }

      if (!isNonEmptyString(itemKey)) {
        issues.push({
          bizCode: 'VALIDATION_ITEMS_INCOMPLETE',
          field: 'targetKey',
          detail: '条目缺少 targetKey',
        });
        continue;
      }
      if (action !== 'NEW' && !ctx.candidateKeys.has(itemKey)) {
        issues.push({
          bizCode: 'VALIDATION_TARGET_UNKNOWN',
          itemKey,
          targetKey: itemKey,
          field: 'targetKey',
          detail: `targetKey 不在当前候选集中：${itemKey}`,
        });
        continue;
      }

      if (action === 'NEW') {
        const value = item.valueJson || item.value || {};
        const start = Number(value.start);
        const end = Number(value.end);
        const text = typeof value.text === 'string' ? value.text : '';
        if (!Number.isFinite(start) || !Number.isFinite(end) || text === '') {
          issues.push({
            bizCode: 'VALIDATION_ITEMS_INCOMPLETE',
            itemKey,
            field: 'valueJson',
            detail: 'NEW 条目必须提供 valueJson {text, start, end}',
          });
          continue;
        }
        if (start < 0 || end <= start || end > ctx.docCtx.textLengthUtf16) {
          issues.push({
            bizCode: 'VALIDATION_OUT_OF_RANGE',
            itemKey,
            field: 'valueJson',
            detail: `区间 [${start},${end}) 越界`,
          });
          continue;
        }
        const slice = String(ctx.docCtx.sourceText || '').slice(start, end);
        if (slice !== text) {
          issues.push({
            bizCode: 'VALIDATION_NOT_VERBATIM',
            itemKey,
            field: 'valueJson',
            detail: '新增命题文本必须与原文切片一致',
          });
          continue;
        }
        if (ctx.guidelineInfo) {
          const primaryTypeId = value.primaryTypeId === undefined || value.primaryTypeId === null ? null : Number(value.primaryTypeId);
          const secondaryTypeId =
            value.secondaryTypeId === undefined || value.secondaryTypeId === null ? null : Number(value.secondaryTypeId);
          if (primaryTypeId !== null && !ctx.guidelineInfo.primaryById.has(primaryTypeId)) {
            issues.push({
              bizCode: 'VALIDATION_ELEMENT_TYPE_NOT_ALLOWED',
              itemKey,
              field: 'primaryTypeId',
              detail: `一级要素类型 ${primaryTypeId} 不可用`,
            });
            continue;
          }
          if (secondaryTypeId !== null && !ctx.guidelineInfo.secondaryById.has(secondaryTypeId)) {
            issues.push({
              bizCode: 'VALIDATION_ELEMENT_TYPE_NOT_ALLOWED',
              itemKey,
              field: 'secondaryTypeId',
              detail: `二级要素类型 ${secondaryTypeId} 不可用`,
            });
            continue;
          }
        }
      }
    }
    return issues;
  }

  /** basedOnVersionIds 校验（缺省取当前；提供须完全一致 → 409 CONFLICT_NEW_VERSION_ARRIVED）。 */
  function assertBasedOnVersionIds(provided, current) {
    if (provided === undefined || provided === null) return current;
    const given = Array.isArray(provided) ? provided.map(Number).slice().sort((a, b) => a - b) : [];
    const expected = current.slice().sort((a, b) => a - b);
    const same = given.length === expected.length && given.every((value, idx) => value === expected[idx]);
    if (!same) {
      throw new DomainError(409, 'CONFLICT_NEW_VERSION_ARRIVED', {
        expected: expected,
        current: given,
        field: 'basedOnVersionIds',
      });
    }
    return expected;
  }

  /** 读取本轮 FROZEN 命题候选（用于 validateItems 的 candidateKeys 与列）。 */
  async function loadPropositionCandidates(conn, taskDocumentId, roundNo) {
    const list = await annotationReadPort.listPropositionCandidates(conn, taskDocumentId, roundNo);
    const byKey = new Map();
    for (const item of list) {
      if (!byKey.has(item.targetKey)) byKey.set(item.targetKey, []);
      byKey.get(item.targetKey).push(item);
    }
    return { list, byKey, keys: new Set(byKey.keys()) };
  }

  /** 读取本轮 SUBMITTED 关系候选。 */
  async function loadRelationCandidates(conn, taskDocumentId, roundNo) {
    const list = await annotationReadPort.listRelationCandidates(conn, taskDocumentId, roundNo);
    const byKey = new Map();
    for (const item of list) {
      if (!byKey.has(item.dedupKey)) byKey.set(item.dedupKey, []);
      byKey.get(item.dedupKey).push(item);
    }
    return { list, byKey, keys: new Set(byKey.keys()) };
  }

  /** 按列构建命题工作台列（每标注人最新 FROZEN 命题版本）。 */
  async function buildPropositionColumns(conn, taskDocumentId, roundNo) {
    const versions = await annotationQueryPort.listSubmittedVersionIds(conn, taskDocumentId, roundNo, 'PROPOSITION');
    const allCandidates = await annotationReadPort.listPropositionCandidates(conn, taskDocumentId, roundNo);
    const columns = [];
    for (const versionId of versions) {
      const candidates = allCandidates.filter((item) => Number(item.versionId) === Number(versionId));
      if (candidates.length === 0) continue;
      const first = candidates[0];
      columns.push({
        // 前端按 `versionId` 取 ADOPT 的 adoptedVersionId；同时保留 `annotationVersionId` 兼容
        versionId: Number(versionId),
        annotationVersionId: Number(versionId),
        annotatorId: Number(first.annotatorId),
        annotatorName: null,
        versionNo: first.versionNo === undefined ? null : Number(first.versionNo),
        status: first.status === undefined ? null : first.status,
        propositions: candidates.map((item) => ({
          propositionId: item.propositionId,
          propCode: item.propCode,
          targetKey: item.targetKey,
          text: item.text,
          start: item.start,
          end: item.end,
          primaryTypeId: item.primaryTypeId,
          secondaryTypeId: item.secondaryTypeId,
        })),
      });
    }
    return columns;
  }

  /** 关系工作台列（每标注人最新 SUBMITTED 关系版本）。 */
  async function buildRelationColumns(conn, taskDocumentId, roundNo) {
    const versions = await annotationQueryPort.listSubmittedRelationVersions(conn, taskDocumentId, roundNo);
    return versions.map((version) => ({
      versionId: Number(version.versionId),
      annotationVersionId: Number(version.versionId),
      annotatorId: Number(version.annotatorId),
      annotatorName: null,
      versionNo: Number(version.versionNo),
      status: version.status === undefined ? null : version.status,
      relations: (version.relations || []).map(toRelationDTO),
    }));
  }

  /* ------------------------------ 草稿 DTO ------------------------------ */

  async function loadDraft(conn, taskDocumentId, stage, roundNo) {
    const adjudication = await adjudicationRepo.findByRound(conn, taskDocumentId, stage, roundNo);
    if (!adjudication) return { adjudication: null, items: [] };
    const items = await adjudicationItemRepo.listItems(conn, adjudication.id);
    return { adjudication, items };
  }

  /* ---------------------------- T10：专家超时挂起 / granularityHint ---------------------------- */

  /**
   * 专家争议超时只置 SUSPENDED（不自动流转、不清零争议；PENDING → SUSPENDED）。
   * 惰性判定：在提交关系裁定与专家争议写操作前执行。
   * @param {object} tx
   * @param {number} taskDocumentId
   * @param {Date} [now]
   * @returns {Promise<number[]>} 被置为 SUSPENDED 的 referralId
   */
  async function suspendOverdueReferrals(tx, taskDocumentId, now) {
    if (!expertReferralRepo) return [];
    const at = now instanceof Date ? now : new Date();
    const rows = await expertReferralRepo.listByDocument(tx, taskDocumentId);
    const suspended = [];
    for (const row of rows) {
      if (row.status !== 'PENDING') continue;
      if (!row.deadlineAt) continue;
      const deadline = row.deadlineAt instanceof Date ? row.deadlineAt : new Date(row.deadlineAt);
      if (Number.isNaN(deadline.getTime()) || deadline.getTime() >= at.getTime()) continue;
      const affected = await expertReferralRepo.updateStatus(tx, row.id, 'PENDING', { status: 'SUSPENDED' });
      if (affected > 0) suspended.push(row.id);
    }
    return suspended;
  }

  /** 命题结构差异度（domain/granularity；只提示不阻断，blocking 恒 false）。 */
  async function computePropositionHint(conn, taskDocumentId, roundNo) {
    if (!domain || !domain.granularity || !annotationReadPort) return null;
    const candidates = await annotationReadPort.listPropositionCandidates(conn, taskDocumentId, roundNo);
    const byVersion = new Map();
    for (const cand of candidates) {
      const versionId = Number(cand.versionId);
      if (!byVersion.has(versionId)) byVersion.set(versionId, { versionId, annotations: [] });
      byVersion.get(versionId).annotations.push({
        start: Number(cand.start),
        end: Number(cand.end),
        primaryTypeId: cand.primaryTypeId === undefined ? null : cand.primaryTypeId,
        secondaryTypeId: cand.secondaryTypeId === undefined ? null : cand.secondaryTypeId,
      });
    }
    const versions = [...byVersion.values()].sort((a, b) => a.versionId - b.versionId);
    if (versions.length === 0) return null;
    return domain.granularity.computePropositionGranularity({ versions });
  }

  /** 关系结构差异度（domain/granularity；只提示不阻断）。 */
  async function computeRelationHint(conn, taskDocumentId, roundNo, uniquePropositionSet) {
    if (!domain || !domain.granularity) return null;
    const versionsRows = await annotationQueryPort.listSubmittedRelationVersions(conn, taskDocumentId, roundNo);
    const propCodeById = new Map(
      ((uniquePropositionSet && uniquePropositionSet.propositions) || []).map((prop) => [Number(prop.id), prop.propCode]),
    );
    const versions = [];
    for (const version of versionsRows) {
      const relations = version.relations || [];
      const relCodeById = new Map(relations.map((rel) => [Number(rel.id), rel.relCode]));
      versions.push({
        versionId: Number(version.versionId),
        relations: relations.map((rel) => ({
          typeCode: rel.typeCode,
          endpoints: (rel.endpoints || [])
            .slice()
            .sort((a, b) => Number(a.ordinal) - Number(b.ordinal))
            .map((ep) => {
              if (ep.endpointType === 'RELATION') {
                return { kind: 'RELATION', ref: relCodeById.get(Number(ep.childRelationId)) || '' };
              }
              return { kind: 'PROPOSITION', ref: propCodeById.get(Number(ep.propositionId)) || '' };
            }),
        })),
      });
    }
    if (versions.length === 0) return null;
    return domain.granularity.computeRelationStructureGranularity({
      versions,
      baselinePropSetId: uniquePropositionSet ? uniquePropositionSet.id : undefined,
    });
  }

  return {
    /* ---------------- 命题裁定（T9，UC-11） ---------------- */

    /**
     * GET /tasks/:taskId/documents/:documentId/proposition-adjudication/workspace
     * 只读并排工作台：不触发 E04、不改状态、不写审计。
     */
    async getPropositionWorkspace(taskId, documentId, operator, opts) {
      const op = normalizeOperator(operator);
      const pre = await permissionService.assertCanAdjudicate({
        userId: op.userId,
        taskId,
        documentId,
        stage: 'PROPOSITION',
        action: 'OPEN',
      });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      const docCtx = await loadDocContext(pool, taskId, documentId);
      if (!PROPOSITION_ADJ_STATES.includes(docCtx.docState)) {
        return ServiceResult.fail(409, 'CONFLICT_STATE_NOT_PROPOSITION_ADJUDICATING', '', {
          docState: docCtx.docState,
        }, op.traceId);
      }

      const guideline = guideQueryPort
        ? await guideQueryPort.getVersionWithTypes(pool, docCtx.guidelineVersionId)
        : null;
      const columns = await buildPropositionColumns(pool, docCtx.taskDocumentId, docCtx.currentRound);
      const uniquePropositionSet = await annotationQueryPort.getFormedPropositionSet(pool, docCtx.taskDocumentId);
      const draft = await loadDraft(pool, docCtx.taskDocumentId, 'PROPOSITION', docCtx.currentRound);
      const includeGranularityHint = !!(opts && opts.includeGranularityHint);
      const granularityHint = includeGranularityHint
        ? await computePropositionHint(pool, docCtx.taskDocumentId, docCtx.currentRound)
        : null;

      return ServiceResult.ok(
        {
          taskId,
          taskDocumentId: docCtx.taskDocumentId,
          documentId,
          docState: docCtx.docState,
          docVersion: docCtx.docVersion,
          guidelineVersion: guideline ? guideline.versionNo : null,
          adjudicationId: draft.adjudication ? draft.adjudication.id : null,
          draftVersion: draft.adjudication ? draft.adjudication.version : 0,
          editable: PROPOSITION_ADJ_EDITABLE_STATES.includes(docCtx.docState),
          singleVersionFlag: columns.length <= 1,
          columns,
          uniquePropositionSet: uniquePropositionSet
            ? {
                id: uniquePropositionSet.id,
                revisionNo: uniquePropositionSet.revisionNo,
                propositions: (uniquePropositionSet.propositions || []).map(toPropositionDTO),
              }
            : null,
          blockingItems: [],
          warnings: [],
          draft: {
            adjudicationId: draft.adjudication ? draft.adjudication.id : null,
            status: draft.adjudication ? draft.adjudication.status : null,
            version: draft.adjudication ? draft.adjudication.version : 0,
            items: draft.items,
          },
          includeGranularityHint,
          granularityHint,
        },
        op.traceId,
      );
    },

    /**
     * PUT …/proposition-adjudication/draft —— 保存命题裁定草稿（首存触发 E04）。
     */
    async savePropositionDecisions(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanAdjudicate({
        userId: op.userId,
        taskId,
        documentId,
        stage: 'PROPOSITION',
        action: 'SAVE_DRAFT',
      });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      const auditCtx = { eventType: 'PROPOSITION_ADJUDICATION', action: 'proposition.adjudication.draft' };
      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const docCtx = await lockDoc(tx, taskId, documentId);
          await permissionService.assertCanAdjudicate({
            userId: op.userId,
            taskId,
            documentId,
            stage: 'PROPOSITION',
            action: 'SAVE_DRAFT',
            inTx: true,
          });

          if (!PROPOSITION_ADJ_EDITABLE_STATES.includes(docCtx.docState)) {
            throw new DomainError(409, 'CONFLICT_STATE_NOT_PROPOSITION_ADJUDICATING', { docState: docCtx.docState });
          }
          if (
            input.expectedDocVersion !== undefined &&
            input.expectedDocVersion !== null &&
            Number(input.expectedDocVersion) !== Number(docCtx.docVersion)
          ) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: Number(input.expectedDocVersion),
              current: Number(docCtx.docVersion),
              field: 'docVersion',
            });
          }

          const currentIds = await annotationQueryPort.listSubmittedVersionIds(
            tx,
            docCtx.taskDocumentId,
            docCtx.currentRound,
            'PROPOSITION',
          );
          const basedOnVersionIds = assertBasedOnVersionIds(input.basedOnVersionIds, currentIds);

          const candidates = await loadPropositionCandidates(tx, docCtx.taskDocumentId, docCtx.currentRound);
          const guidelineInfo = await loadGuideline(tx, docCtx.guidelineVersionId);
          const items = Array.isArray(input.items) ? input.items : [];
          const issues = validateItems(items, {
            stage: 'PROPOSITION',
            candidateKeys: candidates.keys,
            docCtx,
            guidelineInfo,
          });
          if (issues.length > 0) {
            throw new DomainError(422, issues[0].bizCode, { issues });
          }

          const baseVersion =
            input.baseVersion === undefined || input.baseVersion === null ? 0 : Number(input.baseVersion);
          let adjudication = await adjudicationRepo.lockByRound(
            tx,
            docCtx.taskDocumentId,
            'PROPOSITION',
            docCtx.currentRound,
          );
          let adjudicationId;
          let version;
          if (!adjudication) {
            if (baseVersion !== 0) {
              throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
                expected: baseVersion,
                current: 0,
                field: 'baseVersion',
              });
            }
            adjudicationId = await adjudicationRepo.insertDraft(tx, {
              taskDocumentId: docCtx.taskDocumentId,
              stage: 'PROPOSITION',
              roundNo: docCtx.currentRound,
              adjudicatorId: op.userId,
              basedOnVersionIds,
            });
            version = 1;
          } else {
            if (adjudication.status !== 'DRAFT' && adjudication.status !== 'SUSPENDED') {
              throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
                adjudicationStatus: adjudication.status,
              });
            }
            // E05 重开后裁定草稿置 SUSPENDED；E06 重锁回待命题裁定后裁定人续存草稿：SUSPENDED → DRAFT
            // （草稿条目保留，basedOnVersionIds 指纹按新的 FROZEN 版本集合刷新）
            const affected =
              adjudication.status === 'SUSPENDED'
                ? await adjudicationRepo.resumeSuspendedDraft(tx, adjudication.id, baseVersion, {
                    basedOnVersionIds,
                  })
                : await adjudicationRepo.updateDraftOptimistic(tx, adjudication.id, baseVersion, {
                    basedOnVersionIds,
                  });
            if (affected === 0) {
              throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
                expected: baseVersion,
                current: adjudication.version,
                field: 'baseVersion',
              });
            }
            adjudicationId = adjudication.id;
            version = adjudication.version + 1;
          }

          await adjudicationItemRepo.replaceDraftItems(tx, adjudicationId, items, op.userId);
          // 首次保存触发 E04（PENDING_PROPOSITION_ADJUDICATION → PROPOSITION_ADJUDICATING）
          const transition = await workflowPort.apply(
            tx,
            docCtx.taskDocumentId,
            'PROPOSITION_ADJUDICATION_OPENED',
            op.userId,
          );

          const savedAt = new Date().toISOString();
          const data = {
            adjudicationId,
            status: 'DRAFT',
            version,
            docStatus: transition.docStatus,
            docVersion: transition.docVersion,
            savedItems: items.length,
            savedAt,
          };

          await auditService.record(tx, {
            eventType: 'PROPOSITION_ADJUDICATION',
            action: 'proposition.adjudication.draft',
            operatorId: op.userId,
            operatorRole: 'adjudicator',
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            entityType: 'adjudication',
            entityId: adjudicationId,
            before: null,
            after: { items: items.length, version },
            result: 'SUCCESS',
            traceId: op.traceId,
            ip: op.ip,
          });

          return ServiceResult.ok(data, op.traceId);
        });
        return result;
      } catch (err) {
        return failWithAudit(err, op, {
          ...auditCtx,
          taskId,
          entityId: null,
        });
      }
    },

    /**
     * POST …/proposition-adjudication/submit —— 提交命题裁定（E07 → RELATION_ANNOTATING）。
     */
    async submitPropositionAdjudication(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanAdjudicate({
        userId: op.userId,
        taskId,
        documentId,
        stage: 'PROPOSITION',
        action: 'SUBMIT',
      });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      const auditCtx = { eventType: 'PROPOSITION_ADJUDICATION', action: 'proposition.adjudication.submit' };
      try {
        txKernel.assertIdempotencyKey(input.idempotencyKey);

        const result = await txKernel.withTransaction(async (tx) => {
          const docCtx = await lockDoc(tx, taskId, documentId);
          await permissionService.assertCanAdjudicate({
            userId: op.userId,
            taskId,
            documentId,
            stage: 'PROPOSITION',
            action: 'SUBMIT',
            inTx: true,
          });

          const scopeKey = String(docCtx.taskDocumentId);
          const reqHash = txKernel.requestHash({ operatorId: op.userId, taskId, documentId, cmd: input });
          const found = await txKernel.idempotencyStore.find(tx, {
            scope: 'PROPOSITION_ADJUDICATION',
            scopeKey,
            idemKey: input.idempotencyKey,
          });
          if (found) {
            if (found.requestHash === reqHash) {
              return ServiceResult.ok({ ...found.resultJson, replayed: true }, op.traceId);
            }
            throw new DomainError(409, 'CONFLICT_IDEMPOTENCY_KEY_REUSED', null);
          }

          const adjudication = await adjudicationRepo.lockByRound(
            tx,
            docCtx.taskDocumentId,
            'PROPOSITION',
            docCtx.currentRound,
          );
          if (!adjudication || adjudication.status !== 'DRAFT') {
            throw new DomainError(409, 'CONFLICT_DRAFT_NOT_FOUND', { detail: '尚无命题裁定草稿，请先保存草稿' });
          }
          if (docCtx.docState !== 'PROPOSITION_ADJUDICATING') {
            throw new DomainError(409, 'CONFLICT_STATE_NOT_PROPOSITION_ADJUDICATING', { docState: docCtx.docState });
          }
          if (
            input.expectedDocVersion !== undefined &&
            input.expectedDocVersion !== null &&
            Number(input.expectedDocVersion) !== Number(docCtx.docVersion)
          ) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: Number(input.expectedDocVersion),
              current: Number(docCtx.docVersion),
              field: 'docVersion',
            });
          }
          const baseVersion =
            input.baseVersion === undefined || input.baseVersion === null ? 0 : Number(input.baseVersion);
          if (baseVersion !== adjudication.version) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: baseVersion,
              current: adjudication.version,
              field: 'baseVersion',
            });
          }

          const currentIds = await annotationQueryPort.listSubmittedVersionIds(
            tx,
            docCtx.taskDocumentId,
            docCtx.currentRound,
            'PROPOSITION',
          );
          const basedOnVersionIds = assertBasedOnVersionIds(input.basedOnVersionIds, currentIds);

          const candidates = await loadPropositionCandidates(tx, docCtx.taskDocumentId, docCtx.currentRound);
          const guidelineInfo = await loadGuideline(tx, docCtx.guidelineVersionId);
          const items = Array.isArray(input.items) ? input.items : [];
          const issues = validateItems(items, {
            stage: 'PROPOSITION',
            candidateKeys: candidates.keys,
            docCtx,
            guidelineInfo,
          });
          if (issues.length > 0) {
            throw new DomainError(422, issues[0].bizCode, { issues });
          }

          const committed = await annotationResultPort.commitUniquePropositionSet(tx, {
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            adjudicationId: adjudication.id,
            guidelineVersionId: docCtx.guidelineVersionId,
            roundNo: docCtx.currentRound,
            basedOnVersionIds,
            items,
            formedBy: op.userId,
          });

          const adjudicatedAt = new Date();
          await adjudicationRepo.markSubmitted(tx, {
            adjudicationId: adjudication.id,
            uniquePropositionSetId: committed.uniquePropositionSetId,
            submittedAt: adjudicatedAt,
          });
          await adjudicationItemRepo.replaceSubmittedItems(tx, adjudication.id, items, op.userId);

          const transition = await workflowPort.apply(
            tx,
            docCtx.taskDocumentId,
            'PROPOSITION_ADJUDICATION_SUBMITTED',
            op.userId,
            { setId: committed.uniquePropositionSetId },
          );

          const data = {
            ok: true,
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            adjudicationId: adjudication.id,
            uniquePropositionSetId: committed.uniquePropositionSetId,
            revisionNo: committed.revisionNo,
            propositionCount: committed.propositionCount,
            mappingCount: committed.mappingCount,
            mappingPendingCount: committed.mappingPendingCount,
            docStatus: transition.docStatus,
            taskStatus: transition.taskStatus,
            docVersion: transition.docVersion,
            replayed: false,
            adjudicatedAt: adjudicatedAt.toISOString(),
          };

          await auditService.record(tx, {
            eventType: 'PROPOSITION_ADJUDICATION',
            action: 'proposition.adjudication.submit',
            operatorId: op.userId,
            operatorRole: 'adjudicator',
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            entityType: 'adjudication',
            entityId: adjudication.id,
            before: { status: 'DRAFT' },
            after: {
              status: 'SUBMITTED',
              uniquePropositionSetId: committed.uniquePropositionSetId,
              propositionCount: committed.propositionCount,
            },
            result: 'SUCCESS',
            traceId: op.traceId,
            ip: op.ip,
          });

          await txKernel.idempotencyStore.save(tx, {
            scope: 'PROPOSITION_ADJUDICATION',
            scopeKey,
            idemKey: input.idempotencyKey,
            requestHash: reqHash,
            resultJson: data,
          });

          return ServiceResult.ok(data, op.traceId);
        });
        return result;
      } catch (err) {
        return failWithAudit(err, op, { ...auditCtx, taskId });
      }
    },

    /**
     * POST …/proposition-adjudication/reopen-personal-finalization —— 重开个人定版（E05）。
     */
    async reopenPersonalFinalization(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanAdjudicate({
        userId: op.userId,
        taskId,
        documentId,
        stage: 'PROPOSITION',
        action: 'SAVE_DRAFT',
      });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      const auditCtx = { eventType: 'PROPOSITION_FINALIZE', action: 'proposition.adjudication.reopen' };
      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const docCtx = await lockDoc(tx, taskId, documentId);
          await permissionService.assertCanAdjudicate({
            userId: op.userId,
            taskId,
            documentId,
            stage: 'PROPOSITION',
            action: 'SAVE_DRAFT',
            inTx: true,
          });

          const reason = isNonEmptyString(input.reason) ? input.reason.trim() : '';
          if (reason.length < 10) {
            throw new DomainError(422, 'VALIDATION_REASON_TOO_SHORT', {
              issues: [
                {
                  bizCode: 'VALIDATION_REASON_TOO_SHORT',
                  field: 'reason',
                  minLength: 10,
                  actualLength: reason.length,
                  detail: '重开个人定版理由去空白后须 ≥10 字',
                },
              ],
            });
          }
          const annotatorId = Number(input.annotatorId);
          if (!Number.isFinite(annotatorId) || annotatorId <= 0) {
            throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
              issues: [
                { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'annotatorId', detail: 'annotatorId 必填' },
              ],
            });
          }
          if (docCtx.docState !== 'PROPOSITION_ADJUDICATING') {
            throw new DomainError(409, 'CONFLICT_STATE_NOT_PROPOSITION_ADJUDICATING', { docState: docCtx.docState });
          }
          if (
            input.expectedDocVersion !== undefined &&
            input.expectedDocVersion !== null &&
            Number(input.expectedDocVersion) !== Number(docCtx.docVersion)
          ) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: Number(input.expectedDocVersion),
              current: Number(docCtx.docVersion),
              field: 'docVersion',
            });
          }

          const reopened = await annotationResultPort.reopenPersonalPropositionVersion(tx, {
            taskDocumentId: docCtx.taskDocumentId,
            annotatorId,
            roundNo: docCtx.currentRound,
          });
          const adjudication = await adjudicationRepo.findByRound(
            tx,
            docCtx.taskDocumentId,
            'PROPOSITION',
            docCtx.currentRound,
          );
          if (adjudication && adjudication.status === 'DRAFT') {
            await adjudicationRepo.markSuspended(tx, adjudication.id);
          }
          const transition = await workflowPort.apply(
            tx,
            docCtx.taskDocumentId,
            'PROPOSITION_FINALIZE_REOPENED',
            op.userId,
          );

          await auditService.record(tx, {
            eventType: 'PROPOSITION_FINALIZE',
            action: 'proposition.adjudication.reopen',
            operatorId: op.userId,
            operatorRole: 'adjudicator',
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            entityType: 'annotation_version',
            entityId: reopened.newVersionId,
            before: { annotatorId, supersededVersionId: reopened.supersededVersionId },
            after: { newVersionId: reopened.newVersionId, docStatus: transition.docStatus },
            result: 'SUCCESS',
            traceId: op.traceId,
            ip: op.ip,
          });

          return ServiceResult.ok(
            {
              taskDocumentId: docCtx.taskDocumentId,
              annotatorId,
              newPropositionVersionId: reopened.newVersionId,
              supersededVersionId: reopened.supersededVersionId,
              docStatus: transition.docStatus,
              docVersion: transition.docVersion,
            },
            op.traceId,
          );
        });
        return result;
      } catch (err) {
        return failWithAudit(err, op, { ...auditCtx, taskId });
      }
    },

    /* ---------------- 关系裁定（T10，UC-12） ---------------- */

    /**
     * GET …/relation-adjudication/workspace —— 只读并排工作台；已裁定仍 200 且 editable=false。
     */
    async getRelationWorkspace(taskId, documentId, operator, opts) {
      const op = normalizeOperator(operator);
      const pre = await permissionService.assertCanAdjudicate({
        userId: op.userId,
        taskId,
        documentId,
        stage: 'RELATION',
        action: 'OPEN',
      });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      const docCtx = await loadDocContext(pool, taskId, documentId);
      if (!RELATION_ADJ_STATES.includes(docCtx.docState)) {
        return ServiceResult.fail(409, 'CONFLICT_STATE_NOT_RELATION_ADJUDICATING', '', {
          docState: docCtx.docState,
        }, op.traceId);
      }

      const guideline = guideQueryPort
        ? await guideQueryPort.getVersionWithTypes(pool, docCtx.guidelineVersionId)
        : null;
      const uniquePropositionSet = await annotationQueryPort.getFormedPropositionSet(pool, docCtx.taskDocumentId);
      if (!uniquePropositionSet) {
        return ServiceResult.fail(
          409,
          'CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED',
          null,
          { taskDocumentId: docCtx.taskDocumentId, requiredUseCase: 'UC-11' },
          op.traceId,
        );
      }
      const columns = await buildRelationColumns(pool, docCtx.taskDocumentId, docCtx.currentRound);
      const draft = await loadDraft(pool, docCtx.taskDocumentId, 'RELATION', docCtx.currentRound);
      const blockingItems = pendingBlockChecker
        ? await pendingBlockChecker.collect(pool, docCtx.taskDocumentId, docCtx.currentRound)
        : [];
      const pendingRemap = await annotationQueryPort.listPendingRemap(pool, uniquePropositionSet.id);
      const includeGranularityHint = !!(opts && opts.includeGranularityHint);
      const granularityHint = includeGranularityHint
        ? await computeRelationHint(pool, docCtx.taskDocumentId, docCtx.currentRound, uniquePropositionSet)
        : null;

      let snapshotId = null;
      let adjudicatedAt = null;
      if (docCtx.docState === 'ADJUDICATED' || docCtx.docState === 'EXPORTED') {
        if (snapshotService && typeof snapshotService.findActiveByDocument === 'function') {
          const snapshot = await snapshotService.findActiveByDocument(pool, docCtx.taskDocumentId);
          snapshotId = snapshot ? snapshot.snapshotId || snapshot.id || null : null;
          adjudicatedAt = snapshot ? toIso(snapshot.frozenAt) : null;
        }
      }

      return ServiceResult.ok(
        {
          taskId,
          taskDocumentId: docCtx.taskDocumentId,
          documentId,
          guidelineVersion: guideline ? guideline.versionNo : null,
          docState: docCtx.docState,
          docVersion: docCtx.docVersion,
          adjudicationId: draft.adjudication ? draft.adjudication.id : null,
          draftVersion: draft.adjudication ? draft.adjudication.version : 0,
          editable: RELATION_ADJ_EDITABLE_STATES.includes(docCtx.docState),
          singleVersionFlag: columns.length <= 1,
          columns,
          uniquePropositionSet: {
            id: uniquePropositionSet.id,
            revisionNo: uniquePropositionSet.revisionNo,
            propositions: (uniquePropositionSet.propositions || []).map(toPropositionDTO),
          },
          blockingItems,
          warnings: pendingRemap.map((row) => ({
            kind: 'PENDING_REMAP',
            mappingId: row.id,
            uniquePropositionId: row.uniquePropositionId,
            personalPropositionId: row.personalPropositionId,
          })),
          draft: {
            adjudicationId: draft.adjudication ? draft.adjudication.id : null,
            status: draft.adjudication ? draft.adjudication.status : null,
            version: draft.adjudication ? draft.adjudication.version : 0,
            items: draft.items,
          },
          snapshotId,
          adjudicatedAt,
          includeGranularityHint,
          granularityHint,
        },
        op.traceId,
      );
    },

    /**
     * PUT …/relation-adjudication/draft —— 保存关系裁定草稿（baseVersion:0 建草稿并触发 E11）。
     */
    async saveRelationDecisions(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanAdjudicate({
        userId: op.userId,
        taskId,
        documentId,
        stage: 'RELATION',
        action: 'SAVE_DRAFT',
      });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      const auditCtx = { eventType: 'RELATION_ADJUDICATION', action: 'relation.adjudication.draft' };
      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const docCtx = await lockDoc(tx, taskId, documentId);
          await permissionService.assertCanAdjudicate({
            userId: op.userId,
            taskId,
            documentId,
            stage: 'RELATION',
            action: 'SAVE_DRAFT',
            inTx: true,
          });

          if (!RELATION_ADJ_EDITABLE_STATES.includes(docCtx.docState)) {
            throw new DomainError(409, 'CONFLICT_STATE_NOT_RELATION_ADJUDICATING', { docState: docCtx.docState });
          }
          if (
            input.expectedDocVersion !== undefined &&
            input.expectedDocVersion !== null &&
            Number(input.expectedDocVersion) !== Number(docCtx.docVersion)
          ) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: Number(input.expectedDocVersion),
              current: Number(docCtx.docVersion),
              field: 'docVersion',
            });
          }
          const uniquePropositionSet = await annotationQueryPort.getFormedPropositionSet(tx, docCtx.taskDocumentId);
          if (!uniquePropositionSet) {
            throw new DomainError(409, 'CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED', {
              taskDocumentId: docCtx.taskDocumentId,
              requiredUseCase: 'UC-11',
            });
          }

          const currentIds = await annotationQueryPort.listSubmittedVersionIds(
            tx,
            docCtx.taskDocumentId,
            docCtx.currentRound,
            'RELATION',
          );
          const basedOnVersionIds = assertBasedOnVersionIds(input.basedOnVersionIds, currentIds);

          const candidates = await loadRelationCandidates(tx, docCtx.taskDocumentId, docCtx.currentRound);
          const items = Array.isArray(input.items) ? input.items : [];
          const issues = validateItems(items, {
            stage: 'RELATION',
            candidateKeys: candidates.keys,
            docCtx,
          });
          if (issues.length > 0) {
            throw new DomainError(422, issues[0].bizCode, { issues });
          }

          const baseVersion =
            input.baseVersion === undefined || input.baseVersion === null ? 0 : Number(input.baseVersion);
          let adjudication = await adjudicationRepo.lockByRound(
            tx,
            docCtx.taskDocumentId,
            'RELATION',
            docCtx.currentRound,
          );
          let adjudicationId;
          let version;
          if (!adjudication) {
            if (baseVersion !== 0) {
              throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
                expected: baseVersion,
                current: 0,
                field: 'baseVersion',
              });
            }
            adjudicationId = await adjudicationRepo.insertDraft(tx, {
              taskDocumentId: docCtx.taskDocumentId,
              stage: 'RELATION',
              roundNo: docCtx.currentRound,
              adjudicatorId: op.userId,
              uniquePropositionSetId: uniquePropositionSet.id,
              declareNoRelation: input.declareNoRelation === true,
              noRelationReason: input.noRelationReason,
              basedOnVersionIds,
            });
            version = 1;
          } else {
            if (adjudication.status !== 'DRAFT') {
              throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
                adjudicationStatus: adjudication.status,
              });
            }
            const affected = await adjudicationRepo.updateDraftOptimistic(tx, adjudication.id, baseVersion, {
              basedOnVersionIds,
              declareNoRelation: input.declareNoRelation === true,
              noRelationReason: input.noRelationReason,
              uniquePropositionSetId: uniquePropositionSet.id,
            });
            if (affected === 0) {
              throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
                expected: baseVersion,
                current: adjudication.version,
                field: 'baseVersion',
              });
            }
            adjudicationId = adjudication.id;
            version = adjudication.version + 1;
          }

          await adjudicationItemRepo.replaceDraftItems(tx, adjudicationId, items, op.userId);
          if (annotationResultPort && typeof annotationResultPort.applyRelationRemediation === 'function') {
            await annotationResultPort.applyRelationRemediation(tx, {
              taskDocumentId: docCtx.taskDocumentId,
              adjudicationId,
              roundNo: docCtx.currentRound,
              items,
            });
          }
          const transition = await workflowPort.apply(
            tx,
            docCtx.taskDocumentId,
            'RELATION_ADJUDICATION_OPENED',
            op.userId,
          );

          const data = {
            adjudicationId,
            status: 'DRAFT',
            version,
            docStatus: transition.docStatus,
            docVersion: transition.docVersion,
            savedItems: items.length,
            savedAt: new Date().toISOString(),
          };

          await auditService.record(tx, {
            eventType: 'RELATION_ADJUDICATION',
            action: 'relation.adjudication.draft',
            operatorId: op.userId,
            operatorRole: 'adjudicator',
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            entityType: 'adjudication',
            entityId: adjudicationId,
            before: null,
            after: { items: items.length, version },
            result: 'SUCCESS',
            traceId: op.traceId,
            ip: op.ip,
          });

          return ServiceResult.ok(data, op.traceId);
        });
        return result;
      } catch (err) {
        return failWithAudit(err, op, { ...auditCtx, taskId });
      }
    },

    /**
     * POST …/relation-adjudication/submit —— 提交关系裁定（E12 → ADJUDICATED）。
     */
    async submitRelationAdjudication(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanAdjudicate({
        userId: op.userId,
        taskId,
        documentId,
        stage: 'RELATION',
        action: 'SUBMIT',
      });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      const auditCtx = {
        eventType: 'RELATION_ADJUDICATION',
        action: 'relation.adjudication.submit',
        rejectedAction: 'relation.adjudication.rejected',
      };
      try {
        txKernel.assertIdempotencyKey(input.idempotencyKey);

        const result = await txKernel.withTransaction(async (tx) => {
          const docCtx = await lockDoc(tx, taskId, documentId);
          await permissionService.assertCanAdjudicate({
            userId: op.userId,
            taskId,
            documentId,
            stage: 'RELATION',
            action: 'SUBMIT',
            inTx: true,
          });

          const scopeKey = String(docCtx.taskDocumentId);
          const reqHash = txKernel.requestHash({ operatorId: op.userId, taskId, documentId, cmd: input });
          const found = await txKernel.idempotencyStore.find(tx, {
            scope: 'RELATION_ADJUDICATION',
            scopeKey,
            idemKey: input.idempotencyKey,
          });
          if (found) {
            if (found.requestHash === reqHash) {
              return ServiceResult.ok({ ...found.resultJson, replayed: true }, op.traceId);
            }
            throw new DomainError(409, 'CONFLICT_IDEMPOTENCY_KEY_REUSED', null);
          }

          const adjudication = await adjudicationRepo.lockByRound(
            tx,
            docCtx.taskDocumentId,
            'RELATION',
            docCtx.currentRound,
          );
          if (!adjudication) {
            throw new DomainError(409, 'CONFLICT_DRAFT_NOT_FOUND', { detail: '尚无关系裁定草稿，请先保存草稿' });
          }
          // 状态守卫先于草稿状态（设计伪代码 6-1 固定次序：已裁定/已导出 → DOCUMENT_LOCKED）
          if (docCtx.docState !== 'RELATION_ADJUDICATING') {
            if (['ADJUDICATED', 'EXPORTED'].includes(docCtx.docState)) {
              throw new DomainError(409, 'CONFLICT_STATE_DOCUMENT_LOCKED', { docState: docCtx.docState });
            }
            throw new DomainError(409, 'CONFLICT_STATE_NOT_RELATION_ADJUDICATING', { docState: docCtx.docState });
          }
          if (adjudication.status !== 'DRAFT') {
            throw new DomainError(409, 'CONFLICT_DRAFT_NOT_FOUND', {
              detail: '尚无关系裁定草稿，请先保存草稿',
              adjudicationStatus: adjudication.status,
            });
          }
          if (
            input.expectedDocVersion !== undefined &&
            input.expectedDocVersion !== null &&
            Number(input.expectedDocVersion) !== Number(docCtx.docVersion)
          ) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: Number(input.expectedDocVersion),
              current: Number(docCtx.docVersion),
              field: 'docVersion',
            });
          }
          const baseVersion =
            input.baseVersion === undefined || input.baseVersion === null ? 0 : Number(input.baseVersion);
          if (baseVersion !== adjudication.version) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: baseVersion,
              current: adjudication.version,
              field: 'baseVersion',
            });
          }

          const uniquePropositionSet = await annotationQueryPort.getFormedPropositionSet(tx, docCtx.taskDocumentId);
          if (!uniquePropositionSet) {
            throw new DomainError(409, 'CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED', {
              taskDocumentId: docCtx.taskDocumentId,
              requiredUseCase: 'UC-11',
            });
          }
          const currentIds = await annotationQueryPort.listSubmittedVersionIds(
            tx,
            docCtx.taskDocumentId,
            docCtx.currentRound,
            'RELATION',
          );
          const basedOnVersionIds = assertBasedOnVersionIds(input.basedOnVersionIds, currentIds);

          // 阻断集合（PENDING_RELABEL / PENDING_TIE / PENDING_EXPERT）→ 409 CONFLICT_PENDING_ITEMS（审计 REJECTED）
          // T10：超时未回填的专家争议先惰性置 SUSPENDED（仍阻断，不自动流转）
          await suspendOverdueReferrals(tx, docCtx.taskDocumentId);
          const blockingItems = pendingBlockChecker
            ? await pendingBlockChecker.collect(tx, docCtx.taskDocumentId, docCtx.currentRound)
            : [];
          if (blockingItems.length > 0) {
            const remapRows = await annotationQueryPort.listPendingRemap(tx, uniquePropositionSet.id);
            throw new DomainError(409, 'CONFLICT_PENDING_ITEMS', {
              blockingItems,
              warnings: remapRows.map((row) => ({
                kind: 'PENDING_REMAP',
                mappingId: row.id,
                uniquePropositionId: row.uniquePropositionId,
                personalPropositionId: row.personalPropositionId,
              })),
            });
          }

          const candidates = await loadRelationCandidates(tx, docCtx.taskDocumentId, docCtx.currentRound);
          const items = Array.isArray(input.items) ? input.items : [];
          const issues = validateItems(items, {
            stage: 'RELATION',
            candidateKeys: candidates.keys,
            docCtx,
          });
          if (issues.length > 0) {
            throw new DomainError(422, issues[0].bizCode, { issues });
          }

          const declareNoRelation = input.declareNoRelation === true;
          const reason = isNonEmptyString(input.noRelationReason) ? input.noRelationReason.trim() : '';
          if (declareNoRelation && reason.length < 10) {
            throw new DomainError(422, 'VALIDATION_REASON_TOO_SHORT', {
              issues: [
                {
                  bizCode: 'VALIDATION_REASON_TOO_SHORT',
                  field: 'noRelationReason',
                  minLength: 10,
                  actualLength: reason.length,
                  detail: '无关系声明理由去空白后须 ≥10 字',
                },
              ],
            });
          }
          // 空关系未声明（declareNoRelation=false）不在此处提前拒绝：由 S9 图示一致性校验
          // 返回 DiagramCheckReport（bizCode VALIDATION_EMPTY_RELATION_NOT_DECLARED，TC-UC12-05a）。

          const guidelineInfo = await loadGuideline(tx, docCtx.guidelineVersionId);
          const committed = await annotationResultPort.commitUniqueRelationSet(tx, {
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            adjudicationId: adjudication.id,
            guidelineVersionId: docCtx.guidelineVersionId,
            uniquePropositionSetId: uniquePropositionSet.id,
            basedOnVersionIds,
            items,
            declareNoRelation,
            noRelationReason: reason === '' ? null : reason,
            formedBy: op.userId,
            guideline: guidelineInfo.guideline,
            roundNo: docCtx.currentRound,
          });

          // S9：图示/角色硬校验（F4）失败 → 422 + data = DiagramCheckReport，事务整体回滚
          if (typeof annotationResultPort.validateRelationSetDiagram === 'function') {
            const diagram = await annotationResultPort.validateRelationSetDiagram(tx, {
              uniqueRelationSetId: committed.uniqueRelationSetId,
              uniquePropositionSetId: uniquePropositionSet.id,
              adjudicationId: adjudication.id,
              declareNoRelation,
              noRelationReason: reason === '' ? null : reason,
            });
            if (diagram && diagram.report && diagram.report.consistent === false) {
              throw new DomainError(422, diagram.report.bizCode || 'VALIDATION_DIAGRAM_INCONSISTENT', diagram.report);
            }
          }

          const adjudicatedAt = new Date();
          await adjudicationRepo.markSubmitted(tx, {
            adjudicationId: adjudication.id,
            uniquePropositionSetId: uniquePropositionSet.id,
            uniqueRelationSetId: committed.uniqueRelationSetId,
            submittedAt: adjudicatedAt,
            declareNoRelation,
            noRelationReason: reason === '' ? null : reason,
          });
          await adjudicationItemRepo.replaceSubmittedItems(tx, adjudication.id, items, op.userId);

          // 快照源 + 冻结（同事务；快照唯一集键幂等）
          const source = await annotationResultPort.buildFinalSnapshotSource(tx, {
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            guidelineVersionId: docCtx.guidelineVersionId,
            guidelineVersionNo: guidelineInfo.guideline.versionNo,
            uniquePropositionSetId: uniquePropositionSet.id,
            uniqueRelationSetId: committed.uniqueRelationSetId,
            adjudicationId: adjudication.id,
            frozenBy: op.userId,
            traceId: op.traceId,
          });
          const snapshot = await snapshotService.freeze(tx, source);

          const transition = await workflowPort.apply(
            tx,
            docCtx.taskDocumentId,
            'RELATION_ADJUDICATION_SUBMITTED',
            op.userId,
            { setId: committed.uniqueRelationSetId },
          );
          if (typeof taskDocumentQueryPort.switchActiveRelationSet === 'function') {
            await taskDocumentQueryPort.switchActiveRelationSet(tx, docCtx.taskDocumentId, committed.uniqueRelationSetId);
          }

          const data = {
            ok: true,
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            adjudicationId: adjudication.id,
            uniqueRelationSetId: committed.uniqueRelationSetId,
            snapshotId: snapshot ? snapshot.snapshotId : null,
            snapshotHash: snapshot ? snapshot.contentHash : null,
            relationCount: committed.relationCount,
            declareNoRelation,
            docStatus: transition.docStatus,
            taskStatus: transition.taskStatus,
            docVersion: transition.docVersion,
            replayed: false,
            adjudicatedAt: adjudicatedAt.toISOString(),
          };

          await auditService.record(tx, {
            eventType: 'RELATION_ADJUDICATION',
            action: 'relation.adjudication.submit',
            operatorId: op.userId,
            operatorRole: 'adjudicator',
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            entityType: 'adjudication',
            entityId: adjudication.id,
            before: { status: 'DRAFT' },
            after: {
              status: 'SUBMITTED',
              uniqueRelationSetId: committed.uniqueRelationSetId,
              snapshotId: data.snapshotId,
            },
            result: 'SUCCESS',
            traceId: op.traceId,
            ip: op.ip,
          });

          await txKernel.idempotencyStore.save(tx, {
            scope: 'RELATION_ADJUDICATION',
            scopeKey,
            idemKey: input.idempotencyKey,
            requestHash: reqHash,
            resultJson: data,
          });

          return ServiceResult.ok(data, op.traceId);
        });
        return result;
      } catch (err) {
        return failWithAudit(err, op, { ...auditCtx, taskId });
      }
    },

    /**
     * POST …/relation-adjudication/proposition-revisions —— 关系裁定期间修订唯一命题集（E08）。
     */
    async revisePropositionSet(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanAdjudicate({
        userId: op.userId,
        taskId,
        documentId,
        stage: 'RELATION',
        action: 'REVISE_PROPOSITION_SET',
      });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      const auditCtx = { eventType: 'RELATION_ADJUDICATION', action: 'relation.adjudication.revise-propositions' };
      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const docCtx = await lockDoc(tx, taskId, documentId);
          await permissionService.assertCanAdjudicate({
            userId: op.userId,
            taskId,
            documentId,
            stage: 'RELATION',
            action: 'REVISE_PROPOSITION_SET',
            inTx: true,
          });

          if (docCtx.docState !== 'RELATION_ADJUDICATING') {
            throw new DomainError(409, 'CONFLICT_STATE_NOT_RELATION_ADJUDICATING', { docState: docCtx.docState });
          }
          const changeReason = isNonEmptyString(input.changeReason) ? input.changeReason.trim() : '';
          if (changeReason.length < 10) {
            throw new DomainError(422, 'VALIDATION_REASON_TOO_SHORT', {
              issues: [
                {
                  bizCode: 'VALIDATION_REASON_TOO_SHORT',
                  field: 'changeReason',
                  minLength: 10,
                  actualLength: changeReason.length,
                  detail: '修订理由去空白后须 ≥10 字',
                },
              ],
            });
          }
          const adjudication = await adjudicationRepo.lockByRound(
            tx,
            docCtx.taskDocumentId,
            'RELATION',
            docCtx.currentRound,
          );
          if (adjudication && input.baseVersion !== undefined && input.baseVersion !== null) {
            if (Number(input.baseVersion) !== adjudication.version) {
              throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
                expected: Number(input.baseVersion),
                current: adjudication.version,
                field: 'baseVersion',
              });
            }
          }

          const revision = await annotationResultPort.reviseUniquePropositionSet(tx, {
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            adjudicationId: adjudication ? adjudication.id : null,
            roundNo: docCtx.currentRound,
            baseRevisionNo: input.baseRevisionNo,
            kind: input.kind || 'UPDATE_BOUNDARY',
            payload: input.payload || {},
            changeReason,
            operatorId: op.userId,
            traceId: op.traceId,
          });
          if (adjudication) {
            await adjudicationRepo.updateDraftOptimistic(tx, adjudication.id, adjudication.version, {
              uniquePropositionSetId: revision.uniquePropositionSetId,
            });
          }
          const transition = await workflowPort.apply(
            tx,
            docCtx.taskDocumentId,
            'PROPOSITION_SET_REVISED',
            op.userId,
            { setId: revision.uniquePropositionSetId },
          );

          const data = {
            ...revision,
            docStatus: transition.docStatus,
            taskStatus: transition.taskStatus,
            docVersion: transition.docVersion,
          };

          await auditService.record(tx, {
            eventType: 'RELATION_ADJUDICATION',
            action: 'relation.adjudication.revise-propositions',
            operatorId: op.userId,
            operatorRole: 'adjudicator',
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            entityType: 'adjudication',
            entityId: adjudication ? adjudication.id : null,
            before: null,
            after: {
              uniquePropositionSetId: revision.uniquePropositionSetId,
              revisionNo: revision.revisionNo,
              changeReason,
            },
            result: 'SUCCESS',
            traceId: op.traceId,
            ip: op.ip,
          });

          return ServiceResult.ok(data, op.traceId);
        });
        return result;
      } catch (err) {
        return failWithAudit(err, op, { ...auditCtx, taskId });
      }
    },

    /**
     * PUT …/relation-adjudication/diagram —— 保存裁定工作台草稿布局。
     */
    async saveWorkbenchDiagram(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanAdjudicate({
        userId: op.userId,
        taskId,
        documentId,
        stage: 'RELATION',
        action: 'SAVE_DRAFT',
      });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      const auditCtx = { eventType: 'RELATION_ADJUDICATION', action: 'relation.adjudication.diagram' };
      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const docCtx = await lockDoc(tx, taskId, documentId);
          await permissionService.assertCanAdjudicate({
            userId: op.userId,
            taskId,
            documentId,
            stage: 'RELATION',
            action: 'SAVE_DRAFT',
            inTx: true,
          });

          if (!RELATION_ADJ_EDITABLE_STATES.includes(docCtx.docState)) {
            throw new DomainError(409, 'CONFLICT_STATE_NOT_RELATION_ADJUDICATING', { docState: docCtx.docState });
          }
          const layoutJson = input.layoutJson;
          if (!layoutJson || typeof layoutJson !== 'object' || Array.isArray(layoutJson)) {
            throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
              issues: [
                { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'layoutJson', detail: 'layoutJson 必填' },
              ],
            });
          }
          const adjudication = await adjudicationRepo.findByRound(
            tx,
            docCtx.taskDocumentId,
            'RELATION',
            docCtx.currentRound,
          );
          if (!adjudication) {
            throw new DomainError(409, 'CONFLICT_DRAFT_NOT_FOUND', { detail: '尚无关系裁定草稿' });
          }
          const saved = await annotationResultPort.saveWorkbenchDiagram(tx, {
            taskDocumentId: docCtx.taskDocumentId,
            adjudicationId: adjudication.id,
            layoutJson,
            layoutVersion: input.layoutVersion,
            updatedBy: op.userId,
          });

          await auditService.record(tx, {
            eventType: 'RELATION_ADJUDICATION',
            action: 'relation.adjudication.diagram',
            operatorId: op.userId,
            operatorRole: 'adjudicator',
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            entityType: 'adjudication',
            entityId: adjudication.id,
            before: null,
            after: { layoutVersion: saved.layoutVersion },
            result: 'SUCCESS',
            traceId: op.traceId,
            ip: op.ip,
          });

          return ServiceResult.ok(saved, op.traceId);
        });
        return result;
      } catch (err) {
        return failWithAudit(err, op, { ...auditCtx, taskId });
      }
    },
  };
}

/* ==========================================================================
 * 2. ExpertReferralService
 * ========================================================================== */

/**
 * 构造 ExpertReferralService（设计表 5-3/6-3；专家线下，无专家账号）。
 *
 * @param {object} deps `{ pool, http, txKernel, permissionService, auditService,
 *   taskDocumentQueryPort, workflowPort, adjudicationRepo, adjudicationItemRepo, expertReferralRepo }`
 */
function createExpertReferralService(deps = {}) {
  const {
    pool,
    http,
    txKernel,
    permissionService,
    auditService,
    taskDocumentQueryPort,
    adjudicationRepo,
    adjudicationItemRepo,
    expertReferralRepo,
  } = deps;
  if (!http) throw new TypeError('createExpertReferralService requires kernel http helpers');
  if (!expertReferralRepo || !adjudicationRepo) {
    throw new TypeError('createExpertReferralService requires adjudication repos');
  }
  const { ServiceResult, DomainError } = http;

  /** 专家争议占位条目的理由（DB CHECK 要求非 AUTO_PASS 理由去空白 ≥10 字）。 */
  function referralItemReason(...parts) {
    const text = parts
      .filter((p) => typeof p === 'string' && p.trim() !== '')
      .map((p) => p.trim())
      .join(' — ');
    const base = text === '' ? '专家争议记录（自动生成条目）' : `${text}（专家争议条目）`;
    return base.slice(0, 500);
  }

  async function deniedFromPrecheck(pre, op, ctx = {}) {
    if (pre.httpStatus === 403 || pre.httpStatus === 401) {
      await auditAccessDenied(auditService, pool, {
        operatorId: op.userId,
        taskId: ctx.taskId === undefined ? null : ctx.taskId,
        taskDocumentId: ctx.taskDocumentId === undefined ? null : ctx.taskDocumentId,
        entityType: 'expert_referral',
        entityId: ctx.entityId === undefined ? null : ctx.entityId,
        traceId: op.traceId,
        ip: op.ip,
        after: { bizCode: pre.bizCode },
      });
    }
    return ServiceResult.fail(pre.httpStatus, pre.bizCode, pre.message, pre.data, op.traceId);
  }

  const toVO = (row) => ({
    referralId: row.id,
    status: row.status,
    targetKey: row.targetKey,
    disputePoint: row.disputePoint,
    question: row.question,
    deadlineAt: toIso(row.deadlineAt),
    conclusion: row.conclusion,
    attachmentPath: row.attachmentPath,
    resolvedBy: row.resolvedBy,
    resolvedAt: toIso(row.resolvedAt),
  });

  const service = {
    /**
     * POST …/relation-adjudication/expert-referrals —— 登记 / 回填 / 撤回专家争议。
     */
    async createOrBackfill(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanAdjudicate({
        userId: op.userId,
        taskId,
        documentId,
        stage: 'RELATION',
        action: 'SUBMIT',
      });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId });

      const opKind = input.op;
      const actionName =
        opKind === 'BACKFILL'
          ? 'expert.referral.backfill'
          : opKind === 'WITHDRAW'
            ? 'expert.referral.withdraw'
            : 'expert.referral.create';

      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const locked = await taskDocumentQueryPort.lockTaskDocument(tx, taskId, documentId);
          if (!locked) throw new DomainError(404, 'NOT_FOUND_TASK_DOCUMENT', { taskId, documentId });
          await permissionService.assertCanAdjudicate({
            userId: op.userId,
            taskId,
            documentId,
            stage: 'RELATION',
            action: 'SUBMIT',
            inTx: true,
          });
          const taskDocumentId = locked.id;
          // T10：任务专家裁决开关关闭 → 409 CONFLICT_EXPERT_REFERRAL_DISABLED（不写任何数据）
          if (typeof taskDocumentQueryPort.getTask === 'function') {
            const task = await taskDocumentQueryPort.getTask(tx, taskId);
            if (!task || task.expertReferralEnabled !== true) {
              throw new DomainError(409, 'CONFLICT_EXPERT_REFERRAL_DISABLED', { taskId });
            }
          }
          const adjudication = await adjudicationRepo.findByRound(tx, taskDocumentId, 'RELATION', locked.currentRound);
          if (!adjudication) {
            throw new DomainError(409, 'CONFLICT_DRAFT_NOT_FOUND', { detail: '尚无关系裁定草稿' });
          }

          let referral;
          if (opKind === 'CREATE') {
            if (!isNonEmptyString(input.targetKey) || !isNonEmptyString(input.disputePoint) || !isNonEmptyString(input.question)) {
              throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
                issues: [
                  { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'targetKey', detail: 'targetKey 必填' },
                  { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'disputePoint', detail: 'disputePoint 必填' },
                  { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'question', detail: 'question 必填' },
                ],
              });
            }
            const referralId = await expertReferralRepo.insert(tx, {
              taskDocumentId,
              adjudicationId: adjudication.id,
              targetKey: input.targetKey,
              disputePoint: input.disputePoint,
              question: input.question,
              status: 'PENDING',
              deadlineAt: input.deadlineAt === undefined ? null : new Date(input.deadlineAt),
              createdBy: op.userId,
            });
            referral = await expertReferralRepo.findById(tx, referralId);
            if (adjudicationItemRepo && typeof adjudicationItemRepo.upsertReferralItem === 'function') {
              await adjudicationItemRepo.upsertReferralItem(tx, {
                adjudicationId: adjudication.id,
                itemType: 'RELATION',
                targetKey: input.targetKey,
                action: 'EXPERT_REF',
                expertReferralId: referralId,
                reason: referralItemReason(input.disputePoint, input.question),
                createdBy: op.userId,
              });
            }
          } else if (opKind === 'BACKFILL') {
            const referralId = Number(input.referralId);
            const existing = await expertReferralRepo.findById(tx, referralId);
            if (!existing) throw new DomainError(404, 'NOT_FOUND_TASK_DOCUMENT', { referralId });
            if (existing.status !== 'PENDING' && existing.status !== 'SUSPENDED') {
              throw new DomainError(409, 'CONFLICT_REFERRAL_STATE', { status: existing.status });
            }
            if (!isNonEmptyString(input.conclusion)) {
              throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
                issues: [
                  { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'conclusion', detail: 'conclusion 必填' },
                ],
              });
            }
            const affected = await expertReferralRepo.updateStatus(tx, referralId, existing.status, {
              status: 'RESOLVED',
              conclusion: input.conclusion,
              attachmentPath: input.attachmentPath === undefined ? null : input.attachmentPath,
              resolvedBy: op.userId,
              resolvedAt: new Date(),
            });
            if (affected === 0) throw new DomainError(409, 'CONFLICT_REFERRAL_STATE', { referralId });
            referral = await expertReferralRepo.findById(tx, referralId);
            if (adjudicationItemRepo && typeof adjudicationItemRepo.upsertReferralItem === 'function') {
              await adjudicationItemRepo.upsertReferralItem(tx, {
                adjudicationId: adjudication.id,
                itemType: 'RELATION',
                targetKey: existing.targetKey,
                action: 'EXPERT_RESOLVED',
                expertReferralId: referralId,
                reason: referralItemReason(input.conclusion),
                createdBy: op.userId,
              });
            }
          } else if (opKind === 'WITHDRAW') {
            const referralId = Number(input.referralId);
            const existing = await expertReferralRepo.findById(tx, referralId);
            if (!existing) throw new DomainError(404, 'NOT_FOUND_TASK_DOCUMENT', { referralId });
            if (existing.status !== 'PENDING' && existing.status !== 'SUSPENDED') {
              throw new DomainError(409, 'CONFLICT_REFERRAL_STATE', { status: existing.status });
            }
            const affected = await expertReferralRepo.updateStatus(tx, referralId, existing.status, {
              status: 'WITHDRAWN',
              resolvedBy: op.userId,
              resolvedAt: new Date(),
            });
            if (affected === 0) throw new DomainError(409, 'CONFLICT_REFERRAL_STATE', { referralId });
            referral = await expertReferralRepo.findById(tx, referralId);
          } else {
            throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
              issues: [
                {
                  bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
                  field: 'op',
                  detail: 'op 必须为 CREATE|BACKFILL|WITHDRAW',
                },
              ],
            });
          }

          await auditService.record(tx, {
            eventType: 'EXPERT_BACKFILL',
            action: actionName,
            operatorId: op.userId,
            operatorRole: 'adjudicator',
            taskId,
            taskDocumentId,
            entityType: 'expert_referral',
            entityId: referral.id,
            before: null,
            after: { status: referral.status, targetKey: referral.targetKey },
            result: 'SUCCESS',
            traceId: op.traceId,
            ip: op.ip,
          });

          return ServiceResult.ok(toVO(referral), op.traceId);
        });
        return result;
      } catch (err) {
        if (!(err instanceof DomainError)) throw err;
        if (err.status === 409 || err.status === 422) {
          await auditBusinessFailure(auditService, pool, {
            eventType: 'EXPERT_BACKFILL',
            action: actionName,
            operatorId: op.userId,
            operatorRole: 'adjudicator',
            taskId,
            entityType: 'expert_referral',
            entityId: null,
            before: null,
            after: { bizCode: err.bizCode, data: err.data },
            result: err.status === 409 ? 'DENIED' : 'FAILED',
            traceId: op.traceId,
            ip: op.ip,
          });
        }
        return ServiceResult.fail(err.status, err.bizCode, err.message, err.data, op.traceId);
      }
    },

    /** 撤回争议登记（op='WITHDRAW' 的方法化入口）。 */
    async withdraw(taskId, documentId, operator, referralId) {
      return service.createOrBackfill(taskId, documentId, operator, { op: 'WITHDRAW', referralId });
    },
  };
  return service;
}

/* ==========================================================================
 * 3. PendingBlockChecker
 * ========================================================================== */

/**
 * 构造 PendingBlockChecker（阻断集合聚合）。
 *
 * 只读（经 `annotationReadPort` / `expertReferralRepo`），不写库、不写审计。
 * `PENDING_RELABEL` / `PENDING_TIE` 阻断提交（409 CONFLICT_PENDING_ITEMS）；
 * `PENDING_REMAP` 不阻断（只进 WorkspaceWarning）；未结专家争议（PENDING）阻断。
 *
 * @param {object} deps `{ annotationReadPort, expertReferralRepo }`
 * @returns {{collect: Function}} PendingBlockChecker
 */
function createPendingBlockChecker(deps = {}) {
  const { annotationReadPort, expertReferralRepo } = deps;
  if (!annotationReadPort) throw new TypeError('createPendingBlockChecker requires annotationReadPort');

  return {
    /**
     * @param {object} conn
     * @param {number} taskDocumentId
     * @param {number} roundNo
     * @returns {Promise<object[]>} BlockingItem[]
     */
    async collect(conn, taskDocumentId, roundNo) {
      const pending = await annotationReadPort.collectPendingRelations(conn, taskDocumentId, roundNo);
      const items = [];
      // 同一 (kind, targetKey) 归并为一个阻断项（relationIds 聚合；TC-UC12-06 多版本同 dedupKey）
      const byKey = new Map();
      for (const row of pending) {
        const kind = row.status === 'PENDING_TIE' ? 'PENDING_TIE' : 'PENDING_RELABEL';
        const targetKey = row.targetKey === undefined || row.targetKey === null ? '' : String(row.targetKey);
        const groupKey = `${kind}\u0000${targetKey}`;
        let item = byKey.get(groupKey);
        if (!item) {
          item = {
            kind,
            targetKey,
            relationIds: [],
            versionIds: [],
            status: row.status,
            reason: row.reason,
          };
          byKey.set(groupKey, item);
          items.push(item);
        }
        if (!item.relationIds.includes(Number(row.relationId))) item.relationIds.push(Number(row.relationId));
        if (!item.versionIds.includes(Number(row.versionId))) item.versionIds.push(Number(row.versionId));
      }
      if (expertReferralRepo) {
        const referrals = await expertReferralRepo.listByDocument(conn, taskDocumentId, roundNo);
        for (const referral of referrals) {
          // PENDING 与 SUSPENDED（超时挂起只置状态、仍阻断提交，TC-UC12-10b）
          if (referral.status === 'PENDING' || referral.status === 'SUSPENDED') {
            items.push({
              kind: 'PENDING_EXPERT',
              targetKey: referral.targetKey,
              relationIds: [],
              referralId: referral.id,
              status: referral.status,
              deadlineAt: toIso(referral.deadlineAt),
              reason: referral.disputePoint,
            });
          }
        }
      }
      return items;
    },
  };
}

module.exports = {
  createAdjudicationService,
  createExpertReferralService,
  createPendingBlockChecker,
  PROPOSITION_ITEM_ACTIONS,
  RELATION_ITEM_ACTIONS,
};
