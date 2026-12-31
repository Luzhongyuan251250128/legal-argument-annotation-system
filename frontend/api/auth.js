/**
 * 认证接口（保留路由，P3 才切统一信封；`http.js` 双形态兼容至 P4）
 * 冻结口径：`/auth/me` 返回 `{id, username, displayName, email, phone, organization, roles:string[], teachingRole, canExport}`
 * （`canExport = (can_export===1) || roles 含 'creator'`，账号级；BE-Q1(h)）。
 */
import { http } from './http.js';

export const login = (u, p) => http.post('/auth/login', { username: u, password: p });
export const logout = () => http.post('/auth/logout');
export const me = () => http.get('/auth/me');
export const register = (d) => http.post('/auth/register', d);

export const authApi = { login, logout, me, register };

export default authApi;
