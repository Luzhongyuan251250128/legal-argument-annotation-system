'use strict';

/**
 * 管理端路由（保留路由；kernel+admin 归属，spec §2「admin.js」、§3.5、§2.5、B4/B5；P3 T12 统一收尾）。
 *
 * - `GET  /admin/users`：用户与权限状态列表；
 * - `PUT  /admin/users/:id/creator`：授予/收回创建任务权限（同事务审计 `MEMBER_PERMISSION` /
 *   `user.creator.grant|revoke`）；
 * - `PUT  /admin/users/:id/can-export`：body `{grant:boolean}`，写 `users.can_export` 并审计
 *   `MEMBER_PERMISSION` / `user.can-export.grant|revoke`；响应 `{ok, userId, canExport}`；
 * - `GET  /admin/audit-logs`：查 `audit_logs` 新列（spec §2.5 items 新形），保留 `{items,total,page,pageSize}`；
 * - `POST /admin/users/:id/deactivate`：仅 `UPDATE users SET status=0`（不删业务数据、不改 username）；
 *   管理员不可注销（422 `VALIDATION_ACTION_NOT_ALLOWED`）；审计 `MEMBER_PERMISSION` / `user.deactivate`。
 *
 * P3 T12 清理：删除 P2 过渡期对旧 `audit_logs` 旧列的回退分支（v2 已切库）；统一 kernel/http 信封；
 * 非管理员 403 统一 `FORBIDDEN_NOT_GUIDE_ADMIN` 并写 `ACCESS_DENIED / access.denied / DENIED` 审计。
 *
 * @param {{pool: object, txKernel: object, auditService: object}} deps
 * @returns {object} express.Router
 */
function createAdminRouter(deps = {}) {
  const { pool, txKernel, auditService, permissionService } = deps;
  if (!pool) throw new TypeError('createAdminRouter requires pool');

  const express = require('express');
  const router = express.Router();
  const { send, ServiceResult } = require('../kernel/http');
  const { authRequired } = require('../middleware/auth');
  const { deactivateUserAccount } = require('./users');

  const traceIdOf = (req) => (req && typeof req.traceId === 'string' ? req.traceId : '');
  const ok = (res, req, data) => send(res, ServiceResult.ok(data, traceIdOf(req)), traceIdOf(req));
  const failBiz = (res, req, status, bizCode, message, data) =>
    send(res, ServiceResult.fail(status, bizCode, message, data === undefined ? null : data, traceIdOf(req)), traceIdOf(req));

  function parseRoles(v) {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') {
      try {
        const parsed = JSON.parse(v);
        return Array.isArray(parsed) ? parsed : [];
      } catch (e) {
        return [];
      }
    }
    return [];
  }

  // 仅系统管理员可访问（403 统一 FORBIDDEN_NOT_GUIDE_ADMIN + ACCESS_DENIED 审计）
  async function requireAdmin(req, res, next) {
    try {
      if (permissionService && typeof permissionService.assertGuideAdmin === 'function') {
        const pre = await permissionService.assertGuideAdmin({ userId: req.user.id });
        if (pre && pre.ok === true) return next();
        if (pre && (pre.httpStatus === 403 || pre.httpStatus === 401)) {
          if (pre.httpStatus === 403 && auditService && typeof auditService.recordDeniedOutsideTx === 'function') {
            await auditService.recordDeniedOutsideTx(pool, {
              eventType: 'ACCESS_DENIED',
              action: 'access.denied',
              operatorId: req.user.id,
              operatorRole: null,
              taskId: null,
              taskDocumentId: null,
              entityType: 'admin',
              entityId: null,
              before: null,
              after: { bizCode: pre.bizCode, path: req.path },
              result: 'DENIED',
              traceId: traceIdOf(req) || undefined,
              ip: req.ip === undefined ? null : req.ip,
            });
          }
          return failBiz(
            res,
            req,
            pre.httpStatus,
            pre.bizCode || (pre.httpStatus === 401 ? 'AUTH_REQUIRED' : 'FORBIDDEN_NOT_GUIDE_ADMIN'),
            pre.httpStatus === 403 ? '仅系统管理员可执行此操作' : '未登录',
          );
        }
      }
      const [rows] = await pool.query('SELECT roles FROM users WHERE id = ? LIMIT 1', [req.user.id]);
      if (!rows[0]) return failBiz(res, req, 401, 'AUTH_REQUIRED', '用户不存在');
      const roles = parseRoles(rows[0].roles);
      if (!roles.includes('admin')) {
        if (auditService && typeof auditService.recordDeniedOutsideTx === 'function') {
          await auditService.recordDeniedOutsideTx(pool, {
            eventType: 'ACCESS_DENIED',
            action: 'access.denied',
            operatorId: req.user.id,
            operatorRole: null,
            taskId: null,
            taskDocumentId: null,
            entityType: 'admin',
            entityId: null,
            before: null,
            after: { bizCode: 'FORBIDDEN_NOT_GUIDE_ADMIN', path: req.path },
            result: 'DENIED',
            traceId: traceIdOf(req) || undefined,
            ip: req.ip === undefined ? null : req.ip,
          });
        }
        return failBiz(res, req, 403, 'FORBIDDEN_NOT_GUIDE_ADMIN', '仅系统管理员可执行此操作');
      }
      return next();
    } catch (e) {
      return send(res, e, traceIdOf(req));
    }
  }

  // 列出所有用户及权限状态
  router.get('/users', authRequired, requireAdmin, async (req, res) => {
    try {
      const [rows] = await pool.query(
        'SELECT id, username, display_name, roles, teaching_role, status, can_export FROM users ORDER BY id',
      );
      const items = rows.map((r) => {
        const roles = parseRoles(r.roles);
        const canExportFlag = Number(r.can_export) === 1;
        return {
          id: r.id,
          username: r.username,
          displayName: r.display_name,
          teachingRole: r.teaching_role,
          status: r.status,
          roles,
          canExport: canExportFlag || roles.includes('creator'),
          isAdmin: roles.includes('admin'),
          canCreate: roles.includes('creator') || roles.includes('admin'),
          canAnnotate: roles.includes('annotator'),
          canAdjudicate: roles.includes('adjudicator'),
        };
      });
      return ok(res, req, { items });
    } catch (e) {
      return send(res, e, traceIdOf(req));
    }
  });

  // 授予 / 收回某用户的创建任务权限（同事务写审计 MEMBER_PERMISSION / user.creator.grant|revoke）
  router.put('/users/:id/creator', authRequired, requireAdmin, async (req, res) => {
    const targetId = Number(req.params.id);
    const grant = !!(req.body && req.body.grant);
    if (!targetId) return failBiz(res, req, 422, 'VALIDATION_REQUIRED_FIELD_MISSING', '用户 ID 无效');
    try {
      const result = await txKernel.withTransaction(async (tx) => {
        const [rows] = await tx.query('SELECT username, roles FROM users WHERE id = ? LIMIT 1', [targetId]);
        const user = rows[0];
        if (!user) return { notFound: true };
        const oldRoles = parseRoles(user.roles);
        if (oldRoles.includes('admin') && !grant) {
          return { adminBlocked: true };
        }
        let roles = oldRoles.slice();
        const has = roles.includes('creator');
        if (grant && !has) roles.push('creator');
        if (!grant && has) roles = roles.filter((r) => r !== 'creator');
        await tx.query('UPDATE users SET roles = ? WHERE id = ?', [JSON.stringify(roles), targetId]);
        await auditService.record(tx, {
          eventType: 'MEMBER_PERMISSION',
          action: grant ? 'user.creator.grant' : 'user.creator.revoke',
          operatorId: req.user.id,
          operatorRole: 'admin',
          entityType: 'user',
          entityId: targetId,
          before: { roles: oldRoles },
          after: { roles },
          result: 'SUCCESS',
          traceId: traceIdOf(req) || undefined,
          ip: req.ip === undefined ? null : req.ip,
        });
        return { roles };
      });

      if (result.notFound) return failBiz(res, req, 404, 'NOT_FOUND_TASK', '用户不存在', { resource: 'USER', id: targetId });
      if (result.adminBlocked) {
        return failBiz(res, req, 422, 'VALIDATION_ACTION_NOT_ALLOWED', '系统管理员的创建任务权限不可收回');
      }
      return ok(res, req, {
        ok: true,
        userId: targetId,
        canCreate: grant || result.roles.includes('admin'),
        roles: result.roles,
      });
    } catch (e) {
      return send(res, e, traceIdOf(req));
    }
  });

  // 授予 / 收回导出资格（PUT /admin/users/:id/can-export；B4/G-05）
  router.put('/users/:id/can-export', authRequired, requireAdmin, async (req, res) => {
    const targetId = Number(req.params.id);
    if (!targetId) return failBiz(res, req, 422, 'VALIDATION_REQUIRED_FIELD_MISSING', '用户 ID 无效');
    if (typeof (req.body || {}).grant !== 'boolean') {
      return failBiz(res, req, 422, 'VALIDATION_REQUIRED_FIELD_MISSING', 'grant 必须为 boolean');
    }
    const grant = req.body.grant;
    try {
      const result = await txKernel.withTransaction(async (tx) => {
        const [rows] = await tx.query('SELECT username, can_export FROM users WHERE id = ? LIMIT 1', [targetId]);
        const user = rows[0];
        if (!user) return { notFound: true };
        const before = Number(user.can_export) === 1;
        await tx.query('UPDATE users SET can_export = ? WHERE id = ?', [grant ? 1 : 0, targetId]);
        await auditService.record(tx, {
          eventType: 'MEMBER_PERMISSION',
          action: grant ? 'user.can-export.grant' : 'user.can-export.revoke',
          operatorId: req.user.id,
          operatorRole: 'admin',
          entityType: 'user',
          entityId: targetId,
          before: { canExport: before },
          after: { canExport: grant },
          result: 'SUCCESS',
          traceId: traceIdOf(req) || undefined,
          ip: req.ip === undefined ? null : req.ip,
        });
        return { canExport: grant };
      });
      if (result.notFound) return failBiz(res, req, 404, 'NOT_FOUND_TASK', '用户不存在', { resource: 'USER', id: targetId });
      return ok(res, req, { ok: true, userId: targetId, canExport: result.canExport });
    } catch (e) {
      return send(res, e, traceIdOf(req));
    }
  });

  // 获取审计日志（分页；新列 items 形如 spec §2.5）
  router.get('/audit-logs', authRequired, requireAdmin, async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.max(10, parseInt(req.query.pageSize, 10) || 20);
    const offset = (page - 1) * pageSize;
    const filters = [];
    const params = [];
    if (typeof req.query.eventType === 'string' && req.query.eventType !== '') {
      filters.push('a.event_type = ?');
      params.push(req.query.eventType);
    }
    if (typeof req.query.result === 'string' && req.query.result !== '') {
      filters.push('a.result = ?');
      params.push(req.query.result);
    }
    if (req.query.taskId !== undefined && req.query.taskId !== '') {
      filters.push('a.task_id = ?');
      params.push(Number(req.query.taskId));
    }
    if (req.query.operatorId !== undefined && req.query.operatorId !== '') {
      filters.push('a.operator_id = ?');
      params.push(Number(req.query.operatorId));
    }
    const whereSql = filters.length > 0 ? `WHERE ${filters.join(' AND ')}` : '';

    try {
      const [countRows] = await pool.query(
        `SELECT COUNT(*) AS total FROM audit_logs a ${whereSql}`,
        params,
      );
      const total = Number(countRows[0].total || 0);
      const [rows] = await pool.query(
        'SELECT a.id, a.event_type, a.action, a.operator_id, u.display_name AS operator_name, a.operator_role, ' +
          'a.task_id, a.task_document_id, a.entity_type, a.entity_id, a.before_json, a.after_json, a.result, ' +
          'a.trace_id, a.ip, a.created_at FROM audit_logs a LEFT JOIN users u ON u.id = a.operator_id ' +
          `${whereSql} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
        [...params, pageSize, offset],
      );
      const items = rows.map((r) => {
        let before = r.before_json;
        let after = r.after_json;
        try {
          before = typeof before === 'string' ? JSON.parse(before) : before;
        } catch (e) {
          /* 保留原值 */
        }
        try {
          after = typeof after === 'string' ? JSON.parse(after) : after;
        } catch (e) {
          /* 保留原值 */
        }
        return {
          id: r.id,
          eventType: r.event_type,
          action: r.action,
          operatorId: r.operator_id,
          operatorName: r.operator_name || null,
          operatorRole: r.operator_role,
          taskId: r.task_id,
          taskDocumentId: r.task_document_id,
          entityType: r.entity_type,
          entityId: r.entity_id,
          before,
          after,
          result: r.result,
          traceId: r.trace_id,
          ip: r.ip,
          createdAt: r.created_at,
        };
      });
      return ok(res, req, { items, total, page, pageSize });
    } catch (e) {
      return send(res, e, traceIdOf(req));
    }
  });

  // 管理员注销其他用户（仅置 status=0；管理员不可注销；审计 user.deactivate）
  router.post('/users/:id/deactivate', authRequired, requireAdmin, async (req, res) => {
    const targetId = Number(req.params.id);
    if (!targetId) return failBiz(res, req, 422, 'VALIDATION_REQUIRED_FIELD_MISSING', '用户 ID 无效');

    try {
      const result = await txKernel.withTransaction(async (tx) => {
        const [rows] = await tx.query('SELECT username, roles, status FROM users WHERE id = ? LIMIT 1', [targetId]);
        const row = rows[0];
        if (!row) return { notFound: true };
        const targetRoles = parseRoles(row.roles);
        if (targetRoles.includes('admin')) {
          return { adminBlocked: true };
        }
        await deactivateUserAccount(tx, targetId);
        await auditService.record(tx, {
          eventType: 'MEMBER_PERMISSION',
          action: 'user.deactivate',
          operatorId: req.user.id,
          operatorRole: 'admin',
          entityType: 'user',
          entityId: targetId,
          before: { username: row.username, status: Number(row.status) },
          after: { status: 0 },
          result: 'SUCCESS',
          traceId: traceIdOf(req) || undefined,
          ip: req.ip === undefined ? null : req.ip,
        });
        return { ok: true };
      });

      if (result.notFound) return failBiz(res, req, 404, 'NOT_FOUND_TASK', '用户不存在', { resource: 'USER', id: targetId });
      if (result.adminBlocked) {
        return failBiz(res, req, 422, 'VALIDATION_ACTION_NOT_ALLOWED', '系统管理员账号不可注销');
      }
      return ok(res, req, { ok: true });
    } catch (e) {
      return send(res, e, traceIdOf(req));
    }
  });

  return router;
}

module.exports = createAdminRouter;
module.exports.createAdminRouter = createAdminRouter;
