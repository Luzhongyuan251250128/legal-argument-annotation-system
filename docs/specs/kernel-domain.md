# kernel-domain 工作 spec（公共内核与共享领域规则）

> 修订记录（2026-12-28）：修正 PermissionGrant 字段数（9）、PENDING_REMAP 警告码（`WARN_PENDING_REMAP`）、freeze 失败码标注（【草案】）与 `frozen_by` 口径、键格式示例引用行号、`tasks.js` 行号、Node 运行环境表述；补 `charRange.test.js` 与注入工厂说明；统一单测命令与 qa 入口。
> 角色：`kernel-domain`（`.codebuddy/agents/kernel-domain.md`）。负责 `server/kernel/`、`server/domain/` 及对应单元测试；本轮只写本文件，不写实现、不改他人目录、不执行 git。
> 依据：设计文档 v1.1 `docs/requirements/.../设计文档/_debate/final_doc_text.txt`（下称"设计"，行号为该文件行号）；讨论稿 `round5_R3_定稿注册表.md`、`round5_R2_修补.md`（下称"R3 注册表""R2 修补"，仅作补充证据）；`用例/02`、`用例/03`、`用例/05`、`用例/06`、`需求/00_SRS决策记录.md`；DDL 见设计附录 B `:771-958` 与 `_gen/_ddl_check.sql`。
> 标注约定：**【冻结】**＝设计文档第 5/6 章或 DDL 逐字出现；**【草案】**＝仅讨论稿/伪代码出现、最终文档未逐字冻结；**【建议】**＝本 spec 提出的实现约定，需 lead/用户确认后才可写入契约。方法名、字段、bizCode、枚举一律不自行改写。

---

## 1. 角色与职责边界

### 1.1 归属（我改什么）
| 目录 | 内容 | 阶段 |
|---|---|---|
| `server/kernel/http/` | 统一信封 `send(res, ServiceResult, traceId)`、`errors.js`（bizCode→HTTP 唯一映射、DomainError、ServiceResult 构造、traceId 生成）、404/500 处理器工厂 | P1 |
| `server/kernel/tx/` | `withTransaction(fn)`、`IdempotencyStore.find/save`、幂等键格式校验、乐观锁辅助（`SELECT … FOR UPDATE` + version 比较）、`requestHash` 规范化 | P1 |
| `server/kernel/identity/` | `PermissionService`（账号级角色/`can_export`）、`TaskAccessPort` 端口声明（接口在 kernel，实现在 task 模块） | P2 |
| `server/kernel/audit/` | `AuditService.record / recordDeniedOutsideTx / recordOutsideTx`、`AuditRepo`（只 INSERT） | P2 |
| `server/kernel/snapshot/` | `SnapshotService.freeze / loadByUniqueRelationSet / findActiveByDocument`、`SnapshotRepo`（设计 3.3 `:166`、I-9 `:433`；归本目录，见 §6 待确认） | P3 |
| `server/domain/proposition/` | `OverlapPolicy`、`PropositionMappingPolicy`、`CharRange` | P1 |
| `server/domain/relation/` | `RelationValidator`、`RelationKeyPolicy` | P1 |
| `server/domain/diagram/` | `DiagramConsistencyChecker` + `deriveRoles` | P1 |
| `server/domain/granularity/` | `computePropositionGranularity`、`computeRelationStructureGranularity`（设计 6.8.4 `:614-629`） | P1（接线 P2/P4） |
| `tests/unit/kernel/*.test.js`、`tests/unit/domain/*.test.js` | 单测（文件布局与 qa-verify spec §5 一致；测试基础设施 `tests/package.json`、helpers 由 qa-verify 负责） | 随实现 |

### 1.2 与其他 agent 的接口
- **db-migration**：我依赖目标 DDL 落库后的 `idempotency_records`（`scope, scope_key, idem_key, request_hash, result_json`）、`export_snapshots`、`audit_logs`（`event_type/operator_id/operator_role/task_id/task_document_id/entity_type/entity_id/before_json/after_json/result/trace_id/ip`）、`users.can_export`；单元测试纯函数不连库，集成/TC 用 qa-verify 的测试库与夹具 A/A′/B/C。**风险协作项**：旧代码 `server/routes/admin.js:94,206`、`server/routes/tasks.js:446` 按旧列 `(user_id, action, entity_type, entity_id, payload)` 写 `audit_logs`，`admin.js:129-135` 仍按旧列查询；db-migration 切表前必须由 backend-modules 同步改造，否则旧路由 500（见 §6）。
- **backend-modules**：业务 service 构造 `ServiceResult<T>`、抛 `DomainError`、调用 `withTransaction(fn)` / `IdempotencyStore` / `PermissionService` / `AuditService` / `SnapshotService` 与 `server/domain/*`；task 模块实现 `TaskAccessPort` 并注入 `PermissionService`；annotation/adjudication 只在 service 调 `RelationValidator.validate` 与 `DiagramConsistencyChecker.check`（F3 `stage:'F3'`、F4 `stage:'F4'`），不得复制规则；`server/modules/adjudication/api` 负责 `send(res, result, req.traceId)`；app.js 接入 kernel/http 的 404/500 与 traceId 中间件；P2 起旧 `POST /tasks/:id/adjudicate` 410、P3 删除 `server/utils/finalVersion.js`（设计 ADR-08 `:285-292`）。
- **frontend-dev**：消费 `{code, bizCode, message, data, traceId}`（成功 `code:0`；失败 `code`＝HTTP 状态）；拆分粒度差异度提示 `GranularityReport`/`HINT_GRANULARITY_DIVERGENCE`。
- **qa-verify**：L1 单测由我写（`tests/unit/domain/`、`tests/unit/kernel/`），L2–L3 集成/E2E 由 qa-verify 主导，我配合修内核/领域缺陷；框架统一 `node:test`。

---

## 2. 现状盘点（只读核对，行号＝现有仓库实际行号）

| 现有文件 | 现状 | 处置 |
|---|---|---|
| `server/utils/response.js:1-13` | `ok(res,data,message)`→`{code:0,message,data}`；`fail(res,message,status=200,code=1)` 默认 HTTP 200；`unauthorized` 固定 `code:401`；无 `bizCode`、无 `traceId` | **废弃**：目标"唯一错误码出口，替代现有 utils/response.js 的 fail() 默认 200 路径"（设计 `:168`，ADR-06 `:269-274`）。过渡期允许旧路由继续引用，新代码禁用；P3 随旧路由清理后删除（【建议】） |
| `server/middleware/auth.js:5-11` | `signToken(user)` JWT `{uid, username}`，`JWT_SECRET`，`expiresIn` | **保留**（认证层，不属 kernel/identity 的授权判定）；由 auth 模块继续使用 |
| `server/middleware/auth.js:13-31` | `authRequired`：验签→查 `users.status`→`req.user={id,username}`；失败统一 `unauthorized`（无 `AUTH_REQUIRED/AUTH_EXPIRED/ACCOUNT_DISABLED` 区分） | **迁移**：认证逻辑保留；失败响应改经 kernel/http 输出 `401 + AUTH_REQUIRED / AUTH_EXPIRED / ACCOUNT_DISABLED`（表 6-8 `:507`）；`req.user` 可保留，【建议】增加 `req.traceId`（由 kernel/http 中间件生成） |
| `server/middleware/auth.js:33-61` | `creatorRequired`：每次查 `users.roles` 含 `creator`/`admin`，否则 `fail(...,403,403)` | **废弃**：由 `PermissionService.assertCanCreateTask/assertCanManageTask` 替代（403 `FORBIDDEN_NOT_CREATOR`） |
| `server/utils/finalVersion.js:1-401` | 旧"一次裁定合并最终版本"：`normalizeText`(L5-9)、`parseRelationValue`(L22-36，仅 `S/A/M/J/I(p数字)`)、`formatExpression`(L38-42)、`loadVersionData`/`copyVersion`(L44-117)、`buildFinalVersion`(L122-399，写 `annotation_versions/propositions/relations`)；**无重叠校验、无判重键、无端点表、裁定人充当 annotator_id** | **废弃**（ADR-08；设计表 3-5 `:209`）：不在 kernel/domain 移植其逻辑；P2 旧路由 410，P3 删除 |
| `server/utils/extract.js:1-211` | 裁判理由区间关键词提取（`extractReason`/`matchReasonSection`） | **不属本角色**：保留，由 task/documents 模块沿用（`documents.reason_start/reason_end` 与 `text_length_utf16` 交付 P2 使用） |
| `server/db.js:1-16` | mysql2 连接池（10 连接、`charset utf8mb4`、`timezone 'Z'`） | **保留**；kernel/tx 通过注入 pool 使用（【建议】工厂绑定，见 §6） |
| `server/app.js:32,63` | `/exports` 静态目录先于认证挂载；`:67-75` 404/500 用旧 `fail()` | 不属本目录；由 backend-modules 移除静态目录并接入 kernel/http 处理器（ADR-06 `:273`） |
| `server/routes/*.js`（10 文件 2898 行） | 路由直写 SQL；`annotations.js:99-174` 先 DELETE 再重插，无重叠/区间/原句校验；`adjudications.js:10-141` 仅 `authRequired`；`tasks.js:316` 注释"标注者优先"静默跳过、`:607-611` 改派时 `DELETE FROM annotation_versions`；无幂等、无审计（仅 3 处旧式 `audit_logs`） | 只读核对，不修改；P2–P3 由 backend-modules 按模块替换 |
| `server/package.json:14-29` | 无 test 脚本（仅 start/dev）、无 TypeScript、无 jest/vitest、无 engines 约束；CommonJS（实测运行 Node v24.18.0） | 单测用内置 `node:test`（零依赖）；不向 `server/package.json` 新增运行时依赖（§5） |

---

## 3. 目标模块与文件清单（冻结契约 + 建议）

### 3.1 `server/kernel/http/`（P1）
- **【冻结】响应信封**（设计 `:401`）：`{code, bizCode, message, data, traceId}`；成功一律 HTTP 200 + `code:0` + `bizCode:'OK'`（重放时 `data.replayed:true`）；失败 `code`＝HTTP 状态码；500 `INTERNAL_ERROR` 且 `traceId` 必回填。
- **【冻结】`send(res, ServiceResult, traceId)`**（设计 `:168`）：按 `ServiceResult` 映射信封与 HTTP 状态。
- **【草案】`ServiceResult<T>`**（R3 注册表 §2.5；最终文档 `:406` 仅规定"返回 ServiceResult<T>"，字段需冻结）：成功 `{ok:true; code:0; bizCode:'OK'; message:string; data:T; traceId:string}`；失败 `{ok:false; httpStatus:number; code:number; bizCode:string; message:string; data:object|null; traceId:string}`。
- **【草案】`DomainError(status, bizCode, data?)`**（伪代码 6-1 `:529,535,541-560` 用法；类定义/字段未在设计正文给出）：携带 HTTP 状态、bizCode、可选 `data`（如 `{blockingItems}`、`ValidationReport`、`DiagramCheckReport`、`{issues}`），由 `withTransaction` 回滚、service 捕获转失败 `ServiceResult` 或由 api 层 `send`。
- **【冻结】`errors.js` bizCode→HTTP 唯一映射**（设计 `:402`、`:507` 表 6-8 总表）。完整冻结清单：
  - 401：`AUTH_REQUIRED`、`AUTH_EXPIRED`、`ACCOUNT_DISABLED`
  - 403：`FORBIDDEN_NOT_MEMBER`、`FORBIDDEN_NOT_ADJUDICATOR`、`FORBIDDEN_INDEPENDENCE`、`FORBIDDEN_NOT_ANNOTATOR`、`FORBIDDEN_NOT_CREATOR`、`FORBIDDEN_CANNOT_EXPORT`、`FORBIDDEN_NOT_GUIDE_ADMIN`
  - 404：`NOT_FOUND_TASK`、`NOT_FOUND_TASK_DOCUMENT`、`NOT_FOUND_EXPORT`、`NOT_FOUND_SNAPSHOT`、`NOT_FOUND_UNIQUE_SET`
  - 409：`CONFLICT_STATE_NOT_RELATION_ADJUDICATING`、`CONFLICT_STATE_NOT_PROPOSITION_ADJUDICATING`、`CONFLICT_STATE_DOCUMENT_LOCKED`、`CONFLICT_STATE_TRANSITION_NOT_ALLOWED`、`CONFLICT_DRAFT_NOT_FOUND`、`CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`、`CONFLICT_PENDING_ITEMS`、`CONFLICT_VERSION_STALE`、`CONFLICT_NEW_VERSION_ARRIVED`、`CONFLICT_IDEMPOTENCY_KEY_REUSED`、`CONFLICT_EXPORT_TASK_NOT_READY`、`CONFLICT_RESULT_NOT_AVAILABLE`、`CONFLICT_EXPERT_REFERRAL_DISABLED`、`CONFLICT_REFERRAL_STATE`、`CONFLICT_OWNER_LOCKED`、`CONFLICT_DOCUMENT_HASH_EXISTS`、`CONFLICT_GUIDELINE_VERSION_EXISTS`
  - 410：`GONE_USE_PHASED_ADJUDICATION`、`GONE_USE_TASK_EXPORT_API`、`GONE_LABELS_MANAGED_BY_GUIDE`、`GONE_TASK_LEVEL_ASSIGNMENT`
  - 422：`VALIDATION_IDEMPOTENCY_KEY_REQUIRED`、`VALIDATION_REQUIRED_FIELD_MISSING`、`VALIDATION_ITEMS_INCOMPLETE`、`VALIDATION_REASON_TOO_SHORT`、`VALIDATION_ACTION_NOT_ALLOWED`、`VALIDATION_TARGET_UNKNOWN`、`VALIDATION_EMPTY_RELATION_NOT_DECLARED`、`VALIDATION_RELATION_TYPE_NOT_ALLOWED`、`VALIDATION_ARITY_INVALID`、`VALIDATION_NESTING_INCONSISTENT`、`VALIDATION_ENDPOINT_INVALID`、`VALIDATION_DUPLICATE_RELATION_KEY`、`VALIDATION_JM_AMBIGUOUS`、`VALIDATION_DIAGRAM_INCONSISTENT`、`VALIDATION_ROLE_GRAPH_INVALID`、`VALIDATION_OVERLAP`、`VALIDATION_OUT_OF_RANGE`、`VALIDATION_NOT_VERBATIM`、`VALIDATION_ELEMENT_TYPE_NOT_ALLOWED`、`VALIDATION_TYPE_MISSING`、`VALIDATION_PROPOSITION_NOT_FOUND`、`VALIDATION_UNSUPPORTED_FORMAT`
  - 500：`INTERNAL_ERROR`
- **【建议】**`errors.js` 另导出 `ServiceResult.ok(data, traceId?)` / `ServiceResult.fail(httpStatus, bizCode, message?, data?, traceId?)` 辅助与 `httpStatusOf(bizCode)`（未知 bizCode 直接抛编程错误，测试表驱动校验全表）；traceId 生成 `newTraceId()` 取 32 位十六进制（对齐 `audit_logs.trace_id CHAR(32)`，如 `crypto.randomUUID().replace(/-/g,'')`），由 app 中间件写入 `req.traceId` 并回传响应头 `X-Trace-Id`（名称与来源头待确认）。

### 3.2 `server/kernel/tx/`（P1）
- **【冻结】`withTransaction(fn)`**（设计 `:167`、`:404`）：回调收到 tx（mysql2 连接）；回调抛错或返回 `!ok` 一律 ROLLBACK，否则 COMMIT；连接必须在 `finally` 释放；repo 只接收 tx、不 commit/rollback、不返回业务码（`:406`）。
- **【冻结】`IdempotencyStore.find(tx, {scope, scopeKey, idemKey}) → Promise<IdempotencyRecord|null>`；`save(tx, {scope, scopeKey, idemKey, requestHash, resultJson}) → Promise<void>`**（设计 `:167`、`:482`、`:608`）。`save` 唯一键冲突时回读并按同/异 hash 处理；仅 INSERT/SELECT。
  - **【冻结】scope 取值**（附录 B DDL 注释 `:945`）：`RELATION_ADJUDICATION`、`PROPOSITION_ADJUDICATION`、`RELATION_VERSION_SUBMIT`、`EXPORT`、`PROPOSITION_FINALIZE`、`GUIDE_PUBLISH`、`PRACTICE_PUBLISH`；`scope_key` 为 `taskDocumentId/taskId/guidelineVersionId` 字符串（伪代码 6-1 用 `scopeKey: String(td.id)`；其余 scope 的对应键【建议】`EXPORT→String(taskId)`、`PROPOSITION_ADJUDICATION/RELATION_VERSION_SUBMIT/PROPOSITION_FINALIZE→String(taskDocumentId)`、`GUIDE_PUBLISH→String(guidelineVersionId)`、`PRACTICE_PUBLISH→String(practiceId)`，待确认）。
  - **【冻结】幂等语义**（设计 `:403`、`:537-543`）：同 key 同 hash → HTTP 200、返回首次 `result_json` 且 `replayed:true`（即使任务已裁定）；同 key 异 hash → 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；失败整体回滚不写记录；`IdempotencyStore.find` 必须在状态/版本守卫之前（判序 `:405`）。
  - **【冻结】`Idempotency-Key` 格式**：必填、≤64 字符，缺失/超长 → 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`（`:403`）。判定函数名未冻结，【建议】`assertIdempotencyKey(value)`（返回 void 或抛 `DomainError(422,'VALIDATION_IDEMPOTENCY_KEY_REQUIRED')`）。
  - **【冻结】`request_hash` 为 `CHAR(64)`（sha256）**；组成两种表述不一致（伪代码 `:537`：`sha256(canonical({operatorId, taskId, documentId, cmd}))`；DDL 注释：`sha256(canonical(server-derived operatorId + route + body))`）→ 见 §6，暂按伪代码 6-1 实现并封在 `requestHash({operatorId, taskId, documentId, cmd})` 单点，canonical JSON（键排序、无空白）为【建议】。
- **【冻结】乐观锁**：`task_documents.version`、`adjudications.version`、`relations.version`；先 `SELECT … FOR UPDATE` 再比较并自增；失配统一 409 `CONFLICT_VERSION_STALE`；`basedOnVersionIds` 指纹失配 → 409 `CONFLICT_NEW_VERSION_ARRIVED`（`:404`、`:609`）。【建议】提供 `assertVersion(field, expected, current)` 抛 `DomainError(409,'CONFLICT_VERSION_STALE',{expected,current,field})`（字段形状取自 TC-UC12-14b `:687` 的 `data{expected,current,field}`）。
- **【建议】注入方式**：因冻结签名无 pool 参数且角色定义要求"kernel 通过依赖注入使用连接与事务"，导出工厂 `createTxKernel(pool)`，其实例方法名保持 `withTransaction(fn)`、`idempotencyStore.find/save`（`index.js` 只导出工厂与类型 JSDoc）。

### 3.3 `server/kernel/identity/`（P2）
- **【冻结】I-1 `PermissionService.assertCanAdjudicate(input)`**（设计 `:425`）：
  - `input: {userId:number; taskId:number; documentId:number; stage:'PROPOSITION'|'RELATION'; action?:'OPEN'|'SAVE_DRAFT'|'SUBMIT'|'REVISE_PROPOSITION_SET'; inTx?:boolean}`
  - 返回 `Promise<ServiceResult<PermissionGrant>>`；成功 `PermissionGrant{userId, taskId, documentId, taskDocumentId, role:'ADJUDICATOR', docState, docVersion, taskStatus, roundNo}`
  - 失败：401 `AUTH_*`；403 `FORBIDDEN_NOT_MEMBER` / `FORBIDDEN_NOT_ADJUDICATOR` / `FORBIDDEN_INDEPENDENCE`；404 `NOT_FOUND_TASK_DOCUMENT`
  - 读 `users`（`roles` 含 `adjudicator`、`status=1`）+ 经构造注入的 `TaskAccessPort.check` 读 `task_documents/task_document_members`；kernel 不直读业务表；只读；写事务内 `inTx:true` 复检（`:601-602`、`:603`）
- **【冻结·仅名称】**其余方法（设计 3.3 `:164`、6.8.1 `:601`）：`assertCanAnnotate`、`assertCanManageTask`、`assertCanExport`（`users.can_export=1` 或任务创建者；失败 403 `FORBIDDEN_CANNOT_EXPORT`，`:418`）、`assertGuideAdmin`（仅 `admin`，失败 403 `FORBIDDEN_NOT_GUIDE_ADMIN`，`:420`）、`assertTaskMember`、`assertCanCreateTask`。参数/返回/失败码未给出 → 【建议】统一 `({userId, taskId?, documentId?, ...}) → Promise<ServiceResult<...>>`，`assertCanAnnotate` 失败 `FORBIDDEN_NOT_ANNOTATOR`（TC/`:443` 同码）、`assertCanCreateTask/assertCanManageTask` 失败 `FORBIDDEN_NOT_CREATOR`（`:449`）、`assertTaskMember` 失败 `FORBIDDEN_NOT_MEMBER`；待确认（§6）。
- **【冻结】`TaskAccessPort` 端口**（声明在 kernel/identity，实现在 task 模块，设计 `:454`、`:602`）：
  - `check(userId:number, taskDocumentId:number, action: AccessAction) → Promise<AccessDecision>`
  - `AccessAction = 'OPEN'|'SAVE_DRAFT'|'SUBMIT'|'REVISE_PROPOSITION_SET'|'ANNOTATE'|'MANAGE'|'EXPORT'|'VIEW'`
  - `AccessDecision = {allowed, reason?, conflictRole?, docState, docVersion, roundNo}`
  - **【草案】`reason` 枚举**（R3 注册表 §2.4；TC 断言值）：`'NOT_MEMBER'|'NOT_ADJUDICATOR'|'NOT_ANNOTATOR'|'INDEPENDENCE'|'NOT_CREATOR'`
  - 判定规则：非成员→`FORBIDDEN_NOT_MEMBER`；无 `adjudicator` 角色或成员角色非 `ADJUDICATOR`→`FORBIDDEN_NOT_ADJUDICATOR`；对本文书曾/正任 `ANNOTATOR`（`conflictRole:'ANNOTATOR'`）→`FORBIDDEN_INDEPENDENCE`（TC-UC12-07a/07b/08 `:677-679`、BR-50）。
- **【建议】**注入工厂 `createPermissionService({pool, taskAccessPort})`（`pool` 供读 `users`，`taskAccessPort` 为 task 模块注入的端口实现）。
- **【缺口】**`check` 以 `taskDocumentId` 为键，而 `assertCanAdjudicate` 入参是 `(taskId, documentId)`；`taskId+documentId → taskDocumentId` 的解析方与端口未定义（`AccessDecision` 不含 `taskDocumentId`，`PermissionGrant` 却需要）→ §6 待裁决。

### 3.4 `server/kernel/audit/`（P2）
- **【冻结】I-10**（设计 `:434`、6.8.2 `:605-606`）：
  - `AuditService.record(tx, event): Promise<{auditId:number}>`（成功事件与业务同事务；DB 异常随事务回滚 → 500 `INTERNAL_ERROR`，不吞异常）
  - `AuditService.recordDeniedOutsideTx(pool, event): Promise<void>`（401/403 拒绝、409 状态/版本/幂等异 hash 等 DENIED、422/500 失败）
  - `AuditService.recordOutsideTx(pool, event): Promise<void>`（只读查阅 `RESULT_VIEW` 等）
  - `AuditEvent: {eventType: AuditEventType; action: string; operatorId: number|null; operatorRole?: string; taskId?: number; taskDocumentId?: number; entityType: string; entityId?: number; before?: object|null; after?: object|null; result: 'SUCCESS'|'FAILED'|'DENIED'|'REJECTED'; traceId: string; ip?: string}`
  - `AuditEventType`（**【冻结】9 类 + `ACCESS_DENIED`，DDL ENUM `:941` 同）**：`GUIDELINE`、`MEMBER_PERMISSION`、`TASK_TERMINATE`、`PROPOSITION_FINALIZE`、`PROPOSITION_ADJUDICATION`、`RELATION_ADJUDICATION`、`EXPERT_BACKFILL`、`EXPORT`、`RESULT_VIEW`、`ACCESS_DENIED`
  - `result` 语义（`:434`、`:606`）：`SUCCESS` 业务成功；`REJECTED` 仅业务阻断 409 `CONFLICT_PENDING_ITEMS`；`FAILED` 422/500；`DENIED` 401/403 及其他 409（状态/版本/草稿缺失/未形成/幂等异 hash）
  - 事件选择（伪代码 6-1 `:588-597`）：401/403 → `ACCESS_DENIED`；其余业务拒绝/失败记对应业务事件；`RESULT_VIEW`（导出下载/只读查阅）走 `recordOutsideTx`
  - `AuditRepo`（`:484`）：`append(tx, row) → {auditId}`、`appendDetached(conn, row)`；只 INSERT，应用账号无 UPDATE/DELETE；列映射 `operatorId→operator_id`、`taskDocumentId→task_document_id`、`before→before_json`、`after→after_json`、`traceId→trace_id`、`operatorRole→operator_role`、`result→result`、`eventType→event_type`、`action→action`、`entityType/entityId`、`taskId→task_id`、`ip→ip`
- **【建议】**`recordDeniedOutsideTx/recordOutsideTx` 内部失败仅写运行日志与告警、不阻塞主响应（R3 注册表 I-10；最终文档未写）；`action` 字符串由调用方传入，不硬编码（设计/R3 已出现示例：`relation.adjudication.submit`、`relation.adjudication.rejected`、`access.denied`、`relation.adjudication.revise-propositions`）；注入工厂 `createAuditService({pool})`（`record(tx, event)` 仍用调用方 tx）。
- **【待确认】**`AuditEvent.traceId` 为必填 `string`，但 `audit_logs.trace_id` 可空 `CHAR(32)`，且伪代码 6-1 的 `record` 调用未传 `traceId`、`ip`；实现须由调用方补齐或 kernel 从上下文兜底（§6）。

### 3.5 `server/kernel/snapshot/`（P3）
- **【冻结】I-9**（设计 `:433`、`:610`）：
  - `freeze(tx, source: SnapshotSource) → Promise<SnapshotVO>`（仅 INSERT；`UNIQUE(unique_relation_set_id)` 幂等 `reused:true`；【草案】`SnapshotSource` 不存在/无唯一集时抛 `DomainError`：最终 I-9 仅写"由调用方处理"，R3 注册表写 409、表 6-8 归 404 `NOT_FOUND_UNIQUE_SET`，冲突见 §6）
  - `loadByUniqueRelationSet(conn, uniqueRelationSetId) → Promise<SnapshotVO|null>`；`findActiveByDocument(conn, taskDocumentId) → Promise<SnapshotVO|null>`
  - `SnapshotVO{snapshotId, taskId, taskDocumentId, uniquePropositionSetId, uniqueRelationSetId, guidelineVersionId, contentHash, frozenAt, snapshotJson, reused}`
  - `SnapshotSource={taskId; taskDocumentId; guidelineVersionId; uniquePropositionSetId; uniqueRelationSetId; snapshotJson; contentHash; diagramHash}`（由 `AnnotationResultPort.buildFinalSnapshotSource` 装配，不属本角色）
  - `SnapshotRepo`（`:483`）：`insert(tx, row) → {id}`、`findByUniqueRelationSet(conn, id)`、`findActiveByDocument(conn, taskDocumentId)`；表列 `id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id, guideline_version_id, snapshot_json, content_hash, frozen_by, frozen_at`（DDL `:916-918`）；`frozen_by` NOT NULL 而 `freeze(tx, source)` 无 operatorId 参数（【建议】`frozen_by = source.frozenBy`，由 `buildFinalSnapshotSource` 按 operatorId 填入并随 source 传入，与 R3 SnapshotSource 一致；待确认）；`diagramHash` 无独立列，进 `snapshot_json` 与 `content_hash` 输入（【建议】）。
- **【建议】**注入工厂 `createSnapshotService({pool})`（`freeze` 用调用方 tx，`loadByUniqueRelationSet/findActiveByDocument` 用传入 conn）。

### 3.6 `server/domain/proposition/`（P1，纯函数、无 I/O）
- **【冻结】OverlapPolicy**（设计 3.3 `:171`、5.4.1 `:351-355`）：BR-23 重叠（端点相接不算重叠）、BR-21 仅限裁判理由区间、BR-22 只截取不改写；被 F3 保存/定版、F4 命题裁定、F6 教学共用。
  - 聚合方法名（由 annotation `PropositionSet` 委托，但规则本体在 domain）：`checkCandidate(candidate: PropositionCandidate, doc: TaskDocumentContext): ConflictResult`；`assertValidForLock(props: Proposition[], doc: TaskDocumentContext)`
  - `ConflictResult{ok, conflictPropCodes, reason, range}`（`:354`）；失败码（`:354`）：`VALIDATION_OVERLAP`、`VALIDATION_OUT_OF_RANGE`、`VALIDATION_NOT_VERBATIM`（F3、F4 均硬约束 422）
  - **【建议】判定口径**：区间为 UTF-16 闭开 `[start,end)`；重叠 ⇔ `a.start < b.end && b.start < a.end`（相接 `a.end === b.start` 不重叠）；区间须满足 `reason_start ≤ start < end ≤ reason_end` 且 `0 ≤ start < end ≤ text_length_utf16`；原句校验 `source_text.slice(start, end) === text`（严格逐码元相等）；`ConflictResult` 失败时 `reason` 取对应 bizCode、`range` 给出冲突区间、`conflictPropCodes` 给出冲突命题 code 列表。**【草案】**`OverlapPolicy.isOverlapping(a: CharRange, b: CharRange): boolean`、`OverlapPolicy.conflicts(candidate: CharRange, existing: CharRange[]): number[]`（R2 修补 §3.1）
  - **【缺口】**`PropositionCandidate`/`TaskDocumentContext`/`Proposition` 字段未定义（§6）；【建议】`PropositionCandidate={start,end,text,primaryTypeId?,secondaryTypeId?,propCode?}`、`TaskDocumentContext={sourceText,reasonStart,reasonEnd,textLengthUtf16,guidelineVersionId?}`、`Proposition={propCode,text,start,end,primaryTypeId?,secondaryTypeId?}`
- **【冻结·仅名称】`PropositionMappingPolicy.mapBySpan` / `recheckAfterRevision`**（设计 `:171`、`:329`、`:376`；BR-84）：
  - **【草案】签名**（R2 修补 §3.3）：`mapBySpan(personal: PropositionRef[], unique: UniquePropositionRef[]): MappingResult[]`；`recheckAfterRevision(oldUnique, newUnique, mappings): MappingResult[]`；输出 `{personalId, uniqueId|null, status:'MAPPED'|'PENDING_REMAP'}`；`PENDING_REMAP` 只进 `WorkspaceWarning`（`code:'WARN_PENDING_REMAP'`，表 6-4b `:475`），**不阻断**；映射算法细节（区间 IoU/完全相等/包含）未冻结 → §6
- **【冻结】`CharRange` 工具（UTF-16 码元）**（设计 `:171`、`1.3` 术语 `:97`、6.8.4 `:612`）：与 JS 字符串索引一致；禁止 SQL `CHAR_LENGTH/SUBSTRING` 算索引（DB 约束由 db-migration 保证）。成员名未冻结 → 【建议】`charRange.length(str)`、`isValidRange(range, textLength)`、`overlaps(a,b)`、`slice(text,range)`（纯函数，测试覆盖代理对/emoji）。

### 3.7 `server/domain/relation/`（P1，纯函数、无 I/O）
- **【冻结】I-6 `RelationValidator.validate(input)`**（设计 `:430`、`:331`、5.4.2 `:358-366`）：
  - `input: {relations: RelationGraph[]; propositions: PropRef[]; guideline: GuidelineTypesDTO; stage: 'F3'|'F4'; mode: 'SAVE'|'SUBMIT'; options?: {maxDepth?: number}}`
  - 返回 `ValidationReport{ok: boolean; issues: ValidationIssue[]; warnings: ValidationIssue[]; normalizedRelations: NormalizedRelation[]}`；成功 `{ok:true, issues:[], warnings, normalizedRelations:[{…relation, dedupKey}]}`
  - `ValidationIssue = {bizCode: string; path?: string; targetKey?: string; detail?: string; itemKey?: string; field?: string; minLength?: number; actualLength?: number}`（表 6-4b `:470`；R3 示例里的 `.code` 为旧写法，以 `bizCode` 为准）
  - 分级：`stage:'F3'` 结构错 `ok=false`（类型/元数/嵌套/端点/重复键），J/M 仅进 `warnings`；`stage:'F4'` 全部问题进 `issues`（映射 422）
  - 失败码（全部冻结）：`VALIDATION_RELATION_TYPE_NOT_ALLOWED`、`VALIDATION_ARITY_INVALID`、`VALIDATION_NESTING_INCONSISTENT`、`VALIDATION_ENDPOINT_INVALID`、`VALIDATION_DUPLICATE_RELATION_KEY`、`VALIDATION_JM_AMBIGUOUS`
  - 边界（`:430`）：**不检查**条目完整/理由/空关系/图示/角色（分别归 `AdjudicationService.validateItems` 与 `DiagramConsistencyChecker`）
  - 另暴露（【冻结】名称，`:430`、5.4.2 `:361`）：`computeKey`、`detectDuplicates`、`detectJmConflicts`、`validateNestingAndLogic`、`validateType`；**`RelationKeyPolicy`**（`:172`、`:361`）：S/A 有序源+目标+类型；J/M/I 元数+无序端点集+类型；`dedup_key` 与 `targetKey` 同构
  - **【草案】子函数签名**（R2 修补 §4、R3 注册表）：`computeKey(typeCode: string, endpoints: EndpointRef[], guideline: GuidelineTypesDTO): string`；`RelationKeyPolicy.keyOf(typeCode, endpoints, guideline)`；`detectDuplicates(relations: RelationGraph[]): Conflict[]`；`detectJmConflicts(relations: RelationGraph[]): Conflict[]`；`validateNestingAndLogic(input): ValidationReport`；`validateType(...)`（参数未列全）
  - **【冻结】键格式**（DDL 注释 `:858`；`A|p3|r1` 见 TC `:681,689`；`J|p2|p4|p5`/`M|p2|p4|p5` 由 TC-UC12-09 `:680` 的 J/M(p2,p4,p5) 按格式派生）：`type + '|' + 端点 ref`；命题用 `prop_code`（如 `p1`），嵌套关系用 `rel_code`（如 `r1`）；S/A 有序，J/M/I 端点排序；示例 `S|p1|p2`、`A|p3|r1`、`J|p2|p4|p5`、`M|p2|p4|p5`
  - **【冻结】规则要点**：关系类型仅 `S/A/M/J/I`（BR-36）；元数/有序性来自 `GuidelineTypesDTO.relationTypes{code,name,minArity,maxArity,ordered}`（`:456`；基线夹具 S/A 2 元有序、J/M/I ≥2 无序）；端点必须是基线命题（`VALIDATION_ENDPOINT_INVALID`；`relation_endpoints` 的 DB 外键由 db-migration 兜底）；支持多层嵌套、关系节点作端点、禁止自引用/环（BR-37）；嵌套深度上限 `options.maxDepth`，默认 5（`:363`）；I 以无序命题对为键并携带"片段对多重集"（BR-39③，`用例/02:65`）；J/M 不由端点类型自动判定，同一端点集同时存在 J 与 M → `VALIDATION_JM_AMBIGUOUS`（F3 提示、F4 阻断；BR-39⑤ `用例/02:65`、TC-UC12-09 `:680`）
  - **【建议】**同一集合内 `S` 与 `A` 端点顺序不同视为不同键（`S|p1|p2 ≠ S|p2|p1`）；`dedup_key` 在个人关系版本内唯一由 `relations.active_dedup_key` 唯一索引兜底（`:491`、`:858`）；`RelationGraph{relCode?, typeCode:'S'|'A'|'M'|'J'|'I', endpoints: EndpointRef[], expression?}`、`EndpointRef{kind:'PROPOSITION'|'RELATION', ref:string}`（表 6-4b `:475`）

### 3.8 `server/domain/diagram/`（P1，纯函数、无 I/O）
- **【冻结】I-7 `DiagramConsistencyChecker.check(input)`**（设计 `:431`、`:497-506`）：
  - `input: {propositions: UniquePropositionRef[]; relations: RelationGraph[]; layout: DiagramLayoutDTO|null; stage: 'F3'|'F4'; declareNoRelation: boolean; noRelationReason?: string}`
  - 返回 `DiagramCheckReport{consistent, propositionNodeCount, relationNodeCount, edgeCount, layoutPropNodeCount, layoutRelNodeCount, isolated[], missingEdges[], dangling[], roleGraph, checks[], failedChecks[], diagramHash, bizCode}`（`:505`）
  - `checks[].id`（6 个冻结 id，`:499-504`、R3 注册表 §3.2）：`BR-56.PROP_NODE_COUNT`（命题图元数=命题数，恒校验）、`BR-56.REL_NODE_COUNT`（关系图元数=关系条数，嵌套关系独立计数）、`BR-56.EDGE_MATCH`（`edgeCount === Σ relation.endpoints.length`，无 missingEdges/dangling）、`BR-56.NO_ISOLATED`（非空关系时无不达命题，`isolated[]`）、`BR-87.ROLE_GRAPH`（角色图唯一根无环：`roots.length === 1 && cycles.length === 0`）、`BR-56.EMPTY_DECLARATION`（仅空关系时）
  - 显式空关系：`relations.length === 0` 时必须 `declareNoRelation=true` 且 `noRelationReason` 去空白 ≥10 字，否则 422 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`；通过时豁免 `NO_ISOLATED` 与 `BR-87.ROLE_GRAPH`（仍校验命题图元数；R3 表述"仍校验前三"→ §6 小不一致）
  - `bizCode` 唯一出口与优先级（`:506`）：① 空关系未声明 → `VALIDATION_EMPTY_RELATION_NOT_DECLARED`；② 否则仅 `BR-87.ROLE_GRAPH` 失败 → `VALIDATION_ROLE_GRAPH_INVALID`；③ 否则 → `VALIDATION_DIAGRAM_INCONSISTENT`；全通过 `null`
  - `consistent`：`checks` 全部 `passed!=false`（`skipped=true` 视为通过）；`failedChecks = checks.filter(!passed && !skipped).map(id)`
  - `diagramHash = sha256(canonical({propositionNodeCount, relationNodeCount, edges, layoutNodeCoords, roleGraph.roots}))`（`:505`）
  - `stage:'F3'` 把失败降级为 `WorkspaceWarning`、不阻断保存；`stage:'F4'` 硬阻断 422
  - **【冻结】`deriveRoles(input{relations: RelationGraph[]}) → RoleReport{roles: Record<string,'CONCLUSION'|'PREMISE'|'SUB_CONCLUSION'|'UNDETERMINED'>; roots: string[]; cycles: string[][]}`**（`:431`、`:504`、R3 注册表 §3.2 `:227`）；BR-87 语义（`用例/02:87`）：结论＝最外层被支持端，前提＝仅作支撑端的原子命题，子结论＝既被支持又支撑他者，`I` 只合并节点不改角色；只取已标定（ACTIVE）关系，`PENDING_RELABEL` 关系所连命题角色标 `UNDETERMINED`（【建议】`PENDING_TIE` 同理，见 §6）；无根/多根/成环 F3 提示、F4 阻断
  - **【缺口】**完整角色推导算法未冻结（S/A 边方向、"根"的定义、A/J/M 复合关系如何传播、嵌套关系节点是否参与角色图）→ §6 待裁决；【建议】默认实现：以命题为顶点，`S(src→dst)` 表示 src 支持 dst、`A(src→dst)` 表示 src 反对 dst；被 S 指向且不再 S 指向他者为 `CONCLUSION`、仅 S 指向他者且未被 S 指向为 `PREMISE`、既被 S 指向又 S 指向他者为 `SUB_CONCLUSION`；不参与任何有效 S 路径或仅经 `PENDING_*` 相连者为 `UNDETERMINED`；`roots`＝`CONCLUSION` 集合；`cycles`＝支持/反对有向关系中的环列表；`A/J/M/I` 不改变上述角色判定（仅 `S` 定义支持方向）。
  - **【待确认】**`layout=null` 时 `layoutPropNodeCount/layoutRelNodeCount` 的取值（`:431` 称"缺失时服务端确定性布局"；本函数是否内置确定性布局、或要求调用方必传 layout）。

### 3.9 `server/domain/granularity/`（P1 函数；P2 接 UC-11、P4 接教学）
**【冻结】代码 6-2（设计 `:614-629`，TS 声明；实现语言见 §6）**：
- `GranularityStage = 'PROPOSITION_STRUCTURE' | 'RELATION_STRUCTURE'`
- `GranularityConfig { weights: { boundary: number; label: number; relationStructure: number }; subWeights: { type: number; direction: number; arity: number; nesting: number }; thresholdPercent: number; thetaMatch: number; algorithmVersion: string }`；默认 `weights={boundary:0.4,label:0.3,relationStructure:0.3}`、`subWeights={type:0.4,direction:0.3,arity:0.15,nesting:0.15}`、`thresholdPercent=10`、`thetaMatch=0.5`、`algorithmVersion='g1'`（TBD-02 可配置）
- `PropositionVersionInput {versionId:number; annotations:{start:number; end:number; primaryTypeId:number|null; secondaryTypeId:number|null}[]}`；`RelationVersionInput {versionId:number; relations:{typeCode:'S'|'A'|'M'|'J'|'I'; endpoints:{ref:string; kind:'PROPOSITION'|'RELATION'}[]}[]}`
- `GranularityReport {algorithmVersion; stage; diffPercent; thresholdPercent; exceeded; blocking:false; hintCode:'HINT_GRANULARITY_DIVERGENCE'|null; weights; sourceWeights; weightsNormalized; pairs:{baseVersionId; otherVersionId; diffPercent; exceeded; components:{boundary:number|null; label:number|null; relationStructure:number|null}}[]; detail?:{matchedCount; unmatchedBase; unmatchedOther}}`
- `computePropositionGranularity(input: {versions: PropositionVersionInput[]; config?: Partial<GranularityConfig>}): GranularityReport`（UC-11 主输入）
- `computeRelationStructureGranularity(input: {versions: RelationVersionInput[]; baselinePropSetId: number; config?: Partial<GranularityConfig>}): GranularityReport`（UC-12 可选子指标）
- 口径（`:629`）：命题阶段有效权重 `w_b/(w_b+w_l)`、`w_l/(w_b+w_l)`（R=0）、满量程 100；关系阶段 B=L=0、`w_r'=1`、子权重归一；`weights` 记实际有效权重、`sourceWeights` 记配置原值；边界按 `start_index` 排序做保序对齐 DP（IoU ≥ `thetaMatch` 匹配，成本 `1−IoU`）；标签匹配主/次全同 0、仅主同 0.5、其余 1；`exceeded = D% > thresholdPercent` 时 `hintCode='HINT_GRANULARITY_DIVERGENCE'`；**只提示、不预选、不阻断、不进 `RelationValidator/DiagramConsistencyChecker`**。

---

## 4. 分期实施计划（对齐设计 8.1 `:727-733`）

| 阶段 | kernel-domain 交付 | 前置/并行 | 验收 |
|---|---|---|---|
| **P1** | `kernel/http/errors.js`（全量 bizCode 映射 + `send` + `ServiceResult`/`DomainError`）、`kernel/tx`（`withTransaction`、`IdempotencyStore`、幂等键校验、version 断言、requestHash）、`domain/proposition`、`domain/relation`、`domain/diagram`、`domain/granularity` 首批实现 + `tests/unit/domain`、`tests/unit/kernel` | 纯函数/纯模块**可与 db-migration 并行立即开始**；`IdempotencyStore`/version 的集成验证等 db-migration 落 `idempotency_records`；测试目录/脚本由 qa-verify 提供（未就绪时直接 `node --test`，不阻塞） | `node --test tests/unit/domain tests/unit/kernel` 全绿；bizCode 表驱动映射 100% 覆盖；`server/domain/**` 无 `require('mysql2'|'express'|'../db')` |
| **P2** | `kernel/identity`（`PermissionService` + `TaskAccessPort` 端口声明 + 注入工厂）、`kernel/audit`（`AuditService` + `AuditRepo`） | 依赖 `users.can_export`、新 `audit_logs` DDL；与 backend-modules 的 task/annotation/adjudication 服务落地并行；先提供 `TaskAccessPort` 契约（JSDoc/接口测试替身）供 task 模块实现 | 权限 403 三分支单测通过；审计 10 个 eventType/4 个 result 语义单测通过；F3 保存/提交接入 `RelationValidator(stage:'F3')` 与 `DiagramConsistencyChecker(stage:'F3')` 仅 warning |
| **P3** | `kernel/snapshot`（`SnapshotService` + `SnapshotRepo`）；补齐 UC-12 相关单测；配合 qa-verify 跑 TC-UC12-01～17 修复内核/领域缺陷 | 依赖 `export_snapshots` DDL 与 annotation `buildFinalSnapshotSource`；`freeze` 须在 UC-12 提交事务内可用 | TC-UC12-01～14 中涉及领域的判据（422/409 码、`DiagramCheckReport`、`ValidationReport`、`RevisionResultVO.pending`）全部通过；`finalVersion.js` 无引用 |
| **P4** | 教学复用验证（`domain/granularity` 接 `granularityHint`、`HINT_GRANULARITY_DIVERGENCE`）；`kernel/notify` 仅在 lead 指派时实现 | 教学模块（backend-modules）与前端 | 同一 domain 函数在 F3/F4/教学行为一致；差异度只提示不阻断 |

并行项：domain 四个子包彼此独立可并行；kernel/http 与 kernel/tx 独立于 db-migration；kernel/identity 与 kernel/audit 都依赖 DDL，但可先写纯逻辑（角色解析、结果语义映射）与单测。

---

## 5. 测试与验收

**框架选型**：Node 内置 `node:test` + `node:assert/strict`（零依赖、无需改 `server/package.json`、与 qa-verify spec §3 一致）；文件置 `tests/unit/kernel/*.test.js`、`tests/unit/domain/*.test.js`；运行 `node --test tests/unit/domain tests/unit/kernel`（实测运行环境 Node v24.18.0，`node --test <dir>` 可用；最低 Node 18+，必要时 `node --test tests/unit/domain/*.test.js`；qa 的 `tests/package.json` 就绪后统一入口 `npm --prefix tests run test:unit`）。不引入 Jest/Vitest/TypeScript 测试转译。

| 测试文件 | 覆盖规则/接口 | 必测边界（含 TC/RID/BR 归属） |
|---|---|---|
| `tests/unit/domain/overlapPolicy.test.js` | OverlapPolicy（BR-23/21/22，RID-F3-01～03、RID-F4-07/13） | 端点相接 `[0,5)+[5,10)` 通过（TC-UC06-03、TC-UC11-04 口径）；交叉/包含/相同区间拒绝 `VALIDATION_OVERLAP`；零长/负区间拒绝；`start<reason_start`、`end>reason_end`、`end>textLengthUtf16` → `VALIDATION_OUT_OF_RANGE`；文本非原文切片 → `VALIDATION_NOT_VERBATIM`；边界 `start=reason_start`、`end=reason_end` 通过；含 emoji/代理对的 UTF-16 索引（`"😀".length===2`）；空列表；`ConflictResult` 字段（`ok/conflictPropCodes/reason/range`） |
| `tests/unit/domain/charRange.test.js` | `CharRange`（UTF-16 码元；BR-21/22，RID-F3-01～03） | `length`（`"😀".length===2`、代理对）；`isValidRange`（零长/负区间/越界/`start=reason_start`、`end=reason_end` 边界）；`overlaps`（相接不算、交叉/包含/相同）；`slice`（严格码元切片 `source_text.slice(start,end)===text`）；与 `overlapPolicy.test.js` 共用口径 |
| `tests/unit/domain/mappingPolicy.test.js` | `PropositionMappingPolicy.mapBySpan/recheckAfterRevision`（BR-84，RID-F4-06） | 区间完全一致/包含/部分重叠/不重叠 → `MAPPED`/`PENDING_REMAP`；`personalId`、`uniqueId|null`、`status` 字段；修订后重映射；`PENDING_REMAP` 仅产 warning 状态不抛异常 |
| `tests/unit/domain/relationKey.test.js` | `RelationKeyPolicy` / `computeKey`（BR-39①-⑤、BR-37） | `S|p1|p2` 与 `S|p2|p1` 不同；`A` 同理；`J/M/I` 端点乱序同键（`J|p2|p4|p5` 与 `J|p5|p4|p2` 相同）；嵌套端点 `A|p3|r1`；`I` 键；`guideline` 元数据变更（M 元数变化）不改代码只改输出；空端点/单端点 |
| `tests/unit/domain/relationValidator.test.js` | `RelationValidator.validate`（I-6；BR-36/37/39/55；TC-UC12-17a/b/c/d/e、TC-UC12-09） | 非法类型 `X` → `VALIDATION_RELATION_TYPE_NOT_ALLOWED`；S 3 端点 → `VALIDATION_ARITY_INVALID`；自引用/环/深度 6>5 → `VALIDATION_NESTING_INCONSISTENT`（`maxDepth` 可配）；端点不在 `propositions` → `VALIDATION_ENDPOINT_INVALID`；重复键 → `VALIDATION_DUPLICATE_RELATION_KEY`；合法嵌套 `A(p3,r1)` 通过；J/M 同端点集：F3 `warnings` 含 `VALIDATION_JM_AMBIGUOUS`（结构错才 `ok=false`）、F4 `issues` 同码；`normalizedRelations[].dedupKey`；`issues[].bizCode` 字段名；空关系输入不产出 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`（该码只属 Diagram 检查） |
| `tests/unit/domain/diagram.test.js` | `DiagramConsistencyChecker.check` / `deriveRoles`（I-7；BR-56/87；TC-UC12-04a/04b/04c/05a/05b） | ghost 命题图元（layout 6 vs 命题 5）→ `failedChecks:['BR-56.PROP_NODE_COUNT']`、`VALIDATION_DIAGRAM_INCONSISTENT`；关系图元缺失 → `BR-56.REL_NODE_COUNT`；缺边/悬空 → `BR-56.EDGE_MATCH`；孤立 `p4,p5` → `BR-56.NO_ISOLATED` + `isolated` 精确值；空关系未声明 → `VALIDATION_EMPTY_RELATION_NOT_DECLARED`；空关系声明 + 理由去空白≥10 → 通过、`declareNoRelation` 豁免孤立/角色、仍校验命题图元数；理由 <10（含全空白）拒绝；成环/多根/无根 → 仅 `BR-87.ROLE_GRAPH` 失败时 `VALIDATION_ROLE_GRAPH_INVALID`；多重失败优先 `VALIDATION_DIAGRAM_INCONSISTENT` 而非 ROLE（除仅 ROLE 失败）；优先级①>②>③；`stage:'F3'` 失败降级不阻断；`diagramHash` 确定性（同输入同值、坐标变化变值）；角色推导 结论/前提/子结论/未定、`I` 不改角色、`PENDING_*` 关系 → `UNDETERMINED` |
| `tests/unit/domain/granularity.test.js` | `computePropositionGranularity` / `computeRelationStructureGranularity`（TBD-02、C-03、U-R3-03） | 两版本完全相同 `diffPercent=0`、`exceeded=false`、`hintCode=null`、`blocking:false`；对称性（交换版本）；保序 DP：`IoU<thetaMatch` 不匹配、`=0.5` 匹配；标签全同/仅主同/其余匹配贡献 0/0.5/1；权重归一化（命题阶段 `weights={boundary:0.4/0.7,label:0.3/0.7,relationStructure:0}`、`sourceWeights` 保留原值、`weightsNormalized` 标志）；关系阶段 `B=L=0`、子权重归一、`relationStructure` 满量程 100；`diffPercent=10` 不超、`10.01` 超 → `exceeded:true` 且 `hintCode:'HINT_GRANULARITY_DIVERGENCE'`；`config` 部分覆盖；单版本/空版本；`algorithmVersion` 透传；`pairs` 逐对输出；结果不阻断（`blocking` 恒 `false`） |
| `tests/unit/kernel/http.test.js` | `errors.js`、`send`、`DomainError` | 表驱动遍历 §3.1 全部 bizCode → `httpStatusOf` 与 `code` 一致；成功信封 `{code:0,bizCode:'OK',message,data,traceId}` 且 HTTP 200；失败 `code===HTTP`、`data:null` 或对象；500 `INTERNAL_ERROR` 必带 traceId；未知 bizCode 抛错；`DomainError` 携带 status/bizCode/data；`send` 对 `ok:true/false` 两分支 |
| `tests/unit/kernel/tx.test.js` | `withTransaction`、`assertIdempotencyKey`、`requestHash`、`assertVersion` | 回调成功→COMMIT；抛 `DomainError`→ROLLBACK 并重抛；返回 `{ok:false}`→ROLLBACK；连接 finally 释放；幂等键：`undefined`/`''`/65 字符 → `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`，1/64 字符通过；requestHash：键序无关、payload 变则变、operatorId 变则变、恒定 64 位 hex；`assertVersion` 失配抛 `CONFLICT_VERSION_STALE{expected,current,field}` |
| `tests/unit/kernel/identity.test.js` | `PermissionService`（I-1；TC-UC12-07a/07b/08、RID-F4-01、RID-G-01、BR-50） | 非成员 → `FORBIDDEN_NOT_MEMBER`（`data.reason='NOT_MEMBER'`）；无裁定角色/角色不匹配 → `FORBIDDEN_NOT_ADJUDICATOR`；曾标注（`conflictRole:'ANNOTATOR'`）→ `FORBIDDEN_INDEPENDENCE`；文书不存在 → `NOT_FOUND_TASK_DOCUMENT`；账号禁用 → 401 `ACCOUNT_DISABLED`；`inTx:true` 透传并复检；成功 `PermissionGrant` 9 字段（userId/taskId/documentId/taskDocumentId/role/docState/docVersion/taskStatus/roundNo）；`assertCanExport`（can_export=1 / 创建者 / 其他→`FORBIDDEN_CANNOT_EXPORT`）；`assertGuideAdmin`（admin / 非 admin）；`assertCanCreateTask/assertCanManageTask`；`assertCanAnnotate`（`FORBIDDEN_NOT_ANNOTATOR`）；断言不直读业务表（只经注入的 fake `TaskAccessPort`） |
| `tests/unit/kernel/audit.test.js` | `AuditService`、`AuditRepo` 映射（I-10；RID-G-02） | `record` 走传入 tx、返回 `{auditId}`、repo 抛错向上冒泡（不吞）；`recordDeniedOutsideTx/recordOutsideTx` 走 pool 且内部异常不外抛；10 个 `eventType` 与 4 个 `result` 值均可落库映射；`before/after → before_json/after_json`、`operatorId → operator_id`、`traceId → trace_id`；无 UPDATE/DELETE 方法导出 |
| `tests/unit/kernel/snapshot.test.js` | `SnapshotService`（I-9；BR-62/65） | `freeze` 首次 `reused:false`、同 `unique_relation_set_id` 再次 `reused:true` 且不新增行；`SnapshotVO` 字段；缺失唯一集 → `NOT_FOUND_UNIQUE_SET`（404）；`loadByUniqueRelationSet/findActiveByDocument` 返回 `null` 分支；`frozen_by` 赋值；仅 INSERT/SELECT |

集成/E2E 归属 qa-verify（TC-UC12-01～17、TC-UC11-10、TC-UC14-12/13）：领域码断言（`409 CONFLICT_*`、`422 VALIDATION_*` 与 `data.failedChecks`/`data.issues`）、`idempotency_records` 行、审计 `result` 值、并发同 key 仅写一次（TC-UC12-12）由 qa-verify 执行，我按其失败报告修内核/domain。

---

## 6. 依赖、假设、契约缺口/不一致项

### 6.1 依赖与假设
- 假设 Node ≥18 支持 `node:test`；实现语言沿用 CommonJS + JSDoc 类型（若冻结为 TypeScript 见 6.2-⑥）。
- 假设 db-migration 的 DDL 与设计附录 B 一致（`idempotency_records`、`export_snapshots`、`audit_logs`、`users.can_export` 已落库）；`users.roles` 为 JSON 数组（可能以字符串返回，需要兼容解析，现状 `middleware/auth.js:41-48`、`admin.js:10-16` 已有先例）。
- 假设 backend-modules 的 task 模块按表 6-4 实现 `TaskAccessPort.check`，并在注入 `PermissionService` 前提供 `taskId+documentId → taskDocumentId` 的解析（见 6.2-②）。
- 假设 `server/domain/**` 不引入 `mysql2/express`，只允许 Node 内置 `node:crypto`（仅用于 `diagramHash`/`requestHash`）。
- 与 db-migration 的联调风险：新 `audit_logs` 列替换旧列会打断 `routes/admin.js:94,206,129-135`、`routes/tasks.js:446`，须同阶段由 backend-modules 改为 `AuditService`/新列查询。

### 6.2 契约缺口 / 文档不一致（待裁决）
| # | 事项 | 证据 | 建议/默认 |
|---|---|---|---|
| ① | `ServiceResult<T>`、`DomainError` 的字段、`traceId` 生成与长度、`send` 对 `DomainError` 的兜底未在最终设计正文定义 | 最终 `:406` 仅"返回 ServiceResult<T>"；shape 仅见 R3 注册表 §2.5；伪代码 `:529-597` 用 `throw new DomainError(status,'CODE',data?)`；`trace_id CHAR(32)`（DDL `:941`） | 采用 R3 注册表 ServiceResult 形状；traceId 32 位 hex；`DomainError(status,bizCode,data?)`；需 lead 冻结 |
| ② | `PermissionService` 除 `assertCanAdjudicate` 外 6 个方法只有名称，无参数/返回/失败码；`assertCanAdjudicate(taskId, documentId)` 与 `TaskAccessPort.check(userId, taskDocumentId, action)` 之间的 `taskDocumentId` 解析责任未定（`AccessDecision` 无 `taskDocumentId`，`PermissionGrant` 需要） | 设计 3.3 `:164`、6.8.1 `:601`、表 6-2 I-1 `:425`、表 6-4 `:454` | 建议 `TaskAccessPort` 增 `resolveTaskDocumentId(taskId, documentId)` 或 `PermissionService` 注入 `TaskDocumentQueryPort`（增加依赖边，需 lead 裁决是否偏离逐字签名）；其余方法签名按 §3.3 建议冻结 |
| ③ | 领域输入/输出类型与子函数签名未冻结：`PropositionCandidate`、`TaskDocumentContext`、`Proposition`、`PropRef`、`UniquePropositionRef`、`ConflictResult` 仅 `{ok, conflictPropCodes, reason, range}`、`mapBySpan/recheckAfterRevision` 返回 `MappingResult`、`RelationValidator` 子函数（`computeKey/detectDuplicates/detectJmConflicts/validateNestingAndLogic/validateType`）参数、`RelationKeyPolicy.keyOf` 与 `computeKey` 是否同物、`I` 的"片段对多重集"如何进入键；BR-87 角色推导算法（边方向/根定义）未定义 | 设计 `:171-173`、`:329-332`、`:351-355`、`:358-366`、`:430-431`、`:504-506`；补充仅见 R2 修补 §3.1/§3.3、R3 注册表 | 按 §3.6–3.8 的建议定义，冻结前一并写入 `server/domain/**` 的 JSDoc `@typedef` 作为唯一接口说明；BR-87 默认算法见 §3.8，需用户确认 |
| ④ | bizCode/细节文本不一致：(a) `NOT_FOUND_UNIQUE_SET` 在 R3 注册表 I-9 写 409，最终表 6-8 归 404；(b) 空关系豁免后"仍校验命题图元数"（表 6-8 `:503`）与"仍校验前三"（R3 注册表 §3.2）不一致；(c) `request_hash` 组成：伪代码 `sha256(canonical({operatorId,taskId,documentId,cmd}))` vs DDL 注释 `operatorId + route + body`；(d) `AuditEvent.traceId` 必填但伪代码 `record` 调用未传 `traceId`、`AuditEvent.entityType` 必填而 DDL `entity_type` 可空；(e) `SnapshotSource.diagramHash` 无对应表列 | 表 6-8 `:507`；`:503`；`:537` vs DDL `:945`；`:434` vs 伪代码 `:590` | (a) 以最终表 6-8 为准：404；(b) 按 A-11 语义校验 PROP/REL/EDGE 三项（空关系时后两项恒真）并跳过孤立/角色；(c) 以伪代码 6-1 为准并把差异报 lead 回写；(d) 实现层允许 `traceId` 由上下文兜底并统一写 `trace_id`；(e) 写入 `snapshot_json` 且作为 `content_hash` 输入 |
| ⑤ | 10% 差异度声明为 `export function ... (TypeScript)` 且路径 `server/domain/granularity/index.ts`，但现有 `server/` 为纯 CommonJS JS、`package.json` 无 TypeScript/构建脚本 | 设计 `:613-628`；`server/package.json:14-29` | 默认用 `index.js` + JSDoc `@typedef`（字段/函数名/枚举与 6-2 逐字一致），不引入 TS 构建；若要求真 `.ts` 需 lead 决定构建链 |
| ⑥ | `withTransaction(fn)` 无 pool 入参、`IdempotencyStore.find/save` 无构造注入说明；kernel 若直接 `require('../db')` 与"依赖注入"表述有张力 | 设计 `:167`、角色定义步骤 2 | 导出工厂 `createTxKernel(pool)` 绑定实例方法（名字不变），默认实例可读 `server/db.js`；需 lead 确认 |
| ⑦ | `AssertCanAnnotate/assertTaskMember` 等返回类型是 `Promise<ServiceResult<...>>` 还是抛 `DomainError` 未定；`validateType` 是否属 I-6 冻结导出集合（I-6 列 5 个子函数，5.4.2 另提 `validateType`） | `:164`、`:430`、`:361` | 统一返回/抛策略：查询类判权返回 `ServiceResult`，写路径内复检抛 `DomainError`（与 I-1 `inTx:true` 一致）；`validateType` 一并导出（不新增码） |
| ⑧ | 其他：`kernel/files`、`kernel/notify` 在 `server/kernel/` 目录但不在本轮职责描述内；`server/kernel/snapshot` 是否归本 agent 未明确 | 设计 3.3 `:166,169-170`；角色定义 | snapshot 默认归我（目录归属）；files/notify 待 lead 指派（默认不实现） |

---

## 7. 明确不做的事

- 不修改 `server/modules/**`、`server/routes/**`、`server/app.js`、`server/middleware/auth.js`、`server/utils/**`、`server/db.js`、`server/package.json` 的业务实现（仅核对与提接口约定；`fs` 只读不写）。
- 不写 DDL、迁移脚本、测试库/夹具（`database/**`、`tests/db/**`、`tests/fixtures/**` 归 db-migration/qa-verify）；不新增 `tests/package.json`（qa-verify 负责）。
- 不实现业务服务逻辑：`WorkflowPort.apply`、`FinalSetBuilder`、`AnnotationResultPort` 的 6 个写方法、`AdjudicationService.validateItems`、`PendingBlockChecker`、`ExportService`、`buildFinalSnapshotSource`、`DocumentService`、`GuideService`、`TeachingService`（均归 backend-modules）。
- 不实现 `kernel/files`（上传解析/受控下载）与 `kernel/notify`（P4 站内通知）、不写教学模块（P4 仅验证 domain 复用）。
- 不实现 SQL 索引/CHECK/外键兜底（`active_dedup_key`、`formed_flag`、`adjudicator_slot` 等由 db-migration 落地），不绕过端口直接写 `audit_logs/export_snapshots/idempotency_records` 之外的表。
- 不改设计文档、不改他人 spec、不写实现代码于此轮、不执行任何 git 命令、不新增设计未列的方法名/bizCode/枚举进入冻结契约（新增只以【建议】标注并等待裁决）。
