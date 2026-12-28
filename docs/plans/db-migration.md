# db-migration 工作计划（数据库与迁移）

> 角色：项目级智能体 `db-migration`；依据：`.codebuddy/agents/db-migration.md`、`docs/specs/db-migration.md`；日期：2026-12-28。
> 修订记录（2026-12-28，r2）：按已裁决口径（用户已接受全部建议默认口径：Q-DB-01～07、G1～G9、BL-1～BL-5）与六份跨智能体答复（`docs/decisions/answers/*.md`）更新并复核——T1 默认 27 表 + `schema_v2_optional_cache.sql`（启用 28 表）；T2 种子固定 id；T3 `TEST_DB_NAME=argument_annotator_v2_test` 与环境变量；T4 `run_constraint_tests.py` 为唯一约束实现、`tests/db/constraints.test.js` 调用它；T5 夹具固定 id/口令与 user `#31`（GAP-006/K13）、`documents #1` `text_length_utf16=33`（修正 DB-Q4 答文 27 笔误）；T6–T9 迁移对账口径与 `*_legacy` 归档表；T11 P1 不切库/P2 与 backend 路由+`audit_logs` 改造同批切 v2；T12 `laas_app@localhost/@127.0.0.1` 授权脚本；T13 P4 可选缓存；BL-1～BL-5 改为已裁决（BL-1 仅余 MySQL 凭据环境阻塞）。
> 修订记录（2026-12-28，r1）：对齐 spec 修正——T1 可选缓存表 27/28 口径；T4 新增用例 12 项（①–⑫，⑬ 归 T9）；T5 夹具复用种子固定 id；T8 依赖补 T3/T6、`01_users` 改数据迁入、legacy 副本落目标库、`SIGNAL` 经临时存储过程；T9 对账公式补归档/草稿项；T12/交接改 TC-UC12-01～17；BL-4 按“旧 `adjudications` 无 `status` 列”改写；P1 可开工口径补 BL-1 凭据说明。
> 本轮只修订本角色两个文档（`docs/specs/db-migration.md` 与本文件），不改其他文件，不执行 git；后续改动由主 Agent 按 `db-migration: <摘要>` 统一提交。
> 路径缩写：`<基线>` = `docs/requirements/requirements-from-past-group-homework-and-class-sumarries`；`<设计>` = `<基线>/设计文档`；`D` = `<设计>/_debate/final_doc_text.txt`；`spec` = `docs/specs/db-migration.md`；`MYSQL` = 本机 `C:/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe`（8.4.9；亦可用 `MYSQL_BIN` 指定）。
> 原则：DDL 以附录 B（`D:774-952`）为唯一真源；只写 `database/`；测试一律指向独立 `_test` 库/目标库，不碰旧库 `argument_annotator` 的写操作；P1 运行期 app 仍连旧库，P2 与 backend 路由/审计改造同批切 `DB_NAME=argument_annotator_v2`（db 不改 `server/`）。

## 1 可执行任务清单

| ID | 任务 | 涉及文件/目录（均在 `database/`） | 前置依赖 | 完成标准（可核验） |
|---|---|---|---|---|
| T1 | 默认 27 表 DDL（表/列/键/约束名与附录 B 逐项一致，含种子入口）+ 可选缓存开关（P4 28 表） | 新建 `schema_v2.sql`（对照 `<设计>/_gen/_ddl_check.sql:32-207`、`D:774-952`；文件头 `CREATE DATABASE IF NOT EXISTS argument_annotator_v2 DEFAULT CHARACTER SET utf8mb4 DEFAULT COLLATE utf8mb4_unicode_ci; USE argument_annotator_v2;`；`granularity_comparisons` 以注释块保留原文不执行；不含 `SET FOREIGN_KEY_CHECKS=0`/`DROP DATABASE`）、`schema_v2_optional_cache.sql`（仅 `CREATE TABLE granularity_comparisons`）；不建视图/触发器/存储过程、不加额外列、不含 `*_legacy` 表 | 无（BL-1 命名/目标库已裁决；实跑待凭据） | 空测试库（或 token 替换测试库名）执行 `MYSQL ... < database/schema_v2.sql` 返回 0；默认 **27 表**、追加 `schema_v2_optional_cache.sql` 后 **28 表**；`information_schema.tables/table_constraints/key_column_usage` 对照附录 B 0 差异（含可选缓存全集 28 表；默认 27 表时排除 `granularity_comparisons` 后 0 差异）；显式 `COLLATE=utf8mb4_unicode_ci`；`schema_v2.sql` 内不出现 `argument_annotator_v2_test` 字样；`sql_mode` 含 `STRICT_TRANS_TABLES` |
| T2 | 种子数据（唯一一份，写入 `schema_v2.sql` 末段）：v1.2 指南版本、要素类型 12、关系类型 5、admin `#1` | `schema_v2.sql` 末段（不另拆多份种子；`README.md` 写明唯一来源） | T1 | 断言：`guideline_versions`=1（`id=1`、`version_no='v1.2'`、`status='PUBLISHED'`、`imported_by=1`、`published_by=1`、`published_at` 非空、`source_hash` 固定 64 位）；`guideline_relation_types`=5（`guideline_version_id=1`，id 1–5=S/A/J/M/I，名称 支持/反对/组合/匹配/同一；S/A `ordered=1`、`max_arity=2`；J/M/I `ordered=0`、`max_arity=NULL`；`min_arity=2`）；`guideline_element_types`=12（固定 id：1=GF、2=GM、3=SM、4=GM-M、5=IS、6=Non、7=SF、8=GM-L、9=GM-I、10=GM-U、11=GM-O、12=SM-C；`annotation_enabled=1` 恰 10 行、5=IS/6=Non 为 `level='non_proposition'` 且 `annotation_enabled=0`；`parent_code`：GM-M/GM-L/GM-I/GM-U/GM-O→GM、SM-C→SM、其余 NULL；父行先插无 `fk_get_parent` 报错）；`users` admin `id=1`（`username='admin'`、`roles=JSON_ARRAY('admin','creator')`、`teaching_role='teacher'`、`can_export=0`、`password_hash` 沿用旧 `database/schema.sql:15` 的 bcrypt 常量/明文 `123456`）；旧 labels 10 行不在目标业务表，仅由迁移复制到 `labels_legacy` |
| T3 | 测试库与运行约定：库名、环境变量、命令、固定 id/口令说明 | 新建 `README.md`（db 侧 `MYSQL_HOST` 默认 `127.0.0.1`、`MYSQL_PORT` 默认 `3306`、`MYSQL_USER`、`MYSQL_PASSWORD`、`TEST_DB_NAME` 默认 `argument_annotator_v2_test`、`MYSQL_BIN` 可选（缺省 PATH，找不到回退 `C:/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe`）；qa/Node 侧 `TEST_DB_HOST/PORT/USER/PASSWORD` 说明；库名必须以 `_test` 结尾且 ≠ `argument_annotator`、`argument_annotator_v2`；不硬编码端口 3399/凭据） | 无（凭据环境 BL-1） | README 命令从仓库根复制可执行；强校验库名不符合即非 0 退出并中止；实际连接时输出并记录 `SELECT VERSION()`、`@@sql_mode`；README 含固定 id、夹具口令 `test123456`（仅夹具）、admin 初始 `123456`、`documents #1/#2` 切片预期、迁移/对账/夹具命令 |
| T4 | 约束边界测试唯一实现（22 条正向 + N1–N13 + spec §6.4 新增 12 项 ①–⑫；⑬ 悬空指针归 T9/T11） | `fixtures/run_constraint_tests.py`（参考 `<设计>/_gen/_ddl_fixture_test.py:19-92`、`_debate/round6_ddl_execution.md:36-60`） | T1、T2、T3 | 每例断言实际错误码：1062/1452/3819/1265 或 0（并注释 1142/1364 参考）；N1–N13 与新增 12 项（①–⑫）全 PASS；退出码全 PASS=0、任一 FAIL 非 0，输出逐例 `[PASS]/[FAIL]` 与末行 `ALL_PASS`/`SOME_FAILED`；运行期重建 `TEST_DB_NAME`、载入 `schema_v2.sql`+种子与所需夹具、每用例事务回滚（或等价隔离）、结束保持 schema+seed only；不删 `argument_annotator_v2_test` 以外库；qa `tests/db/constraints.test.js` 仅 spawn 本脚本按退出码/输出判定并通过 |
| T5 | 基线夹具 A/A′/B/C 拆分 + 公共夹具基础 + P3 C 类夹具 | `fixtures/00_seed_base.sql`（仅夹具用户 `#8/#11/#12/#21/#31/#99`）、`a.sql`、`a_prime.sql`（A 全量行+增量）、`b.sql`（A′ 全量行+布局）、`c_base.sql`、`c_tc_uc12_*.sql`（P3） | T1、T2 | 各基线在“`schema_v2.sql` 初始化、仅种子行、无业务数据”的独立测试库上加载 `00_seed_base.sql` 后**仅再加载其中一个**返回 0；纯数据 INSERT（无 DDL/种子/USE/CREATE DATABASE/SOURCE 依赖），可由 mysql CLI 或 mysql2 `multipleStatements` 执行；`00_seed_base.sql`：`#8` creator `can_export=1`、`#11/#12` annotator、`#21` adjudicator、`#31` 兼任账号 `roles=JSON_ARRAY('annotator','adjudicator')`、`#99` adjudicator 非成员（其余 `can_export=0`），口令 `test123456` bcrypt cost 10 真实哈希；固定 id：指南 `#1`、关系类型 1–5、要素类型 1–12 复用种子不重插；`a.sql`：task `#88`、task_document `#42`（`documents #1`，`PENDING_RELATION_ADJUDICATION` v7）、成员 `#11/#12/#21`、`annotation_versions #30` + `propositions #1001`、`unique_proposition_sets #3`（FORMED，`based_on_version_ids=[31,32]`，`formed_by=#21`）+ `unique_propositions #101..#105`、`annotation_versions #31/#32`（RELATION SUBMITTED 基线 `#3`）、`relations #301/#302/#303` + 7 端点（`#302` 嵌套→`#301`）；`documents #1` 文本 `'本院认为，被告应当支付欠款。判决如下：被告于本判决生效之日起支付。'`，`text_length_utf16=33`（=JS `source_text.length`；修正答文 27），`slice(4,12)==='，被告应当支付欠款'`；`a_prime.sql`：A + `adjudications #55`（RELATION、round_no 1、DRAFT、adjudicator `#21`、ups `#3`）、task_document `#42` 推进 `RELATION_ADJUDICATING` v8 + 独立 `documents #2`/`propositions #1002`（代理对 UTF-16 样例）；`#31` 在 A/A′/B 无成员行（A′ 为 adjudicator 非成员，TC-UC12-07b）；`b.sql`：A′ + `diagram_layouts(ADJUDICATION_DRAFT,#55)`（`uk_layout_owner`）；`c_base.sql`：task `#87`（开关关）/task `#89`（`task_documents #43/#44`）、`expert_referrals #71–#74` 四态、脏数据（无 FORM 集、`PENDING_RELABEL/PENDING_TIE`、空关系声明、J/M 并存、user `#31` 的 `member_role='ANNOTATOR'` 成员行供 TC-UC12-08），不自造同文书双角色行；P3 `c_tc_uc12_*.sql` 含正向最终集/快照/裁定项/BR-82（`#701/#711–#713/#901/#4/#702`）；qa GAP-006/K13 因 `00_seed_base.sql` 含 `#31` 关闭 |
| T6 | 备份与回滚脚本/说明 | 新建 `migrations/00_backup.sh`、`migrations/99_rollback.md`、`backup/`（gitignore 产物） | T3 | 迁移前生成 `backup/argument_annotator_<ts>.sql` 且非空；还原到临时库后旧 12 表行数与源一致；回滚文档含“`DROP DATABASE argument_annotator_v2` 后重放 / 还原备份”命令与演练结论；不写入旧库 |
| T7 | 旧库只读预检与脏数据清单 | `migrations/00_preflight.sql`（纯 SELECT）、输出留档 `reports/preflight_<ts>.txt` | 无（只读，可先对样本库跑） | 输出且计数明确：草稿/空 `source_text` 行数、同人兼任标注者+裁定者冲突、旧命题索引 NULL/越界/`end<=start`、关系端点 <2/未知引用/重复 dedup、同一旧 task 多条 `adjudications`/旧 final 计数、`exports.format/created_by` NULL、`audit_logs.action` 去重表、`tasks.labels_json` 种子外编码、孤儿引用；0 项标 OK |
| T8 | 分段迁移脚本 01–10 + `run_all.sql`（`MYSQL ... argument_annotator_v2 < database/migrations/run_all.sql` 一次跑通；内部按序 `SOURCE database/migrations/NN_*.sql`） | `migrations/01_users.sql`（迁入 users 数据，目标表已含 `can_export`，旧用户默认 0）→ `02_docs_tasks.sql`（1:1:1；草稿不进池计归档；旧 final 状态/active 指针）→ `03_members.sql`（合并，冲突出报告）→ `04_props.sql`（个人命题版+命题）→ `05_legacy_final.sql`（旧 final：唯一集/唯一命题/映射/修订/快照 `legacy:true`；G5 回退 admin `#1`）→ `06_relations.sql`（非 final 个人关系按 Q-DB-04 建 `SUPERSEDED` 基线条目 + `relations`/`relation_endpoints`；无法解析 `PENDING_RELABEL/LEGACY_MIGRATION` 或 `relations_legacy`）→ `07_adjudications.sql`（有效旧行拆 2 行 `SUBMITTED` 共享 `legacy_decisions_json`；无效/重复整条归档 `adjudications_legacy`）→ `08_exports.sql`（Q-DB-02 任务级形）→ `09_audit_logs.sql`（显式 `action→event_type`，未匹配归档 `audit_logs_legacy`）→ `10_legacy_tables.sql`（目标库 `labels_legacy`、`teaching_practices_legacy` 复制旧表原行；旧库不改动；其余 `*_legacy` 归档表由对应段归档逻辑创建） | T1、T2、T3、T6、T7；BL-2～BL-5 已裁决，口径固定，全部段可先落盘；实跑待 T3 凭据 | 每段独立可重入（二次执行 0 新增、0 报错）；段尾行数校验失败经临时存储过程 `SIGNAL` 中断；`run_all.sql` 在旧库副本→新库跑通；不新增视图/触发器/存储过程；旧库 `argument_annotator` 只读未改动 |
| T9 | 对账 SQL 与报告 | `migrations/verify_migration.sql`（输出 `item/old_cnt/new_cnt/diff/status`，全项 `diff=0`）；⑬ 悬空指针检查纳入本脚本 | T8 | spec §5 全部对账项 `diff=0`：旧 tasks=新 tasks=新 documents=新 task_documents+归档草稿；status 分布；users；labels 10 行=启用要素 10 行（总 12）；成员冲突清单；命题行数+抽样 SHA2；旧 final=FORMED 命题集=FORMED 关系集=快照（`snapshot_json->>'$.legacy'=true`）；`SUPERSEDED` 基线不计 FORM；relations 状态和+`relations_legacy`=旧行数；adjudications 有效旧行×2+`adjudications_legacy`=旧行数；exports 按旧 id 对齐（任务级 `manifest_json.legacy=true`）；audit_logs 按旧 id：旧行数=新行数+`audit_logs_legacy`；悬空指针 0；每文书 FORM 集 ≤1 |
| T10 | 幂等重跑与回滚演练报告 | 新建 `reports/reconciliation.md` | T8、T9 | 清空目标库重放 DDL+迁移两次行数与抽样哈希一致；二次执行不新增行；回滚演练后重建成功；报告记录 MySQL 版本、每段行数、对账输出、未验证项（凭据缺失则标 BLOCKED，不写已通过） |
| T11 | （P2）状态投影一致性对账 SQL：`doc_state`（11 态）↔ `tasks.status`（9 态）15 DocEvent 投影；`ADJUDICATED/EXPORTED` 必有活动关系集与快照；旧 12 表只读归档仍在 | 新建 `migrations/checks_p2.sql` | T8、T9；kernel-domain/backend-modules P2 状态机落地 | 不一致查询 0 行；`ADJUDICATED/EXPORTED` 无悬空 active 指针/无缺快照；基线 A′/B 在 P2 合法状态流下复跑 PASS；**交付/验证窗口与 backend P2 路由切换、旧 `audit_logs` 读写改造、team-lead 切 `DB_NAME=argument_annotator_v2` 同批（db 不改 `server/`）；P1 期间 app 仍连旧库 `argument_annotator`** |
| T12 | （P3）应用账号授权脚本与 TC-UC12 所需 C 类夹具 | 新建 `grants/app_account_grants.sql`、`fixtures/c_tc_uc12_*.sql` | T5、T11；backend P3 导出/权限/审计落地 | 账号 `laas_app` 同时建 `'laas_app'@'localhost'` 与 `'laas_app'@'127.0.0.1'`（口令占位 `__APP_DB_PASSWORD__`，真实口令由用户/主 Agent 设置不入库）；授权效果目标：对 `argument_annotator_v2.*` 常规表 `SELECT, INSERT, UPDATE, DELETE`，但对 `argument_annotator_v2.audit_logs`、`argument_annotator_v2.export_snapshots`、`argument_annotator_v2.exports` 仅 `SELECT, INSERT`（收回 `UPDATE, DELETE`）；SQL 落地须确保该效果在 MySQL 权限模型下实际生效（无表级 deny 时改用逐表 GRANT 或等价写法，不能只在 schema 级 GRANT 后做无效的表级 REVOKE），以实测三表 UPDATE/DELETE 返回 **1142** 为准；不授 DDL/GRANT/FILE/SUPER、不授旧库 `argument_annotator.*`/其他库；测试库不使用 `laas_app`；实测越权 UPDATE/DELETE 返回 **1142**；BR-82 修订正向写入夹具 PASS；`exports.file_path/download_url` 受控路径核对；TC-UC12-01～17 DB 断言逐条可复现；`idempotency_records` 如需按 BE-Q5 建议一并仅授 SELECT/INSERT 则先确认（见 spec §7 R-2） |
| T13 | （P4）教学物理表 `teaching_*` DDL（附录 B 外，按 RID-F6-01～20）与 `granularity_comparisons` 启用段 | 新建 `teaching_schema.sql`、复用 `schema_v2_optional_cache.sql` 开关 | T12；P4 需求定稿 | 教学表与生产结果表零外键交叉（查 `information_schema.key_column_usage`）；独立加载返回 0；执行 `schema_v2_optional_cache.sql` 后 28 表、默认 27 表；不建视图/触发器 |

## 2 分期与顺序（对齐设计 §8.1 表 8-1 与 spec §4）

| 分期 | 任务 | 现在可动手 / 等待 |
|---|---|---|
| **P0 本轮** | 本计划、spec 已按裁决更新 | 已完成（仅写 `docs/specs/db-migration.md`、`docs/plans/db-migration.md`） |
| **P1-a 数据模型** | T1→T2→T3→T4 | **现在即可先落盘**：命名/库/27–28 表/种子 id 均已裁决；T1/T3/T4 实跑待 MySQL 凭据（BL-1 剩余环境项），到位即跑并记录版本 |
| **P1-b 夹具与预检** | T5→T6→T7 | **现在即可先落盘**：T5 依赖 T1/T2（含种子测试库）；T7 纯只读 SQL 可先写；T6 备份/还原演练待凭据 |
| **P1-c 迁移与对账** | T8→T9→T10 | BL-2～BL-5 已裁决，口径固定，全部段可先写；实跑/对账待凭据与旧库副本 |
| **P2 状态机与服务层** | T11 | 等 kernel-domain/backend-modules P2 落地口径；DB 不增表；`DB_NAME` 切 v2 与 backend 路由/审计改造同批 |
| **P3 硬校验/权限/快照/导出** | T12 | 等 backend P3 导出/审计/权限落地；DB 不增表；`laas_app` 授权脚本 + C 类夹具与 backend 同批 |
| **P4 教学支持** | T13 | 等 P4 需求定稿；独立物理表，零外键交叉；可选缓存启用 28 表 |

**P1 迁移顺序与对账点**：preflight（T7）→ backup（T6）→ DDL+种子（T1/T2）→ `01_users`（对账 users）→ `02_docs_tasks`（对账 `旧 tasks = 新 tasks = 新 documents = 新 task_documents + 归档草稿`、status 分布）→ `03_members`（对账去重差异/冲突清单）→ `04_props`（对账命题行数+哈希）→ `05_legacy_final`（对账旧 final=FORM 命题集=FORM 关系集=快照 legacy）→ `06_relations`（对账状态和+归档=旧行数、≥1 `SUPERSEDED` 基线）→ `07_adjudications`（对账拆 2 行+归档）→ `08_exports`（对账旧行数=新 exports 行数）→ `09_audit_logs`（对账按旧 id：旧行数=新行数+`audit_logs_legacy`）→ `10_legacy_tables`（目标库 `labels_legacy`/`teaching_practices_legacy` 副本，旧库不改动）→ `verify_migration.sql` 全项 0 差异。
**切库时序（已裁决）**：P1 期间 app 仍连旧库 `argument_annotator`（只读/可运行，新库只用于迁移对账与测试库验证）；P2 由 team-lead/backend 在 backend 模块路由切换与旧 `audit_logs`/deactivate/reset 改造同一窗口切 `DB_NAME=argument_annotator_v2`（db 不提前切库、不改 `server/.env`）；P3 切 `laas_app` 应用账号并同批交付授权脚本/C 夹具。失败回滚：新库策略下 `DROP DATABASE argument_annotator_v2` 后重放；旧库只还原备份。旧库 `argument_annotator` 全程只读保留一阶段。

## 3 里程碑与提交节奏（提交由主 Agent 执行，仅 stage `database/` 本角色文件）

| 里程碑 | 包含任务 | 阶段产出 | 提交信息格式 |
|---|---|---|---|
| M0 | — | 本计划与 spec | `db-migration: 更新已裁决口径与工作计划` |
| M1（P1-a） | T1–T4 | `schema_v2.sql`（默认 27 表）、`schema_v2_optional_cache.sql`、`README.md`、`run_constraint_tests.py` | `db-migration: 落地27表DDL种子与约束边界测试` |
| M2（P1-b） | T5–T7 | 基线夹具（含 `#31`）、备份回滚、preflight | `db-migration: 新增基线夹具备份回滚与旧库预检` |
| M3（P1-c） | T8–T10 | 分段迁移、`verify_migration.sql`、对账报告 | `db-migration: 新增旧库迁移脚本与对账验证` |
| M4（P2） | T11 | `checks_p2.sql` | `db-migration: 增加P2状态投影对账SQL` |
| M5（P3） | T12 | `app_account_grants.sql`、TC-UC12 夹具 | `db-migration: 增加应用账号授权与P3夹具` |
| M6（P4） | T13 | `teaching_schema.sql`、可选缓存启用 | `db-migration: 新增P4教学物理表DDL` |

每个里程碑验证未通过不提交；汇报含执行的 SQL 摘要、MySQL 版本与验证结果、未验证项；不 amend/rebase/push，不带入他人改动；P1/P2 切库窗口由 team-lead 协调，db 不改 `server/`。

## 4 已裁决阻塞项与剩余环境阻塞（2026-12-28 用户已接受默认口径）

| 编号 | 问题 | 裁决状态（2026-12-28） | 最终口径 / 剩余待办 | 阻塞范围 |
|---|---|---|---|---|
| BL-1 | Q-DB-01 目标库/文件名 + 本机测试实例凭据 | **已裁决（除凭据外）** | 新建 `argument_annotator_v2` + `database/schema_v2.sql`（默认 27 表；`database/schema_v2_optional_cache.sql` 启用 28 表）+ 测试库 `argument_annotator_v2_test`（`TEST_DB_NAME` 默认）+ `migrations/`、`fixtures/`、`grants/` 按 spec §1 布局；旧 `schema.sql`/`reset.sql` 不改。**剩余环境阻塞**：本机 MySQL 8.4.9 root/测试凭据与是否可建库未验证；由主 Agent/用户提供，不写死进脚本（`MYSQL_BIN` 可选回退路径） | 仅阻断实跑：T1/T3/T4/T6/T8–T10 执行与报告版本；不阻断脚本/夹具/迁移落盘 |
| BL-2 | Q-DB-05 草稿去留 + Q-DB-04/G2 非 final 个人关系基线 | **已裁决** | 草稿（`is_created=0` 或 `source_text=''`）不进 `documents` 数据池，仅入 preflight 与对账“归档草稿”清单，不伪造哈希；非 final 个人关系为每个所需版本建 `status='SUPERSEDED'` 基线唯一命题集（`revision_no` 递增，不占 FORM）+ 对应 `unique_propositions`，保留可查；不可解析行归档 `relations_legacy` | 不再阻塞 T8 段 02/04/05/06 |
| BL-3 | Q-DB-02/G1 旧 `exports` 迁移形态与 `chk_exp_kind` 互斥 | **已裁决** | 任务级形：`task_document_id/snapshot_id=NULL`、`manifest_json={"snapshot_ids":[...],"legacy":true}`、`file_path='legacy/<旧id>'` 占位、缺 `created_by` 回退 admin `#1`、`format` 规范为 `JSON/EXCEL/SVG/PNG/JPG`、`guideline_version_id=1`、`download_url` 受控路由重写或 NULL | 不再阻塞 T8 段 08、T9 |
| BL-4 | Q-DB-03 旧 `adjudications` 落 1 行还是 2 行（旧表无 `status` 列） | **已裁决** | 拆 2 行均 `SUBMITTED`：`PROPOSITION` 行填 `unique_proposition_set_id`；`RELATION` 行填 `unique_proposition_set_id` + `unique_relation_set_id`；`legacy_decisions_json` 共享、`round_no=1`；无法满足 `chk_adj_submitted`/重复冲突旧行整条归档 `adjudications_legacy` 并计数，不伪造 `SUBMITTED`/`adjudication_items` | 不再阻塞 T8 段 07、T9 |
| BL-5 | Q-DB-06 `audit_logs` 映射与 admin `can_export` + Q-DB-07 COLLATE/`*_legacy` 命名/G8 | **已裁决** | 段 09 维护显式 `action→event_type`（覆盖 9 类 + `ACCESS_DENIED`），未匹配归档 `audit_logs_legacy` 并计数（旧行数=新行+归档）；admin/旧用户 `can_export=0`；目标脚本显式 `COLLATE=utf8mb4_unicode_ci`；旧表归档统一 `*_legacy`；G8 修订复合外键暂不做（登记待定增强）；`audit_logs` 旧路由改造与 DB 切表同批（P2） | 不再阻塞 T2、T8 段 09、T9 |

**残留需 lead/backend 确认的小项（不阻塞落盘）**
- R-1（同人兼任冲突）：旧库可能存在标注者同时为裁定者（`uk_tdm_td_user` 冲突），Q-DB/BL 未单列处置；T7 preflight 出计数与清单，若 >0 需 lead 定“保留 `ANNOTATOR` 行/冲突裁定人入报告”（不静默双角色/不伪造）；若计数为 0 则无影响。
- R-2（可选加固）：backend BE-Q5 建议 `idempotency_records` 也仅授 `SELECT, INSERT`（收回 UPDATE/DELETE）；默认按 DB-Q3 #4 只对 `audit_logs`/`export_snapshots`/`exports` 收权，P3 前请 backend/lead 确认是否在 T12 一并写入（backend 表示不执行更新/删除）。
- R-3（样例来源）：TC-14a 示例路径 `documents/500` 与夹具 `documents #1` 不一致（qa GAP-008/K14）；db 侧以夹具映射 `documentId=#1` 为准，示例文档口径由 qa/lead 记录即可。

## 5 与其他 agent 的交接物

| 对象 | 我提供 | 我需要（不等则不阻塞） |
|---|---|---|
| team-lead | 每里程碑 SQL 摘要、验证结果（MySQL 版本）、未验证项、冲突/差异清单；已裁决口径落点（本 spec/plan） | **MySQL 测试实例凭据（BL-1 剩余环境项）**；统一提交；P2/P3 切库窗口协调（`DB_NAME=argument_annotator_v2` 与 backend 路由/审计改造同批，db 不改 `server/.env`）；R-1 若 preflight 计数 >0 的处置决定 |
| kernel-domain | 28 表全集 DDL（默认 27/启用 28）与约束/枚举取值（`stage/status`、4 值关系状态、`doc_state` 11 态、`tasks.status` 9 态、`audit_logs.result` 4 值、`idempotency_records`/`audit_logs`/`export_snapshots` 列与键逐字同附录 B）；种子固定 id（指南 `#1`、要素类型 1–12、关系类型 S/A/J/M/I=1–5、admin `#1`）；`dedup_key` 示例与悬空指针检查 SQL | `tasks.status`↔`doc_state` 投影表与 15 DocEvent 断言口径（T11）；RelationKeyPolicy `dedup_key` 规范样例（核对迁移重算一致性）；若发现列/枚举偏差先反馈 db 登记 |
| backend-modules | 测试库名/环境变量/启动与迁移命令约定（`database/README.md`）、种子与账号权限（admin `#1`/明文 `123456`/`can_export=0`；夹具 `test123456` 仅测试）、P3 应用账号授权脚本（`laas_app@localhost` 与 `@127.0.0.1`，`__APP_DB_PASSWORD__` 占位；`audit_logs`/`export_snapshots`/`exports` 仅 SELECT/INSERT）、`verify_migration.sql` 用法、旧 final 只读字段/legacy 识别（spec §5） | 确认 P3 对 `exports` 无需 UPDATE（否则 1142 需提前反馈）；确认 `idempotency_records` 是否按 BE-Q5 建议一并仅 SELECT/INSERT（R-2）；P2/P3 落地后按同批窗口联合验证；P3 切 `DB_USER=laas_app` |
| qa-verify | 夹具固定 id 清单与加载命令（`00_seed_base.sql` 含 `#8/#11/#12/#21/#31/#99`；A/A′/B/C 及各文件自包含）、`run_constraint_tests.py` 运行方式（唯一约束测试实现，`tests/db/constraints.test.js` 调用）、`database/README.md`、对账报告路径 `reports/reconciliation.md`、C 类夹具覆盖 TC-UC12 场景 | TC-UC12-01～17 的 DB 断言清单（T12 输入）；测试库 bootstrap 反馈与夹具缺口反馈；`#31` 由 `00_seed_base.sql` 提供后关闭 GAP-006/K13；`documents #1` 以夹具映射为准（GAP-008/K14） |
| docs-acceptance | P1 交付后的实际 DDL 文件名（`schema_v2.sql` 默认 27 表 / `schema_v2_optional_cache.sql` 启用 28）、迁移/对账报告路径、初始账号（admin `#1`，初始口令 `123456`，`can_export=0`；是否强改密归 frontend/docs 文案）、种子内容（v1.2、12 要素/5 关系类型）、夹具仅测试（口令 `test123456` 不写用户文档）、`*_legacy` 清单、已知限制 | 文档中若涉及表名/命令/版本要求的偏差反馈；引用实跑结论以 `database/reports/` 为准 |
| frontend-dev | 旧 final 只读字段清单与 legacy 识别（spec §5，前端只消费 HTTP DTO/不连库）；旧文书 UTF-16 样例（`00_seed_base.sql`+`a.sql` 的 `documents #1`/`propositions #1001`；`a_prime.sql` 的 `documents #2`/`propositions #1002` 代理对；预期 `slice` 结果记入 `database/README.md`；不另建脱敏 JSON 文件）；无新增视图/触发器 | 前端 charIndex 回归按 `database/README.md` 样例与 backend DTO 验收；若样例/字段有偏差反馈 db |

## 6 风险与应对

| 风险 | 影响 | 应对 |
|---|---|---|
| R1 本地 MySQL 凭据/实例未验证，误连旧库写操作 | 验证阻塞或污染基线 | 先只读连测试实例并记录版本；所有写脚本固定 `USE argument_annotator_v2*` 或经校验的 `_test` 库；旧库只读；P1 不切 app 库，P2 同批切 |
| R2 草稿空 `source_text` 多行触发 `uk_documents_hash` | 段 02 失败 | preflight 先统计；按 BL-2 排除至归档清单；不伪造哈希 |
| R3 非 final 个人关系无基线唯一命题集（G2） | 段 06 无法入库或伪造 FORM 集 | 按 BL-2/Q-DB-04 建 `SUPERSEDED` 基线条目（`revision_no` 递增）；verify 断言 FORM 集每文书 ≤1 |
| R4 `exports` 与 `chk_exp_kind` 冲突（G1） | 段 08 失败 | 按 BL-3 任务级形；迁移前校验非法组合数=0 |
| R5 `audit_logs.event_type` 无默认（G3） | 行丢失或 9 类追溯断裂 | 显式映射表 + 未匹配归档 `audit_logs_legacy` 计数；verify 断言旧行数=新行+归档；旧路由与切库同批（P2），strict 缺列 1364 |
| R6 旧命题索引 NULL/越界、端点 JSON 解析失败/重复 | 不可入库或静默丢行 | preflight 列行号；无法解析关系置 `PENDING_RELABEL/status_reason='LEGACY_MIGRATION'`；丢行必入归档表（`relations_legacy`/`adjudications_legacy`/`audit_logs_legacy`）与对账 |
| R7 理由 `CHAR_LENGTH` 与 UTF-16 码元差异（G6） | DB 与服务层长度口径不一致 | 迁移不重算理由；仅在报告中提示口径，服务层对齐交 backend |
| R8 迁移半途失败/重复执行 | 行列错乱 | 备份+分段事务+段尾行数 `SIGNAL`；新库整库重放验证幂等；不就地修补旧库 |
| R9 与 kernel/backend 命名或枚举漂移（脚本名、dedup_key、账号名） | 联调失败 | 以 `schema_v2.sql`/附录 B 为唯一真源；种子 id/枚举/命令写入交接物与 README；偏差登记交主 Agent 裁决 |
| R10 夹具缺 user `#31`（qa GAP-006/K13）或 `documents #1` 长度笔误（27 vs 33） | TC-UC12-07b/08 阻塞；前端 charIndex 断言失败 | `00_seed_base.sql` 固定补 `#31`（roles `['annotator','adjudicator']`、`test123456`）；`c_base.sql` 写 `#31` ANNOTATOR 脏数据成员行；`documents #1` `text_length_utf16=33`（=JS `source_text.length`）写夹具与 README |
| R11 旧库同人兼任冲突（uk_tdm_td_user） | 段 03 失败或丢行 | preflight 计数+清单；0 冲突直接迁移，>0 交 lead 按 R-1 决定，不伪造双角色 |
