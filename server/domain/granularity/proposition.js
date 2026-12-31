'use strict';

/**
 * 命题结构阶段差异度（UC-11 命题裁定工作台主输入；见 docs/specs/kernel-domain.md §3.9、KD-Q3 §3.3 B）。
 *
 * - 边界（boundary）：区间 `[start,end)` 的 IoU 对齐（`IoU >= thetaMatch` 可匹配，匹配成本 `1-IoU`），
 *   对已匹配命题取 `1-IoU`、未匹配项按 1 计，求均值后换算到 0–100；
 * - 标签（label）：主/次类型全同 0、仅主类型同 0.5、其余 1（缺类型按不等处理），未匹配项按 1 计，求均值后 0–100；
 * - `detail = { matchedCount, unmatchedBase, unmatchedOther }` 为主对齐 DP 输出。
 */

const { alignSequences } = require('./dp');

/**
 * 归一化命题版本注解：过滤非法值并按 `start` 升序（相同 start 按 end）。
 * @param {any} version
 * @returns {Array<{ start: number, end: number, primaryTypeId: any, secondaryTypeId: any }>}
 */
function prepareAnnotations(version) {
  const list = version && Array.isArray(version.annotations) ? version.annotations : [];
  return list
    .filter((a) => a && Number.isFinite(a.start) && Number.isFinite(a.end))
    .map((a) => ({
      start: a.start,
      end: a.end,
      primaryTypeId: a.primaryTypeId === undefined ? null : a.primaryTypeId,
      secondaryTypeId: a.secondaryTypeId === undefined ? null : a.secondaryTypeId,
    }))
    .sort((x, y) => x.start - y.start || x.end - y.end);
}

/**
 * 区间 IoU（`[start,end)`，`overlapLen / unionLen`；unionLen 取两区间跨度并集长度）。
 * @param {{ start: number, end: number }} a
 * @param {{ start: number, end: number }} b
 * @returns {number}
 */
function iou(a, b) {
  const overlap = Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
  if (overlap <= 0) return 0;
  const span = Math.max(a.end, b.end) - Math.min(a.start, b.start);
  if (span <= 0) return 0;
  return overlap / span;
}

/**
 * 标签差异：主/次类型全同 0、仅主类型同 0.5、其余 1。
 * @param {{ primaryTypeId: any, secondaryTypeId: any }} a
 * @param {{ primaryTypeId: any, secondaryTypeId: any }} b
 * @returns {number}
 */
function labelDiff(a, b) {
  const samePrimary = a.primaryTypeId === b.primaryTypeId;
  const sameSecondary = a.secondaryTypeId === b.secondaryTypeId;
  if (samePrimary && sameSecondary) return 0;
  if (samePrimary) return 0.5;
  return 1;
}

/**
 * 计算一对命题版本的边界与标签差异（0–100）与对齐明细。
 * @param {any} baseVersion
 * @param {any} otherVersion
 * @param {{ thetaMatch: number }} config
 * @returns {{ boundary: number, label: number, detail: { matchedCount: number, unmatchedBase: number, unmatchedOther: number } }}
 */
function comparePropositionVersions(baseVersion, otherVersion, config) {
  const thetaMatch = config && typeof config.thetaMatch === 'number' ? config.thetaMatch : 0.5;
  const base = prepareAnnotations(baseVersion);
  const other = prepareAnnotations(otherVersion);

  const alignment = alignSequences(base, other, {
    canMatch: (a, b) => iou(a, b) >= thetaMatch,
    cost: (a, b) => 1 - iou(a, b),
  });

  let sumBoundary = 0;
  let sumLabel = 0;
  for (const [i, j] of alignment.matches) {
    sumBoundary += 1 - iou(base[i], other[j]);
    sumLabel += labelDiff(base[i], other[j]);
  }

  const unmatchedTotal = alignment.unmatchedBase + alignment.unmatchedOther;
  const total = alignment.matches.length + unmatchedTotal;

  const boundary = total === 0 ? 0 : ((sumBoundary + unmatchedTotal) / total) * 100;
  const label = total === 0 ? 0 : ((sumLabel + unmatchedTotal) / total) * 100;

  return {
    boundary,
    label,
    detail: {
      matchedCount: alignment.matches.length,
      unmatchedBase: alignment.unmatchedBase,
      unmatchedOther: alignment.unmatchedOther,
    },
  };
}

module.exports = { comparePropositionVersions, prepareAnnotations, iou, labelDiff };
