'use strict';

/**
 * tests/unit/domain/relationKey.test.js —— T4 RelationKeyPolicy / computeKey（判重键公式）
 * 依据：docs/specs/kernel-domain.md §3.7、§5；KD-Q3 §3.3 C（BR-39）。
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { RelationKeyPolicy, computeKey, RelationValidator } = require('../../../server/domain/relation');

const P = (ref) => ({ kind: 'PROPOSITION', ref });
const R = (ref) => ({ kind: 'RELATION', ref });

const GUIDELINE = {
  relationTypes: [
    { code: 'S', minArity: 2, maxArity: 2, ordered: true },
    { code: 'A', minArity: 2, maxArity: 2, ordered: true },
    { code: 'M', minArity: 2, maxArity: null, ordered: false },
    { code: 'J', minArity: 2, maxArity: null, ordered: false },
    { code: 'I', minArity: 2, maxArity: null, ordered: false },
  ],
};

test('键格式：typeCode|refs（示例 S|p1|p2、A|p3|r1、J|p2|p4|p5）', () => {
  assert.equal(computeKey('S', [P('p1'), P('p2')]), 'S|p1|p2');
  assert.equal(computeKey('A', [P('p3'), R('r1')]), 'A|p3|r1');
  assert.equal(computeKey('J', [P('p2'), P('p4'), P('p5')]), 'J|p2|p4|p5');
  assert.equal(computeKey('S', [P('p1'), P('p2')], GUIDELINE), 'S|p1|p2');
  // 字符串端点亦可（内部端点引用）
  assert.equal(computeKey('S', ['p1', 'p2']), 'S|p1|p2');
});

test('S/A 有序（顺序敏感）：S|p1|p2 !== S|p2|p1', () => {
  assert.equal(computeKey('S', [P('p1'), P('p2')]), 'S|p1|p2');
  assert.equal(computeKey('S', [P('p2'), P('p1')]), 'S|p2|p1');
  assert.notEqual(computeKey('S', [P('p1'), P('p2')]), computeKey('S', [P('p2'), P('p1')]));
  assert.notEqual(computeKey('A', [P('p1'), P('p2')]), computeKey('A', [P('p2'), P('p1')]));
});

test('J/M/I 无序（端点排序，含 JS 字符串序：p10 在 p2 前）', () => {
  assert.equal(computeKey('J', [P('p5'), P('p2'), P('p4')]), 'J|p2|p4|p5');
  assert.equal(computeKey('J', [P('p2'), P('p4'), P('p5')]), 'J|p2|p4|p5');
  assert.equal(computeKey('M', [P('p3'), P('p1')]), 'M|p1|p3');
  assert.equal(computeKey('M', [P('p1'), P('p3')]), 'M|p1|p3');
  assert.equal(computeKey('I', [P('p2'), P('p1')]), 'I|p1|p2');
  assert.equal(computeKey('I', [P('p1'), P('p2')]), 'I|p1|p2');

  // 'p10' < 'p2'（JS 默认字符串排序，稳定）
  assert.equal(computeKey('J', [P('p2'), P('p10')]), 'J|p10|p2');
  assert.equal(computeKey('J', [P('p10'), P('p2')]), 'J|p10|p2');
});

test('重复端点保留（J/M/I 多重集端点仍按排序拼接）', () => {
  assert.equal(computeKey('J', [P('p1'), P('p1')]), 'J|p1|p1');
  assert.equal(computeKey('M', [P('p2'), P('p1'), P('p1')]), 'M|p1|p1|p2');
  assert.equal(computeKey('I', [P('p1'), P('p2')]), 'I|p1|p2');
});

test('I 的“片段对多重集”不进入 dedupKey（键只含类型 + 无序命题对）', () => {
  // 同类型同端点集，无论输入携带多少额外信息（如表达式/片段），键完全一致
  const withExpression = RelationKeyPolicy.keyOf('I', [P('p1'), P('p2')], GUIDELINE);
  assert.equal(withExpression, 'I|p1|p2');
  assert.equal(computeKey('I', [P('p2'), P('p1')], GUIDELINE), withExpression);
});

test('guideline 缺省或未含类型定义 → 回退内置元数据（S/A 有序 2 元、J/M/I 无序 ≥2）', () => {
  assert.equal(computeKey('S', [P('p2'), P('p1')], undefined), 'S|p2|p1');
  assert.equal(computeKey('J', [P('p2'), P('p1')], undefined), 'J|p1|p2');

  const partialGuide = { relationTypes: [{ code: 'S', minArity: 2, maxArity: 2, ordered: true }] };
  assert.equal(computeKey('J', [P('p3'), P('p1')], partialGuide), 'J|p1|p3');
  assert.equal(computeKey('S', [P('p1'), P('p2')], partialGuide), 'S|p1|p2');
});

test('guideline 可覆盖有序性（ordered 以指南元数据为准）', () => {
  const customGuide = { relationTypes: [{ code: 'S', minArity: 2, maxArity: 2, ordered: false }] };
  assert.equal(computeKey('S', [P('p2'), P('p1')], customGuide), 'S|p1|p2');
  assert.equal(computeKey('S', [P('p1'), P('p2')], customGuide), 'S|p1|p2');
});

test('computeKey 与 RelationKeyPolicy.keyOf 一致；RelationValidator.computeKey 委托同一实现', () => {
  const cases = [
    ['S', [P('p1'), P('p2')], undefined],
    ['A', [P('p3'), R('r1')], GUIDELINE],
    ['J', [P('p5'), P('p2'), P('p4')], GUIDELINE],
    ['I', [P('p9'), P('p1')], undefined],
  ];
  for (const [typeCode, endpoints, guideline] of cases) {
    const a = computeKey(typeCode, endpoints, guideline);
    const b = RelationKeyPolicy.keyOf(typeCode, endpoints, guideline);
    const c = RelationValidator.computeKey(typeCode, endpoints, guideline);
    assert.equal(a, b);
    assert.equal(a, c);
  }
  assert.equal(typeof RelationKeyPolicy.keyOf, 'function');
  assert.equal(RelationValidator.computeKey, computeKey);
});

test('非法入参 → TypeError（typeCode 缺失 / 端点非法）', () => {
  assert.throws(() => computeKey('', [P('p1'), P('p2')]), TypeError);
  assert.throws(() => computeKey(undefined, [P('p1')]), TypeError);
  assert.throws(() => computeKey('S', [{ kind: 'PROPOSITION' }]), TypeError);
  assert.throws(() => computeKey('S', [null, P('p1')]), TypeError);
});
