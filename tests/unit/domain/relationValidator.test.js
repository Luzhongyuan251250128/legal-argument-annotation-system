'use strict';

/**
 * tests/unit/domain/relationValidator.test.js —— T4 RelationValidator（6 码、F3/F4 分级、嵌套/环/深度、判重、J-M）
 * 依据：docs/specs/kernel-domain.md §3.7、§5；KD-Q3 §3.3 C（BR-39、BR-82）。
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { RelationValidator } = require('../../../server/domain/relation');

const P = (ref) => ({ kind: 'PROPOSITION', ref });
const R = (ref) => ({ kind: 'RELATION', ref });

const PROPS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];

const GUIDELINE = {
  relationTypes: [
    { code: 'S', minArity: 2, maxArity: 2, ordered: true },
    { code: 'A', minArity: 2, maxArity: 2, ordered: true },
    { code: 'M', minArity: 2, maxArity: null, ordered: false },
    { code: 'J', minArity: 2, maxArity: null, ordered: false },
    { code: 'I', minArity: 2, maxArity: null, ordered: false },
  ],
};

const rel = (relCode, typeCode, endpoints, extra = {}) => ({ relCode, typeCode, endpoints, ...extra });

const issueCodes = (list) => list.map((i) => i.bizCode);

test('空关系 → {ok:true, issues:[], warnings:[], normalizedRelations:[]}，不产 VALIDATION_EMPTY_RELATION_NOT_DECLARED', () => {
  for (const stage of ['F3', 'F4']) {
    const report = RelationValidator.validate({ relations: [], propositions: PROPS, guideline: GUIDELINE, stage, mode: 'SUBMIT' });
    assert.deepEqual(report, { ok: true, issues: [], warnings: [], normalizedRelations: [] });
    assert.equal(JSON.stringify(report).includes('VALIDATION_EMPTY_RELATION_NOT_DECLARED'), false);
  }
  assert.deepEqual(RelationValidator.validate({}), { ok: true, issues: [], warnings: [], normalizedRelations: [] });
});

test('validate: 合法关系（含嵌套）通过；normalizedRelations 带 dedupKey 且不修改输入', () => {
  const relations = [rel('r1', 'S', [P('p1'), P('p2')]), rel('r2', 'A', [P('p3'), R('r1')])];
  const snapshot = JSON.parse(JSON.stringify(relations));
  const report = RelationValidator.validate({
    relations,
    propositions: PROPS,
    guideline: GUIDELINE,
    stage: 'F3',
    mode: 'SAVE',
  });

  assert.equal(report.ok, true);
  assert.deepEqual(report.issues, []);
  assert.deepEqual(report.warnings, []);
  assert.equal(report.normalizedRelations.length, 2);
  assert.equal(report.normalizedRelations[0].dedupKey, 'S|p1|p2');
  assert.equal(report.normalizedRelations[1].dedupKey, 'A|p3|r1');
  assert.equal(report.normalizedRelations[0].relCode, 'r1');
  // 输入对象未被修改
  assert.deepEqual(relations, snapshot);
  assert.equal('dedupKey' in relations[0], false);
});

test('validate: propositions 可传命题对象（{propCode}）', () => {
  const report = RelationValidator.validate({
    relations: [rel('r1', 'S', [P('p1'), P('p2')])],
    propositions: [{ propCode: 'p1' }, { propCode: 'p2' }],
    guideline: GUIDELINE,
    stage: 'F3',
    mode: 'SAVE',
  });
  assert.equal(report.ok, true);
});

test('validateType: VALIDATION_RELATION_TYPE_NOT_ALLOWED（未知类型 / 指南未声明）', () => {
  assert.deepEqual(issueCodes(RelationValidator.validateType(rel('r1', 'X', [P('p1'), P('p2')]), GUIDELINE)), [
    'VALIDATION_RELATION_TYPE_NOT_ALLOWED',
  ]);

  const narrowGuide = { relationTypes: [{ code: 'S', minArity: 2, maxArity: 2, ordered: true }] };
  const issues = RelationValidator.validateType(rel('r1', 'M', [P('p1'), P('p2')]), narrowGuide);
  assert.deepEqual(issueCodes(issues), ['VALIDATION_RELATION_TYPE_NOT_ALLOWED']);
  assert.equal(typeof issues[0].detail, 'string');

  // 缺省 guideline → 回退内置 5 类
  assert.deepEqual(RelationValidator.validateType(rel('r1', 'M', [P('p1'), P('p2')]), undefined), []);
  assert.deepEqual(RelationValidator.validateType(rel('r1', 'S', [P('p1'), P('p2')])), []);
});

test('validateType: VALIDATION_ARITY_INVALID（S/A 恰 2；J/M/I ≥2；maxArity）', () => {
  assert.deepEqual(issueCodes(RelationValidator.validateType(rel('r1', 'S', [P('p1')]), GUIDELINE)), ['VALIDATION_ARITY_INVALID']);
  assert.deepEqual(issueCodes(RelationValidator.validateType(rel('r1', 'S', [P('p1'), P('p2'), P('p3')]), GUIDELINE)), [
    'VALIDATION_ARITY_INVALID',
  ]);
  assert.deepEqual(issueCodes(RelationValidator.validateType(rel('r1', 'A', [P('p1'), P('p2'), P('p3')]), GUIDELINE)), [
    'VALIDATION_ARITY_INVALID',
  ]);
  assert.deepEqual(issueCodes(RelationValidator.validateType(rel('r1', 'J', [P('p1')]), GUIDELINE)), ['VALIDATION_ARITY_INVALID']);
  assert.deepEqual(issueCodes(RelationValidator.validateType(rel('r1', 'J', [P('p1'), P('p2')]), GUIDELINE)), []);
  assert.deepEqual(issueCodes(RelationValidator.validateType(rel('r1', 'M', [P('p1'), P('p2'), P('p3')]), GUIDELINE)), []);
  assert.deepEqual(issueCodes(RelationValidator.validateType(rel('r1', 'I', [P('p1'), P('p2')]), GUIDELINE)), []);

  // 指南自定义 maxArity
  const cappedGuide = { relationTypes: [{ code: 'J', minArity: 2, maxArity: 3, ordered: false }] };
  assert.deepEqual(issueCodes(RelationValidator.validateType(rel('r1', 'J', [P('p1'), P('p2'), P('p3')]), cappedGuide)), []);
  assert.deepEqual(issueCodes(RelationValidator.validateType(rel('r1', 'J', [P('p1'), P('p2'), P('p3'), P('p4')]), cappedGuide)), [
    'VALIDATION_ARITY_INVALID',
  ]);
});

test('validate: VALIDATION_ENDPOINT_INVALID（命题不在集合 / 未知子关系 / kind 非法）', () => {
  const report = RelationValidator.validate({
    relations: [
      rel('r1', 'S', [P('p1'), P('p9')]), // p9 不在 props
      rel('r2', 'S', [P('p2'), R('r9')]), // r9 非已定义子关系
      rel('r3', 'S', [P('p3'), { kind: 'FOO', ref: 'p4' }]), // kind 非法
    ],
    propositions: PROPS,
    guideline: GUIDELINE,
    stage: 'F3',
    mode: 'SAVE',
  });
  assert.equal(report.ok, false);
  const endpointIssues = report.issues.filter((i) => i.bizCode === 'VALIDATION_ENDPOINT_INVALID');
  assert.equal(endpointIssues.length, 3);
  for (const issue of endpointIssues) {
    assert.equal(issue.code, undefined); // 统一用 bizCode，不用 .code
    assert.match(issue.path, /^relations\[\d+\]\.endpoints\[\d+\]$/);
  }
});

test('validate: VALIDATION_NESTING_INCONSISTENT（自引用 / 嵌套环 / 超过 maxDepth）', () => {
  // 自引用
  const self = RelationValidator.validate({
    relations: [rel('r1', 'S', [P('p1'), R('r1')])],
    propositions: PROPS,
    guideline: GUIDELINE,
    stage: 'F3',
    mode: 'SAVE',
  });
  assert.equal(self.ok, false);
  assert.deepEqual(issueCodes(self.issues), ['VALIDATION_NESTING_INCONSISTENT']);

  // 嵌套环
  const cycle = RelationValidator.validate({
    relations: [rel('r1', 'S', [P('p1'), R('r2')]), rel('r2', 'S', [P('p2'), R('r1')])],
    propositions: PROPS,
    guideline: GUIDELINE,
    stage: 'F3',
    mode: 'SAVE',
  });
  assert.ok(issueCodes(cycle.issues).includes('VALIDATION_NESTING_INCONSISTENT'));

  // 嵌套深度：默认 maxDepth = 5（5 层通过、6 层失败）
  const buildChain = (levels) => {
    const relations = [rel('n1', 'S', [P('p1'), P('p2')])];
    for (let i = 2; i <= levels; i += 1) {
      relations.push(rel(`n${i}`, 'S', [P(`p${i}`), R(`n${i - 1}`)]));
    }
    return relations;
  };

  const depth5 = RelationValidator.validate({
    relations: buildChain(5),
    propositions: PROPS,
    guideline: GUIDELINE,
    stage: 'F3',
    mode: 'SAVE',
  });
  assert.equal(depth5.ok, true);

  const depth6 = RelationValidator.validate({
    relations: buildChain(6),
    propositions: PROPS,
    guideline: GUIDELINE,
    stage: 'F3',
    mode: 'SAVE',
  });
  assert.equal(depth6.ok, false);
  assert.ok(issueCodes(depth6.issues).includes('VALIDATION_NESTING_INCONSISTENT'));
  assert.match(depth6.issues[0].detail, /嵌套深度/);

  // 自定义 maxDepth
  const custom = RelationValidator.validate({
    relations: buildChain(3),
    propositions: PROPS,
    guideline: GUIDELINE,
    stage: 'F3',
    mode: 'SAVE',
    options: { maxDepth: 2 },
  });
  assert.equal(custom.ok, false);
  assert.ok(issueCodes(custom.issues).includes('VALIDATION_NESTING_INCONSISTENT'));

  // 直接调用子函数
  assert.ok(Array.isArray(RelationValidator.validateNestingAndLogic(buildChain(6))));
  assert.ok(
    issueCodes(RelationValidator.validateNestingAndLogic(buildChain(6))).includes('VALIDATION_NESTING_INCONSISTENT')
  );
  assert.deepEqual(RelationValidator.validateNestingAndLogic([]), []);
});

test('validate: VALIDATION_DUPLICATE_RELATION_KEY（S/A 有序、J/M/I 无序判重）', () => {
  const report = RelationValidator.validate({
    relations: [rel('r1', 'S', [P('p1'), P('p2')]), rel('r2', 'S', [P('p1'), P('p2')]), rel('r3', 'S', [P('p2'), P('p1')])],
    propositions: PROPS,
    guideline: GUIDELINE,
    stage: 'F3',
    mode: 'SAVE',
  });
  assert.equal(report.ok, false);
  const dupIssues = report.issues.filter((i) => i.bizCode === 'VALIDATION_DUPLICATE_RELATION_KEY');
  assert.equal(dupIssues.length, 1);
  assert.equal(dupIssues[0].targetKey, 'S|p1|p2');
  assert.deepEqual(report.normalizedRelations.map((r) => r.dedupKey), ['S|p1|p2', 'S|p1|p2', 'S|p2|p1']);

  // detectDuplicates → Conflict{bizCode,targetKey,relCodes,detail}
  const conflicts = RelationValidator.detectDuplicates([
    rel('r1', 'J', [P('p1'), P('p2')]),
    rel('r2', 'J', [P('p2'), P('p1')]),
  ]);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(conflicts[0], {
    bizCode: 'VALIDATION_DUPLICATE_RELATION_KEY',
    targetKey: 'J|p1|p2',
    relCodes: ['r1', 'r2'],
    detail: conflicts[0].detail,
  });
  assert.deepEqual(RelationValidator.detectDuplicates([rel('r1', 'S', [P('p1'), P('p2')])]), []);
});

test('F3: J/M 冲突仅入 warnings、不影响 ok；F4: 入 issues 且 warnings=[]、ok=false', () => {
  const relations = [rel('r1', 'J', [P('p2'), P('p4'), P('p5')]), rel('r2', 'M', [P('p5'), P('p4'), P('p2')])];
  const base = { relations, propositions: PROPS, guideline: GUIDELINE, mode: 'SUBMIT' };

  const f3 = RelationValidator.validate({ ...base, stage: 'F3' });
  assert.equal(f3.ok, true);
  assert.deepEqual(f3.issues, []);
  assert.equal(f3.warnings.length, 1);
  assert.equal(f3.warnings[0].bizCode, 'VALIDATION_JM_AMBIGUOUS');
  assert.equal(f3.warnings[0].targetKey, 'J|p2|p4|p5');

  const f4 = RelationValidator.validate({ ...base, stage: 'F4' });
  assert.equal(f4.ok, false);
  assert.deepEqual(f4.warnings, []);
  assert.equal(f4.issues.length, 1);
  assert.equal(f4.issues[0].bizCode, 'VALIDATION_JM_AMBIGUOUS');

  // mode 不改变分级
  const f4Save = RelationValidator.validate({ ...base, stage: 'F4', mode: 'SAVE' });
  assert.equal(f4Save.ok, false);
  assert.equal(f4Save.issues.length, 1);

  // detectJmConflicts 形状（targetKey 取 J 形式键）
  const conflicts = RelationValidator.detectJmConflicts(relations);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(conflicts[0], {
    bizCode: 'VALIDATION_JM_AMBIGUOUS',
    targetKey: 'J|p2|p4|p5',
    relCodes: ['r1', 'r2'],
    detail: conflicts[0].detail,
  });

  // 不同元数 / 不同端点集 / 只有 J → 无冲突
  assert.deepEqual(RelationValidator.detectJmConflicts([rel('r1', 'J', [P('p1'), P('p2')]), rel('r2', 'M', [P('p1'), P('p2'), P('p3')])]), []);
  assert.deepEqual(RelationValidator.detectJmConflicts([rel('r1', 'J', [P('p1'), P('p2')]), rel('r2', 'M', [P('p1'), P('p3')])]), []);
  assert.deepEqual(RelationValidator.detectJmConflicts([rel('r1', 'J', [P('p1'), P('p2')]), rel('r2', 'J', [P('p3'), P('p4')])]), []);
});

test('validate: 6 个错误码均可达且 issues[].bizCode 为唯一字段名', () => {
  const report = RelationValidator.validate({
    relations: [
      rel('r1', 'X', [P('p1'), P('p2')]), // 类型不允许
      rel('r2', 'S', [P('p1'), P('p2'), P('p3')]), // 元数
      rel('r3', 'S', [P('p1'), R('r3')]), // 自引用
      rel('r4', 'S', [P('p1'), P('p9')]), // 端点非法
      rel('r5', 'J', [P('p1'), P('p2')]),
      rel('r6', 'J', [P('p2'), P('p1')]), // 重复键
      rel('r7', 'M', [P('p1'), P('p2')]), // J/M 冲突
    ],
    propositions: PROPS,
    guideline: GUIDELINE,
    stage: 'F4',
    mode: 'SUBMIT',
  });

  const codes = new Set(issueCodes(report.issues));
  for (const expected of [
    'VALIDATION_RELATION_TYPE_NOT_ALLOWED',
    'VALIDATION_ARITY_INVALID',
    'VALIDATION_NESTING_INCONSISTENT',
    'VALIDATION_ENDPOINT_INVALID',
    'VALIDATION_DUPLICATE_RELATION_KEY',
    'VALIDATION_JM_AMBIGUOUS',
  ]) {
    assert.ok(codes.has(expected), `缺少 ${expected}`);
  }
  for (const issue of report.issues) {
    assert.equal(typeof issue.bizCode, 'string');
    assert.equal(issue.code, undefined);
  }
  assert.equal(report.ok, false);
  assert.deepEqual(report.warnings, []);
});
