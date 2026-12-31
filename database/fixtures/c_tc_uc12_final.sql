-- ============================================================
-- LAAS P3 夹具 · TC-UC12 正向终态（裁定提交成功后的 DB 终态）
-- 位置：database/fixtures/c_tc_uc12_final.sql（db-migration owner）
-- 加载：schema_v2.sql → 00_seed_base.sql → 本文件（**自包含**：不叠加 a / a_prime / b / c_base）
--   仓库根命令：
--     mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/fixtures/00_seed_base.sql
--     mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/fixtures/c_tc_uc12_final.sql
-- 仅纯数据 INSERT（无 DDL / 无种子 / 无 USE / 无 CREATE DATABASE / 无 UPDATE/DELETE / 不依赖 SOURCE）
-- 引用种子（不重插）：指南 #1（v1.2）、关系类型 #1-#5、要素类型 #1-#12、夹具用户 #8/#11/#12/#21
--
-- 覆盖的 TC（表 7-1）：
--   TC-UC12-02（单版本提交 200 终态：unique_relation_sets #701 / unique_relations 3 条 /
--     unique_relation_endpoints 7 条 / task_documents #42 ADJUDICATED v9 / tasks #88 ADJUDICATED /
--     export_snapshots #901 1 行 / idempotency_records 1 行）
--   TC-UC12-03（多版本提交终态，含嵌套 r2=A(p3,r1)：端点 unique_proposition_id ∈ #101..#105、
--     child_unique_relation_id=#711 属 #701、adjudications #55 SUBMITTED、audit_logs SUCCESS 1 行）
--   TC-UC12-12 / TC-UC12-15（已裁定只读 / 同幂等键重放 / 新键 409 DOCUMENT_LOCKED 的前置状态）
--   TC-UC14-12（任务级导出前置：#88 唯一文书 #42 ADJUDICATED、active_unique_rel_set_id=#701、快照 #901）
--
-- 固定 id（与 tests/fixtures/ids.js 的 P3 段一致）：
--   unique_relation_sets #701（FORMED，基线唯一命题集 #3）
--   unique_relations #711 S(p1,p2) / #712 A(p3,r1) 嵌套→#711 / #713 J(p2,p4,p5)
--   unique_relation_endpoints 7 条（baseline_prop_set_id=#3，unique_proposition_id ∈ #101..#105）
--   export_snapshots #901；adjudications #55（stage='RELATION'、status='SUBMITTED'、version=2）
--   idempotency_records 1 行（scope='RELATION_ADJUDICATION'、scope_key='42'、idem_key='K1'）
--   adjudication_items 3 行（AUTO_PASS，reason NULL，满足 chk_item_autopass；对应 TC-UC12-02 的
--     “items 对 r1/r2/r3 给 AUTO_PASS”）
--   diagram_layouts(owner_type='UNIQUE_RELATION_SET', owner_id=#701) 终态布局 1 行
--
-- 口径说明：
--   1) 本文件是“已提交成功”的**终态快照式夹具**（等同 TC-UC12-03 ④ 之后），不是 HTTP 前态；
--      HTTP 用例的前态请用 a_prime.sql / b.sql（A′/B 基线）。
--   2) idempotency_records.request_hash 为固定占位 64 hex（真实值 = sha256(canonical(operatorId+route+body))，
--      由服务端计算）；用本夹具做“同键重放 200 replayed:true”需 qa 以 applySql 覆写为实际请求 hash，
--      或用串行 HTTP 前置重建。本夹具保证的是“唯一关系集/快照/幂等各恰 1 行”的终态计数口径。
--   3) export_snapshots.content_hash 与 rendered/diagram_hash 为占位 64 hex（真实值由 SnapshotService /
--      DiagramConsistencyChecker 计算）；snapshot_json 结构足以供导出一致性断言（无 legacy:true）。
--   4) 字符索引口径同 a.sql：UTF-16 码元 [start,end)；documents #1 文本 33 码元。
-- ============================================================

-- 1) 文书数据池
INSERT INTO documents (id, doc_code, title, doc_type, case_type, source_text, text_length_utf16, source_hash, reason_start, reason_end, reason_status, uploaded_by, version) VALUES
  (1, 'D1', '夹具文书1（借款纠纷）', 'TXT', 'ordinary',
   '本院认为，被告应当支付欠款。判决如下：被告于本判决生效之日起支付。',
   33, 'a9afa0eaeb34a0f16f6a431d74e303bc5e16e52ad39d0e07baae91c90d44b0dc',
   0, 33, 'AUTO', 8, 1);

-- 2) 任务与任务-文书（终态：均已裁定）
INSERT INTO tasks (id, task_code, name, guideline_version_id, expert_referral_enabled, expert_backfill_days, status, created_by, version) VALUES
  (88, 'T88', '夹具任务88（P3 终态：已裁定）', 1, 1, 7, 'ADJUDICATED', 8, 2);

INSERT INTO task_documents (id, task_id, document_id, guideline_version_id, sequence_no, current_round, doc_state, active_unique_prop_set_id, active_unique_rel_set_id, version) VALUES
  (42, 88, 1, 1, 1, 1, 'ADJUDICATED', 3, 701, 9);

-- 3) 文书人员分配（#11/#12 标注者、#21 唯一裁定人；#31/#99 不建成员行）
INSERT INTO task_document_members (id, task_document_id, user_id, member_role, assigned_by) VALUES
  (11, 42, 11, 'ANNOTATOR', 8),
  (12, 42, 12, 'ANNOTATOR', 8),
  (21, 42, 21, 'ADJUDICATOR', 8);

-- 4) 唯一命题集 #3（FORMED, revision_no=1）与唯一命题 #101..#105
INSERT INTO unique_proposition_sets (id, task_document_id, guideline_version_id, round_no, revision_no, status, supersedes_set_id, based_on_version_ids, formed_by, formed_at, version) VALUES
  (3, 42, 1, 1, 1, 'FORMED', NULL, JSON_ARRAY(31, 32), 21, '2026-01-02 10:00:00', 1);

INSERT INTO unique_propositions (id, unique_proposition_set_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, provenance) VALUES
  (101, 3, 1, 'p1', '命题一', 1, NULL, 'GF', NULL, 0,  5,  NULL, NULL, 1, 'ADOPTED'),
  (102, 3, 1, 'p2', '命题二', 1, NULL, 'GF', NULL, 5,  10, NULL, NULL, 2, 'ADOPTED'),
  (103, 3, 1, 'p3', '命题三', 2, NULL, 'GM', NULL, 10, 15, NULL, NULL, 3, 'ADOPTED'),
  (104, 3, 1, 'p4', '命题四', 1, NULL, 'GF', NULL, 15, 20, NULL, NULL, 4, 'ADOPTED'),
  (105, 3, 1, 'p5', '命题五', 3, NULL, 'SM', NULL, 20, 25, NULL, NULL, 5, 'ADOPTED');

-- 5) 个人命题版本 #30（FROZEN）+ 个人命题 #1001；个人关系版本 #31/#32（SUBMITTED，基线 #3）
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (30, 42, 1, 11, 'PROPOSITION', 1, 1, 'FROZEN',    NULL, '2026-01-02 09:00:00', '2026-01-02 09:30:00', 1),
  (31, 42, 1, 11, 'RELATION',    1, 1, 'SUBMITTED', 3,    '2026-01-02 10:30:00', NULL, 1),
  (32, 42, 1, 12, 'RELATION',    1, 1, 'SUBMITTED', 3,    '2026-01-02 10:40:00', NULL, 1);

INSERT INTO propositions (id, annotation_version_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, source) VALUES
  (1001, 30, 1, 'p1', '被告应当支付欠款', 2, NULL, 'GM', NULL, 4, 13, NULL, NULL, 1, 'ANNOTATOR');

-- 6) 个人关系 #301/#302/#303（版本 #31；裁定后被采纳，保持 ACTIVE）
INSERT INTO relations (id, annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code, relation_type_id, type_code, dedup_key, status, status_reason, version) VALUES
  (301, 31, 1, 3, 'r1', 1, 'S', 'S|p1|p2',    'ACTIVE', NULL, 1),
  (302, 31, 1, 3, 'r2', 2, 'A', 'A|p3|r1',    'ACTIVE', NULL, 1),
  (303, 31, 1, 3, 'r3', 3, 'J', 'J|p2|p4|p5', 'ACTIVE', NULL, 1);

-- 7) 个人关系端点 7 条（#302 的 ordinal 1 为嵌套端点，指向同版本子关系 #301）
INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal, endpoint_role, endpoint_type, proposition_id, child_relation_id) VALUES
  (301, 31, 3, 0, 'SOURCE', 'PROPOSITION', 101,  NULL),
  (301, 31, 3, 1, 'TARGET', 'PROPOSITION', 102,  NULL),
  (302, 31, 3, 0, 'SOURCE', 'PROPOSITION', 103,  NULL),
  (302, 31, 3, 1, 'TARGET', 'RELATION',    NULL, 301),
  (303, 31, 3, 0, 'MEMBER', 'PROPOSITION', 102,  NULL),
  (303, 31, 3, 1, 'MEMBER', 'PROPOSITION', 104,  NULL),
  (303, 31, 3, 2, 'MEMBER', 'PROPOSITION', 105,  NULL);

-- 8) 唯一关系集 #701（FORMED；基线唯一命题集 #3）
--    注意：adjudications #55 的 fk_adj_urs 指向本行，故“裁定会话/裁定项”两段放在唯一关系集与唯一关系之后
--    （见本文件第 11/12 段），保持纯 INSERT 文件的父行先行顺序。
INSERT INTO unique_relation_sets (id, task_document_id, guideline_version_id, round_no, revision_no, unique_proposition_set_id, status, declare_no_relation, no_relation_reason, based_on_version_ids, formed_by, formed_at, version) VALUES
  (701, 42, 1, 1, 1, 3, 'FORMED', 0, NULL, JSON_ARRAY(31, 32), 21, '2026-01-02 11:00:00', 1);

-- 9) 唯一关系 #711/#712/#713（终态关系集；dedup_key 与个人关系一致）
INSERT INTO unique_relations (id, unique_relation_set_id, guideline_version_id, unique_proposition_set_id, rel_code, relation_type_id, type_code, dedup_key) VALUES
  (711, 701, 1, 3, 'r1', 1, 'S', 'S|p1|p2'),
  (712, 701, 1, 3, 'r2', 2, 'A', 'A|p3|r1'),
  (713, 701, 1, 3, 'r3', 3, 'J', 'J|p2|p4|p5');

-- 10) 唯一关系端点 7 条（baseline_prop_set_id=#3；#712 嵌套子关系 #711 同属 #701）
INSERT INTO unique_relation_endpoints (unique_relation_id, unique_relation_set_id, baseline_prop_set_id, ordinal, endpoint_role, endpoint_type, unique_proposition_id, child_unique_relation_id) VALUES
  (711, 701, 3, 0, 'SOURCE', 'UNIQUE_PROPOSITION', 101,  NULL),
  (711, 701, 3, 1, 'TARGET', 'UNIQUE_PROPOSITION', 102,  NULL),
  (712, 701, 3, 0, 'SOURCE', 'UNIQUE_PROPOSITION', 103,  NULL),
  (712, 701, 3, 1, 'TARGET', 'UNIQUE_RELATION',    NULL, 711),
  (713, 701, 3, 0, 'MEMBER', 'UNIQUE_PROPOSITION', 102,  NULL),
  (713, 701, 3, 1, 'MEMBER', 'UNIQUE_PROPOSITION', 104,  NULL),
  (713, 701, 3, 2, 'MEMBER', 'UNIQUE_PROPOSITION', 105,  NULL);

-- 11) 裁定会话 #55（RELATION 阶段：SUBMITTED，指向唯一关系集 #701；chk_adj_submitted 满足）
INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id, unique_relation_set_id, declare_no_relation, no_relation_reason, based_on_version_ids, legacy_decisions_json, submitted_at, version) VALUES
  (55, 42, 'RELATION', 1, 21, 'SUBMITTED', 3, 701, 0, NULL, JSON_ARRAY(31, 32), NULL, '2026-01-02 11:00:00', 2);

-- 12) 裁定项 3 行（TC-UC12-02 口径：对 r1/r2/r3 给 AUTO_PASS；AUTO_PASS 不得带 reason，chk_item_autopass）
INSERT INTO adjudication_items (adjudication_id, item_type, target_key, action, adopted_version_id, value_json, reason, expert_referral_id, created_by) VALUES
  (55, 'RELATION', 'S|p1|p2',    'AUTO_PASS', 31, NULL, NULL, NULL, 21),
  (55, 'RELATION', 'A|p3|r1',    'AUTO_PASS', 31, NULL, NULL, NULL, 21),
  (55, 'RELATION', 'J|p2|p4|p5', 'AUTO_PASS', 31, NULL, NULL, NULL, 21);

-- 13) 终态图示布局（owner_type='UNIQUE_RELATION_SET'、owner_id=#701；命题图元 5 = 唯一命题数，
--     关系图元 3 = 唯一关系数，无孤立节点，命中 uk_layout_owner）
INSERT INTO diagram_layouts (owner_type, owner_id, layout_json, rendered_json, diagram_hash, canvas_w, canvas_h, zoom, layout_version, updated_by) VALUES
  ('UNIQUE_RELATION_SET', 701,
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

-- 14) 只读快照 #901（唯一关系集 #701 冻结；无 legacy 标记；content_hash 占位 64 hex）
INSERT INTO export_snapshots (id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id, guideline_version_id, snapshot_json, content_hash, frozen_by, frozen_at) VALUES
  (901, 88, 42, 3, 701, 1,
   JSON_OBJECT(
     'guidelineVersion', 'v1.2',
     'guidelineVersionId', 1,
     'uniquePropositionSetId', 3,
     'uniqueRelationSetId', 701,
     'declareNoRelation', FALSE,
     'propositions', JSON_ARRAY(
       JSON_OBJECT('uniquePropositionId', 101, 'propCode', 'p1', 'start', 0,  'end', 5),
       JSON_OBJECT('uniquePropositionId', 102, 'propCode', 'p2', 'start', 5,  'end', 10),
       JSON_OBJECT('uniquePropositionId', 103, 'propCode', 'p3', 'start', 10, 'end', 15),
       JSON_OBJECT('uniquePropositionId', 104, 'propCode', 'p4', 'start', 15, 'end', 20),
       JSON_OBJECT('uniquePropositionId', 105, 'propCode', 'p5', 'start', 20, 'end', 25)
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
   'f1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f80', 21, '2026-01-02 11:00:05');

-- 15) 幂等记录 1 行（scope='RELATION_ADJUDICATION'、scope_key=task_document_id 字符串、idem_key='K1'；
--     request_hash / result_json 见文件头口径 2）
INSERT INTO idempotency_records (scope, scope_key, idem_key, request_hash, result_json) VALUES
  ('RELATION_ADJUDICATION', '42', 'K1',
   'a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718',
   JSON_OBJECT('uniqueRelationSetId', 701, 'snapshotId', 901, 'relationCount', 3, 'docStatus', 'ADJUDICATED', 'taskStatus', 'ADJUDICATED', 'replayed', FALSE));

-- 16) 业务审计 1 行（TC-UC12-03 口径：audit_logs SUCCESS 1 行）
INSERT INTO audit_logs (event_type, action, operator_id, operator_role, task_id, task_document_id, entity_type, entity_id, result, created_at) VALUES
  ('RELATION_ADJUDICATION', 'relation.adjudication.submit', 21, 'adjudicator', 88, 42, 'UNIQUE_RELATION_SET', 701, 'SUCCESS', '2026-01-02 11:00:06');
