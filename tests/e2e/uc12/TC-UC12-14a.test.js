'use strict';

/**
 * tests/e2e/uc12/TC-UC12-14a.test.js —— TC-UC12-14a 迟到关系版本被拒（状态守卫）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-14a）；docs/specs/qa-verify.md §2.3 TC 表、§2.4、§2.5-C
 *      （**标注类 `relation-versions/submit` 除 401/403 外不写业务审计**，本路径无审计增量）、§2.5-E（幂等键）；
 *      docs/specs/backend-modules.md §3.2（关系裁定阶段迟到版本一律 409 CONFLICT_STATE_NOT_RELATION_ANNOTATING）。
 *
 * 场景（基线 A：doc_state='PENDING_RELATION_ADJUDICATION', version=7；无草稿）：
 *   ANNOTATOR #12 调 POST /tasks/88/documents/:documentId/relation-versions/submit（K10，declareNoRelation=false）。
 *   路径 documentId 以夹具映射 documents #1 为准（设计示例 `documents/500` 与夹具不一致，GAP-008）。
 * 预期：409（已注册码 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`；表 7-1 文案写 `CONFLICT_STATE_NOT_RELATION_ANNOTATING`
 *   但 60 码表未注册该码 → 以冻结码表为准，见 tests/GAPS.md GAP-018）；
 *   不新增 annotation_versions / relations / relation_endpoints；task_documents 状态与版本不变；
 *   idempotency_records 0 行；无业务审计新增（标注类）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

before(() => h.start());
after(() => h.stop());

test('TC-UC12-14a 迟到关系版本（PENDING_RELATION_ADJUDICATION）→ 409 CONFLICT_STATE_NOT_RELATION_ADJUDICATING，无业务写入/无审计', async () => {
  await h.setup('A');
  try {
    const token = await h.loginAs(ids.USERS.ANNOTATOR_B);
    const auditBase = await h.auditMaxId();

    const res = await h.request({
      method: 'POST',
      path: `/tasks/88/documents/${ids.MAIN.DOCUMENT_ID}/relation-versions/submit`,
      token,
      headers: { 'Idempotency-Key': 'K10' },
      body: {
        idempotencyKey: 'K10',
        expectedDocVersion: 7,
        relations: [
          {
            typeCode: 'S',
            endpoints: [
              { kind: 'PROPOSITION', ref: 'p1' },
              { kind: 'PROPOSITION', ref: 'p2' },
            ],
          },
        ],
        declareNoRelation: false,
      },
    });
    A.assertErrorEnvelope(res, { status: 409, bizCode: 'CONFLICT_STATE_NOT_RELATION_ADJUDICATING' });

    assert.equal(await h.count('annotation_versions'), 3, '不新增 annotation_versions');
    assert.equal(await h.count('relations'), 3, '不新增 relations');
    assert.equal(await h.count('relation_endpoints'), 7, '不新增 relation_endpoints');
    assert.equal(await h.count('idempotency_records'), 0, '失败整体回滚不写幂等记录');
    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'PENDING_RELATION_ADJUDICATION');
    assert.equal(Number(td.version), 7);
    const [task] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task.status, 'PENDING_RELATION_ADJUDICATION');

    // 标注类端点：除 401/403 外不写业务审计（qa spec §2.5-C）
    await h.expectAuditDelta(auditBase, 0, 'TC-UC12-14a 标注类无审计增量');
  } finally {
    await h.cleanup();
  }
});
