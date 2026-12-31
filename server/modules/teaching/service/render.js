'use strict';

/**
 * teaching 统计导出渲染（CSV / PDF；纯函数，无 SQL/IO；UC-18 步骤 6「导出统计」）。
 *
 * - CSV 带 UTF-8 BOM，中文标签完整（Excel 友好），字段按 RFC 4180 转义；
 * - PDF 为单页基础 PDF（base14 `Helvetica` 不含 CJK 字形），故 PDF 文本用英文标签 + 数值，
 *   中文内容以 CSV 为准（口径写入 spec §2.2(g)）；
 * - 导出只读统计结果，不改数据；不写 `server/exports`（教学导出不进生产导出入口）。
 */

/** CSV 字段转义（含逗号/引号/换行时加引号，引号双写）。 */
function csvField(value) {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'string' ? value : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvRow(cells) {
  return cells.map(csvField).join(',');
}

function percentText(value) {
  if (value === null || value === undefined) return '';
  return `${(Number(value) * 100).toFixed(1)}%`;
}

/**
 * 渲染 CSV 文本（不含 BOM；调用方按需加）。
 * @param {any} stats `computePracticeStats` 结果
 * @returns {string}
 */
function renderStatsCsv(stats) {
  const lines = [];
  const dims = stats.dimensions || {};
  const participation = dims.participation || {};
  const score = dims.scoreDistribution || {};
  const items = Array.isArray(dims.itemAccuracy) ? dims.itemAccuracy : [];
  const points = Array.isArray(dims.knowledgePoints) ? dims.knowledgePoints : [];
  const config = stats.declaredConfig || {};

  lines.push(csvRow(['教学练习统计导出']));
  lines.push(csvRow(['练习ID', stats.practiceId]));
  lines.push(csvRow(['班级ID', stats.classId]));
  lines.push(csvRow(['指南版本ID', stats.guidelineVersionId]));
  lines.push(csvRow(['生成时间', stats.generatedAt]));
  lines.push(
    csvRow([
      '统计口径',
      `bestAttemptOnly=${config.bestAttemptOnly === true}`,
      `weakThresholdPercent=${config.weakThresholdPercent}`,
    ]),
  );
  lines.push('');

  lines.push(csvRow(['[维度一] 参与率']));
  lines.push(csvRow(['指标', '值']));
  lines.push(csvRow(['班级名册学生数（分母）', participation.expectedStudentCount]));
  lines.push(csvRow(['分母来源', participation.denominatorSource]));
  lines.push(csvRow(['已提交学生数', participation.submittedStudentCount]));
  lines.push(csvRow(['已提交作答数', participation.submittedAttemptCount]));
  lines.push(csvRow(['参与率', percentText(participation.participationRate)]));
  lines.push('');

  lines.push(csvRow(['[维度二] 分数分布（教师复评）']));
  lines.push(csvRow(['已评阅数', score.reviewedCount]));
  lines.push(csvRow(['未评阅数', score.unreviewedCount]));
  lines.push(csvRow(['有分数数', score.scoredCount]));
  lines.push(csvRow(['平均分', score.averageScore]));
  lines.push(csvRow(['最低分', score.minScore]));
  lines.push(csvRow(['最高分', score.maxScore]));
  lines.push(csvRow(['区间', '人数']));
  for (const bucket of score.buckets || []) lines.push(csvRow([bucket.label, bucket.count]));
  lines.push('');

  lines.push(csvRow(['[维度三] 逐题正确率']));
  lines.push(csvRow(['题号', '题目ID', '作答数', '已评阅数', '正确数', '正确率', '平均分']));
  for (const item of items) {
    lines.push(
      csvRow([
        item.seqNo,
        item.itemId,
        item.attempts,
        item.reviewedCount,
        item.correctCount,
        percentText(item.accuracy),
        item.averageScore,
      ]),
    );
  }
  lines.push('');

  lines.push(csvRow(['[维度四] 知识点掌握矩阵']));
  lines.push(csvRow(['知识点ID', '知识点', '名称', '关联要素类型', '作答数', '差异项数', '差异作答数', '掌握度', '水平']));
  for (const point of points) {
    lines.push(
      csvRow([
        point.knowledgePointId,
        point.knowledgePoint,
        point.name,
        point.elementTypeCode,
        point.attempts,
        point.diffCount,
        point.inaccurateCount,
        percentText(point.accuracy),
        point.level,
      ]),
    );
  }
  lines.push('');

  lines.push(csvRow(['[典型错误（机器差异只列不判）]']));
  lines.push(csvRow(['模式', '次数', '差异类型分布', '知识点分布', '学习建议']));
  for (const error of stats.typicalErrors || []) {
    lines.push(
      csvRow([
        error.pattern,
        error.count,
        JSON.stringify(error.diffTypes || {}),
        JSON.stringify(error.knowledgePoints || {}),
        (error.suggestions || []).join(' / '),
      ]),
    );
  }
  lines.push('');

  const hints = stats.granularityHints || {};
  lines.push(csvRow(['[10% 差异度提示（只提示不阻断 blocking=false）]']));
  lines.push(csvRow(['阈值(%)', hints.thresholdPercent]));
  lines.push(csvRow(['比对条数', hints.submittedCount]));
  lines.push(csvRow(['超阈值数', hints.exceededCount]));
  lines.push(csvRow(['平均差异度(%)', hints.averageDiffPercent]));

  return lines.join('\r\n');
}

/** PDF 文本转义（仅 ASCII 可显示；非 ASCII 以 `?` 占位）。 */
function pdfText(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/[^\x20-\x7e]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * 渲染单页 PDF（base14 Helvetica；标签为英文 + 数值）。
 * @param {any} stats `computePracticeStats` 结果
 * @returns {Buffer}
 */
function renderStatsPdf(stats) {
  const dims = stats.dimensions || {};
  const participation = dims.participation || {};
  const score = dims.scoreDistribution || {};
  const items = Array.isArray(dims.itemAccuracy) ? dims.itemAccuracy : [];
  const points = Array.isArray(dims.knowledgePoints) ? dims.knowledgePoints : [];
  const hints = stats.granularityHints || {};

  const lines = [];
  lines.push('LAAS Teaching Practice Statistics');
  lines.push(`practiceId=${stats.practiceId} classId=${stats.classId} guidelineVersionId=${stats.guidelineVersionId}`);
  lines.push(`generatedAt=${stats.generatedAt}`);
  lines.push('--- 1. Participation ---');
  lines.push(
    `roster=${participation.expectedStudentCount} submittedStudents=${participation.submittedStudentCount} ` +
      `attempts=${participation.submittedAttemptCount} rate=${percentText(participation.participationRate)}`,
  );
  lines.push('--- 2. Score Distribution (teacher review) ---');
  lines.push(
    `reviewed=${score.reviewedCount} unreviewed=${score.unreviewedCount} scored=${score.scoredCount} ` +
      `avg=${score.averageScore} min=${score.minScore} max=${score.maxScore}`,
  );
  for (const bucket of score.buckets || []) lines.push(`  ${bucket.label}: ${bucket.count}`);
  lines.push('--- 3. Item Accuracy ---');
  for (const item of items.slice(0, 16)) {
    lines.push(
      `  item#${item.seqNo} attempts=${item.attempts} reviewed=${item.reviewedCount} correct=${item.correctCount} ` +
        `acc=${percentText(item.accuracy)} avg=${item.averageScore}`,
    );
  }
  lines.push('--- 4. Knowledge Points ---');
  for (const point of points.slice(0, 16)) {
    lines.push(
      `  kp${point.knowledgePointId || '-'} attempts=${point.attempts} diffs=${point.diffCount} ` +
        `accuracy=${percentText(point.accuracy)} level=${point.level}`,
    );
  }
  lines.push('--- Typical Errors (machine diff, list only) ---');
  for (const error of (stats.typicalErrors || []).slice(0, 8)) {
    lines.push(`  ${error.pattern}: count=${error.count}`);
  }
  lines.push('--- Granularity Hint (blocking=false) ---');
  lines.push(
    `threshold=${hints.thresholdPercent} comparisons=${hints.submittedCount} exceeded=${hints.exceededCount} ` +
      `avg=${hints.averageDiffPercent}`,
  );

  const visible = lines.slice(0, 56);
  const stream = visible
    .map((line, index) => `BT /F1 9 Tf 36 ${806 - index * 13} Td (${pdfText(line)}) Tj ET`)
    .join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> ' +
      '/Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += object;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

module.exports = { renderStatsCsv, renderStatsPdf, csvField, percentText };
