'use strict';

/**
 * tests/e2e/teaching/TC-UC17-04.test.js —— TC-UC17-04 提交与自动比对（机器差异只列不判 / 10% 差异度提示 / 幂等重放 / 次数上限）
 *
 * 依据：设计 F6 / UC-17（F-S4 提交与自动比对，RID-F6-10/11）、BR-77（机器只提示差异不判对错/不给分数）、
 *      D-10/TBD-02（10% 差异度只提示不阻断）、docs/specs/backend-modules.md §2.2(g)（TeachingSubmissionDTO：
 *      `machineDiff:{blocking:false, judged:false, summary, items, knowledgePoints, alignment}`、
 *      `granularity:{blocking:false, thresholdPercent:10, proposition, relation}`；
 *      「学生作答按『同题 + 同学生 + 规范化内容哈希』幂等（同内容重复提交 → 200 `replayed:true` 且不新增结果集）」；
 *      「`attemptLimit` 先于重放检查」→ 达次数上限后同内容再提交亦 409 `MAX_ATTEMPTS_REACHED`）。
 *
 * 覆盖判据（HTTP + DB 双断言）：
 *   /1 差异只列不判：#8 差异作答 → `blocking:false`/`judged:false`、条目无 correct/isCorrect/score/verdict/grade 字段、
 *      summary 计数、`granularity.blocking:false`、DB `teaching_comparisons.machine_stats_json`/`granularity_hint_json`、
 *      `teaching_diff_items` 成对/单侧对象约束（MISSING 仅标准侧、EXTRA 仅学生侧）、**7 类可达 diff 全部覆盖**
 *      （含 `RELATION_NESTING`，GAP-027 修复后可达）；
 *   /2 同内容重放 `replayed:true`（不新增结果集/比对/审计）+ 不同内容新 attempt + 达上限 409 `MAX_ATTEMPTS_REACHED`；
 *      每学生独立次数（#11 不受 #8 用尽影响）；`maxAttempts:1` 时同内容再提交亦 409（attemptLimit 先于重放检查）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

/** 递归收集对象 key（用于断言机器差异/差异度不含判定字段）。 */
function collectKeys(value, out) {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, out);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      out.add(key);
      collectKeys(child, out);
    }
  }
  return out;
}

const FORBIDDEN_JUDGEMENT_KEYS = ['correct', 'isCorrect', 'score', 'verdict', 'grade', 'accuracy', 'pass', 'passed'];

function assertNoJudgementKeys(payload, label) {
  const keys = collectKeys(payload, new Set());
  const hit = FORBIDDEN_JUDGEMENT_KEYS.filter((k) => keys.has(k));
  assert.deepEqual(hit, [], `${label} 不应含判定/评分字段（命中：${hit.join(', ')}）；keys=${Array.from(keys).join(',')}`);
}

before(() => h.start());
after(() => h.stop());

test('TC-UC17-04/1 机器差异只列不判：blocking:false/judged:false、无对错/分数字段、7 类 diff 全部可达落库、granularity 只提示', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student8 = await h.loginAs(ids.USERS.CREATOR);
    const student11 = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const student12 = await h.loginAs(ids.USERS.ANNOTATOR_B);
    const published = await T.setupPublishedPractice(h, teacher, { title: '机器差异只列不判练习' }, 'PUB-17-04-1');
    const { practiceId, itemId } = published;

    /* ---------- #8 差异作答：PROPOSITION_BOUNDARY/LABEL/MISSING/EXTRA/RELATION_DIRECTION ---------- */
    const sub8 = await T.submitAnswer(h, student8, practiceId, T.studentDiffAnswer(itemId));
    const data8 = A.assertOkEnvelope(sub8.res);
    assert.equal(data8.replayed, false);
    assert.equal(data8.machineDiff.blocking, false, 'machineDiff.blocking 必须 false（只列出差异、不阻断）');
    assert.equal(data8.machineDiff.judged, false, 'machineDiff.judged 必须 false（机器不判对错）');
    assert.deepEqual(data8.machineDiff.summary.proposition, { standard: 4, student: 3, matched: 2, missing: 2, extra: 1 });
    assert.deepEqual(data8.machineDiff.summary.relation, { standard: 3, student: 2, matched: 0, missing: 2, extra: 1 });
    assert.equal(data8.machineDiff.alignment.thetaMatch, 0.5);
    assert.equal(data8.machineDiff.alignment.matchedPropositions.length, 2);
    assert.equal(data8.granularity.blocking, false, 'granularity.blocking 必须 false（10% 差异度只提示不阻断）');
    assert.equal(data8.granularity.thresholdPercent, 10);
    assert.equal(data8.granularity.proposition.stage, 'PROPOSITION_STRUCTURE');
    assert.equal(data8.granularity.proposition.blocking, false);
    assert.equal(data8.granularity.proposition.thresholdPercent, 10);
    assert.ok(data8.granularity.relation && data8.granularity.relation.blocking === false);
    assertNoJudgementKeys(data8.machineDiff, 'machineDiff');
    assertNoJudgementKeys(data8.granularity, 'granularity');

    const types8 = new Set(data8.machineDiff.items.map((it) => it.diffType));
    for (const expected of ['PROPOSITION_BOUNDARY', 'PROPOSITION_LABEL', 'MISSING', 'EXTRA', 'RELATION_DIRECTION']) {
      assert.ok(types8.has(expected), `#8 差异项应含 ${expected}，实际 ${Array.from(types8).join(',')}`);
    }
    const boundaryItem = data8.machineDiff.items.find((it) => it.diffType === 'PROPOSITION_BOUNDARY');
    assert.equal(boundaryItem.objectKind, 'PROPOSITION');
    assert.equal(boundaryItem.standardCode, 'p1');
    assert.equal(boundaryItem.studentCode, 'q1');
    const labelItem = data8.machineDiff.items.find((it) => it.diffType === 'PROPOSITION_LABEL');
    assert.equal(labelItem.standardCode, 'p2');
    const dirItem = data8.machineDiff.items.find((it) => it.diffType === 'RELATION_DIRECTION');
    assert.equal(dirItem.objectKind, 'RELATION');
    assert.equal(dirItem.standardCode, 'r1');
    assert.equal(dirItem.studentCode, 'r1');
    assert.ok(typeof dirItem.detail === 'string' && dirItem.detail.length > 0);
    for (const item of data8.machineDiff.items) {
      assert.ok(!('correct' in item) && !('isCorrect' in item) && !('score' in item), '差异条目不得含对错/分数字段');
    }

    // DB：比对行 + 差异项行（对象列约束）
    const cmp8 = await h.rows(
      'SELECT id, diff_count, machine_stats_json, granularity_hint_json, review_status FROM teaching_comparisons WHERE id = ?',
      [data8.comparisonId],
    );
    assert.equal(cmp8.length, 1);
    const stats8 =
      typeof cmp8[0].machine_stats_json === 'string' ? JSON.parse(cmp8[0].machine_stats_json) : cmp8[0].machine_stats_json;
    const gran8 =
      typeof cmp8[0].granularity_hint_json === 'string'
        ? JSON.parse(cmp8[0].granularity_hint_json)
        : cmp8[0].granularity_hint_json;
    assert.equal(stats8.blocking, false);
    assert.equal(stats8.judged, false);
    assert.equal(stats8.items.length, data8.machineDiff.items.length);
    assert.equal(gran8.blocking, false);
    assert.equal(gran8.thresholdPercent, 10);
    assertNoJudgementKeys(stats8, 'machine_stats_json');
    assertNoJudgementKeys(gran8, 'granularity_hint_json');
    assert.equal(cmp8[0].review_status, 'PENDING');

    const diffRows8 = await h.rows(
      'SELECT id, diff_type, object_kind, standard_object_id, student_object_id, knowledge_point_id, suggestion ' +
        'FROM teaching_diff_items WHERE comparison_id = ? ORDER BY id',
      [data8.comparisonId],
    );
    assert.equal(diffRows8.length, Number(cmp8[0].diff_count), 'teaching_comparisons.diff_count 应等于差异项行数');
    assert.equal(new Set(diffRows8.map((r) => r.diff_type)).size >= 5, true);
    for (const row of diffRows8) {
      const std = row.standard_object_id === null ? null : Number(row.standard_object_id);
      const stu = row.student_object_id === null ? null : Number(row.student_object_id);
      if (row.diff_type === 'MISSING') {
        assert.ok(std !== null && stu === null, 'MISSING（标准有学生缺）应仅标准对象非空（chk_tdi_objects）');
      } else if (row.diff_type === 'EXTRA') {
        assert.ok(std === null && stu !== null, 'EXTRA（学生多标）应仅学生对象非空（chk_tdi_objects）');
      } else {
        assert.ok(std !== null && stu !== null, `${row.diff_type} 应两侧对象均非空（chk_tdi_objects）`);
      }
    }

    /* ---------- #11 S/M 混淆：RELATION_TYPE + pattern S/M_CONFUSION ---------- */
    const sub11 = await T.submitAnswer(h, student11, practiceId, T.studentSmConfusionAnswer(itemId));
    const data11 = A.assertOkEnvelope(sub11.res);
    assert.equal(data11.machineDiff.blocking, false);
    assert.equal(data11.machineDiff.judged, false);
    const typeItems11 = data11.machineDiff.items.filter((it) => it.diffType === 'RELATION_TYPE');
    assert.equal(typeItems11.length, 1, '#11 应产出 1 条 RELATION_TYPE 差异（M→S）');
    assert.equal(typeItems11[0].objectKind, 'RELATION');
    assert.equal(typeItems11[0].standardCode, 'r3');
    assert.equal(typeItems11[0].studentCode, 'r3');
    assert.equal(typeItems11[0].pattern, 'S/M_CONFUSION', 'S↔M 互换应标记 pattern S/M_CONFUSION');
    assert.ok(/混淆/.test(typeItems11[0].suggestion), 'S/M 混淆应给出对应学习建议（含「混淆」提示）');
    const diffRows11 = await h.rows(
      "SELECT diff_type, standard_object_id, student_object_id FROM teaching_diff_items WHERE comparison_id = ? AND diff_type = 'RELATION_TYPE'",
      [data11.comparisonId],
    );
    assert.equal(diffRows11.length, 1);
    assert.ok(diffRows11[0].standard_object_id !== null && diffRows11[0].student_object_id !== null);

    /* ---------- #12 嵌套探针：RELATION_NESTING（同关系类型 + 端点 kind 多重集不同 + 共有端点；GAP-027 已修复） ---------- */
    const sub12 = await T.submitAnswer(h, student12, practiceId, T.studentNestingProbeAnswer(itemId));
    const data12 = A.assertOkEnvelope(sub12.res);
    assert.equal(data12.machineDiff.blocking, false);
    assert.equal(data12.machineDiff.judged, false);
    // 命题侧：p1–p4 对齐、p5 为标准未标注段（EXTRA）；关系侧：r1/r3 精确匹配、r2 配对为嵌套差异（无 MISSING/EXTRA）
    assert.deepEqual(data12.machineDiff.summary.proposition, { standard: 4, student: 5, matched: 4, missing: 0, extra: 1 });
    assert.deepEqual(data12.machineDiff.summary.relation, { standard: 3, student: 3, matched: 2, missing: 0, extra: 0 });
    const nestingItems = data12.machineDiff.items.filter((it) => it.diffType === 'RELATION_NESTING');
    assert.equal(nestingItems.length, 1, '#12 嵌套探针应产出 1 条 RELATION_NESTING 差异（端点由子关系 r1 换成命题 p5）');
    const nesting = nestingItems[0];
    assert.equal(nesting.objectKind, 'RELATION');
    assert.equal(nesting.standardCode, 'r2');
    assert.equal(nesting.studentCode, 'r2');
    assert.equal(nesting.knowledgePoint, 'J', '嵌套差异知识点取标准关系类型码 J');
    assert.equal(nesting.pattern, null);
    assert.match(
      nesting.detail,
      /端点类型标准 .*RELATION.*，作答 .*PROPOSITION/,
      `detail 应为端点类型描述，实际 ${nesting.detail}`,
    );
    assert.ok(/嵌套结构不一致/.test(nesting.suggestion), '嵌套差异应给出对应学习建议');
    assertNoJudgementKeys(nestingItems, 'RELATION_NESTING items');
    const nestingRows = await h.rows(
      "SELECT standard_object_id, student_object_id, knowledge_point_id FROM teaching_diff_items " +
        "WHERE comparison_id = ? AND diff_type = 'RELATION_NESTING'",
      [data12.comparisonId],
    );
    assert.equal(nestingRows.length, 1, 'RELATION_NESTING 应落 1 行 teaching_diff_items');
    assert.ok(
      nestingRows[0].standard_object_id !== null && nestingRows[0].student_object_id !== null,
      '成对差异两侧对象 id 均应非空（chk_tdi_objects）',
    );
    assert.equal(nestingRows[0].knowledge_point_id, null, '关系类型码 J 无对应教学知识点 → knowledge_point_id=NULL');

    // 三个学生合并覆盖 7 类可达 diffType（含 RELATION_NESTING）
    const allRows = await h.rows('SELECT DISTINCT diff_type FROM teaching_diff_items ORDER BY diff_type');
    const observed = allRows.map((r) => r.diff_type).sort();
    assert.deepEqual(
      observed,
      [
        'EXTRA',
        'MISSING',
        'PROPOSITION_BOUNDARY',
        'PROPOSITION_LABEL',
        'RELATION_DIRECTION',
        'RELATION_NESTING',
        'RELATION_TYPE',
      ],
      `7 类 diffType 应全部经 HTTP 可达（含 RELATION_NESTING），实际 ${observed.join(',')}`,
    );

    // 所有提交的 machineDiff 均 blocking:false/judged:false；审计各 +1
    assert.equal(await h.count('teaching_comparisons'), 3);
    assert.equal(await h.count('teaching_diff_items', 'diff_type = ?', ['RELATION_NESTING']), 1);
    const audits = await h.auditRowsAfter(0);
    const submitAudits = audits.filter((row) => row.action === 'teaching.submission.submit');
    assert.equal(submitAudits.length, 3);
    for (const row of submitAudits) assert.equal(row.result, 'SUCCESS');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC17-04/2 幂等重放/次数上限：同内容 replayed:true 不新增；异内容新 attempt；达上限 409 MAX_ATTEMPTS_REACHED（含 attemptLimit 先于重放）', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student8 = await h.loginAs(ids.USERS.CREATOR);
    const student11 = await h.loginAs(ids.USERS.ANNOTATOR_A);

    /* ---------- maxAttempts=2：提交 → 同内容重放 → 异内容第 2 次 → 第 3 次 409 ---------- */
    const published = await T.setupPublishedPractice(
      h,
      teacher,
      { title: '作答幂等与次数上限练习', maxAttempts: 2 },
      'PUB-17-04-2',
    );
    const { practiceId, itemId } = published;

    let auditBase = await h.auditMaxId();
    const first = await T.submitAnswer(h, student8, practiceId, T.studentExactAnswer(itemId));
    const firstData = A.assertOkEnvelope(first.res);
    assert.equal(firstData.replayed, false);
    assert.equal(firstData.attemptNo, 1);
    assert.equal((await h.expectAuditDelta(auditBase, 1, '首次提交审计'))[0].action, 'teaching.submission.submit');

    // 同内容再次提交 → 200 replayed:true，同一 resultSetId/comparisonId，不新增行、不新增审计
    auditBase = await h.auditMaxId();
    const replay = await T.submitAnswer(h, student8, practiceId, T.studentExactAnswer(itemId));
    const replayData = A.assertOkEnvelope(replay.res);
    assert.equal(replayData.replayed, true, '同题+同学生+同内容 → replayed:true');
    assert.equal(replayData.resultSetId, firstData.resultSetId, '重放应返回既有结果集');
    assert.equal(replayData.comparisonId, firstData.comparisonId, '重放应返回既有比对');
    assert.equal(replayData.attemptNo, 1, '重放不应消耗新的尝试次数');
    assert.equal(replayData.machineDiff.blocking, false);
    await h.expectAuditDelta(auditBase, 0, '同内容重放不应新增审计');
    assert.equal(await h.count('teaching_result_sets', "result_kind = 'STUDENT_ANSWER'"), 1, '重放不得新增结果集');
    assert.equal(await h.count('teaching_comparisons'), 1, '重放不得新增比对');
    assert.equal(await h.count('teaching_diff_items'), 0, '重放不得新增差异项');

    // 第 2 次（不同内容）→ 200 replayed:false attemptNo 2
    auditBase = await h.auditMaxId();
    const second = await T.submitAnswer(h, student8, practiceId, T.studentDiffAnswer(itemId));
    const secondData = A.assertOkEnvelope(second.res);
    assert.equal(secondData.replayed, false);
    assert.equal(secondData.attemptNo, 2);
    assert.notEqual(secondData.resultSetId, firstData.resultSetId);
    assert.notEqual(secondData.comparisonId, firstData.comparisonId);
    await h.expectAuditDelta(auditBase, 1, '第二次提交审计');
    assert.equal(await h.count('teaching_result_sets', "result_kind = 'STUDENT_ANSWER'"), 2);
    assert.equal(await h.count('teaching_comparisons'), 2);
    const attempts = await h.rows(
      "SELECT attempt_no, status, version_no FROM teaching_result_sets WHERE result_kind = 'STUDENT_ANSWER' ORDER BY attempt_no",
      [],
    );
    assert.deepEqual(
      attempts.map((r) => [Number(r.attempt_no), r.status]),
      [
        [1, 'SUBMITTED'],
        [2, 'SUBMITTED'],
      ],
    );

    // 第 3 次（内容与第 1 次相同）→ 数量上限先于重放检查 → 409 MAX_ATTEMPTS_REACHED
    auditBase = await h.auditMaxId();
    const third = await T.submitAnswer(h, student8, practiceId, T.studentExactAnswer(itemId));
    A.assertErrorEnvelope(third.res, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'MAX_ATTEMPTS_REACHED', maxAttempts: 2, attempts: 2, itemId },
    });
    const thirdAudit = (await h.expectAuditDelta(auditBase, 1, '超次数 409 审计'))[0];
    A.assertAuditRow(thirdAudit, {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.submission.submit',
      result: 'DENIED',
    });
    assert.equal(await h.count('teaching_result_sets', "result_kind = 'STUDENT_ANSWER'"), 2, '超次数不得新增结果集');
    assert.equal(await h.count('teaching_comparisons'), 2, '超次数不得新增比对');

    // 每学生独立次数：#11 首次提交仍可（attemptNo 1）
    const other = await T.submitAnswer(h, student11, practiceId, T.studentExactAnswer(itemId));
    const otherData = A.assertOkEnvelope(other.res);
    assert.equal(otherData.replayed, false);
    assert.equal(otherData.studentId, ids.USERS.ANNOTATOR_A);
    assert.equal(otherData.attemptNo, 1, '尝试次数按（题目 × 学生）独立计数');
    assert.equal(await h.count('teaching_result_sets', "result_kind = 'STUDENT_ANSWER'"), 3);

    /* ---------- maxAttempts=1：同内容第二次提交亦 409（attemptLimit 先于重放检查） ---------- */
    const once = await T.setupPublishedPractice(
      h,
      teacher,
      { title: '仅一次作答练习', maxAttempts: 1 },
      'PUB-17-04-ONCE',
    );
    const once1 = await T.submitAnswer(h, student8, once.practiceId, T.studentExactAnswer(once.itemId));
    const once1Data = A.assertOkEnvelope(once1.res);
    assert.equal(once1Data.attemptNo, 1);
    auditBase = await h.auditMaxId();
    const once2 = await T.submitAnswer(h, student8, once.practiceId, T.studentExactAnswer(once.itemId));
    A.assertErrorEnvelope(once2.res, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'MAX_ATTEMPTS_REACHED', maxAttempts: 1, attempts: 1 },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.submission.submit',
      result: 'DENIED',
    });
    assert.equal(
      await h.count('teaching_result_sets', 'exercise_id = ? AND result_kind = ?', [once.practiceId, 'STUDENT_ANSWER']),
      1,
    );
  } finally {
    await h.cleanup();
  }
});
