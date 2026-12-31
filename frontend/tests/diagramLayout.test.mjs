/**
 * domain/diagramLayout.js 单测（P2 T7；KD-Q2 2.2 布局口径、BR-56/BR-87 提示）
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_CANVAS_W, DEFAULT_CANVAS_H, DEFAULT_ZOOM, MIN_ZOOM, MAX_ZOOM,
  clampZoom, propositionKeyOf, relationKeyOf, keyKind, endpointKeyOf, expectedEdges,
  normalizeLayoutJson, defaultPosition, buildLayoutJson, positionsFromLayout,
  countDiagramElements, validateLayoutShape, layoutHints, clampNodePosition
} from '../domain/diagramLayout.js';

const PROPS = [
  { propCode: 'p1', text: '甲', start: 0, end: 2 },
  { propCode: 'p2', text: '乙', start: 2, end: 4 }
];
const RELS = [
  { relCode: 'r1', typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }] }
];

test('缩放钳制在 [0.25, 4.0]（25%–400%），缺省 1.00', () => {
  assert.equal(clampZoom(0.1), MIN_ZOOM);
  assert.equal(clampZoom(9), MAX_ZOOM);
  assert.equal(clampZoom(undefined), DEFAULT_ZOOM);
  assert.equal(clampZoom(1.234), 1.23);
});

test('key 规则：propCode/relCode 缺省合成，p* 计命题、r* 计关系', () => {
  assert.equal(propositionKeyOf({ propCode: 'p9' }, 0), 'p9');
  assert.equal(propositionKeyOf({}, 2), 'p3');
  assert.equal(relationKeyOf({ relCode: 'r7' }, 0), 'r7');
  assert.equal(relationKeyOf(null, 0), 'r1');
  assert.equal(keyKind('p6'), true);
  assert.equal(keyKind('r1'), false);
  assert.equal(keyKind('ghost'), null);
  assert.equal(endpointKeyOf({ kind: 'RELATION', ref: 'r2' }), 'r2');
});

test('期望边：每条关系的每个端点生成且仅生成一条 {from,to,type}', () => {
  const edges = expectedEdges(RELS);
  assert.deepEqual(edges, [
    { from: 'r1', to: 'p1', type: 'S' },
    { from: 'r1', to: 'p2', type: 'S' }
  ]);
  // 嵌套端点用子关系 relCode
  const nested = expectedEdges([
    { relCode: 'r1', typeCode: 'J', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'RELATION', ref: 'r2' }] },
    { relCode: 'r2', typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }] }
  ]);
  assert.deepEqual(nested.map(e => e.to), ['p1', 'r2', 'p1', 'p2']);
  // 空关系：无边
  assert.deepEqual(expectedEdges([]), []);
});

test('normalizeLayoutJson 补齐缺省并过滤非法项（canvasW 1000 / canvasH 720 / zoom 1.00）', () => {
  const layout = normalizeLayoutJson({
    nodes: [{ key: 'p1', x: 10, y: 20 }, { key: 'p1', x: 99, y: 99 }, { x: 1, y: 2 }, { key: 'r1', x: 'x', y: null }],
    edges: [{ from: 'r1', to: 'p1', type: 'S' }, { from: '', to: 'p1' }]
  });
  assert.equal(layout.canvasW, DEFAULT_CANVAS_W);
  assert.equal(layout.canvasH, DEFAULT_CANVAS_H);
  assert.equal(layout.zoom, DEFAULT_ZOOM);
  assert.deepEqual(layout.nodes, [
    { key: 'p1', x: 10, y: 20 },
    { key: 'r1', x: 0, y: 0 }
  ]);
  assert.equal(layout.edges.length, 1);
  assert.equal(normalizeLayoutJson(null), null);
  assert.equal(normalizeLayoutJson([]), null);
});

test('buildLayoutJson：保留已有节点坐标、新节点用确定性默认位置，关系节点取端点中点', () => {
  const first = buildLayoutJson({ propositions: PROPS, relations: [] });
  assert.equal(first.nodes.length, 2);
  assert.deepEqual(buildLayoutJson({ propositions: PROPS, relations: [] }), first, '同输入同输出（确定性）');

  const kept = buildLayoutJson({
    propositions: PROPS,
    relations: [],
    layout: { nodes: [{ key: 'p1', x: 111, y: 222 }], edges: [] }
  });
  assert.deepEqual(kept.nodes[0], { key: 'p1', x: 111, y: 222 });

  const withRelation = buildLayoutJson({ propositions: PROPS, relations: RELS });
  const relNode = withRelation.nodes.find(n => n.key === 'r1');
  const p1 = withRelation.nodes.find(n => n.key === 'p1');
  const p2 = withRelation.nodes.find(n => n.key === 'p2');
  assert.equal(relNode.x, Math.round((p1.x + p2.x) / 2));
  assert.equal(relNode.y, Math.round((p1.y + p2.y) / 2));
  assert.equal(withRelation.edges.length, 2);
});

test('positionsFromLayout / countDiagramElements 与 layoutHints 提示（不阻断）', () => {
  const layout = buildLayoutJson({ propositions: PROPS, relations: RELS });
  const map = positionsFromLayout(layout);
  assert.deepEqual(Object.keys(map).sort(), ['p1', 'p2', 'r1']);

  const counts = countDiagramElements(layout, RELS);
  assert.deepEqual(counts, { propNodeCount: 2, relNodeCount: 1, edgeCount: 2 });

  assert.deepEqual(layoutHints({ propositions: PROPS, relations: RELS, layoutJson: layout }), []);

  // 图元数≠命题数（含 ghost 节点）→ BR-56.PROP_NODE_COUNT 提示
  const ghost = { nodes: layout.nodes.concat([{ key: 'p6', x: 1, y: 1 }]), edges: layout.edges };
  const hints = layoutHints({ propositions: PROPS, relations: RELS, layoutJson: ghost });
  assert.deepEqual(hints.map(h => h.code), ['BR-56.PROP_NODE_COUNT']);

  // 孤立命题 → BR-56.NO_ISOLATED
  const isolated = layoutHints({
    propositions: PROPS.concat([{ propCode: 'p3', text: '丙', start: 4, end: 6 }]),
    relations: RELS,
    layoutJson: buildLayoutJson({ propositions: PROPS.concat([{ propCode: 'p3' }]), relations: RELS })
  });
  assert.deepEqual(isolated.map(h => h.code), ['BR-56.NO_ISOLATED']);

  // 空关系未声明 → BR-56.EMPTY_DECLARATION；声明有效（去空白 ≥10 字）则无提示
  const emptyLayout = buildLayoutJson({ propositions: PROPS, relations: [] });
  assert.deepEqual(layoutHints({ propositions: PROPS, relations: [], layoutJson: emptyLayout }).map(h => h.code),
    ['BR-56.EMPTY_DECLARATION']);
  assert.deepEqual(layoutHints({
    propositions: PROPS,
    relations: [],
    layoutJson: emptyLayout,
    declareNoRelation: true,
    noRelationReason: '   理由理由理由理由理由   '
  }), []);
});

test('validateLayoutShape 只校验结构（节点含 key）', () => {
  assert.equal(validateLayoutShape(null).ok, false);
  assert.equal(validateLayoutShape({ nodes: 'x', edges: [] }).ok, false);
  assert.equal(validateLayoutShape({ nodes: [{ x: 1 }], edges: [] }).ok, false);
  assert.equal(validateLayoutShape({ nodes: [{ key: 'p1', x: 1, y: 2 }], edges: [] }).ok, true);
});

test('clampNodePosition 钳制到画布范围', () => {
  assert.deepEqual(clampNodePosition({ x: -5, y: 9999 }, { canvasW: 1000, canvasH: 720 }), { x: 0, y: 720 });
  assert.deepEqual(clampNodePosition({ x: 'x', y: 10 }), { x: 0, y: 10 });
});

test('defaultPosition 落在画布内且网格化（确定性）', () => {
  const a = defaultPosition(0, 4);
  const b = defaultPosition(0, 4);
  assert.deepEqual(a, b);
  assert.ok(a.x >= 0 && a.x <= DEFAULT_CANVAS_W && a.y >= 0 && a.y <= DEFAULT_CANVAS_H);
});
