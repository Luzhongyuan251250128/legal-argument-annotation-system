'use strict';

/**
 * tests/helpers/db.js —— 测试库连接、只读断言工具与受保护库元数据快照（qa-verify 所有）
 *
 * 依据：docs/specs/qa-verify.md §2.4（DB 层断言）、§5、§8「明确不做的事」。
 * 约束：
 * - 只连接通过 env.assertSafeTestDbName 校验的 *_test 库（默认 argument_annotator_v2_test）；
 * - 不连接、不查询开发/生产库 argument_annotator、argument_annotator_v2 的表数据；
 *   对这两个库只允许通过 information_schema 读元数据做「未被触碰」快照比对；
 * - 不执行 database/reset.sql。
 */

const mysql = require('mysql2/promise');

const env = require('../config/env');

const SEED_TABLES = Object.freeze([
  'users',
  'guideline_versions',
  'guideline_element_types',
  'guideline_relation_types',
]);

/** 不含 database 的管理连接（用于 CREATE/DROP DATABASE 与服务端校验）。 */
async function createAdminConnection() {
  const cfg = env.requireDbConfig({ forLabel: 'tests/helpers/db#admin' });
  return mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    charset: 'utf8mb4',
    timezone: 'Z',
    multipleStatements: false,
  });
}

/** 允许多语句的连接（仅 bootstrap 执行 DDL 用；测试断言连接不用多语句）。 */
async function createMultiStatementConnection(database) {
  const cfg = env.requireDbConfig({ forLabel: 'tests/helpers/db#ddl' });
  return mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: database || cfg.database,
    charset: 'utf8mb4',
    timezone: 'Z',
    multipleStatements: true,
  });
}

/** 测试库连接池（校验库名后创建）。 */
function createPool(overrides) {
  const cfg = env.requireDbConfig({ forLabel: 'tests/helpers/db#pool' });
  const pool = mysql.createPool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    waitForConnections: true,
    connectionLimit: 5,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: false,
    multipleStatements: false,
    ...(overrides || {}),
  });
  return pool;
}

async function closePool(pool) {
  if (pool && typeof pool.end === 'function') await pool.end();
}

/**
 * 「可重绑定」连接池代理（L2/L3 用）：每条用例重建测试库（DROP/CREATE DATABASE）后，
 * 旧连接上的默认库失效（ER_BAD_DB_ERROR 1049），因此进程内 app 必须持有代理池，
 * 由用例在每次 setup() 后 `use(newPool)` 换绑到底层真实 mysql2 pool。
 *
 * 仅暴露 app/kernel 需要的 `query`/`execute`/`getConnection`/`end`；未绑定时给出明确错误，
 * 不会静默连到其他库。
 */
function createResettablePool() {
  let current = null;
  const assertBound = () => {
    if (!current) {
      throw new env.ConfigError(
        '可重绑定测试连接池尚未绑定真实池：请先调用 harness.setup(基线)（见 tests/helpers/case.js）。',
        'POOL_NOT_BOUND',
      );
    }
    return current;
  };
  const pool = {
    query(...args) {
      return assertBound().query(...args);
    },
    execute(...args) {
      return assertBound().execute(...args);
    },
    getConnection(...args) {
      return assertBound().getConnection(...args);
    },
    end(...args) {
      return current ? current.end(...args) : Promise.resolve();
    },
  };
  return {
    pool,
    use(nextPool) {
      current = nextPool || null;
    },
    get current() {
      return current;
    },
  };
}

/** 测试库现有表名（information_schema，按名称排序）。 */
async function listTables(conn, database) {
  const dbName = env.assertSafeTestDbName(database || env.getDbName());
  const [rows] = await conn.query(
    'SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME',
    [dbName],
  );
  return rows.map((row) => row.name);
}

async function tableCount(conn, database) {
  const tables = await listTables(conn, database);
  return tables.length;
}

/** 单表行数（表名来自内部常量/清单，不接受外部拼接）。 */
async function countRows(conn, table, whereSql, params) {
  const safeTable = String(table).replace(/[^A-Za-z0-9_]/g, '');
  if (!safeTable) throw new Error('countRows: 表名非法');
  const where = whereSql ? ` WHERE ${whereSql}` : '';
  const [rows] = await conn.query(`SELECT COUNT(*) AS c FROM \`${safeTable}\`${where}`, params || []);
  return Number(rows[0].c);
}

async function fetchRows(conn, sql, params) {
  const [rows] = await conn.query(sql, params || []);
  return rows;
}

/** 测试库 users 回读（夹具口令不改动；用于避免用户名硬编码）。 */
async function readUsers(conn) {
  const rows = await fetchRows(
    conn,
    'SELECT id, username, roles, can_export FROM users ORDER BY id',
  );
  const byId = new Map();
  const byUsername = new Map();
  for (const row of rows) {
    let roles = row.roles;
    if (typeof roles === 'string') {
      try {
        roles = JSON.parse(roles);
      } catch (_e) {
        roles = [];
      }
    }
    const entry = { id: Number(row.id), username: row.username, roles: roles || [], canExport: Number(row.can_export) };
    byId.set(entry.id, entry);
    byUsername.set(entry.username, entry);
  }
  return { rows, byId, byUsername };
}

/**
 * 清空测试库业务表（保留种子表）。仅作用于校验后的 *_test 库；
 * 用例清理优先使用 tests/db/fixtures.js 的 cleanup()（重建库），本函数用于局部清理。
 */
async function truncateBusinessTables(conn, options) {
  const dbName = env.assertSafeTestDbName((options && options.database) || env.getDbName());
  const keep = new Set((options && options.keep) || SEED_TABLES);
  const tables = (await listTables(conn, dbName)).filter((name) => !keep.has(name));
  if (tables.length === 0) return [];
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const table of tables) {
      await conn.query(`TRUNCATE TABLE \`${table}\``);
    }
  } finally {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  }
  return tables;
}

/**
 * 受保护库（argument_annotator / argument_annotator_v2）的只读元数据快照。
 * 只读 information_schema，不连接、不查询这两个库的表内容。
 */
async function snapshotProtectedSchemas(conn) {
  const placeholders = env.PROTECTED_DB_NAMES.map(() => '?').join(', ');
  const [rows] = await conn.query(
    `SELECT TABLE_SCHEMA AS schemaName, TABLE_NAME AS tableName, TABLE_ROWS AS tableRows, DATA_LENGTH AS dataLength
       FROM information_schema.TABLES
      WHERE TABLE_SCHEMA IN (${placeholders})
      ORDER BY TABLE_SCHEMA, TABLE_NAME`,
    env.PROTECTED_DB_NAMES,
  );
  return rows.map((row) => ({
    schemaName: row.schemaName,
    tableName: row.tableName,
    tableRows: Number(row.tableRows || 0),
    dataLength: Number(row.dataLength || 0),
  }));
}

/** 差异描述（用于「未被触碰」断言失败时的最小证据）。 */
function diffSnapshots(before, after) {
  const key = (item) => `${item.schemaName}.${item.tableName}`;
  const beforeMap = new Map(before.map((item) => [key(item), item]));
  const afterMap = new Map(after.map((item) => [key(item), item]));
  const diffs = [];
  for (const [k, v] of beforeMap) {
    if (!afterMap.has(k)) {
      diffs.push(`移除: ${k}`);
      continue;
    }
    const a = afterMap.get(k);
    if (a.tableRows !== v.tableRows || a.dataLength !== v.dataLength) {
      diffs.push(
        `变化: ${k} table_rows ${v.tableRows}→${a.tableRows} data_length ${v.dataLength}→${a.dataLength}`,
      );
    }
  }
  for (const k of afterMap.keys()) {
    if (!beforeMap.has(k)) diffs.push(`新增: ${k}`);
  }
  return diffs;
}

module.exports = {
  SEED_TABLES,
  createAdminConnection,
  createMultiStatementConnection,
  createPool,
  closePool,
  createResettablePool,
  listTables,
  tableCount,
  countRows,
  fetchRows,
  readUsers,
  truncateBusinessTables,
  snapshotProtectedSchemas,
  diffSnapshots,
};
