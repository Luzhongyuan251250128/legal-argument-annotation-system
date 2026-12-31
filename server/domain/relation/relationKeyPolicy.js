'use strict';

/**
 * 关系判重键策略（见 docs/specs/kernel-domain.md §3.7、KD-Q3 §3.3 C）。
 *
 * 键格式（冻结）：`typeCode + '|' + refs.join('|')`
 *  - S/A 按输入端点顺序（有序，`S|p1|p2 !== S|p2|p1`）；
 *  - J/M/I 端点 ref 按 JS 字符串升序排序（无序，`J|p2|p4|p5 === J|p5|p4|p2`）；
 *  - 嵌套关系端点用子关系 `relCode`（如 `A|p3|r1`）；
 *  - I 的“片段对多重集”不进入 dedupKey（键只含类型 + 无序命题对）。
 * `guideline` 缺省或未含该类型定义时回退内置元数据（S/A 2 元有序、J/M/I ≥2 元无序）。
 */

/** 内置关系类型元数据（缺省回退；见 §3.6/§3.7） */
const BUILTIN_RELATION_META = Object.freeze({
  S: Object.freeze({ code: 'S', minArity: 2, maxArity: 2, ordered: true }),
  A: Object.freeze({ code: 'A', minArity: 2, maxArity: 2, ordered: true }),
  M: Object.freeze({ code: 'M', minArity: 2, maxArity: Infinity, ordered: false }),
  J: Object.freeze({ code: 'J', minArity: 2, maxArity: Infinity, ordered: false }),
  I: Object.freeze({ code: 'I', minArity: 2, maxArity: Infinity, ordered: false }),
});

const BUILTIN_TYPE_CODES = Object.freeze(['S', 'A', 'M', 'J', 'I']);

/**
 * 取端点 ref（字符串端点或 `{ kind, ref }`）。
 * @param {any} endpoint
 * @returns {string}
 */
function refOf(endpoint) {
  if (typeof endpoint === 'string') return endpoint;
  if (endpoint && typeof endpoint === 'object' && typeof endpoint.ref === 'string') return endpoint.ref;
  throw new TypeError('EndpointRef must be a string or { kind, ref }');
}

/**
 * 取关系类型的元数据：`guideline.relationTypes[]` 优先，缺省回退内置元数据；未知类型返回 null。
 * @param {string} typeCode
 * @param {{ relationTypes?: Array<{ code: string, minArity?: number, maxArity?: number|null, ordered?: boolean }> }} [guideline]
 * @returns {{ code: string, minArity: number, maxArity: number, ordered: boolean }|null}
 */
function getRelationMeta(typeCode, guideline) {
  const builtin = Object.prototype.hasOwnProperty.call(BUILTIN_RELATION_META, typeCode) ? BUILTIN_RELATION_META[typeCode] : null;
  const list = guideline && Array.isArray(guideline.relationTypes) ? guideline.relationTypes : null;
  const declared = list ? list.find((t) => t && t.code === typeCode) : null;
  if (!declared) return builtin ? { ...builtin } : null;
  if (!builtin && !declared) return null;
  const minArity = declared.minArity !== undefined && declared.minArity !== null ? declared.minArity : builtin ? builtin.minArity : 2;
  const maxArity =
    declared.maxArity === null || declared.maxArity === undefined
      ? builtin
        ? builtin.maxArity
        : Infinity
      : declared.maxArity;
  const ordered = declared.ordered === undefined || declared.ordered === null ? (builtin ? builtin.ordered : false) : Boolean(declared.ordered);
  return { code: typeCode, minArity, maxArity, ordered };
}

/**
 * 计算关系判重键。
 * @param {string} typeCode 'S'|'A'|'M'|'J'|'I'
 * @param {Array<{ kind?: string, ref: string }|string>} endpoints
 * @param {{ relationTypes?: Array<{ code: string, minArity?: number, maxArity?: number|null, ordered?: boolean }> }} [guideline]
 * @returns {string}
 */
function keyOf(typeCode, endpoints, guideline) {
  if (typeof typeCode !== 'string' || typeCode === '') throw new TypeError('RelationKeyPolicy.keyOf requires typeCode');
  const list = Array.isArray(endpoints) ? endpoints : [];
  const refs = list.map(refOf);
  const meta = getRelationMeta(typeCode, guideline);
  const ordered = meta ? meta.ordered : typeCode === 'S' || typeCode === 'A';
  const orderedRefs = ordered ? refs.slice() : refs.slice().sort();
  return `${typeCode}|${orderedRefs.join('|')}`;
}

const RelationKeyPolicy = Object.freeze({ keyOf });

module.exports = { RelationKeyPolicy, keyOf, getRelationMeta, refOf, BUILTIN_TYPE_CODES, BUILTIN_RELATION_META };
