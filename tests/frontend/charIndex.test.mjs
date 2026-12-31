/**
 * tests/frontend/charIndex.test.mjs —— L5 前端/字符索引对齐（ESM，qa-verify 所有；P4/T11）
 *
 * 依据：docs/specs/qa-verify.md §3 L5 行（`tests/frontend/charIndex.test.mjs` 以 ESM
 *      `import '../../frontend/domain/charIndex.js'` 与 `tests/unit/domain/charRange.test.js` 共享向量逐项一致；
 *      只做 FE↔BE 共享向量对齐与旧文书回归，不复制前端单测）、KD-Q2 2.1（共享向量表）、
 *      SRS D10 / 设计 §6.8.4（UTF-16 码元闭开区间 [start,end)）、
 *      database/fixtures/legacy-docs.sample.json（P1 旧文书回归样例；纯 JSON 不连库）。
 *
 * 口径：
 *   1) 共享向量表与 `tests/unit/domain/charRange.test.js` 完全同源（同输入同期望），既断 FE 输出，
 *      也与 BE `server/domain/proposition.CharRange` 逐项比对（对齐断言）；
 *   2) 旧文书回归：`sourceText.slice(startIndex,endIndex) === text`、`utf16Length(sourceText) === textLengthUtf16`、
 *      命题区间合法且两两不重叠（0 切片漂移）；已知漂移见样例 `_meta.knownDrift`，不写入通过口径；
 *   3) 零外部依赖、不连库、不使用 `.env`；`skip`/`todo` 不计通过。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

import {
  utf16Length,
  sliceByRange,
  isValidRange,
  rangesOverlap,
  clampRange,
  offsetToRange,
  findAllRanges,
} from '../../frontend/domain/charIndex.js';

const require = createRequire(import.meta.url);
const { CharRange } = require('../../server/domain/proposition/index.js');

const SAMPLE_URL = new URL('../../database/fixtures/legacy-docs.sample.json', import.meta.url);

/** 共享向量（与 tests/unit/domain/charRange.test.js 同源；BE 侧同名向量在单测中逐项断言）。 */
const UTF16_LENGTH_VECTORS = [
  ['😀', 2],
  ['a😀b', 4],
  ['', 0],
  ['全角ＡＢ', 4],
  ['𠮷', 2],
  ['a\uD83D\uDE00b', 4],
];

const IS_VALID_RANGE_VECTORS = [
  // [range, textLength, expected]
  [{ start: 0, end: 5 }, 10, true],
  [{ start: 5, end: 10 }, 10, true], // end = maxEnd
  [{ start: 0, end: 0 }, 10, false], // 零长
  [{ start: 5, end: 3 }, 10, false], // 负区间
  [{ start: -1, end: 3 }, 10, false],
  [{ start: 0, end: 11 }, 10, false], // 越界
  [{ start: 0.5, end: 5 }, 10, false], // 非整数
  [{ start: 0, end: '5' }, 10, false],
  [null, 10, false],
  [{ start: NaN, end: 5 }, 10, false],
  // 代理对/emoji/全角边界向量（'a😀b' 长度 4）
  [{ start: 0, end: 1 }, 4, true], // 'a'
  [{ start: 1, end: 3 }, 4, true], // '😀'
  [{ start: 3, end: 4 }, 4, true], // 'b'
  [{ start: 1, end: 2 }, 4, true], // 码元层面合法（落点在代理对中间）
  [{ start: 0, end: 5 }, 4, false],
  [{ start: 0, end: 2 }, 4, true], // '全角ＡＢ' 长度 4
];

const OVERLAP_VECTORS = [
  // [a, b, expected]
  [{ start: 0, end: 5 }, { start: 5, end: 10 }, false], // 端点相接不算重叠
  [{ start: 5, end: 10 }, { start: 0, end: 5 }, false],
  [{ start: 0, end: 5 }, { start: 4, end: 10 }, true], // 交叉
  [{ start: 0, end: 10 }, { start: 2, end: 4 }, true], // 包含
  [{ start: 2, end: 4 }, { start: 0, end: 10 }, true],
  [{ start: 0, end: 5 }, { start: 0, end: 5 }, true], // 相同
  [{ start: 0, end: 1 }, { start: 1, end: 2 }, false], // [0,1)+[1,2)
];

const SLICE_VECTORS = [
  ['abcde😀fghij', { start: 0, end: 5 }, 'abcde'],
  ['abcde😀fghij', { start: 5, end: 7 }, '😀'],
  ['abcde😀fghij', { start: 7, end: 12 }, 'fghij'],
  ['abcde😀fghij', { start: 5, end: 6 }, '\uD83D'], // 边界落在代理对中间 → 半个代理单元
];

test('L5-01 utf16Length 共享向量：FE 与 BE（CharRange.utf16Length）逐项一致', () => {
  for (const [text, expected] of UTF16_LENGTH_VECTORS) {
    assert.equal(utf16Length(text), expected, `FE utf16Length(${JSON.stringify(text)}) 应为 ${expected}`);
    assert.equal(
      CharRange.utf16Length(text),
      expected,
      `BE CharRange.utf16Length(${JSON.stringify(text)}) 应为 ${expected}`,
    );
    assert.equal(utf16Length(text), CharRange.utf16Length(text), `FE/BE 在 ${JSON.stringify(text)} 上不一致`);
  }
  // FE 对非字符串返回 0（纯函数容错口径；BE 抛出 TypeError，属各自既有语义，不作为共享向量）
  assert.equal(utf16Length(null), 0);
  assert.equal(utf16Length(undefined), 0);
  assert.equal(utf16Length(123), 0);
});

test('L5-02 isValidRange 共享向量：FE 与 BE 逐项一致（零长/负区间/越界/非整数/代理对边界）', () => {
  for (const [range, textLength, expected] of IS_VALID_RANGE_VECTORS) {
    const label = `isValidRange(${JSON.stringify(range)}, ${textLength})`;
    assert.equal(isValidRange(range, textLength), expected, `FE ${label} 应为 ${expected}`);
    assert.equal(CharRange.isValidRange(range, textLength), expected, `BE ${label} 应为 ${expected}`);
    assert.equal(isValidRange(range, textLength), CharRange.isValidRange(range, textLength), `FE/BE ${label} 不一致`);
  }
  // 代理对半区间：码元层面合法（落点在代理对中间），与 BE 一致
  assert.equal(isValidRange({ start: 1, end: 2 }, utf16Length('a😀b')), true);
  assert.equal(CharRange.isValidRange({ start: 1, end: 2 }, CharRange.utf16Length('a😀b')), true);
  // 非数值 textLength
  assert.equal(isValidRange({ start: 0, end: 1 }, NaN), false);
  assert.equal(isValidRange({ start: 0, end: 1 }, -1), false);
});

test('L5-03 rangesOverlap / CharRange.overlaps 共享向量逐项一致（端点相接不算重叠）', () => {
  for (const [a, b, expected] of OVERLAP_VECTORS) {
    const label = `overlap(${JSON.stringify(a)}, ${JSON.stringify(b)})`;
    assert.equal(rangesOverlap(a, b), expected, `FE ${label} 应为 ${expected}`);
    assert.equal(CharRange.overlaps(a, b), expected, `BE ${label} 应为 ${expected}`);
    assert.equal(rangesOverlap(a, b), CharRange.overlaps(a, b), `FE/BE ${label} 不一致`);
  }
  // 非法入参：FE 返回 false（不重叠）
  assert.equal(rangesOverlap(null, { start: 0, end: 1 }), false);
  assert.equal(rangesOverlap({ start: 0, end: 1 }, null), false);
});

test('L5-04 sliceByRange 共享向量：严格等于 String.prototype.slice(start,end)（含代理对中间落点）', () => {
  for (const [text, range, expected] of SLICE_VECTORS) {
    assert.equal(sliceByRange(text, range), expected, `FE sliceByRange(${JSON.stringify(range)}) 应为 ${JSON.stringify(expected)}`);
    assert.equal(
      text.slice(range.start, range.end),
      expected,
      `JS slice(${range.start},${range.end}) 应等于期望切片（UTF-16 码元口径）`,
    );
    if (typeof CharRange.slice === 'function') {
      assert.equal(
        CharRange.slice(text, range),
        expected,
        `BE CharRange.slice(${JSON.stringify(range)}) 应为 ${JSON.stringify(expected)}`,
      );
    }
  }
  // 非法入参：FE 返回空串（不抛错，调用方先 isValidRange）
  assert.equal(sliceByRange(null, { start: 0, end: 1 }), '');
  assert.equal(sliceByRange('abc', null), '');
  // 未钳制：与 String.prototype.slice 一致（不含 isValidRange 校验）
  assert.equal(sliceByRange('abc', { start: 0, end: 99 }), 'abc');
});

test('L5-05 clampRange / offsetToRange / findAllRanges 基础口径（FE 纯函数自检，不复制前端单测）', () => {
  assert.deepEqual(clampRange({ start: -5, end: 99 }, 10), { start: 0, end: 10 });
  assert.deepEqual(clampRange({ start: 8, end: 2 }, 10), { start: 8, end: 8 });
  assert.deepEqual(clampRange(null, 10), { start: 0, end: 0 });
  assert.equal(clampRange({ start: 0, end: 5 }, null).end, 0);

  assert.deepEqual(offsetToRange(1, 3, 4), { start: 1, end: 3 });
  assert.equal(offsetToRange(1, 1, 4), null);
  assert.equal(offsetToRange(0, 5, 4), null);

  const text = 'a😀a😀';
  // 命中长度为查询串的 UTF-16 码元数（'😀' 2 码元 → 命中 [1,3) 与 [4,6)）
  assert.deepEqual(findAllRanges(text, '😀'), [
    { start: 1, end: 3 },
    { start: 4, end: 6 },
  ]);
  assert.deepEqual(findAllRanges(text, 'A'), [
    { start: 0, end: 1 },
    { start: 3, end: 4 },
  ]);
  assert.deepEqual(findAllRanges(text, ''), []);
});

test('L5-06 旧文书回归（database/fixtures/legacy-docs.sample.json）：0 切片漂移、长度一致、命题区间合法且两两不重叠', () => {
  const raw = fs.readFileSync(SAMPLE_URL, 'utf8');
  const sample = JSON.parse(raw);
  assert.ok(Array.isArray(sample.documents) && sample.documents.length === 3, '样例应含 3 份旧文书（documentId 9001–9003）');

  let checkedPropositions = 0;
  for (const doc of sample.documents) {
    assert.equal(typeof doc.sourceText, 'string', `doc#${doc.documentId} 应有 sourceText`);
    assert.equal(
      utf16Length(doc.sourceText),
      doc.textLengthUtf16,
      `doc#${doc.documentId}：utf16Length(sourceText)=${utf16Length(doc.sourceText)} 应等于 textLengthUtf16=${doc.textLengthUtf16}`,
    );
    assert.equal(CharRange.utf16Length(doc.sourceText), doc.textLengthUtf16, 'BE 侧长度应同样一致');
    assert.equal(isValidRange({ start: doc.reasonStart, end: doc.reasonEnd }, doc.textLengthUtf16), true, `doc#${doc.documentId} 理由区间应合法`);

    const props = Array.isArray(doc.propositions) ? doc.propositions : [];
    assert.ok(props.length > 0, `doc#${doc.documentId} 应含命题样例`);
    for (const prop of props) {
      const range = { start: prop.startIndex, end: prop.endIndex };
      assert.equal(
        isValidRange(range, doc.textLengthUtf16),
        true,
        `doc#${doc.documentId} ${prop.propCode} 区间 [${range.start},${range.end}) 应合法（0 ≤ start < end ≤ ${doc.textLengthUtf16}）`,
      );
      assert.equal(
        sliceByRange(doc.sourceText, range),
        prop.text,
        `doc#${doc.documentId} ${prop.propCode}：sliceByRange 应严格等于 text（0 切片漂移）`,
      );
      assert.equal(
        doc.sourceText.slice(range.start, range.end),
        prop.text,
        `doc#${doc.documentId} ${prop.propCode}：JS slice 应与 text 一致`,
      );
      checkedPropositions += 1;
    }
    // 命题两两不重叠（端点相接不算重叠）
    for (let i = 0; i < props.length; i += 1) {
      for (let j = i + 1; j < props.length; j += 1) {
        const a = { start: props[i].startIndex, end: props[i].endIndex };
        const b = { start: props[j].startIndex, end: props[j].endIndex };
        assert.equal(
          rangesOverlap(a, b),
          false,
          `doc#${doc.documentId} 命题 ${props[i].propCode} 与 ${props[j].propCode} 不应重叠`,
        );
      }
    }
  }
  assert.equal(checkedPropositions, 11, '三份样例合计应校验 11 条命题（4 + 3 + 4）');
});
