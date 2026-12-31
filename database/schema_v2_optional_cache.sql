-- ============================================================
-- 可选缓存表 granularity_comparisons（附录 B 第 28 张表；默认不建，P4 启用）
-- 用法：先执行 database/schema_v2.sql（默认 27 表），再在目标库上下文中执行本文件 → 28 表
--   mysql ... <db> < database/schema_v2_optional_cache.sql
-- 内容与 database/schema_v2.sql 末段注释块逐字一致（仅 1 条 CREATE TABLE，
-- 不含 CREATE DATABASE/USE/SET，便于测试引导把库名放在命令行参数上传入）。
-- 显式 COLLATE=utf8mb4_unicode_ci（Q-DB-07/BL-5 G7）。
-- ============================================================
CREATE TABLE granularity_comparisons (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_document_id BIGINT UNSIGNED NOT NULL,
  stage ENUM('PROPOSITION_STRUCTURE','RELATION_STRUCTURE') NOT NULL,
  base_version_id BIGINT UNSIGNED NOT NULL,
  other_version_id BIGINT UNSIGNED NOT NULL,
  algorithm_version VARCHAR(16) NOT NULL,
  weights_json JSON NOT NULL COMMENT '实际使用有效权重+sourceWeights',
  diff_percent DECIMAL(5,2) NOT NULL,
  exceeded TINYINT(1) NOT NULL DEFAULT 0,
  detail_json JSON NULL,
  computed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_gc_pair (task_document_id, stage, base_version_id, other_version_id, algorithm_version),
  KEY idx_gc_td (task_document_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='颗粒度差异度可选缓存（仅参考，不参与校验；TBD-02 参数入库）';
