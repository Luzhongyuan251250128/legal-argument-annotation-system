'use strict';

/**
 * tests/e2e/uc12/TC-UC12-06.test.js —— TC-UC12-06 阻塞条目（PENDING_RELABEL / PENDING_TIE）阻断提交（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-06）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B（409 CONFLICT_PENDING_ITEMS
 *      的 `data.blockingItems[]`：kind 为主判据）、§2.5-C（`CONFLICT_PENDING_ITEMS` → 业务事件 `REJECTED`，
 *      action=`relation.adjudication.rejected`）。
 *
 * 场景（表 7-1）：基线 C（td#42 RELATION_ADJUDICATING v8、#55 DRAFT v1）：个人关系脏数据
 *   `#301 PENDING_RELABEL`、`#303 PENDING_TIE`（J）、`#304 PENDING_TIE`（M）、`#302 ACTIVE`；
 *   另有专家争议 `#71 PENDING` / `#72 SUSPENDED`（同文书，阻断集合一并聚合）；
 *   裁定人 POST submit（K1、baseVersion:1、expectedDocVersion:8）。
 * 预期：409 `CONFLICT_PENDING_ITEMS`，`data.blockingItems` 同时含 `PENDING_RELABEL` 与 `PENDING_TIE` 两类
 *   （`PENDING_EXPERT` 亦在集合内，专家争议未结同样阻断）；
 *   无新增（唯一关系集/快照/幂等行不变）；`#301/#303/#304` 状态不变（事务回滚，含惰性挂起）；
 *   `PENDING_REMAP` 只进 `data.warnings`（不阻断）；审计 `RELATION_ADJUDICATION/REJECTED` +1
 *   （action=`relation.adjudication.rejected`）。
 *
 * 说明：C 基线 `proposition_mappings` 为 0 行（`tests/db/fixtures.test.js` 已断言），为验证「PENDING_REMAP 仅 warnings
 *   不阻断」，本用例以 TC 专有参数化 SQL 追加 1 行 `map_status='PENDING_REMAP'` 的映射（对照 `chk_pm_status`：
 *   `unique_proposition_id IS NULL`）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const { relationSubmit: SUBMIT_PATH } = adj.MAIN_PATHS;

before(() => h.start());
after(() => h.stop());

function byKind(items, kind) {
  return items.filter((item) => item && item.kind === kind);
}

test('TC-UC12-06 阻塞条目 → 409 CONFLICT_PENDING_ITEMS（PENDING_RELABEL + PENDING_TIE 两类，PENDING_REMAP 仅 warnings，审计 REJECTED）', async () => {
  await h.setup('C');
  try {
    // TC 专有造数：唯一命题集 #3 的一条个人命题映射置 PENDING_REMAP（不阻断，仅 warnings）
    await h.applySql(
      'INSERT INTO proposition_mappings (task_document_id, unique_proposition_set_id, unique_proposition_id, personal_proposition_id, map_status) ' +
        "VALUES (42, 3, NULL, 1001, 'PENDING_REMAP');",
    );
    const mappingRows = await h.rows('SELECT id, personal_proposition_id, map_status FROM proposition_mappings');
    assert.equal(mappingRows.length, 1);
    assert.equal(mappingRows[0].map_status, 'PENDING_REMAP');

    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();

    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K1', expectedDocVersion: 8 }),
    });
    const data = A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_PENDING_ITEMS' });
    assert.ok(Array.isArray(data.blockingItems) && data.blockingItems.length > 0, 'data.blockingItems 应为非空数组');

    // ---------- 主判据：两类阻断都在 ----------
    const relabel = byKind(data.blockingItems, 'PENDING_RELABEL');
    const tie = byKind(data.blockingItems, 'PENDING_TIE');
    assert.ok(relabel.length >= 1, 'blockingItems 应含 PENDING_RELABEL');
    assert.ok(tie.length >= 1, 'blockingItems 应含 PENDING_TIE');

    const relabel301 = relabel.find((item) => (item.relationIds || []).map(Number).includes(301));
    assert.ok(relabel301, `PENDING_RELABEL 阻断项应含 #301，实际 ${JSON.stringify(relabel)}`);
    assert.equal(relabel301.targetKey, 'S|p1|p2', 'PENDING_RELABEL 阻断项 targetKey 应为 S|p1|p2');

    const tie303 = tie.find((item) => (item.relationIds || []).map(Number).includes(303));
    const tie304 = tie.find((item) => (item.relationIds || []).map(Number).includes(304));
    assert.ok(tie303, `PENDING_TIE 阻断项应含 #303（J），实际 ${JSON.stringify(tie)}`);
    assert.ok(tie304, `PENDING_TIE 阻断项应含 #304（M），实际 ${JSON.stringify(tie)}`);
    assert.equal(tie303.targetKey, 'J|p2|p4|p5');
    assert.equal(tie304.targetKey, 'M|p2|p4|p5');
    for (const item of [relabel301, tie303, tie304]) {
      assert.ok(Array.isArray(item.versionIds) && item.versionIds.length > 0, '阻断项应带 versionIds（聚合维度）');
      assert.equal(typeof item.status, 'string', '阻断项应带 status');
    }

    // 专家争议未结同样阻断（C 基线 #71/#72；#71 截止日已过 → 事务内惰性置 SUSPENDED 但回滚）
    const expert = byKind(data.blockingItems, 'PENDING_EXPERT');
    assert.ok(expert.length >= 2, `blockingItems 应含未结专家争议（#71/#72），实际 ${JSON.stringify(expert)}`);
    const expert71 = expert.find((item) => Number(item.referralId) === ids.C.EXPERT_REFERRAL_PENDING_ID);
    const expert72 = expert.find((item) => Number(item.referralId) === 72);
    assert.ok(expert71, 'PENDING_EXPERT 应含 #71');
    assert.ok(expert72, 'PENDING_EXPERT 应含 #72');
    assert.ok(
      ['PENDING', 'SUSPENDED'].includes(expert71.status),
      `#71 阻断项 status 应为 PENDING/SUSPENDED（超时惰性挂起），实际 ${expert71.status}`,
    );
    assert.equal(expert72.status, 'SUSPENDED', '#72 应为 SUSPENDED（挂起仍阻断）');

    // ---------- PENDING_REMAP 仅 warnings（不阻断） ----------
    assert.ok(Array.isArray(data.warnings), 'data.warnings 应为数组');
    const remap = data.warnings.filter((w) => w && w.kind === 'PENDING_REMAP');
    assert.equal(remap.length, 1, `warnings 应含 1 条 PENDING_REMAP，实际 ${JSON.stringify(data.warnings)}`);
    assert.equal(Number(remap[0].mappingId), Number(mappingRows[0].id));
    assert.equal(Number(remap[0].personalPropositionId), 1001);

    // ---------- DB：无新增、状态不变（含惰性挂起回滚） ----------
    assert.equal(await h.count('unique_relation_sets'), 1, 'C 基线仅 #704（td#43）；本次不得新增');
    assert.equal(await h.count('unique_relations'), 0, '不得新增唯一关系');
    assert.equal(await h.count('unique_relation_endpoints'), 0, '不得新增唯一关系端点');
    assert.equal(await h.count('export_snapshots'), 1, 'C 基线仅 #902；本次不得新增快照');
    assert.equal(await h.count('idempotency_records'), 0, '失败整体回滚不写幂等记录');
    assert.equal(await h.count('adjudication_items'), 0, '草稿项不应被写入');

    const rels = await h.rows('SELECT id, status FROM relations WHERE id IN (301, 302, 303, 304) ORDER BY id');
    assert.deepEqual(
      rels.map((r) => `${r.id}:${r.status}`),
      ['301:PENDING_RELABEL', '302:ACTIVE', '303:PENDING_TIE', '304:PENDING_TIE'],
      '#301/#303/#304 状态不变（未被提交或补救改动）',
    );
    const referrals = await h.rows('SELECT id, status FROM expert_referrals ORDER BY id');
    assert.deepEqual(
      referrals.map((r) => `${r.id}:${r.status}`),
      ['71:PENDING', '72:SUSPENDED', '73:RESOLVED', '74:WITHDRAWN'],
      '专家争议状态不变（事务内惰性挂起已随回滚撤销，#71 仍 PENDING）',
    );

    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(td.version), 8);
    const [adjRow] = await h.rows('SELECT status, version, unique_relation_set_id FROM adjudications WHERE id = 55');
    assert.equal(adjRow.status, 'DRAFT');
    assert.equal(Number(adjRow.version), 1);
    assert.equal(adjRow.unique_relation_set_id, null);

    // ---------- 审计：CONFLICT_PENDING_ITEMS → REJECTED（action=relation.adjudication.rejected） ----------
    const audits = await h.expectAuditDelta(auditBase, 1, '阻断条目 409 审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({
        endpointKey: 'relation-adjudication:submit',
        httpStatus: 409,
        bizCode: 'CONFLICT_PENDING_ITEMS',
      }),
    );
    assert.equal(audits[0].event_type, 'RELATION_ADJUDICATION');
    assert.equal(audits[0].action, 'relation.adjudication.rejected');
    assert.equal(audits[0].result, 'REJECTED');
    assert.equal(audits[0].trace_id, res.body.traceId);
  } finally {
    await h.cleanup();
  }
});
