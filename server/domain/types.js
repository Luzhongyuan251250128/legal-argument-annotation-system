'use strict';

/**
 * 共享领域 typedef（纯 JSDoc 声明文件，无运行时逻辑；字段冻结见 docs/specs/kernel-domain.md §3.6 与 KD-Q3 §3.2）。
 * 改字段只改本文件与对应单测。
 */

/**
 * UTF-16 码元闭开区间 `[start, end)`。
 * @typedef {{ start: number, end: number }} CharRange
 */

/**
 * 命题候选（保存/校验入参）。
 * @typedef {{ start: number, end: number, text: string, primaryTypeId?: number|null, secondaryTypeId?: number|null, propCode?: string }} PropositionCandidate
 */

/**
 * 命题（已存在/已落库）。
 * @typedef {{ id?: number, propCode: string, start: number, end: number, text?: string, primaryTypeId?: number|null, secondaryTypeId?: number|null }} Proposition
 */

/**
 * 个人命题引用（映射入参）。
 * @typedef {{ id: number, start: number, end: number, text?: string }} PropositionRef
 */

/**
 * 唯一命题引用（映射入参/快照）。
 * @typedef {{ id?: number, propCode?: string, start: number, end: number, text?: string, primaryTypeId?: number|null, secondaryTypeId?: number|null }} UniquePropositionRef
 */

/**
 * 文书上下文（裁判理由区间 + 全文 + UTF-16 长度）。
 * @typedef {{ sourceText: string, reasonStart: number, reasonEnd: number, textLengthUtf16: number }} TaskDocumentContext
 */

/**
 * 命题区间校验结果（BR-23）。
 * @typedef {{ ok: boolean, conflictPropCodes: string[], reason: string|null, range: { start: number, end: number }|null }} ConflictResult
 */

/**
 * 个人命题 → 唯一命题映射结果。
 * @typedef {{ personalId: number, uniqueId: number|null, status: 'MAPPED'|'PENDING_REMAP' }} MappingResult
 */

/**
 * 关系结构冲突（判重 / J-M 二选一）。
 * @typedef {{ bizCode: string, targetKey: string, relCodes: string[], detail: string }} Conflict
 */

/**
 * 校验问题条目（统一 `bizCode`，响应层 action/reason 归 backend）。
 * @typedef {{ bizCode: string, path?: string, targetKey?: string, detail?: string, itemKey?: string, field?: string, minLength?: number, actualLength?: number }} ValidationIssue
 */

/**
 * 关系结构校验报告（RelationValidator.validate 返回值）。
 * @typedef {{ ok: boolean, issues: ValidationIssue[], warnings: ValidationIssue[], normalizedRelations: Array<RelationGraph & { dedupKey: string }> }} ValidationReport
 */

/**
 * 关系端点引用：命题用 `propCode`（`p1`），嵌套关系用子关系 `relCode`（`r1`）。
 * @typedef {{ kind: 'PROPOSITION'|'RELATION', ref: string }} EndpointRef
 */

/**
 * 关系图（规范化后的关系）。
 * @typedef {{ relCode?: string, typeCode: 'S'|'A'|'M'|'J'|'I', endpoints: EndpointRef[], expression?: string, status?: 'ACTIVE'|'PENDING_RELABEL'|'PENDING_TIE'|'REJECTED', dedupKey?: string }} RelationGraph
 */

/**
 * 指南类型元数据（关系类型码/元数/有序性）。
 * @typedef {{ relationTypes: Array<{ code: string, minArity?: number, maxArity?: number|null, ordered?: boolean }> }} GuidelineTypesDTO
 */

/**
 * 图示布局 DTO（冻结字段口径，见 KD-Q2 §2.2）。
 * @typedef {{ ownerType: 'ANNOTATION_VERSION'|'UNIQUE_RELATION_SET'|'ADJUDICATION_DRAFT', ownerId: number, layoutJson: { nodes: Array<{ key: string, x: number, y: number }>, edges: Array<{ from: string, to: string, type: 'S'|'A'|'M'|'J'|'I' }>, canvasW?: number, canvasH?: number, zoom?: number }, layoutVersion: number, renderedJson?: object|null, diagramHash?: string|null }} DiagramLayoutDTO
 */

/**
 * 图示一致性检查报告（14 字段冻结）。
 * @typedef {{ consistent: boolean, propositionNodeCount: number, relationNodeCount: number, edgeCount: number, layoutPropNodeCount: number, layoutRelNodeCount: number, isolated: string[], missingEdges: string[], dangling: string[], roleGraph: RoleReport, checks: Array<{ id: string, passed: boolean, skipped?: boolean, detail?: string }>, failedChecks: string[], diagramHash: string, bizCode: string|null }} DiagramCheckReport
 */

/**
 * BR-87 角色推导报告。
 * @typedef {{ roles: Record<string, 'CONCLUSION'|'PREMISE'|'SUB_CONCLUSION'|'UNDETERMINED'>, roots: string[], cycles: string[][] }} RoleReport
 */

/**
 * 10% 颗粒度差异度报告（设计 6-2 逐字）。
 * @typedef {{ algorithmVersion: string, stage: 'PROPOSITION_STRUCTURE'|'RELATION_STRUCTURE', diffPercent: number, thresholdPercent: number, exceeded: boolean, blocking: false, hintCode: 'HINT_GRANULARITY_DIVERGENCE'|null, weights: { boundary: number, label: number, relationStructure: number }, sourceWeights: { boundary: number, label: number, relationStructure: number }, weightsNormalized: boolean, pairs: Array<{ baseVersionId: number, otherVersionId: number, diffPercent: number, exceeded: boolean, components: { boundary: number|null, label: number|null, relationStructure: number|null } }>, detail?: { matchedCount: number, unmatchedBase: number, unmatchedOther: number } }} GranularityReport
 */

/**
 * 颗粒度差异度配置（可局部覆盖）。
 * @typedef {{ weights: { boundary: number, label: number, relationStructure: number }, subWeights: { type: number, direction: number, arity: number, nesting: number }, thresholdPercent: number, thetaMatch: number, algorithmVersion: string }} GranularityConfig
 */

module.exports = {};
