'use strict';

/**
 * tests/e2e/teaching/TC-UC17-02.test.js —— TC-UC17-02 命题/关系标注作答（学生提交：临时副本区间、关系校验、落库）
 *
 * 依据：设计 F6 / UC-17（F-S2/F-S3 命题/关系标注作答，RID-F6-08）、BR-72/74/75（临时副本字符索引、关系结构口径复用）、
 *      docs/specs/backend-modules.md §2.2(g)（`POST …/submissions` 入参「一次一道题：itemId 必填，单题练习可缺省」、
 *      TeachingSubmissionDTO、bizCode 映射：422 校验/409 状态守卫）、database/teaching_schema.sql（结果集/命题/关系/端点/比对）。
 *
 * 覆盖判据（HTTP + DB 双断言）：
 *   /1 提交成功：`TeachingSubmissionDTO` 形状（resultSetId/comparisonId/attemptNo/replayed:false）、学生结果集
 *      `SUBMITTED`（source STUDENT、publication_id 非空、attempt_no=1、time_spent_seconds）、教学命题 4 / 关系 3 / 端点 7
 *      （1 嵌套）落库、teaching_comparisons 1 行（machine_stats/granularity_hint `blocking:false`）、审计 SUCCESS；
 *   /2 作答校验 422（越界/非原句/重叠/缺类型/类型不可标/空关系未声明/理由过短/关系类型/元数/端点/重复关系键/
 *      自引用嵌套）→ 不落库 + FAILED 审计；
 *   /3 状态守卫：未发布 409 `PRACTICE_NOT_PUBLISHED`；截止后 409 `PAST_DEADLINE`（`allowLateSubmit:true` 时 200 且
 *      `late:true`）；空答案 422 `VALIDATION_REQUIRED_FIELD_MISSING`；
 *   /4 多题练习：缺 itemId → 422（`field:'itemId'`）；itemId 不属本练习 → 422 `VALIDATION_TARGET_UNKNOWN`；
 *      指定第 2 题提交 → 200（结果集 item_id = 第 2 题）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

async function auditAfterJson(row) {
  return typeof row.after_json === 'string' ? JSON.parse(row.after_json) : row.after_json;
}

before(() => h.start());
after(() => h.stop());

test('TC-UC17-02/1 学生作答提交成功：DTO/结果集/命题/关系/端点/比对落库 + 审计 SUCCESS', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR); // #8
    const published = await T.setupPublishedPractice(h, teacher, { title: '学生作答提交练习' }, 'PUB-17-02-1');
    const { practiceId, itemId } = published;

    const [pub] = await h.rows('SELECT id FROM teaching_publications WHERE exercise_id = ?', [practiceId]);
    const [std] = await h.rows(
      "SELECT id FROM teaching_result_sets WHERE exercise_id = ? AND result_kind = 'STANDARD_ANSWER'",
      [practiceId],
    );

    const auditBase = await h.auditMaxId();
    const submitBody = { ...T.studentExactAnswer(itemId), timeSpentSeconds: 120 };
    const submit = await T.submitAnswer(h, student, practiceId, submitBody);
    const data = A.assertOkEnvelope(submit.res);

    // HTTP DTO
    assert.equal(data.id, data.comparisonId);
    assert.equal(data.practiceId, practiceId);
    assert.equal(data.classId, ids.TEACHING.CLASS_A_ID);
    assert.equal(data.itemId, itemId);
    assert.equal(data.studentId, ids.USERS.CREATOR);
    assert.equal(data.attemptNo, 1);
    assert.equal(data.status, 'SUBMITTED');
    assert.equal(data.resultKind, 'STUDENT_ANSWER');
    assert.equal(data.replayed, false);
    assert.equal(data.propositions.length, 4);
    assert.equal(data.relations.length, 3);
    assert.equal(data.reviewStatus, 'PENDING');
    assert.equal(data.teacherScore, null);
    assert.equal(data.teacherGrade, null);
    assert.equal(data.teacherComment, null);
    assert.equal(data.reviewedAt, null);
    assert.equal(data.latestReview, null);
    assert.ok(typeof data.submittedAt === 'string' && data.submittedAt.length > 0);
    assert.ok(data.machineDiff && data.machineDiff.blocking === false && data.machineDiff.judged === false);
    assert.ok(data.granularity && data.granularity.blocking === false && data.granularity.thresholdPercent === 10);

    // DB：学生结果集
    const rs = await h.rows(
      'SELECT id, class_id, exercise_id, publication_id, item_id, result_kind, source, student_id, version_no, ' +
        'attempt_no, status, time_spent_seconds, submitted_at, confirmed_by FROM teaching_result_sets WHERE id = ?',
      [data.resultSetId],
    );
    assert.equal(rs.length, 1);
    assert.equal(Number(rs[0].class_id), ids.TEACHING.CLASS_A_ID);
    assert.equal(Number(rs[0].exercise_id), practiceId);
    assert.equal(Number(rs[0].publication_id), Number(pub.id), '学生作答须绑定发布快照（班级隔离 BR-78）');
    assert.equal(Number(rs[0].item_id), itemId);
    assert.equal(rs[0].result_kind, 'STUDENT_ANSWER');
    assert.equal(rs[0].source, 'STUDENT');
    assert.equal(Number(rs[0].student_id), ids.USERS.CREATOR);
    assert.equal(Number(rs[0].version_no), 1);
    assert.equal(Number(rs[0].attempt_no), 1);
    assert.equal(rs[0].status, 'SUBMITTED');
    assert.equal(Number(rs[0].time_spent_seconds), 120);
    assert.ok(rs[0].submitted_at instanceof Date, 'chk_trs_locked：SUBMITTED 须有 submitted_at');
    assert.equal(rs[0].confirmed_by, null);

    // 学生作答内容：命题 4（source ANNOTATOR）+ 关系 3 + 端点 7（1 嵌套）
    const props = await h.rows(
      'SELECT prop_code, start_index, end_index, primary_type_id, source FROM teaching_propositions WHERE result_set_id = ? ORDER BY sort_order',
      [data.resultSetId],
    );
    assert.deepEqual(
      props.map((p) => [p.prop_code, Number(p.start_index), Number(p.end_index), Number(p.primary_type_id), p.source]),
      [
        ['p1', T.S1.start, T.S1.end, T.ELEMENT_TYPE.GF, 'ANNOTATOR'],
        ['p2', T.S2.start, T.S2.end, T.ELEMENT_TYPE.GF, 'ANNOTATOR'],
        ['p3', T.S3.start, T.S3.end, T.ELEMENT_TYPE.GM, 'ANNOTATOR'],
        ['p4', T.S4.start, T.S4.end, T.ELEMENT_TYPE.SM, 'ANNOTATOR'],
      ],
    );
    const rels = await h.rows(
      'SELECT id, rel_code, type_code, dedup_key, status FROM teaching_relations WHERE result_set_id = ? ORDER BY id',
      [data.resultSetId],
    );
    assert.deepEqual(
      rels.map((r) => [r.rel_code, r.type_code, r.status]),
      [
        ['r1', 'S', 'ACTIVE'],
        ['r2', 'J', 'ACTIVE'],
        ['r3', 'M', 'ACTIVE'],
      ],
    );
    const eps = await h.rows(
      'SELECT endpoint_type, COUNT(*) AS c FROM teaching_relation_endpoints WHERE result_set_id = ? GROUP BY endpoint_type',
      [data.resultSetId],
    );
    const epMap = new Map(eps.map((r) => [r.endpoint_type, Number(r.c)]));
    assert.equal(epMap.get('PROPOSITION'), 6);
    assert.equal(epMap.get('RELATION'), 1);
    assert.equal(await h.count('teaching_relation_endpoints', 'result_set_id = ?', [data.resultSetId]), 7);

    // 比对记录：machine_stats_json blocking:false/judged:false；完全一致 → diff_count 0、0 条差异项
    const cmp = await h.rows(
      'SELECT id, class_id, exercise_id, student_result_set_id, standard_result_set_id, diff_count, machine_stats_json, ' +
        'granularity_hint_json, review_status, teacher_score, teacher_grade, version FROM teaching_comparisons WHERE id = ?',
      [data.comparisonId],
    );
    assert.equal(cmp.length, 1);
    assert.equal(Number(cmp[0].class_id), ids.TEACHING.CLASS_A_ID);
    assert.equal(Number(cmp[0].exercise_id), practiceId);
    assert.equal(Number(cmp[0].student_result_set_id), data.resultSetId);
    assert.equal(Number(cmp[0].standard_result_set_id), Number(std.id));
    assert.equal(Number(cmp[0].diff_count), 0, '与标准答案完全一致的作答差异项应为 0');
    assert.equal(cmp[0].review_status, 'PENDING');
    assert.equal(cmp[0].teacher_score, null);
    assert.equal(cmp[0].teacher_grade, null);
    assert.equal(Number(cmp[0].version), 1);
    const machineStats =
      typeof cmp[0].machine_stats_json === 'string' ? JSON.parse(cmp[0].machine_stats_json) : cmp[0].machine_stats_json;
    const granularityHint =
      typeof cmp[0].granularity_hint_json === 'string'
        ? JSON.parse(cmp[0].granularity_hint_json)
        : cmp[0].granularity_hint_json;
    assert.equal(machineStats.blocking, false);
    assert.equal(machineStats.judged, false);
    assert.deepEqual(machineStats.items, []);
    assert.deepEqual(machineStats.summary.proposition, { standard: 4, student: 4, matched: 4, missing: 0, extra: 0 });
    assert.deepEqual(machineStats.summary.relation, { standard: 3, student: 3, matched: 3, missing: 0, extra: 0 });
    assert.equal(granularityHint.blocking, false);
    assert.equal(granularityHint.thresholdPercent, 10);
    assert.ok(granularityHint.proposition && typeof granularityHint.proposition === 'object');
    assert.equal(await h.count('teaching_diff_items'), 0);

    // 审计
    const audits = await h.expectAuditDelta(auditBase, 1, '学生作答提交审计');
    A.assertAuditRow(audits[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.submission.submit',
      result: 'SUCCESS',
    });
    assert.equal(Number(audits[0].operator_id), ids.USERS.CREATOR);
    assert.equal(audits[0].entity_type, 'teaching_submission');
    assert.equal(Number(audits[0].entity_id), data.comparisonId);
    const after = await auditAfterJson(audits[0]);
    assert.equal(after.practiceId, practiceId);
    assert.equal(after.itemId, itemId);
    assert.equal(after.attemptNo, 1);
    assert.equal(after.propositionCount, 4);
    assert.equal(after.relationCount, 3);
    assert.equal(after.diffCount, 0);
  } finally {
    await h.cleanup();
  }
});

test('TC-UC17-02/2 作答校验 422：命题区间/原句/重叠/类型 + 关系类型/元数/端点/重复键/嵌套 + 空关系声明', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);
    const published = await T.setupPublishedPractice(h, teacher, { title: '学生作答校验练习' }, 'PUB-17-02-2');
    const { practiceId, itemId } = published;

    const p1 = { propCode: 'p1', start: T.S1.start, end: T.S1.end, primaryTypeId: T.ELEMENT_TYPE.GF };
    const p2 = { propCode: 'p2', start: T.S2.start, end: T.S2.end, primaryTypeId: T.ELEMENT_TYPE.GF };
    const p3 = { propCode: 'p3', start: T.S3.start, end: T.S3.end, primaryTypeId: T.ELEMENT_TYPE.GM };
    const s1p2 = {
      relCode: 'r1',
      typeCode: 'S',
      endpoints: [
        { kind: 'PROPOSITION', ref: 'p1' },
        { kind: 'PROPOSITION', ref: 'p2' },
      ],
    };
    const cases = [
      {
        label: '命题越界',
        body: { itemId, propositions: [{ propCode: 'p1', start: T.S1.start, end: T.TEXT.length + 2, primaryTypeId: T.ELEMENT_TYPE.GF }], relations: [s1p2] },
        bizCode: 'VALIDATION_OUT_OF_RANGE',
      },
      {
        label: '命题非原句（text 与切片不一致）',
        body: { itemId, propositions: [{ ...p1, text: '不是原文' }], relations: [s1p2] },
        bizCode: 'VALIDATION_NOT_VERBATIM',
      },
      {
        label: '命题重叠',
        body: {
          itemId,
          propositions: [
            p1,
            { propCode: 'p2', start: T.S1.start + 2, end: T.S1.end + 2, primaryTypeId: T.ELEMENT_TYPE.GF },
          ],
          relations: [s1p2],
        },
        bizCode: 'VALIDATION_OVERLAP',
      },
      {
        label: '缺主类型',
        body: { itemId, propositions: [{ propCode: 'p1', start: T.S1.start, end: T.S1.end }, p2], relations: [s1p2] },
        bizCode: 'VALIDATION_TYPE_MISSING',
      },
      {
        label: '主类型不可标注',
        body: {
          itemId,
          propositions: [{ ...p1, primaryTypeId: T.ELEMENT_TYPE.NON_ANNOTATABLE_IS }, p2],
          relations: [s1p2],
        },
        bizCode: 'VALIDATION_ELEMENT_TYPE_NOT_ALLOWED',
      },
      {
        label: '空关系未声明',
        body: { itemId, propositions: [p1, p2] },
        bizCode: 'VALIDATION_EMPTY_RELATION_NOT_DECLARED',
      },
      {
        label: '空关系理由过短',
        body: { itemId, propositions: [p1, p2], declareNoRelation: true, noRelationReason: '太短' },
        bizCode: 'VALIDATION_REASON_TOO_SHORT',
      },
      {
        label: '关系类型不属指南版本',
        body: {
          itemId,
          propositions: [p1, p2],
          relations: [
            {
              relCode: 'r1',
              typeCode: 'X',
              endpoints: [
                { kind: 'PROPOSITION', ref: 'p1' },
                { kind: 'PROPOSITION', ref: 'p2' },
              ],
            },
          ],
        },
        bizCode: 'VALIDATION_RELATION_TYPE_NOT_ALLOWED',
      },
      {
        label: '关系元数不符（S 应为 2 元，3 个不同端点）',
        body: {
          itemId,
          propositions: [p1, p2, p3],
          relations: [
            {
              relCode: 'r1',
              typeCode: 'S',
              endpoints: [
                { kind: 'PROPOSITION', ref: 'p1' },
                { kind: 'PROPOSITION', ref: 'p2' },
                { kind: 'PROPOSITION', ref: 'p3' },
              ],
            },
          ],
        },
        bizCode: 'VALIDATION_ARITY_INVALID',
      },
      {
        label: '关系端点引用不存在的命题',
        body: {
          itemId,
          propositions: [p1, p2],
          relations: [
            {
              relCode: 'r1',
              typeCode: 'S',
              endpoints: [
                { kind: 'PROPOSITION', ref: 'p1' },
                { kind: 'PROPOSITION', ref: 'pX' },
              ],
            },
          ],
        },
        bizCode: 'VALIDATION_ENDPOINT_INVALID',
      },
      {
        label: '重复关系键（两条 S(p1,p2)）',
        body: {
          itemId,
          propositions: [p1, p2],
          relations: [
            s1p2,
            {
              relCode: 'r2',
              typeCode: 'S',
              endpoints: [
                { kind: 'PROPOSITION', ref: 'p1' },
                { kind: 'PROPOSITION', ref: 'p2' },
              ],
            },
          ],
        },
        bizCode: 'VALIDATION_DUPLICATE_RELATION_KEY',
      },
      {
        label: '嵌套自引用',
        body: {
          itemId,
          propositions: [p1, p2],
          relations: [
            {
              relCode: 'r1',
              typeCode: 'J',
              endpoints: [
                { kind: 'PROPOSITION', ref: 'p1' },
                { kind: 'RELATION', ref: 'r1' },
              ],
            },
          ],
        },
        bizCode: 'VALIDATION_NESTING_INCONSISTENT',
      },
    ];

    for (const c of cases) {
      const auditBase = await h.auditMaxId();
      const res = await T.submitAnswer(h, student, practiceId, c.body);
      const data = A.assertErrorEnvelope(res.res, { status: 422, bizCode: c.bizCode });
      assert.ok(Array.isArray(data.issues) && data.issues.length > 0, `${c.label}：422 data 应含 issues[]`);
      assert.equal(data.issues[0].bizCode, c.bizCode, `${c.label}：顶层 bizCode 应等于 issues[0].bizCode`);
      const rows = await h.expectAuditDelta(auditBase, 1, `${c.label} 失败审计`);
      A.assertAuditRow(rows[0], {
        eventType: 'MEMBER_PERMISSION',
        action: 'teaching.submission.submit',
        result: 'FAILED',
      });
      assert.equal(await h.count('teaching_result_sets'), 1, `${c.label}：校验失败不得新增结果集（仅标准答案 1 行）`);
      assert.equal(await h.count('teaching_comparisons'), 0, `${c.label}：校验失败不得新增比对`);
      assert.equal(await h.count('teaching_diff_items'), 0, `${c.label}：校验失败不得新增差异项`);
    }
  } finally {
    await h.cleanup();
  }
});

test('TC-UC17-02/3 状态守卫：未发布 409 PRACTICE_NOT_PUBLISHED / 截止后 409 PAST_DEADLINE（补交允许时 200）/ 空答案 422', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);

    // 3a) DRAFT 未发布 → 409 PRACTICE_NOT_PUBLISHED
    const draft = await T.createPractice(h, teacher, { title: '未发布练习（学生不可提交）' });
    const draftData = A.assertOkEnvelope(draft.res);
    A.assertOkEnvelope((await T.confirmStandardAnswer(h, teacher, draftData.id, draftData.items[0].id)).res);
    let auditBase = await h.auditMaxId();
    let res = await T.submitAnswer(h, student, draftData.id, T.studentExactAnswer(draftData.items[0].id));
    A.assertErrorEnvelope(res.res, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'PRACTICE_NOT_PUBLISHED', status: 'DRAFT' },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.submission.submit',
      result: 'DENIED',
    });
    assert.equal(await h.count('teaching_comparisons'), 0);

    // 3b) 已发布但已过截止时间（allowLateSubmit=false）→ 409 PAST_DEADLINE
    const published = await T.setupPublishedPractice(h, teacher, { title: '已截止练习' }, 'PUB-17-02-3');
    await h.applySql(
      `UPDATE teaching_exercises SET deadline_at = '2020-01-01 00:00:00' WHERE id = ${published.practiceId}`,
    );
    auditBase = await h.auditMaxId();
    res = await T.submitAnswer(h, student, published.practiceId, T.studentExactAnswer(published.itemId));
    A.assertErrorEnvelope(res.res, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'PAST_DEADLINE' },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.submission.submit',
      result: 'DENIED',
    });
    assert.equal(
      await h.count('teaching_result_sets', "result_kind = 'STUDENT_ANSWER'"),
      0,
      '超时被拒不得落学生结果集',
    );

    // 3c) allowLateSubmit=true：截止后仍可补交（200；审计 after.late=true）
    const late = await T.setupPublishedPractice(
      h,
      teacher,
      { title: '允许补交练习', allowLateSubmit: true },
      'PUB-17-02-LATE',
    );
    await h.applySql(
      `UPDATE teaching_exercises SET deadline_at = '2020-01-01 00:00:00' WHERE id = ${late.practiceId}`,
    );
    auditBase = await h.auditMaxId();
    res = await T.submitAnswer(h, student, late.practiceId, T.studentExactAnswer(late.itemId));
    const lateData = A.assertOkEnvelope(res.res);
    assert.equal(lateData.replayed, false);
    assert.equal(lateData.attemptNo, 1);
    const lateAudit = (await h.expectAuditDelta(auditBase, 1, '补交成功审计'))[0];
    A.assertAuditRow(lateAudit, {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.submission.submit',
      result: 'SUCCESS',
    });
    assert.equal((await auditAfterJson(lateAudit)).late, true, '允许补交时审计 after.late 应为 true');

    // 3d) 空答案（propositions 为空）→ 422 VALIDATION_REQUIRED_FIELD_MISSING
    auditBase = await h.auditMaxId();
    res = await T.submitAnswer(h, student, late.practiceId, { itemId: late.itemId, propositions: [] });
    const emptyErr = A.assertErrorEnvelope(res.res, { status: 422, bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING' });
    assert.equal(emptyErr.issues[0].field, 'propositions');
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.submission.submit',
      result: 'FAILED',
    });
  } finally {
    await h.cleanup();
  }
});

test('TC-UC17-02/4 多题练习：缺 itemId 422 / itemId 不属本练习 422 / 指定第 2 题提交 200（结果集 item_id 正确）', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);
    const secondText = T.SEGMENTS.S1.text;

    const created = await T.createPractice(h, teacher, {
      title: '多题练习（一次一题）',
      items: [T.itemInput(), { sourceText: secondText, itemType: 'PROPOSITION_ONLY', knowledgePointCodes: ['KP-SM'] }],
    });
    const createdData = A.assertOkEnvelope(created.res);
    const practiceId = createdData.id;
    const item1Id = createdData.items[0].id;
    const item2Id = createdData.items[1].id;

    // 确认两题标准答案（多题需 items[] 逐题给出）
    const answer = await h.request({
      method: 'POST',
      path: `/teaching/practices/${practiceId}/answer-versions`,
      token: teacher,
      body: {
        source: 'TEACHER_NEW',
        items: [
          {
            itemId: item1Id,
            propositions: T.standardPropositions(),
            relations: T.standardRelations(),
          },
          {
            itemId: item2Id,
            propositions: [{ propCode: 'p1', start: 0, end: secondText.length, primaryTypeId: T.ELEMENT_TYPE.GF }],
            relations: [],
            declareNoRelation: true,
            noRelationReason: '第二题仅考查命题识别，不设关系',
          },
        ],
      },
    });
    const answerData = A.assertOkEnvelope(answer);
    assert.equal(answerData.items.length, 2);
    A.assertOkEnvelope((await T.publishPractice(h, teacher, practiceId, 'PUB-17-02-4')).res);

    // 缺 itemId → 422 VALIDATION_REQUIRED_FIELD_MISSING（field='itemId'）
    let auditBase = await h.auditMaxId();
    let res = await T.submitAnswer(h, student, practiceId, {
      propositions: T.standardPropositions(),
      relations: T.standardRelations(),
    });
    const noItemErr = A.assertErrorEnvelope(res.res, { status: 422, bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING' });
    assert.equal(noItemErr.issues[0].field, 'itemId');
    await h.expectAuditDelta(auditBase, 1);
    assert.equal(await h.count('teaching_result_sets'), 2, '仅 2 行标准答案；校验失败不得落作答');

    // itemId 不属本练习 → 422 VALIDATION_TARGET_UNKNOWN（field='itemId'）
    auditBase = await h.auditMaxId();
    res = await T.submitAnswer(h, student, practiceId, {
      ...T.studentExactAnswer(item1Id),
      itemId: 999999,
    });
    const unknownItem = A.assertErrorEnvelope(res.res, { status: 422, bizCode: 'VALIDATION_TARGET_UNKNOWN' });
    assert.equal(unknownItem.issues[0].field, 'itemId');
    await h.expectAuditDelta(auditBase, 1);

    // 指定第 2 题提交（命题覆盖整段临时副本 + 空关系声明）→ 200
    auditBase = await h.auditMaxId();
    res = await T.submitAnswer(h, student, practiceId, {
      itemId: item2Id,
      propositions: [{ propCode: 'q1', start: 0, end: secondText.length, primaryTypeId: T.ELEMENT_TYPE.GF }],
      relations: [],
      declareNoRelation: true,
      noRelationReason: '本作答只标注唯一命题，不建立关系',
    });
    const data = A.assertOkEnvelope(res.res);
    assert.equal(data.itemId, item2Id, '结果集应绑定第 2 题');
    assert.equal(data.attemptNo, 1);
    assert.equal(data.propositions.length, 1);
    assert.deepEqual(data.relations, []);
    const [rs] = await h.rows('SELECT item_id, attempt_no, status FROM teaching_result_sets WHERE id = ?', [
      data.resultSetId,
    ]);
    assert.equal(Number(rs.item_id), item2Id);
    assert.equal(rs.status, 'SUBMITTED');
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.submission.submit',
      result: 'SUCCESS',
    });

    // 第 1 题独立作答不影响第 2 题尝试计数
    const res1 = await T.submitAnswer(h, student, practiceId, T.studentExactAnswer(item1Id));
    const data1 = A.assertOkEnvelope(res1.res);
    assert.equal(data1.itemId, item1Id);
    assert.equal(data1.attemptNo, 1);
    assert.equal(await h.count('teaching_result_sets', "result_kind = 'STUDENT_ANSWER'"), 2);
  } finally {
    await h.cleanup();
  }
});
