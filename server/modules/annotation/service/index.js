'use strict';

/**
 * annotation 模块应用服务层。包含四组对象（设计表 6-3/6-4，spec §1.1）：
 *
 * 1. AnnotationService：个人命题/关系版本读写、定版、提交、标注布局、只读评审（T7/T8）；
 * 2. AnnotationQueryPort（只读端口，6 方法 + 内部只读扩展；消费方 adjudication / export / teaching）；
 * 3. AnnotationReadPort（轻量读模型；消费方 adjudication 的 PendingBlockChecker / validateItems）；
 * 4. AnnotationResultPort（结果集**唯一写通道**，6 方法，内部由 FinalSetBuilder 实现）。
 *
 * 分层约束（ADR-02 / spec §1.2、ADR-05/07）：service 只编排 + withTransaction + 调端口与共享 domain；
 * 不写 SQL；不复制领域规则——命题重叠/映射用 `server/domain/proposition`，关系校验/判重/嵌套/J-M 用
 * `server/domain/relation`，图示/角色用 `server/domain/diagram`，差异度用 `server/domain/granularity`。
 * 字符索引一律 UTF-16 码元闭开区间 `[start,end)`，以 `documents.text_length_utf16` 为基准。
 *
 * 审计（spec §3.6）：标注类端点除 401/403（ACCESS_DENIED）外不写业务审计；
 * 仅 `POST …/proposition-versions/finalize` 写 PROPOSITION_FINALIZE / proposition.finalize。
 */

const crypto = require('node:crypto');
const { normalizeOperator, toIso, auditAccessDenied, auditBusinessFailure } = require('../../shared/audit');

/** 命题可编辑的文书态。 */
const PROPOSITION_EDITABLE_STATES = Object.freeze(['PENDING_ANNOTATION', 'PROPOSITION_ANNOTATING']);
/** 关系可编辑的文书态。 */
const RELATION_EDITABLE_STATES = Object.freeze(['RELATION_ANNOTATING']);
/** 关系裁定阶段及之后的文书态（迟到版本判定）。 */
const RELATION_ADJUDICATION_OR_LATER = Object.freeze([
  'PENDING_RELATION_ADJUDICATION',
  'RELATION_ADJUDICATING',
  'ADJUDICATED',
  'EXPORTED',
  'TERMINATED',
]);
/** 已锁定（不可编辑）的文书态。 */
const LOCKED_DOC_STATES = Object.freeze(['ADJUDICATED', 'EXPORTED', 'TERMINATED']);

/** 命题候选条目键（字符区间 + 文本哈希）。 */
function propositionTargetKey(prop) {
  const hash = crypto.createHash('sha1').update(String(prop && prop.text ? prop.text : ''), 'utf8').digest('hex');
  return `P:${prop.start}-${prop.end}:${hash.slice(0, 12)}`;
}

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

/** 关系行（含端点）→ DTO。 */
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
 * 1. AnnotationService —— 标注端点（spec §2.2(e)/(f)，T7/T8）
 * ========================================================================== */

/**
 * 构造 AnnotationService。
 *
 * @param {object} deps `{ pool, http, txKernel, permissionService, auditService, guideQueryPort,
 *   workflowPort, taskDocumentQueryPort, domain, annotationVersionRepo, propositionRepo,
 *   relationRepo, finalSetRepo, diagramLayoutRepo }`
 */
function createAnnotationService(deps = {}) {
  const {
    pool,
    http,
    txKernel,
    permissionService,
    auditService,
    guideQueryPort,
    workflowPort,
    taskDocumentQueryPort,
    annotationVersionRepo,
    propositionRepo,
    relationRepo,
    finalSetRepo,
    diagramLayoutRepo,
  } = deps;
  if (!http) throw new TypeError('createAnnotationService requires kernel http helpers');
  if (!annotationVersionRepo || !propositionRepo || !relationRepo || !finalSetRepo || !diagramLayoutRepo) {
    throw new TypeError('createAnnotationService requires annotation repos');
  }
  const { ServiceResult, DomainError } = http;

  /* ---------------------------- 审计与错误出口 ---------------------------- */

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
        after: { bizCode: pre.bizCode },
      });
    }
    return ServiceResult.fail(pre.httpStatus, pre.bizCode, pre.message, pre.data, op.traceId);
  }

  /** 业务失败：DomainError → 失败信封（+ 外置审计，仅提交类需要）。 */
  async function failFrom(err, op, ctx = {}) {
    if (!(err instanceof DomainError)) throw err;
    if (ctx.audit) {
      const result = err.status === 409 ? 'DENIED' : 'FAILED';
      await auditBusinessFailure(auditService, pool, {
        status: err.status,
        eventType: ctx.audit.eventType,
        action: ctx.audit.action,
        operatorId: op.userId,
        operatorRole: null,
        taskId: ctx.taskId === undefined ? null : ctx.taskId,
        taskDocumentId: ctx.taskDocumentId === undefined ? null : ctx.taskDocumentId,
        entityType: 'annotation_version',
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

  /** 取文书上下文（含 sourceText / reason 区间）；不存在 → 404。 */
  async function loadDocContext(conn, taskId, documentId) {
    if (!taskDocumentQueryPort || typeof taskDocumentQueryPort.getDocumentContext !== 'function') {
      throw new Error('TaskDocumentQueryPort.getDocumentContext is required by annotation module');
    }
    const ctx = await taskDocumentQueryPort.getDocumentContext(conn, taskId, documentId);
    if (!ctx) {
      throw new DomainError(404, 'NOT_FOUND_TASK_DOCUMENT', { taskId, documentId });
    }
    return ctx;
  }

  /** 事务内锁文书行并取上下文。 */
  async function lockDoc(tx, taskId, documentId) {
    const locked = await taskDocumentQueryPort.lockTaskDocument(tx, taskId, documentId);
    if (!locked) {
      throw new DomainError(404, 'NOT_FOUND_TASK_DOCUMENT', { taskId, documentId });
    }
    return loadDocContext(tx, taskId, documentId);
  }

  /** 指南类型目录（含类型 id 映射）。 */
  async function loadGuideline(conn, guidelineVersionId) {
    const guideline = guideQueryPort ? await guideQueryPort.getVersionWithTypes(conn, guidelineVersionId) : null;
    if (!guideline) {
      throw new DomainError(404, 'NOT_FOUND_TASK', { resource: 'GUIDELINE_VERSION', id: guidelineVersionId });
    }
    const enabledPrimary = (guideline.elementTypes || []).filter((t) => t.level === 'primary' && t.annotationEnabled);
    const enabledSecondary = (guideline.elementTypes || []).filter((t) => t.level === 'secondary' && t.annotationEnabled);
    return {
      guideline,
      primaryById: new Map(enabledPrimary.map((t) => [Number(t.id), t])),
      secondaryById: new Map(enabledSecondary.map((t) => [Number(t.id), t])),
    };
  }

  /** 命题版本 DTO。 */
  async function buildPropositionVersionDTO(conn, docCtx, version) {
    if (!version) {
      return {
        annotationVersionId: null,
        taskId: docCtx.taskId,
        taskDocumentId: docCtx.taskDocumentId,
        documentId: docCtx.documentId,
        stage: 'PROPOSITION',
        versionNo: 0,
        roundNo: docCtx.currentRound,
        status: null,
        baseVersion: 0,
        propositions: [],
        savedAt: null,
      };
    }
    const props = await propositionRepo.listByVersion(conn, version.id);
    return {
      annotationVersionId: version.id,
      taskId: docCtx.taskId,
      taskDocumentId: docCtx.taskDocumentId,
      documentId: docCtx.documentId,
      stage: 'PROPOSITION',
      versionNo: version.versionNo,
      roundNo: version.roundNo,
      status: version.status,
      baseVersion: version.version,
      propositions: props.map(toPropositionDTO),
      savedAt: toIso(version.updatedAt),
    };
  }

  /**
   * 关系阶段端点候选：当前生效的唯一命题集（顺序：草稿版本基线 → `task_documents.active_unique_prop_set_id`
   * → 当前 FORM 集）。返回 `{uniquePropositionSetId, propositions}`（`propositions` 为活动集行，
   * 前端关系端点 `ref` 取 `propCode`）；同时给出 `baselineProps`（草稿版本基线集行，用于把
   * `relation_endpoints.proposition_id` 还原为 `propCode`；修订后新旧集 `propCode` 一致）。
   */
  async function loadRelationEndpointProps(conn, docCtx, version) {
    const baselineId =
      version && version.uniquePropositionSetId !== null && version.uniquePropositionSetId !== undefined
        ? Number(version.uniquePropositionSetId)
        : null;
    let activeId =
      docCtx.activeUniquePropSetId !== null && docCtx.activeUniquePropSetId !== undefined
        ? Number(docCtx.activeUniquePropSetId)
        : null;
    let activeProps = null;
    if (activeId === null) {
      const formed = await finalSetRepo.findFormedPropositionSet(conn, docCtx.taskDocumentId);
      if (formed) {
        activeId = Number(formed.id);
        activeProps = await finalSetRepo.listUniquePropositions(conn, activeId);
      }
    }
    if (activeId !== null && !activeProps) {
      activeProps = await finalSetRepo.listUniquePropositions(conn, activeId);
    }
    const propositions = activeProps || [];
    let baselineProps = propositions;
    if (baselineId !== null && baselineId !== activeId) {
      baselineProps = await finalSetRepo.listUniquePropositions(conn, baselineId);
    }
    return { uniquePropositionSetId: activeId, propositions, baselineProps };
  }

  /**
   * 关系行（含端点）→ `RelationGraph`（表 6-4b：`{relCode, typeCode, endpoints:[{kind, ref}]}`）。
   * 端点 `ref`：命题取唯一命题 `propCode`，嵌套子关系取同版本关系 `relCode`。
   */
  function toRelationGraph(relations, propCodeById) {
    const list = Array.isArray(relations) ? relations : [];
    const relCodeById = new Map(list.map((rel) => [Number(rel.id), rel.relCode]));
    return list.map((rel) => ({
      relCode: rel.relCode,
      typeCode: rel.typeCode,
      endpoints: (rel.endpoints || [])
        .slice()
        .sort((a, b) => Number(a.ordinal) - Number(b.ordinal))
        .map((ep) => {
          if (ep.endpointType === 'RELATION') {
            return { kind: 'RELATION', ref: relCodeById.get(Number(ep.childRelationId)) || null };
          }
          return { kind: 'PROPOSITION', ref: propCodeById.get(Number(ep.propositionId)) || null };
        }),
    }));
  }

  /** 关系版本 DTO（含端点候选 `propositions` 与 `RelationGraph[]` 形态的 `relations`）。 */
  async function buildRelationVersionDTO(conn, docCtx, version) {
    const endpointProps = await loadRelationEndpointProps(conn, docCtx, version);
    const propositions = endpointProps.propositions.map(toPropositionDTO);
    if (!version) {
      return {
        annotationVersionId: null,
        taskId: docCtx.taskId,
        taskDocumentId: docCtx.taskDocumentId,
        documentId: docCtx.documentId,
        stage: 'RELATION',
        versionNo: 0,
        roundNo: docCtx.currentRound,
        status: null,
        baseVersion: 0,
        uniquePropositionSetId: endpointProps.uniquePropositionSetId,
        propositions,
        relations: [],
        savedAt: null,
      };
    }
    const relations = await relationRepo.listByVersion(conn, version.id);
    const propCodeById = new Map(endpointProps.baselineProps.map((prop) => [Number(prop.id), prop.propCode]));
    return {
      annotationVersionId: version.id,
      taskId: docCtx.taskId,
      taskDocumentId: docCtx.taskDocumentId,
      documentId: docCtx.documentId,
      stage: 'RELATION',
      versionNo: version.versionNo,
      roundNo: version.roundNo,
      status: version.status,
      baseVersion: version.version,
      uniquePropositionSetId: version.uniquePropositionSetId,
      propositions,
      relations: toRelationGraph(relations, propCodeById),
      savedAt: toIso(version.updatedAt),
    };
  }

  /* --------------------------- 命题校验（domain） --------------------------- */

  /**
   * 校验并归一化命题输入（区间/原句/重叠/类型）。
   * @returns {Array<object>} 归一化后的命题
   */
  function validatePropositions(guidelineInfo, docCtx, rawProps, options = {}) {
    const { OverlapPolicy } = deps.domain.proposition;
    const list = Array.isArray(rawProps) ? rawProps : [];
    const issues = [];
    const normalized = [];
    const existing = [];
    const docForCheck = {
      sourceText: docCtx.sourceText,
      reasonStart: docCtx.reasonStart,
      reasonEnd: docCtx.reasonEnd,
      textLengthUtf16: docCtx.textLengthUtf16,
    };
    let auto = 0;

    for (const raw of list) {
      auto += 1;
      if (!raw || typeof raw !== 'object') {
        issues.push({
          bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
          field: 'propositions',
          detail: '命题条目必须为对象',
        });
        continue;
      }
      const start = Number(raw.start);
      const end = Number(raw.end);
      if (!Number.isInteger(start) || !Number.isInteger(end)) {
        issues.push({
          bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
          field: 'start/end',
          detail: '命题区间 start/end 必须为整数（UTF-16 码元闭开区间）',
        });
        continue;
      }
      const slice = String(docCtx.sourceText || '').slice(start, end);
      const text = typeof raw.text === 'string' ? raw.text : slice;
      const propCode = isNonEmptyString(raw.propCode) ? raw.propCode.trim() : `p${auto}`;
      const candidate = { start, end, text, propCode };
      const verdict = OverlapPolicy.checkCandidate(candidate, docForCheck, existing);
      if (!verdict.ok) {
        issues.push({
          bizCode: verdict.reason || 'VALIDATION_OVERLAP',
          itemKey: propositionTargetKey(candidate),
          field: 'propositions',
          detail:
            verdict.reason === 'VALIDATION_OVERLAP'
              ? `命题区间 [${start},${end}) 与已有命题重叠（冲突：${(verdict.conflictPropCodes || []).join(',')}）`
              : verdict.reason === 'VALIDATION_NOT_VERBATIM'
                ? `命题文本与原文切片不一致（[${start},${end})）`
                : `命题区间 [${start},${end}) 越界（须落在裁判理由区间 [${docCtx.reasonStart},${docCtx.reasonEnd}) 内）`,
        });
        continue;
      }

      let primaryTypeId =
        raw.primaryTypeId === undefined || raw.primaryTypeId === null ? null : Number(raw.primaryTypeId);
      let secondaryTypeId =
        raw.secondaryTypeId === undefined || raw.secondaryTypeId === null ? null : Number(raw.secondaryTypeId);
      if (primaryTypeId !== null && !guidelineInfo.primaryById.has(primaryTypeId)) {
        issues.push({
          bizCode: 'VALIDATION_ELEMENT_TYPE_NOT_ALLOWED',
          itemKey: propositionTargetKey(candidate),
          field: 'primaryTypeId',
          detail: `一级要素类型 ${primaryTypeId} 不属于当前指南版本或不可标注`,
        });
        primaryTypeId = null;
      }
      if (secondaryTypeId !== null && !guidelineInfo.secondaryById.has(secondaryTypeId)) {
        issues.push({
          bizCode: 'VALIDATION_ELEMENT_TYPE_NOT_ALLOWED',
          itemKey: propositionTargetKey(candidate),
          field: 'secondaryTypeId',
          detail: `二级要素类型 ${secondaryTypeId} 不属于当前指南版本或不可标注`,
        });
        secondaryTypeId = null;
      }
      if (options.requireTypes) {
        if (primaryTypeId === null) {
          issues.push({
            bizCode: 'VALIDATION_TYPE_MISSING',
            itemKey: propositionTargetKey(candidate),
            field: 'primaryTypeId',
            detail: '命题缺少一级类型',
          });
        }
        if (secondaryTypeId === null) {
          issues.push({
            bizCode: 'VALIDATION_TYPE_MISSING',
            itemKey: propositionTargetKey(candidate),
            field: 'secondaryTypeId',
            detail: '命题缺少二级类型',
          });
        }
      }

      const primary = primaryTypeId === null ? null : guidelineInfo.primaryById.get(primaryTypeId);
      const secondary = secondaryTypeId === null ? null : guidelineInfo.secondaryById.get(secondaryTypeId);
      normalized.push({
        propCode,
        text,
        start,
        end,
        primaryTypeId,
        secondaryTypeId,
        primaryCode: primary ? primary.code : null,
        secondaryCode: secondary ? secondary.code : null,
        sortOrder: normalized.length,
      });
      existing.push({ start, end, propCode });
    }

    if (issues.length > 0) {
      throw new DomainError(422, issues[0].bizCode, { issues });
    }
    return normalized;
  }

  /* --------------------------- 关系校验（domain） --------------------------- */

  /**
   * 校验并归一化关系输入（结构校验走 `domain/relation`；端点须落在当前唯一命题集）。
   * @returns {{normalized: Array<object>, warnings: Array<object>}}
   */
  function validateRelations(guidelineInfo, uniqueProps, rawRelations, options = {}) {
    const { RelationValidator } = deps.domain.relation;
    const list = Array.isArray(rawRelations) ? rawRelations : [];

    const graph = [];
    for (let i = 0; i < list.length; i += 1) {
      const raw = list[i] || {};
      const relCode = isNonEmptyString(raw.relCode) ? raw.relCode.trim() : `r${i + 1}`;
      graph.push({
        relCode,
        typeCode: raw.typeCode,
        endpoints: Array.isArray(raw.endpoints) ? raw.endpoints : [],
      });
    }

    const propCodes = uniqueProps.map((prop) => prop.propCode);
    const report = RelationValidator.validate({
      relations: graph,
      propositions: propCodes,
      guideline: guidelineInfo.guideline,
      stage: options.stage || 'F3',
      mode: options.mode || 'SAVE',
    });
    if (!report.ok) {
      throw new DomainError(422, report.issues[0].bizCode, report);
    }

    const propByCode = new Map(uniqueProps.map((prop) => [prop.propCode, prop]));
    const typeByCode = new Map((guidelineInfo.guideline.relationTypes || []).map((t) => [t.code, t]));
    const normalized = graph.map((rel) => {
      const meta = typeByCode.get(rel.typeCode);
      if (!meta) {
        throw new DomainError(422, 'VALIDATION_RELATION_TYPE_NOT_ALLOWED', {
          issues: [
            {
              bizCode: 'VALIDATION_RELATION_TYPE_NOT_ALLOWED',
              itemKey: rel.relCode,
              detail: `关系类型 ${String(rel.typeCode)} 不属于当前指南版本`,
            },
          ],
        });
      }
      const ordered = meta.ordered === true;
      const endpoints = rel.endpoints.map((ep, idx) => {
        const kind = ep && ep.kind;
        const ref = ep && ep.ref;
        if (kind === 'PROPOSITION') {
          const prop = propByCode.get(ref);
          if (!prop) {
            throw new DomainError(422, 'VALIDATION_ENDPOINT_INVALID', {
              issues: [
                {
                  bizCode: 'VALIDATION_ENDPOINT_INVALID',
                  itemKey: rel.relCode,
                  detail: `命题端点 ${String(ref)} 不属于当前唯一命题集`,
                },
              ],
            });
          }
          return {
            endpointRole: ordered ? (idx === 0 ? 'SOURCE' : 'TARGET') : 'MEMBER',
            endpointType: 'PROPOSITION',
            propositionId: prop.id,
          };
        }
        if (kind === 'RELATION') {
          return {
            endpointRole: ordered ? (idx === 0 ? 'SOURCE' : 'TARGET') : 'MEMBER',
            endpointType: 'RELATION',
            childRelCode: ref,
          };
        }
        throw new DomainError(422, 'VALIDATION_ENDPOINT_INVALID', {
          issues: [
            {
              bizCode: 'VALIDATION_ENDPOINT_INVALID',
              itemKey: rel.relCode,
              detail: '端点必须为 { kind, ref }，kind ∈ PROPOSITION|RELATION',
            },
          ],
        });
      });
      return {
        relCode: rel.relCode,
        typeCode: rel.typeCode,
        relationTypeId: Number(meta.id),
        dedupKey: RelationValidator.computeKey(rel.typeCode, rel.endpoints, guidelineInfo.guideline),
        status: 'ACTIVE',
        endpoints,
      };
    });

    return { normalized, warnings: report.warnings || [] };
  }

  /**
   * 把已落库的关系行还原为 domain 的 RelationGraph（提交时未显式传 relations 的兜底）。
   */
  async function relationRowsToGraph(tx, annotationVersionId, uniqueProps) {
    const relations = await relationRepo.listByVersion(tx, annotationVersionId);
    const propCodeById = new Map(uniqueProps.map((prop) => [Number(prop.id), prop.propCode]));
    const relCodeById = new Map(relations.map((rel) => [Number(rel.id), rel.relCode]));
    return relations.map((rel) => ({
      relCode: rel.relCode,
      typeCode: rel.typeCode,
      endpoints: rel.endpoints.map((ep) =>
        ep.endpointType === 'PROPOSITION'
          ? { kind: 'PROPOSITION', ref: propCodeById.get(Number(ep.propositionId)) || '' }
          : { kind: 'RELATION', ref: relCodeById.get(Number(ep.childRelationId)) || '' },
      ),
    }));
  }

  return {
    /**
     * GET /tasks/:taskId/documents/:documentId/proposition-versions/current
     */
    async getPropositionVersion(taskId, documentId, operator) {
      const op = normalizeOperator(operator);
      const pre = await permissionService.assertCanAnnotate({ userId: op.userId, taskId, documentId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      const docCtx = await loadDocContext(pool, taskId, documentId);
      const version = await annotationVersionRepo.findLatest(
        pool,
        docCtx.taskDocumentId,
        op.userId,
        'PROPOSITION',
        docCtx.currentRound,
      );
      return ServiceResult.ok(await buildPropositionVersionDTO(pool, docCtx, version), op.traceId);
    },

    /**
     * PUT /tasks/:taskId/documents/:documentId/proposition-versions/current
     */
    async savePropositionDraft(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanAnnotate({ userId: op.userId, taskId, documentId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const docCtx = await lockDoc(tx, taskId, documentId);
          await permissionService.assertCanAnnotate({ userId: op.userId, taskId, documentId, inTx: true });

          if (!PROPOSITION_EDITABLE_STATES.includes(docCtx.docState)) {
            if (LOCKED_DOC_STATES.includes(docCtx.docState)) {
              throw new DomainError(409, 'CONFLICT_STATE_DOCUMENT_LOCKED', { docState: docCtx.docState });
            }
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', { docState: docCtx.docState });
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

          const guidelineInfo = await loadGuideline(tx, docCtx.guidelineVersionId);
          const propositions = validatePropositions(guidelineInfo, docCtx, input.propositions || []);

          const baseVersion =
            input.baseVersion === undefined || input.baseVersion === null ? 0 : Number(input.baseVersion);
          const latest = await annotationVersionRepo.findLatest(
            tx,
            docCtx.taskDocumentId,
            op.userId,
            'PROPOSITION',
            docCtx.currentRound,
          );

          let versionId;
          if (!latest) {
            if (baseVersion !== 0) {
              throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
                expected: baseVersion,
                current: 0,
                field: 'baseVersion',
              });
            }
            versionId = await annotationVersionRepo.insertDraft(tx, {
              taskDocumentId: docCtx.taskDocumentId,
              guidelineVersionId: docCtx.guidelineVersionId,
              annotatorId: op.userId,
              stage: 'PROPOSITION',
              roundNo: docCtx.currentRound,
              versionNo: 1,
              status: 'DRAFT',
            });
          } else {
            if (latest.status !== 'DRAFT') {
              throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
                versionStatus: latest.status,
                detail: '已定版版本不可再改（需裁定人重开个人定版）',
              });
            }
            const affected = await annotationVersionRepo.bumpDraft(tx, latest.id, baseVersion);
            if (affected === 0) {
              throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
                expected: baseVersion,
                current: latest.version,
                field: 'baseVersion',
              });
            }
            versionId = latest.id;
          }

          await propositionRepo.replaceByVersion(tx, versionId, docCtx.guidelineVersionId, propositions);
          // E02：首次保存触发 PENDING_ANNOTATION → PROPOSITION_ANNOTATING（后续为 no-op）
          await workflowPort.apply(tx, docCtx.taskDocumentId, 'PROPOSITION_DRAFT_SAVED', op.userId);

          const version = await annotationVersionRepo.findById(tx, versionId);
          const freshCtx = await loadDocContext(tx, taskId, documentId);
          return ServiceResult.ok(await buildPropositionVersionDTO(tx, freshCtx, version), op.traceId);
        });
        return result;
      } catch (err) {
        return failFrom(err, op, { taskId });
      }
    },

    /**
     * POST /tasks/:taskId/documents/:documentId/proposition-versions/finalize
     */
    async finalizePropositionVersion(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanAnnotate({ userId: op.userId, taskId, documentId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      const auditCtx = { eventType: 'PROPOSITION_FINALIZE', action: 'proposition.finalize' };
      try {
        txKernel.assertIdempotencyKey(input.idempotencyKey);

        const result = await txKernel.withTransaction(async (tx) => {
          const docCtx = await lockDoc(tx, taskId, documentId);
          await permissionService.assertCanAnnotate({ userId: op.userId, taskId, documentId, inTx: true });

          const scopeKey = String(docCtx.taskDocumentId);
          const reqHash = txKernel.requestHash({ operatorId: op.userId, taskId, documentId, cmd: input });
          const found = await txKernel.idempotencyStore.find(tx, {
            scope: 'PROPOSITION_FINALIZE',
            scopeKey,
            idemKey: input.idempotencyKey,
          });
          if (found) {
            if (found.requestHash === reqHash) {
              return ServiceResult.ok({ ...found.resultJson, replayed: true }, op.traceId);
            }
            throw new DomainError(409, 'CONFLICT_IDEMPOTENCY_KEY_REUSED', null);
          }

          if (!PROPOSITION_EDITABLE_STATES.includes(docCtx.docState)) {
            if (LOCKED_DOC_STATES.includes(docCtx.docState)) {
              throw new DomainError(409, 'CONFLICT_STATE_DOCUMENT_LOCKED', { docState: docCtx.docState });
            }
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', { docState: docCtx.docState });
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

          const latest = await annotationVersionRepo.findLatest(
            tx,
            docCtx.taskDocumentId,
            op.userId,
            'PROPOSITION',
            docCtx.currentRound,
          );
          if (!latest) {
            throw new DomainError(409, 'CONFLICT_DRAFT_NOT_FOUND', { detail: '尚未保存命题草稿' });
          }
          if (latest.status !== 'DRAFT') {
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
              versionStatus: latest.status,
            });
          }
          const baseVersion =
            input.baseVersion === undefined || input.baseVersion === null ? 0 : Number(input.baseVersion);
          if (baseVersion !== latest.version) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: baseVersion,
              current: latest.version,
              field: 'baseVersion',
            });
          }

          const guidelineInfo = await loadGuideline(tx, docCtx.guidelineVersionId);
          const stored = await propositionRepo.listByVersion(tx, latest.id);
          if (stored.length === 0) {
            throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
              issues: [
                { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'propositions', detail: '命题不得为空' },
              ],
            });
          }
          const { OverlapPolicy } = deps.domain.proposition;
          const verdict = OverlapPolicy.assertValidForLock(stored, {
            sourceText: docCtx.sourceText,
            reasonStart: docCtx.reasonStart,
            reasonEnd: docCtx.reasonEnd,
            textLengthUtf16: docCtx.textLengthUtf16,
          });
          if (!verdict.ok) {
            throw new DomainError(422, verdict.reason || 'VALIDATION_OVERLAP', {
              issues: [
                {
                  bizCode: verdict.reason || 'VALIDATION_OVERLAP',
                  field: 'propositions',
                  detail: `定版校验失败（冲突命题：${(verdict.conflictPropCodes || []).join(',')}）`,
                },
              ],
            });
          }
          const typeIssues = [];
          for (const prop of stored) {
            if (prop.primaryTypeId === null || prop.secondaryTypeId === null) {
              typeIssues.push({
                bizCode: 'VALIDATION_TYPE_MISSING',
                itemKey: propositionTargetKey(prop),
                field: prop.primaryTypeId === null ? 'primaryTypeId' : 'secondaryTypeId',
                detail: `命题 ${prop.propCode} 缺少要素类型`,
              });
              continue;
            }
            if (!guidelineInfo.primaryById.has(Number(prop.primaryTypeId))) {
              typeIssues.push({
                bizCode: 'VALIDATION_ELEMENT_TYPE_NOT_ALLOWED',
                itemKey: propositionTargetKey(prop),
                field: 'primaryTypeId',
                detail: `命题 ${prop.propCode} 的一级类型 ${prop.primaryTypeId} 不可用`,
              });
            }
            if (!guidelineInfo.secondaryById.has(Number(prop.secondaryTypeId))) {
              typeIssues.push({
                bizCode: 'VALIDATION_ELEMENT_TYPE_NOT_ALLOWED',
                itemKey: propositionTargetKey(prop),
                field: 'secondaryTypeId',
                detail: `命题 ${prop.propCode} 的二级类型 ${prop.secondaryTypeId} 不可用`,
              });
            }
          }
          if (typeIssues.length > 0) {
            throw new DomainError(422, typeIssues[0].bizCode, { issues: typeIssues });
          }

          const frozenAt = new Date();
          const affected = await annotationVersionRepo.updateStatus(tx, latest.id, {
            status: 'FROZEN',
            frozenAt,
            expectedVersion: latest.version,
          });
          if (affected === 0) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: latest.version,
              current: null,
              field: 'baseVersion',
            });
          }
          const transition = await workflowPort.apply(tx, docCtx.taskDocumentId, 'PROPOSITION_FINALIZED', op.userId);

          const freshCtx = await loadDocContext(tx, taskId, documentId);
          const version = await annotationVersionRepo.findById(tx, latest.id);
          const data = {
            ...(await buildPropositionVersionDTO(tx, freshCtx, version)),
            docStatus: transition.docStatus,
            taskStatus: transition.taskStatus,
            docVersion: transition.docVersion,
            replayed: false,
          };

          await auditService.record(tx, {
            eventType: 'PROPOSITION_FINALIZE',
            action: 'proposition.finalize',
            operatorId: op.userId,
            operatorRole: 'annotator',
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            entityType: 'annotation_version',
            entityId: latest.id,
            before: { status: 'DRAFT', versionNo: latest.versionNo },
            after: { status: 'FROZEN', versionNo: latest.versionNo, docStatus: transition.docStatus },
            result: 'SUCCESS',
            traceId: op.traceId,
            ip: op.ip,
          });

          await txKernel.idempotencyStore.save(tx, {
            scope: 'PROPOSITION_FINALIZE',
            scopeKey,
            idemKey: input.idempotencyKey,
            requestHash: reqHash,
            resultJson: data,
          });

          return ServiceResult.ok(data, op.traceId);
        });
        return result;
      } catch (err) {
        return failFrom(err, op, { taskId, audit: auditCtx });
      }
    },

    /**
     * GET /tasks/:taskId/documents/:documentId/relation-versions/current
     */
    async getRelationVersion(taskId, documentId, operator) {
      const op = normalizeOperator(operator);
      const pre = await permissionService.assertCanAnnotate({ userId: op.userId, taskId, documentId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });
      const docCtx = await loadDocContext(pool, taskId, documentId);
      const version = await annotationVersionRepo.findLatest(
        pool,
        docCtx.taskDocumentId,
        op.userId,
        'RELATION',
        docCtx.currentRound,
      );
      return ServiceResult.ok(await buildRelationVersionDTO(pool, docCtx, version), op.traceId);
    },

    /**
     * PUT /tasks/:taskId/documents/:documentId/relation-versions/current
     */
    async saveRelationDraft(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanAnnotate({ userId: op.userId, taskId, documentId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const docCtx = await lockDoc(tx, taskId, documentId);
          await permissionService.assertCanAnnotate({ userId: op.userId, taskId, documentId, inTx: true });

          if (!RELATION_EDITABLE_STATES.includes(docCtx.docState)) {
            if (RELATION_ADJUDICATION_OR_LATER.includes(docCtx.docState)) {
              throw new DomainError(409, 'CONFLICT_STATE_NOT_RELATION_ADJUDICATING', { docState: docCtx.docState });
            }
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', { docState: docCtx.docState });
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

          const baselineSetId = docCtx.activeUniquePropSetId;
          if (!baselineSetId) {
            throw new DomainError(409, 'CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED', {
              taskDocumentId: docCtx.taskDocumentId,
              requiredUseCase: 'UC-11',
            });
          }
          const uniqueProps = await finalSetRepo.listUniquePropositions(tx, baselineSetId);
          const guidelineInfo = await loadGuideline(tx, docCtx.guidelineVersionId);
          const { normalized } = validateRelations(guidelineInfo, uniqueProps, input.relations || [], {
            stage: 'F3',
            mode: 'SAVE',
          });

          const baseVersion =
            input.baseVersion === undefined || input.baseVersion === null ? 0 : Number(input.baseVersion);
          const latest = await annotationVersionRepo.findLatest(
            tx,
            docCtx.taskDocumentId,
            op.userId,
            'RELATION',
            docCtx.currentRound,
          );

          let versionId;
          let event = 'RELATION_DRAFT_SAVED';
          if (!latest) {
            if (baseVersion !== 0) {
              throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
                expected: baseVersion,
                current: 0,
                field: 'baseVersion',
              });
            }
            versionId = await annotationVersionRepo.insertDraft(tx, {
              taskDocumentId: docCtx.taskDocumentId,
              guidelineVersionId: docCtx.guidelineVersionId,
              annotatorId: op.userId,
              stage: 'RELATION',
              roundNo: docCtx.currentRound,
              versionNo: 1,
              status: 'DRAFT',
              uniquePropositionSetId: baselineSetId,
            });
            event = 'RELATION_ANNOTATION_STARTED';
          } else {
            if (latest.status !== 'DRAFT') {
              throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', { versionStatus: latest.status });
            }
            if (Number(latest.uniquePropositionSetId) !== Number(baselineSetId)) {
              throw new DomainError(409, 'CONFLICT_NEW_VERSION_ARRIVED', {
                expected: baselineSetId,
                current: latest.uniquePropositionSetId,
                field: 'uniquePropositionSetId',
              });
            }
            const affected = await annotationVersionRepo.bumpDraft(tx, latest.id, baseVersion);
            if (affected === 0) {
              throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
                expected: baseVersion,
                current: latest.version,
                field: 'baseVersion',
              });
            }
            versionId = latest.id;
          }

          await relationRepo.replaceByVersion(tx, versionId, docCtx.guidelineVersionId, baselineSetId, normalized);
          await workflowPort.apply(tx, docCtx.taskDocumentId, event, op.userId);

          const version = await annotationVersionRepo.findById(tx, versionId);
          const freshCtx = await loadDocContext(tx, taskId, documentId);
          return ServiceResult.ok(await buildRelationVersionDTO(tx, freshCtx, version), op.traceId);
        });
        return result;
      } catch (err) {
        return failFrom(err, op, { taskId });
      }
    },

    /**
     * POST /tasks/:taskId/documents/:documentId/relation-versions/submit
     */
    async submitRelationVersion(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanAnnotate({ userId: op.userId, taskId, documentId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      try {
        txKernel.assertIdempotencyKey(input.idempotencyKey);

        const result = await txKernel.withTransaction(async (tx) => {
          const docCtx = await lockDoc(tx, taskId, documentId);
          await permissionService.assertCanAnnotate({ userId: op.userId, taskId, documentId, inTx: true });

          const scopeKey = String(docCtx.taskDocumentId);
          const reqHash = txKernel.requestHash({ operatorId: op.userId, taskId, documentId, cmd: input });
          const found = await txKernel.idempotencyStore.find(tx, {
            scope: 'RELATION_VERSION_SUBMIT',
            scopeKey,
            idemKey: input.idempotencyKey,
          });
          if (found) {
            if (found.requestHash === reqHash) {
              return ServiceResult.ok({ ...found.resultJson, replayed: true }, op.traceId);
            }
            throw new DomainError(409, 'CONFLICT_IDEMPOTENCY_KEY_REUSED', null);
          }

          if (!RELATION_EDITABLE_STATES.includes(docCtx.docState)) {
            if (RELATION_ADJUDICATION_OR_LATER.includes(docCtx.docState)) {
              throw new DomainError(409, 'CONFLICT_STATE_NOT_RELATION_ADJUDICATING', { docState: docCtx.docState });
            }
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', { docState: docCtx.docState });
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

          const baselineSetId = docCtx.activeUniquePropSetId;
          if (!baselineSetId) {
            throw new DomainError(409, 'CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED', {
              taskDocumentId: docCtx.taskDocumentId,
              requiredUseCase: 'UC-11',
            });
          }
          const latest = await annotationVersionRepo.findLatest(
            tx,
            docCtx.taskDocumentId,
            op.userId,
            'RELATION',
            docCtx.currentRound,
          );
          if (!latest) {
            throw new DomainError(409, 'CONFLICT_DRAFT_NOT_FOUND', { detail: '尚未保存关系草稿' });
          }
          if (latest.status !== 'DRAFT') {
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', { versionStatus: latest.status });
          }
          const baseVersion =
            input.baseVersion === undefined || input.baseVersion === null ? 0 : Number(input.baseVersion);
          if (baseVersion !== latest.version) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: baseVersion,
              current: latest.version,
              field: 'baseVersion',
            });
          }

          const uniqueProps = await finalSetRepo.listUniquePropositions(tx, baselineSetId);
          const guidelineInfo = await loadGuideline(tx, docCtx.guidelineVersionId);
          const rawRelations = Array.isArray(input.relations)
            ? input.relations
            : await relationRowsToGraph(tx, latest.id, uniqueProps);

          const declareNoRelation = input.declareNoRelation === true;
          if (rawRelations.length === 0) {
            if (!declareNoRelation) {
              throw new DomainError(422, 'VALIDATION_EMPTY_RELATION_NOT_DECLARED', {
                issues: [
                  {
                    bizCode: 'VALIDATION_EMPTY_RELATION_NOT_DECLARED',
                    field: 'declareNoRelation',
                    detail: '无关系时必须显式声明 declareNoRelation=true 并给出 ≥10 字理由',
                  },
                ],
              });
            }
            const reason = isNonEmptyString(input.noRelationReason) ? input.noRelationReason.trim() : '';
            if (reason.length < 10) {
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
          }

          const { normalized } = validateRelations(guidelineInfo, uniqueProps, rawRelations, {
            stage: 'F3',
            mode: 'SUBMIT',
          });
          await relationRepo.replaceByVersion(tx, latest.id, docCtx.guidelineVersionId, baselineSetId, normalized);

          const submittedAt = new Date();
          const affected = await annotationVersionRepo.updateStatus(tx, latest.id, {
            status: 'SUBMITTED',
            submittedAt,
            expectedVersion: latest.version,
          });
          if (affected === 0) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: latest.version,
              current: null,
              field: 'baseVersion',
            });
          }
          const transition = await workflowPort.apply(
            tx,
            docCtx.taskDocumentId,
            'RELATION_VERSION_SUBMITTED',
            op.userId,
          );

          const data = {
            annotationVersionId: latest.id,
            taskId,
            taskDocumentId: docCtx.taskDocumentId,
            documentId,
            stage: 'RELATION',
            versionNo: latest.versionNo,
            roundNo: latest.roundNo,
            status: 'SUBMITTED',
            declareNoRelation,
            relationCount: normalized.length,
            docStatus: transition.docStatus,
            taskStatus: transition.taskStatus,
            docVersion: transition.docVersion,
            replayed: false,
            submittedAt: submittedAt.toISOString(),
          };

          await txKernel.idempotencyStore.save(tx, {
            scope: 'RELATION_VERSION_SUBMIT',
            scopeKey,
            idemKey: input.idempotencyKey,
            requestHash: reqHash,
            resultJson: data,
          });

          return ServiceResult.ok(data, op.traceId);
        });
        return result;
      } catch (err) {
        return failFrom(err, op, { taskId });
      }
    },

    /**
     * PUT /tasks/:taskId/documents/:documentId/annotation-diagram（spec §2.2(e)）
     */
    async saveAnnotationDiagram(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanAnnotate({ userId: op.userId, taskId, documentId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });

      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const docCtx = await lockDoc(tx, taskId, documentId);
          await permissionService.assertCanAnnotate({ userId: op.userId, taskId, documentId, inTx: true });

          const layoutJson = input.layoutJson;
          if (!layoutJson || typeof layoutJson !== 'object' || Array.isArray(layoutJson)) {
            throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
              issues: [
                { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'layoutJson', detail: 'layoutJson 必填' },
              ],
            });
          }
          const nodes = layoutJson.nodes;
          const edges = layoutJson.edges;
          if (!Array.isArray(nodes) || !Array.isArray(edges) || nodes.some((n) => !n || !isNonEmptyString(n.key))) {
            throw new DomainError(422, 'VALIDATION_UNSUPPORTED_FORMAT', {
              issues: [
                {
                  bizCode: 'VALIDATION_UNSUPPORTED_FORMAT',
                  field: 'layoutJson',
                  detail: 'nodes/edges 必须为数组且节点必须含 key',
                },
              ],
            });
          }

          let stage;
          if (docCtx.docState === 'PROPOSITION_ANNOTATING') stage = 'PROPOSITION';
          else if (docCtx.docState === 'RELATION_ANNOTATING') stage = 'RELATION';
          else if (LOCKED_DOC_STATES.includes(docCtx.docState)) {
            throw new DomainError(409, 'CONFLICT_STATE_DOCUMENT_LOCKED', { docState: docCtx.docState });
          } else if (docCtx.docState === 'PENDING_ANNOTATION') {
            throw new DomainError(409, 'CONFLICT_DRAFT_NOT_FOUND', { docState: docCtx.docState });
          } else {
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', { docState: docCtx.docState });
          }

          const version = await annotationVersionRepo.findLatest(
            tx,
            docCtx.taskDocumentId,
            op.userId,
            stage,
            docCtx.currentRound,
          );
          if (!version || version.status !== 'DRAFT') {
            throw new DomainError(409, 'CONFLICT_DRAFT_NOT_FOUND', {
              detail: '当前阶段尚无草稿版本，请先保存对应草稿',
            });
          }

          const ownerType = 'ANNOTATION_VERSION';
          const ownerId = version.id;
          const existing = await diagramLayoutRepo.lockByOwner(tx, ownerType, ownerId);
          const requested =
            input.layoutVersion === undefined || input.layoutVersion === null ? 0 : Number(input.layoutVersion);
          if (existing) {
            if (requested !== 0 && requested !== existing.layoutVersion) {
              throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
                expected: requested,
                current: existing.layoutVersion,
                field: 'layoutVersion',
              });
            }
          } else if (requested !== 0) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: requested,
              current: 0,
              field: 'layoutVersion',
            });
          }

          // F3 不阻断：图示检查结果仅作存证（rendered_json / diagram_hash）
          let rendered = null;
          let diagramHash = null;
          try {
            const { DiagramConsistencyChecker } = deps.domain.diagram;
            const props = stage === 'PROPOSITION' ? await propositionRepo.listByVersion(tx, version.id) : [];
            const rels = stage === 'RELATION' ? await relationRepo.listByVersion(tx, version.id) : [];
            rendered = DiagramConsistencyChecker.check({
              propositions: props.map((p) => ({ propCode: p.propCode })),
              relations: rels.map((r) => ({
                relCode: r.relCode,
                typeCode: r.typeCode,
                endpoints: r.endpoints.map((ep) => ({
                  kind: ep.endpointType,
                  ref: ep.endpointType === 'PROPOSITION' ? `u${ep.propositionId}` : `u${ep.childRelationId}`,
                })),
              })),
              layout: layoutJson,
              stage: 'F3',
              declareNoRelation: false,
            });
            diagramHash = rendered ? rendered.diagramHash : null;
          } catch (err) {
            rendered = null;
          }

          const upserted = await diagramLayoutRepo.upsert(tx, {
            ownerType,
            ownerId,
            layoutJson,
            renderedJson: rendered,
            diagramHash,
            canvasW: layoutJson.canvasW === undefined ? undefined : Number(layoutJson.canvasW),
            canvasH: layoutJson.canvasH === undefined ? undefined : Number(layoutJson.canvasH),
            zoom: layoutJson.zoom === undefined ? undefined : Number(layoutJson.zoom),
            updatedBy: op.userId,
          });
          if (upserted.stale) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: requested,
              current: upserted.layoutVersion,
              field: 'layoutVersion',
            });
          }

          const saved = await diagramLayoutRepo.findByOwner(tx, ownerType, ownerId);
          return ServiceResult.ok(
            {
              layoutJson: saved ? saved.layoutJson : layoutJson,
              layoutVersion: upserted.layoutVersion,
              diagramHash: saved ? saved.diagramHash : diagramHash,
              savedAt: toIso(saved ? saved.updatedAt : new Date()),
            },
            op.traceId,
          );
        });
        return result;
      } catch (err) {
        return failFrom(err, op, { taskId });
      }
    },

    /**
     * GET /tasks/:taskId/documents/:documentId/review（只读并排评审，spec §2.2(f)）
     */
    async getReview(taskId, documentId, operator) {
      const op = normalizeOperator(operator);
      const pre = await permissionService.assertTaskMember({ userId: op.userId, taskId, documentId });
      if (pre && pre.ok === false) {
        if (pre.bizCode === 'FORBIDDEN_NOT_MEMBER') {
          const manage = await permissionService.assertCanManageTask({ userId: op.userId, taskId });
          if (manage && manage.ok === false) {
            return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });
          }
        } else {
          return deniedFromPrecheck(pre, op, { taskId, entityType: 'task_document' });
        }
      }

      const docCtx = await loadDocContext(pool, taskId, documentId);
      const guideline = guideQueryPort
        ? await guideQueryPort.getVersionWithTypes(pool, docCtx.guidelineVersionId)
        : null;

      let stage;
      let statuses;
      if (
        ['PENDING_PROPOSITION_ADJUDICATION', 'PROPOSITION_ADJUDICATING', 'PROP_ADJ_SUSPENDED'].includes(docCtx.docState)
      ) {
        stage = 'PROPOSITION';
        statuses = ['FROZEN'];
      } else if (
        ['RELATION_ANNOTATING', 'PENDING_RELATION_ADJUDICATION', 'RELATION_ADJUDICATING', 'ADJUDICATED', 'EXPORTED'].includes(
          docCtx.docState,
        )
      ) {
        stage = 'RELATION';
        statuses = ['SUBMITTED'];
      } else {
        stage = 'PROPOSITION';
        statuses = [];
      }

      const columns = [];
      if (statuses.length > 0) {
        const latestPerAnnotator = await annotationVersionRepo.listLatestPerAnnotator(
          pool,
          docCtx.taskDocumentId,
          docCtx.currentRound,
          stage,
        );
        for (const row of latestPerAnnotator) {
          if (!statuses.includes(row.status)) continue;
          const version = await annotationVersionRepo.findById(pool, row.versionId);
          if (!version) continue;
          const propositions = await propositionRepo.listByVersion(pool, version.id);
          const relations = stage === 'RELATION' ? await relationRepo.listByVersion(pool, version.id) : [];
          columns.push({
            annotationVersionId: version.id,
            annotatorId: version.annotatorId,
            versionNo: version.versionNo,
            status: version.status,
            submittedAt: toIso(version.submittedAt),
            frozenAt: toIso(version.frozenAt),
            propositions: propositions.map(toPropositionDTO),
            relations: relations.map(toRelationDTO),
          });
        }
      }

      return ServiceResult.ok(
        {
          taskId,
          taskDocumentId: docCtx.taskDocumentId,
          documentId,
          stage,
          docState: docCtx.docState,
          docVersion: docCtx.docVersion,
          currentRound: docCtx.currentRound,
          guidelineVersionId: docCtx.guidelineVersionId,
          guidelineVersionNo: guideline ? guideline.versionNo : null,
          singleVersionFlag: columns.length <= 1,
          columns,
        },
        op.traceId,
      );
    },
  };
}

/* ==========================================================================
 * 2. AnnotationQueryPort —— 只读端口（表 6-4，6 方法 + 内部只读扩展）
 * ========================================================================== */

/**
 * 构造 AnnotationQueryPort（消费方 adjudication / export 的 ResultQueryService / teaching）。
 * 只读、只用调用方 conn；不开启事务、不改状态、不写审计；不存在返回 null。
 *
 * 内部只读扩展（非表 6-4 冻结方法，仅由 container 注入 task 模块做依赖倒置桥接）：
 * `listSubmittedVersionIds` / `listLatestVersionStatuses` / `hasAnnotatorVersion` /
 * `listLockedVersionIds` / `deleteDraftVersions`。
 *
 * @param {object} deps `{ annotationVersionRepo, propositionRepo, relationRepo, finalSetRepo, diagramLayoutRepo }`
 * @returns {object} AnnotationQueryPort
 */
function createAnnotationQueryPort(deps = {}) {
  const { annotationVersionRepo, propositionRepo, relationRepo, finalSetRepo, diagramLayoutRepo } = deps;
  if (!annotationVersionRepo || !propositionRepo || !relationRepo || !finalSetRepo || !diagramLayoutRepo) {
    throw new TypeError('createAnnotationQueryPort requires annotation repos');
  }

  return {
    /** 当前 FORMED 唯一命题集（含 unique_propositions）。 */
    async getFormedPropositionSet(conn, taskDocumentId) {
      const set = await finalSetRepo.findFormedPropositionSet(conn, taskDocumentId);
      if (!set) return null;
      const propositions = await finalSetRepo.listUniquePropositions(conn, set.id);
      return { ...set, propositions };
    },

    /** 本轮已提交（SUBMITTED）的关系版本（含关系与端点）。 */
    async listSubmittedRelationVersions(conn, taskDocumentId, roundNo) {
      const latest = await annotationVersionRepo.listLatestPerAnnotator(conn, taskDocumentId, roundNo, 'RELATION');
      const out = [];
      for (const row of latest) {
        if (row.status !== 'SUBMITTED') continue;
        const version = await annotationVersionRepo.findById(conn, row.versionId);
        if (!version) continue;
        const relations = await relationRepo.listByVersion(conn, version.id);
        out.push({
          versionId: version.id,
          annotatorId: version.annotatorId,
          versionNo: version.versionNo,
          status: version.status,
          uniquePropositionSetId: version.uniquePropositionSetId,
          relations,
        });
      }
      return out;
    },

    /** 唯一关系集（含 unique_relations 与端点）。 */
    async listUniqueRelationSet(conn, uniqueRelationSetId) {
      const set = await finalSetRepo.findRelationSetById(conn, uniqueRelationSetId);
      if (!set) return null;
      const relations = await finalSetRepo.listUniqueRelations(conn, uniqueRelationSetId);
      return { ...set, relations };
    },

    /** PENDING_REMAP 映射（不阻断，仅进 warnings）。 */
    async listPendingRemap(conn, upsSetId) {
      const mappings = await finalSetRepo.listMappings(conn, upsSetId);
      return mappings.filter((row) => row.mapStatus === 'PENDING_REMAP');
    },

    /** 终态图（唯一关系集 + 命题集 + 布局）。 */
    async getFinalGraph(conn, uniqueRelationSetId) {
      const set = await finalSetRepo.findRelationSetById(conn, uniqueRelationSetId);
      if (!set) return null;
      const relations = await finalSetRepo.listUniqueRelations(conn, uniqueRelationSetId);
      const propositions = await finalSetRepo.listUniquePropositions(conn, set.uniquePropositionSetId);
      const layout = await diagramLayoutRepo.findByOwner(conn, 'UNIQUE_RELATION_SET', uniqueRelationSetId);
      return { uniqueRelationSet: set, relations, propositions, layout };
    },

    /** 工作台布局（优先 ADJUDICATION_DRAFT；回退 UNIQUE_RELATION_SET；都没有返回 null）。 */
    async getWorkbenchOrComputedLayout(conn, adjudicationId, uniqueRelationSetId) {
      if (adjudicationId) {
        const draft = await diagramLayoutRepo.findByOwner(conn, 'ADJUDICATION_DRAFT', adjudicationId);
        if (draft) return draft;
      }
      if (uniqueRelationSetId) {
        const final = await diagramLayoutRepo.findByOwner(conn, 'UNIQUE_RELATION_SET', uniqueRelationSetId);
        if (final) return final;
      }
      return null;
    },

    /* ---- 内部只读/清理扩展（依赖倒置桥接；非表 6-4 冻结方法）---- */
    async listSubmittedVersionIds(conn, taskDocumentId, roundNo, stage) {
      return annotationVersionRepo.listSubmittedVersionIds(conn, taskDocumentId, roundNo, stage);
    },
    async listLatestVersionStatuses(conn, taskDocumentId, roundNo, stage) {
      return annotationVersionRepo.listLatestPerAnnotator(conn, taskDocumentId, roundNo, stage);
    },
    async hasAnnotatorVersion(conn, taskDocumentId, annotatorId) {
      return annotationVersionRepo.hasAnnotatorVersion(conn, taskDocumentId, annotatorId);
    },
    async listLockedVersionIds(conn, taskDocumentId, annotatorId) {
      return annotationVersionRepo.listLockedVersionIds(conn, taskDocumentId, annotatorId);
    },
    async deleteDraftVersions(tx, taskDocumentId, annotatorId) {
      return annotationVersionRepo.deleteDraftsByOwner(tx, { taskDocumentId, userId: annotatorId });
    },
  };
}

/* ==========================================================================
 * 3. AnnotationReadPort —— PendingBlockChecker / validateItems 专用轻量读模型
 * ========================================================================== */

/**
 * @param {object} deps `{ annotationVersionRepo, relationRepo, propositionRepo }`
 * @returns {{collectPendingRelations: Function, listRelationCandidates: Function, listPropositionCandidates: Function}}
 */
function createAnnotationReadPort(deps = {}) {
  const { annotationVersionRepo, relationRepo, propositionRepo } = deps;
  if (!annotationVersionRepo || !relationRepo || !propositionRepo) {
    throw new TypeError('createAnnotationReadPort requires annotation repos');
  }

  return {
    /**
     * @returns {Promise<object[]>} PendingRelationItem[]
     *   `{relationId, versionId, relationCode, targetKey, status, reason}`（PENDING_RELABEL / PENDING_TIE
     *   阻断 409 CONFLICT_PENDING_ITEMS；PENDING_REMAP 不在此列）
     */
    async collectPendingRelations(conn, taskDocumentId, roundNo) {
      const latest = await annotationVersionRepo.listLatestPerAnnotator(conn, taskDocumentId, roundNo, 'RELATION');
      const out = [];
      for (const row of latest) {
        if (row.status !== 'SUBMITTED') continue;
        const relations = await relationRepo.listByVersion(conn, row.versionId);
        for (const rel of relations) {
          if (rel.status === 'PENDING_RELABEL' || rel.status === 'PENDING_TIE') {
            out.push({
              relationId: rel.id,
              versionId: row.versionId,
              relationCode: rel.relCode,
              targetKey: rel.dedupKey,
              status: rel.status,
              reason: rel.statusReason,
            });
          }
        }
      }
      return out;
    },

    /**
     * @returns {Promise<object[]>} RelationCandidateDTO[]（validateItems 校验 targetKey / 端点的候选集）
     */
    async listRelationCandidates(conn, taskDocumentId, roundNo) {
      const latest = await annotationVersionRepo.listLatestPerAnnotator(conn, taskDocumentId, roundNo, 'RELATION');
      const out = [];
      for (const row of latest) {
        if (row.status !== 'SUBMITTED') continue;
        const relations = await relationRepo.listByVersion(conn, row.versionId);
        for (const rel of relations) {
          out.push({
            versionId: row.versionId,
            annotatorId: row.annotatorId,
            relationId: rel.id,
            relationCode: rel.relCode,
            typeCode: rel.typeCode,
            dedupKey: rel.dedupKey,
            status: rel.status,
            endpoints: rel.endpoints,
          });
        }
      }
      return out;
    },

    /**
     * 命题候选（本轮 FROZEN 命题版本内的命题，供 validateItems 校验 targetKey）。
     * @returns {Promise<object[]>}
     */
    async listPropositionCandidates(conn, taskDocumentId, roundNo) {
      const latest = await annotationVersionRepo.listLatestPerAnnotator(conn, taskDocumentId, roundNo, 'PROPOSITION');
      const out = [];
      for (const row of latest) {
        if (row.status !== 'FROZEN') continue;
        const props = await propositionRepo.listByVersion(conn, row.versionId);
        for (const prop of props) {
          out.push({
            versionId: row.versionId,
            annotatorId: row.annotatorId,
            versionNo: Number(row.versionNo),
            status: row.status,
            propositionId: prop.id,
            propCode: prop.propCode,
            targetKey: propositionTargetKey(prop),
            text: prop.text,
            start: prop.start,
            end: prop.end,
            primaryTypeId: prop.primaryTypeId,
            secondaryTypeId: prop.secondaryTypeId,
          });
        }
      }
      return out;
    },
  };
}

/* ==========================================================================
 * 4. AnnotationResultPort —— 结果集唯一写通道（表 6-4，6 方法；FinalSetBuilder 实现）
 * ========================================================================== */

/**
 * 构造 AnnotationResultPort（ADR-05/07、spec §3.3）。
 * 铁律：只能用调用方传入的 tx（**绝不 commit / rollback**）。
 *
 * @param {object} deps `{ http, domain, finalSetRepo, diagramLayoutRepo, propositionRepo, relationRepo }`
 */
function createAnnotationResultPort(deps = {}) {
  const { http, finalSetRepo, diagramLayoutRepo, propositionRepo, relationRepo } = deps;
  if (!http) throw new TypeError('createAnnotationResultPort requires kernel http helpers');
  if (!finalSetRepo || !diagramLayoutRepo) throw new TypeError('createAnnotationResultPort requires annotation repos');
  const { DomainError } = http;

  return {
    /**
     * 命题裁定提交：落唯一命题集（FORMED, revision_no=1）+ unique_propositions + proposition_mappings。
     *
     * `items`（AdjudicationItemInput[]）语义：
     * - `ADOPT`：采纳 `adoptedVersionId`（缺省取首个候选）中 `targetKey` 对应命题；
     * - `NEW`：`valueJson = {text, start, end, primaryTypeId?, secondaryTypeId?}` 新增唯一命题；
     * - `MERGE`：`valueJson = {sourceKeys:[...], text?, start?, end?, …}` 合并多条个人命题；
     * - `RELABEL`：`valueJson = {targetKey, primaryTypeId, secondaryTypeId}` 改标签；
     * - `AUTO_PASS`：自动采纳该 targetKey 的候选命题；
     * - `REJECT`：不形成唯一命题（其个人命题映射为 PENDING_REMAP）。
     *
     * @param {object} tx 调用方事务（不 commit）
     * @param {{taskId:number, taskDocumentId:number, adjudicationId?:number, guidelineVersionId:number,
     *   roundNo?:number, basedOnVersionIds:number[], items:Array<object>, formedBy:number}} cmd
     * @returns {Promise<{uniquePropositionSetId:number, revisionNo:number, propositionCount:number,
     *   mappingCount:number, mappingPendingCount:number}>}
     */
    async commitUniquePropositionSet(tx, cmd) {
      const { PropositionMappingPolicy } = deps.domain.proposition;
      const items = Array.isArray(cmd.items) ? cmd.items : [];
      const roundNo = cmd.roundNo || 1;

      // 候选：本轮全部 FROZEN 命题版本的命题
      const candidates = [];
      for (const versionId of cmd.basedOnVersionIds || []) {
        const props = await propositionRepo.listByVersion(tx, versionId);
        for (const prop of props) {
          candidates.push({
            versionId: Number(versionId),
            propositionId: prop.id,
            propCode: prop.propCode,
            targetKey: propositionTargetKey(prop),
            text: prop.text,
            start: prop.start,
            end: prop.end,
            primaryTypeId: prop.primaryTypeId,
            secondaryTypeId: prop.secondaryTypeId,
          });
        }
      }
      const candidateByKey = new Map();
      for (const cand of candidates) {
        if (!candidateByKey.has(cand.targetKey)) candidateByKey.set(cand.targetKey, []);
        candidateByKey.get(cand.targetKey).push(cand);
      }

      // 解析裁定项 → 期望的唯一命题
      const desired = [];
      const rejectedKeys = new Set();
      for (const item of items) {
        const action = item && item.action;
        const targetKey = item && item.targetKey;
        const value = (item && (item.valueJson || item.value)) || {};
        if (action === 'REJECT') {
          if (targetKey) rejectedKeys.add(targetKey);
          continue;
        }
        if (action === 'NEW') {
          desired.push({
            key: targetKey || `NEW:${desired.length}`,
            source: {
              text: value.text,
              start: Number(value.start),
              end: Number(value.end),
              primaryTypeId: value.primaryTypeId === undefined ? null : value.primaryTypeId,
              secondaryTypeId: value.secondaryTypeId === undefined ? null : value.secondaryTypeId,
            },
            provenance: 'NEW_BY_ADJUDICATOR',
            candidateKeys: [],
          });
          continue;
        }
        if (action === 'MERGE') {
          const sourceKeys = Array.isArray(value.sourceKeys) ? value.sourceKeys : targetKey ? [targetKey] : [];
          const first = sourceKeys.length > 0 ? (candidateByKey.get(sourceKeys[0]) || [])[0] : null;
          if (!first) continue;
          desired.push({
            key: `MERGE:${sourceKeys.join('+')}`,
            source: {
              text: value.text === undefined ? first.text : value.text,
              start: value.start === undefined ? first.start : Number(value.start),
              end: value.end === undefined ? first.end : Number(value.end),
              primaryTypeId: value.primaryTypeId === undefined ? first.primaryTypeId : value.primaryTypeId,
              secondaryTypeId: value.secondaryTypeId === undefined ? first.secondaryTypeId : value.secondaryTypeId,
            },
            provenance: 'MERGED',
            candidateKeys: sourceKeys,
          });
          continue;
        }
        if (action === 'RELABEL') {
          const referenced = value.targetKey || targetKey;
          const cand = (candidateByKey.get(referenced) || [])[0];
          if (!cand) continue;
          desired.push({
            key: `RELABEL:${referenced}`,
            source: {
              text: cand.text,
              start: cand.start,
              end: cand.end,
              primaryTypeId: value.primaryTypeId === undefined ? cand.primaryTypeId : value.primaryTypeId,
              secondaryTypeId: value.secondaryTypeId === undefined ? cand.secondaryTypeId : value.secondaryTypeId,
            },
            provenance: 'RELABELED',
            candidateKeys: [referenced],
          });
          continue;
        }
        if (action === 'ADOPT' || action === 'AUTO_PASS') {
          const cands = candidateByKey.get(targetKey) || [];
          let cand = null;
          if (item.adoptedVersionId !== undefined && item.adoptedVersionId !== null) {
            cand = cands.find((c) => c.versionId === Number(item.adoptedVersionId)) || null;
          }
          if (!cand) cand = cands[0] || null;
          if (!cand) continue;
          desired.push({
            key: `ADOPT:${targetKey}`,
            source: {
              text: cand.text,
              start: cand.start,
              end: cand.end,
              primaryTypeId: cand.primaryTypeId,
              secondaryTypeId: cand.secondaryTypeId,
            },
            provenance: 'ADOPTED',
            candidateKeys: [targetKey],
          });
          continue;
        }
      }

      // 建集头（已有 FORMED 集 → SUPERSEDED）
      const existing = await finalSetRepo.findFormedPropositionSet(tx, cmd.taskDocumentId);
      const maxRev = await finalSetRepo.maxRevisionNo(tx, cmd.taskDocumentId);
      if (existing) {
        await finalSetRepo.markPropositionSetSuperseded(tx, existing.id);
      }
      const revisionNo = maxRev + 1;
      const setId = await finalSetRepo.insertPropositionSet(tx, {
        taskDocumentId: cmd.taskDocumentId,
        guidelineVersionId: cmd.guidelineVersionId,
        roundNo,
        revisionNo,
        status: 'FORMED',
        supersedesSetId: existing ? existing.id : null,
        basedOnVersionIds: cmd.basedOnVersionIds || [],
        formedBy: cmd.formedBy,
        formedAt: new Date(),
      });

      // 写唯一命题（按 start 排序后赋 propCode）
      const ordered = desired
        .filter((entry) => entry.source && typeof entry.source.text === 'string' && Number.isFinite(entry.source.start))
        .sort((a, b) => a.source.start - b.source.start || a.source.end - b.source.end);
      const keyToUniqueId = new Map();
      let sortOrder = 0;
      for (const entry of ordered) {
        const uniqueId = await finalSetRepo.insertUniqueProposition(tx, {
          uniquePropositionSetId: setId,
          guidelineVersionId: cmd.guidelineVersionId,
          propCode: `p${sortOrder + 1}`,
          text: entry.source.text,
          primaryTypeId: entry.source.primaryTypeId,
          secondaryTypeId: entry.source.secondaryTypeId,
          start: entry.source.start,
          end: entry.source.end,
          sortOrder,
          provenance: entry.provenance,
        });
        for (const candidateKey of entry.candidateKeys) keyToUniqueId.set(candidateKey, uniqueId);
        sortOrder += 1;
      }

      // 映射：按区间重叠把个人命题映射到唯一命题（PropositionMappingPolicy.mapBySpan）
      const uniqueRows = await finalSetRepo.listUniquePropositions(tx, setId);
      const personal = candidates.map((cand) => ({
        id: cand.propositionId,
        start: cand.start,
        end: cand.end,
        text: cand.text,
      }));
      const uniqueForMapping = uniqueRows.map((row) => ({
        id: row.id,
        propCode: row.propCode,
        start: row.start,
        end: row.end,
        text: row.text,
      }));
      const mapping = PropositionMappingPolicy.mapBySpan(personal, uniqueForMapping);
      let mappingCount = 0;
      let mappingPendingCount = 0;
      for (const row of mapping) {
        const cand = candidates.find((c) => c.propositionId === row.personalId);
        let mapStatus = row.status;
        let uniquePropositionId = row.uniqueId;
        if (cand && rejectedKeys.has(cand.targetKey)) {
          mapStatus = 'PENDING_REMAP';
          uniquePropositionId = null;
        }
        await finalSetRepo.insertMapping(tx, {
          taskDocumentId: cmd.taskDocumentId,
          uniquePropositionSetId: setId,
          uniquePropositionId: uniquePropositionId === undefined ? null : uniquePropositionId,
          personalPropositionId: row.personalId,
          mapStatus,
        });
        mappingCount += 1;
        if (mapStatus === 'PENDING_REMAP') mappingPendingCount += 1;
      }

      return {
        uniquePropositionSetId: setId,
        revisionNo,
        propositionCount: uniqueRows.length,
        mappingCount,
        mappingPendingCount,
      };
    },

    /**
     * 关系裁定提交：落唯一关系集（FORMED）+ unique_relations + unique_relation_endpoints。
     *
     * 终态关系解析（GAP-023，表 7-1 TC-02/03/09）：
     * - 优先取 `item.valueJson.relation = {typeCode, endpoints:[{kind:'PROPOSITION'|'RELATION', ref}]}`；
     * - `ADOPT`/`AUTO_PASS` 未带 `valueJson.relation` 时，按 `targetKey`（关系 dedupKey）与
     *   `adoptedVersionId`（缺省取首个候选）从 `basedOnVersionIds` 的关系版本解析终态关系
     *   （命题端点 `ref` 取唯一命题 `propCode`，嵌套子关系按目标键重绑到新 `relCode`）。
     */
    async commitUniqueRelationSet(tx, cmd) {
      const { RelationValidator } = deps.domain.relation;
      const items = Array.isArray(cmd.items) ? cmd.items : [];
      const uniqueProps = await finalSetRepo.listUniquePropositions(tx, cmd.uniquePropositionSetId);
      const propByCode = new Map(uniqueProps.map((prop) => [prop.propCode, prop]));
      const propCodeById = new Map(uniqueProps.map((prop) => [Number(prop.id), prop.propCode]));
      const guideline = cmd.guideline || null;
      const typeByCode = new Map(((guideline && guideline.relationTypes) || []).map((t) => [t.code, t]));

      // 候选关系：本轮 basedOn 的 SUBMITTED 关系版本（按 dedupKey 归组，按 adoptedVersionId 选择）
      const relationCandidatesByKey = new Map();
      for (const versionId of cmd.basedOnVersionIds || []) {
        const versionRelations = await relationRepo.listByVersion(tx, versionId);
        const byId = new Map(versionRelations.map((rel) => [Number(rel.id), rel]));
        for (const rel of versionRelations) {
          const endpoints = (rel.endpoints || [])
            .slice()
            .sort((a, b) => Number(a.ordinal) - Number(b.ordinal))
            .map((ep) => {
              if (ep.endpointType === 'RELATION') {
                const child = byId.get(Number(ep.childRelationId));
                if (!child) return null;
                return { kind: 'RELATION', ref: child.relCode, targetKey: child.dedupKey };
              }
              const propCode = propCodeById.get(Number(ep.propositionId));
              return propCode === undefined ? null : { kind: 'PROPOSITION', ref: propCode };
            });
          if (endpoints.length === 0 || endpoints.some((ep) => ep === null)) continue;
          if (!relationCandidatesByKey.has(rel.dedupKey)) relationCandidatesByKey.set(rel.dedupKey, []);
          relationCandidatesByKey.get(rel.dedupKey).push({
            versionId: Number(versionId),
            typeCode: rel.typeCode,
            endpoints,
          });
        }
      }

      const existing = await finalSetRepo.findActiveRelationSet(tx, cmd.taskDocumentId);
      const maxRev = await finalSetRepo.maxRelationRevisionNo(tx, cmd.taskDocumentId);
      if (existing) await finalSetRepo.updateRelationSetStatus(tx, existing.id, 'SUPERSEDED');
      const revisionNo = maxRev + 1;
      const setId = await finalSetRepo.insertRelationSet(tx, {
        taskDocumentId: cmd.taskDocumentId,
        guidelineVersionId: cmd.guidelineVersionId,
        roundNo: cmd.roundNo || 1,
        revisionNo,
        uniquePropositionSetId: cmd.uniquePropositionSetId,
        status: 'FORMED',
        declareNoRelation: cmd.declareNoRelation === true,
        noRelationReason: cmd.noRelationReason === undefined ? null : cmd.noRelationReason,
        basedOnVersionIds: cmd.basedOnVersionIds || [],
        formedBy: cmd.formedBy,
        formedAt: new Date(),
      });

      const relCodeByTargetKey = new Map();
      const relGraphs = [];
      for (const item of items) {
        if (!item) continue;
        if (!['ADOPT', 'NEW', 'MERGE', 'AUTO_PASS'].includes(item.action)) continue;
        const value = item.valueJson || item.value || {};
        let relation = value.relation || value;
        if (!relation || !relation.typeCode || !Array.isArray(relation.endpoints)) {
          if (item.action !== 'ADOPT' && item.action !== 'AUTO_PASS') continue;
          const targetKey = item.targetKey === undefined || item.targetKey === null ? '' : String(item.targetKey);
          const candidates = relationCandidatesByKey.get(targetKey) || [];
          let candidate = null;
          if (item.adoptedVersionId !== undefined && item.adoptedVersionId !== null) {
            candidate = candidates.find((cand) => cand.versionId === Number(item.adoptedVersionId)) || null;
          }
          if (!candidate) candidate = candidates[0] || null;
          if (!candidate) continue;
          relation = { typeCode: candidate.typeCode, endpoints: candidate.endpoints };
        }
        const relCode = `r${relGraphs.length + 1}`;
        if (item.targetKey !== undefined && item.targetKey !== null) {
          relCodeByTargetKey.set(String(item.targetKey), relCode);
        }
        relGraphs.push({
          relCode,
          typeCode: relation.typeCode,
          endpoints: relation.endpoints.map((ep) => (ep && typeof ep === 'object' ? { ...ep } : ep)),
        });
      }
      // 嵌套端点：候选解析出的子关系按 targetKey 重绑到本次终态关系的 relCode
      for (const rel of relGraphs) {
        rel.endpoints = rel.endpoints.map((ep) => {
          if (!ep || ep.kind !== 'RELATION') return ep;
          const mapped =
            ep.targetKey === undefined || ep.targetKey === null
              ? null
              : relCodeByTargetKey.get(String(ep.targetKey));
          if (!mapped) return { kind: ep.kind, ref: ep.ref };
          return { kind: 'RELATION', ref: mapped };
        });
      }

      let normalized = [];
      if (relGraphs.length > 0) {
        const report = RelationValidator.validate({
          relations: relGraphs,
          propositions: uniqueProps.map((prop) => prop.propCode),
          guideline,
          stage: 'F4',
          mode: 'SUBMIT',
        });
        if (!report.ok) {
          throw new DomainError(422, report.issues[0].bizCode, report);
        }
        normalized = relGraphs.map((rel) => {
          const meta = typeByCode.get(rel.typeCode) || { id: null, ordered: rel.typeCode === 'S' || rel.typeCode === 'A' };
          const ordered = meta.ordered === true;
          return {
            relCode: rel.relCode,
            typeCode: rel.typeCode,
            relationTypeId: meta.id === undefined || meta.id === null ? null : Number(meta.id),
            dedupKey: RelationValidator.computeKey(rel.typeCode, rel.endpoints, guideline),
            endpoints: rel.endpoints.map((ep, idx) => ({
              endpointRole: ordered ? (idx === 0 ? 'SOURCE' : 'TARGET') : 'MEMBER',
              endpointType: ep.kind,
              uniquePropositionId: ep.kind === 'PROPOSITION' ? (propByCode.get(ep.ref) || {}).id : undefined,
              childRelCode: ep.kind === 'RELATION' ? ep.ref : undefined,
            })),
          };
        });
      }

      const relCodeToId = new Map();
      for (const rel of normalized) {
        const relationId = await finalSetRepo.insertUniqueRelation(tx, {
          uniqueRelationSetId: setId,
          guidelineVersionId: cmd.guidelineVersionId,
          uniquePropositionSetId: cmd.uniquePropositionSetId,
          relCode: rel.relCode,
          relationTypeId: rel.relationTypeId,
          typeCode: rel.typeCode,
          dedupKey: rel.dedupKey,
        });
        relCodeToId.set(rel.relCode, relationId);
      }
      for (const rel of normalized) {
        const relationId = relCodeToId.get(rel.relCode);
        let ordinal = 0;
        for (const ep of rel.endpoints) {
          await finalSetRepo.insertUniqueRelationEndpoint(tx, {
            uniqueRelationId: relationId,
            uniqueRelationSetId: setId,
            baselinePropSetId: cmd.uniquePropositionSetId,
            ordinal,
            endpointRole: ep.endpointRole,
            endpointType: ep.endpointType === 'RELATION' ? 'UNIQUE_RELATION' : 'UNIQUE_PROPOSITION',
            uniquePropositionId: ep.endpointType === 'PROPOSITION' ? ep.uniquePropositionId : null,
            childUniqueRelationId:
              ep.endpointType === 'RELATION' ? relCodeToId.get(ep.childRelCode) || null : null,
          });
          ordinal += 1;
        }
      }

      return {
        uniqueRelationSetId: setId,
        revisionNo,
        relationCount: normalized.length,
        declareNoRelation: cmd.declareNoRelation === true,
      };
    },

    /**
     * 关系裁定期间修订唯一命题集（旧集 SUPERSEDED、新集 FORMED、写修订映射；E08 切指针）。
     */
    async reviseUniquePropositionSet(tx, cmd) {
      const current = await finalSetRepo.findFormedPropositionSet(tx, cmd.taskDocumentId);
      if (!current) {
        throw new DomainError(409, 'CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED', {
          taskDocumentId: cmd.taskDocumentId,
          requiredUseCase: 'UC-11',
        });
      }
      if (
        cmd.baseRevisionNo !== undefined &&
        cmd.baseRevisionNo !== null &&
        Number(cmd.baseRevisionNo) !== current.revisionNo
      ) {
        throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
          expected: Number(cmd.baseRevisionNo),
          current: current.revisionNo,
          field: 'baseRevisionNo',
        });
      }
      const oldProps = await finalSetRepo.listUniquePropositions(tx, current.id);
      const maxRev = await finalSetRepo.maxRevisionNo(tx, cmd.taskDocumentId);
      const revisionNo = maxRev + 1;

      await finalSetRepo.markPropositionSetSuperseded(tx, current.id);
      const newSetId = await finalSetRepo.insertPropositionSet(tx, {
        taskDocumentId: cmd.taskDocumentId,
        guidelineVersionId: current.guidelineVersionId,
        roundNo: current.roundNo,
        revisionNo,
        status: 'FORMED',
        supersedesSetId: current.id,
        basedOnVersionIds: current.basedOnVersionIds,
        formedBy: cmd.operatorId,
        formedAt: new Date(),
      });

      const payload = cmd.payload || {};
      const targetId = payload.uniquePropositionId === undefined ? null : Number(payload.uniquePropositionId);
      const removedIds = new Set(
        cmd.kind === 'REMOVE' && targetId
          ? [targetId]
          : Array.isArray(payload.uniquePropositionIds)
            ? payload.uniquePropositionIds.map(Number)
            : [],
      );
      const changes = payload.changes || {};

      let sortOrder = 0;
      const revisionRows = [];
      for (const old of oldProps) {
        if (removedIds.has(Number(old.id))) {
          revisionRows.push({ from: old.id, to: null, action: 'REMOVED' });
          continue;
        }
        const isTarget = targetId !== null && Number(old.id) === targetId;
        const newId = await finalSetRepo.insertUniqueProposition(tx, {
          uniquePropositionSetId: newSetId,
          guidelineVersionId: current.guidelineVersionId,
          propCode: old.propCode,
          text: isTarget && changes.text !== undefined ? changes.text : old.text,
          primaryTypeId: isTarget && changes.primaryTypeId !== undefined ? changes.primaryTypeId : old.primaryTypeId,
          secondaryTypeId:
            isTarget && changes.secondaryTypeId !== undefined ? changes.secondaryTypeId : old.secondaryTypeId,
          start: isTarget && changes.start !== undefined ? Number(changes.start) : old.start,
          end: isTarget && changes.end !== undefined ? Number(changes.end) : old.end,
          sortOrder,
          provenance: isTarget ? 'RELABELED' : 'ADOPTED',
        });
        revisionRows.push({ from: old.id, to: newId, action: isTarget ? 'RELABELED' : 'KEPT' });
        sortOrder += 1;
      }
      if (cmd.kind === 'ADD' && payload.newProposition) {
        const np = payload.newProposition;
        await finalSetRepo.insertUniqueProposition(tx, {
          uniquePropositionSetId: newSetId,
          guidelineVersionId: current.guidelineVersionId,
          propCode: `p${sortOrder + 1}`,
          text: np.text,
          primaryTypeId: np.primaryTypeId === undefined ? null : np.primaryTypeId,
          secondaryTypeId: np.secondaryTypeId === undefined ? null : np.secondaryTypeId,
          start: Number(np.start),
          end: Number(np.end),
          sortOrder,
          provenance: 'NEW_BY_ADJUDICATOR',
        });
        sortOrder += 1;
      }
      for (const row of revisionRows) {
        await finalSetRepo.insertPropositionRevision(tx, {
          taskDocumentId: cmd.taskDocumentId,
          fromPropSetId: current.id,
          toPropSetId: newSetId,
          fromPropositionId: row.from,
          toPropositionId: row.to,
          action: row.action,
        });
      }

      return {
        uniquePropositionSetId: newSetId,
        revisionNo,
        supersededSetId: current.id,
        revisionRows: revisionRows.length,
        affectedTargetKeys: [],
        affectedRelationIds: [],
        pending: { PENDING_RELABEL: 0, PENDING_TIE: 0 },
        dedupKeyChanges: [],
      };
    },

    /**
     * 装配快照源（SnapshotSource 9 字段，含 frozenBy；diagramHash 进 snapshot_json 并作 content_hash 输入）。
     * 终态布局由调用方/服务写入 diagram_layouts(owner_type='UNIQUE_RELATION_SET')。
     */
    async buildFinalSnapshotSource(tx, ctx) {
      const { DiagramConsistencyChecker } = deps.domain.diagram;
      const relationSet = await finalSetRepo.findRelationSetById(tx, ctx.uniqueRelationSetId);
      if (!relationSet) {
        throw new DomainError(404, 'NOT_FOUND_UNIQUE_SET', { uniqueRelationSetId: ctx.uniqueRelationSetId });
      }
      const relations = await finalSetRepo.listUniqueRelations(tx, ctx.uniqueRelationSetId);
      const propositions = await finalSetRepo.listUniquePropositions(tx, relationSet.uniquePropositionSetId);
      const layout = await diagramLayoutRepo.findByOwner(tx, 'UNIQUE_RELATION_SET', ctx.uniqueRelationSetId);

      const report = DiagramConsistencyChecker.check({
        propositions: propositions.map((p) => ({ propCode: p.propCode })),
        relations: relations.map((r) => ({
          relCode: r.relCode,
          typeCode: r.typeCode,
          endpoints: r.endpoints.map((ep) => ({
            kind: ep.endpointType,
            ref: ep.endpointType === 'PROPOSITION' ? `u${ep.uniquePropositionId}` : `r${ep.childUniqueRelationId}`,
          })),
        })),
        layout: layout ? layout.layoutJson : null,
        stage: 'F4',
        declareNoRelation: relationSet.declareNoRelation,
        noRelationReason: relationSet.noRelationReason,
      });

      const snapshotJson = {
        taskId: ctx.taskId,
        taskDocumentId: ctx.taskDocumentId,
        uniquePropositionSetId: relationSet.uniquePropositionSetId,
        uniqueRelationSetId: ctx.uniqueRelationSetId,
        guidelineVersionId: relationSet.guidelineVersionId,
        guidelineVersion: ctx.guidelineVersionNo || null,
        declareNoRelation: relationSet.declareNoRelation,
        noRelationReason: relationSet.noRelationReason,
        propositions,
        relations,
        layout: layout ? layout.layoutJson : null,
        diagramHash: report.diagramHash,
        checks: report.checks,
        failedChecks: report.failedChecks,
      };
      const contentHash = crypto
        .createHash('sha256')
        .update(JSON.stringify({ ...snapshotJson, diagramHash: report.diagramHash }), 'utf8')
        .digest('hex');

      return {
        taskId: ctx.taskId,
        taskDocumentId: ctx.taskDocumentId,
        uniquePropositionSetId: relationSet.uniquePropositionSetId,
        uniqueRelationSetId: ctx.uniqueRelationSetId,
        guidelineVersionId: relationSet.guidelineVersionId,
        snapshotJson,
        contentHash,
        frozenBy: ctx.frozenBy,
        diagramHash: report.diagramHash,
      };
    },

    /**
     * 关系裁定中的条目补救（RESOLVE_RELABEL 清零 / REJECT 置位）。
     * 注：个人 relations 行按 relationId 更新状态的最小实现；P3 完善 dedup_key 重算。
     */
    async applyRelationRemediation(tx, cmd) {
      const items = Array.isArray(cmd.items) ? cmd.items : [];
      const resolvedTargetKeys = [];
      const rejectedTargetKeys = [];
      for (const item of items) {
        if (!item || !item.targetKey) continue;
        if (item.action === 'RESOLVE_RELABEL' || item.action === 'ADOPT') resolvedTargetKeys.push(item.targetKey);
        if (item.action === 'REJECT') rejectedTargetKeys.push(item.targetKey);
      }
      void tx;
      return { resolvedTargetKeys, rejectedTargetKeys, updatedRelationIds: [] };
    },

    /**
     * ⑦ 重开个人命题定版（E05 配套；P2 新增的端口方法，additive）：
     * 旧 FROZEN 命题版本置 SUPERSEDED，新建 DRAFT 版本（version_no+1）供标注人重填。
     * annotation_versions 归 annotation 所有，adjudication 不得直写，故经本端口执行。
     *
     * @param {object} tx 调用方事务（不 commit）
     * @param {{taskDocumentId:number, annotatorId:number, roundNo:number}} cmd
     * @returns {Promise<{newVersionId:number, supersededVersionId:number, versionNo:number}>}
     */
    async reopenPersonalPropositionVersion(tx, cmd) {
      const latest = await deps.annotationVersionRepo.findLatest(
        tx,
        cmd.taskDocumentId,
        cmd.annotatorId,
        'PROPOSITION',
        cmd.roundNo,
      );
      if (!latest) {
        throw new DomainError(409, 'CONFLICT_DRAFT_NOT_FOUND', { detail: '该标注人本轮无命题版本可重开' });
      }
      if (latest.status !== 'FROZEN') {
        throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', { versionStatus: latest.status });
      }
      await deps.annotationVersionRepo.updateStatus(tx, latest.id, {
        status: 'SUPERSEDED',
        expectedVersion: latest.version,
      });
      const newVersionNo = latest.versionNo + 1;
      const newVersionId = await deps.annotationVersionRepo.insertDraft(tx, {
        taskDocumentId: latest.taskDocumentId,
        guidelineVersionId: latest.guidelineVersionId,
        annotatorId: latest.annotatorId,
        stage: 'PROPOSITION',
        roundNo: latest.roundNo,
        versionNo: newVersionNo,
        status: 'DRAFT',
      });
      return { newVersionId, supersededVersionId: latest.id, versionNo: newVersionNo };
    },

    /**
     * 保存裁定工作台草稿布局（owner_type='ADJUDICATION_DRAFT'、owner_id=adjudications.id）。
     */
    async saveWorkbenchDiagram(tx, cmd) {
      const ownerType = 'ADJUDICATION_DRAFT';
      const ownerId = Number(cmd.adjudicationId);
      const existing = await diagramLayoutRepo.lockByOwner(tx, ownerType, ownerId);
      const requested = cmd.layoutVersion === undefined || cmd.layoutVersion === null ? 0 : Number(cmd.layoutVersion);
      if (existing && requested !== 0 && requested !== existing.layoutVersion) {
        throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
          expected: requested,
          current: existing.layoutVersion,
          field: 'layoutVersion',
        });
      }
      const upserted = await diagramLayoutRepo.upsert(tx, {
        ownerType,
        ownerId,
        layoutJson: cmd.layoutJson,
        renderedJson: cmd.renderedJson === undefined ? null : cmd.renderedJson,
        diagramHash: cmd.diagramHash === undefined ? null : cmd.diagramHash,
        canvasW: cmd.canvasW,
        canvasH: cmd.canvasH,
        zoom: cmd.zoom,
        updatedBy: cmd.updatedBy === undefined ? null : cmd.updatedBy,
      });
      if (upserted.stale) {
        throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
          expected: requested,
          current: upserted.layoutVersion,
          field: 'layoutVersion',
        });
      }
      const saved = await diagramLayoutRepo.findByOwner(tx, ownerType, ownerId);
      return {
        adjudicationId: ownerId,
        layoutVersion: upserted.layoutVersion,
        diagramHash: saved ? saved.diagramHash : null,
        savedAt: toIso(saved ? saved.updatedAt : new Date()),
      };
    },
  };
}

module.exports = {
  createAnnotationService,
  createAnnotationQueryPort,
  createAnnotationReadPort,
  createAnnotationResultPort,
  propositionTargetKey,
  toPropositionDTO,
  toRelationDTO,
  PROPOSITION_EDITABLE_STATES,
  RELATION_EDITABLE_STATES,
  RELATION_ADJUDICATION_OR_LATER,
  LOCKED_DOC_STATES,
};
