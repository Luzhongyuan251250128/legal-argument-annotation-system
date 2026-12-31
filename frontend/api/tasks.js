/**
 * 任务接口
 *
 * 现状（P1 行为不变）：一任务一文、任务级分配、`{tasks:[...]}` 批量创建。
 * 待 P2 T13 切换（BE-Q1(a)(b)(i) 已冻结）：`POST /tasks` 仅任务容器、`PUT …/members` 文书级成员；
 * 以下旧方法随 P2 写批 410（`GONE_TASK_LEVEL_ASSIGNMENT`）清零后删除：
 * `updateAssignees`、`updateAdjudicators`、`bulkAssign`、`bulkAdjudicators`。
 */
import { http } from './http.js';

export const listTasks = (p) => http.get('/tasks', { params: p });
export const createTasks = (d) => http.post('/tasks', d);
export const renameTask = (id, name) => http.put(`/tasks/${id}`, { name });
export const resetTask = (id) => http.post(`/tasks/${id}/reset`);
/** @deprecated P2 写批 410（`GONE_TASK_LEVEL_ASSIGNMENT`），T13 清零后删除 */
export const updateAssignees = (id, a) => http.put(`/tasks/${id}/assignees`, { assigneeIds: a });
/** @deprecated P2 写批 410（`GONE_TASK_LEVEL_ASSIGNMENT`），T13 清零后删除 */
export const updateAdjudicators = (id, a) => http.put(`/tasks/${id}/adjudicators`, { adjudicatorIds: a });
/** @deprecated P2 写批 410（`GONE_TASK_LEVEL_ASSIGNMENT`），T13 清零后删除 */
export const bulkAssign = (ids, a) => http.post('/tasks/bulk-assign', { taskIds: ids, assigneeIds: a });
/** @deprecated P2 写批 410（`GONE_TASK_LEVEL_ASSIGNMENT`），T13 清零后删除 */
export const bulkAdjudicators = (ids, a) => http.post('/tasks/bulk-adjudicators', { taskIds: ids, adjudicatorIds: a });

export const tasksApi = {
  listTasks,
  createTasks,
  renameTask,
  resetTask,
  updateAssignees,
  updateAdjudicators,
  bulkAssign,
  bulkAdjudicators
};

export default tasksApi;
