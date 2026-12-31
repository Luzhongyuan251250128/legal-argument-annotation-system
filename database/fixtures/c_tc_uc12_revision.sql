-- ============================================================
-- LAAS P3 夹具 · TC-UC12-13 BR-82 修订唯一命题集后的终态
-- 位置：database/fixtures/c_tc_uc12_revision.sql（db-migration owner）
-- 加载：schema_v2.sql → 00_seed_base.sql → 本文件（**自包含**：不叠加 a / a_prime / b / c_base）
-- 仅纯数据 INSERT（无 DDL / 无种子 / 无 USE / 无 CREATE DATABASE / 无 UPDATE/DELETE / 不依赖 SOURCE）
-- 引用种子（不重插）：指南 #1（v1.2）、关系类型 #1-#5、要素类型 #1-#12、夹具用户 #8/#11/#12/#21
--
-- 覆盖的 TC（表 7-1）：
--   TC-UC12-13（① POST proposition-revisions → ② submit 409 → ③ RESOLVE_RELABEL 清零 → ④ submit 200）
--   本文件 = ④ 完成后的 DB 终态：
--     · 唯一命题集 #3 → SUPERSEDED（保留）、#4 → FORMED（revision_no=2、supersedes_set_id=#3）
--     · 唯一命题 #201..#205（集合 #4；#202 为修订后的 p2，provenance='RELABELED'）
--     · unique_proposition_revisions 5 行（#101→#201 KEPT、#102→#202 RELABELED、#103→#203 KEPT、
--       #104→#204 KEPT、#105→#205 KEPT）
--     · 个人 relation_endpoints 未改（仍指集合 #3 的 #101..#105）
--     · relations：#301/#303（版本 #31）已按 RESOLVE_RELABEL 回 ACTIVE；#311（版本 #32）REJECTED；
--       #302/#312 保持 ACTIVE 且 dedup_key 不变（未引用被修订的 p2）
--     · 唯一关系集 #702 以 #4 为基线（unique_proposition_set_id=#4），unique_relations 端点解析到
--       #201..#205、baseline_prop_set_id=#4、嵌套子关系 #711 同属 #702（复合 FK 全部满足）
--     · export_snapshots #901（唯一）、idempotency_records 1 行（K7）、audit_logs 4 行
--       （revise-propositions SUCCESS / rejected REJECTED / draft SUCCESS / submit SUCCESS）
--
-- 固定 id（与 tests/fixtures/ids.js 的 P3 段一致）：
--   REPLACED 命题集 #3、修订集 #4、唯一关系集 #702、唯一关系 #711..#713、快照 #901、幂等 K7
--
-- 口径说明（与设计表 7-1 / spec 的对照，均已登记）：
--   1) 唯一关系集 id：设计表 7-1 TC-UC12-13 ④ 写作 #701；本夹具按 docs/specs/db-migration.md §6.3
--      「修订集 #4/#702」与 tests/fixtures/ids.js 的 REVISION_UNIQUE_RELATION_SET_ID=702 取 **#702**
--      （正向终态的另一份夹具 c_tc_uc12_final.sql 用 #701）。两者是各自独立加载的终态夹具。
--   2) 修订后的 p2 边界：设计表 7-1 示例请求写 start:120,end:186（超出 documents #1 的 33 码元）；
--      本夹具按 documents #1 的实际长度取 [5,15)，并保持 chk_up_range（end_index > start_index）成立。
--      唯一命题文本为占位串（与 a.sql/c_base.sql 同风格），不参与字符索引断言。
--   3) relations #311/#312 落在版本 #32（供 affectedRelationIds=[301,303,311] 与「#302/#312 保持 ACTIVE」）。
--   4) request_hash / content_hash 为占位 64 hex；真实值由服务端 / SnapshotService 计算。
-- ============================================================

-- 1) 文书数据池
INSERT INTO documents (id, doc_code, title, doc_type, case_type, source_text, text_length_utf16, source_hash, reason_start, reason_end, reason_status, uploaded_by, version) VALUES
  (1, 'D1', '夹具文书1（借款纠纷）', 'TXT', 'ordinary',
   '本院认为，被告应当支付欠款。判决如下：被告于本判决生效之日起支付。',
   33, 'a9afa0eaeb34a0f16f6a431d74e303bc5e16e52ad39d0e07baae91c90d44b0dc',
   0, 33, 'AUTO', 8, 1);

-- 2) 任务与任务-文书（终态：修订 + 提交成功后已裁定；active 指针指向修订后的命题集 #4 与唯一关系集 #702）
INSERT INTO tasks (id, task_code, name, guideline_version_id, expert_referral_enabled, expert_backfill_days, status, created_by, version) VALUES
  (88, 'T88', '夹具任务88（P3 BR-82 修订终态：已裁定）', 1, 1, 7, 'ADJUDICATED', 8, 3);

INSERT INTO task_documents (id, task_id, document_id, guideline_version_id, sequence_no, current_round, doc_state, active_unique_prop_set_id, active_unique_rel_set_id, version) VALUES
  (42, 88, 1, 1, 1, 1, 'ADJUDICATED', 4, 702, 10);

-- 3) 文书人员分配
INSERT INTO task_document_members (id, task_document_id, user_id, member_role, assigned_by) VALUES
  (11, 42, 11, 'ANNOTATOR', 8),
  (12, 42, 12, 'ANNOTATOR', 8),
  (21, 42, 21, 'ADJUDICATOR', 8);

-- 4) 唯一命题集 #3（被修订 → SUPERSEDED，保留）与 #4（FORMED，revision_no=2，supersedes #3）
INSERT INTO unique_proposition_sets (id, task_document_id, guideline_version_id, round_no, revision_no, status, supersedes_set_id, based_on_version_ids, formed_by, formed_at, version) VALUES
  (3, 42, 1, 1, 1, 'SUPERSEDED', NULL, JSON_ARRAY(31, 32), 21, '2026-01-02 10:00:00', 2),
  (4, 42, 1, 1, 2, 'FORMED',     3,    JSON_ARRAY(31, 32), 21, '2026-01-02 11:10:00', 1);

-- 5) 唯一命题：集合 #3 的 #101..#105 保留；集合 #4 的 #201..#205（#202 = 修订后的 p2，RELABELED）
INSERT INTO unique_propositions (id, unique_proposition_set_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, provenance) VALUES
  (101, 3, 1, 'p1', '命题一', 1, NULL, 'GF', NULL, 0,  5,  NULL, NULL, 1, 'ADOPTED'),
  (102, 3, 1, 'p2', '命题二', 1, NULL, 'GF', NULL, 5,  10, NULL, NULL, 2, 'ADOPTED'),
  (103, 3, 1, 'p3', '命题三', 2, NULL, 'GM', NULL, 10, 15, NULL, NULL, 3, 'ADOPTED'),
  (104, 3, 1, 'p4', '命题四', 1, NULL, 'GF', NULL, 15, 20, NULL, NULL, 4, 'ADOPTED'),
  (105, 3, 1, 'p5', '命题五', 3, NULL, 'SM', NULL, 20, 25, NULL, NULL, 5, 'ADOPTED'),
  (201, 4, 1, 'p1', '命题一',           1, NULL, 'GF', NULL, 0,  5,  NULL, NULL, 1, 'ADOPTED'),
  (202, 4, 1, 'p2', '命题二（修订）',    1, NULL, 'GF', NULL, 5,  15, NULL, NULL, 2, 'RELABELED'),
  (203, 4, 1, 'p3', '命题三',           2, NULL, 'GM', NULL, 10, 15, NULL, NULL, 3, 'ADOPTED'),
  (204, 4, 1, 'p4', '命题四',           1, NULL, 'GF', NULL, 15, 20, NULL, NULL, 4, 'ADOPTED'),
  (205, 4, 1, 'p5', '命题五',           3, NULL, 'SM', NULL, 20, 25, NULL, NULL, 5, 'ADOPTED');

-- 6) BR-82 修订映射 5 行（#3 → #4；每个 from 命题唯一一行，chk_upr_set/chk_upr_action 满足）
INSERT INTO unique_proposition_revisions (task_document_id, from_prop_set_id, to_prop_set_id, from_proposition_id, to_proposition_id, action) VALUES
  (42, 3, 4, 101, 201, 'KEPT'),
  (42, 3, 4, 102, 202, 'RELABELED'),
  (42, 3, 4, 103, 203, 'KEPT'),
  (42, 3, 4, 104, 204, 'KEPT'),
  (42, 3, 4, 105, 205, 'KEPT');

-- 7) 个人命题版本 #30（FROZEN）+ 个人命题 #1001；个人关系版本 #31/#32（SUBMITTED，基线仍为 #3，不随修订改变）
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (30, 42, 1, 11, 'PROPOSITION', 1, 1, 'FROZEN',    NULL, '2026-01-02 09:00:00', '2026-01-02 09:30:00', 1),
  (31, 42, 1, 11, 'RELATION',    1, 1, 'SUBMITTED', 3,    '2026-01-02 10:30:00', NULL, 1),
  (32, 42, 1, 12, 'RELATION',    1, 1, 'SUBMITTED', 3,    '2026-01-02 10:40:00', NULL, 1);

INSERT INTO propositions (id, annotation_version_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, source) VALUES
  (1001, 30, 1, 'p1', '被告应当支付欠款', 2, NULL, 'GM', NULL, 4, 13, NULL, NULL, 1, 'ANNOTATOR');

-- 8) 个人关系：版本 #31（#301/#303 经 RESOLVE_RELABEL 重绑回 ACTIVE；#302 未引用 p2，键不变）
--    版本 #32（#311 经裁定 REJECTED；#312 未引用 p2，保持 ACTIVE 且键不变）
INSERT INTO relations (id, annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code, relation_type_id, type_code, dedup_key, status, status_reason, version) VALUES
  (301, 31, 1, 3, 'r1', 1, 'S', 'S|p1|p2',    'ACTIVE',   NULL, 2),
  (302, 31, 1, 3, 'r2', 2, 'A', 'A|p3|r1',    'ACTIVE',   NULL, 1),
  (303, 31, 1, 3, 'r3', 3, 'J', 'J|p2|p4|p5', 'ACTIVE',   NULL, 2),
  (311, 32, 1, 3, 'r1', 1, 'S', 'S|p1|p2',    'REJECTED', 'BR82_RESOLVED_REJECT', 2),
  (312, 32, 1, 3, 'r2', 2, 'A', 'A|p3|p4',    'ACTIVE',   NULL, 1);

-- 9) 个人关系端点 10 条（未随修订改变：仍指集合 #3 的 #101..#105）
INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal, endpoint_role, endpoint_type, proposition_id, child_relation_id) VALUES
  (301, 31, 3, 0, 'SOURCE', 'PROPOSITION', 101,  NULL),
  (301, 31, 3, 1, 'TARGET', 'PROPOSITION', 102,  NULL),
  (302, 31, 3, 0, 'SOURCE', 'PROPOSITION', 103,  NULL),
  (302, 31, 3, 1, 'TARGET', 'RELATION',    NULL, 301),
  (303, 31, 3, 0, 'MEMBER', 'PROPOSITION', 102,  NULL),
  (303, 31, 3, 1, 'MEMBER', 'PROPOSITION', 104,  NULL),
  (303, 31, 3, 2, 'MEMBER', 'PROPOSITION', 105,  NULL),
  (311, 32, 3, 0, 'SOURCE', 'PROPOSITION', 101,  NULL),
  (311, 32, 3, 1, 'TARGET', 'PROPOSITION', 102,  NULL),
  (312, 32, 3, 0, 'SOURCE', 'PROPOSITION', 103,  NULL),
  (312, 32, 3, 1, 'TARGET', 'PROPOSITION', 104,  NULL);

-- 10) 唯一关系集 #702（FORMED；基线唯一命题集 #4）
--     注意：adjudications #55 的 fk_adj_urs 指向本行，故“裁定会话 / 裁定项”两段放在唯一关系集与唯一关系之后
--     （见本文件第 13/14 段），保持纯 INSERT 文件的父行先行顺序。
INSERT INTO unique_relation_sets (id, task_document_id, guideline_version_id, round_no, revision_no, unique_proposition_set_id, status, declare_no_relation, no_relation_reason, based_on_version_ids, formed_by, formed_at, version) VALUES
  (702, 42, 1, 1, 1, 4, 'FORMED', 0, NULL, JSON_ARRAY(31, 32), 21, '2026-01-02 11:20:00', 1);

-- 11) 唯一关系 #711/#712/#713（集合 #702，基线命题集 #4）
INSERT INTO unique_relations (id, unique_relation_set_id, guideline_version_id, unique_proposition_set_id, rel_code, relation_type_id, type_code, dedup_key) VALUES
  (711, 702, 1, 4, 'r1', 1, 'S', 'S|p1|p2'),
  (712, 702, 1, 4, 'r2', 2, 'A', 'A|p3|r1'),
  (713, 702, 1, 4, 'r3', 3, 'J', 'J|p2|p4|p5');

-- 12) 唯一关系端点 7 条（解析到修订后的 #201..#205；baseline_prop_set_id=#4；嵌套子关系 #711 属 #702）
INSERT INTO unique_relation_endpoints (unique_relation_id, unique_relation_set_id, baseline_prop_set_id, ordinal, endpoint_role, endpoint_type, unique_proposition_id, child_unique_relation_id) VALUES
  (711, 702, 4, 0, 'SOURCE', 'UNIQUE_PROPOSITION', 201,  NULL),
  (711, 702, 4, 1, 'TARGET', 'UNIQUE_PROPOSITION', 202,  NULL),
  (712, 702, 4, 0, 'SOURCE', 'UNIQUE_PROPOSITION', 203,  NULL),
  (712, 702, 4, 1, 'TARGET', 'UNIQUE_RELATION',    NULL, 711),
  (713, 702, 4, 0, 'MEMBER', 'UNIQUE_PROPOSITION', 202,  NULL),
  (713, 702, 4, 1, 'MEMBER', 'UNIQUE_PROPOSITION', 204,  NULL),
  (713, 702, 4, 2, 'MEMBER', 'UNIQUE_PROPOSITION', 205,  NULL);

-- 13) 裁定会话 #55（RELATION：SUBMITTED，基线命题集 #4、唯一关系集 #702）
INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id, unique_relation_set_id, declare_no_relation, no_relation_reason, based_on_version_ids, legacy_decisions_json, submitted_at, version) VALUES
  (55, 42, 'RELATION', 1, 21, 'SUBMITTED', 4, 702, 0, NULL, JSON_ARRAY(31, 32), NULL, '2026-01-02 11:20:00', 3);

-- 14) 裁定项 4 行（RESOLVE_RELABEL 重绑载荷存 value_json；ADOPT/REJECT 带理由 ≥10 字）
INSERT INTO adjudication_items (adjudication_id, item_type, target_key, action, adopted_version_id, value_json, reason, expert_referral_id, created_by) VALUES
  (55, 'RELATION', 'S|p1|p2', 'RESOLVE_RELABEL', NULL,
   JSON_OBJECT('relation', JSON_OBJECT('typeCode', 'S', 'endpoints', JSON_ARRAY(
     JSON_OBJECT('kind', 'UNIQUE_PROPOSITION', 'ref', 'p1'),
     JSON_OBJECT('kind', 'UNIQUE_PROPOSITION', 'ref', 'p2')))),
   'p2 已修订，按修订后唯一命题重绑 r1 端点', NULL, 21),
  (55, 'RELATION', 'A|p3|r1', 'ADOPT', 31,
   JSON_OBJECT('relation', JSON_OBJECT('typeCode', 'A', 'endpoints', JSON_ARRAY(
     JSON_OBJECT('kind', 'UNIQUE_PROPOSITION', 'ref', 'p3'),
     JSON_OBJECT('kind', 'UNIQUE_RELATION', 'ref', 'r1')))),
   '复核一致，采纳版本31的嵌套反对关系', NULL, 21),
  (55, 'RELATION', 'J|p2|p4|p5', 'RESOLVE_RELABEL', NULL,
   JSON_OBJECT('relation', JSON_OBJECT('typeCode', 'J', 'endpoints', JSON_ARRAY(
     JSON_OBJECT('kind', 'UNIQUE_PROPOSITION', 'ref', 'p2'),
     JSON_OBJECT('kind', 'UNIQUE_PROPOSITION', 'ref', 'p4'),
     JSON_OBJECT('kind', 'UNIQUE_PROPOSITION', 'ref', 'p5')))),
   'p2 已修订，按修订后唯一命题重绑 r3 端点', NULL, 21),
  (55, 'RELATION', 'A|p3|p4', 'REJECT', NULL, NULL,
   '版本32的该反对关系未通过复核，裁定拒绝', NULL, 21);

-- 15) 终态图示布局（owner_type='UNIQUE_RELATION_SET'、owner_id=#702）
INSERT INTO diagram_layouts (owner_type, owner_id, layout_json, rendered_json, diagram_hash, canvas_w, canvas_h, zoom, layout_version, updated_by) VALUES
  ('UNIQUE_RELATION_SET', 702,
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

-- 16) 只读快照 #901（唯一关系集 #702；命题集 #4；无 legacy 标记）
INSERT INTO export_snapshots (id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id, guideline_version_id, snapshot_json, content_hash, frozen_by, frozen_at) VALUES
  (901, 88, 42, 4, 702, 1,
   JSON_OBJECT(
     'guidelineVersion', 'v1.2',
     'guidelineVersionId', 1,
     'uniquePropositionSetId', 4,
     'uniqueRelationSetId', 702,
     'revisionNo', 2,
     'supersededSetId', 3,
     'declareNoRelation', FALSE,
     'propositions', JSON_ARRAY(
       JSON_OBJECT('uniquePropositionId', 201, 'propCode', 'p1', 'start', 0,  'end', 5),
       JSON_OBJECT('uniquePropositionId', 202, 'propCode', 'p2', 'start', 5,  'end', 15),
       JSON_OBJECT('uniquePropositionId', 203, 'propCode', 'p3', 'start', 10, 'end', 15),
       JSON_OBJECT('uniquePropositionId', 204, 'propCode', 'p4', 'start', 15, 'end', 20),
       JSON_OBJECT('uniquePropositionId', 205, 'propCode', 'p5', 'start', 20, 'end', 25)
     ),
     'relations', JSON_ARRAY(
       JSON_OBJECT('relCode', 'r1', 'typeCode', 'S', 'dedupKey', 'S|p1|p2',
         'endpoints', JSON_ARRAY(
           JSON_OBJECT('role', 'SOURCE', 'kind', 'UNIQUE_PROPOSITION', 'ref', 'p1'),
           JSON_OBJECT('role', 'TARGET', 'kind', 'UNIQUE_PROPOSITION', 'ref', 'p2'))),
       JSON_OBJECT('relCode', 'r2', 'typeCode', 'A', 'dedupKey', 'A|p3|r1',
         'endpoints', JSON_ARRAY(
           JSON_OBJECT('role', 'SOURCE', 'kind', 'UNIQUE_PROPOSITION', 'ref', 'p3'),
           JSON_OBJECT('role', 'TARGET', 'kind', 'UNIQUE_RELATION', 'ref', 'r1'))),
       JSON_OBJECT('relCode', 'r3', 'typeCode', 'J', 'dedupKey', 'J|p2|p4|p5',
         'endpoints', JSON_ARRAY(
           JSON_OBJECT('role', 'MEMBER', 'kind', 'UNIQUE_PROPOSITION', 'ref', 'p2'),
           JSON_OBJECT('role', 'MEMBER', 'kind', 'UNIQUE_PROPOSITION', 'ref', 'p4'),
           JSON_OBJECT('role', 'MEMBER', 'kind', 'UNIQUE_PROPOSITION', 'ref', 'p5')))
     )
   ),
   'e2f3a4b5c6d7e8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f7081', 21, '2026-01-02 11:20:05');

-- 17) 幂等记录 1 行（TC-UC12-13 用 K7）
INSERT INTO idempotency_records (scope, scope_key, idem_key, request_hash, result_json) VALUES
  ('RELATION_ADJUDICATION', '42', 'K7',
   'b2c3d4e5f6071829b2c3d4e5f6071829b2c3d4e5f6071829b2c3d4e5f6071829',
   JSON_OBJECT('uniqueRelationSetId', 702, 'snapshotId', 901, 'relationCount', 3, 'docStatus', 'ADJUDICATED', 'taskStatus', 'ADJUDICATED', 'replayed', FALSE));

-- 18) 业务审计 4 行（对应 TC-UC12-13 ①–④）
INSERT INTO audit_logs (event_type, action, operator_id, operator_role, task_id, task_document_id, entity_type, entity_id, result, created_at) VALUES
  ('RELATION_ADJUDICATION', 'relation.adjudication.revise-propositions', 21, 'adjudicator', 88, 42, 'UNIQUE_PROPOSITION_SET', 4,   'SUCCESS',  '2026-01-02 11:10:00'),
  ('RELATION_ADJUDICATION', 'relation.adjudication.rejected',            21, 'adjudicator', 88, 42, 'ADJUDICATION',           55,  'REJECTED', '2026-01-02 11:15:00'),
  ('RELATION_ADJUDICATION', 'relation.adjudication.draft',               21, 'adjudicator', 88, 42, 'ADJUDICATION',           55,  'SUCCESS',  '2026-01-02 11:18:00'),
  ('RELATION_ADJUDICATION', 'relation.adjudication.submit',              21, 'adjudicator', 88, 42, 'UNIQUE_RELATION_SET',    702, 'SUCCESS',  '2026-01-02 11:20:06');
