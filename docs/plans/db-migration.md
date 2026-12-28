# db-migration 工作计划（数据库与迁移）

> 角色：项目级智能体 `db-migration`；依据：`.codebuddy/agents/db-migration.md`、`docs/specs/db-migration.md`；日期：2026-12-28。
> 修订记录（2026-12-28）：对齐 spec 修正——T1 可选缓存表 27/28 口径；T4 新增用例 12 项（①–⑫，⑬ 归 T9）；T5 夹具复用种子固定 id；T8 依赖补 T3/T6、`01_users` 改数据迁入、legacy 副本落目标库、`SIGNAL` 经临时存储过程；T9 对账公式补归档/草稿项；T12/交接改 TC-UC12-01～17；BL-4 按“旧 `adjudications` 无 `status` 列”改写；P1 可开工口径补 BL-1 凭据说明。
> 本轮只修订本角色两个文档（`docs/specs/db-migration.md` 与本文件），不改其他文件，不执行 git；后续改动由主 Agent 按 `db-migration: <摘要>` 统一提交。
> 路径缩写：`<基线>` = `docs/requirements/requirements-from-past-group-homework-and-class-sumarries`；`<设计>` = `<基线>/设计文档`；`D` = `<设计>/_debate/final_doc_text.txt`；`spec` = `docs/specs/db-migration.md`；`MYSQL` = 本机 `C:/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe`（8.4.9）。
> 原则：DDL 以附录 B（`D:774-952`）为唯一真源；只写 `database/`；测试一律指向独立测试库，不碰旧库 `argument_annotator` 的写操作。

## 1 可执行任务清单

| ID | 任务 | 涉及文件/目录（均在 `database/`） | 前置依赖 | 完成标准（可核验） |
|---|---|---|---|---|
| T1 | 目标 28 表 DDL 落地（表/列/键/约束名与附录 B 逐项一致，含种子） | 新建 `schema_v2.sql`（对照 `<设计>/_gen/_ddl_check.sql:32-207`、`D:774-952`）；`granularity_comparisons` 默认注释、开关启用 | 无（命名/COLLATE 用 BL-1 默认口径，裁决变了只改变量） | 空测试库执行 `MYSQL ... < database/schema_v2.sql` 返回 0；默认 27 表、启用可选缓存段后 28 表，`information_schema.tables/table_constraints/key_column_usage` 对照附录 B 0 差异；无 `FOREIGN_KEY_CHECKS=0`；`sql_mode` 含 `STRICT_TRANS_TABLES` |
| T2 | 种子数据：v1.2 指南版本、要素类型 12（旧 10 标签 + IS/Non）、关系类型 5（S/A/J/M/I）、admin 保留 | `schema_v2.sql` 末段（或 `seeds/seed_v1_2.sql`） | T1 | 断言 `guideline_versions`=1（id=#1，v1.2 PUBLISHED）、`guideline_element_types`=12（固定 id：1–6=GF/GM/SM/GM-M/IS/Non、7–12=其余旧标签；`annotation_enabled=1` 为 10、IS/Non 为 0）、`guideline_relation_types`=5（id 1–5=S/A/J/M/I）、admin 行在且 `can_export=0`；`fk_get_parent` 父行先插无报错 |
| T3 | 本地测试库与运行约定：库名、连接环境变量、执行命令 | 新建 `README.md`（环境变量 `MYSQL_HOST/PORT/USER/PASSWORD/DB`；测试库 `argument_annotator_v2_test`） | 无（凭据 BL-1） | 命令按 README 复制可执行；实际连接输出并记录 `SELECT VERSION()`、`@@sql_mode`；不硬编码路径/端口 3399 |
| T4 | 约束边界测试脚本（N1–N13 + spec §6 新增 12 项 ①–⑫；⑬ 悬空指针归 T9 对账脚本） | `fixtures/run_constraint_tests.py`（参考 `<设计>/_gen/_ddl_fixture_test.py:19-92`、`_debate/round6_ddl_execution.md:36-60`） | T1、T2、T3 | 每例断言实际错误码：1062/1452/3819/1265 或 0；N1–N13 与新增 12 项（①–⑫）全 PASS；单次运行独立库重置、不污染夹具 |
| T5 | 基线夹具 A/A′/B/C 拆分 | `fixtures/00_seed_base.sql`（夹具专用基础行，非指南种子）、`a.sql`、`a_prime.sql`、`b.sql`、`c_*.sql` | T1、T2 | 各基线在已加载种子的独立测试库（仅种子行、无业务数据）上单独加载返回 0；指南 #1、关系类型 1–5、要素类型 1–6 复用种子不重复 INSERT，夹具只插用户 #8/#11/#12/#21/#99 与文书/任务/结果集自有行；固定 id 与 spec §6 一致（指南 #1、task #88、task_document #42、成员 #11/#12/#21、用户 #8/#99）；A 含 v7/FORM#3/#101..#105/#31/#32/3 关系 7 端点/嵌套 #302；B 含 `diagram_layouts(ADJUDICATION_DRAFT,#55)`；C 含 task #87/#89/#43/#44 与 `expert_referrals` #71 各状态 |
| T6 | 备份与回滚脚本/说明 | 新建 `migrations/00_backup.sh`、`migrations/99_rollback.md`、`backup/`（gitignore 产物） | T3 | 迁移前生成 `backup/argument_annotator_<ts>.sql` 且非空；还原到临时库后旧 12 表行数与源一致；回滚文档含“DROP 目标库 / 还原备份”命令与演练结论 |
| T7 | 旧库只读预检与脏数据清单 | `migrations/00_preflight.sql`（纯 SELECT）、输出留档 `reports/preflight_<ts>.txt` | 无（只读，可先对样本库跑） | 输出且计数明确：草稿/空 `source_text` 行数、同人兼任标注者+裁定者冲突、旧命题索引 NULL/越界、关系端点 <2/未知引用/重复 dedup、旧 final 计数、`exports.format/created_by` NULL、`audit_logs.action` 去重表、孤儿引用；0 项标 OK |
| T8 | 分段迁移脚本 01–10 + `run_all.sql`（`MYSQL ... < run_all.sql` 一次跑通） | `migrations/01_users.sql`（迁入 users 数据，目标表已含 `can_export`）→ `02_docs_tasks.sql`（1:1:1）→ `03_members.sql` → `04_props.sql`（个人命题版+命题）→ `05_legacy_final.sql`（唯一集/唯一命题/映射/修订/快照）→ `06_relations.sql`（关系+端点/PENDING_RELABEL）→ `07_adjudications.sql` → `08_exports.sql` → `09_audit_logs.sql` → `10_legacy_tables.sql`（目标库 `labels_legacy`、`teaching_practices_legacy` 复制旧表原行，旧库不改动） | T1、T2、T3、T6、T7；段 02/04/05/06/07/08/09 口径依赖 BL-2～BL-5，段 01/03/10 可先做 | 每段独立可重入（二次执行 0 新增、0 报错）；段尾行数校验失败经临时存储过程 `SIGNAL` 中断；`run_all.sql` 在旧库副本→新库跑通 |
| T9 | 对账 SQL 与报告 | `migrations/verify_migration.sql`（输出 `item/old_cnt/new_cnt/diff/status`） | T8 | spec §5 全部对账项 `diff=0`：旧 tasks=新 tasks=新 documents=新 task_documents+归档草稿；status 分布；users；labels 10 行=启用要素 10 行；成员冲突清单；命题行数+抽样 SHA2；旧 final=FORMED 命题集=FORMED 关系集=快照；relations 状态和+归档=旧行数；adjudications、exports 按旧 id 对齐；audit_logs 按旧 id：旧行数=新行数+`audit_logs_legacy` 归档；悬空指针 0 |
| T10 | 幂等重跑与回滚演练报告 | 新建 `reports/reconciliation.md` | T8、T9 | 清空目标库重放 DDL+迁移两次行数与抽样哈希一致；二次执行不新增行；回滚演练后重建成功；报告记录 MySQL 版本、每段行数、对账输出、未验证项 |
| T11 | （P2）状态投影一致性对账 SQL：`doc_state`（11 态）↔ `tasks.status`（9 态）15 DocEvent 投影；`ADJUDICATED/EXPORTED` 必有活动关系集与快照 | 新建 `migrations/checks_p2.sql` | T8、T9；kernel-domain/backend-modules P2 状态机落地 | 不一致查询 0 行；旧 12 表只读归档仍在；基线 A′/B 在 P2 合法状态流下复跑 PASS |
| T12 | （P3）应用账号授权脚本与 TC-UC12 所需 C 类夹具 | 新建 `grants/app_account_grants.sql`、`fixtures/c_tc_uc12_*.sql` | T5、T11；应用账号名与 host 待 backend-modules 确认 | 应用账号对 `audit_logs`/`export_snapshots` 仅 SELECT/INSERT，实测 UPDATE/DELETE 返回 1142；`exports.file_path/download_url` 受控路径核对；BR-82 修订正向写入夹具 PASS；TC-UC12-01～17 DB 断言逐条可复现 |
| T13 | （P4）教学物理表 `teaching_*` DDL（附录 B 外，按 RID-F6-01～20）与 `granularity_comparisons` 启用段 | 新建 `teaching_schema.sql`、开关脚本段 | T12；P4 需求定稿 | 教学表与生产结果表零外键交叉（查 `information_schema.key_column_usage`）；独立加载返回 0；开关启用 28 表 / 禁用 27 表 |

## 2 分期与顺序（对齐设计 §8.1 表 8-1 与 spec §4）

| 分期 | 任务 | 现在可动手 / 等待 |
|---|---|---|
| **P0 本轮** | 本计划文件 | 已完成（仅写 `docs/plans/db-migration.md`） |
| **P1-a 数据模型** | T1→T2→T3→T4 | **现在即可先落盘**：按 BL 默认口径写脚本、不依赖裁决；T1/T3/T4 实跑待 BL-1 凭据，到位即跑并记录版本 |
| **P1-b 夹具与预检** | T5→T6→T7 | **现在即可先落盘**：T5 依赖 T1/T2（含种子的测试库）；T7 纯只读 SQL 可先写后跑；T6 备份与还原演练需测试实例凭据（BL-1） |
| **P1-c 迁移与对账** | T8→T9→T10 | 段 01/03/10 先写；段 02/04/05/06/07/08/09 等 BL-2～BL-5 口径（用默认值可先写、裁决后只改参数） |
| **P2 状态机与服务层** | T11 | 等 kernel-domain/backend-modules P2 落地口径；DB 不增表 |
| **P3 硬校验/权限/快照/导出** | T12 | 等应用账号约定（backend-modules 确认）与 backend P3；DB 不增表 |
| **P4 教学支持** | T13 | 等 P4 需求定稿；独立物理表，零外键交叉 |

**P1 迁移顺序与对账点**：preflight（T7）→ backup（T6）→ DDL+种子（T1/T2）→ 01 users（对账 users）→ 02 1:1:1（对账 tasks=documents=task_documents+归档草稿，status 分布）→ 03 members（对账去重差异清单）→ 04 props（对账命题行数+哈希）→ 05 legacy final（对账旧 final=FORM 集=快照）→ 06 relations（对账状态和+归档=旧行数）→ 07 adjudications（对账 legacy 行+归档）→ 08 exports（对账旧行数=新 exports 行数）→ 09 audit（对账按旧 id：旧行数=新行数+归档）→ 10 目标库 legacy 副本（旧库不改动；旧行数保留）→ 11 `verify_migration.sql` 全项 0 差异。
失败回滚：新库策略下 `DROP DATABASE argument_annotator_v2` 后重放；旧库只还原备份。旧库 `argument_annotator` 全程只读保留一阶段。

## 3 里程碑与提交节奏（提交由主 Agent 执行，仅 stage `database/` 本角色文件）

| 里程碑 | 包含任务 | 阶段产出 | 提交信息格式 |
|---|---|---|---|
| M0 | — | 本计划 | `db-migration: 新增工作计划` |
| M1（P1-a） | T1–T4 | `schema_v2.sql`、`README.md`、`run_constraint_tests.py` | `db-migration: 落地28表DDL种子与约束边界测试` |
| M2（P1-b） | T5–T7 | 基线夹具、备份回滚、preflight | `db-migration: 新增基线夹具备份回滚与旧库预检` |
| M3（P1-c） | T8–T10 | 分段迁移、`verify_migration.sql`、对账报告 | `db-migration: 新增旧库迁移脚本与对账验证` |
| M4（P2） | T11 | `checks_p2.sql` | `db-migration: 增加P2状态投影对账SQL` |
| M5（P3） | T12 | 授权脚本、TC-UC12 夹具 | `db-migration: 增加应用账号授权与P3夹具` |
| M6（P4） | T13 | `teaching_schema.sql`、可选缓存开关 | `db-migration: 新增P4教学物理表DDL` |

每个里程碑验证未通过不提交；汇报含执行的 SQL 摘要、MySQL 版本与验证结果、未验证项；不 amend/rebase/push，不带入他人改动。

## 4 阻塞项与需先拍板的问题（≤5 条）

| 编号 | 问题 | 阻塞范围 | 建议默认口径 |
|---|---|---|---|
| BL-1 | Q-DB-01 目标库/文件名 + 本机测试实例凭据（`mysql` 不在 PATH，3306 有监听但 root 密码未验证） | T1 命名与实跑、T3/T4/T6/T8–T10 实跑 | 新建 `argument_annotator_v2`，测试库 `argument_annotator_v2_test`，脚本 `database/schema_v2.sql` 与 `migrations/`、`fixtures/` 按 spec §1；由主 Agent/用户提供本地 8.4.9 root 凭据（或专用测试账号），不写死进脚本 |
| BL-2 | Q-DB-05 草稿（`is_created=0` / `source_text=''`）去留 + Q-DB-04/G2 非 final 个人关系无基线命题集 | T8 段 02、04、05、06 | 草稿不进 `documents` 数据池，仅入 preflight 与对账“归档草稿”清单（旧库保留）；非 final 个人关系按 Q-DB-04 推荐：为每个所需版本建 `status='SUPERSEDED'` 基线唯一命题集（不占 FORM 唯一键），保留个人关系可查 |
| BL-3 | Q-DB-02/G1 旧 `exports` 迁移形态与 `chk_exp_kind` 互斥 | T8 段 08、T9 | 任务级形：`task_document_id/snapshot_id=NULL`、`manifest_json={"snapshot_ids":[...],"legacy":true}`、`file_path='legacy/<旧id>'` 占位、缺 `created_by` 回退 admin、`format` 规范为 `JSON/EXCEL/SVG`、`guideline_version_id=#1` |
| BL-4 | Q-DB-03 旧 `adjudications` 落 1 行还是 2 行（旧表无 `status` 列） | T8 段 07、T9 | 拆 2 行均 `SUBMITTED`：PROPOSITION 行填 `unique_proposition_set_id`；RELATION 行两者均填；`legacy_decisions_json` 共享、`round_no=1`；旧行 `final_annotation_version_id` 为空或无法解析（无法满足 `chk_adj_submitted`）时整条归档 `adjudications_legacy` 并计数，不伪造 `SUBMITTED` |
| BL-5 | Q-DB-06 `audit_logs` 映射与 admin `can_export` + Q-DB-07 COLLATE/`*_legacy` 命名/G8 | T2、T8 段 09、T9 | 段 09 维护显式 `action→event_type`（覆盖 9 类 + ACCESS_DENIED），未匹配行归档 `audit_logs_legacy` 并计数（旧行数=新行+归档）；admin `can_export=0`；目标脚本显式 `COLLATE=utf8mb4_unicode_ci`；旧表备份统一 `*_legacy`；G8 修订复合外键暂不做（登记待定增强） |

## 5 与其他 agent 的交接物

| 对象 | 我提供 | 我需要（不等则不阻塞） |
|---|---|---|
| team-lead | 每里程碑 SQL 摘要、验证结果（MySQL 版本）、未验证项、冲突/差异清单 | BL-1～BL-5 裁决与测试库凭据；统一提交 |
| kernel-domain | 28 表 DDL 与约束/枚举取值（`stage/status`、4 值关系状态、`doc_state` 11 态、`tasks.status` 9 态、`audit_logs.result` 4 值）；种子 id（指南 #1、要素类型 id、关系类型 S/A/J/M/I=1–5）；`dedup_key` 示例与悬空指针检查 SQL | `tasks.status`↔`doc_state` 投影表与 15 DocEvent 断言口径（T11）；RelationKeyPolicy `dedup_key` 规范样例（核对迁移重算一致性） |
| backend-modules | 测试库名/环境变量/启动与迁移命令约定（`database/README.md`）、种子与账号权限、P3 应用账号授权脚本、`verify_migration.sql` 用法 | P3 应用账号名与 host 约定（T12）、`server/.env` 由 backend 切换 `DB_NAME`、期望的字符集/collation 与连接参数、P2/P3 落地后的对账断言口径 |
| qa-verify | 夹具固定 id 清单与加载命令、`run_constraint_tests.py` 运行方式、对账报告路径、C 类夹具覆盖的 TC-UC12 场景 | TC-UC12-01～17 的 DB 断言清单（T12 输入） |
| docs-acceptance | P1 交付后的实际 DDL 文件名、迁移/对账报告路径、初始账号与种子说明（其 T6 输入） | 文档中若涉及表名/命令/版本要求的偏差反馈 |

## 6 风险与应对

| 风险 | 影响 | 应对 |
|---|---|---|
| R1 本地 MySQL 凭据/实例未验证，误连旧库写操作 | 验证阻塞或污染基线 | 先只读连测试实例并记录版本；所有写脚本固定 `USE argument_annotator_v2*`；旧库只读 |
| R2 草稿空 `source_text` 多行触发 `uk_documents_hash` | 段 02 失败 | preflight 先统计；按 BL-2 默认排除至归档清单；不伪造哈希 |
| R3 非 final 个人关系无基线唯一命题集（G2） | 段 06 无法入库或伪造 FORM 集 | 按 BL-2 建 `SUPERSEDED` 基线条目；verify 断言 FORM 集每文书 ≤1 |
| R4 `exports` 与 `chk_exp_kind` 冲突（G1） | 段 08 失败 | 按 BL-3 任务级形；迁移前校验非法组合数=0 |
| R5 `audit_logs.event_type` 无默认（G3） | 行丢失或 9 类追溯断裂 | 显式映射表 + 未匹配归档计数；verify 断言旧行数=新行+归档 |
| R6 旧命题索引 NULL/越界、端点 JSON 解析失败/重复 | 不可入库或静默丢行 | preflight 列行号；无法解析关系置 `PENDING_RELABEL/status_reason='LEGACY_MIGRATION'`；丢行必入归档表与对账 |
| R7 理由 `CHAR_LENGTH` 与 UTF-16 码元差异（G6） | DB 与服务层长度口径不一致 | 迁移不重算理由；仅在报告中提示口径，服务层对齐交 backend |
| R8 迁移半途失败/重复执行 | 行列错乱 | 备份+分段事务+段尾行数 `SIGNAL`；新库整库重放验证幂等；不就地修补旧库 |
| R9 与 kernel/backend 命名或枚举漂移（如脚本名、dedup_key、账号名） | 联调失败 | 以 DDL 为唯一真源；种子 id/枚举/命令写入交接物；偏差登记交主 Agent 裁决 |
