/**
 * 图示布局换算（P2 T7；KD-Q2 2.2 冻结 `DiagramLayoutDTO.layoutJson`）
 *
 * 口径（spec §4.3）：
 * - `layoutJson = {nodes:[{key,x,y}], edges:[{from,to,type}], canvasW?, canvasH?, zoom?}`；
 * - 节点 key：命题 `propCode`（如 `p1`）、关系 `relCode`（如 `r1`，缺省合成 `r{index+1}`）；
 * - `x/y` 为画布像素坐标（number，左上原点）；`canvasW` 缺省 1000、`canvasH` 缺省 720（DDL 默认值）；
 * - `zoom` 缺省 1.00，画布交互范围 `[0.25, 4.0]`（25%–400%，滚轮/按钮/复位在前端钳制）；
 * - 边：每条关系的每个端点生成且仅生成一条期望边 `{from:relationKey, to:endpointKey, type:relation.typeCode}`，
 *   `endpointKey = PROPOSITION ? propCode : 子关系 relCode`；空关系 `edges:[]`、`nodes` 仅命题节点。
 *
 * 本模块只做换算与**提示性**计数（F3 提示，不替代服务端硬校验；BR-56/BR-87 的硬校验以服务端 422 为准）。
 * 纯函数、零依赖，浏览器与 Node 单测共用。
 */

/** 画布默认宽（DDL `diagram_layouts.canvas_w` 默认 1000） */
export const DEFAULT_CANVAS_W = 1000;
/** 画布默认高（DDL `diagram_layouts.canvas_h` 默认 720） */
export const DEFAULT_CANVAS_H = 720;
/** 画布默认缩放（DDL `zoom` 默认 1.00） */
export const DEFAULT_ZOOM = 1;
/** 画布交互缩放下限（25%） */
export const MIN_ZOOM = 0.25;
/** 画布交互缩放上限（400%） */
export const MAX_ZOOM = 4;
/** 关系类型代码（表 6-4b `RelationGraph.typeCode`） */
export const RELATION_TYPES = ['S', 'A', 'M', 'J', 'I'];
/** 命题节点默认尺寸（像素） */
export const PROP_NODE_W = 64;
export const PROP_NODE_H = 40;
/** 关系节点半径（像素） */
export const REL_NODE_R = 10;

/** 数值钳制 */
function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * 缩放钳制到交互范围 `[0.25, 4.0]`；非数值按 1.00。
 * @param {number} zoom
 * @returns {number}
 */
export function clampZoom(zoom) {
  const z = clampNumber(zoom, MIN_ZOOM, MAX_ZOOM, DEFAULT_ZOOM);
  return Math.round(z * 100) / 100;
}

/**
 * 命题 key：优先 `propCode`，缺省合成 `p{index+1}`。
 * @param {{propCode?:string}|null|undefined} proposition
 * @param {number} index 0 起始下标
 * @returns {string}
 */
export function propositionKeyOf(proposition, index) {
  const code = proposition && typeof proposition.propCode === 'string' ? proposition.propCode.trim() : '';
  return code || 'p' + (index + 1);
}

/**
 * 关系 key：优先 `relCode`，缺省合成 `r{index+1}`。
 * @param {{relCode?:string}|null|undefined} relation
 * @param {number} index 0 起始下标
 * @returns {string}
 */
export function relationKeyOf(relation, index) {
  const code = relation && typeof relation.relCode === 'string' ? relation.relCode.trim() : '';
  return code || 'r' + (index + 1);
}

/**
 * key 是否命题节点：以 `p` 开头计命题（含 ghost 命题节点如 `p6`）；
 * 以 `r` 开头计关系节点；否则返回 `null`（由调用方再按 `relCode` 判定）。
 * @param {string} key
 * @returns {boolean|null}
 */
export function keyKind(key) {
  const s = typeof key === 'string' ? key : '';
  if (!s) return null;
  if (s.charAt(0) === 'p') return true;
  if (s.charAt(0) === 'r') return false;
  return null;
}

/**
 * 关系端点 → 期望边目标 key（`EndpointRef`：`{kind:'PROPOSITION'|'RELATION', ref}`）。
 * @param {{kind:string, ref:string}} endpoint
 * @returns {string}
 */
export function endpointKeyOf(endpoint) {
  if (!endpoint || typeof endpoint !== 'object') return '';
  return typeof endpoint.ref === 'string' ? endpoint.ref : String(endpoint.ref === undefined ? '' : endpoint.ref);
}

/**
 * 期望边集合：每条关系的每个端点生成且仅生成一条 `{from, to, type}`（spec §4.3、KD-Q2 2.2）。
 * @param {Array<{relCode?:string,typeCode?:string,endpoints?:Array<{kind:string,ref:string}>}>} relations
 * @returns {Array<{from:string,to:string,type:string}>}
 */
export function expectedEdges(relations) {
  const list = Array.isArray(relations) ? relations : [];
  const out = [];
  list.forEach((relation, index) => {
    const from = relationKeyOf(relation, index);
    const type = relation && typeof relation.typeCode === 'string' ? relation.typeCode : '';
    const endpoints = relation && Array.isArray(relation.endpoints) ? relation.endpoints : [];
    endpoints.forEach(endpoint => {
      const to = endpointKeyOf(endpoint);
      if (!to) return;
      out.push({ from, to, type });
    });
  });
  return out;
}

/**
 * 规范化 `layoutJson`：补齐 `canvasW/canvasH/zoom` 缺省值，过滤非法节点/边。
 * 非对象入参返回 `null`（由调用方决定回退默认布局）。
 * @param {*} layoutJson
 * @returns {{nodes:Array<{key:string,x:number,y:number}>,edges:Array<{from:string,to:string,type:string}>,canvasW:number,canvasH:number,zoom:number}|null}
 */
export function normalizeLayoutJson(layoutJson) {
  if (!layoutJson || typeof layoutJson !== 'object' || Array.isArray(layoutJson)) return null;
  const rawNodes = Array.isArray(layoutJson.nodes) ? layoutJson.nodes : [];
  const rawEdges = Array.isArray(layoutJson.edges) ? layoutJson.edges : [];
  const seen = new Set();
  const nodes = [];
  rawNodes.forEach(node => {
    if (!node || typeof node !== 'object') return;
    const key = typeof node.key === 'string' ? node.key : (node.key === undefined || node.key === null ? '' : String(node.key));
    if (!key || seen.has(key)) return;
    seen.add(key);
    nodes.push({
      key,
      x: Number.isFinite(Number(node.x)) ? Number(node.x) : 0,
      y: Number.isFinite(Number(node.y)) ? Number(node.y) : 0
    });
  });
  const edges = [];
  rawEdges.forEach(edge => {
    if (!edge || typeof edge !== 'object') return;
    const from = typeof edge.from === 'string' ? edge.from : '';
    const to = typeof edge.to === 'string' ? edge.to : '';
    if (!from || !to) return;
    edges.push({ from, to, type: typeof edge.type === 'string' ? edge.type : '' });
  });
  return {
    nodes,
    edges,
    canvasW: clampNumber(layoutJson.canvasW, 200, 10000, DEFAULT_CANVAS_W),
    canvasH: clampNumber(layoutJson.canvasH, 200, 10000, DEFAULT_CANVAS_H),
    zoom: clampZoom(layoutJson.zoom === undefined || layoutJson.zoom === null ? DEFAULT_ZOOM : layoutJson.zoom)
  };
}

/**
 * 默认（确定性）命题位置：按序号排成网格，保证同输入同输出（用于无存证布局时）。
 * @param {number} index 0 起始
 * @param {number} total 命题总数
 * @param {{canvasW?:number,canvasH?:number}} [canvas]
 * @returns {{x:number,y:number}}
 */
export function defaultPosition(index, total, canvas = {}) {
  const canvasW = clampNumber(canvas.canvasW, 200, 10000, DEFAULT_CANVAS_W);
  const canvasH = clampNumber(canvas.canvasH, 200, 10000, DEFAULT_CANVAS_H);
  const count = Math.max(1, Math.floor(Number(total) || 1));
  const cols = Math.max(1, Math.ceil(Math.sqrt(count)));
  const rows = Math.max(1, Math.ceil(count / cols));
  const col = index % cols;
  const row = Math.floor(index / cols);
  const padX = 90;
  const padY = 70;
  const stepX = cols > 1 ? (canvasW - padX * 2) / (cols - 1) : 0;
  const stepY = rows > 1 ? (canvasH - padY * 2) / (rows - 1) : 0;
  return {
    x: Math.round((padX + col * stepX) * 100) / 100,
    y: Math.round((padY + row * stepY) * 100) / 100
  };
}

/**
 * 由命题/关系 + 已有布局生成 `layoutJson`（保留已有节点坐标，新节点用确定性默认位置）。
 * 关系节点位置：若已有布局则保留，否则取端点中点（端点缺失时落在画布中心）。
 * @param {{propositions?:Array<object>,relations?:Array<object>,layout?:object|null,canvasW?:number,canvasH?:number,zoom?:number}} input
 * @returns {{nodes:Array<{key:string,x:number,y:number}>,edges:Array<{from:string,to:string,type:string}>,canvasW:number,canvasH:number,zoom:number}}
 */
export function buildLayoutJson(input = {}) {
  const propositions = Array.isArray(input.propositions) ? input.propositions : [];
  const relations = Array.isArray(input.relations) ? input.relations : [];
  const previous = normalizeLayoutJson(input.layout);
  const canvasW = clampNumber(input.canvasW, 200, 10000, previous ? previous.canvasW : DEFAULT_CANVAS_W);
  const canvasH = clampNumber(input.canvasH, 200, 10000, previous ? previous.canvasH : DEFAULT_CANVAS_H);
  const zoom = clampZoom(input.zoom === undefined || input.zoom === null
    ? (previous ? previous.zoom : DEFAULT_ZOOM)
    : input.zoom);

  const previousByKey = {};
  if (previous) previous.nodes.forEach(node => { previousByKey[node.key] = node; });

  const propKeys = propositions.map((p, i) => propositionKeyOf(p, i));
  const propPositions = {};
  const nodes = [];
  propKeys.forEach((key, index) => {
    const saved = previousByKey[key];
    const pos = saved
      ? { x: saved.x, y: saved.y }
      : defaultPosition(index, propKeys.length, { canvasW, canvasH });
    propPositions[key] = pos;
    nodes.push({ key, x: pos.x, y: pos.y });
  });

  relations.forEach((relation, index) => {
    const key = relationKeyOf(relation, index);
    const saved = previousByKey[key];
    if (saved) {
      nodes.push({ key, x: saved.x, y: saved.y });
      return;
    }
    const endpoints = Array.isArray(relation.endpoints) ? relation.endpoints : [];
    const points = endpoints
      .map(endpoint => propPositions[endpointKeyOf(endpoint)])
      .filter(Boolean);
    if (points.length) {
      const sx = points.reduce((sum, p) => sum + p.x, 0);
      const sy = points.reduce((sum, p) => sum + p.y, 0);
      nodes.push({ key, x: Math.round(sx / points.length), y: Math.round(sy / points.length) });
    } else {
      nodes.push({ key, x: Math.round(canvasW / 2), y: Math.round(canvasH / 2) });
    }
  });

  return { nodes, edges: expectedEdges(relations), canvasW, canvasH, zoom };
}

/**
 * `layoutJson.nodes` → `{key:{x,y}}` 映射。
 * @param {object|null} layoutJson
 * @returns {Record<string,{x:number,y:number}>}
 */
export function positionsFromLayout(layoutJson) {
  const layout = normalizeLayoutJson(layoutJson);
  const map = {};
  if (!layout) return map;
  layout.nodes.forEach(node => { map[node.key] = { x: node.x, y: node.y }; });
  return map;
}

/**
 * 图元计数（与 `DiagramCheckReport` 同口径的本地提示用）。
 * key 以 `p` 开头计命题节点（ghost 命题节点也按命题计），以 `r` 开头计关系节点；
 * 其余 key 若命中 `relations[].relCode` 计关系节点，再否则视为命题节点。
 * @param {object|null} layoutJson
 * @param {Array<{relCode?:string}>} [relations]
 * @returns {{propNodeCount:number,relNodeCount:number,edgeCount:number}}
 */
export function countDiagramElements(layoutJson, relations = []) {
  const layout = normalizeLayoutJson(layoutJson);
  if (!layout) return { propNodeCount: 0, relNodeCount: 0, edgeCount: 0 };
  const relCodes = new Set();
  (Array.isArray(relations) ? relations : []).forEach((relation, index) => {
    relCodes.add(relationKeyOf(relation, index));
  });
  let propNodeCount = 0;
  let relNodeCount = 0;
  layout.nodes.forEach(node => {
    const kind = keyKind(node.key);
    if (kind === true) { propNodeCount += 1; return; }
    if (kind === false || relCodes.has(node.key)) { relNodeCount += 1; return; }
    propNodeCount += 1;
  });
  return { propNodeCount, relNodeCount, edgeCount: layout.edges.length };
}

/**
 * 布局结构校验（保存前的**前端预检**，仅结构；硬校验以服务端 422 为准）。
 * @param {*} layoutJson
 * @returns {{ok:boolean, field?:string, detail?:string}}
 */
export function validateLayoutShape(layoutJson) {
  if (!layoutJson || typeof layoutJson !== 'object' || Array.isArray(layoutJson)) {
    return { ok: false, field: 'layoutJson', detail: 'layoutJson 必填且为对象' };
  }
  if (!Array.isArray(layoutJson.nodes)) return { ok: false, field: 'layoutJson.nodes', detail: 'nodes 必须为数组' };
  if (!Array.isArray(layoutJson.edges)) return { ok: false, field: 'layoutJson.edges', detail: 'edges 必须为数组' };
  const badNode = layoutJson.nodes.find(node => !node || typeof node !== 'object' || typeof node.key !== 'string' || !node.key);
  if (badNode !== undefined) return { ok: false, field: 'layoutJson.nodes[].key', detail: '节点必须含 key' };
  return { ok: true };
}

/**
 * F3 图示一致性**提示**（不阻断、不替代服务端校验；`failedChecks` 6 个 id 见 spec §4.3）。
 * 返回提示列表 `{code, message}`；`code` 与服务端 `failedChecks` 同名，便于定位对齐。
 * @param {{propositions?:Array<object>,relations?:Array<object>,layoutJson?:object|null,declareNoRelation?:boolean,noRelationReason?:string}} input
 * @returns {Array<{code:string,message:string}>}
 */
export function layoutHints(input = {}) {
  const propositions = Array.isArray(input.propositions) ? input.propositions : [];
  const relations = Array.isArray(input.relations) ? input.relations : [];
  const layout = normalizeLayoutJson(input.layoutJson);
  const hints = [];
  if (!layout) return hints;

  const counts = countDiagramElements(layout, relations);
  if (counts.propNodeCount !== propositions.length) {
    hints.push({
      code: 'BR-56.PROP_NODE_COUNT',
      message: '图示命题图元 ' + counts.propNodeCount + ' 个，与命题数 ' + propositions.length + ' 个不一致（仅提示，提交时以服务端校验为准）'
    });
  }
  if (counts.relNodeCount !== relations.length) {
    hints.push({
      code: 'BR-56.REL_NODE_COUNT',
      message: '图示关系图元 ' + counts.relNodeCount + ' 个，与关系数 ' + relations.length + ' 个不一致（仅提示，提交时以服务端校验为准）'
    });
  }
  const expected = expectedEdges(relations);
  if (counts.edgeCount !== expected.length) {
    hints.push({
      code: 'BR-56.EDGE_MATCH',
      message: '图示边数 ' + counts.edgeCount + ' 与关系端点数 ' + expected.length + ' 不一致（仅提示）'
    });
  }
  if (!relations.length) {
    const declared = input.declareNoRelation === true
      && typeof input.noRelationReason === 'string'
      && input.noRelationReason.trim().length >= 10;
    if (!declared) {
      hints.push({
        code: 'BR-56.EMPTY_DECLARATION',
        message: '当前无关系：需勾选“无关系声明”并填写不少于 10 字的理由（去空白），否则提交会被服务端拒绝'
      });
    }
    return hints;
  }
  const connected = new Set();
  relations.forEach(relation => {
    const endpoints = Array.isArray(relation.endpoints) ? relation.endpoints : [];
    endpoints.forEach(endpoint => {
      if (endpoint && endpoint.kind === 'PROPOSITION') connected.add(endpointKeyOf(endpoint));
    });
  });
  const isolated = propositions
    .map((p, i) => propositionKeyOf(p, i))
    .filter(key => !connected.has(key));
  if (isolated.length) {
    hints.push({
      code: 'BR-56.NO_ISOLATED',
      message: '存在未参与任何关系的命题：' + isolated.join('、') + '（仅提示）'
    });
  }
  return hints;
}

/**
 * 拖拽/平移后的节点坐标钳制到画布内。
 * @param {{x:number,y:number}} position
 * @param {{canvasW?:number,canvasH?:number}} [canvas]
 * @returns {{x:number,y:number}}
 */
export function clampNodePosition(position, canvas = {}) {
  const canvasW = clampNumber(canvas.canvasW, 200, 10000, DEFAULT_CANVAS_W);
  const canvasH = clampNumber(canvas.canvasH, 200, 10000, DEFAULT_CANVAS_H);
  return {
    x: Math.round(clampNumber(position && position.x, 0, canvasW, 0) * 100) / 100,
    y: Math.round(clampNumber(position && position.y, 0, canvasH, 0) * 100) / 100
  };
}
