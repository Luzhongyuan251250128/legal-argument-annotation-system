/**
 * domain/teaching.js 单测（P4 T18；**契约以 `docs/specs/backend-modules.md` §2.2(g)/§10 冻结字段为准**）
 *
 * 覆盖：教学 DTO 归一化（`TeachingPracticeDTO`/`TeachingPracticeDetailDTO`/`TeachingSubmissionDTO`/
 * `TeachingReviewDTO`/`GET …/stats` 响应）、机器差异只列差异不判对错（BR-77）、教师复评双轨（BR-79）、
 * 四维统计与口径回显（BR-80）、学生作答/教师标准答案本地预检与载荷构造（BR-56/BR-70/BR-75）、
 * 复评载荷 `{verdict, score?, comment?, itemVerdicts}`、UTF-16 `[start,end)` 选区换算。
 *
 * 断言只锁**前端自有口径**与已冻结字段；缺失字段只断言“降级为 null/[]，不推断”。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TEACHING_ISOLATION_NOTE,
  MACHINE_DIFF_NOTE,
  PRACTICE_STATUS_TEXT,
  STANDARD_SOURCE_TEXT,
  ANSWER_POLICY_TEXT,
  REVIEW_VERDICTS,
  ITEM_VERDICTS,
  MAX_ITEMS_PER_PRACTICE,
  MAX_ATTEMPTS_LIMIT,
  practiceStatusText,
  standardSourceText,
  answerPolicyText,
  itemTypeText,
  difficultyText,
  diffKindText,
  diffPatternText,
  submissionStatusText,
  reviewStatusText,
  reviewVerdictText,
  itemVerdictText,
  isPublished,
  entryEnabledOf,
  endpointsText,
  normalizeClass,
  normalizeItems,
  normalizePractice,
  normalizePropositions,
  normalizeRelations,
  normalizeStandardAnswers,
  pickStandardAnswerForItem,
  normalizeMachineDiff,
  normalizeGranularity,
  normalizeReview,
  normalizeSubmission,
  normalizeStats,
  statsCaliberLines,
  buildElementTypeOptions,
  typeLabelOf,
  createAnswerDraft,
  addDraftProposition,
  addDraftRelation,
  validateAnswerDraft,
  buildSubmissionPayload,
  buildAnswerVersionPayload,
  buildReviewPayload,
  selectionToProposition,
  RELATION_TYPE_CODES
} from '../domain/teaching.js';

/* ------------------------------------------------------------------ 文案与常量 */

test('教学口径文案与枚举：隔离说明、机器差异说明、状态/来源/复评枚举齐备', () => {
  assert.match(TEACHING_ISOLATION_NOTE, /隔离/);
  assert.match(MACHINE_DIFF_NOTE, /不判定对错/);
  assert.deepEqual(RELATION_TYPE_CODES, ['S', 'A', 'M', 'J', 'I']);
  assert.deepEqual(Object.keys(PRACTICE_STATUS_TEXT).sort(),
    ['ARCHIVED', 'DRAFT', 'EXPIRED', 'PUBLISHED', 'UNPUBLISHED'], '练习状态冻结 5 值');
  assert.deepEqual(Object.keys(STANDARD_SOURCE_TEXT).sort(), ['REUSED_RESULT', 'TEACHER_NEW'],
    '标准答案来源冻结 2 值（教师新标 / 复用已裁定结果）');
  assert.deepEqual(Object.keys(ANSWER_POLICY_TEXT).sort(), ['AFTER_DEADLINE', 'AFTER_SUBMIT', 'NEVER']);
  assert.deepEqual(REVIEW_VERDICTS.map(v => v.value), ['CORRECT', 'PARTIAL', 'INCORRECT'], '复评结论冻结 3 值');
  assert.deepEqual(ITEM_VERDICTS.map(v => v.value), ['CORRECT', 'INCORRECT'], '逐条目结论冻结 2 值');
  assert.equal(MAX_ITEMS_PER_PRACTICE, 20);
  assert.equal(MAX_ATTEMPTS_LIMIT, 9);
});

test('状态/类别文案：已知值给中文标签，未知值原样返回且不抛错', () => {
  assert.equal(practiceStatusText('published').label, '已发布');
  assert.equal(practiceStatusText('UNPUBLISHED').label, '已下架');
  assert.equal(practiceStatusText('EXPIRED').label, '已过期');
  assert.equal(practiceStatusText('WEIRD').label, 'WEIRD');
  assert.equal(practiceStatusText('').label, '未知状态');
  assert.equal(standardSourceText('teacher_new').label, '教师新标');
  assert.equal(standardSourceText('reused_result').label, '复用已裁定结果');
  assert.equal(standardSourceText('x').label, 'x');
  assert.equal(answerPolicyText('AFTER_SUBMIT'), '提交后可见');
  assert.equal(answerPolicyText('X'), 'X');
  assert.equal(answerPolicyText(''), '未声明');
  assert.equal(itemTypeText('PROPOSITION_ONLY'), '仅命题');
  assert.equal(difficultyText('HARD'), '难');
  assert.equal(difficultyText(''), '—');
  // 机器差异类别按 objectKind:diffType 组合
  assert.equal(diffKindText('PROPOSITION_LABEL', 'PROPOSITION'), '命题要素类型不一致');
  assert.equal(diffKindText('MISSING', 'PROPOSITION'), '缺少命题');
  assert.equal(diffKindText('MISSING', 'RELATION'), '缺少关系');
  assert.equal(diffKindText('RELATION_DIRECTION', 'RELATION'), '关系方向相反');
  assert.equal(diffKindText('PROPOSITION_BOUNDARY'), '命题区间不一致', '单值唯一时亦可解析');
  assert.equal(diffKindText('WHATEVER', 'PROPOSITION'), 'WHATEVER');
  assert.equal(diffKindText(''), '其他差异');
  assert.equal(diffPatternText('s/m_confusion'), 'S/M 混淆');
  assert.equal(diffPatternText(''), '未归类');
  assert.equal(submissionStatusText('submitted').label, '已提交');
  assert.equal(reviewStatusText('reviewed').label, '已复评');
  assert.equal(reviewVerdictText('partial'), '部分正确');
  assert.equal(reviewVerdictText('MY_CUSTOM'), 'MY_CUSTOM');
  assert.equal(reviewVerdictText(''), '未给出结论');
  assert.equal(itemVerdictText('correct'), '认定正确');
  assert.equal(itemVerdictText(''), '未认定');
  assert.equal(isPublished('PUBLISHED'), true);
  assert.equal(isPublished('UNPUBLISHED'), false);
  assert.equal(entryEnabledOf({ entryEnabled: false, status: 'PUBLISHED' }), false, 'entryEnabled 优先');
  assert.equal(entryEnabledOf({ status: 'PUBLISHED' }), true, '缺失时按 status 降级');
  assert.equal(entryEnabledOf({}), false);
  assert.equal(endpointsText([{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'RELATION', ref: 'r1' }]),
    'PROPOSITION:p1 , RELATION:r1');
});

/* ------------------------------------------------------------------ 归一化：班级/练习/题目 */

test('normalizeClass / normalizeItems：班级镜像与题目临时副本字段齐备', () => {
  const klass = normalizeClass({ classId: 101, externalClassId: 'EXT-101', className: 'A 班', term: '2024-FALL', memberRole: 'teacher' });
  assert.equal(klass.classId, 101);
  assert.equal(klass.externalClassId, 'EXT-101');
  assert.equal(klass.className, 'A 班');
  assert.equal(klass.term, '2024-FALL');
  assert.equal(klass.memberRoleText, '教师');
  assert.equal(normalizeClass(null).classId, null);

  const items = normalizeItems([
    { id: 501, exerciseId: 3001, seqNo: 1, itemType: 'FULL', copyText: '原文', textLengthUtf16: 2, rangeStart: null, rangeEnd: null, difficulty: 'HARD', score: 10, suggestedSeconds: 300, version: 1 }
  ]);
  assert.equal(items[0].itemId, 501);
  assert.equal(items[0].copyText, '原文');
  assert.equal(items[0].textLengthUtf16, 2);
  assert.equal(items[0].itemTypeText, '整题作答（命题+关系）');
  assert.equal(items[0].difficultyText, '难');
  assert.equal(items[0].score, 10);
  assert.equal(items[0].suggestedSeconds, 300);
});

test('normalizePractice：冻结 DTO 字段齐备，别名降级，缺失降级为 null/空串', () => {
  const p = normalizePractice({
    id: 3001,
    classId: 101,
    title: '练习一',
    description: '说明',
    guidelineVersionId: 1,
    standardSource: 'reused_result',
    status: 'published',
    answerPolicy: 'after_deadline',
    deadlineAt: '2027-01-01T00:00:00.000Z',
    attemptLimit: 3,
    allowLateSubmit: true,
    passScore: 60,
    statsConfig: { bestAttemptOnly: false, weakThresholdPercent: 50 },
    createdBy: 11,
    publishedBy: 11,
    publishedAt: '2027-01-01T00:00:00.000Z',
    createdAt: '2026-12-31T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    version: 2,
    entryEnabled: true
  });
  assert.equal(p.practiceId, 3001);
  assert.equal(p.classId, 101);
  assert.equal(p.status, 'PUBLISHED');
  assert.equal(p.statusText.label, '已发布');
  assert.equal(p.standardSource, 'REUSED_RESULT');
  assert.equal(p.standardSourceText.label, '复用已裁定结果');
  assert.equal(p.answerPolicy, 'AFTER_DEADLINE');
  assert.equal(p.answerPolicyText, '截止后可见');
  assert.equal(p.attemptLimit, 3);
  assert.equal(p.allowLateSubmit, true);
  assert.equal(p.passScore, 60);
  assert.equal(p.statsConfig.bestAttemptOnly, false);
  assert.equal(p.statsConfig.weakThresholdPercent, 50);
  assert.equal(p.version, 2);
  assert.equal(p.entryEnabled, true);
  assert.equal(p.deadlineAt, '2027-01-01T00:00:00.000Z');
  assert.deepEqual(p.items, []);
  assert.deepEqual(p.standardAnswers, []);

  const aliased = normalizePractice({ practiceId: 3002, status: 'DRAFT', maxAttempts: 2, guidelineVersionNo: 'v1.2' });
  assert.equal(aliased.practiceId, 3002);
  assert.equal(aliased.attemptLimit, 2, 'maxAttempts 别名降级到 attemptLimit');
  assert.equal(aliased.entryEnabled, false);

  const empty = normalizePractice({});
  assert.equal(empty.practiceId, null);
  assert.equal(empty.status, 'DRAFT');
  assert.equal(empty.attemptLimit, null);
  assert.equal(empty.statsConfig.bestAttemptOnly, null);
  assert.equal(empty.statsConfig.weakThresholdPercent, null);
  assert.equal(normalizePractice(null).practiceId, null, 'null 入参不抛错');
});

test('normalizePropositions / normalizeRelations：类型为数值 id，缺省 relCode 合成 r{index+1}', () => {
  const props = normalizePropositions([
    { propCode: 'p1', text: '命题一', start: 0, end: 5, primaryTypeId: 1, secondaryTypeId: null },
    { text: '命题二', start: 5, end: 8, primaryTypeId: '2', secondaryTypeId: '11' }
  ]);
  assert.equal(props[0].propCode, 'p1');
  assert.equal(props[0].start, 0);
  assert.equal(props[0].end, 5);
  assert.equal(props[0].primaryTypeId, 1);
  assert.equal(props[0].secondaryTypeId, null);
  assert.equal(props[1].propCode, 'p2', '缺省 propCode 合成 p{index+1}');
  assert.equal(props[1].primaryTypeId, 2, '字符串 id 归一为数值');
  assert.equal(props[1].secondaryTypeId, 11);

  const rels = normalizeRelations([
    { typeCode: 's', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }] },
    { relCode: 'r2', typeCode: 'j', dedupKey: 'J|RELATION:r1|PROPOSITION:p3', endpoints: [{ kind: 'RELATION', ref: 'r1' }, { kind: 'PROPOSITION', ref: 'p3' }] }
  ]);
  assert.equal(rels[0].relCode, 'r1', '缺省 relCode 合成 r{index+1}');
  assert.equal(rels[0].typeCode, 'S');
  assert.equal(rels[1].typeCode, 'J');
  assert.equal(rels[1].dedupKey, 'J|RELATION:r1|PROPOSITION:p3');
  assert.equal(rels[1].endpoints[0].kind, 'RELATION');
  assert.equal(rels[1].endpoints[0].ref, 'r1', '嵌套端点用子关系 relCode');
});

test('normalizeStandardAnswers / pickStandardAnswerForItem：每题一个 LOCKED 版本，缺失返回 null', () => {
  assert.deepEqual(normalizeStandardAnswers(null), []);
  assert.deepEqual(normalizeStandardAnswers(undefined), []);
  const list = normalizeStandardAnswers([
    {
      id: 601,
      itemId: 501,
      versionNo: 2,
      source: 'teacher_new',
      status: 'locked',
      reusedFromTaskDocumentId: null,
      confirmedBy: 11,
      confirmedAt: '2027-01-01T00:00:00.000Z',
      propositions: [{ propCode: 'p1', start: 0, end: 3, text: '甲', primaryTypeId: 1, secondaryTypeId: 11 }],
      relations: [{ relCode: 'r1', typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }] }]
    }
  ]);
  assert.equal(list[0].resultSetId, 601);
  assert.equal(list[0].itemId, 501);
  assert.equal(list[0].versionNo, 2);
  assert.equal(list[0].source, 'TEACHER_NEW');
  assert.equal(list[0].sourceText.label, '教师新标');
  assert.equal(list[0].status, 'LOCKED');
  assert.equal(list[0].confirmedAt, '2027-01-01T00:00:00.000Z');
  assert.equal(list[0].propositions[0].primaryTypeId, 1);
  assert.equal(list[0].relations[0].endpoints[0].ref, 'p1');
  assert.equal(pickStandardAnswerForItem(list, 501).resultSetId, 601);
  assert.equal(pickStandardAnswerForItem(list, 999), null, '无标准答案的题目返回 null（不推断）');
});

/* ------------------------------------------------------------------ 归一化：差异/差异度/复评/提交 */

test('normalizeMachineDiff：只列差异、blocking/judged 恒 false，条目不含对错/得分字段', () => {
  const diff = normalizeMachineDiff({
    blocking: true,
    judged: true,
    summary: { proposition: { standard: 3, student: 2, matched: 2, missing: 1, extra: 0 }, relation: { standard: 2, student: 1, matched: 1, missing: 1, extra: 0 } },
    items: [
      { id: 9001, comparisonId: 4001, diffType: 'proposition_label', objectKind: 'proposition', standardCode: 'p1', studentCode: 'p1', knowledgePoint: 'GF', pattern: null, detail: '标准 GF，作答 SF', suggestion: '要素类型不一致' },
      { id: 9002, comparisonId: 4001, diffType: 'missing', objectKind: 'relation', standardCode: 'r2', studentCode: null, knowledgePoint: 'J', pattern: 's/m_confusion', detail: '标准关系 r2 未被标注', suggestion: '标准答案标出的关系未在作答中标注' }
    ],
    knowledgePoints: [{ knowledgePoint: 'GF', count: 1 }],
    alignment: { thetaMatch: 0.8, matchedPropositions: [] }
  });
  assert.equal(diff.items.length, 2);
  assert.equal(diff.blocking, false, 'blocking 恒为 false（只提示不阻断）');
  assert.equal(diff.judged, false, 'judged 恒为 false（机器不判对错）');
  assert.equal(diff.items[0].diffId, 9001);
  assert.equal(diff.items[0].diffType, 'PROPOSITION_LABEL');
  assert.equal(diff.items[0].objectKind, 'PROPOSITION');
  assert.equal(diff.items[0].kindText, '命题要素类型不一致');
  assert.equal(diff.items[0].itemKey, 'PROPOSITION:p1', '复评条目键 = objectKind:standardCode|studentCode');
  assert.equal(diff.items[0].detail, '标准 GF，作答 SF');
  assert.equal(diff.items[0].suggestion, '要素类型不一致');
  assert.equal(diff.items[1].diffType, 'MISSING');
  assert.equal(diff.items[1].kindText, '缺少关系');
  assert.equal(diff.items[1].itemKey, 'RELATION:r2');
  assert.equal(diff.items[1].pattern, 'S/M_CONFUSION');
  assert.equal(diff.items[1].patternText, 'S/M 混淆');
  assert.equal(diff.summary.proposition.missing, 1);
  assert.equal(diff.knowledgePoints.length, 1);
  assert.equal(diff.alignment.thetaMatch, 0.8);
  diff.items.forEach(it => {
    assert.equal('correct' in it, false);
    assert.equal('isCorrect' in it, false);
    assert.equal('score' in it, false);
    assert.equal(it.blocking, false);
    assert.equal(it.judged, false);
  });

  const empty = normalizeMachineDiff(null);
  assert.deepEqual(empty.items, []);
  assert.equal(empty.summary, null);
  assert.equal(empty.blocking, false);
  assert.equal(normalizeMachineDiff([{ diffType: 'EXTRA', objectKind: 'PROPOSITION', studentCode: 'p9' }]).items[0].itemKey,
    'PROPOSITION:p9', '数组入参亦支持');
});

test('normalizeGranularity：只提示不阻断，缺 relation 报告时为 null', () => {
  const g = normalizeGranularity({
    blocking: true,
    thresholdPercent: 10,
    proposition: { diffPercent: 33.33, thresholdPercent: 10, exceeded: true, hintCode: 'HINT_GRANULARITY_DIVERGENCE', blocking: true },
    relation: null
  });
  assert.equal(g.blocking, false);
  assert.equal(g.thresholdPercent, 10);
  assert.equal(g.proposition.diffPercent, 33.33);
  assert.equal(g.proposition.exceeded, true);
  assert.equal(g.proposition.hintCode, 'HINT_GRANULARITY_DIVERGENCE');
  assert.equal(g.proposition.blocking, false);
  assert.equal(g.relation, null);
  const empty = normalizeGranularity(null);
  assert.equal(empty.proposition, null);
  assert.equal(empty.thresholdPercent, 10);
  assert.equal(empty.blocking, false);
});

test('normalizeReview：grade 即人工结论，itemVerdicts 与 machineConclusion 双轨并存', () => {
  const review = normalizeReview({
    id: 5001,
    comparisonId: 4001,
    submissionId: 4001,
    practiceId: 3001,
    itemId: 501,
    studentId: 21,
    reviewerId: 11,
    score: 80,
    grade: 'partial',
    comment: '差异部分成立',
    adjustments: {
      itemVerdicts: [{ itemKey: 'PROPOSITION:p1', verdict: 'incorrect', knowledgePoint: 'GF' }],
      machineItemCount: 3,
      machineItemKeys: ['PROPOSITION:p1', 'RELATION:r2'],
      granularity: { blocking: false, thresholdPercent: 10, proposition: { diffPercent: 20, exceeded: true }, relation: null },
      blocking: false,
      judged: false
    },
    machineConclusion: {
      blocking: false,
      judged: false,
      diffCount: 3,
      summary: { proposition: { standard: 3, student: 2 } },
      knowledgePoints: [{ knowledgePoint: 'GF', count: 1 }],
      granularity: { blocking: false, thresholdPercent: 10, proposition: null, relation: null }
    },
    reviewStatus: 'REVIEWED',
    createdAt: '2027-01-02T00:00:00.000Z'
  });
  assert.equal(review.reviewId, 5001);
  assert.equal(review.verdict, 'PARTIAL');
  assert.equal(review.verdictText, '部分正确');
  assert.equal(review.score, 80);
  assert.equal(review.comment, '差异部分成立');
  assert.equal(review.itemVerdicts[0].itemKey, 'PROPOSITION:p1');
  assert.equal(review.itemVerdicts[0].verdict, 'INCORRECT');
  assert.equal(review.itemVerdicts[0].verdictText, '认定错误');
  assert.equal(review.machineItemCount, 3);
  assert.deepEqual(review.machineItemKeys, ['PROPOSITION:p1', 'RELATION:r2']);
  assert.equal(review.blocking, false);
  assert.equal(review.judged, false);
  assert.equal(review.machineConclusion.diffCount, 3);
  assert.equal(review.machineConclusion.judged, false);
  assert.equal(review.reviewStatus, 'REVIEWED');
  assert.equal(review.reviewedAt, '2027-01-02T00:00:00.000Z');
  assert.equal(normalizeReview(null), null);
});

test('normalizeSubmission：id = comparisonId，机器差异与复评双轨，缺失降级', () => {
  const submission = normalizeSubmission({
    id: 4002,
    comparisonId: 4002,
    resultSetId: 6202,
    practiceId: 3001,
    classId: 101,
    itemId: 501,
    studentId: 21,
    attemptNo: 1,
    status: 'submitted',
    resultKind: 'STUDENT_ANSWER',
    propositions: [{ propCode: 'p1', start: 0, end: 3, text: '甲', primaryTypeId: 1, secondaryTypeId: null }],
    relations: [],
    machineDiff: { blocking: false, judged: false, items: [{ id: 9001, diffType: 'EXTRA', objectKind: 'PROPOSITION', studentCode: 'p4', suggestion: '多出的命题' }] },
    granularity: { blocking: false, thresholdPercent: 10, proposition: { diffPercent: 25, exceeded: true }, relation: null },
    reviewStatus: 'REVIEWED',
    teacherScore: 80,
    teacherGrade: 'PARTIAL',
    teacherComment: '部分成立',
    reviewedAt: '2027-01-02T00:00:00.000Z',
    latestReview: { id: 5001, grade: 'PARTIAL', score: 80, comment: '部分成立', adjustments: { itemVerdicts: [] }, createdAt: '2027-01-02T00:00:00.000Z' },
    submittedAt: '2027-01-01T00:00:00.000Z',
    replayed: true
  });
  assert.equal(submission.submissionId, 4002);
  assert.equal(submission.comparisonId, 4002);
  assert.equal(submission.itemId, 501);
  assert.equal(submission.status, 'SUBMITTED');
  assert.equal(submission.statusText.label, '已提交');
  assert.equal(submission.reviewStatus, 'REVIEWED');
  assert.equal(submission.reviewStatusText.label, '已复评');
  assert.equal(submission.machineDiff.items.length, 1, '复评不覆盖机器差异（双轨）');
  assert.equal(submission.machineDiff.items[0].itemKey, 'PROPOSITION:p4');
  assert.equal(submission.machineDiff.blocking, false);
  assert.equal(submission.granularity.proposition.diffPercent, 25);
  assert.equal(submission.review.verdict, 'PARTIAL');
  assert.equal(submission.review.verdictText, '部分正确');
  assert.equal(submission.teacherScore, 80);
  assert.equal(submission.replayed, true);
  assert.equal(submission.propositions[0].primaryTypeId, 1);

  const bare = normalizeSubmission({ id: 4003 });
  assert.equal(bare.review, null, '未复评时 review 为 null');
  assert.equal(bare.machineDiff.items.length, 0);
  assert.equal(bare.granularity.blocking, false);
  assert.equal(bare.reviewStatus, '');
  assert.equal(bare.status, 'SUBMITTED');
});

/* ------------------------------------------------------------------ 归一化：统计与口径 */

test('normalizeStats：dimensions 四维 + 典型错误 + 差异度提示 + 口径回显', () => {
  const stats = normalizeStats({
    practiceId: 3001,
    classId: 101,
    guidelineVersionId: 1,
    declaredConfig: { bestAttemptOnly: true, weakThresholdPercent: 60 },
    dimensions: {
      participation: { expectedStudentCount: 30, denominatorSource: 'CLASS_ROSTER', classStudentCount: 30, submittedStudentCount: 2, submittedAttemptCount: 3, participationRate: 0.0667 },
      scoreDistribution: {
        reviewedCount: 1, unreviewedCount: 2, scoredCount: 1, unscoredCount: 0, scoreDerivedCount: 0,
        averageScore: 80, minScore: 80, maxScore: 80,
        buckets: [{ label: '80-89', min: 80, max: 89, count: 1 }]
      },
      itemAccuracy: [{ itemId: 501, seqNo: 1, itemType: 'FULL', attempts: 3, effectiveAttempts: 3, reviewedCount: 1, correctCount: 1, accuracy: 1, averageScore: 80 }],
      knowledgePoints: [{ knowledgePointId: null, knowledgePoint: 'GF', name: '规范命题', elementTypeCode: null, attempts: 1, diffCount: 2, inaccurateCount: 1, accuracy: 0, level: 'WEAK' }]
    },
    typicalErrors: [{ pattern: 'S/M_CONFUSION', count: 2, diffTypes: { RELATION_TYPE: 2 }, knowledgePoints: { S: 2 }, suggestions: ['关系类型不一致'] }],
    granularityHints: {
      blocking: true, thresholdPercent: 10, submittedCount: 3, exceededCount: 1, averageDiffPercent: 22.5,
      comparisons: [{ comparisonId: 4001, studentId: 21, itemId: 501, diffPercent: 40, exceeded: true, hintCode: 'HINT_GRANULARITY_DIVERGENCE' }]
    },
    generatedAt: '2027-01-03T00:00:00.000Z'
  });
  assert.equal(stats.practiceId, 3001);
  assert.equal(stats.classId, 101);
  assert.equal(stats.declaredConfig.bestAttemptOnly, true);
  assert.equal(stats.declaredConfig.weakThresholdPercent, 60);
  assert.equal(stats.dimensions.participation.denominatorSource, 'CLASS_ROSTER');
  assert.equal(stats.dimensions.participation.participationRate, 0.0667);
  assert.equal(stats.dimensions.scoreDistribution.buckets[0].label, '80-89');
  assert.equal(stats.dimensions.itemAccuracy[0].correctCount, 1);
  assert.equal(stats.dimensions.itemAccuracy[0].itemTypeText, '整题作答（命题+关系）');
  assert.equal(stats.dimensions.knowledgePoints[0].level, 'WEAK');
  assert.equal(stats.typicalErrors[0].pattern, 'S/M_CONFUSION');
  assert.equal(stats.typicalErrors[0].patternText, 'S/M 混淆');
  assert.equal(stats.typicalErrors[0].count, 2);
  assert.equal(stats.granularityHints.blocking, false, 'blocking 恒为 false');
  assert.equal(stats.granularityHints.exceededCount, 1);
  assert.equal(stats.granularityHints.averageDiffPercent, 22.5);
  assert.equal(stats.granularityHints.comparisons[0].exceeded, true);
  assert.equal(stats.generatedAt, '2027-01-03T00:00:00.000Z');

  const empty = normalizeStats(null);
  assert.equal(empty.practiceId, null);
  assert.equal(empty.declaredConfig.bestAttemptOnly, null);
  assert.deepEqual(empty.dimensions.scoreDistribution.buckets, []);
  assert.deepEqual(empty.dimensions.knowledgePoints, []);
  assert.equal(empty.dimensions.participation.participationRate, null);
  assert.equal(empty.granularityHints.blocking, false);
});

test('statsCaliberLines：口径回显（declaredConfig/denominatorSource/差异度提示）+ 缺失降级', () => {
  const lines = statsCaliberLines({
    declaredConfig: { bestAttemptOnly: false, weakThresholdPercent: 55 },
    dimensions: { participation: { denominatorSource: 'CLASS_ROSTER', classStudentCount: 30 } },
    granularityHints: { thresholdPercent: 10, submittedCount: 4, exceededCount: 1, averageDiffPercent: 12.5 }
  });
  assert.ok(lines.some(line => /重做取最优（bestAttemptOnly）：否/.test(line)));
  assert.ok(lines.some(line => /weakThresholdPercent）：55%/.test(line)));
  assert.ok(lines.some(line => /CLASS_ROSTER（班级名册 30 人）/.test(line)));
  assert.ok(lines.some(line => /阈值 10%，4 份提交中 1 份超出，平均差异度 12.5%/.test(line)));
  assert.match(lines[lines.length - 1], /不判对错|BR-77/);

  const missing = statsCaliberLines({});
  assert.match(missing[0], /统计口径未声明/);
  assert.match(missing[missing.length - 1], /不判对错/);
});

/* ------------------------------------------------------------------ 指南要素类型目录 */

test('buildElementTypeOptions / typeLabelOf：命题类型为数值 id，缺失降级为 #id', () => {
  const options = buildElementTypeOptions({
    elementTypes: [
      { id: 1, code: 'GF', name: '规范命题', level: 'primary', annotationEnabled: true },
      { id: 2, code: 'SF', name: '事实命题', level: 'primary', annotationEnabled: 1 },
      { id: 3, code: 'OLD', name: '停用类型', level: 'primary', annotationEnabled: false },
      { id: 11, code: 'SM-C', name: '支持（结论型）', level: 'secondary', annotationEnabled: true },
      { id: 21, code: 'NP', name: '非命题', level: 'non_proposition', annotationEnabled: true }
    ]
  });
  assert.deepEqual(options.primary.map(t => t.id), [1, 2], '仅可标注一级类型');
  assert.deepEqual(options.secondary.map(t => t.id), [11]);
  assert.equal(options.byId[3].code, 'OLD', '停用类型仍可解析展示码');
  assert.equal(typeLabelOf(1, options.byId), 'GF 规范命题');
  assert.equal(typeLabelOf(999, options.byId), '#999', '未命中降级为 #id');
  assert.equal(typeLabelOf(null, options.byId), '—');
  const empty = buildElementTypeOptions(null);
  assert.deepEqual(empty.primary, []);
  assert.deepEqual(empty.secondary, []);
});

/* ------------------------------------------------------------------ 草稿：预检与载荷 */

test('createAnswerDraft / addDraft*：生成空草稿并顺序编号（类型为 id）', () => {
  const draft = createAnswerDraft();
  assert.deepEqual(draft, { propositions: [], relations: [], declareNoRelation: false, noRelationReason: '' });
  const p1 = addDraftProposition(draft, { text: '甲', start: 0, end: 1, primaryTypeId: 1 });
  const p2 = addDraftProposition(draft);
  assert.equal(p1.propCode, 'p1');
  assert.equal(p1.primaryTypeId, 1);
  assert.equal(p2.propCode, 'p2');
  assert.equal(p2.start, '');
  assert.equal(p2.primaryTypeId, '');
  const r1 = addDraftRelation(draft, { typeCode: 's' });
  assert.equal(r1.relCode, 'r1');
  assert.equal(r1.typeCode, 'S');
  assert.equal(r1.endpoints.length, 2, '默认 2 个端点');
  const r2 = addDraftRelation(draft, { typeCode: 'J', endpoints: [{ kind: 'RELATION', ref: 'r1' }, { kind: 'PROPOSITION', ref: 'p1' }] });
  assert.equal(r2.relCode, 'r2');
  assert.equal(r2.endpoints[0].kind, 'RELATION');
});

test('validateAnswerDraft：至少 1 条命题（空答案阻断，UC-17 5a）', () => {
  const issues = validateAnswerDraft(createAnswerDraft());
  assert.ok(issues.some(msg => /至少需要 1 条命题/.test(msg)));
  assert.equal(validateAnswerDraft(null).length >= 1, true, 'null 入参不抛错');
});

test('validateAnswerDraft：区间非法/重叠（BR-70）、越界与原句校验（BR-75）', () => {
  const sourceText = 'abcdefghij';
  const ok = createAnswerDraft();
  addDraftProposition(ok, { text: 'abc', start: 0, end: 3, primaryTypeId: 1 });
  ok.declareNoRelation = true;
  ok.noRelationReason = '本题裁判理由中不存在可标注的论证关系';
  assert.deepEqual(validateAnswerDraft(ok, { sourceText }), []);

  // 重叠须被拦（端点相接不算重叠）
  const overlap = createAnswerDraft();
  addDraftProposition(overlap, { text: 'abc', start: 0, end: 3, primaryTypeId: 1 });
  addDraftProposition(overlap, { text: 'cd', start: 2, end: 4, primaryTypeId: 1 });
  overlap.declareNoRelation = true;
  overlap.noRelationReason = '本题裁判理由中不存在可标注的论证关系';
  const overlapIssues = validateAnswerDraft(overlap, { sourceText });
  assert.ok(overlapIssues.some(msg => /区间重叠/.test(msg)));
  assert.ok(overlapIssues.some(msg => /p1/.test(msg) && /p2/.test(msg)));

  const adjacent = createAnswerDraft();
  addDraftProposition(adjacent, { text: 'abc', start: 0, end: 3, primaryTypeId: 1 });
  addDraftProposition(adjacent, { text: 'de', start: 3, end: 5, primaryTypeId: 1 });
  adjacent.declareNoRelation = true;
  adjacent.noRelationReason = '本题裁判理由中不存在可标注的论证关系';
  assert.deepEqual(validateAnswerDraft(adjacent, { sourceText }), [], '端点相接不算重叠');

  // 区间非法 / 越界 / 原句不一致 / 缺类型
  const bad = createAnswerDraft();
  addDraftProposition(bad, { text: 'a', start: 5, end: 5, primaryTypeId: 1 });
  addDraftProposition(bad, { text: 'a', start: 'x', end: 3, primaryTypeId: 1 });
  addDraftProposition(bad, { text: 'abcdefghijk', start: 0, end: 11, primaryTypeId: 1 });
  bad.declareNoRelation = true;
  bad.noRelationReason = '本题裁判理由中不存在可标注的论证关系';
  const badIssues = validateAnswerDraft(bad, { sourceText });
  assert.ok(badIssues.some(msg => /p1/.test(msg) && /非法/.test(msg)));
  assert.ok(badIssues.some(msg => /p2/.test(msg) && /须为数字/.test(msg)));
  assert.ok(badIssues.some(msg => /p3/.test(msg) && /非法/.test(msg)));

  const notVerbatim = createAnswerDraft();
  addDraftProposition(notVerbatim, { text: '改写后的命题', start: 0, end: 3, primaryTypeId: 1 });
  notVerbatim.declareNoRelation = true;
  notVerbatim.noRelationReason = '本题裁判理由中不存在可标注的论证关系';
  assert.ok(validateAnswerDraft(notVerbatim, { sourceText }).some(msg => /与原文切片不一致/.test(msg)));

  const missingType = createAnswerDraft();
  addDraftProposition(missingType, { text: 'abc', start: 0, end: 3 });
  missingType.declareNoRelation = true;
  missingType.noRelationReason = '本题裁判理由中不存在可标注的论证关系';
  assert.ok(validateAnswerDraft(missingType, { sourceText }).some(msg => /请选择一级要素类型/.test(msg)));
});

test('validateAnswerDraft：关系类型/端点/重复与空关系声明二选一（BR-56）', () => {
  const sourceText = 'abcdefghij';
  const draft = createAnswerDraft();
  addDraftProposition(draft, { text: 'ab', start: 0, end: 2, primaryTypeId: 1 });
  addDraftProposition(draft, { text: 'cd', start: 2, end: 4, primaryTypeId: 1 });
  addDraftRelation(draft, { typeCode: 'X', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }] });
  addDraftRelation(draft, { typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }] });
  addDraftRelation(draft, { typeCode: 'J', endpoints: [{ kind: 'RELATION', ref: 'r1' }, { kind: 'PROPOSITION', ref: 'p9' }] });
  addDraftRelation(draft, { typeCode: 'M', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p1' }] });
  const issues = validateAnswerDraft(draft, { sourceText });
  assert.ok(issues.some(msg => /r1/.test(msg) && /不在 S\/A\/M\/J\/I/.test(msg)));
  assert.ok(issues.some(msg => /r2/.test(msg) && /至少需要 2 个端点/.test(msg)));
  assert.ok(issues.some(msg => /r3/.test(msg) && /端点引用 p9 不存在/.test(msg)));
  assert.ok(issues.some(msg => /r4/.test(msg) && /端点重复/.test(msg)));

  // 嵌套端点引用子关系 relCode 合法
  const nested = createAnswerDraft();
  addDraftProposition(nested, { text: 'ab', start: 0, end: 2, primaryTypeId: 1 });
  addDraftProposition(nested, { text: 'cd', start: 2, end: 4, primaryTypeId: 1 });
  addDraftRelation(nested, { typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }] });
  addDraftRelation(nested, { typeCode: 'J', endpoints: [{ kind: 'RELATION', ref: 'r1' }, { kind: 'PROPOSITION', ref: 'p2' }] });
  assert.deepEqual(validateAnswerDraft(nested, { sourceText }), []);

  // 无关系未声明 → 拦截；声明但理由过短 → 拦截；声明且填关系 → 二选一
  const noDecl = createAnswerDraft();
  addDraftProposition(noDecl, { text: 'ab', start: 0, end: 2, primaryTypeId: 1 });
  assert.ok(validateAnswerDraft(noDecl, { sourceText })
    .some(msg => /须勾选“无关系声明”/.test(msg)));

  const shortReason = createAnswerDraft();
  addDraftProposition(shortReason, { text: 'ab', start: 0, end: 2, primaryTypeId: 1 });
  shortReason.declareNoRelation = true;
  shortReason.noRelationReason = '  太短  ';
  assert.ok(validateAnswerDraft(shortReason, { sourceText }).some(msg => /至少 10 字/.test(msg)));

  const both = createAnswerDraft();
  addDraftProposition(both, { text: 'ab', start: 0, end: 2, primaryTypeId: 1 });
  addDraftRelation(both, { typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p1' }] });
  both.declareNoRelation = true;
  both.noRelationReason = '本题裁判理由中不存在可标注的论证关系';
  assert.ok(validateAnswerDraft(both, { sourceText }).some(msg => /二选一/.test(msg)));
});

test('buildSubmissionPayload：冻结入参（类型 id / 不发送 text / itemId 可选 / 理由去空白）', () => {
  const draft = createAnswerDraft();
  addDraftProposition(draft, { text: ' 命题甲 ', start: '0', end: '3', primaryTypeId: '1', secondaryTypeId: '11' });
  addDraftProposition(draft, { text: '命题乙', start: 3, end: 6, primaryTypeId: 2, secondaryTypeId: '' });
  addDraftRelation(draft, { typeCode: 's', endpoints: [{ kind: 'PROPOSITION', ref: ' p1 ' }, { kind: 'PROPOSITION', ref: 'p2' }] });
  draft.declareNoRelation = false;
  draft.noRelationReason = '不应发送';

  const payload = buildSubmissionPayload(draft, { itemId: 501, timeSpentSeconds: 120 });
  assert.equal(payload.itemId, 501);
  assert.equal(payload.timeSpentSeconds, 120);
  assert.deepEqual(payload.propositions[0], { propCode: 'p1', start: 0, end: 3, primaryTypeId: 1, secondaryTypeId: 11 });
  assert.equal('text' in payload.propositions[0], false, 'text 由服务端按临时副本切片回填（不发送）');
  assert.deepEqual(payload.propositions[1], { propCode: 'p2', start: 3, end: 6, primaryTypeId: 2 });
  assert.equal('secondaryTypeId' in payload.propositions[1], false, '空二级类型不发送');
  assert.deepEqual(payload.relations[0], {
    relCode: 'r1',
    typeCode: 'S',
    endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }]
  });
  assert.equal(payload.declareNoRelation, false);
  assert.equal('noRelationReason' in payload, false, '非空关系声明时不发送理由');

  const noItem = buildSubmissionPayload(draft);
  assert.equal('itemId' in noItem, false, '未指定题目时不发送 itemId（单题练习可缺省）');
  assert.equal('timeSpentSeconds' in noItem, false);

  const noRel = createAnswerDraft();
  noRel.declareNoRelation = true;
  noRel.noRelationReason = '  理由理由理由理由理由  ';
  const noRelPayload = buildSubmissionPayload(noRel);
  assert.equal(noRelPayload.noRelationReason, '理由理由理由理由理由');
  assert.equal(noRelPayload.propositions.length, 0);
});

test('buildAnswerVersionPayload：TEACHER_NEW 走 items[]，REUSED_RESULT 带 uniqueRelationSetId', () => {
  const draft = createAnswerDraft();
  addDraftProposition(draft, { text: 'ab', start: 0, end: 2, primaryTypeId: 1 });
  draft.declareNoRelation = true;
  draft.noRelationReason = '本题裁判理由中不存在可标注的论证关系';

  const teacherNew = buildAnswerVersionPayload({
    source: 'teacher_new',
    items: [{ itemId: 501, draft }]
  });
  assert.equal(teacherNew.source, 'TEACHER_NEW');
  assert.equal(teacherNew.items.length, 1);
  assert.equal(teacherNew.items[0].itemId, 501);
  assert.equal(teacherNew.items[0].propositions[0].primaryTypeId, 1);
  assert.equal(teacherNew.items[0].declareNoRelation, true);
  assert.equal(teacherNew.items[0].noRelationReason, '本题裁判理由中不存在可标注的论证关系');
  assert.equal('uniqueRelationSetId' in teacherNew, false, 'TEACHER_NEW 不带复用来源');

  const reused = buildAnswerVersionPayload({ source: 'REUSED_RESULT', uniqueRelationSetId: '701', items: [] });
  assert.equal(reused.source, 'REUSED_RESULT');
  assert.equal(reused.uniqueRelationSetId, 701);
  assert.equal('items' in reused, false, 'REUSED_RESULT 由服务端按唯一关系集回填，不发送 items');

  const defaulted = buildAnswerVersionPayload({});
  assert.equal(defaulted.source, 'TEACHER_NEW', '来源缺省 TEACHER_NEW');
  assert.deepEqual(defaulted.items, []);
});

test('buildReviewPayload：冻结载荷 {verdict, score?, comment?, itemVerdicts}（对象/数组皆可）', () => {
  const payload = buildReviewPayload({
    verdict: 'partial',
    score: '80',
    comment: ' 部分成立 ',
    itemVerdicts: {
      'PROPOSITION:p1': { verdict: 'incorrect', knowledgePoint: 'GF' },
      'RELATION:r2': { verdict: '' },
      'PROPOSITION:p4': { verdict: 'correct' }
    }
  });
  assert.equal(payload.verdict, 'PARTIAL');
  assert.equal(payload.score, 80);
  assert.equal(payload.comment, '部分成立');
  assert.deepEqual(payload.itemVerdicts, [
    { itemKey: 'PROPOSITION:p1', verdict: 'INCORRECT', knowledgePoint: 'GF' },
    { itemKey: 'PROPOSITION:p4', verdict: 'CORRECT' }
  ]);

  const fromArray = buildReviewPayload({
    verdict: 'INCORRECT',
    itemVerdicts: [
      { itemKey: 'PROPOSITION:p1', verdict: 'correct' },
      { itemKey: '', verdict: 'CORRECT' },
      { itemKey: 'RELATION:r1', verdict: 'NOPE' }
    ]
  });
  assert.deepEqual(fromArray, {
    verdict: 'INCORRECT',
    itemVerdicts: [{ itemKey: 'PROPOSITION:p1', verdict: 'CORRECT' }, { itemKey: 'RELATION:r1', verdict: 'NOPE' }]
  });

  const bare = buildReviewPayload({ verdict: 'CORRECT' });
  assert.deepEqual(bare, { verdict: 'CORRECT' });
  assert.equal('itemVerdicts' in bare, false, '无条目结论时不发送 itemVerdicts');
  assert.equal('score' in bare, false);
});

/* ------------------------------------------------------------------ UTF-16 选区换算 */

test('selectionToProposition：UTF-16 码元闭开区间 [start,end)，代理对与越界处理', () => {
  const text = 'a😀b';
  assert.equal(text.length, 4, 'UTF-16 码元数（emoji 占 2）');
  assert.deepEqual(selectionToProposition(text, 1, 3), { text: '😀', start: 1, end: 3 });
  // 边界落在代理对中间：slice 严格相等不成立，但区间本身仍是合法码元区间 → 返回切片结果不猜测
  assert.deepEqual(selectionToProposition(text, 1, 2), { text: '\ud83d', start: 1, end: 2 });
  // 空区间、越界、非数字 → null
  assert.equal(selectionToProposition(text, 2, 2), null);
  assert.equal(selectionToProposition(text, 3, 2), null);
  assert.equal(selectionToProposition(text, -1, 2), null);
  assert.equal(selectionToProposition(text, 0, 5), null);
  assert.equal(selectionToProposition(text, 'x', 2), null);
  assert.equal(selectionToProposition(null, 0, 1), null);
});
