'use strict';

/**
 * tests/helpers/assert.js —— 断言单一事实源（信封 / traceId / 审计映射 / VO 形状）
 * （qa-verify 所有）
 *
 * 依据：docs/specs/qa-verify.md §2.4（断言结构）、§2.5-A/B/C/D/E（冻结契约与断言口径）、
 *      docs/decisions/answers/backend-modules.md BE-Q3（VO 14 字段 / ValidationIssue）与 BE-Q4 4.6（审计映射）。
 *
 * 约定：
 *   - 不 require 任何 server 模块（不复制业务实现），只做断言；
 *   - 所有「口径」集中在本文件：实现与设计不一致时只改这里并同步 tests/GAPS.md，不在各 TC 里各自放宽；
 *   - 审计 (event_type, action, result) 映射按 BE-Q4 4.6（B1 已裁决）：见 `expectedAuditOutcome`。
 */

const assert = require('node:assert/strict');

// ---------- 1) 统一信封与 traceId（§2.5-A） ----------

const TRACE_ID_PATTERN = /^[0-9a-f]{32}$/;

function assertTraceId(value, label) {
  assert.equal(typeof value, 'string', `${label || 'traceId'} 应为字符串，实际 ${typeof value}`);
  assert.match(value, TRACE_ID_PATTERN, `${label || 'traceId'} 应为 32 位小写 hex，实际 "${value}"`);
  return value;
}

/**
 * 统一成功信封：HTTP 200 + {code:0, bizCode:'OK', message, data, traceId}。
 * @param {{status:number, body:object, headers?:object}} res
 * @param {{dataIncludes?: object, dataEquals?: object, message?: string}} [expect]
 */
function assertOkEnvelope(res, expect) {
  const opts = expect || {};
  assert.equal(res.status, 200, `HTTP 状态码应为 200，实际 ${res.status}；body=${safeJson(res.body)}`);
  const body = res.body || {};
  assert.equal(body.code, 0, `code 应为 0，实际 ${body.code}`);
  if (opts.bizCode === undefined) {
    assert.equal(body.bizCode, 'OK', `成功信封 bizCode 应为 'OK'，实际 ${body.bizCode}`);
  } else {
    assert.equal(body.bizCode, opts.bizCode);
  }
  if (opts.message !== undefined) assert.equal(body.message, opts.message);
  assertTraceId(body.traceId, 'body.traceId');
  if (res.headers) {
    const headerTrace = res.headers['x-trace-id'] || res.headers['X-Trace-Id'];
    assert.equal(headerTrace, body.traceId, 'X-Trace-Id 响应头应与 body.traceId 相同');
  }
  if (opts.dataEquals) assert.deepEqual(body.data, opts.dataEquals);
  if (opts.dataIncludes) assertDataIncludes(body.data, opts.dataIncludes);
  return body.data;
}

/**
 * 统一失败信封：HTTP <status> + {code:<status>, bizCode, message, data, traceId}。
 * @param {{status:number, body:object, headers?:object}} res
 * @param {{status:number, bizCode:string, dataIncludes?:object, dataEquals?:object}} expect
 */
function assertErrorEnvelope(res, expect) {
  assert.equal(
    res.status,
    expect.status,
    `HTTP 状态码应为 ${expect.status}，实际 ${res.status}；body=${safeJson(res.body)}`,
  );
  const body = res.body || {};
  assert.equal(body.code, expect.status, `失败信封 code 应等于 HTTP 状态码 ${expect.status}，实际 ${body.code}`);
  assert.equal(
    body.bizCode,
    expect.bizCode,
    `bizCode 应为 ${expect.bizCode}，实际 ${body.bizCode}；body=${safeJson(body)}`,
  );
  assert.equal(typeof body.message, 'string', '失败信封应带 message 字符串');
  assertTraceId(body.traceId, 'body.traceId');
  if (res.headers) {
    const headerTrace = res.headers['x-trace-id'] || res.headers['X-Trace-Id'];
    assert.equal(headerTrace, body.traceId, 'X-Trace-Id 响应头应与 body.traceId 相同');
  }
  if (expect.dataEquals !== undefined) assert.deepEqual(body.data, expect.dataEquals);
  if (expect.dataIncludes) assertDataIncludes(body.data, expect.dataIncludes);
  return body.data;
}

/**
 * 旧保留路由仍用旧信封（P1–P2）：{code, message, data}，无 bizCode/traceId（GAP-004）。
 * 只断 HTTP 状态与 code，不臆造 bizCode/traceId。
 */
function assertLegacyEnvelope(res, expect) {
  const opts = expect || {};
  assert.equal(res.status, opts.status === undefined ? res.status : opts.status);
  if (opts.status !== undefined) {
    assert.equal(res.status, opts.status, `HTTP 状态码应为 ${opts.status}，实际 ${res.status}`);
  }
  const body = res.body || {};
  if (opts.code !== undefined) {
    assert.equal(body.code, opts.code, `旧信封 code 应为 ${opts.code}，实际 ${body.code}；body=${safeJson(body)}`);
  }
  return body.data;
}

/** 断言 data 至少包含指定子集（浅层逐字段，undefined 不视为命中）。 */
function assertDataIncludes(data, expected) {
  assert.ok(data !== null && typeof data === 'object', `data 应为对象，实际 ${safeJson(data)}`);
  for (const [key, value] of Object.entries(expected)) {
    if (Array.isArray(value)) {
      assert.ok(Array.isArray(data[key]), `data.${key} 应为数组，实际 ${safeJson(data[key])}`);
      assert.deepEqual(data[key], value, `data.${key} 应为 ${safeJson(value)}，实际 ${safeJson(data[key])}`);
    } else if (value !== null && typeof value === 'object') {
      assertDataIncludes(data[key], value);
    } else {
      assert.ok(key in data, `data 缺少字段 ${key}（实际 keys=${Object.keys(data).join(',')}）`);
      assert.equal(data[key], value, `data.${key} 应为 ${safeJson(value)}，实际 ${safeJson(data[key])}`);
    }
  }
}

function safeJson(value) {
  try {
    return JSON.stringify(value);
  } catch (_e) {
    return String(value);
  }
}

// ---------- 2) 审计映射（§2.5-C，BE-Q4 4.6 / B1 已裁决） ----------

const AUDIT_EVENT_TYPES = Object.freeze([
  'GUIDELINE',
  'MEMBER_PERMISSION',
  'TASK_TERMINATE',
  'PROPOSITION_FINALIZE',
  'PROPOSITION_ADJUDICATION',
  'RELATION_ADJUDICATION',
  'EXPERT_BACKFILL',
  'EXPORT',
  'RESULT_VIEW',
  'ACCESS_DENIED',
]);

const AUDIT_RESULTS = Object.freeze(['SUCCESS', 'FAILED', 'DENIED', 'REJECTED']);

/** action 常量（小写点分，≤64 字符；BE-Q4 4.6）。 */
const AUDIT_ACTIONS = Object.freeze({
  ACCESS_DENIED: 'access.denied',
  TASK_TERMINATE: 'task.terminate',
  TASK_RESET: 'task.reset',
  RELATION_ADJ_DRAFT: 'relation.adjudication.draft',
  RELATION_ADJ_SUBMIT: 'relation.adjudication.submit',
  RELATION_ADJ_REJECTED: 'relation.adjudication.rejected',
  RELATION_ADJ_REVISE: 'relation.adjudication.revise-propositions',
  RELATION_ADJ_DIAGRAM: 'relation.adjudication.diagram',
  EXPERT_CREATE: 'expert.referral.create',
  EXPERT_BACKFILL: 'expert.referral.backfill',
  EXPERT_WITHDRAW: 'expert.referral.withdraw',
  PROP_ADJ_DRAFT: 'proposition.adjudication.draft',
  PROP_ADJ_SUBMIT: 'proposition.adjudication.submit',
  PROP_FINALIZE: 'proposition.finalize',
  PROP_REOPEN: 'proposition.adjudication.reopen',
  EXPORT_CREATE: 'export.create',
  EXPORT_DOWNLOAD: 'export.download',
  RESULT_VIEW: 'result.view',
  MEMBER_UPDATE: 'member.update',
  TASK_EXPERT_SWITCH: 'task.expert-switch.update',
  GUIDE_IMPORT: 'guideline.import',
  GUIDE_PUBLISH: 'guideline.publish',
  GUIDE_ELEMENT_TYPE_UPDATE: 'guideline.element-type.update',
  GUIDE_DISABLE: 'guideline.disable',
  USER_CAN_EXPORT_GRANT: 'user.can-export.grant',
  USER_CAN_EXPORT_REVOKE: 'user.can-export.revoke',
});

/**
 * 端点 → 审计映射表（唯一口径；对应 BE-Q4 4.6 与 spec §2.5-C 表）。
 * 值：{ eventType, successAction, denyAction(业务拒绝时用), audited:boolean }。
 * audited=false：标注类/只读 GET/任务 CRUD 等「除 401/403 外不写业务审计」的端点。
 */
const AUDIT_MAP = Object.freeze({
  'relation-adjudication:draft': { eventType: 'RELATION_ADJUDICATION', successAction: AUDIT_ACTIONS.RELATION_ADJ_DRAFT, audited: true },
  'relation-adjudication:revise-propositions': { eventType: 'RELATION_ADJUDICATION', successAction: AUDIT_ACTIONS.RELATION_ADJ_REVISE, audited: true },
  'relation-adjudication:diagram': { eventType: 'RELATION_ADJUDICATION', successAction: AUDIT_ACTIONS.RELATION_ADJ_DIAGRAM, audited: true },
  'relation-adjudication:submit': { eventType: 'RELATION_ADJUDICATION', successAction: AUDIT_ACTIONS.RELATION_ADJ_SUBMIT, denyAction: AUDIT_ACTIONS.RELATION_ADJ_REJECTED, audited: true },
  'expert-referrals:create': { eventType: 'EXPERT_BACKFILL', successAction: AUDIT_ACTIONS.EXPERT_CREATE, audited: true },
  'expert-referrals:backfill': { eventType: 'EXPERT_BACKFILL', successAction: AUDIT_ACTIONS.EXPERT_BACKFILL, audited: true },
  'expert-referrals:withdraw': { eventType: 'EXPERT_BACKFILL', successAction: AUDIT_ACTIONS.EXPERT_WITHDRAW, audited: true },
  'proposition-adjudication:draft': { eventType: 'PROPOSITION_ADJUDICATION', successAction: AUDIT_ACTIONS.PROP_ADJ_DRAFT, audited: true },
  'proposition-adjudication:submit': { eventType: 'PROPOSITION_ADJUDICATION', successAction: AUDIT_ACTIONS.PROP_ADJ_SUBMIT, audited: true },
  'proposition-versions:finalize': { eventType: 'PROPOSITION_FINALIZE', successAction: AUDIT_ACTIONS.PROP_FINALIZE, audited: true },
  'proposition-versions:reopen-personal-finalization': { eventType: 'PROPOSITION_FINALIZE', successAction: AUDIT_ACTIONS.PROP_REOPEN, audited: true },
  'tasks:exports-create': { eventType: 'EXPORT', successAction: AUDIT_ACTIONS.EXPORT_CREATE, audited: true },
  'exports:download': { eventType: 'RESULT_VIEW', successAction: AUDIT_ACTIONS.EXPORT_DOWNLOAD, audited: true },
  'documents:result': { eventType: 'RESULT_VIEW', successAction: AUDIT_ACTIONS.RESULT_VIEW, audited: true },
  'tasks:terminate': { eventType: 'TASK_TERMINATE', successAction: AUDIT_ACTIONS.TASK_TERMINATE, audited: true },
  'tasks:reset': { eventType: 'MEMBER_PERMISSION', successAction: AUDIT_ACTIONS.TASK_RESET, audited: true },
  'tasks:expert-switch': { eventType: 'MEMBER_PERMISSION', successAction: AUDIT_ACTIONS.TASK_EXPERT_SWITCH, audited: true },
  'members:update': { eventType: 'MEMBER_PERMISSION', successAction: AUDIT_ACTIONS.MEMBER_UPDATE, audited: true },
  'guides:import': { eventType: 'GUIDELINE', successAction: AUDIT_ACTIONS.GUIDE_IMPORT, audited: true },
  'guides:publish': { eventType: 'GUIDELINE', successAction: AUDIT_ACTIONS.GUIDE_PUBLISH, audited: true },
  'guides:element-type-update': { eventType: 'GUIDELINE', successAction: AUDIT_ACTIONS.GUIDE_ELEMENT_TYPE_UPDATE, audited: true },
  'guides:disable': { eventType: 'GUIDELINE', successAction: AUDIT_ACTIONS.GUIDE_DISABLE, audited: true },
  'admin:user-can-export': { eventType: 'MEMBER_PERMISSION', successAction: AUDIT_ACTIONS.USER_CAN_EXPORT_GRANT, audited: true },
  // 标注类（除 401/403 → ACCESS_DENIED 外不写业务审计；TC-14a/14b 无审计增量）
  'relation-versions:submit': { eventType: null, successAction: null, audited: false },
  'proposition-versions:current': { eventType: null, successAction: null, audited: false },
  'relation-versions:current': { eventType: null, successAction: null, audited: false },
  'annotation-diagram:put': { eventType: null, successAction: null, audited: false },
  // 其他明确的非审计只读/CRUD
  'workspace:get': { eventType: null, successAction: null, audited: false },
  'tasks:crud': { eventType: null, successAction: null, audited: false },
  'labels:get': { eventType: null, successAction: null, audited: false },
  'guideline:read': { eventType: null, successAction: null, audited: false },
});

/**
 * 按 B1/§2.5-C 的统一规则推定期望审计三元组。
 * @param {{endpointKey: string, httpStatus: number, bizCode?: string}} input
 * @returns {{eventType: string|null, action: string|null, result: string|null}}
 *   eventType=null 表示「不写业务审计」（401/403 除外：仍写 ACCESS_DENIED）。
 */
function expectedAuditOutcome(input) {
  const { endpointKey, httpStatus, bizCode } = input;
  const spec = AUDIT_MAP[endpointKey];
  assert.ok(spec, `AUDIT_MAP 未登记端点键 "${endpointKey}"（请在 helpers/assert.js 单点补充，勿在 TC 内硬编码）`);

  // 401/403 → ACCESS_DENIED / access.denied / DENIED（外置，任何端点都写）
  if (httpStatus === 401 || httpStatus === 403) {
    return { eventType: 'ACCESS_DENIED', action: AUDIT_ACTIONS.ACCESS_DENIED, result: 'DENIED' };
  }
  if (!spec.audited) {
    return { eventType: null, action: null, result: null };
  }
  if (httpStatus >= 200 && httpStatus < 300) {
    return { eventType: spec.eventType, action: spec.successAction, result: 'SUCCESS' };
  }
  // QA-Q2 5（已裁决）：action 仅对 6-1 定名的 `relation.adjudication.submit`（成功）/`relation.adjudication.rejected`
  // （409 CONFLICT_PENDING_ITEMS → REJECTED）/`access.denied`（401/403）精确断言；其余失败结果只断 event_type + result。
  if (httpStatus === 409 && bizCode === 'CONFLICT_PENDING_ITEMS') {
    return {
      eventType: spec.eventType,
      action: spec.denyAction || spec.successAction,
      result: 'REJECTED',
    };
  }
  if (httpStatus === 409) {
    return { eventType: spec.eventType, action: null, result: 'DENIED' };
  }
  // 422 / 500（以及其余 4xx 失败）
  return { eventType: spec.eventType, action: null, result: 'FAILED' };
}

/** 断言一条 audit_logs 行的映射三元组。 */
function assertAuditRow(row, expected) {
  assert.ok(row, 'audit_logs 期望有行，实际无');
  if (expected.eventType !== undefined) {
    assert.equal(row.event_type, expected.eventType, `audit.event_type 应为 ${expected.eventType}，实际 ${row.event_type}`);
  }
  if (expected.action !== undefined && expected.action !== null) {
    assert.equal(row.action, expected.action, `audit.action 应为 ${expected.action}，实际 ${row.action}`);
  }
  if (expected.result !== undefined && expected.result !== null) {
    assert.equal(row.result, expected.result, `audit.result 应为 ${expected.result}，实际 ${row.result}`);
  }
  assert.ok(AUDIT_EVENT_TYPES.includes(row.event_type), `event_type "${row.event_type}" 不在 10 值枚举内`);
  assert.ok(AUDIT_RESULTS.includes(row.result), `result "${row.result}" 不在 4 值枚举内`);
}

// ---------- 3) VO / ValidationIssue / DiagramCheckReport 形状（§2.5-B/D，BE-Q3） ----------

const RELATION_ADJUDICATION_VO_FIELDS = Object.freeze([
  'ok',
  'taskId',
  'taskDocumentId',
  'adjudicationId',
  'uniqueRelationSetId',
  'snapshotId',
  'snapshotHash',
  'relationCount',
  'declareNoRelation',
  'docStatus',
  'taskStatus',
  'docVersion',
  'replayed',
  'adjudicatedAt',
]);

const PROPOSITION_ADJUDICATION_VO_FIELDS = Object.freeze([
  'ok',
  'taskId',
  'taskDocumentId',
  'adjudicationId',
  'uniquePropositionSetId',
  'revisionNo',
  'propositionCount',
  'mappingCount',
  'mappingPendingCount',
  'docStatus',
  'taskStatus',
  'docVersion',
  'replayed',
  'adjudicatedAt',
]);

const EXPORT_RESULT_VO_FIELDS = Object.freeze(['exportId', 'snapshotIds', 'replayed', 'downloadUrl']);

const DIAGRAM_CHECK_REPORT_FIELDS = Object.freeze([
  'consistent',
  'propositionNodeCount',
  'relationNodeCount',
  'edgeCount',
  'layoutPropNodeCount',
  'layoutRelNodeCount',
  'isolated',
  'missingEdges',
  'dangling',
  'roleGraph',
  'checks',
  'failedChecks',
  'diagramHash',
  'bizCode',
]);

const ISO_8601_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

function assertFieldsPresent(obj, fields, label) {
  assert.ok(obj !== null && typeof obj === 'object', `${label} 应为对象，实际 ${safeJson(obj)}`);
  const missing = fields.filter((field) => !(field in obj));
  assert.deepEqual(missing, [], `${label} 缺少字段：${missing.join(', ')}（实际 keys=${Object.keys(obj).join(',')}）`);
}

/**
 * RelationAdjudicationResultVO：至少精确断言 uniqueRelationSetId/snapshotId/relationCount/docStatus/replayed
 * （§2.5-D），并校验 14 字段齐全、snapshotHash 为 64 位小写 hex、adjudicatedAt 为 ISO 8601。
 */
function assertRelationAdjudicationResultVO(data, expect) {
  const opts = expect || {};
  assertFieldsPresent(data, RELATION_ADJUDICATION_VO_FIELDS, 'RelationAdjudicationResultVO');
  if (opts.uniqueRelationSetId !== undefined) assert.equal(Number(data.uniqueRelationSetId), opts.uniqueRelationSetId);
  if (opts.snapshotId !== undefined) assert.equal(Number(data.snapshotId), opts.snapshotId);
  if (opts.relationCount !== undefined) assert.equal(Number(data.relationCount), opts.relationCount);
  if (opts.docStatus !== undefined) assert.equal(data.docStatus, opts.docStatus);
  if (opts.taskStatus !== undefined) assert.equal(data.taskStatus, opts.taskStatus);
  if (opts.declareNoRelation !== undefined) assert.equal(Boolean(data.declareNoRelation), opts.declareNoRelation);
  if (opts.replayed !== undefined) assert.equal(Boolean(data.replayed), opts.replayed);
  if (opts.docVersion !== undefined) assert.equal(Number(data.docVersion), opts.docVersion);
  assert.match(String(data.snapshotHash), /^[0-9a-f]{64}$/, 'snapshotHash 应为 64 位小写 hex');
  assert.match(String(data.adjudicatedAt), ISO_8601_PATTERN, 'adjudicatedAt 应为 ISO 8601');
  assert.equal(typeof data.ok, 'boolean', 'ok 应为布尔（ServiceResult 判别字段）');
  return data;
}

/**
 * PropositionAdjudicationResultVO（BE-Q3 冻结 14 字段；无 snapshotId/snapshotHash）。
 * `uniquePropositionSetId` 与库内新 FORM 集回查相等（调用方负责），`mappingPendingCount` 等于库内
 * `proposition_mappings.map_status='PENDING_REMAP'` 行数（不假设 0）。
 */
function assertPropositionAdjudicationResultVO(data, expect) {
  const opts = expect || {};
  assertFieldsPresent(data, PROPOSITION_ADJUDICATION_VO_FIELDS, 'PropositionAdjudicationResultVO');
  assert.equal('snapshotId' in data, false, 'PropositionAdjudicationResultVO 不应含 snapshotId');
  assert.equal('snapshotHash' in data, false, 'PropositionAdjudicationResultVO 不应含 snapshotHash');
  if (opts.uniquePropositionSetId !== undefined) {
    assert.equal(Number(data.uniquePropositionSetId), opts.uniquePropositionSetId);
  }
  if (opts.revisionNo !== undefined) assert.equal(Number(data.revisionNo), opts.revisionNo);
  if (opts.propositionCount !== undefined) assert.equal(Number(data.propositionCount), opts.propositionCount);
  if (opts.mappingCount !== undefined) assert.equal(Number(data.mappingCount), opts.mappingCount);
  if (opts.mappingPendingCount !== undefined) {
    assert.equal(Number(data.mappingPendingCount), opts.mappingPendingCount);
  }
  if (opts.docStatus !== undefined) assert.equal(data.docStatus, opts.docStatus);
  if (opts.replayed !== undefined) assert.equal(Boolean(data.replayed), opts.replayed);
  assert.match(String(data.adjudicatedAt), ISO_8601_PATTERN, 'adjudicatedAt 应为 ISO 8601');
  return data;
}

function assertExportResultVO(data, expect) {
  const opts = expect || {};
  assertFieldsPresent(data, EXPORT_RESULT_VO_FIELDS, 'ExportResultVO');
  if (opts.exportId !== undefined) assert.equal(Number(data.exportId), opts.exportId);
  if (opts.snapshotIds !== undefined) assert.deepEqual(data.snapshotIds.map(Number), opts.snapshotIds);
  if (opts.replayed !== undefined) assert.equal(Boolean(data.replayed), opts.replayed);
  if (data.downloadUrl !== undefined) assert.equal(typeof data.downloadUrl, 'string');
  return data;
}

/**
 * DiagramCheckReport（14 字段；failedChecks 为 6 个冻结 id 的子集；diagramHash 64 位 hex）。
 * `isolated` 为命题 key 数组（如 ['p4','p5']），`missingEdges`/`dangling` 为 "from->to" 字符串数组。
 */
function assertDiagramCheckReport(data, expect) {
  const opts = expect || {};
  assertFieldsPresent(data, DIAGRAM_CHECK_REPORT_FIELDS, 'DiagramCheckReport');
  assert.equal(typeof data.consistent, 'boolean');
  if (opts.failedChecks !== undefined) {
    assert.deepEqual(data.failedChecks, opts.failedChecks, `failedChecks 应为 ${safeJson(opts.failedChecks)}，实际 ${safeJson(data.failedChecks)}`);
  }
  if (opts.bizCode !== undefined) assert.equal(data.bizCode, opts.bizCode);
  if (opts.isolated !== undefined) assert.deepEqual(data.isolated, opts.isolated);
  if (opts.propositionNodeCount !== undefined) {
    assert.equal(Number(data.propositionNodeCount), opts.propositionNodeCount);
  }
  if (opts.layoutPropNodeCount !== undefined) {
    assert.equal(Number(data.layoutPropNodeCount), opts.layoutPropNodeCount);
  }
  assert.match(String(data.diagramHash), /^[0-9a-f]{64}$/, 'diagramHash 应为 64 位小写 hex');
  return data;
}

/**
 * ValidationIssue（表 6-4b + BE-Q3）：基字段 `{bizCode(必填), itemKey?, targetKey?, path?, field?, detail?, minLength?, actualLength?}`；
 * 动作类可带 BE-Q3 冻结扩展 `action?`/`reason?`（TC-16/17g，GAP-003 跟踪）。
 */
function assertValidationIssue(issue, expect) {
  const opts = expect || {};
  assert.ok(issue !== null && typeof issue === 'object', `ValidationIssue 应为对象，实际 ${safeJson(issue)}`);
  assert.equal(typeof issue.bizCode, 'string', 'ValidationIssue.bizCode 必填');
  for (const [key, value] of Object.entries(opts)) {
    assert.equal(issue[key], value, `ValidationIssue.${key} 应为 ${safeJson(value)}，实际 ${safeJson(issue[key])}`);
  }
  return issue;
}

/** 409 CONFLICT_PENDING_ITEMS 的 blockingItems[]（§2.5-B）：kind 为主判据。 */
function assertBlockingItem(item, expect) {
  const opts = expect || {};
  assert.ok(item !== null && typeof item === 'object', `blockingItem 应为对象，实际 ${safeJson(item)}`);
  if (opts.kind !== undefined) assert.equal(item.kind, opts.kind, `blockingItem.kind 应为 ${opts.kind}，实际 ${item.kind}`);
  if (opts.status !== undefined) assert.equal(item.status, opts.status, `blockingItem.status 应为 ${opts.status}，实际 ${item.status}`);
  if (opts.relationIds !== undefined) {
    assert.deepEqual((item.relationIds || []).map(Number), opts.relationIds);
  }
  return item;
}

module.exports = {
  TRACE_ID_PATTERN,
  assertTraceId,
  assertOkEnvelope,
  assertErrorEnvelope,
  assertLegacyEnvelope,
  assertDataIncludes,
  AUDIT_EVENT_TYPES,
  AUDIT_RESULTS,
  AUDIT_ACTIONS,
  AUDIT_MAP,
  expectedAuditOutcome,
  assertAuditRow,
  RELATION_ADJUDICATION_VO_FIELDS,
  PROPOSITION_ADJUDICATION_VO_FIELDS,
  EXPORT_RESULT_VO_FIELDS,
  DIAGRAM_CHECK_REPORT_FIELDS,
  assertFieldsPresent,
  assertRelationAdjudicationResultVO,
  assertPropositionAdjudicationResultVO,
  assertExportResultVO,
  assertDiagramCheckReport,
  assertValidationIssue,
  assertBlockingItem,
};
