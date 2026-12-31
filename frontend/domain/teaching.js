/**
 * 教学领域模型（P4 T18；F6；**契约以 `docs/specs/backend-modules.md` §2.2(g)/§10 冻结字段为准**）
 *
 * 本模块只做**视图模型归一化与本地预检**，不判定对错、不自动比对、不计算差异度：
 * - 机器差异（`machineDiff`）只**列出差异条目**（`diffType`/`objectKind`/`suggestion`/`detail`/`pattern`），
 *   不给“对/错”结论（BR-77）；`blocking`/`judged` 恒 `false`；
 * - 教师复评（`verdict`/`score`/`comment`/`itemVerdicts`）是人工轨道，与机器差异**双轨并存**（BR-79），
 *   前端只展示、不互相覆盖；
 * - 教学角色（`teacher`/`student`）与生产四角色隔离，学生端不展示生产入口（D-11/D-12、BR-69/BR-73）；
 * - 字段口径按冻结 DTO（`TeachingPracticeDTO`/`TeachingPracticeDetailDTO`/`TeachingSubmissionDTO`/
 *   `TeachingReviewDTO`/`GET …/stats` 响应），缺失字段降级为 `null`/`[]`，不推断、不补默认业务值；
 * - 字符索引口径与生产一致：UTF-16 码元闭开区间 `[start,end)`（复用 `domain/charIndex.js`）。
 */
import { isValidRange, rangesOverlap, utf16Length } from './charIndex.js';

/* ---------------------------------------------------------------------------
 * 常量与文案
 * ------------------------------------------------------------------------- */

/** 教学角色（与生产四角色隔离） */
export const TEACHING_ROLES = ['teacher', 'student'];

/** 角色展示名 */
export const TEACHING_ROLE_TEXT = { teacher: '教师', student: '学生' };

/** 教学/生产隔离说明（D-11/D-12、BR-69/BR-73/BR-76） */
export const TEACHING_ISOLATION_NOTE = '教学练习与生产标注数据物理隔离：学生不得进入生产任务，练习数据默认不回流正式数据集。';

/** 机器差异说明（BR-77：只列差异、不判对错） */
export const MACHINE_DIFF_NOTE = '机器只列出差异条目，不判定对错；是否算错由教师复评认定。';

/** 练习状态（`teaching_exercises.status`，冻结 5 值） */
export const PRACTICE_STATUS_TEXT = {
  DRAFT: { label: '草稿', cls: 'amber' },
  PUBLISHED: { label: '已发布', cls: 'green' },
  UNPUBLISHED: { label: '已下架', cls: 'red' },
  EXPIRED: { label: '已过期', cls: 'amber' },
  ARCHIVED: { label: '已归档', cls: '' }
};

/** 标准答案来源（冻结 2 值：教师新标 / 复用已裁定结果） */
export const STANDARD_SOURCE_TEXT = {
  TEACHER_NEW: { label: '教师新标', cls: 'amber' },
  REUSED_RESULT: { label: '复用已裁定结果', cls: 'blue' }
};

/** 标准答案内容来源（`teaching_result_sets.source`） */
export const CONTENT_SOURCE_TEXT = {
  TEACHER: '教师新标',
  REUSED_RESULT: '复用已裁定结果',
  ANNOTATOR: '标注员作答',
  STUDENT: '学生作答'
};

/** 答案公开策略（冻结 3 值） */
export const ANSWER_POLICY_TEXT = {
  NEVER: '始终不公开',
  AFTER_SUBMIT: '提交后可见',
  AFTER_DEADLINE: '截止后可见'
};

/** 题型（冻结 2 值） */
export const ITEM_TYPE_TEXT = {
  FULL: '整题作答（命题+关系）',
  PROPOSITION_ONLY: '仅命题'
};

/** 难度（冻结 3 值） */
export const DIFFICULTY_TEXT = { EASY: '易', MEDIUM: '中', HARD: '难' };

/** 机器差异类别（按 `objectKind:diffType` 组合；只描述差异，不含对错） */
export const DIFF_KIND_TEXT = {
  'PROPOSITION:PROPOSITION_BOUNDARY': '命题区间不一致',
  'PROPOSITION:PROPOSITION_LABEL': '命题要素类型不一致',
  'PROPOSITION:MISSING': '缺少命题',
  'PROPOSITION:EXTRA': '多出命题',
  'RELATION:RELATION_TYPE': '关系类型不一致',
  'RELATION:RELATION_DIRECTION': '关系方向相反',
  'RELATION:RELATION_NESTING': '关系嵌套结构不一致',
  'RELATION:MISSING': '缺少关系',
  'RELATION:EXTRA': '多出关系'
};

/** 机器差异 `pattern`（典型错误归类，非对错结论） */
export const DIFF_PATTERN_TEXT = { 'S/M_CONFUSION': 'S/M 混淆' };

/** 关系类型枚举（与生产一致：S/A/J/M/I） */
export const RELATION_TYPE_CODES = ['S', 'A', 'M', 'J', 'I'];

/** 提交结果集状态（`teaching_result_sets.status`） */
export const SUBMISSION_STATUS_TEXT = {
  SUBMITTED: { label: '已提交', cls: 'blue' },
  LOCKED: { label: '已锁定（标准答案）', cls: 'amber' }
};

/** 复评状态（`teaching_comparisons.review_status`） */
export const REVIEW_STATUS_TEXT = {
  PENDING: { label: '待复评', cls: 'amber' },
  REVIEWED: { label: '已复评', cls: 'green' }
};

/** 教师复评结论（冻结 3 值 `verdict` → `teaching_reviews.grade`） */
export const REVIEW_VERDICTS = [
  { value: 'CORRECT', label: '正确' },
  { value: 'PARTIAL', label: '部分正确' },
  { value: 'INCORRECT', label: '不正确' }
];

/** 逐条目复评结论（冻结 2 值 `itemVerdicts[].verdict`） */
export const ITEM_VERDICTS = [
  { value: 'CORRECT', label: '认定正确' },
  { value: 'INCORRECT', label: '认定错误' }
];

/** 教学统计导出格式（仅 CSV/PDF，不进生产导出入口） */
export const TEACHING_EXPORT_FORMATS = ['CSV', 'PDF'];

/** 单次组卷题目数上限（后端校验 `items.length <= 20`） */
export const MAX_ITEMS_PER_PRACTICE = 20;

/** 可重做次数上限（后端 `maxAttempts` 1–9） */
export const MAX_ATTEMPTS_LIMIT = 9;

/** 标题长度上限（后端 `title` ≤128） */
export const TITLE_MAX_LENGTH = 128;

/* ---------------------------------------------------------------------------
 * 小工具
 * ------------------------------------------------------------------------- */

function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function intOrNull(value) {
  const n = finiteNumber(value);
  return n === null || !Number.isInteger(n) ? null : n;
}

function textOf(value) {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : String(value);
}

function pickFirst(source, keys) {
  if (!source || typeof source !== 'object') return undefined;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (source[key] !== undefined && source[key] !== null) return source[key];
  }
  return undefined;
}

function listOf(value) {
  return Array.isArray(value) ? value.filter(item => item && typeof item === 'object') : [];
}

function upper(value) {
  const s = textOf(value).trim();
  return s ? s.toUpperCase() : '';
}

/* ---------------------------------------------------------------------------
 * 展示文案
 * ------------------------------------------------------------------------- */

/** 练习状态展示（未知值原样返回） */
export function practiceStatusText(status) {
  const key = upper(status);
  if (!key) return { label: '未知状态', cls: '' };
  return PRACTICE_STATUS_TEXT[key] || { label: textOf(status), cls: '' };
}

/** 标准答案来源展示（未知值原样返回） */
export function standardSourceText(source) {
  const key = upper(source);
  if (!key) return { label: '未标记来源', cls: '' };
  return STANDARD_SOURCE_TEXT[key] || { label: textOf(source), cls: '' };
}

/** 答案公开策略展示 */
export function answerPolicyText(policy) {
  const key = upper(policy);
  if (!key) return '未声明';
  return ANSWER_POLICY_TEXT[key] || textOf(policy);
}

/** 题型展示 */
export function itemTypeText(itemType) {
  const key = upper(itemType);
  if (!key) return '—';
  return ITEM_TYPE_TEXT[key] || textOf(itemType);
}

/** 难度展示 */
export function difficultyText(difficulty) {
  const key = upper(difficulty);
  if (!key) return '—';
  return DIFFICULTY_TEXT[key] || textOf(difficulty);
}

/** 机器差异类别展示（`diffType` + `objectKind`；未知值原样返回） */
export function diffKindText(diffType, objectKind = '') {
  const kind = upper(diffType);
  const object = upper(objectKind);
  if (!kind) return '其他差异';
  const composite = object ? DIFF_KIND_TEXT[`${object}:${kind}`] : undefined;
  if (composite) return composite;
  const hits = Object.keys(DIFF_KIND_TEXT)
    .filter(key => key.endsWith(`:${kind}`))
    .map(key => DIFF_KIND_TEXT[key]);
  return hits.length === 1 ? hits[0] : textOf(diffType);
}

/** 典型错误归类展示（`pattern`，如 `S/M_CONFUSION`） */
export function diffPatternText(pattern) {
  const key = upper(pattern);
  if (!key) return '未归类';
  return DIFF_PATTERN_TEXT[key] || textOf(pattern);
}

/** 提交结果集状态展示 */
export function submissionStatusText(status) {
  const key = upper(status);
  if (!key) return { label: '未知状态', cls: '' };
  return SUBMISSION_STATUS_TEXT[key] || { label: textOf(status), cls: '' };
}

/** 复评状态展示 */
export function reviewStatusText(reviewStatus) {
  const key = upper(reviewStatus);
  if (!key) return { label: '未知状态', cls: '' };
  return REVIEW_STATUS_TEXT[key] || { label: textOf(reviewStatus), cls: '' };
}

/** 教师复评结论展示（`verdict`/`grade`） */
export function reviewVerdictText(verdict) {
  const key = upper(verdict);
  if (!key) return '未给出结论';
  const hit = REVIEW_VERDICTS.find(item => item.value === key);
  return hit ? hit.label : textOf(verdict);
}

/** 逐条目复评结论展示 */
export function itemVerdictText(verdict) {
  const key = upper(verdict);
  if (!key) return '未认定';
  const hit = ITEM_VERDICTS.find(item => item.value === key);
  return hit ? hit.label : textOf(verdict);
}

/** 是否已发布（学生端只对已发布练习开放作答，UC-17 前置） */
export function isPublished(status) {
  return upper(status) === 'PUBLISHED';
}

/** 学生端入口是否可用（`entryEnabled` 由服务端下发；缺失按 `status==='PUBLISHED'` 降级） */
export function entryEnabledOf(practice) {
  const src = practice && typeof practice === 'object' ? practice : {};
  if (src.entryEnabled === true || src.entryEnabled === false) return src.entryEnabled === true;
  return isPublished(src.status);
}

/** 关系类型端点键（用于展示） */
export function endpointsText(endpoints) {
  return listOf(endpoints)
    .map(ep => `${upper(ep.kind) || 'PROPOSITION'}:${textOf(ep.ref)}`)
    .join(' , ');
}

/* ---------------------------------------------------------------------------
 * 归一化：班级 / 练习 / 题目 / 标准答案
 * ------------------------------------------------------------------------- */

/**
 * 教学班级（只读镜像）归一化。
 * @param {object} raw `{classId, externalClassId, className, term, memberRole}`
 * @returns {object}
 */
export function normalizeClass(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const memberRole = textOf(pickFirst(src, ['memberRole', 'role']));
  return {
    classId: finiteNumber(pickFirst(src, ['classId', 'id'])),
    externalClassId: textOf(pickFirst(src, ['externalClassId', 'external_class_id'])),
    className: textOf(pickFirst(src, ['className', 'name'])),
    term: pickFirst(src, ['term']) === undefined ? null : textOf(src.term),
    memberRole,
    memberRoleText: TEACHING_ROLE_TEXT[memberRole] || memberRole || '—'
  };
}

/**
 * 题目归一化（`teaching_exercise_items` 行 + 临时副本原文 `copyText`）。
 * @param {Array} rawItems
 * @returns {Array<object>}
 */
export function normalizeItems(rawItems) {
  return listOf(rawItems).map((it, index) => ({
    itemId: finiteNumber(pickFirst(it, ['id', 'itemId'])),
    exerciseId: finiteNumber(pickFirst(it, ['exerciseId'])),
    seqNo: finiteNumber(pickFirst(it, ['seqNo'])) ?? (index + 1),
    itemType: upper(pickFirst(it, ['itemType'])) || 'FULL',
    itemTypeText: itemTypeText(pickFirst(it, ['itemType'])),
    sourceDocumentId: finiteNumber(pickFirst(it, ['sourceDocumentId'])),
    copyText: textOf(pickFirst(it, ['copyText', 'sourceText'])),
    textLengthUtf16: finiteNumber(pickFirst(it, ['textLengthUtf16', 'textLength'])),
    rangeStart: finiteNumber(pickFirst(it, ['rangeStart'])),
    rangeEnd: finiteNumber(pickFirst(it, ['rangeEnd'])),
    difficulty: upper(pickFirst(it, ['difficulty'])) || '',
    difficultyText: difficultyText(pickFirst(it, ['difficulty'])),
    score: finiteNumber(pickFirst(it, ['score'])),
    suggestedSeconds: finiteNumber(pickFirst(it, ['suggestedSeconds'])),
    version: finiteNumber(pickFirst(it, ['version']))
  }));
}

/**
 * 命题归一化（与生产同构：`propCode/start/end/text/primaryTypeId/secondaryTypeId`）。
 * 冻结 DTO 用类型 **id**（非 code），展示码由指南类型目录解析（见 `resolveTypeCode`）。
 * @param {Array} rawPropositions
 * @returns {Array<object>}
 */
export function normalizePropositions(rawPropositions) {
  return listOf(rawPropositions).map((p, index) => ({
    propCode: textOf(pickFirst(p, ['propCode', 'prop_code', 'code'])) || ('p' + (index + 1)),
    text: textOf(pickFirst(p, ['text', 'content'])),
    start: finiteNumber(pickFirst(p, ['start', 'startIndex'])),
    end: finiteNumber(pickFirst(p, ['end', 'endIndex'])),
    primaryTypeId: intOrNull(pickFirst(p, ['primaryTypeId'])),
    secondaryTypeId: intOrNull(pickFirst(p, ['secondaryTypeId']))
  }));
}

/**
 * 关系归一化（与生产同构：`relCode/typeCode/endpoints[{kind,ref}]`，嵌套端点 `kind='RELATION'`）。
 * @param {Array} rawRelations
 * @returns {Array<object>}
 */
export function normalizeRelations(rawRelations) {
  return listOf(rawRelations).map((r, index) => {
    const endpoints = listOf(r.endpoints).map(e => ({
      kind: upper(pickFirst(e, ['kind', 'endpointType'])) || 'PROPOSITION',
      ref: textOf(pickFirst(e, ['ref', 'propCode', 'relCode', 'key']))
    }));
    return {
      relCode: textOf(pickFirst(r, ['relCode', 'rel_code', 'code'])) || ('r' + (index + 1)),
      typeCode: upper(pickFirst(r, ['typeCode', 'type'])),
      dedupKey: textOf(pickFirst(r, ['dedupKey'])),
      endpoints
    };
  });
}

/**
 * 标准答案版本列表归一化（详情 DTO 的 `standardAnswers[]`，每题至多一个 `LOCKED` 版本）。
 * @param {*} raw `standardAnswers` 数组（或单个对象）
 * @returns {Array<object>}
 */
export function normalizeStandardAnswers(raw) {
  const list = Array.isArray(raw) ? listOf(raw) : (raw && typeof raw === 'object' ? [raw] : []);
  return list.map((entry, index) => {
    const source = upper(pickFirst(entry, ['source']));
    return {
      resultSetId: finiteNumber(pickFirst(entry, ['id', 'resultSetId'])) ?? finiteNumber(entry.resultSetId),
      itemId: finiteNumber(pickFirst(entry, ['itemId'])),
      versionNo: finiteNumber(pickFirst(entry, ['versionNo'])) ?? (index + 1),
      source,
      sourceText: standardSourceText(source),
      status: upper(pickFirst(entry, ['status'])),
      reusedFromTaskDocumentId: finiteNumber(pickFirst(entry, ['reusedFromTaskDocumentId'])),
      confirmedBy: finiteNumber(pickFirst(entry, ['confirmedBy'])),
      confirmedAt: pickFirst(entry, ['confirmedAt']) || null,
      propositions: normalizePropositions(entry.propositions),
      relations: normalizeRelations(entry.relations)
    };
  });
}

/**
 * 取某题目的标准答案版本（缺失返回 `null`，不推断）。
 * @param {Array<object>} standardAnswers `normalizeStandardAnswers` 结果
 * @param {number|null} itemId
 * @returns {object|null}
 */
export function pickStandardAnswerForItem(standardAnswers, itemId) {
  const list = Array.isArray(standardAnswers) ? standardAnswers : [];
  if (itemId === null || itemId === undefined) return list[0] || null;
  return list.find(ans => ans.itemId === itemId) || null;
}

/**
 * 练习视图模型（`TeachingPracticeDTO` / `TeachingPracticeDetailDTO`）。
 * @param {object} raw
 * @returns {object}
 */
export function normalizePractice(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const status = upper(pickFirst(src, ['status', 'practiceStatus'])) || 'DRAFT';
  const standardSource = upper(pickFirst(src, ['standardSource']));
  const answerPolicy = upper(pickFirst(src, ['answerPolicy']));
  const statsConfigRaw = src.statsConfig && typeof src.statsConfig === 'object' ? src.statsConfig : {};
  const items = normalizeItems(src.items);
  const standardAnswers = normalizeStandardAnswers(src.standardAnswers);
  return {
    practiceId: finiteNumber(pickFirst(src, ['practiceId', 'id', 'practice_id'])),
    classId: finiteNumber(pickFirst(src, ['classId', 'class_id'])),
    title: textOf(pickFirst(src, ['title', 'name'])),
    description: textOf(pickFirst(src, ['description', 'detail'])),
    status,
    statusText: practiceStatusText(status),
    entryEnabled: entryEnabledOf({ entryEnabled: src.entryEnabled, status }),
    guidelineVersionId: finiteNumber(pickFirst(src, ['guidelineVersionId', 'guideline_version_id'])),
    guidelineVersionNo: textOf(pickFirst(src, ['guidelineVersionNo', 'guideline_version_no'])),
    standardSource,
    standardSourceText: standardSourceText(standardSource),
    answerPolicy,
    answerPolicyText: answerPolicyText(answerPolicy),
    deadlineAt: pickFirst(src, ['deadlineAt', 'deadline_at']) || null,
    attemptLimit: finiteNumber(pickFirst(src, ['attemptLimit', 'maxAttempts', 'attempt_limit'])),
    allowLateSubmit: src.allowLateSubmit === true,
    passScore: finiteNumber(pickFirst(src, ['passScore', 'pass_score'])),
    statsConfig: {
      bestAttemptOnly: statsConfigRaw.bestAttemptOnly === undefined ? null : statsConfigRaw.bestAttemptOnly === true,
      weakThresholdPercent: finiteNumber(statsConfigRaw.weakThresholdPercent)
    },
    createdBy: finiteNumber(pickFirst(src, ['createdBy'])),
    publishedBy: finiteNumber(pickFirst(src, ['publishedBy'])),
    publishedAt: pickFirst(src, ['publishedAt']) || null,
    createdAt: pickFirst(src, ['createdAt']) || null,
    updatedAt: pickFirst(src, ['updatedAt']) || null,
    version: finiteNumber(pickFirst(src, ['version'])),
    // 详情附加（列表 DTO 无这些字段，降级为 [] / '' / null）
    items,
    standardAnswers,
    mySubmissions: listOf(src.mySubmissions).map(normalizeSubmission),
    viewerRole: textOf(pickFirst(src, ['viewerRole']))
  };
}

/* ---------------------------------------------------------------------------
 * 归一化：机器差异 / 差异度 / 提交 / 复评
 * ------------------------------------------------------------------------- */

/**
 * 机器差异条目归一化（BR-77：只列差异、不判对错；`blocking`/`judged` 恒 `false`）。
 * 冻结 DTO：`{blocking:false, judged:false, summary, items:[{id, comparisonId, diffType, objectKind,
 * standardObjectId, studentObjectId, knowledgePointId, suggestion, knowledgePoint, pattern, detail,
 * standardCode, studentCode}], knowledgePoints, alignment}`。
 * @param {*} rawDiff
 * @returns {object}
 */
export function normalizeMachineDiff(rawDiff) {
  const src = rawDiff && typeof rawDiff === 'object' && !Array.isArray(rawDiff) ? rawDiff : {};
  const rawItems = Array.isArray(rawDiff) ? listOf(rawDiff) : listOf(src.items);
  const items = rawItems.map((d, index) => {
    const diffType = upper(pickFirst(d, ['diffType', 'diff_type', 'kind'])) || '';
    const objectKind = upper(pickFirst(d, ['objectKind', 'object_kind'])) || '';
    const standardCode = textOf(pickFirst(d, ['standardCode']));
    const studentCode = textOf(pickFirst(d, ['studentCode']));
    return {
      diffId: pickFirst(d, ['id', 'diffId']) === undefined ? ('d' + (index + 1)) : pickFirst(d, ['id', 'diffId']),
      comparisonId: finiteNumber(pickFirst(d, ['comparisonId'])),
      diffType,
      objectKind,
      kindText: diffKindText(diffType, objectKind),
      /** 复评条目键：`objectKind:standardCode|studentCode`（与 `adjustments.machineItemKeys` 同构） */
      itemKey: `${objectKind || 'OBJECT'}:${standardCode || studentCode}`,
      standardCode,
      studentCode,
      standardObjectId: finiteNumber(pickFirst(d, ['standardObjectId'])),
      studentObjectId: finiteNumber(pickFirst(d, ['studentObjectId'])),
      knowledgePoint: textOf(pickFirst(d, ['knowledgePoint'])),
      knowledgePointId: finiteNumber(pickFirst(d, ['knowledgePointId'])),
      pattern: upper(pickFirst(d, ['pattern'])),
      patternText: diffPatternText(pickFirst(d, ['pattern'])),
      detail: textOf(pickFirst(d, ['detail'])),
      suggestion: textOf(pickFirst(d, ['suggestion'])),
      blocking: false,
      judged: false
    };
  });
  return {
    blocking: false,
    judged: false,
    summary: src.summary && typeof src.summary === 'object' ? src.summary : null,
    items,
    knowledgePoints: listOf(src.knowledgePoints),
    alignment: src.alignment && typeof src.alignment === 'object' ? src.alignment : null
  };
}

/**
 * 差异度提示归一化（`granularity`/`granularityHint`；`blocking` 恒 `false`，只提示不阻断）。
 * @param {*} raw
 * @returns {object}
 */
export function normalizeGranularity(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const report = value => {
    if (!value || typeof value !== 'object') return null;
    return {
      diffPercent: finiteNumber(pickFirst(value, ['diffPercent', 'propDiffPercent', 'relDiffPercent'])),
      thresholdPercent: finiteNumber(pickFirst(value, ['thresholdPercent'])) ?? 10,
      exceeded: value.exceeded === true,
      hintCode: pickFirst(value, ['hintCode']) || null,
      blocking: false
    };
  };
  return {
    blocking: false,
    thresholdPercent: finiteNumber(pickFirst(src, ['thresholdPercent'])) ?? 10,
    proposition: report(src.proposition),
    relation: report(src.relation)
  };
}

/**
 * 复评归一化（人工轨道；冻结 `TeachingReviewDTO` 字段：`grade` 即结论，`adjustments.itemVerdicts` 为逐项结论）。
 * @param {*} raw
 * @returns {object|null}
 */
export function normalizeReview(raw) {
  const src = raw && typeof raw === 'object' ? raw : null;
  if (!src) return null;
  const verdict = upper(pickFirst(src, ['grade', 'verdict']));
  const adjustments = src.adjustments && typeof src.adjustments === 'object' ? src.adjustments : {};
  const machineConclusionRaw = src.machineConclusion && typeof src.machineConclusion === 'object'
    ? src.machineConclusion
    : null;
  return {
    reviewId: finiteNumber(pickFirst(src, ['id', 'reviewId'])),
    comparisonId: finiteNumber(pickFirst(src, ['comparisonId'])),
    submissionId: finiteNumber(pickFirst(src, ['submissionId', 'comparisonId'])),
    practiceId: finiteNumber(pickFirst(src, ['practiceId'])),
    itemId: finiteNumber(pickFirst(src, ['itemId'])),
    studentId: finiteNumber(pickFirst(src, ['studentId'])),
    reviewerId: finiteNumber(pickFirst(src, ['reviewerId'])),
    score: finiteNumber(pickFirst(src, ['score'])),
    verdict,
    verdictText: reviewVerdictText(verdict),
    comment: textOf(pickFirst(src, ['comment'])),
    itemVerdicts: listOf(adjustments.itemVerdicts).map(it => {
      const value = upper(pickFirst(it, ['verdict']));
      return {
        itemKey: textOf(pickFirst(it, ['itemKey'])),
        verdict: value,
        verdictText: itemVerdictText(value),
        knowledgePoint: textOf(pickFirst(it, ['knowledgePoint']))
      };
    }),
    machineItemCount: finiteNumber(pickFirst(adjustments, ['machineItemCount'])) ?? 0,
    machineItemKeys: Array.isArray(adjustments.machineItemKeys) ? adjustments.machineItemKeys.map(textOf) : [],
    granularity: normalizeGranularity(adjustments.granularity),
    blocking: false,
    judged: false,
    machineConclusion: machineConclusionRaw
      ? {
          blocking: false,
          judged: false,
          diffCount: finiteNumber(pickFirst(machineConclusionRaw, ['diffCount'])) ?? 0,
          summary: machineConclusionRaw.summary || null,
          knowledgePoints: listOf(machineConclusionRaw.knowledgePoints),
          granularity: normalizeGranularity(machineConclusionRaw.granularity)
        }
      : null,
    reviewStatus: upper(pickFirst(src, ['reviewStatus'])) || 'REVIEWED',
    reviewedAt: pickFirst(src, ['createdAt', 'reviewedAt']) || null
  };
}

/**
 * 学生作答/提交归一化（冻结 `TeachingSubmissionDTO`：`id` = `comparisonId`；机器差异与复评双轨）。
 * @param {object} raw
 * @returns {object}
 */
export function normalizeSubmission(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const status = upper(pickFirst(src, ['status'])) || 'SUBMITTED';
  const reviewStatus = upper(pickFirst(src, ['reviewStatus']));
  const submissionId = finiteNumber(pickFirst(src, ['comparisonId', 'id', 'submissionId']));
  return {
    submissionId,
    comparisonId: finiteNumber(pickFirst(src, ['comparisonId'])) ?? submissionId,
    resultSetId: finiteNumber(pickFirst(src, ['resultSetId'])),
    practiceId: finiteNumber(pickFirst(src, ['practiceId'])),
    classId: finiteNumber(pickFirst(src, ['classId'])),
    itemId: finiteNumber(pickFirst(src, ['itemId'])),
    studentId: finiteNumber(pickFirst(src, ['studentId'])),
    attemptNo: finiteNumber(pickFirst(src, ['attemptNo'])),
    status,
    statusText: submissionStatusText(status),
    resultKind: textOf(pickFirst(src, ['resultKind'])),
    propositions: normalizePropositions(pickFirst(src, ['propositions'])),
    relations: normalizeRelations(src.relations),
    machineDiff: normalizeMachineDiff(pickFirst(src, ['machineDiff'])),
    granularity: normalizeGranularity(pickFirst(src, ['granularity', 'granularityHint'])),
    reviewStatus,
    reviewStatusText: reviewStatusText(reviewStatus),
    teacherScore: finiteNumber(pickFirst(src, ['teacherScore'])),
    teacherGrade: upper(pickFirst(src, ['teacherGrade'])),
    teacherComment: textOf(pickFirst(src, ['teacherComment'])),
    reviewedAt: pickFirst(src, ['reviewedAt']) || null,
    review: normalizeReview(pickFirst(src, ['latestReview', 'review'])),
    submittedAt: pickFirst(src, ['submittedAt', 'submitted_at', 'createdAt']) || null,
    replayed: src.replayed === true
  };
}

/* ---------------------------------------------------------------------------
 * 归一化：四维统计与口径
 * ------------------------------------------------------------------------- */

/**
 * 教学统计归一化（冻结 `GET …/stats` 响应：`dimensions` 四维 + `typicalErrors` + `granularityHints`）。
 * @param {*} raw
 * @returns {object}
 */
export function normalizeStats(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const dimensionsRaw = src.dimensions && typeof src.dimensions === 'object' ? src.dimensions : {};
  const participationRaw = dimensionsRaw.participation && typeof dimensionsRaw.participation === 'object'
    ? dimensionsRaw.participation
    : {};
  const scoreRaw = dimensionsRaw.scoreDistribution && typeof dimensionsRaw.scoreDistribution === 'object'
    ? dimensionsRaw.scoreDistribution
    : {};
  const declaredConfigRaw = src.declaredConfig && typeof src.declaredConfig === 'object' ? src.declaredConfig : {};
  const hintsRaw = src.granularityHints && typeof src.granularityHints === 'object' ? src.granularityHints : {};
  return {
    practiceId: finiteNumber(pickFirst(src, ['practiceId'])),
    classId: finiteNumber(pickFirst(src, ['classId'])),
    guidelineVersionId: finiteNumber(pickFirst(src, ['guidelineVersionId'])),
    declaredConfig: {
      bestAttemptOnly: declaredConfigRaw.bestAttemptOnly === undefined
        ? null
        : declaredConfigRaw.bestAttemptOnly === true,
      weakThresholdPercent: finiteNumber(declaredConfigRaw.weakThresholdPercent)
    },
    dimensions: {
      participation: {
        expectedStudentCount: finiteNumber(pickFirst(participationRaw, ['expectedStudentCount'])),
        denominatorSource: textOf(pickFirst(participationRaw, ['denominatorSource'])),
        classStudentCount: finiteNumber(pickFirst(participationRaw, ['classStudentCount'])) ?? 0,
        submittedStudentCount: finiteNumber(pickFirst(participationRaw, ['submittedStudentCount'])) ?? 0,
        submittedAttemptCount: finiteNumber(pickFirst(participationRaw, ['submittedAttemptCount'])) ?? 0,
        participationRate: finiteNumber(pickFirst(participationRaw, ['participationRate']))
      },
      scoreDistribution: {
        reviewedCount: finiteNumber(pickFirst(scoreRaw, ['reviewedCount'])) ?? 0,
        unreviewedCount: finiteNumber(pickFirst(scoreRaw, ['unreviewedCount'])) ?? 0,
        scoredCount: finiteNumber(pickFirst(scoreRaw, ['scoredCount'])) ?? 0,
        unscoredCount: finiteNumber(pickFirst(scoreRaw, ['unscoredCount'])) ?? 0,
        scoreDerivedCount: finiteNumber(pickFirst(scoreRaw, ['scoreDerivedCount'])) ?? 0,
        averageScore: finiteNumber(pickFirst(scoreRaw, ['averageScore'])),
        minScore: finiteNumber(pickFirst(scoreRaw, ['minScore'])),
        maxScore: finiteNumber(pickFirst(scoreRaw, ['maxScore'])),
        buckets: listOf(scoreRaw.buckets).map(b => ({
          label: textOf(pickFirst(b, ['label'])) || '—',
          min: finiteNumber(pickFirst(b, ['min'])),
          max: finiteNumber(pickFirst(b, ['max'])),
          count: finiteNumber(pickFirst(b, ['count'])) ?? 0
        }))
      },
      itemAccuracy: listOf(dimensionsRaw.itemAccuracy).map(it => ({
        itemId: finiteNumber(pickFirst(it, ['itemId'])),
        seqNo: finiteNumber(pickFirst(it, ['seqNo'])),
        itemType: upper(pickFirst(it, ['itemType'])) || 'FULL',
        itemTypeText: itemTypeText(pickFirst(it, ['itemType'])),
        attempts: finiteNumber(pickFirst(it, ['attempts'])) ?? 0,
        effectiveAttempts: finiteNumber(pickFirst(it, ['effectiveAttempts'])) ?? 0,
        reviewedCount: finiteNumber(pickFirst(it, ['reviewedCount'])) ?? 0,
        correctCount: finiteNumber(pickFirst(it, ['correctCount'])) ?? 0,
        accuracy: finiteNumber(pickFirst(it, ['accuracy'])),
        averageScore: finiteNumber(pickFirst(it, ['averageScore']))
      })),
      knowledgePoints: listOf(dimensionsRaw.knowledgePoints).map(k => ({
        knowledgePointId: finiteNumber(pickFirst(k, ['knowledgePointId'])),
        knowledgePoint: textOf(pickFirst(k, ['knowledgePoint'])),
        name: textOf(pickFirst(k, ['name'])),
        elementTypeCode: textOf(pickFirst(k, ['elementTypeCode'])),
        attempts: finiteNumber(pickFirst(k, ['attempts'])) ?? 0,
        diffCount: finiteNumber(pickFirst(k, ['diffCount'])) ?? 0,
        inaccurateCount: finiteNumber(pickFirst(k, ['inaccurateCount'])) ?? 0,
        accuracy: finiteNumber(pickFirst(k, ['accuracy'])),
        level: upper(pickFirst(k, ['level'])) || ''
      }))
    },
    typicalErrors: listOf(src.typicalErrors).map(e => ({
      pattern: textOf(pickFirst(e, ['pattern'])) || 'UNKNOWN',
      patternText: diffPatternText(pickFirst(e, ['pattern'])),
      count: finiteNumber(pickFirst(e, ['count'])) ?? 0,
      diffTypes: e.diffTypes && typeof e.diffTypes === 'object' ? e.diffTypes : {},
      knowledgePoints: e.knowledgePoints && typeof e.knowledgePoints === 'object' ? e.knowledgePoints : {},
      suggestions: Array.isArray(e.suggestions) ? e.suggestions.map(textOf) : []
    })),
    granularityHints: {
      blocking: false,
      thresholdPercent: finiteNumber(pickFirst(hintsRaw, ['thresholdPercent'])) ?? 10,
      submittedCount: finiteNumber(pickFirst(hintsRaw, ['submittedCount'])) ?? 0,
      exceededCount: finiteNumber(pickFirst(hintsRaw, ['exceededCount'])) ?? 0,
      averageDiffPercent: finiteNumber(pickFirst(hintsRaw, ['averageDiffPercent'])),
      comparisons: listOf(hintsRaw.comparisons).map(c => ({
        comparisonId: finiteNumber(pickFirst(c, ['comparisonId'])),
        studentId: finiteNumber(pickFirst(c, ['studentId'])),
        itemId: finiteNumber(pickFirst(c, ['itemId'])),
        diffPercent: finiteNumber(pickFirst(c, ['diffPercent'])),
        exceeded: c.exceeded === true,
        hintCode: pickFirst(c, ['hintCode']) || null
      }))
    },
    generatedAt: pickFirst(src, ['generatedAt', 'generated_at']) || null
  };
}

/**
 * 统计口径明示行（BR-80：统计口径须显式声明；缺失时提示“口径未声明”，不自行假设）。
 * 数据来源：`declaredConfig`（`bestAttemptOnly`/`weakThresholdPercent`）、`dimensions.participation.denominatorSource`、
 * `granularityHints`（`thresholdPercent`/`submittedCount`/`exceededCount`，`blocking:false`）。
 * @param {*} raw `GET …/stats` 返回体或 `normalizeStats` 结果
 * @returns {string[]}
 */
export function statsCaliberLines(raw) {
  const stats = normalizeStats(raw);
  const lines = [];
  const declared = stats.declaredConfig;
  const participation = stats.dimensions.participation;
  const hints = stats.granularityHints;
  const hasDeclared = declared.bestAttemptOnly !== null || declared.weakThresholdPercent !== null;
  if (hasDeclared) {
    if (declared.bestAttemptOnly !== null) lines.push('重做取最优（bestAttemptOnly）：' + (declared.bestAttemptOnly ? '是' : '否'));
    if (declared.weakThresholdPercent !== null) {
      lines.push('薄弱知识点判定阈值（weakThresholdPercent）：' + declared.weakThresholdPercent + '%');
    }
  } else {
    lines.push('统计口径未声明：请以服务端统计口径说明为准（BR-80 要求口径显式声明并入库）。');
  }
  if (participation.denominatorSource) {
    lines.push(
      '参与率分母来源（denominatorSource）：' + participation.denominatorSource
      + '（班级名册 ' + participation.classStudentCount + ' 人）'
    );
  }
  lines.push(
    '差异度提示（granularityHints）：阈值 ' + hints.thresholdPercent + '%，'
    + hints.submittedCount + ' 份提交中 ' + hints.exceededCount + ' 份超出'
    + (hints.averageDiffPercent === null ? '' : '，平均差异度 ' + hints.averageDiffPercent + '%')
  );
  lines.push('差异度仅作提示，不阻断提交、不计入对错（blocking 恒为 false）。');
  lines.push('机器只列差异不判对错；逐题正确率与分数分布以教师复评结论为准（BR-77/BR-79）。');
  return lines;
}

/* ---------------------------------------------------------------------------
 * 指南要素类型目录（用于类型下拉：命题类型为数值 id，冻结契约要求）
 * ------------------------------------------------------------------------- */

/**
 * 从 `GET /guides/:versionId` 的 `GuidelineVersionDTO` 提取可标注要素类型选项。
 * @param {object} guideline `GuidelineVersionDTO`（`elementTypes[]`）
 * @returns {{primary:Array<{id:number,code:string,name:string}>, secondary:Array<object>, byId:Record<number,object>}}
 */
export function buildElementTypeOptions(guideline) {
  const src = guideline && typeof guideline === 'object' ? guideline : {};
  const elementTypes = listOf(src.elementTypes);
  const primary = [];
  const secondary = [];
  const byId = {};
  elementTypes.forEach(type => {
    const id = intOrNull(pickFirst(type, ['id']));
    if (id === null) return;
    const enabled = type.annotationEnabled === undefined
      ? true
      : !(type.annotationEnabled === false || Number(type.annotationEnabled) === 0);
    const row = { id, code: textOf(pickFirst(type, ['code'])), name: textOf(pickFirst(type, ['name'])) };
    byId[id] = row;
    if (!enabled) return;
    const level = textOf(pickFirst(type, ['level'])).toLowerCase();
    if (level === 'primary') primary.push(row);
    else if (level === 'secondary') secondary.push(row);
  });
  return { primary, secondary, byId };
}

/**
 * 要素类型展示文案（`id` → `码/名`；缺失降级为 `#id`）。
 * @param {number|null} typeId
 * @param {Record<number,object>} byId `buildElementTypeOptions().byId`
 * @returns {string}
 */
export function typeLabelOf(typeId, byId) {
  if (typeId === null || typeId === undefined) return '—';
  const hit = byId && byId[typeId];
  if (!hit) return '#' + typeId;
  return hit.code ? (hit.code + (hit.name ? ' ' + hit.name : '')) : (hit.name || ('#' + typeId));
}

/* ---------------------------------------------------------------------------
 * 学生作答草稿：本地预检与载荷构造
 * ------------------------------------------------------------------------- */

/**
 * 新建空作答草稿（同时用于学生作答与教师标准答案录入）。
 * @returns {{propositions:Array<object>, relations:Array<object>, declareNoRelation:boolean, noRelationReason:string}}
 */
export function createAnswerDraft() {
  return { propositions: [], relations: [], declareNoRelation: false, noRelationReason: '' };
}

/**
 * 新增一条命题草稿行（`propCode` 本地生成，服务端可覆盖）。
 * @param {object} draft
 * @param {{text?:string,start?:number|string,end?:number|string,primaryTypeId?:number|string,
 *   secondaryTypeId?:number|string}} [init]
 * @returns {object} 新行
 */
export function addDraftProposition(draft, init = {}) {
  const rows = draft.propositions;
  const row = {
    propCode: 'p' + (rows.length + 1),
    text: textOf(init.text),
    start: init.start === undefined || init.start === '' ? '' : init.start,
    end: init.end === undefined || init.end === '' ? '' : init.end,
    primaryTypeId: init.primaryTypeId === undefined || init.primaryTypeId === '' ? '' : init.primaryTypeId,
    secondaryTypeId: init.secondaryTypeId === undefined || init.secondaryTypeId === '' ? '' : init.secondaryTypeId
  };
  rows.push(row);
  return row;
}

/**
 * 新增一条关系草稿行（端点以 `ref` 字符串维护，嵌套端点用子关系 `relCode`）。
 * @param {object} draft
 * @param {{typeCode?:string, endpoints?:Array<{kind?:string, ref:string}>}} [init]
 * @returns {object} 新行
 */
export function addDraftRelation(draft, init = {}) {
  const rows = draft.relations;
  const endpoints = Array.isArray(init.endpoints) && init.endpoints.length
    ? init.endpoints.map(e => ({ kind: upper(e.kind) || 'PROPOSITION', ref: textOf(e.ref) }))
    : [{ kind: 'PROPOSITION', ref: '' }, { kind: 'PROPOSITION', ref: '' }];
  const row = {
    relCode: 'r' + (rows.length + 1),
    typeCode: upper(init.typeCode) || 'S',
    endpoints
  };
  rows.push(row);
  return row;
}

/**
 * 本地预检（只校验结构与生产同构规则，不判定对错、不比对标准答案）。
 * 规则来源：后端 `POST …/submissions` 与 `POST …/answer-versions` 的前置校验——
 * 至少 1 条命题（空答案阻断，UC-17 5a）、命题区间 `[start,end)` 合法且不重叠（BR-70）、
 * 文本须与临时副本切片一致（原句校验，BR-75）、`primaryTypeId` 必填（`VALIDATION_TYPE_MISSING`）、
 * 空关系声明理由去空白 ≥10 字且与关系二选一（BR-56）、关系类型与端点（含嵌套端点）。
 * @param {object} draft
 * @param {{textLength?:number, sourceText?:string}} [options] 原文（缺省跳过越界/原句校验）
 * @returns {string[]} 问题清单（空数组表示通过本地预检；服务端 422 仍为最终口径）
 */
export function validateAnswerDraft(draft, options = {}) {
  const src = draft && typeof draft === 'object' ? draft : {};
  const issues = [];
  const propositions = Array.isArray(src.propositions) ? src.propositions : [];
  const relations = Array.isArray(src.relations) ? src.relations : [];
  const declareNoRelation = src.declareNoRelation === true;
  const sourceText = typeof options.sourceText === 'string' ? options.sourceText : null;
  const textLength = finiteNumber(options.textLength) !== null
    ? finiteNumber(options.textLength)
    : (sourceText !== null ? utf16Length(sourceText) : null);

  if (!propositions.length) {
    issues.push('至少需要 1 条命题（空答案不可提交，服务端 422 VALIDATION_REQUIRED_FIELD_MISSING）。');
  }

  const codes = new Set();
  propositions.forEach((p, index) => {
    const label = textOf(p && p.propCode) || ('p' + (index + 1));
    const text = textOf(p && p.text);
    const start = finiteNumber(p && p.start);
    const end = finiteNumber(p && p.end);
    if (start === null || end === null) {
      issues.push('命题 ' + label + '：start/end 须为数字（UTF-16 码元下标，[start,end) 闭开区间）。');
    } else if (!isValidRange({ start, end }, textLength === null ? Number.MAX_SAFE_INTEGER : textLength)) {
      issues.push('命题 ' + label + '：区间 [' + start + ',' + end + ') 非法（须 0 ≤ start < end'
        + (textLength === null ? '' : ' ≤ 原文长度 ' + textLength) + '）。');
    } else if (sourceText !== null) {
      const slice = sourceText.slice(start, end);
      if (!text) {
        issues.push('命题 ' + label + '：请填写命题文本（须与临时副本原文切片一致）。');
      } else if (text !== slice) {
        issues.push('命题 ' + label + '：命题文本与原文切片不一致（原文不可改写，BR-75）。');
      }
    } else if (!text.trim()) {
      issues.push('命题 ' + label + '：请填写命题文本。');
    }
    const primary = intOrNull(p && p.primaryTypeId);
    if (primary === null) {
      issues.push('命题 ' + label + '：请选择一级要素类型（服务端 422 VALIDATION_TYPE_MISSING）。');
    }
    if (p && p.propCode) codes.add(textOf(p.propCode));
  });

  // 命题两两不重叠（BR-70；端点相接允许）
  const ranges = propositions
    .map((p, index) => ({
      label: textOf(p && p.propCode) || ('p' + (index + 1)),
      range: { start: finiteNumber(p && p.start), end: finiteNumber(p && p.end) }
    }))
    .filter(item => item.range.start !== null && item.range.end !== null);
  for (let i = 0; i < ranges.length; i += 1) {
    for (let j = i + 1; j < ranges.length; j += 1) {
      if (rangesOverlap(ranges[i].range, ranges[j].range)) {
        issues.push('命题 ' + ranges[i].label + ' 与 ' + ranges[j].label + ' 区间重叠（命题不得重叠，BR-70）。');
      }
    }
  }

  if (declareNoRelation) {
    if (relations.length) {
      issues.push('已勾选“无关系声明”，不应同时填写关系（请二选一）。');
    }
    if (textOf(src.noRelationReason).trim().length < 10) {
      issues.push('“无关系声明”理由去空白后至少 10 字（BR-56）。');
    }
  } else if (!relations.length) {
    issues.push('未填写关系时须勾选“无关系声明”并给出理由（服务端 422 VALIDATION_EMPTY_RELATION_NOT_DECLARED）。');
  }

  const relationCodes = new Set();
  relations.forEach((r, index) => {
    const label = textOf(r && r.relCode) || ('r' + (index + 1));
    const typeCode = upper(r && r.typeCode);
    if (!typeCode) {
      issues.push('关系 ' + label + '：请选择关系类型（S/A/M/J/I）。');
    } else if (RELATION_TYPE_CODES.indexOf(typeCode) < 0) {
      issues.push('关系 ' + label + '：关系类型 ' + typeCode + ' 不在 S/A/M/J/I 内。');
    }
    relationCodes.add(label);
  });

  // 端点必须引用已存在的命题或（子）关系；嵌套端点用子关系 relCode（与生产同构）
  const knownRefs = new Set([...codes, ...relationCodes]);
  relations.forEach((r, index) => {
    const label = textOf(r && r.relCode) || ('r' + (index + 1));
    const endpoints = Array.isArray(r && r.endpoints) ? r.endpoints : [];
    if (endpoints.length < 2) {
      issues.push('关系 ' + label + '：至少需要 2 个端点。');
    }
    const seen = new Set();
    endpoints.forEach(ep => {
      const kind = upper(ep && ep.kind) || 'PROPOSITION';
      const ref = textOf(ep && ep.ref).trim();
      if (!ref) {
        issues.push('关系 ' + label + '：端点未填写引用（命题 propCode 或子关系 relCode）。');
        return;
      }
      if (kind === 'PROPOSITION' && !codes.has(ref)) {
        issues.push('关系 ' + label + '：端点引用 ' + ref + ' 不存在于本次作答的命题中。');
      } else if (kind === 'RELATION' && !relationCodes.has(ref)) {
        issues.push('关系 ' + label + '：子关系端点引用 ' + ref + ' 不存在于本次作答的关系中。');
      } else if (!knownRefs.has(ref)) {
        issues.push('关系 ' + label + '：端点引用 ' + ref + ' 不存在于本次作答的命题/关系中。');
      }
      const key = `${kind}:${ref}`;
      if (seen.has(key)) {
        issues.push('关系 ' + label + '：端点重复（' + key + '），服务端 422 VALIDATION_ENDPOINT_INVALID。');
      }
      seen.add(key);
    });
  });

  return issues;
}

/**
 * 构造作答载荷（学生提交 / 教师标准答案同构）。
 * 冻结入参：`{itemId?, propositions:[{propCode?, start, end, primaryTypeId?, secondaryTypeId?}],
 * relations?:[{relCode?, typeCode, endpoints:[{kind, ref}]}], declareNoRelation?, noRelationReason?}`；
 * 命题 `text` 由服务端按临时副本切片回填（不发送，避免与原文不一致时 422 `VALIDATION_NOT_VERBATIM`）。
 * @param {object} draft
 * @param {{itemId?:number|null, timeSpentSeconds?:number|null}} [options]
 * @returns {object}
 */
export function buildSubmissionPayload(draft, options = {}) {
  const src = draft && typeof draft === 'object' ? draft : {};
  const propositions = (Array.isArray(src.propositions) ? src.propositions : []).map((p, index) => {
    const row = {
      propCode: textOf(p && p.propCode) || ('p' + (index + 1)),
      start: finiteNumber(p && p.start),
      end: finiteNumber(p && p.end)
    };
    const primary = intOrNull(p && p.primaryTypeId);
    const secondary = intOrNull(p && p.secondaryTypeId);
    if (primary !== null) row.primaryTypeId = primary;
    if (secondary !== null) row.secondaryTypeId = secondary;
    return row;
  });
  const relations = (Array.isArray(src.relations) ? src.relations : []).map((r, index) => ({
    relCode: textOf(r && r.relCode) || ('r' + (index + 1)),
    typeCode: upper(r && r.typeCode),
    endpoints: (Array.isArray(r && r.endpoints) ? r.endpoints : []).map(e => ({
      kind: upper(e && e.kind) || 'PROPOSITION',
      ref: textOf(e && e.ref).trim()
    }))
  }));
  const declareNoRelation = src.declareNoRelation === true;
  const payload = { propositions, relations, declareNoRelation };
  const itemId = intOrNull(options.itemId);
  if (itemId !== null) payload.itemId = itemId;
  const timeSpentSeconds = intOrNull(options.timeSpentSeconds);
  if (timeSpentSeconds !== null && timeSpentSeconds > 0) payload.timeSpentSeconds = timeSpentSeconds;
  const reason = textOf(src.noRelationReason).trim();
  if (declareNoRelation && reason) payload.noRelationReason = reason;
  return payload;
}

/**
 * 构造标准答案版本确认载荷（`POST …/answer-versions`）。
 * 冻结入参：`{source:'TEACHER_NEW'|'REUSED_RESULT', items:[{itemId, propositions, relations?,
 * declareNoRelation?, noRelationReason?}] | 单题简写, uniqueRelationSetId?}`。
 * @param {{source?:string, items?:Array<{itemId:number, draft:object}>, uniqueRelationSetId?:number|string|null}} input
 * @returns {object}
 */
export function buildAnswerVersionPayload(input = {}) {
  const source = upper(input.source) || 'TEACHER_NEW';
  const payload = { source };
  if (source === 'REUSED_RESULT') {
    const uniqueRelationSetId = intOrNull(input.uniqueRelationSetId);
    if (uniqueRelationSetId !== null) payload.uniqueRelationSetId = uniqueRelationSetId;
    return payload;
  }
  // 统一走 `items[]`（每题一项，含 `itemId`）：多题练习必须如此，单题同样合法
  payload.items = (Array.isArray(input.items) ? input.items : []).map(entry => ({
    itemId: intOrNull(entry && entry.itemId),
    ...buildSubmissionPayload(entry && entry.draft ? entry.draft : {}, { itemId: null })
  }));
  return payload;
}

/**
 * 构造教师复评载荷（人工轨道）。
 * 冻结入参：`{verdict:'CORRECT'|'PARTIAL'|'INCORRECT', score?, comment?,
 * itemVerdicts?:[{itemKey, verdict:'CORRECT'|'INCORRECT', knowledgePoint?}]}`。
 * @param {{verdict?:string, score?:number|string|null, comment?:string,
 *   itemVerdicts?:Record<string,{verdict?:string, knowledgePoint?:string}>|Array<object>}} input
 * @returns {{verdict:string, score?:number, comment?:string, itemVerdicts?:Array<object>}}
 */
export function buildReviewPayload(input = {}) {
  const verdict = upper(input.verdict);
  const payload = { verdict };
  const score = finiteNumber(input.score);
  if (score !== null) payload.score = score;
  const comment = textOf(input.comment).trim();
  if (comment) payload.comment = comment;
  const source = input.itemVerdicts;
  const rows = [];
  if (Array.isArray(source)) {
    source.forEach(entry => {
      const itemKey = textOf(entry && entry.itemKey).trim();
      const value = upper(entry && entry.verdict);
      if (!itemKey || !value) return;
      const row = { itemKey, verdict: value };
      const kp = textOf(entry && entry.knowledgePoint).trim();
      if (kp) row.knowledgePoint = kp;
      rows.push(row);
    });
  } else if (source && typeof source === 'object') {
    Object.keys(source).forEach(itemKey => {
      const entry = source[itemKey] || {};
      const value = upper(entry.verdict);
      if (!itemKey || !value) return;
      const row = { itemKey, verdict: value };
      const kp = textOf(entry.knowledgePoint).trim();
      if (kp) row.knowledgePoint = kp;
      rows.push(row);
    });
  }
  if (rows.length) payload.itemVerdicts = rows;
  return payload;
}

/**
 * 原文选区 → 命题草稿行（`selectionStart/End` 即 UTF-16 码元下标，与 `[start,end)` 口径一致）。
 * @param {string} sourceText
 * @param {number} start
 * @param {number} end
 * @returns {{text:string,start:number,end:number}|null} 非法选区返回 `null`
 */
export function selectionToProposition(sourceText, start, end) {
  const text = textOf(sourceText);
  const length = utf16Length(text);
  const s = finiteNumber(start);
  const e = finiteNumber(end);
  if (s === null || e === null) return null;
  if (!isValidRange({ start: s, end: e }, length)) return null;
  return { text: text.slice(s, e), start: s, end: e };
}
