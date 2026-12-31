/**
 * mock：命题裁定（UC-11）与关系裁定（UC-12）工作台
 *
 * 冻结依据：表 6-1 :410-416、表 6-3 :439-447、表 6-4b（DTO 唯一字段表）、
 * 表 6-8（bizCode/图示一致性）、BE-Q3（`PropositionAdjudicationResultVO` 与 422 `data.issues` 形状）。
 *
 * 说明（契约漂移纪律，spec §7.2 风险 6）：
 * - `columns[]` 元素字段已由后端确认（spec §7.5 第 3 项）：`{versionId, annotationVersionId,
 *   annotatorId, annotatorName(可能为 null，前端降级展示), versionNo, status, propositions[]}`
 *   （关系列以 `relations[]` 代替 `propositions[]`），本 mock 与之对齐。
 * - 不模拟幂等 `replayed`（服务端按 key+hash 判定；mock 恒 `false`）。
 */
import { samplePropositions } from './proposition.js';
import {
  ok, fail, reply, route, issue, requireIdempotencyKey, reasonTooShortError,
  trimmed, randomHex, nowIso
} from './helpers.js';

const DOC_PREFIX = '\\/tasks\\/([^/]+)\\/documents\\/([^/]+)';
const docPattern = suffix => new RegExp('^' + DOC_PREFIX + suffix + '$');

/* ---------------------------------------------------------------------------
 * 样例数据
 * ------------------------------------------------------------------------- */

/** 命题裁定并排列（字段按后端确认的 columns[] 口径；见 spec §7.5 第 3 项） */
export function buildPropositionColumns() {
  return [
    {
      annotatorId: 11,
      annotatorName: '标注员甲',
      versionId: 9001,
      annotationVersionId: 9001,
      versionNo: 1,
      status: 'FROZEN',
      propositions: samplePropositions()
    },
    {
      annotatorId: 12,
      annotatorName: '标注员乙',
      versionId: 9002,
      annotationVersionId: 9002,
      versionNo: 1,
      status: 'FROZEN',
      propositions: samplePropositions().map(p => ({ ...p }))
    }
  ];
}

/** 关系裁定并排列（字段按后端确认的 columns[] 口径；见 spec §7.5 第 3 项） */
export function buildRelationColumns() {
  const relation = {
    relCode: 'r1',
    typeCode: 'S',
    endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }]
  };
  return [
    {
      annotatorId: 11,
      annotatorName: '标注员甲',
      versionId: 9101,
      annotationVersionId: 9101,
      versionNo: 1,
      status: 'SUBMITTED',
      declareNoRelation: false,
      relations: [{ ...relation, endpoints: relation.endpoints.map(e => ({ ...e })) }]
    },
    {
      annotatorId: 12,
      annotatorName: '标注员乙',
      versionId: 9102,
      annotationVersionId: 9102,
      versionNo: 1,
      status: 'SUBMITTED',
      declareNoRelation: false,
      relations: [{ ...relation, endpoints: relation.endpoints.map(e => ({ ...e })) }]
    }
  ];
}

/** 唯一命题集（元素字段未冻结，最小集） */
export function buildUniquePropositionSet() {
  return {
    uniquePropositionSetId: 701,
    revisionNo: 1,
    propositions: samplePropositions().map((p, index) => ({
      uniquePropositionId: 7001 + index,
      propCode: p.propCode,
      text: p.text,
      start: p.start,
      end: p.end,
      primaryTypeId: p.primaryTypeId,
      secondaryTypeId: p.secondaryTypeId
    }))
  };
}

/**
 * 阻断项（表 6-4b 冻结字段：`kind`/`targetKey`/`relationIds`/`versionIds?`/`referralId?`/`status?`/`deadlineAt?`/`reason`）。
 * 字段名是 `kind`（非 `blockingType`）。
 */
export function buildBlockingItems() {
  return [
    {
      kind: 'PENDING_RELABEL',
      targetKey: 'r1',
      relationIds: [31],
      versionIds: [9101, 9102],
      reason: '关系端点命题在唯一命题集中已重映射，待重标'
    }
  ];
}

/** 粒度差异提示（仅提示，`blocking` 恒 `false`，不预选、不阻断、不影响排序） */
export function buildGranularityHint() {
  return { diffPercent: 4.2, thresholdPercent: 10, exceeded: false, blocking: false, hintCode: null };
}

/** `PropositionWorkspaceDTO`（表 6-4b） */
export function buildPropositionWorkspaceDTO(overrides = {}) {
  return {
    taskId: 1,
    taskDocumentId: 101,
    docState: 'PROPOSITION_ADJUDICATING',
    docVersion: 3,
    guidelineVersion: 'v1.2',
    adjudicationId: 501,
    draftVersion: 1,
    editable: true,
    columns: buildPropositionColumns(),
    blockingItems: [],
    warnings: [],
    granularityHint: buildGranularityHint(),
    ...overrides
  };
}

/** `RelationWorkspaceDTO`（表 6-4b） */
export function buildRelationWorkspaceDTO(overrides = {}) {
  return {
    taskId: 1,
    taskDocumentId: 101,
    documentId: 2,
    guidelineVersion: 'v1.2',
    docState: 'RELATION_ADJUDICATING',
    docVersion: 5,
    adjudicationId: 551,
    draftVersion: 1,
    editable: true,
    singleVersionFlag: false,
    columns: buildRelationColumns(),
    uniquePropositionSet: buildUniquePropositionSet(),
    blockingItems: buildBlockingItems(),
    warnings: [],
    granularityHint: buildGranularityHint(),
    snapshotId: null,
    adjudicatedAt: null,
    ...overrides
  };
}

/** `DraftSaveVO`（表 6-4b） */
export function buildDraftSaveVO(overrides = {}) {
  return {
    adjudicationId: 501,
    status: 'DRAFT',
    version: 1,
    docStatus: 'PROPOSITION_ADJUDICATING',
    docVersion: 3,
    savedItems: 1,
    savedAt: nowIso(),
    ...overrides
  };
}

/** `PropositionAdjudicationResultVO`（BE-Q3 冻结字段） */
export function buildPropositionAdjudicationResultVO(overrides = {}) {
  return {
    ok: true,
    taskId: 1,
    taskDocumentId: 101,
    adjudicationId: 501,
    uniquePropositionSetId: 701,
    revisionNo: 1,
    propositionCount: 2,
    mappingCount: 4,
    mappingPendingCount: 0,
    docStatus: 'RELATION_ANNOTATING',
    taskStatus: 'RELATION_ANNOTATING',
    docVersion: 4,
    replayed: false,
    adjudicatedAt: nowIso(),
    ...overrides
  };
}

/** `RelationAdjudicationResultVO`（表 6-4b） */
export function buildRelationAdjudicationResultVO(overrides = {}) {
  return {
    ok: true,
    taskId: 1,
    taskDocumentId: 101,
    adjudicationId: 551,
    uniqueRelationSetId: 801,
    snapshotId: 901,
    snapshotHash: randomHex(64),
    relationCount: 1,
    declareNoRelation: false,
    docStatus: 'ADJUDICATED',
    taskStatus: 'ADJUDICATED',
    docVersion: 6,
    replayed: false,
    adjudicatedAt: nowIso(),
    ...overrides
  };
}

/** `ReopenResultVO`（表 6-4b 其他返回类型） */
export function buildReopenResultVO(overrides = {}) {
  return {
    taskDocumentId: 101,
    annotatorId: 11,
    newPropositionVersionId: 9003,
    docStatus: 'PROP_ADJ_SUSPENDED',
    docVersion: 5,
    ...overrides
  };
}

/** `RevisionResultVO`（表 6-4b） */
export function buildRevisionResultVO(overrides = {}) {
  return {
    uniquePropositionSetId: 702,
    revisionNo: 2,
    supersededSetId: 701,
    revisionRows: 1,
    affectedTargetKeys: ['r1'],
    affectedRelationIds: [31],
    pending: { PENDING_RELABEL: 1, PENDING_TIE: 0 },
    dedupKeyChanges: [],
    docStatus: 'RELATION_ADJUDICATING',
    taskStatus: 'PENDING_RELATION_ADJUDICATION',
    docVersion: 6,
    ...overrides
  };
}

/** `WorkbenchDiagramVO`（表 6-4b） */
export function buildWorkbenchDiagramVO(overrides = {}) {
  return {
    adjudicationId: 551,
    layoutVersion: 1,
    diagramHash: randomHex(64),
    savedAt: nowIso(),
    ...overrides
  };
}

/** `ExpertReferralVO`（表 6-4b） */
export function buildExpertReferralVO(overrides = {}) {
  return {
    referralId: 601,
    status: 'PENDING',
    targetKey: 'r1',
    disputePoint: 'S 关系方向存在争议',
    question: 'p1 是否支持 p2',
    deadlineAt: nowIso(),
    conclusion: null,
    resolvedBy: null,
    resolvedAt: null,
    ...overrides
  };
}

/* ---------------------------------------------------------------------------
 * 校验小工具
 * ------------------------------------------------------------------------- */

function requiredFieldError(field) {
  return reply(422, fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', `${field} 必填`, {
    issues: [issue('VALIDATION_REQUIRED_FIELD_MISSING', { field, itemKey: field })]
  }));
}

function itemsRequiredError() {
  return reply(422, fail(422, 'VALIDATION_ITEMS_INCOMPLETE', '裁定条目不能为空', {
    issues: [issue('VALIDATION_ITEMS_INCOMPLETE', { field: 'items' })]
  }));
}

/**
 * TC-UC12-16：`AUTO_PASS` 不允许携带 `reason`（BE-Q3 稳定输出 `action`/`reason`，属 GAP-003）。
 * @param {*} items
 */
function autoPassReasonError(items) {
  if (!Array.isArray(items)) return null;
  const hit = items.find(item => item && item.action === 'AUTO_PASS' && trimmed(item.reason).length > 0);
  if (!hit) return null;
  return reply(422, fail(422, 'VALIDATION_ACTION_NOT_ALLOWED', 'AUTO_PASS 不允许携带 reason', {
    issues: [issue('VALIDATION_ACTION_NOT_ALLOWED', {
      itemKey: hit.targetKey,
      targetKey: hit.targetKey,
      field: 'reason',
      detail: 'AUTO_PASS 不允许携带 reason',
      action: 'AUTO_PASS',
      reason: 'must be empty'
    })]
  }));
}

/**
 * 阻断项是否已被清零动作覆盖（`RESOLVE_RELABEL`/`REJECT` 需指向同一 `targetKey`）。
 * @param {*} items
 * @param {string} targetKey
 */
function hasClearingAction(items, targetKey) {
  if (!Array.isArray(items)) return false;
  return items.some(item => item
    && item.targetKey === targetKey
    && (item.action === 'RESOLVE_RELABEL' || item.action === 'REJECT'));
}

/* ---------------------------------------------------------------------------
 * 路由
 * ------------------------------------------------------------------------- */

const propositionAdjudicationBase = '/proposition-adjudication';
const relationAdjudicationBase = '/relation-adjudication';

export const adjudicationRoutes = [
  /* ---------------- 命题裁定（UC-11） ---------------- */
  route('GET', docPattern(propositionAdjudicationBase + '/workspace'), () => (
    reply(200, ok(buildPropositionWorkspaceDTO()))
  )),

  route('PUT', docPattern(propositionAdjudicationBase + '/draft'), ({ data }) => {
    const body = data && typeof data === 'object' ? data : {};
    if (typeof body.baseVersion !== 'number') return requiredFieldError('baseVersion');
    if (!Array.isArray(body.items)) return itemsRequiredError();
    const autoPass = autoPassReasonError(body.items);
    if (autoPass) return autoPass;
    return reply(200, ok(buildDraftSaveVO({
      adjudicationId: 501,
      version: Math.max(1, body.baseVersion) + 1,
      savedItems: body.items.length,
      docStatus: 'PROPOSITION_ADJUDICATING'
    })));
  }),

  route('POST', docPattern(propositionAdjudicationBase + '/submit'), ({ data, headers }) => {
    const idem = requireIdempotencyKey(data, headers);
    if (idem.error) return idem.error;
    const body = data && typeof data === 'object' ? data : {};
    if (typeof body.baseVersion !== 'number') return requiredFieldError('baseVersion');
    if (!Array.isArray(body.items) || body.items.length === 0) return itemsRequiredError();
    const autoPass = autoPassReasonError(body.items);
    if (autoPass) return autoPass;
    return reply(200, ok(buildPropositionAdjudicationResultVO()));
  }),

  route('POST', docPattern(propositionAdjudicationBase + '/reopen-personal-finalization'), ({ data }) => {
    const body = data && typeof data === 'object' ? data : {};
    if (typeof body.annotatorId !== 'number') return requiredFieldError('annotatorId');
    const short = reasonTooShortError(body.reason, { field: 'reason' });
    if (short) return short;
    return reply(200, ok(buildReopenResultVO({ annotatorId: body.annotatorId })));
  }),

  /* ---------------- 关系裁定（UC-12） ---------------- */
  route('GET', docPattern(relationAdjudicationBase + '/workspace'), () => (
    reply(200, ok(buildRelationWorkspaceDTO()))
  )),

  route('PUT', docPattern(relationAdjudicationBase + '/draft'), ({ data }) => {
    const body = data && typeof data === 'object' ? data : {};
    if (typeof body.baseVersion !== 'number') return requiredFieldError('baseVersion');
    if (!Array.isArray(body.items)) return itemsRequiredError();
    const autoPass = autoPassReasonError(body.items);
    if (autoPass) return autoPass;
    return reply(200, ok(buildDraftSaveVO({
      adjudicationId: 551,
      version: Math.max(1, body.baseVersion) + 1,
      savedItems: body.items.length,
      docStatus: 'RELATION_ADJUDICATING'
    })));
  }),

  route('POST', docPattern(relationAdjudicationBase + '/submit'), ({ data, headers }) => {
    const idem = requireIdempotencyKey(data, headers);
    if (idem.error) return idem.error;
    const body = data && typeof data === 'object' ? data : {};
    if (typeof body.baseVersion !== 'number') return requiredFieldError('baseVersion');
    if (!Array.isArray(body.items) || body.items.length === 0) return itemsRequiredError();
    const autoPass = autoPassReasonError(body.items);
    if (autoPass) return autoPass;

    // 空关系声明：理由去空白 ≥10 字（BR-56，设计 §5.4.2）
    if (body.declareNoRelation === true) {
      const short = reasonTooShortError(body.noRelationReason, { field: 'noRelationReason' });
      if (short) return short;
    }

    // 阻断项未清零 → 409 CONFLICT_PENDING_ITEMS（data.blockingItems，表 6-4b）
    const blocking = buildBlockingItems().filter(item => !hasClearingAction(body.items, item.targetKey));
    if (blocking.length) {
      return reply(409, fail(409, 'CONFLICT_PENDING_ITEMS', '存在未清零的阻断项，暂不可提交', {
        blockingItems: blocking
      }));
    }

    const declareNoRelation = body.declareNoRelation === true;
    return reply(200, ok(buildRelationAdjudicationResultVO({
      relationCount: declareNoRelation ? 0 : 1,
      declareNoRelation
    })));
  }),

  route('POST', docPattern(relationAdjudicationBase + '/proposition-revisions'), ({ data }) => {
    const body = data && typeof data === 'object' ? data : {};
    const kinds = ['ADD', 'REMOVE', 'MERGE', 'UPDATE_BOUNDARY', 'RELABEL_TYPE'];
    if (typeof body.baseVersion !== 'number') return requiredFieldError('baseVersion');
    if (typeof body.baseRevisionNo !== 'number') return requiredFieldError('baseRevisionNo');
    if (!kinds.includes(body.kind)) {
      return reply(422, fail(422, 'VALIDATION_ACTION_NOT_ALLOWED', 'kind 非法', {
        issues: [issue('VALIDATION_ACTION_NOT_ALLOWED', {
          field: 'kind',
          detail: 'kind 必须为 ADD/REMOVE/MERGE/UPDATE_BOUNDARY/RELABEL_TYPE'
        })]
      }));
    }
    const short = reasonTooShortError(body.changeReason, { field: 'changeReason' });
    if (short) return short;
    return reply(200, ok(buildRevisionResultVO()));
  }),

  route('PUT', docPattern(relationAdjudicationBase + '/diagram'), ({ data }) => {
    const body = data && typeof data === 'object' ? data : {};
    const layout = body.layoutJson;
    if (!layout || typeof layout !== 'object' || !Array.isArray(layout.nodes) || !Array.isArray(layout.edges)) {
      return reply(422, fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', 'layoutJson 必填且含 nodes/edges 数组', {
        issues: [issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'layoutJson' })]
      }));
    }
    const requested = typeof body.layoutVersion === 'number' && body.layoutVersion > 0 ? body.layoutVersion : 0;
    return reply(200, ok(buildWorkbenchDiagramVO({ layoutVersion: requested ? requested : 1 })));
  }),

  route('POST', docPattern(relationAdjudicationBase + '/expert-referrals'), ({ data }) => {
    const body = data && typeof data === 'object' ? data : {};
    const ops = ['CREATE', 'BACKFILL', 'WITHDRAW'];
    if (!ops.includes(body.op)) {
      return reply(422, fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', 'op 必须为 CREATE/BACKFILL/WITHDRAW', {
        issues: [issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'op' })]
      }));
    }
    if (body.op === 'CREATE') {
      if (!trimmed(body.targetKey)) return requiredFieldError('targetKey');
      if (!trimmed(body.disputePoint)) return requiredFieldError('disputePoint');
      if (!trimmed(body.question)) return requiredFieldError('question');
      return reply(200, ok(buildExpertReferralVO({
        targetKey: body.targetKey,
        disputePoint: body.disputePoint,
        question: body.question,
        status: 'PENDING'
      })));
    }
    if (typeof body.referralId !== 'number') return requiredFieldError('referralId');
    if (body.op === 'BACKFILL') {
      if (!trimmed(body.conclusion)) return requiredFieldError('conclusion');
      return reply(200, ok(buildExpertReferralVO({
        referralId: body.referralId,
        status: 'RESOLVED',
        conclusion: body.conclusion,
        resolvedBy: 12,
        resolvedAt: nowIso()
      })));
    }
    return reply(200, ok(buildExpertReferralVO({
      referralId: body.referralId,
      status: 'WITHDRAWN'
    })));
  })
];
