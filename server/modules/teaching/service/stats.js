'use strict';

/**
 * teaching 四维统计计算（UC-18 步骤 4、BR-78/BR-80；纯函数，无 SQL/IO）。
 *
 * 数据来源（db `teaching_schema.sql`）：
 * - `teaching_result_sets`（`STUDENT_ANSWER` 行的学生 / 题目 / 尝试序号）；
 * - `teaching_comparisons`（机器比对 + 教师复评字段：`review_status/teacher_score/teacher_grade`）；
 * - `teaching_diff_items`（差异项 + 知识点定位）与 `teaching_reviews`（复评留痕）。
 *
 * 四维口径（响应 `dimensions`）：
 *   1. `participation`：参与率 = 有提交的学生数 / 班级名册学生数（`teaching_class_members` 只读镜像）；
 *   2. `scoreDistribution`：分数分布（仅教师复评分数；`teacher_score` 缺省按 `teacher_grade` 映射
 *      100/60/0 并标注 `scoreDerived`）；固定 5 桶；
 *   3. `itemAccuracy`：逐题正确率（题项 = 练习的每道题；正确 = `teacher_grade='CORRECT'` 或
 *      `teacher_score >= passScore`）；
 *   4. `knowledgePoints`：知识点掌握（知识点取差异项定位与题目×知识点映射；`accuracy` = 未出现该知识点
 *      差异的已评阅作答占比；低于阈值标 `WEAK`）。
 * 另附 `typicalErrors`（差异类型聚合 + S/M 混淆计数，来自比对 `machine_stats_json`，只列不判）与
 * `granularityHints`（10% 差异度提示汇总，`blocking:false`）。
 *
 * 统计口径须显式声明并入库（BR-80）：`exercise.statsConfig`（`teaching_exercises.stats_scope_json`）
 * 原样回显在 `declaredConfig`；未声明字段回退冻结默认。
 */

const SCORE_BUCKETS = Object.freeze([
  { label: '0-59', min: 0, max: 59.999 },
  { label: '60-69', min: 60, max: 69.999 },
  { label: '70-79', min: 70, max: 79.999 },
  { label: '80-89', min: 80, max: 89.999 },
  { label: '90-100', min: 90, max: 100 },
]);

const GRADE_SCORE = Object.freeze({ CORRECT: 100, PARTIAL: 60, INCORRECT: 0 });

/** 统计口径默认值 + 覆盖（写入 `teaching_exercises.stats_scope_json`）。 */
function normalizeStatsConfig(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const threshold =
    typeof raw.weakThresholdPercent === 'number' && Number.isFinite(raw.weakThresholdPercent)
      ? Math.min(100, Math.max(1, raw.weakThresholdPercent))
      : 60;
  return {
    bestAttemptOnly: raw.bestAttemptOnly === undefined ? true : raw.bestAttemptOnly === true,
    weakThresholdPercent: threshold,
  };
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(Number(value || 0) * factor) / factor;
}

/** 复评分数（`teacher_score` 优先；缺省按 `teacher_grade` 映射）。 */
function reviewScoreOf(comparison) {
  if (comparison.teacherScore !== null && comparison.teacherScore !== undefined) {
    return { score: Number(comparison.teacherScore), derived: false };
  }
  if (comparison.teacherGrade && GRADE_SCORE[comparison.teacherGrade] !== undefined) {
    return { score: GRADE_SCORE[comparison.teacherGrade], derived: true };
  }
  return { score: null, derived: false };
}

function isCorrectReview(comparison, passScore) {
  // 以教师人工结论为准（`teacher_grade`）；仅当未给等级时回退 `teacher_score >= passScore`
  if (comparison.teacherGrade !== null && comparison.teacherGrade !== undefined) {
    return comparison.teacherGrade === 'CORRECT';
  }
  if (passScore !== null && passScore !== undefined && comparison.teacherScore !== null && comparison.teacherScore !== undefined) {
    return Number(comparison.teacherScore) >= Number(passScore);
  }
  return false;
}

/** 同一学生同一题目多份作答取最优（分数高者；同分取后提交）；`bestAttemptOnly:false` 时全保留。 */
function pickEffectiveComparisons(comparisons, resultSetById, config) {
  const decorated = comparisons.map((comparison) => {
    const resultSet = resultSetById.get(comparison.studentResultSetId) || null;
    const scored = reviewScoreOf(comparison);
    return {
      comparison,
      resultSet,
      itemId: resultSet ? resultSet.itemId : null,
      studentId: resultSet ? resultSet.studentId : null,
      attemptNo: resultSet && resultSet.attemptNo !== null ? resultSet.attemptNo : 0,
      score: scored.score,
      scoreDerived: scored.derived,
    };
  });
  if (!config.bestAttemptOnly) return decorated;

  const best = new Map();
  for (const entry of decorated) {
    if (entry.studentId === null || entry.itemId === null) continue;
    const key = `${entry.studentId}:${entry.itemId}`;
    const current = best.get(key);
    if (!current) {
      best.set(key, entry);
      continue;
    }
    const curScore = current.score === null ? -1 : current.score;
    const newScore = entry.score === null ? -1 : entry.score;
    if (newScore > curScore || (newScore === curScore && entry.attemptNo >= current.attemptNo)) {
      best.set(key, entry);
    }
  }
  return Array.from(best.values());
}

/**
 * 计算练习统计。
 *
 * @param {object} input
 * @param {any} input.exercise 练习 DTO（含 `statsConfig`、`passScore`）
 * @param {any[]} input.items 题目列表（含 `copyText`）
 * @param {any[]} input.resultSets 学生作答结果集
 * @param {any[]} input.comparisons 比对记录
 * @param {any[]} input.reviews 复评留痕
 * @param {number} input.classStudentCount 班级名册学生数
 * @param {any[]} [input.knowledgePoints] `teaching_knowledge_points` 行
 * @param {any[]} [input.itemKnowledgePoints] `teaching_item_knowledge_points` 行
 * @returns {object} 统计 DTO
 */
function computePracticeStats(input) {
  const exercise = (input && input.exercise) || {};
  const items = Array.isArray(input && input.items) ? input.items : [];
  const resultSets = Array.isArray(input && input.resultSets) ? input.resultSets : [];
  const comparisons = Array.isArray(input && input.comparisons) ? input.comparisons : [];
  const reviews = Array.isArray(input && input.reviews) ? input.reviews : [];
  const classStudentCount = Number(input && input.classStudentCount ? input.classStudentCount : 0);
  const knowledgePoints = Array.isArray(input && input.knowledgePoints) ? input.knowledgePoints : [];
  const itemKnowledgePoints = Array.isArray(input && input.itemKnowledgePoints) ? input.itemKnowledgePoints : [];

  const config = normalizeStatsConfig(exercise.statsConfig);
  const resultSetById = new Map();
  for (const rs of resultSets) resultSetById.set(rs.id, rs);

  const reviewsByComparison = new Map();
  for (const review of reviews) reviewsByComparison.set(review.comparisonId, review);

  const effective = pickEffectiveComparisons(comparisons, resultSetById, config);

  /* ---------- 1. 参与率 ---------- */
  const submittedStudents = new Set(resultSets.map((rs) => rs.studentId).filter((id) => id !== null && id !== undefined));
  const denominator = classStudentCount;
  const participation = {
    expectedStudentCount: denominator > 0 ? denominator : null,
    denominatorSource: 'CLASS_ROSTER',
    classStudentCount,
    submittedStudentCount: submittedStudents.size,
    submittedAttemptCount: resultSets.length,
    participationRate: denominator > 0 ? round(submittedStudents.size / denominator, 4) : null,
  };

  /* ---------- 2. 分数分布 ---------- */
  const reviewed = effective.filter(
    (entry) => entry.comparison.reviewStatus === 'REVIEWED' || reviewsByComparison.has(entry.comparison.id),
  );
  const scored = reviewed.filter((entry) => entry.score !== null);
  const buckets = SCORE_BUCKETS.map((bucket) => ({
    label: bucket.label,
    min: bucket.min,
    max: bucket.max,
    count: scored.filter((entry) => entry.score >= bucket.min && entry.score <= bucket.max).length,
  }));
  const scoreDistribution = {
    reviewedCount: reviewed.length,
    unreviewedCount: effective.length - reviewed.length,
    scoredCount: scored.length,
    unscoredCount: reviewed.length - scored.length,
    scoreDerivedCount: scored.filter((entry) => entry.scoreDerived).length,
    averageScore: scored.length ? round(scored.reduce((sum, e) => sum + e.score, 0) / scored.length, 2) : null,
    minScore: scored.length ? Math.min(...scored.map((e) => e.score)) : null,
    maxScore: scored.length ? Math.max(...scored.map((e) => e.score)) : null,
    buckets,
  };

  /* ---------- 3. 逐题正确率 ---------- */
  const itemStats = new Map();
  for (const item of items) {
    itemStats.set(item.id, {
      itemId: item.id,
      seqNo: item.seqNo,
      itemType: item.itemType,
      attempts: resultSets.filter((rs) => rs.itemId === item.id).length,
      effectiveAttempts: 0,
      reviewedCount: 0,
      correctCount: 0,
      scoreSum: 0,
      scoreCount: 0,
    });
  }
  for (const entry of effective) {
    const stat = itemStats.get(entry.itemId);
    if (!stat) continue;
    stat.effectiveAttempts += 1;
    if (!reviewed.includes(entry)) continue;
    stat.reviewedCount += 1;
    if (isCorrectReview(entry.comparison, exercise.passScore)) stat.correctCount += 1;
    if (entry.score !== null) {
      stat.scoreSum += entry.score;
      stat.scoreCount += 1;
    }
  }
  const itemAccuracy = Array.from(itemStats.values()).map((stat) => ({
    itemId: stat.itemId,
    seqNo: stat.seqNo,
    itemType: stat.itemType,
    attempts: stat.attempts,
    effectiveAttempts: stat.effectiveAttempts,
    reviewedCount: stat.reviewedCount,
    correctCount: stat.correctCount,
    accuracy: stat.reviewedCount > 0 ? round(stat.correctCount / stat.reviewedCount, 4) : null,
    averageScore: stat.scoreCount > 0 ? round(stat.scoreSum / stat.scoreCount, 2) : null,
  }));

  /* ---------- 4. 知识点掌握矩阵 ---------- */
  // 知识点目录（`teaching_knowledge_points`）；差异项按 ✦knowledge_point_id✦ 定位，未定位的按类型码归组
  const kpBuckets = new Map();
  for (const kp of knowledgePoints) {
    kpBuckets.set(kp.id, {
      knowledgePointId: kp.id,
      knowledgePoint: kp.kpCode,
      name: kp.name,
      elementTypeCode: kp.elementTypeCode,
      diffCount: 0,
      comparisonsWithDiff: new Set(),
    });
  }
  // 知识点 ↔ 题目映射（`teaching_item_knowledge_points`）：掌握率分母取该知识点覆盖题目的已评阅作答数
  const itemIdsByKp = new Map();
  for (const link of itemKnowledgePoints) {
    if (!itemIdsByKp.has(link.knowledgePointId)) itemIdsByKp.set(link.knowledgePointId, new Set());
    itemIdsByKp.get(link.knowledgePointId).add(link.itemId);
  }

  const unclassifiedBuckets = new Map();
  for (const entry of effective) {
    const stats = entry.comparison.machineStats || {};
    const diffItems = Array.isArray(stats.items) ? stats.items : [];
    for (const diff of diffItems) {
      const kpId = diff.knowledgePointId === undefined ? null : diff.knowledgePointId;
      if (kpId !== null && kpBuckets.has(kpId)) {
        const bucket = kpBuckets.get(kpId);
        bucket.diffCount += 1;
        bucket.comparisonsWithDiff.add(entry.comparison.id);
      } else {
        const code =
          diff.knowledgePoint === null || diff.knowledgePoint === undefined ? 'UNCLASSIFIED' : String(diff.knowledgePoint);
        if (!unclassifiedBuckets.has(code)) {
          unclassifiedBuckets.set(code, {
            knowledgePointId: null,
            knowledgePoint: code,
            name: code,
            elementTypeCode: null,
            diffCount: 0,
            comparisonsWithDiff: new Set(),
          });
        }
        const bucket = unclassifiedBuckets.get(code);
        bucket.diffCount += 1;
        bucket.comparisonsWithDiff.add(entry.comparison.id);
      }
    }
  }

  const reviewedEntries = effective.filter((entry) => reviewed.includes(entry));
  const weakThreshold = config.weakThresholdPercent / 100;
  const knowledgeRows = [...kpBuckets.values(), ...unclassifiedBuckets.values()]
    .filter((row) => row.diffCount > 0 || (row.knowledgePointId !== null && itemIdsByKp.has(row.knowledgePointId)))
    .map((row) => {
      const mappedItems = row.knowledgePointId === null ? null : itemIdsByKp.get(row.knowledgePointId);
      const attempts = mappedItems
        ? reviewedEntries.filter((entry) => mappedItems.has(entry.itemId)).length
        : reviewedEntries.length;
      const denominator = attempts > 0 ? attempts : 0;
      const accuracy = denominator > 0 ? round(1 - row.comparisonsWithDiff.size / denominator, 4) : null;
      return {
        knowledgePointId: row.knowledgePointId,
        knowledgePoint: row.knowledgePoint,
        name: row.name,
        elementTypeCode: row.elementTypeCode,
        attempts: denominator,
        diffCount: row.diffCount,
        inaccurateCount: row.comparisonsWithDiff.size,
        accuracy,
        level: accuracy !== null && accuracy < weakThreshold ? 'WEAK' : 'OK',
      };
    })
    .sort((x, y) => (x.accuracy === null ? 1 : y.accuracy === null ? -1 : x.accuracy - y.accuracy));

  /* ---------- 典型错误（机器差异聚合，只列不判） ---------- */
  const patternMap = new Map();
  for (const entry of effective) {
    const stats = entry.comparison.machineStats || {};
    const diffItems = Array.isArray(stats.items) ? stats.items : [];
    for (const diff of diffItems) {
      const pattern = diff.pattern || diff.diffType || 'UNKNOWN';
      if (!patternMap.has(pattern)) {
        patternMap.set(pattern, { pattern, count: 0, diffTypes: {}, knowledgePoints: {}, suggestions: [] });
      }
      const bucket = patternMap.get(pattern);
      bucket.count += 1;
      bucket.diffTypes[diff.diffType] = (bucket.diffTypes[diff.diffType] || 0) + 1;
      const point =
        diff.knowledgePoint === null || diff.knowledgePoint === undefined ? 'UNCLASSIFIED' : String(diff.knowledgePoint);
      bucket.knowledgePoints[point] = (bucket.knowledgePoints[point] || 0) + 1;
      if (diff.suggestion && bucket.suggestions.length < 3 && !bucket.suggestions.includes(diff.suggestion)) {
        bucket.suggestions.push(diff.suggestion);
      }
    }
  }
  const typicalErrors = Array.from(patternMap.values()).sort((x, y) => y.count - x.count);

  /* ---------- 10% 差异度提示汇总（blocking:false） ---------- */
  const granularityEntries = effective
    .map((entry) => {
      const hint = entry.comparison.granularityHint;
      if (!hint) return null;
      const propReport = hint.proposition || null;
      const relReport = hint.relation || null;
      const diffPercent = Math.max(
        propReport && typeof propReport.diffPercent === 'number' ? propReport.diffPercent : 0,
        relReport && typeof relReport.diffPercent === 'number' ? relReport.diffPercent : 0,
      );
      return {
        comparisonId: entry.comparison.id,
        studentId: entry.studentId,
        itemId: entry.itemId,
        diffPercent: round(diffPercent, 2),
        exceeded: Boolean((propReport && propReport.exceeded) || (relReport && relReport.exceeded)),
        hintCode: (propReport && propReport.hintCode) || (relReport && relReport.hintCode) || null,
      };
    })
    .filter(Boolean);
  const granularityHints = {
    blocking: false,
    thresholdPercent: 10,
    submittedCount: granularityEntries.length,
    exceededCount: granularityEntries.filter((entry) => entry.exceeded).length,
    averageDiffPercent: granularityEntries.length
      ? round(granularityEntries.reduce((sum, entry) => sum + entry.diffPercent, 0) / granularityEntries.length, 2)
      : null,
    comparisons: granularityEntries,
  };

  return {
    practiceId: exercise.id === undefined ? null : exercise.id,
    classId: exercise.classId === undefined ? null : exercise.classId,
    guidelineVersionId: exercise.guidelineVersionId === undefined ? null : exercise.guidelineVersionId,
    declaredConfig: config,
    dimensions: {
      participation,
      scoreDistribution,
      itemAccuracy,
      knowledgePoints: knowledgeRows,
    },
    typicalErrors,
    granularityHints,
    generatedAt: new Date().toISOString(),
  };
}

module.exports = {
  computePracticeStats,
  normalizeStatsConfig,
  reviewScoreOf,
  isCorrectReview,
  SCORE_BUCKETS,
  GRADE_SCORE,
};
