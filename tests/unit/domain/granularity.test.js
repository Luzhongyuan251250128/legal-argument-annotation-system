'use strict';

/**
 * tests/unit/domain/granularity.test.js —— T6 10% 颗粒度差异度（设计 6-2 逐字 + B1 CommonJS）
 * 依据：docs/specs/kernel-domain.md §3.9、§5；KD-Q3 §3.3 B；decided-baseline U-02。
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  computePropositionGranularity,
  computeRelationStructureGranularity,
  DEFAULT_GRANULARITY_CONFIG,
  GRANULARITY_STAGE,
  GRANULARITY_HINT_CODE,
} = require('../../../server/domain/granularity');

const EPS = 1e-9;

const ann = (start, end, primaryTypeId = 1, secondaryTypeId = null) => ({ start, end, primaryTypeId, secondaryTypeId });
const propVersion = (versionId, annotations) => ({ versionId, annotations });
const rel = (typeCode, endpoints) => ({ typeCode, endpoints });
const P = (ref) => ({ kind: 'PROPOSITION', ref });
const R = (ref) => ({ kind: 'RELATION', ref });
const relVersion = (versionId, relations) => ({ versionId, relations });

const REPORT_FIELDS = [
  'algorithmVersion',
  'blocking',
  'detail',
  'diffPercent',
  'exceeded',
  'hintCode',
  'pairs',
  'sourceWeights',
  'stage',
  'thresholdPercent',
  'weights',
  'weightsNormalized',
];

// ---------------------------------------------------------------------------
// 常量与默认配置
// ---------------------------------------------------------------------------

test('DEFAULT_GRANULARITY_CONFIG / GRANULARITY_STAGE / GRANULARITY_HINT_CODE 逐字冻结', () => {
  assert.deepEqual(DEFAULT_GRANULARITY_CONFIG, {
    weights: { boundary: 0.4, label: 0.3, relationStructure: 0.3 },
    subWeights: { type: 0.4, direction: 0.3, arity: 0.15, nesting: 0.15 },
    thresholdPercent: 10,
    thetaMatch: 0.5,
    algorithmVersion: 'g1',
  });
  assert.deepEqual(GRANULARITY_STAGE, {
    PROPOSITION_STRUCTURE: 'PROPOSITION_STRUCTURE',
    RELATION_STRUCTURE: 'RELATION_STRUCTURE',
  });
  assert.equal(GRANULARITY_HINT_CODE, 'HINT_GRANULARITY_DIVERGENCE');
});

// ---------------------------------------------------------------------------
// 命题结构阶段
// ---------------------------------------------------------------------------

test('命题阶段：报告字段/权重归一/sourceWeights/weightsNormalized/relationStructure:null', () => {
  const report = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 10)]), propVersion(2, [ann(0, 10)])],
  });

  assert.deepEqual(Object.keys(report).sort(), REPORT_FIELDS);
  assert.equal(report.algorithmVersion, 'g1');
  assert.equal(report.stage, 'PROPOSITION_STRUCTURE');
  assert.equal(report.thresholdPercent, 10);
  assert.equal(report.blocking, false);
  assert.equal(report.hintCode, null);
  assert.equal(report.exceeded, false);
  assert.equal(report.diffPercent, 0);

  // 权重归一：0.4/0.7、0.3/0.7、0
  assert.ok(Math.abs(report.weights.boundary - 0.4 / 0.7) < EPS);
  assert.ok(Math.abs(report.weights.label - 0.3 / 0.7) < EPS);
  assert.equal(report.weights.relationStructure, 0);
  assert.deepEqual(report.sourceWeights, { boundary: 0.4, label: 0.3, relationStructure: 0.3 });
  assert.equal(report.weightsNormalized, true);

  assert.equal(report.pairs.length, 1);
  assert.deepEqual(Object.keys(report.pairs[0]).sort(), ['baseVersionId', 'components', 'diffPercent', 'exceeded', 'otherVersionId']);
  assert.equal(report.pairs[0].baseVersionId, 1);
  assert.equal(report.pairs[0].otherVersionId, 2);
  assert.deepEqual(report.pairs[0].components, { boundary: 0, label: 0, relationStructure: null });
  assert.deepEqual(report.detail, { matchedCount: 1, unmatchedBase: 0, unmatchedOther: 0 });
});

test('命题阶段：相同版本 diffPercent=0 / exceeded=false / hintCode=null / blocking=false；交换版本对称', () => {
  const a = propVersion(1, [ann(0, 10, 1, 2), ann(12, 20, 3, null)]);
  const b = propVersion(2, [ann(0, 9, 1, 3), ann(12, 20, 3, null)]);

  const ab = computePropositionGranularity({ versions: [a, b] });
  const ba = computePropositionGranularity({ versions: [b, a] });

  assert.ok(ab.diffPercent > 0);
  assert.ok(Math.abs(ab.diffPercent - ba.diffPercent) < EPS);
  assert.ok(Math.abs(ab.pairs[0].components.boundary - ba.pairs[0].components.boundary) < EPS);
  assert.ok(Math.abs(ab.pairs[0].components.label - ba.pairs[0].components.label) < EPS);
  assert.equal(ab.blocking, false);

  // 完全相同 → 0
  const same = computePropositionGranularity({ versions: [a, a] });
  assert.equal(same.diffPercent, 0);
  assert.equal(same.exceeded, false);
  assert.equal(same.hintCode, null);
  assert.equal(same.blocking, false);
});

test('命题阶段：IoU ≥ thetaMatch(0.5) 才匹配（0.5 边界算匹配）', () => {
  // IoU = 5/10 = 0.5 → 匹配
  const boundaryMatch = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 10)]), propVersion(2, [ann(0, 5)])],
  });
  assert.equal(boundaryMatch.detail.matchedCount, 1);
  assert.equal(boundaryMatch.pairs[0].components.boundary, 50); // 1 - 0.5 = 0.5 → 50

  // IoU = 4/10 = 0.4 < 0.5 → 不匹配（两侧各按 1 计 → 100）
  const notMatched = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 10)]), propVersion(2, [ann(0, 4)])],
  });
  assert.equal(notMatched.detail.matchedCount, 0);
  assert.equal(notMatched.detail.unmatchedBase, 1);
  assert.equal(notMatched.detail.unmatchedOther, 1);
  assert.equal(notMatched.pairs[0].components.boundary, 100);

  // thetaMatch 可配置
  const strict = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 10)]), propVersion(2, [ann(0, 9)])],
    config: { thetaMatch: 0.95 },
  });
  assert.equal(strict.detail.matchedCount, 0);
  assert.equal(strict.pairs[0].components.boundary, 100);
});

test('命题阶段：标签匹配成本（全同 0 / 仅主同 0.5 / 其余 1）', () => {
  const base = propVersion(1, [ann(0, 10, 1, 2)]);
  const same = computePropositionGranularity({ versions: [base, propVersion(2, [ann(0, 10, 1, 2)])] });
  assert.equal(same.pairs[0].components.label, 0);

  const samePrimary = computePropositionGranularity({ versions: [base, propVersion(2, [ann(0, 10, 1, 9)])] });
  assert.equal(samePrimary.pairs[0].components.label, 50);

  const otherPrimary = computePropositionGranularity({ versions: [base, propVersion(2, [ann(0, 10, 9, 2)])] });
  assert.equal(otherPrimary.pairs[0].components.label, 100);

  // 缺类型按不等处理
  const nullTypes = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 10, null, null)]), propVersion(2, [ann(0, 10, 1, null)])],
  });
  assert.equal(nullTypes.pairs[0].components.label, 100);
  const bothNull = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 10, null, null)]), propVersion(2, [ann(0, 10, null, null)])],
  });
  assert.equal(bothNull.pairs[0].components.label, 0);
});

test('命题阶段：保序 DP（base 2 条 / other 1 条 → 1 匹配 + 1 未匹配；未匹配按 1 计）', () => {
  const report = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 5), ann(6, 11)]), propVersion(2, [ann(0, 5)])],
  });
  assert.deepEqual(report.detail, { matchedCount: 1, unmatchedBase: 1, unmatchedOther: 0 });
  // boundary = (0 + 1) / (1 + 1) * 100 = 50
  assert.equal(report.pairs[0].components.boundary, 50);

  // other 为空 → 全部未匹配
  const emptyOther = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 5), ann(6, 11)]), propVersion(2, [])],
  });
  assert.deepEqual(emptyOther.detail, { matchedCount: 0, unmatchedBase: 2, unmatchedOther: 0 });
  assert.equal(emptyOther.pairs[0].components.boundary, 100);
});

test('命题阶段：diffPercent = 加权归一（10 不超、>10 超并给出 hintCode），blocking 恒 false', () => {
  const config = { weights: { boundary: 1, label: 0, relationStructure: 0 } }; // 归一后 boundary 权重 = 1

  // 1 - 9/10 = 0.1 → diffPercent ≈ 10（不超阈值）
  const atThreshold = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 10)]), propVersion(2, [ann(0, 9)])],
    config,
  });
  assert.ok(Math.abs(atThreshold.diffPercent - 10) < 1e-6);
  assert.equal(atThreshold.exceeded, false);
  assert.equal(atThreshold.hintCode, null);

  // 1 - 8.999/10 = 0.1001 → diffPercent ≈ 10.01 > 10（超阈值提示）
  const aboveThreshold = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 10)]), propVersion(2, [ann(0, 8.999)])],
    config,
  });
  assert.ok(aboveThreshold.diffPercent > 10);
  assert.ok(Math.abs(aboveThreshold.diffPercent - 10.01) < 1e-6);
  assert.equal(aboveThreshold.exceeded, true);
  assert.equal(aboveThreshold.hintCode, 'HINT_GRANULARITY_DIVERGENCE');
  assert.equal(aboveThreshold.blocking, false);

  // 默认权重下加权：boundary 50 且 label 100 → 0.4/0.7*50 + 0.3/0.7*100
  const weighted = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 10, 1, null)]), propVersion(2, [ann(0, 5, 9, null)])],
  });
  assert.equal(weighted.pairs[0].components.boundary, 50);
  assert.equal(weighted.pairs[0].components.label, 100);
  const expected = 50 * (0.4 / 0.7) + 100 * (0.3 / 0.7);
  assert.ok(Math.abs(weighted.diffPercent - expected) < 1e-9);
  assert.equal(weighted.exceeded, expected > 10);
});

test('pairs：base = versions[0]（不重排）、length = max(0, n-1)、单版本/空版本空 pairs', () => {
  const v1 = propVersion(1, [ann(0, 10)]);
  const v2 = propVersion(2, [ann(0, 10)]);
  const v3 = propVersion(3, [ann(0, 3)]);

  const multi = computePropositionGranularity({ versions: [v1, v2, v3] });
  assert.equal(multi.pairs.length, 2);
  assert.equal(multi.pairs[0].baseVersionId, 1);
  assert.equal(multi.pairs[0].otherVersionId, 2);
  assert.equal(multi.pairs[1].baseVersionId, 1);
  assert.equal(multi.pairs[1].otherVersionId, 3);
  assert.equal(multi.diffPercent, Math.max(...multi.pairs.map((p) => p.diffPercent)));
  assert.equal(multi.exceeded, multi.pairs.some((p) => p.exceeded));

  const single = computePropositionGranularity({ versions: [v1] });
  assert.deepEqual(single.pairs, []);
  assert.equal(single.diffPercent, 0);
  assert.equal(single.exceeded, false);
  assert.equal(single.hintCode, null);
  assert.deepEqual(single.detail, { matchedCount: 0, unmatchedBase: 0, unmatchedOther: 0 });

  const empty = computePropositionGranularity({ versions: [] });
  assert.deepEqual(empty.pairs, []);
  assert.equal(empty.diffPercent, 0);
  assert.equal(empty.exceeded, false);
  assert.equal(empty.blocking, false);
});

test('config 局部覆盖：weights/subWeights 部分字段回退默认；weightsNormalized 反映归一前后是否不同', () => {
  // 仅覆盖 boundary：label 回退默认 0.3
  const partial = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 10)]), propVersion(2, [ann(0, 10)])],
    config: { weights: { boundary: 0.5 } },
  });
  assert.deepEqual(partial.sourceWeights, { boundary: 0.5, label: 0.3, relationStructure: 0.3 });
  assert.ok(Math.abs(partial.weights.boundary - 0.5 / 0.8) < EPS);
  assert.ok(Math.abs(partial.weights.label - 0.3 / 0.8) < EPS);
  assert.equal(partial.weightsNormalized, true);

  // 配置值即归一值 → weightsNormalized = false
  const alreadyNormalized = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 10)]), propVersion(2, [ann(0, 10)])],
    config: { weights: { boundary: 0.5, label: 0.5, relationStructure: 0 } },
  });
  assert.deepEqual(alreadyNormalized.weights, { boundary: 0.5, label: 0.5, relationStructure: 0 });
  assert.equal(alreadyNormalized.weightsNormalized, false);

  // algorithmVersion / thresholdPercent 透传
  const custom = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 10)]), propVersion(2, [ann(0, 3)])],
    config: { algorithmVersion: 'g2', thresholdPercent: 5 },
  });
  assert.equal(custom.algorithmVersion, 'g2');
  assert.equal(custom.thresholdPercent, 5);
  assert.equal(custom.exceeded, true);
});

// ---------------------------------------------------------------------------
// 关系结构阶段
// ---------------------------------------------------------------------------

test('关系阶段：weights {0,0,1}、boundary/label 为 null、subWeights 归一、sourceWeights 保留原值', () => {
  const report = computeRelationStructureGranularity({
    versions: [relVersion(1, [rel('S', [P('p1'), P('p2')])]), relVersion(2, [rel('S', [P('p1'), P('p2')])])],
    baselinePropSetId: 7,
  });

  assert.deepEqual(Object.keys(report).sort(), REPORT_FIELDS);
  assert.equal(report.stage, 'RELATION_STRUCTURE');
  assert.deepEqual(report.weights, { boundary: 0, label: 0, relationStructure: 1 });
  assert.deepEqual(report.sourceWeights, { boundary: 0.4, label: 0.3, relationStructure: 0.3 });
  assert.equal(report.weightsNormalized, true);
  assert.deepEqual(report.pairs[0].components, { boundary: null, label: null, relationStructure: 0 });
  assert.equal(report.diffPercent, 0);
  assert.equal(report.exceeded, false);
  assert.equal(report.hintCode, null);
  assert.equal(report.blocking, false);
  assert.deepEqual(report.detail, { matchedCount: 1, unmatchedBase: 0, unmatchedOther: 0 });
});

test('关系阶段：类型/方向/元数/嵌套子权重（40/30/5/15 分）', () => {
  // 类型不同（S vs A，端点相同）→ type 1 * 0.4 = 0.4 → 40
  const typeDiff = computeRelationStructureGranularity({
    versions: [relVersion(1, [rel('S', [P('p1'), P('p2')])]), relVersion(2, [rel('A', [P('p1'), P('p2')])])],
    baselinePropSetId: 1,
  });
  assert.equal(typeDiff.detail.matchedCount, 1);
  assert.ok(Math.abs(typeDiff.pairs[0].components.relationStructure - 40) < 1e-9);

  // 方向反向（同类型 S，端点顺序相反）→ direction 1 * 0.3 = 30
  const directionDiff = computeRelationStructureGranularity({
    versions: [relVersion(1, [rel('S', [P('p1'), P('p2')])]), relVersion(2, [rel('S', [P('p2'), P('p1')])])],
    baselinePropSetId: 1,
  });
  assert.ok(Math.abs(directionDiff.pairs[0].components.relationStructure - 30) < 1e-9);

  // 元数不同（J 2 元 vs 3 元，端点相似度 2/3 ≥ 0.5 匹配）→ arity (1/3) * 0.15 = 0.05 → 5
  const arityDiff = computeRelationStructureGranularity({
    versions: [
      relVersion(1, [rel('J', [P('p1'), P('p2')])]),
      relVersion(2, [rel('J', [P('p1'), P('p2'), P('p3')])]),
    ],
    baselinePropSetId: 1,
  });
  assert.ok(Math.abs(arityDiff.pairs[0].components.relationStructure - 5) < 1e-9);

  // 嵌套不同（J 命题端点 vs J 含关系端点）→ nesting 1 * 0.15 = 15
  const nestingDiff = computeRelationStructureGranularity({
    versions: [
      relVersion(1, [rel('J', [P('p1'), P('p2'), P('p3')])]),
      relVersion(2, [rel('J', [P('p1'), P('p2'), R('r1')])]),
    ],
    baselinePropSetId: 1,
  });
  assert.ok(Math.abs(nestingDiff.pairs[0].components.relationStructure - 15) < 1e-9);

  // 完全不同的关系（端点不相似）→ 不匹配 → 100
  const unmatched = computeRelationStructureGranularity({
    versions: [relVersion(1, [rel('S', [P('p1'), P('p2')])]), relVersion(2, [rel('M', [P('p8'), P('p9')])])],
    baselinePropSetId: 1,
  });
  assert.deepEqual(unmatched.detail, { matchedCount: 0, unmatchedBase: 1, unmatchedOther: 1 });
  assert.equal(unmatched.pairs[0].components.relationStructure, 100);
  assert.equal(unmatched.exceeded, true);
  assert.equal(unmatched.hintCode, 'HINT_GRANULARITY_DIVERGENCE');
});

test('关系阶段：subWeights 局部覆盖与归一（type+direction 归一为各 0.5）', () => {
  const report = computeRelationStructureGranularity({
    versions: [relVersion(1, [rel('S', [P('p1'), P('p2')])]), relVersion(2, [rel('A', [P('p1'), P('p2')])])],
    baselinePropSetId: 1,
    config: { subWeights: { type: 1, direction: 1, arity: 0, nesting: 0 } },
  });
  // 归一后 type = 0.5 → 差异 50
  assert.ok(Math.abs(report.pairs[0].components.relationStructure - 50) < 1e-9);
  assert.deepEqual(report.sourceWeights, { boundary: 0.4, label: 0.3, relationStructure: 0.3 });
});

test('两阶段共用：相邻命题区间不做 IoU 匹配以外的隐式四舍五入（diffPercent 原值）', () => {
  const report = computePropositionGranularity({
    versions: [propVersion(1, [ann(0, 10, 1, null)]), propVersion(2, [ann(0, 8, 1, null)])],
  });
  // 1 - 0.8 = 0.2 → boundary 20（浮点原值），加权后 diffPercent 为原值不取整
  assert.ok(Math.abs(report.pairs[0].components.boundary - 20) < 1e-9);
  const expected = report.pairs[0].components.boundary * report.weights.boundary;
  assert.equal(report.diffPercent, expected);
});
