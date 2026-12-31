'use strict';

/**
 * tests/e2e/teaching/TC-UC17-08.test.js —— TC-UC17-08 查看反馈与标准答案（answerPolicy 可见性 + 复评反馈 + 作答列表范围）
 *
 * 依据：设计 F6 / UC-17（F-S5 查看反馈与标准答案，RID-F6-20；F-T7 批阅与反馈，RID-F6-13/BR-79）、
 *      docs/specs/backend-modules.md §2.2(g)（`answerPolicy:'NEVER'|'AFTER_SUBMIT'|'AFTER_DEADLINE'`；
 *      `GET …/practices/:id` 学生标准答案按 answerPolicy 可见性下发；`GET …/submissions` 教师=全部、学生=仅本人；
 *      `POST /teaching/submissions/:submissionId/reviews` 请求 `{verdict, score?, comment?, itemVerdicts?}`、
 *      返回 `TeachingReviewDTO{id, comparisonId, submissionId, practiceId, itemId, studentId, reviewerId, score, grade,
 *      comment, adjustments:{itemVerdicts, machineItemCount, machineItemKeys, granularity, blocking:false, judged:false},
 *      machineConclusion:{blocking:false, judged:false, diffCount, summary, knowledgePoints, granularity},
 *      reviewStatus:'REVIEWED', createdAt}`；机器差异与人工结论双轨并存、append-only）。
 *
 * 覆盖判据（HTTP + DB 双断言）：
 *   /1 answerPolicy：AFTER_SUBMIT 提交前隐藏/提交后可见；NEVER 永不下发（教师仍可见）；AFTER_DEADLINE 截止前隐藏、
 *      过截止时间后可见（未提交学生亦可见）；
 *   /2 作答列表与复评：教师看全部 / 学生仅本人；复评 DTO 与 `teaching_reviews`/`teaching_comparisons` 双轨字段；
 *      机器差异明细（machine_stats_json / teaching_diff_items）不被复评改写；二次复评 append-only、以最新为准（grade 即 verdict）；
 *      学生侧反馈可见且不回显 reviewerId；422/404/403（含跨班复评 403 NOT_CLASS_TEACHER）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

before(() => h.start());
after(() => h.stop());

test('TC-UC17-08/1 answerPolicy 可见性：AFTER_SUBMIT / NEVER / AFTER_DEADLINE 三策略下标准答案下发口径', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student8 = await h.loginAs(ids.USERS.CREATOR); // #8
    const student11 = await h.loginAs(ids.USERS.ANNOTATOR_A); // #11

    /* ---------- AFTER_SUBMIT：提交前隐藏、提交后可见 ---------- */
    const afterSubmit = await T.setupPublishedPractice(
      h,
      teacher,
      { title: 'AFTER_SUBMIT 答案可见性', answerPolicy: 'AFTER_SUBMIT' },
      'PUB-17-08-AS',
    );
    let detail = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${afterSubmit.practiceId}`, token: student8 }),
    );
    assert.deepEqual(detail.standardAnswers, [], 'AFTER_SUBMIT：提交前学生不应看到标准答案');
    const submit = await T.submitAnswer(h, student8, afterSubmit.practiceId, T.studentExactAnswer(afterSubmit.itemId));
    A.assertOkEnvelope(submit.res);
    detail = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${afterSubmit.practiceId}`, token: student8 }),
    );
    assert.equal(detail.standardAnswers.length, 1, 'AFTER_SUBMIT：提交后应下发生效标准答案');
    assert.equal(detail.standardAnswers[0].status, 'LOCKED');
    assert.equal(detail.standardAnswers[0].propositions.length, 4);
    assert.equal(detail.standardAnswers[0].relations.length, 3);
    assert.equal(detail.mySubmissions.length, 1);
    // 未提交的另一学生仍看不到
    const detailOther = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${afterSubmit.practiceId}`, token: student11 }),
    );
    assert.deepEqual(detailOther.standardAnswers, [], 'AFTER_SUBMIT：他人未提交仍看不到标准答案');

    /* ---------- NEVER：学生永不可见；教师可见 ---------- */
    const never = await T.setupPublishedPractice(
      h,
      teacher,
      { title: 'NEVER 答案不可见', answerPolicy: 'NEVER' },
      'PUB-17-08-NEVER',
    );
    A.assertOkEnvelope((await T.submitAnswer(h, student8, never.practiceId, T.studentExactAnswer(never.itemId))).res);
    detail = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${never.practiceId}`, token: student8 }),
    );
    assert.deepEqual(detail.standardAnswers, [], 'NEVER：即使已提交也不下发标准答案');
    assert.equal(detail.mySubmissions.length, 1, '本人作答历史仍可见');
    const teacherDetail = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${never.practiceId}`, token: teacher }),
    );
    assert.equal(teacherDetail.standardAnswers.length, 1, '教师始终可见标准答案（含 NEVER 策略）');

    /* ---------- AFTER_DEADLINE：截止前隐藏；过截止时间后可见（未提交学生亦可见） ---------- */
    const afterDeadline = await T.setupPublishedPractice(
      h,
      teacher,
      { title: 'AFTER_DEADLINE 答案可见性', answerPolicy: 'AFTER_DEADLINE' },
      'PUB-17-08-AD',
    );
    detail = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${afterDeadline.practiceId}`, token: student11 }),
    );
    assert.deepEqual(detail.standardAnswers, [], 'AFTER_DEADLINE：截止前未提交学生看不到标准答案');
    // 截止前 #8 已提交（提交后仍按 AFTER_DEADLINE 口径：有提交即可见本人作答；但标准答案在截止前应隐藏）
    const detailBeforeDeadline8 = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${afterDeadline.practiceId}`, token: student8 }),
    );
    assert.deepEqual(detailBeforeDeadline8.standardAnswers, [], 'AFTER_DEADLINE：截止前未提交学生看不到标准答案');
    A.assertOkEnvelope(
      (await T.submitAnswer(h, student8, afterDeadline.practiceId, T.studentExactAnswer(afterDeadline.itemId))).res,
    );
    detail = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${afterDeadline.practiceId}`, token: student11 }),
    );
    assert.deepEqual(detail.standardAnswers, [], 'AFTER_DEADLINE：截止前即使他人已提交，#11 仍看不到标准答案');
    await h.applySql(
      `UPDATE teaching_exercises SET deadline_at = '2020-01-01 00:00:00' WHERE id = ${afterDeadline.practiceId}`,
    );
    detail = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${afterDeadline.practiceId}`, token: student11 }),
    );
    assert.equal(detail.standardAnswers.length, 1, 'AFTER_DEADLINE：过截止时间后应下发标准答案（未提交学生亦可见）');
    assert.equal(detail.standardAnswers[0].propositions.length, 4);
    detail = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${afterDeadline.practiceId}`, token: student8 }),
    );
    assert.equal(detail.standardAnswers.length, 1, 'AFTER_DEADLINE：过截止时间后已提交学生亦可见标准答案');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC17-08/2 复评双轨与反馈：教师看全部/学生仅本人；复评 DTO 与留痕字段；机器差异不被改写；二次复评 append-only；校验/越权', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student8 = await h.loginAs(ids.USERS.CREATOR);
    const student11 = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const admin = await h.loginAdmin();
    const studentB = await h.loginAs(ids.USERS.DUAL_ROLE); // #31 class2 学生

    const published = await T.setupPublishedPractice(
      h,
      teacher,
      { title: '复评双轨与反馈练习', answerPolicy: 'AFTER_SUBMIT' },
      'PUB-17-08-2',
    );
    const { practiceId, itemId } = published;

    // 两位学生提交：#8 差异作答；#11 与标准一致
    const sub8 = A.assertOkEnvelope((await T.submitAnswer(h, student8, practiceId, T.studentDiffAnswer(itemId))).res);
    const sub11 = A.assertOkEnvelope((await T.submitAnswer(h, student11, practiceId, T.studentExactAnswer(itemId))).res);
    const diffCountBefore = await h.count('teaching_diff_items');
    const machineBefore = await h.rows(
      'SELECT machine_stats_json, granularity_hint_json, diff_count FROM teaching_comparisons WHERE id = ?',
      [sub8.comparisonId],
    );

    /* ---------- 作答列表范围：教师=全部；学生=仅本人 ---------- */
    const teacherList = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/submissions`, token: teacher }),
    );
    assert.equal(teacherList.total, 2);
    assert.deepEqual(teacherList.items.map((it) => it.studentId).sort((a, b) => a - b), [ids.USERS.CREATOR, ids.USERS.ANNOTATOR_A]);
    for (const item of teacherList.items) {
      assert.equal(item.reviewStatus, 'PENDING');
      assert.equal(item.latestReview, null);
      assert.equal(item.machineDiff.blocking, false);
      assert.equal(item.machineDiff.judged, false);
    }
    const list8 = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/submissions`, token: student8 }),
    );
    assert.equal(list8.total, 1, '学生只应看到本人作答');
    assert.equal(list8.items[0].studentId, ids.USERS.CREATOR);
    assert.equal(list8.items[0].comparisonId, sub8.comparisonId);
    const list11 = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/submissions`, token: student11 }),
    );
    assert.equal(list11.total, 1);
    assert.equal(list11.items[0].studentId, ids.USERS.ANNOTATOR_A);

    /* ---------- 教师复评（verdict=PARTIAL / 75 分 / itemVerdicts） ---------- */
    let auditBase = await h.auditMaxId();
    const itemVerdicts = [
      { itemKey: 'PROPOSITION:p1', verdict: 'CORRECT', knowledgePoint: 'GF' },
      { itemKey: 'RELATION:r1', verdict: 'INCORRECT' },
    ];
    const review = await T.reviewSubmission(h, teacher, sub8.comparisonId, {
      verdict: 'PARTIAL',
      score: 75,
      comment: '命题边界基本正确，关系方向需复核',
      itemVerdicts,
    });
    const reviewData = A.assertOkEnvelope(review.res);
    assert.equal(reviewData.comparisonId, sub8.comparisonId);
    assert.equal(reviewData.submissionId, sub8.comparisonId);
    assert.equal(reviewData.practiceId, practiceId);
    assert.equal(reviewData.itemId, itemId);
    assert.equal(reviewData.studentId, ids.USERS.CREATOR);
    assert.equal(reviewData.reviewerId, ids.TEACHING.TEACHER_A);
    assert.equal(reviewData.score, 75);
    assert.equal(reviewData.grade, 'PARTIAL', '复评结论（请求 verdict）应落 TeachingReviewDTO.grade');
    assert.equal(reviewData.comment, '命题边界基本正确，关系方向需复核');
    assert.equal(reviewData.reviewStatus, 'REVIEWED');
    assert.ok(typeof reviewData.createdAt === 'string' && reviewData.createdAt.length > 0);
    // 人工结论（adjustments）与机器结论（machineConclusion）双轨并存
    assert.equal(reviewData.adjustments.blocking, false);
    assert.equal(reviewData.adjustments.judged, false);
    assert.deepEqual(
      reviewData.adjustments.itemVerdicts.map((v) => [v.itemKey, v.verdict, v.knowledgePoint]),
      [
        ['PROPOSITION:p1', 'CORRECT', 'GF'],
        ['RELATION:r1', 'INCORRECT', null],
      ],
    );
    assert.equal(reviewData.adjustments.machineItemCount, sub8.machineDiff.items.length);
    assert.ok(Array.isArray(reviewData.adjustments.machineItemKeys));
    assert.equal(reviewData.adjustments.machineItemKeys.length, sub8.machineDiff.items.length);
    assert.equal(reviewData.adjustments.granularity.blocking, false);
    assert.equal(reviewData.machineConclusion.blocking, false);
    assert.equal(reviewData.machineConclusion.judged, false);
    assert.equal(reviewData.machineConclusion.diffCount, sub8.machineDiff.items.length);
    assert.deepEqual(reviewData.machineConclusion.summary, sub8.machineDiff.summary);
    assert.equal(reviewData.machineConclusion.granularity.blocking, false);

    // DB：teaching_reviews 留痕 + teaching_comparisons 双轨字段（机器结论不动）
    const reviews = await h.rows(
      'SELECT id, comparison_id, reviewer_id, score, grade, comment, adjustments_json FROM teaching_reviews ORDER BY id',
    );
    assert.equal(reviews.length, 1);
    assert.equal(Number(reviews[0].id), reviewData.id);
    assert.equal(Number(reviews[0].comparison_id), sub8.comparisonId);
    assert.equal(Number(reviews[0].reviewer_id), ids.TEACHING.TEACHER_A);
    assert.equal(Number(reviews[0].score), 75);
    assert.equal(reviews[0].grade, 'PARTIAL');
    assert.equal(reviews[0].comment, '命题边界基本正确，关系方向需复核');
    const adjustments =
      typeof reviews[0].adjustments_json === 'string' ? JSON.parse(reviews[0].adjustments_json) : reviews[0].adjustments_json;
    assert.equal(adjustments.blocking, false);
    assert.equal(adjustments.judged, false);
    assert.equal(adjustments.itemVerdicts.length, 2);
    assert.equal(adjustments.itemVerdicts[1].knowledgePoint, null);
    assert.equal(adjustments.machineItemCount, sub8.machineDiff.items.length);

    const [cmp] = await h.rows(
      'SELECT review_status, teacher_score, teacher_grade, teacher_comment, reviewed_by, reviewed_at, version, ' +
        'machine_stats_json, granularity_hint_json, diff_count FROM teaching_comparisons WHERE id = ?',
      [sub8.comparisonId],
    );
    assert.equal(cmp.review_status, 'REVIEWED');
    assert.equal(Number(cmp.teacher_score), 75);
    assert.equal(cmp.teacher_grade, 'PARTIAL');
    assert.equal(cmp.teacher_comment, '命题边界基本正确，关系方向需复核');
    assert.equal(Number(cmp.reviewed_by), ids.TEACHING.TEACHER_A);
    assert.ok(cmp.reviewed_at instanceof Date);
    assert.equal(Number(cmp.version), 2, '复评应推进 teaching_comparisons.version');
    // 机器差异明细不被复评改写（只增教学留痕）
    assert.equal(await h.count('teaching_diff_items'), diffCountBefore, '复评不得改写 machine 差异项');
    assert.equal(cmp.machine_stats_json === null ? null : String(cmp.machine_stats_json), machineBefore[0].machine_stats_json === null ? null : String(machineBefore[0].machine_stats_json));
    assert.equal(cmp.granularity_hint_json === null ? null : String(cmp.granularity_hint_json), machineBefore[0].granularity_hint_json === null ? null : String(machineBefore[0].granularity_hint_json));
    assert.equal(Number(cmp.diff_count), Number(machineBefore[0].diff_count));

    const auditRow = (await h.expectAuditDelta(auditBase, 1, '复评成功审计'))[0];
    A.assertAuditRow(auditRow, {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.review.submit',
      result: 'SUCCESS',
    });
    assert.equal(auditRow.entity_type, 'teaching_review');
    assert.equal(Number(auditRow.entity_id), reviewData.id);

    /* ---------- 学生侧反馈可见（不含 reviewerId）；教师侧含 reviewerId ---------- */
    const studentView8 = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/submissions`, token: student8 }),
    );
    const selfItem = studentView8.items[0];
    assert.equal(selfItem.reviewStatus, 'REVIEWED');
    assert.equal(selfItem.teacherScore, 75);
    assert.equal(selfItem.teacherGrade, 'PARTIAL');
    assert.equal(selfItem.teacherComment, '命题边界基本正确，关系方向需复核');
    assert.ok(typeof selfItem.reviewedAt === 'string');
    assert.ok(selfItem.latestReview, '学生应看到复评反馈（latestReview）');
    assert.equal(selfItem.latestReview.grade, 'PARTIAL');
    assert.equal(selfItem.latestReview.score, 75);
    assert.equal(selfItem.latestReview.comment, '命题边界基本正确，关系方向需复核');
    assert.ok(!('reviewerId' in selfItem.latestReview), '学生视图不应回显教师 id（reviewerId）');
    assert.equal(selfItem.latestReview.adjustments.itemVerdicts.length, 2);
    assert.equal(selfItem.machineDiff.blocking, false, '机器差异仍随作答下发（只列不判）');

    const detail8 = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}`, token: student8 }),
    );
    assert.equal(detail8.mySubmissions[0].reviewStatus, 'REVIEWED');
    assert.equal(detail8.mySubmissions[0].teacherGrade, 'PARTIAL');
    assert.equal(detail8.mySubmissions[0].teacherScore, 75);
    assert.equal(detail8.mySubmissions[0].teacherComment, '命题边界基本正确，关系方向需复核');

    const teacherView = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/submissions`, token: teacher }),
    );
    const reviewedItem = teacherView.items.find((it) => it.comparisonId === sub8.comparisonId);
    assert.equal(reviewedItem.latestReview.reviewerId, ids.TEACHING.TEACHER_A, '教师视图应含 reviewerId');
    // 另一学生（未复评）不受影响
    const pendingItem = teacherView.items.find((it) => it.comparisonId === sub11.comparisonId);
    assert.equal(pendingItem.reviewStatus, 'PENDING');
    assert.equal(pendingItem.teacherScore, null);

    /* ---------- 二次复评 append-only：以最新为准 ---------- */
    const second = await T.reviewSubmission(h, teacher, sub8.comparisonId, {
      verdict: 'CORRECT',
      score: 90,
      comment: '复核后认可等价表达',
    });
    const secondData = A.assertOkEnvelope(second.res);
    assert.notEqual(secondData.id, reviewData.id, '二次复评应新增 teaching_reviews 行（append-only）');
    assert.equal(secondData.grade, 'CORRECT');
    assert.equal(secondData.score, 90);
    assert.equal(await h.count('teaching_reviews'), 2);
    const [cmp2] = await h.rows(
      'SELECT teacher_grade, teacher_score, teacher_comment, version FROM teaching_comparisons WHERE id = ?',
      [sub8.comparisonId],
    );
    assert.equal(cmp2.teacher_grade, 'CORRECT');
    assert.equal(Number(cmp2.teacher_score), 90);
    assert.equal(cmp2.teacher_comment, '复核后认可等价表达');
    assert.equal(Number(cmp2.version), 3);
    const latestView = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/submissions`, token: student8 }),
    );
    assert.equal(latestView.items[0].latestReview.grade, 'CORRECT', '以最新复评为准（grade=CORRECT）');
    assert.equal(latestView.items[0].teacherScore, 90);

    /* ---------- 复评校验 422 / 404 / 403 ---------- */
    const badCases = [
      {
        label: 'verdict 非法',
        body: { verdict: 'MAYBE' },
        status: 422,
        bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
        field: 'verdict',
      },
      {
        label: 'score 越界',
        body: { verdict: 'CORRECT', score: 101 },
        status: 422,
        bizCode: 'VALIDATION_OUT_OF_RANGE',
        field: 'score',
      },
      {
        label: 'itemVerdicts[].verdict 非法',
        body: { verdict: 'CORRECT', itemVerdicts: [{ itemKey: 'PROPOSITION:p1', verdict: 'MAYBE' }] },
        status: 422,
        bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
        field: 'itemVerdicts[0].verdict',
      },
    ];
    for (const c of badCases) {
      auditBase = await h.auditMaxId();
      const res = await T.reviewSubmission(h, teacher, sub11.comparisonId, c.body);
      const data = A.assertErrorEnvelope(res.res, { status: c.status, bizCode: c.bizCode });
      assert.equal(data.issues[0].field, c.field, `${c.label}：issues[0].field 不符`);
      A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
        eventType: 'MEMBER_PERMISSION',
        action: 'teaching.review.submit',
        result: 'FAILED',
      });
      assert.equal(await h.count('teaching_reviews'), 2, `${c.label}：校验失败不得新增复评留痕`);
    }

    auditBase = await h.auditMaxId();
    const missing = await T.reviewSubmission(h, teacher, 999999, { verdict: 'CORRECT' });
    const missingData = A.assertErrorEnvelope(missing.res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
    assert.equal(missingData.resource, 'TEACHING_SUBMISSION');
    assert.equal(Number(missingData.id), 999999);
    await h.expectAuditDelta(auditBase, 1);

    // 学生打复评端点 → 403 FORBIDDEN_NOT_CREATOR / NOT_TEACHER + ACCESS_DENIED
    auditBase = await h.auditMaxId();
    const stuReview = await T.reviewSubmission(h, student8, sub8.comparisonId, { verdict: 'CORRECT' });
    A.assertErrorEnvelope(stuReview.res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_CREATOR',
      dataIncludes: { reason: 'NOT_TEACHER' },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'ACCESS_DENIED',
      action: 'access.denied',
      result: 'DENIED',
    });

    // 跨班复评：管理员 #1 在 class2 建/发布练习、#31 提交 → 教师 #21 复评 → 403 NOT_CLASS_TEACHER
    const class2 = await T.setupPublishedPractice(
      h,
      admin,
      { classId: ids.TEACHING.CLASS_B_ID, title: 'B 班复评越权目标' },
      'PUB-17-08-B',
    );
    const subB = A.assertOkEnvelope(
      (await T.submitAnswer(h, studentB, class2.practiceId, T.studentExactAnswer(class2.itemId))).res,
    );
    auditBase = await h.auditMaxId();
    const crossReview = await T.reviewSubmission(h, teacher, subB.comparisonId, { verdict: 'CORRECT' });
    A.assertErrorEnvelope(crossReview.res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_MEMBER',
      dataIncludes: { reason: 'NOT_CLASS_TEACHER', classId: ids.TEACHING.CLASS_B_ID },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'ACCESS_DENIED',
      action: 'access.denied',
      result: 'DENIED',
    });
    assert.equal(await h.count('teaching_reviews'), 2, '跨班复评被拒不得新增留痕');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC17-08/3 学生练习详情 mySubmissions[].latestReview 回显最新复评且不回显 reviewerId（GAP-029 已关闭）', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student8 = await h.loginAs(ids.USERS.CREATOR);
    const published = await T.setupPublishedPractice(
      h,
      teacher,
      { title: '详情反馈回显练习', answerPolicy: 'AFTER_SUBMIT' },
      'PUB-17-08-3',
    );
    const sub = A.assertOkEnvelope(
      (await T.submitAnswer(h, student8, published.practiceId, T.studentDiffAnswer(published.itemId))).res,
    );
    A.assertOkEnvelope(
      (await T.reviewSubmission(h, teacher, sub.comparisonId, { verdict: 'PARTIAL', score: 75, comment: '需加强' })).res,
    );
    const detail = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${published.practiceId}`, token: student8 }),
    );
    const mine = detail.mySubmissions[0];
    assert.equal(mine.reviewStatus, 'REVIEWED');
    // §2.2(g)：TeachingPracticeDetailDTO 的（学生）mySubmissions[] 为 TeachingSubmissionDTO，
    // 其 `latestReview` 应回显最新复评（GAP-029 已由 backend 修复：详情侧取最新复评并走 toStudentReviewView）。
    assert.ok(mine.latestReview, 'mySubmissions[].latestReview 应为最新复评对象（非 null）');
    assert.equal(mine.latestReview.grade, 'PARTIAL');
    assert.ok(!('reviewerId' in mine.latestReview), '学生视图不应回显 reviewerId');
  } finally {
    await h.cleanup();
  }
});
