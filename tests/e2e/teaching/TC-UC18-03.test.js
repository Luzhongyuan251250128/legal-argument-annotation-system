'use strict';

/**
 * tests/e2e/teaching/TC-UC18-03.test.js —— TC-UC18-03 学情统计与导出（四维统计 / 典型错误 / 10% 提示 / CSV·PDF 导出 / 422 / 越权）
 *
 * 依据：设计 F6 / UC-18（F-T5 学情统计、RID-F6-14；BR-80 统计口径显式声明）、
 *      docs/specs/backend-modules.md §2.2(g)（`GET …/stats` 响应四维 + `typicalErrors` + `granularityHints`；
 *      `GET …/stats/export?format=CSV|PDF`：CSV → `text/csv; charset=utf-8`（UTF-8 BOM）、PDF →
 *      `application/pdf`（单页 base14，英文标签 + 数值）、不进生产导出入口、不写 `server/exports`；
 *      审计：导出成功 `RESULT_VIEW`/`teaching.stats.export`（`recordOutsideTx`）；格式非 CSV/PDF → 422
 *      `VALIDATION_UNSUPPORTED_FORMAT`；401/403 → `ACCESS_DENIED`）。
 *
 * 覆盖判据（HTTP + DB 双断言）：
 *   /1 四维统计形状与口径回显：participation（CLASS_ROSTER 分母=3）/scoreDistribution/itemAccuracy/knowledgePoints/
 *      typicalErrors/granularityHints/`generatedAt`；成功只读不写审计；
 *   /2 CSV 导出：200、`text/csv; charset=utf-8`、`Content-Disposition` 附件 `.csv`、UTF-8 BOM + 中文维度/数值内容、
 *      `X-Trace-Id` 与审计 `RESULT_VIEW/teaching.stats.export/SUCCESS`（`recordOutsideTx`）同行 trace；
 *      PDF 导出：200、`application/pdf`、`%PDF-` 头 + `%%EOF` 尾 + `Helvetica` 字体 + 英文标签/数值；
 *      两种导出均不写 `server/exports`、不新增生产 exports/export_snapshots 行；
 *   /3 格式非法（XLSX / 缺 format）→ 422 `VALIDATION_UNSUPPORTED_FORMAT`（`issues[0].field='format'`）+ FAILED 审计；
 *   /4 越权：学生 → 403 `FORBIDDEN_NOT_CREATOR`（`NOT_TEACHER`）、教师跨班 → 403 `FORBIDDEN_NOT_MEMBER`
 *      （`NOT_CLASS_TEACHER`）、不存在练习 → 404 `NOT_FOUND_TASK`；各写审计 1 行。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

const EXPORTS_DIR = path.join(h.env.REPO_ROOT, 'server', 'exports');

function listExportsDir() {
  if (!fs.existsSync(EXPORTS_DIR)) return [];
  return fs.readdirSync(EXPORTS_DIR).sort();
}

before(() => h.start());
after(() => h.stop());

test('TC-UC18-03/1 四维统计形状与口径回显（participation/scoreDistribution/itemAccuracy/knowledgePoints + typicalErrors + granularityHints）', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student8 = await h.loginAs(ids.USERS.CREATOR);
    const student11 = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const published = await T.setupPublishedPractice(
      h,
      teacher,
      { title: '四维统计形状练习', statsConfig: { bestAttemptOnly: true, weakThresholdPercent: 60 } },
      'PUB-18-03-1',
    );
    const { practiceId, itemId } = published;
    const sub8 = A.assertOkEnvelope((await T.submitAnswer(h, student8, practiceId, T.studentDiffAnswer(itemId))).res);
    A.assertOkEnvelope((await T.submitAnswer(h, student11, practiceId, T.studentExactAnswer(itemId))).res);
    A.assertOkEnvelope(
      (await T.reviewSubmission(h, teacher, sub8.comparisonId, { verdict: 'PARTIAL', score: 70, comment: '继续努力' })).res,
    );

    const auditBase = await h.auditMaxId();
    const res = await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}/stats`, token: teacher });
    const stats = A.assertOkEnvelope(res);
    await h.expectAuditDelta(auditBase, 0, '统计只读成功不写业务审计');

    // 顶层字段
    assert.equal(stats.practiceId, practiceId);
    assert.equal(stats.classId, ids.TEACHING.CLASS_A_ID);
    assert.equal(stats.guidelineVersionId, ids.SEED.GUIDELINE_VERSION_ID);
    assert.deepEqual(stats.declaredConfig, { bestAttemptOnly: true, weakThresholdPercent: 60 });
    assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(stats.generatedAt), 'generatedAt 应为 ISO 8601');

    // 维度一：参与率（分母来源 CLASS_ROSTER=3；2 名学生提交）
    const participation = stats.dimensions.participation;
    assert.equal(participation.expectedStudentCount, ids.TEACHING.CLASS_A_STUDENT_COUNT);
    assert.equal(participation.denominatorSource, 'CLASS_ROSTER');
    assert.equal(participation.classStudentCount, ids.TEACHING.CLASS_A_STUDENT_COUNT);
    assert.equal(participation.submittedStudentCount, 2);
    assert.equal(participation.submittedAttemptCount, 2);
    assert.equal(participation.participationRate, Math.round((2 / 3) * 10000) / 10000);

    // 维度二：分数分布（1 已评 70 分、1 未评）
    const dist = stats.dimensions.scoreDistribution;
    assert.equal(dist.reviewedCount, 1);
    assert.equal(dist.unreviewedCount, 1);
    assert.equal(dist.scoredCount, 1);
    assert.equal(dist.averageScore, 70);
    assert.equal(dist.minScore, 70);
    assert.equal(dist.maxScore, 70);
    assert.equal(dist.buckets.length, 5);

    // 维度三：逐题正确率
    const itemAcc = stats.dimensions.itemAccuracy;
    assert.equal(itemAcc.length, 1);
    assert.equal(itemAcc[0].itemId, itemId);
    assert.equal(itemAcc[0].seqNo, 1);
    assert.equal(itemAcc[0].itemType, 'FULL');
    assert.equal(itemAcc[0].attempts, 2);
    assert.equal(itemAcc[0].reviewedCount, 1);
    assert.equal(itemAcc[0].correctCount, 0, 'PARTIAL 不计正确');
    assert.equal(itemAcc[0].accuracy, 0);

    // 维度四：知识点掌握矩阵
    const points = stats.dimensions.knowledgePoints;
    assert.ok(Array.isArray(points) && points.length >= 4);
    // 典型错误（机器差异聚合，只列不判：含 S/M 混淆等 pattern）
    assert.ok(Array.isArray(stats.typicalErrors) && stats.typicalErrors.length >= 1);
    for (const error of stats.typicalErrors) {
      assert.ok(typeof error.pattern === 'string' && error.pattern.length > 0);
      assert.ok(Number(error.count) >= 1);
      assert.ok(error.diffTypes && typeof error.diffTypes === 'object');
      assert.ok(error.knowledgePoints && typeof error.knowledgePoints === 'object');
      assert.ok(Array.isArray(error.suggestions));
    }
    const patternSet = new Set(stats.typicalErrors.map((e) => e.pattern));
    for (const pattern of ['PROPOSITION_BOUNDARY', 'PROPOSITION_LABEL', 'MISSING', 'EXTRA', 'RELATION_DIRECTION']) {
      assert.ok(patternSet.has(pattern), `typicalErrors 应含差异模式 ${pattern}，实际 ${Array.from(patternSet).join(',')}`);
    }

    // 10% 差异度提示汇总
    const hints = stats.granularityHints;
    assert.equal(hints.blocking, false);
    assert.equal(hints.thresholdPercent, 10);
    assert.equal(hints.submittedCount, 2);
    assert.equal(hints.exceededCount, 1);
    assert.equal(hints.comparisons.length, 2);
    for (const c of hints.comparisons) {
      for (const field of ['comparisonId', 'studentId', 'itemId', 'diffPercent', 'exceeded', 'hintCode']) {
        assert.ok(field in c, `granularityHints.comparisons[] 缺少字段 ${field}`);
      }
    }
  } finally {
    await h.cleanup();
  }
});

test('TC-UC18-03/2 CSV/PDF 导出：格式/头/BOM/内容/审计 RESULT_VIEW；不写 server/exports 与生产 exports 表', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student8 = await h.loginAs(ids.USERS.CREATOR);
    const student11 = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const published = await T.setupPublishedPractice(h, teacher, { title: '统计导出练习' }, 'PUB-18-03-2');
    const { practiceId, itemId } = published;
    const sub8 = A.assertOkEnvelope((await T.submitAnswer(h, student8, practiceId, T.studentDiffAnswer(itemId))).res);
    A.assertOkEnvelope((await T.submitAnswer(h, student11, practiceId, T.studentExactAnswer(itemId))).res);
    A.assertOkEnvelope(
      (await T.reviewSubmission(h, teacher, sub8.comparisonId, { verdict: 'PARTIAL', score: 70 })).res,
    );
    const exportedFilesBefore = listExportsDir();

    /* ---------- CSV ---------- */
    let auditBase = await h.auditMaxId();
    const csvRes = await h.request({
      method: 'GET',
      path: `/teaching/practices/${practiceId}/stats/export?format=CSV`,
      token: teacher,
      binary: true,
    });
    assert.equal(csvRes.status, 200, `CSV 导出应 200，实际 ${csvRes.status}`);
    assert.match(String(csvRes.headers['content-type']), /^text\/csv;\s*charset=utf-8$/i);
    assert.match(
      String(csvRes.headers['content-disposition']),
      new RegExp(`^attachment; filename\\*=UTF-8''teaching-practice-${practiceId}-stats-[0-9]+\\.csv$`),
    );
    assert.ok(A.assertTraceId(csvRes.headers['x-trace-id']), '导出响应应带 X-Trace-Id');
    assert.ok(Buffer.isBuffer(csvRes.body), 'CSV 响应体应为 Buffer 字节');
    // UTF-8 BOM
    assert.deepEqual(Array.from(csvRes.body.slice(0, 3)), [0xef, 0xbb, 0xbf], 'CSV 应以 UTF-8 BOM 开头');
    const csvText = csvRes.body.slice(3).toString('utf8');
    assert.ok(csvText.includes('教学练习统计导出'), 'CSV 应含中文标题');
    assert.ok(csvText.includes(`练习ID,${practiceId}`), 'CSV 应含练习 ID 行');
    assert.ok(csvText.includes(`班级ID,${ids.TEACHING.CLASS_A_ID}`));
    assert.ok(csvText.includes(`指南版本ID,${ids.SEED.GUIDELINE_VERSION_ID}`));
    assert.ok(csvText.includes('bestAttemptOnly=true'), 'CSV 应回显统计口径');
    assert.ok(csvText.includes('[维度一] 参与率'));
    assert.ok(csvText.includes('分母来源,CLASS_ROSTER'));
    assert.ok(csvText.includes('班级名册学生数（分母）,3'));
    assert.ok(csvText.includes('已提交学生数,2'));
    assert.ok(csvText.includes('[维度二] 分数分布（教师复评）'));
    assert.ok(csvText.includes('已评阅数,1'));
    assert.ok(csvText.includes('未评阅数,1'));
    assert.ok(csvText.includes('平均分,70'));
    assert.ok(csvText.includes('[维度三] 逐题正确率'));
    assert.ok(csvText.includes(`1,${itemId},2,1,0`), 'CSV 应含逐题行（题号/题目ID/作答数/已评阅/正确数）');
    assert.ok(csvText.includes('[维度四] 知识点掌握矩阵'));
    assert.ok(csvText.includes('KP-GM'), 'CSV 应含知识点行');
    assert.ok(csvText.includes('[典型错误（机器差异只列不判）]'));
    assert.ok(csvText.includes('PROPOSITION_BOUNDARY'), 'CSV 应含差异模式聚合');
    assert.ok(csvText.includes('[10% 差异度提示（只提示不阻断 blocking=false）]'));
    assert.ok(csvText.includes('阈值(%),10'));

    let audits = await h.expectAuditDelta(auditBase, 1, 'CSV 导出审计');
    A.assertAuditRow(audits[0], {
      eventType: 'RESULT_VIEW',
      action: 'teaching.stats.export',
      result: 'SUCCESS',
    });
    assert.equal(audits[0].entity_type, 'teaching_practice');
    assert.equal(Number(audits[0].entity_id), practiceId);
    assert.equal(Number(audits[0].operator_id), ids.TEACHING.TEACHER_A);
    assert.equal(audits[0].trace_id, csvRes.headers['x-trace-id'], '导出审计 trace_id 应等于响应 X-Trace-Id');

    /* ---------- PDF ---------- */
    auditBase = await h.auditMaxId();
    const pdfRes = await h.request({
      method: 'GET',
      path: `/teaching/practices/${practiceId}/stats/export?format=PDF`,
      token: teacher,
      binary: true,
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(String(pdfRes.headers['content-type']), 'application/pdf');
    assert.match(
      String(pdfRes.headers['content-disposition']),
      new RegExp(`^attachment; filename\\*=UTF-8''teaching-practice-${practiceId}-stats-[0-9]+\\.pdf$`),
    );
    assert.ok(Buffer.isBuffer(pdfRes.body));
    const pdfText = pdfRes.body.toString('latin1');
    // PDF 文本流中 `(`/`)`/`\` 按 PDF 字符串转义（\( / \)）；还原后断内容
    const pdfPlain = pdfText.replace(/\\([()\\])/g, '$1');
    assert.ok(pdfText.startsWith('%PDF-1.4'), 'PDF 应以 %PDF- 头开头');
    assert.ok(pdfText.trimEnd().endsWith('%%EOF'), 'PDF 应以 %%EOF 结尾');
    assert.ok(pdfText.includes('/BaseFont /Helvetica'), 'PDF 应使用 base14 Helvetica 字体');
    assert.ok(pdfPlain.includes('LAAS Teaching Practice Statistics'), 'PDF 应为英文标签（base14 不含 CJK 字形）');
    assert.ok(pdfPlain.includes(`practiceId=${practiceId} classId=${ids.TEACHING.CLASS_A_ID}`));
    assert.ok(pdfPlain.includes('--- 1. Participation ---'));
    assert.ok(pdfPlain.includes('roster=3 submittedStudents=2 attempts=2 rate=66.7%'));
    assert.ok(pdfPlain.includes('--- 2. Score Distribution (teacher review) ---'));
    assert.ok(pdfPlain.includes('reviewed=1 unreviewed=1 scored=1 avg=70 min=70 max=70'));
    assert.ok(pdfPlain.includes('--- 3. Item Accuracy ---'));
    assert.ok(pdfPlain.includes('--- 4. Knowledge Points ---'));
    assert.ok(pdfPlain.includes('--- Typical Errors (machine diff, list only) ---'));
    assert.ok(pdfPlain.includes('--- Granularity Hint (blocking=false) ---'));
    assert.ok(pdfPlain.includes('threshold=10 comparisons=2 exceeded=1'));
    audits = await h.expectAuditDelta(auditBase, 1, 'PDF 导出审计');
    A.assertAuditRow(audits[0], { eventType: 'RESULT_VIEW', action: 'teaching.stats.export', result: 'SUCCESS' });

    /* ---------- 不写 server/exports、不写生产导出表 ---------- */
    assert.deepEqual(listExportsDir(), exportedFilesBefore, '教学统计导出不得写入 server/exports（不进生产导出入口）');
    assert.equal(await h.count('exports'), 0, '教学统计导出不得写生产 exports 表');
    assert.equal(await h.count('export_snapshots'), 0, '教学统计导出不得写 export_snapshots');

    // 导出不改业务数据
    assert.equal(await h.count('teaching_result_sets'), 3, '2 份学生作答 + 1 份标准答案');
    assert.equal(await h.count('teaching_comparisons'), 2);
    assert.equal(await h.count('teaching_reviews'), 1);
  } finally {
    await h.cleanup();
  }
});

test('TC-UC18-03/3 导出格式非法 → 422 VALIDATION_UNSUPPORTED_FORMAT（issues[0].field=format）+ FAILED 审计', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const published = await T.setupPublishedPractice(h, teacher, { title: '导出格式校验练习' }, 'PUB-18-03-3');
    const cases = [
      { label: 'XLSX', query: '?format=XLSX' },
      { label: '缺 format', query: '' },
      { label: '非法 JSON', query: '?format=JSON' },
    ];
    for (const c of cases) {
      const auditBase = await h.auditMaxId();
      const res = await h.request({
        method: 'GET',
        path: `/teaching/practices/${published.practiceId}/stats/export${c.query}`,
        token: teacher,
      });
      const data = A.assertErrorEnvelope(res, { status: 422, bizCode: 'VALIDATION_UNSUPPORTED_FORMAT' });
      assert.equal(data.issues[0].field, 'format', `${c.label}：issues[0].field 应为 format`);
      const audit = (await h.expectAuditDelta(auditBase, 1, `${c.label} 失败审计`))[0];
      A.assertAuditRow(audit, { eventType: 'RESULT_VIEW', action: 'teaching.stats.export', result: 'FAILED' });
      assert.equal(audit.entity_type, 'teaching_practice');
      assert.equal(Number(audit.entity_id), published.practiceId);
    }
  } finally {
    await h.cleanup();
  }
});

test('TC-UC18-03/4 统计/导出越权与 404：学生 403 NOT_TEACHER、教师跨班 403 NOT_CLASS_TEACHER、不存在 404', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const student = await h.loginAs(ids.USERS.CREATOR);
    const admin = await h.loginAdmin();

    const published = await T.setupPublishedPractice(h, teacher, { title: '统计越权目标练习' }, 'PUB-18-03-4');
    const class2 = await T.createPractice(h, admin, {
      classId: ids.TEACHING.CLASS_B_ID,
      title: 'B 班统计越权目标',
    });
    const class2Data = A.assertOkEnvelope(class2.res);

    // 学生访问统计/导出 → 403 FORBIDDEN_NOT_CREATOR / NOT_TEACHER + ACCESS_DENIED
    for (const exportPath of [
      `/teaching/practices/${published.practiceId}/stats`,
      `/teaching/practices/${published.practiceId}/stats/export?format=CSV`,
    ]) {
      const auditBase = await h.auditMaxId();
      const res = await h.request({ method: 'GET', path: exportPath, token: student });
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

    // 教师 #21 跨班访问 class2 统计/导出 → 403 FORBIDDEN_NOT_MEMBER / NOT_CLASS_TEACHER
    for (const exportPath of [
      `/teaching/practices/${class2Data.id}/stats`,
      `/teaching/practices/${class2Data.id}/stats/export?format=CSV`,
    ]) {
      const auditBase = await h.auditMaxId();
      const res = await h.request({ method: 'GET', path: exportPath, token: teacher });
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

    // 不存在的练习 → 404 NOT_FOUND_TASK（resource TEACHING_PRACTICE）
    const missingCases = [
      {
        path: '/teaching/practices/999999/stats',
        audit: { eventType: 'MEMBER_PERMISSION', action: 'teaching.stats.view', result: 'FAILED' },
      },
      {
        // 导出 404 由 loadStatsContext → loadExercise 的 failWith 写出（无 RESULT_VIEW 覆盖）→ MEMBER_PERMISSION
        path: '/teaching/practices/999999/stats/export?format=CSV',
        audit: { eventType: 'MEMBER_PERMISSION', action: 'teaching.stats.export', result: 'FAILED' },
      },
    ];
    for (const c of missingCases) {
      const auditBase = await h.auditMaxId();
      const res = await h.request({ method: 'GET', path: c.path, token: teacher });
      const data = A.assertErrorEnvelope(res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
      assert.equal(data.resource, 'TEACHING_PRACTICE');
      assert.equal(Number(data.id), 999999);
      A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], c.audit);
    }
  } finally {
    await h.cleanup();
  }
});
