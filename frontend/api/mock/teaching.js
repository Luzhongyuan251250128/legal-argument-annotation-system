/**
 * mock：教学系统（P4 T18；F6；**契约与 `server/modules/teaching/api/index.js` 冻结的 14 端点同形**）
 *
 * 覆盖（均 `/teaching/…`，与 `api/teaching.js` 一致）：
 * `GET /teaching/classes`、`GET/POST /teaching/practices`、`GET /teaching/practices/:practiceId`、
 * `POST /teaching/practices/:practiceId/answer-versions`、`POST …/publish`（`Idempotency-Key` 必填）、
 * `POST …/unpublish`、`POST …/archive`、`POST/GET …/submissions`、
 * `POST /teaching/submissions/:submissionId/reviews`、`GET …/stats`、
 * `GET …/stats/export?format=CSV|PDF`、`POST …/targeted-practices`。
 *
 * 旧 `GET/POST /teaching/practice`（单数路径）后端已下线为 404，本 mock **不覆盖**。
 *
 * 语义口径（与真实后端一致）：
 * - **机器只列差异不判对错**（`machineDiff` 只有 `diffType/objectKind/suggestion/detail/pattern`，
 *   `blocking`/`judged` 恒 `false`）；差异度 `granularity` 只提示；
 * - 教师复评（`verdict`/`score`/`comment`/`itemVerdicts`）与机器差异双轨并存（BR-79）；
 * - 命题类型用**数值 id**（`primaryTypeId`/`secondaryTypeId`，须属所绑指南版本可标注类型）；
 * - 学生作答**一次一道题**（多题须带 `itemId`），幂等按「同题 + 同学生 + 规范化内容哈希」；
 * - 仅在 `?mock=1` / `localStorage.laas_mock=1` 时生效，**不作后端验收证据**；
 * - 内存态（模块级）便于 `?mock=1` 演示“组卷→标准答案版本→发布→作答→差异→复评→统计→针对性练习”闭环；
 *   `resetTeachingMockState()` 复位（单测用）。
 */

import { ok, fail, reply, route, issue, trimmed, nowIso, requireIdempotencyKey } from './helpers.js';

/** 教学角色（与生产四角色隔离，D-11/D-12） */
export const TEACHING_ROLES = ['teacher', 'student'];

/** mock 演示用班级人数（参与率分母 `CLASS_ROSTER`） */
export const MOCK_CLASS_SIZE = 30;

/** mock 指南要素类型（数值 id；primary 1–3 / secondary 11–12，对应 `GET /guides/:versionId`） */
export const MOCK_ELEMENT_TYPES = {
  primary: [
    { id: 1, code: 'GF', name: '规范命题' },
    { id: 2, code: 'SF', name: '事实命题' },
    { id: 3, code: 'CL', name: '结论' }
  ],
  secondary: [
    { id: 11, code: 'SM-C', name: '支持（结论型）' },
    { id: 12, code: 'SM-A', name: '支持（论据型）' }
  ]
};

const PRIMARY_IDS = MOCK_ELEMENT_TYPES.primary.map(t => t.id);
const SECONDARY_IDS = MOCK_ELEMENT_TYPES.secondary.map(t => t.id);
const CODE_BY_TYPE_ID = (() => {
  const map = {};
  [...MOCK_ELEMENT_TYPES.primary, ...MOCK_ELEMENT_TYPES.secondary].forEach(t => { map[t.id] = t.code; });
  return map;
})();

/** 示例原文（教学临时副本；原文不可改写，BR-75） */
const SAMPLE_SOURCE = '本院认为，原告已依约向被告提供劳务，双方对劳务报酬标准作出明确约定。被告未按约支付报酬，应承担违约责任。';

/** 取片段在原文中的 UTF-16 码元闭开区间（`slice(start,end) === text`） */
function rangeOf(text, fragment) {
  const start = text.indexOf(fragment);
  if (start < 0) return { start: 0, end: 0, text: '' };
  return { start, end: start + fragment.length, text: fragment };
}

/** 构造一条命题标准答案（冻结 DTO 用类型 id） */
function propOf(source, fragment, propCode, primaryTypeId, secondaryTypeId) {
  const r = rangeOf(source, fragment);
  return {
    propCode,
    start: r.start,
    end: r.end,
    text: r.text,
    primaryTypeId,
    secondaryTypeId: secondaryTypeId === undefined ? null : secondaryTypeId
  };
}

function buildStandardAnswer601() {
  return {
    id: 601,
    itemId: 501,
    versionNo: 1,
    source: 'REUSED_RESULT',
    status: 'LOCKED',
    reusedFromTaskDocumentId: 9101,
    confirmedBy: 11,
    confirmedAt: nowIso(),
    propositions: [
      propOf(SAMPLE_SOURCE, '原告已依约向被告提供劳务', 'p1', 1, null),
      propOf(SAMPLE_SOURCE, '双方对劳务报酬标准作出明确约定', 'p2', 1, null),
      propOf(SAMPLE_SOURCE, '被告未按约支付报酬', 'p3', 2, 11)
    ],
    relations: [
      { relCode: 'r1', typeCode: 'S', dedupKey: 'S|PROPOSITION:p1|PROPOSITION:p2', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }] },
      { relCode: 'r2', typeCode: 'J', dedupKey: 'J|PROPOSITION:p3|RELATION:r1', endpoints: [{ kind: 'RELATION', ref: 'r1' }, { kind: 'PROPOSITION', ref: 'p3' }] }
    ]
  };
}

function buildPractice3001() {
  const now = nowIso();
  return {
    id: 3001,
    practiceId: 3001,
    classId: 101,
    title: '示例练习：劳务报酬纠纷论证结构',
    description: '识别裁判理由中的命题与关系，标准答案来源为既有已裁定结果。',
    guidelineVersionId: 1,
    standardSource: 'REUSED_RESULT',
    status: 'PUBLISHED',
    answerPolicy: 'AFTER_DEADLINE',
    deadlineAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
    attemptLimit: 3,
    allowLateSubmit: false,
    passScore: 60,
    statsConfig: { bestAttemptOnly: true, weakThresholdPercent: 60 },
    createdBy: 11,
    publishedBy: 11,
    publishedAt: now,
    createdAt: now,
    updatedAt: now,
    version: 2,
    items: [buildItem(501, 3001, 1, SAMPLE_SOURCE)],
    standardAnswers: [buildStandardAnswer601()],
    publications: []
  };
}

function buildPractice3002() {
  const now = nowIso();
  return {
    id: 3002,
    practiceId: 3002,
    classId: 101,
    title: '示例练习：关系类型辨析（草稿）',
    description: '尚未确认标准答案版本，不能发布（教师新标来源）。',
    guidelineVersionId: 1,
    standardSource: 'TEACHER_NEW',
    status: 'DRAFT',
    answerPolicy: 'AFTER_SUBMIT',
    deadlineAt: null,
    attemptLimit: 1,
    allowLateSubmit: false,
    passScore: null,
    statsConfig: { bestAttemptOnly: true, weakThresholdPercent: 60 },
    createdBy: 11,
    publishedBy: null,
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
    version: 1,
    items: [buildItem(502, 3002, 1, SAMPLE_SOURCE)],
    standardAnswers: [],
    publications: []
  };
}

function buildItem(id, exerciseId, seqNo, copyText) {
  return {
    id,
    exerciseId,
    seqNo,
    itemType: 'FULL',
    sourceDocumentId: null,
    copyText,
    textLengthUtf16: copyText.length,
    rangeStart: null,
    rangeEnd: null,
    difficulty: null,
    score: null,
    suggestedSeconds: null,
    version: 1
  };
}

/* ------------------------------------------------------------------ 机器差异（只列不判） */

function endpointsKey(rel) {
  return (Array.isArray(rel && rel.endpoints) ? rel.endpoints : [])
    .map(e => String(e.kind || 'PROPOSITION') + ':' + String(e.ref || '')).join('|');
}

/**
 * mock 机器差异：只列差异条目、不判定对错（BR-77）。
 * 返回冻结形状 `{blocking:false, judged:false, summary, items[], knowledgePoints, alignment}`。
 */
function computeMachineDiff(standard, answer) {
  const items = [];
  const stdProps = (standard && Array.isArray(standard.propositions)) ? standard.propositions : [];
  const ansProps = (answer && Array.isArray(answer.propositions)) ? answer.propositions : [];
  const usedAnswerProp = new Set();

  stdProps.forEach(sp => {
    const byText = ansProps.find((ap, i) => !usedAnswerProp.has(i) && ap.text === sp.text);
    if (byText) {
      usedAnswerProp.add(ansProps.indexOf(byText));
      if (byText.start !== sp.start || byText.end !== sp.end) {
        items.push({
          diffType: 'PROPOSITION_BOUNDARY',
          objectKind: 'PROPOSITION',
          standardCode: sp.propCode,
          studentCode: byText.propCode || null,
          knowledgePoint: CODE_BY_TYPE_ID[sp.primaryTypeId] || null,
          pattern: null,
          detail: '区间 [' + sp.start + ',' + sp.end + ') vs [' + byText.start + ',' + byText.end + ')',
          suggestion: '命题区间不一致，请对照原文校准起止字符索引'
        });
      }
      if (Number(byText.primaryTypeId || 0) !== Number(sp.primaryTypeId || 0)
        || Number(byText.secondaryTypeId || 0) !== Number(sp.secondaryTypeId || 0)) {
        items.push({
          diffType: 'PROPOSITION_LABEL',
          objectKind: 'PROPOSITION',
          standardCode: sp.propCode,
          studentCode: byText.propCode || null,
          knowledgePoint: CODE_BY_TYPE_ID[sp.primaryTypeId] || null,
          pattern: null,
          detail: '标准 ' + (CODE_BY_TYPE_ID[sp.primaryTypeId] || '∅') + '，作答 '
            + (CODE_BY_TYPE_ID[byText.primaryTypeId] || '∅'),
          suggestion: '要素类型不一致，请核对要素类型判定'
        });
      }
      return;
    }
    items.push({
      diffType: 'MISSING',
      objectKind: 'PROPOSITION',
      standardCode: sp.propCode,
      studentCode: null,
      knowledgePoint: CODE_BY_TYPE_ID[sp.primaryTypeId] || null,
      pattern: null,
      detail: '标准命题 ' + sp.propCode + ' [' + sp.start + ',' + sp.end + ') 未被标注',
      suggestion: '标准答案标出的命题未在作答中标注'
    });
  });

  ansProps.forEach((ap, i) => {
    if (usedAnswerProp.has(i)) return;
    items.push({
      diffType: 'EXTRA',
      objectKind: 'PROPOSITION',
      standardCode: null,
      studentCode: ap.propCode || ('p' + (i + 1)),
      knowledgePoint: CODE_BY_TYPE_ID[ap.primaryTypeId] || null,
      pattern: null,
      detail: '作答命题 ' + (ap.propCode || ('p' + (i + 1))) + ' 无标准对应',
      suggestion: '作答多出的命题（标准答案中无对应），请复核是否重复或误标'
    });
  });

  const stdRels = (standard && Array.isArray(standard.relations)) ? standard.relations : [];
  const ansRels = (answer && Array.isArray(answer.relations)) ? answer.relations : [];
  const usedAnswerRel = new Set();
  const matchedRel = { count: 0 };

  stdRels.forEach(sr => {
    const sameTypeIdx = ansRels.findIndex((ar, i) => !usedAnswerRel.has(i)
      && String(ar.typeCode || '').toUpperCase() === String(sr.typeCode || '').toUpperCase());
    if (sameTypeIdx >= 0) {
      usedAnswerRel.add(sameTypeIdx);
      const ar = ansRels[sameTypeIdx];
      if (endpointsKey(ar) !== endpointsKey(sr)) {
        items.push({
          diffType: 'RELATION_NESTING',
          objectKind: 'RELATION',
          standardCode: sr.relCode,
          studentCode: ar.relCode || null,
          knowledgePoint: sr.typeCode || null,
          pattern: null,
          detail: endpointsKey(sr) + ' vs ' + endpointsKey(ar),
          suggestion: '关系嵌套结构不一致（端点应引用子关系而非命题，或相反）'
        });
      } else {
        matchedRel.count += 1;
      }
      return;
    }
    const sameEndpointsIdx = ansRels.findIndex((ar, i) => !usedAnswerRel.has(i) && endpointsKey(ar) === endpointsKey(sr));
    if (sameEndpointsIdx >= 0) {
      usedAnswerRel.add(sameEndpointsIdx);
      const ar = ansRels[sameEndpointsIdx];
      const stdType = String(sr.typeCode || '').toUpperCase();
      const stuType = String(ar.typeCode || '').toUpperCase();
      const smConfusion = (stdType === 'S' && stuType === 'M') || (stdType === 'M' && stuType === 'S');
      items.push({
        diffType: 'RELATION_TYPE',
        objectKind: 'RELATION',
        standardCode: sr.relCode,
        studentCode: ar.relCode || null,
        knowledgePoint: stdType || null,
        pattern: smConfusion ? 'S/M_CONFUSION' : null,
        detail: '端点相同但关系类型不同（标准 ' + stdType + '，作答 ' + stuType + '）',
        suggestion: '关系类型不一致，请复核关系类型判定'
      });
      return;
    }
    items.push({
      diffType: 'MISSING',
      objectKind: 'RELATION',
      standardCode: sr.relCode,
      studentCode: null,
      knowledgePoint: sr.typeCode || null,
      pattern: null,
      detail: '标准关系 ' + sr.relCode + ' 未被标注',
      suggestion: '标准答案标出的关系未在作答中标注'
    });
  });

  ansRels.forEach((ar, i) => {
    if (usedAnswerRel.has(i)) return;
    items.push({
      diffType: 'EXTRA',
      objectKind: 'RELATION',
      standardCode: null,
      studentCode: ar.relCode || ('r' + (i + 1)),
      knowledgePoint: ar.typeCode || null,
      pattern: null,
      detail: '作答关系 ' + (ar.relCode || ('r' + (i + 1))) + ' 无标准对应',
      suggestion: '作答多出的关系（标准答案中无对应），请复核是否误标'
    });
  });

  const propItems = items.filter(it => it.objectKind === 'PROPOSITION');
  const relItems = items.filter(it => it.objectKind === 'RELATION');
  return {
    blocking: false,
    judged: false,
    summary: {
      proposition: {
        standard: stdProps.length,
        student: ansProps.length,
        matched: stdProps.length - propItems.filter(it => it.diffType === 'MISSING').length,
        missing: propItems.filter(it => it.diffType === 'MISSING').length,
        extra: propItems.filter(it => it.diffType === 'EXTRA').length
      },
      relation: {
        standard: stdRels.length,
        student: ansRels.length,
        matched: matchedRel.count,
        missing: relItems.filter(it => it.diffType === 'MISSING').length,
        extra: relItems.filter(it => it.diffType === 'EXTRA').length
      }
    },
    items,
    knowledgePoints: Array.from(new Set(items.map(it => it.knowledgePoint).filter(Boolean)))
      .map(code => ({ knowledgePoint: code, count: items.filter(it => it.knowledgePoint === code).length })),
    alignment: { thetaMatch: 0.8, matchedPropositions: [] }
  };
}

/** mock 差异度提示（只提示不阻断，`blocking` 恒 `false`） */
function computeGranularity(machineDiff) {
  const items = (machineDiff && Array.isArray(machineDiff.items)) ? machineDiff.items : [];
  const summary = (machineDiff && machineDiff.summary) || {};
  const propTotal = Math.max((summary.proposition && summary.proposition.standard) || 0, 1);
  const relTotal = Math.max((summary.relation && summary.relation.standard) || 0, 1);
  const propDiffCount = items.filter(it => it.objectKind === 'PROPOSITION').length;
  const relDiffCount = items.filter(it => it.objectKind === 'RELATION').length;
  const report = (count, total) => {
    const diffPercent = Math.round((count / total) * 10000) / 100;
    const exceeded = diffPercent > 10;
    return {
      diffPercent,
      thresholdPercent: 10,
      exceeded,
      hintCode: exceeded ? 'HINT_GRANULARITY_DIVERGENCE' : null,
      blocking: false
    };
  };
  return {
    blocking: false,
    thresholdPercent: 10,
    proposition: report(propDiffCount, propTotal),
    relation: relTotal > 0 ? report(relDiffCount, relTotal) : null
  };
}

/* ------------------------------------------------------------------ 提交与复评构造 */

function buildSubmission4001(source, standard) {
  const p1 = rangeOf(source, '原告已依约向被告提供劳务');
  const p2 = rangeOf(source, '双方对劳务报酬标准作出明确约定');
  const extra = rangeOf(source, '应承担违约责任');
  const answer = {
    propositions: [
      { propCode: 'p1', text: p1.text, start: p1.start, end: p1.end, primaryTypeId: 1, secondaryTypeId: null },
      { propCode: 'p2', text: p2.text, start: p2.start, end: p2.end, primaryTypeId: 2, secondaryTypeId: null },
      { propCode: 'p4', text: extra.text, start: extra.start, end: extra.end, primaryTypeId: 2, secondaryTypeId: null }
    ],
    relations: [
      { relCode: 'r1', typeCode: 'M', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }] }
    ]
  };
  return buildSubmissionRecord(4001, 3001, 501, 21, 1, standard, answer);
}

function buildSubmission4002(source, standard) {
  const answer = {
    propositions: standard.propositions.map(p => ({ ...p })),
    relations: standard.relations.map(r => ({ ...r, endpoints: r.endpoints.map(e => ({ ...e })) }))
  };
  return buildSubmissionRecord(4002, 3001, 501, 22, 1, standard, answer);
}

function buildSubmissionRecord(comparisonId, practiceId, itemId, studentId, attemptNo, standard, answer) {
  const machineDiff = computeMachineDiff(standard, answer);
  // 冻结 DTO 的差异条目带 `id`/`comparisonId`（真实后端为 `teaching_diff_items` 行）
  machineDiff.items = machineDiff.items.map((it, index) => ({
    id: comparisonId * 100 + index + 1,
    comparisonId,
    ...it
  }));
  return {
    id: comparisonId,
    comparisonId,
    resultSetId: 6100 + comparisonId,
    practiceId,
    classId: 101,
    itemId,
    studentId,
    attemptNo,
    status: 'SUBMITTED',
    resultKind: 'STUDENT_ANSWER',
    propositions: answer.propositions,
    relations: answer.relations,
    declareNoRelation: answer.declareNoRelation === true,
    noRelationReason: answer.noRelationReason || '',
    machineDiff,
    granularity: computeGranularity(machineDiff),
    reviewStatus: 'PENDING',
    teacherScore: null,
    teacherGrade: null,
    teacherComment: null,
    reviewedAt: null,
    latestReview: null,
    submittedAt: nowIso(),
    timeSpentSeconds: null
  };
}

/** 学生作答 DTO（对外形状与后端 `buildSubmissionDto` 一致：`id` = `comparisonId`） */
function toSubmissionDTO(record, options = {}) {
  const dto = {
    id: record.id,
    comparisonId: record.comparisonId,
    resultSetId: record.resultSetId,
    practiceId: record.practiceId,
    classId: record.classId,
    itemId: record.itemId,
    studentId: record.studentId,
    attemptNo: record.attemptNo,
    status: record.status,
    resultKind: record.resultKind,
    propositions: clone(record.propositions),
    relations: clone(record.relations),
    machineDiff: clone(record.machineDiff),
    granularity: clone(record.granularity),
    reviewStatus: record.reviewStatus,
    teacherScore: record.teacherScore,
    teacherGrade: record.teacherGrade,
    teacherComment: record.teacherComment,
    reviewedAt: record.reviewedAt,
    latestReview: record.latestReview ? clone(record.latestReview) : null,
    submittedAt: record.submittedAt,
    replayed: options.replayed === true
  };
  return dto;
}

/* ------------------------------------------------------------------ 内存态 */

let state = null;

function ensureState() {
  if (state) return state;
  const practice1 = buildPractice3001();
  const practice2 = buildPractice3002();
  const standard = practice1.standardAnswers[0];
  state = {
    seq: { practice: 3100, item: 5100, resultSet: 6200, submission: 4100, review: 5100, publication: 8100 },
    classes: [
      { classId: 101, externalClassId: 'EXT-CLASS-101', className: '法律论证标注 2024 秋 A 班', term: '2024-FALL', memberRole: 'teacher' },
      { classId: 102, externalClassId: 'EXT-CLASS-102', className: '法律论证标注 2024 秋 B 班', term: '2024-FALL', memberRole: 'student' }
    ],
    practices: [practice1, practice2],
    submissions: [buildSubmission4001(SAMPLE_SOURCE, standard), buildSubmission4002(SAMPLE_SOURCE, standard)],
    idempotency: {}
  };
  return state;
}

/** 复位 mock 教学内存态（单测用） */
export function resetTeachingMockState() {
  state = null;
  return ensureState();
}

function nextId(kind) {
  const s = ensureState();
  s.seq[kind] += 1;
  return s.seq[kind];
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/* ------------------------------------------------------------------ DTO 组装 */

/** 列表项 DTO（`TeachingPracticeDTO`，含 `practiceId` 别名与 `entryEnabled`） */
function toPracticeDTO(practice) {
  return {
    id: practice.id,
    practiceId: practice.practiceId,
    classId: practice.classId,
    title: practice.title,
    description: practice.description,
    guidelineVersionId: practice.guidelineVersionId,
    standardSource: practice.standardSource,
    status: practice.status,
    answerPolicy: practice.answerPolicy,
    deadlineAt: practice.deadlineAt,
    attemptLimit: practice.attemptLimit,
    allowLateSubmit: practice.allowLateSubmit,
    passScore: practice.passScore,
    statsConfig: clone(practice.statsConfig),
    createdBy: practice.createdBy,
    publishedBy: practice.publishedBy,
    publishedAt: practice.publishedAt,
    createdAt: practice.createdAt,
    updatedAt: practice.updatedAt,
    version: practice.version,
    entryEnabled: practice.status === 'PUBLISHED'
  };
}

/** 详情 DTO（`TeachingPracticeDetailDTO`：练习 + `items[]` + `standardAnswers[]` + `viewerRole`） */
function toDetailDTO(practice, options = {}) {
  const teacherView = options.teacherView === true;
  const dto = toPracticeDTO(practice);
  dto.items = practice.items.map(item => ({ ...item }));
  dto.standardAnswers = teacherView ? practice.standardAnswers.map(rs => clone(rs)) : [];
  dto.viewerRole = teacherView ? 'teacher' : 'student';
  if (options.mySubmissions !== undefined) dto.mySubmissions = options.mySubmissions;
  return dto;
}

function findPractice(id) {
  const s = ensureState();
  const practiceId = Number(id);
  return s.practices.find(p => p.practiceId === practiceId) || null;
}

function notFoundPractice(id) {
  return reply(404, fail(404, 'NOT_FOUND_TASK', '练习不存在或无权访问', { resource: 'TEACHING_PRACTICE', id: Number(id) }));
}

function lockedStandardAnswerFor(practice, itemId) {
  return practice.standardAnswers.find(rs => rs.itemId === itemId && rs.status === 'LOCKED') || null;
}

/* ------------------------------------------------------------------ 校验工具 */

/** 命题校验（区间/原句/重叠/类型 id），返回 `{issues, normalized}` */
function validatePropositions(propositions, item) {
  const issues = [];
  const normalized = [];
  const copyText = item.copyText;
  const textLength = item.textLengthUtf16;
  const seenCodes = new Set();
  (Array.isArray(propositions) ? propositions : []).forEach((raw, index) => {
    const prop = raw && typeof raw === 'object' ? raw : {};
    const propCode = typeof prop.propCode === 'string' && prop.propCode.trim() !== '' ? prop.propCode.trim() : 'p' + (index + 1);
    if (seenCodes.has(propCode)) {
      issues.push(issue('VALIDATION_DUPLICATE_RELATION_KEY', { itemKey: propCode, field: `propositions[${index}].propCode`, detail: `命题编号重复：${propCode}` }));
    }
    seenCodes.add(propCode);
    const start = prop.start;
    const end = prop.end;
    const valid = Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end <= textLength && start < end;
    const slice = valid ? copyText.slice(start, end) : null;
    if (!valid) {
      issues.push(issue('VALIDATION_OUT_OF_RANGE', {
        itemKey: propCode, field: `propositions[${index}].start`,
        detail: `命题区间须满足 0 <= start < end <= ${textLength}`
      }));
    } else if (typeof prop.text === 'string' && prop.text !== slice) {
      issues.push(issue('VALIDATION_NOT_VERBATIM', {
        itemKey: propCode, field: `propositions[${index}].text`, detail: '命题文本与临时副本原文切片不一致'
      }));
    }
    if (valid) {
      const conflict = normalized.find(prev => start < prev.end && prev.start < end);
      if (conflict) {
        issues.push(issue('VALIDATION_OVERLAP', {
          itemKey: propCode, field: `propositions[${index}].start`, detail: `命题区间与 ${conflict.propCode} 重叠`
        }));
      }
    }
    if (prop.primaryTypeId === undefined || prop.primaryTypeId === null) {
      issues.push(issue('VALIDATION_TYPE_MISSING', { itemKey: propCode, field: `propositions[${index}].primaryTypeId`, detail: '缺少主类型（要素类型）' }));
    } else if (PRIMARY_IDS.indexOf(Number(prop.primaryTypeId)) < 0) {
      issues.push(issue('VALIDATION_ELEMENT_TYPE_NOT_ALLOWED', {
        itemKey: propCode, field: `propositions[${index}].primaryTypeId`,
        detail: `主类型 ${prop.primaryTypeId} 不属所绑指南版本的可标注一级类型`
      }));
    }
    if (prop.secondaryTypeId !== undefined && prop.secondaryTypeId !== null
      && SECONDARY_IDS.indexOf(Number(prop.secondaryTypeId)) < 0) {
      issues.push(issue('VALIDATION_ELEMENT_TYPE_NOT_ALLOWED', {
        itemKey: propCode, field: `propositions[${index}].secondaryTypeId`,
        detail: `次类型 ${prop.secondaryTypeId} 不属所绑指南版本的可标注二级类型`
      }));
    }
    if (valid && slice !== null) {
      normalized.push({
        propCode,
        start,
        end,
        text: slice,
        primaryTypeId: prop.primaryTypeId === undefined ? null : prop.primaryTypeId,
        secondaryTypeId: prop.secondaryTypeId === undefined ? null : prop.secondaryTypeId
      });
    }
  });
  return { issues, normalized };
}

/** 关系校验（类型/元数/嵌套/端点/重复） */
function validateRelations(relations, propositions) {
  const issues = [];
  const propCodes = new Set(propositions.map(p => p.propCode));
  const relCodes = new Set();
  const list = Array.isArray(relations) ? relations : [];
  list.forEach((rel, index) => {
    const code = rel && typeof rel.relCode === 'string' && rel.relCode.trim() !== '' ? rel.relCode.trim() : 'r' + (index + 1);
    relCodes.add(code);
    const typeCode = String((rel && rel.typeCode) || '').toUpperCase();
    if (['S', 'A', 'M', 'J', 'I'].indexOf(typeCode) < 0) {
      issues.push(issue('VALIDATION_RELATION_TYPE_NOT_ALLOWED', { field: `relations[${index}].typeCode`, detail: `关系类型码 ${typeCode} 不属所绑指南版本` }));
    }
    const endpoints = Array.isArray(rel && rel.endpoints) ? rel.endpoints : [];
    if (endpoints.length < 2) {
      issues.push(issue('VALIDATION_ARITY_INVALID', { field: `relations[${index}].endpoints`, detail: '关系至少需要 2 个端点' }));
    }
    const seen = new Set();
    endpoints.forEach(ep => {
      const kind = String((ep && ep.kind) || 'PROPOSITION').toUpperCase();
      const ref = String((ep && ep.ref) || '');
      const key = kind + ':' + ref;
      if (seen.has(key)) {
        issues.push(issue('VALIDATION_ENDPOINT_INVALID', { field: `relations[${index}].endpoints`, detail: `关系端点重复：${key}` }));
      }
      seen.add(key);
      if (kind === 'PROPOSITION' && !propCodes.has(ref)) {
        issues.push(issue('VALIDATION_ENDPOINT_INVALID', { field: `relations[${index}].endpoints`, detail: `命题端点 ${ref} 不存在` }));
      }
      if (kind === 'RELATION' && !relCodes.has(ref) && !list.some((r, i) => ((r && r.relCode) || ('r' + (i + 1))) === ref)) {
        issues.push(issue('VALIDATION_ENDPOINT_INVALID', { field: `relations[${index}].endpoints`, detail: `子关系端点 ${ref} 不存在` }));
      }
    });
  });
  const normalized = list.map((rel, index) => ({
    relCode: rel && typeof rel.relCode === 'string' && rel.relCode.trim() !== '' ? rel.relCode.trim() : 'r' + (index + 1),
    typeCode: String((rel && rel.typeCode) || '').toUpperCase(),
    endpoints: (Array.isArray(rel && rel.endpoints) ? rel.endpoints : []).map(ep => ({
      kind: String((ep && ep.kind) || 'PROPOSITION').toUpperCase() === 'RELATION' ? 'RELATION' : 'PROPOSITION',
      ref: String((ep && ep.ref) || '')
    }))
  }));
  return { issues, normalized };
}

/** 规范化内容哈希（mock 用；用于学生作答幂等「同题 + 同学生 + 同内容」） */
function contentHash(propositions, relations) {
  const norm = {
    p: (propositions || []).map(p => [p.start, p.end, p.primaryTypeId === undefined ? null : p.primaryTypeId, p.secondaryTypeId === undefined ? null : p.secondaryTypeId]),
    r: (relations || []).map(r => [r.typeCode, (r.endpoints || []).map(e => [e.kind, e.ref])])
  };
  return JSON.stringify(norm);
}

/* ------------------------------------------------------------------ 统计构造 */

function buildStats(practice) {
  const s = ensureState();
  const subs = s.submissions.filter(sub => sub.practiceId === practice.practiceId);
  const reviewed = subs.filter(sub => sub.reviewStatus === 'REVIEWED');
  const scored = reviewed.filter(sub => sub.teacherScore !== null && sub.teacherScore !== undefined);
  const submittedStudents = new Set(subs.map(sub => sub.studentId));
  const buckets = [
    { label: '0-59', min: 0, max: 59 },
    { label: '60-69', min: 60, max: 69 },
    { label: '70-79', min: 70, max: 79 },
    { label: '80-89', min: 80, max: 89 },
    { label: '90-100', min: 90, max: 100 }
  ].map(b => ({
    ...b,
    count: scored.filter(sub => sub.teacherScore >= b.min && sub.teacherScore <= b.max).length
  }));

  const itemAccuracy = practice.items.map(item => {
    const attempts = subs.filter(sub => sub.itemId === item.id);
    const reviewedAttempts = reviewed.filter(sub => sub.itemId === item.id);
    const correctCount = reviewedAttempts.filter(sub => sub.teacherGrade === 'CORRECT').length;
    const scores = reviewedAttempts
      .map(sub => sub.teacherScore)
      .filter(v => v !== null && v !== undefined);
    return {
      itemId: item.id,
      seqNo: item.seqNo,
      itemType: item.itemType,
      attempts: attempts.length,
      effectiveAttempts: attempts.length,
      reviewedCount: reviewedAttempts.length,
      correctCount,
      accuracy: reviewedAttempts.length ? Math.round((correctCount / reviewedAttempts.length) * 10000) / 10000 : null,
      averageScore: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100 : null
    };
  });

  const kpMap = new Map();
  subs.forEach(sub => {
    (sub.machineDiff.items || []).forEach(it => {
      const code = it.knowledgePoint || 'UNCLASSIFIED';
      if (!kpMap.has(code)) kpMap.set(code, { diffCount: 0, comparisons: new Set() });
      const bucket = kpMap.get(code);
      bucket.diffCount += 1;
      bucket.comparisons.add(sub.comparisonId);
    });
  });
  const weakThreshold = (practice.statsConfig && practice.statsConfig.weakThresholdPercent) || 60;
  const knowledgePoints = Array.from(kpMap.entries()).map(([code, bucket]) => {
    const attempts = reviewed.length;
    const accuracy = attempts > 0 ? Math.round((1 - bucket.comparisons.size / attempts) * 10000) / 10000 : null;
    return {
      knowledgePointId: null,
      knowledgePoint: code,
      name: code,
      elementTypeCode: null,
      attempts,
      diffCount: bucket.diffCount,
      inaccurateCount: bucket.comparisons.size,
      accuracy,
      level: accuracy !== null && accuracy * 100 < weakThreshold ? 'WEAK' : 'OK'
    };
  });

  const patternMap = new Map();
  subs.forEach(sub => {
    (sub.machineDiff.items || []).forEach(it => {
      const pattern = it.pattern || it.diffType || 'UNKNOWN';
      if (!patternMap.has(pattern)) {
        patternMap.set(pattern, { pattern, count: 0, diffTypes: {}, knowledgePoints: {}, suggestions: [] });
      }
      const bucket = patternMap.get(pattern);
      bucket.count += 1;
      bucket.diffTypes[it.diffType] = (bucket.diffTypes[it.diffType] || 0) + 1;
      const point = it.knowledgePoint || 'UNCLASSIFIED';
      bucket.knowledgePoints[point] = (bucket.knowledgePoints[point] || 0) + 1;
      if (it.suggestion && bucket.suggestions.length < 3 && bucket.suggestions.indexOf(it.suggestion) < 0) {
        bucket.suggestions.push(it.suggestion);
      }
    });
  });

  const comparisons = subs.map(sub => {
    const prop = sub.granularity.proposition || null;
    const rel = sub.granularity.relation || null;
    const diffPercent = Math.max(
      prop && typeof prop.diffPercent === 'number' ? prop.diffPercent : 0,
      rel && typeof rel.diffPercent === 'number' ? rel.diffPercent : 0
    );
    return {
      comparisonId: sub.comparisonId,
      studentId: sub.studentId,
      itemId: sub.itemId,
      diffPercent,
      exceeded: Boolean((prop && prop.exceeded) || (rel && rel.exceeded)),
      hintCode: (prop && prop.hintCode) || (rel && rel.hintCode) || null
    };
  });
  const exceededCount = comparisons.filter(c => c.exceeded).length;
  const averageDiffPercent = comparisons.length
    ? Math.round((comparisons.reduce((sum, c) => sum + c.diffPercent, 0) / comparisons.length) * 100) / 100
    : null;

  return {
    practiceId: practice.practiceId,
    classId: practice.classId,
    guidelineVersionId: practice.guidelineVersionId,
    declaredConfig: {
      bestAttemptOnly: practice.statsConfig ? practice.statsConfig.bestAttemptOnly !== false : true,
      weakThresholdPercent: weakThreshold
    },
    dimensions: {
      participation: {
        expectedStudentCount: MOCK_CLASS_SIZE,
        denominatorSource: 'CLASS_ROSTER',
        classStudentCount: MOCK_CLASS_SIZE,
        submittedStudentCount: submittedStudents.size,
        submittedAttemptCount: subs.length,
        participationRate: Math.round((submittedStudents.size / MOCK_CLASS_SIZE) * 10000) / 10000
      },
      scoreDistribution: {
        reviewedCount: reviewed.length,
        unreviewedCount: subs.length - reviewed.length,
        scoredCount: scored.length,
        unscoredCount: reviewed.length - scored.length,
        scoreDerivedCount: 0,
        averageScore: scored.length
          ? Math.round((scored.reduce((sum, sub) => sum + sub.teacherScore, 0) / scored.length) * 100) / 100
          : null,
        minScore: scored.length ? Math.min(...scored.map(sub => sub.teacherScore)) : null,
        maxScore: scored.length ? Math.max(...scored.map(sub => sub.teacherScore)) : null,
        buckets
      },
      itemAccuracy,
      knowledgePoints
    },
    typicalErrors: Array.from(patternMap.values()).sort((a, b) => b.count - a.count),
    granularityHints: {
      blocking: false,
      thresholdPercent: 10,
      submittedCount: comparisons.length,
      exceededCount,
      averageDiffPercent,
      comparisons
    },
    generatedAt: nowIso()
  };
}

function statsCsv(stats) {
  const lines = [];
  const participation = stats.dimensions.participation;
  lines.push('practiceId,' + stats.practiceId);
  lines.push('generatedAt,' + stats.generatedAt);
  lines.push('bestAttemptOnly,' + stats.declaredConfig.bestAttemptOnly);
  lines.push('weakThresholdPercent,' + stats.declaredConfig.weakThresholdPercent);
  lines.push('denominatorSource,' + participation.denominatorSource);
  lines.push('classStudentCount,' + participation.classStudentCount);
  lines.push('submittedStudentCount,' + participation.submittedStudentCount);
  lines.push('submittedAttemptCount,' + participation.submittedAttemptCount);
  lines.push('participationRate,' + participation.participationRate);
  lines.push('');
  lines.push('scoreBucket,min,max,count');
  stats.dimensions.scoreDistribution.buckets.forEach(b => lines.push(b.label + ',' + b.min + ',' + b.max + ',' + b.count));
  lines.push('');
  lines.push('itemId,seqNo,attempts,reviewedCount,correctCount,accuracy,averageScore');
  stats.dimensions.itemAccuracy.forEach(it => lines.push(
    it.itemId + ',' + it.seqNo + ',' + it.attempts + ',' + it.reviewedCount + ',' + it.correctCount + ','
    + it.accuracy + ',' + it.averageScore
  ));
  lines.push('');
  lines.push('knowledgePoint,diffCount,inaccurateCount,accuracy,level');
  stats.dimensions.knowledgePoints.forEach(k => lines.push(
    k.knowledgePoint + ',' + k.diffCount + ',' + k.inaccurateCount + ',' + k.accuracy + ',' + k.level
  ));
  lines.push('');
  lines.push('pattern,count');
  stats.typicalErrors.forEach(e => lines.push(e.pattern + ',' + e.count));
  lines.push('');
  lines.push('granularityThresholdPercent,' + stats.granularityHints.thresholdPercent);
  lines.push('granularityExceededCount,' + stats.granularityHints.exceededCount);
  lines.push('granularityBlocking,false');
  return lines.join('\n');
}

/* ------------------------------------------------------------------ 路由 */

export const teachingRoutes = [
  /* 1. 班级（只读镜像） */
  route('GET', /^\/teaching\/classes$/, () => {
    const s = ensureState();
    return reply(200, ok({ items: s.classes.map(c => ({ ...c })), total: s.classes.length }));
  }),

  /* 2. 练习列表 */
  route('GET', /^\/teaching\/practices$/, ({ params }) => {
    const s = ensureState();
    const status = params && params.status ? String(params.status).toUpperCase() : null;
    if (status && ['DRAFT', 'PUBLISHED', 'UNPUBLISHED', 'EXPIRED', 'ARCHIVED'].indexOf(status) < 0) {
      return reply(422, fail(422, 'VALIDATION_ACTION_NOT_ALLOWED', `不支持的练习状态：${status}`, {
        issues: [issue('VALIDATION_ACTION_NOT_ALLOWED', { field: 'status', detail: status })]
      }));
    }
    const classId = params && params.classId !== undefined && params.classId !== '' ? Number(params.classId) : null;
    const items = s.practices
      .filter(p => (classId === null ? true : p.classId === classId))
      .filter(p => (status ? p.status === status : true))
      .map(toPracticeDTO);
    return reply(200, ok({ items, total: items.length }));
  }),

  /* 3. 新建练习草稿 */
  route('POST', /^\/teaching\/practices$/, ({ data }) => {
    const body = data && typeof data === 'object' ? data : {};
    const issues = [];
    const title = trimmed(body.title);
    if (!title) issues.push(issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'title', detail: '缺少必填字段 title' }));
    const hasClass = (body.classId !== undefined && body.classId !== null)
      || (typeof body.externalClassId === 'string' && body.externalClassId !== '');
    if (!hasClass) {
      issues.push(issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'classId', detail: '缺少必填字段 classId' }));
    }
    const s = ensureState();
    const rawItems = Array.isArray(body.items)
      ? body.items
      : (typeof body.sourceText === 'string' && body.sourceText !== '' ? [{ sourceText: body.sourceText }] : []);
    if (!rawItems.length) {
      issues.push(issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'items', detail: '至少需要 1 道题（含临时副本原文 sourceText）' }));
    }
    if (rawItems.length > 20) {
      issues.push(issue('VALIDATION_OUT_OF_RANGE', { field: 'items', detail: '单次组卷题目数上限 20' }));
    }
    rawItems.forEach((raw, index) => {
      const item = raw && typeof raw === 'object' ? raw : {};
      const copyText = typeof item.sourceText === 'string' ? item.sourceText : '';
      if (copyText === '') {
        issues.push(issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: `items[${index}].sourceText`, detail: '缺少临时副本原文' }));
      }
      const itemType = item.itemType === undefined || item.itemType === null ? 'FULL' : String(item.itemType);
      if (['FULL', 'PROPOSITION_ONLY'].indexOf(itemType) < 0) {
        issues.push(issue('VALIDATION_ACTION_NOT_ALLOWED', { field: `items[${index}].itemType`, detail: '题型须为 FULL / PROPOSITION_ONLY' }));
      }
      const difficulty = item.difficulty === undefined || item.difficulty === null ? null : String(item.difficulty);
      if (difficulty !== null && ['EASY', 'MEDIUM', 'HARD'].indexOf(difficulty) < 0) {
        issues.push(issue('VALIDATION_ACTION_NOT_ALLOWED', { field: `items[${index}].difficulty`, detail: '难度须为 EASY / MEDIUM / HARD' }));
      }
      const hasStart = item.rangeStart !== undefined && item.rangeStart !== null;
      const hasEnd = item.rangeEnd !== undefined && item.rangeEnd !== null;
      if (hasStart !== hasEnd) {
        issues.push(issue('VALIDATION_OUT_OF_RANGE', { field: `items[${index}].rangeEnd`, detail: '目标区间起止须同时提供' }));
      } else if (hasStart && (Number(item.rangeStart) < 0 || Number(item.rangeEnd) <= Number(item.rangeStart)
        || Number(item.rangeEnd) > copyText.length)) {
        issues.push(issue('VALIDATION_OUT_OF_RANGE', { field: `items[${index}].rangeEnd`, detail: `目标区间须满足 0 <= rangeStart < rangeEnd <= ${copyText.length}` }));
      }
    });
    const attemptLimit = body.maxAttempts === undefined || body.maxAttempts === null ? 1 : Number(body.maxAttempts);
    if (!Number.isInteger(attemptLimit) || attemptLimit < 1 || attemptLimit > 9) {
      issues.push(issue('VALIDATION_OUT_OF_RANGE', { field: 'maxAttempts', detail: '可重做次数须为 1–9 的整数' }));
    }
    if (body.deadlineAt !== undefined && body.deadlineAt !== null && body.deadlineAt !== '') {
      const parsed = new Date(body.deadlineAt).getTime();
      if (!Number.isFinite(parsed)) {
        issues.push(issue('VALIDATION_OUT_OF_RANGE', { field: 'deadlineAt', detail: '截止时间格式非法（需 ISO 8601）' }));
      } else if (parsed <= Date.now()) {
        issues.push(issue('VALIDATION_OUT_OF_RANGE', { field: 'deadlineAt', detail: '截止时间不得早于当前时间' }));
      }
    }
    const answerPolicy = body.answerPolicy === undefined || body.answerPolicy === null ? 'AFTER_DEADLINE' : String(body.answerPolicy);
    if (['NEVER', 'AFTER_SUBMIT', 'AFTER_DEADLINE'].indexOf(answerPolicy) < 0) {
      issues.push(issue('VALIDATION_ACTION_NOT_ALLOWED', { field: 'answerPolicy', detail: '答案公开策略须为 NEVER / AFTER_SUBMIT / AFTER_DEADLINE' }));
    }
    if (body.passScore !== undefined && body.passScore !== null) {
      const n = Number(body.passScore);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        issues.push(issue('VALIDATION_OUT_OF_RANGE', { field: 'passScore', detail: '及格分须为 0–100 的数值' }));
      }
    }
    if (issues.length) {
      return reply(422, fail(422, issues[0].bizCode, '组卷入参校验失败', { issues }));
    }

    const classId = body.classId !== undefined && body.classId !== null
      ? Number(body.classId)
      : (s.classes.find(c => c.externalClassId === body.externalClassId) || {}).classId;
    if (classId === undefined || Number.isNaN(classId)) {
      return reply(404, fail(404, 'NOT_FOUND_TASK', '教学班级不存在', {
        resource: 'TEACHING_CLASS', externalClassId: body.externalClassId || null
      }));
    }
    const practiceId = nextId('practice');
    const now = nowIso();
    const items = rawItems.map((raw, index) => {
      const copyText = String(raw.sourceText);
      return {
        ...buildItem(nextId('item'), practiceId, index + 1, copyText),
        itemType: raw.itemType === undefined || raw.itemType === null ? 'FULL' : String(raw.itemType),
        difficulty: raw.difficulty === undefined || raw.difficulty === null ? null : String(raw.difficulty),
        score: raw.score === undefined || raw.score === null ? null : Number(raw.score),
        suggestedSeconds: raw.suggestedSeconds === undefined || raw.suggestedSeconds === null ? null : Number(raw.suggestedSeconds),
        sourceDocumentId: raw.sourceDocumentId === undefined || raw.sourceDocumentId === null ? null : Number(raw.sourceDocumentId),
        rangeStart: raw.rangeStart === undefined || raw.rangeStart === null ? null : Number(raw.rangeStart),
        rangeEnd: raw.rangeEnd === undefined || raw.rangeEnd === null ? null : Number(raw.rangeEnd)
      };
    });
    const practice = {
      id: practiceId,
      practiceId,
      classId,
      title: title.slice(0, 128),
      description: typeof body.description === 'string' ? body.description : null,
      guidelineVersionId: body.guidelineVersionId === undefined || body.guidelineVersionId === null
        ? 1
        : Number(body.guidelineVersionId),
      standardSource: 'TEACHER_NEW',
      status: 'DRAFT',
      answerPolicy,
      deadlineAt: body.deadlineAt || null,
      attemptLimit,
      allowLateSubmit: body.allowLateSubmit === true,
      passScore: body.passScore === undefined || body.passScore === null ? null : Number(body.passScore),
      statsConfig: {
        bestAttemptOnly: !(body.statsConfig && body.statsConfig.bestAttemptOnly === false),
        weakThresholdPercent: body.statsConfig && Number.isFinite(Number(body.statsConfig.weakThresholdPercent))
          ? Number(body.statsConfig.weakThresholdPercent)
          : 60
      },
      createdBy: 11,
      publishedBy: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
      items,
      standardAnswers: [],
      publications: []
    };
    s.practices.unshift(practice);
    return reply(200, ok(toDetailDTO(practice, { teacherView: true })));
  }),

  /* 5. 确认标准答案版本 */
  route('POST', /^\/teaching\/practices\/([^/]+)\/answer-versions$/, ({ args, data }) => {
    const practice = findPractice(args[0]);
    if (!practice) return notFoundPractice(args[0]);
    if (practice.status === 'ARCHIVED') {
      return reply(409, fail(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', '练习已归档，不能生成标准答案版本', {
        reason: 'PRACTICE_ARCHIVED', status: practice.status
      }));
    }
    if (practice.status === 'PUBLISHED') {
      return reply(409, fail(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', '发布后改题须先下架再生成新标准答案版本', {
        reason: 'PRACTICE_PUBLISHED_FROZEN', status: practice.status
      }));
    }
    const body = data && typeof data === 'object' ? data : {};
    const source = String(body.source || 'TEACHER_NEW').toUpperCase();
    if (['TEACHER_NEW', 'REUSED_RESULT'].indexOf(source) < 0) {
      return reply(422, fail(422, 'VALIDATION_ACTION_NOT_ALLOWED', '不支持的标准答案来源', {
        issues: [issue('VALIDATION_ACTION_NOT_ALLOWED', { field: 'source', detail: source })]
      }));
    }
    if (!practice.items.length) {
      return reply(422, fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', '练习缺少题目，无法生成标准答案版本', {
        issues: [issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'items' })]
      }));
    }
    const inputByItemId = new Map();
    if (Array.isArray(body.items)) {
      body.items.forEach(entry => {
        if (entry && typeof entry === 'object' && entry.itemId !== undefined) {
          inputByItemId.set(Number(entry.itemId), entry);
        }
      });
    }
    if (inputByItemId.size === 0 && practice.items.length === 1
      && (body.propositions || body.relations || body.declareNoRelation)) {
      inputByItemId.set(practice.items[0].id, body);
    }

    let sourceRef = null;
    if (source === 'REUSED_RESULT') {
      if (practice.items.length !== 1) {
        return reply(422, fail(422, 'VALIDATION_ACTION_NOT_ALLOWED', '复用已裁定结果（REUSED_RESULT）仅支持单题练习', {
          issues: [issue('VALIDATION_ACTION_NOT_ALLOWED', { field: 'source', detail: 'REUSED_RESULT 仅支持单题练习' })]
        }));
      }
      const uniqueRelationSetId = Number(body.uniqueRelationSetId);
      if (!Number.isInteger(uniqueRelationSetId) || uniqueRelationSetId <= 0) {
        return reply(422, fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', '复用已裁定结果必须提供唯一关系集 id', {
          issues: [issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'uniqueRelationSetId', detail: '取定版结果 DTO 的 uniqueRelationSet.id' })]
        }));
      }
      sourceRef = { uniqueRelationSetId, uniquePropositionSetId: 9001, taskDocumentId: 9101 };
      // mock：复用既有标准答案内容（真实后端从已裁定唯一集读取，去标注人标识）
      const seed = ensureState().practices[0].standardAnswers[0];
      inputByItemId.set(practice.items[0].id, {
        itemId: practice.items[0].id,
        propositions: seed.propositions.map(p => ({ ...p })),
        relations: seed.relations.map(r => ({ ...r, endpoints: r.endpoints.map(e => ({ ...e })) }))
      });
    }

    const issues = [];
    const prepared = [];
    practice.items.forEach(item => {
      const entry = inputByItemId.get(item.id);
      if (!entry) {
        issues.push(issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: `items[itemId=${item.id}]`, detail: `题目 ${item.id} 缺少标准答案作答内容` }));
        return;
      }
      const rawPropositions = Array.isArray(entry.propositions) ? entry.propositions : [];
      const rawRelations = Array.isArray(entry.relations) ? entry.relations : [];
      const declareNoRelation = entry.declareNoRelation === true;
      const noRelationReason = typeof entry.noRelationReason === 'string' ? entry.noRelationReason.trim() : '';
      if (!rawPropositions.length) {
        issues.push(issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: `items[itemId=${item.id}].propositions`, detail: '每道题的标准答案至少包含 1 条命题' }));
        return;
      }
      const propCheck = validatePropositions(rawPropositions, item);
      if (propCheck.issues.length) {
        issues.push(...propCheck.issues);
        return;
      }
      let relations = [];
      if (rawRelations.length) {
        const relCheck = validateRelations(rawRelations, propCheck.normalized);
        if (relCheck.issues.length) {
          issues.push(...relCheck.issues);
          return;
        }
        relations = relCheck.normalized;
      } else if (!declareNoRelation) {
        issues.push(issue('VALIDATION_EMPTY_RELATION_NOT_DECLARED', {
          field: `items[itemId=${item.id}].declareNoRelation`, detail: '无关系时须显式声明 declareNoRelation=true 并给出理由（≥10 字）'
        }));
        return;
      } else if (noRelationReason.length < 10) {
        issues.push(issue('VALIDATION_REASON_TOO_SHORT', {
          field: `items[itemId=${item.id}].noRelationReason`, minLength: 10, actualLength: noRelationReason.length
        }));
        return;
      }
      prepared.push({ item, propositions: propCheck.normalized, relations });
    });
    if (issues.length) {
      return reply(422, fail(422, issues[0].bizCode, '标准答案版本入参校验失败', { issues }));
    }

    const created = prepared.map(entry => {
      const existing = practice.standardAnswers.filter(rs => rs.itemId === entry.item.id);
      const versionNo = existing.reduce((max, rs) => Math.max(max, rs.versionNo), 0) + 1;
      const resultSetId = nextId('resultSet');
      practice.standardAnswers = practice.standardAnswers.filter(rs => rs.itemId !== entry.item.id);
      practice.standardAnswers.push({
        id: resultSetId,
        itemId: entry.item.id,
        versionNo,
        source,
        status: 'LOCKED',
        reusedFromTaskDocumentId: source === 'REUSED_RESULT' ? 9101 : null,
        confirmedBy: 11,
        confirmedAt: nowIso(),
        propositions: entry.propositions.map(p => ({ ...p })),
        relations: entry.relations.map(r => ({ ...r, endpoints: r.endpoints.map(e => ({ ...e })) }))
      });
      return {
        itemId: entry.item.id,
        resultSetId,
        versionNo,
        propositionCount: entry.propositions.length,
        relationCount: entry.relations.length
      };
    });
    practice.standardSource = source;
    practice.updatedAt = nowIso();
    practice.version += 1;
    const maxVersionNo = created.reduce((max, entry) => Math.max(max, entry.versionNo), 0);
    return reply(200, ok({
      practiceId: practice.practiceId,
      versionNo: maxVersionNo,
      source,
      sourceRef,
      items: created
    }));
  }),

  /* 6. 发布（幂等 scope PRACTICE_PUBLISH） */
  route('POST', /^\/teaching\/practices\/([^/]+)\/publish$/, ({ args, data, headers }) => {
    const practice = findPractice(args[0]);
    if (!practice) return notFoundPractice(args[0]);
    const { key, error } = requireIdempotencyKey(data, headers);
    if (error) return error;
    const s = ensureState();
    const idemKey = `${practice.practiceId}:${key}`;
    const existing = s.idempotency[idemKey];
    if (existing) {
      return reply(200, ok({ ...clone(existing), replayed: true }));
    }
    if (practice.status === 'PUBLISHED') {
      return reply(409, fail(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', '练习已发布', {
        reason: 'ALREADY_PUBLISHED', status: practice.status
      }));
    }
    if (practice.status === 'ARCHIVED') {
      return reply(409, fail(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', '练习已归档', {
        reason: 'PRACTICE_ARCHIVED', status: practice.status
      }));
    }
    if (!practice.items.length) {
      return reply(409, fail(409, 'CONFLICT_DRAFT_NOT_FOUND', '练习缺少题目，不能发布', {
        reason: 'ITEMS_MISSING', practiceId: practice.practiceId
      }));
    }
    const missingItemIds = practice.items
      .filter(item => !lockedStandardAnswerFor(practice, item.id))
      .map(item => item.id);
    if (missingItemIds.length) {
      return reply(409, fail(409, 'CONFLICT_DRAFT_NOT_FOUND', '标准答案版本未确认，不能发布（UC-16 步骤 3）', {
        reason: 'ANSWER_VERSION_NOT_CONFIRMED', practiceId: practice.practiceId, missingItemIds
      }));
    }
    if (!practice.deadlineAt) {
      return reply(422, fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', '发布前须设置截止时间', {
        issues: [issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'deadlineAt', detail: '发布前须设置截止时间' })]
      }));
    }
    if (new Date(practice.deadlineAt).getTime() <= Date.now()) {
      return reply(409, fail(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', '截止时间已过，不能发布', {
        reason: 'DEADLINE_PASSED', deadlineAt: practice.deadlineAt
      }));
    }
    const publicationId = nextId('publication');
    practice.status = 'PUBLISHED';
    practice.publishedBy = 11;
    practice.publishedAt = nowIso();
    practice.updatedAt = practice.publishedAt;
    practice.version += 1;
    practice.publications.push({ id: publicationId, publishedAt: practice.publishedAt, deadlineAt: practice.deadlineAt });
    const dto = {
      ...toPracticeDTO(practice),
      entryEnabled: true,
      replayed: false,
      snapshotHash: 'a'.repeat(64),
      publicationId
    };
    s.idempotency[idemKey] = dto;
    return reply(200, ok(dto));
  }),

  /* 7. 下架 */
  route('POST', /^\/teaching\/practices\/([^/]+)\/unpublish$/, ({ args }) => {
    const practice = findPractice(args[0]);
    if (!practice) return notFoundPractice(args[0]);
    if (practice.status !== 'PUBLISHED') {
      return reply(409, fail(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', '仅已发布练习可下架', {
        reason: 'NOT_PUBLISHED', status: practice.status, allowedFrom: ['PUBLISHED']
      }));
    }
    practice.status = 'UNPUBLISHED';
    practice.updatedAt = nowIso();
    practice.version += 1;
    return reply(200, ok(toPracticeDTO(practice)));
  }),

  /* 8. 归档 */
  route('POST', /^\/teaching\/practices\/([^/]+)\/archive$/, ({ args }) => {
    const practice = findPractice(args[0]);
    if (!practice) return notFoundPractice(args[0]);
    if (['DRAFT', 'UNPUBLISHED'].indexOf(practice.status) < 0) {
      return reply(409, fail(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', '仅草稿或已下架练习可归档', {
        reason: 'MUST_UNPUBLISH_FIRST', status: practice.status, allowedFrom: ['DRAFT', 'UNPUBLISHED']
      }));
    }
    practice.status = 'ARCHIVED';
    practice.updatedAt = nowIso();
    practice.version += 1;
    return reply(200, ok(toPracticeDTO(practice)));
  }),

  /* 9. 学生作答提交（一次一道题；幂等按内容哈希） */
  route('POST', /^\/teaching\/practices\/([^/]+)\/submissions$/, ({ args, data }) => {
    const practice = findPractice(args[0]);
    if (!practice) return notFoundPractice(args[0]);
    if (practice.status !== 'PUBLISHED') {
      return reply(409, fail(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', '练习未发布或已下架，不能提交', {
        reason: 'PRACTICE_NOT_PUBLISHED', status: practice.status
      }));
    }
    const body = data && typeof data === 'object' ? data : {};
    const late = Boolean(practice.deadlineAt) && Date.now() > new Date(practice.deadlineAt).getTime();
    if (late && practice.allowLateSubmit !== true) {
      return reply(409, fail(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', '已过截止时间且不允许逾期提交', {
        reason: 'PAST_DEADLINE', deadlineAt: practice.deadlineAt
      }));
    }
    let item = null;
    if (body.itemId !== undefined && body.itemId !== null) {
      item = practice.items.find(it => it.id === Number(body.itemId)) || null;
      if (!item) {
        return reply(422, fail(422, 'VALIDATION_TARGET_UNKNOWN', `题目 ${body.itemId} 不属本练习`, {
          issues: [issue('VALIDATION_TARGET_UNKNOWN', { field: 'itemId', detail: `题目 ${body.itemId} 不属本练习` })]
        }));
      }
    } else if (practice.items.length === 1) {
      item = practice.items[0];
    } else {
      return reply(422, fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', '多题练习须指定 itemId（一次提交一道题）', {
        issues: [issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'itemId', detail: '多题练习须指定 itemId' })]
      }));
    }
    const s = ensureState();
    const attempts = s.submissions.filter(sub => sub.practiceId === practice.practiceId
      && sub.itemId === item.id && sub.studentId === 21);
    if (attempts.length >= practice.attemptLimit) {
      return reply(409, fail(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', '已达最大可重做次数', {
        reason: 'MAX_ATTEMPTS_REACHED', maxAttempts: practice.attemptLimit, attempts: attempts.length, itemId: item.id
      }));
    }
    const standardAnswer = lockedStandardAnswerFor(practice, item.id);
    if (!standardAnswer) {
      return reply(409, fail(409, 'CONFLICT_DRAFT_NOT_FOUND', '标准答案版本未确认，不能提交', {
        reason: 'ANSWER_VERSION_NOT_CONFIRMED', practiceId: practice.practiceId, itemId: item.id
      }));
    }
    const rawPropositions = Array.isArray(body.propositions) ? body.propositions : [];
    const rawRelations = Array.isArray(body.relations) ? body.relations : [];
    if (!rawPropositions.length) {
      return reply(422, fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', '空答案不可提交', {
        issues: [issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'propositions', detail: '至少 1 条命题' })]
      }));
    }
    const propCheck = validatePropositions(rawPropositions, item);
    if (propCheck.issues.length) {
      return reply(422, fail(422, propCheck.issues[0].bizCode, '作答命题校验失败', { issues: propCheck.issues }));
    }
    const declareNoRelation = body.declareNoRelation === true;
    const noRelationReason = typeof body.noRelationReason === 'string' ? body.noRelationReason.trim() : '';
    let relations = [];
    if (rawRelations.length) {
      const relCheck = validateRelations(rawRelations, propCheck.normalized);
      if (relCheck.issues.length) {
        return reply(422, fail(422, relCheck.issues[0].bizCode, '作答关系校验失败', {
          issues: relCheck.issues, warnings: []
        }));
      }
      relations = relCheck.normalized;
    } else if (!declareNoRelation) {
      return reply(422, fail(422, 'VALIDATION_EMPTY_RELATION_NOT_DECLARED', '无关系时须显式声明并给出理由', {
        issues: [issue('VALIDATION_EMPTY_RELATION_NOT_DECLARED', { field: 'declareNoRelation', detail: '无关系时须显式声明 declareNoRelation=true 并给出理由（≥10 字）' })]
      }));
    } else if (noRelationReason.length < 10) {
      return reply(422, fail(422, 'VALIDATION_REASON_TOO_SHORT', '“无关系声明”理由去空白后至少 10 字', {
        issues: [issue('VALIDATION_REASON_TOO_SHORT', {
          field: 'noRelationReason', minLength: 10, actualLength: noRelationReason.length
        })]
      }));
    }

    const answer = { propositions: propCheck.normalized, relations, declareNoRelation, noRelationReason };
    const hash = contentHash(answer.propositions, answer.relations);
    const latest = attempts[attempts.length - 1] || null;
    if (latest && latest.contentHash === hash) {
      return reply(200, ok(toSubmissionDTO(latest, { replayed: true })));
    }
    const comparisonId = nextId('submission');
    const record = buildSubmissionRecord(comparisonId, practice.practiceId, item.id, 21, attempts.length + 1, standardAnswer, answer);
    record.contentHash = hash;
    record.timeSpentSeconds = Number.isInteger(Number(body.timeSpentSeconds)) ? Number(body.timeSpentSeconds) : null;
    s.submissions.push(record);
    return reply(200, ok(toSubmissionDTO(record, { replayed: false })));
  }),

  /* 10. 作答列表 */
  route('GET', /^\/teaching\/practices\/([^/]+)\/submissions$/, ({ args }) => {
    const practice = findPractice(args[0]);
    if (!practice) return notFoundPractice(args[0]);
    const s = ensureState();
    const items = s.submissions
      .filter(sub => sub.practiceId === practice.practiceId)
      .map(sub => toSubmissionDTO(sub));
    return reply(200, ok({ items, total: items.length }));
  }),

  /* 11. 教师复评（双轨） */
  route('POST', /^\/teaching\/submissions\/([^/]+)\/reviews$/, ({ args, data }) => {
    const s = ensureState();
    const submissionId = Number(args[0]);
    const record = s.submissions.find(sub => sub.comparisonId === submissionId) || null;
    if (!record) {
      return reply(404, fail(404, 'NOT_FOUND_TASK', '提交不存在或无权访问', {
        resource: 'TEACHING_SUBMISSION', id: submissionId
      }));
    }
    const body = data && typeof data === 'object' ? data : {};
    const verdict = String(body.verdict || '').toUpperCase();
    if (['CORRECT', 'PARTIAL', 'INCORRECT'].indexOf(verdict) < 0) {
      return reply(422, fail(422, 'VALIDATION_ACTION_NOT_ALLOWED', '复评结论须为 CORRECT / PARTIAL / INCORRECT', {
        issues: [issue('VALIDATION_ACTION_NOT_ALLOWED', {
          field: 'verdict', detail: '复评结论须为 CORRECT / PARTIAL / INCORRECT', action: verdict || null
        })]
      }));
    }
    let score = null;
    if (body.score !== undefined && body.score !== null) {
      const n = Number(body.score);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        return reply(422, fail(422, 'VALIDATION_OUT_OF_RANGE', '分数须为 0–100 的数值', {
          issues: [issue('VALIDATION_OUT_OF_RANGE', { field: 'score', detail: '0–100' })]
        }));
      }
      score = Math.round(n * 100) / 100;
    }
    const itemVerdicts = [];
    if (body.itemVerdicts !== undefined && body.itemVerdicts !== null) {
      if (!Array.isArray(body.itemVerdicts)) {
        return reply(422, fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', 'itemVerdicts 须为数组', {
          issues: [issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'itemVerdicts', detail: '须为数组' })]
        }));
      }
      const bad = body.itemVerdicts.findIndex(entry => !entry || typeof entry.itemKey !== 'string' || entry.itemKey === ''
        || ['CORRECT', 'INCORRECT'].indexOf(String(entry.verdict || '').toUpperCase()) < 0);
      if (bad >= 0) {
        return reply(422, fail(422, 'VALIDATION_ACTION_NOT_ALLOWED', '条目结论须为 CORRECT / INCORRECT 且带 itemKey', {
          issues: [issue('VALIDATION_ACTION_NOT_ALLOWED', {
            field: `itemVerdicts[${bad}].verdict`, detail: '条目结论须为 CORRECT / INCORRECT 且带 itemKey'
          })]
        }));
      }
      body.itemVerdicts.forEach(entry => {
        itemVerdicts.push({
          itemKey: entry.itemKey,
          verdict: String(entry.verdict).toUpperCase(),
          knowledgePoint: typeof entry.knowledgePoint === 'string' ? entry.knowledgePoint : null
        });
      });
    }
    const comment = typeof body.comment === 'string' ? body.comment.slice(0, 2000) : null;
    const machineItems = (record.machineDiff && Array.isArray(record.machineDiff.items)) ? record.machineDiff.items : [];
    const reviewId = nextId('review');
    const createdAt = nowIso();
    const review = {
      id: reviewId,
      comparisonId: record.comparisonId,
      reviewerId: 11,
      score,
      grade: verdict,
      comment,
      adjustments: {
        itemVerdicts,
        machineItemCount: machineItems.length,
        machineItemKeys: machineItems.map(it => `${it.objectKind}:${it.standardCode || it.studentCode}`),
        granularity: clone(record.granularity),
        blocking: false,
        judged: false
      },
      createdAt
    };
    record.reviewStatus = 'REVIEWED';
    record.teacherScore = score;
    record.teacherGrade = verdict;
    record.teacherComment = comment;
    record.reviewedAt = createdAt;
    record.latestReview = review;
    return reply(200, ok({
      ...clone(review),
      submissionId: record.comparisonId,
      practiceId: record.practiceId,
      itemId: record.itemId,
      studentId: record.studentId,
      machineConclusion: {
        blocking: false,
        judged: false,
        diffCount: machineItems.length,
        summary: record.machineDiff.summary,
        knowledgePoints: record.machineDiff.knowledgePoints,
        granularity: clone(record.granularity)
      },
      reviewStatus: 'REVIEWED'
    }));
  }),

  /* 13. 统计导出（CSV/PDF；不进生产导出入口） */
  route('GET', /^\/teaching\/practices\/([^/]+)\/stats\/export$/, ({ args, params }) => {
    const practice = findPractice(args[0]);
    if (!practice) return notFoundPractice(args[0]);
    const format = String((params && params.format) || '').trim().toUpperCase();
    if (['CSV', 'PDF'].indexOf(format) < 0) {
      return reply(422, fail(422, 'VALIDATION_UNSUPPORTED_FORMAT', '教学统计导出仅支持 CSV / PDF', {
        issues: [issue('VALIDATION_UNSUPPORTED_FORMAT', { field: 'format', detail: '导出格式仅支持 CSV / PDF' })]
      }));
    }
    const stats = buildStats(practice);
    const filename = 'teaching-practice-' + practice.practiceId + '-stats.' + format.toLowerCase();
    const content = format === 'CSV'
      ? '\ufeff' + statsCsv(stats)
      : '%PDF-1.4\n% mock 教学统计导出占位（仅联调/演示，不作验收证据）\n% practiceId='
        + practice.practiceId + '\n';
    return reply(200, ok({
      practiceId: practice.practiceId,
      format,
      filename,
      contentType: format === 'CSV' ? 'text/csv; charset=utf-8' : 'application/pdf',
      content
    }));
  }),

  /* 12. 四维统计 */
  route('GET', /^\/teaching\/practices\/([^/]+)\/stats$/, ({ args }) => {
    const practice = findPractice(args[0]);
    if (!practice) return notFoundPractice(args[0]);
    return reply(200, ok(buildStats(practice)));
  }),

  /* 14. 针对性练习（薄弱知识点 → 新练习草稿） */
  route('POST', /^\/teaching\/practices\/([^/]+)\/targeted-practices$/, ({ args, data }) => {
    const practice = findPractice(args[0]);
    if (!practice) return notFoundPractice(args[0]);
    const body = data && typeof data === 'object' ? data : {};
    const issues = [];
    if (!trimmed(body.title)) issues.push(issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'title', detail: '缺少必填字段 title' }));
    if (typeof body.sourceText !== 'string' || body.sourceText === '') {
      issues.push(issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'sourceText', detail: '缺少必填字段 sourceText' }));
    }
    const attemptLimit = body.maxAttempts === undefined || body.maxAttempts === null
      ? practice.attemptLimit
      : Number(body.maxAttempts);
    if (!Number.isInteger(attemptLimit) || attemptLimit < 1 || attemptLimit > 9) {
      issues.push(issue('VALIDATION_OUT_OF_RANGE', { field: 'maxAttempts', detail: '可重做次数须为 1–9 的整数' }));
    }
    if (body.deadlineAt !== undefined && body.deadlineAt !== null && body.deadlineAt !== '') {
      const parsed = new Date(body.deadlineAt).getTime();
      if (!Number.isFinite(parsed) || parsed <= Date.now()) {
        issues.push(issue('VALIDATION_OUT_OF_RANGE', { field: 'deadlineAt', detail: '截止时间须晚于当前时间（ISO 8601）' }));
      }
    }
    if (issues.length) {
      return reply(422, fail(422, issues[0].bizCode, '针对性练习入参校验失败', { issues }));
    }
    const stats = buildStats(practice);
    const weak = stats.dimensions.knowledgePoints.filter(k => k.level === 'WEAK').map(k => k.knowledgePoint);
    const practiceId = nextId('practice');
    const now = nowIso();
    const created = {
      id: practiceId,
      practiceId,
      classId: practice.classId,
      title: trimmed(body.title).slice(0, 128),
      description: typeof body.description === 'string'
        ? body.description
        : `针对性练习（来源练习 ${practice.practiceId}）`,
      guidelineVersionId: practice.guidelineVersionId,
      standardSource: 'TEACHER_NEW',
      status: 'DRAFT',
      answerPolicy: practice.answerPolicy,
      deadlineAt: body.deadlineAt || null,
      attemptLimit,
      allowLateSubmit: practice.allowLateSubmit,
      passScore: practice.passScore,
      statsConfig: clone(practice.statsConfig),
      createdBy: 11,
      publishedBy: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
      items: [buildItem(nextId('item'), practiceId, 1, body.sourceText)],
      standardAnswers: [],
      publications: []
    };
    ensureState().practices.unshift(created);
    return reply(200, ok({
      ...toDetailDTO(created, { teacherView: true }),
      sourcePracticeId: practice.practiceId,
      targetedKnowledgePointIds: Array.isArray(body.knowledgePointIds) && body.knowledgePointIds.length
        ? body.knowledgePointIds.map(Number)
        : weak
    }));
  }),

  /* 4. 练习详情（放最后，避免吞掉子路径） */
  route('GET', /^\/teaching\/practices\/([^/]+)$/, ({ args }) => {
    const practice = findPractice(args[0]);
    if (!practice) return notFoundPractice(args[0]);
    const s = ensureState();
    const mine = s.submissions.filter(sub => sub.practiceId === practice.practiceId && sub.studentId === 21);
    // mock 无鉴权上下文：统一按教师视角下发（`viewerRole:'teacher'` + `standardAnswers` 可见）；
    // 真实后端按 `viewerRole` 与 `answerPolicy`（NEVER/AFTER_SUBMIT/AFTER_DEADLINE）决定标准答案可见性。
    const dto = toDetailDTO(practice, {
      teacherView: true,
      mySubmissions: mine.map(sub => toSubmissionDTO(sub))
    });
    return reply(200, ok(dto));
  })
];
