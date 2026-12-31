'use strict';

/**
 * tests/config/env.js —— 测试环境配置、测试库名强校验与凭据缺口策略（qa-verify 所有）
 *
 * 依据：docs/specs/qa-verify.md §3「独立测试库 / 凭据缺失策略 / MySQL 版本与模式校验」、§7 K5/K10。
 *
 * 硬约束：
 * 1. 测试库名默认 `argument_annotator_v2_test`，必须以 `_test` 结尾，且不得等于
 *    `argument_annotator`、`argument_annotator_v2` 或开发者环境变量 `DB_NAME`；
 *    任何 CREATE/DROP DATABASE、TRUNCATE 只允许作用于通过校验的库。
 * 2. 缺凭据时立即抛错（非 0 退出 + 固定文案 + GAP-001），禁止 skip / 空跑充通过。
 * 3. 本文件与任何脚本都不打印密码；只输出 host/port/user/database。
 * 4. 凭据只来自环境变量或本地被忽略的 tests/.env（.gitignore 已忽略 .env）。
 */

const fs = require('node:fs');
const path = require('node:path');

const TESTS_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(TESTS_DIR, '..');
const REPO_ROOT_POSIX = REPO_ROOT.split(path.sep).join('/');

const DEFAULT_TEST_DB_NAME = 'argument_annotator_v2_test';
const PROTECTED_DB_NAMES = Object.freeze(['argument_annotator', 'argument_annotator_v2']);
const REQUIRED_DB_NAME_SUFFIX = '_test';
const DB_NAME_PATTERN = /^[A-Za-z0-9_]+$/;

const MIN_MYSQL_VERSION = '8.0.16';
const REQUIRED_SQL_MODE_TOKEN = 'STRICT_TRANS_TABLES';

/** 测试进程注入的 JWT 密钥（仅测试环境，非生产配置）。 */
const TEST_JWT_SECRET = 'qa-verify-test-jwt-secret-not-for-production';

const IDEMPOTENCY_SCOPES_NOTE =
  '见 tests/helpers/assert.js 与 §2.5-E（7 scope），本文件仅做环境配置。';

/** 缺凭据时的固定文案前缀（GAP-001）。 */
const CREDENTIAL_GAP_TAG = '[GAP-001][BLOCKED-CREDENTIALS]';

class ConfigError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'ConfigError';
    this.code = code || 'CONFIG_ERROR';
  }
}

class CredentialGapError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CredentialGapError';
    this.code = 'GAP-001';
    this.gap = 'GAP-001';
  }
}

class DdlGapError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DdlGapError';
    this.code = 'GAP-005';
    this.gap = 'GAP-005';
  }
}

/**
 * 读取被忽略的本地 .env（默认 tests/.env，可用 LAAS_TEST_ENV 指向其他文件）。
 * 不覆盖已存在的 process.env（CI / 显式环境变量优先）；不打印任何值。
 */
function loadDotEnv(file) {
  const target = file || process.env.LAAS_TEST_ENV || path.join(TESTS_DIR, '.env');
  if (!fs.existsSync(target)) return { loaded: false, file: target, keys: [] };
  const text = fs.readFileSync(target, 'utf8');
  const keys = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (process.env[key] === undefined) {
      process.env[key] = value;
      keys.push(key);
    }
  }
  return { loaded: true, file: target, keys };
}

loadDotEnv();

function normalizeDbName(name) {
  return String(name === undefined || name === null ? '' : name).trim();
}

/**
 * 测试库名强校验。返回合法的测试库名；不合规抛 ConfigError（调用方据此非 0 退出）。
 */
function assertSafeTestDbName(name) {
  const candidate = normalizeDbName(name);
  if (!candidate) {
    throw new ConfigError(
      `测试库名为空，拒绝继续。请设置 TEST_DB_NAME（默认 ${DEFAULT_TEST_DB_NAME}）。`,
      'DB_NAME_EMPTY',
    );
  }
  if (!DB_NAME_PATTERN.test(candidate)) {
    throw new ConfigError(
      `测试库名 "${candidate}" 含非法字符（只允许字母/数字/下划线），拒绝继续。`,
      'DB_NAME_ILLEGAL_CHARS',
    );
  }
  const devDbName = normalizeDbName(process.env.DB_NAME);
  if (PROTECTED_DB_NAMES.includes(candidate)) {
    throw new ConfigError(
      `测试库名 "${candidate}" 是受保护库（${PROTECTED_DB_NAMES.join(' / ')}），禁止对其实施建表/清空/删除。`,
      'DB_NAME_PROTECTED',
    );
  }
  if (devDbName && candidate === devDbName) {
    throw new ConfigError(
      `测试库名 "${candidate}" 等于开发者环境变量 DB_NAME，拒绝继续（测试库必须与开发库隔离）。`,
      'DB_NAME_EQUALS_DEV_DB_NAME',
    );
  }
  if (!candidate.endsWith(REQUIRED_DB_NAME_SUFFIX)) {
    throw new ConfigError(
      `测试库名 "${candidate}" 必须以 "${REQUIRED_DB_NAME_SUFFIX}" 结尾，拒绝继续。`,
      'DB_NAME_MISSING_TEST_SUFFIX',
    );
  }
  return candidate;
}

function getDbName() {
  return assertSafeTestDbName(process.env.TEST_DB_NAME || DEFAULT_TEST_DB_NAME);
}

function getCredentialState() {
  const state = {
    host: normalizeDbName(process.env.TEST_DB_HOST),
    port: normalizeDbName(process.env.TEST_DB_PORT) || '3306',
    user: normalizeDbName(process.env.TEST_DB_USER),
    password: process.env.TEST_DB_PASSWORD === undefined ? '' : String(process.env.TEST_DB_PASSWORD),
  };
  const missing = [];
  if (!state.host) missing.push('TEST_DB_HOST');
  if (!normalizeDbName(process.env.TEST_DB_PORT)) missing.push('TEST_DB_PORT');
  if (!state.user) missing.push('TEST_DB_USER');
  if (!state.password) missing.push('TEST_DB_PASSWORD');
  return { ...state, missing };
}

/**
 * 取（非含密码打印的）连接配置。缺凭据时抛 CredentialGapError（固定文案，含 GAP-001）。
 * @param {{forLabel?: string, requireCredentials?: boolean}} [options]
 */
function requireDbConfig(options) {
  const opts = options || {};
  const forLabel = opts.forLabel || 'tests';
  if (opts.requireCredentials === false) {
    return buildConfig();
  }
  const state = getCredentialState();
  if (state.missing.length > 0) {
    throw new CredentialGapError(
      [
        `${CREDENTIAL_GAP_TAG} 缺少测试库凭据：${state.missing.join(', ')}。`,
        `调用方：${forLabel}`,
        '已暂停：ddl 建库/bootstrap、test:db、test:integration、test:e2e、fixtures loader。',
        '需要：TEST_DB_HOST / TEST_DB_PORT / TEST_DB_USER / TEST_DB_PASSWORD（MySQL ≥ 8.0.16，拒绝 MariaDB），',
        '并提供 TEST_DB_NAME（默认 argument_annotator_v2_test，必须以 _test 结尾）。',
        '凭据仅走环境变量或本地被忽略的 tests/.env；本脚本不以 skip 或空跑充通过。',
        '见 tests/GAPS.md GAP-001。',
      ].join('\n'),
    );
  }
  return buildConfig();
}

function buildConfig() {
  const dbName = getDbName();
  const state = getCredentialState();
  return {
    host: state.host || '127.0.0.1',
    port: Number(state.port || 3306),
    user: state.user,
    password: state.password,
    database: dbName,
    charset: 'utf8mb4',
    multipleStatements: true,
  };
}

/** 打印用摘要：绝不包含密码。 */
function describeDbConfig(config) {
  const c = config || buildConfig();
  return `host=${c.host} port=${c.port} user=${c.user} database=${c.database} password=${
    c.password ? '<set>' : '<empty>'
  }`;
}

function getBaseUrl() {
  return (process.env.TEST_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
}

/**
 * 解析 MySQL 版本字符串（如 "8.4.9" / "26.7.0" / "8.0.36-..."）；无法解析返回 null。
 */
function parseMysqlVersion(versionString) {
  if (typeof versionString !== 'string') return null;
  const match = versionString.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return {
    raw: versionString,
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

function toVersionParts(value) {
  if (value && typeof value === 'object' && 'major' in value && 'minor' in value) return value;
  return parseMysqlVersion(value);
}

function compareVersions(a, b) {
  const pa = toVersionParts(a);
  const pb = toVersionParts(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  return 0;
}

/**
 * 校验服务端：拒绝 MariaDB / < 8.0.16，要求 sql_mode 含 STRICT_TRANS_TABLES。
 * 纯函数，便于单点复用与报告（bootstrap 调用）。
 * @returns {{ok:boolean, errors:string[], version:string, versionComment:string, sqlMode:string}}
 */
function evaluateMysqlServer(info) {
  const version = String((info && info.version) || '');
  const versionComment = String((info && info.versionComment) || '');
  const sqlMode = String((info && info.sqlMode) || '');
  const errors = [];

  if (/mariadb/i.test(version) || /mariadb/i.test(versionComment)) {
    errors.push(
      `服务端为 MariaDB（version="${version}" version_comment="${versionComment}"），本测试套件拒绝 MariaDB（CHECK/STORED 生成列语义不同）。`,
    );
  }

  const parsed = parseMysqlVersion(version);
  const min = parseMysqlVersion(MIN_MYSQL_VERSION);
  if (!parsed) {
    errors.push(`无法解析 MySQL 版本 "${version}"。`);
  } else if (!/mariadb/i.test(version) && compareVersions(parsed, min) < 0) {
    errors.push(
      `MySQL 版本 ${version} < ${MIN_MYSQL_VERSION}：CHECK/STORED 生成列不生效，不能作为验收结果。`,
    );
  }

  const sqlModeTokens = sqlMode
    .split(',')
    .map((token) => token.trim())
    .filter(Boolean);
  if (!sqlModeTokens.includes(REQUIRED_SQL_MODE_TOKEN)) {
    errors.push(
      `@@sql_mode 缺少 ${REQUIRED_SQL_MODE_TOKEN}（当前 sql_mode="${sqlMode || '<empty>'}"）；strict 缺失会导致无默认 NOT NULL 列不报 1364，负例误过，故中止。`,
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    version: version || '<unknown>',
    versionComment,
    sqlMode,
  };
}

/** DDL 唯一真源与可选缓存表（spec §3「DDL 源」）。 */
const DDL_SOURCE_RELPATH = 'database/schema_v2.sql';
const DDL_OPTIONAL_CACHE_RELPATH = 'database/schema_v2_optional_cache.sql';
/** P4 教学物理表 DDL（15 张 teaching_*，附录 B 27/28 表之外；db-migration 交付）。 */
const DDL_TEACHING_SOURCE_RELPATH = 'database/teaching_schema.sql';
const EXPECTED_TEACHING_TABLE_COUNT = 15;
const EXPECTED_TABLE_COUNT = 27;
const EXPECTED_TABLE_COUNT_WITH_CACHE = 28;
const DDL_DATABASE_TOKEN = 'argument_annotator_v2';

/** 夹具与约束脚本唯一归属（database-migration 所有，qa 只读/调用）。 */
const FIXTURES_DIR_RELPATH = 'database/fixtures';
const FIXTURE_SEED_FILE = '00_seed_base.sql';
const CONSTRAINT_TEST_SCRIPT_RELPATH = 'database/fixtures/run_constraint_tests.py';

module.exports = {
  TESTS_DIR,
  REPO_ROOT,
  REPO_ROOT_POSIX,
  DEFAULT_TEST_DB_NAME,
  PROTECTED_DB_NAMES,
  REQUIRED_DB_NAME_SUFFIX,
  MIN_MYSQL_VERSION,
  REQUIRED_SQL_MODE_TOKEN,
  TEST_JWT_SECRET,
  CREDENTIAL_GAP_TAG,
  IDEMPOTENCY_SCOPES_NOTE,
  DDL_SOURCE_RELPATH,
  DDL_OPTIONAL_CACHE_RELPATH,
  DDL_TEACHING_SOURCE_RELPATH,
  EXPECTED_TEACHING_TABLE_COUNT,
  EXPECTED_TABLE_COUNT,
  EXPECTED_TABLE_COUNT_WITH_CACHE,
  DDL_DATABASE_TOKEN,
  FIXTURES_DIR_RELPATH,
  FIXTURE_SEED_FILE,
  CONSTRAINT_TEST_SCRIPT_RELPATH,
  ConfigError,
  CredentialGapError,
  DdlGapError,
  loadDotEnv,
  assertSafeTestDbName,
  getDbName,
  getCredentialState,
  requireDbConfig,
  buildConfig,
  describeDbConfig,
  getBaseUrl,
  parseMysqlVersion,
  compareVersions,
  evaluateMysqlServer,
};
