-- ============================================================
-- LAAS P3 夹具 · TC-UC12-05a/05b 空关系（关系候选集为空）
-- 位置：database/fixtures/c_tc_uc12_empty_relations.sql（db-migration owner）
-- 加载：schema_v2.sql → 00_seed_base.sql → 本文件（**自包含**：不叠加 a / a_prime / b / c_base）
-- 仅纯数据 INSERT（无 DDL / 无种子 / 无 USE / 无 CREATE DATABASE / 无 UPDATE/DELETE / 不依赖 SOURCE）
-- 引用种子（不重插）：指南 #1（v1.2）、关系类型 #1-#5、要素类型 #1-#12、夹具用户 #8/#11/#12/#21
--
-- 覆盖的 TC（表 7-1）：
--   TC-UC12-05a | 空关系未声明 → 拒绝 | 基线：关系集候选为空（#31/#32 均无 relations 行）、#55 DRAFT v1；
--     POST …/relation-adjudication/submit（declareNoRelation:false）→ 422 VALIDATION_EMPTY_RELATION_NOT_DECLARED，
--     无唯一关系集/快照/幂等行，文书/草稿不变。
--   TC-UC12-05b | 空关系显式声明通过（BR-56 豁免）| 同一前置，declareNoRelation:true + noRelationReason
--     去空白 ≥10 字 → 200 relationCount:0、declareNoRelation:true，unique_relation_sets.declare_no_relation=1
--     （chk_urs_empty_reason 满足）、unique_relations 0 行、快照 1 行。
--
-- 固定 id：documents #1 / tasks #88 / task_documents #42（RELATION_ADJUDICATING, v8）/
--   members #11/#12/#21 / unique_proposition_sets #3（FORMED）+ unique_propositions #101..#105 /
--   annotation_versions #30（PROPOSITION FROZEN）、#31/#32（RELATION SUBMITTED，零 relations 行）/
--   propositions #1001 / adjudications #55（RELATION DRAFT v1）/
--   diagram_layouts(ADJUDICATION_DRAFT, #55)（5 命题图元、0 关系图元、0 边）
-- 说明：本文件**不**插入任何 relations / relation_endpoints / unique_relation_* 行（空关系场景的本体）。
-- 字符索引口径同 a.sql（UTF-16 码元 [start,end)）；documents #1 文本 33 码元。
-- ============================================================

-- 1) 文书数据池
INSERT INTO documents (id, doc_code, title, doc_type, case_type, source_text, text_length_utf16, source_hash, reason_start, reason_end, reason_status, uploaded_by, version) VALUES
  (1, 'D1', '夹具文书1（借款纠纷）', 'TXT', 'ordinary',
   '本院认为，被告应当支付欠款。判决如下：被告于本判决生效之日起支付。',
   33, 'a9afa0eaeb34a0f16f6a431d74e303bc5e16e52ad39d0e07baae91c90d44b0dc',
   0, 33, 'AUTO', 8, 1);

-- 2) 任务与任务-文书（关系裁定中；无唯一关系集）
INSERT INTO tasks (id, task_code, name, guideline_version_id, expert_referral_enabled, expert_backfill_days, status, created_by, version) VALUES
  (88, 'T88', '夹具任务88（P3：空关系候选，未声明）', 1, 1, 7, 'PENDING_RELATION_ADJUDICATION', 8, 1);

INSERT INTO task_documents (id, task_id, document_id, guideline_version_id, sequence_no, current_round, doc_state, active_unique_prop_set_id, active_unique_rel_set_id, version) VALUES
  (42, 88, 1, 1, 1, 1, 'RELATION_ADJUDICATING', 3, NULL, 8);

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

-- 5) 个人命题版本 #30（FROZEN）+ 个人命题 #1001；
--    个人关系版本 #31/#32（SUBMITTED，基线 #3）——**两个版本均无 relations 行**（空关系候选）
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (30, 42, 1, 11, 'PROPOSITION', 1, 1, 'FROZEN',    NULL, '2026-01-02 09:00:00', '2026-01-02 09:30:00', 1),
  (31, 42, 1, 11, 'RELATION',    1, 1, 'SUBMITTED', 3,    '2026-01-02 10:30:00', NULL, 1),
  (32, 42, 1, 12, 'RELATION',    1, 1, 'SUBMITTED', 3,    '2026-01-02 10:40:00', NULL, 1);

INSERT INTO propositions (id, annotation_version_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, source) VALUES
  (1001, 30, 1, 'p1', '被告应当支付欠款', 2, NULL, 'GM', NULL, 4, 13, NULL, NULL, 1, 'ANNOTATOR');

-- 6) 关系裁定草稿 #55（DRAFT v1，基线唯一命题集 #3；declare_no_relation=0：草稿阶段尚未声明）
INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id, unique_relation_set_id, declare_no_relation, no_relation_reason, based_on_version_ids, legacy_decisions_json, submitted_at, version) VALUES
  (55, 42, 'RELATION', 1, 21, 'DRAFT', 3, NULL, 0, NULL, NULL, NULL, NULL, 1);

-- 7) 草稿布局（owner_type='ADJUDICATION_DRAFT'、owner_id=#55）：5 命题图元、0 关系图元、0 边
INSERT INTO diagram_layouts (owner_type, owner_id, layout_json, rendered_json, diagram_hash, canvas_w, canvas_h, zoom, layout_version, updated_by) VALUES
  ('ADJUDICATION_DRAFT', 55,
   JSON_OBJECT(
     'canvas', JSON_OBJECT('width', 1000, 'height', 720),
     'zoom', 1.0,
     'nodes', JSON_ARRAY(
       JSON_OBJECT('id', 'p1', 'kind', 'proposition', 'x', 100, 'y', 100),
       JSON_OBJECT('id', 'p2', 'kind', 'proposition', 'x', 300, 'y', 100),
       JSON_OBJECT('id', 'p3', 'kind', 'proposition', 'x', 500, 'y', 100),
       JSON_OBJECT('id', 'p4', 'kind', 'proposition', 'x', 700, 'y', 100),
       JSON_OBJECT('id', 'p5', 'kind', 'proposition', 'x', 900, 'y', 100)
     ),
     'edges', JSON_ARRAY()
   ),
   NULL, NULL, 1000, 720, 1.00, 1, 21);
