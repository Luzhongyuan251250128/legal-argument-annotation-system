-- ============================================================
-- LAAS P4 教学演示/测试夹具（最小底座：班级 + 班级成员 + 知识点）
-- 位置：database/fixtures/teaching_demo.sql（db-migration 唯一 owner）
-- 依据：docs/specs/db-migration.md §9～§10、database/teaching_schema.sql、
--       docs/specs/backend-modules.md §2.2(g)/§10、SRS F6 / RID-F6-01～20。
--
-- 加载顺序（仓库根执行；命令见 database/README.md §13）：
--   1) schema_v2.sql（库名 token 替换为目标测试库名；含种子：admin #1、指南 v1.2 #1、
--      要素类型 1–12、关系类型 1–5）
--   2) teaching_schema.sql（库名 token 替换；15 张 teaching_* 表）
--   3) 00_seed_base.sql（夹具用户 #8/#11/#12/#21/#31/#99，口令明文 test123456，仅测试用）
--   4) 本文件（纯数据 INSERT；仅引用 1) 的 admin #1 与 3) 的夹具用户，不重插 users）
--
-- 固定 id 与布局（两班跨班隔离底座）：
--   teaching_classes（id / external_class_id / class_name / term）
--     #1  EXT-CLASS-2026-A  A 班（法学论证标注教学班）  2026-2027-1
--     #2  EXT-CLASS-2026-B  B 班（法学论证标注教学班）  2026-2027-2
--   teaching_class_members（id / class_id / user_id / member_role；status=1）
--     #1   class 1   user 21   teacher   （#21 adjudicator，users.teaching_role='teacher'）
--     #2   class 1   user 1    teacher   （admin #1，users.teaching_role='teacher'）
--     #3   class 1   user 8    student   （#8  creator，teaching_role='student'）
--     #4   class 1   user 11   student   （#11 annotator）
--     #5   class 1   user 12   student   （#12 annotator）
--     #6   class 2   user 1    teacher   （admin #1 同任两班教师：演示/管理员账号不被锁死）
--     #7   class 2   user 31   student   （#31 兼任 annotator+adjudicator，teaching_role='student'）
--     #8   class 2   user 99   student   （#99 adjudicator，teaching_role='student'）
--     → 名册学生数：class 1 = 3（#8/#11/#12）、class 2 = 2（#31/#99）；参与率分母来源 CLASS_ROSTER
--   teaching_knowledge_points（id / kp_code / element_type_code / difficulty）
--     #1  KP-GF    GF    一般事实判断  EASY
--     #2  KP-GM    GM    一般规范判断  MEDIUM
--     #3  KP-SM    SM    个别规范判断  MEDIUM
--     #4  KP-SF    SF    个别事实判断  EASY
--     #5  KP-GM-L  GM-L  法律条文援引  HARD
--     （element_type_code 为逻辑引用 guideline_element_types.code，无 FK；对应 v1.2 种子
--       1=GF、2=GM、3=SM、7=SF、8=GM-L；kp_code 唯一）
--
-- 可断言的权限/隔离场景（后端 §2.2(g) bizCode；全部为 403 FORBIDDEN_* + data.reason）：
--   教师跨班      #21（teaching_role=teacher）访问/操作 class 2 → 403 FORBIDDEN_NOT_MEMBER / reason='NOT_CLASS_TEACHER'
--   学生跨班      #8/#11/#12 → class 2：403 FORBIDDEN_NOT_MEMBER / reason='NOT_IN_CLASS'
--                 #31/#99    → class 1：403 FORBIDDEN_NOT_MEMBER / reason='NOT_IN_CLASS'
--   角色不符      #21（teacher）打学生端点 → 403 FORBIDDEN_NOT_ANNOTATOR / reason='NOT_STUDENT'
--                 #8（student）打教师端点 → 403 FORBIDDEN_NOT_CREATOR  / reason='NOT_TEACHER'
--   本班教师      #21 → class 1、#1 → class 1 与 class 2：可建练习/发布/统计/复评
--   本班学生作答  #8/#11/#12 → class 1 练习；#31/#99 → class 2 练习
--   管理员教师    #1 同时为两班教师（class 1 与 class 2 均可见可写；需测“教师非本班”时用 #21）
--
-- 口径：
--   1) 纯数据：仅 INSERT IGNORE（无 DDL / 无种子 / 无 USE / 无 CREATE DATABASE / 无 UPDATE / DELETE /
--      无 SET FOREIGN_KEY_CHECKS=0 / 不依赖 mysql SOURCE），可由 mysql CLI 或 mysql2 multipleStatements 执行。
--   2) 可重复加载：`INSERT IGNORE` 按主键/唯一键（`uk_tcls_external`、`uk_tcm_class_user`、`uk_tkp_code`）
--      跳过已存在行——重复加载 rc=0 且不删改既有行（**不会覆盖**被改过的行值，也不会触达
--      引用班级的 teaching_exercises 等下游行；与 REPLACE 不同，不会触发 CASCADE/FK RESTRICT）。
--      若需按本文件“重置”这 3 张表，先清空/重建库再加载（见 README §13 清理说明）。
--   3) 只写教学表：不写任何生产表（users/documents/tasks/guideline_* 等仅读取/逻辑引用）；
--      不写 teaching_exercises 及其下游（练习/题目/发布/结果集/比对/复评）——由 qa/演示经
--      HTTP API（`POST /teaching/practices` 等）创建，避免与 API 自增 id 与业务状态机抢数据。
--   4) 账号口令：夹具用户明文 test123456、admin 初始口令 123456 均为**本地测试凭据**，
--      不写用户文档、不进生产；本文件不含任何生产数据。
--   5) 自增计数器：显式固定 id 插入后，MySQL 自动把各表 AUTO_INCREMENT 推进到
--      max(id)+1（classes=3、members=9、knowledge_points=6），API 新建数据不会撞号。
--   6) 表结构约束（teaching_schema.sql）：member_role ∈ teacher/student；kp_code 唯一；
--      class_id FK → teaching_classes(id)（ON DELETE CASCADE）；user_id 无 FK（逻辑引用 users.id）。
-- ============================================================

-- 1) 教学班级（2 个；external_class_id 唯一，跨班隔离边界）
INSERT IGNORE INTO teaching_classes (id, external_class_id, class_name, term) VALUES
  (1, 'EXT-CLASS-2026-A', '法学论证标注教学班 A 班', '2026-2027-1'),
  (2, 'EXT-CLASS-2026-B', '法学论证标注教学班 B 班', '2026-2027-2');

-- 2) 班级成员（8 行；教师 #21/#1、学生 #8/#11/#12 在 class 1；教师 #1、学生 #31/#99 在 class 2）
INSERT IGNORE INTO teaching_class_members (id, class_id, user_id, member_role, status) VALUES
  (1, 1, 21, 'teacher', 1),
  (2, 1, 1,  'teacher', 1),
  (3, 1, 8,  'student', 1),
  (4, 1, 11, 'student', 1),
  (5, 1, 12, 'student', 1),
  (6, 2, 1,  'teacher', 1),
  (7, 2, 31, 'student', 1),
  (8, 2, 99, 'student', 1);

-- 3) 知识点（5 条；kp_code 固定，element_type_code 对应指南 v1.2 要素类型 GF/GM/SM/SF/GM-L）
INSERT IGNORE INTO teaching_knowledge_points
  (id, kp_code, name, category, description, difficulty, element_type_code) VALUES
  (1, 'KP-GF',   '一般事实判断', '要素类型', '对案件一般性事实的认定与表述（对应要素类型 GF）',           'EASY',   'GF'),
  (2, 'KP-GM',   '一般规范判断', '要素类型', '援引法律规范、法律解释或价值判断的规范命题（对应要素类型 GM）', 'MEDIUM', 'GM'),
  (3, 'KP-SM',   '个别规范判断', '要素类型', '将一般规范适用于个案后得出的个别规范结论（对应要素类型 SM）',   'MEDIUM', 'SM'),
  (4, 'KP-SF',   '个别事实判断', '要素类型', '对个案具体事实的判断（对应要素类型 SF）',                     'EASY',   'SF'),
  (5, 'KP-GM-L', '法律条文援引', '规范依据', '直接援引法律条文作为规范依据的命题（对应二级要素类型 GM-L）',   'HARD',   'GM-L');

-- ============================================================
-- 加载后核对 SQL（默认注释；只在测试/分片库手工执行，非本文件执行内容）
-- ============================================================
-- 1) 计数（应 classes=2、members=8、knowledge_points=5）：
-- SELECT (SELECT COUNT(*) FROM teaching_classes) AS classes,
--        (SELECT COUNT(*) FROM teaching_class_members) AS members,
--        (SELECT COUNT(*) FROM teaching_knowledge_points) AS kps;
-- 2) 班级布局（应 2 行；学生数 3 / 2）：
-- SELECT c.id, c.external_class_id, c.term,
--        SUM(m.member_role = 'teacher') AS teachers,
--        SUM(m.member_role = 'student') AS students
--   FROM teaching_classes c LEFT JOIN teaching_class_members m ON m.class_id = c.id
--  WHERE c.id IN (1, 2) GROUP BY c.id, c.external_class_id, c.term ORDER BY c.id;
-- 3) 成员逐行（含 users.teaching_role 对照；应 8 行）：
-- SELECT m.id, m.class_id, m.user_id, m.member_role, m.status, u.username, u.teaching_role
--   FROM teaching_class_members m LEFT JOIN users u ON u.id = m.user_id
--  WHERE m.class_id IN (1, 2) ORDER BY m.id;
-- 3b) 应 0 行：成员 user_id 在 users 中不存在（须先加载 00_seed_base.sql 与 schema_v2.sql 种子）
--     或 users.teaching_role 与 member_role 不一致：
-- SELECT m.id, m.user_id, m.member_role, u.id AS user_exists, u.teaching_role
--   FROM teaching_class_members m LEFT JOIN users u ON u.id = m.user_id
--  WHERE m.class_id IN (1, 2)
--    AND (u.id IS NULL OR u.teaching_role <> m.member_role);
-- 4) 知识点（应 5 行；element_type_code 均能命中指南 v1.2 要素类型 code）：
-- SELECT k.id, k.kp_code, k.name, k.difficulty, k.element_type_code,
--        e.code AS guideline_type_code, e.annotation_enabled
--   FROM teaching_knowledge_points k
--   LEFT JOIN guideline_element_types e
--     ON e.guideline_version_id = 1 AND e.code = k.element_type_code
--  WHERE k.kp_code IN ('KP-GF','KP-GM','KP-SM','KP-SF','KP-GM-L') ORDER BY k.id;
-- 5) 加载后 downstream 表仍为 0 行（本文件不写练习/题目/发布/结果集等）：
-- SELECT (SELECT COUNT(*) FROM teaching_exercises) AS exercises,
--        (SELECT COUNT(*) FROM teaching_exercise_items) AS items,
--        (SELECT COUNT(*) FROM teaching_publications) AS pubs,
--        (SELECT COUNT(*) FROM teaching_result_sets) AS result_sets;
-- ============================================================
