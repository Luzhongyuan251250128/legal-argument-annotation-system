# 迁移对账与幂等演练报告（P1 / T10）

> 角色：db-migration；日期：2026-12-31；依据：`docs/specs/db-migration.md` §5/§7、`docs/plans/db-migration.md` T8/T9/T10。
> 结论：**对账 46 项全 `OK`（diff=0）**；迁移可重入（二次执行 0 新增、0 报错）；整库重放两次行数与抽样哈希一致；
> 备份与还原演练通过；约束边界测试 55 例全 PASS（含 `legacy-docs.sample.json` 的 `JSON-0..JSON-3`）。旧库 `argument_annotator` 全程只读未改动。

## 1 环境

| 项 | 值 |
|---|---|
| MySQL 服务端 | `26.7.0`（`127.0.0.1:3306`） |
| `sql_mode` | `ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION` |
| mysql 客户端 | `Ver 8.4.9 for Win64`（`C:/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe`） |
| 旧库（只读源） | `argument_annotator`（由 `database/schema.sql` 建立 + `database/migrations/sample_old_data.sql` 合成样例） |
| 目标库 | `argument_annotator_v2`（`schema_v2.sql` 27 表 + 种子；迁移后 32 表 = 27 + 5 张 `*_legacy`） |
| 测试库 | `argument_annotator_v2_test`（夹具/约束测试，运行期重建） |
| 账号 | `laas_dev`（本地被忽略的 `database/.env`；不打印口令） |

## 2 执行的命令（仓库根，全部实跑）

```bash
set -a; . ./database/.env; set +a

# 0) 旧库（本地演练环境；真实迁移时为既有库，只读）
mysql ... < database/schema.sql
mysql ... argument_annotator < database/migrations/sample_old_data.sql

# 1) 预检（只读）→ 留档
mysql ... -t < database/migrations/00_preflight.sql > database/reports/preflight_<ts>.txt

# 2) 备份 + 还原演练
VERIFY=1 bash database/migrations/00_backup.sh

# 3) 目标库 DDL（27 表 + 种子）
mysql ... < database/schema_v2.sql

# 4) 分段迁移（10 段；可重入）
mysql ... argument_annotator_v2 < database/migrations/run_all.sql

# 5) 对账（46 项）
mysql ... argument_annotator_v2 < database/migrations/verify_migration.sql

# 6) 幂等：再跑一次迁移 + 对账
mysql ... argument_annotator_v2 < database/migrations/run_all.sql

# 7) 约束边界测试（55 例，含 legacy-docs JSON 校验）
python database/fixtures/run_constraint_tests.py
```

## 3 预检结果（`00_preflight.sql`，26 项 + 2 张明细表）

| 编号 | 项 | 计数 | 判定 |
|---|---|---|---|
| 01 | 草稿任务（`is_created=0`，Q-DB-05 不迁） | 1 | INFO |
| 02 | 草稿任务（`source_text` 为空，不迁） | 1 | INFO |
| 03 | 同人兼任冲突（同任务既标注又裁定，R-1） | 0 | OK |
| 04–06 | 旧命题索引为空 / `end<=start` / `end>UTF-16 长度` | 0 / 0 / 0 | INFO |
| 07 | 旧关系端点 <2（迁为 `PENDING_RELABEL`） | 1 | INFO |
| 08–11 | 未知引用 / 非 JSON 数组 / 类型非法 / 重复键 | 0 / 0 / 0 / 0 | OK / INFO |
| 12 | 同一旧 task 多条 adjudications | 0 | INFO |
| 13 | 旧 final 任务数 | 2 | INFO |
| 14 | 旧 final 指向不存在的版本 | 0 | OK |
| 15 | 旧裁定 `final_annotation_version_id` 为空（归档） | 1 | INFO |
| 16–19 | 旧导出 format 非规范 / `created_by` 空 / `guideline_version` 空 / `download_url` 非空 | 0 / 1 / 1 / 1 | INFO |
| 20 | 旧审计行数 | 4 | INFO |
| 21 | `labels_json` 未知编码 | 0 | INFO |
| 22–25 | 孤儿引用（命题/关系/成员/版本） | 0 | OK |
| 26 | 非草稿 `source_text` 重复（`uk_documents_hash` 风险） | 0 | OK |
| 27 | 旧 id ≥ 100000（与迁移偏移区间冲突） | 0 | OK |

明细表：旧审计 action 去重（`legacy.unknown.action` / `task.reset` / `user.creator.grant` / `user.deactivate` 各 1 行）；
`labels_json` 编码清单（`GF` 4、`GM` 3、`GM-C` 1 → 归并 `SM-C`、`SM` 1）。

## 4 分段迁移行数（每段 rc=0）

| 段 | users | documents | tasks | members | ann_ver | props | ups | relations | adj | exports | audit |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 00 schema+seed | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 01_users | 7 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 02_docs_tasks | 7 | 4 | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 03_members | 7 | 4 | 4 | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 04_props | 7 | 4 | 4 | 10 | 6 | 10 | 0 | 0 | 0 | 0 | 0 |
| 05_legacy_final | 7 | 4 | 4 | 10 | 6 | 10 | 2 | 0 | 0 | 0 | 0 |
| 06_relations | 7 | 4 | 4 | 10 | 11 | 10 | 5 | 5 | 0 | 0 | 0 |
| 07_adjudications | 7 | 4 | 4 | 10 | 11 | 10 | 5 | 5 | 4 | 0 | 0 |
| 08_exports | 7 | 4 | 4 | 10 | 11 | 10 | 5 | 5 | 4 | 2 | 0 |
| 09_audit_logs | 7 | 4 | 4 | 10 | 11 | 10 | 5 | 5 | 4 | 2 | 3 |
| 10_legacy_tables | `labels_legacy`=10、`teaching_practices_legacy`=2 | | | | | | | | | | |

归档表：`relations_legacy`=0、`adjudications_legacy`=1（旧裁定 #5003 无 final 版本）、
`audit_logs_legacy`=1（`legacy.unknown.action` 未匹配 `event_type`）。

迁移落点（要点）：

- `documents`/`tasks`/`task_documents` 1:1:1（id 101–104）；`text_length_utf16` 由
  `LENGTH(CONVERT(source_text USING utf16)) DIV 2` 计算（与 JS `source_text.length` 一致）；
  任务 #104 旧理由区间 `end=999` 越界 → 置 NULL + `reason_status='FAILED'`。
- 草稿 2 行（#105 `is_created=0`、#106 空文本）不进数据池，仅在对账中计“归档草稿”。
- 旧 final（#1002、#1004）→ `unique_proposition_sets #200101/#200102`（FORMED）+
  `unique_propositions #302003/#302004/#302006/#302007` + `proposition_mappings` +
  `unique_relation_sets #200101/#200102` + `unique_relations #303002/#303004` +
  `unique_relation_endpoints` + `export_snapshots #200101/#200102`（`snapshot_json.legacy=true`）+
  回填 `task_documents.active_*` 指针。
- 非 final 个人关系（Q-DB-04）：`unique_proposition_sets #401001/#401003/#401005`（`SUPERSEDED`，
  `revision_no` = 100 + 序号，不占 FORM 位）+ 配套唯一命题 + 映射。
- 旧关系 #3003 仅 1 个端点 → `PENDING_RELABEL` / `status_reason='LEGACY_MIGRATION'`（不写端点行）。
- 旧裁定 #5001/#5002 各拆 2 行 `SUBMITTED`（`#5001/#105001`、`#5002/#105002`），共享
  `legacy_decisions_json`；不伪造 `adjudication_items`。
- 旧导出 #7001/#7002 → 任务级形（`task_document_id/snapshot_id=NULL`、
  `manifest_json={"snapshot_ids":[200101],"legacy":true}`、`file_path='legacy/7002'`、
  `format='EXCEL'`、`created_by` 回退 admin `#1`、`download_url=NULL`）。

## 5 对账输出（`verify_migration.sql`，46 项）

```text
| item | old_cnt | new_cnt | diff | status |
|---|---|---|---|---|
| 01 users：旧 users = 新 users（旧 id 覆盖） | 7 | 7 | 0 | OK |
| 02 labels：旧 labels 10 行 = v1.2 annotation_enabled=1 行数（总 12） | 10 | 10 | 0 | OK |
| 03 guideline_element_types 总数（应 12） | 12 | 12 | 0 | OK |
| 04 guideline_relation_types（应 5，S/A/J/M/I） | 5 | 5 | 0 | OK |
| 05 tasks：旧已创建且非空文本 = 新 tasks | 4 | 4 | 0 | OK |
| 06 documents = 新 tasks（1:1:1） | 4 | 4 | 0 | OK |
| 07 task_documents = 新 tasks（1:1:1） | 4 | 4 | 0 | OK |
| 08 旧 tasks 总数 = 新 task_documents + 归档草稿（Q-DB-05） | 6 | 6 | 0 | OK |
| 09 归档草稿行数（is_created=0 或 source_text 为空，不迁） | 2 | 2 | 0 | OK |
| 10 doc_state=EXPORTED（旧有导出） | 1 | 1 | 0 | OK |
| 11 doc_state=ADJUDICATED（旧 adjudicated=1 且无导出） | 1 | 1 | 0 | OK |
| 12 doc_state=PENDING_PROPOSITION_ADJUDICATION（旧 annotation_submitted=1） | 1 | 1 | 0 | OK |
| 13 doc_state=PENDING_ANNOTATION（其余） | 1 | 1 | 0 | OK |
| 14 tasks.status 与 task_documents.doc_state 一致（不一致应为 0） | 0 | 0 | 0 | OK |
| 15 documents.reason_status=FAILED（旧理由区间越界/非法） | 1 | 1 | 0 | OK |
| 16 task_document_members：旧 assignees∪adjudicators 去重 = 新成员 | 10 | 10 | 0 | OK |
| 17 同人兼任冲突（R-1，应为 0） | 0 | 0 | 0 | OK |
| 18 propositions：旧索引合法命题 = 新 propositions | 10 | 10 | 0 | OK |
| 19 propositions 未入库归档数（旧索引非法，DB-Q4 #6 不松约束） | 0 | 0 | 0 | OK |
| 20 命题抽样哈希一致（旧 p1/新 p1 文本 SHA2） | 1 | 1 | 0 | OK |
| 21 unique_propositions = 旧 final 版本命题 + 有关系的非 final 版本命题 | 9 | 9 | 0 | OK |
| 22 旧 final 数 = FORM 唯一命题集数 | 2 | 2 | 0 | OK |
| 23 FORM 唯一命题集 = FORM 唯一关系集 | 2 | 2 | 0 | OK |
| 24 旧 final 数 = export_snapshots（且 snapshot_json->>$.legacy=true） | 2 | 2 | 0 | OK |
| 25 SUPERSEDED 基线集数 = 非 final 且有关系的旧版本数（Q-DB-04） | 3 | 3 | 0 | OK |
| 26 FORM 唯一命题集不参与 SUPERSEDED 断言（每文书 FORM ≤1，违例应为 0） | 0 | 0 | 0 | OK |
| 27 relations：新 relations 行数 + relations_legacy = 旧 relations（已迁任务） | 5 | 5 | 0 | OK |
| 28 relations 状态分布之和 = 新 relations 行数 | 5 | 5 | 0 | OK |
| 29 ACTIVE 关系数 = 有端点的关系数 | 4 | 4 | 0 | OK |
| 30 端点命题必须属对应基线唯一命题集（违例应为 0） | 0 | 0 | 0 | OK |
| 31 无法解析的旧关系归档数（relations_legacy，不丢行） | 0 | 0 | 0 | OK |
| 32 RELATION 阶段个人版本数 = 旧有关系的版本数（id=100000+旧 id） | 5 | 5 | 0 | OK |
| 33 adjudications：新 legacy 拆分行数/2 + adjudications_legacy = 旧裁定（已迁任务） | 3 | 3 | 0 | OK |
| 34 每个有效旧裁定拆 2 行（PROPOSITION + RELATION，均 SUBMITTED） | 4 | 4 | 0 | OK |
| 35 旧数据不伪造 adjudication_items（应为 0） | 0 | 0 | 0 | OK |
| 36 exports：旧导出 = 新 exports（按旧 id 对齐） | 2 | 2 | 0 | OK |
| 37 exports 任务级形（manifest_json.legacy=true 且 td/snapshot 为空） | 2 | 2 | 0 | OK |
| 38 audit_logs：新 audit_logs + audit_logs_legacy = 旧 audit_logs | 4 | 4 | 0 | OK |
| 39 未迁入新表的旧审计行 = audit_logs_legacy（action 未匹配，不丢行） | 1 | 1 | 0 | OK |
| 40 labels_legacy = 旧 labels 行数 | 10 | 10 | 0 | OK |
| 41 teaching_practices_legacy = 旧 teaching_practices 行数 | 2 | 2 | 0 | OK |
| 42 ADJUDICATED/EXPORTED 缺 active 指针（应为 0） | 0 | 0 | 0 | OK |
| 43 active 指针未指向 FORM 集（应为 0） | 0 | 0 | 0 | OK |
| 44 ADJUDICATED/EXPORTED 缺 legacy 快照（应为 0） | 0 | 0 | 0 | OK |
| 45 unique_proposition_revisions 的 from/to 集一致（违例应为 0） | 0 | 0 | 0 | OK |
| 46 悬空逻辑指针总数（active 指向不存在的集，应为 0） | 0 | 0 | 0 | OK |
```

## 6 幂等与重放确定性

| 项 | 结果 |
|---|---|
| 迁移二次执行（`run_all.sql`） | rc=0；24 个表计数不变；4 组抽样 SHA2 不变（0 新增） |
| 清库重放 ① | 计数 `7,4,4,4,10,11,10,5,9,9,5,8,2,2,4,4,2,2,3,10,2,0,1,1`；relations/unique_propositions/audit_logs/exports 抽样 SHA2 记录在案 |
| 清库重放 ② | 与 ① **逐字段一致**（确定性 id 偏移 + 稳定排序） |
| 旧库 | 迁移前后 12 表行数一致（`7,6,6,4,10,6,10,5,3,2,2,4`），未写入 |

## 7 备份与回滚演练

见 `database/migrations/99_rollback.md` §3：备份 26302 字节 / 12 张表；
还原到临时库后旧 12 表行数与源一致（`RESTORE_VERIFY_OK`）；整库重建重放通过。

## 8 DDL 与约束验证（P1-a 摘要）

| 项 | 结果 |
|---|---|
| `schema_v2.sql` 执行 | rc=0；**27 表**；追加 `schema_v2_optional_cache.sql` → **28 表** |
| 与附录 B 差异（`information_schema`：columns / table_constraints / key_column_usage / check_constraints / tables） | 27 表逐项 **0 差异**；唯一差异为 `table_collation`：附录 B 原文（未写 COLLATE）落到本机为 `utf8mb4_0900_ai_ci`，本脚本按 Q-DB-07 显式 `COLLATE=utf8mb4_unicode_ci`（**预期差异**） |
| 种子 | `users #1` admin（`roles=["admin","creator"]`、`teaching_role='teacher'`、`can_export=0`、`123456`）；`guideline_versions #1` v1.2 PUBLISHED；`guideline_element_types` 12 行（`annotation_enabled=1` 恰 10，5=IS/6=Non 为 `non_proposition`）；`guideline_relation_types` 5 行（S/A `ordered=1,max_arity=2`；J/M/I `ordered=0,max_arity=NULL`） |
| 约束边界测试 | `python database/fixtures/run_constraint_tests.py` → **55 例全 PASS**（正向夹具 8 + N1–N13 16 例 + ①–⑫ 22 例 + 环境参考 4 例 + `legacy-docs.sample.json` 校验 `JSON-0..JSON-3` 4 例）；末行 `ALL_PASS`，退出码 0；结束状态“表数 27, users 1, tasks 0, documents 0”（schema+seed only） |
| 夹具 | `00_seed_base.sql`（#8/#11/#12/#21/#31/#99，口令 `test123456` bcrypt cost 10）+ `a.sql`/`a_prime.sql`/`b.sql`/`c_base.sql` 各自独立加载 rc=0 |

## 9 未验证项 / 已知限制

1. **真实旧库数据**：本次实跑使用合成旧样例（`database/migrations/sample_old_data.sql`，6 任务 / 5 关系 /
   3 裁定 / 2 导出 / 4 审计）。真实旧库的脏数据分布（尤其草稿数量、`source_text` 重复、端点不可解析、
   同人兼任）需在真实库上先跑 `00_preflight.sql` 确认；`relations_legacy`/`propositions` 未入库归档路径
   在样例中计数为 0，未产生实际归档行（逻辑已由断言与对账项覆盖）。
2. **R-1 同人兼任冲突**：样例冲突数 0；`03_members.sql` 在冲突 >0 时以 `SIGNAL` 硬中断（不静默丢行），
   处置口径仍待 team-lead 裁决。
3. **MySQL 版本差异（重要，供 backend/kernel 参考）**：本机 `26.7.0` 上，**ENUM 且 NOT NULL 无默认值**的列
   （如 `audit_logs.event_type`）在 `INSERT` 省略该列时**不报 1364**，而是静默取枚举首值 `GUIDELINE`
   （见约束测试 `REF-1364b`）；非 ENUM 列仍报 1364（`REF-1364`）。因此“缺 `event_type` 会被 strict 拦下”
   的假设在本机不成立 —— 旧审计路由/新写入路径必须**显式**提供 `event_type`（P2 同批改造时请复核）。
4. **可选缓存表**（`granularity_comparisons`）已可创建（28 表），但 P4 才启用；`schema_v2.sql` 默认不建。
5. **P2/P3/P4 交付**（`checks_p2.sql`、`grants/app_account_grants.sql`、`c_tc_uc12_*.sql`、
   `teaching_schema.sql`）不在 P1 范围，未交付。
6. **测试库并发**：`argument_annotator_v2_test` 同时被 `run_constraint_tests.py` 与 qa `tests/db` 引导使用；
   并发执行会互相 DROP/CREATE —— 本次实跑共遇到 3 次冲突（2 次 bootstrap 阶段
   `Table 'users' already exists`、1 次运行中途被 DROP 导致 `REF-1048`/`REF-1265` 误报），
   串行重跑后 55 例全 PASS。`run_constraint_tests.py` 已加两层容错（bootstrap 重试 3 次 +
   整轮最多重跑 3 次）；仍建议与 qa 串行执行（或由有权限的账号另建 `_test` 库并用 `TEST_DB_NAME` 隔离）。
7. **`MD5()` 函数**：本机 `26.7.0` 已移除 `MD5()`，抽样哈希统一用 `SHA2(...,256)`。
8. **旧库排序规则**：旧 `schema.sql` 只写 `DEFAULT CHARSET=utf8mb4`，本机落到 `utf8mb4_0900_ai_ci`，
   与目标 `utf8mb4_unicode_ci` 比较时已在迁移脚本显式 `COLLATE`（否则 1267）。
