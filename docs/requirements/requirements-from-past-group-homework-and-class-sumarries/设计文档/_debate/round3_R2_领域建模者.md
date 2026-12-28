# Round 3 · R2 领域建模者：最终定稿（对象职责与信息隐藏 · 状态机 · 实体模型）

> 依据：`round2.5_arbitration_draft.md` A-01～A-18（只读）；D1–D4、v1.2、10% 实现按仲裁执行。方法名与参数以 **A-17 注册表**为准，三处（本文件职责表 / R3 接口签名 / R4 顺序图）逐字一致。
> 证据记号：`01_F1-F2` 等＝`作业/用例/*.md`；`_src/02` 等＝`作业/需求/_src/*.md`；`REPO:`＝`legal-argument-annotation-system`；`R1/R3/R4:Lxx`＝Round 1 草案行号；`A-xx`＝仲裁条目。未核实处标“待核实”。

---

## 1. 对仲裁 A-01～A-18 的表决

| 编号 | 表决 | 一句话理由 | 对自身产物的具体影响 |
|---|---|---|---|
| A-01 | 接受 | 模块化单体 + 7 层依赖 `kernel/domain ← guide ← task ← annotation ← adjudication ← export`、`teaching` 侧挂，与我“唯一集归 `annotation`、无环”的立场一致（round2 §3 S2） | §2 职责表“表归属/协作”列按六模块 + `kernel`/`domain` 拆包重写；O-02 起不再出现 `annotation_sets` 物理表；task 包对象只持 ID（§2.3） |
| A-02 | 接受 | 过程归 `adjudication`、结果集归 `annotation`，经 `AnnotationResultPort` 同事务写；`FinalSetBuilder` 降为 `annotation` 内部实现，正合我 round2 S2 | §2 新增 `AnnotationResultPort`/`FinalSetBuilder` 两个方法行；§3 迁移表落库列写 `commitUniquePropositionSet/commitUniqueRelationSet/reviseUniquePropositionSet`；§5 `unique_*` 表归 `annotation` |
| A-03 | 接受 | 生产分表（我在 round2 M1 已撤回单表主张）；`annotation_sets` 仅作 `domain` 抽象（`AnnotationSet/PropositionSet/RelationSet`）；教学 P4 独立 `teaching_*` 同构物理隔离，满足 D-12 | §2 `AnnotationSet` 标为“domain 抽象、无物理表”；§5 删除我 Round 1 的 `annotation_sets`/`set_layouts`/`exercises` 物理表清单，改为仲裁 25 表；§3 命题子状态落 `annotation_versions.status` 而非 `annotation_sets.set_type` |
| A-04 | 接受（S/A 方向待核实 PDF） | `ordinal` 0 起、`endpoint_role`、`endpoint_type` 统一、恰一引用/重复/自引用 CHECK、个人关系端点改指 `unique_propositions(id)` + 基线集复合 FK、去除 `endpoints` JSON 与 `expression` 冗余列——O-01/O-05 全部被吸收 | §5 `relation_endpoints`/`unique_relation_endpoints` 行按此列约束；§4 BR-39 写入 `active_dedup_key` 与嵌套同版复合 FK；`expression` 改为端点派生（仅展示）；§7 假设 1 改“PDF 逐字待核” |
| A-05 | 接受 | 任务 9 态、文书 11 态、任务态为投影缓存、`WorkflowPort.apply(tx, taskDocumentId, event, actor)` 唯一写入口、挂起态 `PROP_ADJ_SUSPENDED` 以事件 `PROPOSITION_FINALIZE_REOPENED/RELOCKED` 进出——仲裁把我 round2 删掉的挂起态以更清晰的事件对恢复，我接受并给出完整迁移表 | §3 全文重写：9 态/11 态表 + 23 行迁移事件表 + 投影伪代码；§1 `PROP_ADJ_SUSPENDED` 不再用“仅 409 指纹”表达，改回显式态；§2 `WorkflowPort.apply` 为 O-03 方法 |
| A-06 | **有条件接受** | 接受 ① 修订 `revision_no+1` 与旧集 `SUPERSEDED`、② 阻断集三源、③ 待重映射不阻断、④ `relations.status/status_reason` 与 `active_dedup_key` 生成列唯一索引；**条件**：`PENDING_EXPERT` 不是 `relations.status` 的取值而是 `expert_referrals.status` 派生项，枚举需定名（见 §1.1 备注 1） | §2 `PendingBlockChecker.collect` 输出结构；§3 关系子状态表与阻断表；§4 BR-39 的 `active_dedup_key` 生成列公式；§5 `relations.status`、`expert_referrals.status` 行 |
| A-07 | 接受 | 冻结时机＝UC-12 提交事务内、每文书一份 `export_snapshots UNIQUE(unique_relation_set_id)`、内容装配归 `AnnotationResultPort.buildFinalSnapshotSource`、`export` 只读快照；任务级导出聚合 `manifest_json.snapshot_ids`、部分未裁定 409 | §2 新增 `SnapshotService`/`ExportService` 行并写死 `freeze(tx, source)`；§3 E21 导出迁移行；§6 增 RID-F5-02/06 联动注记 |
| A-08 | 接受 | 单表 `task_document_members` + `UNIQUE(task_document_id,user_id)` 守 BR-50；`adjudicator_slot` 每文书恰 1 名裁定人（与我 round2 M5 一致）；`PermissionService`（kernel，不读业务表）+ `task.AccessPort` + `AssignmentPolicy.checkExclusive` + 硬约束四层，拒绝而非“标注者优先”静默跳过（R4 L-10） | §2 `PermissionService`、`AccessPort`、`AssignmentPolicy` 方法与表归属；§4 简表 BR-50 owner；§5 `task_document_members` 行 |
| A-09 | **有条件接受** | 接受 `guideline_` 前缀三表、`PARSING/PENDING_CONFIRM/PUBLISHED/DISABLED`、`annotation_enabled=0` 登记 IS/Non、v1.2 种子、`labels_legacy` 只读、`tasks.guideline_version_id`；**条件**：`primary_type_id/secondary_type_id` 仅单列 FK→`guideline_element_types(id)` 只能证明“类型存在”，不能证明“来自所绑版本”（BR-24/RID-F3-04）；须在 `propositions`/`unique_propositions` 冗余 `guideline_version_id` 并改复合 FK（见 §1.1 备注 2、§5.4） | §5.4 专门结论段；§5 `propositions`/`unique_propositions` 行列 `guideline_version_id` + 复合 FK；§2 `GuidelineVersion.resolveElementType` 为第一道校验 |
| A-10 | 接受 | `RelationValidator`/`RelationKeyPolicy`/`RelationSet`/`PropositionSet`/`DiagramConsistencyChecker`/`PropositionMappingPolicy`/`OverlapPolicy` 全放共享 `domain/`；`RelationValidator` 只做结构、BR-87 唯一出口是 `DiagramConsistencyChecker` | §2 对象归属列全部标 `domain/*` 或 `annotation.domain`；§4 BR-39 与图示职责切开；O-08 被吸收 |
| A-11 | 接受 | 五项谓词 + 空关系声明豁免（`declare_no_relation=true` 且理由去空白 ≥10 字，仍校验 ①②③）正是我 round2 S6 的定稿；未声明→422 | §3 E20 守卫、§4 简表 BR-56/87 owner 与变化点；§6 同步 BR-56/RID-F4-07 文案 |
| A-12 | 接受 | 独立 `expert_referrals`（PENDING/SUSPENDED/RESOLVED/WITHDRAWN + `chk_er_resolved`）+ `adjudication_items` 引用；不建账号/角色/权限位；超时只挂起 | §2 `ExpertReferralService.createOrBackfill/withdraw`；§3 专家子状态表；§5 `expert_referrals` 行 |
| A-13 | 接受 | 独立 `idempotency_records(scope,scope_key,idem_key)` + `request_hash`/`result_json`，同事务写、失败回滚不留记录；`task_documents.version`/`adjudications.version` 乐观锁 | §2 增 `kernel/tx IdempotencyService` 说明；§3 迁移表守卫列写乐观锁与幂等键；§5 `idempotency_records` 行 |
| A-14 | 接受 | 成功一律 200+`code:0`、`data.replayed` 区分重放；409/422 二分（状态前置/并发/阻断→409，内容规则→422）清晰且兼容现有前端 `code===0` | §3 迁移表与新版本拒收行用 409 `CONFLICT_NEW_VERSION_ARRIVED`；§4 错误码引用 `VALIDATION_*`/`CONFLICT_*` |
| A-15 | 接受 | 10% 颗粒度放 `domain/granularity` 纯函数、主输入阶段＝UC-11 命题裁定工作台（此时多人独立标注期已过，不泄他人版本，BR-27 不破），UC-12 只算关系结构子指标，仅提示、不进 `RelationValidator`、缓存表可选 | §3 E14 备注“关系子指标仅提示”；§4 简表本项不占规则行；§6 10% 口径两处改为“实现、提示不阻断、参数 TBD-02” |
| A-16 | 接受 | 旧 `POST /tasks/:id/adjudicate` 不设适配器，P2 起 410 `GONE_USE_PHASED_ADJUDICATION`；1:1:1 拆分迁移、旧 `decisions_json` 留 `legacy_decisions_json` 只读 | §5 `adjudications`/`adjudication_items` 行标迁移列；§6 增旧接口迁移注记一条 |
| A-17 | 接受 | R3 Round 1 签名为唯一注册表；`operatorId` 统一语义、资源标识 `(taskId, documentId)`、服务返回 `taskDocumentId` | §2 方法列逐字抄 A-17（`getRelationWorkspace/saveRelationDecisions/submitRelationAdjudication/...`）；不使用我 Round 1 的 `tryAddRelation(draft, baseline)` 之类“设计层昵称”（聚合内部方法保留为 `RelationSet` 域方法，不对外） |
| A-18 | 接受 | TC 编号归 R4 注册表；联动清单由我 Round 1 C1–C32 与 R1 Round 2 §3.8 合并，本轮在 §6 收敛为 34 行终稿 | §6 全表重写为终稿（只留最必要条目，注明“设计阶段同步修订”） |

### 1.1 两条“有条件接受”的替代细节（替代方案 + 证据 + 影响范围）

**备注 1（A-06：阻断枚举定名，不构成反对）**
- 替代方案：`relations.status ENUM('ACTIVE','PENDING_RELABEL','PENDING_TIE') NOT NULL DEFAULT 'ACTIVE'`；**不把 `PENDING_EXPERT` 写进 `relations.status`**。UC-12 阻断集合由 `PendingBlockChecker.collect(tx, taskDocumentId, roundNo)` 三源聚合：`relations.status IN ('PENDING_RELABEL','PENDING_TIE')` ∪ `expert_referrals.status IN ('PENDING','SUSPENDED')`；空关系未声明、图示/角色图失败由 `RELATION_ADJUDICATION_SUBMITTED` 守卫返回 422，不进入 409 阻断清单。
- 证据：A-06 自身括号“（或统一名 `PENDING_ADJUDICATION`）”留了未定项；专家条目生命周期和回填理由在 `expert_referrals`（A-12），若把 `PENDING_EXPERT` 同时写入 `relations.status` 就是两处真相；BR-39⑦ 只用“待裁”一个词（`02_F3-F4:65`），BR-59 用“待回填/挂起”（`03_F4-F6:64`）。
- 影响范围：R3 DDL `relations.status` 枚举 3 值 + `relations.status_reason`；`PendingBlockChecker.collect` 返回 `BlockingItem[]{source:'RELATION'|'EXPERT', relationId?, referralId?, status}`；R4“阻断未清零”场景的 DB 断言行按 `relations.status` 与 `expert_referrals.status` 分开写；`unique_relations` 不需要 `status`（提交时一次性物化，恒 `ACTIVE`）。

**备注 2（A-09：标签外键的版本一致性，不构成反对）**
- 替代方案：`propositions` 与 `unique_propositions` 增 `guideline_version_id BIGINT UNSIGNED NOT NULL`（由 `annotation_set` 所属任务/文书继承，写入时服务回填），`guideline_element_types` 增 `UNIQUE KEY uk_get_ver_id (guideline_version_id, id)`；两表建 `FOREIGN KEY (guideline_version_id, primary_type_id) REFERENCES guideline_element_types(guideline_version_id, id)` 与 `(guideline_version_id, secondary_type_id)`（可空）；`relations`/`unique_relations` 同法对 `guideline_relation_types(guideline_version_id, id)`。`annotation_enabled=1`（IS/Non 不设入口）无法用 FK 表达，仍由服务层 `GuidelineVersion.resolveElementType(code,'proposition')` 校验 + 已发布版本不可变（A-09）保证。
- 证据：A-09 原文只写“以 `primary_type_id/secondary_type_id` 外键指向 `guideline_element_types(id)`”；BR-24“命题类型必须来自任务所绑指南版本”（`02_F3-F4:21`）、RID-F3-04（`_src/02:168`）、UC-06 5a“所选类型不在当前版本：拒绝”（`02_F3-F4:20`）；单列 FK 无法阻止同一 id 跨版本误用，而 `unique_propositions` 在修订 `revision_no+1` 后仍可能引用旧版本类型（A-06）。
- 影响范围：R3 DDL 3 张表各加 1 列 + 2 个复合 FK；`guideline_element_types` 增 1 个唯一键；写入路径多一次“从任务取 `guideline_version_id`”的冗余赋值（`FinalSetBuilder`/命题保存服务）；R4 场景“类型非法”从 422 服务码升级为“服务 422 `VALIDATION_TYPE_NOT_IN_VERSION` + DB 1452 兜底”。成本 1 列 ×3 表，换取 BR-24 的结构强制，值得。

---

## 2. 对象职责定稿（评分项 3 正文）

### 2.1 核心对象职责表（方法名与参数对齐 A-17 / A-10）

| # | 对象（包） | 职责（一句话） | 掌握的信息（信息专家） | 关键方法签名 | 协作对象 | 表归属 |
|---|---|---|---|---|---|---|
| O1 | **GuidelineVersion**（`modules/guide`） | 一个已发布不可变的指南版本，是全部类型编码、层级、元数与有序性的唯一权威 | `version_code`、四态状态机、发布后锁定标志、`guideline_element_types`（含 IS/Non 登记）、`guideline_relation_types(min_arity/max_arity/ordered)` | `listTypes(): GuideType[]`；`resolveElementType(code: string, kind: 'proposition'\|'non_proposition'): ElementType`（非法抛 `TypeNotInVersion`）；`resolveRelationType(code: 'S'\|'A'\|'J'\|'M'\|'I'): RelationType`；`assertSelectable(now: Date): void`；`isLockedByReference(): boolean` | O3 `Task`、O6 `PropositionSet`、O8/O10 `RelationValidator`、O15 `Exercise` | `guideline_versions`、`guideline_element_types`、`guideline_relation_types` |
| O2 | **Document / DocumentPool**（`modules/task`） | 数据池中的裁判文书原件；对“原文、哈希、裁判理由区间”负全责 | `source_text`、`content_hash`、`reason_start/end`（UTF-16 码元、`[start,end)`）、`text_length_utf16` | `DocumentPool.import(file: UploadedFile): Document`；`Document.sliceVerbatim(start: number, end: number): string \| null`（BR-22）；`Document.assertWithinReason(start: number, end: number): void`（BR-21）；`Document.reasonRange(): CharRange` | O6 `PropositionSet`、O18 `ExportSnapshot` | `documents` |
| O3 | **Task / TaskDocument + WorkflowPort**（`modules/task`） | 任务容器 + 每份文书的独立流转单元；**状态迁移唯一写入口** | 任务 `guideline_version_id`、`expert_referral_enabled/days`、聚合态；文书 11 态、`round_no`、`version`、成员与角色 | `WorkflowPort.apply(tx, taskDocumentId: number, event: DocEvent, actor: OperatorId): {docStatus, taskStatus, docVersion}`；`Task.projectedStatus(): TaskStatus`；`TaskDocument.assignMember(...)`；`AssignmentPolicy.checkExclusive(docId: number, annotatorIds: number[], adjudicatorIds: number[]): RoleConflict[]`；`AccessPort.check(userId: number, taskDocumentId: number, action: Action): boolean` | O1、O4、O12 `AdjudicationService`、O19 `PermissionService` | `tasks`、`task_documents`、`task_document_members` |
| O4 | **AnnotationSet**（`annotation.domain`，**抽象**） | 六类结果（个人命题/唯一命题/个人关系/唯一关系/标准答案/学生作答）的公共概念父；**不建物理表**（A-03） | 归属（文书/题目）、归属人、`version_no/round_no/revision_no`、状态、`based_on` 指针 | `lock(): void`；`assertMutable(): void`；`basedOn(): AnnotationSet \| null`；`isFormed(): boolean` | O6、O9、O15 | 无（映射到 `annotation_versions` / `unique_*` / `teaching_*`） |
| O5 | **FinalSetBuilder / AnnotationResultPort**（`modules/annotation` 对外端口，内部实现） | `adjudication` 写入结果集的唯一通道：装配唯一命题集/唯一关系集、修订唯一命题集、装配快照源 | 个人版本集合、映射结果、指南版本、修订差异集 | `AnnotationResultPort.commitUniquePropositionSet(tx, cmd: CommitPropSetCmd): Result`；`commitUniqueRelationSet(tx, cmd: CommitRelSetCmd): Result`；`reviseUniquePropositionSet(tx, cmd: RevisePropSetCmd): RevisedSet`；`buildFinalSnapshotSource(tx, ctx: SnapshotCtx): SnapshotSource`；内部 `FinalSetBuilder.buildUniquePropositionSet(tx, cmd)` / `buildUniqueRelationSet(tx, cmd)` | O12 `AdjudicationService`（调用方）、O6、O9、O10、O17 `SnapshotService` | 写 `unique_proposition_sets`、`unique_propositions`、`unique_relation_sets`、`unique_relations`、`unique_relation_endpoints`、`proposition_mappings` |
| O6 | **PropositionSet**（`annotation.domain` 聚合根） | 持有某一结果的全部命题，守卫“区间内、原句切片、两两不重叠、类型属所绑版本”四条不变量（BR-21/22/23/24） | 成员命题的 `[start,end)`、text、类型 id、来源、`mapping_status`；所属 `Document` 与 `GuidelineVersion` | `PropositionSet.checkCandidate(candidate: {start:number; end:number; text:string; primaryTypeId:number; secondaryTypeId?:number}, doc: Document, guideline: GuidelineVersion): ConflictResult`；`PropositionSet.assertValidForLock(doc: Document, guideline: GuidelineVersion): ValidationReport`；`addProposition(...)`/`mergePropositions(...)`（`annotation.service` 内调） | O2、O1、O7 `OverlapPolicy`、O9 | `annotation_versions`(PROPOSITION) + `propositions`；`unique_proposition_sets` + `unique_propositions`（同构装配） |
| O7 | **OverlapPolicy**（`domain/proposition`，纯函数） | 区间重叠判定与冲突定位的唯一实现：`a.start < b.end && b.start < a.end`（端点相接不算重叠） | 无状态 | `isOverlapping(a: CharRange, b: CharRange): boolean`；`conflicts(candidate: CharRange, existing: CharRange[]): number[]` | O6、O2 | 无 |
| O8 | **Proposition**（`annotation.domain` 实体/值对象） | 命题条目：编号、片段、索引、标签 id + 冗余 code、来源、映射状态 | `prop_code`、`text`、`start/end`、`primary_type_id/secondary_type_id`、`origin`、`mapping_status` | `Proposition.range(): CharRange`；`Proposition.isSameSpan(other: Proposition): boolean`；`Proposition.labelPath(): [string, string \| null]` | O6、端点 | `propositions`、`unique_propositions` |
| O9 | **RelationSet**（`annotation.domain` 聚合根） | 持有本版本全部关系与端点；版本内判重、键重算、归并、修订重校验（BR-39/82/83） | 本版本 `relations` + `relation_endpoints`、`dedup_key`、`status`、嵌套 DAG、基线唯一命题集 | `RelationSet.tryAddRelation(draft: RelationDraft): AddResult`；`RelationSet.canonicalKey(type: string, endpoints: EndpointRef[], guideline: GuidelineVersion): string`；`RelationSet.assertSubmittable(): ValidationReport`；`RelationSet.revalidateFor(revisedPropSet: UniquePropSet): RelabelReport`；`RelationSet.mergeFrom(others: RelationSet[]): MergeReport` | O10、O6、O1、O11、O16 `DiagramRenderer` 读 | `relations` + `relation_endpoints`；`unique_relations` + `unique_relation_endpoints` |
| O10 | **RelationValidator / RelationKeyPolicy**（`domain/relation`，薄门面 + 纯策略） | F3/F4 共用的关系结构校验门面：判重键、重复、J/M 冲突、嵌套与括号层级（BR-55） | 无状态（输入 `RelationGraph` DTO） | `RelationValidator.validate(input: {relations: RelationGraph[]; propositions: PropositionRef[]; guideline: GuidelineVersion; stage: 'F3'\|'F4'; mode: 'SAVE'\|'SUBMIT'}): ValidationReport`；`computeKey(type: string, endpoints: EndpointRef[], guideline: GuidelineVersion): string`；`detectDuplicates(relations: RelationGraph[]): Conflict[]`；`detectJmConflicts(relations: RelationGraph[]): Conflict[]`；`validateNestingAndLogic(input): ValidationReport`；`RelationKeyPolicy.keyOf(...)` | O9、O1、O12Services、O11 | 无 |
| O11 | **DiagramConsistencyChecker**（`domain/diagram`，纯函数） | BR-56/BR-87 的唯一出口：图元计数、悬空边、孤立节点、唯一根/无环、角色推导 | 无状态（输入图 + 空关系声明） | `DiagramConsistencyChecker.check(input: {propositions: PropositionRef[]; relations: RelationGraph[]; guideline: GuidelineVersion; stage: 'F3'\|'F4'; declareNoRelation: boolean; noRelationReason?: string}): DiagramCheckReport`；`deriveRoles(input): RoleReport` | O9、O12、O17（快照 `propositionRoles`） | 无（布局读写由 `diagram_layouts` 仓储负责，`DiagramRenderer` 仅前端/导出只读调用） |
| O12 | **AdjudicationService / AdjudicationSession**（`modules/adjudication`） | 命题裁定/关系裁定的过程对象：工作台聚合、逐条决策、专家裁决、提交形成唯一集与快照 | `adjudications` 行（`stage/round_no/status/based_on_version_ids/version/idempotency`）、`adjudication_items`、`expert_referrals` | `getRelationWorkspace(taskId: number, documentId: number, operatorId: number, opts?: WorkspaceOpts): RelationWorkspace`；`saveRelationDecisions(taskId: number, documentId: number, operatorId: number, cmd: {baseVersion: number; items: DecisionItem[]}): SaveResult`；`submitRelationAdjudication(taskId: number, documentId: number, operatorId: number, cmd: {baseVersion: number; declareNoRelation: boolean; noRelationReason?: string}): SubmitResult`；命题侧同构 `getPropositionWorkspace / savePropositionDecisions / submitPropositionAdjudication`（以 R3 注册表为准）；`ExpertReferralService.createOrBackfill(taskId, documentId, operatorId, cmd)`、`withdraw(...)`；`PendingBlockChecker.collect(tx, taskDocumentId: number, roundNo: number): BlockingItem[]` | O5、O9、O10、O11、O13、O17、O3 `WorkflowPort`、O19 | `adjudications`、`adjudication_items`、`expert_referrals`（只读 `annotation_versions`、`unique_*`） |
| O13 | **AdjudicationEntry / ExpertItem**（`adjudication.domain` 实体） | 单条裁定记录（采纳/重标/合并/新建/专家引用/自动通过）与专家条目状态；只追加 | `item_type/target_key/action/adopted_version_id/value_json/reason`；`expert_referrals.status/deadline/conclusion` | `Entry.isActionDriven(): boolean`（动作驱动时 `reason.trim().length >= 10`，DB `chk_item_reason` 兜底）；`ExpertItem.markPending/markSuspended/fillBack(conclusion: string, by: OperatorId)`；`ExpertItem.expire(now: Date)`（仅挂起） | O12、O18 审计 | `adjudication_items`、`expert_referrals` |
| O14 | **PropositionMappingPolicy**（`domain/proposition`，纯函数） | 唯一命题集形成后，按字符区间把个人命题映射到唯一命题（BR-84） | 无状态 | `mapBySpan(personal: PropositionRef[], unique: PropositionRef[]): MappingResult[]`（`{personalId, uniqueId \| null, status:'MAPPED'\|'PENDING_REMAP'}`）；`recheckAfterRevision(oldUnique, newUnique, mappings): MappingResult[]` | O5、O12 | 无（结果写 `proposition_mappings`） |
| O15 | **Exercise / TeachingService**（`modules/teaching`，P4） | 教学练习：组卷、版本化标准答案、发布到外部班级、作答、机器比对、教师复评；数据物理隔离 | `exercises`、`exercise_items`、发布记录、标准答案/作答（`teaching_*` 同构表）、比对与差异 | `Exercise.publishTo(classIds: number[], policy: PublishPolicy): Publication[]`（幂等、发布即锁）；`TeachingService.compare(studentSetId, standardSetId): Comparison`（只输出差异、不判对错，BR-77） | O1（只读）、O6/O9/O10/O11（复用 domain 规则，物理隔离） | `teaching_*`（P4，不共享生产结果表，A-03） |
| O16 | **DiagramRenderer**（前端 `domain/charIndex` + 导出只读渲染） | 按固定图元语义把 `DiagramCheckReport` + `diagram_layouts` 画出来；不承担校验（BR-42） | 只读图、布局、指南符号表 | `render(set: AnnotationSet, layout: DiagramLayout, guideline: GuidelineVersion): Diagram`；`locate(nodeId): CharRange`（双向联动 BR-41） | O11、O17、导出 | 读 `diagram_layouts`（写布局只经 `PUT .../layout`，`canEditLayout` 校验） |
| O17 | **SnapshotService**（`kernel/snapshot`） | 只读快照的不可变记录、去重、哈希与读取；**不做内容装配** | `export_snapshots` 行（`snapshot_json`、`content_hash`、`unique_relation_set_id` 唯一） | `SnapshotService.freeze(tx, source: SnapshotSource): {snapshotId, reused: boolean}`；`SnapshotService.loadByUniqueRelationSet(conn, uniqueRelationSetId: number): Snapshot`；`SnapshotService.findActiveByDocument(documentId: number): Snapshot \| null` | O5（source 由 `buildFinalSnapshotSource` 装配）、O12、O18 `ExportService` | `export_snapshots` |
| O18 | **ExportService**（`modules/export`） | 任务级导出：校验全部文书已裁定→聚合各文书快照→生成文件→追加 `exports` 记录；**不读活表、不接受客户端 `positions`** | `exports` 记录（只增）、`manifest_json.snapshot_ids`、`guideline_version_id` | `ExportService.export(taskId: number, operatorId: number, cmd: {format: 'JSON'\|'EXCEL'\|'SVG'\|'PNG'\|'JPG'; filename?: string}): ExportResult`；`listExports(taskId: number): ExportRecord[]` | O17（只读）、O3、O19、O20 | `exports`（只读 `export_snapshots`） |
| O19 | **PermissionService**（`kernel/identity`） | 账号级角色/`teaching_role`/`canExport` 校验与策略组合；**不读业务表** | `users`、角色码、`canExport` 授权 | `PermissionService.assertCanAdjudicate(userId: number, taskId: number, documentId: number): void`（组合 `task.AccessPort.check`）；`assertCanExport(userId: number, taskId: number)`；`assertCanManageTask`；`assertGuideAdmin`；`assertTeachingAccess(userId, classId, opts)` | O3 `AccessPort`、O12、O18、O15 | 读 `users`、`task_document_members`（经 `AccessPort`） |
| O20 | **AuditService**（`kernel/audit`） | 9 类审计事件同事务写入 + 拒绝类事件独立连接补记；只增不改 | `audit_logs`（`event_type/action/operator_id/task_id/document_id/before_json/after_json/result/trace_id`） | `AuditService.record(tx, evt: AuditEvent): void`；`AuditService.recordDeniedOutsideTx(evt: DeniedAuditEvent): void` | O3、O12、O17、O18、O19 | `audit_logs` |
| O21 | **IdempotencyService / withTransaction**（`kernel/tx`） | 写接口幂等记录与事务边界；回调 `!ok` 或抛错一律 ROLLBACK，失败不留幂等记录 | `idempotency_records(scope, scope_key, idem_key, request_hash, result_json)` | `IdempotencyService.run(tx, scope: string, scopeKey: string, idemKey: string, requestHash: string, fn: (tx: Tx) => Promise<Result>): Result` | 所有写服务 | `idempotency_records` |

### 2.2 不建类的概念（按 SRS / 用例口径）

| 概念 | 处理 | 依据 |
|---|---|---|
| “系统” | 不作参与者/不建类，以模块边界表达 | `00_编写规范:47`“次参与者不写系统” |
| 角色 / 教师 / 学生 / 专家 | 不建实体、不建角色表；`users.roles` JSON + `users.teaching_role` ENUM；任务内成员角色落 `task_document_members.member_role`；专家线下 | `_src/01:157`（角色由外部身份系统提供）、BR-58（`03_F4-F6:64`）、`_src/01:159` |
| 标签快照 `labels_json` | 不建类不建表；由 G1 `GuidelineVersion` 类型集 + `tasks.guideline_version_id` 取代 | `REPO:database/schema.sql:59`、`tasks.js:324-344`、BR-02/08 |
| 论证图示（结构） | 派生视图，不持久化结构；`DiagramRenderer` 无状态渲染 | 个人 ERD 表 7-2 第 21 项（`build_doc.py:812`）、BR-42 |
| 图示布局 `DiagramLayout` | 只作 `diagram_layouts` 1:1 附属表 + 值对象，不作聚合根 | 附录 B.2（`_src/04:160`）、ERD D5（`build_doc.py:985`） |
| 裁定决策 JSON、`annotation_sets` 物理表 | 前者拆为 `AdjudicationEntry`；后者只作 `domain` 抽象（A-03） | A-03、`REPO:database/schema.sql:194` |
| 通知 / 幂等键 / 颗粒度比对 | 基础设施（`kernel/snapshot`、`kernel/tx`）或纯函数（`domain/granularity`）；`granularity_comparisons` 缓存表可选、附录 | A-13、A-15、RID-G-03（`_src/04:65`） |
| “发布”（练习×班级） | 带属性的 M:N，拆 `exercise_publications` 表，无独立业务类 | ERD D3（`build_doc.py:981`） |
| `PENDING_EXPERT` | 非独立状态，是 `expert_referrals.status ∈ {PENDING, SUSPENDED}` 的派生阻断项 | §1.1 备注 1、A-12 |

### 2.3 对象关系（文字 + Mermaid classDiagram）

**文字**：`modules/adjudication` 的 `AdjudicationService` 只依赖接口：`task.WorkflowPort`（状态写入）、`annotation.AnnotationResultPort`（唯一集/修订/快照源写入）、`kernel/snapshot.SnapshotService`（冻结）、`kernel/identity.PermissionService` + `task.AccessPort`（权限）、`domain/relation.RelationValidator` 与 `domain/diagram.DiagramConsistencyChecker`（纯规则）；对 `annotation` 的其他实体只传 **ID 与 DTO**（`taskDocumentId`、`uniquePropositionSetId`、`RelationGraph`、`PropositionRef`），不 `import` 其他模块的类/表对象，**不击穿 A-01 的 DAG**（R4 O-04）。`modules/task` 的 `WorkflowPort.apply(tx, taskDocumentId, event, actor)` 同样只接收事件枚举与 ID；`task` 包对 `annotation` 的输出只拿 `docStatus`/`taskStatus`/`docVersion` 三个原始值。`domain/*` 不依赖任何模块；`kernel/snapshot` 不依赖模块（由调用方把 `SnapshotSource` 传进来）。教学 `teaching` 只 `import` `guide` 的只读类型查询 + `domain/*` 纯规则 + `annotation` 只读端口，不触碰生产结果表。

```mermaid
classDiagram
  direction LR
  class AdjudicationService {
    +getRelationWorkspace(taskId, documentId, operatorId, opts) RelationWorkspace
    +saveRelationDecisions(taskId, documentId, operatorId, cmd) SaveResult
    +submitRelationAdjudication(taskId, documentId, operatorId, cmd) SubmitResult
    +getPropositionWorkspace(taskId, documentId, operatorId) PropWorkspace
    +savePropositionDecisions(taskId, documentId, operatorId, cmd) SaveResult
    +submitPropositionAdjudication(taskId, documentId, operatorId, cmd) SubmitResult
  }
  class AnnotationResultPort {
    <<interface>>
    +commitUniquePropositionSet(tx, cmd) Result
    +commitUniqueRelationSet(tx, cmd) Result
    +reviseUniquePropositionSet(tx, cmd) RevisedSet
    +buildFinalSnapshotSource(tx, ctx) SnapshotSource
  }
  class FinalSetBuilder {
    +buildUniquePropositionSet(tx, cmd)
    +buildUniqueRelationSet(tx, cmd)
  }
  class PropositionSet {
    +checkCandidate(candidate, doc, guideline) ConflictResult
    +assertValidForLock(doc, guideline) ValidationReport
    +addProposition(draft) Proposition
    +mergePropositions(ids, doc, guideline) Proposition
  }
  class RelationSet {
    +tryAddRelation(draft) AddResult
    +canonicalKey(type, endpoints, guideline) string
    +assertSubmittable() ValidationReport
    +revalidateFor(revisedPropSet) RelabelReport
    +mergeFrom(others) MergeReport
  }
  class RelationValidator {
    +validate(input) ValidationReport
    +computeKey(type, endpoints, guideline) string
    +detectDuplicates(relations) Conflict[]
    +detectJmConflicts(relations) Conflict[]
    +validateNestingAndLogic(input) ValidationReport
  }
  class RelationKeyPolicy { +keyOf(type, endpoints, guideline) string }
  class OverlapPolicy { +isOverlapping(a, b) boolean }
  class DiagramConsistencyChecker { +check(input) DiagramCheckReport; +deriveRoles(input) RoleReport }
  class PropositionMappingPolicy { +mapBySpan(personal, unique) MappingResult[] }
  class WorkflowPort { <<interface>> +apply(tx, taskDocumentId, event, actor) WorkflowResult }
  class PermissionService { +assertCanAdjudicate(userId, taskId, documentId) void; +assertCanExport(userId, taskId) void }
  class SnapshotService { +freeze(tx, source) FreezeResult; +loadByUniqueRelationSet(conn, id) Snapshot; +findActiveByDocument(documentId) Snapshot }
  class PendingBlockChecker { +collect(tx, taskDocumentId, roundNo) BlockingItem[] }
  class ExpertReferralService { +createOrBackfill(taskId, documentId, operatorId, cmd); +withdraw(taskId, documentId, operatorId, cmd) }
  class AuditService { +record(tx, evt) void; +recordDeniedOutsideTx(evt) void }

  AdjudicationService ..> AnnotationResultPort : 同事务写唯一集/修订
  AdjudicationService ..> WorkflowPort : 状态唯一写入口
  AdjudicationService ..> SnapshotService : freeze(tx, source)
  AdjudicationService ..> RelationValidator : stage=F4
  AdjudicationService ..> DiagramConsistencyChecker : 提交硬校验
  AdjudicationService ..> PendingBlockChecker
  AdjudicationService ..> ExpertReferralService
  AdjudicationService ..> PermissionService
  AdjudicationService ..> AuditService
  AnnotationResultPort ..> FinalSetBuilder : 内部实现
  FinalSetBuilder ..> PropositionSet
  FinalSetBuilder ..> RelationSet
  FinalSetBuilder ..> PropositionMappingPolicy
  RelationSet ..> RelationValidator
  RelationSet ..> RelationKeyPolicy
  PropositionSet ..> OverlapPolicy
  RelationValidator ..> RelationKeyPolicy
  AnnotationResultPort ..> SnapshotService : 调用方传 SnapshotSource
```

---

## 3. 四阶段状态机定稿（A-05）

### 3.1 任务 9 态与文书 11 态

| 任务态（code / 中文） | 含义 / 进入条件 | 允许出口 |
|---|---|---|
| `DRAFT` 草稿 | 任务配置未提交，无生效文书 | 提交→待标注；终止→已终止 |
| `PENDING_ANNOTATION` 待标注 | 任务已提交，尚有文书未开始命题标注 | 任一文书开始→标注中；终止→已终止 |
| `ANNOTATING` 标注中 | 全部非终止文书均已开始命题标注，尚有文书未全员个人定版 | 全部文书全员个人定版→待命题裁定 |
| `PENDING_PROPOSITION_ADJUDICATION` 待命题裁定 | 最落后文书处于待命题裁定/命题裁定中/挂起 | 全部文书唯一命题集形成→关系标注中 |
| `RELATION_ANNOTATING` 关系标注中（**第 9 态**） | 全部文书唯一命题集已形成，尚有文书未全员提交关系版本 | 全部文书全员提交→待关系裁定 |
| `PENDING_RELATION_ADJUDICATION` 待关系裁定 | 最落后文书处于待关系裁定/关系裁定中 | 全部文书唯一关系集形成→已裁定 |
| `ADJUDICATED` 已裁定 | 全部文书 `ADJUDICATED` 或 `EXPORTED`，且非全部已导出 | 全部导出→已导出；部分导出保持已裁定 |
| `EXPORTED` 已导出 | 全部文书 `EXPORTED` | 再次导出保持已导出；只读 |
| `TERMINATED` 已终止 | 仅可由草稿/待标注终止（BR-19） | 终态，只读 |

| 文书态（code / 中文） | 含义 | 任务投影 | 主要落库 |
|---|---|---|---|
| `PENDING_ANNOTATION` 待命题标注 | 任务已提交，本文书尚无人保存命题草稿 | 待标注 | `task_documents.status` |
| `PROPOSITION_ANNOTATING` 命题标注中 | 至少一名标注人已保存草稿，尚未全员个人定版 | 标注中 | `annotation_versions(PROPOSITION)` + `propositions` |
| `PENDING_PROPOSITION_ADJUDICATION` 待命题裁定 | 全部标注人个人命题版本 `FROZEN`（单版本即视为已齐 BR-49） | 待命题裁定 | 同上 + 审计 `PROPOSITION_FINALIZE` |
| `PROPOSITION_ADJUDICATING` 命题裁定中 | 裁定人已首次保存命题裁定草稿 | 待命题裁定 | `adjudications(stage=PROPOSITION)` + `adjudication_items` |
| `PROP_ADJ_SUSPENDED` 命题裁定挂起 | 裁定期间个人定版被授权重开产生新版本（旧版 `SUPERSEDED`、草稿保留） | 待命题裁定 | `annotation_versions` 新 draft/旧 SUPERSEDED |
| `RELATION_ANNOTATING` 关系标注中 | 唯一命题集已形成；标注人基于其保存/提交个人关系版本 | 关系标注中 | `annotation_versions(stage=RELATION, unique_proposition_set_id)` + `relations` + `relation_endpoints` |
| `PENDING_RELATION_ADJUDICATION` 待关系裁定 | 全部标注人个人关系版本 `SUBMITTED`（单版本即视为已齐） | 待关系裁定 | 同上 + 审计 |
| `RELATION_ADJUDICATING` 关系裁定中 | 裁定人已首次保存关系裁定草稿 | 待关系裁定 | `adjudications(stage=RELATION)` + `adjudication_items` + `expert_referrals` |
| `ADJUDICATED` 已裁定 | 唯一关系集 `FORMED`、快照已冻结（`export_snapshots` 存在） | 已裁定 | `unique_relation_sets` + `export_snapshots` |
| `EXPORTED` 已导出 | 至少一次导出成功（`exports` 追加） | 全部已导出→已导出；部分→已裁定 | `exports` + `task_documents.status` |
| `TERMINATED` 已终止 | 仅草稿/待标注任务终止时置位 | 已终止（全部终止时） | `task_documents.status` |

### 3.2 迁移事件表（唯一入口 `WorkflowPort.apply(tx, taskDocumentId, event, actor)`，23 条）

| # | 当前文书态 | 事件 | 触发者 / 入口 | 守卫条件 | 新文书态 | 任务投影 | 落库字段/表 | 关联 UC |
|---|---|---|---|---|---|---|---|---|
| E01 | （无） | `TASK_SUBMITTED`（创建任务） | 创建者 `POST /tasks` | ≥1 文书；每文书 ≥1 `ANNOTATOR` 且恰 1 `ADJUDICATOR`；无兼任（`checkExclusive`）；指南 `PUBLISHED` | `PENDING_ANNOTATION` | 待标注 | `tasks(guideline_version_id,status)`；`task_documents` 逐文书插入 + `task_document_members`；审计 `MEMBER_PERMISSION` | UC-03、RID-F2-07/08/11 |
| E02 | `PENDING_ANNOTATION` | `PROPOSITION_DRAFT_SAVED`（首次保存命题草稿） | 标注人 `PUT …/proposition-versions/current` | 成员=`ANNOTATOR`；`checkCandidate` 通过（F3 提示级，结构错拒）；类型∈所绑版本（草稿可空） | `PROPOSITION_ANNOTATING` | 标注中 | `annotation_versions(PROPOSITION,draft,round_no=1)` 插入；`propositions`；`task_documents.version+1` | UC-06、RID-F2-17 |
| E03 | `PROPOSITION_ANNOTATING` | `PROPOSITION_SUBMITTED`（个人定版，非最后一人） | 标注人 `POST …/proposition-versions/current/finalize`（幂等键） | `PropositionSet.assertValidForLock(doc, guideline)` 通过（无未选类型/无重叠/区间内/类型合法）；其他标注人存在未 `FROZEN` | `PROPOSITION_ANNOTATING`（本人版本 `FROZEN`） | 标注中 | `annotation_versions.status='FROZEN', locked_at`；审计 `PROPOSITION_FINALIZE` | UC-07、RID-F3-07/08 |
| E04 | `PROPOSITION_ANNOTATING` | `PROPOSITION_SUBMITTED`（最后一人，含**单人单版本**） | 同上 | 全部 `ANNOTATOR` 的最新命题版本均 `FROZEN` | `PENDING_PROPOSITION_ADJUDICATION` | 待命题裁定 | 同上 + `task_documents.status`；`tasks.status` 投影 | UC-07→UC-11、BR-49 |
| E05 | `PENDING_PROPOSITION_ADJUDICATION` | （打开工作台，只读） | 裁定人 `GET …/proposition-adjudication/workspace` | 具备 `canAdjudicate` 且为本文书 `ADJUDICATOR`、非 `ANNOTATOR`（`PermissionService.assertCanAdjudicate`）；全部 `FROZEN` | 不变 | 不变 | 无写入（访问日志由审计独立连接记） | UC-11、RID-F4-01 |
| E06 | `PENDING_PROPOSITION_ADJUDICATION` | `PROPOSITION_ADJUDICATION_OPENED`（首次保存草稿 / 提交） | 裁定人 `savePropositionDecisions` | 独立性；乐观锁 `task_documents.version`；幂等键 | `PROPOSITION_ADJUDICATING` | 待命题裁定 | `adjudications(stage=PROPOSITION,status='DRAFT',based_on_version_ids,version)` 插入；`adjudication_items` | UC-11、A-13 |
| E07 | `PROPOSITION_ADJUDICATING` | `PROPOSITION_FINALIZE_REOPENED`（授权重开个人定版） | 裁定人/管理员（UC-07 «extend» 重开入口） | 重开需授权并留痕；旧版本记 `SUPERSEDED` 只读；仅本文书有新 draft 待定版 | `PROP_ADJ_SUSPENDED` | 待命题裁定 | `annotation_versions`(旧 `SUPERSEDED`，新 `draft` version_no+1)；`adjudications` 草稿保留；审计 | UC-07 «extend»、UC-11 6a、RID-F4-09、RID-F3-17 |
| E08 | `PROP_ADJ_SUSPENDED` | `PROPOSITION_FINALIZE_RELOCKED` | 标注人重新个人定版 | 新版本 `assertValidForLock` 通过；全部 `ANNOTATOR` 最新版本均 `FROZEN` | `PENDING_PROPOSITION_ADJUDICATION` | 待命题裁定 | `annotation_versions.status='FROZEN'`；`adjudications.based_on_version_ids` 失效（下次保存/提交 409 `CONFLICT_NEW_VERSION_ARRIVED` 并刷新指纹） | UC-11 6a、RID-F4-09 |
| E09 | `PENDING_PROPOSITION_ADJUDICATION`（重开归来） | `PROPOSITION_ADJUDICATION_OPENED`（继续保存草稿） | 裁定人 `savePropositionDecisions` | 存在 `DRAFT` 会话（草稿保留）；按新 `based_on_version_ids` 刷新并 `version+1` | `PROPOSITION_ADJUDICATING` | 待命题裁定 | `adjudications.version+1, based_on_version_ids`；新版本列进入并排 | UC-11 6a |
| E10 | `PROPOSITION_ADJUDICATING` | `PROPOSITION_ADJUDICATION_SUBMITTED` | 裁定人 `submitPropositionAdjudication`（幂等键） | 无未处理条目；动作驱动理由 ≥10 字；`PropositionSet.assertValidForLock`（F4 硬档）；`FinalSetBuilder` 成功 | `RELATION_ANNOTATING` | 关系标注中 | `AnnotationResultPort.commitUniquePropositionSet` → `unique_proposition_sets(FORMED)`+`unique_propositions`；`proposition_mappings`（`PENDING_REMAP` 可，不阻断）；`adjudications.status='SUBMITTED'`；审计 `PROPOSITION_ADJUDICATION`；`task_documents.status` | UC-11、RID-F4-03/05/06/14、BR-84 |
| E11 | `RELATION_ANNOTATING` | `RELATION_ANNOTATION_STARTED`（首次保存/后续保存关系草稿） | 标注人 `PUT …/relation-versions/current` | 成员=`ANNOTATOR`；端点∈当前 `FORMED` 唯一命题集；`RelationValidator.validate(stage='F3', mode='SAVE')` 结构错拒；重复/J-M 仅提示 | `RELATION_ANNOTATING`（不变） | 关系标注中 | `annotation_versions(stage=RELATION, unique_proposition_set_id=当前 FORM 集, draft)` 首次插入；`relations(dedup_key, status='ACTIVE')`+`relation_endpoints`；`active_dedup_key` 唯一兜底 | UC-08、RID-F3-09/10/11 |
| E12 | `RELATION_ANNOTATING` | `RELATION_SUBMITTED`（提交关系版本，非最后一人） | 标注人 `POST …/relation-versions/current/submit`（幂等键） | `RelationSet.assertSubmittable`：无 `PENDING_RELABEL`/`PENDING_TIE`；`validate(stage='F3', mode='SUBMIT')` 无结构错；J/M 已二选一；空关系须 `declare_no_relation=true` 且理由去空白 ≥10 字；他人未全 `SUBMITTED` | `RELATION_ANNOTATING`（本人 `SUBMITTED`） | 关系标注中 | `annotation_versions.status='SUBMITTED', submitted_at` | UC-08、RID-F3-11/16 |
| E13 | `RELATION_ANNOTATING` | `RELATION_SUBMITTED`（最后一人，含**单人单版本**） | 同上 | 全部 `ANNOTATOR` 的最新关系版本均 `SUBMITTED` | `PENDING_RELATION_ADJUDICATION` | 待关系裁定 | 同上 + `task_documents.status`；`tasks.status` 投影 | UC-08→UC-12、BR-49 |
| E14 | `PENDING_RELATION_ADJUDICATION` | （打开工作台，只读） | 裁定人 `getRelationWorkspace(taskId, documentId, operatorId, opts)` | `canAdjudicate` + 独立性；唯一命题集 `FORMED`（BR-57）；全部关系版本 `SUBMITTED` | 不变 | 不变 | 无写入；10% 粒度仅算关系结构子指标并提示（A-15） | UC-12、UC-10、RID-F4-07/11 |
| E15 | `PENDING_RELATION_ADJUDICATION` | `RELATION_ADJUDICATION_OPENED`（首次保存草稿/提交） | 裁定人 `saveRelationDecisions(taskId, documentId, operatorId, {baseVersion, items})` | 独立性；`baseVersion===task_documents.version`；幂等键 | `RELATION_ADJUDICATING` | 待关系裁定 | `adjudications(stage=RELATION,status='DRAFT',round_no,based_on_version_ids,version)` 插入；`adjudication_items` | UC-12、A-13 |
| E16 | `RELATION_ADJUDICATING` | （逐条裁定保存） | 裁定人 `saveRelationDecisions` | 类型∈版本；端点有效；动作驱动理由 ≥10 字（DB `chk_item_reason`） | `RELATION_ADJUDICATING`（不变） | 待关系裁定 | `adjudications.version+1`；`adjudication_items` 草稿替换/追加；专家引用则写 `expert_referrals(PENDING)` | UC-12、BR-51/52 |
| E17 | `RELATION_ADJUDICATING` | （裁定修订唯一命题集 / 内部事件 `UNIQUE_PROPSET_REVISED`） | 裁定人修订入口 → `AnnotationResultPort.reviseUniquePropositionSet` | 修订走 BR-23 硬档；旧现行集 `SUPERSEDED`；仅反查 `relation_endpoints.proposition_id` 涉及关系：端点失效/元数不足→`PENDING_RELABEL`；重算键后 J/M 并存或同键不可归并→`PENDING_TIE`；其余 `ACTIVE` 重算 `active_dedup_key` | `RELATION_ADJUDICATING`（不变） | 待关系裁定 | `unique_proposition_sets(revision_no+1, FORM; 旧 SUPERSEDED)`；`unique_propositions` 新修订；`relations.status/status_reason/active_dedup_key`；审计 | UC-12、BR-82、RID-F4-12/13 |
| E18 | `RELATION_ADJUDICATING` | 专家：`EXPERT_REFERRED` / `EXPERT_TIMEOUT` / `EXPERT_WITHDRAWN` / `EXPERT_RESOLVED` | 裁定人 `ExpertReferralService.createOrBackfill/withdraw`；超时任务 | `expert_referral_enabled=1`；争议点/问题非空；超时仅置 `SUSPENDED` 不流转（BR-60）；回填触发与 E17 同款影响域重校验 | `RELATION_ADJUDICATING`（不变） | 待关系裁定 | `expert_referrals.status` PENDING→SUSPENDED/RESOLVED/WITHDRAWN；`adjudication_items(EXPERT_REF/EXPERT_RESOLVED)`；审计 `EXPERT_BACKFILL` | UC-13、BR-58/59/60、RID-F4-10 |
| E19 | `RELATION_ADJUDICATING` / `PENDING_RELATION_ADJUDICATION` | 迟到关系版本（改/再提交）、并发改派、过期 `baseVersion` | 标注人/创建者/旧裁定人 | 已进入待关系裁定或裁定中，关系版本一律拒收；或版本号失配 | 不变（409 `CONFLICT_NEW_VERSION_ARRIVED` / `CONFLICT_VERSION_STALE`） | 不变 | 无业务写入；拒绝审计独立连接 `recordDeniedOutsideTx` | RID-F4-09、A-05/A-13 |
| E20 | `RELATION_ADJUDICATING` | `RELATION_ADJUDICATION_SUBMITTED` | 裁定人 `submitRelationAdjudication(taskId, documentId, operatorId, cmd)`（幂等键） | `PendingBlockChecker.collect` 为空（待重标/待裁/待专家 = 0）；`DiagramConsistencyChecker.check`（A-11 五谓词）通过；空关系已声明；`RelationValidator.validate(stage='F4', mode='SUBMIT')` 通过；`baseVersion` 匹配 | `ADJUDICATED` | 已裁定（全部文书后） | `commitUniqueRelationSet` → `unique_relation_sets(FORMED)`+`unique_relations`(仅 `ACTIVE`)+`unique_relation_endpoints`；`buildFinalSnapshotSource` → `SnapshotService.freeze` → `export_snapshots(UNIQUE unique_relation_set_id)`；`adjudications.status='SUBMITTED'`；审计 `RELATION_ADJUDICATION`；`task_documents.status` | UC-12、RID-F4-08/12/13、A-07 |
| E21 | `ADJUDICATED` | `TASK_EXPORTED` | 创建者 `ExportService.export`（幂等键） | `canExport`；任务全部文书 ∈ {`ADJUDICATED`,`EXPORTED`}；快照存在；`exports` 插入成功 | `EXPORTED` | 全部文书 `EXPORTED`→已导出；部分已导出→已裁定（投影保持 `ADJUDICATED`，见 §3.3） | `exports(snapshot_ids manifest_json, idempotency_key)` 仅追加；`task_documents.status='EXPORTED'`；审计 `EXPORT` | UC-14、RID-F5-01/02/05/06、A-07 |
| E22 | `ADJUDICATED` / `EXPORTED` | 迟到版本、人员调整、重开、撤回 | 任意 | 终态守卫 `assertMutable` | 不变（409） | 不变 | 无写入 | UC-05 4a、RID-F4-09、BR-68 |
| E23 | `PENDING_ANNOTATION`（仅任务 `DRAFT`/`PENDING_ANNOTATION`） | `TASK_TERMINATED` | 创建者 UC-05 终止（二次确认） | 任务非草稿即待标注（BR-19）；未产生任何定版/提交数据 | `TERMINATED` | 全部终止→已终止 | `tasks.status='TERMINATED'`；`task_documents.status='TERMINATED'`；审计 `TASK_TERMINATE` | UC-05、RID-F2-14、BR-19 |

> 说明：① “单人单版本”不设分支，E04/E13 的“全部 `FROZEN`/`SUBMITTED`”在 N=1 时首人即最后一人；②“多人”仅影响 E03/E12 是否触发迁移，`WorkflowPort.apply` 返回的 `docStatus` 对非最后一人保持原态；③ E11 的 `RELATION_ANNOTATION_STARTED` 与首次保存合并——文书一进入 `RELATION_ANNOTATING` 即为“标注中”，首次保存不再触发状态变化，注册表中保留事件名仅作审计 `action`；④ E17/E18 是 `RELATION_ADJUDICATING` 内部事件，`WorkflowPort.apply` 只回写 `taskStatus`（投影不变），不改变 `docStatus`；⑤ 事件名以 A-05 列表为准，缺省的事件名（`TASK_SUBMITTED`、`PROPOSITION_DRAFT_SAVED`、`UNIQUE_PROPSET_REVISED`、`EXPERT_*`）请 R1/R3 在 `WorkflowPort` 事件枚举注册表中冻结。

### 3.3 任务投影规则（`Task.projectedStatus()`，与 `WorkflowPort.apply` 同事务）

```
// 输入：非空 docs[]（该任务全部 task_documents.status）；纯函数，无 I/O
function projectTaskStatus(docs):
  if docs.all(d == TERMINATED): return TERMINATED                     // 仅由草稿/待标注终止产生
  active = docs.filter(d != TERMINATED)                               // 终止文书不再参与
  if active.all(d == EXPORTED): return EXPORTED                       // 全部已导出
  if active.all(d == ADJUDICATED || d == EXPORTED): return ADJUDICATED // 部分已导出仍为已裁定
  rank = { PENDING_ANNOTATION:1, PROPOSITION_ANNOTATING:2,
           PENDING_PROPOSITION_ADJUDICATION:3, PROPOSITION_ADJUDICATING:3, PROP_ADJ_SUSPENDED:3,
           RELATION_ANNOTATING:4,
           PENDING_RELATION_ADJUDICATION:5, RELATION_ADJUDICATING:5 }
  m = min(active.map(d => rank[d]))                                   // 最落后阶段
  return { 1:'PENDING_ANNOTATION', 2:'ANNOTATING', 3:'PENDING_PROPOSITION_ADJUDICATION',
           4:'RELATION_ANNOTATING', 5:'PENDING_RELATION_ADJUDICATION' }[m]
```

| 文书组合（示意，doc#1 / doc#2） | 任务投影态 | 说明 |
|---|---|---|
| `PENDING_ANNOTATION` / `PROPOSITION_ANNOTATING` | 待标注 | 最落后=阶段 1（A-05 “待标注 < 标注中”） |
| `PROPOSITION_ANNOTATING` / `PENDING_PROPOSITION_ADJUDICATION` | 标注中 | 最落后=阶段 2 |
| `PENDING_PROPOSITION_ADJUDICATION` / `PROP_ADJ_SUSPENDED` | 待命题裁定 | 阶段 3 含水（待/中/挂起） |
| `RELATION_ANNOTATING` / `ADJUDICATED` | 关系标注中 | 最落后=阶段 4；已裁定文书不回退 |
| `ADJUDICATED` / `RELATION_ADJUDICATING`…`PENDING_RELATION_ADJUDICATION` | 待关系裁定 | 最落后=阶段 5 |
| `ADJUDICATED` / `EXPORTED` | 已裁定 | 部分已导出仍已裁定 |
| `EXPORTED` / `EXPORTED` | 已导出 | 全部已导出 |
| `TERMINATED` / `TERMINATED` | 已终止 | 全部终止 |
| `TERMINATED` / `PROPOSITION_ANNOTATING` | 标注中 | 终止文书被 `active` 过滤（仅草稿/待标注可终止，实际不会出现与已开始文书并存，防御性规则） |

### 3.4 命题子状态、关系子状态、专家条目状态与阻断规则

| 层次 | 状态词 | 承载字段 | 迁移 | 依据 |
|---|---|---|---|---|
| 个人命题版本 | 未提交（draft）/ 已个人定版（`FROZEN`）/ 被重开作废（`SUPERSEDED`） | `annotation_versions.status`（`stage='PROPOSITION'`） | draft→FROZEN（E03/E04/E08）；FROZEN→SUPERSEDED 且新 draft（E07） | `00_规范:68`、BR-29/31、RID-F3-17 |
| 个人命题条目 | 草稿可“类型待补”；定版后只读 | `propositions.primary_type_id/secondary_type_id` 可空仅 draft；`assertValidForLock` 强制非空 | 随版本 | UC-06 5a、UC-07 2a |
| 命题裁定结果 | 未裁定 / 采纳 / 未采纳 / 裁定人补充 | 入唯一集者 `unique_propositions.origin ∈ ('ADOPTED','MERGED','ADJUDICATOR_ADDED')` 且冗余 `legacy_personal_prop_id`（映射来源）；未采纳只存 `adjudication_items`（`action='REJECT'`/未选入） | E10 一次性物化 | `00_规范:69`、BR-51/81、附录 B.2（`_src/04:157`） |
| 唯一命题集 | 未形成 / 已形成（`FORMED`）/ 已被修订替代（`SUPERSEDED`） | `unique_proposition_sets.status` + `revision_no`（`UNIQUE(task_document_id, round_no, revision_no)`；生成列 `formed_flag` 唯一保证仅一现行 `FORMED`） | E10 形成；E17 修订（旧→SUPERSEDED，新 FORM `revision_no+1`） | A-06、RID-F4-05 |
| 个人关系版本 | 未提交（draft）/ 已提交（`SUBMITTED`） | `annotation_versions.status`（`stage='RELATION'`，`unique_proposition_set_id NOT NULL`） | draft→SUBMITTED（E12/E13）；进入 `PENDING_RELATION_ADJUDICATION` 后不可再改（E19） | `00_规范:71` |
| 个人/裁定中关系条目 | `ACTIVE` / `PENDING_RELABEL`（待重标）/ `PENDING_TIE`（待裁） | `relations.status` + `status_reason`；`active_dedup_key` 生成列 | `ACTIVE`→`PENDING_RELABEL`/`PENDING_TIE`（E17）；清零=裁定人重选端点/删除/二选一（E16 草稿）后重算键回 `ACTIVE` | A-06、BR-39⑤⑦、BR-82 |
| 唯一关系集 | 未形成 / 已形成（`FORMED`） | `unique_relation_sets.status`（`uk_urs_formed(task_document_id)` 保证每文书仅 1 条 `FORMED`） | E20 提交事务内物化（仅 `ACTIVE` 关系与端点） | A-03、A-07、RID-F4-08 |
| 专家条目 | `PENDING`（待回填）/ `SUSPENDED`（挂起）/ `RESOLVED`（已回填）/ `WITHDRAWN`（已撤回） | `expert_referrals.status`；`chk_er_resolved`：`RESOLVED` 必须有 `conclusion`、`resolved_by`、`resolved_at` | E18：`PENDING`→`SUSPENDED`(超时)/`RESOLVED`(回填)/`WITHDRAWN`(撤回) | A-12、BR-59/60 |

| 阻断项（`PendingBlockChecker.collect` 的 `BlockingItem`） | 数据来源 | 产生事件 | 阻断 | 清除条件 | 对应 bizCode |
|---|---|---|---|---|---|
| 待重标 `PENDING_RELABEL` | `relations.status='PENDING_RELABEL'` | E17 唯一命题集修订致端点失效/元数不足 | 关系裁定提交（E20） | 裁定人重选端点/删除关系并重算键 | 409 `CONFLICT_PENDING_ITEMS`（`items[].source='RELATION'`） |
| 待裁 `PENDING_TIE` | `relations.status='PENDING_TIE'` | E17 键重算后 J/M 同端点集并存或同键不可归并 | 关系裁定提交 | 裁定人二选一/归并，记 `adjudication_items` | 同上（`items[].source='RELATION'`） |
| 待专家 `PENDING_EXPERT`（派生，**非** `relations.status`） | `expert_referrals.status ∈ ('PENDING','SUSPENDED')` 且 `adjudications.status='DRAFT'` | E18 | 关系裁定提交 | 回填 `RESOLVED`（触发重校验）或 `WITHDRAWN` | 同上（`items[].source='EXPERT'`） |
| 待重映射 `PENDING_REMAP` | `proposition_mappings.map_status='PENDING_REMAP'` | E10 唯一命题集形成时个人命题按区间映射失败 | **不阻断**（仅告警展示 + 10% 差异度/追溯输入） | 人工补映射或归档（非门禁） | 无（工作台 `warnings` 字段） |
| 图示/角色图/空关系未声明 | 提交时 `DiagramConsistencyChecker.check` 现算 | E20 守卫 | 提交 | 修正关系/补空关系声明 | 422 `VALIDATION_DIAGRAM_INCONSISTENT` / `VALIDATION_ROLE_GRAPH_INVALID` / `VALIDATION_EMPTY_RELATION_NOT_DECLARED` |

---

## 4. 规则归属分析（评分项 3 直接得分点）

### 4.1 BR-23：命题不得重叠（端点相接不算）+ 限裁判理由区间 + 只截取不改写

| 项 | 定稿 |
|---|---|
| **owner 对象 / 方法** | 规则本体（纯函数）`domain/proposition.OverlapPolicy.isOverlapping(a: CharRange, b: CharRange): boolean`、`conflicts(candidate, existing): number[]`；聚合守卫 `PropositionSet.checkCandidate(candidate, doc, guideline): ConflictResult`、`PropositionSet.assertValidForLock(doc, guideline): ValidationReport`；数据侧 `Document.assertWithinReason(start, end)`、`Document.sliceVerbatim(start, end)`（BR-21/22）与 `GuidelineVersion.resolveElementType(code, kind)`（BR-24） |
| **为什么由它负责（信息专家 / 高内聚）** | ① 不重叠是“同一集合成员之间”的关系，只有 `PropositionSet` 持有本集合全部命题的 `[start,end)`；② 区间 `[reason_start, reason_end)` 与原文切片只有 `Document` 知道（原件只读、UTF-16 码元 `[start,end)`，D-11）；③ 类型合法性只有 `GuidelineVersion` 知道所绑版本的类型集。三者各司其职，判定逻辑收敛在 `OverlapPolicy` 一个纯函数：`a.start < b.end && b.start < a.end`，端点相接（`a.end==b.start`）为 `false`，与闭开区间同处一处，不散在路由/前端（现状 `REPO:server/utils/finalVersion.js` 全文无任何重叠校验，`annotations.js:98-174` 保存时也不校验） |
| **规则变化时只改哪里** | 若改为闭区间、或“端点相接也算重叠”、或允许跨段合并：只改 `OverlapPolicy.isOverlapping` 与 `CharRange` 值对象 + `Document.assertWithinReason` 的边界比较；若标注范围参数下沉为指南版本数据（`guideline_versions.reason_rule`）：只加一处读取，不改判定调用；若合并策略变化：只改 `PropositionSet.mergePropositions` |
| **哪些调用方保持不变** | UC-06 保存/合并（命题标注接口）、UC-07 个人定版（`assertValidForLock`）、UC-11 命题裁定提交（`FinalSetBuilder` 内对候选唯一集调同一 `assertValidForLock`，F4 硬档）、UC-16 发布前校验、UC-17 学生提交（P4 同构 `teaching_*` 复用 `domain/proposition`）、图示/导出只读调用：全部只依赖 `checkCandidate(candidate, doc, guideline): ConflictResult`（`{ok, code:'OVERLAP'\|'OUT_OF_RANGE'\|'NOT_VERBATIM'\|'TYPE_NOT_IN_VERSION', conflicts: PropRef[]}`）与 `assertValidForLock(doc, guideline): ValidationReport`，签名不变 |
| **F3 / F4 复用方式** | 同一实现两档呈现：**F3（提示级）**——`checkCandidate` 在保存/合并时返回 422 拒绝“当前新增”（`VALIDATION_PROPOSITION_OVERLAP` 等，附冲突命题并高亮），草稿可继续编辑其他命题，定版前 `assertValidForLock` 列出全部问题阻断定版；**F4（硬校验）**——裁定人新建/自写命题（BR-81，必须绑定原文索引）与提交时，`FinalSetBuilder` 先对 `unique_props` 候选集调 `assertValidForLock(doc, guideline)`，任一 `!ok` 直接 422 阻断整单并列出清单；`stage` 不进 BR-23 函数体，只决定“拒绝请求 vs 阻断提交”的外层表现 |
| **证据** | BR-21/22/23/24（`02_F3-F4:21`）、BR-14/15（`01_F1-F2:86`）、D-11（`_src/04:191`）、RID-F3-01～04/07（`_src/02:165-171`）、RID-F4-05/14、A-10 |

### 4.2 BR-39：关系版本内判重（S/A 有序源+目标+类型；J/M/I 元数+无序端点集+类型；J/M 二选一；嵌套；待重标/待裁）

| 项 | 定稿 |
|---|---|
| **owner 对象 / 方法** | 规则门面 `domain/relation.RelationValidator`：`validate(input{relations, propositions, guideline, stage, mode})`、`computeKey(type, endpoints, guideline)`、`detectDuplicates(relations)`、`detectJmConflicts(relations)`、`validateNestingAndLogic(input)`；键策略 `RelationKeyPolicy.keyOf(type, endpoints, guideline): string`；聚合 `RelationSet.tryAddRelation(draft): AddResult`、`RelationSet.canonicalKey(type, endpoints, guideline): string`、`RelationSet.assertSubmittable(): ValidationReport`、`RelationSet.revalidateFor(revisedPropSet: UniquePropSet): RelabelReport`、`RelationSet.mergeFrom(others: RelationSet[]): MergeReport`；持久化兜底：`relations.dedup_key` + 生成列 `active_dedup_key` 的唯一索引 |
| **为什么由它负责（信息专家 / 高内聚）** | ① BR-39 明文“唯一性只在单个标注版本内判定”（`02_F3-F4:65`）：只有 `RelationSet` 持有本版本全部关系、端点集合与嵌套 DAG；② 键需要“类型元数/有序性（`GuidelineRelationType`）+ 端点引用（`EndpointRef`）”两类知识，前者在 O1，后者在聚合，合在 `RelationKeyPolicy` 一个纯函数；③ 高内聚：键生成、同键判定、J/M 并存检测、按类型归并、修订后影响域重算全在同一聚合内，外部不需要知道键格式；④ `RelationValidator` 薄门面让 F3/F4 共用同一套规则表（A-10） |
| **规则变化时只改哪里** | 仅改 `RelationKeyPolicy.keyOf`（如 S/A 改无序、I 的“片段对多重集”进键、方向独立成段）+ `RelationValidator.detectJmConflicts` + `RelationSet.revalidateFor` 的标记策略；DB 侧只需 `dedup_key` 仍由 `computeKey` 生成（键公式变化→迁移脚本重算 `dedup_key`/`active_dedup_key`，表结构不动） |
| **哪些调用方保持不变** | F3：UC-08 保存/提交（`annotations.js` 对应命题/关系版本接口）、UC-09 只读渲染；F4：UC-12 `getRelationWorkspace` 加载多版本、`saveRelationDecisions`、`submitRelationAdjudication`（`FinalSetBuilder` 合并候选唯一关系集时调 `RelationValidator.validate(stage='F4')`）；教学 UC-17（P4 复用 `domain/relation`）；导出/快照只读结果。全部只依赖 `validate(input)` / `tryAddRelation(draft): AddResult` / `assertSubmittable(): ValidationReport`，签名与 `AddResult{ok, reason:'DUPLICATE'\|'JM_CONFLICT'\|'INVALID_ENDPOINT'\|'ARITY'\|'CYCLE', conflicts: RelationRef[]}` 不变 |
| **F3 提示级 / F4 硬校验复用** | **F3**：`tryAddRelation` 对同键 S/A 或同键 J/M/I 直接拒新增（422 `VALIDATION_DUPLICATE_RELATION_KEY`，列出原关系），对“同端点集 J 与 M 并存”只返回 `JM_CONFLICT` 提示，允许暂存草稿但 `RELATION_SUBMITTED`（`mode='SUBMIT'`）要求已二选一；嵌套允许（同版、无环、软上限 5 层）；**F4**：多版本合并时 `mergeFrom` 重算键→同键按类型归并、J/M 并存或不可归并标 `relations.status='PENDING_TIE'`；提交门 `PendingBlockChecker.collect` 见 `PENDING_RELABEL/PENDING_TIE` 即 409；`FinalSetBuilder` 物化的 `unique_relations`/`unique_relation_endpoints` 与 `unique_relation_sets dedup_key` 唯一索引兜底 |
| **与 BR-82 修订重校验的配合** | `AnnotationResultPort.reviseUniquePropositionSet(tx, cmd)`（E17）：先由 `PropositionMappingPolicy.recheckAfterRevision` 得到被改/删除/合并的命题 id 集 → `RelationSet.revalidateFor(revisedPropSet)` 经 `relation_endpoints.proposition_id` 索引（`KEY idx_re_prop` / `idx_ure_prop`）只取 “端点引用被改命题” 的关系：重映射端点后重算 `canonicalKey`，端点无法映射或元数不足→`PENDING_RELABEL`；重算键后与现存 `ACTIVE` 行同键不可归并或 J/M 并存→`PENDING_TIE`；未涉及的关系不改 `status`、不重算键（`active_dedup_key` 不变）。清除待重标/待裁走 E16 裁定草稿（改选/删除/二选一），回 `ACTIVE` 时生成列重新参与唯一索引，若撞 1062 则映射 422 `VALIDATION_DUPLICATE_RELATION_KEY` |
| **与 BR-83 端点域的配合** | 端点表只存 ID 不存文本：`relation_endpoints.proposition_id → unique_propositions(id)` + 冗余 `unique_proposition_set_id` 复合 FK 保证“端点属于该个人关系版本的基线唯一命题集”（A-04）；嵌套 `child_relation_id → relations(id)` + 冗余 `annotation_version_id` 复合 FK 保证子关系与父关系同版；`unique_relation_endpoints` 同理指向 `unique_propositions`（当前 `FORM` 集）与 `unique_relations`；由此 BR-39 判重不依赖 `normalizeText(p.text)`（现状 `finalVersion.js:205,283-291` 按去标点文本归并、对 S/A 也排序、`parseRelationValue` 只认 `p数字` 且不支持嵌套，L22-36） |
| **与 DB `active_dedup_key` 唯一索引的配合** | `active_dedup_key` 为**存储生成列**：`GENERATED ALWAYS AS (CASE WHEN status = 'ACTIVE' THEN dedup_key ELSE NULL END) STORED`；`UNIQUE(annotation_version_id, active_dedup_key)`（个人关系版本）与 `UNIQUE(unique_relation_set_id, active_dedup_key)`（唯一关系集）；MySQL 唯一索引对 NULL 不去重，故 `PENDING_RELABEL`/`PENDING_TIE` 行可暂存、不互相阻塞，又对并发保存的 `ACTIVE` 同键行由 DB 直接拦截（服务捕获 1452/1062 → 422 `VALIDATION_DUPLICATE_RELATION_KEY`），形成“服务先判 + DB 兜底”双保险；J/M 并存不写进键（键含类型），故必须由 `detectJmConflicts` 在 `mode='SUBMIT'`/F4 提交前强制二选一 |
| **证据** | BR-37/39/83（`02_F3-F4:65`）、BR-82（`03_F4-F6:42`）、BR-51（`03_F4-F6:20`）、RID-F3-10/11/14、RID-F4-07/12/13、D-03（`用例/05:22`）、A-04/A-06/A-10、个人 ERD D7（`build_doc.py:989-990`） |

### 4.3 其他规则 owner 与变化点（简表）

| 规则 | owner（对象 / 方法 / 约束） | 规则变化时只改 | 调用方不变 | 证据 |
|---|---|---|---|---|
| **BR-50** 同任务同文书不得既标又裁 | `task.AssignmentPolicy.checkExclusive(docId, annotatorIds, adjudicatorIds): RoleConflict[]`（分配时拒绝并高亮，不再“标注者优先”静默跳过/删除版本）+ `task_document_members UNIQUE(task_document_id,user_id)` 结构兜底 + `PermissionService.assertCanAdjudicate` 请求时复检 + `AccessPort.check` | `checkExclusive` 的冲突判定 + `adjudicator_slot` 生成列（若允许多名裁定人则去该唯一键并调 `uk_adj_round` 加 `adjudicator_id`） | 创建任务、改派、UC-11/12 入口与提交、UC-05 人员调整 | BR-50（`03_F4-F6:20`）、RID-F2-08、A-08、`REPO:server/routes/tasks.js:303-322,586-612` |
| **BR-52** 动作驱动理由 ≥10 字 | `AdjudicationService.save*/submit*` 的 `validateItems` + `adjudication_items` DB CHECK（`action <> 'AUTO_PASS'` 时 `CHAR_LENGTH(TRIM(reason)) >= 10`；`AUTO_PASS` 必须 `reason IS NULL`）；`AdjudicationEntry.isActionDriven()` | DB CHECK 阈值 + `validateItems` 动作清单 | UC-11、UC-12 保存与提交 | BR-52（`03_F4-F6:20`）、RID-F4-04、R3:L433 |
| **BR-56 / BR-87** 图示与角色图 | `domain/diagram.DiagramConsistencyChecker.check(input{propositions, relations, guideline, stage, declareNoRelation, noRelationReason?}): DiagramCheckReport`、`deriveRoles(input): RoleReport`（BR-87 唯一出口；`RelationValidator` 只做结构） | A-11 五谓词（计数/边对应/孤立/唯一根无环/空关系豁免与理由阈值）；`stage` 决定告警 vs 阻断 | UC-09 图示保存/渲染（F3 降级告警）、UC-12 提交（F4 硬阻断）、`buildFinalSnapshotSource` 写 `propositionRoles` | BR-56/87（`03_F4-F6:42`、`02_F3-F4:87`）、RID-F3-14/15、RID-F4-07、A-11 |
| **BR-84** 个人命题→唯一命题映射；待重映射 | `domain/proposition.PropositionMappingPolicy.mapBySpan(personal, unique): MappingResult[]`（区间相交/包含判定，输出 `MAPPED` 或 `PENDING_REMAP`）；落 `proposition_mappings`；由 `AnnotationResultPort.commitUniquePropositionSet` 事务内调用 | 匹配规则（相等/包含/相交阈值）+ 补映射接口 | UC-11 提交（产生）、UC-12 工作台（只读告警，不阻断）、10% 差异度 | BR-84（`03_F4-F6:20`）、RID-F4-05/06、A-06③、A-15 |
| **BR-62** 只读快照与复用 | `kernel/snapshot.SnapshotService.freeze(tx, source{taskId, taskDocumentId, guidelineVersionId, uniqueRelationSetId, payload})` / `loadByUniqueRelationSet` / `findActiveByDocument`；`export_snapshots UNIQUE(unique_relation_set_id)`；内容装配归 `AnnotationResultPort.buildFinalSnapshotSource`，导出只读快照 | 快照 schema（`schemaVersion`）、哈希算法；不改变调用方 | UC-12 提交（E20 冻结）、UC-14 导出（只读复用）、UC-15 只读查阅 | BR-62/65（`03_F4-F6:86`）、RID-F5-02/06、A-07 |

---

## 5. 目标实体 → 表映射定稿（A-03 / A-09 分表模型，25 张核心表）

处置记：**保**＝保留（局部加固）；**改**＝改造现有表（旧名以 `REPO:database/schema.sql` 为准）；**新**＝新增。

| 表名 | 处置 | 用途 | 主键 | 关键外键 | 重要约束 / 索引 | 归属模块 |
|---|---|---|---|---|---|---|
| `users` | 保（`schema.sql:27-43`） | 标注+教学统一账号 | `id` | — | `uk_users_username`；`roles` JSON；`teaching_role` ENUM；不建角色表（`_src/01:157`） | kernel/identity（读） |
| `guideline_versions` | 新（自 `tasks.labels_json` 语义） | 指南版本 | `id` | `imported_by→users` | `UNIQUE(version_code)`；`status ENUM('PARSING','PENDING_CONFIRM','PUBLISHED','DISABLED')`；`source_file`、`notes`（记 v1.2 裁决依据）；`PUBLISHED` 后行与子表禁改（仅新增版本） | guide |
| `guideline_element_types` | 改（自 `labels`，`schema.sql:110-123` 10 行迁入 v1.2 种子） | 版本内命题类型 + IS/Non 登记 | `id` | `guideline_version_id→guideline_versions` | `UNIQUE(guideline_version_id, code)`；**`UNIQUE(guideline_version_id, id)`**（复合 FK 被引用键，§5.4）；`level ENUM('primary','secondary')`；`kind ENUM('proposition','non_proposition')`；`annotation_enabled`（IS/Non=0）；`parent_code`；`definition`、`hallmark_text`、`sort_order` | guide |
| `guideline_relation_types` | 新 | 版本内关系类型与元数 | `id` | `guideline_version_id→guideline_versions` | `UNIQUE(guideline_version_id, code)`；**`UNIQUE(guideline_version_id, id)`**；`code IN ('S','A','J','M','I')`；`min_arity`、`max_arity`（NULL=不限）、`ordered BOOLEAN`、`diagram_symbol`、`logic_meaning` | guide |
| `documents` | 改（由 `tasks` 剥离 `schema.sql:50-59`） | 独立数据池文书 | `id` | `uploaded_by→users` | `UNIQUE(content_hash)`（BR-16 判重）；`reason_start/reason_end NOT NULL` 入池检查、`text_length_utf16`；案例信息 5 必填+6 选填（RID-F2-10）；`case_type ENUM('ordinary','guiding','reference')`；`status ENUM('DRAFT','IN_POOL','ARCHIVED')` | task |
| `tasks` | 改（`schema.sql:48-73` 去文书字段） | 任务容器 | `id` | `guideline_version_id→guideline_versions`（NOT NULL，锁定）；`created_by→users` | `uk_tasks_code`；`status ENUM` 9 态（§3.1）；`expert_referral_enabled`、`expert_backfill_days`；删 `source_text/reason_*/labels_json/is_created/annotation_submitted/adjudicated/final_annotation_version_id` | task |
| `task_documents` | 新（D3 核心） | 任务×文书实例 | `id` | `task_id→tasks`；`document_id→documents` | `UNIQUE(task_id, document_id)`；`status ENUM` 11 态（§3.1）；`round_no INT DEFAULT 1`；`version INT DEFAULT 0`（乐观锁，A-13）；`INDEX(status)` | task |
| `task_document_members` | 新（合并 `task_assignees`+`task_adjudicators`） | 每文书标注/裁定成员 | `id` | `task_document_id→task_documents`；`user_id→users`；`assigned_by→users` | `UNIQUE(task_document_id, user_id)`（结构守 BR-50）；`member_role ENUM('ANNOTATOR','ADJUDICATOR')`；生成列 `adjudicator_slot = IF(member_role='ADJUDICATOR', 1, NULL)` + `UNIQUE(task_document_id, adjudicator_slot)`（每文书恰 1 裁定人，A-08）；`assigned_at` | task |
| `annotation_versions` | 改（`schema.sql:128-143`） | 个人命题版本 / 个人关系版本容器 | `id` | `task_document_id→task_documents`；`annotator_id→users`；`unique_proposition_set_id→unique_proposition_sets`（**仅 `stage='RELATION'` 必填**） | `stage ENUM('PROPOSITION','RELATION')`；`status ENUM('DRAFT','FROZEN','SUBMITTED','SUPERSEDED')`；`UNIQUE(task_document_id, stage, annotator_id, round_no, version_no)`；CHECK：`stage='RELATION'` 时 `unique_proposition_set_id IS NOT NULL`；`submitted_at`、`locked_at` | annotation |
| `propositions` | 改（`schema.sql:148-165`） | 个人命题条目（仅命题阶段） | `id` | `annotation_version_id→annotation_versions`；`primary_type_id/secondary_type_id→guideline_element_types`；**`(guideline_version_id, primary_type_id)` / `(guideline_version_id, secondary_type_id)` 复合 FK**（§5.4） | `UNIQUE(annotation_version_id, prop_code)`；`CHECK(start_index < end_index)`；`origin ENUM('ANNOTATOR','ADJUDICATOR_ADDED')`；`guideline_version_id NOT NULL`；`primary_type_code/secondary_type_code` 冗余展示；`sort_order`、`pos_x/pos_y`、`mapping_status ENUM('MAPPED','PENDING_REMAP')` | annotation |
| `unique_proposition_sets` | 新 | 唯一命题集头（每文书的现行基线） | `id` | `task_document_id→task_documents`；`guideline_version_id→guideline_versions`；`formed_by→users`；`superseded_by→unique_proposition_sets`（可空） | `revision_no INT DEFAULT 1`；`UNIQUE(task_document_id, round_no, revision_no)`；`status ENUM('FORMED','SUPERSEDED')`；生成列 `formed_flag = IF(status='FORMED',1,NULL)` + `UNIQUE(task_document_id, formed_flag)`（每文书仅一现行 FORM）；`formed_at` | annotation |
| `unique_propositions` | 新 | 唯一命题条目（关系端点唯一合法域） | `id` | `unique_proposition_set_id→unique_proposition_sets`；`primary_type_id/secondary_type_id→guideline_element_types` + **复合 FK（含 `guideline_version_id`）**；`legacy_personal_prop_id`（可空，映射来源，逻辑引用 `propositions.id`） | `UNIQUE(unique_proposition_set_id, prop_code)`；`UNIQUE(unique_proposition_set_id, id)`（被端点表复合 FK 引用）；`CHECK(start_index < end_index)`；`origin ENUM('ADOPTED','MERGED','ADJUDICATOR_ADDED')`；`guideline_version_id NOT NULL`；`sort_order`、`pos_x/pos_y` | annotation |
| `relations` | 改（`schema.sql:170-183`） | 个人关系版本内关系条目 | `id` | `annotation_version_id→annotation_versions`；`relation_type_id→guideline_relation_types` + **复合 FK（含 `guideline_version_id`）** | `UNIQUE(annotation_version_id, rel_code)`；**去 `endpoints` JSON 与 `expression` 列**；`type_code CHAR(1) CHECK IN ('S','A','M','J','I')`；`guideline_version_id NOT NULL`；`dedup_key VARCHAR(255) NOT NULL`；`status ENUM('ACTIVE','PENDING_RELABEL','PENDING_TIE') DEFAULT 'ACTIVE'` + `status_reason`；生成列 `active_dedup_key = IF(status='ACTIVE', dedup_key, NULL)` + `UNIQUE(annotation_version_id, active_dedup_key)`；`UNIQUE(annotation_version_id, id)`（端点复合 FK 被引用键） | annotation |
| `relation_endpoints` | 新（替代 `endpoints` JSON） | 个人关系版本端点（S/A 双端点、J/M/I 多端点、嵌套） | `id` | `relation_id→relations`；**`proposition_id→unique_propositions(id)`**（A-04 改域）；`child_relation_id→relations(id)`；冗余 `annotation_version_id` + `(annotation_version_id, relation_id)`、`(annotation_version_id, child_relation_id)` 复合 FK；冗余 `unique_proposition_set_id` + `(unique_proposition_set_id, proposition_id)` 复合 FK | `ordinal TINYINT UNSIGNED`（0 起，S/A：0=SOURCE、1=TARGET；J/M/I：0..n-1）；`endpoint_type ENUM('PROPOSITION','RELATION')`；`endpoint_role ENUM('SOURCE','TARGET','MEMBER')`；`UNIQUE(relation_id, ordinal)`、`UNIQUE(relation_id, proposition_id)`、`UNIQUE(relation_id, child_relation_id)`；CHECK 恰一引用 + `child_relation_id <> relation_id`；`KEY(proposition_id)`（BR-82 反查） | annotation |
| `unique_relation_sets` | 新 | 唯一关系集头 | `id` | `task_document_id→task_documents`；`unique_proposition_set_id→unique_proposition_sets`（指向当前修订）；`formed_by→users` | `UNIQUE(task_document_id, round_no)`；`status ENUM('FORMED','SUPERSEDED')` + `formed_flag` 生成列 + `UNIQUE(task_document_id, formed_flag)`；`declare_no_relation BOOLEAN DEFAULT 0`、`no_relation_reason VARCHAR(500)`；CHECK 空关系声明时 `CHAR_LENGTH(TRIM(no_relation_reason)) >= 10`；`formed_at` | annotation |
| `unique_relations` | 新 | 唯一关系集关系条目（仅 `ACTIVE`） | `id` | `unique_relation_set_id→unique_relation_sets`；`relation_type_id→guideline_relation_types` + 复合 FK | `UNIQUE(unique_relation_set_id, rel_code)`；`dedup_key NOT NULL` + `UNIQUE(unique_relation_set_id, dedup_key)`；CHECK 类型 ∈ S/A/J/M/I；`UNIQUE(unique_relation_set_id, id)`（端点复合 FK 被引用键） | annotation |
| `unique_relation_endpoints` | 新 | 唯一关系集端点（与 `relation_endpoints` 同构） | `id` | `relation_id→unique_relations`；`proposition_id→unique_propositions`；`child_relation_id→unique_relations`；冗余 owner/基线集复合 FK 同构 | 列与 CHECK/UNIQUE 同 `relation_endpoints`（`endpoint_type` 同名枚举、`endpoint_role`、`ordinal`、三唯一键、自引用 CHECK）；`KEY(proposition_id)` | annotation |
| `proposition_mappings` | 新 | BR-84 个人命题→唯一命题映射 | `id` | `task_document_id→task_documents`；`unique_proposition_set_id→unique_proposition_sets`；`personal_proposition_id→propositions(id)`；`unique_proposition_id→unique_propositions(id)`（可空） | `UNIQUE(unique_proposition_set_id, personal_proposition_id)`；`map_status ENUM('MAPPED','PENDING_REMAP')`；CHECK `MAPPED` 时 `unique_proposition_id IS NOT NULL`、`PENDING_REMAP` 时为 NULL；`mapped_by`、`mapped_at` | annotation |
| `diagram_layouts` | 新 | 图示布局 1:1 | `id` | `owner_type ENUM('ANNOTATION_VERSION','UNIQUE_RELATION_SET')` + `owner_id`（逻辑多态；无真 FK） | `UNIQUE(owner_type, owner_id)`；`layout_json`（节点坐标、画布、缩放）、`version INT`、`updated_by`、`updated_at`；仅图提及布局保存接口可写（`canEditLayout`） | annotation |
| `adjudications` | 改（`schema.sql:188-203`，废弃 `decisions_json`/`label_decision`/`relation_decision` 迁 `legacy_decisions_json` 只读） | 裁定会话 | `id` | `task_document_id→task_documents`；`adjudicator_id→users`；`guideline_version_id`（逻辑） | `stage ENUM('PROPOSITION','RELATION')`；`round_no`；`status ENUM('DRAFT','SUBMITTED','SUPERSEDED')`；`UNIQUE(task_document_id, stage, round_no)`（每文书恰 1 裁定人，A-08）；`based_on_version_ids JSON`（个人版本 id 集指纹）；`version INT`（乐观锁）；`idempotency_key` 迁入 `idempotency_records`（A-13）；`submitted_at` | adjudication |
| `adjudication_items` | 新（替代 `decisions_json`） | 逐条裁定动作 | `id` | `adjudication_id→adjudications`；`adopted_version_id→annotation_versions`（可空） | `item_type ENUM('PROPOSITION','RELATION','EXPERT')`；`target_key VARCHAR(191)`（命题键/`dedup_key`）；`action ENUM('ADOPT_VERSION','RELABEL','MERGE','NEW','REJECT','AUTO_PASS','EXPERT_REF','EXPERT_RESOLVED')`；`value_json`；`reason VARCHAR(500)`；CHECK：`action <> 'AUTO_PASS'` 时 `CHAR_LENGTH(TRIM(reason)) >= 10`，`AUTO_PASS` 时 `reason IS NULL`；`created_by/created_at`；`INDEX(adjudication_id, item_type)` | adjudication |
| `expert_referrals` | 新 | 专家争议条目（线下，不建账号/角色/权限） | `id` | `adjudication_id→adjudications`；`task_document_id→task_documents`；`created_by/resolved_by→users` | `status ENUM('PENDING','SUSPENDED','RESOLVED','WITHDRAWN')`；`target_key`；`question VARCHAR(1000)`；`deadline_at`；`conclusion TEXT`；`attachment_path`；`chk_er_resolved`（`RESOLVED` 必须 `conclusion/resolved_by/resolved_at` 非空）；`INDEX(task_document_id, status)` | adjudication |
| `export_snapshots` | 新 | 每文书只读快照 | `id` | `task_id→tasks`；`task_document_id→task_documents`；`unique_relation_set_id→unique_relation_sets`；`guideline_version_id→guideline_versions`；`created_by→users` | `UNIQUE(unique_relation_set_id)`（BR-65 复用）；`snapshot_json`（含 `guidelineVersion`、`document`、`uniquePropositions`（含 `characterIndex`）、`uniqueRelations`（端点 `kind/id/code`）、`propositionRoles`、`diagramLayout`、`relationMatrix`、`schemaVersion`）；`content_hash`；只增不改 | kernel/snapshot |
| `exports` | 改（`schema.sql:208-221`） | 导出记录，只增 | `id` | `task_id→tasks`；`snapshot_id→export_snapshots`（回填迁移，A-16）；`created_by→users` | `format ENUM('JSON','EXCEL','SVG','PNG','JPG')`；`guideline_version_id`（原 `guideline_version` 字符串迁移）；`manifest_json`（`snapshot_ids[]`，A-07）；`idempotency_key` 由 `idempotency_records` 管；只 `INSERT/SELECT` | export |
| `idempotency_records` | 新（A-13） | 写接口幂等记录 | `id` | — | `scope VARCHAR(32)`、`scope_key VARCHAR(128)`、`idem_key VARCHAR(64)`、`UNIQUE(scope, scope_key, idem_key)`；`request_hash CHAR(64)`；`result_json JSON`；`created_at`；成功同事务写、失败回滚不留 | kernel/tx |
| `audit_logs` | 保（`schema.sql:241-253` 改造字段） | 9 类审计事件 + 拒绝审计 | `id` | `operator_id/user_id→users`（逻辑） | `event_type ENUM('GUIDELINE','MEMBER_PERMISSION','TASK_TERMINATE','PROPOSITION_FINALIZE','PROPOSITION_ADJUDICATION','RELATION_ADJUDICATION','EXPERT_BACKFILL','EXPORT','RESULT_VIEW','ACCESS_DENIED')`；`action`、`task_id`、`document_id`、`entity_type`、`entity_id`、`before_json/after_json`（替代 `payload`）、`result ENUM('SUCCESS','FAILED','DENIED')`、`trace_id`、`created_at`；只 `INSERT/SELECT` | kernel/audit |

**教学子域（P4，不在本轮核心 DDL，A-03）**：`teaching_exercises`、`teaching_exercise_items`、`teaching_publications`、`knowledge_points`、`teaching_result_sets` + `teaching_propositions` + `teaching_relations` + `teaching_relation_endpoints`（同构于生产 payload，物理隔离）、`teaching_comparisons`、`teaching_diff_items`、`teaching_layouts`；`teaching_practices.standard_annotation_json` 与 `source_text` 在 P4 弃用（`REPO:database/schema.sql:226-236`）。

### 5.4 `propositions` / `unique_propositions` 标签外键如何保证“类型来自所绑指南版本”（A-09 备注 2 的结论）

| 层 | 机制 | 覆盖的违规 | 返回 | 证据 |
|---|---|---|---|---|
| ① 服务层（第一道，必须） | 保存/定版/裁定提交时 `GuidelineVersion.resolveElementType(code, kind)` 以**任务所绑 `guideline_version_id`** 解析，非法即拒；IS/Non（`annotation_enabled=0`）在 `kind='proposition'` 下不可选 | 跨版本取用、自定义类型、IS/Non 入标注、草稿缺类型定版（`assertValidForLock`） | 422 `VALIDATION_TYPE_NOT_IN_VERSION` / `VALIDATION_TYPE_MISSING` | BR-24（`02_F3-F4:21`）、RID-F3-04、UC-06 6a/5a、D-09（`用例/05:28`） |
| ② 数据库（兜底，结论：采用复合 FK，不用触发器） | `propositions`、`unique_propositions` 冗余 `guideline_version_id NOT NULL`；`guideline_element_types` 建 `UNIQUE(guideline_version_id, id)`；建 `FOREIGN KEY (guideline_version_id, primary_type_id) REFERENCES guideline_element_types(guideline_version_id, id)` 及 `secondary_type_id`（可空）；`relations`/`unique_relations` 对 `guideline_relation_types(guideline_version_id, id)` 同法 | 绕过服务层把 A 版本类型 id 挂到 B 版本命题/关系（单列 FK `→guideline_element_types(id)` 拦不住） | DB 1452 → 映射 422 `VALIDATION_TYPE_NOT_IN_VERSION`（兜底，正常路径不触达） | A-09 原文单列 FK；A-09 备注 2（本条为 R2 条件）；BR-24；`_src/02:168` |
| ③ 仍只能靠服务/不可变性 | `annotation_enabled=1`（IS/Non 不设入口）无法用 FK/CHECK 跨表表达；由 ① 校验 + `PUBLISHED` 后版本与类型行禁改（A-09）保证 | 把 `annotation_enabled=0` 的 IS/Non 行 id 写入命题 | 422 `VALIDATION_TYPE_NOT_IN_VERSION` | BR-26（`02_F3-F4:21`）、RID-F1-09、D-09 |
| ④ 历史/旧数据 | `labels_legacy` 只读；迁移脚本把 `labels_json` 旧 code 映射到 v1.2 `guideline_element_types(id)` 后按 ② 校验，失败行进迁移报告人工处理 | 旧 code 断链 | 迁移对账脚本 | A-09、A-16、`REPO:database/schema.sql:259-269` |

> 结论：**双层保证**——服务层 `GuidelineVersion` 解析为主（体验与错误码），DB 复合 FK 兜底（版本一致性结构强制），`annotation_enabled` 不引入触发器，只用服务校验 + 版本不可变 + 单测；`relations`/`unique_relations` 同法对 `guideline_relation_types`。代价：3 表各加 1 列 `guideline_version_id`、2 个唯一键、4 个复合 FK；写入时由 `FinalSetBuilder`/命题保存服务从任务继承版本 id 回填（值来自 `task_documents→tasks.guideline_version_id`，不接受客户端传入）。

---

## 6. D2 联动修改清单终稿（设计阶段同步修订，34 行）

> 说明：本表为“**设计阶段同步修订**”清单，最终文档专列一节；用例 v1.0 / SRS v1.1 原文在交付前按此同步（或保留为修订记录）。C-编号沿用本人 Round 1 §3。

| # | 对象（文件:行 / 编号） | 原文要点 | 改为 | 原因 |
|---|---|---|---|---|
| C01 | `用例/00_编写规范:67` | 任务 8 态（草稿/待标注/标注中/待命题裁定/待关系裁定/已裁定/已导出/已终止） | 补第 9 态“关系标注中”（位于待命题裁定之后、待关系裁定之前）；增“任务文书（文档级）11 态”状态表 | A-05；D2 四阶段中关系标注无状态可落 |
| C02 | `用例/00_编写规范:70,72,74-77` | 唯一命题集是“关系裁定的输入”；个人定版“是本人做关系标注的基线” | 唯一命题集是关系标注与关系裁定的共同基线；个人定版＝命题裁定输入与追溯快照（10% 差异度输入）；关系“待重标”注为关系裁定阶段产生 | D2；A-06 |
| C03 | `用例/00_编写规范:93`（口径 6） | “命题先个人定版，再做关系标注” | “命题→个人定版→命题裁定形成唯一命题集→基于唯一命题集标注关系→关系裁定” | D2 |
| C04 | `用例/02_F3-F4:40,41,43,47`（UC-07 后置/流程 7/BR-30/BR-33/验收 4） | 全员定版后“允许进入关系标注”；全部关系提交后任务转“待命题裁定”；BR-30 命题先个人定版才能做关系标注 | 全员个人定版→文书/任务转“待命题裁定”；删除“允许进入关系标注”；BR-30 改为“关系标注以唯一命题集已形成为前置”；BR-33 删后半句；验收 4 改写 | D2；A-05 |
| C05 | `用例/02_F3-F4:61,62,63,64,65,69`（UC-08） | 前置“本人在该文书的命题集为已个人定版”；步骤 1“打开已定版命题集”；BR-35“只有已个人定版命题可作端点”；BR-39⑥⑦ 映射个人命题；后置“转待命题裁定” | 前置“该文书唯一命题集已形成且本人为本文书标注人员”；步骤 1“打开唯一命题集（只读）与本人关系版本”；BR-35 改为“端点必须属于当前唯一命题集”；BR-39 保留①-⑤，⑥⑦ 移 UC-12；BR-83 端点＝唯一命题集命题记录 ID；后置“转待关系裁定”；验收 4 改为“唯一命题集未形成则拒绝进入” | D2；A-04/A-06 |
| C06 | `用例/02_F3-F4:20,21,22`（UC-06 7a/8a/BR-25） | 删/合并命题“同步更新关系引用，无法同步置待重标”；8a“同文书他人已定版→基线已变更” | 命题标注阶段尚无关系：仅保留序号按原文顺序重排、不复用；删“关系同步/待重标”；8a 取消（个人定版不影响他人） | D2 |
| C07 | `用例/02_F3-F4:83,84,87`（UC-09 前置/BR-56/BR-87） | 前置“本人命题集已个人定版”；BR-56“图元数须等于命题数且无孤立节点” | 前置“该文书唯一命题集已形成”；BR-56 改写为“命题图元数=唯一命题数；关系图元数=唯一关系条数；边与端点一一对应；关系集非空时无孤立命题且唯一根无环；显式空关系声明豁免孤立/角色校验，仍校验计数与边”；BR-87 的“待重标”限定关系裁定阶段 | A-11；D2 |
| C08 | `用例/02_F3-F4:105,107,109`（UC-10 前置/步骤 2/BR-46） | 前置“存在至少 1 份已个人定版版本”；命题区与关系区同屏并排 | 分阶段复用：命题裁定阶段并排个人命题版本；关系裁定阶段并排个人关系版本（命题底稿均为唯一命题集）；前置按阶段二选一；BR-44/45/47 不变 | D2 |
| C09 | `用例/03_F4-F6:17,20,24`（UC-11 后置/BR-84/验收） | 映射失败“仅涉及该命题的关系进入待重标”；任务转“待关系裁定”；BR-84 以待重标阻断 | 映射失败个人命题标“待重映射”（不阻断、供追溯与差异度）；唯一命题集形成后文书转“关系标注中”，全部文书后任务转关系标注中；BR-84 改写；待重标由 BR-82 在关系裁定阶段产生；BR-81/BR-49 不变 | A-06③；D2 |
| C10 | `用例/03_F4-F6:38,40,42,46`（UC-12 前置/步骤 7/BR-82/BR-57/验收） | 前置未区分命题/关系版本；BR-82 仅在关系裁定；验收“任务已裁定” | 前置“各标注人基于唯一命题集的个人关系版本均已提交（单版本即视为已齐）”；步骤 7“文书已裁定→全部文书后任务已裁定”；BR-82 增“关系裁定中修订唯一命题集→新 revision→仅重校验涉及关系”；BR-57 增“且为关系标注前置”；补 BR-39⑥⑦ F4 表述（同键归并、J/M 并入二选一→待裁） | A-05/A-06 |
| C11 | `用例/03_F4-F6:60-61`（UC-13 前置/后置） | 目标关系为“已提交”；任务保持待关系裁定 | 目标关系属于个人关系版本或裁定工作副本中的已提交关系；其余不变 | A-12 |
| C12 | `用例/01_F1-F2:64`（UC-03 BR-13） | “单份文书只有一个标注版本时，任务仍可进入裁定” | 补“单人与单版本同样依次经过命题裁定与关系裁定（BR-49）” | A-05；RID-F4-11 |
| C13 | `用例/05_需求冲突:9`；`_src/04:170`（Q-01） | 指南文件名 v1.2、内页 v1.1，“以内页 v1.1 为准” | 按用户确认以 **v1.2** 为准；导入 `notes` 记录冲突取舍依据（RID-F1-03 人工选定路径） | 已确认口径（brief L47）；A-09 |
| C14 | `_src/01:158`（TBD-01） | “以 PDF 内页 v1.1 为默认口径” | 默认口径 **v1.2**（TBD-01 关闭，保留编号注“已确认 v1.2”） | 已确认口径；A-09 |
| C15 | `用例/05_需求冲突:29`；`_src/04:190`（D-10 / D-10 口径） | “10% 差异度只提示不阻断，不自动计算” | “10% 颗粒度差异度：实现；放共享 `domain/granularity` 纯函数，主输入阶段 UC-11（命题边界+标签），UC-12 只算关系结构子指标作可选提示；只提示、不预选、不阻断、不进校验；权重/阈值/匹配阈值参数入库并标 TBD-02” | 用户已定“实现”（brief L48）；A-15 |
| C16 | `_src/01:141`（2.4 约束 1） | “Vue 3 + Spring Boot + MySQL” | “Vue 3 + Node.js（Express 4）+ MySQL 8.0.16+（mysql2 连接池）”；同步 ADR-01 | D1；A-01/A-18 |
| C17 | `_src/04:26`（3.4 约束表） | “前端 Vue 3、后端 Spring Boot、数据库 MySQL” | “前端 Vue 3、后端 Node.js/Express、数据库 MySQL 8.0.16+（CHECK/生成列强制）” | D1；A-18 |
| C18 | `_src/02:37`（I-DB-01） | “JDBC；UTF-8；事务” | “mysql2 连接池（Node）；UTF-8；事务；最小权限账号；参数化查询” | D1；A-18 |
| C19 | `用例/05_需求冲突:24`；`_src/04:185`（D-05） | “先个人定版再做关系；裁定后按字符区间映射命题” | “先个人定版→命题裁定→唯一命题集→关系标注→关系裁定；个人命题→唯一命题映射（BR-84）用于追溯与 10% 差异度，不阻断” | D2；A-06③ |
| C20 | `_src/02:133`（RID-F2-11） | “维护任务 8 个状态…任务提交后不可回退” | “维护任务 9 个状态（增‘关系标注中’）与文书级 11 态；任务态为文书态同事务投影；提交后不可回退” | A-05 |
| C21 | `_src/02:169`（RID-F3-05） | “改标签/删除/合并后…受影响的关系统一标记‘待重标’” | “重排序号不复用；D2 下命题标注阶段无关系，待重标归 F4（BR-82）” | D2 |
| C22 | `_src/02:172`（RID-F3-08） | “全部标注人员个人定版后允许进入关系标注；任务保持标注中；全部关系提交后再转待命题裁定” | “全部个人定版→待命题裁定；命题裁定形成唯一命题集→关系标注中；全部关系提交→待关系裁定” | D2；A-05 |
| C23 | `_src/02:173`（RID-F3-09） | “仅允许以‘已个人定版’的命题作为关系端点” | “仅允许以已形成唯一命题集中的命题为关系端点；类型限 S/A/J/M/I” | D2；A-04 |
| C24 | `_src/02:175`（RID-F3-11） | “按标注版本内判重：S/A 有序源+目标+类型；J/M/I 元数+无序端点集+类型；J/M 并存由标注人员二选一” | “按个人关系版本内判重（`active_dedup_key` 兜底）；F4 合并多版本按同键重算归并；J/M 并存 F3 提示二选一、F4 提交硬阻断” | A-06；A-10 |
| C25 | `_src/02:180`（RID-F3-16） | “全部提交关系后转‘待命题裁定’” | “转为‘待关系裁定’” | D2 |
| C26 | `_src/02:168,178-179`（RID-F3-04/14/15） | 类型来自所绑版本；角色推导 F3 提示 F4 硬阻断；图元不一致仅告警 | F3-04 补“服务 422 + DB 复合 FK 兜底”；F3-14/15 不变并注“F4 硬阻断由 `DiagramConsistencyChecker.check` 唯一出口” | A-10/A-11 |
| C27 | `_src/02:145,153-159`；`_src/03:5,16-17`（F3/F4 特性描述与刺激响应） | 定版→关系→全部提交后待命题裁定 | 按四阶段重排刺激响应：定版→命题裁定→关系标注→关系裁定 | D2；A-18 |
| C28 | `_src/03:30-31`（RID-F4-05/06） | 映射个人命题；失败标待重映射并使其关系待重标 | F4-05 不变；F4-06 改“失败标待重映射（不阻断，仅追溯与差异度）；待重标由关系裁定中修订唯一命题集产生（BR-82）” | A-06 |
| C29 | `_src/03:34`（RID-F4-09） | 裁定期间新版本挂起并保留草稿；完成后拒收迟到版本 | 命题裁定：重开→文书 `PROP_ADJ_SUSPENDED`，新版本定版→回待命题裁定、草稿保留、刷新版本指纹；关系裁定迟到版本一律拒收 409 | A-05 |
| C30 | `_src/03:36`（RID-F4-11） | “以‘已提交且已个人定版’的版本构成裁定集合” | 按阶段：命题裁定集合＝`FROZEN` 个人命题版本；关系裁定集合＝`SUBMITTED` 个人关系版本；集合为 1 时按单版本继续 | A-05 |
| C31 | `_src/03:37`（RID-F4-12） | 待重标/待重映射/待裁/待回填未清零阻断整单 | 阻断集合＝`{PENDING_RELABEL, PENDING_TIE, PENDING_EXPERT}`；待重映射移出阻断清单（仅告警） | A-06①②③ |
| C32 | `_src/03:38`（RID-F4-13） | 按 BR-39 键校验唯一关系集；J/M 并存人工二选一，无法归并标“待裁”阻断 | 不变；补“裁定中修订唯一命题集后重算 `dedup_key`/`active_dedup_key` 并触发待裁；`PENDING_TIE` 暂存不阻塞其他 `ACTIVE` 行” | A-06④ |
| C33 | `用例/04_用例关系总览`；`用例/06_追溯矩阵`（UC-08 前置依赖） | UC-08 以 UC-07 为前置 | UC-08 以 UC-11（唯一命题集形成）为前置；UC-07 只前置 UC-11 | D2 |
| C34 | `_src/03:62-66` 等（RID-F5-02/06）与旧接口说明 | 导出前生成快照；重复导出复用；未提聚合 | 补“快照在 UC-12 提交事务内按文书冻结（`export_snapshots UNIQUE(unique_relation_set_id)`）；任务级导出聚合 `manifest_json.snapshot_ids`，部分文书未裁定 409；旧 `/tasks/:id/adjudicate` P2 起 410 `GONE_USE_PHASED_ADJUDICATION`” | A-07/A-16 |

---

## 7. 遗留最薄弱假设（≤3）与需用户/甲方拍板事项（≤3）

### 7.1 最薄弱假设

1. **S/A 方向语义与 M 的元数尚未逐字核对指南 v1.2 PDF**：`source=支持/反对者、target=被支持/被反对的结论/主张` 来自 BR-87“最外层被支持端”（`02_F3-F4:87`）与现状 SVG 箭头 `eps[0]→eps[1]`（`REPO:server/routes/exports.js:184-210`）的推断；M 在 BR-39（“J/M/I 的键为元数+无序端点集”）与现状渲染（两起点）间口径不一。缓解：`guideline_relation_types(min_arity/max_arity/ordered)` 数据化，方向翻转不动表结构，只翻 `RelationKeyPolicy.keyOf`/`endpoint_role` 约定与导出矩阵/BR-87 推导；核对后回填 `guideline_relation_types` 种子即可。
2. **`PROP_ADJ_SUSPENDED` 的全部价值依赖“授权重开个人定版”入口真实存在（UC-07 «extend»、RID-F3-17）**：若甲方最终不提供重开入口（或只在待命题裁定前允许重开），则 E07/E08 路径与 `PROP_ADJ_SUSPENDED` 永不触发成为防御性状态；状态机仍自洽，但 R4 对应场景只能以“手工置数据”驱动。需在 RID-F3-17 的“重开授权角色（裁定人/管理员）”上确认。
3. **“关系裁定中修订唯一命题集”（A-06①）是 BR-82/待重标的唯一真实产生者**：若产品不提供裁定人修订命题的入口（只在命题裁定里改），则 `PENDING_RELABEL` 在 D2 下恒为零、BR-82 退化为迁移遗留，R4 S06 的场景只能改成“关系裁定中裁定人重新打开唯一命题集修订”或删除该分支；本稿按 A-06① 保留完整实现路径与 `revision_no+1`。

### 7.2 需用户/甲方拍板（附推荐）

| 编号 | 事项 | 推荐 | 若不采纳的影响 |
|---|---|---|---|
| U-1 | 确认“待重映射不阻断关系标注/关系裁定”（A-06③，RID-F4-12 清单改写） | **同意不阻断**：D2 下关系建在唯一命题集上，个人命题映射失败不波及关系，阻断只会卡死流程 | 若要求阻断：需在进入关系标注前强制“映射清零”门禁并改 UC-11 后置、RID-F4-06/12、R4 场景 |
| U-2 | 确认“关系裁定中允许裁定人修订唯一命题集（A-06①）”，以及 UC-07 重开个人定版的授权角色与时机（RID-F3-17） | **均允许**：修订走 `revision_no+1`、旧集 `SUPERSEDED`、只重校验涉及关系；重开仅裁定人/管理员且留痕 | 不允许修订：删 BR-82 在 F4 的表述、`PENDING_RELABEL` 降为迁移遗留；不允许重开：删 `PROP_ADJ_SUSPENDED` |
| U-3 | 核对指南 v1.2 PDF 原文的 S/A 方向定义与 M 元数（对应 TBD/待核实项） | **按本稿口径**（source=支持/反对者、target=被支持/反对端；M 元数由指南值写入 `guideline_relation_types`） | 若相反/不同：只改 `guideline_relation_types` 种子、`RelationKeyPolicy.keyOf` 的源/目标顺序与导出矩阵/图示、BR-87 文字，DDL 不动 |

---

## 8. 对合并稿与评分项 3 的一句话结论

**评分项 3 能稳拿 20 分档，但有三个“未闭环前不能宣称完成”的前提**：本项目已具备“对象职责表 + 信息专家理由 + 两条规则（BR-23/BR-39）逐项回答‘为什么由它负责/变化时只改哪里/哪些调用方不变/F3·F4 如何复用’ + 任务 9 态/文书 11 态迁移表与阻断表”的完整证据链，评分点（职责表、规则归属、变化隔离）全部落在本系统具体对象与代码缺口上（如 `finalVersion.js:22-36,283-291` 无嵌套/无判重键、`schema.sql:175` endpoints JSON）；**仍缺**：① R3 最终 DDL 必须吸收 §5.4 的复合 FK（`propositions/unique_propositions/relations` 冗余 `guideline_version_id`）与 `relations.active_dedup_key` 生成列、`unique_proposition_sets.revision_no`，否则“类型来自所绑版本”“修订后待重标”会掉回纯服务层且与 §3 E17 不闭合；② R4 场景的 bizCode/表名/`ordinal` 必须按 A-14/A-17/A-04 重写，并与本文件 §3 事件名（`WorkflowPort` 事件枚举）统一注册；③ §6 的 34 行需求同步（尤其 BR-56/BR-82/BR-84 与状态词表、v1.2、技术栈）落到交付文档前，需求侧与设计侧仍有一处文字不一致会被 R5 抽题扣分。补齐这三项后，评分项 3 的“对象职责与信息隐藏”属 20 分档；若缺 ①，最多 16 分档（职责表清楚但结构强制力靠口头）。
