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

// ---------------------------------------------------------------------------
// T11（P4）教学复用回归：F3/F4（UC-11/UC-12）与教学（UC-16～18）同一 compute* 函数
// 依据：docs/specs/kernel-domain.md §3.9 / §5、docs/plans/kernel-domain.md T11、
//       decided-baseline U-02、设计 6-2（:614-629）与 6.8.4。
// ---------------------------------------------------------------------------

const PROPOSITION_COMPARE_FIELDS = [
  'algorithmVersion',
  'blocking',
  'detail',
  'diffPercent',
  'exceeded',
  'hintCode',
  'sourceWeights',
  'stage',
  'thresholdPercent',
  'weights',
  'weightsNormalized',
];

test('T11 教学复用（命题阶段）：与 F3/F4 同一函数、同输入逐字段一致（仅 versionId 透传差异）', () => {
  const annotations = [ann(0, 10, 1, 5), ann(12, 30, 2, null)];
  const otherAnnotations = [ann(0, 10, 1, 5)];

  // UC-11 命题裁定工作台（F3/F4）入参：数字 versionId（adjudication/service computePropositionHint）
  const f3 = computePropositionGranularity({
    versions: [propVersion(101, annotations), propVersion(102, otherAnnotations)],
  });
  // 教学入参：字符串 versionId、无 config（teaching/service machineDiff.toGranularityVersions）
  const teaching = computePropositionGranularity({
    versions: [
      { versionId: 'standard', annotations },
      { versionId: 'submission', annotations: otherAnnotations },
    ],
  });

  assert.deepEqual(Object.keys(teaching).sort(), REPORT_FIELDS);
  for (const field of PROPOSITION_COMPARE_FIELDS) {
    assert.deepEqual(teaching[field], f3[field], `教学与 F3/F4 的 ${field} 须逐字段一致`);
  }
  assert.deepEqual(teaching.pairs[0].components, f3.pairs[0].components);
  assert.equal(teaching.pairs[0].diffPercent, f3.pairs[0].diffPercent);
  assert.equal(teaching.pairs[0].exceeded, f3.pairs[0].exceeded);
  // 仅调用方透传的 versionId 进入 pairs[]：内核不加教学专用分支、不重排版本
  assert.equal(teaching.pairs[0].baseVersionId, 'standard');
  assert.equal(teaching.pairs[0].otherVersionId, 'submission');
  assert.equal(f3.pairs[0].baseVersionId, 101);
  assert.equal(f3.pairs[0].otherVersionId, 102);
  assert.equal(teaching.stage, GRANULARITY_STAGE.PROPOSITION_STRUCTURE);
  assert.equal(teaching.pairs[0].components.relationStructure, null);
  assert.strictEqual(teaching.blocking, false);
  // 同一输入重复调用结果一致（纯函数、无状态、无 I/O）
  assert.deepEqual(
    computePropositionGranularity({
      versions: [
        { versionId: 'standard', annotations },
        { versionId: 'submission', annotations: otherAnnotations },
      ],
    }),
    teaching,
  );
});

test('T11 教学复用（关系阶段）：同输入与 F3/F4 一致；baselinePropSetId 不改变结构分', () => {
  // 含嵌套端点（kind:'RELATION'）与 A/S 混合，模拟教学 toGranularityVersions 产出的关系版本
  const standardRelations = [rel('S', [P('p1'), P('p2')]), rel('A', [P('p2'), R('r1')])];
  const submissionRelations = [rel('S', [P('p1'), P('p2')]), rel('M', [P('p2'), R('r1')])];

  // UC-12 关系裁定工作台（F4）入参：数字 versionId + baselinePropSetId
  const f4 = computeRelationStructureGranularity({
    versions: [relVersion(201, standardRelations), relVersion(202, submissionRelations)],
    baselinePropSetId: 9,
  });
  // 教学入参：字符串 versionId、不传 baselinePropSetId（teaching/service 第 2001-2003 行）
  const teaching = computeRelationStructureGranularity({
    versions: [
      { versionId: 'standard', relations: standardRelations },
      { versionId: 'submission', relations: submissionRelations },
    ],
  });

  assert.deepEqual(Object.keys(teaching).sort(), REPORT_FIELDS);
  for (const field of PROPOSITION_COMPARE_FIELDS) {
    assert.deepEqual(teaching[field], f4[field], `教学与 F4 的 ${field} 须逐字段一致`);
  }
  assert.deepEqual(teaching.pairs[0].components, f4.pairs[0].components);
  assert.equal(teaching.stage, GRANULARITY_STAGE.RELATION_STRUCTURE);
  assert.deepEqual(teaching.weights, { boundary: 0, label: 0, relationStructure: 1 });
  assert.deepEqual(teaching.sourceWeights, { boundary: 0.4, label: 0.3, relationStructure: 0.3 });
  assert.equal(teaching.weightsNormalized, true);
  assert.equal(teaching.pairs[0].components.boundary, null);
  assert.equal(teaching.pairs[0].components.label, null);
  assert.strictEqual(teaching.blocking, false);
  // baselinePropSetId 只透传、不改变结构分（同版本但不同 baseline 结果相同）
  const withOtherBaseline = computeRelationStructureGranularity({
    versions: [{ versionId: 'standard', relations: standardRelations }, { versionId: 'submission', relations: submissionRelations }],
    baselinePropSetId: 12345,
  });
  assert.deepEqual(withOtherBaseline, teaching);
});

test('T11 回归：任意输入/配置下 blocking 恒 false（只提示不阻断），hintCode 仅常量或 null', () => {
  const cases = [
    // 相同版本：零差异、不提示
    { versions: [propVersion(1, [ann(0, 10)]), propVersion(2, [ann(0, 10)])] },
    // 明显超阈值（默认阈值 10）
    { versions: [propVersion(1, [ann(0, 10)]), propVersion(2, [ann(0, 1)])] },
    // 阈值下调到 0：任何差异都超阈值，仍不得阻断
    { versions: [propVersion(1, [ann(0, 10)]), propVersion(2, [ann(0, 1)])], config: { thresholdPercent: 0 } },
    // 仅标签权重：主类型全异
    {
      versions: [propVersion(1, [ann(0, 10, 1, null)]), propVersion(2, [ann(0, 10, 3, 4)])],
      config: { weights: { boundary: 0, label: 1, relationStructure: 0 } },
    },
    // 空版本 / 单版本 / 单版本空注解
    { versions: [] },
    { versions: [propVersion(1, [ann(0, 10)])] },
    { versions: [propVersion(1, [])] },
  ];

  for (const input of cases) {
    const report = computePropositionGranularity(input);
    assert.strictEqual(report.blocking, false, 'blocking 须为字面量 false');
    assert.ok(report.hintCode === null || report.hintCode === GRANULARITY_HINT_CODE);
    assert.equal(report.exceeded, report.hintCode === GRANULARITY_HINT_CODE);
    for (const pair of report.pairs) {
      assert.equal(pair.exceeded, pair.diffPercent > report.thresholdPercent);
    }
  }

  // 关系阶段超阈值场景：同样只提示不阻断（hintCode 命中唯一常量）
  const relReport = computeRelationStructureGranularity({
    versions: [relVersion(1, [rel('S', [P('p1'), P('p2')])]), relVersion(2, [rel('J', [P('p3'), P('p4'), P('p5')])])],
    config: { thresholdPercent: 1 },
  });
  assert.equal(relReport.exceeded, true);
  assert.strictEqual(relReport.blocking, false);
  assert.equal(relReport.hintCode, GRANULARITY_HINT_CODE);

  // 空关系版本（教学侧无关系时不调用关系阶段，但函数自身须稳健）
  const emptyRelations = computeRelationStructureGranularity({ versions: [{ versionId: 'standard', relations: [] }] });
  assert.deepEqual(emptyRelations.pairs, []);
  assert.strictEqual(emptyRelations.blocking, false);
  assert.equal(emptyRelations.hintCode, null);
});

test('T11 边界：granularity 不参与 RelationValidator / DiagramConsistencyChecker，且无教学专用分支/外部依赖', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const serverRoot = path.join(__dirname, '..', '..', '..', 'server');
  const readJs = (dir) =>
    fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.js'))
      .map((name) => ({ name, source: fs.readFileSync(path.join(dir, name), 'utf8') }));

  // 1) 差异度只作提示：relation/ 与 diagram/ 包不得引用 granularity（不进结构校验/图示一致性）
  for (const dir of ['relation', 'diagram']) {
    for (const { name, source } of readJs(path.join(serverRoot, 'domain', dir))) {
      assert.ok(!/granularity/i.test(source), `server/domain/${dir}/${name} 不得引用 granularity`);
    }
  }

  // 2) granularity 为纯函数：只 require 自身目录与 Node 内置，且不含教学分支/外部依赖
  for (const { name, source } of readJs(path.join(serverRoot, 'domain', 'granularity'))) {
    const targets = [...source.matchAll(/require\((['"])([^'"]+)\1\)/g)].map((m) => m[2]);
    for (const target of targets) {
      assert.ok(
        target.startsWith('./') || target.startsWith('node:'),
        `server/domain/granularity/${name} 不得依赖 ${target}`,
      );
    }
    assert.ok(!/teaching/i.test(source), `server/domain/granularity/${name} 不得含教学专用分支`);
  }

  // 3) kernel/ 同样不得含教学专用分支（教学只经 ports/domain 复用）
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walk(full);
      return entry.name.endsWith('.js') ? [full] : [];
    });
  for (const file of walk(path.join(serverRoot, 'kernel'))) {
    const source = fs.readFileSync(file, 'utf8');
    assert.ok(!/teaching/i.test(source), `${file} 不得含教学专用分支`);
    assert.ok(!/require\((['"])(mysql2|express)/.test(source), `${file} 不得依赖 mysql2/express`);
  }
});
