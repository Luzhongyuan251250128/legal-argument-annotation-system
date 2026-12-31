/**
 * mock：任务级导出（UC-14）
 *
 * 冻结依据：表 6-1 :418、表 6-3 :444（`ExportService.export/listExports/download`）、
 * BE-Q1(h)、BE-Q2 #10、BE-Q4 §4.6。
 * - `POST /tasks/:taskId/exports`（`Idempotency-Key` 必填，scope `EXPORT`、scopeKey `String(taskId)`）
 *   请求体 `{idempotencyKey, format:'JSON'|'EXCEL'|'SVG'|'PNG'|'JPG', filename?}`；
 *   响应 `ExportResultVO{exportId, taskId, format, filename, snapshotIds, downloadUrl, replayed, createdAt}`；
 * - 布局取服务端快照、**不接受 `positions`**；导出 `guideline_version` 文本快照与 `manifest_json.snapshot_ids[]`；
 * - `GET /tasks/:taskId/exports` → `ExportListVO{items: ExportResultVO[]}`；
 * - `GET /exports/:exportId/download` → `ExportDownloadVO{exportId, filename, contentType, filePath}`。
 */
import {
  ok, fail, reply, route, issue, requireIdempotencyKey, trimmed, nowIso
} from './helpers.js';

/** 冻结格式集（表 6-3 :444） */
export const EXPORT_FORMATS = ['JSON', 'EXCEL', 'SVG', 'PNG', 'JPG'];

/** `ExportResultVO`（表 6-4b） */
export function buildExportResultVO(overrides = {}) {
  return {
    exportId: 7001,
    taskId: 1,
    format: 'EXCEL',
    filename: 'task-1-export.xlsx',
    snapshotIds: [901],
    downloadUrl: '/exports/7001/download',
    replayed: false,
    createdAt: nowIso(),
    ...overrides
  };
}

/** `ExportListVO`（表 6-4b） */
export function buildExportListVO(overrides = {}) {
  return {
    items: [
      buildExportResultVO(),
      buildExportResultVO({ exportId: 7002, format: 'PNG', filename: 'task-1-export.png', downloadUrl: '/exports/7002/download' })
    ],
    ...overrides
  };
}

/** `ExportDownloadVO`（表 6-4b 其他返回类型） */
export function buildExportDownloadVO(overrides = {}) {
  return {
    exportId: 7001,
    filename: 'task-1-export.xlsx',
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filePath: '/exports/7001/download',
    ...overrides
  };
}

export const exportRoutes = [
  route('POST', /^\/tasks\/([^/]+)\/exports$/, ({ args, data, headers }) => {
    const idem = requireIdempotencyKey(data, headers);
    if (idem.error) return idem.error;

    const body = data && typeof data === 'object' ? data : {};
    const format = String(body.format || '').toUpperCase();
    if (!EXPORT_FORMATS.includes(format)) {
      return reply(422, fail(422, 'VALIDATION_UNSUPPORTED_FORMAT', '导出格式不支持（JSON/EXCEL/SVG/PNG/JPG）', {
        issues: [issue('VALIDATION_UNSUPPORTED_FORMAT', {
          field: 'format',
          detail: 'JSON/EXCEL/SVG/PNG/JPG'
        })]
      }));
    }

    const taskId = Number(args[0]);
    const ext = { JSON: 'json', EXCEL: 'xlsx', SVG: 'svg', PNG: 'png', JPG: 'jpg' }[format];
    const filename = trimmed(body.filename) || `task-${taskId}-export.${ext}`;
    return reply(200, ok(buildExportResultVO({
      exportId: 7001,
      taskId,
      format,
      filename,
      downloadUrl: '/exports/7001/download'
    })));
  }),

  route('GET', /^\/tasks\/([^/]+)\/exports$/, ({ args }) => (
    reply(200, ok(buildExportListVO({
      items: buildExportListVO().items.map(item => ({ ...item, taskId: Number(args[0]) }))
    })))
  )),

  route('GET', /^\/exports\/([^/]+)\/download$/, ({ args }) => (
    reply(200, ok(buildExportDownloadVO({ exportId: Number(args[0]) })))
  ))
];
