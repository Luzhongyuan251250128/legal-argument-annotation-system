# database/ 说明（LAAS 数据库与迁移）

> 角色：db-migration；唯一写入范围 `database/`；依据 `docs/specs/db-migration.md`、`docs/plans/db-migration.md`。
> 目标库 `argument_annotator_v2`（`schema_v2.sql` 默认 **27 表**，启用 `schema_v2_optional_cache.sql` 后 **28 表**）；
> 测试库 `argument_annotator_v2_test`；旧库 `argument_annotator`（历史基线，迁移期间**只读**）。
> 环境：MySQL **≥ 8.0.16**（CHECK / STORED 生成列 / 复合外键 / 生成列唯一键）；本机实测服务端 **26.7.0**、
> 客户端 `mysql Ver 8.4.9`；`sql_mode` 必须含 `STRICT_TRANS_TABLES`；`--default-character-set=utf8mb4`。

## 1 文件清单

| 路径 | 作用 |
|---|---|
| `schema.sql`、`reset.sql` | **旧库** `argument_annotator` 历史基线（12 表），本次不改内容、不再用于新装 |
| `schema_v2.sql` | 目标库**唯一** DDL + 唯一一份种子（27 表；`granularity_comparisons` 以注释块保留） |
| `schema_v2_optional_cache.sql` | 可选缓存表 `granularity_comparisons`（执行后 27 → 28 表，P4 启用；无 `IF NOT EXISTS`，重复执行报 1050 属预期） |
| `teaching_schema.sql` | **P4**：15 张 `teaching_*` 独立物理表 DDL（附录 B 28 表之外；`IF NOT EXISTS` 幂等；与生产表**零 FK 交叉**；含表清单/假设/核对 SQL，见 §12） |
| `fixtures/00_seed_base.sql` | 夹具公共前置：夹具用户 `#8/#11/#12/#21/#31/#99` |
| `fixtures/teaching_demo.sql` | **P4**：教学演示/测试最小底座（纯数据 `INSERT IGNORE`：`teaching_classes` #1/#2、`teaching_class_members` #1–#8 跨班布局、`teaching_knowledge_points` #1–#5 `KP-GF/KP-GM/KP-SM/KP-SF/KP-GM-L`）；加载顺序 `schema_v2 → teaching_schema → 00_seed_base → 本文件`（见 §13） |
| `fixtures/a.sql` | 基线 A（待关系裁定） |
| `fixtures/a_prime.sql` | 基线 A′（关系裁定草稿 + 代理对样例，自包含 A 全量行） |
| `fixtures/b.sql` | 基线 B（A′ + 草稿布局，自包含） |
| `fixtures/c_base.sql` | 基线 C（脏/边界：PENDING_RELABEL/TIE、J/M 并存、空关系声明、专家裁决四态、#31 兼任成员行、无 FORM 集） |
| `fixtures/c_tc_uc12_final.sql` | **P3**：TC-UC12 正向终态（`unique_relation_sets #701`、`unique_relations #711–#713`、`export_snapshots #901`、`#55 SUBMITTED`、幂等 K1）；**自包含**，不叠加基线 |
| `fixtures/c_tc_uc12_revision.sql` | **P3**：TC-UC12-13 BR-82 修订终态（`#3 SUPERSEDED`、`#4 FORMED`、`unique_propositions #201–#205`、修订映射 5 行、`unique_relation_sets #702`、`#901`、幂等 K7）；**自包含** |
| `fixtures/c_tc_uc12_role_cycle.sql` | **P3**：TC-UC12-04c 角色图成环（仅 `BR-87.ROLE_GRAPH` 失败；3 命题/3 关系闭环，图元数一致无孤立节点）；**自包含** |
| `fixtures/c_tc_uc12_empty_relations.sql` | **P3**：TC-UC12-05a/05b 空关系（关系候选集为空、#55 DRAFT、5 命题图元 0 关系图元）；**自包含** |
| `grants/app_account_grants.sql` | **P3+P4**：应用账号 `laas_app@localhost` / `@127.0.0.1` 逐表授权（口令占位 `__APP_DB_PASSWORD__`；附录 B 常规表 24 张 CRUD、`audit_logs`/`export_snapshots`/`exports` 仅 `SELECT,INSERT`、**P4 `teaching_*` 15 张常规表 CRUD**） |
| `fixtures/run_constraint_tests.py` | 约束边界测试**唯一实现**（55 例：正向夹具 8 + N1–N13 16 + ①–⑫ 22 + 参考 4 + `legacy-docs` JSON 校验 4；退出码 0/非 0；末行 `ALL_PASS`/`SOME_FAILED`） |
| `fixtures/legacy-docs.sample.json` | **FE-Q4/DB-Q4 旧文书回归样例**（3 份：普通多段 / 含 emoji 代理对 / 连续空行与连续空格；纯 JSON、不写库；`run_constraint_tests.py` 的 `JSON-0..JSON-3` 校验可解析与 UTF-16 切片回环一致） |
| `migrations/00_preflight.sql` | 旧库只读预检（26 项 + 2 张明细表） |
| `migrations/00_backup.sh` | 迁移前备份 + 可选还原演练（`VERIFY=1`） |
| `migrations/01_users.sql` … `10_legacy_tables.sql` | 分段迁移（各自可重入、段尾 `SIGNAL` 校验） |
| `migrations/run_all.sql` | 迁移总入口（按序 `SOURCE` 01–10） |
| `migrations/verify_migration.sql` | 对账（46 项 `item/old_cnt/new_cnt/diff/status`，应全 `OK`） |
| `migrations/checks_p2.sql` | **P2 状态投影对账**（只读；`code/item/violations/status`；A 投影 A01–A05、B 活动指针/快照 B01–B14、C DocEvent 派生守卫 C01–C08、D 归档 D01–D02、E 提示 E01、S 汇总 S01–S04） |
| `migrations/checks_p2_selftest.sql` | **P2 合成状态流自检**（事务内模拟 E01–E15 合法迁移序列 + 4 个负例，每步 `SOURCE checks_p2.sql`，结束 `ROLLBACK` 不落数据；仅 `_test` 库） |
| `migrations/99_rollback.md` | 备份/回滚/演练说明 |
| `migrations/sample_old_data.sql` | **仅本地演练**：旧库合成样例数据（不进生产；用于迁移/对账实跑） |
| `reports/reconciliation.md` | P1 迁移对账与幂等演练报告（实跑结论） |
| `reports/p3_grants_fixtures.md` | **P3** 授权脚本与 `c_tc_uc12_*` 夹具的实跑验证报告（授权建号/权限矩阵/越权 1142 实测、夹具断言、lead 裁决落点与遗留项） |
| `reports/p4_teaching_schema.md` | **P4** 教学物理表 `teaching_*` DDL + 可选缓存核对 + 授权更新 + 教学演示夹具的实跑验证报告（15 表/22 FK/24 CHECK、零跨表 FK、24 例约束探针、28/42/43/47 计数、`laas_app` 权限矩阵与越权 1142、`teaching_demo.sql` 计数/布局/约束探针） |
| `reports/preflight_*.txt`、`reports/verify_*.txt`、`backup/` | 运行产物，**不进 git**（见 `database/.gitignore`） |

> P3（`grants/app_account_grants.sql`、`fixtures/c_tc_uc12_*.sql`）已落盘（见 §11）；
> P4（`teaching_schema.sql` + 授权脚本 §4 教学表授权 + `fixtures/teaching_demo.sql` 教学演示夹具）已落盘并实跑（见 §12、§13）。

## 2 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `MYSQL_HOST` | `127.0.0.1` | 不硬编码 3399 |
| `MYSQL_PORT` | `3306` | |
| `MYSQL_USER` / `MYSQL_PASSWORD` | 无 | **必填**；本地放 `database/.env`（已被 `.gitignore` 忽略，勿提交） |
| `TEST_DB_NAME` | `argument_annotator_v2_test` | 必须以 `_test` 结尾且 ≠ `argument_annotator` / `argument_annotator_v2`，否则脚本非 0 退出 |
| `MYSQL_BIN` | PATH 中的 `mysql`，找不到回退 `C:/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe` | 可选 |
| `OLD_DB` / `RESTORE_DB` | `argument_annotator` / `argument_annotator_v2_test` | 仅 `00_backup.sh` |

qa/Node 侧沿用 `TEST_DB_HOST/PORT/USER/PASSWORD` + `TEST_DB_NAME`（只用 `mysql2/promise` TCP，不 shell 调 `mysql.exe`）。

```bash
# 仓库根执行
set -a; . ./database/.env; set +a
```

## 3 命令（仓库根，均可直接复制）

```bash
# 3.1 目标库建库（27 表 + 种子）
mysql ... --default-character-set=utf8mb4 < database/schema_v2.sql
# 3.2 启用可选缓存（27 → 28 表；库名作为命令行参数）
mysql ... --default-character-set=utf8mb4 argument_annotator_v2 < database/schema_v2_optional_cache.sql
# 3.3 测试库引导（把 schema_v2.sql 里的库名 token 替换为测试库名）
sed 's/argument_annotator_v2/argument_annotator_v2_test/g' database/schema_v2.sql \
  | mysql ... --default-character-set=utf8mb4
# 3.4 夹具（先公共前置，再且仅再加载一个基线）
mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/fixtures/00_seed_base.sql
mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/fixtures/a_prime.sql   # 或 a / b / c_base
# 3.5 约束边界测试（自带库重建与收尾，结束为 schema+seed only；含 legacy-docs.sample.json 校验）
python database/fixtures/run_constraint_tests.py
# 3.6 预检（只读）与备份
mysql ... -t --default-character-set=utf8mb4 < database/migrations/00_preflight.sql > database/reports/preflight_$(date +%Y%m%d_%H%M%S).txt
VERIFY=1 bash database/migrations/00_backup.sh
# 3.7 迁移与对账（旧库只读）
mysql ... --default-character-set=utf8mb4 argument_annotator_v2 < database/migrations/run_all.sql
mysql ... --default-character-set=utf8mb4 argument_annotator_v2 < database/migrations/verify_migration.sql
# 3.8 P2 状态投影对账（只读；目标库验收 / 夹具库复核）
mysql ... -t --default-character-set=utf8mb4 argument_annotator_v2 < database/migrations/checks_p2.sql
mysql ... -t --default-character-set=utf8mb4 argument_annotator_v2_test < database/migrations/checks_p2.sql
# 3.9 P2 合成状态流自检（需测试库已加载 schema_v2 + 00_seed_base；事务内执行并 ROLLBACK）
mysql ... -t --default-character-set=utf8mb4 argument_annotator_v2_test < database/migrations/checks_p2_selftest.sql \
  > database/reports/checks_p2_selftest_latest.log
# 3.10 P4 教学物理表（在 schema_v2 之后加载；独立/反向加载亦可，零跨表 FK）
mysql ... --default-character-set=utf8mb4 < database/teaching_schema.sql
#      测试/分片库：把 teaching_schema.sql 里的库名 token 替换为当前测试库名后执行
sed 's/argument_annotator_v2/argument_annotator_v2_test/g' database/teaching_schema.sql \
  | mysql ... --default-character-set=utf8mb4
#      P4 授权：先确保 schema_v2（+可选缓存）+ teaching_schema 均已加载，再以管理员执行授权脚本（见 §11.1/§12.3）
# 3.11 P4 教学演示夹具（仅测试/分片库；须先有 schema_v2 + teaching_schema + 00_seed_base；详见 §13）
mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/fixtures/teaching_demo.sql
#      分片库（db 内部验证用，勿与测试库混用）：
#      sed 's/argument_annotator_v2/argument_annotator_v2_dbwork_test/g' database/teaching_schema.sql | mysql ...
#      mysql ... argument_annotator_v2_dbwork_test < database/fixtures/00_seed_base.sql
#      mysql ... argument_annotator_v2_dbwork_test < database/fixtures/teaching_demo.sql
```

`...` = `-h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" -p"$MYSQL_PASSWORD"`。
`run_constraint_tests.py` 与 `00_backup.sh` 会输出并校验 `SELECT VERSION()`、`@@sql_mode`、
`DDL source: database/schema_v2.sql sha256=…`。

## 4 种子与账号（`schema_v2.sql` 末段，唯一一份）

| 项 | 值 |
|---|---|
| admin | `id=1`、`username='admin'`、**初始口令 `123456`**（旧 `schema.sql:15` 的 bcrypt 常量）、`roles=["admin","creator"]`、`teaching_role='teacher'`、**`can_export=0`** |
| 指南版本 | `id=1`、`version_no='v1.2'`、`status='PUBLISHED'`、`imported_by/published_by=1`、`published_at` 非空、`source_hash` 固定 64 位 |
| 要素类型 | `1=GF、2=GM、3=SM、4=GM-M、5=IS、6=Non、7=SF、8=GM-L、9=GM-I、10=GM-U、11=GM-O、12=SM-C`；`annotation_enabled=1` 恰 **10** 行（5=IS、6=Non 为 `level='non_proposition'` 且 0）；`parent_code`：GM-M/GM-L/GM-I/GM-U/GM-O→GM，SM-C→SM |
| 关系类型 | `1=S 支持、2=A 反对、3=J 组合、4=M 匹配、5=I 同一`；S/A `ordered=1, max_arity=2`；J/M/I `ordered=0, max_arity=NULL`；`min_arity=2` |
| 旧 `labels` 10 行 | 不进目标业务表；由迁移段 10 复制到目标库 `labels_legacy` |

**夹具口令**：`00_seed_base.sql` 的 6 个夹具账号明文均为 **`test123456`**（bcrypt cost 10 真实哈希，**仅测试用，勿写入用户文档**）。

## 5 夹具固定 id

| 对象 | 固定 id |
|---|---|
| 夹具用户 | `#8` creator（`can_export=1`）、`#11/#12` annotator、`#21` adjudicator、`#31` `roles=["annotator","adjudicator"]`、`#99` adjudicator 非成员（其余 `can_export=0`） |
| 指南 / 类型 | 指南 `#1`（v1.2）、关系类型 `#1–#5`、要素类型 `#1–#12`（**只引用种子，不重插**） |
| 任务 | `#88`（A/A′/B/C 主链路）、`#90`（A′/B 代理对样例）、`#87`（C：专家开关关）、`#89`（C：双文书） |
| task_documents | `#42`（`#88`/`#1`）、`#45`（`#90`/`#2`）、`#41`（`#87`/`#3`）、`#43/#44`（`#89`/`#4,#5`） |
| 成员行 | `#42`：11/12 ANNOTATOR、21 ADJUDICATOR（行 id 同 user id）；C 追加 `#31` ANNOTATOR |
| 文书 | `#1`（33 码元）、`#2`（代理对，16 码元）、`#3/#4/#5`（C） |
| annotation_versions | `#30`（PROPOSITION FROZEN）、`#31/#32`（RELATION SUBMITTED）、`#33`（DRAFT）、`#34`（C：#31 命题版）、`#35/#36/#37/#38`（C） |
| 命题 | `#1001`（`#30`）、`#1002`（`#33`，代理对） |
| 唯一命题集 | `#3`（A/A′/B/C，FORMED）、`#5/#6`（C） |
| 唯一命题 | `#101–#105`（集合 `#3`，区间 `[0,5)/[5,10)/[10,15)/[15,20)/[20,25)`）、`#111–#115`、`#121–#125`（C） |
| 关系 | `#301 S(p1,p2)`、`#302 A(p3,r1)`（嵌套→`#301`）、`#303 J(p2,p4,p5)`、C 追加 `#304 M(p2,p4,p5)`、`#311/#312`（C） |
| 裁定 | `#55`（A′/B/C 关系草稿 DRAFT）、`#56/#57/#58`（C） |
| 专家裁决 | `#71 PENDING`、`#72 SUSPENDED`、`#73 RESOLVED`、`#74 WITHDRAWN`（C） |
| 唯一关系集/快照 | C：`#704`（空关系显式声明）、`#902`（快照） |
| **教学（`teaching_*`，见 §13）** | 班级 `#1`（`EXT-CLASS-2026-A`）/`#2`（`EXT-CLASS-2026-B`）；成员 `#1–#8`（class1：教师 user 21/1、学生 user 8/11/12；class2：教师 user 1、学生 user 31/99）；知识点 `#1–#5`（`KP-GF`/`KP-GM`/`KP-SM`/`KP-SF`/`KP-GM-L`）；练习及下游**不预置**（由 API 创建） |

各基线**互不叠加**：在“`schema_v2.sql` 初始化 + 仅种子”的测试库上加载 `00_seed_base.sql` 后，
**只再加载** `a.sql` / `a_prime.sql` / `b.sql` / `c_base.sql` 之一（`a_prime`/`b` 自包含 A 全量行）。

## 6 字符索引与切片样例（UTF-16 码元 `[start,end)`）

口径：`documents.text_length_utf16 === JS source_text.length`；`propositions.start_index/end_index`
是 `documents.source_text` 上的 UTF-16 码元闭开区间，与 `source_text.slice(start,end)` 严格一致；
增补平面字符占 2 码元；**禁止**用 `CHAR_LENGTH`/`SUBSTRING`/码点数组换算索引。

| 样例 | 值 | 断言 |
|---|---|---|
| `documents #1` | `本院认为，被告应当支付欠款。判决如下：被告于本判决生效之日起支付。` | `text_length_utf16 = 33`、`source_text.length === 33` |
| `propositions #1001`（`#30`） | `start_index=4, end_index=13` | `source_text.slice(4,13) === '，被告应当支付欠款'`（9 字） |
| `documents #2`（`a_prime`/`b`） | `本院认为，被告😀应当支付欠款。` | `text_length_utf16 = 16`（15 字符，😀 占 2 码元） |
| `propositions #1002`（`#33`） | `start_index=5, end_index=15` | `source_text.slice(5,15) === '被告😀应当支付欠款'`（9 字 / 10 码元） |

> **R-DB-01（已裁决，2026-12-31 team-lead）**：`docs/decisions/answers/db-migration.md` 与 qa spec 原写
> `propositions #1001 [4,12)` 且期望 `slice(4,12) === '，被告应当支付欠款'`，但 `[4,12)` 只有 8 码元，
> 实测得 `'，被告应当支付欠'`，与 9 字期望串数学上不可能同时成立。**裁决：以期望串成立为准，固定
> `start_index=4, end_index=13`（`slice(4,13) === '，被告应当支付欠款'`）**，`documents #1` 仍为 33 码元；
> `[4,12)` 已废弃，qa 侧断言按 `[4,13)` 或直接从库里读 `start_index/end_index`。

### 6.1 `fixtures/legacy-docs.sample.json`（旧文书回归样例，FE-Q4/DB-Q4）

纯 JSON 样例（**不写库、不连生产**），数据基于 `migrations/sample_old_data.sql` 的合成旧样例重新编排、已脱敏，
供前端做 charIndex / 切片 / 图示渲染回归：

- 结构：`_meta`（口径、字段映射、`knownDrift`）+ `documents[3]`；每份文书含
  `documentId/docCode/title/sourceText/textLengthUtf16/reasonStart/reasonEnd/propositions/relations/taskId/taskDocumentId/docState` + 自身 `knownDrift`。
- 3 类样例：`#9001 SAMPLE-A` 普通多段（含嵌套关系 `r2=A(p1,r1)`）、`#9002 SAMPLE-B` 含 emoji `😀` 与 `𠀀`（代理对各占 2 码元）、
  `#9003 SAMPLE-C` 含连续空行（`\n\n\n`）、连续空格与仅含空格的空行。
- 断言方式：`sourceText.slice(p.startIndex, p.endIndex) === p.text`；
  `sourceText.length === textLengthUtf16`；理由文本用 `sourceText.slice(reasonStart, reasonEnd)` 派生（不落库）。
- 自动校验：`python database/fixtures/run_constraint_tests.py` 的 `JSON-0..JSON-3`
  （可解析 / `textLengthUtf16` 一致 / 每个 proposition 的 slice 回环一致 / 关系 `dedupKey` 与端点一致 / 索引不越界）。

## 7 迁移规则速查（`migrations/`）

| 项 | 规则 |
|---|---|
| 1:1:1 | `documents.id = task_documents.id = tasks.id = 旧 task id`；`doc_code = 'LEGACY-' + LPAD(id,8,'0')` |
| 草稿 | `is_created=0` 或 `source_text=''` **不迁**（Q-DB-05），不伪造哈希；仅入预检与对账“归档草稿”计数 |
| UTF-16 长度 | `LENGTH(CONVERT(source_text USING utf16)) DIV 2`（与 JS `source_text.length` 一致） |
| `source_hash` | `SHA2(source_text, 256)`（与 Node `sha256(utf8)` 一致） |
| 理由区间 | 越界/`end<=start` → `reason_start/end=NULL` 且 `reason_status='FAILED'`；`reason_text` 不落库 |
| 状态映射 | 有旧导出→`EXPORTED`；`adjudicated=1`→`ADJUDICATED`；`annotation_submitted=1`→`PENDING_PROPOSITION_ADJUDICATION`；否则 `PENDING_ANNOTATION` |
| 版本拆行 | 旧一版按 stage 拆两行：PROPOSITION 沿用旧 id；RELATION = **`100000 + 旧 id`** |
| 裁定拆行 | 有效旧行拆 2 行 `SUBMITTED`：PROPOSITION 沿用旧 id；RELATION = **`100000 + 旧 id`**；共享 `legacy_decisions_json` |
| 唯一集 id | FORM 唯一命题集/唯一关系集/legacy 快照 = **`200000 + task_id`**；SUPERSEDED 基线 = **`400000 + 旧 av id`**（`revision_no = 100 + 序号`） |
| 唯一命题/关系 id | **`300000 + 旧 id`** |
| 非 final 关系 | 建 `SUPERSEDED` 基线集 + 配套唯一命题/映射（Q-DB-04，不占 FORM 位） |
| 不可解析关系 | 端点 <2 / 引用不可解析 → `PENDING_RELABEL` + `status_reason='LEGACY_MIGRATION'`（不写端点行）；重复 `dedup_key` → `REJECTED`/`LEGACY_DUPLICATE`；JSON 非法 → `relations_legacy` |
| 导出 | 任务级形：`task_document_id/snapshot_id=NULL`、`manifest_json={"snapshot_ids":[…],"legacy":true}`、`file_path='legacy/<旧id>'`、`download_url=NULL`、`format` 规范化、`created_by` 缺失回退 admin `#1` |
| 审计 | 显式 `action→event_type` 映射（覆盖 9 类 + `ACCESS_DENIED`）；未匹配 → `audit_logs_legacy` |
| `*_legacy` | `labels_legacy`、`teaching_practices_legacy`、`relations_legacy`、`adjudications_legacy`、`audit_logs_legacy`（不属附录 B 28 表，由迁移段在目标库创建） |
| 幂等 | 各段 `NOT EXISTS(主键/自然键)`；段尾 `SIGNAL` 校验；二次执行 0 新增 |
| 前置校验 | 旧 id 必须 < 100000（否则与偏移区间冲突，`00_preflight.sql` 项 27 会报 `ATTENTION`） |

## 8 旧数据只读查询样例（DB-Q4，供 backend/前端回归）

```sql
-- 旧 final 文书（只读）：doc_state 与 active 指针指向 FORM 集
SELECT t.id, t.task_code, t.status, td.doc_state, td.active_unique_prop_set_id, td.active_unique_rel_set_id,
       d.text_length_utf16, d.reason_start, d.reason_end, d.reason_status,
       SUBSTRING(d.source_text, d.reason_start + 1, d.reason_end - d.reason_start) AS reason_text_mysql_only
FROM tasks t JOIN task_documents td ON td.task_id = t.id JOIN documents d ON d.id = td.document_id
WHERE td.doc_state IN ('ADJUDICATED','EXPORTED');

-- legacy 识别：快照内 legacy:true / 旧裁定存档
SELECT id, JSON_UNQUOTE(JSON_EXTRACT(snapshot_json,'$.legacy')) AS legacy FROM export_snapshots;
SELECT id, stage, status, legacy_decisions_json IS NOT NULL AS has_legacy FROM adjudications WHERE legacy_decisions_json IS NOT NULL;

-- 旧导出的任务级形
SELECT id, task_id, format, guideline_version, file_path, manifest_json FROM exports WHERE file_path LIKE 'legacy/%';

-- 迁移待重标行
SELECT id, rel_code, dedup_key, status, status_reason FROM relations WHERE status_reason = 'LEGACY_MIGRATION';
```

> 字符区间取原文请在前端/服务层用 JS `source_text.slice(start, end)`；SQL 侧不要用
> `CHAR_LENGTH`/`SUBSTRING` 计算索引（上例 `SUBSTRING` 仅作人工核对，码点与 UTF-16 码元在有代理对时不等价）。

## 9 已知限制与协作约定

1. **切库时序**：P1 期间 app 仍连旧库 `argument_annotator`；`DB_NAME=argument_annotator_v2` 必须与 backend
   P2 路由切换、旧 `audit_logs` 读写改造**同一窗口**（db 不改 `server/`、不改 `server/.env`）。
2. **测试库并发**：`argument_annotator_v2_test` 同时被 `run_constraint_tests.py` 与 qa `tests/db` 引导使用，
   并发运行会互相 DROP/CREATE（本次实跑多次遇到 `Table 'users' already exists`）。
   `run_constraint_tests.py` 已做两层容错：bootstrap 重试 3 次（识别 `already exists` / `Unknown database`
   两类冲突）+ 整轮最多重跑 3 次（任何用例出现并发冲突特征时）；仍建议**串行执行**；脚本支持
   `TEST_DB_NAME=<其他 _test 库>` 隔离，但需要账号对该库有建库/建表权限（本地 `laas_dev` 仅对
   `argument_annotator`、`argument_annotator_v2`、`argument_annotator_v2_test` 三个库有权限）。
3. **`audit_logs.event_type` 缺列行为**：本机 `26.7.0` 上 ENUM NOT NULL 无默认列缺列时**不报 1364**，
   而是取枚举首值 `GUIDELINE`；标准 MySQL 8.4（CI 镜像）strict 模式下则报 `1364 Field 'event_type' doesn't have a default value`。
   约束测试 `REF-1364b` 兼容两种版本行为；**写入路径无论版本都必须显式提供 `event_type`**。
4. **`MD5()`** 在本机已被移除，抽样哈希统一 `SHA2(...,256)`。
5. **旧库排序规则**为 `utf8mb4_0900_ai_ci`（旧 `schema.sql` 只写 `DEFAULT CHARSET=utf8mb4`），
   跨库比较必须显式 `COLLATE`（迁移脚本已处理）。
6. **R-1 同人兼任冲突**：`03_members.sql` 在冲突 >0 时 `SIGNAL` 硬中断（不静默丢行），处置待 team-lead 裁决。
7. **MySQL 8.0.16–8.4.x 兼容性**：DDL 只用 8.0.16 起支持的特性；本次仅在 26.7.0 实跑，
   8.0.16/8.4.9 未单独实跑（`sql_mode`、`CHECK`、生成列、复合外键均为向下兼容特性）。

## 10 P2 状态投影对账与合成状态流自检（T11）

`migrations/checks_p2.sql`（只读纯 SELECT；不建视图/触发器/存储过程，不引用 `*_legacy` 实体表）：

- 输出列 `code / item / violations / status`；`status`：`OK`（0）｜`VIOLATION`（必为 0 的验收项 >0）｜`NOTE`（提示项）。
- 分区：
  - **A 状态投影**（`doc_state` 11 态 → `tasks.status` 9 态，表 5-1「按阶段序取未终止文书中最落后阶段」）：
    `A01` 投影不一致（非 DRAFT 任务，含全 ADJUDICATED/EXPORTED/TERMINATED）、`A02` DRAFT 任务存在非 PENDING_ANNOTATION 文书、
    `A03` 无文书任务状态非法、`A04` 混合 TERMINATED 与非 TERMINATED 文书、`A05` 任务 TERMINATED 但文书未全终止。
  - **B 活动指针 / 快照 / 结构**（`ADJUDICATED`/`EXPORTED` 必有活动关系集与快照）：`B01` 缺 active 指针、`B02`/`B03` 指针未指向本文书 FORM 集、
    `B04` 活动关系集不基于活动命题集、`B05` 缺快照、`B06` 快照与活动指针不对齐、`B07`/`B08` 每文书 FORM ≤1 复验、
    `B09`/`B10` 悬空 active 指针（G9 无 FK）、`B11` 指向 SUPERSEDED 集、`B12` 跨文书指针、
    `B13` 修订 `from/to` 集一致性、`B14` `relation_endpoints.proposition_id` 端点域越界。
  - **C 15 DocEvent 派生守卫**：`C01` ≥ RELATION_ANNOTATING 缺活动命题集（E07）、`C02` 命题裁定待办态最新命题版非 FROZEN（E03/E06）、
    `C03` 关系裁定待办态最新关系版非 SUBMITTED（E10）、`C04` PENDING_ANNOTATION 成员守卫（E01）、
    `C05` ADJUDICATED/EXPORTED 的 RELATION `SUBMITTED` 裁定行与指针一致（E12）、`C06` `*_ADJUDICATING` 必有 DRAFT 裁定行（E04/E11）、
    `C07` `PROP_ADJ_SUSPENDED` 必有 SUSPENDED 裁定行（E05）、`C08` `PENDING_RELATION_ADJUDICATION` 不得已有 RELATION 裁定行（E11 前）。
  - **D 归档保留**：`D01` 旧库 `argument_annotator` 12 张表仍在（`information_schema` 探测，缺表数应 0）；
    `D02` 当前库 5 张 `*_legacy` 归档表存在（仅目标库验收；夹具测试库未迁移 = 5 记 `NOTE`）。
  - **E 提示**：`E01` DRAFT 任务存在 `task_documents` 行（表 5-1 注「DRAFT…无 task_documents 行」与 backend P2 `POST /tasks` `documentIds` 口径差异，待 lead/backend 确认）。
  - **S 汇总**：`S01`=A+B 合计、`S02`=C 合计、`S03`=D01、`S04`=D02。
- 预期结果（本机 MySQL 26.7.0 实跑）：
  - 目标库 `argument_annotator_v2`（P1 迁移后样例）：**34 行全 `OK`**（A/B/C=0、D01=0、D02=0）。
  - 测试库 + `00_seed_base` + `a` / `a_prime` / `b`：A/B/C 与 `S01`/`S02` 全 0；仅 `D02`/`S04`=5（`NOTE`）。
  - 测试库 + `00_seed_base` + `c_base`（故意「无 FORM 集」脏数据）：A/B=0；`C01=1`、`C03=2`、`C06=1`（`S02=4`，按设计非 0）＋`D02`/`S04`=5（`NOTE`）。
  - 空测试库（schema+seed only）：全部 0，`D02`/`S04`=5（`NOTE`）。

`migrations/checks_p2_selftest.sql`（合成状态流自检；仅 `_test` 库，`START TRANSACTION … ROLLBACK`，不落数据）：

- 前置：测试库已加载 `schema_v2.sql`（含种子）+ `00_seed_base.sql`；合成行 id 段 `99xxxx`，与 `fixtures/` 夹具互不冲突。
- 步骤（27 步，每步 `SOURCE database/migrations/checks_p2.sql`，按输出逐项核对）：
  `S00` 初始 DRAFT（含配置行）→ `S01` E01 → `S02` E02(doc1) → `S03` E02(doc2) → `S04` E03(doc1) → `S05` E04(doc1) →
  `S06` E05(doc1) → `S07` E06(doc1) → `S08` E04(doc1 再次) → `S09` E07(doc1) → `S10` E10(doc1) → `S11` E11(doc1) → `S12` E12(doc1) →
  `S13` E03(doc2) → `S14` E04(doc2) → `S15` E07(doc2) → `S16` E10(doc2) → `S17` E11(doc2) → `S18` E12(doc2) →
  `S19` E13(doc1) → `S20` E13(doc2) → `S21` E01+E14（终止路径）→ 负例 `N1`（B 类，B03/B06/B10/C05=1、S01=3、S02=1）、
  `N2`（A01=1）、`N3`（A04=1）、`N4`（A01=1、C06=1）→ `FINAL` 还原后归零。
- 合法步骤预期：`A*/B*/C*` 与 `S01`/`S02` 全 0；`D02`/`S04`=5（`NOTE`）；`E01` 随 DRAFT 配置行变化（`S00`=2、`S01`–`S20`=1、`S21` 起 0）。
- 实跑结论：**27/27 步符合预期**（`S00`–`S21` 与 `FINAL` 零违例，`N1`–`N4` 按预期报出违例），`ROLLBACK` 后测试库仍为 schema+seed+`00_seed_base`。
- **待联合验证**（不在本脚本可独立覆盖范围）：15 DocEvent 的真实守卫与非法迁移 409、`WorkflowPort.apply` 同事务投影写入、
  旧 `audit_logs` 读写改造、`DB_NAME=argument_annotator_v2` 切库窗口——须在 backend P2 路由切换同批与 team-lead 联合验收（db 不改 `server/`）。

## 11 P3 应用账号授权与 TC-UC12 夹具（T12）

### 11.1 `grants/app_account_grants.sql`（应用账号 `laas_app`）

| 项 | 口径 |
|---|---|
| 账号 | `'laas_app'@'localhost'` 与 `'laas_app'@'127.0.0.1'`（两个 host 同时建） |
| 口令 | 占位符 **`__APP_DB_PASSWORD__`**（真实口令不入库、不提交）；脚本文件内必须保留占位符 |
| 常规表（24 张） | `SELECT, INSERT, UPDATE, DELETE`（逐表 GRANT）：`users`、`documents`、`guideline_versions`、`tasks`、`task_documents`、`task_document_members`、`unique_proposition_sets`、`guideline_element_types`、`unique_propositions`、`annotation_versions`、`propositions`、`guideline_relation_types`、`relations`、`relation_endpoints`、`unique_relation_sets`、`unique_relations`、`unique_relation_endpoints`、`unique_proposition_revisions`、`adjudications`、`adjudication_items`、`proposition_mappings`、`diagram_layouts`、`expert_referrals`、`idempotency_records` |
| 只增表（3 张） | **仅 `SELECT, INSERT`**：`audit_logs`（只增不改）、`export_snapshots`（冻结不改）、`exports`（只增不改不删） |
| P4 教学表（15 张，T13 追加） | `SELECT, INSERT, UPDATE, DELETE`（逐表 GRANT，两 host）：`teaching_classes`、`teaching_class_members`、`teaching_knowledge_points`、`teaching_exercises`、`teaching_exercise_items`、`teaching_item_knowledge_points`、`teaching_publications`、`teaching_result_sets`、`teaching_propositions`、`teaching_relations`、`teaching_relation_endpoints`、`teaching_layouts`、`teaching_comparisons`、`teaching_diff_items`、`teaching_reviews`（口径见 §12.3；**执行前须已加载 `teaching_schema.sql`，否则 1146**） |
| 不授 | schema 级通配 `argument_annotator_v2.*`、任何 DDL/GRANT/FILE/SUPER 全局权限、旧库 `argument_annotator.*` 与其他库 |
| 不改动 | root、`laas_dev` 等既有账号；不 DROP USER |
| 可选（默认注释，脚本 §5） | §5.1 `granularity_comparisons`（第 28 表，存在时才可 GRANT）、§5.2 教学表可选收紧（`teaching_classes`/`teaching_class_members` 仅 SELECT、`teaching_reviews` 仅 SELECT/INSERT）、§5.3 R-2 `idempotency_records` 收紧、§5.4 `*_legacy` 只读、§5.5 口令轮换、§5.6 回滚、§5.7 核对 SQL |
| 已裁决（2026-12-31，lead） | **R-2：`idempotency_records` 保持常规表权限（不收紧，留作 P4/后续可选项）**；**`*_legacy` 保持零权限（不授 `SELECT`）**；认证插件用服务端默认（`caching_sha2_password`）；夹具占位哈希口径保留 |

**为什么必须逐表 GRANT**：MySQL 没有“表级 deny”。先 `GRANT … ON argument_annotator_v2.*` 再
`REVOKE UPDATE, DELETE ON argument_annotator_v2.audit_logs` 只会移除“显式授予过”的权限，schema 级继承来的
UPDATE/DELETE 仍在，越权仍可成功。因此脚本① 不做 schema 级 GRANT，② 逐表精确授权，使受限表的 UPDATE/DELETE 返回 **1142**。

```bash
# 执行（仓库根）：需具备 CREATE USER + GRANT OPTION 的管理员账号（本地为 root 或等价账号），不是应用运行凭据
set -a; . ./database/.env; set +a
sed "s/__APP_DB_PASSWORD__/${APP_DB_PASSWORD}/g" database/grants/app_account_grants.sql \
  | mysql -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u <admin_user> -p --default-character-set=utf8mb4
```

授权后验证（`APP="mysql -h $MYSQL_HOST -P $MYSQL_PORT -u laas_app -p<app_pwd> --default-character-set=utf8mb4"`）：

| 验证 | SQL | 期望 |
|---|---|---|
| 常规表可读写 | `SELECT COUNT(*) FROM argument_annotator_v2.users;` | 成功（返回行数） |
| 常规表可 UPDATE | `UPDATE argument_annotator_v2.users SET display_name=display_name WHERE id=1;` | 成功（0 行变更亦算成功，无 1142） |
| `audit_logs` 只增 | `INSERT INTO argument_annotator_v2.audit_logs (event_type,action,result) VALUES ('GUIDELINE','verify.probe','SUCCESS');` | 成功（验证后由管理员清理该行） |
| `audit_logs` 不可改/删 | `UPDATE … audit_logs …` / `DELETE FROM … audit_logs …` | **1142** |
| `export_snapshots` 不可改/删 | `UPDATE … export_snapshots …` / `DELETE FROM … export_snapshots …` | **1142** |
| `exports` 不可改/删 | `UPDATE … exports …` / `DELETE FROM … exports …` | **1142** |
| 旧库无权限 | `SELECT COUNT(*) FROM argument_annotator.users;` | **1142** |
| 授权清单 | `SHOW GRANTS FOR CURRENT_USER();` | 只有 `argument_annotator_v2.<表>` 的表级授权，无 `*.*` 全局权限 |
| 备份/回滚 | 见脚本末 §5.6 `REVOKE ALL … / DROP USER …` | 回滚后账号不再可连 |

> **2026-12-31 实跑结论（本机 MySQL 26.7.0，root 执行脚本、laas_app 逐项验证）**：以上各行**全部符合**——
> 建号 2 个 host；连续 3 次执行脚本 rc=0（幂等、`REVOKE ALL … FROM` 不报错）；常规表 4 种 DML 通过；
> `audit_logs`/`export_snapshots`/`exports` 的 SELECT/INSERT 通过、**UPDATE/DELETE 6 条全部 1142**；
> `lab6` / `northwind` / `argument_annotator` / `argument_annotator_v2_test` 均 1142、`USE argument_annotator` 1044；
> `CREATE TABLE`/`DROP TABLE`/`GRANT`/`CREATE DATABASE`/`CREATE USER` 分别 1142/1142/1142/1044/1227；
> 权限清单：每账号 `TABLE_PRIVILEGES` 102 行 / 27 表（24×4 + 3×2），`SCHEMA_PRIVILEGES` 0 行、`USER_PRIVILEGES` 仅 `USAGE`；
> 执行前后其他 19 个账号的 `SHOW GRANTS` 快照 **diff 为空**（未影响任何既有账号/角色）。
> 详见 `reports/p3_grants_fixtures.md` §2.3。注意：本机（Windows、`named_pipe=0`）TCP 连接（`-h 127.0.0.1` 与
> `-h localhost`）均由 `'laas_app'@'127.0.0.1'` 匹配；`'laas_app'@'localhost'` 已建且授权清单逐项一致，
> 供 socket/named-pipe 或服务端解析为 `localhost` 的场景使用。
>
> **P4（T13）更新后复跑（同一脚本，§4 新增 15 张 `teaching_*`）**：仍连续 3 次 rc=0；每账号 `TABLE_PRIVILEGES`
> **162 行 / 42 表**（24×4 + 3×2 + 15×4，`SUM(UPDATE|DELETE)=78`）、`SHOW GRANTS` 43 行、`SCHEMA_PRIVILEGES` 0；
> 15 张教学表 SELECT/UPDATE/DELETE 15/15 通过、事务内 INSERT 后 `ROLLBACK` 无残留；P3 三张只增表 UPDATE/DELETE 仍 6 条 **1142**；
> `teaching_practices_legacy`/旧库 1142；其他 19 个账号 `SHOW GRANTS` diff 为空。详见 §12 与 `reports/p4_teaching_schema.md` §3.2。

### 11.2 P3 夹具 `fixtures/c_tc_uc12_*.sql`（TC-UC12 各变体）

`schema_v2.sql` → `00_seed_base.sql` → **仅再加载**下列之一（**自包含终态**：不叠加 `a`/`a_prime`/`b`/`c_base`）：

```bash
mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/fixtures/00_seed_base.sql
mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/fixtures/c_tc_uc12_final.sql   # 或其余三个之一
```

| 文件 | 覆盖 TC | 状态要点 | 固定 id |
|---|---|---|---|
| `c_tc_uc12_final.sql` | TC-UC12-02 / 03（终态断言参照）、TC-UC12-12 / 15 前置、TC-UC14-12 前置 | `task_documents #42` `ADJUDICATED` v9、`tasks #88` `ADJUDICATED`、`adjudications #55` `SUBMITTED` v2、`unique_relation_sets #701` `FORMED`（基线 `#3`）、`unique_relations #711–#713`、7 条 `unique_relation_endpoints`（`unique_proposition_id ∈ #101–#105`、`#712` 嵌套 `child_unique_relation_id=#711`）、`export_snapshots #901`、`adjudication_items` 3 行 `AUTO_PASS`、`idempotency_records` 1 行（`K1`）、`audit_logs` 1 行 `SUCCESS`、`diagram_layouts(UNIQUE_RELATION_SET,#701)` | `#701`、`#711–#713`、`#901` |
| `c_tc_uc12_revision.sql` | TC-UC12-13（BR-82 修订终态） | `unique_proposition_sets #3` `SUPERSEDED`（保留）+ `#4` `FORMED`（`revision_no=2`、`supersedes_set_id=#3`）、`unique_propositions #201–#205`（`#202` `RELABELED`）、`unique_proposition_revisions` 5 行、个人 `relation_endpoints` 仍指 `#101–#105`、`relations #301/#303/#311` 已清零（`#301/#303` `ACTIVE`、`#311` `REJECTED`、`#302/#312` `ACTIVE` 键不变）、`unique_relation_sets #702`（基线 `#4`）、`unique_relations #711–#713`、7 条端点（`baseline_prop_set_id=#4`、`#201–#205`）、`export_snapshots #901`、`adjudication_items` 4 行（含 2 条 `RESOLVE_RELABEL`）、`idempotency_records`（`K7`）、`audit_logs` 4 行（`revise-propositions`/`rejected`/`draft`/`submit`） | `#3`、`#4`、`#702`、`#711–#713`、`#901` |
| `c_tc_uc12_role_cycle.sql` | TC-UC12-04c（仅 `BR-87.ROLE_GRAPH` 失败） | `task_documents #42` `RELATION_ADJUDICATING` v8、`adjudications #55` `DRAFT` v1、`unique_proposition_sets #3` 只含 3 条命题（`#101–#103`）、两版本各有 `A(p1,p2)`/`S(p2,p3)`/`S(p3,p1)`（角色图闭环 p1→p2→p3→p1）、草稿布局 3 命题图元 + 3 关系图元无孤立节点；无唯一关系集/快照/幂等行 | `#88`、`#42`、`#55` |
| `c_tc_uc12_empty_relations.sql` | TC-UC12-05a / 05b（空关系未声明 / 显式声明） | `task_documents #42` `RELATION_ADJUDICATING` v8、`adjudications #55` `DRAFT` v1、`unique_proposition_sets #3` + `#101–#105`、`annotation_versions #31/#32` `SUBMITTED` 但**零 `relations` 行**、草稿布局 5 命题图元 + 0 关系图元 | `#88`、`#42`、`#55` |

口径与注意事项：

1. **自包含**：四个 P3 夹具都自带全部业务行（含 `documents #1`/`tasks #88`/`task_documents #42`），
   因此**不能**与 `a.sql`/`a_prime.sql`/`b.sql`/`c_base.sql` 叠加加载（会撞主键）；
   qa `tests/db/fixtures.js` 的 `setup(baseline, { variant })` 目前把 variant 追加在基线之后，
   P3 变体需按“仅 `00_seed_base.sql` + 变体”加载（见 `reports/p3_grants_fixtures.md` 的协调项）。
2. **终态而非前态**：`c_tc_uc12_final.sql` / `c_tc_uc12_revision.sql` 是“提交成功之后”的 DB 终态（相机快照），
   HTTP 前的初始状态仍用 `a_prime.sql` / `b.sql`（A′/B 基线）。
3. **占位哈希**：`idempotency_records.request_hash`、`export_snapshots.content_hash`、`diagram_layouts.diagram_hash` 为固定
   占位 64 hex（真实值分别由服务端 `sha256(canonical(operatorId+route+body))`、`SnapshotService`、
   `DiagramConsistencyChecker` 计算）。用夹具做“同幂等键重放 `replayed:true`”时，需 qa 以 `applySql` 覆写为实际请求 hash，
   或改用串行 HTTP 前置重建；夹具保证的是“唯一关系集/快照/幂等各恰 1 行”的计数与状态口径。
4. **修订夹具的两处取值**（已登记，见 spec §7）：
   - 唯一关系集 id 取 `#702`（`spec §6.3`「修订集 #4/#702」与 qa `tests/fixtures/ids.js` 的
     `REVISION_UNIQUE_RELATION_SET_ID=702`）；设计表 7-1 TC-UC12-13 ④ 写 `#701`，两者是各自独立加载的终态夹具；
   - 修订后的 `p2` 边界取 `[5,15)`（设计表 7-1 示例请求 `start:120,end:186` 超出 `documents #1` 的 33 码元），
     `chk_up_range`（`end_index > start_index`）成立。
5. **不含 legacy 快照**：`snapshot_json->>'$.legacy'=true` 的旧 final 快照属 P1 迁移产物（`05_legacy_final.sql`），
   P3 夹具不含；`*_legacy` 归档表亦不属夹具。

实跑结论（本机 MySQL 服务端 **26.7.0** / 客户端 8.4.9，shard 库 `argument_annotator_v2_dbwork_test`）：
四个夹具逐一在“schema_v2（27 表）+ `00_seed_base.sql`”之上加载**均 0 报错**，关键 id/状态断言逐条符合；
`migrations/checks_p2.sql` 在四个夹具上 **A/B/C 与 S01/S02 全 0**，仅 `D02`/`S04`=5（`NOTE`，夹具库未迁移属正常）。
授权脚本已实跑通过（建号 + 幂等 + 各权限矩阵 + 越权 1142，见 §11.1 实跑结论与 `reports/p3_grants_fixtures.md`）。

## 12 P4 教学物理表 `teaching_*` 与可选缓存启用（T13）

### 12.1 `teaching_schema.sql` 表清单（15 张；附录 B 28 表之外）

| # | 表 | 用途（RID/UC） | 关键约束 |
|---|---|---|---|
| 1 | `teaching_classes` | 外部教学平台班级只读缓存（RID-F6-02/D-14） | `uk_tcls_external(external_class_id)` |
| 2 | `teaching_class_members` | 班级成员只读缓存；`class_id` 归属校验依据（RID-F6-09/D-12） | `uk_tcm_class_user(class_id,user_id)`；`fk_tcm_class` |
| 3 | `teaching_knowledge_points` | 知识点（RID-F6-03/10/14/15） | `uk_tkp_code(kp_code)` |
| 4 | `teaching_exercises` | 练习（后端 API `practice`；RID-F6-03/05/16/20；`class_id`、`guideline_version_id` 逻辑引用、`status` 5 态、`answer_policy` 3 值） | `uk_tex_id_class`；`chk_tex_attempt_limit`/`chk_tex_pass_score`/`chk_tex_published` |
| 5 | `teaching_exercise_items` | 题目 + 临时副本 + 发布固化字符区间（`copy_text`/`text_length_utf16`/`range_start,range_end` UTF-16 `[start,end)`） | `uk_tei_seq(exercise_id,seq_no)`、`uk_tei_id_exercise`；`chk_tei_range`/`chk_tei_score`/`chk_tei_suggested` |
| 6 | `teaching_item_knowledge_points` | 题目×知识点权重（RID-F6-03） | `uk_tikp_item_kp`；`chk_tikp_weight` |
| 7 | `teaching_publications` | 发布快照（锁定 + 重复发布幂等 + 班级隔离；RID-F6-05/06/07） | `uk_tpub_exercise_class(exercise_id,class_id)`、`uk_tpub_id_class`、`uk_tpub_id_class_ex` |
| 8 | `teaching_result_sets` | 标准答案/学生作答统一结果集（物理隔离；`effective_flag` 生成列唯一生效标准答案；`publication_id`/`student_id`/`attempt_no`/`version_no`） | `uk_trs_item_effective`、`uk_trs_student_attempt`、`uk_trs_id_class_ex`、`uk_trs_id_item`；4 FK；`chk_trs_kind_owner`/`chk_trs_source`/`chk_trs_reused`/`chk_trs_locked`/`chk_trs_confirmed` |
| 9 | `teaching_propositions` | 教学命题（同构生产 `propositions`；类型/指南仅逻辑引用） | `uk_tp_code`、`uk_tp_id_set`；`chk_tp_range` |
| 10 | `teaching_relations` | 教学关系（同构生产 `relations`；`type_code` ∈ S/A/M/J/I；`active_dedup_key` 生成列） | `uk_trel_code`、`uk_trel_active_dedup`、`uk_trel_id_set`；`chk_trel_type_code` |
| 11 | `teaching_relation_endpoints` | 教学端点（端点域限本结果集，复合 FK；嵌套/角色/自引用守卫） | `uk_tre_ordinal`/`uk_tre_prop`/`uk_tre_child`；3 FK；`chk_tre_kind`/`chk_tre_role`/`chk_tre_noself` |
| 12 | `teaching_layouts` | 教学图示布局 1:1 结果集（缩放 25%–400%） | `uk_tlay_set`；`chk_tlay_zoom` |
| 13 | `teaching_comparisons` | 机器比对 + 教师复评字段双轨（机器只提示差异、不含对错/分数；`granularity_hint_json` `blocking:false`） | `uk_tcmp_student`；3 复合 FK；`chk_tcmp_distinct`/`chk_tcmp_score`/`chk_tcmp_reviewed` |
| 14 | `teaching_diff_items` | 差异项 + 知识点定位（`diff_type` 7 值：`MISSING`/`EXTRA`/`PROPOSITION_BOUNDARY`/`PROPOSITION_LABEL`/`RELATION_TYPE`/`RELATION_DIRECTION`/`RELATION_NESTING`） | `fk_tdi_comparison`(CASCADE)、`fk_tdi_kp`(SET NULL)；`chk_tdi_objects` |
| 15 | `teaching_reviews` | 教师复评留痕（append-only；`adjustments_json` 不改写机器差异项） | `fk_trev_comparison`(CASCADE)；`chk_trev_score`/`chk_trev_actor` |

**隔离口径**：教学表之间允许 FK（15 张表共 22 个；其中 13 张表带 FK，`teaching_classes`/`teaching_knowledge_points` 为被引用父表）；
**与生产表（附录 B 27 表与 `*_legacy`）零 FK 交叉**，需要引用生产对象时只落“逻辑引用”列（`users.id`、`documents.id`、
`guideline_versions.id`、`guideline_element_types.id`、`guideline_relation_types.id`、`task_documents.id`），由服务层按 D-12 校验；
无视图/触发器/存储过程/事件；无种子与业务数据；`CREATE TABLE IF NOT EXISTS` 幂等（重复加载 rc=0，不改既有结构）。

**未冻结处假设（详见 `reports/p4_teaching_schema.md` §2.3）**：表名沿用设计 `round3_R2` 教学子域命名 + 最小补充；
标准答案与学生作答同表（`result_kind` 区分）；`diff_type` 7 值为按 SRS B.1/BR-77 的最小假设；`teaching_exercises.class_id` 单班归属；
站内通知消息表（D:170）归 kernel/notify，不在本脚本；教学表 DB 权限按常规 CRUD（可选收紧见脚本 §5.2）。

### 12.2 加载顺序与表计数（附录 B 口径 vs 教学表）

```bash
# 目标库（幂等可重复；teaching_schema.sql 自带 USE argument_annotator_v2）
mysql ... --default-character-set=utf8mb4 < database/schema_v2.sql            # 27 表 + 种子
mysql ... --default-character-set=utf8mb4 argument_annotator_v2 < database/schema_v2_optional_cache.sql   # 可选 → 28 表
mysql ... --default-character-set=utf8mb4 < database/teaching_schema.sql      # +15 → 42/43 表
```

| 库状态 | 附录 B 表（不含 `teaching_*`、`*_legacy`） | `teaching_*`（**排除 `%_legacy`**） | `*_legacy` | 总数 |
|---|---|---|---|---|
| `schema_v2.sql` | **27** | 0 | 0 | 27 |
| + `schema_v2_optional_cache.sql` | **28**（含 `granularity_comparisons`） | 0 | 0 | 28 |
| + `teaching_schema.sql` | 27 | **15** | 0 | **42** |
| + 可选缓存 + `teaching_schema.sql` | **28** | **15** | 0 | **43** |
| 已迁移目标库 `argument_annotator_v2`（本次实测：未启用可选缓存） | 27 | 15 | 5 | **47**（启用缓存为 48） |

- **`teaching_*` 不计入附录 B 的 27/28 表断言**（qa `tests/db/ddl.test.js` 仅由 `schema_v2.sql` [+ 可选缓存] 引导测试库，27/28 不变）；
  若后续测试库同时加载 `teaching_schema.sql`，统计附录 B 表须排除 `teaching_%`，统计教学表须**同时排除 `%_legacy`**
  （`teaching_practices_legacy` 也以 `teaching_` 开头）。
- 加载顺序：`teaching_schema.sql` 与 `schema_v2.sql` **零依赖**（先/后/仅 teaching 独立加载实测均 rc=0；`teaching_schema.sql` 之后 `schema_v2.sql` 亦可）；
  推荐顺序 `schema_v2 → [optional cache] → teaching_schema → grants`。
- `schema_v2_optional_cache.sql` 无 `IF NOT EXISTS`（与 `schema_v2.sql` 末段注释块逐字一致）：**只执行一次**；重复执行报 1050 属预期（未改动该文件）。

核对 SQL（在目标库/分片库执行；也可在 `teaching_schema.sql` 末段注释中复制）：

```sql
-- 附录 B 表数（应 27；启用缓存后 28）
SELECT COUNT(*) AS appendix_b FROM information_schema.tables
 WHERE table_schema = DATABASE() AND table_name NOT LIKE 'teaching\_%' AND table_name NOT LIKE '%\_legacy';
-- 教学表数（应 15；须排除 teaching_practices_legacy）
SELECT COUNT(*) AS teaching FROM information_schema.tables
 WHERE table_schema = DATABASE() AND table_name LIKE 'teaching\_%' AND table_name NOT LIKE '%\_legacy';
-- 零跨表外键（两方向均应 0 行）
SELECT table_name, column_name, referenced_table_name, constraint_name
  FROM information_schema.key_column_usage
 WHERE table_schema = DATABASE() AND referenced_table_name IS NOT NULL
   AND table_name NOT LIKE '%\_legacy' AND referenced_table_name NOT LIKE '%\_legacy'
   AND ((table_name LIKE 'teaching\_%' AND referenced_table_name NOT LIKE 'teaching\_%')
     OR (table_name NOT LIKE 'teaching\_%' AND referenced_table_name LIKE 'teaching\_%'));
-- 引擎/排序规则（应 15 行 InnoDB / utf8mb4_unicode_ci）
SELECT engine, table_collation, COUNT(*) FROM information_schema.tables
 WHERE table_schema = DATABASE() AND table_name LIKE 'teaching\_%' AND table_name NOT LIKE '%\_legacy'
 GROUP BY engine, table_collation;
```

实跑（MySQL 服务端 26.7.0 / 客户端 8.4.9）：shard 库 `argument_annotator_v2_dbwork_test` 27→42、+可选缓存→43（附录 B 28）、
反向加载 15→42、重复加载 rc=0、零跨表 FK 0、15 表 22 FK / 24 CHECK / 24 UNIQUE、视图/触发器/routines 0/0/0；
目标库 `argument_annotator_v2` 32→47（附录 B 27 + `*_legacy` 5 + 教学 15），既有数据行数不变（`users=7/tasks=4/documents=4/audit_logs=3/teaching_practices_legacy=2`），
教学表 0 行；24 例约束探针（事务内 `ROLLBACK`）全部符合预期（1062×5、3819×15、1452×3、1451×1、3819 类型码 1 等，逐条见 `reports/p4_teaching_schema.md` §3.1）。

### 12.3 授权脚本 P4 变更（`grants/app_account_grants.sql`）

- 新增 **§4**：15 张 `teaching_*` 表逐表 `SELECT, INSERT, UPDATE, DELETE`（`'laas_app'@'localhost'` 与 `'@127.0.0.1'` 各 15 条）；
  口径依据 spec §4 P4 行未设只增/只读表 → 按常规表 CRUD；**前置**：执行脚本前须已加载 `teaching_schema.sql`，否则 GRANT 报 **1146**。
- 原 §4 可选块顺延为 **§5**：§5.1 `granularity_comparisons`（第 28 表，表存在时才可 GRANT，默认注释）、
  §5.2 教学表可选收紧（`teaching_classes`/`teaching_class_members` 仅 SELECT、`teaching_reviews` 仅 SELECT,INSERT，默认注释）、
  §5.3 R-2、§5.4 `*_legacy` 只读、§5.5 口令轮换、§5.6 回滚、§5.7 核对 SQL（P3 报告中引用的 §4.1/§4.2/§4.3/§4.5 依次对应 §5.1/§5.3/§5.4/§5.6）。
- P3 三张只增表（`audit_logs`/`export_snapshots`/`exports`）与 `*_legacy` 零权限**未变**；`__APP_DB_PASSWORD__` 占位保留（文件内 6 处）。
- 实跑（本地 root 执行临时替换副本，仓库脚本不动）：连续 3 次 rc=0；每 host `TABLE_PRIVILEGES` **162 行 / 42 表**、`SHOW GRANTS` 43 行；
  教学表 CRUD 全通（含事务内 INSERT+ROLLBACK）；`audit_logs`/`export_snapshots`/`exports` UPDATE/DELETE **6 条 1142**；
  `teaching_practices_legacy` 1142、旧库 1142、`CREATE TABLE`/`GRANT` 1142；其他 19 个账号 `SHOW GRANTS` diff 为空。

## 13 P4 教学演示/测试夹具 `fixtures/teaching_demo.sql`（T13 追加）

**文件**：`database/fixtures/teaching_demo.sql`（db-migration 唯一 owner；纯数据 `INSERT IGNORE`，无 DDL / 无种子 / 无 `USE` / 无 `CREATE DATABASE` / 无 UPDATE / DELETE / 无 `SET FOREIGN_KEY_CHECKS=0` / 不依赖 mysql `SOURCE`）。
**作用**：为 P4 教学演示与 qa 教学用例提供**最小底座**——2 个教学班级 + 8 条班级成员（跨班隔离布局）+ 5 个知识点；
`teaching_exercises` 及下游（题目/发布/结果集/命题/关系/端点/布局/比对/差异/复评）**不预置**，由 qa/演示经 HTTP API 创建（避免与 API 自增 id 和状态机抢数据）。

### 13.1 加载顺序（必须先满足前置，否则成员 user_id 会悬空）

```bash
# 1) 测试库引导：schema_v2.sql（27 表 + 种子 admin #1 / 指南 v1.2 #1 / 要素类型 1–12 / 关系类型 1–5）
#    —— qa 侧由 tests/db/bootstrap.js 完成（`node tests/db/bootstrap.js`）；分片库用 sed 替换库名
# 2) teaching_schema.sql（库名 token 替换为目标测试库名；表不存在则成员 FK/授权均不可用）
sed 's/argument_annotator_v2/argument_annotator_v2_test/g' database/teaching_schema.sql \
  | mysql ... --default-character-set=utf8mb4
# 3) 夹具用户（#8/#11/#12/#21/#31/#99；口令明文 test123456，仅测试用）
mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/fixtures/00_seed_base.sql
# 4) 教学演示夹具（可重复加载）
mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/fixtures/teaching_demo.sql
```

顺序理由：`teaching_class_members.user_id` 是**逻辑引用 users.id（教学表对 users 无 FK）**，DB 不会拦悬空引用，
但缺少 `00_seed_base.sql` 时后端 `findTeachingUser` 查不到用户会直接 401；admin `#1` 来自 `schema_v2.sql` 种子。
`teaching_demo.sql` 与 `a.sql`/`a_prime.sql`/`b.sql`/`c_base.sql`/`c_tc_uc12_*.sql` **无 id 冲突**（前者只写 `teaching_*`，后者只写生产表），
两者可共存；教学用例若不需要生产基线行，仅加载 1)+2)+3)+4) 即可。

### 13.2 固定 id 与跨班布局

| 对象 | 固定 id / 值 |
|---|---|
| `teaching_classes` | `#1` `external_class_id='EXT-CLASS-2026-A'`、`class_name='法学论证标注教学班 A 班'`、`term='2026-2027-1'`；`#2` `EXT-CLASS-2026-B`、`B 班`、`2026-2027-2` |
| `teaching_class_members` | `#1` class1/user21/teacher；`#2` class1/user1/teacher；`#3` class1/user8/student；`#4` class1/user11/student；`#5` class1/user12/student；`#6` class2/user1/teacher；`#7` class2/user31/student；`#8` class2/user99/student（均 `status=1`） |
| 学生名册数 | class1 = **3**（`#8/#11/#12`）、class2 = **2**（`#31/#99`）——参与率分母来源 `CLASS_ROSTER` |
| `teaching_knowledge_points` | `#1 KP-GF`（GF/EASY）、`#2 KP-GM`（GM/MEDIUM）、`#3 KP-SM`（SM/MEDIUM）、`#4 KP-SF`（SF/EASY）、`#5 KP-GM-L`（GM-L/HARD）；`element_type_code` 均命中指南 v1.2 要素类型 code（逻辑引用，无 FK） |
| 自增计数器 | 显式固定 id 插入后 MySQL 自动推进：classes→3、members→9、knowledge_points→6；API 新建数据不撞号 |

**可断言的权限/隔离场景**（后端 §2.2(g) 已冻结 bizCode；403 均为 `FORBIDDEN_*` + `data.reason`）：

| 场景 | 账号 | 预期 |
|---|---|---|
| 教师跨班 403 | `#21`（`teaching_role=teacher`，仅 class 1 教师）访问/操作 class 2 | 403 `FORBIDDEN_NOT_MEMBER` / `reason='NOT_CLASS_TEACHER'` |
| 学生跨班 403 | `#8/#11/#12` → class 2；`#31/#99` → class 1 | 403 `FORBIDDEN_NOT_MEMBER` / `reason='NOT_IN_CLASS'` |
| 角色不符 | `#21` 打学生端点 / `#8` 打教师端点 | 403 `FORBIDDEN_NOT_ANNOTATOR`（`NOT_STUDENT`）/ 403 `FORBIDDEN_NOT_CREATOR`（`NOT_TEACHER`） |
| 本班教师 | `#21` → class 1；`#1` → class 1 与 class 2 | 可建练习/确认答案版本/发布/统计/复评 |
| 本班学生作答 | `#8/#11/#12` → class 1 练习；`#31/#99` → class 2 练习 | 可提交作答、查看本人提交 |
| 管理员教师 | admin `#1`（`roles=["admin","creator"]`、`teaching_role='teacher'`）**同任两班教师** | 两班均可见可写（演示/管理员账号不被锁死）；要测“教师非本班”用 `#21` |

> 说明：教师跨班为**单向**可测（`#21` → class 2）。另一方向（`#1` 非 class 1 教师）不成立，因为 `#1` 有意同时任两班教师以便演示/管理员账号可用；如需双向隔离，可另造教师账号或临时删 `teaching_class_members #2`（勿改本夹具）。
>
> **登录账号对照**（口令：admin `123456`、夹具用户 `test123456`；均仅本地测试凭据）：`#1 admin`（teacher，两班教师）、`#21 adjudicator21`（teacher，仅 class 1）、`#8 creator`、`#11 annotator11`、`#12 annotator12`（student，class 1）、`#31 dual31`、`#99 adjudicator99`（student，class 2）。

### 13.3 加载后断言（实跑结论见 `reports/p4_teaching_schema.md` §6）

```sql
-- 计数：classes=2、members=8、kps=5；exercises/items/pub/result_sets 均 0
SELECT (SELECT COUNT(*) FROM teaching_classes) AS classes,
       (SELECT COUNT(*) FROM teaching_class_members) AS members,
       (SELECT COUNT(*) FROM teaching_knowledge_points) AS kps;
-- 班级布局：class1 teachers=2/students=3；class2 teachers=1/students=2
SELECT c.id, c.external_class_id, c.term,
       SUM(m.member_role='teacher') AS teachers, SUM(m.member_role='student') AS students
  FROM teaching_classes c LEFT JOIN teaching_class_members m ON m.class_id=c.id
 WHERE c.id IN (1,2) GROUP BY c.id, c.external_class_id, c.term ORDER BY c.id;
-- 应 0 行：成员 user_id 不存在于 users，或 users.teaching_role 与 member_role 不一致
SELECT m.id, m.user_id, m.member_role, u.id AS user_exists, u.teaching_role
  FROM teaching_class_members m LEFT JOIN users u ON u.id = m.user_id
 WHERE m.class_id IN (1,2) AND (u.id IS NULL OR u.teaching_role <> m.member_role);
```

### 13.4 重复加载语义与清理

- **可重复加载**：`INSERT IGNORE` 按主键 / 唯一键（`uk_tcls_external`、`uk_tcm_class_user`、`uk_tkp_code`）跳过已存在行
  → 第二次加载 **rc=0**（`--show-warnings` 可见 15 条 `1062 Duplicate entry` 警告，属预期），行数不变；
  **不删改既有行**、不触达引用班级的下游表（实测：先建 1 条 `teaching_exercises`（class 1）再重载 → rc=0、练习行保留）。
  与 `REPLACE` 的区别：`REPLACE` 会先删行（`teaching_exercises.class_id` 为 `ON DELETE RESTRICT` 时会 1451 失败并触发成员级联删除），故本夹具**不用** `REPLACE`。
- **不覆盖**：若手工改过某行（如把成员 `status` 改 0），重载不会还原——需按“重置”处理。
- **重置 / 清理**（自选其一，仅作用于 `*_test` / 分片库）：
  `TRUNCATE teaching_class_members; TRUNCATE teaching_knowledge_points; TRUNCATE teaching_classes;`（按 FK 子→父顺序）后重新加载；
  或整库重建（`DROP DATABASE` + `CREATE DATABASE` → 1)~4) 重新加载）。**不得**在目标库 `argument_annotator_v2` 或旧库 `argument_annotator` 执行。
- **数据性质**：全部为合成测试数据；账号口令（夹具 `test123456`、admin `123456`）仅本地测试凭据，不写用户文档、不进生产。

### 13.5 约束边界探针（本地实跑，`--force` 单条执行、不留行）

| 探针 | 预期/实测 errno |
|---|---|
| 重复 `external_class_id`（`uk_tcls_external`） | 1062 ✓ |
| 同班同用户重复成员（`uk_tcm_class_user`） | 1062 ✓ |
| `member_role='guardian'` 非法枚举 | 1265 ✓ |
| 成员 `class_id=999` 不存在（`fk_tcm_class`） | 1452 ✓ |
| 重复 `kp_code='KP-GF'`（`uk_tkp_code`） | 1062 ✓ |

探针后三表计数仍为 2 / 8 / 5（无残留）。纯数据扫描（qa `assertPureDataFixture` 同一正则去注释）：**0 命中**，3 条语句均为 `INSERT IGNORE INTO`。
