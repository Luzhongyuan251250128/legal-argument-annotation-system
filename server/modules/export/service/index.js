'use strict';

/**
 * export 模块应用服务层：ExportService（导出/列表/受控下载）与 ResultQueryService（只读查阅已定版结果）。
 *
 * 分层约束（ADR-02 / spec §1.2、§3.3）：
 * - 导出只读 `export_snapshots`（经 kernel `SnapshotService.findActiveByDocument`）与
 *   `TaskDocumentQueryPort`，**不读活表**、不接受客户端 `positions` 覆盖；
 * - 任务级导出聚合各文书快照 `manifest_json.snapshot_ids[]`；部分文书未裁定/无快照 →
 *   409 CONFLICT_EXPORT_TASK_NOT_READY（`data.notReadyDocumentIds`）；
 * - 导出与下载仅账号级导出资格（`assertCanExport`：`users.can_export===1` 或 `roles` 含 `'creator'`，
 *   否则 403 FORBIDDEN_CANNOT_EXPORT；admin 无 `creator` 且 `can_export=0` 时被拒，G-05/U-10）；
 *   任务成员只读下载不开放；
 * - 导出走幂等（scope EXPORT、scopeKey String(taskId)，`Idempotency-Key` 必填 → 缺失 422
 *   VALIDATION_IDEMPOTENCY_KEY_REQUIRED；同 key 同 hash 200 `replayed:true`；异 hash 409
 *   CONFLICT_IDEMPOTENCY_KEY_REUSED）；
 * - 状态迁移只经 `WorkflowPort.apply(…, 'TASK_EXPORTED', actor)`（E13，逐文书推 EXPORTED）；
 * - 审计（spec §3.6）：导出成功 EXPORT / export.create（同事务）；下载成功 RESULT_VIEW /
 *   export.download（`recordOutsideTx`）；查阅 RESULT_VIEW / result.view（`recordOutsideTx`）；
 * - `exports` 只增不改不删（BR-64），不提供 DELETE 导出端点。
 *
 * 负责 RID/UC：RID-F5（UC-14/UC-15）；BR-61～BR-68；验收 TC-UC14-12/13。
 * 落地任务：T11（P3）。
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  normalizeOperator,
  toIso,
  auditAccessDenied,
  auditBusinessFailure,
} = require('../../shared/audit');

const EXPORT_FORMATS = Object.freeze(['JSON', 'EXCEL', 'SVG', 'PNG', 'JPG']);
const FORMAT_EXT = Object.freeze({ JSON: 'json', EXCEL: 'xlsx', SVG: 'svg', PNG: 'png', JPG: 'jpg' });
const FORMAT_CONTENT_TYPE = Object.freeze({
  JSON: 'application/json; charset=utf-8',
  EXCEL: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  SVG: 'image/svg+xml; charset=utf-8',
  PNG: 'image/png',
  JPG: 'image/jpeg',
});

/** 1x1 透明 PNG（占位二进制；服务端不依赖图形库渲染 PNG/JPG）。 */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** server 根目录（server/modules/export/service/../../..）。 */
const SERVER_ROOT = path.join(__dirname, '..', '..', '..');

function escapeXml(value) {
  return String(value === undefined || value === null ? '' : value).replace(
    /[<>&'"]/g,
    (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[ch],
  );
}

function sanitizeFilename(name) {
  if (typeof name !== 'string' || name.trim() === '') return null;
  const cleaned = name.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120);
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? null : cleaned;
}

/** 构造导出载荷（只含快照内容，不含活表数据）。 */
function buildExportPayload({ task, guidelineVersion, snapshots, exportedAt }) {
  return {
    taskId: task.id,
    taskCode: task.taskCode || null,
    taskName: task.name || null,
    guidelineVersion: guidelineVersion || null,
    exportedAt: exportedAt.toISOString(),
    documents: snapshots.map(({ doc, snap }) => ({
      taskDocumentId: doc.id,
      documentId: doc.documentId,
      snapshotId: Number(snap.snapshotId),
      contentHash: snap.contentHash || null,
      snapshot: snap.snapshotJson || null,
    })),
  };
}

/** 按格式生成导出文件内容（Buffer）。 */
async function buildExportFile({ format, payload }) {
  if (format === 'SVG') {
    const json = JSON.stringify(payload);
    return Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="720" viewBox="0 0 1000 720">` +
        `<metadata>${escapeXml(json)}</metadata>` +
        `<text x="24" y="36" font-family="sans-serif" font-size="16">任务 ${escapeXml(payload.taskId)} 导出（${escapeXml(
          payload.guidelineVersion || '',
        )}）</text></svg>`,
      'utf8',
    );
  }
  if (format === 'PNG' || format === 'JPG') {
    return TINY_PNG;
  }
  if (format === 'EXCEL') {
    try {
      // eslint-disable-next-line global-require
      const ExcelJS = require('exceljs');
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('导出摘要');
      sheet.addRow(['taskId', payload.taskId]);
      sheet.addRow(['guidelineVersion', payload.guidelineVersion || '']);
      sheet.addRow(['exportedAt', payload.exportedAt]);
      for (const doc of payload.documents) {
        sheet.addRow(['taskDocumentId', doc.taskDocumentId, 'snapshotId', doc.snapshotId]);
      }
      return Buffer.from(await workbook.xlsx.writeBuffer());
    } catch (err) {
      return Buffer.from(JSON.stringify(payload), 'utf8');
    }
  }
  return Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
}

/* ==========================================================================
 * 1. ExportService
 * ========================================================================== */

/**
 * 构造 ExportService。
 *
 * @param {object} deps `{ pool, http, txKernel, permissionService, auditService, snapshotService,
 *   taskDocumentQueryPort, workflowPort, guideQueryPort, exportRepo }`
 * @returns {object} ExportService
 */
function createExportService(deps = {}) {
  const {
    pool,
    http,
    txKernel,
    permissionService,
    auditService,
    snapshotService,
    taskDocumentQueryPort,
    workflowPort,
    guideQueryPort,
    exportRepo,
  } = deps;
  if (!http) throw new TypeError('createExportService requires kernel http helpers');
  if (!exportRepo) throw new TypeError('createExportService requires exportRepo');
  const { ServiceResult, DomainError } = http;

  async function deniedFromPrecheck(pre, op, ctx = {}) {
    if (pre.httpStatus === 403 || pre.httpStatus === 401) {
      await auditAccessDenied(auditService, pool, {
        operatorId: op.userId,
        taskId: ctx.taskId === undefined ? null : ctx.taskId,
        taskDocumentId: ctx.taskDocumentId === undefined ? null : ctx.taskDocumentId,
        entityType: ctx.entityType || 'export',
        entityId: ctx.entityId === undefined ? null : ctx.entityId,
        traceId: op.traceId,
        ip: op.ip,
        after: { bizCode: pre.bizCode },
      });
    }
    return ServiceResult.fail(pre.httpStatus, pre.bizCode, pre.message, pre.data, op.traceId);
  }

  async function failWithAudit(err, op, ctx = {}) {
    if (!(err instanceof DomainError)) throw err;
    await auditBusinessFailure(auditService, pool, {
      status: err.status,
      eventType: ctx.eventType || 'EXPORT',
      action: ctx.action || 'export.create',
      operatorId: op.userId,
      operatorRole: 'creator',
      taskId: ctx.taskId === undefined ? null : ctx.taskId,
      taskDocumentId: ctx.taskDocumentId === undefined ? null : ctx.taskDocumentId,
      entityType: ctx.entityType || 'export',
      entityId: ctx.entityId === undefined ? null : ctx.entityId,
      before: null,
      after: { bizCode: err.bizCode, data: err.data },
      result: err.status === 401 || err.status === 403 || err.status === 409 ? 'DENIED' : 'FAILED',
      traceId: op.traceId,
      ip: op.ip,
    });
    return ServiceResult.fail(err.status, err.bizCode, err.message, err.data, op.traceId);
  }

  function toExportVO(row) {
    const manifest = row.manifestJson && typeof row.manifestJson === 'object' ? row.manifestJson : {};
    const snapshotIds = Array.isArray(manifest.snapshot_ids) ? manifest.snapshot_ids.map(Number) : [];
    return {
      exportId: Number(row.id),
      taskId: Number(row.taskId),
      format: row.format,
      filename: row.filename,
      snapshotIds,
      downloadUrl: `/exports/${row.id}/download`,
      replayed: false,
      createdAt: toIso(row.createdAt),
    };
  }

  return {
    /**
     * POST /tasks/:taskId/exports —— 任务级导出（只读快照聚合；格式 JSON/EXCEL/SVG/PNG/JPG）。
     */
    async export(taskId, operator, cmd) {
      const op = normalizeOperator(operator);
      const input = cmd || {};
      const pre = await permissionService.assertCanExport({ userId: op.userId, taskId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'export' });

      try {
        txKernel.assertIdempotencyKey(input.idempotencyKey);
        const format =
          input.format === undefined || input.format === null ? 'JSON' : String(input.format).toUpperCase();
        if (!EXPORT_FORMATS.includes(format)) {
          throw new DomainError(422, 'VALIDATION_UNSUPPORTED_FORMAT', {
            issues: [
              {
                bizCode: 'VALIDATION_UNSUPPORTED_FORMAT',
                field: 'format',
                detail: `导出格式仅支持 ${EXPORT_FORMATS.join('/')}`,
              },
            ],
          });
        }

        const result = await txKernel.withTransaction(async (tx) => {
          const scopeKey = String(taskId);
          const reqHash = txKernel.requestHash({ operatorId: op.userId, taskId, documentId: null, cmd: input });
          const found = await txKernel.idempotencyStore.find(tx, {
            scope: 'EXPORT',
            scopeKey,
            idemKey: input.idempotencyKey,
          });
          if (found) {
            if (found.requestHash === reqHash) {
              return ServiceResult.ok({ ...found.resultJson, replayed: true }, op.traceId);
            }
            throw new DomainError(409, 'CONFLICT_IDEMPOTENCY_KEY_REUSED', null);
          }

          const task = await taskDocumentQueryPort.getTask(tx, taskId);
          if (!task) throw new DomainError(404, 'NOT_FOUND_TASK', { taskId });

          const docs = await taskDocumentQueryPort.listTaskDocuments(tx, taskId);
          const notReadyDocumentIds = [];
          const snapshots = [];
          for (const doc of docs) {
            const stateOk = doc.docState === 'ADJUDICATED' || doc.docState === 'EXPORTED';
            const snap = stateOk ? await snapshotService.findActiveByDocument(tx, doc.id) : null;
            if (!stateOk || !snap) {
              notReadyDocumentIds.push(Number(doc.id));
              continue;
            }
            snapshots.push({ doc, snap });
          }
          if (docs.length === 0 || notReadyDocumentIds.length > 0) {
            throw new DomainError(409, 'CONFLICT_EXPORT_TASK_NOT_READY', { taskId, notReadyDocumentIds });
          }

          const guideline = guideQueryPort
            ? await guideQueryPort.getVersionWithTypes(tx, task.guidelineVersionId)
            : null;
          const guidelineVersion = guideline ? guideline.versionNo : null;
          const snapshotIds = snapshots.map(({ snap }) => Number(snap.snapshotId));
          // 重复导出：全部文书已 EXPORTED（复用快照、仅新增 exports 记录）→ replayed:true
          const replayed = snapshots.every(({ doc }) => doc.docState === 'EXPORTED');
          const exportedAt = new Date();

          const exportId0 = await exportRepo.nextId(tx);
          const ext = FORMAT_EXT[format];
          const baseName = sanitizeFilename(input.filename) || `task-${taskId}-export-${exportId0}.${ext}`;
          const filename = /\.[A-Za-z0-9]+$/.test(baseName) ? baseName : `${baseName}.${ext}`;
          const manifest = {
            snapshot_ids: snapshotIds,
            hashes: Object.fromEntries(
              snapshots.map(({ doc, snap }) => [String(doc.id), snap.contentHash || null]),
            ),
          };
          const relPath = `exports/task-${taskId}/${exportId0}/${filename}`;
          const absPath = path.join(SERVER_ROOT, relPath);
          const payload = buildExportPayload({ task, guidelineVersion, snapshots, exportedAt });
          const buffer = await buildExportFile({ format, payload });
          fs.mkdirSync(path.dirname(absPath), { recursive: true });
          fs.writeFileSync(absPath, buffer);
          const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');

          const exportId = await exportRepo.insert(tx, {
            id: exportId0,
            taskId,
            format,
            filename,
            filePath: relPath,
            manifestJson: manifest,
            guidelineVersionId: task.guidelineVersionId,
            guidelineVersionText: guidelineVersion || 'unknown',
            fileHash,
            downloadUrl: `/exports/${exportId0}/download`,
            createdBy: op.userId,
          });

          // E13：逐文书 ADJUDICATED → EXPORTED（已 EXPORTED 不重复迁移）
          for (const { doc } of snapshots) {
            if (doc.docState === 'ADJUDICATED') {
              await workflowPort.apply(tx, doc.id, 'TASK_EXPORTED', op.userId);
            }
          }

          const data = {
            exportId: Number(exportId),
            taskId: Number(taskId),
            format,
            filename,
            snapshotIds,
            downloadUrl: `/exports/${Number(exportId)}/download`,
            replayed,
            createdAt: exportedAt.toISOString(),
          };

          await auditService.record(tx, {
            eventType: 'EXPORT',
            action: 'export.create',
            operatorId: op.userId,
            operatorRole: 'creator',
            taskId,
            taskDocumentId: null,
            entityType: 'export',
            entityId: Number(exportId),
            before: null,
            after: { snapshotIds, format, filename, replayed },
            result: 'SUCCESS',
            traceId: op.traceId,
            ip: op.ip,
          });

          await txKernel.idempotencyStore.save(tx, {
            scope: 'EXPORT',
            scopeKey,
            idemKey: input.idempotencyKey,
            requestHash: reqHash,
            resultJson: data,
          });

          return ServiceResult.ok(data, op.traceId);
        });
        return result;
      } catch (err) {
        return failWithAudit(err, op, {
          eventType: 'EXPORT',
          action: 'export.create',
          taskId,
          entityType: 'export',
        });
      }
    },

    /**
     * GET /tasks/:taskId/exports —— 导出记录列表（`created_at DESC`）。
     */
    async listExports(taskId, operator) {
      const op = normalizeOperator(operator);
      const pre = await permissionService.assertCanExport({ userId: op.userId, taskId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { taskId, entityType: 'export' });
      try {
        const task = await taskDocumentQueryPort.getTask(pool, taskId);
        if (!task) {
          return ServiceResult.fail(404, 'NOT_FOUND_TASK', '', { taskId }, op.traceId);
        }
        const rows = await exportRepo.listByTask(pool, taskId);
        return ServiceResult.ok({ items: rows.map(toExportVO) }, op.traceId);
      } catch (err) {
        return failWithAudit(err, op, { eventType: 'EXPORT', action: 'export.create', taskId });
      }
    },

    /**
     * GET /exports/:exportId/download —— 受控下载（不暴露静态目录）。
     *
     * @returns {Promise<object>} ServiceResult<{exportId, filename, contentType, filePath}>
     *   （成功分支由 api 层流式回写文件；失败分支仍走 send）
     */
    async download(exportId, operator) {
      const op = normalizeOperator(operator);
      const pre = await permissionService.assertCanExport({ userId: op.userId });
      if (pre && pre.ok === false) return deniedFromPrecheck(pre, op, { entityType: 'export', entityId: exportId });

      const row = await exportRepo.findById(pool, Number(exportId));
      const recordDenied = async (bizCode) => {
        await auditBusinessFailure(auditService, pool, {
          status: 409,
          eventType: 'RESULT_VIEW',
          action: 'export.download',
          operatorId: op.userId,
          operatorRole: 'creator',
          taskId: row ? row.taskId : null,
          taskDocumentId: null,
          entityType: 'export',
          entityId: Number(exportId),
          before: null,
          after: { bizCode },
          result: 'DENIED',
          traceId: op.traceId,
          ip: op.ip,
        });
      };

      if (!row) {
        await recordDenied('NOT_FOUND_TASK');
        return ServiceResult.fail(404, 'NOT_FOUND_TASK', '', { resource: 'EXPORT', id: Number(exportId) }, op.traceId);
      }
      const contentType = FORMAT_CONTENT_TYPE[row.format] || 'application/octet-stream';
      const absPath = path.join(SERVER_ROOT, row.filePath || '');
      if (!row.filePath || !fs.existsSync(absPath)) {
        await recordDenied('NOT_FOUND_SNAPSHOT');
        return ServiceResult.fail(404, 'NOT_FOUND_SNAPSHOT', '', { exportId: Number(exportId) }, op.traceId);
      }

      if (auditService && typeof auditService.recordOutsideTx === 'function') {
        await auditService.recordOutsideTx(pool, {
          eventType: 'RESULT_VIEW',
          action: 'export.download',
          operatorId: op.userId,
          operatorRole: 'creator',
          taskId: row.taskId,
          taskDocumentId: null,
          entityType: 'export',
          entityId: row.id,
          before: null,
          after: { filename: row.filename, format: row.format },
          result: 'SUCCESS',
          traceId: op.traceId,
          ip: op.ip,
        });
      }

      return ServiceResult.ok(
        { exportId: Number(row.id), filename: row.filename, contentType, filePath: absPath },
        op.traceId,
      );
    },
  };
}

/* ==========================================================================
 * 2. ResultQueryService
 * ========================================================================== */

/**
 * 构造 ResultQueryService（`getFinalResult`，设计表 6-3、表 6-4）。
 *
 * 只读：唯一命题集 / 唯一关系集 / 快照 / 布局 / 指南版本；不改状态。
 * 权限：文书成员或账号级 creator/admin，否则 403 FORBIDDEN_NOT_MEMBER；
 * 尚未裁定/无快照 → 409 CONFLICT_RESULT_NOT_AVAILABLE；
 * 只读查阅审计 RESULT_VIEW / result.view（`recordOutsideTx`）。
 *
 * @param {object} deps `{ pool, http, permissionService, auditService, taskAccessPort,
 *   taskDocumentQueryPort, snapshotService, annotationQueryPort, guideQueryPort }`
 * @returns {{getFinalResult: Function}} ResultQueryService
 */
function createResultQueryService(deps = {}) {
  const {
    pool,
    http,
    permissionService,
    auditService,
    taskDocumentQueryPort,
    snapshotService,
    annotationQueryPort,
    guideQueryPort,
  } = deps;
  if (!http) throw new TypeError('createResultQueryService requires kernel http helpers');
  const { ServiceResult } = http;

  return {
    /**
     * GET /tasks/:taskId/documents/:documentId/result —— 只读最终结果。
     */
    async getFinalResult(taskId, documentId, operator) {
      const op = normalizeOperator(operator);

      let allowed = false;
      const member = await permissionService.assertTaskMember({ userId: op.userId, taskId, documentId });
      if (member && member.ok === true) {
        allowed = true;
      } else if (member && member.httpStatus === 404) {
        return ServiceResult.fail(member.httpStatus, member.bizCode, member.message, member.data, op.traceId);
      } else {
        const manage = await permissionService.assertCanManageTask({ userId: op.userId, taskId });
        if (manage && manage.ok === true) {
          allowed = true;
        } else {
          const failRes = manage && manage.ok === false && manage.httpStatus === 401 ? manage : member;
          await auditAccessDenied(auditService, pool, {
            operatorId: op.userId,
            taskId,
            taskDocumentId: null,
            entityType: 'task_document',
            entityId: null,
            traceId: op.traceId,
            ip: op.ip,
            after: { bizCode: failRes.bizCode },
          });
          return ServiceResult.fail(failRes.httpStatus, failRes.bizCode, failRes.message, failRes.data, op.traceId);
        }
      }
      void allowed;

      const recordDenied = async (bizCode) => {
        if (!auditService || typeof auditService.recordOutsideTx !== 'function') return;
        await auditService.recordOutsideTx(pool, {
          eventType: 'RESULT_VIEW',
          action: 'result.view',
          operatorId: op.userId,
          operatorRole: 'member',
          taskId,
          taskDocumentId: null,
          entityType: 'task_document',
          entityId: null,
          before: null,
          after: { bizCode },
          result: 'DENIED',
          traceId: op.traceId,
          ip: op.ip,
        });
      };

      const docCtx = await taskDocumentQueryPort.getDocumentContext(pool, taskId, documentId);
      if (!docCtx) {
        await recordDenied('NOT_FOUND_TASK_DOCUMENT');
        return ServiceResult.fail(404, 'NOT_FOUND_TASK_DOCUMENT', '', { taskId, documentId }, op.traceId);
      }
      if (docCtx.docState !== 'ADJUDICATED' && docCtx.docState !== 'EXPORTED') {
        await recordDenied('CONFLICT_RESULT_NOT_AVAILABLE');
        return ServiceResult.fail(
          409,
          'CONFLICT_RESULT_NOT_AVAILABLE',
          '',
          { docState: docCtx.docState, taskDocumentId: docCtx.taskDocumentId },
          op.traceId,
        );
      }

      const snapshot =
        snapshotService && typeof snapshotService.findActiveByDocument === 'function'
          ? await snapshotService.findActiveByDocument(pool, docCtx.taskDocumentId)
          : null;
      const snapJson = snapshot && snapshot.snapshotJson ? snapshot.snapshotJson : null;

      let uniquePropositionSet = null;
      let uniqueRelationSet = null;
      let diagramLayout = null;
      if (snapJson) {
        uniquePropositionSet = {
          id: snapJson.uniquePropositionSetId === undefined ? null : snapJson.uniquePropositionSetId,
          propositions: Array.isArray(snapJson.propositions) ? snapJson.propositions : [],
        };
        uniqueRelationSet = {
          id: snapJson.uniqueRelationSetId === undefined ? null : snapJson.uniqueRelationSetId,
          relations: Array.isArray(snapJson.relations) ? snapJson.relations : [],
          declareNoRelation: snapJson.declareNoRelation === true,
          noRelationReason: snapJson.noRelationReason === undefined ? null : snapJson.noRelationReason,
        };
        diagramLayout = snapJson.layout === undefined ? null : snapJson.layout;
      }
      if (!uniqueRelationSet && docCtx.activeUniqueRelSetId && annotationQueryPort) {
        const graph = await annotationQueryPort.getFinalGraph(pool, docCtx.activeUniqueRelSetId);
        if (graph) {
          uniquePropositionSet = uniquePropositionSet || {
            id: graph.uniqueRelationSet.uniquePropositionSetId,
            propositions: graph.propositions || [],
          };
          uniqueRelationSet = {
            id: graph.uniqueRelationSet.id,
            relations: graph.relations || [],
            declareNoRelation: graph.uniqueRelationSet.declareNoRelation === true,
            noRelationReason: graph.uniqueRelationSet.noRelationReason || null,
          };
          diagramLayout = graph.layout ? graph.layout.layoutJson : null;
        }
      }

      let guidelineVersion = snapJson ? snapJson.guidelineVersion || null : null;
      if (!guidelineVersion && guideQueryPort) {
        const guideline = await guideQueryPort.getVersionWithTypes(pool, docCtx.guidelineVersionId);
        guidelineVersion = guideline ? guideline.versionNo : null;
      }

      const data = {
        taskId: Number(taskId),
        taskDocumentId: docCtx.taskDocumentId,
        docState: docCtx.docState,
        guidelineVersion,
        uniquePropositionSet,
        uniqueRelationSet,
        diagramLayout,
        snapshotId: snapshot ? Number(snapshot.snapshotId) : null,
      };

      if (auditService && typeof auditService.recordOutsideTx === 'function') {
        await auditService.recordOutsideTx(pool, {
          eventType: 'RESULT_VIEW',
          action: 'result.view',
          operatorId: op.userId,
          operatorRole: 'member',
          taskId,
          taskDocumentId: docCtx.taskDocumentId,
          entityType: 'task_document',
          entityId: docCtx.taskDocumentId,
          before: null,
          after: { snapshotId: data.snapshotId },
          result: 'SUCCESS',
          traceId: op.traceId,
          ip: op.ip,
        });
      }

      return ServiceResult.ok(data, op.traceId);
    },
  };
}

module.exports = { createExportService, createResultQueryService, EXPORT_FORMATS };
