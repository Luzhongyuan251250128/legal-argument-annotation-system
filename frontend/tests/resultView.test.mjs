/**
 * 结果只读查阅视图模型单测（P3 T16；`domain/resultView.js`）
 *
 * 锁定 `FinalResultDTO`（表 6-4b :473）→ 视图模型的归一化口径：
 * - 原文原样保留（DTO 缺失时由调用方用文书详情 `sourceText` 兜底）；
 * - 最终命题集/关系集、空关系声明（`declareNoRelation`/`noRelationReason`）；
 * - 布局优先存证 `diagramLayout.layoutJson`，缺失时 `hasStoredLayout=false`（视图改确定性布局并提示，不读 localStorage）；
 * - 指南版本文本 `v1.2`、`diagramHash`/`snapshotHash` 仅展示（缺失为 null，不推断）；
 * - 只读：本模块不产生任何编辑/提交数据。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_GUIDELINE_VERSION_TEXT,
  toResultViewModel,
  normalizeResultProposition,
  normalizeResultRelation,
  guidelineVersionText,
  showsEmptyDeclaration,
  shortHash
} from '../domain/resultView.js';

const PROPS = [
  { propCode: 'p1', text: '张三以非法占有为目的', start: 0, end: 11, primaryTypeId: 3, primaryType: { name: '结论' } },
  { propCode: 'p2', text: '秘密窃取他人财物', start: 12, end: 20, primaryTypeId: 5, secondaryType: { code: 'SM-C', name: '子结论' } }
];

const RELS = [
  { relCode: 'r1', typeCode: 'S', endpoints: [{ kind: 'PROPOSITION', ref: 'p1' }, { kind: 'PROPOSITION', ref: 'p2' }] }
];

const LAYOUT = {
  ownerType: 'UNIQUE_RELATION_SET',
  ownerId: 201,
  layoutJson: { nodes: [{ key: 'p1', x: 10, y: 20 }], edges: [], canvasW: 1000, canvasH: 720, zoom: 1 },
  layoutVersion: 3,
  diagramHash: 'a'.repeat(64)
};

function fullDto(overrides = {}) {
  return {
    taskId: 1,
    taskDocumentId: 500,
    docState: 'ADJUDICATED',
    guidelineVersion: 'v1.2',
    uniquePropositionSet: { id: 101, propositions: PROPS },
    uniqueRelationSet: {
      id: 201,
      declareNoRelation: false,
      noRelationReason: '',
      relations: RELS,
      contentHash: 'b'.repeat(64)
    },
    diagramLayout: LAYOUT,
    snapshotId: 901,
    ...overrides
  };
}

test('完整 FinalResultDTO：原文/命题/关系/空关系声明/存证布局/哈希/指南版本齐备', () => {
  const m = toResultViewModel(fullDto({ sourceText: '原文内容' }));
  assert.equal(m.taskId, 1);
  assert.equal(m.taskDocumentId, 500);
  assert.equal(m.docState, 'ADJUDICATED');
  assert.equal(m.sourceText, '原文内容');
  assert.equal(m.guidelineVersion, 'v1.2');
  assert.equal(m.propositions.length, 2);
  assert.equal(m.propositions[0].propCode, 'p1');
  assert.equal(m.propositions[0].start, 0);
  assert.equal(m.propositions[0].end, 11);
  assert.equal(m.propositions[0].primaryTypeName, '结论');
  assert.equal(m.propositions[1].secondaryTypeName, '子结论');
  assert.equal(m.relations.length, 1);
  assert.equal(m.relations[0].relCode, 'r1');
  assert.equal(m.relations[0].typeCode, 'S');
  assert.deepEqual(m.relations[0].endpoints.map(e => e.ref), ['p1', 'p2']);
  assert.equal(m.declareNoRelation, false);
  assert.equal(m.noRelationReason, '');
  assert.equal(m.hasStoredLayout, true);
  assert.equal(m.layoutVersion, 3);
  assert.equal(m.layoutJson.canvasW, 1000);
  assert.equal(m.diagramHash, 'a'.repeat(64));
  assert.equal(m.snapshotHash, 'b'.repeat(64));
  assert.equal(m.snapshotId, 901);
});

test('原文缺失时用调用方兜底（文书详情 sourceText）；DTO 自带的优先', () => {
  const withoutText = toResultViewModel(fullDto(), { sourceText: '兜底原文' });
  assert.equal(withoutText.sourceText, '兜底原文');
  const withText = toResultViewModel(fullDto({ sourceText: 'DTO 原文' }), { sourceText: '兜底原文' });
  assert.equal(withText.sourceText, 'DTO 原文');
});

test('布局缺失：hasStoredLayout=false 且 layoutJson=null（视图改确定性布局并提示，不读 localStorage）', () => {
  const m = toResultViewModel(fullDto({ diagramLayout: null }));
  assert.equal(m.hasStoredLayout, false);
  assert.equal(m.layoutJson, null);
  assert.equal(m.layoutVersion, null);
  assert.equal(m.diagramHash, null);
});

test('布局直接以 layoutJson 形态返回时也能识别（兼容 layoutJson / layout 字段名）', () => {
  const m = toResultViewModel(fullDto({ diagramLayout: undefined, layoutJson: LAYOUT.layoutJson }));
  assert.equal(m.hasStoredLayout, true);
  assert.equal(m.layoutJson.nodes[0].key, 'p1');

  const m2 = toResultViewModel(fullDto({ diagramLayout: undefined, layout: { layoutJson: LAYOUT.layoutJson, layoutVersion: 2 } }));
  assert.equal(m2.hasStoredLayout, true);
  assert.equal(m2.layoutVersion, 2);
});

test('空关系声明：关系为空时也展示声明区（declareNoRelation/noRelationReason 原样）', () => {
  const m = toResultViewModel(fullDto({
    uniqueRelationSet: { id: 201, relations: [], declareNoRelation: true, noRelationReason: '本文书不存在需要标注的关系' }
  }));
  assert.equal(m.relations.length, 0);
  assert.equal(m.declareNoRelation, true);
  assert.equal(m.noRelationReason, '本文书不存在需要标注的关系');
  assert.equal(showsEmptyDeclaration(m), true);

  const withRels = toResultViewModel(fullDto());
  assert.equal(showsEmptyDeclaration(withRels), false, '有活跃关系且未声明无关系时不展示空关系声明区');

  const declared = toResultViewModel(fullDto({
    uniqueRelationSet: { id: 201, relations: RELS, declareNoRelation: true, noRelationReason: '理由' }
  }));
  assert.equal(showsEmptyDeclaration(declared), true, '显式声明为 true 时展示');
});

test('哈希与指南版本：缺失降级为 null / 默认 v1.2，不自行推断', () => {
  const m = toResultViewModel({});
  assert.equal(m.guidelineVersion, DEFAULT_GUIDELINE_VERSION_TEXT);
  assert.equal(m.diagramHash, null);
  assert.equal(m.snapshotHash, null);
  assert.equal(m.snapshotId, null);
  assert.equal(m.sourceText, '');
  assert.deepEqual(m.propositions, []);
  assert.deepEqual(m.relations, []);
  assert.equal(guidelineVersionText({ versionNo: '1.3' }), 'v1.3');
  assert.equal(guidelineVersionText({ versionNo: 'v1.2' }), 'v1.2');
  assert.equal(guidelineVersionText(undefined), 'v1.2');
  assert.equal(shortHash('a'.repeat(64)), 'aaaaaaaa…');
  assert.equal(shortHash(null), '');
});

test('命题/关系归一化：缺 propCode/relCode 合成 key，端点 kind 大写化', () => {
  const p = normalizeResultProposition({ text: 'x', start: 1, end: 2 }, 4);
  assert.equal(p.propCode, 'p5');
  const r = normalizeResultRelation({ typeCode: 'a', endpoints: [{ kind: 'proposition', ref: 'p1' }] }, 0);
  assert.equal(r.relCode, 'r1');
  assert.equal(r.typeCode, 'A');
  assert.equal(r.endpoints[0].kind, 'PROPOSITION');
});

test('只读：视图模型不含任何提交/编辑字段（BR-66）', () => {
  const m = toResultViewModel(fullDto({ sourceText: '原文' }));
  const keys = Object.keys(m).sort();
  assert.deepEqual(keys, [
    'declareNoRelation', 'diagramHash', 'docState', 'guidelineVersion', 'hasStoredLayout',
    'layoutJson', 'layoutVersion', 'noRelationReason', 'propositions', 'relations',
    'snapshotHash', 'snapshotId', 'sourceText', 'taskDocumentId', 'taskId'
  ]);
  assert.equal(keys.some(k => /save|submit|update|draft/i.test(k)), false);
});
