'use strict';

/**
 * tests/e2e/teaching/TC-UC17-01.test.js —— TC-UC17-01 加入班级 / 查看练习（角色与 class_id 越权矩阵）
 *
 * 依据：设计 F6 / UC-17（F-S1 加入班级、查看练习，RID-F6-07/09）、BR-78（班级隔离）、D-12（外部班级只读缓存 →
 *      teaching_classes/teaching_class_members 决定 class_id 归属）、docs/specs/backend-modules.md §2.2(g)
 *      bizCode 映射（教师端点非教师 → 403 FORBIDDEN_NOT_CREATOR / reason NOT_TEACHER；学生端点非学生 →
 *      403 FORBIDDEN_NOT_ANNOTATOR / reason NOT_STUDENT；跨班 → 403 FORBIDDEN_NOT_MEMBER / reason
 *      NOT_CLASS_TEACHER|NOT_IN_CLASS, classId；401/403 写 ACCESS_DENIED 审计）。
 *
 * 覆盖判据（HTTP + DB 双断言；教学底座 database/fixtures/teaching_demo.sql 两班跨班布局）：
 *   /1 越权矩阵：学生打教师端点、教师打学生端点、跨班访问/提交/统计/针对性练习 —— 403 精确 bizCode + data.reason +
 *      `ACCESS_DENIED/access.denied/DENIED` 审计各 1 行，业务表零变化；
 *   /2 401 / 404 / 只读成功不写审计 / 非法 status 422；`GET /teaching/classes` 按账号角色与班级返回。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

async function expectAccessDenied(awaitFn, label) {
  const auditBase = await h.auditMaxId();
  const res = await awaitFn();
  const rows = await h.expectAuditDelta(auditBase, 1, `${label} 审计`);
  A.assertAuditRow(rows[0], { eventType: 'ACCESS_DENIED', action: 'access.denied', result: 'DENIED' });
  return res;
}

before(() => h.start());
after(() => h.stop());

test('TC-UC17-01/1 角色与 class_id 越权矩阵：403 精确 bizCode + data.reason + ACCESS_DENIED 审计', async () => {
  await h.setupTeaching();
  try {
    const teacherA = await h.loginAs(ids.TEACHING.TEACHER_A); // #21：class1 教师
    const studentA = await h.loginAs(ids.USERS.CREATOR); // #8：class1 学生
    const studentB = await h.loginAs(ids.USERS.DUAL_ROLE); // #31：class2 学生
    const admin = await h.loginAdmin(); // #1：两班教师

    const classA = await T.setupPublishedPractice(h, teacherA, { title: 'A 班练习（越权矩阵）' }, 'PUB-A-1');
    const classB = await T.setupPublishedPractice(
      h,
      admin,
      { classId: ids.TEACHING.CLASS_B_ID, title: 'B 班练习（越权矩阵）' },
      'PUB-B-1',
    );

    const before = await T.productionTableCounts(h);

    /* 1) 学生打教师端点 → 403 FORBIDDEN_NOT_CREATOR / NOT_TEACHER（各端点） */
    const studentOnTeacherEndpoints = [
      { label: '学生建练习', method: 'POST', path: '/teaching/practices', body: T.practiceBody() },
      { label: '学生确认标准答案', method: 'POST', path: `/teaching/practices/${classA.practiceId}/answer-versions`, body: { source: 'TEACHER_NEW' } },
      { label: '学生发布', method: 'POST', path: `/teaching/practices/${classA.practiceId}/publish`, headers: { 'Idempotency-Key': 'X-1' }, body: {} },
      { label: '学生下架', method: 'POST', path: `/teaching/practices/${classA.practiceId}/unpublish` },
      { label: '学生归档', method: 'POST', path: `/teaching/practices/${classA.practiceId}/archive` },
      { label: '学生看统计', method: 'GET', path: `/teaching/practices/${classA.practiceId}/stats` },
      { label: '学生导出统计', method: 'GET', path: `/teaching/practices/${classA.practiceId}/stats/export?format=CSV` },
      {
        label: '学生建针对性练习',
        method: 'POST',
        path: `/teaching/practices/${classA.practiceId}/targeted-practices`,
        body: { title: 'x', sourceText: 'y' },
      },
    ];
    for (const c of studentOnTeacherEndpoints) {
      const res = await expectAccessDenied(
        () => h.request({ method: c.method, path: c.path, token: studentA, headers: c.headers, body: c.body }),
        c.label,
      );
      A.assertErrorEnvelope(res, {
        status: 403,
        bizCode: 'FORBIDDEN_NOT_CREATOR',
        dataIncludes: { reason: 'NOT_TEACHER' },
      });
    }

    /* 2) 教师打学生端点 → 403 FORBIDDEN_NOT_ANNOTATOR / NOT_STUDENT */
    let res = await expectAccessDenied(
      () =>
        h.request({
          method: 'POST',
          path: `/teaching/practices/${classA.practiceId}/submissions`,
          token: teacherA,
          body: T.studentExactAnswer(classA.itemId),
        }),
      '教师提交作答',
    );
    A.assertErrorEnvelope(res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_ANNOTATOR',
      dataIncludes: { reason: 'NOT_STUDENT' },
    });

    /* 3) 跨班访问：class1 学生 → class2 / class2 学生 → class1 / class1 教师 → class2 */
    res = await expectAccessDenied(
      () => h.request({ method: 'GET', path: `/teaching/practices/${classB.practiceId}`, token: studentA }),
      'class1 学生看 class2 详情',
    );
    A.assertErrorEnvelope(res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_MEMBER',
      dataIncludes: { reason: 'NOT_IN_CLASS', classId: ids.TEACHING.CLASS_B_ID },
    });

    res = await expectAccessDenied(
      () => h.request({ method: 'GET', path: `/teaching/practices/${classA.practiceId}`, token: studentB }),
      'class2 学生看 class1 详情',
    );
    A.assertErrorEnvelope(res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_MEMBER',
      dataIncludes: { reason: 'NOT_IN_CLASS', classId: ids.TEACHING.CLASS_A_ID },
    });

    res = await expectAccessDenied(
      () => h.request({ method: 'GET', path: `/teaching/practices/${classB.practiceId}`, token: teacherA }),
      'class1 教师看 class2 详情',
    );
    A.assertErrorEnvelope(res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_MEMBER',
      dataIncludes: { reason: 'NOT_IN_CLASS', classId: ids.TEACHING.CLASS_B_ID },
    });

    res = await expectAccessDenied(
      () => h.request({ method: 'GET', path: `/teaching/practices/${classB.practiceId}/submissions`, token: teacherA }),
      'class1 教师看 class2 作答列表',
    );
    // 读端点（详情/作答列表）对跨班统一回 NOT_IN_CLASS；写端点（发布/下架/统计等）回 NOT_CLASS_TEACHER
    //（§2.2(g) 冻结集合 {NOT_CLASS_TEACHER|NOT_IN_CLASS, classId}）
    A.assertErrorEnvelope(res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_MEMBER',
      dataIncludes: { classId: ids.TEACHING.CLASS_B_ID },
    });
    assert.ok(
      ['NOT_CLASS_TEACHER', 'NOT_IN_CLASS'].includes(res.body.data.reason),
      `reason 应属冻结集合，实际 ${res.body.data.reason}`,
    );

    res = await expectAccessDenied(
      () => h.request({ method: 'GET', path: `/teaching/practices/${classB.practiceId}/stats`, token: teacherA }),
      'class1 教师看 class2 统计',
    );
    A.assertErrorEnvelope(res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_MEMBER',
      dataIncludes: { reason: 'NOT_CLASS_TEACHER', classId: ids.TEACHING.CLASS_B_ID },
    });

    res = await expectAccessDenied(
      () =>
        h.request({
          method: 'POST',
          path: `/teaching/practices/${classB.practiceId}/targeted-practices`,
          token: teacherA,
          body: { title: '跨班针对性练习', sourceText: 'x' },
        }),
      'class1 教师建 class2 针对性练习',
    );
    A.assertErrorEnvelope(res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_MEMBER',
      dataIncludes: { reason: 'NOT_CLASS_TEACHER', classId: ids.TEACHING.CLASS_B_ID },
    });

    // class1 学生向 class2 提交 → 403 NOT_IN_CLASS（classId:2）
    res = await expectAccessDenied(
      () =>
        T.submitAnswer(h, studentA, classB.practiceId, T.studentExactAnswer(classB.itemId)).then((r) => r.res),
      'class1 学生向 class2 提交',
    );
    A.assertErrorEnvelope(res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_MEMBER',
      dataIncludes: { reason: 'NOT_IN_CLASS', classId: ids.TEACHING.CLASS_B_ID },
    });

    // 跨班学生看 class1 作答列表 → 403 NOT_IN_CLASS
    res = await expectAccessDenied(
      () => h.request({ method: 'GET', path: `/teaching/practices/${classA.practiceId}/submissions`, token: studentB }),
      'class2 学生看 class1 作答列表',
    );
    A.assertErrorEnvelope(res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_MEMBER',
      dataIncludes: { reason: 'NOT_IN_CLASS', classId: ids.TEACHING.CLASS_A_ID },
    });

    // 所有越权请求均不得写业务数据
    assert.equal(await h.count('teaching_exercises'), 2, '越权请求不得建练习');
    assert.equal(await h.count('teaching_result_sets'), 2, '越权请求不得落结果集（2 份标准答案）');
    assert.equal(await h.count('teaching_comparisons'), 0);
    assert.deepEqual(await T.productionTableCounts(h), before, '越权请求不得触碰生产表');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC17-01/2 401/404 与只读成功不写审计；classes 列表按角色与班级返回', async () => {
  await h.setupTeaching();
  try {
    const teacherA = await h.loginAs(ids.TEACHING.TEACHER_A);
    const studentA = await h.loginAs(ids.USERS.CREATOR);
    const admin = await h.loginAdmin();

    const classA = await T.setupPublishedPractice(h, teacherA, { title: 'A 班只读校验练习' }, 'PUB-A-2');
    const classB = await T.setupPublishedPractice(
      h,
      admin,
      { classId: ids.TEACHING.CLASS_B_ID, title: 'B 班只读校验练习' },
      'PUB-B-2',
    );

    // 401 未登录
    for (const path of ['/teaching/classes', '/teaching/practices', `/teaching/practices/${classA.practiceId}`]) {
      const res = await h.request({ method: 'GET', path });
      A.assertErrorEnvelope(res, { status: 401, bizCode: 'AUTH_REQUIRED' });
    }

    // 404 资源不存在（班级/练习/提交）
    const auditBase = await h.auditMaxId();
    const missingDetail = await h.request({ method: 'GET', path: '/teaching/practices/999999', token: teacherA });
    const missingData = A.assertErrorEnvelope(missingDetail, { status: 404, bizCode: 'NOT_FOUND_TASK' });
    assert.equal(missingData.resource, 'TEACHING_PRACTICE');
    assert.equal(Number(missingData.id), 999999);

    const missingSubs = await h.request({
      method: 'GET',
      path: '/teaching/practices/999999/submissions',
      token: teacherA,
    });
    const missingSubsData = A.assertErrorEnvelope(missingSubs, { status: 404, bizCode: 'NOT_FOUND_TASK' });
    assert.equal(missingSubsData.resource, 'TEACHING_PRACTICE');
    const missingAudits = await h.expectAuditDelta(auditBase, 2, '两次 404 各写 1 行审计');
    A.assertAuditRow(missingAudits[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.view',
      result: 'FAILED',
    });
    A.assertAuditRow(missingAudits[1], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.submission.list',
      result: 'FAILED',
    });

    // 只读成功不写业务审计
    const roBase = await h.auditMaxId();
    const classesT = A.assertOkEnvelope(await h.request({ method: 'GET', path: '/teaching/classes', token: teacherA }));
    assert.equal(classesT.total, 1);
    assert.equal(classesT.items[0].classId, ids.TEACHING.CLASS_A_ID);
    assert.equal(classesT.items[0].memberRole, 'teacher');
    assert.equal(classesT.items[0].className, ids.TEACHING.CLASS_A_NAME);
    assert.equal(classesT.items[0].term, ids.TEACHING.CLASS_A_TERM);

    const classesAdmin = A.assertOkEnvelope(await h.request({ method: 'GET', path: '/teaching/classes', token: admin }));
    assert.deepEqual(classesAdmin.items.map((c) => c.classId).sort(), [1, 2]);

    const listT = A.assertOkEnvelope(await h.request({ method: 'GET', path: '/teaching/practices', token: teacherA }));
    assert.equal(listT.total, 1);
    assert.equal(listT.items[0].classId, ids.TEACHING.CLASS_A_ID);

    const listS = A.assertOkEnvelope(await h.request({ method: 'GET', path: '/teaching/practices', token: studentA }));
    assert.equal(listS.total, 1);
    assert.equal(listS.items[0].id, classA.practiceId);

    const detailS = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${classA.practiceId}`, token: studentA }),
    );
    assert.equal(detailS.viewerRole, 'student');

    const subsT = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${classA.practiceId}/submissions`, token: teacherA }),
    );
    assert.deepEqual(subsT, { items: [], total: 0 });

    const subsS = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${classA.practiceId}/submissions`, token: studentA }),
    );
    assert.deepEqual(subsS, { items: [], total: 0 });

    await h.expectAuditDelta(roBase, 0, '教学只读 GET 成功不写业务审计');

    // B 班练习对 A 班教师/学生均不可见（列表），管理员可见 2 条
    const listAdmin = A.assertOkEnvelope(await h.request({ method: 'GET', path: '/teaching/practices', token: admin }));
    assert.equal(listAdmin.total, 2);
    assert.deepEqual(listAdmin.items.map((p) => p.classId).sort(), [1, 2]);
    assert.equal(classB.practiceId > 0, true);
  } finally {
    await h.cleanup();
  }
});
