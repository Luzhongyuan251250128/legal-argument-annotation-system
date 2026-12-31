/**
 * stores/* 单测（P2 T7/T8/T9/T10/T13）：auth / notify / task / annotation / adjudication
 *
 * 用注入的 fake api 离线验证 payload 形状、乐观锁版本流转、错误透传与入口分流，
 * 不连后端、不依赖 Vue（Node 下 `reactiveState` 退化为普通对象）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { createAuthStore, normalizeUser, roleLabel } from '../stores/auth.js';
import { createNotifyStore } from '../stores/notify.js';
import { createTaskStore, resolveDocumentEntry, docStateText, hasRole, DOC_STATES, TASK_STATUSES } from '../stores/task.js';
import {
  createAnnotationStore, validatePropositions, validateRelationRefs, validateEmptyRelationDeclaration
} from '../stores/annotation.js';
import { createAdjudicationStore, collectTargetKeys, PROPOSITION_ACTIONS } from '../stores/adjudication.js';
import { buildPropositionVersionDTO, samplePropositions } from '../api/mock/proposition.js';
import { buildPropositionWorkspaceDTO } from '../api/mock/adjudication.js';

/* ------------------------------------------------------------------ auth */

test('auth：/auth/me 字段规范化，canExport 缺失按 false（账号级口径）', () => {
  const auth = createAuthStore();
  auth.setUser({ id: 5, username: 'creator1', displayName: '创建者', roles: ['creator'], teachingRole: 'teacher' });
  assert.equal(auth.canExport(), false, 'canExport 缺失按 false（以服务端 403 为准）');
  assert.equal(auth.canCreateTask(), true);
  assert.equal(auth.isAdmin(), false);
  assert.equal(auth.roleLabel(), '任务创建者');

  auth.setUser({ id: 6, username: 'a', roles: ['admin'], canExport: true });
  assert.equal(auth.canExport(), true);
  assert.equal(auth.canManageUsers(), true);
  assert.equal(auth.roleLabel(), '系统管理员');

  auth.clear();
  assert.deepEqual(auth.roles(), []);
  assert.equal(auth.canExport(), false);
});

test('auth：normalizeUser / roleLabel 与旧页文案一致', () => {
  const u = normalizeUser({ username: 'x', roles: ['creator', 'annotator', 'adjudicator'] });
  assert.equal(u.displayName, 'x');
  assert.equal(u.canExport, false);
  assert.equal(roleLabel(['creator', 'annotator', 'adjudicator']), '全部角色');
  assert.equal(roleLabel([]), '无权限');
  assert.equal(roleLabel(['admin', 'annotator']), '系统管理员 / 标注者');
});

/* ---------------------------------------------------------------- notify */

test('notify：显示/自动关闭/手动关闭（计时器可注入）', () => {
  const timers = [];
  const store = createNotifyStore({
    duration: 100,
    timers: {
      setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
      clearTimeout: () => {}
    }
  });
  store.notify('已保存');
  assert.equal(store.state.visible, true);
  assert.equal(store.state.message, '已保存');
  assert.equal(store.state.seq, 1);
  assert.equal(timers[0].ms, 100);
  timers[0].fn();
  assert.equal(store.state.visible, false);
  store.notify('再来一条', { kind: 'error' });
  assert.equal(store.state.kind, 'error');
  store.dismiss();
  assert.equal(store.state.visible, false);
});

/* ------------------------------------------------------------------ task */

test('task：文书 11 态 / 任务 9 态常量与文案', () => {
  assert.equal(DOC_STATES.length, 11);
  assert.equal(TASK_STATUSES.length, 9);
  assert.equal(docStateText('PROPOSITION_ANNOTATING').label, '命题标注中');
  assert.equal(docStateText('ADJUDICATED').cls, 'green');
  assert.equal(docStateText('UNKNOWN_STATE').label, 'UNKNOWN_STATE');
  assert.equal(hasRole(['annotator'], 'ANNOTATOR'), true);
  assert.equal(hasRole(['ADJUDICATOR'], 'ANNOTATOR'), false);
});

test('task：resolveDocumentEntry 按 docState + myRoles 分流（不判定裁定结果）', () => {
  assert.equal(resolveDocumentEntry({ docState: 'PROPOSITION_ANNOTATING', myRoles: ['ANNOTATOR'] }).view, 'prop-annotate');
  assert.equal(resolveDocumentEntry({ docState: 'PENDING_ANNOTATION', myRoles: ['ADJUDICATOR'] }).disabled, true);
  assert.equal(resolveDocumentEntry({ docState: 'PENDING_PROPOSITION_ADJUDICATION', myRoles: ['ADJUDICATOR'] }).view, 'prop-adjudicate');
  assert.equal(resolveDocumentEntry({ docState: 'PROP_ADJ_SUSPENDED', myRoles: ['ADJUDICATOR'] }).view, 'prop-adjudicate');
  assert.equal(resolveDocumentEntry({ docState: 'RELATION_ANNOTATING', myRoles: ['ANNOTATOR'] }).view, 'rel-annotate');
  // P3 T11：关系裁定工作台已提供入口（PENDING_RELATION_ADJUDICATION / RELATION_ADJUDICATING）
  const relationAdj = resolveDocumentEntry({ docState: 'PENDING_RELATION_ADJUDICATION', myRoles: ['ADJUDICATOR'] });
  assert.equal(relationAdj.view, 'rel-adjudicate');
  assert.equal(relationAdj.disabled, false);
  assert.equal(resolveDocumentEntry({ docState: 'RELATION_ADJUDICATING', myRoles: ['ADJUDICATOR'] }).view, 'rel-adjudicate');
  // 标注者在关系裁定阶段只读等待（不判定裁定结果）
  const annotatorWait = resolveDocumentEntry({ docState: 'RELATION_ADJUDICATING', myRoles: ['ANNOTATOR'] });
  assert.equal(annotatorWait.view, null);
  assert.equal(annotatorWait.disabled, true);
  assert.match(annotatorWait.reason, /关系裁定由裁定人进行/);
  // 无角色成员等待
  assert.equal(resolveDocumentEntry({ docState: 'PENDING_RELATION_ADJUDICATION', myRoles: [] }).view, null);
  assert.equal(resolveDocumentEntry({ docState: 'ADJUDICATED', myRoles: ['ANNOTATOR'] }).view, 'result');
  assert.equal(resolveDocumentEntry({ docState: 'TERMINATED', myRoles: ['ANNOTATOR'] }).disabled, true);
  assert.equal(resolveDocumentEntry({}).view, null);
});

test('task：loadMyTasks 只保留 myRoles.length>0 的文书（服务端已过滤，前端按返回渲染）', async () => {
  const store = createTaskStore();
  const api = {
    listMyTasks: async () => ({
      items: [{
        id: 7, name: '任务一', status: 'ANNOTATING',
        taskDocuments: [
          { taskDocumentId: 71, documentId: 11, docState: 'PROPOSITION_ANNOTATING', myRoles: ['ANNOTATOR'] },
          { taskDocumentId: 72, documentId: 12, docState: 'PROPOSITION_ANNOTATING', myRoles: [] }
        ]
      }]
    }),
    getTaskDocument: async () => ({ taskDocumentId: 71, documentId: 11, myRoles: ['ANNOTATOR'] })
  };
  await store.loadMyTasks(api);
  assert.equal(store.state.myTasks.length, 1);
  const detail = await store.loadDocument(api, 7, 11);
  assert.deepEqual(detail.myRoles, ['ANNOTATOR']);
  assert.deepEqual(store.findDocument(71).taskDocument.documentId, 11);
});

/* ------------------------------------------------------------ annotation */

test('annotation：applyVersion 映射 PropositionVersionDTO（baseVersion 取乐观锁字段，versionNo 仅展示）', () => {
  const store = createAnnotationStore();
  store.applyVersion(buildPropositionVersionDTO({
    stage: 'RELATION',
    versionNo: 3,
    baseVersion: 7,
    status: 'DRAFT',
    relations: [{ relCode: 'r1', typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }] }],
    layout: { layoutJson: { nodes: [{ key: 'p1', x: 10, y: 10 }], edges: [], zoom: 2 }, layoutVersion: 4, diagramHash: 'abc' }
  }));
  assert.equal(store.state.stage, 'RELATION');
  assert.equal(store.state.baseVersion, 7, '乐观锁取 baseVersion，不取 versionNo');
  assert.equal(store.state.version.versionNo, 3, 'versionNo 保留在 version 中供展示');
  assert.equal(store.state.relations.length, 1);
  assert.equal(store.state.layoutVersion, 4);
  assert.equal(store.state.layoutJson.zoom, 2);
  assert.equal(store.state.diagramHash, 'abc');
  assert.equal(store.state.dirty, false);

  // DTO 缺失 baseVersion 时降级为 0（不猜测 versionNo）
  store.applyVersion({ versionNo: 9 });
  assert.equal(store.state.baseVersion, 0);
});

test('annotation：命题草稿 payload 与定版（baseVersion 随每次写入递增，versionNo 不变）', async () => {
  const store = createAnnotationStore();
  store.setContext(7, 11);
  store.applyVersion(buildPropositionVersionDTO({ versionNo: 1, baseVersion: 1 }));
  store.state.docVersion = 5;
  store.addProposition({ text: '新增命题', start: 10, end: 14, primaryTypeId: 3 });

  const calls = [];
  const api = {
    savePropositionVersionCurrent: async (taskId, documentId, payload) => {
      calls.push({ op: 'save', taskId, documentId, payload });
      // 与真实服务端一致：业务版本号 versionNo 不变，乐观锁 baseVersion 递增
      return buildPropositionVersionDTO({ versionNo: 1, baseVersion: payload.baseVersion + 1 });
    },
    finalizePropositionVersion: async (taskId, documentId, payload, key) => {
      calls.push({ op: 'finalize', taskId, documentId, payload, key });
      return buildPropositionVersionDTO({ status: 'FROZEN', versionNo: 1, baseVersion: payload.baseVersion + 1 });
    }
  };

  await store.saveProposition(api);
  assert.equal(calls[0].op, 'save');
  assert.equal(calls[0].payload.baseVersion, 1);
  assert.equal(calls[0].payload.expectedDocVersion, 5);
  assert.equal(calls[0].payload.propositions.length, 3);
  assert.deepEqual(Object.keys(calls[0].payload.propositions[1]).sort(),
    ['end', 'primaryTypeId', 'propCode', 'secondaryTypeId', 'start', 'text']);
  assert.equal(calls[0].payload.propositions[1].secondaryTypeId, undefined, 'null 类型以 undefined 表示（JSON 序列化时省略）');
  assert.equal(calls[0].payload.propositions[0].primaryTypeId, 3, '已有类型随 payload 回传');
  assert.equal(store.state.baseVersion, 2, '保存成功后 baseVersion 取返回 DTO 的 baseVersion');

  // 二次保存必须带递增后的 baseVersion（若误取 versionNo=1 会被服务端 409 CONFLICT_VERSION_STALE）
  await store.saveProposition(api);
  assert.equal(calls[1].payload.baseVersion, 2, '二次保存使用最新 baseVersion，而不是 versionNo');
  assert.equal(store.state.baseVersion, 3);
  assert.equal(store.state.version.versionNo, 1, 'versionNo 不随草稿保存变化');

  await store.finalizeProposition(api, 'KEY-1');
  assert.equal(calls[2].key, 'KEY-1');
  assert.equal(calls[2].payload.baseVersion, 3);
  assert.equal(store.state.version.status, 'FROZEN');
  assert.equal(store.state.baseVersion, 4);
  assert.equal(store.state.version.versionNo, 1);
  assert.equal(store.state.submitting, false);
});

test('annotation：loadProposition/loadRelation 取 DTO 的 baseVersion，关系 DTO 的 propositions 作为端点候选', async () => {
  const store = createAnnotationStore();
  const propDto = buildPropositionVersionDTO({ stage: 'PROPOSITION', versionNo: 1, baseVersion: 2 });
  const relDto = buildPropositionVersionDTO({
    stage: 'RELATION',
    versionNo: 1,
    baseVersion: 5,
    relations: [{
      relCode: 'r1', typeCode: 'S',
      endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }]
    }]
  });
  const api = {
    getPropositionVersionCurrent: async () => propDto,
    getRelationVersionCurrent: async () => relDto
  };

  await store.loadProposition(api, 7, 11);
  assert.equal(store.state.stage, 'PROPOSITION');
  assert.equal(store.state.baseVersion, 2);
  assert.equal(store.state.propositions.length, 2);

  await store.loadRelation(api, 7, 11);
  assert.equal(store.state.stage, 'RELATION');
  assert.equal(store.state.baseVersion, 5);
  assert.equal(store.state.propositions.length, 2, '关系 DTO 的 propositions 为端点候选（ref=propCode）');
  assert.equal(store.state.relations.length, 1);
  assert.equal(store.relationPayload().baseVersion, 5);
});

test('annotation：删除命题级联删除引用它的关系（含嵌套），关系 key 缺省 r{n}', () => {
  const store = createAnnotationStore();
  store.applyVersion(buildPropositionVersionDTO());
  store.addRelation({ typeCode: 'J', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }] });
  store.addRelation({ typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', ref: 'p2' }, { kind: 'RELATION', ref: 'r1' }] });
  assert.equal(store.state.relations.length, 2);
  store.removeProposition('p1');
  assert.equal(store.state.relations.length, 0, '删除 p1 后 r1 与其嵌套父关系 r2 一并移除');
  assert.equal(store.removeProposition('不存在'), false);
});

test('annotation：关系提交（空关系声明 + Idempotency-Key）与失败透传', async () => {
  const store = createAnnotationStore();
  store.setContext(7, 11);
  store.state.baseVersion = 2;
  store.setDeclaration(true, '   本文书不存在需要标注的关系   ');
  const calls = [];
  const api = {
    submitRelationVersion: async (taskId, documentId, payload, key) => {
      calls.push({ taskId, documentId, payload, key });
      return { annotationVersionId: 9, versionNo: 3, status: 'SUBMITTED', relationCount: 0, docStatus: 'PENDING_RELATION_ADJUDICATION', docVersion: 8 };
    }
  };
  const res = await store.submitRelation(api, 'KEY-REL');
  assert.equal(calls[0].key, 'KEY-REL');
  assert.equal(calls[0].payload.baseVersion, 2);
  assert.equal(calls[0].payload.declareNoRelation, true);
  assert.equal(calls[0].payload.noRelationReason, '   本文书不存在需要标注的关系   ');
  assert.equal(res.docStatus, 'PENDING_RELATION_ADJUDICATION');
  assert.equal(store.state.docVersion, 8);
  assert.equal(store.state.submitting, false);

  const failing = {
    submitRelationVersion: async () => {
      const err = new Error('仍有阻断');
      err.status = 409;
      err.bizCode = 'CONFLICT_VERSION_STALE';
      throw err;
    }
  };
  await assert.rejects(() => store.submitRelation(failing, 'K'), /仍有阻断/);
  assert.equal(store.state.error.bizCode, 'CONFLICT_VERSION_STALE');
  assert.equal(store.state.submitting, false);
});

test('annotation：布局保存走 layoutVersion 乐观锁（首次不传，后续携带）', async () => {
  const store = createAnnotationStore();
  store.setContext(7, 11);
  store.applyVersion(buildPropositionVersionDTO());
  store.syncLayout(null, 1.5);
  const payloads = [];
  const api = {
    saveAnnotationDiagram: async (taskId, documentId, payload) => {
      payloads.push(payload);
      return { layoutJson: payload.layoutJson, layoutVersion: 1, diagramHash: 'h', savedAt: 'T' };
    }
  };
  await store.saveLayout(api);
  assert.equal(payloads[0].layoutVersion, undefined, '首次保存不传 layoutVersion');
  assert.equal(payloads[0].layoutJson.zoom, 1.5);
  assert.equal(store.state.layoutVersion, 1);
  await store.saveLayout(api);
  assert.equal(payloads[1].layoutVersion, 1, '后续保存携带当前 layoutVersion');
});

test('annotation：本地命题预检（越界/重叠/非原文逐字，与 422 bizCode 同名）', () => {
  const sourceText = '张三以非法占有为目的，秘密窃取他人财物。';
  const issues = validatePropositions([
    { propCode: 'p1', text: '张三以非法占有为目的', start: 0, end: 10 },
    { propCode: 'p2', text: '重叠', start: 5, end: 12 },
    { propCode: 'p3', text: '不匹配', start: 12, end: 14 }
  ], { sourceText });
  const codes = issues.map(i => i.bizCode);
  assert.ok(codes.includes('VALIDATION_OVERLAP'));
  assert.ok(codes.includes('VALIDATION_NOT_VERBATIM'));

  const out = validatePropositions([{ propCode: 'p1', text: 'x', start: 0, end: 999 }], { sourceText });
  assert.deepEqual(out.map(i => i.bizCode), ['VALIDATION_OUT_OF_RANGE']);

  // 越出裁判理由区间（含端点边界：end = reasonEnd + 1 拒绝、end = reasonEnd 合法）
  const reasonOk = validatePropositions([{ propCode: 'p1', text: '张三以非法占有为目的', start: 0, end: 10 }],
    { sourceText, reasonStart: 0, reasonEnd: 10 });
  assert.deepEqual(reasonOk, []);
  const reasonBad = validatePropositions([{ propCode: 'p1', text: '张三以非法占有为目的，', start: 0, end: 11 }],
    { sourceText, reasonStart: 0, reasonEnd: 10 });
  assert.deepEqual(reasonBad.map(i => i.bizCode), ['VALIDATION_OUT_OF_RANGE']);
});

test('annotation：关系端点引用预检与空关系声明校验', () => {
  const props = [{ propCode: 'p1' }, { propCode: 'p2' }];
  assert.deepEqual(validateRelationRefs([
    { relCode: 'r1', typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }] }
  ], props), []);
  assert.deepEqual(validateRelationRefs([
    { relCode: 'r1', typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p9' }] }
  ], props).map(i => i.bizCode), ['VALIDATION_ENDPOINT_INVALID']);
  assert.deepEqual(validateRelationRefs([{ relCode: 'r1', typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }] }], props)
    .map(i => i.bizCode), ['VALIDATION_ARITY_INVALID']);

  assert.equal(validateEmptyRelationDeclaration([], false, '').bizCode, 'VALIDATION_EMPTY_RELATION_NOT_DECLARED');
  assert.equal(validateEmptyRelationDeclaration([], true, '太短').bizCode, 'VALIDATION_EMPTY_RELATION_NOT_DECLARED');
  assert.equal(validateEmptyRelationDeclaration([], true, '理由理由理由理由理由'), null, '声明有效时通过');
  assert.equal(validateEmptyRelationDeclaration([{ relCode: 'r1' }], false, ''), null, '有关系时不要求声明');
});

/* ----------------------------------------------------------- adjudication */

test('adjudication：workspace 加载、逐条显式选择、草稿/提交 payload 与 replayed', async () => {
  const store = createAdjudicationStore();
  const ws = buildPropositionWorkspaceDTO({ draftVersion: 2, docVersion: 4, editable: true });
  const calls = [];
  const api = {
    getPropositionWorkspace: async () => ws,
    savePropositionDraft: async (taskId, documentId, payload) => {
      calls.push({ op: 'draft', payload });
      return { adjudicationId: 501, status: 'DRAFT', version: payload.baseVersion + 1, docStatus: 'PROPOSITION_ADJUDICATING', docVersion: 5, savedItems: payload.items.length, savedAt: 'T' };
    },
    submitPropositionAdjudication: async (taskId, documentId, payload, key) => {
      calls.push({ op: 'submit', payload, key });
      return {
        ok: true, taskId: 1, taskDocumentId: 101, adjudicationId: 501, uniquePropositionSetId: 701, revisionNo: 1,
        propositionCount: 2, mappingCount: 2, mappingPendingCount: 0, docStatus: 'RELATION_ANNOTATING',
        taskStatus: 'RELATION_ANNOTATING', docVersion: 6, replayed: true, adjudicatedAt: 'T'
      };
    }
  };

  await store.load(api, 1, 101);
  assert.equal(store.state.draftVersion, 2);
  assert.equal(store.state.editable, true);
  assert.deepEqual(store.targetKeys(), collectTargetKeys(ws.columns));
  assert.deepEqual(store.targetKeys(), ['p1', 'p2']);

  // 不自动预选：未选择时本地预检给出 VALIDATION_ITEMS_INCOMPLETE 定位
  assert.equal(store.buildItems().length, 0);
  assert.deepEqual(store.validateDecisions().blocking.map(b => b.itemKey), ['p1', 'p2']);

  store.setDecision('p1', { action: 'ADOPT', adoptedVersionId: 9001 });
  store.setDecision('p2', { action: 'REJECT', reason: '太短' });
  const items = store.buildItems();
  assert.equal(items.length, 2);
  assert.deepEqual(items[0], {
    itemType: 'PROPOSITION', targetKey: 'p1', action: 'ADOPT', adoptedVersionId: 9001, valueJson: null, reason: null
  });
  assert.equal(items[1].action, 'REJECT');
  const check = store.validateDecisions();
  assert.deepEqual(check.blocking, []);
  assert.equal(check.warnings[0].bizCode, 'VALIDATION_REASON_TOO_SHORT');
  assert.equal(check.warnings[0].itemKey, 'p2');
  assert.equal(check.warnings[0].minLength, 10);
  assert.ok(PROPOSITION_ACTIONS.includes('MERGE'));

  const draft = await store.saveDraft(api);
  assert.equal(calls[0].payload.baseVersion, 2);
  assert.equal(calls[0].payload.items.length, 2);
  assert.equal(calls[0].payload.expectedDocVersion, 4);
  assert.equal(draft.version, 3);
  assert.equal(store.state.draftVersion, 3);

  const result = await store.submit(api, 'KEY-ADJ');
  assert.equal(calls[1].key, 'KEY-ADJ');
  assert.equal(calls[1].payload.baseVersion, 3);
  assert.equal(result.replayed, true);
  assert.equal(store.state.result.uniquePropositionSetId, 701);
  assert.equal(store.state.docVersion, 6);
  assert.equal(store.state.workspace.docState, 'RELATION_ANNOTATING');
});

test('adjudication：draft 已存在时回填 decisions（服务端草稿优先）', async () => {
  const store = createAdjudicationStore();
  const ws = buildPropositionWorkspaceDTO({
    draft: { items: [{ itemType: 'PROPOSITION', targetKey: 'p1', action: 'RELABEL', reason: '理由理由理由理由理由' }] }
  });
  await store.load({ getPropositionWorkspace: async () => ws }, 1, 101);
  assert.equal(store.state.items.p1.action, 'RELABEL');
  store.clearDecision('p1');
  assert.equal(store.state.items.p1, undefined);
});

test('adjudication：样例命题与 mock 列一致（p1/p2，UTF-16 区间）', () => {
  const props = samplePropositions();
  assert.equal(props.length, 2);
  assert.equal(props[0].propCode, 'p1');
  assert.ok(props[0].start < props[0].end);
});
