# Round 1 · R2 领域建模者（独立草案）

> 范围：评分项 3“对象职责与信息隐藏”+ 目标实体模型；按 D1–D4（`round0_brief.md` L41-47）与四阶段流程（D2）提出目标领域模型，不改任何其他文件。
> 记号：方法签名用 TS 风格记法，为设计层建议、**待 R3 对齐**；行号证据中 `schema.sql`/`routes/*.js` 指 `legal-argument-annotation-system` 仓库，UC/BR/RID 指用例 v1.0 / SRS v1.1 编号；“待核实”表示未逐字核对原文。

## 0. 一页结论

1. **两层基线保留但换角色**：个人定版仍是命题裁定的输入与追溯快照（保留 BR-29/31/34）；关系标注基线由“个人定版命题”（02_F3-F4 L61、BR-35 L65、BR-53 03_F4-F6 L42）改为“唯一命题集”，因此 BR-39⑥⑦ 与 BR-82 的“待重标”整体从 F3 移入 F4（关系裁定）。
2. **唯一集分阶段建快照**：不设单一 `final_annotation_version_id`，改为 `annotation_sets` 统一容器内的 `unique_prop` / `unique_rel` 两类只读快照（取代 tasks L63、finalVersion.js L44-66 的 `status IN ('submitted','final')` 复用做法）。
3. **结果统一建模、生产与教学共用载荷**：个人命题、唯一命题、个人关系、唯一关系、标准答案、学生作答六类结果同表 `annotation_sets`，命题/关系/端点表只一套；标准答案与学生作答的合并沿用个人 ERD D1（build_doc.py L977-978）与 SRS 附录 B.2 L156。
4. **端点必须成表**：`relations.endpoints JSON`（schema.sql L175）与 `parseRelationValue` 只认 `p数字`（finalVersion.js L22-36）无法承载“关系作为端点”和判重键，改为 `relation_endpoints`（端点类型/端点 ID/次序/角色），与 SRS 附录 B.2 L159、个人 ERD D7（build_doc.py L989-990）一致。
5. **任务加 1 态、文书独立 9 态**：任务 8 态（00_规范 L67）补“关系标注中”共 9 态；每份文书持 `doc_state`（D3），任务状态为文书状态的聚合投影。

---

## 1. 核心对象职责表

> 包名按用例追溯矩阵建议包 `guide / task / annotation / adjudication / export / teaching`（06_追溯矩阵 L117-119）+ 公共 kernel。

| # | 对象（包） | 职责（一句话） | 掌握的信息（信息专家） | 关键方法（名 + 参数 + 返回） | 协作对象 |
|---|---|---|---|---|---|
| O1 | **GuidelineVersion**（guide） | 一个已发布且不可变的指南版本，是全部类型编码与元数的唯一权威来源 | 版本号、状态、锁定标志；本版本要素类型表与关系类型表（含 arity、有序性、图元） | `listTypes(): GuideType[]`；`resolveElementType(code: string, kind: 'prop'\|'non_prop'): ElementType`（非法抛 `TypeNotInVersion`）；`resolveRelationType(code: 'S'\|'A'\|'J'\|'M'\|'I'): RelationType`；`assertSelectable(now: Date): void`；`isLockedByReference(): boolean` | Task、Exercise、PropositionSet、RelationSet |
| O2 | **Document / DocumentPool**（task） | 数据池中的裁判文书原件；对“原文、哈希、裁判理由区间”负全责 | source_text、content_hash、reason_start/end（UTF-16 码元、闭开区间）、案例信息 | `DocumentPool.import(file: UploadedFile): Document`；`DocumentPool.findById(id: DocId): Document`；`doc.sliceVerbatim(start: number, end: number): string \| null`（区间或文本不一致返回 null，BR-22）；`doc.assertWithinReason(start: number, end: number): void`（BR-21）；`doc.reasonRange(): CharRange` | TaskDocument、PropositionSet（BR-23 校验）、ExportSnapshot |
| O3 | **Task**（task） | 任务容器：绑定一个指南版本、聚合多份文书的进度与导出状态 | guideline_version_id、expert_enabled/期限、聚合状态 | `Task.addDocument(docId: DocId, members: DocMember[]): TaskDocument`；`Task.projectedStatus(): TaskStatus`（由文书状态聚合）；`Task.assertMemberRule(userId, docId, role): void`（BR-50） | TaskDocument、GuidelineVersion、ExportService |
| O4 | **TaskDocument**（task） | 一份文书在任务内的独立流转单元：独立成员、独立裁定人、独立阶段状态（D3） | 本文书 doc_state、round_no、当前唯一命题集 ID/唯一关系集 ID、成员与角色、专家开关继承 | `TaskDocument.assignMember(userId: UserId, role: 'annotator'\|'adjudicator'): void`；`TaskDocument.transition(evt: DocEvent): DocState`；`TaskDocument.lockedAnnotatorSets(): AnnotationSet[]`；`TaskDocument.submittedRelationSets(): AnnotationSet[]` | Task、AnnotationSet、AdjudicationSession |
| O5 | **AnnotationSet**（annotation，统一结果容器） | 六类标注结果（personal_prop / unique_prop / personal_rel / unique_rel / standard_answer / student_answer）的元数据与生命周期 | set_type、归属（task_document_id 或 exercise_item_id 二选一）、owner、version/round、status、based_on_set_id、content_hash | `AnnotationSet.createPersonalProp(doc: TaskDocument, owner: UserId): AnnotationSet`；`AnnotationSet.lock(): void`（个人定版，BR-31 只读）；`AnnotationSet.basedOn(): AnnotationSet \| null`；`AnnotationSet.assertMutable(): void`（已定版/已形成抛 `ReadOnly`） | PropositionSet、RelationSet、AdjudicationSession、Comparison |
| O6 | **PropositionSet**（annotation，聚合根：集合躯干 + BR-23） | 持有某一结果的全部命题并守卫三条不变量：在裁判理由区间、只截取不改写、两两不重叠 | 成员命题的 `[start,end)` 与 text、类型、来源、映射状态；所属 Document 与指南版本 | `PropositionSet.checkCandidate(c: {start:number; end:number; text:string}, doc: Document): ConflictResult`；`addProposition(c: NewProposition, doc: Document): Proposition`；`mergePropositions(ids: PropId[], doc: Document): Proposition`；`assertValidForLock(doc: Document): ValidationReport`（F4 硬校验同签名） | Document、GuidelineVersion、RelationSet（映射/修订通知） |
| O7 | **Proposition**（annotation，实体） | 命题值对象：编号、片段、字符索引、一级/二级类型、来源、映射状态 | prop_code、text、start/end、primary/secondary_type_id、origin（adopted/merged/adjudicator_added/annotator）、mapping_status（mapped/pending_remap） | `Proposition.range(): CharRange`；`Proposition.isSameSpan(other: Proposition): boolean`；`Proposition.labelPath(): [string, string \| null]` | PropositionSet、RelationEndpoint |
| O8 | **RelationSet**（annotation，聚合根：关系版本躯干 + BR-39） | 持有本版本全部关系与端点，负责版本内判重、键重算、归并、J/M 并存检测 | 本版本 relations 及其 relation_endpoints、canonical_key、status、嵌套 DAG、所属基线命题集 | `RelationSet.tryAddRelation(d: RelationDraft, baseline: PropositionSet): AddResult`；`RelationSet.canonicalKey(type: string, eps: EndpointRef[]): string`；`RelationSet.mergeFrom(other: RelationSet): MergeReport`；`RelationSet.revalidateFor(revisedPropSet: PropositionSet): RelabelReport`；`RelationSet.assertSubmittable(): void` | PropositionSet（端点域与归属校验）、GuidelineVersion、DiagramRenderer |
| O9 | **Relation & RelationEndpoint**（annotation，实体/值对象） | 一条 S/A/J/M/I 关系及其有序端点的集合；`EndpointRef = {kind:'proposition'\|'relation'; id: number}` 支持嵌套 | relation id/type_code/expression/canonical_key/status；端点 kind、ref、seq、role（source/target/member） | `Relation.arity(): number`；`Relation.direction(): {source: EndpointRef; target: EndpointRef} \| null`（仅 S/A）；`Relation.endpoints(): RelationEndpoint[]`；`Relation.isNested(): boolean` | RelationSet、DiagramRenderer（图示节点中心递归，exports.js L60-106） |
| O10 | **AdjudicationSession**（adjudication） | 一次“命题裁定”或“关系裁定”的会话：并排比对、逐条决策、专家争议、形成唯一集 | phase（prop/rel）、round_no、adjudicator_id、status（open/on_hold/submitted/suspended）、working_set_id、条目列表 | `AdjudicationSession.open(td: TaskDocument, phase: Phase, by: UserId): AdjudicationSession`；`Session.decide(e: DecisionInput): AdjudicationEntry`（动作驱动理由 ≥10 字，BR-52）；`Session.submit(): FormedSets`（调用 PropositionSet / RelationSet 硬校验并落唯一集）；`Session.submitExpert(targetKey: string, question: string): ExpertItem`；`Session.fillBack(itemId: Id, conclusion: string, by: UserId): void` | TaskDocument、AnnotationSet、PropositionSet、RelationSet |
| O11 | **AdjudicationEntry / ExpertItem**（adjudication，实体） | 单条裁定记录（采纳/重标/合并/新建/专家）及其专家状态，只追加不可篡改（BR-52/59） | target_key、action、adopted_set_id、reason、value_json、expert_status（none/pending_fillback/suspended/withdrawn/filled）、回填人与时间 | `Entry.isActionDriven(): boolean`；`ExpertItem.markPending(): void`；`ExpertItem.fillBack(conclusion: string, by: UserId): void`；`ExpertItem.timeout(): void`（仅挂起，BR-60） | AdjudicationSession、TaskDocument |
| O12 | **ExportSnapshot**（export） | 已裁定任务的一次性只读快照：冻结唯一命题集、唯一关系集、布局与指南版本（BR-62/65） | task_id（唯一）、guideline_version_id、manifest_json、content_hash、坐标覆盖 | `ExportSnapshot.freeze(task: Task): ExportSnapshot`（不存在则建，已存在直接复用）；`snapshot.render(fmt: 'SVG'\|'PNG'\|'JPG'): Buffer`；`snapshot.toJson(): object`（含 characterIndex） | Task、AnnotationSet、GuidelineVersion；`exports` 追加记录 |
| O13 | **Exercise / ExerciseItem**（teaching） | 教学练习（一套题 × 一个指南版本 × 标准答案版本）及其逐题项与发布记录 | 绑定指南版本、题目、目标区间、临时副本、尝试次数、发布班级与截止时间、标准答案集引用 | `Exercise.addItem(cmd: ItemInput): ExerciseItem`；`Exercise.publishTo(classIds: ClassId[], policy: PublishPolicy): Publication[]`（发布即锁快照，幂等）；`Exercise.buildStandardAnswer(itemId): AnnotationSet`（standard_answer）；`Exercise.assertPublishable(): void`（BR-70/71 复用同一校验） | GuidelineVersion、KnowledgePoint、ExercisePublication、AnnotationSet、Comparison |
| O14 | **Comparison / DiffItem**（teaching） | 一次学生提交与标准答案的差异汇总与逐条差异；不产出“对错/分数”字段（BR-77） | machine 统计（命题/标签/关系差异数）、教师复评字段（复评分/等级/评语）、双轨记录 | `Comparison.compare(student: AnnotationSet, standard: AnnotationSet): Comparison`；`Comparison.review(score: number, grade: string, by: UserId): void`；`DiffItem.assign(kp: KnowledgePoint): void` | AnnotationSet、KnowledgePoint |

**不建类 / 不建实体（按 SRS 用例口径）**

| 名词 | 处理 | 依据 |
|---|---|---|
| “系统” | 不作参与者/不建类；仅以模块边界表达 | 00_规范 L47“次参与者不写系统” |
| 角色 / 教师 / 学生 | 不建实体、不建角色表；`users.roles` JSON + `users.teaching_role` ENUM 表达，任务内角色由 `task_document_members.member_role` 表达 | SRS 01 L157“账号、角色与班级由外部身份系统/教学平台提供”；ERD D2（build_doc.py L979-980） |
| 专家 | 不建角色/账号/权限；只以 `ExpertItem` 记录线下争议与回填 | BR-58（03_F4-F6 L64）、SRS 01 L159 |
| 标签快照 `labels_json` | 不建类不建表，由 `GuidelineVersion` 的类型集取代 | tasks.js L324-344、exports.js L259-305 为现状折衷；BR-02/BR-08 |
| 论证图示 | 派生视图，不持久化结构；渲染为无状态领域服务 `DiagramRenderer.render(set: AnnotationSet, layout: Layout): Diagram` | 表 7-2 第 21 项“论证图示=派生”（build_doc.py L812）；BR-40/41 |
| 图示布局 | 不作为聚合根/独立业务类，按 `set_layouts` 1:1 附属表存取（`Layout` 值对象挂在 set 上） | SRS 附录 B.2 L160；ERD D5（L985-986） |
| 裁定决策 JSON | 不保留 `decisions_json` 大字段，拆为 `AdjudicationEntry` 实体 | adjudications.js L100-111、schema.sql L194 |
| 通知 / 审计 / 幂等键 | 基础设施服务（`AuditLogger`、`Notifier`），非领域对象 | RID-G-02/G-03（04_附录 L64-66） |
| “发布” | 不作实体类，作带属性的多对多联系拆表 `exercise_publications` | ERD D3（build_doc.py L981-982） |

---

## 2. 四阶段状态机（D2 核心）

### 2.1 任务状态（调整：8 态 → 9 态）

新增 1 态 **关系标注中**：否则“唯一命题集已形成、标注人正在建关系”只能借用“待关系裁定”，与“待=等待裁定”语义冲突。状态词仍沿用 00_规范 L67 的 8 个词并补 1 个。

| # | 当前态 | 事件 | 新态 | 前置校验 | 落库字段/表 | 关联 UC/RID |
|---|---|---|---|---|---|---|
| T1 | 草稿 | 创建者提交任务配置 | 待标注 | ≥1 文书；每文书 ≥1 标注人且 ≥1 裁定人（RID-F2-07）；指南已发布；同一文书无兼任；task_documents 就绪 | `tasks.status='TO_ANNOTATE'`；`task_documents` 插入 `doc_state='DOC_PENDING_PROP'` | UC-03、RID-F2-11（改写） |
| T2 | 待标注 | 任一文书标注人保存首条命题草稿 | 标注中 | 操作者为该文书 annotator；已绑指南版本；`TE→DOC_PROP_ANNOTATING` | `task_documents.doc_state`；`annotation_sets(personal_prop,draft)` 首次创建 | UC-06、RID-F2-17 |
| T3 | 标注中 | 全部文书全部标注人个人定版 | 待命题裁定 | 每份文书每个 annotator 均有 `personal_prop.status='locked'`（单版本同规则） | 各文书 `doc_state='DOC_PENDING_PROP_ADJ'`；`tasks.status='TO_PROP_ADJUDICATE'` | UC-07（改写）、UC-11 前置 |
| T4 | 待命题裁定 | 全部文书命题裁定提交、唯一命题集形成 | 关系标注中 | 每份文书存在 `unique_prop.status='formed'` | `doc_state='DOC_REL_ANNOTATING'`；`tasks.status='REL_ANNOTATING'` | UC-11→UC-08、RID-F3-08（改写） |
| T5 | 关系标注中 | 全部文书全部标注人关系版本已提交 | 待关系裁定 | 每份文书每个 annotator 均有 `personal_rel.status='submitted'` | 各文书 `doc_state='DOC_PENDING_REL_ADJ'`；`tasks.status='TO_REL_ADJUDICATE'` | UC-08、UC-12 前置 |
| T6 | 待关系裁定 | 全部文书唯一关系集形成 | 已裁定 | 无待重标/待裁/待回填；BR-39 无冲突键；BR-87 无无根/多根/成环；图示一致 | 各文书 `doc_state='DOC_ADJUDICATED'`；`tasks.status='ADJUDICATED'` | UC-12、RID-F4-08/12/13 |
| T7 | 已裁定 | 导出成功 | 已导出 | 唯一命题集与唯一关系集已形成；snapshot 已生成 | `tasks.status='EXPORTED'`；`exports` 仅追加 | UC-14、RID-F5-01/02 |
| T8 | 草稿/待标注 | 创建者终止任务 | 已终止 | 二次确认；进入标注中及之后拒绝（BR-19） | `tasks.status='TERMINATED'` | UC-05、RID-F2-14 |
| T9 | 已裁定/已导出 | 迟到版本、人员调整、撤回 | 拒绝（不变，409） | 状态守卫 `assertMutable` | 无写入 | UC-05 4a、UC-11 6a、RID-F4-09 |

**聚合投影规则**（`Task.projectedStatus()`，避免任务级手工置态）：

| 优先级 | 条件（存在任一文书满足） | 任务显示态 |
|---|---|---|
| 1 | 全部 `DOC_PENDING_PROP` | 待标注 |
| 2 | 任一 `DOC_PENDING_PROP` 或 `DOC_PROP_ANNOTATING` | 标注中 |
| 3 | 任一 `DOC_PENDING_PROP_ADJ` / `DOC_PROP_ADJUDICATING` / `DOC_PROP_ADJ_SUSPENDED` | 待命题裁定 |
| 4 | 任一 `DOC_REL_ANNOTATING` | 关系标注中（新） |
| 5 | 任一 `DOC_PENDING_REL_ADJ` / `DOC_REL_ADJUDICATING` | 待关系裁定 |
| 6 | 全部 `DOC_ADJUDICATED` | 已裁定 |

### 2.2 文书级状态（新增：9 态）与迁移表

| # | 当前 doc_state | 事件 | 新 doc_state | 前置校验 | 落库字段/表 | 关联 UC/RID |
|---|---|---|---|---|---|---|
| D1 | DOC_PENDING_PROP | 标注人保存命题草稿 | DOC_PROP_ANNOTATING | 成员=annotator；命题在裁判理由区间、文本=原文切片、不与本人已有命题重叠（BR-21/22/23）；类型∈所绑版本（草稿可空） | `annotation_sets(personal_prop, draft)`；`propositions` 增/改 | UC-06、RID-F3-01～06 |
| D2 | DOC_PROP_ANNOTATING | 标注人提交个人定版 | 本人 set→locked；全部 annotator 均 locked 时 `DOC_PENDING_PROP_ADJ` | `PropositionSet.assertValidForLock(doc)`：无未选类型、无重叠、均在区间、类型合法（UC-07 L42） | `annotation_sets.status='locked', locked_at`；审计事件“命题定版” | UC-07、RID-F3-07/08 |
| D3 | DOC_PENDING_PROP_ADJ | 裁定人打开命题裁定 | DOC_PROP_ADJUDICATING | 裁定人∈本文书 adjudicator 且不是 annotator（`UNIQUE(task_document_id,user_id)` 结构保证 BR-50）；HAVING 全部个人集 locked | `adjudication_sessions(phase='prop', round_no=1, status='open', working_set_id)`；`annotation_sets(unique_prop, draft)` 工作副本 | UC-11、RID-F4-01/11 |
| D4 | DOC_PROP_ADJUDICATING | 裁定期间授权重开个人定版并产生新版本 | DOC_PROP_ADJ_SUSPENDED | 重开需授权（裁定人/管理员，BR-31）；旧 set→superseded，新 set version_no+1 | `annotation_sets.status='superseded'`（旧）与 `locked`（新）；`adjudication_sessions.status='suspended'`（条目草稿保留） | UC-07 «extend»、UC-11 6a、RID-F4-09 |
| D5 | DOC_PROP_ADJ_SUSPENDED | 新版本个人定版完成 | 回到 DOC_PENDING_PROP_ADJ（再开同一 session/round，保留草稿） | 全部 annotator 最新 set 均 locked | `adjudication_sessions.status='open'`（新列参与并排） | UC-11 6a、RID-F4-09 |
| D6 | DOC_PROP_ADJUDICATING | 裁定人提交命题裁定 | DOC_REL_ANNOTATING | 条目全部处理；动作驱动理由 ≥10 字（新增/重标/合并）；唯一命题集通过 BR-23 硬校验（不重叠、区间内、类型合法） | `unique_prop.status='formed'`；`propositions`（唯一集，origin∈adopted/merged/adjudicator_added）；个人命题映射：`propositions.mapping_status='mapped'`/`'pending_remap'`（失败不阻断）；`adjudication_sessions.status='submitted', submitted_at`；`task_documents.doc_state`、`prop_set_id` | UC-11、RID-F4-03/05/06/14 |
| D7 | DOC_REL_ANNOTATING | 标注人新建/保存关系草稿 | DOC_REL_ANNOTATING | 端点∈当前 `unique_prop`（BR-35 改写）；`RelationSet.tryAddRelation` 通过（BR-39：重复拒/加；J/M 并存提示由标注人二选一）；类型∈版本；嵌套无环 | 首次建 `annotation_sets(personal_rel, based_on_set_id=prop_set_id, draft)`；`relations` + `relation_endpoints` | UC-08、RID-F3-09/10/11 |
| D8 | DOC_REL_ANNOTATING | 标注人提交关系版本 | 本人 set→submitted；全部 annotator 均 submitted 时 `DOC_PENDING_REL_ADJ`（单版本即视为已齐 BR-49） | `RelationSet.assertSubmittable()`：无 pending_relabel/pending_adjudication；类型合法；嵌套无环；空关系须显式声明“无关系” | `annotation_sets.status='submitted', submitted_at` | UC-08、RID-F3-16（改写）、BR-49 |
| D9 | DOC_PENDING_REL_ADJ | 裁定人打开关系裁定 | DOC_REL_ADJUDICATING | 唯一命题集已形成（BR-57）；成员=adjudicator | `adjudication_sessions(phase='rel', round_no, status='open')`；`annotation_sets(unique_rel, draft)` | UC-12、RID-F4-07 |
| D10 | DOC_REL_ADJUDICATING | 裁定人逐条采纳/新建/合并关系 | 不变 | 类型∈版本；端点有效；理由 ≥10 字；条目落库 | `adjudication_entries`；工作副本 `relations`/`relation_endpoints` | UC-12 主流程、BR-51/52 |
| D11 | DOC_REL_ADJUDICATING | 裁定人修订唯一命题集（增/删/合并/改类型） | 不变（产生 `unique_prop` 新修订） | 走同一 `PropositionSet` 硬校验（BR-23）；仅重校验**涉及**该命题的关系（经 `relation_endpoints.proposition_id` 反查，BR-82）：端点失效/元数不足→`pending_relabel`；其余重算 `canonical_key`，出现 J/M 同端点集或同键不可归并→`pending_adjudication` | `annotation_sets(unique_prop, revision_no+1)`，旧修订 superseded；`relations.status/canonical_key` | UC-12、BR-82、BR-39⑥ |
| D12 | DOC_REL_ADJUDICATING | 提交被阻断（不迁移） | 不变 | 存在 `pending_relabel` / `pending_adjudication` / 专家 `pending_fillback` 或 `suspended`；图示孤立节点；BR-87 无根/多根/成环；空集未声明 | 返回 409/422 + 清单；无写入 | UC-12 6b/6c、RID-F4-07/12/13 |
| D13 | DOC_REL_ADJUDICATING | 某条关系无法判断→提交专家裁决 | 不变（文档仍待关系裁定） | `tasks.expert_enabled=1`；争议点与问题非空 | `adjudication_entries(entry_kind='expert', expert_status='pending_fillback')`；session 置 `on_hold` | UC-13、RID-F4-10、BR-58/59 |
| D14 | DOC_REL_ADJUDICATING | 专家条目回填 / 超时 / 撤回 | 不变 | 回填非空→触发 D11 同款影响域重校验；超时仅 `suspended`（不自动流转，BR-60）；撤回→`withdrawn` | `expert_status`、`expert_conclusion`、回填人/时间 | UC-13 7a/6a、BR-59/60 |
| D15 | DOC_REL_ADJUDICATING | 裁定人提交关系裁定 | DOC_ADJUDICATED | 上述阻断项全部清零；BR-39 键唯一（J/M 已二选一）；BR-87 硬阻断通过；无孤立节点 | `unique_rel.status='formed'`；`adjudication_sessions.status='submitted', submitted_at`；`task_documents.doc_state='DOC_ADJUDICATED', rel_set_id`；`tasks.status`（聚合→已裁定） | UC-12、RID-F4-08/12/13 |
| D16 | DOC_ADJUDICATED | 导出 | 不变（任务→已导出） | 唯一集均已形成；`canExport` | `export_snapshots`（UNIQUE task_id）+ `exports` 追加；`tasks.status='EXPORTED'` | UC-14、RID-F5-02/05/06、BR-64/65 |
| D17 | DOC_ADJUDICATED | 迟到版本/人员调整/重开 | 拒绝（不变） | 状态守卫 | 无写入；409 | UC-05 4a、RID-F4-09 |

### 2.3 命题子状态与两层基线

| 层次 | 状态词（00_规范 L68-70） | 承载对象/字段 | 说明 |
|---|---|---|---|
| 个人命题集 | 未提交 / 已个人定版 | `annotation_sets(set_type='personal_prop').status = 'draft' / 'locked'`；被重开旧集 `superseded` | 定版后只读；重开只能新建 version_no+1，旧集只读保留（BR-31、RID-F3-17） |
| 个人命题（条目） | 草稿态“类型待补” | `propositions.primary_type_id / secondary_type_id` 可空（仅 draft）；lock 前 `assertValidForLock` 强制非空 | 草稿允许缺类型，定版/裁定形成时禁止（UC-06 5a、UC-07 2a） |
| 命题裁定结果 | 未裁定 / 采纳 / 未采纳 / 裁定人补充 | 进入 `unique_prop` 的命题：`propositions.origin='adopted'\|'merged'\|'adjudicator_added'`；未采纳不入库，只在 `adjudication_entries` 记 `action`（含被判未采纳的 target_key） | “未裁定”=会话未提交且条目未处理；“裁定人补充”对应 origin=adjudicator_added（BR-81） |
| 唯一命题集 | 未形成 / 已形成 | 无 `unique_prop` 行或 draft 工作副本 = 未形成；`status='formed'` = 已形成；修订=`revision_no` 递增的新行 | 取代 tasks L63 `final_annotation_version_id` 的单指针 |
| 个人命题→唯一命题映射 | 已映射 / 待重映射 | 个人集 `propositions.mapping_status`（D2 后**仅用于追溯与 10% 差异度**；不再触发关系“待重标”，因关系尚未标注） | 改写 BR-84 / RID-F4-06 的因果链 |

**两层基线的取舍**：① 个人定版**保留**（不可变审计快照、重开对象、BR-34 差异度输入），但不再是关系标注端点域；② 唯一命题集是关系标注与关系裁定的**唯一基线**，形成即冻结，关系裁定中的命题修订只能产生新修订并触发 D11 影响域重校验（BR-82）；③ 简化掉的是“个人定版→关系标注”的 BR-30/35 端点前置与“个人关系→唯一命题映射后重标”（BR-39⑥⑦），二者在 D2 下无对象可作用。

### 2.4 关系子状态与四个“未清零”标记

| 层次 | 状态词（00_规范 L71-72） | 承载对象/字段 | 触发 / 清除 |
|---|---|---|---|
| 个人关系版本 | 未提交 / 已提交 | `annotation_sets(set_type='personal_rel').status='draft' / 'submitted'` | 提交即只读 |
| 关系（个人版本内条目） | 已提交 / 待重标 / 待裁 | `relations.status='active' / 'pending_relabel' / 'pending_adjudication'` | D2 下**待重标/待裁只在关系裁定阶段出现**：待重标由 D11 命题修订产生，清于裁定人重选端点或删除关系并重算键后；待裁由键重算后 J/M 并存或无法归并产生，清于裁定人二选一后 |
| 唯一关系集 | 未形成 / 已形成 | 无 `unique_rel` 或 draft = 未形成；`status='formed'` = 已形成 | D15 形成即任务/文书已裁定 |

| 标记 | 落在哪个字段 | 产生事件 | 清零条件 | 阻断谁 |
|---|---|---|---|---|
| 待重映射 | `propositions.mapping_status='pending_remap'`（personal_prop 集） | D6 命题裁定形成唯一集，个人命题按字符区间无对应 | 裁定人补映射/标记已归档（过程性，可豁免） | 仅阻断“文书级命题裁定归档”提示，**不阻断**进入关系标注（待 R1/R4 确认是否纳入 RID-F4-12 清单） |
| 待重标 | `relations.status='pending_relabel'` | D11 唯一命题集修订致端点失效/元数不足 | 关系端点重选或删除、`canonical_key` 重算 | 阻断关系裁定提交（D12、RID-F4-12） |
| 待裁 | `relations.status='pending_adjudication'` | D11 键重算后 J/M 同端点集并存或同键不可归并 | 裁定人在 `adjudication_entries` 二选一/归并 | 阻断关系裁定提交（D12、RID-F4-13） |
| 待回填 | `adjudication_entries.expert_status='pending_fillback'`（超时 `'suspended'`） | D13 提交专家裁决 | 裁定人回填结论并触发重校验，或撤回 | 阻断关系裁定提交（D12、RID-F4-12）；超时仅挂起不自动流转（BR-60） |
| 裁定挂起（新版本） | `adjudication_sessions.status='suspended'` + `doc_state='DOC_PROP_ADJ_SUSPENDED'` | D4 裁定期间个人定版被重开并回传新版本 | D5 新版本定版 | 阻断命题裁定提交，保留草稿 |

---

## 3. D2 对现有需求文档的联动修改清单（追溯用）

| # | 受影响条目（文件/编号） | 现文要点 | D2 改写要点 |
|---|---|---|---|
| C1 | 00_规范 §四 L67 | 任务 8 态 | 增至 9 态，新增“关系标注中”；补“任务文书（文档级）9 态”状态词表 |
| C2 | 00_规范 §四 L70/L72/L74-77 | 唯一命题集是关系裁定输入；个人定版是本人关系标注基线 | 唯一命题集是**关系标注与关系裁定**的共同基线；个人定版=命题裁定输入与追溯快照；修正“两层定版”说明第 1 条 |
| C3 | 00_规范 §六 L93（口径 6） | “命题先个人定版，再做关系标注” | “命题→个人定版→命题裁定形成唯一命题集→基于唯一命题集标注关系→关系裁定” |
| C4 | 00_规范 §六 L94（口径 7） | 单版本也走裁定 | 不变；在四阶段下明确“单版本同样经过两次裁定” |
| C5 | UC-06 L21 BR-25、7a | 删除/合并导致序号重排“同步更新关系引用，无法同步则置引用待重标” | D2 下命题标注阶段**尚无关系**，删去关系同步与待重标，只保留序号重排不复用；8a“同文书他人已定版→基线已变更”取消（不影响他人） |
| C6 | UC-06 L21 BR-26、L23 包含关系 | 不提供 IS/Non 入口；UC-07 以本用例完成为前置 | 不变；含类型来自所绑指南版本 |
| C7 | UC-07 L40 后置、L41 步骤 7、L43 BR-30/BR-33、L45、L47 验收 4 | 全员定版后“允许进入关系标注”；全部关系提交后任务转待命题裁定；BR-30 命题先个人定版才能做关系标注 | 全员个人定版后文书转**待命题裁定**、任务转待命题裁定；BR-30 改为“关系标注以已形成的唯一命题集为前置，个人定版仅为命题裁定前置”；删 BR-33 后半句；«extend» 依赖改为“UC-11 以 UC-07 为前置” |
| C8 | UC-08 L61 前置、L62 后置、L63 步骤 1、L64 异常、L65 BR-35/BR-39/BR-83、L69 验收 | 前置“本人在该文书的命题集为已个人定版”；步骤 1“打开已定版命题集”；BR-35 只有已个人定版命题可作端点；BR-39⑥⑦ 裁定后映射重写；后置“全部关系提交后任务转待命题裁定” | 前置改为“该文书唯一命题集已形成（命题裁定完成）且本人为本文书标注人员”；步骤 1“打开唯一命题集（只读）与本人关系版本”；BR-35 改为“端点必须属于当前唯一命题集”；BR-39 保留①-⑤，⑥⑦ 移至 UC-12；BR-83 端点=唯一命题集命题记录 ID；后置改“全部关系版本提交后文书转待关系裁定”；验收 4 改为“给定唯一命题集未形成，当进入关系标注，则被拒绝” |
| C9 | UC-09 L83 前置、L87 BR-87 | 前置“本人命题集已个人定版”；待重标关系所连命题角色“未定” | 前置改“该文书唯一命题集已形成”；BR-87 的“待重标”限定为关系裁定阶段（D11 产生）；F3 提示级、F4 硬阻断不变 |
| C10 | UC-10 L105 前置、L107 步骤 2、L109 BR-46 | 前置“存在至少 1 份已个人定版版本”；命题区与关系区同屏并排 | 分阶段复用：命题裁定阶段并排 `personal_prop` 版本；关系裁定阶段并排 `personal_rel` 版本（命题底稿均为唯一命题集）；前置按阶段二选一；BR-44/45/47 不变 |
| C11 | UC-11 L17 后置、L18 步骤 8、L20 BR-84/81、L24 验收 | 映射失败“仅涉及该命题的关系进入待重标”；任务转“待关系裁定”；BR-84 围绕待重标阻断 | 后置：映射失败的个人命题标“待重映射”（追溯/差异度用，不阻断）；唯一命题集形成后文书转**关系标注中**，全部文书完成后任务转关系标注中；BR-84 改写为“唯一命题集形成后映射个人命题：失败标待重映射，不影响关系标注；待重标规则由 BR-82 在关系裁定阶段处理”；BR-81/BR-49/单版本不变 |
| C12 | UC-12 L38 前置、L40 步骤 7、L42 BR-82/BR-39、L46 验收 | 前置“全部已提交关系版本已提交（单版本即视为已齐）”未区分命题/关系版本；BR-82 仅存在于关系裁定；验收“任务已裁定” | 前置明确为“各标注人基于唯一命题集的个人关系版本均已提交”；步骤 7 改为“文书已裁定→（全部文书后）任务已裁定”；BR-82 增加“关系裁定中修订唯一命题集→产生新修订→仅重校验涉及关系”；补 BR-39⑥⑦ 的 F4 版本表述（同键归并、J/M 并入二选一→待裁） |
| C13 | UC-13 L60-61 前置/后置 | 目标关系为“已提交”；任务保持待关系裁定 | 目标关系属于“个人关系版本或裁定工作副本中已提交关系”；其余不变 |
| C14 | UC-14 L82 前置、L84 步骤 4 | 读取唯一命题集、唯一关系集与指南版本 | 不变（快照从 `unique_prop`+`unique_rel` 取） |
| C15 | BR-39⑥⑦、BR-53、BR-30、BR-33、BR-35、BR-82、BR-84 | 见上 | 按 C7–C12 改写；其余 BR-21～24、29、31、36～38、40～47、48～52、54～60 不变 |
| C16 | RID-F2-11（02_F1-F3 L133） | 任务 8 个状态 | 改为 9 个状态并列出词表 |
| C17 | RID-F3-05（L169） | 改标签/删除/合并后“受影响的关系统一标记待重标” | 改为“重排序号；D2 下命题标注阶段无关系，待重标归 F4（BR-82）” |
| C18 | RID-F3-08（L172） | 全部标注人员个人定版后允许进入关系标注；任务保持标注中；全部关系提交后转待命题裁定 | 改为“全部标注人员个人定版→待命题裁定；命题裁定形成唯一命题集→关系标注中；全部关系提交→待关系裁定” |
| C19 | RID-F3-09（L173） | 仅允许已个人定版命题作为端点 | 改为“仅允许唯一命题集中的命题作为端点，类型限 S/A/J/M/I” |
| C20 | RID-F3-11（L175） | 按版本内判重（S/A 有序；J/M/I 元数+无序集；J/M 二选一） | “版本”明确为个人关系版本（`personal_rel`）；F4 合并多版本按同键重算归并 |
| C21 | RID-F3-16（L180） | 全部提交关系后转“待命题裁定” | 改为转“待关系裁定” |
| C22 | RID-F3-14（L178） | 角色推导 F3 提示、F4 硬阻断 | 不变；补“角色推导输入=已形成唯一关系集或当前个人关系版本（F3）” |
| C23 | RID-F4-05/06（03_F4-F6 L30-31） | 映射个人命题；失败标待重映射并使其关系待重标 | F4-05 不变；F4-06 改为“映射失败的个人命题标待重映射（不阻断、用于追溯与差异度），待重标由关系裁定阶段的命题修订产生（BR-82）” |
| C24 | RID-F4-07（L32） | 仅唯一命题集已形成时进入关系裁定 | 不变；并作为进入**关系标注**的前置 |
| C25 | RID-F4-09（L34） | 裁定期间新版本挂起、保留草稿；完成后拒收迟到版本 | 明确挂起发生于命题裁定（`DOC_PROP_ADJ_SUSPENDED`），新增恢复路径（新版本定版→原会话继续） |
| C26 | RID-F4-11（L36） | 以“已提交且已个人定版”的版本构成裁定集合 | 按阶段拆：命题裁定集合=`locked` 的 `personal_prop`；关系裁定集合=`submitted` 的 `personal_rel` |
| C27 | RID-F4-12（L37） | 待重标/待重映射/待裁/待回填未清零阻断整单 | 待重标/待裁/待回填阻断关系裁定提交；待重映射是否留在阻断清单**待甲方/R4 确认**（本草案建议不阻断，标为非阻断告警） |
| C28 | RID-F4-13（L38） | 按 BR-39 键校验唯一关系集；无法归并标待裁阻断 | 不变；补“裁定中修订唯一命题集后重算键并触发待裁” |
| C29 | RID-F4-03/04/08/14、RID-F5-01～06、RID-G-02 | 见原文 | 不变（落表/落字段按 §4） |
| C30 | 05_需求冲突 8.2 D-05（L24）、SRS 附录 C.2 D-05（04_附录 L185）、00_规范 §四 L74-77 | “先个人定版再做关系；裁定后按字符区间映射命题” | 改为“先个人定版→命题裁定→唯一命题集→关系标注→关系裁定；个人命题→唯一命题映射用于追溯与差异度”；D-03/D-04/D-09/D-10 不变 |
| C31 | SRS 02 §3.2.3.1 L145、3.2.3.2 L156-159；SRS 03 §3.2.4.1 L5、3.2.4.2 L16-17 | 刺激响应序列为“定版→关系→全部提交后待命题裁定” | 按四阶段重排刺激响应：定版→命题裁定→关系标注→关系裁定 |
| C32 | 用例 04 用例关系总览、06 追溯矩阵 UC-08 前置依赖 | UC-08 以 UC-07 为前置（02 L45、L69） | 改为 UC-08 以 UC-11（命题裁定形成唯一命题集）为前置；UC-07 仅前置 UC-11 |

---

## 4. 目标实体模型

### 4.1 SRS 17 概念实体 / 个人 ERD 16 实体 → 目标表映射

| SRS 附录 B.2 实体（L146-162） | 个人 ERD 实体（build_doc.py L831-853） | 目标表 | 处置 |
|---|---|---|---|
| 用户 | 用户 | `users` | 保留 |
| 角色 | 角色 | **不建表**（`users.roles` JSON + `users.teaching_role` ENUM；SRS 01 L157 角色外部提供） | 不落表 |
| 班级 | 班级 | `classes`（外部只读缓存，`external_class_id` UK） | 新增 |
| 裁判文书 | 裁判文书 | `documents`（数据池）+ `task_documents`（任务×文书） | 新增（由 `tasks` 剥离） |
| 指南版本 | 指南版本 | `guideline_versions` | 新增 |
| 要素类型 | 要素类型 | `guideline_element_types`（`annotation_enabled=0` 登记 IS/Non） | 改造（自 `labels`） |
| 关系类型 | 关系类型 | `guideline_relation_types`（含 `min_arity/max_arity/ordered`） | 新增 |
| 知识点 | 知识点 | `knowledge_points` | 新增 |
| 练习 | 练习 | `exercises`（+ `exercise_items`、`exercise_publications`） | 改造（自 `teaching_practices`） |
| 练习题 | 练习题 | `exercise_items`（+ `exercise_item_knowledge_points`） | 新增 |
| 标注结果 | 标注结果（标准答案/学生作答） | `annotation_sets`（6 类 set_type 统一容器） | 改造（自 `annotation_versions`） |
| 命题 | 命题（含来源/映射状态） | `propositions` | 改造 |
| 关系 | 关系 | `relations`（去 endpoints JSON，加 `canonical_key/status`；不设 `parent_relation_id`） | 改造 |
| 关系端点 | （联系“连接”，带端点次序/角色，L879） | `relation_endpoints` | 新增 |
| 图示布局 | 图示布局（1:1） | `set_layouts`（`set_id` 唯一） | 新增 |
| 比对结果 | 比对结果 | `comparisons` | 新增 |
| 差异项 | 差异项 | `diff_items` | 新增 |

### 4.2 表清单（按“保留 / 改造 / 新增”）

**A. 保留现有表（2）**

| 表名 | 用途 | 主键 | 关键外键 | 重要约束 |
|---|---|---|---|---|
| `users` | 标注+教学统一账号 | `id` | — | `uk_users_username`；`roles` JSON（admin/creator/annotator/adjudicator）；`teaching_role` ENUM；不建角色表（schema.sql L27-43） |
| `audit_logs` | 9 类审计事件追加写 | `id` | `user_id`（逻辑） | 只增不改；写点由现状 3 处扩到 RID-G-02 清单（04_附录 L64） |

**B. 改造现有表（6）**

| 表名（原表） | 用途 | 主键 | 关键外键 | 重要约束 / 差异 |
|---|---|---|---|---|
| `guideline_element_types`（原 `labels`） | 版本内命题类型（含非命题 IS/Non 登记） | `id` | `guideline_version_id` | `UNIQUE(guideline_version_id, code)`（原 `uk_labels_code` 全局唯一 L120）；`level` ENUM；`kind` ENUM('proposition','non_proposition')；`annotation_enabled` 默认 0 于 IS/Non；`parent_code` 自引用；已发布版本行禁改 |
| `tasks`（原 tasks 去文书字段） | 任务容器 | `id` | `guideline_version_id`→`guideline_versions`；`created_by`→users | `uk_tasks_code`；`status` ENUM 9 态；`expert_enabled`、`expert_deadline_days`；删除 source_text/reason_*/labels_json/is_created/annotation_submitted/adjudicated/final_annotation_version_id（迁到 documents/task_documents/task_doc 状态） |
| `annotation_sets`（原 `annotation_versions` L128-143） | 统一结果容器（个人/唯一/标答/作答） | `id` | `task_document_id`→`task_documents`（可空）；`exercise_item_id`→`exercise_items`（可空）；`owner_user_id`→users；`based_on_set_id`→`annotation_sets`（自引用） | `set_type` ENUM 6 值；`CHECK`：`task_document_id` 与 `exercise_item_id` 恰一非空；`version_no`、`round_no`、`revision_no`、`status`、`locked_at`、`submitted_at`、`content_hash`；生产 set 组合唯一性由服务层 + 生成列唯一索引保证（NULL 不参与唯一比较） |
| `propositions`（原 L148-165） | 命题条目，生产与教学共用 | `id` | `set_id`→`annotation_sets`；`primary_type_id`/`secondary_type_id`→`guideline_element_types` | `UNIQUE(set_id, prop_code)`；`CHECK(start_index < end_index)`；`origin` ENUM('annotator','adopted','merged','adjudicator_added','teacher')；`mapping_status` ENUM('mapped','pending_remap','na')；`source_prop_ids` JSON（映射来源）；字符索引为 UTF-16 码元 `[start,end)`（D-11） |
| `relations`（原 L170-183） | 关系条目 | `id` | `set_id`→`annotation_sets`；`relation_type_id`→`guideline_relation_types` | `UNIQUE(set_id, rel_code)`；`type_code CHAR(1) CHECK IN ('S','A','M','J','I')`；`canonical_key VARCHAR(255)`；`status` ENUM('active','pending_relabel','pending_adjudication')；`CREATE INDEX (set_id, canonical_key)`；`expression VARCHAR(512)`；删除 `endpoints JSON` |
| `exports`（原 L208-221） | 导出记录，只增 | `id` | `task_id`→tasks；`snapshot_id`→`export_snapshots`；`created_by` | `format` ENUM('JSON','EXCEL','SVG','PNG','JPG')；`guideline_version` 字符串改为 `guideline_version_id` 逻辑外键；无 UPDATE/DELETE 权限 |

**C. 新增表（14）**

| 表名 | 用途 | 主键 | 关键外键 | 重要约束 |
|---|---|---|---|---|
| `guideline_versions` | 指南版本 | `id` | `imported_by`→users | `UNIQUE(version_code)`（如 `v1.2`）；`status` ENUM('draft','published','disabled')；`source_file`、`source_note`（记录“文件名 v1.2 / 内页 v1.1”的取舍依据，RID-F1-03）；`published_at`、`imported_at`；`published` 后行与子表禁改（仅新增版本，BR-02） |
| `guideline_relation_types` | 版本内关系类型与元数 | `id` | `guideline_version_id` | `UNIQUE(guideline_version_id, code)`；`code` IN S/A/J/M/I；`min_arity`、`max_arity`（NULL=不限）、`ordered BOOLEAN`、`diagram_symbol`、`formal_pattern`、`logic_meaning` |
| `documents` | 独立数据池 | `id` | `uploaded_by`→users | `content_hash` UK（BR-16 判重依据）；`reason_start`/`reason_end` 非空于入池；`case_type` ENUM('ordinary','guiding','reference')；案例信息 5 必填+6 选填（RID-F2-10）；`status` ENUM('draft','in_pool','archived') |
| `task_documents` | 任务×文书实例（D3 核心） | `id` | `task_id`→tasks；`document_id`→documents；`prop_set_id`/`rel_set_id`→`annotation_sets`（可空） | `UNIQUE(task_id, document_id)`；`doc_state` ENUM 9 值；`round_no INT DEFAULT 1` |
| `task_document_members` | 每文书标注/裁定人员及角色（替代 `task_assignees`+`task_adjudicators`） | `id` | `task_document_id`→`task_documents`；`user_id`→users | `UNIQUE(task_document_id, user_id)`（结构上强制同一文书不得既标注又裁定，BR-50）；`member_role` ENUM('annotator','adjudicator')；服务层校验每文书 ≥1 annotator 且 ≥1 adjudicator；**放宽**原 `uk_task_adjudicators_task` 每人 1 裁定限制（schema.sql L101） |
| `relation_endpoints` | 关系端点（S/A 双端点、J/M/I 多端点、嵌套） | `id` | `relation_id`→`relations`（ON DELETE CASCADE）；`proposition_id`→`propositions`（可空）；`target_relation_id`→`relations`（可空） | 见 §4.3 |
| `adjudication_sessions` | 命题/关系裁定会话（替代 `adjudications` 主行，L188-203） | `id` | `task_document_id`→`task_documents`；`adjudicator_id`→users；`working_set_id`→`annotation_sets` | `UNIQUE(task_document_id, phase, round_no)`；`phase` ENUM('prop','rel')；`status` ENUM('open','on_hold','submitted','suspended')；`submitted_at` |
| `adjudication_entries` | 逐条裁定与专家条目（替代 `decisions_json` L194） | `id` | `session_id`→`adjudication_sessions`；`adopted_set_id`→`annotation_sets`；`expert_filled_by`→users | `entry_kind` ENUM('adopt_version','relabel','merge','new','expert','no_action'); `target_key VARCHAR(128)`（命题键/`canonical_key`）；`reason VARCHAR(500)`（动作驱动时服务层校验 ≥10 字）；`expert_status` ENUM('none','pending_fillback','suspended','withdrawn','filled')；`expert_question`、`expert_conclusion`、`expert_filled_at`；只追加 |
| `export_snapshots` | 导出只读快照 | `id` | `task_id`→tasks；`guideline_version_id`；`created_by` | `UNIQUE(task_id)`（BR-65 重复导出复用同一快照）；`manifest_json`（冻结 `unique_prop`+`unique_rel`+标签+坐标+字符索引）；`content_hash` |
| `classes` | 外部班级只读缓存 | `id` | — | `UNIQUE(external_class_id)`；无写业务接口（D-14） |
| `exercises`（改造自 `teaching_practices` L226-236） | 练习 | `id` | `guideline_version_id`；`created_by`→users | `status` ENUM('draft','published','unpublished','archived')；`attempt_limit`、`answer_policy`、`pass_score`；删除 `standard_annotation_json`（改为 `annotation_sets.standard_answer` 按题挂载） |
| `exercise_items` | 练习题 | `id` | `exercise_id`→`exercises`；`document_id`→`documents` | `UNIQUE(exercise_id, seq_no)`；`copy_text`（临时副本）、`range_start/range_end`（发布时固化，RID-F6-06）、`item_type`、`score` |
| `exercise_publications` / `exercise_item_knowledge_points` | 发布记录（ERD D3）与题目-知识点 M:N | 复合/代理 `id` | `exercise_id`、`class_id` / `item_id`、`knowledge_point_id` | `UNIQUE(exercise_id, class_id)`；`deadline`、`required`；`UNIQUE(item_id, kp_id)` + `weight` |
| `comparisons` / `diff_items` / `set_layouts` | 比对结果 / 差异项 / 图示布局（1:1） | `id` / `id` / `set_id`（PK 兼 FK） | `student_set_id`、`standard_set_id`→`annotation_sets` / `comparison_id`、`knowledge_point_id` / `set_id`→`annotation_sets` | `UNIQUE(student_set_id)`；`diff_items.diff_type` 枚举 7 类（build_doc.py L948-950）；机器统计与教师复评字段分开存（双轨，BR-79）；`set_layouts` 以 `coords_json`+`version` 存，`UNIQUE(set_id)` |

### 4.3 `relation_endpoints` 结构与约束（关键设计）

```sql
CREATE TABLE relation_endpoints (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  relation_id       BIGINT UNSIGNED NOT NULL,          -- 所属关系
  seq               SMALLINT        NOT NULL,          -- 1..n；S/A 固定 1=源 2=目标；J/M/I 为无序成员位次
  endpoint_kind     ENUM('proposition','relation') NOT NULL,
  proposition_id    BIGINT UNSIGNED NULL,
  target_relation_id BIGINT UNSIGNED NULL,
  endpoint_role     ENUM('source','target','member') NOT NULL,
  UNIQUE KEY uk_ep_seq  (relation_id, seq),
  UNIQUE KEY uk_ep_prop (relation_id, proposition_id),      -- 同一关系内命题不重复
  UNIQUE KEY uk_ep_rel  (relation_id, target_relation_id),  -- 同一关系内关系端点不重复
  KEY idx_ep_prop (proposition_id), KEY idx_ep_rel (target_relation_id), -- BR-82 影响域反查
  CONSTRAINT fk_ep_rel FOREIGN KEY (relation_id) REFERENCES relations(id) ON DELETE CASCADE,
  CONSTRAINT fk_ep_prop FOREIGN KEY (proposition_id) REFERENCES propositions(id),
  CONSTRAINT fk_ep_target FOREIGN KEY (target_relation_id) REFERENCES relations(id),
  CONSTRAINT chk_ep_one CHECK (
    (endpoint_kind='proposition' AND proposition_id IS NOT NULL AND target_relation_id IS NULL)
    OR (endpoint_kind='relation' AND target_relation_id IS NOT NULL AND proposition_id IS NULL)),
  CONSTRAINT chk_ep_noself CHECK (target_relation_id IS NULL OR target_relation_id <> relation_id)
);
```

| 维度 | 规则 | 落点 |
|---|---|---|
| S/A 双端点（有序） | 恰 2 行，`seq=1, role='source'`；`seq=2, role='target'`。**语义：source=支持/反对者（前提或子论证节点），target=被支持/被反对的结论或主张**；与现状 SVG 箭头 `eps[0]→eps[1]`（exports.js L184-210）及 BR-87“结论为最外层被支持端”一致 | 服务层 + `guideline_relation_types(min_arity=2,max_arity=2,ordered=1)`；**指南原文口径待核实** |
| J 多端点（无序） | ≥2 行，`role='member'`，`seq` 仅表存储位次；键与方向无关 | `guideline_relation_types(ordered=0, min_arity=2, max_arity=NULL)` |
| M 多端点（无序） | 默认同 J 的元数规则（BR-39 将 J/M/I 并列为“元数+无序端点集”）；但现状 SVG 与矩阵按 2 端点处理（exports.js L184、L307-335） | `guideline_relation_types` 数据驱动；M 元数 **待核实**（建议默认 2..2，若 BR-39 原文支持多端点改为 ≥2） |
| I（无序对） | 按 BR-39③ 以无序命题对为键（2 行，`role='member'`），不建立“片段对多重集”列，改为 `relations.expression` 保留证据文本 | `min_arity=2, max_arity=2, ordered=0` |
| 嵌套（关系作端点） | `endpoint_kind='relation'`、`target_relation_id` 指向**同一 set 内**的另一条关系；被指向关系不得再以祖先/自身为端点（无环，服务层 DFS）；嵌套深度软上限 5 层（UC-08 L70）；被嵌套关系须先于引用它的关系落库（`relations.id` 自增即序） | `chk_ep_noself` + `RelationSet` DAG 校验 |
| 端点域 | 端点命题必须属于 `RelationSet` 的基线命题集：`personal_rel`/`unique_rel` → 所属 `unique_prop` set；教学 set → 同 set 或题目范围内的标准/副本命题 | 服务层（跨表约束 DB 不可表达）；DB 可加 `propositions.set_id` 冗余列到端点做弱校验（待 R3 决定） |
| 成环/多根/无根 | BR-87：F3 提示允许继续，F4 裁定提交硬阻断 | `DiagramRenderer`/领域服务，不落表 |

**A 类反对关系方向**：`A(x, y)` 读作“x 反对 y”，x 为反对理由端（`source`），y 为被反对主张端（`target`）；方向由 `seq+endpoint_role` 双写；`canonical_key` 对 S/A 取**有序** `type|src|tgt`，对 J/M/I 取 `type|n|排序后的端点引用集`（命题端点记 `p{id}`、关系端点记 `r{id}` 防碰撞）。

### 4.4 与现有 12 张表的差异总表

| 现状（schema.sql） | 目标处置 | 差异原因 |
|---|---|---|
| `tasks` 一表两职：任务+文书（L48-73），`labels_json` 快照、`annotation_submitted`/`adjudicated` 布尔、`final_annotation_version_id` 单指针 | `tasks`（容器）+ `documents`（数据池）+ `task_documents`（文书实例） | D3 每文书独立分配/独立状态；D2 四阶段需分阶段两唯一集，放弃单指针 |
| `task_assignees` 无文书维度（L78-88） | `task_document_members(member_role='annotator')` | D3 |
| `task_adjudicators` `UNIQUE(task_id)` 每任务仅 1 人（L101） | `task_document_members(member_role='adjudicator')`，每文书 ≥1 人 | D3 每文书独立裁定；RID-F2-07 只要求“至少 1 名” |
| 标注/裁定兼任靠代码在分配时处理（tasks.js L303-322、L536-543） | `UNIQUE(task_document_id, user_id)` 单表结构强制 | BR-50 提升为不变量 |
| `labels` 全局 `uk_labels_code` 无版本（L110-123、L259-269） | `guideline_versions` + `guideline_element_types`（版本内唯一）+ `guideline_relation_types` | BR-02/BR-24 类型随指南版本锁定 |
| `annotation_versions`（task_id, annotator_id, version_no；draft/submitted/final/rejected L128-143） | `annotation_sets`（6 类 set_type、按文书/题目挂载、基于集、轮次/修订） | 四阶段两层两唯一集；教学统一 |
| `propositions` 只有当前字段（L148-165） | 增 type 外键、origin、mapping_status、source_prop_ids | BR-81 裁定人补充、BR-84 映射状态、ERD 表 7-5 L936-937 |
| `relations.endpoints JSON`，无端点表、无判重键（L175；finalVersion.js L22-36 只认 `p数字`） | `relation_endpoints` 表 + `canonical_key` + `status` | BR-37 嵌套、BR-39 判重、BR-82 影响域反查 |
| `adjudications` `UNIQUE(task_id, adjudicator_id)` + `decisions_json`（L188-203） | `adjudication_sessions`（按文书、分阶段、按轮次）+ `adjudication_entries`（含专家字段） | 四阶段两次裁定、BR-52 逐条理由、BR-58～60 专家条目 |
| `exports` 无快照外键，`guideline_version` 为自由字符串（L208-221） | `export_snapshots`（`UNIQUE(task_id)`）+ `exports.snapshot_id` | BR-62/65 只读快照与复用；指南版本 FK |
| `teaching_practices` 单表 + `standard_annotation_json` + `source_text`（L226-236） | `exercises` + `exercise_items` + `exercise_publications` + `knowledge_points` + `annotation_sets(standard/student)` + `comparisons` + `diff_items` + `set_layouts` | 附录 B.2 L142-162 与 ERD 全量教学实体；BR-69～80 |
| `users` 保留（`roles` JSON + `teaching_role`） | 不变；教学权限用 `teaching_role` + 发布关系/班级归属校验（D-12） | SRS 01 L157、2.7 |

---

## 5. 两条业务规则的归属分析（评分项 3 直接得分点）

### 5.1 BR-23：命题不得重叠（端点相接不算）+ 限裁判理由区间 + 只截取不改写

| 项 | 结论 |
|---|---|
| 负责对象 | **`PropositionSet`（聚合根）** 主责不重叠；`Document` 作为协作者负责区间与原文真实性；对外暴露为 `PropositionSet.checkCandidate(candidate, doc): ConflictResult` 与 `PropositionSet.addProposition(candidate, doc): Proposition`（内部先调 `doc.assertWithinReason` 与 `doc.sliceVerbatim`，再调纯函数 `isOverlapping(a,b)`） |
| 为什么放这里 | **信息专家**：不重叠是“本集合成员之间”的关系，只有 `PropositionSet` 持有本集合全部命题的 `[start,end)`；区间与原文是 `Document` 的数据，它才是区间/切片的专家（BR-15 原件只读、D-11 UTF-16 码元都在 Document）。**高内聚**：一条不变量只在一个聚合内维护（事务边界=集合），`isOverlapping = a.start < b.end && b.start < a.end`（端点相接 `a.end==b.start` 为 false）与“闭开区间”约定同处一函数 |
| 规则变化时改哪里 | 仅改 `PropositionSet.isOverlapping` / `Document.sliceVerbatim` / `Document.assertWithinReason` 三处实现；若改为闭区间、或改“端点相接算重叠”、或允许跨段，只改 `isOverlapping()` 与 `CharRange` 值对象；`GuidelineVersion` 的“标注范围”若下沉为版本数据，则新增配置读取点而不动判定代码 |
| 调用方保持不变 | UC-06 保存/合并（命题标注接口）、UC-07 定版（`assertValidForLock`）、UC-11 命题裁定提交（同一 `assertValidForLock` 硬校验）、UC-16 发布前校验、UC-17 提交校验、图示/导出只读调用：全部只依赖 `checkCandidate(candidate, doc): {ok, code:'OVERLAP'\|'OUT_OF_RANGE'\|'NOT_VERBATIM', conflicts: PropId[]}` 与 `addProposition` 签名 |
| F3 提示级 / F4 硬校验复用 | **同一实现两档呈现**：F3（UC-06 保存）把 `!ok` 作为 422 拒绝当前新增并高亮 `conflicts`（提示级，草稿可继续编辑其他命题；UC-07 定版阻断）；F4（UC-11 提交）对 `unique_prop` 工作副本调 `assertValidForLock(doc)`，任何一条 `!ok` 直接阻断整单提交并列出清单（落 `adjudication_entries` 不需记录，返回 422）；裁定人新建/合并命题走同一 `checkCandidate`（03_F4-F6 L19 3a） |
| 证据 | BR-21/22/23（02_F3-F4 L21）、BR-14/15（01_F1-F2 L86）、D-11（04_附录 L191）、RID-F3-01～03、RID-F4-05、RID-F3-15 的 F3/F4 分段；现状 `exports.js`/`finalVersion.js` 无任何重叠校验（finalVersion.js 全文仅 `normalizeText`）为缺口 |

### 5.2 BR-39：关系版本内判重（S/A 有序源+目标+类型；J/M/I 元数+无序端点集+类型；J/M 人工二选一；含嵌套与待重标/待裁）

| 项 | 结论 |
|---|---|
| 负责对象 | **`RelationSet`（聚合根）**：`tryAddRelation(draft, baseline): AddResult`、`canonicalKey(type, eps): string`、`mergeFrom(other): MergeReport`、`revalidateFor(revisedPropSet): RelabelReport`、`assertSubmittable(): void`；`RelationEndpoint`/`Relation` 只提供值语义（`arity()`、`direction()`） |
| 为什么放这里 | **信息专家**：BR-39 明确规定“唯一性只在单个标注版本内判定”（02_F3-F4 L65），只有 `RelationSet` 知道本版本全部关系、端点集合与嵌套父子关系；键函数需要同时知道关系类型元数（来自 `GuidelineRelationType`）与端点引用（`EndpointRef`）。**高内聚**：键生成、同键判定、J/M 并存检测、按类型归并、命题修订后的影响域重算全部围绕同一聚合数据，外部不需要知道键格式 |
| 规则变化时改哪里 | 只改 `RelationSet.canonicalKey()`（键组成：类型、方向、元数、排序后的端点引用）+ 纯函数 `detectJmConflict(type, endpointSet)` + `revalidateFor()` 的标记策略；例如把 S/A 改为无序、把 I 的“片段对多重集”纳入键、或调整归并策略，均在 `RelationSet` 内部；`relation_endpoints` 结构不变 |
| 调用方保持不变 | F3：UC-08 保存/新增关系（`tryAddRelation`）、UC-08 提交（`assertSubmittable`）、UC-09 渲染（只读 `RelationSet.relations()`）；F4：UC-12 会话打开加载多版本（`mergeFrom`）、裁定提交（`assertSubmittable`）、命题修订回调（`revalidateFor`）；教学：UC-17 学生关系标注复用 `tryAddRelation`（同生产口径 BR-74）；导出/比对只读取结果 |
| J/M 人工二选一 | `tryAddRelation` 对“同端点集已存在另一类型 M/J”返回 `{ok:false, reason:'J_M_CONFLICT', conflicts:[existingId]}`，不自动判定；标注人在 F3 改选/删除（UC-08 4a），裁定人在 F4 把二者之一记入 `adjudication_entries`，未决者 `relations.status='pending_adjudication'` 阻断提交（RID-F4-13） |
| 嵌套 | 端点可为关系节点：`tryAddRelation` 校验 `target_relation_id ∈ 同 set`、无环、深度 ≤5；键中关系端点记 `r{id}`（关系 ID 不可变，BR-39④） |
| 待重标 / 待裁（D2 后位于 F4） | 待重标：`revalidateFor(revisedPropSet)` 经 `idx_ep_prop` 只重查涉及被修订命题的关系，端点失效/元数不足 → `pending_relabel`（BR-82）；待裁：重算键后同键可归并则合并，J/M 并存或无法归并 → `pending_adjudication`（BR-39⑦）；二者在 `assertSubmittable` 中阻断（RID-F4-12） |
| F3 提示级 / F4 硬校验复用 | F3：`tryAddRelation` 拒绝新增并列出原关系（提示级，允许改选/删除，UC-08 4a）；F4：`mergeFrom` + `assertSubmittable` 作为提交硬阻断（RID-F4-13），同一 `canonicalKey` 与 `detectJmConflict` 代码不重写；现状 `finalVersion.js` L273-302 用 `type+eps.sort()` 作为隐式键（对 S/A 也排序、对嵌套关系只认 `relationId`、无 J/M 检测、无归并）即为需替换的基线 |
| 证据 | BR-37/39/83（02_F3-F4 L65）、BR-82（03_F4-F6 L42）、RID-F3-11/14、RID-F4-07/12/13、D-03（05_冲突 L22）；ERD D7（build_doc.py L989-990） |

---

## 6. 指南版本与 v1.2

| 主题 | 设计决策 | 依据 |
|---|---|---|
| 标识 | 业务标识 `guideline_versions.version_code` 形如 `v1.2`（`UNIQUE`、正则 `^v\d+\.\d+$` 服务层校验）；内部用代理键 `id` 做全部外键，导出/快照同时落 `guideline_version_id` 与 `version_code` 文本；**默认版本 `v1.2`**（种子数据：由现有 `labels` 10 行迁为 v1.2 的要素类型，关系类型 S/A/J/M/I 5 行写入 `guideline_relation_types`） | 用户已定口径（brief L47）；`exports.js` L346、L152、L701 现状已默认 `"v1.2"`；schema.sql L259-269 |
| v1.2 导入记录 | `source_file='annotation-guideline-v1.2.pdf'`（仓库 `docs/reference/`，brief L60）；`source_note` 记录“文件名 v1.2、内页标题 v1.1，经确认按 v1.2 采用”；版本冲突走 RID-F1-03 人工选定路径，选 v1.2；Q-01/TBD-01 在本设计关闭，旧文档 v1.1 统一改 v1.2 并注明 | RID-F1-03（02_F1-F3 L88）；00_规范 L103；04_附录 L213 TBD-01 |
| 绑定到任务 | `tasks.guideline_version_id NOT NULL`（一个任务恰绑 1 个已发布版本，任务提交时锁定）；`task_documents` 经 `task_id` 继承；练习 `exercises.guideline_version_id`；类型选择与校验一律 `GuidelineVersion.resolveElementType/resolveRelationType`（作用域=任务所绑版本，BR-07） | BR-04/07/08、RID-F2-02、RID-F1-07 |
| 锁定策略 | `status='published'` 后版本行与 `guideline_element_types`/`guideline_relation_types` 子行**禁 UPDATE/DELETE**（服务层 `assertMutable()` + 数据库触发器/最小权限账号兜底）；变更只能新增 `version_code`；被任务/练习引用即 `isLockedByReference()=true`，`disabled` 仅阻止新任务选用、不阻断已绑定对象（停用是否本期实现见 TBD-09） | BR-02、RID-F1-04/12、SRS 02 L80 |
| 与 `labels` 关系 | 旧 `labels` 表拆为 v1.2 的 `guideline_element_types` 种子；迁移期保留旧表只读、`GET /labels` 与 `GET /tasks/:id/labels` 从 `task→guideline_version→types` 读取；写接口（POST/DELETE /labels）下线（仅系统管理员经 UC-01 新版本导入） | schema.sql L110-123；labels.js（brief L64）；BR-01/04 |
| 与 `tasks.labels_json` 关系 | 不再写 `labels_json`（tasks.js L324-344、exports.js L259-305 的“优先快照、回退全局 labels”双路径取消），由 FKey + 版本内类型集唯一来源取代；迁移时按 `is_created=1` 的现有任务回填 `guideline_version_id=v1.2`，旧 `labels_json` 保留只读一个迭代后删除 | BR-24、RID-F3-04、UC-02 6b |
| IS / Non | 在 `guideline_element_types` 登记 `kind='non_proposition'`、`annotation_enabled=0`；UC-02 可查阅定义，UC-06/UC-07/UC-16/UC-17 类型选择器**不返回**；不参与不重叠与定版集合统计 | BR-26、RID-F1-09、D-09（05_冲突 L28）、00_规范 L108 |
| GM 子类 | 采纳 **GM-L / GM-I / GM-U / GM-M / GM-O（父 GM）与 SM-C（父 SM）**；`guideline_element_types` 种子按 schema.sql L264-269 与 UC-01 L17、BR-03、RID-F1-09 填写；**不采纳“GM-C”**：仅见于早期原型输入框占位符（`第一次作业/原型_最终页面_2.html` L3227）与聊天记录，属旧写法；设计文档统一按指南/需求口径，原型占位符列为待同步项 | 01_F1-F2 L17、L20；02_F1-F3 L94；schema.sql L259-269；**指南 PDF 原文逐字待核实** |

---

## 7. 最薄弱假设 3 条 与 向其他角色的质询

### 7.1 最薄弱假设

1. **“唯一命题集在命题裁定后冻结、关系标注阶段无人改命题”**：整套 D2 状态机与 BR-39 归属都建立在关系标注端点域=冻结的唯一命题集上（§2.2 D7、§2.1 T4）。若甲方或 R5 认为标注人在做关系时发现命题切错必须能改，则只能回到“个人定版命题为关系基线 + 裁定后映射重标”（旧 BR-39⑥⑦），需重写 §2、§3 近半条目与 `annotation_sets` 关系。
2. **S/A 方向语义与 M 的元数系推断**：把 `source` 定为支持/反对者、`target` 定为被支持/被反对端，依据是现状 SVG 箭头（exports.js L209）与 BR-87 措辞推断；M 的元数在 BR-39（“J/M/I 的键为元数+无序端点集”）与现状渲染（exports.js L184 只取两端点）、个人 ERD（“J、I 可多于两个”，build_doc.py L989）之间口径不一，未核对指南 PDF 原文。虽已用 `GuidelineRelationType(min_arity/max_arity/ordered)` 数据化降低影响，但 `canonical_key` 公式、图示箭头与 BR-87 角色推导会随之翻转/测试重写。
3. **生产与教学统一到 `annotation_sets` 一张容器表的共用粒度**：统一后命题/关系/端点/布局只一套结构与一套 BR-23/BR-39 实现（符合 SRS B.2 L156“生产与教学共用”），但让教学作答与生产裁定共享状态列与 `CHECK`；若 R1/R3 认为两子系统应按 D-12“身份、权限、数据严格隔离”拆成独立表/独立 schema，则需拆 `teaching_results` 并改 `propositions/relations` 的所有者外键。附带次弱假设：每文书允许多名裁定人（放宽 schema.sql L101 的唯一键），若实际坚持 1 人，`adjudication_sessions` 唯一键需加 `adjudicator_id`。

### 7.2 给其他角色的带编号质询

**向 R1（架构）**
- Q-R1-01：D2 是否需要把“关系标注中”升为任务第 9 态并引入文书级 9 态聚合投影（§2.1）？若 R1 的模块/状态图坚持沿用 8 态，请给出“唯一命题集已形成、关系尚未提交”区间的任务状态落点及对 RID-F2-11 的处理。
- Q-R1-02：`annotation_sets` 同时承载生产裁定与教学作答（共用 kernel `annotation` 仓储），与 D-12“生产/教学数据严格隔离”在模块边界上如何划线——是共享 `annotation` 模块 + 仓储按 `scope` 过滤，还是 teaching 只通过接口依赖 kernel？
- Q-R1-03：`tasks.js` 一表两职拆为 `tasks / documents / task_documents` 后，现有 URL（`/tasks/:id/annotations`、`/tasks/:id/adjudicate`、`/exports`）是否要求保持向后兼容？兼容层放路由层还是应用服务层？
- Q-R1-04：一次“命题裁定提交”（D6）需在单事务内写 `unique_prop` 集、`propositions`、映射状态、`adjudication_sessions/entries`、`task_documents`、审计日志，是否接受在应用服务内单 MySQL 事务内完成（无跨进程 saga）？

**向 R3（接口与数据设计）**
- Q-R3-01：`PropositionSet.checkCandidate()` / `RelationSet.tryAddRelation()` 的判别联合返回 `{ok:false, code, conflicts[]}` 映射到 HTTP 时，是否统一为 422 + `code/message/traceId`（SRS 02 L55），冲突清单放 `details`？请给出与 R3 接口签名一致的方法名/参数名/返回类型。
- Q-R3-02：`canonical_key` 是否加 `UNIQUE(set_id, canonical_key, relation_status)` 由 DB 兜底判重（J/M 并存时键含 type 不同故不冲突，可归并的“同键”被 DB 直接挡住）？还是只建普通索引由 `RelationSet` 服务层保证？两者对并发保存/裁定的失败返回码不同。
- Q-R3-03：四阶段每个提交点（个人定版、命题裁定、关系版本提交、关系裁定、导出）的幂等键是否统一为各表 `idempotency_key` 列（`annotation_sets`、`adjudication_sessions`、`export_snapshots`），还是单独 `idempotency_keys` 表（RID-G-04）？
- Q-R3-04：文书级状态迁移是单一 `POST /task-documents/:id/transitions {event, payload}` 还是按阶段专用端点（定版 / 命题裁定提交 / 关系提交 / 关系裁定提交）？`relation_endpoints` 端点域“命题必须属于基线集”的跨表约束由谁在哪个接口层校验（DB 无法表达）？

**向 R4（验证）**
- Q-R4-01：是否安排“命题裁定期间授权重开个人定版 → `DOC_PROP_ADJ_SUSPENDED` → 新版本定版 → 恢复原会话且草稿条目保留”（D4→D5 往返）的迁移与状态断言用例？判据用 `adjudication_sessions.status` 与 `doc_state` 双字段是否足够？
- Q-R4-02：BR-82 的影响域最小化（仅重校验涉及修订命题的关系，经 `relation_endpoints.proposition_id` 反查；未涉及关系保持 `active` 且 `canonical_key` 不变）与嵌套异常（自引用、跨 set 关系端点、成环超过 5 层）是否各有验证场景？
- Q-R4-03：单版本四阶段回归是否纳入（1 名标注人：个人定版→命题裁定单列→关系标注→关系裁定单列→导出）？以及“待重标/待裁/待回填未清零阻断整单提交”的造数脚本是否以 `relations.status` 与 `adjudication_entries.expert_status` 为判据？
- Q-R4-04：重复导出复用同一 `export_snapshots`（`UNIQUE(task_id)`）且 `exports` 只增的验证，是断言快照 `id/content_hash` 不变 + 记录数 +1，还是需要核对导出 JSON 的 `characterIndex` 与 `documents.source_text` 切片 100% 一致（RID-F5-04）？
