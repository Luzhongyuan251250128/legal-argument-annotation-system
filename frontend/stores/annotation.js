/**
 * 标注 store（P2 T8/T10）：命题/关系草稿、`baseVersion` 乐观锁、标注布局
 *
 * 契约（表 6-1 :417、表 6-3 :443/:448、BE-Q1(e)）：
 * - 命题：`GET/PUT …/proposition-versions/current`、`POST …/proposition-versions/finalize`（`Idempotency-Key` 必填）；
 * - 关系：`GET/PUT …/relation-versions/current`、`POST …/relation-versions/submit`（`Idempotency-Key` 必填）；
 * - 布局：`PUT …/annotation-diagram`（`{layoutJson, layoutVersion?}` → `AnnotationDiagramVO`）。
 *
 * `baseVersion` 口径（§7.5 第 1 项，后端已确认）：`PropositionVersionDTO` 同时含 `versionNo`
 * （业务版本号，仅展示/回显）与 `baseVersion`（乐观锁列 `annotation_versions.version`）。
 * 下一次写入（`PUT …/current`、`finalize`、`PUT …/relation-versions/current`、`submit`）的
 * `baseVersion` **一律取 DTO 的 `baseVersion`**，不得用 `versionNo` 充当；DTO 缺失 `baseVersion`
 * 时降级为 `0`（不猜测）。失配由服务端 409 `CONFLICT_VERSION_STALE` 兜底，前端只提示刷新重载。
 *
 * 字符索引：UTF-16 码元闭开区间 `[start,end)`（`domain/charIndex.js`）。
 */
import { reactiveState } from './reactive.js';
import { utf16Length, sliceByRange, isValidRange, rangesOverlap } from '../domain/charIndex.js';
import { normalizeLayoutJson, buildLayoutJson, clampZoom } from '../domain/diagramLayout.js';

/**
 * 本地命题预检（与 422 `VALIDATION_*` 同名 bizCode，便于按同口径定位；服务端仍是唯一权威）。
 * 只做区间/原文一致性/重叠检查，不做裁定判断。
 * @param {Array<{propCode?:string,text?:string,start:number,end:number}>} propositions
 * @param {{sourceText?:string,reasonStart?:number|null,reasonEnd?:number|null}} [context]
 * @returns {Array<{bizCode:string,itemKey:string,field?:string,detail:string}>}
 */
export function validatePropositions(propositions, context = {}) {
  const list = Array.isArray(propositions) ? propositions : [];
  const sourceText = typeof context.sourceText === 'string' ? context.sourceText : null;
  const textLength = sourceText === null ? null : utf16Length(sourceText);
  const issues = [];
  list.forEach((p, index) => {
    const key = (p && p.propCode) || 'p' + (index + 1);
    const range = { start: Number(p && p.start), end: Number(p && p.end) };
    if (textLength !== null && !isValidRange(range, textLength)) {
      issues.push({
        bizCode: 'VALIDATION_OUT_OF_RANGE',
        itemKey: key,
        field: 'start/end',
        detail: '区间非法或越出原文：[' + range.start + ',' + range.end + ')'
      });
      return;
    }
    const hasReason = context.reasonStart !== undefined && context.reasonStart !== null
      && context.reasonEnd !== undefined && context.reasonEnd !== null;
    if (hasReason && (range.start < Number(context.reasonStart) || range.end > Number(context.reasonEnd))) {
      issues.push({
        bizCode: 'VALIDATION_OUT_OF_RANGE',
        itemKey: key,
        field: 'start/end',
        detail: '命题区间越出裁判理由区间 [' + context.reasonStart + ',' + context.reasonEnd + ')'
      });
      return;
    }
    if (sourceText !== null && typeof p.text === 'string' && p.text) {
      const sliced = sliceByRange(sourceText, range);
      if (sliced !== p.text) {
        issues.push({
          bizCode: 'VALIDATION_NOT_VERBATIM',
          itemKey: key,
          field: 'text',
          detail: '命题文本与原文切片不一致（要求原文逐字）'
        });
      }
    }
  });
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = { start: Number(list[i].start), end: Number(list[i].end) };
      const b = { start: Number(list[j].start), end: Number(list[j].end) };
      if (Number.isFinite(a.start) && Number.isFinite(a.end) && Number.isFinite(b.start) && Number.isFinite(b.end)
        && rangesOverlap(a, b)) {
        issues.push({
          bizCode: 'VALIDATION_OVERLAP',
          itemKey: (list[j] && list[j].propCode) || 'p' + (j + 1),
          field: 'start/end',
          detail: '与命题 ' + ((list[i] && list[i].propCode) || 'p' + (i + 1)) + ' 区间重叠'
        });
      }
    }
  }
  return issues;
}

/** 关系结构本地预检（端点必须引用已存在的命题/关系 key；不做服务端元数/嵌套硬校验） */
export function validateRelationRefs(relations, propositions) {
  const list = Array.isArray(relations) ? relations : [];
  const propKeys = new Set((Array.isArray(propositions) ? propositions : []).map((p, i) => (p && p.propCode) || 'p' + (i + 1)));
  const relKeys = new Set(list.map((r, i) => (r && r.relCode) || 'r' + (i + 1)));
  const issues = [];
  list.forEach((relation, index) => {
    const key = (relation && relation.relCode) || 'r' + (index + 1);
    const endpoints = relation && Array.isArray(relation.endpoints) ? relation.endpoints : [];
    if (endpoints.length < 2) {
      issues.push({ bizCode: 'VALIDATION_ARITY_INVALID', itemKey: key, field: 'endpoints', detail: '关系至少需要两个端点' });
      return;
    }
    endpoints.forEach(endpoint => {
      const ref = endpoint && endpoint.ref;
      const kind = endpoint && endpoint.kind;
      if (kind === 'PROPOSITION' && !propKeys.has(ref)) {
        issues.push({ bizCode: 'VALIDATION_ENDPOINT_INVALID', itemKey: key, field: 'endpoints', detail: '端点命题不存在：' + ref });
      }
      if (kind === 'RELATION' && (!relKeys.has(ref) || ref === key)) {
        issues.push({ bizCode: 'VALIDATION_ENDPOINT_INVALID', itemKey: key, field: 'endpoints', detail: '端点关系不存在：' + ref });
      }
    });
  });
  return issues;
}

/** 关系提交前的前端预检：空关系声明（`declareNoRelation` + 理由去空白 ≥10 字，BR-56） */
export function validateEmptyRelationDeclaration(relations, declareNoRelation, noRelationReason) {
  const list = Array.isArray(relations) ? relations : [];
  if (list.length) return null;
  const reason = typeof noRelationReason === 'string' ? noRelationReason.trim() : '';
  if (declareNoRelation === true && reason.length >= 10) return null;
  return {
    bizCode: 'VALIDATION_EMPTY_RELATION_NOT_DECLARED',
    message: '当前无关系：需勾选“无关系声明”并填写不少于 10 字（去空白）的理由。',
    detail: { declareNoRelation: declareNoRelation === true, actualLength: reason.length, minLength: 10 }
  };
}

export function createAnnotationStore() {
  const state = reactiveState({
    taskId: null,
    documentId: null,
    stage: 'PROPOSITION',
    version: null,
    baseVersion: 0,
    docVersion: null,
    propositions: [],
    relations: [],
    declareNoRelation: false,
    noRelationReason: '',
    layoutJson: null,
    layoutVersion: 0,
    diagramHash: null,
    dirty: false,
    saving: false,
    submitting: false,
    error: null,
    lastSavedAt: null,
    lastSubmitResult: null
  });

  function setContext(taskId, documentId) {
    state.taskId = taskId;
    state.documentId = documentId;
  }

  /** 应用服务端返回的 `PropositionVersionDTO` */
  function applyVersion(dto) {
    const v = dto && typeof dto === 'object' ? dto : {};
    state.version = v;
    state.stage = v.stage === 'RELATION' ? 'RELATION' : 'PROPOSITION';
    // 乐观锁取 DTO 的 `baseVersion`（annotation_versions.version）；`versionNo` 是业务版本号，不用于写入
    state.baseVersion = v.baseVersion !== undefined && v.baseVersion !== null && Number.isFinite(Number(v.baseVersion))
      ? Number(v.baseVersion)
      : 0;
    state.propositions = (Array.isArray(v.propositions) ? v.propositions : []).map((p, index) => ({
      propCode: p.propCode || 'p' + (index + 1),
      text: typeof p.text === 'string' ? p.text : '',
      start: Number(p.start),
      end: Number(p.end),
      primaryTypeId: p.primaryTypeId === undefined ? null : p.primaryTypeId,
      secondaryTypeId: p.secondaryTypeId === undefined ? null : p.secondaryTypeId
    }));
    state.relations = (Array.isArray(v.relations) ? v.relations : []).map((r, index) => ({
      relCode: r.relCode || 'r' + (index + 1),
      typeCode: r.typeCode || 'S',
      endpoints: (Array.isArray(r.endpoints) ? r.endpoints : []).map(e => ({ kind: e.kind, ref: e.ref }))
    }));
    const layout = v.layout && typeof v.layout === 'object' ? v.layout : null;
    if (layout) {
      state.layoutJson = normalizeLayoutJson(layout.layoutJson) || state.layoutJson;
      state.layoutVersion = Number.isFinite(Number(layout.layoutVersion)) ? Number(layout.layoutVersion) : 0;
      state.diagramHash = layout.diagramHash || null;
    }
    state.dirty = false;
    return state;
  }

  /** 加载命题版本草稿 */
  async function loadProposition(api, taskId, documentId) {
    setContext(taskId, documentId);
    state.error = null;
    const dto = await api.getPropositionVersionCurrent(taskId, documentId);
    if (dto) applyVersion(dto);
    else { state.baseVersion = 0; state.propositions = []; state.relations = []; }
    state.stage = 'PROPOSITION';
    state.layoutJson = buildLayoutJson({
      propositions: state.propositions,
      relations: [],
      layout: state.layoutJson
    });
    return state;
  }

  /** 加载关系版本草稿 */
  async function loadRelation(api, taskId, documentId) {
    setContext(taskId, documentId);
    state.error = null;
    const dto = await api.getRelationVersionCurrent(taskId, documentId);
    if (dto) applyVersion(dto);
    else { state.baseVersion = 0; state.relations = []; state.declareNoRelation = false; state.noRelationReason = ''; }
    state.stage = 'RELATION';
    state.layoutJson = buildLayoutJson({
      propositions: state.propositions,
      relations: state.relations,
      layout: state.layoutJson
    });
    return state;
  }

  /** 命题草稿 payload（`savePropositionDraft cmd`） */
  function propositionPayload() {
    const payload = {
      baseVersion: state.baseVersion,
      propositions: state.propositions.map(p => ({
        propCode: p.propCode,
        text: p.text,
        start: p.start,
        end: p.end,
        primaryTypeId: p.primaryTypeId === null || p.primaryTypeId === undefined ? undefined : p.primaryTypeId,
        secondaryTypeId: p.secondaryTypeId === null || p.secondaryTypeId === undefined ? undefined : p.secondaryTypeId
      }))
    };
    if (state.docVersion !== null && state.docVersion !== undefined) payload.expectedDocVersion = state.docVersion;
    return payload;
  }

  /** 关系草稿 payload（`saveRelationDraft cmd`） */
  function relationPayload() {
    const payload = {
      baseVersion: state.baseVersion,
      relations: state.relations.map(r => ({
        relCode: r.relCode,
        typeCode: r.typeCode,
        endpoints: r.endpoints.map(e => ({ kind: e.kind, ref: e.ref }))
      })),
      declareNoRelation: state.declareNoRelation === true
    };
    if (state.declareNoRelation === true) payload.noRelationReason = state.noRelationReason;
    if (state.docVersion !== null && state.docVersion !== undefined) payload.expectedDocVersion = state.docVersion;
    return payload;
  }

  async function saveProposition(api) {
    state.saving = true;
    state.error = null;
    try {
      const dto = await api.savePropositionVersionCurrent(state.taskId, state.documentId, propositionPayload());
      if (dto) applyVersion(dto);
      state.lastSavedAt = new Date().toISOString();
      return dto;
    } catch (err) {
      state.error = err;
      throw err;
    } finally {
      state.saving = false;
    }
  }

  async function saveRelation(api) {
    state.saving = true;
    state.error = null;
    try {
      const dto = await api.saveRelationVersionCurrent(state.taskId, state.documentId, relationPayload());
      if (dto) applyVersion(dto);
      state.lastSavedAt = new Date().toISOString();
      return dto;
    } catch (err) {
      state.error = err;
      throw err;
    } finally {
      state.saving = false;
    }
  }

  /**
   * 命题定版（`Idempotency-Key` 必填）。`replayed` 由调用方按成功展示。
   * @param {object} api
   * @param {string} idempotencyKey
   */
  async function finalizeProposition(api, idempotencyKey) {
    state.submitting = true;
    state.error = null;
    try {
      const dto = await api.finalizePropositionVersion(state.taskId, state.documentId, { baseVersion: state.baseVersion }, idempotencyKey);
      if (dto) applyVersion(dto);
      state.lastSubmitResult = dto || null;
      return dto;
    } catch (err) {
      state.error = err;
      throw err;
    } finally {
      state.submitting = false;
    }
  }

  /**
   * 关系提交（`Idempotency-Key` 必填）→ `RelationVersionSubmitVO`
   * @param {object} api
   * @param {string} idempotencyKey
   */
  async function submitRelation(api, idempotencyKey) {
    state.submitting = true;
    state.error = null;
    try {
      const result = await api.submitRelationVersion(state.taskId, state.documentId, relationPayload(), idempotencyKey);
      state.lastSubmitResult = result || null;
      if (result && Number.isFinite(Number(result.docVersion))) state.docVersion = Number(result.docVersion);
      return result;
    } catch (err) {
      state.error = err;
      throw err;
    } finally {
      state.submitting = false;
    }
  }

  /**
   * 保存标注布局（`PUT …/annotation-diagram`，`layoutVersion` 乐观锁）。
   * @param {object} api
   * @param {object} [layoutJson] 不传则用当前 state.layoutJson
   */
  async function saveLayout(api, layoutJson) {
    const payloadLayout = normalizeLayoutJson(layoutJson || state.layoutJson) || buildLayoutJson({
      propositions: state.propositions,
      relations: state.relations,
      layout: state.layoutJson
    });
    const payload = { layoutJson: payloadLayout };
    if (state.layoutVersion > 0) payload.layoutVersion = state.layoutVersion;
    const res = await api.saveAnnotationDiagram(state.taskId, state.documentId, payload);
    if (res) {
      state.layoutJson = normalizeLayoutJson(res.layoutJson) || payloadLayout;
      state.layoutVersion = Number.isFinite(Number(res.layoutVersion)) ? Number(res.layoutVersion) : state.layoutVersion;
      state.diagramHash = res.diagramHash || state.diagramHash;
      state.lastSavedAt = res.savedAt || state.lastSavedAt;
    }
    return res;
  }

  /* ----------------------------- 本地编辑 ----------------------------- */

  function nextPropCode() {
    const max = state.propositions.reduce((acc, p) => {
      const m = /^p(\d+)$/.exec(String(p.propCode || ''));
      return m ? Math.max(acc, Number(m[1])) : acc;
    }, 0);
    return 'p' + (max + 1);
  }

  function nextRelCode() {
    const max = state.relations.reduce((acc, r) => {
      const m = /^r(\d+)$/.exec(String(r.relCode || ''));
      return m ? Math.max(acc, Number(m[1])) : acc;
    }, 0);
    return 'r' + (max + 1);
  }

  function addProposition(input) {
    const prop = {
      propCode: (input && input.propCode) || nextPropCode(),
      text: typeof (input && input.text) === 'string' ? input.text : '',
      start: Number(input && input.start),
      end: Number(input && input.end),
      primaryTypeId: input && input.primaryTypeId !== undefined ? input.primaryTypeId : null,
      secondaryTypeId: input && input.secondaryTypeId !== undefined ? input.secondaryTypeId : null
    };
    state.propositions.push(prop);
    state.dirty = true;
    return prop;
  }

  function updateProposition(propCode, patch) {
    const target = state.propositions.find(p => p.propCode === propCode);
    if (!target) return null;
    Object.assign(target, patch || {});
    state.dirty = true;
    return target;
  }

  function removeProposition(propCode) {
    const index = state.propositions.findIndex(p => p.propCode === propCode);
    if (index < 0) return false;
    state.propositions.splice(index, 1);
    // 端点指向被删命题的关系一并移除（含嵌套引用），与服务端口径一致：不留悬空端点
    const removed = new Set();
    let changed = true;
    while (changed) {
      changed = false;
      state.relations.forEach(r => {
        if (removed.has(r.relCode)) return;
        const dangling = r.endpoints.some(e => (e.kind === 'PROPOSITION' && e.ref === propCode)
          || (e.kind === 'RELATION' && removed.has(e.ref)));
        if (dangling) { removed.add(r.relCode); changed = true; }
      });
    }
    for (let i = state.relations.length - 1; i >= 0; i -= 1) {
      if (removed.has(state.relations[i].relCode)) state.relations.splice(i, 1);
    }
    state.dirty = true;
    return true;
  }

  function addRelation(input) {
    const relation = {
      relCode: (input && input.relCode) || nextRelCode(),
      typeCode: (input && input.typeCode) || 'S',
      endpoints: ((input && input.endpoints) || []).map(e => ({ kind: e.kind, ref: e.ref }))
    };
    state.relations.push(relation);
    state.dirty = true;
    return relation;
  }

  function removeRelation(relCode) {
    const index = state.relations.findIndex(r => r.relCode === relCode);
    if (index < 0) return false;
    state.relations.splice(index, 1);
    // 嵌套引用该关系的父关系一并移除
    const removed = new Set([relCode]);
    let changed = true;
    while (changed) {
      changed = false;
      state.relations.forEach(r => {
        if (removed.has(r.relCode)) return;
        if (r.endpoints.some(e => e.kind === 'RELATION' && removed.has(e.ref))) { removed.add(r.relCode); changed = true; }
      });
    }
    for (let i = state.relations.length - 1; i >= 0; i -= 1) {
      if (removed.has(state.relations[i].relCode)) state.relations.splice(i, 1);
    }
    state.dirty = true;
    return true;
  }

  function setDeclaration(declareNoRelation, noRelationReason) {
    state.declareNoRelation = declareNoRelation === true;
    state.noRelationReason = typeof noRelationReason === 'string' ? noRelationReason : '';
    state.dirty = true;
  }

  /** 同步画布布局（拖拽/平移/缩放后调用；不落库，`saveLayout` 才落库） */
  function syncLayout(layoutJson, zoom) {
    const next = buildLayoutJson({
      propositions: state.propositions,
      relations: state.relations,
      layout: layoutJson || state.layoutJson,
      zoom: zoom === undefined ? undefined : clampZoom(zoom)
    });
    state.layoutJson = next;
    return next;
  }

  function reset() {
    state.taskId = null;
    state.documentId = null;
    state.stage = 'PROPOSITION';
    state.version = null;
    state.baseVersion = 0;
    state.docVersion = null;
    state.propositions = [];
    state.relations = [];
    state.declareNoRelation = false;
    state.noRelationReason = '';
    state.layoutJson = null;
    state.layoutVersion = 0;
    state.diagramHash = null;
    state.dirty = false;
    state.saving = false;
    state.submitting = false;
    state.error = null;
    state.lastSavedAt = null;
    state.lastSubmitResult = null;
  }

  return {
    state,
    setContext,
    applyVersion,
    loadProposition,
    loadRelation,
    propositionPayload,
    relationPayload,
    saveProposition,
    saveRelation,
    finalizeProposition,
    submitRelation,
    saveLayout,
    addProposition,
    updateProposition,
    removeProposition,
    addRelation,
    removeRelation,
    setDeclaration,
    syncLayout,
    reset
  };
}

export default createAnnotationStore;
