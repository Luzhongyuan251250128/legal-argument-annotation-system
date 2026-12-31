'use strict';

/**
 * tests/unit/kernel/tx.test.js —— T2 kernel/tx（事务、幂等、requestHash、乐观锁）
 * 依据：docs/specs/kernel-domain.md §3.2、§5；KD-Q1 §1.2；KD-Q4 §4.1。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

const {
  createTxKernel,
  assertIdempotencyKey,
  requestHash,
  canonicalStringify,
  assertVersion,
  IDEMPOTENCY_SCOPES,
  scopeKeyOf,
  IDEMPOTENCY_SCOPE_KEY_FIELDS,
} = require('../../../server/kernel/tx');
const { DomainError } = require('../../../server/kernel/http');

const HASH_64 = /^[0-9a-f]{64}$/;

function createFakePool(options = {}) {
  const calls = { getConnection: 0, begin: 0, commit: 0, rollback: 0, release: 0 };
  const conn = {
    query: options.query || (async () => [[]]),
    async beginTransaction() {
      calls.begin += 1;
      if (options.beginError) throw options.beginError;
    },
    async commit() {
      calls.commit += 1;
      if (options.commitError) throw options.commitError;
    },
    async rollback() {
      calls.rollback += 1;
      if (options.rollbackError) throw options.rollbackError;
    },
    release() {
      calls.release += 1;
      if (options.releaseError) throw options.releaseError;
    },
  };
  const pool = {
    async getConnection() {
      calls.getConnection += 1;
      if (options.getConnectionError) throw options.getConnectionError;
      return conn;
    },
  };
  return { pool, conn, calls };
}

test('createTxKernel 入参校验：缺 pool.getConnection → TypeError', () => {
  assert.throws(() => createTxKernel(null), TypeError);
  assert.throws(() => createTxKernel({}), TypeError);
});

test('withTransaction: 成功 → COMMIT、finally release、返回结果；不暴露 pool', async () => {
  const { pool, calls } = createFakePool();
  const kernel = createTxKernel(pool);
  assert.deepEqual(Object.keys(kernel).sort(), ['idempotencyStore', 'withTransaction']);
  assert.equal('pool' in kernel, false);

  const result = await kernel.withTransaction(async (tx) => ({ ok: true, data: { tx: Boolean(tx) } }));
  assert.deepEqual(result, { ok: true, data: { tx: true } });
  assert.equal(calls.begin, 1);
  assert.equal(calls.commit, 1);
  assert.equal(calls.rollback, 0);
  assert.equal(calls.release, 1);
});

test('withTransaction: 回调抛错 → ROLLBACK、原样重抛、release', async () => {
  const { pool, calls } = createFakePool();
  const kernel = createTxKernel(pool);
  const boom = new DomainError(409, 'CONFLICT_PENDING_ITEMS');

  await assert.rejects(
    () =>
      kernel.withTransaction(async () => {
        throw boom;
      }),
    (err) => err === boom
  );
  assert.equal(calls.commit, 0);
  assert.equal(calls.rollback, 1);
  assert.equal(calls.release, 1);
});

test('withTransaction: 返回 ok:false → ROLLBACK 且不抛，返回该 result', async () => {
  const { pool, calls } = createFakePool();
  const kernel = createTxKernel(pool);
  const failure = { ok: false, httpStatus: 422, code: 422, bizCode: 'VALIDATION_OVERLAP', message: '', data: null, traceId: '' };

  const result = await kernel.withTransaction(async () => failure);
  assert.equal(result, failure);
  assert.equal(calls.commit, 0);
  assert.equal(calls.rollback, 1);
  assert.equal(calls.release, 1);
});

test('withTransaction: commit 失败不吞、仍 release；rollback 失败不吞；begin 失败不吞且 release', async () => {
  {
    const commitError = new Error('commit failed');
    const { pool, calls } = createFakePool({ commitError });
    const kernel = createTxKernel(pool);
    await assert.rejects(
      () => kernel.withTransaction(async () => 'value'),
      (err) => err === commitError
    );
    assert.equal(calls.release, 1);
  }
  {
    const rollbackError = new Error('rollback failed');
    const { pool, calls } = createFakePool({ rollbackError });
    const kernel = createTxKernel(pool);
    const original = new Error('original failure');
    await assert.rejects(
      () =>
        kernel.withTransaction(async () => {
          throw original;
        }),
      (err) => err === rollbackError && err.cause === original
    );
    assert.equal(calls.release, 1);
  }
  {
    const beginError = new Error('begin failed');
    const { pool, calls } = createFakePool({ beginError });
    const kernel = createTxKernel(pool);
    await assert.rejects(
      () => kernel.withTransaction(async () => 'value'),
      (err) => err === beginError
    );
    assert.equal(calls.commit, 0);
    assert.equal(calls.rollback, 0);
    assert.equal(calls.release, 1);
  }
  {
    const getConnectionError = new Error('no connection');
    const { pool } = createFakePool({ getConnectionError });
    const kernel = createTxKernel(pool);
    await assert.rejects(
      () => kernel.withTransaction(async () => 'value'),
      (err) => err === getConnectionError
    );
  }
});

test('assertIdempotencyKey: 1/64 字符通过；缺失/空白/65 → 422 VALIDATION_IDEMPOTENCY_KEY_REQUIRED{field}', () => {
  assert.equal(assertIdempotencyKey('a'), undefined);
  assert.equal(assertIdempotencyKey('k'.repeat(64)), undefined);
  assert.equal(assertIdempotencyKey(' key '), undefined);

  for (const bad of [undefined, null, '', '   ', 'k'.repeat(65), 123, {}]) {
    assert.throws(
      () => assertIdempotencyKey(bad),
      (err) => {
        assert.ok(err instanceof DomainError);
        assert.equal(err.status, 422);
        assert.equal(err.bizCode, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED');
        assert.deepEqual(err.data, { field: 'idempotencyKey' });
        return true;
      }
    );
  }
});

test('canonicalStringify: 键升序、省略 undefined、无空白、数组保序', () => {
  assert.equal(canonicalStringify({ b: 1, a: 2 }), '{"a":2,"b":1}');
  assert.equal(canonicalStringify({ a: undefined, b: 1 }), '{"b":1}');
  assert.equal(canonicalStringify({ a: [3, 1, 2] }), '{"a":[3,1,2]}');
  assert.equal(canonicalStringify({ a: { z: 1, y: { d: 1, c: 2 } } }), '{"a":{"y":{"c":2,"d":1},"z":1}}');
  assert.equal(canonicalStringify({ a: 'x y' }), '{"a":"x y"}');
  assert.equal(canonicalStringify([{ b: 1, a: 2 }]), '[{"a":2,"b":1}]');
  assert.equal(canonicalStringify(null), 'null');
  assert.equal(canonicalStringify(1.5), '1.5');
});

test('requestHash: 固定向量（伪代码 6-1，sha256(canonical({operatorId,taskId,documentId,cmd}))）', () => {
  const input = { operatorId: 7, taskId: 3, documentId: 11, cmd: { idempotencyKey: 'k-1', b: [2, 1], a: { y: 1, x: 2 } } };
  const canonical = '{"cmd":{"a":{"x":2,"y":1},"b":[2,1],"idempotencyKey":"k-1"},"documentId":11,"operatorId":7,"taskId":3}';
  assert.equal(canonicalStringify(input), canonical);
  assert.equal(requestHash(input), createHash('sha256').update(canonical, 'utf8').digest('hex'));
  assert.match(requestHash(input), HASH_64);
});

test('requestHash: 键序无关、数组保序、cmd/operatorId 变则变', () => {
  const a = requestHash({ operatorId: 1, taskId: 2, documentId: 3, cmd: { x: 1, y: [1, 2], idempotencyKey: 'k' } });
  const b = requestHash({ taskId: 2, operatorId: 1, cmd: { y: [1, 2], x: 1, idempotencyKey: 'k' }, documentId: 3 });
  assert.equal(a, b);

  const arrayReordered = requestHash({ operatorId: 1, taskId: 2, documentId: 3, cmd: { x: 1, y: [2, 1], idempotencyKey: 'k' } });
  assert.notEqual(a, arrayReordered);

  const otherOperator = requestHash({ operatorId: 2, taskId: 2, documentId: 3, cmd: { x: 1, y: [1, 2], idempotencyKey: 'k' } });
  assert.notEqual(a, otherOperator);

  const otherCmd = requestHash({ operatorId: 1, taskId: 2, documentId: 3, cmd: { x: 1, y: [1, 2], idempotencyKey: 'k2' } });
  assert.notEqual(a, otherCmd);

  const otherDocument = requestHash({ operatorId: 1, taskId: 2, documentId: 4, cmd: { x: 1, y: [1, 2], idempotencyKey: 'k' } });
  assert.notEqual(a, otherDocument);

  assert.throws(() => requestHash(null), TypeError);
});

test('assertVersion: 相等通过；失配 409 CONFLICT_VERSION_STALE{expected,current,field}', () => {
  assert.equal(assertVersion('docVersion', 3, 3), undefined);
  assert.throws(
    () => assertVersion('docVersion', 3, 4),
    (err) => {
      assert.ok(err instanceof DomainError);
      assert.equal(err.status, 409);
      assert.equal(err.bizCode, 'CONFLICT_VERSION_STALE');
      assert.deepEqual(err.data, { expected: 3, current: 4, field: 'docVersion' });
      return true;
    }
  );
});

test('IDEMPOTENCY_SCOPES: 7 值冻结 + scopeKey 映射', () => {
  assert.equal(Object.isFrozen(IDEMPOTENCY_SCOPES), true);
  assert.equal(IDEMPOTENCY_SCOPES.length, 7);
  assert.deepEqual(IDEMPOTENCY_SCOPES.slice(), [
    'RELATION_ADJUDICATION',
    'PROPOSITION_ADJUDICATION',
    'RELATION_VERSION_SUBMIT',
    'PROPOSITION_FINALIZE',
    'EXPORT',
    'GUIDE_PUBLISH',
    'PRACTICE_PUBLISH',
  ]);

  const ids = { taskDocumentId: 55, taskId: 9, guidelineVersionId: 4, practiceId: 12 };
  assert.equal(scopeKeyOf('RELATION_ADJUDICATION', ids), '55');
  assert.equal(scopeKeyOf('PROPOSITION_ADJUDICATION', ids), '55');
  assert.equal(scopeKeyOf('RELATION_VERSION_SUBMIT', ids), '55');
  assert.equal(scopeKeyOf('PROPOSITION_FINALIZE', ids), '55');
  assert.equal(scopeKeyOf('EXPORT', ids), '9');
  assert.equal(scopeKeyOf('GUIDE_PUBLISH', ids), '4');
  assert.equal(scopeKeyOf('PRACTICE_PUBLISH', ids), '12');
  assert.equal(IDEMPOTENCY_SCOPE_KEY_FIELDS.EXPORT, 'taskId');

  assert.throws(() => scopeKeyOf('UNKNOWN_SCOPE', ids), Error);
  assert.throws(() => scopeKeyOf('EXPORT', {}), Error);
});

test('idempotencyStore.find: SELECT 列与参数、snake→camel、JSON 解析、无记录 null', async () => {
  const calls = [];
  const row = {
    id: 1,
    scope: 'EXPORT',
    scope_key: '9',
    idem_key: 'k-1',
    request_hash: 'a'.repeat(64),
    result_json: '{"exportId":5}',
    created_at: '2026-01-01T00:00:00.000Z',
  };
  const { pool } = createFakePool({
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [[row], []];
    },
  });
  const kernel = createTxKernel(pool);
  const record = await kernel.idempotencyStore.find({ query: async () => [[row]] }, { scope: 'EXPORT', scopeKey: '9', idemKey: 'k-1' });
  assert.deepEqual(record, {
    id: 1,
    scope: 'EXPORT',
    scopeKey: '9',
    idemKey: 'k-1',
    requestHash: 'a'.repeat(64),
    resultJson: { exportId: 5 },
    createdAt: '2026-01-01T00:00:00.000Z',
  });

  // 未命中 → null（同时支持 [rows] 与 rows 两种返回形状）
  const empty = await kernel.idempotencyStore.find({ query: async () => [[]] }, { scope: 'EXPORT', scopeKey: '9', idemKey: 'k' });
  assert.equal(empty, null);

  // 非法 scope → Error（编程错误）
  await assert.rejects(
    () => kernel.idempotencyStore.find({ query: async () => [[]] }, { scope: 'NOPE', scopeKey: '9', idemKey: 'k' }),
    Error
  );
  assert.equal(calls.length, 0);
});

test('idempotencyStore.find: SQL 含 scope/scope_key/idem_key 列与参数顺序', async () => {
  let captured = null;
  const tx = {
    query: async (sql, params) => {
      captured = { sql, params };
      return [[]];
    },
  };
  const kernel = createTxKernel(createFakePool().pool);
  await kernel.idempotencyStore.find(tx, { scope: 'RELATION_ADJUDICATION', scopeKey: '42', idemKey: 'idem-1' });

  assert.match(captured.sql, /SELECT id, scope, scope_key, idem_key, request_hash, result_json, created_at FROM idempotency_records/);
  assert.match(captured.sql, /WHERE scope = \? AND scope_key = \? AND idem_key = \? LIMIT 1/);
  assert.deepEqual(captured.params, ['RELATION_ADJUDICATION', '42', 'idem-1']);
});

test('idempotencyStore.save: INSERT 列与参数；成功 resolve', async () => {
  let captured = null;
  const tx = {
    query: async (sql, params) => {
      captured = { sql, params };
      return [{ insertId: 1 }, []];
    },
  };
  const kernel = createTxKernel(createFakePool().pool);
  const result = await kernel.idempotencyStore.save(tx, {
    scope: 'PROPOSITION_FINALIZE',
    scopeKey: '42',
    idemKey: 'idem-1',
    requestHash: 'b'.repeat(64),
    resultJson: { ok: true, data: { replayed: false } },
  });
  assert.equal(result, undefined);
  assert.match(captured.sql, /INSERT INTO idempotency_records \(scope, scope_key, idem_key, request_hash, result_json\) VALUES \(\?, \?, \?, \?, \?\)/);
  assert.deepEqual(captured.params, ['PROPOSITION_FINALIZE', '42', 'idem-1', 'b'.repeat(64), JSON.stringify({ ok: true, data: { replayed: false } })]);
});

test('idempotencyStore.save: 1062 同 hash 视为已存在（不覆盖）；异 hash → 409 CONFLICT_IDEMPOTENCY_KEY_REUSED', async () => {
  const dupError = Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY', errno: 1062 });
  const hash = 'c'.repeat(64);

  {
    const queries = [];
    const tx = {
      query: async (sql, params) => {
        queries.push({ sql, params });
        if (sql.startsWith('INSERT')) throw dupError;
        return [
          [
            {
              id: 1,
              scope: 'EXPORT',
              scope_key: '9',
              idem_key: 'k-1',
              request_hash: hash,
              result_json: '{"exportId":5}',
              created_at: null,
            },
          ],
        ];
      },
    };
    const kernel = createTxKernel(createFakePool().pool);
    await kernel.idempotencyStore.save(tx, { scope: 'EXPORT', scopeKey: '9', idemKey: 'k-1', requestHash: hash, resultJson: { exportId: 6 } });
    assert.equal(queries.length, 2); // INSERT + 回读 SELECT
    assert.match(queries[1].sql, /^SELECT id, scope, scope_key, idem_key, request_hash, result_json, created_at/);
  }

  {
    const tx = {
      query: async (sql) => {
        if (sql.startsWith('INSERT')) throw dupError;
        return [
          [
            {
              id: 1,
              scope: 'EXPORT',
              scope_key: '9',
              idem_key: 'k-1',
              request_hash: 'd'.repeat(64),
              result_json: '{"exportId":5}',
              created_at: null,
            },
          ],
        ];
      },
    };
    const kernel = createTxKernel(createFakePool().pool);
    await assert.rejects(
      () => kernel.idempotencyStore.save(tx, { scope: 'EXPORT', scopeKey: '9', idemKey: 'k-1', requestHash: hash, resultJson: {} }),
      (err) => {
        assert.ok(err instanceof DomainError);
        assert.equal(err.status, 409);
        assert.equal(err.bizCode, 'CONFLICT_IDEMPOTENCY_KEY_REUSED');
        return true;
      }
    );
  }
});

test('idempotencyStore.save: 其他 DB 异常不吞；前置校验（idemKey 422 / requestHash 64 hex / scopeKey）', async () => {
  const dbError = Object.assign(new Error('lock wait timeout'), { code: 'ER_LOCK_WAIT_TIMEOUT' });
  const tx = {
    query: async () => {
      throw dbError;
    },
  };
  const kernel = createTxKernel(createFakePool().pool);

  await assert.rejects(
    () => kernel.idempotencyStore.save(tx, { scope: 'EXPORT', scopeKey: '9', idemKey: 'k-1', requestHash: 'e'.repeat(64), resultJson: {} }),
    (err) => err === dbError
  );

  await assert.rejects(
    () => kernel.idempotencyStore.save(tx, { scope: 'EXPORT', scopeKey: '9', idemKey: '', requestHash: 'e'.repeat(64), resultJson: {} }),
    (err) => err instanceof DomainError && err.status === 422 && err.bizCode === 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED'
  );

  await assert.rejects(
    () => kernel.idempotencyStore.save(tx, { scope: 'EXPORT', scopeKey: '9', idemKey: 'k-1', requestHash: 'not-a-hash', resultJson: {} }),
    Error
  );

  await assert.rejects(
    () => kernel.idempotencyStore.save(tx, { scope: 'BAD_SCOPE', scopeKey: '9', idemKey: 'k-1', requestHash: 'e'.repeat(64), resultJson: {} }),
    Error
  );

  await assert.rejects(
    () => kernel.idempotencyStore.save(tx, { scope: 'EXPORT', scopeKey: '', idemKey: 'k-1', requestHash: 'e'.repeat(64), resultJson: {} }),
    Error
  );
});
