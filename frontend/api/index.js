/**
 * api 汇总出口
 *
 * P1（T2）抽取时与 `index.html` 抽取前的 `api` 对象同名同形；P2（T8/T9/T10/T13）按 spec §4.4 的 410 批次
 * 清零旧写调用并删除对应旧方法，同时接入版本化标注、命题裁定、任务容器与文书级成员、标注布局保存；
 * P3（T15/T16/T19）清零 P3 读/导出批旧调用并接入任务级导出、结果只读查阅、指南读写与导出资格授权。
 *
 * P2 已删除（旧写批 410）：`saveAnnotations`、`submitAnnotations`、`adjudicate`、`getReview`、
 * `updateAssignees`、`updateAdjudicators`、`bulkAssign`、`bulkAdjudicators`、`addLabel`、`deleteLabel`。
 * P3 已删除（读/导出批 410）：`getAnnotations`、`getFinalAnnotations`、`exportPrepare`。
 * 新增（P3）：`createTaskExport`、`listTaskExports`、`downloadExport`、`getFinalResult`、
 * `createGuide`、`publishGuide`、`upsertElementType`、`disableGuide`、`adminSetCanExport`。
 * P4（T18）教学：删除旧 `GET/POST /teaching/practice` 方法（`listPractice`/`publishPractice` 旧签名），
 * 按 `backend-modules` §2.2(g)/§10 冻结契约接入 **14 端点**（`listClasses`/`listPractices`/`createPractice`/
 * `getPractice`/`createAnswerVersion`/`publishPractice`/`unpublishPractice`/`archivePractice`/`submitPractice`/
 * `listSubmissions`/`reviewSubmission`/`getPracticeStats`/`exportPracticeStats`/`createTargetedPractice`）。
 * 方法集合 **72 个**（68 − 旧教学 10 + 冻结教学 14）。
 *
 * 删除旧方法时同步更新 `frontend/tests/api.test.mjs` 的期望集合。
 */
import authApi from './auth.js';
import usersApi from './users.js';
import adminApi from './admin.js';
import guidesApi, { listLabels, taskLabels, listGuides, getGuide } from './guides.js';
import tasksApi from './tasks.js';
import documentsApi from './documents.js';
import annotationApi from './annotation.js';
import adjudicationApi from './adjudication.js';
import exportsApi from './exports.js';
import teachingApi from './teaching.js';

/** 汇总后的 `api` 对象（顺序：认证/用户/管理员/指南与标签/任务/标注/裁定/文书/导出/教学） */
export const api = {
  // 认证
  ...authApi,
  // 用户
  ...usersApi,
  // 管理员
  ...adminApi,
  // 标签与指南（只读保留 + P3 T19 指南写）
  ...guidesApi,
  // 任务容器 + 文书级成员
  ...tasksApi,
  // 标注（版本化命题/关系 + 标注布局）
  ...annotationApi,
  // 裁定（命题裁定）
  ...adjudicationApi,
  // 数据池文书
  ...documentsApi,
  // 导出与结果只读查阅（P3 T15/T16）
  ...exportsApi,
  // 教学（P4 T18：teaching/practices 最小集）
  ...teachingApi
};

/** 方法名清单（供单测比对集合） */
export const API_METHODS = Object.keys(api);

export {
  authApi, usersApi, adminApi, guidesApi, tasksApi,
  documentsApi, annotationApi, adjudicationApi, exportsApi, teachingApi
};

export default api;
