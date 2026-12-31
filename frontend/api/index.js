/**
 * api 汇总出口（P1 T2）
 *
 * 抽取前后 `api` 对象的方法名、参数、返回值与错误形态逐一一致（共 35 个方法，
 * 顺序与 index.html 抽取前的声明顺序相同）。
 * 旧方法按 spec §4.4 的 410 批次在 T8/T9/T10/T13/T15/T16/T19 清零后删除，
 * 删除时同步更新 `frontend/tests/api.test.mjs` 的期望集合。
 */
import authApi from './auth.js';
import usersApi from './users.js';
import adminApi from './admin.js';
import guidesApi, { listLabels, addLabel, deleteLabel, taskLabels } from './guides.js';
import tasksApi from './tasks.js';
import documentsApi from './documents.js';
import annotationApi from './annotation.js';
import adjudicationApi from './adjudication.js';
import exportsApi from './exports.js';
import teachingApi from './teaching.js';

/** 与抽取前 `index.html` 的 `api` 对象同形、同序 */
export const api = {
  // 认证
  ...authApi,
  // 用户
  ...usersApi,
  // 管理员
  ...adminApi,
  // 标签（指南管理过渡，只读保留；写方法 P2 写批 410）
  listLabels,
  addLabel,
  deleteLabel,
  // 任务
  ...tasksApi,
  // 标注
  ...annotationApi,
  // 裁定
  ...adjudicationApi,
  // 任务级标签快照 + 文书解析
  taskLabels,
  ...documentsApi,
  // 导出
  ...exportsApi,
  // 教学
  ...teachingApi
};

/** 方法名清单（供单测比对抽取前后集合一致） */
export const API_METHODS = Object.keys(api);

export {
  authApi, usersApi, adminApi, guidesApi, tasksApi,
  documentsApi, annotationApi, adjudicationApi, exportsApi, teachingApi
};

export default api;
