'use strict';

/**
 * tests/db/bootstrap-guard.test.js —— 测试库护栏（库名强校验 / 凭据缺口 / 服务端版本与 sql_mode）
 * （qa-verify 所有）
 *
 * 依据：docs/specs/qa-verify.md §3「独立测试库」「MySQL 版本与模式校验」「凭据缺失策略」、§4 P1 验收标志。
 * 本文件不连接数据库（纯校验 + 子进程退出码），可在无凭据环境运行；
 * 但护栏本身属于「不通过就不得宣称通过」的门禁：子进程必须非 0 退出并打印固定文案。
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const env = require('../config/env');

const BOOTSTRAP_PATH = path.join(env.TESTS_DIR, 'db', 'bootstrap.js');
const MISSING_ENV_FILE = path.join(env.TESTS_DIR, '.no-such-env-file-for-credential-guard-test');

function runBootstrap(envOverrides) {
  const childEnv = {
    ...process.env,
    LAAS_TEST_ENV: MISSING_ENV_FILE,
    ...envOverrides,
  };
  return spawnSync(process.execPath, [BOOTSTRAP_PATH], {
    cwd: env.REPO_ROOT,
    env: childEnv,
    encoding: 'utf8',
    timeout: 60000,
  });
}

describe('测试库护栏：库名强校验（assertSafeTestDbName）', () => {
  test('默认值 argument_annotator_v2_test 合法', () => {
    assert.equal(env.assertSafeTestDbName('argument_annotator_v2_test'), 'argument_annotator_v2_test');
    assert.equal(env.DEFAULT_TEST_DB_NAME, 'argument_annotator_v2_test');
  });

  test('拒绝受保护库 argument_annotator / argument_annotator_v2', () => {
    for (const name of ['argument_annotator', 'argument_annotator_v2']) {
      assert.throws(
        () => env.assertSafeTestDbName(name),
        (err) => err.name === 'ConfigError' && /受保护库/.test(err.message),
        `应拒绝 ${name}`,
      );
    }
  });

  test('拒绝非 _test 后缀、空库名与非法字符', () => {
    assert.throws(
      () => env.assertSafeTestDbName('laas_scratch'),
      (err) => err.code === 'DB_NAME_MISSING_TEST_SUFFIX',
    );
    assert.throws(() => env.assertSafeTestDbName(''), (err) => err.code === 'DB_NAME_EMPTY');
    assert.throws(
      () => env.assertSafeTestDbName('argument_annotator_v2_test; DROP DATABASE x'),
      (err) => err.code === 'DB_NAME_ILLEGAL_CHARS',
    );
  });

  test('拒绝与开发者环境变量 DB_NAME 相同的库名', () => {
    const previous = process.env.DB_NAME;
    process.env.DB_NAME = 'argument_annotator_v2_test';
    try {
      assert.throws(
        () => env.assertSafeTestDbName('argument_annotator_v2_test'),
        (err) => err.code === 'DB_NAME_EQUALS_DEV_DB_NAME',
      );
    } finally {
      if (previous === undefined) delete process.env.DB_NAME;
      else process.env.DB_NAME = previous;
    }
  });
});

describe('测试库护栏：服务端版本 / sql_mode 校验（evaluateMysqlServer）', () => {
  const strictMode =
    'ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

  test('MySQL 8.4.9 + STRICT_TRANS_TABLES 通过（CI 目标版本）', () => {
    const result = env.evaluateMysqlServer({
      version: '8.4.9',
      versionComment: 'MySQL Community Server - GPL',
      sqlMode: strictMode,
    });
    assert.equal(result.ok, true, result.errors.join('; '));
  });

  test('MySQL 26.7.0 + STRICT_TRANS_TABLES 通过（本机 3306 实例，≥ 8.0.16）', () => {
    const result = env.evaluateMysqlServer({
      version: '26.7.0',
      versionComment: 'MySQL Community Server - GPL',
      sqlMode: strictMode,
    });
    assert.equal(result.ok, true, result.errors.join('; '));
  });

  test('拒绝 < 8.0.16（8.0.15 / 5.7.44）：CHECK 与 STORED 生成列不生效', () => {
    for (const version of ['8.0.15', '5.7.44']) {
      const result = env.evaluateMysqlServer({
        version,
        versionComment: 'MySQL Community Server - GPL',
        sqlMode: strictMode,
      });
      assert.equal(result.ok, false);
      assert.match(result.errors.join('\n'), /CHECK\/STORED 生成列不生效/);
    }
  });

  test('拒绝 MariaDB', () => {
    const result = env.evaluateMysqlServer({
      version: '10.11.6-MariaDB',
      versionComment: 'mariadb.org binary distribution',
      sqlMode: strictMode,
    });
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /MariaDB/);
  });

  test('拒绝 sql_mode 缺少 STRICT_TRANS_TABLES', () => {
    const result = env.evaluateMysqlServer({
      version: '8.4.9',
      versionComment: 'MySQL Community Server - GPL',
      sqlMode: 'ONLY_FULL_GROUP_BY,NO_ENGINE_SUBSTITUTION',
    });
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /STRICT_TRANS_TABLES/);
  });
});

describe('测试库护栏：bootstrap CLI 中止行为（子进程退出码，不 skip）', () => {
  const credentials = {
    TEST_DB_HOST: '127.0.0.1',
    TEST_DB_PORT: '3306',
    TEST_DB_USER: 'laas_dev',
    TEST_DB_PASSWORD: 'placeholder-not-used-because-guard-fails-first',
  };

  test('受保护库名 → 非 0 退出且不连库', () => {
    const result = runBootstrap({ ...credentials, TEST_DB_NAME: 'argument_annotator_v2' });
    assert.notEqual(result.status, 0, `期望非 0 退出，实际 status=${result.status}`);
    assert.match(result.stderr, /受保护库/);
    assert.doesNotMatch(result.stdout, /bootstrap OK/);
  });

  test('库名缺 _test 后缀 → 非 0 退出', () => {
    const result = runBootstrap({ ...credentials, TEST_DB_NAME: 'laas_scratch' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /必须以 "_test" 结尾/);
  });

  test('缺凭据 → 非 0 退出 + GAP-001 固定文案（不 skip、不空跑）', () => {
    const result = runBootstrap({
      TEST_DB_NAME: 'argument_annotator_v2_test',
      TEST_DB_HOST: '',
      TEST_DB_PORT: '',
      TEST_DB_USER: '',
      TEST_DB_PASSWORD: '',
      LAAS_TEST_ENV: MISSING_ENV_FILE,
    });
    assert.notEqual(result.status, 0, `期望非 0 退出，实际 status=${result.status}`);
    assert.match(result.stderr, /\[GAP-001\]\[BLOCKED-CREDENTIALS\]/);
    assert.match(result.stderr, /TEST_DB_HOST/);
    assert.doesNotMatch(result.stdout, /bootstrap OK/);
  });
});
