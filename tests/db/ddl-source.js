'use strict';

/**
 * tests/db/ddl-source.js —— DDL 唯一真源读取与库名 token 替换（qa-verify 所有）
 *
 * 依据：docs/specs/qa-verify.md §3「DDL 源」、§5 文件组织。
 * - 唯一正式源：database/schema_v2.sql（字面 token `argument_annotator_v2` → 当前测试库名）；
 *   缺失即失败并记 GAP-005（不再使用 `设计文档/_gen/_ddl_check.sql` 过渡分支）。
 * - 可选缓存：database/schema_v2_optional_cache.sql（P4，27 → 28 表）。
 * - 不维护第二份 DDL；本模块只读取、替换库名、解析表名与校验哈希。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const env = require('../config/env');

/** 去注释后的 SQL 文本（`--` 行注释与块注释）；仅用于解析表名，不用于执行。 */
function stripSqlComments(sql) {
  return String(sql)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split(/\r?\n/)
    .map((line) => {
      const idx = line.indexOf('--');
      return idx >= 0 ? line.slice(0, idx) : line;
    })
    .join('\n');
}

/** 从 DDL 文本中解析真实建表名（自动忽略注释掉的表，如可选缓存表）。 */
function extractTableNames(sql) {
  const body = stripSqlComments(sql);
  const names = [];
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?([A-Za-z0-9_]+)`?/gi;
  let match = re.exec(body);
  while (match) {
    names.push(match[1]);
    match = re.exec(body);
  }
  return names;
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function relPosix(absPath) {
  return path.relative(env.REPO_ROOT, absPath).split(path.sep).join('/');
}

function readDdlFile(relPath) {
  const absPath = path.join(env.REPO_ROOT, relPath);
  if (!fs.existsSync(absPath)) {
    throw new env.DdlGapError(
      `[GAP-005][BLOCKED-DB] 缺少 DDL 真源 ${relPath}（应由 db-migration 交付）；` +
        '本测试套件不维护第二份 DDL，也不使用 设计文档/_gen/_ddl_check.sql 作为运行来源。',
    );
  }
  return { absPath, relPath: relPosix(absPath), text: fs.readFileSync(absPath, 'utf8') };
}

/**
 * 把 DDL 中的字面库名 token 替换为当前测试库名（校验后的 *_test 库）。
 * 替换后若仍出现受保护库名 token 则直接报错，避免误触 argument_annotator(_v2)。
 */
function replaceDatabaseToken(sql, databaseName) {
  const dbName = env.assertSafeTestDbName(databaseName);
  const tokenRe = new RegExp(`\\b${env.DDL_DATABASE_TOKEN}\\b`, 'g');
  const replaced = String(sql).replace(tokenRe, dbName);
  const leftover = stripSqlComments(replaced).match(new RegExp(`\\b${env.DDL_DATABASE_TOKEN}\\b`));
  if (leftover) {
    throw new env.ConfigError(
      `DDL 库名 token 替换后仍存在受保护库名 "${env.DDL_DATABASE_TOKEN}"，拒绝执行（库名：${dbName}）。`,
      'DDL_TOKEN_LEFTOVER',
    );
  }
  return replaced;
}

/**
 * 读取主 DDL 源（database/schema_v2.sql）：返回来源、sha256、替换库名后的 SQL 与表名清单。
 * @param {{databaseName: string}} options
 */
function loadMainDdl(options) {
  const databaseName = env.assertSafeTestDbName(options && options.databaseName);
  const file = readDdlFile(env.DDL_SOURCE_RELPATH);
  const sql = file.text;
  const tableNames = extractTableNames(sql);
  return {
    relPath: file.relPath,
    absPath: file.absPath,
    sha256: sha256Hex(file.text),
    sqlOriginal: sql,
    sql: replaceDatabaseToken(sql, databaseName),
    tableNames,
    transition: false,
  };
}

/**
 * 读取可选缓存 DDL（database/schema_v2_optional_cache.sql，P4）：不含 CREATE DATABASE/USE。
 * @param {{databaseName: string}} options
 */
function loadOptionalCacheDdl(options) {
  const databaseName = env.assertSafeTestDbName(options && options.databaseName);
  const file = readDdlFile(env.DDL_OPTIONAL_CACHE_RELPATH);
  const tableNames = extractTableNames(file.text);
  return {
    relPath: file.relPath,
    absPath: file.absPath,
    sha256: sha256Hex(file.text),
    sql: replaceDatabaseToken(file.text, databaseName),
    tableNames,
  };
}

module.exports = {
  stripSqlComments,
  extractTableNames,
  sha256Hex,
  readDdlFile,
  replaceDatabaseToken,
  loadMainDdl,
  loadOptionalCacheDdl,
};
