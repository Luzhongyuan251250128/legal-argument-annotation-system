'use strict';

/**
 * tests/e2e/teaching/TC-UC18-04.test.js —— TC-UC18-04 针对性练习（薄弱知识点 → 新练习草稿；同班/同指南/同口径）
 *
 * 依据：设计 F6 / UC-18（F-T6 针对性练习，RID-F6-15；承接 UC-18→UC-16）、BR-80、
 *      docs/specs/backend-modules.md §2.2(g)（`POST /teaching/practices/:practiceId/targeted-practices`：
 *      「同班级/同指南/同口径，返回草稿 DTO + `sourcePracticeId` + `targetedKnowledgePointIds`；来源练习 id
 *      记入新练习 description（teaching_exercises 无来源列），目标知识点落 teaching_item_knowledge_points」；
 *      成功审计 `MEMBER_PERMISSION`/`teaching.targeted-practice.create`/`SUCCESS`）。
 *
 * 覆盖判据（HTTP + DB 双断言）：
 *   /1 薄弱知识点自动选取：差异化作答 + 复评后，针对薄弱知识点（KP-GF/KP-GM/KP-SM/KP-SF，accuracy 0 → WEAK）
 *      生成同班/同指南/同口径的新练习草稿（1 题、copyText=sourceText、item_knowledge_points 4 行、
 *      description 记来源练习 id）+ 审计 SUCCESS；原练习不变；
 *   /2 显式知识点覆盖：`knowledgePointCodes:['KP-SM','KP-GM-L']` → targetedKnowledgePointIds [3,5]；
 *   /3 入参 422（缺 title/sourceText、deadlineAt 过期、maxAttempts 越界）与越权 403/404（学生 NOT_TEACHER、
 *      教师跨班 NOT_CLASS_TEACHER、不存在练习 404）+ 审计。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

const NEW_TEXT = '新的针对性练习原文：当事人应当按照约定全面履行自己的义务。';

before(() => h.start());
after(() => h.stop());

test('TC-UC18-04/1 针对性练习：薄弱知识点 → 同班/同指南/同口径草稿 + item_knowledge_points + 审计 SUCCESS', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);
    const published = await T.setupPublishedPractice(
      h,
      teacher,
      { title: '源头练习（学情统计）', statsConfig: { bestAttemptOnly: true, weakThresholdPercent: 60 } },
      'PUB-18-04-1',
    );
    const { practiceId, itemId } = published;

    // 差异化作答 + 复评 → 知识点 KP-GF/KP-GM/KP-SM/KP-SF 均为 WEAK（accuracy 0）
    const sub = A.assertOkEnvelope((await T.submitAnswer(h, student, practiceId, T.studentDiffAnswer(itemId))).res);
    A.assertOkEnvelope(
      (await T.reviewSubmission(h, teacher, sub.comparisonId, { verdict: 'INCORRECT', score: 30 })).res,
    );
    const stats = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/stats`, token: teacher }),
    );
    const weakIds = stats.dimensions.knowledgePoints
      .filter((p) => p.level === 'WEAK' && p.knowledgePointId !== null)
      .map((p) => p.knowledgePointId)
      .sort((a, b) => a - b);
    assert.deepEqual(weakIds, [1, 2, 3, 4], '薄弱知识点应为 KP-GF/KP-GM/KP-SM/KP-SF（#1–#4）');

    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: `/teaching/practices/${practiceId}/targeted-practices`,
      token: teacher,
      body: { title: '针对性练习：薄弱知识点巩固', sourceText: NEW_TEXT },
    });
    const data = A.assertOkEnvelope(res);

    // HTTP DTO：新练习草稿（同班/同指南/同口径）+ 来源练习 + 目标知识点
    assert.notEqual(data.id, practiceId, '应生成新的练习草稿');
    assert.equal(data.status, 'DRAFT');
    assert.equal(data.classId, ids.TEACHING.CLASS_A_ID, '同班级');
    assert.equal(data.guidelineVersionId, ids.SEED.GUIDELINE_VERSION_ID, '同指南版本');
    assert.equal(data.answerPolicy, 'AFTER_SUBMIT', '同口径：answerPolicy 继承来源练习');
    assert.equal(data.attemptLimit, 3, '同口径：attemptLimit 继承来源练习');
    assert.equal(data.passScore, 60, '同口径：passScore 继承来源练习');
    assert.deepEqual(data.statsConfig, { bestAttemptOnly: true, weakThresholdPercent: 60 }, '同口径：statsConfig 继承');
    assert.equal(data.standardSource, 'TEACHER_NEW');
    assert.equal(data.createdBy, ids.TEACHING.TEACHER_A);
    assert.equal(data.entryEnabled, false);
    assert.equal(data.sourcePracticeId, practiceId);
    assert.deepEqual(
      data.targetedKnowledgePointIds.slice().sort((a, b) => a - b),
      [1, 2, 3, 4],
      '默认取统计中的薄弱知识点（level=WEAK 且有知识点 id）',
    );
    assert.ok(
      typeof data.description === 'string' && data.description.includes(String(practiceId)),
      '来源练习 id 应记入新练习 description（teaching_exercises 无来源列）',
    );
    assert.equal(data.items.length, 1);
    const item = data.items[0];
    assert.equal(item.exerciseId, data.id);
    assert.equal(item.seqNo, 1);
    assert.equal(item.itemType, 'FULL');
    assert.equal(item.copyText, NEW_TEXT);
    assert.equal(item.textLengthUtf16, NEW_TEXT.length);
    assert.equal(item.rangeStart, null);
    assert.equal(item.rangeEnd, null);
    assert.deepEqual(data.standardAnswers, []);

    // DB：新练习草稿 + 题目 + 4 条知识点映射
    assert.equal(await h.count('teaching_exercises'), 2);
    const [newEx] = await h.rows(
      'SELECT id, class_id, title, description, guideline_version_id, standard_source, status, answer_policy, ' +
        'attempt_limit, pass_score, stats_scope_json, created_by FROM teaching_exercises WHERE id = ?',
      [data.id],
    );
    assert.equal(Number(newEx.class_id), ids.TEACHING.CLASS_A_ID);
    assert.equal(newEx.title, '针对性练习：薄弱知识点巩固');
    assert.ok(String(newEx.description).includes(String(practiceId)));
    assert.equal(Number(newEx.guideline_version_id), ids.SEED.GUIDELINE_VERSION_ID);
    assert.equal(newEx.standard_source, 'TEACHER_NEW');
    assert.equal(newEx.status, 'DRAFT');
    assert.equal(newEx.answer_policy, 'AFTER_SUBMIT');
    assert.equal(Number(newEx.attempt_limit), 3);
    assert.equal(Number(newEx.pass_score), 60);
    assert.equal(Number(newEx.created_by), ids.TEACHING.TEACHER_A);

    const newItems = await h.rows(
      'SELECT id, seq_no, copy_text, text_length_utf16 FROM teaching_exercise_items WHERE exercise_id = ?',
      [data.id],
    );
    assert.equal(newItems.length, 1);
    assert.equal(newItems[0].copy_text, NEW_TEXT);
    assert.equal(Number(newItems[0].text_length_utf16), NEW_TEXT.length);

    const ikp = await h.rows(
      'SELECT knowledge_point_id FROM teaching_item_knowledge_points WHERE item_id = ? ORDER BY knowledge_point_id',
      [newItems[0].id],
    );
    assert.deepEqual(
      ikp.map((r) => Number(r.knowledge_point_id)),
      [1, 2, 3, 4],
      '目标知识点应落 teaching_item_knowledge_points',
    );

    // 原练习未被修改（仍 PUBLISHED、题数与知识点不变）
    const [origin] = await h.rows(
      'SELECT status, title, stats_scope_json FROM teaching_exercises WHERE id = ?',
      [practiceId],
    );
    assert.equal(origin.status, 'PUBLISHED');
    assert.equal(origin.title, '源头练习（学情统计）');
    assert.equal(await h.count('teaching_exercise_items', 'exercise_id = ?', [practiceId]), 1);
    assert.equal(await h.count('teaching_item_knowledge_points', 'item_id = ?', [itemId]), 2);

    // 审计
    const audits = await h.expectAuditDelta(auditBase, 1, '针对性练习创建审计');
    A.assertAuditRow(audits[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.targeted-practice.create',
      result: 'SUCCESS',
    });
    assert.equal(Number(audits[0].operator_id), ids.TEACHING.TEACHER_A);
    assert.equal(audits[0].entity_type, 'teaching_practice');
    assert.equal(Number(audits[0].entity_id), data.id);
  } finally {
    await h.cleanup();
  }
});

test('TC-UC18-04/2 显式 knowledgePointCodes：针对性练习目标知识点取显式值（KP-SM / KP-GM-L）', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const published = await T.setupPublishedPractice(h, teacher, { title: '针对性练习显式知识点' }, 'PUB-18-04-2');

    const res = await h.request({
      method: 'POST',
      path: `/teaching/practices/${published.practiceId}/targeted-practices`,
      token: teacher,
      body: {
        title: '针对性练习：显式知识点',
        sourceText: NEW_TEXT,
        knowledgePointCodes: ['KP-SM', 'KP-GM-L'],
      },
    });
    const data = A.assertOkEnvelope(res);
    assert.deepEqual(data.targetedKnowledgePointIds, [3, 5], '显式 knowledgePointCodes 应覆盖薄弱知识点自动选取');
    assert.equal(data.sourcePracticeId, published.practiceId);
    const ikp = await h.rows(
      'SELECT ikp.knowledge_point_id, kp.kp_code FROM teaching_item_knowledge_points ikp ' +
        'JOIN teaching_knowledge_points kp ON kp.id = ikp.knowledge_point_id ' +
        'JOIN teaching_exercise_items i ON i.id = ikp.item_id WHERE i.exercise_id = ? ORDER BY ikp.knowledge_point_id',
      [data.id],
    );
    assert.deepEqual(
      ikp.map((r) => [Number(r.knowledge_point_id), r.kp_code]),
      [
        [ids.TEACHING.KNOWLEDGE_POINT_ID_BY_CODE['KP-SM'], 'KP-SM'],
        [ids.TEACHING.KNOWLEDGE_POINT_ID_BY_CODE['KP-GM-L'], 'KP-GM-L'],
      ],
    );
  } finally {
    await h.cleanup();
  }
});

test('TC-UC18-04/3 针对性练习校验 422 与越权 403/404（审计 FAILED / ACCESS_DENIED）', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);
    const admin = await h.loginAdmin();
    const published = await T.setupPublishedPractice(h, teacher, { title: '针对性练习校验源' }, 'PUB-18-04-3');
    const class2 = await T.createPractice(h, admin, {
      classId: ids.TEACHING.CLASS_B_ID,
      title: 'B 班针对性练习越权源',
    });
    const class2Data = A.assertOkEnvelope(class2.res);
    const path = `/teaching/practices/${published.practiceId}/targeted-practices`;

    /* ---------- 入参校验 422 ---------- */
    const badCases = [
      {
        label: '缺 title',
        body: { sourceText: NEW_TEXT },
        bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
        field: 'title',
      },
      {
        label: '缺 sourceText',
        body: { title: '针对性练习' },
        bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
        field: 'sourceText',
      },
      {
        label: 'deadlineAt 早于当前',
        body: { title: '针对性练习', sourceText: NEW_TEXT, deadlineAt: new Date(Date.now() - 60000).toISOString() },
        bizCode: 'VALIDATION_OUT_OF_RANGE',
        field: 'deadlineAt',
      },
      {
        label: 'maxAttempts 越界',
        body: { title: '针对性练习', sourceText: NEW_TEXT, maxAttempts: 0 },
        bizCode: 'VALIDATION_OUT_OF_RANGE',
        field: 'maxAttempts',
      },
    ];
    for (const c of badCases) {
      const auditBase = await h.auditMaxId();
      const res = await h.request({ method: 'POST', path, token: teacher, body: c.body });
      const data = A.assertErrorEnvelope(res, { status: 422, bizCode: c.bizCode });
      assert.equal(data.issues[0].field, c.field, `${c.label}：issues[0].field 不符`);
      A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
        eventType: 'MEMBER_PERMISSION',
        action: 'teaching.targeted-practice.create',
        result: 'FAILED',
      });
      assert.equal(await h.count('teaching_exercises'), 2, `${c.label}：校验失败不得新建练习（源 2 个）`);
    }

    /* ---------- 越权 403 ---------- */
    let auditBase = await h.auditMaxId();
    let res = await h.request({
      method: 'POST',
      path,
      token: student,
      body: { title: '针对性练习', sourceText: NEW_TEXT },
    });
    A.assertErrorEnvelope(res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_CREATOR',
      dataIncludes: { reason: 'NOT_TEACHER' },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'ACCESS_DENIED',
      action: 'access.denied',
      result: 'DENIED',
    });

    auditBase = await h.auditMaxId();
    res = await h.request({
      method: 'POST',
      path: `/teaching/practices/${class2Data.id}/targeted-practices`,
      token: teacher,
      body: { title: '针对性练习', sourceText: NEW_TEXT },
    });
    A.assertErrorEnvelope(res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_MEMBER',
      dataIncludes: { reason: 'NOT_CLASS_TEACHER', classId: ids.TEACHING.CLASS_B_ID },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'ACCESS_DENIED',
      action: 'access.denied',
      result: 'DENIED',
    });
    assert.equal(await h.count('teaching_exercises'), 2, '越权不得新建练习');

    /* ---------- 404 源练习不存在 ---------- */
    auditBase = await h.auditMaxId();
    res = await h.request({
      method: 'POST',
      path: '/teaching/practices/999999/targeted-practices',
      token: teacher,
      body: { title: '针对性练习', sourceText: NEW_TEXT },
    });
    const missingData = A.assertErrorEnvelope(res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
    assert.equal(missingData.resource, 'TEACHING_PRACTICE');
    assert.equal(Number(missingData.id), 999999);
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.targeted-practice.create',
      result: 'FAILED',
    });
  } finally {
    await h.cleanup();
  }
});
