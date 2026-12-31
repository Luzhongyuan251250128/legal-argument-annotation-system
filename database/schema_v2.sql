-- ============================================================
-- LAAS 目标库 DDL + 唯一一份种子（设计文档 v1.1 附录 B 全量 DDL）
-- 唯一表结构真源（DB-Q1/DB-Q5）；默认 27 张表；第 28 张可选缓存表
-- granularity_comparisons 以注释块保留在文件末，启用时另执行
-- schema_v2_optional_cache.sql（27 → 28 表，P4）。
-- 依据：docs/specs/db-migration.md §1/§2/§6.3；附录 B D:774-952。
-- 约束口径：BIGINT UNSIGNED 主/外键；InnoDB；utf8mb4 + utf8mb4_unicode_ci（显式
--   COLLATE）；MySQL 8.0.16+（CHECK / STORED 生成列 / 复合外键 / 生成列唯一键）；
--   sql_mode 必须含 STRICT_TRANS_TABLES。
-- 本文件不含：关闭外键检查的 SET 语句、删库语句、视图/触发器/存储过程、
--   附录 B 之外的自定义列、*_legacy 归档表（由 database/migrations/ 归档段创建）。
-- 字符索引口径：start_index/end_index 为 UTF-16 码元闭开区间 [start,end)，
--   禁止用 CHAR_LENGTH/SUBSTRING 计算（D-11）；DDL 中的 CHAR_LENGTH(TRIM(...))
--   仅用于"理由去空白≥10 字"，与字符索引无关。
-- 测试引导：把字面量 argument_annotator_v2 全文替换为当前测试库名（本文件不含测试库名）。
-- 执行环境：MySQL 8.4.9 实测通过（目标 8.0.16+）。
-- 末段为唯一一份种子数据（admin #1、指南 v1.2 #1、要素类型 1-12、关系类型 1-5）。
-- ============================================================

CREATE DATABASE IF NOT EXISTS argument_annotator_v2
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;

USE argument_annotator_v2;

SET NAMES utf8mb4;

-- ============================================================
-- 1. 全量建表（27 张，按附录 B 外键依赖拓扑序）
-- ============================================================
CREATE TABLE users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(64) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(64) NOT NULL,
  email VARCHAR(128) NULL,
  phone VARCHAR(32) NULL,
  organization VARCHAR(128) NULL,
  roles JSON NOT NULL COMMENT 'admin/creator/annotator/adjudicator',
  teaching_role ENUM('teacher','student') NOT NULL DEFAULT 'student',
  status TINYINT(1) NOT NULL DEFAULT 1,
  can_export TINYINT(1) NOT NULL DEFAULT 0 COMMENT '管理员授予/收回 canExport，写 MEMBER_PERMISSION 审计（P2-05）',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_users_username (username),
  KEY idx_users_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户（现有 database/schema.sql:27-43 + can_export 列）';

CREATE TABLE documents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  doc_code VARCHAR(32) NOT NULL,
  title VARCHAR(255) NOT NULL,
  doc_type VARCHAR(16) NOT NULL DEFAULT 'TXT',
  case_type ENUM('ordinary','guiding','reference') NOT NULL DEFAULT 'ordinary',
  case_no VARCHAR(64) NULL,
  court VARCHAR(128) NULL,
  court_level VARCHAR(32) NULL,
  trial_level VARCHAR(32) NULL,
  cause VARCHAR(128) NULL,
  detail VARCHAR(255) NULL,
  source_text MEDIUMTEXT NOT NULL COMMENT '清洗后原文只读（BR-15）；reason_text 由 JS slice 派生不落库',
  text_length_utf16 INT UNSIGNED NOT NULL COMMENT 'Node source_text.length，UTF-16 码元数（D-11）',
  source_hash CHAR(64) NOT NULL,
  reason_start INT UNSIGNED NULL,
  reason_end INT UNSIGNED NULL,
  reason_status ENUM('AUTO','MANUAL','FAILED') NOT NULL DEFAULT 'AUTO',
  original_file_path VARCHAR(512) NULL,
  uploaded_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_documents_code (doc_code),
  UNIQUE KEY uk_documents_hash (source_hash),
  KEY idx_documents_uploader (uploaded_by, created_at),
  CONSTRAINT fk_documents_uploader FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_documents_reason CHECK (reason_start IS NULL OR reason_end IS NULL OR (reason_end > reason_start AND reason_end <= text_length_utf16))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文书数据池（BR-14/15/16；source_hash 唯一判重；字符索引 UTF-16 [start,end)）';

CREATE TABLE guideline_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  version_no VARCHAR(16) NOT NULL,
  status ENUM('PARSING','PENDING_CONFIRM','PUBLISHED','DISABLED') NOT NULL DEFAULT 'PENDING_CONFIRM',
  source_file_name VARCHAR(255) NOT NULL,
  source_hash CHAR(64) NOT NULL,
  source_path VARCHAR(512) NULL,
  imported_by BIGINT UNSIGNED NOT NULL,
  imported_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_by BIGINT UNSIGNED NULL,
  published_at DATETIME NULL,
  notes VARCHAR(500) NULL COMMENT '记录 v1.2 裁决依据',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_gv_version_no (version_no),
  CONSTRAINT fk_gv_importer FOREIGN KEY (imported_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_gv_pub CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='指南版本（A-09、BR-02）';

CREATE TABLE tasks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_code VARCHAR(32) NOT NULL,
  name VARCHAR(255) NOT NULL,
  guideline_version_id BIGINT UNSIGNED NOT NULL COMMENT '创建时锁定（BR-08）',
  expert_referral_enabled TINYINT(1) NOT NULL DEFAULT 0,
  expert_backfill_days SMALLINT UNSIGNED NOT NULL DEFAULT 7,
  status ENUM('DRAFT','PENDING_ANNOTATION','ANNOTATING','PENDING_PROPOSITION_ADJUDICATION','RELATION_ANNOTATING','PENDING_RELATION_ADJUDICATION','ADJUDICATED','EXPORTED','TERMINATED') NOT NULL DEFAULT 'DRAFT' COMMENT '任务 9 态投影缓存，唯一写入口 WorkflowPort.apply',
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tasks_code (task_code),
  UNIQUE KEY uk_tasks_id_gv (id, guideline_version_id),
  KEY idx_tasks_status (status),
  KEY idx_tasks_creator (created_by),
  CONSTRAINT fk_tasks_gv FOREIGN KEY (guideline_version_id) REFERENCES guideline_versions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_tasks_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='任务容器（D3；原文书/状态布尔字段已拆出）';

CREATE TABLE task_documents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_id BIGINT UNSIGNED NOT NULL,
  document_id BIGINT UNSIGNED NOT NULL,
  guideline_version_id BIGINT UNSIGNED NOT NULL COMMENT '冗余自 tasks，供类型链复合 FK',
  sequence_no SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  current_round INT UNSIGNED NOT NULL DEFAULT 1,
  doc_state ENUM('PENDING_ANNOTATION','PROPOSITION_ANNOTATING','PENDING_PROPOSITION_ADJUDICATION','PROPOSITION_ADJUDICATING','PROP_ADJ_SUSPENDED','RELATION_ANNOTATING','PENDING_RELATION_ADJUDICATION','RELATION_ADJUDICATING','ADJUDICATED','EXPORTED','TERMINATED') NOT NULL DEFAULT 'PENDING_ANNOTATION' COMMENT '文书 11 态，唯一写入口 WorkflowPort.apply',
  active_unique_prop_set_id BIGINT UNSIGNED NULL COMMENT '逻辑指针：当前生效 FORMED 唯一命题集',
  active_unique_rel_set_id BIGINT UNSIGNED NULL COMMENT '逻辑指针：当前生效 FORMED 唯一关系集',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_td_task_doc (task_id, document_id),
  UNIQUE KEY uk_td_task_seq (task_id, sequence_no),
  UNIQUE KEY uk_td_id_gv (id, guideline_version_id),
  KEY idx_td_document (document_id),
  KEY idx_td_doc_state (doc_state),
  KEY idx_td_active_ups (active_unique_prop_set_id),
  KEY idx_td_active_urs (active_unique_rel_set_id),
  CONSTRAINT fk_td_task FOREIGN KEY (task_id, guideline_version_id) REFERENCES tasks(id, guideline_version_id) ON DELETE CASCADE,
  CONSTRAINT fk_td_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='任务-文书（列名冻结 doc_state/current_round；无 snapshot_id）';

CREATE TABLE task_document_members (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_document_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  member_role ENUM('ANNOTATOR','ADJUDICATOR') NOT NULL,
  adjudicator_slot TINYINT GENERATED ALWAYS AS (IF(member_role='ADJUDICATOR',1,NULL)) STORED COMMENT '每文书恰 1 名裁定人（A-08）；生成列只读',
  assigned_by BIGINT UNSIGNED NULL,
  assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tdm_td_user (task_document_id, user_id),
  UNIQUE KEY uk_tdm_one_adjudicator (task_document_id, adjudicator_slot),
  KEY idx_tdm_user (user_id),
  CONSTRAINT fk_tdm_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE CASCADE,
  CONSTRAINT fk_tdm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_tdm_assigned_by FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文书人员分配（UNIQUE(td,user) 守 BR-50；硬删除+审计；有 FROZEN/SUBMITTED 数据者不可移除/改派）';

CREATE TABLE unique_proposition_sets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_document_id BIGINT UNSIGNED NOT NULL,
  guideline_version_id BIGINT UNSIGNED NOT NULL,
  round_no INT UNSIGNED NOT NULL DEFAULT 1,
  revision_no INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '关系裁定中修订唯一命题集时 +1（BR-82）',
  status ENUM('FORMED','SUPERSEDED') NOT NULL DEFAULT 'FORMED',
  supersedes_set_id BIGINT UNSIGNED NULL COMMENT '被本修订取代的上一版',
  based_on_version_ids JSON NOT NULL,
  formed_flag TINYINT GENERATED ALWAYS AS (IF(status='FORMED',1,NULL)) STORED COMMENT '生成列，只可 SELECT 断言，不可插入/更新',
  formed_by BIGINT UNSIGNED NOT NULL,
  formed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_ups_round_rev (task_document_id, round_no, revision_no),
  UNIQUE KEY uk_ups_formed (task_document_id, formed_flag),
  UNIQUE KEY uk_ups_id_gv (id, guideline_version_id),
  KEY idx_ups_supersedes (supersedes_set_id),
  CONSTRAINT fk_ups_td FOREIGN KEY (task_document_id, guideline_version_id) REFERENCES task_documents(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ups_supersedes FOREIGN KEY (supersedes_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ups_formed_by FOREIGN KEY (formed_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_ups_rev CHECK (round_no >= 1 AND revision_no >= 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='唯一命题集（仅 FORM/SUPERSEDED；每文书至多一个 FORM）';

CREATE TABLE guideline_element_types (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  guideline_version_id BIGINT UNSIGNED NOT NULL,
  code VARCHAR(16) NOT NULL,
  name VARCHAR(64) NOT NULL,
  parent_code VARCHAR(16) NULL,
  level ENUM('primary','secondary','non_proposition') NOT NULL,
  annotation_enabled TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'IS/Non=0（BR-26）',
  definition TEXT NULL,
  marker_expression VARCHAR(255) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uk_get_ver_code (guideline_version_id, code),
  UNIQUE KEY uk_get_ver_id (guideline_version_id, id),
  CONSTRAINT fk_get_gv FOREIGN KEY (guideline_version_id) REFERENCES guideline_versions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_get_parent FOREIGN KEY (guideline_version_id, parent_code) REFERENCES guideline_element_types(guideline_version_id, code) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='命题/要素类型（唯一键名冻结 uk_get_ver_code/uk_get_ver_id；复合 FK 被引用键按 (guideline_version_id,id)）';

CREATE TABLE unique_propositions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  unique_proposition_set_id BIGINT UNSIGNED NOT NULL,
  guideline_version_id BIGINT UNSIGNED NOT NULL,
  prop_code VARCHAR(16) NOT NULL COMMENT '跨修订稳定：KEPT/RELABELED/MERGED 保留来源 code；新增用递增新 code；展示顺序按 start_index',
  text TEXT NOT NULL,
  primary_type_id BIGINT UNSIGNED NULL,
  secondary_type_id BIGINT UNSIGNED NULL,
  primary_code VARCHAR(16) NULL COMMENT '冗余 code 仅导出/快照展示',
  secondary_code VARCHAR(16) NULL,
  start_index INT UNSIGNED NOT NULL COMMENT 'UTF-16 码元 [start,end)',
  end_index INT UNSIGNED NOT NULL,
  pos_x DECIMAL(5,2) NULL,
  pos_y DECIMAL(5,2) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  provenance ENUM('ADOPTED','RELABELED','MERGED','NEW_BY_ADJUDICATOR') NOT NULL DEFAULT 'ADOPTED',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_up_code (unique_proposition_set_id, prop_code),
  UNIQUE KEY uk_up_id_set (id, unique_proposition_set_id),
  KEY idx_up_range (unique_proposition_set_id, start_index, end_index),
  CONSTRAINT fk_up_set FOREIGN KEY (unique_proposition_set_id, guideline_version_id) REFERENCES unique_proposition_sets(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_up_type_primary FOREIGN KEY (guideline_version_id, primary_type_id) REFERENCES guideline_element_types(guideline_version_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_up_type_secondary FOREIGN KEY (guideline_version_id, secondary_type_id) REFERENCES guideline_element_types(guideline_version_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_up_range CHECK (end_index > start_index)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='唯一命题（关系端点唯一合法域；不重叠由 FinalSetBuilder/OverlapPolicy 事务内校验；provenance 只留一套）';

CREATE TABLE annotation_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_document_id BIGINT UNSIGNED NOT NULL,
  guideline_version_id BIGINT UNSIGNED NOT NULL,
  annotator_id BIGINT UNSIGNED NOT NULL,
  stage ENUM('PROPOSITION','RELATION') NOT NULL,
  round_no INT UNSIGNED NOT NULL DEFAULT 1,
  version_no INT UNSIGNED NOT NULL DEFAULT 1,
  status ENUM('DRAFT','SUBMITTED','FROZEN','SUPERSEDED') NOT NULL DEFAULT 'DRAFT' COMMENT 'PROPOSITION: DRAFT→FROZEN；RELATION: DRAFT→SUBMITTED',
  unique_proposition_set_id BIGINT UNSIGNED NULL COMMENT 'RELATION 阶段必填：关系版本基线唯一命题集（D2）',
  submitted_at DATETIME NULL,
  frozen_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_av_version (task_document_id, annotator_id, stage, round_no, version_no),
  UNIQUE KEY uk_av_id_gv (id, guideline_version_id),
  UNIQUE KEY uk_av_id_ups (id, unique_proposition_set_id),
  KEY idx_av_td_stage_status (task_document_id, stage, status),
  CONSTRAINT fk_av_td FOREIGN KEY (task_document_id, guideline_version_id) REFERENCES task_documents(id, guideline_version_id) ON DELETE CASCADE,
  CONSTRAINT fk_av_user FOREIGN KEY (annotator_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_av_ups FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT,
  CONSTRAINT chk_av_stage_status CHECK ((stage='PROPOSITION' AND status IN ('DRAFT','FROZEN','SUPERSEDED')) OR (stage='RELATION' AND status IN ('DRAFT','SUBMITTED','SUPERSEDED'))),
  CONSTRAINT chk_av_relation_ups CHECK ((stage='PROPOSITION' AND unique_proposition_set_id IS NULL) OR (stage='RELATION' AND unique_proposition_set_id IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='标注版本（命题个人版/关系个人版；frozen_at 为冻结时间唯一列名）';

CREATE TABLE propositions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  annotation_version_id BIGINT UNSIGNED NOT NULL,
  guideline_version_id BIGINT UNSIGNED NOT NULL,
  prop_code VARCHAR(16) NOT NULL,
  text TEXT NOT NULL,
  primary_type_id BIGINT UNSIGNED NULL,
  secondary_type_id BIGINT UNSIGNED NULL,
  primary_code VARCHAR(16) NULL COMMENT '冗余 code',
  secondary_code VARCHAR(16) NULL,
  start_index INT UNSIGNED NOT NULL COMMENT 'UTF-16 码元 [start,end)',
  end_index INT UNSIGNED NOT NULL,
  pos_x DECIMAL(5,2) NULL,
  pos_y DECIMAL(5,2) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  source ENUM('ANNOTATOR','ADJUDICATOR_SUPPLEMENT') NOT NULL DEFAULT 'ANNOTATOR' COMMENT 'BR-81 裁定人补充',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_prop_code (annotation_version_id, prop_code),
  KEY idx_prop_range (annotation_version_id, start_index, end_index),
  CONSTRAINT fk_prop_av FOREIGN KEY (annotation_version_id, guideline_version_id) REFERENCES annotation_versions(id, guideline_version_id) ON DELETE CASCADE,
  CONSTRAINT fk_prop_type_primary FOREIGN KEY (guideline_version_id, primary_type_id) REFERENCES guideline_element_types(guideline_version_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_prop_type_secondary FOREIGN KEY (guideline_version_id, secondary_type_id) REFERENCES guideline_element_types(guideline_version_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_prop_range CHECK (end_index > start_index)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='命题（个人命题版本内；类型来自所绑指南版本由 guideline_version_id 链+复合 FK 保证）';

CREATE TABLE guideline_relation_types (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  guideline_version_id BIGINT UNSIGNED NOT NULL,
  code CHAR(1) NOT NULL,
  name VARCHAR(32) NOT NULL,
  notation VARCHAR(64) NULL,
  diagram_feature VARCHAR(64) NULL,
  logic_meaning VARCHAR(255) NULL,
  min_arity TINYINT UNSIGNED NOT NULL DEFAULT 2,
  max_arity TINYINT UNSIGNED NULL,
  ordered TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'S/A=1；J/M/I=0',
  sort_order INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uk_grt_ver_code (guideline_version_id, code),
  UNIQUE KEY uk_grt_ver_id (guideline_version_id, id),
  CONSTRAINT fk_grt_gv FOREIGN KEY (guideline_version_id) REFERENCES guideline_versions(id) ON DELETE RESTRICT,
  CONSTRAINT chk_grt_code CHECK (code IN ('S','A','M','J','I'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='关系类型（唯一键名冻结 uk_grt_ver_code/uk_grt_ver_id）';

CREATE TABLE relations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  annotation_version_id BIGINT UNSIGNED NOT NULL,
  guideline_version_id BIGINT UNSIGNED NOT NULL,
  unique_proposition_set_id BIGINT UNSIGNED NOT NULL COMMENT '关系版本创建时基线唯一命题集（不随修订改变）',
  rel_code VARCHAR(16) NOT NULL,
  relation_type_id BIGINT UNSIGNED NOT NULL,
  type_code CHAR(1) NOT NULL COMMENT '冗余 S/A/M/J/I',
  dedup_key VARCHAR(255) NOT NULL COMMENT '版本内逻辑判重键：type + 竖线 + 端点 ref（命题用 prop_code，嵌套关系用 rel_code），S/A 有序，J/M/I 端点排序；示例见 §5.2',
  status ENUM('ACTIVE','PENDING_RELABEL','PENDING_TIE','REJECTED') NOT NULL DEFAULT 'ACTIVE',
  status_reason VARCHAR(500) NULL,
  active_dedup_key VARCHAR(255) GENERATED ALWAYS AS (IF(status='ACTIVE', dedup_key, NULL)) STORED COMMENT '生成列：仅 ACTIVE 参与唯一',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_rel_code (annotation_version_id, rel_code),
  UNIQUE KEY uk_rel_active_dedup (annotation_version_id, active_dedup_key),
  UNIQUE KEY uk_rel_id_av_ups (id, annotation_version_id, unique_proposition_set_id),
  KEY idx_rel_ups_status (unique_proposition_set_id, status),
  KEY idx_rel_av_status (annotation_version_id, status),
  CONSTRAINT fk_rel_av FOREIGN KEY (annotation_version_id, guideline_version_id) REFERENCES annotation_versions(id, guideline_version_id) ON DELETE CASCADE,
  CONSTRAINT fk_rel_av_ups FOREIGN KEY (annotation_version_id, unique_proposition_set_id) REFERENCES annotation_versions(id, unique_proposition_set_id) ON DELETE CASCADE,
  CONSTRAINT fk_rel_type FOREIGN KEY (guideline_version_id, relation_type_id) REFERENCES guideline_relation_types(guideline_version_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_rel_type_code CHECK (type_code IN ('S','A','M','J','I'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='个人关系（无 endpoints JSON/expression；status 4 值；active_dedup_key 仅 ACTIVE 唯一；REJECTED 由裁定清零写入）';

CREATE TABLE relation_endpoints (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  relation_id BIGINT UNSIGNED NOT NULL,
  annotation_version_id BIGINT UNSIGNED NOT NULL,
  unique_proposition_set_id BIGINT UNSIGNED NOT NULL COMMENT '冗余基线（=创建时唯一命题集，修订时不变，保证旧端点 FK 仍有效）',
  ordinal TINYINT UNSIGNED NOT NULL COMMENT '0 起：S/A 0=SOURCE,1=TARGET；J/M/I 0..n-1',
  endpoint_role ENUM('SOURCE','TARGET','MEMBER') NOT NULL,
  endpoint_type ENUM('PROPOSITION','RELATION') NOT NULL,
  proposition_id BIGINT UNSIGNED NULL COMMENT 'FK→unique_propositions(id)',
  child_relation_id BIGINT UNSIGNED NULL COMMENT '嵌套子关系（同版本同基线）',
  PRIMARY KEY (id),
  UNIQUE KEY uk_re_ordinal (relation_id, ordinal),
  UNIQUE KEY uk_re_prop (relation_id, proposition_id),
  UNIQUE KEY uk_re_child (relation_id, child_relation_id),
  KEY idx_re_prop_baseline (proposition_id, unique_proposition_set_id),
  KEY idx_re_child_ver (child_relation_id, annotation_version_id, unique_proposition_set_id),
  KEY idx_re_av_baseline (annotation_version_id, unique_proposition_set_id),
  CONSTRAINT fk_re_relation FOREIGN KEY (relation_id, annotation_version_id, unique_proposition_set_id) REFERENCES relations(id, annotation_version_id, unique_proposition_set_id) ON DELETE CASCADE,
  CONSTRAINT fk_re_prop FOREIGN KEY (proposition_id, unique_proposition_set_id) REFERENCES unique_propositions(id, unique_proposition_set_id) ON DELETE RESTRICT,
  CONSTRAINT fk_re_child FOREIGN KEY (child_relation_id, annotation_version_id, unique_proposition_set_id) REFERENCES relations(id, annotation_version_id, unique_proposition_set_id) ON DELETE RESTRICT,
  CONSTRAINT chk_re_kind CHECK ((endpoint_type='PROPOSITION' AND proposition_id IS NOT NULL AND child_relation_id IS NULL) OR (endpoint_type='RELATION' AND proposition_id IS NULL AND child_relation_id IS NOT NULL)),
  CONSTRAINT chk_re_role CHECK ((endpoint_role='SOURCE' AND ordinal=0) OR (endpoint_role='TARGET' AND ordinal=1) OR (endpoint_role='MEMBER' AND ordinal>=0)),
  CONSTRAINT chk_re_noself CHECK (child_relation_id IS NULL OR child_relation_id <> relation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='个人关系端点（A-04：FK→unique_propositions；修订不修改本表，重绑覆盖存 adjudication_items）';

CREATE TABLE unique_relation_sets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_document_id BIGINT UNSIGNED NOT NULL,
  guideline_version_id BIGINT UNSIGNED NOT NULL,
  round_no INT UNSIGNED NOT NULL DEFAULT 1,
  revision_no INT UNSIGNED NOT NULL DEFAULT 1,
  unique_proposition_set_id BIGINT UNSIGNED NOT NULL COMMENT '最终采用的唯一命题集（当前 FORMED，可为新修订）',
  status ENUM('FORMED','SUPERSEDED') NOT NULL DEFAULT 'FORMED',
  declare_no_relation TINYINT(1) NOT NULL DEFAULT 0,
  no_relation_reason VARCHAR(500) NULL,
  based_on_version_ids JSON NOT NULL,
  formed_flag TINYINT GENERATED ALWAYS AS (IF(status='FORMED',1,NULL)) STORED,
  formed_by BIGINT UNSIGNED NOT NULL,
  formed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_urs_round_rev (task_document_id, round_no, revision_no),
  UNIQUE KEY uk_urs_formed (task_document_id, formed_flag),
  UNIQUE KEY uk_urs_id_gv (id, guideline_version_id),
  UNIQUE KEY uk_urs_id_ups (id, unique_proposition_set_id),
  CONSTRAINT fk_urs_td FOREIGN KEY (task_document_id, guideline_version_id) REFERENCES task_documents(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_urs_ups FOREIGN KEY (unique_proposition_set_id, guideline_version_id) REFERENCES unique_proposition_sets(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_urs_formed_by FOREIGN KEY (formed_by) REFERENCES users(id) ON DELETE RESTRICT,
  -- 注意：下列 CHAR_LENGTH 仅用于“无关系声明理由去空白≥10 字”（UC-12 6b），不用于字符索引；字符索引一律 UTF-16 码元（D-11）
  CONSTRAINT chk_urs_empty_reason CHECK (declare_no_relation = 0 OR (no_relation_reason IS NOT NULL AND CHAR_LENGTH(TRIM(no_relation_reason)) >= 10))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='唯一关系集头（A-03/A-07；无 DRAFT；空关系显式声明）';

CREATE TABLE unique_relations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  unique_relation_set_id BIGINT UNSIGNED NOT NULL,
  guideline_version_id BIGINT UNSIGNED NOT NULL,
  unique_proposition_set_id BIGINT UNSIGNED NOT NULL COMMENT '= unique_relation_sets.unique_proposition_set_id（当前基线的最终集）',
  rel_code VARCHAR(16) NOT NULL,
  relation_type_id BIGINT UNSIGNED NOT NULL,
  type_code CHAR(1) NOT NULL,
  dedup_key VARCHAR(255) NOT NULL COMMENT '最终键（同一逻辑格式）',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_ur_code (unique_relation_set_id, rel_code),
  UNIQUE KEY uk_ur_dedup (unique_relation_set_id, dedup_key),
  UNIQUE KEY uk_ur_id_set (id, unique_relation_set_id),
  UNIQUE KEY uk_ur_id_baseline (id, unique_proposition_set_id),
  CONSTRAINT fk_ur_set FOREIGN KEY (unique_relation_set_id, guideline_version_id) REFERENCES unique_relation_sets(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ur_set_base FOREIGN KEY (unique_relation_set_id, unique_proposition_set_id) REFERENCES unique_relation_sets(id, unique_proposition_set_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ur_type FOREIGN KEY (guideline_version_id, relation_type_id) REFERENCES guideline_relation_types(guideline_version_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_ur_type_code CHECK (type_code IN ('S','A','M','J','I'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='唯一关系（最终集；全部端点按当前 FORM 唯一命题集解析后落库）';

CREATE TABLE unique_relation_endpoints (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  unique_relation_id BIGINT UNSIGNED NOT NULL,
  unique_relation_set_id BIGINT UNSIGNED NOT NULL,
  baseline_prop_set_id BIGINT UNSIGNED NOT NULL COMMENT '= unique_relation_sets.unique_proposition_set_id（当前集）',
  ordinal TINYINT UNSIGNED NOT NULL,
  endpoint_role ENUM('SOURCE','TARGET','MEMBER') NOT NULL,
  endpoint_type ENUM('UNIQUE_PROPOSITION','UNIQUE_RELATION') NOT NULL,
  unique_proposition_id BIGINT UNSIGNED NULL COMMENT 'FK→unique_propositions(id)（列名冻结）',
  child_unique_relation_id BIGINT UNSIGNED NULL COMMENT 'FK→unique_relations(id)（列名冻结）',
  PRIMARY KEY (id),
  UNIQUE KEY uk_ure_ordinal (unique_relation_id, ordinal),
  UNIQUE KEY uk_ure_prop (unique_relation_id, unique_proposition_id),
  UNIQUE KEY uk_ure_child (unique_relation_id, child_unique_relation_id),
  KEY idx_ure_parent_set (unique_relation_id, unique_relation_set_id),
  KEY idx_ure_parent_base (unique_relation_id, baseline_prop_set_id),
  KEY idx_ure_prop_base (unique_proposition_id, baseline_prop_set_id),
  KEY idx_ure_child_set (child_unique_relation_id, unique_relation_set_id),
  KEY idx_ure_set_base (unique_relation_set_id, baseline_prop_set_id),
  CONSTRAINT fk_ure_parent_set FOREIGN KEY (unique_relation_id, unique_relation_set_id) REFERENCES unique_relations(id, unique_relation_set_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ure_parent_base FOREIGN KEY (unique_relation_id, baseline_prop_set_id) REFERENCES unique_relations(id, unique_proposition_set_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ure_set_base FOREIGN KEY (unique_relation_set_id, baseline_prop_set_id) REFERENCES unique_relation_sets(id, unique_proposition_set_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ure_prop FOREIGN KEY (unique_proposition_id, baseline_prop_set_id) REFERENCES unique_propositions(id, unique_proposition_set_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ure_child FOREIGN KEY (child_unique_relation_id, unique_relation_set_id) REFERENCES unique_relations(id, unique_relation_set_id) ON DELETE RESTRICT,
  CONSTRAINT chk_ure_kind CHECK ((endpoint_type='UNIQUE_PROPOSITION' AND unique_proposition_id IS NOT NULL AND child_unique_relation_id IS NULL) OR (endpoint_type='UNIQUE_RELATION' AND unique_proposition_id IS NULL AND child_unique_relation_id IS NOT NULL)),
  CONSTRAINT chk_ure_role CHECK ((endpoint_role='SOURCE' AND ordinal=0) OR (endpoint_role='TARGET' AND ordinal=1) OR (endpoint_role='MEMBER' AND ordinal>=0)),
  CONSTRAINT chk_ure_noself CHECK (child_unique_relation_id IS NULL OR child_unique_relation_id <> unique_relation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='唯一关系端点（列名冻结 unique_proposition_id/child_unique_relation_id/baseline_prop_set_id；复合 FK 锁定当前集）';

CREATE TABLE unique_proposition_revisions (
  revision_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '主键，文档记号 #rev；即 R5 建议的 revision_id',
  task_document_id BIGINT UNSIGNED NOT NULL,
  from_prop_set_id BIGINT UNSIGNED NOT NULL,
  to_prop_set_id BIGINT UNSIGNED NOT NULL,
  from_proposition_id BIGINT UNSIGNED NOT NULL,
  to_proposition_id BIGINT UNSIGNED NULL COMMENT 'NULL=删除/无对应',
  action ENUM('KEPT','RELABELED','MERGED','REMOVED') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (revision_id),
  UNIQUE KEY uk_upr_from (from_prop_set_id, from_proposition_id),
  KEY idx_upr_to_set (to_prop_set_id, to_proposition_id),
  KEY idx_upr_task_doc (task_document_id),
  KEY idx_upr_from_prop (from_proposition_id),
  KEY idx_upr_to_prop (to_proposition_id),
  CONSTRAINT fk_upr_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE RESTRICT,
  CONSTRAINT fk_upr_from_set FOREIGN KEY (from_prop_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT,
  CONSTRAINT fk_upr_to_set FOREIGN KEY (to_prop_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT,
  CONSTRAINT fk_upr_from_prop FOREIGN KEY (from_proposition_id) REFERENCES unique_propositions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_upr_to_prop FOREIGN KEY (to_proposition_id) REFERENCES unique_propositions(id) ON DELETE RESTRICT,
  CONSTRAINT chk_upr_set CHECK (from_prop_set_id <> to_prop_set_id),
  CONSTRAINT chk_upr_action CHECK ((action='REMOVED' AND to_proposition_id IS NULL) OR (action IN ('KEPT','RELABELED','MERGED') AND to_proposition_id IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='BR-82 修订映射（旧唯一命题→新唯一命题；每个 from_prop_set 每旧命题唯一一行，合并可多对一）';

CREATE TABLE adjudications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_document_id BIGINT UNSIGNED NOT NULL,
  stage ENUM('PROPOSITION','RELATION') NOT NULL,
  round_no INT UNSIGNED NOT NULL DEFAULT 1,
  adjudicator_id BIGINT UNSIGNED NOT NULL,
  status ENUM('DRAFT','SUBMITTED','SUSPENDED','SUPERSEDED') NOT NULL DEFAULT 'DRAFT',
  unique_proposition_set_id BIGINT UNSIGNED NULL COMMENT '关系裁定：当前基线 FORM 唯一命题集；命题裁定提交后回填产出集',
  unique_relation_set_id BIGINT UNSIGNED NULL COMMENT '关系裁定提交后回填',
  declare_no_relation TINYINT(1) NOT NULL DEFAULT 0,
  no_relation_reason VARCHAR(500) NULL,
  based_on_version_ids JSON NULL,
  legacy_decisions_json JSON NULL COMMENT 'A-16 旧 decisions_json 只读存档',
  submitted_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_adj_round (task_document_id, stage, round_no),
  KEY idx_adj_urs (unique_relation_set_id),
  KEY idx_adj_ups (unique_proposition_set_id),
  CONSTRAINT fk_adj_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE CASCADE,
  CONSTRAINT fk_adj_user FOREIGN KEY (adjudicator_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_adj_ups FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT,
  CONSTRAINT fk_adj_urs FOREIGN KEY (unique_relation_set_id) REFERENCES unique_relation_sets(id) ON DELETE RESTRICT,
  CONSTRAINT chk_adj_submitted CHECK (status <> 'SUBMITTED' OR (stage='PROPOSITION' AND unique_proposition_set_id IS NOT NULL) OR (stage='RELATION' AND unique_proposition_set_id IS NOT NULL AND unique_relation_set_id IS NOT NULL)),
  -- 注意：下列 CHAR_LENGTH 仅用于“无关系声明理由去空白≥10 字”（UC-12 6b），不用于字符索引（D-11）
  CONSTRAINT chk_adj_empty_reason CHECK (declare_no_relation = 0 OR (no_relation_reason IS NOT NULL AND CHAR_LENGTH(TRIM(no_relation_reason)) >= 10))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='裁定会话（stage 两阶段；一轮一行；乐观锁 version；草稿保存用 SELECT FOR UPDATE+条件 UPDATE，不用 ON DUPLICATE KEY UPDATE…WHERE）';

CREATE TABLE adjudication_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  adjudication_id BIGINT UNSIGNED NOT NULL,
  item_type ENUM('PROPOSITION','RELATION') NOT NULL,
  target_key VARCHAR(255) NOT NULL COMMENT '候选条目键（命题：字符区间+文本哈希；关系：dedup_key 逻辑格式）',
  action ENUM('ADOPT','RELABEL','MERGE','NEW','REJECT','AUTO_PASS','RESOLVE_RELABEL','EXPERT_REF','EXPERT_RESOLVED') NOT NULL,
  adopted_version_id BIGINT UNSIGNED NULL,
  value_json JSON NULL COMMENT 'NEW/MERGE/RELABEL/RESOLVE_RELABEL 载荷（RESOLVE_RELABEL 即为重绑端点，见 §4.3）',
  reason VARCHAR(500) NULL,
  expert_referral_id BIGINT UNSIGNED NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_item_target (adjudication_id, item_type, target_key),
  KEY idx_item_referral (expert_referral_id),
  CONSTRAINT fk_item_adj FOREIGN KEY (adjudication_id) REFERENCES adjudications(id) ON DELETE CASCADE,
  CONSTRAINT fk_item_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  -- 注意：下列 CHAR_LENGTH 仅用于“动作驱动理由去空白≥10 字”（BR-52），不用于字符索引；字符索引一律 UTF-16 码元 [start,end)（D-11 禁用 CHAR_LENGTH 仅指字符索引）
  CONSTRAINT chk_item_reason CHECK (action = 'AUTO_PASS' OR (reason IS NOT NULL AND CHAR_LENGTH(TRIM(reason)) >= 10)),
  CONSTRAINT chk_item_autopass CHECK (action <> 'AUTO_PASS' OR reason IS NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='裁定项（RESOLVE_RELABEL 重绑载荷存 value_json；与 adjudications 同事务冻结）';

CREATE TABLE export_snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_id BIGINT UNSIGNED NOT NULL,
  task_document_id BIGINT UNSIGNED NOT NULL,
  unique_proposition_set_id BIGINT UNSIGNED NOT NULL,
  unique_relation_set_id BIGINT UNSIGNED NOT NULL,
  guideline_version_id BIGINT UNSIGNED NOT NULL,
  snapshot_json JSON NOT NULL COMMENT '唯一命题/关系/端点/派生角色/布局/字符索引/指南版本/对角矩阵',
  content_hash CHAR(64) NOT NULL,
  frozen_by BIGINT UNSIGNED NOT NULL,
  frozen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_snap_urs (unique_relation_set_id),
  KEY idx_snap_td (task_document_id),
  KEY idx_snap_task (task_id),
  CONSTRAINT fk_snap_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE RESTRICT,
  CONSTRAINT fk_snap_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE RESTRICT,
  CONSTRAINT fk_snap_ups FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT,
  CONSTRAINT fk_snap_urs FOREIGN KEY (unique_relation_set_id) REFERENCES unique_relation_sets(id) ON DELETE RESTRICT,
  CONSTRAINT fk_snap_gv FOREIGN KEY (guideline_version_id) REFERENCES guideline_versions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_snap_frozen_by FOREIGN KEY (frozen_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='导出快照（每文书每生效唯一关系集一份；提交事务内冻结；R4 断言本表而非 task_documents.snapshot_id）';

CREATE TABLE proposition_mappings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_document_id BIGINT UNSIGNED NOT NULL,
  unique_proposition_set_id BIGINT UNSIGNED NOT NULL,
  unique_proposition_id BIGINT UNSIGNED NULL,
  personal_proposition_id BIGINT UNSIGNED NOT NULL COMMENT 'FK→propositions(id)（BR-84 个人命题→唯一命题）',
  map_status ENUM('MAPPED','PENDING_REMAP') NOT NULL DEFAULT 'MAPPED',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_pm_set_personal (unique_proposition_set_id, personal_proposition_id),
  KEY idx_pm_task_doc (task_document_id),
  KEY idx_pm_personal (personal_proposition_id),
  KEY idx_pm_set_status (unique_proposition_set_id, map_status),
  CONSTRAINT fk_pm_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE CASCADE,
  CONSTRAINT fk_pm_set FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE CASCADE,
  CONSTRAINT fk_pm_up FOREIGN KEY (unique_proposition_id) REFERENCES unique_propositions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pm_personal FOREIGN KEY (personal_proposition_id) REFERENCES propositions(id) ON DELETE CASCADE,
  CONSTRAINT chk_pm_status CHECK ((map_status='MAPPED' AND unique_proposition_id IS NOT NULL) OR (map_status='PENDING_REMAP' AND unique_proposition_id IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='BR-84 映射（列名冻结；map_status CHECK；PENDING_REMAP 不阻断 UC-12）';

CREATE TABLE diagram_layouts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  owner_type ENUM('ANNOTATION_VERSION','UNIQUE_RELATION_SET','ADJUDICATION_DRAFT') NOT NULL,
  owner_id BIGINT UNSIGNED NOT NULL COMMENT '草稿=adjudications.id；终态=unique_relations.id 所属 unique_relation_sets.id 或 annotation_versions.id',
  layout_json JSON NOT NULL COMMENT '节点坐标/边/画布/缩放',
  rendered_json JSON NULL COMMENT 'DiagramCheckReport 存证：{consistent, propositionNodeCount, relationNodeCount, edgeCount, isolated, failedChecks, checks}',
  diagram_hash CHAR(64) NULL COMMENT '= DiagramCheckReport.diagramHash（替代旧 content_hash）',
  canvas_w SMALLINT UNSIGNED NOT NULL DEFAULT 1000,
  canvas_h SMALLINT UNSIGNED NOT NULL DEFAULT 720,
  zoom DECIMAL(4,2) NOT NULL DEFAULT 1.00,
  layout_version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_by BIGINT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_layout_owner (owner_type, owner_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='图示布局（P0-05：新增 ADJUDICATION_DRAFT、rendered_json、diagram_hash；多态 owner 无 FK）';

CREATE TABLE expert_referrals (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_document_id BIGINT UNSIGNED NOT NULL,
  adjudication_id BIGINT UNSIGNED NOT NULL,
  target_key VARCHAR(255) NOT NULL,
  dispute_point VARCHAR(1000) NOT NULL,
  question VARCHAR(1000) NOT NULL,
  status ENUM('PENDING','SUSPENDED','RESOLVED','WITHDRAWN') NOT NULL DEFAULT 'PENDING',
  deadline_at DATETIME NULL,
  conclusion TEXT NULL,
  attachment_path VARCHAR(512) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  resolved_by BIGINT UNSIGNED NULL,
  resolved_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_er_doc_status (task_document_id, status),
  KEY idx_er_adj (adjudication_id),
  CONSTRAINT fk_er_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE CASCADE,
  CONSTRAINT fk_er_adj FOREIGN KEY (adjudication_id) REFERENCES adjudications(id) ON DELETE CASCADE,
  CONSTRAINT fk_er_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_er_resolved_by FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_er_resolved CHECK (status <> 'RESOLVED' OR (conclusion IS NOT NULL AND resolved_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='专家裁决争议条目（A-12/BR-58-60；线下角色不建账号）';

CREATE TABLE exports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_id BIGINT UNSIGNED NOT NULL,
  task_document_id BIGINT UNSIGNED NULL COMMENT 'NULL=任务级汇总导出（A-07）',
  snapshot_id BIGINT UNSIGNED NULL COMMENT '单文书导出直接引用；任务级为 NULL',
  manifest_json JSON NULL COMMENT '任务级导出：{snapshot_ids:[…], hashes:{…}}',
  filename VARCHAR(255) NOT NULL,
  format ENUM('JSON','EXCEL','SVG','PNG','JPG') NOT NULL,
  guideline_version_id BIGINT UNSIGNED NOT NULL COMMENT 'FK→guideline_versions（RID-F5 追溯）',
  guideline_version VARCHAR(16) NOT NULL COMMENT '导出时版本号文本快照（BR-64 只增不改；与 id 并存）',
  file_path VARCHAR(512) NOT NULL COMMENT '含 exportId 相对路径，不覆盖',
  download_url VARCHAR(512) NULL COMMENT '受控下载 /exports/{id}/download',
  file_hash CHAR(64) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_exp_task (task_id, created_at),
  KEY idx_exp_td (task_document_id),
  KEY idx_exp_snap (snapshot_id),
  KEY idx_exp_gv (guideline_version_id),
  CONSTRAINT fk_exp_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE RESTRICT,
  CONSTRAINT fk_exp_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE RESTRICT,
  CONSTRAINT fk_exp_snap FOREIGN KEY (snapshot_id) REFERENCES export_snapshots(id) ON DELETE RESTRICT,
  CONSTRAINT fk_exp_gv FOREIGN KEY (guideline_version_id) REFERENCES guideline_versions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_exp_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_exp_kind CHECK ((task_document_id IS NOT NULL AND snapshot_id IS NOT NULL AND manifest_json IS NULL) OR (task_document_id IS NULL AND snapshot_id IS NULL AND manifest_json IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='导出记录（A-07/BR-64；只增不改不删；guideline_version_id 与文本快照并存）';

CREATE TABLE audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  event_type ENUM('GUIDELINE','MEMBER_PERMISSION','TASK_TERMINATE','PROPOSITION_FINALIZE','PROPOSITION_ADJUDICATION','RELATION_ADJUDICATION','EXPERT_BACKFILL','EXPORT','RESULT_VIEW','ACCESS_DENIED') NOT NULL,
  action VARCHAR(64) NOT NULL,
  operator_id BIGINT UNSIGNED NULL,
  operator_role VARCHAR(32) NULL,
  task_id BIGINT UNSIGNED NULL,
  task_document_id BIGINT UNSIGNED NULL,
  entity_type VARCHAR(32) NULL,
  entity_id BIGINT UNSIGNED NULL,
  before_json JSON NULL,
  after_json JSON NULL COMMENT '替代旧 payload（schema.sql:247）',
  result ENUM('SUCCESS','FAILED','DENIED','REJECTED') NOT NULL DEFAULT 'SUCCESS' COMMENT 'P0-05 方案①：REJECTED=业务规则阻断',
  trace_id CHAR(32) NULL,
  ip VARCHAR(45) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_task_time (task_id, created_at),
  KEY idx_audit_event_time (event_type, created_at),
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_trace (trace_id),
  KEY idx_audit_user (operator_id, created_at),
  KEY idx_audit_td (task_document_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='审计日志（9 类+ACCESS_DENIED；result 4 值含 REJECTED；task_document_id；应用账号仅 SELECT/INSERT）';

CREATE TABLE idempotency_records (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  scope VARCHAR(32) NOT NULL COMMENT 'RELATION_ADJUDICATION/PROPOSITION_ADJUDICATION/RELATION_VERSION_SUBMIT/EXPORT/PROPOSITION_FINALIZE/GUIDE_PUBLISH/PRACTICE_PUBLISH',
  scope_key VARCHAR(128) NOT NULL COMMENT 'taskDocumentId/taskId/guidelineVersionId 的字符串形式',
  idem_key VARCHAR(64) NOT NULL,
  request_hash CHAR(64) NOT NULL COMMENT 'sha256(canonical(server-derived operatorId + route + body))',
  result_json JSON NOT NULL COMMENT '首次成功 data',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_idem_scope (scope, scope_key, idem_key),
  KEY idx_idem_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='幂等记录（A-13；成功与业务同事务写入，失败/阻断整体回滚不留记录；长度 32/128/64 冻结；主文外置附录 B）';

-- ============================================================
-- 2. 可选缓存表（第 28 张，默认不建；附录 B 原文以注释块保留）
--    启用：在 schema_v2.sql 之后执行 database/schema_v2_optional_cache.sql
-- ============================================================
-- 可选缓存（不进 15 张主文核心表；启用时建）：
-- CREATE TABLE granularity_comparisons (
--   id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, stage ENUM('PROPOSITION_STRUCTURE','RELATION_STRUCTURE') NOT NULL, base_version_id BIGINT UNSIGNED NOT NULL, other_version_id BIGINT UNSIGNED NOT NULL, algorithm_version VARCHAR(16) NOT NULL, weights_json JSON NOT NULL COMMENT '实际使用有效权重+sourceWeights', diff_percent DECIMAL(5,2) NOT NULL, exceeded TINYINT(1) NOT NULL DEFAULT 0, detail_json JSON NULL, computed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
--   PRIMARY KEY (id), UNIQUE KEY uk_gc_pair (task_document_id, stage, base_version_id, other_version_id, algorithm_version), KEY idx_gc_td (task_document_id)
-- ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='颗粒度差异度可选缓存（仅参考，不参与校验；TBD-02 参数入库）';
-- ============================================================
-- 3. 种子数据（唯一一份；夹具只引用不重插）
--    固定 id：admin #1、指南 v1.2 #1、要素类型 1-12、关系类型 1-5
-- ============================================================

-- 3.1 系统管理员 #1：admin / 明文 123456（bcrypt 常量沿用旧 database/schema.sql:15）
--     roles=['admin','creator']、teaching_role='teacher'、can_export=0（DB-Q6/DB-Q3）
INSERT INTO users (id, username, password_hash, display_name, email, phone, organization, roles, teaching_role, status, can_export)
VALUES (1, 'admin', '$2a$10$aBhQPEflst0plWTRMs40quDzY/xkGi2nqGabJhosab7wH0EgMYKOS', '系统管理员', NULL, NULL, '系统', JSON_ARRAY('admin','creator'), 'teacher', 1, 0);

-- 3.2 指南版本 #1：v1.2 PUBLISHED（U-01/TBD-01 已裁决；notes 记 v1.2 裁决依据）
--     source_hash 固定 64 位 = sha256('laas-guideline-v1.2')
INSERT INTO guideline_versions (id, version_no, status, source_file_name, source_hash, source_path, imported_by, published_by, published_at, notes, version)
VALUES (1, 'v1.2', 'PUBLISHED', 'guide_v1.2_element_and_relation_types.pdf', '42ebbf620c875571398d8b7ed47615f7550973418ce2c62d9d3e27f700a90adb', NULL, 1, 1, '2026-01-01 00:00:00', '默认指南版本 v1.2（U-01 已裁决；文件名 v1.2 与内页 v1.1 冲突按 v1.2 归并）；IS/Non 仅登记 annotation_enabled=0', 1);

-- 3.3 要素类型 1-12（父行先插，满足 fk_get_parent 复合自引用外键）
--     id: 1=GF 2=GM 3=SM 4=GM-M 5=IS 6=Non 7=SF 8=GM-L 9=GM-I 10=GM-U 11=GM-O 12=SM-C
--     annotation_enabled=1 恰 10 行（5=IS / 6=Non 为 level='non_proposition' 且 0）
--     sort_order 沿用旧 labels（schema.sql:259-269）顺序；IS/Non 取 90/91
INSERT INTO guideline_element_types (id, guideline_version_id, code, name, parent_code, level, annotation_enabled, definition, marker_expression, sort_order)
VALUES
  (1, 1, 'GF', '一般事实判断', NULL, 'primary', 1, NULL, NULL, 20),
  (2, 1, 'GM', '一般规范判断', NULL, 'primary', 1, NULL, NULL, 40),
  (3, 1, 'SM', '个别规范判断', NULL, 'primary', 1, NULL, NULL, 30),
  (5, 1, 'IS', '争议焦点', NULL, 'non_proposition', 0, NULL, NULL, 90),
  (6, 1, 'Non', '非论证成分', NULL, 'non_proposition', 0, NULL, NULL, 91),
  (7, 1, 'SF', '个别事实判断', NULL, 'primary', 1, NULL, NULL, 10);

INSERT INTO guideline_element_types (id, guideline_version_id, code, name, parent_code, level, annotation_enabled, definition, marker_expression, sort_order)
VALUES
  (4, 1, 'GM-M', '道德与价值观念', 'GM', 'secondary', 1, NULL, NULL, 14),
  (8, 1, 'GM-L', '法律条文', 'GM', 'secondary', 1, NULL, NULL, 11),
  (9, 1, 'GM-I', '法律解释', 'GM', 'secondary', 1, NULL, NULL, 12),
  (10, 1, 'GM-U', '习惯与行业惯例', 'GM', 'secondary', 1, NULL, NULL, 13),
  (11, 1, 'GM-O', '其他规范判断', 'GM', 'secondary', 1, NULL, NULL, 15),
  (12, 1, 'SM-C', '合同及合同解释', 'SM', 'secondary', 1, NULL, NULL, 31);

-- 3.4 关系类型 1-5：1=S 支持、2=A 反对、3=J 组合、4=M 匹配、5=I 同一
--     S/A ordered=1、max_arity=2；J/M/I ordered=0、max_arity=NULL；min_arity=2
INSERT INTO guideline_relation_types (id, guideline_version_id, code, name, notation, diagram_feature, logic_meaning, min_arity, max_arity, ordered, sort_order)
VALUES
  (1, 1, 'S', '支持', NULL, NULL, NULL, 2, 2, 1, 1),
  (2, 1, 'A', '反对', NULL, NULL, NULL, 2, 2, 1, 2),
  (3, 1, 'J', '组合', NULL, NULL, NULL, 2, NULL, 0, 3),
  (4, 1, 'M', '匹配', NULL, NULL, NULL, 2, NULL, 0, 4),
  (5, 1, 'I', '同一', NULL, NULL, NULL, 2, NULL, 0, 5);

