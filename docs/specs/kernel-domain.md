# kernel-domain 工作 spec（公共内核与共享领域规则）

> 修订记录（2026-12-28，按已裁决口径与跨智能体答复更新并复核）：在 2026-12-28 初版基础上，按 `docs/decisions/answers/*.md`（KD-Q1～Q5、BE-Q1～Q6、FE-Q1～Q5、DB-Q1～Q5、QA-Q1～Q5、DOC-Q1～Q6）与用户已接受的建议默认口径，落定 B1–B5 与 §6.2①–⑧ 为"已裁决（2026-12-28）/已确认"；冻结 KD-Q1 全部内核接口（`ServiceResult`/`DomainError`/`traceId`/`send`/`errors.js`、`createTxKernel(pool)`、`PermissionService` 7 方法 + `TaskAccessPort.resolveTaskDocumentId` + `AccessDecision.taskStatus`、`AuditService` 13 字段、`SnapshotService`/`SnapshotSource` 9 字段）；补登记第 60 个 bizCode `GONE_USE_VERSIONED_ANNOTATION_API`（410 组，属用户接受的 B2 补充登记），全量计数与测试断言由 59 更新为 60；冻结 KD-Q2/Q3 领域函数、字段、枚举并补齐 `DiagramLayoutDTO`/`DiagramCheckReport`/`MappingResult`/`ConflictResult`/`EndpointRef` 细节与跨角色归属；统一测试库 `argument_annotator_v2_test`、前端 `charIndex` 独立实现口径；复核并修正权限/审计/快照/单测/验收与 plan 内部一致性问题。
> 角色：`kernel-domain`（`.codebuddy/agents/kernel-domain.md`）。负责 `server/kernel/`、`server/domain/` 及对应单元测试；本轮只写本文件，不写实现、不改他人目录、不执行 git。
> 依据：设计文档 v1.1 `docs/requirements/.../设计文档/_debate/final_doc_text.txt`（下称"设计"，行号为该文件行号）；`docs/decisions/answers/kernel-domain.md`（KD-Q1～Q5，以下简称"KD 答复"）及其余 5 份 answers；讨论稿 `round5_R3_定稿注册表.md`、`round5_R2_修补.md`（仅作补充证据）；`用例/02`、`用例/03`、`用例/05`、`用例/06`、`需求/00_SRS决策记录.md`；DDL 见设计附录 B `:771-958`、`_gen/_ddl_check.sql`（底稿参考）与 `database/schema_v2.sql`（唯一真源）。
> 标注约定：**【冻结】**＝设计文档第 5/6 章或 DDL 逐字出现；**【已裁决（2026-12-28）】**＝用户已接受的建议默认口径 / KD 答复最终冻结（含 B2 补充登记的第 60 码）；**【已确认（2026-12-28）】**＝补充默认口径经接受/复核确认；**【归属】**＝明确由其他角色负责，不在本模块契约内。方法名、字段、bizCode、枚举一律不自行改写。

---

## 1. 角色与职责边界

### 1.1 归属（我改什么）
| 目录/文件 | 内容 | 阶段 |
|---|---|---|
| `server/kernel/http/` | `errors.js`：60 码 bizCode→HTTP 唯一映射、`httpStatusOf`、`DomainError`、`ServiceResult`、`newTraceId`；`response.js`：`send`；`handlers.js`：`traceMiddleware`、`runWithTrace`、`getCurrentTraceId`、`notFoundHandler`、`errorHandler`；`index.js` 统一导出 | P1 |
| `server/kernel/tx/` | `createTxKernel(pool)`（`withTransaction`、`idempotencyStore.find/save`）；`assertIdempotencyKey`、`requestHash`、`canonicalStringify`、`assertVersion`、`IDEMPOTENCY_SCOPES`；实现文件 `transaction.js`/`idempotency.js`/`hash.js`/`version.js`，`index.js` 组合 | P1 |
| `server/kernel/identity/` | `permissionService.js`：`createPermissionService({pool,taskAccessPort})`（7 方法）；`taskAccessPort.js`：仅 JSDoc 契约 + `ACCESS_ACTIONS`/`ACCESS_REASONS`；`index.js` 导出 `{createPermissionService, ACCESS_ACTIONS, ACCESS_REASONS}` | P2 |
| `server/kernel/audit/` | `auditService.js`：`createAuditService({pool})` → `record`/`recordDeniedOutsideTx`/`recordOutsideTx`；`auditRepo.js`：`createAuditRepo()` → `append`/`appendDetached`；`index.js` 导出 + `AUDIT_EVENT_TYPES`/`AUDIT_RESULTS` | P2 |
| `server/kernel/snapshot/` | `snapshotService.js`：`createSnapshotService({pool})` → `freeze`/`loadByUniqueRelationSet`/`findActiveByDocument`；`snapshotRepo.js`；`index.js` 导出（已裁决 B5：归 kernel-domain） | P3 |
| `server/domain/types.js` | 仅 JSDoc `@typedef`（无运行时代码）：见 §3.6 | P1 |
| `server/domain/proposition/` | `charRange.js`、`overlapPolicy.js`、`mappingPolicy.js`、`index.js` | P1 |
| `server/domain/relation/` | `relationKeyPolicy.js`、`relationValidator.js`、`index.js` | P1 |
| `server/domain/diagram/` | `deriveRoles.js`、`diagramConsistencyChecker.js`、`index.js` | P1 |
| `server/domain/granularity/` | `index.js`、`proposition.js`、`relationStructure.js`、`dp.js`（CommonJS + JSDoc，已裁决 B1） | P1 |
| `tests/unit/domain/`、`tests/unit/kernel/` | 12 个单测文件（见 §5），归本角色唯一 owner；目录骨架归 qa | P1–P3 |

不归我改：`server/modules/**`、`server/routes/**`、`server/app.js`、`database/**`、`frontend/**`、`tests/{db,integration,e2e,contract,frontend}/`、`docs/` 其他文件。

### 1.2 对外接口（其他角色消费的最终口径）
- **给 backend-modules**：§3.1–§3.5 的导出名、参数与返回值即最终接口（KD-Q1 冻结）；`PermissionService` 7 方法返回 `Promise<ServiceResult<T>>`（`inTx:true` 时失败抛 `DomainError`）；`TaskAccessPort` 由 task 模块实现 `resolveTaskDocumentId(taskId,documentId)` 与 `check(userId,taskDocumentId,action)`；`AccessDecision` 必须含 `taskStatus`；`assertCanCreateTask`/`assertCanManageTask`/`assertCanExport` 为账号级（见 §3.3）；`AuditService`/`SnapshotService` 调用约定见 §3.4/§3.5；domain 包只被服务层调用、不得复制规则（§3.6–§3.9）。
- **给 db-migration**：依赖列与附录 B/`database/schema_v2.sql` 逐字一致（DB-Q5）：`idempotency_records(scope VARCHAR(32), scope_key VARCHAR(128), idem_key VARCHAR(64), request_hash CHAR(64), result_json JSON, UNIQUE(scope,scope_key,idem_key))`；`audit_logs` 13 业务列（`event_type` 10 值 ENUM 无默认、`action`、`operator_id`、`operator_role`、`task_id`、`task_document_id`、`entity_type`、`entity_id`、`before_json`、`after_json`、`result`、`trace_id CHAR(32)`、`ip`）+ 7 索引、无外键；`export_snapshots(id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id UNIQUE, guideline_version_id, snapshot_json, content_hash, frozen_by, frozen_at)`，**不加 `diagram_hash` 列**（`diagramHash` 入 `snapshot_json` 并作 `content_hash` 输入）；`users.can_export`。旧 `audit_logs` 路由改造由 backend 与 db 同批合入（DB-Q5-6）；测试库统一 `argument_annotator_v2_test`。我无需编写 DDL/迁移，列名以 DDL 为唯一来源，落地后做一次 SQL 对齐核对。
- **给 frontend-dev**：前端只消费 HTTP DTO 与共享领域口径：`DiagramLayoutDTO`、`DiagramCheckReport`、`failedChecks` 6 id、`ValidationReport/ValidationIssue`、`ConflictResult`、`MappingResult`、`EndpointRef` 命名对齐见 §3.6–§3.9；前端 `frontend/domain/charIndex.js` 独立实现（**不 require/import `server/`**），与 `CharRange` 共用同一 `[start,end)` UTF-16 契约与边界向量（§3.6）；`WorkspaceWarning` 完整字段、`blockingItems`、`granularityHint` 包装字段、布局保存 VO、422 `data` 包装与前端错误映射归 backend/frontend（见 §1.3）。
- **给 qa-verify**：L1 单测文件与断言点见 §5（12 个文件、CommonJS `node:test`、`node:assert/strict`、零外部依赖、不连库、fake tx/conn/port 内联）；`http.test.js` 覆盖全部 60 码；L2/L3 的 TC-UC12-01～17、TC-UC11-10、TC-UC12-12 集成/E2E 由 qa 主导（测试库 `argument_annotator_v2_test`）；L5 `tests/frontend/charIndex` 向量对齐复用 `tests/unit/domain/charRange.test.js` 的公开向量；失败按 `文件:行 + 断言 + 预期口径` 回传，我只修 kernel/domain。

### 1.3 跨角色事项归属（FE-Q3 等，避免越界）
| 事项 | 归属 | kernel 侧约定/说明 |
|---|---|---|
| `DiagramLayoutDTO` 外层字段、`layoutJson.nodes/edges/canvasW/canvasH/zoom`、`layoutVersion`、`diagramHash`、节点/边命名与缺省值 | kernel 冻结字段口径；保存接口与 VO 归 backend | 见 §3.8；`AnnotationDiagramVO`/`WorkbenchDiagramVO`、`saveAnnotationDiagram` 入参与 `zoom` 越界是 422 还是裁剪由 backend BE spec 决定（**归属**：backend） |
| `DiagramCheckReport` 及子结构（`isolated`/`missingEdges`/`dangling`/`roleGraph`/`checks`/`failedChecks`） | kernel 产出并冻结；422 包装与前端定位展示归 backend/frontend | 见 §3.8；service 失败 `throw new DomainError(422, report.bizCode, report)`；前端展示顺序与定位映射归 frontend-dev |
| `MappingResult`/`ConflictResult`/`Conflict`/`ValidationIssue`/`ValidationReport`/`EndpointRef`/`RelationGraph`/`RoleReport`/`GranularityReport` | kernel 冻结 | 见 §3.6–§3.9；`ValidationIssue` 的 `action`/`reason` 等响应层附加字段归 backend（BE-Q3），不改变 kernel 基字段 |
| `WorkspaceWarning` 完整字段（`code/message/target` 等）、`blockingItems[]`、`granularityHint`、`replacementEndpoints` | **归属**：backend-modules（BE spec/answers） | kernel 仅提供 `WARN_PENDING_REMAP` 码值（`PENDING_REMAP` 不抛错、仅 warning）与 `GranularityReport`；`CONFLICT_PENDING_ITEMS` 审计语义见 §3.4 |
| 422 `data={issues:[...]}` / `ValidationReport` / `DiagramCheckReport` 的响应包装 | **归属**：backend-modules | kernel 返回 `ConflictResult`、`ValidationReport`、`DiagramCheckReport`；`issues` 合并与字段附加由 service 层完成 |
| `relCode` 生成、个人草稿临时 key 与提交后 `relCode` 对应 | **归属**：backend-modules（adjudication/annotation service） | kernel 只约定 `EndpointRef.ref` 对命题用 `propCode`、嵌套关系用 `relCode`，`relations[].relCode` 与 `layoutJson.nodes[].key`、`relations[].relCode` 同一命名口径（§3.7/§3.8） |
| 前端 `charIndex` 文件、前端单测、前端 422 定位/错误提示 | **归属**：frontend-dev | 独立实现不跨端 require；kernel 侧为 `server/domain/proposition/charRange.js` 与 `charIndex` 契约同源向量 |
| L5 前端↔后端向量对齐、L2/L3 集成与测试库生命周期 | **归属**：qa-verify | 统一 `argument_annotator_v2_test`；kernel 不写 `tests/db\|integration\|e2e` |

---

## 2. 现状盘点（只读核对，行号＝现有仓库实际行号）

| 现有文件 | 现状 | 处置 |
|---|---|---|
| `server/utils/response.js:1-13` | `ok(res,data,message)`→`{code:0,message,data}`；`fail(res,message,status=200,code=1)` 默认 HTTP 200；`unauthorized` 固定 `code:401`；无 `bizCode`、无 `traceId` | **废弃**：目标"唯一错误码出口，替代现有 utils/response.js 的 fail() 默认 200 路径"（设计 `:168`，ADR-06 `:269-274`）。过渡期允许旧路由继续引用，新代码禁用；P3 随旧路由清理后删除（【建议】） |
| `server/middleware/auth.js:5-11` | `signToken(user)` JWT `{uid, username}`，`JWT_SECRET`，`expiresIn` | **保留**（认证层，不属 kernel/identity 的授权判定）；由 auth 模块继续使用 |
| `server/middleware/auth.js:13-31` | `authRequired`：验签→查 `users.status`→`req.user={id,username}`；失败统一 `unauthorized`（无 `AUTH_REQUIRED/AUTH_EXPIRED/ACCOUNT_DISABLED` 区分） | **迁移**：认证逻辑保留；失败响应改经 kernel/http 输出 `401 + AUTH_REQUIRED / AUTH_EXPIRED / ACCOUNT_DISABLED`（表 6-8 `:507`）；`req.user` 可保留，增加 `req.traceId`（由 kernel/http `traceMiddleware` 生成） |
| `server/middleware/auth.js:33-61` | `creatorRequired`：每次查 `users.roles` 含 `creator`/`admin`，否则 `fail(...,403,403)` | **废弃**：由 `PermissionService.assertCanCreateTask/assertCanManageTask` 替代（账号级，403 `FORBIDDEN_NOT_CREATOR`） |
| `server/utils/finalVersion.js:1-401` | 旧"一次裁定合并最终版本"：`normalizeText`(L5-9)、`parseRelationValue`(L22-36，仅 `S/A/M/J/I(p数字)`)、`formatExpression`(L38-42)、`loadVersionData`/`copyVersion`(L44-117)、`buildFinalVersion`(L122-399，写 `annotation_versions/propositions/relations`)；**无重叠校验、无判重键、无端点表、裁定人充当 annotator_id** | **废弃**（ADR-08；设计表 3-5 `:209`）：不在 kernel/domain 移植其逻辑；P2 旧路由 410，P3 删除（backend-modules 负责） |
| `server/utils/extract.js:1-211` | 裁判理由区间关键词提取（`extractReason`/`matchReasonSection`） | **不属本角色**：保留，由 task/documents 模块沿用（`documents.reason_start/reason_end` 与 `text_length_utf16` 交付 P2 使用） |
| `server/db.js:1-16` | mysql2 连接池（10 连接、`charset utf8mb4`、`timezone 'Z'`） | **保留**；kernel/tx 通过注入 pool 使用（`createTxKernel(pool)`，见 §3.2） |
| `server/app.js:32,63` | `/exports` 静态目录先于认证挂载；`:67-75` 404/500 用旧 `fail()` | 不属本目录；由 backend-modules 移除静态目录并接入 kernel/http 处理器（ADR-06 `:273`） |
| `server/routes/*.js`（10 文件 2898 行） | 路由直写 SQL；`annotations.js:99-174` 先 DELETE 再重插，无重叠/区间/原句校验；`adjudications.js:10-141` 仅 `authRequired`；`tasks.js:316` 注释"标注者优先"静默跳过、`:607-611` 改派时 `DELETE FROM annotation_versions`；无幂等、无审计（仅 3 处旧式 `audit_logs`） | 只读核对，不修改；P2–P3 由 backend-modules 按模块替换 |
| `server/package.json:14-29` | 无 test 脚本（仅 start/dev）、无 TypeScript、无 jest/vitest、无 engines 约束；CommonJS（实测运行 Node v24.18.0） | 单测用内置 `node:test`（零依赖）；不向 `server/package.json` 新增运行时依赖（§5） |
| `server/kernel/**`、`server/domain/**` | 基本为空；`server/kernel/files/`、`server/kernel/notify/` 本轮不实现（已确认） | 从零新增（§3）；旧路由接入统一信封/Audit/Snapshot/Permission 接线归 backend-modules |

---

## 3. 目标模块与最终冻结契约

### 3.1 `server/kernel/http/`（已裁决 KD-Q1 §1.1；B2 补充第 60 码）

**文件与导出**

| 文件 | 导出 |
|---|---|
| `errors.js` | `BIZ_CODE_HTTP`（60 码只读表）、`httpStatusOf`、`DomainError`、`ServiceResult`、`newTraceId` |
| `response.js` | `send` |
| `handlers.js` | `traceMiddleware`、`runWithTrace`、`getCurrentTraceId`、`notFoundHandler`、`errorHandler` |
| `index.js` | 以上全部再导出 |

**`ServiceResult<T>`（冻结）**

```text
成功：{ ok: true,  code: 0,            bizCode: 'OK', message: string, data: T,             traceId: string }
失败：{ ok: false, httpStatus: number, code: number, bizCode: string, message: string, data: object|null, traceId: string }
```

- 成功恒 HTTP 200（不引入 201）、`code:0`、`bizCode:'OK'`、`message` 默认 `'OK'`；`data` 原样承载业务 DTO（重放由 service 在 `data.replayed` 置 `false/true`，kernel 不改写 `data`）。
- 失败 `code === httpStatus`（HTTP 状态码），且 `httpStatus === httpStatusOf(bizCode)`；`data` 默认 `null`，可放 `{blockingItems}`、`ValidationReport`、`DiagramCheckReport`、`{issues}`、`{reason, conflictRole}` 等对象。
- `ServiceResult.ok(data, traceId = '') -> 成功对象`（`message:'OK'`）。
- `ServiceResult.fail(httpStatus, bizCode, message = '', data = null, traceId = '') -> 失败对象`；`httpStatus` 与 `bizCode` 不匹配或 `bizCode` 不在 60 码表时抛 `Error`（编程错误，不是 `DomainError`）。
- 构造辅助挂在 `ServiceResult` 上并同时具名导出。

**`DomainError(status, bizCode, data = null)`（冻结）**

- `class DomainError extends Error`；字段 `name:'DomainError'`、`status`、`bizCode`、`data`、`message`（默认取 `bizCode`，不另建 60 条文案表；调用方可传 `message` 覆盖，需保持枚举值可追溯）。
- 构造时校验 `bizCode` 在 60 码表且 `status === httpStatusOf(bizCode)`，否则抛 `Error`（编程错误）。
- 领域层纯函数不抛 `DomainError`（返回报告对象）；service/api 层把报告/失败条件转成 `DomainError` 或失败 `ServiceResult`。

**traceId 与中间件（冻结）**

- `newTraceId()`：16 字节随机 lowercase hex（`randomUUID` 去连字符或等价实现），满足 `/^[0-9a-f]{32}$/`。
- `traceMiddleware(req, res, next)`：入站 `X-Trace-Id` 若匹配 `/^[0-9a-f]{32}$/i` 则复用并转小写，否则 `newTraceId()`；写 `req.traceId`；响应头 `X-Trace-Id` 在成功/失败/404/500 均回写；以 `AsyncLocalStorage` 保存本次请求上下文。
- `runWithTrace(traceId, fn)`、`getCurrentTraceId()`（同一 `handlers.js` 导出，供 `AuditService` 兜底，无上下文返回 `null`）。

**`send(res, resultOrError, traceId)`（冻结）**

- `traceId` 取值顺序：第 3 参非空字符串 → `result.traceId` 非空字符串 → `newTraceId()`；响应信封与 `X-Trace-Id` 用同一 traceId。
- 分支：
  1. `DomainError` → 失败信封（`status`/`bizCode`/`message`/`data`，`code=status`）；
  2. 其他 `Error` → HTTP 500、`bizCode:'INTERNAL_ERROR'`、`message:'内部错误'`、`data:null`，不泄漏堆栈，traceId 必填；
  3. `result.ok === true` → HTTP 200、`{code:0,bizCode:'OK',message: result.message || 'OK', data: result.data ?? null, traceId}`；
  4. `result.ok === false` → HTTP `result.httpStatus`（缺失/非法/与 `httpStatusOf(bizCode)` 不一致时按 `httpStatusOf(result.bizCode)` 回退，再回退 500）；`code` 等于实际 HTTP 状态；`bizCode` 缺失/未知回退 `INTERNAL_ERROR`；`data` 默认 `null`。
- `res.headersSent` 为真时不再二次写；`send` 返回已发送信封对象（便于单测断言）。service/api 推荐 `send(res, await service.xxx(...), req.traceId)`，`try/catch` 中的 `DomainError` 也交 `send`。
- `notFoundHandler(req,res)`：HTTP 404、`bizCode:'NOT_FOUND_TASK'`、`data:{method, path}`、`code:404`，复用 404 码、不新增码；`errorHandler(err,req,res,next)`：`headersSent` 交 `next(err)`，否则 `send(res, err, req.traceId)`。

**bizCode→HTTP 全量表（60 码；已裁决，含第 60 码 B2 补充登记）**

- 401×3：`AUTH_REQUIRED`、`AUTH_EXPIRED`、`ACCOUNT_DISABLED`。
- 403×7：`FORBIDDEN_NOT_MEMBER`、`FORBIDDEN_NOT_ADJUDICATOR`、`FORBIDDEN_INDEPENDENCE`、`FORBIDDEN_NOT_ANNOTATOR`、`FORBIDDEN_NOT_CREATOR`、`FORBIDDEN_CANNOT_EXPORT`、`FORBIDDEN_NOT_GUIDE_ADMIN`。
- 404×5：`NOT_FOUND_TASK`、`NOT_FOUND_TASK_DOCUMENT`、`NOT_FOUND_EXPORT`、`NOT_FOUND_SNAPSHOT`、`NOT_FOUND_UNIQUE_SET`（=404，已裁决 B5；文档 MD-05 的 409 不再采用）。
- 409×17：`CONFLICT_STATE_NOT_RELATION_ADJUDICATING`、`CONFLICT_STATE_NOT_PROPOSITION_ADJUDICATING`、`CONFLICT_STATE_DOCUMENT_LOCKED`、`CONFLICT_STATE_TRANSITION_NOT_ALLOWED`、`CONFLICT_DRAFT_NOT_FOUND`、`CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`、`CONFLICT_PENDING_ITEMS`、`CONFLICT_VERSION_STALE`、`CONFLICT_NEW_VERSION_ARRIVED`、`CONFLICT_IDEMPOTENCY_KEY_REUSED`、`CONFLICT_EXPORT_TASK_NOT_READY`、`CONFLICT_RESULT_NOT_AVAILABLE`、`CONFLICT_EXPERT_REFERRAL_DISABLED`、`CONFLICT_REFERRAL_STATE`、`CONFLICT_OWNER_LOCKED`、`CONFLICT_DOCUMENT_HASH_EXISTS`、`CONFLICT_GUIDELINE_VERSION_EXISTS`。
- 410×5：`GONE_USE_PHASED_ADJUDICATION`、`GONE_USE_TASK_EXPORT_API`、`GONE_LABELS_MANAGED_BY_GUIDE`、`GONE_TASK_LEVEL_ASSIGNMENT`、**`GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码，410 组；属用户接受的 B2 补充登记，旧 `annotations*` 路径 410 的冻结码，纳入 `kernel/http/errors.js` 与 bizCode 表）**。
- 422×22：`VALIDATION_IDEMPOTENCY_KEY_REQUIRED`、`VALIDATION_REQUIRED_FIELD_MISSING`、`VALIDATION_ITEMS_INCOMPLETE`、`VALIDATION_REASON_TOO_SHORT`、`VALIDATION_ACTION_NOT_ALLOWED`、`VALIDATION_TARGET_UNKNOWN`、`VALIDATION_EMPTY_RELATION_NOT_DECLARED`、`VALIDATION_RELATION_TYPE_NOT_ALLOWED`、`VALIDATION_ARITY_INVALID`、`VALIDATION_NESTING_INCONSISTENT`、`VALIDATION_ENDPOINT_INVALID`、`VALIDATION_DUPLICATE_RELATION_KEY`、`VALIDATION_JM_AMBIGUOUS`、`VALIDATION_DIAGRAM_INCONSISTENT`、`VALIDATION_ROLE_GRAPH_INVALID`、`VALIDATION_OVERLAP`、`VALIDATION_OUT_OF_RANGE`、`VALIDATION_NOT_VERBATIM`、`VALIDATION_ELEMENT_TYPE_NOT_ALLOWED`、`VALIDATION_TYPE_MISSING`、`VALIDATION_PROPOSITION_NOT_FOUND`、`VALIDATION_UNSUPPORTED_FORMAT`。
- 500×1：`INTERNAL_ERROR`。
- `httpStatusOf(bizCode)` 只读查表，未知码抛 `Error`（编程错误）。

### 3.2 `server/kernel/tx/`（已裁决 KD-Q1 §1.2、B4）

**导出**

- `createTxKernel(pool)` → `{ withTransaction(fn), idempotencyStore: { find(tx, params), save(tx, params) } }`；`pool` 为 mysql2/promise 连接池（`getConnection()` 返回带 `beginTransaction/commit/rollback/release/query` 的连接）；kernel 不向外暴露 `pool`。
- `index.js` 额外导出纯函数：`assertIdempotencyKey`、`requestHash`、`canonicalStringify`、`assertVersion`、`IDEMPOTENCY_SCOPES`；实现落 `transaction.js`/`idempotency.js`/`hash.js`/`version.js`。

**`withTransaction(fn)`**

- `getConnection` → `beginTransaction` → `result = await fn(tx)`；`fn` 抛异常（含 `DomainError`）→ `ROLLBACK` 并原样 rethrow；`result` 为对象且 `result.ok === false` → `ROLLBACK` 并返回 `result`（不抛）；其余 → `COMMIT` 并返回 `result`。
- `begin/commit/rollback` 自身失败不吞；`release` 在 `finally`；不支持嵌套/保存点，回调内不得自行 `commit/rollback`。

**幂等存储（`idempotencyStore`）**

- `find(tx, { scope, scopeKey, idemKey }) -> Promise<IdempotencyRecord|null>`：`SELECT` 命中 `UNIQUE(scope, scope_key, idem_key)`（列：`id, scope, scope_key, idem_key, request_hash, result_json, created_at`），snake_case→camelCase；`result_json` 字符串 `JSON.parse`；`createdAt` 转 ISO 或原样；无记录 `null`；`scope` 非法抛 `Error`（编程错误）。调用方须在状态/版本守卫之前调用：命中且 `requestHash` 相同 → 由 service 返回 `record.resultJson`（`data.replayed:true`）；命中且 `requestHash` 不同 → `throw new DomainError(409, 'CONFLICT_IDEMPOTENCY_KEY_REUSED', null)`；未命中 → 继续业务，成功后同事务 `save`。
- `save(tx, { scope, scopeKey, idemKey, requestHash, resultJson }) -> Promise<void>`：前置校验 `assertIdempotencyKey(idemKey)`（失败抛 422 `DomainError`）；`scope` 合法、`requestHash` 为 64 位小写 hex、`scopeKey` 非空字符串（不合法抛 `Error` 编程错误）；`INSERT` 写入；遇到唯一键冲突 `ER_DUP_ENTRY(1062)` 时回读该行：`requestHash` 相同则视为已存在并 resolve（不覆盖原结果），不同则抛 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；其他 DB 异常不吞（事务回滚→500）。
- `IDEMPOTENCY_SCOPES`（7 个冻结 scope 与 `scopeKey` 取值）：

| scope | `scopeKey` |
|---|---|
| `RELATION_ADJUDICATION` | `String(taskDocumentId)` |
| `PROPOSITION_ADJUDICATION` | `String(taskDocumentId)` |
| `RELATION_VERSION_SUBMIT` | `String(taskDocumentId)` |
| `PROPOSITION_FINALIZE` | `String(taskDocumentId)` |
| `EXPORT` | `String(taskId)` |
| `GUIDE_PUBLISH` | `String(guidelineVersionId)` |
| `PRACTICE_PUBLISH` | `String(practiceId)` |

**`assertIdempotencyKey(value)`**

- `value` 为字符串且 `trim()` 后长度 `>0` 且 `<=64` → 通过（返回 `undefined`）；否则抛 `DomainError(422, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED', { field: 'idempotencyKey' })`。

**`canonicalStringify(value)` 与 `requestHash(params)`（B4 已裁决：按伪代码 6-1）**

- `canonicalStringify`：纯对象递归按 key 字典序（JS 默认字符串排序）、数组保序、`undefined` 的键省略、无多余空白、标量 `JSON.stringify`；不处理日期/类实例（调用方传普通 JSON 值）。
- `requestHash({ operatorId, taskId, documentId, cmd }) -> string`：`sha256(canonicalStringify({ operatorId, taskId, documentId, cmd }))`，64 位小写 hex，`node:crypto`；`cmd` 纳入整包业务入参（含 `idempotencyKey`）；`operatorId` 取会话、不取请求体；backend 调用 `idempotencyStore.save` 时须复用本函数，不自行拼接 `operatorId + route + body`。

**`assertVersion(field, expected, current)`**

- `expected === current` → 通过；不等 → 抛 `DomainError(409, 'CONFLICT_VERSION_STALE', { expected, current, field })`（3 个字段齐全）；只在调用方传入 `expected` 时调用；`basedOnVersionIds` 不一致由服务层另行判 `CONFLICT_NEW_VERSION_ARRIVED`。

### 3.3 `server/kernel/identity/`（已裁决 KD-Q1 §1.3、B2；权限冻结）

**文件与导出**

- `permissionService.js`：`createPermissionService({ pool, taskAccessPort })`；`index.js` 导出 `{ createPermissionService, ACCESS_ACTIONS, ACCESS_REASONS }`。
- `taskAccessPort.js`：仅 JSDoc `@typedef TaskAccessPort`、`AccessDecision`、`AccessAction`、`AccessReason` 与常量 `ACCESS_ACTIONS`、`ACCESS_REASONS`，不实现端口。
- 只读 `users`（`SELECT id, roles, status, can_export FROM users WHERE id = ? LIMIT 1`；`roles` 兼容 JSON 数组/JSON 字符串，解析失败按 `[]`；`can_export` 以 `Number(row.can_export) === 1` 为准）；**不直读业务表**（`tasks`/`task_documents`/成员表等全经 `taskAccessPort`）。账号校验顺序：用户不存在 → `401 AUTH_REQUIRED`；`status !== 1` → `401 ACCOUNT_DISABLED`。

**端口契约（`TaskAccessPort`，由 task 模块实现）**

- `resolveTaskDocumentId(taskId, documentId) -> Promise<number|null>`：按 `(task_id, document_id)` 返回 `task_documents.id`；无对应文书/任务不存在返回 `null`（`PermissionService` 转 `404 NOT_FOUND_TASK_DOCUMENT`）；只读，预检与事务内复检共用同一实现（可走注入的 pool/只读连接）。
- `check(userId, taskDocumentId, action) -> Promise<AccessDecision>`；`AccessDecision = { allowed: boolean, reason: AccessReason|null, conflictRole: 'ANNOTATOR'|null, docState: DocState(11 态), docVersion: number, taskStatus: TaskStatus(9 态), roundNo: number }`。**`taskStatus` 为已裁决必需字段**（`PermissionGrant` 9 字段之一；`allowed:true` 时 `reason/conflictRole` 为 `null`）。
- `ACCESS_ACTIONS`（8 值冻结）：`OPEN`、`SAVE_DRAFT`、`SUBMIT`、`REVISE_PROPOSITION_SET`、`ANNOTATE`、`MANAGE`、`EXPORT`、`VIEW`。
- `ACCESS_REASONS`（5 值冻结）：`NOT_MEMBER`、`NOT_ADJUDICATOR`、`NOT_ANNOTATOR`、`INDEPENDENCE`、`NOT_CREATOR`。

**方法签名与失败码（7 方法冻结）**

| 方法 | 入参（对象，均含可选 `inTx?:boolean`） | 默认 `action` | 成功 `data` | 失败码（除 401 `AUTH_REQUIRED`/`ACCOUNT_DISABLED` 外） |
|---|---|---|---|---|
| `assertCanAdjudicate` | `{ userId, taskId, documentId, stage: 'PROPOSITION'\|'RELATION', action?: 'OPEN'\|'SAVE_DRAFT'\|'SUBMIT'\|'REVISE_PROPOSITION_SET', inTx? }`；`documentId`/`stage` 必需 | `'OPEN'` | `PermissionGrant` 9 字段 | 404 `NOT_FOUND_TASK_DOCUMENT`；403 `FORBIDDEN_NOT_MEMBER`/`FORBIDDEN_NOT_ADJUDICATOR`/`FORBIDDEN_INDEPENDENCE` |
| `assertCanAnnotate` | `{ userId, taskId, documentId, action?: 'ANNOTATE'\|'OPEN'\|'SAVE_DRAFT'\|'SUBMIT', inTx? }`；`documentId` 必需 | `'ANNOTATE'` | `AnnotatorGrant` 9 字段（`role:'ANNOTATOR'`） | 404 `NOT_FOUND_TASK_DOCUMENT`；403 `FORBIDDEN_NOT_MEMBER`/`FORBIDDEN_NOT_ANNOTATOR`/`FORBIDDEN_INDEPENDENCE` |
| `assertTaskMember` | `{ userId, taskId, documentId, action?: 'VIEW', inTx? }`；`documentId` 必需 | `'VIEW'` | `TaskMemberGrant` 8 字段 | 404 `NOT_FOUND_TASK_DOCUMENT`；403 `FORBIDDEN_NOT_MEMBER` |
| `assertCanManageTask` | `{ userId, taskId, inTx? }` | — | `{ userId, taskId }` | 403 `FORBIDDEN_NOT_CREATOR` |
| `assertCanCreateTask` | `{ userId, inTx? }` | — | `{ userId }` | 403 `FORBIDDEN_NOT_CREATOR` |
| `assertCanExport` | `{ userId, taskId, inTx? }` | — | `{ userId, taskId }` | 403 `FORBIDDEN_CANNOT_EXPORT` |
| `assertGuideAdmin` | `{ userId, inTx? }` | — | `{ userId }` | 403 `FORBIDDEN_NOT_GUIDE_ADMIN` |

- 7 方法均返回 `Promise<ServiceResult<T>>`：成功 resolve 成功信封；失败默认（`inTx !== true`）resolve 失败信封、**不抛**；`inTx === true` 时 reject/`throw DomainError(status, bizCode, data)`。事务内复检伪代码：`const p = await perm.assertCanXxx({..., inTx:true});`（失败直接抛出回滚）；预检：`const p = await perm.assertCanXxx(...); if (!p.ok) return send(res, p, req.traceId);`。`action`/`stage` 不在枚举时抛 `TypeError`（编程错误，内部调用不走 422）。
- 失败信封 `data` 统一形状 `{ reason: AccessReason|null, conflictRole: 'ANNOTATOR'|null }`（无对应值两字段 `null`）；`assertCanManageTask`/`assertCanCreateTask`/`assertCanExport` 失败 `reason:'NOT_CREATOR'`；401/404 可 `null`。
- 授权数据结构：`PermissionGrant = { userId, taskId, documentId, taskDocumentId, role:'ADJUDICATOR', docState, docVersion, taskStatus, roundNo }`（9 字段）；`AnnotatorGrant` 同形 `role:'ANNOTATOR'`（9 字段）；`TaskMemberGrant = { userId, taskId, documentId, taskDocumentId, docState, docVersion, taskStatus, roundNo }`（8 字段）。

**判定规则（冻结）**

1. `assertCanAdjudicate`：读 `users` → `resolveTaskDocumentId`（`null` → 404 `NOT_FOUND_TASK_DOCUMENT`，`data:null`）→ `check(userId, taskDocumentId, action)`；`!allowed` 时 `NOT_MEMBER→FORBIDDEN_NOT_MEMBER`、`NOT_ADJUDICATOR→FORBIDDEN_NOT_ADJUDICATOR`、`INDEPENDENCE→FORBIDDEN_INDEPENDENCE`（`data:{reason:'INDEPENDENCE',conflictRole:'ANNOTATOR'}`）、其余/缺失→`FORBIDDEN_NOT_ADJUDICATOR` 兜底；端口通过后再校验 `users.roles` 含 `'adjudicator'`，不含→403 `FORBIDDEN_NOT_ADJUDICATOR`（保证非成员仍先报 `NOT_MEMBER`）；通过返回 9 字段 `PermissionGrant`。只做身份/成员/独立性/角色判定，不判 `docState`/状态机/版本。
2. `assertCanAnnotate`：同 1 流程；原因映射 `NOT_MEMBER→FORBIDDEN_NOT_MEMBER`、`NOT_ANNOTATOR→FORBIDDEN_NOT_ANNOTATOR`、`INDEPENDENCE→FORBIDDEN_INDEPENDENCE`、其余→`FORBIDDEN_NOT_ANNOTATOR`；端口通过后校验 `users.roles` 含 `'annotator'`，不含→403 `FORBIDDEN_NOT_ANNOTATOR`；通过返回 9 字段 `AnnotatorGrant`。
3. `assertTaskMember`：读 `users` → `resolveTaskDocumentId` → `check(userId, taskDocumentId, action || 'VIEW')`；`!allowed` 一律 403 `FORBIDDEN_NOT_MEMBER`（`data.reason = decision.reason ?? 'NOT_MEMBER'`）；通过返回 8 字段 `TaskMemberGrant`。
4. `assertCanManageTask` / `assertCanCreateTask`（**账号级**）：`users.roles` 含 `'creator'` 或 `'admin'` → 通过；否则 403 `FORBIDDEN_NOT_CREATOR`。`taskId` 仅透传/回显，不查 `tasks.created_by`、不按任务逐条校验归属。
5. `assertCanExport`（**账号级**）：`users.can_export === 1` 或 `users.roles` 含 `'creator'` → 通过（"任务创建者"按角色 `creator` 解释）；否则 403 `FORBIDDEN_CANNOT_EXPORT`；管理员无额外豁免（种子 admin 含 `roles:['admin','creator']` 默认可用）。
6. `assertGuideAdmin`（**账号级**）：`users.roles` 含 `'admin'` → 通过；否则 403 `FORBIDDEN_NOT_GUIDE_ADMIN`。
7. 独立事务由调用方 `withTransaction` 提供，kernel 不自行开事务；`assertCanManageTask/assertCanCreateTask/assertCanExport/assertGuideAdmin` 仅账号校验，`inTx:true` 同样在调用事务内执行。

### 3.4 `server/kernel/audit/`（已裁决 KD-Q1 §1.4）

**导出**：`auditService.js`：`createAuditService({ pool })` → `{ record(tx, event), recordDeniedOutsideTx(conn, event), recordOutsideTx(conn, event) }`；`auditRepo.js`：`createAuditRepo()` → `{ append(tx, row), appendDetached(conn, row) }`（内部用，不对外）；`index.js` 导出 `{ createAuditService, createAuditRepo, AUDIT_EVENT_TYPES, AUDIT_RESULTS }`。

- `record(tx, event) -> Promise<{ auditId }>`：使用调用方传入的 `tx`（同一事务）；先 `append` 返回 `{ auditId }`；DB 异常不捕获、不吞（事务回滚→500 `INTERNAL_ERROR`）。
- `recordDeniedOutsideTx(conn, event) -> Promise<void>` / `recordOutsideTx(conn, event) -> Promise<void>`：`conn` 为 `Pool|Tx|Connection`，为 `null/undefined` 时回退 `pool`；内部用 `conn.query` 独立写入、不占用/不提交调用方事务；仅 `try/catch` 打运行期日志（`console.error`），**不 rethrow、不阻断主响应**；`recordDeniedOutsideTx` 为 `recordOutsideTx` 别名（语义相同）。
- `AuditRepo`：`append(tx, row) -> { auditId }`（取 `insertId`）、`appendDetached(conn, row) -> { auditId }`；只 `INSERT INTO audit_logs (...)`；**不导出任何 `UPDATE`/`DELETE` 方法**；`before/after` 序列化为 JSON 字符串绑定（`null` 绑定 `NULL`）。
- `AuditEvent`（13 字段冻结）：`{ eventType: AuditEventType, action: string(≤64), operatorId: number|null, operatorRole?: string|null(≤32), taskId?: number|null, taskDocumentId?: number|null, entityType: string(必填，DB 列可空，≤32), entityId?: number|null, before?: object|null, after?: object|null, result: 'SUCCESS'|'FAILED'|'DENIED'|'REJECTED', traceId?: string, ip?: string|null(≤45) }`。
- `traceId` 回退顺序：`event.traceId`（合法 32 hex 则转小写）→ `getCurrentTraceId()`（`AsyncLocalStorage`，来自 §3.1）→ `newTraceId()`；非合法格式/缺失即回退；kernel 写库保证 32 位小写 hex 全值，不缺列。
- `AuditEventType`（10 值冻结）：`GUIDELINE`、`MEMBER_PERMISSION`、`TASK_TERMINATE`、`PROPOSITION_FINALIZE`、`PROPOSITION_ADJUDICATION`、`RELATION_ADJUDICATION`、`EXPERT_BACKFILL`、`EXPORT`、`RESULT_VIEW`、`ACCESS_DENIED`（`AUDIT_EVENT_TYPES` 数组按此顺序冻结；库表 ENUM 无默认、无 `UNKNOWN`/`OTHER`）。
- `AUDIT_RESULTS`（4 值冻结）：`SUCCESS`、`FAILED`、`DENIED`、`REJECTED`。语义：成功→`SUCCESS`；401/403/独立性等拒绝→`ACCESS_DENIED/DENIED`（服务内 403 预检同 `recordDeniedOutsideTx` 落 `ACCESS_DENIED/DENIED`）；422/500→对应事件类型 `FAILED`；409 `CONFLICT_PENDING_ITEMS`→`REJECTED`（由调用方按 §3.4 语义选 `eventType`），其余 409→`DENIED`。
- 13 列 snake_case 映射（`operatorId→operator_id`、`operatorRole→operator_role`、`taskId→task_id`、`taskDocumentId→task_document_id`、`entityType→entity_type`、`entityId→entity_id`、`before→before_json`、`after→after_json`、`traceId→trace_id`、`ip→ip`、`eventType→event_type`、`action→action`、`result→result`）；`event_type` 无默认，strict 下缺列报 1364，由 kernel 必填字段兜底。
- 旧 `audit_logs` 路由（`routes/admin.js:94,206,129-135`、`routes/tasks.js:446` 等旧列读写）由 backend 与 db 同批切换；kernel 不碰旧路由。

### 3.5 `server/kernel/snapshot/`（已裁决 KD-Q1 §1.5、B5；归 kernel-domain）

**导出**：`snapshotService.js`：`createSnapshotService({ pool })` → `{ freeze(tx, source), loadByUniqueRelationSet(conn, uniqueRelationSetId), findActiveByDocument(conn, taskDocumentId) }`；`snapshotRepo.js`（内部）：SnapshotRepo 提供 `insert(tx, row) -> Promise<{id}>`、`findByUniqueRelationSet(conn, uniqueRelationSetId) -> Promise<SnapshotVO|null>`、`findActiveByDocument(conn, taskDocumentId) -> Promise<SnapshotVO|null>`；`index.js` 导出 `{ createSnapshotService }`。

**`SnapshotSource`（9 字段冻结）**：`{ taskId, taskDocumentId, guidelineVersionId, uniquePropositionSetId, uniqueRelationSetId, snapshotJson: object, contentHash: string(64 位小写 hex), diagramHash: string(64 位小写 hex), frozenBy: number }`；由 backend `buildFinalSnapshotSource` 装配（`frozenBy` 按 `operatorId` 填入；`contentHash` 由调用方把 `diagramHash` 纳入输入后计算）。

**`freeze(tx, source)`（只用调用方 `tx`，不自行开事务；只 `INSERT`/`SELECT`）**

1. 前置：`source` 缺失/非对象或 `uniqueRelationSetId` 非正整数 → `throw new DomainError(404, 'NOT_FOUND_UNIQUE_SET', { uniqueRelationSetId: source?.uniqueRelationSetId ?? null })`；`frozenBy` 非正整数、`contentHash`/`diagramHash` 非 64 位小写 hex、`taskId`/`taskDocumentId`/`uniquePropositionSetId`/`guidelineVersionId` 缺失 → `TypeError`（编程错误）。
2. `findByUniqueRelationSet(tx, uniqueRelationSetId)` 命中 → 返回 VO（`reused:true`），**不插入、不覆盖**。
3. 未命中 → `INSERT`：`task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id, guideline_version_id, snapshot_json, content_hash, frozen_by`（`frozen_at` 用 DB 默认）；成功返回 VO（`reused:false`，`frozenAt` 为 DB 写入后读回/`now()` 转换的 ISO 8601 字符串）。
4. 唯一键 1062 → 回读返回 VO（`reused:true`，不覆盖）；外键 1452（`ER_NO_REFERENCED_ROW_2`）→ `throw new DomainError(404, 'NOT_FOUND_UNIQUE_SET', { uniqueRelationSetId })`；其他 DB 异常不吞。
5. 落库 `snapshot_json` = `{ ...source.snapshotJson, diagramHash: source.diagramHash }`（保证 `diagramHash` 总在 JSON 内、取 `source.diagramHash`）；`content_hash` 存 `source.contentHash`（kernel 不重算，由 `buildFinalSnapshotSource` 把 `diagramHash` 纳入 `contentHash` 输入）；`frozen_by = source.frozenBy`（`freeze` 无 `operatorId` 参数）。`export_snapshots` **无 `diagram_hash` 列**，不写该列。

**查询**：`loadByUniqueRelationSet(conn, uniqueRelationSetId) -> Promise<SnapshotVO|null>`（`WHERE unique_relation_set_id = ?`；无 `null`；有则 `reused:true`）；`findActiveByDocument(conn, taskDocumentId) -> Promise<SnapshotVO|null>`（`WHERE task_document_id = ? ORDER BY id DESC LIMIT 1`；每文书最新快照即当前生效快照；无 `null`；`reused:true`）。

**`SnapshotVO`（10 字段冻结）**：`{ snapshotId, taskId, taskDocumentId, uniquePropositionSetId, uniqueRelationSetId, guidelineVersionId, contentHash, frozenAt: ISO 8601 string, snapshotJson: object, reused: boolean }`；`snapshotId = export_snapshots.id`。`SnapshotRepo` 列映射：`id→snapshotId`、`task_id→taskId`、`task_document_id→taskDocumentId`、`unique_proposition_set_id→uniquePropositionSetId`、`unique_relation_set_id→uniqueRelationSetId`、`guideline_version_id→guidelineVersionId`、`content_hash→contentHash`、`frozen_at→frozenAt`、`snapshot_json→snapshotJson`（`JSON` 解析/字符串化）、`reused` 由 service 根据来源置值。

### 3.6 `server/domain/` 共享 typedef 与 `proposition/`（已裁决 KD-Q2、KD-Q3、B1）

**`server/domain/types.js`（纯 JSDoc，无运行时代码）**：至少含 `CharRange`、`PropositionCandidate`、`Proposition`、`PropositionRef`、`UniquePropositionRef`、`TaskDocumentContext`、`ConflictResult`、`MappingResult`、`Conflict`、`ValidationIssue`、`ValidationReport`、`RelationGraph`、`EndpointRef`、`GuidelineTypesDTO`、`DiagramLayoutDTO`、`DiagramCheckReport`、`RoleReport`、`GranularityReport`、`GranularityConfig` 等 `@typedef`（字段在各节与包 `index.js` JSDoc 冻结；改字段只改本文件与对应单测）。冻结字段（KD-Q3-3.2）：`CharRange={start,end}`；`PropositionCandidate={start,end,text,primaryTypeId?,secondaryTypeId?,propCode?}`；`Proposition={id?,propCode,start,end,text,primaryTypeId?,secondaryTypeId?}`；`PropositionRef={id,start,end,text?}`；`UniquePropositionRef={id?,propCode,start,end,text?,primaryTypeId?,secondaryTypeId?}`；`TaskDocumentContext={sourceText,reasonStart,reasonEnd,textLengthUtf16}`；`RelationGraph={relCode?,typeCode:'S'|'A'|'M'|'J'|'I',endpoints:EndpointRef[],expression?,status?:'ACTIVE'|'PENDING_RELABEL'|'PENDING_TIE'|'REJECTED',dedupKey?}`（`status` 缺省按 `'ACTIVE'`）；`EndpointRef={kind:'PROPOSITION'|'RELATION',ref:string}`；`GuidelineTypesDTO={relationTypes:{code,minArity,maxArity,ordered}[], ...}`（缺省元数据 S/A 2 元有序、J/M/I ≥2 元无序）；`ConflictResult={ok,conflictPropCodes:string[],reason:string|null,range:{start,end}|null}`；`MappingResult={personalId:number,uniqueId:number|null,status:'MAPPED'|'PENDING_REMAP'}`；`Conflict={bizCode:string,targetKey:string,relCodes:string[],detail:string}`；`ValidationIssue={bizCode:string,path?,targetKey?,detail?,itemKey?,field?,minLength?:number,actualLength?:number}`。

**`CharRange`（`charRange.js`；UTF-16 码元闭开区间 `[start,end)`）**

| 方法 | 签名/语义 |
|---|---|
| `utf16Length` | `utf16Length(text: string) -> number`（`text.length`） |
| `isValidRange` | `isValidRange(range: {start,end}, bounds: number \| {minStart?: number, maxEnd: number}) -> boolean`：`bounds` 为数字时 `0<=start<end<=bounds`；传对象时 `bounds.minStart<=start<end<=bounds.maxEnd`（`minStart` 缺省 0）；零长/负区间/越界/非整数一律 false |
| `overlaps` | `overlaps(a, b) -> boolean`：`a.start < b.end && b.start < a.end`；相接 `[a,b)` 与 `[b,c)` 为 false；交叉/包含/相同为 true |
| `slice` | `slice(text, range) -> string`：`text.slice(range.start, range.end)` |
| `matchesSource` | `matchesSource(sourceText, range, text) -> boolean`：`sourceText.slice(start,end) === text` 严格相等（区分代理对/空白） |

- 前端 `frontend/domain/charIndex.js` 归 frontend-dev，**独立实现、不 require/import `server/`**；只共用 `[start,end)` UTF-16 契约与向量（`"😀".length===2`、`"a😀b"` 切片、`[0,1)` 与 `[1,2)` 相接、零长、`start=reasonStart`、`end=reasonEnd`、`end=reasonEnd+1`、全角/生僻字）；前端导出 `utf16Length/sliceByRange/isValidRange/rangesOverlap/clampRange/selectionToOffset/offsetToRange`（**归属**：frontend-dev；kernel 不导出）。
- `TaskDocumentContext = { sourceText: string, reasonStart: number, reasonEnd: number, textLengthUtf16: number }`；命题区间须 `reasonStart <= start < end <= reasonEnd` 且 `end <= textLengthUtf16`。

**`OverlapPolicy`（`overlapPolicy.js`；`= { checkCandidate, assertValidForLock, isOverlapping, conflicts }`）**

- `checkCandidate(candidate, doc, existing = []) -> ConflictResult`：按序校验并返回 `ConflictResult = { ok, conflictPropCodes: string[], reason: string|null, range: {start,end}|null }`：
  1. 区间非法（非整数、`start>=end`、`start<0`、`start<doc.reasonStart`、`end>doc.reasonEnd`、`end>doc.textLengthUtf16`）→ `{ok:false, conflictPropCodes:[], reason:'VALIDATION_OUT_OF_RANGE', range:{start:candidate.start,end:candidate.end}}`；
  2. `doc.sourceText.slice(start,end) !== candidate.text` → `{ok:false, conflictPropCodes:[], reason:'VALIDATION_NOT_VERBATIM', range:{start,end}}`；
  3. 与任一 `existing` 重叠（`start < e.end && e.start < end`，相接不算）→ `{ok:false, conflictPropCodes: 所有重叠命题的 propCode（按 existing 输入顺序去重）, reason:'VALIDATION_OVERLAP', range:{start,end}}`；
  4. 通过 → `{ok:true, conflictPropCodes:[], reason:null, range:null}`。
- `assertValidForLock(propositions, doc) -> ConflictResult`：批量锁定校验，**不抛异常**，只校验区间/原句/命题间重叠，不负责类型校验（`VALIDATION_TYPE_MISSING`/`VALIDATION_ELEMENT_TYPE_NOT_ALLOWED` 归 annotation service / FinalSetBuilder）；返回单个 `ConflictResult`。
- `isOverlapping(a, b) -> boolean`：同 `overlaps`；`conflicts(candidate, existing) -> number[]`：返回与 `candidate` 重叠的 `existing` 下标，升序，相接不算。
- 领域层不直接抛 HTTP：`checkCandidate/assertValidForLock` 返回 `ConflictResult`（含 `reason`/`range`）；服务层据此构造 422 `DomainError`（`data` 为 `issues`/`ValidationReport`/`range` 的形状归 backend，**归属**：backend）。

**`PropositionMappingPolicy`（`mappingPolicy.js`；`= { mapBySpan, recheckAfterRevision }`）**

- `mapBySpan(personal, unique) -> MappingResult[]`（与 `personal` 等长同序；`personal` 项 `{id:number,start,end,text?}`；`unique` 项 `{id:number,propCode?,start,end,text?}`；`MappingResult = { personalId:number, uniqueId:number|null, status:'MAPPED'|'PENDING_REMAP' }`）：
  1. 候选 = 与 personal 区间交集长度 `> 0` 的 unique 项（`overlapLen = max(0, min(end) - max(start))`）；
  2. 完全相等（`start` 与 `end` 均相等）的候选优先 → `MAPPED`；
  3. 否则取交集长度**严格最大**者 → `MAPPED`；
  4. 无候选或最大交集并列 → `{personalId, uniqueId:null, status:'PENDING_REMAP'}`（不猜、不按 id 兜底）。
- `recheckAfterRevision(oldUnique, newUnique, mappings) -> MappingResult[]`（输出与 `mappings` 同序等长）：先用同一区间匹配规则计算 `oldUnique → newUnique` 映射；对每个既有 mapping：① `uniqueId` 指向旧 unique 且旧 unique 映射到新 unique → `{personalId, uniqueId:newId, status:'MAPPED'}`；② 旧 unique 无对应，或原为 `PENDING_REMAP` → `{personalId, uniqueId:null, status:'PENDING_REMAP'}`。
- `PENDING_REMAP` 只产生 warning 提示（`WorkspaceWarning.code='WARN_PENDING_REMAP'`，**归属**：backend 组装 warning 对象，kernel 仅冻结码值语义），不抛错、不阻断；`PENDING_RELABEL`/`PENDING_TIE` 阻断属 backend 关系裁定校验。

**导出**：`server/domain/proposition/index.js` 再导出 `{ CharRange, OverlapPolicy, PropositionMappingPolicy }`。

### 3.7 `server/domain/relation/`（已裁决 KD-Q2、KD-Q3 §3.2–3.3、B3）

**导出**：`relationKeyPolicy.js`：`RelationKeyPolicy = { keyOf }`；`relationValidator.js`：`RelationValidator = { validate, validateType, validateNestingAndLogic, detectDuplicates, detectJmConflicts, computeKey }`；`index.js` 导出 `{ RelationValidator, RelationKeyPolicy, computeKey }`（`RelationValidator.computeKey` 为 `RelationKeyPolicy.keyOf` 的委托；`computeKey(typeCode, endpoints, guideline?)` 亦具名导出）。

**键格式（冻结）**：`typeCode + '|' + refs.join('|')`。`EndpointRef = { kind: 'PROPOSITION'|'RELATION', ref: string }`；命题端点 `ref` 为 `propCode`（`p1` 等）；嵌套关系端点 `ref` 为子关系 `relCode`（`r1` 等）；`relations[].relCode`、`layoutJson.nodes[].key` 与 `EndpointRef.ref` 同一命名口径（个人草稿临时 key 与提交后 `relCode` 的对应由 backend 服务层负责，**归属**：backend）。S/A 按输入端点顺序；J/M/I 将 `refs` 按 JS 字符串升序排序（`'p10'` 在 `'p2'` 前，稳定）；I 的"片段对多重集"不进入 dedupKey（键只含类型+无序命题对）；`RelationKeyPolicy.keyOf(typeCode, endpoints, guideline?)`，`guideline` 缺省或未含类型定义时用内置元数据（S/A 有序二元、J/M/I 无序 ≥2）。示例：`S|p1|p2`、`p1 -S-> p2` 的键 `S|p1|p2`（方向固定）；`A|p3|r1`；`J|p2|p4|p5`（无序排序后）。

**`validateType(relation, guideline) -> ValidationIssue[]`**：① 校验 `relation.typeCode` 为 `S/A/M/J/I` 且在 `guideline.relationTypes[].code` 存在，否则 `{ bizCode:'VALIDATION_RELATION_TYPE_NOT_ALLOWED', detail }`；② 校验端点数 `endpoints.length` 满足 `minArity <= n <= (maxArity ?? Infinity)`（S/A 为 2；J/M/I ≥2），否则 `{ bizCode:'VALIDATION_ARITY_INVALID', detail }`；通过返回 `[]`。

**`validate(input) -> ValidationReport`**：入参 `{ relations, propositions, guideline, stage: 'F3'|'F4', mode: 'SAVE'|'SUBMIT', options?: { maxDepth?: number } }`（`maxDepth` 缺省 5；`propositions` 既可传命题对象也可传 `propCode` 字符串，用于合法端点集合/图节点）。输出 `ValidationReport = { ok: boolean, issues: ValidationIssue[], warnings: ValidationIssue[], normalizedRelations: Array<RelationGraph & { dedupKey: string }> }`；`normalizedRelations[i] = { ...relations[i], dedupKey }`（不改变输入对象）。`ValidationIssue` 基字段 `{ bizCode, path?, targetKey?, detail?, itemKey?, field?, minLength?, actualLength? }`（统一用 `bizCode`，不用 `.code`；响应层 `action`/`reason` 归 backend，**归属**：backend）。
- 分级：F3 结构性问题（类型不允许/元数不合法/嵌套不一致/端点非法/重复键）判 `issues`（`ok = issues.length === 0`）；J/M 冲突在 F3 仅入 `warnings`、不影响 `ok`。F4 全部问题（含 J/M 冲突）入 `issues`，`warnings = []`；`mode` 不改变分级。
- 6 类错误码：`VALIDATION_RELATION_TYPE_NOT_ALLOWED`（`validateType`）、`VALIDATION_ARITY_INVALID`（`validateType`）、`VALIDATION_NESTING_INCONSISTENT`（自引用/环/嵌套深度超过 `maxDepth`）、`VALIDATION_ENDPOINT_INVALID`（端点不在 `propositions` 中、未知端点或 kind/ref 不匹配、非法的子关系引用）、`VALIDATION_DUPLICATE_RELATION_KEY`（`detectDuplicates`）、`VALIDATION_JM_AMBIGUOUS`（`detectJmConflicts`）。
- `relations` 为空 → `{ ok:true, issues:[], warnings:[], normalizedRelations:[] }`；**不产生 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`**（该码只归 `DiagramConsistencyChecker`）。
- `detectDuplicates(relations) -> Conflict[]`：按 `computeKey` 分组，同键多于 1 条合并为一个 `Conflict = { bizCode:'VALIDATION_DUPLICATE_RELATION_KEY', targetKey: key, relCodes: string[], detail: string }`；`detectJmConflicts(relations) -> Conflict[]`：同元数且端点键相同的有序端点对同时存在 `J` 与 `M` → `Conflict = { bizCode:'VALIDATION_JM_AMBIGUOUS', targetKey: 'J|' + refs.join('|'), relCodes, detail }`（`targetKey` 取 J 形式键）。
- `validateNestingAndLogic` 为 `validate` 内部嵌套/环检测子函数（同时具名导出供单测定向调用）：嵌套只允许 `kind:'RELATION'` 指向已定义的子关系 `relCode`，禁止自引用与环，嵌套深度超过 `maxDepth` 报 `VALIDATION_NESTING_INCONSISTENT`。

### 3.8 `server/domain/diagram/`（已裁决 KD-Q2 §2.2–2.4；B3；B5）

**导出**：`deriveRoles.js`：`deriveRoles(input) -> RoleReport`；`diagramConsistencyChecker.js`：`DiagramConsistencyChecker = { check }`；`index.js` 导出 `{ deriveRoles, DiagramConsistencyChecker, DIAGRAM_CHECK_IDS }`。`DIAGRAM_CHECK_IDS` 冻结 6 值：`BR-56.PROP_NODE_COUNT`、`BR-56.REL_NODE_COUNT`、`BR-56.EDGE_MATCH`、`BR-56.NO_ISOLATED`、`BR-87.ROLE_GRAPH`、`BR-56.EMPTY_DECLARATION`；`failedChecks` 为未通过且未 `skipped` 的 `checks[].id`，保持 `checks` 固定顺序。

**`deriveRoles`（B3 已裁决）**

- 输入 `{ relations }`；输出 `RoleReport = { roles: Record<propCode, 'CONCLUSION'|'PREMISE'|'SUB_CONCLUSION'|'UNDETERMINED'>, roots: string[], cycles: string[][] }`。
- 顶点为命题（`propCode`）；只采用 `status` 为 `ACTIVE` 或缺省的关系（`PENDING_RELABEL`/`PENDING_TIE`/`REJECTED` 不建立有效 S/A 边；`PENDING_RELABEL/PENDING_TIE` 传播 `UNDETERMINED`，见下）。
- `S` 边方向：`S(endpoints[0] -> endpoints[1])` 表示 `endpoints[0]` 支持 `endpoints[1]`（`from=endpoints[0].ref`, `to=endpoints[1].ref`）；`A(endpoints[0] -> endpoints[1])` 表示 `endpoints[0]` 反对 `endpoints[1]`；A/J/M/I 均不改变角色。
- 角色：仅被 S 指向且无出向 S → `CONCLUSION`；有出向 S 且未被 S 指向 → `PREMISE`；既被 S 指向又有出向 S → `SUB_CONCLUSION`；不参与任何有效 S 路径（孤立命题、仅经 `PENDING_RELABEL`/`PENDING_TIE` 相连且无其他有效 S 路径、仅出现在 A 边）→ `UNDETERMINED`。`roots` = 所有 `CONCLUSION` 的 `propCode` 按字典序升序数组。
- `cycles`：取 S/A 有向边构成的有向环（长度 ≥ 2 或自环），每个环为 `propCode` 数组，按环内最小 `propCode` 起点的最小字典序旋转后去重、输出升序。嵌套关系不额外增加角色顶点、不产生额外 S 传播（简化口径；端点 `kind:'RELATION'` 递归展开仅用于校验/展示场景）。
- 空关系 → `{ roles:{}, roots:[], cycles:[] }`。

**`DiagramLayoutDTO` 与布局约定（冻结字段；前端只消费、不构造外层）**

- `DiagramLayoutDTO = { ownerType: 'ANNOTATION_VERSION'|'UNIQUE_RELATION_SET'|'ADJUDICATION_DRAFT', ownerId: number, layoutJson: { nodes: {key: string, x: number, y: number}[], edges: {from: string, to: string, type: 'S'|'A'|'M'|'J'|'I'}[], canvasW?: number, canvasH?: number, zoom?: number }, layoutVersion: number, renderedJson?: object|null, diagramHash?: string|null }`。
- `layoutJson` 缺省：`canvasW=1000`、`canvasH=720`、`zoom=1.00`（范围 `[0.25,4.0]`；越界时服务端 422 还是裁剪归 backend `saveAnnotationDiagram`，**归属**：backend）；`nodes[].key` 命题用 `propCode`、关系用 `relCode`（`p*` 为命题；否则若出现在 `relations[].relCode` 则关系，否则按命题）；坐标单位 `x/y` 为画布像素、左上原点；`layoutJson.nodes[].key` 与 `EndpointRef.ref`、`relations[].relCode` 同一命名口径。`edges` 期望：每条关系每个端点恰一条 `{from: relationKey（relCode，缺省按 r{index+1}）, to: 命题 propCode 或嵌套关系 relCode, type: relation.typeCode}`；`edgeCount = Σ endpoints`；空关系时 `edges=[]`、`nodes` 仅命题。`DiagramLayoutDTO` 读侧返回 `PropositionVersionDTO.layout` / `FinalResultDTO` 布局 / workspace 布局；写侧只传 `{ layoutJson, layoutVersion? }`，响应 `AnnotationDiagramVO{layoutJson,layoutVersion,diagramHash?,savedAt}`、`WorkbenchDiagramVO{adjudicationId,layoutVersion,diagramHash,savedAt}`（**归属**：backend 接口与 VO 字段，按 BE spec/answers）。
- `layoutVersion` 缺省 `1`（DDL `DEFAULT 1`）与并发语义（失配 409）归 backend；`renderedJson` 为服务端生成校验摘要对象或 `null`。

**`DiagramConsistencyChecker.check(input) -> DiagramCheckReport`**

输入 `{ propositions, relations, layout, stage: 'F3'|'F4', declareNoRelation: boolean, noRelationReason?: string }`；`layout` 为 `DiagramLayoutDTO`/`layoutJson` 或 `null`（缺省按无布局降级：`layoutPropNodeCount = propositionNodeCount`、`layoutRelNodeCount = relationNodeCount`、`missingEdges = []`、`dangling = []`，仍做角色图/孤立/空关系校验；`diagramHash` 的 `layoutNodeCoords` 取 `[]`）。`propositionNodeCount = propositions.length`，`relationNodeCount = relations.length`。

6 个 check（固定顺序；不可得项 `{passed:true, skipped:true}`，`checks` 恒 6 项，`{id, passed, skipped?, detail?}`）：

| id | 失败条件 | 说明 |
|---|---|---|
| `BR-56.PROP_NODE_COUNT` | `layoutPropNodeCount !== propositionNodeCount` | 空关系声明通过后仍检查此项 |
| `BR-56.REL_NODE_COUNT` | `layoutRelNodeCount !== relationNodeCount` | 每条 S/A/J/M/I 关系恰 1 个关系图元，嵌套关系独立计数；空关系须 0 |
| `BR-56.EDGE_MATCH` | `edgeCount !== Σ endpoints` 或 `missingEdges.length>0` 或 `dangling.length>0` | 与 layout 比对（`missingEdges`/`dangling` 为 `from->to` 字符串）；`layout=null` 时按输入关系判定恒过 |
| `BR-56.NO_ISOLATED` | 关系非空且存在未出现在任何关系端点的命题（含嵌套展开可达）→ `isolated[]` 非空 | 空关系且声明有效时 `skipped:true, passed:true`；`isolated[]` 为命题 key 升序字符串 |
| `BR-87.ROLE_GRAPH` | 关系非空且 `roots.length !== 1` 或 `cycles.length > 0`（无根/多根/成环） | 空关系且声明有效时 `skipped:true, passed:true` |
| `BR-56.EMPTY_DECLARATION` | `relations.length === 0` 且不满足 `declareNoRelation === true && noRelationReason.trim().length >= 10` | 关系非空时 `skipped:true, passed:true` |

- 空关系（`relations.length===0`）且声明有效：仍校验 `BR-56.PROP_NODE_COUNT`、`BR-56.REL_NODE_COUNT`、`BR-56.EDGE_MATCH`（空关系下后两项恒真；若 layout 仍有多余关系图元/边则相应 check 失败），`NO_ISOLATED`/`ROLE_GRAPH` `skipped:true, passed:true`，`isolated:[]`、`roleGraph:{roles:{},roots:[],cycles:[]}`；`EMPTY_DECLARATION` 通过；若 `PROP_NODE_COUNT` 失败仍报不一致。
- `failedChecks = checks.filter(c => c.passed === false).map(c => c.id)`（保持固定顺序，`skipped:true` 不计入）；`consistent = failedChecks.length === 0`。
- `bizCode` 优先级（仅 3 级）：① 空关系未声明或理由去空白后长度 `<10` → `'VALIDATION_EMPTY_RELATION_NOT_DECLARED'`；② 否则仅 `BR-87.ROLE_GRAPH` 失败 → `'VALIDATION_ROLE_GRAPH_INVALID'`；③ 否则 `failedChecks` 非空 → `'VALIDATION_DIAGRAM_INCONSISTENT'`；全部通过 → `null`。同含 `ROLE_GRAPH` 与其他失败 → 按 ③，`failedChecks` 仍列全部失败项。
- `diagramHash = sha256(canonicalStringify({ propositionNodeCount, relationNodeCount, edges, layoutNodeCoords, roleGraph.roots }))`（64 位小写 hex；`edges` 为期望边按 `from,to` 升序，`layoutNodeCoords` 为 `layout.layoutJson.nodes` 的 `[{key,x,y}]` 按 `key` 升序，`layout=null` 取 `[]`；坐标变化必然改变 hash；同一输入同值）。
- `DiagramCheckReport`（14 字段冻结）：`{ consistent: boolean, propositionNodeCount: number, relationNodeCount: number, edgeCount: number, layoutPropNodeCount: number, layoutRelNodeCount: number, isolated: string[], missingEdges: string[], dangling: string[], roleGraph: { roles: Record<string,string>, roots: string[], cycles: string[][] }, checks: {id: string, passed: boolean, skipped?: boolean, detail?: string}[], failedChecks: string[], diagramHash: string, bizCode: string|null }`。
- 分级：F3 结果交服务层降级为 `WorkspaceWarning`/提示不阻断保存；F4 失败 `throw new DomainError(422, report.bizCode, report)`（`data = 完整 DiagramCheckReport`，前端按 `failedChecks` 定位）。两阶段均为同一函数，字段一致。

### 3.9 `server/domain/granularity/`（已裁决 KD-Q3，B1）

**导出（CommonJS + JSDoc，`server/domain/granularity/index.js`）**：`computePropositionGranularity({ versions, config? }) -> GranularityReport`、`computeRelationStructureGranularity({ versions, baselinePropSetId, config? }) -> GranularityReport`、`DEFAULT_GRANULARITY_CONFIG`、`GRANULARITY_STAGE`、`GRANULARITY_HINT_CODE`；实现分 `proposition.js`/`relationStructure.js`/`dp.js`；不新增 `server/package.json` 依赖/构建链。

**配置与常量（冻结）**

- `DEFAULT_GRANULARITY_CONFIG = { weights: { boundary: 0.4, label: 0.3, relationStructure: 0.3 }, subWeights: { type: 0.4, direction: 0.3, arity: 0.15, nesting: 0.15 }, thresholdPercent: 10, thetaMatch: 0.5, algorithmVersion: 'g1' }`；`config?` 为局部覆盖（`weights`/`subWeights` 内层可为部分字段，未给字段回退默认）。
- `GRANULARITY_STAGE = { PROPOSITION_STRUCTURE: 'PROPOSITION_STRUCTURE', RELATION_STRUCTURE: 'RELATION_STRUCTURE' }`；`GRANULARITY_HINT_CODE = 'HINT_GRANULARITY_DIVERGENCE'`。`GranularityStage = 'PROPOSITION_STRUCTURE'|'RELATION_STRUCTURE'`。

**算法规则（冻结）**

- 阶段：命题版调用 `computePropositionGranularity`（`stage='PROPOSITION_STRUCTURE'`）；关系版调用 `computeRelationStructureGranularity`（`stage='RELATION_STRUCTURE'`；`baselinePropSetId` 按调用方传入，不改变结构分规则）。
- 有效权重：命题版 `weights = { boundary: wb/(wb+wl), label: wl/(wb+wl), relationStructure: 0 }`（默认 `0.4/0.7, 0.3/0.7, 0`），`relationStructure` 维度恒 0（满分 100）；关系版 `weights = { boundary: 0, label: 0, relationStructure: 1 }`，`subWeights` 按 `type+direction+arity+nesting` 归一，归零则均 0。`sourceWeights` 恒为 `config.weights` 原值（默认 `0.4/0.3/0.3`）；`weightsNormalized = weights` 与 `sourceWeights` 任一差值 `>1e-9`（默认命题版为 true，关系版为 true）。
- `pairs`：`base = versions[0]`（按调用方顺序，不重排），每个其余版本与 `base` 组成一对（`pairs.length = max(0, versions.length - 1)`；单版本/空版本 `pairs=[]`，顶层 `diffPercent=0`、`exceeded=false`、`hintCode=null`）；顶层 `diffPercent = pairs.length ? max(pairs[].diffPercent) : 0`；`exceeded = pairs.some(p => p.exceeded)`；`hintCode = exceeded ? GRANULARITY_HINT_CODE : null`；`pair.exceeded = pair.diffPercent > thresholdPercent`（严格大于：10 不超、10.01 超）；`diffPercent` 不做隐式四舍五入；`blocking` 恒为字面量 `false`（只提示、不阻断、不预选），不参与 `RelationValidator`/`DiagramConsistencyChecker`。
- 相同版本：`diffPercent=0`、`exceeded=false`、`hintCode=null`、`blocking:false`；交换两个版本后分数对称（浮点容差 `1e-9` 内一致）。
- 维度：`boundary`（边界差异）；`label`（标签差异：主类+次类全同=0，仅主类同=0.5，其余=1）；`relationStructure`（关系结构：`type/direction/arity/nesting` 综合）；在各版本对齐的命题/关系对上求均值（无匹配按 1 计）。
- 匹配：`IoU = overlapLen / unionLen`（区间 `[start,end)`），`IoU >= thetaMatch`（默认 0.5）视为可匹配，匹配代价 `1 - IoU`；采用保序 DP（按 `start` 升序；`dp[i][j]` 允许跳过任一侧但顺序不可交叉）；输出 `detail: { matchedCount, unmatchedBase, unmatchedOther }`（DP 主输出附带）。
- `GranularityReport`（设计 6-2 `:614-629` 逐字字段）：`{ algorithmVersion, stage: 'PROPOSITION_STRUCTURE'|'RELATION_STRUCTURE', diffPercent:number, thresholdPercent:number, exceeded:boolean, blocking:false, hintCode:'HINT_GRANULARITY_DIVERGENCE'|null, weights:{boundary,label,relationStructure}, sourceWeights:{boundary,label,relationStructure}, weightsNormalized:boolean, pairs: { baseVersionId:number, otherVersionId:number, diffPercent:number, exceeded:boolean, components:{boundary:number|null, label:number|null, relationStructure:number|null} }[], detail?:{matchedCount:number, unmatchedBase:number, unmatchedOther:number} }`；命题版 `components.relationStructure:null`、关系版 `components.boundary:null`/`label:null`；`detail` 按主对齐 DP 输出；`algorithmVersion` 透传配置（默认 `'g1'`）。

---

## 4. 分期实施计划（对齐设计 8.1 P1–P4）

| 阶段 | 任务 | 交付物与完成判据 |
|---|---|---|
| **P1（M1）** | T1 → T2；T3、T4 → T5；T6（可与 T1 并行） | `kernel/http` 60 码全表 + `ServiceResult`/`DomainError`/`send`/`traceMiddleware`；`kernel/tx` `createTxKernel(pool)`；`domain/proposition\|relation\|diagram\|granularity` 纯函数与 typedef；单测见 §5；`server/domain/**` 不得 `require('mysql2'\|'express'\|'../db')`；测试目录由 qa P1 T1 提供骨架（未就绪时 `node --test <file>` 直接跑） |
| **P2（M2）** | T7、T8 | `kernel/identity` 7 方法 + `TaskAccessPort` 契约（`resolveTaskDocumentId`/`check` + `AccessDecision.taskStatus`）；`kernel/audit` 3 方法 + 13 字段映射；依赖 `users.can_export`/新 `audit_logs` DDL（db-migration）、`TaskAccessPort` 实现（backend task 模块） |
| **P3（M3）** | T9、T10 | `kernel/snapshot`（`freeze`/两查询、SnapshotSource 9 字段、SnapshotVO 10 字段、404 `NOT_FOUND_UNIQUE_SET`）；联调缺陷修复（TC 判据、并发同 key 等）；依赖 `export_snapshots` DDL、backend `buildFinalSnapshotSource` 与 UC-12 提交事务接线、qa L2–L3 报告 |
| **P4（M4）** | T11；T12（条件，lead 指派才做） | `domain/granularity` 教学复用验收（F3/F4/教学输出逐字段一致、`blocking` 恒 false、同 `compute*` 函数与 `HINT_GRANULARITY_DIVERGENCE`）；教学模块由 backend/frontend 落地 |

启动顺序：先 T1 → T3/T4/T6（并行）→ T5 → T2；P1 闭环后 P2 T7/T8 → P3 T9/T10 → P4 T11。旧 `GET /admin/audit-logs` 等改造与 `audit_logs` 切表由 backend 与 db 同批，不归本计划。

---

## 5. 测试与验收（L1 单测：12 文件，`tests/unit/{kernel,domain}/`）

统一约定（QA-Q1 已确认）：Node ≥22（本地 v24.18.0；CommonJS + JSDoc）；`node:test` + `node:assert/strict`；零外部依赖、不连库、不读 `TEST_DB_*`；fake tx/conn/port 在测试文件内联；命令 `npm --prefix tests run test:unit`（或 `node --test --test-concurrency=1 tests/unit/`；未装依赖直接 `node --test <file>`）；测试文件归本角色唯一 owner。

| 测试文件 | 关键断言（按最终裁决更新） |
|---|---|
| `tests/unit/kernel/http.test.js` | 60 码全表 100% 覆盖（401×3/403×7/404×5/409×17/410×5/422×22/500×1，含第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`→410）、未知码/不匹配 `DomainError` 抛 `Error`；`ServiceResult.ok/fail`；`newTraceId` 32 hex；`traceMiddleware` 合法入站复用转小写、非法/缺失重建、`X-Trace-Id` 回写；`send` 四分支（DomainError/Error 500 不泄堆栈/成功 200/失败 `code===httpStatus`、`headersSent` 不重写）；`notFoundHandler` 404 `NOT_FOUND_TASK`+`{method,path}` |
| `tests/unit/kernel/tx.test.js` | fake conn：成功 COMMIT、抛错/`ok:false` ROLLBACK、`finally` release、commit/rollback 故障不吞；`assertIdempotencyKey` 1/64 通过、缺失/空/65→422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED{field}`；`requestHash` 64 hex、键序无关、payload/`operatorId`/`cmd` 变则变、数组保序（固定向量）；`canonicalStringify` 省略 undefined/无空白；`assertVersion` 失配 409 `CONFLICT_VERSION_STALE{expected,current,field}`；`idempotencyStore.find/save` SQL 列 `scope/scope_key/idem_key/request_hash/result_json`、1062 同 hash 视为成功不覆盖、异 hash 409、`IDEMPOTENCY_SCOPES` 7 值及 scopeKey 映射 |
| `tests/unit/kernel/identity.test.js` | 7 方法成功/失败码（401 `AUTH_REQUIRED`/`ACCOUNT_DISABLED`，404 `NOT_FOUND_TASK_DOCUMENT`，403 全部 7 码）；`inTx:false` resolve 失败信封、`inTx:true` 抛 `DomainError`；端口 `resolveTaskDocumentId` 缺失/返回 null→404、`check` 收到正确 `taskDocumentId/action`；`AccessDecision.taskStatus` 必填并进入 9 字段 grants；`assertTaskMember` 8 字段；`assertCanCreateTask/ManageTask` 账号级（roles creator/admin）；`assertCanExport` 账号级（`can_export=1` 或 roles 含 creator，admin 无豁免，失败 `FORBIDDEN_CANNOT_EXPORT`）；`assertGuideAdmin` 仅 admin；无效 `action`/`stage` 抛 `TypeError`；`assertCanAdjudicate` 必填 `documentId`/`stage`；fake pool 计数断言不查业务表；失败 `data:{reason,conflictRole}` |
| `tests/unit/kernel/audit.test.js` | `record` 用传入 tx、返回 `{auditId}`、repo 异常冒泡不吞；`recordDeniedOutsideTx/recordOutsideTx` conn 缺失回退 pool、内部异常不外抛；`AUDIT_EVENT_TYPES` 10 值、`AUDIT_RESULTS` 4 值均覆盖；13 列 snake_case 映射（`operatorId→operator_id`、`operatorRole→operator_role`、`before/after→before_json/after_json`、`traceId→trace_id` 等）；`traceId` 回退顺序 event→`getCurrentTraceId()`→`newTraceId()`；无 UPDATE/DELETE 导出；`entityType` 必填 |
| `tests/unit/kernel/snapshot.test.js` | `freeze` 首次 `reused:false`、同 unique set 再调 `reused:true` 不新增行、1062 回读 `reused:true`、1452→404 `NOT_FOUND_UNIQUE_SET`、缺 `uniqueRelationSetId`→404；`frozen_by=source.frozenBy`、`snapshot_json` 含 `diagramHash` 且 `contentHash` 不改、`export_snapshots` 无 `diagram_hash` 列；`loadByUniqueRelationSet`/`findActiveByDocument` 命中/`null`/`reused:true`；SnapshotVO 10 字段、`frozenAt` ISO；只 INSERT/SELECT；编程错误 `TypeError` |
| `tests/unit/domain/charRange.test.js` | `utf16Length`（`"😀".length===2`、`"a😀b".length===4`）；`isValidRange` 零长/负区间/越界/非整数、`start=minStart`、`end=maxEnd`、全角/生僻字/代理对边界（共享向量：`[0,1)+[1,2)`、`[0,2)`、`start=reasonStart`、`end=reasonEnd`、`end=reasonEnd+1`）；`overlaps` 相接 false、交叉/包含/相同 true；`slice`/`matchesSource` 严格回环（拆代理对不相等） |
| `tests/unit/domain/overlapPolicy.test.js` | `checkCandidate` 顺序：越界→`VALIDATION_OUT_OF_RANGE`、非原句→`VALIDATION_NOT_VERBATIM`、重叠→`VALIDATION_OVERLAP` 且 `conflictPropCodes` 列出全部重叠 propCode（相接不算）；成功 `ConflictResult{ok:true,conflictPropCodes:[],reason:null,range:null}`；`existing=[]` 缺省；`assertValidForLock` 不抛异常、返回 `ConflictResult`；`isOverlapping`、`conflicts` 返回升序下标；不处理类型校验 |
| `tests/unit/domain/mappingPolicy.test.js` | `mapBySpan` 等长同序：完全相等优先 `MAPPED`、交集长度严格最大 `MAPPED`、无候选或最大交集并列 → `PENDING_REMAP/uniqueId:null`；`recheckAfterRevision` 按 oldUnique→newUnique 映射：旧 unique 映射到新 unique→`MAPPED`、无对应或原 `PENDING_REMAP`→`PENDING_REMAP`；`PENDING_REMAP` 不抛错；`MappingResult` 三字段 |
| `tests/unit/domain/relationKey.test.js` | `computeKey` 与 `RelationKeyPolicy.keyOf` 一致；`S\|p1\|p2`、`A\|p3\|r1`、`J\|p2\|p4\|p5`；S/A 顺序敏感、J/M/I 排序（`'p10'` < `'p2'`）、重复端点；I 不把片段多重集入键；`guideline` 缺省内置元数据回退；`RelationValidator.computeKey` 委托 |
| `tests/unit/domain/relationValidator.test.js` | `validateType` 类型/元数（S/A=2、J/M/I≥2，含 maxArity）；`validate` 输入结构/默认 `maxDepth=5`；6 码（`VALIDATION_RELATION_TYPE_NOT_ALLOWED`/`ARITY_INVALID`/`NESTING_INCONSISTENT`（自引用/环/超深）/`ENDPOINT_INVALID`/`DUPLICATE_RELATION_KEY`/`JM_AMBIGUOUS`）均断言；F3 结构问题入 `issues`、J/M 仅入 `warnings` 不影响 ok；F4 J/M 入 `issues` 且 `ok=false`、`warnings=[]`；`issues[].bizCode`；`normalizedRelations[i].dedupKey` 且不改输入；`detectDuplicates`/`detectJmConflicts` 返回 `Conflict{bizCode,targetKey,relCodes,detail}`（JM targetKey 为 `J\|...`）；空关系 `{ok:true,issues:[],warnings:[],normalizedRelations:[]}`、不产 `VALIDATION_EMPTY_RELATION_NOT_DECLARED` |
| `tests/unit/domain/diagram.test.js` | `failedChecks` 全 6 值（含 `BR-56.EMPTY_DECLARATION`）与固定顺序、`skipped` 不算失败；空关系未声明或理由去空白<10→`VALIDATION_EMPTY_RELATION_NOT_DECLARED`；声明有效时跳过 NO_ISOLATED/ROLE_GRAPH、仍检 PROP_NODE_COUNT（失败仍报不一致）；仅 ROLE 失败→`VALIDATION_ROLE_GRAPH_INVALID`；其余（含 ROLE+其他）→`VALIDATION_DIAGRAM_INCONSISTENT`；`DiagramCheckReport` 14 字段齐全；`layout=null` 降级规则；`diagramHash` 同输入同值、坐标变化必变；`deriveRoles` 4 角色（仅被 S 指向=CONCLUSION、仅指出=PREMISE、双向=SUB_CONCLUSION、孤立/A-only/`PENDING_RELABEL`/`PENDING_TIE`=UNDETERMINED）、S/A 方向、J/M/I 不改角色、I 不增顶点、roots 升序、cycles 有向环（含 A 环）；F3/F4 同函数一致 |
| `tests/unit/domain/granularity.test.js` | 报告字段/枚举逐字同设计 6-2（`pairs[].components`、`detail`）；`GRANULARITY_STAGE`/`GRANULARITY_HINT_CODE`；`DEFAULT_GRANULARITY_CONFIG` 默认值；局部覆盖（weights/subWeights 部分字段回退）；命题版 `weights` 归一（`0.4/0.7≈0.5714…,0.3/0.7≈0.4286…,0`）、`sourceWeights` 原值 `{0.4,0.3,0.3}`、`weightsNormalized=true`、`components.relationStructure:null`；关系版 `weights={0,0,1}`、`components.boundary:null`/`label:null`、subWeights 归一；相同版本零差异；交换对称；`pairs` 以 `versions[0]` 为 base、数量 `max(0,n-1)`、单版本空 pairs；IoU≥0.5 匹配（0.5 边界）、保序 DP、`detail` 三字段；标签全同/仅主同/其余 `0/0.5/1`；`diffPercent=10` 不超、`10.01` 超并 `hintCode='HINT_GRANULARITY_DIVERGENCE'`；`blocking` 恒 `false`；`algorithmVersion` 透传 |

集成/L2–L3 边界（`tests/unit/` 超纲，归 qa）：TC-UC12-01～17、TC-UC11-10、TC-UC12-12 并发同 key、TC-UC12-04a/b/c 的 409/422 `data` 形状（`blockingItems`/`DiagramCheckReport`/`ValidationReport`/`{issues}`）；集成/契约测试统一使用测试库 `argument_annotator_v2_test`。本角色不写 qa 测试，只在失败后按 `file:line` 修 kernel/domain（T10）。

---

## 6. 依赖、假设与契约缺口

### 6.1 依赖与假设（已确认/已裁决）
- 运行环境：Node ≥22（本地 v24.18.0；CI Node 24），CommonJS + JSDoc；`server/package.json` 不新增依赖；`node:test` + `node:assert/strict`。
- `server/kernel/**` 可 `require('../http/errors')` 等内部模块与 `node:crypto`/`node:async_hooks`；`server/domain/**` 不得 `require('mysql2'|'express'|'../db')`，仅纯函数 + Node 内置。
- `TaskAccessPort` 由 backend task 模块实现（`resolveTaskDocumentId` + `check`，含 `taskStatus`）；`frozenBy` 由 backend `buildFinalSnapshotSource` 传入；DDL 列以 `database/schema_v2.sql` 为唯一真源（DB-Q5 已确认：无额外列，`export_snapshots` 无 `diagram_hash`）；旧 `audit_logs` 路由由 backend 与 db 同批切换；测试库统一 `argument_annotator_v2_test`。
- 跨端约定：`server/domain/proposition/charRange.js` 与前端 `frontend/domain/charIndex.js` 独立实现，互不 require，只共享契约与向量。

### 6.2 契约缺口 / 文档不一致（全部已裁决（2026-12-28）/已确认）

| # | 事项 | 证据（原状态/不一致点） | 状态与最终裁决（2026-12-28） |
|---|---|---|---|
| ① | `ServiceResult<T>`、`DomainError` 的字段、`traceId` 生成与长度、`send` 对 `DomainError`/普通 `Error` 的兜底未在设计正文定义 | 最终 `:406` 仅"返回 ServiceResult<T>"；shape 仅见 R3 注册表 §2.5；伪代码 `:529-597` 用 `throw new DomainError(status,'CODE',data?)`；`trace_id CHAR(32)`（DDL `:941`） | **已裁决（2026-12-28）/已确认**：采用 KD-Q1 §1.1 冻结形状（成功 `{ok:true,code:0,bizCode:'OK',message,data,traceId}`；失败 `{ok:false,httpStatus,code(=HTTP),bizCode,message,data:object\|null,traceId}`）；`DomainError(status,bizCode,data)` 且 `status===httpStatusOf(bizCode)`；`traceId` 32 位小写 hex、入站 `X-Trace-Id` 合法复用并回写；`send` 四分支（DomainError/普通 Error→500 `INTERNAL_ERROR`/成功/失败）；500 必带 traceId。 |
| ② | `PermissionService` 除 `assertCanAdjudicate` 外 6 个方法只有名称，无参数/返回/失败码；`assertCanAdjudicate(taskId, documentId)` 与 `TaskAccessPort.check(userId, taskDocumentId, action)` 之间的 `taskDocumentId` 解析责任未定；`AccessDecision` 缺 `taskStatus`；旧 `annotations*` 410 的 bizCode 待定 | 设计 3.3 `:164`、6.8.1 `:601`、表 6-2 I-1 `:425`、表 6-4 `:454`；B2 补充 | **已裁决（2026-12-28）**（B2 + 用户接受的 B2 补充登记）：`TaskAccessPort` 增 `resolveTaskDocumentId(taskId,documentId)`（`check` 冻结签名不变）；`AccessDecision` 增必需字段 `taskStatus:TaskStatus`；7 方法统一入参/返回/失败码（§3.3），默认 resolve 失败 `ServiceResult`、`inTx:true` 抛 `DomainError`；`assertCanCreateTask/assertCanManageTask` 账号级（roles 含 `creator`/`admin`）；`assertCanExport` 账号级（`can_export=1` 或 roles 含 `creator`，"任务创建者"按 `creator` 角色）；`assertCanAnnotate` 失败含 `FORBIDDEN_NOT_ANNOTATOR`，`assertTaskMember` 失败仅 `FORBIDDEN_NOT_MEMBER`，`assertGuideAdmin` 仅 `admin`；**新增第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`（410 组）纳入 `kernel/http/errors.js`、bizCode 表与 `http.test.js` 全表断言（59→60）**。 |
| ③ | 领域输入/输出类型与子函数签名未冻结（`PropositionCandidate`/`TaskDocumentContext`/`Proposition`/`PropRef`/`UniquePropositionRef`/`MappingResult`/`EndpointRef`/`RelationGraph`/`ValidationIssue` 等）；`OverlapPolicy` 子函数签名；`RelationValidator` 子函数参数、`RelationKeyPolicy.keyOf` 与 `computeKey` 关系、`I` 的"片段对多重集"如何进入键；`DiagramLayoutDTO`/`DiagramCheckReport`/`deriveRoles` 算法与 `layout=null`；`granularity` 默认配置/权重/`pairs` 结构 | 设计 `:171-173`、`:329-332`、`:351-355`、`:358-366`、`:430-431`、`:504-506`、`:614-629`；补充仅见 R2 修补 §3.1/§3.3、R3 注册表 | **已裁决（2026-12-28）**（KD-Q2/Q3、B1/B3）：typedef 统一落 `server/domain/types.js`（纯 JSDoc）；`CharRange{utf16Length,isValidRange,overlaps,slice,matchesSource}`；`OverlapPolicy{checkCandidate(candidate,doc,existing=[]),assertValidForLock,isOverlapping,conflicts}`，`conflicts` 返回重叠 existing 下标升序、`assertValidForLock` 不抛错返回 `ConflictResult`；`MappingResult` 精确相等优先/严格最大交集/否则 `PENDING_REMAP`（`WARN_PENDING_REMAP` 仅 warning）；`RelationValidator` 导出含 `validateType`，`computeKey` 委托 `RelationKeyPolicy.keyOf`，键格式 `typeCode\|refs`（S/A 有序、J/M/I 排序、I 多重集不入键）；`deriveRoles` 按 B3 算法（S 定角色、A/J/M/I 不改角色、A 参与环、PENDING_*→UNDETERMINED 除非另有有效 S 路径、仅 ACTIVE 参与）；`DiagramCheckReport` 14 字段/6 check 固定顺序/`layout=null` 回退输入计数并跳过布局比对；`granularity` 默认配置与 `pairs[].components`/`detail` 逐字同 6-2。 |
| ④ | bizCode/细节文本不一致：(a) `NOT_FOUND_UNIQUE_SET` R3 注册表 I-9 写 409 vs 表 6-8 归 404；(b) 空关系豁免后"仍校验命题图元数"（表 6-8 `:503`）vs "仍校验前三"（R3 §3.2）；(c) `request_hash` 组成：伪代码 `sha256(canonical({operatorId,taskId,documentId,cmd}))` vs DDL 注释 `operatorId+route+body`；(d) `AuditEvent.traceId` 必填但伪代码 `record` 调用未传 `traceId`、`entityType` 必填而 DDL 可空；(e) `SnapshotSource.diagramHash` 无对应表列 | 表 6-8 `:507`；`:503`；`:537` vs DDL `:945`；`:434` vs 伪代码 `:590`；DDL `:916-918` | **已裁决（2026-12-28）**：(a) 以表 6-8 为准 `NOT_FOUND_UNIQUE_SET`→**404**（B5）；(b) 空关系声明有效时仍校验 `PROP_NODE_COUNT`/`REL_NODE_COUNT`/`EDGE_MATCH`（空关系下后者通常真，但 layout 多余图元/边仍失败），跳过 `NO_ISOLATED`/`ROLE_GRAPH`；(c) `request_hash` 按**伪代码 6-1**，`canonicalStringify` 键排序无空白、`cmd` 整体纳入（含 `idempotencyKey`），backend 复用 `requestHash`（B4）；(d) `AuditEvent.traceId` 可选，按 `event.traceId→getCurrentTraceId()→newTraceId()` 兜底并恒写 32 hex；`entityType` 事件必填、列可空；401/403→`ACCESS_DENIED/DENIED`、409 `CONFLICT_PENDING_ITEMS`→`REJECTED`、其他 409→`DENIED`、422/500→`FAILED`；(e) `diagramHash` 进 `snapshot_json` 并作 `content_hash` 输入，**不加 `export_snapshots.diagram_hash` 列**（B5）。 |
| ⑤ | 10% 差异度声明为 `export function ... (TypeScript)` 且路径 `server/domain/granularity/index.ts`，但仓库为纯 CommonJS JS、`package.json` 无 TypeScript/构建脚本 | 设计 `:613-628`；`server/package.json:14-29` | **已裁决（2026-12-28）**（B1）：`server/domain/granularity/index.js` + JSDoc `@typedef`（CommonJS JS），函数名/参数/字段/枚举/默认值逐字对齐设计 6-2；不改 `server/package.json`、不加构建链；默认 `weights 0.4/0.3/0.3`、`subWeights 0.4/0.3/0.15/0.15`、`thresholdPercent 10`、`thetaMatch 0.5`、`algorithmVersion 'g1'`；`blocking` 恒 `false`；`hintCode` 仅 `HINT_GRANULARITY_DIVERGENCE\|null`。 |
| ⑥ | `withTransaction(fn)` 无 pool 入参、`IdempotencyStore.find/save` 无构造注入说明；kernel 若直接 `require('../db')` 与"依赖注入"表述有张力；scopeKey 映射未在 DDL 给全 | 设计 `:167`、角色定义步骤 2 | **已确认（2026-12-28）**：导出 `createTxKernel(pool)` → `{withTransaction(fn), idempotencyStore:{find,save}}`，文件 `server/kernel/tx/{index,transaction,idempotency,hash,version}.js`；外部只经 kernel API 访问、不暴露 pool；`withTransaction` 抛错/返回 `ok:false` 均回滚、finally release；scope 7 值与 scopeKey 映射按 §3.2 表冻结（`EXPORT→String(taskId)` 等）；`find` 先于状态/版本守卫。 |
| ⑦ | `assertCanAnnotate/assertTaskMember` 等返回类型是 `Promise<ServiceResult<...>>` 还是抛 `DomainError` 未定；`validateType` 是否属 I-6 冻结导出集合（I-6 列 5 个子函数，5.4.2 另提 `validateType`） | `:164`、`:430`、`:361` | **已确认（2026-12-28）**：7 方法统一返回 `Promise<ServiceResult<T>>`，`inTx!==true` 失败 resolve 失败信封、`inTx===true` 抛 `DomainError`；`RelationValidator` 一并导出 `validateType`（不新增码）；`validateType(relation,guideline)` 校验类型码+元数，返回 `ValidationIssue[]`。 |
| ⑧ | 其他：`kernel/files`、`kernel/notify` 在 `server/kernel/` 目录但不在职责描述内；`server/kernel/snapshot` 是否归本 agent 未明确 | 设计 3.3 `:166,169-170`；角色定义 | **已裁决（2026-12-28）（B5）/已确认**：`server/kernel/snapshot/` 归 **kernel-domain**；`frozen_by=source.frozenBy`、`SnapshotSource` 9 字段、`SnapshotVO` 10 字段、`freeze` 仅用调用方 `tx`；`kernel/files` 与 `kernel/notify` 本轮默认不实现（`notify` 仅 lead 指派时另行约定）；`export_snapshots` 不加 `diagram_hash` 列。 |

§6.2 全部事项已按用户接受口径冻结；本 spec/plan 已按裁决更新并复核。若后续变更须经 team-lead 裁决并同步 `docs/decisions/answers/*`；D-01～D-15 等文档回写/登记由 docs-acceptance 负责，不由本角色修改设计正文。

---

## 7. 明确不做的事

- 不写 `server/modules/**`、`server/routes/**`、`server/app.js`、`server/db.js`、`server/utils/**`；不修改旧路由与旧 `utils/response.js`（旧路由改造归 backend）。
- 不写 DDL/迁移/夹具/授权脚本（归 db-migration）；不写前端（归 frontend-dev）；不写 `tests/{db,fixtures,integration,e2e,contract,frontend}/` 与 `tests/package.json`（归 qa）。
- 不实现 `server/kernel/files/`、`server/kernel/notify/`（默认）；不引入 TS 构建链、不新增 npm 依赖、不改 `server/package.json`；不实现站内通知、不实现教学业务逻辑（P4 仅复验 granularity 纯函数）。
- 不新增设计未列的方法名/bizCode/枚举/字段进入冻结契约（已裁决的 B2 第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`、B2 的 `TaskAccessPort.resolveTaskDocumentId` 与 `AccessDecision.taskStatus` 已登记并纳入单测，属例外）。

---

## 8. P4 T11 教学复用验收记录（2026-12-31，只读核查 + 回归单测）

依据：`docs/plans/kernel-domain.md` T11、spec §3.9/§5、decided-baseline U-02、设计 6-2（`:614-629`）与 6.8.4、`docs/specs/backend-modules.md` §2.2(g)/§10。本轮未改 `server/domain/**`、`server/kernel/**` 任何运行时代码，仅新增 4 个回归单测并记录结论。

### 8.1 核查结论（逐项证据）

| # | 核查项 | 结论与证据 |
|---|---|---|
| 1 | 教学真正复用 `server/domain/*`（同一 `compute*`） | `server/modules/teaching/service/index.js:76-78,153` 注入/解构 `domain.proposition`、`domain.relation`、`domain.granularity`；`:2000-2003` 直接调用 `computePropositionGranularity({versions})` / `computeRelationStructureGranularity({versions})`（未传 `baselinePropSetId`，按 spec §3.9 不改变结构分）。F3/F4 侧 `server/modules/adjudication/service/index.js:518,549-552` 调用同名函数，两侧版本入参同形（`{versionId, annotations:[{start,end,primaryTypeId,secondaryTypeId}]}` / `{versionId, relations:[{typeCode,endpoints:[{kind,ref}]}]}`）。教学侧 `server/modules/teaching/service/machineDiff.js:421-477` 只做形状映射，不重算分值 |
| 2 | 命题/关系规则同样复用 | `teaching/service/index.js:151-152` 取 `OverlapPolicy`/`RelationValidator`；`:356` 调 `OverlapPolicy.checkCandidate`；`:450-456` 调 `RelationValidator.validate({stage:'F3'})`；`:682-684` 的 `dedupKey` 与 `RelationKeyPolicy.keyOf` 同格式（仅落库键，无独立判重规则） |
| 3 | 教学未向 `server/domain`/`server/kernel` 引入教学专用分支 | 全目录检索 `server/domain/**`、`server/kernel/**`：ASCII `teaching` 命中 0 条；`depcruise` 规则 `kernel-domain-not-to-modules`、`domain/kernel 不依赖 mysql2/express/db` 均 0 violation；`test:contract` 的 L4 静态规则自检（ESLint + dependency-cruiser）51 项全过 |
| 4 | `domain`/`kernel` 仍无 `mysql2/express/db` 依赖 | 同上 `depcruise`：0 error / 0 warning / 1 info（`no-orphans: server/domain/types.js`，纯 JSDoc 文件）；`grep require\('(mysql2|express|\.\./db)'` 在 `server/domain`、`server/kernel` 命中 0 |
| 5 | 仅读写 `teaching_*`、生产表零写入 | `server/modules/teaching/repo/index.js` 全部 SQL 只落 `teaching_*`（`:354-873`），唯一非 `teaching_*` 读取为 `users.teaching_role`（`:267`）；跨模块只注入只读端口 `guideQueryPort`/`annotationQueryPort`（`server/container.js:210-216`，注释："只依赖 guide 与 annotation 只读端口"），未注入 adjudication/export；`teaching/api/index.js`、`service/render.js`、`service/stats.js` 无 SQL、无文件写出（教学导出只回写响应字节，不写 `server/exports`）；审计统一经 kernel `AuditService`（`server/modules/shared/audit.js` 只拼 Events、不写 SQL），落共享 `audit_logs` 属设计 6.8.2 口径 |
| 6 | 默认参数/字段与设计 6-2、U-02 一致 | `server/domain/granularity/index.js:15-21`：`weights {boundary:0.4,label:0.3,relationStructure:0.3}`、`subWeights {type:0.4,direction:0.3,arity:0.15,nesting:0.15}`、`thresholdPercent:10`、`thetaMatch:0.5`、`algorithmVersion:'g1'`；`:24-30` `GRANULARITY_STAGE`/`GRANULARITY_HINT_CODE`；`:146-159` `GranularityReport` 14 字段（`algorithmVersion/stage/diffPercent/thresholdPercent/exceeded/blocking/hintCode/weights/sourceWeights/weightsNormalized/pairs/detail` + `pairs[].components`）；`blocking` 为字面量 `false`（`:152`）、`hintCode` 仅 `HINT_GRANULARITY_DIVERGENCE|null`（`:153`）；命题版 `weights={0.4/0.7,0.3/0.7,0}`、关系版 `{0,0,1}`（`:66-72,191`） |
| 7 | 只提示不阻断（教学 DTO 侧） | `teaching/service/index.js:2004-2009` 包装 `granularity:{blocking:false, thresholdPercent:10, proposition, relation}`；`stats.js:337-345` 汇总 `granularityHints.blocking:false`；`render.js:129,193` 导出标注 "(blocking=false)" |

### 8.2 回归单测（本轮新增，`tests/unit/domain/granularity.test.js`，4 例）

- `T11 教学复用（命题阶段）`：同数据下 F3/F4（数字 `versionId`）与教学（`versionId:'standard'|'submission'`）输出逐字段一致，仅 `pairs[].baseVersionId/otherVersionId` 透传差异；重复调用结果一致（纯函数）。
- `T11 教学复用（关系阶段）`：含嵌套端点（`kind:'RELATION'`）的同数据 F4 与教学入参结果一致；`baselinePropSetId` 传任意值不改变结构分；`components.boundary/label=null`、`weights={0,0,1}`、`sourceWeights` 保留原值。
- `T11 回归：blocking 恒 false`：7 组命题输入（含 `thresholdPercent:0`、空/单版本、空注解）+ 关系阶段超阈值场景，`blocking===false`、`hintCode∈{HINT_GRANULARITY_DIVERGENCE,null}`、`pair.exceeded === pair.diffPercent > thresholdPercent`。
- `T11 边界`：`domain/relation`、`domain/diagram` 不引用 `granularity`（不参与 `RelationValidator`/`DiagramConsistencyChecker`）；`domain/granularity` 只 require 自身目录与 `node:` 内置；`domain/granularity`、`kernel/**` 无教学分支，`kernel/**` 无 mysql2/express。

### 8.3 命令与结果（2026-12-31，本机 Node v24.18.0）

| 命令 | 结果 |
|---|---|
| `npm --prefix tests run test:unit` | **150 pass / 0 fail / 0 skip**（P3 基线 146 + 本轮新增 4） |
| `npm --prefix tests run test:contract` | **51 pass / 0 fail**（含 L4 静态规则自检） |
| `npm --prefix tests run depcruise` | **0 error / 0 warning / 1 info**（`no-orphans: server/domain/types.js`） |
| `npm --prefix tests run lint` | **0 error / 31 warning**（与 backend P4 记录一致，本轮无新增） |

### 8.4 遗留观察（不属 kernel/domain 缺陷，未改他人文件）

- 教学侧 `versionId` 为字符串（`'standard'`/`'submission'`），而设计 6-2 的 `GranularityReport.pairs[].baseVersionId/otherVersionId` 声明为 `number`；kernel 只透传该值（`granularity/index.js:130-131`），不影响字段集合、`components` 与分值，建议由 backend 决定是否改用数字 id（本角色不改 `server/modules/**`）。
- 设计 6-2 的 TS 声明把 `computeRelationStructureGranularity` 的 `baselinePropSetId` 标为必填 `number`，教学侧未传；spec §3.9 已约定该参数仅透传、不改变结构分规则，实现不校验，行为一致。
- `docs/specs/backend-modules.md` §2.2(g) 把 `audit_logs` 列入"零交叉写"枚举，但同文 §10.2 与设计 6.8.2 要求写操作经 kernel `AuditService` 落 `audit_logs`；实为共享审计表的正常写入，属措辞口径，建议 docs-acceptance 统一表述（本角色不改 `docs/specs/backend-modules.md`）。
