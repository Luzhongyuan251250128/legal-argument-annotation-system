'use strict';

/**
 * 保序对齐 DP（见 docs/specs/kernel-domain.md §3.9、KD-Q3 §3.3 B）。
 *
 * 在两个已排序序列上做序列对齐：`dp[i][j]` 允许跳过任一侧（代价 1），
 * 顺序不可交叉；可匹配项按 `cost(base[i-1], other[j-1])`（`1 - IoU`）匹配。
 * 返回 `{ matches: [baseIdx, otherIdx][], unmatchedBase, unmatchedOther }`。
 */

const EPSILON = 1e-12;

/**
 * @param {any[]} base 已按序排列的基准序列
 * @param {any[]} other 已按序排列的对照序列
 * @param {{ canMatch: (a: any, b: any) => boolean, cost: (a: any, b: any) => number }} options
 * @returns {{ matches: Array<[number, number]>, unmatchedBase: number, unmatchedOther: number }}
 */
function alignSequences(base, other, options) {
  const { canMatch, cost } = options || {};
  const a = Array.isArray(base) ? base : [];
  const b = Array.isArray(other) ? other : [];
  const n = a.length;
  const m = b.length;

  if (n === 0 || m === 0) {
    return { matches: [], unmatchedBase: n, unmatchedOther: m };
  }

  /** @type {number[][]} */
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  /** @type {string[][]} 回溯动作：'match' | 'up'（跳过 base）| 'left'（跳过 other） */
  const choice = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(''));
  for (let i = 0; i <= n; i += 1) dp[i][0] = i;
  for (let j = 0; j <= m; j += 1) dp[0][j] = j;

  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      let best = dp[i - 1][j] + 1;
      let action = 'up';

      const skipOther = dp[i][j - 1] + 1;
      if (skipOther < best - EPSILON) {
        best = skipOther;
        action = 'left';
      }

      if (typeof canMatch === 'function' && canMatch(a[i - 1], b[j - 1])) {
        const matchCost = dp[i - 1][j - 1] + cost(a[i - 1], b[j - 1]);
        if (matchCost <= best + EPSILON) {
          best = matchCost;
          action = 'match';
        }
      }

      dp[i][j] = best;
      choice[i][j] = action;
    }
  }

  /** @type {Array<[number, number]>} */
  const matches = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && choice[i][j] === 'match') {
      matches.push([i - 1, j - 1]);
      i -= 1;
      j -= 1;
    } else if (i > 0 && (j === 0 || choice[i][j] !== 'left')) {
      i -= 1;
    } else {
      j -= 1;
    }
  }
  matches.reverse();

  return { matches, unmatchedBase: n - matches.length, unmatchedOther: m - matches.length };
}

module.exports = { alignSequences };
