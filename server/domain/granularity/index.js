'use strict';

/**
 * 10% 颗粒度差异度（设计 6-2 逐字；B1 已裁决：CommonJS `index.js` + JSDoc，不建 `.ts` 构建链）。
 * 见 docs/specs/kernel-domain.md §3.9、KD-Q3 §3.3 B、decided-baseline U-02。
 *
 * 结果只作提示（`WorkspaceWarning` / `granularityHint`）：不预选、不阻断（`blocking` 恒为字面量 `false`）、
 * 不进入 `RelationValidator` / `DiagramConsistencyChecker`、不影响排序。
 */

const { comparePropositionVersions } = require('./proposition');
const { compareRelationVersions } = require('./relationStructure');

/** 默认配置（字段/默认值冻结，全部 TBD-02 可配置） */
const DEFAULT_GRANULARITY_CONFIG = Object.freeze({
  weights: Object.freeze({ boundary: 0.4, label: 0.3, relationStructure: 0.3 }),
  subWeights: Object.freeze({ type: 0.4, direction: 0.3, arity: 0.15, nesting: 0.15 }),
  thresholdPercent: 10,
  thetaMatch: 0.5,
  algorithmVersion: 'g1',
});

/** 阶段枚举 */
const GRANULARITY_STAGE = Object.freeze({
  PROPOSITION_STRUCTURE: 'PROPOSITION_STRUCTURE',
  RELATION_STRUCTURE: 'RELATION_STRUCTURE',
});

/** 超阈值提示码（唯一值，仅提示不阻断） */
const GRANULARITY_HINT_CODE = 'HINT_GRANULARITY_DIVERGENCE';

const NUMERIC_EPSILON = 1e-9;

/**
 * 解析配置（局部覆盖：`weights`/`subWeights` 内层可为部分字段，未给字段回退默认）。
 * @param {any} config
 * @returns {{ weights: { boundary: number, label: number, relationStructure: number }, subWeights: { type: number, direction: number, arity: number, nesting: number }, thresholdPercent: number, thetaMatch: number, algorithmVersion: string }}
 */
function resolveConfig(config) {
  const cfg = config && typeof config === 'object' ? config : {};
  const weights = { ...DEFAULT_GRANULARITY_CONFIG.weights, ...(cfg.weights && typeof cfg.weights === 'object' ? cfg.weights : {}) };
  const subWeights = {
    ...DEFAULT_GRANULARITY_CONFIG.subWeights,
    ...(cfg.subWeights && typeof cfg.subWeights === 'object' ? cfg.subWeights : {}),
  };
  return {
    weights,
    subWeights,
    thresholdPercent:
      typeof cfg.thresholdPercent === 'number' && Number.isFinite(cfg.thresholdPercent)
        ? cfg.thresholdPercent
        : DEFAULT_GRANULARITY_CONFIG.thresholdPercent,
    thetaMatch:
      typeof cfg.thetaMatch === 'number' && Number.isFinite(cfg.thetaMatch) ? cfg.thetaMatch : DEFAULT_GRANULARITY_CONFIG.thetaMatch,
    algorithmVersion:
      typeof cfg.algorithmVersion === 'string' && cfg.algorithmVersion !== ''
        ? cfg.algorithmVersion
        : DEFAULT_GRANULARITY_CONFIG.algorithmVersion,
  };
}

/**
 * 命题阶段有效权重：`boundary: wb/(wb+wl)`、`label: wl/(wb+wl)`、`relationStructure: 0`（和归零则全 0）。
 * @param {{ boundary: number, label: number, relationStructure: number }} weights
 */
function normalizePropositionWeights(weights) {
  const wb = Number(weights.boundary) || 0;
  const wl = Number(weights.label) || 0;
  const sum = wb + wl;
  if (sum === 0) return { boundary: 0, label: 0, relationStructure: 0 };
  return { boundary: wb / sum, label: wl / sum, relationStructure: 0 };
}

/**
 * 关系阶段子权重归一（`type/direction/arity/nesting` 之和归一；归零则均 0）。
 * @param {{ type: number, direction: number, arity: number, nesting: number }} subWeights
 */
function normalizeSubWeights(subWeights) {
  const type = Number(subWeights.type) || 0;
  const direction = Number(subWeights.direction) || 0;
  const arity = Number(subWeights.arity) || 0;
  const nesting = Number(subWeights.nesting) || 0;
  const sum = type + direction + arity + nesting;
  if (sum === 0) return { type: 0, direction: 0, arity: 0, nesting: 0 };
  return { type: type / sum, direction: direction / sum, arity: arity / sum, nesting: nesting / sum };
}

/**
 * `weights` 与 `sourceWeights` 任一数值差 > 1e-9 → true。
 * @param {{ boundary: number, label: number, relationStructure: number }} weights
 * @param {{ boundary: number, label: number, relationStructure: number }} sourceWeights
 * @returns {boolean}
 */
function isWeightsNormalized(weights, sourceWeights) {
  return (
    Math.abs(weights.boundary - sourceWeights.boundary) > NUMERIC_EPSILON ||
    Math.abs(weights.label - sourceWeights.label) > NUMERIC_EPSILON ||
    Math.abs(weights.relationStructure - sourceWeights.relationStructure) > NUMERIC_EPSILON
  );
}

/**
 * 组装 `GranularityReport`（两阶段共用；`base = versions[0]`，每个其余版本各成一对）。
 * @param {{ stage: string, versions: any[], cfg: any, effectiveWeights: any, compare: Function }} params
 */
function buildReport({ stage, versions, cfg, effectiveWeights, compare }) {
  const list = Array.isArray(versions) ? versions : [];
  const sourceWeights = { ...cfg.weights };
  const base = list[0];

  const pairs = [];
  let detail = { matchedCount: 0, unmatchedBase: 0, unmatchedOther: 0 };
  let maxDiff = -1;

  for (let i = 1; i < list.length; i += 1) {
    const other = list[i];
    const result = compare(base, other, cfg);
    const components = {
      boundary: result.boundary === undefined ? null : result.boundary,
      label: result.label === undefined ? null : result.label,
      relationStructure: result.relationStructure === undefined ? null : result.relationStructure,
    };
    const diffPercent =
      (components.boundary === null ? 0 : components.boundary * effectiveWeights.boundary) +
      (components.label === null ? 0 : components.label * effectiveWeights.label) +
      (components.relationStructure === null ? 0 : components.relationStructure * effectiveWeights.relationStructure);
    const exceeded = diffPercent > cfg.thresholdPercent;

    pairs.push({
      baseVersionId: base && base.versionId !== undefined ? base.versionId : null,
      otherVersionId: other && other.versionId !== undefined ? other.versionId : null,
      diffPercent,
      exceeded,
      components,
    });

    if (diffPercent > maxDiff) {
      maxDiff = diffPercent;
      detail = result.detail || detail;
    }
  }

  const diffPercent = pairs.length ? Math.max(...pairs.map((p) => p.diffPercent)) : 0;
  const exceeded = pairs.some((p) => p.exceeded);

  return {
    algorithmVersion: cfg.algorithmVersion,
    stage,
    diffPercent,
    thresholdPercent: cfg.thresholdPercent,
    exceeded,
    blocking: false,
    hintCode: exceeded ? GRANULARITY_HINT_CODE : null,
    weights: { ...effectiveWeights },
    sourceWeights,
    weightsNormalized: isWeightsNormalized(effectiveWeights, sourceWeights),
    pairs,
    detail,
  };
}

/**
 * 命题结构阶段差异度（UC-11 命题裁定工作台主输入；教学复用同一函数）。
 * @param {{ versions?: any[], config?: any }} input
 * @returns {any} GranularityReport
 */
function computePropositionGranularity(input) {
  const { versions, config } = input || {};
  const cfg = resolveConfig(config);
  const effectiveWeights = normalizePropositionWeights(cfg.weights);
  return buildReport({
    stage: GRANULARITY_STAGE.PROPOSITION_STRUCTURE,
    versions,
    cfg,
    effectiveWeights,
    compare: (base, other, resolved) => {
      const r = comparePropositionVersions(base, other, resolved);
      return { boundary: r.boundary, label: r.label, relationStructure: null, detail: r.detail };
    },
  });
}

/**
 * 关系结构阶段差异度（UC-12 关系裁定工作台可选子指标；`baselinePropSetId` 仅按调用方透传，不改变结构分规则）。
 * @param {{ versions?: any[], baselinePropSetId?: number, config?: any }} input
 * @returns {any} GranularityReport
 */
function computeRelationStructureGranularity(input) {
  const { versions, config } = input || {};
  const cfg = resolveConfig(config);
  const effectiveWeights = { boundary: 0, label: 0, relationStructure: 1 };
  const subWeights = normalizeSubWeights(cfg.subWeights);
  return buildReport({
    stage: GRANULARITY_STAGE.RELATION_STRUCTURE,
    versions,
    cfg,
    effectiveWeights,
    compare: (base, other, resolved) => {
      const r = compareRelationVersions(base, other, { thetaMatch: resolved.thetaMatch, subWeights });
      return { boundary: null, label: null, relationStructure: r.relationStructure, detail: r.detail };
    },
  });
}

module.exports = {
  computePropositionGranularity,
  computeRelationStructureGranularity,
  DEFAULT_GRANULARITY_CONFIG,
  GRANULARITY_STAGE,
  GRANULARITY_HINT_CODE,
};
