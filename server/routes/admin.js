'use strict';

/**
 * 管理端路由（保留路由；kernel+admin 归属，spec §2「admin.js」、§3.5、§2.5、B4/B5）。
 *
 * P2 改造（与 db 新 `audit_logs` 列生效 / `DB_NAME` 切 v2 同批）：
 * - `PUT /admin/users/:id/creator`：`withTransaction` 包 roles 更新 + `AuditService.record(tx, …)`
 *   （`MEMBER_PERMISSION` / `user.creator.grant|revoke`，同事务不吞错）；
 * - `POST /admin/users/:id/deactivate`：仅 `UPDATE users SET status=0`（不删业务数据、不改 username）；
 *   管理员不可注销（422 `VALIDATION_ACTION_NOT_ALLOWED`）；审计 `MEMBER_PERMISSION` / `user.deactivate`；
 * - `PUT /admin/users/:id/can-export`（新增）：body `{grant: boolean}`，写 `users.can_export` 并审计
 *   `MEMBER_PERMISSION` / `user.can-export.grant|revoke`；响应 `{ok, userId, canExport}`；
 * - `GET /admin/audit-logs`：改查新列（§2.5 items 新形），保留 `{items,total,page,pageSize}` 与可选过滤。
 *
 * 过渡兼容：`DB_NAME` 仍为旧库 `argument_annotator` 时，`audit_logs` 无新列 → 审计写入/查询在
 * 捕获 `ER_BAD_FIELD_ERROR(1054)` 后回退旧列实现（P3 切库完成后随旧实现一并删除）。
 * 信封：保留路由 P3 统一切新信封；P1–P2 保持旧 `{code,message,data}`（失败附 `bizCode`）。
 *
 * @param {{pool: object, txKernel: object, auditService: object}} deps
 * @returns {object} express.Router
 */
function createAdminRouter(deps = {}) {
  const { pool, txKernel, auditService } = deps;
  if (!pool) throw new TypeError('createAdminRouter requires pool');

  const express = require('express');
  const router = express.Router();
  const { ok, fail } = require('../utils/response');
  const { authRequired } = require('../middleware/auth');
  const { deactivateUserAccount } = require('./users');

  /** 旧信封 + bizCode 附加（P3 统一切新信封前的过渡形态）。 */
  const failWithBiz = (res, message, status, bizCode) =>
    res.status(status).json({ code: status, bizCode, message, data: null });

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

  /** 是否为「未知列」错误（旧库 `audit_logs` 无新列时的回退判定）。 */
  const isUnknownColumnError = (err) =>
    !!err && (err.code === 'ER_BAD_FIELD_ERROR' || err.errno === 1054 || err.number === 1054);

  // 仅系统管理员可访问
  async function requireAdmin(req, res, next) {
    try {
      const [rows] = await pool.query('SELECT roles FROM users WHERE id = ? LIMIT 1', [req.user.id]);
      if (!rows[0]) return failWithBiz(res, '用户不存在', 401, 'AUTH_REQUIRED');
      const roles = parseRoles(rows[0].roles);
      if (!roles.includes('admin')) {
        // P3 统一为 403 FORBIDDEN_NOT_GUIDE_ADMIN；P2 先附加 bizCode 便于前端兼容
        return failWithBiz(res, '仅系统管理员可执行此操作', 403, 'FORBIDDEN_NOT_GUIDE_ADMIN');
      }
      return next();
    } catch (e) {
      return fail(res, '权限检查失败：' + e.message, 500, 500);
    }
  }

  /**
   * 写审计（新列优先；旧库窗口回退旧列实现）。
   * @param {object} tx 事务连接
   * @param {object} event AuditEvent（13 字段）
   * @param {{legacyUserId:number, legacyEntityType:string, legacyEntityId:number, legacyPayload:object}} legacy
   */
  async function writeAudit(tx, event, legacy) {
    try {
      await auditService.record(tx, event);
    } catch (err) {
      if (!isUnknownColumnError(err)) throw err;
      // 旧库窗口：audit_logs 无新列，回退旧列写入（P3 后随旧库一并移除）
      await tx.query(
        'INSERT INTO audit_logs (user_id, action, entity_type, entity_id, payload) VALUES (?, ?, ?, ?, ?)',
        [
          legacy.legacyUserId,
          event.action,
          legacy.legacyEntityType,
          legacy.legacyEntityId,
          JSON.stringify(legacy.legacyPayload || {}),
        ],
      );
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
      ok(res, { items });
    } catch (e) {
      fail(res, '查询失败：' + e.message);
    }
  });

  // 授予 / 收回某用户的创建任务权限（同事务写审计 MEMBER_PERMISSION / user.creator.grant|revoke）
  router.put('/users/:id/creator', authRequired, requireAdmin, async (req, res) => {
    const targetId = Number(req.params.id);
    const grant = !!(req.body && req.body.grant);
    if (!targetId) return failWithBiz(res, '用户 ID 无效', 422, 'VALIDATION_REQUIRED_FIELD_MISSING');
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
        await writeAudit(
          tx,
          {
            eventType: 'MEMBER_PERMISSION',
            action: grant ? 'user.creator.grant' : 'user.creator.revoke',
            operatorId: req.user.id,
            operatorRole: 'admin',
            entityType: 'user',
            entityId: targetId,
            before: { roles: oldRoles },
            after: { roles },
            result: 'SUCCESS',
            traceId: typeof req.traceId === 'string' ? req.traceId : undefined,
            ip: req.ip === undefined ? null : req.ip,
          },
          {
            legacyUserId: req.user.id,
            legacyEntityType: 'user',
            legacyEntityId: targetId,
            legacyPayload: { targetUsername: user.username, byUsername: req.user.username, roles },
          },
        );
        return { roles };
      });

      if (result.notFound) return failWithBiz(res, '用户不存在', 404, 'NOT_FOUND_TASK');
      if (result.adminBlocked) {
        return failWithBiz(res, '系统管理员的创建任务权限不可收回', 422, 'VALIDATION_ACTION_NOT_ALLOWED');
      }
      ok(res, {
        ok: true,
        userId: targetId,
        canCreate: grant || result.roles.includes('admin'),
        roles: result.roles,
      });
    } catch (e) {
      fail(res, '更新失败：' + e.message);
    }
  });

  // 新增：授予 / 收回导出资格（PUT /admin/users/:id/can-export；B4/G-05）
  router.put('/users/:id/can-export', authRequired, requireAdmin, async (req, res) => {
    const targetId = Number(req.params.id);
    if (!targetId) return failWithBiz(res, '用户 ID 无效', 422, 'VALIDATION_REQUIRED_FIELD_MISSING');
    if (typeof (req.body || {}).grant !== 'boolean') {
      return failWithBiz(res, 'grant 必须为 boolean', 422, 'VALIDATION_REQUIRED_FIELD_MISSING');
    }
    const grant = req.body.grant;
    try {
      const result = await txKernel.withTransaction(async (tx) => {
        const [rows] = await tx.query('SELECT username, can_export FROM users WHERE id = ? LIMIT 1', [targetId]);
        const user = rows[0];
        if (!user) return { notFound: true };
        const before = Number(user.can_export) === 1;
        await tx.query('UPDATE users SET can_export = ? WHERE id = ?', [grant ? 1 : 0, targetId]);
        await writeAudit(
          tx,
          {
            eventType: 'MEMBER_PERMISSION',
            action: grant ? 'user.can-export.grant' : 'user.can-export.revoke',
            operatorId: req.user.id,
            operatorRole: 'admin',
            entityType: 'user',
            entityId: targetId,
            before: { canExport: before },
            after: { canExport: grant },
            result: 'SUCCESS',
            traceId: typeof req.traceId === 'string' ? req.traceId : undefined,
            ip: req.ip === undefined ? null : req.ip,
          },
          {
            legacyUserId: req.user.id,
            legacyEntityType: 'user',
            legacyEntityId: targetId,
            legacyPayload: { targetUsername: user.username, canExport: grant },
          },
        );
        return { canExport: grant };
      });
      if (result.notFound) return failWithBiz(res, '用户不存在', 404, 'NOT_FOUND_TASK');
      ok(res, { ok: true, userId: targetId, canExport: result.canExport });
    } catch (e) {
      fail(res, '更新失败：' + e.message);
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
      ok(res, { items, total, page, pageSize });
    } catch (e) {
      if (!isUnknownColumnError(e)) return fail(res, '查询审计日志失败：' + e.message);
      // 旧库窗口：audit_logs 无新列，回退旧列查询
      try {
        const [countRows] = await pool.query('SELECT COUNT(*) AS total FROM audit_logs');
        const [rows] = await pool.query(
          'SELECT a.id, a.user_id, u.display_name AS username, a.action, a.entity_type, a.entity_id, a.payload, ' +
            'a.created_at FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT ? OFFSET ?',
          [pageSize, offset],
        );
        const items = rows.map((r) => {
          let payload = r.payload;
          if (typeof payload === 'string') {
            try {
              payload = JSON.parse(payload);
            } catch (err) {
              /* 保留原值 */
            }
          }
          return {
            id: r.id,
            userId: r.user_id,
            username: r.username || '系统/未知',
            action: r.action,
            entityType: r.entity_type,
            entityId: r.entity_id,
            payload,
            createdAt: r.created_at,
          };
        });
        return ok(res, { items, total: Number(countRows[0].total || 0), page, pageSize });
      } catch (fallbackErr) {
        return fail(res, '查询审计日志失败：' + fallbackErr.message);
      }
    }
  });

  // 管理员注销其他用户（仅置 status=0；管理员不可注销；审计 user.deactivate）
  router.post('/users/:id/deactivate', authRequired, requireAdmin, async (req, res) => {
    const targetId = Number(req.params.id);
    if (!targetId) return failWithBiz(res, '用户 ID 无效', 422, 'VALIDATION_REQUIRED_FIELD_MISSING');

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
        await writeAudit(
          tx,
          {
            eventType: 'MEMBER_PERMISSION',
            action: 'user.deactivate',
            operatorId: req.user.id,
            operatorRole: 'admin',
            entityType: 'user',
            entityId: targetId,
            before: { username: row.username, status: Number(row.status) },
            after: { status: 0 },
            result: 'SUCCESS',
            traceId: typeof req.traceId === 'string' ? req.traceId : undefined,
            ip: req.ip === undefined ? null : req.ip,
          },
          {
            legacyUserId: req.user.id,
            legacyEntityType: 'user',
            legacyEntityId: targetId,
            legacyPayload: { targetUsername: row.username },
          },
        );
        return { ok: true };
      });

      if (result.notFound) return failWithBiz(res, '用户不存在', 404, 'NOT_FOUND_TASK');
      if (result.adminBlocked) {
        return failWithBiz(res, '系统管理员账号不可注销', 422, 'VALIDATION_ACTION_NOT_ALLOWED');
      }
      ok(res, { ok: true });
    } catch (e) {
      fail(res, '注销失败：' + e.message);
    }
  });

  return router;
}

module.exports = createAdminRouter;
module.exports.createAdminRouter = createAdminRouter;
