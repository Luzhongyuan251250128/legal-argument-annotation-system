/**
 * 命题裁定 store（P2 T9；UC-11，表 6-1 :416、表 6-3 :439-442、BE-Q3）
 *
 * 口径：
 * - 前端**不判定裁定结果**、不自动比对差异、不预选版本：每条命题由裁定人显式选择动作
 *   （`ADOPT`/`RELABEL`/`MERGE`/`NEW`/`REJECT`，`AdjudicationItemInput`）；
 * - 并排数据只用 workspace 的 `columns`（不调用 `GET …/review`）；
 * - `blockingItems`（字段名 `kind`）/`warnings`/`granularityHint` 仅提示，不阻断保存；
 * - 提交类接口带 `Idempotency-Key`（scope `PROPOSITION_ADJUDICATION`），`replayed:true` 按成功展示；
 * - 409 `CONFLICT_VERSION_STALE`/`CONFLICT_NEW_VERSION_ARRIVED` 提示刷新重载。
 */
import { reactiveState } from './reactive.js';

/** 命题裁定可选动作（`AdjudicationItemInput.action`，表 6-4b） */
export const PROPOSITION_ACTIONS = ['ADOPT', 'RELABEL', 'MERGE', 'NEW', 'REJECT'];

/** 需要填写理由的动作（服务端 `VALIDATION_REASON_TOO_SHORT` 最少 10 字，去空白） */
export const REASON_REQUIRED_ACTIONS = ['RELABEL', 'REJECT'];

/**
 * 从 workspace `columns` 汇总需要裁定的命题 key（升序去重）。
 * @param {Array<{propositions?:Array<{propCode?:string}>}>} columns
 * @returns {string[]}
 */
export function collectTargetKeys(columns) {
  const list = Array.isArray(columns) ? columns : [];
  const keys = new Set();
  list.forEach(column => {
    const props = column && Array.isArray(column.propositions) ? column.propositions : [];
    props.forEach((p, index) => {
      keys.add((p && p.propCode) || 'p' + (index + 1));
    });
  });
  return Array.from(keys).sort((a, b) => {
    const na = Number(String(a).replace(/[^\d]/g, ''));
    const nb = Number(String(b).replace(/[^\d]/g, ''));
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return String(a).localeCompare(String(b));
  });
}

export function createAdjudicationStore() {
  const state = reactiveState({
    taskId: null,
    documentId: null,
    workspace: null,
    editable: false,
    draftVersion: 0,
    docVersion: null,
    items: {},
    saving: false,
    submitting: false,
    error: null,
    lastSave: null,
    result: null
  });

  function setContext(taskId, documentId) {
    state.taskId = taskId;
    state.documentId = documentId;
  }

  /** 加载工作台（`PropositionWorkspaceDTO`） */
  async function load(api, taskId, documentId) {
    setContext(taskId, documentId);
    state.error = null;
    const ws = await api.getPropositionWorkspace(taskId, documentId);
    state.workspace = ws || null;
    state.editable = !!(ws && ws.editable);
    state.draftVersion = ws && Number.isFinite(Number(ws.draftVersion)) ? Number(ws.draftVersion) : 0;
    state.docVersion = ws && Number.isFinite(Number(ws.docVersion)) ? Number(ws.docVersion) : null;
    state.items = {};
    const draftItems = ws && ws.draft && Array.isArray(ws.draft.items) ? ws.draft.items : [];
    draftItems.forEach(item => {
      if (item && item.targetKey) state.items[item.targetKey] = { ...item };
    });
    state.result = null;
    return state;
  }

  function targetKeys() {
    return collectTargetKeys(state.workspace ? state.workspace.columns : []);
  }

  /**
   * 记录一条命题的裁定选择（不自动预选；由裁定人点击触发）。
   * @param {string} targetKey
   * @param {{action:string, adoptedVersionId?:number|null, valueJson?:object|null, reason?:string|null}} decision
   */
  function setDecision(targetKey, decision) {
    if (!targetKey) return null;
    const item = {
      itemType: 'PROPOSITION',
      targetKey,
      action: decision && decision.action ? decision.action : '',
      adoptedVersionId: decision && decision.adoptedVersionId !== undefined ? decision.adoptedVersionId : null,
      valueJson: decision && decision.valueJson !== undefined ? decision.valueJson : null,
      reason: decision && typeof decision.reason === 'string' ? decision.reason : null
    };
    state.items[targetKey] = item;
    return item;
  }

  function clearDecision(targetKey) {
    delete state.items[targetKey];
  }

  /** 构造 `AdjudicationItemInput[]`（仅已选择动作的条目） */
  function buildItems() {
    const keys = targetKeys();
    const items = [];
    keys.forEach(key => {
      const item = state.items[key];
      if (item && item.action) items.push({ ...item });
    });
    Object.keys(state.items).forEach(key => {
      if (keys.indexOf(key) >= 0) return;
      const item = state.items[key];
      if (item && item.action) items.push({ ...item });
    });
    return items;
  }

  /**
   * 本地完整性预检：未选择动作的命题会被服务端 422 `VALIDATION_ITEMS_INCOMPLETE` 拒绝，
   * 这里提前给出定位信息（不代替服务端校验）。
   * @returns {{blocking:Array<{bizCode:string,itemKey:string}>,warnings:Array<{bizCode:string,itemKey:string,field:string,minLength:number,actualLength:number}>}}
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
      if (REASON_REQUIRED_ACTIONS.indexOf(item.action) >= 0) {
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
    return { blocking, warnings };
  }

  function draftPayload() {
    const payload = { baseVersion: state.draftVersion, items: buildItems() };
    if (state.docVersion !== null && state.docVersion !== undefined) payload.expectedDocVersion = state.docVersion;
    return payload;
  }

  /** 保存草稿（`PUT …/proposition-adjudication/draft`，不走幂等）→ `DraftSaveVO` */
  async function saveDraft(api) {
    state.saving = true;
    state.error = null;
    try {
      const res = await api.savePropositionDraft(state.taskId, state.documentId, draftPayload());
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

  /**
   * 提交命题裁定（`Idempotency-Key` 必填）→ `PropositionAdjudicationResultVO`
   * @param {object} api
   * @param {string} idempotencyKey
   */
  async function submit(api, idempotencyKey) {
    state.submitting = true;
    state.error = null;
    try {
      const res = await api.submitPropositionAdjudication(state.taskId, state.documentId, draftPayload(), idempotencyKey);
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

  /** 重开个人定版（命题裁定期间）→ `ReopenResultVO` */
  async function reopen(api, payload) {
    const res = await api.reopenPersonalFinalization(state.taskId, state.documentId, payload);
    if (res) {
      if (Number.isFinite(Number(res.docVersion))) state.docVersion = Number(res.docVersion);
      if (res.docStatus && state.workspace) state.workspace.docState = res.docStatus;
    }
    return res;
  }

  function reset() {
    state.taskId = null;
    state.documentId = null;
    state.workspace = null;
    state.editable = false;
    state.draftVersion = 0;
    state.docVersion = null;
    state.items = {};
    state.saving = false;
    state.submitting = false;
    state.error = null;
    state.lastSave = null;
    state.result = null;
  }

  return {
    state,
    setContext,
    load,
    targetKeys,
    setDecision,
    clearDecision,
    buildItems,
    validateDecisions,
    draftPayload,
    saveDraft,
    submit,
    reopen,
    reset
  };
}

export default createAdjudicationStore;
