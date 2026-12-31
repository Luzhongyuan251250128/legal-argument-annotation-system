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
| `schema_v2_optional_cache.sql` | 可选缓存表 `granularity_comparisons`（执行后 27 → 28 表，P4 启用） |
| `fixtures/00_seed_base.sql` | 夹具公共前置：夹具用户 `#8/#11/#12/#21/#31/#99` |
| `fixtures/a.sql` | 基线 A（待关系裁定） |
| `fixtures/a_prime.sql` | 基线 A′（关系裁定草稿 + 代理对样例，自包含 A 全量行） |
| `fixtures/b.sql` | 基线 B（A′ + 草稿布局，自包含） |
| `fixtures/c_base.sql` | 基线 C（脏/边界：PENDING_RELABEL/TIE、J/M 并存、空关系声明、专家裁决四态、#31 兼任成员行、无 FORM 集） |
| `fixtures/c_tc_uc12_final.sql` | **P3**：TC-UC12 正向终态（`unique_relation_sets #701`、`unique_relations #711–#713`、`export_snapshots #901`、`#55 SUBMITTED`、幂等 K1）；**自包含**，不叠加基线 |
| `fixtures/c_tc_uc12_revision.sql` | **P3**：TC-UC12-13 BR-82 修订终态（`#3 SUPERSEDED`、`#4 FORMED`、`unique_propositions #201–#205`、修订映射 5 行、`unique_relation_sets #702`、`#901`、幂等 K7）；**自包含** |
| `fixtures/c_tc_uc12_role_cycle.sql` | **P3**：TC-UC12-04c 角色图成环（仅 `BR-87.ROLE_GRAPH` 失败；3 命题/3 关系闭环，图元数一致无孤立节点）；**自包含** |
| `fixtures/c_tc_uc12_empty_relations.sql` | **P3**：TC-UC12-05a/05b 空关系（关系候选集为空、#55 DRAFT、5 命题图元 0 关系图元）；**自包含** |
| `grants/app_account_grants.sql` | **P3**：应用账号 `laas_app@localhost` / `@127.0.0.1` 逐表授权（口令占位 `__APP_DB_PASSWORD__`；`audit_logs`/`export_snapshots`/`exports` 仅 `SELECT,INSERT`） |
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
| `reports/preflight_*.txt`、`reports/verify_*.txt`、`backup/` | 运行产物，**不进 git**（见 `database/.gitignore`） |

> P3（`grants/app_account_grants.sql`、`fixtures/c_tc_uc12_*.sql`）已落盘（见 §11）；P4（`teaching_schema.sql`）尚未落盘。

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
| 不授 | schema 级通配 `argument_annotator_v2.*`、任何 DDL/GRANT/FILE/SUPER 全局权限、旧库 `argument_annotator.*` 与其他库 |
| 不改动 | root、`laas_dev` 等既有账号；不 DROP USER |
| 可选（默认注释） | P4 `granularity_comparisons`（表存在时才可 GRANT）、`*_legacy` 只读归档表、R-2 `idempotency_records` 收紧、口令轮换、回滚 |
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
| 备份/回滚 | 见脚本末 §4.5 `REVOKE ALL … / DROP USER …` | 回滚后账号不再可连 |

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
