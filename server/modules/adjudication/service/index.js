'use strict';

const { notImplemented } = require('../../shared/notImplemented');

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
 * - 规则不复制：条目校验的区间/类型规则复用 `server/domain/proposition`；关系结构用
 *    `RelationValidator.validate(stage:'F4', mode:'SUBMIT')`；图示/角色用
 *    `DiagramConsistencyChecker.check(stage:'F4')`；差异度用 `computeRelationStructureGranularity`
 *    （只提示不阻断，`blocking:false`）；
 * - 422 校验失败 `data` 形状（spec §2.4）：条目类 `{issues: ValidationIssue[]}`（顶层
 *    `bizCode = issues[0].bizCode`）；关系结构类 `ValidationReport`；图示类 `DiagramCheckReport`；
 * - 审计（spec §3.6）：成功同事务 `auditService.record(tx, event)`；失败/拒绝
 *    `recordDeniedOutsideTx(pool, event)`；401/403 → ACCESS_DENIED / access.denied / DENIED；
 *    409 CONFLICT_PENDING_ITEMS → REJECTED；其余 409 → DENIED；422/500 → FAILED。
 */

/* ==========================================================================
 * 1. AdjudicationService
 * ========================================================================== */

/**
 * 构造 AdjudicationService。
 *
 * T9/T10 落地时从 deps 取用：`{ pool, http, txKernel, permissionService, auditService,
 *   snapshotService, taskAccessPort, taskDocumentQueryPort, workflowPort, guideQueryPort,
 *   annotationQueryPort, annotationReadPort, annotationResultPort, adjudicationRepo,
 *   adjudicationItemRepo, expertReferralRepo, pendingBlockChecker }`
 *
 * @param {object} [deps]
 * @returns {object} AdjudicationService
 */
function createAdjudicationService(deps = {}) {
  void deps; // 骨架期占位：T9/T10 落地时使用

  return {
    /* ---------------- 命题裁定（T9，UC-11） ---------------- */

    /**
     * GET /tasks/:taskId/documents/:documentId/proposition-adjudication/workspace
     * 只读并排工作台：不触发 E04、不改状态、不写审计。
     *
     * @param {number} taskId
     * @param {number} documentId
     * @param {number} operatorId
     * @param {{includeGranularityHint?:boolean}} [opts]
     * @returns {Promise<object>} ServiceResult<PropositionWorkspaceDTO>
     *   403 FORBIDDEN_NOT_MEMBER / FORBIDDEN_NOT_ADJUDICATOR / FORBIDDEN_INDEPENDENCE；
     *   409 CONFLICT_STATE_NOT_PROPOSITION_ADJUDICATING
     */
    async getPropositionWorkspace(taskId, documentId, operatorId, opts) {
      return notImplemented('adjudication.AdjudicationService.getPropositionWorkspace', 'T9');
    },

    /**
     * PUT …/proposition-adjudication/draft —— 保存命题裁定草稿（首存触发 E04 PROPOSITION_ADJUDICATION_OPENED）。
     * 不写幂等表；`baseVersion` 乐观锁（0 → 建草稿行）。
     *
     * @param {{baseVersion:number, basedOnVersionIds?:number[], expectedDocVersion?:number,
     *   items:object[]}} cmd
     * @returns {Promise<object>} ServiceResult<DraftSaveVO>
     *   422 VALIDATION_ITEMS_INCOMPLETE / VALIDATION_REASON_TOO_SHORT / VALIDATION_ACTION_NOT_ALLOWED /
     *   VALIDATION_OVERLAP / VALIDATION_OUT_OF_RANGE / VALIDATION_NOT_VERBATIM /
     *   VALIDATION_ELEMENT_TYPE_NOT_ALLOWED；409 状态/版本；
     *   审计 PROPOSITION_ADJUDICATION / proposition.adjudication.draft
     */
    async savePropositionDecisions(taskId, documentId, operatorId, cmd) {
      return notImplemented('adjudication.AdjudicationService.savePropositionDecisions', 'T9');
    },

    /**
     * POST …/proposition-adjudication/submit —— 提交命题裁定（E07 → RELATION_ANNOTATING）。
     * `Idempotency-Key` 必填（scope PROPOSITION_ADJUDICATION、scopeKey String(taskDocumentId)）；
     * 经 `annotationResultPort.commitUniquePropositionSet` 落唯一命题集与映射；
     * `PENDING_REMAP` 不阻断（仅 warnings）。
     *
     * @param {{idempotencyKey:string, baseVersion:number, basedOnVersionIds?:number[],
     *   expectedDocVersion?:number, items:object[]}} cmd
     * @returns {Promise<object>} ServiceResult<PropositionAdjudicationResultVO>（spec §2.4）
     *   {ok, taskId, taskDocumentId, adjudicationId, uniquePropositionSetId, revisionNo,
     *    propositionCount, mappingCount, mappingPendingCount, docStatus:'RELATION_ANNOTATING',
     *    taskStatus, docVersion, replayed, adjudicatedAt}；
     *   审计 PROPOSITION_ADJUDICATION / proposition.adjudication.submit
     */
    async submitPropositionAdjudication(taskId, documentId, operatorId, cmd) {
      return notImplemented('adjudication.AdjudicationService.submitPropositionAdjudication', 'T9');
    },

    /**
     * POST …/proposition-adjudication/reopen-personal-finalization —— 重开个人定版（E05 → PROP_ADJ_SUSPENDED）。
     * 旧命题版 SUPERSEDED、新 DRAFT(version_no+1)、adjudications.status='SUSPENDED'；
     * 全部标注人重新 FROZEN 后 E06 回 PENDING_PROPOSITION_ADJUDICATION。
     *
     * @param {{annotatorId:number, reason:string, expectedDocVersion?:number}} cmd
     * @returns {Promise<object>} ServiceResult<ReopenResultVO>
     *   {taskDocumentId, annotatorId, newPropositionVersionId, docStatus, docVersion}
     *   403 FORBIDDEN_NOT_ADJUDICATOR；409 状态/版本；422 VALIDATION_REASON_TOO_SHORT（<10 字）；
     *   审计 PROPOSITION_FINALIZE / proposition.adjudication.reopen
     */
    async reopenPersonalFinalization(taskId, documentId, operatorId, cmd) {
      return notImplemented('adjudication.AdjudicationService.reopenPersonalFinalization', 'T9');
    },

    /* ---------------- 关系裁定（T10，UC-12） ---------------- */

    /**
     * GET /tasks/:taskId/documents/:documentId/relation-adjudication/workspace
     * 只读并排工作台：已裁定仍 200 且 `editable=false`；不改状态、不写审计。
     *
     * @param {{includeGranularityHint?:boolean}} [opts]
     * @returns {Promise<object>} ServiceResult<RelationWorkspaceDTO>
     *   403 三分支；409 CONFLICT_STATE_NOT_RELATION_ADJUDICATING（TC-UC12-01/07a/07b/08 等）
     */
    async getRelationWorkspace(taskId, documentId, operatorId, opts) {
      return notImplemented('adjudication.AdjudicationService.getRelationWorkspace', 'T10');
    },

    /**
     * PUT …/relation-adjudication/draft —— 保存关系裁定草稿。
     * `baseVersion:0` 建 DRAFT 行 version=1 并触发 E11 RELATION_ADJUDICATION_OPENED；草稿不写幂等表。
     *
     * @param {{baseVersion:number, basedOnVersionIds?:number[], expectedDocVersion?:number,
     *   items:object[]}} cmd
     * @returns {Promise<object>} ServiceResult<DraftSaveVO>
     *   422 条目类 issues；409 状态/版本；审计 RELATION_ADJUDICATION / relation.adjudication.draft
     */
    async saveRelationDecisions(taskId, documentId, operatorId, cmd) {
      return notImplemented('adjudication.AdjudicationService.saveRelationDecisions', 'T10');
    },

    /**
     * POST …/relation-adjudication/submit —— 提交关系裁定（E12 → ADJUDICATED）。
     * 顺序（spec §3.4）：幂等键 422 → 事务/锁 → 权限复检 403 → 幂等 find → 状态/版本 409 →
     * 阻断集合 409 CONFLICT_PENDING_ITEMS（审计 REJECTED）→ 条目校验 422 → 关系结构 F4 422 →
     * 图示/角色硬校验 422 → 唯一关系集/快照冻结/状态迁移/审计 → 提交。
     * 无草稿 → 409 CONFLICT_DRAFT_NOT_FOUND；迟到版本 → 409 CONFLICT_STATE_NOT_RELATION_ADJUDICATING；
     * TC-UC12-16：AUTO_PASS 携带 reason → 422 VALIDATION_ACTION_NOT_ALLOWED
     * （issues[0] = {bizCode, itemKey, targetKey, field:'reason', detail, action:'AUTO_PASS',
     * reason:'must be empty'}）。
     *
     * @param {{idempotencyKey:string, baseVersion:number, basedOnVersionIds?:number[],
     *   expectedDocVersion?:number, items:object[], declareNoRelation:boolean,
     *   noRelationReason?:string}} cmd
     * @returns {Promise<object>} ServiceResult<RelationAdjudicationResultVO>
     *   {ok:true, taskId, taskDocumentId, adjudicationId, uniqueRelationSetId, snapshotId, snapshotHash,
     *    relationCount, declareNoRelation, docStatus:'ADJUDICATED', taskStatus, docVersion, replayed,
     *    adjudicatedAt}
     *   成功审计 RELATION_ADJUDICATION / relation.adjudication.submit；pending 409 审计
     *   RELATION_ADJUDICATION / relation.adjudication.rejected
     */
    async submitRelationAdjudication(taskId, documentId, operatorId, cmd) {
      return notImplemented('adjudication.AdjudicationService.submitRelationAdjudication', 'T10');
    },

    /**
     * POST …/relation-adjudication/proposition-revisions —— 关系裁定期间修订唯一命题集（E08）。
     * 仅 doc_state='RELATION_ADJUDICATING'；`changeReason` ≥10 字；
     * 经 `annotationResultPort.reviseUniquePropositionSet` 与 `switchActivePropositionSet`；
     * RESOLVE_RELABEL 清零。
     *
     * @param {{baseVersion:number, baseRevisionNo:number, kind?:string, payload?:object,
     *   changeReason:string}} cmd
     * @returns {Promise<object>} ServiceResult<RevisionResultVO>
     *   422 VALIDATION_REASON_TOO_SHORT / issues；409 CONFLICT_VERSION_STALE /
     *   CONFLICT_STATE_TRANSITION_NOT_ALLOWED；审计 RELATION_ADJUDICATION /
     *   relation.adjudication.revise-propositions
     */
    async revisePropositionSet(taskId, documentId, operatorId, cmd) {
      return notImplemented('adjudication.AdjudicationService.revisePropositionSet', 'T10');
    },

    /**
     * PUT …/relation-adjudication/diagram —— 保存裁定工作台草稿布局（owner_type='ADJUDICATION_DRAFT'）。
     * 经 `annotationResultPort.saveWorkbenchDiagram`；不写幂等表；
     * 审计 RELATION_ADJUDICATION / relation.adjudication.diagram。
     *
     * @param {{layoutJson:object, layoutVersion?:number}} cmd
     * @returns {Promise<object>} ServiceResult<WorkbenchDiagramVO>
     *   409 状态 / CONFLICT_DRAFT_NOT_FOUND / CONFLICT_VERSION_STALE；
     *   422 VALIDATION_REQUIRED_FIELD_MISSING
     */
    async saveWorkbenchDiagram(taskId, documentId, operatorId, cmd) {
      return notImplemented('adjudication.AdjudicationService.saveWorkbenchDiagram', 'T10');
    },
  };
}

/* ==========================================================================
 * 2. ExpertReferralService
 * ========================================================================== */

/**
 * 构造 ExpertReferralService（设计表 5-3/6-3；专家线下，无专家账号）。
 *
 * T10 落地时从 deps 取用：`{ pool, http, txKernel, permissionService, auditService,
 *   taskAccessPort, taskDocumentQueryPort, workflowPort, adjudicationItemRepo, expertReferralRepo }`
 *
 * @param {object} [deps]
 * @returns {{createOrBackfill: Function, withdraw: Function}} ExpertReferralService
 */
function createExpertReferralService(deps = {}) {
  void deps; // 骨架期占位：T10 落地时使用

  return {
    /**
     * POST …/relation-adjudication/expert-referrals —— 登记 / 回填专家争议。
     *
     * @param {number} taskId
     * @param {number} documentId
     * @param {number} operatorId
     * @param {{op:'CREATE', targetKey:string, disputePoint:string, question:string}
     *   | {op:'BACKFILL', referralId:number, conclusion:string, attachmentPath?:string}
     *   | {op:'WITHDRAW', referralId:number}} cmd
     * @returns {Promise<object>} ServiceResult<ExpertReferralVO>
     *   {referralId, status:'PENDING'|'SUSPENDED'|'RESOLVED'|'WITHDRAWN', targetKey, disputePoint,
     *    question, deadlineAt, conclusion?, resolvedBy?, resolvedAt?}
     *   403 三分支；409 CONFLICT_EXPERT_REFERRAL_DISABLED / CONFLICT_REFERRAL_STATE；
     *   422 VALIDATION_REQUIRED_FIELD_MISSING；
     *   审计 EXPERT_BACKFILL / expert.referral.create|backfill|withdraw（超时只置 SUSPENDED）
     */
    async createOrBackfill(taskId, documentId, operatorId, cmd) {
      return notImplemented('adjudication.ExpertReferralService.createOrBackfill', 'T10');
    },

    /**
     * 撤回争议登记（同一端点 op='WITHDRAW' 的服务方法化入口，审计 action expert.referral.withdraw）。
     *
     * @param {number} referralId
     * @returns {Promise<object>} ServiceResult<ExpertReferralVO>
     */
    async withdraw(taskId, documentId, operatorId, referralId) {
      return notImplemented('adjudication.ExpertReferralService.withdraw', 'T10');
    },
  };
}

/* ==========================================================================
 * 3. PendingBlockChecker
 * ========================================================================== */

/**
 * 构造 PendingBlockChecker（设计表 5-3；阻断集合聚合）。
 *
 * 只读（经 `annotationReadPort` / `expertReferralRepo`），不写库、不写审计。
 * `PENDING_RELABEL` / `PENDING_TIE` 阻断提交（409 CONFLICT_PENDING_ITEMS）；
 * `PENDING_REMAP` 不阻断（只进 WorkspaceWarning）；未结专家争议（PENDING，未超时）阻断。
 *
 * @param {object} [deps] T10 落地时取用 `{ annotationReadPort, expertReferralRepo }`
 * @returns {{collect: Function}} PendingBlockChecker
 */
function createPendingBlockChecker(deps = {}) {
  void deps; // 骨架期占位：T10 落地时使用

  return {
    /**
     * @param {object} conn
     * @param {number} taskDocumentId
     * @param {number} roundNo
     * @returns {Promise<object[]>} BlockingItem[]
     *   `{kind:'PENDING_RELABEL'|'PENDING_TIE'|'PENDING_EXPERT', targetKey, relationIds,
     *     versionIds?, referralId?, status?, deadlineAt?, reason}`
     */
    async collect(conn, taskDocumentId, roundNo) {
      return notImplemented('adjudication.PendingBlockChecker.collect', 'T10');
    },
  };
}

module.exports = {
  createAdjudicationService,
  createExpertReferralService,
  createPendingBlockChecker,
};
