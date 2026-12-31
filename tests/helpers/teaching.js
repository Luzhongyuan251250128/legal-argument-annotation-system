'use strict';

/**
 * tests/helpers/teaching.js —— P4 教学 E2E 共用夹具（题目临时副本、标准答案、HTTP 流程辅助）
 * （qa-verify 所有；只走 HTTP 调用 + SQL 断言，不 require server 模块）
 *
 * 依据：docs/specs/backend-modules.md §2.2(g)（14 端点冻结契约）、database/README.md §13（教学底座）、
 *      docs/specs/qa-verify.md §2.4（HTTP + DB 双断言、用例独立）。
 *
 * 字符索引口径：UTF-16 码元闭开区间 [start, end)（D-11）；本文件的 `seg()` 用 `indexOf + length`
 * 计算区间（BMP 中文 1 码元/字），并在运行时断言 `TEXT.slice(start, end) === 子串`，不手数偏移。
 */

const ids = require('../fixtures/ids');

/** 教学练习临时副本原文（5 个互不重叠的语义段，段间以「。」分隔）。 */
const TEXT =
  '甲公司与乙公司签订了买卖合同。乙公司没有按期支付货款。甲公司因此向法院起诉。' +
  '法院认为乙公司应当承担违约责任。据此，法院支持甲公司的诉讼请求。';

const SEG_K1 = '甲公司与乙公司签订了买卖合同';
const SEG_K2 = '乙公司没有按期支付货款';
const SEG_K3 = '甲公司因此向法院起诉';
const SEG_K4 = '法院认为乙公司应当承担违约责任';
const SEG_K5 = '据此，法院支持甲公司的诉讼请求';

/** 取子串在 TEXT 中的 UTF-16 [start, end) 区间。 */
function seg(substring) {
  const start = TEXT.indexOf(substring);
  if (start < 0) throw new Error(`teaching helper：子串不在 TEXT 内：${substring}`);
  const end = start + substring.length;
  if (TEXT.slice(start, end) !== substring) {
    throw new Error(`teaching helper：区间 [${start},${end}) 与子串不一致（UTF-16 口径）`);
  }
  return { start, end, text: substring };
}

const S1 = seg(SEG_K1);
const S2 = seg(SEG_K2);
const S3 = seg(SEG_K3);
const S4 = seg(SEG_K4);
const S5 = seg(SEG_K5);

const GF = ids.TEACHING.ELEMENT_TYPE.GF; // 1
const GM = ids.TEACHING.ELEMENT_TYPE.GM; // 2
const SM = ids.TEACHING.ELEMENT_TYPE.SM; // 3
const SF = ids.TEACHING.ELEMENT_TYPE.SF; // 7
const SEC_GM_L = ids.TEACHING.SECONDARY_ELEMENT_TYPE.GM_L; // 8
const SEC_SM_C = ids.TEACHING.SECONDARY_ELEMENT_TYPE.SM_C; // 12
const NON_ANNOTATABLE_IS = 5; // 争议焦点（non_proposition / annotation_enabled=0）

/** 题目临时副本（单题，含区间/知识点/难度/题分/建议用时）。 */
function itemInput(overrides) {
  return {
    sourceText: TEXT,
    itemType: 'FULL',
    rangeStart: S1.start,
    rangeEnd: S4.end,
    difficulty: 'MEDIUM',
    score: 10,
    suggestedSeconds: 300,
    knowledgePointCodes: ['KP-GF', 'KP-GM'],
    ...(overrides || {}),
  };
}

/** 未来截止时间（ISO 8601；每次调用现算，避免写死时钟）。 */
function futureDeadline(minutes) {
  return new Date(Date.now() + (minutes || 60) * 60 * 1000).toISOString();
}

/** 练习创建入参（教师 #21 → class1 默认）。 */
function practiceBody(overrides) {
  return {
    classId: ids.TEACHING.CLASS_A_ID,
    title: '买卖合同论证练习（UC-16/17/18）',
    description: 'P4 教学 E2E 练习：命题标注 + 关系标注 + 机器差异 + 教师复评 + 学情统计',
    deadlineAt: futureDeadline(120),
    maxAttempts: 3,
    answerPolicy: 'AFTER_SUBMIT',
    passScore: 60,
    statsConfig: { bestAttemptOnly: true, weakThresholdPercent: 60 },
    items: [itemInput()],
    ...(overrides || {}),
  };
}

/** 标准答案命题（4 条；p1/p2 GF、p3 GM + GM-L、p4 SM + SM-C）。 */
function standardPropositions() {
  return [
    { propCode: 'p1', start: S1.start, end: S1.end, primaryTypeId: GF },
    { propCode: 'p2', start: S2.start, end: S2.end, primaryTypeId: GF },
    { propCode: 'p3', start: S3.start, end: S3.end, primaryTypeId: GM, secondaryTypeId: SEC_GM_L },
    { propCode: 'p4', start: S4.start, end: S4.end, primaryTypeId: SM, secondaryTypeId: SEC_SM_C },
  ];
}

/**
 * 标准答案关系（3 条 / 7 端点 / 1 嵌套）：
 *   r1 = S(p1, p2)（有序）
 *   r2 = J(p3, p4, r1)（含嵌套子关系 r1）
 *   r3 = M(p1, p4)（无序；S/M 混淆比对基准）
 */
function standardRelations() {
  return [
    {
      relCode: 'r1',
      typeCode: 'S',
      endpoints: [
        { kind: 'PROPOSITION', ref: 'p1' },
        { kind: 'PROPOSITION', ref: 'p2' },
      ],
    },
    {
      relCode: 'r2',
      typeCode: 'J',
      endpoints: [
        { kind: 'PROPOSITION', ref: 'p3' },
        { kind: 'PROPOSITION', ref: 'p4' },
        { kind: 'RELATION', ref: 'r1' },
      ],
    },
    {
      relCode: 'r3',
      typeCode: 'M',
      endpoints: [
        { kind: 'PROPOSITION', ref: 'p1' },
        { kind: 'PROPOSITION', ref: 'p4' },
      ],
    },
  ];
}

/** 标准答案载荷（`POST …/answer-versions`，TEACHER_NEW）。 */
function standardAnswerBody(itemId, overrides) {
  const body = {
    source: 'TEACHER_NEW',
    items: [{ itemId, propositions: standardPropositions(), relations: standardRelations() }],
  };
  return { ...body, ...(overrides || {}) };
}

/** 与标准答案完全一致的作答（命题 p1–p4 + 关系 r1/r2/r3）。 */
function studentExactAnswer(itemId) {
  return {
    itemId,
    propositions: standardPropositions(),
    relations: standardRelations(),
  };
}

/**
 * 学生作答：#8 差异样例（覆盖 6 类可达 diff）：
 *   - PROPOSITION_BOUNDARY：q1 与 p1 对齐但区间偏移（IoU=12/14≈0.857 ≥ 0.5）
 *   - PROPOSITION_LABEL：q2 与 p2 区间一致但一级类型由 GF → GM
 *   - EXTRA：q3 标在标准未标注的第 5 段
 *   - MISSING：标准 p3/p4 未标注；标准关系 r2/r3 未标注
 *   - RELATION_DIRECTION：r1 = S(q2, q1)（端点顺序颠倒）
 *   - 额外关系 EXTRA：M(q1, q3)
 */
function studentDiffAnswer(itemId) {
  return {
    itemId,
    propositions: [
      { propCode: 'q1', start: S1.start + 1, end: S1.end + 1, primaryTypeId: GF },
      { propCode: 'q2', start: S2.start, end: S2.end, primaryTypeId: GM },
      { propCode: 'q3', start: S5.start, end: S5.end, primaryTypeId: SF },
    ],
    relations: [
      {
        relCode: 'r1',
        typeCode: 'S',
        endpoints: [
          { kind: 'PROPOSITION', ref: 'q2' },
          { kind: 'PROPOSITION', ref: 'q1' },
        ],
      },
      {
        relCode: 'r3',
        typeCode: 'M',
        endpoints: [
          { kind: 'PROPOSITION', ref: 'q1' },
          { kind: 'PROPOSITION', ref: 'q3' },
        ],
      },
    ],
  };
}

/**
 * 学生作答：#11 S/M 混淆样例（RELATION_TYPE + pattern `S/M_CONFUSION`）：
 *   命题与标准答案一致；关系 r1/r2 一致，但 r3 由 M(p1,p4) 写成 S(p1,p4)。
 */
function studentSmConfusionAnswer(itemId) {
  return {
    itemId,
    propositions: standardPropositions(),
    relations: [
      {
        relCode: 'r1',
        typeCode: 'S',
        endpoints: [
          { kind: 'PROPOSITION', ref: 'p1' },
          { kind: 'PROPOSITION', ref: 'p2' },
        ],
      },
      {
        relCode: 'r2',
        typeCode: 'J',
        endpoints: [
          { kind: 'PROPOSITION', ref: 'p3' },
          { kind: 'PROPOSITION', ref: 'p4' },
          { kind: 'RELATION', ref: 'r1' },
        ],
      },
      {
        relCode: 'r3',
        typeCode: 'S',
        endpoints: [
          { kind: 'PROPOSITION', ref: 'p1' },
          { kind: 'PROPOSITION', ref: 'p4' },
        ],
      },
    ],
  };
}

/**
 * 学生作答：#12 关系嵌套探针（标准 r2 = J(p3,p4,r1) 嵌套子关系；作答把第三端点换成命题）。
 * 当前实现（machineDiff relationEndpointMultisetKey 含 kind）下该形态落入 EXTRA/MISSING，
 * 不产出 `RELATION_NESTING`（见 tests/GAPS.md GAP-027）。
 */
function studentNestingProbeAnswer(itemId) {
  return {
    itemId,
    propositions: [
      ...standardPropositions(),
      { propCode: 'p5', start: S5.start, end: S5.end, primaryTypeId: GF },
    ],
    relations: [
      {
        relCode: 'r1',
        typeCode: 'S',
        endpoints: [
          { kind: 'PROPOSITION', ref: 'p1' },
          { kind: 'PROPOSITION', ref: 'p2' },
        ],
      },
      {
        relCode: 'r2',
        typeCode: 'J',
        endpoints: [
          { kind: 'PROPOSITION', ref: 'p3' },
          { kind: 'PROPOSITION', ref: 'p4' },
          { kind: 'PROPOSITION', ref: 'p5' },
        ],
      },
      {
        relCode: 'r3',
        typeCode: 'M',
        endpoints: [
          { kind: 'PROPOSITION', ref: 'p1' },
          { kind: 'PROPOSITION', ref: 'p4' },
        ],
      },
    ],
  };
}

/* ------------------------------ HTTP 流程辅助 ------------------------------ */

/** 建练习草稿（教师端点；返回 `{res, data}`，断言由调用方做）。 */
async function createPractice(h, token, overrides) {
  const res = await h.request({
    method: 'POST',
    path: '/teaching/practices',
    token,
    body: practiceBody(overrides),
  });
  return { res, data: res.body && res.body.data };
}

/** 确认标准答案版本（TEACHER_NEW；返回 `{res, data}`）。 */
async function confirmStandardAnswer(h, token, practiceId, itemId, overrides) {
  const res = await h.request({
    method: 'POST',
    path: `/teaching/practices/${practiceId}/answer-versions`,
    token,
    body: standardAnswerBody(itemId, overrides),
  });
  return { res, data: res.body && res.body.data };
}

/** 发布（`Idempotency-Key` 头；返回 `{res, data}`）。 */
async function publishPractice(h, token, practiceId, key) {
  const headers = key === undefined || key === null ? {} : { 'Idempotency-Key': key };
  const res = await h.request({
    method: 'POST',
    path: `/teaching/practices/${practiceId}/publish`,
    token,
    headers,
    body: {},
  });
  return { res, data: res.body && res.body.data };
}

/** 学生作答提交（返回 `{res, data}`）。 */
async function submitAnswer(h, token, practiceId, body) {
  const res = await h.request({
    method: 'POST',
    path: `/teaching/practices/${practiceId}/submissions`,
    token,
    body,
  });
  return { res, data: res.body && res.body.data };
}

/** 教师复评（返回 `{res, data}`）。 */
async function reviewSubmission(h, token, submissionId, body) {
  const res = await h.request({
    method: 'POST',
    path: `/teaching/submissions/${submissionId}/reviews`,
    token,
    body,
  });
  return { res, data: res.body && res.body.data };
}

/**
 * 一键建好「已发布 + 标准答案（TEACHER_NEW）」的练习（每步断言 200，失败即抛错并带 body）。
 * @returns {Promise<{practiceId:number, itemId:number, created:object, answer:object, published:object}>}
 */
async function setupPublishedPractice(h, token, overrides, publishKey) {
  const created = await createPractice(h, token, overrides);
  h.A.assertOkEnvelope(created.res);
  const practiceId = created.data.id;
  const itemId = created.data.items[0].id;

  const answer = await confirmStandardAnswer(h, token, practiceId, itemId);
  h.A.assertOkEnvelope(answer.res);

  const published = await publishPractice(h, token, practiceId, publishKey || 'PUB-KEY-1');
  h.A.assertOkEnvelope(published.res);

  return { practiceId, itemId, created: created.data, answer: answer.data, published: published.data };
}

/** 生产业务表（结果/任务类）——教学流程须保持 0 行 / 不变；不含 audit_logs 与 idempotency_records。 */
const PRODUCTION_BUSINESS_TABLES = Object.freeze([
  'documents',
  'tasks',
  'task_documents',
  'task_document_members',
  'annotation_versions',
  'propositions',
  'relations',
  'relation_endpoints',
  'unique_proposition_sets',
  'unique_propositions',
  'proposition_mappings',
  'unique_relation_sets',
  'unique_relations',
  'unique_relation_endpoints',
  'adjudications',
  'adjudication_items',
  'expert_referrals',
  'export_snapshots',
  'exports',
  'diagram_layouts',
]);

/** 读取生产业务表行数快照。 */
async function productionTableCounts(h) {
  const out = {};
  for (const table of PRODUCTION_BUSINESS_TABLES) {
    out[table] = await h.count(table);
  }
  return out;
}

module.exports = {
  TEXT,
  SEGMENTS: Object.freeze({ S1, S2, S3, S4, S5 }),
  S1,
  S2,
  S3,
  S4,
  S5,
  ELEMENT_TYPE: Object.freeze({ GF, GM, SM, SF, NON_ANNOTATABLE_IS }),
  SECONDARY_ELEMENT_TYPE: Object.freeze({ SEC_GM_L, SEC_SM_C }),
  seg,
  itemInput,
  futureDeadline,
  practiceBody,
  standardPropositions,
  standardRelations,
  standardAnswerBody,
  studentExactAnswer,
  studentDiffAnswer,
  studentSmConfusionAnswer,
  studentNestingProbeAnswer,
  createPractice,
  confirmStandardAnswer,
  publishPractice,
  submitAnswer,
  reviewSubmission,
  setupPublishedPractice,
  PRODUCTION_BUSINESS_TABLES,
  productionTableCounts,
};
