'use strict';

/**
 * tests/contract/legacy-410.test.js —— L4 契约：旧接口 410 分批（BE-Q2 冻结 14 行）与 replacementEndpoints
 * （qa-verify 所有；只经 HTTP + SQL，不 require server/modules/**、server/routes/**）
 *
 * 依据：docs/specs/qa-verify.md §2.5-E（410 统一形状、14 行清单与批次、保留路由不 410）、§3 L4 行、
 *      docs/plans/qa-verify.md T8；docs/decisions/decided-baseline.md §5「410 批次」；
 *      docs/specs/backend-modules.md §2.3（逐路径表与启用阶段）、§2.1（410 统一响应）。
 *
 * 批次口径（BE-Q2）：
 *   - P2 写路径批（本文件断言 410，逐行精确 bizCode + replacementEndpoints 形状）：
 *       #1–4  GONE_TASK_LEVEL_ASSIGNMENT（PUT assignees/adjudicators、POST bulk-assign/bulk-adjudicators）
 *       #5–6  GONE_USE_VERSIONED_ANNOTATION_API（PUT annotations、POST annotations/submit）
 *       #7     GONE_USE_PHASED_ADJUDICATION（POST adjudicate，replacementEndpoints 恰 10 条）
 *       #8–9  GONE_LABELS_MANAGED_BY_GUIDE（POST /labels、DELETE /labels/:code）
 *   - P3 导出/读路径批与 P4 教学批（**P2 不得提前启用**：断言非 410）：
 *       #10 POST /exports；#11–13 GET annotations/final/review；#14 GET/POST /teaching/practice
 *   - 保留路由（不列入 410）：GET /labels、GET /tasks/:id/labels、PUT /tasks/:id、POST /tasks/:id/reset、
 *       POST /tasks、POST /documents/parse、POST /documents/extract-reason、/auth/*、/admin/* → 断言非 410。
 *   - 410 统一形状：HTTP 410 + code:410 + bizCode + message + data.replacementEndpoints:string[] + traceId
 *       （32 hex；X-Trace-Id 同值）；元素格式 "METHOD /path"；410 handler 不写业务审计。
 *   - 部署建议值（GAP-017）：`server/.env.example` 的 `LEGACY_410_BATCHES` 恰为 P2 写批 4 个批次（含
 *       `task-assign,annotations-write,adjudicate,labels`），不含 P3/P4 批次名；代码默认仍为空（未设 env = 全未启用）。
 *
 * 运行方式：`startTestServer()` 在 B5 未落地时以独立子进程 `node server/app.js`（随机端口 + 测试库 env）启动；
 *   B5 落地后自动切进程内 createApp + supertest（同一 `{status, headers, body}` 形状）。
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const env = require('../config/env');
const dbHelper = require('../helpers/db');
const http = require('../helpers/http');
const A = require('../helpers/assert');
const ids = require('../fixtures/ids');
const { bootstrap } = require('../db/bootstrap');

const REPO_ROOT = env.REPO_ROOT;

const MEMBERS_REPLACEMENT = 'PUT /tasks/:taskId/documents/:documentId/members';

const PHASED_ADJUDICATION_REPLACEMENTS = [
  'GET /tasks/:taskId/documents/:documentId/proposition-adjudication/workspace',
  'PUT /tasks/:taskId/documents/:documentId/proposition-adjudication/draft',
  'POST /tasks/:taskId/documents/:documentId/proposition-adjudication/submit',
  'POST /tasks/:taskId/documents/:documentId/proposition-adjudication/reopen-personal-finalization',
  'GET /tasks/:taskId/documents/:documentId/relation-adjudication/workspace',
  'PUT /tasks/:taskId/documents/:documentId/relation-adjudication/draft',
  'POST /tasks/:taskId/documents/:documentId/relation-adjudication/submit',
  'POST /tasks/:taskId/documents/:documentId/relation-adjudication/proposition-revisions',
  'PUT /tasks/:taskId/documents/:documentId/relation-adjudication/diagram',
  'POST /tasks/:taskId/documents/:documentId/relation-adjudication/expert-referrals',
];

/** BE-Q2 P2 写路径批（8 行；#8/#9 按 lead 裁决归 P2 并已随建议值写入 `server/.env.example`，见 GAP-017）。 */
const P2_WRITE_BATCH = [
  {
    no: 1,
    method: 'PUT',
    path: '/tasks/88/assignees',
    bizCode: 'GONE_TASK_LEVEL_ASSIGNMENT',
    body: { assigneeIds: [ids.USERS.ANNOTATOR_A] },
    mustInclude: [MEMBERS_REPLACEMENT],
  },
  {
    no: 2,
    method: 'PUT',
    path: '/tasks/88/adjudicators',
    bizCode: 'GONE_TASK_LEVEL_ASSIGNMENT',
    body: { adjudicatorIds: [ids.USERS.ADJUDICATOR] },
    mustInclude: [MEMBERS_REPLACEMENT],
  },
  {
    no: 3,
    method: 'POST',
    path: '/tasks/bulk-assign',
    bizCode: 'GONE_TASK_LEVEL_ASSIGNMENT',
    body: { taskIds: [88], assigneeIds: [ids.USERS.ANNOTATOR_A] },
    mustInclude: [MEMBERS_REPLACEMENT],
  },
  {
    no: 4,
    method: 'POST',
    path: '/tasks/bulk-adjudicators',
    bizCode: 'GONE_TASK_LEVEL_ASSIGNMENT',
    body: { taskIds: [88], adjudicatorIds: [ids.USERS.ADJUDICATOR] },
    mustInclude: [MEMBERS_REPLACEMENT],
  },
  {
    no: 5,
    method: 'PUT',
    path: '/tasks/88/annotations',
    bizCode: 'GONE_USE_VERSIONED_ANNOTATION_API',
    body: { annotations: [] },
  },
  {
    no: 6,
    method: 'POST',
    path: '/tasks/88/annotations/submit',
    bizCode: 'GONE_USE_VERSIONED_ANNOTATION_API',
    body: {},
  },
  {
    no: 7,
    method: 'POST',
    path: '/tasks/88/adjudicate',
    bizCode: 'GONE_USE_PHASED_ADJUDICATION',
    body: { decisions: [] },
    exact: PHASED_ADJUDICATION_REPLACEMENTS,
  },
  {
    no: 8,
    method: 'POST',
    path: '/labels',
    bizCode: 'GONE_LABELS_MANAGED_BY_GUIDE',
    body: { code: 'QF', name: '测试标签' },
  },
  {
    no: 9,
    method: 'DELETE',
    path: '/labels/GF',
    bizCode: 'GONE_LABELS_MANAGED_BY_GUIDE',
  },
];

/** P3 导出/读路径批 + P4 教学批（P2 未启用：只断言非 410，不提前启用）。 */
const NOT_READY_IN_P2 = [
  { label: '#10 POST /exports（P3 导出批）', method: 'POST', path: '/exports', body: { taskId: 88, format: 'JSON' } },
  { label: '#11 GET /tasks/:id/annotations（P3 读路径批）', method: 'GET', path: '/tasks/88/annotations' },
  { label: '#12 GET /tasks/:id/final（P3 读路径批）', method: 'GET', path: '/tasks/88/final' },
  { label: '#13 GET /tasks/:id/review（P3 读路径批）', method: 'GET', path: '/tasks/88/review' },
  { label: '#14 GET /teaching/practice（P4）', method: 'GET', path: '/teaching/practice' },
  { label: '#14 POST /teaching/practice（P4）', method: 'POST', path: '/teaching/practice', body: {} },
];

/** 不列入 410 的保留路由（§2.3 末段）。 */
const NOT_GONE = [
  { label: 'GET /labels', method: 'GET', path: '/labels' },
  { label: 'GET /tasks/:id/labels', method: 'GET', path: '/tasks/88/labels' },
  { label: 'PUT /tasks/:id', method: 'PUT', path: '/tasks/88', body: { name: 'x' } },
  { label: 'POST /tasks/:id/reset', method: 'POST', path: '/tasks/88/reset', body: {} },
  { label: 'POST /tasks', method: 'POST', path: '/tasks', body: { name: 'x' } },
  { label: 'POST /documents/parse', method: 'POST', path: '/documents/parse', body: {} },
  {
    label: 'POST /documents/extract-reason',
    method: 'POST',
    path: '/documents/extract-reason',
    body: { text: '本院认为，被告应当支付欠款。' },
  },
  { label: 'POST /auth/login', method: 'POST', path: '/auth/login', body: { username: 'admin', password: '123456' } },
  { label: 'GET /admin/users', method: 'GET', path: '/admin/users' },
];

const P2_BATCHES = ['task-assign', 'annotations-write', 'adjudicate', 'labels'];
const ORIGINAL_BATCHES_ENV = process.env.LEGACY_410_BATCHES;

let server;
let pool;
let adminToken;

async function auditMaxId() {
  const [rows] = await pool.query('SELECT COALESCE(MAX(id), 0) AS maxId FROM audit_logs');
  return Number(rows[0].maxId);
}

async function auditRowsAfter(maxId) {
  const [rows] = await pool.query('SELECT * FROM audit_logs WHERE id > ? ORDER BY id', [Number(maxId) || 0]);
  return rows;
}

function assertReplacementEndpoints(data, row) {
  assert.ok(
    data && Array.isArray(data.replacementEndpoints),
    `data.replacementEndpoints 应为数组，实际 data=${JSON.stringify(data)}`,
  );
  assert.ok(data.replacementEndpoints.length > 0, 'data.replacementEndpoints 不能为空');
  for (const endpoint of data.replacementEndpoints) {
    assert.equal(typeof endpoint, 'string', `replacementEndpoints 元素应为字符串，实际 ${JSON.stringify(endpoint)}`);
    assert.match(
      endpoint,
      /^[A-Z]+(\/[A-Z]+)* \//,
      `replacementEndpoints 元素应为 "METHOD /path"，实际 "${endpoint}"`,
    );
  }
  for (const must of row.mustInclude || []) {
    assert.ok(
      data.replacementEndpoints.includes(must),
      `replacementEndpoints 应包含 "${must}"，实际 ${JSON.stringify(data.replacementEndpoints)}`,
    );
  }
  if (row.exact) {
    assert.deepEqual(
      [...data.replacementEndpoints].sort(),
      [...row.exact].sort(),
      `replacementEndpoints 应恰为 ${row.exact.length} 条冻结替代端点`,
    );
  }
}

before(async () => {
  await bootstrap({ quiet: true, databaseName: env.getDbName() });
  pool = dbHelper.createPool();
  // 批次开关（server/app.js：`LEGACY_410_BATCHES`，默认空 = 全部未启用）：本文件先启用 BE-Q2 的 P2 写路径 4 个批次，
  // 验证 410 形状与「P3/P4 批不提前启用」；末尾另起一个「默认未启用」服务验证开关可回退（旧实现继续服务）。
  process.env.LEGACY_410_BATCHES = P2_BATCHES.join(',');
  server = await http.startTestServer();
  const login = await http.loginWithClient(server.client, ids.SEED.ADMIN_USERNAME, ids.SEED.ADMIN_PASSWORD);
  adminToken = login.token;
});

after(async () => {
  if (server) await server.close();
  if (pool) await dbHelper.closePool(pool);
  await http.closeTrackedDefaultPools();
  if (ORIGINAL_BATCHES_ENV === undefined) delete process.env.LEGACY_410_BATCHES;
  else process.env.LEGACY_410_BATCHES = ORIGINAL_BATCHES_ENV;
});

describe('L4 旧接口 410：P2 写路径批（BE-Q2 冻结行 #1–#9）', () => {
  for (const row of P2_WRITE_BATCH) {
    test(`#${row.no} ${row.method} ${row.path} → HTTP 410 ${row.bizCode} + replacementEndpoints + 不写业务审计`, async () => {
      const auditBase = await auditMaxId();
      const res = await server.client.request({
        method: row.method,
        path: row.path,
        token: adminToken,
        body: row.body,
      });
      const data = A.assertErrorEnvelope(res, { status: 410, bizCode: row.bizCode });
      assertReplacementEndpoints(data, row);

      const audits = await auditRowsAfter(auditBase);
      assert.deepEqual(
        audits.map((a) => `${a.event_type}/${a.action}/${a.result}`),
        [],
        `410 handler 不应写业务审计，实际新增：${JSON.stringify(audits.map((a) => `${a.event_type}/${a.action}/${a.result}`))}`,
      );
    });
  }
});

describe('L4 旧接口 410：P3 导出/读路径批与 P4 教学批（P2 不得提前启用 → 非 410）', () => {
  for (const row of NOT_READY_IN_P2) {
    test(`${row.label}：P2 阶段仍不是 410（status=${row.method} ${row.path}）`, async () => {
      const res = await server.client.request({
        method: row.method,
        path: row.path,
        token: adminToken,
        body: row.body,
      });
      assert.notEqual(
        res.status,
        410,
        `${row.label} 属 P3/P4 批次，P2 不得提前 410（实际 body=${JSON.stringify(res.body).slice(0, 200)}）`,
      );
    });
  }
});

describe('L4 旧接口 410：保留路由不列入 410（非 410 断言）', () => {
  for (const row of NOT_GONE) {
    test(`${row.label}：不返回 410`, async () => {
      const res = await server.client.request({
        method: row.method,
        path: row.path,
        token: adminToken,
        body: row.body,
      });
      assert.notEqual(
        res.status,
        410,
        `${row.label} 不应 410（实际 status=${res.status} body=${JSON.stringify(res.body).slice(0, 200)}）`,
      );
    });
  }
});

describe('L4 旧接口 410：批次开关可回退（默认未启用 → 旧实现继续服务，不 410）', () => {
  test('LEGACY_410_BATCHES 为空 → P2 写批代表端点均不 410', async () => {
    process.env.LEGACY_410_BATCHES = '';
    const offServer = await http.startTestServer();
    try {
      const probes = [P2_WRITE_BATCH[0], P2_WRITE_BATCH[4], P2_WRITE_BATCH[6]];
      for (const row of probes) {
        const res = await offServer.client.request({
          method: row.method,
          path: row.path,
          token: adminToken,
          body: row.body,
        });
        assert.notEqual(
          res.status,
          410,
          `批次未启用时 ${row.method} ${row.path} 不应 410（应继续服务旧实现，保证可回退）`,
        );
      }
    } finally {
      await offServer.close();
      process.env.LEGACY_410_BATCHES = P2_BATCHES.join(',');
    }
  });
});

describe('L4 旧接口 410：部署建议值（server/.env.example = P2 批，不含 P3/P4 批；GAP-017）', () => {
  test('.env.example 的 LEGACY_410_BATCHES 恰为 P2 写批 4 个批次，且不含 P3/P4 批次名', () => {
    const raw = fs.readFileSync(path.join(REPO_ROOT, 'server', '.env.example'), 'utf8');
    const line = raw
      .split(/\r?\n/u)
      .map((l) => l.trim())
      .find((l) => l.startsWith('LEGACY_410_BATCHES='));
    assert.ok(line, 'server/.env.example 应声明 LEGACY_410_BATCHES（P2 建议值）');
    const value = line.slice('LEGACY_410_BATCHES='.length).trim();
    const batches = value
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .sort();
    assert.deepEqual(
      batches,
      [...P2_BATCHES].sort(),
      `.env.example 的 P2 建议值应为 ${P2_BATCHES.join(',')}，实际 "${value}"`,
    );
    for (const p3p4 of ['exports', 'annotations-read', 'teaching']) {
      assert.ok(
        !batches.includes(p3p4),
        `P3/P4 批次 "${p3p4}" 不得出现在 .env.example 的 P2 建议值中（实际 "${value}"）`,
      );
    }
  });

  test('代码默认（未设 env）仍为空批：applyLegacy410 默认不启用任何批次', () => {
    const appSource = fs.readFileSync(path.join(REPO_ROOT, 'server', 'app.js'), 'utf8');
    assert.match(
      appSource,
      /deps\.legacy410Batches === undefined \? process\.env\.LEGACY_410_BATCHES : deps\.legacy410Batches/u,
      'server/app.js 默认批次应取 process.env.LEGACY_410_BATCHES（未设 = 空 = 全未启用）',
    );
  });
});
