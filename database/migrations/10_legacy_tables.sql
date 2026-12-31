-- ============================================================
-- 迁移段 10：旧表原行只读副本（labels_legacy / teaching_practices_legacy）
-- 依赖：09_audit_logs.sql；前置段：无（可独立重跑）
-- 规则（Q-DB-07 / DB-Q1 #3）：
--   · 旧 labels 10 行 → 目标库 labels_legacy 只读保留（不进入 guideline_element_types，
--     后者由 schema_v2.sql 种子提供 v1.2 的 12 个要素类型）
--   · 旧 teaching_practices 原行 → teaching_practices_legacy 只读保留（P4 另建 teaching_*）
--   · 旧库 argument_annotator 不改动、不删表
--   · *_legacy 表不属附录 B 28 表，由迁移段在目标库创建（CREATE TABLE IF NOT EXISTS）
-- 可重入：CREATE TABLE IF NOT EXISTS + NOT EXISTS(主键)；二次执行 0 新增
-- 旧库：只读 SELECT
-- 回滚：DROP TABLE labels_legacy, teaching_practices_legacy
-- ============================================================

CREATE TABLE IF NOT EXISTS labels_legacy (
  id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(16) NULL,
  name VARCHAR(64) NULL,
  parent_code VARCHAR(16) NULL,
  level VARCHAR(16) NULL,
  sort_order INT NULL,
  enabled TINYINT(1) NULL,
  created_at DATETIME NULL,
  archived_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='旧 labels 原行只读副本（不属附录 B 28 表；v1.2 要素类型见 guideline_element_types 种子）';

CREATE TABLE IF NOT EXISTS teaching_practices_legacy (
  id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(128) NULL,
  description TEXT NULL,
  source_text MEDIUMTEXT NULL,
  standard_annotation_json JSON NULL,
  published_by BIGINT UNSIGNED NULL,
  published_at DATETIME NULL,
  archived_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='旧 teaching_practices 原行只读副本（P4 另建 teaching_* 独立物理表）';

INSERT INTO labels_legacy (id, code, name, parent_code, level, sort_order, enabled, created_at)
SELECT l.id, l.code, l.name, l.parent_code, CAST(l.level AS CHAR(16)), l.sort_order, l.enabled, l.created_at
FROM argument_annotator.labels l
WHERE NOT EXISTS (SELECT 1 FROM labels_legacy t WHERE t.id = l.id);

INSERT INTO teaching_practices_legacy (id, title, description, source_text, standard_annotation_json,
                                       published_by, published_at)
SELECT p.id, p.title, p.description, p.source_text, p.standard_annotation_json,
       (SELECT u.id FROM users u WHERE u.id = p.published_by), p.published_at
FROM argument_annotator.teaching_practices p
WHERE NOT EXISTS (SELECT 1 FROM teaching_practices_legacy t WHERE t.id = p.id);

-- 段尾校验：旧表行数 = legacy 副本行数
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
  (SELECT COUNT(*) FROM labels_legacy) = (SELECT COUNT(*) FROM argument_annotator.labels),
  '10_legacy_tables: labels_legacy 行数 ≠ 旧 labels 行数');

CALL laas_assert(
  (SELECT COUNT(*) FROM teaching_practices_legacy) = (SELECT COUNT(*) FROM argument_annotator.teaching_practices),
  '10_legacy_tables: teaching_practices_legacy 行数 ≠ 旧 teaching_practices 行数');

DROP PROCEDURE laas_assert;
