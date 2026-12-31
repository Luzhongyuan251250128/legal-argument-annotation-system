-- ============================================================
-- P2 合成状态流自检（checks_p2_selftest.sql；db-migration owner）
-- 目的：在不依赖 backend P2 状态机代码的前提下，用合成行（id 段 99xxxx）模拟 15 DocEvent 的合法迁移序列，
--       每步调用 checks_p2.sql 断言「状态投影 / 活动指针 / 快照 / DocEvent 派生守卫」全为 0；
--       末尾 4 个故意破坏步骤验证 checks_p2.sql 能报出对应违例；最后 ROLLBACK，不落任何数据。
-- 用法（仓库根执行；仅限 _test 库，禁止对 argument_annotator_v2 / 旧库执行）：
--   mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/migrations/checks_p2_selftest.sql
-- 前置：测试库已加载 schema_v2.sql（含种子）+ fixtures/00_seed_base.sql（需夹具用户 8/11/12/21）；
--       不需要 a/a_prime/b/c_base（合成 id 段 99xxxx 与夹具 id 互不冲突，已加载亦不冲突）
-- 失败安全：全程在 START TRANSACTION 内；任一语句出错即中止、连接断开自动回滚，不留脏数据
-- 说明：SOURCE 为 mysql 客户端命令，路径相对当前工作目录（请在仓库根执行）
-- 读法：每步先打印 `>>> STEP ... 预期 ...`，紧随其后为 checks_p2.sql 的完整结果集（code/item/violations/status）：
--   · 合法步骤：A*/B*/C* 与 S01/S02 全 0；D02/S04 = 5（测试库未迁移，NOTE）；E01 视 DRAFT 任务是否有配置行
--   · N1：B03=1、B06=1、B10=1、C05=1（S01=3、S02=1）；N2：A01=1（S01=1）；N3：A04=1（S01=1）；N4：A01=1 且 C06=1（S01=1、S02=1）
-- 覆盖的 DocEvent 序列（表 5-2）：
--   S00 初始 DRAFT（含配置行）→ S01 E01 → S02 E02(doc1) → S03 E02(doc2) → S04 E03(doc1) → S05 E04(doc1)
--   → S06 E05(doc1) → S07 E06(doc1) → S08 E04(doc1 再次) → S09 E07(doc1) → S10 E10(doc1) → S11 E11(doc1)
--   → S12 E12(doc1) → S13 E03(doc2) → S14 E04(doc2) → S15 E07(doc2) → S16 E10(doc2) → S17 E11(doc2)
--   → S18 E12(doc2) → S19 E13(doc1) → S20 E13(doc2) → S21 E01+E14（任务 #990020 终止路径）
-- 说明：E09 RELATION_ANNOTATION_STARTED / E15 RELATION_DRAFT_SAVED 不改状态（只刷版本/审计），投影不变，
--       由 S09–S12 的 RELATION_ANNOTATING/RELATION_ADJUDICATING 步骤覆盖；E08 PROPOSITION_SET_REVISED 切指针不变态，
--       其指针正确性由 B04/B11/B12 与 S12/S18 的快照对齐断言覆盖。
-- ============================================================

START TRANSACTION;

-- ---------- 合成夹具（与 database/fixtures/ 夹具 id 互不冲突）----------
INSERT INTO documents (id, doc_code, title, doc_type, case_type, source_text, text_length_utf16, source_hash, reason_start, reason_end, reason_status, uploaded_by, version) VALUES
  (990001, 'P2D1', 'P2 合成流样本文书1', 'TXT', 'ordinary', '本院认为，合成状态流样本一。', 14, SHA2('p2-selftest-doc-990001', 256), 0, 14, 'AUTO', 8, 1),
  (990002, 'P2D2', 'P2 合成流样本文书2', 'TXT', 'ordinary', '本院认为，合成状态流样本二。', 14, SHA2('p2-selftest-doc-990002', 256), 0, 14, 'AUTO', 8, 1),
  (990003, 'P2D3', 'P2 合成流样本文书3', 'TXT', 'ordinary', '本院认为，合成终止路径样本。', 14, SHA2('p2-selftest-doc-990003', 256), 0, 14, 'AUTO', 8, 1);

INSERT INTO tasks (id, task_code, name, guideline_version_id, expert_referral_enabled, expert_backfill_days, status, created_by, version) VALUES
  (990010, 'P2T1', 'P2 合成状态流：双文书主链路', 1, 1, 7, 'DRAFT', 8, 1),
  (990020, 'P2T2', 'P2 合成状态流：终止路径', 1, 1, 7, 'DRAFT', 8, 1);

INSERT INTO task_documents (id, task_id, document_id, guideline_version_id, sequence_no, current_round, doc_state, active_unique_prop_set_id, active_unique_rel_set_id, version) VALUES
  (990011, 990010, 990001, 1, 1, 1, 'PENDING_ANNOTATION', NULL, NULL, 1),
  (990012, 990010, 990002, 1, 2, 1, 'PENDING_ANNOTATION', NULL, NULL, 1),
  (990021, 990020, 990003, 1, 1, 1, 'PENDING_ANNOTATION', NULL, NULL, 1);

INSERT INTO task_document_members (id, task_document_id, user_id, member_role, assigned_by) VALUES
  (990011, 990011, 11, 'ANNOTATOR', 8),
  (990012, 990011, 21, 'ADJUDICATOR', 8),
  (990013, 990012, 12, 'ANNOTATOR', 8),
  (990014, 990012, 21, 'ADJUDICATOR', 8),
  (990021, 990021, 11, 'ANNOTATOR', 8),
  (990022, 990021, 21, 'ADJUDICATOR', 8);

SELECT '>>> STEP S00：初始 DRAFT 任务（含 PENDING_ANNOTATION 配置行 3 份）｜预期 A/B/C 与 S01/S02 = 0；E01 = 2（NOTE）' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S01：E01 TASK_SUBMITTED（任务 #990010：DRAFT → PENDING_ANNOTATION，逐文书）----------
UPDATE tasks SET status = 'PENDING_ANNOTATION', version = version + 1 WHERE id = 990010;
SELECT '>>> STEP S01：E01 TASK_SUBMITTED（任务 #990010 → PENDING_ANNOTATION）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S02：E02 PROPOSITION_DRAFT_SAVED（doc1：#990011 → PROPOSITION_ANNOTATING）----------
-- 任务投影：{PROPOSITION_ANNOTATING(2), PENDING_ANNOTATION(1)} 取最落后 → 仍 PENDING_ANNOTATION
UPDATE task_documents SET doc_state = 'PROPOSITION_ANNOTATING', version = version + 1 WHERE id = 990011;
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (990030, 990011, 1, 11, 'PROPOSITION', 1, 1, 'DRAFT', NULL, NULL, NULL, 1);
SELECT '>>> STEP S02：E02 doc1（PROPOSITION_ANNOTATING）｜预期 A/B/C 与 S01/S02 = 0（任务仍 PENDING_ANNOTATION，最落后）' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S03：E02 doc2（#990012 → PROPOSITION_ANNOTATING）；任务投影 → ANNOTATING ----------
UPDATE task_documents SET doc_state = 'PROPOSITION_ANNOTATING', version = version + 1 WHERE id = 990012;
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (990031, 990012, 1, 12, 'PROPOSITION', 1, 1, 'DRAFT', NULL, NULL, NULL, 1);
UPDATE tasks SET status = 'ANNOTATING', version = version + 1 WHERE id = 990010;
SELECT '>>> STEP S03：E02 doc2（两文书 PROPOSITION_ANNOTATING）｜预期 A/B/C 与 S01/S02 = 0（任务 ANNOTATING）' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S04：E03 PROPOSITION_FINALIZED（doc1：v1 定版 FROZEN → PENDING_PROPOSITION_ADJUDICATION）----------
-- 任务投影：{待命题裁定(3), PROPOSITION_ANNOTATING(2)} 取最落后 → 仍 ANNOTATING
UPDATE annotation_versions SET status = 'FROZEN', submitted_at = '2026-01-05 10:00:00', frozen_at = '2026-01-05 10:00:00' WHERE id = 990030;
UPDATE task_documents SET doc_state = 'PENDING_PROPOSITION_ADJUDICATION', version = version + 1 WHERE id = 990011;
SELECT '>>> STEP S04：E03 doc1（待命题裁定，C02 命题版 FROZEN）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S05：E04 PROPOSITION_ADJUDICATION_OPENED（doc1：首存裁定草稿 #990501 DRAFT）----------
INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id, unique_relation_set_id, declare_no_relation, no_relation_reason, based_on_version_ids, legacy_decisions_json, submitted_at, version) VALUES
  (990501, 990011, 'PROPOSITION', 1, 21, 'DRAFT', NULL, NULL, 0, NULL, NULL, NULL, NULL, 1);
UPDATE task_documents SET doc_state = 'PROPOSITION_ADJUDICATING', version = version + 1 WHERE id = 990011;
SELECT '>>> STEP S05：E04 doc1（PROPOSITION_ADJUDICATING，C06 DRAFT 裁定行）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S06：E05 PROPOSITION_FINALIZE_REOPENED（doc1：旧版 SUPERSEDED、新 v2 DRAFT、裁定 SUSPENDED）----------
UPDATE annotation_versions SET status = 'SUPERSEDED' WHERE id = 990030;
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (990032, 990011, 1, 11, 'PROPOSITION', 1, 2, 'DRAFT', NULL, NULL, NULL, 1);
UPDATE adjudications SET status = 'SUSPENDED', version = version + 1 WHERE id = 990501;
UPDATE task_documents SET doc_state = 'PROP_ADJ_SUSPENDED', version = version + 1 WHERE id = 990011;
SELECT '>>> STEP S06：E05 doc1（PROP_ADJ_SUSPENDED，C07 SUSPENDED 裁定行）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S07：E06 PROPOSITION_FINALIZE_RELOCKED（doc1：v2 重新 FROZEN → PENDING_PROPOSITION_ADJUDICATION）----------
-- 裁定行 990501 保持 SUSPENDED（草稿保留；下次 save/submit 触发 E04 时回 DRAFT）
UPDATE annotation_versions SET status = 'FROZEN', submitted_at = '2026-01-05 10:05:00', frozen_at = '2026-01-05 10:05:00' WHERE id = 990032;
UPDATE task_documents SET doc_state = 'PENDING_PROPOSITION_ADJUDICATION', version = version + 1 WHERE id = 990011;
SELECT '>>> STEP S07：E06 doc1（重新 FROZEN，C02 取最新 v2 FROZEN）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S08：E04 再次（doc1：草稿回 DRAFT → PROPOSITION_ADJUDICATING）----------
UPDATE adjudications SET status = 'DRAFT', version = version + 1 WHERE id = 990501;
UPDATE task_documents SET doc_state = 'PROPOSITION_ADJUDICATING', version = version + 1 WHERE id = 990011;
SELECT '>>> STEP S08：E04 再次 doc1（PROPOSITION_ADJUDICATING）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S09：E07 PROPOSITION_ADJUDICATION_SUBMITTED（doc1：落唯一命题集 #990201、裁定 SUBMITTED、指针回填）----------
INSERT INTO unique_proposition_sets (id, task_document_id, guideline_version_id, round_no, revision_no, status, supersedes_set_id, based_on_version_ids, formed_by, formed_at, version) VALUES
  (990201, 990011, 1, 1, 1, 'FORMED', NULL, JSON_ARRAY(990032), 21, '2026-01-05 10:10:00', 1);
INSERT INTO unique_propositions (id, unique_proposition_set_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, provenance) VALUES
  (990101, 990201, 1, 'p1', '合成命题一', 1, NULL, 'GF', NULL, 0, 5, NULL, NULL, 1, 'ADOPTED');
UPDATE adjudications SET status = 'SUBMITTED', unique_proposition_set_id = 990201, submitted_at = '2026-01-05 10:10:00', version = version + 1 WHERE id = 990501;
UPDATE task_documents SET doc_state = 'RELATION_ANNOTATING', active_unique_prop_set_id = 990201, version = version + 1 WHERE id = 990011;
SELECT '>>> STEP S09：E07 doc1（RELATION_ANNOTATING，C01 活动命题集回填）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S10：E10 RELATION_VERSION_SUBMITTED（doc1：关系版 #990033 SUBMITTED → PENDING_RELATION_ADJUDICATION）----------
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (990033, 990011, 1, 11, 'RELATION', 1, 1, 'SUBMITTED', 990201, '2026-01-05 10:20:00', NULL, 1);
UPDATE task_documents SET doc_state = 'PENDING_RELATION_ADJUDICATION', version = version + 1 WHERE id = 990011;
SELECT '>>> STEP S10：E10 doc1（PENDING_RELATION_ADJUDICATION，C03/C08）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S11：E11 RELATION_ADJUDICATION_OPENED（doc1：关系裁定草稿 #990502 DRAFT → RELATION_ADJUDICATING）----------
INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id, unique_relation_set_id, declare_no_relation, no_relation_reason, based_on_version_ids, legacy_decisions_json, submitted_at, version) VALUES
  (990502, 990011, 'RELATION', 1, 21, 'DRAFT', 990201, NULL, 0, NULL, NULL, NULL, NULL, 1);
UPDATE task_documents SET doc_state = 'RELATION_ADJUDICATING', version = version + 1 WHERE id = 990011;
SELECT '>>> STEP S11：E11 doc1（RELATION_ADJUDICATING，C06 DRAFT 关系裁定行）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S12：E12 RELATION_ADJUDICATION_SUBMITTED（doc1：唯一关系集 #990301 + 快照 #990401 + 指针 → ADJUDICATED）----------
INSERT INTO unique_relation_sets (id, task_document_id, guideline_version_id, round_no, revision_no, unique_proposition_set_id, status, declare_no_relation, no_relation_reason, based_on_version_ids, formed_by, formed_at, version) VALUES
  (990301, 990011, 1, 1, 1, 990201, 'FORMED', 1, '本文书经裁定确认不存在命题关系', JSON_ARRAY(990033), 21, '2026-01-05 10:30:00', 1);
UPDATE adjudications SET status = 'SUBMITTED', unique_relation_set_id = 990301, declare_no_relation = 1, no_relation_reason = '本文书经裁定确认不存在命题关系', submitted_at = '2026-01-05 10:30:00', version = version + 1 WHERE id = 990502;
INSERT INTO export_snapshots (id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id, guideline_version_id, snapshot_json, content_hash, frozen_by, frozen_at) VALUES
  (990401, 990010, 990011, 990201, 990301, 1, JSON_OBJECT('selftest', TRUE, 'doc', 990001), SHA2('p2-selftest-snap-990011', 256), 21, '2026-01-05 10:30:00');
UPDATE task_documents SET doc_state = 'ADJUDICATED', active_unique_prop_set_id = 990201, active_unique_rel_set_id = 990301, version = version + 1 WHERE id = 990011;
SELECT '>>> STEP S12：E12 doc1（ADJUDICATED + 活动指针 + 快照，B01-B06/C05）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S13：E03 doc2（命题版 #990031 FROZEN → PENDING_PROPOSITION_ADJUDICATION）；任务投影取最落后 → PENDING_PROPOSITION_ADJUDICATION ----------
UPDATE annotation_versions SET status = 'FROZEN', submitted_at = '2026-01-05 10:35:00', frozen_at = '2026-01-05 10:35:00' WHERE id = 990031;
UPDATE task_documents SET doc_state = 'PENDING_PROPOSITION_ADJUDICATION', version = version + 1 WHERE id = 990012;
UPDATE tasks SET status = 'PENDING_PROPOSITION_ADJUDICATION', version = version + 1 WHERE id = 990010;
SELECT '>>> STEP S13：E03 doc2（doc1 ADJUDICATED + doc2 待命题裁定 → 任务 PENDING_PROPOSITION_ADJUDICATION，最落后）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S14：E04 doc2（裁定草稿 #990503 DRAFT → PROPOSITION_ADJUDICATING）----------
INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id, unique_relation_set_id, declare_no_relation, no_relation_reason, based_on_version_ids, legacy_decisions_json, submitted_at, version) VALUES
  (990503, 990012, 'PROPOSITION', 1, 21, 'DRAFT', NULL, NULL, 0, NULL, NULL, NULL, NULL, 1);
UPDATE task_documents SET doc_state = 'PROPOSITION_ADJUDICATING', version = version + 1 WHERE id = 990012;
SELECT '>>> STEP S14：E04 doc2（PROPOSITION_ADJUDICATING）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S15：E07 doc2（唯一命题集 #990202、裁定 SUBMITTED → RELATION_ANNOTATING）；任务投影 → RELATION_ANNOTATING ----------
INSERT INTO unique_proposition_sets (id, task_document_id, guideline_version_id, round_no, revision_no, status, supersedes_set_id, based_on_version_ids, formed_by, formed_at, version) VALUES
  (990202, 990012, 1, 1, 1, 'FORMED', NULL, JSON_ARRAY(990031), 21, '2026-01-05 10:40:00', 1);
INSERT INTO unique_propositions (id, unique_proposition_set_id, guideline_version_id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, pos_x, pos_y, sort_order, provenance) VALUES
  (990102, 990202, 1, 'p1', '合成命题二', 1, NULL, 'GF', NULL, 0, 5, NULL, NULL, 1, 'ADOPTED');
UPDATE adjudications SET status = 'SUBMITTED', unique_proposition_set_id = 990202, submitted_at = '2026-01-05 10:40:00', version = version + 1 WHERE id = 990503;
UPDATE task_documents SET doc_state = 'RELATION_ANNOTATING', active_unique_prop_set_id = 990202, version = version + 1 WHERE id = 990012;
UPDATE tasks SET status = 'RELATION_ANNOTATING', version = version + 1 WHERE id = 990010;
SELECT '>>> STEP S15：E07 doc2（doc1 ADJUDICATED + doc2 RELATION_ANNOTATING → 任务 RELATION_ANNOTATING）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S16：E10 doc2（关系版 #990034 SUBMITTED → PENDING_RELATION_ADJUDICATION）；任务投影 → PENDING_RELATION_ADJUDICATION ----------
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no, version_no, status, unique_proposition_set_id, submitted_at, frozen_at, version) VALUES
  (990034, 990012, 1, 12, 'RELATION', 1, 1, 'SUBMITTED', 990202, '2026-01-05 10:45:00', NULL, 1);
UPDATE task_documents SET doc_state = 'PENDING_RELATION_ADJUDICATION', version = version + 1 WHERE id = 990012;
UPDATE tasks SET status = 'PENDING_RELATION_ADJUDICATION', version = version + 1 WHERE id = 990010;
SELECT '>>> STEP S16：E10 doc2（doc1 ADJUDICATED + doc2 待关系裁定 → 任务 PENDING_RELATION_ADJUDICATION）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S17：E11 doc2（关系裁定草稿 #990504 DRAFT → RELATION_ADJUDICATING）----------
INSERT INTO adjudications (id, task_document_id, stage, round_no, adjudicator_id, status, unique_proposition_set_id, unique_relation_set_id, declare_no_relation, no_relation_reason, based_on_version_ids, legacy_decisions_json, submitted_at, version) VALUES
  (990504, 990012, 'RELATION', 1, 21, 'DRAFT', 990202, NULL, 0, NULL, NULL, NULL, NULL, 1);
UPDATE task_documents SET doc_state = 'RELATION_ADJUDICATING', version = version + 1 WHERE id = 990012;
SELECT '>>> STEP S17：E11 doc2（RELATION_ADJUDICATING）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S18：E12 doc2（唯一关系集 #990302 + 快照 #990402 → ADJUDICATED）；全部文书 ADJUDICATED → 任务 ADJUDICATED ----------
INSERT INTO unique_relation_sets (id, task_document_id, guideline_version_id, round_no, revision_no, unique_proposition_set_id, status, declare_no_relation, no_relation_reason, based_on_version_ids, formed_by, formed_at, version) VALUES
  (990302, 990012, 1, 1, 1, 990202, 'FORMED', 1, '本文书经裁定确认不存在命题关系', JSON_ARRAY(990034), 21, '2026-01-05 10:50:00', 1);
UPDATE adjudications SET status = 'SUBMITTED', unique_relation_set_id = 990302, declare_no_relation = 1, no_relation_reason = '本文书经裁定确认不存在命题关系', submitted_at = '2026-01-05 10:50:00', version = version + 1 WHERE id = 990504;
INSERT INTO export_snapshots (id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id, guideline_version_id, snapshot_json, content_hash, frozen_by, frozen_at) VALUES
  (990402, 990010, 990012, 990202, 990302, 1, JSON_OBJECT('selftest', TRUE, 'doc', 990002), SHA2('p2-selftest-snap-990012', 256), 21, '2026-01-05 10:50:00');
UPDATE task_documents SET doc_state = 'ADJUDICATED', active_unique_prop_set_id = 990202, active_unique_rel_set_id = 990302, version = version + 1 WHERE id = 990012;
UPDATE tasks SET status = 'ADJUDICATED', version = version + 1 WHERE id = 990010;
SELECT '>>> STEP S18：E12 doc2（全部 ADJUDICATED → 任务 ADJUDICATED）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S19：E13 TASK_EXPORTED（逐文书 doc1 → EXPORTED）；任务投影取最落后 → 仍 ADJUDICATED ----------
UPDATE task_documents SET doc_state = 'EXPORTED', version = version + 1 WHERE id = 990011;
SELECT '>>> STEP S19：E13 doc1（doc1 EXPORTED + doc2 ADJUDICATED → 任务仍 ADJUDICATED）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S20：E13 TASK_EXPORTED（doc2 → EXPORTED）；全部 EXPORTED → 任务 EXPORTED ----------
UPDATE task_documents SET doc_state = 'EXPORTED', version = version + 1 WHERE id = 990012;
UPDATE tasks SET status = 'EXPORTED', version = version + 1 WHERE id = 990010;
SELECT '>>> STEP S20：E13 doc2（全部 EXPORTED → 任务 EXPORTED）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- S21：E01 + E14 TASK_TERMINATED（任务 #990020：PENDING_ANNOTATION → 逐文书 TERMINATED → 任务 TERMINATED）----------
UPDATE tasks SET status = 'PENDING_ANNOTATION', version = version + 1 WHERE id = 990020;
UPDATE task_documents SET doc_state = 'TERMINATED', version = version + 1 WHERE id = 990021;
UPDATE tasks SET status = 'TERMINATED', version = version + 1 WHERE id = 990020;
SELECT '>>> STEP S21：E01+E14 任务 #990020（全部 TERMINATED → 任务 TERMINATED）｜预期 A/B/C 与 S01/S02 = 0' AS step;
SOURCE database/migrations/checks_p2.sql;

-- ---------- N1：故意破坏 B 类（悬空/错指活动关系集指针）→ 预期 B03=1、B06=1、B10=1、C05=1，S01=3、S02=1 ----------
UPDATE task_documents SET active_unique_rel_set_id = 888888 WHERE id = 990012;
SELECT '>>> STEP N1（负例 B）：doc2 活动关系集指针 #888888 不存在｜预期 B03=1、B06=1、B10=1、C05=1、S01=3、S02=1（VIOLATION）' AS step;
SOURCE database/migrations/checks_p2.sql;
UPDATE task_documents SET active_unique_rel_set_id = 990302 WHERE id = 990012;

-- ---------- N2：故意破坏 A 类（任务投影错误）→ 预期 A01=1，S01=1 ----------
UPDATE tasks SET status = 'ADJUDICATED' WHERE id = 990010;
SELECT '>>> STEP N2（负例 A）：两文书 EXPORTED 但任务写 ADJUDICATED｜预期 A01=1、S01=1（VIOLATION）' AS step;
SOURCE database/migrations/checks_p2.sql;
UPDATE tasks SET status = 'EXPORTED' WHERE id = 990010;

-- ---------- N3：故意破坏 A 类（混合 TERMINATED 与非 TERMINATED 文书）→ 预期 A04=1，S01=1 ----------
UPDATE task_documents SET doc_state = 'TERMINATED' WHERE id = 990012;
SELECT '>>> STEP N3（负例 A）：任务 #990010 混合 EXPORTED + TERMINATED 文书｜预期 A04=1、S01=1（VIOLATION）' AS step;
SOURCE database/migrations/checks_p2.sql;
UPDATE task_documents SET doc_state = 'EXPORTED' WHERE id = 990012;

-- ---------- N4：故意破坏 C 类（RELATION_ADJUDICATING 无 DRAFT 关系裁定行；同时破坏投影）→ 预期 A01=1、C06=1 ----------
UPDATE task_documents SET doc_state = 'RELATION_ADJUDICATING' WHERE id = 990011;
SELECT '>>> STEP N4（负例 C）：doc1 置 RELATION_ADJUDICATING 但仅有 SUBMITTED 关系裁定行｜预期 A01=1、C06=1、S01=1、S02=1（VIOLATION）' AS step;
SOURCE database/migrations/checks_p2.sql;
UPDATE task_documents SET doc_state = 'EXPORTED' WHERE id = 990011;

SELECT '>>> STEP FINAL：负例全部还原后（两文书 EXPORTED、任务 EXPORTED、#990020 TERMINATED）｜预期 A/B/C 与 S01/S02 归零' AS step;
SOURCE database/migrations/checks_p2.sql;

ROLLBACK;

SELECT 'ROLLBACK 完成：合成状态流已全部回滚（未写入任何数据）；测试库应仍为 schema + 种子 + 00_seed_base' AS result;
