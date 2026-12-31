'use strict';

/**
 * tests/e2e/uc12/TC-UC12-14b.test.js —— TC-UC12-14b 乐观锁：baseVersion/expectedDocVersion 过期 → 409 CONFLICT_VERSION_STALE；
 * basedOnVersionIds 不符 → 409 CONFLICT_NEW_VERSION_ARRIVED（L3 HTTP + DB，三子例各自独立重建基线 B）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-14b）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B/C；
 *      docs/specs/backend-modules.md §3.4（乐观锁 baseVersion / expectedDocVersion / basedOnVersionIds）、
 *      §3.6（RELATION_ADJUDICATION 409 → DENIED）。
 *
 * 子例（基线 B：#55 DRAFT v1、td#42 v8、多版本 #31/#32 SUBMITTED）：
 *   A：另一标签页先 PUT draft（baseVersion 1 → #55.version=2），再用 baseVersion:1 提交 → 409 CONFLICT_VERSION_STALE
 *      （data{expected:1, current:2, field}）；
 *   B：expectedDocVersion:7（实际 8）提交 → 409 CONFLICT_VERSION_STALE（data{expected:7, current:8, field}）；
 *   C：basedOnVersionIds:[31]（实际 [31,32]）提交 → 409 CONFLICT_NEW_VERSION_ARRIVED。
 * 均：不产生业务写入（#55/td/唯一关系集/快照/幂等不变；草稿项保留）；审计 RELATION_ADJUDICATION（result DENIED）。
 *
 * 备注：① 子例 A 的「先 PUT draft」是 TC 明确的前置动作；
 *      ② qa spec §2.3 TC-14b 行写「同 14a：标注类无业务审计新增」，但本 TC 走的是 relation-adjudication
 *         （业务审计端点），与 §2.5-C BE-Q4 4.6 及设计表 7-1「audit DENIED」冲突 → 本文件按 BE-Q4 断言，
 *         已记 tests/GAPS.md GAP-016；
 *      ③ P3 夹具 c_tc_uc12_* 未交付（GAP-014）：子例 A 的草稿保存用 PUT draft 直接产生（不依赖夹具预制草稿项）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const DRAFT_PATH = '/tasks/88/documents/1/relation-adjudication/draft';
const SUBMIT_PATH = '/tasks/88/documents/1/relation-adjudication/submit';

const ITEMS = [
  { itemType: 'RELATION', targetKey: 'S|p1|p2', action: 'ADOPT', adoptedVersionId: 31, reason: '核对一致，采纳版本31' },
  { itemType: 'RELATION', targetKey: 'A|p3|r1', action: 'ADOPT', adoptedVersionId: 31, reason: '核对一致，采纳版本31' },
  { itemType: 'RELATION', targetKey: 'J|p2|p4|p5', action: 'ADOPT', adoptedVersionId: 31, reason: '核对一致，采纳版本31' },
];

function submitBody(overrides) {
  return {
    idempotencyKey: 'K1',
    baseVersion: 1,
    basedOnVersionIds: [31, 32],
    expectedDocVersion: 8,
    items: ITEMS,
    declareNoRelation: false,
    ...(overrides || {}),
  };
}

async function assertNoBusinessWrites(expectedAdjudicationVersion) {
  const [adj] = await h.rows('SELECT status, version, unique_relation_set_id FROM adjudications WHERE id = 55');
  assert.equal(adj.status, 'DRAFT');
  assert.equal(Number(adj.version), expectedAdjudicationVersion, '#55.version 应保持');
  assert.equal(adj.unique_relation_set_id, null);
  const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
  assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
  assert.equal(Number(td.version), 8);
  assert.equal(await h.count('unique_relation_sets'), 0, '不得新增唯一关系集');
  assert.equal(await h.count('export_snapshots'), 0, '不得新增快照');
  assert.equal(await h.count('idempotency_records'), 0, '失败不写幂等记录');
  const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
  assert.equal(task.status, 'PENDING_RELATION_ADJUDICATION');
}

before(() => h.start());
after(() => h.stop());

test('TC-UC12-14b/A baseVersion 过期（先 PUT draft 使 #55.version=2，再以 baseVersion:1 提交）→ 409 CONFLICT_VERSION_STALE', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);

    const auditDraft = await h.auditMaxId();
    const draftRes = await h.request({
      method: 'PUT',
      path: DRAFT_PATH,
      token,
      body: { baseVersion: 1, basedOnVersionIds: [31, 32], expectedDocVersion: 8, items: ITEMS, declareNoRelation: false },
    });
    const draft = A.assertOkEnvelope(draftRes);
    assert.equal(draft.status, 'DRAFT');
    assert.equal(Number(draft.version), 2, 'PUT draft 后草稿版本应为 2');
    const draftAudits = await h.expectAuditDelta(auditDraft, 1, 'draft 保存审计');
    A.assertAuditRow(draftAudits[0], A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:draft', httpStatus: 200 }));
    const itemsAfterDraft = await h.count('adjudication_items');

    const auditSubmit = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: { 'Idempotency-Key': 'K1' },
      body: submitBody({ baseVersion: 1 }),
    });
    const data = A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_VERSION_STALE' });
    assert.equal(Number(data.expected), 1, 'data.expected 应为客户端 baseVersion 1');
    assert.equal(Number(data.current), 2, 'data.current 应为草稿当前版本 2');
    assert.equal(typeof data.field, 'string', 'data.field 应为字段名字符串');

    await assertNoBusinessWrites(2);
    assert.equal(await h.count('adjudication_items'), itemsAfterDraft, '草稿项应保留（不被失败提交覆盖/清空）');
    const submitAudits = await h.expectAuditDelta(auditSubmit, 1, 'baseVersion 过期 409 审计');
    A.assertAuditRow(
      submitAudits[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 409, bizCode: 'CONFLICT_VERSION_STALE' }),
    );
  } finally {
    await h.cleanup();
  }
});

test('TC-UC12-14b/B expectedDocVersion 过期（7 vs 8）→ 409 CONFLICT_VERSION_STALE（data{expected:7,current:8,field}）', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: { 'Idempotency-Key': 'K1' },
      body: submitBody({ baseVersion: 1, expectedDocVersion: 7 }),
    });
    const data = A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_VERSION_STALE' });
    assert.equal(Number(data.expected), 7, 'data.expected 应为客户端 expectedDocVersion 7');
    assert.equal(Number(data.current), 8, 'data.current 应为 task_documents.version 8');
    assert.equal(typeof data.field, 'string', 'data.field 应为字段名字符串');

    await assertNoBusinessWrites(1);
    const audits = await h.expectAuditDelta(auditBase, 1, 'expectedDocVersion 过期 409 审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 409, bizCode: 'CONFLICT_VERSION_STALE' }),
    );
  } finally {
    await h.cleanup();
  }
});

test('TC-UC12-14b/C basedOnVersionIds 不符（[31] vs 实际 [31,32]）→ 409 CONFLICT_NEW_VERSION_ARRIVED', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: { 'Idempotency-Key': 'K1' },
      body: submitBody({ baseVersion: 1, expectedDocVersion: 8, basedOnVersionIds: [31] }),
    });
    A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_NEW_VERSION_ARRIVED' });

    await assertNoBusinessWrites(1);
    const audits = await h.expectAuditDelta(auditBase, 1, 'basedOnVersionIds 不符 409 审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 409, bizCode: 'CONFLICT_NEW_VERSION_ARRIVED' }),
    );
  } finally {
    await h.cleanup();
  }
});
