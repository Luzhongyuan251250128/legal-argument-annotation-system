# Round 2 · R1 架构师交叉质询：体系结构、模块边界与关键争议立场

> 角色：R1 架构师。对照文件：`round1_R1_架构师.md`（本文简称 R1）、`round1_R2_领域建模者.md`（R2）、`round1_R3_接口与数据设计者.md`（R3）、`round1_R4_验证与挑战者.md`（R4）。引用行号指各草案文件行号；`schema.sql`/`routes/*.js`/`app.js` 指仓库 `legal-argument-annotation-system`；UC/BR/RID 指用例 v1.0 / SRS v1.1。D1–D4、v1.2、10% 实现按 `round0_brief.md:37-48`，不重开。

---

## 1. 对每份草案的评价

### 1.1 对 R2（领域建模者）

**真正有价值的主张**：① 把“个人定版保留为命题裁定输入与追溯快照、关系基线改为唯一命题集”讲透（R2:8,114），并用 D11 给出“关系裁定中修订唯一命题集 → 仅重校验**涉及**该命题的关系 → 待重标/待裁”（R2:96,121），这是全组唯一能让 BR-82 与 RID-F4-12 在 D2 下不变成死规则的触发源；② O5–O10 的所有权划分——`AnnotationSet/PropositionSet/RelationSet` 归 `annotation`，`AdjudicationSession/Entry` 归 `adjudication`，`Session.submit(): FormedSets` 调用聚合根落唯一集（R2:26-31）——与 R1“过程归 adjudication、结果集归 annotation、`adjudication → annotation` 单向”的边界**天然一致**，应作为全组共识底座。

**最大问题**：物理模型主张“六类结果同表 `annotation_sets`”（R2:10,212），并让 `export_snapshots` 以 `task_id` 唯一（R2:229）；这与 R3 的“个人版 / 唯一集分表 + 每文书快照”正面冲突，且 R2 自认唯一集端点域“DB 可加 `propositions.set_id` 冗余列做弱校验（待 R3 决定）”（R2:268），等于承认统一表无法用 FK 保证 BR-83；同时把生产裁定与教学作答混存一表，与 D-12“数据严格隔离”（`用例/07_第2章_系统概述与边界.md:7`；`需求/_src/04_非功能与附录ABC.md:36`）张力大。另任务状态投影表有优先级漏洞（R2:73-80，见 O-04）。

### 1.2 对 R3（接口与数据设计者）

**真正有价值的主张**：① 沿 UC-12 给出可落地的业务/数据层签名、`ServiceResult`→HTTP 映射与 16 行失败表（R3:20-38,114-191），直接满足评分项 4 的“供接口/需接口、成功与失败返回、读写哪些表”；② 用 `formed_flag` 生成列唯一索引保证每文书至多一个 FORMED 唯一集（R3:348,397），用真实 FK 支撑端点与映射（R3:281-283），并点出现状 `finalVersion.js` 把裁定人写成 `annotator_id`（R3:549）、`fail()` 默认 HTTP 200+`code:1`（R3:38）等真实缺陷；③ §6 把“10% 差异度只提示不阻断”与用户“实现”口径调和（R3:530-538）。

**最大问题**：DDL 与 D2 自相矛盾——`annotation_versions(stage='RELATION')` 声明基线是唯一命题集（R3:359,365），但 `relation_endpoints.proposition_id` 的外键指向**个人版** `propositions(id)`（R3:367,381-385），关系端点根本指不到唯一命题；`relations` 表无 `status` 列（R3:374-379），伪代码却要 `PendingBlockChecker` 读“待重标/待裁”（R3:140），阻断项无表可落；`FinalSetBuilder` 放在 `adjudication` 侧直写 `unique_*` 表（R3:68,209-215），越过 R1 的结果集所有权边界。

### 1.3 对 R4（验证与挑战者）

**真正有价值的主张**：① 15 个场景 + 三类证据（返回值 / 表字段 / 状态只读）与并发幂等的“行数证明”（R4:256-315），正面命中评分项 5；② 断链清单 L-01～L-12（R4:363-376）抓到真问题：8 态下“待关系裁定”不可达、RID-F3-08/16 与 D2 相反、待重标在 D2 下无产生者、现状独立性校验“标注者优先”静默跳过并删除 `annotation_versions`（`routes/tasks.js:303-322,586-612`）、BR-56 字面“图元数=命题数”与关系节点图元不自洽、`/exports` 静态目录挂在认证之前（`app.js:32` vs `:63`）——最后两条是我 R1 草案的遗漏。

**最大问题**：自建了第四套表/状态词汇（`pending_flags`、`expert_requests`、`final_snapshots`、`relation_versions`、`relation_adjudication_decisions`、`document_assignments`、`idempotency_records`、`relations(owner=UNIQUE_SET)`，R4:58），与 R3 定稿 DDL 不兼容，导致 S06/S11/S13 的“数据库断言”无法在 R3 表上执行，违反 R4 自己的检查项 #11（R4:416）；且把“待重映射”列为 UC-12 阻断项，与 R2 及 D2 主线冲突（见 O-15）。

**是否接受 R4 的评分判断**：接受其风险诊断。对评分项 1/2/4 的预判（R4:384-388），R1 草案已用“10 路由→模块、12 表→目标、ADR 备选/代价/检验、kernel 归属”覆盖，可避免 10 分档；第 3/5 项取决于 R2/R3 是否采纳下表修正（尤其 O-01/O-02/O-06）。

---

## 2. 反对 / 修正意见表

| 编号 | 针对（角色/节/原文短引） | 问题 | 证据（路径:行号或编号） | 建议修改 | 优先级 |
|---|---|---|---|---|---|
| O-01 | R3 §4.2 DDL：`relation_endpoints` “`proposition_id` … REFERENCES `propositions(id)`”（R3:381-385），而 `annotation_versions.unique_proposition_set_id` 为关系阶段必填（R3:359,365） | D2 下个人关系版本的端点是**唯一命题集**中的命题；R3 的 `propositions` 明确“仅命题阶段个人版行”（R3:367），外键指向它使关系端点只能连个人命题，与 R3 自己的假设 3（R3:562）及 BR-35 改写矛盾 | R3:359,365,367,380-386；`用例/02_F3-F4_命题关系标注与版本对照.md:61,65`；RID-F3-09（`需求/_src/02_功能需求_F1-F3.md:173`） | `relation_endpoints.proposition_id` 改为 FK→`unique_propositions(id)`；个人命题→唯一命题追溯只走 `proposition_mappings`；补迁移说明与 `TC-UC08-02/TC-UC12-08` 断言 | **P0** |
| O-02 | R3 §2.5 伪代码 `pendingBlockChecker.collect(...)` 读“待回填/待重标/待重映射/待裁”（R3:140），但 §4.2 `relations` 无 `status` 列（R3:374-379） | 全库没有承载“待重标/待裁”的列或表（只有 `expert_referrals`、`proposition_mappings`），BR-82/BR-39⑥⑦/RID-F4-12/13 的阻断清单无数据来源；R2 已有 `relations.status ENUM('active','pending_relabel','pending_adjudication')`（R2:121,214） | R3:140,374-379；R2:121,214；RID-F4-12/13（`需求/_src/03_功能需求_F4-F6.md:37-38`） | 采纳 R2：`relations` 增 `status`（个人关系版本）+ `canonical_key` 可重算；`PendingBlockChecker` 只读 `relations.status`、`expert_referrals.status`、`proposition_mappings.map_status`（按 O-15 取舍）；`unique_relations` 不加 status | **P0** |
| O-03 | R2 §0/§4.2：“六类结果同表 `annotation_sets`”（R2:10,212）vs R3 §4.1 分表（R3:272-284,344-412） | 物理模型二选一未决：统一表无法用 FK 约束唯一集端点（R2:268 自认），状态枚举混用六种生命周期，生产与教学混存与 D-12 隔离冲突；R2/R3 各自 DDL 互不兼容，交付文档“前后一致”失分 | R2:10,212,268；R3:272-284,344-412；`用例/07:7`；`需求/_src/04:36`；BR-83 | 物理采用 R3 分表；`domain` 保留 R2 的 `AnnotationSet` 统一抽象；教学结果落 `teaching` 独占表；R2 §4.2 改为“概念→R3 表”映射（详见 §3.2） | **P0** |
| O-04 | R2 §2.1 投影表（R2:73-80）；R3 `tasks.status` 8 态（R3:325）与 `task_documents.status` 9 值（R3:332）；R4 场景“待关系裁定”（R4:254,262）与 `RELATION_ADJUDICATING`（R3:133）混用 | 三套状态词并存；R3 把“待裁定/裁定中”合并为 `*_ADJUDICATING`，R2 区分 PENDING 与 ADJUDICATING，R4 用中文；R2 优先级表有漏洞：doc1=PENDING_PROP、doc2=PROP_ANNOTATING 时规则 2 得“标注中”，按“最落后”应为“待标注”；缺“已导出/已终止/suspended”的优先序 | R2:73-80；R3:268,325,332；R4:254,262；`用例/00_编写规范与术语约定.md:67`；RID-F2-11（`需求/_src/02:133`） | 冻结唯一枚举：任务 9 态（加“关系标注中”）；doc_state 用 R2 9 值（含 `PENDING_*` 与 `*_ADJUDICATING`、`PROP_ADJ_SUSPENDED`）；投影规则统一为“取未终止文书中最落后阶段”，全部已裁定→已裁定、全部已导出→已导出；R3 的 `tasks.status` 与 `task_documents.status` ENUM 按此改；R4 场景统一英文枚举（详见 §3.3） | **P0** |
| O-05 | R4 §1.2/§2：“建议目标表名”（R4:43-58）与 S06/S11/S13 断言（R4:265,270,303,312） | R4 的 `pending_flags`、`expert_requests`、`final_snapshots`、`relation_versions`、`relation_adjudication_decisions`、`document_assignments`、`idempotency_records`、`relations(owner=UNIQUE_SET)` 在 R3 DDL 中均不存在；场景表字段无法与 DDL 对齐，抽题“RID→接口→TC→场景”在断言层断链 | R4:58,265,294,303,312；R3:337-454；R4 自检项 #11（R4:416） | 以 R3 定稿 DDL 为唯一表名真源，重写 R4 §1.2/1.3/2 的表列引用；通用幂等表按 O-09 由 kernel 补 `idempotency_keys`；R4 场景状态词按 O-04 改 | **P0** |
| O-06 | R3 §5.5“命题裁定不冻结导出快照…仅其 FORMED 行只读”（R3:519）；R4 A1/L-04“待重标…在 D2 下无产生者”（R4:368,432） | 若唯一命题集在 UC-12 完全不可修订，BR-82“裁定中命题变更只重校验涉及关系”与 RID-F4-12“待重标”无触发入口，R3 的 `PendingBlockChecker`、R4 的 S06 部分沦为空转；R2 D11（R2:96）已给出唯一可行触发源 | R2:96,121；R3:519；R4:368,432；RID-F4-12（`03:37`）；BR-82（`03:42`）；BR-39⑥⑦（`用例/02:65`） | 采纳 R2 D11：关系裁定中裁定人可经 `AnnotationResultPort.reviseUniquePropositionSet` 修订唯一命题集（旧 FORMED→SUPERSEDED，新修订 FORMED；按 `relation_endpoints.proposition_id` 反查仅重校验涉及关系，标 `pending_relabel`/`pending_adjudication`）；R3 的 `unique_proposition_sets` 已有多 round 与 SUPERSEDED（R3:345,348），补修订流程/接口；R4 S06 造数改为“修订唯一命题集后产生待重标” | **P0** |
| O-07 | R3 §1.3“权限/角色/成员/独立性/教学 `class_id` → 业务层 `PermissionService`”（R3:45,486） | 与 R1 `kernel/identity`、R4 `kernel.security`（R4:25）归属冲突；若放业务层，各模块可各自绕过，且 `PermissionService` 直读 `users`+`task_document_members` 等于跨模块读表 | R3:45,486；R4:25；RID-G-01（`04:63`）；`routes/tasks.js:303-322,586-612`（现状独立性缺陷） | 拆两层：`kernel/identity` 只管账号级角色/`teaching_role`/`canExport` 与策略组合器（不读业务表）；`task` 公开 `AccessPort.check(userId, docId, action)`（成员/独立性/归属，`task` 是 `task_document_members` 信息专家）；业务服务入口与锁后各调一次 | P1 |
| O-08 | R3 §1.1 目录：`server/services/<module>/*Service.js`、`server/dao/*Dao.js`（R3:15-16） | 扁平 `dao/` 让任意 service 可 import 任意 DAO，模块边界无法用 lint 强制，退化为 ADR-02 反对的“按技术职责平铺” | R3:15-16；R1 草案 ADR-02；R4 打假清单第 1 项（R4:384） | 统一 `server/modules/<module>/{api,service,domain,repo,index.js}`；`api` 只 import 本模块 service；跨模块只 import 对方 `index.js`；`repo` 仅本模块可见；dependency-cruiser 检查 | P1 |
| O-09 | R3 §5.4 幂等（R3:47,510-515）；R4 S11 用 `idempotency_records`（R4:56,270,312） | R3 把幂等键分散在 `adjudications.idempotency_key`/`exports.idempotency_key`，但 §5.4 又要求发布指南/练习、提交任务也幂等，对应表 DDL 无幂等列（R3:293-329）；R4 的通用表在 R3 不存在；RID-G-04 要求统一 | R3:47,293-329,510-515；R4:56,270；RID-G-04（`04:66`）；SRS 3.1.4（`02:54`） | `kernel/tx` 增通用 `idempotency_keys(scope, resource_id, idem_key, request_hash, result_json, created_at, UNIQUE(scope, resource_id, idem_key))`；R3 的 `adjudications`/`exports` 幂等列可保留为兜底；R4 S11 断言改为该表计数 | P1 |
| O-10 | R3 I-7 `FinalSetBuilder` 由 `adjudication` 调用写 `unique_relation_sets/unique_relations/unique_relation_endpoints`（R3:68,209-215）；R4 把 `PropositionMappingPolicy` 放 `adjudication.domain`（R4:33,329） | 与 R1“唯一集归 annotation”冲突；映射表 `proposition_mappings`（R3:387-392）若由 adjudication 写同样越界；`FinalSetBuilder` 在 adjudication 私有层直写他模块表，正是 R1 要禁的反模式 | R3:68,209-215,387-392；R4:33,329-330；R1 草案 §1.4、§2；R2:26-31 | 纯装配与算法（`RelationSetAssembler`、`PropositionMappingPolicy`、`RelationValidator`）放共享 `domain/`；持久化由 `annotation` 公开端口 `AnnotationResultPort.commitUniquePropositionSet / commitUniqueRelationSet / reviseUniquePropositionSet` 在同一 `tx` 内完成；`adjudication` 只写 `adjudications/adjudication_items/expert_referrals` | P1 |
| O-11 | R2 §4.2 `export_snapshots` “`UNIQUE(task_id)`”（R2:229）vs R3 “`UNIQUE KEY uk_snap_urs (unique_relation_set_id)`”（R3:445） | D3 每文书独立裁定，任务级唯一快照在“部分文书已裁定”时无法冻结；与 R3 的冻结时机（UC-12 提交事务内，R3:519）冲突；任务级导出（UC-14、RID-F5-01 `03:64`）也无法由单文书快照直接满足 | R2:229；R3:445,519；`用例/07:12`；RID-F5-01/02（`03:64-65`） | 快照按 `unique_relation_set_id`（每文书）唯一，冻结于关系裁定提交事务内；`export` 在任务全部文书 `ADJUDICATED/EXPORTED` 后聚合各文书快照生成任务级导出记录；R2 表定义改 | P1 |
| O-12 | R3 `exports` 仅 `task_document_id NOT NULL` + `guideline_version VARCHAR(16)`（R3:449-454）；R2 用 `guideline_version_id` 外键（R2:215） | 缺任务级导出校验（RID-F5-01“任务”级、全部文书已裁定）与聚合接口；指南版本表示两草案不一致 | R3:449-454；R2:215；RID-F5-01（`03:64`）；`用例/07:12` | `exports` 保留 `task_id`+`task_document_id`+`snapshot_id`，`guideline_version` 文本快照与 `guideline_version_id` FK 并存；导出入口校验任务全部文书已裁定；R3 §7 补任务级导出端点 | P1 |
| O-13 | R2 `task_document_members`“每文书 ≥1 annotator 且 ≥1 adjudicator…放宽原每人 1 裁定限制”（R2:225,342）vs R3 `adjudicator_slot` 唯一键（R3:339-341） | 需求只写“每份文书至少分配 1 名标注人员和 1 名裁定人员”（RID-F2-07），未定义多裁定人并发提交/合并规则；现状 `schema.sql:101`、`routes/tasks.js:567` 均为 1 名；放宽会引入 UC-11/12 未定义场景 | R2:225,342；R3:339-341；`database/schema.sql:101`；`routes/tasks.js:567`；RID-F2-07（`02:129`） | 采纳 R3：每文书恰 1 名裁定人，DB 唯一约束兜底；如甲方要多裁定人另立需求（§5 拍板项 1） | P1 |
| O-14 | R4 L-10/L-12/E-4（R4:374,376,397）与 R1 草案遗漏 | R1 草案未纳入：现状独立性冲突“标注者优先”静默跳过并删除 `annotation_versions`（`tasks.js:303-322,586-612,522,607`），违反 RID-F2-08“拒绝并高亮”且破坏快照只增不改；`/exports` 静态目录先于 `authRequired`（`app.js:32` vs `:63`），任意人可下载导出文件；BR-56 字面“图元数=命题数”与关系节点图元不自洽、空关系声明与“无孤立节点”冲突 | `routes/tasks.js:303-322,522,586-612,607`；`server/app.js:32,63`；RID-F2-08（`02:130`）；`用例/03:41-42`；`用例/02:85-92` | 写入 R1 修正（§4）：分配冲突一律 403/422 拒绝、历史版本只增不删；P3 增受控导出下载（`/exports` 加认证+归属校验或改下载端点）；`domain` 增 `DiagramConsistencyChecker` 口径（命题图元数=命题数、关系图元数=关系条数、空关系声明豁免孤立节点）并列入 D2 联动改 BR-56 字面 | P1 |
| O-15 | R3 I-4 `pendingBlockChecker.collect`（R3:140,182）；R4 S06 断言 `WAIT_REMAP` 阻断（R4:265,330） | D2 下个人命题→唯一命题映射发生在命题裁定（UC-11），关系版本基于唯一命题集、不依赖个人映射；待重映射在主线不可达（R4 自认 L-04/A1），把它保留为 UC-12 阻断项只能靠非主线造数，是死校验或假场景；R2 已论证其仅用于追溯与 10% 差异度（R2:112,126,164） | R3:140,182；R4:265,330,368,432；R2:112,126,164；RID-F4-12（`03:37`）；BR-84 | 采纳 R2：待重映射在 UC-11 产生、**不阻断**关系标注/关系裁定（仅追溯与差异度）；RID-F4-12 阻断清单改写为“待重标/待裁/待回填”；R3 去掉 `PENDING_REMAP` 阻断（或仅迁移模式启用）；R4 S06 改为“待重标（O-06 修订触发）+ 待回填”，待重映射场景移入 UC-11 | P1 |
| O-16 | R3 DDL 中 `CHAR_LENGTH(TRIM(...)) >= 10`（R3:399,426,433）vs SRS 3.4“禁用 `CHAR_LENGTH`”（`需求/_src/04:32`） | 该禁令针对字符索引计算（D-11），但 R4 检查项若按字面 grep 会误报；R3 未注明适用范围 | R3:399,426,433；`需求/_src/04:32,191`；BR-52 | 保留 DB CHECK 并加注释“仅用于理由字数（按字符计），不用于字符索引”；或在 R4 检查项中限定检索范围为 `start_index/end_index/reason_*` 计算 | P2 |
| O-17 | R2 表命名与 R3 不一致：`guideline_element_types`/`guideline_relation_types`（R2:184-185）、`set_layouts`（R2:193）、`exercises`（R2:187）、`guideline_versions.status` 3 值（R2:221）vs R3 `element_types`/`relation_types`/`diagram_layouts`（R3:293-311,413）、`status` 4 值（R3:294） | 同一交付文档出现两套表名与状态枚举；`guideline_versions` 缺 `PARSING/PENDING_CONFIRM` 则 RID-F1-03/05/10（解析中/待确认/缺失补录）无状态承载 | R2:184-193,221；R3:293-311,413；RID-F1-03/05/10（`02:88,90,95`） | 以 R3 为唯一表名注册表；R2 概念类保留、物理名对齐 R3；`guideline_versions.status` 采用 R3 四值 | P2 |

---

## 3. 关键争议的明确立场

### 3.1 唯一命题集 / 唯一关系集归 `annotation` 还是 `adjudication`（或拆分职责）

**结论：拆分职责——过程归 `adjudication`，结果集归 `annotation`；`adjudication → annotation` 单向，同一 MySQL 事务内经端口落库。**
- `annotation` 拥有并持久化：个人命题集、唯一命题集、个人关系集、唯一关系集、`proposition_mappings`、`relations.status` 不变量、区间映射与关系判重/角色推导；对外公开 `AnnotationQueryPort`（读候选版本/结果集）与 `AnnotationResultPort`（`commitUniquePropositionSet`、`commitUniqueRelationSet`、`reviseUniquePropositionSet`）。
- `adjudication` 只拥有：裁定会话（`adjudications`）、逐条决策与理由（`adjudication_items`）、专家争议（`expert_referrals`）、并排工作台 DTO 与硬校验编排；不写 `propositions/relations/annotation_versions/unique_*` 任何表。
- 理由：① 与 R2 O5–O10 一致（R2:26-31），与 R1 的 DAG 一致（`kernel/domain ← guide ← task ← annotation ← adjudication ← export`），`annotation` 读唯一命题集是读自己拥有的数据，**不依赖 `adjudication`，无环**；② 唯一集的约束（不重叠、区间合法、映射、判重键）都是结果集不变量，只有结果集所有者能保证；③ 接受 R2 Q-R1-04：单事务、无 saga（一次 D6/D15 提交的 6 类写在同一 `tx` 内，失败整体回滚）。
- 连带修正：R3 的 `FinalSetBuilder` 持久化部分改为 `annotation` 端口实现（纯装配 `RelationSetAssembler` 放 `domain/`）；R4 的 `PropositionMappingPolicy` 算法放 `domain/`，映射表由 `annotation` 写（回应 R3 Q-R1-1、R4 Q-R1-03）。

### 3.2 产物表 `annotation_sets` 统一 vs 分表

**结论：物理分表（采用 R3：个人版 `annotation_versions/propositions/relations/relation_endpoints` + 唯一集 `unique_proposition_sets/unique_propositions/unique_relation_sets/unique_relations/unique_relation_endpoints` + `proposition_mappings`）；不采用 R2 的单一 `annotation_sets` 物理表；R2 的六类 `AnnotationSet` 统一抽象保留在 `domain/` 层；教学结果落 `teaching` 独占表。**
- 理由：① BR-83 要求关系端点引用版本内记录 ID，分表才能让 `unique_relation_endpoints` 真实 FK 到 `unique_propositions`/`unique_relations`（R3:281-283,407-412），统一表只能做“弱校验”（R2:268 自认）；② `formed_flag` 生成列唯一索引在 DB 层保证每文书至多一个 FORMED 唯一集（R3:348,397），比 R2“服务层 + 生成列唯一索引 + NULL 不参与比较”（R2:212）稳健；③ 唯一集不可变（FORMED/SUPERSEDED）与个人版本草稿态（DRAFT→FROZEN/SUBMITTED）生命周期不同，分表可用阶段化 CHECK（R3:364-365）而非一表堆叠六套状态；④ D-12 要求生产与教学“身份、权限与数据严格隔离”（`用例/07:7`；`需求/_src/04:36`），物理分表最直接；⑤ 评分标准明确“不要求列出所有类、接口和数据库表”，表数不是减分项。
- 代价与缓解：`relations` 与 `unique_relations`、`relation_endpoints` 与 `unique_relation_endpoints` 结构近似 → 由同一 `domain` 实现（`RelationSet`、`RelationKeyPolicy`、`RelationValidator`）与共享 DAO 装配函数消除双份规则；对 R2 Q-R1-02 的回答：`teaching` 不依赖 `annotation` 的仓储，只依赖 `domain` 规则与 `annotation` 的只读端口（复用裁定结果 D-07）。

### 3.3 任务状态是否加第 9 态

**结论：加——任务 9 态，新增“关系标注中”；但它是 `task_documents` 状态的投影缓存，不是独立事实源；投影规则唯一为“取未终止文书中最落后阶段”。**
- 理由：① D2 下“唯一命题集已形成、标注人正在建关系”必须有任务级可见状态，否则任务列表仍显示“待命题裁定”或提前显示“待关系裁定”，与 UC-12 前置“待关系裁定”不可达（R4 L-01，R4:365）；② 任务级 9 态需同步改 `用例/00:67`、RID-F2-11（`02:133`）、R2 C1/C16、R3 `tasks.status` ENUM（R3:325）、R4 场景状态词；③ 所有权限与迁移守卫只读 `task_documents.doc_state`，`tasks.status` 只由 `task.WorkflowPort.apply(tx, docId, event, actor)` 在同一事务内 rollup 写入，其他模块禁止直接 `UPDATE tasks`（R1 草案 §1.4 维持）。
- 状态词统一：doc_state 采用 R2 的 9 值（`DOC_PENDING_PROP / DOC_PROP_ANNOTATING / DOC_PENDING_PROP_ADJ / DOC_PROP_ADJUDICATING / DOC_PROP_ADJ_SUSPENDED / DOC_REL_ANNOTATING / DOC_PENDING_REL_ADJ / DOC_REL_ADJUDICATING / DOC_ADJUDICATED`，R2:86-102），覆盖 R3 把“待裁定/裁定中”合并的问题（R3:332）与 R4 的“待关系裁定”字面；任务 9 态 = 草稿/待标注/标注中/待命题裁定/关系标注中/待关系裁定/已裁定/已导出/已终止。R2 的投影优先级表（R2:73-80）废弃，改为“未终止文书中最落后阶段”（采纳 R3:268 的方向），补“全部已导出→已导出、全部/部分已终止的优先级”。回应 R2 Q-R1-01、R3 Q-R2-1、R4 Q-R1-01/Q-R1-02。

### 3.4 `SnapshotService` 归 `export` 还是 kernel

**结论：归 `kernel`（`kernel/snapshot`），快照内容装配归 `annotation` 端口；冻结时机接受 R3/R4——在 UC-12 提交事务内冻结；粒度接受 R3/R4——每 `unique_relation_set`（每文书）一份；任务级导出由 `export` 聚合。**
- 理由：① 冻结由 `adjudication` 在提交事务内触发，读取/复用由 `export` 触发；若 `SnapshotService` 归 `export`，就产生 `adjudication → export` 边，违反 R1 DAG（正是 R3 Q-R1-1 指出的矛盾）；放 kernel 后 `adjudication → kernel`、`export → kernel`，方向不变；② kernel 只提供通用机制 `freeze(tx, {scope, resourceId, payload, contentHash})` 与 `loadByKey`，不包含业务字段；“冻结什么”（唯一命题集、唯一关系集、布局、角色推导、指南版本）由 `annotation.buildSnapshotPayload(tx, uniqueRelationSetId)` 产出，避免 kernel 了解业务；③ 在 UC-12 提交事务内冻结，保证“ADJUDICATED 必有快照”，满足 RID-F5-02“导出前生成只读快照”（`03:65`）与 BR-62 裁定后只读，`export` 只读快照、不读活表、不接受客户端 `positions` 覆盖（R3:521）；④ 每文书快照解决 D3 下“部分文书已裁定”问题，R2 的 `UNIQUE(task_id)`（R2:229）改为 `UNIQUE(unique_relation_set_id)`，`export` 在任务全部文书已裁定后聚合出任务级导出记录（`exports` 保留 `task_id`、`task_document_id`、`snapshot_id`）。回应 R3 Q-R1-1、R4 Q-R1-03。

### 3.5 文书级成员表（单表 + 角色列 vs 分表）

**结论：单表 `task_document_members(task_document_id, user_id, role)`，`UNIQUE(task_document_id, user_id)` 结构强制 BR-50；每文书恰 1 名裁定人（`adjudicator_slot` 唯一键兜底）。**
- 事实澄清：R1 草案 §4.2 的 `task_document_assignments`、R2:225 的 `task_document_members`、R3:337-343 的 `task_document_members` **都是单表 + 角色列**，全组无“分表”实质分歧；仅剩表名与裁定人数两点。表名从 R3 `task_document_members`，R1 草案表名作废。
- 裁定人数：需求只写“每份文书至少分配 1 名标注人员和 1 名裁定人员”（RID-F2-07，`02:129`），UC-11/12 主参与者为单个裁定人员，未定义多裁定人并发提交/合并规则；现状 `schema.sql:101` 与 `routes/tasks.js:567` 均 1 名。R2 放宽为多名（R2:225,342）不采纳；如甲方需要多名，须另立需求定义“谁可提交、冲突如何处理”。列为 §5 拍板项 1。
- 迁移纪律：分配冲突一律 403/422 显式拒绝，历史版本只增不删；现状 `routes/tasks.js:303-322`“标注者优先”静默跳过、`:522,586-612,607` 删除 `annotation_versions` 是反例（R4 L-10）。

### 3.6 指南版本与现有 `labels` 的迁移

**结论：采用 R3 `guideline_versions`（4 状态 `PARSING/PENDING_CONFIRM/PUBLISHED/DISABLED`）+ `element_types` + `relation_types`；`labels` 降级只读 legacy，POST/DELETE `/labels` 下线（仅 admin 经 UC-01 发布新版本）；`tasks.guideline_version_id NOT NULL`；现有 `labels` 10 行迁为 v1.2 种子；`tasks.labels_json` 回填后只读保留一个迭代再删除。**
- 理由：R3 的四状态承载 RID-F1-03（版本冲突人工选定）、RID-F1-05（缺失补录/放弃不产生版本）、RID-F1-10（解析进度）（`02:88,90,95`）；R2 的三状态（R2:221）不够。`element_types.annotatable=0` 登记 IS/Non（R3:302）等价于 R2 的 `kind/annotation_enabled`（R2:210），从 R3；GM 子类按 GM-L/I/U/M/O + SM-C，不采纳 GM-C（R2:332，依据 `schema.sql:264-269`）。v1.2 默认版本与“文件名 v1.2 / 内页 v1.1 冲突已裁决”写入 `guideline_versions.notes`/`source_note`（R2:326；R3:296 `notes`）；SRS 旧文 v1.1 残留位置（`需求/_src/04:170`、`01:158`、`用例/05:9`）必须进联动清单（R4 E-1，R4:394），R1 草案 ADR-07 遗漏，已补 §4。

### 3.7 专家裁决的承载

**结论：不建账号/角色/权限位（BR-58）；用 R3 独立表 `expert_referrals` + `adjudication_items.action ∈ {EXPERT_REF, EXPERT_RESOLVED}`；由本文书裁定人登记/回填/撤回；超时仅置 `SUSPENDED` 不自动流转。**
- 理由：`expert_referrals` 有 `deadline_at/conclusion/attachment_path/resolved_by/resolved_at` 与 `chk_er_resolved`（R3:435-441），适合“待回填→挂起→已回填/撤回”的生命周期与阻断查询 `status IN ('PENDING','SUSPENDED')`（R3:265）；R2 把专家状态内嵌在 `adjudication_entries.expert_status`（R2:228）会把决策记录与线下争议生命周期混在一行，且不利于按回填人/时限审计；R4 的 `expert_requests`（R4:47）与 `pending_flags` 一并作废，归并到 `expert_referrals`。开关 `tasks.expert_referral_enabled`/`expert_backfill_days` 创建时快照、裁定开始前可补开留痕（RID-F2-12，`02:134`；D-13）。R1 草案 `expert_escalations` 名称作废，从 R3。

### 3.8 技术栈 ADR 是否需同步改 SRS 哪些条目

**结论：ADR-01 保留；必须同步改 SRS 三处技术栈条目，并随 D2/D4 联动清单补列以下条目。**
- 技术栈直接冲突（ADR-01 必改）：`需求/_src/01_引言与总体描述.md:141`（2.4 约束 1“Vue 3 + Spring Boot + MySQL”）、`需求/_src/04_非功能与附录ABC.md:26`（3.4 技术栈行）、`需求/_src/02_功能需求_F1-F3.md:37`（I-DB-01 协议“JDBC”改为 MySQL 协议/mysql2 连接池）。
- 同批联动（D2/D4 一致性，R4 L-11/E-1）：`需求/_src/01:158`、`04:170`、`用例/05:9`（v1.1→v1.2，注明冲突裁决依据）；`04:190`、`用例/05:29`（10%“只提示不自动计算”→实现且不阻断，R3:530）；`用例/00:67`（任务 8 态→9 态）与 `02:133`（RID-F2-11）；`02:172,180`（RID-F3-08/16 状态改写）；`02:173`（RID-F3-09 端点改唯一命题集）；`03:32,36`（RID-F4-07/11 按阶段拆）；`03:37`（RID-F4-12 阻断清单按 §3.1/O-15 改写）；`03:42` 与 `用例/02:85-92`（BR-56 字面修正，O-14）；`04:28` CORS 禁 `*` 与现状 `app.js:27` 的差异需在 P3 修复并列入现状差异表。

---

## 4. 对自己草案的修正

| # | R1 草案原结论 | 接受的意见与修正后结论 | 依据 |
|---|---|---|---|
| M-1 | §4.2 `annotation_versions` 加 `set_kind=personal|unique`（单表承载个人版与唯一集） | **改为 R3 物理分表**：个人版与唯一集分开建表，`annotation` 拥有全部结果集表；`domain` 保留统一 `AnnotationSet/PropositionSet/RelationSet` 抽象 | O-03；R3:272-284,344-412；R2:26-31 |
| M-2 | §1.4/§5 称“关系标注中/待关系裁定子阶段命名待 R2 确认”，任务状态沿用 8 态加子状态 | **改为任务 9 态**（新增“关系标注中”），doc_state 用 R2 9 值，投影规则“未终止文书中最落后阶段”，`task.WorkflowPort` 唯一写入；同步修改 RID-F2-11 与 `用例/00:67` | O-04；R2:55-102；R3:268；R4 L-01（R4:365） |
| M-3 | §4.2 表名 `task_document_assignments`、`adjudication_sessions/adjudication_decisions`、`expert_escalations`、`export_snapshots` 未定唯一键、`guideline_versions` 3 状态 | **表名全部从 R3 定稿**：`task_document_members`、`adjudications`、`adjudication_items`、`expert_referrals`、`export_snapshots(UNIQUE unique_relation_set_id)`、`guideline_versions(4 状态)`、`element_types`、`relation_types`、`diagram_layouts`、`proposition_mappings`；新增 kernel `idempotency_keys` | O-05/O-09/O-11/O-17；R3:293-466 |
| M-4 | §2 kernel 表把“只读快照”归在 `kernel/files`；`kernel/identity` 权限策略含“任务/文书成员” | **拆出 `kernel/snapshot`** 通用机制；快照装配归 `annotation` 端口、冻结在 UC-12 提交事务内；权限拆为 `kernel/identity`（账号级角色/`teaching_role`/`canExport`，不读业务表）+ `task.AccessPort`（成员/独立性/归属） | §3.1/§3.4/§3.5；R3 Q-R1-1（R3:568）；R4:25,30 |
| M-5 | ADR-02 只写“按模块分目录”，未明确 `services/`、`dao/` 位置；未点名 `routes/tasks.js` 独立性缺陷 | **明确** `modules/<module>/{api,service,domain,repo,index.js}`，`dao/` 扁平方案不采纳；ADR-03/04 增约束：分配冲突 403/422 显式拒绝、历史版本只增不删（现状 `tasks.js:303-322,522,586-612,607` 反例）；`domain` 增 `DiagramConsistencyChecker` 口径（命题图元数=命题数、关系图元数=关系条数、空关系声明豁免孤立节点） | O-07/O-08/O-14；R3:15-16；R4:374,376 |
| M-6 | ADR-04/ADR-05 只列 CORS `*`、静态托管，未列导出文件未鉴权 | **补**：`/exports` 静态目录先于 `authRequired`（`app.js:32` vs `:63`），任意人可下载导出产物；P3 改为受控下载端点（认证 + `canExport`/成员归属校验 + 审计） | O-14；R4 E-4（R4:397） |
| M-7 | ADR-07 只写 `labels` 迁移与 v1.2 默认，未列 SRS 旧文 v1.1 残留位置，未给 `guideline_versions` 四状态 | **补**：`guideline_versions` 四状态与 `notes` 记录冲突裁决；联动清单补 `01:158`、`04:170`、`用例/05:9`；补 `04:190`/`用例/05:29` 10% 口径、`用例/00:67`、`02:172,173,180`、`03:32,36,37`、`04:28` | §3.8；O-17；R4:375,394-395 |
| M-8 | §1.4 只列 D2 对 UC-06～UC-12 的“连锁点”，未确认待重标触发源与待重映射阻断性 | **采纳 R2 D11**：关系裁定中经 annotation 端口修订唯一命题集→仅重校验涉及关系→待重标/待裁阻断；**待重映射不阻断**（仅追溯/差异度），RID-F4-12 清单改写；`relations.status` 入 R3 schema | O-02/O-06/O-15；R2:96,112,126,214；R3:519 |
| M-9 | §5 P3 验收只写“导出只读、重复导出复用”，未含任务级聚合与每文书快照 | **修正**：快照每文书一份、冻结于关系裁定提交；任务级导出需全部文书已裁定，聚合生成 `exports` 记录；P3 验收增“部分文书未裁定时任务导出返回 409”与“重复导出不新增快照” | O-11/O-12；R3:519-522；RID-F5-01/02 |

---

## 5. 需甲方拍板事项（附推荐选项）

| # | 事项 | 选项与影响 | R1 推荐 |
|---|---|---|---|
| 1 | 每份文书的裁定人数 | A. 恰 1 名（DB 唯一约束；与现状 `schema.sql:101`、`tasks.js:567` 一致，无需定义多裁定人并发）；B. 允许多名（须补“谁可提交、冲突合并、部分提交”规则，改 UC-11/12、RID-F4-01、RID-F2-07） | **A**；如需 B 另立需求 |
| 2 | 关系裁定阶段是否允许裁定人修订唯一命题集（从而产生待重标/待裁） | A. 允许（保留 BR-82“裁定中命题变更只重校验涉及关系”与 RID-F4-12 待重标阻断有效，采纳 R2 D11）；B. 不允许（唯一命题集冻结，则 BR-82/待重标须改挂 UC-11 或标废弃，RID-F4-12 只剩待裁/待回填） | **A** |
| 3 | 待重映射是否阻断关系裁定提交 | A. 不阻断（D2 下映射在 UC-11 完成，关系基于唯一命题集，不依赖个人映射；仅追溯与 10% 差异度用，改 RID-F4-12 清单）；B. 仍阻断（须定义主线产生源或仅迁移/重开场景，否则是死校验） | **A** |
| 4 | 空关系声明（UC-12 6b）时图示孤立节点校验与 BR-56 字面 | A. 豁免孤立节点校验，并将 BR-56 改为“命题图元数=命题数、关系图元数=关系条数”（与关系节点圆形图元自洽）；B. 维持字面（合法空关系集永远无法通过，与 UC-12 6b 冲突） | **A** |
| 5 | 导出粒度：任务级（UC-14）与文书级快照 | A. 每文书快照 + 任务全部文书已裁定后聚合导出（符合 D3 独立状态，RID-F5-01“任务”级仍成立）；B. 仅任务级单快照（部分文书裁定无法冻结，与 R3 冻结时机冲突）；C. 允许部分文书先行导出（改变 RID-F5-01 语义） | **A** |

> 另：任务状态新增“关系标注中”（8→9 态）、RID-F3-08/16/F4-11/F4-12 等条文改写属组内设计对需求文档的联动修订，由 R1/R2 统稿列入 D2 联动清单，无需甲方逐条拍板；但需在交付文档显式标注“对用例 v1.0 / SRS v1.1 的修改”。
