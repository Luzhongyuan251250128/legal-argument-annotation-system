'use strict';

/**
 * 鉴权中间件（P3 起统一 kernel/http 信封，spec §2.1）。
 *
 * - 缺 token → 401 `AUTH_REQUIRED`；
 * - token 非法/过期 → 401 `AUTH_EXPIRED`；
 * - 账号已注销/禁用 → 401 `ACCOUNT_DISABLED`；
 * - `creatorRequired` 非创建者/admin → 403 `FORBIDDEN_NOT_CREATOR`。
 *
 * 响应一律走 kernel `send(res, ServiceResult.fail(...), req.traceId)`（`{code,bizCode,message,data,traceId}`）。
 */

const jwt = require('jsonwebtoken');
const pool = require('../db');
const { send, ServiceResult } = require('../kernel/http');

function signToken(user) {
  return jwt.sign(
    { uid: user.id, username: user.username },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES || '7d' },
  );
}

function failUnauthorized(res, req, bizCode, message) {
  const traceId = req && typeof req.traceId === 'string' ? req.traceId : '';
  return send(res, ServiceResult.fail(401, bizCode, message, null, traceId), traceId);
}

async function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return failUnauthorized(res, req, 'AUTH_REQUIRED', '未登录');
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (e) {
    return failUnauthorized(res, req, 'AUTH_EXPIRED', '登录已过期');
  }
  try {
    const [rows] = await pool.query('SELECT status FROM users WHERE id = ? LIMIT 1', [payload.uid]);
    if (!rows[0] || Number(rows[0].status) !== 1) {
      return failUnauthorized(res, req, 'ACCOUNT_DISABLED', '账号已注销或禁用');
    }
    req.user = { id: payload.uid, username: payload.username };
    return next();
  } catch (e) {
    return failUnauthorized(res, req, 'AUTH_REQUIRED', '身份校验失败');
  }
}

async function creatorRequired(req, res, next) {
  const traceId = req && typeof req.traceId === 'string' ? req.traceId : '';
  try {
    const [rows] = await pool.query('SELECT roles FROM users WHERE id = ? LIMIT 1', [req.user.id]);
    if (!rows[0]) return failUnauthorized(res, req, 'AUTH_REQUIRED', '用户不存在');
    let roles = rows[0].roles;
    if (typeof roles === 'string') {
      try {
        roles = JSON.parse(roles);
      } catch (e) {
        roles = [];
      }
    }
    if (!Array.isArray(roles)) roles = [];
    if (!roles.includes('creator') && !roles.includes('admin')) {
      return send(
        res,
        ServiceResult.fail(403, 'FORBIDDEN_NOT_CREATOR', '当前账号无创建任务权限，请联系系统管理员授予。', null, traceId),
        traceId,
      );
    }
    return next();
  } catch (e) {
    return send(res, new Error('权限检查失败'), traceId);
  }
}

module.exports = { signToken, authRequired, creatorRequired };
