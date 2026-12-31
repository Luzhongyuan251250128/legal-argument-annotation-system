/**
 * 关系裁定 store 单测（P3 T11/T12；`stores/relationAdjudication.js`）
 *
 * 锁定：
 * - 关系条目动作集与 `AUTO_PASS` 不带 reason（BE-Q3）；
 * - 阻断项 `kind`/`targetKey`/`relationIds` 与清零动作 `RESOLVE_RELABEL`/`REJECT`（`valueJson` 结构）；
 * - 空关系声明 `declareNoRelation` + 理由去空白 ≥10（BR-56）；
 * - 草稿/提交 payload（`baseVersion`、`declareNoRelation`/`noRelationReason`、`items`）与幂等键透传；
 * - `workspace.draft` 回填与 `layoutVersion` 首存/续存（乐观锁）；
 * - 唯一命题集修订入参校验（五 kind + changeReason≥10 + baseRevisionNo）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createRelationAdjudicationStore,
  collectRelationTargetKeys,
  collectBlockingItems,
  isBlockingCleared,
  pendingBlockers,
  buildResolveRelabelValue,
  validateEmptyDeclaration,
  validateRevisionInput,
  RELATION_ADJUDICATION_ACTIONS,
  CLEARING_ACTIONS,
  REVISION_KINDS,
  EXPERT_REFERRAL_OPS,
  NO_RELATION_REASON_MIN
} from '../stores/relationAdjudication.js';
import { buildRelationWorkspaceDTO, buildDraftSaveVO, buildRelationAdjudicationResultVO, buildWorkbenchDiagramVO, buildRevisionResultVO, buildExpertReferralVO } from '../api/mock/adjudication.js';

function makeApi(overrides = {}) {
  const calls = [];
  return {
    calls,
    async getRelationWorkspace(taskId, documentId) {
      calls.push({ m: 'workspace', taskId, documentId });
      return buildRelationWorkspaceDTO(overrides.workspace || {});
    },
    async saveRelationDraft(taskId, documentId, payload) {
      calls.push({ m: 'draft', taskId, documentId, payload });
      return buildDraftSaveVO({ version: Number(payload.baseVersion) + 1, docStatus: 'RELATION_ADJUDICATING' });
    },
    async submitRelationAdjudication(taskId, documentId, payload, key) {
      calls.push({ m: 'submit', taskId, documentId, payload, key });
      return buildRelationAdjudicationResultVO({ replayed: overrides.replayed === true });
    },
    async reviseUniquePropositionSet(taskId, documentId, payload) {
      calls.push({ m: 'revise', taskId, documentId, payload });
      return buildRevisionResultVO();
    },
    async saveRelationAdjudicationDiagram(taskId, documentId, payload) {
      calls.push({ m: 'diagram', taskId, documentId, payload });
      return buildWorkbenchDiagramVO({ layoutVersion: payload.layoutVersion ? payload.layoutVersion + 1 : 1 });
    },
    async submitExpertReferral(taskId, documentId, payload) {
      calls.push({ m: 'referral', taskId, documentId, payload });
      return buildExpertReferralVO({ status: payload.op === 'BACKFILL' ? 'RESOLVED' : (payload.op === 'WITHDRAW' ? 'WITHDRAWN' : 'PENDING') });
    }
  };
}

test('常量：关系动作集 / 清零动作 / 修订 kind 五值 / 专家 op / 理由最小字数', () => {
  assert.deepEqual(RELATION_ADJUDICATION_ACTIONS, ['ADOPT', 'RELABEL', 'REJECT', 'AUTO_PASS']);
  assert.deepEqual(CLEARING_ACTIONS, ['RESOLVE_RELABEL', 'REJECT']);
  assert.deepEqual(REVISION_KINDS, ['ADD', 'REMOVE', 'MERGE', 'UPDATE_BOUNDARY', 'RELABEL_TYPE']);
  assert.deepEqual(EXPERT_REFERRAL_OPS, ['CREATE', 'BACKFILL', 'WITHDRAW']);
  assert.equal(NO_RELATION_REASON_MIN, 10);
});

test('collectRelationTargetKeys：按 relCode 去重升序；collectBlockingItems 只取对象项', () => {
  const columns = [
    { relations: [{ relCode: 'r2' }, { relCode: 'r1' }] },
    { relations: [{ relCode: 'r1' }, { relCode: 'r10' }] }
  ];
  assert.deepEqual(collectRelationTargetKeys(columns), ['r1', 'r2', 'r10']);
  assert.deepEqual(collectRelationTargetKeys(null), []);

  const ws = buildRelationWorkspaceDTO();
  assert.equal(collectBlockingItems(ws).length, 1);
  assert.equal(collectBlockingItems(ws)[0].kind, 'PENDING_RELABEL');
  assert.deepEqual(collectBlockingItems(ws)[0].relationIds, [31]);
  assert.deepEqual(collectBlockingItems(null), []);
});

test('isBlockingCleared / pendingBlockers：RESOLVE_RELABEL 或 REJECT 指向同一 targetKey 即清零', () => {
  const items = {
    r1: { itemType: 'RELATION', targetKey: 'r1', action: 'REJECT', reason: '端点不成立的理由说明文字' }
  };
  assert.equal(isBlockingCleared(items, 'r1'), true);
  assert.equal(isBlockingCleared({ r1: { targetKey: 'r1', action: 'ADOPT' } }, 'r1'), false);
  assert.equal(isBlockingCleared({}, 'r1'), false);

  const blocking = [{ kind: 'PENDING_RELABEL', targetKey: 'r1', relationIds: [31], reason: '待重标' }];
  assert.equal(pendingBlockers(blocking, {}).length, 1);
  assert.equal(pendingBlockers(blocking, items).length, 0);
  // RESOLVE_RELABEL 也视为清零
  const resolved = { r1: { targetKey: 'r1', action: 'RESOLVE_RELABEL', valueJson: {}, reason: '重绑端点的理由说明文字' } };
  assert.equal(pendingBlockers(blocking, resolved).length, 0);
});

test('buildResolveRelabelValue：valueJson={relationId,typeCode,endpoints[]}（命题 + 嵌套关系端点）', () => {
  const value = buildResolveRelabelValue({
    relationId: 31,
    typeCode: 'a',
    uniquePropositionIds: [201, 0, 'x', 202],
    childTargetKeys: [' r1 ', '']
  });
  assert.equal(value.relationId, 31);
  assert.equal(value.typeCode, 'A');
  assert.deepEqual(value.endpoints, [
    { kind: 'PROPOSITION', uniquePropositionId: 201 },
    { kind: 'PROPOSITION', uniquePropositionId: 202 },
    { kind: 'RELATION', childTargetKey: 'r1' }
  ]);
  const empty = buildResolveRelabelValue({});
  assert.equal(empty.relationId, null);
  assert.deepEqual(empty.endpoints, []);
});

test('validateEmptyDeclaration：declareNoRelation 且理由去空白 <10 字返回校验项，否则 null', () => {
  assert.equal(validateEmptyDeclaration(false, ''), null);
  assert.equal(validateEmptyDeclaration(true, '').bizCode, 'VALIDATION_REASON_TOO_SHORT');
  assert.equal(validateEmptyDeclaration(true, '  太短  ').actualLength, 2);
  assert.equal(validateEmptyDeclaration(true, '本文书不存在需要标注的关系'), null);
});

test('validateRevisionInput：五 kind + changeReason≥10 + baseRevisionNo + payload 必填项', () => {
  assert.deepEqual(validateRevisionInput({
    kind: 'UPDATE_BOUNDARY',
    baseRevisionNo: 1,
    changeReason: '命题边界与原文不一致需修订',
    payload: { uniquePropositionId: 102, changes: { start: 120, end: 186 } }
  }), []);

  const badKind = validateRevisionInput({ kind: 'NOPE', baseRevisionNo: 1, changeReason: '理由理由理由理由理由', payload: { uniquePropositionId: 1 } });
  assert.equal(badKind[0].bizCode, 'VALIDATION_ACTION_NOT_ALLOWED');
  assert.equal(badKind[0].field, 'kind');

  const shortReason = validateRevisionInput({ kind: 'REMOVE', baseRevisionNo: 1, changeReason: '太短', payload: { uniquePropositionId: 1 } });
  assert.equal(shortReason[0].field, 'changeReason');

  const noRevision = validateRevisionInput({ kind: 'REMOVE', changeReason: '理由理由理由理由理由', payload: { uniquePropositionId: 1 } });
  assert.equal(noRevision[0].field, 'baseRevisionNo');

  const mergeMissing = validateRevisionInput({ kind: 'MERGE', baseRevisionNo: 1, changeReason: '理由理由理由理由理由', payload: { uniquePropositionIds: [1] } });
  assert.equal(mergeMissing[0].field, 'payload.uniquePropositionIds');

  const addMissing = validateRevisionInput({ kind: 'ADD', baseRevisionNo: 1, changeReason: '理由理由理由理由理由', payload: { changes: {} } });
  assert.equal(addMissing[0].field, 'payload.newProposition');
});

test('store：加载 workspace 并回填草稿（items / 声明 / 布局版本）', async () => {
  const store = createRelationAdjudicationStore();
  await store.load(makeApi(), 1, 2);
  assert.equal(store.state.editable, true);
  assert.equal(store.state.draftVersion, 1);
  assert.equal(store.state.docVersion, 5);
  assert.equal(store.state.layoutVersion, 0, 'workspace 未下发布局时 layoutVersion 归零（首存不传）');
  assert.deepEqual(store.targetKeys(), ['r1']);
  assert.equal(store.blockingItems().length, 1);

  const store2 = createRelationAdjudicationStore();
  await store2.load(makeApi({
    workspace: {
      draftVersion: 3,
      draft: {
        version: 3,
        items: [{ itemType: 'RELATION', targetKey: 'r1', action: 'ADOPT', reason: null }],
        declareNoRelation: true,
        noRelationReason: '本文书不存在需要标注的关系',
        layout: { layoutJson: { nodes: [], edges: [] }, layoutVersion: 2 }
      }
    }
  }), 1, 2);
  assert.equal(store2.state.draftVersion, 3);
  assert.equal(store2.state.items.r1.action, 'ADOPT');
  assert.equal(store2.state.declareNoRelation, true);
  assert.equal(store2.state.layoutVersion, 2);
});

test('store：AUTO_PASS 不允许携带 reason（setDecision 强制清空）', () => {
  const store = createRelationAdjudicationStore();
  const item = store.setDecision('r1', { action: 'AUTO_PASS', reason: '不该带理由' });
  assert.equal(item.action, 'AUTO_PASS');
  assert.equal(item.reason, null);
  assert.equal(item.adoptedVersionId, null);

  const relabel = store.setDecision('r1', { action: 'RELABEL', reason: '改类型理由十个字以上', valueJson: { a: 1 } });
  assert.equal(relabel.reason, '改类型理由十个字以上');
  assert.deepEqual(relabel.valueJson, { a: 1 });
});

test('store：草稿 payload 与提交（Idempotency-Key 透传、replayed 展示）', async () => {
  const api = makeApi({ replayed: true });
  const store = createRelationAdjudicationStore();
  await store.load(api, 1, 2);
  store.setDecision('r1', { action: 'REJECT', reason: '该关系端点不成立的说明文字' });

  const draftPayload = store.draftPayload();
  assert.equal(draftPayload.baseVersion, 1);
  assert.equal(draftPayload.expectedDocVersion, 5);
  assert.equal(draftPayload.declareNoRelation, false);
  assert.equal(draftPayload.items.length, 1);
  assert.equal(draftPayload.items[0].itemType, 'RELATION');
  assert.equal(draftPayload.items[0].targetKey, 'r1');
  assert.equal('noRelationReason' in draftPayload, false, '未声明空关系时不带 noRelationReason');

  const saved = await store.saveDraft(api);
  assert.equal(saved.status, 'DRAFT');
  assert.equal(store.state.draftVersion, 2, '草稿保存后 baseVersion 取返回 version');

  store.setDeclaration(true, '  本文书不存在需要标注的关系  ');
  const withDecl = store.draftPayload();
  assert.equal(withDecl.declareNoRelation, true);
  assert.equal(withDecl.noRelationReason, '本文书不存在需要标注的关系');

  const res = await store.submit(api, 'K7');
  assert.equal(res.replayed, true);
  assert.equal(res.docStatus, 'ADJUDICATED');
  const submitCall = api.calls.filter(c => c.m === 'submit').pop();
  assert.equal(submitCall.key, 'K7');
  assert.equal(submitCall.payload.baseVersion, 2);
  assert.equal(store.state.docVersion, 6);
});

test('store：validateDecisions 汇总未选择动作、阻断未清零与理由过短', async () => {
  const store = createRelationAdjudicationStore();
  await store.load(makeApi(), 1, 2);
  // 未选择动作 + 阻断项未清零
  const before = store.validateDecisions();
  assert.ok(before.blocking.some(b => b.bizCode === 'VALIDATION_ITEMS_INCOMPLETE' && b.itemKey === 'r1'));
  assert.ok(before.blocking.some(b => b.bizCode === 'CONFLICT_PENDING_ITEMS' && b.kind === 'PENDING_RELABEL'));

  store.setDecision('r1', { action: 'RELABEL', reason: '太短' });
  const middle = store.validateDecisions();
  assert.equal(middle.warnings.length, 1);
  assert.equal(middle.warnings[0].field, 'reason');
  assert.equal(middle.warnings[0].actualLength, 2);
  assert.ok(middle.blocking.some(b => b.bizCode === 'CONFLICT_PENDING_ITEMS'));

  store.setDecision('r1', { action: 'RESOLVE_RELABEL', valueJson: { relationId: 31, typeCode: 'S', endpoints: [] }, reason: '重绑端点的理由说明文字' });
  const after = store.validateDecisions();
  assert.deepEqual(after.blocking, []);
  assert.deepEqual(after.warnings, []);
});

test('store：修订唯一命题集、工作台布局（layoutVersion 首存不传/续存携带）与专家裁决', async () => {
  const api = makeApi();
  const store = createRelationAdjudicationStore();
  await store.load(api, 1, 2);

  const revision = await store.revisePropositionSet(api, {
    baseVersion: 1,
    baseRevisionNo: 1,
    kind: 'UPDATE_BOUNDARY',
    payload: { uniquePropositionId: 102, changes: { start: 120, end: 186 } },
    changeReason: '命题边界与原文不一致需修订'
  });
  assert.equal(revision.revisionNo, 2);
  assert.equal(revision.pending.PENDING_RELABEL, 1);
  const reviseCall = api.calls.filter(c => c.m === 'revise').pop();
  assert.equal(reviseCall.payload.expectedDocVersion, 5, '自动带 expectedDocVersion');
  assert.equal(store.state.revision.revisionNo, 2);

  store.syncLayout({ nodes: [{ key: 'p1', x: 1, y: 2 }], edges: [], canvasW: 1000, canvasH: 720, zoom: 1 });
  assert.equal(store.state.layoutDirty, true);
  const first = await store.saveDiagram(api);
  assert.equal(first.layoutVersion, 1);
  assert.equal(store.state.layoutVersion, 1);
  assert.equal('layoutVersion' in api.calls.filter(c => c.m === 'diagram')[0].payload, false, '首存不传 layoutVersion');
  await store.saveDiagram(api);
  assert.equal(api.calls.filter(c => c.m === 'diagram')[1].payload.layoutVersion, 1, '续存携带 layoutVersion 乐观锁');

  const referral = await store.expertReferral(api, { op: 'CREATE', targetKey: 'r1', disputePoint: '争议', question: '问题' });
  assert.equal(referral.status, 'PENDING');
  assert.equal(store.state.referral.status, 'PENDING');
});
