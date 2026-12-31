'use strict';

const {
  createAnnotationVersionRepo,
  createPropositionRepo,
  createRelationRepo,
  createFinalSetRepo,
  createDiagramLayoutRepo,
} = require('./repo');
const {
  createAnnotationService,
  createAnnotationQueryPort,
  createAnnotationReadPort,
  createAnnotationResultPort,
} = require('./service');
const { createAnnotationRouters } = require('./api');

/**
 * annotation 模块出口（唯一对外可见面）。
 *
 * 边界（设计 §3.2、表 3-3、spec §1.2 / §1.3）：
 * - 跨模块**只能**经 `ports` 调用（表 6-4）；禁止 import 本模块 repo、禁止直接读写
 *   annotation_versions / propositions / relations / unique_* / proposition_mappings /
 *   diagram_layouts（ADR-05/07 结果集归 annotation）；
 * - 结果集写入只经 `ports.annotationResultPort`（6 方法，内部 FinalSetBuilder），
 *   且只使用调用方 tx，绝不 commit / rollback；
 * - 状态迁移不直接写表，调用 task 模块 `WorkflowPort.apply`（由 container 注入）；
 * - annotation 位于依赖 DAG 第 3 层：kernel/domain ← guide ← task ← annotation。
 *
 * 负责 RID/UC：RID-F3（四阶段个人标注）、UC-06（命题标注）/UC-07（命题定版）/UC-08（关系标注）/
 * UC-09（标注侧结构与图示校验）；BR-21～BR-43。
 */

/** 表 6-4 声明的跨模块端口名（跨模块唯一可见面）。 */
const PORTS = Object.freeze([
  'annotationQueryPort',
  'annotationReadPort',
  'annotationResultPort',
]);

/**
 * 端口签名登记（设计表 6-4 / spec §2.6；实现见 service/index.js）：
 *
 * AnnotationQueryPort（只读，供 adjudication / export ResultQueryService / teaching）：
 * - `getFormedPropositionSet(conn, taskDocumentId) → Promise<object|null>`
 * - `listSubmittedRelationVersions(conn, taskDocumentId, roundNo) → Promise<object[]>`
 * - `listUniqueRelationSet(conn, uniqueRelationSetId) → Promise<object|null>`
 * - `listPendingRemap(conn, upsSetId) → Promise<object[]>`
 * - `getFinalGraph(conn, uniqueRelationSetId) → Promise<object|null>`
 * - `getWorkbenchOrComputedLayout(conn, adjudicationId|null, relations, propositions) → Promise<object|null>`
 *
 * AnnotationReadPort（PendingBlockChecker / validateItems 专用轻量读模型）：
 * - `collectPendingRelations(conn, taskDocumentId, roundNo) → Promise<PendingRelationItem[]>`
 *   PendingRelationItem = {relationId, versionId, relationCode, targetKey, status, reason}
 * - `listRelationCandidates(conn, taskDocumentId, roundNo) → Promise<RelationCandidateDTO[]>`
 *
 * AnnotationResultPort（结果集**唯一写通道**，只用调用方 tx，绝不 commit / rollback）：
 * - `commitUniquePropositionSet(tx, {taskId, taskDocumentId, adjudicationId, guidelineVersionId,
 *    basedOnVersionIds, items, formedBy}) → Promise<{uniquePropositionSetId, revisionNo,
 *    propositionCount, mappingCount, mappingPendingCount}>`
 * - `commitUniqueRelationSet(tx, {taskId, taskDocumentId, adjudicationId, guidelineVersionId,
 *    uniquePropositionSetId, basedOnVersionIds, items, declareNoRelation, noRelationReason?,
 *    formedBy}) → Promise<{uniqueRelationSetId, relationCount, declareNoRelation}>`
 * - `reviseUniquePropositionSet(tx, {taskId, taskDocumentId, adjudicationId, roundNo,
 *    baseRevisionNo, kind, payload, changeReason, operatorId, traceId}) → Promise<RevisionResultVO>`
 * - `buildFinalSnapshotSource(tx, ctx) → Promise<SnapshotSource>`（9 字段，含 frozenBy）
 * - `applyRelationRemediation(tx, {taskDocumentId, adjudicationId, items}) →
 *    Promise<{resolvedTargetKeys, rejectedTargetKeys, updatedRelationIds}>`
 * - `saveWorkbenchDiagram(tx, {taskDocumentId, adjudicationId, layoutJson, layoutVersion?}) →
 *    Promise<{adjudicationId, layoutVersion, diagramHash, savedAt}>`
 */

/**
 * 装配 annotation 模块：repo 族 → service/端口 → router。
 *
 * @param {object} [deps] 由 server/container.js 注入：
 *   `{ pool, http, txKernel, permissionService, auditService, taskAccessPort,
 *      taskDocumentQueryPort, workflowPort, guideQueryPort, send }`
 * @returns {{name:string, ports:object, service:object, routers:Array<{path:string, router:object}>}}
 */
function createAnnotationModule(deps = {}) {
  const annotationVersionRepo = createAnnotationVersionRepo();
  const propositionRepo = createPropositionRepo();
  const relationRepo = createRelationRepo();
  const finalSetRepo = createFinalSetRepo();
  const diagramLayoutRepo = createDiagramLayoutRepo();
  const repos = {
    annotationVersionRepo,
    propositionRepo,
    relationRepo,
    finalSetRepo,
    diagramLayoutRepo,
  };

  const annotationResultPort = createAnnotationResultPort({ ...deps, ...repos });
  const annotationQueryPort = createAnnotationQueryPort({ ...deps, ...repos });
  const annotationReadPort = createAnnotationReadPort({ ...deps, ...repos });
  const annotationService = createAnnotationService({
    ...deps,
    ...repos,
    annotationResultPort,
  });
  const routers = createAnnotationRouters({ ...deps, annotationService });

  return {
    name: 'annotation',
    ports: { annotationQueryPort, annotationReadPort, annotationResultPort },
    service: { annotationService },
    routers,
  };
}

module.exports = { createAnnotationModule, PORTS };
