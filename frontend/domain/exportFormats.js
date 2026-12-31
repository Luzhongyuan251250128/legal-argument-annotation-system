/**
 * 导出格式与文件名（P3 T15；表 6-3 :444 冻结格式集）
 *
 * 口径：
 * - 冻结格式（`ExportService.export` cmd.format）：`'JSON' | 'EXCEL' | 'SVG' | 'PNG' | 'JPG'`；
 * - 界面显示名用 `Excel`/`SVG`/`PNG`/`JPG`/`JSON`，**提交值必须是大写枚举**（`EXCEL` 不是 `Excel`）；
 * - 文件名默认 `任务名_论证标注_v1.2`（去掉文件系统非法字符），扩展名由服务端决定，前端只做展示/预填；
 * - 导出布局取服务端快照，前端**不上传 `positions`**（§6.8.3；旧 `POST /exports` 已清零）。
 *
 * 纯函数、零依赖，供 `views/Export.js` 与单测共用。
 */

/** 指南版本文本快照（导出/结果查阅统一展示值） */
export const GUIDELINE_VERSION_TEXT = 'v1.2';

/** 冻结导出格式（顺序即界面顺序） */
export const EXPORT_FORMATS = [
  { id: 'JSON', label: 'JSON', desc: '结构化训练数据（含命题/关系/裁定元数据）' },
  { id: 'EXCEL', label: 'Excel', desc: '命题、标签、关系明细表' },
  { id: 'SVG', label: 'SVG', desc: '论证图示矢量图' },
  { id: 'PNG', label: 'PNG', desc: '论证图示位图（适合文档）' },
  { id: 'JPG', label: 'JPG', desc: '论证图示位图（压缩体积）' }
];

/** 格式枚举值列表（`['JSON','EXCEL','SVG','PNG','JPG']`） */
export const EXPORT_FORMAT_IDS = EXPORT_FORMATS.map(f => f.id);

/** 默认导出格式 */
export const DEFAULT_EXPORT_FORMAT = 'JSON';

/** 格式展示名（未知值原样返回） */
export function exportFormatLabel(format) {
  const hit = EXPORT_FORMATS.find(f => f.id === String(format || '').toUpperCase());
  return hit ? hit.label : String(format || '');
}

/** 格式是否在冻结白名单内 */
export function isSupportedExportFormat(format) {
  return EXPORT_FORMAT_IDS.indexOf(String(format || '').toUpperCase()) >= 0;
}

/**
 * 规范化导出格式（大写枚举；不在白名单时返回默认值，由调用方决定是否拦截）。
 * @param {string} format
 * @returns {string}
 */
export function normalizeExportFormat(format) {
  const upper = String(format || '').toUpperCase();
  return EXPORT_FORMAT_IDS.indexOf(upper) >= 0 ? upper : DEFAULT_EXPORT_FORMAT;
}

/**
 * 文件名安全化（去掉 `\ / : * ? " < > |` 与控制字符，压缩空白）。
 * @param {string} name
 * @returns {string}
 */
export function sanitizeFileName(name) {
  return String(name === undefined || name === null ? '' : name)
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 默认导出文件名（不含扩展名，扩展名由服务端按格式生成）。
 * @param {string} taskName 任务名（可空）
 * @returns {string}
 */
export function defaultExportFilename(taskName) {
  const base = sanitizeFileName(taskName) || '论证标注';
  return base + '_论证标注_' + GUIDELINE_VERSION_TEXT;
}

/**
 * 导出记录的列表展示项（`ExportResultVO` → 行数据；字段缺失时降级不报错）。
 * @param {object} item `ExportResultVO{exportId, taskId, format, filename, snapshotIds, downloadUrl, replayed, createdAt}`
 * @returns {{exportId:number|string|null, format:string, formatLabel:string, filename:string,
 *   snapshotIds:number[], replayed:boolean, createdAt:string, downloadUrl:string}}
 */
export function toExportRow(item) {
  const it = item && typeof item === 'object' ? item : {};
  const format = String(it.format || '').toUpperCase();
  return {
    exportId: it.exportId === undefined ? null : it.exportId,
    format,
    formatLabel: exportFormatLabel(format),
    filename: it.filename ? String(it.filename) : ('导出文件 #' + (it.exportId === undefined ? '?' : it.exportId)),
    snapshotIds: Array.isArray(it.snapshotIds) ? it.snapshotIds.slice() : [],
    replayed: it.replayed === true,
    createdAt: it.createdAt ? String(it.createdAt) : '',
    downloadUrl: it.downloadUrl ? String(it.downloadUrl) : ''
  };
}
