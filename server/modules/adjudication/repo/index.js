'use strict';

const { notImplemented } = require('../../shared/notImplemented');

/**
 * adjudication 模块数据访问层（AdjudicationRepo / AdjudicationItemRepo / ExpertReferralRepo）。
 *
 * 归属表（设计表 3-1、表 6-5、spec §3.3）：adjudications、adjudication_items、expert_referrals。
 * 分层约束（ADR-02 / spec §1.2）：本模块唯一 SQL 位置；只收 tx / conn；不 commit / rollback；
 * 不返回业务码；**不访问结果集表**（unique_* / relations / proposition_mappings 一律经
 * annotation 端口，ADR-05/07）。
 *
 * 约束要点（表 6-5）：草稿保存 `SELECT … FOR UPDATE` → 无则 INSERT（baseVersion=0）→ 有则
 * `UPDATE … SET version=version+1 WHERE id=? AND version=?`（0 行 → 版本失配 409
 * CONFLICT_VERSION_STALE）；`adjudications UNIQUE(task_document_id, stage, round_no)`；
 * SUBMITTED 后无 UPDATE / DELETE 方法。
 *
 * 列名以 db-migration 的 `database/schema_v2.sql` 为唯一真源；
 * 方法签名属模块内部接口，T9/T10 落地时可按需要调整。
 */

/**
 * @returns {object} AdjudicationRepo（adjudications 表）
 */
function createAdjudicationRepo() {
  return {
    /** 按 (taskDocumentId, stage, roundNo) 查会话行（表 6-5 findByRound）。 */
    async findByRound(conn, taskDocumentId, stage, roundNo) {
      return notImplemented('adjudication.AdjudicationRepo.findByRound', 'T9');
    },

    async findById(conn, adjudicationId) {
      return notImplemented('adjudication.AdjudicationRepo.findById', 'T9');
    },

    /** 首个草稿（baseVersion=0）：INSERT status='DRAFT'、version=1。 */
    async insertDraft(tx, cmd) {
      return notImplemented('adjudication.AdjudicationRepo.insertDraft', 'T9');
    },

    /** 乐观锁更新草稿（0 行 → 版本失配，由 service 映射 409 CONFLICT_VERSION_STALE）。 */
    async updateDraftOptimistic(tx, adjudicationId, expectedVersion, patch) {
      return notImplemented('adjudication.AdjudicationRepo.updateDraftOptimistic', 'T9');
    },

    /** 提交：status='SUBMITTED'，回填 uniquePropositionSetId / uniqueRelationSetId / submittedAt。 */
    async markSubmitted(tx, { adjudicationId, uniquePropositionSetId, uniqueRelationSetId, submittedAt }) {
      return notImplemented('adjudication.AdjudicationRepo.markSubmitted', 'T9');
    },

    /** 重开个人定版：adjudications.status='SUSPENDED'（E05 配套）。 */
    async markSuspended(tx, adjudicationId) {
      return notImplemented('adjudication.AdjudicationRepo.markSuspended', 'T9');
    },

    /** 关系裁定阶段修订命题集后回写 revision 关联（如需独立字段，T10 落地时确认）。 */
    async listByDocumentStage(conn, taskDocumentId, stage) {
      return notImplemented('adjudication.AdjudicationRepo.listByDocumentStage', 'T10');
    },
  };
}

/**
 * @returns {object} AdjudicationItemRepo（adjudication_items 表）
 */
function createAdjudicationItemRepo() {
  return {
    /** @returns {Promise<object[]>} 条目行 */
    async listItems(conn, adjudicationId) {
      return notImplemented('adjudication.AdjudicationItemRepo.listItems', 'T9');
    },

    /** 草稿条目整体替换（先删后插）。 */
    async replaceDraftItems(tx, adjudicationId, items, operatorId) {
      return notImplemented('adjudication.AdjudicationItemRepo.replaceDraftItems', 'T9');
    },

    /** 提交条目落库（SUBMITTED 后只增不改）。 */
    async replaceSubmittedItems(tx, adjudicationId, items, operatorId) {
      return notImplemented('adjudication.AdjudicationItemRepo.replaceSubmittedItems', 'T9');
    },
  };
}

/**
 * @returns {object} ExpertReferralRepo（expert_referrals 表）
 */
function createExpertReferralRepo() {
  return {
    async findById(conn, referralId) {
      return notImplemented('adjudication.ExpertReferralRepo.findById', 'T10');
    },

    async listByDocument(conn, taskDocumentId, roundNo) {
      return notImplemented('adjudication.ExpertReferralRepo.listByDocument', 'T10');
    },

    async insert(tx, row) {
      return notImplemented('adjudication.ExpertReferralRepo.insert', 'T10');
    },

    /** 回填（RESOLVED）/ 撤回（WITHDRAWN）/ 超时（SUSPENDED）状态更新。 */
    async updateStatus(tx, referralId, expectedStatus, patch) {
      return notImplemented('adjudication.ExpertReferralRepo.updateStatus', 'T10');
    },
  };
}

module.exports = {
  createAdjudicationRepo,
  createAdjudicationItemRepo,
  createExpertReferralRepo,
};
