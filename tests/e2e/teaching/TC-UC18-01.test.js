'use strict';

/**
 * tests/e2e/teaching/TC-UC18-01.test.js —— TC-UC18-01 自动比对与 10% 差异度提示（只提示不阻断，四维统计的 granularityHints 同源）
 *
 * 依据：设计 F6 / UC-18（G2 差异定位与学情，RID-F6-10/11）、BR-77（只列不判）、D-10/TBD-02（10% 差异度只提示不阻断）、
 *      docs/specs/backend-modules.md §2.2(g)（`TeachingSubmissionDTO.granularity:{blocking:false, thresholdPercent:10,
 *      proposition:GranularityReport, relation:GranularityReport|null}`；`GET …/stats` 的
 *      `granularityHints:{blocking:false, thresholdPercent:10, submittedCount, exceededCount, averageDiffPercent,
 *      comparisons[]}`）、server/domain/granularity（GranularityReport：algorithmVersion/stage/diffPercent/
 *      thresholdPercent/exceeded/blocking:false/hintCode/weights/sourceWeights/weightsNormalized/pairs/detail）。
 *
 * 覆盖判据（HTTP + DB 双断言）：
 *   /1 与标准答案一致的作答：命题/关系差异度 0、`exceeded:false`、`hintCode:null`、`blocking:false`，pairs 基线/对比版本
 *      `standard`/`submission` 且 `thetaMatch:0.5`；
 *   /2 大差异作答：`diffPercent` 与 `exceeded` 一致（`exceeded === (diffPercent > 10)`）、超阈值时
 *      `hintCode='HINT_GRANULARITY_DIVERGENCE'`、`blocking:false` 且提交仍 200（不阻断）；DB `granularity_hint_json`
 *      与响应一致；`GET …/stats.granularityHints` 汇总同源（blocking:false / thresholdPercent:10 / submittedCount /
 *      exceededCount / averageDiffPercent / comparisons[]）；关系阶段报告 `stage:'RELATION_STRUCTURE'`。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A } = h;
const ids = h.ids;

/** 解析 DB JSON 列（mysql2 可能返回字符串或已解析对象）。 */
function parseJsonCol(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

function assertGranularityReportShape(report, label) {
  assert.ok(report && typeof report === 'object', `${label} 应为对象`);
  assert.equal(report.blocking, false, `${label}.blocking 必须为 false（只提示不阻断）`);
  assert.equal(report.thresholdPercent, 10, `${label}.thresholdPercent 应为 10`);
  assert.equal(typeof report.diffPercent, 'number', `${label}.diffPercent 应为数值`);
  assert.equal(report.exceeded, report.diffPercent > 10, `${label}.exceeded 应与 diffPercent>10 一致`);
  assert.equal(report.hintCode, report.exceeded ? 'HINT_GRANULARITY_DIVERGENCE' : null, `${label}.hintCode 口径不符`);
  assert.ok(typeof report.algorithmVersion === 'string' && report.algorithmVersion.length > 0);
  assert.ok(report.weights && typeof report.weights === 'object');
  assert.ok(report.sourceWeights && typeof report.sourceWeights === 'object');
  assert.equal(typeof report.weightsNormalized, 'boolean');
  assert.ok(Array.isArray(report.pairs) && report.pairs.length === 1, `${label}.pairs 应恰有 1 对（standard vs submission）`);
  const pair = report.pairs[0];
  assert.equal(pair.baseVersionId, 'standard');
  assert.equal(pair.otherVersionId, 'submission');
  assert.equal(pair.exceeded, pair.diffPercent > 10);
  assert.equal(pair.diffPercent, report.diffPercent);
  assert.ok(pair.components && typeof pair.components === 'object');
  assert.ok(report.detail && typeof report.detail === 'object');
}

before(() => h.start());
after(() => h.stop());

test('TC-UC18-01/1 完全一致作答：差异度 0、exceeded:false、hintCode:null、blocking:false、pairs=standard vs submission', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);
    const published = await T.setupPublishedPractice(h, teacher, { title: '差异度-一致作答' }, 'PUB-18-01-1');

    const submit = await T.submitAnswer(h, student, published.practiceId, T.studentExactAnswer(published.itemId));
    const data = A.assertOkEnvelope(submit.res);
    const g = data.granularity;
    assert.equal(g.blocking, false);
    assert.equal(g.thresholdPercent, 10);
    assertGranularityReportShape(g.proposition, 'granularity.proposition');
    assert.equal(g.proposition.stage, 'PROPOSITION_STRUCTURE');
    assert.equal(g.proposition.diffPercent, 0, '与标准答案完全一致 → 命题差异度 0');
    assert.equal(g.proposition.exceeded, false);
    assert.equal(g.proposition.hintCode, null);
    assert.equal(g.proposition.pairs[0].components.boundary, 0);
    assert.equal(g.proposition.pairs[0].components.label, 0);
    assertGranularityReportShape(g.relation, 'granularity.relation');
    assert.equal(g.relation.stage, 'RELATION_STRUCTURE');
    assert.equal(g.relation.diffPercent, 0);
    assert.equal(g.relation.exceeded, false);

    // DB：granularity_hint_json 与响应一致；machine_stats.alignment.thetaMatch=0.5
    const [cmp] = await h.rows('SELECT granularity_hint_json, machine_stats_json FROM teaching_comparisons WHERE id = ?', [
      data.comparisonId,
    ]);
    const hint = parseJsonCol(cmp.granularity_hint_json);
    const stats = parseJsonCol(cmp.machine_stats_json);
    assert.equal(hint.blocking, false);
    assert.equal(hint.thresholdPercent, 10);
    assert.equal(hint.proposition.diffPercent, 0);
    assert.equal(hint.proposition.exceeded, false);
    assert.equal(hint.proposition.hintCode, null);
    assert.equal(hint.relation.diffPercent, 0);
    assert.equal(stats.blocking, false);
    assert.equal(stats.judged, false);
    assert.equal(stats.alignment.thetaMatch, 0.5);
    assertNoJudge(stats, 'machine_stats_json');
    assertNoJudge(hint, 'granularity_hint_json');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC18-01/2 大差异作答：exceeded 与 hintCode 一致、blocking:false 且提交 200 不阻断；DB granularity_hint_json 与 stats.granularityHints 同源', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student8 = await h.loginAs(ids.USERS.CREATOR);
    const student11 = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const published = await T.setupPublishedPractice(h, teacher, { title: '差异度-大差异作答' }, 'PUB-18-01-2');
    const { practiceId, itemId } = published;

    // #8 大差异作答（仍 200 提交成功：10% 提示不阻断）
    const diffSubmit = await T.submitAnswer(h, student8, practiceId, T.studentDiffAnswer(itemId));
    const diffData = A.assertOkEnvelope(diffSubmit.res);
    assert.equal(diffSubmit.res.status, 200, '差异度提示不得阻断提交（应 200 成功）');
    const gDiff = diffData.granularity;
    assert.equal(gDiff.blocking, false);
    assertGranularityReportShape(gDiff.proposition, 'granularity.proposition(diff)');
    assert.equal(gDiff.proposition.stage, 'PROPOSITION_STRUCTURE');
    assert.equal(gDiff.proposition.exceeded, true, '大差异作答（边界偏移+标签不一致+缺漏/多标）应超过 10% 阈值');
    assert.equal(gDiff.proposition.hintCode, 'HINT_GRANULARITY_DIVERGENCE');
    assert.ok(gDiff.proposition.diffPercent > 10);
    assertGranularityReportShape(gDiff.relation, 'granularity.relation(diff)');
    assert.equal(gDiff.relation.stage, 'RELATION_STRUCTURE');
    const weights = gDiff.proposition.weights;
    assert.ok(
      Math.abs(weights.boundary + weights.label - 1) < 1e-9,
      `命题阶段有效权重应归一（boundary+label=1），实际 ${weights.boundary}+${weights.label}`,
    );

    // DB：granularity_hint_json 与响应逐关键字段一致
    const [cmp] = await h.rows('SELECT granularity_hint_json FROM teaching_comparisons WHERE id = ?', [
      diffData.comparisonId,
    ]);
    const hint = parseJsonCol(cmp.granularity_hint_json);
    assert.equal(hint.blocking, false);
    assert.equal(hint.thresholdPercent, 10);
    assert.equal(hint.proposition.diffPercent, gDiff.proposition.diffPercent);
    assert.equal(hint.proposition.exceeded, gDiff.proposition.exceeded);
    assert.equal(hint.proposition.hintCode, gDiff.proposition.hintCode);
    assert.equal(hint.relation.stage, 'RELATION_STRUCTURE');
    assert.equal(hint.relation.exceeded, gDiff.relation.exceeded);

    // #11 一致作答（作为未超阈值对照）
    const exactSubmit = await T.submitAnswer(h, student11, practiceId, T.studentExactAnswer(itemId));
    const exactData = A.assertOkEnvelope(exactSubmit.res);
    assert.equal(exactData.granularity.proposition.diffPercent, 0);
    assert.equal(exactData.granularity.proposition.exceeded, false);

    // GET stats：granularityHints 与逐份比对同源（blocking:false / thresholdPercent:10）
    const stats = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/stats`, token: teacher }),
    );
    const hints = stats.granularityHints;
    assert.equal(hints.blocking, false, '统计侧差异度提示同样只提示不阻断（blocking:false）');
    assert.equal(hints.thresholdPercent, 10);
    assert.equal(hints.submittedCount, 2, '已提交作答数应为 2（#8 + #11）');
    assert.equal(hints.exceededCount, 1, '仅 #8 的大差异作答超过 10% 阈值');
    assert.equal(typeof hints.averageDiffPercent, 'number');
    const diff8 = Math.max(gDiff.proposition.diffPercent, gDiff.relation.diffPercent);
    const expectedAvg = Math.round(((diff8 + 0) / 2) * 100) / 100;
    assert.ok(
      Math.abs(hints.averageDiffPercent - expectedAvg) <= 0.01,
      `averageDiffPercent 应约等于两份作答差异度均值 ${expectedAvg}，实际 ${hints.averageDiffPercent}`,
    );
    assert.equal(hints.comparisons.length, 2);
    const byCmp = new Map(hints.comparisons.map((c) => [c.comparisonId, c]));
    const c8 = byCmp.get(diffData.comparisonId);
    assert.ok(c8, 'granularityHints.comparisons 应含 #8 的比对');
    assert.equal(c8.studentId, ids.USERS.CREATOR);
    assert.equal(c8.itemId, itemId);
    assert.equal(c8.exceeded, gDiff.proposition.exceeded || gDiff.relation.exceeded);
    assert.equal(c8.diffPercent, Math.max(gDiff.proposition.diffPercent, gDiff.relation.diffPercent));
    assert.equal(c8.hintCode, gDiff.proposition.hintCode || gDiff.relation.hintCode);
    const c11 = byCmp.get(exactData.comparisonId);
    assert.ok(c11);
    assert.equal(c11.diffPercent, 0);
    assert.equal(c11.exceeded, false);
    assert.equal(c11.hintCode, null);
  } finally {
    await h.cleanup();
  }
});

function assertNoJudge(payload, label) {
  const keys = new Set();
  const walk = (value) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        keys.add(k);
        walk(v);
      }
    }
  };
  walk(payload);
  const forbidden = ['correct', 'isCorrect', 'score', 'verdict', 'grade'].filter((k) => keys.has(k));
  assert.deepEqual(forbidden, [], `${label} 不应含判定/评分字段（命中 ${forbidden.join(',')}）`);
}
