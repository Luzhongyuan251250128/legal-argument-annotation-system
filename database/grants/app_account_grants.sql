-- ============================================================
-- LAAS 应用账号授权脚本（db-migration owner）
-- 位置：database/grants/app_account_grants.sql
-- 依据：docs/specs/db-migration.md §4（P3 行、P4 行）、§7（P3 验收）；docs/plans/db-migration.md T12/T13；
--       docs/decisions/answers/db-migration.md（DB-Q3 #4）。
--
-- 作用（可重复执行）：
--   为应用账号 laas_app 建号并授权：'laas_app'@'localhost' 与 'laas_app'@'127.0.0.1' 两个 host 同时建；
--   仅授权目标库 argument_annotator_v2：
--     ① 附录 B 24 张常规表：SELECT, INSERT, UPDATE, DELETE
--     ② 附录 B 3 张只增表（audit_logs / export_snapshots / exports）：仅 SELECT, INSERT（收回 UPDATE, DELETE）
--     ③ P4 教学物理表 teaching_* 15 张常规表：SELECT, INSERT, UPDATE, DELETE（T13）
--   不授 schema 级通配（argument_annotator_v2.*）、不授任何 DDL/GRANT/FILE/SUPER 等全局权限、
--   不授旧库 argument_annotator 与其他库；不改 root / laas_dev 等已有账号。
--
-- 前置（表存在性，否则 GRANT 报 1146 Table doesn't exist）：
--   schema_v2.sql（27 表）→ [可选 schema_v2_optional_cache.sql（第 28 表）]
--     → teaching_schema.sql（P4 15 张 teaching_* 表）→ 本脚本（§1～§4）
--   若要在 P4 之外单独执行本脚本（尚无 teaching_* 表），请先执行 teaching_schema.sql
--   或临时注释 §4；§2/§3 的表集合始终以 schema_v2.sql 为准。
--
-- 口令占位：__APP_DB_PASSWORD__（真实口令不入库、不提交）。
--   - 脚本文件内必须保留该占位符；执行前在本地替换为真实口令（替换后的临时文件不入 git）。
--   - 首次建号用 CREATE USER IF NOT EXISTS 的占位口令；已有账号的口令轮换见文件末“口令轮换”块（默认注释）。
--
-- 需要的执行权限：具有 CREATE USER 与 GRANT OPTION 的管理员账号（本地为 root 或等价账号），
--   不是应用运行凭据；应用侧 laas_app 的凭据由 server/.env 提供（server/ 不归本角色维护）。
--
-- 权限模型说明（为什么必须逐表 GRANT）：
--   MySQL/MariaDB 没有“表级 deny”。若先 GRANT SELECT,INSERT,UPDATE,DELETE ON argument_annotator_v2.*
--   再 REVOKE UPDATE, DELETE ON argument_annotator_v2.audit_logs，REVOKE 只会移除“显式授予过的”权限，
--   对由 schema 级 GRANT 继承来的权限无效，audit_logs 仍可 UPDATE/DELETE（这是常见误写）。
--   因此本脚本① 不做 schema 级 GRANT，② 逐表 GRANT 精确权限，使 audit_logs/export_snapshots/exports
--   的 UPDATE/DELETE 实测返回 1142（ERROR 1142 (42000): UPDATE command denied to user ...）。
--
-- P4 教学表权限口径（T13）：spec §4 P4 行仅要求“教学表与生产结果表零外键交叉、教学数据不进生产表”，
--   未对 15 张 teaching_* 表设只增/只读表 → 全部按常规表 SELECT, INSERT, UPDATE, DELETE 授权
--   （含外部班级只读缓存 teaching_classes/teaching_class_members 与复评留痕 teaching_reviews：
--   其“只读/只增”属服务层规则，不靠 DB 权限收紧，以免阻断外部同步/复评写入）；
--   如需收紧见文末 §5.2 可选块。
--
-- 未纳入本脚本（默认不授，需要时由管理员显式追加，见文末注释块）：
--   - argument_annotator_v2.granularity_comparisons（可选缓存表，第 28 表；表不存在时 GRANT 会报 1146；见 §5.1）
--   - *_legacy 归档表（labels_legacy / teaching_practices_legacy / relations_legacy / adjudications_legacy /
--     audit_logs_legacy：迁移段在目标库创建，只读归档，应用只读经附录 B 表；默认零权限）
--   - idempotency_records 收紧为仅 SELECT, INSERT（BE-Q5 建议，见 spec §7 R-2，待 backend/lead 确认后追加）
--
-- 执行方式（仓库根，替换口令后再执行；替换后的文件不要提交）：
--   sed "s/__APP_DB_PASSWORD__/${APP_DB_PASSWORD}/g" database/grants/app_account_grants.sql \
--     | mysql -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u <admin_user> -p --default-character-set=utf8mb4
-- 验证方式见 database/README.md §11（应得：受限表 UPDATE/DELETE 报 1142、旧库无权限、其余表可读写）。
-- ============================================================

-- ------------------------------------------------------------
-- 0) 建号（两个 host；不改动任何既有账号）
-- ------------------------------------------------------------
CREATE USER IF NOT EXISTS 'laas_app'@'localhost' IDENTIFIED BY '__APP_DB_PASSWORD__';
CREATE USER IF NOT EXISTS 'laas_app'@'127.0.0.1' IDENTIFIED BY '__APP_DB_PASSWORD__';

-- ------------------------------------------------------------
-- 1) 清空该账号的既有授权（幂等；只影响 laas_app，不影响其他账号）
--    实现说明：MySQL 8.0 的 REVOKE ALL PRIVILEGES, GRANT OPTION FROM 对已存在账号有效，
--    用于清除历史残留（尤其防止有人曾用 schema 级 GRANT 造成受限表仍可 UPDATE/DELETE）。
--    若执行账号对 REVOKE ALL 报 1141/1396（账号原本无任何授权），可跳过本行后重跑（后续 GRANT 为幂等）。
-- ------------------------------------------------------------
REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'laas_app'@'localhost';
REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'laas_app'@'127.0.0.1';

-- ------------------------------------------------------------
-- 2) 24 张常规表：SELECT, INSERT, UPDATE, DELETE（逐表 GRANT）
--    表清单 = database/schema_v2.sql 的 27 张表 - 3 张只增表（见第 3 段）
-- ------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.users TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.documents TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.guideline_versions TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.tasks TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.task_documents TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.task_document_members TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.unique_proposition_sets TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.guideline_element_types TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.unique_propositions TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.annotation_versions TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.propositions TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.guideline_relation_types TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.relations TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.relation_endpoints TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.unique_relation_sets TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.unique_relations TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.unique_relation_endpoints TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.unique_proposition_revisions TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.adjudications TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.adjudication_items TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.proposition_mappings TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.diagram_layouts TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.expert_referrals TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.idempotency_records TO 'laas_app'@'localhost';

GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.users TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.documents TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.guideline_versions TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.tasks TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.task_documents TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.task_document_members TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.unique_proposition_sets TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.guideline_element_types TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.unique_propositions TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.annotation_versions TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.propositions TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.guideline_relation_types TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.relations TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.relation_endpoints TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.unique_relation_sets TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.unique_relations TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.unique_relation_endpoints TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.unique_proposition_revisions TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.adjudications TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.adjudication_items TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.proposition_mappings TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.diagram_layouts TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.expert_referrals TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.idempotency_records TO 'laas_app'@'127.0.0.1';

-- ------------------------------------------------------------
-- 3) 3 张只增表：仅 SELECT, INSERT（审计只增不改；快照与导出记录只增不改不删）
--    设计口径：audit_logs 只增不改（D:605-613）、export_snapshots 冻结后不改（R4）、exports 只增不改不删（A-07/BR-64）
--    实测：以 laas_app 执行 UPDATE/DELETE 应报 1142（ERROR 1142 (42000): ... command denied to user）
-- ------------------------------------------------------------
GRANT SELECT, INSERT ON argument_annotator_v2.audit_logs TO 'laas_app'@'localhost';
GRANT SELECT, INSERT ON argument_annotator_v2.export_snapshots TO 'laas_app'@'localhost';
GRANT SELECT, INSERT ON argument_annotator_v2.exports TO 'laas_app'@'localhost';

GRANT SELECT, INSERT ON argument_annotator_v2.audit_logs TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT ON argument_annotator_v2.export_snapshots TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT ON argument_annotator_v2.exports TO 'laas_app'@'127.0.0.1';

-- ------------------------------------------------------------
-- 4) P4 教学物理表 teaching_*（15 张常规表：SELECT, INSERT, UPDATE, DELETE；T13）
--    表清单 = database/teaching_schema.sql 的 15 张表（附录 B 28 表之外、与生产表零 FK 交叉）
--    口径：spec §4 P4 行未设只增/只读表 → 全部常规 CRUD；教学数据隔离由表结构（零跨表 FK）
--    与服务层 teacher/student + class_id 校验（RID-F6-01/09、D-12）保证，不靠 DB 权限隔离。
--    注意：表不存在时本段会报 ERROR 1146；先执行 database/teaching_schema.sql。
-- ------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_classes TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_class_members TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_knowledge_points TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_exercises TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_exercise_items TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_item_knowledge_points TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_publications TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_result_sets TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_propositions TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_relations TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_relation_endpoints TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_layouts TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_comparisons TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_diff_items TO 'laas_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_reviews TO 'laas_app'@'localhost';

GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_classes TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_class_members TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_knowledge_points TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_exercises TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_exercise_items TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_item_knowledge_points TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_publications TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_result_sets TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_propositions TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_relations TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_relation_endpoints TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_layouts TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_comparisons TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_diff_items TO 'laas_app'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_reviews TO 'laas_app'@'127.0.0.1';

-- ------------------------------------------------------------
-- 5) 可选追加块（默认注释；按需由管理员在执行本脚本后单独启用）
-- ------------------------------------------------------------
-- 5.1 第 28 张可选缓存表 granularity_comparisons（先执行 database/schema_v2_optional_cache.sql 建表，
--     表存在时才可 GRANT；否则 1146 Table doesn't exist）：
-- GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.granularity_comparisons TO 'laas_app'@'localhost';
-- GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.granularity_comparisons TO 'laas_app'@'127.0.0.1';
--
-- 5.2 P4 教学表可选收紧（默认不收紧；仅当 backend/lead 确认以下表无需应用账号写/改/删时启用）：
--     teaching_classes / teaching_class_members 仅 SELECT（外部平台只读缓存，RID-F6-02/D-14）；
--     teaching_reviews 仅 SELECT, INSERT（复评留痕只增）；先 REVOKE 再 GRANT 更窄权限：
-- REVOKE INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_classes FROM 'laas_app'@'localhost','laas_app'@'127.0.0.1';
-- REVOKE INSERT, UPDATE, DELETE ON argument_annotator_v2.teaching_class_members FROM 'laas_app'@'localhost','laas_app'@'127.0.0.1';
-- REVOKE UPDATE, DELETE ON argument_annotator_v2.teaching_reviews FROM 'laas_app'@'localhost','laas_app'@'127.0.0.1';
--
-- 5.3 R-2（BE-Q5 建议，spec §7 R-2，待 backend/lead 确认）：把 idempotency_records 收紧为只增：
--   先执行（无需先 REVOKE，直接以更窄权限重建授权即可；REVOKE 只会移除显式授予项，故需两步）：
-- REVOKE UPDATE, DELETE ON argument_annotator_v2.idempotency_records FROM 'laas_app'@'localhost';
-- REVOKE UPDATE, DELETE ON argument_annotator_v2.idempotency_records FROM 'laas_app'@'127.0.0.1';
--   （因本脚本本身是逐表 GRANT，收紧后 UPDATE/DELETE 实测亦为 1142）
--
-- 5.4 迁移期只读归档表（默认零权限）：若 backend 确认需要读 *_legacy（旧数据只读展示），由管理员单独追加：
-- GRANT SELECT ON argument_annotator_v2.labels_legacy TO 'laas_app'@'localhost';
-- GRANT SELECT ON argument_annotator_v2.teaching_practices_legacy TO 'laas_app'@'localhost';
-- GRANT SELECT ON argument_annotator_v2.relations_legacy TO 'laas_app'@'localhost';
-- GRANT SELECT ON argument_annotator_v2.adjudications_legacy TO 'laas_app'@'localhost';
-- GRANT SELECT ON argument_annotator_v2.audit_logs_legacy TO 'laas_app'@'localhost';
--
-- 5.5 口令轮换（占位符已替换为新口令时执行；首次建号不需要）：
-- ALTER USER 'laas_app'@'localhost' IDENTIFIED BY '__APP_DB_PASSWORD__';
-- ALTER USER 'laas_app'@'127.0.0.1' IDENTIFIED BY '__APP_DB_PASSWORD__';
--
-- 5.6 回滚（撤销应用账号授权；不删除账号数据对象，账号内无自有对象）：
-- REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'laas_app'@'localhost';
-- REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'laas_app'@'127.0.0.1';
-- DROP USER 'laas_app'@'localhost';
-- DROP USER 'laas_app'@'127.0.0.1';
--
-- 5.7 授权后核对（管理员执行；期望：2 个账号、只有 argument_annotator_v2 的表级授权、无全局权限）：
-- SHOW GRANTS FOR 'laas_app'@'localhost';
-- SHOW GRANTS FOR 'laas_app'@'127.0.0.1';
-- SELECT * FROM information_schema.TABLE_PRIVILEGES
--  WHERE GRANTEE IN ("'laas_app'@'localhost'", "'laas_app'@'127.0.0.1'")
--  ORDER BY TABLE_NAME, PRIVILEGE_TYPE;
-- ============================================================
