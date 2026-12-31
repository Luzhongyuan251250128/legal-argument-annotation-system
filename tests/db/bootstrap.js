'use strict';

/**
 * tests/db/bootstrap.js —— 测试库生命周期引导（qa-verify 所有）
 *
 * 用法：
 *   node tests/db/bootstrap.js [--reset] [--with-cache]
 *   npm --prefix tests run db:bootstrap
 *   npm --prefix tests run db:reset
 *
 * 行为（依据 docs/specs/qa-verify.md §3「独立测试库 / MySQL 版本与模式校验 / 凭据缺失策略」）：
 *   1. 读取并强校验 TEST_DB_NAME（默认 argument_annotator_v2_test，必须 *_test 且不是受保护库 / DB_NAME）；
 *   2. 缺凭据立即非 0 退出并打印 GAP-001 固定文案（不 skip、不空跑）；
 *   3. 校验服务端：MySQL ≥ 8.0.16、拒绝 MariaDB、@@sql_mode 含 STRICT_TRANS_TABLES；
 *   4. DROP/CREATE 测试库 → 执行 database/schema_v2.sql（token 替换库名）→ --with-cache 时追加可选缓存表；
 *   5. 断表数 27（--with-cache 为 28）并输出 DDL 源、sha256、MySQL 版本与表数。
 *
 * --reset 与默认行为一致（都重建测试库，仅用于语义显式化）；只触碰通过校验的 *_test 库。
 */

const ddlSource = require('./ddl-source');
const env = require('../config/env');
const dbHelper = require('../helpers/db');

function parseArgs(argv) {
  const flags = { reset: false, withCache: false, help: false };
  for (const arg of argv) {
    if (arg === '--reset') flags.reset = true;
    else if (arg === '--with-cache') flags.withCache = true;
    else if (arg === '--help' || arg === '-h') flags.help = true;
    else if (arg.startsWith('--')) {
      throw new env.ConfigError(`未知参数：${arg}（可用：--reset / --with-cache / --help）`);
    }
  }
  return flags;
}

function usage() {
  return [
    '用法：node tests/db/bootstrap.js [--reset] [--with-cache]',
    '  --reset       显式重建测试库（默认行为也会重建，--reset 仅语义显式化）',
    '  --with-cache  追加 database/schema_v2_optional_cache.sql（27 → 28 表，P4）',
  ].join('\n');
}

function log(line) {
  process.stdout.write(`${line}\n`);
}

async function queryServerInfo(conn) {
  const [rows] = await conn.query(
    'SELECT VERSION() AS version, @@sql_mode AS sqlMode, @@version_comment AS versionComment',
  );
  return rows[0];
}

/** 并发重建同一 *_test 库时可能出现的中断性错误（另一进程 DROP 了库）。 */
function isTransientRebuildError(err) {
  const errno = err && err.errno;
  if (errno === 1049 || errno === 1046) return true;
  return Boolean(err && /Unknown database|No database selected/i.test(String(err.message)));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 重建测试库并执行 DDL。返回引导结果（供 fixtures.js 与 ddl.test.js 复用）。
 * @param {{reset?: boolean, withCache?: boolean, databaseName?: string, quiet?: boolean}} [options]
 */
async function bootstrap(options) {
  const opts = options || {};
  const quiet = opts.quiet === true;
  const say = quiet ? () => {} : log;

  // 1) 库名强校验 + 凭据检查（缺凭据直接抛 CredentialGapError → 非 0 退出）
  const dbName = env.assertSafeTestDbName(opts.databaseName || env.getDbName());
  const cfg = env.requireDbConfig({ forLabel: 'tests/db/bootstrap.js' });

  // 2) DDL 源（缺失即 GAP-005 失败；不维护第二份 DDL）
  const ddl = ddlSource.loadMainDdl({ databaseName: dbName });
  say(`DDL source: ${ddl.relPath} sha256=${ddl.sha256}`);
  const expectedTableCount = opts.withCache
    ? env.EXPECTED_TABLE_COUNT_WITH_CACHE
    : env.EXPECTED_TABLE_COUNT;
  if (ddl.tableNames.length !== env.EXPECTED_TABLE_COUNT) {
    throw new env.ConfigError(
      `DDL 解析出 ${ddl.tableNames.length} 张表，与口径 ${env.EXPECTED_TABLE_COUNT} 张不一致（${ddl.relPath}）。` +
        `请与 db-migration 核对；本次中止，避免以错误 DDL 结果作为验收证据。`,
      'DDL_TABLE_COUNT_MISMATCH',
    );
  }

  const admin = await dbHelper.createAdminConnection();
  let result;
  try {
    // 3) 服务端校验
    const info = await queryServerInfo(admin);
    const evaluation = env.evaluateMysqlServer(info);
    say(
      `MySQL: ${evaluation.version} version_comment="${evaluation.versionComment}" sql_mode=${evaluation.sqlMode}`,
    );
    if (!evaluation.ok) {
      throw new env.ConfigError(
        `服务端校验未通过：\n  - ${evaluation.errors.join('\n  - ')}`,
        'MYSQL_SERVER_REJECTED',
      );
    }

    // 4) 重建测试库（只触碰校验通过的 *_test 库）+ 5) 执行 DDL（含 CREATE DATABASE/USE/SET NAMES 与种子）
    //    注意：同一 *_test 库可能被 db 的 run_constraint_tests.py 等并发重建，
    //    「库被并发删除」类瞬时错误（1049/1046）最多重试 5 次（LAAS_BOOTSTRAP_ATTEMPTS）；断言判定不受重试影响。
    say(
      `bootstrap: database=${dbName} host=${cfg.host} port=${cfg.port} user=${cfg.user} password=${
        cfg.password ? '<set>' : '<empty>'
      } mode=${opts.reset ? 'reset' : 'rebuild'}`,
    );

    const maxAttempts = Math.max(1, Number(process.env.LAAS_BOOTSTRAP_ATTEMPTS || 5));
    let lastError = null;
    for (let attempt = 1; attempt <= maxAttempts && result === undefined; attempt += 1) {
      let conn = null;
      try {
        await admin.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
        await admin.query(
          `CREATE DATABASE \`${dbName}\` DEFAULT CHARACTER SET utf8mb4 DEFAULT COLLATE utf8mb4_unicode_ci`,
        );

        conn = await dbHelper.createMultiStatementConnection(dbName);
        await conn.query(ddl.sql);

        let cacheRelPath = null;
        let cacheSha = null;
        if (opts.withCache) {
          const cacheDdl = ddlSource.loadOptionalCacheDdl({ databaseName: dbName });
          await conn.query(`USE \`${dbName}\``);
          await conn.query(cacheDdl.sql);
          cacheRelPath = cacheDdl.relPath;
          cacheSha = cacheDdl.sha256;
          say(`DDL source (optional cache): ${cacheRelPath} sha256=${cacheSha}`);
        }

        // 6) 断表数
        const tables = await dbHelper.listTables(conn, dbName);
        if (tables.length !== expectedTableCount) {
          throw new env.ConfigError(
            `建表后表数 ${tables.length} ≠ 期望 ${expectedTableCount}（database=${dbName}）。实际表：${tables.join(', ')}`,
            'TABLE_COUNT_MISMATCH',
          );
        }

        // 7) 种子快照（用于输出与冒烟确认）
        const seed = {
          users: await dbHelper.countRows(conn, 'users'),
          adminId: null,
          guidelineVersions: await dbHelper.countRows(conn, 'guideline_versions'),
          guidelineId: null,
          elementTypes: await dbHelper.countRows(conn, 'guideline_element_types'),
          relationTypes: await dbHelper.countRows(conn, 'guideline_relation_types'),
        };
        const [adminRows] = await conn.query(
          "SELECT id, username FROM users WHERE username = 'admin' LIMIT 1",
        );
        seed.adminId = adminRows.length ? Number(adminRows[0].id) : null;
        const [guideRows] = await conn.query(
          "SELECT id, version_no, status FROM guideline_versions ORDER BY id LIMIT 1",
        );
        seed.guidelineId = guideRows.length ? Number(guideRows[0].id) : null;
        seed.guidelineVersionNo = guideRows.length ? guideRows[0].version_no : null;
        seed.guidelineStatus = guideRows.length ? guideRows[0].status : null;

        result = {
          database: dbName,
          ddlSource: ddl.relPath,
          ddlSha256: ddl.sha256,
          cacheDdlSource: cacheRelPath,
          cacheDdlSha256: cacheSha,
          mysqlVersion: evaluation.version,
          versionComment: evaluation.versionComment,
          sqlMode: evaluation.sqlMode,
          tableCount: tables.length,
          tables,
          seed,
          reset: Boolean(opts.reset),
          attempts: attempt,
        };
        say(
          `bootstrap OK database=${dbName} tables=${tables.length}/${expectedTableCount} ` +
            `seed: users=${seed.users} admin#${seed.adminId} guideline#${seed.guidelineId}(${seed.guidelineVersionNo}/${seed.guidelineStatus}) ` +
            `element_types=${seed.elementTypes} relation_types=${seed.relationTypes}` +
            (attempt > 1 ? ` attempts=${attempt}` : ''),
        );
      } catch (err) {
        lastError = err;
        if (!isTransientRebuildError(err) || attempt >= maxAttempts) throw err;
        say(
          `bootstrap retry ${attempt + 1}/${maxAttempts}：测试库被并发重建（${err.code || err.message}），稍后重试。`,
        );
        await sleep(400 * attempt);
      } finally {
        if (conn) await conn.end().catch(() => {});
      }
    }
    if (result === undefined && lastError) throw lastError;
  } finally {
    await admin.end().catch(() => {});
  }
  return result;
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  if (flags.help) {
    log(usage());
    return 0;
  }
  try {
    await bootstrap({ reset: flags.reset, withCache: flags.withCache });
    return 0;
  } catch (err) {
    process.stderr.write(`[bootstrap] FAILED ${err.name}: ${err.message}\n`);
    return 1;
  }
}

if (require.main === module) {
  main().then((code) => {
    process.exitCode = code;
  });
}

module.exports = { bootstrap, parseArgs, usage };
