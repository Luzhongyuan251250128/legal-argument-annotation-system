/**
 * mock：任务级导出（UC-14）与结果只读查阅（UC-15）
 *
 * 冻结依据：表 6-1 :418-419、表 6-3 :444-445（`ExportService.export/listExports/download`、
 * `ResultQueryService.getFinalResult`）、表 6-4b :473、BE-Q1(h)、BE-Q2 #10、BE-Q4 §4.6。
 * - `POST /tasks/:taskId/exports`（`Idempotency-Key` 必填，scope `EXPORT`、scopeKey `String(taskId)`）
 *   请求体 `{idempotencyKey, format:'JSON'|'EXCEL'|'SVG'|'PNG'|'JPG', filename?}`；
 *   响应 `ExportResultVO{exportId, taskId, format, filename, snapshotIds, downloadUrl, replayed, createdAt}`；
 * - 布局取服务端快照、**不接受 `positions`**；导出 `guideline_version` 文本快照与 `manifest_json.snapshot_ids[]`；
 * - `GET /tasks/:taskId/exports` → `ExportListVO{items: ExportResultVO[]}`；
 * - `GET /exports/:exportId/download` → `ExportDownloadVO{exportId, filename, contentType, filePath}`；
 * - `GET /tasks/:taskId/documents/:documentId/result` → `FinalResultDTO{taskId, taskDocumentId, docState,
 *   guidelineVersion, uniquePropositionSet, uniqueRelationSet, diagramLayout, snapshotId}`；
 *   DTO 不含原文时由前端用 `GET /tasks/:taskId/documents/:documentId` 的 `sourceText` 兜底（T16）。
 */
import {
  ok, fail, reply, route, issue, requireIdempotencyKey, trimmed, nowIso
} from './helpers.js';
import { MOCK_SOURCE_SAMPLE, samplePropositions } from './proposition.js';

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
    if (body.positions !== undefined) {
      // 布局取服务端快照，不接受客户端 positions 覆盖（§6.8.3）
      return reply(422, fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', '不接受 positions：导出布局取服务端快照', {
        issues: [issue('VALIDATION_REQUIRED_FIELD_MISSING', {
          field: 'positions',
          detail: '导出布局取服务端快照，不接受客户端坐标'
        })]
      }));
    }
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
  )),

  route('GET', /^\/tasks\/([^/]+)\/documents\/([^/]+)\/result$/, ({ args }) => (
    reply(200, ok(buildFinalResultDTO({
      taskId: Number(args[0]),
      taskDocumentId: 500
    })))
  ))
];

/**
 * 构造 `FinalResultDTO`（表 6-4b :473）mock 值：原文 + 最终命题集/关系集 + 空关系声明 +
 * 存证布局 `DiagramLayoutDTO` + 指南版本文本 `v1.2` + `diagramHash`/`snapshotHash`（仅展示用）。
 * @param {Record<string,*>} [overrides]
 */
export function buildFinalResultDTO(overrides = {}) {
  const propositions = samplePropositions();
  const relations = [
    { relCode: 'r1', typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }] }
  ];
  const layoutJson = {
    nodes: [
      { key: 'p1', x: 240, y: 160 },
      { key: 'p2', x: 620, y: 160 },
      { key: 'r1', x: 430, y: 220 }
    ],
    edges: [
      { from: 'r1', to: 'p1', type: 'S' },
      { from: 'r1', to: 'p2', type: 'S' }
    ],
    canvasW: 1000,
    canvasH: 720,
    zoom: 1
  };
  return {
    taskId: 1,
    taskDocumentId: 500,
    docState: 'ADJUDICATED',
    guidelineVersion: 'v1.2',
    sourceText: MOCK_SOURCE_SAMPLE,
    uniquePropositionSet: { id: 101, revisionNo: 1, propositions },
    uniqueRelationSet: {
      id: 201,
      declareNoRelation: false,
      noRelationReason: '',
      relations,
      contentHash: 'b'.repeat(64)
    },
    diagramLayout: {
      ownerType: 'UNIQUE_RELATION_SET',
      ownerId: 201,
      layoutJson,
      layoutVersion: 1,
      diagramHash: 'a'.repeat(64)
    },
    snapshotId: 901,
    ...overrides
  };
}
