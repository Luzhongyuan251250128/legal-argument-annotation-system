/**
 * 认证 store（P2 T7；BE-Q1(h) 冻结口径）
 *
 * `/auth/me` 返回 `{id, username, displayName, email, phone, organization, roles:string[], teachingRole, canExport}`；
 * `canExport = (users.can_export===1) || roles 含 'creator'`（账号级，缺失按 `false`，以服务端 403
 * `FORBIDDEN_CANNOT_EXPORT` 为准）；任务创建/管理为账号级（`roles` 含 `creator` 或 `admin`），
 * 不按 `tasks.created_by` 逐任务校验。
 */
import { reactiveState } from './reactive.js';

const ROLE_LABELS = { admin: '系统管理员', creator: '任务创建者', annotator: '标注者', adjudicator: '裁定者' };

/**
 * 规范化用户对象（缺字段补默认值；`canExport` 缺失按 `false`）。
 * @param {*} raw
 * @returns {{id:*, username:string, displayName:string, email:string, phone:string, organization:string, roles:string[], teachingRole:string|null, canExport:boolean}}
 */
export function normalizeUser(raw) {
  const u = raw && typeof raw === 'object' ? raw : {};
  const roles = Array.isArray(u.roles) ? u.roles.filter(r => typeof r === 'string') : [];
  return {
    id: u.id === undefined ? null : u.id,
    username: typeof u.username === 'string' ? u.username : '',
    displayName: typeof u.displayName === 'string' && u.displayName ? u.displayName : (typeof u.username === 'string' ? u.username : ''),
    email: typeof u.email === 'string' ? u.email : '',
    phone: typeof u.phone === 'string' ? u.phone : '',
    organization: typeof u.organization === 'string' ? u.organization : '',
    roles,
    teachingRole: typeof u.teachingRole === 'string' ? u.teachingRole : null,
    canExport: u.canExport === true
  };
}

/** 角色展示文案（与旧页 `roleLabel` 同口径） */
export function roleLabel(roles) {
  const list = Array.isArray(roles) ? roles : [];
  if (!list.length) return '无权限';
  const map = ROLE_LABELS;
  if (list.includes('admin')) {
    const others = list.filter(r => r !== 'admin').map(r => map[r] || r);
    return others.length ? '系统管理员 / ' + others.join(' / ') : '系统管理员';
  }
  const all = ['creator', 'annotator', 'adjudicator'];
  if (all.every(r => list.includes(r))) return '全部角色';
  return list.map(r => map[r] || r).join(' / ');
}

export function createAuthStore() {
  const state = reactiveState({ user: null });

  function setUser(raw) {
    state.user = raw ? normalizeUser(raw) : null;
    return state.user;
  }

  function clear() {
    state.user = null;
  }

  /** 从 `/auth/me` 加载当前用户 */
  async function loadMe(api) {
    const me = await api.me();
    return setUser(me);
  }

  return {
    state,
    setUser,
    clear,
    loadMe,
    get user() { return state.user; },
    roles() { return state.user ? state.user.roles.slice() : []; },
    isAdmin() { return this.roles().includes('admin'); },
    isCreator() { return this.roles().includes('creator'); },
    canCreateTask() { return this.isAdmin() || this.isCreator(); },
    canManageUsers() { return this.isAdmin(); },
    /** 账号级导出资格（`/auth/me.canExport`；缺失按 `false`） */
    canExport() { return !!(state.user && state.user.canExport === true); },
    displayName() { return state.user ? state.user.displayName : ''; },
    roleLabel() { return roleLabel(this.roles()); }
  };
}

export default createAuthStore;
