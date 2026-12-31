-- ============================================================
-- LAAS 测试夹具 · 基线 A（待关系裁定）
-- 位置：database/fixtures/a.sql；前置：schema_v2.sql + 00_seed_base.sql
-- 仅纯数据 INSERT（无 DDL / 无种子 / 无 USE / 无 CREATE DATABASE / 不依赖 SOURCE）
-- 引用种子（不重插）：指南 #1（v1.2）、关系类型 1-5、要素类型 1-12
-- 固定 id：
--   documents #1 / tasks #88 / task_documents #42（PENDING_RELATION_ADJUDICATION, v7）
--   task_document_members #11/#12 ANNOTATOR、#21 ADJUDICATOR（行 id 同 user id）
--   annotation_versions #30（PROPOSITION FROZEN, annotator #11）+ propositions #1001
--   unique_proposition_sets #3（FORMED, revision_no=1, based_on_version_ids=[31,32], formed_by=#21）
--   unique_propositions #101..#105（p1..p5，区间 [0,5)/[5,10)/[10,15)/[15,20)/[20,25)）
--   annotation_versions #31/#32（RELATION SUBMITTED，基线唯一命题集 #3）
--   relations #301 S(p1,p2) / #302 A(p3,r1) 嵌套 / #303 J(p2,p4,p5) + 7 条 relation_endpoints
-- 字符索引口径（UTF-16 码元 [start,end)，与 JS source_text.slice 一致）：
--   documents #1 source_text = '本院认为，被告应当支付欠款。判决如下：被告于本判决生效之日起支付。'
--   text_length_utf16 = 33（= JS source_text.length，DB-Q4 答文所写 27 为笔误）
--   propositions #1001 start_index=4, end_index=13 → slice(4,13) === '，被告应当支付欠款'
--   注意：DB-Q4/qa spec 原写 [4,12)；实测 slice(4,12) 仅 8 字 '，被告应当支付欠'，
--         与期望串 9 字不符。R-DB-01 已裁决（2026-12-31，team-lead）：以期望串成立为准，
--         固定 [4,13)（slice(4,13)==='，被告应当支付欠款'）；[4,12) 废弃
-- ============================================================

-- 1) 文书数据池
INSERT INTO documents (id, doc_code, title, doc_type, case_type, source_text, text_length_utf16, source_hash, reason_start, reason_end, reason_status, uploaded_by, version) VALUES
  (1, 'D1', '夹具文书1（借款纠纷）', 'TXT', 'ordinary',
   '本院认为，被告应当支付欠款。判决如下：被告于本判决生效之日起支付。',
   33, 'a9afa0eaeb34a0f16f6a431d74e303bc5e16e52ad39d0e07baae91c90d44b0dc',
   0, 33, 'AUTO', 8, 1);

-- 2) 任务与任务-文书（1:1:1）
INSERT INTO tasks (id, task_code, name, guideline_version_id, expert_referral_enabled, expert_backfill_days, status, created_by, version) VALUES
  (88, 'T88', '夹具任务88（基线A：待关系裁定）', 1, 1, 7, 'PENDING_RELATION_ADJUDICATION', 8, 1);

INSERT INTO task_documents (id, task_id, document_id, guideline_version_id, sequence_no, current_round, doc_state, active_unique_prop_set_id, active_unique_rel_set_id, version) VALUES
  (42, 88, 1, 1, 1, 1, 'PENDING_RELATION_ADJUDICATION', 3, NULL, 7);

-- 3) 文书人员分配（每文书恰 1 名裁定人）
INSERT INTO task_document_members (id, task_document_id, user_id, member_role, assigned_by) VALUES
  (11, 42, 11, 'ANNOTATOR', 8),
  (12, 42, 12, 'ANNOTATOR', 8),
  (21, 42, 21, 'ADJUDICATOR', 8);

-- 4) 唯一命题集 #3（FORMED）与唯一命题 #101..#105
INSERT INTO unique_proposition_sets (id, task_document_id, guideline_version_id, round_no, revision_no, status, supersedes_set_id, based_on_version_ids, formed_by, formed_at, version) VALUES
  (3, 42, 1, 1, 1, 'FORMED', NULL, JSON_ARRAY(31, 32), 21, '2026-01-02 10:00:00', 1);

INSERT INTO unique_propositions (id, unique_proposition_set_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, provenance) VALUES
  (101, 3, 1, 'p1', '命题一', 1, NULL, 'GF', NULL, 0,  5,  NULL, NULL, 1, 'ADOPTED'),
  (102, 3, 1, 'p2', '命题二', 1, NULL, 'GF', NULL, 5,  10, NULL, NULL, 2, 'ADOPTED'),
  (103, 3, 1, 'p3', '命题三', 2, NULL, 'GM', NULL, 10, 15, NULL, NULL, 3, 'ADOPTED'),
  (104, 3, 1, 'p4', '命题四', 1, NULL, 'GF', NULL, 15, 20, NULL, NULL, 4, 'ADOPTED'),
  (105, 3, 1, 'p5', '命题五', 3, NULL, 'SM', NULL, 20, 25, NULL, NULL, 5, 'ADOPTED');

-- 5) 个人命题版本 #30（FROZEN）与个人命题 #1001
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (30, 42, 1, 11, 'PROPOSITION', 1, 1, 'FROZEN', NULL, '2026-01-02 09:00:00', '2026-01-02 09:30:00', 1);

INSERT INTO propositions (id, annotation_version_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, source) VALUES
  (1001, 30, 1, 'p1', '被告应当支付欠款', 2, NULL, 'GM', NULL, 4, 13, NULL, NULL, 1, 'ANNOTATOR');

-- 6) 个人关系版本 #31/#32（SUBMITTED，基线唯一命题集 #3）
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (31, 42, 1, 11, 'RELATION', 1, 1, 'SUBMITTED', 3, '2026-01-02 10:30:00', NULL, 1),
  (32, 42, 1, 12, 'RELATION', 1, 1, 'SUBMITTED', 3, '2026-01-02 10:40:00', NULL, 1);

-- 7) 个人关系 #301/#302/#303（dedup_key 逻辑格式：type|端点 ref，S/A 有序、J/M/I 端点排序）
INSERT INTO relations (id, annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code, relation_type_id, type_code, dedup_key, status, status_reason, version) VALUES
  (301, 31, 1, 3, 'r1', 1, 'S', 'S|p1|p2',    'ACTIVE', NULL, 1),
  (302, 31, 1, 3, 'r2', 2, 'A', 'A|p3|r1',    'ACTIVE', NULL, 1),
  (303, 31, 1, 3, 'r3', 3, 'J', 'J|p2|p4|p5', 'ACTIVE', NULL, 1);

-- 8) 关系端点 7 条（#302 的 ordinal 1 为嵌套端点，指向子关系 #301；端点命题外键指向 unique_propositions）
INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal, endpoint_role, endpoint_type, proposition_id, child_relation_id) VALUES
  (301, 31, 3, 0, 'SOURCE', 'PROPOSITION', 101,  NULL),
  (301, 31, 3, 1, 'TARGET', 'PROPOSITION', 102,  NULL),
  (302, 31, 3, 0, 'SOURCE', 'PROPOSITION', 103,  NULL),
  (302, 31, 3, 1, 'TARGET', 'RELATION',    NULL, 301),
  (303, 31, 3, 0, 'MEMBER', 'PROPOSITION', 102,  NULL),
  (303, 31, 3, 1, 'MEMBER', 'PROPOSITION', 104,  NULL),
  (303, 31, 3, 2, 'MEMBER', 'PROPOSITION', 105,  NULL);
