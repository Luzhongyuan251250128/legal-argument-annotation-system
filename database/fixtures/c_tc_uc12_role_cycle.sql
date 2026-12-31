-- ============================================================
-- LAAS P3 夹具 · TC-UC12-04c 角色图成环（仅 BR-87.ROLE_GRAPH 失败）
-- 位置：database/fixtures/c_tc_uc12_role_cycle.sql（db-migration owner）
-- 加载：schema_v2.sql → 00_seed_base.sql → 本文件（**自包含**：不叠加 a / a_prime / b / c_base）
-- 仅纯数据 INSERT（无 DDL / 无种子 / 无 USE / 无 CREATE DATABASE / 无 UPDATE/DELETE / 不依赖 SOURCE）
-- 引用种子（不重插）：指南 #1（v1.2）、关系类型 #1-#5、要素类型 #1-#12、夹具用户 #8/#11/#12/#21
--
-- 覆盖的 TC（表 7-1）：
--   TC-UC12-04c | 角色图无根/多根/成环（仅 BR-87.ROLE_GRAPH 失败）| 基线 C：关系为 A(p1,p2)、S(p2,p3)、S(p3,p1)（成环）
--   期望：POST …/relation-adjudication/submit → 422 VALIDATION_ROLE_GRAPH_INVALID，
--         data=DiagramCheckReport{failedChecks:['BR-87.ROLE_GRAPH'], roleGraph.cycles 非空}；事务回滚无落库。
--
-- 设计要点（为什么只应有一个 failedCheck）：
--   · 唯一命题集 #3 只含 p1/p2/p3 三条（不是 5 条），使「命题图元数=命题数、关系图元数=关系条数、
--     无孤立节点」三项均成立（BR-56 通过），把失败面收敛到 BR-87.ROLE_GRAPH；
--   · 两个关系版本（#31/#32）给出同样的三条关系（A(p1,p2)、S(p2,p3)、S(p3,p1)），
--     无论裁定采纳哪个版本，角色图闭环 p1→p2→p3→p1 都成立；
--   · 草稿布局 #55 的节点/边与三条关系一致（3 命题图元 + 3 关系图元，无孤立节点）。
--
-- 固定 id：documents #1 / tasks #88 / task_documents #42（RELATION_ADJUDICATING, v8）/
--   members #11/#12/#21 / unique_proposition_sets #3（FORMED）+ unique_propositions #101..#103 /
--   annotation_versions #30（PROPOSITION FROZEN）、#31/#32（RELATION SUBMITTED）/
--   relations #301/#302/#303（版本 #31）与 #311/#312/#313（版本 #32）/
--   adjudications #55（RELATION DRAFT v1）/ diagram_layouts(ADJUDICATION_DRAFT, #55)
-- 字符索引口径同 a.sql（UTF-16 码元 [start,end)）；documents #1 文本 33 码元。
-- ============================================================

-- 1) 文书数据池
INSERT INTO documents (id, doc_code, title, doc_type, case_type, source_text, text_length_utf16, source_hash, reason_start, reason_end, reason_status, uploaded_by, version) VALUES
  (1, 'D1', '夹具文书1（借款纠纷）', 'TXT', 'ordinary',
   '本院认为，被告应当支付欠款。判决如下：被告于本判决生效之日起支付。',
   33, 'a9afa0eaeb34a0f16f6a431d74e303bc5e16e52ad39d0e07baae91c90d44b0dc',
   0, 33, 'AUTO', 8, 1);

-- 2) 任务与任务-文书（关系裁定中，无快照/无唯一关系集）
INSERT INTO tasks (id, task_code, name, guideline_version_id, expert_referral_enabled, expert_backfill_days, status, created_by, version) VALUES
  (88, 'T88', '夹具任务88（P3：角色图成环，仅 BR-87 失败）', 1, 1, 7, 'PENDING_RELATION_ADJUDICATION', 8, 1);

INSERT INTO task_documents (id, task_id, document_id, guideline_version_id, sequence_no, current_round, doc_state, active_unique_prop_set_id, active_unique_rel_set_id, version) VALUES
  (42, 88, 1, 1, 1, 1, 'RELATION_ADJUDICATING', 3, NULL, 8);

-- 3) 文书人员分配
INSERT INTO task_document_members (id, task_document_id, user_id, member_role, assigned_by) VALUES
  (11, 42, 11, 'ANNOTATOR', 8),
  (12, 42, 12, 'ANNOTATOR', 8),
  (21, 42, 21, 'ADJUDICATOR', 8);

-- 4) 唯一命题集 #3（FORMED）与唯一命题 #101..#103（仅 3 条：p1/p2/p3）
INSERT INTO unique_proposition_sets (id, task_document_id, guideline_version_id, round_no, revision_no, status, supersedes_set_id, based_on_version_ids, formed_by, formed_at, version) VALUES
  (3, 42, 1, 1, 1, 'FORMED', NULL, JSON_ARRAY(31, 32), 21, '2026-01-02 10:00:00', 1);

INSERT INTO unique_propositions (id, unique_proposition_set_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, provenance) VALUES
  (101, 3, 1, 'p1', '命题一', 1, NULL, 'GF', NULL, 0,  5,  NULL, NULL, 1, 'ADOPTED'),
  (102, 3, 1, 'p2', '命题二', 1, NULL, 'GF', NULL, 5,  10, NULL, NULL, 2, 'ADOPTED'),
  (103, 3, 1, 'p3', '命题三', 2, NULL, 'GM', NULL, 10, 15, NULL, NULL, 3, 'ADOPTED');

-- 5) 个人命题版本 #30（FROZEN）+ 个人命题 #1001；个人关系版本 #31/#32（SUBMITTED，基线 #3）
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (30, 42, 1, 11, 'PROPOSITION', 1, 1, 'FROZEN',    NULL, '2026-01-02 09:00:00', '2026-01-02 09:30:00', 1),
  (31, 42, 1, 11, 'RELATION',    1, 1, 'SUBMITTED', 3,    '2026-01-02 10:30:00', NULL, 1),
  (32, 42, 1, 12, 'RELATION',    1, 1, 'SUBMITTED', 3,    '2026-01-02 10:40:00', NULL, 1);

INSERT INTO propositions (id, annotation_version_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, source) VALUES
  (1001, 30, 1, 'p1', '被告应当支付欠款', 2, NULL, 'GM', NULL, 4, 13, NULL, NULL, 1, 'ANNOTATOR');

-- 6) 个人关系：A(p1,p2)、S(p2,p3)、S(p3,p1)（两个版本相同 → 角色图闭环 p1→p2→p3→p1）
INSERT INTO relations (id, annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code, relation_type_id, type_code, dedup_key, status, status_reason, version) VALUES
  (301, 31, 1, 3, 'r1', 2, 'A', 'A|p1|p2', 'ACTIVE', NULL, 1),
  (302, 31, 1, 3, 'r2', 1, 'S', 'S|p2|p3', 'ACTIVE', NULL, 1),
  (303, 31, 1, 3, 'r3', 1, 'S', 'S|p3|p1', 'ACTIVE', NULL, 1),
  (311, 32, 1, 3, 'r1', 2, 'A', 'A|p1|p2', 'ACTIVE', NULL, 1),
  (312, 32, 1, 3, 'r2', 1, 'S', 'S|p2|p3', 'ACTIVE', NULL, 1),
  (313, 32, 1, 3, 'r3', 1, 'S', 'S|p3|p1', 'ACTIVE', NULL, 1);

-- 7) 个人关系端点 12 条（S/A 有序：ordinal 0=SOURCE、1=TARGET；端点命题指向唯一命题 #101..#103）
INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal, endpoint_role, endpoint_type, proposition_id, child_relation_id) VALUES
  (301, 31, 3, 0, 'SOURCE', 'PROPOSITION', 101, NULL),
  (301, 31, 3, 1, 'TARGET', 'PROPOSITION', 102, NULL),
  (302, 31, 3, 0, 'SOURCE', 'PROPOSITION', 102, NULL),
  (302, 31, 3, 1, 'TARGET', 'PROPOSITION', 103, NULL),
  (303, 31, 3, 0, 'SOURCE', 'PROPOSITION', 103, NULL),
  (303, 31, 3, 1, 'TARGET', 'PROPOSITION', 101, NULL),
  (311, 32, 3, 0, 'SOURCE', 'PROPOSITION', 101, NULL),
  (311, 32, 3, 1, 'TARGET', 'PROPOSITION', 102, NULL),
  (312, 32, 3, 0, 'SOURCE', 'PROPOSITION', 102, NULL),
  (312, 32, 3, 1, 'TARGET', 'PROPOSITION', 103, NULL),
  (313, 32, 3, 0, 'SOURCE', 'PROPOSITION', 103, NULL),
  (313, 32, 3, 1, 'TARGET', 'PROPOSITION', 101, NULL);

-- 8) 关系裁定草稿 #55（DRAFT v1，基线唯一命题集 #3）
INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id, unique_relation_set_id, declare_no_relation, no_relation_reason, based_on_version_ids, legacy_decisions_json, submitted_at, version) VALUES
  (55, 42, 'RELATION', 1, 21, 'DRAFT', 3, NULL, 0, NULL, NULL, NULL, NULL, 1);

-- 9) 草稿布局（owner_type='ADJUDICATION_DRAFT'、owner_id=#55）：3 命题图元 + 3 关系图元、无孤立节点
INSERT INTO diagram_layouts (owner_type, owner_id, layout_json, rendered_json, diagram_hash, canvas_w, canvas_h, zoom, layout_version, updated_by) VALUES
  ('ADJUDICATION_DRAFT', 55,
   JSON_OBJECT(
     'canvas', JSON_OBJECT('width', 1000, 'height', 720),
     'zoom', 1.0,
     'nodes', JSON_ARRAY(
       JSON_OBJECT('id', 'p1', 'kind', 'proposition', 'x', 160, 'y', 140),
       JSON_OBJECT('id', 'p2', 'kind', 'proposition', 'x', 420, 'y', 140),
       JSON_OBJECT('id', 'p3', 'kind', 'proposition', 'x', 290, 'y', 360),
       JSON_OBJECT('id', 'r1', 'kind', 'relation',    'x', 290, 'y', 60),
       JSON_OBJECT('id', 'r2', 'kind', 'relation',    'x', 500, 'y', 250),
       JSON_OBJECT('id', 'r3', 'kind', 'relation',    'x', 80,  'y', 250)
     ),
     'edges', JSON_ARRAY(
       JSON_OBJECT('from', 'p1', 'to', 'r1'), JSON_OBJECT('from', 'r1', 'to', 'p2'),
       JSON_OBJECT('from', 'p2', 'to', 'r2'), JSON_OBJECT('from', 'r2', 'to', 'p3'),
       JSON_OBJECT('from', 'p3', 'to', 'r3'), JSON_OBJECT('from', 'r3', 'to', 'p1')
     )
   ),
   NULL, NULL, 1000, 720, 1.00, 1, 21);
