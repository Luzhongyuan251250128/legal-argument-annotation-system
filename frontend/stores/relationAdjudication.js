/**
 * 关系裁定 store（P3 T11/T12；UC-12/UC-13，表 6-1 :410-415、表 6-3 :443-447、表 6-4b、BE-Q3）
 *
 * 口径：
 * - 前端**不判定裁定结果**、不自动比对差异、不预选版本：每条关系由裁定人显式选择动作
 *   （`AdjudicationItemInput.itemType='RELATION'`，`action ∈ ADOPT/RELABEL/REJECT/AUTO_PASS`）；
 * - 阻断项（`blockingItems`，字段名 `kind`）由清零动作处理：`RESOLVE_RELABEL`（重绑端点载荷
 *   `valueJson={relationId, typeCode, endpoints:[{kind:'PROPOSITION',uniquePropositionId}|{kind:'RELATION',childTargetKey}]}`）
 *   或 `REJECT`；清零后 `PendingBlockChecker` 不再阻断，才可提交；
 * - 空关系声明：`declareNoRelation=true` 且 `noRelationReason` 去空白 ≥10 字（BR-56），前端先拦，
 *   服务端 422（`VALIDATION_EMPTY_RELATION_NOT_DECLARED`/`VALIDATION_REASON_TOO_SHORT`）仍可定位；
 * - `granularityHint`/`warnings`（如 `WARN_PENDING_REMAP`）仅提示，不阻断、不预选；
 * - 提交带 `Idempotency-Key`（scope `RELATION_ADJUDICATION`），`replayed:true` 按成功展示；
 * - 工作台布局 `PUT …/relation-adjudication/diagram`（`layoutVersion` 乐观锁，失配 409 提示重载）；
 * - 唯一命题集修订（BR-82）五 `kind` + `changeReason≥10` + `baseRevisionNo`；`PENDING_REMAP` 仅 warning；
 * - 专家裁决 `CREATE`/`BACKFILL`/`WITHDRAW`（专家不是系统账号，仅登记结论）。
 *
 * 纯函数与 store 同文件导出，供视图与单测共用（Node 可 import，不依赖 Vue）。
 */
import { reactiveState } from './reactive.js';

/** 关系条目可选动作（`AdjudicationItemInput.action`；`AUTO_PASS` 不允许带 reason，BE-Q3） */
export const RELATION_ADJUDICATION_ACTIONS = ['ADOPT', 'RELABEL', 'REJECT', 'AUTO_PASS'];

/** 清零阻断项的动作（`PENDING_RELABEL` 用 `RESOLVE_RELABEL` 重绑或 `REJECT` 驳回） */
export const CLEARING_ACTIONS = ['RESOLVE_RELABEL', 'REJECT'];

/** 需要理由（去空白 ≥10 字）的动作 */
export const RELATION_REASON_ACTIONS = ['RELABEL', 'REJECT', 'RESOLVE_RELABEL'];

/** 唯一命题集修订 `kind`（BR-82，五值冻结） */
export const REVISION_KINDS = ['ADD', 'REMOVE', 'MERGE', 'UPDATE_BOUNDARY', 'RELABEL_TYPE'];

/** 专家裁决 `op`（表 6-3 :447） */
export const EXPERT_REFERRAL_OPS = ['CREATE', 'BACKFILL', 'WITHDRAW'];

/** 空关系声明理由最少字数（去空白；BR-56） */
export const NO_RELATION_REASON_MIN = 10;

/**
 * 从 workspace `columns` 汇总需要裁定的关系 key（`relCode`，升序去重）。
 * @param {Array<{relations?:Array<{relCode?:string}>}>} columns
 * @returns {string[]}
 */
export function collectRelationTargetKeys(columns) {
  const list = Array.isArray(columns) ? columns : [];
  const keys = new Set();
  list.forEach(column => {
    const rels = column && Array.isArray(column.relations) ? column.relations : [];
    rels.forEach((r, index) => {
      keys.add((r && r.relCode) || 'r' + (index + 1));
    });
  });
  return Array.from(keys).sort((a, b) => {
    const na = Number(String(a).replace(/[^\d]/g, ''));
    const nb = Number(String(b).replace(/[^\d]/g, ''));
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return String(a).localeCompare(String(b));
  });
}

/**
 * 取阻断项（`BlockingItem[]`，字段名 `kind`；缺失返回空数组）。
 * @param {*} workspace
 * @returns {Array<object>}
 */
export function collectBlockingItems(workspace) {
  const list = workspace && Array.isArray(workspace.blockingItems) ? workspace.blockingItems : [];
  return list.filter(item => item && typeof item === 'object');
}

/**
 * 某阻断项是否已被清零动作覆盖（`RESOLVE_RELABEL` 或 `REJECT` 指向同一 `targetKey`）。
 * @param {Record<string,object>} items 以 targetKey 为键的裁定条目
 * @param {string} targetKey
 * @returns {boolean}
 */
export function isBlockingCleared(items, targetKey) {
  const map = items && typeof items === 'object' ? items : {};
  return Object.keys(map).some(key => {
    const item = map[key];
    if (!item || !item.action) return false;
    if (CLEARING_ACTIONS.indexOf(item.action) < 0) return false;
    return item.targetKey === targetKey || key === targetKey;
  });
}

/**
 * 未清零的阻断项（仅提示与提交前定位；最终以服务端 409 `data.blockingItems` 为准）。
 * @param {Array<object>} blockingItems
 * @param {Record<string,object>} items
 * @returns {Array<object>}
 */
export function pendingBlockers(blockingItems, items) {
  const list = Array.isArray(blockingItems) ? blockingItems : [];
  return list.filter(item => item && item.targetKey && !isBlockingCleared(items, item.targetKey));
}

/**
 * 构造 `RESOLVE_RELABEL` 的 `valueJson`（表 6-4b：`{relationId, typeCode, endpoints[]}`）。
 * `endpoints` 元素：命题端点 `{kind:'PROPOSITION', uniquePropositionId:number}`；
 * 关系端点（嵌套）`{kind:'RELATION', childTargetKey:string}`。
 * @param {{relationId:number, typeCode:string, uniquePropositionIds?:number[], childTargetKeys?:string[]}} input
 * @returns {{relationId:number, typeCode:string, endpoints:Array<object>}}
 */
export function buildResolveRelabelValue(input = {}) {
  const relationId = Number(input.relationId);
  const typeCode = String(input.typeCode || '').toUpperCase();
  const propIds = Array.isArray(input.uniquePropositionIds) ? input.uniquePropositionIds : [];
  const childKeys = Array.isArray(input.childTargetKeys) ? input.childTargetKeys : [];
  const endpoints = [];
  propIds
    .map(Number)
    .filter(id => Number.isFinite(id) && id > 0)
    .forEach(id => endpoints.push({ kind: 'PROPOSITION', uniquePropositionId: id }));
  childKeys
    .map(key => String(key).trim())
    .filter(Boolean)
    .forEach(key => endpoints.push({ kind: 'RELATION', childTargetKey: key }));
  return { relationId: relationId > 0 ? relationId : null, typeCode, endpoints };
}

/**
 * 空关系声明本地预检（前端先拦；服务端 422 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`/
 * `VALIDATION_REASON_TOO_SHORT` 仍可定位）。
 * @param {boolean} declareNoRelation
 * @param {string} noRelationReason
 * @returns {{bizCode:string,message:string,field:string,minLength:number,actualLength:number}|null}
 */
export function validateEmptyDeclaration(declareNoRelation, noRelationReason) {
  if (declareNoRelation !== true) return null;
  const actualLength = String(noRelationReason || '').trim().length;
  if (actualLength >= NO_RELATION_REASON_MIN) return null;
  return {
    bizCode: 'VALIDATION_REASON_TOO_SHORT',
    message: '空关系声明理由去空白后至少 ' + NO_RELATION_REASON_MIN + ' 字',
    field: 'noRelationReason',
    minLength: NO_RELATION_REASON_MIN,
    actualLength
  };
}

/**
 * 唯一命题集修订入参校验（`kind` 五值 + `changeReason≥10` + `baseRevisionNo`）。
 * @param {{kind?:string, changeReason?:string, baseRevisionNo?:number, payload?:object}} input
 * @returns {Array<{bizCode:string,field:string,detail?:string}>}
 */
export function validateRevisionInput(input = {}) {
  const issues = [];
  const kind = String(input.kind || '').toUpperCase();
  if (REVISION_KINDS.indexOf(kind) < 0) {
    issues.push({ bizCode: 'VALIDATION_ACTION_NOT_ALLOWED', field: 'kind', detail: 'kind 必须为 ' + REVISION_KINDS.join('/') });
  }
  if (!Number.isFinite(Number(input.baseRevisionNo))) {
    issues.push({ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'baseRevisionNo' });
  }
  const reasonLength = String(input.changeReason || '').trim().length;
  if (reasonLength < 10) {
    issues.push({
      bizCode: 'VALIDATION_REASON_TOO_SHORT',
      field: 'changeReason',
      detail: '理由去空白 ' + reasonLength + ' 字（最少 10 字）'
    });
  }
  const payload = input.payload && typeof input.payload === 'object' ? input.payload : null;
  if (!payload || !Object.keys(payload).length) {
    issues.push({ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'payload' });
  } else if (kind === 'UPDATE_BOUNDARY' || kind === 'RELABEL_TYPE') {
    if (!Number.isFinite(Number(payload.uniquePropositionId))) {
      issues.push({ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'payload.uniquePropositionId' });
    }
  } else if (kind === 'REMOVE' && !Number.isFinite(Number(payload.uniquePropositionId))) {
    issues.push({ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'payload.uniquePropositionId' });
  } else if (kind === 'MERGE' && !(Array.isArray(payload.uniquePropositionIds) && payload.uniquePropositionIds.length >= 2)) {
    issues.push({ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'payload.uniquePropositionIds' });
  } else if (kind === 'ADD' && !(payload.newProposition && typeof payload.newProposition === 'object')) {
    issues.push({ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'payload.newProposition' });
  }
  return issues;
}

export function createRelationAdjudicationStore() {
  const state = reactiveState({
    taskId: null,
    documentId: null,
    workspace: null,
    editable: false,
    draftVersion: 0,
    docVersion: null,
    items: {},
    declareNoRelation: false,
    noRelationReason: '',
    layoutJson: null,
    layoutVersion: 0,
    layoutDirty: false,
    saving: false,
    submitting: false,
    error: null,
    lastSave: null,
    result: null,
    revision: null,
    referral: null
  });

  function setContext(taskId, documentId) {
    state.taskId = taskId;
    state.documentId = documentId;
  }

  /** 加载关系裁定工作台（`RelationWorkspaceDTO`） */
  async function load(api, taskId, documentId) {
    setContext(taskId, documentId);
    state.error = null;
    const ws = await api.getRelationWorkspace(taskId, documentId);
    state.workspace = ws || null;
    state.editable = !!(ws && ws.editable);
    state.draftVersion = ws && Number.isFinite(Number(ws.draftVersion)) ? Number(ws.draftVersion) : 0;
    state.docVersion = ws && Number.isFinite(Number(ws.docVersion)) ? Number(ws.docVersion) : null;
    state.items = {};
    state.declareNoRelation = !!(ws && ws.declareNoRelation);
    state.noRelationReason = ws && ws.noRelationReason ? String(ws.noRelationReason) : '';
    // 草稿回填：workspace.draft 可为 {version, items[], declareNoRelation?, noRelationReason?, layout?}
    const draft = ws && ws.draft && typeof ws.draft === 'object' ? ws.draft : {};
    (Array.isArray(draft.items) ? draft.items : []).forEach(item => {
      if (item && item.targetKey) state.items[item.targetKey] = { ...item };
    });
    if (draft.declareNoRelation !== undefined) state.declareNoRelation = draft.declareNoRelation === true;
    if (draft.noRelationReason !== undefined) state.noRelationReason = String(draft.noRelationReason || '');
    // 工作台布局：workspace.layout（若后端下发）→ layoutJson/layoutVersion；缺失时由视图用确定性布局
    const layout = (ws && ws.layout) || draft.layout || null;
    const layoutJson = layout && layout.layoutJson ? layout.layoutJson
      : (layout && (Array.isArray(layout.nodes) || Array.isArray(layout.edges)) ? layout : null);
    state.layoutJson = layoutJson || null;
    state.layoutVersion = layout && Number.isFinite(Number(layout.layoutVersion)) ? Number(layout.layoutVersion) : 0;
    state.layoutDirty = false;
    state.result = null;
    state.revision = null;
    state.referral = null;
    return state;
  }

  function targetKeys() {
    return collectRelationTargetKeys(state.workspace ? state.workspace.columns : []);
  }

  function blockingItems() {
    return collectBlockingItems(state.workspace);
  }

  /**
   * 记录一条关系的裁定选择（不自动预选）。
   * @param {string} targetKey
   * @param {{action:string, adoptedVersionId?:number|null, valueJson?:object|null, reason?:string|null}} decision
   */
  function setDecision(targetKey, decision) {
    if (!targetKey) return null;
    const action = decision && decision.action ? decision.action : '';
    const item = {
      itemType: 'RELATION',
      targetKey,
      action,
      adoptedVersionId: decision && decision.adoptedVersionId !== undefined ? decision.adoptedVersionId : null,
      valueJson: decision && decision.valueJson !== undefined ? decision.valueJson : null,
      reason: decision && typeof decision.reason === 'string' ? decision.reason : null
    };
    // AUTO_PASS 不允许携带 reason（BE-Q3 VALIDATION_ACTION_NOT_ALLOWED）
    if (action === 'AUTO_PASS') item.reason = null;
    state.items[targetKey] = item;
    return item;
  }

  function clearDecision(targetKey) {
    delete state.items[targetKey];
  }

  function setDeclaration(declareNoRelation, noRelationReason) {
    state.declareNoRelation = declareNoRelation === true;
    state.noRelationReason = typeof noRelationReason === 'string' ? noRelationReason : '';
  }

  /** 构造 `AdjudicationItemInput[]`（仅已选择动作的条目） */
  function buildItems() {
    const out = [];
    Object.keys(state.items).forEach(key => {
      const item = state.items[key];
      if (item && item.action) out.push({ ...item });
    });
    return out;
  }

  /**
   * 本地完整性预检（不代替服务端校验）：
   * - `blocking`：未选择动作的关系条目、未清零的阻断项；
   * - `warnings`：需理由的动作理由去空白 <10 字。
   */
  function validateDecisions() {
    const blocking = [];
    const warnings = [];
    targetKeys().forEach(key => {
      const item = state.items[key];
      if (!item || !item.action) {
        blocking.push({ bizCode: 'VALIDATION_ITEMS_INCOMPLETE', itemKey: key });
        return;
      }
      if (RELATION_REASON_ACTIONS.indexOf(item.action) >= 0) {
        const actualLength = typeof item.reason === 'string' ? item.reason.trim().length : 0;
        if (actualLength < 10) {
          warnings.push({
            bizCode: 'VALIDATION_REASON_TOO_SHORT',
            itemKey: key,
            field: 'reason',
            minLength: 10,
            actualLength
          });
        }
      }
    });
    pendingBlockers(blockingItems(), state.items).forEach(item => {
      blocking.push({
        bizCode: 'CONFLICT_PENDING_ITEMS',
        itemKey: item.targetKey,
        kind: item.kind,
        detail: '阻断项未清零（需 RESOLVE_RELABEL 或 REJECT）'
      });
    });
    return { blocking, warnings };
  }

  function draftPayload() {
    const payload = {
      baseVersion: state.draftVersion,
      items: buildItems(),
      declareNoRelation: state.declareNoRelation === true
    };
    if (state.declareNoRelation === true) payload.noRelationReason = String(state.noRelationReason || '').trim();
    if (state.docVersion !== null && state.docVersion !== undefined) payload.expectedDocVersion = state.docVersion;
    return payload;
  }

  /** 保存草稿（`PUT …/relation-adjudication/draft`，不走幂等）→ `DraftSaveVO` */
  async function saveDraft(api) {
    state.saving = true;
    state.error = null;
    try {
      const res = await api.saveRelationDraft(state.taskId, state.documentId, draftPayload());
      state.lastSave = res || null;
      if (res) {
        if (Number.isFinite(Number(res.version))) state.draftVersion = Number(res.version);
        if (Number.isFinite(Number(res.docVersion))) state.docVersion = Number(res.docVersion);
        if (res.docStatus && state.workspace) state.workspace.docState = res.docStatus;
      }
      return res;
    } catch (err) {
      state.error = err;
      throw err;
    } finally {
      state.saving = false;
    }
  }

  /** 提交关系裁定（`Idempotency-Key` 必填）→ `RelationAdjudicationResultVO` */
  async function submit(api, idempotencyKey) {
    state.submitting = true;
    state.error = null;
    try {
      const res = await api.submitRelationAdjudication(state.taskId, state.documentId, draftPayload(), idempotencyKey);
      state.result = res || null;
      if (res) {
        if (Number.isFinite(Number(res.docVersion))) state.docVersion = Number(res.docVersion);
        if (res.docStatus && state.workspace) state.workspace.docState = res.docStatus;
      }
      return res;
    } catch (err) {
      state.error = err;
      throw err;
    } finally {
      state.submitting = false;
    }
  }

  /** 修订唯一命题集（BR-82）→ `RevisionResultVO`（失败抛出，由视图展示 409/422） */
  async function revisePropositionSet(api, cmd) {
    state.error = null;
    const payload = { ...(cmd || {}) };
    if (state.docVersion !== null && state.docVersion !== undefined && payload.expectedDocVersion === undefined) {
      payload.expectedDocVersion = state.docVersion;
    }
    const res = await api.reviseUniquePropositionSet(state.taskId, state.documentId, payload);
    state.revision = res || null;
    if (res) {
      if (Number.isFinite(Number(res.docVersion))) state.docVersion = Number(res.docVersion);
      if (res.docStatus && state.workspace) state.workspace.docState = res.docStatus;
    }
    return res;
  }

  /** 保存工作台布局 → `WorkbenchDiagramVO`（`layoutVersion` 乐观锁） */
  async function saveDiagram(api) {
    state.error = null;
    const layoutJson = state.layoutJson || { nodes: [], edges: [] };
    const payload = { layoutJson };
    if (state.layoutVersion > 0) payload.layoutVersion = state.layoutVersion;
    const res = await api.saveRelationAdjudicationDiagram(state.taskId, state.documentId, payload);
    if (res && Number.isFinite(Number(res.layoutVersion))) state.layoutVersion = Number(res.layoutVersion);
    state.layoutDirty = false;
    return res;
  }

  /** 专家裁决登记/回填/撤回 → `ExpertReferralVO` */
  async function expertReferral(api, payload) {
    state.error = null;
    const res = await api.submitExpertReferral(state.taskId, state.documentId, payload || {});
    state.referral = res || null;
    return res;
  }

  /** 记录画布回写的布局（不落库；由视图调用 `saveDiagram` 落库） */
  function syncLayout(layoutJson) {
    state.layoutJson = layoutJson || null;
    state.layoutDirty = true;
  }

  function reset() {
    state.taskId = null;
    state.documentId = null;
    state.workspace = null;
    state.editable = false;
    state.draftVersion = 0;
    state.docVersion = null;
    state.items = {};
    state.declareNoRelation = false;
    state.noRelationReason = '';
    state.layoutJson = null;
    state.layoutVersion = 0;
    state.layoutDirty = false;
    state.saving = false;
    state.submitting = false;
    state.error = null;
    state.lastSave = null;
    state.result = null;
    state.revision = null;
    state.referral = null;
  }

  return {
    state,
    setContext,
    load,
    targetKeys,
    blockingItems,
    setDecision,
    clearDecision,
    setDeclaration,
    buildItems,
    validateDecisions,
    draftPayload,
    saveDraft,
    submit,
    revisePropositionSet,
    saveDiagram,
    expertReferral,
    syncLayout,
    reset
  };
}

export default createRelationAdjudicationStore;
