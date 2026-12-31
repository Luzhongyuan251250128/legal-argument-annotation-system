'use strict';

/**
 * tests/contract/legacy-410.test.js —— L4 契约：旧接口 410 分批（BE-Q2 冻结 14 行）与 replacementEndpoints
 * （qa-verify 所有；只经 HTTP + SQL，不 require server/modules/**、server/routes/**）
 *
 * 依据：docs/specs/qa-verify.md §2.5-E（410 统一形状、14 行清单与批次、保留路由不 410）、§3 L4 行、
 *      docs/plans/qa-verify.md T8；docs/decisions/decided-baseline.md §5「410 批次」；
 *      docs/specs/backend-modules.md §2.3（逐路径表与启用阶段）、§2.1（410 统一响应）。
 *
 * 批次口径（BE-Q2 + P3 T12 变更）：
 *   - P2 写路径批（本文件断言 410，逐行精确 bizCode + replacementEndpoints 形状）：
 *       #1–4  GONE_TASK_LEVEL_ASSIGNMENT（PUT assignees/adjudicators、POST bulk-assign/bulk-adjudicators）
 *       #5–6  GONE_USE_VERSIONED_ANNOTATION_API（PUT annotations、POST annotations/submit）
 *       #8–9  GONE_LABELS_MANAGED_BY_GUIDE（POST /labels、DELETE /labels/:code）
 *   - **#7 `POST /tasks/:id/adjudicate`：P3 T12 已删除旧路由**（连同旧实现），无论批次开关 → kernel
 *     `notFoundHandler` 404 `NOT_FOUND_TASK`（`data{method,path}`）；不再返回 410（`legacy410.js` 清单行保留，
 *     但无路由接线）。
 *   - P3 导出/读路径批（`exports` / `annotations-read`，**默认不启用**）：
 *       #10 POST /exports、#11–13 GET tasks/:id/annotations|final|review。
 *       未启用 → kernel 404（旧实现已在 P3 清理，**不是 410**）；启用 → 410 + 精确 bizCode + replacementEndpoints。
 *   - P4 教学批 #14 `GET/POST /teaching/practice`：不 410（P4 才下线）。
 *   - 保留路由（不列入 410）：GET /labels、GET /tasks/:id/labels、PUT /tasks/:id、POST /tasks/:id/reset、
 *       POST /tasks、POST /documents/parse、POST /documents/extract-reason、/auth/*、/admin/* → 断言非 410。
 *   - 410 统一形状：HTTP 410 + code:410 + bizCode + message + data.replacementEndpoints:string[] + traceId
 *       （32 hex；X-Trace-Id 同值）；元素格式 "METHOD /path"；410 handler 不写业务审计。
 *   - 部署建议值（GAP-017 → P3 六批）：`server/.env.example` 的 `LEGACY_410_BATCHES` 恰为
 *       `task-assign,annotations-write,adjudicate,labels,exports,annotations-read`（不含 P4 `teaching`）；
 *       代码默认仍为空（未设 env = 全未启用）。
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

/** BE-Q2 P2 写路径批（#1–#6、#8–#9；#7 旧裁定路由已于 P3 删除，见 ADJUDICATE_REMOVED_ROUTE）。 */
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

/** P3 导出/读路径批（#10–#13；默认不启用，启用后 410）。 */
const P3_BATCH = [
  {
    no: 10,
    method: 'POST',
    path: '/exports',
    bizCode: 'GONE_USE_TASK_EXPORT_API',
    body: { taskId: 88, format: 'JSON' },
    mustInclude: ['POST /tasks/:taskId/exports', 'GET /exports/:exportId/download'],
    exact: [
      'POST /tasks/:taskId/exports',
      'GET /tasks/:taskId/exports',
      'GET /exports/:exportId/download',
    ],
  },
  {
    no: 11,
    method: 'GET',
    path: '/tasks/88/annotations',
    bizCode: 'GONE_USE_VERSIONED_ANNOTATION_API',
    mustInclude: [
      'GET /tasks/:taskId/documents/:documentId/proposition-versions/current',
      'GET /tasks/:taskId/documents/:documentId/relation-versions/current',
      'GET /tasks/:taskId/documents/:documentId/result',
    ],
  },
  {
    no: 12,
    method: 'GET',
    path: '/tasks/88/final',
    bizCode: 'GONE_USE_VERSIONED_ANNOTATION_API',
    mustInclude: ['GET /tasks/:taskId/documents/:documentId/result'],
  },
  {
    no: 13,
    method: 'GET',
    path: '/tasks/88/review',
    bizCode: 'GONE_USE_VERSIONED_ANNOTATION_API',
    mustInclude: [
      'GET /tasks/:taskId/documents/:documentId/review',
      'GET /tasks/:taskId/documents/:documentId/proposition-adjudication/workspace',
      'GET /tasks/:taskId/documents/:documentId/relation-adjudication/workspace',
    ],
  },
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
const P3_BATCHES = ['exports', 'annotations-read'];
const SIX_BATCHES = [...P2_BATCHES, ...P3_BATCHES];
const ORIGINAL_BATCHES_ENV = process.env.LEGACY_410_BATCHES;

let server;
let p3Server;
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
  // 主服务：只启用 P2 写批 → 断言 P2 批命中 410，P3 批/保留路由不 410（P3 批未启用时 404）。
  process.env.LEGACY_410_BATCHES = P2_BATCHES.join(',');
  server = await http.startTestServer();
  // 第二服务：再启用 P3 读/导出批 → 逐行断言 #10–#13 的 410 形状与替代端点。
  process.env.LEGACY_410_BATCHES = SIX_BATCHES.join(',');
  p3Server = await http.startTestServer();
  const login = await http.loginWithClient(server.client, ids.SEED.ADMIN_USERNAME, ids.SEED.ADMIN_PASSWORD);
  adminToken = login.token;
});

after(async () => {
  if (p3Server) await p3Server.close();
  if (server) await server.close();
  if (pool) await dbHelper.closePool(pool);
  await http.closeTrackedDefaultPools();
  if (ORIGINAL_BATCHES_ENV === undefined) delete process.env.LEGACY_410_BATCHES;
  else process.env.LEGACY_410_BATCHES = ORIGINAL_BATCHES_ENV;
});

describe('L4 旧接口 410：P2 写路径批（BE-Q2 冻结行 #1–#6/#8–#9）', () => {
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

describe('L4 旧接口 410：#7 旧裁定路由（P3 T12 删除 → 404，不再 410）', () => {
  test('POST /tasks/88/adjudicate（批次 adjudicate 已启用）→ 404 NOT_FOUND_TASK {method,path}，不写审计', async () => {
    const auditBase = await auditMaxId();
    const res = await server.client.request({
      method: 'POST',
      path: '/tasks/88/adjudicate',
      token: adminToken,
      body: { decisions: [] },
    });
    const data = A.assertErrorEnvelope(res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
    assert.deepEqual(
      data,
      { method: 'POST', path: '/tasks/88/adjudicate' },
      '旧裁定路由已删除 → kernel notFoundHandler（data{method,path}）',
    );
    const audits = await auditRowsAfter(auditBase);
    assert.deepEqual(audits.map((a) => a.event_type), [], '404 兜底不写业务审计');
  });

  test('POST /tasks/88/adjudicate（批次关闭）同样 404（旧实现已清理，无可回退实现）', async () => {
    const res = await server.client.request({
      method: 'POST',
      path: '/tasks/88/adjudicate',
      token: adminToken,
      body: { decisions: [] },
    });
    A.assertErrorEnvelope(res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
  });

  test('静态核对：#7 冻结清单行与 10 条替代端点仍保留在 server/routes/legacy410.js（路由已删、清单留档）', () => {
    const source = fs.readFileSync(path.join(REPO_ROOT, 'server', 'routes', 'legacy410.js'), 'utf8');
    assert.match(source, /'GONE_USE_PHASED_ADJUDICATION'/u, '冻结 bizCode 应保留在 410 清单中');
    assert.match(source, /path:\s*'\/tasks\/:id\/adjudicate'/u, '冻结旧路径应保留在 410 清单中');
    for (const endpoint of PHASED_ADJUDICATION_REPLACEMENTS) {
      assert.ok(
        source.includes(`'${endpoint}'`),
        `410 清单应保留替代端点 "${endpoint}"`,
      );
    }
    assert.equal(PHASED_ADJUDICATION_REPLACEMENTS.length, 10, '冻结替代端点应为 10 条（BE-Q2 #7）');
  });
});

describe('L4 旧接口 410：P3 导出/读路径批（#10–#13，启用后逐行 410）', () => {
  for (const row of P3_BATCH) {
    test(`#${row.no} ${row.method} ${row.path} → HTTP 410 ${row.bizCode} + replacementEndpoints + 不写业务审计`, async () => {
      const auditBase = await auditMaxId();
      const res = await p3Server.client.request({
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

  test('P4 教学批 #14 GET/POST /teaching/practice 在六批下仍不 410（P4 已下线为 404 NOT_FOUND_TASK）', async () => {
    for (const probe of [
      { method: 'GET', path: '/teaching/practice' },
      { method: 'POST', path: '/teaching/practice', body: {} },
    ]) {
      const res = await p3Server.client.request({ ...probe, token: adminToken });
      assert.notEqual(
        res.status,
        410,
        `P4 教学批不得返回 410（lead P4 裁决：下线为 404；实际 ${res.status} body=${JSON.stringify(res.body).slice(0, 200)}）`,
      );
      // P4 已完成下线（旧 routes/teaching.js 删除）→ kernel notFoundHandler 404 NOT_FOUND_TASK
      A.assertErrorEnvelope(res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
    }
  });
});

describe('L4 旧接口 410：P3 批未启用时不提前 410（未启用 → kernel 404，旧实现已清理）', () => {
  for (const row of P3_BATCH) {
    test(`#${row.no} ${row.method} ${row.path}（仅 P2 四批）→ 404 NOT_FOUND_TASK，不是 410`, async () => {
      const res = await server.client.request({
        method: row.method,
        path: row.path,
        token: adminToken,
        body: row.body,
      });
      assert.notEqual(
        res.status,
        410,
        `#${row.no} 属 P3 批次，未启用时不得 410（实际 body=${JSON.stringify(res.body).slice(0, 200)}）`,
      );
      A.assertErrorEnvelope(res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
    });
  }

  test('#14 GET/POST /teaching/practice（仅 P2 四批）→ 404 NOT_FOUND_TASK，不是 410', async () => {
    for (const probe of [
      { method: 'GET', path: '/teaching/practice' },
      { method: 'POST', path: '/teaching/practice', body: {} },
    ]) {
      const res = await server.client.request({ ...probe, token: adminToken });
      assert.notEqual(res.status, 410, `P4 批不得提前 410（实际 ${res.status}）`);
      A.assertErrorEnvelope(res, { status: 404, bizCode: 'NOT_FOUND_TASK' });
    }
  });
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

describe('L4 旧接口 410：批次开关可回退（默认未启用 → 不 410）', () => {
  test('LEGACY_410_BATCHES 为空 → P2 写批代表端点均不 410', async () => {
    process.env.LEGACY_410_BATCHES = '';
    const offServer = await http.startTestServer();
    try {
      const probes = [P2_WRITE_BATCH[0], P2_WRITE_BATCH[4], P3_BATCH[0]];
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
          `批次未启用时 ${row.method} ${row.path} 不应 410（P3 起落到 kernel 404，可回退语义 = 不误报 410）`,
        );
      }
    } finally {
      await offServer.close();
      process.env.LEGACY_410_BATCHES = SIX_BATCHES.join(',');
    }
  });
});

describe('L4 旧接口 410：部署建议值（server/.env.example = P3 六批，不含 P4 教学批；GAP-017）', () => {
  test('.env.example 的 LEGACY_410_BATCHES 恰为 P3 六批，且不含 P4 批次名 teaching', () => {
    const raw = fs.readFileSync(path.join(REPO_ROOT, 'server', '.env.example'), 'utf8');
    const line = raw
      .split(/\r?\n/u)
      .map((l) => l.trim())
      .find((l) => l.startsWith('LEGACY_410_BATCHES='));
    assert.ok(line, 'server/.env.example 应声明 LEGACY_410_BATCHES（P3 建议值）');
    const value = line.slice('LEGACY_410_BATCHES='.length).trim();
    const batches = value
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .sort();
    assert.deepEqual(
      batches,
      [...SIX_BATCHES].sort(),
      `.env.example 的 P3 建议值应为 ${SIX_BATCHES.join(',')}，实际 "${value}"`,
    );
    assert.ok(
      !batches.includes('teaching'),
      `P4 批次 "teaching" 不得出现在 .env.example 的 P3 建议值中（实际 "${value}"）`,
    );
  });

  test('代码默认（未设 env）仍为空批：app.js 默认取 process.env.LEGACY_410_BATCHES', () => {
    const appSource = fs.readFileSync(path.join(REPO_ROOT, 'server', 'app.js'), 'utf8');
    assert.match(
      appSource,
      /deps\.legacy410Batches === undefined \? process\.env\.LEGACY_410_BATCHES : deps\.legacy410Batches/u,
      'server/app.js 默认批次应取 process.env.LEGACY_410_BATCHES（未设 = 空 = 全未启用）',
    );
  });
});
