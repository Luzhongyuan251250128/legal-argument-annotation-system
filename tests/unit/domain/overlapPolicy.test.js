'use strict';

/**
 * tests/unit/domain/overlapPolicy.test.js —— T3 OverlapPolicy（BR-23 命题不重叠 + 区间/原句校验）
 * 依据：docs/specs/kernel-domain.md §3.6、§5；KD-Q3 §3.3 D；用例 02（TC-UC06-03 / TC-UC11-04 边界）。
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { OverlapPolicy, CharRange } = require('../../../server/domain/proposition');

// 'abcde😀fghij'：0..4 = abcde，5..6 = 😀，7..11 = fghij（UTF-16 长度 12）
const SOURCE_TEXT = 'abcde😀fghij';
const DOC = { sourceText: SOURCE_TEXT, reasonStart: 1, reasonEnd: 11, textLengthUtf16: CharRange.utf16Length(SOURCE_TEXT) };

test('checkCandidate: 通过 → { ok:true, conflictPropCodes:[], reason:null, range:null }', () => {
  const result = OverlapPolicy.checkCandidate({ start: 1, end: 3, text: 'bc' }, DOC);
  assert.deepEqual(result, { ok: true, conflictPropCodes: [], reason: null, range: null });

  // start === reasonStart 与 end === reasonEnd 均通过
  assert.equal(OverlapPolicy.checkCandidate({ start: 1, end: 2, text: 'b' }, DOC).ok, true);
  assert.equal(OverlapPolicy.checkCandidate({ start: 9, end: 11, text: 'hi' }, DOC).ok, true);
  // emoji 按码元切片通过
  assert.equal(OverlapPolicy.checkCandidate({ start: 5, end: 7, text: '😀' }, DOC).ok, true);
});

test('checkCandidate: 区间非法 → VALIDATION_OUT_OF_RANGE（非整数/零长/负区间/越界/reason 边界）', () => {
  const cases = [
    { start: 3, end: 3, text: '' }, // 零长
    { start: 5, end: 3, text: '' }, // 负区间
    { start: 0, end: 2, text: 'ab' }, // start < reasonStart
    { start: 9, end: 12, text: 'hij' }, // end > reasonEnd（= reasonEnd + 1）
    { start: 1.5, end: 3, text: 'x' }, // 非整数
    { start: 1, end: '3', text: 'bc' },
    { start: -1, end: 2, text: 'x' },
  ];
  for (const candidate of cases) {
    const result = OverlapPolicy.checkCandidate(candidate, DOC);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'VALIDATION_OUT_OF_RANGE');
    assert.deepEqual(result.conflictPropCodes, []);
    assert.deepEqual(result.range, { start: candidate.start, end: candidate.end });
  }

  // 文本长度小于 reasonEnd 时，end > textLengthUtf16 亦为越界
  const tightDoc = { sourceText: 'abc', reasonStart: 0, reasonEnd: 3, textLengthUtf16: 2 };
  assert.equal(OverlapPolicy.checkCandidate({ start: 0, end: 3, text: 'abc' }, tightDoc).reason, 'VALIDATION_OUT_OF_RANGE');
});

test('checkCandidate: 非原文切片 → VALIDATION_NOT_VERBATIM', () => {
  const result = OverlapPolicy.checkCandidate({ start: 1, end: 4, text: 'bcd!' }, DOC);
  assert.deepEqual(result, { ok: false, conflictPropCodes: [], reason: 'VALIDATION_NOT_VERBATIM', range: { start: 1, end: 4 } });

  // 拆代理对：半个代理单元 ≠ 完整 emoji
  assert.equal(OverlapPolicy.checkCandidate({ start: 5, end: 6, text: '😀' }, DOC).reason, 'VALIDATION_NOT_VERBATIM');
  // 空白不同亦不相等
  assert.equal(OverlapPolicy.checkCandidate({ start: 1, end: 4, text: 'b c' }, DOC).reason, 'VALIDATION_NOT_VERBATIM');
  // 缺 text → 非原句
  assert.equal(OverlapPolicy.checkCandidate({ start: 1, end: 4 }, DOC).reason, 'VALIDATION_NOT_VERBATIM');
});

test('checkCandidate: 与既有命题重叠 → VALIDATION_OVERLAP，conflictPropCodes 列出全部重叠 propCode（相接不算）', () => {
  const existing = [
    { propCode: 'p1', start: 1, end: 3 },
    { propCode: 'p2', start: 6, end: 8 },
    { propCode: 'p3', start: 2, end: 4 },
  ];

  // 与 p1、p3 重叠
  const overlapped = OverlapPolicy.checkCandidate({ start: 2, end: 5, text: 'cde' }, DOC, existing);
  assert.equal(overlapped.ok, false);
  assert.equal(overlapped.reason, 'VALIDATION_OVERLAP');
  assert.deepEqual(overlapped.conflictPropCodes, ['p1', 'p3']);
  assert.deepEqual(overlapped.range, { start: 2, end: 5 });

  // 相接不算重叠：[3,6) 与 p1[1,3) 相接、与 p2[6,8) 相接 → 通过
  const adjacentOk = OverlapPolicy.checkCandidate({ start: 3, end: 6, text: SOURCE_TEXT.slice(3, 6) }, DOC, [
    { propCode: 'p1', start: 1, end: 3 },
    { propCode: 'p2', start: 6, end: 8 },
  ]);
  assert.deepEqual(adjacentOk, { ok: true, conflictPropCodes: [], reason: null, range: null });

  // 相同区间重叠（与 p1 区间完全相同，且与 p3[2,4) 交叉）
  const same = OverlapPolicy.checkCandidate({ start: 1, end: 3, text: 'bc' }, DOC, existing);
  assert.equal(same.reason, 'VALIDATION_OVERLAP');
  assert.deepEqual(same.conflictPropCodes, ['p1', 'p3']);

  // existing 缺省为空数组
  assert.equal(OverlapPolicy.checkCandidate({ start: 1, end: 3, text: 'bc' }, DOC).ok, true);
});

test('checkCandidate: 判定顺序（越界 → 非原句 → 重叠）', () => {
  const existing = [{ propCode: 'p1', start: 0, end: 12 }];
  // 同时越界且重叠 → 越界优先
  assert.equal(OverlapPolicy.checkCandidate({ start: 9, end: 12, text: 'zzz' }, DOC, existing).reason, 'VALIDATION_OUT_OF_RANGE');
  // 区间合法、文本不符且重叠 → 非原句优先
  assert.equal(OverlapPolicy.checkCandidate({ start: 1, end: 3, text: 'zz' }, DOC, existing).reason, 'VALIDATION_NOT_VERBATIM');
});

test('assertValidForLock: 批量校验不抛异常，返回 ConflictResult', () => {
  const valid = [
    { propCode: 'p1', start: 1, end: 3, text: 'bc' },
    { propCode: 'p2', start: 3, end: 5, text: 'de' }, // 与 p1 相接
    { propCode: 'p3', start: 5, end: 7, text: '😀' },
  ];
  assert.deepEqual(OverlapPolicy.assertValidForLock(valid, DOC), { ok: true, conflictPropCodes: [], reason: null, range: null });
  assert.deepEqual(OverlapPolicy.assertValidForLock([], DOC), { ok: true, conflictPropCodes: [], reason: null, range: null });

  // 越界
  const outOfRange = OverlapPolicy.assertValidForLock([{ propCode: 'p1', start: 0, end: 2, text: 'ab' }], DOC);
  assert.equal(outOfRange.ok, false);
  assert.equal(outOfRange.reason, 'VALIDATION_OUT_OF_RANGE');
  assert.deepEqual(outOfRange.range, { start: 0, end: 2 });

  // 非原句
  const notVerbatim = OverlapPolicy.assertValidForLock([{ propCode: 'p1', start: 1, end: 3, text: 'XX' }], DOC);
  assert.equal(notVerbatim.ok, false);
  assert.equal(notVerbatim.reason, 'VALIDATION_NOT_VERBATIM');

  // 命题间重叠（p1 与 p3 重叠；p2 与两者均相接）
  const overlapping = OverlapPolicy.assertValidForLock(
    [
      { propCode: 'p1', start: 1, end: 4, text: 'bcd' },
      { propCode: 'p2', start: 4, end: 5, text: 'e' },
      { propCode: 'p3', start: 2, end: 4, text: 'cd' },
    ],
    DOC
  );
  assert.equal(overlapping.ok, false);
  assert.equal(overlapping.reason, 'VALIDATION_OVERLAP');
  assert.deepEqual(overlapping.conflictPropCodes, ['p1', 'p3']);
  assert.deepEqual(overlapping.range, { start: 2, end: 4 });

  // 优先级：即使后项非原句，先报越界（第一阶段）
  const priority = OverlapPolicy.assertValidForLock(
    [
      { propCode: 'p1', start: 1, end: 3, text: 'bc' },
      { propCode: 'p2', start: 9, end: 12, text: 'hij' },
    ],
    DOC
  );
  assert.equal(priority.reason, 'VALIDATION_OUT_OF_RANGE');
});

test('isOverlapping / conflicts（下标升序，相接不算）', () => {
  assert.equal(OverlapPolicy.isOverlapping({ start: 0, end: 5 }, { start: 5, end: 10 }), false);
  assert.equal(OverlapPolicy.isOverlapping({ start: 0, end: 5 }, { start: 4, end: 6 }), true);

  const existing = [
    { start: 0, end: 2 },
    { start: 1, end: 3 }, // 与候选 [3,5) 相接
    { start: 3, end: 6 },
    { start: 10, end: 12 },
    { start: 4, end: 5 },
  ];
  assert.deepEqual(OverlapPolicy.conflicts({ start: 3, end: 5 }, existing), [2, 4]);
  assert.deepEqual(OverlapPolicy.conflicts({ start: 6, end: 9 }, existing), []);
  assert.deepEqual(OverlapPolicy.conflicts({ start: 0, end: 12 }, existing), [0, 1, 2, 3, 4]);
  assert.deepEqual(OverlapPolicy.conflicts({ start: 0, end: 1 }, []), []);
});
