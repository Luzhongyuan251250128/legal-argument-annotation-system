'use strict';

const { notImplemented } = require('../../shared/notImplemented');

/**
 * annotation 模块应用服务层。包含四组对象（设计表 6-3/6-4，spec §1.1）：
 *
 * 1. AnnotationService：个人命题/关系版本读写、定版、提交、标注布局（T7/T8）；
 * 2. AnnotationQueryPort（只读端口，6 方法；消费方 adjudication / export / teaching，T8/T11）；
 * 3. AnnotationReadPort（轻量读模型，2 方法；消费方 adjudication 的 PendingBlockChecker / validateItems，T8/T10）；
 * 4. AnnotationResultPort（结果集**唯一写通道**，6 方法，内部由 FinalSetBuilder 实现；消费方 adjudication，T8/T10）。
 *
 * 分层约束（ADR-02 / spec §1.2、ADR-05/07）：service 只编排 + withTransaction + 调端口与共享 domain；
 * 不写 SQL；不复制领域规则——命题重叠/映射用 `server/domain/proposition`（OverlapPolicy、
 * PropositionMappingPolicy、CharRange），关系校验/判重/嵌套/J-M 用 `server/domain/relation`
 * （RelationValidator.validate、RelationKeyPolicy），图示/角色用 `server/domain/diagram`
 * （DiagramConsistencyChecker.check / deriveRoles），差异度用 `server/domain/granularity`。
 * 字符索引一律 UTF-16 码元闭开区间 `[start,end)`，以 `documents.text_length_utf16` 为基准。
 *
 * 审计（spec §3.6）：标注类端点除 401/403（ACCESS_DENIED）外不写业务审计；
 * 仅 `POST …/proposition-versions/finalize` 写 PROPOSITION_FINALIZE / proposition.finalize。
 */

/* ==========================================================================
 * 1. AnnotationService —— 标注端点（spec §2.2(e)/(f)，T7/T8）
 * ========================================================================== */

/**
 * 构造 AnnotationService。
 *
 * T7/T8 落地时从 deps 取用：`{ pool, http, txKernel, permissionService, auditService,
 *   taskAccessPort, taskDocumentQueryPort, workflowPort, guideQueryPort, annotationVersionRepo,
 *   propositionRepo, relationRepo, finalSetRepo, diagramLayoutRepo, annotationResultPort }`
 *
 * @param {object} [deps]
 * @returns {object} AnnotationService
 */
function createAnnotationService(deps = {}) {
  void deps; // 骨架期占位：T7/T8 落地时使用

  return {
    /**
     * GET /tasks/:taskId/documents/:documentId/proposition-versions/current
     * 返回当前用户本轮命题版本（无则返回空草稿视图，不建行）。
     *
     * @param {number} taskId
     * @param {number} documentId
     * @param {number} operatorId
     * @returns {Promise<object>} ServiceResult<PropositionVersionDTO>
     *   403 FORBIDDEN_NOT_MEMBER / FORBIDDEN_NOT_ANNOTATOR
     */
    async getPropositionVersion(taskId, documentId, operatorId) {
      return notImplemented('annotation.AnnotationService.getPropositionVersion', 'T7');
    },

    /**
     * PUT /tasks/:taskId/documents/:documentId/proposition-versions/current
     * 保存命题草稿（首次保存触发 E02 PROPOSITION_DRAFT_SAVED）；不写幂等表。
     *
     * @param {{baseVersion:number, expectedDocVersion?:number,
     *   propositions:{propCode?:string, text?:string, start:number, end:number,
     *   primaryTypeId?:number, secondaryTypeId?:number}[]}} cmd
     * @returns {Promise<object>} ServiceResult<PropositionVersionDTO>
     *   422 VALIDATION_OVERLAP / VALIDATION_OUT_OF_RANGE / VALIDATION_NOT_VERBATIM /
     *   VALIDATION_TYPE_MISSING / VALIDATION_ELEMENT_TYPE_NOT_ALLOWED；
     *   409 CONFLICT_VERSION_STALE / CONFLICT_STATE_TRANSITION_NOT_ALLOWED
     */
    async savePropositionDraft(taskId, documentId, operatorId, cmd) {
      return notImplemented('annotation.AnnotationService.savePropositionDraft', 'T7');
    },

    /**
     * POST /tasks/:taskId/documents/:documentId/proposition-versions/finalize
     * 命题定版（E03 PROPOSITION_FINALIZED）；`Idempotency-Key` 必填，scope PROPOSITION_FINALIZE、
     * scopeKey String(taskDocumentId)；审计 PROPOSITION_FINALIZE / proposition.finalize。
     *
     * @param {{idempotencyKey:string, baseVersion:number}} cmd
     * @returns {Promise<object>} ServiceResult<PropositionVersionDTO>
     *   422 VALIDATION_IDEMPOTENCY_KEY_REQUIRED；409 CONFLICT_VERSION_STALE /
     *   CONFLICT_IDEMPOTENCY_KEY_REUSED；success `replayed` 语义按幂等记录
     */
    async finalizePropositionVersion(taskId, documentId, operatorId, cmd) {
      return notImplemented('annotation.AnnotationService.finalizePropositionVersion', 'T7');
    },

    /**
     * GET/PUT /tasks/:taskId/documents/:documentId/relation-versions/current（读）。
     * @returns {Promise<object>} ServiceResult<PropositionVersionDTO>（stage='RELATION'）
     */
    async getRelationVersion(taskId, documentId, operatorId) {
      return notImplemented('annotation.AnnotationService.getRelationVersion', 'T8');
    },

    /**
     * PUT …/relation-versions/current（保存关系草稿；E09 首次保存 / E15 后续保存）。
     * 结构校验用 RelationValidator.validate(stage:'F3', mode:'SAVE')：结构错 422、J/M 仅 warnings。
     *
     * @param {{baseVersion:number, expectedDocVersion?:number, relations:object[],
     *   declareNoRelation?:boolean, noRelationReason?:string}} cmd
     * @returns {Promise<object>} ServiceResult<PropositionVersionDTO>
     */
    async saveRelationDraft(taskId, documentId, operatorId, cmd) {
      return notImplemented('annotation.AnnotationService.saveRelationDraft', 'T8');
    },

    /**
     * POST …/relation-versions/submit（E10 RELATION_VERSION_SUBMITTED）。
     * `Idempotency-Key` 必填（scope RELATION_VERSION_SUBMIT、scopeKey String(taskDocumentId)）；
     * RelationValidator.validate(stage:'F3', mode:'SUBMIT') 无结构错才可提交；
     * 关系裁定阶段迟到版本一律 409 CONFLICT_STATE_NOT_RELATION_ADJUDICATING；不写业务审计。
     *
     * @param {{idempotencyKey:string, annotationVersionId?:number, versionNo?:number,
     *   expectedDocVersion?:number, relations:object[], declareNoRelation:boolean,
     *   noRelationReason?:string}} cmd
     * @returns {Promise<object>} ServiceResult<RelationVersionSubmitVO>
     *   {annotationVersionId, versionNo, status:'SUBMITTED', relationCount, docStatus, docVersion}
     */
    async submitRelationVersion(taskId, documentId, operatorId, cmd) {
      return notImplemented('annotation.AnnotationService.submitRelationVersion', 'T8');
    },

    /**
     * PUT /tasks/:taskId/documents/:documentId/annotation-diagram（spec §2.2(e)）。
     * 按 doc_state 判定阶段 owner（命题草稿期 → 命题版本；关系标注期 → 关系版本），
     * 写 diagram_layouts(owner_type='ANNOTATION_VERSION', owner_id=annotationVersionId)；
     * `layoutVersion` 乐观锁（首次/0 → 1，失配 409 CONFLICT_VERSION_STALE field:'layoutVersion'）；
     * F3 图示告警不阻断；不写幂等表、不写审计。
     *
     * @param {{layoutJson:{nodes:{key:string,x:number,y:number}[], edges:{from:string,to:string,type:string}[],
     *   canvasW?:number, canvasH?:number, zoom?:number}, layoutVersion?:number}} cmd
     * @returns {Promise<object>} ServiceResult<AnnotationDiagramVO>
     *   {layoutJson, layoutVersion, diagramHash?, savedAt}
     */
    async saveAnnotationDiagram(taskId, documentId, operatorId, cmd) {
      return notImplemented('annotation.AnnotationService.saveAnnotationDiagram', 'T8');
    },

    /**
     * GET /tasks/:taskId/documents/:documentId/review（spec §2.2(f)，只读并排评审）。
     * 复用与 workspace.columns 同构的 columns 结构（不返回旧 cutComparison/diffRatio/threshold）；
     * 不改状态、不写审计、无幂等键。旧 `GET /tasks/:id/review` 归 P3 读路径批 410。
     *
     * @returns {Promise<object>} ServiceResult<{taskId, taskDocumentId, documentId, stage, docState,
     *   docVersion, currentRound, guidelineVersionId, guidelineVersionNo, singleVersionFlag, columns}>
     */
    async getReview(taskId, documentId, operatorId) {
      return notImplemented('annotation.AnnotationService.getReview', 'T8');
    },
  };
}

/* ==========================================================================
 * 2. AnnotationQueryPort —— 只读端口（表 6-4，6 方法）
 * ========================================================================== */

/**
 * 构造 AnnotationQueryPort（消费方 adjudication / export 的 ResultQueryService / teaching）。
 * 只读、只用调用方 conn；不开启事务、不改状态、不写审计；不存在返回 null。
 *
 * @param {object} [deps] T8/T11 落地时取用 `{ finalSetRepo, relationRepo, diagramLayoutRepo }`
 * @returns {object} AnnotationQueryPort
 */
function createAnnotationQueryPort(deps = {}) {
  void deps; // 骨架期占位：T8 落地时使用

  return {
    /** @returns {Promise<object|null>} 当前 FORMED 唯一命题集（含 unique_propositions 与映射） */
    async getFormedPropositionSet(conn, taskDocumentId) {
      return notImplemented('annotation.AnnotationQueryPort.getFormedPropositionSet', 'T8');
    },

    /** @returns {Promise<object[]>} 本轮已提交（SUBMITTED/FROZEN）关系版本（并排列） */
    async listSubmittedRelationVersions(conn, taskDocumentId, roundNo) {
      return notImplemented('annotation.AnnotationQueryPort.listSubmittedRelationVersions', 'T8');
    },

    /** @returns {Promise<object|null>} 指定唯一关系集（含 unique_relations / endpoints） */
    async listUniqueRelationSet(conn, uniqueRelationSetId) {
      return notImplemented('annotation.AnnotationQueryPort.listUniqueRelationSet', 'T10');
    },

    /** @returns {Promise<object[]>} 待重映射行（map_status='PENDING_REMAP'，仅进 warnings 不阻断） */
    async listPendingRemap(conn, upsSetId) {
      return notImplemented('annotation.AnnotationQueryPort.listPendingRemap', 'T10');
    },

    /** @returns {Promise<object|null>} 最终图（命题 + 关系 + 布局，供 getFinalResult 只读） */
    async getFinalGraph(conn, uniqueRelationSetId) {
      return notImplemented('annotation.AnnotationQueryPort.getFinalGraph', 'T11');
    },

    /** @returns {Promise<object|null>} 工作台草稿布局或按关系/命题计算的布局 */
    async getWorkbenchOrComputedLayout(conn, adjudicationId, relations, propositions) {
      return notImplemented('annotation.AnnotationQueryPort.getWorkbenchOrComputedLayout', 'T10');
    },
  };
}

/* ==========================================================================
 * 3. AnnotationReadPort —— PendingBlockChecker / validateItems 专用轻量读模型
 * ========================================================================== */

/**
 * 构造 AnnotationReadPort（表 6-4，2 方法）。
 *
 * @param {object} [deps] T8/T10 落地时取用 `{ relationRepo, finalSetRepo }`
 * @returns {{collectPendingRelations: Function, listRelationCandidates: Function}} AnnotationReadPort
 */
function createAnnotationReadPort(deps = {}) {
  void deps; // 骨架期占位：T8 落地时使用

  return {
    /**
     * @returns {Promise<object[]>} PendingRelationItem[]
     *   `{relationId, versionId, relationCode, targetKey, status, reason}`（PENDING_RELABEL / PENDING_TIE
     *   阻断 409 CONFLICT_PENDING_ITEMS；PENDING_REMAP 不在此列）
     */
    async collectPendingRelations(conn, taskDocumentId, roundNo) {
      return notImplemented('annotation.AnnotationReadPort.collectPendingRelations', 'T10');
    },

    /**
     * @returns {Promise<object[]>} RelationCandidateDTO[]（validateItems 校验 targetKey / 端点的候选集）
     */
    async listRelationCandidates(conn, taskDocumentId, roundNo) {
      return notImplemented('annotation.AnnotationReadPort.listRelationCandidates', 'T10');
    },
  };
}

/* ==========================================================================
 * 4. AnnotationResultPort —— 结果集唯一写通道（表 6-4，6 方法；FinalSetBuilder 实现）
 * ========================================================================== */

/**
 * 构造 AnnotationResultPort（ADR-05/07、spec §3.3）。
 *
 * 铁律：只能用调用方传入的 tx（**绝不 commit / rollback**）；不自行开事务；
 * 结果集不变量由本端口与共享 domain 保证（命题不重叠、区间合法、类型属于所绑版本；关系判重/
 * 嵌套/J-M 互斥；基线唯一命题集指针唯一）。
 *
 * @param {object} [deps] T8/T10 落地时取用 `{ finalSetRepo, relationRepo, diagramLayoutRepo,
 *   annotationVersionRepo, domain }`
 * @returns {object} AnnotationResultPort
 */
function createAnnotationResultPort(deps = {}) {
  void deps; // 骨架期占位：T8/T10 落地时使用

  return {
    /**
     * 命题裁定提交：落唯一命题集（FORMED, revision_no=1）+ unique_propositions + proposition_mappings。
     *
     * @param {object} tx 调用方事务（不 commit）
     * @param {{taskId:number, taskDocumentId:number, adjudicationId:number, guidelineVersionId:number,
     *   basedOnVersionIds:number[], items:object[], formedBy:number}} cmd
     * @returns {Promise<{uniquePropositionSetId:number, revisionNo:number, propositionCount:number,
     *   mappingCount:number, mappingPendingCount:number}>}
     */
    async commitUniquePropositionSet(tx, cmd) {
      return notImplemented('annotation.AnnotationResultPort.commitUniquePropositionSet', 'T8');
    },

    /**
     * 关系裁定提交：落唯一关系集（FORMED）+ unique_relations + unique_relation_endpoints。
     *
     * @param {object} tx 调用方事务（不 commit）
     * @param {{taskId:number, taskDocumentId:number, adjudicationId:number, guidelineVersionId:number,
     *   uniquePropositionSetId:number, basedOnVersionIds:number[], items:object[],
     *   declareNoRelation:boolean, noRelationReason?:string, formedBy:number}} cmd
     * @returns {Promise<{uniqueRelationSetId:number, relationCount:number, declareNoRelation:boolean}>}
     */
    async commitUniqueRelationSet(tx, cmd) {
      return notImplemented('annotation.AnnotationResultPort.commitUniqueRelationSet', 'T10');
    },

    /**
     * 关系裁定期间修订唯一命题集（旧集 SUPERSEDED、新集 FORMED、写修订映射，E08 切指针）。
     *
     * @param {object} tx 调用方事务（不 commit）
     * @param {{taskId:number, taskDocumentId:number, adjudicationId:number, roundNo:number,
     *   baseRevisionNo:number, kind:string, payload:object, changeReason:string, operatorId:number,
     *   traceId:string}} cmd
     * @returns {Promise<object>} RevisionResultVO
     *   {uniquePropositionSetId, revisionNo, supersededSetId, revisionRows, affectedTargetKeys,
     *    affectedRelationIds, pending:{PENDING_RELABEL, PENDING_TIE}, dedupKeyChanges,
     *    docStatus, taskStatus, docVersion}
     */
    async reviseUniquePropositionSet(tx, cmd) {
      return notImplemented('annotation.AnnotationResultPort.reviseUniquePropositionSet', 'T10');
    },

    /**
     * 装配快照源（供 kernel SnapshotService.freeze）。
     *
     * @param {object} tx
     * @param {{taskId:number, taskDocumentId:number, guidelineVersionId:number,
     *   uniquePropositionSetId:number, uniqueRelationSetId:number, adjudicationId:number,
     *   frozenBy:number, traceId:string}} ctx
     * @returns {Promise<object>} SnapshotSource（9 字段：含 snapshotJson / contentHash / diagramHash /
     *   frozenBy；diagramHash 进 snapshot_json 并作 content_hash 输入；无 diagram_hash 列）
     */
    async buildFinalSnapshotSource(tx, ctx) {
      return notImplemented('annotation.AnnotationResultPort.buildFinalSnapshotSource', 'T10');
    },

    /**
     * 关系裁定中的条目补救（RESOLVE_RELABEL 清零 / REJECTED 置位）。
     *
     * @param {object} tx
     * @param {{taskDocumentId:number, adjudicationId:number, items:object[]}} cmd
     * @returns {Promise<{resolvedTargetKeys:string[], rejectedTargetKeys:string[],
     *   updatedRelationIds:number[]}>}
     */
    async applyRelationRemediation(tx, cmd) {
      return notImplemented('annotation.AnnotationResultPort.applyRelationRemediation', 'T10');
    },

    /**
     * 保存裁定工作台草稿布局（owner_type='ADJUDICATION_DRAFT'、owner_id=adjudications.id）。
     *
     * @param {object} tx
     * @param {{taskDocumentId:number, adjudicationId:number, layoutJson:object,
     *   layoutVersion?:number, renderedJson?:object|null, diagramHash?:string|null}} cmd
     * @returns {Promise<{layoutVersion:number, diagramHash:string, savedAt:string}>} WorkbenchDiagramVO
     */
    async saveWorkbenchDiagram(tx, cmd) {
      return notImplemented('annotation.AnnotationResultPort.saveWorkbenchDiagram', 'T8');
    },
  };
}

module.exports = {
  createAnnotationService,
  createAnnotationQueryPort,
  createAnnotationReadPort,
  createAnnotationResultPort,
};
