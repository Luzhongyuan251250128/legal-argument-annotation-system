/**
 * domain/charIndex.js 单测（T3 验收）
 * 口径：UTF-16 码元闭开区间 [start,end)，与 JS 字符串下标一致（SRS D10、KD-Q2 2.1、spec §4.3）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  utf16Length,
  sliceByRange,
  isValidRange,
  rangesOverlap,
  clampRange,
  offsetToRange,
  findAllRanges,
  selectionToOffset
} from '../domain/charIndex.js';

/* ------------------------------------------------------------------ DOM 替身 */

function pNode(id) {
  const p = { id, closest: sel => (sel === 'p' ? p : null) };
  return p;
}

function textNode(text, p) {
  return {
    textContent: text,
    parentElement: p ? { closest: sel => (sel === 'p' ? p : null) } : null
  };
}

/** paragraphGroups：每个元素是一个段落内的文本节点文本数组 */
function buildDom(paragraphGroups) {
  const nodes = [];
  paragraphGroups.forEach((texts, index) => {
    const p = pNode(index);
    texts.forEach(text => nodes.push(textNode(text, p)));
  });
  const container = { contains: node => nodes.includes(node) };
  const doc = {
    createTreeWalker: () => {
      let i = -1;
      return {
        get currentNode() { return nodes[i]; },
        nextNode() { i += 1; return i < nodes.length ? nodes[i] : null; }
      };
    }
  };
  return { nodes, container, env: { document: doc, NodeFilter: { SHOW_TEXT: 4 } } };
}

function selectionOf(startNode, startOffset, endNode, endOffset, collapsed = false) {
  return {
    rangeCount: 1,
    isCollapsed: collapsed,
    getRangeAt: () => ({ startContainer: startNode, startOffset, endContainer: endNode, endOffset })
  };
}

/* ------------------------------------------------------------------ 基础函数 */

test('utf16Length 等价 str.length（非字符串按 0）', () => {
  assert.equal(utf16Length('abc'), 3);
  assert.equal(utf16Length(''), 0);
  assert.equal(utf16Length('😀'), 2);
  assert.equal(utf16Length(null), 0);
  assert.equal(utf16Length(undefined), 0);
});

test('代理对/emoji：一个 emoji 占 2 码元，"a😀b" 中 emoji 为 [1,3)', () => {
  assert.equal('😀'.length, 2);
  const text = 'a😀b';
  assert.equal(utf16Length(text), 4);
  assert.ok(isValidRange({ start: 1, end: 3 }, utf16Length(text)));
  assert.equal(sliceByRange(text, { start: 1, end: 3 }), '😀');
  assert.equal(sliceByRange(text, { start: 0, end: 1 }), 'a');
  assert.equal(sliceByRange(text, { start: 3, end: 4 }), 'b');
  // 边界落在代理对中间：严格相等自然判失败（不新增错误码）
  assert.notEqual(sliceByRange(text, { start: 1, end: 2 }), '😀');
});

test('sliceByRange 回环：source.slice(start,end) === 选中文本', () => {
  const source = '张三以非法占有为目的，秘密窃取他人财物，数额较大。';
  const start = source.indexOf('秘密窃取他人财物');
  const end = start + '秘密窃取他人财物'.length;
  assert.equal(sliceByRange(source, { start, end }), '秘密窃取他人财物');
  assert.equal(source.slice(start, end), sliceByRange(source, { start, end }));
  // 含 emoji 的原文
  const withEmoji = '裁判理由：😀 行为人具有非法占有目的。';
  const emojiStart = withEmoji.indexOf('😀');
  assert.equal(sliceByRange(withEmoji, { start: emojiStart, end: emojiStart + 2 }), '😀');
  assert.equal(sliceByRange(withEmoji, { start: 0, end: utf16Length(withEmoji) }), withEmoji);
});

test('sliceByRange 空/非法入参返回空串（不抛错）', () => {
  assert.equal(sliceByRange('abc', null), '');
  assert.equal(sliceByRange('abc', { start: 0 }), '');
  assert.equal(sliceByRange(null, { start: 0, end: 1 }), '');
  assert.equal(sliceByRange('abc', { start: 2, end: 1 }), '');
});

test('isValidRange：整数且 0 <= start < end <= textLength', () => {
  const len = 10;
  assert.equal(isValidRange({ start: 0, end: 10 }, len), true);
  assert.equal(isValidRange({ start: 0, end: 5 }, len), true);
  assert.equal(isValidRange({ start: 9, end: 10 }, len), true);
  // 空区间
  assert.equal(isValidRange({ start: 5, end: 5 }, len), false);
  // 负区间
  assert.equal(isValidRange({ start: -1, end: 5 }, len), false);
  assert.equal(isValidRange({ start: -2, end: -1 }, len), false);
  // 反转
  assert.equal(isValidRange({ start: 6, end: 5 }, len), false);
  // 越界
  assert.equal(isValidRange({ start: 0, end: 11 }, len), false);
  assert.equal(isValidRange({ start: 10, end: 11 }, len), false);
  // 非整数/缺字段/非法长度
  assert.equal(isValidRange({ start: 0.5, end: 5 }, len), false);
  assert.equal(isValidRange({ start: 0, end: '5' }, len), false);
  assert.equal(isValidRange(null, len), false);
  assert.equal(isValidRange({ start: 0, end: 5 }, -1), false);
  assert.equal(isValidRange({ start: 0, end: 5 }, 0), false);
});

test('rangesOverlap：端点相接不算重叠，包含/相交算重叠', () => {
  assert.equal(rangesOverlap({ start: 0, end: 5 }, { start: 5, end: 10 }), false, '[0,5) 与 [5,10) 不重叠');
  assert.equal(rangesOverlap({ start: 5, end: 10 }, { start: 0, end: 5 }), false);
  assert.equal(rangesOverlap({ start: 0, end: 6 }, { start: 5, end: 10 }), true);
  assert.equal(rangesOverlap({ start: 2, end: 3 }, { start: 0, end: 10 }), true, '包含');
  assert.equal(rangesOverlap({ start: 0, end: 10 }, { start: 2, end: 3 }), true);
  assert.equal(rangesOverlap({ start: 1, end: 4 }, { start: 1, end: 4 }), true, '完全相同');
  assert.equal(rangesOverlap({ start: 0, end: 2 }, { start: 3, end: 4 }), false, '分离');
  assert.equal(rangesOverlap(null, { start: 0, end: 1 }), false);
});

test('clampRange：钳制到 [0,textLength] 且 start <= end（与抽取前 showExtraction 一致）', () => {
  assert.deepEqual(clampRange({ start: -5, end: 3 }, 10), { start: 0, end: 3 });
  assert.deepEqual(clampRange({ start: 2, end: 99 }, 10), { start: 2, end: 10 });
  assert.deepEqual(clampRange({ start: 8, end: 3 }, 10), { start: 8, end: 8 });
  assert.deepEqual(clampRange({ start: 0, end: 0 }, 10), { start: 0, end: 0 });
  assert.deepEqual(clampRange({ start: -3, end: -1 }, 10), { start: 0, end: 0 });
  assert.deepEqual(clampRange({ start: 5, end: 6 }, 0), { start: 0, end: 0 });
  assert.deepEqual(clampRange(null, 10), { start: 0, end: 0 });
});

test('offsetToRange：合法返回区间，非法返回 null', () => {
  assert.deepEqual(offsetToRange(1, 3, 4), { start: 1, end: 3 });
  assert.equal(offsetToRange(3, 3, 4), null);
  assert.equal(offsetToRange(1, 5, 4), null);
  assert.equal(offsetToRange(-1, 2, 4), null);
  assert.equal(offsetToRange(1.5, 3, 4), null);
});

test('findAllRanges：全文检索命中的 UTF-16 偏移（含重复命中与 emoji）', () => {
  assert.deepEqual(findAllRanges('abcabc', 'bc'), [{ start: 1, end: 3 }, { start: 4, end: 6 }]);
  assert.deepEqual(findAllRanges('abcabc', ''), []);
  assert.deepEqual(findAllRanges('abc', 'zz'), []);
  const text = 'a😀b😀c';
  assert.deepEqual(findAllRanges(text, '😀'), [{ start: 1, end: 3 }, { start: 4, end: 6 }]);
  assert.equal(sliceByRange(text, findAllRanges(text, '😀')[0]), '😀');
  // 大小写不敏感（与抽取前 doSourceSearch 一致）
  assert.deepEqual(findAllRanges('AxBxa', 'x'), [{ start: 1, end: 2 }, { start: 3, end: 4 }]);
});

/* ------------------------------------------------------------------ DOM 选区 → 偏移 */

test('selectionToOffset：单段内选区', () => {
  const dom = buildDom([['abcdef']]);
  const node = dom.nodes[0];
  const range = selectionToOffset(dom.container, selectionOf(node, 1, node, 4), dom.env);
  assert.deepEqual(range, { start: 1, end: 4 });
});

test('selectionToOffset：跨 <p> 时 index += 1（保留抽取前 DOM 规则）', () => {
  const dom = buildDom([['abcd'], ['efgh']]);
  const [first, second] = dom.nodes;
  // 第一段偏移 2 → 第二段偏移 2：第一段长 4，跨段 +1 → 5，再加 2 → 7
  const range = selectionToOffset(dom.container, selectionOf(first, 2, second, 2), dom.env);
  assert.deepEqual(range, { start: 2, end: 7 });
});

test('selectionToOffset：同段内多文本节点累加', () => {
  const dom = buildDom([['abc', 'def']]);
  const [a, b] = dom.nodes;
  const range = selectionToOffset(dom.container, selectionOf(a, 1, b, 2), dom.env);
  assert.deepEqual(range, { start: 1, end: 5 });
});

test('selectionToOffset：折叠/空选区/起止颠倒/容器外/缺环境均返回 null', () => {
  const dom = buildDom([['abcdef']]);
  const node = dom.nodes[0];
  assert.equal(selectionToOffset(dom.container, selectionOf(node, 1, node, 4, true), dom.env), null);
  assert.equal(selectionToOffset(dom.container, { rangeCount: 0 }, dom.env), null);
  assert.equal(selectionToOffset(dom.container, selectionOf(node, 3, node, 3), dom.env), null);
  assert.equal(selectionToOffset(dom.container, selectionOf(node, 4, node, 1), dom.env), null);
  const outsider = textNode('zzz', pNode(9));
  assert.equal(selectionToOffset(dom.container, selectionOf(outsider, 0, outsider, 1), dom.env), null);
  assert.equal(selectionToOffset(null, selectionOf(node, 1, node, 2), dom.env), null);
  assert.equal(selectionToOffset(dom.container, selectionOf(node, 1, node, 2), { document: null }), null);
});

test('selectionToOffset：emoji 选区偏移与 slice 一致', () => {
  const dom = buildDom([['a😀b']]);
  const node = dom.nodes[0];
  const range = selectionToOffset(dom.container, selectionOf(node, 1, node, 3), dom.env);
  assert.deepEqual(range, { start: 1, end: 3 });
  assert.equal(sliceByRange(node.textContent, range), '😀');
});
