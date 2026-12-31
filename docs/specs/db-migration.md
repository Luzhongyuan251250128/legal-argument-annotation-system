# db-migration 工作 spec（数据库与迁移）

> 角色：项目级智能体 `db-migration`；约束来源：`.codebuddy/agents/db-migration.md`；日期：2026-12-28。
> 修订记录（2026-12-31，r5，P4/T13 交付与实跑——教学物理表 + 可选缓存核对 + 授权更新）：
> ① 新增 `database/teaching_schema.sql`（15 张 `teaching_*` 独立物理表，附录 B 28 表之外，`CREATE TABLE IF NOT EXISTS` 幂等、无视图/触发器/存储过程/种子；表间 22 个内部 FK、**与生产表零 FK 交叉**，仅落“逻辑引用”列）；表名沿用设计 `round3_R2` 教学子域命名（`teaching_exercises`/`teaching_exercise_items`/`teaching_publications`/`teaching_result_sets`/`teaching_propositions`/`teaching_relations`/`teaching_relation_endpoints`/`teaching_comparisons`/`teaching_diff_items`/`teaching_layouts`）+ 最小补充 `teaching_classes`/`teaching_class_members`/`teaching_knowledge_points`/`teaching_item_knowledge_points`/`teaching_reviews`。**口径假设已列（设计未冻结逐表 DDL，按 RID-F6-01～20 最小集）：** 标准答案/学生作答同表 `teaching_result_sets(result_kind)`、生效标准答案靠生成列 `effective_flag` 唯一兜底；机器不产出分数（`teacher_score/grade` 仅在 `teaching_comparisons`/`teaching_reviews`）；`diff_type` 7 值（`MISSING`/`EXTRA`/`PROPOSITION_BOUNDARY`/`PROPOSITION_LABEL`/`RELATION_TYPE`/`RELATION_DIRECTION`/`RELATION_NESTING`）；`teaching_exercises.class_id` 单班归属（与 backend §2.2(g) 一致）；站内通知消息表不属本脚本（kernel/notify，D:170）。② `database/schema_v2_optional_cache.sql` **未改**（与 `schema_v2.sql` 注释块逐字一致；无 `IF NOT EXISTS`，重复执行 1050 属预期）；shard 实测 27→28（附录 B 口径）、`teaching_*` 不计入 27/28、含教学表总数 42（27+15）/43（28+15）/目标库迁移后 47（27+15+5 legacy）；**统计教学表须排除 `%_legacy`**（`teaching_practices_legacy` 亦以 `teaching_` 开头）。③ `database/grants/app_account_grants.sql` 新增 §4：15 张 `teaching_*` 逐表 `SELECT,INSERT,UPDATE,DELETE`（两 host；spec §4 P4 行未设只增/只读表 → 常规 CRUD）；原可选块顺延为 §5 并增 §5.2 教学表可选收紧（默认注释）；**执行前须已加载 `teaching_schema.sql`（否则 1146）**；P3 三张只增表权限、`*_legacy` 零权限、`__APP_DB_PASSWORD__` 占位均不变。④ 实跑（本机 MySQL 服务端 26.7.0 / 客户端 8.4.9；shard `argument_annotator_v2_dbwork_test`，**未触碰 `argument_annotator_v2_test`**）：`schema_v2`→`teaching_schema` 27→42、重复加载 rc=0、反向/独立加载 15→42、+可选缓存 43（附录 B 28）、零跨表 FK 0、15 表 22 FK/24 UNIQUE/24 CHECK、全部 InnoDB+`utf8mb4_unicode_ci`、视图/触发器/routines 0；24 例约束探针（事务内 `ROLLBACK`）符合预期；目标库 `argument_annotator_v2` additive 32→47 且既有数据不变（`users=7/tasks=4/documents=4/audit_logs=3/teaching_practices_legacy=2`）；授权脚本 3 次 rc=0、每 host `TABLE_PRIVILEGES` 162 行/42 表、`SHOW GRANTS` 43 行、教学表 CRUD 全通、P3 三张只增表 UPDATE/DELETE 6 条仍 1142、`*_legacy`/旧库 1142、其他 19 账号 grants diff 空。详见 `database/reports/p4_teaching_schema.md` 与 `database/README.md` §12。
> 修订记录（2026-12-31，r4，P3/T12 交付与实跑）：
> ① 交付 `database/grants/app_account_grants.sql`：`'laas_app'@'localhost'` 与 `'laas_app'@'127.0.0.1'` 建号（口令占位 `__APP_DB_PASSWORD__` 保留在脚本内），**逐表 GRANT** 落地 24 张常规表 `SELECT,INSERT,UPDATE,DELETE` + 3 张只增表 `audit_logs`/`export_snapshots`/`exports` 仅 `SELECT,INSERT`；不做 schema 级通配授权（MySQL 无表级 deny，schema 级 GRANT 后表级 REVOKE 无效），不授 DDL/GRANT/FILE/SUPER、不授旧库 `argument_annotator`、不改 root/`laas_dev`；可选块（`granularity_comparisons`、`*_legacy` 只读、R-2 `idempotency_records` 收紧、口令轮换、回滚）默认注释。
> ② 交付 `database/fixtures/c_tc_uc12_{final,revision,role_cycle,empty_relations}.sql`（**自包含终态/前态**夹具，加载顺序 `schema_v2.sql → 00_seed_base.sql → 仅再加载其一`，不叠加 `a/a_prime/b/c_base`）；固定 id：`unique_relation_sets #701`（最终）/`#702`（修订）、`unique_relations #711–#713`、`export_snapshots #901`、`unique_proposition_sets #3/#4`、`unique_propositions #201–#205`（修订）、`idempotency_records K1/K7`；`b.sql`/`c_base.sql` 头注释同步（`c_base.sql` 原写“P3 夹具在本文件之上追加”已改为“单独加载”以免口径矛盾）。
> ③ 实跑（本机 MySQL 服务端 26.7.0、客户端 8.4.9、shard 库 `argument_annotator_v2_dbwork_test`，未触碰 `argument_annotator_v2_test`）：四个夹具逐一加载 0 报错，关键 id/状态断言符合；`checks_p2.sql` 在四个夹具上 A/B/C 与 S01–S03 全 0，仅 `D02`/`S04`=5（`NOTE`）。授权脚本**静态核对通过**（27 表全覆盖、仅 3 张受限表）；2026-12-31 经 lead 授权本地 `root@localhost` 补跑**建号 + 权限矩阵全部通过**：连续 3 次执行 rc=0（幂等）、两 host 账号建立、每账号 `TABLE_PRIVILEGES` 102 行/27 表（24×4+3×2，`SUM(UPDATE|DELETE)=48`）、`SCHEMA_PRIVILEGES` 0 行、`USER_PRIVILEGES` 仅 `USAGE`、常规表 4 种 DML 通过、`audit_logs`/`export_snapshots`/`exports` 的 UPDATE/DELETE **6 条全部 1142**、`argument_annotator`/`lab6`/`northwind`/`argument_annotator_v2_test` 均 1142（`USE argument_annotator` 1044）、`CREATE TABLE`/`DROP TABLE`/`GRANT`/`CREATE DATABASE`/`CREATE USER` 分别 1142/1142/1142/1044/1227、事务内真实写入+`ROLLBACK` 无残留、其他 19 个账号 `SHOW GRANTS` 快照 diff 为空。
> ④ lead 2026-12-31 裁决已落：**R-2**——`idempotency_records` 在 P3 保持常规表权限（不收紧，脚本 §4.2 留作 P4/后续可选项）；**`*_legacy` 保持零权限**（不授 `SELECT`，§4.3 备用）；**修订终态唯一关系集沿用 `#702`**（与 qa `ids.js` 的 `REVISION_UNIQUE_RELATION_SET_ID=702` 及本 spec §6.3 一致；设计表 7-1 TC-UC12-13 ④ 的 `#701` 属待回写文案，由 docs（T8）对齐，夹具不改）；**qa loader**——保持自包含终态口径（`00_seed_base.sql` + 单个 `c_tc_uc12_<variant>.sql`，不叠加基线），由 lead 转告 qa 改 `tests/db/fixtures.js`，db 不改 `tests/`；**认证插件**保持服务端默认（`caching_sha2_password`，`mysql2` 可用）；**占位哈希**口径保留（qa 以参数化 `applySql` 覆写或串行 HTTP 前置）。详见 `database/reports/p3_grants_fixtures.md`。
> 修订记录（2026-12-31，r3）：按 team-lead 2026-12-31 裁决与 P1 实跑复核修正——① **R-DB-01**：`propositions #1001` 由 `[4,12)` 固定为 **`[4,13)`**（`slice(4,13)==='，被告应当支付欠款'`；原 `[4,12)` 仅 8 个 UTF-16 码元、与 9 字期望串数学上不可能同时成立），`documents #1` 仍为 33 码元，夹具与 `database/README.md` 同步；② 新增 `database/fixtures/legacy-docs.sample.json`（FE-Q4/DB-Q4 旧文书回归样例：普通多段 / 含代理对 / 含连续空行与连续空格 3 份，字段 `documentId/docCode/title/sourceText/textLengthUtf16/reasonStart/reasonEnd/propositions/relations/taskId/taskDocumentId/docState` + `knownDrift`），其 UTF-16 切片回环校验纳入 `run_constraint_tests.py` 的 `JSON-0..JSON-3`（约束测试合计 55 例）；③ P1 实跑记录：MySQL 26.7.0（客户端 8.4.9，`sql_mode` 含 `STRICT_TRANS_TABLES`）、默认 27 / 启用 28 表、与附录 B `information_schema` 逐项 0 差异（唯一差异为按 Q-DB-07 显式 `utf8mb4_unicode_ci`）、对账 46 项全 `OK`、迁移二次执行 0 新增、清库重放两轮计数与抽样 SHA2 一致、备份还原 `RESTORE_VERIFY_OK`；④ 环境差异登记：本机 MySQL 26.7.0 上 **ENUM 且 NOT NULL 无默认值**列（如 `audit_logs.event_type`）缺列**不报 1364**而静默取枚举首值 `GUIDELINE`（非 ENUM 列仍报 1364，显式 NULL 报 1048，非法枚举值报 1265，已固化为 `REF-1364/1364b/1048/1265`）、`MD5()` 已移除（抽样统一 `SHA2(...,256)`）、旧库表排序规则为 `utf8mb4_0900_ai_ci`（跨库比较需显式 `COLLATE`）。
> 修订记录（2026-12-28，r2）：按已裁决口径（用户已接受全部建议默认口径：Q-DB-01～07、G1～G9、BL-1～BL-5）与六份跨智能体答复（`docs/decisions/answers/{db-migration,qa-verify,backend-modules,kernel-domain,frontend-dev,docs-acceptance}.md`）更新并完整复核：落定目标库 `argument_annotator_v2`、唯一 DDL `database/schema_v2.sql`（默认 27 表，启用 `database/schema_v2_optional_cache.sql` 后 28 表）、测试库统一 `argument_annotator_v2_test`（`TEST_DB_NAME` 默认）、`database/fixtures/` 独占夹具/约束用例与 `tests/db/` 门禁/适配/生命周期分工、`laas_app@localhost/@127.0.0.1` 授权脚本、种子固定 id、旧数据只读展示字段（DB-Q4）、`audit_logs` 旧路由同批切换、P1 不切库/P2 切 v2 时序；复核修正：DB-Q4 样例 `documents #1` 的 `text_length_utf16`（答文 27 与文本 UTF-16 实际长度 33 不一致，按 `source_text.length` 实数 33 落夹具）、夹具复用种子要素类型 1–12（非仅 1–6）、可选缓存表独立开关文件、旧 `schema.sql` 行号（286 行）等；并按 lead/qa GAP-006/K13 在 `00_seed_base.sql` 补入固定 user `#31`（`roles=['annotator','adjudicator']`、口令同夹具 `test123456`）与 `c_base.sql` 兼任脏数据约定。MySQL 实例凭据仍待用户提供，实跑类验收保留待环境。
> 修订记录（2026-12-28，r1）：校正目标新增表计数、G7 命名、`finalVersion.js` 行号等事实引用；澄清夹具与种子衔接、旧库只读与 `*_legacy` 落在目标库、拆行主键对齐、对账公式（归档项/草稿项/audit）、TC 范围（01～17）、可选缓存表 27/28 口径；补充路径缩写。
> 路径缩写：`_debate/...`、`_gen/...` 相对 `docs/requirements/requirements-from-past-group-homework-and-class-sumarries/设计文档/`；`需求/`、`用例/` 相对 `docs/requirements/requirements-from-past-group-homework-and-class-sumarries/`；`D` = `_debate/final_doc_text.txt`；`database/`、`server/` 相对仓库根。
> 范围：本 spec 只定义本角色工作口径，不含 DDL / 迁移脚本 / 夹具代码；本轮仅改本 spec 与 plan，不改其他文件，不执行 git。

## 1 角色与职责边界

**负责（唯一写入范围）**
- `database/`：`schema_v2.sql`（默认 27 表 DDL + 唯一一份种子）、`schema_v2_optional_cache.sql`、旧 12 张表 → 目标库迁移脚本、备份/回滚、对账查询、测试夹具与约束边界测试、P3 授权脚本、P4 教学表 DDL。
- 仅本地/测试库验证，并记录实际 MySQL 版本与执行结果；破坏性操作前必须备份并给出回滚方法。
- 不建视图/触发器/存储过程、不加附录 B 之外的自定义列（DB-Q4 #9、DB-Q5 #1）；`labels_legacy`、`teaching_practices_legacy`、`relations_legacy`、`adjudications_legacy`、`audit_logs_legacy` 等 `*_legacy` 归档表不属附录 B 28 表、不在 `schema_v2.sql` 内，只由迁移段/归档逻辑在目标库创建（DB-Q1 #3）。

**不负责（只报告，不修改）**
- `server/`、`frontend/`、`docs/` 正文；旧接口 410、服务层校验、`server/.env` 切换由 backend/主 Agent 负责。
- 不改写附录 B 契约；G1～G9 已按已裁决口径落地，后续发现新矛盾/缺口只报告并标“待裁决”（见 §3.3、§7）。
- 本轮：不写任何 SQL、不执行 mysql、不执行 git（统一由主 Agent 提交）。

**已裁决文件布局（DB-Q1，2026-12-28 确认；以下路径均在 `database/` 下）**
- `schema_v2.sql`：唯一目标 DDL+种子；文件头 `CREATE DATABASE IF NOT EXISTS argument_annotator_v2 DEFAULT CHARACTER SET utf8mb4 DEFAULT COLLATE utf8mb4_unicode_ci; USE argument_annotator_v2;`，其后按附录 B 依赖顺序建表（默认 27 张，`granularity_comparisons` 在文件末以注释块保留原文、不执行），末段唯一一份种子（§6.3）。不使用 `SET FOREIGN_KEY_CHECKS=0`，不含 `DROP DATABASE`；测试引导对字面量 `argument_annotator_v2` 全文替换为当前测试库名（文件内不出现 `argument_annotator_v2_test` 字样，避免二次替换）。
- `schema_v2_optional_cache.sql`：仅含 `CREATE TABLE granularity_comparisons`（与注释块原文一致），在 `schema_v2.sql` 之后执行即 28 表（P4 启用）。
- `README.md`：环境变量、执行命令、固定 id、夹具口令、切片样例（含预期 slice 结果）、执行顺序。
- `migrations/`：`run_all.sql`、`00_preflight.sql`、`00_backup.sh`、`99_rollback.md`、`01_users.sql`、`02_docs_tasks.sql`、`03_members.sql`、`04_props.sql`、`05_legacy_final.sql`、`06_relations.sql`、`07_adjudications.sql`、`08_exports.sql`、`09_audit_logs.sql`、`10_legacy_tables.sql`、`verify_migration.sql`、`checks_p2.sql`、`checks_p2_selftest.sql`。
- `fixtures/`：`00_seed_base.sql`、`a.sql`、`a_prime.sql`、`b.sql`、`c_base.sql`、`c_tc_uc12_*.sql`（P3）、`run_constraint_tests.py`、`legacy-docs.sample.json`（FE-Q4/DB-Q4 旧文书回归样例，纯 JSON、不写库）。
- `grants/app_account_grants.sql`（P3）；`teaching_schema.sql`（P4）。
- `reports/`、`backup/`：运行产物、不进 git；旧 `schema.sql`、旧 `reset.sql` 保持历史基线不改。

## 2 依据与关键口径

| 依据 | 位置（已核对） | 对数据库的约束 |
|---|---|---|
| 已确认决策 D1–D4 | `_debate/final_doc_text.txt:13` | D2 四阶段流程；D3 数据池与多文书任务；D4 现状基线 + 分期改造 |
| 现状盘点与差距 | 同文件 `:119-140`（表 2-1/2-2） | 旧库 12 表：`schema.sql:27-253`；缺口：任务-文书、指南版本、关系端点拆表、四阶段、快照、兼任/审计 |
| 目标数据模型 | `:378-396`（表 5-5，主文 15 表） | 结果集四类表 + `export_snapshots` + `adjudication_items` |
| 核心表与约束 | `:489-496`（6.6）、`:509-517`（6.7 BR-82） | 枚举/列名以附录 B 为唯一真源（`:490`）；生成列唯一兜底；复合外键；MySQL 8.0.16+，8.4.9 实测通过（`:496`） |
| 横切口径 | `:605-613`（6.8.2–6.8.4） | `audit_logs` 只增不改、`idempotency_records` 唯一键、字符索引 UTF-16 码元闭开区间 `[start,end)`，禁 `CHAR_LENGTH/SUBSTRING` 算索引 |
| 旧接口与迁移 | `:630-638`（6.9 表 6-7） | tasks 1:1:1 拆、labels→v1.2 种子、旧 final→唯一集+快照（`legacy:true`）、`labels_legacy`、`teaching_practices` 更名 legacy、迁移对账报告 |
| 验证场景 | `:657-693`（表 7-0/7-1） | 基线 A/A′/B/C 与 TC 的 DB 断言 |
| 分期路线 | `:727-733`（8.1） | P1 先数据模型 + 迁移对账；P4 教学表独立 |
| 附录 A/B | `:754-769`、`:771-952`（DDL `:774-952`）、`:953-958` | 28 表全集 = 15 核心 + 12 业务 + 1 可选缓存；`schema_v2.sql` 默认建 27，可选缓存启用后 28 |
| ADR | `:244-247`（ADR-03）、`:253-256`（ADR-04） | 旧 tasks 1:1:1 迁移；`source_hash` 全局唯一；任务 9 态/文书 11 态为投影 |
| 需求口径 | `需求/00_SRS决策记录.md:19`（D10）；`用例/05_需求冲突与默认口径.md:12,21,24,28-29`（Q-04、D-02、D-05、D-09、D-10） | 字符索引 UTF-16；旧 final 不可续裁/重开（Q-04）；理由≥10 字；IS/Non 不设标注入口 |
| 已裁决口径 | `docs/decisions/answers/{db-migration,qa-verify,backend-modules,kernel-domain,frontend-dev,docs-acceptance}.md`（2026-12-28 用户已接受默认口径） | 库/文件/布局（DB-Q1）、fixtures 与 `tests/db` 分工（DB-Q2）、backend 契约与 `laas_app`（DB-Q3）、旧数据只读字段（DB-Q4）、列/键逐字确认（DB-Q5）；P1 不切库/P2 切 v2、`audit_logs` 同批切换 |
| DDL 实跑 | `_gen/_ddl_check.sql:32-207`（28 个 CREATE TABLE）、`_gen/_ddl_fixture_test.py:19-92`、`_debate/round6_ddl_execution.md:10-60` | 22 条正向夹具 + 16 项边界（N1–N13）PASS；`_debate/round7_R5_复核.md:4` 确认附录 B 与 `_ddl_check.sql` 表集合/顺序一致 |
| 旧库脚本 | `database/schema.sql:15-286`、`database/reset.sql:1-9`、`server/db.js:3-14` | 旧库 `argument_annotator`，`utf8mb4_unicode_ci`（`schema.sql:20`），`server/db.js` 读 `DB_NAME`；迁移后 `server/db.js` 由 backend 补默认 `argument_annotator_v2`（DB-Q3 #3） |

**关键口径（硬约束）**
1. 主键/外键一律 `BIGINT UNSIGNED`；`InnoDB`、`utf8mb4` + 显式 `COLLATE=utf8mb4_unicode_ci`；MySQL 8.0.16+（CHECK、STORED 生成列、复合外键、函数唯一键生效）；`sql_mode` 含 `STRICT_TRANS_TABLES`。
2. 字符索引：列 `INT UNSIGNED`，UTF-16 码元闭开区间 `[start,end)`，`chk_documents_reason` / `chk_prop_range` / `chk_up_range` 要求 `end > start`（另有 `<= text_length_utf16` 上界口径）；禁止用 `CHAR_LENGTH/SUBSTRING` 计算索引。`CHAR_LENGTH(TRIM(...))` 仅用于理由字数（`D:875,905,913,956` 已注释）。
3. 关系类型限 `S/A/M/J/I`（`chk_rel_type_code`、`chk_ur_type_code`、`chk_grt_code`）；元数/有序元数据在 `guideline_relation_types`。
4. 状态枚举大小写冻结：`annotation_versions.stage/status`、`relations.status` 4 值、`task_documents.doc_state` 11 值、`tasks.status` 9 态、`audit_logs.result` 4 值（`D:800,858,793,941`）。
5. 唯一兜底：`uk_ups_formed/uk_urs_formed (task_document_id, formed_flag)`、`uk_rel_active_dedup (annotation_version_id, active_dedup_key)`、`uk_tdm_one_adjudicator (task_document_id, adjudicator_slot)`、`uk_snap_urs (unique_relation_set_id)`、`uk_idem_scope (scope, scope_key, idem_key)`。
6. 类型复合外键：`propositions/unique_propositions` 以 `(guideline_version_id, *_type_id)` → `guideline_element_types(guideline_version_id, id)`；`relation_endpoints.proposition_id` 指向 `unique_propositions(id, unique_proposition_set_id)` 而非个人命题（N2 已验 1452）。
7. 唯一表结构真源：`database/schema_v2.sql`（默认 27 表；追加 `database/schema_v2_optional_cache.sql` 后 28 表）；无附录 B 之外自定义列（不加 `legacy/is_legacy/expires_at/level/message` 等）；不建视图/触发器/存储过程；表/列注释保持附录 B 语义（DB-Q4 #9、DB-Q5 #1）。
8. 旧 final 只读展示以 DB-Q4 为准：`reason_text` 不落库（由 `source_text.slice(reason_start,reason_end)` 派生）；`text_length_utf16 = source_text.length`（UTF-16 码元）；legacy 识别不加列、不建触发器（用 `snapshot_json->>'$.legacy'=true` 或 `adjudications.legacy_decisions_json IS NOT NULL`）。

## 3 旧 12 张表 → 目标 28 表全集映射与缺口

### 3.1 旧表映射（旧行号均指 `database/schema.sql`）

| # | 旧表（行） | 目标表 / 处置 | 列与数据映射要点 | 缺口 / 已裁决处置（2026-12-28） |
|---|---|---|---|---|
| 1 | `users`（27-43） | `users`（追加列，`D:774-779`） | 原列同名保留；新增 `can_export TINYINT(1) NOT NULL DEFAULT 0`（位于 `status` 后）；旧 admin（`schema.sql:277-286`，roles `['admin','creator']`）保留；种子 admin `#1`（`username='admin'`、`teaching_role='teacher'`、`can_export=0`、密码哈希沿用 `schema.sql:15`，明文 `123456`）；旧用户迁入沿用默认 0 | 已裁决（Q-DB-06/DB-Q3）：admin `can_export=0`，旧用户不回填为 1；授权/收回由 P2 `PUT /admin/users/:id/can-export` 写 `users.can_export` 并记 `MEMBER_PERMISSION` 审计（归 kernel/backend）。 |
| 2 | `tasks`（48-73） | `tasks` + `documents` + `task_documents`（1:1:1，ADR-03 `D:244-246`） | `tasks.id` 保留 → `documents.id = task_documents.id = tasks.id`（1:1:1）；`tasks`：`id`、`task_code`、`name`（旧任务名回填非空）、`guideline_version_id=1`、`expert_referral_enabled`、`expert_backfill_days`、`status`、`created_by`、`created_at`、`updated_at`、`version`；`documents`：`doc_code` 新生成唯一、`title`（旧 `name`）、`doc_type`、`case_type`、`detail`、`source_text`、`text_length_utf16=source_text.length`、`source_hash=sha256(source_text)`、`reason_start/end`、`reason_status`、`uploaded_by`、`created_at`、`version`；`reason_text` 不落库（`D:782`）；`task_documents`：`task_id`、`document_id`、`guideline_version_id=1`、`sequence_no=1`、`current_round=1`、`doc_state`、`active_unique_prop_set_id`、`active_unique_rel_set_id`、`version`；旧 final 必须回填两个 active 指针到 FORM 集 | 已裁决（Q-DB-05/DB-Q4）：① 草稿 `is_created=0` 或 `source_text=''` 不进 `documents` 数据池，旧库保留，仅入 preflight 与对账“归档草稿”清单，不伪造 `source_hash`；② `reason_end<=text_length_utf16` 不满足时置 NULL 或 `reason_status='FAILED'`；③ `labels_json` 无结构化落点，预检/报告归档；④ 状态映射：`is_created=0→tasks.status='DRAFT'`+`doc_state='PENDING_ANNOTATION'`（归档不迁）；`annotation_submitted=1→PENDING_PROPOSITION_ADJUDICATION`；`adjudicated=1→ADJUDICATED`；有旧导出→`EXPORTED`（旧 final 只读，Q-04）。 |
| 3 | `task_assignees`（78-88） | `task_document_members`（`D:806-811`） | `task_id→task_document_id`，`member_role='ANNOTATOR'`，`assigned_at` 保留，`assigned_by=NULL`；按自然键 `(task_document_id,user_id)` 去重 | 与 #4 合并后同人同文书触发 `uk_tdm_td_user`：preflight 输出冲突清单/计数；冲突行不静默丢行，处置待 lead（见 §7 残留项，0 冲突时直接迁移）。 |
| 4 | `task_adjudicators`（94-105） | 同上 `member_role='ADJUDICATOR'`（`adjudicator_slot=1`） | 旧 `uk_task_adjudicators_task`（每任务 ≤1 裁定者）天然满足 `uk_tdm_one_adjudicator`；`assigned_at` 保留、`assigned_by=NULL` | 旧库可能存在标注者同时为裁定者（`tasks.js:303-322,586-633` 曾“标注者优先静默跳过/改派删版本”），违反独立性与 `uk_tdm_td_user`：preflight 列冲突清单，不伪造双角色；处置待 lead（§7）。 |
| 5 | `labels`（110-123；种子 259-269） | `guideline_element_types` 种子 + `labels_legacy` 只读（`D:636,638`） | 旧 10 行仅复制原行到目标库 `labels_legacy` 只读（旧库不改）；`guideline_element_types`（`guideline_version_id=1`）固定 id：**1=GF、2=GM、3=SM、4=GM-M、5=IS、6=Non、7=SF、8=GM-L、9=GM-I、10=GM-U、11=GM-O、12=SM-C**；`annotation_enabled=1` 恰 10 行（除 5/6）；5=IS、6=Non 为 `level='non_proposition'`、`annotation_enabled=0`；`parent_code`：GM-M/GM-L/GM-I/GM-U/GM-O→GM，SM-C→SM，其余 NULL；插入顺序父行先于子行（`fk_get_parent`）；`guideline_relation_types` 5 行由独立种子提供（不来自 `labels`） | 已裁决（DB-Q1）：旧 `tasks.labels_json` 若含种子外编码（如 GM-C）仅保留 `primary_code`、`*_type_id=NULL`，并入预检/报告归档；GM-C→SM-C 归并（附录 C-14 `D:976`）；对账 `labels` 10 行 = v1.2 `annotation_enabled=1` 10 行。 |
| 6 | `annotation_versions`（128-143） | `annotation_versions`（`D:836-843`）+ `unique_proposition_sets`/`unique_propositions`/`proposition_mappings` + `unique_relation_sets`/`unique_relations`/`unique_relation_endpoints` | `task_id→task_document_id`；加 `stage`、`round_no=1`；`draft→DRAFT`、`submitted→FROZEN(PROPOSITION)/SUBMITTED(RELATION)`、`final→`按 stage、`rejected→SUPERSEDED`；旧一版按 stage 拆两行（不得用同一旧 id 跨 stage 关联；首行沿用旧 id、另一行新分配或两行均新分配并在对账映射表登记，查询用 `task_document_id+annotator_id+stage+version_no`）；旧 final（`adjudications.final_annotation_version_id` 或 `tasks.final_annotation_version_id` 或 `status='final'`）合成 `unique_proposition_sets(FORMED, revision_no=1)` + `unique_propositions(provenance='ADOPTED')` + `unique_relation_sets(FORMED, revision_no=1)` + `unique_relations` + `unique_relation_endpoints` + `export_snapshots(legacy:true)` | 已裁决（Q-DB-04/DB-Q4）：① 非 final 个人关系版本为每个所需版本建 `status='SUPERSEDED'` 的基线唯一命题集（`round_no=1`、`revision_no` 递增避开 `uk_ups_round_rev`；不占 `formed_flag`/FORM 唯一键）并建对应 `unique_propositions`，使 `annotation_versions.unique_proposition_set_id` 与 `relation_endpoints` 可挂，保留个人关系可查；② 无法解析的版本/关系归档 `relations_legacy`（§3.3 G2 已裁决）。 |
| 7 | `propositions`（148-165） | `propositions`（`D:844-851`）；旧 final 另写 `unique_propositions`+`proposition_mappings` | `annotation_version_id→`命题版 id；`primary_label→primary_code` 并查 `guideline_element_types.id→primary_type_id`（同理 secondary）；`start_index/end_index` 保留（旧可 NULL，新 `NOT NULL`+`chk_prop_range`）；`pos_x/pos_y/sort_order` 保留；`source` 默认 `ANNOTATOR`（旧数据无法区分 `ADJUDICATOR_SUPPLEMENT`）；旧 final 命题写 `unique_propositions(provenance='ADOPTED')` 与映射 | 已确认（DB-Q4 #6，不接受无损入库）：① 旧索引 NULL/`end<=start`/`end>text_length_utf16` 行不入库（preflight 清单+归档，不松开 `NOT NULL`/`chk_prop_range`）；② 旧 final 命题去重后写 `unique_propositions`，不伪造不存在来源。 |
| 8 | `relations`（170-183） | `relations`（`D:856-863`）+ `relation_endpoints`（`D:864-869`）；旧 final 另写 `unique_relations`+`unique_relation_endpoints` | `task_id→`关系版 id；`type→type_code` 并查 `relation_type_id`（种子 1–5）；`endpoints` JSON 数字数组（`finalVersion.js:279-291` 只认 `p数字`，嵌套仅 `relationId` 对象）→ 拆 `relation_endpoints`：S/A `ordinal 0=SOURCE/1=TARGET`，J/M/I `MEMBER`；`dedup_key` 按 RelationKeyPolicy 重算（S/A 有序、J/M/I 端点排序）；`expression` 丢弃；`status` 默认 `ACTIVE`；旧 final 端点写 `unique_relation_endpoints`（`endpoint_type='UNIQUE_PROPOSITION'/'UNIQUE_RELATION'`） | 已裁决（Q-DB-04/DB-Q4）：① 端点<2/自引用/未知引用/成环/重复键→置 `status='PENDING_RELABEL', status_reason='LEGACY_MIGRATION'`（无端点行）或归档 `relations_legacy`；② 同版本重复 `dedup_key` 只留一行 `ACTIVE`，其余置 `REJECTED/LEGACY_DUPLICATE`；③ 旧词/句/非 `p数字` 端点丢弃并标记；④ 非 final 个人关系基线为 Q-DB-04 的 `SUPERSEDED` 唯一命题集（§3.1 #6）；端点 `proposition_id` 指 `unique_propositions`，不指个人命题（1452 已验）。 |
| 9 | `adjudications`（188-203） | `adjudications`（`D:898-907`；`legacy_decisions_json`）+ `adjudication_items`（旧数据不伪造） | `task_id→task_document_id`；`stage` 按旧决策内容归 `PROPOSITION`/`RELATION`；`round_no=1`；`adjudicator_id` 保留；`label_decision/relation_decision/decisions_json→legacy_decisions_json`（只读存档，不伪造 items/理由，`D:638`）；`final_annotation_version_id→unique_proposition_set_id/unique_relation_set_id`；`decided_at→submitted_at` | 已裁决（Q-DB-03）：① 有效旧行拆 2 行均 `SUBMITTED`、`round_no=1`：`PROPOSITION` 行填 `unique_proposition_set_id`；`RELATION` 行同时填 `unique_proposition_set_id` + `unique_relation_set_id`，共享 `legacy_decisions_json`；② 旧行 `final_annotation_version_id` 为空/无法解析（无法满足 `chk_adj_submitted`）或重复冲突时整条归档 `adjudications_legacy` 并计数；③ 不伪造 `adjudication_items`/理由（`chk_item_reason` 要求非 AUTO_PASS 理由≥10 字）。 |
| 10 | `exports`（208-221） | `exports`（`D:935-939`）+ `export_snapshots`（`D:916-920`） | `task_id` 保留；`filename`、`created_at` 保留；`created_by` 保留（旧可 NULL→回退 admin `#1`）；`format` 大小写规范化（`JSON/Excel/SVG`→`JSON/EXCEL/SVG`，含 `PNG/JPG` 合法值）；`guideline_version` 保留文本快照（缺失回填 `v1.2`）、`guideline_version_id=1`；`file_path`（新 NOT NULL，旧无）用 `legacy/<旧id>` 占位；`download_url` 重写为受控路由或 NULL（旧静态目录下线，前端不得拼旧路径）；`manifest_json={"snapshot_ids":[...],"legacy":true}`、`task_document_id/snapshot_id=NULL` | 已裁决（Q-DB-02/G1）：旧导出落任务级形（`chk_exp_kind`：`task_document_id IS NULL AND snapshot_id IS NULL AND manifest_json IS NOT NULL`）；不采用单文书形（6.9 互斥已按 Q-DB-02 口径解决）；缺 `created_by` 回退 admin `#1`。 |
| 11 | `teaching_practices`（226-236） | `teaching_practices_legacy` 只读；P4 另建 `teaching_*` 独立物理表（`D:638,733`） | 旧表原行由迁移段 `10_legacy_tables.sql` 复制到目标库 `teaching_practices_legacy` 只读保留一阶段（旧库不改动）；P4 `teaching_*` 不在附录 B 28 表内（附录 A `D:754-769` 未含），P4 单独出 DDL `teaching_schema.sql` | P4 教学表结构按 RID-F6-01～20 另定，待 P4 启动；零外键交叉生产结果表。 |
| 12 | `audit_logs`（241-253） | `audit_logs` 扩列（`D:940-943`） | `user_id→operator_id`；`payload→after_json`；`action/entity_type/entity_id/created_at` 保留；新增 `event_type`（NOT NULL、无默认、无 UNKNOWN/OTHER 枚举）、`result`（默认 `SUCCESS`）、`operator_role`、`task_id`、`task_document_id`、`before_json`、`trace_id`、`ip` 可空；无任何 FK、无 `legacy/level/message` 列（DB-Q5 #4） | 已裁决（Q-DB-06/G3）：迁移段 `09_audit_logs.sql` 维护显式 `action→event_type` 映射（覆盖 9 类 + `ACCESS_DENIED`），未匹配行归档 `audit_logs_legacy` 并计数（对账 `旧行数 = 新行数 + 归档数`，按旧 id 核对）；strict 下缺 `event_type` 报 1364；应用账号不可 UPDATE/DELETE（1142）；旧路由读写改造与 DB 切表同批（§4 P2）。 |

### 3.2 目标新增表（20 个新表名，旧库无直接来源）

- 由旧表拆出（3）：`documents`、`task_documents`、`task_document_members`；指南（3）：`guideline_versions`、`guideline_element_types`（由 labels 10 行 + IS/Non 种子，表名新）、`guideline_relation_types`；结果集/修订/映射（9）：`unique_proposition_sets`、`unique_propositions`、`proposition_mappings`、`relation_endpoints`、`unique_relation_sets`、`unique_relations`、`unique_relation_endpoints`、`unique_proposition_revisions`、`adjudication_items`；横切/导出（4）：`export_snapshots`、`diagram_layouts`、`expert_referrals`、`idempotency_records`；可选缓存（1）：`granularity_comparisons`（P4 可选，默认注释块保留，启用 `schema_v2_optional_cache.sql` 后建表，`D:948-952`）；另 `exports`/`audit_logs`/`users`/`tasks`/`annotation_versions`/`propositions`/`relations`/`adjudications` 8 个同名重建。
- 28 表全集与依赖顺序与 `_gen/_ddl_check.sql:32-207` 一致（`round7_R5_复核.md:4` 确认）；`round6_ddl_execution.md:18` 记录 8.4.9 顺序建表 28/28 成功（含可选缓存），**未发现阻断性拓扑错误**（自引用 FK `fk_ups_supersedes`、`fk_get_parent` 建表合法；种子插入注意父行在前）。`schema_v2.sql` 默认 27 表，不把 `granularity_comparisons` 计入默认建表数；`*_legacy` 归档表不属 28 表。

### 3.3 附录 B / 6.9 不一致与已裁决处置（2026-12-28，用户已接受默认口径）

- **G1（exports 互斥）— 已裁决（Q-DB-02）**：旧导出落任务级形：`task_id` 保留、`task_document_id/snapshot_id=NULL`、`manifest_json={"snapshot_ids":[...],"legacy":true}`、`file_path='legacy/<旧id>'` 占位、缺 `created_by` 回退 admin `#1`、`format` 规范化、`guideline_version_id=1`、`download_url` 由 backend 按受控路由重写或 NULL。
- **G2（非 final 个人关系基线）— 已裁决（Q-DB-04）**：为每个所需非 final 个人关系版本建 `status='SUPERSEDED'` 基线唯一命题集（不占 `formed_flag`/FORM 唯一键，`revision_no` 递增）并建对应 `unique_propositions`；保留个人关系可查；仅完全无法解析的行归档 `relations_legacy`。
- **G3（audit_logs.event_type）— 已裁决（Q-DB-06）**：迁移段维护显式 `action→event_type` 映射表，覆盖 9 类 + `ACCESS_DENIED`；未匹配行动归档 `audit_logs_legacy` 并计数；新增写入必须显式提供 `event_type`（无默认、无 UNKNOWN 枚举）。
- **G4（legacy:true 落点）— 已确认（DB-Q4/DB-Q5）**：`export_snapshots` 无 `legacy` 列；旧 final 写 `snapshot_json` 内 `{"legacy":true,...}`；旧 `adjudications.legacy_decisions_json` 也只读存档；legacy 识别用 `snapshot_json->>'$.legacy'=true` 或 `legacy_decisions_json IS NOT NULL`。
- **G5（编号/回退值）— 已确认（DB-Q3/DB-Q4/DB-Q5 默认口径）**：`unique_proposition_sets.formed_by`、`unique_relation_sets.formed_by`、`export_snapshots.frozen_by`、`exports.created_by` 缺失时统一回退 admin `#1`；`based_on_version_ids JSON NOT NULL` 旧 final 场景填可核实的来源版本 id 数组（升序），无法确定时 `[]`。
- **G6（CHAR_LENGTH 口径）— 已确认（保留 DDL 口径，登记交 backend 对齐）**：理由/空关系理由 CHECK 用 `CHAR_LENGTH(TRIM())` 计 Unicode 码点，JS `length` 计 UTF-16 码元；增补平面字符可能造成 1 字差；仅影响理由长度、不影响字符索引；迁移不重算理由，`CHAR_LENGTH` 不用于字符索引。
- **G7（collation 与 legacy 命名）— 已裁决（Q-DB-07/BL-5）**：目标脚本显式 `COLLATE=utf8mb4_unicode_ci`（`schema_v2.sql` 建库与各表）；旧表归档统一 `*_legacy` 命名（`labels_legacy`、`teaching_practices_legacy`、`relations_legacy`、`adjudications_legacy`、`audit_logs_legacy`），在目标库创建、旧库不改动。
- **G8（修订映射弱外键）— 已裁决（Q-DB-07/BL-5）**：`unique_proposition_revisions` 复合外键增强暂不做（保持附录 B 单列 FK），登记为待定增强，不自行改契约。
- **G9（逻辑指针无 FK）— 已确认（DB-Q4 #9）**：`task_documents.active_unique_prop_set_id/active_unique_rel_set_id`（`D:801`）、`diagram_layouts` 多态 owner、`granularity_comparisons` 均无 FK（设计有意）；不建视图/触发器/存储过程；迁移与对账用固定 SELECT 自检悬空指针（`ADJUDICATED/EXPORTED` 必有 active 指针与快照）。

## 4 分期计划与里程碑

| 阶段 | database/ 交付 | 验收 / 里程碑 |
|---|---|---|
| P1 数据模型与基础设施（`D:730`） | ① `database/schema_v2.sql`（默认 27 表，`granularity_comparisons` 注释块保留）+ `database/schema_v2_optional_cache.sql`（启用后 28 表），与附录 B 逐表一致、显式 COLLATE、无额外列/对象；② 种子（§6.3 固定 id：admin `#1`、v1.2 指南 `#1`、要素类型 1–12、关系类型 1–5）；③ 备份/回滚脚本；④ 旧 12 表→目标迁移脚本 `01_users.sql`～`10_legacy_tables.sql` + `run_all.sql`（§5 顺序，可重复执行）；⑤ `verify_migration.sql` + 对账报告；⑥ 夹具 A/A′/B/C 与 `run_constraint_tests.py`、`tests/db` 门禁适配（qa owner）；⑦ `database/README.md`。**P1 期间 app 仍连旧库 `argument_annotator`，不切换 `DB_NAME`** | 迁移对账报告 0 差异（草稿归档/归档表计入）；8.1 P1 标志“迁移对账报告通过；旧标注数据只读可显示；v1.2 种子可查询”；MySQL 8.4.9 建表通过（目标 8.0.16+）；默认 27/启用 28 表断言；`run_constraint_tests.py` 全 PASS（已写未跑项按凭据标 BLOCKED） |
| P2 状态机与服务层（`D:731`） | DB 不增表；补 `database/migrations/checks_p2.sql`（15 个 DocEvent / 9 态投影：`doc_state` 与 `tasks.status` 一致性检查；`ADJUDICATED/EXPORTED` 必有活动关系集与快照；悬空 active 指针（G9）与端点域自检；旧 12 表只读归档与 `*_legacy` 存在性）+ `database/migrations/checks_p2_selftest.sql`（合成状态流自检：事务内模拟 E01–E15 序列 + 4 负例，结束 `ROLLBACK`）；基线夹具 A′/B 按 P2 接口可复跑；旧 `tasks.js`/`annotations.js`/`adjudications.js` 旧接口 410 由 backend 负责 | `tasks.status` 投影与 `doc_state` 一致查询 0 违例（A01–A05）；B01–B14 活动指针/快照/悬空指针 0 违例；C01–C08 派生守卫在目标库与 A/A′/B 为 0（`c_base` 脏夹具按设计 C01=1、C03=2、C06=1）；D01 旧库 12 表仍在、D02 目标库 5 张 `*_legacy` 存在（测试库为 5 记 NOTE）；自检 27/27 步符合预期；旧 12 表只读归档仍在；**`DB_NAME` 切 `argument_annotator_v2` 与 backend P2 路由切换、`audit_logs` 旧路由读写改造（`admin.js`、`tasks.js`、`users.js`）同批窗口由 team-lead/backend 执行，db 不改 `server/`**；旧路由在新列生效前不得先切库 |
| P3 硬校验/权限/快照/导出（`D:732`） | 不增表；`database/grants/app_account_grants.sql`：`laas_app@localhost` 与 `@127.0.0.1`（占位口令 `__APP_DB_PASSWORD__`）、v2 库 DML 授权、`audit_logs`/`export_snapshots`/`exports` 仅 `SELECT,INSERT`（SQL 落地须确保在 MySQL 权限模型下实际生效：无表级 deny 时改用逐表 GRANT 或等价写法，不能只依赖 schema 级 GRANT 后的表级 REVOKE，以实测 1142 为准）；补 TC-UC12-01～17 所需 C 类夹具 `fixtures/c_tc_uc12_*.sql`（含 `expert_referrals #71–#74` 各状态、`PENDING_RELABEL/TIE`、`legacy` 快照/修订 `#4`/`#702` 等）；`exports` 受控路径核对 | TC-UC12-01～17 DB 断言逐条可复现；应用账号对 `audit_logs`/`export_snapshots`/`exports` 实测 UPDATE/DELETE 返回 1142；`laas_app` 对 `argument_annotator` 无权限；BR-82 修订正向写入（`round6_ddl_execution.md:60`）；P3 里程碑与 backend 导出/权限/审计改造同批 |
| P4 教学支持（`D:733`） | 新增 `database/teaching_schema.sql`（`teaching_*` 独立物理表，附录 B 未含，按附录 C-22（`D:984`）与 RID-F6-01～20 定义）+ 教学夹具；执行 `schema_v2_optional_cache.sql` 启用 `granularity_comparisons`（28 表）；站内通知消息表不进主文 28 表（`D:170`：P4 增设） | 教学表与生产结果表零外键交叉；教学数据不进入生产表；默认 27/启用 28 表切换可复验。**2026-12-31 状态：DB 侧已完成（T13，见 §9）**——`teaching_schema.sql`（15 表）与授权脚本 §4 已落盘并实跑；教学夹具未落（T13 仅 DDL+授权+核对），随 backend/qa P4 字段冻结后按需追加 |

## 5 迁移与对账方案

**总体策略（已裁决 DB-Q1/DB-Q3/DB-Q5）**：新建目标库 `argument_annotator_v2`（`DEFAULT CHARACTER SET utf8mb4 DEFAULT COLLATE utf8mb4_unicode_ci`，脚本显式 COLLATE）；旧库 `argument_annotator` 全程只读保留一阶段（8.1 `D:730`“旧列只读保留一阶段再删除”），不写入、不删表；旧 `database/schema.sql`/`reset.sql` 保持历史基线不改；失败回滚 `DROP DATABASE argument_annotator_v2` 后重放或还原备份。目标库只含附录 B 表（+可选缓存）与迁移生成的 `*_legacy` 归档表，**不建视图/触发器/存储过程、不建第二份结构**（DB-Q4 #9、DB-Q5 #1）。`server/.env` 的 `DB_NAME` 切换由 team-lead/backend 执行：**P1 期间 app 仍连旧库 `argument_annotator`**；`DB_NAME=argument_annotator_v2` 与 backend P2 模块路由切换、旧 `audit_logs` 读写改造同一部署窗口；P3 授权/导出/审计同批收口；db 不改 `server/`。

- **备份与旧库只读**：迁移前 `mysqldump --single-transaction --routines --triggers --default-character-set=utf8mb4 argument_annotator > database/backup/argument_annotator_<ts>.sql`；`00_backup.sh` 校验备份文件存在且非空；还原到临时库核对旧 12 表行数；旧库 `argument_annotator` 保持只读不改动；`labels_legacy`/`teaching_practices_legacy` 与 `relations_legacy`/`adjudications_legacy`/`audit_logs_legacy` 在目标库创建（归档逻辑），旧表原行与数据保留（DB-Q1 #3、Q-DB-07）。
- **可重复执行**：① 保留主键对齐（可整行对应的 `users/tasks/propositions/relations/exports/audit_logs` 沿用旧 id；`documents.id=task_documents.id=tasks.id=旧 task id`；按 stage 拆两行的 `annotation_versions` 与按 BL-4 拆两行的 `adjudications` 不得复用同一旧 id 跨 stage：首行沿用旧 id、另一行新分配，或两行均新分配并在对账映射表登记）；② 迁移脚本按“目标缺失才插入/以自然键 `LEFT JOIN ... IS NULL` 防重复 + 存在即校验不覆盖”，每段结束时行数不符经临时存储过程 `SIGNAL` 中断；③ 允许整库重跑：清空目标库后重放 DDL+迁移得到相同行数与哈希；④ 每段独立可重入，脚本头注释标明依赖段、破坏性操作与回滚命令。
- **迁移顺序（与 DB-Q1 分段一致）**：0 `00_preflight.sql`（纯 SELECT，输出留档 `database/reports/preflight_<ts>.txt`）+ `00_backup.sh`（备份输出 `database/backup/argument_annotator_<ts>.sql`）→ 1 目标 DDL（`schema_v2.sql`，默认 27 表）+ 种子（指南 v1.2 `#1`、要素类型 1–12、关系类型 1–5、admin `#1`）→ 2 `01_users.sql` 迁入旧 users（旧 `can_export` 默认 0、旧 id 保留）→ 3 `02_docs_tasks.sql`（`tasks/documents/task_documents` 1:1:1；草稿按 Q-DB-05 不进数据池并计入归档草稿清单；旧 final 回填 `doc_state`/active 指针）→ 4 `03_members.sql`（合并 assignees/adjudicators，冲突行落报告，见 §7）→ 5 `04_props.sql`（个人命题版 + `propositions`）→ 6 `05_legacy_final.sql`（旧 final → `unique_proposition_sets`/`unique_propositions`/`proposition_mappings`/`unique_relation_sets`/`unique_relations`/`unique_relation_endpoints`/`unique_proposition_revisions`/`export_snapshots`；`based_on_version_ids`、`formed_by/frozen_by` 按 §3.3 G5，`legacy:true` 按 G4）→ 7 `06_relations.sql`（非 final 个人关系按 §3.3 G2 建 `SUPERSEDED` 基线 + `relations`/`relation_endpoints`；无法解析行 `PENDING_RELABEL/LEGACY_MIGRATION` 或 `relations_legacy`；旧 final 唯一关系集端点）→ 8 `07_adjudications.sql`（按 §3.1 #9 拆 2 行 `SUBMITTED`，无效/冲突行归档 `adjudications_legacy`）→ 9 `08_exports.sql`（按 G1/Q-DB-02 任务级形）→ 10 `09_audit_logs.sql`（迁入并显式映射 `action→event_type`，未匹配归档 `audit_logs_legacy`）→ 11 `10_legacy_tables.sql`（目标库建 `labels_legacy`、`teaching_practices_legacy` 并复制旧表原行；旧库不改动）→ 12 `verify_migration.sql` 对账（全项 `diff=0`）。
- **对账 SQL（`verify_migration.sql`，输出 `item/old_cnt/new_cnt/diff/status`）**：
  - `旧 tasks 行数 = 新 tasks = 新 documents = 新 task_documents + 归档草稿数`（ADR-03 `D:246`；Q-DB-05 草稿不迁）；`tasks.status` 分布对照旧 `is_created/adjudicated/annotation_submitted` 与归档草稿清单。
  - `users` 行数一致（新增列 `can_export` 默认 0）；`labels` 10 行 = v1.2 `guideline_element_types` 中 `annotation_enabled=1` 行数 10（总 12 行，另 IS/Non 2 行 `annotation_enabled=0`）；`guideline_relation_types` 5 行。
  - `task_assignees + task_adjudicators` 去重前后与 `task_document_members` 差异清单（同人冲突行单列，未入目标不静默丢）。
  - `propositions`：旧行数 = 新 `propositions` + 不入库归档数；`unique_propositions` 行数 = 旧 final 命题去重数 + 非 final 基线 `SUPERSEDED` 集配套命题数；抽样 `SHA2(CONCAT_WS('|',...),256)` 哈希。
  - 旧 final 计数 = `unique_proposition_sets(FORMED)` = `unique_relation_sets(FORMED)` = `export_snapshots`（且 `snapshot_json->>'$.legacy'=true`，按 G4）；`unique_proposition_sets(SUPERSEDED)` 为 Q-DB-04 基线，不计入 FORM 断言；`relations` 状态分布 `ACTIVE/PENDING_RELABEL/PENDING_TIE/REJECTED` 之和 + `relations_legacy` 归档数 = 旧 `relations` 行数。
  - `adjudications`：有效旧行数 × 2 = 新 legacy 拆分行数（`PROPOSITION`/`RELATION` 各 1），旧行数 = 有效旧行数 + `adjudications_legacy` 归档数（按旧 id 映射核对）；`exports` 旧行数 = 新 `exports` 行数（按旧 id 对齐，任务级 `manifest_json.legacy=true`）；`audit_logs` 旧行数 = 新 `audit_logs` 行数 + `audit_logs_legacy` 归档数（按旧 id 核对）。
  - 悬空指针自检：`doc_state IN ('ADJUDICATED','EXPORTED')` 必有 `active_unique_prop_set_id`/`active_unique_rel_set_id`（分别指向 FORM 集）与 `export_snapshots`；每文书 FORM 唯一命题集/关系集各 ≤1；`unique_proposition_revisions` 的 `from/to` 集一致；`relations` 端点 `proposition_id` 均落在对应基线 `unique_propositions`。
- **旧数据只读展示字段与 legacy 识别（DB-Q4，后端只读查询契约；前端不直连 DB）**：
  - 头部/文书：`tasks JOIN task_documents JOIN documents`；`tasks`：`id/task_code/name/guideline_version_id=1/expert_referral_enabled/expert_backfill_days/status/created_by/created_at/updated_at/version`；`documents`：`doc_code/title/doc_type/case_type/detail/source_text/text_length_utf16/source_hash/reason_start/reason_end/reason_status/uploaded_by/created_at/version`；**`reason_text` 不落库**，由 `source_text.slice(reason_start, reason_end)` 派生（无效区间按 `reason_status='FAILED'` 或前端降级）；`text_length_utf16 === source_text.length`（UTF-16 码元）；旧 final 任务 `doc_state IN ('ADJUDICATED','EXPORTED')`，`active_unique_prop_set_id`→FORM 命题集、`active_unique_rel_set_id`→FORM 关系集（迁移必回填）。
  - 个人版：`annotation_versions` 可查 `id、task_document_id、guideline_version_id、annotator_id、stage、round_no=1、version_no、status、unique_proposition_set_id（仅 RELATION 非空）、submitted_at、frozen_at、created_at、updated_at、version`（旧一版按 stage 拆两行，查询用 `task_document_id+annotator_id+stage+version_no`）；`propositions` 可查 `annotation_version_id`（→命题版 id）、`prop_code、text、primary_type_id/secondary_type_id、primary_code/secondary_code、start_index、end_index、pos_x、pos_y、sort_order、source、created_at`；`relations` 可查 `annotation_version_id`（→关系版 id）、`unique_proposition_set_id`（基线）、`rel_code、relation_type_id、type_code、dedup_key、status、status_reason、version、created_at`；端点查 `relation_endpoints`：`relation_id、annotation_version_id、unique_proposition_set_id、ordinal、endpoint_role（SOURCE/TARGET/MEMBER）、endpoint_type（PROPOSITION/RELATION）、proposition_id（→unique_propositions.id）、child_relation_id（→relations.id）`（S/A：ordinal 0=SOURCE、1=TARGET；J/M/I 均 MEMBER）；旧 `expression` 已丢弃。
  - 最终集：`unique_proposition_sets`（`task_document_id、round_no、revision_no、status、supersedes_set_id、based_on_version_ids、formed_by、formed_at`）→ `unique_propositions`（`id、unique_proposition_set_id、prop_code、text、primary_type_id/secondary_type_id、primary_code/secondary_code、start_index、end_index、pos_x、pos_y、sort_order、provenance`）；`unique_relation_sets`（`task_document_id、unique_proposition_set_id、round_no、revision_no、status、declare_no_relation、no_relation_reason、based_on_version_ids、formed_by、formed_at`）→ `unique_relations`（`unique_relation_set_id、unique_proposition_set_id、rel_code、relation_type_id、type_code、dedup_key`）→ `unique_relation_endpoints`（`unique_relation_id、unique_relation_set_id、baseline_prop_set_id、ordinal、endpoint_role、endpoint_type、unique_proposition_id、child_unique_relation_id`）；映射查 `proposition_mappings`（`unique_proposition_set_id、unique_proposition_id、personal_proposition_id、map_status(MAPPED/PENDING_REMAP)`）；修订查 `unique_proposition_revisions`。
  - 快照/导出：`export_snapshots` 可查 `id、task_id、task_document_id、unique_proposition_set_id、unique_relation_set_id、guideline_version_id、snapshot_json（旧 final 内含 "legacy":true）、content_hash、frozen_by、frozen_at`；`exports` 可查 `id`（沿用旧 id）、`task_id、filename、format（JSON/EXCEL/SVG/PNG/JPG）、guideline_version（文本快照）、guideline_version_id=1、file_path（legacy/<旧id>）、download_url（受控路由重写或 NULL）、created_by（缺失回退 admin #1）、created_at、manifest_json（任务级 {"snapshot_ids":[...],"legacy":true}；task_document_id/snapshot_id=NULL）`。
  - 旧裁定存档：`adjudications.legacy_decisions_json` 保存旧 `label_decision/relation_decision/decisions_json`；有效旧行拆 2 行 `stage='PROPOSITION'/'RELATION'`、均 `SUBMITTED`、`round_no=1`、共享 `legacy_decisions_json`，分别指向同批 FORM 集；不满足 `chk_adj_submitted` 的旧行整条归档 `adjudications_legacy` 并计数；**不为旧数据伪造 `adjudication_items`**。
  - legacy 识别/只读约束：用 `export_snapshots.snapshot_json->>'$.legacy' = true` 或 `adjudications.legacy_decisions_json IS NOT NULL`；`relations.status_reason='LEGACY_MIGRATION'` 为迁移待重标行；**不加 `is_legacy` 列、不建触发器/视图/存储过程**；旧 final 不可续裁/重开（Q-04，`05_需求冲突与默认口径.md:12`；`D:638`），只读由 backend 接口权限/状态校验保证；只读查询用现有表固定 SELECT（样例放 `database/README.md` 与 `verify_migration.sql`，backend repo 封装 API，前端不直连 MySQL）。
  - 未迁移/丢弃项：旧 `tasks.labels_json` 不落结构化列（预检/报告归档）、旧 `relations.expression` 丢弃、旧命题 `start/end` 无效不入库（预检+归档，不松约束）、无法解析旧关系置 `PENDING_RELABEL/status_reason='LEGACY_MIGRATION'` 或归档 `relations_legacy`、草稿按 Q-DB-05 仅对账归档。
  - 字符索引/只读样例（DB-Q4 #7/#8，夹具落地必复核）：`propositions.start_index/end_index` 与 `unique_propositions.start_index/end_index` 是 `documents.source_text` 上的 **UTF-16 码元闭开区间 `[start, end)`**，与 JS `source_text.slice(start,end)`、`source_text.length === documents.text_length_utf16` 严格一致；增补平面字符占 2 码元；禁用 `CHAR_LENGTH/SUBSTRING`、码点数组或 `Array.from` 下标换算；DB CHECK 只保证 `0<=start<end<=text_length_utf16`。样例（`00_seed_base.sql` + `a.sql`）：`documents #1` 文本 `'本院认为，被告应当支付欠款。判决如下：被告于本判决生效之日起支付。'`，`text_length_utf16=source_text.length=33`（**DB-Q4 答文所写 27 经复核为计数笔误，按文本实际 33 落夹具与 README**）；`propositions #1001` **`[4,13)`** 断言 `slice(4,13)==='，被告应当支付欠款'`（**R-DB-01 复核修正（2026-12-31，team-lead 裁决）：原写 `[4,12)`，实测 `[4,12)` 仅 8 个 UTF-16 码元得 `'，被告应当支付欠'`，与 9 字期望串不符；以“期望串成立”为准固定 `[4,13)`，qa 侧断言同步**）；`unique_propositions #101..#105` 区间 `[0,5)/[5,10)/[10,15)/[15,20)/[20,25)` 用于图示节点高亮回归；增补平面字符边界样例由 `a_prime.sql` 的 `documents #2` + `propositions #1002` 提供（预期 slice 结果记入 `database/README.md`）；`b.sql` 的 `diagram_layouts(ADJUDICATION_DRAFT,#55)` 回归布局坐标，`c_base.sql` 回归 `PENDING_RELABEL` 展示。

## 6 测试夹具、测试库与验证方案

### 6.1 测试库与环境约定（DB-Q1/DB-Q2）

- 测试库名统一 **`argument_annotator_v2_test`**（覆盖 qa 原 `laas_test` 建议）；`TEST_DB_NAME` 默认即此名。强校验：库名必须以 `_test` 结尾且 ≠ `argument_annotator`、`argument_annotator_v2`（qa/Node 侧同时校验含 `test` 且 ≠ `DB_NAME`），否则非 0 退出并中止；所有 `CREATE/DROP DATABASE`、TRUNCATE 仅作用于通过校验的 `_test` 库。
- 连接参数：db Python 脚本侧 `MYSQL_HOST`（默认 `127.0.0.1`）、`MYSQL_PORT`（默认 `3306`）、`MYSQL_USER`、`MYSQL_PASSWORD`、`TEST_DB_NAME`；`MYSQL_BIN` 可选（缺省按 PATH，找不到回退 `C:/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe`），不硬编码端口 3399。qa/Node 侧 `TEST_DB_HOST/PORT/USER/PASSWORD` + `TEST_DB_NAME`，只用 `mysql2/promise` TCP，不 shell 调 `mysql.exe`。凭据缺失或连接被拒时 DB 相关脚本立即非 0 退出并打印固定文案（缺哪些变量、暂停范围、GAPS 编号），禁止 `skip`/空跑充通过；qa 在 `tests/GAPS.md` 记 `GAP-001 状态 BLOCKED-CREDENTIALS，owner=team-lead/用户`。
- 引导共用一份来源：以 `database/schema_v2.sql` 为唯一 DDL（测试引导把字面量 `argument_annotator_v2` 全文替换为当前测试库名）；**仅当 `schema_v2.sql` 尚不存在时**，qa 过渡可读 `_gen/_ddl_check.sql` 并替换 `laas_check`→`${TEST_DB_NAME}`，落地后删过渡分支；不手工维护第二份 DDL，每次 bootstrap 输出 `DDL source: <path> sha256=<hash>`。建表后校验表数：默认 **27**；执行 `database/schema_v2_optional_cache.sql` 后 **28**。
- MySQL **≥ 8.0.16**（拒绝 MariaDB、拒绝 <8.0.16 并报“CHECK/STORED 生成列不生效，不能作为验收结果”）；本机验证实例 **8.4.9**；连接 `--default-character-set=utf8mb4`；`sql_mode` 必须含 `STRICT_TRANS_TABLES`；所有表 `ENGINE=InnoDB`、`utf8mb4` + `utf8mb4_unicode_ci`；bootstrap/脚本记录实际 `SELECT VERSION()`、`@@sql_mode`。
- 本机环境实测（只读检查，未连接数据库）：`mysql` 不在 PATH；客户端位于 `C:/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe`，`--version` 输出 **Ver 8.4.9 for Win64**；`netstat` 显示 `0.0.0.0:3306` 与 `[::]:3306` LISTENING（PID 7076）；`3399` 无监听（round6 临时实例已不在）。**未验证** root 密码/实例版本/是否可建库，需实测 `"/c/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe" -h 127.0.0.1 -P 3306 -u root -p -e "SELECT VERSION()"`；凭据仍待用户提供（唯一剩余环境阻塞）。

### 6.2 夹具与约束测试分工（DB-Q2 已裁决；`database/fixtures/` 独占，`tests/db/` 只做门禁/适配与生命周期）

- `database/fixtures/`（db-migration owner）：`00_seed_base.sql`（只插夹具用户 `#8/#11/#12/#21/#31/#99`）、`a.sql`、`a_prime.sql`、`b.sql`、`c_base.sql`、`c_tc_uc12_*.sql`、**`teaching_demo.sql`（P4 教学演示最小底座：班级/成员/知识点，纯数据 `INSERT IGNORE`，见 §9.5）**（纯数据 INSERT，不含 DDL、不含种子、不含 `USE`/`CREATE DATABASE`、不依赖 mysql `SOURCE`，整文件可直接由 mysql CLI 或 mysql2 `multipleStatements` 执行）；`run_constraint_tests.py` 为约束边界测试唯一实现（22 条正向 + N1–N13 + §6.4 新增 ①–⑫ + `REF-1364/1364b/1048/1265` 环境参考用例 + `JSON-0..JSON-3` `legacy-docs.sample.json` 校验，合计 55 例；⑬ 悬空指针归 `verify_migration.sql`）；退出码全 PASS 返回 0、任一 FAIL 非 0，输出逐例 `[PASS]/[FAIL]` 与末行 `ALL_PASS`/`SOME_FAILED`。
- `tests/db/`（qa-verify owner）：`constraints.test.js` 只调用 `python database/fixtures/run_constraint_tests.py`（传环境变量）并按退出码/输出判定；`ddl-source.js`/`ddl.test.js` 读取 `database/schema_v2.sql`（token 替换库名）引导测试库并断言表数 27/28；`fixtures.js` 只做“重建 `argument_annotator_v2_test` → 加载 `00_seed_base.sql` + 指定基线 SQL → 暴露固定 id 映射 → `cleanup()`”；`tests/fixtures/baseline-{A,Aprime,B,C}.js` 仅 loader/适配，不再保留第二份数据定义。变更规则：新增/修改约束用例、夹具行、期望 errno 一律改 `database/fixtures/`；qa 发现覆盖缺口反馈 db 增补，不自行复制修正。
- 生命周期边界：db 的 `run_constraint_tests.py` 自带引导与运行期生命周期——重建 `TEST_DB_NAME` 库、载入 `schema_v2.sql`+种子、加载所需 `00_seed_base.sql`/`a.sql` 等夹具、每用例在事务内执行并 `ROLLBACK`（或等价隔离）避免用例间污染、结束保持“schema+seed only”；不删除 `argument_annotator_v2_test` 以外任何库。qa 的 `tests/db/fixtures.js` 负责集成/HTTP 测试的整库重建或清空 + 基线加载 + `cleanup()`（按 FK 逆序清业务表或 drop/重建 `argument_annotator_v2_test` 并重置 `AUTO_INCREMENT`）；测试进程/CI/报告编排归 qa。

### 6.3 夹具固定 id 与种子（DB-Q1/DB-Q2/DB-Q4）

- **公共种子（仅 `schema_v2.sql` 末段一份，夹具只引用不重插）**：
  - `users`：admin `id=1`（`username='admin'`、`roles=JSON_ARRAY('admin','creator')`、`teaching_role='teacher'`、`can_export=0`、密码哈希沿用旧 `database/schema.sql:15` 的 bcrypt 常量，明文 `123456`）。
  - `guideline_versions`：`id=1`（`version_no='v1.2'`、`status='PUBLISHED'`、`imported_by=1`、`published_by=1`、`published_at` 非空、`source_hash` 固定 64 位值）。
  - `guideline_relation_types`（`guideline_version_id=1`）：**1=S、2=A、3=J、4=M、5=I**；名称 支持/反对/组合/匹配/同一；S/A `ordered=1`、J/M/I `ordered=0`、`min_arity=2`、`max_arity=2`（S/A）/`NULL`（J/M/I）。
  - `guideline_element_types`（`guideline_version_id=1`）：**1=GF、2=GM、3=SM、4=GM-M、5=IS、6=Non、7=SF、8=GM-L、9=GM-I、10=GM-U、11=GM-O、12=SM-C**；`annotation_enabled=1` 恰 10 行（除 5/6），5=IS、6=Non 为 `level='non_proposition'`、`annotation_enabled=0`；`parent_code`：GM-M/GM-L/GM-I/GM-U/GM-O→GM，SM-C→SM，其余 NULL；插入顺序保证父行先于子行（`fk_get_parent`）。旧 `labels` 10 行只复制原行到 `labels_legacy`，不进入目标业务表。
- **基线夹具（每个基线在“刚由 `schema_v2.sql` 初始化、仅种子行、无业务数据”的独立测试库上加载；各基线互不叠加；命令在仓库根执行）**：
  - 公共前置：`mysql ... argument_annotator_v2_test < database/fixtures/00_seed_base.sql`，再且仅再加载下列之一（`a.sql`/`a_prime.sql`/`b.sql`/`c_base.sql`/`c_tc_uc12_*.sql`）。
  - `00_seed_base.sql`：夹具用户 `#8` creator（`can_export=1`）、`#11/#12` annotator（`can_export=0`）、`#21` adjudicator（`can_export=0`）、`#31` 兼任测试账号（`roles=JSON_ARRAY('annotator','adjudicator')`、`can_export=0`；在 A/A′/B 中**不建成员行**，故 A′ 下为“adjudicator 非成员”供 TC-UC12-07b 使用；在 `c_base.sql` 中为其写脏数据 `member_role='ANNOTATOR'` 成员行供 TC-UC12-08 触发 `FORBIDDEN_INDEPENDENCE/conflictRole='ANNOTATOR'`；受 `uk_tdm_td_user` 限制不写同文书同人双角色行）、`#99` adjudicator 非成员（`can_export=0`）；`password_hash` 统一为 bcrypt cost 10 真实哈希、明文 **`test123456`**（仅记于 `database/README.md` 与夹具头注释）；admin 种子仍为 `123456`。用户 `#31` 在 `00_seed_base.sql` 统一插入（固定 id/口令/角色），qa 的 `tests/fixtures/`/`tests/db/fixtures.js` 不再自行造该用户。
  - `a.sql`（基线 A，自包含）：`tasks #88`、`task_documents #42`（`documents #1`；`doc_state='PENDING_RELATION_ADJUDICATION'`、`version=7`）、`task_document_members` 行 id 同 user id（`#11/#12` ANNOTATOR、`#21` ADJUDICATOR）、`annotation_versions #30`（PROPOSITION FROZEN，annotator `#11`）+ `propositions #1001`、`unique_proposition_sets #3`（FORMED，`based_on_version_ids=[31,32]`，`formed_by=#21`）+ `unique_propositions #101..#105`、`annotation_versions #31/#32`（RELATION SUBMITTED，基线 `#3`）、`relations #301/#302/#303`（`dedup_key` 示例 `S|p1|p2`、`A|p3|r1`、`J|p2|p4|p5`）与 7 条 `relation_endpoints`（`#302` 嵌套端点指向子关系 `#301`）；`documents #1` 文本/长度与 slice 样例见 §5（`text_length_utf16=33`）；指南 `#1`、关系类型 `#1–#5`、要素类型 `#1–#12` 只引用种子不重插。
  - `a_prime.sql`（基线 A′，为 A 全量行 + 增量，单文件独立加载）：A + `adjudications #55`（`stage='RELATION'`、`round_no=1`、`adjudicator_id=#21`、`status='DRAFT'`、`unique_proposition_set_id=#3`）；`task_documents #42` 推进为 `doc_state='RELATION_ADJUDICATING'`、`version=8`；单/多版本变体以文件头注释登记的独立 id 追加；同时附独立于 `#88/#42` 链路的 `documents #2` + `propositions #1002`（含增补平面字符/emoji 代理对，`start_index/end_index` 按 UTF-16 码元）供前端 charIndex 边界回归。
  - `b.sql`（基线 B，为 A′ 全量行 + 布局，单文件独立加载）：A′ + `diagram_layouts`（`owner_type='ADJUDICATION_DRAFT'`、`owner_id=#55`，命中 `uk_layout_owner`）。
  - `c_base.sql`（基线 C，单独加载）：`tasks #87`（`expert_referral_enabled=0`）、`tasks #89`（双文书 `task_documents #43/#44`）、`expert_referrals` 固定 `#71` 起覆盖 PENDING/SUSPENDED/RESOLVED/WITHDRAWN（`#71–#74`），以及参数化脏数据组合（无 FORM 集、`PENDING_RELABEL`/`PENDING_TIE` 关系、空关系声明、J/M 并存、**user `#31` 的 `member_role='ANNOTATOR'` 成员行**（账户含 adjudicator 角色，用于 TC-UC12-08 兼任冲突，受 `uk_tdm_td_user` 约束不写同文书双角色行））；P3 的 `c_tc_uc12_*.sql` 承载正向最终集/快照/裁定项/BR-82 修订（含 round6 的 `unique_relation_sets #701`、`unique_relations #711–#713`、`export_snapshots #901`、修订集 `#4`/`#702`）。
- **期望 errno 清单**：`1062`（唯一键/生成列唯一：N1、N11b、N3、N4、N5、N9、`uk_av_version`、`uk_tdm_td_user`）、`1452`（外键：N2、N11c）、`3819`（CHECK：N6、N7、N10 及新增 ①–⑩、⑪ 的 CHECK 部分）、`1265`（非法枚举：N12、⑪ 非法类型码）、`0`（预期成功：N11、N7b、N8、N13、BR-82 修订写入）；P3 应用账号越权 `1142`（`audit_logs`/`export_snapshots`/`exports` UPDATE/DELETE）；strict 模式缺失无默认 NOT NULL 列为 `1364`（如 `audit_logs.event_type`）；断言取 stderr 中的错误码字符串。

### 6.4 约束边界测试

- **沿用 N1–N13**（预期错误码取自 `round6_ddl_execution.md:36-51`）：重复 ACTIVE `dedup_key`→1062；PENDING 行可暂存（rc=0）；改回 ACTIVE→1062；端点指个人命题→1452；双 FORM 命题集/关系集→1062；重复快照→1062；第二名裁定者→1062；理由去空白<10 字→3819；AUTO_PASS 带/不带理由→3819/0；M 与 J 并存允许→0；空关系理由<10 字→3819；跨基线端点→1452；非法 `doc_state`→1265；REJECTED 清零→0；BR-82 修订新集写入→0（`round6_ddl_execution.md:60`）。
- **新增边界用例（P1 落地，共 12 项 ①–⑫）**：① `chk_documents_reason`（`reason_end>text_length_utf16` 或 `end<=start`→3819）；② `chk_av_stage_status`/`chk_av_relation_ups`（PROPOSITION 带 ups / RELATION 无 ups→3819）；③ `uk_av_version` 重复版本→1062；④ `chk_prop_range`/`chk_up_range` `end<=start`→3819；⑤ `chk_re_kind`（双引用或零引用）与 `chk_re_noself`→3819；⑥ `chk_pm_status`（MAPPED 无 unique_proposition_id 或 PENDING_REMAP 带 id）→3819；⑦ `chk_upr_action`（REMOVED 带 to / KEPT 无 to）与 `chk_upr_set`（from=to）→3819；⑧ `chk_adj_submitted`（SUBMITTED 缺唯一集）→3819；⑨ `chk_er_resolved`（RESOLVED 无 conclusion/resolved_at）→3819；⑩ `chk_exp_kind`（三种列组合非法）→3819；⑪ `chk_grt_code`/`chk_rel_type_code` 非法类型→1265/3819；⑫ `uk_tdm_td_user` 同人双角色→1062。
- ⑬ 悬空 `active_unique_prop_set_id`/`active_unique_rel_set_id` 不由 FK 兜底（G9），由 `verify_migration.sql`/`checks_p2.sql` 检查脚本报错（非 DB 约束用例，计入 T9/T11 对账项）。

### 6.5 可运行命令（在仓库根执行；一律指向独立测试库/新库，不写旧库 `argument_annotator`）

- 目标库/新库初始化：`"/c/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe" -h 127.0.0.1 -P 3306 -u root -p --default-character-set=utf8mb4 < database/schema_v2.sql`（默认 27 表）；P4 启用可选缓存：`... < database/schema_v2_optional_cache.sql`（28 表）。
- 迁移（仅旧库副本→目标库）：`... --default-character-set=utf8mb4 argument_annotator_v2 < database/migrations/run_all.sql`；预检：`... -t < database/migrations/00_preflight.sql > database/reports/preflight_<ts>.txt`；对账：`... argument_annotator_v2 < database/migrations/verify_migration.sql`；备份：`bash database/migrations/00_backup.sh`。
- 夹具与约束测试：`... argument_annotator_v2_test < database/fixtures/00_seed_base.sql`，再加载 `database/fixtures/{a,a_prime,b,c_base}.sql` 之一；`python database/fixtures/run_constraint_tests.py`（断言错误码 1062/1452/3819/1265/1142/1364 或 0；由环境变量传连接参数）。
- P2 状态投影对账与自检（只读/事务内回滚）：`... -t argument_annotator_v2 < database/migrations/checks_p2.sql`（目标库验收，34 项全 `OK`）；`... -t argument_annotator_v2_test < database/migrations/checks_p2.sql`（A/A′/B：A/B/C 全 0，D02/S04=5 为 `NOTE`；c_base：C01=1、C03=2、C06=1 为脏数据设计内）；自检 `... -t argument_annotator_v2_test < database/migrations/checks_p2_selftest.sql > database/reports/checks_p2_selftest_latest.log`（前置 `schema_v2` + `00_seed_base`，27 步预期见 `database/README.md` §10）。
- qa 门禁/生命周期（qa owner）：`node tests/db/bootstrap.js`、`npm --prefix tests run test:db`、`node tests/fixtures/baseline-A.js` 等（测试库 `argument_annotator_v2_test`；测试引导 token 替换库名）。
- 要求 `sql_mode` 含 `STRICT_TRANS_TABLES`（继承 `round6_ddl_execution.md:11`）；所有命令输出并留档 MySQL 版本（8.4.9 目标 8.0.16+）。

## 7 验收标准、风险、残留事项与不做事项

**验收标准（P1 完成时逐项核对）**
- [ ] `database/schema_v2.sql` 默认 27 表在 MySQL 8.4.9 实跑创建成功（目标 8.0.16+），追加 `database/schema_v2_optional_cache.sql` 后 28 表；表名/列名/键名/约束名与附录 B（`D:774-952`）逐项一致，含 `COLLATE=utf8mb4_unicode_ci`，无 `FOREIGN_KEY_CHECKS=0` 绕过，无附录 B 之外自定义列/对象，`*_legacy` 不在 `schema_v2.sql` 中。
- [ ] 种子：`guideline_versions` `#1`（v1.2 PUBLISHED）、`guideline_element_types` 12 行（固定 id 1–12 见 §6.3；5=IS/6=Non 为 `non_proposition`/`annotation_enabled=0`，`annotation_enabled=1` 恰 10）、`guideline_relation_types` 5（1–5=S/A/J/M/I）、admin `#1`（roles `['admin','creator']`、`teaching_role='teacher'`、`can_export=0`、明文 `123456` 的旧 bcrypt 哈希）；`labels_legacy`/`teaching_practices_legacy` 在目标库存在且旧行数保留（由迁移段 10，不在 schema_v2）。
- [ ] 迁移对账报告全项 0 差异（§5 查询含草稿/归档表/拆 2 行/SUPERSEDED 基线）；迁移脚本二次执行不新增行、不报错；有备份文件与回滚演练记录；旧库 `argument_annotator` 全程只读未改动。
- [ ] 夹具 `00_seed_base.sql`（含固定用户 `#8/#11/#12/#21/#31/#99`，口令 `test123456`）+ A/A′/B/C 在含种子测试库上可独立加载（`a_prime`/`b` 自包含全量，不叠加 a/a′；`c_base` 含 `#31` 的 ANNOTATOR 脏数据成员行，`a_prime` 不建 `#31` 成员行）；`run_constraint_tests.py` 中 22 正向 + N1–N13 + 新增 12 项（①–⑫）全部 PASS（预期错误码逐条匹配）；qa `tests/db/constraints.test.js` 调用同一脚本通过；BR-82 修订正向写入 PASS；`tests/db/` 不维护第二份夹具/DDL；GAP-006 因 `00_seed_base.sql` 含 `#31` 可关闭。
- [ ] 旧数据只读展示字段可按 DB-Q4 查询：旧 final `doc_state IN (ADJUDICATED,EXPORTED)` 且两个 active 指针指向 FORM 集；`documents.reason_text` 由 `slice(reason_start,reason_end)` 派生；`text_length_utf16 = source_text.length`（样例 `documents #1` 为 33、`propositions #1001` slice 断言通过）；`relation_endpoints` 端点角色/type 正确；`export_snapshots.snapshot_json.legacy=true`；`exports` 任务级形 `manifest_json.legacy=true`/`file_path='legacy/<id>'`/`created_by` 回退 `#1`；`adjudications.legacy_decisions_json` 存在且拆 2 行 `SUBMITTED`；不伪造 `adjudication_items`；不建视图/触发器/存储过程。
- [x] P3：`database/grants/app_account_grants.sql` 交付（`laas_app@localhost`、`laas_app@127.0.0.1`、占位口令、v2 库 DML；`audit_logs`/`export_snapshots`/`exports` 仅 SELECT/INSERT），实测越权 1142；C 类 `c_tc_uc12_*.sql` 覆盖 TC-UC12-01～17 DB 断言；`laas_app` 对 `argument_annotator` 无权限。
  - **2026-12-31 状态：已完成**（脚本与 4 个 P3 夹具落盘并实跑，见 §8 与 `database/reports/p3_grants_fixtures.md`）：`laas_app` 建号 + 常规表 DML + 受限三表 UPDATE/DELETE 实测 **1142** + 旧库/其他库 1142 + `SHOW GRANTS` 仅表级，均已实跑；R-2、`*_legacy`、`#702`、loader 口径按 lead 裁决落定。
- [x] P4（DB 侧）：`database/teaching_schema.sql` 15 张 `teaching_*` 表落盘并实跑（教学↔生产零 FK 交叉、独立/反向/重复加载 rc=0、零视图/触发器/存储过程）；`schema_v2_optional_cache.sql` 核对 27→28（附录 B 口径，未改动）；授权脚本新增 15 表 CRUD 且 P3 三张只增表 1142 回归通过；**`fixtures/teaching_demo.sql` 教学演示最小底座已交付（§9.5）**；教学端到端不在本角色范围。
  - **2026-12-31 状态：DB 侧已完成**（实跑结论见 §9 与 `database/reports/p4_teaching_schema.md`）；未验证项见 §9.4/§9.5。
- [ ] 时序：P1 期间 app 仍连旧库；P2 `DB_NAME` 切 v2 与 backend 路由/审计改造同批（`checks_p2.sql` 同里程碑）；db 不修改 `server/`、`frontend/`、`docs/` 正文（本 spec 与 plan 除外）；提交统一由主 Agent 执行（`db-migration: <摘要>`），本角色不自行 amend/rebase/push。

**风险**
1. 草稿任务 `source_text=''` 多条 → `uk_documents_hash` 冲突（`schema.sql:55-56` 旧可空串；`D:784` 新 `NOT NULL UNIQUE`）：按 Q-DB-05 草稿不迁、归档计数，不伪造哈希。
2. 非 final 个人关系无 FORM 集：按 Q-DB-04 建 `SUPERSEDED` 基线条目（不占 FORM 唯一键）；需保证 `uk_ups_round_rev`/`uk_ups_formed` 不冲突与端点 / 基线一致，verify 断言每文书 FORM ≤1。
3. 旧 `exports` 与新 `chk_exp_kind`、`file_path/created_by/guideline_version_id NOT NULL` 冲突（G1），旧导出静态路径已下线：按 Q-DB-02 任务级形 + 受控路由/ NULL。
4. 旧 `audit_logs.event_type` 无映射（G3）：显式映射表覆盖 10 值 + 未匹配归档 `audit_logs_legacy`；旧路由与切库不同批会导致 500/越权失败，必须同批（P2）。
5. 旧 `propositions.start/end` 可空/越界、旧端点 JSON 解析失败（<2/环/未知引用）导致行无法入库；`PENDING_RELABEL` 需 `status_reason='LEGACY_MIGRATION'`；按预检清单+归档。
6. 理由长度 `CHAR_LENGTH`（码点）与 UTF-16 码元差异（G6）；换行/制表空白 `TRIM` 仅去空格，与服务层 `trim` 口径需对齐（登记交 backend，迁移不重算理由）。
7. 本机 MySQL 凭据/实例未验证；误连旧库 `argument_annotator` 会破坏基线数据 → 迁移/测试一律指向独立 `_test`/新库；凭据仍待用户提供（BL-1 剩余环境项）。
8. 旧库同人兼任标注者+裁定者冲突（`uk_tdm_td_user`）无已裁决处置：preflight 先计数并出清单；若 >0 交 lead 定处置（不静默双角色/不伪造）。
9. `documents #1` 样例长度笔误（DB-Q4 所写 27 实际 33）若照抄会使前端 `source_text.length` 断言失败：夹具以 `len(source_text)` 生成并写入 `database/README.md`（按 §5 已修正为 33）。

**已裁决事项（2026-12-28，用户已接受默认口径；BL-1 仅余凭据环境阻塞）**
- **Q-DB-01（目标库/文件/测试库）**：新建 `argument_annotator_v2`（显式 `utf8mb4_unicode_ci`）+ `database/schema_v2.sql`（默认 27 表，`granularity_comparisons` 注释块保留）+ `database/schema_v2_optional_cache.sql`（启用 28 表）；测试库 `argument_annotator_v2_test`（`TEST_DB_NAME` 默认）；旧库只读、旧 `schema.sql`/`reset.sql` 不改；脚本布局见 §1。
- **Q-DB-02（旧 exports 形态/G1）**：任务级 `manifest_json={"snapshot_ids":[...],"legacy":true}`、`task_document_id/snapshot_id=NULL`、`file_path='legacy/<旧id>'`、`created_by` 缺失回退 admin `#1`、`format` 规范化、`guideline_version_id=1`、`download_url` 受控路由或 NULL。
- **Q-DB-03（旧 adjudications）**：拆 2 行 `PROPOSITION`/`RELATION` 均 `SUBMITTED`、`round_no=1`、共享 `legacy_decisions_json`；无效/冲突旧行整条归档 `adjudications_legacy` 并计数；不伪造 `adjudication_items`。
- **Q-DB-04（非 final 个人关系）**：为每个所需版本建 `status='SUPERSEDED'` 基线唯一命题集并配 `unique_propositions`（不占 FORM），保留可查；仅不可解析行归档 `relations_legacy`。
- **Q-DB-05（草稿）**：`is_created=0` 或 `source_text=''` 草稿不进 `documents` 数据池，preflight 与对账归档草稿清单保留，不伪造哈希。
- **Q-DB-06（audit_logs 映射/admin）**：显式 `action→event_type` 覆盖 9 类 + `ACCESS_DENIED`，未匹配归档 `audit_logs_legacy` 计数；admin/旧用户 `can_export=0`；strict 缺 `event_type` 1364；应用账号 no UPDATE/DELETE 1142。
- **Q-DB-07（命名/COLLATE/G8）**：`*_legacy` 命名接受；目标脚本显式 `COLLATE=utf8mb4_unicode_ci`；G8 修订复合外键暂不做（登记待定增强）。
- **G1～G9**：均已按 §3.3 处置（G1～G3、G7、G8 已裁决；G4～G6、G9 已确认）。
- **仍待环境（BL-1 剩余项）**：本机 MySQL 8.4.9 的 root/测试账号凭据与是否可建库未验证；`run_constraint_tests.py`、迁移、对账、备份演练等实跑验收待凭据到位后执行并在 `database/reports/` 留档（不得以未执行写成通过）。MySQL 凭据请用户/主 Agent 提供，脚本不写死。

**残留需 lead 确认的小项**
- R-1：旧库同人兼任标注者+裁定者冲突行的最终处置（Q-DB/BL 均未单列；T7 preflight 出计数；建议默认保留 `ANNOTATOR` 行、冲突裁定人入报告并由 lead 决定；仅当计数 >0 触发）。
- R-2：backend BE-Q5 建议的可选加固——`idempotency_records` 是否同样收回 `UPDATE/DELETE`（仅 `SELECT,INSERT`）；db 默认按 DB-Q3 #4 只对 `audit_logs`/`export_snapshots`/`exports` 收权，若 backend 确认无更新/删除则在 T12 一并写入（不阻塞当前口径）。
- R-4（P2 发现的设计矛盾，待 lead 裁决，db 未改契约）：设计表 5-1（`D:300`）同句既写「按阶段序取未终止文书中最落后阶段」，例却写「两份文书分别为 `PROPOSITION_ANNOTATING` 与 `PENDING_ANNOTATION` → 任务投影 `ANNOTATING`」。按「最落后（min）」应得 `PENDING_ANNOTATION`；`docs/specs/backend-modules.md:237/278` 与夹具 `c_base`/TC-UC14-13（`ADJUDICATED` + `RELATION_ADJUDICATING` → 任务 `PENDING_RELATION_ADJUDICATION`）均支持 min、max 不成立。`checks_p2.sql` 按 min 实现并登记本项；若 lead 裁决改为 max，须同步改 `checks_p2.sql` A01 投影表达式与 backend/kernel 状态机。
- R-5（P2 发现的 DRAFT 口径差异，待 lead/backend 确认）：设计表 5-1 注「`DRAFT` 仅在 E01 前存在（无 `task_documents` 行）」，而 `docs/specs/backend-modules.md` 的 `POST /tasks`（`documentIds`）与 `PUT /tasks/:taskId` 在 `DRAFT` 期即写 `task_documents`（默认 `doc_state='PENDING_ANNOTATION'`）。`checks_p2.sql` 对此不做硬失败：A01 跳过 `DRAFT` 任务、A02 仅要求 DRAFT 期文书为 `PENDING_ANNOTATION`，并以 E01 提示项输出 DRAFT 含配置行的任务数（`NOTE`）。

**不做事项**
- 本轮不写任何 DDL/迁移/夹具代码，不执行 mysql 与 git；不改 `server/`、`frontend/`、`docs/` 正文（本 spec 与 plan 除外）。
- 不执行生产库或未备份的破坏性操作；不伪造旧裁定理由/`adjudication_items`、不伪造旧草稿 `source_hash`、不伪造双角色成员；不修改附录 B 契约或自行裁决 G1–G9（已按已裁决口径固定，新矛盾只报告）。
- 不实现旧接口 410/服务层校验/状态机（backend 职责），不改 `server/.env`/`DB_NAME` 切换（team-lead/backend）；P4 `teaching_*` 具体 DDL 留待 P4；不以服务层校验替代 DB 约束；不建视图/触发器/存储过程。

## 8 P3 交付与实跑记录（T12，2026-12-31）

**交付物（均在 `database/`）**

| 文件 | 内容 | 状态 |
|---|---|---|
| `grants/app_account_grants.sql` | 两个 host 建号（占位口令）+ 27 条逐表 GRANT/host；3 张只增表仅 `SELECT,INSERT`；末尾可选块（`granularity_comparisons`、`*_legacy` 只读、R-2 收紧、口令轮换、回滚、核对 SQL）默认注释 | 落盘；静态核对 + 语法探针 + **2026-12-31 实跑全部通过**（见下） |
| `fixtures/c_tc_uc12_final.sql` | TC-UC12 正向终态：`unique_relation_sets #701`（基线 `#3`）、`unique_relations #711–#713`、7 条 `unique_relation_endpoints`、`export_snapshots #901`、`adjudications #55 SUBMITTED`、`adjudication_items` 3×`AUTO_PASS`、`idempotency_records`（`K1`）、`audit_logs` 1 行、终态布局 `#701`、`task_documents #42 ADJUDICATED v9`、`tasks #88 ADJUDICATED` | 落盘 + 实跑通过 |
| `fixtures/c_tc_uc12_revision.sql` | TC-UC12-13 修订终态：`unique_proposition_sets #3 SUPERSEDED`/`#4 FORMED`（`revision_no=2`）、`unique_propositions #201–#205`（`#202 RELABELED`）、`unique_proposition_revisions` 5 行、`relations #301/#303` `ACTIVE`、`#311` `REJECTED`、`#302/#312` `ACTIVE` 键不变、`unique_relation_sets #702`（基线 `#4`）、`#711–#713` + 7 端点(`baseline_prop_set_id=#4`)、`export_snapshots #901`、`adjudication_items` 4 行（2×`RESOLVE_RELABEL`）、幂等 `K7`、`audit_logs` 4 行 | 落盘 + 实跑通过 |
| `fixtures/c_tc_uc12_role_cycle.sql` | TC-UC12-04c：3 命题（`#101–#103`）+ 两版本各 `A(p1,p2)`/`S(p2,p3)`/`S(p3,p1)`（角色图闭环）+ 草稿布局 3 命题/3 关系图元、无孤立节点 → 失败面仅 `BR-87.ROLE_GRAPH` | 落盘 + 实跑通过 |
| `fixtures/c_tc_uc12_empty_relations.sql` | TC-UC12-05a/05b：`#31/#32` 均无 `relations` 行、`#55 DRAFT`、草稿布局 5 命题图元 0 关系图元 | 落盘 + 实跑通过 |
| `fixtures/c_base.sql` | 仅文件头注释：P3 夹具为自包含终态、不叠加本文件 | 注释同步 |
| `README.md` §11 | 授权脚本口径/命令/验证表 + P3 夹具表/加载规则/口径 5 条 | 已更新 |
| `reports/p3_grants_fixtures.md` | P3 实跑报告（含阻塞与协调项） | 已落盘（入库） |

**实跑结论**（MySQL 服务端 26.7.0 / 客户端 8.4.9；夹具在 shard 库 `argument_annotator_v2_dbwork_test`，未触碰 `argument_annotator_v2_test`；授权在本地实例以 root 执行脚本、`laas_app` 验证）

- 四个夹具逐一在 `schema_v2.sql`（27 表）+ `00_seed_base.sql` 上加载 **0 报错**；上表所列 id/状态逐条断言符合。
- `migrations/checks_p2.sql` 在四个夹具上 **A/B/C 与 S01–S03 全 0**，仅 `D02`/`S04`=5（`NOTE`，夹具库未迁移属正常）。
- 夹具纯数据校验：按 qa `assertPureDataFixture` 同一正则扫描去注释后的正文，4/4 无禁用语句。
- 授权脚本静态：授权表集合与 `schema_v2.sql` 逐表一致（27/27）；每 host 27 条 GRANT（24 常规 + 3 受限）。
- 授权脚本实跑（2026-12-31 补跑）：连续 3 次执行 rc=0（幂等）；`laas_app@localhost`/`@127.0.0.1` 建立（插件 `caching_sha2_password`）；每账号 `TABLE_PRIVILEGES` 102 行/27 表（24×4+3×2、`SUM(UPDATE|DELETE)=48`）、`SCHEMA_PRIVILEGES` 0 行、`USER_PRIVILEGES` 仅 `USAGE`、非 v2 授权 0 行；常规表 `SELECT`/`UPDATE`/`DELETE`/`INSERT` 全部 rc=0；`audit_logs`/`export_snapshots`/`exports` 的 `SELECT`/`INSERT` 通过而 `UPDATE`/`DELETE` **6 条全部 1142**；`argument_annotator`/`lab6`/`northwind`/`argument_annotator_v2_test` 均 1142、`USE argument_annotator` 1044；`CREATE TABLE`/`DROP TABLE`/`GRANT`→1142、`CREATE DATABASE`→1044、`CREATE USER`→1227；事务内真实写入（`users`/`audit_logs`/`idempotency_records`）后 `ROLLBACK` 无残留（计数 `7/3/0` 前后一致）；执行前后其他 19 个账号 `SHOW GRANTS` 快照 **diff 为空**。

**裁决落点（lead 2026-12-31）**

1. **R-2**：`idempotency_records` 在 P3 **保持常规表权限**（不收紧；脚本 §4.2 留作 P4/后续可选项）。
2. **`*_legacy`**：保持**零权限**（不授 `SELECT`；脚本 §4.3 留作后续备用）。
3. **夹具 id**：修订终态唯一关系集沿用 **`#702`**（qa `ids.js` 与 §6.3 一致）；设计表 7-1 TC-UC12-13 ④ 的 `#701` 由 docs（T8）回写文案，夹具不改。
4. **qa loader**：保持自包含终态口径（`00_seed_base.sql` + 单个 `c_tc_uc12_<variant>.sql`，不叠加基线）；由 lead 转告 qa 改 `tests/db/fixtures.js`，db 不改 `tests/`。
5. **认证插件**：保持服务端默认（`caching_sha2_password`）。
6. **占位哈希**：口径保留（qa 以参数化 `applySql` 覆写 `request_hash` 或串行 HTTP 前置）。

**未验证 / 非本角色范围**

1. 未在 MySQL **8.4.9 服务端**复跑（服务端 26.7.0；P3 新增为 DML 夹具与 GRANT 语句，8.0.16+ 语法）。
2. P3 e2e / 后端联调（TC-UC12-01～17 HTTP 路径、导出/审计实值）不属本角色。
3. 本机已创建 `laas_app@localhost`/`@127.0.0.1`（本地测试口令，非生产）；回收用脚本末 §4.5 `REVOKE ALL … / DROP USER …`。

**遗留观察（不阻塞交付）**

- 设计表 7-1 TC-06 的 `blockingItems` 示例写 `relationIds:[301,311]`、TC-09 写“#31 J 与 #32 M 并存”，而 `c_base.sql` 中 doc #42 的 `PENDING_RELABEL` 只有 `#301`（`#311` 属 doc #41/task #87），J/M 同在 av #31（`#303`/`#304`）；“PENDING_REMAP 仅 warnings”在 `c_base` 无 `proposition_mappings` 行时复现性偏弱（qa `fixtures.test.js` 已断言四个基线 `proposition_mappings=0`，db 不擅自加行）。如需精确复现，可由 db 追加 `c_tc_uc12_pending.sql` 变体，待 lead/qa 确认后再做。

## 9 P4 交付与实跑记录（T13，2026-12-31）

### 9.1 交付物（均在 `database/`）

| 文件 | 内容 | 状态 |
|---|---|---|
| `teaching_schema.sql` | 15 张 `teaching_*` 表 DDL（`CREATE TABLE IF NOT EXISTS` 幂等；无视图/触发器/存储过程/事件/种子；表间 22 内部 FK、与生产表零 FK；含表清单/假设/核对 SQL 注释块） | 落盘 + 实跑通过 |
| `schema_v2_optional_cache.sql` | 可选缓存第 28 表（与 `schema_v2.sql` 末段注释块逐字一致） | **未改**；核对 27→28 通过 |
| `grants/app_account_grants.sql` | 新增 §4（15 张 `teaching_*` 逐表 CRUD，两 host）；原 §4 可选块顺延 §5 并增 §5.2 教学可选收紧 | 落盘 + 实跑通过（3 次幂等） |
| `README.md` | §1 文件清单、§3.10 命令、§11.1 权限表/交叉引用更新、新增 §12（表清单/隔离/假设/加载顺序/计数/核对 SQL/授权变更/实跑） | 已更新 |
| `reports/p4_teaching_schema.md` | P4 实跑报告（表/约束统计、24 例探针、计数矩阵、权限矩阵、假设与未验证项；§6 为 2026-12-31 追加的教学演示夹具实跑） | 已落盘（入库） |
| `fixtures/teaching_demo.sql` | **2026-12-31 追加**：P4 教学演示/测试最小底座（班级 `#1/#2`、成员 `#1–#8`、知识点 `#1–#5`；纯数据 `INSERT IGNORE` 可重复加载；§9.5） | 落盘 + 实跑通过 |
| `docs/specs/db-migration.md`、`docs/plans/db-migration.md` | 本记录与 T13/M6 状态 | 已更新 |

### 9.2 表清单与口径（15 张，附录 B 28 表之外）

`teaching_classes`、`teaching_class_members`、`teaching_knowledge_points`、`teaching_exercises`、`teaching_exercise_items`、
`teaching_item_knowledge_points`、`teaching_publications`、`teaching_result_sets`、`teaching_propositions`、`teaching_relations`、
`teaching_relation_endpoints`、`teaching_layouts`、`teaching_comparisons`、`teaching_diff_items`、`teaching_reviews`。
（表名/用途/约束逐表见 `database/README.md` §12.1；结构统计：PK 15、UNIQUE 24、FK 22（全部教学表间）、CHECK 24。）

**设计未冻结处的假设（按 RID-F6-01～20 最小集；如需调整由 lead 裁决后改脚本，附录 B 契约不受影响）**：
1. 表名沿用设计 `round3_R2_领域建模者.md:351` 教学子域命名 + 最小补充 5 表（classes/class_members/knowledge_points/item_knowledge_points/reviews）；后端 API `practice` 即 `teaching_exercises`。
2. 标准答案与学生作答同表 `teaching_result_sets(result_kind)`（SRS B.1/B.2“结构相同、用途不同”）；生效标准答案唯一由生成列 `effective_flag` + `uk_trs_item_effective` 兜底。
3. 机器不产出分数/对错：`teacher_score`（0–100）/`teacher_grade`/`teacher_comment` 仅在 `teaching_comparisons`（当前生效）与 `teaching_reviews`（append-only 留痕，含 `adjustments_json`）；机器侧仅 `diff_count`/`machine_stats_json`/`granularity_hint_json`（`blocking:false`）。
4. `diff_type` 7 值：`MISSING`/`EXTRA`/`PROPOSITION_BOUNDARY`/`PROPOSITION_LABEL`/`RELATION_TYPE`/`RELATION_DIRECTION`/`RELATION_NESTING`（MISSING=标准有学生缺、EXTRA=学生多标；对象列非空性由 `chk_tdi_objects` 强约束）。
5. `teaching_exercises.class_id` 单班归属（与 `docs/specs/backend-modules.md` §2.2(g) `classId` 一致）；`teaching_publications(exercise_id,class_id)` 唯一支撑重复发布幂等，`publication_id` 进结果集支撑班级隔离。
6. `teaching_classes`/`teaching_class_members`/`teaching_reviews` 的“只读缓存/只增留痕”为服务层规则，DB 权限按常规 CRUD（需收紧时启用授权脚本 §5.2）。
7. 站内通知消息表（D:170）属 kernel/notify，不在本脚本；教学夹具不在 T13（约束边界用 24 例事务内探针验证，未落夹具以免与 qa `fixtures/` 纯数据校验冲突）。
8. 教学表与生产表**零 FK**：生产对象引用一律“逻辑引用”列（`users.id`、`documents.id`、`guideline_versions.id`、`guideline_element_types.id`、`guideline_relation_types.id`、`task_documents.id`），由服务层按 D-12 校验；教学数据默认不回流（无反向指针/触发器）。

### 9.3 计数与加载口径

- 附录 B 表（不含 `teaching_*`、`*_legacy`）：`schema_v2.sql` **27**；+`schema_v2_optional_cache.sql` **28**（含 `granularity_comparisons`）。
- 含教学表库内总数：27+15=**42**；28+15=**43**；已迁移目标库（另 5 张 `*_legacy`，含 `teaching_practices_legacy`）=**47**（启用缓存 48）。
- **`teaching_*` 不计入附录 B 27/28 断言**；统计教学表须 `table_name LIKE 'teaching\_%' AND table_name NOT LIKE '%\_legacy'`（`teaching_practices_legacy` 也以 `teaching_` 开头）。
- 加载顺序：`schema_v2 → [optional cache] → teaching_schema → grants`；`teaching_schema` 与 `schema_v2` 零依赖（先/后/独立加载均 rc=0 已验）。
- `schema_v2_optional_cache.sql` 无 `IF NOT EXISTS`（与 `schema_v2.sql` 注释块逐字一致，未改）：重复执行报 1050 属预期；`granularity_comparisons` 授权留在授权脚本 §5.1 注释块（表存在时才可 GRANT，否则 1146）。

### 9.4 实跑结论与未验证项

实跑（MySQL 服务端 26.7.0 / 客户端 8.4.9；shard `argument_annotator_v2_dbwork_test` + 目标库 `argument_annotator_v2`；未触碰 `argument_annotator_v2_test`）：
`teaching_schema.sql` 27→42、重复加载 rc=0、反向加载 15→42、可选缓存 43（附录 B 28）、零跨表 FK 0、15 表全部 InnoDB+`utf8mb4_unicode_ci`、视图/触发器/routines 0；
24 例约束探针（1062×5、3819×15、1452×3、1451×1 等）全部符合预期、`ROLLBACK` 后 0 残留；目标库 additive 32→47 且既有数据行数不变、教学表 0 行；
授权脚本 3 次 rc=0、每 host `TABLE_PRIVILEGES` 162 行/42 表、`SHOW GRANTS` 43 行、教学表 SELECT/UPDATE/DELETE 15/15 与事务内 INSERT 通过、
P3 三张只增表 UPDATE/DELETE 6 条 1142、`teaching_practices_legacy`/旧库 1142、`CREATE TABLE`/`GRANT` 1142、其他 19 账号 `SHOW GRANTS` diff 空。
详见 `database/reports/p4_teaching_schema.md`。

**未验证 / 后续**：① 未在 MySQL 8.4.9 服务端复跑（服务端 26.7.0；仅用 8.0.16+ 特性）；② 教学演示夹具已于 2026-12-31 追加交付（§9.5，仅最小底座；练习及下游由 API 创建），**教学端到端（HTTP/UI）仍属 backend/qa**；若测试库同时加载 `teaching_schema.sql`，统计附录 B 表须排除 `teaching_%`、统计教学表须同时排除 `%_legacy`（§9.3）；③ `diff_type`/`item_type`/`status`/`source` 等枚举为未冻结口径的最小假设，backend P4 冻结 DTO/bizCode 后如有偏差由 lead 裁决改本脚本；④ 站内通知消息表（D:170）与目标库可选缓存启用（含 §5.1 授权）未做，按 lead/backend P4 排期。

### 9.5 教学演示/测试夹具 `fixtures/teaching_demo.sql`（2026-12-31 追加）

**交付**：`database/fixtures/teaching_demo.sql`（纯数据 3 条 `INSERT IGNORE INTO`：`teaching_classes` 2 + `teaching_class_members` 8 + `teaching_knowledge_points` 5；
无 DDL/种子/`USE`/`CREATE DATABASE`/UPDATE/DELETE/`SET FOREIGN_KEY_CHECKS=0`；不写生产表；不写 `teaching_exercises` 及下游；不改 `teaching_schema.sql`、不改授权脚本）。

**加载顺序**（测试/分片库；`schema_v2.sql` 与 `teaching_schema.sql` 需 token 替换库名）：
`schema_v2.sql`（27 表 + 种子 admin `#1`）→ `teaching_schema.sql`（+15 → 42 表）→ `fixtures/00_seed_base.sql`（夹具用户 `#8/#11/#12/#21/#31/#99`）→ `fixtures/teaching_demo.sql`。
顺序理由：`teaching_class_members.user_id` 是逻辑引用 `users.id`（教学表对 `users` 无 FK、DB 不拦悬空），缺前置会让成员行悬空、后端 `findTeachingUser` 直接 401。
本夹具与 A/A′/B/C/`c_tc_uc12_*` 分写不同表域、**无 id 冲突**，可共存；加载后表数 42（附录 B 27 不变）。

**固定 id 与跨班布局**：

| 对象 | 固定 id / 值 |
|---|---|
| 班级 | `#1` `EXT-CLASS-2026-A`（term `2026-2027-1`）、`#2` `EXT-CLASS-2026-B`（`2026-2027-2`） |
| 成员（class, user, role） | `#1`(1,21,teacher)、`#2`(1,1,teacher)、`#3`(1,8,student)、`#4`(1,11,student)、`#5`(1,12,student)、`#6`(2,1,teacher)、`#7`(2,31,student)、`#8`(2,99,student) |
| 学生名册数 | class 1 = 3（`#8/#11/#12`）、class 2 = 2（`#31/#99`）（参与率分母 `CLASS_ROSTER`） |
| 知识点 | `#1 KP-GF`(GF/EASY)、`#2 KP-GM`(GM/MEDIUM)、`#3 KP-SM`(SM/MEDIUM)、`#4 KP-SF`(SF/EASY)、`#5 KP-GM-L`(GM-L/HARD) |

**场景**：教师跨班 403（`#21` 仅 class 1 教师 → class 2 `NOT_CLASS_TEACHER`）；学生跨班 403（`#8/#11/#12`→class 2、`#31/#99`→class 1，`NOT_IN_CLASS`）；
角色不符（`#21` 打学生端点 `NOT_STUDENT`、`#8` 打教师端点 `NOT_TEACHER`）；本班教师（`#21`→c1、`#1`→c1+c2）；本班学生作答（c1 的 `#8/#11/#12`、c2 的 `#31/#99`）。
**取舍**：admin `#1` 同任两班教师（演示/管理员不被 403 锁死），故教师跨班仅单向可测；如需双向另造教师账号或临时删成员 `#2`。

**实跑**（MySQL 服务端 26.7.0 / 客户端 8.4.9；分片库 `argument_annotator_v2_dbwork_test`；**未触碰 `argument_annotator_v2_test`**）：
四步加载全 rc=0；`classes=2 / members=8 / kps=5`，`teaching_exercises` 及下游全 0；class 1 `teachers=2/students=3`、class 2 `teachers=1/students=2`；
8 成员全部命中 `users` 且 `users.teaching_role = member_role`（0 行不一致）；5 个 `element_type_code` 全部命中指南 v1.2 code；
重复加载 rc=0（仅 15 条 `1062` `INSERT IGNORE` 警告）；先插 1 条 `teaching_exercises`(class 1) 再重载 rc=0 且该行保留；
纯数据扫描（qa 同正则，去注释）0 命中、3 条语句均 `INSERT IGNORE INTO`；5 例约束探针（重复 `external_class_id`/同班同用户/重复 `kp_code` → 1062、非法 `member_role` → 1265、不存在 `class_id` → 1452）全部符合且不留行；
分片库收尾 42 表 + 夹具行在位（`exercises=0`，自增 classes=3/members=9/kps=6）。

**授权脚本复核**：`grants/app_account_grants.sql` **§4 已含 15 张 `teaching_*` 逐表 CRUD**（两 host 各 15 条 = 30 条，T13 已交付实跑）；
静态核对 `teaching_schema.sql` 15 表 ↔ §4 表集合缺 0/多 0，权限集恒为 `SELECT, INSERT, UPDATE, DELETE`，`__APP_DB_PASSWORD__` 占位仍 6 处；
在线只读核对目标库 `argument_annotator_v2` 的 `TABLE_PRIVILEGES`：两 host 各 60 行/15 表、`laas_app` 共 42 表（27+15）。
**结论：无需改授权脚本**；`docs/specs/backend-modules.md` §10.4 “未含 `teaching_*`”属过期描述，由 backend/lead 决定是否回写（本角色不改该正文）。

**未验证 / 后续**：① 夹具仅最小底座，**未预置练习及下游**（有意：由 qa/演示经 HTTP API 创建，避免与 API 自增 id/状态机抢数据）；② 本角色**未改 `tests/`**——qa 是否把 `teaching_schema.sql` + `teaching_demo.sql` 纳入 `tests/db/bootstrap.js`/`fixtures.js` 与 `tests/fixtures/ids.js` 由 qa/lead 决定（加载后表数 42，qa 既有 27/28 断言发生在教学加载之前，不受影响）；③ 未做教学 HTTP/UI 端到端（backend/qa 范围）。

