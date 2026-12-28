# db-migration 工作 spec（数据库与迁移）

> 角色：项目级智能体 `db-migration`；约束来源：`.codebuddy/agents/db-migration.md`；日期：2026-12-28。
> 修订记录（2026-12-28）：校正目标新增表计数、G7 命名、`finalVersion.js` 行号等事实引用；澄清夹具与种子衔接、旧库只读与 `*_legacy` 落在目标库、拆行主键对齐、对账公式（归档项/草稿项/audit）、TC 范围（01～17）、可选缓存表 27/28 口径；补充路径缩写。
> 路径缩写：`_debate/...`、`_gen/...` 相对 `docs/requirements/requirements-from-past-group-homework-and-class-sumarries/设计文档/`；`需求/`、`用例/` 相对 `docs/requirements/requirements-from-past-group-homework-and-class-sumarries/`；`D` = `_debate/final_doc_text.txt`；`database/`、`server/` 相对仓库根。
> 范围：本 spec 只定义本角色工作口径，不含 DDL / 迁移脚本 / 夹具代码；修订仅改本 spec 与 plan，不改其他文件，不执行 git。

## 1 角色与职责边界

**负责（唯一写入范围）**
- `database/`：目标 28 张表 DDL、种子数据、旧 12 张表 → 目标库迁移脚本、备份/回滚、对账查询、测试夹具与约束边界测试。
- 仅本地/测试库验证，并记录实际 MySQL 版本与执行结果；破坏性操作前必须备份并给出回滚方法。

**不负责（只报告，不修改）**
- `server/`、`frontend/`、`docs/` 正文；旧接口 410、服务层校验、`server/.env` 切换由 backend/主 Agent 负责。
- 不改写附录 B 契约；发现 DDL 矛盾/缺口只报告并标“待裁决”（见 §3.3、§7）。
- 本轮：不写任何 SQL、不执行 mysql、不执行 git（统一由主 Agent 提交）。

**拟落地文件布局（待主 Agent 确认命名）**：`database/schema_v2.sql`（28 表 + 种子）、`database/migrations/01_*` ~ `0N_*.sql`、`database/migrations/verify_migration.sql`、`database/fixtures/*.sql`、`database/fixtures/run_constraint_tests.py`、旧 `database/schema.sql`/`reset.sql` 保持历史基线不改；另含 plan 已列名：`database/README.md`、`database/migrations/run_all.sql`、`00_preflight.sql`、`00_backup.sh`、`99_rollback.md`、`checks_p2.sql`、`database/grants/app_account_grants.sql`、`database/reports/`、`database/backup/`、`database/seeds/`、`database/teaching_schema.sql`（P4）。

## 2 依据与关键口径

| 依据 | 位置（已核对） | 对数据库的约束 |
|---|---|---|
| 已确认决策 D1–D4 | `_debate/final_doc_text.txt:13` | D2 四阶段流程；D3 数据池与多文书任务；D4 现状基线 + 分期改造 |
| 现状盘点与差距 | 同文件 `:119-140`（表 2-1/2-2） | 旧库 12 表：`schema.sql:27-253`；缺口：任务-文书、指南版本、关系端点拆表、四阶段、快照、兼任/审计 |
| 目标数据模型 | `:378-396`（表 5-5，主文 15 表） | 结果集四类表 + `export_snapshots` + `adjudication_items` |
| 核心表与约束 | `:489-496`（6.6）、`:509-517`（6.7 BR-82） | 枚举/列名以附录 B 为唯一真源（`:490`）；生成列唯一兜底；复合外键；MySQL 8.0.16+，8.4.9 实测通过（`:496`） |
| 横切口径 | `:605-613`（6.8.2–6.8.4） | `audit_logs` 只增不改、`idempotency_records` 唯一键、字符索引 UTF-16 码元闭开区间 `[start,end)`，禁 `CHAR_LENGTH/SUBSTRING` 算索引 |
| 旧接口与迁移 | `:630-638`（6.9 表 6-7） | tasks 1:1:1 拆、labels→v1.2 种子、旧 final→唯一集+快照、`labels_legacy`、`teaching_practices` 更名 legacy、迁移对账报告 |
| 验证场景 | `:657-693`（表 7-0/7-1） | 基线 A/A′/B/C 与 TC 的 DB 断言 |
| 分期路线 | `:727-733`（8.1） | P1 先数据模型 + 迁移对账；P4 教学表独立 |
| 附录 A/B | `:754-769`、`:771-952`（DDL `:774-952`）、`:953-958` | 28 表 = 15 核心 + 12 业务 + 1 可选缓存 |
| ADR | `:244-247`（ADR-03）、`:253-256`（ADR-04） | 旧 tasks 1:1:1 迁移；`source_hash` 全局唯一；任务 9 态/文书 11 态为投影 |
| 需求口径 | `需求/00_SRS决策记录.md:19`（D10）；`用例/05_需求冲突与默认口径.md:12,21,24,28-29`（Q-04、D-02、D-05、D-09、D-10） | 字符索引 UTF-16；旧 final 不可续裁/重开（Q-04）；理由≥10 字；IS/Non 不设标注入口 |
| DDL 实跑 | `_gen/_ddl_check.sql:32-207`（28 个 CREATE TABLE）、`_gen/_ddl_fixture_test.py:19-92`、`_debate/round6_ddl_execution.md:10-60` | 22 条正向夹具 + 16 项边界（N1–N13）PASS；`_debate/round7_R5_复核.md:4` 确认附录 B 与 `_ddl_check.sql` 表集合/顺序一致 |
| 旧库脚本 | `database/schema.sql:15-287`、`database/reset.sql:1-9`、`server/db.js:3-14` | 旧库 `argument_annotator`，`utf8mb4_unicode_ci`（`schema.sql:20`），`charset: utf8mb4` |

**关键口径（硬约束）**
1. 主键/外键一律 `BIGINT UNSIGNED`；`InnoDB`、`utf8mb4`；MySQL 8.0.16+（CHECK、STORED 生成列、复合外键、函数唯一键生效）。
2. 字符索引：列 `INT UNSIGNED`，UTF-16 码元闭开区间 `[start,end)`，`chk_documents_reason` / `chk_prop_range` / `chk_up_range` 要求 `end > start`；禁止用 `CHAR_LENGTH/SUBSTRING` 计算索引。`CHAR_LENGTH(TRIM(...))` 仅用于理由字数（`D:875,905,913,956` 已注释）。
3. 关系类型限 `S/A/M/J/I`（`chk_rel_type_code`、`chk_ur_type_code`、`chk_grt_code`）；元数/有序元数据在 `guideline_relation_types`。
4. 状态枚举大小写冻结：`annotation_versions.stage/status`、`relations.status` 4 值、`task_documents.doc_state` 11 值、`tasks.status` 9 态、`audit_logs.result` 4 值（`D:800,858,793,941`）。
5. 唯一兜底：`uk_ups_formed/uk_urs_formed (task_document_id, formed_flag)`、`uk_rel_active_dedup (annotation_version_id, active_dedup_key)`、`uk_tdm_one_adjudicator (task_document_id, adjudicator_slot)`、`uk_snap_urs (unique_relation_set_id)`、`uk_idem_scope (scope, scope_key, idem_key)`。
6. 类型复合外键：`propositions/unique_propositions` 以 `(guideline_version_id, *_type_id)` → `guideline_element_types(guideline_version_id, id)`；`relation_endpoints.proposition_id` 指向 `unique_propositions(id, unique_proposition_set_id)` 而非个人命题（N2 已验 1452）。

## 3 旧 12 张表 → 目标 28 张表映射与缺口

### 3.1 旧表映射（旧行号均指 `database/schema.sql`）

| # | 旧表（行） | 目标表 / 处置 | 列与数据映射要点 | 缺口 / 待裁决 |
|---|---|---|---|---|
| 1 | `users`（27-43） | `users`（追加列，`D:774-779`） | 原列同名保留；新增 `can_export TINYINT(1) NOT NULL DEFAULT 0`；旧 admin（`schema.sql:277-287`，roles `['admin','creator']`）保留 | admin 是否默认 `can_export=1`（D-01 导出权）待定 |
| 2 | `tasks`（48-73） | `tasks` + `documents` + `task_documents`（1:1:1，ADR-03 `D:244-246`） | `tasks.id` 保留 → `documents`/`task_documents` 同值对齐便于对账；`name→documents.title`、`doc_type→documents.doc_type`、`case_type→documents.case_type`、`detail→documents.detail`、`source_text→documents.source_text`、`reason_start/end→documents.reason_start/end`；`reason_text` 不落库（`D:782`，由 JS slice 派生）；新算 `source_hash=sha256(source_text)`、`text_length_utf16=source_text.length`、`doc_code` 新生成唯一；`tasks.guideline_version_id=#1`（v1.2 种子）；`labels_json` 无落点 | ① 草稿 `is_created=0` 且 `source_text=''` 多行将因 `uk_documents_hash` 冲突（`D:784`）；② `reason_end<=text_length_utf16` 校验失败须置 NULL/`reason_status='FAILED'`；③ `labels_json` 快照丢失需归档；④ 状态映射：`is_created=0→tasks.status='DRAFT'`+`doc_state='PENDING_ANNOTATION'`；`annotation_submitted=1→PENDING_PROPOSITION_ADJUDICATION`；`adjudicated=1→ADJUDICATED`；有旧导出→`EXPORTED`（待确认） |
| 3 | `task_assignees`（78-88） | `task_document_members`（`D:806-811`） | `task_id→task_document_id`，`member_role='ANNOTATOR'`，`assigned_at` 保留，`assigned_by=NULL` | 与 #4 合并后同人同文书冲突（`uk_tdm_td_user`）需先查脏数据 |
| 4 | `task_adjudicators`（94-105） | 同上 `member_role='ADJUDICATOR'` | `uk_task_adjudicators_task`（每任务 ≤1 裁定者）天然满足 `adjudicator_slot` 唯一 | 旧库可能存在标注者同时为裁定者（`tasks.js:303-322,586-633` 曾“标注者优先静默跳过/改派删版本”），违反独立性与 `uk_tdm_td_user`，需冲突清单与处置口径 |
| 5 | `labels`（110-123；种子 259-269） | `guideline_element_types` 种子 + `labels_legacy` 只读（`D:636,638`） | 10 行旧标签迁 v1.2：`SF/GF/SM/GM`（primary）+ `GM-L/GM-I/GM-U/GM-M/GM-O/SM-C`（secondary），`annotation_enabled=1`；补 `IS/Non`（`level='non_proposition'`, `annotation_enabled=0`）；`parent_code` 自引用 FK `fk_get_parent` 要求父行先插；不设 `guideline_relation_types` 数据行于 labels | 旧 `tasks.labels_json` 若含种子外编码（如 GM-C），类型 FK 失败 → 仅保留 `primary_code`、`*_type_id=NULL`；GM-C→SM-C 归并（附录 C-14 `D:976`） |
| 6 | `annotation_versions`（128-143） | `annotation_versions`（`D:836-843`）+ `unique_proposition_sets`/`unique_propositions`/`proposition_mappings` + `unique_relation_sets`/`unique_relations`/`unique_relation_endpoints` | `task_id→task_document_id`；加 `stage`、`round_no=1`；`draft→DRAFT`、`submitted→FROZEN(PROPOSITION)/SUBMITTED(RELATION)`、`final→`按 stage、`rejected→SUPERSEDED`；旧 final 版本（`adjudications.final_annotation_version_id` 或 `tasks.final_annotation_version_id` 或 `status='final'`）合成 `unique_proposition_sets(FORMED,rev=1)`+`unique_propositions(provenance='ADOPTED')`+`unique_relation_sets(FORMED)`+`unique_relations`+`unique_relation_endpoints`+`export_snapshots(legacy:true)` | ① 旧一版同时含命题与关系，新表按 stage 拆两行；② `chk_av_relation_ups` 要求 RELATION 版 `unique_proposition_set_id NOT NULL` → 非 final 个人关系版本无合法基线（见 §3.3 G2） |
| 7 | `propositions`（148-165） | `propositions`（`D:844-851`）；旧 final 另写 `unique_propositions`+`proposition_mappings` | `annotation_version_id→`命题版 id；`primary_label→primary_code` 并查 `guideline_element_types.id→primary_type_id`（同理 secondary）；`start_index/end_index` 保留（旧可 NULL，新 `NOT NULL`+`chk_prop_range`）；`pos_x/pos_y/sort_order` 保留；`source` 默认 `ANNOTATOR` | ① 旧索引 NULL 或 `end<=start` 行无法入库，需修复/归档口径；② 旧 `annotation_versions.final` 被裁定人写最终版本（`finalVersion.js:68-117` `copyVersion` 以 `adjudicatorId` 写 `status='final'`），`source` 无法区分 `ADJUDICATOR_SUPPLEMENT`，默认 `ANNOTATOR` 待确认 |
| 8 | `relations`（170-183） | `relations`（`D:856-863`）+ `relation_endpoints`（`D:864-869`）；旧 final 另写 `unique_relations`+`unique_relation_endpoints` | `task_id→`关系版 id；`type→type_code` 并查 `relation_type_id`（种子 1–5）；`endpoints` JSON 数字数组（`finalVersion.js:279-291` 只认 `p数字`，嵌套仅 `relationId` 对象）→ 拆 `relation_endpoints`：S/A `ordinal 0=SOURCE/1=TARGET`，J/M/I `MEMBER`；`dedup_key` 按 RelationKeyPolicy 重算（S/A 有序、J/M/I 端点排序）；`expression` 丢弃；`status` 默认 `ACTIVE` | ① 端点<2/自引用/未知引用/成环/重复键 → `status='PENDING_RELABEL', status_reason='LEGACY_MIGRATION'`（无端点行）或归档 `relations_legacy`（`D:638`）；② 同版本重复 `dedup_key` 只留一行 `ACTIVE`，其余置 `REJECTED/LEGACY_DUPLICATE`；③ 旧词/句/非 `p数字` 端点需丢弃并标记 |
| 9 | `adjudications`（188-203） | `adjudications`（`D:898-907`；`legacy_decisions_json`）+ `adjudication_items` | `task_id→task_document_id`；`stage` 按旧决策内容归 `PROPOSITION`/`RELATION`；`round_no=1`；`adjudicator_id` 保留；`label_decision/relation_decision/decisions_json→legacy_decisions_json`（只读存档，不伪造 items/理由，`D:638`）；`final_annotation_version_id→unique_proposition_set_id/unique_relation_set_id`；`decided_at→submitted_at` | `uk_adj_round (task_document_id, stage, round_no)` 与旧 `uk_adjudications_task_user` 不同；`chk_adj_submitted` 要求 SUBMITTED 行有唯一集 id；旧单行拆 1 行还是 2 行（PROPOSITION+RELATION）待裁决 |
| 10 | `exports`（208-221） | `exports`（`D:935-939`）+ `export_snapshots`（`D:916-920`） | `task_id` 保留；`filename`、`created_at`、`created_by` 保留（旧可 NULL→回退 admin）；`format` 大小写规范化（`JSON/Excel/SVG`→`JSON/EXCEL/SVG`）；`guideline_version→guideline_version` + 回填 `guideline_version_id=#1`；`file_path`（新 NOT NULL，旧无）由旧 `download_url` 推导或占位；`snapshot_id/task_document_id/manifest_json` 按 `chk_exp_kind` 二选一；旧 `download_url` 重写（静态目录下线） | **6.9（`D:638`）“回填 snapshot_id、guideline_version_id、manifest_json（单文书形式）”与 `chk_exp_kind`（`D:938`）互斥**：单文书形只能 `snapshot_id+task_document_id` 且 `manifest_json IS NULL`；任务级形 `manifest_json NOT NULL` 且两者 `NULL`（见 §3.3 G1） |
| 11 | `teaching_practices`（226-236） | `teaching_practices_legacy` 只读；P4 另建 `teaching_*` 独立物理表（`D:638,733`） | 旧表原行复制到目标库 `teaching_practices_legacy` 只读保留一阶段（旧库不改动）；P4 `teaching_*` 不在附录 B 28 表内（附录 A `D:754-769` 未含），P4 单独出 DDL | P4 教学表结构需按 RID-F6-01～20 另定，待 P4 启动 |
| 12 | `audit_logs`（241-253） | `audit_logs` 扩列（`D:940-943`） | `user_id→operator_id`；`payload→after_json`；`action/entity_type/entity_id/created_at` 保留；新增 `event_type`（NOT NULL）、`result`（默认 `SUCCESS`）、`operator_role`、`task_id`、`task_document_id`、`before_json`、`trace_id`、`ip` 可空 | 旧行无 `event_type`，需 `action→event_type` 映射表（9 类+ACCESS_DENIED，`D:606`）；未匹配行动归档或归类待裁决（见 §3.3 G3） |

### 3.2 目标新增表（20 个新表名，旧库无直接来源）

- 由旧表拆出（3）：`documents`、`task_documents`、`task_document_members`；指南（3）：`guideline_versions`、`guideline_element_types`（由 labels 10 行种子迁来，表名新）、`guideline_relation_types`；结果集/修订/映射（9）：`unique_proposition_sets`、`unique_propositions`、`proposition_mappings`、`relation_endpoints`、`unique_relation_sets`、`unique_relations`、`unique_relation_endpoints`、`unique_proposition_revisions`、`adjudication_items`；横切/导出（4）：`export_snapshots`、`diagram_layouts`、`expert_referrals`、`idempotency_records`；可选缓存（1）：`granularity_comparisons`（P4 可选，启用时才建，`D:948-952`）；另 `exports`/`audit_logs`/`users`/`tasks`/`annotation_versions`/`propositions`/`relations`/`adjudications` 8 个同名重建。
- 28 表清单与依赖顺序与 `_gen/_ddl_check.sql:32-207` 一致（`round7_R5_复核.md:4` 确认）；`round6_ddl_execution.md:18` 记录 8.4.9 顺序建表 28/28 成功，**未发现阻断性拓扑错误**（自引用 FK `fk_ups_supersedes`、`fk_get_parent` 建表合法；种子插入注意父行在前）。

### 3.3 附录 B / 6.9 不一致与需裁决点

- **G1（exports 互斥）**：`chk_exp_kind` 与 6.9 迁移描述冲突（见 §3.1 #10）；推荐旧导出落任务级形：`task_id` 保留、`task_document_id/snapshot_id=NULL`、`manifest_json={"snapshot_ids":[...],"legacy":true}`、`file_path` 用受控目录占位、缺 `created_by` 回退 admin。
- **G2（非 final 个人关系基线）**：`annotation_versions` RELATION 必须有 `unique_proposition_set_id`（`D:842`），且每文书至多一个 FORM 集（`uk_ups_formed`）；未裁定任务的多个标注者关系版本各基于不同个人命题集且无唯一集可挂。选项：为每个旧版本建 `status='SUPERSEDED'` 基线条目（不入 `formed_flag`）或把非 final `relations` 归档 `relations_legacy`。
- **G3（audit_logs.event_type）**：DDL 无默认值、无 UNKNOWN 枚举；需在迁移脚本维护显式 `action→event_type` 映射表并对未匹配行动给出处置（归档旧行 / 归类最近类）。
- **G4（legacy:true 落点）**：6.9 提“旧 final 内容迁 unique_*+export_snapshots（legacy:true）”，附录 B `export_snapshots` 无 `legacy` 列（`D:916-920`）→ 约定写入 `snapshot_json` 内 `{"legacy":true,...}` 或 `adjudications.legacy_decisions_json`。
- **G5（编号/回退值）**：`unique_proposition_sets.formed_by`、`unique_relation_sets.formed_by`、`export_snapshots.frozen_by`、`exports.created_by` 为 `NOT NULL`，旧数据缺失时统一回退旧 admin id；`based_on_version_ids JSON NOT NULL` 旧 final 场景填来源版本 id 数组或 `[]`，需约定。
- **G6（CHAR_LENGTH 口径）**：理由/空关系理由 CHECK 用 `CHAR_LENGTH(TRIM())` 计 Unicode 码点，JS `length` 计 UTF-16 码元；增补平面字符（生僻字/emoji）可能 1 字差导致 DB 与服务层不一致；仅影响理由长度，不影响字符索引。
- **G7（collation 与 legacy 命名）**：旧库 `utf8mb4_unicode_ci`（`schema.sql:20`），附录 B 仅写 `DEFAULT CHARSET=utf8mb4`（`D:774-952`），目标实例 8.4 默认 `utf8mb4_0900_ai_ci`，建议目标脚本显式 COLLATE 待裁决；设计固定 `labels_legacy`（`D:636`）并提及 `relations_legacy`、`teaching_practices` 更名 legacy（`D:638`），其余旧表备份命名（`*_legacy`）待约定。
- **G8（修订映射弱外键）**：`unique_proposition_revisions.from_proposition_id/to_proposition_id` 单列 FK 到 `unique_propositions(id)`，DB 不阻止跨集引用；可复用现有 `uk_up_id_set (id, unique_proposition_set_id)` 升复合 FK，属增强项待裁决，不自行改契约。
- **G9（逻辑指针无 FK）**：`task_documents.active_unique_prop_set_id/active_unique_rel_set_id`（`D:801`）、`diagram_layouts` 多态 owner、`granularity_comparisons` 均无 FK（设计有意，避免环/便于缓存），迁移与对账需用查询自检悬空指针。

## 4 分期计划与里程碑

| 阶段 | database/ 交付 | 验收 / 里程碑 |
|---|---|---|
| P1 数据模型与基础设施（`D:730`） | ① 目标 28 表 DDL（默认注释可选缓存段 27 表、启用后 28 表，与附录 B 逐表一致，显式 COLLATE）；② 种子：v1.2 指南版本、`guideline_element_types`（旧 10 标签 + IS/Non）、`guideline_relation_types`（S/A/J/M/I）、保留 admin 且 `can_export` 默认 0；③ 备份/回滚脚本；④ 旧 12 表 → 目标迁移脚本（按 §5 顺序，可重复执行）；⑤ 对账 SQL + 报告；⑥ 夹具 A/A′/B/C 与约束边界测试 | 迁移对账报告 0 差异；8.1 P1 标志“迁移对账报告通过；旧标注数据只读可显示；v1.2 种子可查询”；MySQL 8.4.9 建表通过（目标 8.0.16+） |
| P2 状态机与服务层（`D:731`） | DB 不增表；补 15 个 DocEvent / 9 态投影对账 SQL（`doc_state` 与 `tasks.status` 一致性检查）；基线夹具 A′/B 按 P2 接口可复跑；P2 起 `tasks.js`/`annotations.js`/`adjudications.js` 旧接口 410 由 backend 负责 | `tasks.status` 投影与 `doc_state` 一致查询 0 违例；旧 12 表只读归档仍在 |
| P3 硬校验/权限/快照/导出（`D:732`） | 不增表；补 TC-UC12-01～17 所需 C 类夹具（含 `expert_referrals #71` 各状态、`relations` PENDING 种子、`legacy` 任务样例）；只读/应用账号授权脚本：`audit_logs` 仅 SELECT/INSERT、`export_snapshots` 仅 SELECT/INSERT；`exports` 受控下载路径核对 | TC-UC12 系列 DB 断言逐条可复现；`audit_logs` 无 UPDATE/DELETE 权限验证；BR-82 修订正向写入（`round6_ddl_execution.md:60`） |
| P4 教学支持（`D:733`） | 新增 `teaching_*` 独立物理表 DDL（附录 B 未含，按附录 C-22（`D:984`）与 RID-F6-01～20 定义）+ 教学夹具；`granularity_comparisons` 可选启用；站内通知消息表不进主文 28 表（`D:170`：P4 增设） | 教学表与生产结果表零外键交叉；教学数据不进入生产表 |

## 5 迁移与对账方案

**总体策略**：建议新建目标库 `argument_annotator_v2`（或 `laas_v2`，名称待定），旧库 `argument_annotator` 只读保留一阶段（8.1 `D:730`“旧列只读保留一阶段再删除”）；失败回滚只需 `DROP DATABASE` 新库/恢复备份；切换通过 `server/.env` 的 `DB_NAME` 由 backend/主 Agent 执行，我不改 `server/`。

- **备份**：迁移前 `mysqldump --single-transaction --routines --triggers --default-character-set=utf8mb4 argument_annotator > database/backup/argument_annotator_<ts>.sql`；脚本发出前校验备份文件存在且非空；旧库 `argument_annotator` 保持只读不改动，`labels_legacy`/`teaching_practices_legacy` 在目标库按旧表原行复制生成（原行与数据保留）。
- **可重复执行**：① 保留主键对齐（可整行对应的 `users/tasks/propositions/relations/exports/audit_logs` 沿用旧 id；`documents.id=task_documents.id=tasks.id=旧 task id`，1:1:1 便于幂等与对账；按 stage 拆两行的 `annotation_versions` 与按 BL-4 拆两行的 `adjudications` 不得复用同一旧 id：首行沿用旧 id、另一行新分配，或两行均新分配并在对账映射表登记）；② 迁移脚本按“目标缺失才插入/以自然键 `LEFT JOIN ... IS NULL` 防重复 + 存在即校验不覆盖”，每段结束时行数不符即中断（MySQL 脚本经临时存储过程 `SIGNAL` 实现）；③ 允许整库重跑：清空目标库后重放 DDL+迁移得到相同行数与哈希；④ 每段独立可重入，脚本头注释标明依赖段、破坏性操作与回滚命令。
- **迁移顺序**：0 备份 + 预检（孤儿 FK、脏数据清单）→ 1 目标 DDL（默认 27 表，启用可选缓存段则 28 表）+ 种子（指南 v1.2、类型、admin）→ 2 `users` 数据迁入（目标表已含 `can_export`，同名旧列复制、旧 id 保留）→ 3 `documents/tasks/task_documents`（1:1:1）→ 4 `task_document_members`（合并 assignees/adjudicators，冲突行落报告）→ 5 个人命题版 + `propositions` → 6 旧 final → `unique_proposition_sets/unique_propositions/proposition_mappings/unique_relation_sets/unique_relations/unique_relation_endpoints/unique_proposition_revisions`（`based_on_version_ids`、`formed_by` 按 §3.3 G5）→ 7 `relations`（非 final，按 §3.3 G2 裁决）+ `relation_endpoints` + 无法解析行 `PENDING_RELABEL/LEGACY_MIGRATION` → 8 `adjudications`/`legacy_decisions_json` → 9 `export_snapshots` + `exports` 回填（按 G1）→ 10 `audit_logs` 迁入并映射（按 G3）→ 11 目标库建 `labels_legacy`、`teaching_practices_legacy`（复制旧表原行，旧库不改动）→ 12 对账报告。
- **对账查询（输出旧行数 / 新实体数 / 哈希 / 版本，`D:638`）**：
  - `旧 tasks 行数 = 新 tasks = 新 documents = 新 task_documents + 归档草稿数`（ADR-03 `D:246`；若 Q-DB-05 裁决草稿全迁则归档数为 0）；`tasks.status` 分布对照旧 `is_created/adjudicated/annotation_submitted` 与归档草稿清单。
  - `users` 行数一致；`labels` 10 行 = v1.2 `guideline_element_types` 中 `annotation_enabled=1` 行数 10（另有 IS/Non 2 行 `annotation_enabled=0`）；`guideline_relation_types` 5 行。
  - `task_assignees + task_adjudicators` 去重前后与 `task_document_members` 差异清单（冲突行单列）。
  - `propositions`：旧行数 = 新 `propositions` + 归档数；`unique_propositions` 行数 = 旧 final 命题去重数；抽样 `SHA2(CONCAT_WS('|',...) ,256)` 哈希。
  - 旧 final 计数 = `unique_proposition_sets(FORMED)` = `unique_relation_sets(FORMED)` = `export_snapshots`（`snapshot_json` 含 `legacy:true`，按 G4）；`relations` 状态分布 `ACTIVE/PENDING_RELABEL/PENDING_TIE/REJECTED` 之和 + `relations_legacy` 归档数 = 旧 `relations` 行数。
  - `adjudications` 来源数 = 新 legacy 行数 + 归档；`exports` 旧行数 = 新 `exports` 行数（按旧 id 对齐，任务级 `manifest_json.legacy=true`）；`audit_logs` 旧行数 = 新 `audit_logs` 行数 + `audit_logs_legacy` 归档数（按旧 id 核对）。
  - 悬空指针自检：`doc_state='ADJUDICATED'` 必有 `active_unique_rel_set_id` 与 `export_snapshots`；`FORM` 唯一集每文书 ≤1。
- **旧数据保留与只读**：旧库整库留一阶段；`labels_legacy`、`teaching_practices_legacy` 保留；旧 final 任务 `doc_state='ADJUDICATED'`（有导出则 `EXPORTED`），不可续裁/重开（Q-04，`05_需求冲突与默认口径.md:12`；`D:638`），`adjudication_items` 不伪造（`chk_item_reason` 要求非 AUTO_PASS 理由≥10 字）。

## 6 测试夹具与验证方案

- **夹具基线**（表 7-0，`D:659-664`）：固定 id：指南 `#1`（v1.2 PUBLISHED，5 关系类型 + 要素类型 GF/GM/SM/GM-M/IS/Non）、task `#88`、task_document `#42`、成员 `#11/#12 ANNOTATOR`、`#21 ADJUDICATOR`、创建者 `#8`、非成员 `#99`；基线 **A**（`PENDING_RELATION_ADJUDICATION`, v7, FORM `#3`+`#101..#105`, `#31/#32` SUBMITTED基线#3，3 关系/7 端点，含嵌套 `#302 A(p3,r1)`）；**A′**（`RELATION_ADJUDICATING`, v8，草稿 `#55 DRAFT v1`，单/多版本变体）；**B**（A′ + 草稿布局 `diagram_layouts(ADJUDICATION_DRAFT,#55)`）；**C**（按 TC 参数化脏数据：无 FORM 集、`PENDING_RELABEL/PENDING_TIE` 种子、空关系、J/M 并存、兼任成员行、`expert_referrals #71` 各状态、task `#87` 开关关、task `#89` 双文书 `#43/#44`）。以 `_gen/_ddl_fixture_test.py:19-59` 的 22 条正向 INSERT（已 8.4.9 PASS）为底稿整理为按基线拆分的 `database/fixtures/` 文件（其中指南/关系类型/要素类型 4 条并入种子复用，其余为夹具自有行）；去掉硬编码 `MYSQL` 路径/端口 3399（`_ddl_fixture_test.py:4-5`），改由环境变量传连接参数。夹具加载前提为 T1/T2 的 `schema_v2.sql` 已含种子：指南 `#1`、关系类型 S/A/J/M/I=1–5、要素类型 GF/GM/SM/GM-M/IS/Non=1–6 直接复用种子（不重复 INSERT；其余 6 个旧标签类型 id 接续 7–12），夹具仅插用户 `#8/#11/#12/#21/#99`、文书/任务/结果集等自有行。
- **约束边界测试**（沿用 N1–N13，预期错误码取自 `round6_ddl_execution.md:36-51`）：重复 ACTIVE `dedup_key`→1062；PENDING 行可暂存（rc=0）；改回 ACTIVE→1062；端点指个人命题→1452；双 FORM 命题集/关系集→1062；重复快照→1062；第二名裁定者→1062；理由去空白<10 字→3819；AUTO_PASS 带/不带理由→3819/0；M 与 J 并存允许→0；空关系理由<10 字→3819；跨基线端点→1452；非法 `doc_state`→1265；REJECTED 清零→0；BR-82 修订新集写入→0（`round6_ddl_execution.md:60`）。
- **建议补充的边界用例（新增，P1 落地）**：① `chk_documents_reason`（`reason_end>text_length_utf16` 或 `end<=start`→3819）；② `chk_av_stage_status`/`chk_av_relation_ups`（PROPOSITION 带 ups / RELATION 无 ups→3819）；③ `uk_av_version` 重复版本→1062；④ `chk_prop_range`/`chk_up_range` `end<=start`→3819；⑤ `chk_re_kind`（双引用或零引用）与 `chk_re_noself`→3819；⑥ `chk_pm_status`（MAPPED 无 unique_proposition_id 或 PENDING_REMAP 带 id）→3819；⑦ `chk_upr_action`（REMOVED 带 to / KEPT 无 to）与 `chk_upr_set`（from=to）→3819；⑧ `chk_adj_submitted`（SUBMITTED 缺唯一集）→3819；⑨ `chk_er_resolved`（RESOLVED 无 conclusion/resolved_at）→3819；⑩ `chk_exp_kind`（三种列组合非法）→3819；⑪ `chk_grt_code`/`chk_rel_type_code` 非法类型→1265/3819；⑫ `uk_tdm_td_user` 同人双角色→1062；⑬ 悬空 `active_unique_prop_set_id` 由对账 SQL 报错（无 FK，应用层/检查脚本兜底，G9；非 DB 约束用例，归 T9 对账脚本，不计入新增 12 项约束用例）。
- **本机环境实测（只读检查，未连接数据库）**：`mysql` 不在 PATH；客户端位于 `C:/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe`，`--version` 输出 **Ver 8.4.9 for Win64**；`netstat` 显示 `0.0.0.0:3306` 与 `[::]:3306` LISTENING（PID 7076）；`3399` 无监听（round6 临时实例已不在）。**未验证** root 密码/实例版本/是否可建库，需实测 `"/c/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe" -h 127.0.0.1 -P 3306 -u root -p -e "SELECT VERSION()"`。
- **可运行命令（P1 阶段实测时使用，独立测试库、不碰旧库 `argument_annotator`）**：
  - 建目标库与表：`"/c/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe" -h 127.0.0.1 -P 3306 -u root -p --default-character-set=utf8mb4 < database/schema_v2.sql`
  - 迁移：`... --default-character-set=utf8mb4 < database/migrations/run_all.sql`；对账：`... -e "SOURCE database/migrations/verify_migration.sql"`
  - 夹具与边界：`... < database/fixtures/<基线>.sql`；`python database/fixtures/run_constraint_tests.py`（断言错误码 1062/1452/3819/1265）
  - 要求 `sql_mode` 含 `STRICT_TRANS_TABLES`（继承 `round6_ddl_execution.md:11`）。

## 7 验收标准、风险与待确认问题、不做事项

**验收标准（P1 完成时逐项核对）**
- [ ] 28 表（默认注释可选缓存段时 27 表，启用后 28 表）在 MySQL 8.4.9 实跑创建成功（目标 8.0.16+），表名/列名/键名/约束名与附录 B（`D:774-952`）逐项一致，无 `FOREIGN_KEY_CHECKS=0` 绕过；目标脚本显式 COLLATE 按裁决结果。
- [ ] 种子：v1.2 `guideline_versions(PUBLISHED)` `#1`、`guideline_element_types`（10 旧标签 + IS/Non 共 12，固定 id 与夹具一致：GF/GM/SM/GM-M/IS/Non=1–6、其余 7–12）、`guideline_relation_types`（5，S/A/J/M/I=1–5）、admin 用户保留；`labels_legacy`/`teaching_practices_legacy` 在目标库存在且旧行数保留。
- [ ] 迁移对账报告全项 0 差异（§5 查询）；迁移脚本二次执行不新增行、不报错；有备份文件与回滚演练记录。
- [ ] 夹具 A/A′/B/C 在含种子测试库上可独立加载；N1–N13 + 新增 12 项边界用例全部 PASS（预期错误码逐条匹配）；BR-82 修订正向写入 PASS。
- [ ] 不修改 `server/`、`frontend/`、`docs/` 正文（本 spec 与 plan 除外）；提交统一由主 Agent 执行（`db-migration: <摘要>`），本角色不自行 amend/rebase/push。

**风险**
1. 草稿任务 `source_text=''` 多条 → `uk_documents_hash` 冲突（`schema.sql:55-56` 旧可空串；`D:784` 新 `NOT NULL UNIQUE`）。
2. 非 final 个人关系无基线唯一命题集（G2），若处理不当会阻塞 `annotation_versions`/`relations` 迁移或伪造 FORM 集。
3. 旧 `exports` 与新 `chk_exp_kind`、`file_path/created_by/guideline_version_id NOT NULL` 冲突（G1），且旧导出静态路径已下线。
4. 旧 `audit_logs.event_type` 无映射（G3），若简单归并会丢失 9 类事件追溯。
5. 旧 `propositions.start/end` 可空/越界、旧端点 JSON 解析失败（<2/环/未知引用）导致行无法入库；`PENDING_RELABEL` 需 `status_reason='LEGACY_MIGRATION'`。
6. 理由长度 `CHAR_LENGTH`（码点）与 UTF-16 码元差异（G6）；换行/制表空白 `TRIM` 仅去空格，与服务层 `trim` 口径需对齐。
7. 本机 MySQL 凭据/实例未验证；误连旧库 `argument_annotator` 会破坏基线数据 → 迁移/测试一律指向独立库。

**待用户/主 Agent 确认（建议默认值见括注）**
- Q-DB-01 目标库策略与文件名：新建 `argument_annotator_v2` + `database/schema_v2.sql`（推荐），还是原地重建 `argument_annotator`（不改旧 `schema.sql`/`reset.sql`）？
- Q-DB-02 旧 `exports` 迁移形态：任务级 `manifest_json`（推荐，符合 `chk_exp_kind` 与 6.8.3）还是单文书 `snapshot_id`（需 6.9 改写去掉 `manifest_json`）？缺 `file_path`/`created_by` 的回退值？
- Q-DB-03 旧 `adjudications`（无 `status` 列）落 1 行 `stage='RELATION'`（同时带 `unique_proposition_set_id`+`unique_relation_set_id`）还是拆 2 行 `PROPOSITION`/`RELATION`（均 `SUBMITTED`、`legacy_decisions_json` 共享）？旧行 `final_annotation_version_id` 为空或无法解析（无法满足 `chk_adj_submitted`）时按 `status='SUPERSEDED'` 归档还是整条归档 `adjudications_legacy`？
- Q-DB-04 非 final 个人关系版本：合成 `SUPERSEDED` 基线唯一命题集（推荐，保数据可查）还是归档 `relations_legacy`？
- Q-DB-05 草稿任务（`is_created=0` 或 `source_text=''`）是否进入 `documents` 数据池？空文本 `source_hash` 如何避免冲突（排除草稿 / 加盐哈希 / 单独归档）？
- Q-DB-06 `audit_logs` 旧行 `action→event_type` 映射表与未匹配行动处置（归档 vs 归类）；admin 是否默认 `can_export=1`。
- Q-DB-07 是否接受 `*_legacy` 备份表命名（设计仅固定 `labels_legacy`，另提及 `relations_legacy` 与 `teaching_practices` legacy）、目标脚本显式 `COLLATE=utf8mb4_unicode_ci`、以及 `unique_proposition_revisions` 复合外键增强（G8）。

**不做事项**
- 本轮不写任何 DDL/迁移/夹具代码，不执行 mysql 与 git；不改 `server/`、`frontend/`、`docs/` 正文。
- 不执行生产库或未备份的破坏性操作；不伪造旧裁定理由/`adjudication_items`；不修改附录 B 契约或自行裁决 G1–G9。
- 不实现旧接口 410/服务层校验/状态机（backend 职责）；P4 `teaching_*` 具体 DDL 留待 P4；不以服务层校验替代 DB 约束。
