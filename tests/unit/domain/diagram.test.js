'use strict';

/**
 * tests/unit/domain/diagram.test.js —— T5 deriveRoles（BR-87）与 DiagramConsistencyChecker（BR-56）
 * 依据：docs/specs/kernel-domain.md §3.8、§5；KD-Q2 §2.2–2.3；KD-Q3 §3.3 A/E；B3 已裁决。
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { deriveRoles, DiagramConsistencyChecker, DIAGRAM_CHECK_IDS } = require('../../../server/domain/diagram');

const P = (ref) => ({ kind: 'PROPOSITION', ref });
const R = (ref) => ({ kind: 'RELATION', ref });
const rel = (typeCode, endpoints, extra = {}) => ({ typeCode, endpoints, ...extra });

const HASH_64 = /^[0-9a-f]{64}$/;
const REPORT_FIELDS = [
  'bizCode',
  'checks',
  'consistent',
  'dangling',
  'diagramHash',
  'edgeCount',
  'failedChecks',
  'isolated',
  'layoutPropNodeCount',
  'layoutRelNodeCount',
  'missingEdges',
  'propositionNodeCount',
  'relationNodeCount',
  'roleGraph',
];

// ---------------------------------------------------------------------------
// DIAGRAM_CHECK_IDS
// ---------------------------------------------------------------------------

test('DIAGRAM_CHECK_IDS: 6 个冻结 check id 且顺序固定', () => {
  assert.deepEqual(DIAGRAM_CHECK_IDS.slice(), [
    'BR-56.PROP_NODE_COUNT',
    'BR-56.REL_NODE_COUNT',
    'BR-56.EDGE_MATCH',
    'BR-56.NO_ISOLATED',
    'BR-87.ROLE_GRAPH',
    'BR-56.EMPTY_DECLARATION',
  ]);
  assert.equal(Object.isFrozen(DIAGRAM_CHECK_IDS), true);
  assert.equal(DIAGRAM_CHECK_IDS.length, 6);
});

// ---------------------------------------------------------------------------
// deriveRoles（BR-87）
// ---------------------------------------------------------------------------

test('deriveRoles: 空关系 → {roles:{}, roots:[], cycles:[]}', () => {
  assert.deepEqual(deriveRoles({ relations: [] }), { roles: {}, roots: [], cycles: [] });
  assert.deepEqual(deriveRoles({}), { roles: {}, roots: [], cycles: [] });
});

test('deriveRoles: 4 类角色（仅被 S 指向=CONCLUSION、有出向 S 未被指向=PREMISE、双向=SUB_CONCLUSION）', () => {
  const report = deriveRoles({
    relations: [rel('S', [P('p1'), P('p2')]), rel('S', [P('p2'), P('p3')])],
  });
  assert.deepEqual(report.roles, { p1: 'PREMISE', p2: 'SUB_CONCLUSION', p3: 'CONCLUSION' });
  assert.deepEqual(report.roots, ['p3']);
  assert.deepEqual(report.cycles, []);
});

test('deriveRoles: 未参与有效 S 路径（A-only / J-M / PENDING_RELABEL / PENDING_TIE）→ UNDETERMINED', () => {
  const report = deriveRoles({
    relations: [
      rel('S', [P('p1'), P('p2')]),
      rel('A', [P('p3'), P('p4')]), // A-only → 双方 UNDETERMINED
      rel('J', [P('p5'), P('p6')]), // J 不改角色
      rel('S', [P('p7'), P('p8')], { status: 'PENDING_RELABEL' }), // PENDING 不建边
      rel('S', [P('p8'), P('p9')], { status: 'PENDING_TIE' }),
    ],
  });
  assert.equal(report.roles.p1, 'PREMISE');
  assert.equal(report.roles.p2, 'CONCLUSION');
  assert.equal(report.roles.p3, 'UNDETERMINED');
  assert.equal(report.roles.p4, 'UNDETERMINED');
  assert.equal(report.roles.p5, 'UNDETERMINED');
  assert.equal(report.roles.p6, 'UNDETERMINED');
  assert.equal(report.roles.p7, 'UNDETERMINED');
  assert.equal(report.roles.p8, 'UNDETERMINED');
  assert.equal(report.roles.p9, 'UNDETERMINED');
  assert.deepEqual(report.roots, ['p2']);
  assert.deepEqual(report.cycles, []);
});

test('deriveRoles: PENDING_* 命题若另有有效 S 路径仍按 S 定角色', () => {
  const report = deriveRoles({
    relations: [rel('S', [P('p1'), P('p2')]), rel('S', [P('p2'), P('p3')], { status: 'PENDING_RELABEL' })],
  });
  assert.equal(report.roles.p1, 'PREMISE');
  assert.equal(report.roles.p2, 'CONCLUSION');
  assert.equal(report.roles.p3, 'UNDETERMINED');
  assert.deepEqual(report.roots, ['p2']);
});

test('deriveRoles: J/M/I 不改角色；I 不增顶点；REJECTED 忽略', () => {
  const withJm = deriveRoles({
    relations: [
      rel('S', [P('p1'), P('p2')]),
      rel('J', [P('p1'), P('p2'), P('p3')]),
      rel('M', [P('p2'), P('p4')]),
      rel('I', [P('p1'), P('p2')]),
    ],
  });
  assert.equal(withJm.roles.p1, 'PREMISE');
  assert.equal(withJm.roles.p2, 'CONCLUSION');
  assert.equal(withJm.roles.p3, 'UNDETERMINED');
  assert.equal(withJm.roles.p4, 'UNDETERMINED');
  assert.deepEqual(withJm.roots, ['p2']);

  // 仅 I 关系：只合并不增顶点
  const onlyI = deriveRoles({ relations: [rel('I', [P('p1'), P('p2')])] });
  assert.deepEqual(onlyI, { roles: {}, roots: [], cycles: [] });

  // REJECTED 忽略
  const rejected = deriveRoles({ relations: [rel('S', [P('p1'), P('p2')], { status: 'REJECTED' })] });
  assert.deepEqual(rejected, { roles: {}, roots: [], cycles: [] });
});

test('deriveRoles: S/A 有向环（含 A 环、自环）与 roots 升序', () => {
  const sCycle = deriveRoles({ relations: [rel('S', [P('p1'), P('p2')]), rel('S', [P('p2'), P('p1')])] });
  assert.deepEqual(sCycle.cycles, [['p1', 'p2']]);
  assert.deepEqual(sCycle.roots, []);

  const aCycle = deriveRoles({ relations: [rel('A', [P('p1'), P('p2')]), rel('A', [P('p2'), P('p1')])] });
  assert.deepEqual(aCycle.cycles, [['p1', 'p2']]);

  const mixedCycle = deriveRoles({
    relations: [rel('S', [P('p1'), P('p2')]), rel('A', [P('p2'), P('p3')]), rel('S', [P('p3'), P('p1')])],
  });
  assert.deepEqual(mixedCycle.cycles, [['p1', 'p2', 'p3']]);

  const selfLoop = deriveRoles({ relations: [rel('S', [P('p1'), P('p1')])] });
  assert.deepEqual(selfLoop.cycles, [['p1']]);
  assert.equal(selfLoop.roles.p1, 'SUB_CONCLUSION');

  // 两个结论根 → roots 升序
  const twoRoots = deriveRoles({ relations: [rel('S', [P('p1'), P('p2')]), rel('S', [P('p3'), P('p4')])] });
  assert.deepEqual(twoRoots.roots, ['p2', 'p4']);
});

test('deriveRoles: 嵌套关系端点不增顶点、不产生 S 传播', () => {
  const report = deriveRoles({
    relations: [rel('S', [P('p1'), P('p2')], { relCode: 'r1' }), rel('S', [P('p3'), R('r1')], { relCode: 'r2' })],
  });
  assert.equal(report.roles.p1, 'PREMISE');
  assert.equal(report.roles.p2, 'CONCLUSION');
  assert.equal(report.roles.p3, 'UNDETERMINED');
  assert.equal('r1' in report.roles, false);
  assert.deepEqual(report.roots, ['p2']);
});

// ---------------------------------------------------------------------------
// DiagramConsistencyChecker（BR-56 / BR-87）
// ---------------------------------------------------------------------------

const BASE_PROPS = ['p1', 'p2', 'p3'];
const BASE_RELATIONS = [rel('S', [P('p1'), P('p2')], { relCode: 'r1' }), rel('S', [P('p2'), P('p3')], { relCode: 'r2' })];
const BASE_LAYOUT = {
  ownerType: 'ANNOTATION_VERSION',
  ownerId: 1,
  layoutVersion: 1,
  layoutJson: {
    nodes: [
      { key: 'p1', x: 10, y: 10 },
      { key: 'p2', x: 110, y: 10 },
      { key: 'p3', x: 210, y: 10 },
      { key: 'r1', x: 60, y: 80 },
      { key: 'r2', x: 160, y: 80 },
    ],
    edges: [
      { from: 'r1', to: 'p1', type: 'S' },
      { from: 'r1', to: 'p2', type: 'S' },
      { from: 'r2', to: 'p2', type: 'S' },
      { from: 'r2', to: 'p3', type: 'S' },
    ],
  },
};

const clone = (value) => JSON.parse(JSON.stringify(value));

test('check: 完全一致 → consistent、14 字段齐全、6 项 checks、bizCode null', () => {
  const report = DiagramConsistencyChecker.check({
    propositions: BASE_PROPS,
    relations: BASE_RELATIONS,
    layout: BASE_LAYOUT,
    stage: 'F4',
    declareNoRelation: false,
  });

  assert.deepEqual(Object.keys(report).sort(), REPORT_FIELDS);
  assert.equal(report.consistent, true);
  assert.deepEqual(report.failedChecks, []);
  assert.equal(report.bizCode, null);
  assert.equal(report.propositionNodeCount, 3);
  assert.equal(report.relationNodeCount, 2);
  assert.equal(report.edgeCount, 4);
  assert.equal(report.layoutPropNodeCount, 3);
  assert.equal(report.layoutRelNodeCount, 2);
  assert.deepEqual(report.isolated, []);
  assert.deepEqual(report.missingEdges, []);
  assert.deepEqual(report.dangling, []);
  assert.deepEqual(report.roleGraph, { roles: { p1: 'PREMISE', p2: 'SUB_CONCLUSION', p3: 'CONCLUSION' }, roots: ['p3'], cycles: [] });
  assert.deepEqual(report.checks.map((c) => c.id), DIAGRAM_CHECK_IDS.slice());
  assert.equal(report.checks.length, 6);
  assert.equal(report.checks.find((c) => c.id === 'BR-56.EMPTY_DECLARATION').skipped, true);
  assert.match(report.diagramHash, HASH_64);
});

test('check: F3 与 F4 返回同一报告（同一函数，字段一致）', () => {
  const input = { propositions: BASE_PROPS, relations: BASE_RELATIONS, layout: BASE_LAYOUT, declareNoRelation: false };
  const f3 = DiagramConsistencyChecker.check({ ...input, stage: 'F3' });
  const f4 = DiagramConsistencyChecker.check({ ...input, stage: 'F4' });
  assert.deepEqual(f3, f4);
});

test('check: BR-56.PROP_NODE_COUNT（ghost 命题节点）', () => {
  const layout = clone(BASE_LAYOUT);
  layout.layoutJson.nodes.push({ key: 'p9', x: 300, y: 10 });
  const report = DiagramConsistencyChecker.check({
    propositions: BASE_PROPS,
    relations: BASE_RELATIONS,
    layout,
    stage: 'F4',
    declareNoRelation: false,
  });
  assert.equal(report.layoutPropNodeCount, 4);
  assert.deepEqual(report.failedChecks, ['BR-56.PROP_NODE_COUNT']);
  assert.equal(report.bizCode, 'VALIDATION_DIAGRAM_INCONSISTENT');
  assert.equal(report.consistent, false);
});

test('check: BR-56.REL_NODE_COUNT（缺关系图元）', () => {
  const layout = clone(BASE_LAYOUT);
  layout.layoutJson.nodes = layout.layoutJson.nodes.filter((n) => n.key !== 'r2');
  const report = DiagramConsistencyChecker.check({
    propositions: BASE_PROPS,
    relations: BASE_RELATIONS,
    layout,
    stage: 'F4',
    declareNoRelation: false,
  });
  assert.equal(report.layoutRelNodeCount, 1);
  assert.deepEqual(report.failedChecks, ['BR-56.REL_NODE_COUNT']);
  assert.equal(report.bizCode, 'VALIDATION_DIAGRAM_INCONSISTENT');
});

test('check: BR-56.EDGE_MATCH（缺边/悬空边/边数不符）', () => {
  {
    const layout = clone(BASE_LAYOUT);
    layout.layoutJson.edges = layout.layoutJson.edges.filter((e) => !(e.from === 'r2' && e.to === 'p3'));
    const report = DiagramConsistencyChecker.check({
      propositions: BASE_PROPS,
      relations: BASE_RELATIONS,
      layout,
      stage: 'F4',
      declareNoRelation: false,
    });
    assert.equal(report.edgeCount, 3);
    assert.deepEqual(report.missingEdges, ['r2->p3']);
    assert.deepEqual(report.dangling, []);
    assert.deepEqual(report.failedChecks, ['BR-56.EDGE_MATCH']);
  }
  {
    const layout = clone(BASE_LAYOUT);
    layout.layoutJson.edges.push({ from: 'r1', to: 'p9', type: 'S' });
    const report = DiagramConsistencyChecker.check({
      propositions: BASE_PROPS,
      relations: BASE_RELATIONS,
      layout,
      stage: 'F4',
      declareNoRelation: false,
    });
    assert.equal(report.edgeCount, 5);
    assert.deepEqual(report.dangling, ['r1->p9']);
    assert.deepEqual(report.missingEdges, []);
    assert.deepEqual(report.failedChecks, ['BR-56.EDGE_MATCH']);
  }
});

test('check: BR-56.NO_ISOLATED（孤立命题 p4，layout 同步补齐 → 仅该项失败）', () => {
  const layout = clone(BASE_LAYOUT);
  layout.layoutJson.nodes.push({ key: 'p4', x: 310, y: 10 });
  const report = DiagramConsistencyChecker.check({
    propositions: ['p1', 'p2', 'p3', 'p4'],
    relations: BASE_RELATIONS,
    layout,
    stage: 'F4',
    declareNoRelation: false,
  });
  assert.equal(report.propositionNodeCount, 4);
  assert.equal(report.layoutPropNodeCount, 4);
  assert.deepEqual(report.isolated, ['p4']);
  assert.deepEqual(report.failedChecks, ['BR-56.NO_ISOLATED']);
  assert.equal(report.bizCode, 'VALIDATION_DIAGRAM_INCONSISTENT');
});

test('check: 仅 BR-87.ROLE_GRAPH 失败 → VALIDATION_ROLE_GRAPH_INVALID（多根/成环）', () => {
  // 多根
  {
    const relations = [rel('S', [P('p1'), P('p2')], { relCode: 'r1' }), rel('S', [P('p3'), P('p4')], { relCode: 'r2' })];
    const layout = {
      layoutJson: {
        nodes: [
          { key: 'p1', x: 0, y: 0 },
          { key: 'p2', x: 0, y: 0 },
          { key: 'p3', x: 0, y: 0 },
          { key: 'p4', x: 0, y: 0 },
          { key: 'r1', x: 0, y: 0 },
          { key: 'r2', x: 0, y: 0 },
        ],
        edges: [
          { from: 'r1', to: 'p1', type: 'S' },
          { from: 'r1', to: 'p2', type: 'S' },
          { from: 'r2', to: 'p3', type: 'S' },
          { from: 'r2', to: 'p4', type: 'S' },
        ],
      },
    };
    const report = DiagramConsistencyChecker.check({
      propositions: ['p1', 'p2', 'p3', 'p4'],
      relations,
      layout,
      stage: 'F4',
      declareNoRelation: false,
    });
    assert.deepEqual(report.roleGraph.roots, ['p2', 'p4']);
    assert.deepEqual(report.failedChecks, ['BR-87.ROLE_GRAPH']);
    assert.equal(report.bizCode, 'VALIDATION_ROLE_GRAPH_INVALID');

    // ROLE + 其他失败 → VALIDATION_DIAGRAM_INCONSISTENT（failedChecks 仍列全部）
    const brokenLayout = clone(layout);
    brokenLayout.layoutJson.nodes = brokenLayout.layoutJson.nodes.filter((n) => n.key !== 'p4');
    const mixed = DiagramConsistencyChecker.check({
      propositions: ['p1', 'p2', 'p3', 'p4'],
      relations,
      layout: brokenLayout,
      stage: 'F4',
      declareNoRelation: false,
    });
    assert.deepEqual(mixed.failedChecks, ['BR-56.PROP_NODE_COUNT', 'BR-87.ROLE_GRAPH']);
    assert.equal(mixed.bizCode, 'VALIDATION_DIAGRAM_INCONSISTENT');
  }

  // 成环（无根）
  {
    const relations = [rel('S', [P('p1'), P('p2')], { relCode: 'r1' }), rel('S', [P('p2'), P('p1')], { relCode: 'r2' })];
    const layout = {
      layoutJson: {
        nodes: [
          { key: 'p1', x: 0, y: 0 },
          { key: 'p2', x: 0, y: 0 },
          { key: 'r1', x: 0, y: 0 },
          { key: 'r2', x: 0, y: 0 },
        ],
        edges: [
          { from: 'r1', to: 'p1', type: 'S' },
          { from: 'r1', to: 'p2', type: 'S' },
          { from: 'r2', to: 'p2', type: 'S' },
          { from: 'r2', to: 'p1', type: 'S' },
        ],
      },
    };
    const report = DiagramConsistencyChecker.check({
      propositions: ['p1', 'p2'],
      relations,
      layout,
      stage: 'F4',
      declareNoRelation: false,
    });
    assert.deepEqual(report.roleGraph.cycles, [['p1', 'p2']]);
    assert.deepEqual(report.failedChecks, ['BR-87.ROLE_GRAPH']);
    assert.equal(report.bizCode, 'VALIDATION_ROLE_GRAPH_INVALID');
  }
});

test('check: 空关系未声明 / 理由去空白后 <10 → VALIDATION_EMPTY_RELATION_NOT_DECLARED', () => {
  for (const input of [
    { declareNoRelation: false, noRelationReason: '' },
    { declareNoRelation: true, noRelationReason: '  太短了  ' },
    { declareNoRelation: true, noRelationReason: '          x' }, // 去空白后 1 字
    { declareNoRelation: true, noRelationReason: undefined },
    { declareNoRelation: 'true', noRelationReason: '理由足够长足够长足够长' }, // 非布尔 true
  ]) {
    const report = DiagramConsistencyChecker.check({
      propositions: BASE_PROPS,
      relations: [],
      layout: null,
      stage: 'F4',
      ...input,
    });
    assert.equal(report.consistent, false);
    assert.equal(report.bizCode, 'VALIDATION_EMPTY_RELATION_NOT_DECLARED');
    assert.deepEqual(report.failedChecks, ['BR-56.EMPTY_DECLARATION']);
    assert.deepEqual(report.isolated, []);
    assert.deepEqual(report.roleGraph, { roles: {}, roots: [], cycles: [] });
    assert.equal(report.checks.find((c) => c.id === 'BR-56.NO_ISOLATED').skipped, true);
    assert.equal(report.checks.find((c) => c.id === 'BR-87.ROLE_GRAPH').skipped, true);
  }
});

test('check: 空关系声明有效 → 通过并跳过 NO_ISOLATED / ROLE_GRAPH；仍校验 PROP/REL/EDGE', () => {
  const validLayout = {
    layoutJson: {
      nodes: [
        { key: 'p1', x: 0, y: 0 },
        { key: 'p2', x: 0, y: 0 },
        { key: 'p3', x: 0, y: 0 },
      ],
      edges: [],
    },
  };
  const okReport = DiagramConsistencyChecker.check({
    propositions: BASE_PROPS,
    relations: [],
    layout: validLayout,
    stage: 'F4',
    declareNoRelation: true,
    noRelationReason: '本文书确无任何可标注的论证关系存在',
  });
  assert.equal(okReport.consistent, true);
  assert.equal(okReport.bizCode, null);
  assert.deepEqual(okReport.failedChecks, []);
  assert.deepEqual(okReport.isolated, []);
  assert.deepEqual(okReport.roleGraph, { roles: {}, roots: [], cycles: [] });
  assert.equal(okReport.edgeCount, 0);
  assert.equal(okReport.checks.find((c) => c.id === 'BR-56.EMPTY_DECLARATION').passed, true);
  assert.equal(okReport.checks.find((c) => c.id === 'BR-56.EMPTY_DECLARATION').skipped, undefined);

  // layout 多余命题图元 → PROP_NODE_COUNT 失败
  const extraProp = clone(validLayout);
  extraProp.layoutJson.nodes.push({ key: 'p9', x: 0, y: 0 });
  const propFail = DiagramConsistencyChecker.check({
    propositions: BASE_PROPS,
    relations: [],
    layout: extraProp,
    stage: 'F4',
    declareNoRelation: true,
    noRelationReason: '本文书确无任何可标注的论证关系存在',
  });
  assert.deepEqual(propFail.failedChecks, ['BR-56.PROP_NODE_COUNT']);
  assert.equal(propFail.bizCode, 'VALIDATION_DIAGRAM_INCONSISTENT');

  // layout 多余边 → EDGE_MATCH 失败（dangling）
  const extraEdge = clone(validLayout);
  extraEdge.layoutJson.edges.push({ from: 'r1', to: 'p1', type: 'S' });
  const edgeFail = DiagramConsistencyChecker.check({
    propositions: BASE_PROPS,
    relations: [],
    layout: extraEdge,
    stage: 'F4',
    declareNoRelation: true,
    noRelationReason: '本文书确无任何可标注的论证关系存在',
  });
  assert.deepEqual(edgeFail.dangling, ['r1->p1']);
  assert.equal(edgeFail.edgeCount, 1);
  assert.deepEqual(edgeFail.failedChecks, ['BR-56.EDGE_MATCH']);
  assert.equal(edgeFail.bizCode, 'VALIDATION_DIAGRAM_INCONSISTENT');
});

test('check: layout=null 降级（计数回退输入、missingEdges/dangling 为空、仍做角色图/孤立/空关系）', () => {
  const report = DiagramConsistencyChecker.check({
    propositions: BASE_PROPS,
    relations: BASE_RELATIONS,
    layout: null,
    stage: 'F4',
    declareNoRelation: false,
  });
  assert.equal(report.layoutPropNodeCount, report.propositionNodeCount);
  assert.equal(report.layoutRelNodeCount, report.relationNodeCount);
  assert.deepEqual(report.missingEdges, []);
  assert.deepEqual(report.dangling, []);
  assert.equal(report.edgeCount, 4);
  assert.equal(report.consistent, true);
  assert.equal(report.bizCode, null);

  // layout=null 仍检测孤立命题与角色图
  const isolatedReport = DiagramConsistencyChecker.check({
    propositions: ['p1', 'p2', 'p3', 'p4'],
    relations: BASE_RELATIONS,
    layout: null,
    stage: 'F4',
    declareNoRelation: false,
  });
  assert.deepEqual(isolatedReport.isolated, ['p4']);
  assert.deepEqual(isolatedReport.failedChecks, ['BR-56.NO_ISOLATED']);
  assert.equal(isolatedReport.bizCode, 'VALIDATION_DIAGRAM_INCONSISTENT');

  // layout 直接传 layoutJson（无外层 DTO）同样支持
  const rawLayout = DiagramConsistencyChecker.check({
    propositions: BASE_PROPS,
    relations: BASE_RELATIONS,
    layout: BASE_LAYOUT.layoutJson,
    stage: 'F4',
    declareNoRelation: false,
  });
  assert.equal(rawLayout.consistent, true);
  assert.equal(rawLayout.layoutPropNodeCount, 3);
});

test('check: diagramHash 同输入同值、坐标变化必变、64 位小写 hex', () => {
  const baseInput = { propositions: BASE_PROPS, relations: BASE_RELATIONS, stage: 'F4', declareNoRelation: false };
  const h1 = DiagramConsistencyChecker.check({ ...baseInput, layout: BASE_LAYOUT }).diagramHash;
  const h2 = DiagramConsistencyChecker.check({ ...baseInput, layout: clone(BASE_LAYOUT) }).diagramHash;
  assert.equal(h1, h2);
  assert.match(h1, HASH_64);

  const movedLayout = clone(BASE_LAYOUT);
  movedLayout.layoutJson.nodes[0].x += 1;
  const h3 = DiagramConsistencyChecker.check({ ...baseInput, layout: movedLayout }).diagramHash;
  assert.notEqual(h1, h3);

  // layout=null 的 hash 与有布局时不同（layoutNodeCoords 取 []）
  const hNull = DiagramConsistencyChecker.check({ ...baseInput, layout: null }).diagramHash;
  assert.notEqual(h1, hNull);
});

test('check: checks 恒 6 项；skipped 项不计入 failedChecks；关系非空时 EMPTY_DECLARATION 跳过', () => {
  const report = DiagramConsistencyChecker.check({
    propositions: BASE_PROPS,
    relations: BASE_RELATIONS,
    layout: null,
    stage: 'F3',
    declareNoRelation: false,
  });
  assert.equal(report.checks.length, 6);
  const emptyCheck = report.checks.find((c) => c.id === 'BR-56.EMPTY_DECLARATION');
  assert.equal(emptyCheck.passed, true);
  assert.equal(emptyCheck.skipped, true);
  assert.deepEqual(report.failedChecks, []);

  // 所有 check 均为 passed:true 或 passed:false；failedChecks 只取 false
  for (const c of report.checks) {
    assert.equal(typeof c.passed, 'boolean');
  }
});
