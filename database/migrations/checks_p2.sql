-- ============================================================
-- P2 状态投影一致性对账（checks_p2.sql；db-migration owner；只读，纯 SELECT）
-- 用法（仓库根执行；当前库为目标库或 _test 夹具库，旧库 argument_annotator 仅经 information_schema 只读探测）：
--   mysql ... --default-character-set=utf8mb4 argument_annotator_v2  < database/migrations/checks_p2.sql
--   mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/migrations/checks_p2.sql
-- 输出列：code / item / violations / status
--   status = OK（violations=0）| VIOLATION（>0 且属必为 0 的验收项）| NOTE（提示项，不计入验收）
-- 预期结果：
--   · 目标库 argument_annotator_v2（迁移后）：A/B/C 全 0，D01=0、D02=0 → 全部 OK
--   · 测试库 + 基线 A / A′ / B（schema_v2 + 种子 + 00_seed_base + 基线）：A/B/C 全 0；D02=5 为 NOTE（测试库未迁移，正常）
--   · 测试库 + 基线 C（c_base.sql，故意脏数据「无 FORM 集」）：A/B 全 0；C 类预期非 0（C01=1、C03=2、C06=1，合计 4）；D02=5 为 NOTE
-- 口径依据（设计文档表 5-1 / 表 5-2，D:298-320；backend P2 规范 §2.2）：
--   1) 任务 9 态是文书 11 态的同事务投影缓存：「按阶段序取未终止文书中最落后阶段」→ 取各文书投影桶的最小阶段；
--      全部 TERMINATED→TERMINATED；全部 ADJUDICATED→ADJUDICATED；全部 EXPORTED→EXPORTED；
--      DRAFT 仅 E01 前存在（见 E01 提示项：backend P2 POST /tasks 的 documentIds 可在 DRAFT 建 PENDING_ANNOTATION 配置行）。
--   2) 文书态→任务态唯一映射（表 5-1）：
--      PENDING_ANNOTATION→PENDING_ANNOTATION；PROPOSITION_ANNOTATING→ANNOTATING；
--      PENDING_PROPOSITION_ADJUDICATION / PROPOSITION_ADJUDICATING / PROP_ADJ_SUSPENDED→PENDING_PROPOSITION_ADJUDICATION；
--      RELATION_ANNOTATING→RELATION_ANNOTATING；
--      PENDING_RELATION_ADJUDICATION / RELATION_ADJUDICATING→PENDING_RELATION_ADJUDICATION；
--      ADJUDICATED→ADJUDICATED；EXPORTED→EXPORTED；TERMINATED→TERMINATED。
--   3) 15 个冻结 DocEvent 的覆盖对应（表 5-2；事件本身由 backend P2 WorkflowPort.apply 落地，须联合验证，见文件末「未验证/待联合验证」）：
--      E01 TASK_SUBMITTED            DRAFT→PENDING_ANNOTATION              A02/A03 + C04（+ E01 提示）
--      E02 PROPOSITION_DRAFT_SAVED   PENDING_ANNOTATION→PROPOSITION_ANNOTATING  A01（投影 ANNOTATING）
--      E03 PROPOSITION_FINALIZED     *_ANNOTATING→待命题裁定               A01 + C02
--      E04 PROPOSITION_ADJUDICATION_OPENED  待命题裁定→PROPOSITION_ADJUDICATING  A01 + C02 + C06
--      E05 PROPOSITION_FINALIZE_REOPENED    PROPOSITION_ADJUDICATING→PROP_ADJ_SUSPENDED  A01 + C07
--      E06 PROPOSITION_FINALIZE_RELOCKED    PROP_ADJ_SUSPENDED→待命题裁定  A01 + C02
--      E07 PROPOSITION_ADJUDICATION_SUBMITTED  PROPOSITION_ADJUDICATING→RELATION_ANNOTATING  A01 + C01
--      E08 PROPOSITION_SET_REVISED          RELATION_ADJUDICATING 内切 active 指针  A01 + B04/B09–B12 + C01
--      E09 RELATION_ANNOTATION_STARTED      RELATION_ANNOTATING 不变     A01 + C01
--      E10 RELATION_VERSION_SUBMITTED       RELATION_ANNOTATING→待关系裁定  A01 + C03 + C08
--      E11 RELATION_ADJUDICATION_OPENED     待关系裁定→RELATION_ADJUDICATING  A01 + C06 + C08
--      E12 RELATION_ADJUDICATION_SUBMITTED  RELATION_ADJUDICATING→ADJUDICATED  A01 + B01–B06 + C05
--      E13 TASK_EXPORTED                    ADJUDICATED→EXPORTED（逐文书）  A01 + B01–B06
--      E14 TASK_TERMINATED                  PENDING_ANNOTATION→TERMINATED   A01 + A04 + A05
--      E15 RELATION_DRAFT_SAVED             RELATION_ANNOTATING 不变     A01 + C01
--   4) 设计文档内部矛盾登记（未自行改契约，交 lead 裁决）：
--      表 5-1 同句既写「按阶段序取未终止文书中最落后阶段」，例却写「两份文书分别为 PROPOSITION_ANNOTATING 与 PENDING_ANNOTATION
--      → 任务投影 ANNOTATING」（按最落后应得 PENDING_ANNOTATION）。本脚本按「最落后（min）」实现，依据：
--      backend P2 规范「多文书取最落后阶段」（docs/specs/backend-modules.md:237/278）与 c_base/TC-UC14-13
--      （ADJUDICATED + RELATION_ADJUDICATING → 任务 PENDING_RELATION_ADJUDICATION，min 成立、max 不成立）。
--   5) 只读：不建视图/触发器/存储过程、不改任何数据、不引用 *_legacy 实体表（仅经 information_schema 探测存在性）。
--   6) 悬空 active 指针（G9 无 FK）由本脚本 B09–B12 与 verify_migration.sql 第 42–46 项共同覆盖。
--   7) 未验证/待联合验证：15 DocEvent 的守卫与非法迁移 409、WorkflowPort.apply 同事务投影写入、旧 audit_logs 读写改造、
--      以及 P2 切库窗口（DB_NAME=argument_annotator_v2 与 backend 路由切换同批）；本脚本只做库内一致性判定。
-- ============================================================

WITH checks AS (
  -- ==========================================================
  -- A. 状态投影（doc_state 11 态 → tasks.status 9 态；必为 0）
  -- ==========================================================
  SELECT 'A01' AS code,
         '投影不一致：非 DRAFT 任务 tasks.status ≠ 按表 5-1 投影（含全 ADJUDICATED/EXPORTED/TERMINATED 任务）' AS item,
         (SELECT COUNT(*) FROM (
            SELECT t.id AS task_id, t.status AS actual,
                   CASE
                     WHEN agg.n_term = agg.n_td THEN 'TERMINATED'
                     WHEN agg.n_term > 0 THEN NULL
                     ELSE CASE agg.min_rank
                            WHEN 1 THEN 'PENDING_ANNOTATION'
                            WHEN 2 THEN 'ANNOTATING'
                            WHEN 3 THEN 'PENDING_PROPOSITION_ADJUDICATION'
                            WHEN 4 THEN 'RELATION_ANNOTATING'
                            WHEN 5 THEN 'PENDING_RELATION_ADJUDICATION'
                            WHEN 6 THEN 'ADJUDICATED'
                            WHEN 7 THEN 'EXPORTED'
                          END
                   END AS expected
            FROM tasks t
            JOIN (
              SELECT td.task_id,
                     COUNT(*) AS n_td,
                     SUM(td.doc_state = 'TERMINATED') AS n_term,
                     MIN(CASE td.doc_state
                           WHEN 'PENDING_ANNOTATION' THEN 1
                           WHEN 'PROPOSITION_ANNOTATING' THEN 2
                           WHEN 'PENDING_PROPOSITION_ADJUDICATION' THEN 3
                           WHEN 'PROPOSITION_ADJUDICATING' THEN 3
                           WHEN 'PROP_ADJ_SUSPENDED' THEN 3
                           WHEN 'RELATION_ANNOTATING' THEN 4
                           WHEN 'PENDING_RELATION_ADJUDICATION' THEN 5
                           WHEN 'RELATION_ADJUDICATING' THEN 5
                           WHEN 'ADJUDICATED' THEN 6
                           WHEN 'EXPORTED' THEN 7
                         END) AS min_rank
              FROM task_documents td
              GROUP BY td.task_id
            ) agg ON agg.task_id = t.id
            WHERE t.status <> 'DRAFT'
          ) p
          WHERE p.expected IS NOT NULL AND p.actual <> p.expected) AS violations

  UNION ALL
  SELECT 'A02',
         'DRAFT 任务存在 doc_state <> PENDING_ANNOTATION 的文书（DRAFT 期只允许未提交的 PENDING_ANNOTATION 配置行）',
         (SELECT COUNT(*) FROM tasks t
            JOIN task_documents td ON td.task_id = t.id
           WHERE t.status = 'DRAFT' AND td.doc_state <> 'PENDING_ANNOTATION') AS violations

  UNION ALL
  SELECT 'A03',
         '无 task_documents 行的任务 status ∉ {DRAFT, TERMINATED}（E01 后必有文书；E14 空任务终止合法）',
         (SELECT COUNT(*) FROM tasks t
           WHERE t.status NOT IN ('DRAFT', 'TERMINATED')
             AND NOT EXISTS (SELECT 1 FROM task_documents td WHERE td.task_id = t.id)) AS violations

  UNION ALL
  SELECT 'A04',
         '同一任务混合 TERMINATED 与非 TERMINATED 文书（15 DocEvent 不可达）',
         (SELECT COUNT(*) FROM (
            SELECT td.task_id
              FROM task_documents td
             GROUP BY td.task_id
            HAVING SUM(td.doc_state = 'TERMINATED') BETWEEN 1 AND COUNT(*) - 1
          ) x) AS violations

  UNION ALL
  SELECT 'A05',
         'tasks.status = TERMINATED 但存在非 TERMINATED 文书',
         (SELECT COUNT(*) FROM tasks t
           WHERE t.status = 'TERMINATED'
             AND EXISTS (SELECT 1 FROM task_documents td
                          WHERE td.task_id = t.id AND td.doc_state <> 'TERMINATED')) AS violations

  -- ==========================================================
  -- B. 活动指针 / 快照 / 结构（ADJUDICATED、EXPORTED 必有活动关系集与快照；必为 0）
  -- ==========================================================
  UNION ALL
  SELECT 'B01',
         'ADJUDICATED/EXPORTED 缺 active 指针（active_unique_prop_set_id 或 active_unique_rel_set_id 为 NULL）',
         (SELECT COUNT(*) FROM task_documents td
           WHERE td.doc_state IN ('ADJUDICATED', 'EXPORTED')
             AND (td.active_unique_prop_set_id IS NULL OR td.active_unique_rel_set_id IS NULL)) AS violations

  UNION ALL
  SELECT 'B02',
         'ADJUDICATED/EXPORTED 的 active_unique_prop_set_id 未指向本文书 FORM 唯一命题集',
         (SELECT COUNT(*) FROM task_documents td
            LEFT JOIN unique_proposition_sets ups
              ON ups.id = td.active_unique_prop_set_id
             AND ups.task_document_id = td.id
             AND ups.status = 'FORMED'
           WHERE td.doc_state IN ('ADJUDICATED', 'EXPORTED')
             AND ups.id IS NULL) AS violations

  UNION ALL
  SELECT 'B03',
         'ADJUDICATED/EXPORTED 的 active_unique_rel_set_id 未指向本文书 FORM 唯一关系集',
         (SELECT COUNT(*) FROM task_documents td
            LEFT JOIN unique_relation_sets urs
              ON urs.id = td.active_unique_rel_set_id
             AND urs.task_document_id = td.id
             AND urs.status = 'FORMED'
           WHERE td.doc_state IN ('ADJUDICATED', 'EXPORTED')
             AND urs.id IS NULL) AS violations

  UNION ALL
  SELECT 'B04',
         'ADJUDICATED/EXPORTED 活动关系集不基于活动命题集（urs.unique_proposition_set_id 与 active_unique_prop_set_id 不一致）',
         (SELECT COUNT(*) FROM task_documents td
            JOIN unique_relation_sets urs ON urs.id = td.active_unique_rel_set_id
           WHERE td.doc_state IN ('ADJUDICATED', 'EXPORTED')
             AND td.active_unique_prop_set_id IS NOT NULL
             AND urs.unique_proposition_set_id <> td.active_unique_prop_set_id) AS violations

  UNION ALL
  SELECT 'B05',
         'ADJUDICATED/EXPORTED 缺 export_snapshots（本文书 0 行快照）',
         (SELECT COUNT(*) FROM task_documents td
           WHERE td.doc_state IN ('ADJUDICATED', 'EXPORTED')
             AND NOT EXISTS (SELECT 1 FROM export_snapshots s WHERE s.task_document_id = td.id)) AS violations

  UNION ALL
  SELECT 'B06',
         'ADJUDICATED/EXPORTED 快照与文书/活动指针不对齐（task_id 或 ups/urs 与活动指针不一致）',
         (SELECT COUNT(*) FROM task_documents td
           WHERE td.doc_state IN ('ADJUDICATED', 'EXPORTED')
             AND EXISTS (SELECT 1 FROM export_snapshots s
                          WHERE s.task_document_id = td.id
                            AND (s.task_id <> td.task_id
                                 OR s.unique_proposition_set_id <> td.active_unique_prop_set_id
                                 OR s.unique_relation_set_id <> td.active_unique_rel_set_id))) AS violations

  UNION ALL
  SELECT 'B07',
         '每文书 FORM 唯一命题集 > 1（复验 uk_ups_formed 兜底）',
         (SELECT COUNT(*) FROM (
            SELECT task_document_id FROM unique_proposition_sets
             WHERE status = 'FORMED'
             GROUP BY task_document_id HAVING COUNT(*) > 1
          ) x) AS violations

  UNION ALL
  SELECT 'B08',
         '每文书 FORM 唯一关系集 > 1（复验 uk_urs_formed 兜底）',
         (SELECT COUNT(*) FROM (
            SELECT task_document_id FROM unique_relation_sets
             WHERE status = 'FORMED'
             GROUP BY task_document_id HAVING COUNT(*) > 1
          ) x) AS violations

  UNION ALL
  SELECT 'B09',
         '悬空 active_unique_prop_set_id（非空但 unique_proposition_sets 无此行）',
         (SELECT COUNT(*) FROM task_documents td
           WHERE td.active_unique_prop_set_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM unique_proposition_sets s WHERE s.id = td.active_unique_prop_set_id)) AS violations

  UNION ALL
  SELECT 'B10',
         '悬空 active_unique_rel_set_id（非空但 unique_relation_sets 无此行）',
         (SELECT COUNT(*) FROM task_documents td
           WHERE td.active_unique_rel_set_id IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM unique_relation_sets s WHERE s.id = td.active_unique_rel_set_id)) AS violations

  UNION ALL
  SELECT 'B11',
         'active 指针指向非 FORM 集（SUPERSEDED，旧修订集只读）',
         (SELECT (SELECT COUNT(*) FROM task_documents td
                    JOIN unique_proposition_sets s ON s.id = td.active_unique_prop_set_id
                   WHERE s.status <> 'FORMED')
               + (SELECT COUNT(*) FROM task_documents td
                    JOIN unique_relation_sets s ON s.id = td.active_unique_rel_set_id
                   WHERE s.status <> 'FORMED')) AS violations

  UNION ALL
  SELECT 'B12',
         'active 指针跨文书（指向其他 task_document 的集）',
         (SELECT (SELECT COUNT(*) FROM task_documents td
                    JOIN unique_proposition_sets s ON s.id = td.active_unique_prop_set_id
                   WHERE s.task_document_id <> td.id)
               + (SELECT COUNT(*) FROM task_documents td
                    JOIN unique_relation_sets s ON s.id = td.active_unique_rel_set_id
                   WHERE s.task_document_id <> td.id)) AS violations

  UNION ALL
  SELECT 'B13',
         'unique_proposition_revisions 的 from/to 集不存在或跨文书',
         (SELECT COUNT(*) FROM unique_proposition_revisions r
            LEFT JOIN unique_proposition_sets f ON f.id = r.from_prop_set_id
            LEFT JOIN unique_proposition_sets t2 ON t2.id = r.to_prop_set_id
           WHERE f.id IS NULL OR t2.id IS NULL OR f.task_document_id <> t2.task_document_id) AS violations

  UNION ALL
  SELECT 'B14',
         'relation_endpoints.proposition_id 不在对应基线 unique_propositions（端点域越界）',
         (SELECT COUNT(*) FROM relation_endpoints re
            LEFT JOIN unique_propositions up
              ON up.id = re.proposition_id
             AND up.unique_proposition_set_id = re.unique_proposition_set_id
           WHERE re.proposition_id IS NOT NULL AND up.id IS NULL) AS violations

  -- ==========================================================
  -- C. 15 DocEvent 派生守卫（由表 5-2 迁移后态反推；合规数据与目标库应 0；c_base 脏夹具按设计非 0）
  --    待 backend P2 状态机落地后联合验证；若实现口径与下表不一致以「设计表 5-2 + 冻结的 backend 规范」为准并回写本文件
  -- ==========================================================
  UNION ALL
  SELECT 'C01',
         '阶段 ≥ RELATION_ANNOTATING 的文书缺 active_unique_prop_set_id（E07 提交时应回填活动唯一命题集）',
         (SELECT COUNT(*) FROM task_documents td
           WHERE td.doc_state IN ('RELATION_ANNOTATING', 'PENDING_RELATION_ADJUDICATION',
                                  'RELATION_ADJUDICATING', 'ADJUDICATED', 'EXPORTED')
             AND td.active_unique_prop_set_id IS NULL) AS violations

  UNION ALL
  SELECT 'C02',
         'PENDING_PROPOSITION_ADJUDICATION/PROPOSITION_ADJUDICATING：ANNOTATOR 成员缺本轮最新 FROZEN 命题版（E03/E06 守卫）',
         (SELECT COUNT(*) FROM task_documents td
            JOIN task_document_members m
              ON m.task_document_id = td.id AND m.member_role = 'ANNOTATOR'
           WHERE td.doc_state IN ('PENDING_PROPOSITION_ADJUDICATION', 'PROPOSITION_ADJUDICATING')
             AND NOT EXISTS (
               SELECT 1 FROM annotation_versions av
                WHERE av.task_document_id = td.id
                  AND av.annotator_id = m.user_id
                  AND av.stage = 'PROPOSITION'
                  AND av.round_no = td.current_round
                  AND av.status = 'FROZEN'
                  AND av.version_no = (SELECT MAX(av2.version_no)
                                         FROM annotation_versions av2
                                        WHERE av2.task_document_id = td.id
                                          AND av2.annotator_id = m.user_id
                                          AND av2.stage = 'PROPOSITION'
                                          AND av2.round_no = td.current_round)
             )) AS violations

  UNION ALL
  SELECT 'C03',
         'PENDING_RELATION_ADJUDICATION/RELATION_ADJUDICATING/ADJUDICATED/EXPORTED：ANNOTATOR 成员缺本轮最新 SUBMITTED 关系版（E10 守卫）',
         (SELECT COUNT(*) FROM task_documents td
            JOIN task_document_members m
              ON m.task_document_id = td.id AND m.member_role = 'ANNOTATOR'
           WHERE td.doc_state IN ('PENDING_RELATION_ADJUDICATION', 'RELATION_ADJUDICATING',
                                  'ADJUDICATED', 'EXPORTED')
             AND NOT EXISTS (
               SELECT 1 FROM annotation_versions av
                WHERE av.task_document_id = td.id
                  AND av.annotator_id = m.user_id
                  AND av.stage = 'RELATION'
                  AND av.round_no = td.current_round
                  AND av.status = 'SUBMITTED'
                  AND av.version_no = (SELECT MAX(av2.version_no)
                                         FROM annotation_versions av2
                                        WHERE av2.task_document_id = td.id
                                          AND av2.annotator_id = m.user_id
                                          AND av2.stage = 'RELATION'
                                          AND av2.round_no = td.current_round)
             )) AS violations

  UNION ALL
  SELECT 'C04',
         'PENDING_ANNOTATION 文书：ANNOTATOR 成员 < 1 或 ADJUDICATOR 成员 ≠ 1（E01 守卫）',
         (SELECT COUNT(*) FROM task_documents td
           WHERE td.doc_state = 'PENDING_ANNOTATION'
             AND ((SELECT COUNT(*) FROM task_document_members m
                    WHERE m.task_document_id = td.id AND m.member_role = 'ANNOTATOR') < 1
               OR (SELECT COUNT(*) FROM task_document_members m
                    WHERE m.task_document_id = td.id AND m.member_role = 'ADJUDICATOR') <> 1)) AS violations

  UNION ALL
  SELECT 'C05',
         'ADJUDICATED/EXPORTED：缺本轮 RELATION 阶段 SUBMITTED 裁定行，或裁定行 ups/urs 与活动指针不一致（E12）',
         (SELECT COUNT(*) FROM task_documents td
           WHERE td.doc_state IN ('ADJUDICATED', 'EXPORTED')
             AND NOT EXISTS (
               SELECT 1 FROM adjudications a
                WHERE a.task_document_id = td.id
                  AND a.stage = 'RELATION'
                  AND a.round_no = td.current_round
                  AND a.status = 'SUBMITTED'
                  AND a.unique_proposition_set_id = td.active_unique_prop_set_id
                  AND a.unique_relation_set_id = td.active_unique_rel_set_id
             )) AS violations

  UNION ALL
  SELECT 'C06',
         'RELATION_ADJUDICATING / PROPOSITION_ADJUDICATING：缺对应 stage 本轮 DRAFT 裁定行（E11 / E04 首存草稿触发）',
         (SELECT COUNT(*) FROM task_documents td
           WHERE (td.doc_state = 'RELATION_ADJUDICATING'
                  AND NOT EXISTS (SELECT 1 FROM adjudications a
                                   WHERE a.task_document_id = td.id AND a.stage = 'RELATION'
                                     AND a.round_no = td.current_round AND a.status = 'DRAFT'))
              OR (td.doc_state = 'PROPOSITION_ADJUDICATING'
                  AND NOT EXISTS (SELECT 1 FROM adjudications a
                                   WHERE a.task_document_id = td.id AND a.stage = 'PROPOSITION'
                                     AND a.round_no = td.current_round AND a.status = 'DRAFT'))) AS violations

  UNION ALL
  SELECT 'C07',
         'PROP_ADJ_SUSPENDED：缺 PROPOSITION 阶段本轮 SUSPENDED 裁定行（E05 重开个人定版）',
         (SELECT COUNT(*) FROM task_documents td
           WHERE td.doc_state = 'PROP_ADJ_SUSPENDED'
             AND NOT EXISTS (SELECT 1 FROM adjudications a
                              WHERE a.task_document_id = td.id AND a.stage = 'PROPOSITION'
                                AND a.round_no = td.current_round AND a.status = 'SUSPENDED')) AS violations

  UNION ALL
  SELECT 'C08',
         'PENDING_RELATION_ADJUDICATION：已存在本轮 RELATION 裁定行（E11 未触发前不应有草稿或提交行）',
         (SELECT COUNT(*) FROM task_documents td
           WHERE td.doc_state = 'PENDING_RELATION_ADJUDICATION'
             AND EXISTS (SELECT 1 FROM adjudications a
                          WHERE a.task_document_id = td.id AND a.stage = 'RELATION'
                            AND a.round_no = td.current_round)) AS violations

  -- ==========================================================
  -- D. 旧 12 表只读归档与目标库 *_legacy 归档表（目标库验收；仅经 information_schema 探测，不引用实体表）
  -- ==========================================================
  UNION ALL
  SELECT 'D01',
         '旧库 argument_annotator 的 12 张只读归档表仍在（缺失数；users/tasks/task_assignees/task_adjudicators/labels/annotation_versions/propositions/relations/adjudications/exports/teaching_practices/audit_logs）',
         (SELECT 12 - COUNT(*) FROM information_schema.tables
           WHERE table_schema = 'argument_annotator'
             AND table_name IN ('users', 'tasks', 'task_assignees', 'task_adjudicators', 'labels',
                                'annotation_versions', 'propositions', 'relations', 'adjudications',
                                'exports', 'teaching_practices', 'audit_logs')) AS violations

  UNION ALL
  SELECT 'D02',
         '当前库 *_legacy 归档表 5 张存在（labels_legacy/teaching_practices_legacy/relations_legacy/adjudications_legacy/audit_logs_legacy；仅目标库验收，夹具测试库未迁移属正常）',
         (SELECT 5 - COUNT(*) FROM information_schema.tables
           WHERE table_schema = DATABASE()
             AND table_name IN ('labels_legacy', 'teaching_practices_legacy', 'relations_legacy',
                                'adjudications_legacy', 'audit_logs_legacy')) AS violations

  -- ==========================================================
  -- E. 口径提示（NOTE，不计入验收）
  -- ==========================================================
  UNION ALL
  SELECT 'E01',
         '提示：DRAFT 任务存在 task_documents 行（表 5-1 注「DRAFT…无 task_documents 行」；backend P2 POST /tasks documentIds 可建 PENDING_ANNOTATION 配置行，供 lead/backend 确认口径）',
         (SELECT COUNT(*) FROM tasks t
           WHERE t.status = 'DRAFT'
             AND EXISTS (SELECT 1 FROM task_documents td WHERE td.task_id = t.id)) AS violations
),
all_items AS (
  SELECT code, item, violations FROM checks
  UNION ALL
  SELECT 'S01',
         '汇总 A+B：状态投影 / 活动指针 / 快照 / 结构 违例合计（目标库与基线 A/A′/B 必为 0）',
         SUM(violations) FROM checks WHERE code LIKE 'A%' OR code LIKE 'B%'
  UNION ALL
  SELECT 'S02',
         '汇总 C：15 DocEvent 派生守卫违例合计（目标库与基线 A/A′/B 应为 0；c_base 脏夹具预期 4）',
         SUM(violations) FROM checks WHERE code LIKE 'C%'
  UNION ALL
  SELECT 'S03',
         '汇总 D01：旧库 12 张只读归档表缺失数（应 0）',
         SUM(violations) FROM checks WHERE code = 'D01'
  UNION ALL
  SELECT 'S04',
         '汇总 D02：当前库 *_legacy 归档表缺失数（目标库应 0；夹具测试库未迁移为 5，属正常 NOTE）',
         SUM(violations) FROM checks WHERE code = 'D02'
)
SELECT code, item, violations,
       CASE
         WHEN violations = 0 THEN 'OK'
         WHEN code LIKE 'E%' THEN 'NOTE'
         WHEN code IN ('D02', 'S04') AND DATABASE() <> 'argument_annotator_v2' THEN 'NOTE'
         ELSE 'VIOLATION'
       END AS status
FROM all_items;
