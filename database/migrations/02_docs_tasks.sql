-- ============================================================
-- 迁移段 02：tasks 1:1:1 拆 documents / tasks / task_documents（ADR-03）
-- 依赖：01_users.sql；前置段：01
-- 规则：
--   · 仅迁 is_created=1 且 source_text 非空的旧任务；草稿（is_created=0 或 source_text=''）
--     不进 documents 数据池（Q-DB-05），仅入 preflight 与 verify 的“归档草稿”计数，不伪造哈希
--   · documents.id = task_documents.id = tasks.id = 旧 task id（1:1:1）
--   · text_length_utf16 = UTF-16 码元数 = LENGTH(CONVERT(text USING utf16)) / 2
--     （与 JS source_text.length 一致；此处为长度计算，不用于字符索引）
--   · source_hash = SHA2(source_text, 256)（与 Node sha256(utf8) 一致，uk_documents_hash 判重）
--   · reason_text 不落库（D:782）；reason_start/end 越界或 end<=start 时置 NULL 且
--     reason_status='FAILED'；无理由字段时保持 NULL + 'AUTO'
--   · 状态映射：有旧导出→EXPORTED；adjudicated=1→ADJUDICATED；
--     annotation_submitted=1→PENDING_PROPOSITION_ADJUDICATION；否则 PENDING_ANNOTATION
--     （doc_state 与 tasks.status 同值；active 指针由 05 段回填）
--   · expert_referral_enabled=0 / expert_backfill_days=7（旧库无该字段，取列默认）
-- 可重入：NOT EXISTS(t.id = o.id)；二次执行 0 新增
-- 旧库：只读 SELECT
-- 回滚：DELETE FROM task_documents/documents/tasks WHERE id IN (已迁旧 task id)
-- ============================================================

-- 2.1 文书数据池
INSERT INTO documents (id, doc_code, title, doc_type, case_type, detail, source_text, text_length_utf16,
                       source_hash, reason_start, reason_end, reason_status, original_file_path,
                       uploaded_by, created_at, updated_at, version)
SELECT o.id,
       CONCAT('LEGACY-', LPAD(o.id, 8, '0')),
       o.name,
       o.doc_type,
       o.case_type,
       o.detail,
       o.source_text,
       LENGTH(CONVERT(o.source_text USING utf16)) DIV 2,
       SHA2(o.source_text, 256),
       CASE WHEN o.reason_start IS NOT NULL AND o.reason_end IS NOT NULL
                 AND o.reason_start >= 0 AND o.reason_end > o.reason_start
                 AND o.reason_end <= (LENGTH(CONVERT(o.source_text USING utf16)) DIV 2)
            THEN o.reason_start END,
       CASE WHEN o.reason_start IS NOT NULL AND o.reason_end IS NOT NULL
                 AND o.reason_start >= 0 AND o.reason_end > o.reason_start
                 AND o.reason_end <= (LENGTH(CONVERT(o.source_text USING utf16)) DIV 2)
            THEN o.reason_end END,
       CASE WHEN o.reason_start IS NOT NULL AND o.reason_end IS NOT NULL
                 AND o.reason_start >= 0 AND o.reason_end > o.reason_start
                 AND o.reason_end <= (LENGTH(CONVERT(o.source_text USING utf16)) DIV 2)
            THEN 'AUTO'
            WHEN o.reason_start IS NOT NULL OR o.reason_end IS NOT NULL OR o.reason_text IS NOT NULL
            THEN 'FAILED'
            ELSE 'AUTO' END,
       NULL,
       (SELECT u.id FROM users u WHERE u.id = o.created_by),
       o.created_at, o.updated_at, 1
FROM argument_annotator.tasks o
WHERE o.is_created = 1 AND o.source_text IS NOT NULL AND o.source_text <> ''
  AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.id = o.id);

-- 2.2 任务容器
INSERT INTO tasks (id, task_code, name, guideline_version_id, expert_referral_enabled, expert_backfill_days,
                   status, created_by, created_at, updated_at, version)
SELECT o.id, o.task_code, o.name, 1, 0, 7,
       CASE
         WHEN EXISTS (SELECT 1 FROM argument_annotator.exports e WHERE e.task_id = o.id) THEN 'EXPORTED'
         WHEN o.adjudicated = 1 THEN 'ADJUDICATED'
         WHEN o.annotation_submitted = 1 THEN 'PENDING_PROPOSITION_ADJUDICATION'
         ELSE 'PENDING_ANNOTATION'
       END,
       (SELECT u.id FROM users u WHERE u.id = o.created_by),
       o.created_at, o.updated_at, 1
FROM argument_annotator.tasks o
WHERE o.is_created = 1 AND o.source_text IS NOT NULL AND o.source_text <> ''
  AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.id = o.id);

-- 2.3 任务-文书（sequence_no=1 / current_round=1；active 指针留 NULL，05 段回填）
INSERT INTO task_documents (id, task_id, document_id, guideline_version_id, sequence_no, current_round,
                            doc_state, active_unique_prop_set_id, active_unique_rel_set_id, version)
SELECT o.id, o.id, o.id, 1, 1, 1,
       CASE
         WHEN EXISTS (SELECT 1 FROM argument_annotator.exports e WHERE e.task_id = o.id) THEN 'EXPORTED'
         WHEN o.adjudicated = 1 THEN 'ADJUDICATED'
         WHEN o.annotation_submitted = 1 THEN 'PENDING_PROPOSITION_ADJUDICATION'
         ELSE 'PENDING_ANNOTATION'
       END,
       NULL, NULL, 1
FROM argument_annotator.tasks o
WHERE o.is_created = 1 AND o.source_text IS NOT NULL AND o.source_text <> ''
  AND NOT EXISTS (SELECT 1 FROM task_documents td WHERE td.id = o.id);

-- 段尾校验：三表行数一致且等于应迁旧任务数
DROP PROCEDURE IF EXISTS laas_assert;
DELIMITER //
CREATE PROCEDURE laas_assert(IN cond INT, IN msg VARCHAR(255))
BEGIN
  IF cond = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = msg;
  END IF;
END //
DELIMITER ;

CALL laas_assert(
  (SELECT COUNT(*) FROM tasks t
    WHERE t.id IN (SELECT id FROM argument_annotator.tasks
                    WHERE is_created = 1 AND source_text IS NOT NULL AND source_text <> ''))
  = (SELECT COUNT(*) FROM argument_annotator.tasks
      WHERE is_created = 1 AND source_text IS NOT NULL AND source_text <> ''),
  '02_docs_tasks: 旧 tasks 未全部迁入目标 tasks');

CALL laas_assert(
  (SELECT COUNT(*) FROM documents) = (SELECT COUNT(*) FROM tasks),
  '02_docs_tasks: documents 与 tasks 行数不一致（应 1:1:1）');

CALL laas_assert(
  (SELECT COUNT(*) FROM task_documents) = (SELECT COUNT(*) FROM tasks),
  '02_docs_tasks: task_documents 与 tasks 行数不一致（应 1:1:1）');

DROP PROCEDURE laas_assert;
