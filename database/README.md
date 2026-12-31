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
| `fixtures/run_constraint_tests.py` | 约束边界测试**唯一实现**（55 例：正向夹具 8 + N1–N13 16 + ①–⑫ 22 + 参考 4 + `legacy-docs` JSON 校验 4；退出码 0/非 0；末行 `ALL_PASS`/`SOME_FAILED`） |
| `fixtures/legacy-docs.sample.json` | **FE-Q4/DB-Q4 旧文书回归样例**（3 份：普通多段 / 含 emoji 代理对 / 连续空行与连续空格；纯 JSON、不写库；`run_constraint_tests.py` 的 `JSON-0..JSON-3` 校验可解析与 UTF-16 切片回环一致） |
| `migrations/00_preflight.sql` | 旧库只读预检（26 项 + 2 张明细表） |
| `migrations/00_backup.sh` | 迁移前备份 + 可选还原演练（`VERIFY=1`） |
| `migrations/01_users.sql` … `10_legacy_tables.sql` | 分段迁移（各自可重入、段尾 `SIGNAL` 校验） |
| `migrations/run_all.sql` | 迁移总入口（按序 `SOURCE` 01–10） |
| `migrations/verify_migration.sql` | 对账（46 项 `item/old_cnt/new_cnt/diff/status`，应全 `OK`） |
| `migrations/99_rollback.md` | 备份/回滚/演练说明 |
| `migrations/sample_old_data.sql` | **仅本地演练**：旧库合成样例数据（不进生产；用于迁移/对账实跑） |
| `reports/reconciliation.md` | P1 迁移对账与幂等演练报告（实跑结论） |
| `reports/preflight_*.txt`、`reports/verify_*.txt`、`backup/` | 运行产物，**不进 git**（见 `database/.gitignore`） |

> P2/P3/P4 交付（`migrations/checks_p2.sql`、`grants/app_account_grants.sql`、`fixtures/c_tc_uc12_*.sql`、
> `teaching_schema.sql`）不在 P1 范围，尚未落盘。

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
   而是取枚举首值 `GUIDELINE`（见约束测试 `REF-1364b`）；写入路径必须显式提供 `event_type`。
4. **`MD5()`** 在本机已被移除，抽样哈希统一 `SHA2(...,256)`。
5. **旧库排序规则**为 `utf8mb4_0900_ai_ci`（旧 `schema.sql` 只写 `DEFAULT CHARSET=utf8mb4`），
   跨库比较必须显式 `COLLATE`（迁移脚本已处理）。
6. **R-1 同人兼任冲突**：`03_members.sql` 在冲突 >0 时 `SIGNAL` 硬中断（不静默丢行），处置待 team-lead 裁决。
7. **MySQL 8.0.16–8.4.x 兼容性**：DDL 只用 8.0.16 起支持的特性；本次仅在 26.7.0 实跑，
   8.0.16/8.4.9 未单独实跑（`sql_mode`、`CHECK`、生成列、复合外键均为向下兼容特性）。
