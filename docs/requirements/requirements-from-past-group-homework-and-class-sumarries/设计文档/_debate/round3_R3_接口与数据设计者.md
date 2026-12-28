# Round 3 · R3 接口与数据设计者（最终定稿）

> 依据：`round2.5_arbitration_draft.md` A-01～A-18、四份 Round 1 草案与 Round 2 交叉质询；本文件为评分项 4「接口与数据设计」最终章节，可直接合并进设计文档正文。
> 口径：D1（Node/Express + MySQL + Vue3）、D2（四阶段）、D3（一任务多文书、独立数据池）、D4（现状→目标+分期）；指南默认 v1.2；所有字符索引为 UTF-16 码元闭开区间 `[start,end)`（D-11，`round0_brief.md`；`需求/_src/04_非功能与附录ABC.md:191`）。
> 证据约定：`server/…`、`database/…` 相对仓库 `legal-argument-annotation-system/`；A-xx 为仲裁草案编号；RID 为 SRS v1.1 编号；BR 为用例 v1.0 编号；本文接口表不写具体 TC 编号（A-18：TC 由 R4 统一重排）。

---

## 1. 对仲裁 A-01～A-18 的表态

**无反对项**（0 条反对）。`A-03` 采纳主控裁定：生产物理模型回到**分表**，本人 Round 2 提出的 `annotation_sets` 统一物理表方案**撤回**，仅保留为 `domain` 层统一抽象；`A-17` 命名基线回到本人 Round 1 的接口名，Round 2 §4.3 改名表作废。

| 编号 | 表态 | 一句话理由（证据） | 对自身产物的具体影响 |
|---|---|---|---|
| A-01 | 接受 | 模块/内核/纯规则分层与依赖方向一致（R1-1 §1.4；`round0_brief.md:24` 要求依赖方向可核验）；`adjudication → annotation` 单向满足我事务设计 | §2 接口“归属模块”改用 `kernel/*`、`server/domain/*`、`modules/{task,annotation,adjudication,export,guide}`；原 `services/`、`dao/` 映射为模块内 `service/`、`repo/` |
| A-02 | 接受 | 过程归 `adjudication`、结果集归 `annotation`；端口透传 `tx` 不自行提交，与 R3-1 §2.5 事务边界一致（R1-1 L165-167；BR-82/84） | `FinalSetBuilder` 降为 `annotation` 内部实现，经 `AnnotationResultPort` 暴露；`submitRelationAdjudication` 伪代码改为调用端口，不直接写 `propositions/relations/unique_*` |
| A-03 | 接受（撤回统一物理表） | 分表使端点表 FK 直接指向 `unique_propositions`/`unique_relations`，天然消除 R2 单容器“端点域靠服务层”的缺口（R2-1 L268；BR-83/82）；`annotation_sets` 只留 `domain` 抽象，教学用 `teaching_*` 物理隔离（D-12） | §3 删除 `annotation_sets`、恢复 `annotation_versions`+`propositions`+`unique_*` 分表共 25 张完整 DDL；§2 DTO/DAO 改为按集类型区分的 `UniquePropositionSetDTO/UniqueRelationSetDTO`；`RelationSet.tryAddRelation` 仍是共享域校验但写库走分表 repo |
| A-04 | 有条件接受 | 接受端点表结构与 FK→`unique_propositions`（D2 关系基于唯一命题集，BR-53/BR-83）；**条件**：用冗余基线列 + 复合 FK 把“端点属于该关系版本基线唯一命题集”落到 DB（§3.4），需 MySQL 8.0.16+ | `relation_endpoints`/`unique_relation_endpoints` 重写：增 `endpoint_role`、`ordinal`、自引用 CHECK、`UNIQUE(rel,prop/child)`；FK 改指向 `unique_propositions`；`relations.endpoints`/`expression` 移除；`DiagramConsistencyChecker` 输入改用端点结构 |
| A-05 | 接受 | 任务 9 态/文书 11 态与 R2 投影规则一致（R2-1 L57-80）；关系裁定迟到版本拒收 409 消除并发歧义 | `tasks.status` 改 9 值、`task_documents.doc_state` 改 11 值；`getRelationWorkspace` 允许 `PENDING_RELATION_ADJUDICATION` 或 `RELATION_ADJUDICATING` 且**只读不改状态**；首次 `saveRelationDecisions`/直接 `submitRelationAdjudication` 经 `WorkflowPort.apply('RELATION_ADJUDICATION_OPENED')` 再迁移；DTO 同返 `docStatus/taskStatus/docVersion` |
| A-06 | 接受 | 接受 D11（关系裁定中修订唯一命题集）为 `PENDING_RELABEL` 唯一正常触发；阻断集 `{PENDING_RELABEL,PENDING_TIE,PENDING_EXPERT}`，`PENDING_REMAP` 不阻断（R2-1 L96/L164；R4-1 L368；BR-82/84） | 新增接口 `revisePropositionSet`；`relations` 增 `status/status_reason/active_dedup_key`；`unique_proposition_sets` 增 `revision_no/supersedes_set_id/formed_flag`；`PendingBlockChecker.collect` 去掉 `PENDING_REMAP`；修订需旧唯→新唯映射（`proposition_mappings.source_unique_proposition_id`） |
| A-07 | 接受 | 快照归 `kernel/snapshot`、内容装配置于 `annotation`、提交事务内按文书冻结（BR-62/65；R4-1 L54/L93） | `SnapshotService.freeze/loadByUniqueRelationSet/findActiveByDocument` 列入注册表；`export_snapshots UNIQUE(unique_relation_set_id)`；`exports` 增 `task_document_id NULL/snapshot_id NULL/manifest_json`；`/exports` 静态目录下线 |
| A-08 | 有条件接受 | 单表+角色+结构唯一键守 BR-50 正确（BR-50；`tasks.js:303-322,586-612` 静默删除被废除）；**条件**：默认“每文书恰 1 名裁定人”列入 §6 拍板项 D-01 | `task_document_members` 不含 `active`（改硬删除+审计）、保留生成列 `adjudicator_slot` 唯一键；`PermissionService.assertCanAdjudicate` 组合 `task.AccessPort.check` |
| A-09 | 接受 | 类型表加 `guideline_` 前缀、`type_id`+冗余 code 双写兼顾完整性与导出稳定（BR-24；RID-F1-09） | `guideline_versions/guideline_element_types/guideline_relation_types` 进 DDL 前置；用 `guideline_version_id` 复合 FK 链锁定“类型来自所绑版本”（§3.4）；`labels` 10 行迁为 v1.2 种子 |
| A-10 | 接受 | 共享域放纯规则避免 `annotation→adjudication` 反向依赖（R1-1 L162/L165；R2-1 L29/L309-316） | `RelationValidator`/`RelationKeyPolicy`/`DiagramConsistencyChecker`/`OverlapPolicy` 归 `server/domain/{relation,diagram,proposition}`；`RelationSet/PropositionSet` 归 `annotation.domain`；`FinalSetBuilder` 归 `annotation` 内部 |
| A-11 | 接受 | 空关系声明豁免与“角色错误唯一出口”消除 BR-56/87 与 UC-12 6b 冲突（R4-1 L-12/L272；`03_F4-F6:41`） | `DiagramConsistencyChecker.check/deriveRoles` 输出 `ok/expected/actual/isolated/roleViolations/diagramHash`；BR-87 业务码只在 `DiagramConsistencyChecker` 产生，`RelationValidator` 不产出角色类错误 |
| A-12 | 接受 | 专家不建账号/角色，独立 `expert_referrals` 与 4 个状态符合 BR-58/59/60 | 注册表补 `ExpertReferralService.createOrBackfill`（含 `withdraw`）；`expert_referrals` 独立 CREATE TABLE；超时仅 `SUSPENDED` |
| A-13 | 接受 | 独立 `idempotency_records` 统一覆盖提交/导出/发布（RID-G-04；SRS 3.1.4 `02:54`） | 删除 R3-1 列级 `idempotency_key/result_json`；失败/阻断回滚不留记录；乐观锁两字段 `adjudications.version`+`task_documents.version` 写入 `saveRelationDecisions`/`submitRelationAdjudication`；并修正“MySQL 无 `ON DUPLICATE KEY UPDATE … WHERE`”（见 §2.3、§3.4） |
| A-14 | 接受 | 成功统一 200+`code:0`+`data.replayed` 兼容旧前端（`utils/response.js:1-13`；RID-G-04）；409/422 语义清晰（SRS 3.1.4 `02:55`） | 撤回 R3-1 首建 201；统一信封 `{code,bizCode,message,data,traceId}`；§2.5 响应表与 §2.3 失败列全部按 200/401/403/404/409/422 重写；`send(res, r, traceId)` 为唯一出口 |
| A-15 | 接受 | 10% 算法主输入在 UC-11 才齐全，UC-12 只算关系结构子指标（R2-1 L112；BR-34 `02_F3-F4:43`；BR-44/77） | §5 定稿：共享 `domain/granularity`、两阶段输入、公式与默认参数 TBD-02；缓存 `granularity_comparisons` 降为附录可选表 |
| A-16 | 接受 | 旧 `adjudicate` 无法无损映射 D3/D2，410 最诚实（R4-1 L11；`adjudications.js:10-141`；`finalVersion.js:122-399`） | §4 迁移表按 P2 起 410 `GONE_USE_PHASED_ADJUDICATION`、P3 删；补旧 12 表字段迁移规则与 `legacy_decisions_json` 存档列（§3.3 `adjudications`） |
| A-17 | 接受（撤回 Round 2 改名） | 以 R3-1 接口名为唯一注册表，三处（职责表/接口签名/顺序图）逐字一致（`round0_brief.md:25`；R4-1 L410） | §2 接口名全部恢复 `getRelationWorkspace/saveRelationDecisions/submitRelationAdjudication/…`；`operatorId` 作操作人形参；资源标识统一 `(taskId, documentId)`、返回 `taskDocumentId`；Round 2 §4.3 的 `openRelationWorkbench` 等**作废** |
| A-18 | 接受 | TC 编号唯一契约由 R4 维护（R4-1 L-09/L276）；未重排前写 TC 易三义 | 本文所有接口、响应、场景断言不写 TC-编号，只写 RID/BR+`bizCode`；需求联动清单归 R1/R2 专节 |

---

## 2. 接口注册表定稿（评分项 4 正文）

### 2.1 统一约定

- **风格**：REST + JSON；JWT Bearer（`Authorization: Bearer <token>`，`server/middleware/auth.js:13-31` 验签与 `users.status`）；路由只做参数提取、`send(res, r, traceId)` 与 `PermissionService.assertCanAdjudicate` 前置；业务层为唯一供接口，DAO 为需接口（`routes → service → port/domain → repo`）。
- **响应信封**：`{ code:number, bizCode:string, message:string, data:object|null, traceId:string }`；成功一律 **HTTP 200 + `code:0` + `bizCode:'OK'`**（首次/重放以 `data.replayed` 区分，不引入 201）；失败 `code = HTTP 状态码`，`bizCode` 为稳定字符串；`kernel/http/errors.js` 为唯一映射源；`fail()` 默认 200 仅兼容期存在（`utils/response.js:5-7`，A-14）。
- **HTTP 归属**：401 未认证/过期/禁用；403 无角色/非本文书裁定人/独立性/非成员/无导出权/跨班；404 资源不存在；**409 状态前置、并发、幂等冲突、待清零阻断**（`CONFLICT_STATE_*`、`CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`、`CONFLICT_PENDING_ITEMS`、`CONFLICT_VERSION_STALE`、`CONFLICT_NEW_VERSION_ARRIVED`、`CONFLICT_IDEMPOTENCY_KEY_REUSED`、`CONFLICT_REFERRAL_STATE`、`CONFLICT_EXPERT_REFERRAL_DISABLED`）；**422 请求内容规则校验**（`VALIDATION_*`：重叠/越界/非原句/类型非法/嵌套/元数/判重键/J-M 未选/端点无效/图示节点边不一致/无根多根成环/空关系未声明/理由不足/缺少幂等键）。
- **幂等**：HTTP 头 `Idempotency-Key`（≤64 字符）；`kernel/tx.IdempotencyStore.find/save` 读写 `idempotency_records(scope, scope_key, idem_key)`；成功与业务同事务写入；同 key 同 `request_hash` → 200、`data.replayed=true`、`data` 为首次 `result_json`；同 key 异 hash → 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；失败/被阻断整体回滚**不留记录**（A-13；R4-1 L100）。
- **事务与锁**：`kernel/tx.withTransaction(pool, fn)`；`fn` 返回 `!ok` 或抛错一律 ROLLBACK；写用例先 `SELECT … FROM task_documents WHERE task_id=? AND document_id=? FOR UPDATE` 锁本文书，再在事务内复核 `PermissionService.assertCanAdjudicate`（`inTx:true`）；乐观锁用 `adjudications.version`、`task_documents.version`，`UPDATE … SET version=version+1 WHERE id=? AND version=?` 影响 0 行→409；**禁止 `INSERT … ON DUPLICATE KEY UPDATE … WHERE`（MySQL 语法不存在）**，草稿保存改为“锁内查→无则 INSERT（要求 baseVersion=0）→有则带版本条件 UPDATE”（详见 §2.3/§3.4）。
- **资源标识**：路径统一 `/tasks/:taskId/documents/:documentId/...`（或已解析的 `taskDocumentId`），服务入参 `(taskId:number, documentId:number, operatorId:number)`，返回体带 `taskDocumentId`；不引入 `/api/v1` 前缀（保留 R1 统一决定，网关可另加）。
- **字符索引**：接口中所有 `start/end` 均为 UTF-16 码元闭开区间 `[start,end)`；`CHAR_LENGTH` 仅用于理由字数 CHECK，不用于字符索引（§3.3 注释，D-11）。

### 2.2 路由注册表

| 方法 + 路径 | 业务方法 | 权限（前置 → 事务内复核） |
|---|---|---|
| `GET /tasks/:taskId/documents/:documentId/relation-adjudication/workspace` | `AdjudicationService.getRelationWorkspace` | `PermissionService.assertCanAdjudicate(…, action:'OPEN')`（adjudicator 且非本文书标注人） |
| `PUT /tasks/:taskId/documents/:documentId/relation-adjudication/draft` | `AdjudicationService.saveRelationDecisions` | 同上 `action:'SAVE_DRAFT'` |
| `POST /tasks/:taskId/documents/:documentId/relation-adjudication/submit`（`Idempotency-Key` 必填） | `AdjudicationService.submitRelationAdjudication` | 同上 `action:'SUBMIT'` |
| `POST /tasks/:taskId/documents/:documentId/relation-adjudication/proposition-revisions` | `AdjudicationService.revisePropositionSet` | 同上 `action:'REVISE_PROPOSITION_SET'`（仅 `RELATION_ADJUDICATING`） |
| `PUT /tasks/:taskId/documents/:documentId/relation-adjudication/diagram` | `AdjudicationService.saveWorkbenchDiagram`（辅助，写工作台 `diagram_layouts`） | 同上 `action:'SAVE_DRAFT'` |
| `POST /tasks/:taskId/documents/:documentId/relation-adjudication/expert-referrals` | `ExpertReferralService.createOrBackfill` | 同上 `action:'SUBMIT'`（回填/撤回仅本文书裁定人） |
| `GET /tasks/:taskId/documents/:documentId/result` | `ResultQueryService.getFinalResult`（只读唯一集/快照，UC-15） | `task.AccessPort.check` 任务成员只读 + `audit_logs(RESULT_VIEW)` |
| `POST /tasks/:taskId/exports`（`Idempotency-Key` 必填） | `ExportService.export`（任务级聚合并生成 `exports`） | `PermissionService.assertCanExport`（创建者/`exporter`） |
| `GET /exports/:exportId/download` | `ExportService.download`（受控下载，替代静态目录） | 认证 + `canExport` 或任务成员只读 + `audit_logs(RESULT_VIEW)` |
| `POST /tasks/:taskId/documents/:documentId/proposition-versions/finalize`、`POST …/relation-versions/submit`（F3，边界） | `AnnotationService`（非本稿展开） | 标注成员 + 归属校验；进入 `RELATION_ADJUDICATING` 后新建关系版本一律 409 |

### 2.3 业务层接口注册表（10 个；服务层方法名遵循 A-17）

| # | 方法名（归属模块） | 参数名与类型 | 返回类型 | 调用示例（伪代码） | 成功响应 `data` | 失败响应（HTTP / bizCode） | 读写表；幂等/事务/锁语义 |
|---|---|---|---|---|---|---|---|
| I-1 | `PermissionService.assertCanAdjudicate(input)`（`kernel/identity`，经注入的 `task.AccessPort` 取成员/独立性） | `input: { userId:number; taskId:number; documentId:number; stage:'PROPOSITION' 或 'RELATION'; action?:'OPEN' 或 'SAVE_DRAFT' 或 'SUBMIT' 或 'REVISE_PROPOSITION_SET'; inTx?:boolean }` | `Promise<ServiceResult<PermissionGrant>>`；`PermissionGrant={userId,taskId,documentId,taskDocumentId,role:'ADJUDICATOR',docVersion,docStatus,taskStatus}` | `const p = await permissionService.assertCanAdjudicate({userId:req.user.id,taskId,documentId,stage:'RELATION',action:'SUBMIT'}); if(!p.ok) return send(res,p,req.traceId);` | `{taskId,taskDocumentId,documentId,role:'ADJUDICATOR',docVersion:7,docStatus:'PENDING_RELATION_ADJUDICATION',taskStatus:'PENDING_RELATION_ADJUDICATION'}` | 401 `AUTH_REQUIRED`/`AUTH_EXPIRED`/`ACCOUNT_DISABLED`；403 `FORBIDDEN_NOT_ADJUDICATOR`/`FORBIDDEN_INDEPENDENCE`/`FORBIDDEN_NOT_MEMBER`；404 `NOT_FOUND_TASK_DOCUMENT` | 读 `users`,`tasks`,`task_documents`,`task_document_members`；写无；只读无事务；写用例锁 `task_documents` 后 `inTx:true` 复核（防并发改派，A-08） |
| I-2 | `AdjudicationService.getRelationWorkspace(taskId, documentId, operatorId, opts?)`（`modules/adjudication`） | `taskId:number, documentId:number, operatorId:number, opts?: { includeGranularityHint?: boolean }` | `Promise<ServiceResult<RelationWorkspaceDTO>>`；`RelationWorkspaceDTO` 见 §2.4 | `const r = await adjudicationService.getRelationWorkspace(101, 7, req.user.id, {includeGranularityHint: req.query.hints==='1'}); return send(res, r, req.traceId);` | `{taskId,taskDocumentId,documentId,roundNo:1,docStatus,taskStatus,docVersion,guideline:{versionId,versionNo:'v1.2',relationTypes[],elementTypes[]},uniquePropositionSet:{id,revisionNo,status:'FORMED',propositions[]},columns:[{versionId,annotatorId,annotatorName,submittedAt,relations[],endpoints[],diagram,disabled,disabledReason}],blockers:[],draft:{adjudicationId,version,items[]},permissions:{canSave,canSubmit,reasons:[]},granularityHint?}` | 401/403/404 同 I-1；409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`（`doc_state` 非 `PENDING_RELATION_ADJUDICATION`/`RELATION_ADJUDICATING`）；409 `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`（无 `FORMED` 唯一命题集，BR-57） | 读 `task_documents`,`tasks`,`task_document_members`,`guideline_*`（3 表）,`unique_proposition_sets`,`unique_propositions`,`annotation_versions(stage='RELATION',SUBMITTED)`,`relations`,`relation_endpoints`,`diagram_layouts`,`adjudications`,`adjudication_items`,`expert_referrals`,`proposition_mappings`；写无；**只读不改状态**（A-05）；可重复调用、无幂等键；一致性读事务，不锁行 |
| I-3 | `AdjudicationService.saveRelationDecisions(taskId, documentId, operatorId, cmd)`（`modules/adjudication`） | `cmd: { baseVersion:number; items: AdjudicationItemInput[] }`；`AdjudicationItemInput={itemType:'PROPOSITION' 或 'RELATION'; targetKey:string; action:'ADOPT' 或 'RELABEL' 或 'MERGE' 或 'NEW' 或 'REJECT' 或 'AUTO_PASS' 或 'EXPERT_REF' 或 'EXPERT_RESOLVED'; adoptedVersionId?:number; value?:{type:'S' 或 'A' 或 'M' 或 'J' 或 'I'; endpoints:{kind:'PROPOSITION' 或 'RELATION'; refId:number}[]}; reason?:string }` | `Promise<ServiceResult<DraftSaveVO>>`；`DraftSaveVO={adjudicationId,taskDocumentId,version,itemCount,savedAt,docStatus,taskStatus}` | `const r = await adjudicationService.saveRelationDecisions(101, 7, 5, {baseVersion:3, items:[{itemType:'RELATION',targetKey:'REL:S:P12>P15',action:'ADOPT',adoptedVersionId:88,reason:'采纳甲标注的支持关系，原文锚点一致'}]});` | `{adjudicationId:33,taskDocumentId:42,version:4,itemCount:1,savedAt:'…',docStatus:'RELATION_ADJUDICATING',taskStatus:'PENDING_RELATION_ADJUDICATION'}` | 401/403/404 同 I-1；409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`/`CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`/`CONFLICT_VERSION_STALE`（`baseVersion` 不符）/`CONFLICT_NEW_VERSION_ARRIVED`（`based_on_version_ids` 与当前已提交关系版本不一致）；422 `VALIDATION_REASON_TOO_SHORT`/`VALIDATION_ACTION_NOT_ALLOWED`/`VALIDATION_TARGET_UNKNOWN`/`VALIDATION_DUPLICATE_RELATION_KEY`/`VALIDATION_JM_AMBIGUOUS`/`VALIDATION_RELATION_TYPE_NOT_ALLOWED`/`VALIDATION_NESTING_INCONSISTENT`/`VALIDATION_ARITY_INVALID`/`VALIDATION_ENDPOINT_INVALID` | 读 `task_documents`（FOR UPDATE）,`task_document_members`,`adjudications`,`unique_proposition_sets`,`unique_propositions`,`annotation_versions`,`relations`,`relation_endpoints`,`expert_referrals`；写 `adjudications`（DRAFT）,`adjudication_items`（整体替换），首存经 `WorkflowPort.apply(…,'RELATION_ADJUDICATION_OPENED',actor)` 写 `task_documents/tasks`；`withTransaction`；乐观锁 `adjudications.version=baseVersion`；自然幂等（同版本重放同结果），不强制 `Idempotency-Key`；草稿不写审计（非 9 类事件） |
| I-4 | `AdjudicationService.submitRelationAdjudication(taskId, documentId, operatorId, cmd)`（`modules/adjudication`） | `cmd: { idempotencyKey:string; baseVersion:number; expectedDocVersion:number; items:AdjudicationItemInput[]; declareNoRelation?:boolean; noRelationReason?:string; jmChoices?:{endpointSetKey:string; choose:'J' 或 'M'}[] }` | `Promise<ServiceResult<SubmitResultVO>>`；`SubmitResultVO={adjudicationId,uniqueRelationSetId,snapshotId,snapshotHash,relationCount,docStatus:'ADJUDICATED',taskStatus,replayed:boolean}` | `const r = await adjudicationService.submitRelationAdjudication(101, 7, req.user.id, {idempotencyKey:req.get('Idempotency-Key'), baseVersion:4, expectedDocVersion:req.body.docVersion, items:req.body.items, declareNoRelation:!!req.body.declareNoRelation, noRelationReason:req.body.noRelationReason});` | 首次：`{adjudicationId:33,uniqueRelationSetId:12,snapshotId:9,snapshotHash:'sha256:…',relationCount:11,docStatus:'ADJUDICATED',taskStatus:'ADJUDICATED',replayed:false}`；重放：同 `data` 但 `replayed:true` | 401/403/404；409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`/`CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`/`CONFLICT_PENDING_ITEMS`（`data.blockingItems`）/`CONFLICT_VERSION_STALE`/`CONFLICT_NEW_VERSION_ARRIVED`/`CONFLICT_IDEMPOTENCY_KEY_REUSED`；422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`/`VALIDATION_REASON_TOO_SHORT`/`VALIDATION_ACTION_NOT_ALLOWED`/`VALIDATION_TARGET_UNKNOWN`/`VALIDATION_UNRESOLVED_ITEMS`/`VALIDATION_DUPLICATE_RELATION_KEY`/`VALIDATION_JM_AMBIGUOUS`/`VALIDATION_RELATION_TYPE_NOT_ALLOWED`/`VALIDATION_NESTING_INCONSISTENT`/`VALIDATION_ARITY_INVALID`/`VALIDATION_ENDPOINT_INVALID`/`VALIDATION_DIAGRAM_*`/`VALIDATION_ROLE_*`/`VALIDATION_EMPTY_RELATION_NOT_DECLARED`；500 `INTERNAL_ERROR` | 事务内：写 `adjudications`(SUBMITTED),`adjudication_items`,`unique_relation_sets`,`unique_relations`,`unique_relation_endpoints`,`diagram_layouts`,`export_snapshots`,`idempotency_records`（以上经 `AnnotationResultPort`/`kernel.snapshot`/`kernel.tx`）与 `task_documents`,`tasks`（经 `WorkflowPort.apply`）、`audit_logs`（经 `AuditService`）；读 `unique_proposition_sets/propositions`,`annotation_versions`,`relations`,`relation_endpoints`,`proposition_mappings`,`expert_referrals`,`guideline_*`；`Idempotency-Key` 必填（scope=`RELATION_ADJUDICATION`, scope_key=`taskDocumentId`）；`lockTaskDocument` FOR UPDATE；乐观锁 `task_documents.version=expectedDocVersion` 且 `adjudications.version=baseVersion`；同 key 同 hash 重放 200，失败/阻断整单回滚不留幂等记录（A-13） |
| I-5 | `AdjudicationService.revisePropositionSet(taskId, documentId, operatorId, cmd)`（`modules/adjudication`，内部调 `AnnotationResultPort.reviseUniquePropositionSet`） | `cmd: { idempotencyKey?:string; expectedDocVersion:number; baseRevisionNo:number; kind:'ADD' 或 'REMOVE' 或 'MERGE' 或 'RELABEL_TYPE'; payload: {propCode?:string; propCodes?:string[]; result?:{text:string; start:number; end:number; primaryTypeId:number; secondaryTypeId:number}}; changeReason:string }` | `Promise<ServiceResult<RevisionResultVO>>`；`RevisionResultVO={uniquePropositionSetId,revisionNo,supersededSetId,affectedRelationIds:number[],markedPendingRelabel:number,markedPendingTie:number,docStatus,taskStatus}` | `const r = await adjudicationService.revisePropositionSet(101, 7, req.user.id, {expectedDocVersion:9, baseRevisionNo:1, kind:'MERGE', payload:{propCodes:['p3','p4'], result:{text:'…',start:120,end:186,primaryTypeId:4,secondaryTypeId:14}}, changeReason:'合并 p3、p4 以避免重复计数'});` | `{uniquePropositionSetId:201,revisionNo:2,supersededSetId:188,affectedRelationIds:[301,305],markedPendingRelabel:1,markedPendingTie:0,docStatus:'RELATION_ADJUDICATING',taskStatus:'PENDING_RELATION_ADJUDICATION'}` | 401/403/404；409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`/`CONFLICT_VERSION_STALE`/`CONFLICT_NEW_VERSION_ARRIVED`/`CONFLICT_IDEMPOTENCY_KEY_REUSED`；422 `VALIDATION_REVISION_REASON_TOO_SHORT`/`VALIDATION_OVERLAP`/`VALIDATION_OUT_OF_RANGE`/`VALIDATION_NOT_VERBATIM`/`VALIDATION_ELEMENT_TYPE_NOT_ALLOWED`/`VALIDATION_PROPOSITION_NOT_FOUND` | 写 `unique_proposition_sets`（新 `revision_no+1` `FORMED`，旧集 `SUPERSEDED`）,`unique_propositions`,`proposition_mappings`（旧唯→新唯）,`relations.status/status_reason`（仅涉及关系）,`adjudications.unique_proposition_set_id/version`,`task_documents.active_unique_prop_set_id`（经 `WorkflowPort.apply(…,'PROPOSITION_SET_REVISED',{setId})`）,`audit_logs(RELATION_ADJUDICATION, action='relation.adjudication.revise-propositions')`；读 `unique_proposition_sets/propositions`,`relations`,`relation_endpoints`,`guideline_*`；`withTransaction` + `lockTaskDocument`；仅 `RELATION_ADJUDICATING` 可调用（A-06 D11）；`changeReason` 去空白 ≥10 字 |
| I-6 | `RelationValidator.validate(input)`（`server/domain/relation`；`RelationSet` 聚合在 `annotation.domain`，经门面调用） | `input: { relations: RelationGraph[]; propositions: PropRef[]; guideline:{relationTypes:RelationType[]; elementTypes:ElementType[]}; stage:'F3' 或 'F4'; mode:'SAVE' 或 'SUBMIT'; options?:{maxDepth?:number} }`；`RelationGraph={tempId:string; type:'S' 或 'A' 或 'M' 或 'J' 或 'I'; endpoints:{kind:'PROPOSITION' 或 'RELATION'; ref:string}[]; dedupKey?:string}` | `ValidationReport`；`{ok:boolean, errors:ValidationIssue[], warnings:ValidationIssue[]}`；另暴露 `computeKey/detectDuplicates/detectJmConflicts/validateNestingAndLogic/validateType` | `const vr = relationValidator.validate({relations: draft.relations, propositions: upRefs, guideline, stage:'F4', mode:'SUBMIT'}); if(!vr.ok) return send(res, {ok:false,httpStatus:422,bizCode:vr.errors[0].code,data:{details:vr.errors}});` | `{ok:true,errors:[],warnings:[{code:'WARN_SOFT_DEPTH_LIMIT',relCode:'R5'}]}`（F3 一律降级为 warnings、`ok` 恒真；F4 错误进 `errors`） | 422 报告内：`VALIDATION_RELATION_TYPE_NOT_ALLOWED`/`VALIDATION_ARITY_INVALID`/`VALIDATION_NESTING_INCONSISTENT`/`VALIDATION_DUPLICATE_RELATION_KEY`/`VALIDATION_JM_AMBIGUOUS`/`VALIDATION_ENDPOINT_INVALID`；**不产出** BR-87 角色类错误（唯一出口 `DiagramConsistencyChecker`，A-11） | 不读写；无事务；纯函数；`RelationKeyPolicy`：S/A=`type:P{srcId}>P{dstId}`（有序）；J/M/I=`type:{arity}:[{sorted refs}]` |
| I-7 | `DiagramConsistencyChecker.check(input)` / `deriveRoles(draft)`（`server/domain/diagram`） | `check(input:{propSet:{propositions:{id:number;code:string}[]}; draft:{relations:RelationGraph[]}; rendered:{layout:DiagramLayoutDTO 或 null; nodeCounts?:{propositions:number; relations:number}}; declareNoRelation?:boolean; stage:'F3' 或 'F4'})`；`deriveRoles(draft:{relations:RelationGraph[]})` | `DiagramCheckReport`；`RoleReport`；报告字段见右 | `const dr = diagramConsistencyChecker.check({propSet:{propositions:upRefs}, draft:{relations:draftRels}, rendered:workbenchLayout, declareNoRelation:cmd.declareNoRelation, stage:'F4'}); const roles = diagramConsistencyChecker.deriveRoles({relations:draftRels});` | `check`: `{ok:true,expectedPropNodes:18,actualPropNodes:18,expectedRelNodes:11,actualRelNodes:11,isolatedNodes:[],missingEdges:[],dangling:[],roleViolations:[],checks:[{id:'NODE_COUNT_PROP',passed:true},…],diagramHash:'sha256:…'}`；`deriveRoles`: `{roles:{p1:'CONCLUSION',p2:'PREMISE',…},roots:['R1'],cycles:[],multipleRoots:false}` | 422：`VALIDATION_DIAGRAM_PROP_NODE_MISMATCH`/`VALIDATION_DIAGRAM_REL_NODE_MISMATCH`/`VALIDATION_DIAGRAM_EDGE_MISMATCH`/`VALIDATION_DIAGRAM_ISOLATED_NODE`/`VALIDATION_ROLE_NO_ROOT`/`VALIDATION_ROLE_MULTIPLE_ROOTS`/`VALIDATION_ROLE_CYCLE`；③ 空关系且 `declareNoRelation=true` 且理由≥10 字时豁免孤立与角色检查（A-11）；F3 仅告警（RID-F3-14/15） | 不读写；无事务；纯函数；`rendered.layout` 来自 `diagram_layouts`（工作台存证，“存证布局 vs 独立重算”不一致即 422，R4-1 A3）；`diagramHash` 进快照 `content_hash` 计算 |
| I-8 | `FinalSetBuilder.buildUniquePropositionSet(tx, cmd)` / `buildUniqueRelationSet(tx, cmd)`（`annotation` 内部实现，经 `AnnotationResultPort` 调用；`server/modules/annotation/domain`） | `tx:Tx`；`cmd`：命题侧 `{taskDocumentId, adjudicationId, items, basedOnVersionIds, formedBy}`；关系侧 `{taskDocumentId, adjudicationId, uniquePropositionSetId, items, declareNoRelation, noRelationReason, jmChoices, formedBy}` | `Promise<{uniquePropositionSetId:number; revisionNo:number; uniquePropositions:UniquePropRow[]; mappings:MappingRow[]}>` / `Promise<{uniqueRelationSetId:number; uniqueRelations:UniqueRelRow[]; relationCount:number; validationReport:ValidationReport; diagramReport:DiagramCheckReport}>` | `const built = await annotationResultPort.commitUniqueRelationSet(tx, {taskDocumentId:42, adjudicationId:33, uniquePropositionSetId:201, items:cmd.items, declareNoRelation:!!cmd.declareNoRelation, noRelationReason:cmd.noRelationReason, jmChoices:cmd.jmChoices, formedBy:operatorId});` | 命题：`{uniquePropositionSetId:201,revisionNo:2,uniquePropositions:[…],mappings:[{sourcePropId:11,uniquePropId:9001,mapStatus:'MAPPED'}]}`；关系：`{uniqueRelationSetId:12,uniqueRelations:[…],relationCount:11,validationReport:{ok:true,…},diagramReport:{ok:true,…}}` | 抛 `DomainError(httpStatus:409 或 422, bizCode, data)`：`CONFLICT_PENDING_ITEMS`（J/M 未二选一候选）/`VALIDATION_UNRESOLVED_ITEMS`/`VALIDATION_DUPLICATE_RELATION_KEY`/`VALIDATION_DIAGRAM_*`/`VALIDATION_ROLE_*`——由调用方事务回滚；最终键冲突由 `UNIQUE(unique_relation_set_id,dedup_key)` 兜底转 422 | 写 `unique_proposition_sets`,`unique_propositions`,`proposition_mappings` / `unique_relation_sets`,`unique_relations`,`unique_relation_endpoints`,`diagram_layouts`；读 `propositions`,`annotation_versions`,`unique_propositions`,`relations`,`relation_endpoints`,`guideline_*`,`proposition_mappings`；**只用调用方 `tx`，绝不 commit/rollback**；失败抛错由 `withTransaction` 回滚；`assignCodes` 按 `start_index` 排序赋予 `p1..pn` |
| I-9 | `SnapshotService.freeze(tx, source)` / `loadByUniqueRelationSet(conn, uniqueRelationSetId)` / `findActiveByDocument(conn, taskDocumentId)`（`kernel/snapshot`） | `freeze(tx:Tx, source:SnapshotSource)`；`SnapshotSource` 由 `AnnotationResultPort.buildFinalSnapshotSource(tx, ctx)` 产出：`{taskId:number; taskDocumentId:number; uniquePropositionSetId:number; uniqueRelationSetId:number; guidelineVersionId:number; snapshotJson:object; contentHash:string; frozenBy:number}`；另两方法 `conn:Pool 或 Tx, id:number` | `Promise<SnapshotVO>`；`SnapshotVO={snapshotId,taskId,taskDocumentId,uniquePropositionSetId,uniqueRelationSetId,guidelineVersionId,contentHash,frozenAt,snapshotJson,reused:boolean}`；`load/find` 返回 `SnapshotVO 或 null` | `const src = await annotationResultPort.buildFinalSnapshotSource(tx, {taskDocumentId:42, adjudicationId:33, uniquePropositionSetId:201, uniqueRelationSetId:12, operatorId, traceId}); const snap = await snapshotService.freeze(tx, src);` | `{snapshotId:9, taskDocumentId:42, uniquePropositionSetId:201, uniqueRelationSetId:12, guidelineVersionId:3, contentHash:'sha256:…', frozenAt:'…', snapshotJson:{…}, reused:false}`；同 `uniqueRelationSetId` 再次冻结返回原记录 `reused:true` | 409 `NOT_FOUND_UNIQUE_SET`（freeze 时唯一集不存在）；409 `NOT_FOUND_SNAPSHOT`（load/find 无快照时由调用方抛）；权限不在此层（I-1/`assertCanExport`） | 写 `export_snapshots`（仅 INSERT，无 UPDATE/DELETE DAO）；读 `export_snapshots`；`withTransaction` 内与提交同事务；`UNIQUE(unique_relation_set_id)` 保证幂等复用（BR-62/65）；`fail` 即回滚，无半成品快照 |
| I-10 | `AuditService.record(tx, event)` / `recordDeniedOutsideTx(pool, event)`（`kernel/audit`） | `record(tx:Tx, event:AuditEvent): Promise<{auditId:number}>`；`AuditEvent={eventType:AuditEventType; action:string; operatorId:number 或 null; operatorRole?:string; taskId?:number; taskDocumentId?:number; entityType:string; entityId?:number; before?:object 或 null; after?:object 或 null; result:'SUCCESS' 或 'FAILED' 或 'DENIED'; traceId:string; ip?:string}`；`AuditEventType`＝9 类+`ACCESS_DENIED`（§3.3） | `Promise<{auditId:number}>` / `Promise<void>` | `await auditService.record(tx, {eventType:'RELATION_ADJUDICATION', action:'relation.adjudication.submit', operatorId, taskId, taskDocumentId, entityType:'unique_relation_set', entityId:12, before:{docState:'RELATION_ADJUDICATING'}, after:{docState:'ADJUDICATED',snapshotId:9,relationCount:11}, result:'SUCCESS', traceId});`；拒绝：`await auditService.recordDeniedOutsideTx(pool, {…, result:'DENIED'});` | `{auditId:501}`；`recordDeniedOutsideTx` 无返回 | 事务内 DB 异常随事务回滚（500 `INTERNAL_ERROR`，I-LOG-01“写失败告警；不吞异常”）；`recordDeniedOutsideTx` 失败只写运行日志+告警、不改业务响应 | 写 `audit_logs`（仅 INSERT，无 UPDATE/DELETE DAO；应用 DB 账号仅 `SELECT/INSERT`）；成功事件必须同事务；拒绝/失败独立连接补记；只增不改（BR-52/64，RID-G-02） |

**同属注册表的端口/协作接口（不计入 10 个供接口，参数与失败码补齐）**：

| 接口（归属） | 参数与返回 | 失败/语义 | 调用者与读写表 |
|---|---|---|---|
| `AnnotationResultPort.commitUniquePropositionSet(tx, cmd)` / `commitUniqueRelationSet(tx, cmd)` / `reviseUniquePropositionSet(tx, cmd)` / `buildFinalSnapshotSource(tx, ctx)`（`modules/annotation` 端口） | 同 I-8 的 `cmd`；`buildFinalSnapshotSource` 返回 `SnapshotSource`；`reviseUniquePropositionSet` 返回 `{newSetId,supersededSetId,mappings,revalidatedRelations}` | 抛 `DomainError(409/422)`；不 commit；不改任务状态、不写审计（A-05 状态由调用方申请 `WorkflowPort`，审计由调用方写） | 仅 `adjudication.service` 在自身 `tx` 内调用；写 `unique_*`,`proposition_mappings`,`diagram_layouts`,`relations.status`；读 `annotation_*` 域表 |
| `WorkflowPort.apply(tx, taskDocumentId, event, actor)`（`modules/task`） | `event: 'PROPOSITION_SUBMITTED' 或 'PROPOSITION_ADJUDICATION_OPENED' 或 'PROPOSITION_ADJUDICATION_SUBMITTED' 或 'PROPOSITION_FINALIZE_REOPENED' 或 'PROPOSITION_FINALIZE_RELOCKED' 或 'PROPOSITION_SET_REVISED' 或 'RELATION_ANNOTATION_STARTED' 或 'RELATION_SUBMITTED' 或 'RELATION_ADJUDICATION_OPENED' 或 'RELATION_ADJUDICATION_SUBMITTED' 或 'TASK_EXPORTED' 或 'TASK_TERMINATED'`；`actor:number`；返回 `{docStatus,taskStatus,docVersion}` | 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`/`CONFLICT_VERSION_STALE`；**唯一**可写 `tasks`/`task_documents`（含 `active_unique_*_set_id`）的入口；打开工作台不触发（A-05） | `adjudication`/`annotation`/`export` 服务在各自 `tx` 内调用；写 `task_documents`、`tasks`（同事务 rollup 任务 9 态投影）；`PROPOSITION_SET_REVISED` 只切换 `active_unique_prop_set_id` 与 `adjudications.unique_proposition_set_id` 指针，不改 `doc_state` |
| `PendingBlockChecker.collect(conn, taskDocumentId, roundNo)`（`adjudication.service` 读模型，经 `AnnotationReadPort` 读 `relations`，经 `ExpertReferralDao` 读 `expert_referrals`） | 返回 `Promise<BlockingItem[]>`；`BlockingItem={kind:'PENDING_RELABEL' 或 'PENDING_TIE' 或 'PENDING_EXPERT'; refType:'RELATION' 或 'EXISTING_MAPPING' 或 'EXPERT_REFERRAL'; refId:number; refCode:string; message:string}` | 只读无失败码；`PENDING_REMAP` **不收集**（A-06）；空数组表示清零 | I-4 提交前、I-5 修订后调用；读 `relations(status IN ('PENDING_RELABEL','PENDING_TIE'))`（按 `annotation_versions.task_document_id`+`unique_proposition_set_id` 归属当前基线）、`expert_referrals(status IN ('PENDING','SUSPENDED'))`、`proposition_mappings(map_status='PENDING_REMAP')` 仅作差异度输入不进 `blockingItems` |
| `ExpertReferralService.createOrBackfill(taskId, documentId, operatorId, cmd)` / `withdraw(taskId, documentId, operatorId, referralId)`（`modules/adjudication`） | `cmd: {op:'CREATE'; targetKey:string; disputePoint:string; question:string} 或 {op:'BACKFILL'; referralId:number; conclusion:string; attachmentPath?:string} 或 {op:'WITHDRAW'; referralId:number}`；返回 `ServiceResult<ExpertReferralVO>` | 401/403/404；409 `CONFLICT_EXPERT_REFERRAL_DISABLED`（`tasks.expert_referral_enabled=0`）/`CONFLICT_REFERRAL_STATE`；422 `VALIDATION_REQUIRED_FIELD_MISSING`；超时仅展示/置 `SUSPENDED` 不自动流转（BR-60） | 写 `expert_referrals`、`adjudication_items`（`EXPERT_REF/EXPERT_RESOLVED` 指针）、`audit_logs(EXPERT_BACKFILL)`（回填时）；`withTransaction`；无专家账号/角色（BR-58） |

### 2.4 核心接口调用示例、DTO 字段与提交响应表

```js
// getRelationWorkspace 返回的 RelationWorkspaceDTO（JSON 字段）
// { taskId, taskDocumentId, documentId, roundNo, docStatus, taskStatus, docVersion,
//   guideline: { versionId, versionNo, relationTypes:[{id,code,name,minArity,maxArity,ordered}], elementTypes:[{id,code,name,parentCode,level,annotationEnabled}] },
//   uniquePropositionSet: { id, revisionNo, status:'FORMED', supersedesSetId, propositions:[{id,propCode,text,primaryTypeId,secondaryTypeId,primaryCode,secondaryCode,start,end,posX,posY}] },
//   columns: [{ versionId, annotatorId, annotatorName, submittedAt, relations:[{relCode,typeCode,typeId,dedupKey,status}],
//               endpoints:[{relationId,ordinal,endpointRole,endpointType,propositionId,childRelationId}], diagram:{layout,nodeCount}, disabled, disabledReason }],
//   blockers: [{kind,refType,refId,refCode,message}], draft: { adjudicationId, version, items:[…] },
//   permissions: { canSave, canSubmit, reasons:[] }, granularityHint?: {…} }
```

```js
// submitRelationAdjudication 业务层编排（事务边界；A-01/A-02/A-05/A-06/A-07/A-11/A-13）
async function submitRelationAdjudication(taskId, documentId, operatorId, cmd) {
  const traceId = ctx.traceId;
  const pre = await permissionService.assertCanAdjudicate({ userId: operatorId, taskId, documentId, stage: 'RELATION', action: 'SUBMIT' });
  if (!pre.ok) { await auditService.recordDeniedOutsideTx(pool, toDenied(pre, { operatorId, taskId, taskDocumentId: pre.data?.taskDocumentId, traceId })); return pre; }
  if (!cmd.idempotencyKey) return err(422, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED');
  try {
    return await withTransaction(pool, async (tx) => {
      const td = await documentDao.lockTaskDocument(tx, taskId, documentId);               // SELECT … FOR UPDATE
      if (!td) return err(404, 'NOT_FOUND_TASK_DOCUMENT');
      const perm = await permissionService.assertCanAdjudicate({ userId: operatorId, taskId, documentId, stage: 'RELATION', action: 'SUBMIT', inTx: true });
      if (!perm.ok) return perm;
      if (!['PENDING_RELATION_ADJUDICATION', 'RELATION_ADJUDICATING'].includes(td.docState)) return err(409, 'CONFLICT_STATE_NOT_RELATION_ADJUDICATING');
      if (td.version !== cmd.expectedDocVersion) return err(409, 'CONFLICT_VERSION_STALE');
      const requestHash = sha256(canonical(cmd));                                          // 幂等（A-13）
      const hit = await idempotencyStore.find(tx, 'RELATION_ADJUDICATION', String(td.id), cmd.idempotencyKey);
      if (hit) return hit.requestHash === requestHash ? ok({ ...hit.resultJson, replayed: true }) : err(409, 'CONFLICT_IDEMPOTENCY_KEY_REUSED');
      const upsSet = await annotationResultPort.getActivePropositionSet(tx, td.id);         // FORMED 当前 revision（BR-57）
      if (!upsSet) return err(409, 'CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED');
      const blocking = await pendingBlockChecker.collect(tx, td.id, td.currentRound);       // A-06：待重标/待裁/待回填
      if (blocking.length) return err(409, 'CONFLICT_PENDING_ITEMS', { blockingItems: blocking });
      const draft = await adjudicationDao.findByRound(tx, td.id, 'RELATION', td.currentRound);
      if ((draft?.version ?? 0) !== cmd.baseVersion) return err(409, 'CONFLICT_VERSION_STALE');
      if (draft && !sameVersionSet(draft.basedOnVersionIds, td.submittedRelationVersionIds)) return err(409, 'CONFLICT_NEW_VERSION_ARRIVED');
      const itemCheck = validateDecisions(cmd, td.submittedRelationVersionIds, upsSet);      // 完整性 + BR-52 理由 + 空关系声明
      if (!itemCheck.ok) return itemCheck;
      if (td.docState === 'PENDING_RELATION_ADJUDICATION')                                   // A-05：首次动作才迁移
        await workflowPort.apply(tx, td.id, 'RELATION_ADJUDICATION_OPENED', operatorId);
      const built = await annotationResultPort.commitUniqueRelationSet(tx, { taskDocumentId: td.id, adjudicationId: draft?.id ?? null, uniquePropositionSetId: upsSet.id, items: cmd.items, declareNoRelation: !!cmd.declareNoRelation, noRelationReason: cmd.noRelationReason, jmChoices: cmd.jmChoices, formedBy: operatorId }); // 内部 F4 硬校验：RelationValidator + DiagramConsistencyChecker
      const adj = await adjudicationDao.markSubmitted(tx, { taskDocumentId: td.id, stage: 'RELATION', roundNo: td.currentRound, adjudicatorId: operatorId, uniquePropositionSetId: upsSet.id, uniqueRelationSetId: built.uniqueRelationSetId, basedOnVersionIds: td.submittedRelationVersionIds, declareNoRelation: !!cmd.declareNoRelation, noRelationReason: cmd.noRelationReason });
      await adjudicationItemDao.replaceSubmittedItems(tx, adj.id, cmd.items, operatorId);
      const source = await annotationResultPort.buildFinalSnapshotSource(tx, { taskDocumentId: td.id, adjudicationId: adj.id, uniquePropositionSetId: upsSet.id, uniqueRelationSetId: built.uniqueRelationSetId, operatorId, traceId });
      const snap = await snapshotService.freeze(tx, source);                                 // kernel/snapshot，按文书唯一
      const wf = await workflowPort.apply(tx, td.id, 'RELATION_ADJUDICATION_SUBMITTED', operatorId);
      const result = { adjudicationId: adj.id, uniqueRelationSetId: built.uniqueRelationSetId, snapshotId: snap.snapshotId, snapshotHash: snap.contentHash, relationCount: built.relationCount, docStatus: wf.docStatus, taskStatus: wf.taskStatus, replayed: false };
      await auditService.record(tx, { eventType: 'RELATION_ADJUDICATION', action: 'relation.adjudication.submit', operatorId, taskId, taskDocumentId: td.id, entityType: 'unique_relation_set', entityId: built.uniqueRelationSetId, before: { docState: td.docState }, after: { docState: wf.docStatus, taskStatus: wf.taskStatus, snapshotId: snap.snapshotId, relationCount: built.relationCount }, result: 'SUCCESS', traceId });
      await idempotencyStore.save(tx, { scope: 'RELATION_ADJUDICATION', scopeKey: String(td.id), idemKey: cmd.idempotencyKey, requestHash, resultJson: result });
      return ok(result);
    });
  } catch (e) { /* withTransaction 已 ROLLBACK；try/catch 仅用于 recordDeniedOutsideTx(FAILED) 并返回 500 INTERNAL_ERROR；无半成品快照/唯一集/幂等记录 */ }
}
```

**提交关系裁定：业务码 → HTTP 响应表**（成功一律 200，不引入 201，A-14）：

| 顺序 | bizCode | HTTP | JSON 响应体（节选） | 规则/场景 |
|---|---|---|---|---|
| 1 | `OK`（首次） | 200 | `{"code":0,"bizCode":"OK","data":{"uniqueRelationSetId":12,"snapshotId":9,"docStatus":"ADJUDICATED","replayed":false}}` | 唯一关系集形成、快照冻结、文书/任务已裁定 |
| 2 | `OK`（同 key 重放） | 200 | `{"code":0,"bizCode":"OK","data":{"uniqueRelationSetId":12,"snapshotId":9,"docStatus":"ADJUDICATED","replayed":true}}` | 幂等（A-13） |
| 3 | `AUTH_REQUIRED` 或 `AUTH_EXPIRED` | 401 | `{"code":401,"bizCode":"AUTH_REQUIRED","data":null}` | JWT 缺失/过期 |
| 4 | `FORBIDDEN_NOT_ADJUDICATOR` 或 `FORBIDDEN_INDEPENDENCE` | 403 | `{"code":403,"bizCode":"FORBIDDEN_INDEPENDENCE","message":"不得同时标注与裁定本文书"}` | BR-50、RID-F4-01 |
| 5 | `NOT_FOUND_TASK_DOCUMENT` | 404 | `{"code":404,"bizCode":"NOT_FOUND_TASK_DOCUMENT"}` | 文书写错/无权可见 |
| 6 | `CONFLICT_STATE_NOT_RELATION_ADJUDICATING` | 409 | `{"code":409,"bizCode":"CONFLICT_STATE_NOT_RELATION_ADJUDICATING"}` | 文书状态不允许（A-05） |
| 7 | `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED` | 409 | `{"code":409,"bizCode":"CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED"}` | BR-57，UC-12 1a |
| 8 | `CONFLICT_PENDING_ITEMS` | 409 | `{"code":409,"bizCode":"CONFLICT_PENDING_ITEMS","data":{"blockingItems":[{"kind":"PENDING_RELABEL","refType":"RELATION","refCode":"R3"}]}}` | BR-59/82、RID-F4-12、A-06 |
| 9 | `CONFLICT_VERSION_STALE` 或 `CONFLICT_NEW_VERSION_ARRIVED` | 409 | `{"code":409,"bizCode":"CONFLICT_VERSION_STALE"}` | 乐观锁/版本集变化（保留草稿） |
| 10 | `CONFLICT_IDEMPOTENCY_KEY_REUSED` | 409 | `{"code":409,"bizCode":"CONFLICT_IDEMPOTENCY_KEY_REUSED"}` | 同 key 异内容 |
| 11 | `VALIDATION_IDEMPOTENCY_KEY_REQUIRED` | 422 | `{"code":422,"bizCode":"VALIDATION_IDEMPOTENCY_KEY_REQUIRED"}` | 缺 `Idempotency-Key` 头 |
| 12 | `VALIDATION_REASON_TOO_SHORT` | 422 | `{"code":422,"bizCode":"VALIDATION_REASON_TOO_SHORT","data":{"details":[{"itemKey":"REL:S:P12>P15"}]}}` | BR-52（动作驱动理由去空白≥10 字） |
| 13 | `VALIDATION_RELATION_TYPE_NOT_ALLOWED` / `VALIDATION_NESTING_INCONSISTENT` / `VALIDATION_ARITY_INVALID` / `VALIDATION_ENDPOINT_INVALID` | 422 | `{"code":422,"bizCode":"VALIDATION_NESTING_INCONSISTENT","data":{"details":[{"relCode":"R3"}]}}` | BR-55，类型来自所绑指南版本（A-09） |
| 14 | `VALIDATION_DUPLICATE_RELATION_KEY` / `VALIDATION_JM_AMBIGUOUS` | 422 | `{"code":422,"bizCode":"VALIDATION_JM_AMBIGUOUS","data":{"details":[{"endpointSetKey":"P3,P5"}]}}` | BR-39⑥、RID-F4-13 |
| 15 | `VALIDATION_DIAGRAM_*`（PROP_NODE_MISMATCH/REL_NODE_MISMATCH/EDGE_MISMATCH/ISOLATED_NODE） | 422 | `{"code":422,"bizCode":"VALIDATION_DIAGRAM_ISOLATED_NODE","data":{"isolated":["p4"]}}` | BR-56（A-11；空关系显式声明豁免孤立） |
| 16 | `VALIDATION_ROLE_NO_ROOT` / `VALIDATION_ROLE_MULTIPLE_ROOTS` / `VALIDATION_ROLE_CYCLE` | 422 | `{"code":422,"bizCode":"VALIDATION_ROLE_CYCLE","data":{"details":[{"nodes":["R1","R2"]}]}}` | BR-87（F4 硬阻断，唯一出口 I-7） |
| 17 | `VALIDATION_EMPTY_RELATION_NOT_DECLARED` | 422 | `{"code":422,"bizCode":"VALIDATION_EMPTY_RELATION_NOT_DECLARED"}` | UC-12 6b（关闭空关系不豁免） |
| 18 | `INTERNAL_ERROR` | 500 | `{"code":500,"bizCode":"INTERNAL_ERROR","traceId":"…"}` | 已回滚，无导出记录/快照/幂等记录 |

### 2.5 数据访问层接口（DAO；按模块归属，写方法接收 `tx`，事务由业务层开启）

| 归属模块 → Repo | 关键方法与签名 | 返回 DTO/行 | 查询条件与约束 | 读/写表 |
|---|---|---|---|---|
| `kernel/tx` → `IdempotencyStore` | `find(tx, scope, scopeKey, idemKey)` / `save(tx, {scope, scopeKey, idemKey, requestHash, resultJson})` | `IdempotencyRecord 或 null` / `{id}` | `UNIQUE(scope, scope_key, idem_key)`；`save` 冲突抛 `DuplicateKeyError`→重读比对 | `idempotency_records` |
| `kernel/snapshot` → `SnapshotRepo` | `insert(tx, row)` / `findByUniqueRelationSet(conn, ursId)` / `findActiveByDocument(conn, tdId)` | `SnapshotRow` / `SnapshotVO` | `unique_relation_set_id` 唯一键；`task_document_id` 索引；无 UPDATE/DELETE | `export_snapshots` |
| `kernel/audit` → `AuditRepo` | `append(tx, row)` / `appendDetached(pool, row)` | `{id}` | 仅 INSERT；应用账号无 UPDATE/DELETE | `audit_logs` |
| `modules/guide` → `GuidelineRepo` | `findVersionWithTypes(conn, guidelineVersionId)` / `findPublishedVersions(conn)` / `insertVersion(tx, …)` | `GuidelineWithTypesDTO` | 只取该版本行（BR-07 不跨版本）；`version_no` 唯一 | `guideline_versions`,`guideline_element_types`,`guideline_relation_types` |
| `modules/task` → `TaskRepo` / `TaskDocumentRepo` | `findTaskDocument(conn, taskId, docId)`；`lockTaskDocument(tx, taskId, docId)`；`updateDocState(tx, tdId, expectedVersion, docState)`；`rollupStatus(tx, taskId)`；`switchActivePropSet(tx, tdId, setId)`；`switchActiveRelSet(tx, tdId, setId)` | `TaskDocumentRow` / `affectedRows` / `taskStatus` | `lockTaskDocument`＝`SELECT … FOR UPDATE`；`updateDocState`＝`UPDATE … SET doc_state=?, version=version+1 WHERE id=? AND version=?`（0 行→`StaleVersionError`）；只经 `WorkflowPort` 调用 | `tasks`,`task_documents` |
| `modules/task` → `TaskDocumentMemberRepo` / `AccessRepo` | `listMembers(conn, tdId)` / `replaceMembers(tx, tdId, members, assignedBy)` / `check(tx, userId, tdId, action)` / `listDocumentsByTask(conn, taskId)` | `MemberRow[]` / `AccessDecision` | `UNIQUE(task_document_id,user_id)`；生成列 `adjudicator_slot` 自动挡第二裁定人；`replaceMembers` 先检查被移除者是否有 `FROZEN/SUBMITTED` 数据（有则 409）；`check` 返回角色/独立性/归属 | `task_document_members`,`task_documents`,`annotation_versions`（只读校验） |
| `modules/annotation` → `AnnotationVersionRepo` | `findCurrent(conn, tdId, annotatorId, stage, roundNo)` / `lockCurrent(tx, …)` / `insert(tx, row)` / `markFrozen(tx, id, expectedVersion)` / `markSubmitted(tx, id, expectedVersion)` / `supersedeDrafts(tx, tdId, stage, roundNo)` | `AnnotationVersionRow` | `(task_document_id, annotator_id, stage, round_no, version_no)` 唯一；乐观锁 `version` | `annotation_versions` |
| `modules/annotation` → `PropositionRepo` | `listByVersion(conn, avId)` / `replaceDraft(tx, avId, rows)` / `insertFromFinal(tx, cmd)` | `PropositionRow[]` | 按 `sort_order`；`start_index/end_index` 为 UTF-16；替代用 `DELETE … WHERE annotation_version_id=?` 后批量 INSERT（草稿期） | `propositions` |
| `modules/annotation` → `UniquePropositionSetRepo` / `UniquePropositionRepo` | `findFormed(conn, tdId)`（当前 FORMED）/ `findByRoundRev(conn, tdId, roundNo, revisionNo)` / `insertSet(tx, …)` / `supersede(tx, oldSetId)` / `insertProps(tx, setId, rows)` / `listBySet(conn, setId)` / `replaceRevision(tx, …)` | `UniquePropSetRow` / `UniquePropRow[]` | `(task_document_id, round_no, revision_no)` 唯一；`(task_document_id, formed_flag)` 唯一；先 `UPDATE old SET status='SUPERSEDED'` 再 INSERT 新 FORMED（同事务） | `unique_proposition_sets`,`unique_propositions` |
| `modules/annotation` → `PropositionMappingRepo` | `listBySet(conn, upsSetId)` / `listPendingRemap(conn, upsSetId)` / `insertBatch(tx, rows)` | `MappingRow[]` | `UNIQUE(source_annotation_version_id, source_proposition_id)`；`UNIQUE(unique_proposition_set_id, source_unique_proposition_id)`；`PENDING_REMAP` 不阻断 UC-12（A-06） | `proposition_mappings` |
| `modules/annotation` → `RelationRepo`（个人关系） | `listSubmittedVersions(conn, tdId, roundNo)`（含版本+关系+端点装配）/ `listRelationsByVersion(conn, avId)` / `replaceDraftGraph(tx, avId, relations, endpoints)` / `markStatus(tx, relationIds, status, reason)` / `findByUniqueProp(conn, upsSetId)` | `RelationVersionDTO[]` / `RelationRow[]` | `UNIQUE(annotation_version_id, rel_code)`、`UNIQUE(annotation_version_id, active_dedup_key)`；`status IN ('ACTIVE','PENDING_RELABEL','PENDING_TIE')`；`markStatus` 仅按受影响 relationId 批量更新（BR-82 局部重校验） | `annotation_versions`,`relations`,`relation_endpoints` |
| `modules/annotation` → `RelationEndpointRepo` | `listByRelationIds(conn, ids)` / `countByProposition(conn, uniquePropId)` / `replaceByRelation(tx, relationId, eps)` | `EndpointRow[]` | `UNIQUE(relation_id, ordinal)`、`UNIQUE(relation_id, proposition_id)`、`UNIQUE(relation_id, child_relation_id)`；装配时按 `endpoint_role/ordinal` 排序 | `relation_endpoints` |
| `modules/annotation` → `UniqueRelationSetRepo` / `UniqueRelationRepo` / `UniqueRelationEndpointRepo` | `findByRound(conn, tdId, roundNo)` / `insertDraftOrFormed(tx, …)` / `supersede(tx, oldId)` / `insertUniqueRelations(tx, setId, rels)` / `insertUniqueEndpoints(tx, relId, eps)` / `listGraph(conn, setId)` | `UniqueRelSetRow` / `RelationGraph[]` | `uk_urs_round_rev`、`uk_urs_formed`、`uk_ur_code`、`uk_ur_dedup`、`uk_ure_ordinal`；`ON DELETE` 均为 RESTRICT（终态不删）；`listGraph` 两次查询装配，避免 N+1 | `unique_relation_sets`,`unique_relations`,`unique_relation_endpoints` |
| `modules/annotation` → `DiagramLayoutRepo` | `find(conn, ownerType, ownerId)` / `upsert(tx, ownerType, ownerId, layoutJson, updatedBy)` | `DiagramLayoutDTO` | `UNIQUE(owner_type, owner_id)`；`owner_type IN ('ANNOTATION_VERSION','UNIQUE_RELATION_SET')`；仅展示缓存 | `diagram_layouts` |
| `modules/adjudication` → `AdjudicationRepo` | `findByRound(conn 或 tx, tdId, stage, roundNo)` / `insertDraft(tx, row)` / `updateDraftOptimistic(tx, id, expectedVersion, patch)` / `markSubmitted(tx, cmd)` / `markSuspended(tx, id, expectedVersion)` / `supersede(tx, id)` | `AdjudicationRow` | **无 `ON DUPLICATE KEY UPDATE … WHERE`**：先 `SELECT … FOR UPDATE` 查（按 `(task_document_id, stage, round_no)`），无则 INSERT（要求 `baseVersion=0`），有则 `UPDATE … SET …, version=version+1 WHERE id=? AND version=?`（0 行→409）；`markSubmitted` 同样带 `version` 条件且要求 `status IN ('DRAFT','SUSPENDED')` | `adjudications` |
| `modules/adjudication` → `AdjudicationItemRepo` | `replaceItems(tx, adjudicationId, items, createdBy)` / `replaceSubmittedItems(tx, adjudicationId, items, createdBy)` / `listItems(conn, adjudicationId)` | `AdjudicationItemDTO[]` | 仅会话 `DRAFT` 可整体替换；`UNIQUE(adjudication_id, item_type, target_key)`；已 `SUBMITTED` 后无 UPDATE/DELETE DAO（冻结） | `adjudication_items` |
| `modules/adjudication` → `ExpertReferralRepo` | `listOpenByDocument(conn, tdId)` / `insert(tx, row)` / `markBackfilled(tx, id, conclusion, resolvedBy)` / `markWithdrawn(tx, id)` / `listByAdjudication(conn, adjId)` | `ExpertReferralRow[]` | `status IN ('PENDING','SUSPENDED','RESOLVED','WITHDRAWN')`；超时以只读查询判定 `PENDING` 且 `deadline_at<now`→展示 `SUSPENDED`，不自动写状态 | `expert_referrals` |
| `modules/export` → `ExportRepo` / `SnapshotQueryRepo` | `insert(tx, row)` / `findById(conn, exportId)` / `listByTask(conn, taskId)` / `findSnapshotByUniqueRelationSet(conn, ursId)`（只读，不 join 活表） | `ExportRow` / `SnapshotVO` | 仅 INSERT；`file_path` 含 `exportId` 不覆盖；`manifest_json` 仅任务级导出；`snapshot_id` 单文书导出必填（CHECK） | `exports`,`export_snapshots`（只读） |

---

## 3. 核心表 DDL 定稿（A-03 分表模型，MySQL 8.0.16+，utf8mb4）

### 3.1 表清单与外围表（字段简表）

**主文核心表 22 张**（均给出完整 `CREATE TABLE`；其中 `relations` 为 A-03 个人关系表，必列）：`tasks`、`documents`、`task_documents`、`task_document_members`、`annotation_versions`、`propositions`、`unique_proposition_sets`、`unique_propositions`、`relations`、`relation_endpoints`、`proposition_mappings`、`unique_relation_sets`、`unique_relations`、`unique_relation_endpoints`、`diagram_layouts`、`adjudications`、`adjudication_items`、`expert_referrals`、`export_snapshots`、`exports`、`audit_logs`、`idempotency_records`；另前置 3 张指南表 `guideline_versions`、`guideline_element_types`、`guideline_relation_types` 一并给出完整 DDL（便于整段执行）；`users` 沿用现状不改。可裁剪说明：`diagram_layouts`（不要求存工作台布局时可降级为会话内快照）、`granularity_comparisons`（附录可选，不在此 22 张内）、`notifications`/教学 `teaching_*` 均不在本轮核心。

| 外围表（字段简表） | 关键字段与类型 | 约束/说明 |
|---|---|---|
| `users`（保留，不改；`database/schema.sql:27-43`） | `id BIGINT UNSIGNED PK`、`username VARCHAR(64) UK`、`password_hash VARCHAR(255)`、`display_name VARCHAR(64)`、`roles JSON`、`teaching_role ENUM('teacher','student')`、`status TINYINT(1)`、`created_at/updated_at` | 生产四角色 `admin/creator/annotator/adjudicator`；`canExport` 由 `roles` 含 `exporter` 或任务创建者派生（A-08/`A-09`，待核实） |
| `guideline_versions`（新增） | `id BIGINT UNSIGNED PK`、`version_no VARCHAR(16) UK`、`status ENUM('PARSING','PENDING_CONFIRM','PUBLISHED','DISABLED')`、`source_file_name VARCHAR(255)`、`source_hash CHAR(64)`、`source_path VARCHAR(512)`、`imported_by BIGINT UNSIGNED`、`imported_at DATETIME`、`published_by/published_at`、`notes VARCHAR(500)`、`version INT UNSIGNED` | 发布后锁定不可改（BR-02）；`notes` 记录 v1.2 裁决依据（A-09）；完整 DDL 见 §3.3 |
| `guideline_element_types`（新增） | `id BIGINT UNSIGNED PK`、`guideline_version_id BIGINT UNSIGNED`、`code VARCHAR(16)`、`name VARCHAR(64)`、`parent_code VARCHAR(16) NULL`、`level ENUM('primary','secondary','non_proposition')`、`annotation_enabled TINYINT(1)`、`definition TEXT`、`marker_expression VARCHAR(255)`、`sort_order INT` | `UNIQUE(guideline_version_id, code)`；`UNIQUE(id, guideline_version_id)` 供命题类型复合 FK；IS/Non `annotation_enabled=0`（BR-26）；完整 DDL 见 §3.3 |
| `guideline_relation_types`（新增） | `id BIGINT UNSIGNED PK`、`guideline_version_id BIGINT UNSIGNED`、`code CHAR(1)`、`name VARCHAR(32)`、`notation VARCHAR(64)`、`diagram_feature VARCHAR(64)`、`logic_meaning VARCHAR(255)`、`min_arity/max_arity TINYINT UNSIGNED`、`ordered TINYINT(1)`、`sort_order INT` | `UNIQUE(guideline_version_id, code)`、`UNIQUE(id, guideline_version_id)`；`CHECK code IN ('S','A','M','J','I')`；S/A `ordered=1`、`min_arity=2,max_arity=2`；J/M/I `ordered=0`（A-04/09） |

### 3.2 端点 FK 与“类型来自所绑版本”的最终选择（先读，后 DDL）

| 问题 | 最终选择（A-03/A-04/A-09） | 如何被强制 |
|---|---|---|
| 个人关系端点引用什么？ | `relation_endpoints.proposition_id` **FK → `unique_propositions(id)`**；`child_relation_id` FK → `relations(id)`；`relations.unique_proposition_set_id` 记住该个人关系版本的基线唯一命题集（与 `annotation_versions.unique_proposition_set_id` 一致，由复合 FK 保证） | `annotation_versions(id, unique_proposition_set_id)` 唯一键（RELATION 行非空）；`relations(annotation_version_id, guideline_version_id)`→`annotation_versions(id, guideline_version_id)`、`relations(annotation_version_id, unique_proposition_set_id)`→`annotation_versions(id, unique_proposition_set_id)`；`relation_endpoints` 冗余 `(annotation_version_id, unique_proposition_set_id)`，复合 FK `(relation_id, annotation_version_id, unique_proposition_set_id)`→`relations(id, annotation_version_id, unique_proposition_set_id)`、`(proposition_id, unique_proposition_set_id)`→`unique_propositions(id, unique_proposition_set_id)`、`(child_relation_id, annotation_version_id, unique_proposition_set_id)`→`relations(...)`（嵌套子关系同版本同基线） |
| 唯一关系集端点 | `unique_relation_endpoints.unique_proposition_id`→`unique_propositions(id)`；`child_unique_relation_id`→`unique_relations(id)`；`unique_relation_sets.unique_proposition_set_id` 为基线 | `unique_relations` 增 `unique_proposition_set_id` 并复合 FK `(unique_relation_set_id, unique_proposition_set_id)`→`unique_relation_sets(id, unique_proposition_set_id)`；端点冗余 `unique_relation_set_id`+`baseline_prop_set_id`，复合 FK `(unique_relation_id, baseline_prop_set_id)`→`unique_relations(id, unique_proposition_set_id)`、`(proposition_id, baseline_prop_set_id)`→`unique_propositions(id, unique_proposition_set_id)`、`(child_unique_relation_id, unique_relation_set_id)`→`unique_relations(id, unique_relation_set_id)`、`(unique_relation_set_id, baseline_prop_set_id)`→`unique_relation_sets(id, unique_proposition_set_id)` |
| “类型来自任务所绑指南版本” | `propositions`/`unique_propositions`：`primary_type_id/secondary_type_id`（FK → `guideline_element_types(id)`）**+** 冗余 `primary_code/secondary_code`（仅导出/快照展示，A-09）；表不直接存 `guideline_version_id` 也可，但**定稿存 `guideline_version_id`** 走链：`tasks(id, guideline_version_id)`→`task_documents(task_id, guideline_version_id)`→`annotation_versions(task_document_id, guideline_version_id)`→`propositions(annotation_version_id, guideline_version_id)`→`guideline_element_types(id, guideline_version_id)`；唯一命题侧同理由 `unique_proposition_sets`→`unique_propositions` 链；关系类型 `relation_type_id + guideline_version_id`→`guideline_relation_types(id, guideline_version_id)`，并保留 `type_code` CHECK | 每层都建 `UNIQUE(id, guideline_version_id)` 供上层复合 FK；类型表 `UNIQUE(id, guideline_version_id)`；`guideline_version_id` 在 `tasks` 创建后不可变（复合 FK 无 `ON UPDATE CASCADE`，改绑直接外键失败）；写入时由服务从 `tasks.guideline_version_id` 复制并由复合 FK 校验 |
| 标签纯 code 的替代 | 不采用“纯 code FK”：code 只在版本内唯一（`UNIQUE(guideline_version_id, code)`），单独 code 无法跨版本区分；`type_id+冗余 code` 兼顾 DB 合法性与导出稳定 | BR-24/RID-F3-04；A-09 |
| 端点方向口径 | `endpoint_role`：S/A `ordinal 0 = SOURCE`（支持/反对者），`ordinal 1 = TARGET`（被支持/被反对的结论或主张）；J/M/I 全部 `MEMBER`（`ordinal 0..n-1`，按 `relation_endpoints` 行序）；与 BR-87“最外层被支持端为结论”一致（PDF 原文逐字方向列 TBD，`03_F4-F6:42`） | `relation_endpoints`/`unique_relation_endpoints` 的 `chk_re_role`/`chk_ure_role`；`RelationValidator.validateNestingAndLogic` 校验 S/A 元数=2、J/M/I≥2、无环、深度≤5 |

### 3.3 完整 DDL（MySQL 8.0.16+；`users` 为前置现有表）

```sql
-- 前置：users 沿用 database/schema.sql:27-43（不改）。下列按依赖顺序：指南 → 数据池/任务 → 成员 → 唯一命题 → 个人版本/命题/关系/端点 → 映射 → 唯一关系 → 布局 → 裁定/专家 → 快照/导出/审计/幂等
CREATE TABLE guideline_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, version_no VARCHAR(16) NOT NULL, status ENUM('PARSING','PENDING_CONFIRM','PUBLISHED','DISABLED') NOT NULL DEFAULT 'PENDING_CONFIRM',
  source_file_name VARCHAR(255) NOT NULL, source_hash CHAR(64) NOT NULL, source_path VARCHAR(512) NULL, imported_by BIGINT UNSIGNED NOT NULL, imported_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_by BIGINT UNSIGNED NULL, published_at DATETIME NULL, notes VARCHAR(500) NULL COMMENT '记录 v1.2 裁决依据', version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_gv_version_no (version_no), CONSTRAINT fk_gv_importer FOREIGN KEY (imported_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_gv_pub CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='指南版本（A-09、BR-02）';
CREATE TABLE guideline_element_types (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, guideline_version_id BIGINT UNSIGNED NOT NULL, code VARCHAR(16) NOT NULL, name VARCHAR(64) NOT NULL, parent_code VARCHAR(16) NULL,
  level ENUM('primary','secondary','non_proposition') NOT NULL, annotation_enabled TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'IS/Non=0（BR-26）', definition TEXT NULL, marker_expression VARCHAR(255) NULL, sort_order INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id), UNIQUE KEY uk_et_code (guideline_version_id, code), UNIQUE KEY uk_et_id_gv (id, guideline_version_id),
  CONSTRAINT fk_et_gv FOREIGN KEY (guideline_version_id) REFERENCES guideline_versions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_et_parent FOREIGN KEY (guideline_version_id, parent_code) REFERENCES guideline_element_types(guideline_version_id, code) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='命题/要素类型（GM/SM/GF/SF 及子类、IS/Non）';
CREATE TABLE guideline_relation_types (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, guideline_version_id BIGINT UNSIGNED NOT NULL, code CHAR(1) NOT NULL, name VARCHAR(32) NOT NULL, notation VARCHAR(64) NULL, diagram_feature VARCHAR(64) NULL, logic_meaning VARCHAR(255) NULL,
  min_arity TINYINT UNSIGNED NOT NULL DEFAULT 2, max_arity TINYINT UNSIGNED NULL, ordered TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'S/A=1；J/M/I=0', sort_order INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id), UNIQUE KEY uk_rt_code (guideline_version_id, code), UNIQUE KEY uk_rt_id_gv (id, guideline_version_id),
  CONSTRAINT fk_rt_gv FOREIGN KEY (guideline_version_id) REFERENCES guideline_versions(id) ON DELETE RESTRICT, CONSTRAINT chk_rt_code CHECK (code IN ('S','A','M','J','I'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='关系类型（A-09、BR-55）';
CREATE TABLE documents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, doc_code VARCHAR(32) NOT NULL, title VARCHAR(255) NOT NULL, doc_type VARCHAR(16) NOT NULL DEFAULT 'TXT',
  case_type ENUM('ordinary','guiding','reference') NOT NULL DEFAULT 'ordinary', case_no VARCHAR(64) NULL, court VARCHAR(128) NULL, court_level VARCHAR(32) NULL, trial_level VARCHAR(32) NULL, cause VARCHAR(128) NULL, detail VARCHAR(255) NULL,
  source_text MEDIUMTEXT NOT NULL COMMENT '清洗后原文只读（BR-15）；reason_text 由 JS slice 派生不落库',
  text_length_utf16 INT UNSIGNED NOT NULL COMMENT 'Node 端 source_text.length，UTF-16 码元数（D-11）', source_hash CHAR(64) NOT NULL,
  reason_start INT UNSIGNED NULL, reason_end INT UNSIGNED NULL, reason_status ENUM('AUTO','MANUAL','FAILED') NOT NULL DEFAULT 'AUTO', original_file_path VARCHAR(512) NULL,
  uploaded_by BIGINT UNSIGNED NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_documents_code (doc_code), KEY idx_documents_hash (source_hash), KEY idx_documents_uploader (uploaded_by, created_at),
  CONSTRAINT fk_documents_uploader FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_documents_reason CHECK (reason_start IS NULL OR reason_end IS NULL OR (reason_end > reason_start AND reason_end <= text_length_utf16))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='文书数据池（BR-14/15；D-11：长度与区间均为 UTF-16 码元 [start,end)）';
CREATE TABLE tasks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_code VARCHAR(32) NOT NULL, name VARCHAR(255) NOT NULL, guideline_version_id BIGINT UNSIGNED NOT NULL COMMENT '创建时锁定（BR-08）',
  expert_referral_enabled TINYINT(1) NOT NULL DEFAULT 0, expert_backfill_days SMALLINT UNSIGNED NOT NULL DEFAULT 7,
  status ENUM('DRAFT','PENDING_ANNOTATION','ANNOTATING','PENDING_PROPOSITION_ADJUDICATION','RELATION_ANNOTATING','PENDING_RELATION_ADJUDICATION','ADJUDICATED','EXPORTED','TERMINATED') NOT NULL DEFAULT 'DRAFT' COMMENT '任务 9 态投影缓存（A-05），唯一写入口 WorkflowPort.apply',
  created_by BIGINT UNSIGNED NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_tasks_code (task_code), UNIQUE KEY uk_tasks_id_gv (id, guideline_version_id), KEY idx_tasks_status (status), KEY idx_tasks_creator (created_by),
  CONSTRAINT fk_tasks_gv FOREIGN KEY (guideline_version_id) REFERENCES guideline_versions(id) ON DELETE RESTRICT, CONSTRAINT fk_tasks_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='任务容器（D3；原 tasks.source_text/reason_*/labels_json/annotation_submitted/adjudicated/final_* 拆出，见 §4.2）';
CREATE TABLE task_documents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_id BIGINT UNSIGNED NOT NULL, document_id BIGINT UNSIGNED NOT NULL, guideline_version_id BIGINT UNSIGNED NOT NULL COMMENT '冗余自 tasks，供类型链复合 FK（A-09）',
  sequence_no SMALLINT UNSIGNED NOT NULL DEFAULT 1, current_round INT UNSIGNED NOT NULL DEFAULT 1,
  doc_state ENUM('PENDING_ANNOTATION','PROPOSITION_ANNOTATING','PENDING_PROPOSITION_ADJUDICATION','PROPOSITION_ADJUDICATING','PROP_ADJ_SUSPENDED','RELATION_ANNOTATING','PENDING_RELATION_ADJUDICATION','RELATION_ADJUDICATING','ADJUDICATED','EXPORTED','TERMINATED') NOT NULL DEFAULT 'PENDING_ANNOTATION' COMMENT '文书 11 态（A-05），唯一写入口 WorkflowPort.apply',
  active_unique_prop_set_id BIGINT UNSIGNED NULL COMMENT '当前生效 FORMED 唯一命题集（逻辑指针，避免与唯一集循环 FK；WorkflowPort 同事务维护）',
  active_unique_rel_set_id BIGINT UNSIGNED NULL COMMENT '同上，指向当前生效 FORMED 唯一关系集',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_td_task_doc (task_id, document_id), UNIQUE KEY uk_td_task_seq (task_id, sequence_no), UNIQUE KEY uk_td_id_gv (id, guideline_version_id),
  KEY idx_td_document (document_id), KEY idx_td_state (doc_state), KEY idx_td_active_ups (active_unique_prop_set_id), KEY idx_td_active_urs (active_unique_rel_set_id),
  CONSTRAINT fk_td_task FOREIGN KEY (task_id, guideline_version_id) REFERENCES tasks(id, guideline_version_id) ON DELETE CASCADE,
  CONSTRAINT fk_td_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='任务-文书（D3；状态机 A-05）';
CREATE TABLE task_document_members (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL, member_role ENUM('ANNOTATOR','ADJUDICATOR') NOT NULL,
  adjudicator_slot TINYINT GENERATED ALWAYS AS (IF(member_role='ADJUDICATOR',1,NULL)) STORED COMMENT '默认每文书恰 1 名裁定人（A-08）',
  assigned_by BIGINT UNSIGNED NULL, assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_tdm_td_user (task_document_id, user_id), UNIQUE KEY uk_tdm_one_adjudicator (task_document_id, adjudicator_slot), KEY idx_tdm_user (user_id),
  CONSTRAINT fk_tdm_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE CASCADE, CONSTRAINT fk_tdm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_tdm_assigned_by FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='文书人员分配（A-08：单表+角色；UNIQUE(td,user) 守 BR-50；硬删除+审计，有 FROZEN/SUBMITTED 数据者不可移除或改派）';
CREATE TABLE unique_proposition_sets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, guideline_version_id BIGINT UNSIGNED NOT NULL,
  round_no INT UNSIGNED NOT NULL DEFAULT 1, revision_no INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '关系裁定中修订唯一命题集时 +1（A-06 D11）',
  status ENUM('DRAFT','FORMED','SUPERSEDED') NOT NULL DEFAULT 'DRAFT', supersedes_set_id BIGINT UNSIGNED NULL COMMENT '修订链：被本修订取代的上一版',
  based_on_version_ids JSON NOT NULL COMMENT '构成该集的个人命题版本 id 列表',
  formed_flag TINYINT GENERATED ALWAYS AS (IF(status='FORMED',1,NULL)) STORED COMMENT '每文书至多一个 FORMED（A-06）',
  formed_by BIGINT UNSIGNED NOT NULL, formed_at DATETIME NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_ups_round_rev (task_document_id, round_no, revision_no), UNIQUE KEY uk_ups_formed (task_document_id, formed_flag), UNIQUE KEY uk_ups_id_gv (id, guideline_version_id),
  KEY idx_ups_supersedes (supersedes_set_id),
  CONSTRAINT fk_ups_td FOREIGN KEY (task_document_id, guideline_version_id) REFERENCES task_documents(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ups_supersedes FOREIGN KEY (supersedes_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT,
  CONSTRAINT fk_ups_formed_by FOREIGN KEY (formed_by) REFERENCES users(id) ON DELETE RESTRICT, CONSTRAINT chk_ups_rev CHECK (round_no >= 1 AND revision_no >= 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='唯一命题集头（A-03 分表；A-06 revision_no/formed_flag，旧集 SUPERSEDED 只读）';
CREATE TABLE unique_propositions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, unique_proposition_set_id BIGINT UNSIGNED NOT NULL, guideline_version_id BIGINT UNSIGNED NOT NULL, prop_code VARCHAR(16) NOT NULL COMMENT '按 start_index 排序的 p1..pn',
  text TEXT NOT NULL, primary_type_id BIGINT UNSIGNED NULL, secondary_type_id BIGINT UNSIGNED NULL, primary_code VARCHAR(16) NULL COMMENT '冗余 code 仅导出/快照展示（A-09）', secondary_code VARCHAR(16) NULL,
  start_index INT UNSIGNED NOT NULL COMMENT 'UTF-16 码元 [start,end)', end_index INT UNSIGNED NOT NULL, pos_x DECIMAL(5,2) NULL, pos_y DECIMAL(5,2) NULL, sort_order INT NOT NULL DEFAULT 0,
  provenance ENUM('ADOPTED','RELABELED','MERGED','NEW_BY_ADJUDICATOR') NOT NULL DEFAULT 'ADOPTED', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_up_code (unique_proposition_set_id, prop_code), UNIQUE KEY uk_up_id_set (id, unique_proposition_set_id), KEY idx_up_range (unique_proposition_set_id, start_index, end_index),
  CONSTRAINT fk_up_set FOREIGN KEY (unique_proposition_set_id, guideline_version_id) REFERENCES unique_proposition_sets(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_up_type_primary FOREIGN KEY (primary_type_id, guideline_version_id) REFERENCES guideline_element_types(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_up_type_secondary FOREIGN KEY (secondary_type_id, guideline_version_id) REFERENCES guideline_element_types(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT chk_up_range CHECK (end_index > start_index)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='唯一命题（A-03；不重叠由 FinalSetBuilder/OverlapPolicy 事务内校验，跨行无法 CHECK）';
CREATE TABLE annotation_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, guideline_version_id BIGINT UNSIGNED NOT NULL, annotator_id BIGINT UNSIGNED NOT NULL,
  stage ENUM('PROPOSITION','RELATION') NOT NULL, round_no INT UNSIGNED NOT NULL DEFAULT 1, version_no INT UNSIGNED NOT NULL DEFAULT 1,
  status ENUM('DRAFT','SUBMITTED','FROZEN','SUPERSEDED') NOT NULL DEFAULT 'DRAFT' COMMENT 'PROPOSITION: DRAFT→FROZEN；RELATION: DRAFT→SUBMITTED',
  unique_proposition_set_id BIGINT UNSIGNED NULL COMMENT 'RELATION 阶段必填：关系版本基线唯一命题集（A-04）',
  submitted_at DATETIME NULL, frozen_at DATETIME NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_av_version (task_document_id, annotator_id, stage, round_no, version_no), UNIQUE KEY uk_av_id_gv (id, guideline_version_id), UNIQUE KEY uk_av_id_ups (id, unique_proposition_set_id),
  KEY idx_av_td_stage_status (task_document_id, stage, status),
  CONSTRAINT fk_av_td FOREIGN KEY (task_document_id, guideline_version_id) REFERENCES task_documents(id, guideline_version_id) ON DELETE CASCADE,
  CONSTRAINT fk_av_user FOREIGN KEY (annotator_id) REFERENCES users(id) ON DELETE RESTRICT, CONSTRAINT fk_av_ups FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT,
  CONSTRAINT chk_av_stage_status CHECK ((stage='PROPOSITION' AND status IN ('DRAFT','FROZEN','SUPERSEDED')) OR (stage='RELATION' AND status IN ('DRAFT','SUBMITTED','SUPERSEDED'))),
  CONSTRAINT chk_av_relation_ups CHECK ((stage='PROPOSITION' AND unique_proposition_set_id IS NULL) OR (stage='RELATION' AND unique_proposition_set_id IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='标注版本（命题个人版/关系个人版；A-03/A-04）';
CREATE TABLE propositions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, annotation_version_id BIGINT UNSIGNED NOT NULL, guideline_version_id BIGINT UNSIGNED NOT NULL, prop_code VARCHAR(16) NOT NULL, text TEXT NOT NULL,
  primary_type_id BIGINT UNSIGNED NULL, secondary_type_id BIGINT UNSIGNED NULL, primary_code VARCHAR(16) NULL COMMENT '冗余 code（A-09）', secondary_code VARCHAR(16) NULL,
  start_index INT UNSIGNED NOT NULL COMMENT 'UTF-16 码元 [start,end)', end_index INT UNSIGNED NOT NULL, pos_x DECIMAL(5,2) NULL, pos_y DECIMAL(5,2) NULL, sort_order INT NOT NULL DEFAULT 0,
  source ENUM('ANNOTATOR','ADJUDICATOR_SUPPLEMENT') NOT NULL DEFAULT 'ANNOTATOR' COMMENT 'BR-81 裁定人补充', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_prop_code (annotation_version_id, prop_code), KEY idx_prop_range (annotation_version_id, start_index, end_index),
  CONSTRAINT fk_prop_av FOREIGN KEY (annotation_version_id, guideline_version_id) REFERENCES annotation_versions(id, guideline_version_id) ON DELETE CASCADE,
  CONSTRAINT fk_prop_type_primary FOREIGN KEY (primary_type_id, guideline_version_id) REFERENCES guideline_element_types(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_prop_type_secondary FOREIGN KEY (secondary_type_id, guideline_version_id) REFERENCES guideline_element_types(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT chk_prop_range CHECK (end_index > start_index)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='命题（个人命题版本内；原句逐字/越界/不重叠由服务层校验，BR-21/22/23）';
CREATE TABLE relations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, annotation_version_id BIGINT UNSIGNED NOT NULL, guideline_version_id BIGINT UNSIGNED NOT NULL,
  unique_proposition_set_id BIGINT UNSIGNED NOT NULL COMMENT '关系版本基线唯一命题集（A-04）', rel_code VARCHAR(16) NOT NULL, relation_type_id BIGINT UNSIGNED NOT NULL, type_code CHAR(1) NOT NULL COMMENT '冗余 S/A/M/J/I（展示/过滤）',
  dedup_key VARCHAR(255) NOT NULL COMMENT '版本内判重键（A-06/RelationKeyPolicy）', status ENUM('ACTIVE','PENDING_RELABEL','PENDING_TIE') NOT NULL DEFAULT 'ACTIVE', status_reason VARCHAR(500) NULL,
  active_dedup_key VARCHAR(255) GENERATED ALWAYS AS (IF(status='ACTIVE', dedup_key, NULL)) STORED COMMENT '仅 ACTIVE 参与唯一（A-06）',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_rel_code (annotation_version_id, rel_code), UNIQUE KEY uk_rel_active_dedup (annotation_version_id, active_dedup_key),
  UNIQUE KEY uk_rel_id_av_ups (id, annotation_version_id, unique_proposition_set_id), KEY idx_rel_ups_status (unique_proposition_set_id, status),
  CONSTRAINT fk_rel_av FOREIGN KEY (annotation_version_id, guideline_version_id) REFERENCES annotation_versions(id, guideline_version_id) ON DELETE CASCADE,
  CONSTRAINT fk_rel_av_ups FOREIGN KEY (annotation_version_id, unique_proposition_set_id) REFERENCES annotation_versions(id, unique_proposition_set_id) ON DELETE CASCADE,
  CONSTRAINT fk_rel_type FOREIGN KEY (relation_type_id, guideline_version_id) REFERENCES guideline_relation_types(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT chk_rel_type_code CHECK (type_code IN ('S','A','M','J','I'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='个人关系（A-04：无 endpoints JSON/expression；A-06：status+active_dedup_key）';
CREATE TABLE relation_endpoints (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, relation_id BIGINT UNSIGNED NOT NULL, annotation_version_id BIGINT UNSIGNED NOT NULL, unique_proposition_set_id BIGINT UNSIGNED NOT NULL COMMENT '冗余基线，用于复合 FK 锁定端点域（A-04）',
  ordinal TINYINT UNSIGNED NOT NULL COMMENT '0 起：S/A 0=SOURCE,1=TARGET；J/M/I 0..n-1', endpoint_role ENUM('SOURCE','TARGET','MEMBER') NOT NULL, endpoint_type ENUM('PROPOSITION','RELATION') NOT NULL,
  proposition_id BIGINT UNSIGNED NULL COMMENT 'FK → unique_propositions(id)（D2：关系端点基于唯一命题集）', child_relation_id BIGINT UNSIGNED NULL COMMENT '嵌套子关系（同版本同基线）',
  PRIMARY KEY (id), UNIQUE KEY uk_re_ordinal (relation_id, ordinal), UNIQUE KEY uk_re_prop (relation_id, proposition_id), UNIQUE KEY uk_re_child (relation_id, child_relation_id),
  KEY idx_re_prop_baseline (proposition_id, unique_proposition_set_id), KEY idx_re_child_ver (child_relation_id, annotation_version_id, unique_proposition_set_id), KEY idx_re_av_baseline (annotation_version_id, unique_proposition_set_id),
  CONSTRAINT fk_re_relation FOREIGN KEY (relation_id, annotation_version_id, unique_proposition_set_id) REFERENCES relations(id, annotation_version_id, unique_proposition_set_id) ON DELETE CASCADE,
  CONSTRAINT fk_re_prop FOREIGN KEY (proposition_id, unique_proposition_set_id) REFERENCES unique_propositions(id, unique_proposition_set_id) ON DELETE RESTRICT,
  CONSTRAINT fk_re_child FOREIGN KEY (child_relation_id, annotation_version_id, unique_proposition_set_id) REFERENCES relations(id, annotation_version_id, unique_proposition_set_id) ON DELETE RESTRICT,
  CONSTRAINT chk_re_kind CHECK ((endpoint_type='PROPOSITION' AND proposition_id IS NOT NULL AND child_relation_id IS NULL) OR (endpoint_type='RELATION' AND proposition_id IS NULL AND child_relation_id IS NOT NULL)),
  CONSTRAINT chk_re_role CHECK ((endpoint_role='SOURCE' AND ordinal=0) OR (endpoint_role='TARGET' AND ordinal=1) OR (endpoint_role='MEMBER' AND ordinal>=0)),
  CONSTRAINT chk_re_noself CHECK (child_relation_id IS NULL OR child_relation_id <> relation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='个人关系端点（A-04；复合 FK 保证端点属于关系版本基线唯一命题集、子关系同版本同基线）';
CREATE TABLE proposition_mappings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, unique_proposition_set_id BIGINT UNSIGNED NOT NULL, unique_proposition_id BIGINT UNSIGNED NULL,
  source_annotation_version_id BIGINT UNSIGNED NULL, source_proposition_id BIGINT UNSIGNED NULL, source_unique_proposition_id BIGINT UNSIGNED NULL COMMENT 'D11 修订映射：旧唯一命题→新唯一命题',
  map_status ENUM('MAPPED','PENDING_REMAP') NOT NULL DEFAULT 'MAPPED', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_pm_personal (source_annotation_version_id, source_proposition_id), UNIQUE KEY uk_pm_revision (unique_proposition_set_id, source_unique_proposition_id),
  KEY idx_pm_set_status (unique_proposition_set_id, map_status), KEY idx_pm_up (unique_proposition_id),
  CONSTRAINT fk_pm_set FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE CASCADE, CONSTRAINT fk_pm_up FOREIGN KEY (unique_proposition_id) REFERENCES unique_propositions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pm_src FOREIGN KEY (source_annotation_version_id) REFERENCES annotation_versions(id) ON DELETE CASCADE, CONSTRAINT fk_pm_srcprop FOREIGN KEY (source_proposition_id) REFERENCES propositions(id) ON DELETE CASCADE,
  CONSTRAINT fk_pm_srcup FOREIGN KEY (source_unique_proposition_id) REFERENCES unique_propositions(id) ON DELETE RESTRICT,
  CONSTRAINT chk_pm_source CHECK ((source_annotation_version_id IS NOT NULL AND source_proposition_id IS NOT NULL AND source_unique_proposition_id IS NULL) OR (source_annotation_version_id IS NULL AND source_proposition_id IS NULL AND source_unique_proposition_id IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='命题映射（BR-84 个人→唯一；A-06 修订旧唯→新唯；PENDING_REMAP 不阻断 UC-12）';
CREATE TABLE unique_relation_sets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, guideline_version_id BIGINT UNSIGNED NOT NULL, round_no INT UNSIGNED NOT NULL DEFAULT 1, revision_no INT UNSIGNED NOT NULL DEFAULT 1,
  unique_proposition_set_id BIGINT UNSIGNED NOT NULL COMMENT '基线唯一命题集（BR-57 前置：必须 FORMED）', status ENUM('DRAFT','FORMED','SUPERSEDED') NOT NULL DEFAULT 'DRAFT',
  declare_no_relation TINYINT(1) NOT NULL DEFAULT 0, no_relation_reason VARCHAR(500) NULL, based_on_version_ids JSON NOT NULL,
  formed_flag TINYINT GENERATED ALWAYS AS (IF(status='FORMED',1,NULL)) STORED, formed_by BIGINT UNSIGNED NOT NULL, formed_at DATETIME NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_urs_round_rev (task_document_id, round_no, revision_no), UNIQUE KEY uk_urs_formed (task_document_id, formed_flag), UNIQUE KEY uk_urs_id_gv (id, guideline_version_id), UNIQUE KEY uk_urs_id_ups (id, unique_proposition_set_id),
  CONSTRAINT fk_urs_td FOREIGN KEY (task_document_id, guideline_version_id) REFERENCES task_documents(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_urs_ups FOREIGN KEY (unique_proposition_set_id, guideline_version_id) REFERENCES unique_proposition_sets(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_urs_formed_by FOREIGN KEY (formed_by) REFERENCES users(id) ON DELETE RESTRICT,
  -- 注意：下列 CHAR_LENGTH 仅用于“无关系声明理由去空白 ≥10 字”（UC-12 6b），不用于字符索引；字符索引一律 UTF-16 码元（D-11）
  CONSTRAINT chk_urs_empty_reason CHECK (declare_no_relation = 0 OR (no_relation_reason IS NOT NULL AND CHAR_LENGTH(TRIM(no_relation_reason)) >= 10))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='唯一关系集头（A-03；A-11 空关系显式声明）';
CREATE TABLE unique_relations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, unique_relation_set_id BIGINT UNSIGNED NOT NULL, guideline_version_id BIGINT UNSIGNED NOT NULL, unique_proposition_set_id BIGINT UNSIGNED NOT NULL COMMENT '基线唯一命题集（冗余）',
  rel_code VARCHAR(16) NOT NULL, relation_type_id BIGINT UNSIGNED NOT NULL, type_code CHAR(1) NOT NULL, dedup_key VARCHAR(255) NOT NULL COMMENT '最终键：S/A 有序源+目标+类型；J/M/I 元数+无序端点集+类型', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_ur_code (unique_relation_set_id, rel_code), UNIQUE KEY uk_ur_dedup (unique_relation_set_id, dedup_key), UNIQUE KEY uk_ur_id_set (id, unique_relation_set_id), UNIQUE KEY uk_ur_id_baseline (id, unique_proposition_set_id),
  CONSTRAINT fk_ur_set FOREIGN KEY (unique_relation_set_id, guideline_version_id) REFERENCES unique_relation_sets(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ur_set_base FOREIGN KEY (unique_relation_set_id, unique_proposition_set_id) REFERENCES unique_relation_sets(id, unique_proposition_set_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ur_type FOREIGN KEY (relation_type_id, guideline_version_id) REFERENCES guideline_relation_types(id, guideline_version_id) ON DELETE RESTRICT,
  CONSTRAINT chk_ur_type_code CHECK (type_code IN ('S','A','M','J','I'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='唯一关系（A-03/A-06 判重键 DB 兜底）';
CREATE TABLE unique_relation_endpoints (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, unique_relation_id BIGINT UNSIGNED NOT NULL, unique_relation_set_id BIGINT UNSIGNED NOT NULL, baseline_prop_set_id BIGINT UNSIGNED NOT NULL COMMENT '= unique_relation_sets.unique_proposition_set_id，由复合 FK 锁定',
  ordinal TINYINT UNSIGNED NOT NULL, endpoint_role ENUM('SOURCE','TARGET','MEMBER') NOT NULL, endpoint_type ENUM('UNIQUE_PROPOSITION','UNIQUE_RELATION') NOT NULL,
  unique_proposition_id BIGINT UNSIGNED NULL, child_unique_relation_id BIGINT UNSIGNED NULL,
  PRIMARY KEY (id), UNIQUE KEY uk_ure_ordinal (unique_relation_id, ordinal), UNIQUE KEY uk_ure_prop (unique_relation_id, unique_proposition_id), UNIQUE KEY uk_ure_child (unique_relation_id, child_unique_relation_id),
  KEY idx_ure_parent_set (unique_relation_id, unique_relation_set_id), KEY idx_ure_parent_base (unique_relation_id, baseline_prop_set_id), KEY idx_ure_prop_base (unique_proposition_id, baseline_prop_set_id), KEY idx_ure_child_set (child_unique_relation_id, unique_relation_set_id), KEY idx_ure_set_base (unique_relation_set_id, baseline_prop_set_id),
  CONSTRAINT fk_ure_parent_set FOREIGN KEY (unique_relation_id, unique_relation_set_id) REFERENCES unique_relations(id, unique_relation_set_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ure_parent_base FOREIGN KEY (unique_relation_id, baseline_prop_set_id) REFERENCES unique_relations(id, unique_proposition_set_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ure_set_base FOREIGN KEY (unique_relation_set_id, baseline_prop_set_id) REFERENCES unique_relation_sets(id, unique_proposition_set_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ure_prop FOREIGN KEY (unique_proposition_id, baseline_prop_set_id) REFERENCES unique_propositions(id, unique_proposition_set_id) ON DELETE RESTRICT,
  CONSTRAINT fk_ure_child FOREIGN KEY (child_unique_relation_id, unique_relation_set_id) REFERENCES unique_relations(id, unique_relation_set_id) ON DELETE RESTRICT,
  CONSTRAINT chk_ure_kind CHECK ((endpoint_type='UNIQUE_PROPOSITION' AND unique_proposition_id IS NOT NULL AND child_unique_relation_id IS NULL) OR (endpoint_type='UNIQUE_RELATION' AND unique_proposition_id IS NULL AND child_unique_relation_id IS NOT NULL)),
  CONSTRAINT chk_ure_role CHECK ((endpoint_role='SOURCE' AND ordinal=0) OR (endpoint_role='TARGET' AND ordinal=1) OR (endpoint_role='MEMBER' AND ordinal>=0)),
  CONSTRAINT chk_ure_noself CHECK (child_unique_relation_id IS NULL OR child_unique_relation_id <> unique_relation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='唯一关系端点（A-04；复合 FK 锁定基线唯一命题集与同集嵌套）';
CREATE TABLE diagram_layouts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, owner_type ENUM('ANNOTATION_VERSION','UNIQUE_RELATION_SET') NOT NULL, owner_id BIGINT UNSIGNED NOT NULL, layout_json JSON NOT NULL COMMENT '节点坐标/边/画布（展示缓存，可独立重算比对）',
  canvas_w SMALLINT UNSIGNED NOT NULL DEFAULT 1000, canvas_h SMALLINT UNSIGNED NOT NULL DEFAULT 720, zoom DECIMAL(4,2) NOT NULL DEFAULT 1.00, layout_version INT UNSIGNED NOT NULL DEFAULT 1, updated_by BIGINT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_layout_owner (owner_type, owner_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='图示布局（A-03；BR-43 工作台布局回写；多态 owner 无 FK，展示缓存）';
CREATE TABLE adjudications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, stage ENUM('PROPOSITION','RELATION') NOT NULL, round_no INT UNSIGNED NOT NULL DEFAULT 1, adjudicator_id BIGINT UNSIGNED NOT NULL,
  status ENUM('DRAFT','SUBMITTED','SUSPENDED','SUPERSEDED') NOT NULL DEFAULT 'DRAFT',
  unique_proposition_set_id BIGINT UNSIGNED NULL COMMENT '关系裁定：当前基线 FORMED 唯一命题集；命题裁定提交后回填产出集', unique_relation_set_id BIGINT UNSIGNED NULL,
  declare_no_relation TINYINT(1) NOT NULL DEFAULT 0, no_relation_reason VARCHAR(500) NULL, based_on_version_ids JSON NULL,
  legacy_decisions_json JSON NULL COMMENT 'A-16：旧 adjudications.decisions_json 只读存档（旧决策无理由无法满足 BR-52，不伪造迁入 adjudication_items）',
  submitted_at DATETIME NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_adj_round (task_document_id, stage, round_no), KEY idx_adj_urs (unique_relation_set_id), KEY idx_adj_ups (unique_proposition_set_id),
  CONSTRAINT fk_adj_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE CASCADE, CONSTRAINT fk_adj_user FOREIGN KEY (adjudicator_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_adj_ups FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT, CONSTRAINT fk_adj_urs FOREIGN KEY (unique_relation_set_id) REFERENCES unique_relation_sets(id) ON DELETE RESTRICT,
  CONSTRAINT chk_adj_submitted CHECK (status <> 'SUBMITTED' OR (stage='PROPOSITION' AND unique_proposition_set_id IS NOT NULL) OR (stage='RELATION' AND unique_proposition_set_id IS NOT NULL AND unique_relation_set_id IS NOT NULL)),
  -- 注意：下列 CHAR_LENGTH 仅用于“无关系声明理由去空白 ≥10 字”（UC-12 6b），不用于字符索引（D-11）
  CONSTRAINT chk_adj_empty_reason CHECK (declare_no_relation = 0 OR (no_relation_reason IS NOT NULL AND CHAR_LENGTH(TRIM(no_relation_reason)) >= 10))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='裁定会话（A-03 两阶段；一轮一行；A-13 乐观锁 version；草稿保存不可用 ON DUPLICATE KEY UPDATE…WHERE）';
CREATE TABLE adjudication_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, adjudication_id BIGINT UNSIGNED NOT NULL, item_type ENUM('PROPOSITION','RELATION') NOT NULL, target_key VARCHAR(255) NOT NULL COMMENT '候选条目键（命题：字符区间+文本哈希；关系：候选键）',
  action ENUM('ADOPT','RELABEL','MERGE','NEW','REJECT','AUTO_PASS','EXPERT_REF','EXPERT_RESOLVED') NOT NULL, adopted_version_id BIGINT UNSIGNED NULL, value_json JSON NULL, reason VARCHAR(500) NULL,
  expert_referral_id BIGINT UNSIGNED NULL COMMENT 'EXPERT_* 动作关联（逻辑引用，避免与 expert_referrals 循环 FK）', created_by BIGINT UNSIGNED NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_item_target (adjudication_id, item_type, target_key), KEY idx_item_referral (expert_referral_id),
  CONSTRAINT fk_item_adj FOREIGN KEY (adjudication_id) REFERENCES adjudications(id) ON DELETE CASCADE, CONSTRAINT fk_item_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  -- 注意：下列 CHAR_LENGTH 仅用于“动作驱动理由去空白 ≥10 字”（BR-52），不用于字符索引；字符索引一律 UTF-16 码元 [start,end)（D-11 禁用 CHAR_LENGTH 仅指字符索引）
  CONSTRAINT chk_item_reason CHECK (action = 'AUTO_PASS' OR (reason IS NOT NULL AND CHAR_LENGTH(TRIM(reason)) >= 10)),
  CONSTRAINT chk_item_autopass CHECK (action <> 'AUTO_PASS' OR reason IS NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='裁定项（A-03；BR-52 动作驱动理由 ≥10 字）';
CREATE TABLE expert_referrals (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, adjudication_id BIGINT UNSIGNED NOT NULL, target_key VARCHAR(255) NOT NULL,
  dispute_point VARCHAR(1000) NOT NULL, question VARCHAR(1000) NOT NULL, status ENUM('PENDING','SUSPENDED','RESOLVED','WITHDRAWN') NOT NULL DEFAULT 'PENDING',
  deadline_at DATETIME NULL, conclusion TEXT NULL, attachment_path VARCHAR(512) NULL, created_by BIGINT UNSIGNED NOT NULL, resolved_by BIGINT UNSIGNED NULL, resolved_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id), KEY idx_er_doc_status (task_document_id, status), KEY idx_er_adj (adjudication_id),
  CONSTRAINT fk_er_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE CASCADE, CONSTRAINT fk_er_adj FOREIGN KEY (adjudication_id) REFERENCES adjudications(id) ON DELETE CASCADE,
  CONSTRAINT fk_er_created FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT, CONSTRAINT fk_er_resolved_by FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_er_resolved CHECK (status <> 'RESOLVED' OR (conclusion IS NOT NULL AND resolved_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='专家裁决争议条目（A-12，BR-58/59/60；专家不建账号、不设权限位；超时只 SUSPENDED）';
CREATE TABLE export_snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_id BIGINT UNSIGNED NOT NULL, task_document_id BIGINT UNSIGNED NOT NULL, unique_proposition_set_id BIGINT UNSIGNED NOT NULL, unique_relation_set_id BIGINT UNSIGNED NOT NULL, guideline_version_id BIGINT UNSIGNED NOT NULL,
  snapshot_json JSON NOT NULL COMMENT '唯一命题/关系/端点/派生角色/布局/字符索引/指南版本/对角矩阵', content_hash CHAR(64) NOT NULL, frozen_by BIGINT UNSIGNED NOT NULL, frozen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_snap_urs (unique_relation_set_id), KEY idx_snap_td (task_document_id), KEY idx_snap_task (task_id),
  CONSTRAINT fk_snap_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE RESTRICT, CONSTRAINT fk_snap_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE RESTRICT,
  CONSTRAINT fk_snap_ups FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT, CONSTRAINT fk_snap_urs FOREIGN KEY (unique_relation_set_id) REFERENCES unique_relation_sets(id) ON DELETE RESTRICT,
  CONSTRAINT fk_snap_gv FOREIGN KEY (guideline_version_id) REFERENCES guideline_versions(id) ON DELETE RESTRICT, CONSTRAINT fk_snap_frozen_by FOREIGN KEY (frozen_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='导出快照（A-07：kernel/snapshot 所有；提交事务内按文书冻结；UNIQUE(unique_relation_set_id) 保证 BR-65 复用）';
CREATE TABLE exports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_id BIGINT UNSIGNED NOT NULL, task_document_id BIGINT UNSIGNED NULL COMMENT 'NULL=任务级汇总导出（A-07）', snapshot_id BIGINT UNSIGNED NULL COMMENT '单文书导出直接引用；任务级为 NULL', manifest_json JSON NULL COMMENT '任务级导出：{snapshot_ids:[…], hashes:{…}}',
  filename VARCHAR(255) NOT NULL, format ENUM('JSON','EXCEL','SVG','PNG','JPG') NOT NULL, guideline_version VARCHAR(16) NOT NULL, file_path VARCHAR(512) NOT NULL COMMENT '含 exportId 的相对路径，不覆盖旧文件', download_url VARCHAR(512) NULL COMMENT '受控下载端点 /exports/{id}/download', file_hash CHAR(64) NULL,
  created_by BIGINT UNSIGNED NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), KEY idx_exp_task (task_id, created_at), KEY idx_exp_td (task_document_id), KEY idx_exp_snap (snapshot_id),
  CONSTRAINT fk_exp_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE RESTRICT, CONSTRAINT fk_exp_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE RESTRICT,
  CONSTRAINT fk_exp_snap FOREIGN KEY (snapshot_id) REFERENCES export_snapshots(id) ON DELETE RESTRICT, CONSTRAINT fk_exp_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT chk_exp_kind CHECK ((task_document_id IS NOT NULL AND snapshot_id IS NOT NULL AND manifest_json IS NULL) OR (task_document_id IS NULL AND snapshot_id IS NULL AND manifest_json IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='导出记录（A-07/BR-64：只增不改不删；单文书 or 任务级汇总两类；幂等键在 idempotency_records）';
CREATE TABLE audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  event_type ENUM('GUIDELINE','MEMBER_PERMISSION','TASK_TERMINATE','PROPOSITION_FINALIZE','PROPOSITION_ADJUDICATION','RELATION_ADJUDICATION','EXPERT_BACKFILL','EXPORT','RESULT_VIEW','ACCESS_DENIED') NOT NULL,
  action VARCHAR(64) NOT NULL COMMENT '兼容现有 action 命名，如 relation.adjudication.submit', operator_id BIGINT UNSIGNED NULL, operator_role VARCHAR(32) NULL,
  task_id BIGINT UNSIGNED NULL, task_document_id BIGINT UNSIGNED NULL, entity_type VARCHAR(32) NULL, entity_id BIGINT UNSIGNED NULL,
  before_json JSON NULL, after_json JSON NULL COMMENT '替代旧 payload（schema.sql:247）', result ENUM('SUCCESS','FAILED','DENIED') NOT NULL DEFAULT 'SUCCESS', trace_id CHAR(32) NULL, ip VARCHAR(45) NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), KEY idx_audit_task_time (task_id, created_at), KEY idx_audit_event_time (event_type, created_at), KEY idx_audit_entity (entity_type, entity_id), KEY idx_audit_trace (trace_id), KEY idx_audit_user (operator_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='审计日志（A-14/RID-G-02：9 类必录事件+ACCESS_DENIED；无 updated_at；应用账号仅 SELECT/INSERT）';
CREATE TABLE idempotency_records (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, scope VARCHAR(64) NOT NULL COMMENT '如 RELATION_ADJUDICATION/PROPOSITION_ADJUDICATION/EXPORT/GUIDE_PUBLISH/PRACTICE_PUBLISH/PROPOSITION_FINALIZE', scope_key VARCHAR(64) NOT NULL COMMENT 'taskDocumentId 或 taskId 或 guidelineVersionId',
  idem_key VARCHAR(64) NOT NULL, request_hash CHAR(64) NOT NULL COMMENT 'sha256(canonical(request))', result_json JSON NOT NULL COMMENT '首次成功 data（重放返回）', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_idem_scope (scope, scope_key, idem_key), KEY idx_idem_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='幂等记录（A-13；成功与业务同事务写入，失败/阻断整体回滚不留记录）';
```

### 3.4 对 Round 2 指出问题的修正核对表

| Round 2/仲裁要求 | 本定稿落点 | 验证方式 |
|---|---|---|
| MySQL 无 `ON DUPLICATE KEY UPDATE … WHERE` | I-3 语义与 §2.5 `AdjudicationRepo`：`SELECT … FOR UPDATE`→无则 INSERT（`baseVersion=0`）→有则 `UPDATE … WHERE id=? AND version=?`；DDL `adjudications.version` | 并发两个草稿保存同一 `baseVersion`：1 个成功、1 个 affectedRows=0→409 `CONFLICT_VERSION_STALE` |
| 移除 `relations.endpoints` JSON 与 `expression` | `relations` 表无 `endpoints`/`expression` 列；`relation_endpoints` 唯一真源 | 表达式由 `relation_endpoints`+`relations.type_code` 派生（展示层）；DDL 中无 JSON 端点列 |
| `relations.status` 与 `active_dedup_key` | `relations.status ENUM('ACTIVE','PENDING_RELABEL','PENDING_TIE')`、`status_reason`、生成列 `active_dedup_key`+`UNIQUE(annotation_version_id, active_dedup_key)` | 同键并发 ACTIVE 两行被唯一键拒绝→422 `VALIDATION_DUPLICATE_RELATION_KEY`；`PENDING_TIE` 行 `active_dedup_key=NULL` 可暂存（A-06） |
| 端点自引用 CHECK/唯一约束/`endpoint_role` | 两套端点表均有 `uk_*_ordinal/uk_*_prop/uk_*_child`、`chk_*_noself`、`chk_*_kind`、`chk_*_role` | 删/插重复端点、自引用、角色/ordinal 不匹配被 DB 拒绝 |
| `unique_proposition_sets` 加 `revision_no` 与 `formed_flag` | `revision_no`、`supersedes_set_id`、`formed_flag`、`UNIQUE(task_document_id, round_no, revision_no)`、`UNIQUE(task_document_id, formed_flag)` | 修订时先 `UPDATE old SET status='SUPERSEDED'` 再 INSERT 新 FORMED；同文书二次 FORMED 被拒 |
| `adjudication_items` 理由≥10 字 CHECK 与 D-11 注释 | `chk_item_reason`、`chk_item_autopass`，DDL 行前注释“仅用于理由字数，不用于字符索引”；`adjudications`/`unique_relation_sets` 同类 CHECK 均有相同注释 | `action='ADOPT'` 且 `reason='  '` 插入失败；理由 9 个汉字失败、10 个通过；字符索引另由 `VARCHAR/INT` 与 UTF-16 校验保证 |
| `export_snapshots UNIQUE(unique_relation_set_id)` | 表内 `uk_snap_urs`；`exports` 含 `task_id`+`task_document_id NULL`+`snapshot_id NULL`+`manifest_json`+`chk_exp_kind` | 每文书每唯一关系集至多一份快照；第二次冻结 `reused:true`；任务级导出 `task_document_id=NULL` 且 `manifest_json` 非空 |
| `audit_logs` 9 类事件扩展 | `event_type` 含 9 类+`ACCESS_DENIED`；`before_json/after_json/result/trace_id/operator_role/ip`；无 `updated_at`；无 UPDATE/DELETE 权限 | `kernel/audit` 仅 `append`/`appendDetached`；应用账号授权脚本 `GRANT SELECT, INSERT ON audit_logs` |
| `idempotency_records` 唯一键 | `UNIQUE(scope, scope_key, idem_key)`；`request_hash`+`result_json` | 同 key 同 hash→200 `replayed:true`；异 hash→409；失败回滚后无行（A-13） |
| 端点 FK → `unique_propositions`/`unique_relations` 与基线保证 | §3.2 复合 FK 方案（冗余 `unique_proposition_set_id`/`baseline_prop_set_id`+`UNIQUE` 键） | 尝试把端点指向非基线唯一命题集/跨版本子关系：INSERT 被外键拒绝（与 BR-83 一致） |
| 类型来自所绑指南版本 | §3.2 `guideline_version_id` 链 + 复合 FK + 冗余 code | 用 v1.2 类型 id 插入绑定 v1.1 的任务命题：复合 FK 拒绝；`primary_type_id` 指向不存在的类型：拒绝 |

---

## 4. 迁移表（A-16；旧 10 个路由文件 + 旧 12 张表 + 旧 `finalVersion.js`）

### 4.1 路由与端点迁移

| 现有文件（证据） | 旧端点 | 目标处置 | 目标端点 / 业务方法 | 破坏性变更与兼容策略 |
|---|---|---|---|---|
| `routes/auth.js`（`auth.js:35-58`） | POST `/auth/login`、`/auth/logout`、`/auth/register`；GET `/auth/me` | 保留 | 同路径（后续 I-AUTH-01 OIDC 适配器） | 无破坏；`/register` 与 SSO 关系待核实 |
| `routes/users.js`（brief §3.1） | GET `/users`；PUT `/users/me`、`/users/me/password`；POST `/users/me/deactivate` | 保留 | 同路径 | 无 |
| `routes/labels.js`（`labels.js:9,35,50`；均仅 `authRequired`） | GET/POST `/labels`；DELETE `/labels/:code` | GET 保留只读过渡；POST/DELETE **下线** | GET 返回 `guideline_element_types`（v1.2）只读；写操作改由管理员 `PATCH /guides/:versionId/element-types`（新增 `GuideService`，`assertGuideAdmin`） | 破坏：非管理员写 `/labels` 由 200 变 **410 `GONE_LABELS_MANAGED_BY_GUIDE`**（P2 起）；P3 删除路由；`labels` 表更名 `labels_legacy` 只读一阶段 |
| `routes/tasks.js`（`tasks.js:119,134,162,185,366,389,474,563,650,756`；仅 POST `/tasks` 用 `creatorRequired`） | GET `/tasks`、`/my-tasks`、`/tasks/:id/labels`；POST `/tasks`、`/tasks/:id/reset`、`/tasks/bulk-assign`、`/tasks/bulk-adjudicators`；PUT `/tasks/:id`、`/:id/assignees`、`/:id/adjudicators` | **重构拆分** | `tasks.js` 仅留任务容器 CRUD；新增 `modules/task/api`：`/tasks/:taskId/documents/:documentId/members`（PUT 替换式）、`/tasks/:taskId/documents`（查询）；`/tasks/:id/reset` 改为软终止/受限删除（仅 DRAFT/PENDING_ANNOTATION 且无 FROZEN/SUBMITTED/裁定/导出数据；不 `DELETE exports/adjudications/annotation_versions`，`tasks.js:423-432` 废弃）；`/tasks/:id/labels`→读取任务绑定指南类型（`GET /tasks/:taskId/guideline`） | 破坏：`POST /tasks` 不再接收 `sourceText/reasonText/docType`（先 `POST /documents` 入池再引用 `documentId`）；人员分配改文书级并补 `assertCanManageTask`/`AccessPort`，非创建者 403；「标注者优先静默跳过/删除兼任」改 409 `FORBIDDEN_INDEPENDENCE`（`tasks.js:313-322,586-630`）；每任务 1 裁定者→每文书恰 1（`adjudicator_slot`）；`PUT /tasks/:id/assignees` 等旧路径 P2 起 410 `GONE_TASK_LEVEL_ASSIGNMENT` |
| `routes/annotations.js`（`annotations.js:29,99,177,265,331`；仅 `authRequired`） | GET/PUT `/tasks/:id/annotations`；POST `/tasks/:id/annotations/submit`；GET `/tasks/:id/final`、`/tasks/:id/review` | **拆分改造** | 命题/关系分开：`GET/PUT /tasks/:taskId/documents/:documentId/proposition-versions/current`、`POST …/proposition-versions/finalize`；`GET/PUT …/relation-versions/current`、`POST …/relation-versions/submit`；`/tasks/:id/final`→`GET …/result`（只读唯一集+快照）；`/review`→`ReviewService.loadRelationVersionColumns`（裁定工作台只读列） | 破坏：`taskId`→`(taskId, documentId)`；「标注提交」拆为命题定版（FROZEN）与关系提交（SUBMITTED）；`/review` 现状 `cutComparison.diffRatio=0,threshold=10` 占位（`annotations.js:391-414`）废弃；补成员/独立性校验（现状任意登录用户可读任意任务标注）；旧路径 P2 起 410 |
| `routes/adjudications.js`（`adjudications.js:10-141`） | POST `/tasks/:id/adjudicate`（旧 body `decisions[]` `mode=version/reject/relabel/expert`） | **废弃（410）+ 拆分** | 新：`GET …/relation-adjudication/workspace`、`PUT …/draft`、`POST …/submit`；命题阶段对称 `…/proposition-adjudication/workspace/{draft,submit}`；`…/proposition-revisions`；`…/expert-referrals` | **P2 起旧端点统一返回 410 `GONE_USE_PHASED_ADJUDICATION`**（`data.replacementEndpoints` 列新路径）；**P3 删除**路由与 `utils/finalVersion.js`；不设兼容适配器（A-16；`:id` 语义任务=文书在 D3 下无法映射，一次调用混做两阶段）；前端单文件 `index.html` 同版本切换 |
| `routes/documents.js`（`documents.js:20,53,62-67`） | POST `/documents/parse`、`/documents/extract-reason`（带 `taskId` 时写 `tasks`） | 改造 | `/documents/parse` 返回 `textLengthUtf16`；新增数据池 `POST/GET /documents`（`DocumentService`，`creator` 权限，返回 `documentId`、`sourceHash` 查重）；`/documents/extract-reason` 改传 `documentId` 写 `documents.reason_*` | 破坏：`taskId`→`documentId`；补 `creatorRequired`（现状仅 `authRequired`）；索引在清洗后计算（§2.1 D-11） |
| `routes/exports.js`（`exports.js:559-717`；静态目录 `app.js:32`） | POST `/exports`（任意登录用户；读 `tasks.adjudicated`；客户端 `positions` 覆盖布局 `exports.js:610-630`；同名覆盖 `exports.js:645-652`）；GET `/exports/*` 静态下载 | 改造 + **静态目录下线** | 新：`POST /tasks/:taskId/exports`（`Idempotency-Key` 必填；body `{scope:'TASK' 或 'DOCUMENT', taskDocumentId?, format, filename?}`；`ExportService.export` 只读 `export_snapshots`；任务级需全部文书 `ADJUDICATED`，否则 409）；`GET /exports/:exportId/download`（认证+`canExport`/成员+`audit_logs(RESULT_VIEW)`）；移除 `app.js:32` `express.static("/exports")` | 破坏：旧 `POST /exports` 返回 **410 `GONE_USE_TASK_EXPORT_API`**（请求字段 `taskId` 实为旧文书、`positions` 覆盖破坏“导出=裁定”；旧 `taskId` 无法无损路由到多文书任务）；取消客户端布局覆盖；未裁定/无快照 409；PNG/JPG 渲染库入 `export` 模块（选型待核实）；旧导出文件迁移到受控存储目录（`file_path` 保留相对路径，`download_url` 重写为 `/exports/{id}/download`） |
| `routes/teaching.js`（`teaching.js:9,33,12-26`；仅 `authRequired`） | GET/POST `/teaching/practice`（GET 返回全部练习含 `standard_answer_json`） | 保留路径 + 加固；P4 迁 `teaching_*` 物理隔离表 | `TeachingService` + `PermissionService`/`AccessPort` 教学 `class_id` 校验；发布 `Idempotency-Key`；学生仅本班已发布练习且**不返回标准答案** | 破坏（安全修复）：非教师 POST 403；越班 403 `FORBIDDEN_CROSS_CLASS`；P4 前 `teaching_practices` 先加 `class_id/status/version` 过渡，P4 按 A-03 迁独立 `teaching_*` 同构表 |
| `routes/admin.js`（`admin.js:39,66,122,170`） | GET `/admin/users`、`/admin/audit-logs`；PUT `/admin/users/:id/creator`；POST `/admin/users/:id/deactivate` | 保留 + 扩展 | 增 `canExport` 授予/收回（`MEMBER_PERMISSION` 审计）；审计查询按 `event_type/task_document_id/trace_id` 过滤；`audit_logs` 只读 | 低破坏：`payload`→`before_json/after_json` 后旧前端字段适配（视图层可兼容 `payload=after_json`） |
| **新增**（`modules/{guide,task,annotation,adjudication,export}/api`） | — | 新增 | `guides.js`（指南版本/类型，admin）；`taskDocuments.js`（任务-文书/成员）；`relationAdjudication.js`（workspace/draft/submit/revisions/expert）；`exports.js`（任务级导出+受控下载） | 路径命名空间统一 `/tasks/:taskId/documents/:documentId/...`；全部走 `kernel/http` 信封与 `kernel/identity.PermissionService` |

### 4.2 旧 12 张表字段迁移规则（`database/schema.sql:27-253`）

| 旧表（行号） | 迁移规则/去向 | 备注 |
|---|---|---|
| `users`（27-43） | 保留；`roles` 可按需追加 `exporter`（canExport）；`teaching_role` 不变 | 不改结构；A-08 |
| `tasks`（48-73） | **1:1:1 拆分**：每旧行→`documents`（`source_text`、`case_type`、`doc_code='D'+id`、`title=old.name`、`text_length_utf16` 由 Node `source_text.length` 计算、`source_hash=sha256(source_text)`、`reason_start/end` 原值、`reason_status` 按是否人工校正、`uploaded_by=created_by`）+ 新 `tasks`（`task_code`、`name`、`guideline_version_id`=合成 v1.2 版本 id、`created_by`、`status` 由 `is_created/annotation_submitted/adjudicated` 映射：`is_created=0→DRAFT`；`is_created=1 & annotation_submitted=0→PENDING_ANNOTATION`；`annotation_submitted=1 & adjudicated=0→PENDING_PROPOSITION_ADJUDICATION`；`adjudicated=1→ADJUDICATED`（若有 `exports` 则 `EXPORTED`））+ `task_documents`（`task_id`、`document_id`、`guideline_version_id`、`sequence_no=1`、`current_round=1`、`doc_state` 由任务态投影） | `reason_text` 不落库（旧值仅用于校验 `slice(start,end)`）；`labels_json` 不迁入新类型表，整表更名 `tasks_legacy` 只读一阶段后删（A-09）；`final_annotation_version_id` 迁入 `task_documents.active_unique_prop_set_id/active_unique_rel_set_id`；`annotation_submitted/adjudicated` 布尔不再保留（由 `doc_state` 替代） |
| `task_assignees`（78-88） | 旧行→`task_document_members(task_document_id, user_id, member_role='ANNOTATOR', assigned_by=旧 creator, assigned_at=旧 assigned_at)` | 若同一 task 中某人既在 assignees 又在 adjudicators（现状代码已避免）：**保留 ANNOTATOR，丢弃 ADJUDICATOR 并记迁移冲突报告**（BR-50 优先） |
| `task_adjudicators`（94-105） | 旧行→`task_document_members(…, member_role='ADJUDICATOR')`；旧唯一键 `uk_task_adjudicators_task` 废弃，改生成列 `adjudicator_slot` 每文书恰 1 名 | 迁移后旧表更名 `*_legacy` 只读一阶段 |
| `labels`（110-123 + 种子 259-269） | 10 行迁入 `guideline_element_types`（v1.2 合成版本）：`SF/GF/SM/GM` 为 `level='primary'`；`GM-L/GM-I/GM-U/GM-M/GM-O` 父 `GM`、`SM-C` 父 `SM` 为 `secondary`；追加 `IS`/`Non` 为 `non_proposition` 且 `annotation_enabled=0`（BR-26） | 旧表更名 `labels_legacy`；`POST/DELETE /labels` 下线（§4.1） |
| `annotation_versions`（128-143） | 每条旧行拆为两条新行：① `stage='PROPOSITION'`（`status`: 旧 draft→`DRAFT`、submitted→`FROZEN`、final→`SUPERSEDED`、rejected→`SUPERSEDED`；`frozen_at=旧 submitted_at`；该任务合成 v1.2 版本 id）；② `stage='RELATION'`（仅当该版本有 relations 或旧行非 draft：`status`: 旧 draft→`DRAFT`、submitted→`SUBMITTED`、final→`SUPERSEDED`；`unique_proposition_set_id`=该任务迁移出的 FORMED 唯一命题集）；旧 `final` 版本的内容另生成 `unique_proposition_sets`/`unique_relation_sets`（`status='FORMED'`）并冻结 `export_snapshots`（`frozen_by`=管理员迁移账号，`content_hash` 迁移时计算） | 旧 `version_no` 保留为 `version_no`；`annotation_versions_legacy` 留档一阶段；旧 `status='final'` 版本不再是“唯一集”，只作来源快照 |
| `propositions`（148-165） | 复制到新 `propositions`（`prop_code/text/start_index/end_index/pos_x/pos_y/sort_order` 原值；`primary_label→primary_type_id/primary_code`，`secondary_label→secondary_type_id/secondary_code`，按 v1.2 code 查 `guideline_element_types`，找不到则 `type_id=NULL` 并记迁移异常；`source='ANNOTATOR'`）；旧 `final` 版本中的命题另复制到 `unique_propositions`（`prop_code` 重排，保留区间；`primary/secondary` 同法映射）；`text` 与 `source_text.slice(start,end)` 抽样 100% 核对，不一致者记异常不迁移（RID-F5-04） | 旧索引若来自 JS 字符串即 UTF-16 码元，迁移脚本校验后写 `text_length_utf16`；`char_length` 不参与 |
| `relations`（170-183） | 旧 `endpoints JSON` 拆表：解析 `endpoints`（数字=命题 pN；对象 `{relationId}`=嵌套子关系），**自底向上**插入新 `relations`（`annotation_version_id`、`unique_proposition_set_id`=该版本基线；`type_code` 原值；`relation_type_id` 按 v1.2 `guideline_relation_types`；`dedup_key` 用 `RelationKeyPolicy` 重算；`status='ACTIVE'`，无法解析/端点不足 2/嵌套成环→`status='PENDING_RELABEL'` 且 `status_reason='LEGACY_MIGRATION'`）与 `relation_endpoints`（`ordinal` 按旧数组顺序；S/A 前 2 个为 `SOURCE/TARGET`，J/M/I 为 `MEMBER`；`proposition_id` 指向 `unique_propositions.id`（由旧 pN→唯一命题 code 映射）；`child_relation_id` 指向新 `relations.id`）；旧 `expression` 丢弃（派生重建） | 旧数字端点语义为旧版命题序号（`finalVersion.js:22-36`），迁移必须经唯一命题映射；若端点目标是个人命题而该任务未裁定（无唯一命题集）→整版本标 `PENDING_RELABEL` 并保留 `relations_legacy` 只读（不进入可裁定关系集） |
| `adjudications`（188-203） | 旧行→新 `adjudications(task_document_id, stage='PROPOSITION', round_no=1, adjudicator_id 原值, status='SUBMITTED', unique_proposition_set_id=迁移出的 FORMED 命题集, unique_relation_set_id=FORMed 关系集（若旧任务已有关系）, based_on_version_ids=旧 submitted/final 版本 ids, submitted_at=旧 decided_at, legacy_decisions_json=旧 decisions_json)`；旧 `final_annotation_version_id` 写 `task_documents.active_unique_prop_set_id`；`decisions_json` **不伪造迁入 `adjudication_items`**（旧决策无理由，无法满足 BR-52 的 `chk_item_reason`），整份 JSON 存 `legacy_decisions_json` 只读；若旧 `label_decision/relation_decision/decisions_json` 可解析出带理由≥10 字的条目才迁入 `adjudication_items`（`target_key` 前缀 `LEGACY:`，`created_by`=裁定人） | 旧 `final` 记录对应迁移快照（`export_snapshots` 一文书一份）；旧裁定会话不作为新裁定可继续编辑入口 |
| `exports`（208-221） | 旧行→新 `exports`：`task_id`=迁移后任务 id、`task_document_id`=迁移后文书 id、`snapshot_id`=迁移生成的快照 id（按旧 `final_annotation_version_id` 生成，缺失则迁移脚本补建快照）、`filename/format/guideline_version` 原值（`JSON/Excel/SVG` 映射到枚举 `JSON/EXCEL/SVG`）、`file_path`=旧相对路径（迁入受控存储）、`download_url` 重写 `/exports/{newId}/download`、`created_by/created_at` 原值 | 旧文件同名覆盖问题不再发生（新导出路径含 `exportId`）；静态 `/exports` 目录下线，历史 URL 失效（文档注明） |
| `teaching_practices`（226-236） | 暂更名 `teaching_practices_legacy` 只读；P4 按 A-03 建独立 `teaching_*` 同构表后迁移：`title/description/source_text`→`teaching_exercises`/`teaching_items`，`standard_annotation_json` 拆为 `teaching_annotation_sets`+`teaching_propositions`+`teaching_relations`+`teaching_relation_endpoints`（与生产同构，物理隔离，D-12/BR-69） | 本轮（评分项 4 主文）仅给迁移去向，不展开教学表 DDL |
| `audit_logs`（241-253） | 旧行→新 `audit_logs`：`user_id→operator_id`、`payload→after_json`、`action` 原值、`entity_type/entity_id` 原值、`created_at` 原值；`event_type` 映射：`task.reset→TASK_TERMINATE`、`user.creator.grant/revoke`/`user.deactivate`→`MEMBER_PERMISSION`、其余→`ACCESS_DENIED`（`result='DENIED'` 或 `'SUCCESS'` 按旧语义）；`result='SUCCESS' DEFAULT`、`trace_id=NULL` | 新表无 `updated_at`；迁移后回填 `action` 保留可搜索；应用账号对 `audit_logs` 仅 `SELECT/INSERT` |

**旧 `utils/finalVersion.js` 废弃与历史裁定数据去向**：`finalVersion.js`（`finalVersion.js:44-66,122-399`）在 P2 起不再被任何路由/服务调用，P3 删除文件与 `tests` 旧引用；其“按 decisions 重建最终版本并写入 `annotation_versions(status='final')`、裁定人充当 `annotator_id`”语义由 `FinalSetBuilder.buildUniquePropositionSet/buildUniqueRelationSet`（`annotation` 内部，经 `AnnotationResultPort`）+ `unique_proposition_sets/unique_relation_sets` + `export_snapshots` 替代（A-02/A-03/A-07）。旧 `status='final'` 的历史版本不删除：① 内容迁入迁移生成的 `unique_*` FORMED 集与 `export_snapshots`（快照 `snapshot_json` 含 `legacy:true, legacyFinalVersionId`）；② 旧行保留在 `annotation_versions_legacy` 只读一阶段供对账，之后归档；③ 旧任务在新流程中的 `task_documents.doc_state` 置 `ADJUDICATED`（有导出则 `EXPORTED`），不允许续裁或重开，若需修改只能新建任务（Q-04/BR-68）。

---

## 5. 10% 颗粒度差异度算法定稿（A-15；参数 TBD-02）

**定位**：只衡量版本间“切分/连接颗粒度”的统计差异，供**裁定人员**参考；**不判定对错、不计分、不预选版本、不改变并排列顺序、不进 `RelationValidator`/`DiagramConsistencyChecker`、不阻断任何操作**；界面标注“参考指标，不代表任何版本正确”（与 BR-44/77 不冲突，D-10 只提示不阻断）。算法放共享 `server/domain/granularity`（纯函数，无 I/O），消费方：F4 **命题裁定工作台（UC-11）** 主输入；F4 **关系裁定工作台（UC-12）** 仅可选关系结构子指标；F6 教学比对复用（仅反馈提示）。

```ts
// server/domain/granularity（纯函数；不依赖 DB/HTTP）
interface GranularityWeights { boundary: number; label: number; relationStructure: number }   // 默认 {0.4, 0.3, 0.3}，TBD-02
interface GranularityConfig { weights: GranularityWeights; thresholdPercent: number; thetaMatch: number; algorithmVersion: string } // 默认 threshold=10, thetaMatch=0.5, version='g1'
interface PropositionVersionInput { versionId: number; annotations: { start: number; end: number; primaryTypeId: number | null; secondaryTypeId: number | null }[] }
interface RelationVersionInput { versionId: number; relations: { typeCode: 'S'|'A'|'M'|'J'|'I'; endpoints: { kind: 'PROPOSITION'|'RELATION'; propositionKey: string }[] }[] }
interface GranularityPair { baseVersionId: number; otherVersionId: number; diffPercent: number; exceeded: boolean;
  components: { boundary: number; label: number; relationStructure: number | null } }
interface GranularityReport { algorithmVersion: string; stage: 'PROPOSITION' | 'RELATION_STRUCTURE'; diffPercent: number; thresholdPercent: number;
  exceeded: boolean; blocking: false; hintCode: 'HINT_GRANULARITY_DIVERGENCE' | null; weights: GranularityWeights;
  pairs: GranularityPair[]; weightsSource: 'default' | 'config'; detail?: { matchedCount: number; unmatchedBase: number; unmatchedOther: number } }

// 1) 主入口：UC-11 命题裁定工作台；输入=同文书各个人命题版（status='FROZEN' 的 annotation_versions(stage='PROPOSITION') 的 propositions）
function computePropositionGranularity(input: { versions: PropositionVersionInput[]; config?: Partial<GranularityConfig> }): GranularityReport;
// 2) 可选子入口：UC-12 关系裁定工作台；输入=各个人关系版（stage='RELATION' status='SUBMITTED'）的 relations+relation_endpoints，按同一基线 unique_prop 映射到共同命题键
function computeRelationStructureGranularity(input: { versions: RelationVersionInput[]; baselinePropSetId: number; config?: Partial<GranularityConfig> }): GranularityReport;
```

| 项 | 定稿规则 |
|---|---|
| 输入数据（齐全性） | **UC-11 主输入齐全**：`annotation_versions(stage='PROPOSITION', status='FROZEN')` 的 `propositions`（`start_index/end_index`、`primary_type_id/secondary_type_id`）覆盖边界+标签；**UC-12 只算关系结构**：`annotation_versions(stage='RELATION', status='SUBMITTED')`+`relations`+`relation_endpoints` 按 `based_on_set_id`（`unique_proposition_set_id`）共同基线比较类型/方向（S/A 的 SOURCE/TARGET）/元数/嵌套；若 `getRelationWorkspace` 请求 `includeGranularityHint` 且要展示边界+标签，则只能额外加载 `FROZEN` 个人命题版（此时并排阶段已允许，BR-27 仅限标注期互不可见），否则 `granularityHint.stage='RELATION_STRUCTURE'` 仅含关系子指标 |
| 公式 | 命题：① 边界：两版按 `start_index` 排序做保序序列对齐 DP（命题互不重叠，可最优对齐），匹配条件 `IoU = overlap/union ≥ θ_match`；未匹配/匹配项边界成本 `b = 1 − IoU`（未匹配记 1）；`B = Σb / max(n_A, n_B)`。② 标签：匹配命题 `l=0`（主/次类型 id 全同）、`0.5`（仅主类型 id 同）、`1`（主类型异或缺失）；`L = Σl / max(1, 匹配数)`。③ 关系（UC-12）：缺失/多余=1、类型或方向不一致=0.5、元数/嵌套不一致=0.5（子权重 TBD）；`R = Σr / max(关系数_A, 关系数_B)`。总 `D% = 100 × (w_b·B + w_l·L + w_r·R)`；`exceeded = D% > thresholdPercent`；`hintCode = exceeded ? 'HINT_GRANULARITY_DIVERGENCE' : null`；`blocking` 恒 `false` |
| 默认参数 | `w_b=0.4, w_l=0.3, w_r=0.3`（TBD-02）；`thresholdPercent=10`；`thetaMatch=0.5`；`maxDepth` 不计入；>2 个版本按成对矩阵输出 `pairs[]`，`diffPercent` 取各对最大值（聚合口径 TBD-02）；全部可配置且写入 `weights_json` 可复现 |
| 返回与接口 | `getRelationWorkspace(..., {includeGranularityHint:true})` 的 `data.granularityHint: GranularityReport`（可为 `undefined`）；UC-11 `getPropositionWorkspace` 同名可选字段；不放进 `ValidationReport`/`DiagramCheckReport`；不写快照、不进 `audit_logs.after` 的判定字段（仅可写参考） |
| 判定主体与性能 | 机器只算；是否采纳/如何裁定由裁定人决定并填理由（BR-51/52）；DP ≤200×200/对，4 版 6 对 <10ms（Node 内），按需计算不阻塞首屏；误差来源：整段改写/重复句使 IoU 偏低、权重主观（TBD-02）、>2 版聚合口径；缓存可选（附录 A） |

**附录 A（可选缓存表，不列入 22 张核心表，A-15）**：

```sql
CREATE TABLE granularity_comparisons (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, stage ENUM('PROPOSITION','RELATION_STRUCTURE') NOT NULL,
  base_version_id BIGINT UNSIGNED NOT NULL, other_version_id BIGINT UNSIGNED NOT NULL, algorithm_version VARCHAR(16) NOT NULL,
  weights_json JSON NOT NULL, diff_percent DECIMAL(5,2) NOT NULL, exceeded TINYINT(1) NOT NULL DEFAULT 0, detail_json JSON NULL, computed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_gc_pair (task_document_id, stage, base_version_id, other_version_id, algorithm_version), KEY idx_gc_td (task_document_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='颗粒度差异度可选缓存（仅参考，不参与校验；TBD-02 参数入库 weights_json）';
```

---

## 6. 遗留风险/假设（≤3 条）与需用户/甲方拍板（≤3 条）

### 6.1 遗留风险/假设（3 条）

| 编号 | 风险/假设 | 证据 | 影响与缓解 |
|---|---|---|---|
| R-1 | **假设部署为 MySQL 8.0.16+**：本 DDL 依赖强制 CHECK、STORED 生成列、复合外键引用 `UNIQUE` 多列索引；现状 `schema.sql:4` 标“MySQL 8.0+ / 5.7+”，5.7 忽略 CHECK（`schema.sql:182`） | `database/schema.sql:4,182`；A-04/A-06/A-13 | 若为 5.7：`chk_item_reason`/`active_dedup_key`/`formed_flag`/复合 FK 全部失效或报错，必须升级到 8.0.16+；部署清单把版本写成硬前置（RID-G-08） |
| R-2 | 复合外键链较密（`guideline_version_id` 冗余在 `task_documents/annotation_versions/propositions/unique_* /relations`），写入与迁移复杂度上升；若最终团队评审认为过重，最小降级是去掉类型复合 FK 仅保留 `type_id` 单列外键 + 服务层校验版本一致 | §3.2；BR-24/BR-83；R2-1 L268 | 当前按 A-04/A-09 取“DB+服务双保险”；迁移脚本必须先回填 `guideline_version_id` 再建外键；DDL 实跑需用 MySQL 8.0.16+ 验证（CI 建库测试） |
| R-3 | 四个角色文本中旧名残留（`annotation_sets`、`pending_flags`、`relation_versions`、`openRelationWorkbench`、旧表 `unique_relation_sets` 等）会导致合并稿与 DDL/顺序图不一致；R4 15 场景的 DB 断言仍写旧表名（R4-1 L58/L294） | A-03/A-17/A-18；R4-1 L410/L416 | 主控在合并稿前做一次全文替换扫描（旧名→§3.1/§4.3 名称）；R4 Round 3 场景表按本定稿表名重写；否则评分项 4/5 一致性扣分 |

### 6.2 需用户/甲方拍板（3 条，附推荐）

| 编号 | 待拍板事项 | 选项 | 推荐 | 影响（若另定） |
|---|---|---|---|---|
| D-01 | 每份文书是否允许多名裁定人（A-08 默认恰 1 名；RID-F2-07 只写“至少 1 名”`02:129`；现状每任务 1 名 `schema.sql:101`、`tasks.js:303-306,567`） | A. 仍按每文书恰 1 名；B. 允许多名并新增会签/终裁规则 | **A** | 选 B 需去 `adjudicator_slot` 唯一键、改 `adjudications UNIQUE(task_document_id,stage,round_no)` 加 `adjudicator_id`，并补会签合并规则（工期与需求增量未评估，列为变更请求） |
| D-02 | 改写需求基线：① `PENDING_REMAP` 不再阻断 UC-12（改 RID-F4-12/BR-84 文本，`03_F4-F6:37`、`:20`）；② 允许 UC-12 关系裁定中修订唯一命题集 D11 作为 `PENDING_RELABEL` 唯一正常触发（R2-1 L96；BR-82 `03_F4-F6:42`）；③ 空关系声明豁免 BR-56/87 的孤立与角色检查（BR-56 `03_F4-F6:42`、UC-12 6b `:41`） | A. 三条一并改写并登记 D2 联动清单；B. 维持字面，待重标/待重映射作为死代码或靠历史迁移触发 | **A** | 选 B 则 `PendingBlockChecker` 待重标/待重映射在主流程无产生源，R4 的待清零阻断场景只能依赖迁移数据；且正常单版本流程可能被映射失败永久卡住（R4-1 L368、R2-1 L164） |
| D-03 | 10% 差异度参数与显示范围（TBD-02）：默认权重 `(0.4,0.3,0.3)`、阈值 `10`、`θ_match=0.5`；UC-12 只显示关系结构子指标还是额外加载个人命题版显示边界+标签 | A. 采用默认参数，UC-11 显示边界+标签、UC-12 默认只显示关系结构子指标（按需可加载）；B. 自定义参数/只在教学显示 | **A** | 参数改动只影响 `weights_json`/`threshold` 与提示；若选 B 需去掉 F4 两个工作台的 `granularityHint` 字段与 A-15 主输入声明（R1-1 L198 原只放 teaching） |

---

## 7. 对合并稿的一句话结论

**评分项 4 可以稳拿 20 分档**：本文已按 A-01～A-18 给出完整可执行的 22+3 张核心表 DDL、10 个服务接口 + 4 个端口接口的统一注册表（含参数类型/返回类型/调用示例/成功与失败响应/读写表/事务与幂等语义）、路由迁移与旧数据迁移表、10% 算法接口与风险清单；**只差两项收尾**——(1) R4 把 15 个场景的 DB 断言/方法名替换为本定稿表名与 A-17 命名并在 MySQL 8.0.16+ 实跑通过 DDL；(2) 主控做一次全文旧名残留扫描并把 §6.2 的 D-02 需求文本改写登记进 D2 联动清单。两项未完成时，评分项 4 内容虽全但会因“表名/方法名/TC 号前后不一致”落到 16–18 分档。
