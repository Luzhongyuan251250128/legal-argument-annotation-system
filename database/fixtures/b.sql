-- ============================================================
-- LAAS 测试夹具 · 基线 B（关系裁定草稿 + 草稿布局）
-- 位置：database/fixtures/b.sql；前置：schema_v2.sql + 00_seed_base.sql
-- 内容 = 基线 A′ 全量行 + 增量（单文件自包含，不叠加 a.sql / a_prime.sql）：
--   diagram_layouts(owner_type='ADJUDICATION_DRAFT', owner_id=#55) 命中 uk_layout_owner
--   （#55 为 adjudications 草稿行；多态 owner 无 FK，G9）
-- 仅纯数据 INSERT（无 DDL / 无种子 / 无 USE / 无 CREATE DATABASE / 不依赖 SOURCE）
-- 字符索引/切片样例同 a_prime.sql（documents #1 33 码元、#1001 [4,13)；
--   documents #2 代理对、#1002 [5,15)）；#1001 已按 R-DB-01 裁决固定 [4,13)（见 a.sql 头注释）
-- ============================================================

-- 1) 文书数据池
INSERT INTO documents (id, doc_code, title, doc_type, case_type, source_text, text_length_utf16, source_hash, reason_start, reason_end, reason_status, uploaded_by, version) VALUES
  (1, 'D1', '夹具文书1（借款纠纷）', 'TXT', 'ordinary',
   '本院认为，被告应当支付欠款。判决如下：被告于本判决生效之日起支付。',
   33, 'a9afa0eaeb34a0f16f6a431d74e303bc5e16e52ad39d0e07baae91c90d44b0dc',
   0, 33, 'AUTO', 8, 1),
  (2, 'D2', '夹具文书2（增补平面字符/代理对样例）', 'TXT', 'ordinary',
   '本院认为，被告😀应当支付欠款。',
   16, '131bc1986a986626ba11832cf92e24bc2b94df47490a7266592d70f86a2de09e',
   0, 16, 'AUTO', 8, 1);

-- 2) 任务与任务-文书
INSERT INTO tasks (id, task_code, name, guideline_version_id, expert_referral_enabled, expert_backfill_days, status, created_by, version) VALUES
  (88, 'T88', '夹具任务88（基线B：草稿+草稿布局）', 1, 1, 7, 'PENDING_RELATION_ADJUDICATION', 8, 1),
  (90, 'T90', '夹具任务90（代理对样例，独立于 #88/#42）', 1, 0, 7, 'ANNOTATING', 8, 1);

INSERT INTO task_documents (id, task_id, document_id, guideline_version_id, sequence_no, current_round, doc_state, active_unique_prop_set_id, active_unique_rel_set_id, version) VALUES
  (42, 88, 1, 1, 1, 1, 'RELATION_ADJUDICATING', 3, NULL, 8),
  (45, 90, 2, 1, 1, 1, 'PROPOSITION_ANNOTATING', NULL, NULL, 1);

-- 3) 文书人员分配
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

-- 5) 个人命题版本 #30（FROZEN）+#1001；#33（DRAFT）+#1002
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (30, 42, 1, 11, 'PROPOSITION', 1, 1, 'FROZEN', NULL, '2026-01-02 09:00:00', '2026-01-02 09:30:00', 1),
  (33, 45, 1, 11, 'PROPOSITION', 1, 1, 'DRAFT',  NULL, NULL, NULL, 1);

INSERT INTO propositions (id, annotation_version_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, source) VALUES
  (1001, 30, 1, 'p1', '被告应当支付欠款',   2, NULL, 'GM', NULL, 4, 13, NULL, NULL, 1, 'ANNOTATOR'),
  (1002, 33, 1, 'p1', '被告😀应当支付欠款', 1, NULL, 'GF', NULL, 5, 15, NULL, NULL, 1, 'ANNOTATOR');

-- 6) 个人关系版本 #31/#32（SUBMITTED，基线 #3）
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (31, 42, 1, 11, 'RELATION', 1, 1, 'SUBMITTED', 3, '2026-01-02 10:30:00', NULL, 1),
  (32, 42, 1, 12, 'RELATION', 1, 1, 'SUBMITTED', 3, '2026-01-02 10:40:00', NULL, 1);

-- 7) 个人关系 #301/#302/#303
INSERT INTO relations (id, annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code, relation_type_id, type_code, dedup_key, status, status_reason, version) VALUES
  (301, 31, 1, 3, 'r1', 1, 'S', 'S|p1|p2',    'ACTIVE', NULL, 1),
  (302, 31, 1, 3, 'r2', 2, 'A', 'A|p3|r1',    'ACTIVE', NULL, 1),
  (303, 31, 1, 3, 'r3', 3, 'J', 'J|p2|p4|p5', 'ACTIVE', NULL, 1);

-- 8) 关系端点 7 条
INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal, endpoint_role, endpoint_type, proposition_id, child_relation_id) VALUES
  (301, 31, 3, 0, 'SOURCE', 'PROPOSITION', 101,  NULL),
  (301, 31, 3, 1, 'TARGET', 'PROPOSITION', 102,  NULL),
  (302, 31, 3, 0, 'SOURCE', 'PROPOSITION', 103,  NULL),
  (302, 31, 3, 1, 'TARGET', 'RELATION',    NULL, 301),
  (303, 31, 3, 0, 'MEMBER', 'PROPOSITION', 102,  NULL),
  (303, 31, 3, 1, 'MEMBER', 'PROPOSITION', 104,  NULL),
  (303, 31, 3, 2, 'MEMBER', 'PROPOSITION', 105,  NULL);

-- 9) 关系裁定草稿 #55（DRAFT，version=1）
INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id, unique_relation_set_id, declare_no_relation, no_relation_reason, based_on_version_ids, legacy_decisions_json, submitted_at, version) VALUES
  (55, 42, 'RELATION', 1, 21, 'DRAFT', 3, NULL, 0, NULL, NULL, NULL, NULL, 1);

-- 10) 草稿布局（owner_type='ADJUDICATION_DRAFT'、owner_id=#55，命中 uk_layout_owner）
INSERT INTO diagram_layouts (owner_type, owner_id, layout_json, rendered_json, diagram_hash, canvas_w, canvas_h, zoom, layout_version, updated_by) VALUES
  ('ADJUDICATION_DRAFT', 55,
   JSON_OBJECT(
     'canvas', JSON_OBJECT('width', 1000, 'height', 720),
     'zoom', 1.0,
     'nodes', JSON_ARRAY(
       JSON_OBJECT('id', 'p1', 'kind', 'proposition', 'x', 120, 'y', 120),
       JSON_OBJECT('id', 'p2', 'kind', 'proposition', 'x', 360, 'y', 120),
       JSON_OBJECT('id', 'p3', 'kind', 'proposition', 'x', 120, 'y', 300),
       JSON_OBJECT('id', 'p4', 'kind', 'proposition', 'x', 360, 'y', 300),
       JSON_OBJECT('id', 'p5', 'kind', 'proposition', 'x', 600, 'y', 300),
       JSON_OBJECT('id', 'r1', 'kind', 'relation',    'x', 240, 'y', 60),
       JSON_OBJECT('id', 'r2', 'kind', 'relation',    'x', 240, 'y', 240),
       JSON_OBJECT('id', 'r3', 'kind', 'relation',    'x', 480, 'y', 360)
     ),
     'edges', JSON_ARRAY(
       JSON_OBJECT('from', 'p1', 'to', 'r1'), JSON_OBJECT('from', 'r1', 'to', 'p2'),
       JSON_OBJECT('from', 'p3', 'to', 'r2'), JSON_OBJECT('from', 'r2', 'to', 'r1'),
       JSON_OBJECT('from', 'p2', 'to', 'r3'), JSON_OBJECT('from', 'r3', 'to', 'p4'),
       JSON_OBJECT('from', 'r3', 'to', 'p5')
     )
   ),
   NULL, NULL, 1000, 720, 1.00, 1, 21);
