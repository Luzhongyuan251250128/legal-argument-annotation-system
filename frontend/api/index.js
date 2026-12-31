/**
 * api 汇总出口
 *
 * P1（T2）抽取时与 `index.html` 抽取前的 `api` 对象同名同形；P2（T8/T9/T10/T13）按 spec §4.4 的 410 批次
 * 清零旧写调用并删除对应旧方法，同时接入版本化标注、命题裁定、任务容器与文书级成员、标注布局保存。
 *
 * P2 已删除（旧写批 410）：`saveAnnotations`、`submitAnnotations`、`adjudicate`、`getReview`、
 * `updateAssignees`、`updateAdjudicators`、`bulkAssign`、`bulkAdjudicators`、`addLabel`、`deleteLabel`。
 * P2 仍保留（P3 读/导出批，不早于 P3）：`getAnnotations`、`getFinalAnnotations`、`exportPrepare`
 * （旧结果页/旧导出页只读兼容，T15/T16 清零）。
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

/** 汇总后的 `api` 对象（顺序：认证/用户/管理员/指南只读/任务/标注/裁定/文书/导出/教学） */
export const api = {
  // 认证
  ...authApi,
  // 用户
  ...usersApi,
  // 管理员
  ...adminApi,
  // 标签与指南（只读保留；写方法已随 T8 清零）
  listLabels,
  taskLabels,
  listGuides,
  getGuide,
  // 任务容器 + 文书级成员
  ...tasksApi,
  // 标注（版本化命题/关系 + 标注布局）
  ...annotationApi,
  // 裁定（命题裁定）
  ...adjudicationApi,
  // 数据池文书
  ...documentsApi,
  // 导出（旧契约保留至 P3 T15）
  ...exportsApi,
  // 教学（P4 T18 替换）
  ...teachingApi
};

/** 方法名清单（供单测比对集合） */
export const API_METHODS = Object.keys(api);

export {
  authApi, usersApi, adminApi, guidesApi, tasksApi,
  documentsApi, annotationApi, adjudicationApi, exportsApi, teachingApi
};

export default api;
