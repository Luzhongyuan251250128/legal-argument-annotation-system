'use strict';

/**
 * 图示一致性检查（BR-56 / BR-87；见 docs/specs/kernel-domain.md §3.8、KD-Q2 §2.2–2.3）。
 *
 * F3（保存/提交告警）与 F4（裁定管制点硬阻断）调用同一函数，报告字段一致；domain 不抛 DomainError，
 * 由 service 层在 F4 失败时 `throw new DomainError(422, report.bizCode, report)`。
 *
 * `checks[]` 恒 6 项、固定顺序；`failedChecks` 为 `passed === false` 的 id（不含 `skipped`）；
 * `bizCode` 唯一出口（三级优先级）：
 *   ① 空关系未声明或理由去空白后 <10 字 → `VALIDATION_EMPTY_RELATION_NOT_DECLARED`
 *   ② 否则仅 `BR-87.ROLE_GRAPH` 失败 → `VALIDATION_ROLE_GRAPH_INVALID`
 *   ③ 否则 `failedChecks` 非空 → `VALIDATION_DIAGRAM_INCONSISTENT`；全通过 → null。
 */

const { createHash } = require('node:crypto');
const { deriveRoles } = require('./deriveRoles');

/**
 * 规范化序列化（本地实现，避免 domain 依赖 kernel；键升序、数组保序、省略 undefined、无空白）。
 * @param {any} value
 * @returns {string}
 */
function canonicalize(value) {
  if (value === null) return 'null';
  const type = typeof value;
  if (type === 'number' || type === 'boolean' || type === 'string') {
    const json = JSON.stringify(value);
    return json === undefined ? 'null' : json;
  }
  if (type === 'undefined' || type === 'function' || type === 'symbol') return 'null';
  if (Array.isArray(value)) return `[${value.map((item) => canonicalize(item === undefined ? null : item)).join(',')}]`;
  const parts = [];
  for (const key of Object.keys(value).sort()) {
    const item = value[key];
    if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue;
    parts.push(`${JSON.stringify(key)}:${canonicalize(item)}`);
  }
  return `{${parts.join(',')}}`;
}

/** 6 个冻结 check id（固定顺序） */
const DIAGRAM_CHECK_IDS = Object.freeze([
  'BR-56.PROP_NODE_COUNT',
  'BR-56.REL_NODE_COUNT',
  'BR-56.EDGE_MATCH',
  'BR-56.NO_ISOLATED',
  'BR-87.ROLE_GRAPH',
  'BR-56.EMPTY_DECLARATION',
]);

const CHECK = Object.freeze({
  PROP_NODE_COUNT: 'BR-56.PROP_NODE_COUNT',
  REL_NODE_COUNT: 'BR-56.REL_NODE_COUNT',
  EDGE_MATCH: 'BR-56.EDGE_MATCH',
  NO_ISOLATED: 'BR-56.NO_ISOLATED',
  ROLE_GRAPH: 'BR-87.ROLE_GRAPH',
  EMPTY_DECLARATION: 'BR-56.EMPTY_DECLARATION',
});

const MIN_NO_RELATION_REASON_LENGTH = 10;

/** 端点/命题是否为命题引用 */
function isPropositionEndpoint(endpoint) {
  if (!endpoint || typeof endpoint !== 'object') return false;
  if (typeof endpoint.ref !== 'string' || endpoint.ref === '') return false;
  return endpoint.kind === undefined || endpoint.kind === null || endpoint.kind === 'PROPOSITION';
}

/** 取命题 key（对象取 propCode，字符串原样） */
function propCodeOf(prop) {
  if (typeof prop === 'string') return prop;
  if (prop && typeof prop === 'object' && typeof prop.propCode === 'string') return prop.propCode;
  return null;
}

/** 取端点 key */
function endpointKeyOf(endpoint) {
  if (typeof endpoint === 'string') return endpoint;
  if (endpoint && typeof endpoint === 'object' && typeof endpoint.ref === 'string') return endpoint.ref;
  return '';
}

/** 归一化 layout：`DiagramLayoutDTO | layoutJson | null` → `{nodes, edges} | null` */
function normalizeLayout(layout) {
  if (!layout || typeof layout !== 'object') return null;
  if (layout.layoutJson && typeof layout.layoutJson === 'object') return layout.layoutJson;
  if (Array.isArray(layout.nodes) || Array.isArray(layout.edges)) return layout;
  return null;
}

/** 节点 key 分类：`p*` 为命题；否则若在 relations[].relCode 中则关系；否则按命题（KD-Q2 §2.2） */
function classifyNodeKey(key, relCodeSet) {
  if (typeof key !== 'string') return 'PROPOSITION';
  if (key.startsWith('p')) return 'PROPOSITION';
  if (relCodeSet.has(key)) return 'RELATION';
  return 'PROPOSITION';
}

/** 升序字符串比较 */
function compareString(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * 检查图示一致性并返回 14 字段 `DiagramCheckReport`。
 * @param {{ propositions?: Array<any>, relations?: Array<any>, layout?: any, stage?: 'F3'|'F4', declareNoRelation?: boolean, noRelationReason?: string }} input
 * @returns {any} DiagramCheckReport
 */
function check(input) {
  const { propositions, relations, layout, declareNoRelation, noRelationReason } = input || {};
  const propList = Array.isArray(propositions) ? propositions : [];
  const relList = Array.isArray(relations) ? relations : [];

  const propositionNodeCount = propList.length;
  const relationNodeCount = relList.length;

  const propCodes = propList.map(propCodeOf).filter((code) => code !== null && code !== '');

  // 关系 key（relCode，缺省按 r{index+1}）与期望边
  const relCodes = relList.map((rel, i) =>
    rel && typeof rel.relCode === 'string' && rel.relCode !== '' ? rel.relCode : `r${i + 1}`
  );
  const relCodeSet = new Set(relCodes);
  const expectedEdges = [];
  relList.forEach((rel, i) => {
    const from = relCodes[i];
    const endpoints = rel && Array.isArray(rel.endpoints) ? rel.endpoints : [];
    for (const ep of endpoints) {
      expectedEdges.push({
        from,
        to: endpointKeyOf(ep),
        type: rel && typeof rel.typeCode === 'string' ? rel.typeCode : null,
      });
    }
  });
  const expectedEdgeCount = expectedEdges.length;

  // 布局计数与边比对
  const layoutJson = normalizeLayout(layout);
  const layoutNodes = layoutJson && Array.isArray(layoutJson.nodes) ? layoutJson.nodes : [];
  const layoutEdges = layoutJson && Array.isArray(layoutJson.edges) ? layoutJson.edges : [];

  let layoutPropNodeCount;
  let layoutRelNodeCount;
  let edgeCount;
  let missingEdges;
  let dangling;

  if (!layoutJson) {
    // layout=null 降级：计数回退输入、跳过布局边比对
    layoutPropNodeCount = propositionNodeCount;
    layoutRelNodeCount = relationNodeCount;
    edgeCount = expectedEdgeCount;
    missingEdges = [];
    dangling = [];
  } else {
    layoutPropNodeCount = 0;
    layoutRelNodeCount = 0;
    for (const node of layoutNodes) {
      const key = node && typeof node.key === 'string' ? node.key : '';
      if (classifyNodeKey(key, relCodeSet) === 'RELATION') layoutRelNodeCount += 1;
      else layoutPropNodeCount += 1;
    }
    edgeCount = layoutEdges.length;
    const expectedKeys = new Set(expectedEdges.map((e) => `${e.from}->${e.to}`));
    const layoutKeys = new Set(layoutEdges.map((e) => `${e && e.from}->${e && e.to}`));
    missingEdges = [...expectedKeys].filter((k) => !layoutKeys.has(k)).sort(compareString);
    dangling = [...layoutKeys].filter((k) => !expectedKeys.has(k)).sort(compareString);
  }

  // 孤立命题（关系非空时判定；嵌套关系自身也在 relList 中，端点天然覆盖）
  const usedPropCodes = new Set();
  for (const rel of relList) {
    const endpoints = rel && Array.isArray(rel.endpoints) ? rel.endpoints : [];
    for (const ep of endpoints) {
      if (isPropositionEndpoint(ep)) usedPropCodes.add(ep.ref);
    }
  }
  const isEmptyRelations = relList.length === 0;
  const isolated = isEmptyRelations
    ? []
    : [...new Set(propCodes)].filter((code) => !usedPropCodes.has(code)).sort(compareString);

  // 角色图
  const roleGraph = isEmptyRelations ? { roles: {}, roots: [], cycles: [] } : deriveRoles({ relations: relList });

  // 空关系声明
  const declarationValid =
    declareNoRelation === true &&
    typeof noRelationReason === 'string' &&
    noRelationReason.trim().length >= MIN_NO_RELATION_REASON_LENGTH;

  const checks = [];

  // 1. BR-56.PROP_NODE_COUNT
  checks.push(
    layoutPropNodeCount === propositionNodeCount
      ? { id: CHECK.PROP_NODE_COUNT, passed: true }
      : {
          id: CHECK.PROP_NODE_COUNT,
          passed: false,
          detail: `命题图元数 ${layoutPropNodeCount} 与命题数 ${propositionNodeCount} 不一致`,
        }
  );

  // 2. BR-56.REL_NODE_COUNT
  checks.push(
    layoutRelNodeCount === relationNodeCount
      ? { id: CHECK.REL_NODE_COUNT, passed: true }
      : {
          id: CHECK.REL_NODE_COUNT,
          passed: false,
          detail: `关系图元数 ${layoutRelNodeCount} 与关系数 ${relationNodeCount} 不一致`,
        }
  );

  // 3. BR-56.EDGE_MATCH
  const edgeOk = edgeCount === expectedEdgeCount && missingEdges.length === 0 && dangling.length === 0;
  checks.push(
    edgeOk
      ? { id: CHECK.EDGE_MATCH, passed: true }
      : {
          id: CHECK.EDGE_MATCH,
          passed: false,
          detail: `边数 ${edgeCount}（期望 ${expectedEdgeCount}），缺边 [${missingEdges.join(', ')}]，悬空边 [${dangling.join(', ')}]`,
        }
  );

  // 4. BR-56.NO_ISOLATED
  if (isEmptyRelations) {
    checks.push({ id: CHECK.NO_ISOLATED, passed: true, skipped: true });
  } else {
    checks.push(
      isolated.length === 0
        ? { id: CHECK.NO_ISOLATED, passed: true }
        : { id: CHECK.NO_ISOLATED, passed: false, detail: `存在孤立命题：${isolated.join(', ')}` }
    );
  }

  // 5. BR-87.ROLE_GRAPH
  if (isEmptyRelations) {
    checks.push({ id: CHECK.ROLE_GRAPH, passed: true, skipped: true });
  } else {
    const roleOk = roleGraph.roots.length === 1 && roleGraph.cycles.length === 0;
    checks.push(
      roleOk
        ? { id: CHECK.ROLE_GRAPH, passed: true }
        : {
            id: CHECK.ROLE_GRAPH,
            passed: false,
            detail: `结论根数 ${roleGraph.roots.length}（需恰为 1），有向环数 ${roleGraph.cycles.length}`,
          }
    );
  }

  // 6. BR-56.EMPTY_DECLARATION
  if (isEmptyRelations) {
    checks.push(
      declarationValid
        ? { id: CHECK.EMPTY_DECLARATION, passed: true }
        : {
            id: CHECK.EMPTY_DECLARATION,
            passed: false,
            detail: `空关系须 declareNoRelation=true 且 noRelationReason 去空白后不少于 ${MIN_NO_RELATION_REASON_LENGTH} 字`,
          }
    );
  } else {
    checks.push({ id: CHECK.EMPTY_DECLARATION, passed: true, skipped: true });
  }

  const failedChecks = checks.filter((c) => c.passed === false).map((c) => c.id);
  const consistent = failedChecks.length === 0;

  // bizCode 三级优先级
  let bizCode = null;
  if (isEmptyRelations && !declarationValid) {
    bizCode = 'VALIDATION_EMPTY_RELATION_NOT_DECLARED';
  } else if (failedChecks.length === 1 && failedChecks[0] === CHECK.ROLE_GRAPH) {
    bizCode = 'VALIDATION_ROLE_GRAPH_INVALID';
  } else if (failedChecks.length > 0) {
    bizCode = 'VALIDATION_DIAGRAM_INCONSISTENT';
  }

  // diagramHash：同输入同值、坐标变化必变
  const canonicalEdges = expectedEdges
    .map((e) => ({ from: e.from, to: e.to, type: e.type }))
    .sort((a, b) => compareString(a.from, b.from) || compareString(a.to, b.to) || compareString(String(a.type), String(b.type)));
  const layoutNodeCoords = layoutJson
    ? layoutNodes
        .map((n) => ({ key: n && n.key, x: n && n.x, y: n && n.y }))
        .sort((a, b) => compareString(String(a.key), String(b.key)))
    : [];
  const diagramHash = createHash('sha256')
    .update(
      canonicalize({
        propositionNodeCount,
        relationNodeCount,
        edges: canonicalEdges,
        layoutNodeCoords,
        roleGraphRoots: roleGraph.roots,
      }),
      'utf8'
    )
    .digest('hex');

  return {
    consistent,
    propositionNodeCount,
    relationNodeCount,
    edgeCount,
    layoutPropNodeCount,
    layoutRelNodeCount,
    isolated,
    missingEdges,
    dangling,
    roleGraph: { roles: roleGraph.roles, roots: roleGraph.roots, cycles: roleGraph.cycles },
    checks,
    failedChecks,
    diagramHash,
    bizCode,
  };
}

const DiagramConsistencyChecker = Object.freeze({ check });

module.exports = {
  DiagramConsistencyChecker,
  check,
  DIAGRAM_CHECK_IDS,
  MIN_NO_RELATION_REASON_LENGTH,
};
