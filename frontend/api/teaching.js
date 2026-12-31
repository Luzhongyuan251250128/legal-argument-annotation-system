/**
 * 教学接口（P4 T18；F6；**BE-Q1(g) 已冻结 14 端点**，见 `docs/specs/backend-modules.md` §2.2(g)/§10）
 *
 * 端点（均 `/teaching/…`，根路径，无 `/api/v1` 前缀；全部 `authRequired`）：
 * 1.  `GET  /teaching/classes`（只读班级镜像 → `{items:[{classId, externalClassId, className, term, memberRole}], total}`；
 *     前端用它取得 `classId`，不假定/不缺失）
 * 2.  `GET  /teaching/practices?classId=&status=`（教师=所授班级全部练习；学生=本班 PUBLISHED + 本人已作答历史）
 * 3.  `POST /teaching/practices`（建练习草稿：`classId|externalClassId`、`title`、`items[{sourceText,...}]` 或单题简写
 *     `sourceText`、`deadlineAt?`、`maxAttempts`、`allowLateSubmit?`、`passScore?`、`answerPolicy?`、`statsConfig?`）
 * 4.  `GET  /teaching/practices/:practiceId`（详情 + 题目临时副本原文 + 标准答案版本 +（学生）本人作答）
 * 5.  `POST /teaching/practices/:practiceId/answer-versions`（确认标准答案版本 `TEACHER_NEW`/`REUSED_RESULT`；
 *     单题可简写；`REUSED_RESULT` 仅单题练习且须带 `uniqueRelationSetId`）
 * 6.  `POST /teaching/practices/:practiceId/publish`（发布；`Idempotency-Key` **必填**，scope `PRACTICE_PUBLISH`）
 * 7.  `POST /teaching/practices/:practiceId/unpublish`（下架 `PUBLISHED → UNPUBLISHED`）
 * 8.  `POST /teaching/practices/:practiceId/archive`（归档 `DRAFT/UNPUBLISHED → ARCHIVED`）
 * 9.  `POST /teaching/practices/:practiceId/submissions`（学生作答提交，**一次一道题**：`itemId` 必填，单题可缺省；
 *     幂等按「同题 + 同学生 + 规范化内容哈希」，同内容重提 → `replayed:true`，**不要求 `Idempotency-Key`**）
 * 10. `GET  /teaching/practices/:practiceId/submissions`（教师=全部；学生=仅本人）
 * 11. `POST /teaching/submissions/:submissionId/reviews`（教师复评；`submissionId` = `comparisonId`；
 *     载荷冻结为 `{verdict:'CORRECT'|'PARTIAL'|'INCORRECT', score?, comment?, itemVerdicts?:[{itemKey, verdict}]}`）
 * 12. `GET  /teaching/practices/:practiceId/stats`（四维统计 + 典型错误 + 10% 差异度提示 + 口径回显）
 * 13. `GET  /teaching/practices/:practiceId/stats/export?format=CSV|PDF`（教学导出，不进生产导出入口）
 * 14. `POST /teaching/practices/:practiceId/targeted-practices`（针对性练习草稿：`{title, sourceText, ...}`）
 *
 * 旧 `GET/POST /teaching/practice`（单数路径）后端已下线为 404，前端**不再调用**（无 `listPractice` 方法）。
 * 教学导出只经本模块（不进生产 `/tasks/:taskId/exports`）。
 * `api/mock/teaching.js` 为同形 mock（`?mock=1` 才生效，不作验收证据）。
 */
import { http, idempotencyHeaders } from './http.js';

/* ---------------------------------------------------------------------------
 * 班级（只读镜像；本系统不建班/不加人/不分组）
 * ------------------------------------------------------------------------- */

/**
 * 当前用户的教学班级（教师/学生均可用），用于取得 `classId`。
 * @returns {Promise<{items:Array<{classId:number, externalClassId:string, className:string,
 *   term:string|null, memberRole:'teacher'|'student'}>, total:number}>}
 */
export const listClasses = () => http.get('/teaching/classes');

/* ---------------------------------------------------------------------------
 * 练习管理（教师，UC-16）
 * ------------------------------------------------------------------------- */

/**
 * 练习列表（教师=所授班级全部练习；学生=本班已发布 + 本人已作答历史）。
 * @param {{classId?:number|string, status?:string}} [params] `status` 取
 *   `DRAFT|PUBLISHED|UNPUBLISHED|EXPIRED|ARCHIVED`
 * @returns {Promise<{items:Array<object>, total:number}>} `TeachingPracticeDTO[]`
 */
export const listPractices = (params) => http.get('/teaching/practices', params ? { params } : undefined);

/**
 * 新建练习草稿（`status:'DRAFT'`，`standardSource` 由服务端置 `TEACHER_NEW`）。
 * @param {{classId?:number, externalClassId?:string, title:string, description?:string,
 *   guidelineVersionId?:number, items?:Array<object>, sourceText?:string, deadlineAt?:string,
 *   maxAttempts?:number, allowLateSubmit?:boolean, passScore?:number,
 *   answerPolicy?:'NEVER'|'AFTER_SUBMIT'|'AFTER_DEADLINE',
 *   statsConfig?:{bestAttemptOnly?:boolean, weakThresholdPercent?:number}}} payload
 *   `items[]` 元素：`{sourceText(必填，临时副本原文), itemType?:'FULL'|'PROPOSITION_ONLY', rangeStart?, rangeEnd?,
 *   difficulty?:'EASY'|'MEDIUM'|'HARD', score?, suggestedSeconds?, sourceDocumentId?,
 *   knowledgePointIds?:number[], knowledgePointCodes?:string[]}`；单题可用 `sourceText` 简写。
 * @returns {Promise<object>} `TeachingPracticeDetailDTO`
 */
export const createPractice = (payload) => http.post('/teaching/practices', payload || {});

/**
 * 练习详情（题目临时副本原文 + 标准答案版本 +（学生）本人作答；学生标准答案按 `answerPolicy` 可见性下发）。
 * @param {string|number} practiceId
 * @returns {Promise<object>} `TeachingPracticeDetailDTO`（附 `viewerRole`、`mySubmissions`）
 */
export const getPractice = (practiceId) => http.get(`/teaching/practices/${practiceId}`);

/**
 * 确认标准答案版本（每题生成 `status:'LOCKED'` 的 `STANDARD_ANSWER` 版本；未确认直接发布会被
 * 409 `CONFLICT_DRAFT_NOT_FOUND{reason:'ANSWER_VERSION_NOT_CONFIRMED'}` 拦截）。
 * @param {string|number} practiceId
 * @param {{source:'TEACHER_NEW'|'REUSED_RESULT',
 *   items?:Array<{itemId:number, propositions:Array<object>, relations?:Array<object>,
 *     declareNoRelation?:boolean, noRelationReason?:string}>,
 *   propositions?:Array<object>, relations?:Array<object>, declareNoRelation?:boolean,
 *   noRelationReason?:string, uniqueRelationSetId?:number}} payload
 *   单题练习可省略 `items` 直接传 `propositions/relations/declareNoRelation`；
 *   `REUSED_RESULT` 须带 `uniqueRelationSetId`（取定版结果 DTO 的 `uniqueRelationSet.id`）。
 * @returns {Promise<{practiceId:number, versionNo:number, source:string,
 *   sourceRef:{uniqueRelationSetId?:number, uniquePropositionSetId?:number, taskDocumentId?:number}|null,
 *   items:Array<{itemId:number, resultSetId:number, versionNo:number, propositionCount:number,
 *     relationCount:number}>}>} `TeachingAnswerVersionDTO`
 */
export const createAnswerVersion = (practiceId, payload) =>
  http.post(`/teaching/practices/${practiceId}/answer-versions`, payload || {});

/**
 * 发布练习（`Idempotency-Key` **必填**，scope `PRACTICE_PUBLISH`/scopeKey `String(practiceId)`；
 * 同 key 同 hash 重放 `replayed:true`，异 hash 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`）。
 * @param {string|number} practiceId
 * @param {object} [payload]
 * @param {string} idempotencyKey
 * @returns {Promise<object>} 练习 DTO + `replayed` + `snapshotHash` + `publicationId`
 */
export const publishPractice = (practiceId, payload, idempotencyKey) =>
  http.post(
    `/teaching/practices/${practiceId}/publish`,
    { ...(payload || {}), idempotencyKey },
    { headers: idempotencyHeaders(idempotencyKey) }
  );

/**
 * 下架练习（`PUBLISHED → UNPUBLISHED`；学生端入口置灰 `entryEnabled:false`，历史作答只读保留）。
 * @param {string|number} practiceId
 * @returns {Promise<object>} 练习 DTO（含 `status`/`entryEnabled`）
 */
export const unpublishPractice = (practiceId) => http.post(`/teaching/practices/${practiceId}/unpublish`, {});

/**
 * 归档练习（`DRAFT/UNPUBLISHED → ARCHIVED`；归档后全部写操作阻断）。
 * @param {string|number} practiceId
 * @returns {Promise<object>} 练习 DTO
 */
export const archivePractice = (practiceId) => http.post(`/teaching/practices/${practiceId}/archive`, {});

/* ---------------------------------------------------------------------------
 * 作答与复评（学生 UC-17 / 教师 UC-18）
 * ------------------------------------------------------------------------- */

/**
 * 学生作答提交（**一次一道题**：多题练习必须带 `itemId`；幂等按「同题 + 同学生 + 规范化内容哈希」，
 * 同内容重复提交 → `replayed:true` 且不新增结果集）。
 * @param {string|number} practiceId
 * @param {{itemId?:number, propositions:Array<object>, relations?:Array<object>,
 *   declareNoRelation?:boolean, noRelationReason?:string, timeSpentSeconds?:number}} payload
 *   `propositions[]` 元素：`{propCode?, start, end, text?, primaryTypeId?, secondaryTypeId?}`
 *   （`primaryTypeId` 必填且须属所绑指南版本的可标注一级类型）；`relations[]` 元素：
 *   `{relCode?, typeCode:'S'|'A'|'M'|'J'|'I', endpoints:[{kind:'PROPOSITION'|'RELATION', ref}]}`。
 * @returns {Promise<object>} `TeachingSubmissionDTO`（含 `machineDiff`/`granularity`/`replayed`，不含对错结论）
 */
export const submitPractice = (practiceId, payload) =>
  http.post(`/teaching/practices/${practiceId}/submissions`, payload || {});

/**
 * 作答列表（教师=全部；学生=仅本人）。
 * @param {string|number} practiceId
 * @returns {Promise<{items:Array<object>, total:number}>} `TeachingSubmissionDTO[]`
 */
export const listSubmissions = (practiceId) => http.get(`/teaching/practices/${practiceId}/submissions`);

/**
 * 教师复评（机器结论与人工结论双轨留存，BR-79）。
 * @param {string|number} submissionId `comparisonId`
 * @param {{verdict:'CORRECT'|'PARTIAL'|'INCORRECT', score?:number, comment?:string,
 *   itemVerdicts?:Array<{itemKey:string, verdict:'CORRECT'|'INCORRECT', knowledgePoint?:string}>}} payload
 * @returns {Promise<object>} `TeachingReviewDTO`（含 `grade`/`adjustments`/`machineConclusion`/`reviewStatus`）
 */
export const reviewSubmission = (submissionId, payload) =>
  http.post(`/teaching/submissions/${submissionId}/reviews`, payload || {});

/* ---------------------------------------------------------------------------
 * 统计与导出（教师，UC-18；仅教学端点）
 * ------------------------------------------------------------------------- */

/**
 * 班级统计（四维：参与率/分数分布/逐题正确率/知识点掌握 + 典型错误 + 10% 差异度提示 + 口径回显）。
 * @param {string|number} practiceId
 * @returns {Promise<object>} 见 `domain/teaching.js` `normalizeStats`
 */
export const getPracticeStats = (practiceId) => http.get(`/teaching/practices/${practiceId}/stats`);

/**
 * 统计导出（仅 `CSV`/`PDF`；成功分支为文件流，前端按 `blob` 接收并下载；不进生产导出入口）。
 * @param {string|number} practiceId
 * @param {'CSV'|'PDF'} format
 * @returns {Promise<Blob|object>} 文件流（`Content-Disposition` 给文件名）
 */
export const exportPracticeStats = (practiceId, format) =>
  http.get(`/teaching/practices/${practiceId}/stats/export`, {
    params: { format: String(format || 'CSV').toUpperCase() },
    responseType: 'blob'
  });

/**
 * 针对性练习（薄弱知识点 → 新练习草稿；同班级/同指南/同口径）。
 * @param {string|number} practiceId 来源练习
 * @param {{title:string, sourceText:string, description?:string, deadlineAt?:string, maxAttempts?:number,
 *   knowledgePointIds?:number[], knowledgePointCodes?:string[]}} payload
 * @returns {Promise<object>} 新练习草稿 DTO + `sourcePracticeId` + `targetedKnowledgePointIds`
 */
export const createTargetedPractice = (practiceId, payload) =>
  http.post(`/teaching/practices/${practiceId}/targeted-practices`, payload || {});

/** 教学 api 方法集合（顺序即 `api/index.js` 汇总顺序，对应冻结 14 端点） */
export const teachingApi = {
  listClasses,
  listPractices,
  createPractice,
  getPractice,
  createAnswerVersion,
  publishPractice,
  unpublishPractice,
  archivePractice,
  submitPractice,
  listSubmissions,
  reviewSubmission,
  getPracticeStats,
  exportPracticeStats,
  createTargetedPractice
};

export default teachingApi;
