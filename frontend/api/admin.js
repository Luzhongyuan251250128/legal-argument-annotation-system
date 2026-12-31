/**
 * 管理员接口（保留路由，P3 切统一信封；`/admin/*` 非管理员 P3 起统一 403 `FORBIDDEN_NOT_GUIDE_ADMIN`）
 *
 * - `GET /admin/users` → `{items:[{id, username, displayName, teachingRole, status, roles[],
 *   canExport, isAdmin, canCreate, canAnnotate, canAdjudicate}]}`；
 * - `PUT /admin/users/:id/creator` body `{grant}` → `{ok, userId, canCreate, roles}`（旧保留）；
 * - `PUT /admin/users/:id/can-export`（新增，T19）body `{grant:boolean}` → `{ok, userId, canExport}`，
 *   审计 `MEMBER_PERMISSION` / `user.can-export.grant|revoke`；
 * - `POST /admin/users/:id/deactivate`（沿用改造：仅置 `status=0`、不物理删业务数据、管理员不可注销
 *   422 `VALIDATION_ACTION_NOT_ALLOWED`）；
 * - `GET /admin/audit-logs`（沿用改造）→ `{items, total, page, pageSize}`，items 新形
 *   `{id, eventType, action, operatorId, operatorName, operatorRole, taskId, taskDocumentId,
 *     entityType, entityId, before, after, result, traceId, ip, createdAt}`。
 */
import { http } from './http.js';

export const adminListUsers = () => http.get('/admin/users');
export const adminSetCreator = (id, grant) => http.put(`/admin/users/${id}/creator`, { grant });
/** 授予/收回导出资格（账号级 `users.can_export`）；响应 `{ok, userId, canExport}` */
export const adminSetCanExport = (id, grant) => http.put(`/admin/users/${id}/can-export`, { grant });
export const adminAuditLogs = (params) => http.get('/admin/audit-logs', { params });
export const adminDeactivateUser = (id) => http.post(`/admin/users/${id}/deactivate`);

export const adminApi = {
  adminListUsers,
  adminSetCreator,
  adminSetCanExport,
  adminAuditLogs,
  adminDeactivateUser
};

export default adminApi;
