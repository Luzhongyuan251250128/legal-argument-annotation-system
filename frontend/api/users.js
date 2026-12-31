/**
 * 用户接口（保留路由，P3 才切统一信封）
 */
import { http } from './http.js';

export const listUsers = () => http.get('/users');
export const updateProfile = (d) => http.put('/users/me', d);
export const changePassword = (o, n) => http.put('/users/me/password', { currentPassword: o, newPassword: n });
// 账号注销：仅置 users.status=0，不物理删业务数据（已裁决·部署改造 P2）
export const deactivateMe = () => http.post('/users/me/deactivate');

export const usersApi = { listUsers, updateProfile, changePassword, deactivateMe };

export default usersApi;
