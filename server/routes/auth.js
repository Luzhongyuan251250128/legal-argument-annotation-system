'use strict';

/**
 * 认证路由（保留路由；P3 T12 起统一 kernel/http 信封 `{code,bizCode,message,data,traceId}`）。
 *
 * - `POST /auth/login` → `data: {token, user}`（`user` 含 `canExport`，见 `toUser`）
 * - `POST /auth/logout` → `data: {ok: true}`
 * - `GET  /auth/me` → `data: user`
 * - `POST /auth/register` → `data: {id, username, displayName, roles: [], teachingRole, canExport: false}`
 *
 * 错误：缺字段/格式非法 → 422；凭据错误/未登录 → 401 `AUTH_REQUIRED`/`AUTH_EXPIRED`/`ACCOUNT_DISABLED`。
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { send, ServiceResult } = require('../kernel/http');
const { signToken, authRequired } = require('../middleware/auth');

const router = express.Router();

const traceIdOf = (req) => (req && typeof req.traceId === 'string' ? req.traceId : '');
const okEnvelope = (res, req, data) => send(res, ServiceResult.ok(data, traceIdOf(req)), traceIdOf(req));
const failEnvelope = (res, req, status, bizCode, message, data) =>
  send(res, ServiceResult.fail(status, bizCode, message, data === undefined ? null : data, traceIdOf(req)), traceIdOf(req));

// 转换用户对象为前端格式
function toUser(row) {
  if (!row) return null;
  const roles = safeParseJSON(row.roles, []);
  const roleList = Array.isArray(roles) ? roles : [];
  // canExport 口径与 kernel assertCanExport 一致（账号级：can_export===1 或 roles 含 'creator'）
  const canExport = Number(row.can_export) === 1 || roleList.includes('creator');
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    email: row.email,
    phone: row.phone,
    organization: row.organization,
    roles: roleList,
    teachingRole: row.teaching_role,
    canExport,
  };
}

function safeParseJSON(v, fallback) {
  if (v == null) return fallback;
  if (typeof v === 'object') return v;
  try {
    return JSON.parse(v);
  } catch (e) {
    return fallback;
  }
}

// 登录
router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return failEnvelope(res, req, 422, 'VALIDATION_REQUIRED_FIELD_MISSING', '请输入用户名和密码', {
      issues: [{ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'username/password', detail: '用户名和密码必填' }],
    });
  }
  try {
    const [rows] = await pool.query(
      'SELECT * FROM users WHERE username = ? AND status = 1 LIMIT 1',
      [username],
    );
    const user = rows[0];
    if (!user) return failEnvelope(res, req, 401, 'AUTH_REQUIRED', '用户名或密码不正确');
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return failEnvelope(res, req, 401, 'AUTH_REQUIRED', '用户名或密码不正确');
    const token = signToken(user);
    return okEnvelope(res, req, { token, user: toUser(user) });
  } catch (e) {
    return send(res, e, traceIdOf(req));
  }
});

// 退出（无状态 JWT 无需服务端处理）
router.post('/logout', authRequired, (req, res) => okEnvelope(res, req, { ok: true }));

// 当前用户信息
router.get('/me', authRequired, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM users WHERE id = ? LIMIT 1',
      [req.user.id],
    );
    return okEnvelope(res, req, toUser(rows[0]));
  } catch (e) {
    return send(res, e, traceIdOf(req));
  }
});

// 注册：默认无任何角色
router.post('/register', async (req, res) => {
  const { username, displayName, password, teachingRole } = req.body || {};
  if (!username || !displayName || !password) {
    return failEnvelope(res, req, 422, 'VALIDATION_REQUIRED_FIELD_MISSING', '缺少必要字段');
  }
  if (username.length < 3) {
    return failEnvelope(res, req, 422, 'VALIDATION_ACTION_NOT_ALLOWED', '用户名至少 3 位');
  }
  if (!/^[A-Za-z0-9_]+$/.test(username)) {
    return failEnvelope(res, req, 422, 'VALIDATION_ACTION_NOT_ALLOWED', '用户名仅支持字母、数字和下划线');
  }
  if (password.length < 6) {
    return failEnvelope(res, req, 422, 'VALIDATION_ACTION_NOT_ALLOWED', '密码至少 6 位');
  }
  const role = teachingRole === 'teacher' ? 'teacher' : 'student';
  try {
    const [exist] = await pool.query(
      'SELECT id FROM users WHERE username = ? LIMIT 1',
      [username],
    );
    if (exist.length) return failEnvelope(res, req, 422, 'VALIDATION_ACTION_NOT_ALLOWED', '用户名已被占用');
    const hash = await bcrypt.hash(password, 10);
    const [r] = await pool.query(
      'INSERT INTO users (username, password_hash, display_name, roles, teaching_role) VALUES (?, ?, ?, ?, ?)',
      [username, hash, displayName, JSON.stringify([]), role],
    );
    return okEnvelope(res, req, {
      id: r.insertId,
      username,
      displayName,
      roles: [],
      teachingRole: role,
      canExport: false,
    });
  } catch (e) {
    return send(res, e, traceIdOf(req));
  }
});

module.exports = router;
module.exports.toUser = toUser;
module.exports.safeParseJSON = safeParseJSON;
