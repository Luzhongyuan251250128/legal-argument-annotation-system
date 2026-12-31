'use strict';

/**
 * tests/e2e/teaching/TC-16-06.test.js —— TC-UC16-06 发布快照与班级隔离（快照 upsert / 班级可见性 / 跨班 403）
 *
 * 依据：设计 F6 / UC-16（发布锁定与班级隔离，RID-F6-05/06/07/09）、BR-78（班级数据隔离）、
 *      docs/specs/backend-modules.md §2.2(g)（publication 快照、`teaching_publications` 唯一键
 *      `uk_tpub_exercise_class(exercise_id, class_id)`、学生列表「本班 PUBLISHED + 本人已作答历史」）、
 *      database/teaching_schema.sql（teaching_publications.snapshot_json/snapshot_hash）、database/README.md §13。
 *
 * 覆盖判据（HTTP + DB 双断言）：
 *   /1 下架后再发布：publication 仍 1 行（upsert 唯一键 (exercise_id, class_id)），snapshot_hash / published_at 刷新，
 *      审计 `teaching.practice.publish` 累计 2 行 SUCCESS；
 *   /2 班级隔离：class1 学生可见已发布练习（entryEnabled:true）且看不到 class2 内容；class2 学生 #31/#99 列表不含
 *      class1 练习、详情 403 `FORBIDDEN_NOT_MEMBER`（`reason:'NOT_IN_CLASS'`, classId:1）+ ACCESS_DENIED 审计；
 *      各角色 `GET /teaching/classes` 仅返回本班（#1 两班教师返回 2 条）；学生详情未提交前不下发标准答案；
 *      `?status=PUBLISHED` 过滤生效、非法 status → 422 `VALIDATION_ACTION_NOT_ALLOWED`。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

before(() => h.start());
after(() => h.stop());

test('TC-UC16-06/1 下架后再发布：teaching_publications 唯一键 upsert（仍 1 行），快照哈希/时间刷新，审计累计 2 行', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const published = await T.setupPublishedPractice(h, teacher, { title: '可重复发布练习' }, 'PUB-1');
    const [first] = await h.rows(
      'SELECT id, published_by, published_at, snapshot_hash, snapshot_json FROM teaching_publications WHERE exercise_id = ?',
      [published.practiceId],
    );
    assert.equal(await h.count('teaching_publications'), 1);
    const firstHash = first.snapshot_hash;
    assert.match(firstHash, /^[0-9a-f]{64}$/);

    // 下架 → 再次发布（新 key）
    const unpublish = await h.request({
      method: 'POST',
      path: `/teaching/practices/${published.practiceId}/unpublish`,
      token: teacher,
    });
    const unpublishData = A.assertOkEnvelope(unpublish);
    assert.equal(unpublishData.status, 'UNPUBLISHED');
    assert.equal(unpublishData.entryEnabled, false);

    const auditBase = await h.auditMaxId();
    const republish = await T.publishPractice(h, teacher, published.practiceId, 'PUB-2');
    const republishData = A.assertOkEnvelope(republish.res);
    assert.equal(republishData.status, 'PUBLISHED');
    assert.equal(republishData.replayed, false);
    assert.equal(republishData.publicationId, Number(first.id), '再次发布应复用同一 publication 行（唯一键 upsert）');
    assert.match(republishData.snapshotHash, /^[0-9a-f]{64}$/);

    const pubs = await h.rows(
      'SELECT id, published_by, published_at, snapshot_hash, snapshot_json FROM teaching_publications WHERE exercise_id = ?',
      [published.practiceId],
    );
    assert.equal(pubs.length, 1, 'teaching_publications 应仍为 1 行（uk_tpub_exercise_class 唯一键）');
    assert.equal(pubs[0].snapshot_hash, republishData.snapshotHash);
    assert.notEqual(pubs[0].snapshot_hash, firstHash, '再次发布应刷新快照（publishedAt 变化 → snapshot_hash 变化）');
    const snapshot = typeof pubs[0].snapshot_json === 'string' ? JSON.parse(pubs[0].snapshot_json) : pubs[0].snapshot_json;
    assert.equal(snapshot.exerciseId, published.practiceId);
    assert.equal(snapshot.classId, ids.TEACHING.CLASS_A_ID);
    assert.equal(snapshot.items.length, 1);
    assert.equal(snapshot.items[0].itemId, published.itemId);
    assert.equal(snapshot.items[0].rangeStart, T.S1.start);
    assert.equal(snapshot.items[0].rangeEnd, T.S4.end);

    const audits = await h.expectAuditDelta(auditBase, 1, '再次发布审计');
    A.assertAuditRow(audits[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.publish',
      result: 'SUCCESS',
    });
    assert.equal(
      await h.count('teaching_publications'),
      1,
      '发布快照（题目/标准答案/指南版本/临时副本字符索引）应每练习×班级仅 1 份',
    );
    const idem = await h.rows('SELECT scope, scope_key, idem_key FROM idempotency_records ORDER BY id');
    assert.deepEqual(
      idem.map((r) => [r.scope, r.scope_key, r.idem_key]),
      [
        ['PRACTICE_PUBLISH', String(published.practiceId), 'PUB-1'],
        ['PRACTICE_PUBLISH', String(published.practiceId), 'PUB-2'],
      ],
      '两次成功发布各写 1 条 PRACTICE_PUBLISH 幂等记录（scopeKey=String(practiceId)）',
    );
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-06/2 班级隔离：classes/practices 可见范围、跨班详情 403（ACCESS_DENIED 审计）、学生未提交不下发标准答案', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A); // #21
    const studentA = await h.loginAs(ids.USERS.CREATOR); // #8 class1 学生
    const studentA2 = await h.loginAs(ids.USERS.ANNOTATOR_A); // #11 class1 学生
    const studentB = await h.loginAs(ids.USERS.DUAL_ROLE); // #31 class2 学生
    const studentB2 = await h.loginAs(ids.USERS.NON_MEMBER_ADJUDICATOR); // #99 class2 学生
    const admin = await h.loginAdmin(); // #1 两班教师

    const published = await T.setupPublishedPractice(h, teacher, { title: 'A 班已发布练习' }, 'PUB-A-1');
    const practiceId = published.practiceId;

    /* ---------- 各角色 GET /teaching/classes 仅返回本班 ---------- */
    const clsOf = async (token, expected) => {
      const res = await h.request({ method: 'GET', path: '/teaching/classes', token });
      const data = A.assertOkEnvelope(res);
      assert.deepEqual(
        data.items.map((c) => [c.classId, c.memberRole, c.externalClassId]).sort(),
        expected.slice().sort(),
        `classes 列表不符：${JSON.stringify(data.items)}`,
      );
      assert.equal(data.total, expected.length);
    };
    await clsOf(teacher, [[ids.TEACHING.CLASS_A_ID, 'teacher', ids.TEACHING.CLASS_A_EXTERNAL_ID]]);
    await clsOf(studentA, [[ids.TEACHING.CLASS_A_ID, 'student', ids.TEACHING.CLASS_A_EXTERNAL_ID]]);
    await clsOf(studentA2, [[ids.TEACHING.CLASS_A_ID, 'student', ids.TEACHING.CLASS_A_EXTERNAL_ID]]);
    await clsOf(studentB, [[ids.TEACHING.CLASS_B_ID, 'student', ids.TEACHING.CLASS_B_EXTERNAL_ID]]);
    await clsOf(studentB2, [[ids.TEACHING.CLASS_B_ID, 'student', ids.TEACHING.CLASS_B_EXTERNAL_ID]]);
    await clsOf(admin, [
      [ids.TEACHING.CLASS_A_ID, 'teacher', ids.TEACHING.CLASS_A_EXTERNAL_ID],
      [ids.TEACHING.CLASS_B_ID, 'teacher', ids.TEACHING.CLASS_B_EXTERNAL_ID],
    ]);

    /* ---------- 列表可见性：class1 学生可见 PUBLISHED；class2 学生不可见 ---------- */
    const listA = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: '/teaching/practices', token: studentA }),
    );
    assert.equal(listA.total, 1);
    assert.equal(listA.items[0].id, practiceId);
    assert.equal(listA.items[0].entryEnabled, true, '已发布练习对 class1 学生 entryEnabled 应为 true');
    assert.equal(listA.items[0].status, 'PUBLISHED');

    const listB = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: '/teaching/practices', token: studentB }),
    );
    assert.equal(listB.total, 0, 'class2 学生列表不得出现 class1 练习（班级隔离）');
    const listB2 = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: '/teaching/practices', token: studentB2 }),
    );
    assert.equal(listB2.total, 0);

    const listFiltered = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: '/teaching/practices?status=PUBLISHED', token: teacher }),
    );
    assert.equal(listFiltered.total, 1);
    const badStatus = await h.request({ method: 'GET', path: '/teaching/practices?status=BAD', token: teacher });
    A.assertErrorEnvelope(badStatus, { status: 422, bizCode: 'VALIDATION_ACTION_NOT_ALLOWED' });

    /* ---------- 详情：class1 学生可读但标准答案隐藏（AFTER_SUBMIT 未提交）；class2 学生 403 ---------- */
    const detailA = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}`, token: studentA }),
    );
    assert.equal(detailA.viewerRole, 'student');
    assert.equal(detailA.id, practiceId);
    assert.equal(detailA.items.length, 1);
    assert.equal(detailA.items[0].copyText, T.TEXT, '学生可见题目临时副本原文');
    assert.deepEqual(detailA.standardAnswers, [], 'AFTER_SUBMIT 策略下未提交前标准答案不下发');
    assert.deepEqual(detailA.mySubmissions, []);
    assert.equal(detailA.entryEnabled, true);

    let auditBase = await h.auditMaxId();
    const detailB = await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}`, token: studentB });
    A.assertErrorEnvelope(detailB, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_MEMBER',
      dataIncludes: { reason: 'NOT_IN_CLASS', classId: ids.TEACHING.CLASS_A_ID },
    });
    const audits = await h.expectAuditDelta(auditBase, 1, 'class2 学生跨班详情 403 审计');
    A.assertAuditRow(audits[0], { eventType: 'ACCESS_DENIED', action: 'access.denied', result: 'DENIED' });
    assert.equal(Number(audits[0].operator_id), ids.USERS.DUAL_ROLE);
    assert.equal(audits[0].trace_id, detailB.body.traceId);

    // class2 学生跨班列表（?classId=1 不改变可见范围：仍 0 条）；跨班提交由 17-01 覆盖
    const listBFiltered = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: '/teaching/practices?classId=1', token: studentB }),
    );
    assert.equal(listBFiltered.total, 0, 'class2 学生即使传 classId=1 也看不到 class1 练习');

    /* ---------- 教师 #21 详情可见标准答案（含 4 命题/3 关系） ---------- */
    const detailT = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}`, token: teacher }),
    );
    assert.equal(detailT.viewerRole, 'teacher');
    assert.equal(detailT.standardAnswers.length, 1);
    assert.equal(detailT.standardAnswers[0].status, 'LOCKED');
    assert.equal(detailT.standardAnswers[0].propositions.length, 4);
    assert.equal(detailT.standardAnswers[0].relations.length, 3);
    assert.equal(detailT.standardAnswers[0].reusedFromTaskDocumentId, null);

    /* ---------- 管理员 #1（两班教师）可见 class1 已发布练习；class2 无练习故列表仅 1 条 ---------- */
    const listAdmin = A.assertOkEnvelope(
      await h.request({ method: 'GET', path: '/teaching/practices', token: admin }),
    );
    assert.equal(listAdmin.total, 1);
    assert.equal(listAdmin.items[0].classId, ids.TEACHING.CLASS_A_ID);

    /* ---------- 只读成功不写业务审计 ---------- */
    auditBase = await h.auditMaxId();
    A.assertOkEnvelope(await h.request({ method: 'GET', path: '/teaching/practices', token: studentA }));
    A.assertOkEnvelope(await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}`, token: studentA2 }));
    await h.expectAuditDelta(auditBase, 0, '教学只读 GET 成功不写业务审计');
    // publication 仍 1 行；跨班 403 不改变业务表
    assert.equal(await h.count('teaching_publications'), 1);
    assert.equal(await h.count('teaching_exercises'), 1);
  } finally {
    await h.cleanup();
  }
});
