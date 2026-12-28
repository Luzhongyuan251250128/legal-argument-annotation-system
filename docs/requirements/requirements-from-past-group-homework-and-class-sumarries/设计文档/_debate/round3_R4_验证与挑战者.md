# Round 3 · R4 验证与挑战者最终定稿

> 角色：R4（评分项 5“对象协作与验证” + TC 注册表与追溯 + 挑战者）。
> 依据：`round2.5_arbitration_draft.md` A-01～A-18（下文 `ARB:A-xx`）、本人 `round1_R4_验证与挑战者.md`、`round2_R4_验证与挑战者.md`。证据简写同前（`REPO/`、`HW/`、`BRIEF`）；UC/BR/RID 分别指用例 v1.0 / SRS v1.1 编号。
> 本稿即评分项 5 的正文底稿 + A-18 的 TC 注册表；方法名、表名、状态词严格按 A-17 / A-03 / A-05，不再保留 Round 1–2 的临时命名。

---

## 1. 对仲裁 A-01～A-18 的表态

| 编号 | 表态 | 一句话理由 | 对自身产物的具体影响 |
|---|---|---|---|
| A-01 | 接受 | 依赖方向 `guide ← task ← annotation ← adjudication ← export` 与“adjudication 经 `AnnotationResultPort` 写结果集”使我的顺序图参与者能按包归属画清，`domain` 共享校验不形成环。 | §2 参与者加注包名（`task.AccessPort`/`task.WorkflowPort`/`annotation.AnnotationResultPort`/`kernel.*`/`domain.*`）；§5 模块列统一用 `modules/xxx`、`domain/xxx`、`kernel/xxx`。 |
| A-02 | 接受 | 裁定过程写 `adjudications`/`adjudication_items`/`expert_referrals`，结果集写 `unique_*` 归 `annotation`；`FinalSetBuilder` 内部化后不再出现“adjudication 直接写结果集表”的断言歧义。 | §2 第 28、30 步改为经 `AnnotationResultPort.commitUniqueRelationSet` / `buildFinalSnapshotSource`（内部 `FinalSetBuilder.buildUniqueRelationSet`）；§3 DB 断言注明写表主体=`annotation`；§5 接口列用 Port 方法。 |
| A-03 | 接受 | 分表 + 强 FK/唯一索引让每条 DB 断言都有具体表字段可查；教学 P4 用独立 `teaching_*` 表满足 D-12；`annotation_sets` 只作 `domain` 抽象。 | §3、§5 全部使用分表名（`unique_proposition_sets/unique_propositions`、`unique_relation_sets/unique_relations/unique_relation_endpoints`、`relations/relation_endpoints`、`annotation_versions(stage)`）；断言不引用任何名为 `annotation_sets` 的物理表。 |
| A-04 | 接受 | `ordinal`（0 起）+ `endpoint_role` + 自引用 CHECK + “个人关系端点 FK 指向 `unique_propositions(id)`”可直接断言嵌套关系与 S/A 方向；删除 `relations.endpoints/expression` 后，场景断言改为查端点行。 | §2 第 20/26 步与 §3 的 DB 断言改为查 `relation_endpoints`/`unique_relation_endpoints`（如 `r2=A(p3,r1)` 断言两行端点：`p3` 为 SOURCE、`child_relation_id` 指向 `r1` 且 `endpoint_role=TARGET`）；不再断言 JSON 端点列。 |
| A-05 | **有条件接受** | 接受任务 9 态/文书 11 态与投影规则；**条件**：`RELATION_ADJUDICATION_OPENED` 必须与“首次保存草稿或提交”处于**同一事务**，首次提交若 409/422 回滚则文书保持 `PENDING_RELATION_ADJUDICATION`（不得停在无草稿的 `RELATION_ADJUDICATING`）；且 `getRelationWorkspace`、`assertCanAdjudicate`、`submitRelationAdjudication` 的状态前置必须**同时接受** `PENDING_RELATION_ADJUDICATION` 与 `RELATION_ADJUDICATING`（否则“先打开、后提交”或“失败后重试”会误报状态不符）。 | §2 前置、第 14/24 步与失败分支表按此写死；§3 TC-UC12-02/03/15 断言 `docStatus` 在首次草稿后由 `PENDING_RELATION_ADJUDICATION(version 7)` → `RELATION_ADJUDICATING(version 8)`，失败场景回滚保持 `PENDING`（version 7）。 |
| A-06 | **有条件接受** | 接受阻断集合 `{PENDING_RELABEL, PENDING_TIE, PENDING_EXPERT}`、`PENDING_REMAP` 不阻断、`relations.status/status_reason` 与 `active_dedup_key`；**条件**：把 “`PENDING_TIE` 或统一名 `PENDING_ADJUDICATION`” **固定为 `PENDING_TIE`**（`relations.status ENUM('ACTIVE','PENDING_RELABEL','PENDING_TIE')`），并明确分工：J/M 并存**提交时未选** → 422 `VALIDATION_JM_AMBIGUOUS`（不落库）；**修订唯一命题集后重算键**同键不可归并/J/M 并存 → `relations.status='PENDING_TIE'`（已落库，进入阻断清单）。 | §3 TC-UC12-07（阻断清单含 `PENDING_TIE`）、TC-UC12-10（422 `VALIDATION_JM_AMBIGUOUS`）、TC-UC12-13（修订后落 `PENDING_RELABEL`/`PENDING_TIE`）三处命名与断言统一为 `PENDING_TIE`。 |
| A-07 | 接受 | 每文书在 UC-12 提交事务内 `SnapshotService.freeze`、`export_snapshots UNIQUE(unique_relation_set_id)`，任务级导出聚合 manifest；`buildFinalSnapshotSource` 与 `freeze` 职责分离可断言。 | §2 第 30–31 步；§3 TC-UC12-03/06/12 断言 `export_snapshots` 恰 1 行且 `unique_relation_set_id='urs-701'`；§4 新增 `TC-UC14-12`（任务含未裁定文书时导出 409）；§5 RID-F5-01/02 接口列。 |
| A-08 | 接受 | 单表 `task_document_members` + `UNIQUE(task_document_id,user_id)` + `adjudicator_slot` 限 1 名裁定人，使 TC-UC12-08/09 的 403 与结构约束可同时断言；需在文中注明 `PermissionService.assertCanAdjudicate` 的**实现**位于 `task.AccessPort`（组合 `kernel/identity` 账号级策略），以免违反 A-01 的 kernel 不依赖 task。 | §2 参与者 `PERM as PermissionService(实现: task.AccessPort)`、第 3/13/22 步；§3 TC-UC12-08/09 断言 `task_document_members`/审计；§5 RID-F2-08 用 `AssignmentPolicy.checkExclusive`。 |
| A-09 | 接受 | `guideline_relation_types` 驱动类型白名单（S/A/J/M/I、`ordered/min_arity/max_arity`）使 `VALIDATION_RELATION_TYPE_NOT_ALLOWED` 可测；v1.2 默认版本在夹具中显式固定。 | §2/§3 夹具 `guideline_version_id=2(version:'v1.2')`；TC-UC12-18 非法类型断言；§5 RID-F1-09 接口列。 |
| A-10 | 接受 | 规则对象归共享 `domain/`，F3 提示/F4 硬校验以 `stage` 切档、`RelationValidator.validate` 为薄门面，避免我在 Round 1 把规则放 `adjudication.domain` 造成的复用环。 | §2 参与者 `domain.relation.RelationValidator`、`domain.diagram.DiagramConsistencyChecker`；调用签名写 `validate({relations, propositions, guideline, stage:'F4', mode:'SUBMIT'})`；§5 模块列写 `domain/relation`、`domain/diagram`。 |
| A-11 | 接受 | 谓词①–⑤可一句一句变成 `DiagramCheckReport.checks[]`，`declare_no_relation` 豁免让 UC-12 6b 与 BR-56 不再互斥；BR-87 错误码只由 `DiagramConsistencyChecker` 发出。 | §3 TC-UC12-04（①）、TC-UC12-05（③④）、TC-UC12-06（⑤）断言 `checks:[{id:'BR-56.PROP_NODE_COUNT'|'BR-56.NO_ISOLATED'|'BR-56.EDGE_MATCH'|'BR-87.ROLE_GRAPH'}]`、`isolated[]`、`consistent`；`VALIDATION_ROLE_GRAPH_INVALID` 只来自 422 角色图分支。 |
| A-12 | 接受 | 独立 `expert_referrals` 的状态机（`PENDING/SUSPENDED/RESOLVED/WITHDRAWN`）使“待回填阻断、超时只挂起、回填后放行”可逐条断言且不建专家账号。 | §2 第 19 步专家分支；§3 TC-UC12-11；§4 新增 `TC-UC13-01..04`；§5 RID-F4-10 接口列写 `ExpertReferralService.createOrBackfill/withdraw`。 |
| A-13 | 接受 | 独立 `idempotency_records(scope, scope_key, idem_key, request_hash, result_json)` + `UNIQUE(scope,scope_key,idem_key)` 解决 Round 2 指出的“缺请求指纹”；成功同事务写、失败回滚不留记录，使 TC-UC12-12 三态（新建/同 hash 重放/异 hash 409）可判。 | §2 第 23/33 步用 `IdempotencyStore.find/save`（`scope='RELATION_ADJUDICATION'`、`scope_key=String(taskDocumentId)`）；§3 TC-UC12-12 断言 `idempotency_records.request_hash` 与行数；失败场景断言该表 0 行。 |
| A-14 | 接受 | 成功统一 HTTP 200 + `code:0`、`data.replayed` 区分新建/重放；失败 `code=HTTP`、`bizCode` 稳定字符串；不再用 201，恰好兼容现有前端 `code===0` 成功判定（`REPO/frontend/index.html` axios 拦截语义）。 | §3 所有响应列写 `HTTP 200/code 0` 或 `HTTP 4xx/code 4xx/bizCode`；§2 失败分支表不留 201。 |
| A-15 | 接受 | 10% 主输入移到 UC-11 命题裁定工作台（D2 下 UC-12 各关系版本共享同一唯一命题集，命题边界/标签无差异，Round 2 O-15 已举证），UC-12 只留关系结构子指标可选提示且不进 `RelationValidator`。 | §2 `getRelationWorkspace(opts?)` 中 `includeGranularityHint` 只表示关系结构提示；§3/§4 不把 10% 列为 UC-12 验收项；§5 不映射 RID 到 10%（附录 C TBD-02）。 |
| A-16 | 接受 | 旧 `POST /tasks/:id/adjudicate` P2 起 410 `GONE_USE_PHASED_ADJUDICATION`，从源头切断旧 `finalVersion.js` 的单版本静默 copy/非幂等/静默忽略重标行为，比兼容适配更利于“处理正确”的判定。 | §3 TC-UC12-16 备注旧路径已 410（不作为新流程断言对象）；§6 回归基线引用迁移对账脚本。 |
| A-17 | 接受 | R3 签名为唯一对外注册表；撤回我在 Round 2 S-1 提出的改名，恢复 `getRelationWorkspace/saveRelationDecisions/submitRelationAdjudication` 等基线名，资源统一 `(taskId, documentId)`、服务返回 `taskDocumentId`；三处逐字一致。 | §2 全部方法名按 A-17；§3 请求列写 `taskId=88, documentId=500`，响应/断言写 `taskDocumentId=42`；§4 注册表备注中声明“方法名以 A-17 注册表为准”。 |
| A-18 | 接受 | TC 注册表由 R4 维护：本文件 §4 给出 `TC-UC12-01..18` 及关联 UC-07/08/10/11/13/14 条目，并与 `HW/需求/_src/03_功能需求_F4-F6.md:32-38`、`HW/00_作业总览与修订方案.md:262`、`HW/用例/06_追溯矩阵.md:150-153` 给重排对照；联动修改清单引用 R1/R2 Round 3 合并结果。 | §4 全部（4.1–4.4）；§5 按新 TC 编号；§6 红线第 4 条检查联动清单是否成节落地。 |

---

## 2. UC-12 协作步骤定稿（评分项 5 正文）

### 2.1 前置状态与数据夹具（按 A-05 状态机 / A-17 资源标识）

| 项 | 夹具（TC-UC12-02/03 公共基线；其余场景只列差异，见 §3） |
|---|---|
| 任务/文书标识 | `taskId=88`、`documentId=500`（数据池 `documents.id`）；服务定位 `task_documents.id = taskDocumentId = 42`；资源命名统一 `(taskId, documentId)`，服务内部与响应均返回 `taskDocumentId`。 |
| 状态（A-05） | 任务 9 态 / 文书 11 态；UC-12 前置：`task_documents.status ∈ {PENDING_RELATION_ADJUDICATION, RELATION_ADJUDICATING}`（ARB:A-05 前置写为“待关系裁定或裁定中”）。基线行：`task_documents{id:42, task_id:88, document_id:500, status:'PENDING_RELATION_ADJUDICATION', version:7, snapshot_id:NULL}`；`tasks.status='PENDING_RELATION_ADJUDICATION'`（单文书投影）。 |
| 指南 | `guideline_version_id=2`（`guideline_versions.version_no='v1.2'`，`status='PUBLISHED'`）；`guideline_relation_types`：S(ordered=1,2..2)、A(ordered=1,2..2)、J(2..N)、M(2..2)、I(2..N) 均启用（S/A 方向按 A-04：SOURCE=支持/反对者，TARGET=被支持/被反对的结论/主张）。 |
| 成员/角色（A-08） | `task_document_members`：`(42,u11,'ANNOTATOR')`、`(42,u12,'ANNOTATOR')`、`(42,u21,'ADJUDICATOR')`；`UNIQUE(task_document_id,user_id)` 成立，`adjudicator_slot` 仅 u21 一条；u21 的 `users.roles` 含 `adjudicator`，u21 非本文书任何 `annotation_versions.annotator_id`。 |
| 唯一命题集（A-02/A-03） | `unique_proposition_sets{id:3, task_document_id:42, revision_no:1, status:'FORMED', formed_flag:1}`；`unique_propositions` p1..p5（`start_index < end_index`，UTF-16 码元闭开区间，`source_text.slice(start,end) === text`，全部位于裁判理由区间 `[reason_start, reason_end)` 内，互不重叠）。 |
| 关系版本（D2/A-04） | `annotation_versions(stage='RELATION', status='SUBMITTED')`：`av#31`（u11，`version_no=1`，`unique_proposition_set_id=3`）含 `r1=S(p1,p2)`、`r2=A(p3,r1)`（**嵌套关系节点作端点**）、`r3=J(p2,p4,p5)`；`av#32`（u12，`version_no=1`）含 `r1=S(p1,p2)`、`r2=A(p3,r1)`（无 r3）。`relations.status='ACTIVE'`；`relation_endpoints` 按 A-04：`ordinal` 0 起、`endpoint_type`、`endpoint_role`（S/A 为 SOURCE/TARGET，J/M/I 为 MEMBER）、嵌套子关系与父关系同版本由 owner 列 + 复合 FK 约束。夹具经 `DiagramConsistencyChecker.deriveRoles` 预检：关系集非空、无孤立命题、角色图唯一根无环（根为 p2 所在支撑结构，具体推导定义由 `domain/diagram` 定稿给出）。 |
| 裁定会话/草稿 | 基线 A：`adjudications` 无行（工作台刚打开）、`adjudication_items` 0 行；基线 B（草稿后）：`adjudications{id:55, task_document_id:42, stage:'RELATION', round_no:1, adjudicator_id:u21, status:'DRAFT', version:1}` + `adjudication_items` 3 行（r1/r2 为 `AUTO_PASS`，r3 为 `ADOPT(av#31, reason≥10 字)`）。 |
| 阻断/告警（A-06） | `relations.status` 全 `'ACTIVE'`；`expert_referrals` 0 行；`proposition_mappings` 全 `MAPPED`（基线）；对照夹具可放 1 行 `PENDING_REMAP`（验证**不进入**阻断清单，仅出现在 `warnings[]`）。 |
| 其他 | `diagram_layouts` 无（由服务端 `findOrCompute` 生成）；`export_snapshots` 0；`idempotency_records` 0；`audit_logs` 以“本场景前计数”为基线；`exports` 0。 |

### 2.2 对象级协作步骤（编号 1–37；事务 T1/T2、锁、返回、失败分支）

**阶段 A：打开工作台（只读，无事务写；A-05：不改状态）**

1. 裁定人员 u21 在前端工作台打开文书 `(taskId=88, documentId=500)`；前端发 `GET /api/v1/tasks/88/documents/500/relation-adjudication/workspace?includeGranularityHint=false`。
2. `AdjudicationController` 从会话取 `operatorId=u21`（不取 body），调 `AdjudicationService.getRelationWorkspace(88, 500, u21, opts?)`。
3. 服务经 `PermissionService.assertCanAdjudicate({userId:u21, taskId:88, documentId:500, stage:'RELATION'})`（对外名不变；实现位于 `task.AccessPort`，组合 `kernel/identity` 账号级策略 + `task_document_members` 成员/独立性）→ 拒绝则 `AuditService.recordDeniedOutsideTx(pool, {eventType:'ACCESS_DENIED', action:'relation.adjudication.access_denied', result:'DENIED', …})`，返回 403 `FORBIDDEN_NOT_MEMBER` / `FORBIDDEN_NOT_ADJUDICATOR` / `FORBIDDEN_INDEPENDENCE`，结束。
4. 服务读 `task_documents`（`task_id=88 AND document_id=500`）→ `taskDocumentId=42, status=PENDING_RELATION_ADJUDICATION, version=7`；状态不在 `{PENDING_RELATION_ADJUDICATION, RELATION_ADJUDICATING}` → 409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`（`data{actualStatus, allowedStatuses}`）。
5. 服务读 `unique_proposition_sets`（当前 `status='FORMED'`, `revision_no=1`）与 `unique_propositions` p1..p5；未形成/不存在 → 409 `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`（`data{taskDocumentId:42, requiredUseCase:'UC-11'}`，对应 UC-12 1a）。
6. 服务只读加载并排列：`annotation_versions(stage='RELATION', status='SUBMITTED')` + `relations` + `relation_endpoints`（含嵌套子关系引用与图示布局，必要时由 `diagram_layouts` 的 `findOrCompute` 生成只读布局）；单版本→`singleVersionFlag=true`、`columns.length=1`；未提交/缺失版本列为 `disabled=true, disabledReason` 且不进入集合（RID-F4-11）；另一条查询取 `proposition_mappings(PENDING_REMAP)` 仅放 `warnings[]`（不阻断）。
7. 服务调 `PendingBlockChecker.collect(conn, 42, {stage:'RELATION'})` → `blockingItems[]`（来源：`relations.status IN ('PENDING_RELABEL','PENDING_TIE')`；`expert_referrals.status IN ('PENDING','SUSPENDED')`）；进入时**只展示不拒绝**（拒绝在步骤 25）。
8. 返回 `RelationWorkspaceVO{taskId:88, taskDocumentId:42, docStatus:'PENDING_RELATION_ADJUDICATION', docVersion:7, adjudicationId:null, editable:true, guidelineVersion:'v1.2', uniquePropositionSet:{id:3, revisionNo:1, status:'FORMED', propositions:[p1..p5]}, columns:[av#31, av#32], singleVersionFlag:false, blockingItems:[], warnings:[], relations（只读展示）}`；Controller 回 HTTP 200 `{code:0, bizCode:'OK', message:'ok', data:…, traceId}`；前端渲染并排版本 + 图示。

**阶段 B：逐条裁定、保存草稿（事务 T1；首个写操作触发 `RELATION_ADJUDICATION_OPENED`）**

9. u21 逐条给出裁定动作（`items[]`：`targetKey` + `action ∈ {ADOPT, REJECT, NEW, MERGE, AUTO_PASS}`；`ADOPT` 带 `adoptedVersionId`，`NEW/MERGE` 带类型与端点，非 `AUTO_PASS` 动作必须填 `reason`，去空白后 ≥10 字；多版本一致的候选关系由系统预置 `AUTO_PASS`，人工不得改写）。
10. 前端发 `PUT /api/v1/tasks/88/documents/500/relation-adjudication/draft`，body `{baseVersion: 0, items:[…], declareNoRelation:false, noRelationReason:null, basedOnVersionIds:[31,32]}`（`baseVersion`：尚无草稿时为 `0`，有草稿时为 `adjudications.version`）。
11. Controller 调 `AdjudicationService.saveRelationDecisions(88, 500, u21, {baseVersion, items, …})`。
12. 服务进入 `withTransaction(pool, fn)` → **BEGIN 事务 T1**；回调返回 `!ok` 或抛错一律 `ROLLBACK`（A-13）。
13. T1 内：`PermissionService.assertCanAdjudicate(...)` 复检（403 同上，防会话期间改派）；`SELECT … FOR UPDATE` 锁 `task_documents` 行（`taskDocumentId=42`；锁顺序固定“文档行 → 裁定行 → 幂等记录”，防死锁）。
14. T1 内校验并写草稿：`baseVersion` 若与已有 `adjudications.version` 不符（基线 `0` vs 无行→相符）→ 409 `CONFLICT_VERSION_STALE`；`basedOnVersionIds` 与当前已提交集合 `[31,32]` 不一致 → 409 `CONFLICT_NEW_VERSION_ARRIVED`；`upsertDraft` 写 `adjudications{status:'DRAFT', stage:'RELATION', round_no:1, adjudicator_id:u21, version:1, based_on_version_ids:[31,32]}` 与 `adjudication_items`（整体替换：清旧项后插入 N 行）。
15. T1 内：若文档当前 `status='PENDING_RELATION_ADJUDICATION'` → `WorkflowPort.apply(tx, 42, 'RELATION_ADJUDICATION_OPENED', u21)` → 返回 `{docStatus:'RELATION_ADJUDICATING', taskStatus:'PENDING_RELATION_ADJUDICATION'（投影：关系裁定中含于待关系裁定）, docVersion:8}`；若已是 `RELATION_ADJUDICATING` 则不再发事件（已迁移）。
16. **COMMIT T1**（失败/校验不过：ROLLBACK，文档状态与版本保持不变；拒绝类记 `AuditService.recordDeniedOutsideTx(... result:'FAILED'|'DENIED')`）。
17. 返回 `DraftSaveVO{adjudicationId:55, status:'DRAFT', version:1, docStatus:'RELATION_ADJUDICATING', docVersion:8, savedItems:3}` → HTTP 200 `{code:0, bizCode:'OK', data:…}`。草稿保存**不写 `idempotency_records`**（A-13：幂等键仅提交/导出等定案写操作）。
18. 前端可按步骤 2 重新拉取工作台（此时 `docStatus:'RELATION_ADJUDICATING'`, `adjudicationId:55`, `editable:true`，并取回服务端 `findOrCompute` 生成的图示布局供 u21 复核）。

**阶段 B′（可选扩展 UC-13）：专家裁决**

19. 若 u21 对某条关系无法给出最终判断：前端 `POST /api/v1/tasks/88/documents/500/expert-referrals`，body `{op:'CREATE', targetKey:'J|p2|p4|p5', disputePoint:'…', question:'…'}` → Controller 调 `ExpertReferralService.createOrBackfill(88, 500, u21, cmd)`（独立短事务）：校验 `tasks.expert_referral_enabled=1`（否则 409 `CONFLICT_EXPERT_REFERRAL_DISABLED`），写 `expert_referrals{status:'PENDING', deadline_at: now+expert_backfill_days, created_by:u21}`（`adjudication_items` 以引用关联）→ 审计 `AuditService.record(tx, {eventType:'EXPERT_BACKFILL', action:'expert.request.submit', result:'SUCCESS'})` → 返回 200 `{code:0, data:{referralId:'er-71', status:'PENDING', deadlineAt}}`；`tasks`/`task_documents` 状态不变。回填/撤回走同接口 `op:'BACKFILL'`（写 `status:'RESOLVED'`, `conclusion`, `attachment_path`, `resolved_by`, `resolved_at`；审计 eventType `EXPERT_BACKFILL`）或 `op:'WITHDRAW'`（`status:'WITHDRAWN'`）；超时定时任务只把 `status` 置 `SUSPENDED`（不自动流转）。

**阶段 C：提交关系裁定（唯一长事务 T2；成功即冻结、转已裁定、留幂等与审计）**

20. u21 点击提交；前端 `POST /api/v1/tasks/88/documents/500/relation-adjudication/submit`，Headers `Idempotency-Key: K1`（≤64 字符），body `{baseVersion:1, basedOnVersionIds:[31,32], items:[…], declareNoRelation:false, noRelationReason:null}`。
21. Controller 调 `AdjudicationService.submitRelationAdjudication(88, 500, u21, cmd)`（`cmd` 含 `baseVersion/basedOnVersionIds/items/declareNoRelation/noRelationReason/idempotencyKey`，`operatorId` 仅来自会话）。`Idempotency-Key` 缺失或长度 >64 → 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`（未开事务）。
22. 服务进入 `withTransaction(pool, fn)` → **BEGIN 事务 T2**；`SELECT … FOR UPDATE` 锁 `task_documents` 行（`taskDocumentId=42`）→ 读 `status/version/task_id/document_id`；`PermissionService.assertCanAdjudicate(...)` 事务内复检（**只校验身份/成员/独立性，不判状态**——状态守卫在幂等检查之后，保证“网络重试同 key”不被已裁定状态误挡）；403 同上。
23. 服务调 `IdempotencyStore.find(tx, {scope:'RELATION_ADJUDICATION', scopeKey:String(42), idemKey:'K1'})`，计算 `request_hash = sha256(canonical({taskId:88, documentId:500, operatorId:'u21', baseVersion:1, basedOnVersionIds:[31,32], items, declareNoRelation, noRelationReason}))`：
    - **命中且 `request_hash` 相同** → 结束只读检查（不写业务表/审计），返回 200 `{code:0, bizCode:'RELATION_SET_FORMED', data:{…首次 result_json, replayed:true}}`；
    - **命中且 `request_hash` 不同** → ROLLBACK + `recordDeniedOutsideTx(... result:'DENIED')` → 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`（`data{idempotencyKey:'K1'}`）；
    - **未命中** → 继续步骤 24。并发同 key 时第二事务阻塞在步骤 22 的行锁上，获锁后于此处命中“同 hash”分支，从而只写一次；若唯一键冲突（`UNIQUE(scope,scope_key,idem_key)`）则回读记录按同规则处理。
24. 状态/版本守卫：① `doc.status ∉ {PENDING_RELATION_ADJUDICATION, RELATION_ADJUDICATING}`（如已 `ADJUDICATED` 且非重放）→ 409 `CONFLICT_STATE_DOCUMENT_LOCKED` / `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`；② 当前 `adjudications`（若存在）`version !== cmd.baseVersion` 或 `task_documents.version` 与草稿保存时不一致 → 409 `CONFLICT_VERSION_STALE`（`data{baseVersion, currentVersion}`）；③ 当前已提交关系版本集合 ≠ `cmd.basedOnVersionIds`（仅未开草稿直接提交时可能发生）→ 409 `CONFLICT_NEW_VERSION_ARRIVED`（`data{expectedVersionIds, actualVersionIds}`）。任一不通过 → ROLLBACK + `recordDeniedOutsideTx(... DENIED/FAILED)`。
25. 服务调 `PendingBlockChecker.collect(tx, 42, {stage:'RELATION'})`：`blockingItems = [relations(status IN ('PENDING_RELABEL','PENDING_TIE')) + expert_referrals(status IN ('PENDING','SUSPENDED'))]`（`proposition_mappings.PENDING_REMAP` **不计入**，仅进 `warnings[]`）。非空 → ROLLBACK + `recordDeniedOutsideTx({eventType:'RELATION_ADJUDICATION', action:'relation.adjudication.blocked', result:'REJECTED', payload:{blockingItems}})` → 409 `CONFLICT_PENDING_ITEMS`（`data{blockingItems:[{kind:'PENDING_RELABEL'|'PENDING_TIE'|'PENDING_EXPERT', relationId, relationCode?, referralId?, reason}], counts:{…}, warnings:[PENDING_REMAP…]}`）；`idempotency_records` 不写，允许修正后同 key 重试。
26. 服务读提交期数据：`annotation_versions(stage='RELATION', status='SUBMITTED')` + `relations` + `relation_endpoints` + 当前 `unique_proposition_sets/unique_propositions` + `guideline_relation_types`（校验类型/有序/元数白名单）。
27. 服务调 `RelationValidator.validate({relations: draftRelations(from items+versions), propositions: uniqueProps, guideline, stage:'F4', mode:'SUBMIT', options:{reasonMinLen:10, requireAllItems:true}})` → `ValidationReport{ok, issues[], normalizedRelations[]}`：检查 ①条目全覆盖（`VALIDATION_ITEMS_INCOMPLETE`）；②非 `AUTO_PASS` 条目理由去空白 ≥10 字（`VALIDATION_REASON_TOO_SHORT`）；③类型∈指南（`VALIDATION_RELATION_TYPE_NOT_ALLOWED`）；④端点存在且同属 `unique_proposition_set_id=3`、S/A 恰 2、J/M/I≥2、无自引用、嵌套括号/环/深度 ≤5（`VALIDATION_NESTING_INCONSISTENT`）；⑤判重键 `RelationKeyPolicy`（`VALIDATION_DUPLICATE_RELATION_KEY`）；⑥`detectJmConflicts`（同一无序端点集同时存在 J 与 M 且未选 → `VALIDATION_JM_AMBIGUOUS`，`data{endpointSet, candidates:['J','M']}`）；⑦空关系：`normalizedRelations.length===0` 且 `declareNoRelation!==true` → `VALIDATION_EMPTY_RELATION_NOT_DECLARED`；声明为真但 `noRelationReason` 去空白 <10 字 → `VALIDATION_REASON_TOO_SHORT`。`!ok` → ROLLBACK + `recordDeniedOutsideTx(FAILED)` → 422 `{code:422, bizCode: firstIssue.code, data:{issues:[…]}}`（BR-87 角色类错误码不在此发，见步骤 29）。
28. 服务调 `AnnotationResultPort.commitUniqueRelationSet(tx, {taskId:88, taskDocumentId:42, adjudicatorId:u21, roundNo:1, basedOnVersionIds:[31,32], relations: report.normalizedRelations, items, declareNoRelation, noRelationReason})`（`annotation` 内部执行 `FinalSetBuilder.buildUniqueRelationSet(tx, cmd)`）：写 `unique_relation_sets{status:'FORMED', formed_flag:1, declare_no_relation, no_relation_reason, based_on_version_ids}`（旧集在需要时置 `SUPERSEDED`，本基线无旧集）→ `unique_relations{rel_code, type_code, verified…, dedup_key}` → `unique_relation_endpoints{ordinal, endpoint_type, proposition_id/child_relation_id, endpoint_role}`；返回 `UniqRelSetPO{id:'urs-701', relCodes:['r1','r2','r1']}`。随后服务写本模块表：`adjudications{id:55, status:'SUBMITTED', unique_relation_set_id:'urs-701', version:2, submitted_at, declare_no_relation:false}` + `adjudication_items`（每项 `target_key/action/reason/adopted_version_id/relation_ref`）。
29. 服务取/算布局并调 `DiagramConsistencyChecker.check({relations: uniqueRelations, propositions: uniqueProps, layout, stage:'F4', declareNoRelation})`（布局由 `diagram_layouts` 的 `findOrCompute(..., 'UNIQUE_RELATION_SET', 'urs-701', …)` 生成；内部调 `DiagramConsistencyChecker.deriveRoles(relations)`）→ `DiagramCheckReport{consistent, propositionNodeCount, relationNodeCount, edgeCount, isolated[], dangling[], missingEdges[], roleGraph:{roots,cycles}, checks:[{id:'BR-56.PROP_NODE_COUNT'|'BR-56.REL_NODE_COUNT'|'BR-56.EDGE_MATCH'|'BR-56.NO_ISOLATED'|'BR-87.ROLE_GRAPH', passed}], diagramHash}`：按 A-11 谓词①命题图元数=唯一命题数（5）；②关系图元数=唯一关系条数（3）；③边与端点一一对应无悬空；④关系非空时无孤立命题节点且角色图唯一根无环；⑤`declareNoRelation=true` 豁免④，仍校验①②③。`!consistent` → ROLLBACK + `recordDeniedOutsideTx({… result:'FAILED', payload:{bizCode, checks}})` → 422：一般不一致 `bizCode:'VALIDATION_DIAGRAM_INCONSISTENT'`（`data{consistent:false, propositionNodeCount, relationNodeCount, edgeCount, isolated, dangling, missingEdges, failedChecks}`）；仅 BR-87 角色图失败 `bizCode:'VALIDATION_ROLE_GRAPH_INVALID'`（`data{roleGraph:{roots,cycles}}`）。通过则写 `diagram_layouts`（owner=`UNIQUE_RELATION_SET:urs-701`, `layout_json`, `content_hash=diagramHash`）。
30. 服务调 `AnnotationResultPort.buildFinalSnapshotSource(tx, {taskId:88, taskDocumentId:42, uniquePropositionSetId:3, uniqueRelationSetId:'urs-701', adjudicationId:55, guidelineVersionId:2, diagramLayout, diagramHash, frozenBy:u21})` → `SnapshotSource{guidelineVersion:'v1.2', document{…}, uniquePropositions[p1..p5], uniqueRelations[r1..r3, endpoints(ordinal/role/id/code), depth], propositionRoles, diagramLayout, relationMatrix, schemaVersion}`。
31. 服务调 `SnapshotService.freeze(tx, source)`（`kernel/snapshot`）：写 `export_snapshots{task_id:88, task_document_id:42, unique_relation_set_id:'urs-701'（UNIQUE）, snapshot_json, content_hash:sha256(canonical(source)), frozen_by:u21, frozen_at}` → 返回 `{snapshotId:'snap-901', reused:false}`。
32. 服务调 `WorkflowPort.apply(tx, 42, 'RELATION_ADJUDICATION_SUBMITTED', u21)`：`UPDATE task_documents SET status='ADJUDICATED', version=version+1 WHERE id=42 AND version=8`（0 行→抛 `CONFLICT_VERSION_STALE`）；同事务 `rollup` `tasks.status`（单文书→`ADJUDICATED`）→ 返回 `{docStatus:'ADJUDICATED', taskStatus:'ADJUDICATED', taskDocumentId:42, docVersion:9}`。
33. 服务调 `IdempotencyStore.save(tx, {scope:'RELATION_ADJUDICATION', scopeKey:'42', idemKey:'K1', requestHash, resultJson:{taskId:88, taskDocumentId:42, uniqueRelationSetId:'urs-701', snapshotId:'snap-901', relationCount:3, docStatus:'ADJUDICATED', taskStatus:'ADJUDICATED', docVersion:9, replayed:false, adjudicatedAt}})`。
34. 服务调 `AuditService.record(tx, {eventType:'RELATION_ADJUDICATION', action:'relation.adjudication.submit', operatorId:u21, taskId:88, taskDocumentId:42, entityType:'unique_relation_set', entityId:'urs-701', before:{docStatus:'RELATION_ADJUDICATING', docVersion:8}, after:{docStatus:'ADJUDICATED', taskStatus:'ADJUDICATED', docVersion:9, relationCount:3, snapshotId:'snap-901'}, result:'SUCCESS', traceId})`。
35. **COMMIT T2**（步骤 24–34 任一失败：ROLLBACK；随后 `AuditService.recordDeniedOutsideTx` 记录 `result='FAILED'|'DENIED'`）。
36. 返回 `RelationAdjudicationResultVO{ok:true, taskId:88, taskDocumentId:42, uniqueRelationSetId:'urs-701', snapshotId:'snap-901', relationCount:3, docStatus:'ADJUDICATED', taskStatus:'ADJUDICATED', docVersion:9, replayed:false, adjudicatedAt}` → Controller 回 HTTP 200 `{code:0, bizCode:'RELATION_SET_FORMED', message:'ok', data:…, traceId}`。
37. 后续：任何写接口（`saveRelationDecisions`/`submitRelationAdjudication`/专家写）在步骤 24 被 409 `CONFLICT_STATE_DOCUMENT_LOCKED`（同 key 同 hash 的重放除外，由步骤 23 先命中返回 200 `replayed:true`）；`getRelationWorkspace` 对已裁定文书返回 200 `editable:false`（只读快照视图）；任务全部文书 `ADJUDICATED` 后 UC-14 导出用 `SnapshotService.loadByUniqueRelationSet(conn,'urs-701')` 聚合 `snapshot_ids` 写入 `exports.manifest_json`，部分文书未裁定 → 409（A-07）。

### 2.3 失败分支速查（与 §3 场景对应）

| 失败分支 | 触发步骤 | HTTP / code | bizCode（A-14） | data 关键字段 | 事务/DB 效果 |
|---|---|---|---|---|---|
| 非成员/无裁定角色/兼任 | 3、13、22 | 403 / 403 | `FORBIDDEN_NOT_MEMBER` / `FORBIDDEN_NOT_ADJUDICATOR` / `FORBIDDEN_INDEPENDENCE` | `{taskDocumentId, reason}` | 0 业务写入；`audit_logs` +1 `ACCESS_DENIED`, `result='DENIED'` |
| 唯一命题集未形成 | 5、22 后 | 409 / 409 | `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED` | `{taskDocumentId:42, requiredUseCase:'UC-11'}` | 0 写入 |
| 状态不符（含已裁定后写新 key） | 4、24 | 409 / 409 | `CONFLICT_STATE_NOT_RELATION_ADJUDICATING` / `CONFLICT_STATE_DOCUMENT_LOCKED` | `{actualStatus, allowedStatuses}` / `{docStatus:'ADJUDICATED', editable:false}` | 0 写入（或仅 DENIED 审计） |
| 乐观锁/版本过期/新版本到达 | 14、24、32 | 409 / 409 | `CONFLICT_VERSION_STALE` / `CONFLICT_NEW_VERSION_ARRIVED` | `{baseVersion, currentVersion}` / `{expectedVersionIds, actualVersionIds}` | ROLLBACK；`idempotency_records` 0 行 |
| 幂等异内容/缺 key | 21、23 | 409 / 422 | `CONFLICT_IDEMPOTENCY_KEY_REUSED` / `VALIDATION_IDEMPOTENCY_KEY_REQUIRED` | `{idempotencyKey}` / `{requiredHeader:'Idempotency-Key', maxLength:64}` | 0 业务写入；失败审计 1 行 |
| 待重标/待裁/待回填未清零 | 25 | 409 / 409 | `CONFLICT_PENDING_ITEMS` | `{blockingItems:[{kind:'PENDING_RELABEL'|'PENDING_TIE'|'PENDING_EXPERT', relationId?, relationCode?, referralId?, reason?}], counts, warnings:[PENDING_REMAP…]}` | ROLLBACK；`audit_logs` +1 `RELATION_ADJUDICATION result='REJECTED'`；不写幂等记录 |
| 内容规则校验失败（条目/理由/类型/嵌套/判重/JM/空关系未声明） | 27 | 422 / 422 | `VALIDATION_ITEMS_INCOMPLETE` / `VALIDATION_REASON_TOO_SHORT` / `VALIDATION_RELATION_TYPE_NOT_ALLOWED` / `VALIDATION_NESTING_INCONSISTENT` / `VALIDATION_DUPLICATE_RELATION_KEY` / `VALIDATION_JM_AMBIGUOUS` / `VALIDATION_EMPTY_RELATION_NOT_DECLARED` | `{issues:[{code, targetKey?, relationCode?, endpoint?, minLength?, candidates?, endpointSet?}]}` | ROLLBACK；`audit_logs` +1 `result='FAILED'`；无半成品 `unique_*`/快照 |
| 图示不一致/孤立/角色图 | 29 | 422 / 422 | `VALIDATION_DIAGRAM_INCONSISTENT`（含 `BR-56.*`）/ `VALIDATION_ROLE_GRAPH_INVALID`（仅 `BR-87.*`） | `{consistent:false, propositionNodeCount, relationNodeCount, edgeCount, isolated[], dangling[], missingEdges[], failedChecks[], roleGraph?}` | ROLLBACK（步骤 28 写入的 `unique_*` 一并回滚）；`audit_logs` +1 `result='FAILED'` |
| 迟到关系版本（关系标注人侧） | （annotation 模块） | 409 / 409 | `CONFLICT_STATE_NOT_RELATION_ANNOTATING` | `{actualStatus:'PENDING_RELATION_ADJUDICATION'}` | 不产生 `annotation_versions/relations`；状态不变；审计 +1 DENIED |
| 专家开关关闭/专家待回填/挂起 | 19、25 | 409 / 409 | `CONFLICT_EXPERT_REFERRAL_DISABLED` / `CONFLICT_PENDING_ITEMS(kind=PENDING_EXPERT)` | `{referralId:'er-71', status:'PENDING'|'SUSPENDED', deadlineAt}` | 任务/文书状态不流转；超时仅置 `SUSPENDED` |
| 旧接口 `/tasks/:id/adjudicate` | — | 410 / 410 | `GONE_USE_PHASED_ADJUDICATION` | `{useInstead:'…/relation-adjudication/submit'}` | 不产生任何数据（A-16） |

### 2.4 顺序图（Mermaid `sequenceDiagram`，方法名严格按 A-17；显式标事务边界与失败分支）

```mermaid
sequenceDiagram
    autonumber
    actor U as 裁定人员 u21
    participant FE as 前端工作台 Vue
    participant C as AdjudicationController
    participant S as AdjudicationService
    participant PERM as PermissionService 实现 task.AccessPort
    participant WH as task.WorkflowPort
    participant ARP as annotation.AnnotationResultPort
    participant VAL as domain.relation.RelationValidator
    participant CHK as domain.diagram.DiagramConsistencyChecker
    participant PBC as adjudication.PendingBlockChecker
    participant IDEM as kernel.IdempotencyStore
    participant SNAP as kernel.SnapshotService
    participant AUD as kernel.AuditService
    participant REPO as Repos/DAOs
    U->>FE: 打开 (taskId=88, documentId=500) 工作台
    FE->>C: GET /api/v1/tasks/88/documents/500/relation-adjudication/workspace
    C->>S: getRelationWorkspace(88, 500, u21, opts)
    S->>PERM: assertCanAdjudicate(userId:u21, taskId:88, documentId:500, stage:'RELATION')
    PERM-->>S: AccessDecision
    alt 权限拒绝(非成员/非裁定人/兼任)
        S->>AUD: recordDeniedOutsideTx(ACCESS_DENIED, DENIED)
        S-->>C: err(403, FORBIDDEN_*)
    else 通过
        S->>REPO: 定位 taskDocumentId=42 读 task_documents/unique_proposition_sets(FORMED)
        REPO-->>S: doc(PENDING_RELATION_ADJUDICATION,v7) + ups#3(p1..p5)
        alt 唯一命题集未形成
            S-->>C: err(409, CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED)
        else 已形成
            S->>REPO: 读 annotation_versions(stage=RELATION,SUBMITTED)+relations+relation_endpoints
            REPO-->>S: columns[av#31,av#32]
            S->>PBC: collect(conn, 42, stage:'RELATION')
            PBC-->>S: blockingItems[]
            S-->>C: RelationWorkspaceVO(taskDocumentId=42, docVersion=7, columns, blockingItems, editable=true)
        end
    end
    C-->>FE: workspace 响应 HTTP 200/0/OK 或 403/code:403 或 409/code:409
    U->>FE: 逐条裁定并保存草稿 (r1/r2 AUTO_PASS, r3 ADOPT+理由≥10字)
    FE->>C: PUT .../relation-adjudication/draft {baseVersion:0, basedOnVersionIds:[31,32], items}
    C->>S: saveRelationDecisions(88, 500, u21, {baseVersion, items})
    rect rgb(244, 241, 251)
        Note over S,REPO: 事务 T1 BEGIN ... COMMIT(返回 !ok 或抛错则 ROLLBACK)
        S->>REPO: lockTaskDocument(tx, 42) FOR UPDATE
        S->>PERM: assertCanAdjudicate(复检)
        S->>REPO: 校验 baseVersion/basedOnVersionIds, upsert adjudications(DRAFT,v1)+adjudication_items
        alt doc.status == PENDING_RELATION_ADJUDICATION
            S->>WH: apply(tx, 42, 'RELATION_ADJUDICATION_OPENED', u21)
            WH-->>S: docStatus=RELATION_ADJUDICATING, taskStatus=PENDING_RELATION_ADJUDICATION, docVersion=8
        else 已 RELATION_ADJUDICATING
            Note over S,WH: 不再发 OPENED 事件
        end
        Note over S,REPO: COMMIT T1
    end
    S-->>C: DraftSaveVO(adjudicationId=55, version=1, docStatus=RELATION_ADJUDICATING, docVersion=8)
    C-->>FE: HTTP 200 code:0 bizCode:OK data:DraftSaveVO
    opt 扩展 UC-13 专家裁决 ExpertReferralService.createOrBackfill(88,500,u21,cmd)
        Note over U,AUD: CREATE 写 expert_referrals(PENDING,deadline_at)+审计；提交被 409 CONFLICT_PENDING_ITEMS(PENDING_EXPERT) 阻断；超时只置 SUSPENDED；BACKFILL 写 RESOLVED+EXPERT_BACKFILL 审计；任务状态不流转
    end
    U->>FE: 提交 Idempotency-Key=K1
    FE->>C: POST .../relation-adjudication/submit {baseVersion:1, basedOnVersionIds:[31,32], items, declareNoRelation:false}
    C->>S: submitRelationAdjudication(88, 500, u21, cmd)
    rect rgb(244, 241, 251)
        Note over S,REPO: 事务 T2 BEGIN ... COMMIT/ROLLBACK
        S->>REPO: lockTaskDocument(tx, 42) FOR UPDATE
        REPO-->>S: doc(status=RELATION_ADJUDICATING, version=8)
        S->>PERM: assertCanAdjudicate(仅身份/成员/独立性, 不判状态)
        S->>IDEM: find(scope='RELATION_ADJUDICATION', scopeKey='42', idemKey='K1')
        IDEM-->>S: record 或 none
        alt 命中且 request_hash 相同
            S-->>C: RelationAdjudicationResultVO(result_json, replayed=true)
        else 命中且 request_hash 不同
            S->>AUD: recordDeniedOutsideTx(RELATION_ADJUDICATION, DENIED)
            S-->>C: err(409, CONFLICT_IDEMPOTENCY_KEY_REUSED)
        else 未命中
            S->>S: 守卫 doc.status/version 与 basedOnVersionIds
            S->>PBC: collect(tx, 42, stage:'RELATION')
            PBC-->>S: blockingItems
            alt 守卫不符 或 blockingItems 非空
                S->>AUD: recordDeniedOutsideTx(RELATION_ADJUDICATION, DENIED/REJECTED)
                S-->>C: err(409, CONFLICT_STATE_* 或 CONFLICT_VERSION_STALE 或 CONFLICT_NEW_VERSION_ARRIVED 或 CONFLICT_PENDING_ITEMS)
            else 守卫通过且阻断清零
                S->>REPO: 读已提交关系版本+relations+relation_endpoints+guideline_relation_types
                S->>VAL: validate({relations, propositions, guideline, stage:'F4', mode:'SUBMIT'})
                VAL-->>S: ValidationReport(ok, normalizedRelations) 失败则 422 VALIDATION_*
                S->>ARP: commitUniqueRelationSet(tx, {taskDocumentId:42, adjudicatorId:u21, relations, items, declareNoRelation})
                ARP->>ARP: FinalSetBuilder.buildUniqueRelationSet(tx, cmd) 写 unique_relation_sets/unique_relations/unique_relation_endpoints
                ARP-->>S: UniqRelSetPO(id='urs-701')
                S->>REPO: update adjudications(SUBMITTED,'urs-701',version=2)+adjudication_items
                S->>CHK: check({relations, propositions, layout, stage:'F4', declareNoRelation})
                CHK->>CHK: deriveRoles(relations)
                CHK-->>S: DiagramCheckReport 不一致则 422 VALIDATION_DIAGRAM_INCONSISTENT / VALIDATION_ROLE_GRAPH_INVALID
                S->>ARP: buildFinalSnapshotSource(tx, ctx)
                ARP-->>S: SnapshotSource
                S->>SNAP: freeze(tx, source)
                SNAP->>REPO: insert export_snapshots(unique_relation_set_id='urs-701' UNIQUE)
                SNAP-->>S: snapshotId='snap-901', reused=false
                S->>WH: apply(tx, 42, 'RELATION_ADJUDICATION_SUBMITTED', u21)
                WH->>REPO: UPDATE task_documents SET status='ADJUDICATED', version=9 WHERE version=8 并 rollup tasks.status
                WH-->>S: docStatus=ADJUDICATED, taskStatus=ADJUDICATED, docVersion=9
                S->>IDEM: save(scope='RELATION_ADJUDICATION', scopeKey='42', idemKey='K1', requestHash, resultJson)
                S->>AUD: record(tx, RELATION_ADJUDICATION, action=relation.adjudication.submit, SUCCESS)
                Note over S,REPO: COMMIT T2 (任一失败 ROLLBACK + recordDeniedOutsideTx FAILED)
                S-->>C: RelationAdjudicationResultVO(ok, uniqueRelationSetId='urs-701', snapshotId='snap-901', replayed=false)
            end
        end
    end
    C-->>FE: HTTP 200 code:0 bizCode:RELATION_SET_FORMED data:ResultVO 或 409/422 错误分支
    U->>FE: 同 K1 网络重试或并发双击
    FE->>C: POST .../relation-adjudication/submit 同 K1 同 payload
    C->>S: submitRelationAdjudication(88, 500, u21, cmd)
    S->>IDEM: find(scope='RELATION_ADJUDICATION', scopeKey='42', idemKey='K1')
    IDEM-->>S: record(request_hash 相同)
    S-->>C: RelationAdjudicationResultVO(result_json, replayed=true)
    C-->>FE: HTTP 200 code:0 data{..., replayed:true, uniqueRelationSetId:'urs-701', snapshotId:'snap-901'}
```

---

## 3. 验证场景表定稿（正常 1 + 异常/边界 17；TC 编号与 §4 注册表一致）

### 3.1 场景总表（前置夹具同 §2.1，表中只写差异；“基线”= 3 个基线状态 A/B 见 §2.1）

| TC 编号 | 场景 | 初始数据（状态/角色/表行） | 请求（接口 + bizCode 触发条件） | 预期响应（HTTP / code / bizCode / data 关键字段） | DB 断言（表.字段） | 对应 RID/BR |
|---|---|---|---|---|---|---|
| TC-UC12-01 | ③ 唯一命题集未形成（进入被拒） | doc 42 `PENDING_RELATION_ADJUDICATION` v7；u21 ADJUDICATOR；`unique_proposition_sets` 无 `FORMED` 行（最新为 `SUPERSEDED`/不存在） | `GET …/relation-adjudication/workspace`（必要时再 `POST …/submit`）；触发：`unique_proposition_sets` 当前集 `status != 'FORMED'` | HTTP 409 / code 409 / `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED` / `data{taskDocumentId:42, requiredUseCase:"UC-11"}` | 0 业务写入；`task_documents.status='PENDING_RELATION_ADJUDICATION', version=7` 不变；`unique_relation_sets` 0 行；`audit_logs` 无 `RELATION_ADJUDICATION/result='SUCCESS'` | RID-F4-07；BR-57；A-05 |
| TC-UC12-02 | ② 单版本也走裁定（正常） | 基线但仅 `av#31`（u11，`SUBMITTED`，r1/r2/r3）存在；`av#32` 不存在；doc `PENDING_RELATION_ADJUDICATION` v7；无草稿 | ① `GET workspace` → ② `PUT …/draft {baseVersion:0, basedOnVersionIds:[31], items:[r1 AUTO_PASS, r2 AUTO_PASS, r3 AUTO_PASS], declareNoRelation:false}` → ③ `POST …/submit {baseVersion:1, …}`，`Idempotency-Key: K2`；触发：仅 1 个已提交版本 | ① 200/0/`OK`/`data{columns:[av#31], singleVersionFlag:true, blockingItems:[]}`；② 200/0/`OK`/`data{adjudicationId, version:1, docStatus:"RELATION_ADJUDICATING", docVersion:8}`；③ 200/0/`RELATION_SET_FORMED`/`data{ok:true, taskDocumentId:42, uniqueRelationSetId:"urs-702", snapshotId:"snap-902", relationCount:3, docStatus:"ADJUDICATED", taskStatus:"ADJUDICATED", docVersion:9, replayed:false}` | `task_documents.status='ADJUDICATED', version=9`；`tasks.status='ADJUDICATED'`；`unique_relation_sets` 1 行 `status='FORMED'`；`unique_relations` 3 行；`unique_relation_endpoints` 7 行；`export_snapshots` 1 行 `unique_relation_set_id='urs-702'`；`adjudications.status='SUBMITTED', version=2`；`adjudication_items` 3 行（`action='AUTO_PASS', reason IS NULL`）；`idempotency_records` 1 行；`audit_logs` 1 行 `SUCCESS` | RID-F4-08/11；BR-45/49；ARB:A-05 |
| TC-UC12-03 | ① 正常多版本裁定（含嵌套关系 r2=A(p3,r1)） | 基线 B：doc `RELATION_ADJUDICATING` v8；`adjudications` id55 `DRAFT` v1；`adjudication_items` 3 行；`av#31/av#32` 已提交；u21 为唯一 ADJUDICATOR | `POST …/submit`，`Idempotency-Key: K1`，body `{baseVersion:1, basedOnVersionIds:[31,32], items:[r1 AUTO_PASS, r2 AUTO_PASS, r3 ADOPT(adoptedVersionId:31, reason:"两位标注者对p2、p4、p5是否构成组合存在分歧，依指南J型规则采纳版本31")], declareNoRelation:false}` | HTTP 200 / code 0 / `RELATION_SET_FORMED` / `data{ok:true, taskId:88, taskDocumentId:42, uniqueRelationSetId:"urs-701", snapshotId:"snap-901", relationCount:3, docStatus:"ADJUDICATED", taskStatus:"ADJUDICATED", docVersion:9, replayed:false, adjudicatedAt}` | 见 §3.2 完整细节 | RID-F4-02/03/08/11；BR-44/45/51/52/56 |
| TC-UC12-04 | ④ 图元数不一致 / 边悬空 | doc `RELATION_ADJUDICATING` v8；`adjudications` id55 `DRAFT` v1；`diagram_layouts` 草稿布局（owner=草稿 55）含 **6** 个命题图元，而当前 `unique_propositions` 仅 p1..p5（或草稿项引用已删除的 p6） | `POST …/submit {baseVersion:1,…}`；触发：服务端 `DiagramConsistencyChecker.check` 计算 `propositionNodeCount=5` ≠ 布局 6（`BR-56.PROP_NODE_COUNT=false`）或存在悬空端点（`BR-56.EDGE_MATCH=false`） | HTTP 422 / code 422 / `VALIDATION_DIAGRAM_INCONSISTENT` / `data{consistent:false, propositionNodeCount:5, renderedPropositionNodeCount:6, failedChecks:["BR-56.PROP_NODE_COUNT"], checks:[{id:"BR-56.PROP_NODE_COUNT", passed:false}], isolated:[], dangling:[]}` | ROLLBACK：`unique_relation_sets/unique_relations/unique_relation_endpoints/export_snapshots/idempotency_records` 新增全为 0；`adjudications.status='DRAFT', version=1`；`task_documents.status='RELATION_ADJUDICATING', version=8`；`audit_logs` +1 `event_type='RELATION_ADJUDICATION', result='FAILED'` | RID-F4-07；BR-56；A-11 |
| TC-UC12-05 | ④ 孤立节点 / 无根、多根、成环 | 同 TC-UC12-04 的草稿态；子例 A：items 仅覆盖 r1、r2（丢弃 r3），使 p4、p5 无关系引用；子例 B：items 生成 `A(p1,p2), S(p2,p3), S(p3,p1)`（成环）或仅 `A(p1,p2)`（无根） | `POST …/submit`；触发：A=`BR-56.NO_ISOLATED` 失败；B=`deriveRoles` 得 `roots=[]` 或 `cycles` 非空（`BR-87.ROLE_GRAPH=false`） | A：HTTP 422 / `VALIDATION_DIAGRAM_INCONSISTENT` / `data{consistent:false, isolated:["up-p4","up-p5"], failedChecks:["BR-56.NO_ISOLATED"]}`；B：HTTP 422 / `VALIDATION_ROLE_GRAPH_INVALID` / `data{consistent:false, roleGraph:{roots:[], cycles:[["p1","p2","p3"]]}, failedChecks:["BR-87.ROLE_GRAPH"]}` | 两子例均 ROLLBACK：`unique_*`/`export_snapshots`/`idempotency_records` 0 新增；`adjudications` 仍 DRAFT v1；doc v8；`audit_logs` 各 +1 `FAILED` | RID-F4-07/14；BR-56/87；A-11 |
| TC-UC12-06 | ⑪ 空关系声明与 BR-56 豁免 | 基线同 TC-UC12-02 但 `av#31/av#32` 的 `relations` 均为 0 行（`SUBMITTED`）；`adjudications` id56 `DRAFT` v1，`adjudication_items` 0 行 | ① `POST …/submit {baseVersion:1, declareNoRelation:false}`（K3）→ 未声明；② 同 K3 改 `{declareNoRelation:true, noRelationReason:"两位标注人员均未建立任何关系，经复核原文确无支持、反对、组合、匹配或同一关系"}` | ① HTTP 422 / `VALIDATION_EMPTY_RELATION_NOT_DECLARED` / `data{required:"declareNoRelation=true 且 noRelationReason 去空白≥10 字"}`；② HTTP 200 / code 0 / `RELATION_SET_FORMED` / `data{relationCount:0, declareNoRelation:true, uniqueRelationSetId:"urs-703", snapshotId:"snap-903", docStatus:"ADJUDICATED"}` | ① 0 写入；② `unique_relation_sets` 1 行 `status='FORMED', declare_no_relation=1, no_relation_reason IS NOT NULL`；`unique_relations` 0 行、`unique_relation_endpoints` 0 行；`export_snapshots` 1 行 `snapshot_json.uniqueRelations=[]`、`uniquePropositions` 5 条；`diagram_layouts` `consistent=1`、`isolated=[]`（`BR-56.NO_ISOLATED` `passed` 或 `skipped`）；`idempotency_records` 1 行；`audit_logs` 1 行 `SUCCESS` | RID-F4-07；BR-56 修订文本；UC-12 6b；A-11 |
| TC-UC12-07 | ⑤ 待重标/待裁/待回填未清零 | doc `RELATION_ADJUDICATING` v8；`adjudications` id57 `DRAFT` v1 完整可过；seed：`relations` r-a `status='PENDING_RELABEL', status_reason='BR-82:端点失效'`、r-b `status='PENDING_TIE'`；`expert_referrals` id='er-72' `status='PENDING'`；`proposition_mappings` 1 行 `map_status='PENDING_REMAP'` | `POST …/submit {baseVersion:1, …}`（K4）；触发：`PendingBlockChecker.collect` 返回非空阻断项 | HTTP 409 / code 409 / `CONFLICT_PENDING_ITEMS` / `data{blockingItems:[{kind:"PENDING_RELABEL", relationId, relationCode, reason}, {kind:"PENDING_TIE", relationId, relationCode}, {kind:"PENDING_EXPERT", referralId:"er-72", status:"PENDING"}], counts:{PENDING_RELABEL:1, PENDING_TIE:1, PENDING_EXPERT:1}, warnings:[{kind:"PENDING_REMAP", mapId, note:"不阻断关系裁定，仅追溯/差异度输入"}]}` | ROLLBACK：`unique_*`/`export_snapshots`/`idempotency_records` 0 新增；`adjudications` 仍 `DRAFT` v1；`task_documents` v8；`audit_logs` +1 `event_type='RELATION_ADJUDICATION', action='relation.adjudication.blocked', result='REJECTED'`；清 r-a/r-b/er-72 后同 K4 重试 → 200 `RELATION_SET_FORMED` | RID-F4-12；BR-59/82/84（修订）；A-06 |
| TC-UC12-08 | ⑥ 非成员 / 非裁定人 403 | 基线 A；调用者分别为：u99（无任何成员行、无裁定角色）、u31（`users.roles` 含 `adjudicator` 但 `task_document_members` 无 u31）、u12（`ANNOTATOR` 成员、无裁定角色） | `GET …/workspace` 或 `POST …/submit`，**不携带** `Idempotency-Key` 也先在权限层被拒 | HTTP 403 / code 403 / `FORBIDDEN_NOT_MEMBER`（u99/u31 非成员）或 `FORBIDDEN_NOT_ADJUDICATOR`（u12）/ `data{taskDocumentId:42, reason}` | 0 业务写入；`audit_logs` 每个请求 +1 `event_type='ACCESS_DENIED', action='relation.adjudication.access_denied', operator_id=调用者, result='DENIED'`；doc 不变 | RID-F4-01；RID-G-01；BR-50 |
| TC-UC12-09 | ⑥ 裁定人兼任本文书标注人员（独立性） | 脏/历史夹具：`task_document_members(42,u31,'ADJUDICATOR')`，同时 `annotation_versions` 存在 `annotator_id=u31` 的本文书记录（`stage='RELATION'` 或迁移遗留 `PROPOSITION`） | 以 u31 调 `GET …/workspace` / `POST …/submit`；触发：`assertCanAdjudicate` 查得 u31 为本文书标注人 | HTTP 403 / code 403 / `FORBIDDEN_INDEPENDENCE` / `data{taskDocumentId:42, conflictRole:"ANNOTATOR"}` | 0 业务写入；`audit_logs` +1 `ACCESS_DENIED result='DENIED'`；另见 §4 `TC-UC03-04`：`AssignmentPolicy.checkExclusive` 拒绝并高亮，不再静默跳过/删标注版本（对照 `REPO/server/routes/tasks.js:303-322,586-612`） | RID-F4-01；RID-F2-08；BR-50 |
| TC-UC12-10 | ⑦ J/M 并存未二选一 → 422；选定后通过 | av#31 有 `r3=J(p2,p4,p5)`；av#32 有 `r3'=M(p2,p4,p5)`（同一无序端点集 {p2,p4,p5}）；`adjudications` id58 `DRAFT` v1，其 items 未对 {p2,p4,p5} 作选择 | ① `POST …/submit`（K5）；② 同一 K5 重提，items 增加 `{endpointSet:[p2,p4,p5], action:"ADOPT", adoptedVersionId:32, reason:"…≥10 字"}` | ① HTTP 422 / `VALIDATION_JM_AMBIGUOUS` / `data{endpointSet:["p2","p4","p5"], candidates:["J","M"], targetKey:"p2|p4|p5"}`；② HTTP 200 / code 0 / `RELATION_SET_FORMED` / `data{relationCount:3, uniqueRelationSetId:"urs-704", snapshotId:"snap-904"}` | ① ROLLBACK：`unique_*`/快照/幂等 0 新增；`adjudications` 仍 DRAFT v1；audit +1 FAILED。② `unique_relations` 对端点集 {p2,p4,p5} 恰 1 行 `type_code='M'`（无 J 行）；`adjudication_items` 记录 `ADOPT, adopted_version_id=32, reason`；`unique_relation_endpoints` 3 行 `endpoint_role='MEMBER'` | RID-F4-13；BR-39⑤/83；A-06/A-14 |
| TC-UC12-11 | ⑧ 专家：挂起与回填（含开关关闭） | `tasks{expert_referral_enabled:1, expert_backfill_days:7}`；doc `RELATION_ADJUDICATING` v8；`adjudications` id55 `DRAFT` v1 完整；子例：另一任务 `expert_referral_enabled=0` | ①（开关=0）`POST …/expert-referrals {op:"CREATE", targetKey:"A|p3|r1", disputePoint, question}`；②（开关=1，K6）同接口 `CREATE`；③ `POST …/submit`（K6 或新 key）；④ 超时作业（`deadline_at < now()`）；⑤ `POST …/expert-referrals {op:"BACKFILL", referralId:"er-71", conclusion:"…", attachmentPath:"…"}`；⑥ 再 `POST …/submit` | ① 409/`CONFLICT_EXPERT_REFERRAL_DISABLED`；② 200/0/`OK`/`data{referralId:"er-71", status:"PENDING", deadlineAt}`；③ 409/`CONFLICT_PENDING_ITEMS`（`blockingItems:[{kind:"PENDING_EXPERT", referralId:"er-71", status:"PENDING"}]`）；④ `SUSPENDED` 后再提交仍 409（`status:"SUSPENDED"`）；⑤ 200/0/`OK`/`data{referralId:"er-71", status:"RESOLVED"}`；⑥ 200/0/`RELATION_SET_FORMED`/`data{…, docStatus:"ADJUDICATED"}` | ② `expert_referrals` +1 `status='PENDING', deadline_at≈now+7d, created_by=u21`；`audit_logs` +1 `event_type='EXPERT_BACKFILL', action='expert.request.submit', result='SUCCESS'`；③ 0 写入 + 审计 `REJECTED`；④ `expert_referrals.status='SUSPENDED'`，`tasks.status`/`task_documents.status` 均不变（不自动流转）；⑤ `expert_referrals.status='RESOLVED', conclusion IS NOT NULL, resolved_by=u21, resolved_at IS NOT NULL`，`audit_logs` +1 `event_type='EXPERT_BACKFILL', action='expert.conclusion.backfill'`；⑥ 同 TC-UC12-03 终态（`adjudications.status='SUBMITTED'`、`unique_relation_sets` 1、`export_snapshots` 1、doc `ADJUDICATED` v9） | RID-F4-10；RID-F2-12；BR-58/59/60；A-12 |
| TC-UC12-12 | ⑨ 幂等并发：同 key 同 hash 重放 200 / 异 hash 409 | 基线 B：doc `RELATION_ADJUDICATING` v8；`adjudications` id55 `DRAFT` v1；`av#31/av#32` 已提交（同 TC-UC12-03） | ① `POST …/submit` K1（P1）；② 同 K1 同 P1 顺序重试；③ 同 K1 改 items（P2）；④ 两线程同时同 K1 同 P1 | ① 200/0/`RELATION_SET_FORMED`/`data{replayed:false, uniqueRelationSetId:"urs-701", snapshotId:"snap-901", relationCount:3, docStatus:"ADJUDICATED", docVersion:9}`；② 200/0/同 bizCode/`data{…首次 result_json, replayed:true}`；③ 409/`CONFLICT_IDEMPOTENCY_KEY_REUSED`；④ 恰 1 个 `replayed:false`、1 个 `replayed:true`，同一 setId/snapshotId | ① 后：`unique_relation_sets`=1、`unique_relations`=3、`unique_relation_endpoints`=7、`adjudications.status='SUBMITTED', version=2`、`adjudication_items`=3、`export_snapshots`=1（`unique_relation_set_id='urs-701'`）、`idempotency_records`=1（`scope='RELATION_ADJUDICATION', scope_key='42', idem_key='K1', request_hash=<64 hex>`）、`audit_logs` SUCCESS=1、`task_documents.status='ADJUDICATED', version=9`、`tasks.status='ADJUDICATED'`；②④ 后上述计数与 `doc.version=9` 不变、成功审计仍 1；③ 后计数不变、`idempotency_records.request_hash` 仍为 P1 的 hash、+1 DENIED 可选 | RID-G-04；A-13；A-14 |
| TC-UC12-13 | ⑩ 关系裁定中修订唯一命题集（BR-82，仅影响域） | doc `RELATION_ADJUDICATING` v8；`adjudications` id55 `DRAFT` v1；ups#3(revision_no=1, FORMEd)；av#31 的 r1=S(p1,p2)、r2=A(p3,r1)、r3=J(p2,p4,p5) 均 `status='ACTIVE', active_dedup_key` 有值；av#32 r1、r2 | ① `POST …/relation-adjudication/proposition-revisions {baseVersion:1, op:"UPDATE", uniquePropositionId:"up-p2", changes:{text:"…", startIndex:…, endIndex:…}, reason:"…≥10字"}`；② `POST …/submit`（K7）；③ 重标 r1、r3 后同 K7 `POST …/submit` | ① 200/0/`OK`/`data{uniquePropositionSetId:"ups-4", revisionNo:2, supersededSetId:3, reaffectedRelations:["r1","r3"], pending:{PENDING_RELABEL:2, PENDING_TIE:0}}`；② 409/`CONFLICT_PENDING_ITEMS`（`blockingItems` 2 项 `kind:"PENDING_RELABEL"`，仅 r1、r3）；③ 200/0/`RELATION_SET_FORMED` | ① `unique_proposition_sets`：ups#3 `status='SUPERSEDED'`、ups#4（`revision_no=2, status='FORMED', formed_flag=1`）1 行；`unique_propositions` 新修订 5 行（p2 变更，其余按字符区间映射继承）；`relations`：r1、r3 `status='PENDING_RELABEL', status_reason` 含 'BR-82'，**r2 仍 `status='ACTIVE'` 且 `active_dedup_key` 与改动前逐字相同**；`proposition_mappings` 映射行更新但 `PENDING_REMAP` 不进 `blockingItems`；`audit_logs` +1（action `unique_proposition_set.revised`, SUCCESS）；② 0 新增 `unique_*`/快照/幂等 + 审计 `REJECTED`；③ 新 `unique_relation_sets` 1 行 FORMEd、`export_snapshots` 1、doc `ADJUDICATED` v9（详见 §3.4） | RID-F4-06/12；BR-82/84；A-06 |
| TC-UC12-14 | ⑫-a 迟到版本（关系已进入待关系裁定后标注人再提交） | doc `PENDING_RELATION_ADJUDICATION` v7（关系标注阶段已结束，无草稿）；u12 仍为 `ANNOTATOR` 成员且持旧页面 | u12 调 annotation 模块的关系版本提交接口（名待 R3 注册，见 §5 D-01）`POST …/relation-versions/submit`；触发：`WorkflowPort`/服务状态守卫发现 `doc.status='PENDING_RELATION_ADJUDICATION'` 而非 `RELATION_ANNOTATING` | HTTP 409 / code 409 / `CONFLICT_STATE_NOT_RELATION_ANNOTATING` / `data{actualStatus:"PENDING_RELATION_ADJUDICATION", allowedStatuses:["RELATION_ANNOTATING"]}` | `annotation_versions`/`relations`/`relation_endpoints` 0 新增；`task_documents` 仍 `PENDING_RELATION_ADJUDICATION, version=7`；`audit_logs` +1 `result='DENIED'`（action `relation.version.late_rejected`） | RID-F4-09；BR-33/49（修订）；A-05 |
| TC-UC12-15 | ⑫-b 版本过期 / 集合变化（乐观锁） | 子例 A：草稿 id55 `DRAFT` v1，doc `RELATION_ADJUDICATING` v8；另一标签页先保存草稿使 `adjudications.version=2`。子例 B：doc `PENDING_RELATION_ADJUDICATION` v7 无草稿；调用方携带 `basedOnVersionIds:[31,32]`，库中已提交集合被 seed 注入 `av#33` 后为 `[31,32,33]` | A：`POST …/submit {baseVersion:1,…}`（期望版本已过期）；B：`POST …/submit {baseVersion:0, basedOnVersionIds:[31,32],…}`（指纹过期） | A：HTTP 409 / `CONFLICT_VERSION_STALE` / `data{baseVersion:1, currentVersion:2}`；B：HTTP 409 / `CONFLICT_NEW_VERSION_ARRIVED` / `data{expectedVersionIds:[31,32], actualVersionIds:[31,32,33]}` | 两子例均 ROLLBACK：`unique_*`/`export_snapshots`/`idempotency_records` 0 新增；A 的 `adjudications.version=2` 保持、B 的 doc v7 保持；`audit_logs` 各 +1 `DENIED`/`FAILED`；`task_documents.status` 不变 | RID-F4-09；RID-G-04；A-13；A-05 |
| TC-UC12-16 | 已裁定只读（含同 key 重放例外） | TC-UC12-03 成功后：doc `ADJUDICATED` v9；`unique_relation_sets`=1、`export_snapshots`=1、`idempotency_records`=1（K1） | a) `PUT …/draft {baseVersion:2,…}` 或 `POST …/submit` 用新 key K2；b) `GET …/workspace`；c) `POST …/submit` 用原 K1 同 payload | a) 409/`CONFLICT_STATE_DOCUMENT_LOCKED`/`data{docStatus:"ADJUDICATED", editable:false}`；b) 200/0/`OK`/`data{editable:false, docStatus:"ADJUDICATED", snapshotId:"snap-901"}`；c) 200/0/`RELATION_SET_FORMED`/`data{…首次 result_json, replayed:true}` | 所有业务表行数/字段不变（`unique_relation_sets=1`、`export_snapshots=1`、`idempotency_records=1`、`task_documents.version=9`）；a 可 +1 DENIED，无新增 SUCCESS；c 无新增写入、无新增审计 | RID-F4-08；BR-62/66；A-13/A-14 |
| TC-UC12-17 | 理由不足（动作驱动 ≥10 字，`AUTO_PASS` 免填） | 草稿态（TC-UC12-04 初始）；items：r3 `ADOPT(av#31, reason:"同意")`（去空白 2 字）；r1/r2 `AUTO_PASS` 无 reason | `POST …/submit {baseVersion:1,…}`；触发：`RelationValidator.validate` 校验非 `AUTO_PASS` 条目理由 | HTTP 422 / code 422 / `VALIDATION_REASON_TOO_SHORT` / `data{issues:[{code:"VALIDATION_REASON_TOO_SHORT", targetKey:"J|p2|p4|p5", action:"ADOPT", minLength:10, actualLength:2}]}` | ROLLBACK：0 新增 `unique_*`/快照/幂等；`adjudications` 仍 `DRAFT` v1；`adjudication_items` 保持草稿原样；`audit_logs` +1 `FAILED` | RID-F4-04；BR-52 |
| TC-UC12-18 | 内容规则非法（类型/嵌套/判重/条目不全） | 草稿态（TC-UC12-04 初始）；4 个子请求分别构造：a) `NEW(type:"X",…)` 不在指南；b) 自引用/环或嵌套层级不一致；c) 两条候选同 canonical key；d) items 缺一条候选关系决定 | `POST …/submit` ×4（分别触发） | a) 422/`VALIDATION_RELATION_TYPE_NOT_ALLOWED`/`data{targetKey, type:"X", allowedTypes:["S","A","J","M","I"]}`；b) 422/`VALIDATION_NESTING_INCONSISTENT`/`data{relationCode, path:[…]}`；c) 422/`VALIDATION_DUPLICATE_RELATION_KEY`/`data{key, relationCodes:[…]}`；d) 422/`VALIDATION_ITEMS_INCOMPLETE`/`data{missingKeys:[…]}` | 每个子请求均 ROLLBACK：`unique_*`/快照/幂等 0 新增；`adjudications` 仍 `DRAFT` v1 且 `version` 不变；`audit_logs` 各 +1 `FAILED` | RID-F4-07/13；RID-F1-09；BR-52/54/55/39；A-14 |

> 覆盖核对（对应 Round 3 任务要求的 12 项）：①→TC-UC12-03；②→TC-UC12-02；③→01；④→04/05；⑤→07；⑥→08/09；⑦→10；⑧→11；⑨→12；⑩→13；⑪→06；⑫→14/15。另补 16/17/18 三个边界（只读、理由、内容规则）。

### 3.2 完整细节 A：TC-UC12-03 正常多版本裁定（含嵌套关系 r2=A(p3,r1)）

| 步 | 操作 / 请求 | 预期响应（HTTP / code / bizCode / data） | DB 断言（提交后） |
|---|---|---|---|
| 1 | u21 `GET /api/v1/tasks/88/documents/500/relation-adjudication/workspace`（前置：doc `PENDING_RELATION_ADJUDICATION` v7；无草稿；av#31、av#32 `SUBMITTED`） | 200 / 0 / `OK` / `data{taskDocumentId:42, docStatus:"PENDING_RELATION_ADJUDICATION", docVersion:7, editable:true, singleVersionFlag:false, columns:[av#31,av#32], blockingItems:[], warnings:[]}` | 无写入；`task_documents.status='PENDING_RELATION_ADJUDICATION', version=7`；`adjudications` 0 行 |
| 2 | `PUT …/relation-adjudication/draft`，`{baseVersion:0, basedOnVersionIds:[31,32], items:[{targetKey:"S|p1|p2", action:"AUTO_PASS"}, {targetKey:"A|p3|r1", action:"AUTO_PASS"}, {targetKey:"J|p2|p4|p5", action:"ADOPT", adoptedVersionId:31, reason:"两位标注者对p2、p4、p5是否构成组合存在分歧，依指南J型规则采纳版本31，该组合符合存在共同结论之要求"}], declareNoRelation:false}` | 200 / 0 / `OK` / `data{adjudicationId:55, status:"DRAFT", version:1, docStatus:"RELATION_ADJUDICATING", docVersion:8, savedItems:3}` | `adjudications{id:55, status:'DRAFT', stage:'RELATION', round_no:1, adjudicator_id:u21, version:1, based_on_version_ids:[31,32]}` 1 行；`adjudication_items` 3 行（`AUTO_PASS` 2 行 `reason IS NULL`；`ADOPT` 1 行 `adopted_version_id=31, CHAR_LENGTH(TRIM(reason))≥10`）；`task_documents.status='RELATION_ADJUDICATING', version=8`；`tasks.status='PENDING_RELATION_ADJUDICATION'`（投影）；`idempotency_records` 0 行 |
| 3 | u21 `POST …/relation-adjudication/submit`，Headers `Idempotency-Key: K1`，`{baseVersion:1, basedOnVersionIds:[31,32], items:（同步骤2，r3 改 ADOPT 保留）, declareNoRelation:false}` | 200 / 0 / `RELATION_SET_FORMED` / `data{ok:true, taskId:88, taskDocumentId:42, uniqueRelationSetId:"urs-701", snapshotId:"snap-901", relationCount:3, docStatus:"ADJUDICATED", taskStatus:"ADJUDICATED", docVersion:9, replayed:false, adjudicatedAt}` | 见下逐表断言 |
| 4 | 再做 `POST …/relation-adjudication/submit`，Headers `Idempotency-Key: K1`，同 payload（重放） | 200 / 0 / `RELATION_SET_FORMED` / `data{…同步骤3 result_json, replayed:true}` | 所有计数不变（同下），`task_documents.version` 仍 9，`audit_logs` SUCCESS 仍 1 行 |
| 5 | 用新 key K2 再 `POST …/submit` 同 payload | 409 / 409 / `CONFLICT_STATE_DOCUMENT_LOCKED` / `data{docStatus:"ADJUDICATED", editable:false}` | 业务表 0 变更；无新增 SUCCESS |

**步骤 3 后逐表断言（“处理正确”的三类证据）**

| 证据 | 断言 |
|---|---|
| 返回值 | `code=0`、`bizCode='RELATION_SET_FORMED'`、`data.replayed=false`、`uniqueRelationSetId='urs-701'`、`snapshotId='snap-901'`、`relationCount=3`、`docStatus='ADJUDICATED'`、`taskStatus='ADJUDICATED'`、`docVersion=9`、`traceId` 非空 |
| 数据——裁定会话 | `adjudications{id:55}`：`status='SUBMITTED'`、`unique_relation_set_id='urs-701'`、`version=2`、`submitted_at IS NOT NULL`、`declare_no_relation=0`；`adjudication_items` 仍 3 行：2 行 `action='AUTO_PASS', reason IS NULL`；1 行 `action='ADOPT', adopted_version_id=31, reason` 去空白 ≥10 字；`adjudicator_id=u21` |
| 数据——唯一关系集（由 `annotation` 写） | `unique_relation_sets` 恰 1 行（`id='urs-701', task_document_id=42, stage='RELATION', status='FORMED', formed_flag=1, declared_no_relation=0`）；`unique_relations` 3 行：`r1 type_code='S'`、`r2 type_code='A'`、`r3 type_code='J'`；`unique_relation_endpoints`：`r1` 2 行（`ordinal=0 endpoint_role='SOURCE' proposition_id=up-p1`；`ordinal=1 endpoint_role='TARGET' proposition_id=up-p2`）、`r2` 2 行（`ordinal=0 ENDPOINT_ROLE='SOURCE' proposition_id=up-p3`；`ordinal=1 endpoint_role='TARGET' child_relation_id=唯一集 r1 的 id`，`endpoint_type='RELATION'`——嵌套关系节点作端点）、`r3` 3 行（`ordinal 0..2 endpoint_role='MEMBER' proposition_id∈{up-p2,up-p4,up-p5}`）；合计 7 行；`unique_relations` 无同 `dedup_key` 重复，`active_dedup_key` 仅 `ACTIVE`/FORMED 生效 |
| 数据——快照/布局 | `diagram_layouts`（owner=`UNIQUE_RELATION_SET:urs-701`）1 行，`content_hash=diagramHash`；`export_snapshots` 恰 1 行（`unique_relation_set_id='urs-701'`、`task_document_id=42`、`task_id=88`、`content_hash=sha256(canonical(snapshot_json))`、`snapshot_json.guidelineVersion='v1.2'`、`snapshot_json.uniquePropositions` 5 条含 `characterIndex` 且逐条与原文切片相等、`snapshot_json.uniqueRelations` 3 条含端点 `ordinal/role` 与 `depth=2` 的嵌套结构、`frozen_by=u21`） |
| 数据——幂等/审计 | `idempotency_records` 恰 1 行（`scope='RELATION_ADJUDICATION', scope_key='42', idem_key='K1', request_hash` 为 64 位 hex 且等于 P1 计算值，`result_json.uniqueRelationSetId='urs-701'`）；`audit_logs` 本场景 +1 行（`event_type='RELATION_ADJUDICATION', action='relation.adjudication.submit', task_document_id=42, entity_type='unique_relation_set', entity_id='urs-701', result='SUCCESS', before_json.docStatus='RELATION_ADJUDICATING', after_json.docStatus='ADJUDICATED', after_json.taskStatus='ADJUDICATED'`） |
| 状态——流转与只读 | `task_documents{id:42}.status='ADJUDICATED', version=9`；`tasks.status='ADJUDICATED'`（单文书投影；若多文书则按 A-05 最落后阶段投影）；`annotation_versions(av#31,av#32)` 未被改写（`status` 仍 `SUBMITTED`，无 `final` 伪版本）——对比现状每次提交新插 `annotation_versions(status='final')` 的 `REPO/server/utils/finalVersion.js:132,347-352`；随后任何新 key 写请求 409 `CONFLICT_STATE_DOCUMENT_LOCKED` |

### 3.3 完整细节 B：TC-UC12-12 幂等并发

| 步 | 操作 | 预期响应 | DB 断言（关键） |
|---|---|---|---|
| 0 | 前置：草稿 id55 `DRAFT` v1、doc `RELATION_ADJUDICATING` v8；K1=P1 对应提交 body（同 TC-UC12-03 步骤 3） | — | `adjudications.version=1`；`idempotency_records` 0 行 |
| 1 | 线程 A `POST …/submit` K1+P1（首次） | 200 / 0 / `RELATION_SET_FORMED` / `data{replayed:false, uniqueRelationSetId:"urs-701", snapshotId:"snap-901", relationCount:3, docStatus:"ADJUDICATED", docVersion:9}` | `unique_relation_sets`=1、`unique_relations`=3、`unique_relation_endpoints`=7、`adjudications.status='SUBMITTED', version=2`、`adjudication_items`=3、`export_snapshots`=1、`diagram_layouts`=1、`idempotency_records`=1（`request_hash=H(P1)`）、`audit_logs` SUCCESS=1、`task_documents.status='ADJUDICATED', version=9`、`tasks.status='ADJUDICATED'` |
| 2 | 1 秒后同 K1+P1 重放（网络重试） | 200 / 0 / `RELATION_SET_FORMED` / `data{…与原结果逐字段同值, replayed:true}` | 上列所有计数与 `doc.version=9` 不变；`audit_logs` SUCCESS 仍 1 行（不重复记成功审计；重放不再写） |
| 3 | 同 K1、改 items 为 P2（如把 r3 改 `REJECT`） | 409 / 409 / `CONFLICT_IDEMPOTENCY_KEY_REUSED` / `data{idempotencyKey:"K1"}` | 0 业务写入；`idempotency_records` 仍 1 行且 `request_hash=H(P1)` 不变；`audit_logs` 可 +1 `result='DENIED'`（不写 SUCCESS） |
| 4 | 并发：A、B 两连接同时 `POST …/submit` K1+P1（B 在 `SELECT … FOR UPDATE` 等 A 提交） | A 得 200 `replayed:false`；B 获锁后 `IdempotencyStore.find` 命中同 hash，得 200 `replayed:true`；两者 `uniqueRelationSetId/snapshotId` 相同；若 B 先于记录写入撞 `UNIQUE(scope,scope_key,idem_key)`，回读记录按同 hash→200 `replayed:true`，异 hash→409 | 仍只有 1 个 `unique_relation_sets`（`uk` 唯一）、1 个 `export_snapshots`、1 行 `idempotency_records`、1 条 SUCCESS 审计；`adjudications.version` 只从 1→2 一次；无孤儿 `unique_relations/unique_relation_endpoints` |
| 5 | 修正后重试：先以 K9 触发一个失败断言（如 `PENDING` 阻断 409），修数据后再用同 K9 提交 | 第一次 409 `CONFLICT_PENDING_ITEMS`，第二次 200 `replayed:false` | 第一次失败/阻断：`idempotency_records` **不新增**（A-13：失败被阻断整体回滚不留记录），故第二次同 K9 可成功；只有成功后 `idempotency_records` 才 +1 行 |

### 3.4 完整细节 C：TC-UC12-13 修订唯一命题集（BR-82，仅影响域）

| 步 | 操作 / 请求 | 预期响应 | DB 断言 |
|---|---|---|---|
| 0 | 前置：doc `RELATION_ADJUDICATING` v8；`adjudications` id55 `DRAFT` v1；ups#3（`revision_no=1, status='FORMED'`）含 p1..p5；av#31 的 r1=S(p1,p2)、r2=A(p3,r1)、r3=J(p2,p4,p5)、av#32 的 r1、r2，全部 `relations.status='ACTIVE'`；记录基线：r2 的 `active_dedup_key`=K_r2、N(unique_relations) 0、N(export_snapshots) 0 | — | `task_documents.status='RELATION_ADJUDICATING', version=8` |
| 1 | u21 `POST /api/v1/tasks/88/documents/500/relation-adjudication/proposition-revisions`，Headers 无 Idempotency-Key（草稿态修订走 `baseVersion` 乐观锁；若 R3 要求幂等键则补），body `{baseVersion:1, op:"UPDATE", uniquePropositionId:"up-p2", changes:{text:"新文本（p2 命题文本/区间变更）", startIndex:…, endIndex:…}, reason:"原命题p2边界与指南表述不一致，依BR-82修订并重校验涉及关系"}` | 200 / 0 / `OK` / `data{uniquePropositionSetId:"ups-4", revisionNo:2, supersededSetId:3, reaffectedRelations:["r1","r3"], pending:{PENDING_RELABEL:2, PENDING_TIE:0}}` | 事务 T3（内部 `AnnotationResultPort.reviseUniquePropositionSet`）：`unique_proposition_sets` ups#3→`status='SUPERSEDED'`；新增 ups#4（`revision_no=2, status='FORMED', formed_flag=1`）；`unique_propositions` ups#4 5 行（p2 文本/区间变更；p1、p3、p4、p5 按字符区间映射继承）；`relations`：r1、r3 `status='PENDING_RELABEL', status_reason` 含 'BR-82'；**r2 `status='ACTIVE'` 且 `active_dedup_key=K_r2` 与基线逐字相同**（仅影响域）；`proposition_mappings` 更新（若有 `PENDING_REMAP` 仅追溯，不进阻断）；`audit_logs` +1（`event_type='RELATION_ADJUDICATION', action='unique_proposition_set.revised', result='SUCCESS', after_json.supersededSetId=3, after_json.newSetId='ups-4'`）；`adjudications` 仍 `DRAFT` v1 |
| 2 | u21 `POST …/relation-adjudication/submit`（K7，`{baseVersion:1, basedOnVersionIds:[31,32], items:[…原完整项…]}`） | 409 / 409 / `CONFLICT_PENDING_ITEMS` / `data{blockingItems:[{kind:"PENDING_RELABEL", relationId:r1.id, relationCode:"r1", reason:"BR-82:端点命题已修订"}, {kind:"PENDING_RELABEL", relationId:r3.id, relationCode:"r3", reason:"BR-82:端点命题已修订"}], counts:{PENDING_RELABEL:2, PENDING_TIE:0}, warnings:[]}` | 步骤 25 命中，ROLLBACK：`unique_relation_sets/export_snapshots/idempotency_records` 0 新增；`adjudications.status='DRAFT', version=1`；`task_documents.version=8`；`audit_logs` +1 `action='relation.adjudication.blocked', result='REJECTED'`；**r2 `status='ACTIVE'` 与 `active_dedup_key=K_r2` 仍不变** |
| 3 | 清除待重标：重标 r1、r3（生成新关系版本并提交，或按 R3 最终入口由裁定人重标关联条目）→ `relations(r1,r3).status='ACTIVE'` 且 `active_dedup_key` 变为新值；r2 未动 | 200 / 0 / `OK`（重标接口）/ 无阻断项 | `relations.status`：r1、r3 `ACTIVE`（新 `active_dedup_key`），r2 `ACTIVE` + 原 `K_r2`；`PendingBlockChecker.collect` 返回空 |
| 4 | 同 K7 再 `POST …/submit`（因步骤 2 失败未写幂等行，同 key 可用） | 200 / 0 / `RELATION_SET_FORMED` / `data{relationCount:3, uniqueRelationSetId:"urs-705", snapshotId:"snap-905", docStatus:"ADJUDICATED", docVersion:9}` | 同 TC-UC12-03 终态：`unique_relation_sets` 1 行 FORMEd、`unique_relations` 3 行（含修订后端点）、`unique_relation_endpoints` 7 行、`export_snapshots` 1 行（`snapshot_json.uniquePropositions` 为新修订 5 行）、`idempotency_records` 1 行（`K7, H(P1')`）、`audit_logs` +1 SUCCESS；`task_documents.status='ADJUDICATED', version=9`；旧 ups#3 仍 `SUPERSEDED` 只读保留 |

---

## 4. TC 注册表定稿（R4 维护，A-18）

### 4.1 `TC-UC12-01..18`（一条 TC = 一个场景/一条验收标准）

| TC 编号 | 场景（对应 §3 表） | 对应验收标准 / 规则 | 优先级 |
|---|---|---|---|
| TC-UC12-01 | 唯一命题集未形成被拒（409） | UC-12 1a；RID-F4-07；BR-57 | P0 |
| TC-UC12-02 | 单版本也走裁定（正常） | UC-12 验收“仅有 1 个关系版本→唯一关系集形成、已裁定、只读”；BR-45/49；RID-F4-08/11；A-05 | P0 |
| TC-UC12-03 | 多版本逐条裁定 + 嵌套关系（正常，含 r2=A(p3,r1)） | BR-44/51/52/56；RID-F4-02/03/08/11；A-04/06 | P0 |
| TC-UC12-04 | 图元数不一致/边悬空（422） | A-11 谓词①②③；BR-56；RID-F4-07 | P0 |
| TC-UC12-05 | 孤立节点 / 无根、多根、成环（422） | A-11 谓词④；BR-56；BR-87；RID-F4-07/14 | P0 |
| TC-UC12-06 | 空关系：未声明 422 / 显式声明+理由≥10 通过（豁免孤立/角色检查） | UC-12 6b；A-11 谓词⑤；BR-56 修订文本；RID-F4-07 | P0 |
| TC-UC12-07 | 待重标/待裁/待回填未清零（409 `CONFLICT_PENDING_ITEMS`） | A-06 阻断集合；BR-59/82/84（修订）；RID-F4-12 | P0 |
| TC-UC12-08 | 非成员 / 非裁定人直访（403） | RID-F4-01；RID-G-01；BR-50；A-08 | P0 |
| TC-UC12-09 | 裁定人兼任本文书标注人员（403 `FORBIDDEN_INDEPENDENCE`） | BR-50；RID-F4-01；RID-F2-08；A-08 | P0 |
| TC-UC12-10 | J/M 并存未选（422 `VALIDATION_JM_AMBIGUOUS`）；选定后通过 | BR-39⑤/83；RID-F4-13；A-06/A-14 | P0 |
| TC-UC12-11 | 专家：开关关闭/待回填 409/超时 SUSPENDED/回填后通过 | BR-58/59/60；RID-F4-10；RID-F2-12；A-12 | P1 |
| TC-UC12-12 | 幂等并发：同 key 同 hash 重放 200 `replayed=true`；异 hash 409；只写一次 | RID-G-04；A-13；A-14 | P0 |
| TC-UC12-13 | 关系裁定中修订唯一命题集（BR-82）：仅涉及关系 `PENDING_RELABEL`，未涉及关系 `active_dedup_key` 不变 | BR-82/84；RID-F4-06/12；A-06；A-02 | P0 |
| TC-UC12-14 | 迟到版本：待关系裁定后标注人提交新关系版本（409，不产生版本） | RID-F4-09；BR-33/49；A-05 | P1 |
| TC-UC12-15 | 版本过期/集合变化：`CONFLICT_VERSION_STALE` / `CONFLICT_NEW_VERSION_ARRIVED` | RID-F4-09；RID-G-04；A-13；A-05 | P1 |
| TC-UC12-16 | 已裁定只读（新 key 409 `CONFLICT_STATE_DOCUMENT_LOCKED`；原 key 重放 200 `replayed=true`） | RID-F4-08；BR-62/66；A-13/A-14 | P1 |
| TC-UC12-17 | 动作驱动理由不足（422 `VALIDATION_REASON_TOO_SHORT`；`AUTO_PASS` 免填） | RID-F4-04；BR-52 | P1 |
| TC-UC12-18 | 内容规则非法：类型/嵌套/判重键/条目不全（422 各 `VALIDATION_*`） | RID-F4-07/13；RID-F1-09；BR-39/52/54/55 | P1 |

### 4.2 关联 TC 注册（UC-07 / UC-08 / UC-10 / UC-11 / UC-13 / UC-14）

| TC 编号 | 场景 | 对应规则 / RID | 处置（相对 SRS/06 矩阵） |
|---|---|---|---|
| TC-UC03-04 | 同一人同时配置为同一文书的标注与裁定（分配期拒绝并高亮） | BR-50；RID-F2-08；A-08 `AssignmentPolicy.checkExclusive` | 保留（被 TC-UC12-09 引用；不再“静默跳过/删除标注版本”） |
| TC-UC07-01 | 个人命题定版校验/冻结快照 | RID-F3-07；BR-29/30 | 保留 |
| TC-UC07-02 | 全部标注人员个人定版齐套（D2 下文案改为“齐套→待命题裁定”，不再“直接允许关系标注”） | RID-F3-08；BR-33（D2 联动改写） | 保留编号、改流程文案 |
| TC-UC07-03 | 裁定人留痕重开个人定版，生成新快照版本 | RID-F3-17；BR-31；A-05 `PROPOSITION_FINALIZE_REOPENED` | 保留 |
| TC-UC08-01 | 端点合法性/类型白名单（D2：端点基线=唯一命题集） | RID-F3-09；BR-35/36（改写） | 保留编号、改基线对象 |
| TC-UC08-02 | 关系多层嵌套、关系节点作端点 | RID-F3-10；BR-37 | 保留 |
| TC-UC08-03 | 版本内判重键、J/M 人工二选一（标注侧提示） | RID-F3-11；BR-39 | 保留 |
| TC-UC08-04 | 全部标注人员提交关系版本 → 待关系裁定（不再“待命题裁定”） | RID-F3-16；BR-33（D2 联动改写）；A-05 `RELATION_SUBMITTED` | 保留编号、**必改目标状态** |
| TC-UC10-01 | 并排展示单版本/多版本（单列照常、未定版列禁用、全程只读） | RID-F4-02；BR-44/45/47；A-17 方法 `getRelationWorkspace` | 保留（方法名由 `renderSingleVersion()` 改为 `getRelationWorkspace`） |
| TC-UC11-01 | 独立性/权限进入命题裁定 | RID-F4-01；BR-50；A-08 | 保留 |
| TC-UC11-02 | 逐条采纳/重标/合并/新建并记录人/时间/版本/理由 | RID-F4-03；BR-51/52 | 保留 |
| TC-UC11-03 | 动作驱动理由≥10 字；未执行动作记“一致直接通过” | RID-F4-04；BR-52 | 保留 |
| TC-UC11-04 | 唯一命题集无重叠形成 + 按字符区间映射个人命题 | RID-F4-05；BR-84；A-02 `commitUniquePropositionSet` | 保留 |
| TC-UC11-05 | 待重映射产生且**不阻断**关系标注/关系裁定（仅追溯/差异度输入） | RID-F4-06 修订；A-06 | 保留编号、按 A-06 改断言（不再写“阻断”） |
| TC-UC11-06 | 命题裁定期间新版本挂起并保留草稿、指纹刷新 | RID-F4-09；BR-52；A-05 | 保留 |
| TC-UC11-07 | 单版本视为已齐；未定版列禁用不进集合 | RID-F4-11；BR-49 | 保留 |
| TC-UC11-08 | 裁定人补充命题绑定起止索引、标“裁定人补充” | RID-F4-14；BR-81 | 保留 |
| TC-UC11-09 | 命题裁定期间重开个人定版：`PROP_ADJ_SUSPENDED`→新版本锁定→回 `PENDING_PROPOSITION_ADJUDICATION`，原会话草稿与条目保留 | RID-F4-09；BR-52；A-05 `PROPOSITION_FINALIZE_REOPENED/RELOCKED` | **新增**（Round 1–2 缺） |
| TC-UC13-01 | 未开启专家裁决开关时提交专家请求被拒（409 `CONFLICT_EXPERT_REFERRAL_DISABLED`） | RID-F4-10；RID-F2-12；BR-58；A-12 | 保留（语义收窄为“未开启拒绝”，原“不自动流转”拆到 03） |
| TC-UC13-02 | 创建争议条目 → `PENDING`、任务不流转、进入 UC-12 阻断清单 | RID-F4-10；BR-59；A-12 | 新增 |
| TC-UC13-03 | 超时仅置 `SUSPENDED`，不自动流转、不回退标注 | RID-F4-10；BR-60；A-12 | 新增 |
| TC-UC13-04 | 回填 `RESOLVED`/撤回 `WITHDRAWN`；回填冲突提示；争议记录不可回退 | RID-F4-10；BR-59；A-12 | 新增 |
| TC-UC14-01 | 仅“已裁定”且唯一两集已形成的任务可导出；裁定人员无导出权 | RID-F5-01；BR-61；A-07 | 保留 |
| TC-UC14-02 | 导出前只读快照/锁定指南版本；导出后不可回退（复用 UC-12 冻结的 `export_snapshots`） | RID-F5-02；BR-62；A-07 | 保留（与 `00_作业总览:263` 冲突，见 4.3） |
| TC-UC14-03 | 图示 PNG/JPG/SVG、数据 Excel/JSON；JSON 必含字符索引 | RID-F5-03；BR-63 | 保留 |
| TC-UC14-04 | 导出命题/标签/关系/字符索引/指南版本；索引与原文一致 100% | RID-F5-04；BR-63；D-11 | 保留 |
| TC-UC14-05 | 每次导出写只增不改不删记录 | RID-F5-05；BR-64 | 保留 |
| TC-UC14-06 | 重复导出复用同一快照、仅新增 `exports` 行；`snapshot_json.uniquePropositions[].characterIndex` 逐条 `sourceText.slice(start,end)===text`（100%）、`guidelineVersion='v1.2'` | RID-F5-06；BR-65；A-07 | 保留并加断言（回应 R2 Q-R4-04） |
| TC-UC14-07 | 导出权限默认创建者、管理员授予/收回 `canExport`、记录授权变更 | RID-F5-07；D-01/D-12 | 保留 |
| TC-UC14-08 | 导出失败回滚不写记录；大任务超时转异步并支持重试 | RID-F5-09；BR-61；A-07 | 保留 |
| TC-UC14-09 | 生产导出格式固定；CSV/PDF 不出现 | RID-F5-10；D-15 | 保留 |
| TC-UC14-10 | 自定义文件名 + 默认命名（任务名+指南版本+时间） | RID-F5-11 | 保留 |
| TC-UC14-11 | 导出结果再导入另立新任务、不回写原任务 | RID-F5-12；BR-12/Q-04 | 保留 |
| TC-UC14-12 | 任务级导出：全部文书已裁定才聚合 `snapshot_ids` 入 `exports.manifest_json`；部分文书未裁定 → 409 | A-07；UC-14 前置；RID-F5-01 | **新增**（D3 多文书配套） |

### 4.3 既有编号冲突与重排对照（`03_F4-F6:32-38`、`00_作业总览:262`、`06_追溯矩阵:150-153`）

| 旧位置 | 旧写法 | 冲突/问题 | 重排后（本轮定稿） |
|---|---|---|---|
| `HW/需求/_src/03_功能需求_F4-F6.md:32` | RID-F4-07 → `TC-UC12-01` | 一条 RID 含 6 项验收标准却只挂 1 个 TC，与 `06_追溯矩阵:9`“一条验收标准一条 TC，不合并”冲突 | RID-F4-07 → 保留 `TC-UC12-01`（唯一命题集未形成）；增列 `TC-UC12-04/05/06/18`（图示/角色图/空关系/内容规则） |
| `03_F4-F6:33` | RID-F4-08 → `TC-UC12-02` | 同上；且“唯一关系集形成/已裁定/只读”拆成正常、只读两组 | RID-F4-08 → 保留 `TC-UC12-02`（单版本正常）；增列 `TC-UC12-03`（多版本正常）、`TC-UC12-16`（只读） |
| `03_F4-F6:37` | RID-F4-12 → `TC-UC12-03` | **`TC-UC12-03` 旧义=待重标阻断，新注册表将其释放给“多版本正常裁定”**，同号两义 | RID-F4-12 → `TC-UC12-07`（待重标/待裁/待回填阻断）+ `TC-UC12-13`（BR-82 修订链）；旧 `TC-UC12-03` 重定义为多版本正常裁定 |
| `03_F4-F6:38` | RID-F4-13 → `TC-UC12-04` | **`TC-UC12-04` 旧义=判重键/J-M，新注册表将其释放给“图元数不一致”**，同号两义 | RID-F4-13 → `TC-UC12-10`（J/M 未选）+ `TC-UC12-18`（判重键）；旧 `TC-UC12-04` 重定义为图元数不一致/悬空边 |
| `03_F4-F6:35` | RID-F4-10 → `TC-UC13-01` | 一条 TC 承担“开关/待回填/挂起/撤回”4 项验收 | RID-F4-10 → 保留 `TC-UC13-01`（未开启拒绝）+ `TC-UC13-02/03/04` + `TC-UC12-11` |
| `HW/00_作业总览与修订方案.md:262` | “单版本也要裁定 … `adjudicateSingleVersion()` / `TC-UC12-01`” | `TC-UC12-01` 现=唯一命题集未形成，不是单版本；且 `adjudicateSingleVersion()` 非 A-17 方法名 | 单版本关系裁定 = `submitRelationAdjudication` / `TC-UC12-02`；并排单列展示 = `getRelationWorkspace` / `TC-UC10-01`；删除 `adjudicateSingleVersion()`、`renderSingleVersion()` 两个旧名 |
| `HW/00_作业总览与修订方案.md:263` | “导出后只读 … `TC-UC14-04`” | 与 `06:151`、SRS A.5:125 的 `TC-UC14-02` 冲突；`TC-UC14-04` 在 SRS 是“导出内容/字符索引 100%” | 改为 `TC-UC14-02`（BR-62/64）；`TC-UC14-04` 仅指导出内容与字符索引一致性 |
| `HW/用例/06_追溯矩阵.md:150` | 单版本 ×2：UC-10/UC-12、`adjudicateSingleVersion()`、`TC-UC10-01` | UC-10 与 UC-12 混在一条链；方法名非 A-17 | 拆两条：UC-10 并排单列 → `getRelationWorkspace` / `TC-UC10-01`；UC-12 单版本裁定 → `submitRelationAdjudication` / `TC-UC12-02` |
| `06_追溯矩阵.md:151` | 导出后只读 `freezeSnapshot()` / `TC-UC14-02` | 方法名 `freezeSnapshot()` 非 A-17（`SnapshotService.freeze`） | 保留 `TC-UC14-02`；方法名改 `SnapshotService.freeze(tx, source)`，并由 `AnnotationResultPort.buildFinalSnapshotSource` 供源 |
| `06_追溯矩阵.md:152` | 指南版本发布后锁定 `publishVersion()` / `TC-UC01-04` | 不属于本轮 UC-12；`publishVersion()` 未在 A-17 基线与接口注册表对齐 | 保留 `TC-UC01-04`，方法名以 `modules/guide` 注册表为准（待 R3 登记，D-03） |
| `06_追溯矩阵.md:153` | 专家裁决不自动流转 `submitExpertDecision()` / `TC-UC13-01` | 方法名不存在于 A-17；`TC-UC13-01` 现为“未开启拒绝”，不自动流转属 `SUSPENDED` | 专家不自动流转 → `TC-UC13-03`；方法名统一 `ExpertReferralService.createOrBackfill/withdraw`；`TC-UC13-01` 保留给未开启拒绝 |
| `06_追溯矩阵.md:108` | 抽题“单版本也要裁定 … `TC-UC10-01`” | 与 `00:262` 的 `TC-UC12-01` 冲突 | 保留 UC-10 `TC-UC10-01`，补 UC-12 `TC-UC12-02` |
| `HW/需求/_src/04_非功能与附录ABC.md:123-127`（A.5） | `renderSingleVersion()`（124）、`freezeSnapshot()`（125）、`submitExpertDecision()`（127） | 三个方法名均非 A-17 基线 | 124→`getRelationWorkspace`（`TC-UC10-01` 不变）；125→`SnapshotService.freeze`（`TC-UC14-02` 不变）；127→`ExpertReferralService.createOrBackfill`（`TC-UC13-01` 保留） |

### 4.4 维护规则

1. 编号格式 `TC-UC{用例号}-{两位序号}`（子用例 `TC-UC03.1-01`）；一经发布不复用、不借号改义（本次对 `TC-UC12-03/04` 的“释放重用”在 4.3 显式留痕，正式文档须带该对照表）。
2. 一条 TC 只对应一条验收标准/一个场景；RID 可对多个 TC（≥1），TC 必须挂在某 RID/BR 上。新 TC 只有 R4 可登记，R1/R2/R3 在正文用编号引用而不新建。
3. 交付前核对命令（人工/CI 均可）：`grep -oE "TC-UC[0-9]{2}(\.[0-9])?-[0-9]{2}" 设计文档.md | sort -u`；`grep -nE "TC-UC12-0[1-9]|TC-UC14-0[1-9]|TC-UC13-0[1-9]"` 对照本表；SRS/用例文中旧号须按 4.3 重排后同步。

---

## 5. 追溯矩阵片段定稿（`RID → UC → BR → 模块 → 接口方法 → TC`）

> 模块列按 A-01；接口名按 A-17 基线（标注“待注册”者为 §5.2 缺口）。F4 全部 14 条 + F3/F5/F2/F1/G 相关条目。

| RID | 需求摘要 / 裁决口径 | UC | BR | 模块（A-01） | 接口方法（A-17 基线） | TC 编号 | 状态 |
|---|---|---|---|---|---|---|---|
| RID-F4-01 | 仅具备 `canAdjudicate` 且非本文书标注人的裁定人可进入裁定 | UC-11/UC-12 | BR-50 | `modules/adjudication` + `task.AccessPort` + `kernel/identity` | `PermissionService.assertCanAdjudicate({userId, taskId, documentId, stage:'RELATION'})` | TC-UC12-08、TC-UC12-09、TC-UC11-01 | 闭环 |
| RID-F4-02 | 并排展示全部已定版版本、不自动判差异不预选、单版本一列 | UC-10/UC-12 | BR-44/45 | `modules/adjudication` | `getRelationWorkspace(taskId, documentId, operatorId, opts?)` | TC-UC10-01、TC-UC12-02、TC-UC12-03 | 闭环 |
| RID-F4-03 | 逐条采纳/重标/合并/新建并记录人/时间/版本/理由 | UC-11/UC-12 | BR-51/52 | `modules/adjudication` | `saveRelationDecisions(taskId, documentId, operatorId, {baseVersion, items})`；`submitRelationAdjudication(taskId, documentId, operatorId, cmd)` | TC-UC12-03、TC-UC11-02 | 闭环 |
| RID-F4-04 | 动作驱动理由 ≥10 字；未执行动作条目记“多版本一致，直接通过” | UC-11/UC-12 | BR-52 | `domain/relation`（`RelationValidator`） + `modules/adjudication` | `RelationValidator.validate({relations, propositions, guideline, stage, mode, options})` | TC-UC12-17、TC-UC11-03 | 闭环 |
| RID-F4-05 | 命题裁定后形成无重叠唯一命题集并按字符区间映射 | UC-11 | BR-84 | `domain/proposition` + `modules/annotation` | `PropositionMappingPolicy`（待 R3 注册具体签名）；`AnnotationResultPort.commitUniquePropositionSet(tx, …)` | TC-UC11-04 | 基本闭环（D-02） |
| RID-F4-06 | 映射失败标“待重映射”（不阻断关系裁定）；涉及关系由 BR-82 标“待重标” | UC-11→UC-12 | BR-84（修订）+ BR-82 | `domain/proposition` + `modules/annotation` + `modules/adjudication` | `AnnotationResultPort.reviseUniquePropositionSet(tx, …)`；`PendingBlockChecker.collect(tx, taskDocumentId, {stage})` | TC-UC11-05、TC-UC12-07、TC-UC12-13 | 闭环（RID 文本须改写） |
| RID-F4-07 | 仅唯一命题集已形成可进入；校验类型/嵌套/图元数/孤立/角色；空关系须声明 | UC-12 | BR-55/56/57/87（56 修订） | `domain/relation` + `domain/diagram` + `modules/adjudication` | `RelationValidator.validate(...)`；`DiagramConsistencyChecker.check(input)`/`deriveRoles(input)`；`getRelationWorkspace(...)`；`PendingBlockChecker.collect(...)` | TC-UC12-01、04、05、06、18 | 闭环（BR-56 文本须改写） |
| RID-F4-08 | 关系裁定后形成唯一关系集、任务/文书转已裁定、只读 | UC-12 | BR-56（来源错配→改引 UC-12 后置 + BR-62/66） | `modules/adjudication` + `modules/annotation` + `kernel/snapshot` + `modules/task` | `AnnotationResultPort.commitUniqueRelationSet(tx, …)`（内部 `FinalSetBuilder.buildUniqueRelationSet(tx, cmd)`）；`AnnotationResultPort.buildFinalSnapshotSource(tx, ctx)`；`SnapshotService.freeze(tx, source)`；`WorkflowPort.apply(tx, taskDocumentId, 'RELATION_ADJUDICATION_SUBMITTED', actor)` | TC-UC12-02、TC-UC12-03、TC-UC12-16 | 闭环（来源列校正） |
| RID-F4-09 | 新版本在命题裁定阶段挂起保留草稿；关系裁定阶段迟到版本拒收；裁定后仅新轮次 | UC-11/UC-12 | BR-52；A-05 事件 | `modules/task`（WorkflowPort） + `modules/adjudication` + `modules/annotation` | `WorkflowPort.apply(tx, taskDocumentId, event, actor)`；`submitRelationAdjudication(..., cmd)`（`basedOnVersionIds`）；annotation 侧关系版本提交接口（**待 R3 注册**） | TC-UC11-06、TC-UC11-09、TC-UC12-14、TC-UC12-15 | 部分闭环（D-01） |
| RID-F4-10 | 专家线下角色；未开启拒绝；待回填；撤回；超时只挂起；回填冲突提示 | UC-13 | BR-58/59/60 | `modules/adjudication` + `modules/task`（配置快照） | `ExpertReferralService.createOrBackfill(taskId, documentId, userId, cmd)`；`ExpertReferralService.withdraw(...)` | TC-UC13-01、02、03、04、TC-UC12-11 | 闭环 |
| RID-F4-11 | 已提交且已定版版本构成裁定集合；单版本继续；未定版列禁用 | UC-11/UC-12 | BR-49 | `modules/adjudication` | `getRelationWorkspace(taskId, documentId, operatorId, opts?)`（单列 `singleVersionFlag`、禁用列 `disabled/disabledReason`） | TC-UC11-07、TC-UC12-02、TC-UC12-03 | 闭环 |
| RID-F4-12 | UC-12 阻断集合＝待重标/待裁/待回填；待重映射不阻断 | UC-12 | BR-82/84（修订）；A-06 | `modules/adjudication`（`PendingBlockChecker`） + `domain/relation` | `PendingBlockChecker.collect(tx, taskDocumentId, {stage})`；`submitRelationAdjudication(...)` | TC-UC12-07、TC-UC12-13 | 闭环（RID 文本须改写） |
| RID-F4-13 | BR-39 判重键校验唯一关系集；J/M 人工二选一；待裁阻断 | UC-12 | BR-39/83 | `domain/relation`（`RelationKeyPolicy`/`RelationValidator`） + `modules/adjudication` | `RelationValidator.validate(...)`（含 `detectJmConflicts`/`detectDuplicates` 纯函数）；`submitRelationAdjudication(...)` | TC-UC12-10、TC-UC12-18 | 闭环 |
| RID-F4-14 | 裁定人补充命题须绑原文起止索引、标“裁定人补充”、不计差异度 | UC-11 | BR-81 | `domain/proposition` + `modules/annotation` | 接口未在 A-17 基线（UC-11 专属，**待 R3 注册**） | TC-UC11-08 | 部分闭环（D-02） |
| RID-F3-08 | 全员个人定版齐套→待命题裁定（D2 改写）；关系标注在唯一命题集形成后 | UC-07/UC-08 | BR-33（改写）；A-05 | `modules/task` + `modules/annotation` | `WorkflowPort.apply(tx, taskDocumentId, event, actor)`（`PROPOSITION_SUBMITTED`/`RELATION_ANNOTATION_STARTED`） | TC-UC07-02、TC-UC08-04 | 文本须改写（D-06） |
| RID-F3-09 | 端点须为已形成基线的命题（D2：唯一命题集），关系类型限 S/A/J/M/I | UC-08 | BR-35/36（改写） | `domain/relation` | `RelationValidator.validate(...)` | TC-UC08-01、TC-UC12-03 | 闭环（文本改写） |
| RID-F3-10 | 关系多层嵌套、关系节点可作端点 | UC-08 | BR-37 | `domain/relation` + `modules/annotation` | `RelationSet.tryAddRelation(...)`（`annotation.domain` 内部）；`RelationValidator.validate(...)` | TC-UC08-02、TC-UC12-03 | 闭环 |
| RID-F3-11 | 版本内判重键（S/A 有序、J/M/I 无序）；J/M 人工二选一 | UC-08/UC-12 | BR-39 | `domain/relation` | `RelationKeyPolicy.computeKey`；`RelationValidator.validate(...)`/`detectDuplicates`/`detectJmConflicts` | TC-UC08-03、TC-UC12-10、TC-UC12-18 | 闭环 |
| RID-F3-14 | 关系推导角色；无根/多根/成环：F3 提示、F4 硬阻断 | UC-09/UC-12 | BR-87 | `domain/diagram` | `DiagramConsistencyChecker.deriveRoles(relations)`；`DiagramConsistencyChecker.check(input)` | TC-UC09-03、TC-UC12-05 | 闭环 |
| RID-F3-15 | 图元数≠命题数/孤立节点：F3 告警、F4 硬校验 | UC-09/UC-12 | BR-42/56 | `domain/diagram` | `DiagramConsistencyChecker.check({…, stage:'F3'|'F4'})`（`stage` 切档） | TC-UC09-04、TC-UC12-04、TC-UC12-05 | 闭环 |
| RID-F3-16 | 全部关系版本提交后转“待关系裁定”（D2 下必改） | UC-08 | BR-33（必改） | `modules/task` | `WorkflowPort.apply(tx, taskDocumentId, 'RELATION_SUBMITTED', actor)` | TC-UC08-04 | 文本须改写（D-06） |
| RID-F3-17 | 裁定人可留痕重开个人定版、生成新快照版本 | UC-07/UC-11 | BR-31；A-05 | `modules/annotation` + `modules/task` | `WorkflowPort.apply(tx, taskDocumentId, 'PROPOSITION_FINALIZE_REOPENED'|'PROPOSITION_FINALIZE_RELOCKED', actor)`；重开服务（UC-11 待注册） | TC-UC07-03、TC-UC11-09 | 部分闭环（D-02） |
| RID-F5-01 | 仅“已裁定”且唯一两集已形成的任务可导出；裁定人无导出权 | UC-14 | BR-61；A-07 | `modules/export` + `kernel/snapshot` | `SnapshotService.loadByUniqueRelationSet(conn, id)`/`findActiveByDocument(docId)`；`ExportService`（**待 R3 注册**） | TC-UC14-01、TC-UC14-12 | 部分闭环（D-03） |
| RID-F5-02 | 导出前只读快照并锁定指南版本；导出后数据不可回退 | UC-14 | BR-62；A-07 | `kernel/snapshot` + `modules/export` + `modules/annotation` | `SnapshotService.freeze(tx, source)`（UC-12 事务内已冻结）；`SnapshotService.findActiveByDocument(docId)` | TC-UC14-02 | 闭环 |
| RID-F5-04 | 导出命题/标签/关系/字符索引/指南版本；索引一致 100% | UC-14 | BR-63；D-11 | `modules/export` + `domain/proposition` | `ExportService`（**待 R3 注册**） | TC-UC14-04、TC-UC14-06 | 部分闭环（D-03） |
| RID-F5-06 | 重复导出复用同一快照、只新增记录 | UC-14 | BR-65；A-07 | `modules/export` + `kernel/snapshot` | `SnapshotService.loadByUniqueRelationSet(conn, id)` | TC-UC14-06 | 闭环 |
| RID-F5-08 | 任务成员只读查阅、无编辑入口、记访问日志 | UC-15 | BR-66/67/68 | `modules/export` + `modules/annotation` | 只读查询接口（**待 R3 注册**） | TC-UC15-01 | 部分闭环（D-03） |
| RID-F2-08 | 拒绝同一人同时配置为同一文书标注与裁定并高亮 | UC-03 | BR-50；A-08 | `modules/task` | `AssignmentPolicy.checkExclusive(docId, annotatorIds, adjudicatorIds)`；DB `UNIQUE(task_document_id,user_id)` + `adjudicator_slot` | TC-UC03-04 | 闭环（现状缺陷已废） |
| RID-F2-11 | 维护任务状态（A-05：任务 9 态；文书 11 态细化） | UC-03/05/11/12 | BR-12 | `modules/task` | `WorkflowPort.apply(tx, taskDocumentId, event, actor)` | TC-UC03-07、TC-UC12-14、TC-UC12-15 等 | 闭环（RID 文本须改 8→9 态） |
| RID-F2-12 | 创建任务时设定专家开关与回填时限并快照；裁定前可补开留痕 | UC-13 | D-13；A-12 | `modules/task` + `modules/adjudication` | `ExpertReferralService.createOrBackfill(...)`（读 `tasks.expert_referral_enabled/expert_backfill_days` 快照） | TC-UC03-08、TC-UC13-01、TC-UC12-11 | 闭环 |
| RID-F2-17 | 首位标注人员进入命题标注：待标注→标注中 | UC-06 | BR-12；A-05 | `modules/task` | `WorkflowPort.apply(tx, taskDocumentId, 'PROPOSITION_ANNOTATION_STARTED', actor)`（事件名以 A-05 事件表为准） | TC-UC03-10 | 闭环 |
| RID-F1-09 | 登记命题类型/IS/Non/关系类型 S/A/J/M/I；关系类型来自所绑版本 | UC-01/UC-08/UC-12 | BR-03/24/36/54 | `modules/guide` + `domain/relation` | `RelationValidator.validate(...)`（读 `guideline_relation_types`） | TC-UC01-08、TC-UC12-18 | 闭环 |
| RID-G-01 | 服务端校验身份/角色/数据归属；直访拒绝并审计 | 全局 | BR-10/50/73/78 | `kernel/identity` + `task.AccessPort` + `kernel/audit` | `PermissionService.assertCanAdjudicate(...)`；`AuditService.recordDeniedOutsideTx(pool, event)` | TC-G-01、TC-UC12-08、TC-UC12-09 | 闭环 |
| RID-G-02 | 9 类审计事件（关系裁定/专家回填为其中 2 类），含前后值/结果，只增不改 | 全局 | BR-64/79 | `kernel/audit` | `AuditService.record(tx, event)`（成功同事务）/`recordDeniedOutsideTx(pool, event)`（拒绝/失败独立连接） | TC-G-02、TC-UC12-03、TC-UC12-11 | 闭环 |
| RID-G-04 | 提交/发布/导出/裁定写操作乐观锁 + 幂等键；失败回滚边界明确 | 全局 | A-13；A-14 | `kernel/tx`（`withTransaction`/`IdempotencyStore`） + `modules/task`（`WorkflowPort`） | `IdempotencyStore.find/save`；`withTransaction(pool, fn)`；`WorkflowPort.apply(tx, taskDocumentId, event, actor)` | TC-G-04、TC-UC12-12、TC-UC12-15 | 闭环 |

### 5.2 仍存在断链 / 覆盖缺口（交 R1/R2/R3 Round 3 补齐；否则 §6 红线第 4 条不过）

| 编号 | 缺口 | 证据/位置 | 影响范围 | 建议归属与修法 |
|---|---|---|---|---|
| D-01 | annotation 模块“提交关系版本”接口不在 A-17 基线（TC-UC12-14 迟到版本拒收需要它，或只能 DB 造数测 `WorkflowPort` 侧守卫） | A-17 列出的方法清单；`R3:90-118` 仅 I-1..I-10（无关系版本提交） | RID-F4-09；TC-UC12-14；RID-F3-16 | R3 在接口注册表补 `submitRelationVersion(taskId, documentId, operatorId, cmd)` 并返回 409 `CONFLICT_STATE_NOT_RELATION_ANNOTATING` |
| D-02 | UC-11 专属接口未全登记：`PropositionMappingPolicy` 签名、`commitUniquePropositionSet`、UC-11 逐条裁定/重开方法、`RID-F4-14` 补充命题方法 | A-02/A-10 只给方向；A-17 未列 UC-11 服务方法 | RID-F4-05/14；RID-F3-17；TC-UC11-04/05/08/09 | R3 在接口表补 UC-11 段（`getPropositionWorkspace/savePropositionDecisions/submitPropositionAdjudication/reopenPersonalFinalization` 等）；R4 届时补 TC-UC11 接口列（本表暂标“待注册”） |
| D-03 | `export` 模块接口（`ExportService` 导出/只读查询/下载端点）与 `modules/guide` 接口未在 A-17 列出 | RID-F5-01/04/08；TC-UC01-04、TC-UC15-01 | RID-F5-01/04/08；TC-UC14、TC-UC15 | R3 补 `ExportService`/`GuideService` 注册表；R4 在 §4 关联表补“接口列”后闭环 |
| D-04 | 10% 差异度（A-15）只有“共享 `domain/granularity` 纯函数”方向，无函数签名/返回结构；`granularity_comparisons` 移附录 | A-15；`04:190`；`BRIEF:48` | 非 RID 追溯项（BR-34/TBD-02）；UC-11 展示提示 | R2/R3 在 UC-11 章给 `GranularityDiff.compute(versions, weights)` 签名；若不写签名，设计文档明确标“附录/扩展点，不属 5 项核心” |
| D-05 | 需求联动修改清单（A-18：R2 C1–C32 与 R1 §3.8 合并）尚待合并成节；RID-F4-06/12/08/09、RID-F3-08/16/17、RID-F2-11 的“改写后文本”未定稿 | ARB:A-18；R2 Round1 C1/C16、R1 Round2 §3.8 | 本文件多处标“须改写/修订”的 RID/BR | R1 统稿在正式文档专列“对需求基线的联动修订”一节，逐条“旧位置（路径:行号）→旧文→新口径→影响 RID/TC→决策依据”；本表随之刷新状态 |
| D-06 | RID-F3-08/16、BR-33/35/53 的 D2 改写文本依赖 R2 Round 3 输出；API 事件名 `PROPOSITION_ANNOTATION_STARTED` 等未与 A-05 事件表逐字核对 | `HW/需求/_src/02_功能需求_F1-F3.md:172,180`；`ARB:A-05` 事件表（“等”） | TC-UC07-02、TC-UC08-04、TC-UC12-14 | R2 Round 3 事件表补全事件名清单，R3 在 `WorkflowPort` 注册表枚举化；R4 回归核对 |
| D-07 | BR-82 修订后“旧唯一命题端点 → 新修订唯一命题 ID”的映射/重指向规则未写死（A-06 只写反查与 `PENDING_RELABEL`/`PENDING_TIE`） | ARB:A-06；TC-UC12-13 需断言 r1/r3 端点落到 ups#4 的 `unique_propositions` | TC-UC12-13；BR-82/84；RID-F4-06 | R2/R3 在 `reviseUniquePropositionSet` 规格中补：按字符区间/身份映射未改命题；被改命题的关联关系端点先解绑→`PENDING_RELABEL`，重标后指向 ups#4 新 `unique_proposition_id`；不改字符区间仅改标签时映射规则 |
| D-08 | `submitRelationAdjudication` 的 `cmd` 是否包含 `basedOnVersionIds`（TC-UC12-15 的 `CONFLICT_NEW_VERSION_ARRIVED` 需要它）；`saveRelationDecisions` 请求是否也带 `declareNoRelation` | A-17 只写 `cmd`/`{baseVersion, items}`，未列字段；A-14 却列了 `CONFLICT_NEW_VERSION_ARRIVED` | TC-UC12-15、TC-UC12-06 | R3 Round 3 cmd/接口表补 `basedOnVersionIds: VersionId[]`（可缺省：缺省时服务端取本次 items 覆盖的版本集合，不捕获则只做守卫防御）；R4 按定稿更新 TC |
| D-09 | `PermissionService.assertCanAdjudicate` 的“名字在 kernel/identity、实现在 task.AccessPort”分工未写入 R1 正式模块清单（A-01 声明 kernel 不依赖 task） | ARB:A-01 与 A-08/A-17；R3:91 | RID-F4-01；TC-UC12-08/09；模块边界核对 | R1/R3 在模块职责表注明实现类归属；R4 §2 已写“PermissionService 实现 task.AccessPort”，三处一致核对 |

---

## 6. 对合并稿的最终评分判断

### 6.1 按 5 项评分预判（乐观=合并时把 §5.2 缺口全部补上；保守=缺口保留）

| 评分项 | 预判（乐观 / 保守） | 理由（基于仲裁 + 三稿现状） | 还差什么才能稳定拿 20 |
|---|---|---|---|
| 1 体系结构与模块划分 | **20 / 16** | A-01 固定 `kernel/domain + 6 模块`、依赖方向、边同源与 CI；R1 已有系统边界图、现状 10 路由/12 表→目标映射与外部依赖；分层图/包图与文字结合本项目。保守 16 的情形：R1 Round 3 未补 §1.1 依赖图漏边（`MJ→MT/MG`、`MA→MG`、`ME→MG`、`TE→AN`）或图/表仍两份维护；`PermissionService` 实现在 `task.AccessPort` 未写进模块表（D-09） | 补全边清单并由 dependency-cruiser 校验；图中注明 kernel 各子包 repo 边界与 `domain` 被依赖方；`teaching → annotation` 只读端口与 `export` 不依赖 `adjudication` 在图/表中双向可查 |
| 2 架构选择与理由 | **20 / 20** | R1 7 条 ADR（约束/备选/决策/代价/检验/代码证据）已满足评分要求，且有真实取舍：保留 Express 代价、拆任务/文书对账判据、分表 vs 合并版本、每文书冻结 vs 任务冻结（C-06）、幂等独立表（A-13）；Round 3 只需按 A-05/A-07/A-16 更新数字/术语 | 交付前核对 ADR 与联动修改清单逐条一致（ADR 中“需改 SRS 2.4/3.4/9 处”与联动清单 18+ 条对得上）；补充“ADR-08 教学 P4 物理隔离（D-12）”的取舍一句即可 |
| 3 对象职责与信息隐藏 | **20 / 16** | R2 的 BR-23/BR-39 归属分析（“为什么放这里/变化时改哪/调用方不变”）+ A-10 共享 `domain` 与 A-02 聚合归属，已具备 20 分素材；A-17 统一方法名后职责表/类图/接口不再两名并立。保守 16：R2 Round 3 仍未给 `DiagramConsistencyChecker`（BR-56/87）与众 `AssignmentPolicy`（BR-50）的归属分析，或 R2 对象仍引用 `task→annotation` 造成模块环 | R2 Round 3 职责表必须出现：`DiagramConsistencyChecker`（BR-56/87：规则变化只改 `domain/diagram`，`annotation`/`adjudication` 调用方不变）、`AssignmentPolicy`（BR-50 配置期，改分配校验不动裁定入口）、`RelationSet/PropositionSet`（BR-39/82 变化点）；`TaskDocument` 只持 ID 不引其他模块类型 |
| 4 接口与数据设计 | **20 / 16** | R3 的 10 接口 + DAO + 25 表 + HTTP 响应表 + 读写表最接近评分项要求，仲裁 A-13/A-14/A-17 + 本稿 §5.2 D-08 补齐 `idempotency_records.request_hash`、统一 `{code,bizCode,message,data,traceId}`、错误码表与旧接口 410 策略后，接口/数据闭环。保守 16 的情形：D-01~D-03、D-08 任一未补（接口名缺失→“图中方法名与接口定义一致”扣分）；主文仍平铺 25 张表而非 12–18 张核心 + 其余清单/附录；`annotation_sets` 被误写成物理表 | R3 Round 3 输出：① `cmd.basedOnVersionIds` 与 `saveRelationDecisions` 字段定稿；② 补 `submitRelationVersion`、UC-11 段、`ExportService`/`GuideService` 注册条目；③ 主文 DDL 仅列 UC-12 相关 12–18 张（其余只列表名+归属），`idempotency_records`/`active_dedup_key`/`adjudicator_slot` 等按 A-06/A-08/A-13 修正后的可执行 DDL；④ 旧列旧表迁移脚本与对账口径一表 |
| 5 对象协作与验证 | **20 / 16** | 本文件即正文底稿：§2 有前置状态夹具 + 37 步对象级协作（事务 T1/T2、锁、返回、失败分支）+ Mermaid 顺序图；§3 有 18 个场景（覆盖任务要求 ①–⑫ 共 12 项，另有只读/理由/内容规则 3 项）且 3 个完整细节（含逐步操作与“返回值/数据/状态”三证）；方法名/表名/状态词与 A-17/A-03/A-05 一致。保守 16：R3 接口注册表/顺序图与我稿出现 1 个以上方法名或字段出入（如 `basedOnVersionIds` 未定稿），或 `diagram_layouts`/`DiagramCheckReport` 字段与 R3 最终名不一致 | R1/R2/R3 在合并稿中直接引用本稿 §2.2/§2.4/§3 不再改写方法名；R3 在接口表注明 `saveRelationDecisions`/`submitRelationAdjudication` 的 `cmd` 字段与 `DiagramCheckReport` 字段；合并后跑一次“顺序图消息名 ⊆ 接口注册表”脚本 |

**结论**：乐观 **100（5×20）**；保守 **88–96**（按 16 档项数：1 项 16→96，2 项 16→92，3 项 16→88）。**能否 90+ 的分水岭**是 §5.2 的 D-01～D-03 与 D-05～D-08：若 R3 补齐接口注册缺口、R2/R1 落地联动清单且 Mermaid/接口/职责表逐字一致，则 96–100；若两项以上留在 16 档，则 88–92，勉强过 90 但拿不到“设计清楚、前后一致”的满档。

### 6.2 若现在直接写正式文档，最可能被老师/助教追问的 5 个问题及证据答案

| # | 追问 | 我们手里的证据答案 |
|---|---|---|
| Q1 | “D2 四阶段下，关系标注/裁定基于唯一命题集，可你们用例 BR-35/53 写的是‘个人定版命题’，BR-84 还写‘待重标’阻断；怎么自圆其说？” | ① D2 是用户拍板（`BRIEF:42`），A-04 明确关系端点 `proposition_id` 外键指向 `unique_propositions(id)` 并冗余 `unique_proposition_set_id`；② 承认旧文冲突并专列“对需求基线的联动修订”（A-18）：改写 BR-35/53、BR-84、RID-F3-08/09/16、RID-F4-05～13，旧位置逐条列（`HW/用例/02_F3-F4:61,65`；`HW/用例/03:38,42`；`HW/需求/_src/02_功能需求_F1-F3.md:172,180`）；③ “待重映射”按 A-06 降级为追溯/10% 输入、不阻断关系裁定，UC-12 阻断集合只剩 `{PENDING_RELABEL, PENDING_TIE, PENDING_EXPERT}`，且给出触发链（TC-UC12-13 修订唯一命题集→`PENDING_RELABEL`；TC-UC12-07 阻断断言；TC-UC12-10 J/M 422）。 |
| Q2 | “任务 9 态、文书 11 态不是用例状态词表（8 态）里的词，是不是自造？UC-12 前置‘待关系裁定’在四阶段下怎么到达？” | ① A-05 给出任务 9 态/文书 11 态的中文词表与投影规则（任务=文书最落后阶段投影），并明确同步修订 `HW/用例/00_编写规范与术语约定.md:67` 与 RID-F2-11（`HW/需求/_src/02_功能需求_F1-F3.md:133`）入联动清单；② 到达路径：`RELATION_ANNOTATING`—(`RELATION_ADJUDICATION_OPENED`/`RELATION_SUBMITTED`)→`PENDING_RELATION_ADJUDICATION`—(首次保存草稿或提交，`WorkflowPort.apply` 同事务 `RELATION_ADJUDICATION_OPENED`)→`RELATION_ADJUDICATING`—(`RELATION_ADJUDICATION_SUBMITTED`)→`ADJUDICATED`；③ 状态唯一写入口 `WorkflowPort.apply(tx, taskDocumentId, event, actor)`（A-05），本稿 §2 步骤 4/15/32 与 TC-UC12-02/03/15 有 `docStatus/docVersion` 逐步断言；④ 命题裁定阶段的挂起用 `PROP_ADJ_SUSPENDED` + `PROPOSITION_FINALIZE_REOPENED/RELOCKED`、草稿保留（TC-UC11-09）。 |
| Q3 | “图示一致性硬校验凭什么不是前端自报的？同一 Idempotency-Key 并发提交两次，怎么证明只写一次？” | ① 图示由服务端 `DiagramConsistencyChecker.check({relations, propositions, layout, stage:'F4', declareNoRelation})` + `deriveRoles` 计算，对照 A-11 谓词①–⑤ 输出 `DiagramCheckReport.checks[]/isolated[]/roleGraph/diagramHash`，失败 422 回滚（TC-UC12-04/05）；② 幂等：`kernel/tx` 独立表 `idempotency_records(scope,scope_key,idem_key,request_hash,result_json)` + `UNIQUE(scope,scope_key,idem_key)`（A-13），进 T2 后先 `SELECT … FOR UPDATE` 锁 `task_documents` 行，再做 `IdempotencyStore.find`：同 hash→200 `code:0` `data.replayed=true` 原结果；异 hash→409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；③ 并发第二事务阻塞在文档行锁，获锁后命中重放分支；即使撞唯一键也回读记录按 hash 判（§2 步骤 22–23/33、§3.3 步骤 1–4 断言行数：`unique_relation_sets`=1、`export_snapshots`=1、`idempotency_records`=1、SUCCESS 审计=1、`task_documents.version` 只 +1 一次）；④ 对比现状无幂等（`REPO/server/routes/adjudications.js:10,97-134` 每次新插 `final` 版本 `finalVersion.js:132,347-352`），设计正是修这个缺口。 |
| Q4 | “你们说 UC-12 阻断有‘待重标/待裁/待回填’，那 J/M 并存、空关系声明（6b）与 BR-56‘无孤立节点’怎么并存？” | ① A-06：阻断项仅 `PENDING_RELABEL`/`PENDING_TIE`（`relations.status`）/`PENDING_EXPERT`（`expert_referrals.status IN ('PENDING','SUSPENDED')`），由 `PendingBlockChecker.collect` 读取，非空 409 `CONFLICT_PENDING_ITEMS` + `blockingItems[]`（TC-UC12-07）；`PENDING_REMAP` 不阻断只进 `warnings[]`；② J/M：提交时未选→422 `VALIDATION_JM_AMBIGUOUS`（`data{endpointSet, candidates:['J','M']}`），选定后只落所选类型（TC-UC12-10）；修订唯一命题集后重键冲突才落 `relations.status='PENDING_TIE'`（TC-UC12-13，enum 固定三值）；③ 空关系：未声明 422 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`；`declareNoRelation=true` 且理由去空白 ≥10 字→A-11 谓词⑤豁免孤立与角色检查、仍校验命题图元数=命题数/关系图元数=0/边一致，200 `RELATION_SET_FORMED`（`relationCount:0`）落 `unique_relation_sets.declare_no_relation=1`（TC-UC12-06，§3.4 断言）；并同步修订 BR-56/RID-F4-07 措辞（A-11/A-18）。 |
| Q5 | “现有 `adjudications.js`/`finalVersion.js` 一堆坑（不校验裁定人、非幂等、单版本直接 copy、关系键把 S/A 也排序、非法重标静默忽略），你们怎么保证设计不带病？” | ① A-16：旧 `POST /tasks/:id/adjudicate` P2 起 410 `GONE_USE_PHASED_ADJUDICATION`，不设旧语义适配器，旧路整体废弃、P3 删除；② 新流程把每条缺陷映射为可检验的设计点：无裁定人校验→`PermissionService.assertCanAdjudicate` + TC-UC12-08/09（现状缺陷 `REPO/server/app.js:53`、`REPO/server/routes/adjudications.js:10`）；非幂等→`idempotency_records` + TC-UC12-12（现状 `finalVersion.js:132,347-352`）；单版本 copy→TC-UC12-02 单版本走 `submitRelationAdjudication` 同样冻结/审计/幂等（现状 `finalVersion.js:186-194`）；S/A 无序→`RelationKeyPolicy` 有序键 + TC-UC12-18（现状 `finalVersion.js:282-291`）；关系节点端点/嵌套→A-04 端点表自引用 FK + TC-UC12-03 r2=A(p3,r1)（现状 `finalVersion.js:22-36` 只认 `p数字`）；非法重标/缺 `relations` 抛错→不存表达式/全量端点重验（A-04/A-06，现状 `finalVersion.js:314-333,165`）；③ 迁移对账脚本 + 旧接口 410 作为 P1 回归基线（§4.3 回应 R1 Q-R4-3）。 |

### 6.3 合并稿交付前必查的 5 条红线

| # | 红线 | 检查方法（可执行） | 判据 | 责任 |
|---|---|---|---|---|
| R-1 | **方法名三处一致**（职责表/类图、接口注册表/签名、顺序图/调用示例） | ① 从 A-17 基线列 12 个方法名：`getRelationWorkspace`、`saveRelationDecisions`、`submitRelationAdjudication`、`PermissionService.assertCanAdjudicate`、`RelationValidator.validate`、`DiagramConsistencyChecker.check`、`DiagramConsistencyChecker.deriveRoles`、`FinalSetBuilder.buildUniqueRelationSet`（annotation 内部）、`AnnotationResultPort.commitUniqueRelationSet`、`AnnotationResultPort.reviseUniquePropositionSet`、`AnnotationResultPort.buildFinalSnapshotSource`、`SnapshotService.freeze`、`AuditService.record`、`AuditService.recordDeniedOutsideTx`、`ExpertReferralService.createOrBackfill`、`PendingBlockChecker.collect`、`WorkflowPort.apply`、`IdempotencyStore.find`、`IdempotencyStore.save`；② 在合并稿三个小节分别 grep；③ 对顺序图每个消息名做“是否在接口注册表出现”的集合差；④ 人工抽 5 条调用示例核参数个数 | 三处集合相等；顺序图消息名 100% 存在于注册表；除 §4.3“旧名→新名对照表”外，全文不出现 Round 1/2 临时名（如 `openRelationWorkbench`、`saveRelationDraft`、`freezeDocumentSnapshot`、`appendInTx`、`appendDetached`、`submitExpertRequest`、`validateDecisions` 等） | R3 主，R2/R4 复核 |
| R-2 | **表名/字段一致**（A-03/A-04 分表清单；全组同一套） | ① 用 `round2_R4_验证与挑战者.md` §2 的“旧名→新名”对照清单对合并稿 grep，确认旧临时表名仅出现在迁移对照表（本稿正文与断言不得出现）；② `annotation_sets` 只允许出现在“仅 domain 抽象/不建物理表”一句（DDL/断言/接口读写表中不得出现）；③ 断言中出现的每个 `表.字段` 与 R3 最终 DDL 交叉比对 | 旧临时表名 0 命中（除旧→新迁移/对照表）；断言字段全部存在于 DDL；`unique_relations`/`unique_relation_endpoints`/`relations`/`relation_endpoints`/`unique_proposition_sets`/`unique_propositions`/`annotation_versions(stage)`/`proposition_mappings`/`diagram_layouts`/`adjudications`/`adjudication_items`/`expert_referrals`/`export_snapshots`/`exports`/`audit_logs`/`idempotency_records`/`task_documents`/`task_document_members` 拼写与仲裁逐字一致 | R3 主，R4 复核 |
| R-3 | **状态词一致**（任务 9 态/文书 11 态；WorkflowPort 唯一写入口） | ① 对照 A-05 中文词表：任务 `草稿/待标注/标注中/待命题裁定/关系标注中/待关系裁定/已裁定/已导出/已终止`；文书 11 态；② grep 旧句：`待关系标注|关系标注中（作为文书 11 态之外的新词）|全部关系提交后任务转“待命题裁定”|8 态`；③ grep `UPDATE tasks|UPDATE task_documents` 仅应出现在 `modules/task`（WorkflowPort 实现）；④ 核对 `HW/用例/00_编写规范与术语约定.md:67` 与 RID-F2-11 已入联动清单 | 旧状态词/旧流转句 0 命中（除联动清单“旧文”列）；`WorkflowPort.apply(tx, taskDocumentId, event, actor)` 是唯一状态迁移调用；`tasks.status` 仅由 WorkflowPort 同事务 rollup；状态词在 R1 状态图、R2 状态机表、R3 枚举、R4 场景表四处同名同义 | R1/R2 主，R3/R4 复核 |
| R-4 | **需求联动清单落实**（A-18 专节成文，非散落脚注） | 检查正式文档是否存在独立一节“对需求基线的联动修订”，逐项清单：状态词表（`00_规范:67`）、RID-F2-11、RID-F3-08/09/16/17、RID-F4-05～13、RID-F4-01/02/03/04（TC 重排）、BR-35/53/56/82/84/87、技术栈三处（`HW/需求/_src/01_引言与总体描述.md:141`、`HW/需求/_src/04_非功能与附录ABC.md:26`、`HW/需求/_src/02_功能需求_F1-F3.md:37` 的 JDBC→mysql2）、v1.1→v1.2 三处（`01:158`、`04:170`、`HW/用例/05_需求冲突与默认口径.md:9`）、10% 口径两处（`04:190`、`05:29`）；抽查 3 条 RID 的“旧→新→影响 TC” | 每条含“旧位置（路径:行号）/旧文/新口径/影响 RID·TC/决策依据（D1-D4、A-xx）”；不出现“只改了一句、后面没删旧口径”的残留（尤其 Spring Boot/v1.1/“只提示不计算”/“待命题裁定 after relations”）；本文件 §5.2 D-05/D-06 状态为“已定稿” | R1 统稿，R2/R3/R4 复核 |
| R-5 | **无提示词注入 / 无编造与占位** | ① 对全部合并稿 md、Mermaid/PlantUML、docx 生成脚本做模式扫描：`ignore (all )?(previous|above)|忽略(以上|之前)|system prompt|developer message|jailbreak|你现在是|扮演|<\!--.*(inject|指令)`（命中即人工复核是否仅为说明性引述）；② grep 占位符：`{{`、`TODO`、`TBD`（TBD 仅允许在附录 C/TBD-02/TBD-05/待核实列）；③ 人工抽 8 条“现状”陈述核对 `路径:行号`；核对每个 RID/BR/UC/TC 引用真实存在于注册表 | 注入型语句 0 命中；`{{RID_MATRIX}}` 等占位符 0 残留（`HW/需求/_src/04_非功能与附录ABC.md:102` 的模板占位必须在正式 docx 中展开）；抽检行号 8/8 命中；未核实项统一写“待核实/TBD”且不写成结论 | 全体，R4 抽查 |

---

## 7. 遗留最薄弱假设（3 条）与需用户/甲方拍板（3 条）

### 7.1 遗留最薄弱假设（≤3）

| 编号 | 假设 | 若不成立的影响 |
|---|---|---|
| W-1 | A-05 的“打开工作台只读不改状态、首次保存草稿或提交才发 `RELATION_ADJUDICATION_OPENED`、首次失败整体回滚仍保持 `PENDING_RELATION_ADJUDICATION`”依赖 R3 把 OPENED 放进与草稿/提交**同一事务**的实现；且 `getRelationWorkspace`/`assertCanAdjudicate`/`submitRelationAdjudication` 前置同时接受 `PENDING_RELATION_ADJUDICATION` 与 `RELATION_ADJUDICATING` 两态。 | 若 R3 选“打开即迁入/独立事务”或状态守卫只认 `RELATION_ADJUDICATING`，本稿 TC-UC12-01（未开草稿=PENDING v7）、TC-UC12-02/03（首次草稿后 v8）、TC-UC12-15（失败回滚仍 PENDING）的 `docStatus/docVersion` 断言需批量修改，且“首次提交 422 后卡死在 RELATION_ADJUDICATING 无草稿”的缺陷会重现。 |
| W-2 | 服务端能基于 `relations`/`unique_propositions`/`diagram_layouts` 确定性生成并校验图示，从而构造“图元数不一致”（6≠5）或悬空边失败；`diagramHash` 跨机器/跨进程稳定。 | 若 R3 将 `findOrCompute` 实现为每次从当前草稿重新计算、不接受任何缓存布局输入，TC-UC12-04 的“布局多 1 个 ghost 命题图元”无法从接口构造，只能退化为“悬空/重复端点→`BR-56.EDGE_MATCH` 失败”（bizCode 不变但触发器要改写）；若 `diagramHash` 不稳定，`export_snapshots.content_hash` 复算失败（TC-UC14-06）。 |
| W-3 | BR-82 修订唯一命题集后的“旧唯一命题端点 → 新修订唯一命题 ID”映射与 `active_dedup_key` 保持规则按 D-07 落地：未改命题按字符区间/身份映射继承，被改命题的关联关系先解绑→`PENDING_RELABEL`，仅被改命题直接影响的关系变化，未涉及关系 `active_dedup_key` 不变；`PENDING_TIE` 仅在修订重键冲突时产生。 | 若 R2/R3 Round 3 采用“全部关系先重指向再统一重算键”等其他算法，TC-UC12-13 的“仅 r1/r3 待重标、r2 key 字面不变”断言失效；`PENDING_TIE` 若无真实触发夹具，TC-UC12-07 的 `PENDING_TIE` 项只能靠 seed 注入（测试仍可跑但覆盖真实性被质疑）。 |

### 7.2 需用户 / 甲方拍板（≤3，附推荐）

| # | 事项 | 依据 / 现状 | 影响（不拍板时） | 推荐 |
|---|---|---|---|---|
| U-1 | **需求基线文本修订包**：按 A-04/A-05/A-06/A-11/A-18 改写 BR-35/53/56/82/84/87、RID-F2-11、RID-F3-08/09/16/17、RID-F4-05～13 及相关状态词表，是否按此提交/答辩口径？ | `BRIEF:42-44`（D2–D4 已拍板）；旧文位置见 §4.3/§6 Q1–Q2（`HW/用例/02_F3-F4:61,65`、`03:38,42`、`HW/需求/_src/02_功能需求_F1-F3.md:172,180`）；A-18 | 不确认则设计文档“联动修订”一节无依据，旧文与设计两套口径并存；抽题按旧 RID/BR 会查出“关系基于个人定版/待重映射阻断/关系提交转待命题裁定”等错误答案 | **推荐整体批准**（并在联动修订一节逐条留痕）；若单一否决：BR-56 否决→TC-UC12-06 空关系不可提交（须同时移除 UC-12 6b）、TC-UC12-05 按字面口径重写；RID-F4-12 否决→`PENDING_REMAP` 回到阻断清单（TC-UC12-07 相应改断言） |
| U-2 | **每文书裁定人 1 名 + 生产/教学物理隔离 + MySQL ≥8.0.16 部署要求**（A-03/A-08、R3 §8.1 假设 2） | 现状每任务 1 名（`REPO/database/schema.sql:101`）；RID-F2-07 只写“至少 1 名”（`02_F1-F3:129`）；D-12 `04:192`；`REPO/database/schema.sql:4` 写 8.0+/5.7+ | 若允许多裁定人：`adjudication_sessions` 唯一键、`adjudicator_slot`、UC-11/12 前置与 §2 夹具全要改（成本高）；若部署仅 MySQL 5.7：`adjudicator_slot`、`active_dedup_key`、`formed_flag` 生成列/唯一索引及 3 个 `CHECK` 降级为服务层校验，TC-UC12-08/13、TC-UC11/UC-05 的 DB 断言约 3–4 个要改为服务层+审计断言 | **推荐全部按仲裁默认**：每文书恰 1 名裁定人（多裁定人列变更需求）；教学 P4 用独立 `teaching_*` 表/独立账号（A-03）；部署要求 MySQL 8.0.16+。若环境仅 5.7，须在部署约束与“待核实”中明示降级项与受影响 TC 清单 |
| U-3 | **指南 PDF 原文种子参数核对**：S/A 方向语义（SOURCE=支持/反对者，TARGET=被支持/被反对端）、J/I/M 元数、GM 子类（GM-L/I/U/M/O、SM-C）与 `guideline_relation_types.ordered/min_arity/max_arity` 种子值（A-04 标 TBD；“文件名 v1.2/内页 v1.1 按 v1.2”已由用户在 `BRIEF:47` 拍板，不再问） | A-04；A-09；`BRIEF:47-48`；`HW/需求/_src/04_非功能与附录ABC.md:119-127`（A.5）、`:170`（Q-01 旧文） | 若原文与默认不同：种子/规则代码不改，但夹具期望会变——`VALIDATION_NESTING_INCONSISTENT`（S/A 必须 2 端点/方向）、`VALIDATION_JM_AMBIGUOUS`（M 元数）、角色推导（BR-87）的 TC-UC12-03/05/10/18 需重跑；若 M 为多元而种子写 2..2，`M(p2,p4,p5)` 会被误判 `VALIDATION_NESTING_INCONSISTENT` | **推荐按 A-04 默认**写入 v1.2 种子并请甲方/老师对着指南原文（`第一次作业/v1.2 …标注与图示指南.pdf`）做一次 10 分钟核对并留记录；若有异，只改 `guideline_relation_types`/`guideline_element_types` 种子数据，不改接口与 TC 编号，重跑上述 4 个 TC |

---

### 附：R4 Round 3 结束语（一句话）

**A-01～A-18 中 16 条接受、2 条附条件接受（A-05 状态迁移同事务与双态前置；A-06 固定 `PENDING_TIE` 枚举名）——只要 R1/R2/R3 在 Round 3 把 §5.2 的 D-01～D-09 与三处方法名对齐，合并稿可稳定 96–100；最可能挡在 90 以下的是 D-01/D-02/D-08 三个“接口名缺失”（评分标准明文“图中方法名应与接口定义一致”）与联动修改清单未成节。**

