'use strict';

const { notImplemented } = require('../../shared/notImplemented');

/**
 * annotation 模块数据访问层（AnnotationRepo 族）。
 *
 * 归属表（设计表 3-1、spec §3.3）：annotation_versions、propositions、relations、relation_endpoints、
 * unique_proposition_sets、unique_propositions、proposition_mappings、unique_proposition_revisions、
 * unique_relation_sets、unique_relations、unique_relation_endpoints、diagram_layouts。
 * 分层约束（ADR-02 / spec §1.2）：本模块唯一 SQL 位置；只收 tx / conn；不 commit / rollback；
 * 不返回业务码；不访问其他模块的表（跨模块经端口）。
 *
 * 结果集写入口（ADR-05/07、spec §3.3）：唯一命题集/唯一关系集等结果集表的写入
 * **只经 `AnnotationResultPort`**（annotation 内部 FinalSetBuilder 实现），adjudication 不直连本 repo。
 *
 * 列名以 db-migration 的 `database/schema_v2.sql` 为唯一真源；
 * 方法签名属模块内部接口，T7/T8 落地时可按需要调整。
 */

/**
 * @returns {object} AnnotationVersionRepo（annotation_versions 表）
 */
function createAnnotationVersionRepo() {
  return {
    /** 当前用户本轮某阶段的版本行（DRAFT/SUBMITTED/FROZEN/SUPERSEDED）。 */
    async findCurrent(conn, { taskDocumentId, roundNo, stage, annotatorId }) {
      return notImplemented('annotation.AnnotationVersionRepo.findCurrent', 'T7');
    },

    /** 本轮全部个人版本（并排工作台列 / 待裁定候选）。 */
    async listByRound(conn, { taskDocumentId, roundNo, stage, statuses }) {
      return notImplemented('annotation.AnnotationVersionRepo.listByRound', 'T8');
    },

    /** 按 id（含状态流转与 idempotency 结果回填）。 */
    async findById(conn, annotationVersionId) {
      return notImplemented('annotation.AnnotationVersionRepo.findById', 'T7');
    },

    /** 首次保存草稿建行（version_no=1, status='DRAFT'）；`version` 供乐观锁。 */
    async insertDraft(tx, row) {
      return notImplemented('annotation.AnnotationVersionRepo.insertDraft', 'T7');
    },

    /** 乐观锁更新草稿内容指纹/计数（`WHERE id=? AND version=?`，0 行 → 409 CONFLICT_VERSION_STALE）。 */
    async bumpDraft(tx, annotationVersionId, expectedVersion, patch) {
      return notImplemented('annotation.AnnotationVersionRepo.bumpDraft', 'T7');
    },

    /** 定版/提交/作废（DRAFT→FROZEN、DRAFT→SUBMITTED、旧版→SUPERSEDED）。 */
    async updateStatus(tx, annotationVersionId, patch) {
      return notImplemented('annotation.AnnotationVersionRepo.updateStatus', 'T7');
    },

    /**
     * 删除某用户在某文书某阶段的草稿版本（成员改派级联清理，B5/G-08：含 propositions /
     * relations / relation_endpoints / 对应 diagram_layouts）。
     * 注：由 PUT /tasks/:taskId/documents/:documentId/members（task 侧）触发，但表归 annotation 所有，
     * 因此只能由 annotation 侧端口方法调用（表 6-4 暂无对应方法，T6/T8 落地前需与 lead/kernel 确认
     * 补一个清理端口方法，见 T1 交付说明的契约缺口）。
     */
    async deleteDraftsByOwner(tx, { taskDocumentId, userId, versionIds }) {
      return notImplemented('annotation.AnnotationVersionRepo.deleteDraftsByOwner', 'T6');
    },

    /** 该用户在该文书是否存在任意阶段版本（独立性检查输入之一，TaskAccessPort.check）。 */
    async hasAnyVersionByAnnotator(conn, { taskDocumentId, userId }) {
      return notImplemented('annotation.AnnotationVersionRepo.hasAnyVersionByAnnotator', 'T6');
    },

    /** 删除旧版本前取子表 id 清单（级联清理用）。 */
    async listVersionIdsByOwner(conn, { taskDocumentId, userId, statuses }) {
      return notImplemented('annotation.AnnotationVersionRepo.listVersionIdsByOwner', 'T6');
    },
  };
}

/**
 * @returns {object} PropositionRepo（propositions 表）
 */
function createPropositionRepo() {
  return {
    async listByVersion(conn, annotationVersionId) {
      return notImplemented('annotation.PropositionRepo.listByVersion', 'T7');
    },

    /** 草稿保存为整体替换（先删后插，同一事务内）。 */
    async replaceByVersion(tx, annotationVersionId, rows) {
      return notImplemented('annotation.PropositionRepo.replaceByVersion', 'T7');
    },

    async deleteByVersionIds(tx, versionIds) {
      return notImplemented('annotation.PropositionRepo.deleteByVersionIds', 'T7');
    },
  };
}

/**
 * @returns {object} RelationRepo（relations / relation_endpoints 表）
 */
function createRelationRepo() {
  return {
    async listByVersion(conn, annotationVersionId) {
      return notImplemented('annotation.RelationRepo.listByVersion', 'T8');
    },

    /** 草稿保存为整体替换；`active_dedup_key` 唯一索引兜底判重（仅 ACTIVE 行参与）。 */
    async replaceByVersion(tx, annotationVersionId, relations, endpointsByRelation) {
      return notImplemented('annotation.RelationRepo.replaceByVersion', 'T8');
    },

    /** 端点必须属于当前 FORMED 唯一命题集（E09/E10 守卫输入）。 */
    async listEndpointsByVersion(conn, annotationVersionId) {
      return notImplemented('annotation.RelationRepo.listEndpointsByVersion', 'T8');
    },

    async deleteByVersionIds(tx, versionIds) {
      return notImplemented('annotation.RelationRepo.deleteByVersionIds', 'T8');
    },
  };
}

/**
 * @returns {object} FinalSetRepo（unique_proposition_sets / unique_propositions / proposition_mappings /
 *   unique_proposition_revisions / unique_relation_sets / unique_relations / unique_relation_endpoints）
 *
 * 仅由 `AnnotationResultPort`（FinalSetBuilder）与 `AnnotationQueryPort` 内部使用；
 * adjudication 不得直接使用（ADR-05/07）。
 */
function createFinalSetRepo() {
  return {
    /* ---- 唯一命题集 ---- */
    async findFormedPropositionSet(conn, taskDocumentId) {
      return notImplemented('annotation.FinalSetRepo.findFormedPropositionSet', 'T8');
    },
    async insertPropositionSet(tx, row) {
      return notImplemented('annotation.FinalSetRepo.insertPropositionSet', 'T8');
    },
    async insertUniquePropositions(tx, rows) {
      return notImplemented('annotation.FinalSetRepo.insertUniquePropositions', 'T8');
    },
    async insertPropositionMappings(tx, rows) {
      return notImplemented('annotation.FinalSetRepo.insertPropositionMappings', 'T8');
    },
    async insertPropositionRevision(tx, row) {
      return notImplemented('annotation.FinalSetRepo.insertPropositionRevision', 'T10');
    },
    async markPropositionSetSuperseded(tx, setId) {
      return notImplemented('annotation.FinalSetRepo.markPropositionSetSuperseded', 'T10');
    },

    /* ---- 唯一关系集 ---- */
    async findActiveRelationSet(conn, taskDocumentId) {
      return notImplemented('annotation.FinalSetRepo.findActiveRelationSet', 'T10');
    },
    async insertRelationSet(tx, row) {
      return notImplemented('annotation.FinalSetRepo.insertRelationSet', 'T10');
    },
    async insertUniqueRelations(tx, rows) {
      return notImplemented('annotation.FinalSetRepo.insertUniqueRelations', 'T10');
    },
    async insertUniqueRelationEndpoints(tx, rows) {
      return notImplemented('annotation.FinalSetRepo.insertUniqueRelationEndpoints', 'T10');
    },
  };
}

/**
 * @returns {object} DiagramLayoutRepo（diagram_layouts 表）
 *
 * owner_type ∈ 'ANNOTATION_VERSION' | 'UNIQUE_RELATION_SET' | 'ADJUDICATION_DRAFT'
 * （草稿工作台布局 owner_type='ADJUDICATION_DRAFT'、owner_id=adjudications.id，经 AnnotationResultPort 写入）。
 */
function createDiagramLayoutRepo() {
  return {
    async findByOwner(conn, ownerType, ownerId) {
      return notImplemented('annotation.DiagramLayoutRepo.findByOwner', 'T8');
    },

    /** 首次写入 layout_version=1；已存在则按 `layout_version` 乐观锁更新。 */
    async upsert(tx, row) {
      return notImplemented('annotation.DiagramLayoutRepo.upsert', 'T8');
    },

    async deleteByOwner(tx, ownerType, ownerId) {
      return notImplemented('annotation.DiagramLayoutRepo.deleteByOwner', 'T6');
    },
  };
}

module.exports = {
  createAnnotationVersionRepo,
  createPropositionRepo,
  createRelationRepo,
  createFinalSetRepo,
  createDiagramLayoutRepo,
};
