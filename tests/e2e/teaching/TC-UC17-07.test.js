'use strict';

/**
 * tests/e2e/teaching/TC-UC17-07.test.js —— TC-UC17-07 错题本与薄弱知识点（差异项按知识点定位 + 知识点掌握矩阵）
 *
 * 依据：设计 F6 / UC-17（F-S6 错题本与薄弱知识点，RID-F6-10/14/19）、BR-77/80（差异定位到知识点、统计口径）、
 *      docs/specs/backend-modules.md §2.2(g)（`machineDiff.items[].knowledgePoint/knowledgePointId`、
 *      `GET …/stats` 的 `dimensions.knowledgePoints[{knowledgePointId, knowledgePoint, name, elementTypeCode,
 *      attempts, diffCount, inaccurateCount, accuracy, level:'WEAK'|'OK'}]`）、
 *      database/fixtures/teaching_demo.sql（知识点 #1–#5 与 element_type_code 映射：GF/GM/SM/SF/GM-L）。
 *
 * 覆盖判据（HTTP + DB 双断言）：
 *   /1 差异项知识点定位：#8 差异作答 → `machineDiff.items[].knowledgePoint` 取要素类型码/关系类型码；
 *      `machineDiff.knowledgePoints` 聚合（count 之和 = 差异条目数，diffTypes 分项计数）；
 *      DB `teaching_diff_items.knowledge_point_id` 按 element_type_code → `teaching_knowledge_points.id`
 *      （GM→#2、SM→#3、GF→#1、SF→#4），关系类差异无对应知识点 → NULL；`machine_stats_json.items[]` 带 knowledgePointId；
 *   /2 薄弱知识点：教师复评（INCORRECT/30 分）后 `GET …/stats` 的 `dimensions.knowledgePoints`：
 *      题目映射知识点 KP-GF（id 1）与 KP-GM（id 2）各 attempts=1、diffCount/inaccurateCount ≥1、accuracy=0、
 *      level 'WEAK'；未映射但有差异的 KP-SM/KP-SF 也进入矩阵；关系类型码差异归入未分类桶（knowledgePointId=null）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

before(() => h.start());
after(() => h.stop());

test('TC-UC17-07/1 差异项按知识点定位：machineDiff.knowledgePoints 聚合 + teaching_diff_items.knowledge_point_id 回填', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);
    const published = await T.setupPublishedPractice(h, teacher, { title: '差异知识点定位练习' }, 'PUB-17-07-1');
    const { practiceId, itemId } = published;

    const submit = await T.submitAnswer(h, student, practiceId, T.studentDiffAnswer(itemId));
    const data = A.assertOkEnvelope(submit.res);

    // HTTP：每条差异项带 knowledgePoint（要素类型码 / 关系类型码）
    const items = data.machineDiff.items;
    assert.ok(items.length >= 8, `差异条目数应 ≥8（命题 7 + 关系 3 中可配对），实际 ${items.length}`);
    const byType = (pred) => items.filter((it) => it.diffType === pred);
    const boundary = byType('PROPOSITION_BOUNDARY')[0];
    const label = byType('PROPOSITION_LABEL')[0];
    assert.equal(boundary.knowledgePoint, 'GF', 'p1 主类型 GF → 知识点码 GF');
    assert.equal(label.knowledgePoint, 'GF', 'p2 主类型 GF → 知识点码 GF（标签差异取标准侧类型）');
    const missingProps = byType('MISSING').filter((it) => it.objectKind === 'PROPOSITION');
    assert.deepEqual(
      missingProps.map((it) => it.knowledgePoint).sort(),
      ['GM', 'SM'],
      '未标注命题 p3(GM)/p4(SM) 的差异应定位到对应要素类型码',
    );
    const extraProp = byType('EXTRA').find((it) => it.objectKind === 'PROPOSITION');
    assert.equal(extraProp.knowledgePoint, 'SF', '多标命题 q3（个别事实判断）应定位到 SF');
    const direction = byType('RELATION_DIRECTION')[0];
    assert.equal(direction.knowledgePoint, 'S', '关系方向差异定位到关系类型码 S');

    // HTTP：聚合 knowledgePoints（count 之和 = 差异条目数）
    const agg = data.machineDiff.knowledgePoints;
    assert.ok(Array.isArray(agg) && agg.length > 0);
    const aggCountSum = agg.reduce((sum, entry) => sum + entry.count, 0);
    assert.equal(aggCountSum, items.length, 'knowledgePoints[].count 之和应等于差异条目数');
    const aggByCode = new Map(agg.map((entry) => [entry.knowledgePoint, entry]));
    for (const code of ['GF', 'GM', 'SM', 'SF', 'S']) {
      assert.ok(aggByCode.has(code), `聚合知识点应含 ${code}`);
    }
    assert.equal(aggByCode.get('GF').kind, 'ELEMENT_TYPE');
    assert.equal(aggByCode.get('S').kind, 'RELATION_TYPE');
    assert.equal(aggByCode.get('GF').count, 2, 'GF 差异 = 边界 1 + 标签 1');
    assert.deepEqual(aggByCode.get('GF').diffTypes, { PROPOSITION_BOUNDARY: 1, PROPOSITION_LABEL: 1 });

    // DB：teaching_diff_items.knowledge_point_id 按 element_type_code → teaching_knowledge_points.id
    const kpByCode = new Map(ids.TEACHING.KNOWLEDGE_POINTS.map((kp) => [kp.elementTypeCode, kp.id]));
    const rows = await h.rows(
      'SELECT id, diff_type, object_kind, standard_object_id, student_object_id, knowledge_point_id, suggestion ' +
        'FROM teaching_diff_items WHERE comparison_id = ? ORDER BY id',
      [data.comparisonId],
    );
    assert.equal(rows.length, items.length, 'teaching_diff_items 行数应等于 machineDiff.items 数');
    const linked = rows.filter((r) => r.knowledge_point_id !== null);
    assert.ok(linked.length >= 4, '至少 GF/GM/SM/SF 相关差异应回填 knowledge_point_id');
    for (const row of linked) {
      assert.ok(
        ids.TEACHING.KNOWLEDGE_POINTS.some((kp) => kp.id === Number(row.knowledge_point_id)),
        `knowledge_point_id=${row.knowledge_point_id} 应属 teaching_knowledge_points #1–#5`,
      );
    }
    // 命题类差异：knowledge_point_id 与 knowledgePoint 码一致
    const gmRow = rows.find((r) => r.object_kind === 'PROPOSITION' && r.diff_type === 'MISSING' && Number(r.knowledge_point_id) === kpByCode.get('GM'));
    assert.ok(gmRow, 'p3(GM) 的 MISSING 差异应回填 knowledge_point_id=#2');
    const sfRow = rows.find((r) => r.diff_type === 'EXTRA' && r.object_kind === 'PROPOSITION');
    assert.equal(Number(sfRow.knowledge_point_id), kpByCode.get('SF'), 'q3(SF) EXTRA 差异应回填 knowledge_point_id=#4');
    // 关系类差异：关系类型码无对应知识点 → knowledge_point_id 为 NULL
    const relRows = rows.filter((r) => r.object_kind === 'RELATION');
    assert.ok(relRows.length >= 3);
    for (const row of relRows) {
      assert.equal(row.knowledge_point_id, null, '关系类型码差异无对应教学知识点（element_type_code 不覆盖）→ knowledge_point_id=NULL');
    }

    // DB：machine_stats_json.items[] 保留 knowledgePointId（统计与错题本读取来源）
    const [cmp] = await h.rows('SELECT machine_stats_json FROM teaching_comparisons WHERE id = ?', [data.comparisonId]);
    const stats = typeof cmp.machine_stats_json === 'string' ? JSON.parse(cmp.machine_stats_json) : cmp.machine_stats_json;
    const withKpId = stats.items.filter((it) => it.knowledgePointId !== null && it.knowledgePointId !== undefined);
    assert.ok(withKpId.length >= 4, 'machine_stats_json.items 应保留 knowledgePointId（供知识点统计）');
    for (const it of withKpId) {
      const code = it.knowledgePoint;
      const expectedId = kpByCode.get(code);
      if (expectedId !== undefined) assert.equal(it.knowledgePointId, expectedId, `${code} → knowledgePointId 不符`);
    }
    // review 尚未进行：review_status PENDING、teacher_score/grade 为空（机器结论不含分数）
    const [cmpState] = await h.rows(
      'SELECT review_status, teacher_score, teacher_grade FROM teaching_comparisons WHERE id = ?',
      [data.comparisonId],
    );
    assert.equal(cmpState.review_status, 'PENDING');
    assert.equal(cmpState.teacher_score, null);
    assert.equal(cmpState.teacher_grade, null);
  } finally {
    await h.cleanup();
  }
});

test('TC-UC17-07/2 薄弱知识点：复评后 dimensions.knowledgePoints 掌握率与 WEAK 标记、未映射差异入未分类桶', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);
    const published = await T.setupPublishedPractice(
      h,
      teacher,
      { title: '知识点掌握矩阵练习', statsConfig: { bestAttemptOnly: true, weakThresholdPercent: 60 } },
      'PUB-17-07-2',
    );
    const { practiceId, itemId } = published;

    const submit = await T.submitAnswer(h, student, practiceId, T.studentDiffAnswer(itemId));
    const submitData = A.assertOkEnvelope(submit.res);

    // 教师复评（INCORRECT / 30 分）→ 该作答进入已评阅口径
    const review = await T.reviewSubmission(h, teacher, submitData.comparisonId, {
      verdict: 'INCORRECT',
      score: 30,
      comment: '命题边界与关系方向需加强',
    });
    const reviewData = A.assertOkEnvelope(review.res);
    assert.equal(reviewData.reviewStatus, 'REVIEWED');

    // GET /teaching/practices/:id/stats（四维统计中的知识点维度）
    const statsRes = await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/stats`, token: teacher });
    const stats = A.assertOkEnvelope(statsRes);
    assert.equal(stats.practiceId, practiceId);
    assert.equal(stats.classId, ids.TEACHING.CLASS_A_ID);
    const points = stats.dimensions.knowledgePoints;
    assert.ok(Array.isArray(points) && points.length >= 4, '知识点掌握矩阵应包含有差异/已映射知识点');

    const K = ids.TEACHING.KNOWLEDGE_POINT_ID_BY_CODE;
    const byId = new Map(points.filter((p) => p.knowledgePointId !== null).map((p) => [p.knowledgePointId, p]));
    for (const key of ['KP-GF', 'KP-GM']) {
      const row = byId.get(K[key]);
      assert.ok(row, `题目映射知识点 ${key} 应出现在掌握矩阵中`);
      assert.equal(row.knowledgePoint, key);
      assert.equal(row.elementTypeCode, key === 'KP-GF' ? 'GF' : 'GM');
      assert.ok(row.attempts >= 1, `${key} attempts 应 ≥1（已评阅作答数）`);
      assert.ok(row.diffCount >= 1, `${key} diffCount 应 ≥1（存在该知识点差异）`);
      assert.ok(row.inaccurateCount >= 1, `${key} inaccurateCount 应 ≥1`);
      assert.equal(row.accuracy, 0, `${key} 唯一已评阅作答出现差异 → accuracy 应为 0`);
      assert.equal(row.level, 'WEAK', `${key} accuracy 0 < 阈值 60% → level 应为 WEAK`);
    }
    for (const row of points) {
      for (const field of [
        'knowledgePointId',
        'knowledgePoint',
        'name',
        'elementTypeCode',
        'attempts',
        'diffCount',
        'inaccurateCount',
        'accuracy',
        'level',
      ]) {
        assert.ok(field in row, `knowledgePoints 行缺少字段 ${field}`);
      }
      assert.ok(['WEAK', 'OK'].includes(row.level), `level 应 ∈ WEAK|OK，实际 ${row.level}`);
    }

    // 未映射但有差异的知识点（KP-SM / KP-SF：题目未映射，但差异项定位到 SM/SF）也进入矩阵
    const byCode = new Map(points.map((p) => [p.knowledgePoint, p]));
    for (const code of ['KP-SM', 'KP-SF']) {
      const row = byCode.get(code);
      assert.ok(row, `有差异的 ${code} 应进入知识点矩阵（即使题目未映射）`);
      assert.ok(row.diffCount >= 1, `${code} diffCount 应 ≥1`);
      assert.equal(row.level, 'WEAK');
    }

    // 关系类型码（S/J/M）差异无教学知识点 → 未分类桶（knowledgePointId=null，knowledgePoint 为类型码）
    const unclassified = points.filter((p) => p.knowledgePointId === null);
    assert.ok(unclassified.length >= 1, '关系类型码差异应进入未分类桶（knowledgePointId=null）');
    assert.ok(
      unclassified.some((p) => ['S', 'A', 'J', 'M', 'I'].includes(p.knowledgePoint)),
      `未分类桶应含关系类型码，实际 ${unclassified.map((p) => p.knowledgePoint).join(',')}`,
    );
    for (const row of unclassified) {
      assert.equal(row.attempts, 1, '未分类桶分母取已评阅作答数（1）');
    }

    // 机器差异明细不被复评改写（只追加教学留痕）
    assert.equal(await h.count('teaching_diff_items'), submitData.machineDiff.items.length);
    assert.equal(await h.count('teaching_reviews'), 1);
  } finally {
    await h.cleanup();
  }
});
