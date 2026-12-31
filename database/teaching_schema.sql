-- ============================================================
-- LAAS P4 教学物理表 DDL（teaching_*，15 张；附录 B 28 表之外）
-- 位置：database/teaching_schema.sql（db-migration owner；T13）
-- 依据：docs/specs/db-migration.md §4（P4 行）/§7、docs/plans/db-migration.md T13；
--       设计 D:733（P4 建 teaching_* 独立物理表）、D:638、附录 C-22（D:984）；
--       SRS F6 / RID-F6-01～20、UC-16～18、BR-69～80、D-07/D-11/D-12/D-14。
--
-- 口径：
--   1) 教学表与生产结果表**物理隔离、零外键交叉**：本脚本 15 张表之间仅允许教学内部
--      FK（教学班级/练习/题目/发布/结果集/命题/关系/端点/布局/比对/差异/复评）；
--      对生产表（users、documents、guideline_*、task_documents、unique_* 等附录 B 27 表
--      与 *_legacy 归档表）**不建任何 FK**，需要引用生产对象时只落“逻辑引用”列
--      （列 COMMENT 标注“逻辑引用 …，无 FK”），由服务层按 D-12 校验。
--   2) 加载顺序（本文件与 schema_v2.sql 无依赖，先 schema_v2 或先 teaching 均可，rc=0）：
--        schema_v2.sql（27 表）→ [schema_v2_optional_cache.sql（28 表，可选启用）]
--          → teaching_schema.sql（+15 教学表）→ grants/app_account_grants.sql
--      本文件含 `USE argument_annotator_v2;`：测试/分片库请把字面量 argument_annotator_v2
--      全文替换为目标库名（与 schema_v2.sql 同一测试引导口径）；本文件不含测试库名。
--   3) 幂等：全部 `CREATE TABLE IF NOT EXISTS`，重复加载 rc=0（不改既有结构/数据）；
--      本文件**不含** DROP/TRUNCATE、不含 SET FOREIGN_KEY_CHECKS=0、不含视图/触发器/
--      存储过程/事件、不含任何种子与业务数据。
--   4) 计数口径：teaching_* 不计入附录 B 的 27/28 表断言（qa tests/db/ddl.test.js 按
--      schema_v2.sql + 可选缓存统计）；含教学表后的库内总表数 =
--      27 + 15 = 42（未启用可选缓存）/ 28 + 15 = 43（启用可选缓存）；
--      若库内已有迁移生成的 `teaching_practices_legacy`（归档表，旧表副本），总表数再 +1，
--      **统计教学表时须排除 `%_legacy`**（`teaching_practices_legacy` 也以 `teaching_` 开头）。
--   5) 字符索引：start_index/end_index、range_start/range_end 均为教学临时副本
--      copy_text 上的 UTF-16 码元闭开区间 [start,end)（D-11）；禁止用
--      CHAR_LENGTH/SUBSTRING 计算索引；长度另存 text_length_utf16 列。
--   6) 主键/外键 BIGINT UNSIGNED；InnoDB；utf8mb4 + 显式 COLLATE=utf8mb4_unicode_ci；
--      MySQL 8.0.16+（CHECK / 生成列 / 复合外键）；sql_mode 含 STRICT_TRANS_TABLES。
--
-- 表清单（15 张，按本文件建表拓扑序）：
--   1  teaching_classes                    外部教学平台班级只读缓存（RID-F6-02/D-14）
--   2  teaching_class_members              班级成员只读缓存（class_id 归属校验依据 RID-F6-09/D-12）
--   3  teaching_knowledge_points           知识点（RID-F6-03/14/15，BR-80）
--   4  teaching_exercises                  练习（教师组卷容器，后端 API 称 practice；RID-F6-03/05/16/20）
--   5  teaching_exercise_items             题目/练习题 + 临时副本与固化字符区间（RID-F6-06/08，BR-72/75）
--   6  teaching_item_knowledge_points      题目×知识点权重 M:N（RID-F6-03/14/15）
--   7  teaching_publications               练习发布快照（班级隔离 + 发布锁定 + 重复发布幂等；RID-F6-05/06/07）
--   8  teaching_result_sets                结果集（标准答案/学生作答统一容器，物理隔离；RID-F6-04/10/12/17）
--   9  teaching_propositions               教学命题（与生产 propositions 同构，非同一表）
--   10 teaching_relations                  教学关系（与生产 relations 同构；type_code 限 S/A/M/J/I）
--   11 teaching_relation_endpoints         教学关系端点（端点域限本结果集；含嵌套与角色守卫）
--   12 teaching_layouts                    教学图示布局 1:1 结果集
--   13 teaching_comparisons                机器比对结果（差异仅提示、不含对错；教师复评双轨；RID-F6-11/13/14）
--   14 teaching_diff_items                 差异项 + 知识点定位（diff_type 7 类；RID-F6-10/19/20）
--   15 teaching_reviews                    教师复评留痕（append-only，机器/人工双轨；RID-F6-13，BR-79）
--
-- 设计未冻结处的按 RID 最小集假设（已登记至 docs/specs/db-migration.md §9 与
-- database/reports/p4_teaching_schema.md）：
--   A1 表名沿用设计 round3_R2 教学子域命名（teaching_exercises/teaching_exercise_items/
--      teaching_publications/teaching_result_sets/teaching_propositions/teaching_relations/
--      teaching_relation_endpoints/teaching_comparisons/teaching_diff_items/teaching_layouts）
--      + 最小补充 teaching_classes/teaching_class_members/teaching_knowledge_points/
--      teaching_item_knowledge_points/teaching_reviews；后端 API 的 practice 即 teaching_exercises。
--   A2 标准答案与学生作答共用 teaching_result_sets（result_kind 区分），对应 SRS 附录 B.2
--      “结果类型：标准答案/学生作答；两者结构相同、用途不同”。
--   A3 机器比对不产出分数/对错字段：teacher_score/teacher_grade/teacher_comment 仅在
--      teaching_comparisons（教师录入）与 teaching_reviews（留痕）出现；teacher_score 按 0–100 校验。
--   A4 diff_type 按 SRS B.1/BR-77 差异面（命题边界、标签、关系类型/方向/嵌套、缺漏、多标）
--      取 7 值：MISSING（标准有学生缺）/EXTRA（学生多标）/PROPOSITION_BOUNDARY/
--      PROPOSITION_LABEL/RELATION_TYPE/RELATION_DIRECTION/RELATION_NESTING；
--      MISSING/EXTRA 的对象列非空性由 chk_tdi_objects 强约束。
--   A5 站内通知消息表（设计 D:170 “P4 增设消息表，不进主文 DDL”）属 kernel/notify，
--      服务任务/裁定/教学多域，**不在本脚本**（T13 仅教学物理表）。
--   A6 教学复用生产已裁定/已导出结果（RID-F6-04/D-07）只落逻辑引用
--      teaching_result_sets.reused_from_task_document_id，不建跨库/跨表 FK、不存标注人信息。
-- ============================================================

USE argument_annotator_v2;

SET NAMES utf8mb4;

-- ============================================================
-- 1. 教学班级（外部教学平台只读缓存）
-- ============================================================
CREATE TABLE IF NOT EXISTS teaching_classes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  external_class_id VARCHAR(64) NOT NULL COMMENT '外部教学平台班级 ID（唯一；D-14 只读引用）',
  class_name VARCHAR(128) NOT NULL,
  term VARCHAR(32) NULL COMMENT '学期（外部字段，只读缓存）',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tcls_external (external_class_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学班级（外部教学平台只读缓存；RID-F6-02/D-14 不建班/加人/分组；与生产表零 FK）';

CREATE TABLE IF NOT EXISTS teaching_class_members (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL COMMENT '逻辑引用 users.id（无 FK：教学/生产身份隔离 RID-F6-01/F6-09）',
  member_role ENUM('teacher','student') NOT NULL COMMENT '班级内教学角色（D-12；与生产四角色隔离）',
  status TINYINT(1) NOT NULL DEFAULT 1,
  synced_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '外部平台同步时间（只读缓存）',
  PRIMARY KEY (id),
  UNIQUE KEY uk_tcm_class_user (class_id, user_id),
  KEY idx_tcm_user (user_id, member_role),
  CONSTRAINT fk_tcm_class FOREIGN KEY (class_id) REFERENCES teaching_classes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学班级成员（外部平台只读缓存；class_id 数据归属校验依据 RID-F6-09/D-12；user_id 无 FK）';

-- ============================================================
-- 2. 知识点
-- ============================================================
CREATE TABLE IF NOT EXISTS teaching_knowledge_points (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  kp_code VARCHAR(32) NOT NULL COMMENT '知识点代码（唯一）',
  name VARCHAR(64) NOT NULL,
  category VARCHAR(64) NULL COMMENT '类别',
  description TEXT NULL COMMENT '说明',
  difficulty ENUM('EASY','MEDIUM','HARD') NULL COMMENT '难度',
  element_type_code VARCHAR(16) NULL COMMENT '对应指南要素类型代码（GM/SM/SF 等；逻辑引用 guideline_element_types.code，无 FK）',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tkp_code (kp_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学知识点（RID-F6-03/10/14/15；学情统计与针对性练习维度）';

-- ============================================================
-- 3. 练习（教师组卷容器；后端 API 的 practice）
-- ============================================================
CREATE TABLE IF NOT EXISTS teaching_exercises (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id BIGINT UNSIGNED NOT NULL COMMENT '归属班级（班级数据归属校验与隔离边界 RID-F6-09/BR-78）',
  title VARCHAR(128) NOT NULL,
  description TEXT NULL,
  guideline_version_id BIGINT UNSIGNED NOT NULL COMMENT '绑定的已发布指南版本（逻辑引用 guideline_versions.id，无 FK；RID-F6-03/BR-71）',
  standard_source ENUM('REUSED_RESULT','TEACHER_NEW') NOT NULL DEFAULT 'TEACHER_NEW' COMMENT '标准答案来源（RID-F6-04/D-07）',
  status ENUM('DRAFT','PUBLISHED','UNPUBLISHED','EXPIRED','ARCHIVED') NOT NULL DEFAULT 'DRAFT' COMMENT '草稿/已发布/已下架/已截止/已归档（RID-F6-16/BR-69）',
  answer_policy ENUM('NEVER','AFTER_SUBMIT','AFTER_DEADLINE') NOT NULL DEFAULT 'AFTER_DEADLINE' COMMENT '答案公开策略：不公开/提交后/截止后（RID-F6-20）',
  deadline_at DATETIME NULL COMMENT '截止时间（发布必填；发布后为快照来源）',
  attempt_limit TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT '可重做次数（RID-F6-05/07/12）',
  allow_late_submit TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否允许超时补交（教师配置，RID-F6-12）',
  pass_score DECIMAL(5,2) NULL COMMENT '及格分（0–100；及格判定由教师设定或复评结论决定 RID-F6-20）',
  stats_scope_json JSON NULL COMMENT '统计口径显式声明（超时是否计入/重做取最优等 RID-F6-14/BR-80）',
  created_by BIGINT UNSIGNED NOT NULL COMMENT '创建教师（逻辑引用 users.id，无 FK）',
  published_by BIGINT UNSIGNED NULL COMMENT '发布教师（逻辑引用 users.id，无 FK）',
  published_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tex_id_class (id, class_id),
  KEY idx_tex_class_status (class_id, status),
  KEY idx_tex_guideline (guideline_version_id),
  CONSTRAINT fk_tex_class FOREIGN KEY (class_id) REFERENCES teaching_classes(id) ON DELETE RESTRICT,
  CONSTRAINT chk_tex_attempt_limit CHECK (attempt_limit >= 1),
  CONSTRAINT chk_tex_pass_score CHECK (pass_score IS NULL OR (pass_score >= 0 AND pass_score <= 100)),
  CONSTRAINT chk_tex_published CHECK (status <> 'PUBLISHED' OR (deadline_at IS NOT NULL AND published_at IS NOT NULL AND published_by IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学练习（RID-F6-03/05/16/20；后端 API practice；标准答案/学生作答在 teaching_result_sets）';

-- ============================================================
-- 4. 题目（练习题 + 临时副本 + 固化字符区间）
-- ============================================================
CREATE TABLE IF NOT EXISTS teaching_exercise_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  exercise_id BIGINT UNSIGNED NOT NULL,
  seq_no INT UNSIGNED NOT NULL COMMENT '题号（练习内唯一）',
  item_type ENUM('FULL','PROPOSITION_ONLY') NOT NULL DEFAULT 'FULL' COMMENT '题型：完整标注（命题+关系）/仅命题（BR-74 同生产口径）',
  source_document_id BIGINT UNSIGNED NULL COMMENT '来源文书（逻辑引用 documents.id，无 FK；RID-F6-03 跨文书组卷）',
  copy_text MEDIUMTEXT NOT NULL COMMENT '临时副本原文（RID-F6-08/BR-72 可在副本上修改原文；生产 documents 原文不改写）',
  text_length_utf16 INT UNSIGNED NOT NULL COMMENT 'copy_text 的 UTF-16 码元数（D-11；= JS copy_text.length）',
  range_start INT UNSIGNED NULL COMMENT '目标区间起（UTF-16 码元闭区间，发布时固化 RID-F6-06）',
  range_end INT UNSIGNED NULL COMMENT '目标区间止（开区间 end）',
  difficulty ENUM('EASY','MEDIUM','HARD') NULL COMMENT '难度（RID-F6-03 按知识点与难度组卷）',
  score DECIMAL(5,2) NULL COMMENT '题分（RID-F6-03）',
  suggested_seconds INT UNSIGNED NULL COMMENT '建议用时（秒；RID-F6-03）',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tei_seq (exercise_id, seq_no),
  UNIQUE KEY uk_tei_id_exercise (id, exercise_id),
  KEY idx_tei_exercise (exercise_id),
  CONSTRAINT fk_tei_exercise FOREIGN KEY (exercise_id) REFERENCES teaching_exercises(id) ON DELETE CASCADE,
  CONSTRAINT chk_tei_range CHECK ((range_start IS NULL AND range_end IS NULL) OR (range_start IS NOT NULL AND range_end IS NOT NULL AND range_end > range_start AND range_end <= text_length_utf16)),
  CONSTRAINT chk_tei_score CHECK (score IS NULL OR score >= 0),
  CONSTRAINT chk_tei_suggested CHECK (suggested_seconds IS NULL OR suggested_seconds >= 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学题目（临时副本 + 发布固化字符区间 RID-F6-06/08；不能改生产原文）';

CREATE TABLE IF NOT EXISTS teaching_item_knowledge_points (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  item_id BIGINT UNSIGNED NOT NULL,
  knowledge_point_id BIGINT UNSIGNED NOT NULL,
  weight DECIMAL(5,2) NOT NULL DEFAULT 1.00 COMMENT '知识点权重（RID-F6-03）',
  PRIMARY KEY (id),
  UNIQUE KEY uk_tikp_item_kp (item_id, knowledge_point_id),
  KEY idx_tikp_kp (knowledge_point_id),
  CONSTRAINT fk_tikp_item FOREIGN KEY (item_id) REFERENCES teaching_exercise_items(id) ON DELETE CASCADE,
  CONSTRAINT fk_tikp_kp FOREIGN KEY (knowledge_point_id) REFERENCES teaching_knowledge_points(id) ON DELETE RESTRICT,
  CONSTRAINT chk_tikp_weight CHECK (weight >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='题目×知识点权重（RID-F6-03 知识点权重；RID-F6-14/15 掌握率与推荐依据）';

-- ============================================================
-- 5. 发布快照（班级隔离 + 发布锁定 + 重复发布幂等）
-- ============================================================
CREATE TABLE IF NOT EXISTS teaching_publications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  exercise_id BIGINT UNSIGNED NOT NULL,
  class_id BIGINT UNSIGNED NOT NULL,
  published_by BIGINT UNSIGNED NOT NULL COMMENT '发布教师（逻辑引用 users.id，无 FK）',
  published_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deadline_at DATETIME NULL COMMENT '发布时截止时间快照',
  snapshot_json JSON NOT NULL COMMENT '发布锁定快照：题目/标准答案/指南版本/临时副本字符索引（RID-F6-06）',
  snapshot_hash CHAR(64) NOT NULL COMMENT '快照 SHA-256（重复发布幂等比对 RID-F6-06；脚本/服务层计算，不用 MD5）',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tpub_exercise_class (exercise_id, class_id),
  UNIQUE KEY uk_tpub_id_class (id, class_id),
  UNIQUE KEY uk_tpub_id_class_ex (id, class_id, exercise_id),
  KEY idx_tpub_class (class_id, published_at),
  CONSTRAINT fk_tpub_exercise FOREIGN KEY (exercise_id, class_id) REFERENCES teaching_exercises(id, class_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学练习发布快照（RID-F6-05/06/07；publication_id 支撑班级隔离；重复发布幂等）';

-- ============================================================
-- 6. 结果集（标准答案 / 学生作答统一容器，物理隔离）
-- ============================================================
CREATE TABLE IF NOT EXISTS teaching_result_sets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id BIGINT UNSIGNED NOT NULL COMMENT '班级（班级隔离边界 BR-78）',
  exercise_id BIGINT UNSIGNED NOT NULL,
  publication_id BIGINT UNSIGNED NULL COMMENT 'STUDENT_ANSWER 必填（发布快照 + 班级隔离）；STANDARD_ANSWER 为 NULL',
  item_id BIGINT UNSIGNED NOT NULL COMMENT '题目（teaching_exercise_items.id）',
  result_kind ENUM('STANDARD_ANSWER','STUDENT_ANSWER') NOT NULL COMMENT '结果类型（标准答案/学生作答，结构相同用途不同 SRS B.1）',
  source ENUM('REUSED_RESULT','TEACHER_NEW','STUDENT') NOT NULL DEFAULT 'STUDENT' COMMENT '标准答案来源：复用已裁定/已导出结果 或 教师新标（RID-F6-04/D-07）；学生作答题为 STUDENT',
  student_id BIGINT UNSIGNED NULL COMMENT '学生作答归属学生（逻辑引用 users.id，无 FK；STANDARD_ANSWER 为 NULL）',
  reused_from_task_document_id BIGINT UNSIGNED NULL COMMENT '复用生产结果的来源文书（逻辑引用 task_documents.id，无 FK；不暴露标注人信息 RID-F6-04）',
  version_no INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '标准答案版本号 / 学生作答版本号（教师确认后版本化 RID-F6-04/06）',
  attempt_no TINYINT UNSIGNED NULL COMMENT '学生作答尝试序号（1..attempt_limit；STANDARD_ANSWER 为 NULL）',
  status ENUM('DRAFT','SUBMITTED','LOCKED','SUPERSEDED') NOT NULL DEFAULT 'DRAFT' COMMENT '草稿/已提交（提交即锁定本次作答 RID-F6-10）/已锁定生效/已取代',
  confirmed_by BIGINT UNSIGNED NULL COMMENT '标准答案确认教师（逻辑引用 users.id，无 FK；RID-F6-04 教师确认后生成唯一生效版本）',
  confirmed_at DATETIME NULL,
  time_spent_seconds INT UNSIGNED NULL COMMENT '作答用时（秒；RID-F6-12/14）',
  submitted_at DATETIME NULL,
  effective_flag TINYINT UNSIGNED GENERATED ALWAYS AS (IF(result_kind = 'STANDARD_ANSWER' AND status = 'LOCKED', 1, NULL)) STORED COMMENT '生成列：每题仅一个生效标准答案（唯一键兜底）',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_trs_item_effective (item_id, effective_flag),
  UNIQUE KEY uk_trs_student_attempt (item_id, student_id, attempt_no),
  UNIQUE KEY uk_trs_id_class_ex (id, class_id, exercise_id),
  UNIQUE KEY uk_trs_id_item (id, item_id),
  KEY idx_trs_item_kind (item_id, result_kind, status),
  KEY idx_trs_student (student_id, item_id),
  KEY idx_trs_publication (publication_id, class_id),
  CONSTRAINT fk_trs_class FOREIGN KEY (class_id) REFERENCES teaching_classes(id) ON DELETE RESTRICT,
  CONSTRAINT fk_trs_exercise FOREIGN KEY (exercise_id, class_id) REFERENCES teaching_exercises(id, class_id) ON DELETE RESTRICT,
  CONSTRAINT fk_trs_item FOREIGN KEY (item_id, exercise_id) REFERENCES teaching_exercise_items(id, exercise_id) ON DELETE RESTRICT,
  CONSTRAINT fk_trs_pub FOREIGN KEY (publication_id, class_id, exercise_id) REFERENCES teaching_publications(id, class_id, exercise_id) ON DELETE RESTRICT,
  CONSTRAINT chk_trs_kind_owner CHECK ((result_kind = 'STUDENT_ANSWER' AND student_id IS NOT NULL AND publication_id IS NOT NULL AND attempt_no IS NOT NULL) OR (result_kind = 'STANDARD_ANSWER' AND student_id IS NULL AND publication_id IS NULL AND attempt_no IS NULL)),
  CONSTRAINT chk_trs_source CHECK ((result_kind = 'STANDARD_ANSWER' AND source IN ('REUSED_RESULT','TEACHER_NEW')) OR (result_kind = 'STUDENT_ANSWER' AND source = 'STUDENT')),
  CONSTRAINT chk_trs_reused CHECK (source <> 'REUSED_RESULT' OR reused_from_task_document_id IS NOT NULL),
  CONSTRAINT chk_trs_locked CHECK (status NOT IN ('SUBMITTED','LOCKED') OR submitted_at IS NOT NULL),
  CONSTRAINT chk_trs_confirmed CHECK (result_kind <> 'STANDARD_ANSWER' OR status <> 'LOCKED' OR (confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学结果集（标准答案/学生作答统一容器；物理隔离于生产 annotation_versions/unique_*；机器不产出分数）';

-- ============================================================
-- 7. 教学命题 / 关系 / 端点 / 布局（与生产 payload 同构，物理隔离）
-- ============================================================
CREATE TABLE IF NOT EXISTS teaching_propositions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  result_set_id BIGINT UNSIGNED NOT NULL,
  prop_code VARCHAR(16) NOT NULL,
  text TEXT NOT NULL,
  primary_type_id BIGINT UNSIGNED NULL COMMENT '逻辑引用 guideline_element_types.id（无 FK；类型须来自所绑版本 BR-70/71）',
  secondary_type_id BIGINT UNSIGNED NULL COMMENT '逻辑引用 guideline_element_types.id（无 FK）',
  primary_code VARCHAR(16) NULL COMMENT '冗余 code（快照/展示）',
  secondary_code VARCHAR(16) NULL,
  start_index INT UNSIGNED NOT NULL COMMENT 'UTF-16 码元闭开区间 [start,end)，作用域为所在题目 copy_text（D-11）',
  end_index INT UNSIGNED NOT NULL,
  pos_x DECIMAL(5,2) NULL,
  pos_y DECIMAL(5,2) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  source ENUM('ANNOTATOR','TEACHER','REUSED_RESULT') NOT NULL DEFAULT 'ANNOTATOR' COMMENT '来源：学生标注/教师新标/复用生产结果',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tp_code (result_set_id, prop_code),
  UNIQUE KEY uk_tp_id_set (id, result_set_id),
  KEY idx_tp_range (result_set_id, start_index, end_index),
  CONSTRAINT fk_tp_set FOREIGN KEY (result_set_id) REFERENCES teaching_result_sets(id) ON DELETE CASCADE,
  CONSTRAINT chk_tp_range CHECK (end_index > start_index)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学命题（同构生产 propositions，物理隔离；不重叠由服务层共享 domain 校验 BR-70）';

CREATE TABLE IF NOT EXISTS teaching_relations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  result_set_id BIGINT UNSIGNED NOT NULL,
  rel_code VARCHAR(16) NOT NULL,
  relation_type_id BIGINT UNSIGNED NOT NULL COMMENT '逻辑引用 guideline_relation_types.id（无 FK；类型须来自所绑版本 BR-71）',
  type_code CHAR(1) NOT NULL COMMENT '冗余 S/A/M/J/I',
  dedup_key VARCHAR(255) NOT NULL COMMENT '结果集内逻辑判重键（共享 domain RelationKeyPolicy：S/A 有序，J/M/I 端点排序）',
  status ENUM('ACTIVE','PENDING_RELABEL','PENDING_TIE','REJECTED') NOT NULL DEFAULT 'ACTIVE' COMMENT '与生产关系状态同口径（BR-77 机器只提示差异不判对错）',
  status_reason VARCHAR(500) NULL,
  active_dedup_key VARCHAR(255) GENERATED ALWAYS AS (IF(status = 'ACTIVE', dedup_key, NULL)) STORED COMMENT '生成列：仅 ACTIVE 参与唯一',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_trel_code (result_set_id, rel_code),
  UNIQUE KEY uk_trel_active_dedup (result_set_id, active_dedup_key),
  UNIQUE KEY uk_trel_id_set (id, result_set_id),
  KEY idx_trel_set_status (result_set_id, status),
  CONSTRAINT fk_trel_set FOREIGN KEY (result_set_id) REFERENCES teaching_result_sets(id) ON DELETE CASCADE,
  CONSTRAINT chk_trel_type_code CHECK (type_code IN ('S','A','M','J','I'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学关系（同构生产 relations，物理隔离；关系类型限 S/A/M/J/I）';

CREATE TABLE IF NOT EXISTS teaching_relation_endpoints (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  relation_id BIGINT UNSIGNED NOT NULL,
  result_set_id BIGINT UNSIGNED NOT NULL COMMENT '冗余：端点域限定在同一结果集（复合 FK 保证）',
  ordinal TINYINT UNSIGNED NOT NULL COMMENT '0 起：S/A 0=SOURCE,1=TARGET；J/M/I 0..n-1 均 MEMBER',
  endpoint_role ENUM('SOURCE','TARGET','MEMBER') NOT NULL,
  endpoint_type ENUM('PROPOSITION','RELATION') NOT NULL,
  proposition_id BIGINT UNSIGNED NULL COMMENT 'FK→teaching_propositions(id, result_set_id)',
  child_relation_id BIGINT UNSIGNED NULL COMMENT '嵌套子关系（同结果集）',
  PRIMARY KEY (id),
  UNIQUE KEY uk_tre_ordinal (relation_id, ordinal),
  UNIQUE KEY uk_tre_prop (relation_id, proposition_id),
  UNIQUE KEY uk_tre_child (relation_id, child_relation_id),
  KEY idx_tre_prop_set (proposition_id, result_set_id),
  KEY idx_tre_child_set (child_relation_id, result_set_id),
  CONSTRAINT fk_tre_relation FOREIGN KEY (relation_id, result_set_id) REFERENCES teaching_relations(id, result_set_id) ON DELETE CASCADE,
  CONSTRAINT fk_tre_prop FOREIGN KEY (proposition_id, result_set_id) REFERENCES teaching_propositions(id, result_set_id) ON DELETE RESTRICT,
  CONSTRAINT fk_tre_child FOREIGN KEY (child_relation_id, result_set_id) REFERENCES teaching_relations(id, result_set_id) ON DELETE RESTRICT,
  CONSTRAINT chk_tre_kind CHECK ((endpoint_type = 'PROPOSITION' AND proposition_id IS NOT NULL AND child_relation_id IS NULL) OR (endpoint_type = 'RELATION' AND proposition_id IS NULL AND child_relation_id IS NOT NULL)),
  CONSTRAINT chk_tre_role CHECK ((endpoint_role = 'SOURCE' AND ordinal = 0) OR (endpoint_role = 'TARGET' AND ordinal = 1) OR (endpoint_role = 'MEMBER' AND ordinal >= 0)),
  CONSTRAINT chk_tre_noself CHECK (child_relation_id IS NULL OR child_relation_id <> relation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学关系端点（端点域限本结果集；嵌套/角色/自引用守卫同生产口径 BR-74）';

CREATE TABLE IF NOT EXISTS teaching_layouts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  result_set_id BIGINT UNSIGNED NOT NULL,
  layout_json JSON NOT NULL COMMENT '节点坐标/边/画布/缩放',
  rendered_json JSON NULL COMMENT '图示一致性检查存证（共享 DiagramConsistencyChecker 输出）',
  diagram_hash CHAR(64) NULL COMMENT '图示报告哈希',
  canvas_w SMALLINT UNSIGNED NOT NULL DEFAULT 1000,
  canvas_h SMALLINT UNSIGNED NOT NULL DEFAULT 720,
  zoom DECIMAL(4,2) NOT NULL DEFAULT 1.00,
  layout_version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_by BIGINT UNSIGNED NULL COMMENT '逻辑引用 users.id（无 FK）',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tlay_set (result_set_id),
  CONSTRAINT fk_tlay_set FOREIGN KEY (result_set_id) REFERENCES teaching_result_sets(id) ON DELETE CASCADE,
  CONSTRAINT chk_tlay_zoom CHECK (zoom >= 0.25 AND zoom <= 4.00)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学图示布局（1:1 结果集；缩放 25%–400% 同生产口径）';

-- ============================================================
-- 8. 机器比对 / 差异项 / 教师复评留痕
-- ============================================================
CREATE TABLE IF NOT EXISTS teaching_comparisons (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id BIGINT UNSIGNED NOT NULL COMMENT '班级（四维统计与跨班隔离 BR-78）',
  exercise_id BIGINT UNSIGNED NOT NULL,
  student_result_set_id BIGINT UNSIGNED NOT NULL,
  standard_result_set_id BIGINT UNSIGNED NOT NULL,
  diff_count INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '差异项条数（参考，不参与评分）',
  machine_stats_json JSON NULL COMMENT '机器差异统计（仅参考、不含对错字段；BR-44/BR-77）',
  granularity_hint_json JSON NULL COMMENT '10% 颗粒度差异度提示（共享 domain/granularity；blocking:false 只提示不阻断 RID-F6-11/14）',
  review_status ENUM('PENDING','REVIEWED') NOT NULL DEFAULT 'PENDING' COMMENT '未复评不计入正确率（RID-F6-14/BR-80）',
  teacher_score DECIMAL(5,2) NULL COMMENT '教师复评分（机器不产出分数；RID-F6-11/13）',
  teacher_grade VARCHAR(16) NULL COMMENT '教师复评等级（RID-F6-13）',
  teacher_comment TEXT NULL COMMENT '教师评语',
  reviewed_by BIGINT UNSIGNED NULL COMMENT '复评教师（逻辑引用 users.id，无 FK；RID-F6-13/BR-77）',
  reviewed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tcmp_student (student_result_set_id),
  KEY idx_tcmp_standard (standard_result_set_id),
  KEY idx_tcmp_class (class_id, exercise_id),
  KEY idx_tcmp_status (class_id, review_status),
  CONSTRAINT fk_tcmp_student FOREIGN KEY (student_result_set_id, class_id, exercise_id) REFERENCES teaching_result_sets(id, class_id, exercise_id) ON DELETE RESTRICT,
  CONSTRAINT fk_tcmp_standard FOREIGN KEY (standard_result_set_id, class_id, exercise_id) REFERENCES teaching_result_sets(id, class_id, exercise_id) ON DELETE RESTRICT,
  CONSTRAINT fk_tcmp_exercise FOREIGN KEY (exercise_id, class_id) REFERENCES teaching_exercises(id, class_id) ON DELETE RESTRICT,
  CONSTRAINT chk_tcmp_distinct CHECK (student_result_set_id <> standard_result_set_id),
  CONSTRAINT chk_tcmp_score CHECK (teacher_score IS NULL OR (teacher_score >= 0 AND teacher_score <= 100)),
  CONSTRAINT chk_tcmp_reviewed CHECK ((review_status = 'PENDING' AND reviewed_by IS NULL AND reviewed_at IS NULL AND teacher_score IS NULL AND teacher_grade IS NULL) OR (review_status = 'REVIEWED' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学机器比对结果（机器只提示差异不判对错 BR-77；教师复评字段双轨并存 BR-79）';

CREATE TABLE IF NOT EXISTS teaching_diff_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  comparison_id BIGINT UNSIGNED NOT NULL,
  diff_type ENUM('MISSING','EXTRA','PROPOSITION_BOUNDARY','PROPOSITION_LABEL','RELATION_TYPE','RELATION_DIRECTION','RELATION_NESTING') NOT NULL COMMENT '差异类型 7 值（SRS B.1/BR-77 差异面；无对错/分数字段）',
  object_kind ENUM('PROPOSITION','RELATION') NOT NULL COMMENT '差异作用对象类型',
  standard_object_id BIGINT UNSIGNED NULL COMMENT '标准对象 ID（逻辑引用 teaching_propositions/teaching_relations.id；MISSING/成对差异非空）',
  student_object_id BIGINT UNSIGNED NULL COMMENT '学生对象 ID（逻辑引用 teaching_propositions/teaching_relations.id；EXTRA/成对差异非空）',
  knowledge_point_id BIGINT UNSIGNED NULL COMMENT '知识点定位（RID-F6-10/19）',
  suggestion VARCHAR(255) NULL COMMENT '学习建议（差异定位提示，非判定）',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_tdi_comparison (comparison_id, diff_type),
  KEY idx_tdi_kp (knowledge_point_id),
  CONSTRAINT fk_tdi_comparison FOREIGN KEY (comparison_id) REFERENCES teaching_comparisons(id) ON DELETE CASCADE,
  CONSTRAINT fk_tdi_kp FOREIGN KEY (knowledge_point_id) REFERENCES teaching_knowledge_points(id) ON DELETE SET NULL,
  CONSTRAINT chk_tdi_objects CHECK ((diff_type = 'MISSING' AND standard_object_id IS NOT NULL AND student_object_id IS NULL) OR (diff_type = 'EXTRA' AND standard_object_id IS NULL AND student_object_id IS NOT NULL) OR (diff_type NOT IN ('MISSING','EXTRA') AND standard_object_id IS NOT NULL AND student_object_id IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学差异项（MISSING=标准有学生缺，EXTRA=学生多标；不含对错字段；知识点定位 RID-F6-10）';

CREATE TABLE IF NOT EXISTS teaching_reviews (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  comparison_id BIGINT UNSIGNED NOT NULL,
  reviewer_id BIGINT UNSIGNED NOT NULL COMMENT '复评教师（逻辑引用 users.id，无 FK）',
  score DECIMAL(5,2) NULL COMMENT '本次复评分（机器不产出分数 RID-F6-11）',
  grade VARCHAR(16) NULL COMMENT '本次复评等级',
  comment TEXT NULL COMMENT '复评意见',
  adjustments_json JSON NULL COMMENT '教师对差异项的调整（增删/认可等价表达/标记典型错误；只存本表，不改写机器 teaching_diff_items）',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_trev_comparison (comparison_id, id),
  CONSTRAINT fk_trev_comparison FOREIGN KEY (comparison_id) REFERENCES teaching_comparisons(id) ON DELETE CASCADE,
  CONSTRAINT chk_trev_score CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
  CONSTRAINT chk_trev_actor CHECK (score IS NOT NULL OR grade IS NOT NULL OR comment IS NOT NULL OR adjustments_json IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='教学复评留痕（append-only；机器结论与人工结论双轨并存 BR-79；以最新复评为准）';

-- ============================================================
-- 核对 SQL（默认注释；只在目标库/分片库手工执行核对，非本脚本执行内容）
-- ============================================================
-- 1) 附录 B 表计数（不含 teaching_*）：默认应 27；启用可选缓存后 28：
-- SELECT COUNT(*) AS appendix_b_tables FROM information_schema.tables
--  WHERE table_schema = DATABASE() AND table_name NOT LIKE 'teaching\_%'
--    AND table_name NOT LIKE '%\_legacy';
-- 2) 教学表计数：应 15（**必须排除 `%_legacy`**：`teaching_practices_legacy` 也以 `teaching_` 开头）：
-- SELECT COUNT(*) AS teaching_tables FROM information_schema.tables
--  WHERE table_schema = DATABASE() AND table_name LIKE 'teaching\_%'
--    AND table_name NOT LIKE '%\_legacy';
-- 3) 库内总表数：仅 schema_v2 + teaching_schema = 42；再启用可选缓存 = 43；
--    已迁移库（另含 5 张 *_legacy，其中含 teaching_practices_legacy）= 47：
-- SELECT COUNT(*) AS total_tables FROM information_schema.tables WHERE table_schema = DATABASE();
-- 4) 教学表 ↔ 生产表零 FK 交叉（两个方向均应 0 行；排除 *_legacy 归档表）：
-- SELECT table_name, column_name, referenced_table_name, constraint_name
--   FROM information_schema.key_column_usage
--  WHERE table_schema = DATABASE() AND referenced_table_name IS NOT NULL
--    AND table_name NOT LIKE '%\_legacy' AND referenced_table_name NOT LIKE '%\_legacy'
--    AND ((table_name LIKE 'teaching\_%' AND referenced_table_name NOT LIKE 'teaching\_%')
--      OR (table_name NOT LIKE 'teaching\_%' AND referenced_table_name LIKE 'teaching\_%'));
-- 5) 教学表全部 ENGINE=InnoDB / utf8mb4 / utf8mb4_unicode_ci（应 15 行一致）：
-- SELECT engine, table_collation, COUNT(*) FROM information_schema.tables
--  WHERE table_schema = DATABASE() AND table_name LIKE 'teaching\_%'
--    AND table_name NOT LIKE '%\_legacy'
--  GROUP BY engine, table_collation;
-- 6) 无视图/触发器/存储过程（本脚本不建；如与 schema_v2 同库应均为 0）：
-- SELECT (SELECT COUNT(*) FROM information_schema.views WHERE table_schema = DATABASE()) AS views_cnt,
--        (SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema = DATABASE()) AS triggers_cnt,
--        (SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema = DATABASE()) AS routines_cnt;
-- ============================================================
