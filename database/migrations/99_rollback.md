# 备份、回滚与演练说明（99_rollback.md）

> 适用范围：旧库 `argument_annotator`（只读源）→ 目标库 `argument_annotator_v2`（P1 迁移）。
> 依据：`docs/specs/db-migration.md` §5、`docs/plans/db-migration.md` T6/T10。
> 原则：**旧库全程只读**（不写、不删表、不改结构）；目标库失败即整库重建；破坏性操作前必须有备份。

## 1 备份（迁移前必做）

```bash
# 仓库根执行；凭据取自 database/.env（不打印口令）
bash database/migrations/00_backup.sh
# 追加还原演练（会把备份还原到 RESTORE_DB 并核对旧 12 表行数，随后删除该临时库）
VERIFY=1 bash database/migrations/00_backup.sh
```

- 产物：`database/backup/argument_annotator_<ts>.sql`（`backup/` 不进 git）。
- 校验：文件非空 + 文件内 `CREATE TABLE` 恰 12 个（旧 12 表）；`mysqldump` 使用
  `--single-transaction --no-tablespaces --set-gtid-purged=OFF --routines --triggers`。
- 还原演练（`VERIFY=1`）：`RESTORE_DB`（默认 `argument_annotator_v2_test`，禁止等于旧库/目标库）
  被 DROP 后重建、导入备份、比对旧 12 表行数，输出 `RESTORE_VERIFY_OK` 后删除临时库。

## 2 回滚方法

### 2.1 目标库回滚（首选：整库重建）

```bash
# 1) 丢弃目标库（仅影响新库；旧库不动）
mysql ... -e "DROP DATABASE IF EXISTS argument_annotator_v2;"
# 2) 重放 DDL + 种子（27 表）
mysql ... --default-character-set=utf8mb4 < database/schema_v2.sql
# 3) 重跑迁移（各段可重入；二次执行 0 新增）
mysql ... --default-character-set=utf8mb4 argument_annotator_v2 < database/migrations/run_all.sql
# 4) 对账（46 项应全 OK）
mysql ... --default-character-set=utf8mb4 argument_annotator_v2 < database/migrations/verify_migration.sql
```

`*_legacy` 归档表（`labels_legacy`、`teaching_practices_legacy`、`relations_legacy`、
`adjudications_legacy`、`audit_logs_legacy`）随段重建（`CREATE TABLE IF NOT EXISTS`）。

### 2.2 单段回滚（局部修复时使用）

| 段 | 回滚语句（目标库执行） |
|---|---|
| 01_users | `DELETE FROM users WHERE id IN (SELECT id FROM argument_annotator.users) AND id <> 1;` |
| 02_docs_tasks | `DELETE FROM task_documents; DELETE FROM documents; DELETE FROM tasks;`（须先清依赖表） |
| 03_members | `DELETE FROM task_document_members;` |
| 04_props | `DELETE FROM propositions; DELETE FROM annotation_versions WHERE stage='PROPOSITION';` |
| 05_legacy_final | `DELETE FROM export_snapshots; DELETE FROM unique_relation_endpoints; DELETE FROM unique_relations; DELETE FROM unique_relation_sets; DELETE FROM proposition_mappings; DELETE FROM unique_propositions; DELETE FROM unique_proposition_sets;` + `UPDATE task_documents SET active_unique_prop_set_id=NULL, active_unique_rel_set_id=NULL;` |
| 06_relations | `DELETE FROM relation_endpoints; DELETE FROM relations; DELETE FROM annotation_versions WHERE stage='RELATION'; DELETE FROM unique_propositions WHERE unique_proposition_set_id >= 400000; DELETE FROM proposition_mappings WHERE unique_proposition_set_id >= 400000; DELETE FROM unique_proposition_sets WHERE id >= 400000; DROP TABLE IF EXISTS relations_legacy;` |
| 07_adjudications | `DELETE FROM adjudications; DROP TABLE IF EXISTS adjudications_legacy;` |
| 08_exports | `DELETE FROM exports WHERE file_path LIKE 'legacy/%';` |
| 09_audit_logs | `DELETE FROM audit_logs; DROP TABLE IF EXISTS audit_logs_legacy;` |
| 10_legacy_tables | `DROP TABLE IF EXISTS labels_legacy, teaching_practices_legacy;` |

> 局部回滚会破坏段间依赖（如 05 依赖 04），建议按“2.1 整库重建”回滚后再定位问题。

### 2.3 旧库回滚（仅灾难性误操作时）

旧库迁移期间**只读**，正常不需要回滚。若发生误写：

```bash
# 用迁移前备份还原（先确认目标库名不是 argument_annotator）
mysql ... -e "DROP DATABASE argument_annotator; CREATE DATABASE argument_annotator DEFAULT CHARACTER SET utf8mb4 DEFAULT COLLATE utf8mb4_unicode_ci;"
mysql ... --default-character-set=utf8mb4 argument_annotator < database/backup/argument_annotator_<ts>.sql
```

## 3 演练结论（本机实测，2026-12-31）

| 项 | 结果 |
|---|---|
| MySQL 服务端 | `26.7.0`（`sql_mode` 含 `STRICT_TRANS_TABLES`）；客户端 `mysql Ver 8.4.9` |
| 备份 | `argument_annotator_20261231_181846.sql`（26302 字节，`CREATE TABLE` × 12） |
| 还原演练 | 还原到 `argument_annotator_v2_test`：旧 12 表行数 `7,6,6,4,10,6,10,5,3,2,2,4` 与源完全一致 → `RESTORE_VERIFY_OK`，随后删除临时库 |
| 整库重建 | `DROP DATABASE argument_annotator_v2` → 重放 `schema_v2.sql`（27 表）→ `run_all.sql` → `verify_migration.sql` 46 项全 `OK` |
| 幂等 | 迁移二次执行：rc=0，24 张表行数与抽样 SHA2 全部不变（0 新增） |
| 确定性 | 连续两次“清库 + DDL + 迁移”：24 个计数 + 4 组抽样 SHA2 完全一致 |
| 旧库 | 迁移全程只读（仅 `SELECT`）；迁移后旧库 12 表行数与迁移前一致 |

> 说明：`00_backup.sh` 的还原演练会 DROP/重建 `RESTORE_DB`（默认 `argument_annotator_v2_test`），
> 与 qa `tests/db` 引导共用同一测试库；请勿与 qa 测试并发执行（见 `database/README.md` 并发说明）。
