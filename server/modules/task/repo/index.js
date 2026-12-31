'use strict';

/**
 * task 模块数据访问层（TaskRepo / TaskDocumentRepo / TaskMemberRepo / DocumentRepo）。
 *
 * 归属表（设计表 3-1、表 5-3）：tasks、task_documents、task_document_members、documents（数据池）。
 * 分层约束（ADR-02 / spec §1.2、设计 6.5）：
 * - 本模块唯一 SQL 位置（api 层 0 条 SQL）；
 * - 每个方法显式接收 tx / conn，不持有 pool、不 commit / rollback、不返回业务码；
 * - **状态列唯一写入口**：`task_documents.doc_state` / `tasks.status` 的赋值 SQL 集中在
 *   `repo/workflowRepo.js`（由 `WorkflowPort` 独占调用），本文件不出现状态列赋值；
 * - `INSERT tasks(status='DRAFT')` 是上述规则的唯一显式例外（仅 INSERT，见 `TaskRepo.insertDraftTask`）。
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

/** 取 INSERT/UPDATE 结果包（兼容 `[packet, fields]` 与直接 packet）。 */
function packetOf(raw) {
  const packet = Array.isArray(raw) ? raw[0] : raw;
  return packet && typeof packet === 'object' ? packet : {};
}

const TASK_COLUMNS =
  'id, task_code, name, guideline_version_id, expert_referral_enabled, expert_backfill_days, ' +
  'status, created_by, created_at, updated_at, version';

const TASK_DOCUMENT_COLUMNS =
  'td.id, td.task_id, td.document_id, td.guideline_version_id, td.sequence_no, td.current_round, ' +
  'td.doc_state, td.active_unique_prop_set_id, td.active_unique_rel_set_id, td.version, td.created_at, td.updated_at';

const DOCUMENT_COLUMNS =
  'd.id, d.doc_code, d.title, d.doc_type, d.case_type, d.detail, d.source_text, d.text_length_utf16, ' +
  'd.source_hash, d.reason_start, d.reason_end, d.reason_status, d.uploaded_by, d.created_at, d.updated_at, d.version';

const MEMBER_COLUMNS = 'm.id, m.task_document_id, m.user_id, m.member_role, m.assigned_by, m.assigned_at';

/** tasks 可更新配置列白名单（camelCase → 列名）。 */
const TASK_CONFIG_COLUMNS = Object.freeze({
  name: 'name',
  guidelineVersionId: 'guideline_version_id',
  expertReferralEnabled: 'expert_referral_enabled',
  expertBackfillDays: 'expert_backfill_days',
});

/** documents 可更新列白名单（correctReason 专用）。 */
const DOCUMENT_REASON_COLUMNS = Object.freeze({
  reasonStart: 'reason_start',
  reasonEnd: 'reason_end',
  reasonStatus: 'reason_status',
});

/**
 * 由 patch 对象拼出 `col = ?` 片段与参数（白名单过滤；空 patch 返回 null）。
 * @param {Record<string, any>} patch
 * @param {Record<string, string>} columns
 */
function buildSetClause(patch, columns) {
  const sets = [];
  const params = [];
  for (const key of Object.keys(columns)) {
    if (patch[key] === undefined) continue;
    sets.push(`${columns[key]} = ?`);
    params.push(patch[key]);
  }
  if (sets.length === 0) return null;
  return { sets: sets.join(', '), params };
}

/** 占位符列表 */
function placeholders(n) {
  return new Array(n).fill('?').join(', ');
}

/**
 * @returns {object} TaskRepo（tasks 表）
 */
function createTaskRepo() {
  return {
    /**
     * 创建草稿任务。`INSERT tasks(status='DRAFT')` —— 状态写入的唯一显式例外（B5/G-09）。
     * @param {object} tx
     * @param {{taskCode:string, name:string, guidelineVersionId:number, expertReferralEnabled:boolean,
     *   expertBackfillDays:number, createdBy:number}} row
     * @returns {Promise<number>} taskId
     */
    async insertDraftTask(tx, row) {
      const raw = await tx.query(
        'INSERT INTO tasks (task_code, name, guideline_version_id, expert_referral_enabled, ' +
          "expert_backfill_days, status, created_by) VALUES (?, ?, ?, ?, ?, 'DRAFT', ?)",
        [
          row.taskCode,
          row.name,
          row.guidelineVersionId,
          row.expertReferralEnabled ? 1 : 0,
          row.expertBackfillDays,
          row.createdBy,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    /** @returns {Promise<object|null>} tasks 行（不含 task_documents） */
    async findById(conn, taskId) {
      const raw = await conn.query(`SELECT ${TASK_COLUMNS} FROM tasks WHERE id = ? LIMIT 1`, [taskId]);
      return rowsOf(raw)[0] || null;
    },

    /** 事务内锁任务行（任务级变更用；单文书变更锁 task_documents，规范 R-07）。 */
    async lockTask(tx, taskId) {
      const raw = await tx.query(`SELECT ${TASK_COLUMNS} FROM tasks WHERE id = ? FOR UPDATE`, [taskId]);
      return rowsOf(raw)[0] || null;
    },

    /**
     * GET /tasks / GET /tasks/my 列表查询（`updated_at DESC`；my 按成员关系过滤）。
     * @param {object} conn
     * @param {{statuses?:string[], memberUserId?:number}} [filter]
     * @returns {Promise<object[]>}
     */
    async listTasks(conn, filter) {
      const f = filter || {};
      const where = [];
      const params = [];
      if (Array.isArray(f.statuses) && f.statuses.length > 0) {
        where.push(`t.status IN (${placeholders(f.statuses.length)})`);
        params.push(...f.statuses);
      }
      if (f.memberUserId !== undefined && f.memberUserId !== null) {
        where.push(
          'EXISTS (SELECT 1 FROM task_document_members m JOIN task_documents td ON td.id = m.task_document_id ' +
            'WHERE td.task_id = t.id AND m.user_id = ?)',
        );
        params.push(f.memberUserId);
      }
      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const raw = await conn.query(
        `SELECT t.id, t.task_code, t.name, t.guideline_version_id, t.expert_referral_enabled, ` +
          `t.expert_backfill_days, t.status, t.created_by, t.created_at, t.updated_at, t.version ` +
          `FROM tasks t ${whereSql} ORDER BY t.updated_at DESC, t.id DESC`,
        params,
      );
      return rowsOf(raw);
    },

    /**
     * 更新任务配置（名称、指南版本、专家开关/期限）。不改 status（状态见 WorkflowPort）。
     * @returns {Promise<number>} 受影响行数
     */
    async updateConfig(tx, taskId, patch) {
      const clause = buildSetClause(patch, TASK_CONFIG_COLUMNS);
      if (!clause) return 0;
      const raw = await tx.query(`UPDATE tasks SET ${clause.sets} WHERE id = ?`, [...clause.params, taskId]);
      return Number(packetOf(raw).affectedRows || 0);
    },

    /**
     * 任务级 version 递增（并发控制 / 乐观锁）。
     * @returns {Promise<number>} 受影响行数（0 视为版本失配）
     */
    async bumpVersion(tx, taskId, expectedVersion) {
      const raw = await tx.query('UPDATE tasks SET version = version + 1 WHERE id = ? AND version = ?', [
        taskId,
        expectedVersion,
      ]);
      return Number(packetOf(raw).affectedRows || 0);
    },
  };
}

/**
 * @returns {object} TaskDocumentRepo（task_documents 表；不含状态列赋值，见 workflowRepo）
 */
function createTaskDocumentRepo() {
  return {
    /**
     * @returns {Promise<object|null>} TaskDocumentDTO
     *   {id, taskId, documentId, guidelineVersionId, docState, taskStatus, currentRound,
     *    version, activeUniquePropSetId, activeUniqueRelSetId}（表 6-4）
     */
    async findTaskDocument(conn, taskId, documentId) {
      const raw = await conn.query(
        `SELECT ${TASK_DOCUMENT_COLUMNS}, t.status AS task_status, t.guideline_version_id AS task_guideline_version_id ` +
          'FROM task_documents td JOIN tasks t ON t.id = td.task_id ' +
          'WHERE td.task_id = ? AND td.document_id = ? LIMIT 1',
        [taskId, documentId],
      );
      const row = rowsOf(raw)[0];
      return row ? mapTaskDocument(row) : null;
    },

    /** 按业务 ID 解析内部 taskDocumentId（TaskAccessPort.resolveTaskDocumentId 的实现基础）。 */
    async resolveTaskDocumentId(conn, taskId, documentId) {
      const raw = await conn.query(
        'SELECT id FROM task_documents WHERE task_id = ? AND document_id = ? LIMIT 1',
        [taskId, documentId],
      );
      const row = rowsOf(raw)[0];
      return row ? Number(row.id) : null;
    },

    /** @returns {Promise<object|null>} 按内部 id 读取文书（含 taskStatus / guidelineVersionId） */
    async findById(conn, taskDocumentId) {
      const raw = await conn.query(
        `SELECT ${TASK_DOCUMENT_COLUMNS}, t.status AS task_status, t.guideline_version_id AS task_guideline_version_id ` +
          'FROM task_documents td JOIN tasks t ON t.id = td.task_id WHERE td.id = ? LIMIT 1',
        [taskDocumentId],
      );
      const row = rowsOf(raw)[0];
      return row ? mapTaskDocument(row) : null;
    },

    /** `SELECT ... FOR UPDATE` 锁单文书行（所有文书级写事务的第一步，spec §3.4）。 */
    async lockTaskDocument(tx, taskId, documentId) {
      const raw = await tx.query(
        `SELECT ${TASK_DOCUMENT_COLUMNS}, t.status AS task_status, t.guideline_version_id AS task_guideline_version_id ` +
          'FROM task_documents td JOIN tasks t ON t.id = td.task_id ' +
          'WHERE td.task_id = ? AND td.document_id = ? FOR UPDATE',
        [taskId, documentId],
      );
      const row = rowsOf(raw)[0];
      return row ? mapTaskDocument(row) : null;
    },

    /** 仅切活动唯一命题集指针，不改 doc_state（E08 语义，spec §3.2）。 */
    async switchActivePropositionSet(tx, taskDocumentId, setId) {
      await tx.query('UPDATE task_documents SET active_unique_prop_set_id = ? WHERE id = ?', [setId, taskDocumentId]);
    },

    /** 仅切活动唯一关系集指针，不改 doc_state。 */
    async switchActiveRelationSet(tx, taskDocumentId, setId) {
      await tx.query('UPDATE task_documents SET active_unique_rel_set_id = ? WHERE id = ?', [setId, taskDocumentId]);
    },

    /** 任务下全部文书（GET /tasks、GET /tasks/:taskId 装配 TaskDTO 用）。 */
    async listByTask(conn, taskId) {
      const raw = await conn.query(
        `SELECT ${TASK_DOCUMENT_COLUMNS} FROM task_documents td WHERE td.task_id = ? ` +
          'ORDER BY td.sequence_no ASC, td.id ASC',
        [taskId],
      );
      return rowsOf(raw).map(mapTaskDocument);
    },

    /** 多任务文书批量读取（列表装配用）。 */
    async listByTaskIds(conn, taskIds) {
      if (!Array.isArray(taskIds) || taskIds.length === 0) return [];
      const raw = await conn.query(
        `SELECT ${TASK_DOCUMENT_COLUMNS} FROM task_documents td WHERE td.task_id IN (${placeholders(taskIds.length)}) ` +
          'ORDER BY td.task_id ASC, td.sequence_no ASC, td.id ASC',
        taskIds,
      );
      return rowsOf(raw).map(mapTaskDocument);
    },

    /** POST /tasks、PUT /tasks/:taskId 的配置行写入（sequence_no 从 1 递增）。 */
    async insertTaskDocument(tx, row) {
      const raw = await tx.query(
        'INSERT INTO task_documents (task_id, document_id, guideline_version_id, sequence_no) VALUES (?, ?, ?, ?)',
        [row.taskId, row.documentId, row.guidelineVersionId, row.sequenceNo],
      );
      return Number(packetOf(raw).insertId);
    },

    /** PUT /tasks/:taskId、POST /tasks/:taskId/reset 的配置行清理（不删 documents 池）。 */
    async deleteByTask(tx, taskId) {
      const raw = await tx.query('DELETE FROM task_documents WHERE task_id = ?', [taskId]);
      return Number(packetOf(raw).affectedRows || 0);
    },

    /** 任务下全部文书态（rollupStatus 输入）。 */
    async listStatesByTask(conn, taskId) {
      const raw = await conn.query('SELECT id, doc_state FROM task_documents WHERE task_id = ?', [taskId]);
      return rowsOf(raw).map((row) => ({ id: Number(row.id), docState: row.doc_state }));
    },

    /** 文书并发版本递增（成员变更等计入 version，spec §2.2(b)）。 */
    async bumpVersion(tx, taskDocumentId, expectedVersion) {
      const raw = await tx.query('UPDATE task_documents SET version = version + 1 WHERE id = ? AND version = ?', [
        taskDocumentId,
        expectedVersion,
      ]);
      return Number(packetOf(raw).affectedRows || 0);
    },
  };
}

/** task_documents 行 → TaskDocumentDTO（表 6-4）。 */
function mapTaskDocument(row) {
  return {
    id: Number(row.id),
    taskId: Number(row.task_id),
    documentId: Number(row.document_id),
    guidelineVersionId: Number(
      row.guideline_version_id === undefined ? row.task_guideline_version_id : row.guideline_version_id,
    ),
    sequenceNo: Number(row.sequence_no),
    docState: row.doc_state,
    taskStatus: row.task_status === undefined ? null : row.task_status,
    currentRound: Number(row.current_round),
    version: Number(row.version),
    activeUniquePropSetId:
      row.active_unique_prop_set_id === null || row.active_unique_prop_set_id === undefined
        ? null
        : Number(row.active_unique_prop_set_id),
    activeUniqueRelSetId:
      row.active_unique_rel_set_id === null || row.active_unique_rel_set_id === undefined
        ? null
        : Number(row.active_unique_rel_set_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * @returns {object} TaskMemberRepo（task_document_members 表）
 */
function createTaskMemberRepo() {
  return {
    /** @returns {Promise<object[]>} 成员行（含 user display_name；member_role ∈ ANNOTATOR/ADJUDICATOR） */
    async listMembers(conn, taskDocumentId) {
      const raw = await conn.query(
        `SELECT ${MEMBER_COLUMNS}, u.display_name FROM task_document_members m ` +
          'LEFT JOIN users u ON u.id = m.user_id WHERE m.task_document_id = ? ORDER BY m.id ASC',
        [taskDocumentId],
      );
      return rowsOf(raw).map(mapMember);
    },

    /** 按任务汇总各文书成员（E01 守卫、只需按 task 过滤时一次查全）。 */
    async listMembersByTask(conn, taskId) {
      const raw = await conn.query(
        `SELECT ${MEMBER_COLUMNS}, u.display_name, td.task_id FROM task_document_members m ` +
          'JOIN task_documents td ON td.id = m.task_document_id LEFT JOIN users u ON u.id = m.user_id ' +
          'WHERE td.task_id = ? ORDER BY m.task_document_id ASC, m.id ASC',
        [taskId],
      );
      return rowsOf(raw).map((row) => ({ ...mapMember(row), taskId: Number(row.task_id) }));
    },

    /** 多任务成员批量读取（列表装配用）。 */
    async listMembersByTaskIds(conn, taskIds) {
      if (!Array.isArray(taskIds) || taskIds.length === 0) return [];
      const raw = await conn.query(
        `SELECT ${MEMBER_COLUMNS}, u.display_name, td.task_id FROM task_document_members m ` +
          'JOIN task_documents td ON td.id = m.task_document_id LEFT JOIN users u ON u.id = m.user_id ' +
          `WHERE td.task_id IN (${placeholders(taskIds.length)}) ORDER BY m.task_document_id ASC, m.id ASC`,
        taskIds,
      );
      return rowsOf(raw).map((row) => ({ ...mapMember(row), taskId: Number(row.task_id) }));
    },

    /** 替换式写入：先硬删除本文书成员行，再按请求插入（B5/G-08，PUT …/members）。 */
    async replaceMembers(tx, taskDocumentId, members, assignedBy) {
      await tx.query('DELETE FROM task_document_members WHERE task_document_id = ?', [taskDocumentId]);
      for (const member of members) {
        await tx.query(
          'INSERT INTO task_document_members (task_document_id, user_id, member_role, assigned_by) VALUES (?, ?, ?, ?)',
          [taskDocumentId, member.userId, member.memberRole, assignedBy === undefined ? null : assignedBy],
        );
      }
    },

    /** 清理任务下全部成员行（PUT /tasks/:taskId 替换配置行、reset）。 */
    async deleteByTask(tx, taskId) {
      const raw = await tx.query(
        'DELETE m FROM task_document_members m JOIN task_documents td ON td.id = m.task_document_id WHERE td.task_id = ?',
        [taskId],
      );
      return Number(packetOf(raw).affectedRows || 0);
    },

    /** 用户是否曾在该文书拥有成员行（独立性检查输入之一）。 */
    async hasAnyMembership(conn, taskDocumentId, userId) {
      const raw = await conn.query(
        'SELECT id FROM task_document_members WHERE task_document_id = ? AND user_id = ? LIMIT 1',
        [taskDocumentId, userId],
      );
      return rowsOf(raw).length > 0;
    },

    /** 读取某用户在某文书的成员行（无则 null）。 */
    async findMember(conn, taskDocumentId, userId) {
      const raw = await conn.query(
        `SELECT ${MEMBER_COLUMNS} FROM task_document_members m WHERE m.task_document_id = ? AND m.user_id = ? LIMIT 1`,
        [taskDocumentId, userId],
      );
      const row = rowsOf(raw)[0];
      return row ? mapMember(row) : null;
    },

    /**
     * 只读用户账号上下文（`users` 的 id/roles/status；供成员目标校验与 TaskAccessPort 独立性判定）。
     * 不写 users；不存在返回 null。
     * @returns {Promise<{id:number, roles:string[], status:number}|null>}
     */
    async findUserAuth(conn, userId) {
      const raw = await conn.query('SELECT id, roles, status FROM users WHERE id = ? LIMIT 1', [userId]);
      const row = rowsOf(raw)[0];
      if (!row) return null;
      let roles = row.roles;
      if (typeof roles === 'string') {
        try {
          roles = JSON.parse(roles);
        } catch (err) {
          roles = [];
        }
      }
      return { id: Number(row.id), status: Number(row.status), roles: Array.isArray(roles) ? roles : [] };
    },
  };
}

/** task_document_members 行 → 成员对象。 */
function mapMember(row) {
  return {
    id: Number(row.id),
    taskDocumentId: Number(row.task_document_id),
    userId: Number(row.user_id),
    memberRole: row.member_role,
    displayName: row.display_name === undefined ? null : row.display_name,
  };
}

/**
 * @returns {object} DocumentRepo（documents 数据池，task 模块拥有）
 */
function createDocumentRepo() {
  return {
    /** POST /documents —— 写入数据池文书（source_hash 唯一判重）。 */
    async insert(tx, row) {
      const raw = await tx.query(
        'INSERT INTO documents (doc_code, title, doc_type, case_type, detail, source_text, text_length_utf16, ' +
          "source_hash, reason_start, reason_end, reason_status, uploaded_by, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'AUTO', ?, 1)",
        [
          row.docCode,
          row.title,
          row.docType,
          row.caseType,
          row.detail === undefined ? null : row.detail,
          row.sourceText,
          row.textLengthUtf16,
          row.sourceHash,
          row.uploadedBy === undefined ? null : row.uploadedBy,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    /** 按 source_hash 判重（409 CONFLICT_DOCUMENT_HASH_EXISTS，data:{existingDocumentId}）。 */
    async findBySourceHash(conn, sourceHash) {
      const raw = await conn.query(
        `SELECT ${DOCUMENT_COLUMNS} FROM documents d WHERE d.source_hash = ? LIMIT 1`,
        [sourceHash],
      );
      return rowsOf(raw)[0] || null;
    },

    /** @returns {Promise<object|null>} documents 行（含 source_text） */
    async findById(conn, documentId) {
      const raw = await conn.query(`SELECT ${DOCUMENT_COLUMNS} FROM documents d WHERE d.id = ? LIMIT 1`, [documentId]);
      return rowsOf(raw)[0] || null;
    },

    /** 多文书批量读取（列表装配用，含 source_text）。 */
    async listByIds(conn, documentIds) {
      if (!Array.isArray(documentIds) || documentIds.length === 0) return [];
      const raw = await conn.query(
        `SELECT ${DOCUMENT_COLUMNS} FROM documents d WHERE d.id IN (${placeholders(documentIds.length)})`,
        documentIds,
      );
      return rowsOf(raw);
    },

    /** GET /documents —— 数据池列表（不带 source_text 全文）。 */
    async list(conn, filter) {
      const f = filter || {};
      const where = [];
      const params = [];
      if (f.caseType) {
        where.push('d.case_type = ?');
        params.push(f.caseType);
      }
      if (f.q) {
        where.push('d.title LIKE ?');
        params.push(`%${f.q}%`);
      }
      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const raw = await conn.query(
        'SELECT d.id, d.doc_code, d.title, d.doc_type, d.case_type, d.detail, d.text_length_utf16, ' +
          `d.source_hash, d.reason_start, d.reason_end, d.reason_status, d.uploaded_by, d.created_at, d.version ` +
          `FROM documents d ${whereSql} ORDER BY d.created_at DESC, d.id DESC`,
        params,
      );
      return rowsOf(raw);
    },

    /**
     * 写裁判理由区间（reason_start/reason_end/reason_status）并 `version+1`。
     * 不改 task_documents.version（spec §2.2(d)）。
     * @param {object} tx
     * @param {number} documentId
     * @param {{reasonStart:number, reasonEnd:number, reasonStatus:string, expectedVersion?:number}} patch
     * @returns {Promise<number>} 受影响行数（0 → 409 CONFLICT_VERSION_STALE）
     */
    async updateReason(tx, documentId, patch) {
      const clause = buildSetClause(patch, DOCUMENT_REASON_COLUMNS);
      if (!clause) return 0;
      const params = [...clause.params];
      let sql = `UPDATE documents SET ${clause.sets}, version = version + 1 WHERE id = ?`;
      params.push(documentId);
      if (patch.expectedVersion !== undefined && patch.expectedVersion !== null) {
        sql += ' AND version = ?';
        params.push(patch.expectedVersion);
      }
      const raw = await tx.query(sql, params);
      return Number(packetOf(raw).affectedRows || 0);
    },

    /** 事务内锁 documents 行（correctReason 写前锁，避免并发覆盖）。 */
    async lockById(tx, documentId) {
      const raw = await tx.query(`SELECT ${DOCUMENT_COLUMNS} FROM documents d WHERE d.id = ? FOR UPDATE`, [
        documentId,
      ]);
      return rowsOf(raw)[0] || null;
    },
  };
}

module.exports = {
  createTaskRepo,
  createTaskDocumentRepo,
  createTaskMemberRepo,
  createDocumentRepo,
  mapTaskDocument,
  mapMember,
  rowsOf,
  packetOf,
  TASK_COLUMNS,
  TASK_DOCUMENT_COLUMNS,
  DOCUMENT_COLUMNS,
};
