/**
 * 管理员接口（保留路由，P3 才切统一信封；`/admin/*` 非管理员 P3 起统一 403 `FORBIDDEN_NOT_GUIDE_ADMIN`）
 */
import { http } from './http.js';

export const adminListUsers = () => http.get('/admin/users');
export const adminSetCreator = (id, grant) => http.put(`/admin/users/${id}/creator`, { grant });
export const adminAuditLogs = (params) => http.get('/admin/audit-logs', { params });
export const adminDeactivateUser = (id) => http.post(`/admin/users/${id}/deactivate`);

export const adminApi = { adminListUsers, adminSetCreator, adminAuditLogs, adminDeactivateUser };

export default adminApi;
