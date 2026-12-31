# P4 交付与验证报告：教学物理表 `teaching_*` DDL + 可选缓存核对 + 授权更新（T13）

> 角色：db-migration；范围：`database/teaching_schema.sql`（新增）、`database/schema_v2_optional_cache.sql`（核对复用，未改动）、
> `database/grants/app_account_grants.sql`（新增 P4 教学表授权与可选收紧块）。
> 依据：`docs/specs/db-migration.md` §4（P4 行）/§9、`docs/plans/db-migration.md` T13、设计 D:733 / D:638 / 附录 C-22（D:984）、
> SRS F6（RID-F6-01～20）、用例 UC-16～18（BR-69～80）、D-07/D-11/D-12/D-14。
> 环境：MySQL 服务端 **26.7.0**（127.0.0.1:3306）、客户端 `mysql Ver 8.4.9 for Win64`（`--default-character-set=utf8mb4`）、
> `sql_mode=ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION`。
> 隔离：结构/约束验证在独立 shard 库 **`argument_annotator_v2_dbwork_test`**（凭据取自被忽略的 `database/.env` 的 `laas_dev`）；
> 本地目标库 `argument_annotator_v2` 做 additive 建表 + 授权验证；**全程未连接/未触碰主测试库 `argument_annotator_v2_test`**。
> 结论：`teaching_schema.sql` 独立加载 rc=0、重复加载幂等 rc=0、与生产表零 FK 交叉；可选缓存启用后附录 B 28 表；
> 授权脚本 3 次执行 rc=0（幂等）、`laas_app` 对 15 张 `teaching_*` 表 CRUD 全通、P3 三张只增表越权仍 1142、旧库仍 1142。

## 1 交付物

| 文件 | 变更 | 说明 |
|---|---|---|
| `database/teaching_schema.sql` | **新增** | 15 张 `teaching_*` 物理表 DDL（附录 B 28 表之外）；`CREATE TABLE IF NOT EXISTS` 幂等；无视图/触发器/存储过程/种子；表间仅教学内部 FK，与生产表零 FK |
| `database/fixtures/teaching_demo.sql` | **新增（2026-12-31 追加）** | P4 教学演示/测试最小底座：`teaching_classes` #1/#2、`teaching_class_members` #1–#8（跨班隔离布局）、`teaching_knowledge_points` #1–#5；纯数据 `INSERT IGNORE` 可重复加载；详 §6 |
| `database/schema_v2_optional_cache.sql` | 复用（**未改**） | 与 `schema_v2.sql` 末段注释块逐字一致；先 `schema_v2.sql` 后执行 → 附录 B 表 27 → 28（实测通过） |
| `database/grants/app_account_grants.sql` | 更新 | 新增 §4：15 张 `teaching_*` 表逐表 `SELECT,INSERT,UPDATE,DELETE`（两 host）；可选块顺延为 §5 并新增 §5.2 教学表可选收紧；占位口令、P3 三张只增表权限、`*_legacy` 零权限均不变 |
| `database/README.md` | 更新 | §1 文件清单、§3.10 命令、§11.1 权限表/交叉引用、新增 §12 P4 教学表与加载顺序/计数/核对 SQL；**2026-12-31 追加**：§1 文件行、§3.11 命令、§5 固定 id 行、新增 §13 教学演示夹具 |
| `docs/specs/db-migration.md`、`docs/plans/db-migration.md` | 更新 | P4/T13 交付记录、假设清单、实测数字与未验证项；**2026-12-31 追加**：§9.5 教学演示夹具记录与 plan r7 |

## 2 `teaching_schema.sql`：表清单与约束清单

### 2.1 表清单（15 张，按建表拓扑序）

| # | 表 | 依据 / 用途 | 关键约束 |
|---|---|---|---|
| 1 | `teaching_classes` | 外部教学平台班级只读缓存（RID-F6-02/D-14：不建班/加人/分组） | `uk_tcls_external(external_class_id)` |
| 2 | `teaching_class_members` | 外部平台班级成员只读缓存；`class_id` 归属校验依据（RID-F6-09/D-12） | `uk_tcm_class_user(class_id,user_id)`；`fk_tcm_class` |
| 3 | `teaching_knowledge_points` | 知识点（RID-F6-03/10/14/15、BR-80） | `uk_tkp_code(kp_code)` |
| 4 | `teaching_exercises` | 练习容器（后端 API `practice`；RID-F6-03/05/16/20）；`status` 5 态草稿/已发布/已下架/已截止/已归档、`answer_policy` 3 值、`standard_source` 2 值、`class_id`、`guideline_version_id`（逻辑引用无 FK） | `uk_tex_id_class`；`chk_tex_attempt_limit`/`chk_tex_pass_score`/`chk_tex_published` |
| 5 | `teaching_exercise_items` | 题目 + 临时副本 + 发布固化字符区间（RID-F6-06/08、BR-72/75）；`copy_text`、`text_length_utf16`、`range_start/range_end` UTF-16 `[start,end)`、`difficulty`/`score`/`suggested_seconds` | `uk_tei_seq(exercise_id,seq_no)`、`uk_tei_id_exercise`；`chk_tei_range`/`chk_tei_score`/`chk_tei_suggested` |
| 6 | `teaching_item_knowledge_points` | 题目×知识点权重 M:N（RID-F6-03 知识点权重） | `uk_tikp_item_kp`；`chk_tikp_weight` |
| 7 | `teaching_publications` | 发布快照（班级隔离 + 发布锁定 + 重复发布幂等 RID-F6-05/06/07）；`snapshot_json`/`snapshot_hash`（SHA-256） | `uk_tpub_exercise_class(exercise_id,class_id)`（重复发布幂等）、`uk_tpub_id_class`、`uk_tpub_id_class_ex` |
| 8 | `teaching_result_sets` | 结果集统一容器（`STANDARD_ANSWER`/`STUDENT_ANSWER`）；`publication_id`（学生作答必填，支撑班级隔离）、`student_id`、`attempt_no`、`version_no`、`status` 4 态、`source` 3 值、`reused_from_task_document_id`（复用生产结果逻辑引用，无 FK）、`effective_flag` 生成列（每题唯一生效标准答案）、`confirmed_by/at` | `uk_trs_item_effective`（生成列唯一兜底）、`uk_trs_student_attempt`、`uk_trs_id_class_ex`、`uk_trs_id_item`；4 个 FK；`chk_trs_kind_owner`/`chk_trs_source`/`chk_trs_reused`/`chk_trs_locked`/`chk_trs_confirmed` |
| 9 | `teaching_propositions` | 教学命题（同构生产 `propositions`；`primary/secondary_type_id` 逻辑引用要素类型，无 FK） | `uk_tp_code`、`uk_tp_id_set(id,result_set_id)`；`chk_tp_range(end_index>start_index)` |
| 10 | `teaching_relations` | 教学关系（同构生产 `relations`；`type_code` 限 `S/A/M/J/I`；`active_dedup_key` 生成列仅 ACTIVE 唯一） | `uk_trel_code`、`uk_trel_active_dedup`、`uk_trel_id_set`；`chk_trel_type_code` |
| 11 | `teaching_relation_endpoints` | 教学关系端点（端点域限本结果集，复合 FK；嵌套/角色/自引用守卫同生产口径 BR-74） | `uk_tre_ordinal`/`uk_tre_prop`/`uk_tre_child`；`fk_tre_relation`(CASCADE)/`fk_tre_prop`(复合，RESTRICT)/`fk_tre_child`(复合，RESTRICT)；`chk_tre_kind`/`chk_tre_role`/`chk_tre_noself` |
| 12 | `teaching_layouts` | 教学图示布局 1:1 结果集（canvas/zoom 25%–400%） | `uk_tlay_set(result_set_id)`；`chk_tlay_zoom` |
| 13 | `teaching_comparisons` | 机器比对结果（机器只提示差异不判对错；`machine_stats_json`/`granularity_hint_json`（`blocking:false`）；教师复评字段双轨；`review_status`） | `uk_tcmp_student`；3 个复合 FK（学生/标准结果集与练习同班同练习）；`chk_tcmp_distinct`/`chk_tcmp_score`/`chk_tcmp_reviewed` |
| 14 | `teaching_diff_items` | 差异项 + 知识点定位（`diff_type` 7 值；无对错/分数字段） | `fk_tdi_comparison`(CASCADE)、`fk_tdi_kp`(SET NULL)；`chk_tdi_objects`（MISSING/EXTRA 对象列非空性） |
| 15 | `teaching_reviews` | 教师复评留痕（append-only；`adjustments_json` 存教师调整，不改写机器差异项；以最新复评为准） | `fk_trev_comparison`(CASCADE)；`chk_trev_score`/`chk_trev_actor` |

结构统计（shard 实测 `information_schema`）：**15 张表**（`PRIMARY KEY` 15、`UNIQUE` 24、`FOREIGN KEY` **22**（全部为教学表间）、`CHECK` 24），
全部 `InnoDB` / `utf8mb4` / `utf8mb4_unicode_ci`；视图/触发器/存储过程/事件 0；无 `SET FOREIGN_KEY_CHECKS=0`、无 DROP/TRUNCATE。

### 2.2 隔离口径（RID-F6-01/09、D-12）

- **教学 ↔ 生产零外键交叉**：`teaching_*` 对 `users`、`documents`、`guideline_versions`、`guideline_element_types`、
  `guideline_relation_types`、`task_documents`、`annotation_versions`、`unique_*`、`exports`、`audit_logs` 等附录 B 表
  与 `*_legacy` 归档表**均无 FK**；需要引用生产对象时只落“逻辑引用”列（README 与列 COMMENT 标注）：
  `teaching_exercises.guideline_version_id`、`teaching_class_members.user_id`、`teaching_exercises.created_by/published_by`、
  `teaching_publications.published_by`、`teaching_result_sets.student_id/confirmed_by/reused_from_task_document_id`、
  `teaching_exercise_items.source_document_id`、`teaching_propositions.primary_type_id/secondary_type_id`、
  `teaching_relations.relation_type_id`、`teaching_layouts.updated_by`、`teaching_comparisons.reviewed_by`、
  `teaching_reviews.reviewer_id`、`teaching_knowledge_points.element_type_code`。
- 核对 SQL（两方向均应 0）见 `teaching_schema.sql` 末段注释与 README §12。
- 教学数据默认不回流生产表（RID-F6-17/BR-76）：本脚本不建任何反向指针/触发器，服务层本期不提供采纳入口（TBD）。

### 2.3 设计未冻结处的假设（按 RID 最小集，待 lead/backend/qa 评审）

1. **表名**：沿用设计 `round3_R2_领域建模者.md:351` 的教学子域命名（`teaching_exercises`、`teaching_exercise_items`、
   `teaching_publications`、`teaching_result_sets`、`teaching_propositions`、`teaching_relations`、`teaching_relation_endpoints`、
   `teaching_comparisons`、`teaching_diff_items`、`teaching_layouts`）+ 最小补充 `teaching_classes`、`teaching_class_members`、
   `teaching_knowledge_points`、`teaching_item_knowledge_points`、`teaching_reviews`；后端 API 的 `practice` 对应 `teaching_exercises`。
   设计 D:733 与 spec 仅要求“`teaching_*` 独立物理表”，未给逐表 DDL；`round1_R2` 的 `exercises/exercise_items/...` 无 `teaching_`
   前缀故未采用（spec 要求 `teaching_*`）。
2. **标准答案与学生作答同表**：`teaching_result_sets.result_kind` 区分（SRS 附录 B.2/B.1“结果类型：标准答案/学生作答；结构相同用途不同”）；
   生效标准答案唯一性用生成列 `effective_flag` + `uk_trs_item_effective` 兜底（与生产 `formed_flag` 手法一致）。
3. **机器不产出分数/对错**：`teaching_comparisons.teacher_score/teacher_grade/teacher_comment`（教师录入）与
   `teaching_reviews`（留痕）才有分数/等级；`teacher_score` 按 `0–100` 校验（`pass_score` 同）；机器侧仅 `diff_count`/`machine_stats_json`。
4. **`diff_type` 7 值**：按 SRS B.1/BR-77 差异面取 `MISSING`（标准有、学生缺）/`EXTRA`（学生多标）/`PROPOSITION_BOUNDARY`/
   `PROPOSITION_LABEL`/`RELATION_TYPE`/`RELATION_DIRECTION`/`RELATION_NESTING`；`MISSING`/`EXTRA` 的单侧对象列由 `chk_tdi_objects` 强约束。
   （设计草稿 `round1_R2:234` 提到“枚举 7 类”但全文未落具体枚举值，本表为最小假设。）
5. **班级归属**：`teaching_exercises.class_id` 归属单一班级（与 `docs/specs/backend-modules.md` §2.2(g) `POST /teaching/practices` 收 `classId`、
   `GET /teaching/practices` 按 `classId` 过滤一致）；`teaching_publications(exercise_id, class_id)` 唯一支撑“重复发布幂等”，
   `publication_id` 进入 `teaching_result_sets` 支撑班级隔离（SRS B.2“发布ID（FK）支撑班级隔离”）。
6. **知识点**：`teaching_knowledge_points.element_type_code` 仅存对应代码（逻辑引用，无 FK）；题目×知识点权重落 `teaching_item_knowledge_points.weight`。
7. **站内通知消息表（D:170 “P4 增设消息表，不进主文 DDL”）**：属 kernel/notify（服务任务/裁定/专家回填/教学多域），
   **不在 `teaching_schema.sql`**，待 kernel/notify 设计冻结后另出 DDL；不影响本轮教学表与 28 表口径。
8. **`teaching_classes`/`teaching_class_members`/`teaching_reviews`**：DB 权限按常规表 CRUD（服务层按 D-14 只读缓存、BR-79 只增留痕）；
   若 lead/backend 要求 DB 级收紧，启用授权脚本 §5.2 可选块。
9. **`teaching_reviews`**：复评留痕 append-only，比较表 `teaching_comparisons` 保存当前生效复评字段（最新一条 `teaching_reviews` 为准），
   机器差异项 `teaching_diff_items` 不被复评改写（教师调整存 `teaching_reviews.adjustments_json`）。

## 3 实跑记录（本机 MySQL 26.7.0 / 客户端 8.4.9）

### 3.1 shard 库 `argument_annotator_v2_dbwork_test`（`laas_dev`，未触碰 `argument_annotator_v2_test`）

| 步骤 | 命令/查询 | 结果 |
|---|---|---|
| 重建空库 | `DROP DATABASE` + `CREATE DATABASE … utf8mb4_unicode_ci` | rc=0，0 表 |
| 顺序加载 1 | `sed 's/argument_annotator_v2/argument_annotator_v2_dbwork_test/g' database/schema_v2.sql \| mysql …` | rc=0，**27 表**（附录 B 默认） |
| 顺序加载 2 | 同法替换库名后 `mysql … < database/teaching_schema.sql` | rc=0，**42 表**（27 + 15） |
| 重复加载（幂等） | 再次执行 `teaching_shard.sql` | **rc=0**，表数仍 42、结构/数据不变 |
| 教学表结构 | `information_schema` 统计 | 15 表：PK 15 / UNIQUE 24 / FK **22**（表间）/ CHECK 24；全部 InnoDB + `utf8mb4_unicode_ci`；视图/触发器/routines **0/0/0** |
| 零跨表外键 | `key_column_usage` 两方向（`teaching_%` ↔ 非 `teaching_%`） | **0 行** |
| 启用可选缓存 | `mysql … argument_annotator_v2_dbwork_test < database/schema_v2_optional_cache.sql` | rc=0，总表 **43** = 附录 B **28**（含 `granularity_comparisons`）+ 教学 15；零跨表 FK 仍 0 |
| 反向/独立加载（新库） | 空库 → `teaching_shard.sql` → `schema_v2_shard.sql` | rc=0 → **15 表** → rc=0 → **42 表**；`guideline_versions` 种子 1 行；零跨表 FK 0（证明 `teaching_schema.sql` 可独立于 `schema_v2.sql` 加载，且与生产 DDL 互不依赖） |
| 收尾状态 | 重建为 `schema_v2.sql` + `teaching_schema.sql` | 42 表（27 附录 B + 15 教学）、种子在位、0 业务行、未启用可选缓存、无 `*_legacy` |

**正向探针**（事务内构造 1 个班级/成员/知识点/练习/题目/发布/学生作答/标准答案/命题/关系/端点/布局/比对/差异/复评，`ROLLBACK`）：
rc=0，事务内计数 `result_sets=2, propositions=3, relations=2, endpoints=3, layouts=1, comparisons=1, diff_items=1, reviews=1, publications=1, item_kp=1`；
回滚后 15 张教学表合计残留 **0 行**。

**约束边界探针（24 例，均 `ROLLBACK`，仅本次运行，未落夹具）**：

| # | 探针 | 预期/实测 errno |
|---|---|---|
| 1 | 同题第二条 `LOCKED` 标准答案（`uk_trs_item_effective`） | 1062 ✓ |
| 2 | 学生作答缺 `publication_id`（`chk_trs_kind_owner`） | 3819 ✓ |
| 3 | `STANDARD_ANSWER` 且 `source='STUDENT'`（`chk_trs_source`） | 3819 ✓ |
| 4 | `STANDARD_ANSWER` `LOCKED` 未确认（`chk_trs_confirmed`） | 3819 ✓ |
| 5 | `REUSED_RESULT` 无来源文书（`chk_trs_reused`） | 3819 ✓ |
| 6 | 命题 `end<=start`（`chk_tp_range`） | 3819 ✓ |
| 7 | 关系 `type_code='X'`（`chk_trel_type_code`，CHAR(1)+CHECK） | **3819**（与生产 `chk_rel_type_code` 同口径） |
| 8 | 端点指另一结果集命题（复合 FK `fk_tre_prop`） | 1452 ✓ |
| 9 | 端点嵌套自引用（`chk_tre_noself`） | 3819 ✓ |
| 10 | 端点 `PROPOSITION` 但两对象列均空（`chk_tre_kind`） | 3819 ✓ |
| 11 | 差异项 `MISSING` 带学生对象（`chk_tdi_objects`） | 3819 ✓ |
| 12 | 差异项知识点不存在（`fk_tdi_kp`） | 1452 ✓ |
| 13 | 比对学生集=标准集（`chk_tcmp_distinct`） | 3819 ✓ |
| 14 | 比对 `REVIEWED` 无复评人（`chk_tcmp_reviewed`） | 3819 ✓ |
| 15 | 练习 `attempt_limit=0`（`chk_tex_attempt_limit`） | 3819 ✓ |
| 16 | 练习 `PUBLISHED` 缺截止/发布人（`chk_tex_published`） | 3819 ✓ |
| 17 | 题目区间越界 `range_end > text_length_utf16`（`chk_tei_range`） | 3819 ✓ |
| 18 | 同班同用户重复成员（`uk_tcm_class_user`） | 1062 ✓ |
| 19 | 外部班级 ID 重复（`uk_tcls_external`） | 1062 ✓ |
| 20 | 同题同学生同尝试序号（`uk_trs_student_attempt`） | 1062 ✓ |
| 21 | 复评行空内容（`chk_trev_actor`） | 3819 ✓ |
| 22 | 布局缩放 `zoom=9.00`（`chk_tlay_zoom`） | 3819 ✓ |
| 23 | 删除仍被练习引用的班级（`fk_tex_class` RESTRICT） | 1451 ✓ |
| 24 | 练习引用不存在班级（`fk_tex_class`） | 1452 ✓ |

### 3.2 本地目标库 `argument_annotator_v2`（additive 应用 + root 执行授权脚本）

| 步骤 | 结果 |
|---|---|
| 应用前 | 32 表 = 附录 B 27 + `*_legacy` 5；数据 `users=7, tasks=4, documents=4, audit_logs=3, teaching_practices_legacy=2` |
| 应用 `teaching_schema.sql`（`laas_dev`） | **rc=0**；32 → **47 表** = 附录 B **27** + `*_legacy` **5** + 教学 **15**（统计教学表须排除 `%_legacy`：`teaching_practices_legacy` 也以 `teaching_` 开头）；零跨表 FK **0** |
| 再次应用（幂等） | rc=0，表数仍 47 |
| 数据保留 | `users=7, tasks=4, documents=4, audit_logs=3, teaching_practices_legacy=2` 不变；15 张教学表 0 行（未写入任何教学数据） |
| 未启用可选缓存 | 目标库未建 `granularity_comparisons`（仍 27 张附录 B 表）；核查见 §4 |

**授权脚本（P4 更新版）实跑**：以本地 `root@localhost` 执行（口令仅本地验证，不写入仓库/报告/脚本；仓库脚本保持 `__APP_DB_PASSWORD__` 6 处占位）；
临时副本仅在仓库外替换占位后执行：

| 验收点 | 实测 |
|---|---|
| 连续 3 次执行 | **rc=0 ×3**（幂等，`REVOKE ALL … FROM` 不报错） |
| 静态核对 | 脚本生效行（去注释）与 `schema_v2.sql`(27) + `teaching_schema.sql`(15) 表集合**完全一致**（42 表 = 24+3+15）；每 host 42 条 GRANT（39×CRUD + 3×`SELECT,INSERT`）；无 schema 级/全局/DDL/GRANT 授权；占位符保留 6 处 |
| 权限清单（`information_schema`） | 每账号 `TABLE_PRIVILEGES` **162 行 / 42 表**（24×4 + 3×2 + 15×4；`SUM(UPDATE\|DELETE)=78`）、`SCHEMA_PRIVILEGES` **0**、`USER_PRIVILEGES` 仅 `USAGE`、非 `argument_annotator_v2` 授权 **0** |
| `SHOW GRANTS` | 每 host 43 行 = 1 `USAGE ON *.*` + 42 表级授权；`ALL PRIVILEGES/SUPER/GRANT OPTION/CREATE/ALTER/DROP/FILE` 行数 **0** |
| `teaching_*` 15 张表 | `laas_app` `SELECT` **15/15** rc=0、`UPDATE`（`WHERE 1=0`）**15/15** rc=0、`DELETE`（`WHERE 1=0`）**15/15** rc=0、事务内 `INSERT`（`teaching_classes`/`teaching_knowledge_points`）rc=0 且 `ROLLBACK` 后残留 0 |
| P3 三张只增表（未变） | `audit_logs`/`export_snapshots`/`exports` 的 UPDATE/DELETE **6 条全部 1142** |
| 旧库/归档表/DDL | `argument_annotator.users` → **1142**、`USE argument_annotator` → **1044**；`teaching_practices_legacy` SELECT → **1142**（`*_legacy` 保持零权限）；`CREATE TABLE`/`GRANT` → 1142；`CREATE DATABASE` → 1044 |
| 常规表回归 | 24 张附录 B 常规表 SELECT/UPDATE/DELETE 通过（`unique_proposition_revisions` 无 `id` 列，探针以 `WHEN 1=0` SQL 报 1054 属探针写法，SELECT/DELETE rc=0，非权限问题） |
| 其他账号不受影响 | 执行前后 19 个非 `laas_app` 账号 `SHOW GRANTS` 快照 **diff 为空** |
| 未触碰主测试库 | 全部命令未引用 `argument_annotator_v2_test`；`USER_PRIVILEGES`/`TABLE_PRIVILEGES` 亦显示 `laas_app` 对测试库 0 授权 |

## 4 可选缓存表 `granularity_comparisons`（第 28 表）口径

- `database/schema_v2_optional_cache.sql` **未改动**：仅 1 条 `CREATE TABLE granularity_comparisons`（不带 `IF NOT EXISTS`，与 `schema_v2.sql`
  末段注释块逐字一致，spec §1 要求）。因此**重复执行该文件会报 1050**（表已存在），属预期：启用开关一次性执行。
- 附录 B 表计数口径：`schema_v2.sql` = **27**；追加 optional cache = **28**（shard 实测 27 → 28，`granularity_comparisons` 存在）。
- 与教学表关系：`granularity_comparisons` 属附录 B 可选缓存（生产 `task_document_id` 维度，与教学表**无 FK**、无数据交叉）；
  `teaching_schema.sql` 与之互不依赖（先/后/独立加载均 rc=0）。教学侧的 10% 差异度提示仅落 `teaching_comparisons.granularity_hint_json`（`blocking:false`），不写该缓存表。
- 含教学表的库内总表数：仅 `schema_v2` + `teaching_schema` = **42**；再启用可选缓存 = **43**；已迁移目标库（另 5 张 `*_legacy`）= **47**（+启用缓存 = **48**）。
- 授权：`granularity_comparisons` 保持在授权脚本 **§5.1 注释块**（表存在时才可 GRANT，否则 1146）；本地目标库未建该表，故未执行 §5.1。
- `teaching_*` 表与可选缓存/28 表断言的关系：`teaching_*` **不计入**附录 B 的 27/28（qa `tests/db/ddl.test.js` 仅加载 `schema_v2.sql`
  [+ optional cache]，不含 `teaching_schema.sql`，故 27/28 断言不变）；若后续测试库同时加载 `teaching_schema.sql`，计数须排除 `teaching_%`（含排除 `%_legacy`）。

## 5 未验证项与后续

1. 未在 MySQL **8.4.9 服务端**复跑（本次服务端 26.7.0；DDL 仅用 8.0.16+ 特性：CHECK、STORED 生成列、复合外键、`IF NOT EXISTS`）。
2. 教学夹具：**2026-12-31 已追加交付** `database/fixtures/teaching_demo.sql`（§6）——仅最小底座（班级/成员/知识点）；
   练习及下游数据不预置，由 qa/演示经 HTTP API 创建。**教学端到端（HTTP/UI）仍不在本角色范围**（backend/qa）。
3. `teaching_schema.sql` 的字段/枚举（尤其 `diff_type` 7 值、`item_type`、`status` 5 态、`source` 3 值）为**未冻结口径的最小假设**，
   backend P4 冻结 DTO/bizCode 后如需调整，由 lead 裁决后改本脚本（附录 B 契约不受影响）。
4. 站内通知消息表（D:170）不在本脚本，属 kernel/notify P4 范围。
5. 目标库未启用 `granularity_comparisons`（不影响 P4 教学表）；启用时需一并执行授权脚本 §5.1（或按 lead 决定把第 28 表授权纳入主段）。

## 6 教学演示/测试夹具 `fixtures/teaching_demo.sql`（2026-12-31 追加）

> 背景：backend P4 教学模块（14 端点，§2.2(g)）已落盘，但缺教学演示/qa 夹具，qa 教学 E2E 与演示无法起跑；
> 本角色追加纯数据夹具（不改 `teaching_schema.sql` 已交付表结构，不改授权脚本）。
> 环境：MySQL 服务端 26.7.0 / 客户端 8.4.9；隔离：独立分片库 **`argument_annotator_v2_dbwork_test`**；
> **全程未连接/未触碰主测试库 `argument_annotator_v2_test`**（该库仍为 27 表 bootstrap 态）。

### 6.1 交付与加载顺序

| 文件 | 变更 | 说明 |
|---|---|---|
| `database/fixtures/teaching_demo.sql` | 新增 | 纯数据（3 条 `INSERT IGNORE INTO`）：班级 2 / 成员 8 / 知识点 5；无 DDL、无种子、无 `USE`、无 `CREATE DATABASE`、无 UPDATE/DELETE、无 `SET FOREIGN_KEY_CHECKS=0`；不写生产表、不写 `teaching_exercises` 及下游 |
| `database/README.md` | 更新 | §1 文件行、§3.11 命令、§5 固定 id 行、新增 §13（加载顺序/固定 id/断言/重复加载语义/清理/约束探针） |
| `docs/specs/db-migration.md`、`docs/plans/db-migration.md` | 更新 | spec §9.5 与 plan r7（交付、实跑结论、供 qa 的加载方式） |

**加载顺序**（测试/分片库；`schema_v2.sql` 与 `teaching_schema.sql` 需把库名 token 替换为目标库名）：

1. `schema_v2.sql`（27 表 + 种子：admin `#1`、指南 v1.2 `#1`、要素类型 1–12、关系类型 1–5）
2. `teaching_schema.sql`（+15 张 `teaching_*` → 42 表）
3. `fixtures/00_seed_base.sql`（夹具用户 `#8/#11/#12/#21/#31/#99`，口令明文 `test123456`，仅测试用）
4. `fixtures/teaching_demo.sql`

顺序理由：`teaching_class_members.user_id` 是逻辑引用 `users.id`（教学表对 `users` 无 FK，DB 不拦悬空），
必须先有 `schema_v2.sql` 种子（admin `#1`）与 `00_seed_base.sql`（`#21/#8/#11/#12/#31/#99`），否则成员行悬空、后端 `findTeachingUser` 直接 401。
夹具与 A/A′/B/C/`c_tc_uc12_*` 只写不同表域（前者 `teaching_*`、后者生产表），**无 id 冲突**，可共存。

### 6.2 固定 id 与跨班布局

| 对象 | 固定 id / 值 |
|---|---|
| `teaching_classes` | `#1` `external_class_id='EXT-CLASS-2026-A'`（`2026-2027-1`）、`#2` `external_class_id='EXT-CLASS-2026-B'`（`2026-2027-2`） |
| `teaching_class_members` | `#1` (c1, u21, teacher)、`#2` (c1, u1, teacher)、`#3` (c1, u8, student)、`#4` (c1, u11, student)、`#5` (c1, u12, student)、`#6` (c2, u1, teacher)、`#7` (c2, u31, student)、`#8` (c2, u99, student) |
| 学生名册数 | class 1 = **3**（`#8/#11/#12`）；class 2 = **2**（`#31/#99`） |
| `teaching_knowledge_points` | `#1 KP-GF`(GF/EASY)、`#2 KP-GM`(GM/MEDIUM)、`#3 KP-SM`(SM/MEDIUM)、`#4 KP-SF`(SF/EASY)、`#5 KP-GM-L`(GM-L/HARD) |
| 自增推进 | classes→3、members→9、knowledge_points→6（API 新建数据不撞号） |

**跨班/角色场景**：教师跨班 403 = `#21`（仅 class 1 教师）→ class 2 `FORBIDDEN_NOT_MEMBER/NOT_CLASS_TEACHER`；学生跨班 403 =
`#8/#11/#12` → class 2、`#31/#99` → class 1 `FORBIDDEN_NOT_MEMBER/NOT_IN_CLASS`；角色不符 = `#21` 打学生端点 `NOT_STUDENT`、
`#8` 打教师端点 `NOT_TEACHER`；本班教师 = `#21`(c1)、`#1`(c1+c2)；本班学生作答 = c1 的 `#8/#11/#12`、c2 的 `#31/#99`。

**取舍说明**：admin `#1`（`roles=["admin","creator"]`、`teaching_role='teacher'`）**同任两班教师**，保证演示/管理员账号不被
“非本班”403 锁死；代价是**教师跨班只能单向测**（`#21` → class 2；`#1` → class 1 不是 403）。如需双向隔离，另造教师账号或临时
删成员行 `#2`（不改夹具文件）。

### 6.3 实跑记录（分片库 `argument_annotator_v2_dbwork_test`）

| 步骤 | 命令 | 结果 |
|---|---|---|
| 重建分片库 | `DROP DATABASE` + `CREATE DATABASE … utf8mb4_unicode_ci` | rc=0 |
| 加载 1 | `sed 's/argument_annotator_v2/argument_annotator_v2_dbwork_test/g' database/schema_v2.sql \| mysql …` | rc=0（27 表 + 种子） |
| 加载 2 | 同法替换后 `database/teaching_schema.sql` | rc=0（42 表） |
| 加载 3 | `mysql … argument_annotator_v2_dbwork_test < database/fixtures/00_seed_base.sql` | rc=0（users=7：admin + 6 夹具用户） |
| 加载 4 | `mysql … argument_annotator_v2_dbwork_test < database/fixtures/teaching_demo.sql` | **rc=0**（无警告） |
| 计数断言 | 3 张夹具表 | `classes=2, members=8, kps=5`；`exercises/items/publications/result_sets/propositions/relations/comparisons/reviews` **全 0** |
| 布局断言 | 分班聚合 | class 1 `teachers=2, students=3`；class 2 `teachers=1, students=2`；`external_class_id` 互异 |
| 成员断言 | 成员 LEFT JOIN users | 8 行全部命中 users；`users.teaching_role` 与 `member_role` 一致（0 行不一致） |
| 知识点断言 | kp LEFT JOIN `guideline_element_types`(v1.2) | 5/5 `element_type_code` 命中指南 code（GF/GM/SM/SF/GM-L），`annotation_enabled=1` |
| 重复加载 | 再次执行夹具（`--show-warnings`） | **rc=0**；仅 15 条 `1062 Duplicate entry` 警告（`INSERT IGNORE` 预期）；行数不变 |
| 有下游行时重载 | 先插 1 条 `teaching_exercises`(class 1) 再重载 | rc=0；练习行保留（`INSERT IGNORE` 不删改）；探针行随后删除、`exercises=0` |
| 纯数据扫描 | qa `assertPureDataFixture` 同正则（去 `--`/`/* */` 注释） | **0 命中**；去注释后 3 条语句全为 `INSERT IGNORE INTO`（classes/members/knowledge_points） |
| shard 清理 | `DROP DATABASE` 后按 1)~4) 重建 | 见 §6.4 |

**约束边界探针（5 例，单条执行、均失败不落行；探针后计数仍 2 / 8 / 5）**：

| # | 探针 | 预期/实测 errno |
|---|---|---|
| 1 | 重复 `external_class_id='EXT-CLASS-2026-A'`（`uk_tcls_external`） | 1062 ✓ |
| 2 | 同班同用户重复成员 `(1,8)`（`uk_tcm_class_user`） | 1062 ✓ |
| 3 | `member_role='guardian'`（非法枚举） | 1265 ✓ |
| 4 | 成员 `class_id=999` 不存在（`fk_tcm_class`） | 1452 ✓ |
| 5 | 重复 `kp_code='KP-GF'`（`uk_tkp_code`） | 1062 ✓ |

### 6.4 授权脚本核对（backend 报告 §10.4 称“未含 `teaching_*`”——已复核为**过期描述**）

- `database/grants/app_account_grants.sql` **§4 已含 15 张 `teaching_*` 表逐表 `SELECT, INSERT, UPDATE, DELETE`**（两 host 各 15 条 = 30 条），
  T13 已交付并实跑（§3.2）；本轮复核未改该文件（`__APP_DB_PASSWORD__` 占位仍 6 处）。
- 静态核对：`teaching_schema.sql` 15 张表 ↔ §4 GRANT 表集合 **缺 0 / 多 0**（`localhost` 15/15、`127.0.0.1` 15/15），权限集恒为 `SELECT, INSERT, UPDATE, DELETE`。
- 在线核对（目标库 `argument_annotator_v2`，只读查 `information_schema.TABLE_PRIVILEGES`）：两 host 各 **60 行 / 15 表**（15×4），
  合计 `laas_app` 42 表（27 附录 B + 15 教学）均有授权；P3 三张只增表口径未受影响。
- 结论：**无需修改授权脚本**；`docs/specs/backend-modules.md` §10.4 该条由 backend/lead 决定是否回写（本角色不改 `docs/` 其他正文）。

### 6.5 供 qa 使用的加载方式与清理

```bash
# 1) 测试库已是 schema_v2 bootstrap 态（qa `node tests/db/bootstrap.js`，27 表 + 种子）
# 2) 追加教学表（库名 token 替换；幂等）
sed 's/argument_annotator_v2/argument_annotator_v2_test/g' database/teaching_schema.sql \
  | mysql ... --default-character-set=utf8mb4
# 3) 夹具用户 + 教学底座（纯数据，可重复加载）
mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/fixtures/00_seed_base.sql
mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/fixtures/teaching_demo.sql
```

- 加载后表数：**42**（27 附录 B + 15 教学）；qa 既有 `ddl.test.js` 的 27/28 表断言发生在教学加载**之前**（bootstrap 态），不受影响；
  若同库统计附录 B 表须排除 `teaching_%`，统计教学表须同时排除 `%_legacy`（`teaching_practices_legacy` 也以 `teaching_` 开头）。
- 清理：`tests/db/fixtures.js` 的 `cleanup()` 以 `bootstrap` 重建测试库即可回到 schema+seed（27 表、教学表随之移除）；
  若仅清教学数据：按 FK 子→父 `TRUNCATE teaching_class_members; TRUNCATE teaching_knowledge_points; TRUNCATE teaching_classes;`（或 `DROP DATABASE` 重建）。
  **本角色未改 `tests/`**（qa owner）：`tests/db/bootstrap.js` 是否纳入 `teaching_schema.sql` + `teaching_demo.sql`、以及 `tests/fixtures/ids.js` 是否登记教学固定 id，由 qa/lead 决定。
- 分片库收尾（本角色本次实跑后）：`argument_annotator_v2_dbwork_test` 重建为 `schema_v2.sql` + `teaching_schema.sql` + `00_seed_base.sql` + `teaching_demo.sql`
  （42 表；`teaching_classes=2 / members=8 / knowledge_points=5`；其余教学表 0 行；无 `*_legacy`、未启用可选缓存）；`argument_annotator_v2_test` 未触碰（27 表）。
