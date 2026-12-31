/**
 * api/mock/* 单测（T5 验收）：开关策略、路由覆盖范围、统一信封形状与已冻结 DTO 字段。
 * 断言只锁已冻结字段（表 6-4b / BE-Q3 / BE-Q1），未冻结字段（columns 元素、uniquePropositionSet 等）
 * 只断言存在性；mock 结果不得作为后端验收证据。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseMockFlag,
  isMockEnabled,
  resolveMockRequest,
  configureMockEnv,
  MOCK_STORAGE_KEY,
  MOCK_BANNER_TESTID
} from '../api/mock/index.js';
import { EXPORT_FORMATS } from '../api/mock/export.js';
import { buildBlockingItems, buildGranularityHint } from '../api/mock/adjudication.js';
import { MOCK_SOURCE_SAMPLE } from '../api/mock/proposition.js';
import { resetTeachingMockState } from '../api/mock/teaching.js';
import { utf16Length, sliceByRange } from '../domain/charIndex.js';

/* ------------------------------------------------------------------ 测试替身 */

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); }
  };
}

function assertEnvelopeSuccess(hit, label = '') {
  assert.equal(hit.status, 200, `${label} HTTP 状态`);
  assert.equal(hit.body.code, 0, `${label} code`);
  assert.equal(hit.body.bizCode, 'OK', `${label} bizCode`);
  assert.match(hit.body.traceId, /^[0-9a-f]{32}$/, `${label} traceId 32 位小写 hex`);
  assert.ok(hit.body.data !== null && typeof hit.body.data === 'object', `${label} data 为对象`);
  return hit.body.data;
}

function assertEnvelopeFailure(hit, status, bizCode, label = '') {
  assert.equal(hit.status, status, `${label} HTTP 状态`);
  assert.equal(hit.body.code, status, `${label} code 取 HTTP 状态`);
  assert.equal(hit.body.bizCode, bizCode, `${label} bizCode`);
  assert.match(hit.body.traceId, /^[0-9a-f]{32}$/, `${label} traceId 32 位小写 hex`);
  return hit.body.data;
}

const PREFIX = '/tasks/1/documents/2';

/* ------------------------------------------------------------------ 开关策略 */

test('parseMockFlag：?mock=1 开启、?mock=0 关闭、未指定返回 null', () => {
  assert.equal(parseMockFlag('?mock=1'), true);
  assert.equal(parseMockFlag('mock=1'), true);
  assert.equal(parseMockFlag('?mock=0'), false);
  assert.equal(parseMockFlag('?mock=false'), false);
  assert.equal(parseMockFlag('?foo=1'), null);
  assert.equal(parseMockFlag(''), null);
  assert.equal(parseMockFlag(undefined), null);
});

test('isMockEnabled：默认关闭；URL 优先于 localStorage', () => {
  assert.equal(isMockEnabled({ search: '', storage: null }), false);
  assert.equal(isMockEnabled({ search: '', storage: makeStorage() }), false);
  assert.equal(isMockEnabled({ search: '', storage: makeStorage({ [MOCK_STORAGE_KEY]: '1' }) }), true);
  assert.equal(isMockEnabled({ search: '?mock=1', storage: makeStorage({ [MOCK_STORAGE_KEY]: '0' }) }), true);
  assert.equal(isMockEnabled({ search: '?mock=0', storage: makeStorage({ [MOCK_STORAGE_KEY]: '1' }) }), false);
  assert.equal(isMockEnabled({ search: '?other=1', storage: makeStorage({ [MOCK_STORAGE_KEY]: '1' }) }), true);
});

test('configureMockEnv 注入运行期环境（http.js 的配置入口）', () => {
  configureMockEnv({ search: '?mock=1', storage: makeStorage() });
  assert.equal(isMockEnabled(), true);
  configureMockEnv({ search: '?mock=0', storage: makeStorage() });
  assert.equal(isMockEnabled(), false);
  configureMockEnv(null);
});

test('mock-banner testid 与提示条约定', () => {
  assert.equal(MOCK_BANNER_TESTID, 'mock-banner');
});

/* ------------------------------------------------------------------ 覆盖范围 */

test('范围：不拦截 /auth/*、/auth/me、任务与旧保留路由（返回 null → 直通真实后端）', () => {
  const notCovered = [
    ['GET', '/auth/me'],
    ['POST', '/auth/login'],
    ['GET', '/tasks'],
    ['GET', '/tasks/1'],
    ['GET', '/tasks/1/annotations'],
    ['PUT', '/tasks/1/annotations'],
    ['POST', '/tasks/1/adjudicate'],
    ['POST', '/exports'],
    ['GET', '/labels'],
    ['GET', '/tasks/1/labels'],
    ['GET', `${PREFIX}/proposition-versions/current`],
    ['GET', '/teaching/practice'],
    ['GET', '/health']
  ];
  notCovered.forEach(([method, url]) => {
    assert.equal(resolveMockRequest({ method, url }), null, `${method} ${url} 不应被 mock 拦截`);
  });
});

test('范围：覆盖命题定版、命题裁定、关系裁定、任务级导出与教学', () => {
  const covered = [
    ['POST', `${PREFIX}/proposition-versions/finalize`],
    ['GET', `${PREFIX}/proposition-adjudication/workspace`],
    ['PUT', `${PREFIX}/proposition-adjudication/draft`],
    ['POST', `${PREFIX}/proposition-adjudication/submit`],
    ['POST', `${PREFIX}/proposition-adjudication/reopen-personal-finalization`],
    ['GET', `${PREFIX}/relation-adjudication/workspace`],
    ['PUT', `${PREFIX}/relation-adjudication/draft`],
    ['POST', `${PREFIX}/relation-adjudication/submit`],
    ['POST', `${PREFIX}/relation-adjudication/proposition-revisions`],
    ['PUT', `${PREFIX}/relation-adjudication/diagram`],
    ['POST', `${PREFIX}/relation-adjudication/expert-referrals`],
    ['POST', '/tasks/1/exports'],
    ['GET', '/tasks/1/exports'],
    ['GET', '/exports/7001/download'],
    ['GET', '/tasks/1/documents/2/result'],
    ['GET', '/teaching/classes'],
    ['GET', '/teaching/practices'],
    ['POST', '/teaching/practices'],
    ['POST', '/teaching/practices/3001/answer-versions'],
    ['POST', '/teaching/practices/3001/publish'],
    ['POST', '/teaching/practices/3001/unpublish'],
    ['POST', '/teaching/practices/3001/archive'],
    ['GET', '/teaching/practices/3001'],
    ['POST', '/teaching/practices/3001/submissions'],
    ['GET', '/teaching/practices/3001/submissions'],
    ['POST', '/teaching/submissions/4001/reviews'],
    ['GET', '/teaching/practices/3001/stats'],
    ['GET', '/teaching/practices/3001/stats/export'],
    ['POST', '/teaching/practices/3001/targeted-practices']
  ];
  covered.forEach(([method, url]) => {
    const hit = resolveMockRequest({ method, url, data: {}, headers: {} });
    assert.ok(hit, `${method} ${url} 应被 mock 覆盖`);
    assert.equal(typeof hit.status, 'number');
    if (hit.body.code === 0) {
      assert.equal(hit.body.bizCode, 'OK', `${method} ${url} 成功信封 bizCode`);
    } else {
      assert.ok(typeof hit.body.bizCode === 'string' && hit.body.bizCode.length > 0,
        `${method} ${url} 失败信封 bizCode`);
    }
  });
});

/* ------------------------------------------------------------------ 命题定版 */

test('命题定版：缺幂等键 422 VALIDATION_IDEMPOTENCY_KEY_REQUIRED（data.issues 形状）', () => {
  const hit = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/proposition-versions/finalize`,
    data: { baseVersion: 0 },
    headers: {}
  });
  const data = assertEnvelopeFailure(hit, 422, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED');
  assert.equal(data.issues.length, 1);
  assert.equal(data.issues[0].bizCode, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED');
  assert.equal(data.issues[0].field, 'Idempotency-Key');
});

test('命题定版：带幂等键返回 PropositionVersionDTO（FROZEN）', () => {
  const hit = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/proposition-versions/finalize`,
    data: { baseVersion: 1 },
    headers: { 'Idempotency-Key': 'k-1' }
  });
  const dto = assertEnvelopeSuccess(hit, 'finalize');
  assert.equal(dto.stage, 'PROPOSITION');
  assert.equal(dto.status, 'FROZEN');
  assert.equal(typeof dto.annotationVersionId, 'number');
  assert.equal(typeof dto.roundNo, 'number');
  assert.equal(typeof dto.versionNo, 'number');
  assert.equal(dto.baseVersion, 2, 'baseVersion 为乐观锁列（入参 baseVersion=1 写入后递增为 2）');
  assert.ok(Array.isArray(dto.propositions) && dto.propositions.length > 0);
  dto.propositions.forEach(p => {
    assert.equal(typeof p.propCode, 'string');
    assert.equal(sliceByRange(MOCK_SOURCE_SAMPLE, { start: p.start, end: p.end }), p.text,
      '样例命题 start/end 必须与示例原文 UTF-16 切片一致');
  });
});

test('命题定版：baseVersion 缺失 422 VALIDATION_REQUIRED_FIELD_MISSING', () => {
  const hit = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/proposition-versions/finalize`,
    data: {},
    headers: { 'Idempotency-Key': 'k-2' }
  });
  const data = assertEnvelopeFailure(hit, 422, 'VALIDATION_REQUIRED_FIELD_MISSING');
  assert.equal(data.issues[0].field, 'baseVersion');
});

/* ------------------------------------------------------------------ 命题裁定 */

test('命题裁定 workspace：PropositionWorkspaceDTO 冻结字段齐备且不预选版本', () => {
  const hit = resolveMockRequest({ method: 'GET', url: `${PREFIX}/proposition-adjudication/workspace` });
  const dto = assertEnvelopeSuccess(hit, 'prop workspace');
  ['taskId', 'taskDocumentId', 'docState', 'docVersion', 'guidelineVersion', 'adjudicationId',
    'draftVersion', 'editable', 'columns', 'blockingItems', 'warnings'].forEach(key => {
    assert.ok(key in dto, `缺少字段 ${key}`);
  });
  assert.equal(dto.guidelineVersion, 'v1.2');
  assert.ok(Array.isArray(dto.columns) && dto.columns.length === 2, '两名标注人并排列');
  assert.equal(dto.columns[0].annotatorId === dto.columns[1].annotatorId, false);
  // 不预选版本、不自动判定：mock 不返回 adoptedVersionId 之类的选择结果
  assert.equal(JSON.stringify(dto).includes('adoptedVersionId'), false);
  const hint = dto.granularityHint;
  assert.equal(hint.blocking, false);
  assert.equal(hint.hintCode, null);
  assert.equal(typeof hint.thresholdPercent, 'number');
});

test('命题裁定草稿：baseVersion 必填，items 为空数组可保存', () => {
  const bad = resolveMockRequest({ method: 'PUT', url: `${PREFIX}/proposition-adjudication/draft`, data: { items: [] } });
  assert.equal(assertEnvelopeFailure(bad, 422, 'VALIDATION_REQUIRED_FIELD_MISSING').issues[0].field, 'baseVersion');

  const missingItems = resolveMockRequest({ method: 'PUT', url: `${PREFIX}/proposition-adjudication/draft`, data: { baseVersion: 1 } });
  assertEnvelopeFailure(missingItems, 422, 'VALIDATION_ITEMS_INCOMPLETE');

  const hit = resolveMockRequest({ method: 'PUT', url: `${PREFIX}/proposition-adjudication/draft`, data: { baseVersion: 1, items: [] } });
  const dto = assertEnvelopeSuccess(hit, 'prop draft');
  assert.equal(dto.status, 'DRAFT');
  assert.equal(dto.version, 2);
  assert.equal(dto.savedItems, 0);
});

test('命题裁定提交：幂等键必填，成功返回 PropositionAdjudicationResultVO（BE-Q3 字段）', () => {
  const noKey = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/proposition-adjudication/submit`,
    data: { baseVersion: 1, items: [] },
    headers: {}
  });
  assertEnvelopeFailure(noKey, 422, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED');

  const emptyItems = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/proposition-adjudication/submit`,
    data: { baseVersion: 1, items: [] },
    headers: { 'Idempotency-Key': 'k-3' }
  });
  assertEnvelopeFailure(emptyItems, 422, 'VALIDATION_ITEMS_INCOMPLETE');

  const hit = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/proposition-adjudication/submit`,
    data: { baseVersion: 1, items: [{ itemType: 'PROPOSITION', targetKey: 'p1', action: 'ADOPT' }] },
    headers: { 'Idempotency-Key': 'k-4' }
  });
  const dto = assertEnvelopeSuccess(hit, 'prop submit');
  assert.equal(dto.ok, true);
  assert.equal(dto.docStatus, 'RELATION_ANNOTATING');
  ['taskId', 'taskDocumentId', 'adjudicationId', 'uniquePropositionSetId', 'revisionNo',
    'propositionCount', 'mappingCount', 'mappingPendingCount', 'taskStatus', 'docVersion',
    'replayed', 'adjudicatedAt'].forEach(key => {
    assert.ok(key in dto, `PropositionAdjudicationResultVO 缺少字段 ${key}`);
  });
  assert.equal(dto.replayed, false);
  assert.equal(dto.revisionNo, 1);
});

test('命题裁定提交：AUTO_PASS 携带 reason → 422 VALIDATION_ACTION_NOT_ALLOWED（BE-Q3 TC-16 形状）', () => {
  const hit = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/proposition-adjudication/submit`,
    data: {
      baseVersion: 1,
      items: [{ itemType: 'PROPOSITION', targetKey: 'p1', action: 'AUTO_PASS', reason: '不应带理由' }]
    },
    headers: { 'Idempotency-Key': 'k-5' }
  });
  const data = assertEnvelopeFailure(hit, 422, 'VALIDATION_ACTION_NOT_ALLOWED');
  assert.equal(data.issues[0].itemKey, 'p1');
  assert.equal(data.issues[0].field, 'reason');
  assert.equal(data.issues[0].action, 'AUTO_PASS');
  assert.equal(data.issues[0].reason, 'must be empty');
});

test('重开个人定版：annotatorId 必填、理由去空白 ≥10 字，成功返回 ReopenResultVO', () => {
  const noAnnotator = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/proposition-adjudication/reopen-personal-finalization`,
    data: { reason: '理由足够长的说明文字' }
  });
  assert.equal(assertEnvelopeFailure(noAnnotator, 422, 'VALIDATION_REQUIRED_FIELD_MISSING').issues[0].field, 'annotatorId');

  const shortReason = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/proposition-adjudication/reopen-personal-finalization`,
    data: { annotatorId: 11, reason: '太短' }
  });
  const issue = assertEnvelopeFailure(shortReason, 422, 'VALIDATION_REASON_TOO_SHORT').issues[0];
  assert.equal(issue.minLength, 10);
  assert.equal(issue.actualLength, 2);

  const hit = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/proposition-adjudication/reopen-personal-finalization`,
    data: { annotatorId: 11, reason: '需要重新定版以修正命题边界问题' }
  });
  const dto = assertEnvelopeSuccess(hit, 'reopen');
  assert.equal(dto.annotatorId, 11);
  assert.equal(dto.docStatus, 'PROP_ADJ_SUSPENDED');
  ['taskDocumentId', 'newPropositionVersionId', 'docVersion'].forEach(key => assert.ok(key in dto));
});

/* ------------------------------------------------------------------ 关系裁定 */

test('关系裁定 workspace：RelationWorkspaceDTO 冻结字段 + blockingItems 用 kind', () => {
  const hit = resolveMockRequest({ method: 'GET', url: `${PREFIX}/relation-adjudication/workspace` });
  const dto = assertEnvelopeSuccess(hit, 'rel workspace');
  ['taskId', 'taskDocumentId', 'documentId', 'guidelineVersion', 'docState', 'docVersion',
    'adjudicationId', 'draftVersion', 'editable', 'singleVersionFlag', 'columns',
    'uniquePropositionSet', 'blockingItems', 'warnings'].forEach(key => {
    assert.ok(key in dto, `缺少字段 ${key}`);
  });
  const blocking = dto.blockingItems[0];
  assert.equal(blocking.kind, 'PENDING_RELABEL');
  assert.equal('blockingType' in blocking, false, '字段名是 kind 不是 blockingType');
  assert.equal(typeof blocking.targetKey, 'string');
  assert.ok(Array.isArray(blocking.relationIds));
  assert.equal(typeof blocking.reason, 'string');
  assert.equal(dto.granularityHint.blocking, false);
});

test('关系裁定提交：阻断项未清零 → 409 CONFLICT_PENDING_ITEMS 带 data.blockingItems', () => {
  const hit = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/relation-adjudication/submit`,
    data: { baseVersion: 1, items: [{ itemType: 'RELATION', targetKey: 'r1', action: 'ADOPT' }] },
    headers: { 'Idempotency-Key': 'k-6' }
  });
  const data = assertEnvelopeFailure(hit, 409, 'CONFLICT_PENDING_ITEMS');
  assert.ok(Array.isArray(data.blockingItems));
  assert.equal(data.blockingItems[0].kind, 'PENDING_RELABEL');
  assert.equal(data.blockingItems[0].targetKey, 'r1');
  assert.deepEqual(data.blockingItems, buildBlockingItems());
});

test('关系裁定提交：清零动作覆盖后成功返回 RelationAdjudicationResultVO', () => {
  const hit = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/relation-adjudication/submit`,
    data: {
      baseVersion: 1,
      items: [{
        itemType: 'RELATION',
        targetKey: 'r1',
        action: 'RESOLVE_RELABEL',
        valueJson: { relationId: 31, typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', uniquePropositionId: 7001 }] }
      }]
    },
    headers: { 'Idempotency-Key': 'k-7' }
  });
  const dto = assertEnvelopeSuccess(hit, 'rel submit');
  ['ok', 'taskId', 'taskDocumentId', 'adjudicationId', 'uniqueRelationSetId', 'snapshotId',
    'snapshotHash', 'relationCount', 'declareNoRelation', 'docStatus', 'taskStatus',
    'docVersion', 'replayed', 'adjudicatedAt'].forEach(key => {
    assert.ok(key in dto, `RelationAdjudicationResultVO 缺少字段 ${key}`);
  });
  assert.equal(dto.docStatus, 'ADJUDICATED');
  assert.equal(dto.declareNoRelation, false);
  assert.match(dto.snapshotHash, /^[0-9a-f]{64}$/);
});

test('关系裁定提交：空关系声明理由去空白 <10 字 → 422 VALIDATION_REASON_TOO_SHORT', () => {
  const hit = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/relation-adjudication/submit`,
    data: {
      baseVersion: 1,
      declareNoRelation: true,
      noRelationReason: '   太短   ',
      items: [{ itemType: 'RELATION', targetKey: 'r1', action: 'REJECT' }]
    },
    headers: { 'Idempotency-Key': 'k-8' }
  });
  const issue = assertEnvelopeFailure(hit, 422, 'VALIDATION_REASON_TOO_SHORT').issues[0];
  assert.equal(issue.field, 'noRelationReason');
  assert.equal(issue.minLength, 10);
  assert.equal(issue.actualLength, 2, '去空白后计数');
});

test('关系裁定提交：空关系声明有效时可提交（跳过阻断项）', () => {
  const hit = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/relation-adjudication/submit`,
    data: {
      baseVersion: 1,
      declareNoRelation: true,
      noRelationReason: '本文书命题之间不存在可标注的论证关系',
      items: [{ itemType: 'RELATION', targetKey: 'r1', action: 'REJECT' }]
    },
    headers: { 'Idempotency-Key': 'k-9' }
  });
  const dto = assertEnvelopeSuccess(hit, 'rel submit empty declaration');
  assert.equal(dto.declareNoRelation, true);
  assert.equal(dto.relationCount, 0);
});

test('关系裁定草稿：baseVersion 必填并返回 DraftSaveVO', () => {
  const bad = resolveMockRequest({ method: 'PUT', url: `${PREFIX}/relation-adjudication/draft`, data: { items: [] } });
  assertEnvelopeFailure(bad, 422, 'VALIDATION_REQUIRED_FIELD_MISSING');

  const hit = resolveMockRequest({
    method: 'PUT',
    url: `${PREFIX}/relation-adjudication/draft`,
    data: { baseVersion: 0, items: [{ itemType: 'RELATION', targetKey: 'r1', action: 'ADOPT' }] }
  });
  const dto = assertEnvelopeSuccess(hit, 'rel draft');
  assert.equal(dto.status, 'DRAFT');
  assert.equal(dto.savedItems, 1);
  assert.equal(dto.docStatus, 'RELATION_ADJUDICATING');
});

test('修订唯一命题集：五 kind + baseRevisionNo + changeReason ≥10 字', () => {
  const shortLayer = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/relation-adjudication/proposition-revisions`,
    data: { baseVersion: 1, baseRevisionNo: 1, kind: 'UPDATE_BOUNDARY', changeReason: '太短' }
  });
  assertEnvelopeFailure(shortLayer, 422, 'VALIDATION_REASON_TOO_SHORT');

  const noRevision = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/relation-adjudication/proposition-revisions`,
    data: { baseVersion: 1, kind: 'ADD', changeReason: '新增一个遗漏的命题以便关系标注' }
  });
  assert.equal(assertEnvelopeFailure(noRevision, 422, 'VALIDATION_REQUIRED_FIELD_MISSING').issues[0].field, 'baseRevisionNo');

  const badKind = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/relation-adjudication/proposition-revisions`,
    data: { baseVersion: 1, baseRevisionNo: 1, kind: 'SPLIT', changeReason: '新增一个遗漏的命题以便关系标注' }
  });
  assertEnvelopeFailure(badKind, 422, 'VALIDATION_ACTION_NOT_ALLOWED');

  const hit = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/relation-adjudication/proposition-revisions`,
    data: { baseVersion: 1, baseRevisionNo: 1, kind: 'UPDATE_BOUNDARY', changeReason: '调整命题边界以匹配原文表述' }
  });
  const dto = assertEnvelopeSuccess(hit, 'revision');
  ['uniquePropositionSetId', 'revisionNo', 'supersededSetId', 'revisionRows', 'affectedTargetKeys',
    'affectedRelationIds', 'pending', 'dedupKeyChanges', 'docStatus', 'taskStatus', 'docVersion'].forEach(key => {
    assert.ok(key in dto, `RevisionResultVO 缺少字段 ${key}`);
  });
  assert.equal(dto.revisionNo, 2);
  assert.ok('PENDING_RELABEL' in dto.pending && 'PENDING_TIE' in dto.pending);
});

test('工作台布局：layoutJson 结构校验 + WorkbenchDiagramVO', () => {
  const bad = resolveMockRequest({
    method: 'PUT',
    url: `${PREFIX}/relation-adjudication/diagram`,
    data: { layoutJson: { nodes: [] } }
  });
  assert.equal(assertEnvelopeFailure(bad, 422, 'VALIDATION_REQUIRED_FIELD_MISSING').issues[0].field, 'layoutJson');

  const hit = resolveMockRequest({
    method: 'PUT',
    url: `${PREFIX}/relation-adjudication/diagram`,
    data: {
      layoutJson: {
        nodes: [{ key: 'p1', x: 120, y: 80 }, { key: 'p2', x: 320, y: 80 }],
        edges: [{ from: 'r1', to: 'p1', type: 'S' }],
        canvasW: 1000,
        canvasH: 720,
        zoom: 1
      },
      layoutVersion: 3
    }
  });
  const dto = assertEnvelopeSuccess(hit, 'workbench diagram');
  assert.equal(dto.layoutVersion, 3);
  assert.match(dto.diagramHash, /^[0-9a-f]{64}$/);
  assert.equal(typeof dto.adjudicationId, 'number');
  assert.equal(typeof dto.savedAt, 'string');
});

test('专家裁决：CREATE/BACKFILL/WITHDRAW 与必填字段校验', () => {
  const badOp = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/relation-adjudication/expert-referrals`,
    data: { op: 'DELETE' }
  });
  assert.equal(assertEnvelopeFailure(badOp, 422, 'VALIDATION_REQUIRED_FIELD_MISSING').issues[0].field, 'op');

  const createMissing = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/relation-adjudication/expert-referrals`,
    data: { op: 'CREATE', targetKey: 'r1' }
  });
  assert.equal(assertEnvelopeFailure(createMissing, 422, 'VALIDATION_REQUIRED_FIELD_MISSING').issues[0].field, 'disputePoint');

  const created = assertEnvelopeSuccess(resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/relation-adjudication/expert-referrals`,
    data: { op: 'CREATE', targetKey: 'r1', disputePoint: 'S 关系方向存疑', question: 'p1 是否支持 p2' }
  }), 'expert create');
  assert.equal(created.status, 'PENDING');
  ['referralId', 'targetKey', 'disputePoint', 'question', 'deadlineAt'].forEach(key => assert.ok(key in created));

  const backfill = assertEnvelopeSuccess(resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/relation-adjudication/expert-referrals`,
    data: { op: 'BACKFILL', referralId: 601, conclusion: '专家意见：支持关系成立' }
  }), 'expert backfill');
  assert.equal(backfill.status, 'RESOLVED');
  assert.equal(backfill.conclusion, '专家意见：支持关系成立');

  const withdraw = assertEnvelopeSuccess(resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/relation-adjudication/expert-referrals`,
    data: { op: 'WITHDRAW', referralId: 601 }
  }), 'expert withdraw');
  assert.equal(withdraw.status, 'WITHDRAWN');
});

/* ------------------------------------------------------------------ 任务级导出 */

test('任务级导出：幂等键必填、格式白名单、ExportResultVO', () => {
  const noKey = resolveMockRequest({ method: 'POST', url: '/tasks/1/exports', data: { format: 'JSON' }, headers: {} });
  assertEnvelopeFailure(noKey, 422, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED');

  const badFormat = resolveMockRequest({
    method: 'POST',
    url: '/tasks/1/exports',
    data: { format: 'PDF' },
    headers: { 'Idempotency-Key': 'k-10' }
  });
  assert.equal(assertEnvelopeFailure(badFormat, 422, 'VALIDATION_UNSUPPORTED_FORMAT').issues[0].field, 'format');

  assert.deepEqual(EXPORT_FORMATS, ['JSON', 'EXCEL', 'SVG', 'PNG', 'JPG']);

  const hit = resolveMockRequest({
    method: 'POST',
    url: '/tasks/1/exports',
    data: { format: 'excel' },
    headers: { 'Idempotency-Key': 'k-11' }
  });
  const dto = assertEnvelopeSuccess(hit, 'export create');
  ['exportId', 'taskId', 'format', 'filename', 'snapshotIds', 'downloadUrl', 'replayed', 'createdAt'].forEach(key => {
    assert.ok(key in dto, `ExportResultVO 缺少字段 ${key}`);
  });
  assert.equal(dto.format, 'EXCEL');
  assert.equal(dto.taskId, 1);
  assert.ok(dto.filename.endsWith('.xlsx'));
  assert.ok(Array.isArray(dto.snapshotIds));
  assert.equal(dto.downloadUrl, `/exports/${dto.exportId}/download`);
  assert.equal(JSON.stringify(dto).includes('positions'), false, '新导出不接受 positions');
});

test('任务级导出：列表与下载 VO', () => {
  const list = assertEnvelopeSuccess(resolveMockRequest({ method: 'GET', url: '/tasks/3/exports' }), 'export list');
  assert.ok(Array.isArray(list.items) && list.items.length > 0);
  list.items.forEach(item => {
    assert.equal(item.taskId, 3);
    assert.ok(item.downloadUrl.startsWith('/exports/'));
  });

  const download = assertEnvelopeSuccess(resolveMockRequest({ method: 'GET', url: '/exports/7001/download' }), 'export download');
  ['exportId', 'filename', 'contentType', 'filePath'].forEach(key => assert.ok(key in download));
  assert.equal(download.exportId, 7001);
});

test('任务级导出：携带 positions 被拒（422；布局取服务端快照，§6.8.3）', () => {
  const hit = resolveMockRequest({
    method: 'POST',
    url: '/tasks/1/exports',
    data: { format: 'JSON', positions: [{ propCode: 'p1', x: 1, y: 2 }] },
    headers: { 'Idempotency-Key': 'k-12' }
  });
  const data = assertEnvelopeFailure(hit, 422, 'VALIDATION_REQUIRED_FIELD_MISSING');
  assert.equal(data.issues[0].field, 'positions');
});

/* ------------------------------------------------------------------ 结果只读查阅（P3 T16） */

test('结果只读查阅：FinalResultDTO 冻结字段（原文/命题集/关系集/布局/指南版本/哈希）', () => {
  const dto = assertEnvelopeSuccess(
    resolveMockRequest({ method: 'GET', url: '/tasks/1/documents/2/result' }), 'final result');
  ['taskId', 'taskDocumentId', 'docState', 'guidelineVersion', 'uniquePropositionSet',
    'uniqueRelationSet', 'diagramLayout', 'snapshotId'].forEach(key => {
    assert.ok(key in dto, `FinalResultDTO 缺少字段 ${key}`);
  });
  assert.equal(dto.taskId, 1);
  assert.equal(dto.docState, 'ADJUDICATED');
  assert.equal(dto.guidelineVersion, 'v1.2');
  assert.ok(Array.isArray(dto.uniquePropositionSet.propositions));
  assert.ok(Array.isArray(dto.uniqueRelationSet.relations));
  assert.equal(typeof dto.uniqueRelationSet.declareNoRelation, 'boolean');
  ['nodes', 'edges'].forEach(key => {
    assert.ok(Array.isArray(dto.diagramLayout.layoutJson[key]), `layoutJson.${key} 应为数组`);
  });
  assert.match(dto.diagramLayout.diagramHash, /^[0-9a-f]{64}$/);
  assert.match(dto.uniqueRelationSet.contentHash, /^[0-9a-f]{64}$/);
  // 原文与命题区间同一口径：slice(start,end) 回环（UTF-16 [start,end)）
  dto.uniquePropositionSet.propositions.forEach(p => {
    assert.equal(dto.sourceText.slice(p.start, p.end), p.text, `${p.propCode} 切片回环`);
  });
  // 只读：DTO 不含 positions/提交类字段（注意 `propositions` 键名含 positions 子串，故按字段名匹配）
  assert.equal(/"positions"\s*:/.test(JSON.stringify(dto)), false);
});

/* -------------------------------------------------- 教学（P4 T18；冻结 14 端点，§2.2(g)/§10） */

test('教学：班级/练习列表/新建/标准答案版本/发布/下架/归档/详情（教师端，UC-16）', () => {
  resetTeachingMockState();

  const classes = assertEnvelopeSuccess(resolveMockRequest({ method: 'GET', url: '/teaching/classes' }), 'classes');
  assert.ok(Array.isArray(classes.items) && classes.items.length > 0);
  assert.equal(classes.total, classes.items.length);
  ['classId', 'externalClassId', 'className', 'term', 'memberRole'].forEach(key => {
    assert.equal(key in classes.items[0], true, `班级项应含 ${key}`);
  });

  const list = assertEnvelopeSuccess(resolveMockRequest({ method: 'GET', url: '/teaching/practices' }), 'practices');
  assert.ok(Array.isArray(list.items) && list.items.length > 0);
  list.items.forEach(item => {
    assert.equal(typeof item.practiceId, 'number');
    assert.equal(typeof item.title, 'string');
    assert.equal(item.standardAnswers, undefined, '列表项不返回题目/标准答案（详情才返回）');
    assert.equal(typeof item.entryEnabled, 'boolean');
  });

  const seed = assertEnvelopeSuccess(resolveMockRequest({ method: 'GET', url: '/teaching/practices/3001' }), 'seed detail');
  const copyText = seed.items[0].copyText;
  assert.equal(typeof copyText, 'string');
  assert.ok(seed.standardAnswers.length > 0, '详情返回标准答案版本（standardAnswers[]）');
  seed.standardAnswers[0].propositions.forEach(p => {
    assert.equal(copyText.slice(p.start, p.end), p.text, `${p.propCode} 切片回环（UTF-16 [start,end)）`);
    assert.equal(typeof p.primaryTypeId, 'number', '命题类型为数值 id（冻结契约）');
  });

  // 必填：title / classId / items[].sourceText
  const missingTitle = assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: '/teaching/practices',
    data: { classId: 101, items: [{ sourceText: copyText }] }
  }), 422, 'VALIDATION_REQUIRED_FIELD_MISSING');
  assert.equal(missingTitle.issues[0].field, 'title');
  const missingItems = assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: '/teaching/practices',
    data: { classId: 101, title: '无题目练习' }
  }), 422, 'VALIDATION_REQUIRED_FIELD_MISSING');
  assert.equal(missingItems.issues[0].field, 'items');
  assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: '/teaching/practices',
    data: { classId: 101, title: '过期练习', items: [{ sourceText: copyText }], deadlineAt: '2000-01-01T00:00:00.000Z' }
  }), 422, 'VALIDATION_OUT_OF_RANGE');

  const created = assertEnvelopeSuccess(resolveMockRequest({
    method: 'POST', url: '/teaching/practices',
    data: {
      classId: 101,
      title: '练习一',
      items: [{ sourceText: copyText }],
      maxAttempts: 2,
      deadlineAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString()
    }
  }), 'create practice');
  assert.equal(created.title, '练习一');
  assert.equal(created.status, 'DRAFT');
  assert.equal(created.standardSource, 'TEACHER_NEW', '草稿创建后 standardSource 由服务端置 TEACHER_NEW');
  assert.equal(created.items.length, 1);
  assert.equal(created.items[0].copyText, copyText);
  assert.equal(created.standardAnswers.length, 0, '新建草稿尚未确认标准答案版本');
  const createdItemId = created.items[0].id;

  // 未确认标准答案版本直接发布 → 409 CONFLICT_DRAFT_NOT_FOUND（ANSWER_VERSION_NOT_CONFIRMED）
  const noKey = resolveMockRequest({ method: 'POST', url: `/teaching/practices/${created.practiceId}/publish`, data: {}, headers: {} });
  assertEnvelopeFailure(noKey, 422, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED');
  const noAnswer = assertEnvelopeFailure(resolveMockRequest({
    method: 'POST',
    url: `/teaching/practices/${created.practiceId}/publish`,
    data: {},
    headers: { 'Idempotency-Key': 'k-pub-1' }
  }), 409, 'CONFLICT_DRAFT_NOT_FOUND');
  assert.equal(noAnswer.reason, 'ANSWER_VERSION_NOT_CONFIRMED');

  // 确认标准答案版本（TEACHER_NEW；propositions 带 primaryTypeId；空关系须声明并给理由）
  const badAnswer = assertEnvelopeFailure(resolveMockRequest({
    method: 'POST',
    url: `/teaching/practices/${created.practiceId}/answer-versions`,
    data: { source: 'TEACHER_NEW', items: [{ itemId: createdItemId, propositions: [{ propCode: 'p1', start: 0, end: 5 }] }] }
  }), 422, 'VALIDATION_TYPE_MISSING');
  assert.equal(badAnswer.issues[0].field, 'propositions[0].primaryTypeId');

  const answerVersion = assertEnvelopeSuccess(resolveMockRequest({
    method: 'POST',
    url: `/teaching/practices/${created.practiceId}/answer-versions`,
    data: {
      source: 'TEACHER_NEW',
      items: [{
        itemId: createdItemId,
        propositions: [{ propCode: 'p1', start: 0, end: 5, primaryTypeId: 1 }],
        relations: [],
        declareNoRelation: true,
        noRelationReason: '本题裁判理由中不存在可标注的论证关系'
      }]
    }
  }), 'answer version');
  assert.equal(answerVersion.practiceId, created.practiceId);
  assert.equal(answerVersion.source, 'TEACHER_NEW');
  assert.equal(answerVersion.versionNo, 1);
  assert.equal(answerVersion.sourceRef, null, 'TEACHER_NEW 无复用来源引用');
  assert.equal(answerVersion.items[0].itemId, createdItemId);
  assert.equal(answerVersion.items[0].propositionCount, 1);
  assert.equal(answerVersion.items[0].relationCount, 0);

  // 复用已裁定结果：必须给 uniqueRelationSetId；多题练习不允许
  const missingUrs = assertEnvelopeFailure(resolveMockRequest({
    method: 'POST',
    url: `/teaching/practices/${created.practiceId}/answer-versions`,
    data: { source: 'REUSED_RESULT' }
  }), 422, 'VALIDATION_REQUIRED_FIELD_MISSING');
  assert.equal(missingUrs.issues[0].field, 'uniqueRelationSetId');

  // 确认后再发布 → 200；同 key 重放 → replayed:true
  const published = assertEnvelopeSuccess(resolveMockRequest({
    method: 'POST',
    url: `/teaching/practices/${created.practiceId}/publish`,
    data: {},
    headers: { 'Idempotency-Key': 'k-pub-1' }
  }), 'publish');
  assert.equal(published.status, 'PUBLISHED');
  assert.equal(published.replayed, false);
  const replayed = assertEnvelopeSuccess(resolveMockRequest({
    method: 'POST',
    url: `/teaching/practices/${created.practiceId}/publish`,
    data: {},
    headers: { 'Idempotency-Key': 'k-pub-1' }
  }), 'publish replay');
  assert.equal(replayed.replayed, true);
  const alreadyPublished = resolveMockRequest({
    method: 'POST',
    url: `/teaching/practices/${created.practiceId}/publish`,
    data: {},
    headers: { 'Idempotency-Key': 'k-pub-2' }
  });
  const alreadyData = assertEnvelopeFailure(alreadyPublished, 409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED');
  assert.equal(alreadyData.reason, 'ALREADY_PUBLISHED');

  // 已发布练习不可再生成标准答案版本（先下架）
  const frozen = assertEnvelopeFailure(resolveMockRequest({
    method: 'POST',
    url: `/teaching/practices/${created.practiceId}/answer-versions`,
    data: { source: 'TEACHER_NEW' }
  }), 409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED');
  assert.equal(frozen.reason, 'PRACTICE_PUBLISHED_FROZEN');

  // 下架 / 归档
  const unpublished = assertEnvelopeSuccess(resolveMockRequest({
    method: 'POST', url: '/teaching/practices/3001/unpublish', data: {}
  }), 'unpublish');
  assert.equal(unpublished.status, 'UNPUBLISHED');
  assert.equal(unpublished.entryEnabled, false);
  assertEnvelopeFailure(resolveMockRequest({ method: 'POST', url: '/teaching/practices/3001/unpublish', data: {} }),
    409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED');
  const archived = assertEnvelopeSuccess(resolveMockRequest({
    method: 'POST', url: '/teaching/practices/3002/archive', data: {}
  }), 'archive');
  assert.equal(archived.status, 'ARCHIVED');
  const archivedFrozen = assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: '/teaching/practices/3002/answer-versions', data: { source: 'TEACHER_NEW' }
  }), 409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED');
  assert.equal(archivedFrozen.reason, 'PRACTICE_ARCHIVED');
  // 已发布练习须先下架才能归档（MUST_UNPUBLISH_FIRST）
  const mustUnpublish = assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: `/teaching/practices/${created.practiceId}/archive`, data: {}
  }), 409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED');
  assert.equal(mustUnpublish.reason, 'MUST_UNPUBLISH_FIRST');

  const missing = resolveMockRequest({ method: 'GET', url: '/teaching/practices/9999' });
  assertEnvelopeFailure(missing, 404, 'NOT_FOUND_TASK');
});

test('教学：作答提交（一次一道题/内容哈希幂等）、机器差异只列不判、教师复评双轨（UC-17/UC-18）', () => {
  resetTeachingMockState();
  const detail = assertEnvelopeSuccess(resolveMockRequest({ method: 'GET', url: '/teaching/practices/3001' }), 'detail');
  const standard = detail.standardAnswers[0];
  const itemId = detail.items[0].id;
  const copyText = detail.items[0].copyText;
  const p1 = standard.propositions[0];
  const p2 = standard.propositions[1];

  // 空答案 422；空关系未声明 422；空关系理由过短 422
  assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: '/teaching/practices/3001/submissions',
    data: { itemId, propositions: [], relations: [], declareNoRelation: false }
  }), 422, 'VALIDATION_REQUIRED_FIELD_MISSING');
  assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: '/teaching/practices/3001/submissions',
    data: { itemId, propositions: [{ propCode: 'p1', start: p1.start, end: p1.end, primaryTypeId: 1 }], relations: [] }
  }), 422, 'VALIDATION_EMPTY_RELATION_NOT_DECLARED');
  assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: '/teaching/practices/3001/submissions',
    data: { itemId, propositions: [{ propCode: 'p1', start: p1.start, end: p1.end, primaryTypeId: 1 }], relations: [], declareNoRelation: true, noRelationReason: '太短' }
  }), 422, 'VALIDATION_REASON_TOO_SHORT');
  // 命题文本须与临时副本切片一致（原句校验 BR-75）
  assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: '/teaching/practices/3001/submissions',
    data: { itemId, propositions: [{ propCode: 'p1', start: p1.start, end: p1.end, text: '改写后的命题', primaryTypeId: 1 }], relations: [], declareNoRelation: true, noRelationReason: '理由理由理由理由理由' }
  }), 422, 'VALIDATION_NOT_VERBATIM');
  // 命题类型缺失 422
  assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: '/teaching/practices/3001/submissions',
    data: { itemId, propositions: [{ propCode: 'p1', start: p1.start, end: p1.end }], relations: [], declareNoRelation: true, noRelationReason: '理由理由理由理由理由' }
  }), 422, 'VALIDATION_TYPE_MISSING');

  // 提交一份有差异的作答：命题类型不同 + 少标关系 → 机器只列差异，无对错/得分字段
  const answerPayload = {
    itemId,
    propositions: [
      { propCode: 'p1', start: p1.start, end: p1.end, primaryTypeId: 2 },
      { propCode: 'p2', start: p2.start, end: p2.end, primaryTypeId: 1 }
    ],
    relations: [],
    declareNoRelation: true,
    noRelationReason: '本次作答认为不存在可标注的论证关系'
  };
  const submitted = assertEnvelopeSuccess(resolveMockRequest({
    method: 'POST', url: '/teaching/practices/3001/submissions', data: answerPayload
  }), 'submit practice');
  assert.equal(submitted.practiceId, 3001);
  assert.equal(submitted.itemId, itemId);
  assert.equal(submitted.status, 'SUBMITTED');
  assert.equal(typeof submitted.id, 'number', 'id = comparisonId（submissionId）');
  assert.equal(submitted.id, submitted.comparisonId);
  assert.equal(submitted.reviewStatus, 'PENDING');
  assert.equal(submitted.replayed, false);
  assert.ok(submitted.machineDiff && Array.isArray(submitted.machineDiff.items));
  assert.equal(submitted.machineDiff.blocking, false, '差异只提示不阻断');
  assert.equal(submitted.machineDiff.judged, false, '机器不判定对错');
  const diffTypes = submitted.machineDiff.items.map(it => `${it.objectKind}:${it.diffType}`);
  assert.ok(diffTypes.includes('PROPOSITION:PROPOSITION_LABEL'), '应列出命题要素类型差异');
  assert.ok(diffTypes.includes('RELATION:MISSING'), '应列出缺少关系');
  submitted.machineDiff.items.forEach(it => {
    assert.equal(typeof it.id, 'number', '差异条目带 id（复评条目键来源）');
    assert.equal('correct' in it, false, '差异条目不得含 correct');
    assert.equal('isCorrect' in it, false, '差异条目不得含 isCorrect');
    assert.equal('score' in it, false, '差异条目不得含 score');
  });
  assert.ok(submitted.granularity && submitted.granularity.blocking === false, '差异度只提示不阻断');
  assert.equal(submitted.latestReview, null, '提交时尚未有教师复评');

  // 同内容重提 → replayed:true（按内容哈希幂等，不新增结果集）
  const replayed = assertEnvelopeSuccess(resolveMockRequest({
    method: 'POST', url: '/teaching/practices/3001/submissions', data: answerPayload
  }), 'submit replay');
  assert.equal(replayed.replayed, true);
  assert.equal(replayed.id, submitted.id);

  // 教师复评：载荷冻结 {verdict, score?, comment?, itemVerdicts}；旧 conclusion/items 不再接受
  const badVerdict = assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: '/teaching/submissions/4001/reviews', data: { conclusion: 'PARTIAL' }
  }), 422, 'VALIDATION_ACTION_NOT_ALLOWED');
  assert.equal(badVerdict.issues[0].field, 'verdict');
  const badItemVerdict = assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: '/teaching/submissions/4001/reviews',
    data: { verdict: 'PARTIAL', itemVerdicts: [{ itemKey: 'PROPOSITION:p1', verdict: 'ACCEPT' }] }
  }), 422, 'VALIDATION_ACTION_NOT_ALLOWED');
  assert.equal(badItemVerdict.issues[0].field, 'itemVerdicts[0].verdict');

  const review = assertEnvelopeSuccess(resolveMockRequest({
    method: 'POST', url: '/teaching/submissions/4001/reviews',
    data: {
      verdict: 'PARTIAL',
      score: 80,
      comment: '差异部分成立',
      itemVerdicts: [{ itemKey: 'PROPOSITION:p1', verdict: 'INCORRECT', knowledgePoint: 'GF' }]
    }
  }), 'review');
  assert.equal(review.submissionId, 4001);
  assert.equal(review.grade, 'PARTIAL', 'grade 即人工结论');
  assert.equal(review.score, 80);
  assert.equal(review.reviewStatus, 'REVIEWED');
  assert.equal(review.adjustments.itemVerdicts[0].itemKey, 'PROPOSITION:p1');
  assert.equal(review.adjustments.blocking, false);
  assert.ok(review.machineConclusion && review.machineConclusion.judged === false, '机器结论只列不判');

  const list = assertEnvelopeSuccess(resolveMockRequest({ method: 'GET', url: '/teaching/practices/3001/submissions' }), 'submissions');
  const reviewed = list.items.find(it => it.id === 4001);
  assert.equal(reviewed.reviewStatus, 'REVIEWED');
  assert.equal(reviewed.latestReview.grade, 'PARTIAL');
  assert.ok(Array.isArray(reviewed.machineDiff.items) && reviewed.machineDiff.items.length > 0,
    '复评后机器差异仍保留（双轨）');

  assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: '/teaching/submissions/999999/reviews', data: { verdict: 'CORRECT' }
  }), 404, 'NOT_FOUND_TASK');
});

test('教学：四维统计 + 典型错误 + 口径回显，导出仅 CSV/PDF，针对性练习草稿（UC-18）', () => {
  resetTeachingMockState();
  const stats = assertEnvelopeSuccess(resolveMockRequest({ method: 'GET', url: '/teaching/practices/3001/stats' }), 'stats');
  assert.equal(stats.practiceId, 3001);
  assert.equal(stats.classId, 101);
  assert.equal(stats.declaredConfig.bestAttemptOnly, true, '统计口径须显式回显（BR-80）');
  assert.equal(typeof stats.declaredConfig.weakThresholdPercent, 'number');
  const dims = stats.dimensions;
  assert.equal(dims.participation.denominatorSource, 'CLASS_ROSTER');
  assert.equal(typeof dims.participation.classStudentCount, 'number');
  assert.equal(typeof dims.participation.submittedStudentCount, 'number');
  assert.equal(typeof dims.participation.participationRate, 'number');
  assert.equal(dims.scoreDistribution.buckets.length, 5, '分数分布 5 个区间');
  assert.equal(typeof dims.scoreDistribution.reviewedCount, 'number');
  assert.ok(dims.itemAccuracy.length > 0);
  assert.equal(typeof dims.itemAccuracy[0].attempts, 'number');
  assert.ok(dims.knowledgePoints.length > 0);
  assert.ok(['WEAK', 'OK'].includes(dims.knowledgePoints[0].level));
  assert.ok(Array.isArray(stats.typicalErrors));
  assert.equal(stats.granularityHints.blocking, false, '差异度只提示不阻断');
  assert.equal(stats.granularityHints.thresholdPercent, 10);
  assert.equal(typeof stats.granularityHints.submittedCount, 'number');

  const csv = assertEnvelopeSuccess(resolveMockRequest({
    method: 'GET', url: '/teaching/practices/3001/stats/export', params: { format: 'CSV' }
  }), 'stats export');
  assert.equal(csv.format, 'CSV');
  assert.equal(typeof csv.content, 'string');
  assert.match(csv.content, /practiceId,3001/);
  assert.match(csv.content, /granularityBlocking,false/);

  const pdf = assertEnvelopeSuccess(resolveMockRequest({
    method: 'GET', url: '/teaching/practices/3001/stats/export', params: { format: 'PDF' }
  }), 'stats export pdf');
  assert.equal(pdf.format, 'PDF');
  assert.equal(pdf.contentType, 'application/pdf');

  assertEnvelopeFailure(resolveMockRequest({
    method: 'GET', url: '/teaching/practices/3001/stats/export', params: { format: 'XML' }
  }), 422, 'VALIDATION_UNSUPPORTED_FORMAT');

  // 针对性练习（薄弱知识点 → 新练习草稿）
  const missingTitle = assertEnvelopeFailure(resolveMockRequest({
    method: 'POST', url: '/teaching/practices/3001/targeted-practices', data: { sourceText: '原文' }
  }), 422, 'VALIDATION_REQUIRED_FIELD_MISSING');
  assert.equal(missingTitle.issues[0].field, 'title');
  const targeted = assertEnvelopeSuccess(resolveMockRequest({
    method: 'POST',
    url: '/teaching/practices/3001/targeted-practices',
    data: { title: '针对性练习：关系类型辨析', sourceText: '针对性练习的临时副本原文。' }
  }), 'targeted practice');
  assert.equal(targeted.status, 'DRAFT');
  assert.equal(targeted.sourcePracticeId, 3001);
  assert.equal(targeted.items.length, 1);
  assert.ok(Array.isArray(targeted.targetedKnowledgePointIds));
  assert.equal(targeted.classId, 101, '针对性练习与来源练习同班级');
});

/* ------------------------------------------------------------------ 未冻结字段的稳定性 */

test('未冻结字段只断言存在：blockingItems 与 granularityHint 运行时结构稳定', () => {
  assert.ok(Array.isArray(buildBlockingItems()));
  const hint = buildGranularityHint();
  assert.equal(hint.blocking, false);
  assert.equal(typeof hint.diffPercent, 'number');
  assert.equal(typeof hint.thresholdPercent, 'number');
  assert.equal(hint.exceeded, false);
  assert.equal(hint.hintCode, null);
});

test('traceId 一致性与幂等键长度上限校验', () => {
  const tooLong = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/proposition-versions/finalize`,
    data: { baseVersion: 0 },
    headers: { 'Idempotency-Key': 'k'.repeat(65) }
  });
  assertEnvelopeFailure(tooLong, 422, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED');

  const fromBody = resolveMockRequest({
    method: 'POST',
    url: `${PREFIX}/proposition-versions/finalize`,
    data: { baseVersion: 0, idempotencyKey: 'k'.repeat(64) },
    headers: {}
  });
  assertEnvelopeSuccess(fromBody, 'body idempotencyKey 64 字符可用');
  assert.equal(utf16Length('k'.repeat(64)), 64);
});
