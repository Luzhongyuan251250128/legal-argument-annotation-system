'use strict';

/**
 * tests/e2e/uc14/TC-UC14-12.test.js —— TC-UC14-12 任务级导出 / 重复导出 / 受控下载 / 权限 / 审计（L3 HTTP + DB）
 *
 * 依据：设计文档 v1.1 表 7-1（TC-UC14-12）；docs/specs/qa-verify.md §2.3 TC 表、§2.5-A/B/C/D（统一信封、
 *      403 `FORBIDDEN_CANNOT_EXPORT`、审计映射、`ExportResultVO{exportId, snapshotIds, replayed, downloadUrl}`）、
 *      §2.5-E（幂等 scope `EXPORT`、scopeKey=String(taskId)）；docs/specs/backend-modules.md §3.3（导出只读快照）。
 *
 * 前置（承接 TC-UC12-03 终态，任务 #88）：`c_tc_uc12_final.sql` 自包含夹具（td#42 `ADJUDICATED` v9、快照 #901、
 *   任务 #88 `ADJUDICATED`、唯一关系集 #701）。
 * 步骤：
 *   ① 导出人 #8（`can_export=1`）POST /tasks/88/exports（K14，format JSON）→ 200
 *      `ExportResultVO{exportId, snapshotIds:[901], replayed:false, downloadUrl}`；
 *      DB：`exports` 行含 `guideline_version_id=#1` + `guideline_version='v1.2'` 文本快照 + `manifest_json.snapshot_ids=[901]`；
 *      快照**不新增**（仍 1 行）；doc/task → `EXPORTED`；审计 `EXPORT/SUCCESS`（`export.create`）+1；
 *   ② 再次导出（新 key K15，同 payload）→ 200 `replayed:true`（全部文书已 EXPORTED → 复用快照、`exports` **新增** 1 行）；
 *      审计 `EXPORT/SUCCESS` +1；快照仍 1 行；
 *   ③ GET /exports/:exportId/download（导出人 #8）→ 200（文件流）＋ 审计 `RESULT_VIEW/SUCCESS`（`export.download`）+1；
 *   ④ 无导出资格账号（标注人 #11，`can_export=0`、roles 不含 creator）下载 → 403 `FORBIDDEN_CANNOT_EXPORT` +
 *      审计 `ACCESS_DENIED/DENIED` +1（不写 RESULT_VIEW）；
 *   ⑤ GET /tasks/88/documents/1/result（文书成员 #11）→ 200 + 审计 `RESULT_VIEW/SUCCESS`（`result.view`）+1。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const adj = require('../../helpers/adjudication');

const h = createCaseHarness();
const A = h.A;
const ids = h.ids;

const EXPORT_PATH = '/tasks/88/exports';
const RESULT_PATH = '/tasks/88/documents/1/result';

const EXPORT_BODY = { idempotencyKey: 'K14', format: 'JSON' };

before(() => h.start());
after(() => h.stop());

test('TC-UC14-12 任务级导出 → 重复导出 replayed:true（新增 exports 行）→ 受控下载 + RESULT_VIEW 审计 → 无导出资格 403', async () => {
  await h.setupVariant(ids.P3_VARIANTS.FINAL);
  try {
    const creator = await h.loginAs(ids.USERS.CREATOR);

    // ---------- 前置确认：任务 #88 / 文书 #42 已裁定、快照 #901 ----------
    const [td0] = await h.rows('SELECT doc_state, version, active_unique_rel_set_id FROM task_documents WHERE id = 42');
    assert.equal(td0.doc_state, 'ADJUDICATED');
    assert.equal(Number(td0.active_unique_rel_set_id), ids.P3.UNIQUE_RELATION_SET_ID);
    assert.equal(await h.count('export_snapshots'), 1, '前置快照 1 行（#901）');
    assert.equal(await h.count('exports'), 0, '前置无导出记录');

    /* ---------- ① 首次导出 ---------- */
    const audit1 = await h.auditMaxId();
    const first = await h.request({
      method: 'POST',
      path: EXPORT_PATH,
      token: creator,
      headers: adj.idemHeaders('K14'),
      body: EXPORT_BODY,
    });
    const vo1 = A.assertOkEnvelope(first);
    A.assertExportResultVO(vo1, { snapshotIds: [ids.P3.SNAPSHOT_ID], replayed: false });
    const exportId1 = Number(vo1.exportId);
    assert.ok(exportId1 > 0, 'exportId 应为正整数');
    assert.equal(vo1.downloadUrl, `/exports/${exportId1}/download`, 'downloadUrl 应为受控下载地址');

    const exportsAfter1 = await h.rows(
      'SELECT id, task_id, task_document_id, snapshot_id, manifest_json, format, guideline_version_id, guideline_version, file_path, download_url, file_hash, created_by FROM exports ORDER BY id',
    );
    assert.equal(exportsAfter1.length, 1, '首次导出应新增 1 行 exports');
    const row1 = exportsAfter1[0];
    assert.equal(Number(row1.id), exportId1);
    assert.equal(Number(row1.task_id), 88);
    assert.equal(row1.task_document_id, null, '任务级导出 task_document_id 为 NULL');
    assert.equal(row1.snapshot_id, null);
    assert.equal(row1.format, 'JSON');
    assert.equal(Number(row1.guideline_version_id), ids.SEED.GUIDELINE_VERSION_ID, 'guideline_version_id 应为 #1');
    assert.equal(row1.guideline_version, 'v1.2', 'guideline_version 为导出时版本号文本快照');
    assert.equal(Number(row1.created_by), ids.USERS.CREATOR);
    const manifest1 = typeof row1.manifest_json === 'string' ? JSON.parse(row1.manifest_json) : row1.manifest_json;
    assert.deepEqual((manifest1.snapshot_ids || []).map(Number), [ids.P3.SNAPSHOT_ID], 'manifest_json.snapshot_ids 应为 [901]');
    assert.match(String(row1.file_hash || ''), /^[0-9a-f]{64}$/, 'file_hash 应为 64 位小写 hex');
    assert.equal(row1.download_url, `/exports/${exportId1}/download`);

    // 快照不新增
    assert.equal(await h.count('export_snapshots'), 1, '导出只读快照，不得新增快照行');

    // 状态迁移 E13：doc/task → EXPORTED
    const [td1] = await h.rows('SELECT doc_state, version FROM task_documents WHERE id = 42');
    assert.equal(td1.doc_state, 'EXPORTED', 'E13 后文书应为 EXPORTED');
    assert.equal(Number(td1.version), 10, 'E13 使 task_documents.version 9 → 10');
    const [task1] = await h.rows('SELECT status FROM tasks WHERE id = 88');
    assert.equal(task1.status, 'EXPORTED', '任务态投影应为 EXPORTED');

    // 幂等 1 行（EXPORT scope，scopeKey=taskId）
    const idem1 = await h.rows('SELECT scope, scope_key, idem_key FROM idempotency_records WHERE idem_key = ?', ['K14']);
    assert.equal(idem1.length, 1);
    assert.equal(idem1[0].scope, 'EXPORT');
    assert.equal(idem1[0].scope_key, '88', 'EXPORT 幂等 scopeKey 应为 String(taskId)');

    // 审计：EXPORT / export.create / SUCCESS
    const audits1 = await h.expectAuditDelta(audit1, 1, '① 导出成功审计');
    A.assertAuditRow(
      audits1[0],
      A.expectedAuditOutcome({ endpointKey: 'tasks:exports-create', httpStatus: 200 }),
    );
    assert.equal(audits1[0].event_type, 'EXPORT');
    assert.equal(audits1[0].action, 'export.create');
    assert.equal(audits1[0].result, 'SUCCESS');
    assert.equal(Number(audits1[0].task_id), 88);
    assert.equal(audits1[0].trace_id, first.body.traceId);

    /* ---------- ② 再次导出（新 key）→ replayed:true 且新增 exports 行 ---------- */
    const audit2 = await h.auditMaxId();
    const second = await h.request({
      method: 'POST',
      path: EXPORT_PATH,
      token: creator,
      headers: adj.idemHeaders('K15'),
      body: { idempotencyKey: 'K15', format: 'JSON' },
    });
    const vo2 = A.assertOkEnvelope(second);
    A.assertExportResultVO(vo2, { snapshotIds: [ids.P3.SNAPSHOT_ID], replayed: true });
    const exportId2 = Number(vo2.exportId);
    assert.notEqual(exportId2, exportId1, '重复导出应生成新的 exportId（exports 只增不改）');
    assert.equal(
      await h.count('exports'),
      2,
      '重复导出应新增 exports 记录（快照复用，exports 只增）',
    );
    assert.equal(await h.count('export_snapshots'), 1, '重复导出不得新增快照');
    const audits2 = await h.expectAuditDelta(audit2, 1, '② 重复导出审计（每次成功导出各写 1 行）');
    A.assertAuditRow(
      audits2[0],
      A.expectedAuditOutcome({ endpointKey: 'tasks:exports-create', httpStatus: 200 }),
    );
    assert.equal(audits2[0].result, 'SUCCESS');

    /* ---------- ③ 受控下载（导出人 #8）→ 200 + RESULT_VIEW/export.download ---------- */
    const audit3 = await h.auditMaxId();
    const download = await h.request({
      method: 'GET',
      path: `/exports/${exportId1}/download`,
      token: creator,
    });
    assert.equal(download.status, 200, `下载应 200，实际 ${download.status} body=${JSON.stringify(download.body).slice(0, 200)}`);
    assert.match(
      String(download.headers['content-disposition'] || ''),
      /^attachment; filename\*=UTF-8''/,
      '受控下载应带 Content-Disposition attachment 头',
    );
    assert.match(
      String(download.headers['content-type'] || ''),
      /application\/json|application\/octet-stream/,
      'JSON 导出的 Content-Type 应为 application/json',
    );
    const payload = download.body && typeof download.body === 'object' && !Buffer.isBuffer(download.body)
      ? download.body
      : null;
    if (payload) {
      assert.equal(Number(payload.taskId), 88, '导出 JSON 载荷应含 taskId 88');
      assert.equal((payload.documents || []).length, 1, '导出载荷应含 1 份文书快照');
      assert.equal(Number(payload.documents[0].snapshotId), ids.P3.SNAPSHOT_ID);
      assert.equal(payload.guidelineVersion, 'v1.2');
    }

    const audits3 = await h.expectAuditDelta(audit3, 1, '③ 受控下载审计');
    A.assertAuditRow(
      audits3[0],
      A.expectedAuditOutcome({ endpointKey: 'exports:download', httpStatus: 200 }),
    );
    assert.equal(audits3[0].event_type, 'RESULT_VIEW');
    assert.equal(audits3[0].action, 'export.download');
    assert.equal(audits3[0].result, 'SUCCESS');
    assert.equal(Number(audits3[0].operator_id), ids.USERS.CREATOR);

    /* ---------- ④ 无导出资格账号下载 → 403 FORBIDDEN_CANNOT_EXPORT + ACCESS_DENIED ---------- */
    const annotator = await h.loginAs(ids.USERS.ANNOTATOR_A);
    const audit4 = await h.auditMaxId();
    const forbidden = await h.request({
      method: 'GET',
      path: `/exports/${exportId1}/download`,
      token: annotator,
    });
    A.assertErrorEnvelope(forbidden, { status: 403, bizCode: 'FORBIDDEN_CANNOT_EXPORT' });
    const audits4 = await h.expectAuditDelta(audit4, 1, '④ 无导出资格 403 审计');
    A.assertAuditRow(
      audits4[0],
      A.expectedAuditOutcome({ endpointKey: 'exports:download', httpStatus: 403 }),
    );
    assert.equal(audits4[0].event_type, 'ACCESS_DENIED');
    assert.equal(audits4[0].action, 'access.denied');
    assert.equal(audits4[0].result, 'DENIED');

    /* ---------- ⑤ GET …/result（文书成员 #11）→ 200 + RESULT_VIEW/result.view ---------- */
    const audit5 = await h.auditMaxId();
    const result = await h.request({ method: 'GET', path: RESULT_PATH, token: annotator });
    const resultData = A.assertOkEnvelope(result);
    assert.equal(Number(resultData.taskId), 88);
    assert.equal(Number(resultData.snapshotId), ids.P3.SNAPSHOT_ID, '只读查阅应返回活动快照 #901');
    assert.equal(resultData.docState, 'EXPORTED');
    assert.equal(resultData.guidelineVersion, 'v1.2');
    assert.equal(resultData.uniqueRelationSet && Number(resultData.uniqueRelationSet.id), 701);
    assert.equal(resultData.uniquePropositionSet && Number(resultData.uniquePropositionSet.id), ids.MAIN.PROPOSITION_SET_ID);
    const audits5 = await h.expectAuditDelta(audit5, 1, '⑤ 只读查阅审计');
    A.assertAuditRow(
      audits5[0],
      A.expectedAuditOutcome({ endpointKey: 'documents:result', httpStatus: 200 }),
    );
    assert.equal(audits5[0].event_type, 'RESULT_VIEW');
    assert.equal(audits5[0].action, 'result.view');
    assert.equal(audits5[0].result, 'SUCCESS');
    assert.equal(Number(audits5[0].operator_id), ids.USERS.ANNOTATOR_A);
    assert.equal(audits5[0].trace_id, result.body.traceId);
  } finally {
    await h.cleanup();
  }
});
