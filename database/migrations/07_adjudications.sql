-- ============================================================
-- 迁移段 07：旧裁定 → adjudications（拆 2 行 SUBMITTED，共享 legacy_decisions_json）
-- 依赖：06_relations.sql；前置段：05/06（需 FORM 唯一命题集/唯一关系集）
-- 规则（Q-DB-03 / BL-4）：
--   · 有效旧行（final_annotation_version_id 可解析且已迁入，且该文书已有 FORM 命题集与
--     FORM 关系集）拆 2 行，均 status='SUBMITTED'、round_no=1：
--       PROPOSITION 行 id = 旧 id，填 unique_proposition_set_id
--       RELATION 行   id = 100000 + 旧 id，填 unique_proposition_set_id + unique_relation_set_id
--     两行共享 legacy_decisions_json = {labelDecision, relationDecision, decisions}
--     （只读存档，不伪造 adjudication_items/理由 —— chk_item_reason 要求理由≥10 字）
--   · 无效旧行（final 为空/不可解析、无 FORM 集、同一文书重复旧裁定 rn>1、裁定人不存在）
--     整条归档 adjudications_legacy 并计数
--   · decided_at → submitted_at；adjudicator_id 保留
-- 可重入：NOT EXISTS(主键)；二次执行 0 新增
-- 旧库：只读 SELECT
-- 回滚：DELETE FROM adjudications WHERE id >= 100000 OR legacy_decisions_json IS NOT NULL；
--       DROP TABLE adjudications_legacy
-- ============================================================

CREATE TABLE IF NOT EXISTS adjudications_legacy (
  id BIGINT UNSIGNED NOT NULL,
  task_id BIGINT UNSIGNED NULL,
  adjudicator_id BIGINT UNSIGNED NULL,
  label_decision VARCHAR(64) NULL,
  relation_decision VARCHAR(128) NULL,
  decisions_json JSON NULL,
  final_annotation_version_id BIGINT UNSIGNED NULL,
  decided_at DATETIME NULL,
  legacy_reason VARCHAR(255) NULL,
  archived_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='旧 adjudications 归档（无效/重复行，只读；不属附录 B 28 表）';

-- 7.1 有效旧行解析（每文书只取最小旧 id 一行，其余按重复归档）
DROP TEMPORARY TABLE IF EXISTS tmp_mig_adj;
CREATE TEMPORARY TABLE tmp_mig_adj (
  adj_id         BIGINT UNSIGNED NOT NULL,
  task_id        BIGINT UNSIGNED NOT NULL,
  adjudicator_id BIGINT UNSIGNED NOT NULL,
  ups_id         BIGINT UNSIGNED NOT NULL,
  urs_id         BIGINT UNSIGNED NOT NULL,
  decisions_json JSON NULL,
  legacy_json    JSON NOT NULL,
  decided_at     DATETIME NULL,
  rn             INT NOT NULL,
  PRIMARY KEY (adj_id)
);

INSERT INTO tmp_mig_adj (adj_id, task_id, adjudicator_id, ups_id, urs_id, decisions_json,
                         legacy_json, decided_at, rn)
SELECT a.id, a.task_id, a.adjudicator_id, s_ups.id, s_urs.id, a.decisions_json,
       JSON_OBJECT('labelDecision', a.label_decision,
                   'relationDecision', a.relation_decision,
                   'decisions', a.decisions_json),
       a.decided_at,
       ROW_NUMBER() OVER (PARTITION BY a.task_id ORDER BY a.id)
FROM argument_annotator.adjudications a
JOIN task_documents td ON td.id = a.task_id
JOIN users u ON u.id = a.adjudicator_id
JOIN unique_proposition_sets s_ups ON s_ups.task_document_id = a.task_id AND s_ups.status = 'FORMED'
JOIN unique_relation_sets   s_urs ON s_urs.task_document_id = a.task_id AND s_urs.status = 'FORMED'
WHERE a.final_annotation_version_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM annotation_versions av
               WHERE av.id = a.final_annotation_version_id AND av.stage = 'PROPOSITION');

-- 7.2 PROPOSITION 行（沿用旧 id）
INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status,
                           unique_proposition_set_id, unique_relation_set_id, declare_no_relation,
                           no_relation_reason, based_on_version_ids, legacy_decisions_json,
                           submitted_at, version)
SELECT a.adj_id, a.task_id, 'PROPOSITION', 1, a.adjudicator_id, 'SUBMITTED',
       a.ups_id, NULL, 0, NULL, NULL, a.legacy_json, a.decided_at, 1
FROM tmp_mig_adj a
WHERE a.rn = 1
  AND NOT EXISTS (SELECT 1 FROM adjudications t WHERE t.id = a.adj_id);

-- 7.3 RELATION 行（id = 100000 + 旧 id；同时填两个唯一集，满足 chk_adj_submitted）
INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status,
                           unique_proposition_set_id, unique_relation_set_id, declare_no_relation,
                           no_relation_reason, based_on_version_ids, legacy_decisions_json,
                           submitted_at, version)
SELECT 100000 + a.adj_id, a.task_id, 'RELATION', 1, a.adjudicator_id, 'SUBMITTED',
       a.ups_id, a.urs_id, 0, NULL, NULL, a.legacy_json, a.decided_at, 1
FROM tmp_mig_adj a
WHERE a.rn = 1
  AND NOT EXISTS (SELECT 1 FROM adjudications t WHERE t.id = 100000 + a.adj_id);

-- 7.4 归档无效/重复旧行
INSERT INTO adjudications_legacy (id, task_id, adjudicator_id, label_decision, relation_decision,
                                  decisions_json, final_annotation_version_id, decided_at, legacy_reason)
SELECT a.id, a.task_id, a.adjudicator_id, a.label_decision, a.relation_decision, a.decisions_json,
       a.final_annotation_version_id, a.decided_at,
       CASE
         WHEN a.final_annotation_version_id IS NULL THEN 'NO_FINAL_VERSION'
         WHEN NOT EXISTS (SELECT 1 FROM annotation_versions av
                           WHERE av.id = a.final_annotation_version_id AND av.stage = 'PROPOSITION')
           THEN 'FINAL_VERSION_NOT_MIGRATED'
         WHEN NOT EXISTS (SELECT 1 FROM unique_proposition_sets s
                           WHERE s.task_document_id = a.task_id AND s.status = 'FORMED')
           THEN 'NO_FORM_PROPOSITION_SET'
         WHEN NOT EXISTS (SELECT 1 FROM unique_relation_sets s
                           WHERE s.task_document_id = a.task_id AND s.status = 'FORMED')
           THEN 'NO_FORM_RELATION_SET'
         WHEN NOT EXISTS (SELECT 1 FROM users u WHERE u.id = a.adjudicator_id)
           THEN 'ADJUDICATOR_MISSING'
         ELSE 'DUPLICATE_ADJUDICATION'
       END
FROM argument_annotator.adjudications a
JOIN task_documents td ON td.id = a.task_id
WHERE NOT EXISTS (SELECT 1 FROM tmp_mig_adj x WHERE x.adj_id = a.id AND x.rn = 1)
  AND NOT EXISTS (SELECT 1 FROM adjudications_legacy l WHERE l.id = a.id);

-- 段尾校验：旧裁定行数 = 有效×2 + 归档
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
  (SELECT COUNT(*) FROM argument_annotator.adjudications a
     JOIN task_documents td ON td.id = a.task_id)
  = (SELECT COUNT(*) FROM adjudications t WHERE t.legacy_decisions_json IS NOT NULL) DIV 2
    + (SELECT COUNT(*) FROM adjudications_legacy),
  '07_adjudications: 旧裁定行数 ≠ 有效旧行(新 legacy 拆分行/2) + adjudications_legacy（存在丢行）');

CALL laas_assert(
  (SELECT COUNT(*) FROM adjudications WHERE legacy_decisions_json IS NOT NULL) % 2 = 0,
  '07_adjudications: legacy 拆分行数不是 2 的倍数');

DROP PROCEDURE laas_assert;
DROP TEMPORARY TABLE IF EXISTS tmp_mig_adj;
