'use strict';

/**
 * task 模块应用服务层（设计表 5-3、表 6-3/6-4，spec §1.1）。
 *
 * 本文件包含：
 * 1. TaskDocumentQueryPort（表 6-4，5 方法）；
 * 2. AssignmentPolicy（checkExclusive）；
 * 3. TaskService（任务容器端点，spec §2.2(a)/(b)，T6）；
 * 4. DocumentService（数据池文书与 correctReason，表 6-3、spec §2.2(d)，T6）。
 *
 * 另两个协作对象在独立文件（eslint 静态规则豁免位 / 端口约定）：
 * - WorkflowPort（状态唯一写入口）→ `./workflowPort.js`；
 * - TaskAccessPort（注入 kernel/identity.PermissionService）→ `./taskAccessPort.js`。
 *
 * 分层约束（ADR-02 / spec §1.2）：service 负责编排、withTransaction(fn)、调端口与共享 domain，
 * 返回 ServiceResult<T>；不写 SQL（SQL 只在 repo）；不复制领域规则。
 */

const crypto = require('node:crypto');
const { normalizeOperator, toIso, auditAccessDenied, auditBusinessFailure, generateCode } = require('../../shared/audit');
const { createWorkflowPort, DOC_EVENTS, TASK_STATUSES } = require('./workflowPort');
const { createTaskAccessPort } = require('./taskAccessPort');

/** 任务态集合（校验 query.status 用）。 */
const TASK_STATUS_SET = new Set(TASK_STATUSES);

/** 允许改派成员的文书态（spec §2.2(b)）。 */
const MEMBER_EDITABLE_DOC_STATES = Object.freeze([
  'PENDING_ANNOTATION',
  'PROPOSITION_ANNOTATING',
  'PENDING_PROPOSITION_ADJUDICATION',
  'PROP_ADJ_SUSPENDED',
]);
/** 成员改派 → 409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED 的文书态。 */
const MEMBER_LOCKED_DOC_STATES_TRANSITION = Object.freeze([
  'PROPOSITION_ADJUDICATING',
  'RELATION_ANNOTATING',
  'PENDING_RELATION_ADJUDICATION',
  'RELATION_ADJUDICATING',
]);
/** 成员改派 → 409 CONFLICT_STATE_DOCUMENT_LOCKED 的文书态。 */
const MEMBER_LOCKED_DOC_STATES_FINAL = Object.freeze(['ADJUDICATED', 'EXPORTED', 'TERMINATED']);

/** 「已提交」任务的过渡兼容字段判定（spec §2.2(i)）。 */
const ANNOTATION_SUBMITTED_STATUSES = Object.freeze([
  'PENDING_PROPOSITION_ADJUDICATION',
  'RELATION_ANNOTATING',
  'PENDING_RELATION_ADJUDICATION',
  'ADJUDICATED',
  'EXPORTED',
]);
const ADJUDICATED_STATUSES = Object.freeze(['ADJUDICATED', 'EXPORTED']);

/** 关系裁定中/已裁定的文书态（correctReason 用）。 */
const DOC_LOCKED_FINAL_STATES = Object.freeze(['ADJUDICATED', 'EXPORTED', 'TERMINATED']);

const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';
const toBool = (value) => value === true || value === 1 || value === '1' || value === 'true';

/** 数组按 key 分组。 */
function groupBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

/** documents 行 → DocumentDTO（spec §2.2(d)）。 */
function toDocumentDTO(row, options = {}) {
  if (!row) return null;
  const dto = {
    id: Number(row.id),
    docCode: row.doc_code,
    title: row.title,
    docType: row.doc_type,
    caseType: row.case_type,
    detail: row.detail === undefined ? null : row.detail,
    sourceHash: row.source_hash,
    textLengthUtf16: Number(row.text_length_utf16),
    reasonStart: row.reason_start === null || row.reason_start === undefined ? null : Number(row.reason_start),
    reasonEnd: row.reason_end === null || row.reason_end === undefined ? null : Number(row.reason_end),
    reasonStatus: row.reason_status,
    uploadedBy: row.uploaded_by === null || row.uploaded_by === undefined ? null : Number(row.uploaded_by),
    createdAt: toIso(row.created_at),
  };
  if (options.includeSourceText) {
    dto.sourceText = row.source_text === undefined ? null : row.source_text;
    dto.reasonText = deriveReasonText(row);
  }
  return dto;
}

/** reasonText 派生（JS slice，不落库）。 */
function deriveReasonText(row) {
  const text = row.source_text === undefined || row.source_text === null ? '' : String(row.source_text);
  const start = row.reason_start === null || row.reason_start === undefined ? null : Number(row.reason_start);
  const end = row.reason_end === null || row.reason_end === undefined ? null : Number(row.reason_end);
  if (start === null || end === null) return '';
  return text.slice(start, end);
}

/** 文本清洗（CRLF→LF、≥3 连续空行压为 2、首尾 trim；与旧 documents.js 一致）。 */
function cleanText(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** sha256(utf8) → 64 位小写 hex。 */
function sha256Hex(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

/**
 * 解析上传文件文本（沿用现有 unpdf / mammoth；.doc 不支持）。
 * @param {Buffer} buffer
 * @param {string} filename
 * @returns {Promise<string>} 原始文本（未清洗）
 */
async function parseBufferText(buffer, filename) {
  const name = String(filename || '').toLowerCase();
  if (name.endsWith('.txt')) return buffer.toString('utf8');
  if (name.endsWith('.docx')) {
    // eslint-disable-next-line global-require
    const mammoth = require('mammoth');
    const data = await mammoth.extractRawText({ buffer });
    return data.value || '';
  }
  if (name.endsWith('.pdf')) {
    // eslint-disable-next-line global-require
    const { extractText, getDocumentProxy } = require('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const result = await extractText(pdf, { mergePages: true });
    return result.text || '';
  }
  return '';
}

/** 是否支持的文件扩展名。 */
function isSupportedFile(filename) {
  const name = String(filename || '').toLowerCase();
  return name.endsWith('.txt') || name.endsWith('.docx') || name.endsWith('.pdf');
}

/* ==========================================================================
 * 1. TaskDocumentQueryPort —— 文书读取/锁定/指针切换（表 6-4）
 * ========================================================================== */

/**
 * 构造 TaskDocumentQueryPort（跨模块端口，表 6-4；消费方 annotation / adjudication / export）。
 *
 * @param {object} deps `{ taskDocumentRepo, taskDocumentQueryBridge? }`
 *   `taskDocumentQueryBridge`：container 注入的 annotation 只读查询（`listSubmittedVersionIds`），
 *   用于依赖倒置（annotation_versions 归 annotation 所有）。
 * @returns {object} TaskDocumentQueryPort
 */
function createTaskDocumentQueryPort(deps = {}) {
  const { taskDocumentRepo, taskRepo, documentRepo, taskDocumentQueryBridge } = deps;
  if (!taskDocumentRepo) throw new TypeError('createTaskDocumentQueryPort requires taskDocumentRepo');

  return {
    /**
     * 文书上下文（供 annotation / adjudication 做区间与原句校验）：
     * 返回 `documents.source_text` 与 `reasonStart/reasonEnd/textLengthUtf16` 等只读字段。
     * 说明：documents 归 task 所有，annotation 不得直读，故在既有 5 方法之外追加本只读方法
     * （additive，不改变表 6-4 已冻结的 5 个方法签名）。
     *
     * @param {object} conn pool 或事务连接
     * @param {number} taskId
     * @param {number} documentId
     * @returns {Promise<object|null>}
     */
    async getDocumentContext(conn, taskId, documentId) {
      const doc = await taskDocumentRepo.findTaskDocument(conn, taskId, documentId);
      if (!doc) return null;
      const documentRow = documentRepo ? await documentRepo.findById(conn, doc.documentId) : null;
      if (!documentRow) return null;
      return {
        taskId: doc.taskId,
        taskDocumentId: doc.id,
        documentId: doc.documentId,
        guidelineVersionId: doc.guidelineVersionId,
        docState: doc.docState,
        docVersion: doc.version,
        currentRound: doc.currentRound,
        taskStatus: doc.taskStatus,
        activeUniquePropSetId: doc.activeUniquePropSetId,
        activeUniqueRelSetId: doc.activeUniqueRelSetId,
        sourceText: documentRow.source_text,
        textLengthUtf16: Number(documentRow.text_length_utf16),
        reasonStart:
          documentRow.reason_start === null || documentRow.reason_start === undefined
            ? null
            : Number(documentRow.reason_start),
        reasonEnd:
          documentRow.reason_end === null || documentRow.reason_end === undefined
            ? null
            : Number(documentRow.reason_end),
        reasonStatus: documentRow.reason_status,
        docCode: documentRow.doc_code,
        title: documentRow.title,
        docType: documentRow.doc_type,
        caseType: documentRow.case_type,
      };
    },

    /**
     * @param {number} taskId
     * @param {number} documentId
     * @returns {Promise<object|null>} TaskDocumentDTO
     */
    async getTaskDocument(taskId, documentId) {
      const found = await taskDocumentRepo.findTaskDocument(deps.pool, taskId, documentId);
      return found || null;
    },

    /**
     * 任务摘要（additive 只读方法；导出/专家开关判定用）：`tasks` 行 → 驼峰对象。
     * @param {object} conn pool 或事务连接
     * @param {number} taskId
     * @returns {Promise<object|null>} `{id, taskCode, name, status, guidelineVersionId,
     *   expertReferralEnabled, expertBackfillDays, createdBy, version}`；不存在返回 null
     */
    async getTask(conn, taskId) {
      if (!taskRepo) throw new Error('TaskDocumentQueryPort.getTask requires taskRepo');
      const row = await taskRepo.findById(conn, taskId);
      if (!row) return null;
      return {
        id: Number(row.id),
        taskCode: row.task_code,
        name: row.name,
        status: row.status,
        guidelineVersionId: Number(row.guideline_version_id),
        expertReferralEnabled: Number(row.expert_referral_enabled) === 1,
        expertBackfillDays: Number(row.expert_backfill_days),
        createdBy: Number(row.created_by),
        version: Number(row.version),
      };
    },

    /**
     * 任务下全部文书（additive 只读方法；导出聚合用），按 `sequence_no, id` 升序。
     * @param {object} conn pool 或事务连接
     * @param {number} taskId
     * @returns {Promise<object[]>} TaskDocumentDTO[]
     */
    async listTaskDocuments(conn, taskId) {
      return taskDocumentRepo.listByTask(conn, taskId);
    },

    /**
     * 事务内锁单文书行（`SELECT ... FOR UPDATE task_documents`）。
     * @param {object} tx
     * @param {number} taskId
     * @param {number} documentId
     * @returns {Promise<object|null>} TaskDocumentDTO；不存在返回 null
     */
    async lockTaskDocument(tx, taskId, documentId) {
      const found = await taskDocumentRepo.lockTaskDocument(tx, taskId, documentId);
      return found || null;
    },

    /**
     * 只切活动唯一命题集指针，不改 doc_state（E08 / spec §3.2）。
     * @returns {Promise<void>}
     */
    async switchActivePropositionSet(tx, taskDocumentId, setId) {
      await taskDocumentRepo.switchActivePropositionSet(tx, taskDocumentId, setId);
    },

    /**
     * 只切活动唯一关系集指针，不改 doc_state（E12；无 E* 事件）。
     * @returns {Promise<void>}
     */
    async switchActiveRelationSet(tx, taskDocumentId, setId) {
      await taskDocumentRepo.switchActiveRelationSet(tx, taskDocumentId, setId);
    },

    /**
     * 本轮某阶段已提交/冻结的标注版本 id 列表（裁定候选列输入）。
     * 数据落在 `annotation_versions`（归 annotation 所有）：经 container 注入的只读桥接查询取得。
     *
     * @param {object} conn
     * @param {number} taskDocumentId
     * @param {number} roundNo
     * @param {'PROPOSITION'|'RELATION'} stage
     * @returns {Promise<number[]>}
     */
    async listSubmittedVersionIds(conn, taskDocumentId, roundNo, stage) {
      if (!taskDocumentQueryBridge || typeof taskDocumentQueryBridge.listSubmittedVersionIds !== 'function') {
        throw new Error('taskDocumentQueryBridge.listSubmittedVersionIds is not injected (annotation port missing)');
      }
      return taskDocumentQueryBridge.listSubmittedVersionIds(conn, taskDocumentId, roundNo, stage);
    },
  };
}

/* ==========================================================================
 * 2. AssignmentPolicy —— 成员兼任/角色约束（U-R3-01）
 * ========================================================================== */

/**
 * 构造 AssignmentPolicy。
 *
 * @param {object} [deps] `{ taskMemberRepo }`
 * @returns {{checkExclusive: Function}} AssignmentPolicy
 */
function createAssignmentPolicy(deps = {}) {
  const { taskMemberRepo } = deps;
  void taskMemberRepo;

  return {
    /**
     * 每文书恰 1 名裁定人、无兼任（同一 userId 不得同时为 ANNOTATOR 与 ADJUDICATOR）。
     * 不抛业务异常，由调用方映射 bizCode（403 FORBIDDEN_INDEPENDENCE / 422 VALIDATION_REQUIRED_FIELD_MISSING）。
     *
     * @param {number} taskDocumentId
     * @param {number[]} annotatorIds
     * @param {number|number[]} adjudicatorIds 单值或数组（每文书恰 1 名，U-R3-01）
     * @returns {Promise<{ok:boolean, conflictUserId?:number, reason?:string}>}
     */
    async checkExclusive(taskDocumentId, annotatorIds, adjudicatorIds) {
      void taskDocumentId;
      const annotators = Array.isArray(annotatorIds) ? annotatorIds.map(Number) : [];
      const adjudicators = Array.isArray(adjudicatorIds)
        ? adjudicatorIds.map(Number)
        : adjudicatorIds === undefined || adjudicatorIds === null
          ? []
          : [Number(adjudicatorIds)];
      if (adjudicators.length !== 1) {
        return { ok: false, reason: 'ADJUDICATOR_COUNT_INVALID' };
      }
      const conflict = annotators.find((id) => adjudicators.includes(id));
      if (conflict !== undefined) {
        return { ok: false, reason: 'DUAL_ROLE', conflictUserId: conflict };
      }
      return { ok: true };
    },
  };
}

/* ==========================================================================
 * 3. TaskService —— 任务容器端点（spec §2.2(a)/(b)）
 * ========================================================================== */

/**
 * 构造 TaskService。
 *
 * @param {object} deps `{ pool, http, txKernel, permissionService, auditService, guideQueryPort,
 *   workflowPort, taskDocumentQueryPort, taskRepo, taskDocumentRepo, taskMemberRepo, documentRepo,
 *   assignmentPolicy, annotationVersionQuery }`
 * @returns {object} TaskService
 */
function createTaskService(deps = {}) {
  const {
    pool,
    http,
    txKernel,
    permissionService,
    auditService,
    guideQueryPort,
    workflowPort,
    taskRepo,
    taskDocumentRepo,
    taskMemberRepo,
    documentRepo,
    assignmentPolicy,
    annotationVersionQuery,
  } = deps;
  if (!http) throw new TypeError('createTaskService requires kernel http helpers');
  if (!taskRepo || !taskDocumentRepo || !taskMemberRepo || !documentRepo) {
    throw new TypeError('createTaskService requires task repos');
  }
  const { ServiceResult, DomainError } = http;

  /** 403/401 预检失败：写 ACCESS_DENIED 外置审计并返回失败信封。 */
  async function deniedFromPrecheck(pre, op, ctx = {}) {
    if (pre.httpStatus === 403 || pre.httpStatus === 401) {
      await auditAccessDenied(auditService, pool, {
        operatorId: op.userId,
        taskId: ctx.taskId === undefined ? null : ctx.taskId,
        taskDocumentId: ctx.taskDocumentId === undefined ? null : ctx.taskDocumentId,
        entityType: ctx.entityType || 'task',
        entityId: ctx.entityId === undefined ? null : ctx.entityId,
        traceId: op.traceId,
        ip: op.ip,
        after: { bizCode: pre.bizCode, reason: pre.data && pre.data.reason ? pre.data.reason : null },
      });
    }
    return ServiceResult.fail(pre.httpStatus, pre.bizCode, pre.message, pre.data, op.traceId);
  }

  /** 业务失败外置审计 + 失败信封（仅 DomainError；其它异常上抛）。 */
  async function failWithAudit(err, op, ctx) {
    if (!(err instanceof DomainError)) throw err;
    const result = err.bizCode === 'CONFLICT_PENDING_ITEMS' ? 'REJECTED' : err.status === 409 ? 'DENIED' : 'FAILED';
    await auditBusinessFailure(auditService, pool, {
      status: err.status,
      eventType: ctx.eventType,
      action: ctx.action,
      operatorId: op.userId,
      operatorRole: ctx.operatorRole === undefined ? null : ctx.operatorRole,
      taskId: ctx.taskId === undefined ? null : ctx.taskId,
      taskDocumentId: ctx.taskDocumentId === undefined ? null : ctx.taskDocumentId,
      entityType: ctx.entityType,
      entityId: ctx.entityId === undefined ? null : ctx.entityId,
      before: ctx.before,
      after: ctx.after === undefined ? { bizCode: err.bizCode, data: err.data } : ctx.after,
      result,
      traceId: op.traceId,
      ip: op.ip,
    });
    return ServiceResult.fail(err.status, err.bizCode, err.message, err.data, op.traceId);
  }

  /** 指南版本号缓存（按请求内复用）。 */
  async function loadGuidelineVersionNoMap(conn, gvIds) {
    const map = new Map();
    for (const id of gvIds) {
      if (map.has(id)) continue;
      const g = guideQueryPort ? await guideQueryPort.getVersionWithTypes(conn, id) : null;
      map.set(id, g ? g.versionNo : null);
    }
    return map;
  }

  /** 装配若干任务的 TaskDTO（spec §2.2(a)/(i)）。 */
  async function assembleTaskDTOs(conn, taskRows, options = {}) {
    const userId = options.userId === undefined ? null : options.userId;
    const filterDocsByMember = options.filterDocsByMember === true;
    if (!Array.isArray(taskRows) || taskRows.length === 0) return [];

    const taskIds = taskRows.map((t) => Number(t.id));
    const docs = await taskDocumentRepo.listByTaskIds(conn, taskIds);
    const members = await taskMemberRepo.listMembersByTaskIds(conn, taskIds);
    const documentIds = Array.from(new Set(docs.map((d) => d.documentId)));
    const documentRows = await documentRepo.listByIds(conn, documentIds);
    const docById = new Map(documentRows.map((row) => [Number(row.id), row]));
    const membersByDoc = groupBy(members, (m) => m.taskDocumentId);
    const docsByTask = groupBy(docs, (d) => d.taskId);
    const gvNoMap = await loadGuidelineVersionNoMap(
      conn,
      Array.from(new Set(taskRows.map((t) => Number(t.guideline_version_id)))),
    );

    return taskRows.map((task) => {
      const taskId = Number(task.id);
      const taskDocs = (docsByTask.get(taskId) || []).map((doc) => {
        const docMembers = membersByDoc.get(doc.id) || [];
        const myRoles = docMembers
          .filter((m) => userId !== null && Number(m.userId) === Number(userId))
          .map((m) => m.memberRole);
        return { doc, docMembers, myRoles };
      });
      const visible = filterDocsByMember ? taskDocs.filter((entry) => entry.myRoles.length > 0) : taskDocs;
      const firstEntry = taskDocs.length > 0 ? taskDocs[0] : null;
      const firstDocRow = firstEntry ? docById.get(firstEntry.doc.documentId) || null : null;
      const firstMembers = firstEntry ? firstEntry.docMembers : [];

      const items = visible.map((entry) => {
        const { doc, docMembers, myRoles } = entry;
        const docRow = docById.get(doc.documentId) || null;
        const annotators = docMembers
          .filter((m) => m.memberRole === 'ANNOTATOR')
          .map((m) => ({ userId: Number(m.userId), displayName: m.displayName }));
        const adjudicatorMember = docMembers.find((m) => m.memberRole === 'ADJUDICATOR');
        const adjudicator = adjudicatorMember
          ? { userId: Number(adjudicatorMember.userId), displayName: adjudicatorMember.displayName }
          : null;
        const firstAnnotators = firstMembers
          .filter((m) => m.memberRole === 'ANNOTATOR')
          .map((m) => `u${m.userId}`);
        const firstAdjudicator = firstMembers.find((m) => m.memberRole === 'ADJUDICATOR');
        return {
          taskDocumentId: doc.id,
          documentId: doc.documentId,
          sequenceNo: doc.sequenceNo,
          docState: doc.docState,
          currentRound: doc.currentRound,
          docVersion: doc.version,
          activeUniquePropSetId: doc.activeUniquePropSetId,
          activeUniqueRelSetId: doc.activeUniqueRelSetId,
          docCode: docRow ? docRow.doc_code : null,
          title: docRow ? docRow.title : null,
          docType: docRow ? docRow.doc_type : null,
          caseType: docRow ? docRow.case_type : null,
          detail: docRow ? docRow.detail : null,
          textLengthUtf16: docRow ? Number(docRow.text_length_utf16) : null,
          reasonStart:
            docRow && docRow.reason_start !== null && docRow.reason_start !== undefined
              ? Number(docRow.reason_start)
              : null,
          reasonEnd:
            docRow && docRow.reason_end !== null && docRow.reason_end !== undefined ? Number(docRow.reason_end) : null,
          reasonStatus: docRow ? docRow.reason_status : null,
          myRoles,
          members: { annotators, adjudicator },
          // ---- 过渡兼容字段（P2–P3；多文书以 sequenceNo=1 的文书为准；不进入新契约断言）----
          created: task.status !== 'DRAFT',
          annotationSubmitted: ANNOTATION_SUBMITTED_STATUSES.includes(task.status),
          adjudicated: ADJUDICATED_STATUSES.includes(task.status),
          assignees: firstAnnotators,
          adjudicatorIds: firstAdjudicator ? [`u${firstAdjudicator.userId}`] : [],
          caseType: firstDocRow ? firstDocRow.case_type : null,
          docType: firstDocRow ? firstDocRow.doc_type : null,
          detail: firstDocRow ? firstDocRow.detail : null,
          sourceText: firstDocRow ? firstDocRow.source_text : null,
          reasonText: firstDocRow ? deriveReasonText(firstDocRow) : '',
          reasonStart:
            firstDocRow && firstDocRow.reason_start !== null && firstDocRow.reason_start !== undefined
              ? Number(firstDocRow.reason_start)
              : null,
          reasonEnd:
            firstDocRow && firstDocRow.reason_end !== null && firstDocRow.reason_end !== undefined
              ? Number(firstDocRow.reason_end)
              : null,
          labelsJson: null,
        };
      });

      return {
        id: taskId,
        taskCode: task.task_code,
        name: task.name,
        status: task.status,
        guidelineVersionId: Number(task.guideline_version_id),
        guidelineVersionNo: gvNoMap.get(Number(task.guideline_version_id)) || null,
        expertReferralEnabled: Number(task.expert_referral_enabled) === 1,
        expertBackfillDays: Number(task.expert_backfill_days),
        createdBy: task.created_by === null || task.created_by === undefined ? null : Number(task.created_by),
        createdAt: toIso(task.created_at),
        updatedAt: toIso(task.updated_at),
        version: Number(task.version),
        taskDocuments: items,
      };
    });
  }

  /** 单任务装配（tx 或 pool 连接均可）。 */
  async function loadTaskDTO(conn, taskId, userId) {
    const task = await taskRepo.findById(conn, taskId);
    if (!task) return null;
    const [dto] = await assembleTaskDTOs(conn, [task], { userId });
    return dto;
  }

  /** 校验 documentIds（数组、去重、存在性）。返回去重后的数值数组。 */
  async function validateDocumentIds(conn, rawIds) {
    if (!Array.isArray(rawIds)) {
      throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
        issues: [
          { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'documentIds', detail: 'documentIds 必须为数组' },
        ],
      });
    }
    const ids = rawIds.map((value) => Number(value));
    const issues = [];
    const seen = new Set();
    for (const id of ids) {
      if (!Number.isFinite(id) || id <= 0) {
        issues.push({
          bizCode: 'VALIDATION_TARGET_UNKNOWN',
          field: 'documentIds',
          target: 'DOCUMENT',
          detail: `文书 id 非法：${String(id)}`,
        });
        continue;
      }
      if (seen.has(id)) {
        throw new DomainError(422, 'VALIDATION_ACTION_NOT_ALLOWED', {
          issues: [
            {
              bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
              field: 'documentIds',
              detail: `documentIds 存在重复 id：${id}`,
            },
          ],
        });
      }
      seen.add(id);
    }
    if (issues.length > 0) {
      throw new DomainError(422, 'VALIDATION_TARGET_UNKNOWN', { issues });
    }
    for (const id of ids) {
      const doc = await documentRepo.findById(conn, id);
      if (!doc) {
        issues.push({
          bizCode: 'VALIDATION_TARGET_UNKNOWN',
          field: 'documentIds',
          target: 'DOCUMENT',
          detail: `文书 ${id} 不存在`,
        });
      }
    }
    if (issues.length > 0) {
      throw new DomainError(422, 'VALIDATION_TARGET_UNKNOWN', { issues });
    }
    return ids;
  }

  /** 解析并校验指南版本（默认当前 PUBLISHED；显式给出须存在且 PUBLISHED）。 */
  async function resolveGuidelineVersion(conn, rawVersionId) {
    if (rawVersionId === undefined || rawVersionId === null) {
      const published = guideQueryPort ? await guideQueryPort.findPublishedVersion(conn) : null;
      if (!published) {
        throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
          detail: '当前没有 PUBLISHED 指南版本',
        });
      }
      return { id: Number(published.id), status: published.status };
    }
    const versionId = Number(rawVersionId);
    const guideline = guideQueryPort ? await guideQueryPort.getVersionWithTypes(conn, versionId) : null;
    if (!guideline) {
      throw new DomainError(422, 'VALIDATION_TARGET_UNKNOWN', {
        issues: [
          {
            bizCode: 'VALIDATION_TARGET_UNKNOWN',
            field: 'guidelineVersionId',
            target: 'GUIDELINE_VERSION',
            detail: `指南版本 ${versionId} 不存在`,
          },
        ],
      });
    }
    if (guideline.status !== 'PUBLISHED') {
      throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
        guidelineVersionId: versionId,
        guidelineStatus: guideline.status,
      });
    }
    return { id: versionId, status: guideline.status };
  }

  /** 校验任务名称（必填、≤255）。 */
  function validateTaskName(rawName) {
    if (!isNonEmptyString(rawName)) {
      throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
        issues: [{ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'name', detail: 'name 必填' }],
      });
    }
    const name = rawName.trim();
    if (name.length > 255) {
      throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
        issues: [{ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'name', detail: 'name 不得超过 255 字符' }],
      });
    }
    return name;
  }

  return {
    /** GET /tasks —— `{items: TaskDTO[]}`（全部任务，updated_at DESC，含 taskDocuments 与过渡兼容字段）。 */
    async listTasks(operator, query) {
      const op = normalizeOperator(operator);
      const q = query || {};
      let statuses;
      if (isNonEmptyString(q.status)) {
        const raw = q.status
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const invalid = raw.filter((s) => !TASK_STATUS_SET.has(s));
        if (invalid.length > 0) {
          return ServiceResult.fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', '', {
            issues: [
              {
                bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
                field: 'status',
                detail: `非法任务态：${invalid.join(',')}`,
              },
            ],
          }, op.traceId);
        }
        statuses = raw;
      }
      const rows = await taskRepo.listTasks(pool, { statuses });
      const items = await assembleTaskDTOs(pool, rows, { userId: op.userId });
      return ServiceResult.ok({ items }, op.traceId);
    },

    /** GET /tasks/my（`/my-tasks` 别名）—— 仅成员任务，且 taskDocuments 过滤为 myRoles.length>0。 */
    async listMyTasks(operator, query) {
      const op = normalizeOperator(operator);
      const q = query || {};
      let statuses;
      if (isNonEmptyString(q.status)) {
        statuses = q.status
          .split(',')
          .map((s) => s.trim())
          .filter((s) => TASK_STATUS_SET.has(s));
      }
      const rows = await taskRepo.listTasks(pool, { statuses, memberUserId: op.userId });
      const items = await assembleTaskDTOs(pool, rows, { userId: op.userId, filterDocsByMember: true });
      return ServiceResult.ok({ items }, op.traceId);
    },

    /** GET /tasks/:taskId —— TaskDTO；不存在 404 NOT_FOUND_TASK。 */
    async getTask(operator, taskId) {
      const op = normalizeOperator(operator);
      const dto = await loadTaskDTO(pool, taskId, op.userId);
      if (!dto) {
        return ServiceResult.fail(404, 'NOT_FOUND_TASK', '未找到任务', { resource: 'TASK', id: taskId }, op.traceId);
      }
      return ServiceResult.ok(dto, op.traceId);
    },

    /**
     * GET /tasks/:taskId/documents/:documentId —— TaskDocumentDetailDTO（含 reasonText 派生）。
     * 权限：本文书成员或账号级 creator/admin，否则 403 FORBIDDEN_NOT_MEMBER；404 NOT_FOUND_TASK_DOCUMENT。
     */
    async getTaskDocumentDetail(operator, taskId, documentId) {
      const op = normalizeOperator(operator);
      const pre = await permissionService.assertTaskMember({ userId: op.userId, taskId, documentId });
      if (pre && pre.ok === false) {
        if (pre.bizCode === 'FORBIDDEN_NOT_MEMBER') {
          const manage = await permissionService.assertCanManageTask({ userId: op.userId, taskId });
          if (manage && manage.ok === false) {
            return deniedFromPrecheck(pre, op, { taskId, entityId: taskId });
          }
        } else {
          return deniedFromPrecheck(pre, op, { taskId, entityId: taskId });
        }
      }

      const doc = await taskDocumentRepo.findTaskDocument(pool, taskId, documentId);
      if (!doc) {
        return ServiceResult.fail(404, 'NOT_FOUND_TASK_DOCUMENT', '未找到文书', {
          taskId,
          documentId,
        }, op.traceId);
      }
      const documentRow = await documentRepo.findById(pool, doc.documentId);
      const members = await taskMemberRepo.listMembers(pool, doc.id);
      const task = await taskRepo.findById(pool, doc.taskId);
      const gvNoMap = await loadGuidelineVersionNoMap(pool, [doc.guidelineVersionId]);
      const annotators = members
        .filter((m) => m.memberRole === 'ANNOTATOR')
        .map((m) => ({ userId: Number(m.userId), displayName: m.displayName }));
      const adjudicatorMember = members.find((m) => m.memberRole === 'ADJUDICATOR');
      const myRoles = members.filter((m) => Number(m.userId) === Number(op.userId)).map((m) => m.memberRole);

      return ServiceResult.ok(
        {
          taskId: doc.taskId,
          taskDocumentId: doc.id,
          documentId: doc.documentId,
          docState: doc.docState,
          docVersion: doc.version,
          currentRound: doc.currentRound,
          guidelineVersionId: doc.guidelineVersionId,
          guidelineVersionNo: gvNoMap.get(doc.guidelineVersionId) || null,
          activeUniquePropSetId: doc.activeUniquePropSetId,
          activeUniqueRelSetId: doc.activeUniqueRelSetId,
          myRoles,
          document: {
            id: Number(documentRow.id),
            docCode: documentRow.doc_code,
            title: documentRow.title,
            docType: documentRow.doc_type,
            caseType: documentRow.case_type,
            detail: documentRow.detail,
            textLengthUtf16: Number(documentRow.text_length_utf16),
            reasonStart:
              documentRow.reason_start === null || documentRow.reason_start === undefined
                ? null
                : Number(documentRow.reason_start),
            reasonEnd:
              documentRow.reason_end === null || documentRow.reason_end === undefined
                ? null
                : Number(documentRow.reason_end),
            reasonStatus: documentRow.reason_status,
            sourceText: documentRow.source_text,
            reasonText: deriveReasonText(documentRow),
          },
          members: {
            annotators,
            adjudicator: adjudicatorMember
              ? { userId: Number(adjudicatorMember.userId), displayName: adjudicatorMember.displayName }
              : null,
          },
          taskStatus: task ? task.status : doc.taskStatus,
        },
        op.traceId,
      );
    },

    /**
     * POST /tasks —— 建草稿任务（`INSERT tasks(status='DRAFT')` 为状态写入口唯一显式例外）。
     */
    async createTask(operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanCreateTask({ userId: op.userId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { entityType: 'task' });

      try {
        const name = validateTaskName(input.name);
        const expertReferralEnabled = toBool(input.expertReferralEnabled);
        const expertBackfillDays =
          input.expertBackfillDays === undefined || input.expertBackfillDays === null
            ? 7
            : Number(input.expertBackfillDays);
        if (!Number.isFinite(expertBackfillDays) || expertBackfillDays < 0 || expertBackfillDays > 65535) {
          throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
            issues: [
              {
                bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
                field: 'expertBackfillDays',
                detail: 'expertBackfillDays 必须为 0–65535 的整数',
              },
            ],
          });
        }

        const result = await txKernel.withTransaction(async (tx) => {
          const guideline = await resolveGuidelineVersion(tx, input.guidelineVersionId);
          const documentIds =
            input.documentIds === undefined || input.documentIds === null
              ? []
              : await validateDocumentIds(tx, input.documentIds);

          const taskId = await taskRepo.insertDraftTask(tx, {
            taskCode: generateCode('T'),
            name,
            guidelineVersionId: guideline.id,
            expertReferralEnabled,
            expertBackfillDays,
            createdBy: op.userId,
          });
          let seq = 1;
          for (const documentId of documentIds) {
            await taskDocumentRepo.insertTaskDocument(tx, {
              taskId,
              documentId,
              guidelineVersionId: guideline.id,
              sequenceNo: seq,
            });
            seq += 1;
          }
          const dto = await loadTaskDTO(tx, taskId, op.userId);
          return ServiceResult.ok(dto, op.traceId);
        });
        return result;
      } catch (err) {
        return failWithAudit(err, op, {
          eventType: 'MEMBER_PERMISSION',
          action: 'task.create',
          entityType: 'task',
        });
      }
    },

    /**
     * PUT /tasks/:taskId —— 仅 DRAFT 可改；documentIds 给定时整体替换配置行；
     * 专家开关/期限变更审计 MEMBER_PERMISSION / task.expert-switch.update（D-13）。
     */
    async updateTaskConfig(operator, taskId, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanManageTask({ userId: op.userId, taskId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityId: taskId });

      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const task = await taskRepo.lockTask(tx, taskId);
          if (!task) {
            throw new DomainError(404, 'NOT_FOUND_TASK', { resource: 'TASK', id: taskId });
          }
          if (task.status !== 'DRAFT') {
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
              status: task.status,
              requiredStatus: 'DRAFT',
            });
          }

          const patch = {};
          if (input.name !== undefined) patch.name = validateTaskName(input.name);
          if (input.guidelineVersionId !== undefined) {
            const guideline = await resolveGuidelineVersion(tx, input.guidelineVersionId);
            patch.guidelineVersionId = guideline.id;
          }
          if (input.expertReferralEnabled !== undefined) {
            patch.expertReferralEnabled = toBool(input.expertReferralEnabled) ? 1 : 0;
          }
          if (input.expertBackfillDays !== undefined) {
            const days = Number(input.expertBackfillDays);
            if (!Number.isFinite(days) || days < 0 || days > 65535) {
              throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
                issues: [
                  {
                    bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
                    field: 'expertBackfillDays',
                    detail: 'expertBackfillDays 必须为 0–65535 的整数',
                  },
                ],
              });
            }
            patch.expertBackfillDays = days;
          }

          const beforeExpert = {
            expertReferralEnabled: Number(task.expert_referral_enabled) === 1,
            expertBackfillDays: Number(task.expert_backfill_days),
          };
          const afterExpert = {
            expertReferralEnabled:
              patch.expertReferralEnabled === undefined
                ? beforeExpert.expertReferralEnabled
                : patch.expertReferralEnabled === 1,
            expertBackfillDays:
              patch.expertBackfillDays === undefined ? beforeExpert.expertBackfillDays : patch.expertBackfillDays,
          };

          let documentIds = null;
          if (input.documentIds !== undefined) {
            documentIds = await validateDocumentIds(tx, input.documentIds);
          }

          if (Object.keys(patch).length > 0) {
            await taskRepo.updateConfig(tx, taskId, patch);
          }

          if (documentIds !== null) {
            await taskMemberRepo.deleteByTask(tx, taskId);
            await taskDocumentRepo.deleteByTask(tx, taskId);
            const guidelineVersionId =
              patch.guidelineVersionId === undefined ? Number(task.guideline_version_id) : patch.guidelineVersionId;
            let seq = 1;
            for (const documentId of documentIds) {
              await taskDocumentRepo.insertTaskDocument(tx, {
                taskId,
                documentId,
                guidelineVersionId,
                sequenceNo: seq,
              });
              seq += 1;
            }
          }

          const expertChanged =
            beforeExpert.expertReferralEnabled !== afterExpert.expertReferralEnabled ||
            beforeExpert.expertBackfillDays !== afterExpert.expertBackfillDays;
          if (expertChanged) {
            await auditService.record(tx, {
              eventType: 'MEMBER_PERMISSION',
              action: 'task.expert-switch.update',
              operatorId: op.userId,
              operatorRole: null,
              taskId,
              entityType: 'task',
              entityId: taskId,
              before: beforeExpert,
              after: afterExpert,
              result: 'SUCCESS',
              traceId: op.traceId,
              ip: op.ip,
            });
          }

          const dto = await loadTaskDTO(tx, taskId, op.userId);
          return ServiceResult.ok(dto, op.traceId);
        });
        return result;
      } catch (err) {
        return failWithAudit(err, op, {
          eventType: 'MEMBER_PERMISSION',
          action: 'task.expert-switch.update',
          taskId,
          entityType: 'task',
          entityId: taskId,
        });
      }
    },

    /** POST /tasks/:taskId/submit —— E01 TASK_SUBMITTED 守卫与逐文书 WorkflowPort.apply。 */
    async submitTask(operator, taskId) {
      const op = normalizeOperator(operator);
      const pre = await permissionService.assertCanManageTask({ userId: op.userId, taskId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityId: taskId });

      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const task = await taskRepo.lockTask(tx, taskId);
          if (!task) {
            throw new DomainError(404, 'NOT_FOUND_TASK', { resource: 'TASK', id: taskId });
          }
          const docs = await taskDocumentRepo.listByTask(tx, taskId);
          if (docs.length === 0) {
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
              detail: '任务至少需要 1 份文书',
            });
          }
          for (const doc of docs) {
            await workflowPort.apply(tx, doc.id, 'TASK_SUBMITTED', op.userId);
          }
          const dto = await loadTaskDTO(tx, taskId, op.userId);
          return ServiceResult.ok(dto, op.traceId);
        });
        return result;
      } catch (err) {
        // E01 失败不写业务审计（qa spec §2.5-C / backend spec §3.6：任务 CRUD/E01 不写业务审计）；
        // 仅 401/403 规则写 ACCESS_DENIED / access.denied / DENIED（如脏数据兼任 FORBIDDEN_INDEPENDENCE）。
        if (!(err instanceof DomainError)) throw err;
        if (err.status === 401 || err.status === 403) {
          await auditAccessDenied(auditService, pool, {
            operatorId: op.userId,
            taskId,
            entityType: 'task',
            entityId: taskId,
            traceId: op.traceId,
            ip: op.ip,
            after: { bizCode: err.bizCode, data: err.data === undefined ? null : err.data },
          });
        }
        return ServiceResult.fail(err.status, err.bizCode, err.message, err.data, op.traceId);
      }
    },

    /** POST /tasks/:taskId/terminate —— E14 TASK_TERMINATED（`confirm:true` 必填）。 */
    async terminateTask(operator, taskId, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanManageTask({ userId: op.userId, taskId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityId: taskId });

      try {
        const result = await txKernel.withTransaction(async (tx) => {
          if (input.confirm !== true) {
            throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
              issues: [
                { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'confirm', detail: 'confirm 必须为 true' },
              ],
            });
          }
          const task = await workflowPort.guardTerminable(tx, taskId);
          const before = { status: task.status };
          const docs = await taskDocumentRepo.listByTask(tx, taskId);
          if (docs.length === 0) {
            await workflowPort.terminateWithoutDocuments(tx, taskId, op.userId);
          } else {
            for (const doc of docs) {
              await workflowPort.apply(tx, doc.id, 'TASK_TERMINATED', op.userId);
            }
          }
          await auditService.record(tx, {
            eventType: 'TASK_TERMINATE',
            action: 'task.terminate',
            operatorId: op.userId,
            operatorRole: null,
            taskId,
            entityType: 'task',
            entityId: taskId,
            before,
            after: { status: 'TERMINATED' },
            result: 'SUCCESS',
            traceId: op.traceId,
            ip: op.ip,
          });
          const dto = await loadTaskDTO(tx, taskId, op.userId);
          return ServiceResult.ok(dto, op.traceId);
        });
        return result;
      } catch (err) {
        return failWithAudit(err, op, {
          eventType: 'TASK_TERMINATE',
          action: 'task.terminate',
          taskId,
          entityType: 'task',
          entityId: taskId,
        });
      }
    },

    /**
     * POST /tasks/:taskId/reset —— 收紧语义（B5/G-07）：仅 DRAFT/PENDING_ANNOTATION 且无
     * FROZEN/SUBMITTED 版本、无裁定行、无导出/快照数据；只删 task_document_members/task_documents
     * 配置行；状态回 DRAFT 经 WorkflowPort.resetToDraft；审计 MEMBER_PERMISSION / task.reset。
     */
    async resetTask(operator, taskId) {
      const op = normalizeOperator(operator);
      const pre = await permissionService.assertCanManageTask({ userId: op.userId, taskId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityId: taskId });

      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const task = await taskRepo.lockTask(tx, taskId);
          if (!task) {
            throw new DomainError(404, 'NOT_FOUND_TASK', { resource: 'TASK', id: taskId });
          }
          const docs = await taskDocumentRepo.listByTask(tx, taskId);
          const before = { status: task.status, docCount: docs.length };
          await workflowPort.resetToDraft(tx, taskId, op.userId);
          const removedMembers = await taskMemberRepo.deleteByTask(tx, taskId);
          const removedDocs = await taskDocumentRepo.deleteByTask(tx, taskId);
          await auditService.record(tx, {
            eventType: 'MEMBER_PERMISSION',
            action: 'task.reset',
            operatorId: op.userId,
            operatorRole: null,
            taskId,
            entityType: 'task',
            entityId: taskId,
            before,
            after: { status: 'DRAFT', removedMemberRows: removedMembers, removedTaskDocuments: removedDocs },
            result: 'SUCCESS',
            traceId: op.traceId,
            ip: op.ip,
          });
          return ServiceResult.ok({ ok: true, id: Number(taskId), status: 'DRAFT' }, op.traceId);
        });
        return result;
      } catch (err) {
        return failWithAudit(err, op, {
          eventType: 'MEMBER_PERMISSION',
          action: 'task.reset',
          taskId,
          entityType: 'task',
          entityId: taskId,
        });
      }
    },

    /**
     * PUT /tasks/:taskId/documents/:documentId/members —— 替换式成员分配（spec §2.2(b)）。
     */
    async updateTaskDocumentMembers(operator, taskId, documentId, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanManageTask({ userId: op.userId, taskId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityId: taskId });

      try {
        const result = await txKernel.withTransaction(async (tx) => {
          // 入口校验：字段与类型
          const rawAnnotators = input.annotatorIds;
          const rawAdjudicator = input.adjudicatorId;
          const issues = [];
          if (!Array.isArray(rawAnnotators)) {
            issues.push({
              bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
              field: 'annotatorIds',
              detail: 'annotatorIds 必须为数组',
            });
          }
          if (rawAdjudicator === undefined || rawAdjudicator === null || !Number.isFinite(Number(rawAdjudicator))) {
            issues.push({
              bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
              field: 'adjudicatorId',
              detail: 'adjudicatorId 必填（每文书恰 1 名裁定人）',
            });
          }
          if (issues.length > 0) {
            throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', { issues });
          }
          const annotatorIds = Array.from(new Set(rawAnnotators.map(Number))).filter((id) => Number.isFinite(id) && id > 0);
          const adjudicatorId = Number(rawAdjudicator);

          const doc = await taskDocumentRepo.lockTaskDocument(tx, taskId, documentId);
          if (!doc) {
            throw new DomainError(404, 'NOT_FOUND_TASK_DOCUMENT', { taskId, documentId });
          }
          // 事务内权限复检
          await permissionService.assertCanManageTask({ userId: op.userId, taskId, inTx: true });

          const task = await taskRepo.findById(tx, taskId);
          if (!task) {
            throw new DomainError(404, 'NOT_FOUND_TASK', { resource: 'TASK', id: taskId });
          }
          if (task.status === 'TERMINATED' || MEMBER_LOCKED_DOC_STATES_FINAL.includes(doc.docState)) {
            throw new DomainError(409, 'CONFLICT_STATE_DOCUMENT_LOCKED', {
              docState: doc.docState,
              taskStatus: task.status,
            });
          }
          if (MEMBER_LOCKED_DOC_STATES_TRANSITION.includes(doc.docState)) {
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
              docState: doc.docState,
              allowedDocStates: MEMBER_EDITABLE_DOC_STATES,
            });
          }
          if (!MEMBER_EDITABLE_DOC_STATES.includes(doc.docState)) {
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', { docState: doc.docState });
          }
          if (task.status !== 'DRAFT' && annotatorIds.length === 0) {
            throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
              issues: [
                {
                  bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
                  field: 'annotatorIds',
                  detail: '已提交任务每份文书至少需要 1 名标注人',
                },
              ],
            });
          }

          // 兼任校验（同一 userId 不得同时为两角色）
          if (annotatorIds.includes(adjudicatorId)) {
            throw new DomainError(403, 'FORBIDDEN_INDEPENDENCE', {
              userId: adjudicatorId,
              conflictRole: 'ANNOTATOR',
            });
          }
          if (assignmentPolicy) {
            const check = await assignmentPolicy.checkExclusive(doc.id, annotatorIds, [adjudicatorId]);
            if (!check.ok) {
              if (check.reason === 'DUAL_ROLE') {
                throw new DomainError(403, 'FORBIDDEN_INDEPENDENCE', {
                  userId: check.conflictUserId,
                  conflictRole: 'ANNOTATOR',
                });
              }
              throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
                issues: [
                  {
                    bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
                    field: 'adjudicatorId',
                    detail: '每份文书必须恰有 1 名裁定人',
                  },
                ],
              });
            }
          }

          // 目标用户校验（存在、status=1、具备对应账号角色）
          const userIssues = [];
          for (const userId of annotatorIds) {
            const user = await loadUser(tx, userId);
            if (!user || Number(user.status) !== 1 || !user.roles.includes('annotator')) {
              userIssues.push({
                bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
                userId,
                requiredRole: 'annotator',
                detail: `用户 ${userId} 不存在/已注销或不具备 annotator 角色`,
              });
            }
          }
          {
            const user = await loadUser(tx, adjudicatorId);
            if (!user || Number(user.status) !== 1 || !user.roles.includes('adjudicator')) {
              userIssues.push({
                bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
                userId: adjudicatorId,
                requiredRole: 'adjudicator',
                detail: `用户 ${adjudicatorId} 不存在/已注销或不具备 adjudicator 角色`,
              });
            }
          }
          if (userIssues.length > 0) {
            throw new DomainError(422, 'VALIDATION_ACTION_NOT_ALLOWED', {
              issues: userIssues,
              userId: userIssues[0].userId,
              requiredRole: userIssues[0].requiredRole,
            });
          }

          // 现有成员与被移除者
          const currentMembers = await taskMemberRepo.listMembers(tx, doc.id);
          const nextUserIds = new Set([...annotatorIds, adjudicatorId]);
          const removedUserIds = currentMembers
            .map((m) => Number(m.userId))
            .filter((userId) => !nextUserIds.has(userId));

          // 被移除成员若拥有 FROZEN/SUBMITTED 版本 → 409 CONFLICT_OWNER_LOCKED；仅有 DRAFT → 级联清理
          const cleanedDraftVersionIds = [];
          for (const userId of removedUserIds) {
            if (annotationVersionQuery && typeof annotationVersionQuery.listLockedVersionIds === 'function') {
              const locked = await annotationVersionQuery.listLockedVersionIds(tx, doc.id, userId);
              if (locked && locked.length > 0) {
                throw new DomainError(409, 'CONFLICT_OWNER_LOCKED', {
                  userId,
                  taskDocumentId: doc.id,
                  versionIds: locked,
                });
              }
            }
            if (annotationVersionQuery && typeof annotationVersionQuery.deleteDraftVersions === 'function') {
              const cleaned = await annotationVersionQuery.deleteDraftVersions(tx, doc.id, userId);
              if (Array.isArray(cleaned)) cleanedDraftVersionIds.push(...cleaned);
            }
          }

          const beforeMembers = currentMembers.map((m) => ({
            userId: Number(m.userId),
            memberRole: m.memberRole,
          }));
          const nextMembers = [
            ...annotatorIds.map((userId) => ({ userId, memberRole: 'ANNOTATOR' })),
            { userId: adjudicatorId, memberRole: 'ADJUDICATOR' },
          ];
          await taskMemberRepo.replaceMembers(tx, doc.id, nextMembers, op.userId);
          const bumped = await taskDocumentRepo.bumpVersion(tx, doc.id, doc.version);
          if (bumped === 0) {
            throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
              expected: doc.version,
              current: null,
              field: 'docVersion',
            });
          }
          const docVersion = doc.version + 1;

          const afterMembers = await taskMemberRepo.listMembers(tx, doc.id);
          const annotators = afterMembers
            .filter((m) => m.memberRole === 'ANNOTATOR')
            .map((m) => ({ userId: Number(m.userId), displayName: m.displayName }));
          const adjudicatorMember = afterMembers.find((m) => m.memberRole === 'ADJUDICATOR');

          await auditService.record(tx, {
            eventType: 'MEMBER_PERMISSION',
            action: 'member.update',
            operatorId: op.userId,
            operatorRole: null,
            taskId,
            taskDocumentId: doc.id,
            entityType: 'task_document',
            entityId: doc.id,
            before: { members: beforeMembers },
            after: {
              members: nextMembers,
              removedUserIds,
              cleanedDraftVersionIds,
            },
            result: 'SUCCESS',
            traceId: op.traceId,
            ip: op.ip,
          });

          return ServiceResult.ok(
            {
              taskDocumentId: doc.id,
              documentId: doc.documentId,
              docState: doc.docState,
              docVersion,
              members: {
                annotators,
                adjudicator: adjudicatorMember
                  ? { userId: Number(adjudicatorMember.userId), displayName: adjudicatorMember.displayName }
                  : null,
              },
              removedUserIds,
              cleanedDraftVersionIds,
            },
            op.traceId,
          );
        });
        return result;
      } catch (err) {
        return failWithAudit(err, op, {
          eventType: 'MEMBER_PERMISSION',
          action: 'member.update',
          taskId,
          entityType: 'task_document',
        });
      }
    },

    /**
     * GET /tasks/:taskId/labels —— 按 tasks.guideline_version_id 经 GuideQueryPort 读
     * `annotation_enabled=1` 类型；返回 {primary, secondary, locked:true, guidelineVersionId, versionNo}。
     */
    async getTaskLabels(operator, taskId) {
      const op = normalizeOperator(operator);
      const task = await taskRepo.findById(pool, taskId);
      if (!task) {
        return ServiceResult.fail(404, 'NOT_FOUND_TASK', '未找到任务', { resource: 'TASK', id: taskId }, op.traceId);
      }
      const guideline = guideQueryPort
        ? await guideQueryPort.getVersionWithTypes(pool, Number(task.guideline_version_id))
        : null;
      if (!guideline) {
        return ServiceResult.fail(404, 'NOT_FOUND_TASK', '未找到指南版本', {
          resource: 'GUIDELINE_VERSION',
          id: Number(task.guideline_version_id),
        }, op.traceId);
      }
      const enabled = (guideline.elementTypes || []).filter((t) => t.annotationEnabled);
      const primary = enabled
        .filter((t) => t.level === 'primary')
        .map((t) => ({ code: t.code, name: t.name, parentCode: t.parentCode === undefined ? null : t.parentCode }));
      const secondary = enabled
        .filter((t) => t.level === 'secondary')
        .map((t) => ({ code: t.code, name: t.name, parentCode: t.parentCode === undefined ? null : t.parentCode }));
      return ServiceResult.ok(
        {
          primary,
          secondary,
          locked: true,
          guidelineVersionId: guideline.id,
          versionNo: guideline.versionNo,
        },
        op.traceId,
      );
    },
  };

  /** 读取用户（id/status/roles）用于成员目标校验（SQL 在 taskMemberRepo）。 */
  async function loadUser(conn, userId) {
    if (typeof taskMemberRepo.findUserAuth !== 'function') return null;
    return taskMemberRepo.findUserAuth(conn, userId);
  }
}

/* ==========================================================================
 * 4. DocumentService —— 数据池文书与 correctReason（表 6-3、spec §2.2(d)）
 * ========================================================================== */

/**
 * 构造 DocumentService（表 6-3：importDocument / correctReason / findByHash）。
 *
 * @param {object} deps `{ pool, http, txKernel, permissionService, auditService, documentRepo,
 *   taskDocumentRepo, taskRepo, taskDocumentQueryPort, taskAccessPort }`
 * @returns {object} DocumentService
 */
function createDocumentService(deps = {}) {
  const { pool, http, txKernel, permissionService, auditService, documentRepo, taskDocumentRepo, taskRepo } = deps;
  if (!http) throw new TypeError('createDocumentService requires kernel http helpers');
  if (!documentRepo) throw new TypeError('createDocumentService requires documentRepo');
  const { ServiceResult, DomainError } = http;

  async function deniedFromPrecheck(pre, op, ctx = {}) {
    if (pre.httpStatus === 403 || pre.httpStatus === 401) {
      await auditAccessDenied(auditService, pool, {
        operatorId: op.userId,
        taskId: ctx.taskId === undefined ? null : ctx.taskId,
        taskDocumentId: ctx.taskDocumentId === undefined ? null : ctx.taskDocumentId,
        entityType: ctx.entityType || 'document',
        entityId: ctx.entityId === undefined ? null : ctx.entityId,
        traceId: op.traceId,
        ip: op.ip,
        after: { bizCode: pre.bizCode },
      });
    }
    return ServiceResult.fail(pre.httpStatus, pre.bizCode, pre.message, pre.data, op.traceId);
  }

  /**
   * 写 reason 的公共实现（correctReason 与 extract-reason 复用）。
   * @param {object} tx
   * @param {number} taskId
   * @param {number} documentId
   * @param {{reasonStart:number, reasonEnd:number, expectedVersion?:number, reasonStatus:string}} input
   * @returns {Promise<object>} DocumentDTO
   */
  async function applyReason(tx, taskId, documentId, input) {
    const doc = await taskDocumentRepo.lockTaskDocument(tx, taskId, documentId);
    if (!doc) {
      throw new DomainError(404, 'NOT_FOUND_TASK_DOCUMENT', { taskId, documentId });
    }
    const task = await taskRepo.findById(tx, taskId);
    if (!task) {
      throw new DomainError(404, 'NOT_FOUND_TASK', { resource: 'TASK', id: taskId });
    }
    if (DOC_LOCKED_FINAL_STATES.includes(doc.docState) || task.status === 'TERMINATED') {
      throw new DomainError(409, 'CONFLICT_STATE_DOCUMENT_LOCKED', {
        docState: doc.docState,
        taskStatus: task.status,
      });
    }
    if (doc.docState !== 'PENDING_ANNOTATION' || !['DRAFT', 'PENDING_ANNOTATION'].includes(task.status)) {
      throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
        docState: doc.docState,
        taskStatus: task.status,
      });
    }

    const documentRow = await documentRepo.lockById(tx, doc.documentId);
    if (!documentRow) {
      throw new DomainError(404, 'NOT_FOUND_TASK', { resource: 'DOCUMENT', id: doc.documentId });
    }
    const text = String(documentRow.source_text || '');
    const length = Number(documentRow.text_length_utf16);
    const start = Number(input.reasonStart);
    const end = Number(input.reasonEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
        issues: [
          { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'reasonStart', detail: 'reasonStart 必须为数字' },
          { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'reasonEnd', detail: 'reasonEnd 必须为数字' },
        ],
      });
    }
    const inRange = start >= 0 && end > start && end <= length;
    const slice = inRange ? text.slice(start, end) : '';
    if (!inRange || slice.trim() === '') {
      throw new DomainError(422, 'VALIDATION_OUT_OF_RANGE', {
        issues: [
          {
            bizCode: 'VALIDATION_OUT_OF_RANGE',
            field: 'reasonStart',
            detail: `区间 [${start},${end}) 非法或切片为空白（text_length_utf16=${length}）`,
          },
        ],
      });
    }

    const expectedVersion =
      input.expectedVersion === undefined || input.expectedVersion === null ? null : Number(input.expectedVersion);
    if (expectedVersion !== null && expectedVersion !== Number(documentRow.version)) {
      throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
        expected: expectedVersion,
        current: Number(documentRow.version),
        field: 'version',
      });
    }

    const affected = await documentRepo.updateReason(tx, doc.documentId, {
      reasonStart: start,
      reasonEnd: end,
      reasonStatus: input.reasonStatus,
      expectedVersion: expectedVersion === null ? Number(documentRow.version) : expectedVersion,
    });
    if (affected === 0) {
      throw new DomainError(409, 'CONFLICT_VERSION_STALE', {
        expected: expectedVersion,
        current: null,
        field: 'version',
      });
    }
    const updated = await documentRepo.findById(tx, doc.documentId);
    return toDocumentDTO(updated, { includeSourceText: true });
  }

  return {
    /**
     * POST /documents —— 写入 documents 数据池。
     *
     * @param {number|{userId:number, traceId?:string, ip?:string|null}} operator
     * @param {{fileName:string, contentBase64?:string, text?:string, caseType?:string, title?:string,
     *   docType?:string}} cmd
     * @returns {Promise<object>} ServiceResult<DocumentDTO>
     */
    async importDocument(operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanCreateTask({ userId: op.userId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { entityType: 'document' });

      try {
        if (!isNonEmptyString(input.fileName)) {
          throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
            issues: [
              { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'fileName', detail: 'fileName 必填' },
            ],
          });
        }
        const fileName = input.fileName.trim();
        let rawText = null;
        if (isNonEmptyString(input.contentBase64)) {
          if (!isSupportedFile(fileName)) {
            throw new DomainError(422, 'VALIDATION_UNSUPPORTED_FORMAT', {
              issues: [
                {
                  bizCode: 'VALIDATION_UNSUPPORTED_FORMAT',
                  field: 'fileName',
                  detail: `不支持的文件格式：${fileName}`,
                },
              ],
            });
          }
          const buffer = Buffer.from(input.contentBase64, 'base64');
          rawText = await parseBufferText(buffer, fileName);
        } else if (typeof input.text === 'string') {
          rawText = input.text;
        }
        if (rawText === null) {
          throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
            issues: [
              {
                bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
                field: 'text',
                detail: 'contentBase64 与 text 至少提供一个',
              },
            ],
          });
        }
        const sourceText = cleanText(rawText);
        if (sourceText === '') {
          throw new DomainError(422, 'VALIDATION_UNSUPPORTED_FORMAT', {
            issues: [
              { bizCode: 'VALIDATION_UNSUPPORTED_FORMAT', field: 'text', detail: '文书内容为空或无法解析' },
            ],
          });
        }
        const caseType = ['ordinary', 'guiding', 'reference'].includes(input.caseType)
          ? input.caseType
          : 'ordinary';
        const title = isNonEmptyString(input.title) ? input.title.trim() : fileName.replace(/\.[^.]+$/, '');
        const docType = isNonEmptyString(input.docType) ? input.docType.trim().toUpperCase() : 'TXT';
        const sourceHash = sha256Hex(sourceText);

        const result = await txKernel.withTransaction(async (tx) => {
          const existing = await documentRepo.findBySourceHash(tx, sourceHash);
          if (existing) {
            throw new DomainError(409, 'CONFLICT_DOCUMENT_HASH_EXISTS', {
              existingDocumentId: Number(existing.id),
            });
          }
          const documentId = await documentRepo.insert(tx, {
            docCode: generateCode('D'),
            title: title.slice(0, 255),
            docType: docType.slice(0, 16),
            caseType,
            detail: null,
            sourceText,
            textLengthUtf16: sourceText.length,
            sourceHash,
            uploadedBy: op.userId,
          });
          const row = await documentRepo.findById(tx, documentId);
          return ServiceResult.ok(toDocumentDTO(row), op.traceId);
        });
        return result;
      } catch (err) {
        if (!(err instanceof DomainError)) throw err;
        return ServiceResult.fail(err.status, err.bizCode, err.message, err.data, op.traceId);
      }
    },

    /**
     * PUT /tasks/:taskId/documents/:documentId/reason —— correctReason 最终路径。
     */
    async correctReason(taskId, documentId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanManageTask({ userId: op.userId, taskId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task', entityId: taskId });

      try {
        if (input.reasonStart === undefined || input.reasonEnd === undefined) {
          throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
            issues: [
              input.reasonStart === undefined
                ? { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'reasonStart', detail: 'reasonStart 必填' }
                : null,
              input.reasonEnd === undefined
                ? { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'reasonEnd', detail: 'reasonEnd 必填' }
                : null,
            ].filter(Boolean),
          });
        }
        const dto = await txKernel.withTransaction(async (tx) =>
          applyReason(tx, taskId, documentId, {
            reasonStart: input.reasonStart,
            reasonEnd: input.reasonEnd,
            expectedVersion: input.expectedVersion,
            reasonStatus: 'MANUAL',
          }),
        );
        return ServiceResult.ok(dto, op.traceId);
      } catch (err) {
        if (!(err instanceof DomainError)) throw err;
        return ServiceResult.fail(err.status, err.bizCode, err.message, err.data, op.traceId);
      }
    },

    /**
     * @param {object} conn
     * @param {string} sourceHash sha256(utf8 hex)
     * @returns {Promise<object|null>} DocumentDTO；不存在返回 null
     */
    async findByHash(conn, sourceHash) {
      const row = await documentRepo.findBySourceHash(conn, sourceHash);
      return row ? toDocumentDTO(row) : null;
    },

    /**
     * GET /documents —— 数据池列表（不含 source_text 全文）。
     */
    async listDocuments(operator, query) {
      const op = normalizeOperator(operator);
      const pre = await permissionService.assertCanCreateTask({ userId: op.userId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { entityType: 'document' });
      const q = query || {};
      const rows = await documentRepo.list(pool, {
        caseType: isNonEmptyString(q.caseType) ? q.caseType : undefined,
        q: isNonEmptyString(q.q) ? q.q : undefined,
      });
      return ServiceResult.ok({ items: rows.map((row) => toDocumentDTO(row)) }, op.traceId);
    },

    /**
     * GET /documents/:documentId —— 数据池文书详情（含 sourceText / reasonText）。
     */
    async getDocument(operator, documentId) {
      const op = normalizeOperator(operator);
      const pre = await permissionService.assertCanCreateTask({ userId: op.userId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { entityType: 'document' });
      const row = await documentRepo.findById(pool, documentId);
      if (!row) {
        return ServiceResult.fail(404, 'NOT_FOUND_TASK', '未找到文书', {
          resource: 'DOCUMENT',
          id: documentId,
        }, op.traceId);
      }
      return ServiceResult.ok(toDocumentDTO(row, { includeSourceText: true }), op.traceId);
    },

    /**
     * POST /documents/parse —— 文书解析（保留改造：返回 {text, filename, textLengthUtf16}）。
     */
    async parseDocument(file) {
      if (!file || !file.buffer) {
        return ServiceResult.fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', '', {
          issues: [{ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'file', detail: '缺少上传文件' }],
        });
      }
      const filename = file.originalname || '';
      if (!isSupportedFile(filename)) {
        return ServiceResult.fail(422, 'VALIDATION_UNSUPPORTED_FORMAT', '', {
          issues: [
            {
              bizCode: 'VALIDATION_UNSUPPORTED_FORMAT',
              field: 'file',
              detail: `不支持的文件格式：${filename}`,
            },
          ],
        });
      }
      let raw;
      try {
        raw = await parseBufferText(file.buffer, filename);
      } catch (err) {
        return ServiceResult.fail(422, 'VALIDATION_UNSUPPORTED_FORMAT', '', {
          issues: [
            {
              bizCode: 'VALIDATION_UNSUPPORTED_FORMAT',
              field: 'file',
              detail: `解析失败：${err && err.message ? err.message : String(err)}`,
            },
          ],
        });
      }
      const text = cleanText(raw);
      if (text === '') {
        return ServiceResult.fail(422, 'VALIDATION_UNSUPPORTED_FORMAT', '', {
          issues: [
            { bizCode: 'VALIDATION_UNSUPPORTED_FORMAT', field: 'file', detail: '文件内容为空或无法解析' },
          ],
        });
      }
      return ServiceResult.ok({ text, filename, textLengthUtf16: text.length });
    },

    /**
     * POST /documents/extract-reason —— 提取裁判理由区间（保留改造，不再 `UPDATE tasks`）。
     * 传 taskId+documentId 时以库内 documents.source_text 为准（忽略请求 text），命中经
     * applyReason 写 reason_start/end（reason_status='AUTO'）；未传时纯计算不写库。
     */
    async extractReason(operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      // eslint-disable-next-line global-require
      const { extractReason: extractFromText } = require('../../../utils/extract');
      const strategy = isNonEmptyString(input.strategy) ? input.strategy : 'auto';
      const caseType = isNonEmptyString(input.caseType) ? input.caseType : 'ordinary';

      const hasTarget = input.taskId !== undefined && input.documentId !== undefined;
      if (!hasTarget) {
        if (!isNonEmptyString(input.text)) {
          return ServiceResult.fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', '', {
            issues: [
              { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'text', detail: '缺少文书文本' },
            ],
          });
        }
        const result = extractFromText(input.text, strategy, caseType);
        return ServiceResult.ok(
          { start: result.start, end: result.end, text: result.text, method: result.method },
          op.traceId,
        );
      }

      const taskId = Number(input.taskId);
      const documentId = Number(input.documentId);
      const pre = await permissionService.assertCanManageTask({ userId: op.userId, taskId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'task', entityId: taskId });

      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const doc = await taskDocumentRepo.findTaskDocument(tx, taskId, documentId);
          if (!doc) {
            throw new DomainError(404, 'NOT_FOUND_TASK_DOCUMENT', { taskId, documentId });
          }
          const documentRow = await documentRepo.findById(tx, doc.documentId);
          const sourceText = documentRow ? String(documentRow.source_text || '') : '';
          const extracted = extractFromText(sourceText, strategy, caseType);
          const payload = {
            start: extracted.start,
            end: extracted.end,
            text: extracted.text,
            method: extracted.method,
          };
          if (extracted.start < extracted.end) {
            const dto = await applyReason(tx, taskId, documentId, {
              reasonStart: extracted.start,
              reasonEnd: extracted.end,
              reasonStatus: 'AUTO',
            });
            return ServiceResult.ok({ ...payload, document: dto }, op.traceId);
          }
          return ServiceResult.ok(payload, op.traceId);
        });
        return result;
      } catch (err) {
        if (!(err instanceof DomainError)) throw err;
        return ServiceResult.fail(err.status, err.bizCode, err.message, err.data, op.traceId);
      }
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
  toDocumentDTO,
  deriveReasonText,
  cleanText,
  sha256Hex,
  parseBufferText,
  DOC_EVENTS,
  TASK_STATUSES,
};
