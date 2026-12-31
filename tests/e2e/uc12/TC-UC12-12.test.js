'use strict';

/**
 * tests/e2e/uc12/TC-UC12-12.test.js —— TC-UC12-12 幂等键重放 / 异载荷复用 / 已锁定 / 并发同键（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-12）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-E（幂等 7 scope、
 *      `requestHash = sha256(canonical({operatorId,taskId,documentId,cmd}))` 64 hex）、§2.5-C（① SUCCESS；
 *      ③④ DENIED；② 重放不新增审计）、§2.4.5（并发子例单独运行、带超时、不自动重试）。
 *
 * 场景（基线 B，每次独立重建）：
 *   ① POST submit（K1，同 payload）→ 200 `replayed:false`；
 *   ② 同 K1 同 payload → 200 `replayed:true`，data 逐字段相同（除 replayed），不新增审计/业务行；
 *   ③ 同 K1 异 payload（改条目理由）→ 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；
 *   ④ 已裁定后新 key K2 → 409 `CONFLICT_STATE_DOCUMENT_LOCKED`；
 *   ⑤ 并发：同 key 两个请求同时发出 → 恰一个 `replayed:false`、另一个 `replayed:true`，
 *      唯一关系集/快照/幂等各 1 行。
 * DB 断言：唯一关系集/快照/幂等各 1 行；`request_hash` 固定 64 位小写 hex；①→④ 之间无新增业务行；
 *   审计：① SUCCESS +1、② 0、③ DENIED +1、④ DENIED +1。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const { relationSubmit: SUBMIT_PATH } = adj.MAIN_PATHS;

async function businessCounts() {
  return {
    sets: await h.count('unique_relation_sets'),
    uniqueRelations: await h.count('unique_relations'),
    endpoints: await h.count('unique_relation_endpoints'),
    snapshots: await h.count('export_snapshots'),
    idempotency: await h.count('idempotency_records'),
  };
}

before(() => h.start());
after(() => h.stop());

test('TC-UC12-12 ①–④ 首提 replayed:false → 重放 replayed:true → 异 payload 409 IDEMPOTENCY_KEY_REUSED → 新 key 409 DOCUMENT_LOCKED', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);

    /* ---------- ① 首次提交 ---------- */
    const audit1 = await h.auditMaxId();
    const first = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K1' }),
    });
    const vo1 = A.assertOkEnvelope(first);
    A.assertRelationAdjudicationResultVO(vo1, { relationCount: 3, docStatus: 'ADJUDICATED', replayed: false });
    const counts1 = await businessCounts();
    assert.deepEqual(counts1, { sets: 1, uniqueRelations: 3, endpoints: 7, snapshots: 1, idempotency: 1 });
    const audits1 = await h.expectAuditDelta(audit1, 1, '① 成功审计');
    A.assertAuditRow(
      audits1[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 200 }),
    );

    const [idemRow] = await h.rows('SELECT scope, scope_key, idem_key, request_hash FROM idempotency_records');
    assert.equal(idemRow.scope, 'RELATION_ADJUDICATION');
    assert.equal(idemRow.scope_key, String(ids.MAIN.TASK_DOCUMENT_ID), 'scopeKey 应为 taskDocumentId 字符串');
    assert.equal(idemRow.idem_key, 'K1');
    assert.match(String(idemRow.request_hash), /^[0-9a-f]{64}$/, 'request_hash 应为 64 位小写 hex');
    const requestHash = idemRow.request_hash;

    /* ---------- ② 同 key 同 payload 重放 ---------- */
    const audit2 = await h.auditMaxId();
    const replay = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K1' }),
    });
    const vo2 = A.assertOkEnvelope(replay);
    assert.equal(vo2.replayed, true, '② 同 key 同 payload 应 replayed:true');
    for (const key of Object.keys(vo1)) {
      if (key === 'replayed') continue;
      assert.deepEqual(vo2[key], vo1[key], `② 重放 data.${key} 应与首次逐字段一致`);
    }
    await h.expectAuditDelta(audit2, 0, '② 重放不新增审计');
    assert.deepEqual(await businessCounts(), counts1, '② 重放不得新增任何业务行');
    const [idemRow2] = await h.rows('SELECT request_hash FROM idempotency_records WHERE idem_key = ?', ['K1']);
    assert.equal(idemRow2.request_hash, requestHash, '② request_hash 不变');

    /* ---------- ③ 同 key 异 payload ---------- */
    const audit3 = await h.auditMaxId();
    const conflict = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1'),
      body: adj.relationSubmitBody({
        idempotencyKey: 'K1',
        items: adj.itemsWith({ 'S|p1|p2': { reason: '核对一致，采纳版本31（改）' } }),
      }),
    });
    A.assertErrorEnvelope(conflict, { status: 409, bizCode: 'CONFLICT_IDEMPOTENCY_KEY_REUSED' });
    assert.deepEqual(await businessCounts(), counts1, '③ ③④间不得新增业务行');
    const audits3 = await h.expectAuditDelta(audit3, 1, '③ 异 payload 409 审计');
    A.assertAuditRow(
      audits3[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 409,
        bizCode: 'CONFLICT_IDEMPOTENCY_KEY_REUSED',
      }),
    );
    assert.equal(audits3[0].result, 'DENIED');

    /* ---------- ④ 已裁定后新 key ---------- */
    const audit4 = await h.auditMaxId();
    const locked = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K2'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K2' }),
    });
    A.assertErrorEnvelope(locked, { status: 409, bizCode: 'CONFLICT_STATE_DOCUMENT_LOCKED' });
    assert.deepEqual(await businessCounts(), counts1, '④ 不得新增业务行（①→④ 间无新增）');
    const audits4 = await h.expectAuditDelta(audit4, 1, '④ 已锁定 409 审计');
    A.assertAuditRow(
      audits4[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 409,
        bizCode: 'CONFLICT_STATE_DOCUMENT_LOCKED',
      }),
    );
    assert.equal(audits4[0].result, 'DENIED');

    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'ADJUDICATED', '文书终态 ADJUDICATED');
    assert.equal(Number(td.version), 9);
  } finally {
    await h.cleanup();
  }
});

test(
  'TC-UC12-12⑤ 并发同 key：恰一个 replayed:false、另一个 replayed:true；唯一集/快照/幂等各 1 行（不自动重试）',
  { timeout: 120000 },
  async () => {
    await h.setup('B');
    try {
      const token = await h.loginAs(ids.USERS.ADJUDICATOR);
      const auditBase = await h.auditMaxId();

      const send = () =>
        h.request({
          method: 'POST',
          path: SUBMIT_PATH,
          token,
          headers: adj.idemHeaders('K9'),
          body: adj.relationSubmitBody({ idempotencyKey: 'K9' }),
        });
      const [resA, resB] = await Promise.all([send(), send()]);

      assert.equal(resA.status, 200, `并发请求 A 应 200，实际 ${resA.status} ${JSON.stringify(resA.body).slice(0, 300)}`);
      assert.equal(resB.status, 200, `并发请求 B 应 200，实际 ${resB.status} ${JSON.stringify(resB.body).slice(0, 300)}`);
      A.assertOkEnvelope(resA);
      A.assertOkEnvelope(resB);

      const flags = [resA.body.data.replayed, resB.body.data.replayed].map(Boolean).sort();
      assert.deepEqual(flags, [false, true], `并发同 key 应恰一个 replayed:false、另一个 replayed:true，实际 ${JSON.stringify(flags)}`);

      const fresh = resA.body.data.replayed ? resB.body.data : resA.body.data;
      const replayed = resA.body.data.replayed ? resA.body.data : resB.body.data;
      A.assertRelationAdjudicationResultVO(fresh, { relationCount: 3, docStatus: 'ADJUDICATED', replayed: false });
      for (const key of Object.keys(fresh)) {
        if (key === 'replayed') continue;
        assert.deepEqual(replayed[key], fresh[key], `并发重放 data.${key} 应与首次一致`);
      }

      const counts = await businessCounts();
      assert.deepEqual(counts, { sets: 1, uniqueRelations: 3, endpoints: 7, snapshots: 1, idempotency: 1 },
        '并发后唯一关系集/快照/幂等各恰 1 行（唯一索引 + 行锁）');

      const audits = await h.expectAuditDelta(auditBase, 1, '并发同 key 仅成功一次审计（重放不写审计）');
      A.assertAuditRow(
        audits[0],
        A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 200 }),
      );

      const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
      assert.equal(td.doc_state, 'ADJUDICATED');
      assert.equal(Number(td.version), 9, '并发下 doc 版本只递增一次（v8 → v9）');
      const [adjRow] = await h.rows('SELECT status, version FROM adjudications WHERE id = 55');
      assert.equal(adjRow.status, 'SUBMITTED');
      assert.equal(Number(adjRow.version), 2, '并发下草稿版本只前进一次（v1 → v2）');
    } finally {
      await h.cleanup();
    }
  },
);
