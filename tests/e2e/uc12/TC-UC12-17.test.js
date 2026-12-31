'use strict';

/**
 * tests/e2e/uc12/TC-UC12-17.test.js —— TC-UC12-17 条目/关系结构/动作参数化子例 a–g（L3 HTTP + DB，各自独立基线）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC12-17 参数化 a–g）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-B
 *      （条目类 422 `data={issues}`；关系结构类 422 `data=ValidationReport{ok:false, issues, warnings,
 *      normalizedRelations}`；顶层 `bizCode = issues[0].bizCode`）、§2.5-C（422 → FAILED）、§2.5-B（TC-17g
 *      `{bizCode:'VALIDATION_ACTION_NOT_ALLOWED', itemKey, targetKey, field:'action', action:'RESOLVE_RELABEL'}`
 *      —— 与 TC-16 不同，**无 `reason` 固定键**）。
 *
 * 子例（独立幂等 key / 独立基线重建；每例：无结果集/快照/幂等行、doc/草稿不变、审计 `RELATION_ADJUDICATION/FAILED` +1）：
 *   a `typeCode:'X'`                        → `VALIDATION_RELATION_TYPE_NOT_ALLOWED`（ValidationReport）
 *   b `S` 三元端点                          → `VALIDATION_ARITY_INVALID`
 *   c 关系以自身 relCode 为嵌套端点（自引用） → `VALIDATION_NESTING_INCONSISTENT`
 *   d 命题端点 'p9' 不在命题集合内            → `VALIDATION_ENDPOINT_INVALID`
 *   e 两条条目解析出同一关系键                → `VALIDATION_DUPLICATE_RELATION_KEY`
 *   f `targetKey` 不在候选集                  → `VALIDATION_TARGET_UNKNOWN`（issues[0].field='targetKey'）
 *   g 命题裁定阶段提交 `action:'RESOLVE_RELABEL'`（关系阶段动作）→ `VALIDATION_ACTION_NOT_ALLOWED`
 *      （`field:'action'`、`action:'RESOLVE_RELABEL'`、无 `reason` 键）
 *
 * 备注：
 *   1) 子例 g 的 `issues[0]` 形状只在命题裁定阶段成立（关系阶段 `RESOLVE_RELABEL` 为合法动作，见
 *      `server/modules/adjudication/service/index.js` RELATION_ITEM_ACTIONS），故 g 以「基线 A + TC 专有参数化 SQL
 *      置定版态（PENDING_PROPOSITION_ADJUDICATION）→ PUT 命题草稿（E04）→ POST 命题提交」执行。
 *   2) 子例 e 的两条条目 `targetKey` 均为候选键（'S|p1|p2' / 'A|p3|r1'），但 `valueJson.relation` 均给出
 *      `S(p1,p2)` → 终态关系键重复。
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
  propositionDraft: PROP_DRAFT_PATH,
  propositionSubmit: PROP_SUBMIT_PATH,
} = adj.MAIN_PATHS;

const OK_REASON = '核对一致，采纳版本31';

/** 生成单条 ADOPT 条目（带 valueJson.relation）。 */
function itemWithRelation(relation, overrides) {
  return {
    itemType: 'RELATION',
    targetKey: 'S|p1|p2',
    action: 'ADOPT',
    reason: OK_REASON,
    valueJson: { relation },
    ...(overrides || {}),
  };
}

before(() => h.start());
after(() => h.stop());

/** 公共断言：422 回滚 + 无业务写入 + 审计 FAILED +1。 */
async function assertRollbackAndAudit(res, bizCode, auditBase) {
  const data = A.assertErrorEnvelope(res, { status: 422, bizCode });
  assert.ok(Array.isArray(data.issues) && data.issues.length >= 1, 'data.issues 应为非空数组');
  assert.equal(data.issues[0].bizCode, bizCode, '顶层 bizCode 应等于 issues[0].bizCode');

  assert.equal(await h.count('unique_relation_sets'), 0, '不得残留唯一关系集');
  assert.equal(await h.count('unique_relations'), 0, '不得残留唯一关系');
  assert.equal(await h.count('unique_relation_endpoints'), 0, '不得残留端点');
  assert.equal(await h.count('export_snapshots'), 0, '不得残留快照');
  assert.equal(await h.count('idempotency_records'), 0, '失败不写幂等记录');

  const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
  assert.equal(td.doc_state, 'RELATION_ADJUDICATING');
  assert.equal(Number(td.version), 8);
  const [adjRow] = await h.rows('SELECT status, version, unique_relation_set_id FROM adjudications WHERE id = 55');
  assert.equal(adjRow.status, 'DRAFT');
  assert.equal(Number(adjRow.version), 1);
  assert.equal(adjRow.unique_relation_set_id, null);

  const audits = await h.expectAuditDelta(auditBase, 1, `${bizCode} 审计`);
  A.assertAuditRow(
    audits[0],
    A.expectedAuditOutcome({ endpointKey: 'relation-adjudication:submit', httpStatus: 422, bizCode }),
  );
  assert.equal(audits[0].event_type, 'RELATION_ADJUDICATION');
  assert.equal(audits[0].result, 'FAILED');
  assert.equal(audits[0].trace_id, res.body.traceId);
  return data;
}

test('TC-UC12-17/a 关系类型码非法（X）→ 422 VALIDATION_RELATION_TYPE_NOT_ALLOWED（ValidationReport，回滚）', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K17A'),
      body: adj.relationSubmitBody({
        idempotencyKey: 'K17A',
        items: [
          itemWithRelation({
            typeCode: 'X',
            endpoints: [
              { kind: 'PROPOSITION', ref: 'p1' },
              { kind: 'PROPOSITION', ref: 'p2' },
            ],
          }),
        ],
      }),
    });
    const data = await assertRollbackAndAudit(res, 'VALIDATION_RELATION_TYPE_NOT_ALLOWED', auditBase);
    assert.equal(data.ok, false, 'data 应为 ValidationReport{ok:false}');
    assert.ok(Array.isArray(data.normalizedRelations), 'ValidationReport 应含 normalizedRelations');
    assert.ok(Array.isArray(data.warnings), 'ValidationReport 应含 warnings');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC12-17/b S 关系给 3 个端点 → 422 VALIDATION_ARITY_INVALID（回滚）', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K17B'),
      body: adj.relationSubmitBody({
        idempotencyKey: 'K17B',
        items: [
          itemWithRelation({
            typeCode: 'S',
            endpoints: [
              { kind: 'PROPOSITION', ref: 'p1' },
              { kind: 'PROPOSITION', ref: 'p2' },
              { kind: 'PROPOSITION', ref: 'p3' },
            ],
          }),
        ],
      }),
    });
    await assertRollbackAndAudit(res, 'VALIDATION_ARITY_INVALID', auditBase);
  } finally {
    await h.cleanup();
  }
});

test('TC-UC12-17/c 关系以自身 relCode 为嵌套端点（自引用）→ 422 VALIDATION_NESTING_INCONSISTENT（回滚）', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K17C'),
      body: adj.relationSubmitBody({
        idempotencyKey: 'K17C',
        items: [
          itemWithRelation({
            typeCode: 'S',
            endpoints: [
              { kind: 'PROPOSITION', ref: 'p1' },
              { kind: 'RELATION', ref: 'r1' },
            ],
          }),
        ],
      }),
    });
    await assertRollbackAndAudit(res, 'VALIDATION_NESTING_INCONSISTENT', auditBase);
  } finally {
    await h.cleanup();
  }
});

test('TC-UC12-17/d 命题端点不在命题集合内（p9）→ 422 VALIDATION_ENDPOINT_INVALID（回滚）', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K17D'),
      body: adj.relationSubmitBody({
        idempotencyKey: 'K17D',
        items: [
          itemWithRelation({
            typeCode: 'S',
            endpoints: [
              { kind: 'PROPOSITION', ref: 'p1' },
              { kind: 'PROPOSITION', ref: 'p9' },
            ],
          }),
        ],
      }),
    });
    await assertRollbackAndAudit(res, 'VALIDATION_ENDPOINT_INVALID', auditBase);
  } finally {
    await h.cleanup();
  }
});

test('TC-UC12-17/e 两条条目解析出同一关系键 → 422 VALIDATION_DUPLICATE_RELATION_KEY（回滚）', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const sameRelation = {
      typeCode: 'S',
      endpoints: [
        { kind: 'PROPOSITION', ref: 'p1' },
        { kind: 'PROPOSITION', ref: 'p2' },
      ],
    };
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K17E'),
      body: adj.relationSubmitBody({
        idempotencyKey: 'K17E',
        items: [
          itemWithRelation(sameRelation, { targetKey: 'S|p1|p2' }),
          itemWithRelation(sameRelation, { targetKey: 'A|p3|r1' }),
        ],
      }),
    });
    await assertRollbackAndAudit(res, 'VALIDATION_DUPLICATE_RELATION_KEY', auditBase);
  } finally {
    await h.cleanup();
  }
});

test('TC-UC12-17/f targetKey 不在候选集 → 422 VALIDATION_TARGET_UNKNOWN（issues[0].field=targetKey，回滚）', async () => {
  await h.setup('B');
  try {
    const token = await h.loginAs(ids.USERS.ADJUDICATOR);
    const auditBase = await h.auditMaxId();
    const res = await h.request({
      method: 'POST',
      path: SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K17F'),
      body: adj.relationSubmitBody({
        idempotencyKey: 'K17F',
        items: [{ itemType: 'RELATION', targetKey: 'Z|p9|p9', action: 'ADOPT', reason: OK_REASON }],
      }),
    });
    const data = await assertRollbackAndAudit(res, 'VALIDATION_TARGET_UNKNOWN', auditBase);
    A.assertValidationIssue(data.issues[0], {
      bizCode: 'VALIDATION_TARGET_UNKNOWN',
      itemKey: 'Z|p9|p9',
      targetKey: 'Z|p9|p9',
      field: 'targetKey',
    });
  } finally {
    await h.cleanup();
  }
});

test('TC-UC12-17/g 命题裁定阶段提交关系阶段动作 RESOLVE_RELABEL → 422 VALIDATION_ACTION_NOT_ALLOWED（field:action，无 reason 固定键）', async () => {
  await h.setup('A');
  try {
    // TC 专有参数化 SQL：把基线 A 置为「UC-11 定版态」（PENDING_PROPOSITION_ADJUDICATION）
    await h.applySql(
      'UPDATE task_documents SET doc_state = \'PENDING_PROPOSITION_ADJUDICATION\', active_unique_prop_set_id = NULL, version = 6 WHERE id = 42;' +
        "UPDATE tasks SET status = 'PENDING_PROPOSITION_ADJUDICATION' WHERE id = 88;",
    );
    // 基线 A 的 #30 命题版本（FROZEN）+ 命题 #1001 [4,13) → 唯一候选键
    const key = adj.propositionTargetKey({ text: '被告应当支付欠款', start: 4, end: 13 });

    const token = await h.loginAs(ids.USERS.ADJUDICATOR);

    // E04：PUT 命题裁定草稿（baseVersion 0）→ 200（doc 进入 PROPOSITION_ADJUDICATING）
    const auditDraft = await h.auditMaxId();
    const draftRes = await h.request({
      method: 'PUT',
      path: PROP_DRAFT_PATH,
      token,
      body: {
        baseVersion: 0,
        basedOnVersionIds: [30],
        expectedDocVersion: 6,
        items: [{ itemType: 'PROPOSITION', targetKey: key, action: 'ADOPT', adoptedVersionId: 30, reason: '核对一致，采纳该命题' }],
      },
    });
    const draft = A.assertOkEnvelope(draftRes);
    assert.equal(draft.status, 'DRAFT');
    assert.equal(Number(draft.version), 1, '命题裁定草稿首存版本应为 1');
    assert.equal(draft.docStatus, 'PROPOSITION_ADJUDICATING', 'E04 后文书态应进入 PROPOSITION_ADJUDICATING');
    const draftAudits = await h.expectAuditDelta(auditDraft, 1, '命题裁定草稿审计');
    A.assertAuditRow(
      draftAudits[0],
      A.expectedAuditOutcome({ endpointKey: 'proposition-adjudication:draft', httpStatus: 200 }),
    );

    // 非法动作：关系阶段的 RESOLVE_RELABEL 不能用于命题条目
    const auditSubmit = await h.auditMaxId();
    const submitRes = await h.request({
      method: 'POST',
      path: PROP_SUBMIT_PATH,
      token,
      headers: adj.idemHeaders('K17G'),
      body: {
        idempotencyKey: 'K17G',
        baseVersion: 1,
        basedOnVersionIds: [30],
        expectedDocVersion: 7,
        items: [{ itemType: 'PROPOSITION', targetKey: key, action: 'RESOLVE_RELABEL', reason: '尝试使用关系阶段动作' }],
      },
    });
    const data = A.assertErrorEnvelope(submitRes, { status: 422, bizCode: 'VALIDATION_ACTION_NOT_ALLOWED' });
    assert.ok(Array.isArray(data.issues) && data.issues.length >= 1, 'data.issues 应为非空数组');
    const issue = data.issues[0];
    A.assertValidationIssue(issue, {
      bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
      itemKey: key,
      targetKey: key,
      field: 'action',
      action: 'RESOLVE_RELABEL',
    });
    assert.equal(
      Object.prototype.hasOwnProperty.call(issue, 'reason'),
      false,
      'TC-17g 的 issues[0] 不应含 TC-16 的 reason 固定键',
    );

    // 回滚：无唯一命题集新增、无幂等记录、doc/草稿不变
    assert.equal(
      await h.count('unique_proposition_sets', 'task_document_id = 42 AND revision_no > 1'),
      0,
      '不得新增唯一命题集（旧 #3 仍为唯一 FORM 集）',
    );
    assert.equal(await h.count('unique_proposition_sets'), 1, '唯一命题集仍仅 #3');
    assert.equal(await h.count('idempotency_records'), 0, '失败不写幂等记录');
    const [td] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td.doc_state, 'PROPOSITION_ADJUDICATING', '失败后文书仍停在 PROPOSITION_ADJUDICATING（草稿态）');
    assert.equal(Number(td.version), 7);
    const [adjRow] = await h.rows(
      "SELECT id, stage, status, version FROM adjudications WHERE task_document_id = 42 AND stage = 'PROPOSITION'",
    );
    assert.ok(adjRow, '命题裁定草稿行应存在（E04 新建，id ≠ #55）');
    assert.equal(adjRow.stage, 'PROPOSITION');
    assert.equal(adjRow.status, 'DRAFT');
    assert.equal(Number(adjRow.version), 1);

    const audits = await h.expectAuditDelta(auditSubmit, 1, 'TC-17g 422 审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({
        endpointKey: 'proposition-adjudication:submit',
        httpStatus: 422,
        bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
      }),
    );
    assert.equal(audits[0].event_type, 'PROPOSITION_ADJUDICATION');
    assert.equal(audits[0].result, 'FAILED');
    assert.equal(audits[0].trace_id, submitRes.body.traceId);
  } finally {
    await h.cleanup();
  }
});
