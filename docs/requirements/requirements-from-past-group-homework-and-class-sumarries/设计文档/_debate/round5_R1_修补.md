# Round 5 · R1 架构师定点修补：红队销项 + 架构章节定稿（可直接进正式稿）

> 依据：`round4_R5_红队评审.md`（P1-01/05/07/08/11、必改 #10/#12/#14）、`round5_R3_定稿注册表.md`（唯一真源：列名/枚举/`DocEvent`/端口/DTO/bizCode/表名/无 `/api/v1`，本文一律照抄）、`round3_R1_架构师.md`（本文只写“相对其的最终修正与可直接进正式稿的章节”）。表名口径：主文 15 张核心表 + 附录 12 张 + 可选 1 张（`granularity_comparisons`）；`teaching_*` 属 P4 另列。代码/需求证据沿用仓库与 SRS/用例编号。

---

## 1. 对红队 P1-01 / P1-05 / P1-07 / P1-08 / P1-11 的销项表

| 红队编号 | 问题（原文要点） | 修正 | 修在哪节 |
|---|---|---|---|
| **P1-01** | `PermissionService` 归属与返回类型三说：R1 归 `kernel/identity`、R2 返回 `void`、R4 写“实现位于 `task.AccessPort`” | 唯一口径：`PermissionService` 位于 **`kernel/identity`**，经构造器注入 **`TaskAccessPort`**（接口归 `kernel/identity` 定义、`modules/task` 实现）读取 `task_documents`/`task_document_members` 做成员/独立性判定；返回 `Promise<ServiceResult<PermissionGrant>>`（R3 I-1）；编译期依赖 `task → kernel/identity`（E-23），运行期由 `PermissionService` 回调注入实现，属依赖倒置，不产生 `kernel → task` 编译边、无环；`kernel` 不直读业务表 | §2.1 模块表 `task`/`kernel/identity` 行、§2.2 E-23 注、§2.3 kernel 表、ADR-06 |
| **P1-05** | 主文平铺 25 张 DDL 属过度设计，违背“主文 12–18 张核心表、其余清单化” | 架构章节不再平铺 DDL：只给“模块 → 表归属”摘要；表数口径统一为 **主文 15 张（14 核心 + `unique_proposition_revisions`）+ 附录 12 张 + 可选 1 张**，完整 DDL 以 R3 注册表 §4.2（主文 15）与附录 B（其余 12+可选 1）为唯一来源；正文先“一张包图 + 一条核心流程（UC-11 命题定稿产出唯一命题集 → UC-12 关系裁定 → 快照/导出）”，长表进附录 | §2.1 表归属列、§2.3 归属列、§4.2、ADR-07 |
| **P1-07** | `/api/v1` 前缀有无相反（R1 E-34/ADR-09 写有，R3:45 写无） | 全稿 **无 `/api/v1`**：路径照抄 R3 §2.1（`/tasks/:taskId/documents/:documentId/...`、`/tasks/:taskId/exports`、`/exports/:exportId/download`、`/auth/*`、`/users/*`、`/admin/*`、`/documents/*`）；E-34 改为“frontend/api → 后端 REST+JSON（HTTPS，无前缀）”；网关可另加前缀 | §2.2 E-34、§2.4、ADR-02/06 |
| **P1-08** | R1 内部不自洽：E-04 把 `getRelationWorkspace` 误挂 `AnnotationQueryPort`；A-01 写 E-01～E-32 实为 37 条；5 个 Port 无签名 | E-04 拆清：`getRelationWorkspace` 属 **`AdjudicationService`**（`modules/adjudication`，R3 I-2），不在 `AnnotationQueryPort`；`AnnotationQueryPort` 只保留 R3 §2.4 的 6 个读方法（`getFormedPropositionSet`、`listSubmittedRelationVersions`、`listUniqueRelationSet`、`listPendingRemap`、`getFinalGraph`、`getWorkbenchOrComputedLayout`），另设 `AnnotationReadPort`（`collectPendingRelations`、`listRelationCandidates`）与 `AnnotationResultPort`（6 写方法）；边清单重排为 **E-01～E-37（共 37 条）**，图与表同源；端口签名逐字引用 R3 §2.4 | §2.2 边表 E-04 及全表、§2.4 图例、ADR-02/05 |
| **P1-11** | 分期与 R3 迁移表时序冲突；`teaching_practices` 去留、通知表、PNG/JPG 未定；旧临时编号与 SRS/用例重号 | ① **P1 建全量目标表结构与迁移映射**（含 `unique_*`、`unique_proposition_revisions`、`export_snapshots`、`adjudications`/`adjudication_items` 等，按 R3 §6.2 把旧 `annotation_versions`/`propositions`/`relations`/`adjudications`/`exports` 全量映射，不只拆 1:1:1）；② `teaching_practices` → **`teaching_practices_legacy` 只读**，P4 建 `teaching_*` 同构物理隔离表；③ `kernel/notify` + `notifications` 表列为 **P4 扩展**（A-01 kernel 清单外增补，不改既有依赖方向）；④ PNG/JPG 口径：**P3 服务端由快照 SVG 栅格化**（`sharp`/`resvg` 选型为 P3 技术 TBD，压测验证；不达标降级为前端 canvas 渲染 + 服务端快照哈希校验，并在验收注明降级）；⑤ `canExport` 用 **`users.can_export`**（`PUT /admin/users/:id/can-export` 授予/收回，写 `MEMBER_PERMISSION` 审计）；⑥ 全文不再使用旧临时编号（`D-0x`），引用 R3 待确认项统一用 **`U-R3-01～03`** | §4 P1–P4、§2.1 `export`/`teaching` 行、§2.3 kernel 表、§5 |

---

## 2. 架构章节定稿（评分项 1/2 直接可用）

### 2.1 分层与模块职责表

分层：前端视图层 `frontend/` → REST 接口层 `modules/*/api`（薄控制器：取参、`authRequired`、响应映射；不写 SQL、不开事务、不判业务）→ 应用服务层 `modules/*`（六业务模块 + `kernel/*` + `server/domain/*`）→ 数据访问层 `modules/*/repo` 与 `kernel/*/repo`（唯一出现 SQL 处）→ MySQL 8.0.16+（单库）。结构规则（非 E 边）：`api` 只 import 本模块 `service`；`service` 只 import 本模块 `repo`、他模块 `index.js` 端口、`kernel/*`、`server/domain/*`；跨模块禁止深层路径与直读他模块 repo；由 dependency-cruiser 按 E-01～E-37 校验。

| 模块 | 职责 | 负责 F / UC | 允许调用（其他模块端口，边号） | 禁止事项 | 对应现有 `routes/*.js` | 归属表 |
|---|---|---|---|---|---|---|
| `guide` | 指南版本导入/解析/人工校正/发布锁定/停用；`guideline_element_types`（GM/SM/GF/SF 及 GM-L/I/M/U/O、SM-C；IS/Non `annotation_enabled=0`）与 `guideline_relation_types`（S/A/J/M/I，`min_arity/max_arity/ordered`）；按版本只读类型目录；v1.2 默认，`notes` 记裁决依据 | F1；UC-01、UC-02；RID-F1-01～12；BR-01～08 | 无业务模块（仅 kernel、repo） | 调用其他 5 模块；改 `PUBLISHED` 版本（BR-02）；运行时增删类型；写 `tasks` | `routes/labels.js:9,35,50`（GET 过渡只读，POST/DELETE P2 起 410 `GONE_LABELS_MANAGED_BY_GUIDE`）；`routes/tasks.js:134` 过渡读绑定版本 | `guideline_versions`、`guideline_element_types`、`guideline_relation_types`（附录 12）；`labels_legacy`（只读遗留） |
| `task` | 独立数据池 `documents`（导入/解析/理由区间/哈希查重 `source_hash UNIQUE`）；任务容器 `tasks`（`guideline_version_id`、专家开关、9 态投影缓存）；`task_documents`（`doc_state` 11 态、`current_round`、`active_unique_prop_set_id`/`active_unique_rel_set_id`、`version`）；`task_document_members`（单表、`UNIQUE(task_document_id,user_id)` 守 BR-50、`adjudicator_slot` 每文书恰 1 名裁定人）；状态机唯一写入口 **`WorkflowPort.apply`**；对外 **`TaskAccessPort`**、**`TaskDocumentQueryPort`**；`AssignmentPolicy.checkExclusive` | F2；UC-03、UC-03.1、UC-05、UC-06 前置（RID-F2-17）；RID-F2-01～17；BR-09～20、BR-50 | `guide`（E-01） | 调用 `annotation/adjudication/export/teaching`；直删改结果集表（现状 `routes/tasks.js:423-432,522,607` 反例）；“标注者优先”静默跳过/删版本（`routes/tasks.js:303-322,586-612` 反例）改 403/409 显式拒绝 | `routes/tasks.js:119,134,162,185,366,389,474,563,650,756`；`routes/documents.js:20,53`；`utils/extract.js:159` | `documents`、`tasks`（附录 12）；`task_documents`、`task_document_members`（主文 15） |
| `annotation` | 结果集所有者：个人命题版 `annotation_versions(stage='PROPOSITION')`+`propositions`（`OverlapPolicy`/类型/编号/定版 `FROZEN`）；唯一命题集 `unique_proposition_sets`+`unique_propositions` 与映射 `proposition_mappings`、修订映射 `unique_proposition_revisions`；个人关系版 `annotation_versions(stage='RELATION')`+`relations`+`relation_endpoints`（端点 `proposition_id` 复合 FK→`unique_propositions(id)`，基线=唯一命题集；`relations.status` 4 值、`active_dedup_key` 生成列）；唯一关系集 `unique_relation_sets`+`unique_relations`+`unique_relation_endpoints`；布局 `diagram_layouts`；对外 **`AnnotationQueryPort`**（6 读方法）、**`AnnotationReadPort`**（2 读方法）、**`AnnotationResultPort`**（6 写方法）；内部聚合 `PropositionSet`/`RelationSet` 与 `FinalSetBuilder` | F3；UC-06～UC-09；RID-F3-01～17；BR-21～43、82、84、87 | `task`（E-02）、`guide`（E-03） | 调用 `adjudication/export/teaching`；写 `adjudications`/`adjudication_items`/`expert_referrals`/`exports`；写 `tasks`/`task_documents` 状态列（经 `WorkflowPort`）；读他人未定版标注（BR-09/27）；被 `adjudication` 绕过端口直接 import 本模块 `domain` 聚合 | `routes/annotations.js:29,99,177`（命题/关系版本侧保留改造）；`:265`→`export`；`:331`→`adjudication`；`utils/finalVersion.js:122` 降为内部 assembler（P3 删除） | `annotation_versions`、`propositions`、`unique_proposition_sets`、`unique_propositions`、`relations`、`relation_endpoints`、`unique_relation_sets`、`unique_relations`、`unique_relation_endpoints`、`unique_proposition_revisions`（主文 15）；`proposition_mappings`、`diagram_layouts`（附录 12） |
| `adjudication` | 裁定过程所有者：`AdjudicationService`（I-2 `getRelationWorkspace`、I-3 `saveRelationDecisions`、I-4 `submitRelationAdjudication`、I-5 `revisePropositionSet`；UC-11 `getPropositionWorkspace`/`savePropositionDecisions`/`submitPropositionAdjudication`/`reopenPersonalFinalization`；`saveWorkbenchDiagram`）；`ExpertReferralService.createOrBackfill/withdraw`；`PendingBlockChecker.collect(conn, taskDocumentId, roundNo)`；`validateItems`（私有：条目全覆盖/动作驱动理由≥10 字）；硬校验编排 `RelationValidator.validate` + `DiagramConsistencyChecker.check`；提交时经 `AnnotationResultPort` 同事务落唯一集、`SnapshotService.freeze`、`WorkflowPort.apply` | F4；UC-10～UC-13；RID-F4-01～14；BR-44～60、82～84 | `annotation`（E-04）、`task`（E-05）、`guide`（E-06） | 直接写任何结果集表（`propositions/relations/annotation_versions/unique_*` 等，必须经 `AnnotationResultPort`/`AnnotationQueryPort`/`AnnotationReadPort`）；直接 `UPDATE tasks/task_documents`；写 `exports`/`export_snapshots`；调用 `export/teaching`；自动判差异或预选版本（BR-44/45） | `routes/adjudications.js:10`（`POST /tasks/:id/adjudicate`：P2 起 410 `GONE_USE_PHASED_ADJUDICATION`，P3 删除）；`routes/annotations.js:331`（GET `/:id/review` 迁入；`:390-414` 硬编码 `diffRatio:0` 移除） | `adjudications`、`adjudication_items`（主文 15）；`expert_referrals`（附录 12） |
| `export` | 导出与只读结果：`ExportService.export(taskId, operatorId, cmd)`（任务级、`Idempotency-Key` 必填、只读 `export_snapshots`、不接受 positions、`manifest_json.snapshot_ids[]`、`guideline_version_id`+文本快照、逐文书 `TASK_EXPORTED`）、`listExports`、`download(exportId, operatorId)`（受控下载，替代静态 `/exports`）；`ResultQueryService.getFinalResult`（UC-15，经 `AnnotationQueryPort` 读唯一集/最终图，写 `RESULT_VIEW` 审计） | F5；UC-14、UC-15；RID-F5-01～12；BR-61～68 | `task`（E-07）、`annotation`（E-08）、`guide`（E-09） | 调用 `adjudication`；写任何标注/任务/裁定/快照表；删除导出记录或快照；`ExportService.export` 读活表或接受客户端覆盖 positions（现状 `routes/exports.js:608-630` 反例）；承载教学统计导出（D-15 归 `teaching`） | `routes/exports.js:559-717`（`POST /exports` P2 起 410 `GONE_USE_TASK_EXPORT_API`）；`server/app.js:32` 静态 `/exports` 移除；`routes/annotations.js:265` | `exports`（附录 12）；`export_snapshots` 归 `kernel/snapshot`（主文 15） |
| `teaching` | 练习设计/标准答案版本/发布下架归档/临时副本；学生作答（复用 `server/domain` 规则）；提交锁定、机器差异项（只列不判对错）、知识点、10% 差异度（`domain/granularity`）；教师复评双轨；四维统计与 CSV/PDF；针对性练习；P4 通知 | F6；UC-16～UC-18；RID-F6-01～20；BR-69～80 | `guide`（E-10）、`annotation`（E-11） | 读写生产 `tasks/task_documents/task_document_members/adjudications/export_snapshots/exports` 及生产结果表；调用 `adjudication/export/task`；回流正式数据集（本期）；建班/加人（D-14） | `routes/teaching.js:9,33`（GET/POST `/teaching/practice`，无角色/班级校验，P4 加固并迁 `teaching_*`） | `teaching_practices_legacy`（只读遗留）；P4 `teaching_*` 同构物理隔离表（另列，不进主文/附录表清单） |

### 2.2 依赖边清单定稿（E-01～E-37，图与表同源，无环）

**无环证明**：拓扑序 `kernel/*` 与 `server/domain/*`（第 0 层）→ `guide`（1）→ `task`（2）→ `annotation`（3）→ `adjudication`（4）→ `export`（5）；`teaching` 置于第 3 层后（只指向 `guide`、`annotation`、`domain`、`kernel`）。所有业务跨模块边严格由高层指向低层；`TaskAccessPort` 为依赖倒置（接口在 `kernel/identity`，实现在 `task`，编译期只存在 `task → kernel/identity` 即 E-23），无 `kernel → task` 边；故 DAG。端口方法签名逐字引用 R3 注册表 §2.4/§2.2，不另起名。

| 边号 | 来源 → 目标 | 允许的接口 / 端口（R3 定稿名） | 理由 |
|---|---|---|---|
| E-01 | `task` → `guide` | `GuideQueryPort.getVersionWithTypes`、`findPublishedVersion`（只读） | 任务绑定已发布版本并锁定（RID-F2-02、BR-08；`需求/_src/02:124`） |
| E-02 | `annotation` → `task` | `TaskDocumentQueryPort.getTaskDocument`、`listSubmittedVersionIds`；`WorkflowPort.apply(tx, taskDocumentId, event, actor, payload?)`（E02/E03/E10/E15） | 文书读取与状态迁移唯一写入口（A-05；R3 §1 `DocEvent`） |
| E-03 | `annotation` → `guide` | `GuideQueryPort.getVersionWithTypes` | 类型来自所绑版本（BR-24、RID-F1-07；`需求/_src/02:92,168`） |
| E-04 | `adjudication` → `annotation` | `AnnotationQueryPort`（`getFormedPropositionSet`、`listSubmittedRelationVersions`、`listUniqueRelationSet`、`listPendingRemap`、`getFinalGraph`、`getWorkbenchOrComputedLayout`）；`AnnotationReadPort`（`collectPendingRelations`、`listRelationCandidates`）；`AnnotationResultPort`（`commitUniquePropositionSet`、`commitUniqueRelationSet`、`reviseUniquePropositionSet`、`buildFinalSnapshotSource`、`applyRelationRemediation`、`saveWorkbenchDiagram`），同一 `tx`。**注：`getRelationWorkspace` 属 `AdjudicationService`（I-2），不在本边** | 结果集归 `annotation`、过程归 `adjudication`（A-02/A-03；R3 §2.4） |
| E-05 | `adjudication` → `task` | `TaskDocumentQueryPort`（`getTaskDocument`、`lockTaskDocument`、`switchActivePropositionSet`、`switchActiveRelationSet`、`listSubmittedVersionIds`）；`WorkflowPort.apply`（E04–E08/E11/E12） | 锁行、候选版本、切集指针与状态迁移（R3 I-3/I-4/I-5） |
| E-06 | `adjudication` → `guide` | `GuideQueryPort.getVersionWithTypes` | 工作台只读展示绑定版本类型（RID-F1-07） |
| E-07 | `export` → `task` | `TaskDocumentQueryPort`（`getTaskDocument` 等读取任务/文书）；`WorkflowPort.apply(…,'TASK_EXPORTED',actor)` | 判定全部文书已裁定/已导出、导出后状态迁移（RID-F5-01/02） |
| E-08 | `export` → `annotation` | `AnnotationQueryPort`（`getFormedPropositionSet`、`listUniqueRelationSet`、`getFinalGraph`、`getWorkbenchOrComputedLayout`）——仅 `ResultQueryService.getFinalResult`（UC-15 只读）；`ExportService.export` 只读 `export_snapshots` 不读活表 | 只读结果查询经端口，不直读 `annotation` 表（RID-F5-08、R3 §2.3） |
| E-09 | `export` → `guide` | `GuideQueryPort.findPublishedVersion`/`getVersionWithTypes`（取指南版本号文本） | 导出记录与只读结果展示指南版本（RID-F5-04、BR-64） |
| E-10 | `teaching` → `guide` | `GuideQueryPort`（只读已发布版本与类型） | 组卷按已发布版本（RID-F6-03；`需求/_src/03:106`） |
| E-11 | `teaching` → `annotation` | `AnnotationQueryPort`（只读唯一集/最终图，去标注人标识） | “复用已裁定/已导出结果”作标准答案（RID-F6-04、D-07；`需求/_src/03:107`） |
| E-12 | `annotation` → `domain/proposition` | `OverlapPolicy`、区间/原句校验、`PropositionMappingPolicy.mapBySpan/recheckAfterRevision` | BR-23 不重叠、BR-21/22 区间、BR-84 映射（`用例/02:60-65`） |
| E-13 | `annotation` → `domain/relation` | `RelationValidator.validate(input{relations, propositions, guideline:GuidelineTypesDTO, stage:'F3', mode, options?:{maxDepth?}})`、`computeKey`、`detectDuplicates`、`detectJmConflicts`、`validateNestingAndLogic` | BR-37/39 结构规则，F3 提示级（RID-F3-14/15；`需求/_src/02:178-179`） |
| E-14 | `annotation` → `domain/diagram` | `DiagramConsistencyChecker.deriveRoles`（F3 失败仅降级 `WorkspaceWarning`，不阻断保存） | BR-87 角色推导提示（A-11；R3 §3.2） |
| E-15 | `adjudication` → `domain/relation` | `RelationValidator.validate`（F4 硬校验） | 关系结构硬校验（RID-F4-07/13；`需求/_src/03:32,38`） |
| E-16 | `adjudication` → `domain/diagram` | `DiagramConsistencyChecker.check/deriveRoles`（BR-87/空关系/图示唯一出口） | 谓词 ①–⑤ 与 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`（A-11；R3 §3.2） |
| E-17 | `adjudication` → `domain/granularity` | `computePropositionGranularity`（UC-11 主输入）、`computeRelationStructureGranularity`（UC-12 可选子指标） | 10% 差异度只提示不阻断（A-15；R3 §6.3） |
| E-18 | `teaching` → `domain/proposition` | `OverlapPolicy`、`PropositionMappingPolicy` | 标准答案/学生作答校验复用（BR-70/71/77） |
| E-19 | `teaching` → `domain/relation` | `RelationValidator`、`RelationKeyPolicy` | 教学关系判重/嵌套与生产同规则（BR-39/77） |
| E-20 | `teaching` → `domain/diagram` | `DiagramConsistencyChecker` | 教学图示与差异定位（RID-F6-08/10） |
| E-21 | `teaching` → `domain/granularity` | `computePropositionGranularity`/`computeRelationStructureGranularity` | 学生 vs 标准答案差异提示（A-15、BR-77） |
| E-22 | `guide` → `kernel/{files,identity,audit,tx,http}` | `FileService`、`PermissionService.assertGuideAdmin`、`AuditService.record`、`withTransaction`、`send`/`errors` | 指南文件解析、仅 admin（BR-01）、审计 `GUIDELINE`（RID-G-02） |
| E-23 | `task` → `kernel/{files,identity,audit,tx,http}` | `FileService`、`PermissionService`（账号级角色）、`AuditService.record`、`withTransaction`；**实现 `kernel/identity` 定义的 `TaskAccessPort`**（编译期 `task → kernel/identity`，运行期回调，依赖倒置） | 文书解析（`routes/documents.js:20`）、权限、审计 `MEMBER_PERMISSION`/`TASK_TERMINATE` |
| E-24 | `annotation` → `kernel/{identity,audit,tx,http}` | `PermissionService`、`AuditService.record`、`withTransaction` | 审计 `PROPOSITION_FINALIZE`（RID-G-02）、事务/幂等 |
| E-25 | `adjudication` → `kernel/{identity,audit,snapshot,tx,http,files}` | `PermissionService.assertCanAdjudicate(input)`、`AuditService.record/recordDeniedOutsideTx`、`SnapshotService.freeze(tx, source)`、`withTransaction`、`FileService`（专家附件） | 审计 `PROPOSITION/RELATION_ADJUDICATION`、`EXPERT_BACKFILL`；UC-12 提交事务内冻结快照（A-07） |
| E-26 | `export` → `kernel/{identity,audit,snapshot,tx,http,files}` | `PermissionService.assertCanExport`、`AuditService.record/recordOutsideTx`、`SnapshotService.findActiveByDocument(conn, taskDocumentId)`/`loadByUniqueRelationSet(conn, id)`、`withTransaction`、`FileService`（产物/受控下载） | 只读快照导出（BR-62/65）、审计 `EXPORT`/`RESULT_VIEW`、`/exports/:exportId/download` 受控下载 |
| E-27 | `teaching` → `kernel/{identity,audit,tx,http,files}`（P4 增 `notify`） | `PermissionService.assertTeachingAccess`、`AuditService.record`、`withTransaction`、`FileService` | 教学角色 + `class_id` 校验（D-12、RID-F6-09）、教学统计文件 |
| E-28 | `kernel/identity` → `users` repo | `UserRepository`（仅本子包可见） | `users` 表归 `kernel/identity` |
| E-29 | `kernel/audit` → `audit_logs` repo | `AuditRepo.append/appendDetached`（仅 INSERT/SELECT） | `audit_logs` 只增（RID-G-02） |
| E-30 | `kernel/snapshot` → `export_snapshots` repo | `SnapshotRepo.insert/findByUniqueRelationSet/findActiveByDocument` | 快照表归 `kernel/snapshot`（A-07） |
| E-31 | `kernel/tx` → `idempotency_records` repo | `IdempotencyStore.find(tx,{scope,scopeKey,idemKey})/save` + `withTransaction` | 幂等记录归 `kernel/tx`（A-13） |
| E-32 | `kernel/files` → 文件系统（无 DB 表） | `FileService`（解析/原件只读留存/产物存取/受控下载） | I-FILE-IN-01/02、I-EXPORT-PROD-01 |
| E-33 | 各 `modules/*/repo`、`kernel/*/repo` → MySQL | 仅本模块 service/子包可见的参数化 SQL（只收 `tx`/`conn`，不 commit/rollback，不返回业务码） | 数据访问层唯一写 SQL 处（R3 §2.6） |
| E-34 | `frontend/api/*` → 后端 REST+JSON | HTTPS；**无 `/api/v1`**，路径照抄 R3 §2.1；信封见 A-14 | 前后端契约（ADR-02/06） |
| E-35 | `kernel/identity` → 学校统一身份认证 | I-AUTH-01 适配器（只读身份与角色） | 外部依赖（`需求/_src/02:33`） |
| E-36 | `teaching` → 外部教学平台 | I-CLASS-01 适配器（只读班级/成员） | 外部依赖（`需求/_src/02:34`、D-14） |
| E-37 | `kernel/*` 与 `server/domain/*` → 无 | `kernel` 不依赖任何业务模块与 `domain`；`domain` 纯函数无 I/O；`kernel` 子包间仅允许复用 `kernel/http` 错误类型 | 内核与纯规则保持业务无关 |

### 2.3 kernel 子包、`server/domain` 共享规则与表归属

| 子包 / 规则 | 职责（定稿口径） | 对谁公开 | 表 / 存储归属 |
|---|---|---|---|
| `kernel/identity` | 认证（JWT + I-AUTH-01 适配器）、账号级角色/`teaching_role`/`can_export`、`PermissionService`（`assertCanAdjudicate(input): Promise<ServiceResult<PermissionGrant>>`、`assertTaskMember`、`assertCanExport`、`assertCanManageTask`、`assertGuideAdmin`、`assertTeachingAccess`）；**实现归属唯一口径：`PermissionService` 在 `kernel/identity`，经构造器注入 `TaskAccessPort`（`modules/task` 实现）读取 `task_documents`/`task_document_members` 做成员/独立性判定；kernel 不直读业务表** | 全部业务模块与 `api` 中间件 | `users`（附录 12；含 `can_export`） |
| `kernel/audit` | `AuditService.record(tx, event)`、`recordDeniedOutsideTx(pool, event)`、`recordOutsideTx(pool, event)`；9 类事件（`GUIDELINE`/`MEMBER_PERMISSION`/`TASK_TERMINATE`/`PROPOSITION_FINALIZE`/`PROPOSITION_ADJUDICATION`/`RELATION_ADJUDICATION`/`EXPERT_BACKFILL`/`EXPORT`/`RESULT_VIEW`）+ `ACCESS_DENIED`；`result` 4 值 `SUCCESS/FAILED/DENIED/REJECTED`；只追加 | 全部业务模块；管理员只读查询经 `api/admin` | `audit_logs`（附录 12） |
| `kernel/snapshot` | `SnapshotService.freeze(tx, source)` / `loadByUniqueRelationSet(conn, uniqueRelationSetId)` / `findActiveByDocument(conn, taskDocumentId)`：不可变记录、`UNIQUE(unique_relation_set_id)` 去重 `reused:true`、内容哈希、读取；不含业务字段装配（装配归 `AnnotationResultPort.buildFinalSnapshotSource`） | `adjudication`（freeze）、`export`（load/find）；其余模块不直接访问 | `export_snapshots`（主文 15） |
| `kernel/tx` | `withTransaction(fn)`（回调返回 `!ok` 或抛错一律 ROLLBACK）；`IdempotencyStore.find(tx,{scope,scopeKey,idemKey})`/`save`：`idempotency_records`（`scope VARCHAR(32)`、`scope_key VARCHAR(128)`、`idem_key VARCHAR(64)`、`UNIQUE(scope, scope_key, idem_key)`）；同 key 同 hash 重放 200 `code:0`/`bizCode:'OK'`/`data.replayed=true`；异 hash 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；失败/阻断不留记录；**find 先于状态/版本守卫**；乐观锁 `task_documents.version`/`adjudications.version` | 全部业务模块 | `idempotency_records`（附录 12） |
| `kernel/http` | 信封 `{code,bizCode,message,data,traceId}`；成功一律 HTTP 200 + `code:0` + `bizCode:'OK'`（`data.replayed` 区分新建/重放）；失败 `code=HTTP` + `bizCode`（总表见 R3 §3.1，`errors.js` 唯一映射源）；`authRequired` 401；traceId 中间件；参数校验 | 全部 `api` | 无 |
| `kernel/files` | 上传解析（PDF/DOCX/TXT，20MB，`unpdf`/`mammoth`）、原件只读留存与哈希、导出产物存储、受控下载（替代 `app.js:32` 静态 `/exports`） | `guide`/`task`/`adjudication`（专家附件）/`export`/`teaching` | 文件系统（无 DB 表） |
| `kernel/notify`（**P4 扩展**） | 站内通知（任务分配、裁定待办、专家回填超时、练习发布、临近截止、评阅完成），失败重试不阻塞（RID-G-03）；A-01 kernel 清单外增补，不改既有依赖方向 | P4 起 `task`/`adjudication`/`export`/`teaching` | `notifications`（P4 新增，不进本轮主文/附录清单） |
| `domain/proposition` | 纯函数：`OverlapPolicy`（BR-23，端点相接合法）、UTF-16 `[start,end)` 越界/原句一致校验、`PropositionMappingPolicy.mapBySpan(personal, unique)`/`recheckAfterRevision(oldUnique, newUnique, mappings)`（`PENDING_REMAP` 只进 `warnings`，不阻断 UC-12） | `annotation`、`teaching`（`adjudication` 经端口间接） | 无 |
| `domain/relation` | 纯函数：`RelationKeyPolicy`（S/A 有序源+目标+类型；J/M/I 元数+无序端点集+类型，BR-39）、`RelationValidator.validate`/`computeKey`/`detectDuplicates`/`detectJmConflicts`/`validateNestingAndLogic`（**仅结构**：类型/元数/嵌套/环/深度/端点/判重/JM；不查条目/理由/空关系/图示/角色）；F3 提示级、F4 硬校验 | `annotation`、`adjudication`、`teaching` | 无 |
| `domain/diagram` | 纯函数：`DiagramConsistencyChecker.check/deriveRoles`（BR-87 唯一出口；谓词 ①命题图元数=唯一命题数 ②关系图元数=唯一关系条数 ③边与端点一一对应无悬空 ④非空关系时无孤立且唯一根无环 ⑤显式空关系（`declareNoRelation=true` 且理由去空白≥10 字）豁免④仍校验①②③）；空关系/图示/角色类 bizCode（`VALIDATION_EMPTY_RELATION_NOT_DECLARED`/`VALIDATION_DIAGRAM_INCONSISTENT`/`VALIDATION_ROLE_GRAPH_INVALID`）唯一出口；`DiagramCheckReport` 字段见 R3 §3.2 | `annotation`（F3 降级告警）、`adjudication`（F4 硬阻断）、`teaching` | 无 |
| `domain/granularity` | 纯函数：`computePropositionGranularity`（UC-11 主输入，`R` 不参与时权重归一化为 `(w_b/(w_b+w_l), w_l/(w_b+w_l))`）、`computeRelationStructureGranularity`（UC-12 可选子指标）；`GranularityReport.blocking` 恒 `false`；只提示、不预选、不阻断、不进 `RelationValidator`/`DiagramConsistencyChecker`；参数 TBD-02 | `adjudication`、`teaching` | 无（可选缓存 `granularity_comparisons`，附录 B） |

**表归属速查（与 R3 注册表 §4.1/附录 A 一致）**：主文 15 张 = `task_documents`、`task_document_members`（`task`）；`annotation_versions`、`propositions`、`unique_proposition_sets`、`unique_propositions`、`relations`、`relation_endpoints`、`unique_relation_sets`、`unique_relations`、`unique_relation_endpoints`、`unique_proposition_revisions`（`annotation`）；`adjudications`、`adjudication_items`（`adjudication`）；`export_snapshots`（`kernel/snapshot`）。附录 12 张 = `users`（`kernel/identity`）；`guideline_versions`、`guideline_element_types`、`guideline_relation_types`（`guide`）；`documents`、`tasks`（`task`）；`proposition_mappings`、`diagram_layouts`（`annotation`）；`expert_referrals`（`adjudication`）；`exports`（`export`）；`audit_logs`（`kernel/audit`）；`idempotency_records`（`kernel/tx`）。可选 1 张 = `granularity_comparisons`（`domain/granularity` 缓存）。`teaching_practices_legacy` 只读遗留，P4 `teaching_*` 另列。完整 DDL 只在 R3 注册表 §4.2 与附录 B，本文不重复。

### 2.4 目标架构图（PlantUML 包图语义）

**图例**：虚线开箭头 `..>` 表示**依赖**，方向为“使用方 → 被依赖方”；箭头编号与 §2.2 边表 E-xx 一一对应；`cloud`/`storage`/`database` 表示外部系统、文件系统与数据库；`kernel` 与 `domain` 位于最底层，不依赖任何业务模块。若最终文档需 Mermaid 版，可由 §2.2 边表直接生成（`-.->` 表依赖，方向同上），正文以本 PlantUML 包图为准。

```plantuml
@startuml
skinparam packageStyle rectangle
left to right direction
title 图 1　LAAS 目标体系结构包图（虚线开箭头 = 依赖，指向被依赖方；编号对应 §2.2 边清单）
package "frontend/" as FE {
  [views] as V
  [components] as C
  [stores] as S
  [api] as A
  [domain/charIndex] as FD
}
package "server/modules" as MOD {
  [guide] as MG
  [task] as MT
  [annotation] as MAN
  [adjudication] as MAJ
  [export] as ME
  [teaching] as MTE
}
package "server/kernel" as KER {
  [identity] as KI
  [audit] as KA
  [snapshot] as KS
  [tx] as KT
  [http] as KH
  [files] as KF
}
package "server/domain" as DOM {
  [proposition] as DP
  [relation] as DR
  [diagram] as DD
  [granularity] as DG
}
package "repo（modules/*/repo + kernel/*/repo）" as REPO {
  [repositories] as RP
}
database "MySQL 8.0.16+\nargument_annotator" as DB
cloud "统一身份认证 I-AUTH-01" as IDP
cloud "外部教学平台 I-CLASS-01" as EDU
storage "文件系统\n原件只读/导出产物" as FS
V ..> C
V ..> S
S ..> A
C ..> FD
A ..> MOD : REST+JSON（E-34，无 /api/v1）
MT ..> MG : E-01
MAN ..> MT : E-02
MAN ..> MG : E-03
MAJ ..> MAN : E-04
MAJ ..> MT : E-05
MAJ ..> MG : E-06
ME ..> MT : E-07
ME ..> MAN : E-08
ME ..> MG : E-09
MTE ..> MG : E-10
MTE ..> MAN : E-11
MAN ..> DP : E-12
MAN ..> DR : E-13
MAN ..> DD : E-14
MAJ ..> DR : E-15
MAJ ..> DD : E-16
MAJ ..> DG : E-17
MTE ..> DP : E-18
MTE ..> DR : E-19
MTE ..> DD : E-20
MTE ..> DG : E-21
MG ..> KER : E-22
MT ..> KER : E-23
MAN ..> KER : E-24
MAJ ..> KER : E-25
ME ..> KER : E-26
MTE ..> KER : E-27
KI ..> RP : E-28 users
KA ..> RP : E-29 audit_logs
KS ..> RP : E-30 export_snapshots
KT ..> RP : E-31 idempotency_records
KF ..> FS : E-32
RP ..> DB : E-33
KI ..> IDP : E-35
MTE ..> EDU : E-36
@enduml
```

### 2.5 前端单文件拆分与节奏

现状：`frontend/index.html` 7405 行，Vue 3 CDN + axios，`setup()` 在 `:4384`、返回 300+ 符号（`:7340-7405`），视图按 `v-if="currentView === ..."` 切换（`:2928-3990`），后端静态托管（`app.js:40`、`docs/setup.md:92`）。

| 目标目录 | 内容 | 拆分阶段 |
|---|---|---|
| `frontend/src/api/` | `client.js`（token、401 跳转、traceId、解包 `{code,bizCode,message,data,traceId}`；路径无 `/api/v1`）+ `auth/guide/task/annotation/adjudication/export/teaching` 分模块客户端 | **P1**（零 UI 改动，最先拆） |
| `frontend/src/domain/` | `charIndex.js`（UTF-16 `[start,end)`）、`relationExpr.js`、`graphLayout.js` | **P1**（与 `server/domain/proposition` 共用测试向量） |
| `frontend/src/components/` | `SourceTextViewer`、`PropositionList`、`RelationEditor`、`ArgumentGraph`、`AdjudicationPanel`、`ExportDialog`、`AppShell` | **P2**（先标注工作台 UC-06～09，再裁定页 UC-10～12） |
| `frontend/src/stores/` | `session`（用户/权限/导航）、`annotate`、`adjudication`、`teaching`（Pinia） | **P2 起随组件抽，P4 收口** |
| `frontend/src/views/` | 指南管理、创建任务、已创建任务、我的任务、命题标注、关系标注、冲突裁定、导出/查阅、教师练习管理、学生练习、评阅与学情、管理（对应 SRS 3.1.1 视图表 `需求/_src/02:9-21`） | **P4** |

纪律：不做一次性重写；每阶段 `npm run build` 产物由后端托管（过渡期 `app.js:40` 并存旧 `frontend/index.html` 与 `frontend/dist`），每拆一视图附“行为对照清单”（路由/按钮/接口调用一致）作为验收。

---

## 3. ADR 定稿（8 条：主文 7 条 + 附录 1 条）

> **取舍**：正式文档主文放 **ADR-01～ADR-07**（覆盖评分项 2 的架构取舍：技术栈、模块化单体、任务/文书分离、四阶段状态机、结果集端口与共享规则、公共 kernel、分表自证）；**ADR-08（旧接口 410 与历史迁移）放附录 A**，与 §4 分期路线配套，避免主文被实施细节挤占“一条核心流程”；若主控希望主文含迁移决策，可把 ADR-08 上移为第 8 条，其余 7 条不动。原 Round 3 的“前后端契约与前端拆分”并入 ADR-02（前端目录/无 `/api/v1`/渐进拆分）与 ADR-06（响应信封）。

### ADR-01　保留 Express 4，不迁 Spring Boot
- **约束与目标**：D1 已定；现有后端 10 路由约 2900 行全部基于 Express（`server/package.json:23`、`README.md:36-43`）；目标为设计文档与代码一致、分期可落地。
- **备选（真实取舍）**：(A) 重写 Spring Boot，完全符合 SRS 原文但推倒全部后端、工期不可控；(B) 双栈并存，两套运行时/事务/鉴权/部署，边界更碎；(C) 保留 Express 模块化重构，用 `kernel/*` 与 lint 补工程约束。
- **决策**：选 C；技术栈口径统一为 Node 18+ / Express 4 / MySQL 8.0.16+ / Vue 3；分层、事务、幂等、校验、错误码、契约由 `kernel/{tx,http,identity}` 与 dependency-cruiser 补齐。
- **接受的代价**：无 Spring 声明式事务/Bean 校验，需自建 `kernel/tx`、`kernel/http`；团队维护自研约定；Node 并发需 cluster + 连接池调优（现状 `server/db.js:10` `connectionLimit:10`）。
- **如何检验**：部署清单仅 `npm start` + MySQL；dependency-cruiser 0 违规；SRS 三处技术栈条目已改并留痕。
- **关联 RID·BR 与代码证据**：改 `需求/_src/01_引言与总体描述.md:141`（2.4 约束 1）、`需求/_src/04_非功能与附录ABC.md:26`（3.4 技术栈行）、`需求/_src/02_功能需求_F1-F3.md:37`（I-DB-01 “JDBC”→ mysql2）；RID-G-08；代码 `server/package.json:14-29`、`server/app.js:1-80`。

### ADR-02　模块化单体与模块目录（含前端目录、无 `/api/v1`）
- **约束与目标**：单机部署（`需求/_src/01:146`）；现状边界失守：10 个路由文件全部 `require("../db")`、`routes/tasks.js:423-432` 与 `routes/users.js:139-145` 跨表删、`server/app.js:48-53` 三路由器叠挂 `/tasks`。
- **备选（真实取舍）**：(A) `routes/` 平铺只加 service，改动最小但任意 service 可 import 任意 DAO，边界无法强制；(B) 每模块微服务 + 独立库，可独立扩容但引入分布式事务/网关/运维，课程周期不可行；(C) 模块化单体 `modules/<m>/{api,service,domain,repo,index.js}` + `kernel/*` + `server/domain/*`，前端 `views/components/api/stores/domain(charIndex)` 渐进拆分。
- **决策**：选 C；§2.2 E-01～E-37 为唯一依赖边清单，图与表同源；跨模块只经对方 `index.js` 端口；`api` 不写 SQL、不开事务、不判业务；路由路径无 `/api/v1`（照抄 R3 §2.1，网关可另加）；前端按 §2.5 分期拆分。
- **接受的代价**：不能独立扩缩容/发布；单进程故障域；端口与 lint 规则需持续维护；`annotation` 聚合较重（12 张表）。
- **如何检验**：dependency-cruiser 0 违规且 E-01～E-37 与 §2.1 职责表逐条一致；P2 结束后 `modules/*/api` 无 SQL 字符串、单文件 <150 行；全稿 `grep "/api/v1"` 0 命中（R3 §2.1 无前缀）。
- **关联 RID·BR 与代码证据**：RID-G-01/04/08；评分标准“体系结构与模块划分”；`用例/06_追溯矩阵.md:115-136`、`需求/_src/04:90-96` 模块名；反例 `server/app.js:46-64`、`routes/annotations.js:29-52`、`routes/tasks.js:423-432`。

### ADR-03　任务/文书分离与独立数据池（D3）
- **约束与目标**：粒度“文书 × 指南版本 × 一组人员”（`用例/07:12`；`需求/_src/04:135,149`）；RID-F2-07/08 每份文书至少 1 标注、1 裁定且不得兼任（`需求/_src/02:129-130`）；现状 `tasks` 一表兼任任务与文书（`database/schema.sql:48-73`）、分配无文书维度（`:78-105`）、每任务仅 1 裁定人（`:101`、`routes/tasks.js:567`）。
- **备选（真实取舍）**：(A) 一表加 `document_id` 冗余列，改动小但数据池与任务仍耦合、多文书独立状态难表达；(B) `documents` + `tasks` + `task_documents` + `task_document_members`，清晰但需迁移与多一层 join。
- **决策**：选 B；`documents.source_hash UNIQUE`（BR-16 全局判重）；`tasks` 仅容器（`guideline_version_id`、专家开关、9 态投影缓存）；`task_documents` 持 `doc_state` 11 态、`current_round`、`active_unique_prop_set_id`/`active_unique_rel_set_id`、`version`；`task_document_members` 单表 + `UNIQUE(task_document_id, user_id)` 结构守 BR-50 + 生成列 `adjudicator_slot` 每文书恰 1 名裁定人（U-R3-01 推荐 A）；历史兼任保留 ANNOTATOR、丢弃 ADJUDICATOR 并记冲突报告（R3 §6.2）。
- **接受的代价**：迁移脚本与对账；查询多一层 join；前端“文档即任务”心智与接口改写；过渡期兼容视图与 `*_legacy` 只读。
- **如何检验**：迁移前后任务数/每任务标注与裁定人数/版本数对账相等；同任务挂 2 份文书各自独立分配与状态；同文书兼任被 DB 唯一键与 `TaskAccessPort` 双拒绝；分配冲突返回 403/409 且不删除历史版本（现状 `routes/tasks.js:303-322,522,586-612,607` 反例）。
- **关联 RID·BR 与代码证据**：RID-F2-07/08/11/17、RID-F2-03/06；BR-09/10/13/16/50；`database/schema.sql:48-105`、`routes/tasks.js:567,650-847`。

### ADR-04　四阶段状态机与 `WorkflowPort` 唯一写入口（D2 + D3）
- **约束与目标**：D2 四阶段（标注命题→裁定命题→标注关系→裁定关系）；D3 每文书独立状态；RID-F2-11 8 态与 D2 冲突（`需求/_src/02:133`、`用例/00:67`），8 态下 UC-12 前置“待关系裁定”不可达；现状多模块各自 `UPDATE tasks SET ...`（`routes/tasks.js:546,633,743`、`routes/annotations.js:250`、`routes/adjudications.js:125`）。
- **备选（真实取舍）**：(A) 任务 8 态 + 子阶段字段，不动需求但状态语义挤在一个字段；(B) 任务 9 态 + 文书 11 态 + 15 个 `DocEvent`，语义清晰但需同步改用例状态词与 D2 联动清单。
- **决策**：选 B（R3 §1 冻结枚举）：`TaskStatus` 9 态（`DRAFT/PENDING_ANNOTATION/ANNOTATING/PENDING_PROPOSITION_ADJUDICATION/RELATION_ANNOTATING/PENDING_RELATION_ADJUDICATION/ADJUDICATED/EXPORTED/TERMINATED`）；`DocState` 11 态（`task_documents.doc_state`，含 `PROP_ADJ_SUSPENDED`）；投影按阶段序取未终止文书最落后阶段（`PROPOSITION_ADJUDICATING`/`PROP_ADJ_SUSPENDED`→待命题裁定；`RELATION_ADJUDICATING`→待关系裁定）；唯一写入口 `WorkflowPort.apply(tx, taskDocumentId, event, actor, payload?)` 五参，返回 `{taskDocumentId, docStatus, taskStatus, docVersion}`；事件 E01–E15（`TASK_SUBMITTED`、`PROPOSITION_DRAFT_SAVED`、`PROPOSITION_FINALIZED`、`PROPOSITION_ADJUDICATION_OPENED`、`PROPOSITION_FINALIZE_REOPENED`、`PROPOSITION_FINALIZE_RELOCKED`、`PROPOSITION_ADJUDICATION_SUBMITTED`、`PROPOSITION_SET_REVISED`（payload `{setId}` 作第 5 参）、`RELATION_ANNOTATION_STARTED`、`RELATION_VERSION_SUBMITTED`、`RELATION_ADJUDICATION_OPENED`、`RELATION_ADJUDICATION_SUBMITTED`、`TASK_EXPORTED`、`TASK_TERMINATED`、`RELATION_DRAFT_SAVED`）；打开工作台只读不改态，首次保存草稿/提交才 `*_ADJUDICATION_OPENED`；命题裁定期间重开→`PROP_ADJ_SUSPENDED`，重锁→`PENDING_PROPOSITION_ADJUDICATION`；关系裁定阶段迟到版本 409 `CONFLICT_STATE_NOT_RELATION_ANNOTATING`。
- **接受的代价**：状态词/事件表须在 R2 迁移表、R3 DDL、R4 场景、前端 Badge、联动修订五处同时一致；投影缓存须同事务 rollup，任何绕过 `WorkflowPort` 的写状态都会导致任务列表失真。
- **如何检验**：状态机单测覆盖 11 态全部合法/非法迁移；静态检查其他模块无 `UPDATE tasks/task_documents`；UC-11/12 在“待裁定/裁定中”两态均可达；`DocEvent` 15 条每条的当前态→新态→守卫在 R2/R3/R4 同名；禁用旧事件名（如 `PROPOSITION_ANNOTATION_STARTED`）0 命中。
- **关联 RID·BR 与代码证据**：RID-F2-11/17、RID-F3-07/08/16/17、RID-F4-07/08/09；BR-12/33/45/49；`用例/00_编写规范与术语约定.md:67`、`需求/_src/02:133,172,180`、`03:32-34`。

### ADR-05　结果集归 `annotation`，`adjudication` 经 `AnnotationResultPort` 同事务落库；共享 `domain` 为唯一规则源
- **约束与目标**：D2 下关系基线=唯一命题集，唯一集不变量（不重叠/区间/判重/映射/修订）必须单点维护；BR-82/84/87；现状 `routes/adjudications.js:113-119` 在裁定事务内调 `utils/finalVersion.js` 直写最终版并回写 `tasks`，`parseRelationValue` 不支持嵌套端点（`utils/finalVersion.js:22-36`）。
- **备选（真实取舍）**：(A) `FinalSetBuilder` 归 `adjudication` 直接写 `unique_*` 表，少一次端口调用但 `adjudication ↔ annotation` 双写口径、规则变化改两处；(B) 过程归 `adjudication`、结果集归 `annotation` 经端口同事务写，规则放共享 `domain`，多一层端口但边界与规则单一。
- **决策**：选 B（R3 §2.4）：`AnnotationResultPort` 六方法（`commitUniquePropositionSet`、`commitUniqueRelationSet`、`reviseUniquePropositionSet`、`buildFinalSnapshotSource`、`applyRelationRemediation`、`saveWorkbenchDiagram`），`FinalSetBuilder` 为 `annotation` 内部实现；`adjudication` 只写 `adjudications`/`adjudication_items`/`expert_referrals`；`PropositionSet`/`RelationSet` 聚合驻留 `modules/annotation/domain` 并只经端口暴露；共享 `server/domain` 只放无状态纯规则：`RelationValidator` 仅结构、`AdjudicationService.validateItems`（私有）管条目全覆盖/理由≥10 字/动作合法性、空关系/图示/角色唯一归 `DiagramConsistencyChecker.check`；BR-82 修订经 `reviseUniquePropositionSet` + `unique_proposition_revisions`（旧集 `SUPERSEDED` 只读、个人 `relation_endpoints` 不改写），清零经 `saveRelationDecisions` 的 `RESOLVE_RELABEL`/`REJECT` → `applyRelationRemediation`；阻断集 `{PENDING_RELABEL, PENDING_TIE, PENDING_EXPERT}`，`PENDING_REMAP` 仅 `WorkspaceWarning` 不阻断（A-06）。
- **接受的代价**：提交编排跨模块传 `tx`；`annotation` 同时拥有 12 张表与 3 个端口，模块较重；修订反查受影响关系依赖 `relation_endpoints.proposition_id` 索引与映射表。
- **如何检验**：`modules/adjudication` 源码零直写 `unique_*`/`propositions`/`relations`/`annotation_versions`（含 `annotation` 深层路径 import）；提交失败整体回滚无半成品唯一集/快照；BR-82 四步推演（修订→409 阻断→`RESOLVE_RELABEL` 清零→提交成功）无 FK 冲突；单版本裁定可走通（BR-45/49）；`validateDecisions` 0 命中。
- **关联 RID·BR 与代码证据**：RID-F4-05～14、RID-F3-09/11/17；BR-37/39/82/83/84/87；`routes/adjudications.js:10-141`、`utils/finalVersion.js:122-399`、`需求/_src/03:30-38`。

### ADR-06　公共 kernel：两层权限、9 类审计、幂等、只读快照与统一信封
- **约束与目标**：RID-G-01 每请求服务端校验身份/角色/归属并记审计；RID-G-02 9 类审计事件；RID-G-04 幂等+乐观锁；RID-F5-02 导出前只读快照（`需求/_src/04:63-66`；`03:65`）；现状多数路由仅 `authRequired`（`app.js:46-64`）、审计仅 3 处（`routes/admin.js:94,206`、`routes/tasks.js:446`）、无幂等/版本号/快照（`routes/exports.js:569-594` 读活数据、`app.js:32` 静态 `/exports` 无鉴权）。
- **备选（真实取舍）**：(A) 各模块自实现，短期快但权限/审计/幂等口径必然漂移；(B) 全放 URL 级全局中间件，管不了资源归属与事务内复检；(C) 下沉 `kernel/*`，路由挂载 + 服务显式调用，前期多写端口但横切唯一实现。
- **决策**：选 C：① 权限两层——`kernel/identity.PermissionService`（`assertCanAdjudicate(input): Promise<ServiceResult<PermissionGrant>>`、`assertCanExport`、`assertGuideAdmin`、`assertTeachingAccess` 等，账号级角色/`teaching_role`/`can_export` + 策略组合，**不读业务表**）+ 构造注入的 `TaskAccessPort.check(userId, taskDocumentId, action): Promise<AccessDecision>`（`modules/task` 实现，读 `task_documents`/`task_document_members`，接口归 kernel 定义、运行期回调、编译期 `task → kernel/identity` 依赖倒置）；② 审计 `AuditService.record(tx,event)` 同事务、`recordDeniedOutsideTx`/`recordOutsideTx` 独立连接；`result` 4 值含 `REJECTED`；③ 幂等 `kernel/tx`：`withTransaction` + `IdempotencyStore.find(tx,{scope,scopeKey,idemKey})/save`（`idempotency_records` 32/128/64；**find 先于状态/版本守卫**；同 key 同 hash 重放 200 `replayed:true`；异 hash 409；失败/阻断不留记录）；乐观锁 `task_documents.version`/`adjudications.version`；④ 快照 `kernel/snapshot.SnapshotService.freeze(tx, source)`/`loadByUniqueRelationSet(conn, id)`/`findActiveByDocument(conn, taskDocumentId)`，UC-12 提交事务内冻结、`UNIQUE(unique_relation_set_id)`、`reused:true`；任务级导出聚合 `exports.manifest_json.snapshot_ids[]`；`/exports` 静态目录下线改 `GET /exports/:exportId/download`；⑤ 信封 `{code,bizCode,message,data,traceId}`，成功 HTTP 200 `code:0` `bizCode:'OK'`，失败 `code=HTTP`+`bizCode`（唯一总表见 R3 §3.1）。
- **接受的代价**：kernel 接口变更影响面大；无 ORM 需显式传 `tx`；幂等表与快照表存储/清理策略（保留期 TBD-04）；权限收紧可能误伤候选列表等既有接口（`routes/users.js:11`）。
- **如何检验**：越权直访 100% 403 且 `audit_logs` 有 `ACCESS_DENIED/DENIED`；9 类事件可查字段完整；同幂等键重放返回首次结果、并发双提交仅 1 条生效；未裁定/部分文书未裁定导出 409 `CONFLICT_EXPORT_TASK_NOT_READY`；重复导出 `snapshot_id` 相同且 `exports` 仅增；未授权下载 403；`grep "/api/v1"` 0 命中。
- **关联 RID·BR 与代码证据**：RID-G-01/02/04、RID-F5-02/07/08；BR-62/64/65；`server/middleware/auth.js:13-61`、`server/app.js:27,32,46-64`、`routes/exports.js:559-717`、`routes/admin.js:94,206`。

### ADR-07　结果集物理分表，而非单一结果容器表（自证取舍）
- **约束与目标**：BR-83 端点须引用版本内记录 ID；BR-39 判重键；每文书至多一个 `FORMED` 唯一命题集/唯一关系集；D-12 生产/教学数据严格隔离（`用例/07:7`；`需求/_src/04:36`）；现状 `relations.endpoints JSON`（`database/schema.sql:170-183`）无法承载关系节点端点与判重键（`utils/finalVersion.js:22-36`）；交付要求主文 12–18 张核心表（R3 定稿主文 15 + 附录 12 + 可选 1）。
- **备选（真实取舍）**：(A) 单一结果容器表 `set_type` 判别六类结果（个人命题/唯一命题/个人关系/唯一关系/标准答案/学生作答）+ 服务层守唯一性：表少，但唯一集端点只能做弱校验（跨行约束 DB 不可表达）、六套生命周期挤一列、生产与教学混存有泄漏面；(B) 生产物理分表（个人 `annotation_versions`+`propositions`、`relations`+`relation_endpoints`；唯一集 `unique_proposition_sets`+`unique_propositions`、`unique_relation_sets`+`unique_relations`+`unique_relation_endpoints`、`unique_proposition_revisions`）+ 共享 `domain` 统一抽象；(C) 每结果集一份 JSON 快照：无 FK/唯一键/部分索引，不可审计，否决。
- **决策**：选 B。自证理由：① 分表让 `relation_endpoints.proposition_id` 复合 FK 真实指向 `unique_propositions(id)`、`unique_relation_endpoints` 复合 FK 指向同一基线集，BR-83/BR-82 修订与重绑可执行；统一容器只能靠服务层弱校验，修订/清零路径会断；② `formed_flag` 生成列唯一索引在 DB 层保证每文书至多一个 `FORMED`（`status='FORMED'` 自动得 1，R3 §4.2），比服务层守唯一可靠；③ 个人版（`DRAFT/FROZEN/SUBMITTED/SUPERSEDED`）与唯一集（`FORMED/SUPERSEDED`）生命周期与 CHECK 不同，分表避免六套状态挤一列；④ 教学 P4 独立 `teaching_*` 表直接满足 D-12，统一容器混存会引入跨域泄漏面；⑤ 代价（同构关系/端点两套 DAO）由共享 `domain` 规则单写 + 共享装配函数抵消，表数不是评分项。
- **接受的代价**：两套同构 DAO 需共享装配函数；`active_dedup_key`/`formed_flag` 生成列与 CHECK 依赖 MySQL 8.0.16+（部署版本待核实）；旧 `relations.endpoints` 需迁移拆端点，无法解析者标 `PENDING_RELABEL, status_reason='LEGACY_MIGRATION'`。
- **如何检验**：复合 FK 与唯一键在测试库生效；每文书至多一个 `FORMED` 唯一集（并发插入冲突测试）；同键并发写被 `active_dedup_key` 唯一索引拒绝；生产表零教学行；MySQL 8.0.16+ 实跑 DDL 通过并留执行记录。
- **关联 RID·BR 与代码证据**：BR-16/37/39/56/82/83；RID-F4-05/07/08/13、RID-F6-01；`database/schema.sql:170-183`、`utils/finalVersion.js:22-36`、`用例/02:60-65`。

### ADR-08（附录 A）　旧接口 410 与历史数据迁移
- **约束与目标**：旧 `POST /tasks/:id/adjudicate` 一次调用混装命题/关系两阶段与 `version/reject/relabel/expert` 四模式（`routes/adjudications.js:10-95`）；旧 `:id` 是任务而 D3 资源是 `(taskId, documentId)`；`utils/finalVersion.js:132,347-352` 每次新插 `final` 且把裁定人写成 `annotator_id`、不认嵌套；旧决策无理由不满足 BR-52 理由≥10 字；迁移须可回滚、可对账（R3 §6.1/§6.2）。
- **备选（真实取舍）**：(A) 保留旧接口业务适配器把旧请求映射为新流程，兼容旧客户端但无法无损表达两阶段/多文书，且会复制一套过渡规则；(B) 旧接口 P2 起 410、P3 删除；数据迁移按 R3 §6.2 全量映射 + `*_legacy` 只读。
- **决策**：选 B：旧接口 410 `GONE_USE_PHASED_ADJUDICATION`（`data.replacementEndpoints` 列新路径）；`POST /exports` 410 `GONE_USE_TASK_EXPORT_API`；`POST/DELETE /labels` 410 `GONE_LABELS_MANAGED_BY_GUIDE`；旧任务级分配 410 `GONE_TASK_LEVEL_ASSIGNMENT`；旧 `decisions_json` 整份存 `adjudications.legacy_decisions_json` 只读（无理由不伪造进 `adjudication_items`）；旧 `annotation_versions(status='final')` 内容迁 `unique_*`+`export_snapshots`（`legacy:true, legacyFinalVersionId`），旧行归档 `annotation_versions_legacy` 只读、不允许续裁/重开；旧 `labels` 10 行 → v1.2 `guideline_element_types` 种子。
- **接受的代价**：旧客户端/旧前端失效（P2 同步改 `frontend/src/api` 客户端）；无法解析的旧关系只能 `PENDING_RELABEL` 或归档 `relations_legacy`；迁移脚本复杂、需对账与实跑验证。
- **如何检验**：迁移脚本幂等执行 2 次结果一致；任务数/文书数/成员数/版本数/唯一集/快照行数对账通过；旧接口 410 且不产生任何行；回滚开关切回旧路由后旧流程可用。
- **关联 RID·BR 与代码证据**：RID-F5-01/02、RID-F2-07/11；BR-16/52/62/64；`routes/adjudications.js:10-141`、`routes/exports.js:559-717`、`database/schema.sql:59,110-123,188-221`。

---

## 4. 分期改造路线与迁移对齐（P1–P4）

| 阶段 | 目标 | 改动范围（按 R3 注册表与迁移表） | 可运行验收标志 | 风险与回滚 |
|---|---|---|---|---|
| **P1 基线、契约、全量目标表结构与迁移** | 把“可迁移地基”一次建全：目标表结构（含 `unique_*`、`unique_proposition_revisions`、`export_snapshots`、`adjudications`/`adjudication_items`）与旧数据全量映射；`kernel/{http,tx,identity}` 骨架；前端 `api/`+`domain/charIndex` | MySQL 8.0.16+ 按 R3 执行序建表：前置（`users`+`can_export`、`guideline_versions`、`guideline_element_types`、`guideline_relation_types`、`documents`、`tasks`）→ 主文 15 张 → 其余 7 张（`proposition_mappings`、`diagram_layouts`、`expert_referrals`、`exports`、`audit_logs`、`idempotency_records` 等）+ 可选缓存；迁移按 R3 §6.2：`tasks` 1:1:1 拆 `documents`+`tasks`+`task_documents`；`task_assignees`/`task_adjudicators`→`task_document_members`；`labels`→v1.2 `guideline_element_types`+`labels_legacy`；旧 `annotation_versions` 拆 `stage='PROPOSITION'/'RELATION'`；旧 final 生成 `unique_*`（`FORMED`）+`export_snapshots`；旧 `relations.endpoints JSON` 解析进 `relations`+`relation_endpoints`（`dedup_key` 重算）；旧 `adjudications`→`adjudications`+`legacy_decisions_json`；旧 `exports` 回填 `snapshot_id`/`guideline_version_id`/`manifest_json`；`teaching_practices`→`teaching_practices_legacy`；`audit_logs` 映射；旧路由保留经 `*_legacy` 只读 | DDL 在 MySQL 8.0.16+ 实跑通过并留执行记录；迁移脚本幂等 2 次一致；任务/文书/成员/版本/唯一集/快照对账全等；UTF-16 索引抽样 100% 一致（`需求/_src/04:17`）；v1.2 `PUBLISHED` 且新任务可绑定；现有路由 smoke 通过；信封含 `traceId`、成功 `code:0` `bizCode:'OK'` | 风险：迁移丢数/旧 final 无法解析/旧关系端点映射失败。回滚：迁移前全量 `mysqldump`；`*_legacy` 只读 + 特性开关切回旧路由；旧列 P2 验收前不删 |
| **P2 四阶段状态机、服务层、端口与规则 domain** | 业务规则从路由抽到 `modules/*/service`；落地 A-02/A-05/A-06：状态机与 `WorkflowPort`、`AnnotationResultPort`、`unique_proposition_revisions` 修订与重绑清零、共享 `domain/*`；旧接口起 410；前端拆标注/裁定组件 | `modules/{guide,task,annotation,adjudication}` 服务与 6 端口（`TaskAccessPort`、`TaskDocumentQueryPort`、`WorkflowPort`、`AnnotationQueryPort`、`AnnotationReadPort`、`AnnotationResultPort`）；15 个 `DocEvent`；`kernel/tx` 幂等与乐观锁；`domain/{proposition,relation,diagram,granularity}`；`reviseUniquePropositionSet` + `RESOLVE_RELABEL/REJECT`；`PendingBlockChecker.collect(conn, taskDocumentId, roundNo)`；旧 `POST /tasks/:id/adjudicate` 等 410；`frontend/src/components`（标注工作台+裁定面板）、`stores` 初版 | UC-06→UC-11→UC-08→UC-12 端到端可运行；单版本裁定、嵌套端点、J/M 二选一、修订 4 步（修订→409 `CONFLICT_PENDING_ITEMS`→`RESOLVE_RELABEL` 清零→提交成功）实跑无 FK 冲突；幂等并发仅 1 条生效；迟到版本 409 `CONFLICT_STATE_NOT_RELATION_ANNOTATING`；dependency-cruiser 0 违规；`modules/*/api` 无 SQL | 风险：状态词/事件名遗漏、`annotation` 12 表体量、性能（关系提交 ≤2s、图示首帧 ≤3s，`需求/_src/04:11-12`）。回滚：按文书粒度灰度开关切回旧流程；旧表保留至 P2 验收；状态迁移脚本可逆 |
| **P3 权限、审计、快照导出收口与旧码清理** | 全端点服务端权限；9 类审计 + `ACCESS_DENIED`/`REJECTED`；导出只读快照/任务级 manifest/重复导出复用；`/exports` 受控下载；旧码与 `utils/finalVersion.js` 删除；CORS 白名单；PNG/JPG 栅格化 | `kernel/{identity,audit,snapshot,files}` 全量（`PermissionService` + `TaskAccessPort`；`SnapshotService`；`FileService`）；`modules/export`（`ExportService.export/listExports/download`、`ResultQueryService.getFinalResult`）；`app.js:32` 静态 `/exports` 下线；`PUT /admin/users/:id/can-export` 写 `users.can_export`；P3 删除旧 `routes/adjudications.js`、旧 `utils/finalVersion.js` 与全部 410 路由；PNG/JPG：服务端由快照 SVG 栅格化（`sharp`/`resvg` 选型 TBD，P3 压测验证；不达标降级前端 canvas + 服务端快照哈希校验并在验收注明降级） | 越权直访 100% 403 且有 `ACCESS_DENIED` 审计；9 类事件可查；未裁定/部分文书未裁定导出 409 `CONFLICT_EXPORT_TASK_NOT_READY`；重复导出 `snapshot_id` 相同、`exports` 仅增；未授权下载 403；100 条 UTF-16 抽样前后端全等；CORS 非 `*`；PNG/JPG 通过或降级记录 | 风险：权限收紧误伤既有角色/候选列表、审计失败事务策略（I-LOG-01 不吞异常）、栅格化库性能/中文字体。回滚：权限先审计模式（只记录不拒绝）再切强制；`/exports` 受控下载保留旧路径开关一个迭代；PNG/JPG 可单独回退 SVG+前端渲染 |
| **P4 教学支持与前端收口** | `teaching` 全量；`teaching_*` 独立表；`kernel/notify`+`notifications`（A-01 清单外 P4 扩展）；前端 `views/stores` 收口为 Vite 构建产物 | `modules/teaching` + `teaching_*` 同构物理隔离表（由 `teaching_practices_legacy` 迁入）；`kernel/notify` + `notifications`；教学统计 CSV/PDF；`frontend/src/views/*`、`stores/*`，`npm run build` 产物 `frontend/dist` 由后端托管（`app.js:40` 过渡期并存） | UC-16～18 主流程与异常（跨班隔离、超时/断网草稿、重复提交、复评双轨、统计口径）通过；生产表零教学行；`frontend/index.html` 不再为唯一源码；通知失败不阻塞主流程 | 风险：教学需求面大且含 TBD（TBD-02/03，`需求/_src/04:214-215`）、前端拆分回归。回滚：`teaching` 独立模块与表可整体关闭；旧单文件入口保留一个发布周期 |

依赖：P1 → P2 → P3 串行（P3 审计/快照依赖 P2 服务层与端口）；P4 教学后端可与 P3 并行（只依赖 `guide`、`annotation` 只读端口与 kernel），前端 `views` 收口放最后。

---

## 5. 最终风险与最薄弱假设；需用户/甲方确认

**最终风险与最薄弱假设（3 条）**
1. **MySQL 8.0.16+ 依赖**：`CHECK` 与 STORED 生成列（`formed_flag`、`active_dedup_key`、`adjudicator_slot`）自 8.0.16 起强制，复合 FK 依赖 InnoDB 行为；现状 `database/schema.sql:4` 写“8.0+ / 5.7+”，实际部署版本**待核实**。若为 5.7，DB 兜底（每文书至多一个 `FORMED`、同键唯一、理由≥10 字、兼任唯一）全部退化为应用层校验。缓解：P1 首日实跑 DDL 并记录版本；若 5.7 则升级或补“应用层校验清单 + 并发测试”。
2. **旧数据迁移复杂度**：旧 `annotation_versions(status='final')` 含 `relations.endpoints JSON` 需自底向上解析、旧 `adjudications.decisions_json` 无理由不能进 `adjudication_items`、旧关系端点无法映射者只能 `PENDING_RELABEL`/归档；真实库数据量**待核实**（`docs/setup.md:17-18` 初始化脚本不含演示数据）。若历史数据复杂，P1 工期与回滚风险上升，`*_legacy` 只读数据不可续裁/重开。
3. **`annotation` 模块体量**：`annotation` 同时拥有 12 张表、3 个端口、内部聚合 `PropositionSet`/`RelationSet` 与 `FinalSetBuilder`，是全系统最重模块；若后续把聚合上移到 `server/domain`，`adjudication` 会出现绕过 `AnnotationResultPort` 的第二入口，E-04 与 ADR-05 需返工。定稿口径：聚合驻留 `modules/annotation/domain`，`server/domain` 只放无状态纯规则，dependency-cruiser 禁止 `modules/adjudication → modules/annotation/domain` 深层 import。

**需用户/甲方确认（≤2，附推荐）**
1. **`U-R3-01` 每份文书裁定人数**：推荐 **A 每文书恰 1 名**（`adjudicator_slot` 唯一键；与现状 `database/schema.sql:101`、`routes/tasks.js:567`、UC-11/12 单主参与者一致；选 B 需去唯一键、改 `adjudications UNIQUE(task_document_id, stage, round_no)` 含 `adjudicator_id`，并补会签/终裁规则，`PermissionService` 与 ADR-04 状态机均需改）。
2. **`U-R3-02` 需求基线四项改写**（`PENDING_REMAP` 不阻断 UC-12、关系裁定中修订唯一命题集作为 `PENDING_RELABEL` 唯一正常触发、空关系显式声明豁免 BR-56/87 孤立与角色检查、`relations.status` 增 `REJECTED`）：推荐 **A 一并改写并登记联动清单**；选 B 则待重标在主流程无产生源、合法空关系永远 422。
> `U-R3-03`（10% 默认参数）随 R3 推荐 A 冻结；PNG/JPG 栅格化选型为 P3 技术 TBD，不提交甲方。
