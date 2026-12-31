'use strict';

/**
 * tests/unit/domain/mappingPolicy.test.js —— T3 PropositionMappingPolicy（区间映射 + 修订重校验）
 * 依据：docs/specs/kernel-domain.md §3.6、§5；KD-Q3 §3.3 D（BR-82 配套）。
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { PropositionMappingPolicy } = require('../../../server/domain/proposition');

test('mapBySpan: 与 personal 等长同序；完全相等优先 MAPPED', () => {
  const personal = [
    { id: 101, start: 0, end: 10 },
    { id: 102, start: 20, end: 30 },
  ];
  const unique = [
    { id: 1, propCode: 'p1', start: 0, end: 10 },
    { id: 2, propCode: 'p2', start: 20, end: 30 },
  ];
  assert.deepEqual(PropositionMappingPolicy.mapBySpan(personal, unique), [
    { personalId: 101, uniqueId: 1, status: 'MAPPED' },
    { personalId: 102, uniqueId: 2, status: 'MAPPED' },
  ]);
});

test('mapBySpan: 完全相等优先于更大交集（避免误配到包含区间）', () => {
  const personal = [{ id: 1, start: 5, end: 10 }];
  const unique = [
    { id: 10, start: 0, end: 12 }, // 交集 5
    { id: 11, start: 5, end: 10 }, // 完全相等 → 优先
  ];
  assert.deepEqual(PropositionMappingPolicy.mapBySpan(personal, unique), [{ personalId: 1, uniqueId: 11, status: 'MAPPED' }]);
});

test('mapBySpan: 交集长度严格最大 → MAPPED', () => {
  const personal = [{ id: 1, start: 0, end: 10 }];
  const unique = [
    { id: 10, start: 0, end: 4 }, // 交集 4
    { id: 11, start: 0, end: 8 }, // 交集 8（严格最大）
    { id: 12, start: 8, end: 20 }, // 交集 2
  ];
  assert.deepEqual(PropositionMappingPolicy.mapBySpan(personal, unique), [{ personalId: 1, uniqueId: 11, status: 'MAPPED' }]);
});

test('mapBySpan: 无候选 → PENDING_REMAP（uniqueId:null，不按 id 兜底）', () => {
  const personal = [{ id: 1, start: 0, end: 5 }];
  const unique = [{ id: 9, start: 5, end: 10 }]; // 端点相接，交集 0 → 无候选
  assert.deepEqual(PropositionMappingPolicy.mapBySpan(personal, unique), [{ personalId: 1, uniqueId: null, status: 'PENDING_REMAP' }]);

  assert.deepEqual(PropositionMappingPolicy.mapBySpan(personal, []), [{ personalId: 1, uniqueId: null, status: 'PENDING_REMAP' }]);
});

test('mapBySpan: 最大交集并列 → PENDING_REMAP（不猜）', () => {
  const personal = [{ id: 1, start: 0, end: 10 }];
  const unique = [
    { id: 10, start: 0, end: 5 }, // 交集 5
    { id: 11, start: 5, end: 10 }, // 交集 5（并列）
  ];
  assert.deepEqual(PropositionMappingPolicy.mapBySpan(personal, unique), [{ personalId: 1, uniqueId: null, status: 'PENDING_REMAP' }]);
});

test('mapBySpan: 混合场景保持等长同序', () => {
  const personal = [
    { id: 1, start: 0, end: 5 },
    { id: 2, start: 10, end: 20 },
    { id: 3, start: 40, end: 45 },
  ];
  const unique = [
    { id: 7, propCode: 'p1', start: 10, end: 20 },
    { id: 8, propCode: 'p2', start: 0, end: 5 },
  ];
  const results = PropositionMappingPolicy.mapBySpan(personal, unique);
  assert.equal(results.length, 3);
  assert.deepEqual(results, [
    { personalId: 1, uniqueId: 8, status: 'MAPPED' },
    { personalId: 2, uniqueId: 7, status: 'MAPPED' },
    { personalId: 3, uniqueId: null, status: 'PENDING_REMAP' },
  ]);
});

test('recheckAfterRevision: 旧 unique 映射到新 unique → MAPPED(newId)；无对应或原 PENDING_REMAP → PENDING_REMAP', () => {
  const oldUnique = [
    { id: 1, start: 0, end: 10 },
    { id: 2, start: 20, end: 30 },
    { id: 3, start: 40, end: 50 },
  ];
  const newUnique = [
    { id: 11, start: 0, end: 10 }, // 承接旧 1
    { id: 12, start: 21, end: 30 }, // 与旧 2 交集 9（IoU 0.9）→ 承接旧 2
    // 旧 3 无对应（被移除）
  ];
  const mappings = [
    { personalId: 101, uniqueId: 1, status: 'MAPPED' },
    { personalId: 102, uniqueId: 2, status: 'MAPPED' },
    { personalId: 103, uniqueId: 3, status: 'MAPPED' },
    { personalId: 104, uniqueId: null, status: 'PENDING_REMAP' },
  ];

  const results = PropositionMappingPolicy.recheckAfterRevision(oldUnique, newUnique, mappings);
  assert.equal(results.length, mappings.length);
  assert.deepEqual(results, [
    { personalId: 101, uniqueId: 11, status: 'MAPPED' },
    { personalId: 102, uniqueId: 12, status: 'MAPPED' },
    { personalId: 103, uniqueId: null, status: 'PENDING_REMAP' },
    { personalId: 104, uniqueId: null, status: 'PENDING_REMAP' },
  ]);

  // 输出与 mappings 同序等长，且不修改入参
  assert.deepEqual(mappings[0], { personalId: 101, uniqueId: 1, status: 'MAPPED' });
});

test('recheckAfterRevision: 指向不存在的旧 unique → PENDING_REMAP（不抛错）', () => {
  const results = PropositionMappingPolicy.recheckAfterRevision(
    [{ id: 1, start: 0, end: 10 }],
    [{ id: 11, start: 0, end: 10 }],
    [{ personalId: 5, uniqueId: 999, status: 'MAPPED' }]
  );
  assert.deepEqual(results, [{ personalId: 5, uniqueId: null, status: 'PENDING_REMAP' }]);
});

test('MappingResult 三字段形状稳定（PENDING_REMAP 不抛错）', () => {
  const results = PropositionMappingPolicy.mapBySpan([{ id: 1, start: 0, end: 3 }], []);
  assert.deepEqual(Object.keys(results[0]).sort(), ['personalId', 'status', 'uniqueId']);
  assert.equal(results[0].status, 'PENDING_REMAP');
  assert.equal(results[0].uniqueId, null);

  // 空入参
  assert.deepEqual(PropositionMappingPolicy.mapBySpan([], [{ id: 1, start: 0, end: 3 }]), []);
  assert.deepEqual(PropositionMappingPolicy.recheckAfterRevision([], [], []), []);
});
