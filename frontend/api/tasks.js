/**
 * 任务接口（P2 T13 切任务容器 + 文书级成员；冻结依据 BE-Q1(a)(b)(i)）
 *
 * 已切换（P2）：
 * - `POST /tasks` 仅任务容器：`{name(必填≤255), guidelineVersionId?, expertReferralEnabled?, expertBackfillDays?, documentIds?}`；
 *   旧批量 `{tasks:[...]}` 与 `sourceText` 入参已废止；
 * - `PUT /tasks/:taskId` 仅 `DRAFT`，`documentIds` 给定整体替换配置行（旧“重命名”语义废止）；
 * - `GET /tasks/my` → `{items: TaskDTO[]}`（`/my-tasks` 为别名，保留）；
 * - `GET /tasks/:taskId/documents/:documentId` → 文书详情；
 * - `PUT /tasks/:taskId/documents/:documentId/members` 文书级成员（替换式）`{annotatorIds, adjudicatorId}`；
 * - `POST /tasks/:taskId/submit`（E01）、`POST /tasks/:taskId/terminate`（E14，body `{confirm:true}`）、
 *   `POST /tasks/:taskId/reset`（仅 DRAFT/PENDING_ANNOTATION）。
 *
 * 已清零并删除（P2 写批 410 `GONE_TASK_LEVEL_ASSIGNMENT`，T13）：
 * `updateAssignees`（`PUT /tasks/:id/assignees`）、`updateAdjudicators`（`PUT /tasks/:id/adjudicators`）、
 * `bulkAssign`（`POST /tasks/bulk-assign`）、`bulkAdjudicators`（`POST /tasks/bulk-adjudicators`）。
 */
import { http } from './http.js';

/** 任务列表（任意登录用户）→ `{items: TaskDTO[]}` */
export const listTasks = (p) => http.get('/tasks', { params: p });
/** 我的任务 → `{items: TaskDTO[]}`（仅当前用户为成员的任务，`taskDocuments[]` 只留有角色文书） */
export const listMyTasks = () => http.get('/tasks/my');
/** 创建任务容器（不收 `sourceText`、不收旧批量 `{tasks:[...]}`） */
export const createTask = (d) => http.post('/tasks', d);
/** 任务详情（`TaskDTO`，含 `taskDocuments[]`） */
export const getTask = (taskId) => http.get(`/tasks/${taskId}`);
/** 更新任务容器（仅 DRAFT；`documentIds` 给定整体替换配置行） */
export const updateTask = (taskId, d) => http.put(`/tasks/${taskId}`, d);
/** 提交任务（E01，校验 ≥1 文书、每文书 ≥1 标注员且恰 1 裁定人、无兼任、指南 PUBLISHED） */
export const submitTask = (taskId) => http.post(`/tasks/${taskId}/submit`);
/** 终止任务（E14，仅 DRAFT/PENDING_ANNOTATION 且无冻结/裁定/导出数据；body `{confirm:true}`） */
export const terminateTask = (taskId) => http.post(`/tasks/${taskId}/terminate`, { confirm: true });
/** 重置任务（仅 DRAFT/PENDING_ANNOTATION 且无结果数据；只删配置行） */
export const resetTask = (taskId) => http.post(`/tasks/${taskId}/reset`);
/** 文书详情（`TaskDocumentDetailDTO`，含 `myRoles`/`members`） */
export const getTaskDocument = (taskId, documentId) =>
  http.get(`/tasks/${taskId}/documents/${documentId}`);
/**
 * 文书级成员（替换式）→ `{taskDocumentId, documentId, docState, docVersion, members, removedUserIds, cleanedDraftVersionIds}`
 * @param {string|number} taskId
 * @param {string|number} documentId
 * @param {{annotatorIds:number[],adjudicatorId:number}} payload
 */
export const updateTaskDocumentMembers = (taskId, documentId, payload) =>
  http.put(`/tasks/${taskId}/documents/${documentId}/members`, payload);

export const tasksApi = {
  listTasks,
  listMyTasks,
  createTask,
  getTask,
  updateTask,
  submitTask,
  terminateTask,
  resetTask,
  getTaskDocument,
  updateTaskDocumentMembers
};

export default tasksApi;
