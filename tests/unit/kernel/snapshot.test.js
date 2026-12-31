'use strict';

/**
 * tests/unit/kernel/snapshot.test.js —— T9 kernel/snapshot（首次/复用/1062/1452/frozen_by/diagramHash/无 diagram_hash 列）
 * 依据：docs/specs/kernel-domain.md §3.5、§5；KD-Q1 §1.5；KD-Q3 §3.3 F；B5 已裁决。
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { createSnapshotService } = require('../../../server/kernel/snapshot');
const { DomainError } = require('../../../server/kernel/http');

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

/** 一个可编排的 fake 连接：按 SQL 前缀分派（INSERT / SELECT ... unique_relation_set_id / SELECT ... task_document_id） */
function createFakeConn(handlers = {}) {
  const calls = [];
  const conn = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith('INSERT INTO export_snapshots')) {
        if (handlers.insert) return handlers.insert(sql, params);
        return [{ insertId: 900 }, []];
      }
      if (sql.includes('WHERE unique_relation_set_id = ?')) {
        if (handlers.findByUnique) return handlers.findByUnique(sql, params);
        return [[]];
      }
      if (sql.includes('WHERE task_document_id = ?')) {
        if (handlers.findActive) return handlers.findActive(sql, params);
        return [[]];
      }
      return [[]];
    },
  };
  return { conn, calls };
}

const DB_ROW = {
  id: 900,
  task_id: 3,
  task_document_id: 11,
  unique_proposition_set_id: 71,
  unique_relation_set_id: 81,
  guideline_version_id: 5,
  snapshot_json: JSON.stringify({ propositions: [], relations: [], diagramHash: HASH_B }),
  content_hash: HASH_A,
  frozen_by: 42,
  frozen_at: '2026-01-02T03:04:05.000Z',
};

const source = (over = {}) => ({
  taskId: 3,
  taskDocumentId: 11,
  guidelineVersionId: 5,
  uniquePropositionSetId: 71,
  uniqueRelationSetId: 81,
  snapshotJson: { propositions: [{ propCode: 'p1' }], relations: [] },
  contentHash: HASH_A,
  diagramHash: HASH_B,
  frozenBy: 42,
  ...over,
});

const VO_KEYS = [
  'contentHash',
  'frozenAt',
  'guidelineVersionId',
  'reused',
  'snapshotId',
  'snapshotJson',
  'taskDocumentId',
  'taskId',
  'uniquePropositionSetId',
  'uniqueRelationSetId',
];

test('createSnapshotService: 缺 pool.query → TypeError', () => {
  assert.throws(() => createSnapshotService(), TypeError);
  assert.throws(() => createSnapshotService({}), TypeError);
});

test('freeze 首次：reused:false + INSERT（8 列、无 diagram_hash 列）、VO 10 字段、frozenAt ISO', async () => {
  const { conn: tx, calls } = createFakeConn({ insert: () => [{ insertId: 900 }, []] });
  const service = createSnapshotService({ pool: createFakeConn().conn });

  const vo = await service.freeze(tx, source());

  assert.deepEqual(Object.keys(vo).sort(), VO_KEYS);
  assert.equal(Object.keys(vo).length, 10);
  assert.equal(vo.snapshotId, 900);
  assert.equal(vo.reused, false);
  assert.equal(vo.taskId, 3);
  assert.equal(vo.taskDocumentId, 11);
  assert.equal(vo.uniquePropositionSetId, 71);
  assert.equal(vo.uniqueRelationSetId, 81);
  assert.equal(vo.guidelineVersionId, 5);
  assert.equal(vo.contentHash, HASH_A); // 原样存 source.contentHash（不重算）
  assert.equal(vo.frozenAt, new Date(vo.frozenAt).toISOString()); // ISO 8601
  assert.deepEqual(vo.snapshotJson, { propositions: [{ propCode: 'p1' }], relations: [], diagramHash: HASH_B });

  // 只 SELECT 判存在 + INSERT；两语句；无 UPDATE/DELETE
  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /^SELECT id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id, guideline_version_id, snapshot_json, content_hash, frozen_by, frozen_at FROM export_snapshots WHERE unique_relation_set_id = \? LIMIT 1$/);
  assert.deepEqual(calls[0].params, [81]);

  const insert = calls[1];
  assert.equal(
    insert.sql,
    'INSERT INTO export_snapshots (task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id, guideline_version_id, snapshot_json, content_hash, frozen_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  assert.equal(insert.sql.includes('diagram_hash'), false); // 不加 diagram_hash 列
  assert.equal(insert.params[0], 3);
  assert.equal(insert.params[1], 11);
  assert.equal(insert.params[2], 71);
  assert.equal(insert.params[3], 81);
  assert.equal(insert.params[4], 5);
  assert.equal(insert.params[6], HASH_A);
  assert.equal(insert.params[7], 42); // frozen_by = source.frozenBy

  const persisted = JSON.parse(insert.params[5]);
  assert.equal(persisted.diagramHash, HASH_B); // diagramHash 进 snapshot_json
  assert.deepEqual(persisted.propositions, [{ propCode: 'p1' }]);
});

test('freeze: 同 unique_relation_set_id 再次调用 → reused:true，不 INSERT、不覆盖', async () => {
  const { conn: tx, calls } = createFakeConn({
    findByUnique: () => [[DB_ROW], []],
    insert: () => {
      throw new Error('不应再次 INSERT');
    },
  });
  const service = createSnapshotService({ pool: createFakeConn().conn });

  const vo = await service.freeze(tx, source({ contentHash: 'c'.repeat(64), frozenBy: 99 }));
  assert.equal(vo.reused, true);
  assert.equal(vo.snapshotId, 900);
  assert.equal(vo.contentHash, HASH_A); // 返回既有行，不覆盖首条
  assert.equal(vo.frozenAt, '2026-01-02T03:04:05.000Z');
  assert.deepEqual(vo.snapshotJson, { propositions: [], relations: [], diagramHash: HASH_B });
  assert.equal(calls.length, 1); // 只有 SELECT
  assert.equal(calls.some((c) => c.sql.startsWith('INSERT')), false);
});

test('freeze: 1062 并发（INSERT 唯一键冲突）→ 回读返回 reused:true', async () => {
  const dup = Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY', errno: 1062 });
  let selectCount = 0;
  const { conn: tx, calls } = createFakeConn({
    findByUnique: () => {
      selectCount += 1;
      return selectCount === 1 ? [[]] : [[DB_ROW], []]; // 第一次未命中，并发回读命中
    },
    insert: () => {
      throw dup;
    },
  });
  const service = createSnapshotService({ pool: createFakeConn().conn });

  const vo = await service.freeze(tx, source());
  assert.equal(vo.reused, true);
  assert.equal(vo.snapshotId, 900);
  assert.equal(calls.length, 3); // SELECT + INSERT（失败）+ SELECT
  assert.equal(calls[1].sql.startsWith('INSERT INTO export_snapshots'), true);
});

test('freeze: 1452 外键缺失 → 404 NOT_FOUND_UNIQUE_SET；其他 DB 错误原样抛出', async () => {
  const fkError = Object.assign(new Error('Cannot add or update a child row'), {
    code: 'ER_NO_REFERENCED_ROW_2',
    errno: 1452,
  });
  const { conn: tx } = createFakeConn({
    insert: () => {
      throw fkError;
    },
  });
  const service = createSnapshotService({ pool: createFakeConn().conn });

  await assert.rejects(
    () => service.freeze(tx, source()),
    (err) => {
      assert.ok(err instanceof DomainError);
      assert.equal(err.status, 404);
      assert.equal(err.bizCode, 'NOT_FOUND_UNIQUE_SET');
      assert.deepEqual(err.data, { uniqueRelationSetId: 81 });
      return true;
    }
  );

  const otherError = Object.assign(new Error('lock wait timeout'), { code: 'ER_LOCK_WAIT_TIMEOUT' });
  const { conn: tx2 } = createFakeConn({
    insert: () => {
      throw otherError;
    },
  });
  await assert.rejects(
    () => service.freeze(tx2, source()),
    (err) => err === otherError
  );
});

test('freeze: 缺唯一集（source 缺失/非对象/uniqueRelationSetId 非正整数）→ 404 NOT_FOUND_UNIQUE_SET', async () => {
  const service = createSnapshotService({ pool: createFakeConn().conn });
  const { conn: tx, calls } = createFakeConn();

  const cases = [
    [null, null],
    [undefined, null],
    ['not-object', null],
    [source({ uniqueRelationSetId: 0 }), 0],
    [source({ uniqueRelationSetId: undefined }), null],
    [source({ uniqueRelationSetId: 1.5 }), 1.5],
  ];
  for (const [input, expectedId] of cases) {
    await assert.rejects(
      () => service.freeze(tx, input),
      (err) => {
        assert.ok(err instanceof DomainError);
        assert.equal(err.status, 404);
        assert.equal(err.bizCode, 'NOT_FOUND_UNIQUE_SET');
        assert.deepEqual(err.data, { uniqueRelationSetId: expectedId });
        return true;
      }
    );
  }
  assert.equal(calls.length, 0); // 校验阶段不触库
});

test('freeze: 编程错误 → TypeError（frozenBy/contentHash/diagramHash/taskId/snapshotJson/tx）', async () => {
  const service = createSnapshotService({ pool: createFakeConn().conn });
  const { conn: tx, calls } = createFakeConn();

  const badSources = [
    source({ frozenBy: 0 }),
    source({ frozenBy: null }),
    source({ frozenBy: '42' }),
    source({ contentHash: 'short' }),
    source({ contentHash: HASH_A.toUpperCase() }),
    source({ contentHash: null }),
    source({ diagramHash: 'x'.repeat(64) }),
    source({ diagramHash: undefined }),
    source({ taskId: undefined }),
    source({ taskDocumentId: 0 }),
    source({ uniquePropositionSetId: null }),
    source({ guidelineVersionId: -1 }),
    source({ snapshotJson: null }),
    source({ snapshotJson: 'string' }),
    source({ snapshotJson: [] }),
  ];
  for (const bad of badSources) {
    await assert.rejects(() => service.freeze(tx, bad), TypeError);
  }
  assert.equal(calls.length, 0);

  await assert.rejects(() => service.freeze(null, source()), TypeError);
});

test('freeze: 只用调用方 tx（不自行 begin/commit/rollback，不触碰 pool）', async () => {
  const txCalls = { begin: 0, commit: 0, rollback: 0 };
  const tx = {
    async query(sql) {
      if (sql.startsWith('INSERT')) return [{ insertId: 5 }, []];
      return [[]];
    },
    async beginTransaction() {
      txCalls.begin += 1;
    },
    async commit() {
      txCalls.commit += 1;
    },
    async rollback() {
      txCalls.rollback += 1;
    },
  };
  const poolQueries = [];
  const pool = {
    async query(sql) {
      poolQueries.push(sql);
      return [[]];
    },
  };
  const service = createSnapshotService({ pool });

  const vo = await service.freeze(tx, source());
  assert.equal(vo.reused, false);
  assert.deepEqual(txCalls, { begin: 0, commit: 0, rollback: 0 });
  assert.equal(poolQueries.length, 0);
});

test('loadByUniqueRelationSet / findActiveByDocument: 命中 reused:true、无则 null；conn 缺失回退 pool', async () => {
  const { conn, calls } = createFakeConn({
    findByUnique: () => [[DB_ROW], []],
    findActive: () => [[DB_ROW], []],
  });
  const service = createSnapshotService({ pool: createFakeConn().conn });

  const byRelationSet = await service.loadByUniqueRelationSet(conn, 81);
  assert.deepEqual(Object.keys(byRelationSet).sort(), VO_KEYS);
  assert.equal(byRelationSet.reused, true);
  assert.equal(byRelationSet.snapshotId, 900);
  assert.equal(byRelationSet.frozenAt, '2026-01-02T03:04:05.000Z');
  assert.deepEqual(byRelationSet.snapshotJson, { propositions: [], relations: [], diagramHash: HASH_B });

  const active = await service.findActiveByDocument(conn, 11);
  assert.equal(active.reused, true);
  assert.equal(active.snapshotId, 900);
  assert.match(calls[1].sql, /FROM export_snapshots WHERE task_document_id = \? ORDER BY id DESC LIMIT 1$/);
  assert.deepEqual(calls[1].params, [11]);

  // 未命中 → null
  const { conn: emptyConn } = createFakeConn();
  assert.equal(await service.loadByUniqueRelationSet(emptyConn, 82), null);
  assert.equal(await service.findActiveByDocument(emptyConn, 12), null);

  // conn 缺失 → 回退注入的 pool（fake pool 返回空）
  assert.equal(await service.loadByUniqueRelationSet(null, 82), null);
  assert.equal(await service.findActiveByDocument(undefined, 12), null);

  // 非法 id → TypeError
  await assert.rejects(() => service.loadByUniqueRelationSet(conn, 0), TypeError);
  await assert.rejects(() => service.findActiveByDocument(conn, '11'), TypeError);
});

test('只 INSERT/SELECT：全流程无 UPDATE/DELETE 语句', async () => {
  const { conn: tx, calls } = createFakeConn({
    findByUnique: () => {
      const row = DB_ROW;
      return [[row], []];
    },
  });
  const poolCalls = [];
  const pool = {
    async query(sql, params) {
      poolCalls.push({ sql, params });
      return [[DB_ROW], []];
    },
  };
  const service = createSnapshotService({ pool });

  await service.freeze(tx, source()); // 命中既有 → 仅 SELECT
  await service.loadByUniqueRelationSet(tx, 81);
  await service.findActiveByDocument(pool, 11);
  await service.loadByUniqueRelationSet(null, 81);

  const allSql = [...calls.map((c) => c.sql), ...poolCalls.map((c) => c.sql)];
  assert.ok(allSql.length >= 4);
  for (const sql of allSql) {
    assert.match(sql, /^(SELECT|INSERT INTO export_snapshots)/);
    assert.equal(/\b(UPDATE|DELETE)\b/i.test(sql), false);
  }
});
