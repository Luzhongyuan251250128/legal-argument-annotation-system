'use strict';

/**
 * tests/e2e/teaching/teaching-boundary.test.js —— P4 教学边界（旧 `GET/POST /teaching/practice` 下线 404 + 教学/生产表物理隔离）
 *
 * 依据：lead P4 裁决 / docs/specs/backend-modules.md §2.3 第 14 行（旧 `GET/POST /teaching/practice`
 *      下线为 **404**，不套用 4 个 `GONE_*` 与第 60 码；旧路由 `server/routes/teaching.js` 已删除，
 *      走 kernel `notFoundHandler` → 404 `NOT_FOUND_TASK` `data{method,path}`）、
 *      §2.2(g)（只读写 `teaching_*`，与生产结果表零交叉写；幂等仅 `PRACTICE_PUBLISH` scope；
 *      审计复用既有 10 事件 + `teaching.*` action）、database/teaching_schema.sql（15 表与本项目零 FK 交叉）。
 *
 * 说明：教学 UC-16～18 在追溯矩阵中的 TC 编号为 `TC-UC16-xx / TC-UC17-xx / TC-UC18-xx`；本文件覆盖
 *      P4 路由契约与隔离边界（不新增 TC 编号），与 UC-16～18 用例同套件运行。
 *
 * 覆盖判据（HTTP + DB 双断言）：
 *   1) `GET/POST /teaching/practice`（旧单数路径）：未登录 401 `AUTH_REQUIRED`；带 token → 404 `NOT_FOUND_TASK`
 *      `data{method,path}`；非 410；未知 `/teaching/*` 子路径同 404；
 *   2) 一个完整教学闭环（建练习→标准答案→发布→提交→复评→统计→CSV/PDF 导出→针对性练习）前后：
 *      生产业务/结果表行数 0 变化；生产种子表（users/guideline_*）不变；`teaching_practices_legacy` 不存在；
 *      `idempotency_records` 仅 `PRACTICE_PUBLISH` scope；`audit_logs` 仅 `MEMBER_PERMISSION`/`RESULT_VIEW`/`ACCESS_DENIED`
 *      且 teaching 实体（无 task_id/task_document_id 写入）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

before(() => h.start());
after(() => h.stop());

test('P4 教学边界-1 旧 GET/POST /teaching/practice 已下线为 404 NOT_FOUND_TASK（非 410）；未知 /teaching/* 同 404', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);

    // 未登录 → 401 AUTH_REQUIRED（teaching router 挂 authRequired）
    for (const probe of [
      { method: 'GET', path: '/teaching/practice' },
      { method: 'POST', path: '/teaching/practice', body: {} },
    ]) {
      const res = await h.request(probe);
      A.assertErrorEnvelope(res, { status: 401, bizCode: 'AUTH_REQUIRED' });
    }

    // 已登录 → 404 NOT_FOUND_TASK + data{method,path}（kernel notFoundHandler）；不得为 410
    for (const probe of [
      { method: 'GET', path: '/teaching/practice' },
      { method: 'POST', path: '/teaching/practice', body: { classId: 1, title: 'x' } },
      { method: 'GET', path: '/teaching/practice/1' },
      { method: 'POST', path: '/teaching/practice/1/submit', body: {} },
    ]) {
      const res = await h.request({ ...probe, token: teacher });
      assert.notEqual(res.status, 410, `旧教学接口不得返回 410（P4 裁决为 404），实际 ${res.status}`);
      const data = A.assertErrorEnvelope(res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
      assert.equal(data.method, probe.method, 'kernel 404 data.method 应为请求方法');
      assert.equal(data.path, probe.path, 'kernel 404 data.path 应为请求路径');
    }

    // 未知 /teaching/* 子路径同样走 kernel 404（无旧路由兜底）
    const unknown = await h.request({ method: 'GET', path: '/teaching/legacy-practice', token: teacher });
    const unknownData = A.assertErrorEnvelope(unknown, { status: 404, bizCode: 'NOT_FOUND_TASK' });
    assert.equal(unknownData.method, 'GET');
    assert.equal(unknownData.path, '/teaching/legacy-practice');

    // 旧接口不产生任何教学/生产写入
    assert.equal(await h.count('teaching_exercises'), 0);
    const [legacy] = await h.rows(
      "SELECT COUNT(*) AS c FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'teaching_practices_legacy'",
    );
    assert.equal(Number(legacy.c), 0, '旧表归档 teaching_practices_legacy 不应在测试库出现');
    assert.equal(await h.count('audit_logs'), 0, '未知路由/旧路由 404 不写审计（仅 401/403 写 ACCESS_DENIED）');
  } finally {
    await h.cleanup();
  }
});

test('P4 教学边界-2 完整教学闭环只写 teaching_*（生产表零写入；幂等仅 PRACTICE_PUBLISH；审计无生产 task 关联）', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);

    // 前置快照：生产业务表全 0 + 种子表计数
    const prodBefore = await T.productionTableCounts(h);
    assert.ok(
      Object.values(prodBefore).every((count) => count === 0),
      `教学底座下生产业务表应全为 0 行：${JSON.stringify(prodBefore)}`,
    );
    const seedBefore = {
      users: await h.count('users'),
      guidelineVersions: await h.count('guideline_versions'),
      guidelineElementTypes: await h.count('guideline_element_types'),
      guidelineRelationTypes: await h.count('guideline_relation_types'),
    };
    assert.equal(seedBefore.users, 7, '种子 admin + 夹具用户 6 个');

    /* ---------- 完整闭环 ---------- */
    const published = await T.setupPublishedPractice(
      h,
      teacher,
      { title: '教学隔离闭环练习', answerPolicy: 'AFTER_SUBMIT', maxAttempts: 2 },
      'PUB-BOUNDARY-1',
    );
    const { practiceId, itemId } = published;

    const sub = A.assertOkEnvelope((await T.submitAnswer(h, student, practiceId, T.studentDiffAnswer(itemId))).res);
    A.assertOkEnvelope(
      (await T.reviewSubmission(h, teacher, sub.comparisonId, { verdict: 'PARTIAL', score: 70, comment: '隔离验证' })).res,
    );
    A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/stats`, token: teacher }),
    );
    for (const format of ['CSV', 'PDF']) {
      const res = await h.request({
        method: 'GET',
        path: `/teaching/practices/${practiceId}/stats/export?format=${format}`,
        token: teacher,
        binary: true,
      });
      assert.equal(res.status, 200, `${format} 导出应 200`);
    }
    const targeted = A.assertOkEnvelope(
      await h.request({
        method: 'POST',
        path: `/teaching/practices/${practiceId}/targeted-practices`,
        token: teacher,
        body: { title: '教学隔离-针对性练习', sourceText: '针对性练习原文（隔离验证）。' },
      }),
    );
    assert.equal(targeted.status, 'DRAFT');
    A.assertOkEnvelope(
      await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/submissions`, token: teacher }),
    );

    /* ---------- 隔离断言：生产业务/结果表 0 变化 ---------- */
    const prodAfter = await T.productionTableCounts(h);
    assert.deepEqual(
      prodAfter,
      prodBefore,
      `教学闭环不得写入任何生产业务/结果表：before=${JSON.stringify(prodBefore)} after=${JSON.stringify(prodAfter)}`,
    );
    const seedAfter = {
      users: await h.count('users'),
      guidelineVersions: await h.count('guideline_versions'),
      guidelineElementTypes: await h.count('guideline_element_types'),
      guidelineRelationTypes: await h.count('guideline_relation_types'),
    };
    assert.deepEqual(seedAfter, seedBefore, '教学闭环不得写入生产种子表（users/guideline_*）');

    // 幂等表：仅 PRACTICE_PUBLISH scope（scopeKey=String(practiceId)）
    const idem = await h.rows('SELECT scope, scope_key, idem_key FROM idempotency_records ORDER BY id');
    assert.equal(idem.length, 1);
    assert.equal(idem[0].scope, 'PRACTICE_PUBLISH', '教学幂等仅 PRACTICE_PUBLISH scope（不写生产 6 scope）');
    assert.equal(idem[0].scope_key, String(practiceId));

    // 审计：全部为教学实体（无 task_id/task_document_id），动作均为 teaching.* / access.denied
    const audits = await h.rows('SELECT event_type, action, result, entity_type, entity_id, task_id, task_document_id FROM audit_logs ORDER BY id');
    assert.ok(audits.length >= 8, `教学闭环应产生审计行（实际 ${audits.length}）`);
    const allowedActions = new Set([
      'teaching.practice.create',
      'teaching.answer-version.create',
      'teaching.practice.publish',
      'teaching.submission.submit',
      'teaching.review.submit',
      'teaching.targeted-practice.create',
      'teaching.stats.export',
    ]);
    for (const row of audits) {
      assert.ok(
        allowedActions.has(row.action),
        `审计 action 应为教学动作（teaching.*），实际 ${row.action}`,
      );
      assert.ok(
        ['MEMBER_PERMISSION', 'RESULT_VIEW', 'ACCESS_DENIED'].includes(row.event_type),
        `教学审计 event_type 应属既有 10 枚举内的 MEMBER_PERMISSION/RESULT_VIEW，实际 ${row.event_type}`,
      );
      assert.equal(row.task_id, null, '教学审计不得挂生产 task_id');
      assert.equal(row.task_document_id, null, '教学审计不得挂生产 task_document_id');
      assert.ok(
        String(row.entity_type || '').startsWith('teaching_'),
        `教学审计 entity_type 应为 teaching_*，实际 ${row.entity_type}`,
      );
    }
    const successActions = audits.filter((r) => r.result === 'SUCCESS').map((r) => r.action);
    for (const action of allowedActions) {
      assert.ok(successActions.includes(action), `教学闭环应记录成功审计 ${action}`);
    }

    // 只写 15 张 teaching_*：逐表计数与预期一致（含 2 份练习 = 源 + 针对性草稿）
    assert.equal(await h.count('teaching_exercises'), 2);
    assert.equal(await h.count('teaching_exercise_items'), 2);
    assert.equal(await h.count('teaching_publications'), 1);
    assert.equal(
      await h.count('teaching_result_sets'),
      2,
      '1 份标准答案 + 1 份学生作答（无生产 annotation_versions/propositions/relations 写入）',
    );
    assert.equal(await h.count('teaching_comparisons'), 1);
    assert.equal(await h.count('teaching_reviews'), 1);
    assert.equal(await h.count('teaching_layouts'), 0, '教学布局表仅在被显式写入时才有行（当前闭环不写）');
    const [legacyTable] = await h.rows(
      "SELECT COUNT(*) AS c FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'teaching_practices_legacy'",
    );
    assert.equal(Number(legacyTable.c), 0, '教学流程不得新建/读取旧教学表归档');
  } finally {
    await h.cleanup();
  }
});
