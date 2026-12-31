'use strict';

/**
 * tests/e2e/teaching/TC-UC18-02.test.js —— TC-UC18-02 批阅与反馈（复评双轨、未复评不计入正确率、分数派生口径）
 *
 * 依据：设计 F6 / UC-18（F-T7 批阅与反馈，RID-F6-13；BR-79 机器/人工双轨并存，以最新人工结论为准）；
 *      docs/specs/backend-modules.md §2.2(g)（`POST /teaching/submissions/:submissionId/reviews` 复评双轨；
 *      `GET …/stats` 口径：`review_status='REVIEWED'` 才计入正确率；`teacher_score` 缺省按 `teacher_grade` 映射
 *      100/60/0 并标 `scoreDerived`；固定 5 桶）。
 *
 * 覆盖判据（HTTP + DB 双断言）：
 *   /1 复评前：`reviewedCount:0`、`unreviewedCount:2`、`scoredCount:0`、`averageScore:null`、
 *      `itemAccuracy[].reviewedCount:0`、`accuracy:null`（未复评不计入正确率 BR-80）；
 *   /2 复评后：`INCORRECT/40` 与 `CORRECT/100` → `reviewedCount:2`、`averageScore:70`、`min/max 40/100`、
 *      5 桶计数（0-59:1、90-100:1）、`itemAccuracy.correctCount:1`、`accuracy:0.5`；两次复评各写 1 行
 *      `teaching_reviews` 并更新 `teaching_comparisons`（机器 `machine_stats_json`/`teaching_diff_items` 不变）；
 *      review 响应的 `machineConclusion`（blocking:false/judged:false/diffCount）与 `adjustments`（人工）双轨并存；
 *   /3 无分复评：`verdict:'PARTIAL'` 不给 `score` → 统计按 grade 派生 60 分并标 `scoreDerivedCount:1`
 *      （`averageScore`=(40+100+60)/3）；`unreviewedCount:0`、`unscoredCount:0`。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

function parseJsonCol(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

before(() => h.start());
after(() => h.stop());

test('TC-UC18-02 复评双轨与统计口径：未复评不计入正确率 → 复评后分数分布/逐题正确率 → 无分复评按 grade 派生', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student8 = await h.loginAs(ids.USERS.CREATOR);
    const student11 = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const student12 = await h.loginAs(ids.USERS.ANNOTATOR_B);
    const published = await T.setupPublishedPractice(
      h,
      teacher,
      { title: '批阅与反馈口径练习', maxAttempts: 2, passScore: 60 },
      'PUB-18-02-1',
    );
    const { practiceId, itemId } = published;

    // 两份作答：#8 差异作答；#11 与标准一致
    const sub8 = A.assertOkEnvelope((await T.submitAnswer(h, student8, practiceId, T.studentDiffAnswer(itemId))).res);
    const sub11 = A.assertOkEnvelope((await T.submitAnswer(h, student11, practiceId, T.studentExactAnswer(itemId))).res);
    const diffItemsBefore = await h.count('teaching_diff_items');
    const [machineBefore8] = await h.rows(
      'SELECT machine_stats_json, granularity_hint_json FROM teaching_comparisons WHERE id = ?',
      [sub8.comparisonId],
    );
    const [machineBefore11] = await h.rows(
      'SELECT machine_stats_json, granularity_hint_json FROM teaching_comparisons WHERE id = ?',
      [sub11.comparisonId],
    );

    /* ---------- 复评前：未复评不计入正确率（BR-80） ---------- */
    let stats = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/stats`, token: teacher }),
    );
    assert.deepEqual(stats.declaredConfig, { bestAttemptOnly: true, weakThresholdPercent: 60 });
    assert.equal(stats.dimensions.participation.submittedStudentCount, 2);
    assert.equal(stats.dimensions.participation.expectedStudentCount, ids.TEACHING.CLASS_A_STUDENT_COUNT);
    assert.equal(stats.dimensions.participation.denominatorSource, 'CLASS_ROSTER');
    assert.equal(
      stats.dimensions.participation.participationRate,
      Math.round((2 / ids.TEACHING.CLASS_A_STUDENT_COUNT) * 10000) / 10000,
    );
    let dist = stats.dimensions.scoreDistribution;
    assert.equal(dist.reviewedCount, 0);
    assert.equal(dist.unreviewedCount, 2);
    assert.equal(dist.scoredCount, 0);
    assert.equal(dist.unscoredCount, 0);
    assert.equal(dist.averageScore, null);
    assert.equal(dist.minScore, null);
    assert.equal(dist.maxScore, null);
    assert.equal(dist.buckets.length, 5);
    assert.deepEqual(dist.buckets.map((b) => b.label), ['0-59', '60-69', '70-79', '80-89', '90-100']);
    for (const b of dist.buckets) assert.equal(b.count, 0);
    let itemAcc = stats.dimensions.itemAccuracy;
    assert.equal(itemAcc.length, 1);
    assert.equal(itemAcc[0].itemId, itemId);
    assert.equal(itemAcc[0].attempts, 2);
    assert.equal(itemAcc[0].effectiveAttempts, 2);
    assert.equal(itemAcc[0].reviewedCount, 0);
    assert.equal(itemAcc[0].correctCount, 0);
    assert.equal(itemAcc[0].accuracy, null, '未复评时不给出正确率（null，而非 0）');
    assert.equal(itemAcc[0].averageScore, null);

    /* ---------- 复评两条：INCORRECT/40 与 CORRECT/100 ---------- */
    const review8 = A.assertOkEnvelope(
      (await T.reviewSubmission(h, teacher, sub8.comparisonId, { verdict: 'INCORRECT', score: 40, comment: '差异较多' })).res,
    );
    const review11 = A.assertOkEnvelope(
      (await T.reviewSubmission(h, teacher, sub11.comparisonId, { verdict: 'CORRECT', score: 100, comment: '与标准一致' })).res,
    );
    // 双轨：人工结论在 adjustments / grade；机器结论在 machineConclusion（blocking:false/judged:false）
    assert.equal(review8.grade, 'INCORRECT');
    assert.equal(review8.score, 40);
    assert.equal(review8.machineConclusion.blocking, false);
    assert.equal(review8.machineConclusion.judged, false);
    assert.equal(review8.machineConclusion.diffCount, sub8.machineDiff.items.length);
    assert.equal(review11.machineConclusion.diffCount, 0);
    assert.equal(review11.adjustments.blocking, false);
    assert.equal(review11.adjustments.judged, false);

    // DB：2 行留痕 + 2 行比对均 REVIEWED；机器数据未被复评改写
    assert.equal(await h.count('teaching_reviews'), 2);
    const reviews = await h.rows('SELECT comparison_id, reviewer_id, score, grade FROM teaching_reviews ORDER BY id');
    assert.deepEqual(
      reviews.map((r) => [Number(r.comparison_id), r.grade, Number(r.score)]),
      [
        [sub8.comparisonId, 'INCORRECT', 40],
        [sub11.comparisonId, 'CORRECT', 100],
      ],
    );
    assert.equal(await h.count('teaching_comparisons', "review_status = 'REVIEWED'"), 2);
    assert.equal(await h.count('teaching_diff_items'), diffItemsBefore, '复评不改写机器差异项');
    const [machineAfter8] = await h.rows(
      'SELECT machine_stats_json, granularity_hint_json FROM teaching_comparisons WHERE id = ?',
      [sub8.comparisonId],
    );
    const [machineAfter11] = await h.rows(
      'SELECT machine_stats_json, granularity_hint_json FROM teaching_comparisons WHERE id = ?',
      [sub11.comparisonId],
    );
    assert.deepEqual(
      parseJsonCol(machineAfter8.machine_stats_json),
      parseJsonCol(machineBefore8.machine_stats_json),
      '复评不应改写 machine_stats_json（机器结论留存）',
    );
    assert.deepEqual(
      parseJsonCol(machineAfter8.granularity_hint_json),
      parseJsonCol(machineBefore8.granularity_hint_json),
    );
    assert.deepEqual(
      parseJsonCol(machineAfter11.machine_stats_json),
      parseJsonCol(machineBefore11.machine_stats_json),
    );

    /* ---------- 复评后统计：分数分布 + 逐题正确率 ---------- */
    stats = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/stats`, token: teacher }),
    );
    dist = stats.dimensions.scoreDistribution;
    assert.equal(dist.reviewedCount, 2);
    assert.equal(dist.unreviewedCount, 0);
    assert.equal(dist.scoredCount, 2);
    assert.equal(dist.unscoredCount, 0);
    assert.equal(dist.scoreDerivedCount, 0);
    assert.equal(dist.averageScore, 70, '(40+100)/2=70');
    assert.equal(dist.minScore, 40);
    assert.equal(dist.maxScore, 100);
    const bucketCounts = Object.fromEntries(dist.buckets.map((b) => [b.label, b.count]));
    assert.deepEqual(bucketCounts, { '0-59': 1, '60-69': 0, '70-79': 0, '80-89': 0, '90-100': 1 });
    itemAcc = stats.dimensions.itemAccuracy;
    assert.equal(itemAcc[0].attempts, 2);
    assert.equal(itemAcc[0].effectiveAttempts, 2);
    assert.equal(itemAcc[0].reviewedCount, 2);
    assert.equal(itemAcc[0].correctCount, 1, '仅 CORRECT 计为正确（人工结论为准）');
    assert.equal(itemAcc[0].accuracy, 0.5);
    assert.equal(itemAcc[0].averageScore, 70);

    /* ---------- 第三位学生：无 score 复评（PARTIAL → 派生 60 分） ---------- */
    const sub12 = A.assertOkEnvelope((await T.submitAnswer(h, student12, practiceId, T.studentDiffAnswer(itemId))).res);
    const review12 = A.assertOkEnvelope(
      (await T.reviewSubmission(h, teacher, sub12.comparisonId, { verdict: 'PARTIAL', comment: '部分正确' })).res,
    );
    assert.equal(review12.grade, 'PARTIAL');
    assert.equal(review12.score, null);
    const [cmp12] = await h.rows(
      'SELECT review_status, teacher_grade, teacher_score FROM teaching_comparisons WHERE id = ?',
      [sub12.comparisonId],
    );
    assert.equal(cmp12.review_status, 'REVIEWED');
    assert.equal(cmp12.teacher_grade, 'PARTIAL');
    assert.equal(cmp12.teacher_score, null);

    stats = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/stats`, token: teacher }),
    );
    dist = stats.dimensions.scoreDistribution;
    assert.equal(dist.reviewedCount, 3);
    assert.equal(dist.unreviewedCount, 0);
    assert.equal(dist.scoredCount, 3, '无分复评按 grade 映射记入 scored（scoreDerived）');
    assert.equal(dist.unscoredCount, 0);
    assert.equal(dist.scoreDerivedCount, 1, 'PARTIAL 无分复评应标 scoreDerivedCount=1');
    assert.equal(dist.averageScore, Math.round(((40 + 100 + 60) / 3) * 100) / 100, 'averageScore=(40+100+60)/3≈66.67');
    const bucketCounts2 = Object.fromEntries(dist.buckets.map((b) => [b.label, b.count]));
    assert.deepEqual(bucketCounts2, { '0-59': 1, '60-69': 1, '70-79': 0, '80-89': 0, '90-100': 1 });
    itemAcc = stats.dimensions.itemAccuracy;
    assert.equal(itemAcc[0].attempts, 3);
    assert.equal(itemAcc[0].reviewedCount, 3);
    assert.equal(itemAcc[0].correctCount, 1);
    assert.equal(itemAcc[0].accuracy, Math.round((1 / 3) * 10000) / 10000, 'accuracy=1/3≈0.3333');
    assert.equal(await h.count('teaching_reviews'), 3);
    assert.equal(await h.count('teaching_comparisons', "review_status = 'REVIEWED'"), 3);
  } finally {
    await h.cleanup();
  }
});
