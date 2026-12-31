/**
 * 结果只读查阅视图模型（P3 T16；表 6-1 :419、表 6-3 :445、表 6-4b :473、FE-Q4 §3）
 *
 * 输入 `GET /tasks/:taskId/documents/:documentId/result` 的 `FinalResultDTO`：
 * `{taskId, taskDocumentId, docState, guidelineVersion, uniquePropositionSet, uniqueRelationSet,
 *   diagramLayout, snapshotId|null}`（设计表 6-4b :473）。
 *
 * 口径：
 * - **只读**：本模块只做字段归一化，不做任何编辑/提交，不判定裁定结果（BR-66/BR-44）；
 * - 原文 `sourceText` 原样保留（优先取 DTO 自带，缺失时由调用方传入文书详情的 `sourceText`）；
 * - 布局优先用存证布局 `diagramLayout.layoutJson`；缺失时返回 `layoutJson: null` + `hasStoredLayout: false`，
 *   由视图用 `domain/diagramLayout.buildLayoutJson` 生成确定性布局并提示“无存证布局”
 *   （**不读** `localStorage` 的旧 `positions`，§6.8.3）；
 * - 空关系声明：`declareNoRelation` 与 `noRelationReason` 原样展示；
 * - `diagramHash`/`snapshotHash` 仅展示（64 位小写 hex；缺失为 `null`，不自行计算、不推断）；
 * - 字段缺失/结构差异一律降级为空值，不抛错（P3 后端字段以联调确认为准，见 spec §7.5/交付说明）。
 *
 * 纯函数、零依赖，供 `views/ResultView.js` 与单测共用。
 */

/** 指南版本文本（缺失时的兜底展示值；设计 `v1.2`） */
export const DEFAULT_GUIDELINE_VERSION_TEXT = 'v1.2';

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function pickPropositions(dto) {
  const set = dto && dto.uniquePropositionSet;
  if (set) {
    if (Array.isArray(set)) return set;
    if (Array.isArray(set.propositions)) return set.propositions;
  }
  return asArray(dto && dto.propositions);
}

function pickRelations(dto) {
  const set = dto && dto.uniqueRelationSet;
  if (set) {
    if (Array.isArray(set)) return set;
    if (Array.isArray(set.relations)) return set.relations;
    if (Array.isArray(set.items)) return set.items;
  }
  return asArray(dto && dto.relations);
}

/**
 * 归一化命题（保持 `propCode`/`text`/`start`/`end`，透传类型字段与展示名）。
 * @param {object} p
 * @param {number} index
 */
export function normalizeResultProposition(p, index) {
  const it = p && typeof p === 'object' ? p : {};
  const propCode = it.propCode || it.code || it.prop_key || ('p' + (index + 1));
  const primary = it.primaryType || it.primary_type || null;
  const secondary = it.secondaryType || it.secondary_type || null;
  const typeName = (obj, fallback) => {
    if (obj && typeof obj === 'object') return obj.name || obj.code || fallback || '';
    if (typeof obj === 'string' && obj) return obj;
    return fallback || '';
  };
  return {
    propCode: String(propCode),
    text: it.text === undefined || it.text === null ? '' : String(it.text),
    start: Number.isFinite(Number(it.start)) ? Number(it.start) : null,
    end: Number.isFinite(Number(it.end)) ? Number(it.end) : null,
    primaryTypeId: it.primaryTypeId === undefined ? null : it.primaryTypeId,
    secondaryTypeId: it.secondaryTypeId === undefined ? null : it.secondaryTypeId,
    primaryTypeName: typeName(primary, it.primaryTypeName || ''),
    secondaryTypeName: typeName(secondary, it.secondaryTypeName || '')
  };
}

/**
 * 归一化关系（`relCode`/`typeCode`/`endpoints` 原样保留，附 `expression`）。
 * @param {object} r
 * @param {number} index
 */
export function normalizeResultRelation(r, index) {
  const it = r && typeof r === 'object' ? r : {};
  const endpoints = asArray(it.endpoints).map(ep => {
    const e = ep && typeof ep === 'object' ? ep : {};
    return {
      kind: String(e.kind || 'PROPOSITION').toUpperCase(),
      ref: e.ref === undefined || e.ref === null ? '' : String(e.ref)
    };
  });
  return {
    relCode: String(it.relCode || it.code || ('r' + (index + 1))),
    typeCode: String(it.typeCode || it.type || '').toUpperCase(),
    endpoints,
    endpointText: endpoints.map(e => e.ref).join(' , '),
    expression: it.expression ? String(it.expression) : ''
  };
}

/**
 * 取布局（`DiagramLayoutDTO.layoutJson`；兼容直接给 `layoutJson`/`layout`）。
 * @returns {{layoutJson:object|null, layoutVersion:number|null, diagramHash:string|null}}
 */
function pickLayout(dto) {
  const layout = dto && (dto.diagramLayout || dto.layout || dto.layoutJson);
  if (!layout || typeof layout !== 'object') {
    return { layoutJson: null, layoutVersion: null, diagramHash: null };
  }
  const inner = layout.layoutJson && typeof layout.layoutJson === 'object' ? layout.layoutJson
    : (Array.isArray(layout.nodes) || Array.isArray(layout.edges) ? layout : null);
  if (!inner) return { layoutJson: null, layoutVersion: null, diagramHash: null };
  return {
    layoutJson: inner,
    layoutVersion: Number.isFinite(Number(layout.layoutVersion)) ? Number(layout.layoutVersion) : null,
    diagramHash: layout.diagramHash ? String(layout.diagramHash) : null
  };
}

/** 指南版本文本（`v1.2`；DTO 给字符串/对象皆可） */
export function guidelineVersionText(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_GUIDELINE_VERSION_TEXT;
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    const raw = value.versionNo !== undefined ? value.versionNo : value.version;
    if (raw === undefined || raw === null || raw === '') return DEFAULT_GUIDELINE_VERSION_TEXT;
    const text = String(raw);
    return /^v/i.test(text) ? text : 'v' + text;
  }
  return DEFAULT_GUIDELINE_VERSION_TEXT;
}

/**
 * `FinalResultDTO` → 结果只读视图模型。
 * @param {object} dto `FinalResultDTO`
 * @param {{sourceText?:string}} [options] 兜底原文（DTO 无 `sourceText` 时由 `GET …/documents/:documentId` 取）
 * @returns {object} 视图模型（见下）
 */
export function toResultViewModel(dto, options = {}) {
  const d = dto && typeof dto === 'object' ? dto : {};
  const opts = options && typeof options === 'object' ? options : {};
  const propositions = pickPropositions(d).map(normalizeResultProposition);
  const relations = pickRelations(d).map(normalizeResultRelation);
  const layout = pickLayout(d);
  const set = d.uniqueRelationSet && typeof d.uniqueRelationSet === 'object' && !Array.isArray(d.uniqueRelationSet)
    ? d.uniqueRelationSet
    : {};
  const snapshot = d.snapshot && typeof d.snapshot === 'object' ? d.snapshot : {};
  const sourceText = typeof d.sourceText === 'string' && d.sourceText.length
    ? d.sourceText
    : (typeof opts.sourceText === 'string' ? opts.sourceText : '');

  const snapshotHash = d.snapshotHash || d.contentHash || snapshot.contentHash
    || set.contentHash || null;
  const diagramHash = d.diagramHash || layout.diagramHash
    || (snapshot.snapshotJson && snapshot.snapshotJson.diagramHash) || null;

  const declareNoRelation = d.declareNoRelation !== undefined
    ? d.declareNoRelation === true
    : (set.declareNoRelation === true);
  const noRelationReason = d.noRelationReason !== undefined
    ? (d.noRelationReason || '')
    : (set.noRelationReason || '');

  return {
    taskId: d.taskId === undefined ? null : d.taskId,
    taskDocumentId: d.taskDocumentId === undefined ? null : d.taskDocumentId,
    docState: d.docState ? String(d.docState) : '',
    sourceText,
    guidelineVersion: guidelineVersionText(d.guidelineVersion !== undefined ? d.guidelineVersion : d.guidelineVersionNo),
    propositions,
    relations,
    declareNoRelation,
    noRelationReason: String(noRelationReason || ''),
    layoutJson: layout.layoutJson,
    layoutVersion: layout.layoutVersion,
    hasStoredLayout: !!layout.layoutJson,
    diagramHash: diagramHash ? String(diagramHash) : null,
    snapshotHash: snapshotHash ? String(snapshotHash) : null,
    snapshotId: d.snapshotId === undefined || d.snapshotId === null ? null : d.snapshotId
  };
}

/** 空关系声明是否展示（关系为空或显式声明时展示；只读提示，不阻断） */
export function showsEmptyDeclaration(model) {
  if (!model) return false;
  return model.declareNoRelation === true || (model.relations.length === 0);
}

/** 哈希展示（前 8 位 + 省略号；缺失时返回空串，不推断） */
export function shortHash(hash) {
  if (!hash) return '';
  const text = String(hash);
  return text.length > 12 ? text.slice(0, 8) + '…' : text;
}
