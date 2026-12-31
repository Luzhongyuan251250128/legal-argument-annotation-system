'use strict';

/**
 * 字符索引纯函数（UTF-16 码元闭开区间 `[start, end)`；见 docs/specs/kernel-domain.md §3.6、KD-Q2 §2.1）。
 *
 * 与前端 `frontend/domain/charIndex.js` 独立实现，互不 require，只共享 `[start,end)` 契约与边界向量。
 * 禁止用码点数（`Array.from(...).length`）或 SQL `CHAR_LENGTH/SUBSTRING` 计算/校验索引。
 */

/**
 * UTF-16 码元数（`text.length`）。
 * @param {string} text
 * @returns {number}
 */
function utf16Length(text) {
  if (typeof text !== 'string') throw new TypeError('CharRange.utf16Length(text) requires a string');
  return text.length;
}

/**
 * 区间是否合法：整数、`minStart <= start < end <= maxEnd`（零长/负区间/越界/非整数一律 false）。
 * @param {{ start: number, end: number }} range
 * @param {number|{ minStart?: number, maxEnd: number }} bounds 数字等同 `{ minStart: 0, maxEnd: bounds }`
 * @returns {boolean}
 */
function isValidRange(range, bounds) {
  let minStart;
  let maxEnd;
  if (typeof bounds === 'number') {
    minStart = 0;
    maxEnd = bounds;
  } else if (bounds && typeof bounds === 'object') {
    minStart = bounds.minStart === undefined || bounds.minStart === null ? 0 : bounds.minStart;
    maxEnd = bounds.maxEnd;
  } else {
    throw new TypeError('CharRange.isValidRange(range, bounds) requires a number or { minStart?, maxEnd }');
  }
  if (!Number.isFinite(minStart) || !Number.isFinite(maxEnd)) {
    throw new TypeError('CharRange.isValidRange(range, bounds) requires finite numeric bounds');
  }
  if (!range || typeof range !== 'object') return false;
  const { start, end } = range;
  if (!Number.isInteger(start) || !Number.isInteger(end)) return false;
  return minStart <= start && start < end && end <= maxEnd;
}

/**
 * 区间是否重叠：`a.start < b.end && b.start < a.end`；端点相接不算重叠。
 * @param {{ start: number, end: number }} a
 * @param {{ start: number, end: number }} b
 * @returns {boolean}
 */
function overlaps(a, b) {
  if (!a || !b) return false;
  return a.start < b.end && b.start < a.end;
}

/**
 * 纯码元切片。
 * @param {string} text
 * @param {{ start: number, end: number }} range
 * @returns {string}
 */
function slice(text, range) {
  if (typeof text !== 'string') throw new TypeError('CharRange.slice(text, range) requires a string');
  return text.slice(range.start, range.end);
}

/**
 * 原文严格相等校验：`sourceText.slice(start, end) === text`（区分代理对/空白）。
 * @param {string} sourceText
 * @param {{ start: number, end: number }} range
 * @param {string} text
 * @returns {boolean}
 */
function matchesSource(sourceText, range, text) {
  if (typeof sourceText !== 'string' || typeof text !== 'string') return false;
  if (!isValidRange(range, sourceText.length)) return false;
  return sourceText.slice(range.start, range.end) === text;
}

const CharRange = Object.freeze({ utf16Length, isValidRange, overlaps, slice, matchesSource });

module.exports = { CharRange, utf16Length, isValidRange, overlaps, slice, matchesSource };
