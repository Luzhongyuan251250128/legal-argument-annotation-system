'use strict';

/**
 * annotation 模块数据访问层（AnnotationVersionRepo / PropositionRepo / RelationRepo /
 * FinalSetRepo / DiagramLayoutRepo）。
 *
 * 归属表（设计表 3-1、ADR-05/07）：annotation_versions、propositions、relations、
 * relation_endpoints、unique_proposition_sets、unique_propositions、proposition_mappings、
 * unique_proposition_revisions、unique_relation_sets、unique_relations、
 * unique_relation_endpoints、diagram_layouts。
 *
 * 分层约束（ADR-02 / spec §1.2）：
 * - 本模块唯一 SQL 位置（api 层 0 条 SQL）；
 * - 每个方法显式接收 tx / conn，不持有 pool、不 commit / rollback、不返回业务码；
 * - 状态列（tasks.status / task_documents.doc_state）不在此处写入（经 task 模块 WorkflowPort）。
 *
 * 列名以 db-migration 的 `database/schema_v2.sql` 为唯一真源。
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

/** 占位符列表。 */
function placeholders(n) {
  return new Array(n).fill('?').join(', ');
}

/** JSON 列解析（字符串 → 对象；已是对象原样返回）。 */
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

const VERSION_COLUMNS =
  'id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, ' +
  'unique_proposition_set_id, submitted_at, frozen_at, created_at, updated_at, version';

const PROPOSITION_COLUMNS =
  'id, annotation_version_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, ' +
  'primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, source';

const RELATION_COLUMNS =
  'id, annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code, relation_type_id, ' +
  'type_code, dedup_key, status, status_reason, version';

const UNIQUE_PROPOSITION_COLUMNS =
  'id, unique_proposition_set_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, ' +
  'primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, provenance';

const UNIQUE_RELATION_COLUMNS =
  'id, unique_relation_set_id, guideline_version_id, unique_proposition_set_id, rel_code, relation_type_id, ' +
  'type_code, dedup_key';

/* ==========================================================================
 * AnnotationVersionRepo
 * ========================================================================== */

/** annotation_versions 行 → 对象。 */
function mapVersionRow(row) {
  return {
    id: Number(row.id),
    taskDocumentId: Number(row.task_document_id),
    guidelineVersionId: Number(row.guideline_version_id),
    annotatorId: Number(row.annotator_id),
    stage: row.stage,
    roundNo: Number(row.round_no),
    versionNo: Number(row.version_no),
    status: row.status,
    uniquePropositionSetId: numOrNull(row.unique_proposition_set_id),
    submittedAt: row.submitted_at === undefined ? null : row.submitted_at,
    frozenAt: row.frozen_at === undefined ? null : row.frozen_at,
    createdAt: row.created_at === undefined ? null : row.created_at,
    updatedAt: row.updated_at === undefined ? null : row.updated_at,
    version: Number(row.version),
  };
}

/**
 * @returns {object} AnnotationVersionRepo（annotation_versions 表）
 */
function createAnnotationVersionRepo() {
  const repo = {
    /** 当前用户本轮某阶段的版本行（最新 version_no；DRAFT/SUBMITTED/FROZEN/SUPERSEDED）。 */
    async findCurrent(conn, { taskDocumentId, roundNo, stage, annotatorId }) {
      return repo.findLatest(conn, taskDocumentId, annotatorId, stage, roundNo);
    },

    /** 本轮全部个人版本（并排工作台列 / 待裁定候选）。 */
    async listByRound(conn, { taskDocumentId, roundNo, stage, statuses }) {
      const rows = await repo.listByDocStage(conn, taskDocumentId, stage, roundNo);
      if (!Array.isArray(statuses) || statuses.length === 0) return rows;
      return rows.filter((row) => statuses.includes(row.status));
    },

    /** 按 id 读取版本行。 */
    async findById(conn, annotationVersionId) {
      const raw = await conn.query(
        `SELECT ${VERSION_COLUMNS} FROM annotation_versions WHERE id = ? LIMIT 1`,
        [annotationVersionId],
      );
      const row = rowsOf(raw)[0];
      return row ? mapVersionRow(row) : null;
    },

    /** 某标注人某阶段某轮的最新版本（`version_no` 最大）。 */
    async findLatest(conn, taskDocumentId, annotatorId, stage, roundNo) {
      const raw = await conn.query(
        `SELECT ${VERSION_COLUMNS} FROM annotation_versions ` +
          'WHERE task_document_id = ? AND annotator_id = ? AND stage = ? AND round_no = ? ' +
          'ORDER BY version_no DESC, id DESC LIMIT 1',
        [taskDocumentId, annotatorId, stage, roundNo],
      );
      const row = rowsOf(raw)[0];
      return row ? mapVersionRow(row) : null;
    },

    /** 某文书某阶段某轮的全部版本（按 annotator_id, version_no）。 */
    async listByDocStage(conn, taskDocumentId, stage, roundNo) {
      const raw = await conn.query(
        `SELECT ${VERSION_COLUMNS} FROM annotation_versions ` +
          'WHERE task_document_id = ? AND stage = ? AND round_no = ? ORDER BY annotator_id ASC, version_no ASC',
        [taskDocumentId, stage, roundNo],
      );
      return rowsOf(raw).map(mapVersionRow);
    },

    /**
     * 每个标注人在某阶段某轮的最新版本（E03/E10 守卫、候选列）。
     * @returns {Promise<Array<{annotatorId:number, versionId:number, status:string, versionNo:number}>>}
     */
    async listLatestPerAnnotator(conn, taskDocumentId, roundNo, stage) {
      const all = await repo.listByDocStage(conn, taskDocumentId, stage, roundNo);
      const latest = new Map();
      for (const row of all) {
        const current = latest.get(row.annotatorId);
        if (!current || row.versionNo > current.versionNo) latest.set(row.annotatorId, row);
      }
      return Array.from(latest.values()).map((row) => ({
        annotatorId: row.annotatorId,
        versionId: row.id,
        status: row.status,
        versionNo: row.versionNo,
      }));
    },

    /** 首次保存草稿建行（version_no=1, status='DRAFT'）；`version` 供乐观锁。 */
    async insertDraft(tx, row) {
      const raw = await tx.query(
        'INSERT INTO annotation_versions (task_document_id, guideline_version_id, annotator_id, stage, ' +
          'round_no, version_no, status, unique_proposition_set_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          row.taskDocumentId,
          row.guidelineVersionId,
          row.annotatorId,
          row.stage,
          row.roundNo,
          row.versionNo,
          row.status === undefined ? 'DRAFT' : row.status,
          row.uniquePropositionSetId === undefined ? null : row.uniquePropositionSetId,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    /** 乐观锁更新草稿（`WHERE id=? AND version=?`，0 行 → 409 CONFLICT_VERSION_STALE）。 */
    async bumpDraft(tx, annotationVersionId, expectedVersion, patch) {
      const sets = ['version = version + 1'];
      const params = [];
      if (patch && patch.uniquePropositionSetId !== undefined) {
        sets.push('unique_proposition_set_id = ?');
        params.push(patch.uniquePropositionSetId);
      }
      params.push(annotationVersionId, expectedVersion);
      const raw = await tx.query(
        `UPDATE annotation_versions SET ${sets.join(', ')} WHERE id = ? AND version = ?`,
        params,
      );
      return Number(packetOf(raw).affectedRows || 0);
    },

    /** 定版/提交/作废（DRAFT→FROZEN、DRAFT→SUBMITTED、旧版→SUPERSEDED），同时递增 version。 */
    async updateStatus(tx, annotationVersionId, patch) {
      const sets = ['status = ?', 'version = version + 1'];
      const params = [patch.status];
      if (patch.submittedAt !== undefined) {
        sets.push('submitted_at = ?');
        params.push(patch.submittedAt);
      }
      if (patch.frozenAt !== undefined) {
        sets.push('frozen_at = ?');
        params.push(patch.frozenAt);
      }
      if (patch.uniquePropositionSetId !== undefined) {
        sets.push('unique_proposition_set_id = ?');
        params.push(patch.uniquePropositionSetId);
      }
      let sql = `UPDATE annotation_versions SET ${sets.join(', ')} WHERE id = ?`;
      params.push(annotationVersionId);
      if (patch.expectedVersion !== undefined && patch.expectedVersion !== null) {
        sql += ' AND version = ?';
        params.push(patch.expectedVersion);
      }
      const raw = await tx.query(sql, params);
      return Number(packetOf(raw).affectedRows || 0);
    },

    /** 本轮某阶段已 FROZEN/SUBMITTED 的（每标注人最新）版本 id 列表。 */
    async listSubmittedVersionIds(conn, taskDocumentId, roundNo, stage) {
      const latest = await repo.listLatestPerAnnotator(conn, taskDocumentId, roundNo, stage);
      const targets = stage === 'PROPOSITION' ? ['FROZEN'] : ['SUBMITTED'];
      return latest.filter((row) => targets.includes(row.status)).map((row) => row.versionId);
    },

    /** 该用户是否曾/正在本文书拥有标注版本（独立性判定输入）。 */
    async hasAnnotatorVersion(conn, taskDocumentId, annotatorId) {
      const raw = await conn.query(
        'SELECT id FROM annotation_versions WHERE task_document_id = ? AND annotator_id = ? LIMIT 1',
        [taskDocumentId, annotatorId],
      );
      return rowsOf(raw).length > 0;
    },

    /** 别名（骨架期签名）：该用户在该文书是否存在任意阶段版本。 */
    async hasAnyVersionByAnnotator(conn, { taskDocumentId, userId }) {
      return repo.hasAnnotatorVersion(conn, taskDocumentId, userId);
    },

    /** 该用户在该文书拥有的 FROZEN/SUBMITTED 版本 id（成员改派 409 CONFLICT_OWNER_LOCKED 判定）。 */
    async listLockedVersionIds(conn, taskDocumentId, annotatorId) {
      const raw = await conn.query(
        "SELECT id FROM annotation_versions WHERE task_document_id = ? AND annotator_id = ? " +
          "AND status IN ('FROZEN', 'SUBMITTED') ORDER BY id ASC",
        [taskDocumentId, annotatorId],
      );
      return rowsOf(raw).map((row) => Number(row.id));
    },

    /** 按 owner 取版本 id 清单（级联清理用）。 */
    async listVersionIdsByOwner(conn, { taskDocumentId, userId, statuses }) {
      const params = [taskDocumentId, userId];
      let sql = 'SELECT id FROM annotation_versions WHERE task_document_id = ? AND annotator_id = ?';
      if (Array.isArray(statuses) && statuses.length > 0) {
        sql += ` AND status IN (${placeholders(statuses.length)})`;
        params.push(...statuses);
      }
      const raw = await conn.query(`${sql} ORDER BY id ASC`, params);
      return rowsOf(raw).map((row) => Number(row.id));
    },

    /**
     * 删除某用户在某文书的 DRAFT 草稿版本（成员改派级联清理，B5/G-08：含 propositions /
     * relations / relation_endpoints / 对应 diagram_layouts）。
     * @returns {Promise<number[]>} 被清理的版本 id
     */
    async deleteDraftsByOwner(tx, { taskDocumentId, userId }) {
      const raw = await tx.query(
        "SELECT id FROM annotation_versions WHERE task_document_id = ? AND annotator_id = ? AND status = 'DRAFT'",
        [taskDocumentId, userId],
      );
      const ids = rowsOf(raw).map((row) => Number(row.id));
      if (ids.length === 0) return [];
      // diagram_layouts 无外键，需按 owner 显式清理
      await tx.query(
        `DELETE FROM diagram_layouts WHERE owner_type = 'ANNOTATION_VERSION' AND owner_id IN (${placeholders(ids.length)})`,
        ids,
      );
      // propositions / relations / relation_endpoints 由 FK ON DELETE CASCADE 随版本删除
      await tx.query(`DELETE FROM annotation_versions WHERE id IN (${placeholders(ids.length)})`, ids);
      return ids;
    },
  };
  return repo;
}

/* ==========================================================================
 * PropositionRepo
 * ========================================================================== */

/** propositions 行 → 对象。 */
function mapPropositionRow(row) {
  return {
    id: Number(row.id),
    annotationVersionId: Number(row.annotation_version_id),
    guidelineVersionId: Number(row.guideline_version_id),
    propCode: row.prop_code,
    text: row.text,
    primaryTypeId: numOrNull(row.primary_type_id),
    secondaryTypeId: numOrNull(row.secondary_type_id),
    primaryCode: row.primary_code === undefined ? null : row.primary_code,
    secondaryCode: row.secondary_code === undefined ? null : row.secondary_code,
    start: Number(row.start_index),
    end: Number(row.end_index),
    sortOrder: Number(row.sort_order || 0),
    source: row.source === undefined ? 'ANNOTATOR' : row.source,
  };
}

/**
 * @returns {object} PropositionRepo（propositions 表）
 */
function createPropositionRepo() {
  const repo = {
    async listByVersion(conn, annotationVersionId) {
      const raw = await conn.query(
        `SELECT ${PROPOSITION_COLUMNS} FROM propositions WHERE annotation_version_id = ? ` +
          'ORDER BY sort_order ASC, start_index ASC, id ASC',
        [annotationVersionId],
      );
      return rowsOf(raw).map(mapPropositionRow);
    },

    /** 草稿保存为整体替换（先删后插，同一事务内）。 */
    async replaceByVersion(tx, annotationVersionId, guidelineVersionId, rows) {
      await tx.query('DELETE FROM propositions WHERE annotation_version_id = ?', [annotationVersionId]);
      let order = 0;
      for (const prop of rows) {
        await tx.query(
          'INSERT INTO propositions (annotation_version_id, guideline_version_id, prop_code, text, primary_type_id, ' +
            'secondary_type_id, primary_code, secondary_code, start_index, end_index, sort_order, source) ' +
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            annotationVersionId,
            guidelineVersionId,
            prop.propCode,
            prop.text,
            prop.primaryTypeId === undefined ? null : prop.primaryTypeId,
            prop.secondaryTypeId === undefined ? null : prop.secondaryTypeId,
            prop.primaryCode === undefined ? null : prop.primaryCode,
            prop.secondaryCode === undefined ? null : prop.secondaryCode,
            prop.start,
            prop.end,
            prop.sortOrder === undefined ? order : prop.sortOrder,
            prop.source === undefined ? 'ANNOTATOR' : prop.source,
          ],
        );
        order += 1;
      }
      return repo.listByVersion(tx, annotationVersionId);
    },

    async deleteByVersionIds(tx, versionIds) {
      if (!Array.isArray(versionIds) || versionIds.length === 0) return 0;
      const raw = await tx.query(
        `DELETE FROM propositions WHERE annotation_version_id IN (${placeholders(versionIds.length)})`,
        versionIds,
      );
      return Number(packetOf(raw).affectedRows || 0);
    },
  };
  return repo;
}

/* ==========================================================================
 * RelationRepo
 * ========================================================================== */

/** relations 行 → 对象（不含端点）。 */
function mapRelationRow(row) {
  return {
    id: Number(row.id),
    annotationVersionId: Number(row.annotation_version_id),
    guidelineVersionId: Number(row.guideline_version_id),
    uniquePropositionSetId: Number(row.unique_proposition_set_id),
    relCode: row.rel_code,
    relationTypeId: Number(row.relation_type_id),
    typeCode: row.type_code,
    dedupKey: row.dedup_key,
    status: row.status,
    statusReason: row.status_reason === undefined ? null : row.status_reason,
    version: Number(row.version === undefined ? 1 : row.version),
    endpoints: [],
  };
}

/** relation_endpoints 行 → 对象。 */
function mapEndpointRow(row) {
  return {
    id: Number(row.id),
    relationId: Number(row.relation_id),
    ordinal: Number(row.ordinal),
    endpointRole: row.endpoint_role,
    endpointType: row.endpoint_type,
    propositionId: numOrNull(row.proposition_id),
    childRelationId: numOrNull(row.child_relation_id),
  };
}

/**
 * @returns {object} RelationRepo（relations / relation_endpoints 表）
 */
function createRelationRepo() {
  const repo = {
    async listByVersion(conn, annotationVersionId) {
      const relRaw = await conn.query(
        `SELECT ${RELATION_COLUMNS} FROM relations WHERE annotation_version_id = ? ORDER BY id ASC`,
        [annotationVersionId],
      );
      const relations = rowsOf(relRaw).map(mapRelationRow);
      if (relations.length === 0) return [];
      const ids = relations.map((rel) => rel.id);
      const epRaw = await conn.query(
        'SELECT id, relation_id, ordinal, endpoint_role, endpoint_type, proposition_id, child_relation_id ' +
          `FROM relation_endpoints WHERE relation_id IN (${placeholders(ids.length)}) ORDER BY relation_id ASC, ordinal ASC`,
        ids,
      );
      const byRelation = new Map();
      for (const row of rowsOf(epRaw).map(mapEndpointRow)) {
        if (!byRelation.has(row.relationId)) byRelation.set(row.relationId, []);
        byRelation.get(row.relationId).push(row);
      }
      for (const rel of relations) rel.endpoints = byRelation.get(rel.id) || [];
      return relations;
    },

    /** 端点必须属于当前 FORMED 唯一命题集（E09/E10 守卫输入）。 */
    async listEndpointsByVersion(conn, annotationVersionId) {
      const raw = await conn.query(
        'SELECT re.id, re.relation_id, re.ordinal, re.endpoint_role, re.endpoint_type, re.proposition_id, ' +
          're.child_relation_id FROM relation_endpoints re JOIN relations r ON r.id = re.relation_id ' +
          'WHERE r.annotation_version_id = ? ORDER BY re.relation_id ASC, re.ordinal ASC',
        [annotationVersionId],
      );
      return rowsOf(raw).map(mapEndpointRow);
    },

    /**
     * 草稿保存为整体替换；`active_dedup_key` 唯一索引兜底判重（仅 ACTIVE 行参与）。
     * @returns {Promise<object[]>} 落库后的关系（含端点）
     */
    async replaceByVersion(tx, annotationVersionId, guidelineVersionId, uniquePropositionSetId, relations) {
      await tx.query('DELETE FROM relations WHERE annotation_version_id = ?', [annotationVersionId]);
      const relCodeToId = new Map();
      const pendingChildEndpoints = [];
      for (const rel of relations) {
        const raw = await tx.query(
          'INSERT INTO relations (annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code, ' +
            'relation_type_id, type_code, dedup_key, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [
            annotationVersionId,
            guidelineVersionId,
            uniquePropositionSetId,
            rel.relCode,
            rel.relationTypeId,
            rel.typeCode,
            rel.dedupKey,
            rel.status === undefined ? 'ACTIVE' : rel.status,
          ],
        );
        const relationId = Number(packetOf(raw).insertId);
        relCodeToId.set(rel.relCode, relationId);
        for (let ordinal = 0; ordinal < rel.endpoints.length; ordinal += 1) {
          const ep = rel.endpoints[ordinal];
          if (ep.endpointType === 'PROPOSITION') {
            await tx.query(
              'INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal, ' +
                'endpoint_role, endpoint_type, proposition_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
              [
                relationId,
                annotationVersionId,
                uniquePropositionSetId,
                ordinal,
                ep.endpointRole,
                'PROPOSITION',
                ep.propositionId,
              ],
            );
          } else {
            pendingChildEndpoints.push({ relationId, ordinal, ep });
          }
        }
      }
      // 嵌套端点需在全部 relCode → id 建立后写入
      for (const pending of pendingChildEndpoints) {
        const childId = relCodeToId.get(pending.ep.childRelCode);
        if (!childId) continue;
        await tx.query(
          'INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal, ' +
            'endpoint_role, endpoint_type, child_relation_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [
            pending.relationId,
            annotationVersionId,
            uniquePropositionSetId,
            pending.ordinal,
            pending.ep.endpointRole,
            'RELATION',
            childId,
          ],
        );
      }
      return repo.listByVersion(tx, annotationVersionId);
    },

    async deleteByVersionIds(tx, versionIds) {
      if (!Array.isArray(versionIds) || versionIds.length === 0) return 0;
      const raw = await tx.query(
        `DELETE FROM relations WHERE annotation_version_id IN (${placeholders(versionIds.length)})`,
        versionIds,
      );
      return Number(packetOf(raw).affectedRows || 0);
    },

    /**
     * 裁定补救更新（T10：`applyRelationRemediation` / `reviseUniquePropositionSet` 用）：
     * 更新个人 `relations.status`/`status_reason`/`dedup_key` 并递增 `version`。
     *
     * @param {object} tx 调用方事务
     * @param {number} relationId
     * @param {{status?:string, statusReason?:string|null, dedupKey?:string}} patch
     * @returns {Promise<number>} 受影响行数
     */
    async updateRemediation(tx, relationId, patch) {
      const sets = ['version = version + 1'];
      const params = [];
      if (patch.status !== undefined) {
        sets.push('status = ?');
        params.push(patch.status);
      }
      if (patch.statusReason !== undefined) {
        sets.push('status_reason = ?');
        params.push(patch.statusReason === null ? null : String(patch.statusReason).slice(0, 500));
      }
      if (patch.dedupKey !== undefined) {
        sets.push('dedup_key = ?');
        params.push(patch.dedupKey);
      }
      params.push(relationId);
      const raw = await tx.query(`UPDATE relations SET ${sets.join(', ')} WHERE id = ?`, params);
      return Number(packetOf(raw).affectedRows || 0);
    },
  };
  return repo;
}

/* ==========================================================================
 * FinalSetRepo —— unique_* 结果集（AnnotationResultPort 写通道的 SQL 位置）
 * ========================================================================== */

/** unique_propositions 行 → 对象。 */
function mapUniquePropositionRow(row) {
  return {
    id: Number(row.id),
    uniquePropositionSetId: Number(row.unique_proposition_set_id),
    guidelineVersionId: Number(row.guideline_version_id),
    propCode: row.prop_code,
    text: row.text,
    primaryTypeId: numOrNull(row.primary_type_id),
    secondaryTypeId: numOrNull(row.secondary_type_id),
    primaryCode: row.primary_code === undefined ? null : row.primary_code,
    secondaryCode: row.secondary_code === undefined ? null : row.secondary_code,
    start: Number(row.start_index),
    end: Number(row.end_index),
    sortOrder: Number(row.sort_order || 0),
    provenance: row.provenance === undefined ? 'ADOPTED' : row.provenance,
  };
}

/** 结果集头行（命题集/关系集共用字段）。 */
function mapSetHead(row) {
  return {
    id: Number(row.id),
    taskDocumentId: Number(row.task_document_id),
    guidelineVersionId: Number(row.guideline_version_id),
    roundNo: Number(row.round_no),
    revisionNo: Number(row.revision_no),
    status: row.status,
    supersedesSetId: numOrNull(row.supersedes_set_id),
    basedOnVersionIds: parseJson(row.based_on_version_ids) || [],
    formedBy: Number(row.formed_by),
    formedAt: row.formed_at,
    version: Number(row.version === undefined ? 1 : row.version),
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
  const repo = {
    /* ---- 唯一命题集 ---- */
    async findFormedPropositionSet(conn, taskDocumentId) {
      const raw = await conn.query(
        'SELECT id, task_document_id, guideline_version_id, round_no, revision_no, status, supersedes_set_id, ' +
          'based_on_version_ids, formed_by, formed_at, version FROM unique_proposition_sets ' +
          "WHERE task_document_id = ? AND status = 'FORMED' LIMIT 1",
        [taskDocumentId],
      );
      const row = rowsOf(raw)[0];
      return row ? mapSetHead(row) : null;
    },

    async findPropositionSetById(conn, setId) {
      const raw = await conn.query(
        'SELECT id, task_document_id, guideline_version_id, round_no, revision_no, status, supersedes_set_id, ' +
          'based_on_version_ids, formed_by, formed_at, version FROM unique_proposition_sets WHERE id = ? LIMIT 1',
        [setId],
      );
      const row = rowsOf(raw)[0];
      return row ? mapSetHead(row) : null;
    },

    async insertPropositionSet(tx, row) {
      const raw = await tx.query(
        'INSERT INTO unique_proposition_sets (task_document_id, guideline_version_id, round_no, revision_no, status, ' +
          'supersedes_set_id, based_on_version_ids, formed_by, formed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          row.taskDocumentId,
          row.guidelineVersionId,
          row.roundNo,
          row.revisionNo,
          row.status,
          row.supersedesSetId === undefined ? null : row.supersedesSetId,
          JSON.stringify(row.basedOnVersionIds || []),
          row.formedBy,
          row.formedAt === undefined ? new Date() : row.formedAt,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    async markPropositionSetSuperseded(tx, setId) {
      await tx.query("UPDATE unique_proposition_sets SET status = 'SUPERSEDED' WHERE id = ?", [setId]);
    },

    async maxRevisionNo(conn, taskDocumentId) {
      const raw = await conn.query(
        'SELECT COALESCE(MAX(revision_no), 0) AS maxRev FROM unique_proposition_sets WHERE task_document_id = ?',
        [taskDocumentId],
      );
      const row = rowsOf(raw)[0];
      return row ? Number(row.maxRev || 0) : 0;
    },

    async listUniquePropositions(conn, setId) {
      const raw = await conn.query(
        `SELECT ${UNIQUE_PROPOSITION_COLUMNS} FROM unique_propositions WHERE unique_proposition_set_id = ? ` +
          'ORDER BY sort_order ASC, start_index ASC, id ASC',
        [setId],
      );
      return rowsOf(raw).map(mapUniquePropositionRow);
    },

    async insertUniqueProposition(tx, row) {
      const raw = await tx.query(
        'INSERT INTO unique_propositions (unique_proposition_set_id, guideline_version_id, prop_code, text, ' +
          'primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, sort_order, provenance) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          row.uniquePropositionSetId,
          row.guidelineVersionId,
          row.propCode,
          row.text,
          row.primaryTypeId === undefined ? null : row.primaryTypeId,
          row.secondaryTypeId === undefined ? null : row.secondaryTypeId,
          row.primaryCode === undefined ? null : row.primaryCode,
          row.secondaryCode === undefined ? null : row.secondaryCode,
          row.start,
          row.end,
          row.sortOrder === undefined ? 0 : row.sortOrder,
          row.provenance === undefined ? 'ADOPTED' : row.provenance,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    /* ---- 映射与修订 ---- */
    async insertMapping(tx, row) {
      const raw = await tx.query(
        'INSERT INTO proposition_mappings (task_document_id, unique_proposition_set_id, unique_proposition_id, ' +
          'personal_proposition_id, map_status) VALUES (?, ?, ?, ?, ?)',
        [
          row.taskDocumentId,
          row.uniquePropositionSetId,
          row.uniquePropositionId === undefined ? null : row.uniquePropositionId,
          row.personalPropositionId,
          row.mapStatus,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    async listMappings(conn, setId) {
      const raw = await conn.query(
        'SELECT id, task_document_id, unique_proposition_set_id, unique_proposition_id, personal_proposition_id, map_status ' +
          'FROM proposition_mappings WHERE unique_proposition_set_id = ? ORDER BY id ASC',
        [setId],
      );
      return rowsOf(raw).map((row) => ({
        id: Number(row.id),
        taskDocumentId: Number(row.task_document_id),
        uniquePropositionSetId: Number(row.unique_proposition_set_id),
        uniquePropositionId: numOrNull(row.unique_proposition_id),
        personalPropositionId: Number(row.personal_proposition_id),
        mapStatus: row.map_status,
      }));
    },

    async countPendingRemap(conn, setId) {
      const raw = await conn.query(
        "SELECT COUNT(*) AS cnt FROM proposition_mappings WHERE unique_proposition_set_id = ? AND map_status = 'PENDING_REMAP'",
        [setId],
      );
      const row = rowsOf(raw)[0];
      return row ? Number(row.cnt || 0) : 0;
    },

    async insertPropositionRevision(tx, row) {
      const raw = await tx.query(
        'INSERT INTO unique_proposition_revisions (task_document_id, from_prop_set_id, to_prop_set_id, ' +
          'from_proposition_id, to_proposition_id, action) VALUES (?, ?, ?, ?, ?, ?)',
        [
          row.taskDocumentId,
          row.fromPropSetId,
          row.toPropSetId,
          row.fromPropositionId,
          row.toPropositionId === undefined ? null : row.toPropositionId,
          row.action,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    /* ---- 唯一关系集 ---- */
    async findActiveRelationSet(conn, taskDocumentId) {
      const raw = await conn.query(
        'SELECT id, task_document_id, guideline_version_id, round_no, revision_no, unique_proposition_set_id, status, ' +
          'declare_no_relation, no_relation_reason, based_on_version_ids, formed_by, formed_at ' +
          "FROM unique_relation_sets WHERE task_document_id = ? AND status = 'FORMED' LIMIT 1",
        [taskDocumentId],
      );
      const row = rowsOf(raw)[0];
      if (!row) return null;
      return {
        ...mapSetHead({ ...row, supersedes_set_id: null, version: 1 }),
        uniquePropositionSetId: Number(row.unique_proposition_set_id),
        declareNoRelation: Number(row.declare_no_relation) === 1,
        noRelationReason: row.no_relation_reason === undefined ? null : row.no_relation_reason,
      };
    },

    async findRelationSetById(conn, setId) {
      const raw = await conn.query(
        'SELECT id, task_document_id, guideline_version_id, round_no, revision_no, unique_proposition_set_id, status, ' +
          'declare_no_relation, no_relation_reason, based_on_version_ids, formed_by, formed_at ' +
          'FROM unique_relation_sets WHERE id = ? LIMIT 1',
        [setId],
      );
      const row = rowsOf(raw)[0];
      if (!row) return null;
      return {
        ...mapSetHead({ ...row, supersedes_set_id: null, version: 1 }),
        uniquePropositionSetId: Number(row.unique_proposition_set_id),
        declareNoRelation: Number(row.declare_no_relation) === 1,
        noRelationReason: row.no_relation_reason === undefined ? null : row.no_relation_reason,
      };
    },

    async insertRelationSet(tx, row) {
      const raw = await tx.query(
        'INSERT INTO unique_relation_sets (task_document_id, guideline_version_id, round_no, revision_no, ' +
          'unique_proposition_set_id, status, declare_no_relation, no_relation_reason, based_on_version_ids, ' +
          'formed_by, formed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          row.taskDocumentId,
          row.guidelineVersionId,
          row.roundNo,
          row.revisionNo,
          row.uniquePropositionSetId,
          row.status,
          row.declareNoRelation ? 1 : 0,
          row.noRelationReason === undefined ? null : row.noRelationReason,
          JSON.stringify(row.basedOnVersionIds || []),
          row.formedBy,
          row.formedAt === undefined ? new Date() : row.formedAt,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    async updateRelationSetStatus(tx, setId, status) {
      await tx.query('UPDATE unique_relation_sets SET status = ? WHERE id = ?', [status, setId]);
    },

    async maxRelationRevisionNo(conn, taskDocumentId) {
      const raw = await conn.query(
        'SELECT COALESCE(MAX(revision_no), 0) AS maxRev FROM unique_relation_sets WHERE task_document_id = ?',
        [taskDocumentId],
      );
      const row = rowsOf(raw)[0];
      return row ? Number(row.maxRev || 0) : 0;
    },

    async listUniqueRelations(conn, setId) {
      const raw = await conn.query(
        `SELECT ${UNIQUE_RELATION_COLUMNS} FROM unique_relations WHERE unique_relation_set_id = ? ORDER BY id ASC`,
        [setId],
      );
      const relations = rowsOf(raw).map((row) => ({
        id: Number(row.id),
        uniqueRelationSetId: Number(row.unique_relation_set_id),
        guidelineVersionId: Number(row.guideline_version_id),
        uniquePropositionSetId: Number(row.unique_proposition_set_id),
        relCode: row.rel_code,
        relationTypeId: Number(row.relation_type_id),
        typeCode: row.type_code,
        dedupKey: row.dedup_key,
        endpoints: [],
      }));
      if (relations.length === 0) return [];
      const ids = relations.map((rel) => rel.id);
      const epRaw = await conn.query(
        'SELECT id, unique_relation_id, ordinal, endpoint_role, endpoint_type, unique_proposition_id, ' +
          'child_unique_relation_id FROM unique_relation_endpoints ' +
          `WHERE unique_relation_id IN (${placeholders(ids.length)}) ORDER BY unique_relation_id ASC, ordinal ASC`,
        ids,
      );
      const byRelation = new Map();
      for (const row of rowsOf(epRaw)) {
        const item = {
          id: Number(row.id),
          uniqueRelationId: Number(row.unique_relation_id),
          ordinal: Number(row.ordinal),
          endpointRole: row.endpoint_role,
          endpointType: row.endpoint_type,
          uniquePropositionId: numOrNull(row.unique_proposition_id),
          childUniqueRelationId: numOrNull(row.child_unique_relation_id),
        };
        if (!byRelation.has(item.uniqueRelationId)) byRelation.set(item.uniqueRelationId, []);
        byRelation.get(item.uniqueRelationId).push(item);
      }
      for (const rel of relations) rel.endpoints = byRelation.get(rel.id) || [];
      return relations;
    },

    async insertUniqueRelation(tx, row) {
      const raw = await tx.query(
        'INSERT INTO unique_relations (unique_relation_set_id, guideline_version_id, unique_proposition_set_id, ' +
          'rel_code, relation_type_id, type_code, dedup_key) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          row.uniqueRelationSetId,
          row.guidelineVersionId,
          row.uniquePropositionSetId,
          row.relCode,
          row.relationTypeId,
          row.typeCode,
          row.dedupKey,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    /**
     * 写唯一关系端点（GAP-021：列与枚举按 DDL `unique_relation_endpoints` 实际定义）。
     *
     * 实际列：`unique_relation_id, unique_relation_set_id, baseline_prop_set_id, ordinal, endpoint_role,
     * endpoint_type, unique_proposition_id, child_unique_relation_id`（**无** `guideline_version_id`，
     * `baseline_prop_set_id` NOT NULL = `unique_relation_sets.unique_proposition_set_id`）。
     * `endpoint_type` 枚举为 `UNIQUE_PROPOSITION` / `UNIQUE_RELATION`；调用方传 `PROPOSITION` / `RELATION`
     * 时在此归一化（兼容两种写法）。
     *
     * @param {object} tx 调用方事务
     * @param {{uniqueRelationId:number, uniqueRelationSetId:number, baselinePropSetId?:number,
     *   uniquePropositionSetId?:number, ordinal:number, endpointRole:'SOURCE'|'TARGET'|'MEMBER',
     *   endpointType:'UNIQUE_PROPOSITION'|'UNIQUE_RELATION'|'PROPOSITION'|'RELATION',
     *   uniquePropositionId?:number|null, childUniqueRelationId?:number|null}} row
     * @returns {Promise<number>} 新行 id
     */
    async insertUniqueRelationEndpoint(tx, row) {
      const baselinePropSetId =
        row.baselinePropSetId === undefined || row.baselinePropSetId === null
          ? row.uniquePropositionSetId
          : row.baselinePropSetId;
      let endpointType = row.endpointType;
      if (endpointType === 'PROPOSITION') endpointType = 'UNIQUE_PROPOSITION';
      if (endpointType === 'RELATION') endpointType = 'UNIQUE_RELATION';
      const raw = await tx.query(
        'INSERT INTO unique_relation_endpoints (unique_relation_id, unique_relation_set_id, baseline_prop_set_id, ' +
          'ordinal, endpoint_role, endpoint_type, unique_proposition_id, child_unique_relation_id) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          row.uniqueRelationId,
          row.uniqueRelationSetId,
          baselinePropSetId,
          row.ordinal,
          row.endpointRole,
          endpointType,
          row.uniquePropositionId === undefined ? null : row.uniquePropositionId,
          row.childUniqueRelationId === undefined ? null : row.childUniqueRelationId,
        ],
      );
      return Number(packetOf(raw).insertId);
    },
  };
  return repo;
}

/* ==========================================================================
 * DiagramLayoutRepo
 * ========================================================================== */

/**
 * @returns {object} DiagramLayoutRepo（diagram_layouts 表）
 *
 * owner_type ∈ 'ANNOTATION_VERSION' | 'UNIQUE_RELATION_SET' | 'ADJUDICATION_DRAFT'
 */
function createDiagramLayoutRepo() {
  return {
    async findByOwner(conn, ownerType, ownerId) {
      const raw = await conn.query(
        'SELECT id, owner_type, owner_id, layout_json, rendered_json, diagram_hash, canvas_w, canvas_h, zoom, ' +
          'layout_version, updated_by, updated_at FROM diagram_layouts WHERE owner_type = ? AND owner_id = ? LIMIT 1',
        [ownerType, ownerId],
      );
      const row = rowsOf(raw)[0];
      if (!row) return null;
      return {
        id: Number(row.id),
        ownerType: row.owner_type,
        ownerId: Number(row.owner_id),
        layoutJson: parseJson(row.layout_json),
        renderedJson: parseJson(row.rendered_json),
        diagramHash: row.diagram_hash === undefined ? null : row.diagram_hash,
        canvasW: Number(row.canvas_w),
        canvasH: Number(row.canvas_h),
        zoom: Number(row.zoom),
        layoutVersion: Number(row.layout_version),
        updatedBy: numOrNull(row.updated_by),
        updatedAt: row.updated_at,
      };
    },

    /** 事务内锁 owner 布局行。 */
    async lockByOwner(tx, ownerType, ownerId) {
      const raw = await tx.query(
        'SELECT id, layout_version FROM diagram_layouts WHERE owner_type = ? AND owner_id = ? FOR UPDATE',
        [ownerType, ownerId],
      );
      const row = rowsOf(raw)[0];
      return row ? { id: Number(row.id), layoutVersion: Number(row.layout_version) } : null;
    },

    /**
     * 首次写入 layout_version=1；已存在则按 `layout_version` 乐观锁更新。
     * @param {object} tx
     * @param {{ownerType:string, ownerId:number, layoutJson:object, renderedJson?:object|null,
     *   diagramHash?:string|null, canvasW?:number, canvasH?:number, zoom?:number,
     *   expectedVersion?:number, updatedBy?:number|null}} row
     * @returns {Promise<{layoutVersion:number, created:boolean}>}
     */
    async upsert(tx, row) {
      const existing = await tx.query(
        'SELECT id, layout_version FROM diagram_layouts WHERE owner_type = ? AND owner_id = ? FOR UPDATE',
        [row.ownerType, row.ownerId],
      );
      const found = rowsOf(existing)[0];
      if (!found) {
        await tx.query(
          'INSERT INTO diagram_layouts (owner_type, owner_id, layout_json, rendered_json, diagram_hash, ' +
            'canvas_w, canvas_h, zoom, layout_version, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
          [
            row.ownerType,
            row.ownerId,
            JSON.stringify(row.layoutJson),
            row.renderedJson === undefined || row.renderedJson === null ? null : JSON.stringify(row.renderedJson),
            row.diagramHash === undefined ? null : row.diagramHash,
            row.canvasW === undefined ? 1000 : row.canvasW,
            row.canvasH === undefined ? 720 : row.canvasH,
            row.zoom === undefined ? 1 : row.zoom,
            row.updatedBy === undefined ? null : row.updatedBy,
          ],
        );
        return { layoutVersion: 1, created: true };
      }
      const sets = ['layout_json = ?', 'layout_version = layout_version + 1'];
      const params = [JSON.stringify(row.layoutJson)];
      if (row.renderedJson !== undefined) {
        sets.push('rendered_json = ?');
        params.push(row.renderedJson === null ? null : JSON.stringify(row.renderedJson));
      }
      if (row.diagramHash !== undefined) {
        sets.push('diagram_hash = ?');
        params.push(row.diagramHash);
      }
      if (row.canvasW !== undefined) {
        sets.push('canvas_w = ?');
        params.push(row.canvasW);
      }
      if (row.canvasH !== undefined) {
        sets.push('canvas_h = ?');
        params.push(row.canvasH);
      }
      if (row.zoom !== undefined) {
        sets.push('zoom = ?');
        params.push(row.zoom);
      }
      if (row.updatedBy !== undefined) {
        sets.push('updated_by = ?');
        params.push(row.updatedBy);
      }
      params.push(Number(found.id), Number(found.layout_version));
      const raw = await tx.query(
        `UPDATE diagram_layouts SET ${sets.join(', ')} WHERE id = ? AND layout_version = ?`,
        params,
      );
      const affected = Number(packetOf(raw).affectedRows || 0);
      if (affected === 0) return { layoutVersion: Number(found.layout_version), created: false, stale: true };
      return { layoutVersion: Number(found.layout_version) + 1, created: false };
    },

    async deleteByOwner(tx, ownerType, ownerId) {
      const raw = await tx.query('DELETE FROM diagram_layouts WHERE owner_type = ? AND owner_id = ?', [
        ownerType,
        ownerId,
      ]);
      return Number(packetOf(raw).affectedRows || 0);
    },
  };
}

module.exports = {
  createAnnotationVersionRepo,
  createPropositionRepo,
  createRelationRepo,
  createFinalSetRepo,
  createDiagramLayoutRepo,
  rowsOf,
  packetOf,
  parseJson,
  numOrNull,
  mapVersionRow,
  mapPropositionRow,
  mapRelationRow,
  mapUniquePropositionRow,
};
