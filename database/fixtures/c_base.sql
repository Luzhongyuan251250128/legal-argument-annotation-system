-- ============================================================
-- LAAS 测试夹具 · 基线 C（脏/边界数据）
-- 位置：database/fixtures/c_base.sql；前置：schema_v2.sql + 00_seed_base.sql
-- 仅纯数据 INSERT（无 DDL / 无种子 / 无 USE / 无 CREATE DATABASE / 不依赖 SOURCE）
-- 单独加载（不叠加 a/a_prime/b）；P3 的 c_tc_uc12_*.sql 是**自包含终态夹具**（自带全部行），
--   同样单独加载（不叠加本文件与 a/a_prime/b）：schema_v2 → 00_seed_base → 仅再加载 c_tc_uc12_*.sql 之一
-- 覆盖的 C 类场景（表 7-0/7-1）：
--   ① task #88 / doc #1 / td #42：关系裁定草稿 #55 DRAFT v1；relations
--      #301 PENDING_RELABEL、#303 PENDING_TIE、#304 M 与 #303 J 同端点集并存（J/M 并存）
--      → TC-UC12-06/09
--   ② user #31 的 member_role='ANNOTATOR' 成员行（账户含 adjudicator 角色；受
--      uk_tdm_td_user 限制不写同文书双角色行）+ annotation_versions #34(annotator #31)
--      → TC-UC12-08 独立性冲突（conflictRole='ANNOTATOR'）
--   ③ expert_referrals #71 PENDING / #72 SUSPENDED / #73 RESOLVED / #74 WITHDRAWN
--      → TC-UC12-10b 四态
--   ④ task #87（expert_referral_enabled=0）/ doc #3 / td #41 → TC-UC12-10a
--   ⑤ task #89 双文书：td #43 ADJUDICATED（空关系显式声明 urs #704 + 快照 #902）、
--      td #44 RELATION_ADJUDICATING 且 active_unique_prop_set_id=NULL、无 FORM 唯一命题集
--      （「无 FORM 集」脏数据）→ TC-UC14-13
-- 字符索引口径同 a.sql（UTF-16 码元 [start,end)）；documents #1 33 码元
-- ============================================================

-- ============================================================
-- A. task #88 / documents #1 / task_documents #42（含脏数据关系与专家裁决四态）
-- ============================================================
INSERT INTO documents (id, doc_code, title, doc_type, case_type, source_text, text_length_utf16, source_hash, reason_start, reason_end, reason_status, uploaded_by, version) VALUES
  (1, 'D1', '夹具文书1（借款纠纷）', 'TXT', 'ordinary',
   '本院认为，被告应当支付欠款。判决如下：被告于本判决生效之日起支付。',
   33, 'a9afa0eaeb34a0f16f6a431d74e303bc5e16e52ad39d0e07baae91c90d44b0dc',
   0, 33, 'AUTO', 8, 1);

INSERT INTO tasks (id, task_code, name, guideline_version_id, expert_referral_enabled, expert_backfill_days, status, created_by, version) VALUES
  (88, 'T88', '夹具任务88（基线C：脏/边界）', 1, 1, 7, 'PENDING_RELATION_ADJUDICATION', 8, 1);

INSERT INTO task_documents (id, task_id, document_id, guideline_version_id, sequence_no, current_round, doc_state, active_unique_prop_set_id, active_unique_rel_set_id, version) VALUES
  (42, 88, 1, 1, 1, 1, 'RELATION_ADJUDICATING', 3, NULL, 8);

-- 成员：#31 为 ANNOTATOR 脏数据行（账户 roles 含 adjudicator），#21 为唯一裁定人
INSERT INTO task_document_members (id, task_document_id, user_id, member_role, assigned_by) VALUES
  (11, 42, 11, 'ANNOTATOR', 8),
  (12, 42, 12, 'ANNOTATOR', 8),
  (21, 42, 21, 'ADJUDICATOR', 8),
  (31, 42, 31, 'ANNOTATOR', 8);

INSERT INTO unique_proposition_sets (id, task_document_id, guideline_version_id, round_no, revision_no, status, supersedes_set_id, based_on_version_ids, formed_by, formed_at, version) VALUES
  (3, 42, 1, 1, 1, 'FORMED', NULL, JSON_ARRAY(31, 32), 21, '2026-01-02 10:00:00', 1);

INSERT INTO unique_propositions (id, unique_proposition_set_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, provenance) VALUES
  (101, 3, 1, 'p1', '命题一', 1, NULL, 'GF', NULL, 0,  5,  NULL, NULL, 1, 'ADOPTED'),
  (102, 3, 1, 'p2', '命题二', 1, NULL, 'GF', NULL, 5,  10, NULL, NULL, 2, 'ADOPTED'),
  (103, 3, 1, 'p3', '命题三', 2, NULL, 'GM', NULL, 10, 15, NULL, NULL, 3, 'ADOPTED'),
  (104, 3, 1, 'p4', '命题四', 1, NULL, 'GF', NULL, 15, 20, NULL, NULL, 4, 'ADOPTED'),
  (105, 3, 1, 'p5', '命题五', 3, NULL, 'SM', NULL, 20, 25, NULL, NULL, 5, 'ADOPTED');

-- #30（#11 命题版 FROZEN）、#34（#31 命题版 FROZEN，TC-08 用）、#31/#32（关系版 SUBMITTED）
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (30, 42, 1, 11, 'PROPOSITION', 1, 1, 'FROZEN', NULL, '2026-01-02 09:00:00', '2026-01-02 09:30:00', 1),
  (34, 42, 1, 31, 'PROPOSITION', 1, 1, 'FROZEN', NULL, '2026-01-02 09:10:00', '2026-01-02 09:40:00', 1),
  (31, 42, 1, 11, 'RELATION', 1, 1, 'SUBMITTED', 3, '2026-01-02 10:30:00', NULL, 1),
  (32, 42, 1, 12, 'RELATION', 1, 1, 'SUBMITTED', 3, '2026-01-02 10:40:00', NULL, 1);

INSERT INTO propositions (id, annotation_version_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, source) VALUES
  (1001, 30, 1, 'p1', '被告应当支付欠款', 2, NULL, 'GM', NULL, 4, 13, NULL, NULL, 1, 'ANNOTATOR');

-- 脏关系：#301 PENDING_RELABEL、#303 PENDING_TIE、#304 M 与 #303 J 同端点集并存
INSERT INTO relations (id, annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code, relation_type_id, type_code, dedup_key, status, status_reason, version) VALUES
  (301, 31, 1, 3, 'r1', 1, 'S', 'S|p1|p2',    'PENDING_RELABEL', 'PENDING_RELABEL_DEMO', 1),
  (302, 31, 1, 3, 'r2', 2, 'A', 'A|p3|r1',    'ACTIVE',          NULL,                    1),
  (303, 31, 1, 3, 'r3', 3, 'J', 'J|p2|p4|p5', 'PENDING_TIE',     'PENDING_TIE_DEMO',      1),
  (304, 31, 1, 3, 'r4', 4, 'M', 'M|p2|p4|p5', 'PENDING_TIE',     'PENDING_TIE_DEMO',      1);

INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal, endpoint_role, endpoint_type, proposition_id, child_relation_id) VALUES
  (301, 31, 3, 0, 'SOURCE', 'PROPOSITION', 101,  NULL),
  (301, 31, 3, 1, 'TARGET', 'PROPOSITION', 102,  NULL),
  (302, 31, 3, 0, 'SOURCE', 'PROPOSITION', 103,  NULL),
  (302, 31, 3, 1, 'TARGET', 'RELATION',    NULL, 301),
  (303, 31, 3, 0, 'MEMBER', 'PROPOSITION', 102,  NULL),
  (303, 31, 3, 1, 'MEMBER', 'PROPOSITION', 104,  NULL),
  (303, 31, 3, 2, 'MEMBER', 'PROPOSITION', 105,  NULL),
  (304, 31, 3, 0, 'MEMBER', 'PROPOSITION', 102,  NULL),
  (304, 31, 3, 1, 'MEMBER', 'PROPOSITION', 104,  NULL),
  (304, 31, 3, 2, 'MEMBER', 'PROPOSITION', 105,  NULL);

INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id, unique_relation_set_id, declare_no_relation, no_relation_reason, based_on_version_ids, legacy_decisions_json, submitted_at, version) VALUES
  (55, 42, 'RELATION', 1, 21, 'DRAFT', 3, NULL, 0, NULL, NULL, NULL, NULL, 1);

-- 专家裁决四态 #71 PENDING / #72 SUSPENDED / #73 RESOLVED / #74 WITHDRAWN
INSERT INTO expert_referrals (id, task_document_id, adjudication_id, target_key, dispute_point, question, status, deadline_at, conclusion, attachment_path, created_by, resolved_by, resolved_at) VALUES
  (71, 42, 55, 'A|p3|r1',    '嵌套关系的反对对象存在分歧',       '子关系 r1 是否可作为 A 的端点？',   'PENDING',   '2026-01-09 10:00:00', NULL, NULL, 21, NULL, NULL),
  (72, 42, 55, 'J|p2|p4|p5', '组合关系元数存在分歧',             'J 的三元组合是否成立？',             'SUSPENDED', '2026-01-09 10:00:00', NULL, NULL, 21, NULL, NULL),
  (73, 42, 55, 'S|p1|p2',    '支持关系方向存在分歧',             'p1 是否支持 p2？',                   'RESOLVED',  '2026-01-09 10:00:00', '专家结论：p1 支持 p2，维持原判', NULL, 21, 21, '2026-01-03 15:00:00'),
  (74, 42, 55, 'M|p2|p4|p5', '匹配关系是否成立存在分歧',         'M 与 J 是否应二选一？',              'WITHDRAWN', '2026-01-09 10:00:00', NULL, NULL, 21, NULL, NULL);

-- ============================================================
-- B. task #87（expert_referral_enabled=0）/ documents #3 / task_documents #41
-- ============================================================
INSERT INTO documents (id, doc_code, title, doc_type, case_type, source_text, text_length_utf16, source_hash, reason_start, reason_end, reason_status, uploaded_by, version) VALUES
  (3, 'D3', '夹具文书3（专家裁决关闭场景）', 'TXT', 'ordinary',
   '本院认为，原告主张的借款事实成立，被告应当返还借款本金及利息。',
   31, '426c6cab42b2658f1b03e37619a3ef4ce2e303f345c03ccedff484159334ce7c',
   0, 31, 'AUTO', 8, 1);

INSERT INTO tasks (id, task_code, name, guideline_version_id, expert_referral_enabled, expert_backfill_days, status, created_by, version) VALUES
  (87, 'T87', '夹具任务87（专家裁决开关关闭）', 1, 0, 7, 'PENDING_RELATION_ADJUDICATION', 8, 1);

INSERT INTO task_documents (id, task_id, document_id, guideline_version_id, sequence_no, current_round, doc_state, active_unique_prop_set_id, active_unique_rel_set_id, version) VALUES
  (41, 87, 3, 1, 1, 1, 'RELATION_ADJUDICATING', 5, NULL, 8);

INSERT INTO task_document_members (id, task_document_id, user_id, member_role, assigned_by) VALUES
  (41, 41, 11, 'ANNOTATOR', 8),
  (42, 41, 12, 'ANNOTATOR', 8),
  (43, 41, 21, 'ADJUDICATOR', 8);

INSERT INTO unique_proposition_sets (id, task_document_id, guideline_version_id, round_no, revision_no, status, supersedes_set_id, based_on_version_ids, formed_by, formed_at, version) VALUES
  (5, 41, 1, 1, 1, 'FORMED', NULL, JSON_ARRAY(35, 36), 21, '2026-01-02 11:00:00', 1);

INSERT INTO unique_propositions (id, unique_proposition_set_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, provenance) VALUES
  (111, 5, 1, 'p1', '命题一', 1, NULL, 'GF', NULL, 0,  5,  NULL, NULL, 1, 'ADOPTED'),
  (112, 5, 1, 'p2', '命题二', 1, NULL, 'GF', NULL, 5,  10, NULL, NULL, 2, 'ADOPTED'),
  (113, 5, 1, 'p3', '命题三', 2, NULL, 'GM', NULL, 10, 15, NULL, NULL, 3, 'ADOPTED'),
  (114, 5, 1, 'p4', '命题四', 1, NULL, 'GF', NULL, 15, 20, NULL, NULL, 4, 'ADOPTED'),
  (115, 5, 1, 'p5', '命题五', 3, NULL, 'SM', NULL, 20, 25, NULL, NULL, 5, 'ADOPTED');

INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (35, 41, 1, 11, 'RELATION', 1, 1, 'SUBMITTED', 5, '2026-01-02 11:30:00', NULL, 1),
  (36, 41, 1, 12, 'RELATION', 1, 1, 'SUBMITTED', 5, '2026-01-02 11:40:00', NULL, 1);

INSERT INTO relations (id, annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code, relation_type_id, type_code, dedup_key, status, status_reason, version) VALUES
  (311, 35, 1, 5, 'r1', 1, 'S', 'S|p1|p2', 'ACTIVE', NULL, 1),
  (312, 36, 1, 5, 'r1', 1, 'S', 'S|p1|p2', 'ACTIVE', NULL, 1);

INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal, endpoint_role, endpoint_type, proposition_id, child_relation_id) VALUES
  (311, 35, 5, 0, 'SOURCE', 'PROPOSITION', 111, NULL),
  (311, 35, 5, 1, 'TARGET', 'PROPOSITION', 112, NULL),
  (312, 36, 5, 0, 'SOURCE', 'PROPOSITION', 111, NULL),
  (312, 36, 5, 1, 'TARGET', 'PROPOSITION', 112, NULL);

INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id, unique_relation_set_id, declare_no_relation, no_relation_reason, based_on_version_ids, legacy_decisions_json, submitted_at, version) VALUES
  (56, 41, 'RELATION', 1, 21, 'DRAFT', 5, NULL, 0, NULL, NULL, NULL, NULL, 1);

-- ============================================================
-- C. task #89 双文书：td #43 ADJUDICATED（空关系显式声明 + 快照 #902）；
--    td #44 RELATION_ADJUDICATING 且无 FORM 唯一命题集（「无 FORM 集」脏数据）
-- ============================================================
INSERT INTO documents (id, doc_code, title, doc_type, case_type, source_text, text_length_utf16, source_hash, reason_start, reason_end, reason_status, uploaded_by, version) VALUES
  (4, 'D4', '夹具文书4（空关系显式声明）', 'TXT', 'ordinary',
   '本院认为，双方合同合法有效，被告应当依约履行付款义务。',
   27, '05a1d4c178225c0bb89c8b0fa83e6f09eaf248d06565c9ec273a919767901a9c',
   0, 27, 'AUTO', 8, 1),
  (5, 'D5', '夹具文书5（未形成唯一命题集）', 'TXT', 'ordinary',
   '本院认为，被告的违约行为造成原告损失，应当承担赔偿责任。',
   28, '4333d70be37805630601bc51a3fee9b56b7a4667014025efd62efd203b5c41b2',
   0, 28, 'AUTO', 8, 1);

INSERT INTO tasks (id, task_code, name, guideline_version_id, expert_referral_enabled, expert_backfill_days, status, created_by, version) VALUES
  (89, 'T89', '夹具任务89（双文书：一已裁定、一未裁定）', 1, 1, 7, 'PENDING_RELATION_ADJUDICATION', 8, 1);

INSERT INTO task_documents (id, task_id, document_id, guideline_version_id, sequence_no, current_round, doc_state, active_unique_prop_set_id, active_unique_rel_set_id, version) VALUES
  (43, 89, 4, 1, 1, 1, 'ADJUDICATED',            6,    704,  9),
  (44, 89, 5, 1, 2, 1, 'RELATION_ADJUDICATING',  NULL, NULL, 1);

INSERT INTO task_document_members (id, task_document_id, user_id, member_role, assigned_by) VALUES
  (44, 43, 11, 'ANNOTATOR', 8),
  (45, 43, 21, 'ADJUDICATOR', 8),
  (46, 44, 11, 'ANNOTATOR', 8),
  (47, 44, 21, 'ADJUDICATOR', 8);

INSERT INTO unique_proposition_sets (id, task_document_id, guideline_version_id, round_no, revision_no, status, supersedes_set_id, based_on_version_ids, formed_by, formed_at, version) VALUES
  (6, 43, 1, 1, 1, 'FORMED', NULL, JSON_ARRAY(37), 21, '2026-01-02 12:00:00', 1);

INSERT INTO unique_propositions (id, unique_proposition_set_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, provenance) VALUES
  (121, 6, 1, 'p1', '命题一', 1, NULL, 'GF', NULL, 0,  5,  NULL, NULL, 1, 'ADOPTED'),
  (122, 6, 1, 'p2', '命题二', 1, NULL, 'GF', NULL, 5,  10, NULL, NULL, 2, 'ADOPTED'),
  (123, 6, 1, 'p3', '命题三', 2, NULL, 'GM', NULL, 10, 15, NULL, NULL, 3, 'ADOPTED'),
  (124, 6, 1, 'p4', '命题四', 1, NULL, 'GF', NULL, 15, 20, NULL, NULL, 4, 'ADOPTED'),
  (125, 6, 1, 'p5', '命题五', 3, NULL, 'SM', NULL, 20, 25, NULL, NULL, 5, 'ADOPTED');

INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (37, 43, 1, 11, 'PROPOSITION', 1, 1, 'FROZEN',    NULL, '2026-01-02 12:10:00', '2026-01-02 12:20:00', 1),
  (38, 43, 1, 11, 'RELATION',    1, 1, 'SUBMITTED', 6,    '2026-01-02 12:30:00', NULL, 1);

-- 空关系显式声明（declare_no_relation=1 + 理由去空白≥10 字，0 条 unique_relations）
INSERT INTO unique_relation_sets (id, task_document_id, guideline_version_id, round_no, revision_no, unique_proposition_set_id, status, declare_no_relation, no_relation_reason, based_on_version_ids, formed_by, formed_at, version) VALUES
  (704, 43, 1, 1, 1, 6, 'FORMED', 1, '本文书经裁定确认不存在命题关系', JSON_ARRAY(38), 21, '2026-01-02 12:40:00', 1);

INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id, unique_relation_set_id, declare_no_relation, no_relation_reason, based_on_version_ids, legacy_decisions_json, submitted_at, version) VALUES
  (57, 43, 'PROPOSITION', 1, 21, 'SUBMITTED', 6,    NULL, 0, NULL, NULL, NULL, '2026-01-02 12:25:00', 1),
  (58, 43, 'RELATION',    1, 21, 'SUBMITTED', 6,    704,  1, '本文书经裁定确认不存在命题关系', NULL, NULL, '2026-01-02 12:45:00', 1);

INSERT INTO export_snapshots (id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id, guideline_version_id, snapshot_json, content_hash, frozen_by, frozen_at) VALUES
  (902, 89, 43, 6, 704, 1,
   JSON_OBJECT(
     'guidelineVersion', 'v1.2',
     'guidelineVersionId', 1,
     'declareNoRelation', TRUE,
     'noRelationReason', '本文书经裁定确认不存在命题关系',
     'propositions', JSON_ARRAY(
       JSON_OBJECT('propCode', 'p1', 'start', 0, 'end', 5),
       JSON_OBJECT('propCode', 'p2', 'start', 5, 'end', 10),
       JSON_OBJECT('propCode', 'p3', 'start', 10, 'end', 15),
       JSON_OBJECT('propCode', 'p4', 'start', 15, 'end', 20),
       JSON_OBJECT('propCode', 'p5', 'start', 20, 'end', 25)
     ),
     'relations', JSON_ARRAY()
   ),
   'b5c5b0e3c9e4b5a1f0d9c8b7a6f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3', 21, '2026-01-02 12:50:00');
