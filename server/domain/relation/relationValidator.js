'use strict';

/**
 * 关系结构规则：类型/元数、嵌套/环/深度、端点域、判重、J-M 二选一
 * （BR-39、BR-82 配套；见 docs/specs/kernel-domain.md §3.7、KD-Q3 §3.3 C）。
 *
 * 纯函数，不涉及条目、理由、图示、角色；不依赖数据库/Express。
 * 分级：F3 结构问题入 `issues`、J/M 冲突仅入 `warnings`（不影响 ok）；F4 全部入 `issues`、`warnings = []`；`mode` 不改变分级。
 * 空关系 → `{ ok:true, issues:[], warnings:[], normalizedRelations:[] }`，不产生 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`（该码只属图示检查）。
 */

const { keyOf, getRelationMeta, refOf, BUILTIN_TYPE_CODES } = require('./relationKeyPolicy');

const DEFAULT_MAX_DEPTH = 5;

const BIZ = Object.freeze({
  TYPE_NOT_ALLOWED: 'VALIDATION_RELATION_TYPE_NOT_ALLOWED',
  ARITY_INVALID: 'VALIDATION_ARITY_INVALID',
  NESTING_INCONSISTENT: 'VALIDATION_NESTING_INCONSISTENT',
  ENDPOINT_INVALID: 'VALIDATION_ENDPOINT_INVALID',
  DUPLICATE_RELATION_KEY: 'VALIDATION_DUPLICATE_RELATION_KEY',
  JM_AMBIGUOUS: 'VALIDATION_JM_AMBIGUOUS',
});

/**
 * 委托 `RelationKeyPolicy.keyOf`。
 * @param {string} typeCode
 * @param {Array<{ kind?: string, ref: string }|string>} endpoints
 * @param {any} [guideline]
 * @returns {string}
 */
function computeKey(typeCode, endpoints, guideline) {
  return keyOf(typeCode, endpoints, guideline);
}

/**
 * guideline 声明的关系类型码集合；未声明时回退内置 5 类。
 * @param {any} guideline
 * @returns {string[]}
 */
function allowedTypeCodes(guideline) {
  const list = guideline && Array.isArray(guideline.relationTypes) ? guideline.relationTypes : null;
  if (list && list.length > 0) return list.map((t) => t && t.code).filter((c) => typeof c === 'string');
  return BUILTIN_TYPE_CODES.slice();
}

/**
 * 校验关系类型码与端点元数。
 * @param {{ typeCode?: string, endpoints?: Array<any> }} relation
 * @param {any} [guideline]
 * @returns {Array<{ bizCode: string, detail: string }>}
 */
function validateType(relation, guideline) {
  const issues = [];
  const typeCode = relation ? relation.typeCode : undefined;
  const allowed = allowedTypeCodes(guideline);
  const isBuiltin = BUILTIN_TYPE_CODES.includes(typeCode);

  if (!isBuiltin || !allowed.includes(typeCode)) {
    issues.push({
      bizCode: BIZ.TYPE_NOT_ALLOWED,
      detail: `关系类型码 ${String(typeCode)} 不在允许集合 [${allowed.join(', ')}] 内`,
    });
  }

  const meta = getRelationMeta(typeCode, guideline);
  if (meta) {
    const endpoints = Array.isArray(relation && relation.endpoints) ? relation.endpoints : [];
    const n = endpoints.length;
    const minArity = meta.minArity === undefined || meta.minArity === null ? 2 : meta.minArity;
    const maxArity = meta.maxArity === undefined || meta.maxArity === null ? Infinity : meta.maxArity;
    if (n < minArity || n > maxArity) {
      issues.push({
        bizCode: BIZ.ARITY_INVALID,
        detail: `关系类型 ${typeCode} 端点数为 ${n}，不满足元数约束 [${minArity}, ${maxArity === Infinity ? '∞' : maxArity}]`,
      });
    }
  }

  return issues;
}

/**
 * 取合法命题端点集合（`propositions` 可为命题对象或 `propCode` 字符串）。
 * @param {any} propositions
 * @returns {Set<string>}
 */
function collectPropCodes(propositions) {
  const set = new Set();
  const list = Array.isArray(propositions) ? propositions : [];
  for (const prop of list) {
    if (typeof prop === 'string') {
      set.add(prop);
    } else if (prop && typeof prop === 'object') {
      if (typeof prop.propCode === 'string') set.add(prop.propCode);
      else if (typeof prop.ref === 'string') set.add(prop.ref);
    }
  }
  return set;
}

/**
 * 取嵌套子关系 relCode 列表（仅 `kind:'RELATION'` 端点）。
 * @param {any} relation
 * @returns {string[]}
 */
function childRelationCodes(relation) {
  const endpoints = relation && Array.isArray(relation.endpoints) ? relation.endpoints : [];
  const refs = [];
  for (const ep of endpoints) {
    if (!ep || typeof ep !== 'object') continue;
    if (ep.kind !== 'RELATION') continue;
    if (typeof ep.ref === 'string' && ep.ref !== '') refs.push(ep.ref);
  }
  return refs;
}

/**
 * 把环旋转到最小元素起点（保证同一环表示唯一）。
 * @param {string[]} cycle
 * @returns {string[]}
 */
function rotateToMin(cycle) {
  let minIdx = 0;
  for (let i = 1; i < cycle.length; i += 1) {
    if (cycle[i] < cycle[minIdx]) minIdx = i;
  }
  return cycle.slice(minIdx).concat(cycle.slice(0, minIdx));
}

/**
 * 在 relCode 嵌套图中枚举有向环（去重，按旋转规范化）。
 * @param {Map<string, string[]>} edges
 * @returns {string[][]}
 */
function collectCycles(edges) {
  const color = new Map();
  const stack = [];
  const cycles = [];
  const seen = new Set();

  const visit = (node) => {
    color.set(node, 'gray');
    stack.push(node);
    for (const next of edges.get(node) || []) {
      if (!edges.has(next)) continue;
      const state = color.get(next);
      if (state === 'gray') {
        const startIdx = stack.indexOf(next);
        if (startIdx >= 0) {
          const rotated = rotateToMin(stack.slice(startIdx));
          const key = rotated.join('->');
          if (!seen.has(key)) {
            seen.add(key);
            cycles.push(rotated);
          }
        }
      } else if (!state) {
        visit(next);
      }
    }
    stack.pop();
    color.set(node, 'black');
  };

  for (const node of edges.keys()) {
    if (!color.get(node)) visit(node);
  }
  return cycles;
}

/**
 * 嵌套/环/深度检测（`validate` 内部子函数，同时具名导出供单测定向调用）。
 *  - 自引用（关系以自身 relCode 为端点）→ `VALIDATION_NESTING_INCONSISTENT`；
 *  - 嵌套环 → `VALIDATION_NESTING_INCONSISTENT`；
 *  - 嵌套深度超过 `options.maxDepth`（缺省 5；叶子关系深度为 1）→ `VALIDATION_NESTING_INCONSISTENT`。
 * @param {Array<any>} relations
 * @param {{ maxDepth?: number }} [options]
 * @returns {Array<{ bizCode: string, targetKey?: string, detail: string }>}
 */
function validateNestingAndLogic(relations, options = {}) {
  const list = Array.isArray(relations) ? relations : [];
  const rawMaxDepth = options && options.maxDepth !== undefined && options.maxDepth !== null ? options.maxDepth : DEFAULT_MAX_DEPTH;
  const maxDepth = Number.isFinite(rawMaxDepth) ? rawMaxDepth : DEFAULT_MAX_DEPTH;
  const issues = [];

  /** @type {Map<string, any>} relCode → relation（首个） */
  const byCode = new Map();
  for (const rel of list) {
    if (!rel || typeof rel !== 'object') continue;
    if (typeof rel.relCode === 'string' && rel.relCode !== '' && !byCode.has(rel.relCode)) byCode.set(rel.relCode, rel);
  }

  // 1) 自引用
  const selfRefReported = new Set();
  for (const rel of list) {
    if (!rel || typeof rel !== 'object') continue;
    const self = rel.relCode;
    if (typeof self !== 'string' || self === '') continue;
    if (childRelationCodes(rel).includes(self) && !selfRefReported.has(self)) {
      selfRefReported.add(self);
      issues.push({ bizCode: BIZ.NESTING_INCONSISTENT, targetKey: self, detail: `关系 ${self} 不得以自身为端点（自引用）` });
    }
  }

  // 2) 嵌套环（排除自引用，自引用已单独报告）
  const edges = new Map();
  for (const [code, rel] of byCode.entries()) {
    edges.set(
      code,
      childRelationCodes(rel).filter((child) => child !== code)
    );
  }
  for (const cycle of collectCycles(edges)) {
    if (cycle.length < 2) continue;
    issues.push({
      bizCode: BIZ.NESTING_INCONSISTENT,
      targetKey: cycle.join('->'),
      detail: `嵌套关系成环：${cycle.join(' -> ')} -> ${cycle[0]}`,
    });
  }

  // 3) 嵌套深度（叶子关系深度 = 1）
  const depthMemo = new Map();
  const depthOf = (code, visiting) => {
    if (depthMemo.has(code)) return depthMemo.get(code);
    if (visiting.has(code)) return 0; // 环：由 2) 报告，深度计算跳过
    const rel = byCode.get(code);
    if (!rel) return 0;
    visiting.add(code);
    let maxChild = 0;
    for (const child of childRelationCodes(rel)) {
      if (child === code || !byCode.has(child)) continue;
      maxChild = Math.max(maxChild, depthOf(child, visiting));
    }
    visiting.delete(code);
    const depth = 1 + maxChild;
    depthMemo.set(code, depth);
    return depth;
  };

  for (let idx = 0; idx < list.length; idx += 1) {
    const rel = list[idx];
    if (!rel || typeof rel !== 'object') continue;
    const code = typeof rel.relCode === 'string' && rel.relCode !== '' ? rel.relCode : null;
    const children = childRelationCodes(rel).filter((child) => byCode.has(child) && child !== code);
    let childMax = 0;
    for (const child of children) {
      childMax = Math.max(childMax, depthOf(child, new Set(code ? [code] : [])));
    }
    const depth = 1 + childMax;
    if (depth > maxDepth) {
      issues.push({
        bizCode: BIZ.NESTING_INCONSISTENT,
        targetKey: code || `relations[${idx}]`,
        detail: `嵌套深度 ${depth} 超过上限 ${maxDepth}`,
      });
    }
  }

  return issues;
}

/**
 * 端点域校验：命题端点须在 `propositions` 中；嵌套端点须为已定义子关系 relCode（自引用由嵌套检测负责）。
 * @param {any} relation
 * @param {number} index
 * @param {Set<string>} propCodes
 * @param {Set<string>} relCodes
 * @returns {Array<{ bizCode: string, path: string, detail: string }>}
 */
function validateEndpoints(relation, index, propCodes, relCodes) {
  const issues = [];
  const endpoints = relation && Array.isArray(relation.endpoints) ? relation.endpoints : null;
  if (!endpoints) {
    issues.push({ bizCode: BIZ.ENDPOINT_INVALID, path: `relations[${index}].endpoints`, detail: 'endpoints 必须为端点数组' });
    return issues;
  }
  const selfCode = relation && typeof relation.relCode === 'string' ? relation.relCode : null;

  endpoints.forEach((ep, j) => {
    const path = `relations[${index}].endpoints[${j}]`;
    if (!ep || typeof ep !== 'object' || typeof ep.ref !== 'string' || ep.ref === '') {
      issues.push({ bizCode: BIZ.ENDPOINT_INVALID, path, detail: '端点必须为 { kind, ref } 且 ref 非空' });
      return;
    }
    if (ep.kind === 'PROPOSITION') {
      if (!propCodes.has(ep.ref)) {
        issues.push({ bizCode: BIZ.ENDPOINT_INVALID, path, detail: `命题端点 ${ep.ref} 不在命题集合内` });
      }
      return;
    }
    if (ep.kind === 'RELATION') {
      if (selfCode !== null && ep.ref === selfCode) return; // 自引用 → 嵌套检测
      if (!relCodes.has(ep.ref)) {
        issues.push({ bizCode: BIZ.ENDPOINT_INVALID, path, detail: `嵌套端点 ${ep.ref} 不是已定义的子关系 relCode` });
      }
      return;
    }
    issues.push({ bizCode: BIZ.ENDPOINT_INVALID, path, detail: `端点 kind=${String(ep.kind)} 非法（仅 PROPOSITION|RELATION）` });
  });

  return issues;
}

/**
 * 关系判重：按 `computeKey` 分组，同键多于 1 条合并为一个 `Conflict`。
 * @param {Array<any>} relations
 * @param {any} [guideline]
 * @returns {Array<{ bizCode: string, targetKey: string, relCodes: string[], detail: string }>}
 */
function detectDuplicates(relations, guideline) {
  const list = Array.isArray(relations) ? relations : [];
  const groups = new Map();
  list.forEach((rel, idx) => {
    if (!rel || typeof rel !== 'object') return;
    const key = computeKey(rel.typeCode, rel.endpoints, guideline);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ rel, idx });
  });

  const conflicts = [];
  for (const [key, members] of groups.entries()) {
    if (members.length <= 1) continue;
    conflicts.push({
      bizCode: BIZ.DUPLICATE_RELATION_KEY,
      targetKey: key,
      relCodes: members.map((m) => (typeof m.rel.relCode === 'string' && m.rel.relCode !== '' ? m.rel.relCode : `relations[${m.idx}]`)),
      detail: `关系键 ${key} 在同一版本内重复出现 ${members.length} 次`,
    });
  }
  return conflicts;
}

/**
 * J/M 二选一：同元数且端点集相同的有序端点对同时存在 `J` 与 `M` → `VALIDATION_JM_AMBIGUOUS`（targetKey 取 J 形式键）。
 * @param {Array<any>} relations
 * @returns {Array<{ bizCode: string, targetKey: string, relCodes: string[], detail: string }>}
 */
function detectJmConflicts(relations) {
  const list = Array.isArray(relations) ? relations : [];
  const groups = new Map();
  list.forEach((rel, idx) => {
    if (!rel || typeof rel !== 'object') return;
    if (rel.typeCode !== 'J' && rel.typeCode !== 'M') return;
    const endpoints = Array.isArray(rel.endpoints) ? rel.endpoints : [];
    let refs;
    try {
      refs = endpoints.map(refOf).slice().sort();
    } catch (err) {
      return; // 非法端点由 validateEndpoints 报告
    }
    const sig = `${refs.length}|${refs.join('|')}`;
    if (!groups.has(sig)) groups.set(sig, { refs, members: [] });
    groups.get(sig).members.push({ rel, idx });
  });

  const conflicts = [];
  for (const { refs, members } of groups.values()) {
    const hasJ = members.some((m) => m.rel.typeCode === 'J');
    const hasM = members.some((m) => m.rel.typeCode === 'M');
    if (!hasJ || !hasM) continue;
    conflicts.push({
      bizCode: BIZ.JM_AMBIGUOUS,
      targetKey: `J|${refs.join('|')}`,
      relCodes: members.map((m) => (typeof m.rel.relCode === 'string' && m.rel.relCode !== '' ? m.rel.relCode : `relations[${m.idx}]`)),
      detail: `同一端点集（${refs.join(', ')}）同时存在 J 与 M，需标注人员二选一`,
    });
  }
  return conflicts;
}

/**
 * 关系结构校验主入口。
 * @param {{ relations?: Array<any>, propositions?: Array<any>, guideline?: any, stage?: 'F3'|'F4', mode?: 'SAVE'|'SUBMIT', options?: { maxDepth?: number } }} input
 * @returns {{ ok: boolean, issues: any[], warnings: any[], normalizedRelations: any[] }}
 */
function validate(input) {
  const { relations, propositions, guideline, stage, options } = input || {};
  const list = Array.isArray(relations) ? relations : [];
  if (list.length === 0) {
    return { ok: true, issues: [], warnings: [], normalizedRelations: [] };
  }

  const isF4 = stage === 'F4';
  const normalizedRelations = list.map((rel) => ({
    ...(rel && typeof rel === 'object' ? rel : {}),
    dedupKey: computeKey(rel && rel.typeCode, rel && rel.endpoints, guideline),
  }));

  const propCodes = collectPropCodes(propositions);
  const relCodes = new Set();
  for (const rel of list) {
    if (rel && typeof rel.relCode === 'string' && rel.relCode !== '') relCodes.add(rel.relCode);
  }

  const issues = [];
  const warnings = [];

  list.forEach((rel, idx) => {
    const targetKey = normalizedRelations[idx].dedupKey;
    for (const issue of validateType(rel, guideline)) {
      issues.push({ ...issue, path: `relations[${idx}]`, targetKey });
    }
    for (const issue of validateEndpoints(rel, idx, propCodes, relCodes)) {
      issues.push(issue.bizCode === BIZ.ENDPOINT_INVALID ? { ...issue, targetKey } : issue);
    }
  });

  for (const issue of validateNestingAndLogic(list, options)) {
    issues.push(issue);
  }

  for (const conflict of detectDuplicates(list, guideline)) {
    issues.push({ bizCode: conflict.bizCode, targetKey: conflict.targetKey, detail: conflict.detail });
  }

  for (const conflict of detectJmConflicts(list)) {
    const issue = { bizCode: conflict.bizCode, targetKey: conflict.targetKey, detail: conflict.detail };
    if (isF4) issues.push(issue);
    else warnings.push(issue);
  }

  return {
    ok: issues.length === 0,
    issues,
    warnings: isF4 ? [] : warnings,
    normalizedRelations,
  };
}

const RelationValidator = Object.freeze({
  validate,
  validateType,
  validateNestingAndLogic,
  detectDuplicates,
  detectJmConflicts,
  computeKey,
});

module.exports = {
  RelationValidator,
  validate,
  validateType,
  validateNestingAndLogic,
  detectDuplicates,
  detectJmConflicts,
  computeKey,
  DEFAULT_MAX_DEPTH,
};
