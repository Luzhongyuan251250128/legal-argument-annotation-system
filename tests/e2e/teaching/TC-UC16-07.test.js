'use strict';

/**
 * tests/e2e/teaching/TC-UC16-07.test.js —— TC-UC16-07 练习下架与归档（状态迁移 / 写阻断 / 学生端入口置灰与历史只读）
 *
 * 依据：设计 F6 / UC-16（下架与归档 RID-F6-16）、BR-69、docs/specs/backend-modules.md §2.2(g)
 *      （`unpublish`：PUBLISHED → UNPUBLISHED，学生端入口置灰、历史作答只读保留；`archive`：DRAFT/UNPUBLISHED →
 *      ARCHIVED，归档后全部写操作阻断；bizCode 映射 NOT_PUBLISHED / MUST_UNPUBLISH_FIRST / PRACTICE_ARCHIVED /
 *      PRACTICE_NOT_PUBLISHED / PRACTICE_PUBLISHED_FROZEN）。
 *
 * 覆盖判据（HTTP + DB 双断言）：
 *   /1 生命周期：DRAFT 下架 409 NOT_PUBLISHED → 发布 → 学生提交 → 下架 200 UNPUBLISHED（entryEnabled:false；
 *      学生列表仍可见历史、详情 200、新提交 409 PRACTICE_NOT_PUBLISHED）→ 下架后允许改标准答案（新版本 v2）
 *      → 重新发布 200 → 归档 200 ARCHIVED（审计各 1 行 SUCCESS）；
 *   /2 归档阻断与守卫：PUBLISHED 归档 409 `MUST_UNPUBLISH_FIRST`；ARCHIVED 再归档同 409；
 *      ARCHIVED 发布 409 `PRACTICE_ARCHIVED`、改标准答案 409 `PRACTICE_ARCHIVED`、学生提交 409 `PRACTICE_NOT_PUBLISHED`、
 *      下架 409 `NOT_PUBLISHED`；
 *   /3 越权与 404：学生下架/归档 → 403 `FORBIDDEN_NOT_CREATOR`（`NOT_TEACHER`）；教师跨班下架/归档 → 403
 *      `FORBIDDEN_NOT_MEMBER`（`NOT_CLASS_TEACHER`）；不存在练习 → 404 `NOT_FOUND_TASK`；各写审计 1 行。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

before(() => h.start());
after(() => h.stop());

test('TC-UC16-07/1 下架/归档生命周期：学生历史只读保留、下架后可改题、重新发布、归档成功', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);

    /* ---------- DRAFT 下架 → 409 NOT_PUBLISHED ---------- */
    const draft = await T.createPractice(h, teacher, { title: '未发布即下架' });
    const draftData = A.assertOkEnvelope(draft.res);
    let auditBase = await h.auditMaxId();
    const unpublishDraft = await h.request({
      method: 'POST',
      path: `/teaching/practices/${draftData.id}/unpublish`,
      token: teacher,
    });
    A.assertErrorEnvelope(unpublishDraft, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'NOT_PUBLISHED', status: 'DRAFT' },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.unpublish',
      result: 'DENIED',
    });
    assert.equal((await h.rows('SELECT status FROM teaching_exercises WHERE id = ?', [draftData.id]))[0].status, 'DRAFT');

    /* ---------- 发布 → 学生提交 → 下架 ---------- */
    const published = await T.setupPublishedPractice(h, teacher, { title: '下架与历史只读练习' }, 'PUB-UNPUB-1');
    const practiceId = published.practiceId;
    const itemId = published.itemId;

    const submit = await T.submitAnswer(h, student, practiceId, T.studentExactAnswer(itemId));
    const submitData = A.assertOkEnvelope(submit.res);
    assert.equal(submitData.replayed, false);
    assert.equal(submitData.attemptNo, 1);

    auditBase = await h.auditMaxId();
    const unpublish = await h.request({
      method: 'POST',
      path: `/teaching/practices/${practiceId}/unpublish`,
      token: teacher,
    });
    const unpublishData = A.assertOkEnvelope(unpublish);
    assert.equal(unpublishData.status, 'UNPUBLISHED');
    assert.equal(unpublishData.entryEnabled, false, '下架后 entryEnabled 应为 false（学生端入口置灰）');
    let audits = await h.expectAuditDelta(auditBase, 1, '下架成功审计');
    A.assertAuditRow(audits[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.unpublish',
      result: 'SUCCESS',
    });
    const [exRow] = await h.rows(
      'SELECT status, published_by, published_at FROM teaching_exercises WHERE id = ?',
      [practiceId],
    );
    assert.equal(exRow.status, 'UNPUBLISHED');
    assert.equal(Number(exRow.published_by), ids.TEACHING.TEACHER_A, '下架后保留 published_by 历史');
    assert.ok(exRow.published_at instanceof Date, '下架后保留 published_at 历史');

    /* ---------- 学生端：列表仍可见（entryEnabled:false）、详情与历史作答只读、新提交被拒 ---------- */
    const studentList = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: '/teaching/practices', token: student }),
    );
    const listed = studentList.items.find((p) => p.id === practiceId);
    assert.ok(listed, '下架后学生仍应看到本人已作答的历史练习（只读可见）');
    assert.equal(listed.status, 'UNPUBLISHED');
    assert.equal(listed.entryEnabled, false, '下架后学生端入口应置灰（entryEnabled:false）');

    const detail = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}`, token: student }),
    );
    assert.equal(detail.entryEnabled, false);
    assert.equal(detail.mySubmissions.length, 1, '历史作答应只读保留');
    assert.equal(detail.mySubmissions[0].resultSetId, submitData.resultSetId);
    assert.equal(detail.mySubmissions[0].attemptNo, 1);

    auditBase = await h.auditMaxId();
    const lateSubmit = await T.submitAnswer(h, student, practiceId, T.studentExactAnswer(itemId));
    A.assertErrorEnvelope(lateSubmit.res, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'PRACTICE_NOT_PUBLISHED', status: 'UNPUBLISHED' },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.submission.submit',
      result: 'DENIED',
    });
    assert.equal(await h.count('teaching_result_sets'), 2, '被拒提交不得新增结果集（1 标准答案 + 1 学生作答）');

    /* ---------- 下架后允许改题（新标准答案版本 v2）→ 重新发布 ---------- */
    auditBase = await h.auditMaxId();
    const v2 = await T.confirmStandardAnswer(h, teacher, practiceId, itemId);
    const v2Data = A.assertOkEnvelope(v2.res);
    assert.equal(v2Data.versionNo, 2, '下架后应允许生成新标准答案版本（发布后冻结 → 须先下架）');
    await h.expectAuditDelta(auditBase, 1, '下架后新标准答案版本审计');

    auditBase = await h.auditMaxId();
    const republish = await T.publishPractice(h, teacher, practiceId, 'PUB-UNPUB-2');
    const republishData = A.assertOkEnvelope(republish.res);
    assert.equal(republishData.status, 'PUBLISHED');
    assert.equal(republishData.entryEnabled, true);
    assert.equal(republishData.replayed, false);
    await h.expectAuditDelta(auditBase, 1, '重新发布审计');
    assert.equal(await h.count('teaching_publications'), 1, '重新发布复用同一发布快照行（upsert）');

    /* ---------- 归档（UNPUBLISHED 才能归档；先下架再归档） ---------- */
    A.assertOkEnvelope(
      await h.request({ method: 'POST', path: `/teaching/practices/${practiceId}/unpublish`, token: teacher }),
    );
    auditBase = await h.auditMaxId();
    const archive = await h.request({ method: 'POST', path: `/teaching/practices/${practiceId}/archive`, token: teacher });
    const archiveData = A.assertOkEnvelope(archive);
    assert.equal(archiveData.status, 'ARCHIVED');
    assert.equal(archiveData.entryEnabled, false);
    audits = await h.expectAuditDelta(auditBase, 1, '归档成功审计');
    A.assertAuditRow(audits[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.archive',
      result: 'SUCCESS',
    });
    const [archivedRow] = await h.rows('SELECT status FROM teaching_exercises WHERE id = ?', [practiceId]);
    assert.equal(archivedRow.status, 'ARCHIVED');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-07/2 归档守卫与写阻断：PUBLISHED 归档 409 MUST_UNPUBLISH_FIRST；ARCHIVED 全写操作阻断', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);

    // PUBLISHED 状态归档 → 409 MUST_UNPUBLISH_FIRST
    const published = await T.setupPublishedPractice(h, teacher, { title: '已发布即归档' }, 'PUB-GUARD-1');
    let auditBase = await h.auditMaxId();
    const archivePub = await h.request({
      method: 'POST',
      path: `/teaching/practices/${published.practiceId}/archive`,
      token: teacher,
    });
    A.assertErrorEnvelope(archivePub, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'MUST_UNPUBLISH_FIRST', status: 'PUBLISHED' },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.archive',
      result: 'DENIED',
    });
    assert.equal((await h.rows('SELECT status FROM teaching_exercises WHERE id = ?', [published.practiceId]))[0].status, 'PUBLISHED');

    // 下架 → 归档 → 归档后全写操作阻断
    A.assertOkEnvelope(
      await h.request({ method: 'POST', path: `/teaching/practices/${published.practiceId}/unpublish`, token: teacher }),
    );
    A.assertOkEnvelope(
      await h.request({ method: 'POST', path: `/teaching/practices/${published.practiceId}/archive`, token: teacher }),
    );

    // 再归档 → 409 MUST_UNPUBLISH_FIRST（allowedFrom DRAFT/UNPUBLISHED）
    auditBase = await h.auditMaxId();
    const archiveAgain = await h.request({
      method: 'POST',
      path: `/teaching/practices/${published.practiceId}/archive`,
      token: teacher,
    });
    A.assertErrorEnvelope(archiveAgain, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'MUST_UNPUBLISH_FIRST', status: 'ARCHIVED' },
    });
    await h.expectAuditDelta(auditBase, 1);

    // 归档后发布 → 409 PRACTICE_ARCHIVED
    auditBase = await h.auditMaxId();
    const publishArchived = await T.publishPractice(h, teacher, published.practiceId, 'PUB-GUARD-2');
    A.assertErrorEnvelope(publishArchived.res, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'PRACTICE_ARCHIVED', status: 'ARCHIVED' },
    });
    await h.expectAuditDelta(auditBase, 1);

    // 归档后下架 → 409 NOT_PUBLISHED
    auditBase = await h.auditMaxId();
    const unpublishArchived = await h.request({
      method: 'POST',
      path: `/teaching/practices/${published.practiceId}/unpublish`,
      token: teacher,
    });
    A.assertErrorEnvelope(unpublishArchived, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'NOT_PUBLISHED', status: 'ARCHIVED' },
    });
    await h.expectAuditDelta(auditBase, 1);

    // 归档后改标准答案 → 409 PRACTICE_ARCHIVED
    auditBase = await h.auditMaxId();
    const answerArchived = await T.confirmStandardAnswer(h, teacher, published.practiceId, published.itemId);
    A.assertErrorEnvelope(answerArchived.res, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'PRACTICE_ARCHIVED', status: 'ARCHIVED' },
    });
    await h.expectAuditDelta(auditBase, 1);

    // 归档后学生提交 → 409 PRACTICE_NOT_PUBLISHED
    auditBase = await h.auditMaxId();
    const submitArchived = await T.submitAnswer(h, student, published.practiceId, T.studentExactAnswer(published.itemId));
    A.assertErrorEnvelope(submitArchived.res, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'PRACTICE_NOT_PUBLISHED', status: 'ARCHIVED' },
    });
    await h.expectAuditDelta(auditBase, 1);

    // 归档后业务表无新增：结果集仍仅 1 行标准答案；发布快照仍 1 行
    assert.equal(await h.count('teaching_result_sets'), 1);
    assert.equal(await h.count('teaching_publications'), 1);
    assert.equal(await h.count('teaching_comparisons'), 0);

    // 学生端列表仍可见历史练习（PUBLISHED 后归档：无本人作答 → 不应出现）
    const list = A.assertOkEnvelope(await h.request({ method: 'GET', path: '/teaching/practices', token: student }));
    assert.equal(list.total, 0, '无本人作答的 ARCHIVED 练习不应出现在学生列表');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-07/3 下架/归档越权与 404：学生 403 NOT_TEACHER、教师跨班 403 NOT_CLASS_TEACHER、不存在 404', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);
    const admin = await h.loginAdmin();

    const published = await T.setupPublishedPractice(h, teacher, { title: '越权下架目标' }, 'PUB-AUTH-1');

    // 学生下架/归档 → 403 FORBIDDEN_NOT_CREATOR reason NOT_TEACHER
    for (const actionPath of ['unpublish', 'archive']) {
      const auditBase = await h.auditMaxId();
      const res = await h.request({
        method: 'POST',
        path: `/teaching/practices/${published.practiceId}/${actionPath}`,
        token: student,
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
    }
    assert.equal((await h.rows('SELECT status FROM teaching_exercises WHERE id = ?', [published.practiceId]))[0].status, 'PUBLISHED');

    // 管理员 #1 在 class2 发布练习 → 教师 #21 跨班下架/归档 → 403 NOT_CLASS_TEACHER
    const class2 = await T.setupPublishedPractice(
      h,
      admin,
      { classId: ids.TEACHING.CLASS_B_ID, title: 'B 班已发布练习（跨班越权目标）' },
      'PUB-B-1',
    );
    for (const actionPath of ['unpublish', 'archive']) {
      const auditBase = await h.auditMaxId();
      const res = await h.request({
        method: 'POST',
        path: `/teaching/practices/${class2.practiceId}/${actionPath}`,
        token: teacher,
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
    }
    assert.equal((await h.rows('SELECT status FROM teaching_exercises WHERE id = ?', [class2.practiceId]))[0].status, 'PUBLISHED');

    // 不存在的练习 → 404 NOT_FOUND_TASK（resource TEACHING_PRACTICE）
    for (const actionPath of ['unpublish', 'archive']) {
      const auditBase = await h.auditMaxId();
      const res = await h.request({ method: 'POST', path: `/teaching/practices/999999/${actionPath}`, token: teacher });
      const data = A.assertErrorEnvelope(res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
      assert.equal(data.resource, 'TEACHING_PRACTICE');
      assert.equal(Number(data.id), 999999);
      await h.expectAuditDelta(auditBase, 1);
    }
  } finally {
    await h.cleanup();
  }
});
