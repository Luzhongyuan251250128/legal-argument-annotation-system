'use strict';

/**
 * tests/e2e/uc12/TC-UC12-15.test.js —— TC-UC12-15 已裁定后只读 / 同 key 重放（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-15）；docs/specs/qa-verify.md §2.3 TC 表、§2.4.4（TC-15 承接 TC-UC12-03 终态，
 *      以显式串行 HTTP 前置重建）、§2.5-A/C/D/E；docs/specs/backend-modules.md §3.4、§3.6（workspace 只读不写审计）。
 *
 * 前置（承接 TC-UC12-03 终态；P3 夹具 c_tc_uc12_* 未交付 → 以串行 HTTP 重建，GAP-014）：
 *   基线 B（#55 DRAFT v1、td#42 v8、#31/#32 SUBMITTED、#55 草稿布局）→ 裁定人 #21 POST …/relation-adjudication/submit
 *   （K1，baseVersion:1，basedOnVersionIds:[31,32]，items：三候选关系 ADOPT 到 #31 版本）。
 *   终态：doc_state='ADJUDICATED'、td.version=9、unique_relation_sets 1 行、export_snapshots 1 行、idempotency 1 行。
 *   ⚠ 基线 B 未强制 unique_relation_sets/export_snapshots 的自增起点，故结果集/快照 id 以首次提交返回值为准
 *     （表 7-1 的 #701/#901 依赖 P3 夹具 c_tc_uc12_*，见 GAP-014）；断言语义不降低。
 *
 * 步骤（表 7-1）：
 *   ① GET …/relation-adjudication/workspace（operator #21）→ 200 editable:false、snapshotId=首次快照；
 *      只读：无业务写入、不写审计、不写幂等；
 *   ② POST …/submit（新 key K2）→ 409 CONFLICT_STATE_DOCUMENT_LOCKED；无写入、审计 DENIED；
 *   ③ POST …/submit（原 key K1 同 payload）→ 200 replayed:true；无新增业务行/幂等/审计。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const WORKSPACE_PATH = '/tasks/88/documents/1/relation-adjudication/workspace';
const SUBMIT_PATH = '/tasks/88/documents/1/relation-adjudication/submit';

// 终态关系载荷（AdjudicationItemInput.valueJson 可选对象，表 6-4b）：3 条关系 S(p1,p2)、A(p3,r1)、J(p2,p4,p5)。
// 注：ADOPT/AUTO_PASS 不带 valueJson.relation 的候选解析已由 backend 支持（GAP-023 CLOSED）；本 TC 聚焦
// 「已裁定后只读/重放」判据，条目沿用显式 valueJson 形式（表 7-1 的 ADOPT-only 写法由 integration E12 用例覆盖）。
const ITEMS = [
  {
    itemType: 'RELATION',
    targetKey: 'S|p1|p2',
    action: 'ADOPT',
    adoptedVersionId: 31,
    reason: '核对一致，采纳版本31',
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
    reason: '核对一致，采纳版本31',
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
    reason: '核对一致，采纳版本31',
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

function submitBody(key) {
  return {
    idempotencyKey: key,
    baseVersion: 1,
    basedOnVersionIds: [31, 32],
    expectedDocVersion: 8,
    items: ITEMS,
    declareNoRelation: false,
  };
}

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

test('TC-UC12-15 已裁定后：workspace 只读(editable:false) / 新 key 409 DOCUMENT_LOCKED / 原 key 重放 replayed:true', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);

    // 前置：承接 TC-UC12-03 终态（串行 HTTP 重建）
    const first = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: { 'Idempotency-Key': 'K1' },
      body: submitBody('K1'),
    });
    const vo1 = A.assertOkEnvelope(first);
    assert.equal(vo1.replayed, false, '首次提交 replayed:false');
    assert.equal(vo1.docStatus, 'ADJUDICATED');
    assert.equal(Number(vo1.relationCount), 3);
    assert.equal(Number(vo1.docVersion), 9, '终态 task_documents.version 应为 9（v8+1）');
    A.assertRelationAdjudicationResultVO(vo1, { relationCount: 3, docStatus: 'ADJUDICATED', replayed: false, docVersion: 9 });
    const snapshotId = Number(vo1.snapshotId);
    const uniqueRelationSetId = Number(vo1.uniqueRelationSetId);
    assert.ok(snapshotId > 0 && uniqueRelationSetId > 0, '结果集/快照 id 应为正整数');

    const countsAfterSubmit = await resultCounts();
    assert.equal(countsAfterSubmit.sets, 1, '唯一关系集 1 行');
    assert.equal(countsAfterSubmit.snapshots, 1, '快照 1 行');
    assert.equal(countsAfterSubmit.idempotency, 1, '幂等 1 行');
    const [td] = await h.rows('SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'ADJUDICATED');
    assert.equal(Number(td.version), 9);
    assert.equal(Number(td.active_unique_rel_set_id), uniqueRelationSetId, 'td.active_unique_rel_set_id 应指向结果集');
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'ADJUDICATED');

    // ① GET workspace：200 editable:false、snapshotId=快照；只读无写入/无审计/无幂等
    const audit1 = await h.auditMaxId();
    const ws = await h.request({ method: 'GET', path: WORKSPACE_PATH, token });
    const wsData = A.assertOkEnvelope(ws);
    assert.equal(wsData.editable, false, '已裁定 workspace editable 应为 false');
    assert.equal(Number(wsData.snapshotId), snapshotId, 'workspace.snapshotId 应等于首次快照 id');
    await h.expectAuditDelta(audit1, 0, '已裁定 workspace 只读不写审计');
    assert.deepEqual(await resultCounts(), countsAfterSubmit, 'workspace 只读不得新增任何业务行');

    // ② POST submit（新 key K2）→ 409 CONFLICT_STATE_DOCUMENT_LOCKED；无写入、审计 DENIED
    const audit2 = await h.auditMaxId();
    const blocked = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: { 'Idempotency-Key': 'K2' },
      body: submitBody('K2'),
    });
    A.assertErrorEnvelope(blocked, { status: 409, bizCode: 'CONFLICT_STATE_DOCUMENT_LOCKED' });
    assert.deepEqual(await resultCounts(), countsAfterSubmit, '409 不得新增任何业务行');
    const audits2 = await h.expectAuditDelta(audit2, 1, '已裁定后新 key 409 审计');
    A.assertAuditRow(audits2[0], {
      eventType: 'RELATION_ADJUDICATION',
      action: 'relation.adjudication.rejected',
      result: 'DENIED',
    });

    // ③ 原 key K1 同 payload 重放 → 200 replayed:true；无新增行、不新增审计
    const audit3 = await h.auditMaxId();
    const replay = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: { 'Idempotency-Key': 'K1' },
      body: submitBody('K1'),
    });
    const vo2 = A.assertOkEnvelope(replay);
    assert.equal(vo2.replayed, true, '同 key 同 payload 重放应 replayed:true');
    for (const key of Object.keys(vo1)) {
      if (key === 'replayed') continue;
      assert.deepEqual(vo2[key], vo1[key], `重放 data.${key} 应与首次逐字段一致`);
    }
    await h.expectAuditDelta(audit3, 0, '幂等重放不新增审计');
    assert.deepEqual(await resultCounts(), countsAfterSubmit, '重放不得新增任何业务行');
  } finally {
    await h.cleanup();
  }
});
