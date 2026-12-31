'use strict';

/**
 * BR-23 命题不得重叠（端点相接视为相邻、不算重叠）+ BR-21/22 区间与原句校验
 * （见 docs/specs/kernel-domain.md §3.6、KD-Q3 §3.3 D）。
 *
 * 领域层不抛 HTTP：返回 `ConflictResult = { ok, conflictPropCodes, reason, range }`，
 * 服务层据此构造 422 DomainError（data 形状归 backend）。
 * 本模块只校验区间/原句/命题间重叠，不负责类型校验（VALIDATION_TYPE_MISSING / VALIDATION_ELEMENT_TYPE_NOT_ALLOWED 归 service/FinalSetBuilder）。
 */

const { CharRange } = require('./charRange');

const REASON_OUT_OF_RANGE = 'VALIDATION_OUT_OF_RANGE';
const REASON_NOT_VERBATIM = 'VALIDATION_NOT_VERBATIM';
const REASON_OVERLAP = 'VALIDATION_OVERLAP';

/**
 * @param {boolean} ok
 * @param {string[]} conflictPropCodes
 * @param {string|null} reason
 * @param {{start:number,end:number}|null} range
 * @returns {{ ok: boolean, conflictPropCodes: string[], reason: string|null, range: {start:number,end:number}|null }}
 */
function result(ok, conflictPropCodes, reason, range) {
  return { ok, conflictPropCodes, reason, range };
}

/**
 * 区间是否满足 `reasonStart <= start < end <= reasonEnd` 且 `end <= textLengthUtf16`。
 * @param {any} range
 * @param {any} doc
 * @returns {boolean}
 */
function rangeAllowed(range, doc) {
  if (!range || !doc) return false;
  const { start, end } = range;
  if (!Number.isInteger(start) || !Number.isInteger(end)) return false;
  if (start < 0 || start >= end) return false;
  if (start < doc.reasonStart) return false;
  if (end > doc.reasonEnd) return false;
  if (end > doc.textLengthUtf16) return false;
  return true;
}

/**
 * 候选命题校验（判定顺序：越界 → 非原句 → 重叠）。
 * @param {{ start: number, end: number, text?: string, propCode?: string }} candidate
 * @param {{ sourceText: string, reasonStart: number, reasonEnd: number, textLengthUtf16: number }} doc
 * @param {Array<{ start: number, end: number, propCode?: string }>} [existing=[]]
 * @returns {{ ok: boolean, conflictPropCodes: string[], reason: string|null, range: {start:number,end:number}|null }}
 */
function checkCandidate(candidate, doc, existing = []) {
  const range = { start: candidate ? candidate.start : null, end: candidate ? candidate.end : null };

  // 1. 区间非法
  if (!rangeAllowed(candidate, doc)) {
    return result(false, [], REASON_OUT_OF_RANGE, range);
  }

  // 2. 非原文切片（严格相等）
  if (typeof candidate.text !== 'string' || doc.sourceText.slice(candidate.start, candidate.end) !== candidate.text) {
    return result(false, [], REASON_NOT_VERBATIM, range);
  }

  // 3. 与既有命题重叠（相接不算）
  const list = Array.isArray(existing) ? existing : [];
  const overlapCodes = [];
  const seen = new Set();
  let hasOverlap = false;
  for (const prop of list) {
    if (!prop || typeof prop !== 'object') continue;
    if (!CharRange.overlaps(candidate, prop)) continue;
    hasOverlap = true;
    const code = prop.propCode;
    if (code !== undefined && code !== null && !seen.has(code)) {
      seen.add(code);
      overlapCodes.push(code);
    }
  }
  if (hasOverlap) {
    return result(false, overlapCodes, REASON_OVERLAP, range);
  }

  // 4. 通过
  return result(true, [], null, null);
}

/**
 * 批量锁定校验（定版/提交前）：不抛异常，返回单个 `ConflictResult`；只校验区间/原句/命题间重叠。
 * 判定优先级：全部区间合法 → 全部原句一致 → 命题两两不重叠。
 * @param {Array<{ start: number, end: number, text?: string, propCode?: string }>} propositions
 * @param {{ sourceText: string, reasonStart: number, reasonEnd: number, textLengthUtf16: number }} doc
 * @returns {{ ok: boolean, conflictPropCodes: string[], reason: string|null, range: {start:number,end:number}|null }}
 */
function assertValidForLock(propositions, doc) {
  const list = Array.isArray(propositions) ? propositions : [];

  for (const prop of list) {
    const range = { start: prop ? prop.start : null, end: prop ? prop.end : null };
    if (!rangeAllowed(prop, doc)) return result(false, [], REASON_OUT_OF_RANGE, range);
  }

  for (const prop of list) {
    const range = { start: prop.start, end: prop.end };
    if (typeof prop.text !== 'string' || doc.sourceText.slice(prop.start, prop.end) !== prop.text) {
      return result(false, [], REASON_NOT_VERBATIM, range);
    }
  }

  // 命题两两重叠：取首个冲突对；conflictPropCodes 列出所有参与重叠的 propCode（输入顺序去重）
  const involved = [];
  const seenCodes = new Set();
  let firstRange = null;
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      if (!CharRange.overlaps(list[i], list[j])) continue;
      if (firstRange === null) firstRange = { start: list[j].start, end: list[j].end };
      for (const prop of [list[i], list[j]]) {
        const code = prop && prop.propCode;
        if (code !== undefined && code !== null && !seenCodes.has(code)) {
          seenCodes.add(code);
          involved.push(code);
        }
      }
    }
  }
  if (firstRange !== null) {
    return result(false, involved, REASON_OVERLAP, firstRange);
  }

  return result(true, [], null, null);
}

/**
 * 同 `CharRange.overlaps`。
 * @param {{ start: number, end: number }} a
 * @param {{ start: number, end: number }} b
 * @returns {boolean}
 */
function isOverlapping(a, b) {
  return CharRange.overlaps(a, b);
}

/**
 * 返回与 candidate 重叠的 existing 下标（升序，相接不算）。
 * @param {{ start: number, end: number }} candidate
 * @param {Array<{ start: number, end: number }>} existing
 * @returns {number[]}
 */
function conflicts(candidate, existing) {
  const list = Array.isArray(existing) ? existing : [];
  const indexes = [];
  for (let i = 0; i < list.length; i += 1) {
    if (list[i] && CharRange.overlaps(candidate, list[i])) indexes.push(i);
  }
  return indexes;
}

const OverlapPolicy = Object.freeze({
  checkCandidate,
  assertValidForLock,
  isOverlapping,
  conflicts,
});

module.exports = { OverlapPolicy, checkCandidate, assertValidForLock, isOverlapping, conflicts };
