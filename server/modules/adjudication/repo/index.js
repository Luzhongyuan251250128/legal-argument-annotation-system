'use strict';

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
 */

/** 归一化 mysql2 query 返回（`[rows, fields]` 或纯 rows）。 */
function rowsOf(raw) {
  if (Array.isArray(raw)) {
    if (raw.length === 0) return [];
    if (Array.isArray(raw[0])) return raw[0];
    return raw;
  }
  return [];
}

/** 取 INSERT/UPDATE 结果包。 */
function packetOf(raw) {
  const packet = Array.isArray(raw) ? raw[0] : raw;
  return packet && typeof packet === 'object' ? packet : {};
}

/** JSON 列解析。 */
function parseJson(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch (err) {
      return null;
    }
  }
  return value;
}

/** 数值或 null。 */
function numOrNull(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const ADJ_COLUMNS =
  'id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id, ' +
  'unique_relation_set_id, declare_no_relation, no_relation_reason, based_on_version_ids, submitted_at, ' +
  'created_at, updated_at, version';

/** adjudications 行 → 对象。 */
function mapAdjudicationRow(row) {
  return {
    id: Number(row.id),
    taskDocumentId: Number(row.task_document_id),
    stage: row.stage,
    roundNo: Number(row.round_no),
    adjudicatorId: Number(row.adjudicator_id),
    status: row.status,
    uniquePropositionSetId: numOrNull(row.unique_proposition_set_id),
    uniqueRelationSetId: numOrNull(row.unique_relation_set_id),
    declareNoRelation: Number(row.declare_no_relation) === 1,
    noRelationReason: row.no_relation_reason === undefined ? null : row.no_relation_reason,
    basedOnVersionIds: parseJson(row.based_on_version_ids) || [],
    submittedAt: row.submitted_at === undefined ? null : row.submitted_at,
    createdAt: row.created_at === undefined ? null : row.created_at,
    updatedAt: row.updated_at === undefined ? null : row.updated_at,
    version: Number(row.version),
  };
}

/**
 * @returns {object} AdjudicationRepo（adjudications 表）
 */
function createAdjudicationRepo() {
  return {
    /** 按 (taskDocumentId, stage, roundNo) 查会话行（表 6-5 findByRound）。 */
    async findByRound(conn, taskDocumentId, stage, roundNo) {
      const raw = await conn.query(
        `SELECT ${ADJ_COLUMNS} FROM adjudications WHERE task_document_id = ? AND stage = ? AND round_no = ? LIMIT 1`,
        [taskDocumentId, stage, roundNo],
      );
      const row = rowsOf(raw)[0];
      return row ? mapAdjudicationRow(row) : null;
    },

    async findById(conn, adjudicationId) {
      const raw = await conn.query(`SELECT ${ADJ_COLUMNS} FROM adjudications WHERE id = ? LIMIT 1`, [adjudicationId]);
      const row = rowsOf(raw)[0];
      return row ? mapAdjudicationRow(row) : null;
    },

    /** 事务内锁会话行。 */
    async lockByRound(tx, taskDocumentId, stage, roundNo) {
      const raw = await tx.query(
        `SELECT ${ADJ_COLUMNS} FROM adjudications WHERE task_document_id = ? AND stage = ? AND round_no = ? FOR UPDATE`,
        [taskDocumentId, stage, roundNo],
      );
      const row = rowsOf(raw)[0];
      return row ? mapAdjudicationRow(row) : null;
    },

    /** 首个草稿（baseVersion=0）：INSERT status='DRAFT'、version=1。 */
    async insertDraft(tx, cmd) {
      const raw = await tx.query(
        'INSERT INTO adjudications (task_document_id, stage, round_no, adjudicator_id, status, ' +
          'unique_proposition_set_id, declare_no_relation, no_relation_reason, based_on_version_ids) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          cmd.taskDocumentId,
          cmd.stage,
          cmd.roundNo,
          cmd.adjudicatorId,
          'DRAFT',
          cmd.uniquePropositionSetId === undefined ? null : cmd.uniquePropositionSetId,
          cmd.declareNoRelation ? 1 : 0,
          cmd.noRelationReason === undefined ? null : cmd.noRelationReason,
          cmd.basedOnVersionIds === undefined ? null : JSON.stringify(cmd.basedOnVersionIds),
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    /** 乐观锁更新草稿（0 行 → 版本失配，由 service 映射 409 CONFLICT_VERSION_STALE）。 */
    async updateDraftOptimistic(tx, adjudicationId, expectedVersion, patch) {
      const sets = ['version = version + 1'];
      const params = [];
      if (patch && patch.uniquePropositionSetId !== undefined) {
        sets.push('unique_proposition_set_id = ?');
        params.push(patch.uniquePropositionSetId);
      }
      if (patch && patch.declareNoRelation !== undefined) {
        sets.push('declare_no_relation = ?');
        params.push(patch.declareNoRelation ? 1 : 0);
      }
      if (patch && patch.noRelationReason !== undefined) {
        sets.push('no_relation_reason = ?');
        params.push(patch.noRelationReason);
      }
      if (patch && patch.basedOnVersionIds !== undefined) {
        sets.push('based_on_version_ids = ?');
        params.push(JSON.stringify(patch.basedOnVersionIds));
      }
      params.push(adjudicationId, expectedVersion);
      const raw = await tx.query(
        `UPDATE adjudications SET ${sets.join(', ')} WHERE id = ? AND version = ?`,
        params,
      );
      return Number(packetOf(raw).affectedRows || 0);
    },

    /** 提交：status='SUBMITTED'，回填 uniquePropositionSetId / uniqueRelationSetId / submittedAt。 */
    async markSubmitted(tx, cmd) {
      const sets = ["status = 'SUBMITTED'", 'version = version + 1'];
      const params = [];
      if (cmd.uniquePropositionSetId !== undefined) {
        sets.push('unique_proposition_set_id = ?');
        params.push(cmd.uniquePropositionSetId);
      }
      if (cmd.uniqueRelationSetId !== undefined) {
        sets.push('unique_relation_set_id = ?');
        params.push(cmd.uniqueRelationSetId);
      }
      if (cmd.submittedAt !== undefined) {
        sets.push('submitted_at = ?');
        params.push(cmd.submittedAt);
      }
      if (cmd.declareNoRelation !== undefined) {
        sets.push('declare_no_relation = ?');
        params.push(cmd.declareNoRelation ? 1 : 0);
      }
      if (cmd.noRelationReason !== undefined) {
        sets.push('no_relation_reason = ?');
        params.push(cmd.noRelationReason);
      }
      params.push(cmd.adjudicationId);
      const raw = await tx.query(`UPDATE adjudications SET ${sets.join(', ')} WHERE id = ?`, params);
      return Number(packetOf(raw).affectedRows || 0);
    },

    /** 重开个人定版：adjudications.status='SUSPENDED'（E05 配套）。 */
    async markSuspended(tx, adjudicationId) {
      const raw = await tx.query("UPDATE adjudications SET status = 'SUSPENDED', version = version + 1 WHERE id = ?", [
        adjudicationId,
      ]);
      return Number(packetOf(raw).affectedRows || 0);
    },

    /**
     * E06 重锁后裁定人续存草稿：`status='SUSPENDED' → 'DRAFT'`（乐观锁 `version`，草稿条目保留）。
     * 仅当行仍为 SUSPENDED 且 `version = expectedVersion` 时生效（0 行 → 版本失配/状态已变）。
     *
     * @param {object} tx
     * @param {number} adjudicationId
     * @param {number} expectedVersion
     * @param {{basedOnVersionIds?: number[], uniquePropositionSetId?: number}} [patch]
     * @returns {Promise<number>} 受影响行数
     */
    async resumeSuspendedDraft(tx, adjudicationId, expectedVersion, patch) {
      const sets = ["status = 'DRAFT'", 'version = version + 1'];
      const params = [];
      if (patch && patch.basedOnVersionIds !== undefined) {
        sets.push('based_on_version_ids = ?');
        params.push(JSON.stringify(patch.basedOnVersionIds));
      }
      if (patch && patch.uniquePropositionSetId !== undefined) {
        sets.push('unique_proposition_set_id = ?');
        params.push(patch.uniquePropositionSetId);
      }
      params.push(adjudicationId, expectedVersion);
      const raw = await tx.query(
        `UPDATE adjudications SET ${sets.join(', ')} WHERE id = ? AND status = 'SUSPENDED' AND version = ?`,
        params,
      );
      return Number(packetOf(raw).affectedRows || 0);
    },

    /** 某文书某阶段全部会话行（按 round_no）。 */
    async listByDocumentStage(conn, taskDocumentId, stage) {
      const raw = await conn.query(
        `SELECT ${ADJ_COLUMNS} FROM adjudications WHERE task_document_id = ? AND stage = ? ORDER BY round_no ASC, id ASC`,
        [taskDocumentId, stage],
      );
      return rowsOf(raw).map(mapAdjudicationRow);
    },
  };
}

/**
 * @returns {object} AdjudicationItemRepo（adjudication_items 表）
 */
function createAdjudicationItemRepo() {
  const repo = {
    /** @returns {Promise<object[]>} 条目行 */
    async listItems(conn, adjudicationId) {
      const raw = await conn.query(
        'SELECT id, adjudication_id, item_type, target_key, action, adopted_version_id, value_json, reason, ' +
          'expert_referral_id, created_by, created_at, updated_at FROM adjudication_items ' +
          'WHERE adjudication_id = ? ORDER BY id ASC',
        [adjudicationId],
      );
      return rowsOf(raw).map((row) => ({
        id: Number(row.id),
        adjudicationId: Number(row.adjudication_id),
        itemType: row.item_type,
        targetKey: row.target_key,
        action: row.action,
        adoptedVersionId: numOrNull(row.adopted_version_id),
        valueJson: parseJson(row.value_json),
        reason: row.reason === undefined ? null : row.reason,
        expertReferralId: numOrNull(row.expert_referral_id),
        createdBy: Number(row.created_by),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    },

    /** 草稿条目整体替换（先删后插）。 */
    async replaceDraftItems(tx, adjudicationId, items, operatorId) {
      await tx.query('DELETE FROM adjudication_items WHERE adjudication_id = ?', [adjudicationId]);
      return repo.insertItems(tx, adjudicationId, items, operatorId);
    },

    /** 提交条目落库（SUBMITTED 后只增不改）。 */
    async replaceSubmittedItems(tx, adjudicationId, items, operatorId) {
      return repo.replaceDraftItems(tx, adjudicationId, items, operatorId);
    },

    /** 批量插入条目。 */
    async insertItems(tx, adjudicationId, items, operatorId) {
      let count = 0;
      for (const item of items || []) {
        await tx.query(
          'INSERT INTO adjudication_items (adjudication_id, item_type, target_key, action, adopted_version_id, ' +
            'value_json, reason, expert_referral_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            adjudicationId,
            item.itemType,
            item.targetKey,
            item.action,
            item.adoptedVersionId === undefined ? null : item.adoptedVersionId,
            item.valueJson === undefined || item.valueJson === null ? null : JSON.stringify(item.valueJson),
            item.reason === undefined ? null : item.reason,
            item.expertReferralId === undefined ? null : item.expertReferralId,
            operatorId,
          ],
        );
        count += 1;
      }
      return count;
    },

    /**
     * 专家争议占位条目写入/更新（T10：`adjudication_items(EXPERT_REF / EXPERT_RESOLVED)`）。
     * 唯一键 `(adjudication_id, item_type, target_key)` 命中时更新动作/引用/理由。
     *
     * @param {object} tx
     * @param {{adjudicationId:number, itemType:'RELATION'|'PROPOSITION', targetKey:string,
     *   action:'EXPERT_REF'|'EXPERT_RESOLVED', expertReferralId:number, reason:string, createdBy:number}} row
     * @returns {Promise<void>}
     */
    async upsertReferralItem(tx, row) {
      await tx.query(
        'INSERT INTO adjudication_items (adjudication_id, item_type, target_key, action, reason, ' +
          'expert_referral_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?) ' +
          'ON DUPLICATE KEY UPDATE action = VALUES(action), reason = VALUES(reason), ' +
          'expert_referral_id = VALUES(expert_referral_id)',
        [
          row.adjudicationId,
          row.itemType,
          row.targetKey,
          row.action,
          row.reason,
          row.expertReferralId,
          row.createdBy,
        ],
      );
    },
  };
  return repo;
}

/**
 * @returns {object} ExpertReferralRepo（expert_referrals 表）
 */
function createExpertReferralRepo() {
  const repo = {
    async findById(conn, referralId) {
      const raw = await conn.query(
        'SELECT id, task_document_id, adjudication_id, target_key, dispute_point, question, status, deadline_at, ' +
          'conclusion, attachment_path, created_by, resolved_by, resolved_at FROM expert_referrals WHERE id = ? LIMIT 1',
        [referralId],
      );
      const row = rowsOf(raw)[0];
      return row ? mapReferralRow(row) : null;
    },

    async listByDocument(conn, taskDocumentId, roundNo) {
      void roundNo;
      const raw = await conn.query(
        'SELECT id, task_document_id, adjudication_id, target_key, dispute_point, question, status, deadline_at, ' +
          'conclusion, attachment_path, created_by, resolved_by, resolved_at FROM expert_referrals ' +
          'WHERE task_document_id = ? ORDER BY id ASC',
        [taskDocumentId],
      );
      return rowsOf(raw).map(mapReferralRow);
    },

    async insert(tx, row) {
      const raw = await tx.query(
        'INSERT INTO expert_referrals (task_document_id, adjudication_id, target_key, dispute_point, question, ' +
          'status, deadline_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          row.taskDocumentId,
          row.adjudicationId,
          row.targetKey,
          row.disputePoint,
          row.question,
          row.status === undefined ? 'PENDING' : row.status,
          row.deadlineAt === undefined ? null : row.deadlineAt,
          row.createdBy,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    /** 回填（RESOLVED）/ 撤回（WITHDRAWN）/ 超时（SUSPENDED）状态更新。 */
    async updateStatus(tx, referralId, expectedStatus, patch) {
      const sets = ['status = ?'];
      const params = [patch.status];
      if (patch.conclusion !== undefined) {
        sets.push('conclusion = ?');
        params.push(patch.conclusion);
      }
      if (patch.attachmentPath !== undefined) {
        sets.push('attachment_path = ?');
        params.push(patch.attachmentPath);
      }
      if (patch.resolvedBy !== undefined) {
        sets.push('resolved_by = ?');
        params.push(patch.resolvedBy);
      }
      if (patch.resolvedAt !== undefined) {
        sets.push('resolved_at = ?');
        params.push(patch.resolvedAt);
      }
      if (patch.deadlineAt !== undefined) {
        sets.push('deadline_at = ?');
        params.push(patch.deadlineAt);
      }
      let sql = `UPDATE expert_referrals SET ${sets.join(', ')} WHERE id = ?`;
      params.push(referralId);
      if (expectedStatus) {
        sql += ' AND status = ?';
        params.push(expectedStatus);
      }
      const raw = await tx.query(sql, params);
      return Number(packetOf(raw).affectedRows || 0);
    },
  };
  return repo;
}

/** expert_referrals 行 → 对象。 */
function mapReferralRow(row) {
  return {
    id: Number(row.id),
    taskDocumentId: Number(row.task_document_id),
    adjudicationId: Number(row.adjudication_id),
    targetKey: row.target_key,
    disputePoint: row.dispute_point,
    question: row.question,
    status: row.status,
    deadlineAt: row.deadline_at === undefined ? null : row.deadline_at,
    conclusion: row.conclusion === undefined ? null : row.conclusion,
    attachmentPath: row.attachment_path === undefined ? null : row.attachment_path,
    createdBy: Number(row.created_by),
    resolvedBy: numOrNull(row.resolved_by),
    resolvedAt: row.resolved_at === undefined ? null : row.resolved_at,
  };
}

module.exports = {
  createAdjudicationRepo,
  createAdjudicationItemRepo,
  createExpertReferralRepo,
  rowsOf,
  packetOf,
  parseJson,
  mapAdjudicationRow,
  mapReferralRow,
};
