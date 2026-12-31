/**
 * mock：教学系统（F6，**P4 待冻结**）
 *
 * 依据 BE-Q1(g) P4 最小集候选（均 `/teaching/…`）：
 * `GET/POST /teaching/practices`、`POST /teaching/practices/:practiceId/publish`（scope `PRACTICE_PUBLISH`）、
 * `GET /teaching/practices/:practiceId`、`POST/GET /teaching/practices/:practiceId/submissions`、
 * `POST /teaching/submissions/:submissionId/reviews`、`GET /teaching/practices/:practiceId/stats`、
 * `GET /teaching/practices/:practiceId/stats/export?format=CSV|PDF`；
 * 旧 `GET/POST /teaching/practice` P4 下线（410 或 404 由 P4 定），本 mock 不覆盖旧路径。
 *
 * 注意：教学字段与 bizCode 尚未冻结（spec §4 标「P4 待细化」），此处的 DTO 字段为**占位**，
 * P4 冻结后按 BE 最终字段更新本文件与 `frontend/tests/mock.test.mjs`；
 * 语义口径不变：机器只列差异不判对错、教师复评与机器差异双轨、差异只提示不阻断。
 */

import { ok, fail, reply, route, issue, trimmed, nowIso } from './helpers.js';

/** 教学角色（与生产四角色隔离，D-11/D-12） */
export const TEACHING_ROLES = ['teacher', 'student'];

/** 练习占位 DTO（P4 待冻结） */
export function buildPracticeDTO(overrides = {}) {
  return {
    practiceId: 3001,
    title: '示例练习：论证结构识别',
    status: 'DRAFT',
    guidelineVersionId: 1,
    guidelineVersionNo: 'v1.2',
    classId: 1,
    deadlineAt: null,
    maxAttempts: 1,
    createdBy: 1,
    createdAt: nowIso(),
    ...overrides
  };
}

/** 学生作答占位 DTO（P4 待冻结） */
export function buildSubmissionDTO(overrides = {}) {
  return {
    submissionId: 4001,
    practiceId: 3001,
    studentId: 21,
    status: 'SUBMITTED',
    submittedAt: nowIso(),
    propositionCount: 0,
    relationCount: 0,
    ...overrides
  };
}

/** 教师复评占位 DTO（P4 待冻结；机器差异与人工结论双轨，不判对错） */
export function buildReviewDTO(overrides = {}) {
  return {
    reviewId: 5001,
    submissionId: 4001,
    reviewerId: 11,
    conclusion: null,
    comment: null,
    reviewedAt: nowIso(),
    ...overrides
  };
}

/** 统计占位 DTO（P4 待冻结；`blocking` 恒 `false`，差异只提示） */
export function buildStatsDTO(overrides = {}) {
  return {
    practiceId: 3001,
    submissionCount: 0,
    reviewedCount: 0,
    diffSummary: {
      propositionDiffPercent: 0,
      relationDiffPercent: 0,
      blocking: false
    },
    generatedAt: nowIso(),
    ...overrides
  };
}

export const teachingRoutes = [
  route('GET', /^\/teaching\/practices$/, () => (
    reply(200, ok({ items: [buildPracticeDTO(), buildPracticeDTO({ practiceId: 3002, title: '示例练习：关系类型辨析', status: 'PUBLISHED' })] }))
  )),

  route('POST', /^\/teaching\/practices$/, ({ data }) => {
    const body = data && typeof data === 'object' ? data : {};
    if (!trimmed(body.title)) {
      return reply(422, fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', 'title 必填', {
        issues: [issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'title' })]
      }));
    }
    return reply(200, ok(buildPracticeDTO({ title: body.title, status: 'DRAFT' })));
  }),

  route('POST', /^\/teaching\/practices\/([^/]+)\/publish$/, ({ args }) => (
    reply(200, ok({ practiceId: Number(args[0]), status: 'PUBLISHED', publishedAt: nowIso() }))
  )),

  route('GET', /^\/teaching\/practices\/([^/]+)\/submissions$/, ({ args }) => (
    reply(200, ok({ items: [buildSubmissionDTO({ practiceId: Number(args[0]) })] }))
  )),

  route('POST', /^\/teaching\/practices\/([^/]+)\/submissions$/, ({ args }) => (
    reply(200, ok(buildSubmissionDTO({ practiceId: Number(args[0]) })))
  )),

  route('POST', /^\/teaching\/submissions\/([^/]+)\/reviews$/, ({ args, data }) => {
    const body = data && typeof data === 'object' ? data : {};
    return reply(200, ok(buildReviewDTO({
      submissionId: Number(args[0]),
      conclusion: trimmed(body.conclusion) || null,
      comment: trimmed(body.comment) || null
    })));
  }),

  route('GET', /^\/teaching\/practices\/([^/]+)\/stats$/, ({ args }) => (
    reply(200, ok(buildStatsDTO({ practiceId: Number(args[0]) })))
  )),

  route('GET', /^\/teaching\/practices\/([^/]+)\/stats\/export$/, ({ args, params }) => {
    const format = String((params && params.format) || 'CSV').toUpperCase();
    if (!['CSV', 'PDF'].includes(format)) {
      return reply(422, fail(422, 'VALIDATION_UNSUPPORTED_FORMAT', '教学统计导出仅支持 CSV/PDF', {
        issues: [issue('VALIDATION_UNSUPPORTED_FORMAT', { field: 'format', detail: 'CSV/PDF' })]
      }));
    }
    return reply(200, ok({
      practiceId: Number(args[0]),
      format,
      filename: `practice-${args[0]}-stats.${format.toLowerCase()}`,
      contentType: format === 'CSV' ? 'text/csv' : 'application/pdf',
      filePath: `/teaching/practices/${args[0]}/stats/export?format=${format}`
    }));
  }),

  route('GET', /^\/teaching\/practices\/([^/]+)$/, ({ args }) => (
    reply(200, ok(buildPracticeDTO({ practiceId: Number(args[0]) })))
  ))
];
