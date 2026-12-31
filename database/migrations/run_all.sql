-- ============================================================
-- 迁移总入口：旧库 argument_annotator（只读）→ 目标库 argument_annotator_v2
-- 用法（仓库根执行；旧库全程只读）：
--   mysql -h <host> -P <port> -u <user> -p --default-character-set=utf8mb4 \
--         argument_annotator_v2 < database/migrations/run_all.sql
-- 前置：database/schema_v2.sql 已执行（27 表 + 种子）；旧库已备份（00_backup.sh）
-- 顺序：preflight（人工留档）→ 01 users → 02 docs/tasks → 03 members → 04 props
--       → 05 legacy final → 06 relations → 07 adjudications → 08 exports
--       → 09 audit_logs → 10 legacy tables → verify_migration.sql
-- 可重入：各段均以 NOT EXISTS(主键/自然键) 防重复，二次执行 0 新增、0 报错
-- 说明：SOURCE 为 mysql 客户端命令，路径相对当前工作目录（请在仓库根执行）
-- ============================================================
SOURCE database/migrations/01_users.sql;
SOURCE database/migrations/02_docs_tasks.sql;
SOURCE database/migrations/03_members.sql;
SOURCE database/migrations/04_props.sql;
SOURCE database/migrations/05_legacy_final.sql;
SOURCE database/migrations/06_relations.sql;
SOURCE database/migrations/07_adjudications.sql;
SOURCE database/migrations/08_exports.sql;
SOURCE database/migrations/09_audit_logs.sql;
SOURCE database/migrations/10_legacy_tables.sql;
