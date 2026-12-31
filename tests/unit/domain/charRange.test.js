'use strict';

/**
 * tests/unit/domain/charRange.test.js —— T3 CharRange（UTF-16 码元闭开区间 [start,end)）
 * 依据：docs/specs/kernel-domain.md §3.6、§5；KD-Q2 §2.1 共享向量（前端 charIndex 复用同表）。
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { CharRange } = require('../../../server/domain/proposition');

test('utf16Length: 按 UTF-16 码元计数（"😀".length === 2、"a😀b".length === 4）', () => {
  assert.equal(CharRange.utf16Length('😀'), 2);
  assert.equal(CharRange.utf16Length('a😀b'), 4);
  assert.equal(CharRange.utf16Length(''), 0);
  assert.equal(CharRange.utf16Length('全角ＡＢ'), 4);
  assert.equal(CharRange.utf16Length('𠮷'), 2); // 生僻字代理对
  assert.equal(CharRange.utf16Length('a\uD83D\uDE00b'), 4);
  assert.throws(() => CharRange.utf16Length(null), TypeError);
});

test('isValidRange: 整数且 minStart <= start < end <= maxEnd；零长/负区间/越界/非整数 → false', () => {
  assert.equal(CharRange.isValidRange({ start: 0, end: 5 }, 10), true);
  assert.equal(CharRange.isValidRange({ start: 5, end: 10 }, 10), true); // end = maxEnd
  assert.equal(CharRange.isValidRange({ start: 0, end: 0 }, 10), false); // 零长
  assert.equal(CharRange.isValidRange({ start: 5, end: 3 }, 10), false); // 负区间
  assert.equal(CharRange.isValidRange({ start: -1, end: 3 }, 10), false);
  assert.equal(CharRange.isValidRange({ start: 0, end: 11 }, 10), false); // 越界
  assert.equal(CharRange.isValidRange({ start: 0.5, end: 5 }, 10), false); // 非整数
  assert.equal(CharRange.isValidRange({ start: 0, end: '5' }, 10), false);
  assert.equal(CharRange.isValidRange(null, 10), false);
  assert.equal(CharRange.isValidRange({ start: NaN, end: 5 }, 10), false);

  // bounds 对象（minStart 用于 reason_start 下界）
  assert.equal(CharRange.isValidRange({ start: 3, end: 10 }, { minStart: 3, maxEnd: 10 }), true); // start = minStart
  assert.equal(CharRange.isValidRange({ start: 2, end: 10 }, { minStart: 3, maxEnd: 10 }), false);
  assert.equal(CharRange.isValidRange({ start: 3, end: 11 }, { minStart: 3, maxEnd: 10 }), false); // end = reasonEnd + 1
  assert.equal(CharRange.isValidRange({ start: 3, end: 10 }, { maxEnd: 10 }), true); // minStart 缺省 0

  assert.throws(() => CharRange.isValidRange({ start: 0, end: 1 }, null), TypeError);
});

test('isValidRange: 代理对/emoji/全角边界向量（共享向量表）', () => {
  const text = 'a😀b';
  const len = CharRange.utf16Length(text);
  assert.equal(len, 4);
  assert.equal(CharRange.isValidRange({ start: 0, end: 1 }, len), true); // 'a'
  assert.equal(CharRange.isValidRange({ start: 1, end: 3 }, len), true); // '😀'
  assert.equal(CharRange.isValidRange({ start: 3, end: 4 }, len), true); // 'b'
  assert.equal(CharRange.isValidRange({ start: 1, end: 2 }, len), true); // 码元层面合法（落点在代理对中间）
  assert.equal(CharRange.isValidRange({ start: 0, end: 5 }, len), false);
  assert.equal(CharRange.isValidRange({ start: 0, end: 2 }, CharRange.utf16Length('全角ＡＢ')), true);
});

test('overlaps: 端点相接不算重叠；交叉/包含/相同 → true', () => {
  assert.equal(CharRange.overlaps({ start: 0, end: 5 }, { start: 5, end: 10 }), false); // 相接
  assert.equal(CharRange.overlaps({ start: 5, end: 10 }, { start: 0, end: 5 }), false);
  assert.equal(CharRange.overlaps({ start: 0, end: 5 }, { start: 4, end: 10 }), true); // 交叉
  assert.equal(CharRange.overlaps({ start: 0, end: 10 }, { start: 2, end: 4 }), true); // 包含
  assert.equal(CharRange.overlaps({ start: 2, end: 4 }, { start: 0, end: 10 }), true);
  assert.equal(CharRange.overlaps({ start: 0, end: 5 }, { start: 0, end: 5 }), true); // 相同
  assert.equal(CharRange.overlaps({ start: 0, end: 1 }, { start: 1, end: 2 }), false); // [0,1)+[1,2)
});

test('slice / matchesSource: 纯码元切片，严格相等（拆代理对自然失败）', () => {
  const text = 'abcde😀fghij';
  assert.equal(CharRange.slice(text, { start: 0, end: 5 }), 'abcde');
  assert.equal(CharRange.slice(text, { start: 5, end: 7 }), '😀');
  assert.equal(CharRange.slice(text, { start: 7, end: 12 }), 'fghij');

  assert.equal(CharRange.matchesSource(text, { start: 5, end: 7 }, '😀'), true);
  assert.equal(CharRange.matchesSource(text, { start: 1, end: 3 }, 'bc'), true);

  // 边界落在代理对中间：slice 得到半个代理单元，与完整 emoji 不相等
  assert.equal(CharRange.slice(text, { start: 5, end: 6 }), '\uD83D');
  assert.equal(CharRange.matchesSource(text, { start: 5, end: 6 }, '😀'), false);
  assert.equal(CharRange.matchesSource(text, { start: 5, end: 7 }, '😁'), false);

  // 空白敏感
  assert.equal(CharRange.matchesSource('a b', { start: 0, end: 3 }, 'a b'), true);
  assert.equal(CharRange.matchesSource('a b', { start: 0, end: 3 }, 'a  b'), false);

  // 非法区间 → false
  assert.equal(CharRange.matchesSource(text, { start: 5, end: 5 }, ''), false);
  assert.equal(CharRange.matchesSource(text, { start: -1, end: 2 }, 'ab'), false);
  assert.equal(CharRange.matchesSource(text, { start: 0, end: 99 }, text), false);
  assert.equal(CharRange.matchesSource(text, { start: 0, end: 1 }, 1), false);
});
