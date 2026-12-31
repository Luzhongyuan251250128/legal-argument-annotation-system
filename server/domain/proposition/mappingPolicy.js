'use strict';

/**
 * 个人命题 → 唯一命题的区间映射与修订重映射（BR-82 配套；见 docs/specs/kernel-domain.md §3.6、KD-Q3 §3.3 D）。
 *
 * `PENDING_REMAP` 只产生 warning 提示（`WorkspaceWarning.code='WARN_PENDING_REMAP'`，warning 对象归 backend 组装），
 * 不抛错、不阻断、不按 id 兜底猜测。
 */

/**
 * @param {number} aStart
 * @param {number} aEnd
 * @param {number} bStart
 * @param {number} bEnd
 * @returns {number} 交集长度（≥0）
 */
function overlapLength(aStart, aEnd, bStart, bEnd) {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

/**
 * 按同一区间匹配规则，把 `source` 项映射到 `target` 项。
 * 规则：候选 = 交集长度 > 0；完全相等（start 与 end 均相等）优先；否则取交集长度严格最大者；
 * 无候选或最大交集并列 → `PENDING_REMAP`（不猜、不按 id 兜底）。
 * @param {Array<{ id: number, start: number, end: number }>} source
 * @param {Array<{ id: number, start: number, end: number }>} target
 * @returns {Array<{ sourceId: number, targetId: number|null, matched: boolean }>}
 */
function matchBySpan(source, target) {
  const sourceList = Array.isArray(source) ? source : [];
  const targetList = Array.isArray(target) ? target : [];

  return sourceList.map((item) => {
    const candidates = [];
    for (const cand of targetList) {
      if (!cand || typeof cand !== 'object') continue;
      const overlap = overlapLength(item.start, item.end, cand.start, cand.end);
      if (overlap > 0) {
        candidates.push({ cand, overlap, exact: cand.start === item.start && cand.end === item.end });
      }
    }
    if (candidates.length === 0) return { sourceId: item.id, targetId: null, matched: false };

    const exact = candidates.find((c) => c.exact);
    if (exact) return { sourceId: item.id, targetId: exact.cand.id, matched: true };

    let best = null;
    let tie = false;
    for (const c of candidates) {
      if (best === null || c.overlap > best.overlap) {
        best = c;
        tie = false;
      } else if (c.overlap === best.overlap) {
        tie = true;
      }
    }
    if (best === null || tie) return { sourceId: item.id, targetId: null, matched: false };
    return { sourceId: item.id, targetId: best.cand.id, matched: true };
  });
}

/**
 * 个人命题 → 唯一命题映射（与 `personal` 等长同序）。
 * @param {Array<{ id: number, start: number, end: number, text?: string }>} personal
 * @param {Array<{ id: number, propCode?: string, start: number, end: number, text?: string }>} unique
 * @returns {Array<{ personalId: number, uniqueId: number|null, status: 'MAPPED'|'PENDING_REMAP' }>}
 */
function mapBySpan(personal, unique) {
  return matchBySpan(personal, unique).map((m) => ({
    personalId: m.sourceId,
    uniqueId: m.matched ? m.targetId : null,
    status: m.matched ? 'MAPPED' : 'PENDING_REMAP',
  }));
}

/**
 * 唯一命题集修订后的映射重校验（输出与 `mappings` 同序等长）。
 * 先按同一区间匹配规则计算 `oldUnique → newUnique` 映射；对每个既有 mapping：
 *  - `uniqueId` 指向旧 unique 且旧 unique 映射到新 unique → `{personalId, uniqueId:newId, status:'MAPPED'}`；
 *  - 旧 unique 无对应，或原为 `PENDING_REMAP` → `{personalId, uniqueId:null, status:'PENDING_REMAP'}`。
 * @param {Array<{ id: number, start: number, end: number }>} oldUnique
 * @param {Array<{ id: number, start: number, end: number }>} newUnique
 * @param {Array<{ personalId: number, uniqueId: number|null, status: 'MAPPED'|'PENDING_REMAP' }>} mappings
 * @returns {Array<{ personalId: number, uniqueId: number|null, status: 'MAPPED'|'PENDING_REMAP' }>}
 */
function recheckAfterRevision(oldUnique, newUnique, mappings) {
  const oldToNew = new Map();
  for (const m of matchBySpan(oldUnique, newUnique)) {
    if (m.matched) oldToNew.set(m.sourceId, m.targetId);
  }

  const list = Array.isArray(mappings) ? mappings : [];
  return list.map((mapping) => {
    const personalId = mapping ? mapping.personalId : null;
    if (!mapping || mapping.status !== 'MAPPED' || mapping.uniqueId === null || mapping.uniqueId === undefined) {
      return { personalId, uniqueId: null, status: 'PENDING_REMAP' };
    }
    if (!oldToNew.has(mapping.uniqueId)) {
      return { personalId, uniqueId: null, status: 'PENDING_REMAP' };
    }
    return { personalId, uniqueId: oldToNew.get(mapping.uniqueId), status: 'MAPPED' };
  });
}

const PropositionMappingPolicy = Object.freeze({ mapBySpan, recheckAfterRevision });

module.exports = { PropositionMappingPolicy, mapBySpan, recheckAfterRevision };
