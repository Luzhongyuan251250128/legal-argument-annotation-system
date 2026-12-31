'use strict';

/**
 * 用户路由（保留路由；kernel+users 归属，spec §2「users.js」、§3.5、B5/G-07；P3 T12 统一信封）。
 *
 * - `GET /users`（用户/标注人/裁定人下拉）、`PUT /users/me`（个人资料）、`PUT /users/me/password`；
 * - `POST /users/me/deactivate` **仅** `UPDATE users SET status=0 WHERE id=?`：
 *   不物理删任何任务/标注/裁定/导出数据、不改 username；管理员不可被注销
 *   （422 `VALIDATION_ACTION_NOT_ALLOWED`）；本人注销审计 `MEMBER_PERMISSION` / `user.deactivate.self`。
 *
 * 响应统一 kernel/http 信封 `{code,bizCode,message,data,traceId}`；错误码取 60 码表。
 *
 * @param {{pool: object, txKernel: object, auditService: object}} deps
 * @returns {object} express.Router
 */
function createUsersRouter(deps = {}) {
  const { pool, txKernel, auditService } = deps;
  if (!pool) throw new TypeError('createUsersRouter requires pool');

  const express = require('express');
  const bcrypt = require('bcryptjs');
  const router = express.Router();
  const { send, ServiceResult } = require('../kernel/http');
  const { authRequired } = require('../middleware/auth');
  const { toUser } = require('./auth');

  const traceIdOf = (req) => (req && typeof req.traceId === 'string' ? req.traceId : '');
  const ok = (res, req, data) => send(res, ServiceResult.ok(data, traceIdOf(req)), traceIdOf(req));
  const failBiz = (res, req, status, bizCode, message, data) =>
    send(res, ServiceResult.fail(status, bizCode, message, data === undefined ? null : data, traceIdOf(req)), traceIdOf(req));

  /** 解析 roles（JSON 数组或字符串）。 */
  function parseRoles(value) {
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
      } catch (e) {
        return [];
      }
    }
    return [];
  }

  /**
   * 注销账号（供本人注销与管理端注销复用；B5/G-07）。
   * **仅**置 `users.status=0`：不删任何业务数据、不改 username。
   * @param {object} conn 事务连接
   * @param {number} targetUserId
   */
  async function deactivateUserAccount(conn, targetUserId) {
    await conn.query('UPDATE users SET status = 0 WHERE id = ?', [targetUserId]);
  }

  // 用户列表：annotators / adjudicators 供前端选择人员
  router.get('/', authRequired, async (req, res) => {
    try {
      const [rows] = await pool.query(
        'SELECT id, username, display_name, roles, teaching_role FROM users WHERE status = 1',
      );
      const users = rows.map((r) => ({
        id: r.id,
        userId: r.id,
        name: r.display_name,
        shortName: (r.display_name || '').slice(0, 1),
        roles: parseRoles(r.roles),
      }));
      const isAdmin = (roles) => Array.isArray(roles) && roles.includes('admin');
      const nonAdminUsers = users.filter((u) => !isAdmin(u.roles));
      const annotators = nonAdminUsers.map((u) => ({
        id: 'u' + u.id,
        userId: u.id,
        name: u.name,
        shortName: u.shortName,
      }));
      const adjudicators = users.map((u) => ({
        id: 'u' + u.id,
        userId: u.id,
        name: u.name,
        shortName: u.shortName,
      }));
      return ok(res, req, { items: users, annotators, adjudicators });
    } catch (e) {
      return send(res, e, traceIdOf(req));
    }
  });

  // 更新个人资料
  router.put('/me', authRequired, async (req, res) => {
    const { displayName, email, phone, organization } = req.body || {};
    if (!displayName || !displayName.trim()) {
      return failBiz(res, req, 422, 'VALIDATION_REQUIRED_FIELD_MISSING', '显示名称不能为空', {
        issues: [{ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'displayName', detail: '显示名称必填' }],
      });
    }
    try {
      await pool.query(
        'UPDATE users SET display_name = ?, email = ?, phone = ?, organization = ? WHERE id = ?',
        [displayName.trim(), email || null, phone || null, organization || null, req.user.id],
      );
      const [rows] = await pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [req.user.id]);
      return ok(res, req, toUser(rows[0]));
    } catch (e) {
      return send(res, e, traceIdOf(req));
    }
  });

  // 修改密码
  router.put('/me/password', authRequired, async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) {
      return failBiz(res, req, 422, 'VALIDATION_REQUIRED_FIELD_MISSING', '请填写完整');
    }
    if (newPassword.length < 8) {
      return failBiz(res, req, 422, 'VALIDATION_ACTION_NOT_ALLOWED', '新密码至少 8 位');
    }
    try {
      const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ? LIMIT 1', [req.user.id]);
      const user = rows[0];
      if (!user) return failBiz(res, req, 401, 'AUTH_REQUIRED', '用户不存在');
      const match = await bcrypt.compare(currentPassword, user.password_hash);
      if (!match) return failBiz(res, req, 422, 'VALIDATION_ACTION_NOT_ALLOWED', '当前密码不正确');
      if (currentPassword === newPassword) {
        return failBiz(res, req, 422, 'VALIDATION_ACTION_NOT_ALLOWED', '新密码不能与当前密码相同');
      }
      const hash = await bcrypt.hash(newPassword, 10);
      await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
      return ok(res, req, { ok: true });
    } catch (e) {
      return send(res, e, traceIdOf(req));
    }
  });

  // 个人注销（仅置 status=0；不删业务数据、不改 username；管理员不可注销）
  router.post('/me/deactivate', authRequired, async (req, res) => {
    try {
      const [userRows] = await pool.query('SELECT username, roles, status FROM users WHERE id = ? LIMIT 1', [
        req.user.id,
      ]);
      const row = userRows[0];
      if (!row) return failBiz(res, req, 401, 'AUTH_REQUIRED', '用户不存在');
      const roles = parseRoles(row.roles);
      if (roles.includes('admin')) {
        return failBiz(res, req, 422, 'VALIDATION_ACTION_NOT_ALLOWED', '系统管理员账号不可注销');
      }

      await txKernel.withTransaction(async (tx) => {
        await deactivateUserAccount(tx, req.user.id);
        await auditService.record(tx, {
          eventType: 'MEMBER_PERMISSION',
          action: 'user.deactivate.self',
          operatorId: req.user.id,
          operatorRole: null,
          entityType: 'user',
          entityId: req.user.id,
          before: { username: row.username, status: Number(row.status) },
          after: { status: 0 },
          result: 'SUCCESS',
          traceId: traceIdOf(req) || undefined,
          ip: req.ip === undefined ? null : req.ip,
        });
      });
      return ok(res, req, { ok: true });
    } catch (e) {
      return send(res, e, traceIdOf(req));
    }
  });

  return router;
}

/**
 * 旧调用兼容：注销账号（仅 `users.status=0`）。
 * @param {object} conn
 * @param {number} targetUserId
 */
async function deactivateUserAccount(conn, targetUserId) {
  await conn.query('UPDATE users SET status = 0 WHERE id = ?', [targetUserId]);
}

module.exports = createUsersRouter;
module.exports.createUsersRouter = createUsersRouter;
module.exports.deactivateUserAccount = deactivateUserAccount;
