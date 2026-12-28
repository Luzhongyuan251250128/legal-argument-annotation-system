# Round 1 · R3 接口与数据设计者（独立草案）

> 职责：评分项 4「接口与数据设计」。本轮唯一核心流程：**UC-12 裁定关系标注**（前置：唯一命题集已形成；并排展示各关系版本/图示 → 逐条裁定 → 图示与关系一致性硬校验 → 形成唯一关系集 → 任务转已裁定、数据只读）。
> 口径：D1（Node/Express + MySQL + Vue3）、D2（四阶段：标注命题→裁定命题→标注关系→裁定关系）、D3（独立数据池，任务含多文书、每文书独立分配与状态）、D4（现状基线→目标架构+分期改造）；指南默认 v1.2。
> 证据约定：`server/…`、`database/…` 相对仓库 `legal-argument-annotation-system/`；UC/BR 为用例文档 v1.0 编号；RID 为 SRS v1.1 编号；评分写法参照评分要求 HTML 第 4 节（供接口/需接口、入口调用、业务码→HTTP 响应表，行 200-274）。
> 与 D2 的关键对齐：关系版本（`annotation_versions.stage='RELATION'`）的端点直接指向**唯一命题集**中的命题，而非个人定版命题；因此 BR-84/BR-39⑥ 的「待重映射/待重标」在主线流程中恒应为零，仅在旧流程迁移、重开轮次、教学副本中出现，但储存结构与校验保留并强制清零（见 §5.2、§8.1）。
---
## 1. 接口设计总原则

### 1.1 三层关系：HTTP 路由 → 业务层（供接口）→ 数据访问层（需接口）

| 层 | 目标位置 | 只做什么 | 绝不做什么 | 现状证据 |
|---|---|---|---|---|
| HTTP 路由/Controller | `server/routes/*.js` | 取 `req.user.id`、路径参数、`Idempotency-Key`、`traceId`；调一个业务方法；把 `ServiceResult` 按 `bizCode` 映射为 HTTP 状态与 `{code,message,data,traceId}` | 不写 SQL、不开事务、不做业务判断 | `adjudications.js:10-141` 路由内直接 `pool.getConnection`+事务+SQL+`buildFinalVersion`；`tasks.js` 848 行单文件混写权限、SQL、状态计算 |
| 业务层（供接口） | `server/services/<module>/*Service.js`、纯规则对象 `RelationValidator` 等 | 编排用例、判权限、开/提交事务、产出业务码与 DTO | 不接触 `req/res`；不拼 SQL | `utils/finalVersion.js:122-399` 已有领域重建雏形，但由路由直接调用且错误为 HTTP 字符串 |
| 数据访问层（需接口） | `server/dao/*Dao.js` | 单表/少表 CRUD，接收 `conn/tx`，返回实体/PO/DTO | 不 `begin/commit/rollback`；不产出业务码 | SQL 散落 10 个路由文件（约 2900 行） |

依赖方向：`routes → services → dao → MySQL`；纯规则对象不依赖 DAO，由业务层注入数据。`utils/response.js`（现状仅 `ok/fail/unauthorized`，行 1-13）保留为唯一出口并扩展 `send(res, r)`。**路由不再直接写 SQL 的理由**：(1) 一次提交跨 `task_documents`、`unique_relation_sets`、`export_snapshots`、`adjudications`、`audit_logs`，事务边界只能在业务层；(2) 现状权限逻辑在 `tasks.js/annotations.js/adjudications.js` 重复且缺失（§5.2、§7），集中到 `PermissionService` 才能服务端强制；(3) 教学、AI 辅助标注复用校验与写入，不能复用路由；(4) 纯规则可脱离 HTTP 单测，支撑 RID-G-04 与 TC-UC12-xx。

### 1.2 统一响应与错误码（`utils/response.js` 向后兼容扩展）

```js
// { code: 0|401|403|404|409|422|500, bizCode: string, message: string, data: object|null, traceId: string }
function ok(res, data, message='ok', traceId)                 // { code:0, bizCode:'OK', message, data, traceId }；旧前端 code===0 不破坏
function failBiz(res, { httpStatus, bizCode, message, data=null, traceId }) // HTTP 状态 = code = httpStatus
function send(res, r, traceId) { return r.ok ? ok(res, r.data, r.message, traceId) : failBiz(res, { ...r, traceId }); }
```

| HTTP | 含义（SRS 3.1.4，`_src/02_功能需求_F1-F3.md:55`） | bizCode 示例 | 触发 |
|---|---|---|---|
| 401 | 未认证/过期/禁用 | `AUTH_REQUIRED`、`AUTH_EXPIRED`、`ACCOUNT_DISABLED` | `middleware/auth.js:13-31` 保留 |
| 403 | 无权限 | `FORBIDDEN_NOT_ADJUDICATOR`、`FORBIDDEN_INDEPENDENCE`、`FORBIDDEN_NOT_MEMBER`、`FORBIDDEN_CANNOT_EXPORT`、`FORBIDDEN_CROSS_CLASS` | `PermissionService` |
| 404 | 资源不存在 | `NOT_FOUND_TASK_DOCUMENT`、`NOT_FOUND_SNAPSHOT` | 业务层 |
| 409 | 状态/并发/幂等冲突 | `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`、`CONFLICT_VERSION_STALE`、`CONFLICT_NEW_VERSION_ARRIVED`、`CONFLICT_PENDING_ITEMS`、`CONFLICT_IDEMPOTENCY_KEY_REUSED` | 业务层 |
| 422 | 业务校验失败 | `VALIDATION_REASON_TOO_SHORT`、`VALIDATION_RELATION_TYPE_NOT_ALLOWED`、`VALIDATION_NESTING_INCONSISTENT`、`VALIDATION_DUPLICATE_RELATION_KEY`、`VALIDATION_DIAGRAM_INCONSISTENT`、`VALIDATION_ROLE_GRAPH_INVALID`、`VALIDATION_EMPTY_RELATION_NOT_DECLARED` | `RelationValidator`/`DiagramConsistencyChecker`/裁定项校验 |
| 200/201 | 成功（写首次 201；幂等重放 200 且 `data.replayed=true`） | `OK` | 业务层 |

错误体 `data` 携带 `{details:[…], blockingItems?:[…], itemKeys?:[…]}` 供前端定位（UC-12 5a「定位节点」）；`traceId` 进 `audit_logs.trace_id` 与运行日志（RID-G-07）。现状 `fail()` 默认 HTTP 200 + `code:1`（`utils/response.js:5-7`），仅允许历史路由兼容期使用。

### 1.3 横切约定（幂等键、事务边界、乐观锁放哪层）

| 关注点 | 放置层 | 规则 | 证据 |
|---|---|---|---|
| JWT、账号启用 | 中间件 `authRequired`（只判 401） | 只验签+`users.status`，不查角色/成员 | `middleware/auth.js:13-31` |
| 权限/角色/成员/独立性/教学 `class_id` | 业务层 `PermissionService`（方法入口调用；写事务加锁后复检） | 路由中间件不替代服务端强制 | RID-F4-01、RID-G-01、D-12 |
| 事务边界 | 业务层 `withTransaction(pool, fn)`（基于 `server/db.js` 连接池） | 一个用例一个事务；DAO 只收 `tx`；审计/快照/状态回写同事务；拒绝/失败审计回滚后独立连接追加 | `adjudications.js:97-140`、`tasks.js:390-470` |
| 幂等键 | 路由读 `Idempotency-Key` → 业务层写 `adjudications.idempotency_key`/`exports.idempotency_key`（UNIQUE） | 同 key 同哈希返回首次结果（200，`replayed:true`）；同 key 异哈希 409；必用于提交关系裁定、导出、发布指南/练习、提交任务 | SRS 3.1.4 行 54、RID-G-04 |
| 乐观锁 | DAO `UPDATE … SET version=version+1 WHERE id=? AND version=?`，0 行→409 `CONFLICT_VERSION_STALE` | 用于 `saveRelationDecisions`（`baseVersion`↔`adjudications.version`）、`submitRelationAdjudication`（`task_documents.version`+`adjudications.version`）、导出状态回写 | RID-G-04；现状无乐观锁 |
| 追踪/审计 | 中间件生成 `traceId`；业务层同事务写 `audit_logs`（只追加） | 9 类事件见 §5.3 | RID-G-02、I-LOG-01 |
---
## 2. 核心流程的业务层接口签名（10 个）

```js
// ServiceResult<T> = { ok:true, code:0, data:T, message } | { ok:false, httpStatus, bizCode, message, data }
// Service 不向路由抛业务错误；纯规则对象返回 report；DAO 异常由 withTransaction 回滚后转 500
```

### 2.1 接口总览与规则归属（哪条 F3 提示、哪条 F4 硬阻断）

| # | 接口（供/需） | 职责 | 调用者 | 读写表 |
|---|---|---|---|---|
| I-1 | `PermissionService.assertCanAdjudicate(input)` | 裁定权限+独立性+状态门（BR-50） | 路由守卫、I-2/I-3/I-4/I-10 | 读 `users`,`tasks`,`task_documents`,`task_document_members` |
| I-2 | `AdjudicationService.getRelationWorkspace(taskId, documentId, userId, opts?)` | 并排工作台读取（UC-10/UC-12 步骤 1-2） | `GET …/relation-adjudication/workspace` | 读多表，见 §2.3 |
| I-3 | `AdjudicationService.saveRelationDecisions(taskId, documentId, userId, cmd)` | 逐条裁定草稿（乐观锁） | `PUT …/relation-adjudication/draft` | 写 `adjudications`,`adjudication_items` |
| I-4 | `AdjudicationService.submitRelationAdjudication(taskId, documentId, userId, cmd)` | 提交形成唯一关系集、冻结快照、转已裁定（单事务） | `POST …/relation-adjudication/submit` | 多表同事务（§2.5） |
| I-5 | `RelationValidator.validate(input)` | 纯规则：类型/嵌套/判重键/J-M/角色图（BR-39/55/87） | I-3、I-4、F3 标注服务、教学比对 | 不读写 |
| I-6 | `DiagramConsistencyChecker.check(input)` | 纯规则：图元数、孤立节点、边一致（BR-56） | I-4、F3 图示保存、快照 | 不读写 |
| I-7 | `FinalSetBuilder.buildUniqueRelationSet(tx, cmd)` | 构建唯一关系集、端点、判重键（BR-39①⑥） | I-4（事务内） | 写 `unique_relation_sets`,`unique_relations`,`unique_relation_endpoints` |
| I-8 | `SnapshotService.freeze(tx, cmd)` / `loadByUniqueRelationSet(conn, id)` | 生成/复用只读快照（BR-62/65） | I-4、`ExportService.export` | 写/读 `export_snapshots`（+读唯一集、布局、指南） |
| I-9 | `AuditService.record(tx, event)` / `recordDeniedOutsideTx(pool, event)` | 只追加审计（9 类事件） | 全部业务服务 | 写 `audit_logs` |
| I-10 | `ExpertReferralService.createOrBackfill(taskId, documentId, userId, cmd)` | UC-13 边界：登记/回填/撤回；提交时只查待回填状态（BR-58/59/60） | `POST …/expert-referrals` | 写 `expert_referrals`,`adjudication_items`,`audit_logs` |

| 规则 | 校验内容 | 归属接口 | F3 标注阶段（`stage:'F3'`） | F4 裁定阶段（`stage:'F4'`，本案） | 返回（bizCode / HTTP） |
|---|---|---|---|---|---|
| BR-39 | S/A 键=有序源+目标+类型；J/M/I 键=元数+无序端点集+类型；J/M 并存人工二选一 | I-5 判重 + I-7 `dedup_key` + DB `UNIQUE` | 同键重复拒绝保存；J/M 并存提示二选一 | 同键重复 422；J/M 未二选一记「待裁」阻断 | `VALIDATION_DUPLICATE_RELATION_KEY`/`VALIDATION_JM_AMBIGUOUS` 422；`CONFLICT_PENDING_ITEMS` 409 |
| BR-50 | 同一任务同一文书不得既标注又裁定 | I-1 + `task_document_members` 唯一约束（§4.2） | — | 进入、保存、提交三处校验 | `FORBIDDEN_INDEPENDENCE` 403 |
| BR-52 | 动作驱动理由：采纳/重写/合并/新建 ≥10 字；未执行动作记「多版本一致，自动通过」 | I-3、I-4 + `adjudication_items` CHECK | — | 保存即校验；`AUTO_PASS` 不得带理由 | `VALIDATION_REASON_TOO_SHORT` 422（含 `itemKeys`） |
| BR-55 | 类型限指南 S/A/J/M/I；括号嵌套与逻辑一致 | I-5 | 非法类型拒绝保存；嵌套不一致提示 | 硬阻断 | `VALIDATION_RELATION_TYPE_NOT_ALLOWED`/`VALIDATION_NESTING_INCONSISTENT` 422 |
| BR-56 | 图示图元数=命题数、无孤立节点、边与关系一一对应 | I-6 | 仅告警允许继续（RID-F3-15） | 硬阻断 | `VALIDATION_DIAGRAM_INCONSISTENT` 422 |
| BR-57 | 唯一命题集未形成不得进入关系裁定 | I-2、I-4（`UniqueSetDao.findFormedPropositionSet`） | — | 入口与提交均拦截 | `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED` 409 |
| BR-82 | 命题变更只重校验涉及关系；端点失效/元数不足→待重标，阻断整单 | I-4 `PendingBlockChecker` + I-5 局部校验 | 受影响关系标待重标并提示 | 有范围内待重标→列清单、阻断 | `CONFLICT_PENDING_ITEMS` 409（`data.blockingItems`） |
| BR-84 | 按字符区间映射个人命题；待重映射/待重标清零才可提交 | I-7 + `PropositionMappingDao` + `PendingBlockChecker` | 映射失败提示 | 未清零→阻断 | 同上 409 |
| BR-87 | 命题角色由关系推导；无根/多根/成环 | I-5 `roleGraph` | 提示并允许继续（RID-F3-14） | 硬阻断 | `VALIDATION_ROLE_GRAPH_INVALID` 422 |
| BR-59 | 未回填确认的关系不得进入「已裁定」 | I-4 查 `expert_referrals` + I-10 | — | 有待回填→阻断 | `CONFLICT_PENDING_ITEMS` 409 |
| UC-12 6b | 关系集为空须显式声明「无关系」+理由 | I-4 | — | 未声明→拦截 | `VALIDATION_EMPTY_RELATION_NOT_DECLARED` 422 |
| BR-44/77 | 系统不自动判对错 | 仅 §6 颗粒度提示（不进 I-5/I-6） | 不计算（防泄露，§6） | 只读参考，不阻断 | 永不返回错误 |

### 2.2 I-1 `PermissionService.assertCanAdjudicate(input)`

- 签名：`assertCanAdjudicate(input:{userId:number, taskId:number, documentId:number, stage:'RELATION'}): Promise<ServiceResult<PermissionGrant>>`；`PermissionGrant={userId,taskId,documentId,taskDocumentId,roundNo,role:'ADJUDICATOR'}`
- 调用：`const grant = await permissionService.assertCanAdjudicate({ userId: req.user.id, taskId, documentId, stage:'RELATION' }); if (!grant.ok) return send(res, grant);`
- 成功：`{ok:true,data:{taskDocumentId:42,roundNo:1,role:'ADJUDICATOR'}}`
- 失败：401 `AUTH_REQUIRED`；403 `FORBIDDEN_NOT_ADJUDICATOR`（`users.roles` 无 `adjudicator` 或非本文书 `ADJUDICATOR` 成员，RID-F4-01）；403 `FORBIDDEN_INDEPENDENCE`（同文书存在其 `ANNOTATOR` 成员，BR-50）；404 `NOT_FOUND_TASK_DOCUMENT`；409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`
- 读写：读 `users`,`tasks`,`task_documents`,`task_document_members`；不写。调用者：路由守卫、I-2/I-3/I-4/I-10；导出改用 `assertCanExport(userId,taskId,documentId)`（创建者默认持有或管理员授予，RID-F5-07）

### 2.3 I-2 `AdjudicationService.getRelationWorkspace(taskId, documentId, userId, opts?)`

- 签名：`getRelationWorkspace(taskId:number, documentId:number, userId:number, opts?:{includeGranularityHint?:boolean}): Promise<ServiceResult<RelationWorkspaceDTO>>`
- `RelationWorkspaceDTO = {taskId, taskDocumentId, documentId, roundNo, status, guideline:{id,versionNo,relationTypes,elementTypes}, uniquePropositionSet:{id,status,propositions}, versions:[{versionId,annotatorId,annotatorName,submittedAt,relations:[{relCode,type,endpoints:[{kind:'PROPOSITION'|'RELATION',refId,refCode}],expression}],diagram:{layout,nodeCount}}], draft:{adjudicationId,version,items}, permissions:{canSubmit,reasons}, blockingItems, granularityHint?}`（`granularityHint` 仅按需返回，不预选、不排序、不标优劣）
- 调用（路由）：`const r = await adjudicationService.getRelationWorkspace(101, 7, req.user.id, { includeGranularityHint: req.query.hints === '1' }); return send(res, r, req.traceId);`
- 成功：`{ok:true,data:{…,versions:[…3 列或 1 列],uniquePropositionSet:{status:'FORMED',propositions:[…]}}}`（单版本照常一列，BR-45；未提交版本列禁用并给原因、不进集合，RID-F4-11）
- 失败：I-1 的 401/403/404；409 `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`（BR-57，UC-12 1a）；409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`（状态/轮次不符）
- 读写：读 `task_documents`,`tasks`,`guideline_versions`,`relation_types`,`element_types`,`unique_proposition_sets`,`unique_propositions`,`annotation_versions(stage='RELATION',status='SUBMITTED')`,`relations`,`relation_endpoints`,`diagram_layouts`,`adjudications`,`adjudication_items`；写：无（UC-10/BR-47 全程只读）

### 2.4 I-3 `AdjudicationService.saveRelationDecisions(taskId, documentId, userId, cmd)`

- 签名：`saveRelationDecisions(taskId:number, documentId:number, userId:number, cmd:{baseVersion:number, items:AdjudicationItemInput[]}): Promise<ServiceResult<DraftSaveVO>>`
- `AdjudicationItemInput = {itemType:'PROPOSITION'|'RELATION', targetKey:string, action:'ADOPT'|'RELABEL'|'MERGE'|'NEW'|'REJECT'|'AUTO_PASS'|'EXPERT_REF'|'EXPERT_RESOLVED', adoptedVersionId?:number, value?:object, reason?:string}`；`value`（NEW/MERGE/RELABEL）为 `{type:'S'|'A'|'M'|'J'|'I', endpoints:[{kind:'PROPOSITION'|'RELATION', refId:number}]}` 或 `{uniquePropositionIds:number[]}`
- 调用：`const r = await adjudicationService.saveRelationDecisions(101, 7, 5, { baseVersion: 3, items: [{ itemType:'RELATION', targetKey:'REL:S:P12>P15', action:'ADOPT', adoptedVersionId: 88, reason:'采纳甲标注的支持关系，原文锚点一致' }] });`
- 成功：`{ok:true,data:{adjudicationId, version: baseVersion+1, itemCount, savedAt}}`
- 失败：401/403/404（同 I-1）；409 `CONFLICT_VERSION_STALE`（`baseVersion` 不符）或 `CONFLICT_NEW_VERSION_ARRIVED`（期间有新关系版本提交；草稿保留，同 UC-11 6a 口径）；409 `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`；422 `VALIDATION_REASON_TOO_SHORT`（BR-52，返回 `{itemKeys}`）、`VALIDATION_ACTION_NOT_ALLOWED`、`VALIDATION_TARGET_UNKNOWN`、`VALIDATION_DUPLICATE_RELATION_KEY`/`VALIDATION_JM_AMBIGUOUS`（新建/合并即验，BR-39）、`VALIDATION_RELATION_TYPE_NOT_ALLOWED`/`VALIDATION_NESTING_INCONSISTENT`（BR-55）。图示一致性不在此拦截（布局可能保存中），留到 I-4
- 读写：读 `task_documents`,`task_document_members`,`adjudications`,`annotation_versions`,`relations`,`relation_endpoints`,`unique_propositions`；写 `adjudications`（UPSERT DRAFT，乐观锁）、`adjudication_items`（草稿整体替换）。调用者：`PUT …/relation-adjudication/draft`；草稿不写审计（非 9 类事件）

### 2.5 I-4 `AdjudicationService.submitRelationAdjudication(taskId, documentId, userId, cmd)`（核心）

- 签名：`submitRelationAdjudication(taskId:number, documentId:number, userId:number, cmd:{baseVersion:number, items:AdjudicationItemInput[], declareNoRelation?:boolean, noRelationReason?:string, idempotencyKey:string}): Promise<ServiceResult<SubmitResultVO>>`
- `SubmitResultVO = {adjudicationId, uniqueRelationSetId, snapshotId, snapshotHash, taskDocumentStatus:'ADJUDICATED', taskStatus, relationCount, replayed:boolean}`
- 调用：`const r = await adjudicationService.submitRelationAdjudication(taskId, docId, req.user.id, { baseVersion:req.body.baseVersion, items:req.body.items, declareNoRelation:!!req.body.declareNoRelation, noRelationReason:req.body.noRelationReason, idempotencyKey:req.get('Idempotency-Key') }); return send(res, r, req.traceId);`
- 成功：首次 201 `{code:0,bizCode:'OK',data:{…,replayed:false}}`；同 key 重放 200 `{…,replayed:true}`（同一 `uniqueRelationSetId`/`snapshotId`，不新增审计/快照）
- 失败：见下表；任何失败整事务回滚，无半成品快照/唯一集/成功审计；403/409/422 另以独立连接写 `audit_logs(result='DENIED'|'FAILED')`
- 读写（同一事务）：写 `adjudications`,`adjudication_items`,`unique_relation_sets`,`unique_relations`,`unique_relation_endpoints`,`diagram_layouts`,`export_snapshots`,`task_documents`,`tasks`,`audit_logs`；读 `unique_proposition_sets`,`unique_propositions`,`annotation_versions`,`relations`,`relation_endpoints`,`expert_referrals`,`guideline_versions`,`relation_types`,`element_types`。调用者：`POST …/relation-adjudication/submit`（`Idempotency-Key` 必填，缺失 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`）

```js
async function submitRelationAdjudication(taskId, documentId, userId, cmd) {
  const pre = await permissionService.assertCanAdjudicate({ userId, taskId, documentId, stage:'RELATION' });
  if (!pre.ok) { await auditService.recordDeniedOutsideTx(pool, toDeniedAudit(pre, { userId, taskId, documentId })); return pre; }
  try {
    return await withTransaction(pool, async (tx) => {
      const td = await documentDao.lockTaskDocument(tx, taskId, documentId);        // SELECT … FOR UPDATE：同文书提交串行化
      if (!td) return err(404, 'NOT_FOUND_TASK_DOCUMENT');
      const recheck = await permissionService.assertCanAdjudicateTx(tx, { userId, taskId, documentId, taskDocumentId: td.id, stage:'RELATION' });
      if (!recheck.ok) return recheck;                                               // 锁成员后复检独立性（防并发改派）
      if (td.status !== 'RELATION_ADJUDICATING') return err(409, 'CONFLICT_STATE_NOT_RELATION_ADJUDICATING');
      const prev = await adjudicationDao.findByIdempotencyKey(tx, cmd.idempotencyKey); // 幂等：先查 key
      if (prev) return sameRequest(prev, cmd) ? ok({ ...prev.resultJson, replayed: true }) : err(409, 'CONFLICT_IDEMPOTENCY_KEY_REUSED');
      const upsSet = await uniqueSetDao.findFormedPropositionSet(tx, td.id, td.current_round);
      if (!upsSet) return err(409, 'CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED');     // BR-57
      const ups = await propositionDao.listByUniqueSet(tx, upsSet.id);
      const guideline = await guidelineDao.findVersionWithTypes(tx, td.guideline_version_id);
      const blocking = await pendingBlockChecker.collect(tx, td.id, td.current_round); // BR-59/82/84 待回填/待重标/待重映射/待裁
      if (blocking.length) return err(409, 'CONFLICT_PENDING_ITEMS', { blockingItems: blocking });
      const versions = await relationDao.listSubmittedVersions(tx, td.id, td.current_round);
      const cur = await adjudicationDao.findDraft(tx, td.id, 'RELATION', td.current_round);
      if ((cur?.version ?? 0) !== cmd.baseVersion || !sameVersionSet(cur?.basedOnVersionIds, versions.map(v => v.id)))
        return err(409, cur ? 'CONFLICT_VERSION_STALE' : 'CONFLICT_NEW_VERSION_ARRIVED');
      const itemCheck = validateItems(cmd, versions, ups);                            // 候选全覆盖/BR-52 理由/空关系声明
      if (!itemCheck.ok) return itemCheck;
      if (!cmd.declareNoRelation && isEmptyRelationDecision(cmd)) return err(422, 'VALIDATION_EMPTY_RELATION_NOT_DECLARED');
      const built = await finalSetBuilder.buildUniqueRelationSet(tx, { td, upsSet, versions, items: cmd.items,
        declareNoRelation: !!cmd.declareNoRelation, noRelationReason: cmd.noRelationReason, formedBy: userId }); // BR-39 键
      const vr = relationValidator.validate({ relations: built.relations, propositions: ups, guideline, stage:'F4' });
      if (!vr.ok) { await finalSetBuilder.discardDraft(tx, built.setId); return err(422, vr.errors[0].code, { details: vr.errors }); }
      const layout = await diagramLayoutDao.findOrCompute(tx, 'UNIQUE_RELATION_SET', built.setId, built.relations, ups);
      const dr = diagramConsistencyChecker.check({ relations: built.relations, propositions: ups, layout, stage:'F4', declareNoRelation: !!cmd.declareNoRelation });
      if (!dr.consistent) { await finalSetBuilder.discardDraft(tx, built.setId); return err(422, 'VALIDATION_DIAGRAM_INCONSISTENT', { details: dr.checks, isolated: dr.isolated }); }
      const adj = await adjudicationDao.markSubmitted(tx, { td, stage:'RELATION', roundNo: td.current_round, adjudicatorId: userId,
        uniquePropositionSetId: upsSet.id, uniqueRelationSetId: built.setId, basedOnVersionIds: versions.map(v => v.id), idempotencyKey: cmd.idempotencyKey });
      await adjudicationItemDao.replaceSubmittedItems(tx, adj.id, cmd.items, userId);
      const snap = await snapshotService.freeze(tx, { taskId, taskDocumentId: td.id, uniquePropositionSetId: upsSet.id,
        uniqueRelationSetId: built.setId, guidelineVersionId: td.guideline_version_id, frozenBy: userId });  // 先冻结快照
      await documentDao.updateStatus(tx, td.id, td.version, 'ADJUDICATED');           // 乐观锁；0 行抛 StaleVersionError→409
      const taskStatus = await taskStateDao.rollupStatus(tx, taskId);
      await auditService.record(tx, { eventType:'RELATION_ADJUDICATION', action:'relation.adjudication.submit', operatorId: userId,
        taskId, documentId, entityType:'unique_relation_set', entityId: built.setId, before:{ status: td.status },
        after:{ status:'ADJUDICATED', uniqueRelationSetId: built.setId, snapshotId: snap.snapshotId, relationCount: built.relations.length, taskStatus },
        result:'SUCCESS', traceId: ctx.traceId });
      return ok({ adjudicationId: adj.id, uniqueRelationSetId: built.setId, snapshotId: snap.snapshotId, snapshotHash: snap.contentHash,
        taskDocumentStatus:'ADJUDICATED', taskStatus, relationCount: built.relations.length, replayed: false });
    });
  } catch (e) { /* 已回滚；FAILED 审计走独立连接；返回 500 INTERNAL_ERROR */ }
}
```

| 顺序 | bizCode | HTTP | JSON 响应体（节选） | 规则/场景 |
|---|---|---|---|---|
| 1 | `OK`（首次） | 201 | `{"code":0,"bizCode":"OK","data":{"uniqueRelationSetId":12,"snapshotId":9,"replayed":false}}` | 唯一关系集形成、快照冻结、任务已裁定 |
| 2 | `OK`（同 key 重放） | 200 | `{"code":0,"bizCode":"OK","data":{"uniqueRelationSetId":12,"snapshotId":9,"replayed":true}}` | 幂等（RID-G-04） |
| 3 | `VALIDATION_IDEMPOTENCY_KEY_REQUIRED` | 422 | `{"code":422,"bizCode":"VALIDATION_IDEMPOTENCY_KEY_REQUIRED","data":null}` | 缺 `Idempotency-Key` |
| 4 | `AUTH_REQUIRED`/`AUTH_EXPIRED` | 401 | `{"code":401,"bizCode":"AUTH_REQUIRED"}` | 未登录 |
| 5 | `FORBIDDEN_NOT_ADJUDICATOR`/`FORBIDDEN_INDEPENDENCE` | 403 | `{"code":403,"bizCode":"FORBIDDEN_INDEPENDENCE","message":"不得同时标注与裁定本文书"}` | BR-50、RID-F4-01 |
| 6 | `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED` | 409 | `{"code":409,"bizCode":"CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED"}` | BR-57、UC-12 1a |
| 7 | `CONFLICT_PENDING_ITEMS` | 409 | `{"code":409,"bizCode":"CONFLICT_PENDING_ITEMS","data":{"blockingItems":[{"kind":"PENDING_RELABEL","ref":"R4"}]}}` | BR-59/82/84、RID-F4-12 |
| 8 | `CONFLICT_VERSION_STALE`/`CONFLICT_NEW_VERSION_ARRIVED` | 409 | `{"code":409,"bizCode":"CONFLICT_VERSION_STALE"}` | 乐观锁/并发新版本（保留草稿） |
| 9 | `CONFLICT_IDEMPOTENCY_KEY_REUSED` | 409 | `{"code":409,"bizCode":"CONFLICT_IDEMPOTENCY_KEY_REUSED"}` | 同 key 异内容 |
| 10 | `VALIDATION_REASON_TOO_SHORT` | 422 | `{"code":422,"bizCode":"VALIDATION_REASON_TOO_SHORT","data":{"details":[{"itemKey":"REL:S:P12>P15"}]}}` | BR-52 |
| 11 | `VALIDATION_RELATION_TYPE_NOT_ALLOWED`/`VALIDATION_NESTING_INCONSISTENT` | 422 | `{"code":422,"bizCode":"VALIDATION_NESTING_INCONSISTENT","data":{"details":[{"relCode":"R3"}]}}` | BR-55（类型来自所绑指南版本） |
| 12 | `VALIDATION_DUPLICATE_RELATION_KEY`/`VALIDATION_JM_AMBIGUOUS` | 422 | `{"code":422,"bizCode":"VALIDATION_JM_AMBIGUOUS","data":{"details":[{"endpointSet":"P3,P5"}]}}` | BR-39⑥、RID-F4-13 |
| 13 | `VALIDATION_ROLE_GRAPH_INVALID` | 422 | `{"code":422,"bizCode":"VALIDATION_ROLE_GRAPH_INVALID","data":{"details":[{"kind":"CYCLE","nodes":["R1","R2"]}]}}` | BR-87（F4 硬阻断） |
| 14 | `VALIDATION_DIAGRAM_INCONSISTENT` | 422 | `{"code":422,"bizCode":"VALIDATION_DIAGRAM_INCONSISTENT","data":{"isolated":["p4"],"details":[…]}}` | BR-56（无孤立节点/图元数一致） |
| 15 | `VALIDATION_EMPTY_RELATION_NOT_DECLARED` | 422 | `{"code":422,"bizCode":"VALIDATION_EMPTY_RELATION_NOT_DECLARED"}` | UC-12 6b |
| 16 | `INTERNAL_ERROR` | 500 | `{"code":500,"bizCode":"INTERNAL_ERROR","traceId":"…"}` | 事务已回滚，无导出记录/无快照 |

### 2.6 I-5 `RelationValidator.validate(input)`（纯规则对象，F3/F4 共用）

- 签名：`validate(input:{relations:RelationGraph[], propositions:PropositionRef[], guideline:{relationTypes:{code:string}[], elementTypes:{code:string}[]}, stage:'F3'|'F4', mode:'SAVE'|'SUBMIT', options?:{maxDepth?:number}}): ValidationReport`；`RelationGraph={tempId, type:'S'|'A'|'M'|'J'|'I', expression, dedupKey, endpoints:{kind:'PROPOSITION'|'RELATION', ref:string}[]}`；`ValidationReport={ok:boolean, errors:ValidationIssue[], warnings:ValidationIssue[]}`，`ValidationIssue={code, relationKey?, relCode?, kind?, nodes?, message}`
- 调用：`const report = relationValidator.validate({ relations: built.relations, propositions: ups, guideline, stage:'F4', mode:'SUBMIT' });`
- 成功：`{ok:true, errors:[], warnings:[{code:'WARN_SOFT_DEPTH_LIMIT', relCode:'R5'}]}`（F3：所有问题降级为 `warnings`、`ok` 恒真，仅空端点等结构异常拒绝；F4：错误进 `errors`、`ok=false`）
- 失败（报告内返回，不抛异常）：`VALIDATION_RELATION_TYPE_NOT_ALLOWED`、`VALIDATION_ARITY_INVALID`（S/A 恰 2 个有序端点；J/M/I ≥2 无序）、`VALIDATION_NESTING_INCONSISTENT`（环、悬空引用、表达式与结构不一致、深度>`maxDepth`(默认 5，TBD)）、`VALIDATION_DUPLICATE_RELATION_KEY`、`VALIDATION_JM_AMBIGUOUS`、`VALIDATION_ROLE_GRAPH_INVALID`（BR-87，`kind:'NO_ROOT'|'MULTI_ROOT'|'CYCLE'`）
- 读写：无。调用者：I-3、I-4、F3 `RelationAnnotationService`（边界，不展开）、教学比对。判重键生成集中在 `RelationKeyPolicy`（S/A：`type:P{srcId}>P{dstId}` 有序；J/M/I：`type:{arity}:[{sorted refs}]`），F3/F4 共用，杜绝口径漂移

### 2.7 I-6 `DiagramConsistencyChecker.check(input)`

- 签名：`check(input:{relations:RelationGraph[], propositions:{id:number,code:string}[], layout:DiagramLayout|null, stage:'F3'|'F4', declareNoRelation?:boolean}): DiagramCheckReport`；`DiagramCheckReport={consistent:boolean, propositionNodeCount:number, relationNodeCount:number, edgeCount:number, isolated:string[], missingEdges:string[], dangling:string[], checks:{id:string, passed:boolean, detail?:string}[], diagramHash:string}`
- 调用：`const dr = diagramConsistencyChecker.check({ relations: built.relations, propositions: ups, layout, stage:'F4' });`
- 成功：`{consistent:true, propositionNodeCount:18, relationNodeCount:11, edgeCount:27, isolated:[], checks:[{id:'BR-56.NODE_COUNT',passed:true},{id:'BR-56.NO_ISOLATED',passed:true},{id:'BR-56.EDGE_MATCH',passed:true},{id:'BR-56.LAYOUT_PRESENT',passed:true}], diagramHash:'sha256:…'}`
- 失败：`consistent:false`，`isolated`/`missingEdges`/`dangling` 定位到节点或关系编码（UC-12 5a）。空关系且 `declareNoRelation=true` 时跳过 `NO_ISOLATED`/`EDGE_MATCH`，仅校验 `propositionNodeCount===命题数`（**口径假设，见 §8.2 Q-R1-2/Q-R4-4**）
- 读写：无。`diagramHash = sha256(canonical({propositionNodeCount, relationNodeCount, edges:[{type,from,to}], layoutNodeCoords}))`，供快照 `content_hash` 与验证断言。调用者：I-4、F3 图示保存（只取告警，RID-F3-15）、教学比对

### 2.8 I-7 `FinalSetBuilder.buildUniqueRelationSet(tx, cmd)`

- 签名：`buildUniqueRelationSet(tx:Tx, cmd:{td:TaskDocumentRow, upsSet:UniquePropositionSetRow, versions:RelationVersionDTO[], items:AdjudicationItemInput[], declareNoRelation:boolean, noRelationReason?:string, formedBy:number}): Promise<{setId:number, relations:RelationGraph[]}>`；失败抛错由事务回滚
- 调用：`const built = await finalSetBuilder.buildUniqueRelationSet(tx, { td, upsSet, versions, items: cmd.items, declareNoRelation: !!cmd.declareNoRelation, noRelationReason: cmd.noRelationReason, formedBy: userId });`
- 成功：返回 `setId` 与临时 `tempId` 的 `RelationGraph[]`（落库后把 `tempId→id` 写回 `dedup_key` 与端点）；`unique_relation_sets.status='FORMED'`、`formed_flag=1` 唯一索引保证每文书仅一个生效集（旧集先置 `SUPERSEDED`）
- 失败：`CONFLICT_PENDING_ITEMS`（存在 J/M 未二选一候选，RID-F4-13）；`VALIDATION_UNRESOLVED_RELATION_ITEM`（候选未全部裁定，BR-52）；`VALIDATION_DUPLICATE_RELATION_KEY`（最终键冲突；并发由 `UNIQUE(unique_relation_set_id,dedup_key)` 兜底转 422）
- 读写：写 `unique_relation_sets`,`unique_relations`,`unique_relation_endpoints`（失败用 `discardDraft` 清理本事务 DRAFT；`SUPERSEDED` 旧集保留只读）；读 `unique_propositions`,`relations`,`relation_endpoints`,`adjudication_items`。调用者：仅 I-4；命题侧对称接口 `buildUniquePropositionSet(...)` 供 UC-11，本轮只点边界（形成 `unique_proposition_sets`+`unique_propositions`+`proposition_mappings`，并置 `task_documents.status='RELATION_ANNOTATING'`）

### 2.9 I-8 `SnapshotService.freeze(tx, cmd)` / `loadByUniqueRelationSet(conn, uniqueRelationSetId)`

- 签名：`freeze(tx:Tx, cmd:{taskId:number, taskDocumentId:number, uniquePropositionSetId:number, uniqueRelationSetId:number, guidelineVersionId:number, frozenBy:number}): Promise<SnapshotVO>`；`SnapshotVO={snapshotId, contentHash, frozenAt, reused:boolean, snapshotJson}`
- 调用：`const snap = await snapshotService.freeze(tx, {...});`；导出复用 `const snap = await snapshotService.loadByUniqueRelationSet(pool, td.uniqueRelationSetId)`（无快照→409 `NOT_FOUND_SNAPSHOT`，不回退读活表）
- 成功：新建 `{snapshotId, contentHash, reused:false}`；若 `export_snapshots.unique_relation_set_id` 已存在（并发重放/迁移），返回原快照 `reused:true`，不新建版本（BR-65）
- 失败：`NOT_FOUND_UNIQUE_SET`（409，提交事务回滚）；权限不在此层（I-1/`assertCanExport` 负责）
- 读写：读 `unique_proposition_sets`,`unique_propositions`,`unique_relation_sets`,`unique_relations`,`unique_relation_endpoints`,`diagram_layouts`,`guideline_versions`,`relation_types`,`element_types`；写 `export_snapshots`。调用者：I-4（先冻结再转状态，保证「ADJUDICATED 必有快照」）、`ExportService.export`

### 2.10 I-9 `AuditService.record(tx, event)` / I-10 `ExpertReferralService.createOrBackfill(...)`

- I-9 签名：`record(tx:Tx, event:AuditEvent): Promise<{auditId:number}>`；`AuditEvent={eventType(9 类见 §5.3), action:string, operatorId:number|null, taskId?, documentId?, entityType:string, entityId?, before?:object|null, after?:object|null, result:'SUCCESS'|'FAILED'|'DENIED', traceId:string, ip?:string}`。调用：`await auditService.record(tx, { eventType:'RELATION_ADJUDICATION', … });`。成功 `{auditId}`；DB 异常随事务回滚（I-LOG-01「写失败告警；不吞异常」）；`recordDeniedOutsideTx(pool, event)` 用于拒绝审计，失败写运行日志并告警、不改业务响应。读写：仅写 `audit_logs`（无 UPDATE/DELETE DAO）。调用者：全部业务服务
- I-10 签名：`createOrBackfill(taskId:number, documentId:number, userId:number, cmd:{op:'CREATE', targetKey:string, disputePoint:string, question:string} | {op:'BACKFILL'|'WITHDRAW'|'RESOLVE', referralId:number, conclusion?:string, attachmentPath?:string}): Promise<ServiceResult<ExpertReferralVO>>`
- 调用：`await expertReferralService.createOrBackfill(101, 7, 5, { op:'CREATE', targetKey:'REL:S:P12>P15', disputePoint:'两版本关系方向相反', question:'应为支持还是反对？' });`
- 成功：`{ok:true,data:{referralId, status:'PENDING', taskStatusUnchanged:'RELATION_ADJUDICATING'}}`；回填成功 `status:'RESOLVED'` 并触发一次 `RelationValidator` 重校验（BR-59）
- 失败：403 非裁定人；409 `CONFLICT_EXPERT_REFERRAL_DISABLED`（`tasks.expert_referral_enabled=0`，RID-F4-10）、`CONFLICT_REFERRAL_STATE`（已回填/已撤回不可再改，BR-59）；422 `VALIDATION_REQUIRED_FIELD_MISSING`。超时由只读查询把 `PENDING` 且 `deadline_at<now` 展示为「挂起」，写回 `SUSPENDED` 不改任务状态、不自动流转（BR-60）
- 读写：读 `tasks`,`task_documents`,`adjudications`,`expert_referrals`；写 `expert_referrals`,`adjudication_items`（`EXPERT_REF`/`EXPERT_RESOLVED`），回填写 `audit_logs`（`EXPERT_BACKFILL`）。**无专家账号/角色/权限位**（BR-58）
---
## 3. 数据访问层接口（DAO）

### 3.1 约定

- 写方法首参 `tx: PoolConnection`（来自 `withTransaction`），**事务由业务层开启/提交/回滚**；只读可用 `conn`（`pool` 或 `tx`）。DAO 不返回业务码，SQL 异常上抛。
- 行→DTO 映射在 DAO 内完成（snake_case→camelCase、JSON 列解析）；关系图装配用「关系 + 端点 `IN`」两次查询在内存组装，避免 N+1；嵌套引用通过 `temp_id→id` 映射解析。

| DAO | 方法签名 | 返回实体/DTO | 关键查询条件 | 读写表 |
|---|---|---|---|---|
| `AdjudicationDao` | `findDraft(tx, tdId, stage, roundNo)` / `findByIdempotencyKey(tx, key)` | `AdjudicationRow \| null`（后含 `result_json`） | `(task_document_id,stage,round_no)` 唯一键 / `idempotency_key=?` 唯一索引 | `adjudications` |
| | `upsertDraft(tx, {tdId,stage,adjudicatorId,roundNo,baseVersion,basedOnVersionIds})` | `{id,version}` | `INSERT … ON DUPLICATE KEY UPDATE`；`WHERE version=?`，0 行抛 `StaleVersionError` | `adjudications` |
| | `markSubmitted(tx, {…, uniquePropositionSetId, uniqueRelationSetId, basedOnVersionIds, idempotencyKey})` | `AdjudicationRow` | 锁内 `status='SUBMITTED'`、`version+1`；同 `(td,stage,round)` 复用 DRAFT 行 | `adjudications` |
| | `supersedeRound(tx, tdId, stage, roundNo)` | `count` | 仅新轮次重开时把旧 `SUBMITTED` 置 `SUPERSEDED` | `adjudications` |
| `AdjudicationItemDao` | `replaceItems(tx, adjudicationId, items, userId)` / `replaceSubmittedItems(...)` | `count` | 仅 `DRAFT` 可替换；已提交抛 `FrozenError`；终态项之后无更新接口 | `adjudication_items` |
| | `listItems(conn, adjudicationId)` | `AdjudicationItemDTO[]` | `adjudication_id=? ORDER BY item_type,target_key` | `adjudication_items` |
| `RelationDao` | `listSubmittedVersions(conn, tdId, roundNo)` | `RelationVersionDTO[]`（含 `relations`+`endpoints`+布局摘要） | `stage='RELATION' AND round_no=? AND status='SUBMITTED'`（单版本也返回 1 元素） | `annotation_versions`,`relations`,`relation_endpoints`,`diagram_layouts` |
| | `replaceVersionGraph(tx, annotationVersionId, relations)` | `{relationIds}` | F3 草稿整体替换：先删 relations（端点级联）再插、回填 `dedup_key` | `relations`,`relation_endpoints` |
| | `insertUniqueRelation(tx, setId, rel)` / `insertUniqueEndpoint(tx, relId, ep, ordinal)` | `{id}` | `dedup_key` 落库；唯一键冲突→`DuplicateKeyError`；端点类型由 CHECK 兜底 | `unique_relations`,`unique_relation_endpoints` |
| | `listUniqueRelationGraph(conn, setId)` | `RelationGraph[]` | `unique_relation_set_id=?`；端点自底向上装配 | `unique_relations`,`unique_relation_endpoints` |
| `RelationEndpointDao` | `listByRelationIds(conn, ids)` / `countByProposition(conn, propositionId)` | `EndpointRow[]` / `number` | 前者 `ORDER BY relation_id,ordinal`；后者用于 BR-82「涉及该命题的关系」范围 | `relation_endpoints` |
| `PropositionDao` | `listByVersion(conn, avId)` / `listByUniqueSet(conn, upsId)` | `PropositionRow[]` / `UniquePropositionRow[]` | 按 `sort_order` / `start_index` 排序 | `propositions`,`unique_propositions` |
| | `listMappingPending(conn, upsSetId)` | `PendingRemapItem[]` | `map_status='PENDING_REMAP'` | `proposition_mappings` |
| `DocumentDao` | `findById(conn, docId)` / `findTaskDocument(conn, taskId, docId)` | `DocumentRow` / `TaskDocumentRow` | 主键 / `(task_id,document_id)` 唯一键 | `documents`,`task_documents` |
| | `lockTaskDocument(tx, taskId, docId)` | `TaskDocumentRow` | `SELECT … FOR UPDATE`（同文书提交串行化） | `task_documents` |
| | `updateStatus(tx, tdId, expectedVersion, toStatus)` | `affectedRows` | `SET status=?, version=version+1 WHERE id=? AND version=? AND status IN (允许前驱)`；0 行→`StaleVersionError` | `task_documents` |
| | `updateReasonRange(tx, docId, start, end, expectedVersion)` | `affectedRows` | 只改区间不改 `source_text`（UC-03.1） | `documents` |
| `UniqueSetDao` | `findFormedPropositionSet(conn, tdId, roundNo)` / `findFormedRelationSet(conn, tdId)` | `…Row \| null` | `status='FORMED'`（`formed_flag` 唯一索引至多一行，BR-57） | `unique_proposition_sets`,`unique_relation_sets` |
| | `insertRelationSet(tx, {tdId, roundNo, upsSetId, declareNoRelation, noRelationReason, basedOnVersionIds, formedBy})` | `{id}` | 插入前旧 `FORMED` 置 `SUPERSEDED`；未声明空关系且关系数 0→抛 `EmptyRelationError` | `unique_relation_sets` |
| | `discardDraft(tx, setId)` | `void` | 仅删本事务新建 DRAFT 集及其子行（失败路径；裸回滚亦可） | `unique_relation_sets` |
| `SnapshotDao` | `findByUniqueRelationSet(conn, ursId)` / `insert(tx, snapshot)` | `ExportSnapshotRow \| null` / `{id}` | `unique_relation_set_id=?`（唯一键，BR-65 复用）；无 update/delete DAO | `export_snapshots` |
| `DiagramLayoutDao` | `find(conn, ownerType, ownerId)` / `findOrCompute(tx, ownerType, ownerId, relations, props)` | `DiagramLayoutDTO` | `(owner_type,owner_id)` 唯一键；无持久化布局时调用服务端确定性布局并写回 | `diagram_layouts` |
| `ExpertReferralDao` | `listOpenByDocument(conn, tdId, roundNo)` | `ExpertReferralRow[]` | `status IN ('PENDING','SUSPENDED')`，供 `PendingBlockChecker`（BR-59） | `expert_referrals` |
| `GuidelineDao` | `findVersionWithTypes(conn, guidelineVersionId)` | `{version, elementTypes[], relationTypes[]}` | 仅取该版本行（BR-07 不跨版本） | `guideline_versions`,`element_types`,`relation_types` |
| `AuditDao` | `append(tx, row)` | `{id}` | 仅 INSERT，无 UPDATE/DELETE DAO | `audit_logs` |
| `TaskStateDao` | `rollupStatus(tx, taskId)` | `tasks.status` | 依全部 `task_documents.status` 推导汇总态（取未终止文书最落后阶段，规则待核实，§8.3） | `tasks`,`task_documents` |
---
## 4. 核心表 DDL（目标态，MySQL 8.0.16+，utf8mb4）

### 4.1 选型：为什么「分表唯一集」而不是合并 `final_versions`

| 方案 | 结论 | 理由（可证伪） |
|---|---|---|
| A. 合并 `final_versions(id, kind, payload_json)` | 不采用 | 端点无法建外键（BR-39⑥/BR-83 端点指向具体记录防悬空）；BR-82「只重校验涉及该命题的关系」需按命题反查端点，JSON 无索引；命题集在 UC-11 形成、关系集在 UC-12 形成且可并存 |
| B. `unique_proposition_sets` + `unique_relation_sets` 及子表（**采用**） | 采用 | 真实 FK（端点→`unique_propositions`/`unique_relations`）；`formed_flag` 生成列唯一索引保证每文书仅一个生效集；旧轮次 `SUPERSEDED` 只读保留；代价：表数+2、多一次 join，由 DAO 装配隐藏 |

| 数据 | 形态 | 原因（BR） |
|---|---|---|
| 关系端点（个人版与唯一集） | **必须拆表** `relation_endpoints`/`unique_relation_endpoints` | BR-39⑥ 重映射端点并重算键；BR-83 端点引用版本内记录 ID；BR-82 按命题反查受影响关系（需 `KEY(proposition_id)`）；BR-87 角色推导需遍历图（判环）。现状 `relations.endpoints JSON`（`schema.sql:175`）+`finalVersion.js:22-36` 仅解析 `S/A/J/M/I(p数字)`，不支持关系节点端点、无判重键，必须替换 |
| 命题映射 | **必须拆表** `proposition_mappings` | BR-84 按字符区间映射，需按 `unique_proposition_id` 反查、标记 `PENDING_REMAP`；JSON 无法保证一对一来源 |
| 裁定项与理由 | **必须拆表** `adjudication_items` | BR-52 理由≥10 字需行级 CHECK 与逐条审计；RID-F4-12 待清零项需逐条查询 |
| 图示布局、快照内容、审计前后值、被采纳版本列表 | **可 JSON**（`diagram_layouts.layout_json`、`export_snapshots.snapshot_json`、`audit_logs.before_json/after_json`、`based_on_version_ids`） | 布局是展示缓存可重建（附录 B 即「节点坐标 JSON」）；快照冻结只读不参与在线查询；审计变长异构仅按时间/事件/实体查；版本列表仅溯源不做外键 |

### 4.2 DDL

```sql
-- 依赖顺序：users(保留) → guideline_versions → element_types → relation_types → documents → tasks → task_documents → task_document_members
-- → unique_proposition_sets → unique_propositions → annotation_versions → propositions → relations → relation_endpoints → proposition_mappings
-- → unique_relation_sets → unique_relations → unique_relation_endpoints → diagram_layouts → adjudications → adjudication_items → expert_referrals
-- → export_snapshots → exports → audit_logs → granularity_comparisons
CREATE TABLE guideline_versions ( -- 新增；替代 tasks.labels_json 快照(schema.sql:59)
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, version_no VARCHAR(16) NOT NULL COMMENT '如 v1.2', status ENUM('PARSING','PENDING_CONFIRM','PUBLISHED','DISABLED') NOT NULL DEFAULT 'PENDING_CONFIRM',
  source_file_name VARCHAR(255) NOT NULL, source_hash CHAR(64) NOT NULL, source_path VARCHAR(512) NULL, imported_by BIGINT UNSIGNED NOT NULL, imported_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_by BIGINT UNSIGNED NULL, published_at DATETIME NULL, notes VARCHAR(500) NULL, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_gv_version_no (version_no), CONSTRAINT chk_gv_published CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL),
  CONSTRAINT fk_gv_importer FOREIGN KEY (imported_by) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='指南版本（发布后不可改 BR-02）';
CREATE TABLE element_types ( -- 新增（简）：命题/要素类型；IS/Non 仅登记
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, guideline_version_id BIGINT UNSIGNED NOT NULL, code VARCHAR(16) NOT NULL, name VARCHAR(64) NOT NULL, parent_code VARCHAR(16) NULL,
  level ENUM('primary','secondary','non_proposition') NOT NULL, annotatable TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'IS/Non=0，BR-26', definition TEXT NULL, marker_expression VARCHAR(255) NULL, sort_order INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id), UNIQUE KEY uk_et_code (guideline_version_id, code), CONSTRAINT fk_et_gv FOREIGN KEY (guideline_version_id) REFERENCES guideline_versions(id) ON DELETE RESTRICT,
  CONSTRAINT fk_et_parent FOREIGN KEY (guideline_version_id, parent_code) REFERENCES element_types(guideline_version_id, code) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='要素类型（GM/SM/GF/SF 及子类、IS/Non）';
CREATE TABLE relation_types ( -- 新增（简）：关系类型 S/A/J/M/I，随指南版本锁定
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, guideline_version_id BIGINT UNSIGNED NOT NULL, code CHAR(1) NOT NULL, name VARCHAR(32) NOT NULL,
  notation VARCHAR(64) NULL, diagram_feature VARCHAR(64) NULL, logic_meaning VARCHAR(255) NULL, min_arity TINYINT UNSIGNED NOT NULL DEFAULT 2, max_arity TINYINT UNSIGNED NULL, sort_order INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id), UNIQUE KEY uk_rt_code (guideline_version_id, code), CONSTRAINT chk_rt_code CHECK (code IN ('S','A','M','J','I')),
  CONSTRAINT fk_rt_gv FOREIGN KEY (guideline_version_id) REFERENCES guideline_versions(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='关系类型';
CREATE TABLE documents ( -- 新增：独立数据池；承接 schema.sql:48-73 文书字段
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, doc_code VARCHAR(32) NOT NULL, title VARCHAR(255) NOT NULL, doc_type VARCHAR(16) NOT NULL DEFAULT 'TXT',
  case_type ENUM('ordinary','guiding','reference') NOT NULL DEFAULT 'ordinary', case_no VARCHAR(64) NULL, court VARCHAR(128) NULL, court_level VARCHAR(32) NULL, trial_level VARCHAR(32) NULL, cause VARCHAR(128) NULL, detail VARCHAR(255) NULL,
  source_text MEDIUMTEXT NOT NULL COMMENT '清洗后原文（只读）；reason_text 由 JS slice 派生不落库', text_length_utf16 INT UNSIGNED NOT NULL COMMENT 'Node 端 source_text.length（UTF-16 码元）',
  source_hash CHAR(64) NOT NULL, reason_start INT UNSIGNED NULL, reason_end INT UNSIGNED NULL, reason_status ENUM('AUTO','MANUAL','FAILED') NOT NULL DEFAULT 'AUTO', original_file_path VARCHAR(512) NULL,
  uploaded_by BIGINT UNSIGNED NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_documents_code (doc_code), KEY idx_documents_hash (source_hash), KEY idx_documents_uploader (uploaded_by, created_at),
  CONSTRAINT chk_documents_reason CHECK (reason_start IS NULL OR reason_end IS NULL OR (reason_end > reason_start AND reason_end <= text_length_utf16)),
  CONSTRAINT fk_documents_uploader FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='文书数据池（原件只读 BR-15）';
CREATE TABLE tasks ( -- 重构：仅任务容器；移除 source_text/reason_*/labels_json/is_created/adjudicated/final_*
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_code VARCHAR(32) NOT NULL, name VARCHAR(255) NOT NULL, guideline_version_id BIGINT UNSIGNED NOT NULL COMMENT '创建时锁定（BR-08/BR-02）',
  expert_referral_enabled TINYINT(1) NOT NULL DEFAULT 0 COMMENT '专家裁决开关（RID-F2-12）', expert_backfill_days SMALLINT UNSIGNED NOT NULL DEFAULT 7,
  status ENUM('DRAFT','PENDING_ANNOTATION','ANNOTATING','PENDING_PROPOSITION_ADJUDICATION','PENDING_RELATION_ADJUDICATION','ADJUDICATED','EXPORTED','TERMINATED') NOT NULL DEFAULT 'DRAFT' COMMENT 'SRS 8 态汇总缓存',
  created_by BIGINT UNSIGNED NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_tasks_code (task_code), KEY idx_tasks_status (status), KEY idx_tasks_creator (created_by),
  CONSTRAINT fk_tasks_gv FOREIGN KEY (guideline_version_id) REFERENCES guideline_versions(id) ON DELETE RESTRICT, CONSTRAINT fk_tasks_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='任务（D3：一任务多文书）';
CREATE TABLE task_documents ( -- 新增：任务-文书；每文书独立状态与轮次（D3）
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_id BIGINT UNSIGNED NOT NULL, document_id BIGINT UNSIGNED NOT NULL, sequence_no SMALLINT UNSIGNED NOT NULL DEFAULT 1, current_round INT UNSIGNED NOT NULL DEFAULT 1,
  status ENUM('DRAFT','PENDING_ANNOTATION','PROPOSITION_ANNOTATING','PROPOSITION_ADJUDICATING','RELATION_ANNOTATING','RELATION_ADJUDICATING','ADJUDICATED','EXPORTED','TERMINATED') NOT NULL DEFAULT 'DRAFT' COMMENT '四阶段细化态（D2）',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_td_task_doc (task_id, document_id), UNIQUE KEY uk_td_task_seq (task_id, sequence_no), KEY idx_td_document (document_id), KEY idx_td_status (status),
  CONSTRAINT fk_td_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE, CONSTRAINT fk_td_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='任务-文书（独立分配/状态/轮次）';
CREATE TABLE task_document_members ( -- 新增：合并 task_assignees+task_adjudicators（schema.sql:78-105）
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, user_id BIGINT UNSIGNED NOT NULL, role ENUM('ANNOTATOR','ADJUDICATOR') NOT NULL,
  adjudicator_slot TINYINT GENERATED ALWAYS AS (IF(role='ADJUDICATOR',1,NULL)) STORED COMMENT '每文书至多 1 名裁定人（允多名则去掉此唯一键，待核实）',
  assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, assigned_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id), UNIQUE KEY uk_tdm_td_user (task_document_id, user_id), UNIQUE KEY uk_tdm_one_adjudicator (task_document_id, adjudicator_slot), KEY idx_tdm_user (user_id), -- uk_tdm_td_user 结构上禁止同文书既标又裁（BR-50）
  CONSTRAINT fk_tdm_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE CASCADE, CONSTRAINT fk_tdm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='文书人员分配（标注/裁定互斥）';
CREATE TABLE unique_proposition_sets ( -- 新增：唯一命题集头（UC-11 形成；本流程只读其 FORMED 行）
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, round_no INT UNSIGNED NOT NULL DEFAULT 1, status ENUM('DRAFT','FORMED','SUPERSEDED') NOT NULL DEFAULT 'DRAFT', based_on_version_ids JSON NOT NULL,
  formed_flag TINYINT GENERATED ALWAYS AS (IF(status='FORMED',1,NULL)) STORED COMMENT '每文书至多一个 FORMED', formed_by BIGINT UNSIGNED NULL, formed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_ups_round (task_document_id, round_no), UNIQUE KEY uk_ups_formed (task_document_id, formed_flag), CONSTRAINT fk_ups_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='唯一命题集';
CREATE TABLE unique_propositions ( -- 新增：唯一命题（关系版本端点的目标记录；不重叠由 FinalSetBuilder 事务内校验，跨行无法 CHECK）
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, unique_proposition_set_id BIGINT UNSIGNED NOT NULL, prop_code VARCHAR(16) NOT NULL, text TEXT NOT NULL, primary_label VARCHAR(16) NULL, secondary_label VARCHAR(16) NULL,
  start_index INT UNSIGNED NOT NULL COMMENT 'UTF-16 码元 [start,end)', end_index INT UNSIGNED NOT NULL, pos_x DECIMAL(5,2) NULL, pos_y DECIMAL(5,2) NULL, sort_order INT NOT NULL DEFAULT 0,
  provenance ENUM('ADOPTED','RELABELED','MERGED','NEW_BY_ADJUDICATOR') NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_up_code (unique_proposition_set_id, prop_code), KEY idx_up_range (unique_proposition_set_id, start_index, end_index),
  CONSTRAINT fk_up_set FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE CASCADE, CONSTRAINT chk_up_range CHECK (end_index > start_index)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='唯一命题';
CREATE TABLE annotation_versions ( -- 改造：task_id→task_document_id；增 stage/round/唯一命题集引用
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, annotator_id BIGINT UNSIGNED NOT NULL, stage ENUM('PROPOSITION','RELATION') NOT NULL, round_no INT UNSIGNED NOT NULL DEFAULT 1, version_no INT UNSIGNED NOT NULL DEFAULT 1,
  status ENUM('DRAFT','SUBMITTED','FROZEN','SUPERSEDED') NOT NULL DEFAULT 'DRAFT' COMMENT 'PROPOSITION: DRAFT→FROZEN；RELATION: DRAFT→SUBMITTED', unique_proposition_set_id BIGINT UNSIGNED NULL COMMENT 'RELATION 阶段必填：关系版本所基于的唯一命题集（D2）',
  submitted_at DATETIME NULL, frozen_at DATETIME NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_av_version (task_document_id, annotator_id, stage, round_no, version_no), KEY idx_av_td_stage_status (task_document_id, stage, status),
  CONSTRAINT fk_av_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE CASCADE, CONSTRAINT fk_av_user FOREIGN KEY (annotator_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_av_ups FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT,
  CONSTRAINT chk_av_stage_status CHECK ((stage='PROPOSITION' AND status IN ('DRAFT','FROZEN','SUPERSEDED')) OR (stage='RELATION' AND status IN ('DRAFT','SUBMITTED','SUPERSEDED'))),
  CONSTRAINT chk_av_relation_ups CHECK (stage <> 'RELATION' OR unique_proposition_set_id IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='标注版本（四阶段：命题个人版/关系个人版）';
CREATE TABLE propositions ( -- 改造：仅命题阶段个人版行；沿用 start_index/end_index 列名
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, annotation_version_id BIGINT UNSIGNED NOT NULL, prop_code VARCHAR(16) NOT NULL, text TEXT NOT NULL, primary_label VARCHAR(16) NULL, secondary_label VARCHAR(16) NULL,
  start_index INT UNSIGNED NOT NULL COMMENT 'UTF-16 码元，闭开区间 [start,end)', end_index INT UNSIGNED NOT NULL, pos_x DECIMAL(5,2) NULL COMMENT '0-100 图示坐标', pos_y DECIMAL(5,2) NULL, sort_order INT NOT NULL DEFAULT 0,
  source ENUM('ANNOTATOR','ADJUDICATOR_SUPPLEMENT') NOT NULL DEFAULT 'ANNOTATOR' COMMENT 'BR-81 裁定人补充', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_prop_code (annotation_version_id, prop_code), KEY idx_prop_range (annotation_version_id, start_index, end_index),
  CONSTRAINT fk_prop_av FOREIGN KEY (annotation_version_id) REFERENCES annotation_versions(id) ON DELETE CASCADE, CONSTRAINT chk_prop_range CHECK (end_index > start_index)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='命题（个人标注版本内）';
CREATE TABLE relations ( -- 改造：移除 endpoints JSON（schema.sql:175）→ relation_endpoints；增 dedup_key
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, annotation_version_id BIGINT UNSIGNED NOT NULL, rel_code VARCHAR(16) NOT NULL, type CHAR(1) NOT NULL COMMENT 'S/A/M/J/I',
  expression VARCHAR(512) NULL COMMENT '冗余表达式（派生，非权威）', dedup_key VARCHAR(255) NOT NULL COMMENT '版本内判重键（BR-39①）', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_rel_code (annotation_version_id, rel_code), UNIQUE KEY uk_rel_dedup (annotation_version_id, dedup_key),
  CONSTRAINT fk_rel_av FOREIGN KEY (annotation_version_id) REFERENCES annotation_versions(id) ON DELETE CASCADE, CONSTRAINT chk_rel_type CHECK (type IN ('S','A','M','J','I'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='关系（个人关系版本内）';
CREATE TABLE relation_endpoints ( -- 新增：替代 endpoints JSON；真实 FK 支撑 BR-39⑥/82/83/87
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, relation_id BIGINT UNSIGNED NOT NULL, endpoint_type ENUM('PROPOSITION','RELATION') NOT NULL, proposition_id BIGINT UNSIGNED NULL, child_relation_id BIGINT UNSIGNED NULL,
  ordinal TINYINT UNSIGNED NOT NULL COMMENT 'S/A: 0=源 1=目标；J/M/I 无序',
  PRIMARY KEY (id), UNIQUE KEY uk_re_ordinal (relation_id, ordinal), KEY idx_re_prop (proposition_id), KEY idx_re_child (child_relation_id),
  CONSTRAINT fk_re_relation FOREIGN KEY (relation_id) REFERENCES relations(id) ON DELETE CASCADE, CONSTRAINT fk_re_prop FOREIGN KEY (proposition_id) REFERENCES propositions(id) ON DELETE CASCADE, CONSTRAINT fk_re_child FOREIGN KEY (child_relation_id) REFERENCES relations(id) ON DELETE CASCADE,
  CONSTRAINT chk_re_kind CHECK ((endpoint_type='PROPOSITION' AND proposition_id IS NOT NULL AND child_relation_id IS NULL) OR (endpoint_type='RELATION' AND proposition_id IS NULL AND child_relation_id IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='个人关系版本端点（命题或嵌套关系）';
CREATE TABLE proposition_mappings ( -- 新增：BR-84 个人命题→唯一命题映射（按字符区间）
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, unique_proposition_set_id BIGINT UNSIGNED NOT NULL, unique_proposition_id BIGINT UNSIGNED NULL, source_annotation_version_id BIGINT UNSIGNED NOT NULL, source_proposition_id BIGINT UNSIGNED NOT NULL,
  map_status ENUM('MAPPED','PENDING_REMAP') NOT NULL DEFAULT 'MAPPED', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_pm_source (source_annotation_version_id, source_proposition_id), KEY idx_pm_pending (unique_proposition_set_id, map_status),
  CONSTRAINT fk_pm_set FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE CASCADE, CONSTRAINT fk_pm_up FOREIGN KEY (unique_proposition_id) REFERENCES unique_propositions(id) ON DELETE SET NULL, CONSTRAINT fk_pm_src FOREIGN KEY (source_proposition_id) REFERENCES propositions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='命题映射（BR-84）';
CREATE TABLE unique_relation_sets ( -- 新增：唯一关系集头（UC-12 形成；含空关系声明）
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, round_no INT UNSIGNED NOT NULL DEFAULT 1, unique_proposition_set_id BIGINT UNSIGNED NOT NULL COMMENT 'BR-57 前置：必须是 FORMED 的唯一命题集',
  status ENUM('DRAFT','FORMED','SUPERSEDED') NOT NULL DEFAULT 'DRAFT', declare_no_relation TINYINT(1) NOT NULL DEFAULT 0, no_relation_reason VARCHAR(500) NULL, based_on_version_ids JSON NOT NULL,
  formed_flag TINYINT GENERATED ALWAYS AS (IF(status='FORMED',1,NULL)) STORED, formed_by BIGINT UNSIGNED NOT NULL, formed_at DATETIME NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_urs_round (task_document_id, round_no), UNIQUE KEY uk_urs_formed (task_document_id, formed_flag),
  CONSTRAINT fk_urs_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE CASCADE, CONSTRAINT fk_urs_ups FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT,
  CONSTRAINT chk_urs_empty_reason CHECK (declare_no_relation = 0 OR (no_relation_reason IS NOT NULL AND CHAR_LENGTH(TRIM(no_relation_reason)) >= 10))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='唯一关系集';
CREATE TABLE unique_relations ( -- 新增：唯一关系（最终判重键在此强制）
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, unique_relation_set_id BIGINT UNSIGNED NOT NULL, rel_code VARCHAR(16) NOT NULL, type CHAR(1) NOT NULL, expression VARCHAR(512) NULL,
  dedup_key VARCHAR(255) NOT NULL COMMENT '最终键：S/A 有序源+目标+类型；J/M/I 元数+无序端点集+类型', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_ur_code (unique_relation_set_id, rel_code), UNIQUE KEY uk_ur_dedup (unique_relation_set_id, dedup_key),
  CONSTRAINT fk_ur_set FOREIGN KEY (unique_relation_set_id) REFERENCES unique_relation_sets(id) ON DELETE CASCADE, CONSTRAINT chk_ur_type CHECK (type IN ('S','A','M','J','I'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='唯一关系';
CREATE TABLE unique_relation_endpoints ( -- 新增：唯一关系端点（同集一致性由 FinalSetBuilder 事务内校验）
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, unique_relation_id BIGINT UNSIGNED NOT NULL, endpoint_type ENUM('UNIQUE_PROPOSITION','UNIQUE_RELATION') NOT NULL, unique_proposition_id BIGINT UNSIGNED NULL, child_unique_relation_id BIGINT UNSIGNED NULL, ordinal TINYINT UNSIGNED NOT NULL,
  PRIMARY KEY (id), UNIQUE KEY uk_ure_ordinal (unique_relation_id, ordinal), KEY idx_ure_prop (unique_proposition_id), KEY idx_ure_child (child_unique_relation_id),
  CONSTRAINT fk_ure_rel FOREIGN KEY (unique_relation_id) REFERENCES unique_relations(id) ON DELETE CASCADE, CONSTRAINT fk_ure_prop FOREIGN KEY (unique_proposition_id) REFERENCES unique_propositions(id) ON DELETE RESTRICT, CONSTRAINT fk_ure_child FOREIGN KEY (child_unique_relation_id) REFERENCES unique_relations(id) ON DELETE RESTRICT,
  CONSTRAINT chk_ure_kind CHECK ((endpoint_type='UNIQUE_PROPOSITION' AND unique_proposition_id IS NOT NULL AND child_unique_relation_id IS NULL) OR (endpoint_type='UNIQUE_RELATION' AND unique_proposition_id IS NULL AND child_unique_relation_id IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='唯一关系端点';
CREATE TABLE diagram_layouts ( -- 新增（附录 B 图示布局）：展示缓存，可 JSON
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, owner_type ENUM('ANNOTATION_VERSION','UNIQUE_RELATION_SET') NOT NULL, owner_id BIGINT UNSIGNED NOT NULL, layout_json JSON NOT NULL, canvas_w SMALLINT UNSIGNED NOT NULL DEFAULT 1000, canvas_h SMALLINT UNSIGNED NOT NULL DEFAULT 720,
  zoom DECIMAL(4,2) NOT NULL DEFAULT 1.00, layout_version INT UNSIGNED NOT NULL DEFAULT 1, updated_by BIGINT UNSIGNED NULL, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_layout_owner (owner_type, owner_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='图示布局（拖拽坐标回写 BR-43）';
CREATE TABLE adjudications ( -- 改造：按 stage 拆分；增轮次、幂等键、乐观锁、唯一集引用
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, stage ENUM('PROPOSITION','RELATION') NOT NULL, round_no INT UNSIGNED NOT NULL DEFAULT 1, adjudicator_id BIGINT UNSIGNED NOT NULL, status ENUM('DRAFT','SUBMITTED','SUPERSEDED') NOT NULL DEFAULT 'DRAFT',
  unique_proposition_set_id BIGINT UNSIGNED NULL, unique_relation_set_id BIGINT UNSIGNED NULL, declare_no_relation TINYINT(1) NOT NULL DEFAULT 0, no_relation_reason VARCHAR(500) NULL, based_on_version_ids JSON NULL,
  idempotency_key CHAR(64) NULL COMMENT 'Idempotency-Key', result_json JSON NULL COMMENT '首次成功结果（幂等重放）', submitted_at DATETIME NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id), UNIQUE KEY uk_adj_round (task_document_id, stage, round_no), UNIQUE KEY uk_adj_idem (idempotency_key), KEY idx_adj_relation_set (unique_relation_set_id),
  CONSTRAINT fk_adj_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE CASCADE, CONSTRAINT fk_adj_user FOREIGN KEY (adjudicator_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_adj_ups FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT, CONSTRAINT fk_adj_urs FOREIGN KEY (unique_relation_set_id) REFERENCES unique_relation_sets(id) ON DELETE RESTRICT,
  CONSTRAINT chk_adj_stage_submitted CHECK (status <> 'SUBMITTED' OR (stage='PROPOSITION' AND unique_proposition_set_id IS NOT NULL) OR (stage='RELATION' AND unique_relation_set_id IS NOT NULL AND unique_proposition_set_id IS NOT NULL)),
  CONSTRAINT chk_adj_empty_reason CHECK (declare_no_relation = 0 OR (no_relation_reason IS NOT NULL AND CHAR_LENGTH(TRIM(no_relation_reason)) >= 10))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='裁定记录（命题/关系两阶段，一轮一行）';
CREATE TABLE adjudication_items ( -- 新增：逐条裁定动作；BR-52 CHECK 在此强制
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, adjudication_id BIGINT UNSIGNED NOT NULL, item_type ENUM('PROPOSITION','RELATION') NOT NULL, target_key VARCHAR(255) NOT NULL COMMENT '候选条目键（命题：字符区间+文本哈希；关系：候选键）',
  action ENUM('ADOPT','RELABEL','MERGE','NEW','REJECT','AUTO_PASS','EXPERT_REF','EXPERT_RESOLVED') NOT NULL, adopted_version_id BIGINT UNSIGNED NULL COMMENT '被采纳版本（异构引用，不建 FK）', value_json JSON NULL,
  reason VARCHAR(500) NULL, created_by BIGINT UNSIGNED NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_item_target (adjudication_id, item_type, target_key), CONSTRAINT fk_item_adj FOREIGN KEY (adjudication_id) REFERENCES adjudications(id) ON DELETE CASCADE,
  CONSTRAINT chk_item_reason CHECK (action = 'AUTO_PASS' OR (reason IS NOT NULL AND CHAR_LENGTH(TRIM(reason)) >= 10)), CONSTRAINT chk_item_autopass CHECK (action <> 'AUTO_PASS' OR reason IS NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='裁定项（动作驱动理由≥10字 BR-52）';
CREATE TABLE expert_referrals ( -- 新增（UC-13 边界）：线下专家不建账号（BR-58）
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, adjudication_id BIGINT UNSIGNED NOT NULL, target_key VARCHAR(255) NOT NULL, dispute_point VARCHAR(1000) NOT NULL, question VARCHAR(1000) NOT NULL,
  status ENUM('PENDING','SUSPENDED','RESOLVED','WITHDRAWN') NOT NULL DEFAULT 'PENDING', deadline_at DATETIME NULL, conclusion TEXT NULL, attachment_path VARCHAR(512) NULL, resolved_by BIGINT UNSIGNED NULL, resolved_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id), KEY idx_er_doc_status (task_document_id, status), CONSTRAINT fk_er_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE CASCADE, CONSTRAINT fk_er_adj FOREIGN KEY (adjudication_id) REFERENCES adjudications(id) ON DELETE CASCADE,
  CONSTRAINT chk_er_resolved CHECK (status <> 'RESOLVED' OR (conclusion IS NOT NULL AND resolved_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='专家裁决争议条目（线下角色，只记条目与回填）';
CREATE TABLE export_snapshots ( -- 新增：只读快照（提交裁定时冻结，导出复用 BR-62/65）
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_id BIGINT UNSIGNED NOT NULL, task_document_id BIGINT UNSIGNED NOT NULL, unique_proposition_set_id BIGINT UNSIGNED NOT NULL, unique_relation_set_id BIGINT UNSIGNED NOT NULL, guideline_version_id BIGINT UNSIGNED NOT NULL,
  snapshot_json JSON NOT NULL COMMENT '唯一命题/关系/角色/布局/字符索引/指南版本', content_hash CHAR(64) NOT NULL, frozen_by BIGINT UNSIGNED NOT NULL, frozen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_snap_urs (unique_relation_set_id), KEY idx_snap_td (task_document_id), KEY idx_snap_task (task_id),
  CONSTRAINT fk_snap_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE RESTRICT, CONSTRAINT fk_snap_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE RESTRICT,
  CONSTRAINT fk_snap_ups FOREIGN KEY (unique_proposition_set_id) REFERENCES unique_proposition_sets(id) ON DELETE RESTRICT, CONSTRAINT fk_snap_urs FOREIGN KEY (unique_relation_set_id) REFERENCES unique_relation_sets(id) ON DELETE RESTRICT, CONSTRAINT fk_snap_gv FOREIGN KEY (guideline_version_id) REFERENCES guideline_versions(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='导出快照（只增不改）';
CREATE TABLE exports ( -- 改造：关联 snapshot_id；格式扩 PNG/JPG；幂等键；追加写
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_id BIGINT UNSIGNED NOT NULL, task_document_id BIGINT UNSIGNED NOT NULL, snapshot_id BIGINT UNSIGNED NOT NULL, filename VARCHAR(255) NOT NULL, format ENUM('JSON','EXCEL','SVG','PNG','JPG') NOT NULL,
  guideline_version VARCHAR(16) NOT NULL, file_path VARCHAR(512) NOT NULL COMMENT '相对路径含 exportId，不覆盖', download_url VARCHAR(512) NULL, file_hash CHAR(64) NULL, idempotency_key CHAR(64) NULL, created_by BIGINT UNSIGNED NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_exp_idem (idempotency_key), KEY idx_exp_task (task_id, created_at), KEY idx_exp_td (task_document_id),
  CONSTRAINT fk_exp_snap FOREIGN KEY (snapshot_id) REFERENCES export_snapshots(id) ON DELETE RESTRICT, CONSTRAINT fk_exp_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE RESTRICT, CONSTRAINT fk_exp_td FOREIGN KEY (task_document_id) REFERENCES task_documents(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='导出记录（只增不改不删 BR-64）';
CREATE TABLE audit_logs ( -- 改造（schema.sql:241-253）：增事件类型/前后值/结果/traceId；无 updated_at
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  event_type ENUM('GUIDELINE','MEMBER_PERMISSION','TASK_TERMINATE','PROPOSITION_FINALIZE','PROPOSITION_ADJUDICATION','RELATION_ADJUDICATION','EXPERT_BACKFILL','EXPORT','RESULT_VIEW','ACCESS_DENIED') NOT NULL,
  action VARCHAR(64) NOT NULL COMMENT '兼容现有 action 命名，如 relation.adjudication.submit', operator_id BIGINT UNSIGNED NULL, task_id BIGINT UNSIGNED NULL, document_id BIGINT UNSIGNED NULL, entity_type VARCHAR(32) NULL, entity_id BIGINT UNSIGNED NULL,
  before_json JSON NULL, after_json JSON NULL COMMENT '替代旧 payload（schema.sql:247）', result ENUM('SUCCESS','FAILED','DENIED') NOT NULL DEFAULT 'SUCCESS', trace_id CHAR(32) NULL, ip VARCHAR(45) NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), KEY idx_audit_task_time (task_id, created_at), KEY idx_audit_event_time (event_type, created_at), KEY idx_audit_entity (entity_type, entity_id), KEY idx_audit_trace (trace_id), KEY idx_audit_user (operator_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='审计日志（9 类事件；只追加；应用账号无 UPDATE/DELETE 权限）';
CREATE TABLE granularity_comparisons ( -- 新增：10% 颗粒度差异度缓存（仅参考，不参与校验；见 §6）
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, task_document_id BIGINT UNSIGNED NOT NULL, stage ENUM('PROPOSITION','RELATION','MIXED') NOT NULL, base_version_id BIGINT UNSIGNED NOT NULL, other_version_id BIGINT UNSIGNED NOT NULL, algorithm_version VARCHAR(16) NOT NULL,
  weights_json JSON NOT NULL, diff_percent DECIMAL(5,2) NOT NULL, detail_json JSON NULL, computed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uk_gc_pair (task_document_id, stage, base_version_id, other_version_id, algorithm_version), KEY idx_gc_td (task_document_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='颗粒度差异度提示（≤10% 阈值，参数 TBD-02）';
```

**现有表重构点速查**：`users` 保留（`roles` JSON、`teaching_role` 不改；`canExport` 授予建议 `roles` 增 `exporter` 或新表，待核实）；`labels` 降级 legacy（类型来源改 `element_types`，任务锁定靠 `guideline_version_id`，不再拷贝 `labels_json`）；`task_assignees`/`task_adjudicators` 合并迁入 `task_document_members`；`tasks` 拆为 `tasks`+`documents`+`task_documents`；`annotation_versions`/`propositions`/`relations` 加 `task_document_id`/`stage` 并拆端点；`adjudications` 从 `(task_id, adjudicator_id)` 唯一（`schema.sql:198`）改为 `(task_document_id, stage, round_no)` 唯一；`exports` 挂 `snapshot_id`；`audit_logs` 扩 `event_type/before_json/after_json/result/trace_id`；`teaching_practices` 不在本轮 DDL，改造点为增 `class_id`、标准答案版本号、发布状态与幂等键（F6 分期）。
---
## 5. 关键数据约束与横切设计

### 5.1 字符索引：UTF-16 码元、闭开区间 `[start,end)`

| 位置 | 约定 |
|---|---|
| 表字段 | `documents.text_length_utf16`（Node `text.length`）、`propositions.start_index/end_index`、`unique_propositions.start_index/end_index`；`INT UNSIGNED` + `CHECK (end_index > start_index)`；**不存 `reason_text`**（由 `source_text.slice(reason_start, reason_end)` 派生） |
| 导出 JSON | `characterIndex:{start,end}`（延续 `exports.js:364-367`），新增 `encoding:"UTF-16"`、`interval:"[start,end)"`、`textLengthUtf16`；SVG/Excel 同口径（`exports.js:431-432` 已输出起止位置） |
| 校验点 | 写入命题/唯一命题：`reason_start ≤ start < end ≤ reason_end ≤ textLengthUtf16`；不重叠：`!(a.start < b.end && b.start < a.end)`（端点相接合法，BR-23）；`FinalSetBuilder`/`SnapshotService` 复核每条 `sourceText.slice(start,end) === text`；导出前一致性 100%（SRS 3.3 行 17） |
| 为什么 JS 默认满足 | `String.prototype.length/slice` 与浏览器 `selectionStart/selectionEnd` 均按 UTF-16 码元计数（D-11、SRS 3.4 行 32）；`documents.js:41-44` 已先做 `\r\n→\n` 与空行压缩，索引必须在此之后计算 |
| 何时会错位 | ① MySQL `CHAR_LENGTH/SUBSTRING` 按码点计数（禁用，SRS 3.4 行 32）：扩展 B 汉字（如 U+20BB7「𠮷」）在 JS 占 2 码元、在 MySQL 为 1 码点；② 计算索引后又 `trim`/Unicode 规范化/重排空白（`documents.js:44` 的 `trim` 必须在提取前完成）；③ 用 `for…of`/`Array.from`/字素簇切分后取偏移（得到码点或字素序号）；④ Python/Java 码点 API 或 UTF-8 字节偏移；⑤ 二次解析文本与入库文本不一致（`documents.js:29-34` 的 `unpdf`/`mammoth` 输出应只解析一次并入库） |

### 5.2 服务端强制权限：`PermissionService`

- 现状缺口（目标必须补齐）：`annotations.js:29,99,177,265,331`、`adjudications.js:10`、`exports.js:559`、`labels.js:35,50`、`teaching.js:33`、`tasks.js:474,563,650,756` 仅挂 `authRequired`（`app.js:46-64`），任意登录用户可读任意任务标注、可裁定、可改人员/标签、可导出、可发布练习并读取全部标准答案（`teaching.js:12-26`）；仅 `POST /tasks` 用了 `creatorRequired`（`tasks.js:185`）。
- 目标职责（业务层唯一权限入口，路由不判）：`authenticate` 由 `authRequired` 保留（401）；`assertCanAdjudicate`（角色 `adjudicator` + 本文书 `ADJUDICATOR` 成员 + 非本文书 `ANNOTATOR` 成员，BR-50；`task_document_members` 的 `UNIQUE(task_document_id,user_id)` 结构兜底）；`assertTaskMember`（成员/创建者只读）；`assertCanExport`（创建者默认持有 `canExport` 或管理员授予，裁定人/标注人不持有，RID-F5-07）；`assertCanManageTask`（`creator` 且 `tasks.created_by`，替代仅 `creatorRequired`）；`assertGuideAdmin`（`admin`，BR-01）；`assertTeachingAccess(userId, classId, {role, studentId?})`：`teaching_role` + 外部班级归属（I-CLASS-01 只读按 `class_id` 过滤，D-12/F6-09），教师仅所授班级、学生仅本班已发布练习与本人结果，越权 403 并写 `audit_logs(event_type='ACCESS_DENIED', result='DENIED')`（RID-G-01）。
- 调用时机：进入接口校验一次；写事务 `SELECT … FOR UPDATE` 锁 `task_documents` 后事务内复检（防校验后被改派）；非成员直访 403，不泄露资源是否存在。

### 5.3 裁定记录与 9 类审计事件（只增不改）

| `event_type` | 触发接口（写入时机） | 对象 | 关键 after 字段 |
|---|---|---|---|
| `GUIDELINE` | 指南导入/发布（F1，同事务） | `guideline_versions` | versionNo、status、sourceHash |
| `MEMBER_PERMISSION` | 任务/文书成员增删、角色/`canExport` 授予收回（同事务） | `task_document_members`/`users` | before/after 成员集合 |
| `TASK_TERMINATE` | 任务终止（仅草稿/待标注，BR-19） | `tasks` | 终止人、原状态 |
| `PROPOSITION_FINALIZE` | 标注人员命题个人定版（UC-07，同事务） | `annotation_versions(stage='PROPOSITION')` | versionId、命题数 |
| `PROPOSITION_ADJUDICATION` | 提交命题裁定（UC-11，同事务） | `unique_proposition_sets` | setId、映射失败数 |
| `RELATION_ADJUDICATION` | I-4 提交成功（同事务）；失败/拒绝独立连接 `result='FAILED'/'DENIED'` | `unique_relation_sets` | setId、snapshotId、关系数、taskStatus、taskDocumentStatus |
| `EXPERT_BACKFILL` | I-10 回填（同事务） | `expert_referrals` | referralId、结论摘要、回填人 |
| `EXPORT` | 导出写记录时（同事务） | `exports` | exportId、snapshotId、format、filename |
| `RESULT_VIEW` | UC-15 只读查阅（读路径，独立连接追加） | `task_documents` | 查阅人、访问路径 |
| `ACCESS_DENIED`（附加） | 401/403/409/422 拒绝（独立连接追加） | 请求对象 | URI、bizCode |

- 只增不改实现：(1) 应用 DB 账号对 `audit_logs`、`exports`、`export_snapshots` 仅授 `SELECT/INSERT`，不授 `UPDATE/DELETE`；`adjudication_items` 在 `adjudications.status='SUBMITTED'` 后禁止改（DAO 无更新接口 + 可选 `BEFORE UPDATE/DELETE` 触发器 `SIGNAL` 兜底）；(2) 现状 `tasks.js:423-424` 任务重置时 `DELETE FROM exports / adjudications`、`exports.js:645-652` 同名文件覆盖写——目标禁止，任务重置仅允许草稿/待标注且未产生裁定/导出数据；(3) 审计与业务同事务：业务成功必有审计；失败回滚后由 `recordDeniedOutsideTx` 补记，写失败仅告警不吞异常（I-LOG-01）。现状仅 `admin.js:93-105,205-214`、`tasks.js:444-461` 三处写审计。

### 5.4 幂等键与乐观锁适用面

| 写接口 | 幂等机制 | 乐观锁/并发保护 | 重复请求结果 |
|---|---|---|---|
| 提交关系裁定 I-4 | `Idempotency-Key` 必填 → `adjudications.idempotency_key UNIQUE` + `result_json` | `lockTaskDocument`（FOR UPDATE）+ `task_documents.version` + `adjudications.version(baseVersion)` | 同 key 同内容 200 原结果 `replayed:true`；同 key 异内容 409 |
| 保存裁定草稿 I-3 | 整体替换天然幂等，不强制 key | `baseVersion`→`adjudications.version`；版本集合变化→409 | 同一草稿重复保存结果一致 |
| 提交命题裁定（UC-11） | 同 I-4（`stage='PROPOSITION'`） | 同上 | 同上 |
| 导出 `POST …/exports` | `Idempotency-Key` 必填 → `exports.idempotency_key UNIQUE` | 仅 `ADJUDICATED`/`EXPORTED`（再导出待核实 BR-61 边界）；快照唯一键复用 | 同 key 返回同 `downloadUrl` |
| 发布指南/练习、提交任务 | `Idempotency-Key` → 对应主表 `UNIQUE` 列 | `version` 列 | SRS 3.1.4 行 54 |
| F3 标注草稿/定版 | 定版用幂等键（唯一键+状态机）；草稿不加键 | `annotation_versions.version` | 定版重放返回同一快照版本号 |

### 5.5 只读快照与导出

- **冻结时机**：I-4 提交关系裁定事务内，唯一关系集 `FORMED` 且 `RelationValidator`/`DiagramConsistencyChecker` 通过后调用 `SnapshotService.freeze`，再 `task_documents.status→ADJUDICATED`，保证「ADJUDICATED 必有快照」，UC-12 后置条件与 BR-62 同时成立；命题裁定不冻结导出快照（唯一命题集仍需被关系版本引用，仅其 FORMED 行只读）。
- **快照内容**：`snapshot_json` 含 `guidelineVersion`、`document`（title/案号/sourceText/textLengthUtf16/理由区间）、`uniquePropositions`（code、text、标签、`characterIndex`、坐标、provenance）、`uniqueRelations`（code、type、endpoints 带 `kind/id/code`、expression、depth）、`propositionRoles`（BR-87 推导）、`diagramLayout`、`relationMatrix`、`schemaVersion`；`content_hash=sha256(canonical(snapshot_json))`。
- **导出只读快照**：`ExportService.export` 先 `assertCanExport`，再 `SnapshotService.loadByUniqueRelationSet`，无快照 409；**不允许读活表拼装**，也不接受客户端 `positions` 覆盖（现状 `exports.js:608-630` 可覆盖布局，破坏「导出与裁定一致」，改为布局须在冻结前经布局保存接口写入）；文件写入成功后才在事务内 `INSERT exports`，失败不写记录（RID-F5-09）；文件路径含 `exportId`，同名不覆盖。
- **重复导出复用**：`export_snapshots.unique_relation_set_id` 唯一 → `freeze` 二次调用返回 `reused:true`；导出只新增 `exports` 行（BR-65）。状态：首次导出 `task_documents.status: ADJUDICATED→EXPORTED`，`tasks` 汇总态 `EXPORTED`；已导出后仅允许只读查阅与再次导出（待核实）。

### 5.6 「专家裁决」线下角色

不建账号、不建角色、不设权限位（BR-58）：无 `expert` 用户/登录入口；仅 `tasks.expert_referral_enabled`（创建时快照）、`expert_referrals` 争议条目表、`adjudication_items.action ∈ {EXPERT_REF, EXPERT_RESOLVED}`；`PermissionService` 不识别专家；回填/撤回只能由本文书裁定人（I-10）执行；超时仅展示/置 `SUSPENDED`，任务停留 `RELATION_ADJUDICATING`，无自动流转（BR-60）。
---
## 6. 10% 颗粒度差异度实现方案（参数 TBD-02）

**定位与不冲突性**：该指标只衡量各版本在「切分颗粒度」上的统计距离，供裁定人员参考；**不判定对错/优劣、不计分、不预选版本、不改变并排列顺序、不进 I-5/I-6、不阻断任何操作**（兼容 BR-44「不自动判定差异与优劣」、BR-77「只提示差异不计对错」，是 D-10「只提示不阻断」的落地；用户已决定「实现」，故不采用原「不自动计算」口径）。界面明示「参考指标，不代表任何版本正确」。

| 项 | 方案 |
|---|---|
| 算法（加权） | 对两版本 `A、B`（命题阶段；关系阶段可扩展）：① 边界：按 `start_index` 排序后做保序序列对齐 DP（命题互不重叠，可最优对齐），匹配阈值 `IoU = overlap/union ≥ θ_match`（默认 0.5，TBD）；边界项 `b = 1 − IoU`，未匹配记 1；`B = Σb / max(|A|,|B|)`。② 标签：仅对匹配命题，主/次标签全同 0、仅主标签同 0.5、主标签异 1；`L = Σl / 匹配数`（匹配数 0 记 1）。③ 关系（可选）：用匹配后的命题对齐键比较关系类型/方向/嵌套，缺失或多余=1、类型或方向不一致=0.5；`R = Σr / max(|RA|,|RB|)`。总差异度 `D% = 100 × (w_b·B + w_l·L + w_r·R)`，默认 `(w_b,w_l,w_r)=(0.4,0.3,0.3)`（TBD）；`D% > threshold`（默认 10）仅返回 `HINT_GRANULARITY_DIVERGENCE` 提示，不拦截 |
| 计算时机/触发 | **只在 F4 并排裁定工作台**按需计算（`getRelationWorkspace(...,{includeGranularityHint:true})`）并缓存；不在 F3 计算——BR-27/BR-33 要求多人独立标注期间互不可见，F3 比较他人版本会泄露内容；版本集合变化时缓存失效重算。教学场景（学生 vs 标准答案）复用同一算法，仅作反馈提示（BR-77） |
| 判定主体 | 机器只算指标；是否采纳/如何裁定由**裁定人员**决定并填理由（I-3/I-4）；指标不写入理由必填校验，不影响 `ValidationReport.ok`、不参与 F4 阻断 |
| 存储 | `granularity_comparisons`（按 `(task_document_id, stage, base_version_id, other_version_id, algorithm_version)` 唯一缓存 `diff_percent`、`weights_json`、`detail_json`）；算法版本号变更自动失效；不写入 `adjudications`，不参与快照冻结内容（是否在快照附参考值待核实） |
| 误差/性能 | DP 上限 200×200=4 万格/对，4 版本 6 对 <10ms（Node 内），不阻塞首屏（并排首屏 ≤3s，SRS 3.3 行 13）；误差来源：重复句/整段改写使 IoU 低被高估、权重为主观参数（TBD）、>2 版本按成对矩阵展示（聚合取最大或均值 TBD）；`θ_match/权重/阈值` 全部配置化入库 `weights_json`，可复现可审计 |
---
## 7. 现有接口迁移表（10 个路由文件 + 新增）

| 文件 | 现有端点（证据） | 处理 | 目标端点/承载服务 | 破坏性变更与兼容策略 |
|---|---|---|---|---|
| `auth.js` | POST `/auth/login`、`/logout`、`/register`；GET `/auth/me`（`auth.js:35-58`） | 保留 | 同路径；后续 I-AUTH-01 OIDC 适配器 | 无破坏；`/register` 与 SSO 关系待核实 |
| `users.js` | GET `/users`；PUT `/users/me`、`/users/me/password`；POST `/users/me/deactivate` | 保留 | 同路径 | 无 |
| `labels.js` | GET/POST `/labels`；DELETE `/labels/:code`，均仅 `authRequired`（`labels.js:9,35,50`） | 改造+降级 | GET 保留只读（legacy）；写迁入 `guides.js` `/guides/:versionId/element-types`，服务 `GuideService`+`assertGuideAdmin` | **破坏**：POST/DELETE 从任意登录用户可用→仅 admin，否则 403；`labels` 不再作为任务类型来源（改 `element_types`） |
| `tasks.js` | GET `/tasks`、`/my-tasks`、`/tasks/:id/labels`；POST `/tasks`、`/tasks/:id/reset`、`/tasks/bulk-assign`、`/tasks/bulk-adjudicators`；PUT `/tasks/:id`、`/:id/assignees`、`/:id/adjudicators`（`tasks.js:119,134,162,185,366,389,474,563,650,756`） | 重构拆分 | `tasks.js` 只留任务容器 CRUD；新增 `taskDocuments.js`：`/tasks/:taskId/documents`、`/tasks/:taskId/documents/:docId/members`（PUT 替换）、批量按文书分配；`TaskService`/`DocumentService`+`assertCanManageTask` | **破坏**：(1) `POST /tasks` 移除 `tasks[].sourceText/reasonText/docType`，改为引用已入库 `documentId`；(2) 人员分配由任务级→文书级，原 `taskId` 改 `taskDocumentId`（或 `taskId+docId`）；(3) 补权限校验，非创建者 403；(4) 现状「标注者优先」静默跳过/移除兼任（`tasks.js:313-320,586-630`）改为显式 403/422 `FORBIDDEN_INDEPENDENCE`；(5) `/reset` 不再 `DELETE exports/adjudications`（`tasks.js:423-424`）且只允许 DRAFT/PENDING_ANNOTATION；(6) 「每任务至多 1 裁定者」（`tasks.js:303-306,567`）变为每文书至多 1（`adjudicator_slot`），是否允许多裁定人待核实 |
| `annotations.js` | GET/PUT `/tasks/:id/annotations`；POST `/tasks/:id/annotations/submit`；GET `/tasks/:id/final`、`/tasks/:id/review`（`annotations.js:29,99,177,265,331`） | 拆分改造 | `proposition-versions`：`GET/PUT /task-documents/:tdId/proposition-versions/current`、`POST …/finalize`；`relation-versions`：`GET/PUT …/relation-versions/current`、`POST …/submit`；`/final`→`GET …/result`（唯一集+快照）；`/review` 语义并入裁定工作台 | **破坏**：`taskId`→`tdId`；「标注提交」拆为「命题个人定版（FROZEN）」+「关系提交（SUBMITTED）」（D2）；`/review` 现状 `cutComparison.diffRatio=0, threshold=10` 硬编码占位（`annotations.js:391-414`）不再是裁定数据源；补成员/独立性校验（现状任意登录用户可读任意任务标注）；旧路径 Phase 1 返回 410+`Location`，Phase 3 删除 |
| `adjudications.js` | POST `/tasks/:id/adjudicate`（`adjudications.js:10-141`），一次调用含 `version/reject/relabel/expert` 模式 | **废弃+拆分** | `GET …/proposition-adjudication/workspace`、`PUT/POST …/proposition-adjudication/{draft,submit}`；`GET/PUT/POST …/relation-adjudication/{workspace,draft,submit}`；`POST …/expert-referrals`；`AdjudicationService` 系列 | **破坏（最大）**：旧接口一次生成命题+关系最终 `annotation_versions`（`finalVersion.js:122-399`）且把裁定人写成 `annotator_id`（`finalVersion.js:84-89,347-352`，混淆标注/裁定）；目标必须分两阶段、经唯一命题集、唯一关系集与快照；旧 `mode:'expert'` 实为占位重标（`adjudications.js:18-21,49`）拆入 `expert_referrals`/`adjudication_items`；**兼容**：Phase 1 旧路由仅适配映射为命题裁定草稿（不产生最终版），Phase 2 返回 410 `GONE_USE_RELATION_ADJUDICATION`，Phase 3 删除；`frontend/index.html` 单文件需同步改造 |
| `documents.js` | POST `/documents/parse`、`/documents/extract-reason`（`documents.js:20,53`；带 `taskId` 时写 `tasks` `documents.js:62-67`） | 改造 | `/documents/parse` 保留并返回 `textLengthUtf16`；`/documents/extract-reason` 写 `documents`（`documentId`）；新增数据池 `POST/GET /documents`（`DocumentService`+`creator`/`assertCanManageTask`） | **破坏**：extract-reason 的 `taskId`→`documentId`；补 `creatorRequired`（现状仅 `authRequired`）；索引在清洗后计算（§5.1） |
| `exports.js` | POST `/exports`（`exports.js:559-717`），仅 `authRequired`；要求 `tasks.adjudicated`；客户端 `positions` 覆盖布局（`exports.js:610-630`）；同名覆盖文件（`exports.js:645-652`）；`INSERT exports` | 改造 | `POST /tasks/:taskId/documents/:docId/exports`（保留 `POST /exports` 兼容壳，内部需 `taskDocumentId`+`snapshotId`）；`GET /exports?taskDocumentId=`；新增 PNG/JPG（渲染库待核实）；`ExportService` 只读 `export_snapshots` | **破坏**：请求字段 `taskId`（实为文书）→`taskDocumentId`；取消 `positions` 覆盖（改 422，布局须冻结前保存）；未裁定/无快照 409；权限从任意登录用户收紧为 `canExport`（否则 403）；`Idempotency-Key` 必填；文件路径加 `exportId` 前缀；旧 `exports` 行需迁移回填 `snapshot_id` |
| `teaching.js` | GET/POST `/teaching/practice`（`teaching.js:9,33`），仅 `authRequired`；GET 返回全部练习含 `standard_annotation_json`（`teaching.js:12-26`） | 保留+加固 | 同路径；`TeachingService`+`assertTeachingAccess`（`teaching_role`+`class_id`）；发布加幂等键；作答/比对/复评接口 F6 分期新增 | **破坏（安全修复）**：非教师 POST 403；学生仅见本班已发布练习且不返回标准答案（现状为数据泄露点，应先修）；`teaching_practices` 增 `class_id` 等（§4.2 末） |
| `admin.js` | GET `/admin/users`、`/admin/audit-logs`；PUT `/admin/users/:id/creator`；POST `/admin/users/:id/deactivate`（`admin.js:39,66,122,170`） | 保留+扩展 | 增加 `canExport` 授予/收回（`MEMBER_PERMISSION` 审计）、审计查询按 `event_type/task_id/trace_id` 过滤；`audit_logs` 只读 | 低破坏：`payload`→`before_json/after_json` 后旧前端展示需适配（视图层可兼容 `payload=after_json`） |
| **新增** | — | 新增 | `routes/guides.js`（指南版本/类型，`admin`）；`routes/taskDocuments.js`（任务-文书、成员）；`routes/relationAdjudication.js` 或并入 `adjudications.js`（工作台/草稿/提交/专家）；`routes/snapshots.js`（只读快照/布局保存）；对应 `services/`、`dao/`、`validators/` | 全部走 `/tasks/:taskId/documents/:docId/...` 命名空间；是否统一加 `/api/v1` 前缀待 R1 统一（待核实） |
---
## 8. 最薄弱假设与质询

### 8.1 本方案最薄弱的 3 条假设

1. **假设服务端可稳定重建/校验图示布局**（BR-56 的 `DiagramConsistencyChecker` 依赖 `diagram_layouts` 与服务端确定性布局）。现状布局坐标只存 `propositions.pos_x/pos_y`（`schema.sql:157-158`），拖拽后仅存浏览器并在导出时随 `positions` 上传（`exports.js:608-630`），服务端从未持久化布局；若前端布局算法与 `DiagramLayoutDao.findOrCompute` 不一致，`diagramHash`/孤立节点判定会误报，或校验退化为「只查节点数」。
2. **假设 MySQL 8.0.16+ 在部署环境可用**（CHECK 强制执行、生成列唯一索引、自引用复合 FK）。现状 `schema.sql:4` 写「MySQL 8.0+ / 5.7+」且 5.7 忽略 `CHECK`（`schema.sql:182`）；若实际为 5.7，`adjudication_items` 理由≥10 字、`task_document_members.adjudicator_slot` 等约束须全部降级为应用层校验，服务端强制力下降。
3. **假设 D2 下关系版本只引用唯一命题集、BR-84「待重映射/待重标」主线恒为零**。若 R1/R2 仍按用例 v1.0 的「个人定版命题→标注关系」或要求关系端点同时支持个人命题与唯一命题，则 `annotation_versions.unique_proposition_set_id` 必填 CHECK、`relation_endpoints` 单一目标模型需双轨改造，DDL 与「待重标」测试场景将大面积返工；且 `tasks.status` 由 8 态汇总「取最落后文书」的规则未在用例中定义（待核实）。

### 8.2 带编号质询问题

**对 R1（体系结构与模块划分）**

- **Q-R1-1（P0）**：你的「6 业务模块 + 公共 kernel」是否允许 `AdjudicationService` 作为 F4 供接口、DAO 下沉 `dao/`？`SnapshotService` 被 F4 提交（I-4）调用又被 `export` 复用，归 `export` 还是 kernel？若归 `export`，`adjudication → export` 是否与你画出的依赖方向矛盾？
- **Q-R1-2**：`RelationValidator` 被 F3（`annotation`）与 F4（`adjudication`）共用，`DiagramConsistencyChecker` 同时被 F3 图示与 F4 调用；放 `annotation` 还是共享领域层？若 `adjudication` 直接依赖 `annotation` 的校验对象，你定义的模块依赖方向是否仍成立？另外空关系且显式声明「无关系」时 BR-56「无孤立节点」是否豁免（本方案暂豁免）？
- **Q-R1-3**：现状图示由前端单文件渲染，服务端只在导出时拼 SVG（`exports.js:24-248`）。目标 `DiagramConsistencyChecker` 需要服务端可读的 `layout_json` 与确定性布局；你的模块划分里图示/布局属于公共 kernel、前端独占，还是新增 `diagram` 服务？若前端独占，BR-56 硬校验放在哪一层？

**对 R2（架构决策 / 对象职责与信息隐藏）**

- **Q-R2-1（P0）**：你的状态机是「任务 8 态」还是「每文书四阶段细化态」？D3 多文书下一份已裁定、另一份仍标注中时 `tasks.status` 取何值？谁负责 `tasks.status` 与 `task_documents.status` 双写/回滚（本方案用 `TaskStateDao.rollupStatus` 同事务推导，是否接受）？
- **Q-R2-2**：BR-50（同任务同文书不得既标又裁）放哪个对象？MySQL 8 跨表 CHECK 不可行；本方案用单表 `task_document_members` + `UNIQUE(task_document_id,user_id)` 结构禁止兼任，并把「一人一任务一裁定者」改为每文书至多 1 名（`adjudicator_slot`）。你接受合并 `task_assignees`/`task_adjudicators` 吗？文书是否允许多名裁定人？
- **Q-R2-3**：BR-39 判重键与 BR-83「端点引用版本内记录 ID」要求废弃 `relations.endpoints JSON`（`schema.sql:175`）改端点表；你的职责表里关系端点/判重键由谁维护？若 `Relation` 仍持有 JSON 数组，裁定后重映射（BR-84）与「只重校验涉及命题的关系」（BR-82）如何在不拆表时成立？

**对 R4（对象协作与验证）**

- **Q-R4-1（P0）**：验证场景是否覆盖并发幂等：同一 `Idempotency-Key` 并发两次提交关系裁定，只产生一个 `unique_relation_set`、一份 `export_snapshot`、一条成功审计，第二次返回 200 且 `data.replayed=true`、同一 `uniqueRelationSetId`？请写出用返回值+表行数断言「只写一次」的步骤。
- **Q-R4-2**：是否覆盖：裁定人即本文书标注人（403 `FORBIDDEN_INDEPENDENCE`）、非裁定人直访工作台（403）、唯一命题集未形成（409 `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`）、存在待重标/待回填（409 `CONFLICT_PENDING_ITEMS` 且 `blockingItems` 列出）、理由 <10 字（422 `VALIDATION_REASON_TOO_SHORT`）、图示不一致/无根成环（422 `VALIDATION_DIAGRAM_INCONSISTENT`/`VALIDATION_ROLE_GRAPH_INVALID`）？并说明以 `bizCode`+`audit_logs(result='DENIED')` 作为判定依据。
- **Q-R4-3**：并发与版本到达：换派后旧裁定人仍持页面、管理员并行操作时同时提交，如何用 `task_documents.version`/`adjudications.version` 复现 409 `CONFLICT_VERSION_STALE` 并断言无半成品快照？UC-11 6a 式「提交期间新关系版本到达」在 D2 下如何构造（关系版本只在 `RELATION_ANNOTATING` 产生，进入 `RELATION_ADJUDICATING` 应拒收迟到版本或新建轮次），你的场景是否与状态机一致？
- **Q-R4-4**：BR-56 场景依据哪个返回值判定「图示与关系集一致」？本方案 `DiagramCheckReport` 为 `consistent/propositionNodeCount/relationNodeCount/edgeCount/isolated/missingEdges/checks[{id,passed}]/diagramHash`，请确认你的编号步骤与断言字段对齐（尤其空关系显式声明时 `NO_ISOLATED` 是否跳过）。

### 8.3 待核实清单（不编造）

| 项 | 现状/依据 | 处理 |
|---|---|---|
| 部署 MySQL 是否 ≥8.0.16 | `schema.sql:4` 写 8.0+/5.7+ | 若 5.7 则 CHECK/生成列不可用（假设 2） |
| 每文书裁定人是否允许多名 | 现状每任务 1 名（`schema.sql:101`）；UC-11/12 只写「操作者具备 canAdjudicate」 | 暂按 1 名，`adjudicator_slot` 可一键放开 |
| 导出后能否再次导出 | UC-14 只写「仅已裁定可导出」、BR-65「重复导出复用快照」 | 暂允许 `ADJUDICATED/EXPORTED` 再导出，仅新增记录 |
| PNG/JPG 导出渲染实现 | 现状仅 JSON/Excel/SVG（`exports.js:564`） | 需 SVG→位图库（如 sharp/resvg），选型待核实 |
| `canExport` 存储位置 | 现状 `users.roles` JSON（`schema.sql:35`） | 可复用 `roles` 增 `exporter` 或新建授权表，待 R2/R1 |
| 10% 阈值/权重/匹配阈值 | 用户定「实现、参数 TBD」（TBD-02）；BR-34 比对对象在 D2 下需重述 | 默认 `(0.4,0.3,0.3)`、阈值 10、`θ=0.5`，可配置入库 |
| 多文书 `tasks.status` 汇总规则 | RID-F2-11 仅给 8 态；D3 要求每文书独立状态 | 暂定「取未终止文书最落后阶段」，待 R1/R2 确认 |
| 空关系声明时 BR-56「无孤立节点」是否豁免 | BR-56 与 UC-12 6b 并存 | 暂豁免，待用例维护者确认 |
