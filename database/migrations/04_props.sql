-- ============================================================
-- 迁移段 04：个人命题版本 + 命题（旧 annotation_versions/propositions → PROPOSITION 阶段）
-- 依赖：02_docs_tasks.sql；前置段：02
-- 规则：
--   · 旧一版按 stage 拆两行：本段建 PROPOSITION 行并沿用旧 id（RELATION 行由 06 段以
--     id = 100000 + 旧 id 新建，不复用旧 id 跨 stage，见 spec §5 可重复执行 ①）
--   · 状态映射：draft→DRAFT；submitted→FROZEN；final→FROZEN；rejected→SUPERSEDED
--     （frozen_at 取 submitted_at；DRAFT/SUPERSEDED 为 NULL）
--   · 旧库表为 utf8mb4_0900_ai_ci（旧 schema.sql 只写 DEFAULT CHARSET=utf8mb4），
--     与目标 utf8mb4_unicode_ci 比较时显式 COLLATE，避免 Illegal mix of collations（1267）
--   · propositions：primary_label→primary_code 并查 guideline_element_types.id→primary_type_id
--     （同理 secondary）；GM-C 按 C-14 归并为 SM-C；种子外编码仅保留 *_code、*_type_id=NULL
--   · 旧索引 NULL / end<=start / end>text_length_utf16 的命题不入库（preflight 清单 + verify
--     计数），不松开 NOT NULL 与 chk_prop_range（DB-Q4 #6）
--   · source 默认 ANNOTATOR（旧数据无法区分 ADJUDICATOR_SUPPLEMENT）
-- 可重入：NOT EXISTS(t.id = o.id)；二次执行 0 新增
-- 旧库：只读 SELECT
-- 回滚：DELETE FROM propositions WHERE annotation_version_id IN (旧 av id)；
--       DELETE FROM annotation_versions WHERE stage='PROPOSITION' AND id IN (旧 av id)
-- ============================================================

-- 4.1 命题阶段个人版本（沿用旧 id）
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no,
                                 version_no, status, unique_proposition_set_id, submitted_at, frozen_at,
                                 created_at, updated_at, version)
SELECT o.id, o.task_id, 1, o.annotator_id, 'PROPOSITION', 1, o.version_no,
       CASE o.status
         WHEN 'draft'     THEN 'DRAFT'
         WHEN 'submitted' THEN 'FROZEN'
         WHEN 'final'     THEN 'FROZEN'
         WHEN 'rejected'  THEN 'SUPERSEDED'
         ELSE 'DRAFT'
       END,
       NULL,
       o.submitted_at,
       CASE WHEN o.status IN ('submitted', 'final') THEN COALESCE(o.submitted_at, o.updated_at) END,
       o.created_at, o.updated_at, 1
FROM argument_annotator.annotation_versions o
JOIN task_documents td ON td.id = o.task_id
JOIN users u ON u.id = o.annotator_id
WHERE NOT EXISTS (SELECT 1 FROM annotation_versions t WHERE t.id = o.id);

-- 4.2 命题（仅迁入索引合法的行；越界/空索引行留在旧库并由 verify 计数）
INSERT INTO propositions (id, annotation_version_id, guideline_version_id, prop_code, text,
                         primary_type_id, secondary_type_id, primary_code, secondary_code,
                         start_index, end_index, pos_x, pos_y, sort_order, source, created_at)
SELECT p.id, p.annotation_version_id, 1, p.prop_code, p.text,
       (SELECT et.id FROM guideline_element_types et
         WHERE et.guideline_version_id = 1
           AND et.code = CASE WHEN p.primary_label = 'GM-C' THEN 'SM-C' ELSE p.primary_label END
                              COLLATE utf8mb4_unicode_ci),
       (SELECT et.id FROM guideline_element_types et
         WHERE et.guideline_version_id = 1
           AND et.code = p.secondary_label COLLATE utf8mb4_unicode_ci),
       CASE WHEN p.primary_label = 'GM-C' THEN 'SM-C' ELSE p.primary_label END COLLATE utf8mb4_unicode_ci,
       p.secondary_label COLLATE utf8mb4_unicode_ci,
       p.start_index, p.end_index, p.pos_x, p.pos_y, p.sort_order, 'ANNOTATOR', p.created_at
FROM argument_annotator.propositions p
JOIN annotation_versions av ON av.id = p.annotation_version_id AND av.stage = 'PROPOSITION'
JOIN documents d ON d.id = av.task_document_id
WHERE p.start_index IS NOT NULL AND p.end_index IS NOT NULL
  AND p.start_index >= 0 AND p.end_index > p.start_index
  AND p.end_index <= d.text_length_utf16
  AND NOT EXISTS (SELECT 1 FROM propositions t WHERE t.id = p.id);

-- 段尾校验：旧命题中索引合法者全部迁入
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
  (SELECT COUNT(*) FROM propositions t
    WHERE t.id IN (SELECT p.id FROM argument_annotator.propositions p
                     JOIN argument_annotator.annotation_versions o ON o.id = p.annotation_version_id
                     JOIN argument_annotator.tasks ot ON ot.id = o.task_id
                     JOIN documents d ON d.id = ot.id
                    WHERE ot.is_created = 1 AND ot.source_text IS NOT NULL AND ot.source_text <> ''
                      AND p.start_index IS NOT NULL AND p.end_index IS NOT NULL
                      AND p.start_index >= 0 AND p.end_index > p.start_index
                      AND p.end_index <= d.text_length_utf16))
  = (SELECT COUNT(*) FROM argument_annotator.propositions p
       JOIN argument_annotator.annotation_versions o ON o.id = p.annotation_version_id
       JOIN argument_annotator.tasks ot ON ot.id = o.task_id
       JOIN documents d ON d.id = ot.id
      WHERE ot.is_created = 1 AND ot.source_text IS NOT NULL AND ot.source_text <> ''
        AND p.start_index IS NOT NULL AND p.end_index IS NOT NULL
        AND p.start_index >= 0 AND p.end_index > p.start_index
        AND p.end_index <= d.text_length_utf16),
  '04_props: 旧命题（索引合法者）未全部迁入目标 propositions');

DROP PROCEDURE laas_assert;
