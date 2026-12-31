-- ============================================================
-- 迁移段 05：旧 final → 唯一命题集/唯一命题/映射/唯一关系集/唯一关系/端点/快照（legacy:true）
-- 依赖：04_props.sql；前置段：04
-- 规则（Q-DB-02/Q-DB-03/G4/G5）：
--   · final 版本 = tasks.final_annotation_version_id，缺失时回退旧 adjudications 中
--     同任务首个非空 final_annotation_version_id；无法解析的任务本段跳过（verify 计数）
--   · unique_proposition_sets(FORMED, round_no=1, revision_no=1, based_on_version_ids=[final_av_id],
--     formed_by = 旧裁定人，缺失回退 admin #1) → unique_propositions(provenance='ADOPTED')
--     → proposition_mappings(MAPPED)
--   · unique_relation_sets(FORMED, ups=同批 FORM 集, declare_no_relation=0) → unique_relations
--     → unique_relation_endpoints（端点指唯一命题/唯一关系；嵌套 child_unique_relation_id）
--   · export_snapshots：snapshot_json 含 "legacy":true（G4；无 legacy 列），
--     content_hash = SHA2 固定输入，frozen_by 回退 admin #1
--   · 回填 task_documents.active_unique_prop_set_id / active_unique_rel_set_id（doc_state
--     ∈ ADJUDICATED/EXPORTED 必须指向 FORM 集；G9 逻辑指针无 FK，由 verify 自检）
--   · 确定性 id 偏移：唯一集/快照 = 200000 + task_id；唯一命题/唯一关系 = 300000 + 旧 id
--     （preflight 已校验旧 id < 100000，避免与偏移区间冲突）
--   · 会话级 TEMPORARY TABLE（tmp_mig_*）仅本段使用，段末 DROP，不落盘、不属附录 B 结构
--   · 旧库表为 utf8mb4_0900_ai_ci，与目标 utf8mb4_unicode_ci 比较时显式 COLLATE
-- 可重入：各表 NOT EXISTS(主键)；二次执行 0 新增
-- 旧库：只读 SELECT
-- 回滚：DELETE FROM export_snapshots/unique_relation_endpoints/unique_relations/unique_relation_sets/
--       proposition_mappings/unique_propositions/unique_proposition_sets WHERE id BETWEEN 200000 AND 299999；
--       并 UPDATE task_documents SET active_unique_prop_set_id=NULL, active_unique_rel_set_id=NULL
-- ============================================================

-- 5.0 解析 final 版本
DROP TEMPORARY TABLE IF EXISTS tmp_mig_final;
CREATE TEMPORARY TABLE tmp_mig_final (
  task_id        BIGINT UNSIGNED NOT NULL,
  final_av_id    BIGINT UNSIGNED NOT NULL,
  adjudicator_id BIGINT UNSIGNED NULL,
  decided_at     DATETIME NULL,
  PRIMARY KEY (task_id)
);

INSERT INTO tmp_mig_final (task_id, final_av_id, adjudicator_id, decided_at)
SELECT o.id,
       COALESCE(o.final_annotation_version_id,
                (SELECT a.final_annotation_version_id FROM argument_annotator.adjudications a
                  WHERE a.task_id = o.id AND a.final_annotation_version_id IS NOT NULL
                  ORDER BY a.id LIMIT 1)),
       (SELECT a.adjudicator_id FROM argument_annotator.adjudications a
         WHERE a.task_id = o.id AND a.final_annotation_version_id IS NOT NULL ORDER BY a.id LIMIT 1),
       (SELECT a.decided_at FROM argument_annotator.adjudications a
         WHERE a.task_id = o.id AND a.final_annotation_version_id IS NOT NULL ORDER BY a.id LIMIT 1)
FROM argument_annotator.tasks o
JOIN task_documents td ON td.id = o.id
WHERE COALESCE(o.final_annotation_version_id,
                (SELECT a.final_annotation_version_id FROM argument_annotator.adjudications a
                  WHERE a.task_id = o.id AND a.final_annotation_version_id IS NOT NULL
                  ORDER BY a.id LIMIT 1)) IS NOT NULL;

-- 仅保留 final 版本已迁入（PROPOSITION 阶段行存在）的任务
DELETE FROM tmp_mig_final
 WHERE final_av_id NOT IN (SELECT id FROM annotation_versions WHERE stage = 'PROPOSITION');

-- 5.1 唯一命题集（FORMED）
INSERT INTO unique_proposition_sets (id, task_document_id, guideline_version_id, round_no, revision_no,
                                     status, supersedes_set_id, based_on_version_ids, formed_by, formed_at, version)
SELECT 200000 + f.task_id, f.task_id, 1, 1, 1, 'FORMED', NULL, JSON_ARRAY(f.final_av_id),
       COALESCE((SELECT u.id FROM users u WHERE u.id = f.adjudicator_id), 1),
       COALESCE(f.decided_at, '2026-01-01 00:00:00'), 1
FROM tmp_mig_final f
WHERE NOT EXISTS (SELECT 1 FROM unique_proposition_sets t WHERE t.id = 200000 + f.task_id);

-- 5.2 唯一命题（provenance='ADOPTED'；来自 final 版本的已迁入命题）
INSERT INTO unique_propositions (id, unique_proposition_set_id, guideline_version_id, prop_code, text,
                                 primary_type_id, secondary_type_id, primary_code, secondary_code,
                                 start_index, end_index, pos_x, pos_y, sort_order, provenance, created_at)
SELECT 300000 + p.id, 200000 + f.task_id, 1, p.prop_code, p.text,
       p.primary_type_id, p.secondary_type_id, p.primary_code, p.secondary_code,
       p.start_index, p.end_index, p.pos_x, p.pos_y, p.sort_order, 'ADOPTED', p.created_at
FROM tmp_mig_final f
JOIN propositions p ON p.annotation_version_id = f.final_av_id
WHERE NOT EXISTS (SELECT 1 FROM unique_propositions t WHERE t.id = 300000 + p.id);

-- 5.3 映射（BR-84：个人命题 → 唯一命题，MAPPED）
INSERT INTO proposition_mappings (task_document_id, unique_proposition_set_id, unique_proposition_id,
                                  personal_proposition_id, map_status, created_at)
SELECT f.task_id, 200000 + f.task_id, 300000 + p.id, p.id, 'MAPPED', p.created_at
FROM tmp_mig_final f
JOIN propositions p ON p.annotation_version_id = f.final_av_id
WHERE NOT EXISTS (SELECT 1 FROM proposition_mappings t
                   WHERE t.unique_proposition_set_id = 200000 + f.task_id
                     AND t.personal_proposition_id = p.id);

-- 5.4 唯一关系集（FORMED，基线=同批 FORM 唯一命题集）
INSERT INTO unique_relation_sets (id, task_document_id, guideline_version_id, round_no, revision_no,
                                  unique_proposition_set_id, status, declare_no_relation, no_relation_reason,
                                  based_on_version_ids, formed_by, formed_at, version)
SELECT 200000 + f.task_id, f.task_id, 1, 1, 1, 200000 + f.task_id, 'FORMED', 0, NULL,
       JSON_ARRAY(f.final_av_id),
       COALESCE((SELECT u.id FROM users u WHERE u.id = f.adjudicator_id), 1),
       COALESCE(f.decided_at, '2026-01-01 00:00:00'), 1
FROM tmp_mig_final f
WHERE NOT EXISTS (SELECT 1 FROM unique_relation_sets t WHERE t.id = 200000 + f.task_id);

-- 5.5 final 版本的关系与端点（仅可完整解析者）
DROP TEMPORARY TABLE IF EXISTS tmp_mig_final_rel;
CREATE TEMPORARY TABLE tmp_mig_final_rel (
  task_id        BIGINT UNSIGNED NOT NULL,
  rel_id         BIGINT UNSIGNED NOT NULL,
  av_id          BIGINT UNSIGNED NOT NULL,
  rel_code       VARCHAR(16) NOT NULL,
  type_code      CHAR(1) NOT NULL,
  endpoints_json JSON NOT NULL,
  created_at     DATETIME NOT NULL,
  PRIMARY KEY (rel_id)
);

INSERT INTO tmp_mig_final_rel (task_id, rel_id, av_id, rel_code, type_code, endpoints_json, created_at)
SELECT f.task_id, r.id, r.annotation_version_id, r.rel_code, r.type, r.endpoints, r.created_at
FROM tmp_mig_final f
JOIN argument_annotator.relations r ON r.annotation_version_id = f.final_av_id
WHERE r.type IN ('S', 'A', 'M', 'J', 'I')
  AND (SELECT COUNT(*) FROM JSON_TABLE(r.endpoints, '$[*]' COLUMNS (val JSON PATH '$')) j) >= 2
  AND (SELECT COUNT(*) FROM JSON_TABLE(r.endpoints, '$[*]' COLUMNS (val JSON PATH '$')) j
        WHERE (JSON_TYPE(j.val) IN ('INTEGER', 'UNSIGNED INTEGER')
               AND EXISTS (SELECT 1 FROM argument_annotator.propositions p
                            WHERE p.id = CAST(j.val AS UNSIGNED)
                              AND p.annotation_version_id = r.annotation_version_id))
           OR (JSON_TYPE(j.val) = 'OBJECT'
               AND EXISTS (SELECT 1 FROM argument_annotator.relations cr
                            WHERE cr.id = CAST(j.val->>'$.relationId' AS UNSIGNED)
                              AND cr.annotation_version_id = r.annotation_version_id)))
    = (SELECT COUNT(*) FROM JSON_TABLE(r.endpoints, '$[*]' COLUMNS (val JSON PATH '$')) j);

-- 端点展开并解析 ref（命题用 prop_code，嵌套关系用 rel_code）
DROP TEMPORARY TABLE IF EXISTS tmp_mig_final_ep;
CREATE TEMPORARY TABLE tmp_mig_final_ep (
  rel_id        BIGINT UNSIGNED NOT NULL,
  ord           INT NOT NULL,
  endpoint_type VARCHAR(16) NOT NULL,
  ref_code      VARCHAR(16) NOT NULL,
  prop_id       BIGINT UNSIGNED NULL,
  child_rel_id  BIGINT UNSIGNED NULL,
  PRIMARY KEY (rel_id, ord)
);

INSERT INTO tmp_mig_final_ep (rel_id, ord, endpoint_type, ref_code, prop_id, child_rel_id)
SELECT r.rel_id, jt.ord - 1,
       CASE WHEN JSON_TYPE(jt.val) = 'OBJECT' THEN 'RELATION' ELSE 'PROPOSITION' END,
       CASE WHEN JSON_TYPE(jt.val) = 'OBJECT'
            THEN (SELECT cr.rel_code FROM argument_annotator.relations cr
                   WHERE cr.id = CAST(jt.val->>'$.relationId' AS UNSIGNED))
            ELSE (SELECT p.prop_code FROM argument_annotator.propositions p
                   WHERE p.id = CAST(jt.val AS UNSIGNED)) END,
       CASE WHEN JSON_TYPE(jt.val) = 'OBJECT' THEN NULL ELSE CAST(jt.val AS UNSIGNED) END,
       CASE WHEN JSON_TYPE(jt.val) = 'OBJECT' THEN CAST(jt.val->>'$.relationId' AS UNSIGNED) ELSE NULL END
FROM tmp_mig_final_rel r
JOIN JSON_TABLE(r.endpoints_json, '$[*]' COLUMNS (ord FOR ORDINALITY, val JSON PATH '$')) jt;

-- 唯一关系（dedup_key：S/A 按 ordinal 有序，J/M/I 端点排序；type|ref1|ref2...）
INSERT INTO unique_relations (id, unique_relation_set_id, guideline_version_id, unique_proposition_set_id,
                              rel_code, relation_type_id, type_code, dedup_key, created_at)
SELECT 300000 + r.rel_id, 200000 + r.task_id, 1, 200000 + r.task_id, r.rel_code,
       (SELECT grt.id FROM guideline_relation_types grt
         WHERE grt.guideline_version_id = 1 AND grt.code = r.type_code COLLATE utf8mb4_unicode_ci),
       r.type_code,
       CONCAT(r.type_code, '|',
              (SELECT GROUP_CONCAT(e.ref_code ORDER BY
                        CASE WHEN r.type_code IN ('S', 'A') THEN e.ord END ASC,
                        CASE WHEN r.type_code IN ('J', 'M', 'I') THEN e.ref_code END ASC
                        SEPARATOR '|')
                 FROM tmp_mig_final_ep e WHERE e.rel_id = r.rel_id)),
       r.created_at
FROM tmp_mig_final_rel r
WHERE NOT EXISTS (SELECT 1 FROM unique_relations t WHERE t.id = 300000 + r.rel_id);

-- 唯一关系端点
INSERT INTO unique_relation_endpoints (unique_relation_id, unique_relation_set_id, baseline_prop_set_id,
                                       ordinal, endpoint_role, endpoint_type,
                                       unique_proposition_id, child_unique_relation_id)
SELECT 300000 + e.rel_id, 200000 + r.task_id, 200000 + r.task_id, e.ord,
       CASE WHEN r.type_code IN ('S', 'A') THEN IF(e.ord = 0, 'SOURCE', 'TARGET') ELSE 'MEMBER' END,
       CASE WHEN e.endpoint_type = 'RELATION' THEN 'UNIQUE_RELATION' ELSE 'UNIQUE_PROPOSITION' END,
       CASE WHEN e.endpoint_type = 'PROPOSITION' THEN 300000 + e.prop_id END,
       CASE WHEN e.endpoint_type = 'RELATION' THEN 300000 + e.child_rel_id END
FROM tmp_mig_final_ep e
JOIN tmp_mig_final_rel r ON r.rel_id = e.rel_id
WHERE NOT EXISTS (SELECT 1 FROM unique_relation_endpoints t
                   WHERE t.unique_relation_id = 300000 + e.rel_id AND t.ordinal = e.ord);

-- 5.6 旧 final 快照（snapshot_json 含 "legacy":true，G4）
INSERT INTO export_snapshots (id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id,
                              guideline_version_id, snapshot_json, content_hash, frozen_by, frozen_at)
SELECT 200000 + f.task_id, f.task_id, f.task_id, 200000 + f.task_id, 200000 + f.task_id, 1,
       JSON_OBJECT(
         'legacy', TRUE,
         'source', 'legacy-final',
         'guidelineVersionId', 1,
         'guidelineVersion', 'v1.2',
         'taskId', f.task_id,
         'finalAnnotationVersionId', f.final_av_id,
         'propositions',
           (SELECT COALESCE(JSON_ARRAYAGG(JSON_OBJECT('propCode', up.prop_code, 'text', up.text,
                                                      'start', up.start_index, 'end', up.end_index,
                                                      'primaryCode', up.primary_code,
                                                      'secondaryCode', up.secondary_code)), JSON_ARRAY())
              FROM unique_propositions up WHERE up.unique_proposition_set_id = 200000 + f.task_id),
         'relations',
           (SELECT COALESCE(JSON_ARRAYAGG(JSON_OBJECT('relCode', ur.rel_code, 'typeCode', ur.type_code,
                                                      'dedupKey', ur.dedup_key)), JSON_ARRAY())
              FROM unique_relations ur WHERE ur.unique_relation_set_id = 200000 + f.task_id)
       ),
       SHA2(CONCAT_WS('|', 'legacy-final', f.task_id, f.final_av_id), 256),
       COALESCE((SELECT u.id FROM users u WHERE u.id = f.adjudicator_id), 1),
       COALESCE(f.decided_at, '2026-01-01 00:00:00')
FROM tmp_mig_final f
WHERE NOT EXISTS (SELECT 1 FROM export_snapshots t WHERE t.id = 200000 + f.task_id);

-- 5.7 回填 active 指针（ADJUDICATED/EXPORTED 文书必须指向 FORM 集）
UPDATE task_documents td
JOIN tmp_mig_final f ON f.task_id = td.id
SET td.active_unique_prop_set_id = 200000 + f.task_id,
    td.active_unique_rel_set_id  = 200000 + f.task_id
WHERE td.doc_state IN ('ADJUDICATED', 'EXPORTED')
  AND (td.active_unique_prop_set_id IS NULL OR td.active_unique_rel_set_id IS NULL);

-- 段尾校验
DROP PROCEDURE IF EXISTS laas_assert;
DELIMITER //
CREATE PROCEDURE laas_assert(IN cond INT, IN msg VARCHAR(255))
BEGIN
  IF cond = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = msg;
  END IF;
END //
DELIMITER ;

CALL laas_assert(
  (SELECT COUNT(*) FROM tmp_mig_final) = (SELECT COUNT(*) FROM unique_proposition_sets WHERE id BETWEEN 200000 AND 299999),
  '05_legacy_final: FORM 唯一命题集数 ≠ 可解析旧 final 数');

CALL laas_assert(
  (SELECT COUNT(*) FROM unique_proposition_sets WHERE id BETWEEN 200000 AND 299999)
  = (SELECT COUNT(*) FROM unique_relation_sets WHERE id BETWEEN 200000 AND 299999),
  '05_legacy_final: FORM 唯一命题集数 ≠ FORM 唯一关系集数');

CALL laas_assert(
  (SELECT COUNT(*) FROM tmp_mig_final) = (SELECT COUNT(*) FROM export_snapshots WHERE id BETWEEN 200000 AND 299999),
  '05_legacy_final: legacy 快照数 ≠ 可解析旧 final 数');

CALL laas_assert(
  (SELECT COUNT(*) FROM task_documents
    WHERE doc_state IN ('ADJUDICATED', 'EXPORTED')
      AND (active_unique_prop_set_id IS NULL OR active_unique_rel_set_id IS NULL)) = 0,
  '05_legacy_final: 存在 ADJUDICATED/EXPORTED 文书缺 active 指针');

DROP PROCEDURE laas_assert;
DROP TEMPORARY TABLE IF EXISTS tmp_mig_final_ep;
DROP TEMPORARY TABLE IF EXISTS tmp_mig_final_rel;
DROP TEMPORARY TABLE IF EXISTS tmp_mig_final;
