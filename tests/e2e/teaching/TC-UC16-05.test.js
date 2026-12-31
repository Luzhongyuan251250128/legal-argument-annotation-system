'use strict';

/**
 * tests/e2e/teaching/TC-UC16-05.test.js —— TC-UC16-05 练习发布（幂等键必填 / 同键重放 / 异 hash / 已发布守卫 / 发布前置）
 *
 * 依据：设计 F6 / UC-16（练习发布，RID-F6-05/06）、BR-69、docs/specs/backend-modules.md §2.2(g)
 *      （`POST …/publish` 必带 `Idempotency-Key`，scope `PRACTICE_PUBLISH`/scopeKey `String(practiceId)`；
 *      同 key 同 hash → 200 `replayed:true`；异 hash → 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；
 *      失败回滚不写记录；bizCode 映射：ALREADY_PUBLISHED / PRACTICE_ARCHIVED / ANSWER_VERSION_NOT_CONFIRMED /
 *      deadlineAt 缺失 422）、§2.5-E（幂等 scope）、database/README.md §13。
 *
 * 覆盖判据（HTTP + DB 双断言）：
 *   /1 幂等键校验：缺头 / 纯空白 / 65 字符 → 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`（`data.field='idempotencyKey'`），
 *      不写 publication/idempotency，写 FAILED 审计；
 *   /2 发布成功 → 200 `replayed:false` + snapshotHash 64 hex + publicationId；DB `teaching_publications` 1 行、
 *      `idempotency_records`（scope `PRACTICE_PUBLISH`、scope_key=practiceId、hash 64 hex）1 行、练习 PUBLISHED、审计 SUCCESS；
 *      同 key 同 payload 重放 → 200 `replayed:true` 且逐字段一致、无新增行/审计；
 *      同 key 异 payload → 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；已发布后新 key → 409 `ALREADY_PUBLISHED`；
 *   /3 发布前置：缺 deadlineAt → 422；未确认标准答案 → 409 `CONFLICT_DRAFT_NOT_FOUND`（`ANSWER_VERSION_NOT_CONFIRMED`）；
 *      已归档 → 409 `PRACTICE_ARCHIVED`；
 *   /4 越权：学生发布 → 403 `FORBIDDEN_NOT_CREATOR`（`NOT_TEACHER`）；教师跨班发布 → 403 `FORBIDDEN_NOT_MEMBER`
 *      （`NOT_CLASS_TEACHER`）；不存在的练习 → 404 `NOT_FOUND_TASK`（`resource:'TEACHING_PRACTICE'`）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

before(() => h.start());
after(() => h.stop());

test('TC-UC16-05/1 发布缺/非法 Idempotency-Key → 422 VALIDATION_IDEMPOTENCY_KEY_REQUIRED（不写幂等与快照）', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const created = await T.createPractice(h, teacher, { title: '发布幂等键校验练习' });
    const practiceId = A.assertOkEnvelope(created.res).id;
    const itemId = created.data.items[0].id;
    A.assertOkEnvelope((await T.confirmStandardAnswer(h, teacher, practiceId, itemId)).res);

    const badKeys = [
      { label: '缺 Idempotency-Key 头', headers: {} },
      { label: '纯空白 key', headers: { 'Idempotency-Key': '   ' } },
      { label: '65 字符 key', headers: { 'Idempotency-Key': 'K'.repeat(65) } },
    ];
    for (const c of badKeys) {
      const auditBase = await h.auditMaxId();
      const res = await h.request({
        method: 'POST',
        path: `/teaching/practices/${practiceId}/publish`,
        token: teacher,
        headers: c.headers,
        body: {},
      });
      const data = A.assertErrorEnvelope(res, { status: 422, bizCode: 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED' });
      assert.equal(data.field, 'idempotencyKey', `${c.label}：data.field 应为 idempotencyKey`);
      const rows = await h.expectAuditDelta(auditBase, 1, `${c.label} 失败审计`);
      A.assertAuditRow(rows[0], {
        eventType: 'MEMBER_PERMISSION',
        action: 'teaching.practice.publish',
        result: 'FAILED',
      });
      assert.equal(await h.count('teaching_publications'), 0, `${c.label}：失败不得写发布快照`);
      assert.equal(await h.count('idempotency_records'), 0, `${c.label}：失败不得写幂等记录`);
      const [ex] = await h.rows('SELECT status FROM teaching_exercises WHERE id = ?', [practiceId]);
      assert.equal(ex.status, 'DRAFT', `${c.label}：练习应仍为 DRAFT`);
    }
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-05/2 发布成功 + 同键重放 replayed:true + 同键异 payload 409 + 已发布新 key 409', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const created = await T.createPractice(h, teacher);
    const createdData = A.assertOkEnvelope(created.res);
    const practiceId = createdData.id;
    const itemId = createdData.items[0].id;
    const answer = await T.confirmStandardAnswer(h, teacher, practiceId, itemId);
    const answerData = A.assertOkEnvelope(answer.res);
    const standardResultSetId = answerData.items[0].resultSetId;

    /* ---------- 发布成功 ---------- */
    let auditBase = await h.auditMaxId();
    const publish = await T.publishPractice(h, teacher, practiceId, 'PUB-KEY-1');
    const data = A.assertOkEnvelope(publish.res);
    assert.equal(data.id, practiceId);
    assert.equal(data.status, 'PUBLISHED');
    assert.equal(data.entryEnabled, true);
    assert.equal(data.replayed, false);
    assert.equal(data.publishedBy, ids.TEACHING.TEACHER_A);
    assert.ok(typeof data.publishedAt === 'string' && data.publishedAt.length > 0);
    assert.match(data.snapshotHash, /^[0-9a-f]{64}$/, 'snapshotHash 应为 64 位小写 hex（SHA-256）');
    assert.ok(data.publicationId !== null && data.publicationId !== undefined, '应回显 publicationId');

    // DB：publications 1 行 + 快照内容 + 幂等 1 行 + 练习 PUBLISHED
    const pubs = await h.rows(
      'SELECT id, exercise_id, class_id, published_by, published_at, deadline_at, snapshot_json, snapshot_hash ' +
        'FROM teaching_publications WHERE exercise_id = ?',
      [practiceId],
    );
    assert.equal(pubs.length, 1);
    assert.equal(Number(pubs[0].id), data.publicationId);
    assert.equal(Number(pubs[0].exercise_id), practiceId);
    assert.equal(Number(pubs[0].class_id), ids.TEACHING.CLASS_A_ID);
    assert.equal(Number(pubs[0].published_by), ids.TEACHING.TEACHER_A);
    assert.ok(pubs[0].published_at instanceof Date);
    assert.ok(pubs[0].deadline_at instanceof Date, '发布快照应固化 deadline_at');
    assert.equal(pubs[0].snapshot_hash, data.snapshotHash);
    const snapshot = typeof pubs[0].snapshot_json === 'string' ? JSON.parse(pubs[0].snapshot_json) : pubs[0].snapshot_json;
    assert.equal(snapshot.exerciseId, practiceId);
    assert.equal(snapshot.classId, ids.TEACHING.CLASS_A_ID);
    assert.equal(snapshot.guidelineVersionId, ids.SEED.GUIDELINE_VERSION_ID);
    assert.equal(snapshot.guidelineVersionNo, ids.SEED.GUIDELINE_VERSION_NO);
    assert.equal(snapshot.answerPolicy, 'AFTER_SUBMIT');
    assert.equal(snapshot.attemptLimit, 3);
    assert.equal(snapshot.items.length, 1);
    assert.equal(snapshot.items[0].itemId, itemId);
    assert.equal(snapshot.items[0].seqNo, 1);
    assert.equal(snapshot.items[0].rangeStart, T.S1.start);
    assert.equal(snapshot.items[0].rangeEnd, T.S4.end);
    assert.equal(snapshot.items[0].textLengthUtf16, T.TEXT.length);
    assert.match(snapshot.items[0].copyTextHash, /^[0-9a-f]{64}$/);
    assert.equal(snapshot.items[0].standardAnswerResultSetId, standardResultSetId);
    assert.equal(snapshot.items[0].standardAnswerVersionNo, 1);
    assert.ok(typeof snapshot.publishedAt === 'string', '快照应含 publishedAt');

    const idem = await h.rows(
      'SELECT scope, scope_key, idem_key, request_hash, result_json FROM idempotency_records ORDER BY id',
    );
    assert.equal(idem.length, 1);
    assert.equal(idem[0].scope, 'PRACTICE_PUBLISH');
    assert.equal(idem[0].scope_key, String(practiceId));
    assert.equal(idem[0].idem_key, 'PUB-KEY-1');
    assert.match(idem[0].request_hash, /^[0-9a-f]{64}$/, 'request_hash 应为 64 位小写 hex');

    const [ex] = await h.rows(
      'SELECT status, published_by, published_at, version FROM teaching_exercises WHERE id = ?',
      [practiceId],
    );
    assert.equal(ex.status, 'PUBLISHED');
    assert.equal(Number(ex.published_by), ids.TEACHING.TEACHER_A);
    assert.ok(ex.published_at instanceof Date);
    assert.ok(Number(ex.version) >= 2, '状态迁移应推进 version');

    let audits = await h.expectAuditDelta(auditBase, 1, '发布成功审计');
    A.assertAuditRow(audits[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.publish',
      result: 'SUCCESS',
    });
    assert.equal(Number(audits[0].operator_id), ids.TEACHING.TEACHER_A);
    assert.equal(Number(audits[0].entity_id), practiceId);
    const beforeJson = typeof audits[0].before_json === 'string' ? JSON.parse(audits[0].before_json) : audits[0].before_json;
    const afterJson = typeof audits[0].after_json === 'string' ? JSON.parse(audits[0].after_json) : audits[0].after_json;
    assert.equal(beforeJson.status, 'DRAFT');
    assert.equal(afterJson.status, 'PUBLISHED');
    assert.equal(afterJson.snapshotHash, data.snapshotHash);

    /* ---------- 同 key 同 payload 重放 → 200 replayed:true，逐字段一致、无新增 ---------- */
    auditBase = await h.auditMaxId();
    const replay = await T.publishPractice(h, teacher, practiceId, 'PUB-KEY-1');
    const replayData = A.assertOkEnvelope(replay.res);
    assert.equal(replayData.replayed, true, '同 key 同 hash 重放应为 replayed:true');
    assert.equal(replayData.id, data.id);
    assert.equal(replayData.status, 'PUBLISHED');
    assert.equal(replayData.publicationId, data.publicationId);
    assert.equal(replayData.snapshotHash, data.snapshotHash);
    assert.equal(replayData.publishedAt, data.publishedAt);
    await h.expectAuditDelta(auditBase, 0, '幂等重放不应新增审计');
    assert.equal(await h.count('teaching_publications'), 1, '重放不应新增发布快照');
    assert.equal(await h.count('idempotency_records'), 1, '重放不应新增幂等记录');
    assert.equal(await h.count('teaching_exercises'), 1);

    /* ---------- 同 key 异 payload → 409 CONFLICT_IDEMPOTENCY_KEY_REUSED ---------- */
    auditBase = await h.auditMaxId();
    const conflict = await h.request({
      method: 'POST',
      path: `/teaching/practices/${practiceId}/publish`,
      token: teacher,
      headers: { 'Idempotency-Key': 'PUB-KEY-1' },
      body: { note: '不同载荷' },
    });
    const conflictData = A.assertErrorEnvelope(conflict, { status: 409, bizCode: 'CONFLICT_IDEMPOTENCY_KEY_REUSED' });
    assert.equal(conflictData, null, 'CONFLICT_IDEMPOTENCY_KEY_REUSED 的 data 应为 null');
    audits = await h.expectAuditDelta(auditBase, 1, '同 key 异 payload 审计');
    A.assertAuditRow(audits[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.publish',
      result: 'DENIED',
    });
    assert.equal(await h.count('teaching_publications'), 1);
    assert.equal(await h.count('idempotency_records'), 1);

    /* ---------- 已发布后新 key → 409 ALREADY_PUBLISHED ---------- */
    auditBase = await h.auditMaxId();
    const again = await T.publishPractice(h, teacher, practiceId, 'PUB-KEY-2');
    A.assertErrorEnvelope(again.res, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'ALREADY_PUBLISHED', status: 'PUBLISHED' },
    });
    audits = await h.expectAuditDelta(auditBase, 1, '重复发布 409 审计');
    A.assertAuditRow(audits[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.publish',
      result: 'DENIED',
    });
    assert.equal(await h.count('teaching_publications'), 1);
    assert.equal(await h.count('idempotency_records'), 1, '失败的发布不得写幂等记录（回滚）');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-05/3 发布前置：缺 deadlineAt 422 / 未确认标准答案 409 ANSWER_VERSION_NOT_CONFIRMED / 已归档 409 PRACTICE_ARCHIVED', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);

    // 3a) 未确认标准答案 → 409 CONFLICT_DRAFT_NOT_FOUND / ANSWER_VERSION_NOT_CONFIRMED
    const noAnswer = await T.createPractice(h, teacher, { title: '未确认标准答案的练习' });
    const noAnswerData = A.assertOkEnvelope(noAnswer.res);
    let auditBase = await h.auditMaxId();
    const publishNoAnswer = await T.publishPractice(h, teacher, noAnswerData.id, 'PUB-NO-ANSWER');
    A.assertErrorEnvelope(publishNoAnswer.res, {
      status: 409,
      bizCode: 'CONFLICT_DRAFT_NOT_FOUND',
      dataIncludes: { reason: 'ANSWER_VERSION_NOT_CONFIRMED', practiceId: noAnswerData.id },
    });
    assert.deepEqual(publishNoAnswer.res.body.data.missingItemIds, [noAnswerData.items[0].id]);
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.publish',
      result: 'DENIED',
    });
    assert.equal(await h.count('teaching_publications'), 0);
    assert.equal(await h.count('idempotency_records'), 0);

    // 3b) 缺 deadlineAt → 422 VALIDATION_REQUIRED_FIELD_MISSING（field='deadlineAt'）
    const noDeadline = await T.createPractice(h, teacher, {
      title: '未设截止时间的练习',
      deadlineAt: undefined,
    });
    const noDeadlineData = A.assertOkEnvelope(noDeadline.res);
    assert.equal(noDeadlineData.deadlineAt, null);
    A.assertOkEnvelope(
      (await T.confirmStandardAnswer(h, teacher, noDeadlineData.id, noDeadlineData.items[0].id)).res,
    );
    auditBase = await h.auditMaxId();
    const publishNoDeadline = await T.publishPractice(h, teacher, noDeadlineData.id, 'PUB-NO-DEADLINE');
    const deadlineErr = A.assertErrorEnvelope(publishNoDeadline.res, {
      status: 422,
      bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
    });
    assert.equal(deadlineErr.issues[0].field, 'deadlineAt');
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.publish',
      result: 'FAILED',
    });
    const [noDeadlineRow] = await h.rows('SELECT status FROM teaching_exercises WHERE id = ?', [noDeadlineData.id]);
    assert.equal(noDeadlineRow.status, 'DRAFT', '缺 deadlineAt 失败后练习应仍为 DRAFT');
    assert.equal(await h.count('teaching_publications'), 0);
    assert.equal(await h.count('idempotency_records'), 0);

    // 3c) 已归档 → 409 PRACTICE_ARCHIVED
    const archived = await T.setupPublishedPractice(h, teacher, { title: '发布后下架再归档' }, 'PUB-ARCH-1');
    const unpublishRes = await h.request({
      method: 'POST',
      path: `/teaching/practices/${archived.practiceId}/unpublish`,
      token: teacher,
    });
    assert.equal(A.assertOkEnvelope(unpublishRes).status, 'UNPUBLISHED');
    const archiveRes = await h.request({
      method: 'POST',
      path: `/teaching/practices/${archived.practiceId}/archive`,
      token: teacher,
    });
    assert.equal(A.assertOkEnvelope(archiveRes).status, 'ARCHIVED');
    auditBase = await h.auditMaxId();
    const publishArchived = await T.publishPractice(h, teacher, archived.practiceId, 'PUB-ARCH-2');
    A.assertErrorEnvelope(publishArchived.res, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'PRACTICE_ARCHIVED', status: 'ARCHIVED' },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.publish',
      result: 'DENIED',
    });
    assert.equal(await h.count('teaching_publications'), 1, '归档后的发布失败不得新增快照');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-05/4 发布越权：学生 403 NOT_TEACHER / 教师跨班 403 NOT_CLASS_TEACHER / 不存在 404', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);
    const admin = await h.loginAdmin();

    // 学生发布教师端点 → 403 FORBIDDEN_NOT_CREATOR / NOT_TEACHER
    const created = await T.createPractice(h, teacher, { title: '越权发布练习' });
    const createdData = A.assertOkEnvelope(created.res);
    A.assertOkEnvelope((await T.confirmStandardAnswer(h, teacher, createdData.id, createdData.items[0].id)).res);
    let auditBase = await h.auditMaxId();
    const stuPublish = await T.publishPractice(h, student, createdData.id, 'PUB-STU-1');
    A.assertErrorEnvelope(stuPublish.res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_CREATOR',
      dataIncludes: { reason: 'NOT_TEACHER' },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'ACCESS_DENIED',
      action: 'access.denied',
      result: 'DENIED',
    });
    assert.equal(await h.count('teaching_publications'), 0);

    // 管理员 #1 在 class2 建练习并确认标准答案 → 教师 #21（非 class2 教师）发布 → 403 NOT_CLASS_TEACHER
    const class2 = await T.createPractice(h, admin, {
      classId: ids.TEACHING.CLASS_B_ID,
      title: 'B 班待发布练习',
    });
    const class2Data = A.assertOkEnvelope(class2.res);
    A.assertOkEnvelope(
      (await T.confirmStandardAnswer(h, admin, class2Data.id, class2Data.items[0].id)).res,
    );
    auditBase = await h.auditMaxId();
    const crossPublish = await T.publishPractice(h, teacher, class2Data.id, 'PUB-CROSS-1');
    A.assertErrorEnvelope(crossPublish.res, {
      status: 403,
      bizCode: 'FORBIDDEN_NOT_MEMBER',
      dataIncludes: { reason: 'NOT_CLASS_TEACHER', classId: ids.TEACHING.CLASS_B_ID },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'ACCESS_DENIED',
      action: 'access.denied',
      result: 'DENIED',
    });
    assert.equal(await h.count('teaching_publications'), 0, '跨班发布被拒不得写快照');
    assert.equal(await h.count('idempotency_records'), 0, '跨班发布被拒不得写幂等记录');

    // 不存在的练习 → 404 NOT_FOUND_TASK（resource TEACHING_PRACTICE）
    auditBase = await h.auditMaxId();
    const missing = await T.publishPractice(h, teacher, 999999, 'PUB-MISSING-1');
    const missingData = A.assertErrorEnvelope(missing.res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
    assert.equal(missingData.resource, 'TEACHING_PRACTICE');
    assert.equal(Number(missingData.id), 999999);
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.practice.publish',
      result: 'FAILED',
    });
  } finally {
    await h.cleanup();
  }
});
