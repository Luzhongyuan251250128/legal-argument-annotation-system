'use strict';

/**
 * teaching 模块数据访问层（TeachingRepo，P4 T13）。
 *
 * 归属表（db-migration `database/teaching_schema.sql`，15 张 `teaching_*` 独立物理表；只写这些表）：
 *   `teaching_classes`、`teaching_class_members`（外部班级只读镜像）、`teaching_knowledge_points`、
 *   `teaching_exercises`（后端 API 称 practice）、`teaching_exercise_items`（题目 + 临时副本原文）、
 *   `teaching_item_knowledge_points`、`teaching_publications`（发布快照）、`teaching_result_sets`
 *   （标准答案 / 学生作答统一容器）、`teaching_propositions`、`teaching_relations`、
 *   `teaching_relation_endpoints`、`teaching_comparisons`（机器比对 + 教师复评字段）、
 *   `teaching_diff_items`、`teaching_reviews`。
 *
 * 分层约束（ADR-02 / spec §1.2）：
 * - 本模块唯一 SQL 位置；只收 tx / conn；不 commit / rollback；不返回业务码；
 * - **只写 `teaching_*`**，与生产结果表（tasks、task_documents、annotation_*、unique_*、exports、
 *   audit_logs 等）零交叉写；唯一非 `teaching_*` 读取是 `users.teaching_role`（教学角色校验，只读）；
 * - 旧 `teaching_practices` 已归档 `teaching_practices_legacy`，本文件不读不写。
 *
 * 落地任务：T13（P4）。
 */

/** mysql2 query 结果归一（`[rows, fields]` 或纯 rows）。 */
function rowsOf(raw) {
  if (Array.isArray(raw)) {
    if (raw.length === 0) return [];
    if (Array.isArray(raw[0])) return raw[0];
    return raw;
  }
  return [];
}

/** INSERT/UPDATE 结果包归一。 */
function packetOf(raw) {
  if (Array.isArray(raw)) return raw[0] || {};
  return raw || {};
}

function numOrNull(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function boolOf(value) {
  return Number(value) === 1;
}

function toIso(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return String(value);
}

function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch (err) {
    return fallback;
  }
}

const EXERCISE_COLUMNS =
  'id, class_id, title, description, guideline_version_id, standard_source, status, answer_policy, ' +
  'deadline_at, attempt_limit, allow_late_submit, pass_score, stats_scope_json, created_by, published_by, ' +
  'published_at, created_at, updated_at, version';

const ITEM_COLUMNS =
  'id, exercise_id, seq_no, item_type, source_document_id, copy_text, text_length_utf16, range_start, ' +
  'range_end, difficulty, score, suggested_seconds, version, created_at';

const RESULT_SET_COLUMNS =
  'id, class_id, exercise_id, publication_id, item_id, result_kind, source, student_id, ' +
  'reused_from_task_document_id, version_no, attempt_no, status, confirmed_by, confirmed_at, ' +
  'time_spent_seconds, submitted_at, created_at, updated_at, version';

const COMPARISON_COLUMNS =
  'id, class_id, exercise_id, student_result_set_id, standard_result_set_id, diff_count, machine_stats_json, ' +
  'granularity_hint_json, review_status, teacher_score, teacher_grade, teacher_comment, reviewed_by, reviewed_at, ' +
  'version, created_at, updated_at';

const REVIEW_COLUMNS = 'id, comparison_id, reviewer_id, score, grade, comment, adjustments_json, created_at';

/* ------------------------------ 行映射 ------------------------------ */

function mapClass(row) {
  return {
    classId: Number(row.id),
    externalClassId: row.external_class_id,
    className: row.class_name,
    term: row.term === undefined ? null : row.term,
  };
}

function mapExercise(row) {
  return {
    id: Number(row.id),
    // `practiceId` 为 API 层别名（前端契约以 practice 命名；与 `id` 同值）
    practiceId: Number(row.id),
    classId: Number(row.class_id),
    title: row.title,
    description: row.description === undefined ? null : row.description,
    guidelineVersionId: Number(row.guideline_version_id),
    standardSource: row.standard_source,
    status: row.status,
    answerPolicy: row.answer_policy,
    deadlineAt: toIso(row.deadline_at),
    attemptLimit: Number(row.attempt_limit),
    allowLateSubmit: boolOf(row.allow_late_submit),
    passScore: row.pass_score === null || row.pass_score === undefined ? null : Number(row.pass_score),
    statsConfig: parseJson(row.stats_scope_json, {}) || {},
    createdBy: Number(row.created_by),
    publishedBy: numOrNull(row.published_by),
    publishedAt: toIso(row.published_at),
    version: Number(row.version === undefined ? 1 : row.version),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapItem(row, options = {}) {
  const out = {
    id: Number(row.id),
    exerciseId: Number(row.exercise_id),
    seqNo: Number(row.seq_no),
    itemType: row.item_type,
    sourceDocumentId: numOrNull(row.source_document_id),
    textLengthUtf16: Number(row.text_length_utf16),
    rangeStart: numOrNull(row.range_start),
    rangeEnd: numOrNull(row.range_end),
    difficulty: row.difficulty === undefined ? null : row.difficulty,
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    suggestedSeconds: numOrNull(row.suggested_seconds),
    version: Number(row.version === undefined ? 1 : row.version),
  };
  if (options.withText === true) out.copyText = row.copy_text;
  return out;
}

function mapResultSet(row) {
  return {
    id: Number(row.id),
    classId: Number(row.class_id),
    exerciseId: Number(row.exercise_id),
    publicationId: numOrNull(row.publication_id),
    itemId: Number(row.item_id),
    resultKind: row.result_kind,
    source: row.source,
    studentId: numOrNull(row.student_id),
    reusedFromTaskDocumentId: numOrNull(row.reused_from_task_document_id),
    versionNo: Number(row.version_no),
    attemptNo: numOrNull(row.attempt_no),
    status: row.status,
    confirmedBy: numOrNull(row.confirmed_by),
    confirmedAt: toIso(row.confirmed_at),
    timeSpentSeconds: numOrNull(row.time_spent_seconds),
    submittedAt: toIso(row.submitted_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    version: Number(row.version === undefined ? 1 : row.version),
  };
}

function mapProposition(row) {
  return {
    id: Number(row.id),
    resultSetId: Number(row.result_set_id),
    propCode: row.prop_code,
    text: row.text,
    primaryTypeId: numOrNull(row.primary_type_id),
    secondaryTypeId: numOrNull(row.secondary_type_id),
    primaryCode: row.primary_code === undefined ? null : row.primary_code,
    secondaryCode: row.secondary_code === undefined ? null : row.secondary_code,
    start: Number(row.start_index),
    end: Number(row.end_index),
    sortOrder: Number(row.sort_order === undefined ? 0 : row.sort_order),
    source: row.source,
  };
}

function mapRelation(row) {
  return {
    id: Number(row.id),
    resultSetId: Number(row.result_set_id),
    relCode: row.rel_code,
    relationTypeId: Number(row.relation_type_id),
    typeCode: row.type_code,
    dedupKey: row.dedup_key,
    status: row.status,
    statusReason: row.status_reason === undefined ? null : row.status_reason,
    endpoints: [],
  };
}

function mapComparison(row) {
  return {
    id: Number(row.id),
    classId: Number(row.class_id),
    exerciseId: Number(row.exercise_id),
    studentResultSetId: Number(row.student_result_set_id),
    standardResultSetId: Number(row.standard_result_set_id),
    diffCount: Number(row.diff_count),
    machineStats: parseJson(row.machine_stats_json, null),
    granularityHint: parseJson(row.granularity_hint_json, null),
    reviewStatus: row.review_status,
    teacherScore: row.teacher_score === null || row.teacher_score === undefined ? null : Number(row.teacher_score),
    teacherGrade: row.teacher_grade === undefined ? null : row.teacher_grade,
    teacherComment: row.teacher_comment === undefined ? null : row.teacher_comment,
    reviewedBy: numOrNull(row.reviewed_by),
    reviewedAt: toIso(row.reviewed_at),
    version: Number(row.version === undefined ? 1 : row.version),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapDiffItem(row) {
  return {
    id: Number(row.id),
    comparisonId: Number(row.comparison_id),
    diffType: row.diff_type,
    objectKind: row.object_kind,
    standardObjectId: numOrNull(row.standard_object_id),
    studentObjectId: numOrNull(row.student_object_id),
    knowledgePointId: numOrNull(row.knowledge_point_id),
    suggestion: row.suggestion === undefined ? null : row.suggestion,
  };
}

function mapReview(row) {
  return {
    id: Number(row.id),
    comparisonId: Number(row.comparison_id),
    reviewerId: Number(row.reviewer_id),
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    grade: row.grade === undefined ? null : row.grade,
    comment: row.comment === undefined ? null : row.comment,
    adjustments: parseJson(row.adjustments_json, null),
    createdAt: toIso(row.created_at),
  };
}

function mapKnowledgePoint(row) {
  return {
    id: Number(row.id),
    kpCode: row.kp_code,
    name: row.name,
    category: row.category === undefined ? null : row.category,
    difficulty: row.difficulty === undefined ? null : row.difficulty,
    elementTypeCode: row.element_type_code === undefined ? null : row.element_type_code,
  };
}

/**
 * @returns {object} TeachingRepo
 */
function createTeachingRepo() {
  return {
    /* ================= 只读：教学角色、班级与知识点镜像 ================= */

    /** 读取用户教学角色（唯一非 teaching_* 读取：只读 users.teaching_role，不写 users）。 */
    async findTeachingUser(conn, userId) {
      const raw = await conn.query('SELECT id, teaching_role, status FROM users WHERE id = ? LIMIT 1', [userId]);
      const row = rowsOf(raw)[0];
      if (!row) return null;
      return { id: Number(row.id), teachingRole: row.teaching_role, status: Number(row.status) };
    },

    async findClassById(conn, classId) {
      const raw = await conn.query(
        'SELECT id, external_class_id, class_name, term FROM teaching_classes WHERE id = ? LIMIT 1',
        [classId],
      );
      const row = rowsOf(raw)[0];
      return row ? mapClass(row) : null;
    },

    async findClassByExternalId(conn, externalClassId) {
      const raw = await conn.query(
        'SELECT id, external_class_id, class_name, term FROM teaching_classes WHERE external_class_id = ? LIMIT 1',
        [externalClassId],
      );
      const row = rowsOf(raw)[0];
      return row ? mapClass(row) : null;
    },

    /** 当前用户的教学班级（教师所授 / 学生所在；只读镜像）。 */
    async listClassesForUser(conn, userId) {
      const raw = await conn.query(
        'SELECT c.id, c.external_class_id, c.class_name, c.term, m.member_role FROM teaching_class_members m ' +
          'JOIN teaching_classes c ON c.id = m.class_id WHERE m.user_id = ? AND m.status = 1 ORDER BY c.id ASC',
        [userId],
      );
      return rowsOf(raw).map((row) => ({ ...mapClass(row), memberRole: row.member_role }));
    },

    /** 班级镜像中该用户是否具备指定角色（teacher / student）。 */
    async isClassMember(conn, classId, userId, memberRole) {
      const raw = await conn.query(
        'SELECT 1 AS ok FROM teaching_class_members WHERE class_id = ? AND user_id = ? AND member_role = ? ' +
          'AND status = 1 LIMIT 1',
        [classId, userId, memberRole],
      );
      return rowsOf(raw).length > 0;
    },

    /** 用户具备指定教学角色的班级 id 列表。 */
    async listClassIdsForUser(conn, userId, memberRole) {
      const raw = await conn.query(
        'SELECT class_id FROM teaching_class_members WHERE user_id = ? AND member_role = ? AND status = 1 ' +
          'ORDER BY class_id ASC',
        [userId, memberRole],
      );
      return rowsOf(raw).map((row) => Number(row.class_id));
    },

    /** 班级名册中的学生人数（参与率分母；外部平台只读镜像）。 */
    async countClassStudents(conn, classId) {
      const raw = await conn.query(
        "SELECT COUNT(*) AS cnt FROM teaching_class_members WHERE class_id = ? AND member_role = 'student' AND status = 1",
        [classId],
      );
      const row = rowsOf(raw)[0];
      return row ? Number(row.cnt) : 0;
    },

    async listKnowledgePoints(conn) {
      const raw = await conn.query(
        'SELECT id, kp_code, name, category, difficulty, element_type_code FROM teaching_knowledge_points ORDER BY id ASC',
        [],
      );
      return rowsOf(raw).map(mapKnowledgePoint);
    },

    /** 题目 → 知识点 id 列表（`teaching_item_knowledge_points`）。 */
    async listItemKnowledgePoints(conn, exerciseId) {
      const raw = await conn.query(
        'SELECT ikp.item_id, ikp.knowledge_point_id FROM teaching_item_knowledge_points ikp ' +
          'JOIN teaching_exercise_items i ON i.id = ikp.item_id WHERE i.exercise_id = ? ORDER BY ikp.id ASC',
        [exerciseId],
      );
      return rowsOf(raw).map((row) => ({
        itemId: Number(row.item_id),
        knowledgePointId: Number(row.knowledge_point_id),
      }));
    },

    async insertItemKnowledgePoint(tx, row) {
      await tx.query(
        'INSERT INTO teaching_item_knowledge_points (item_id, knowledge_point_id, weight) VALUES (?, ?, ?)',
        [row.itemId, row.knowledgePointId, row.weight === undefined ? 1 : row.weight],
      );
    },

    /* ================= teaching_exercises（练习 / practice） ================= */

    async insertExercise(tx, row) {
      const raw = await tx.query(
        'INSERT INTO teaching_exercises (class_id, title, description, guideline_version_id, standard_source, ' +
          'status, answer_policy, deadline_at, attempt_limit, allow_late_submit, pass_score, stats_scope_json, ' +
          'created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          row.classId,
          row.title,
          row.description === undefined ? null : row.description,
          row.guidelineVersionId,
          row.standardSource,
          row.status,
          row.answerPolicy,
          row.deadlineAt === undefined ? null : row.deadlineAt,
          row.attemptLimit,
          row.allowLateSubmit ? 1 : 0,
          row.passScore === undefined ? null : row.passScore,
          JSON.stringify(row.statsConfig || {}),
          row.createdBy,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    async findExerciseById(conn, exerciseId) {
      const raw = await conn.query(`SELECT ${EXERCISE_COLUMNS} FROM teaching_exercises WHERE id = ? LIMIT 1`, [
        exerciseId,
      ]);
      const row = rowsOf(raw)[0];
      return row ? mapExercise(row) : null;
    },

    async lockExercise(tx, exerciseId) {
      const raw = await tx.query(`SELECT ${EXERCISE_COLUMNS} FROM teaching_exercises WHERE id = ? FOR UPDATE`, [
        exerciseId,
      ]);
      const row = rowsOf(raw)[0];
      return row ? mapExercise(row) : null;
    },

    /**
     * 练习列表：教师 → 所授班级全部练习；学生 → 本班已发布练习 + 本人已作答的历史练习（下架后只读可见）。
     * @param {{classIds:number[], status?:string|null, publishedOnly?:boolean, studentId?:number|null}} filter
     */
    async listExercises(conn, filter) {
      const classIds = Array.isArray(filter.classIds) ? filter.classIds : [];
      if (classIds.length === 0) return [];
      const params = [...classIds];
      let sql = `SELECT ${EXERCISE_COLUMNS} FROM teaching_exercises WHERE class_id IN (${classIds
        .map(() => '?')
        .join(', ')})`;
      if (filter.status) {
        sql += ' AND status = ?';
        params.push(filter.status);
      }
      if (filter.publishedOnly) {
        sql +=
          " AND (status = 'PUBLISHED' OR EXISTS (SELECT 1 FROM teaching_result_sets rs " +
          "WHERE rs.exercise_id = teaching_exercises.id AND rs.result_kind = 'STUDENT_ANSWER' AND rs.student_id = ?))";
        params.push(filter.studentId === undefined ? null : filter.studentId);
      }
      sql += ' ORDER BY COALESCE(published_at, created_at) DESC, id DESC';
      const raw = await conn.query(sql, params);
      return rowsOf(raw).map(mapExercise);
    },

    /** 更新练习状态与发布信息（version + 1，供乐观锁比对）。 */
    async updateExerciseStatus(tx, exerciseId, patch) {
      await tx.query(
        'UPDATE teaching_exercises SET status = ?, published_by = ?, published_at = ?, version = version + 1, ' +
          'updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [
          patch.status,
          patch.publishedBy === undefined ? null : patch.publishedBy,
          patch.publishedAt === undefined ? null : patch.publishedAt,
          exerciseId,
        ],
      );
    },

    async updateExerciseStandardSource(tx, exerciseId, standardSource) {
      await tx.query(
        'UPDATE teaching_exercises SET standard_source = ?, version = version + 1, updated_at = CURRENT_TIMESTAMP ' +
          'WHERE id = ?',
        [standardSource, exerciseId],
      );
    },

    /* ================= teaching_exercise_items（题目 + 临时副本） ================= */

    async insertItem(tx, row) {
      const raw = await tx.query(
        'INSERT INTO teaching_exercise_items (exercise_id, seq_no, item_type, source_document_id, copy_text, ' +
          'text_length_utf16, range_start, range_end, difficulty, score, suggested_seconds) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          row.exerciseId,
          row.seqNo,
          row.itemType,
          row.sourceDocumentId === undefined ? null : row.sourceDocumentId,
          row.copyText,
          row.textLengthUtf16,
          row.rangeStart === undefined ? null : row.rangeStart,
          row.rangeEnd === undefined ? null : row.rangeEnd,
          row.difficulty === undefined ? null : row.difficulty,
          row.score === undefined ? null : row.score,
          row.suggestedSeconds === undefined ? null : row.suggestedSeconds,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    /** 题目列表（含 `copyText` 临时副本原文；详情/校验用）。 */
    async listItems(conn, exerciseId) {
      const raw = await conn.query(
        `SELECT ${ITEM_COLUMNS} FROM teaching_exercise_items WHERE exercise_id = ? ORDER BY seq_no ASC, id ASC`,
        [exerciseId],
      );
      return rowsOf(raw).map((row) => mapItem(row, { withText: true }));
    },

    async findItemById(conn, exerciseId, itemId) {
      const raw = await conn.query(
        `SELECT ${ITEM_COLUMNS} FROM teaching_exercise_items WHERE exercise_id = ? AND id = ? LIMIT 1`,
        [exerciseId, itemId],
      );
      const row = rowsOf(raw)[0];
      return row ? mapItem(row, { withText: true }) : null;
    },

    /* ================= teaching_publications（发布快照） ================= */

    /** 发布快照 upsert（`UNIQUE(exercise_id, class_id)`：再次发布更新同一行快照）。 */
    async upsertPublication(tx, row) {
      await tx.query(
        'INSERT INTO teaching_publications (exercise_id, class_id, published_by, published_at, deadline_at, ' +
          'snapshot_json, snapshot_hash) VALUES (?, ?, ?, ?, ?, ?, ?) ' +
          'ON DUPLICATE KEY UPDATE published_by = VALUES(published_by), published_at = VALUES(published_at), ' +
          'deadline_at = VALUES(deadline_at), snapshot_json = VALUES(snapshot_json), snapshot_hash = VALUES(snapshot_hash)',
        [
          row.exerciseId,
          row.classId,
          row.publishedBy,
          row.publishedAt,
          row.deadlineAt === undefined ? null : row.deadlineAt,
          JSON.stringify(row.snapshotJson || {}),
          row.snapshotHash,
        ],
      );
      const existing = await this.findPublication(tx, row.exerciseId, row.classId);
      return existing ? existing.id : null;
    },

    async findPublication(conn, exerciseId, classId) {
      const raw = await conn.query(
        'SELECT id, exercise_id, class_id, published_by, published_at, deadline_at, snapshot_json, snapshot_hash ' +
          'FROM teaching_publications WHERE exercise_id = ? AND class_id = ? LIMIT 1',
        [exerciseId, classId],
      );
      const row = rowsOf(raw)[0];
      if (!row) return null;
      return {
        id: Number(row.id),
        exerciseId: Number(row.exercise_id),
        classId: Number(row.class_id),
        publishedBy: Number(row.published_by),
        publishedAt: toIso(row.published_at),
        deadlineAt: toIso(row.deadline_at),
        snapshotJson: parseJson(row.snapshot_json, {}),
        snapshotHash: row.snapshot_hash,
      };
    },

    /* ================= teaching_result_sets（标准答案 / 学生作答） ================= */

    async insertResultSet(tx, row) {
      const raw = await tx.query(
        'INSERT INTO teaching_result_sets (class_id, exercise_id, publication_id, item_id, result_kind, source, ' +
          'student_id, reused_from_task_document_id, version_no, attempt_no, status, confirmed_by, confirmed_at, ' +
          'time_spent_seconds, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          row.classId,
          row.exerciseId,
          row.publicationId === undefined ? null : row.publicationId,
          row.itemId,
          row.resultKind,
          row.source,
          row.studentId === undefined ? null : row.studentId,
          row.reusedFromTaskDocumentId === undefined ? null : row.reusedFromTaskDocumentId,
          row.versionNo,
          row.attemptNo === undefined ? null : row.attemptNo,
          row.status,
          row.confirmedBy === undefined ? null : row.confirmedBy,
          row.confirmedAt === undefined ? null : row.confirmedAt,
          row.timeSpentSeconds === undefined ? null : row.timeSpentSeconds,
          row.submittedAt === undefined ? null : row.submittedAt,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    async findResultSetById(conn, resultSetId) {
      const raw = await conn.query(`SELECT ${RESULT_SET_COLUMNS} FROM teaching_result_sets WHERE id = ? LIMIT 1`, [
        resultSetId,
      ]);
      const row = rowsOf(raw)[0];
      return row ? mapResultSet(row) : null;
    },

    /** 某题的生效标准答案（`status='LOCKED'`）。 */
    async findLockedStandardAnswer(conn, itemId) {
      const raw = await conn.query(
        `SELECT ${RESULT_SET_COLUMNS} FROM teaching_result_sets ` +
          "WHERE item_id = ? AND result_kind = 'STANDARD_ANSWER' AND status = 'LOCKED' LIMIT 1",
        [itemId],
      );
      const row = rowsOf(raw)[0];
      return row ? mapResultSet(row) : null;
    },

    async listStandardAnswers(conn, exerciseId) {
      const raw = await conn.query(
        `SELECT ${RESULT_SET_COLUMNS} FROM teaching_result_sets ` +
          "WHERE exercise_id = ? AND result_kind = 'STANDARD_ANSWER' ORDER BY item_id ASC, version_no DESC, id DESC",
        [exerciseId],
      );
      return rowsOf(raw).map(mapResultSet);
    },

    async maxStandardVersionNo(conn, itemId) {
      const raw = await conn.query(
        'SELECT COALESCE(MAX(version_no), 0) AS maxNo FROM teaching_result_sets ' +
          "WHERE item_id = ? AND result_kind = 'STANDARD_ANSWER'",
        [itemId],
      );
      const row = rowsOf(raw)[0];
      return row ? Number(row.maxNo) : 0;
    },

    /** 新标准答案落盘前把该题原生效版本置 SUPERSEDED（生成列唯一键要求先释放）。 */
    async supersedeStandardAnswers(tx, itemId) {
      await tx.query(
        "UPDATE teaching_result_sets SET status = 'SUPERSEDED', version = version + 1 " +
          "WHERE item_id = ? AND result_kind = 'STANDARD_ANSWER' AND status = 'LOCKED'",
        [itemId],
      );
    },

    /** 学生作答结果集（按练习/学生/题目过滤）。 */
    async listStudentResultSets(conn, exerciseId, filter = {}) {
      const params = [exerciseId];
      let sql =
        `SELECT ${RESULT_SET_COLUMNS} FROM teaching_result_sets ` +
        "WHERE exercise_id = ? AND result_kind = 'STUDENT_ANSWER'";
      if (filter.studentId !== undefined && filter.studentId !== null) {
        sql += ' AND student_id = ?';
        params.push(filter.studentId);
      }
      if (filter.itemId !== undefined && filter.itemId !== null) {
        sql += ' AND item_id = ?';
        params.push(filter.itemId);
      }
      sql += ' ORDER BY submitted_at ASC, id ASC';
      const raw = await conn.query(sql, params);
      return rowsOf(raw).map(mapResultSet);
    },

    async countStudentAttempts(conn, itemId, studentId) {
      const raw = await conn.query(
        'SELECT COUNT(*) AS cnt FROM teaching_result_sets WHERE item_id = ? AND student_id = ? AND result_kind = ?',
        [itemId, studentId, 'STUDENT_ANSWER'],
      );
      const row = rowsOf(raw)[0];
      return row ? Number(row.cnt) : 0;
    },

    /** 学生最近一次作答题结果集（幂等比对用）。 */
    async findLatestStudentResultSet(conn, itemId, studentId) {
      const raw = await conn.query(
        `SELECT ${RESULT_SET_COLUMNS} FROM teaching_result_sets ` +
          "WHERE item_id = ? AND student_id = ? AND result_kind = 'STUDENT_ANSWER' " +
          'ORDER BY attempt_no DESC, id DESC LIMIT 1',
        [itemId, studentId],
      );
      const row = rowsOf(raw)[0];
      return row ? mapResultSet(row) : null;
    },

    /* ---- 结果集内容（命题 / 关系 / 端点） ---- */

    async insertProposition(tx, row) {
      const raw = await tx.query(
        'INSERT INTO teaching_propositions (result_set_id, prop_code, text, primary_type_id, secondary_type_id, ' +
          'primary_code, secondary_code, start_index, end_index, sort_order, source) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          row.resultSetId,
          row.propCode,
          row.text,
          row.primaryTypeId === undefined ? null : row.primaryTypeId,
          row.secondaryTypeId === undefined ? null : row.secondaryTypeId,
          row.primaryCode === undefined ? null : row.primaryCode,
          row.secondaryCode === undefined ? null : row.secondaryCode,
          row.start,
          row.end,
          row.sortOrder === undefined ? 0 : row.sortOrder,
          row.source,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    async insertRelation(tx, row) {
      const raw = await tx.query(
        'INSERT INTO teaching_relations (result_set_id, rel_code, relation_type_id, type_code, dedup_key, status) ' +
          'VALUES (?, ?, ?, ?, ?, ?)',
        [
          row.resultSetId,
          row.relCode,
          row.relationTypeId,
          row.typeCode,
          row.dedupKey,
          row.status === undefined ? 'ACTIVE' : row.status,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    async insertRelationEndpoint(tx, row) {
      await tx.query(
        'INSERT INTO teaching_relation_endpoints (relation_id, result_set_id, ordinal, endpoint_role, ' +
          'endpoint_type, proposition_id, child_relation_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          row.relationId,
          row.resultSetId,
          row.ordinal,
          row.endpointRole,
          row.endpointType,
          row.propositionId === undefined ? null : row.propositionId,
          row.childRelationId === undefined ? null : row.childRelationId,
        ],
      );
    },

    /** 结果集内容（命题 + 关系 + 端点）。 */
    async loadResultSetContent(conn, resultSetId) {
      const propRaw = await conn.query(
        'SELECT id, result_set_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, ' +
          'start_index, end_index, sort_order, source FROM teaching_propositions WHERE result_set_id = ? ' +
          'ORDER BY sort_order ASC, start_index ASC, id ASC',
        [resultSetId],
      );
      const propositions = rowsOf(propRaw).map(mapProposition);

      const relRaw = await conn.query(
        'SELECT id, result_set_id, rel_code, relation_type_id, type_code, dedup_key, status, status_reason ' +
          'FROM teaching_relations WHERE result_set_id = ? ORDER BY id ASC',
        [resultSetId],
      );
      const relations = rowsOf(relRaw).map(mapRelation);

      if (relations.length > 0) {
        const ids = relations.map((rel) => rel.id);
        const epRaw = await conn.query(
          'SELECT id, relation_id, ordinal, endpoint_role, endpoint_type, proposition_id, child_relation_id ' +
            `FROM teaching_relation_endpoints WHERE relation_id IN (${ids.map(() => '?').join(', ')}) ` +
            'ORDER BY relation_id ASC, ordinal ASC',
          ids,
        );
        const byRelation = new Map();
        for (const row of rowsOf(epRaw)) {
          const relationId = Number(row.relation_id);
          if (!byRelation.has(relationId)) byRelation.set(relationId, []);
          byRelation.get(relationId).push({
            id: Number(row.id),
            ordinal: Number(row.ordinal),
            endpointRole: row.endpoint_role,
            endpointType: row.endpoint_type,
            propositionId: numOrNull(row.proposition_id),
            childRelationId: numOrNull(row.child_relation_id),
          });
        }
        for (const rel of relations) rel.endpoints = byRelation.get(rel.id) || [];
      }

      return { resultSetId: Number(resultSetId), propositions, relations };
    },

    /* ================= teaching_comparisons / teaching_diff_items / teaching_reviews ================= */

    async insertComparison(tx, row) {
      const raw = await tx.query(
        'INSERT INTO teaching_comparisons (class_id, exercise_id, student_result_set_id, standard_result_set_id, ' +
          'diff_count, machine_stats_json, granularity_hint_json, review_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          row.classId,
          row.exerciseId,
          row.studentResultSetId,
          row.standardResultSetId,
          row.diffCount,
          JSON.stringify(row.machineStats || null),
          row.granularityHint === undefined || row.granularityHint === null
            ? null
            : JSON.stringify(row.granularityHint),
          row.reviewStatus === undefined ? 'PENDING' : row.reviewStatus,
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    async insertDiffItem(tx, row) {
      await tx.query(
        'INSERT INTO teaching_diff_items (comparison_id, diff_type, object_kind, standard_object_id, ' +
          'student_object_id, knowledge_point_id, suggestion) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          row.comparisonId,
          row.diffType,
          row.objectKind,
          row.standardObjectId === undefined ? null : row.standardObjectId,
          row.studentObjectId === undefined ? null : row.studentObjectId,
          row.knowledgePointId === undefined ? null : row.knowledgePointId,
          row.suggestion === undefined ? null : row.suggestion,
        ],
      );
    },

    async findComparisonById(conn, comparisonId) {
      const raw = await conn.query(`SELECT ${COMPARISON_COLUMNS} FROM teaching_comparisons WHERE id = ? LIMIT 1`, [
        comparisonId,
      ]);
      const row = rowsOf(raw)[0];
      return row ? mapComparison(row) : null;
    },

    /** 练习下的比对记录（机器比对 + 复评状态）。 */
    async listComparisons(conn, exerciseId, filter = {}) {
      const params = [exerciseId];
      let sql = `SELECT ${COMPARISON_COLUMNS} FROM teaching_comparisons WHERE exercise_id = ?`;
      if (filter.studentId !== undefined && filter.studentId !== null) {
        sql +=
          ' AND student_result_set_id IN (SELECT id FROM teaching_result_sets WHERE result_kind = ? AND student_id = ?)';
        params.push('STUDENT_ANSWER', filter.studentId);
      }
      sql += ' ORDER BY created_at ASC, id ASC';
      const raw = await conn.query(sql, params);
      return rowsOf(raw).map(mapComparison);
    },

    async listDiffItems(conn, comparisonId) {
      const raw = await conn.query(
        'SELECT id, comparison_id, diff_type, object_kind, standard_object_id, student_object_id, ' +
          'knowledge_point_id, suggestion FROM teaching_diff_items WHERE comparison_id = ? ORDER BY id ASC',
        [comparisonId],
      );
      return rowsOf(raw).map(mapDiffItem);
    },

    /** 练习下全部差异项（统计用；按 comparison_id 分组由 service 完成）。 */
    async listDiffItemsByExercise(conn, exerciseId) {
      const raw = await conn.query(
        'SELECT d.id, d.comparison_id, d.diff_type, d.object_kind, d.standard_object_id, d.student_object_id, ' +
          'd.knowledge_point_id, d.suggestion FROM teaching_diff_items d ' +
          'JOIN teaching_comparisons c ON c.id = d.comparison_id WHERE c.exercise_id = ? ORDER BY d.id ASC',
        [exerciseId],
      );
      return rowsOf(raw).map(mapDiffItem);
    },

    async insertReview(tx, row) {
      const raw = await tx.query(
        'INSERT INTO teaching_reviews (comparison_id, reviewer_id, score, grade, comment, adjustments_json) ' +
          'VALUES (?, ?, ?, ?, ?, ?)',
        [
          row.comparisonId,
          row.reviewerId,
          row.score === undefined ? null : row.score,
          row.grade === undefined ? null : row.grade,
          row.comment === undefined ? null : row.comment,
          row.adjustments === undefined || row.adjustments === null ? null : JSON.stringify(row.adjustments),
        ],
      );
      return Number(packetOf(raw).insertId);
    },

    async updateComparisonReview(tx, comparisonId, patch) {
      await tx.query(
        "UPDATE teaching_comparisons SET review_status = 'REVIEWED', teacher_score = ?, teacher_grade = ?, " +
          'teacher_comment = ?, reviewed_by = ?, reviewed_at = ?, version = version + 1, ' +
          'updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [
          patch.teacherScore === undefined ? null : patch.teacherScore,
          patch.teacherGrade === undefined ? null : patch.teacherGrade,
          patch.teacherComment === undefined ? null : patch.teacherComment,
          patch.reviewedBy,
          patch.reviewedAt,
          comparisonId,
        ],
      );
    },

    async listReviews(conn, filter = {}) {
      const where = [];
      const params = [];
      if (filter.comparisonId !== undefined && filter.comparisonId !== null) {
        where.push('comparison_id = ?');
        params.push(filter.comparisonId);
      }
      if (filter.exerciseId !== undefined && filter.exerciseId !== null) {
        where.push('comparison_id IN (SELECT id FROM teaching_comparisons WHERE exercise_id = ?)');
        params.push(filter.exerciseId);
      }
      const sql =
        `SELECT ${REVIEW_COLUMNS} FROM teaching_reviews` +
        (where.length ? ` WHERE ${where.join(' AND ')}` : '') +
        ' ORDER BY id ASC';
      const raw = await conn.query(sql, params);
      return rowsOf(raw).map(mapReview);
    },
  };
}

module.exports = {
  createTeachingRepo,
  mapClass,
  mapExercise,
  mapItem,
  mapResultSet,
  mapProposition,
  mapRelation,
  mapComparison,
  mapDiffItem,
  mapReview,
  mapKnowledgePoint,
};
