/**
 * 任务/文书上下文 store（P2 T13；BE-Q1(a)(b)(i) 冻结）
 *
 * 口径：
 * - `TaskDTO` 为任务容器，含 `taskDocuments: TaskDocumentItem[]`；`TaskDocumentItem` 字段：
 *   `{taskDocumentId, documentId, sequenceNo, docState, currentRound, docVersion, activeUniquePropSetId,
 *     activeUniqueRelSetId, docCode, title, docType, caseType, detail, textLengthUtf16,
 *     reasonStart, reasonEnd, reasonStatus, myRoles[], members{annotators[], adjudicator}}`；
 * - `GET /tasks/my` 只返回当前用户为成员的任务，且每条任务 `taskDocuments[]` 只保留 `myRoles.length>0` 的文书；
 * - 文书 11 态、任务 9 态（已裁决基线 §3）；
 * - 文书级权限以服务端 `myRoles`/`members` 与 403 为准，前端入口显隐仅为体验。
 *
 * `resolveDocumentEntry()` 为纯函数（入口分流），供视图与单测共用。
 */
import { reactiveState } from './reactive.js';

/** 文书 11 态（`task_documents.doc_state`，唯一事实源） */
export const DOC_STATES = [
  'PENDING_ANNOTATION',
  'PROPOSITION_ANNOTATING',
  'PENDING_PROPOSITION_ADJUDICATION',
  'PROPOSITION_ADJUDICATING',
  'PROP_ADJ_SUSPENDED',
  'RELATION_ANNOTATING',
  'PENDING_RELATION_ADJUDICATION',
  'RELATION_ADJUDICATING',
  'ADJUDICATED',
  'EXPORTED',
  'TERMINATED'
];

/** 文书状态展示文案与配色（沿用旧页 tag 配色类） */
export const DOC_STATE_TEXT = {
  PENDING_ANNOTATION: { label: '待标注', cls: '' },
  PROPOSITION_ANNOTATING: { label: '命题标注中', cls: 'amber' },
  PENDING_PROPOSITION_ADJUDICATION: { label: '待命题裁定', cls: 'amber' },
  PROPOSITION_ADJUDICATING: { label: '命题裁定中', cls: 'amber' },
  PROP_ADJ_SUSPENDED: { label: '命题裁定暂停（个人定版重开）', cls: 'red' },
  RELATION_ANNOTATING: { label: '关系标注中', cls: 'blue' },
  PENDING_RELATION_ADJUDICATION: { label: '待关系裁定', cls: 'amber' },
  RELATION_ADJUDICATING: { label: '关系裁定中', cls: 'amber' },
  ADJUDICATED: { label: '已裁定', cls: 'green' },
  EXPORTED: { label: '已导出', cls: 'green' },
  TERMINATED: { label: '已终止', cls: 'red' }
};

/** 任务 9 态 */
export const TASK_STATUSES = [
  'DRAFT',
  'PENDING_ANNOTATION',
  'ANNOTATING',
  'PENDING_PROPOSITION_ADJUDICATION',
  'RELATION_ANNOTATING',
  'PENDING_RELATION_ADJUDICATION',
  'ADJUDICATED',
  'EXPORTED',
  'TERMINATED'
];

/** 文书状态展示（未知状态原样返回） */
export function docStateText(docState) {
  const hit = DOC_STATE_TEXT[docState];
  return hit ? hit : { label: docState || '未知状态', cls: '' };
}

/**
 * `myRoles[]` 是否含指定角色（大小写不敏感；`ANNOTATOR`/`ADJUDICATOR`）。
 * @param {string[]|undefined} myRoles
 * @param {'ANNOTATOR'|'ADJUDICATOR'} role
 * @returns {boolean}
 */
export function hasRole(myRoles, role) {
  const list = Array.isArray(myRoles) ? myRoles : [];
  const target = String(role).toUpperCase();
  return list.some(r => String(r).toUpperCase() === target);
}

/**
 * 文书入口分流（纯函数；不判定裁定结果，只按 `docState` + `myRoles` 给入口）。
 * 返回值 `{view, label, disabled, reason}`：
 * - `view` 为可进入的视图 id（`prop-annotate` / `prop-adjudicate` / `rel-annotate` /
 *   `rel-adjudicate`（P3 T11）/ `result`），不可进入时为 `null`；
 * - 入口显隐仅为体验，权限与状态以服务端为准（403/409 由页面 `ErrorBanner` 展示）。
 * @param {{docState?:string,myRoles?:string[]}} doc
 * @returns {{view:string|null,label:string,disabled:boolean,reason:string}}
 */
export function resolveDocumentEntry(doc) {
  const state = doc && doc.docState ? String(doc.docState) : '';
  const myRoles = doc && Array.isArray(doc.myRoles) ? doc.myRoles : [];
  const isAnnotator = hasRole(myRoles, 'ANNOTATOR');
  const isAdjudicator = hasRole(myRoles, 'ADJUDICATOR');

  if (state === 'TERMINATED') {
    return { view: null, label: '任务已终止', disabled: true, reason: '任务已终止，不可进入。' };
  }
  if (state === 'ADJUDICATED' || state === 'EXPORTED') {
    return { view: 'result', label: '查看裁定结果 →', disabled: false, reason: '' };
  }
  if (state === 'PENDING_ANNOTATION' || state === 'PROPOSITION_ANNOTATING') {
    if (isAnnotator) return { view: 'prop-annotate', label: '进入命题标注 →', disabled: false, reason: '' };
    if (isAdjudicator) return { view: null, label: '等待标注定版', disabled: true, reason: '需等待标注者完成命题定版。' };
    return { view: null, label: '等待标注', disabled: true, reason: '当前账号在本文书无角色。' };
  }
  if (state === 'PENDING_PROPOSITION_ADJUDICATION' || state === 'PROPOSITION_ADJUDICATING' || state === 'PROP_ADJ_SUSPENDED') {
    if (isAdjudicator) return { view: 'prop-adjudicate', label: '进入命题裁定 →', disabled: false, reason: '' };
    if (isAnnotator) return { view: null, label: '命题裁定中 · 只读', disabled: true, reason: '命题裁定由裁定人进行。' };
    return { view: null, label: '等待命题裁定', disabled: true, reason: '当前账号在本文书无角色。' };
  }
  if (state === 'RELATION_ANNOTATING') {
    if (isAnnotator) return { view: 'rel-annotate', label: '进入关系标注 →', disabled: false, reason: '' };
    if (isAdjudicator) return { view: null, label: '等待关系标注', disabled: true, reason: '需等待标注者提交关系。' };
    return { view: null, label: '等待关系标注', disabled: true, reason: '当前账号在本文书无角色。' };
  }
  if (state === 'PENDING_RELATION_ADJUDICATION' || state === 'RELATION_ADJUDICATING') {
    if (isAdjudicator) return { view: 'rel-adjudicate', label: '进入关系裁定 →', disabled: false, reason: '' };
    if (isAnnotator) return { view: null, label: '关系裁定中 · 只读', disabled: true, reason: '关系裁定由裁定人进行。' };
    return { view: null, label: '等待关系裁定', disabled: true, reason: '当前账号在本文书无角色。' };
  }
  return { view: null, label: '—', disabled: true, reason: '未知文书状态：' + (state || '空') };
}

export function createTaskStore() {
  const state = reactiveState({
    tasks: [],
    myTasks: [],
    current: null,
    currentDocument: null,
    loading: false,
    error: null
  });

  /** 拉取“我的任务”（`GET /tasks/my`，只留有角色文书） */
  async function loadMyTasks(api) {
    state.loading = true;
    state.error = null;
    try {
      const data = await api.listMyTasks();
      state.myTasks = (data && Array.isArray(data.items)) ? data.items : [];
      return state.myTasks;
    } catch (err) {
      state.error = err;
      throw err;
    } finally {
      state.loading = false;
    }
  }

  /** 拉取全部任务（`GET /tasks`） */
  async function loadTasks(api) {
    state.loading = true;
    state.error = null;
    try {
      const data = await api.listTasks({});
      state.tasks = (data && Array.isArray(data.items)) ? data.items : [];
      return state.tasks;
    } catch (err) {
      state.error = err;
      throw err;
    } finally {
      state.loading = false;
    }
  }

  /** 拉取任务详情（`GET /tasks/:taskId`） */
  async function loadTask(api, taskId) {
    const task = await api.getTask(taskId);
    state.current = task || null;
    return state.current;
  }

  /** 拉取文书详情（`GET /tasks/:taskId/documents/:documentId`） */
  async function loadDocument(api, taskId, documentId) {
    const detail = await api.getTaskDocument(taskId, documentId);
    state.currentDocument = detail || null;
    return state.currentDocument;
  }

  /** 选中当前文书（仅本地上下文，不发请求） */
  function selectDocument(task, taskDocument) {
    state.current = task || null;
    state.currentDocument = taskDocument || null;
    return state.currentDocument;
  }

  /** 在已加载的任务列表中按 taskDocumentId 找文书 */
  function findDocument(taskDocumentId, list) {
    const source = Array.isArray(list) ? list : state.myTasks.concat(state.tasks);
    for (let i = 0; i < source.length; i += 1) {
      const task = source[i];
      const docs = task && Array.isArray(task.taskDocuments) ? task.taskDocuments : [];
      const hit = docs.find(d => String(d.taskDocumentId) === String(taskDocumentId));
      if (hit) return { task, taskDocument: hit };
    }
    return null;
  }

  return {
    state,
    loadMyTasks,
    loadTasks,
    loadTask,
    loadDocument,
    selectDocument,
    findDocument,
    get myTasks() { return state.myTasks; },
    get tasks() { return state.tasks; },
    get current() { return state.current; },
    get currentDocument() { return state.currentDocument; }
  };
}

export default createTaskStore;
