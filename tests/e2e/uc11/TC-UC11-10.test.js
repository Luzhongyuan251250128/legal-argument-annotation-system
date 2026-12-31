'use strict';

/**
 * tests/e2e/uc11/TC-UC11-10.test.js —— TC-UC11-10 命题裁定形成唯一命题集（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC11-10）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-D（`PropositionAdjudicationResultVO`
 *      **14 字段**：`{ok, taskId, taskDocumentId, adjudicationId, uniquePropositionSetId, revisionNo, propositionCount,
 *      mappingCount, mappingPendingCount, docStatus:'RELATION_ANNOTATING', taskStatus, docVersion, replayed,
 *      adjudicatedAt}`；无 `snapshotId/snapshotHash`）、§2.5-C（`PROPOSITION_ADJUDICATION/SUCCESS`，
 *      `proposition.adjudication.submit`）、§2.5-E（幂等 scope `PROPOSITION_ADJUDICATION`、scopeKey=taskDocumentId）。
 *
 * 前置（承接 UC-11 定版态，串行 HTTP 重建；基线 A 的 `documents #1` 为数据池文书）：
 *   ① 创建人 #8 `POST /tasks`（documentIds:[1]）→ `PUT …/members`（标注人 #11/#12、裁定人 #21）→ `POST /tasks/:id/submit`
 *      （E01 → PENDING_ANNOTATION）；
 *   ② 标注人 #11 PUT 命题草稿（[4,13) + [14,18)）→ POST finalize（E03：未全定版 → 仍 PROPOSITION_ANNOTATING）；
 *   ③ 标注人 #12 PUT 命题草稿（[4,13) + [19,25)）→ POST finalize（全员 FROZEN → `PENDING_PROPOSITION_ADJUDICATION`）；
 *   ④ 裁定人 #21 GET 命题工作台（`includeGranularityHint=true`）→ 200 `editable:true` + `granularityHint`；
 *   ⑤ PUT 命题裁定草稿（baseVersion:0 → E04 `PROPOSITION_ADJUDICATING`）：共同命题 ADOPT、#11 的第二条 ADOPT、
 *      #12 的第二条 REJECT（其个人命题映射为 `PENDING_REMAP`，不阻断）；
 *   ⑥ POST 命题裁定提交（baseVersion:1，K11）→ 200。
 *
 * 断言（表 7-1）：200 + 14 字段 VO；`unique_proposition_sets` FORM（revision_no 1，id 与 VO 回查相等）+
 *   `unique_propositions` + `proposition_mappings`（`PENDING_REMAP` 不阻断，`mappingPendingCount` 等于库内计数）；
 *   doc → `RELATION_ANNOTATING`、`active_unique_prop_set_id` = 新集 id、任务态投影 `RELATION_ANNOTATING`；
 *   审计 `PROPOSITION_ADJUDICATION/SUCCESS` +1（`proposition.adjudication.submit`）；幂等 1 行（scope `PROPOSITION_ADJUDICATION`）。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const DOC_ID = ids.MAIN.DOCUMENT_ID;

before(() => h.start());
after(() => h.stop());

/** 读取指定文书当前 task_documents.version（作为 expectedDocVersion）。 */
async function docVersion(taskDocumentId) {
  const [row] = await h.rows('SELECT version FROM task_documents WHERE id = ?', [taskDocumentId]);
  return Number(row.version);
}

test('TC-UC11-10 命题裁定形成唯一命题集：14 字段 VO + FORM 集/映射/指针/投影 + 幂等 + 审计 SUCCESS', async () => {
  await h.setup('A');
  try {
    /* ---------- ① 建任务 → 分配成员 → 提交（E01） ---------- */
    const creator = await h.loginAs(ids.USERS.CREATOR);
    const created = await h.request({
      method: 'POST',
      path: '/tasks',
      token: creator,
      body: { name: 'QA TC-UC11-10 命题裁定任务', documentIds: [DOC_ID] },
    });
    const task = A.assertOkEnvelope(created);
    const taskId = Number(task.id);
    assert.ok(taskId > 0 && task.status === 'DRAFT');

    const membersRes = await h.request({
      method: 'PUT',
      path: `/tasks/${taskId}/documents/${DOC_ID}/members`,
      token: creator,
      body: { annotatorIds: [ids.USERS.ANNOTATOR_A, ids.USERS.ANNOTATOR_B], adjudicatorId: ids.USERS.ADJUDICATOR },
    });
    const members = A.assertOkEnvelope(membersRes);
    const taskDocumentId = Number(members.taskDocumentId);
    assert.ok(taskDocumentId > 0);
    assert.equal(await h.count('task_document_members', 'task_document_id = ?', [taskDocumentId]), 3, '2 标注人 + 1 裁定人');

    const submitTask = await h.request({ method: 'POST', path: `/tasks/${taskId}/submit`, token: creator, body: {} });
    const submittedTask = A.assertOkEnvelope(submitTask);
    assert.equal(submittedTask.status, 'PENDING_ANNOTATION', 'E01 后任务应为 PENDING_ANNOTATION');

    const propBase = `/tasks/${taskId}/documents/${DOC_ID}/proposition-versions/current`;
    const finalizePath = `/tasks/${taskId}/documents/${DOC_ID}/proposition-versions/finalize`;
    const adjudicationBase = `/tasks/${taskId}/documents/${DOC_ID}/proposition-adjudication`;

    /* ---------- ② 标注人 #11：草稿 → 定版 ---------- */
    const tokenA = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const draftA = await h.request({
      method: 'PUT',
      path: propBase,
      token: tokenA,
      body: {
        baseVersion: 0,
        expectedDocVersion: await docVersion(taskDocumentId),
        propositions: [
          { start: 4, end: 13, text: ids.LEGACY_TEXT.SLICE_EXPECTED, primaryTypeId: 2, secondaryTypeId: 8 },
          { start: 14, end: 18, text: '判决如下', primaryTypeId: 2, secondaryTypeId: 8 },
        ],
      },
    });
    const versionA = A.assertOkEnvelope(draftA);
    const versionAId = Number(versionA.annotationVersionId);
    const finalizeA = await h.request({
      method: 'POST',
      path: finalizePath,
      token: tokenA,
      headers: adj.idemHeaders('K-F1'),
      body: { idempotencyKey: 'K-F1', baseVersion: 1, expectedDocVersion: await docVersion(taskDocumentId) },
    });
    const frozenA = A.assertOkEnvelope(finalizeA);
    assert.equal(frozenA.status, 'FROZEN', '#11 命题版本应定版为 FROZEN');
    const [tdMid] = await h.rows('SELECT doc_state FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(
      tdMid.doc_state,
      'PROPOSITION_ANNOTATING',
      '仅 1 名标注人定版 → 未达全员 FROZEN，文书仍 PROPOSITION_ANNOTATING',
    );

    /* ---------- ③ 标注人 #12：草稿 → 定版（全员 FROZEN → PENDING_PROPOSITION_ADJUDICATION） ---------- */
    const tokenB = await h.loginAs(ids.USERS.ANNOTATOR_B);
    const draftB = await h.request({
      method: 'PUT',
      path: propBase,
      token: tokenB,
      body: {
        baseVersion: 0,
        expectedDocVersion: await docVersion(taskDocumentId),
        propositions: [
          { start: 4, end: 13, text: ids.LEGACY_TEXT.SLICE_EXPECTED, primaryTypeId: 2, secondaryTypeId: 8 },
          { start: 19, end: 25, text: '被告于本判决', primaryTypeId: 2, secondaryTypeId: 8 },
        ],
      },
    });
    const versionB = A.assertOkEnvelope(draftB);
    const versionBId = Number(versionB.annotationVersionId);
    const finalizeB = await h.request({
      method: 'POST',
      path: finalizePath,
      token: tokenB,
      headers: adj.idemHeaders('K-F2'),
      body: { idempotencyKey: 'K-F2', baseVersion: 1, expectedDocVersion: await docVersion(taskDocumentId) },
    });
    A.assertOkEnvelope(finalizeB);

    const [tdPending] = await h.rows('SELECT doc_state, active_unique_prop_set_id FROM task_documents WHERE id = ?', [taskDocumentId]);
    assert.equal(tdPending.doc_state, 'PENDING_PROPOSITION_ADJUDICATION', '全员 FROZEN → 待命题裁定');
    assert.equal(tdPending.active_unique_prop_set_id, null, '定版态尚无唯一命题集');
    const [taskPending] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskPending.status, 'PENDING_PROPOSITION_ADJUDICATION', '任务态投影应为 PENDING_PROPOSITION_ADJUDICATION');

    /* ---------- ④ 裁定人工作台（含 granularityHint） ---------- */
    const adjudicator = await h.loginAs(ids.USERS.ADJUDICATOR);
    const wsRes = await h.request({
      method: 'GET',
      path: `${adjudicationBase}/workspace?includeGranularityHint=true`,
      token: adjudicator,
    });
    const ws = A.assertOkEnvelope(wsRes);
    assert.equal(ws.editable, true, 'PENDING_PROPOSITION_ADJUDICATION 下命题工作台应可编辑');
    assert.equal(ws.docState, 'PENDING_PROPOSITION_ADJUDICATION');
    assert.equal(ws.includeGranularityHint, true);
    assert.ok(ws.granularityHint && typeof ws.granularityHint === 'object', 'granularityHint 应为对象（结构化差异提示）');
    assert.equal(typeof ws.granularityHint.diffPercent, 'number', 'granularityHint.diffPercent 应为数字');
    assert.ok(Array.isArray(ws.granularityHint.pairs) && ws.granularityHint.pairs.length >= 1, 'granularityHint.pairs 应非空（2 个命题版本两两比较）');
    assert.equal(typeof ws.granularityHint.exceeded, 'boolean', 'granularityHint.exceeded 应为布尔（仅提示不阻断）');

    const keyCommon = adj.propositionTargetKey({ text: ids.LEGACY_TEXT.SLICE_EXPECTED, start: 4, end: 13 });
    const keyA2 = adj.propositionTargetKey({ text: '判决如下', start: 14, end: 18 });
    const keyB2 = adj.propositionTargetKey({ text: '被告于本判决', start: 19, end: 25 });
    assert.notEqual(keyA2, keyB2);

    /* ---------- ⑤ PUT 命题裁定草稿（baseVersion 0 → E04） ---------- */
    const auditDraft = await h.auditMaxId();
    const draftRes = await h.request({
      method: 'PUT',
      path: `${adjudicationBase}/draft`,
      token: adjudicator,
      body: {
        baseVersion: 0,
        basedOnVersionIds: [versionAId, versionBId],
        expectedDocVersion: await docVersion(taskDocumentId),
        items: [
          { itemType: 'PROPOSITION', targetKey: keyCommon, action: 'ADOPT', adoptedVersionId: versionAId, reason: '两名标注人一致，采纳共同命题' },
          { itemType: 'PROPOSITION', targetKey: keyA2, action: 'ADOPT', adoptedVersionId: versionAId, reason: '该段属于判决主文起点，予以采纳' },
          { itemType: 'PROPOSITION', targetKey: keyB2, action: 'REJECT', reason: '与已采纳命题边界重叠，本题不予采纳' },
        ],
      },
    });
    const draftVo = A.assertOkEnvelope(draftRes);
    assert.equal(draftVo.status, 'DRAFT');
    assert.equal(Number(draftVo.version), 1, '命题裁定草稿首存版本应为 1');
    assert.equal(draftVo.docStatus, 'PROPOSITION_ADJUDICATING', 'E04 后文书进入 PROPOSITION_ADJUDICATING');
    const draftAudits = await h.expectAuditDelta(auditDraft, 1, '⑤ 命题裁定草稿审计');
    A.assertAuditRow(
      draftAudits[0],
      A.expectedAuditOutcome({ endpointKey: 'proposition-adjudication:draft', httpStatus: 200 }),
    );

    /* ---------- ⑥ POST 命题裁定提交（baseVersion 1，K11） ---------- */
    const auditSubmit = await h.auditMaxId();
    const submitRes = await h.request({
      method: 'POST',
      path: `${adjudicationBase}/submit`,
      token: adjudicator,
      headers: adj.idemHeaders('K11'),
      body: {
        idempotencyKey: 'K11',
        baseVersion: 1,
        basedOnVersionIds: [versionAId, versionBId],
        expectedDocVersion: await docVersion(taskDocumentId),
        items: [
          { itemType: 'PROPOSITION', targetKey: keyCommon, action: 'ADOPT', adoptedVersionId: versionAId, reason: '两名标注人一致，采纳共同命题' },
          { itemType: 'PROPOSITION', targetKey: keyA2, action: 'ADOPT', adoptedVersionId: versionAId, reason: '该段属于判决主文起点，予以采纳' },
          { itemType: 'PROPOSITION', targetKey: keyB2, action: 'REJECT', reason: '与已采纳命题边界重叠，本题不予采纳' },
        ],
      },
    });
    const vo = A.assertOkEnvelope(submitRes);

    // ---------- VO：14 字段（无 snapshotId/snapshotHash） ----------
    A.assertPropositionAdjudicationResultVO(vo, {
      docStatus: 'RELATION_ANNOTATING',
      replayed: false,
    });
    assert.equal(vo.ok, true);
    assert.equal(Number(vo.taskId), taskId);
    assert.equal(Number(vo.taskDocumentId), taskDocumentId);
    assert.ok(Number(vo.adjudicationId) > 0, 'VO.adjudicationId 应为命题裁定草稿行 id');
    assert.equal(Number(vo.revisionNo), 1, '新建命题集 revision_no 应为 1（此前无 FORM 集）');
    assert.equal(Number(vo.propositionCount), 2, '终态唯一命题 2 条（共同命题 + #11 第二条；#12 第二条被拒）');
    assert.equal(vo.taskStatus, 'RELATION_ANNOTATING', '任务态投影应为 RELATION_ANNOTATING');

    // ---------- DB：唯一命题集 / 唯一命题 / 映射 ----------
    const sets = await h.rows(
      'SELECT id, status, revision_no, supersedes_set_id, task_document_id FROM unique_proposition_sets WHERE task_document_id = ?',
      [taskDocumentId],
    );
    assert.equal(sets.length, 1, '该文书唯一命题集 1 行（FORM）');
    assert.equal(sets[0].status, 'FORMED');
    assert.equal(Number(sets[0].revision_no), 1);
    assert.equal(sets[0].supersedes_set_id, null);
    const newSetId = Number(sets[0].id);
    assert.equal(Number(vo.uniquePropositionSetId), newSetId, 'VO.uniquePropositionSetId 应与库内新 FORM 集回查相等');

    const uniqueProps = await h.rows(
      'SELECT id, prop_code, start_index, end_index FROM unique_propositions WHERE unique_proposition_set_id = ? ORDER BY sort_order',
      [newSetId],
    );
    assert.equal(uniqueProps.length, 2);
    assert.equal(Number(vo.propositionCount), uniqueProps.length, 'VO.propositionCount 应等于库内唯一命题行数');

    const mappings = await h.rows(
      'SELECT unique_proposition_id, personal_proposition_id, map_status FROM proposition_mappings WHERE unique_proposition_set_id = ?',
      [newSetId],
    );
    assert.equal(Number(vo.mappingCount), mappings.length, 'VO.mappingCount 应等于库内映射行数');
    const pendingRemap = mappings.filter((m) => m.map_status === 'PENDING_REMAP');
    assert.equal(Number(vo.mappingPendingCount), pendingRemap.length, 'VO.mappingPendingCount 应等于库内 PENDING_REMAP 行数');
    assert.equal(pendingRemap.length, 1, '被 REJECT 的个人命题应映射为 PENDING_REMAP（不阻断）');
    assert.equal(pendingRemap[0].unique_proposition_id, null, 'PENDING_REMAP 的 unique_proposition_id 应为 NULL（chk_pm_status）');
    assert.equal(mappings.length, 4, '映射 4 行（2 版本 × 2 条个人命题）');

    // ---------- DB：文书/任务态与指针 ----------
    const [td] = await h.rows(
      'SELECT doc_state, version, active_unique_prop_set_id FROM task_documents WHERE id = ?',
      [taskDocumentId],
    );
    assert.equal(td.doc_state, 'RELATION_ANNOTATING', 'E07 后文书应进入 RELATION_ANNOTATING');
    assert.equal(Number(td.active_unique_prop_set_id), newSetId, 'active_unique_prop_set_id 应等于新命题集 id');
    assert.equal(Number(vo.docVersion), Number(td.version), 'VO.docVersion 应与库内 task_documents.version 一致');
    const [taskRow] = await h.rows('SELECT status FROM tasks WHERE id = ?', [taskId]);
    assert.equal(taskRow.status, 'RELATION_ANNOTATING', '任务态投影 RELATION_ANNOTATING');

    const [propAdj] = await h.rows(
      "SELECT status, version, unique_proposition_set_id, submitted_at FROM adjudications WHERE id = ? AND stage = 'PROPOSITION'",
      [Number(vo.adjudicationId)],
    );
    assert.equal(propAdj.status, 'SUBMITTED');
    assert.equal(Number(propAdj.unique_proposition_set_id), newSetId);
    assert.ok(propAdj.submitted_at, 'SUBMITTED 应写 submitted_at');

    // ---------- 幂等 ----------
    const idem = await h.rows('SELECT scope, scope_key, idem_key, request_hash FROM idempotency_records WHERE idem_key = ?', ['K11']);
    assert.equal(idem.length, 1, '幂等 1 行（scope PROPOSITION_ADJUDICATION）');
    assert.equal(idem[0].scope, 'PROPOSITION_ADJUDICATION');
    assert.equal(idem[0].scope_key, String(taskDocumentId), 'scopeKey 应为 taskDocumentId');
    assert.match(String(idem[0].request_hash), /^[0-9a-f]{64}$/);

    // ---------- 审计 ----------
    const audits = await h.expectAuditDelta(auditSubmit, 1, '⑥ 命题裁定提交审计');
    A.assertAuditRow(
      audits[0],
      A.expectedAuditOutcome({ endpointKey: 'proposition-adjudication:submit', httpStatus: 200 }),
    );
    assert.equal(audits[0].event_type, 'PROPOSITION_ADJUDICATION');
    assert.equal(audits[0].action, 'proposition.adjudication.submit');
    assert.equal(audits[0].result, 'SUCCESS');
    assert.equal(Number(audits[0].operator_id), ids.USERS.ADJUDICATOR);
    assert.equal(audits[0].trace_id, submitRes.body.traceId);
  } finally {
    await h.cleanup();
  }
});
