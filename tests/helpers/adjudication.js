'use strict';

/**
 * tests/helpers/adjudication.js —— 裁定类 TC 的请求载荷/路径常量与纯函数工具（qa-verify 所有）
 *
 * 依据：docs/specs/qa-verify.md §2.3（TC 表）、§2.5-B/D（ValidationIssue / VO 形状）、§2.4.6（只走 HTTP）；
 *      docs/specs/backend-modules.md §3.4（裁定端点与提交载荷）。
 *
 * 约定：只放「请求侧」常量与纯函数（不含断言、不 require server 内部模块），断言仍在 helpers/assert.js 单点。
 *      同一 baseline（A/A′/B/C）下 task #88 / task_document #42 / document #1 固定（表 7-0）。
 */

const crypto = require('node:crypto');

const MAIN = Object.freeze({ TASK_ID: 88, DOCUMENT_ID: 1, TASK_DOCUMENT_ID: 42 });
const C_TASK_EXPERT_DISABLED = Object.freeze({ TASK_ID: 87, DOCUMENT_ID: 3, TASK_DOCUMENT_ID: 41 });
const C_TASK_TWO_DOCS = Object.freeze({ TASK_ID: 89, DOCUMENTS: [4, 5], TASK_DOCUMENT_IDS: [43, 44] });

/** 关系裁定/命题裁定端点路径（以 taskId/documentId 生成）。 */
function paths(taskId, documentId) {
  const base = `/tasks/${taskId}/documents/${documentId}`;
  return {
    relationWorkspace: `${base}/relation-adjudication/workspace`,
    relationDraft: `${base}/relation-adjudication/draft`,
    relationSubmit: `${base}/relation-adjudication/submit`,
    relationRevisions: `${base}/relation-adjudication/proposition-revisions`,
    relationDiagram: `${base}/relation-adjudication/diagram`,
    expertReferrals: `${base}/relation-adjudication/expert-referrals`,
    propositionWorkspace: `${base}/proposition-adjudication/workspace`,
    propositionDraft: `${base}/proposition-adjudication/draft`,
    propositionSubmit: `${base}/proposition-adjudication/submit`,
    reopenPersonalFinalization: `${base}/proposition-adjudication/reopen-personal-finalization`,
    propositionVersion: `${base}/proposition-versions/current`,
    finalizeProposition: `${base}/proposition-versions/finalize`,
    relationVersion: `${base}/relation-versions/current`,
    relationVersionSubmit: `${base}/relation-versions/submit`,
    result: `${base}/result`,
    review: `${base}/review`,
  };
}

const MAIN_PATHS = paths(MAIN.TASK_ID, MAIN.DOCUMENT_ID);

/** 命题候选条目键（与 server 侧 `propositionTargetKey` 同式：`P:start-end:sha1(text)[:12]`）。 */
function propositionTargetKey(prop) {
  const hash = crypto.createHash('sha1').update(String(prop && prop.text ? prop.text : ''), 'utf8').digest('hex');
  return `P:${prop.start}-${prop.end}:${hash.slice(0, 12)}`;
}

/**
 * 关系条目：3 条候选（S|p1|p2、A|p3|r1、J|p2|p4|p5）ADOPT 到版本 #31。
 * 不附 `valueJson.relation`（GAP-023：由 adoptedVersionId/候选解析终态关系，与表 7-1 写法一致）。
 */
const RELATION_ADOPT_ITEMS = Object.freeze([
  Object.freeze({
    itemType: 'RELATION',
    targetKey: 'S|p1|p2',
    action: 'ADOPT',
    adoptedVersionId: 31,
    reason: '核对一致，采纳版本31',
  }),
  Object.freeze({
    itemType: 'RELATION',
    targetKey: 'A|p3|r1',
    action: 'ADOPT',
    adoptedVersionId: 31,
    reason: '核对一致，采纳版本31',
  }),
  Object.freeze({
    itemType: 'RELATION',
    targetKey: 'J|p2|p4|p5',
    action: 'ADOPT',
    adoptedVersionId: 31,
    reason: '核对一致，采纳版本31',
  }),
]);

/** 深拷贝并允许按 targetKey 覆盖条目字段（生成各 TC 的变体条目）。 */
function itemsWith(overrides) {
  const map = overrides || {};
  return RELATION_ADOPT_ITEMS.map((item) => ({ ...item, ...(map[item.targetKey] || {}) }));
}

/** 关系裁定提交载荷（表 7-1：A′/B 初始 #55 DRAFT v1、td#42 v8、basedOnVersionIds [31,32]）。 */
function relationSubmitBody(overrides) {
  return {
    idempotencyKey: 'K1',
    baseVersion: 1,
    basedOnVersionIds: [31, 32],
    expectedDocVersion: 8,
    items: RELATION_ADOPT_ITEMS.map((i) => ({ ...i })),
    declareNoRelation: false,
    ...(overrides || {}),
  };
}

/** 关系裁定草稿保存载荷（PUT draft）。 */
function relationDraftBody(overrides) {
  return {
    baseVersion: 1,
    basedOnVersionIds: [31, 32],
    expectedDocVersion: 8,
    items: RELATION_ADOPT_ITEMS.map((i) => ({ ...i })),
    declareNoRelation: false,
    ...(overrides || {}),
  };
}

/** 带幂等键头的请求辅助参数。 */
function idemHeaders(key) {
  return { 'Idempotency-Key': key };
}

/**
 * 规范化序列化 + 幂等请求哈希（**仅复述冻结公式**，不 require server 模块）。
 *
 * 依据 docs/specs/qa-verify.md §2.5-E：`requestHash = sha256(canonicalStringify({operatorId,taskId,documentId,cmd}))`
 * 64 位小写 hex；`cmd` 为请求体整体（含 `idempotencyKey`），键按字典序、数组保序、无多余空白。
 * 用途：夹具 `c_tc_uc12_final.sql` 的 `idempotency_records.request_hash` 为占位值，
 * 「同键重放 replayed:true」需以 `applySql` 覆写为本次实际请求的 hash（database/reports/p3_grants_fixtures.md §4 第 6 条）。
 */
function canonicalStringify(value) {
  if (value === null) return 'null';
  const type = typeof value;
  if (type === 'number' || type === 'boolean' || type === 'string') {
    const json = JSON.stringify(value);
    return json === undefined ? 'null' : json;
  }
  if (type === 'bigint') return JSON.stringify(value.toString());
  if (type === 'undefined' || type === 'function' || type === 'symbol') return 'null';
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item === undefined ? null : item)).join(',')}]`;
  }
  const parts = [];
  for (const key of Object.keys(value).sort()) {
    const item = value[key];
    if (item === undefined) continue;
    if (typeof item === 'function' || typeof item === 'symbol') continue;
    parts.push(`${JSON.stringify(key)}:${canonicalStringify(item)}`);
  }
  return `{${parts.join(',')}}`;
}

/** 幂等请求哈希（伪代码 6-1；见上）。 */
function requestHash(input) {
  const payload = {
    operatorId: input.operatorId,
    taskId: input.taskId,
    documentId: input.documentId,
    cmd: input.cmd,
  };
  return crypto.createHash('sha256').update(canonicalStringify(payload), 'utf8').digest('hex');
}

module.exports = {
  MAIN,
  MAIN_PATHS,
  C_TASK_EXPERT_DISABLED,
  C_TASK_TWO_DOCS,
  paths,
  propositionTargetKey,
  RELATION_ADOPT_ITEMS,
  itemsWith,
  relationSubmitBody,
  relationDraftBody,
  idemHeaders,
  canonicalStringify,
  requestHash,
};
