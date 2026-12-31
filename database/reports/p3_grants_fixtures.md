# P3 交付与验证报告：应用账号授权脚本 + TC-UC12 夹具（T12）

> 角色：db-migration；范围：`database/grants/app_account_grants.sql`、`database/fixtures/c_tc_uc12_*.sql`；
> 依据：`docs/specs/db-migration.md` §4（P3）/§6.3/§7、`docs/plans/db-migration.md` T12、设计文档表 7-1。
> 环境：MySQL 服务端 **26.7.0**、客户端 `mysql Ver 8.4.9 for Win64`（`--default-character-set=utf8mb4`）、
> `sql_mode=ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION`。
> 隔离：夹具实跑使用独立 shard 测试库 **`argument_annotator_v2_dbwork_test`**（未触碰 `argument_annotator_v2_test`）；
> 每次重建流程 = `DROP DATABASE` → `schema_v2.sql`（库名 token 替换，27 表）→ `00_seed_base.sql` → 单个 `c_tc_uc12_*.sql`。
> 夹具实跑凭据取自本地被忽略的 `database/.env`（`laas_dev`）；授权实跑由 team-lead 2026-12-31 授权本地
> `root@localhost` 执行（口令不入报告/仓库/脚本；脚本内保持 `__APP_DB_PASSWORD__` 占位）。
> 结论：**授权脚本已实跑通过（含越权 1142）**；4 个 P3 夹具加载与断言全部通过；`checks_p2.sql` 零违例。

## 1 交付物

| 文件 | 说明 |
|---|---|
| `database/grants/app_account_grants.sql` | `laas_app@localhost` / `@127.0.0.1` 建号 + 逐表授权（占位口令 `__APP_DB_PASSWORD__`） |
| `database/fixtures/c_tc_uc12_final.sql` | TC-UC12 正向终态（`#701`/`#711–#713`/`#901`、`#55 SUBMITTED`、幂等 `K1`、`audit_logs` 1 行） |
| `database/fixtures/c_tc_uc12_revision.sql` | TC-UC12-13 BR-82 修订终态（`#3 SUPERSEDED`/`#4 FORMED`/`#201–#205`/修订映射 5 行/`#702`/`#901`/幂等 `K7`/审计 4 行） |
| `database/fixtures/c_tc_uc12_role_cycle.sql` | TC-UC12-04c 角色图成环（仅 `BR-87.ROLE_GRAPH` 失败） |
| `database/fixtures/c_tc_uc12_empty_relations.sql` | TC-UC12-05a/05b 空关系候选 |
| `database/README.md` | 新增 §11（授权脚本口径/命令/验证表；P3 夹具表/加载规则/口径 5 条）、§1 文件清单 |
| `database/fixtures/c_base.sql` | 仅改文件头注释：P3 夹具为自包含终态、不叠加本文件（消除与 README/spec 的口径矛盾） |

## 2 授权脚本：静态核对与实跑状态

### 2.1 静态核对（通过）

- 脚本内被授权的表 = `schema_v2.sql` 的 **27 张表**，逐表覆盖、无遗漏无多余（脚本化比对 `TABLE_SETS_IDENTICAL`）：
  `grep '^CREATE TABLE'` 27 项 与 `grep '^GRANT' … ON argument_annotator_v2.<tbl>` 27 项 `diff` 为空。
- 每个 host 各 **27 条** GRANT（24 常规 + 3 受限）；两个 host 合计 54 条。
- 仅 3 张表拿到 `SELECT, INSERT`：`audit_logs`、`export_snapshots`、`exports`；其余 24 张为 `SELECT, INSERT, UPDATE, DELETE`。
- 脚本无 schema 级 `ON argument_annotator_v2.*` 授权（故不存在“schema 级 GRANT + 表级 REVOKE 无效”的坑）；
  无 DDL/GRANT/FILE/SUPER 授权；无 `DROP USER`；不含任何对 root / `laas_dev` 的语句。
- 占位口令：脚本文件内 **保留** `__APP_DB_PASSWORD__`（未替换为真实口令；真实口令不入库）。

### 2.2 语法探针（通过，仅证明语句可解析）

以本地 `laas_dev`（无 `CREATE USER` / `GRANT OPTION`）逐条执行脚本中的 5 类语句，均因**权限**被拒而非语法错误：

| 语句 | 返回 |
|---|---|
| `CREATE USER IF NOT EXISTS 'laas_app'@'localhost' IDENTIFIED BY '__APP_DB_PASSWORD__'` | `ERROR 1227` Access denied; you need CREATE USER privilege |
| `REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'laas_app'@'localhost'` | `ERROR 1227`（同上） |
| `GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.users TO 'laas_app'@'localhost'` | `ERROR 1142` GRANT command denied … for table 'users' |
| `GRANT SELECT, INSERT ON argument_annotator_v2.audit_logs TO 'laas_app'@'localhost'` | `ERROR 1142` GRANT command denied … for table 'audit_logs' |
| `ALTER USER 'laas_app'@'127.0.0.1' IDENTIFIED BY '__APP_DB_PASSWORD__'` | `ERROR 1227` |

### 2.3 建号 + 权限矩阵实跑（**已通过**，2026-12-31 补跑；管理员凭据由 team-lead 授权，报告与仓库均不写口令）

前置阻塞（已解除）：本机 `laas_dev` 无 `CREATE USER`/`GRANT OPTION`（`CREATE USER` → 1227）。lead 授权本地
`root@localhost` 后按下列步骤补跑；脚本占位仅在**本地临时副本**（仓库外）替换为本地测试口令。

```bash
sed "s/__APP_DB_PASSWORD__/<local_pwd>/g" database/grants/app_account_grants.sql > <tmp>/grants_local.sql
mysql -h 127.0.0.1 -P 3306 -u root -p --default-character-set=utf8mb4 < <tmp>/grants_local.sql   # 第 1 次
mysql … < <tmp>/grants_local.sql   # 第 2 次
mysql … < <tmp>/grants_local.sql   # 第 3 次
```

| 验收点 | 实测（MySQL 服务端 26.7.0） |
|---|---|
| 建号 | `laas_app@localhost`、`laas_app@127.0.0.1` 均在 `mysql.user`，插件 `caching_sha2_password`（服务端默认） |
| 幂等（可重复执行） | 连续 **3 次**执行均 **rc=0**、无报错；3 次后权限清单与首次完全一致（每账号 `TABLE_PRIVILEGES` 102 行 / 27 表） |
| `REVOKE ALL PRIVILEGES, GRANT OPTION FROM` | 新账号**首次**执行与后续重复执行均不报错（无需跳过该行；脚本注释中的“1141/1396 兜底”未触发） |
| 权限清单（信息模式核对） | 每账号 `TABLE_PRIVILEGES` **102 行 = 24 表×4 + 3 表×2**，`COUNT(DISTINCT TABLE_NAME)=27`，`SUM(UPDATE\|DELETE)=48`（= 24 表×2，仅 3 张只增表）无 `UPDATE`/`DELETE`；`SCHEMA_PRIVILEGES` **0 行**；`USER_PRIVILEGES` 仅 `USAGE`；非 `argument_annotator_v2` 的表级授权 **0 行**；`SUPER/GRANT OPTION/CREATE/ALTER/DROP/FILE` 行数 **0** |
| 常规表 SELECT | `users`=7、`relations`=5（rc=0） |
| 常规表 UPDATE / DELETE / INSERT | `UPDATE users SET display_name=display_name WHERE id=1`（0 变更，rc=0）、`DELETE … WHERE 1=0`（0 行，rc=0）、`INSERT … SELECT … WHERE 1=0`（`users`/`documents`，0 行，rc=0）——**均无 1142** |
| 只增表 SELECT/INSERT | `audit_logs`/`export_snapshots`/`exports`：`SELECT` rc=0；`INSERT … SELECT … WHERE 1=0` rc=0 |
| 只增表 UPDATE/DELETE（越权） | 6 条**全部 `ERROR 1142 (42000)`**：`UPDATE command denied to user 'laas_app'@'localhost' for table 'audit_logs'`（`DELETE` 同）、`export_snapshots`、`exports` 各 UPDATE/DELETE 1 条 |
| 真实写入 + 回滚（无残留） | 以 `laas_app` 在事务内写 `users`(id=999999) / `audit_logs` / `idempotency_records` 均成功（事务内计数 `1/4/1`），`ROLLBACK` 后 `users/audit_logs/idempotency_records = 7/3/0` 与执行前一致 |
| 越库访问 | `argument_annotator.users` → **1142**；`lab6.users` → **1142**；`northwind.orders` → **1142**；`argument_annotator_v2_test.users` → **1142**；`USE argument_annotator` → **1044** |
| DDL / GRANT / 建号 | `CREATE TABLE`→1142、`DROP TABLE`→1142、`GRANT SELECT`→1142、`CREATE DATABASE`→1044、`CREATE USER`→1227 |
| `SHOW GRANTS`（laas_app 视角） | 28 行 = 1 行 `GRANT USAGE ON *.*` + 27 行 `argument_annotator_v2.<表>` 表级；含 `SUPER\|GRANT OPTION\|CREATE\|ALTER\|DROP\|FILE\|ALL PRIVILEGES` 的行数 **0** |
| 其他账号不受影响 | 执行前后对除 `laas_app` 与 `mysql.*` 系统账号外的全部账号（19 个 `user@host`，含 `root`、`laas_dev`×2、`admin_user`/`dev_user`/`guest_user`、`lab5_*`×4、`lab6_*`×3、`role_*`×6；`mysql.*` 系统账号不在比较范围）做 `SHOW GRANTS` 快照并 `diff`：**完全相同** |
| 探针残留 | 无 `p3_probe%` 库/表/账号；`argument_annotator_v2` 各表计数未变 |

Host 匹配实测说明：本机（Windows，`named_pipe=0`）以 `-h 127.0.0.1` 与 `-h localhost` 连接均由
`'laas_app'@'127.0.0.1'` 匹配（`CURRENT_USER()='laas_app@127.0.0.1'`）；`'laas_app'@'localhost'` 账号已建且授权清单
与前者逐项一致（`TABLE_PRIVILEGES` 102 行），供 socket/named-pipe 或服务端把客户端解析为 `localhost` 的场景
（Linux 上 `mysql` 默认走 unix socket 时命中该账号）。

本地账号现状：`laas_app@localhost` / `@127.0.0.1` 已在本机创建（本地测试口令，非生产凭据）；回收用脚本末 §4.5
`REVOKE ALL … / DROP USER …`。

## 3 P3 夹具：加载与断言（全部通过）

加载命令（每次重建后）：`mysql … argument_annotator_v2_dbwork_test < database/fixtures/00_seed_base.sql`，
再 `< database/fixtures/c_tc_uc12_<variant>.sql`。四个文件均为纯数据 INSERT：
用 qa `tests/db/fixtures.js::assertPureDataFixture` 的同一正则（`UPDATE|DELETE|ALTER|DROP|TRUNCATE|RENAME|USE|CREATE|GRANT|REVOKE|SET GLOBAL|CALL`，
去注释后匹配）扫描，结果 4/4 `PURE_INSERT_OK`。**注意**：`c_tc_uc12_final.sql` / `c_tc_uc12_revision.sql` 的
`adjudications` 段落已移到 `unique_relation_sets` 之后（`fk_adj_urs` 需父行先行），首版顺序曾报 `ERROR 1452 … fk_adj_urs`。

| 夹具 | 加载 | 关键断言（实跑值） |
|---|---|---|
| `c_tc_uc12_final.sql` | 0 报错 | `unique_relation_sets` 1 行 `#701` `FORMED` 基线 `#3`；`unique_relations` 3 行 `#711/#712/#713`（dedup_key `S\|p1\|p2`、`A\|p3\|r1`、`J\|p2\|p4\|p5`）；`unique_relation_endpoints` 7 行（`baseline_prop_set_id=3`、`unique_proposition_id` ∈ `#101–#105`、`child_unique_relation_id=711` 恰 1 行）；`export_snapshots` 1 行 `#901`（`urs=701`/`ups=3`）；`idempotency_records` 1 行（`K1`）；`audit_logs` 1 行 `SUCCESS`；`adjudication_items` 3 行 `AUTO_PASS`（`reason IS NULL`，`chk_item_autopass` 满足）；`adjudications #55` `SUBMITTED` v2（`ups=3`/`urs=701`，`chk_adj_submitted` 满足）；`task_documents #42` `ADJUDICATED` v9、`active_unique_prop_set_id=3`、`active_unique_rel_set_id=701`；`tasks #88` `ADJUDICATED`；`diagram_layouts(UNIQUE_RELATION_SET,#701)` 1 行 |
| `c_tc_uc12_revision.sql` | 0 报错 | `unique_proposition_sets` `#3` `SUPERSEDED`（`formed_flag=NULL`）+ `#4` `FORMED`（`revision_no=2`、`supersedes_set_id=3`）；`unique_propositions` 集合 `#3` 5 行 + 集合 `#4` 5 行（`#201–#205`，`#202` `RELABELED`）；`unique_proposition_revisions` 5 行 `101→201 KEPT / 102→202 RELABELED / 103→203 KEPT / 104→204 KEPT / 105→205 KEPT`；个人 `relation_endpoints` 11 行 `unique_proposition_set_id` 全为 `#3`（未随修订改变）；`relations` `#301/#302/#303` `ACTIVE`、`#311` `REJECTED`（`active_dedup_key=NULL`）、`#312` `ACTIVE`，`#302/#312` 键不变；`unique_relation_sets #702` `FORMED` 基线 `#4`；`unique_relations #711–#713`（`ups=4`）；7 条端点 `baseline_prop_set_id=4`、`unique_proposition_id` ∈ `#201–#205`、嵌套 `#711`；`export_snapshots #901`（`urs=702`/`ups=4`）；`adjudication_items` 4 行（2×`RESOLVE_RELABEL` + `ADOPT` + `REJECT`，理由均 ≥10 字）；`adjudications #55` `SUBMITTED` v3（`ups=4`/`urs=702`）；`task_documents #42` `ADJUDICATED` v10（active `#4`/`#702`）；`tasks #88` `ADJUDICATED`；`idempotency_records` 1 行（`K7`）；`audit_logs` 4 行（`revise-propositions/SUCCESS`、`rejected/REJECTED`、`draft/SUCCESS`、`submit/SUCCESS`） |
| `c_tc_uc12_role_cycle.sql` | 0 报错 | `unique_propositions` 仅 3 条（`#101–#103`）；`relations` 6 行（版本 `#31`：`#301 A\|p1\|p2`、`#302 S\|p2\|p3`、`#303 S\|p3\|p1`；版本 `#32`：`#311/#312/#313` 同键）全 `ACTIVE`；`relation_endpoints` 12 行；`unique_relation_sets`/`export_snapshots`/`idempotency_records` 均 0 行；`adjudications #55` `DRAFT` v1（`ups=3`）；`task_documents #42` `RELATION_ADJUDICATING` v8、`tasks #88` `PENDING_RELATION_ADJUDICATION`；草稿布局 6 图元（3 命题 + 3 关系）+ 6 边（图元数=命题/关系数、无孤立节点 → 失败面收敛到 `BR-87.ROLE_GRAPH`） |
| `c_tc_uc12_empty_relations.sql` | 0 报错 | `relations` 0 行、`relation_endpoints` 0 行、`unique_relation_sets` 0 行、`export_snapshots` 0 行、`idempotency_records` 0 行；`unique_propositions` 5 条；`annotation_versions #31/#32` 均 `SUBMITTED`（`stage='RELATION'`）；`adjudications #55` `DRAFT` v1 `declare_no_relation=0`；`task_documents #42` `RELATION_ADJUDICATING` v8 且 `active_unique_rel_set_id=NULL`；草稿布局 5 命题图元 + 0 边 |

`checks_p2.sql` 复核（同一 shard 库、每个夹具加载后各跑一次）：四个夹具 **A01–A05、B01–B14、C01–C08、E01、S01–S03 全 0（`OK`）**；
仅 `D02`/`S04`=5（`NOTE`，夹具测试库未迁移、无 `*_legacy` 表，属预期）。
即 `final`/`revision` 两份终态夹具经 P2 状态投影与活动指针/快照/结构自检均为**零违例**。

## 4 裁决落点、未验证项与遗留风险

**team-lead 2026-12-31 裁决（已落口径）**

1. **R-2**：`idempotency_records` 在 P3 **保持常规表权限**（`SELECT,INSERT,UPDATE,DELETE`，不收紧）；脚本末 §4.2
   继续留作 P4/后续可选项。
2. **`*_legacy` 归档表**：保持**零权限**（不授 `SELECT`）；若后续需要只读另行裁决（脚本末 §4.3 备用）。
3. **夹具 id**：修订终态唯一关系集沿用 **`#702`**（与 qa `ids.js` 的 `REVISION_UNIQUE_RELATION_SET_ID=702` 及
   spec §6.3 一致）；设计表 7-1 TC-UC12-13 ④ 的 `#701` 属待回写文案，由 docs（T8）对齐，夹具不改。
4. **qa loader**：保持自包含终态口径（`00_seed_base.sql` + 单个 `c_tc_uc12_<variant>.sql`，不叠加基线）；
   由 lead 转告 qa 调整 `tests/db/fixtures.js`，db 不改 `tests/`。
5. **认证插件**：保持服务端默认（`caching_sha2_password`，`mysql2` 可用），脚本不显式指定。
6. **占位哈希**：口径保留（`request_hash`/`content_hash`/`diagram_hash` 为占位 64 hex）；qa 用参数化 `applySql`
   覆写或以串行 HTTP 前置处理“同键重放”。

**未验证 / 非本角色范围**

1. 未在 MySQL **8.4.9 服务端**复跑（本次服务端 26.7.0；P3 新增内容为 DML 夹具与 GRANT 语句，8.0.16+ 语法）。
2. P3 e2e / 后端联调（TC-UC12-01～17 的 HTTP 路径、导出/审计实值）不属本角色；db 侧只交付夹具 DB 态与授权脚本。

**遗留观察（未裁决，不阻塞交付）**

3. 设计表 7-1 TC-06 的 `blockingItems` 示例写 `relationIds:[301,311]`、TC-09 写“#31 J 与 #32 M 并存”，而 `c_base.sql`
   中 doc #42 的 `PENDING_RELABEL` 只有 `#301`（`#311` 在 `c_base` 属 doc #41 / task #87），J/M 同在 av #31（`#303`/`#304`）。
   若 qa 按字面 `[301,311]` 断言会对不上；且“PENDING_REMAP 仅 warnings”在 `c_base` 无 `proposition_mappings` 行时
   可复现性偏弱（`tests/db/fixtures.test.js` 已断言四个基线 `proposition_mappings=0`，db 不擅自加行）。如需精确复现，
   可由 db 追加一个 `c_tc_uc12_pending.sql` 变体，待 lead/qa 确认后再做。
