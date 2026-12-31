'use strict';

/**
 * tests/e2e/uc12/TC-UC12-15.test.js —— TC-UC12-15 已裁定后只读 / 新键 409 / 原键重放（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-15）；docs/specs/qa-verify.md §2.3 TC 表、§2.4.4（TC-15 承接 TC-UC12-03
 *      终态，以 `c_tc_uc12_*` 夹具显式重建）、§2.5-A/C/D/E（统一信封、审计映射、VO、幂等）。
 *
 * 前置（承接 TC-UC12-03 终态）：**P3 自包含夹具 `c_tc_uc12_final.sql`**（`00_seed_base.sql` + 该变体，不叠加基线）：
 *   td#42 `ADJUDICATED` v9、tasks#88 `ADJUDICATED`、`unique_relation_sets #701`（FORMED）、`unique_relations #711–#713`、
 *   7 条端点（含 `#712` 嵌套 → `#711`）、`export_snapshots #901`、`adjudications #55` `SUBMITTED` v2、
 *   `idempotency_records` 1 行（`K1`）。
 *
 * 步骤（表 7-1）：
 *   ① GET …/relation-adjudication/workspace（operator #21）→ 200 `editable:false`、`snapshotId:#901`；
 *      只读：无业务写入、不写审计、不写幂等；
 *   ② POST …/submit（新 key K2）→ 409 `CONFLICT_STATE_DOCUMENT_LOCKED`；无写入、审计 DENIED +1
 *      （`RELATION_ADJUDICATION/relation.adjudication.rejected`）；
 *   ③ POST …/submit（原 key K1 同 payload）→ 200 `replayed:true`；无新增业务行（唯一关系集/快照/幂等各仍 1 行）、
 *      不新增审计。
 *
 * 夹具口径（database/reports/p3_grants_fixtures.md §4 第 6 条）：`c_tc_uc12_final.sql` 的
 *   `idempotency_records.request_hash` 是固定占位 64 hex；为做「同键重放 `replayed:true`」，本用例以 TC 专有
 *   参数化 SQL 把该占位值覆写为**本次请求**的 `sha256(canonicalStringify({operatorId,taskId,documentId,cmd}))`
 *   （公式复述见 `tests/helpers/adjudication.js`，不 require server 模块）。夹具的 `result_json` 只含 6 个终态字段
 *   （`uniqueRelationSetId/snapshotId/relationCount/docStatus/taskStatus/replayed`），故重放响应按这 6 字段断言，
 *   不对夹具未提供的字段（`snapshotHash`/`adjudicatedAt` 等）臆造断言。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const { relationWorkspace: WORKSPACE_PATH, relationSubmit: SUBMIT_PATH } = adj.MAIN_PATHS;

/** 承接 TC-03 终态的提交载荷（K1；与夹具 `idempotency_records.idem_key='K1'` 对应）。 */
const SUBMIT_BODY = adj.relationSubmitBody({ idempotencyKey: 'K1' });

async function resultCounts() {
  return {
    sets: await h.count('unique_relation_sets'),
    uniqueRelations: await h.count('unique_relations'),
    uniqueEndpoints: await h.count('unique_relation_endpoints'),
    snapshots: await h.count('export_snapshots'),
    idempotency: await h.count('idempotency_records'),
  };
}

before(() => h.start());
after(() => h.stop());

test('TC-UC12-15 已裁定后：workspace 只读（editable:false / snapshotId #901）/ 新 key 409 DOCUMENT_LOCKED / 原 key 重放 replayed:true', async () => {
  await h.setupVariant(ids.P3_VARIANTS.FINAL);
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);

    /* ---------- 前置：确认承接 TC-UC12-03 终态（夹具固定 id） ---------- */
    const [td0] = await h.rows('SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td0.doc_state, 'ADJUDICATED');
    assert.equal(Number(td0.version), 9);
    assert.equal(Number(td0.active_unique_rel_set_id), ids.P3.UNIQUE_RELATION_SET_ID);
    const counts0 = await resultCounts();
    assert.deepEqual(counts0, { sets: 1, uniqueRelations: 3, uniqueEndpoints: 7, snapshots: 1, idempotency: 1 });

    /* ---------- ① workspace 只读 ---------- */
    const audit1 = await h.auditMaxId();
    const ws = await h.request({ method: 'GET', path: WORKSPACE_PATH, token });
    const wsData = A.assertOkEnvelope(ws);
    assert.equal(wsData.editable, false, '已裁定 workspace editable 应为 false');
    assert.equal(Number(wsData.snapshotId), ids.P3.SNAPSHOT_ID, 'workspace.snapshotId 应为 #901');
    assert.equal(wsData.docState, 'ADJUDICATED');
    assert.equal(Number(wsData.docVersion), 9);
    assert.ok(wsData.adjudicatedAt, '已裁定 workspace 应给 adjudicatedAt');
    assert.equal(
      Number(wsData.uniquePropositionSet && wsData.uniquePropositionSet.id),
      ids.MAIN.PROPOSITION_SET_ID,
      'workspace.uniquePropositionSet.id 应为 #3',
    );

    await h.expectAuditDelta(audit1, 0, '① 已裁定 workspace 只读不写审计');
    assert.deepEqual(await resultCounts(), counts0, '① workspace 只读不得新增任何业务行');
    const [col1] = await h.rows('SELECT Count(*) AS c FROM idempotency_records WHERE idem_key = ?', ['K1']);
    assert.equal(Number(col1.c), 1, '① 只读不新增幂等行');

    /* ---------- ② 新 key K2 → 409 CONFLICT_STATE_DOCUMENT_LOCKED ---------- */
    const audit2 = await h.auditMaxId();
    const locked = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K2'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K2', baseVersion: 2 }),
    });
    A.assertErrorEnvelope(locked, { status: 409, bizCode: 'CONFLICT_STATE_DOCUMENT_LOCKED' });
    assert.deepEqual(await resultCounts(), counts0, '② 409 不得新增任何业务行');
    const audits2 = await h.expectAuditDelta(audit2, 1, '② 已裁定后新 key 409 审计');
    A.assertAuditRow(
      audits2[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 409,
        bizCode: 'CONFLICT_STATE_DOCUMENT_LOCKED',
      }),
    );
    assert.equal(audits2[0].event_type, 'RELATION_ADJUDICATION');
    assert.equal(audits2[0].action, 'relation.adjudication.rejected');
    assert.equal(audits2[0].result, 'DENIED');
    assert.equal(audits2[0].trace_id, locked.body.traceId);

    /* ---------- ③ 原 key K1 同 payload 重放 → 200 replayed:true ---------- */
    // 夹具占位 hash → 覆写为本次请求的实际 request_hash（不改 other 列、不改 result_json）
    const actualHash = adj.requestHash({
      operatorId: ids.USERS.ADJUDICATOR,
      taskId: adj.MAIN.TASK_ID,
      documentId: adj.MAIN.DOCUMENT_ID,
      cmd: SUBMIT_BODY,
    });
    await h.applySql(
      `UPDATE idempotency_records SET request_hash = '${actualHash}' WHERE scope = 'RELATION_ADJUDICATION' AND scope_key = '42' AND idem_key = 'K1';`,
    );

    const audit3 = await h.auditMaxId();
    const replay = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1'),
      body: SUBMIT_BODY,
    });
    const vo = A.assertOkEnvelope(replay);
    assert.equal(vo.replayed, true, '③ 同 key 同 payload 重放应 replayed:true');
    assert.equal(Number(vo.uniqueRelationSetId), ids.P3.UNIQUE_RELATION_SET_ID, '重放返回 uniqueRelationSetId #701');
    assert.equal(Number(vo.snapshotId), ids.P3.SNAPSHOT_ID, '重放返回 snapshotId #901');
    assert.equal(Number(vo.relationCount), 3);
    assert.equal(vo.docStatus, 'ADJUDICATED');
    assert.equal(vo.taskStatus, 'ADJUDICATED');

    await h.expectAuditDelta(audit3, 0, '③ 幂等重放不新增审计');
    assert.deepEqual(await resultCounts(), counts0, '③ 重放不得新增业务行（唯一集/快照/幂等各仍 1 行）');
    const [tdAfter] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(tdAfter.doc_state, 'ADJUDICATED');
    assert.equal(Number(tdAfter.version), 9, '③ 重放不得推进文书版本');
  } finally {
    await h.cleanup();
  }
});
