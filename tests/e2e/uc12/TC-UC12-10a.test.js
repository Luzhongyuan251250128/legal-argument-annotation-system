'use strict';

/**
 * tests/e2e/uc12/TC-UC12-10a.test.js —— TC-UC12-10a 任务专家裁决开关关闭时登记专家争议被拒（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-10a）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-C（业务 409 → 事件
 *      `EXPERT_BACKFILL` + `DENIED`；action 按端点 `expert.referral.create`）。
 *
 * 场景（表 7-1）：task #87 `expert_referral_enabled=0`（C 基线；td#41 / document #3、#56 DRAFT v1、成员 #21 为裁定人）；
 *   裁定人 POST /tasks/87/documents/3/relation-adjudication/expert-referrals（`op:'CREATE'`）。
 * 预期：409 `CONFLICT_EXPERT_REFERRAL_DISABLED`；`expert_referrals` 行数不变（不新增争议）；无新 `adjudication_items`；
 *   审计 `EXPERT_BACKFILL/DENIED` +1（action=`expert.referral.create`）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const EXPERT_DISABLED_PATHS = adj.paths(adj.C_TASK_EXPERT_DISABLED.TASK_ID, adj.C_TASK_EXPERT_DISABLED.DOCUMENT_ID);

before(() => h.start());
after(() => h.stop());

test('TC-UC12-10a 任务 #87 专家开关=0 → 409 CONFLICT_EXPERT_REFERRAL_DISABLED（无新争议/条目，审计 EXPERT_BACKFILL/DENIED）', async () => {
  await h.setup('C');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const referralsBefore = await h.count('expert_referrals');
    const itemsBefore = await h.count('adjudication_items');

    const res = await h.request({
      method: 'POST',
      path: EXPERT_DISABLED_PATHS.expertReferrals,
      token,
      body: {
        op: 'CREATE',
        targetKey: 'S|p1|p2',
        disputePoint: '支持关系方向存在分歧（开关关闭场景）',
        question: 'p1 是否支持 p2？',
      },
    });
    A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_EXPERT_REFERRAL_DISABLED' });

    assert.equal(await h.count('expert_referrals'), referralsBefore, 'expert_referrals 不得新增（C 基线 4 行）');
    assert.equal(await h.count('expert_referrals', 'task_document_id = ?', [adj.C_TASK_EXPERT_DISABLED.TASK_DOCUMENT_ID]), 0);
    assert.equal(await h.count('adjudication_items'), itemsBefore, '不得新增裁定条目（含专家争议占位条目）');
    assert.equal(await h.count('adjudication_items'), 0, 'C 基线 adjudication_items 为 0 行');

    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 41');
    assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(td.version), 8);
    const [adjRow] = await h.rows('SELECT status, version FROM adjudications WHERE id = 56');
    assert.equal(adjRow.status, 'DRAFT');
    assert.equal(Number(adjRow.version), 1);

    const audits = await h.expectAuditDelta(auditBase, 1, '专家开关关闭 409 审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({
        endpointKey: 'expert-referrals:create',
        httpStatus: 409,
        bizCode: 'CONFLICT_EXPERT_REFERRAL_DISABLED',
      }),
    );
    assert.equal(audits[0].event_type, 'EXPERT_BACKFILL');
    assert.equal(audits[0].action, 'expert.referral.create');
    assert.equal(audits[0].result, 'DENIED');
    assert.equal(audits[0].trace_id, res.body.traceId);
  } finally {
    await h.cleanup();
  }
});
