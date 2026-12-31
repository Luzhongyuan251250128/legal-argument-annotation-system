'use strict';

/**
 * tests/e2e/teaching/TC-UC16-03.test.js —— TC-UC16-03 教师组卷（练习编排：临时副本原文/固化区间/知识点）
 *
 * 依据：设计 F6 / UC-16（练习编排/组卷，RID-F6-03）、BR-72/75（临时副本与字符索引）、
 *      docs/specs/backend-modules.md §2.2(g)（POST /teaching/practices 入参与 DTO、bizCode 映射）、
 *      database/README.md §13（教学底座：班级 #1/#2、教师 #21/#1）、tests/helpers/teaching.js。
 *
 * 覆盖判据（HTTP + DB 双断言；子例各自独立重建教学底座）：
 *   /1 学生打教师端点 → 403 FORBIDDEN_NOT_CREATOR（`reason:'NOT_TEACHER'`）、教师跨班 → 403
 *      FORBIDDEN_NOT_MEMBER（`reason:'NOT_CLASS_TEACHER'`, classId:2），各写 ACCESS_DENIED 审计 1 行；
 *   /2 入参校验 422/404（title/items/sourceText/题目上限/知识点/区间/截止/maxAttempts/answerPolicy/
 *      difficulty/itemType/指南版本/班级不存在）→ 不落库 + `MEMBER_PERMISSION/teaching.practice.create/FAILED` 审计；
 *   /3 缺 classId/externalClassId 的必填校验 → 422 VALIDATION_REQUIRED_FIELD_MISSING（`issues[0]={bizCode,field,detail}`，GAP-028 已关闭）；
 *   /4 成功组卷：DRAFT 草稿、`copy_text` 临时副本与 `text_length_utf16`、`range_start/range_end` 固化、
 *      `teaching_item_knowledge_points` 映射、审计 SUCCESS +1；
 *   /5 只读 GET（classes/practices/detail）不写业务审计；#21 仅 class1、#1 两班可见；
 *   /6 多题组卷（题号 1/2、题独立知识点）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

before(() => h.start());
after(() => h.stop());

test('TC-UC16-03/1 组卷越权：学生 → 403 FORBIDDEN_NOT_CREATOR / 教师跨班 → 403 FORBIDDEN_NOT_MEMBER（ACCESS_DENIED 审计）', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A); // #21：仅 class1 教师
    const student = await h.loginAs(ids.USERS.CREATOR); // #8：class1 学生

    // 未登录 401 AUTH_REQUIRED
    const noAuth = await h.request({ method: 'POST', path: '/teaching/practices', body: T.practiceBody() });
    A.assertErrorEnvelope(noAuth, { status: 401, bizCode: 'AUTH_REQUIRED' });

    // 学生打教师端点 → 403 FORBIDDEN_NOT_CREATOR / reason NOT_TEACHER
    let auditBase = await h.auditMaxId();
    const stuCreate = await T.createPractice(h, student);
    A.assertErrorEnvelope(stuCreate.res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_CREATOR',
      dataIncludes: { reason: 'NOT_TEACHER' },
    });
    let audits = await h.expectAuditDelta(auditBase, 1, '学生建练习 403 审计');
    A.assertAuditRow(audits[0], { eventType: 'ACCESS_DENIED', action: 'access.denied', result: 'DENIED' });
    assert.equal(Number(audits[0].operator_id), ids.USERS.CREATOR);
    assert.equal(audits[0].trace_id, stuCreate.res.body.traceId);
    assert.equal(await h.count('teaching_exercises'), 0, '403 不得落库');

    // 教师跨班（#21 → class2）→ 403 FORBIDDEN_NOT_MEMBER / reason NOT_CLASS_TEACHER
    auditBase = await h.auditMaxId();
    const crossCreate = await T.createPractice(h, teacher, { classId: ids.TEACHING.CLASS_B_ID });
    A.assertErrorEnvelope(crossCreate.res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_MEMBER',
      dataIncludes: { reason: 'NOT_CLASS_TEACHER', classId: ids.TEACHING.CLASS_B_ID },
    });
    audits = await h.expectAuditDelta(auditBase, 1, '教师跨班 403 审计');
    A.assertAuditRow(audits[0], { eventType: 'ACCESS_DENIED', action: 'access.denied', result: 'DENIED' });
    assert.equal(await h.count('teaching_exercises'), 0, '403 不得落库');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-03/2 组卷入参校验 422/404：不落库且每条写 FAILED 审计', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const tooManyItems = Array.from({ length: 21 }, () => T.itemInput());
    const badCases = [
      { label: 'title 缺失', overrides: { title: '' }, status: 422, bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING' },
      { label: 'items 为空', overrides: { items: [] }, status: 422, bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING' },
      {
        label: 'sourceText 为空',
        overrides: { items: [{ sourceText: '' }] },
        status: 422,
        bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
      },
      { label: '题目超过 20 道', overrides: { items: tooManyItems }, status: 422, bizCode: 'VALIDATION_OUT_OF_RANGE' },
      {
        label: '知识点代码不存在',
        overrides: { items: [T.itemInput({ knowledgePointCodes: ['KP-NOPE'] })] },
        status: 422,
        bizCode: 'VALIDATION_TARGET_UNKNOWN',
      },
      {
        label: '目标区间起止只给其一',
        overrides: { items: [T.itemInput({ rangeStart: 3, rangeEnd: undefined })] },
        status: 422,
        bizCode: 'VALIDATION_OUT_OF_RANGE',
      },
      {
        label: '目标区间越界',
        overrides: { items: [T.itemInput({ rangeStart: 0, rangeEnd: T.TEXT.length + 1 })] },
        status: 422,
        bizCode: 'VALIDATION_OUT_OF_RANGE',
      },
      {
        label: '截止时间早于当前',
        overrides: { deadlineAt: new Date(Date.now() - 60 * 1000).toISOString() },
        status: 422,
        bizCode: 'VALIDATION_OUT_OF_RANGE',
      },
      { label: 'maxAttempts 下界', overrides: { maxAttempts: 0 }, status: 422, bizCode: 'VALIDATION_OUT_OF_RANGE' },
      { label: 'maxAttempts 上界', overrides: { maxAttempts: 10 }, status: 422, bizCode: 'VALIDATION_OUT_OF_RANGE' },
      {
        label: 'answerPolicy 非法',
        overrides: { answerPolicy: 'ALWAYS' },
        status: 422,
        bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
      },
      {
        label: 'difficulty 非法',
        overrides: { items: [T.itemInput({ difficulty: 'HARDEST' })] },
        status: 422,
        bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
      },
      {
        label: 'itemType 非法',
        overrides: { items: [T.itemInput({ itemType: 'HALF' })] },
        status: 422,
        bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
      },
      {
        label: '指南版本不存在',
        overrides: { guidelineVersionId: 999999 },
        status: 422,
        bizCode: 'VALIDATION_TARGET_UNKNOWN',
      },
      { label: '班级不存在', overrides: { classId: 999999 }, status: 404, bizCode: 'NOT_FOUND_TASK' },
    ];
    for (const c of badCases) {
      const auditBase = await h.auditMaxId();
      const res = await T.createPractice(h, teacher, c.overrides);
      A.assertErrorEnvelope(res.res, { status: c.status, bizCode: c.bizCode });
      if (c.status === 404) {
        assert.equal(res.res.body.data.resource, 'TEACHING_CLASS', `${c.label}：data.resource 应为 TEACHING_CLASS`);
      }
      if (c.status === 422) {
        assert.ok(
          res.res.body.data && Array.isArray(res.res.body.data.issues) && res.res.body.data.issues.length > 0,
          `${c.label}：422 data 应含 issues[]`,
        );
        assert.equal(
          res.res.body.data.issues[0].bizCode,
          c.bizCode,
          `${c.label}：顶层 bizCode 应等于 issues[0].bizCode`,
        );
      }
      const rows = await h.expectAuditDelta(auditBase, 1, `${c.label} 失败审计`);
      A.assertAuditRow(rows[0], {
        eventType: 'MEMBER_PERMISSION',
        action: 'teaching.practice.create',
        result: 'FAILED',
      });
      assert.equal(await h.count('teaching_exercises'), 0, `${c.label}：校验失败不得落库`);
      assert.equal(await h.count('teaching_exercise_items'), 0, `${c.label}：校验失败不得落题目`);
    }
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-03/3 缺 classId 与 externalClassId：必填缺失 422 VALIDATION_REQUIRED_FIELD_MISSING（GAP-028 已关闭）', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: '/teaching/practices',
      token: teacher,
      // 无 classId 且无 externalClassId（缺班级归属必填项）
      body: {
        title: '缺班级归属的练习',
        items: [T.itemInput()],
      },
    });
    // 契约（§2.2(g) bizCode 表「必填缺失 → 422 VALIDATION_REQUIRED_FIELD_MISSING」）：
    // issues[0] 与 invalidWith 全量 422 同形 `{bizCode, field, detail}`（GAP-028 已由 backend 修复：二选一必填校验）。
    A.assertErrorEnvelope(res, {
      status: 422,
      bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
      dataIncludes: {
        issues: [{ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'classId', detail: '缺少必填字段 classId' }],
      },
    });
    const rows = await h.expectAuditDelta(auditBase, 1, '缺 classId 失败审计');
    A.assertAuditRow(rows[0], { eventType: 'MEMBER_PERMISSION', action: 'teaching.practice.create', result: 'FAILED' });
    assert.equal(await h.count('teaching_exercises'), 0);
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-03/4 成功组卷：临时副本原文/UTF-16 长度/固化区间/知识点映射落库 + 审计 SUCCESS', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const auditBase = await h.auditMaxId();
    const created = await T.createPractice(h, teacher);
    const data = A.assertOkEnvelope(created.res);

    // HTTP DTO（TeachingPracticeDetailDTO）
    assert.equal(data.status, 'DRAFT');
    assert.equal(data.classId, ids.TEACHING.CLASS_A_ID);
    assert.equal(data.guidelineVersionId, ids.SEED.GUIDELINE_VERSION_ID);
    assert.equal(data.standardSource, 'TEACHER_NEW');
    assert.equal(data.answerPolicy, 'AFTER_SUBMIT');
    assert.equal(data.attemptLimit, 3);
    assert.equal(data.allowLateSubmit, false);
    assert.equal(data.passScore, 60);
    assert.deepEqual(data.statsConfig, { bestAttemptOnly: true, weakThresholdPercent: 60 });
    assert.equal(data.entryEnabled, false);
    assert.equal(data.createdBy, ids.TEACHING.TEACHER_A);
    assert.equal(data.publishedBy, null);
    assert.deepEqual(data.standardAnswers, []);

    assert.equal(data.items.length, 1);
    const item = data.items[0];
    assert.equal(item.exerciseId, data.id);
    assert.equal(item.seqNo, 1);
    assert.equal(item.itemType, 'FULL');
    assert.equal(item.copyText, T.TEXT, '题目下发的应是临时副本原文 copyText');
    assert.equal(item.textLengthUtf16, T.TEXT.length, 'textLengthUtf16 应为 UTF-16 码元数（= JS length）');
    assert.equal(item.rangeStart, T.S1.start);
    assert.equal(item.rangeEnd, T.S4.end);
    assert.equal(item.difficulty, 'MEDIUM');
    assert.equal(item.score, 10);
    assert.equal(item.suggestedSeconds, 300);
    assert.equal(item.version, 1);

    // DB：teaching_exercises / teaching_exercise_items / teaching_item_knowledge_points
    assert.equal(await h.count('teaching_exercises'), 1);
    const [ex] = await h.rows(
      'SELECT id, class_id, title, guideline_version_id, standard_source, status, answer_policy, deadline_at, ' +
        'attempt_limit, allow_late_submit, pass_score, created_by, published_by, published_at, version ' +
        'FROM teaching_exercises WHERE id = ?',
      [data.id],
    );
    assert.equal(Number(ex.class_id), ids.TEACHING.CLASS_A_ID);
    assert.equal(ex.title, '买卖合同论证练习（UC-16/17/18）');
    assert.equal(Number(ex.guideline_version_id), ids.SEED.GUIDELINE_VERSION_ID);
    assert.equal(ex.standard_source, 'TEACHER_NEW');
    assert.equal(ex.status, 'DRAFT');
    assert.equal(ex.answer_policy, 'AFTER_SUBMIT');
    assert.ok(ex.deadline_at instanceof Date, 'deadline_at 应落库为 DATETIME');
    assert.equal(Number(ex.attempt_limit), 3);
    assert.equal(Number(ex.allow_late_submit), 0);
    assert.equal(Number(ex.pass_score), 60);
    assert.equal(Number(ex.created_by), ids.TEACHING.TEACHER_A);
    assert.equal(ex.published_by, null);
    assert.equal(ex.published_at, null);

    const itemRows = await h.rows(
      'SELECT id, seq_no, item_type, copy_text, text_length_utf16, range_start, range_end, difficulty, score, ' +
        'suggested_seconds, version FROM teaching_exercise_items WHERE exercise_id = ? ORDER BY seq_no',
      [data.id],
    );
    assert.equal(itemRows.length, 1);
    assert.equal(itemRows[0].copy_text, T.TEXT, 'DB copy_text 应保存临时副本原文（不改写生产 documents 原文）');
    assert.equal(Number(itemRows[0].text_length_utf16), T.TEXT.length);
    assert.equal(Number(itemRows[0].range_start), T.S1.start);
    assert.equal(Number(itemRows[0].range_end), T.S4.end);
    assert.equal(itemRows[0].item_type, 'FULL');

    const ikp = await h.rows(
      'SELECT ikp.item_id, ikp.knowledge_point_id, ikp.weight, kp.kp_code ' +
        'FROM teaching_item_knowledge_points ikp JOIN teaching_knowledge_points kp ON kp.id = ikp.knowledge_point_id ' +
        'WHERE ikp.item_id = ? ORDER BY ikp.knowledge_point_id',
      [item.id],
    );
    assert.deepEqual(
      ikp.map((row) => [Number(row.knowledge_point_id), row.kp_code, Number(row.weight)]),
      [
        [ids.TEACHING.KNOWLEDGE_POINT_ID_BY_CODE['KP-GF'], 'KP-GF', 1],
        [ids.TEACHING.KNOWLEDGE_POINT_ID_BY_CODE['KP-GM'], 'KP-GM', 1],
      ],
      '题目×知识点映射应与 knowledgePointCodes 一致',
    );

    const audits = await h.expectAuditDelta(auditBase, 1, '组卷成功审计');
    A.assertAuditRow(audits[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.create',
      result: 'SUCCESS',
    });
    assert.equal(Number(audits[0].operator_id), ids.TEACHING.TEACHER_A);
    assert.equal(audits[0].entity_type, 'teaching_practice');
    assert.equal(Number(audits[0].entity_id), data.id);
    assert.equal(audits[0].trace_id, created.res.body.traceId, '审计 trace_id 应等于响应 traceId');
    assert.equal(audits[0].task_id, null, '教学审计不挂生产 task_id');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-03/5 只读 GET 不写审计；#21 仅 class1、#1 两班教师可见全部练习', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const admin = await h.loginAdmin();

    const created = await T.createPractice(h, teacher);
    const data = A.assertOkEnvelope(created.res);

    const auditBase = await h.auditMaxId();
    const classes = await h.request({ method: 'GET', path: '/teaching/classes', token: teacher });
    const clsData = A.assertOkEnvelope(classes);
    assert.deepEqual(
      clsData.items.map((c) => [c.classId, c.memberRole]),
      [[ids.TEACHING.CLASS_A_ID, 'teacher']],
      '教师 #21 应只看到所授班级 class1（memberRole=teacher）',
    );
    assert.equal(clsData.total, 1);

    const list = await h.request({ method: 'GET', path: '/teaching/practices', token: teacher });
    const listData = A.assertOkEnvelope(list);
    assert.equal(listData.total, 1);
    assert.equal(listData.items[0].id, data.id);
    assert.equal(listData.items[0].entryEnabled, false, 'DRAFT 草稿 entryEnabled 应为 false');

    const detail = await h.request({ method: 'GET', path: `/teaching/practices/${data.id}`, token: teacher });
    const detailData = A.assertOkEnvelope(detail);
    assert.equal(detailData.viewerRole, 'teacher');
    assert.equal(detailData.items[0].copyText, T.TEXT);
    await h.expectAuditDelta(auditBase, 0, '教学只读 GET 成功不写业务审计');

    // 管理员 #1 为两班教师：class2 建练习；#21 仅见 class1
    const class2 = await T.createPractice(h, admin, {
      classId: ids.TEACHING.CLASS_B_ID,
      title: 'B 班练习（管理员教师）',
    });
    const class2Data = A.assertOkEnvelope(class2.res);
    assert.equal(class2Data.classId, ids.TEACHING.CLASS_B_ID);
    assert.equal(class2Data.createdBy, ids.SEED.ADMIN_USER_ID);

    const list21 = A.assertOkEnvelope(await h.request({ method: 'GET', path: '/teaching/practices', token: teacher }));
    assert.equal(list21.total, 1, '#21 只应看到所授班级（class1）的练习');
    assert.ok(list21.items.every((p) => p.classId === ids.TEACHING.CLASS_A_ID));
    const listAdmin = A.assertOkEnvelope(await h.request({ method: 'GET', path: '/teaching/practices', token: admin }));
    assert.equal(listAdmin.total, 2, '管理员 #1 为两班教师，应看到 class1 + class2 两条练习');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-03/6 多题组卷：题号 1/2、各题独立知识点与临时副本长度', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const multiText = T.SEGMENTS.S1.text;
    const multi = await T.createPractice(h, teacher, {
      title: '多题练习（跨文段组卷）',
      items: [
        T.itemInput(),
        {
          sourceText: multiText,
          itemType: 'PROPOSITION_ONLY',
          knowledgePointCodes: ['KP-SM'],
          difficulty: 'EASY',
        },
      ],
    });
    const multiData = A.assertOkEnvelope(multi.res);
    assert.equal(multiData.items.length, 2);
    assert.deepEqual(
      multiData.items.map((i) => [i.seqNo, i.itemType, i.textLengthUtf16]),
      [
        [1, 'FULL', T.TEXT.length],
        [2, 'PROPOSITION_ONLY', multiText.length],
      ],
    );
    const multiRows = await h.rows(
      'SELECT seq_no, copy_text, text_length_utf16, range_start, range_end FROM teaching_exercise_items WHERE exercise_id = ? ORDER BY seq_no',
      [multiData.id],
    );
    assert.equal(multiRows.length, 2);
    assert.equal(multiRows[1].copy_text, multiText);
    assert.equal(Number(multiRows[1].text_length_utf16), multiText.length);
    assert.equal(multiRows[1].range_start, null);
    assert.equal(multiRows[1].range_end, null);
    const multiIkp = await h.rows(
      'SELECT i.seq_no, ikp.knowledge_point_id FROM teaching_item_knowledge_points ikp ' +
        'JOIN teaching_exercise_items i ON i.id = ikp.item_id WHERE i.exercise_id = ? ORDER BY i.seq_no, ikp.knowledge_point_id',
      [multiData.id],
    );
    assert.deepEqual(
      multiIkp.map((row) => [Number(row.seq_no), Number(row.knowledge_point_id)]),
      [
        [1, ids.TEACHING.KNOWLEDGE_POINT_ID_BY_CODE['KP-GF']],
        [1, ids.TEACHING.KNOWLEDGE_POINT_ID_BY_CODE['KP-GM']],
        [2, ids.TEACHING.KNOWLEDGE_POINT_ID_BY_CODE['KP-SM']],
      ],
    );
  } finally {
    await h.cleanup();
  }
});
