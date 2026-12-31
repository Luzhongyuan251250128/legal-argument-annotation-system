/**
 * LAAS 字符索引纯函数（P1 抽取自 frontend/index.html）
 *
 * 口径（SRS D10、设计 §6.8.4、KD-Q2 2.1、spec §4.3）：
 * - 偏移量是 JS 字符串的 UTF-16 码元下标，闭开区间 [start, end)，与 `sourceText.slice(start, end)` 严格一致；
 * - 增补平面字符（emoji/生僻字）占 2 个码元：`"😀".length === 2`，`"a😀b"` 中 emoji 为 [1,3)；
 * - 禁止 `Array.from(...).length` / 码点下标换算；边界落在代理对中间由 `sliceByRange` 严格相等自然判失败；
 * - 本文件为独立原生 ESM 实现，不 import `server/`，浏览器与 Node 均可直接使用。
 */

/**
 * UTF-16 码元长度（等价于 `str.length`）。
 * @param {string} str
 * @returns {number}
 */
export function utf16Length(str) {
  return typeof str === 'string' ? str.length : 0;
}

/**
 * 按闭开区间切片：`text.slice(range.start, range.end)`。
 * 调用方应先以 `isValidRange` 校验；本函数不做钳制（与 `String.prototype.slice` 语义一致）。
 * @param {string} text
 * @param {{start:number,end:number}} range
 * @returns {string}
 */
export function sliceByRange(text, range) {
  const source = typeof text === 'string' ? text : '';
  if (!range || typeof range.start !== 'number' || typeof range.end !== 'number') return '';
  return source.slice(range.start, range.end);
}

/**
 * 区间是否合法：整数且 `0 <= start < end <= textLength`（空区间、负区间、越界、非整数均判非法）。
 * @param {{start:number,end:number}} range
 * @param {number} textLength UTF-16 码元长度
 * @returns {boolean}
 */
export function isValidRange(range, textLength) {
  if (!range || typeof range !== 'object') return false;
  const { start, end } = range;
  if (typeof start !== 'number' || typeof end !== 'number') return false;
  if (!Number.isInteger(start) || !Number.isInteger(end)) return false;
  if (typeof textLength !== 'number' || !Number.isFinite(textLength) || textLength < 0) return false;
  return start >= 0 && start < end && end <= textLength;
}

/**
 * 两个区间是否重叠：`a.start < b.end && b.start < a.end`（端点相接 `[0,5)` 与 `[5,10)` 不算重叠）。
 * @param {{start:number,end:number}} a
 * @param {{start:number,end:number}} b
 * @returns {boolean}
 */
export function rangesOverlap(a, b) {
  if (!a || !b || typeof a.start !== 'number' || typeof a.end !== 'number'
    || typeof b.start !== 'number' || typeof b.end !== 'number') return false;
  return a.start < b.end && b.start < a.end;
}

/**
 * 把区间钳制到 `[0, textLength]` 且 `start <= end`（容错展示用；校验仍走 `isValidRange`）。
 * 与抽取前 `showExtraction` 的钳制顺序等价。
 * @param {{start:number,end:number}} range
 * @param {number} textLength
 * @returns {{start:number,end:number}}
 */
export function clampRange(range, textLength) {
  const len = typeof textLength === 'number' && Number.isFinite(textLength) ? Math.max(0, textLength) : 0;
  const rawStart = range && typeof range.start === 'number' && Number.isFinite(range.start) ? range.start : 0;
  const rawEnd = range && typeof range.end === 'number' && Number.isFinite(range.end) ? range.end : rawStart;
  const start = Math.min(Math.max(0, rawStart), len);
  const end = Math.min(Math.max(start, rawEnd), len);
  return { start, end };
}

/**
 * 把 `(start, end)` 转为合法区间；非法返回 `null`（等价 `isValidRange({start,end}, textLength) ? {start,end} : null`）。
 * @param {number} start
 * @param {number} end
 * @param {number} textLength
 * @returns {{start:number,end:number}|null}
 */
export function offsetToRange(start, end, textLength) {
  const range = { start, end };
  return isValidRange(range, textLength) ? range : null;
}

/**
 * 全文检索命中区间（`doSourceSearch` 的偏移换算集中到此处）。
 * 使用 `indexOf` 逐次前进，命中长度为查询串的 UTF-16 码元数（与抽取前 `doSourceSearch` 一致）。
 * @param {string} text 全文（原文按行 `join('\n')`）
 * @param {string} query 已 trim 的查询串
 * @returns {{start:number,end:number}[]}
 */
export function findAllRanges(text, query) {
  const source = typeof text === 'string' ? text : '';
  const q = typeof query === 'string' ? query : '';
  if (!q) return [];
  const len = utf16Length(source);
  const lower = source.toLowerCase();
  const lq = q.toLowerCase();
  const qLen = utf16Length(q);
  const matches = [];
  let pos = lower.indexOf(lq, 0);
  while (pos > -1) {
    const range = offsetToRange(pos, pos + qLen, len);
    if (range) matches.push(range);
    pos = lower.indexOf(lq, pos + qLen);
  }
  return matches;
}

/**
 * DOM 选区 → UTF-16 偏移区间（`getSelectionRange` 的 DOM 适配，抽取前规则原样保留）。
 *
 * 规则与 index.html:6423-6443 一致：按文本节点顺序累加 `textContent.length`，
 * 相邻 `<p>` 之间 `index += 1`（对应原文行的 `\n`）。
 * 已知漂移（spec §7.2 风险 3）：DOM 渲染结构（连续空行/空白折叠）与后端 `source_text`
 * 不完全一致时偏移可能漂移，P1 不改规则、只集中到此函数，待真实文书验证后再修。
 *
 * @param {Node} container 原文渲染容器（含 `<p>` 的文本节点树）
 * @param {Selection} selection 浏览器选区对象
 * @param {{document?:Document, NodeFilter?:object}} [env] 依赖注入（便于 Node 单测）
 * @returns {{start:number,end:number}|null} 合法返回闭开区间，否则 `null`
 */
export function selectionToOffset(container, selection, env) {
  if (!container || !selection || !selection.rangeCount || selection.isCollapsed) return null;
  const scope = env || {};
  const doc = scope.document || (typeof document !== 'undefined' ? document : null);
  const nodeFilter = scope.NodeFilter || (typeof NodeFilter !== 'undefined' ? NodeFilter : null);
  const showText = (nodeFilter && nodeFilter.SHOW_TEXT) || 4;
  if (!doc || typeof doc.createTreeWalker !== 'function') return null;

  const range = selection.getRangeAt(0);
  if (!range || !range.startContainer || !range.endContainer) return null;
  if (typeof container.contains === 'function'
    && (!container.contains(range.startContainer) || !container.contains(range.endContainer))) return null;

  const walker = doc.createTreeWalker(container, showText);
  let index = 0;
  let start = null;
  let end = null;
  let prevP = null;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const parent = node.parentElement;
    const p = parent && typeof parent.closest === 'function' ? parent.closest('p') : null;
    if (prevP && p && p !== prevP) index += 1;
    if (node === range.startContainer) start = index + range.startOffset;
    if (node === range.endContainer) end = index + range.endOffset;
    index += utf16Length(node.textContent);
    if (p) prevP = p;
  }
  if (start === null || end === null || start >= end) return null;
  return { start, end };
}
