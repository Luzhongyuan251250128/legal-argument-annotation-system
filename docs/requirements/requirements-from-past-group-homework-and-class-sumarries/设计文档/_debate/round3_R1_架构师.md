# Round 3 · R1 架构师最终定稿：体系结构、依赖边、ADR 与分期路线

> 角色：R1 架构师（评分项 1“体系结构与模块划分”、评分项 2“架构选择与理由”）。
> 依据：`round2.5_arbitration_draft.md`（A-01～A-18）、`round0_brief.md`（D1–D4、v1.2、10% 实现）、四份 Round 1/2 草案。表名、状态词、端口名严格从仲裁（A-03/A-04/A-05/A-07/A-09/A-13/A-17）；旧表名一律作废。`routes/*.js`、`app.js`、`schema.sql`、`frontend/index.html` 指仓库 `legal-argument-annotation-system`；`需求/_src/*` 指 SRS v1.1 源文件。

---

## 1. 对仲裁 A-01～A-18 的表态

| 编号 | 表态 | 一句话理由 | 对自身产物的具体影响 |
|---|---|---|---|
| A-01 | **有条件接受** | 接受模块化单体、目录与分层；但链式写法 `kernel/domain ← guide ← task ← annotation ← adjudication ← export` 易被误读为 `export → adjudication`，且未列全 R4 Round 2 O-10 指出的跨模块边与“所有模块 → kernel/domain”边；条件：以 §2.2 的 E-01～E-32 边清单为唯一真源，图与职责表由同一清单生成，`export` 不依赖 `adjudication`/`annotation` | §2.1“允许调用”列逐条对应 §2.2 E 编号；§2.4 Mermaid 只画 E-01～E-32；ADR-02 增依赖检查规则；CI dependency-cruiser 按边清单配置 |
| A-02 | 接受 | 过程归 `adjudication`、结果集归 `annotation`，与 R1 Round 1/2 一致且无环 | 职责表 `adjudication` 禁止写 11 张结果集表；`AnnotationResultPort` 四个方法写入 E-04；ADR-05 定稿 |
| A-03 | 接受 | 物理分表从 R3，`annotation_sets` 仅作 `domain` 抽象不建表；教学 P4 独立 `teaching_*` | §4.2 全部改用分表名；`annotation` 归属 11 张表；ADR-07 引用仲裁理由 |
| A-04 | 接受 | 端点表消除 `relations.endpoints` JSON；个人关系版本 `proposition_id` 改指 `unique_propositions(id)` 复合 FK，修复 Round 2 O-01 | `annotation` 表清单含 `relation_endpoints`/`unique_relation_endpoints`；§4.2 `relations` 改造说明；ADR-07 证据 |
| A-05 | 接受 | 任务 9 态、文书 11 态、投影规则与 `task.WorkflowPort.apply` 唯一写入口 | 职责表 `task` 增状态机；§4.2 `tasks`/`task_documents`；ADR-04 定稿；P2 验收 |
| A-06 | 接受 | 阻断集合 `{PENDING_RELABEL, PENDING_TIE, PENDING_EXPERT}`；修订唯一命题集保 BR-82；`PENDING_REMAP` 不阻断；`relations.status` + `active_dedup_key` 生成列 | `annotation` 表清单与 ADR-05/07；P2 验收增“修订→待重标→清零”；风险 §5 |
| A-07 | 接受 | `SnapshotService` 归 `kernel/snapshot`，冻结在 UC-12 提交事务内、每文书一份、任务级导出聚合 manifest、`/exports` 静态目录下线 | kernel 表与 E-23/E-24；职责表 `export`；P3 验收；ADR-06 |
| A-08 | 接受 | 单表 `task_document_members` + `adjudicator_slot` 每文书 1 名裁定人；权限拆 `kernel/identity.PermissionService`（账号级）+ `task.AccessPort`（成员/独立性/归属） | 职责表 `task`/kernel 表；E-02/E-05/E-07；ADR-03/06；§4.2 成员表迁移 |
| A-09 | 接受 | `guideline_versions` 四状态 + `guideline_element_types` + `guideline_relation_types`；`labels` → `labels_legacy` 只读；v1.2 默认 | 职责表 `guide` 表清单；§4.2 `labels` 处置；ADR-07 关联证据；§4.4 联动清单 |
| A-10 | **有条件接受** | 接受 `RelationValidator`/`RelationKeyPolicy`/`DiagramConsistencyChecker`/`PropositionMappingPolicy`/`OverlapPolicy` 放共享 `server/domain`；条件：`PropositionSet`/`RelationSet` 聚合驻留 `modules/annotation/domain`，只经 `AnnotationResultPort`/`AnnotationQueryPort` 对外——否则 `adjudication` 可绕过端口直接 import 聚合，与 A-02“只写自己的表”形成第二入口，E-04 失去意义（证据：A-02、A-17“`FinalSetBuilder` 为 annotation 内部实现”、R2:26-31） | §2.3 `server/domain` 只列无状态纯规则，聚合列入 §2.1 注；dependency-cruiser 禁 `modules/adjudication → modules/annotation/domain` 深层路径；ADR-05 |
| A-11 | 接受 | `DiagramConsistencyChecker` 为 BR-87 唯一出口，谓词 ①–⑤ 与空关系声明豁免可执行 | `domain/diagram` 职责；ADR-05/07；P2 验收；BR-56/RID-F4-07 联动修订 |
| A-12 | 接受 | 专家不建账号/角色，独立 `expert_referrals`，超时只 `SUSPENDED` | 职责表 `adjudication` 表清单；ADR-04；§4.2 `adjudications` 拆分 |
| A-13 | 接受 | `idempotency_records` 独立表归 `kernel/tx`，同 key 同 hash 重放、异 hash 409、失败回滚不留记录 | kernel 表与 E-29；ADR-06；P2/P3 验收 |
| A-14 | 接受 | 信封 `{code,bizCode,message,data,traceId}`，成功 HTTP 200 + `code:0`；`kernel/http/errors.js` 唯一映射源 | kernel/http 职责；ADR-02/06；P1/P3 三步迁移验收 |
| A-15 | 接受 | 10% 差异度放 `domain/granularity` 纯函数，主输入 UC-11，只提示不阻断 | `domain/granularity` 职责；E-15/E-19；P2 验收 |
| A-16 | 接受 | 旧 `POST /tasks/:id/adjudicate` P2 起 410、P3 删除；迁移 1:1:1 与 legacy 只读 | §4.1 路由表、§4.3 P2/P3；ADR-08 定稿 |
| A-17 | 接受 | R3 接口签名为唯一注册表，`operatorId` 统一语义，资源 `(taskId, documentId)` | §2.2“允许的接口/端口”列与 ADR 全部使用 R3 命名；不再出现自造名 |
| A-18 | 接受 | TC 注册表由 R4 维护，接口表只写 RID/BR+bizCode | §3 各 ADR“检验”写 RID/BR+可运行标志；§4.3 验收不预写未注册 TC 号 |

> 仅 A-01、A-10 为“有条件接受”，均不改变仲裁结论（A-01 是补全边清单，A-10 是明确聚合驻留位置）；其余 16 条全部接受，无反对项。

---

## 2. 架构定稿（可直接进最终设计文档）

### 2.1 目标分层与模块职责表

分层：前端视图层 `frontend/` → REST 接口层 `modules/*/api`（薄控制器：取参、鉴权挂载、响应映射，不写 SQL/不开事务/不做业务判断）→ 应用服务层 `modules/*`（六业务模块 + `kernel/*` + `server/domain/*`）→ 数据访问层 `modules/*/repo` 与 `kernel/*/repo`（唯一出现 SQL 处）→ MySQL 8（单库，表所有权见下表）。

| 模块 | 职责 | 负责需求（F / UC） | 允许调用（其他模块端口，边号见 §2.2） | 禁止事项 | 对应现有 `routes/*.js` | 归属表 |
|---|---|---|---|---|---|---|
| `guide` | 指南版本导入/解析/人工校正/发布锁定/停用；维护 `guideline_element_types`（GM/SM/GF/SF 及子类，IS/Non `annotation_enabled=0`）与 `guideline_relation_types`（S/A/J/M/I，元数/有序性）；按版本只读类型目录；默认 v1.2，`notes` 记录 v1.2 裁决依据 | F1；UC-01、UC-02；RID-F1-01～12；BR-01～08 | 无业务模块（仅 kernel 与 repo） | 调用其他 5 个业务模块；修改 PUBLISHED 版本；运行时增删类型；写 `tasks.labels_json` | `routes/labels.js:9,35,50`（GET/POST `/labels`、DELETE `/labels/:code`，POST/DELETE 下线）；`routes/tasks.js:134`（`/:id/labels` 过渡读 `labels_json`，改读绑定版本） | `guideline_versions`、`guideline_element_types`、`guideline_relation_types`、`labels_legacy`（只读遗留） |
| `task` | 独立数据池 `documents`（导入/解析/理由区间提取校正/哈希查重）；任务容器 `tasks`（`guideline_version_id`、案例信息、专家开关、状态投影缓存）；`task_documents`（每文书独立状态与版本）；`task_document_members`（单表、每文书 1 名裁定人、结构守 BR-50）；状态机唯一写入口 `WorkflowPort.apply`；`AccessPort.check` 成员/独立性/归属；变更日志与终止 | F2；UC-03、UC-03.1、UC-05、UC-06 前置（RID-F2-17）；RID-F2-01～17；BR-09～20、BR-50 | `guide`（E-01） | 调用 `annotation/adjudication/export/teaching`；直接删改 `annotation_versions` 等结果表（现状 `routes/tasks.js:423-432,522,607` 反例）；“标注者优先”静默跳过（`routes/tasks.js:303-322,586-612` 反例） | `routes/tasks.js:119,134,162,185,366,389,474,563,650,756`（全部 10 条）；`routes/documents.js:20,53`；`utils/extract.js:159` | `documents`、`tasks`、`task_documents`、`task_document_members` |
| `annotation` | 结果集所有者：命题标注（个人版 `annotation_versions(stage=PROPOSITION)`+`propositions`，`OverlapPolicy`/类型校验/编号）；个人定版只读快照；唯一命题集（`unique_proposition_sets`+`unique_propositions`）与个人→唯一映射 `proposition_mappings`；关系标注（基线=唯一命题集：`annotation_versions(stage=RELATION)`+`relations`+`relation_endpoints`，嵌套、判重键、J/M 二选一、`relations.status`）；唯一关系集（`unique_relation_sets`+`unique_relations`+`unique_relation_endpoints`）；布局 `diagram_layouts`；对外 `AnnotationResultPort`（`commitUniquePropositionSet`/`commitUniqueRelationSet`/`reviseUniquePropositionSet`/`buildFinalSnapshotSource`）与 `AnnotationQueryPort` | F3；UC-06～UC-09；RID-F3-01～17（F3-08/16 随 D2 改写）；BR-21～43、82、84、87 | `task`（E-02）、`guide`（E-03） | 调用 `adjudication/export/teaching`；写 `adjudications/adjudication_items/expert_referrals/exports`；写 `tasks/task_documents` 状态列（经 `WorkflowPort`）；读他人未定版标注（BR-09/27）；`adjudication` 绕过端口直接 import 本模块聚合 | `routes/annotations.js:29,99,177`（标注侧保留改造）；`:265` `/:id/final` → `export`；`:331` `/:id/review` → `adjudication`；`utils/finalVersion.js:122` 降为内部 assembler | `annotation_versions`、`propositions`、`relations`、`relation_endpoints`、`unique_proposition_sets`、`unique_propositions`、`unique_relation_sets`、`unique_relations`、`unique_relation_endpoints`、`proposition_mappings`、`diagram_layouts` |
| `adjudication` | 裁定过程所有者：命题裁定（UC-11）与关系裁定（UC-12）两阶段工作台、并排展示（不判差异、单版本也走）、逐条采纳/重标/合并/新建 + 理由≥10 字、动作驱动；专家裁决登记/回填/撤回（UC-13）；硬校验编排（`RelationValidator.validate` + `DiagramConsistencyChecker.check`）；提交时经 `AnnotationResultPort` 同事务落唯一集、`SnapshotService.freeze` 冻结、`WorkflowPort.apply` 迁移状态；`PendingBlockChecker.collect` | F4；UC-10～UC-13；RID-F4-01～14；BR-44～60、82～84 | `annotation`（E-04）、`task`（E-05）、`guide`（E-06） | 直接写任何结果集表（`propositions/relations/annotation_versions/unique_*` 等）；直接 `UPDATE tasks/task_documents`；写 `exports`；调用 `export/teaching`；自动判定差异或预选版本（BR-44/45） | `routes/adjudications.js:10`（`POST /tasks/:id/adjudicate`：P2 起 410 `GONE_USE_PHASED_ADJUDICATION`，P3 删除）；`routes/annotations.js:331`（GET `/:id/review` 迁入，`:390-414` 硬编码 `diffRatio:0` 移除） | `adjudications`、`adjudication_items`、`expert_referrals` |
| `export` | 只读快照消费：校验 `canExport`/成员；任务全部文书已裁定后聚合各文书快照生成 `exports` 记录（`manifest_json.snapshot_ids[]`）；生成 SVG/PNG/JPG、Excel、JSON（含 UTF-16 `[start,end)` 与指南版本）；导出记录只增不改不删；重复导出复用快照；UC-15 只读查阅与访问审计；触发 `TASK_EXPORTED` | F5；UC-14、UC-15；RID-F5-01～12；BR-61～68 | `task`（E-07） | 调用 `adjudication`、`annotation` 活表；写任何标注/任务/裁定表；删除导出记录或快照；接受客户端 `positions` 覆盖（现状 `routes/exports.js:608-630` 反例）；承载教学统计导出（D-15 归 `teaching`） | `routes/exports.js:559`（POST `/exports` 改造为任务级 + manifest）；`server/app.js:32` 静态 `/exports` 下线改受控下载；`routes/annotations.js:265` | `exports`（`export_snapshots` 归 `kernel/snapshot`） |
| `teaching` | 练习设计/标准答案版本/发布下架归档/临时副本；学生作答（复用 `server/domain` 规则）；提交锁定、机器差异项（只列不判对错）、知识点、10% 差异度（`domain/granularity`）；教师复评双轨；四维统计与 CSV/PDF；针对性练习；教学通知（P4） | F6；UC-16～UC-18；RID-F6-01～20；BR-69～80 | `guide`（E-08）、`annotation` 只读端口（E-09） | 读写生产 `tasks/task_documents/task_document_members/adjudications/export_snapshots/exports` 及生产结果表；调用 `adjudication/export/task`；回流正式数据集（本期）；建班/加人（D-14） | `routes/teaching.js:9,33`（GET/POST `/teaching/practice`，无角色/班级校验，需加固） | `teaching_practices`（改造）+ P4 `teaching_*` 同构隔离表（独立，不共享生产表） |

> 注：`PropositionSet`/`RelationSet` 为 `modules/annotation/domain` 聚合（A-10 条件），不列入共享 `server/domain`；`annotation` 的 `FinalSetBuilder` 为模块内部 assembler（A-02/A-17），外部只见 `AnnotationResultPort`。

### 2.2 完整依赖边清单（图与表同源，无环）

**无环证明**：拓扑序 `kernel/*` 与 `server/domain/*`（第 0 层）→ `guide`（1）→ `task`（2）→ `annotation`（3）→ `adjudication`（4）→ `export`（5）；`teaching` 置于第 3 层后（只指向 `guide`、`annotation`、`domain`、`kernel`）。所有跨模块边严格从高层指向低层，无反向边、无同层互指，故 DAG。

| 边号 | 来源 → 目标 | 允许的接口 / 端口（命名从 A-17） | 理由 |
|---|---|---|---|
| E-01 | `task` → `guide` | `GuideQueryPort.getPublishedVersion(versionId)`、`listPublished()`（只读） | 任务只能绑定已发布版本并锁定（RID-F2-02、BR-08；`需求/_src/02:124`） |
| E-02 | `annotation` → `task` | `TaskAccessPort.check(userId, taskDocumentId, action)`、`TaskDocumentQueryPort.get(docId)`（原文/理由区间/状态/绑定指南）、`WorkflowPort.apply(tx, taskDocumentId, event, actor)` | 成员/独立性/归属与文书状态归 `task`；状态唯一写入口（A-05/A-08） |
| E-03 | `annotation` → `guide` | `GuideQueryPort.getElementTypes(versionId)`、`getRelationTypes(versionId)`（只读） | 类型必须来自任务所绑版本（BR-24、RID-F1-07；`需求/_src/02:92,168`） |
| E-04 | `adjudication` → `annotation` | `AnnotationQueryPort`（`getRelationWorkspace`、候选版本/唯一集/映射读取）+ `AnnotationResultPort`（`commitUniquePropositionSet`、`commitUniqueRelationSet`、`reviseUniquePropositionSet`、`buildFinalSnapshotSource`），同一 `tx` | 结果集归 `annotation`，过程归 `adjudication`（A-02/A-03） |
| E-05 | `adjudication` → `task` | `TaskAccessPort.check(userId, taskDocumentId, 'adjudicate')`、`TaskDocumentQueryPort.get`、`WorkflowPort.apply` | 裁定人/独立性校验与 `PENDING_* ↔ *_ADJUDICATING` 迁移（A-05/A-08） |
| E-06 | `adjudication` → `guide` | `GuideQueryPort`（只读绑定版本类型，用于工作台展示与类型校验） | 工作台只读展示所绑版本类型（RID-F1-07） |
| E-07 | `export` → `task` | `TaskAccessPort.check(userId, taskDocumentId, 'export'/'view')`、`TaskDocumentQueryPort.listByTask(taskId)`、`WorkflowPort.apply(TASK_EXPORTED)` | `canExport`/成员校验、任务全部文书已裁定判定、导出后状态（A-07/A-08） |
| E-08 | `teaching` → `guide` | `GuideQueryPort`（只读已发布版本与类型） | 组卷按已发布版本（RID-F6-03；`需求/_src/03:106`） |
| E-09 | `teaching` → `annotation` | `AnnotationQueryPort.readFinalResultForTeaching(conn, {taskDocumentId})`（只读、去标注人标识） | “复用已裁定/已导出结果”作标准答案（RID-F6-04、D-07；`需求/_src/03:107`） |
| E-10 | `annotation` → `domain/proposition` | `OverlapPolicy`、区间/原句校验、`PropositionMappingPolicy` | BR-23 不重叠、BR-84 映射（`用例/02:60-65`） |
| E-11 | `annotation` → `domain/relation` | `RelationValidator.validate/computeKey/detectDuplicates/detectJmConflicts`（F3 提示级）、`RelationKeyPolicy` | BR-39 判重、BR-37 嵌套；F3 提示级（RID-F3-14/15，`需求/_src/02:178-179`） |
| E-12 | `annotation` → `domain/diagram` | `DiagramConsistencyChecker.deriveRoles`（F3 提示级） | BR-87 角色推导 F3 提示（A-11） |
| E-13 | `adjudication` → `domain/relation` | `RelationValidator.validate(input{relations, propositions, guideline, stage, mode})` 等 | F4 硬校验（RID-F4-07/13，`需求/_src/03:32,38`） |
| E-14 | `adjudication` → `domain/diagram` | `DiagramConsistencyChecker.check/deriveRoles`（唯一出口，F4 硬阻断） | BR-56/BR-87 口径 ①–⑤（A-11） |
| E-15 | `adjudication` → `domain/granularity` | `GranularityCalculator`（命题阶段主输入、关系结构子指标） | 10% 差异度只提示不阻断（A-15、D-10） |
| E-16 | `teaching` → `domain/proposition` | `OverlapPolicy`、`PropositionMappingPolicy` | 标准答案/学生作答校验复用（BR-70/71、BR-77） |
| E-17 | `teaching` → `domain/relation` | `RelationValidator`、`RelationKeyPolicy` | 教学关系判重/嵌套与生产同规则（BR-39/77） |
| E-18 | `teaching` → `domain/diagram` | `DiagramConsistencyChecker` | 教学图示与差异定位（RID-F6-08/10） |
| E-19 | `teaching` → `domain/granularity` | `GranularityCalculator` | 学生 vs 标准答案差异提示（A-15、BR-77） |
| E-20 | `guide` → `kernel/{files,identity,audit,tx,http}` | `FileService.parse`、`PermissionService.assertGuideAdmin`、`AuditService.record`、`withTransaction`、响应信封 | 指南文件解析、仅 admin（BR-01）、审计 GUIDELINE（RID-G-02） |
| E-21 | `task` → `kernel/{files,identity,audit,tx,http}` | `FileService.parse`、`PermissionService`（账号级角色）、`AuditService.record`、`withTransaction` | 文书解析（`routes/documents.js:20`）、权限、审计 MEMBER_PERMISSION/TASK_TERMINATE |
| E-22 | `annotation` → `kernel/{identity,audit,tx,http}` | `PermissionService`（账号级）、`AuditService.record`、`withTransaction` | 审计 PROPOSITION_FINALIZE（RID-G-02）、事务/幂等 |
| E-23 | `adjudication` → `kernel/{identity,audit,snapshot,tx,http,files}` | `PermissionService.assertCanAdjudicate`、`AuditService.record/recordDeniedOutsideTx`、`SnapshotService.freeze`、`withTransaction`、`FileService`（专家附件） | 审计 PROPOSITION/RELATION_ADJUDICATION、EXPERT_BACKFILL；冻结快照（A-07） |
| E-24 | `export` → `kernel/{identity,audit,snapshot,tx,http,files}` | `PermissionService.assertCanExport`、`AuditService.record`、`SnapshotService.loadByUniqueRelationSet/findActiveByDocument`、`FileService`（产物/受控下载） | 只读快照导出（BR-62/65）、审计 EXPORT/RESULT_VIEW、`/exports` 受控下载 |
| E-25 | `teaching` → `kernel/{identity,audit,tx,http,files}` | `PermissionService.assertTeachingAccess`、`AuditService.record`、`withTransaction`、`FileService` | 教学角色 + `class_id` 校验（D-12、RID-F6-09）、教学统计文件 |
| E-26 | `kernel/identity` → `users` repo | `UserRepository`（仅本子包可见） | `users` 表归 `kernel/identity` |
| E-27 | `kernel/audit` → `audit_logs` repo | `AuditRepository.append`（仅本子包可见） | `audit_logs` 只增（RID-G-02） |
| E-28 | `kernel/snapshot` → `export_snapshots` repo | `SnapshotRepository.freeze/loadByUniqueRelationSet/findActiveByDocument` | 快照表归 `kernel/snapshot`（A-07） |
| E-29 | `kernel/tx` → `idempotency_records` repo | `IdempotencyRepository` + `withTransaction` | 幂等记录归 `kernel/tx`（A-13） |
| E-30 | `kernel/files` → 文件系统（无 DB 表） | `FileService`（解析/留存/产物存取/受控下载） | 原件只读、产物不入库（I-FILE-IN-01/02、I-EXPORT-PROD-01） |
| E-31 | `kernel/http` → 无外部/无 repo | 信封、`errors.js`、traceId、参数校验 | 纯中间件（A-14） |
| E-32 | 各 `modules/*/repo`、`kernel/*/repo` → MySQL | 仅本模块 service/子包可见的参数化 SQL | 数据访问层唯一写 SQL 处 |
| E-33 | `modules/<m>/api` → 本模块 `service` | 一一对应，禁止跨模块直接 import 他模块 service | 薄控制器；模块化边界 |
| E-34 | `frontend/api/*` → 后端 `/api/v1/*` | REST + JSON / HTTPS，信封 A-14 | 前后端契约（ADR-09） |
| E-35 | `kernel/identity` → 学校统一身份认证 | I-AUTH-01 适配器（只读身份） | 外部依赖（`需求/_src/02:33`） |
| E-36 | `teaching` → 外部教学平台 | I-CLASS-01 适配器（只读班级/成员） | 外部依赖（`需求/_src/02:34`、D-14） |
| E-37 | `kernel/{identity,audit,snapshot,tx,http,files}` 与 `server/domain/*` → 无 | 不依赖任何业务模块、不互相依赖（`kernel/http` 可被 `kernel` 其他子包用于错误类型，属内核内部） | 内核与纯规则保持业务无关 |

> 规范同步（非代码依赖，不计入 E 边）：`frontend/domain/charIndex.js` 与 `server/domain/proposition` 共用同一组 UTF-16 `[start,end)` 测试向量（D-11、`需求/_src/04:32`）。`kernel/notify` 为 P4 扩展子包（A-01 清单未列，RID-G-03 站内通知落地时增补，公开给 `task/adjudication/export/teaching`，不改变任何既有边方向）。

### 2.3 公共 kernel 子包与 `server/domain` 共享规则清单

| 子包 / 规则 | 职责 | 对谁公开 | 表 / 存储归属 |
|---|---|---|---|
| `kernel/identity` | 认证（JWT + I-AUTH-01 适配器）、账号级角色/`teaching_role`/`canExport`、`PermissionService`（`assertCanAdjudicate`/`assertTaskMember`/`assertCanExport`/`assertCanManageTask`/`assertGuideAdmin`/`assertTeachingAccess`，资源级成员/独立性委托 `task.AccessPort` 注入的 resolver；**不读业务表**） | 全部业务模块与 `api` 中间件 | `users` |
| `kernel/audit` | `AuditService.record(tx, event)` 与 `recordDeniedOutsideTx`；9 类事件（GUIDELINE/MEMBER_PERMISSION/TASK_TERMINATE/PROPOSITION_FINALIZE/PROPOSITION_ADJUDICATION/RELATION_ADJUDICATION/EXPERT_BACKFILL/EXPORT/RESULT_VIEW）+ ACCESS_DENIED；只追加 | 全部业务模块；管理员只读查询经 `api/admin` | `audit_logs` |
| `kernel/snapshot` | `SnapshotService.freeze(tx, source)` / `loadByUniqueRelationSet(conn, id)` / `findActiveByDocument(docId)`：不可变记录、按 `unique_relation_set_id` 去重、内容哈希、读取；不含业务字段装配 | `adjudication`（freeze）、`export`（load）；其余模块不直接访问 | `export_snapshots` |
| `kernel/tx` | `withTransaction(fn)`（回调返回 `!ok` 或抛错一律 ROLLBACK）、幂等记录读写（同 key 同 hash 重放 200 `replayed=true`；异 hash 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；失败回滚不留记录）、乐观锁辅助（`task_documents.version`/`adjudications.version`） | 全部业务模块 | `idempotency_records` |
| `kernel/http` | 响应信封 `{code,bizCode,message,data,traceId}`、`errors.js` 唯一映射（401/403/404/409/422）、traceId 中间件、参数校验、`authRequired` 401 | 全部 `api` | 无 |
| `kernel/files` | 上传解析（PDF/DOCX/TXT，20MB，`unpdf`/`mammoth`）、原件只读留存与哈希、导出产物存储、受控下载（替代 `app.js:32` 静态 `/exports`） | `guide`/`task`/`adjudication`（专家附件）/`export`/`teaching` | 文件系统（无 DB 表） |
| `kernel/notify`（P4 扩展） | 站内通知（任务分配、裁定待办、专家回填超时、练习发布、临近截止、评阅完成），失败重试不阻塞 | P4 起 `task`/`adjudication`/`export`/`teaching` | `notifications`（P4 新增） |
| `domain/proposition` | 纯函数：`OverlapPolicy`（BR-23，端点相接合法）、UTF-16 `[start,end)` 越界/原句一致校验、`PropositionMappingPolicy`（BR-84 个人→唯一映射） | `annotation`、`adjudication`（间接）、`teaching` | 无 |
| `domain/relation` | 纯函数：`RelationKeyPolicy`（S/A 有序源+目标+类型；J/M/I 元数+无序端点集+类型，BR-39）、`RelationValidator`（薄门面：`validate`/`computeKey`/`detectDuplicates`/`detectJmConflicts`/`validateNestingAndLogic`；F3 提示级、F4 硬校验） | `annotation`、`adjudication`、`teaching` | 无 |
| `domain/diagram` | 纯函数：`DiagramConsistencyChecker.check/deriveRoles`（BR-87 唯一出口；谓词 ①命题图元数=唯一命题数 ②关系图元数=唯一关系条数 ③边与端点一一对应 ④非空关系集无孤立且唯一根无环 ⑤显式空关系声明豁免④）；F3 提示、F4 硬阻断 | `annotation`、`adjudication`、`teaching` | 无 |
| `domain/granularity` | 纯函数：`GranularityCalculator`（命题阶段 IoU+标签主指标、关系结构子指标；权重/阈值配置化并标 TBD-02；只提示不预选不阻断） | `adjudication`、`teaching` | 无（缓存表可选，放附录，不进核心 DDL） |

### 2.4 目标架构 Mermaid（与 §2.1/§2.2 同源）

```mermaid
flowchart TB
  subgraph EXT["外部依赖（系统边界外）"]
    IDP["学校统一身份认证 I-AUTH-01"]
    EDU["外部教学平台 I-CLASS-01"]
    FS[("文件系统：原件只读 / 导出产物")]
    BR["浏览器 Chrome/Edge"]
  end

  subgraph FE["前端 frontend/（Vue 3 SFC + Vite）"]
    V["views/"]
    C["components/"]
    A["api/ client + 分模块客户端"]
    S["stores/"]
    FD["domain/ charIndex·relationExpr·graphLayout"]
  end

  subgraph BE["后端 server/（Express 4 模块化单体）"]
    subgraph L1["REST 接口层 modules/*/api（薄控制器）"]
      AG["guide/api"]
      AT["task/api"]
      AAN["annotation/api"]
      AAJ["adjudication/api"]
      AE["export/api"]
      ATE["teaching/api"]
    end
    subgraph L2["应用服务层"]
      MG["modules/guide"]
      MT["modules/task"]
      MAN["modules/annotation（含 PropositionSet/RelationSet 聚合）"]
      MAJ["modules/adjudication"]
      ME["modules/export"]
      MTE["modules/teaching"]
      subgraph KER["kernel/（不依赖业务模块与 domain）"]
        KI["identity"]
        KA["audit"]
        KS["snapshot"]
        KT["tx"]
        KH["http"]
        KF["files"]
      end
      subgraph DOM["server/domain/（无状态纯规则）"]
        DP["proposition"]
        DR["relation"]
        DD["diagram"]
        DG["granularity"]
      end
    end
    subgraph L3["数据访问层 modules/*/repo 与 kernel/*/repo（唯一写 SQL 处）"]
      RG["guide/repo"]
      RT["task/repo"]
      RAN["annotation/repo"]
      RAJ["adjudication/repo"]
      RE["export/repo"]
      RTE["teaching/repo"]
      RKI["kernel/identity/repo"]
      RKA["kernel/audit/repo"]
      RKS["kernel/snapshot/repo"]
      RKT["kernel/tx/repo"]
    end
  end
  DB[("MySQL 8 · argument_annotator")]

  BR --> V
  V --> C
  V --> S
  S --> A
  C --> FD
  A -->|"REST+JSON / HTTPS（E-34）"| L1
  AG --> MG
  AT --> MT
  AAN --> MAN
  AAJ --> MAJ
  AE --> ME
  ATE --> MTE
  MT -->|E-01| MG
  MAN -->|E-02| MT
  MAN -->|E-03| MG
  MAJ -->|E-04| MAN
  MAJ -->|E-05| MT
  MAJ -->|E-06| MG
  ME -->|E-07| MT
  MTE -->|E-08| MG
  MTE -->|E-09| MAN
  MAN --> DP
  MAN --> DR
  MAN --> DD
  MAJ --> DR
  MAJ --> DD
  MAJ --> DG
  MTE --> DP
  MTE --> DR
  MTE --> DD
  MTE --> DG
  MG & MT & MAN & MAJ & ME & MTE --> KI
  MG & MT & MAN & MAJ & ME & MTE --> KA
  MG & MT & MAN & MAJ & ME & MTE --> KT
  MG & MT & MAN & MAJ & ME & MTE --> KH
  MG & MT & MAJ & ME & MTE --> KF
  MAJ & ME --> KS
  MG --> RG
  MT --> RT
  MAN --> RAN
  MAJ --> RAJ
  ME --> RE
  MTE --> RTE
  KI --> RKI
  KA --> RKA
  KS --> RKS
  KT --> RKT
  RG & RT & RAN & RAJ & RE & RTE & RKI & RKA & RKS & RKT --> DB
  KI -.-> IDP
  MTE -.-> EDU
  KF --> FS
```

> 读图：图中每条模块/子包间箭头均对应 §2.2 的 E 编号；`KH`（http）与 `KF`（files）不指向 DB；`MG/MT` 无 `domain` 边；`ME` 无 `domain` 边、无 `annotation/adjudication/guide` 边；`MAN` 不指向 `KF/KS`。

### 2.5 前端单文件拆分与分期节奏

现状：`frontend/index.html` 7405 行，Vue 3 CDN + axios，`setup()` 在 `:4384` 返回 300+ 符号（`:7340-7405`），视图以 `v-if="currentView === ..."` 切换（`:2928-3990`），由后端静态托管（`app.js:40`、`docs/setup.md:92`）。

| 目标目录 | 内容 | 拆分阶段 |
|---|---|---|
| `frontend/src/api/` | `client.js`（token、401 跳转、traceId、A-14 错误信封解包）+ `auth/guide/task/annotation/adjudication/export/teaching` 分模块客户端 | **P1**（最先拆、零 UI 改动） |
| `frontend/src/domain/` | `charIndex.js`（UTF-16 `[start,end)`）、`relationExpr.js`（端点表达式）、`graphLayout.js` | **P1**（与后端 `domain/proposition` 共用测试向量） |
| `frontend/src/components/` | `SourceTextViewer`、`PropositionList`、`RelationEditor`、`ArgumentGraph`、`AdjudicationPanel`、`ExportDialog`、`AppShell` | **P2**（先标注工作台 UC-06～09，再裁定页 UC-10～12） |
| `frontend/src/stores/` | `session`（用户/权限/导航）、`annotate`、`adjudication`、`teaching`（Pinia） | **P2 起随组件抽，P4 收口** |
| `frontend/src/views/` | 指南管理、创建任务、已创建任务、我的任务、命题标注、关系标注、冲突裁定、导出/查阅、教师练习管理、学生练习、评阅与学情、管理（对应 SRS 3.1.1 视图表 `需求/_src/02:9-21`） | **P4** |

纪律：不做一次性重写；每阶段 `npm run build` 产物由后端托管（过渡期 `app.js:40` 同时服务旧 `frontend/index.html` 与 `frontend/dist`），每拆一个视图附“行为对照清单”（路由/按钮/接口调用一致）作为验收。

---

## 3. ADR 定稿（9 条）

### ADR-01　保留 Express 4，不迁 Spring Boot
- **约束与目标**：D1 已定；现有后端 10 路由约 2900 行全部基于 Express（`server/package.json:23`、`README.md:36-43`）；目标为设计文档与代码一致、分期可落地。
- **备选**：(A) 重写 Spring Boot 完全符合原 SRS；(B) 双栈并存；(C) 保留 Express 模块化重构。
- **决策**：选 C；技术栈口径统一 Node 18+ / Express 4 / MySQL 8 / Vue 3，分层/事务/校验/错误码/契约由 `kernel/*` 与 lint 补齐。
- **代价**：无 Spring 声明式事务/Bean 校验，需自建 `kernel/tx`、`kernel/http`；团队维护自研约定；Node 并发需 cluster + 连接池调优（现状 `server/db.js:10` `connectionLimit:10`）。
- **检验**：部署清单仅 `npm start` + MySQL；dependency-cruiser 0 违规；SRS 一致性检查确认技术栈条目已改（§4.4）。
- **关联需求与代码证据**：改 `需求/_src/01_引言与总体描述.md:141`（2.4 约束 1）、`需求/_src/04_非功能与附录ABC.md:26`（3.4 技术栈行）、`需求/_src/02_功能需求_F1-F3.md:37`（I-DB-01 “JDBC”→ mysql2）；代码 `server/package.json:14-29`、`server/app.js:1-80`。

### ADR-02　模块化单体：按业务模块分目录、依赖边清单同源、不拆微服务
- **约束与目标**：单机部署（`需求/_src/01:146`）；现状边界失守：`routes/tasks.js:423-432`、`routes/users.js:139-145` 跨表删，`app.js:48-53` 三路由器叠挂 `/tasks`，10 个路由文件全部直连 `../db`。
- **备选**：(A) `routes/` 平铺加 service；(B) 微服务 + 独立库；(C) 模块化单体 `modules/<m>/{api,service,domain,repo,index.js}` + 单库单事务。
- **决策**：选 C；跨模块只经对方 `index.js` 端口；CI dependency-cruiser 按 §2.2 E 边清单逐条校验（含 `modules/adjudication ↛ modules/annotation/domain`）；`api` 不写 SQL、不开事务。
- **代价**：不能独立扩缩容/发布；单进程故障域；需维护端口与检查规则；`annotation` 聚合较重（见 §5）。
- **检验**：依赖检查 0 违规且 E-01～E-37 与职责表逐条一致；P2 结束后 `modules/*/api` 单文件 <150 行且无 SQL 字符串；跨模块调用均经 `index.js`。
- **关联需求与代码证据**：评分标准“体系结构与模块划分”；`用例/06_追溯矩阵.md:115-136`、`需求/_src/04:90-96` 模块名；反例见上。

### ADR-03　任务/文书分离与独立数据池（D3）
- **约束与目标**：粒度“文书 × 指南版本 × 一组人员”（`用例/07:12`；`需求/_src/04:135,149`）；RID-F2-07/08 每份文书至少 1 标注、1 裁定且不得兼任（`需求/_src/02:129-130`）；现状 `tasks` 一表兼任（`schema.sql:48-73`）、分配无文书维度（`:78-105`）、每任务仅 1 裁定人（`:101`）。
- **备选**：(A) 一表加 `document_id` 冗余；(B) `documents` + `tasks` + `task_documents` + `task_document_members`。
- **决策**：选 B；`documents` 独立数据池（全文/哈希/`reason_start/end`/解析元数据）；`tasks` 仅容器（`guideline_version_id`、案例信息、专家开关、状态投影缓存）；`task_documents`（`stage` 状态 + `version`）；`task_document_members` 单表 + `UNIQUE(task_document_id, user_id)` + 生成列 `adjudicator_slot` 每文书恰 1 名裁定人（A-08）；历史迁移 1:1:1（A-16）。
- **代价**：迁移脚本与对账；查询多一层 join；前端“文档即任务”心智与接口改写；过渡期兼容视图。
- **检验**：迁移前后任务数/每任务标注与裁定人数/版本数对账相等；同任务挂 2 份文书各自独立分配与状态；同一人同文书不能兼任（DB 唯一键 + `AccessPort.check`）；分配冲突返回 403/422 且不删除历史版本（现状 `routes/tasks.js:303-322,522,586-612,607` 反例）。
- **关联需求与代码证据**：`用例/07:12,34`；`需求/_src/02:129-130`；`database/schema.sql:48-105`；`routes/tasks.js:567`。

### ADR-04　四阶段状态机与状态唯一写入口（D2 + D3）
- **约束与目标**：D2 四阶段（标注命题→裁定命题→标注关系→裁定关系）；D3 每文书独立状态；RID-F2-11 8 态与 D2 冲突（`需求/_src/02:133`；`用例/00:67`），UC-12 前置“待关系裁定”在 8 态下不可达；现状多模块各自 `UPDATE tasks SET ...`（`routes/tasks.js:546,633,743`、`routes/annotations.js:250`、`routes/adjudications.js:125`）。
- **备选**：(A) 任务 8 态 + 子阶段字段；(B) 任务 9 态 + 文书 11 态，任务态为文书态投影缓存。
- **决策**：选 B（A-05）：任务 9 态 `DRAFT/PENDING_ANNOTATION/ANNOTATING/PENDING_PROPOSITION_ADJUDICATION/RELATION_ANNOTATING/PENDING_RELATION_ADJUDICATION/ADJUDICATED/EXPORTED/TERMINATED`；文书 11 态 `PENDING_ANNOTATION/PROPOSITION_ANNOTATING/PENDING_PROPOSITION_ADJUDICATION/PROPOSITION_ADJUDICATING/PROP_ADJ_SUSPENDED/RELATION_ANNOTATING/PENDING_RELATION_ADJUDICATION/RELATION_ADJUDICATING/ADJUDICATED/EXPORTED/TERMINATED`；投影按阶段序取未终止文书中最落后阶段（待命题裁定含裁定中/挂起，待关系裁定含裁定中），全部 `TERMINATED`→已终止；唯一写入口 `task.WorkflowPort.apply(tx, taskDocumentId, event, actor)` 返回 `{docStatus, taskStatus, docVersion}`；事件 `PROPOSITION_SUBMITTED`/`PROPOSITION_ADJUDICATION_OPENED`/`PROPOSITION_ADJUDICATION_SUBMITTED`/`PROPOSITION_FINALIZE_REOPENED`/`PROPOSITION_FINALIZE_RELOCKED`/`RELATION_ANNOTATION_STARTED`/`RELATION_SUBMITTED`/`RELATION_ADJUDICATION_OPENED`/`RELATION_ADJUDICATION_SUBMITTED`/`TASK_EXPORTED`/`TASK_TERMINATED`；命题裁定期间新版本→`PROP_ADJ_SUSPENDED`，关系裁定阶段迟到版本一律 409 拒收；打开工作台只读不改态，首次保存草稿/提交才 `*_ADJUDICATION_OPENED`。
- **代价**：状态词与事件表需全组统一（R2 迁移表、R3 DDL、R4 场景）；投影缓存需同事务 rollup，任何绕过 `WorkflowPort` 的写状态都会导致任务列表与实际不一致。
- **检验**：状态机单测覆盖 11 态全部合法迁移与非法迁移拒绝；跨模块静态检查无 `UPDATE tasks/task_documents`；UC-11/12 前置条件在“待裁定/裁定中”两态均可达；D2 联动修订（`用例/00:67`、RID-F2-11）已入清单。
- **关联需求与代码证据**：RID-F2-11/17、RID-F4-07/08/09（`需求/_src/02:133,139`；`03:32-34`）；BR-12/33；`routes/tasks.js:546`、`routes/annotations.js:250`、`routes/adjudications.js:125`。

### ADR-05　结果集归 `annotation`，`adjudication` 经 `AnnotationResultPort` 同事务落库
- **约束与目标**：D2 下关系基线=唯一命题集，唯一集不变量（不重叠/区间/判重/映射）必须单点维护；BR-82/RID-F4-12 需修订入口；现状 `routes/adjudications.js:113-119` 在裁定事务内调 `utils/finalVersion.js` 直写最终版并回写 `tasks`，`parseRelationValue` 不支持嵌套端点（`utils/finalVersion.js:22-36`）。
- **备选**：(A) `FinalSetBuilder` 归 `adjudication` 直写 `unique_*` 表（R3 Round 1）；(B) 过程归 `adjudication`、结果集归 `annotation`，端口同事务写（R1/R2）。
- **决策**：选 B（A-02）：`AnnotationResultPort` 四方法（`commitUniquePropositionSet`、`commitUniqueRelationSet`、`reviseUniquePropositionSet`、`buildFinalSnapshotSource`）；`FinalSetBuilder` 降为 `annotation` 内部 assembler（A-17）；`adjudication` 只写 `adjudications`/`adjudication_items`/`expert_referrals`；`relations.status` 阻断集合 `{PENDING_RELABEL, PENDING_TIE, PENDING_EXPERT}`，`PENDING_REMAP` 仅 UC-11 产生、不阻断（A-06）；共享 `domain/relation`、`domain/diagram` 为 F3 提示级/F4 硬校验唯一规则源（A-10/A-11）。
- **代价**：`adjudication` 的提交编排要跨模块传 `tx`；`annotation` 同时承担命题/关系/唯一集/映射/布局，模块较重；修订唯一命题集时需反查受影响关系（`relation_endpoints.proposition_id` 索引）。
- **检验**：`modules/adjudication` 源码零出现 `unique_*`/`propositions`/`relations`/`annotation_versions` 表名；提交失败整体回滚无半成品唯一集/快照；修订后仅受影响关系变 `PENDING_RELABEL`/`PENDING_TIE` 且阻断提交；单版本裁定可走通（BR-45/49）。
- **关联需求与代码证据**：RID-F4-05～13（`需求/_src/03:30-38`）；BR-82/84/87；`routes/adjudications.js:10-141`、`utils/finalVersion.js:122`。

### ADR-06　公共 kernel 与横切能力（两层权限、9 类审计、幂等、只读快照）
- **约束与目标**：RID-G-01 服务端每请求校验身份/角色/归属并记审计；RID-G-02 9 类审计事件；RID-G-04 幂等+乐观锁；RID-F5-02 导出前只读快照（`需求/_src/04:63-66`；`03:65`）；现状多数路由仅 `authRequired`（`app.js:46-64`）、审计仅 3 处（`routes/admin.js:94,206`、`routes/tasks.js:446`）、无幂等/版本号/快照（`routes/exports.js:569-594` 读活数据）。
- **备选**：(A) 各模块自实现；(B) 全放 URL 级全局中间件（管不了资源归属）；(C) 下沉 `kernel/*`，路由声明 + 服务显式调用。
- **决策**：选 C：权限两层——`kernel/identity.PermissionService`（账号级角色/`teaching_role`/`canExport` + 策略组合，不读业务表）+ `task.AccessPort.check(userId, taskDocumentId, action)`（成员/独立性/归属）；审计 `AuditService.record(tx,…)` 与业务同事务、`recordDeniedOutsideTx` 补记拒绝；幂等 `idempotency_records`（A-13）；快照 `kernel/snapshot`（A-07），冻结在 UC-12 提交事务内、`UNIQUE(unique_relation_set_id)`，任务级导出聚合 manifest；`/exports` 静态目录下线改受控下载；信封与错误码 `kernel/http/errors.js` 唯一源（A-14）。
- **代价**：kernel 接口变更影响面大；无 ORM 需显式传 `tx`；幂等表与快照表带来存储与清理策略（保留期 TBD-04）；权限收紧可能误伤现有候选列表等接口（`routes/users.js:11`）。
- **检验**：越权直访 100% 403 且 `audit_logs` 有 ACCESS_DENIED（RID-G-01）；9 类事件逐条可查且字段完整（RID-G-02）；同幂等键重放返回首次结果、并发双提交仅 1 条生效（RID-G-04）；重复导出 `snapshot_id` 相同且 `exports` 仅增；未授权下载 `/exports` 403。
- **关联需求与代码证据**：`需求/_src/04:63-66`、`02:54-55`；`server/middleware/auth.js:13-61`、`app.js:27,32,46-64`；`routes/admin.js:94,206`、`routes/tasks.js:446`、`routes/exports.js:559-717`。

### ADR-07　结果集物理分表而非统一 `annotation_sets` 表（引用仲裁理由）
- **约束与目标**：R2 主张六类结果同表 `annotation_sets`（R2:10,212）；R3 主张个人版/唯一集分表（R3:272-284,344-412）；BR-83 要求端点引用版本内记录 ID；D-12 要求生产/教学数据严格隔离（`用例/07:7`；`需求/_src/04:36`）。
- **备选**：(A) 统一容器表 + `set_type` 判别 + 服务层唯一性；(B) 生产分表 + 统一领域抽象 + 教学 P4 独立 `teaching_*` 表。
- **决策**：选 B（A-03/A-04）：`annotation_versions`+`propositions`（个人命题版）、`unique_proposition_sets`+`unique_propositions`、`annotation_versions(stage=RELATION)`+`relations`+`relation_endpoints`、`unique_relation_sets`+`unique_relations`+`unique_relation_endpoints`、`proposition_mappings`、`diagram_layouts`；`relation_endpoints.proposition_id` FK→`unique_propositions(id)`（含基线复合 FK）；`relations` 去 `endpoints` JSON 与 `expression` 冗余，增 `status/status_reason/active_dedup_key` 生成列唯一索引；`annotation_sets` 只作 `domain` 抽象不建表；规则实现只写一份在共享 `domain`，生产两套同构 DAO 各自装配。
- **代价**：表数量增加、两套同构关系/端点结构需共享装配函数避免规则双写；`active_dedup_key` 生成列与 `formed_flag` 唯一索引依赖 MySQL 8.0.16+（R3 §8.1 假设 2，部署版本待核实）；旧 `relations.endpoints` 数据需迁移到端点表。
- **检验**：`unique_relation_endpoints`/`relation_endpoints` 外键与唯一键在测试库生效；每文书至多一个 FORMED 唯一命题集/唯一关系集（生成列唯一索引冲突测试）；同键并发写入被 DB 拒绝；生产表零教学行。
- **关联需求与代码证据**：`database/schema.sql:170-183`（`endpoints JSON`、`expression`）；`utils/finalVersion.js:22-36`；`用例/02:60-65`；BR-37/39/83。

### ADR-08　旧接口 410 与历史数据迁移（不做旧裁定适配器）
- **约束与目标**：旧 `POST /tasks/:id/adjudicate` 一次调用混装命题/关系裁定与 `version/reject/relabel/expert` 四模式（`routes/adjudications.js:10-95`），与 D2 两阶段模型不可兼容；`utils/finalVersion.js:132,347-352` 每次新插 `final` 版本且把裁定人写成 `annotator_id`（R3:549）；迁移要求可回滚、可对账（A-16）。
- **备选**：(A) 旧接口保留业务适配器映射为新流程；(B) 旧接口 P2 起 410、P3 删除；数据迁移 1:1:1 + legacy 只读。
- **决策**：选 B（A-16）：P2 起旧接口返回 410 `GONE_USE_PHASED_ADJUDICATION`，P3 删除；`tasks` → `documents`+`tasks`+`task_documents` 1:1:1；`task_assignees`/`task_adjudicators` → `task_document_members`；`labels` 10 行 → v1.2 `guideline_element_types` 种子，`labels` 更名 `labels_legacy` 只读；旧 `annotation_versions` 拆个人命题版/个人关系版（关系版基于迁移出的唯一命题集）；旧 `adjudications.decisions_json` 尽量映射 `adjudication_items`，失败留 `legacy_decisions_json` 只读；旧 `exports` 回填 `snapshot_id`；旧列在旧表只读保留一阶段后删除。
- **代价**：P2–P3 过渡期新老数据并存，读路径需兼容视图；历史裁定若无法映射只能只读留档（不可再走新流程导出）；迁移脚本需专门测试。
- **检验**：迁移脚本幂等执行 2 次结果一致；行数/人数/版本数对账通过；旧接口返回 410 且不产生任何行；`labels_legacy` 只读且 POST/DELETE `/labels` 失效；回滚开关切回旧路由后旧流程可用。
- **关联需求与代码证据**：`routes/adjudications.js:10-141`、`utils/finalVersion.js:122-399`、`database/schema.sql:59,110-123,188-203,208-221`。

### ADR-09　前后端契约与前端单文件拆分
- **约束与目标**：SRS 3.1.4 要求 REST+JSON、HTTPS、CORS 白名单禁 `*`、幂等键、统一 `code/message/traceId` 与 401/403/409/422（`需求/_src/02:47-55`）；现状 `utils/response.js:1-11` 无 traceId、业务失败默认 HTTP 200+`code:1`，`app.js:27` CORS 默认 `*`；前端 7405 行单文件（`frontend/index.html:4384,7405`）。
- **备选**：契约 (A) 沿用 `{code:0|1}`；(B) GraphQL/RPC；(C) REST+JSON + 信封 `{code,bizCode,message,data,traceId}` + `/api/v1` 前缀。前端 (X) 一次性重写；(Y) 只整理单文件；(Z) 原地渐进拆分到 Vite + SFC。
- **决策**：契约选 C（A-14：成功 HTTP 200+`code:0`，失败 `code=HTTP`+`bizCode`，`kernel/http/errors.js` 唯一源）；前端选 Z（A-01）：`views/components/api/stores/domain(charIndex)`，节奏见 §2.5（P1 `api/`+`domain/`，P2 标注/裁定组件与 `stores`，P4 全量 `views` 与教学）。
- **代价**：引入 Vite 构建与 CI 步骤；过渡期单文件与 SFC 并存；错误信封由 `code=1` 改 `bizCode` 需同步改前端错误分支（具体行号待 R3/前端核实）；OpenAPI/契约测试需维护。
- **检验**：契约测试覆盖每端点成功/401/403/409/422 且均含 `traceId`；CORS 非 `*`；`npm run build` 通过且 `frontend/index.html` 不再为唯一源码；同一字符索引测试向量前后端 100% 一致。
- **关联需求与代码证据**：`需求/_src/02:47-55`、`04:28`；`server/utils/response.js:1-11`、`app.js:27,40,67-75`；`frontend/index.html:4278,4384,7405`。

---

## 4. 现状 → 目标映射与分期改造路线

### 4.1 现有 10 个路由文件

| 现有文件 | 现有路由（行号） | 目标模块 / 层 | 处置（与仲裁一致） |
|---|---|---|---|
| `routes/auth.js` | POST `/auth/login`(:35)、`/logout`(:55)、`/register`(:71)；GET `/auth/me`(:58) | `kernel/identity` → `api/auth` | 保留改造：`login/logout/me` 保留；`register` 范围外（I-AUTH-01），降为过渡本地适配器并默认关闭 |
| `routes/users.js` | GET `/users`(:11)；PUT `/users/me`(:55)、`/me/password`(:80)；POST `/me/deactivate`(:211) | `kernel/identity` → `api/users` | 改造：`GET /users` 仅返回分配候选最小字段并加鉴权；注销逻辑（`:107` 起，`:139-145` 跨表删 `exports/adjudications/annotation_versions`）改为调用 `task/annotation/export` 端口或领域事件，禁止 identity 直删业务表 |
| `routes/labels.js` | GET/POST `/labels`(:9,:35)；DELETE `/labels/:code`(:50) | `guide` → `api/guides` | POST/DELETE 下线（仅 admin 经 UC-01）；GET 降级读 `labels_legacy` 只读；类型来源改 `guideline_element_types`（A-09） |
| `routes/tasks.js` | GET `/tasks`(:119)、`/:id/labels`(:134)、`/my`(:162)；POST `/tasks`(:185)、`/:id/reset`(:389)、`/bulk-assign`(:650)、`/bulk-adjudicators`(:756)；PUT `/:id`(:366)、`/:id/assignees`(:474)、`/:id/adjudicators`(:563) | `task` → `api/tasks`（`/my-tasks` 改标准 `/tasks/my`，去掉 `app.js:57-60` URL 改写）；`/:id/labels` 过渡读绑定版本 | 改造拆分：任务容器、数据池、文书、成员分配；删除跨模块级联删（`:423-432`）与“标注者优先”静默跳过/删版本（`:303-322,522,586-612,607`），冲突一律 403/422；状态写入改经 `WorkflowPort` |
| `routes/annotations.js` | GET/PUT `/tasks/:id/annotations`(:29,:99)；POST `/:id/annotations/submit`(:177)；GET `/:id/final`(:265)、`/:id/review`(:331) | `annotation` → `api/annotations`；`:265` → `export`；`:331` → `adjudication` | 改造拆分：命题版本与关系版本分资源（`annotation_versions` stage 切分）；保存带 `version` 乐观锁；`cutComparison` 硬编码（`:390-414`）移除；`/:id/final` 改读快照；`/:id/review` 并入裁定工作台 |
| `routes/adjudications.js` | POST `/tasks/:id/adjudicate`(:10) | `adjudication` → `api/adjudications` | 废弃：P2 起 410 `GONE_USE_PHASED_ADJUDICATION`，P3 删除；替换为命题裁定/关系裁定工作台、草稿、提交、专家裁决端点（A-16/A-17） |
| `routes/documents.js` | POST `/documents/parse`(:20)、`/documents/extract-reason`(:53) | 解析引擎 → `kernel/files`；理由提取与区间回写 → `task` 文书服务 | 改造：`:62-67` 直写 `tasks` 改为 `task` 文书服务校正理由区间并写审计（BR-15 原文哈希不变）；补 `creatorRequired`/`AccessPort` |
| `routes/exports.js` | POST `/exports`(:559)；静态 `/exports`（`app.js:32`） | `export` → `api/exports`；产物存取/受控下载 → `kernel/files`；快照读取 → `kernel/snapshot` | 改造：任务级导出校验全部文书已裁定 + manifest 聚合；`positions` 覆盖改 422；同名不覆盖（`:645-652`）；`guideline_version` 取绑定版本/快照（`:701` 硬编码移除）；静态 `/exports` 下线（A-07） |
| `routes/teaching.js` | GET/POST `/teaching/practice`(:9,:33) | `teaching` → `api/teaching` | 改造扩展：加固 `assertTeachingAccess`（学生不见标准答案 `:12-26`），拆练习/题目/标准答案/作答/比对/复评/统计/导出；P4 落 `teaching_*` 独立表 |
| `routes/admin.js` | GET `/admin/users`(:39)；PUT `/admin/users/:id/creator`(:66)；GET `/admin/audit-logs`(:122)；POST `/admin/users/:id/deactivate`(:170) | 用户与授权 → `kernel/identity`；审计查询 → `kernel/audit` → `api/admin` | 保留改造：`requireAdmin`（`:22-36`）并入 `kernel/identity`；新增 `canExport` 授予/收回（RID-F5-07）；审计写入改 `AuditService.record`，查询加 `event_type/trace_id` 过滤 |

### 4.2 现有 12 张表

| 现有表（`database/schema.sql`） | 目标归属模块 | 处置 | 说明 |
|---|---|---|---|
| `users`(:27-43) | `kernel/identity` | 保留改造 | 账号主体；账号级角色/`teaching_role`/`canExport`/`version`；外部身份映射 |
| `tasks`(:48-73) | `task` | 改造 | 任务容器：去 `source_text/reason_*/doc_type/labels_json/adjudicated/final_annotation_version_id/annotation_submitted`；加 `guideline_version_id NOT NULL`、`status`（9 态投影缓存）、`expert_referral_enabled/expert_backfill_days`、`version` |
| `task_assignees`(:78-88) | `task` | 合并迁移 | 迁入 `task_document_members`（`member_role='ANNOTATOR'`），挂 `task_document_id` |
| `task_adjudicators`(:94-105) | `task` | 合并迁移 | 迁入 `task_document_members`（`member_role='ADJUDICATOR'`，`adjudicator_slot` 每文书恰 1）；移除 `uk_task_adjudicators_task`（`:101`）的每任务语义 |
| `labels`(:110-123) | `guide` | 迁移/废弃 | 10 行（`:259-269`）迁为 v1.2 `guideline_element_types` 种子；本表更名 `labels_legacy` 只读；`tasks.labels_json` 回填后只读一阶段删除 |
| `annotation_versions`(:128-143) | `annotation` | 改造 | 挂 `task_document_id`；加 `stage PROPOSITION|RELATION`、`status`（个人命题版 LOCKED/个人关系版 SUBMITTED）、`unique_proposition_set_id`（关系阶段必填，复合 FK）、`version` |
| `propositions`(:148-165) | `annotation` | 改造 | 仅个人命题版行；标签改 `primary_type_id/secondary_type_id` FK→`guideline_element_types(id)` + 冗余 code；区间 `INT UNSIGNED` + `CHECK(end_index>start_index)` |
| `relations`(:170-183) | `annotation` | 改造 | 去 `endpoints` JSON 与 `expression` 冗余；增 `status`/`status_reason`/`active_dedup_key` 生成列唯一索引（仅 ACTIVE 参与）；端点入 `relation_endpoints`（`proposition_id`→`unique_propositions(id)` 复合 FK，A-04） |
| `adjudications`(:188-203) | `adjudication` | 拆分改造 | 会话头：`(task_document_id, stage, round_no)` 唯一、`status`、`version`、`idempotency` 由 `idempotency_records` 统一；明细 → `adjudication_items`；专家 → `expert_referrals`；旧 `decisions_json` 映射失败留 `legacy_decisions_json` 只读（A-16） |
| `exports`(:208-221) | `export` | 改造 | 加 `task_id`、`task_document_id`、`snapshot_id`、`manifest_json`（`snapshot_ids[]`）、`guideline_version_id`；只增不改不删（BR-64）；旧行回填 `snapshot_id` |
| `teaching_practices`(:226-236) | `teaching` | 改造 + P4 拆分 | 加 `class_id`、发布状态、标准答案版本；P4 新增 `teaching_*` 同构物理隔离表（A-03） |
| `audit_logs`(:241-253) | `kernel/audit` | 保留改造 | 加 `event_type`（9 类 + ACCESS_DENIED）、`before_json/after_json`、`result`、`trace_id`、`ip`；仅 INSERT 权限（RID-G-02） |

新增表：`documents`、`task_documents`、`task_document_members`、`guideline_versions`、`guideline_element_types`、`guideline_relation_types`、`unique_proposition_sets`、`unique_propositions`、`unique_relation_sets`、`unique_relations`、`unique_relation_endpoints`、`relation_endpoints`、`proposition_mappings`、`diagram_layouts`、`adjudication_items`、`expert_referrals`、`export_snapshots`、`idempotency_records`；P4：`notifications`、`teaching_*`。

### 4.3 分期改造路线（P1–P4）

| 阶段 | 目标 | 改动范围 | 可运行验收标志 | 风险与回滚 |
|---|---|---|---|---|
| **P1 基线、契约与数据模型** | 落地地基：Vite 壳 + `frontend/src/{api,domain}`；`kernel/{http,tx,identity}` 骨架（信封/错误码/事务/幂等表/权限两层接口）；迁移：`guideline_*` 三表 + v1.2 种子、`documents`/`tasks`/`task_documents`/`task_document_members` 拆分 1:1:1、`labels→labels_legacy`、`tasks.labels_json→guideline_version_id` | `database/migrations/*`、`server/kernel/{http,tx,identity}`、`server/modules/guide` 最小发布/查阅、`frontend/src/{api,domain}`；旧路由保留经兼容视图读新表 | 迁移脚本幂等执行 2 次结果一致；任务数/每任务标注与裁定人数/版本数对账相等；现有 10 组路由 smoke 通过；v1.2 PUBLISHED 且新任务可绑定；信封含 `traceId`、成功 `code:0` | 风险：迁移丢数/字段错位、双写读旧写新不一致。回滚：迁移前全量 `mysqldump`；旧表保留 `*_legacy` 只读 + 特性开关切回旧路由；旧列 P2 结束前不删 |
| **P2 四阶段状态机、服务层与端口** | 业务规则从路由抽到 `modules/*/service`；落地 A-02/A-05/A-06：9 态/11 态状态机与 `WorkflowPort.apply`、`AnnotationResultPort` 四方法、`relations.status` 阻断集合与修订唯一命题集、`domain/{proposition,relation,diagram,granularity}`、`expert_referrals`、`idempotency_records`；旧 `POST /tasks/:id/adjudicate` 起 410；前端拆标注/裁定组件 | `modules/{guide,task,annotation,adjudication}`、`server/domain/*`、`modules/*/api`；`frontend/src/components`（标注工作台+裁定面板）、`stores` 初版 | 命题标注→命题裁定（唯一命题集）→关系标注（基于唯一命题集）→关系裁定（唯一关系集+快照冻结）端到端可运行；单版本裁定、嵌套端点、J/M 二选一、修订触发 `PENDING_RELABEL/PENDING_TIE` 阻断清零、`PROP_ADJ_SUSPENDED` 挂起、迟到版本 409、幂等并发仅 1 条生效；dependency-cruiser 0 违规；`modules/*/api` 无 SQL | 风险：D2 状态词/联动条目遗漏、`annotation` 体量大、性能（关系提交 ≤2s、图示首帧 ≤3s，`需求/_src/04:11-12`）。回滚：按文书粒度灰度开关切回旧流程；旧表与旧路由保留至 P2 验收；状态迁移脚本可逆（状态映射表双向） |
| **P3 权限、审计、快照导出收口** | 全端点服务端权限（`PermissionService` + `task.AccessPort`）；9 类审计 + ACCESS_DENIED；导出只读快照/任务级 manifest/重复导出复用；`/exports` 受控下载；旧 `POST /tasks/:id/adjudicate` 删除；旧 `labels` 写接口与静态 `/exports` 下线；CORS 白名单 | `kernel/{identity,audit,snapshot,files}`、`modules/export`、`api/admin`（`canExport` 授予）、`app.js` 挂载调整 | 越权直访 100% 403 且有 ACCESS_DENIED 审计；9 类事件可查字段完整；同幂等键重放一致；未裁定/部分文书未裁定导出 409；重复导出 `snapshot_id` 相同、`exports` 仅增；`/exports` 未授权 403；100 条 UTF-16 索引抽样前后端全等；CORS 非 `*` | 风险：权限收紧误伤既有角色/候选列表、审计失败是否阻断（RID-G-02/I-LOG-01“不吞异常”需定事务策略）、PNG/JPG 渲染库选型（§5）。回滚：权限先审计模式（只记录不拒绝）再切强制；快照为新增表不影响旧导出；`/exports` 受控下载保留旧路径开关一个迭代 |
| **P4 教学支持与前端收口** | `teaching` 全量（练习/标准答案版本/临时副本/作答/机器差异项不判对错/10% 差异度/复评双轨/四维统计与 CSV·PDF/针对性练习/通知）；`teaching_*` 物理隔离表；前端 `views/stores` 收口为 Vite 构建产物由后端托管；`kernel/notify` 增补 | `modules/teaching` + `teaching_*` 表、`kernel/notify`、`api/teaching`；`frontend/src/views/*`、`stores/*`；`app.js:40` 指向 `frontend/dist` | UC-16～18 主流程与异常（跨班隔离、超时/断网草稿、重复提交、复评双轨、统计口径）通过；生产表零教学行（表归属检查）；`frontend/index.html` 不再为唯一源码；通知失败不阻塞主流程 | 风险：教学需求面大且含 TBD（TBD-02 差异度参数、TBD-03 回流，`需求/_src/04:214-215`）；前端拆分回归。回滚：teaching 独立模块与表可整体关闭不影响生产；旧单文件静态入口保留一个发布周期 |

依赖：P1 → P2 → P3 串行（P3 审计/快照依赖 P2 服务层与端口）；P4 教学后端可与 P3 并行（只依赖 `guide`、`annotation` 只读端口与 kernel），前端 `views` 收口放最后。

### 4.4 对需求基线的联动修订（架构相关部分，完整清单按 A-18 由 R2/R4 汇总）

技术栈三处（ADR-01）：`需求/_src/01_引言与总体描述.md:141`、`需求/_src/04_非功能与附录ABC.md:26`、`需求/_src/02_功能需求_F1-F3.md:37`（I-DB-01 “JDBC”→ mysql2）。v1.1→v1.2 三处：`01:158`、`04:170`、`用例/05:9`。10% 口径：`04:190`、`用例/05:29`。D2/D3 架构相关：`用例/00:67` 状态词表（任务 8→9 态、文书 11 态）、RID-F2-11（`02:133`）、RID-F3-08/09/16（`02:172,173,180`）、RID-F4-07/08/11/12（`03:32-34,36,37`）、BR-35/53/56/82/84/87（`用例/02:61,65,85-92`；`03:41-42`）、RID-F5-02（`03:65`）。现状差异记录：`app.js:27` CORS `*`、`app.js:32` 静态 `/exports` 先于认证（P3 修复）。

---

## 5. 遗留风险与最薄弱假设；需拍板事项

**遗留风险与最薄弱假设（3 条）**
1. **`annotation` 聚合体量与 A-10 条件未敲定**：`annotation` 同时拥有 11 张表（命题/关系/唯一集/映射/布局）与 4 个端口方法，是全系统最重模块；若主控合并稿把 `PropositionSet`/`RelationSet` 写进共享 `server/domain`（A-10 字面），`adjudication` 将出现绕过端口直接 import 聚合的第二入口，依赖边 E-04 与 ADR-05 需返工。需在合并稿一句话钉死（见下）。
2. **状态机与 D2 联动清单的“五处一致”成本**：任务 9 态/文书 11 态、11 个事件、修订/挂起/迟到版本分支要在 R2 迁移表、R3 DDL、R4 场景、前端 Badge、用例/SRS 联动修订五处同时一致（A-05/A-18）；任何一处沿用旧 8 态或旧“待命题裁定”措辞，都会造成追溯/断言断链。P2 验收前用“状态词一致性检查脚本”扫全仓库。
3. **旧数据迁移假设**：假设现有库数据量小或为空、可停机一次性迁移（`docs/setup.md:17-18` 初始化脚本不含演示数据；真实部署数据量**待核实**）；若已有复杂历史裁定，`decisions_json → adjudication_items` 映射失败只能留 `legacy_decisions_json` 只读，且旧 `annotation_versions` 拆关系版需合成唯一命题集，迁移脚本复杂度与回滚风险上升。

**需主控/用户拍板（≤3 条，附推荐）**
1. **A-10 聚合驻留位置**：推荐 `PropositionSet`/`RelationSet` 驻留 `modules/annotation/domain`，只经 `AnnotationResultPort`/`AnnotationQueryPort` 对外；共享 `server/domain` 只放无状态纯规则（`RelationValidator`/`RelationKeyPolicy`/`DiagramConsistencyChecker`/`PropositionMappingPolicy`/`OverlapPolicy`/`GranularityCalculator`）。理由：与 A-02“adjudication 只写自己的表、经端口”和 A-17“`FinalSetBuilder` 为 annotation 内部实现”一致；否则 E-04 失去意义。
2. **`kernel/notify` 与 `notifications` 表**：A-01 的 kernel 清单为 `{identity,audit,snapshot,tx,http,files}`，未含通知；RID-G-03 要求站内通知（`需求/_src/04:65`）。推荐作为 **P4 增补子包**（`kernel/notify` + `notifications` 表），公开给 `task/adjudication/export/teaching`，不改变任何既有依赖方向与表所有权。
3. **PNG/JPG 导出实现选型**：现状仅 JSON/Excel/SVG（`routes/exports.js:564`），RID-F5-03 要求 PNG/JPG/SVG（`需求/_src/03:66`）。推荐服务端由快照 SVG 栅格化（`sharp` 或 `resvg`，P3 验证）；若压测不达标则降级为前端 canvas 渲染 + 服务端快照哈希校验并在文档标注降级方案。

---

## 6. 对合并稿的一句话结论

**评分项 1（体系结构与模块划分）**：按 20 分档基本可稳——分层图、六模块职责表、E-01～E-37 同源依赖边清单、kernel/domain 清单、外部依赖与现状 10 路由/12 表映射齐备，前提是合并稿采用 §2.1/§2.2 的最终表名、状态词与端口名且不再引入新模块/旧名。**评分项 2（架构选择与理由）**：9 条 ADR 均按“约束与目标/备选/决策/代价/检验/证据”完整成文，20 分档可期；仍缺两点收尾——① A-10 聚合驻留位置一句话敲定（否则 ADR-05/ADR-07 端口图有歧义）；② §4.4 的 SRS 三处技术栈与 D2 联动修订必须在合并稿“对需求基线联动修订”节实际落字，否则“设计与 SRS 一致”会被质疑。
