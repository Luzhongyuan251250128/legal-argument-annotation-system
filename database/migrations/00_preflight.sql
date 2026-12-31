-- ============================================================
-- 旧库只读预检（00_preflight.sql）
-- 用法（仓库根；纯 SELECT，不写任何库）：
--   mysql ... -t --default-character-set=utf8mb4 < database/migrations/00_preflight.sql \
--         > database/reports/preflight_<ts>.txt
-- 输出：① 预检项表（item / cnt / expect / status）② 旧审计 action 去重表 ③ 旧 labels_json 编码清单
-- 口径：expect=ZERO 的项必须为 0（status=OK），否则迁移前先处理；INFO 为需归档/知悉的计数
-- 旧库表为 utf8mb4_0900_ai_ci（旧 schema.sql 只写 DEFAULT CHARSET=utf8mb4）
-- ============================================================

SELECT item, cnt, expect,
       CASE WHEN expect = 'ZERO' THEN IF(cnt = 0, 'OK', 'ATTENTION') ELSE 'INFO' END AS status
FROM (
  SELECT '01 草稿任务（is_created=0，Q-DB-05 不迁）' AS item,
         (SELECT COUNT(*) FROM argument_annotator.tasks WHERE is_created = 0) AS cnt, 'INFO' AS expect
  UNION ALL
  SELECT '02 草稿任务（source_text 为空，Q-DB-05 不迁）',
         (SELECT COUNT(*) FROM argument_annotator.tasks WHERE is_created = 1 AND (source_text IS NULL OR source_text = '')), 'INFO'
  UNION ALL
  SELECT '03 同人兼任冲突（同任务既标注又裁定，R-1 / uk_tdm_td_user）',
         (SELECT COUNT(*) FROM argument_annotator.task_assignees a
            JOIN argument_annotator.task_adjudicators j ON j.task_id = a.task_id AND j.user_id = a.user_id), 'ZERO'
  UNION ALL
  SELECT '04 旧命题 start/end 为空（不入库，DB-Q4 #6）',
         (SELECT COUNT(*) FROM argument_annotator.propositions WHERE start_index IS NULL OR end_index IS NULL), 'INFO'
  UNION ALL
  SELECT '05 旧命题 end<=start（不入库）',
         (SELECT COUNT(*) FROM argument_annotator.propositions WHERE start_index IS NOT NULL AND end_index IS NOT NULL AND end_index <= start_index), 'INFO'
  UNION ALL
  SELECT '06 旧命题 end>文书 UTF-16 长度（不入库）',
         (SELECT COUNT(*) FROM argument_annotator.propositions p
            JOIN argument_annotator.annotation_versions o ON o.id = p.annotation_version_id
            JOIN argument_annotator.tasks t ON t.id = o.task_id
           WHERE p.end_index IS NOT NULL
             AND p.end_index > LENGTH(CONVERT(t.source_text USING utf16)) DIV 2), 'INFO'
  UNION ALL
  SELECT '07 旧关系 endpoints 端点 <2（迁为 PENDING_RELABEL）',
         (SELECT COUNT(*) FROM argument_annotator.relations r
           WHERE NOT JSON_VALID(r.endpoints) OR JSON_TYPE(r.endpoints) <> 'ARRAY'
              OR (SELECT COUNT(*) FROM JSON_TABLE(r.endpoints, '$[*]' COLUMNS (v JSON PATH '$')) j) < 2), 'INFO'
  UNION ALL
  SELECT '08 旧关系 endpoints 含未知引用（迁为 PENDING_RELABEL）',
         (SELECT COUNT(*) FROM argument_annotator.relations r
           WHERE JSON_VALID(r.endpoints) AND JSON_TYPE(r.endpoints) = 'ARRAY'
             AND (SELECT COUNT(*) FROM JSON_TABLE(r.endpoints, '$[*]' COLUMNS (v JSON PATH '$')) j
                   WHERE (JSON_TYPE(j.v) IN ('INTEGER','UNSIGNED INTEGER')
                          AND EXISTS (SELECT 1 FROM argument_annotator.propositions p
                                       WHERE p.id = CAST(j.v AS UNSIGNED) AND p.annotation_version_id = r.annotation_version_id))
                      OR (JSON_TYPE(j.v) = 'OBJECT'
                          AND EXISTS (SELECT 1 FROM argument_annotator.relations c
                                       WHERE c.id = CAST(j.v->>'$.relationId' AS UNSIGNED) AND c.annotation_version_id = r.annotation_version_id)))
               <> (SELECT COUNT(*) FROM JSON_TABLE(r.endpoints, '$[*]' COLUMNS (v JSON PATH '$')) j)), 'INFO'
  UNION ALL
  SELECT '09 旧关系 endpoints 非 JSON 数组（归档 relations_legacy）',
         (SELECT COUNT(*) FROM argument_annotator.relations WHERE NOT JSON_VALID(endpoints) OR JSON_TYPE(endpoints) <> 'ARRAY'), 'INFO'
  UNION ALL
  SELECT '10 旧关系类型非法（chk_relations_type 已保证 0）',
         (SELECT COUNT(*) FROM argument_annotator.relations WHERE type NOT IN ('S','A','M','J','I')), 'ZERO'
  UNION ALL
  SELECT '11 旧关系同版本重复 endpoints/type（后者置 REJECTED/LEGACY_DUPLICATE）',
         (SELECT IFNULL(SUM(c - 1), 0) FROM (
            SELECT COUNT(*) c FROM argument_annotator.relations
             GROUP BY annotation_version_id, type, CAST(endpoints AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_unicode_ci
            HAVING COUNT(*) > 1) x), 'INFO'
  UNION ALL
  SELECT '12 同一旧 task 多条 adjudications（仅最小 id 迁移，其余归档）',
         (SELECT IFNULL(SUM(c - 1), 0) FROM (
            SELECT COUNT(*) c FROM argument_annotator.adjudications GROUP BY task_id HAVING COUNT(*) > 1) x), 'INFO'
  UNION ALL
  SELECT '13 旧 final 任务数（tasks.final_annotation_version_id 非空）',
         (SELECT COUNT(*) FROM argument_annotator.tasks WHERE final_annotation_version_id IS NOT NULL), 'INFO'
  UNION ALL
  SELECT '14 旧 final 指向不存在的 annotation_versions（必须为 0）',
         (SELECT COUNT(*) FROM argument_annotator.tasks t
           WHERE t.final_annotation_version_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM argument_annotator.annotation_versions v WHERE v.id = t.final_annotation_version_id)), 'ZERO'
  UNION ALL
  SELECT '15 旧裁定 final_annotation_version_id 为空（整条归档 adjudications_legacy）',
         (SELECT COUNT(*) FROM argument_annotator.adjudications WHERE final_annotation_version_id IS NULL), 'INFO'
  UNION ALL
  SELECT '16 旧导出 format 非规范值（将规范化/回退 JSON）',
         (SELECT COUNT(*) FROM argument_annotator.exports
           WHERE UPPER(COALESCE(format, '')) NOT IN ('JSON','EXCEL','SVG','PNG','JPG')), 'INFO'
  UNION ALL
  SELECT '17 旧导出 created_by 为空（回退 admin #1）',
         (SELECT COUNT(*) FROM argument_annotator.exports WHERE created_by IS NULL), 'INFO'
  UNION ALL
  SELECT '18 旧导出 guideline_version 为空（回填 v1.2）',
         (SELECT COUNT(*) FROM argument_annotator.exports WHERE guideline_version IS NULL OR guideline_version = ''), 'INFO'
  UNION ALL
  SELECT '19 旧导出 download_url 非空（静态目录下线，迁移置 NULL）',
         (SELECT COUNT(*) FROM argument_annotator.exports WHERE download_url IS NOT NULL), 'INFO'
  UNION ALL
  SELECT '20 旧审计行数（event_type 由显式映射给出）',
         (SELECT COUNT(*) FROM argument_annotator.audit_logs), 'INFO'
  UNION ALL
  SELECT '21 tasks.labels_json 含种子外编码（仅保留 code、*_type_id=NULL，GM-C→SM-C）',
         (SELECT COUNT(*) FROM argument_annotator.tasks t
           WHERE t.labels_json IS NOT NULL
             AND EXISTS (SELECT 1 FROM JSON_TABLE(t.labels_json, '$[*]' COLUMNS (code VARCHAR(16) PATH '$')) j
                          WHERE j.code COLLATE utf8mb4_unicode_ci NOT IN
                                ('GF','GM','SM','GM-M','IS','Non','SF','GM-L','GM-I','GM-U','GM-O','SM-C','GM-C'))), 'INFO'
  UNION ALL
  SELECT '22 孤儿引用：propositions.annotation_version_id 不存在',
         (SELECT COUNT(*) FROM argument_annotator.propositions p
           WHERE NOT EXISTS (SELECT 1 FROM argument_annotator.annotation_versions v WHERE v.id = p.annotation_version_id)), 'ZERO'
  UNION ALL
  SELECT '23 孤儿引用：relations.annotation_version_id 不存在',
         (SELECT COUNT(*) FROM argument_annotator.relations r
           WHERE NOT EXISTS (SELECT 1 FROM argument_annotator.annotation_versions v WHERE v.id = r.annotation_version_id)), 'ZERO'
  UNION ALL
  SELECT '24 孤儿引用：task_assignees / task_adjudicators 指向不存在的 task 或 user',
         (SELECT (SELECT COUNT(*) FROM argument_annotator.task_assignees a
                   WHERE NOT EXISTS (SELECT 1 FROM argument_annotator.tasks t WHERE t.id = a.task_id)
                      OR NOT EXISTS (SELECT 1 FROM argument_annotator.users u WHERE u.id = a.user_id))
               + (SELECT COUNT(*) FROM argument_annotator.task_adjudicators j
                   WHERE NOT EXISTS (SELECT 1 FROM argument_annotator.tasks t WHERE t.id = j.task_id)
                      OR NOT EXISTS (SELECT 1 FROM argument_annotator.users u WHERE u.id = j.user_id))), 'ZERO'
  UNION ALL
  SELECT '25 孤儿引用：annotation_versions 指向不存在的 task / annotator',
         (SELECT COUNT(*) FROM argument_annotator.annotation_versions v
           WHERE NOT EXISTS (SELECT 1 FROM argument_annotator.tasks t WHERE t.id = v.task_id)
              OR NOT EXISTS (SELECT 1 FROM argument_annotator.users u WHERE u.id = v.annotator_id)), 'ZERO'
  UNION ALL
  SELECT '26 非草稿任务 source_text 重复（会触发 uk_documents_hash，必须为 0）',
         (SELECT IFNULL(SUM(c - 1), 0) FROM (
            SELECT COUNT(*) c FROM argument_annotator.tasks
             WHERE is_created = 1 AND source_text IS NOT NULL AND source_text <> ''
             GROUP BY SHA2(source_text, 256) HAVING COUNT(*) > 1) x), 'ZERO'
  UNION ALL
  SELECT '27 旧 id 越界（>=100000，与迁移偏移区间 100000+/200000+/300000+/400000+ 冲突，必须为 0）',
         (SELECT (SELECT IFNULL(MAX(id), 0) >= 100000 FROM argument_annotator.annotation_versions)
               + (SELECT IFNULL(MAX(id), 0) >= 100000 FROM argument_annotator.adjudications)
               + (SELECT IFNULL(MAX(id), 0) >= 100000 FROM argument_annotator.relations)
               + (SELECT IFNULL(MAX(id), 0) >= 100000 FROM argument_annotator.propositions)
               + (SELECT IFNULL(MAX(id), 0) >= 100000 FROM argument_annotator.tasks)
               + (SELECT IFNULL(MAX(id), 0) >= 100000 FROM argument_annotator.users)), 'ZERO'
) t;

-- ② 旧审计 action 去重表（决定 09_audit_logs 的映射覆盖）
SELECT action, COUNT(*) AS cnt
FROM argument_annotator.audit_logs
GROUP BY action
ORDER BY action;

-- ③ 旧 tasks.labels_json 编码清单（与 v1.2 种子 12 个要素类型比对）
SELECT j.code AS label_code, COUNT(*) AS cnt,
       IF(j.code IN ('GF','GM','SM','GM-M','IS','Non','SF','GM-L','GM-I','GM-U','GM-O','SM-C'), 'IN_SEED',
          IF(j.code = 'GM-C', 'MERGE_TO_SM-C', 'OUT_OF_SEED')) AS verdict
FROM argument_annotator.tasks t
JOIN JSON_TABLE(t.labels_json, '$[*]' COLUMNS (code VARCHAR(16) PATH '$')) j
WHERE t.labels_json IS NOT NULL
GROUP BY j.code
ORDER BY j.code;
