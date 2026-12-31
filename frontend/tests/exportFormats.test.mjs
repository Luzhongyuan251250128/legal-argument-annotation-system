/**
 * 导出格式与文件名单测（P3 T15；`domain/exportFormats.js`）
 *
 * 锁定：冻结格式集（表 6-3 :444）、界面显示名与提交枚举的区分（`Excel` 展示 / `EXCEL` 提交）、
 * 文件名安全化与默认文件名（`_论证标注_v1.2`）、`ExportResultVO` → 列表行（含 `snapshotIds`/`replayed`）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EXPORT_FORMATS,
  EXPORT_FORMAT_IDS,
  DEFAULT_EXPORT_FORMAT,
  GUIDELINE_VERSION_TEXT,
  exportFormatLabel,
  isSupportedExportFormat,
  normalizeExportFormat,
  sanitizeFileName,
  defaultExportFilename,
  toExportRow
} from '../domain/exportFormats.js';

test('冻结导出格式集：JSON/EXCEL/SVG/PNG/JPG（含界面显示名）', () => {
  assert.deepEqual(EXPORT_FORMAT_IDS, ['JSON', 'EXCEL', 'SVG', 'PNG', 'JPG']);
  assert.equal(EXPORT_FORMATS.length, 5);
  assert.equal(DEFAULT_EXPORT_FORMAT, 'JSON');
  assert.equal(GUIDELINE_VERSION_TEXT, 'v1.2');
  // 显示名 Excel 与提交枚举 EXCEL 区分（旧页曾用 'Excel' 作提交值）
  assert.equal(exportFormatLabel('EXCEL'), 'Excel');
  assert.equal(exportFormatLabel('excel'), 'Excel');
  assert.equal(exportFormatLabel('PNG'), 'PNG');
  assert.equal(exportFormatLabel('unknown'), 'unknown');
});

test('格式白名单判定与归一化（非法值降级默认，不静默放行）', () => {
  assert.equal(isSupportedExportFormat('EXCEL'), true);
  assert.equal(isSupportedExportFormat('excel'), true);
  assert.equal(isSupportedExportFormat('Excel'), true);
  assert.equal(isSupportedExportFormat('PDF'), false);
  assert.equal(isSupportedExportFormat(''), false);
  assert.equal(normalizeExportFormat('jpg'), 'JPG');
  assert.equal(normalizeExportFormat('PDF'), DEFAULT_EXPORT_FORMAT);
  assert.equal(normalizeExportFormat(null), DEFAULT_EXPORT_FORMAT);
});

test('文件名安全化：去除文件系统非法字符与控制字符', () => {
  assert.equal(sanitizeFileName('任务/名称:1*2?'), '任务_名称_1_2_');
  assert.equal(sanitizeFileName('  a   b  '), 'a b');
  assert.equal(sanitizeFileName(null), '');
});

test('默认导出文件名：任务名 + _论证标注_v1.2（任务名为空时用兜底）', () => {
  assert.equal(defaultExportFilename('劳务纠纷'), '劳务纠纷_论证标注_v1.2');
  assert.equal(defaultExportFilename(''), '论证标注_论证标注_v1.2');
  assert.equal(defaultExportFilename(undefined), '论证标注_论证标注_v1.2');
  assert.equal(defaultExportFilename('a/b'), 'a_b_论证标注_v1.2');
});

test('ExportResultVO → 导出记录行（snapshotIds/replayed/格式显示名，缺字段降级不抛错）', () => {
  const row = toExportRow({
    exportId: 7001,
    taskId: 1,
    format: 'EXCEL',
    filename: 'task-1-export.xlsx',
    snapshotIds: [901, 902],
    downloadUrl: '/exports/7001/download',
    replayed: true,
    createdAt: '2026-12-31T00:00:00.000Z'
  });
  assert.equal(row.exportId, 7001);
  assert.equal(row.format, 'EXCEL');
  assert.equal(row.formatLabel, 'Excel');
  assert.deepEqual(row.snapshotIds, [901, 902]);
  assert.equal(row.replayed, true);
  assert.equal(row.downloadUrl, '/exports/7001/download');

  const degraded = toExportRow({ exportId: 8 });
  assert.equal(degraded.format, '');
  assert.deepEqual(degraded.snapshotIds, []);
  assert.equal(degraded.replayed, false);
  assert.equal(degraded.filename, '导出文件 #8');
  assert.equal(degraded.createdAt, '');

  const empty = toExportRow(null);
  assert.equal(empty.exportId, null);
  assert.equal(empty.filename, '导出文件 #?');
});
