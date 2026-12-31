'use strict';

/**
 * 关系结构阶段差异度（UC-12 关系裁定工作台可选子指标；见 docs/specs/kernel-domain.md §3.9、KD-Q3 §3.3 B）。
 *
 * 关系没有区间，采用端点集合相似度对齐：`similarity = 端点 ref 多重集交集 / 多重集并集`（Jaccard），
 * `similarity >= thetaMatch` 视为可匹配，匹配成本 `1 - similarity`，同样使用保序 DP
 * （序列顺序取规范化关系键升序，保证两侧同序、可复现）。
 *
 * 匹配对的关系差异（子权重 `subWeights` 归一后加权）：
 *  - `type`：类型码不同 → 1，相同 → 0；
 *  - `direction`：两侧类型均为有序（S/A）时按端点顺序比较（相同 0，不同/反向 1），否则 0；
 *  - `arity`：`|n_a - n_b| / max(n_a, n_b, 1)`；
 *  - `nesting`：是否含 `kind:'RELATION'` 嵌套端点不同 → 1，相同 → 0；
 * 未匹配关系按 1 计；均值换算到 0–100。
 */

const { alignSequences } = require('./dp');

const ORDERED_TYPES = new Set(['S', 'A']);

/**
 * 归一化关系版本：端点 ref 列表 + 规范排序键。
 * @param {any} version
 * @returns {Array<{ typeCode: string, refs: string[], hasRelationEndpoint: boolean, orderKey: string }>}
 */
function prepareRelations(version) {
  const list = version && Array.isArray(version.relations) ? version.relations : [];
  return list
    .filter((rel) => rel && typeof rel === 'object' && typeof rel.typeCode === 'string')
    .map((rel) => {
      const endpoints = Array.isArray(rel.endpoints) ? rel.endpoints : [];
      const refs = endpoints.map((ep) => (typeof ep === 'string' ? ep : ep && typeof ep.ref === 'string' ? ep.ref : ''));
      const hasRelationEndpoint = endpoints.some((ep) => ep && typeof ep === 'object' && ep.kind === 'RELATION');
      const ordered = ORDERED_TYPES.has(rel.typeCode);
      const keyRefs = ordered ? refs : refs.slice().sort();
      return { typeCode: rel.typeCode, refs, hasRelationEndpoint, orderKey: `${rel.typeCode}|${keyRefs.join('|')}` };
    })
    .sort((x, y) => (x.orderKey < y.orderKey ? -1 : x.orderKey > y.orderKey ? 1 : 0));
}

/**
 * 端点 ref 多重集 Jaccard 相似度。
 * @param {{ refs: string[] }} a
 * @param {{ refs: string[] }} b
 * @returns {number}
 */
function endpointSimilarity(a, b) {
  const counts = new Map();
  for (const ref of a.refs) counts.set(ref, (counts.get(ref) || 0) + 1);
  let common = 0;
  let union = 0;
  const otherCounts = new Map();
  for (const ref of b.refs) otherCounts.set(ref, (otherCounts.get(ref) || 0) + 1);
  for (const [ref, ca] of counts.entries()) {
    const cb = otherCounts.get(ref) || 0;
    common += Math.min(ca, cb);
    union += Math.max(ca, cb);
  }
  for (const [ref, cb] of otherCounts.entries()) {
    if (!counts.has(ref)) union += cb;
  }
  if (union === 0) return 1; // 两侧均无端点
  return common / union;
}

/**
 * 匹配对的关系差异（加权 0–1）。
 * @param {{ typeCode: string, refs: string[], hasRelationEndpoint: boolean }} a
 * @param {{ typeCode: string, refs: string[], hasRelationEndpoint: boolean }} b
 * @param {{ type: number, direction: number, arity: number, nesting: number }} subWeights 已归一
 * @returns {number}
 */
function relationDiff(a, b, subWeights) {
  const type = a.typeCode === b.typeCode ? 0 : 1;

  let direction = 0;
  if (ORDERED_TYPES.has(a.typeCode) && ORDERED_TYPES.has(b.typeCode)) {
    const sameOrder = a.refs.length === b.refs.length && a.refs.every((ref, i) => ref === b.refs[i]);
    direction = sameOrder ? 0 : 1;
  }

  const maxArity = Math.max(a.refs.length, b.refs.length, 1);
  const arity = Math.abs(a.refs.length - b.refs.length) / maxArity;

  const nesting = a.hasRelationEndpoint === b.hasRelationEndpoint ? 0 : 1;

  return type * subWeights.type + direction * subWeights.direction + arity * subWeights.arity + nesting * subWeights.nesting;
}

/**
 * 计算一对关系版本的 `relationStructure` 差异（0–100）与对齐明细。
 * @param {any} baseVersion
 * @param {any} otherVersion
 * @param {{ thetaMatch: number, subWeights: { type: number, direction: number, arity: number, nesting: number } }} config
 * @returns {{ relationStructure: number, detail: { matchedCount: number, unmatchedBase: number, unmatchedOther: number } }}
 */
function compareRelationVersions(baseVersion, otherVersion, config) {
  const thetaMatch = config && typeof config.thetaMatch === 'number' ? config.thetaMatch : 0.5;
  const subWeights = (config && config.subWeights) || { type: 0.4, direction: 0.3, arity: 0.15, nesting: 0.15 };
  const base = prepareRelations(baseVersion);
  const other = prepareRelations(otherVersion);

  const alignment = alignSequences(base, other, {
    canMatch: (a, b) => endpointSimilarity(a, b) >= thetaMatch,
    cost: (a, b) => 1 - endpointSimilarity(a, b),
  });

  let sumDiff = 0;
  for (const [i, j] of alignment.matches) {
    sumDiff += relationDiff(base[i], other[j], subWeights);
  }

  const unmatchedTotal = alignment.unmatchedBase + alignment.unmatchedOther;
  const total = alignment.matches.length + unmatchedTotal;
  const relationStructure = total === 0 ? 0 : ((sumDiff + unmatchedTotal) / total) * 100;

  return {
    relationStructure,
    detail: {
      matchedCount: alignment.matches.length,
      unmatchedBase: alignment.unmatchedBase,
      unmatchedOther: alignment.unmatchedOther,
    },
  };
}

module.exports = { compareRelationVersions, prepareRelations, endpointSimilarity, relationDiff };
