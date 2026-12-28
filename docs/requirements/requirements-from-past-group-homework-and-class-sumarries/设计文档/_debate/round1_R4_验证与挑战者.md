# Round 1 · R4 验证与挑战者独立草案

> 角色：R4（评分项 5“对象协作与验证”+ 需求一致性/追溯 + 对 R1–R3 挑刺）。本轮未读 R1–R3 草案，以下为独立基线；Round 2 拿本文件与 R1–R3 逐条对表。
> 路径简写：`REPO/` = `C:\Users\lenovo\Desktop\legal-argument-annotation-system\`；`HW/` = `C:\Users\lenovo\Desktop\资料\大二上\软工二\作业\`；`BRIEF` = `HW/设计文档/_debate/round0_brief.md`。所有行号均为 2026-12-20 实读结果；未核实处明确标“待核实”。
> 统一口径：D1–D4 与已确认决策按 `BRIEF:39-50`；核心流程 UC-12（`HW/用例/03_F4-F6_裁定输出与教学支持.md:27-47`）；指南默认 v1.2；10% 差异度“实现”。

---

## 0. 本轮结论速览（给 Round 2 的靶子）

1. 现有代码里**不存在**可演化为 UC-12 的裁定流程：`POST /tasks/:id/adjudicate` 仅 `authRequired`，不校验裁定人身份/独立性，不校验图示/类型/嵌套/判重，提交非幂等，每次提交都新插一条 `final` 版本行（`REPO/server/routes/adjudications.js:10`；`REPO/server/utils/finalVersion.js:132,347-352`）。
2. D2 四阶段与现有用例/SRS 是**正面冲突**而非“措辞微调”：UC-07/UC-08 后置仍写“全部关系提交后任务转待命题裁定”（`HW/用例/02_F3-F4_命题关系标注与版本对照.md:40,62`；`HW/需求/_src/02_功能需求_F1-F3.md:172,180`），8 个任务状态词表里没有“关系标注”阶段，UC-12 的前置状态“待关系裁定”在 D2 下**不可达**（`HW/用例/03_F4-F6_裁定输出与教学支持.md:38`；`HW/用例/00_编写规范与术语约定.md:67`）。这是全组 P0 级一致性问题，R1/R2/R3 任一未联动都会扣“前后一致”。
3. 本文件给出 UC-12 的对象级协作（1 节）、15 个场景的测试表与 3 个完整细节（2 节）、含 14 条 F4 RID 的追踪片段与 12 处断链（3 节）、按 5 项评分的打假清单（4 节）、交付前自检表（5 节）、最薄弱假设与逐人质询（6 节）。

---

## 1. 设计级协作步骤（UC-12 正常流程，对象级）

### 1.1 参与对象与职责边界（建议，Round 2 与 R1/R2 类图对表）

| 对象 | 建议包 | 职责（一句话） | 隐藏的决策 / 变化点 | 现状对照 |
|---|---|---|---|---|
| `AdjudicationController` | `adjudication.web` | HTTP 适配：取登录用户与服务器时钟，编排 path/body → Command，按 `code` 选 HTTP 状态与响应体 | 路由与响应体格式 | 现为 `routes/adjudications.js` 匿名函数（`adjudications.js:10`） |
| `AdjudicationService` | `adjudication.app` | 用例控制器（GRASP Controller）：唯一**事务边界**，编排权限、并排展示、校验、建集、冻结、审计 | 事务/幂等/锁顺序 | 现混在路由 + `finalVersion.js`（`finalVersion.js:122-399`） |
| `PermissionService` | `kernel.security` | `canAdjudicate` + 本文书裁定人 + **独立性**（非本文书标注人员） | 角色→权限位映射、独立性判定 | 现仅 `authRequired`；`canAdjudicate` 只是列表展示字段（`middleware/auth.js:13-31`；`admin.js:56`） |
| `ReviewService` | `adjudication.app`（复用 UC-10） | 只读并排加载各关系版本 + 图示；单版本=1 列；未提交列禁用并给原因 | 列数上限、禁用原因文案 | 现 `GET /:id/review` 只按任务布尔位放行（`annotations.js:331-344`） |
| `RelationValidator` | `adjudication.domain` | 纯规则：类型∈指南 S/A/J/M/I、动作驱动理由、嵌套/环/端点/元数、判重键、J/M 冲突 | **BR-39 判重键**、BR-55、BR-52 | 现 `parseRelationValue` 只认 `p数字`，不支持关系节点（`finalVersion.js:22-36`） |
| `DiagramConsistencyChecker` | `adjudication.domain` | 硬校验：命题图元数=命题数、关系图元一一对应、无孤立节点、BR-87 无根/多根/成环 | **BR-56 判定口径**、BR-87 角色推导 | 现无任何图示校验（`finalVersion.js` 全文无） |
| `FinalSetBuilder` | `adjudication.domain` | 把版本数据 + 逐条裁定装配成唯一关系集草稿，编号、落库 | 归并/合并/新建、关系编码规则 | 现 `buildFinalVersion` 单函数包办并集/标签/关系/写库（`finalVersion.js:122-399`） |
| `SnapshotService` | `kernel.snapshot`（与 `export` 共用） | 裁定通过即冻结只读快照；导出复用（BR-62/65） | 快照内容与哈希算法、复用键 | 现无快照，`annotations.js:265-328` 直接读 `final_annotation_version_id` |
| `AuditService` | `kernel.audit` | 9 类审计事件的追加写；成功同事务、拒绝独立事务 | 事件字段、失败是否阻断 | 现仅 3 处写审计（`admin.js:94,206`；`tasks.js:446`） |
| `AdjudicationDao`（数据层门面） | `adjudication.dao` | 文档行锁/乐观锁、关系版本/端点、唯一集、待处理标记、专家请求、幂等记录、快照、审计 | 表结构与唯一键 | 现 12 表无 `documents/guides/唯一集`（`database/schema.sql:48-253`） |
| `PropositionMappingPolicy` | `adjudication.domain` | BR-84 按字符区间映射个人命题→唯一命题，产出“待重映射/待重标”标记 | 映射算法 | 现无实现；UC-12 只消费其结果 |

> 说明：F3 的提示级（RID-F3-15，`HW/需求/_src/02_功能需求_F1-F3.md:179`）与 F4 硬阻断共用同一规则源时，应共用 `RelationValidator`/`DiagramConsistencyChecker` 的规则策略对象，只切换 `strict` 模式；具体归属由 R2 定，本文件暂按 UC-12 单模块 `adjudication` 可追踪。

### 1.2 期望接口清单（业务层=供接口，数据层=需接口；供 R3 接口签名对照）

类型记法：`UserId/DocumentId/RelationId/SnapshotId = 逻辑 ID（物理类型由 R3 定）`；`int = 版本号`。

| 类别 | 接口 | 方法签名（参数名 : 类型 → 返回类型） | 读/写数据（建议表名） |
|---|---|---|---|
| 业务（供） | `RelationAdjudicationService` | `openRelationWorkbench(operatorId: UserId, docId: DocumentId) : RelationWorkbenchVO` | 读 `task_documents`、`unique_proposition_sets/propositions`、`relation_versions/relations/relation_endpoints`、`pending_flags`、`diagram_snapshots` |
| 业务（供） | 同上 | `saveRelationDraft(operatorId, docId, expectedDocVersion: int, decisions: List<RelationDecisionDTO>) : DraftSaveVO` | 写 `relation_adjudication_drafts` |
| 业务（供） | 同上 | `submitRelationAdjudication(operatorId, docId, cmd: SubmitRelationCommand) : RelationAdjudicationResultVO` | 见 1.3 步骤 14–31 |
| 业务（供） | 同上 | `saveWorkbenchDiagram(operatorId, docId, draftRelSetId: RelationSetDraftId, diagram: RenderDiagramDTO) : DiagramSaveVO` | 写 `diagram_snapshots(scope=WORKBENCH)` |
| 业务（供） | 同上 | `submitExpertRequest(operatorId, docId, req: ExpertRequestDTO) : ExpertRequestVO`（UC-13） | 写 `expert_requests`、`pending_flags(WAIT_EXPERT)`、`audit_logs` |
| 业务（供） | 同上 | `backfillExpertConclusion(operatorId, docId, expertReqId: ExpertRequestId, dto: ExpertBackfillDTO) : ExpertBackfillVO`（UC-13） | 改 `expert_requests`、清 `pending_flags`、触发重校验 |
| 规则（需） | `PermissionService` | `authorize(operatorId: UserId, docId: DocumentId, action: AdjudicationAction) : AuthDecision` | 读 `users`、`document_assignments`、`task_documents` |
| 规则（需） | `ReviewService` | `loadRelationVersionColumns(docId: DocumentId, operatorId: UserId) : RelationReviewVO` | 只读；返回 `columns[{versionId, annotatorName, status, disabled, disabledReason, relations, diagram}]` |
| 规则（需） | `RelationValidator` | `validateType(type, guidelineVersionId) : RuleResult`；`validateDecisions(decisions, versions) : RuleResult`；`validateNestingAndLogic(draft, propSet: UniquePropositionSet) : RuleResult`；`computeKey(r: RelationDraft) : RelationKey`；`detectDuplicates(draft) : RuleResult`；`detectJmConflicts(draft) : RuleResult` | 读 `guideline_relation_types`（指南绑定版本） |
| 规则（需） | `DiagramConsistencyChecker` | `check(propSet, draft: UniqueRelationSetDraft, rendered: RenderedDiagram) : ConsistencyReport`；`deriveRoles(draft) : RoleReport` | 读 `diagram_snapshots`；`ConsistencyReport{ok, expectedPropNodes, actualPropNodes, expectedRelNodes, actualRelNodes, isolatedNodes[], roleViolations[]}` |
| 规则（需） | `FinalSetBuilder` | `assembleUniqueRelations(propSet, versions: List<RelationVersionData>, decisions, jmChoices) : UniqueRelationSetDraft`；`assignCodes(draft) : UniqueRelationSetDraft`；`persist(tx: TxContext, docId, draft, adjudicatorId) : UniqueRelationSetPO` | 写 `unique_relation_sets`、`relations`、`relation_endpoints`、`relation_adjudication_decisions` |
| 规则（需） | `SnapshotService` | `freezeDocumentSnapshot(tx: TxContext, source: SnapshotSource) : FinalSnapshotPO`；`findActiveByDocument(docId) : Optional<FinalSnapshotPO>` | 写 `final_snapshots`；回填 `task_documents.snapshot_id` |
| 规则（需） | `AuditService` | `appendInTx(tx: TxContext, evt: AuditEvent) : void`；`appendDetached(evt: AuditEvent) : void` | 写 `audit_logs` |
| 数据（需） | `AdjudicationDao` | `findActiveDocument(docId) : TaskDocumentPO`；`findForUpdate(docId) : TaskDocumentPO`；`updateStatusAndVersion(docId, expectedVersion: int, newStatus: string, newVersion: int) : int`；`findActiveUniquePropositionSet(docId) : Optional<UniquePropositionSetPO>`；`findUniquePropositions(setId) : List<PropositionPO>`；`findSubmittedVersions(docId) : List<RelationVersionPO>`；`findRelations(versionId) : List<RelationPO>`；`findEndpoints(relationId) : List<RelationEndpointPO>`；`countBlockingFlags(docId, types: Set<PendingType>) : int`；`listBlockingFlags(docId, types) : List<PendingBlockerPO>`；`findIdempotency(docId, scope, key) : Optional<IdempotencyRecordPO>`；`insertIdempotencyRecord(tx, record) : void`；`findGuidelineRelationTypes(guidelineVersionId) : Set<string>`；`findWorkbenchDiagram(docId, adjudicatorId) : Optional<RenderedDiagramPO>`；`insertSnapshot(tx, po) : SnapshotId`；`appendAudit(tx, po) : void` | 对应上述各表；`insertUniqueRelationSet/insertRelations/insertEndpoints/insertDecisions` 由 `FinalSetBuilder.persist` 内部调用 |

**建议目标表名（R4 为可断言而拟；R3 定稿不同则以 R3 为准并在 Round 2 替换）**：`task_documents`、`document_assignments`、`unique_proposition_sets`、`unique_propositions`、`relation_versions`、`relations`、`relation_endpoints`、`unique_relation_sets`、`relation_adjudication_decisions`、`relation_adjudication_drafts`、`pending_flags`、`expert_requests`、`diagram_snapshots`、`final_snapshots`、`idempotency_records`（唯一键 `(doc_id, scope, idem_key)`）、沿用改造的 `audit_logs`。现状对应：`tasks`→拆为 `tasks` + `documents` + `task_documents`；`task_assignees/task_adjudicators`→`document_assignments`；`annotation_versions/propositions`→命题侧；`relations` 改为带 `owner_type(VERSION|UNIQUE_SET)` 的 `relations` + 独立的 `relation_endpoints`（对齐 SRS 附录 B“关系端点”实体，`HW/需求/_src/04_非功能与附录ABC.md:158-159`）。

### 1.3 正常流程编号步骤（与 1.4 顺序图互为细化；以方法名为准）

**A. 打开工作台（只读，无写事务）**

1. 裁定人员 u21 打开文书 501 的关系裁定工作台；前端 `GET /documents/501/relation-adjudication/workbench`。
2. `AdjudicationController` 取 `operatorId`（来自会话，不取 body），调用 `AdjudicationService.openRelationWorkbench(u21, 501)`。
3. `AdjudicationService` → `PermissionService.authorize(u21, 501, OPEN_RELATION_ADJUDICATION)`；不通过 → 403 `PERM_*`，`AuditService.appendDetached(result=DENIED)`，结束。
4. `AdjudicationService` → `AdjudicationDao.findActiveDocument(501)`：须 `status=待关系裁定`；否则 409 `INVALID_DOC_STATUS`。
5. `AdjudicationService` → `AdjudicationDao.findActiveUniquePropositionSet(501)`：须存在且 `status=已形成`；否则 409 `UNIQUE_PROP_SET_NOT_FORMED`（UC-12 1a，`HW/用例/03_F4-F6_裁定输出与教学支持.md:41`）。
6. `AdjudicationService` → `AdjudicationDao.countBlockingFlags(501, {WAIT_RELABEL, WAIT_REMAP, WAIT_TIE, WAIT_EXPERT})`：进入时**只展示**阻断清单（不拒绝进入；拒绝发生在提交，依 6c 与 RID-F4-12）。
7. `AdjudicationService` → `ReviewService.loadRelationVersionColumns(501, u21)` → `RelationReviewVO`：返回全部已提交关系版本列（单版本=1 列，`singleVersionFlag=true`）、每列关系与图示、未提交列 `disabled=true + disabledReason`；全程只读（BR-47）。
8. `AdjudicationService` 组装 `RelationWorkbenchVO{docId, docVersion, status, propSet(只读), columns, blockers, guidelineVersion:"v1.2"}` 返回；Controller 返回 `200 {code:0,data:...}`。

**B. 逐条裁定与图示复核（草稿，独立小事务或按需保存）**

9. 裁定人员逐条比对关系有无/类型/方向/嵌套层级，选 `ADOPT(versionId)` / `REJECT` / `NEW(type,endpoints,expression)` / `MERGE(...)`；多版本一致条目系统按 BR-52 记 `PASS(多版本一致，直接通过)`，不允许手工改选。
10. 前端 `POST /documents/501/relation-adjudication/draft` → `saveRelationDraft(u21, 501, expectedDocVersion=7, decisions)`：只写 `relation_adjudication_drafts`，不推进状态；两份裁决草稿都留在服务端（替代现状 localStorage，`REPO/frontend/index.html:5562,7096`）。
11. 裁定人员审查关系图示、拖拽布局后由工作台保存：`saveWorkbenchDiagram(u21, 501, draftRelSetId, diagram)` 写 `diagram_snapshots(scope=WORKBENCH)`；页面展示图元计数与孤立节点提示；无法判断的条目转 UC-13（步骤 12'，见 1.5）。

**C. 提交裁定（唯一事务单元，步骤 14–31）**

12. 前端 `POST /documents/501/relation-adjudication/submit`，body：`{idempotencyKey, expectedDocVersion:7, expectedVersionSetFingerprint, decisions[], emptyDeclaration?}`；Controller → `submitRelationAdjudication(u21, 501, cmd)`。
13. 服务开启事务（`BEGIN`，单连接；对应现状 `adjudications.js:97-140` 写法）。
14. `AdjudicationDao.findForUpdate(501)` 锁文档行：校验 `status=待关系裁定`、`row_version=cmd.expectedDocVersion`、`expectedVersionSetFingerprint` 与当前已提交关系版本集合一致；任一不符 → 409 `VERSION_SET_CHANGED` / `CONCURRENT_MODIFICATION`，草稿保留。
15. 再次 `authorize(u21, 501, SUBMIT_RELATION_ADJUDICATION)`（防会话期间角色/人员被改）：不通过 → 403 `PERM_*`。
16. 查幂等：`findIdempotency(501, 'RELATION_ADJUDICATION', key)`；命中且 `requestHash` 相同 → 返回原结果 `replayed=true`，不写入；命中但 hash 不同 → 409 `IDEMPOTENCY_KEY_REUSED`。
17. 前置与阻断：`countBlockingFlags(501, 4 类)` 必须为 0，否则 422 `PENDING_FLAGS_NOT_CLEARED` + `blockers[]`（含类型、关联关系/条目编码）。
18. 读已提交关系版本及其关系、端点：`findSubmittedVersions(501)`、`findRelations`、`findEndpoints`；读指南允许类型 `findGuidelineRelationTypes(guidelineVersionId)`。
19. 校验：`RelationValidator.validateDecisions(decisions, versions)`（动作驱动：ADOPT/NEW/MERGE 每条理由去空白后 ≥10 字；PASS 仅一致条目）→ `RuleResult`。
20. `FinalSetBuilder.assembleUniqueRelations(propSet, versions, decisions, jmChoices)` → `UniqueRelationSetDraft`（空关系集且未 `emptyDeclaration.declared=true` + ≥10 字理由 → 422 `EMPTY_RELATION_UNDECLARED`，UC-12 6b）。
21. `RelationValidator.validateNestingAndLogic(draft, propSet)`（类型、端点存在、元数：S/A=2、J/M/I≥2、无自引用、嵌套括号/环/深度软上限 5）；`computeKey` + `detectDuplicates`（S/A：类型|有序源|目标；J/M/I：类型|元数|无序端点集）；`detectJmConflicts`（同端点集 J 与 M 并存且无人工二选一 → 409 `JM_CONFLICT_PENDING_CHOICE`，否则按 `jmChoice` 只留其一）。
22. 取工作台图示 `findWorkbenchDiagram(501, u21)`（无则按同一渲染规范即时生成并落库）→ `DiagramConsistencyChecker.check(propSet, draft, rendered)`：命题图元数==命题数、每条关系恰一关系图元、无孤立节点（空关系声明时按 6b 豁免，见 Q-R2-03）、`deriveRoles` 无根/多根/成环（BR-87）。失败 → 回滚 + 422 `DIAGRAM_*`。
23. `FinalSetBuilder.assignCodes(draft)` → 关系编码 `r1..rn`；`persist(tx, 501, draft, u21)` 写 `unique_relation_sets`、`relations(owner=UNIQUE_SET)`、`relation_endpoints`、`relation_adjudication_decisions`（逐条裁定人/时间/被采纳版本/理由）。
24. `SnapshotService.freezeDocumentSnapshot(tx, {docId:501, propSetId, relSetId, guidelineVersionId, adjudicatorId:u21})` → `snapshotId`；写 `final_snapshots`、`diagram_snapshots(scope=FINAL)`。
25. `updateStatusAndVersion(501, expected=7, newStatus='已裁定', newVersion=8)`（`rowsAffected` 必须=1，否则 409 `CONCURRENT_MODIFICATION`）；自此该文书只读（后续写接口校验状态拒绝，BR-62/66）。
26. `insertIdempotencyRecord(key, requestHash, {setId, snapshotId})`；`AuditService.appendInTx({action:'relation.adjudication.submitted', entityType:'task_document', entityId:501, payload:{setId,snapshotId,decisionCount,relationCount}, result:'SUCCESS'})`。
27. 提交事务（`COMMIT`）。
28. 返回 `RelationAdjudicationResultVO{ok:true, uniqueRelationSetId, snapshotId, relationCount, docStatus:'已裁定', docVersion:8, replayed:false, adjudicatedAt}`；Controller 返回 200。
29. 若任务含多份文书：`AdjudicationService` 在事务提交后由任务聚合器重算任务状态（全部文书已裁定→任务“已裁定”）；见 Q-R1-02。
30. 工作台转为只读态（`GET` 同路径返回 200 但 `editable=false`；`saveDraft/submit/diagram` 一律 409 `DOC_LOCKED`）。
31. 失败路径统一：事务内任一步失败 → `ROLLBACK`；被拒绝/阻断类事件以独立事务 `appendDetached(action, result=DENIED/REJECTED)` 落审计；失败请求**不写** `idempotency_records`，允许修正后同键重试（与 S11 对齐）。

### 1.4 顺序图（Mermaid，正常流程 + 关键失败分支）

```mermaid
sequenceDiagram
    autonumber
    actor U as 裁定人员
    participant C as AdjudicationController
    participant S as AdjudicationService
    participant P as PermissionService
    participant R as ReviewService
    participant V as RelationValidator
    participant D as DiagramConsistencyChecker
    participant B as FinalSetBuilder
    participant N as SnapshotService
    participant A as AuditService
    participant DAO as AdjudicationDao

    U->>C: GET /documents/docId/relation-adjudication/workbench
    C->>S: openRelationWorkbench(operatorId, docId)
    S->>P: authorize(operatorId, docId, OPEN_RELATION_ADJUDICATION)
    P-->>S: AuthDecision
    alt AuthDecision.allowed == false
        S->>A: appendDetached(permission.denied, result=DENIED)
        S-->>C: Forbidden(code=PERM_*)
        C-->>U: 403 code=PERM_*
    else allowed
        S->>DAO: findActiveDocument(docId)
        DAO-->>S: doc(status=待关系裁定, rowVersion=7)
        S->>DAO: findActiveUniquePropositionSet(docId)
        DAO-->>S: propSet(status=已形成, setVersion=3)
        alt propSet 未形成
            S-->>C: Conflict(code=UNIQUE_PROP_SET_NOT_FORMED)
            C-->>U: 409 code=UNIQUE_PROP_SET_NOT_FORMED
        else propSet 已形成
            S->>DAO: countBlockingFlags(docId, BLOCKING_TYPES)
            DAO-->>S: blockers
            S->>R: loadRelationVersionColumns(docId, operatorId)
            R->>DAO: findSubmittedVersions(docId)
            DAO-->>R: versionPOs + relations + endpoints
            R-->>S: RelationReviewVO(columns, singleVersionFlag)
            S-->>C: RelationWorkbenchVO(propSet, columns, blockers, docVersion=7)
            C-->>U: 200 code=0 data=RelationWorkbenchVO
        end
    end

    U->>C: POST /documents/docId/relation-adjudication/submit
    C->>S: submitRelationAdjudication(operatorId, docId, cmd)
    rect rgb(245, 241, 250)
        Note over S,DAO: 事务边界：同一连接 BEGIN ... COMMIT / ROLLBACK
        S->>DAO: findForUpdate(docId)
        DAO-->>S: doc(status=待关系裁定, rowVersion=7)
        S->>P: authorize(operatorId, docId, SUBMIT_RELATION_ADJUDICATION)
        P-->>S: AuthDecision(allowed)
        S->>DAO: findIdempotency(docId, scope, idempotencyKey)
        DAO-->>S: idempotencyRecord
        alt 命中且 requestHash 相同
            S-->>C: RelationAdjudicationResultVO(replayed=true, 原 setId/snapshotId)
            C-->>U: 200 code=0 replayed=true
        else 命中但 requestHash 不同
            S-->>C: Conflict(code=IDEMPOTENCY_KEY_REUSED)
            C-->>U: 409 code=IDEMPOTENCY_KEY_REUSED
        else 未命中
            S->>DAO: countBlockingFlags(docId, BLOCKING_TYPES)
            DAO-->>S: blockerCount
            alt blockerCount > 0
                S->>A: appendDetached(relation.adjudication.blocked, result=REJECTED)
                S-->>C: Unprocessable(code=PENDING_FLAGS_NOT_CLEARED, blockers)
                C-->>U: 422 code=PENDING_FLAGS_NOT_CLEARED
            else blockerCount == 0
                S->>DAO: findSubmittedVersions(docId)
                DAO-->>S: versions + relations + endpoints
                S->>V: validateDecisions(decisions, versions)
                V-->>S: RuleResult
                S->>B: assembleUniqueRelations(propSet, versions, decisions, jmChoices)
                B-->>S: UniqueRelationSetDraft
                S->>V: validateNestingAndLogic(draft, propSet)
                V-->>S: RuleResult
                S->>V: detectDuplicates(draft) / detectJmConflicts(draft)
                V-->>S: RuleResult
                S->>DAO: findWorkbenchDiagram(docId, operatorId)
                DAO-->>S: RenderedDiagram
                S->>D: check(propSet, draft, rendered)
                D-->>S: ConsistencyReport
                alt ConsistencyReport.ok == false
                    S->>DAO: rollback
                    S->>A: appendDetached(relation.adjudication.blocked, result=REJECTED)
                    S-->>C: Unprocessable(code=DIAGRAM_*, violations)
                    C-->>U: 422 code=DIAGRAM_*
                else ok
                    S->>B: assignCodes(draft)
                    B-->>S: draftWithCodes
                    S->>B: persist(tx, docId, draftWithCodes, operatorId)
                    B->>DAO: insertUniqueRelationSet / insertRelations / insertEndpoints / insertDecisions
                    DAO-->>B: setId
                    B-->>S: UniqueRelationSetPO(setId)
                    S->>N: freezeDocumentSnapshot(tx, source)
                    N->>DAO: insertSnapshot + insertFinalDiagramSnapshot
                    N-->>S: snapshotId
                    S->>DAO: updateStatusAndVersion(docId, expected=7, status=已裁定, new=8)
                    DAO-->>S: rowsAffected=1
                    S->>DAO: insertIdempotencyRecord(key, requestHash, resultRef)
                    S->>A: appendInTx(relation.adjudication.submitted, SUCCESS)
                    Note over S,DAO: COMMIT
                    S-->>C: RelationAdjudicationResultVO(ok, setId, snapshotId, docStatus=已裁定)
                    C-->>U: 200 code=0 data=ResultVO
                end
            end
        end
    end
    U->>C: POST /documents/docId/relation-adjudication/submit （同 key 重放）
    C->>S: submitRelationAdjudication(operatorId, docId, cmd)
    S->>DAO: findForUpdate / findIdempotency
    DAO-->>S: record(requestHash 相同)
    S-->>C: RelationAdjudicationResultVO(replayed=true)
    C-->>U: 200 code=0 replayed=true 原 setId/snapshotId
```

> 读图约定：同步调用实线实心箭头，返回虚线开箭头，`alt/else` 方括号内为守卫条件，`rect` 为事务边界；Controller 不直接触达 DAO，DAO 不出现在参与者与裁定人的直接消息上。若 R3 把快照改为 `freezeSnapshot()` 并放在 `export` 模块，则第 24 步方法名与包名按 R3 改，但“事务内冻结 + 导出复用”的关系保留。

### 1.5 失败分支映射（返回码 / 返回体关键字段 / 数据库效果）

| 触发条件 | 所在步骤 | HTTP + 业务 code | 返回体关键字段 `data` | 数据库状态（提交后断言） | 规则 |
|---|---|---|---|---|---|
| 无 canAdjudicate / 非本文书裁定人 | 3、15 | 403 `PERM_NO_ROLE` / `PERM_NOT_ASSIGNED` | `{reason}` | 业务表 0 写入；`audit_logs` +1（`result=DENIED`） | BR-50；RID-F4-01 |
| 裁定人是本文书标注人员 | 3、15 | 403 `PERM_INDEPENDENCE_VIOLATION` | `{docId, conflictRole:"annotator"}` | 同上 | BR-50；RID-G-01 |
| 唯一命题集未形成/不存在 | 5、17 | 409 `UNIQUE_PROP_SET_NOT_FORMED` | `{docId, requiredPrevUseCase:"UC-11"}` | 0 写入 | BR-57；RID-F4-07 |
| 文档状态非“待关系裁定” | 4、14 | 409 `INVALID_DOC_STATUS` | `{actualStatus, expectedStatus}` | 0 写入 | BR-12；RID-F2-11 |
| 并发修改 / 裁定期间出现新版本 | 14、25 | 409 `CONCURRENT_MODIFICATION` / `VERSION_SET_CHANGED` | `{expectedDocVersion, actualDocVersion, actualVersionNo}` | 回滚；`relation_adjudication_drafts` 保留 | RID-F4-09（迁移到 UC-12） |
| 同 key 重放且 hash 相同 | 16 | 200 `RELATION_SET_FORMED`（`replayed=true`） | 原 `{uniqueRelationSetId, snapshotId, docStatus}` | 无任何新增/修改行 | RID-G-04 |
| 同 key 但 payload 不同 | 16 | 409 `IDEMPOTENCY_KEY_REUSED` | `{idempotencyKey}` | 0 写入 | RID-G-04 |
| 待重标/待重映射/待裁/待回填未清零 | 17 | 422 `PENDING_FLAGS_NOT_CLEARED` | `{blockers:[{type, refType, refId, refCode}]}` | 回滚；`audit_logs` +1 `blocked` | BR-59/82/84；RID-F4-12 |
| 关系集为空且未声明“无关系” | 20 | 422 `EMPTY_RELATION_UNDECLARED` | `{required:"emptyDeclaration.declared=true 且理由≥10字"}` | 回滚 | UC-12 6b |
| 动作驱动理由缺失/<10 字 | 19 | 422 `REASON_REQUIRED` | `{targetKey, minLength:10}` | 回滚 | BR-52；RID-F4-04 |
| 关系类型不在指南 S/A/J/M/I | 21 | 422 `INVALID_RELATION_TYPE` | `{relationCode, type, allowedTypes}` | 回滚 | BR-54/55；RID-F4-07 |
| 嵌套括号/逻辑不一致/成环/超深 | 21 | 422 `INVALID_NESTING` / `CYCLE_DETECTED` | `{relationCode, path:[...]}` | 回滚 | BR-55；UC-12 4a |
| 端点不存在/失效、元数不足 | 21 | 422 `INVALID_ENDPOINT` / `ARITY_MISMATCH` | `{relationCode, endpointRef}` | 回滚 | BR-82 |
| 同判重键重复 | 21 | 409 `DUPLICATE_RELATION_KEY` | `{key, relationCodes:[...]}` | 回滚 | BR-39；RID-F4-13 |
| J/M 同端点集并存且未人工二选一 | 21 | 409 `JM_CONFLICT_PENDING_CHOICE` | `{endpointSet, candidates:["J","M"]}` | 回滚并记 `WAIT_TIE` 标记 | BR-39⑤/83；RID-F4-13 |
| 命题图元数≠命题数 / 孤立节点 | 22 | 422 `DIAGRAM_NODE_MISMATCH` / `DIAGRAM_ISOLATED_NODE` | `{expected, actual, nodes:[ref]}` | 回滚；`audit_logs` +1 `blocked` | BR-56；UC-12 5a |
| 无根/多根/成环（角色推导） | 22 | 422 `DIAGRAM_ROLE_INVALID` | `{kind:"NO_ROOT"/"MULTI_ROOT"/"CYCLE", path}` | 回滚 | BR-87；RID-F4-07 |
| 已裁定后再次写 | 30 | 409 `DOC_LOCKED` | `{docStatus:"已裁定", readOnly:true}` | 0 写入 | BR-62/66；RID-F4-08 |

---

## 2. 验证场景表（正常 + 异常/边界）

### 2.1 统一测试夹具（每个场景开始前重置为该状态）

- 指南：v1.2（已发布、已锁定），关系类型 S/A/J/M/I 全可用；文书 doc#501 属 task#88，裁判理由区间 `[120, 4820)`（UTF-16 码元、`[start,end)`）。
- 唯一命题集 `ups#3`（set_version=3，`已形成`）：p1..p5，均不重叠、类型合法，字符区间互不交叠。
- 人员：标注人员 u11、u12；裁定人员 u21（roles 含 `adjudicator`，**非** u11/u12，是 doc#501 的唯一裁定人）。
- 已提交关系版本：`rv#31`（u11，基于 ups#3）：`r1=S(p1,p2)`、`r2=A(p3,r1)`、`r3=J(p2,p4,p5)`；`rv#32`（u12，基于 ups#3）：`r1=S(p1,p2)`、`r2=A(p3,r1)`（无 r3）。
- 工作台图示：5 个命题图元 + 3 个关系图元（S/A/J 各一），无孤立节点，单根无环。文档 `status=待关系裁定`、`row_version=7`；`pending_flags` 无 OPEN 记录；`expert_requests` 无待回填；`unique_relation_sets` 0 行。

### 2.2 场景总表（15 条）

| # | 场景名（优先级） | 初始数据差异（相对 2.1） | 请求与操作 | 预期返回（HTTP / 业务 code / 关键字段） | 数据库断言（建议表.字段） | 规则 → TC |
|---|---|---|---|---|---|---|
| S01 | 正常：双版本逐条裁定提交（P0） | 无；u21 对 r3 选 `ADOPT(rv#31)` 并填 ≥10 字理由，r1/r2 系统记 `PASS` | `POST .../submit`，合法 `idempotencyKey=K1`、`expectedDocVersion=7`、完整 decisions | 200 / `RELATION_SET_FORMED`；`data{ok:true, uniqueRelationSetId, snapshotId, relationCount:3, docStatus:"已裁定", docVersion:8, replayed:false}` | 见 2.3 完整细节 | BR-44/51/52/56 → **TC-UC12-03**（同时覆盖 TC-UC12-02 主干） |
| S02 | 单版本也走裁定（P0） | 仅 `rv#31` 已提交（删 rv#32）；`count(submittedVersions)=1` | 同 S01 提交（decisions 对 r3 采纳需理由，其余 PASS） | 200 / `RELATION_SET_FORMED`；`replayed:false`，`relationCount:3` | `unique_relation_sets`=1（status=已形成）；`task_documents.status`=已裁定；`unique_proposition_sets` 仍 1 行未被改写 | BR-45/49；RID-F4-02/11 → **TC-UC12-02** |
| S03 | 唯一命题集未形成进入被拒（P0） | `ups#3.status=未形成`（或删除）；doc 仍 `待关系裁定` | `GET .../workbench`；随后再 `POST .../submit` | 两次均 409 / `UNIQUE_PROP_SET_NOT_FORMED`；`data{requiredPrevUseCase:"UC-11"}` | 0 新写入；`audit_logs` 视是否记 DENIED（待 R3 定）；doc 仍待关系裁定 | BR-57；RID-F4-07 → **TC-UC12-01** |
| S04 | 图元数不一致阻断（P0） | 工作台图示缺 1 个命题图元（4≠5）或含 4 个关系图元（多 1）；其余合法 | `POST .../submit` | 422 / `DIAGRAM_NODE_MISMATCH`；`data{expectedPropNodes:5, actualPropNodes:4}` | 事务回滚：`unique_relation_sets`=0、`relations(owner=UNIQUE_SET)`=0、`final_snapshots`=0；`task_documents.row_version` 仍 7；`audit_logs` 新增 1 行 `result=REJECTED` | BR-56；RID-F4-07 → **TC-UC12-04** |
| S05 | 孤立节点阻断（P0） | 关系集非空，但 p5 未被任何关系引用（或存在仅 1 个端点的关系图元） | `POST .../submit` | 422 / `DIAGRAM_ISOLATED_NODE`；`data.isolatedNodes=["p5"]` | 同 S04 回滚断言；无 `idempotency_records` | BR-56；UC-12 5a → **TC-UC12-05** |
| S06 | 待重标/待回填未清零阻断（P0） | `pending_flags` 有 OPEN：`WAIT_RELABEL`（关联 rv#31.r3，`based_on_prop_set_id=2≠3`）、`WAIT_EXPERT`（ex#71 待回填） | 同合法提交 | 422 / `PENDING_FLAGS_NOT_CLEARED`；`data.blockers` 2 项（type/refId/refCode） | 见 2.4 完整细节 | BR-59/82/84；RID-F4-12 → **TC-UC12-06** |
| S07 | 职责分离：裁定人同时是本文书标注人员（P0） | 给 u11 同时加 `adjudicator` 角色并（模拟历史脏数据）仍留在 `document_assignments(annotator)`；以 u11 登录提交 | `GET .../workbench`、`POST .../submit` | 403 / `PERM_INDEPENDENCE_VIOLATION`；`data{docId:501, conflictRole:"annotator"}` | 0 业务写入；`audit_logs` +1 `result=DENIED`；doc 不变 | BR-50；RID-F4-01/G-01 → **TC-UC12-07** |
| S08 | 嵌套关系与关系节点作端点（P0） | 提交含 `r4=S(r3,p1)`（r3 为 `J(p2,p4,p5)` 关系节点）合法版本（4 条关系、p1..p5 全连通）；另备反例：`r4=S(r9,p1)` 引用不存在节点 / 嵌套括号不配对 | 合法提交；再以反例提交 | 合法：200 / `RELATION_SET_FORMED`，`relationCount:4`；反例：422 / `INVALID_ENDPOINT` 或 `INVALID_NESTING`，`data{relationCode:"r4"}`，回滚 | 合法：`relations` 4 行、`relation_endpoints` 含 `endpoint_type=RELATION, child_relation_id=r3.id`；反例：0 写入 | BR-37/54/55；RID-F4-07 → **TC-UC12-08**（与 TC-UC08-02 同源） |
| S09 | J/M 并存人工二选一（P1） | rv#32 对同一端点集 `{p2, p4, p5}` 给出 `M(p2,p4,p5)`，rv#31 给 `J(p2,p4,p5)` | ①未带 `jmChoices` 提交；②带 `jmChoices:[{endpointSet:[p2,p4,p5], chosen:"M"}]` 并填理由提交 | ①409 / `JM_CONFLICT_PENDING_CHOICE`，`data{candidates:["J","M"]}`，并登记 `WAIT_TIE`；②200 / `RELATION_SET_FORMED`，`data.relationCount` 仅 M 入选 | ①：0 唯一关系写入，`pending_flags` 新增 OPEN `WAIT_TIE`；②：`relations` 中该端点集只有 1 行 `type='M'`，无 J | BR-39⑤/83；RID-F4-13 → **TC-UC12-09** |
| S10 | 专家裁决挂起/回填（P1） | 任务专家开关=开，`expert_requests` 有 `ex#71(WAIT_BACKFILL)` 指向 r2；另测开关=关、超时 | ①开关关时提交专家请求；②开关开提交请求；③待回填时 UC-12 提交；④回填结论 `r2'=A(p3,r1)` 后再提交；⑤`due_at` 过期未回填 | ①403/409（待 R3 定，建议 409 `EXPERT_SWITCH_OFF`）；②200 `EXPERT_REQUEST_CREATED`，`data{requestId, status:"待回填"}`；③422 `PENDING_FLAGS_NOT_CLEARED`；④200 `RELATION_SET_FORMED`；⑤`expert_requests.status` 变 `挂起`，任务仍待关系裁定，UC-12 提交仍被 ③ 阻断 | ②：`expert_requests` +1、`pending_flags` +1、`audit_logs` +1 `expert.request.submit`；④：+1 `expert.conclusion.backfill`、flag `CLEARED`；⑤：无任务状态变更 | BR-58/59/60；RID-F4-10 → **TC-UC12-10**（另见 TC-UC13-01） |
| S11 | 重复提交幂等（P0） | 已按 S01 成功提交一次（K1） | ①同 K1 + 同 payload 重放；②同 K1 + 改 decisions 重放；③两请求并发同 K1 | ①200 / `RELATION_SET_FORMED`，`replayed:true`，同一 `setId/snapshotId`；②409 / `IDEMPOTENCY_KEY_REUSED`；③恰一个新建、另一个 `replayed:true` 或 409 重试后成功，两者 `setId` 相同 | 见 2.5 完整细节 | RID-G-04；UC-12 幂等 → **TC-UC12-11** |
| S12 | 并发新版本/版本集变更挂起（P1） | 打开工作台后（记 `expectedVersionSetFingerprint=rv31,rv32`），u12 又提交 `rv#33`；u21 用旧 `expectedDocVersion/指纹` 提交 | `POST .../submit`（旧指纹） | 409 / `VERSION_SET_CHANGED`；`data{expected:"rv31,rv32", actual:"rv31,rv32,rv33"}` | 0 业务写入；已保存的 `relation_adjudication_drafts` 仍在（`base_doc_version=7`）；doc 仍待关系裁定 | RID-F4-09（挂起保留草稿）→ **TC-UC12-12** |
| S13 | 空关系集声明（P1） | 两版本关系均为空、图示 5 命题图元 0 关系图元 | ①`emptyDeclaration` 缺失；②`{declared:true, reason:"两版本均未建立关系，经复核原文确无支持/反对关系"}`（≥10 字） | ①422 / `EMPTY_RELATION_UNDECLARED`；②200 / `RELATION_SET_FORMED`，`data.relationCount:0` | ①0 写入；②`unique_relation_sets`=1（0 条关系），`final_snapshots`=1，doc=已裁定；**孤立节点校验须按声明豁免** | UC-12 6b；BR-56 边界 → **TC-UC12-13** |
| S14 | 角色推导硬阻断：无根/多根/成环（P2） | 关系集 `A(p1,p2)`、`S(p2,p3)`、`S(p3,p1)`（成环）；或仅 `A(p1,p2)` 无根 | `POST .../submit` | 422 / `DIAGRAM_ROLE_INVALID`；`data{kind:"CYCLE"/"NO_ROOT", path:["p1","p2",...]}` | 回滚：无唯一集/快照/幂等记录；doc 不变 | BR-87；RID-F4-07 → **TC-UC12-14** |
| S15 | 已裁定后只读（P1） | 已完成 S01：doc=已裁定、`row_version=8`、snapshot 已冻结 | 再调 `saveRelationDraft` / `saveWorkbenchDiagram` / `submit`；再查 `GET .../workbench` | 写接口均 409 / `DOC_LOCKED`，`data{readOnly:true}`；读接口 200 且 `data.editable:false` | 全部业务表行数/字段不变；`audit_logs` 无新增成功事件（可记 DENIED） | BR-62/66；RID-F4-08 → **TC-UC12-15** |

> TC 说明：本表 TC 编号为 R4 建议的 UC-12 规范集（`TC-UC12-01..15`）。**与现有材料冲突**：SRS 已把 `TC-UC12-01..04` 预留给 RID-F4-07/08/12/13（`HW/需求/_src/03_功能需求_F4-F6.md:32-38`），`HW/00_作业总览与修订方案.md:262` 又把 `TC-UC12-01` 指为“单版本”，`HW/用例/06_追溯矩阵.md:108,128-130` 只给前缀不给序号。Round 2 必须先统一 TC 编号表（见 3.2 L-09、5 节检查项 4）。

### 2.3 完整细节 A：S01 正常流程（主路径 + 三证）

| 步骤 | 请求 / 操作 | 预期返回 | 数据库断言（提交后） |
|---|---|---|---|
| 1 | 以 u21 登录，`GET /documents/501/relation-adjudication/workbench` | 200 / `code:0`；`data{status:"待关系裁定", docVersion:7, propSet:{setId:3, propositions:[p1..p5], readable:true, editable:false}, columns:[rv#31, rv#32], singleVersionFlag:false, blockers:[], guidelineVersion:"v1.2"}` | 无写入；`task_documents(501).row_version=7` |
| 2 | `POST .../draft`，decisions：r1/r2 → `PASS`；r3 → `ADOPT(versionId=31, reason="两位标注者对p2、p4、p5的组合关系有分歧，按指南J型规则采纳版本31，该组合符合存在共同结论之要求")` | 200 / `code:0`，`data{draftId, savedDecisions:3}` | `relation_adjudication_drafts` 1 行（doc=501, adjudicator=u21, base_doc_version=7） |
| 3 | `saveWorkbenchDiagram`：5 命题图元 + 3 关系图元，边：r1→(p1→p2)、r2→(p3→r1)、r3→J 节点连 p2,p4,p5 | 200 / `code:0`，`data{diagramNodeCount:8, propositionNodeCount:5, relationNodeCount:3}` | `diagram_snapshots` 1 行 `scope=WORKBENCH` |
| 4 | 点击提交：`POST .../submit`，C=0 之外的副作用仅下列各项 | 200 / `RELATION_SET_FORMED`；`data{ok:true, uniqueRelationSetId:"set-701", snapshotId:"snap-901", relationCount:3, docStatus:"已裁定", docVersion:8, replayed:false, adjudicatedAt:"2026-12-20T10:00:00+08:00"}` | 见下表逐表断言 |
| 5 | 二次 `GET .../workbench` | 200 / `code:0`；`data{editable:false, status:"已裁定", snapshotId:"snap-901", columns[...], relations:[唯一关系集 3 条]}` | 无写入 |
| 6 | 任选一写接口（如 `saveRelationDraft`） | 409 / `DOC_LOCKED` | 无写入 |

**验证“处理正确”的三类证据（评分项 5 要求）**

| 证据类别 | 具体断言 |
|---|---|
| 返回值 | `code=0`、`uniqueRelationSetId="set-701"`、`snapshotId="snap-901"`、`relationCount=3`、`docStatus="已裁定"`、`docVersion=8`、`replayed=false` |
| 数据（表.字段） | `task_documents(501)`：`status='已裁定'`、`row_version=8`、`snapshot_id='snap-901'`、`adjudicated_by=u21`；`unique_relation_sets` 恰 1 行（`doc_id=501, set_version=1, status='已形成'`）；`relations(owner_type='UNIQUE_SET')` 恰 3 行：`r1:S` 端点有序 `[p1,p2]`、`r2:A` 端点 `[p3,r1(id)]`（`endpoint_type=RELATION`）、`r3:J` 端点 `[p2,p4,p5]`；`relation_endpoints` 恰 2+2+3=7 行且 `seq_no` 对 S/A 有序；`relation_adjudication_decisions` 恰 3 行（2 行 `action='PASS', reason IS NULL`；1 行 `action='ADOPT', adopted_version_id=31, reason 去空白后≥10 字`；`adjudicator_id=u21`、`decided_at` 非空）；`diagram_snapshots(scope='FINAL')` 1 行（`proposition_node_count=5, relation_node_count=3, isolated_count=0`）；`final_snapshots` 1 行（`prop_set_id=3, rel_set_id='set-701', guideline_version='v1.2'`）；`idempotency_records` 1 行（`doc_id=501, scope='RELATION_ADJUDICATION', idem_key='K1'`）；`audit_logs` 恰 +1 行（`action='relation.adjudication.submitted', entity_type='task_document', entity_id=501, payload.setId='set-701', payload.snapshotId='snap-901'`，无重复） |
| 状态（只读与不可回退） | `task_documents(501).status='已裁定'` 后所有写接口 409 `DOC_LOCKED`；`relation_versions(rv#31, rv#32)` 仍为“已提交”且内容哈希不变（快照不改写历史版本）；再次提交不再产生 `annotation_versions/final` 新行（对比现状每次新插 `final` 行，`finalVersion.js:347-352`） |

### 2.4 完整细节 B（异常）：S06 待重标/待回填阻断

| 步骤 | 请求 / 操作 | 预期返回 | 数据库断言 |
|---|---|---|---|
| 前置 | 2.1 夹具 + `pending_flags`：`f1(WAIT_RELABEL, ref=rv#31.r3, OPEN)`、`f2(WAIT_EXPERT, ref=ex#71, OPEN)`；`expert_requests(ex#71, status='待回填')`；已保存草稿 1 行 | — | — |
| 1 | `GET .../workbench`（u21） | 200 / `code:0`；`data.blockers:[{type:"WAIT_RELABEL", refCode:"rv#31.r3", message:"该关系基于旧版唯一命题集，需重标"}, {type:"WAIT_EXPERT", refId:"ex#71", message:"专家裁决待回填"}]`；**不拒绝进入**（与 1.5 表 UC-12 6c 一致：提交才阻断） | 无写入 |
| 2 | `POST .../submit`（decisions 与 S01 相同，图示一致） | 422 / `PENDING_FLAGS_NOT_CLEARED`；`data.blockers` 2 项（同步骤 1，含 `type/refType/refId/refCode`） | `task_documents(501)`：`status='待关系裁定'`、`row_version=7` 不变；`unique_relation_sets`=0、`relations(owner=UNIQUE_SET)`=0、`final_snapshots`=0、`idempotency_records`=0；`relation_adjudication_drafts` 仍 1 行且 `base_doc_version=7`（草稿保留）；`audit_logs` +1 行 `action='relation.adjudication.blocked', result='REJECTED'`，`payload.blockers` 含 f1/f2 引用 |
| 3 | 处置：回填 ex#71 结论（附 `backfilled_by/at`，≥1 条结论文本）→ 校验通过后 flag 置 `CLEARED`；重标 r3 生成新关系版本 `rv#34` 并提交 → `f1` 置 `CLEARED`；工作台刷新取新指纹 | 对应 200；`data.blockers:[]` | `pending_flags` OPEN 计数=0；`expert_requests(ex#71).status='已回填'`；`audit_logs` 增 `expert.conclusion.backfill`、`relation.relabeled` |
| 4 | 再次 `POST .../submit`（可用相同幂等键 K1 —— 因失败请求未写 `idempotency_records`） | 200 / `RELATION_SET_FORMED`，`data{uniqueRelationSetId:"set-701", snapshotId:"snap-902", relationCount:3, docStatus:"已裁定", replayed:false}` | 同 2.3 成功断言；`idempotency_records` 此时才 +1 行 |
| 5 | 超时分支：若 `ex#71.due_at < now` 且未回填，定时/查询任务把 `status` 置 `挂起` | 无自动裁定；任务/文书状态不变 | `expert_requests(status='挂起')`；`task_documents` 仍待关系裁定；`pending_flags(WAIT_EXPERT)` 仍 OPEN → 提交继续 422；不产生任何 `unique_relation_sets` | 

### 2.5 完整细节 C（边界）：S11 重复提交幂等

| 步骤 | 请求 | 预期返回 | 数据库断言 |
|---|---|---|---|
| 1 | 首次提交（K1，payload P1，与 S01 相同） | 200 / `RELATION_SET_FORMED`，`replayed:false`，`setId=set-701, snapshotId=snap-901` | 各表计数基线：`unique_relation_sets=1`、`relations(UNIQUE_SET)=3`、`relation_endpoints=7`、`relation_adjudication_decisions=3`、`final_snapshots=1`、`diagram_snapshots(FINAL)=1`、`idempotency_records=1`、`audit_logs(relation.adjudication.submitted)=1`、`task_documents.row_version=8` |
| 2 | 1 秒后同 K1、同 payload P1（网络重试） | 200 / `RELATION_SET_FORMED`（或成功码 + `replayed:true`）；`setId/snapshotId` 与步骤 1 完全相同 | 上列所有计数不变；`row_version` 仍 8；`audit_logs` 不新增（避免审计刷屏；是否记 `replayed` 辅助日志由 R3 定） |
| 3 | 同 K1、但改 r3 的 decisions（payload P2≠P1） | 409 / `IDEMPOTENCY_KEY_REUSED` | 所有计数不变；无写入 |
| 4 | 并发：两个线程同时以 K1 提交 P1 | 一个 200 `replayed:false`，另一个 200 `replayed:true`（若后到者先读到未提交则因唯一键冲突回读后按 hash 判同，转 `replayed:true`）；两者 `setId/snapshotId` 相同 | `unique_relation_sets` 仍 1（`UNIQUE(doc_id, active)`），`final_snapshots` 仍 1，`idempotency_records` 仍 1；无孤儿 `relations` |

---

## 3. 需求追踪片段（UC-12/UC-11 为核心）

### 3.1 矩阵片段（RID → UC → BR → 模块 → 期望接口方法 → TC）

| RID | 需求摘要（缩写） | UC | BR | 模块（建议包） | 接口方法（R4 期望名） | TC 编号 |
|---|---|---|---|---|---|---|
| RID-F4-01 | 仅具备 canAdjudicate 且非本文书标注人员的裁定人可进入裁定 | UC-12（UC-11） | BR-50 | `adjudication` + `kernel.security` | `PermissionService.authorize(operatorId, docId, OPEN/SUBMIT)` | TC-UC12-07（另 TC-UC11-01、TC-G-01） |
| RID-F4-02 | 并排展示全部已定版版本、不自动判差异不预选、单版本一列 | UC-10/UC-12 | BR-44/45 | `adjudication` | `ReviewService.loadRelationVersionColumns(docId, operatorId)` | TC-UC10-01、TC-UC12-02 |
| RID-F4-03 | 逐条采纳/重标/合并/新建并记录人/时间/版本/理由 | UC-11/UC-12 | BR-51/52 | `adjudication` | `AdjudicationService.saveRelationDraft(...)`；`FinalSetBuilder.assembleUniqueRelations(...)`；`persist(...)` | TC-UC12-03（命题侧 TC-UC11-02） |
| RID-F4-04 | 动作驱动理由 ≥10 字；未执行动作条目记“多版本一致，直接通过” | UC-11/UC-12 | BR-52 | `adjudication.domain` | `RelationValidator.validateDecisions(decisions, versions)` | TC-UC12-03（命题侧 TC-UC11-03） |
| RID-F4-05 | 命题裁定后形成无重叠唯一命题集并按字符区间映射 | UC-11 | BR-84 | `adjudication.domain` | `PropositionMappingPolicy.mapByCharRange(personalProps, uniqueSet)` | TC-UC11-04 |
| RID-F4-06 | 映射失败标“待重映射”，涉及关系标“待重标” | UC-11（→UC-12 阻断） | BR-84 | `adjudication.domain` + `adjudication.dao` | `PropositionMappingPolicy.mapByCharRange(...)`；`AdjudicationDao.countBlockingFlags(docId, {WAIT_REMAP,WAIT_RELABEL})` | TC-UC11-05、TC-UC12-06 |
| RID-F4-07 | 仅唯一命题集已形成时可进入；校验类型/嵌套/图元数/孤立/角色；空关系须声明 | UC-12 | BR-55/56/57/87 | `adjudication.domain` | `AdjudicationService.openRelationWorkbench`；`RelationValidator.validateNestingAndLogic`；`DiagramConsistencyChecker.check/deriveRoles` | TC-UC12-01/04/05/08/14 |
| RID-F4-08 | 关系裁定后形成唯一关系集、任务转已裁定、只读 | UC-12 | BR-56（**建议改引 UC-12 后置 + BR-62/66**） | `adjudication` + `kernel.snapshot` | `FinalSetBuilder.persist`；`SnapshotService.freezeDocumentSnapshot`；`AdjudicationDao.updateStatusAndVersion` | TC-UC12-02、TC-UC12-15 |
| RID-F4-09 | 新版本挂起保留草稿；裁定后拒收迟到版本，仅新建轮次 | UC-11/UC-12 | UC-11 6a；UC-12 并发要求 | `adjudication` | `submitRelationAdjudication`（`expectedDocVersion`/`expectedVersionSetFingerprint`）；`saveRelationDraft` 草稿落库 | TC-UC12-12（命题侧 TC-UC11-06） |
| RID-F4-10 | 专家线下角色；未开启拒绝；待回填；可撤回；超时挂起不自动流转；回填冲突提示 | UC-13 | BR-58/59/60 | `adjudication` | `AdjudicationService.submitExpertRequest`；`backfillExpertConclusion`；`ExpertRequestDao` | TC-UC12-10（另 TC-UC13-01） |
| RID-F4-11 | 已提交且已定版版本构成裁定集合；单版本继续；未定版仅禁用 | UC-11/UC-12 | BR-49 | `adjudication` | `ReviewService.loadRelationVersionColumns`（`singleVersionFlag`、`disabled/disabledReason`） | TC-UC12-02（命题侧 TC-UC11-07） |
| RID-F4-12 | 待重标/待重映射/待裁/待回填未清零阻断整单并列出清单 | UC-12 | BR-59/82/84 | `adjudication` | `AdjudicationDao.listBlockingFlags`；`submitRelationAdjudication` 步骤 17 | TC-UC12-06、TC-UC12-09 |
| RID-F4-13 | 按 BR-39 判重键校验唯一关系集；J/M 人工二选一；待裁阻断 | UC-12 | BR-39/83 | `adjudication.domain` | `RelationValidator.computeKey/detectDuplicates/detectJmConflicts`；`FinalSetBuilder.assembleUniqueRelations` | TC-UC12-09（另 TC-UC12-03、TC-UC08-03） |
| RID-F4-14 | 裁定人补充命题须绑原文起止索引、标“裁定人补充”、不计差异度 | UC-11 | BR-81 | `adjudication.domain` | `NewPropositionPolicy.validateBoundary(text, start, end)`（UC-11 专属，不进入 UC-12 主链） | TC-UC11-08 |
| RID-F3-08 | 全员定版后允许进入关系标注；全部关系提交后再转状态 | UC-07/UC-08（**D2 下须改写**） | BR-33 | `annotation` + `task` | `DocumentStateMachine.transition(doc, RELATIONS_SUBMITTED)` | TC-UC07-02（风险：见 L-02/L-03） |
| RID-F3-09 | 仅已个人定版命题可作端点，类型限 S/A/J/M/I | UC-08（**D2 下基线改唯一命题集**） | BR-35/36 | `annotation` / 共享 `adjudication.domain` | `RelationValidator.validateType`；`validateNestingAndLogic` | TC-UC08-01、TC-UC12-08 |
| RID-F3-10 | 关系多层嵌套，关系节点可作端点 | UC-08 | BR-37 | `annotation.domain` | `RelationValidator.validateNestingAndLogic(draft, propSet)` | TC-UC08-02、TC-UC12-08 |
| RID-F3-11 | 版本内判重键；J/M 人工二选一 | UC-08 | BR-39 | `annotation.domain` | `RelationValidator.computeKey/detectDuplicates/detectJmConflicts` | TC-UC08-03、TC-UC12-09 |
| RID-F3-14 | 由图元与关系推导角色；无根/多根/成环 F3 提示、F4 硬阻断 | UC-09/UC-12 | BR-87 | `annotation.domain` + `adjudication.domain` | `DiagramConsistencyChecker.deriveRoles(draft)`（`strict` 模式切换） | TC-UC09-03、TC-UC12-14 |
| RID-F3-15 | 图元数≠命题数或孤立节点 F3 只告警，硬校验移交 F4 | UC-09/UC-12 | BR-42/56 | `annotation.domain` + `adjudication.domain` | `DiagramConsistencyChecker.check(propSet, draft, rendered)` | TC-UC09-04、TC-UC12-04/05 |
| RID-F3-16 | 全部人员提交关系后任务转“待命题裁定” | UC-08（**D2 下必改**） | BR-33 | `annotation` + `task` | `DocumentStateMachine.transition`（目标状态应改为关系待裁定/待关系裁定） | TC-UC08-04（风险：见 L-02） |
| RID-F3-17 | 裁定人员可留痕重开个人定版，生成新快照版本 | UC-07 | BR-31 | `annotation` | `PersonalVersionService.reopen(...)`（D2 下需回答是否允许重开唯一命题集） | TC-UC07-03（见 Q-R1-01） |
| RID-F5-01 | 仅“已裁定”且唯一两集已形成的任务可导出；裁定人无导出权 | UC-14 | BR-61 | `export` | `ExportService.submitExport(operatorId, docId, fmt)` 校验 `doc.status=已裁定`、`final_snapshots` 存在 | TC-UC14-01 |
| RID-F5-02 | 导出前生成只读快照并锁定指南版本；导出后数据不可回退 | UC-14 | BR-62 | `export` + `kernel.snapshot` | `SnapshotService.findActiveByDocument(docId)`（复用 UC-12 冻结的 `final_snapshots`） | TC-UC14-02 |
| RID-F5-08 | 任务成员只读查阅，无编辑入口，记访问日志 | UC-15 | BR-66/67/68 | `export` | `ResultQueryService.readOnlyView(docId, operatorId)`（读 `final_snapshots` 与唯一集） | TC-UC15-01 |
| RID-F2-07/F2-08 | 每文书至少 1 标注 1 裁定；拒绝同一人同时配置标注与裁定并高亮 | UC-03 | BR-10/50 | `task` | `AssignmentPolicy.checkIndependent(docId, annotatorIds, adjudicatorIds)` | TC-UC03-03/04（现状缺陷见 L-10） |
| RID-F2-11 | 维护任务 8 状态，提交后不可回退 | UC-03/05（+UC-11/12 迁移） | BR-12 | `task` | `DocumentStateMachine.transition(doc, event, expectedVersion)` | TC-UC03-07（见 L-01） |
| RID-F2-12 | 任务创建时设定专家裁决开关与回填时限并快照；裁定前可补开留痕 | UC-13 | D-13 | `task` + `adjudication` | `TaskConfigService.snapshotExpertSwitch(taskId)`；`submitExpertRequest` 读快照 | TC-UC03-08、TC-UC12-10 |
| RID-F2-17 | 首位标注人员进入命题标注：待标注→标注中 | UC-06（关系标注阶段缺等价规则） | BR-12 | `task` | `DocumentStateMachine.transition(doc, FIRST_ENTER)` | TC-UC03-10（见 L-03） |
| RID-F1-09 | 登记命题类型/IS/Non/关系类型 S/A/J/M/I；关系类型由所绑版本决定 | UC-01/UC-08/UC-12 | BR-03/24/36 | `guide` + `adjudication` | `AdjudicationDao.findGuidelineRelationTypes(guidelineVersionId)` | TC-UC01-08、TC-UC12-08 |
| RID-G-01 | 服务端校验身份/角色/数据归属；直访一律拒绝并审计 | 全局 | BR-10/50/73/78 | `kernel.security` | `PermissionService.authorize(...)`；`AdjudicationController` 会话取 `operatorId` | TC-G-01、TC-UC12-07 |
| RID-G-02 | 9 类审计事件，含操作人/时间/对象/前后值/结果，只增不改 | 全局 | 关系裁定/专家回填属 9 类之一 | `kernel.audit` | `AuditService.appendInTx/appendDetached` | TC-G-02、TC-UC12-03/10 |
| RID-G-04 | 提交/发布/导出/裁定写操作乐观锁 + 幂等键；失败回滚边界明确 | 全局 | UC-12 幂等 | `kernel` + `adjudication` | `AdjudicationDao.findIdempotency/insertIdempotencyRecord`；`updateStatusAndVersion` | TC-G-04、TC-UC12-11/12 |

> 覆盖：F4 14 条 RID 全部入表（要求 ≥10 条已满足），另有 F1/F2/F3/F5/G 共 18 条。**SRS 原写 TC 与本表映射差异需重排**：RID-F4-07 原 `TC-UC12-01` 应拆为 `TC-UC12-01/04/05/08/14`；RID-F4-08 原 `TC-UC12-02` 增加 `TC-UC12-15`；RID-F4-12 原 `TC-UC12-03` 改为 `TC-UC12-06`；RID-F4-13 原 `TC-UC12-04` 改为 `TC-UC12-09`（依据 `HW/需求/_src/03_功能需求_F4-F6.md:32-38`）。

### 3.2 当前追溯矩阵与基线材料的断链风险（带证据）

| 编号 | 断链点 | 证据（路径:行号 / 编号） | 影响 | 建议处理（责任人） |
|---|---|---|---|---|
| L-01 | D2 四阶段 vs 旧流程“两阶段/先全标后裁”：UC-11 后置写“任务转待关系裁定”，但四阶段下 UC-11 之后应先“标注关系”再“裁定关系”；8 状态词表缺“关系标注”阶段 | `HW/用例/03_F4-F6_裁定输出与教学支持.md:17-20`（UC-11 后置）；`HW/用例/02_F3-F4_命题关系标注与版本对照.md:40,62`；`HW/用例/00_编写规范与术语约定.md:67`；`HW/需求/_src/02_功能需求_F1-F3.md:172,180` | UC-12 前置“待关系裁定”（`03:38`）在 D2 下不可达；状态机断链 | R1 出状态机迁移表；R2 更新 UC-11/12 前后置；R3 枚举对齐；列为 D2 联动清单首项 |
| L-02 | RID-F3-16 写“全部关系提交后任务转待命题裁定”，与 D2 关系在命题裁定之后矛盾；RID-F3-08 同 | `HW/需求/_src/02_功能需求_F1-F3.md:172,180` | 追踪抽题抽到 RID-F3-16 会直接引出错误流程 | 重写 RID-F3-08/16 为“关系标注完成后转待关系裁定”，并补“命题标注完成后转待命题裁定”的新 RID |
| L-03 | BR-35/BR-53“命题须先个人定版方可标注关系”，D2 下关系标注基线是**唯一命题集**（不是个人定版命题） | `HW/用例/02_F3-F4_命题关系标注与版本对照.md:61,65`；`HW/用例/03_F4-F6_裁定输出与教学支持.md:42`（BR-53） | 关系标注端点约束写错对象，“待重标”失去来源（见 L-04） | R2 明确“关系标注阶段”的新 BR（基于唯一命题集、只读），并在设计文档中列为对用例 v1.0 的修改 |
| L-04 | “待重映射/待重标”在 D2 下无产生者：映射发生在命题裁定（UC-11），关系在映射之后才标注；但 UC-12 6c、RID-F4-06/12 仍要求 UC-12 以“待重标”阻断 | `HW/用例/03_F4-F6_裁定输出与教学支持.md:41`（6c）、`:17-20`（BR-84）；`HW/需求/_src/03_功能需求_F4-F6.md:31,37`；`HW/用例/02_F3-F4_命题关系标注与版本对照.md:65`（BR-39⑥） | 要么 UC-12 的阻断校验是死代码（场景表 S06/TC-UC12-06 沦为空转），要么缺“唯一命题集重开/换版使旧关系失效”的触发规则 | R1/R2 二选一：①明确“唯一命题集不可重开，待重标仅在异常回退时出现（如命题裁定被撤回/换版）”并给触发入口；②把待重标迁移到 UC-11/导入旧数据路径；R4 场景表可按结论调整 S06 |
| L-05 | 任务级状态 vs D3 文书级状态：UC-12 后置“任务状态为已裁定”，D3 规定每份文书独立状态 | `HW/用例/03_F4-F6_裁定输出与教学支持.md:38-39`；`BRIEF:43`（D3） | 多文书任务里一份文书裁定后任务是否已裁定说不清；接口 `docStatus` 与 `taskStatus` 混淆 | R1 定义聚合规则（全部文书已裁定→任务已裁定，否则任务保持/派生“部分已裁定”？注意 8 状态无此词）；R3 在 DTO 分列 `docStatus/taskStatus` |
| L-06 | SRS 追溯源/引用错配：RID-F4-08 引 BR-56（图元数规则）作“唯一关系集/已裁定/只读”的来源；RID-F4-12 引 BR-59（专家）说明待重标；RID-G-02 只引 BR-20/64/79 未列关系裁定/专家回填 | `HW/需求/_src/03_功能需求_F4-F6.md:33,37`；`HW/需求/_src/04_非功能与附录ABC.md:64` | 抽题“为什么这条需求来自这条规则”答不上 | R3 校正来源列；R2 确认 BR 归属 |
| L-07 | SRS 附录 A.3 在 Markdown 源中是模板占位符 `{{RID_MATRIX}}`，未展开 | `HW/需求/_src/04_非功能与附录ABC.md:102` | 源文件无法直接验证 100 条 RID 追溯；若 docx 也未替换则附录 A 断链（docx 内部为待核实） | 设计文档引用的追溯片段必须为显式表格（如 3.1），不得引用占位符；R3 核实 docx |
| L-08 | `06_追溯矩阵` 的“模块/测试”列 1–59 行全空，仅 7.1 给建议前缀；BR 编号说明已统一但 85/86 空号需保留 | `HW/用例/06_追溯矩阵.md:16-51,117-136`；`HW/用例/00_编写规范与术语约定.md:82` | 评分“维护需求追踪关系”只有规则没有回填结果 | 设计文档 3.1 节直接给出回填后的片段；验收前全表回填 |
| L-09 | TC 编号一处三义：`TC-UC12-01` 在总览=“单版本”，在 SRS= RID-F4-07，在本表=“唯一命题集未形成”；`TC-UC14-04` vs `TC-UC14-02`；方法名 `renderSingleVersion()` vs `adjudicateSingleVersion()` vs `submitExpertDecision()`（A.5 与 06 一致，总览不一致） | `HW/00_作业总览与修订方案.md:262-263`；`HW/用例/06_追溯矩阵.md:150-153`；`HW/需求/_src/04_非功能与附录ABC.md:123-127`；`HW/需求/_src/03_功能需求_F4-F6.md:32-38` | 抽题同一编号查出两个测试，直接扣一致性 | Round 2 冻结唯一 TC 表（建议以本文件 2.2 的 15 条为基础重排 SRS 4 处） |
| L-10 | 独立性规则现状实现与需求 RID-F2-08 不一致：同一人同时放标注+裁定时“标注者优先”静默跳过而非拒绝高亮；把标注者设为裁定者时删除其 `annotation_versions` 而非先校验 | `REPO/server/routes/tasks.js:303-322`；`:586-612`；`HW/需求/_src/02_功能需求_F1-F3.md:130`（RID-F2-08） | 设计若写“沿用现有分配校验”即与需求冲突；S07 在现状下可能不触发 403（因注释删除后 u11 不在 assignees，独立性“碰巧”成立却销毁了标注数据） | R2 定义 `AssignmentPolicy` 迁移规则：拒绝配置 + 保留历史版本；R3 给出迁移 DDL/校验 |
| L-11 | 决策与旧文正面冲突未列入联动清单：Spring Boot vs D1；v1.1 vs v1.2（Q-01、2.5#6 仍写 v1.1）；10% 差异度“只提示不自动计算” vs 用户“实现”；CORS 禁 `*` vs 代码默认 `*` | `HW/需求/_src/04_非功能与附录ABC.md:26,28,170,190`；`HW/需求/_src/01_引言与总体描述.md:141,158`；`HW/用例/05_需求冲突与默认口径.md:9,29`；`REPO/server/app.js:27`；`BRIEF:47-48` | 设计文档若沿用任一旧口径，扣“术语、内容一致” | R1 联动修改清单逐条列“旧位置→新口径→影响 RID”；5 节检查项 1/15 |
| L-12 | BR-56 字面“图元数=命题数”与图示含关系节点（圆形）不自洽；UC-12 6b“允许空关系集”与“无孤立节点”在空关系时必然冲突 | `HW/用例/03_F4-F6_裁定输出与教学支持.md:41`（6b）、`:42`（BR-56）；`HW/用例/02_F3-F4_命题关系标注与版本对照.md:85-92`（UC-09 圆形=关系节点） | 校验规则按字面实现会把合法图判错；S13 无法通过 | R2 给出判定口径：命题图元数=命题数；关系图元数=唯一关系条数；孤立节点仅在关系集非空时校验，空关系声明豁免（见 Q-R2-03） |

---

## 4. 初步打假清单（未读 R1–R3 前，按评分 5 项推断的高风险失分点）

| 评分项 | 问题（R4 预判） | 证据（路径:行号 / 编号） | 会失分的理由（档位） | Round 2 问谁 | 优先级 |
|---|---|---|---|---|---|
| 1 体系结构与模块划分 | 目标架构很可能只是“现有 10 个路由文件改名成 6 个包”的两张皮：没有逐路由→目标包、逐表→目标实体的现状映射；权限/审计/幂等/状态机/快照等横切能力在现状几乎缺位，若架构图不把它们画为公共 kernel 或横切层，D4“现状基线→目标架构+分期改造”无法落地 | `REPO/server/app.js:43-64`（10 路由全部只挂 `authRequired`）；`REPO/server/middleware/auth.js:13-61`（仅 2 个中间件）；`REPO/server/routes/admin.js:56`（`canAdjudicate` 仅列表展示，无路由校验）；审计仅 3 处（`admin.js:94,206`；`tasks.js:446`）；`REPO/database/schema.sql:48-73,128-183`（无 documents/guides/唯一集/端点表）；`BRIEF:44`（D4） | 只画目标包图、不映射现状 → 10 分档（“有图看不出如何用于本项目”）；有六模块图但缺横切/迁移映射 → 16 分档 | R1（并要 R2/R3 提供映射输入） | P0 |
| 2 架构选择与理由 | 把 D1–D4 抄成“结论 + 理由”而无备选方案、代价、检验；尤其回避 D2 与现有需求/SRS 的正面冲突（状态机缺关系标注态、UC-07/08/11 前后置、RID-F3-08/16、BR-35/53/84 均未改），架构决策与需求一致性双输 | `HW/用例/02_F3-F4_命题关系标注与版本对照.md:40,62`；`HW/需求/_src/02_功能需求_F1-F3.md:172,180`；`HW/用例/03_F4-F6_裁定输出与教学支持.md:17-20,38`；`HW/用例/00_编写规范与术语约定.md:67`；`REPO/database/schema.sql:60-63`（仅 2 布尔）；`REPO/server/routes/adjudications.js:124-127`；评分标准“架构选择与理由”（替代方案/代价/ADR） | 无备选与代价仅 16 分；D2 与旧文冲突未处理、设计自相矛盾 → 10 分档 | R1（主）；R2/R3 给连锁修改 | P0 |
| 3 对象职责与信息隐藏 | 若把 `buildFinalVersion` 整体搬进某个“服务类”，等于没做职责分离：并集、标签选择、关系键、落库、重标全在一个函数；BR-39 判重键（且现状把 S/A 也当无序排序）、BR-55 嵌套、BR-56 图示一致、BR-87 角色推导、BR-50 独立性都没有明确 owner，“规则变化时哪里改、谁不变”答不出；规则归属与现状缺陷脱节 | `REPO/server/utils/finalVersion.js:122-399`（单函数）；`:282-291`（全部类型端点 `sort()`，违反 BR-39①）；`:314-333`（`parseRelationValue` 返回 null 时静默沿用原关系）；`:22-36`（仅 `p\d+`、不支持关系节点）；`REPO/server/routes/tasks.js:303-322`（“标注者优先”静默跳过）；`:586-612`（删标注版本）；`HW/用例/02_F3-F4_命题关系标注与版本对照.md:65`（BR-39） | 仅给类图不给“规则变化点”与调用方不变的理由：16 分档；对象名与职责仍照抄脚本函数（贫血/上帝类）→ 10 分档 | R2 | P0 |
| 4 接口与数据设计 | 目标接口很可能只列业务方法而沿用现有表/返回：现有 `tasks` 两布尔无法表达 8 状态与 D3 文书粒度；无唯一命题集/唯一关系集/关系端点/布局/专家/幂等表；`fail()` 默认 HTTP 200 + `code:1` 与 SRS 403/409/422+traceId 相反；单版本/无决策直接复制版本；重标请求缺 `relations` 时 500 | `REPO/database/schema.sql:60-63,101,128-143,170-183,188-203`（`task_adjudicators` 每任务 1 人、`adjudications.final_annotation_version_id` 从不回写：`adjudications.js:101-111`）；`REPO/server/utils/response.js:5-7` vs `HW/需求/_src/02_功能需求_F1-F3.md:55`；`REPO/server/utils/finalVersion.js:186-194`（`!hasDecisions` 直接 copy）；`:165` `local.relations.length` 无保护；`REPO/server/routes/adjudications.js:24-37` 只校验 propositions | 接口无类型/无失败返回/无读写表 → 10 分档；有签名但表与约束缺失 → 16 分档 | R3 | P0 |
| 5 对象协作与验证 | 顺序图若沿用现状调用链（Controller→`buildFinalVersion`→UPDATE `tasks`），会继承 5 个缺陷且拿不出“判断处理正确”的证据：①任何登录用户可提交（无裁定人/独立性校验）；②非幂等，每次提交新插 `final` 版本行；③无图示/类型/嵌套/判重/待重标硬校验；④无只读状态机（写接口只看 `annotation_submitted/adjudicated` 两布尔）；⑤草稿只在浏览器 localStorage，无服务端挂起草稿。只画顺序图、不写 ≥4 异常场景与“返回值+数据+状态”断言 → 只能 16 或 10 分档 | `REPO/server/app.js:53` + `REPO/server/routes/adjudications.js:10,97-134`（仅 `authRequired`；无 `req.user` 与裁定人比对）；`REPO/server/utils/finalVersion.js:132,347-352`（每次 `version_no=max+1` 新插）；`REPO/server/routes/annotations.js:107-117`（只查 2 布尔）；`REPO/frontend/index.html:4363`（单接口 `adjudicate`）、`:5562,7096`（`adjudicate_draft_` 存 localStorage）；评分标准“对象协作与验证”（正常+异常/边界+如何判断正确） | 有图无断言/无异常分支 → 16 分档；图与接口/代码对不上、异常照抄退款示例而与本项目无关 → 10 分档 | R3（协作/返回）与 R1（事务边界/横切） | P0 |

**备选观察项（不进 5 项主表，Round 2 顺手查）**

| 编号 | 观察点 | 证据 | 优先级 |
|---|---|---|---|
| E-1 | 指南版本仍写 v1.1：Q-01、2.5#6 与用户决策 v1.2 冲突；设计文档若两处并存扣一致性 | `HW/需求/_src/04_非功能与附录ABC.md:170`；`HW/需求/_src/01_引言与总体描述.md:158`；`HW/用例/05_需求冲突与默认口径.md:9`；`BRIEF:47` | P1（联动清单列 P0） |
| E-2 | 10% 差异度：决策“实现”，旧文写“只提示不阻断、不自动计算”；设计需给算法与判定主体、参数 TBD | `BRIEF:48`；`HW/需求/_src/04_非功能与附录ABC.md:190`；`HW/用例/05_需求冲突与默认口径.md:29,187-190` | P1 |
| E-3 | 现有 12 表无指南版本表与 `documents` 独立数据池表；`tasks.labels_json` 快照与“指南版本绑定”是两套语义 | `REPO/database/schema.sql:48-73,110-123`；`BRIEF:43` | P1 |
| E-4 | 导出静态目录 `/exports` 挂在认证之前，任何人不登录可下载导出文件（安全约束 RID-G-01 / 3.4 “裁判文书不出内网”） | `REPO/server/app.js:32`（先挂 static）vs `:63`（后挂 auth） | P2（不在 UC-12 主链，但答辩易被问） |
| E-5 | 2.7 权限矩阵 UC-03.1 一行全为“—”，与“由 UC-03 触发”的脚注不完全自洽；设计引用权限矩阵时需注明 | `HW/需求/_src/01_引言与总体描述.md:182,198` | P2 |

---

## 5. 一致性自检清单（供全组 Round 2/3 与交付前使用）

| # | 检查项 | 检查方法（可执行/可人工） | 通过判据 | 责任角色 |
|---|---|---|---|---|
| 1 | 指南版本统一 v1.2 | 在设计文档与联动清单中检索 `v1\\.1|v1\\.2`，对照 `BRIEF:47` 与 `HW/需求/_src/04_非功能与附录ABC.md:170` | 正文默认只用 v1.2；v1.1 仅出现在“文件名 v1.2/内页 v1.1 冲突已裁决”的历史说明；联动清单列出 01:158、04:170、05:9 的修改 | R1 统稿，R4 复核 |
| 2 | 状态词不自造、四处一致 | 对照 `HW/用例/00_编写规范与术语约定.md:67-72`；检索 `待关系标注|关系标注中|待关系裁定|已裁定` | 8 个任务状态词原文不改；若新增/复用“关系标注”阶段词，须在 R1 状态机、R2 类图/枚举、R3 DTO、R4 场景表四处同名同义，并在 D2 联动清单留痕 | R1 + R2 + R3 + R4 |
| 3 | 两层“定版”与三集不混 | 检索 `定版`、`最终版本`、`final_annotation_version_id`、`唯一命题集`、`唯一关系集` | “个人定版/唯一命题集/唯一关系集”每次出现均限定；旧表 `final_annotation_version_id` 只出现在“现状→目标迁移映射”列，不作为目标术语 | R2 + R3 |
| 4 | 编号唯一（UC/BR/RID/TC） | 人工+脚本：`grep -o "TC-UC12-[0-9][0-9]" 文档 | sort | uniq -c`；检索 `UC-04|BR-85|BR-86` | UC-04 不出现；BR-85/86 不作为引用出现；每个 TC 恰一义且与 3.1 表一致；`00_作业总览:262`/`06_追溯矩阵:150`/`03_功能需求_F4-F6.md:32-38` 的冲突已按唯一表重排并记录 | R3 主，R4 复核 |
| 5 | 三处方法名一致（职责表/类图 ↔ 接口签名 ↔ 顺序图/调用示例） | 以本文件 1.2 期望名为清单，逐方法在三处核对：`openRelationWorkbench`、`saveRelationDraft`、`submitRelationAdjudication`、`authorize`、`loadRelationVersionColumns`、`validateDecisions`、`validateNestingAndLogic`、`computeKey`、`detectDuplicates`、`detectJmConflicts`、`check`、`assembleUniqueRelations`、`assignCodes`、`persist`、`freezeDocumentSnapshot`、`appendInTx/appendDetached` | 三处方法名、参数个数、参数类型、返回类型逐字一致；顺序图消息名均能在接口表找到；无第四套叫法 | R2 + R3，R4 做对照表 |
| 6 | UML 顺序图规范 | 对照课堂示例 `HW/设计文档/大作业设计文档评分要求.md/assets/refund-case/04-sequence.puml:1-74` 与评分标准“使用 UML 时按图类型正确表示…” | 同步调用实线实心箭头、返回虚线开箭头、激活条只在使用期、`alt [守卫]`、参与者写成 `name : Type`、不把 SQL/表直接连给参与者；PlantUML/Mermaid 渲染无语法错误；若用 PlantUML，保留 `style strictuml` 与 `hide footbox` | R3/R4 |
| 7 | include/extend 方向与扩展点 | 检索 `include|extend|扩展点`，对照 `HW/用例/03_F4-F6_裁定输出与教学支持.md:44,66`、`HW/用例/02_F3-F4_命题关系标注与版本对照.md:67,89,111` | UC-10 被 UC-11/UC-12 «include»；UC-13 «extend» UC-12 且写明扩展点“裁定人员无法给出最终判断”；UC-09 被 UC-08 «include»；D2 后不新增未定义的 include（如“UC-08 include UC-11”应为前置条件而非 include） | R2 |
| 8 | 状态机可达、只读不可回退 | 画迁移表：起点→事件→终点→前置→禁止条件；核对 UC-11/UC-12 前后置、RID-F2-11、R1 状态图、R4 场景 | “待关系裁定”存在可达路径（标注命题→待命题裁定→裁定命题→关系标注→待关系裁定）；“已裁定”仅能到“已导出”，无回退边；多文书任务的聚合规则唯一且写清（L-05） | R1 主，R2/R4 复核 |
| 9 | 前后端调用一致 | 路由表（HTTP verb + path + Controller 方法）↔ 前端 api 对象（`REPO/frontend/index.html:4359-4363` 现状）↔ 接口表；核对字段 `operatorId` 只来自会话、`idempotencyKey`、`expectedDocVersion`、`decisions[].mode`、`emptyDeclaration` | path 用复数/资源化统一，verb 与语义匹配；请求字段与 DTO 同名同义；响应字段 `uniqueRelationSetId/snapshotId/docStatus/replayed` 前端使用一致；不再出现“单接口 adjudicate 兼做命题+关系” | R3 主，R1 复核 |
| 10 | 返回值/错误码与 SRS 3.1.4 一致 | 对照 `HW/需求/_src/02_功能需求_F1-F3.md:55` 与本文件 1.5 表 | 目标口径：401/403/409/422 + 统一 `code/message/data/traceId`；1.5 表每个 code 都有 HTTP 码且与场景表一致；现状 `response.js:5-7` 的 200/code1 只在“现状差异”里出现并给出迁移方案 | R3 |
| 11 | 表名/字段名跨节一致 | 以 R3 定稿 DDL 为唯一真源，检查 R1 数据架构、R2 类图/PO、R4 场景断言引用的表与字段 | 场景断言中的每个 `表.字段` 在 DDL 存在；snake_case（DB）↔ camelCase（DTO）映射唯一；不出现“只在场景表出现的孤表” | R3 主，R4 复核 |
| 12 | 关键数据约束进 DDL | 在 DDL 中检索 `UNIQUE|CHECK|row_version|idempotency` | 存在 `relation_endpoints`（`endpoint_type ∈ {PROPOSITION,RELATION}`、S/A 顺序以 `seq_no` 表达）；`relations` 判重键可落唯一约束或由服务+唯一索引双重保证；`idempotency_records UNIQUE(doc_id, scope, idem_key)`；`task_documents.row_version`（乐观锁）；字符区间 `[start,end)` + UTF-16（D-11） | R3 |
| 13 | 权限矩阵/独立性一致 | 对照 `HW/需求/_src/01_引言与总体描述.md:173-200`（2.7）、`HW/用例/03_F4-F6_裁定输出与教学支持.md:23,45`（权限位）、`HW/需求/_src/02_功能需求_F1-F3.md:129-130`（RID-F2-07/08） | UC-12 主参与者仅裁定人员；管理员/创建者/标注人员只读；独立性在服务端 `PermissionService` 与分配时 `AssignmentPolicy` 双处校验且拒绝而非静默删除（L-10）；动作枚举与矩阵逐行可对 | R2 + R3 |
| 14 | 图/表/编号/导出索引一致 | 核对文档目录、图表编号（图 n、表 n）、附录、Mermaid/PlantUML 文件名、TC/RID/BR 引用 | 正文引用的每个图/表/编号均存在且序号连续；md 与导出 docx 同源同步；无 `{{占位符}}`、无“待补”空列（L-07/L-08） | R1 统稿，R4 抽查 |
| 15 | 决策冲突显式成表（联动修改清单） | 逐条对照 D1–D4、v1.2、10% 实现、验收口径与旧文：Spring Boot/v1.1/“只提示不计算”/两阶段/任务一表兼文书 | 每条含“旧位置（路径:行号）→ 新口径 → 受影响 UC/BR/RID → 责任人”；正文不再残留旧口径；表本身在设计文档可见（过程证据） | R1 主，全组补 |
| 16 | 追溯链抽题可走通 | 任抽 3 条：RID-F4-07、RID-F4-12、RID-F4-13，按 `RID→UC→BR→模块→接口方法→TC→场景` 走 | 每一跳在文档中可查且名称一致：如 F4-13 → UC-12 → BR-39/83 → `adjudication.domain` → `RelationValidator.detectJmConflicts` → TC-UC12-09 → S09；中途无空列/无占位 | R4 抽测，R3 补接口名 |
| 17 | 证据不编造 | 随机抽 5 条“现状”陈述核对 `路径:行号`；检查所有推断是否标“待核实/建议/待 R3 定” | 行号命中原文；推断与事实分栏；未读材料不写结论 | 全体，R4 抽查 |

---

## 6. 最薄弱假设（3 条）与 Round 2 质询问题

### 6.1 本方案最薄弱的 3 条假设（自曝）

| 编号 | 假设 | 若不成立的影响 |
|---|---|---|
| A1 | **“待重标/待重映射”在 D2 下仍有真实的 UC-12 触发源**（唯一命题集重开/换版，或历史数据迁移带来的旧关系版本），因此 S06/TC-UC12-06 与 RID-F4-12 的 UC-12 阻断校验不是死代码 | 若 R1/R2 认定 D2 下它们只在 UC-11 出现，则 S06、1.3 步骤 17 与 RID-F4-12 的追踪要整体改挂 UC-11，UC-12 的阻断项只剩“待裁/待回填” |
| A2 | **幂等由客户端生成的幂等键 + 服务端 `idempotency_records` 实现**，且失败/被阻断请求不写幂等记录、允许同键修正重试 | 若 R3 采用“仅靠状态前置条件 + 唯一索引”实现幂等（无独立幂等表、无 `idempotencyKey` 参数），则 1.2 接口、S11 与 RID-G-04 的追踪要重写 |
| A3 | **图示一致性硬校验由服务端做“独立重算 vs 工作台存证”的比对**（`DiagramConsistencyChecker.check(propSet, draft, rendered)`），对象归属 `adjudication.domain`；不依赖前端自报的图元计数 | 若 R2 把图示定为纯前端渲染物、或 R3 把校验并入 `FinalSetBuilder`/渲染器同源计算，则 S04/S05、1.2 接口与“信息隐藏”论证（独立规则源）需重构 |

### 6.2 对 R1（架构/ADR/状态机）的质询

| 问题编号 | 问题（带证据） | 想要的回答形式 |
|---|---|---|
| Q-R1-01 | D2 四阶段下，UC-12 前置“待关系裁定”（`HW/用例/03_F4-F6_裁定输出与教学支持.md:38`）如何可达？8 状态词表（`HW/用例/00_编写规范与术语约定.md:67`）里“关系标注”阶段用什么状态？UC-11 后置“任务转待关系裁定”（`03:17-20`）、RID-F3-08/16（`02_功能需求_F1-F3.md:172,180`）、BR-35/53（`02_F3-F4...md:65`；`03:42`）是否已列入 D2 联动修改清单并给定新文本？ | 给一张状态迁移表（状态 × 事件 × 新状态 × 前置），并列出被改写的 UC/BR/RID 条目号 |
| Q-R1-02 | D3 规定“每份文书独立状态”，但 UC-12 后置写“任务状态为已裁定”（`03:39`）。多文书任务中一份文书裁定后任务状态是什么？`submitRelationAdjudication` 返回的 `docStatus` 与 `taskStatus` 如何区分与聚合？ | 给出聚合规则与 DTO 字段；说明是否新增状态词（如“部分已裁定”是否允许） |
| Q-R1-03 | 架构图是否把 `PermissionService`、`AuditService`、`SnapshotService`、幂等/状态机放进公共 kernel 或横切层？现有 10 个路由文件→目标六模块+adjudication 子包的映射表、12 张表→目标表的“保留/改造/新增/废弃”清单在哪里？ADR 是否含 D1–D4 各自的替代方案、代价与检验（如“不拆任务/文书会怎样”）？ | 提供映射表与 ADR 编号清单；R4 将按 4 节评分 1/2 逐条核对 |

### 6.3 对 R2（对象职责/信息隐藏）的质询

| 问题编号 | 问题（带证据） | 想要的回答形式 |
|---|---|---|
| Q-R2-01 | BR-39 判重键（S/A 有序、J/M/I 无序）、BR-55 嵌套、BR-56 图示一致、BR-87 角色推导、BR-50 独立性分别归哪个对象所有？现状 `buildFinalVersion` 单函数包办全部且把 S/A 也排序（`finalVersion.js:122-399,282-291`）、非法重标表达式静默沿用（`:314-333`）——目标类图如何证明“规则变化只改一个对象、调用方不变”？ | 职责表 + 每条规则一段“变化场景→改哪个类→哪些调用方不变” |
| Q-R2-02 | 独立性由谁负责：`PermissionService`（裁定入口）还是 `AssignmentPolicy`（分配时）？现状同时放标注+裁定时“标注者优先”静默跳过（`tasks.js:303-322`），把标注者设为裁定者时直接删其标注版本（`tasks.js:586-612`），与 RID-F2-08“拒绝并高亮”（`02_功能需求_F1-F3.md:130`）不一致——目标以哪条为准、历史版本是否保留？ | 明确一个 owner + 迁移策略；说明“删除标注版本”是否违反快照只增不改 |
| Q-R2-03 | 字面冲突如何裁：BR-56 写“图元数须等于命题数”，但图示含关系节点圆形（`02_F3-F4...md:85-92`；`03:42`）；UC-12 6b 允许显式声明“无关系”提交（`03:41`），而“无孤立节点”在 0 关系时必然失败。你的 `DiagramConsistencyChecker` 判定口径是什么？空关系声明是否豁免孤立节点校验？ | 给出可执行的判定谓词（命题图元数、关系图元数、孤立节点定义、豁免条件），R4 将据此改写 S05/S13 |

### 6.4 对 R3（接口/数据/返回）的质询

| 问题编号 | 问题（带证据） | 想要的回答形式 |
|---|---|---|
| Q-R3-01 | 你的接口签名是否与本文件 1.2 表对齐（`openRelationWorkbench`、`submitRelationAdjudication`、`RelationValidator.validateNestingAndLogic/detectDuplicates/detectJmConflicts`、`DiagramConsistencyChecker.check`、`FinalSetBuilder.assembleUniqueRelations/persist`、`SnapshotService.freezeDocumentSnapshot`）？是否包含 `idempotencyKey`、`expectedDocVersion`、`expectedVersionSetFingerprint`、`emptyDeclaration` 参数？若命名不同，三处（职责表/接口签名/顺序图）以哪套为准？ | 给一份“R4 期望名 ↔ R3 实际名”逐行对照表，并承诺统一后的唯一命名 |
| Q-R3-02 | 目标表如何承载：唯一命题集/唯一关系集、关系端点（`endpoint_type=PROPOSITION|RELATION`、`child_relation_id`、`seq_no`）、`relation_versions.status`（含待重标）、`pending_flags`、`expert_requests`、`diagram_snapshots`、`final_snapshots`、`idempotency_records`、`relation_adjudication_decisions`（理由/采纳版本/时间）？`tasks` 仅两个布尔位（`schema.sql:60-63`）与 `task_adjudicators` 每任务 1 人（`schema.sql:101`）如何拆？ | 给“保留/改造/新增”表清单 + 核心 DDL（含 UNIQUE/CHECK/`row_version`） |
| Q-R3-03 | 成功/失败返回与现状不一致怎么处理：现状 `ok/fail` 是 `{code:0/1}` 且 `fail` 默认 HTTP 200（`response.js:1-11`），SRS 要求 401/403/409/422 + `traceId`（`02_功能需求_F1-F3.md:55`）；单版本/无决策时 `buildFinalVersion` 直接复制版本（`finalVersion.js:186-194`），重标缺 `relations` 时 `local.relations.length` 会抛错（`finalVersion.js:165` vs `adjudications.js:24-37`），`adjudications.final_annotation_version_id` 从不回写（`adjudications.js:101-111`）——目标接口的返回信封、错误码表与这些缺陷的修复分别是什么？ | 给出 `ResponseEnvelope` 定义 + 错误码表（对齐 1.5）；逐条列出上述 3 个缺陷在目标设计中的对应改法并从 `submitRelationAdjudication` 的伪代码指向它 |

---

### 附：Round 2 我准备对照的三样东西（提醒全组）

1. **一张统一方法名表**（本文件 1.2）——R2 职责表、R3 接口签名、R3 顺序图三处必须逐字相同。
2. **一张统一状态迁移表**（UC-11 之后到 UC-12 的可达路径）——没有它，UC-12 的正常流程在纸面上跑不通。
3. **一张统一 TC-UC12 编号表**（本文件 2.2 的 15 条为草案）——先消掉 `00_作业总览:262`、`06_追溯矩阵:150`、`03_功能需求_F4-F6.md:32-38` 的三义冲突，再谈验证。
