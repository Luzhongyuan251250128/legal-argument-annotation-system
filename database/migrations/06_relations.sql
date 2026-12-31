-- ============================================================
-- 迁移段 06：个人关系（RELATION 阶段版本 + 基线唯一命题集 + relations/relation_endpoints）
-- 依赖：05_legacy_final.sql；前置段：05
-- 规则（Q-DB-04 / G2 / G9）：
--   · 旧一版的 RELATION 阶段行 id = 100000 + 旧 annotation_version id（不复用旧 id 跨 stage）
--     状态：final/submitted→SUBMITTED；draft→DRAFT；rejected→SUPERSEDED
--   · 基线唯一命题集：旧 final 采用版 → 复用 05 段的 FORM 集（200000 + task_id）；
--     其余有关系的版本 → 建 status='SUPERSEDED' 基线集（id = 400000 + 旧 av id，
--     revision_no = 100 + 同文书序号，不占 uk_ups_formed 的 FORM 位），并配
--     unique_propositions（id = 300000 + 旧命题 id）+ proposition_mappings(MAPPED)
--   · relations：dedup_key = type|端点 ref（S/A 按 ordinal 有序，J/M/I 端点排序；
--     命题用 prop_code，嵌套关系用 rel_code）；同版本重复 ACTIVE 键 → 后者置
--     REJECTED/LEGACY_DUPLICATE；端点 <2 或含不可解析引用 → PENDING_RELABEL/
--     status_reason='LEGACY_MIGRATION'（不写端点行）；endpoints 非法 JSON 或类型非法
--     → 整行归档 relations_legacy
--   · relation_endpoints：仅对 ACTIVE 行写入；proposition_id 指唯一命题（300000 + 旧命题 id），
--     child_relation_id 指同版本子关系（旧 relation id）；S/A ordinal 0=SOURCE/1=TARGET，
--     J/M/I 均 MEMBER；expression 字段丢弃
--   · 旧库表为 utf8mb4_0900_ai_ci，跨库比较显式 COLLATE
-- 可重入：各表 NOT EXISTS(主键/自然键)；二次执行 0 新增
-- 旧库：只读 SELECT
-- 回滚：DROP TABLE relations_legacy（如需）；DELETE FROM relation_endpoints/relations WHERE id < 100000；
--       DELETE FROM annotation_versions WHERE stage='RELATION' AND id >= 100000；
--       DELETE FROM unique_propositions WHERE id >= 300000 AND unique_proposition_set_id >= 400000；
--       DELETE FROM unique_proposition_sets WHERE id >= 400000
-- ============================================================

-- 6.0 归档表（旧关系无法入库者）
CREATE TABLE IF NOT EXISTS relations_legacy (
  id BIGINT UNSIGNED NOT NULL,
  annotation_version_id BIGINT UNSIGNED NULL,
  rel_code VARCHAR(16) NULL,
  type CHAR(1) NULL,
  endpoints JSON NULL,
  expression VARCHAR(512) NULL,
  created_at DATETIME NULL,
  legacy_reason VARCHAR(255) NULL,
  archived_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='旧 relations 归档（无法解析/非法类型等，只读；不属附录 B 28 表）';

-- 6.1 需要 RELATION 阶段行的版本（旧库中该版本至少有一条关系）
DROP TEMPORARY TABLE IF EXISTS tmp_mig_rel_ver;
CREATE TEMPORARY TABLE tmp_mig_rel_ver (
  av_id           BIGINT UNSIGNED NOT NULL,
  task_id         BIGINT UNSIGNED NOT NULL,
  is_final        TINYINT(1) NOT NULL,
  baseline_ups_id BIGINT UNSIGNED NULL,
  PRIMARY KEY (av_id)
);

INSERT INTO tmp_mig_rel_ver (av_id, task_id, is_final, baseline_ups_id)
SELECT o.id, o.task_id,
       CASE WHEN o.id = COALESCE(ot.final_annotation_version_id,
                (SELECT a.final_annotation_version_id FROM argument_annotator.adjudications a
                  WHERE a.task_id = o.task_id AND a.final_annotation_version_id IS NOT NULL
                  ORDER BY a.id LIMIT 1)) THEN 1 ELSE 0 END,
       CASE WHEN o.id = COALESCE(ot.final_annotation_version_id,
                (SELECT a.final_annotation_version_id FROM argument_annotator.adjudications a
                  WHERE a.task_id = o.task_id AND a.final_annotation_version_id IS NOT NULL
                  ORDER BY a.id LIMIT 1)) THEN 200000 + o.task_id ELSE NULL END
FROM argument_annotator.annotation_versions o
JOIN argument_annotator.tasks ot ON ot.id = o.task_id
JOIN task_documents td ON td.id = o.task_id
WHERE EXISTS (SELECT 1 FROM argument_annotator.relations r WHERE r.annotation_version_id = o.id);

-- 6.2 非 final 版本的 SUPERSEDED 基线唯一命题集（不占 FORM 位）
INSERT INTO unique_proposition_sets (id, task_document_id, guideline_version_id, round_no, revision_no,
                                     status, supersedes_set_id, based_on_version_ids, formed_by, formed_at, version)
SELECT 400000 + v.av_id, v.task_id, 1, 1,
       100 + ROW_NUMBER() OVER (PARTITION BY v.task_id ORDER BY v.av_id),
       'SUPERSEDED', NULL, JSON_ARRAY(v.av_id), 1, '2026-01-01 00:00:00', 1
FROM tmp_mig_rel_ver v
WHERE v.is_final = 0
  AND NOT EXISTS (SELECT 1 FROM unique_proposition_sets t WHERE t.id = 400000 + v.av_id);

UPDATE tmp_mig_rel_ver v
SET v.baseline_ups_id = 400000 + v.av_id
WHERE v.is_final = 0 AND v.baseline_ups_id IS NULL;

-- 6.3 非 final 基线的唯一命题（配 unique_propositions）+ 映射
INSERT INTO unique_propositions (id, unique_proposition_set_id, guideline_version_id, prop_code, text,
                                 primary_type_id, secondary_type_id, primary_code, secondary_code,
                                 start_index, end_index, pos_x, pos_y, sort_order, provenance, created_at)
SELECT 300000 + p.id, 400000 + v.av_id, 1, p.prop_code, p.text,
       p.primary_type_id, p.secondary_type_id, p.primary_code, p.secondary_code,
       p.start_index, p.end_index, p.pos_x, p.pos_y, p.sort_order, 'ADOPTED', p.created_at
FROM tmp_mig_rel_ver v
JOIN propositions p ON p.annotation_version_id = v.av_id
WHERE v.is_final = 0
  AND NOT EXISTS (SELECT 1 FROM unique_propositions t WHERE t.id = 300000 + p.id);

INSERT INTO proposition_mappings (task_document_id, unique_proposition_set_id, unique_proposition_id,
                                  personal_proposition_id, map_status, created_at)
SELECT v.task_id, 400000 + v.av_id, 300000 + p.id, p.id, 'MAPPED', p.created_at
FROM tmp_mig_rel_ver v
JOIN propositions p ON p.annotation_version_id = v.av_id
WHERE v.is_final = 0
  AND NOT EXISTS (SELECT 1 FROM proposition_mappings t
                   WHERE t.unique_proposition_set_id = 400000 + v.av_id
                     AND t.personal_proposition_id = p.id);

-- 6.4 RELATION 阶段个人版本（id = 100000 + 旧 av id）
INSERT INTO annotation_versions (id, task_document_id, guideline_version_id, annotator_id, stage, round_no,
                                 version_no, status, unique_proposition_set_id, submitted_at, frozen_at,
                                 created_at, updated_at, version)
SELECT 100000 + o.id, o.task_id, 1, o.annotator_id, 'RELATION', 1, o.version_no,
       CASE o.status
         WHEN 'draft'     THEN 'DRAFT'
         WHEN 'submitted' THEN 'SUBMITTED'
         WHEN 'final'     THEN 'SUBMITTED'
         WHEN 'rejected'  THEN 'SUPERSEDED'
         ELSE 'DRAFT'
       END,
       v.baseline_ups_id, o.submitted_at, NULL, o.created_at, o.updated_at, 1
FROM argument_annotator.annotation_versions o
JOIN tmp_mig_rel_ver v ON v.av_id = o.id
JOIN users u ON u.id = o.annotator_id
WHERE NOT EXISTS (SELECT 1 FROM annotation_versions t WHERE t.id = 100000 + o.id);

-- 6.5 关系行（可解析者）
DROP TEMPORARY TABLE IF EXISTS tmp_mig_rel;
CREATE TEMPORARY TABLE tmp_mig_rel (
  rel_id          BIGINT UNSIGNED NOT NULL,
  av_id           BIGINT UNSIGNED NOT NULL,
  task_id         BIGINT UNSIGNED NOT NULL,
  baseline_ups_id BIGINT UNSIGNED NOT NULL,
  rel_code        VARCHAR(16) NOT NULL,
  type_code       CHAR(1) NOT NULL,
  endpoints_json  JSON NOT NULL,
  created_at      DATETIME NOT NULL,
  ep_total        INT NOT NULL,
  ep_resolved     INT NOT NULL,
  PRIMARY KEY (rel_id)
);

INSERT INTO tmp_mig_rel (rel_id, av_id, task_id, baseline_ups_id, rel_code, type_code, endpoints_json,
                         created_at, ep_total, ep_resolved)
SELECT r.id, v.av_id, v.task_id, v.baseline_ups_id, r.rel_code, r.type, r.endpoints, r.created_at,
       (SELECT COUNT(*) FROM JSON_TABLE(r.endpoints, '$[*]' COLUMNS (val JSON PATH '$')) j),
       (SELECT COUNT(*) FROM JSON_TABLE(r.endpoints, '$[*]' COLUMNS (val JSON PATH '$')) j
         WHERE (JSON_TYPE(j.val) IN ('INTEGER', 'UNSIGNED INTEGER')
                AND EXISTS (SELECT 1 FROM argument_annotator.propositions p
                             WHERE p.id = CAST(j.val AS UNSIGNED)
                               AND p.annotation_version_id = r.annotation_version_id))
            OR (JSON_TYPE(j.val) = 'OBJECT'
                AND EXISTS (SELECT 1 FROM argument_annotator.relations cr
                             WHERE cr.id = CAST(j.val->>'$.relationId' AS UNSIGNED)
                               AND cr.annotation_version_id = r.annotation_version_id)))
FROM argument_annotator.relations r
JOIN tmp_mig_rel_ver v ON v.av_id = r.annotation_version_id
WHERE r.type IN ('S', 'A', 'M', 'J', 'I')
  AND JSON_VALID(r.endpoints)
  AND JSON_TYPE(r.endpoints) = 'ARRAY';

-- 6.6 端点展开（仅可解析行）
DROP TEMPORARY TABLE IF EXISTS tmp_mig_rel_ep;
CREATE TEMPORARY TABLE tmp_mig_rel_ep (
  rel_id        BIGINT UNSIGNED NOT NULL,
  ord           INT NOT NULL,
  endpoint_type VARCHAR(16) NOT NULL,
  ref_code      VARCHAR(16) NOT NULL,
  prop_id       BIGINT UNSIGNED NULL,
  child_rel_id  BIGINT UNSIGNED NULL,
  PRIMARY KEY (rel_id, ord)
);

INSERT INTO tmp_mig_rel_ep (rel_id, ord, endpoint_type, ref_code, prop_id, child_rel_id)
SELECT r.rel_id, jt.ord - 1,
       CASE WHEN JSON_TYPE(jt.val) = 'OBJECT' THEN 'RELATION' ELSE 'PROPOSITION' END,
       CASE WHEN JSON_TYPE(jt.val) = 'OBJECT'
            THEN (SELECT cr.rel_code FROM argument_annotator.relations cr
                   WHERE cr.id = CAST(jt.val->>'$.relationId' AS UNSIGNED))
            ELSE (SELECT p.prop_code FROM argument_annotator.propositions p
                   WHERE p.id = CAST(jt.val AS UNSIGNED)) END,
       CASE WHEN JSON_TYPE(jt.val) = 'OBJECT' THEN NULL ELSE CAST(jt.val AS UNSIGNED) END,
       CASE WHEN JSON_TYPE(jt.val) = 'OBJECT' THEN CAST(jt.val->>'$.relationId' AS UNSIGNED) ELSE NULL END
FROM tmp_mig_rel r
JOIN JSON_TABLE(r.endpoints_json, '$[*]' COLUMNS (ord FOR ORDINALITY, val JSON PATH '$')) jt
WHERE r.ep_total = r.ep_resolved;

-- 6.7 关系行落库（合法 → ACTIVE；同版本重复 dedup_key → REJECTED/LEGACY_DUPLICATE；
--     端点不足或不可解析 → PENDING_RELABEL/LEGACY_MIGRATION）
DROP TEMPORARY TABLE IF EXISTS tmp_mig_rel_dup;
DROP TEMPORARY TABLE IF EXISTS tmp_mig_rel_key;
CREATE TEMPORARY TABLE tmp_mig_rel_key (
  rel_id      BIGINT UNSIGNED NOT NULL,
  av_id       BIGINT UNSIGNED NOT NULL,
  dedup_key   VARCHAR(255) NOT NULL,
  new_status  VARCHAR(16) NOT NULL,
  new_reason  VARCHAR(64) NULL,
  PRIMARY KEY (rel_id),
  KEY idx_key (av_id, dedup_key)
);

INSERT INTO tmp_mig_rel_key (rel_id, av_id, dedup_key, new_status, new_reason)
SELECT r.rel_id, r.av_id,
       CONCAT(r.type_code, '|',
              COALESCE((SELECT GROUP_CONCAT(e.ref_code ORDER BY
                                 CASE WHEN r.type_code IN ('S', 'A') THEN e.ord END ASC,
                                 CASE WHEN r.type_code IN ('J', 'M', 'I') THEN e.ref_code END ASC
                                 SEPARATOR '|')
                          FROM tmp_mig_rel_ep e WHERE e.rel_id = r.rel_id),
                       r.rel_code)),
       CASE WHEN r.ep_total < 2 OR r.ep_total <> r.ep_resolved THEN 'PENDING_RELABEL' ELSE 'ACTIVE' END,
       CASE WHEN r.ep_total < 2 OR r.ep_total <> r.ep_resolved THEN 'LEGACY_MIGRATION' ELSE NULL END
FROM tmp_mig_rel r;

-- 同版本 ACTIVE 键重复者：保留最小旧 id，其余置 REJECTED/LEGACY_DUPLICATE
-- （MySQL 同一查询不能重复引用同一张 TEMPORARY TABLE，故先落 tmp_mig_rel_dup）
DROP TEMPORARY TABLE IF EXISTS tmp_mig_rel_dup;
CREATE TEMPORARY TABLE tmp_mig_rel_dup (
  rel_id BIGINT UNSIGNED NOT NULL,
  rn     INT NOT NULL,
  PRIMARY KEY (rel_id)
);
INSERT INTO tmp_mig_rel_dup (rel_id, rn)
SELECT rel_id, ROW_NUMBER() OVER (PARTITION BY av_id, dedup_key ORDER BY rel_id)
FROM tmp_mig_rel_key WHERE new_status = 'ACTIVE';

UPDATE tmp_mig_rel_key k
JOIN tmp_mig_rel_dup d ON d.rel_id = k.rel_id
SET k.new_status = 'REJECTED', k.new_reason = 'LEGACY_DUPLICATE'
WHERE d.rn > 1;

INSERT INTO relations (id, annotation_version_id, guideline_version_id, unique_proposition_set_id,
                       rel_code, relation_type_id, type_code, dedup_key, status, status_reason,
                       created_at, updated_at, version)
SELECT r.rel_id, 100000 + r.av_id, 1, r.baseline_ups_id, r.rel_code,
       (SELECT grt.id FROM guideline_relation_types grt
         WHERE grt.guideline_version_id = 1 AND grt.code = r.type_code COLLATE utf8mb4_unicode_ci),
       r.type_code, k.dedup_key, k.new_status, k.new_reason,
       r.created_at, r.created_at, 1
FROM tmp_mig_rel r
JOIN tmp_mig_rel_key k ON k.rel_id = r.rel_id
WHERE NOT EXISTS (SELECT 1 FROM relations t WHERE t.id = r.rel_id);

-- 6.8 端点落库（仅 ACTIVE 且端点完整解析的关系）
INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal,
                                endpoint_role, endpoint_type, proposition_id, child_relation_id)
SELECT e.rel_id, 100000 + r.av_id, r.baseline_ups_id, e.ord,
       CASE WHEN r.type_code IN ('S', 'A') THEN IF(e.ord = 0, 'SOURCE', 'TARGET') ELSE 'MEMBER' END,
       e.endpoint_type,
       CASE WHEN e.endpoint_type = 'PROPOSITION' THEN 300000 + e.prop_id END,
       CASE WHEN e.endpoint_type = 'RELATION' THEN e.child_rel_id END
FROM tmp_mig_rel_ep e
JOIN tmp_mig_rel r ON r.rel_id = e.rel_id
JOIN relations t ON t.id = e.rel_id AND t.status = 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM relation_endpoints x
                   WHERE x.relation_id = e.rel_id AND x.ordinal = e.ord);

-- 6.9 归档：类型非法 / endpoints 非 JSON 数组 / 未被 6.5 收录者
INSERT INTO relations_legacy (id, annotation_version_id, rel_code, type, endpoints, expression, created_at, legacy_reason)
SELECT r.id, r.annotation_version_id, r.rel_code, r.type, r.endpoints, r.expression, r.created_at,
       CASE
         WHEN r.type NOT IN ('S', 'A', 'M', 'J', 'I') THEN 'ILLEGAL_TYPE'
         WHEN NOT JSON_VALID(r.endpoints) OR JSON_TYPE(r.endpoints) <> 'ARRAY' THEN 'UNPARSEABLE_ENDPOINTS'
         ELSE 'NOT_MIGRATED'
       END
FROM argument_annotator.relations r
JOIN annotation_versions av ON av.id = 100000 + r.annotation_version_id AND av.stage = 'RELATION'
WHERE NOT EXISTS (SELECT 1 FROM tmp_mig_rel t WHERE t.rel_id = r.id)
  AND NOT EXISTS (SELECT 1 FROM relations_legacy l WHERE l.id = r.id);

-- 段尾校验：旧关系行数 = relations(旧 id) + relations_legacy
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
  (SELECT COUNT(*) FROM argument_annotator.relations r
     JOIN argument_annotator.annotation_versions o ON o.id = r.annotation_version_id
     JOIN task_documents td ON td.id = o.task_id)
  = (SELECT COUNT(*) FROM relations t WHERE t.id < 100000)
    + (SELECT COUNT(*) FROM relations_legacy),
  '06_relations: 旧关系行数 ≠ 新 relations + relations_legacy（存在丢行）');

CALL laas_assert(
  (SELECT COUNT(*) FROM relations WHERE status = 'ACTIVE')
  = (SELECT COUNT(DISTINCT relation_id) FROM relation_endpoints),
  '06_relations: ACTIVE 关系数 ≠ 有端点的关系数');

DROP PROCEDURE laas_assert;
DROP TEMPORARY TABLE IF EXISTS tmp_mig_rel_dup;
DROP TEMPORARY TABLE IF EXISTS tmp_mig_rel_key;
DROP TEMPORARY TABLE IF EXISTS tmp_mig_rel_ep;
DROP TEMPORARY TABLE IF EXISTS tmp_mig_rel;
DROP TEMPORARY TABLE IF EXISTS tmp_mig_rel_ver;
