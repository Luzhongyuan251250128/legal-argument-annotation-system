-- ============================================================
-- 迁移对账（verify_migration.sql）
-- 用法（仓库根执行；目标库为默认库，旧库只读参照）：
--   mysql ... --default-character-set=utf8mb4 argument_annotator_v2 < database/migrations/verify_migration.sql
-- 输出：item / old_cnt / new_cnt / diff / status（status 全 OK 即 diff=0）
-- 口径（spec §5）：草稿归档、*_legacy 归档表、adjudications 拆 2 行、SUPERSEDED 基线均计入；
--   ⑬ 悬空 active 指针（G9 无 FK）在此自检，应为 0
-- ============================================================

SELECT item, old_cnt, new_cnt, (new_cnt - old_cnt) AS diff,
       IF(new_cnt = old_cnt, 'OK', 'DIFF') AS status
FROM (
  -- ---------- 用户与指南 ----------
  SELECT '01 users：旧 users = 新 users（旧 id 覆盖）' AS item,
         (SELECT COUNT(*) FROM argument_annotator.users) AS old_cnt,
         (SELECT COUNT(*) FROM users u WHERE u.id IN (SELECT id FROM argument_annotator.users)) AS new_cnt
  UNION ALL
  SELECT '02 labels：旧 labels 10 行 = v1.2 annotation_enabled=1 行数（总 12）',
         (SELECT COUNT(*) FROM argument_annotator.labels),
         (SELECT COUNT(*) FROM guideline_element_types WHERE guideline_version_id = 1 AND annotation_enabled = 1)
  UNION ALL
  SELECT '03 guideline_element_types 总数（应 12）', 12,
         (SELECT COUNT(*) FROM guideline_element_types WHERE guideline_version_id = 1)
  UNION ALL
  SELECT '04 guideline_relation_types（应 5，S/A/J/M/I）', 5,
         (SELECT COUNT(*) FROM guideline_relation_types WHERE guideline_version_id = 1)

  -- ---------- tasks / documents / task_documents（1:1:1）----------
  UNION ALL
  SELECT '05 tasks：旧已创建且非空文本 = 新 tasks',
         (SELECT COUNT(*) FROM argument_annotator.tasks WHERE is_created = 1 AND source_text IS NOT NULL AND source_text <> ''),
         (SELECT COUNT(*) FROM tasks)
  UNION ALL
  SELECT '06 documents = 新 tasks（1:1:1）', (SELECT COUNT(*) FROM tasks), (SELECT COUNT(*) FROM documents)
  UNION ALL
  SELECT '07 task_documents = 新 tasks（1:1:1）', (SELECT COUNT(*) FROM tasks), (SELECT COUNT(*) FROM task_documents)
  UNION ALL
  SELECT '08 旧 tasks 总数 = 新 task_documents + 归档草稿（Q-DB-05）',
         (SELECT COUNT(*) FROM argument_annotator.tasks),
         (SELECT COUNT(*) FROM task_documents)
           + (SELECT COUNT(*) FROM argument_annotator.tasks WHERE NOT (is_created = 1 AND source_text IS NOT NULL AND source_text <> ''))
  UNION ALL
  SELECT '09 归档草稿行数（is_created=0 或 source_text 为空，不迁）',
         (SELECT COUNT(*) FROM argument_annotator.tasks WHERE NOT (is_created = 1 AND source_text IS NOT NULL AND source_text <> '')),
         (SELECT COUNT(*) FROM argument_annotator.tasks WHERE NOT (is_created = 1 AND source_text IS NOT NULL AND source_text <> ''))
  UNION ALL
  SELECT '10 doc_state=EXPORTED（旧有导出）',
         (SELECT COUNT(*) FROM argument_annotator.tasks o WHERE o.is_created = 1 AND o.source_text IS NOT NULL AND o.source_text <> ''
            AND EXISTS (SELECT 1 FROM argument_annotator.exports e WHERE e.task_id = o.id)),
         (SELECT COUNT(*) FROM task_documents WHERE doc_state = 'EXPORTED')
  UNION ALL
  SELECT '11 doc_state=ADJUDICATED（旧 adjudicated=1 且无导出）',
         (SELECT COUNT(*) FROM argument_annotator.tasks o WHERE o.is_created = 1 AND o.source_text IS NOT NULL AND o.source_text <> ''
            AND o.adjudicated = 1 AND NOT EXISTS (SELECT 1 FROM argument_annotator.exports e WHERE e.task_id = o.id)),
         (SELECT COUNT(*) FROM task_documents WHERE doc_state = 'ADJUDICATED')
  UNION ALL
  SELECT '12 doc_state=PENDING_PROPOSITION_ADJUDICATION（旧 annotation_submitted=1）',
         (SELECT COUNT(*) FROM argument_annotator.tasks o WHERE o.is_created = 1 AND o.source_text IS NOT NULL AND o.source_text <> ''
            AND o.annotation_submitted = 1 AND o.adjudicated = 0
            AND NOT EXISTS (SELECT 1 FROM argument_annotator.exports e WHERE e.task_id = o.id)),
         (SELECT COUNT(*) FROM task_documents WHERE doc_state = 'PENDING_PROPOSITION_ADJUDICATION')
  UNION ALL
  SELECT '13 doc_state=PENDING_ANNOTATION（其余）',
         (SELECT COUNT(*) FROM argument_annotator.tasks o WHERE o.is_created = 1 AND o.source_text IS NOT NULL AND o.source_text <> ''
            AND o.annotation_submitted = 0 AND o.adjudicated = 0
            AND NOT EXISTS (SELECT 1 FROM argument_annotator.exports e WHERE e.task_id = o.id)),
         (SELECT COUNT(*) FROM task_documents WHERE doc_state = 'PENDING_ANNOTATION')
  UNION ALL
  SELECT '14 tasks.status 与 task_documents.doc_state 一致（不一致应为 0）', 0,
         (SELECT COUNT(*) FROM tasks t JOIN task_documents td ON td.task_id = t.id WHERE t.status <> td.doc_state)
  UNION ALL
  SELECT '15 documents.reason_status=FAILED（旧理由区间越界/非法）',
         (SELECT COUNT(*) FROM argument_annotator.tasks o
           WHERE o.is_created = 1 AND o.source_text IS NOT NULL AND o.source_text <> ''
             AND (o.reason_start IS NOT NULL OR o.reason_end IS NOT NULL OR o.reason_text IS NOT NULL)
             AND NOT (o.reason_start IS NOT NULL AND o.reason_end IS NOT NULL
                      AND o.reason_start >= 0 AND o.reason_end > o.reason_start
                      AND o.reason_end <= LENGTH(CONVERT(o.source_text USING utf16)) DIV 2)),
         (SELECT COUNT(*) FROM documents WHERE reason_status = 'FAILED')

  -- ---------- 成员 ----------
  UNION ALL
  SELECT '16 task_document_members：旧 assignees∪adjudicators 去重 = 新成员',
         (SELECT COUNT(*) FROM (
            SELECT a.task_id, a.user_id FROM argument_annotator.task_assignees a JOIN task_documents td ON td.id = a.task_id
            UNION
            SELECT j.task_id, j.user_id FROM argument_annotator.task_adjudicators j JOIN task_documents td ON td.id = j.task_id) x),
         (SELECT COUNT(*) FROM task_document_members)
  UNION ALL
  SELECT '17 同人兼任冲突（R-1，应为 0）', 0,
         (SELECT COUNT(*) FROM argument_annotator.task_assignees a
            JOIN argument_annotator.task_adjudicators j ON j.task_id = a.task_id AND j.user_id = a.user_id
            JOIN task_documents td ON td.id = a.task_id)

  -- ---------- 命题 ----------
  UNION ALL
  SELECT '18 propositions：旧索引合法命题 = 新 propositions',
         (SELECT COUNT(*) FROM argument_annotator.propositions p
            JOIN argument_annotator.annotation_versions o ON o.id = p.annotation_version_id
            JOIN argument_annotator.tasks ot ON ot.id = o.task_id
            JOIN documents d ON d.id = ot.id
           WHERE ot.is_created = 1 AND ot.source_text IS NOT NULL AND ot.source_text <> ''
             AND p.start_index IS NOT NULL AND p.end_index IS NOT NULL
             AND p.start_index >= 0 AND p.end_index > p.start_index
             AND p.end_index <= d.text_length_utf16),
         (SELECT COUNT(*) FROM propositions)
  UNION ALL
  SELECT '19 propositions 未入库归档数（旧索引非法，DB-Q4 #6 不松约束）', 0,
         (SELECT COUNT(*) FROM argument_annotator.propositions p
            JOIN argument_annotator.annotation_versions o ON o.id = p.annotation_version_id
            JOIN argument_annotator.tasks ot ON ot.id = o.task_id
            JOIN documents d ON d.id = ot.id
           WHERE ot.is_created = 1 AND ot.source_text IS NOT NULL AND ot.source_text <> ''
             AND NOT (p.start_index IS NOT NULL AND p.end_index IS NOT NULL
                      AND p.start_index >= 0 AND p.end_index > p.start_index
                      AND p.end_index <= d.text_length_utf16))
  UNION ALL
  SELECT '20 命题抽样哈希一致（旧 p1/新 p1 文本 SHA2）', 1,
         IF((SELECT SHA2(p.text, 256) FROM argument_annotator.propositions p WHERE p.id = 2001)
            = (SELECT SHA2(text, 256) FROM propositions WHERE id = 2001), 1, 0)
  UNION ALL
  SELECT '21 unique_propositions = 旧 final 版本命题 + 有关系的非 final 版本命题',
         (SELECT COUNT(*) FROM argument_annotator.propositions p
            JOIN argument_annotator.annotation_versions o ON o.id = p.annotation_version_id
            JOIN argument_annotator.tasks ot ON ot.id = o.task_id
            JOIN documents d ON d.id = ot.id
           WHERE ot.is_created = 1 AND ot.source_text IS NOT NULL AND ot.source_text <> ''
             AND p.start_index IS NOT NULL AND p.end_index IS NOT NULL
             AND p.start_index >= 0 AND p.end_index > p.start_index
             AND p.end_index <= d.text_length_utf16
             AND (o.id = COALESCE(ot.final_annotation_version_id,
                                  (SELECT a.final_annotation_version_id FROM argument_annotator.adjudications a
                                    WHERE a.task_id = ot.id AND a.final_annotation_version_id IS NOT NULL
                                    ORDER BY a.id LIMIT 1))
                  OR EXISTS (SELECT 1 FROM argument_annotator.relations r WHERE r.annotation_version_id = o.id))),
         (SELECT COUNT(*) FROM unique_propositions)

  -- ---------- 旧 final → 唯一集/快照 ----------
  UNION ALL
  SELECT '22 旧 final 数 = FORM 唯一命题集数',
         (SELECT COUNT(*) FROM argument_annotator.tasks o WHERE o.is_created = 1 AND o.source_text IS NOT NULL AND o.source_text <> ''
            AND COALESCE(o.final_annotation_version_id,
                         (SELECT a.final_annotation_version_id FROM argument_annotator.adjudications a
                           WHERE a.task_id = o.id AND a.final_annotation_version_id IS NOT NULL ORDER BY a.id LIMIT 1)) IS NOT NULL),
         (SELECT COUNT(*) FROM unique_proposition_sets WHERE status = 'FORMED')
  UNION ALL
  SELECT '23 FORM 唯一命题集 = FORM 唯一关系集',
         (SELECT COUNT(*) FROM unique_proposition_sets WHERE status = 'FORMED'),
         (SELECT COUNT(*) FROM unique_relation_sets WHERE status = 'FORMED')
  UNION ALL
  SELECT '24 旧 final 数 = export_snapshots（且 snapshot_json->>$.legacy=true）',
         (SELECT COUNT(*) FROM argument_annotator.tasks o WHERE o.is_created = 1 AND o.source_text IS NOT NULL AND o.source_text <> ''
            AND COALESCE(o.final_annotation_version_id,
                         (SELECT a.final_annotation_version_id FROM argument_annotator.adjudications a
                           WHERE a.task_id = o.id AND a.final_annotation_version_id IS NOT NULL ORDER BY a.id LIMIT 1)) IS NOT NULL),
         (SELECT COUNT(*) FROM export_snapshots WHERE JSON_UNQUOTE(JSON_EXTRACT(snapshot_json, '$.legacy')) = 'true')
  UNION ALL
  SELECT '25 SUPERSEDED 基线集数 = 非 final 且有关系的旧版本数（Q-DB-04）',
         (SELECT COUNT(*) FROM argument_annotator.annotation_versions o
            JOIN argument_annotator.tasks ot ON ot.id = o.task_id
            JOIN task_documents td ON td.id = o.task_id
           WHERE EXISTS (SELECT 1 FROM argument_annotator.relations r WHERE r.annotation_version_id = o.id)
             AND NOT (o.id <=> COALESCE(ot.final_annotation_version_id,
                         (SELECT a.final_annotation_version_id FROM argument_annotator.adjudications a
                           WHERE a.task_id = ot.id AND a.final_annotation_version_id IS NOT NULL ORDER BY a.id LIMIT 1)))),
         (SELECT COUNT(*) FROM unique_proposition_sets WHERE status = 'SUPERSEDED')
  UNION ALL
  SELECT '26 FORM 唯一命题集不参与 SUPERSEDED 断言（每文书 FORM ≤1，违例应为 0）', 0,
         (SELECT COUNT(*) FROM (SELECT task_document_id FROM unique_proposition_sets WHERE status = 'FORMED'
                                 GROUP BY task_document_id HAVING COUNT(*) > 1) x)

  -- ---------- 关系 ----------
  UNION ALL
  SELECT '27 relations：新 relations 行数 + relations_legacy = 旧 relations（已迁任务）',
         (SELECT COUNT(*) FROM argument_annotator.relations r
            JOIN argument_annotator.annotation_versions o ON o.id = r.annotation_version_id
            JOIN task_documents td ON td.id = o.task_id),
         (SELECT COUNT(*) FROM relations) + (SELECT COUNT(*) FROM relations_legacy)
  UNION ALL
  SELECT '28 relations 状态分布之和 = 新 relations 行数', (SELECT COUNT(*) FROM relations),
         (SELECT COUNT(*) FROM relations WHERE status IN ('ACTIVE', 'PENDING_RELABEL', 'PENDING_TIE', 'REJECTED'))
  UNION ALL
  SELECT '29 ACTIVE 关系数 = 有端点的关系数',
         (SELECT COUNT(*) FROM relations WHERE status = 'ACTIVE'),
         (SELECT COUNT(DISTINCT relation_id) FROM relation_endpoints)
  UNION ALL
  SELECT '30 端点命题必须属对应基线唯一命题集（违例应为 0）', 0,
         (SELECT COUNT(*) FROM relation_endpoints re
            LEFT JOIN unique_propositions up
              ON up.id = re.proposition_id AND up.unique_proposition_set_id = re.unique_proposition_set_id
           WHERE re.proposition_id IS NOT NULL AND up.id IS NULL)
  UNION ALL
  SELECT '31 无法解析的旧关系归档数（relations_legacy，不丢行）', 0,
         (SELECT COUNT(*) FROM relations_legacy)
  UNION ALL
  SELECT '32 RELATION 阶段个人版本数 = 旧有关系的版本数（id=100000+旧 id）',
         (SELECT COUNT(*) FROM argument_annotator.annotation_versions o
            JOIN task_documents td ON td.id = o.task_id
           WHERE EXISTS (SELECT 1 FROM argument_annotator.relations r WHERE r.annotation_version_id = o.id)),
         (SELECT COUNT(*) FROM annotation_versions WHERE stage = 'RELATION')

  -- ---------- 裁定 ----------
  UNION ALL
  SELECT '33 adjudications：新 legacy 拆分行数/2 + adjudications_legacy = 旧裁定（已迁任务）',
         (SELECT COUNT(*) FROM argument_annotator.adjudications a JOIN task_documents td ON td.id = a.task_id),
         (SELECT COUNT(*) FROM adjudications WHERE legacy_decisions_json IS NOT NULL) DIV 2
           + (SELECT COUNT(*) FROM adjudications_legacy)
  UNION ALL
  SELECT '34 每个有效旧裁定拆 2 行（PROPOSITION + RELATION，均 SUBMITTED）',
         (SELECT COUNT(*) FROM adjudications WHERE legacy_decisions_json IS NOT NULL) DIV 2 * 2,
         (SELECT COUNT(*) FROM adjudications
           WHERE legacy_decisions_json IS NOT NULL AND status = 'SUBMITTED'
             AND stage IN ('PROPOSITION', 'RELATION'))
  UNION ALL
  SELECT '35 旧数据不伪造 adjudication_items（应为 0）', 0,
         (SELECT COUNT(*) FROM adjudication_items)

  -- ---------- 导出 / 审计 / 旧表副本 ----------
  UNION ALL
  SELECT '36 exports：旧导出 = 新 exports（按旧 id 对齐）',
         (SELECT COUNT(*) FROM argument_annotator.exports e JOIN tasks t ON t.id = e.task_id),
         (SELECT COUNT(*) FROM exports WHERE id IN (SELECT id FROM argument_annotator.exports))
  UNION ALL
  SELECT '37 exports 任务级形（manifest_json.legacy=true 且 td/snapshot 为空）', (SELECT COUNT(*) FROM exports),
         (SELECT COUNT(*) FROM exports
           WHERE task_document_id IS NULL AND snapshot_id IS NULL AND manifest_json IS NOT NULL
             AND JSON_UNQUOTE(JSON_EXTRACT(manifest_json, '$.legacy')) = 'true')
  UNION ALL
  SELECT '38 audit_logs：新 audit_logs + audit_logs_legacy = 旧 audit_logs',
         (SELECT COUNT(*) FROM argument_annotator.audit_logs),
         (SELECT COUNT(*) FROM audit_logs WHERE id IN (SELECT id FROM argument_annotator.audit_logs))
           + (SELECT COUNT(*) FROM audit_logs_legacy)
  UNION ALL
  SELECT '39 未迁入新表的旧审计行 = audit_logs_legacy（action 未匹配，不丢行）',
         (SELECT COUNT(*) FROM argument_annotator.audit_logs o
           WHERE NOT EXISTS (SELECT 1 FROM audit_logs t WHERE t.id = o.id)),
         (SELECT COUNT(*) FROM audit_logs_legacy)
  UNION ALL
  SELECT '40 labels_legacy = 旧 labels 行数',
         (SELECT COUNT(*) FROM argument_annotator.labels),
         (SELECT COUNT(*) FROM labels_legacy)
  UNION ALL
  SELECT '41 teaching_practices_legacy = 旧 teaching_practices 行数',
         (SELECT COUNT(*) FROM argument_annotator.teaching_practices),
         (SELECT COUNT(*) FROM teaching_practices_legacy)

  -- ---------- ⑬ 悬空指针 / 结构自检（应为 0）----------
  UNION ALL
  SELECT '42 ADJUDICATED/EXPORTED 缺 active 指针（应为 0）', 0,
         (SELECT COUNT(*) FROM task_documents
           WHERE doc_state IN ('ADJUDICATED', 'EXPORTED')
             AND (active_unique_prop_set_id IS NULL OR active_unique_rel_set_id IS NULL))
  UNION ALL
  SELECT '43 active 指针未指向 FORM 集（应为 0）', 0,
         (SELECT COUNT(*) FROM task_documents td
            LEFT JOIN unique_proposition_sets ups ON ups.id = td.active_unique_prop_set_id AND ups.status = 'FORMED'
            LEFT JOIN unique_relation_sets urs ON urs.id = td.active_unique_rel_set_id AND urs.status = 'FORMED'
           WHERE td.doc_state IN ('ADJUDICATED', 'EXPORTED')
             AND (ups.id IS NULL OR urs.id IS NULL))
  UNION ALL
  SELECT '44 ADJUDICATED/EXPORTED 缺 legacy 快照（应为 0）', 0,
         (SELECT COUNT(*) FROM task_documents td
           WHERE td.doc_state IN ('ADJUDICATED', 'EXPORTED')
             AND NOT EXISTS (SELECT 1 FROM export_snapshots s WHERE s.task_document_id = td.id))
  UNION ALL
  SELECT '45 unique_proposition_revisions 的 from/to 集一致（违例应为 0）', 0,
         (SELECT COUNT(*) FROM unique_proposition_revisions r
            LEFT JOIN unique_proposition_sets f ON f.id = r.from_prop_set_id
            LEFT JOIN unique_proposition_sets t2 ON t2.id = r.to_prop_set_id
           WHERE f.id IS NULL OR t2.id IS NULL OR f.task_document_id <> t2.task_document_id)
  UNION ALL
  SELECT '46 悬空逻辑指针总数（active 指向不存在的集，应为 0）', 0,
         (SELECT COUNT(*) FROM task_documents td
           WHERE (td.active_unique_prop_set_id IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM unique_proposition_sets s WHERE s.id = td.active_unique_prop_set_id))
              OR (td.active_unique_rel_set_id IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM unique_relation_sets s WHERE s.id = td.active_unique_rel_set_id)))
) t;
