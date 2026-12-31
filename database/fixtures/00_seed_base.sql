-- ============================================================
-- LAAS 测试夹具 · 公共前置（夹具用户）
-- 位置：database/fixtures/00_seed_base.sql（db-migration 唯一 owner）
-- 加载顺序（仓库根执行）：
--   schema_v2.sql（含唯一一份种子：admin #1、指南 v1.2 #1、要素类型 1-12、关系类型 1-5）
--   → 本文件 → 且仅再加载基线之一（a.sql / a_prime.sql / b.sql / c_base.sql）
-- 内容：仅夹具用户 #8 / #11 / #12 / #21 / #31 / #99（固定 id，口令明文 test123456）
--   #8  creator      can_export=1（导出/创建者）
--   #11 annotator    can_export=0（标注人）
--   #12 annotator    can_export=0（标注人）
--   #21 adjudicator  can_export=0（裁定人）
--   #31 兼任测试账号 roles=['annotator','adjudicator']、can_export=0
--        A/A'/B 中不建成员行（供 TC-UC12-07b「有裁定角色但非本文书成员」）；
--        c_base.sql 写 #31 member_role='ANNOTATOR' 成员行（供 TC-UC12-08 独立性冲突）
--   #99 adjudicator  can_export=0（非成员，供 07a / N5 用）
-- 口令：明文 test123456（bcrypt cost 10 真实哈希，仅测试用；不写入用户文档）
--       admin 种子仍为 123456（见 schema_v2.sql 末段）
-- 纯数据 INSERT：无 DDL / 无种子 / 无 USE / 无 CREATE DATABASE / 不依赖 SOURCE
-- ============================================================
INSERT INTO users (id, username, password_hash, display_name, email, phone, organization, roles, teaching_role, status, can_export) VALUES
  (8,  'creator',       '$2a$10$YKNfm.yWlY2TlFjv9I4PpeFf6PJle5wZz1GxeYUPmCNRmBCus6nv2', '创建者',   NULL, NULL, '测试', JSON_ARRAY('creator'),                    'student', 1, 1),
  (11, 'annotator11',   '$2a$10$YKNfm.yWlY2TlFjv9I4PpeFf6PJle5wZz1GxeYUPmCNRmBCus6nv2', '标注人11', NULL, NULL, '测试', JSON_ARRAY('annotator'),                  'student', 1, 0),
  (12, 'annotator12',   '$2a$10$YKNfm.yWlY2TlFjv9I4PpeFf6PJle5wZz1GxeYUPmCNRmBCus6nv2', '标注人12', NULL, NULL, '测试', JSON_ARRAY('annotator'),                  'student', 1, 0),
  (21, 'adjudicator21', '$2a$10$YKNfm.yWlY2TlFjv9I4PpeFf6PJle5wZz1GxeYUPmCNRmBCus6nv2', '裁定人21', NULL, NULL, '测试', JSON_ARRAY('adjudicator'),                'teacher', 1, 0),
  (31, 'dual31',        '$2a$10$YKNfm.yWlY2TlFjv9I4PpeFf6PJle5wZz1GxeYUPmCNRmBCus6nv2', '兼任31',   NULL, NULL, '测试', JSON_ARRAY('annotator','adjudicator'),   'student', 1, 0),
  (99, 'adjudicator99', '$2a$10$YKNfm.yWlY2TlFjv9I4PpeFf6PJle5wZz1GxeYUPmCNRmBCus6nv2', '裁定人99', NULL, NULL, '测试', JSON_ARRAY('adjudicator'),                'student', 1, 0);
