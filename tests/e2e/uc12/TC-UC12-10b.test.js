'use strict';

/**
 * tests/e2e/uc12/TC-UC12-10b.test.js —— TC-UC12-10b 专家争议全流程（登记 → 阻断 → 挂起仍阻断 → 回填 → 终态）（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-10b）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B（`blockingItems.kind:
 *      'PENDING_EXPERT'` + `status` 主判据）、§2.5-C（`EXPERT_BACKFILL` → `expert.referral.create/backfill` SUCCESS；
 *      `CONFLICT_PENDING_ITEMS` → REJECTED；成功 → SUCCESS）。
 *
 * 场景（表 7-1，基线 B：task #88 `expert_referral_enabled=1`、td#42 v8、#55 DRAFT v1）：
 *   ① POST expert-referrals `op:'CREATE'`（targetKey `J|p2|p4|p5`，deadline 未到）→ 200 `PENDING`；
 *      DB：referral PENDING + 占位条目 `EXPERT_REF`；审计 `EXPERT_BACKFILL/SUCCESS`（`expert.referral.create`）+1；
 *   ② POST submit（K1）→ 409 `CONFLICT_PENDING_ITEMS`（`kind:'PENDING_EXPERT'`、`status:'PENDING'`）；
 *      无写入；审计 `RELATION_ADJUDICATION/REJECTED` +1；
 *   ③ 截止时间过期后（TC 专有 SQL 把 deadline 前移）再提交 → 仍 409，阻断项 `status:'SUSPENDED'`（超时挂起不自动流转）；
 *      **DB 中 referral 仍 PENDING**（惰性挂起在提交事务内，失败回滚）；审计 REJECTED +1；
 *   ④ POST expert-referrals `op:'BACKFILL'`（conclusion）→ 200 `RESOLVED`，`resolved_by=#21`、`resolved_at` 非空；
 *      审计 `EXPERT_BACKFILL/SUCCESS`（`expert.referral.backfill`）+1；
 *   ⑤ POST submit（K2）→ 200 `ADJUDICATED`（终态同 TC-UC12-03：3 关系/7 端点/快照 1/幂等 1）；
 *      审计 `RELATION_ADJUDICATION/SUCCESS` +1。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const {
  relationSubmit: SUBMIT_PATH,
  expertReferrals: REFERRAL_PATH,
} = adj.MAIN_PATHS;

const FUTURE_DEADLINE = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();

before(() => h.start());
after(() => h.stop());

test('TC-UC12-10b 专家争议：① 登记 PENDING → ② 409（PENDING_EXPERT/PENDING）→ ③ 超时挂起仍 409（SUSPENDED）→ ④ 回填 → ⑤ 200 ADJUDICATED', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);

    /* ---------- ① 登记专家争议 ---------- */
    const audit1 = await h.auditMaxId();
    const createRes = await h.request({
      method: 'POST',
      path: REFERRAL_PATH,
      token,
      body: {
        op: 'CREATE',
        targetKey: 'J|p2|p4|p5',
        disputePoint: '组合关系元数存在分歧',
        question: 'J 的三元组合是否成立？',
        deadlineAt: FUTURE_DEADLINE,
      },
    });
    const created = A.assertOkEnvelope(createRes);
    assert.equal(created.status, 'PENDING');
    assert.equal(created.targetKey, 'J|p2|p4|p5');
    const referralId = Number(created.referralId);
    assert.ok(referralId > 0, 'referralId 应为正整数');

    const [refRow] = await h.rows('SELECT status, target_key, created_by FROM expert_referrals WHERE id = ?', [referralId]);
    assert.equal(refRow.status, 'PENDING');
    assert.equal(refRow.target_key, 'J|p2|p4|p5');
    assert.equal(Number(refRow.created_by), ids.USERS.ADJUDICATOR);

    const items = await h.rows('SELECT action, target_key, expert_referral_id, reason FROM adjudication_items WHERE adjudication_id = 55');
    assert.equal(items.length, 1, '应写入 1 条专家争议占位条目');
    assert.equal(items[0].action, 'EXPERT_REF');
    assert.equal(items[0].target_key, 'J|p2|p4|p5');
    assert.equal(Number(items[0].expert_referral_id), referralId);
    assert.ok(String(items[0].reason || '').trim().length >= 10, '占位条目理由应 ≥10 字（DB CHECK）');

    const audits1 = await h.expectAuditDelta(audit1, 1, '专家争议登记审计');
    A.assertAuditRow(
      audits1[0],
      A.expectedAuditOutcome({ endpointKey: 'expert-referrals:create', httpStatus: 200 }),
    );
    assert.equal(audits1[0].event_type, 'EXPERT_BACKFILL');
    assert.equal(audits1[0].action, 'expert.referral.create');

    /* ---------- ② 提交被 PENDING 专家争议阻断 ---------- */
    const audit2 = await h.auditMaxId();
    const second = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K1' }),
    });
    const data2 = A.assertErrorEnvelope(second, { status: 409, bizCode: 'CONFLICT_PENDING_ITEMS' });
    const expert2 = (data2.blockingItems || []).filter((item) => item && item.kind === 'PENDING_EXPERT');
    assert.equal(expert2.length, 1, `blockingItems 应含 1 条 PENDING_EXPERT，实际 ${JSON.stringify(data2.blockingItems)}`);
    assert.equal(expert2[0].status, 'PENDING', "② 阻断项 status 应为 'PENDING'");
    assert.equal(Number(expert2[0].referralId), referralId);
    assert.equal(expert2[0].targetKey, 'J|p2|p4|p5');

    assert.equal(await h.count('unique_relation_sets'), 0, '② 不得写入唯一关系集');
    assert.equal(await h.count('export_snapshots'), 0, '② 不得写入快照');
    assert.equal(await h.count('idempotency_records'), 0, '② 不得写入幂等记录');
    const audits2 = await h.expectAuditDelta(audit2, 1, '② 提交阻断审计');
    A.assertAuditRow(
      audits2[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 409,
        bizCode: 'CONFLICT_PENDING_ITEMS',
      }),
    );
    assert.equal(audits2[0].result, 'REJECTED');
    assert.equal(audits2[0].action, 'relation.adjudication.rejected');

    /* ---------- ③ 截止时间过期：惰性挂起（SUSPENDED）仍阻断，不自动流转 ---------- */
    await h.applySql(`UPDATE expert_referrals SET deadline_at = '2020-01-01 00:00:00' WHERE id = ${referralId};`);
    const audit3 = await h.auditMaxId();
    const third = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1B'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K1B' }),
    });
    const data3 = A.assertErrorEnvelope(third, { status: 409, bizCode: 'CONFLICT_PENDING_ITEMS' });
    const expert3 = (data3.blockingItems || []).filter((item) => item && item.kind === 'PENDING_EXPERT');
    assert.equal(expert3.length, 1, '③ 阻断项仍应含 1 条 PENDING_EXPERT');
    assert.equal(expert3[0].status, 'SUSPENDED', "③ 超时后阻断项 status 应为 'SUSPENDED'");

    // 挂起只在提交事务内惰性发生 → 回滚后 DB 中仍是 PENDING（不自动流转）
    const [refAfter3] = await h.rows('SELECT status, resolved_by, resolved_at FROM expert_referrals WHERE id = ?', [referralId]);
    assert.equal(refAfter3.status, 'PENDING', '③ 失败回滚后 referral 仍为 PENDING（超时挂起不自动流转）');
    assert.equal(refAfter3.resolved_by, null);
    assert.equal(await h.count('unique_relation_sets'), 0, '③ 不得写入唯一关系集');
    assert.equal(await h.count('idempotency_records'), 0, '③ 不得写入幂等记录');
    const audits3 = await h.expectAuditDelta(audit3, 1, '③ 挂起后提交阻断审计');
    A.assertAuditRow(
      audits3[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 409,
        bizCode: 'CONFLICT_PENDING_ITEMS',
      }),
    );
    assert.equal(audits3[0].result, 'REJECTED');

    /* ---------- ④ 专家回填 ---------- */
    const audit4 = await h.auditMaxId();
    const backfillRes = await h.request({
      method: 'POST',
      path: REFERRAL_PATH,
      token,
      body: {
        op: 'BACKFILL',
        referralId,
        conclusion: '专家意见：J 的三元组合成立，按组合关系处理。',
      },
    });
    const backfilled = A.assertOkEnvelope(backfillRes);
    assert.equal(backfilled.status, 'RESOLVED');
    assert.equal(Number(backfilled.resolvedBy), ids.USERS.ADJUDICATOR);

    const [refRow4] = await h.rows(
      'SELECT status, resolved_by, resolved_at, conclusion FROM expert_referrals WHERE id = ?',
      [referralId],
    );
    assert.equal(refRow4.status, 'RESOLVED');
    assert.equal(Number(refRow4.resolved_by), ids.USERS.ADJUDICATOR, 'resolved_by 应为 21');
    assert.ok(refRow4.resolved_at, 'resolved_at 应非空');
    assert.ok(String(refRow4.conclusion || '').trim().length > 0);

    const audits4 = await h.expectAuditDelta(audit4, 1, '专家回填审计');
    A.assertAuditRow(
      audits4[0],
      A.expectedAuditOutcome({ endpointKey: 'expert-referrals:backfill', httpStatus: 200 }),
    );
    assert.equal(audits4[0].action, 'expert.referral.backfill');

    /* ---------- ⑤ 提交成功（终态同 TC-UC12-03） ---------- */
    const audit5 = await h.auditMaxId();
    const submitRes = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K2'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K2' }),
    });
    const vo = A.assertOkEnvelope(submitRes);
    A.assertRelationAdjudicationResultVO(vo, {
      relationCount: 3,
      docStatus: 'ADJUDICATED',
      taskStatus: 'ADJUDICATED',
      replayed: false,
      docVersion: 9,
    });

    assert.equal(await h.count('unique_relation_sets'), 1, '唯一关系集 1 行');
    assert.equal(await h.count('unique_relations'), 3, '唯一关系 3 行');
    assert.equal(await h.count('unique_relation_endpoints'), 7, '端点 7 行');
    assert.equal(await h.count('export_snapshots'), 1, '快照 1 行');
    assert.equal(await h.count('idempotency_records'), 1, '幂等 1 行（K2）');
    const [idem] = await h.rows('SELECT scope, scope_key, idem_key FROM idempotency_records');
    assert.equal(idem.idem_key, 'K2', '仅成功提交写幂等（前两次 409 不写）');

    const [td] = await h.rows('SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'ADJUDICATED');
    assert.equal(Number(td.version), 9);
    assert.equal(Number(td.active_unique_rel_set_id), Number(vo.uniqueRelationSetId));
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'ADJUDICATED');

    const audits5 = await h.expectAuditDelta(audit5, 1, '⑤ 提交成功审计');
    A.assertAuditRow(
      audits5[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 200 }),
    );
    assert.equal(audits5[0].result, 'SUCCESS');
  } finally {
    await h.cleanup();
  }
});
