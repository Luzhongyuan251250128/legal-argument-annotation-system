'use strict';

/**
 * tests/e2e/uc12/TC-UC12-13.test.js —— TC-UC12-13 BR-82 关系裁定期间修订唯一命题集并重绑终态（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-13）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-C（`relation.adjudication.revise-propositions`
 *      / `rejected` / `draft` / `submit`）、§2.5-D（VO）；database/README.md §11.2（`c_tc_uc12_revision.sql` 为
 *      **BR-82 修订终态**夹具：`#3 SUPERSEDED` + `#4 FORMED`、`#201–#205`、修订映射 5 行、`#702`/`#901`、幂等 `K7`、
 *      审计 4 行）。
 *
 * 步骤（表 7-1）：
 *   ① POST …/relation-adjudication/proposition-revisions（`kind:'UPDATE_BOUNDARY'`，修订 #102 边界）→ 200
 *      `RevisionResultVO{uniquePropositionSetId(新集), revisionNo:2, supersededSetId:3, affectedRelationIds,
 *      pending.PENDING_RELABEL, pending.PENDING_TIE:0}`；#3 → SUPERSEDED（保留）、新集 FORM；修订映射 5 行；
 *      #301/#303 → PENDING_RELABEL；审计 SUCCESS（`relation.adjudication.revise-propositions`）；
 *   ② POST submit → 409 `CONFLICT_PENDING_ITEMS`（`PENDING_RELABEL` 聚合项，含 targetKey/relationIds/versionIds/reason）；
 *      审计 REJECTED（`relation.adjudication.rejected`）；
 *   ③ PUT draft（`RESOLVE` 语义 = ADOPT/REJECT 补救）→ 200 `DraftSaveVO`（version 递增）；审计 SUCCESS
 *      （`relation.adjudication.draft`）；
 *   ④ POST submit → 200 ADJUDICATED；终态唯一关系集基线 = 新命题集（端点 `baseline_prop_set_id` 复合 FK 满足）；
 *      审计 SUCCESS（`relation.adjudication.submit`）。
 *
 * 口径说明（不擅自改断言）：
 *   · 基线 B 的个人关系仅 #301/#302/#303，故 ① 的 `affectedRelationIds` 为 `[301,303]`、`pending.PENDING_RELABEL=2`；
 *     表 7-1 示例的 `[301,303,311]`/`PENDING_RELABEL:3` 对应 `c_tc_uc12_revision.sql` 夹具（其 `#311` 属版本 #32，
 *     基线 B 无此行）——夹具终态的 `#311 REJECTED` 与 `#702/#901/K7/审计 4 行` 在第二个用例逐条断言（tests/GAPS.md GAP-014 已关闭）。
 *   · ③ 的 `DraftSaveVO.version` 取决于 ① 修订对草稿版本的推进（修订会 `updateDraftOptimistic` 使 #55.version=2），
 *     故用例以库内 #55.version 回查值断言（不硬编码 2/3）。
 *   · **⑤（GAP-025 关闭依据，2026-12-31 backend 修复后新增）**：修订后个人关系端点仍指向已被 SUPERSEDED 的旧命题集，
 *     修复前 `ADOPT`-only 条目（不带 `valueJson.relation`）候选解析为空、误报 `422 VALIDATION_EMPTY_RELATION_NOT_DECLARED`；
 *     现按 `propCode` 跨修订稳定的特性回退映射（`server/modules/annotation/service/index.js` 的
 *     `propCodeForEndpoint`）。本用例以「① 修订 → RESOLVE_RELABEL 清零 → 不带 `valueJson.relation` 的 ADOPT-only 提交」验证
 *     200 `relationCount:3` / `ADJUDICATED`，且 7 条端点落新集（`unique_proposition_id` 属新集、`baseline_prop_set_id=#4`、含嵌套）。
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
  relationRevisions: REVISION_PATH,
} = adj.MAIN_PATHS;

const CHANGE_REASON = '关系裁定期间发现 p2 边界过窄，需合并至相邻句以覆盖完整语义';

before(() => h.start());
after(() => h.stop());

test('TC-UC12-13 ① 修订唯一命题集 → ② 409 PENDING_RELABEL → ③ PUT draft 补救 → ④ 200 ADJUDICATED（唯一关系集基线=新命题集）', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);

    /* ---------- ① 修订唯一命题集（E08） ---------- */
    const audit1 = await h.auditMaxId();
    const revRes = await h.request({
      method: 'POST',
      path: REVISION_PATH,
      token,
      body: {
        changeReason: CHANGE_REASON,
        kind: 'UPDATE_BOUNDARY',
        payload: { uniquePropositionId: 102, changes: { end: 15 } },
      },
    });
    const rev = A.assertOkEnvelope(revRes);
    assert.equal(Number(rev.supersededSetId), 3, '旧唯一命题集 #3 应被 SUPERSEDED（保留）');
    assert.equal(Number(rev.revisionNo), 2, '新集 revision_no 应为 2');
    const newSetId = Number(rev.uniquePropositionSetId);
    assert.ok(newSetId > 3, `新唯一命题集 id 应为新建（>3），实际 ${newSetId}`);
    assert.equal(rev.docStatus, 'RELATION_ADJUDICATING', '修订后文书仍 RELATION_ADJUDICATING');
    assert.deepEqual(
      (rev.affectedRelationIds || []).map(Number).sort((a, b) => a - b),
      [301, 303],
      '受影响个人关系：端点直接引用 #102 的 #301（S）与 #303（J）',
    );
    assert.equal(Number(rev.pending && rev.pending.PENDING_RELABEL), 2, 'pending.PENDING_RELABEL 应为 2');
    assert.equal(Number(rev.pending && rev.pending.PENDING_TIE), 0, 'pending.PENDING_TIE 应为 0');

    const sets = await h.rows('SELECT id, status, revision_no, supersedes_set_id FROM unique_proposition_sets ORDER BY id');
    assert.deepEqual(
      sets.map((s) => `${s.id}:${s.status}:${s.revision_no}:${s.supersedes_set_id}`),
      ['3:SUPERSEDED:1:null', `${newSetId}:FORMED:2:3`],
      '#3 → SUPERSEDED（保留），新集 FORM（revision_no=2，supersedes=#3）',
    );

    const newProps = await h.rows(
      'SELECT id, prop_code, start_index, end_index, provenance FROM unique_propositions WHERE unique_proposition_set_id = ? ORDER BY sort_order',
      [newSetId],
    );
    assert.equal(newProps.length, 5, '新集仍 5 条唯一命题');
    const relabeled = newProps.filter((p) => p.provenance === 'RELABELED');
    assert.equal(relabeled.length, 1, '被修订的唯一命题 provenance 应为 RELABELED');
    assert.equal(Number(relabeled[0].start_index), 5);
    assert.equal(Number(relabeled[0].end_index), 15, '修订后 p2 边界应为 [5,15)');

    const revisions = await h.rows(
      'SELECT from_proposition_id, to_proposition_id, action FROM unique_proposition_revisions ORDER BY from_proposition_id',
    );
    assert.equal(revisions.length, 5, '修订映射 5 行（每旧命题一行）');
    assert.deepEqual(
      revisions.map((r) => r.action).filter((a) => a === 'RELABELED').length,
      1,
      '恰 1 行 RELABELED，其余 4 行 KEPT',
    );
    assert.deepEqual(revisions.map((r) => Number(r.from_proposition_id)), [101, 102, 103, 104, 105]);

    const relsAfterRev = await h.rows('SELECT id, status, status_reason FROM relations WHERE id IN (301, 302, 303) ORDER BY id');
    assert.deepEqual(
      relsAfterRev.map((r) => `${r.id}:${r.status}`),
      ['301:PENDING_RELABEL', '302:ACTIVE', '303:PENDING_RELABEL'],
      '受影响个人关系置 PENDING_RELABEL；未受影响 #302 保持 ACTIVE',
    );

    const [tdAfterRev] = await h.rows('SELECT doc_state, version, active_unique_prop_set_id FROM task_documents WHERE id = 42');
    assert.equal(tdAfterRev.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(tdAfterRev.version), 9, 'E08 切活动命题集指针 → task_documents.version 8 → 9');
    assert.equal(Number(tdAfterRev.active_unique_prop_set_id), newSetId, '活动命题集指针应切到新集');
    const [draftAfterRev] = await h.rows('SELECT status, version, unique_proposition_set_id FROM adjudications WHERE id = 55');
    assert.equal(draftAfterRev.status, 'DRAFT');
    assert.equal(Number(draftAfterRev.unique_proposition_set_id), newSetId, '草稿的 unique_proposition_set_id 应随修订更新');
    const draftVersionAfterRev = Number(draftAfterRev.version);
    assert.ok(draftVersionAfterRev >= 2, `修订应使草稿版本前进（实际 ${draftVersionAfterRev}）`);

    const audits1 = await h.expectAuditDelta(audit1, 1, '① 修订审计');
    A.assertAuditRow(
      audits1[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:revise-propositions', httpStatus: 200 }),
    );
    assert.equal(audits1[0].event_type, 'RELATION_ADJUDICATION');
    assert.equal(audits1[0].action, 'relation.adjudication.revise-propositions');
    assert.equal(audits1[0].result, 'SUCCESS');

    /* ---------- ② 提交被 PENDING_RELABEL 阻断 ---------- */
    const audit2 = await h.auditMaxId();
    const blocked = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K1'),
      body: adj.relationSubmitBody({ idempotencyKey: 'K1', baseVersion: draftVersionAfterRev, expectedDocVersion: 9 }),
    });
    const data2 = A.assertErrorEnvelope(blocked, { status: 409, bizCode: 'CONFLICT_PENDING_ITEMS' });
    const relabels = (data2.blockingItems || []).filter((item) => item && item.kind === 'PENDING_RELABEL');
    assert.equal(relabels.length, 2, `② 阻断项应含 2 条 PENDING_RELABEL，实际 ${JSON.stringify(data2.blockingItems)}`);
    for (const item of relabels) {
      assert.ok(Array.isArray(item.relationIds) && item.relationIds.length > 0, '阻断项应带关系 id 聚合');
      assert.ok(Array.isArray(item.versionIds) && item.versionIds.length > 0, '阻断项应带 versionIds 聚合');
      assert.equal(typeof item.targetKey, 'string', '阻断项应带 targetKey');
    }
    assert.deepEqual(
      relabels.map((item) => item.targetKey).sort(),
      ['J|p2|p4|p5', 'S|p1|p2'],
      'PENDING_RELABEL targetKey 聚合为 S|p1|p2 与 J|p2|p4|p5',
    );
    assert.equal(await h.count('unique_relation_sets'), 0, '② 不得写入唯一关系集');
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
    assert.equal(audits2[0].action, 'relation.adjudication.rejected');
    assert.equal(audits2[0].result, 'REJECTED');

    /* ---------- ③ PUT draft：重标置 ACTIVE（补救），草稿版本前进 ---------- */
    const audit3 = await h.auditMaxId();
    const draftRes = await h.request({
      method: 'PUT',
      path: DRAFT_PATH,
      token,
      body: adj.relationDraftBody({ baseVersion: draftVersionAfterRev, expectedDocVersion: 9 }),
    });
    const draftVo = A.assertOkEnvelope(draftRes);
    assert.equal(draftVo.status, 'DRAFT');
    assert.equal(
      Number(draftVo.version),
      draftVersionAfterRev + 1,
      'PUT draft 后草稿版本应 +1（DraftSaveVO.version）',
    );
    assert.equal(Number(draftVo.savedItems), 3, 'DraftSaveVO.savedItems 应为 3');
    assert.equal(Number(draftVo.docVersion), 9, '草稿保存不改变文书版本（状态不变）');

    const relsAfterDraft = await h.rows('SELECT id, status FROM relations WHERE id IN (301, 303) ORDER BY id');
    assert.deepEqual(
      relsAfterDraft.map((r) => `${r.id}:${r.status}`),
      ['301:ACTIVE', '303:ACTIVE'],
      '③ draft 采纳（ADOPT 补救）后 #301/#303 置回 ACTIVE',
    );

    const audits3 = await h.expectAuditDelta(audit3, 1, '③ draft 审计');
    A.assertAuditRow(
      audits3[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:draft', httpStatus: 200 }),
    );
    assert.equal(audits3[0].result, 'SUCCESS');

    /* ---------- ④ 提交成功：终态关系集基线 = 新命题集 ---------- */
    // 本条用例以 `valueJson.relation` 显式重绑终态关系（端点用稳定的唯一命题 propCode p1..p5）；
    // 修订后「不带 valueJson.relation 的 ADOPT-only」候选回退由第三个用例（TC-UC12-13 ⑤，GAP-025 关闭依据）覆盖。
    const reboundItems = [
      {
        itemType: 'RELATION',
        targetKey: 'S|p1|p2',
        action: 'ADOPT',
        adoptedVersionId: 31,
        reason: '修订后按新命题集重绑该条关系',
        valueJson: {
          relation: {
            typeCode: 'S',
            endpoints: [
              { kind: 'PROPOSITION', ref: 'p1' },
              { kind: 'PROPOSITION', ref: 'p2' },
            ],
          },
        },
      },
      {
        itemType: 'RELATION',
        targetKey: 'A|p3|r1',
        action: 'ADOPT',
        adoptedVersionId: 31,
        reason: '修订后按新命题集重绑该条关系',
        valueJson: {
          relation: {
            typeCode: 'A',
            endpoints: [
              { kind: 'PROPOSITION', ref: 'p3' },
              { kind: 'RELATION', ref: 'r1' },
            ],
          },
        },
      },
      {
        itemType: 'RELATION',
        targetKey: 'J|p2|p4|p5',
        action: 'ADOPT',
        adoptedVersionId: 31,
        reason: '修订后按新命题集重绑该条关系',
        valueJson: {
          relation: {
            typeCode: 'J',
            endpoints: [
              { kind: 'PROPOSITION', ref: 'p2' },
              { kind: 'PROPOSITION', ref: 'p4' },
              { kind: 'PROPOSITION', ref: 'p5' },
            ],
          },
        },
      },
    ];

    const audit4 = await h.auditMaxId();
    const submitRes = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K2'),
      body: adj.relationSubmitBody({
        idempotencyKey: 'K2',
        baseVersion: Number(draftVo.version),
        expectedDocVersion: 9,
        items: reboundItems,
      }),
    });
    const vo = A.assertOkEnvelope(submitRes);
    A.assertRelationAdjudicationResultVO(vo, {
      relationCount: 3,
      docStatus: 'ADJUDICATED',
      replayed: false,
      docVersion: 10,
    });

    const [urs] = await h.rows(
      'SELECT id, status, unique_proposition_set_id FROM unique_relation_sets WHERE id = ?',
      [Number(vo.uniqueRelationSetId)],
    );
    assert.equal(Number(urs.unique_proposition_set_id), newSetId, '终态唯一关系集应以新命题集 #new 为基线');

    const eps = await h.rows('SELECT baseline_prop_set_id, unique_proposition_id FROM unique_relation_endpoints');
    assert.equal(eps.length, 7, '端点 7 行');
    const newPropIds = new Set(newProps.map((p) => Number(p.id)));
    for (const ep of eps) {
      assert.equal(Number(ep.baseline_prop_set_id), newSetId, '端点 baseline_prop_set_id 应为新命题集（复合 FK）');
      if (ep.unique_proposition_id !== null) {
        assert.ok(
          newPropIds.has(Number(ep.unique_proposition_id)),
          `端点命题应属新命题集，实际 ${ep.unique_proposition_id}`,
        );
      }
    }

    const [snap] = await h.rows('SELECT unique_proposition_set_id, unique_relation_set_id, snapshot_json FROM export_snapshots');
    assert.equal(Number(snap.unique_proposition_set_id), newSetId, '快照应记录新命题集');
    assert.equal(Number(snap.unique_relation_set_id), Number(urs.id));
    const snapJson = typeof snap.snapshot_json === 'string' ? JSON.parse(snap.snapshot_json) : snap.snapshot_json;
    assert.equal(Number(snapJson.uniquePropositionSetId), newSetId);
    assert.equal(snapJson.propositions.length, 5);

    const [td] = await h.rows('SELECT doc_state, version, active_unique_prop_set_id, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'ADJUDICATED');
    assert.equal(Number(td.version), 10);
    assert.equal(Number(td.active_unique_prop_set_id), newSetId);
    assert.equal(Number(td.active_unique_rel_set_id), Number(urs.id));
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'ADJUDICATED');

    assert.equal(await h.count('idempotency_records'), 1, '幂等 1 行（K2；② 的 409 未写）');

    const audits4 = await h.expectAuditDelta(audit4, 1, '④ 提交成功审计');
    A.assertAuditRow(
      audits4[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 200 }),
    );
    assert.equal(audits4[0].result, 'SUCCESS');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC12-13 终态参照（c_tc_uc12_revision 夹具）：#3 SUPERSEDED/#4 FORMED、#201–#205、映射 5 行、#702/#901、幂等 K7、审计 4 行', async () => {
  await h.setupVariant(ids.P3_VARIANTS.REVISION);
  try {
    const sets = await h.rows('SELECT id, status, revision_no, supersedes_set_id FROM unique_proposition_sets ORDER BY id');
    assert.deepEqual(
      sets.map((s) => `${s.id}:${s.status}:${s.revision_no}:${s.supersedes_set_id}`),
      ['3:SUPERSEDED:1:null', `${ids.P3.REVISION_SET_ID}:FORMED:2:3`],
    );

    const props = await h.rows('SELECT id, provenance FROM unique_propositions WHERE unique_proposition_set_id = 4 ORDER BY id');
    assert.deepEqual(props.map((p) => Number(p.id)), [...ids.P3.REVISION_UNIQUE_PROPOSITION_IDS], '新集唯一命题 #201–#205');
    assert.equal(
      props.filter((p) => p.provenance === 'RELABELED').length,
      1,
      '恰 1 条 RELABELED（#202）',
    );
    assert.equal(await h.count('unique_proposition_revisions'), ids.P3.REVISION_MAPPING_ROWS, '修订映射 5 行');

    const [urs] = await h.rows('SELECT id, status, unique_proposition_set_id FROM unique_relation_sets WHERE id = 702');
    assert.ok(urs, '终态唯一关系集 #702（修订后）应存在');
    assert.equal(Number(urs.unique_proposition_set_id), ids.P3.REVISION_SET_ID, '#702 基线为 #4');

    const eps = await h.rows('SELECT baseline_prop_set_id, unique_proposition_id FROM unique_relation_endpoints');
    assert.equal(eps.length, 7);
    for (const ep of eps) {
      assert.equal(Number(ep.baseline_prop_set_id), ids.P3.REVISION_SET_ID, '端点 baseline_prop_set_id=#4');
      if (ep.unique_proposition_id !== null) {
        assert.ok(
          ids.P3.REVISION_UNIQUE_PROPOSITION_IDS.includes(Number(ep.unique_proposition_id)),
          `端点命题应属 #201–#205，实际 ${ep.unique_proposition_id}`,
        );
      }
    }

    const [snap] = await h.rows('SELECT id, unique_proposition_set_id, unique_relation_set_id FROM export_snapshots WHERE id = 901');
    assert.ok(snap, '快照 #901 应存在');
    assert.equal(Number(snap.unique_proposition_set_id), 4);
    assert.equal(Number(snap.unique_relation_set_id), 702);

    const [td] = await h.rows('SELECT doc_state, version, active_unique_prop_set_id, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'ADJUDICATED');
    assert.equal(Number(td.version), 10);
    assert.equal(Number(td.active_unique_prop_set_id), 4);
    assert.equal(Number(td.active_unique_rel_set_id), 702);

    const items = await h.rows('SELECT action, target_key FROM adjudication_items WHERE adjudication_id = 55 ORDER BY id');
    assert.deepEqual(items.map((i) => i.action), [...ids.P3.REVISION_ITEM_ACTIONS], '含 2 条 RESOLVE_RELABEL（+ ADOPT + REJECT）');

    const audits = await h.rows('SELECT event_type, action, result FROM audit_logs ORDER BY id');
    assert.deepEqual(
      audits.map((a) => `${a.event_type}/${a.action}/${a.result}`),
      [
        'RELATION_ADJUDICATION/relation.adjudication.revise-propositions/SUCCESS',
        'RELATION_ADJUDICATION/relation.adjudication.rejected/REJECTED',
        'RELATION_ADJUDICATION/relation.adjudication.draft/SUCCESS',
        'RELATION_ADJUDICATION/relation.adjudication.submit/SUCCESS',
      ],
      '修订终态审计 4 行（① SUCCESS / ② REJECTED / ③ SUCCESS / ④ SUCCESS）',
    );

    const idem = await h.rows('SELECT scope, scope_key, idem_key FROM idempotency_records');
    assert.deepEqual(
      idem.map((r) => `${r.scope}/${r.scope_key}/${r.idem_key}`),
      [`RELATION_ADJUDICATION/${ids.MAIN.TASK_DOCUMENT_ID}/${ids.P3.REVISION_IDEM_KEY}`],
    );

    const rels = await h.rows('SELECT id, status, dedup_key, active_dedup_key FROM relations WHERE id IN (301, 302, 303, 311, 312) ORDER BY id');
    const byId = new Map(rels.map((r) => [Number(r.id), r]));
    assert.equal(byId.get(311).status, 'REJECTED', '#311 已清零待重标（REJECTED）');
    assert.equal(byId.get(311).active_dedup_key, null);
    assert.equal(byId.get(302).dedup_key, 'A|p3|r1', '#302 未受影响，键不变');
    assert.equal(byId.get(312).status, 'ACTIVE', '#312 保持 ACTIVE');
    assert.equal(byId.get(312).dedup_key, 'A|p3|p4', '#312 键不变');
  } finally {
    await h.cleanup();
  }
});

/**
 * TC-UC12-13 ⑤（GAP-025 关闭依据 / backend 修复回归）：修订唯一命题集后，
 * **不带 `valueJson.relation` 的 ADOPT-only 条目**仍能解析出终态关系（按跨修订稳定的 `propCode` 回退映射）。
 *
 * 基线 B：① 修订唯一命题集（#102 边界 [5,10) → [5,15)）→ 新集 `#4`（`#3` SUPERSEDED）；
 *   ② PUT draft（`baseVersion` = 修订后草稿版本）以 `RESOLVE_RELABEL` 清零 #301/#303（PENDING_RELABEL → ACTIVE）；
 *   ③ POST submit（`ADOPT`-only，**不带 `valueJson.relation`**，K2）→ 200 `relationCount:3`、`docStatus:'ADJUDICATED'`；
 * 预期 DB：唯一关系集基线 = 新命题集 `#4`；`unique_relations` 3 条（S/A/J）；`unique_relation_endpoints` 7 行，
 *   `baseline_prop_set_id=#4`、`unique_proposition_id` 属 `#4` 的唯一命题、嵌套端点 1 行（child 属同一关系集）；
 *   doc v10 `ADJUDICATED`、任务 `ADJUDICATED`；审计 `RELATION_ADJUDICATION/SUCCESS` +1。
 */
test('TC-UC12-13 ⑤ 修订后 ADOPT-only（不带 valueJson.relation）→ 200 relationCount:3 ADJUDICATED；7 端点落新集 #4（baseline_prop_set_id=4、含嵌套）', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);

    /* ---------- ① 修订唯一命题集 ---------- */
    const revRes = await h.request({
      method: 'POST',
      path: REVISION_PATH,
      token,
      body: {
        changeReason: CHANGE_REASON,
        kind: 'UPDATE_BOUNDARY',
        payload: { uniquePropositionId: 102, changes: { end: 15 } },
      },
    });
    const rev = A.assertOkEnvelope(revRes);
    const newSetId = Number(rev.uniquePropositionSetId);
    assert.equal(newSetId, ids.P3.REVISION_SET_ID, '基线 B 上修订生成的新唯一命题集应为 #4');
    assert.equal(Number(rev.supersededSetId), 3);
    assert.equal(Number(rev.revisionNo), 2);

    const newProps = await h.rows(
      'SELECT id, prop_code FROM unique_propositions WHERE unique_proposition_set_id = ? ORDER BY sort_order',
      [newSetId],
    );
    assert.equal(newProps.length, 5, '新集 5 条唯一命题');
    const newPropIds = new Set(newProps.map((p) => Number(p.id)));
    assert.deepEqual(
      newProps.map((p) => p.prop_code),
      ['p1', 'p2', 'p3', 'p4', 'p5'],
      'propCode 跨修订稳定（回退映射依据）',
    );
    assert.equal(
      newProps.some((p) => Number(p.id) === 102),
      false,
      '新集命题 id 为新建（不复用旧集 #101–#105 的 id）',
    );

    const [draftAfterRev] = await h.rows('SELECT status, version FROM adjudications WHERE id = 55');
    assert.equal(draftAfterRev.status, 'DRAFT');
    const draftVersion = Number(draftAfterRev.version);
    const [tdAfterRev] = await h.rows('SELECT doc_state, version, active_unique_prop_set_id FROM task_documents WHERE id = 42');
    assert.equal(tdAfterRev.doc_state, 'RELATION_ADJUDICATING');
    assert.equal(Number(tdAfterRev.version), 9);
    assert.equal(Number(tdAfterRev.active_unique_prop_set_id), newSetId);

    /* ---------- ② PUT draft：RESOLVE_RELABEL 清零（#301/#303 → ACTIVE） ---------- */
    const auditDraft = await h.auditMaxId();
    const resolveItems = [
      { itemType: 'RELATION', targetKey: 'S|p1|p2', action: 'RESOLVE_RELABEL', reason: '修订后重标该条支持关系并清零待重标' },
      { itemType: 'RELATION', targetKey: 'J|p2|p4|p5', action: 'RESOLVE_RELABEL', reason: '修订后重标该条组合关系并清零待重标' },
    ];
    const draftRes = await h.request({
      method: 'PUT',
      path: DRAFT_PATH,
      token,
      body: {
        baseVersion: draftVersion,
        basedOnVersionIds: [31, 32],
        expectedDocVersion: 9,
        items: resolveItems,
        declareNoRelation: false,
      },
    });
    const draftVo = A.assertOkEnvelope(draftRes);
    assert.equal(draftVo.status, 'DRAFT');
    assert.equal(Number(draftVo.version), draftVersion + 1, 'PUT draft 后草稿版本 +1');
    assert.equal(Number(draftVo.savedItems), 2);
    const relsAfterDraft = await h.rows('SELECT id, status FROM relations WHERE id IN (301, 303) ORDER BY id');
    assert.deepEqual(
      relsAfterDraft.map((r) => `${r.id}:${r.status}`),
      ['301:ACTIVE', '303:ACTIVE'],
      'RESOLVE_RELABEL 清零：#301/#303 置回 ACTIVE',
    );
    const draftAudits = await h.expectAuditDelta(auditDraft, 1, '② RESOLVE_RELABEL 草稿审计');
    A.assertAuditRow(
      draftAudits[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:draft', httpStatus: 200 }),
    );

    /* ---------- ③ ADOPT-only 提交（不带 valueJson.relation）→ 200 relationCount:3 ---------- */
    const auditSubmit = await h.auditMaxId();
    const submitRes = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K2'),
      body: adj.relationSubmitBody({
        idempotencyKey: 'K2',
        baseVersion: Number(draftVo.version),
        expectedDocVersion: 9,
        items: adj.RELATION_ADOPT_ITEMS,
      }),
    });
    const vo = A.assertOkEnvelope(submitRes);
    A.assertRelationAdjudicationResultVO(vo, {
      relationCount: 3,
      docStatus: 'ADJUDICATED',
      replayed: false,
      docVersion: 10,
    });
    assert.equal(vo.declareNoRelation, false);

    /* ---------- 终态 DB：唯一关系集（基线新集）+ 3 关系 + 7 端点落新集 ---------- */
    const sets = await h.rows(
      'SELECT id, status, revision_no, unique_proposition_set_id, declare_no_relation FROM unique_relation_sets',
    );
    assert.equal(sets.length, 1, '唯一关系集 1 行');
    assert.equal(Number(sets[0].id), Number(vo.uniqueRelationSetId));
    assert.equal(sets[0].status, 'FORMED');
    assert.equal(Number(sets[0].unique_proposition_set_id), newSetId, '终态唯一关系集基线 = 新命题集 #4');
    assert.equal(Number(sets[0].declare_no_relation), 0);

    const rels = await h.rows(
      'SELECT id, rel_code, type_code, dedup_key FROM unique_relations WHERE unique_relation_set_id = ? ORDER BY rel_code',
      [Number(sets[0].id)],
    );
    assert.equal(rels.length, 3, '终态 3 条关系（ADOPT-only 候选回退解析成功）');
    assert.deepEqual(
      rels.map((r) => `${r.rel_code}:${r.type_code}:${r.dedup_key}`),
      ['r1:S:S|p1|p2', 'r2:A:A|p3|r1', 'r3:J:J|p2|p4|p5'],
      '终态关系与候选一致（含嵌套 r2=A(p3,r1)）',
    );
    const relIdByCode = new Map(rels.map((r) => [r.rel_code, Number(r.id)]));

    const eps = await h.rows(
      'SELECT unique_relation_id, ordinal, endpoint_type, baseline_prop_set_id, unique_proposition_id, child_unique_relation_id FROM unique_relation_endpoints ORDER BY unique_relation_id, ordinal',
    );
    assert.equal(eps.length, 7, '端点 7 行（S 2 + A 2 + J 3）');
    for (const ep of eps) {
      assert.equal(Number(ep.baseline_prop_set_id), newSetId, '端点 baseline_prop_set_id 应为新命题集 #4');
      if (ep.endpoint_type === 'UNIQUE_PROPOSITION') {
        assert.ok(
          newPropIds.has(Number(ep.unique_proposition_id)),
          `端点 unique_proposition_id 应属新集 #4 的唯一命题，实际 ${ep.unique_proposition_id}`,
        );
      } else {
        assert.equal(ep.endpoint_type, 'UNIQUE_RELATION');
      }
    }
    const nested = eps.filter((ep) => ep.child_unique_relation_id !== null);
    assert.equal(nested.length, 1, '嵌套端点恰 1 行');
    assert.equal(Number(nested[0].unique_relation_id), relIdByCode.get('r2'), '嵌套端点挂在 r2=A(p3,r1)');
    assert.equal(Number(nested[0].child_unique_relation_id), relIdByCode.get('r1'), 'child 指向同结果集的 r1');

    const [snap] = await h.rows('SELECT unique_proposition_set_id, unique_relation_set_id FROM export_snapshots');
    assert.equal(Number(snap.unique_proposition_set_id), newSetId, '快照应记录新命题集');
    assert.equal(Number(snap.unique_relation_set_id), Number(sets[0].id));

    const [td] = await h.rows('SELECT doc_state, version, active_unique_prop_set_id, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'ADJUDICATED');
    assert.equal(Number(td.version), 10);
    assert.equal(Number(td.active_unique_prop_set_id), newSetId);
    assert.equal(Number(td.active_unique_rel_set_id), Number(sets[0].id));
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'ADJUDICATED');
    assert.equal(await h.count('idempotency_records'), 1, '幂等 1 行（K2）');

    const audits = await h.expectAuditDelta(auditSubmit, 1, '③ 提交成功审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 200 }),
    );
    assert.equal(audits[0].action, 'relation.adjudication.submit');
    assert.equal(audits[0].result, 'SUCCESS');
    assert.equal(audits[0].trace_id, submitRes.body.traceId);
  } finally {
    await h.cleanup();
  }
});
