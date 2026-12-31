/**
 * 原文渲染（P2 `SourcePane` 用；把 `renderedSourceHtml` 的标记算法抽为纯函数便于单测）
 *
 * 结构口径（与旧页 `renderedSourceHtml` 一致，保证 `selectionToOffset` 的 `<p>` 间 +1 规则可复用）：
 * - 原文按 `\n` 拆行，每行一个 `<p>`；行内高亮用 `<mark>`；
 * - 命题区间（UTF-16 `[start,end)`）标 `source-mark`，选中项加 `selected`；
 * - 全文检索命中标 `keyword-match`，当前命中加 `current`；
 * - 输出 HTML 已转义，可直接 `v-html`。
 */
import { utf16Length, findAllRanges } from './charIndex.js';

/**
 * HTML 转义
 * @param {string} s
 * @returns {string}
 */
export function escapeHtml(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 生成原文 HTML（每行一个 `<p>`，高亮用 `<mark>`）。
 * @param {{sourceText?:string, propositions?:Array<{propCode?:string,start?:number,end?:number,text?:string}>, highlightedKeys?:string[]|Set<string>, query?:string, activeIndex?:number}} input
 * @returns {string}
 */
export function buildSourceHtml(input = {}) {
  const sourceText = typeof input.sourceText === 'string' ? input.sourceText : '';
  const total = utf16Length(sourceText);
  if (!total) return '';
  const propositions = Array.isArray(input.propositions) ? input.propositions : [];
  const highlighted = input.highlightedKeys instanceof Set
    ? input.highlightedKeys
    : new Set(Array.isArray(input.highlightedKeys) ? input.highlightedKeys : []);

  const marks = [];
  propositions.forEach((p, index) => {
    const key = (p && p.propCode) || 'p' + (index + 1);
    let start = p && typeof p.start === 'number' ? p.start : null;
    let end = p && typeof p.end === 'number' ? p.end : null;
    if (start === null || end === null || !(end > start)) {
      const quote = p && (p.sourceQuote || p.text);
      if (typeof quote !== 'string' || !quote) return;
      const pos = sourceText.indexOf(quote);
      if (pos < 0) return;
      start = pos;
      end = pos + utf16Length(quote);
    }
    if (start < 0 || end > total || end <= start) return;
    marks.push({
      start,
      end,
      cls: 'source-mark' + (highlighted.has(key) ? ' selected' : ''),
      attrs: ' data-mark-number="' + escapeHtml(key) + '" data-prop-code="' + escapeHtml(key) + '"',
      priority: 2
    });
  });

  const query = typeof input.query === 'string' ? input.query.trim() : '';
  if (query) {
    const matches = findAllRanges(sourceText, query);
    matches.forEach((range, index) => {
      marks.push({
        start: range.start,
        end: range.end,
        cls: 'keyword-match' + (index === input.activeIndex ? ' current' : ''),
        attrs: ' data-search-index="' + index + '"',
        priority: 1
      });
    });
  }

  const lines = sourceText.split('\n');
  if (!marks.length) return lines.map(line => '<p>' + escapeHtml(line) + '</p>').join('');

  const events = [];
  marks.forEach(mark => {
    events.push({ pos: mark.start, kind: 'open', mark });
    events.push({ pos: mark.end, kind: 'close', mark });
  });
  events.sort((a, b) => {
    if (a.pos !== b.pos) return a.pos - b.pos;
    if (a.kind !== b.kind) return a.kind === 'close' ? -1 : 1;
    if (a.kind === 'open') return (b.mark.priority || 0) - (a.mark.priority || 0);
    return (a.mark.priority || 0) - (b.mark.priority || 0);
  });

  let html = '';
  let last = 0;
  events.forEach(ev => {
    if (ev.pos > last) html += escapeHtml(sourceText.slice(last, ev.pos));
    if (ev.kind === 'open') html += '<mark class="' + ev.mark.cls + '"' + ev.mark.attrs + '>';
    else html += '</mark>';
    last = ev.pos;
  });
  if (last < total) html += escapeHtml(sourceText.slice(last));
  return html.split('\n').map(line => '<p>' + line + '</p>').join('');
}
