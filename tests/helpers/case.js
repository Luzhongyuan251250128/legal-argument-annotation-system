'use strict';

/**
 * tests/helpers/case.js —— L2 集成 / L3 E2E 的用例夹具外壳（qa-verify 所有）
 *
 * 依据：docs/specs/qa-verify.md §2.4（断言结构：HTTP + DB、每条 TC 独立重建基线）、§3 L2/L3 行、
 *      §2.5（冻结契约）、docs/plans/qa-verify.md T7/T9/T10。
 *
 * 职责：
 *   - 进程内启动 app（B5 `createApp({pool})`，require 不 listen）并用 supertest 发请求（不占端口）；
 *   - 每条用例独立 `setup(baseline)` 重建测试库（`tests/db/fixtures.js`），结束后 `cleanup()` 回到 schema+seed；
 *   - 因重建测试库会 DROP/CREATE DATABASE，app 持有「可重绑定连接池」（tests/helpers/db.js#createResettablePool），
 *     每条用例 setup 后换绑到新建的真实 mysql2 pool，避免旧连接 1049；
 *   - 只经 HTTP 调用 + SQL 断言测试库：不 require server/modules/**、server/routes/** 与任何 service/repo 内部名。
 *
 * 失败口径：B5 导出契约未落地时 `start()` 直接抛 ConfigError（不连库、不 listen、不 skip）；
 *   node:test 的 before 钩子报错会让本文件的全部用例失败（不计通过）。
 */

const assert = require('node:assert/strict');

const env = require('../config/env');
const dbHelper = require('./db');
const http = require('./http');
const A = require('./assert');
const fixtures = require('../db/fixtures');
const teachingFixtures = require('../db/teaching-fixtures');
const ids = require('../fixtures/ids');

function createCaseHarness() {
  const resettable = dbHelper.createResettablePool();
  let currentPool = null;
  let appHandle = null;
  let client = null;
  let ctx = null;

  /** 启动进程内 app（B5 未就绪时立即抛错；不触碰数据库）。 */
  async function start() {
    http.assertInProcessAppReady();
    await loadFreshApp();
    return appHandle;
  }

  /**
   * 重新加载 app：旧保留路由（/auth/login 等）在模块顶层捕获 `server/db.js` 单例池，
   * 重建测试库后必须换新池（否则旧连接 1049），因此每条用例 setup 后重建 app。
   */
  async function loadFreshApp() {
    await http.resetInProcessAppCaches();
    appHandle = http.loadApp({ pool: resettable.pool });
    client = http.createSupertestClient(appHandle.app);
    return appHandle;
  }

  /** 重建测试库并加载基线 + 换绑连接池（每条用例独立）。 */
  async function setup(baseline, options) {
    await closeCurrentPool();
    ctx = await fixtures.setup(baseline, options);
    currentPool = dbHelper.createPool();
    resettable.use(currentPool);
    await loadFreshApp();
    return ctx;
  }

  /** 加载自包含 P3 变体夹具（`00_seed_base.sql` + `c_tc_uc12_<variant>.sql`，不叠加基线）。 */
  async function setupVariant(variant, options) {
    return setup('C', { ...(options || {}), variant });
  }

  /**
   * P4 教学用例底座：bootstrap（27 表）→ teaching_schema（+15 teaching_*）→ 00_seed_base.sql
   * → [productionFixtures] → teaching_demo.sql（班级 #1/#2、成员 #1–#8、知识点 #1–#5）。
   * 每条用例独立重建；`cleanup()` 重新 bootstrap 回到 schema + seed only（27 表，无 teaching_*）。
   */
  async function setupTeaching(options) {
    await closeCurrentPool();
    ctx = await teachingFixtures.setupTeaching(options);
    currentPool = dbHelper.createPool();
    resettable.use(currentPool);
    await loadFreshApp();
    return ctx;
  }

  /** 用例收尾：关池（含 server/db 单例池）→ 测试库回到 schema + seed only。 */
  async function cleanup() {
    ctx = null;
    await closeCurrentPool();
    await http.closeCachedDefaultPool();
    await fixtures.cleanup();
  }

  async function closeCurrentPool() {
    resettable.use(null);
    if (currentPool) {
      const old = currentPool;
      currentPool = null;
      await dbHelper.closePool(old).catch(() => {});
    }
  }

  /** 进程收尾（不重建库；释放全部连接池，避免 node --test 挂起）。 */
  async function stop() {
    ctx = null;
    await closeCurrentPool();
    await http.closeTrackedDefaultPools();
  }

  function pool() {
    if (!currentPool) throw new Error('case harness：测试连接池未绑定（先 await h.setup(baseline)）');
    return currentPool;
  }

  function request(req) {
    if (!client) throw new Error('case harness：app 未启动（先 before(() => h.start())）');
    return client.request(req);
  }

  async function login(username, password) {
    const res = await request({
      method: 'POST',
      path: '/auth/login',
      body: { username, password: password || ids.FIXTURE_USER_PASSWORD },
    });
    const body = res.body || {};
    const data = body.data || {};
    const token = data.token || data.accessToken || body.token;
    assert.ok(
      token,
      `登录失败：username=${username} HTTP ${res.status} body=${JSON.stringify(body).slice(0, 300)}`,
    );
    return token;
  }

  /** 以夹具用户 id 登录（用户名从测试库 users 回读，不硬编码）。 */
  async function loginAs(userId) {
    const row = ctx && ctx.users && ctx.users.byId.get(Number(userId));
    assert.ok(row, `夹具用户 #${userId} 不存在（先 await h.setup(baseline)）`);
    return login(row.username);
  }

  /** 以种子 admin 登录（口令来自 tests/fixtures/ids.js 常量）。 */
  async function loginAdmin() {
    return login(ids.SEED.ADMIN_USERNAME, ids.SEED.ADMIN_PASSWORD);
  }

  async function count(table, where, params) {
    return dbHelper.countRows(pool(), table, where, params);
  }

  async function rows(sql, params) {
    return dbHelper.fetchRows(pool(), sql, params || []);
  }

  async function auditMaxId() {
    const r = await rows('SELECT COALESCE(MAX(id), 0) AS maxId FROM audit_logs');
    return Number(r[0].maxId);
  }

  async function auditRowsAfter(maxId) {
    return rows('SELECT * FROM audit_logs WHERE id > ? ORDER BY id', [Number(maxId) || 0]);
  }

  /** TC 专有参数化 SQL（仅作用于校验通过的测试库）。 */
  async function applySql(sql) {
    return fixtures.applySql(sql);
  }

  /** 断言「maxId 之后恰有 n 条审计」，返回这些行。 */
  async function expectAuditDelta(maxId, expectedCount, label) {
    const list = await auditRowsAfter(maxId);
    assert.equal(
      list.length,
      expectedCount,
      `${label || '审计增量'} 应为 ${expectedCount} 行，实际 ${list.length} 行：${JSON.stringify(
        list.map((row) => ({ id: row.id, event_type: row.event_type, action: row.action, result: row.result })),
      )}`,
    );
    return list;
  }

  return {
    start,
    setup,
    setupVariant,
    setupTeaching,
    cleanup,
    stop,
    pool,
    request,
    login,
    loginAs,
    loginAdmin,
    count,
    rows,
    auditMaxId,
    auditRowsAfter,
    expectAuditDelta,
    applySql,
    ids,
    env,
    fixtures,
    teachingFixtures,
    A,
    get ctx() {
      return ctx;
    },
    get client() {
      return client;
    },
  };
}

module.exports = { createCaseHarness };
