'use strict';

/**
 * tests/e2e/uc12/TC-09 —— TC-UC12-09 J/M 并存（PENDING_TIE）先阻断、裁定后成立（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-09）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B（`blockingItems.kind:
 *      'PENDING_TIE'`）、§2.5-C（`CONFLICT_PENDING_ITEMS` → REJECTED；成功 → SUCCESS）。
 *
 * 场景（表 7-1，基线 C）：td#42 RELATION_ADJUDICATING v8、#55 DRAFT v1；个人关系脏数据：
 *   `#301 S(p1,p2) PENDING_RELABEL`、`#302 A(p3,r1) ACTIVE`、`#303 J(p2,p4,p5) PENDING_TIE`（与 `#304 M` 并存）、
 *   `#304 M(p2,p4,p5) PENDING_TIE`；专家争议 #71 PENDING / #72 SUSPENDED 同文书。
 * 步骤：
 *   ① POST submit（K8）→ 409 `CONFLICT_PENDING_ITEMS`（`kind:'PENDING_TIE'`）；无写入；审计 REJECTED +1；
 *   ② 结清专家争议（#71/#72 BACKFILL）→ PUT draft（baseVersion:1）：S/A/J 采纳、M 拒绝 →
 *      200（#301/#303 置 ACTIVE、#304 置 REJECTED、`active_dedup_key=NULL`）；
 *   ③ POST submit（K8，baseVersion:2）→ 200 ADJUDICATED（不再 409；J/M 已二选一，终态无 J/M 歧义）。
 * 预期 DB：终态唯一关系集含 1 条 J（端点集 p2/p4/p5 恰 1 条 J、无 M）；幂等 K8；审计 SUCCESS +1。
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
  relationDraft: DRAFT_PATH,
  expertReferrals: REFERRAL_PATH,
} = adj.MAIN_PATHS;

/** ③ 提交条目：S/A/J 采纳，M 拒绝。 */
const FINAL_ITEMS = [
  ...adj.RELATION_ADOPT_ITEMS,
  { itemType: 'RELATION', targetKey: 'M|p2|p4|p5', action: 'REJECT', reason: 'J 与 M 二选一，采用组合关系 J，拒绝匹配 M' },
];

before(() => h.start());
after(() => h.stop());

test('TC-UC12-09 J/M 并存：① 409 PENDING_TIE → 结清专家争议 + draft 选定（J 采纳/M 拒绝）→ ③ 200 ADJUDICATED（终态仅 1 条 J）', async () => {
  await h.setup('C');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);

    /* ---------- ① 首次提交：PENDING_TIE 阻断 ---------- */
    const audit1 = await h.auditMaxId();
    const first = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K8'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K8', expectedDocVersion: 8, items: FINAL_ITEMS }),
    });
    const data1 = A.assertErrorEnvelope(first, { status: 409, bizCode: 'CONFLICT_PENDING_ITEMS' });
    const ties = (data1.blockingItems || []).filter((item) => item && item.kind === 'PENDING_TIE');
    assert.ok(ties.length >= 1, `blockingItems 应含 PENDING_TIE，实际 ${JSON.stringify(data1.blockingItems)}`);
    assert.ok(
      ties.some((item) => (item.relationIds || []).map(Number).includes(303)),
      'PENDING_TIE 应含 #303（J）',
    );
    assert.ok(
      ties.some((item) => (item.relationIds || []).map(Number).includes(304)),
      'PENDING_TIE 应含 #304（M）',
    );

    // 首次无写入 + 审计 REJECTED
    assert.equal(await h.count('unique_relations'), 0, '首次 409 不得写唯一关系');
    assert.equal(await h.count('idempotency_records'), 0, '首次 409 不得写幂等记录');
    const audits1 = await h.expectAuditDelta(audit1, 1, '首次 409 审计');
    A.assertAuditRow(
      audits1[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 409,
        bizCode: 'CONFLICT_PENDING_ITEMS',
      }),
    );
    assert.equal(audits1[0].action, 'relation.adjudication.rejected');
    assert.equal(audits1[0].result, 'REJECTED');

    /* ---------- ② 结清专家争议（#71/#72）→ 两个 EXPERT_BACKFILL SUCCESS ---------- */
    for (const referralId of [ids.C.EXPERT_REFERRAL_PENDING_ID, 72]) {
      const auditBackfill = await h.auditMaxId();
      const res = await h.request({
        method: 'POST',
        path: REFERRAL_PATH,
        token,
        body: {
          op: 'BACKFILL',
          referralId,
          conclusion: `专家回复：就争议 #${referralId} 已给出明确结论，按结论处理。`,
        },
      });
      const vo = A.assertOkEnvelope(res);
      assert.equal(vo.status, 'RESOLVED', `#${referralId} 回填后应为 RESOLVED`);
      assert.equal(Number(vo.resolvedBy), ids.USERS.ADJUDICATOR);
      assert.ok(vo.resolvedAt, '回填应写 resolved_at');
      const audits = await h.expectAuditDelta(auditBackfill, 1, `专家回填 #${referralId} 审计`);
      A.assertAuditRow(
        audits[0],
        A.expectedAuditOutcome({ endpointKey: 'expert-referrals:backfill', httpStatus: 200 }),
      );
    }

    /* ---------- ② PUT draft：J 采纳 / M 拒绝（清除 PENDING_TIE 与 PENDING_RELABEL） ---------- */
    const auditDraft = await h.auditMaxId();
    const draftRes = await h.request({
      method: 'PUT',
      path: DRAFT_PATH,
      token,
      body: adj.relationDraftBody({ baseVersion: 1, expectedDocVersion: 8, items: FINAL_ITEMS }),
    });
    const draft = A.assertOkEnvelope(draftRes);
    assert.equal(draft.status, 'DRAFT');
    assert.equal(Number(draft.version), 2, 'PUT draft 后草稿版本应为 2');
    const draftAudits = await h.expectAuditDelta(auditDraft, 1, 'draft 保存审计');
    A.assertAuditRow(
      draftAudits[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:draft', httpStatus: 200 }),
    );

    const relsAfterDraft = await h.rows('SELECT id, status, active_dedup_key FROM relations WHERE id IN (301, 303, 304) ORDER BY id');
    assert.deepEqual(
      relsAfterDraft.map((r) => `${r.id}:${r.status}`),
      ['301:ACTIVE', '303:ACTIVE', '304:REJECTED'],
      '补救后：#301/#303 ACTIVE，#304 REJECTED（J/M 二选一）',
    );
    assert.equal(relsAfterDraft[2].active_dedup_key, null, '#304 active_dedup_key 应为 NULL（生成列）');

    /* ---------- ③ 提交：200 ADJUDICATED ---------- */
    const audit3 = await h.auditMaxId();
    const submit = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K8'),
      body: adj.relationSubmitBody({
        idempotencyKey: 'K8',
        baseVersion: 2,
        expectedDocVersion: 8,
        items: adj.RELATION_ADOPT_ITEMS,
      }),
    });
    const vo = A.assertOkEnvelope(submit);
    A.assertRelationAdjudicationResultVO(vo, {
      relationCount: 3,
      docStatus: 'ADJUDICATED',
      replayed: false,
      docVersion: 9,
    });

    /* ---------- 终态 DB ---------- */
    const [urs] = await h.rows(
      'SELECT id, status, revision_no FROM unique_relation_sets WHERE id = ?',
      [Number(vo.uniqueRelationSetId)],
    );
    assert.ok(urs, '唯一关系集应存在');
    assert.equal(urs.status, 'FORMED');

    const uniqueRels = await h.rows(
      'SELECT id, rel_code, type_code, dedup_key FROM unique_relations WHERE unique_relation_set_id = ? ORDER BY rel_code',
      [Number(urs.id)],
    );
    assert.deepEqual(
      uniqueRels.map((r) => r.type_code),
      ['S', 'A', 'J'],
      '终态 3 条：S/A/J（M 不出现在终态集）',
    );
    assert.equal(
      uniqueRels.filter((r) => r.type_code === 'J').length,
      1,
      '同端点集仅 1 条 J（J/M 已二选一）',
    );
    assert.equal(
      uniqueRels.filter((r) => r.type_code === 'M').length,
      0,
      '终态集不应含 M（#304 已 REJECT）',
    );
    const jEndpoints = await h.rows(
      'SELECT unique_proposition_id FROM unique_relation_endpoints WHERE unique_relation_id = ? ORDER BY ordinal',
      [Number(uniqueRels.find((r) => r.type_code === 'J').id)],
    );
    assert.deepEqual(
      jEndpoints.map((ep) => Number(ep.unique_proposition_id)).sort((a, b) => a - b),
      [102, 104, 105],
      'J 的端点集应为 p2/p4/p5（#102/#104/#105）',
    );

    const [td] = await h.rows('SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'ADJUDICATED');
    assert.equal(Number(td.version), 9);
    assert.equal(Number(td.active_unique_rel_set_id), Number(urs.id));

    const idem = await h.rows('SELECT scope, idem_key FROM idempotency_records');
    assert.deepEqual(
      idem.map((r) => `${r.scope}/${r.idem_key}`),
      [`RELATION_ADJUDICATION/K8`],
      '幂等记录 K8 恰 1 行',
    );

    const audits3 = await h.expectAuditDelta(audit3, 1, '③ 提交成功审计');
    A.assertAuditRow(
      audits3[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 200 }),
    );
    assert.equal(audits3[0].result, 'SUCCESS');
  } finally {
    await h.cleanup();
  }
});
