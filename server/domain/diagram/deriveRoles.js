'use strict';

/**
 * BR-87 角色推导（B3 已裁决；见 docs/specs/kernel-domain.md §3.8、KD-Q3 §3.3 A）。
 *
 * 算法口径（单点封在本文件，改算法只改该文件 + diagram.test.js）：
 *  - 顶点为命题（`propCode`）；仅 `ACTIVE`（或缺省）关系建立有效 S/A 边；`PENDING_RELABEL`/`PENDING_TIE` 不建边；
 *    `REJECTED` 关系忽略（不参与顶点/边）；
 *  - `S(endpoints[0] → endpoints[1])` 表示 endpoints[0] 支持 endpoints[1]；`A` 同理为反对方向；
 *    `J/M/I` 不定义方向、不改变角色；`I` 只合并不增顶点（不参与顶点集合）；
 *  - 仅被 S 指向且无出向 S → `CONCLUSION`；有出向 S 未被 S 指向 → `PREMISE`；既被指向又有出向 → `SUB_CONCLUSION`；
 *    不参与任何有效 S 路径（孤立、仅经 PENDING_* 相连、仅出现在 A 边）→ `UNDETERMINED`；
 *  - 嵌套关系端点（`kind:'RELATION'`）不额外增顶点、不产生额外 S 传播（简化口径）；
 *  - `roots` = 所有 CONCLUSION 按字典序升序；`cycles` = S/A 有向边构成的有向环（长度 ≥2 或自环），
 *    按环内最小 propCode 起点的最小字典序旋转后去重、输出升序；
 *  - 空关系 → `{ roles:{}, roots:[], cycles:[] }`。
 */

/** 端点是否为命题端点（`kind` 缺省视为命题） */
function isPropositionEndpoint(endpoint) {
  if (!endpoint || typeof endpoint !== 'object') return false;
  if (typeof endpoint.ref !== 'string' || endpoint.ref === '') return false;
  return endpoint.kind === undefined || endpoint.kind === null || endpoint.kind === 'PROPOSITION';
}

/**
 * 枚举有向图中的所有简单环（每个环以其最小节点为起点，含自环）。
 * @param {Map<string, Set<string>>} adjacency
 * @returns {string[][]}
 */
function enumerateCycles(adjacency) {
  const nodes = [...new Set(adjacency.keys())].sort();
  const indexOf = new Map(nodes.map((node, i) => [node, i]));
  const cycles = [];

  for (let startIdx = 0; startIdx < nodes.length; startIdx += 1) {
    const start = nodes[startIdx];
    const path = [start];
    const onPath = new Set(path);

    const dfs = (node) => {
      const nexts = [...(adjacency.get(node) || [])].sort();
      for (const next of nexts) {
        const nextIdx = indexOf.get(next);
        if (nextIdx === undefined) continue;
        if (nextIdx === startIdx) {
          cycles.push(path.slice());
        } else if (nextIdx > startIdx && !onPath.has(next)) {
          path.push(next);
          onPath.add(next);
          dfs(next);
          path.pop();
          onPath.delete(next);
        }
      }
    };

    dfs(start);
  }

  return cycles;
}

/**
 * @param {{ relations?: Array<any> }} input
 * @returns {{ roles: Record<string, 'CONCLUSION'|'PREMISE'|'SUB_CONCLUSION'|'UNDETERMINED'>, roots: string[], cycles: string[][] }}
 */
function deriveRoles(input) {
  const relations = Array.isArray(input && input.relations) ? input.relations : [];
  if (relations.length === 0) return { roles: {}, roots: [], cycles: [] };

  const vertices = new Set();
  /** @type {Array<[string, string]>} S 有向边 */
  const sEdges = [];
  /** @type {Array<[string, string]>} A 有向边 */
  const aEdges = [];

  for (const rel of relations) {
    if (!rel || typeof rel !== 'object') continue;
    const status = rel.status === undefined || rel.status === null ? 'ACTIVE' : rel.status;
    if (status === 'REJECTED') continue;

    const endpoints = Array.isArray(rel.endpoints) ? rel.endpoints : [];
    const typeCode = rel.typeCode;

    // 顶点：除 I 以外的命题端点（I 只合并不增顶点）
    if (typeCode !== 'I') {
      for (const ep of endpoints) {
        if (isPropositionEndpoint(ep)) vertices.add(ep.ref);
      }
    }

    if (status !== 'ACTIVE') continue; // PENDING_RELABEL / PENDING_TIE：不建有效边
    if (typeCode !== 'S' && typeCode !== 'A') continue; // J/M/I 不改变角色

    const from = endpoints[0];
    const to = endpoints[1];
    if (!isPropositionEndpoint(from) || !isPropositionEndpoint(to)) continue; // 嵌套端点不产生 S/A 传播
    if (typeCode === 'S') sEdges.push([from.ref, to.ref]);
    else aEdges.push([from.ref, to.ref]);
  }

  const hasInS = new Set();
  const hasOutS = new Set();
  for (const [from, to] of sEdges) {
    hasOutS.add(from);
    hasInS.add(to);
    vertices.add(from);
    vertices.add(to);
  }
  for (const [from, to] of aEdges) {
    vertices.add(from);
    vertices.add(to);
  }

  const roles = {};
  for (const code of [...vertices].sort()) {
    const inS = hasInS.has(code);
    const outS = hasOutS.has(code);
    if (inS && outS) roles[code] = 'SUB_CONCLUSION';
    else if (inS) roles[code] = 'CONCLUSION';
    else if (outS) roles[code] = 'PREMISE';
    else roles[code] = 'UNDETERMINED';
  }

  const roots = Object.keys(roles)
    .filter((code) => roles[code] === 'CONCLUSION')
    .sort();

  // S/A 有向环
  const adjacency = new Map();
  const addEdge = ([from, to]) => {
    if (!adjacency.has(from)) adjacency.set(from, new Set());
    adjacency.get(from).add(to);
  };
  for (const edge of sEdges) addEdge(edge);
  for (const edge of aEdges) addEdge(edge);

  const cycles = enumerateCycles(adjacency).sort((a, b) => {
    const ka = a.join('>');
    const kb = b.join('>');
    if (ka < kb) return -1;
    if (ka > kb) return 1;
    return 0;
  });

  return { roles, roots, cycles };
}

module.exports = { deriveRoles };
