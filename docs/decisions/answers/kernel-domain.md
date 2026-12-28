# kernel-domain 答复（KD-Q1～KD-Q5）

> 角色：`kernel-domain`（`.codebuddy/agents/kernel-domain.md`）。依据：`docs/specs/kernel-domain.md`、`docs/plans/kernel-domain.md`、设计文档 v1.1（`final_doc_text.txt`，下称"设计"）第 5/6 章与附录 B DDL；用户已接受全部建议默认口径（含 PLAN §4 B1–B5 与 spec §6.2 ①～⑧）。
> 本文件为最终冻结口径；未特别说明时，`T` 为调用方传入的 mysql2 连接/事务对象（`tx`/`conn`/`pool`，提供 `query(sql, params)`），不新增设计未列的方法名、bizCode、枚举。

---

## KD-Q1 最终冻结的内核契约（backend / qa）

### 1.1 `kernel/http`：`ServiceResult`、`DomainError`、`send`、`traceId`

**`ServiceResult<T>`（冻结）**

```text
成功：{ ok: true,  code: 0,    bizCode: 'OK', message: string, data: T,            traceId: string }
失败：{ ok: false, httpStatus: number, code: number, bizCode: string, message: string,
        data: object|null, traceId: string }
```

- `code`：成功恒 `0`；失败恒等于 `httpStatus`（HTTP 状态码）。`ok` 为布尔判别字段。
- 成功一律 HTTP 200（不引入 201）；`bizCode:'OK'`；`message` 默认 `'OK'`；`data` 原样承载业务 DTO（重放由 service 在 `data.replayed` 置 `false/true`，kernel 不改写 `data`）。
- 失败 `httpStatus` 与 `bizCode` 必须满足 `httpStatus === httpStatusOf(bizCode)`；`data` 默认 `null`，可放 `{blockingItems}`、`ValidationReport`、`DiagramCheckReport`、`{issues}`、`{reason, conflictRole}` 等对象。
- 构造辅助（挂在 `ServiceResult` 上，同时作为导出）：
  - `ServiceResult.ok(data, traceId = '') -> 成功对象`（`message:'OK'`，`code:0`，`bizCode:'OK'`）。
  - `ServiceResult.fail(httpStatus, bizCode, message = '', data = null, traceId = '') -> 失败对象`；`httpStatus` 与 `httpStatusOf(bizCode)` 不一致或 `bizCode` 未知时抛普通 `Error`（编程错误，不是 `DomainError`）。
- `traceId`：32 位小写十六进制字符串（`/^[0-9a-f]{32}$/`），与 `audit_logs.trace_id CHAR(32)` 对齐。

**`DomainError(status, bizCode, data = null)`（冻结）**

- `class DomainError extends Error`；实例字段：`name:'DomainError'`、`status:number`、`bizCode:string`、`data:object|null`、`message:string`（默认取 `bizCode`，不另建 59 条文案表；调用方可改 `message`）。
- 构造时校验 `status === httpStatusOf(bizCode)` 且 `bizCode` 在 59 码表内；否则抛 `Error`（编程错误）。`domain` 层不抛 `DomainError`（纯函数返回报告），由 service/api 层转换。
- `e.status` / `e.bizCode` / `e.data` 可读；伪代码 6-1 的 `e.status === 401` 等断言成立。

**`newTraceId() -> string`（冻结）**

- `crypto.randomUUID().replace(/-/g, '')`（或等价的 16 字节随机小写 hex），返回 32 位小写 hex；测试断言 `/^[0-9a-f]{32}$/`。
- `traceMiddleware(req, res, next)`：入站 `X-Trace-Id` 匹配 `/^[0-9a-f]{32}$/i` 则小写复用，否则 `newTraceId()`；写入 `req.traceId`，并 `res.setHeader('X-Trace-Id', traceId)`（成功/失败/404/500 均带）；在 `AsyncLocalStorage` 上下文中执行后续中间件。`runWithTrace(traceId, fn)` / `getCurrentTraceId() -> string|null` 同文件导出，供 `AuditService` 兜底。

**`send(res, resultOrError, traceId)`（冻结）**

- `traceId` 取值顺序：第 3 参（非空）→ `result.traceId`（非空）→ `newTraceId()`；结果信封的 `traceId` 与响应头 `X-Trace-Id` 使用同一个值。
- 分支：
  1. `resultOrError instanceof DomainError` → 按 `status/bizCode/message/data` 输出失败信封（`code = status`）。
  2. 其他 `Error` → HTTP 500、`bizCode:'INTERNAL_ERROR'`、`message:'内部错误'`、`data:null`（不泄露 `err.message`/堆栈）、`traceId` 必有。
  3. `ok === true` → HTTP 200 `{code:0,bizCode:'OK',message:result.message||'OK',data:result.data??null,traceId}`。
  4. `ok === false` → HTTP `result.httpStatus`（缺失/非法时回退 `httpStatusOf(result.bizCode)`，再回退 500）；`code` 等于实际 HTTP 状态；`bizCode` 缺失回退 `INTERNAL_ERROR`；`data` 默认 `null`。
- `res.headersSent` 为真时不再二次写入；返回发送的信封对象（便于单测）。API 层推荐 `send(res, await service.xxx(...), req.traceId)`，catch 到 `DomainError` 也直接 `send(res, err, req.traceId)`。

**`errors.js` 全量 bizCode 映射（冻结，59 码）**

- 401×3：`AUTH_REQUIRED`、`AUTH_EXPIRED`、`ACCOUNT_DISABLED`
- 403×7：`FORBIDDEN_NOT_MEMBER`、`FORBIDDEN_NOT_ADJUDICATOR`、`FORBIDDEN_INDEPENDENCE`、`FORBIDDEN_NOT_ANNOTATOR`、`FORBIDDEN_NOT_CREATOR`、`FORBIDDEN_CANNOT_EXPORT`、`FORBIDDEN_NOT_GUIDE_ADMIN`
- 404×5：`NOT_FOUND_TASK`、`NOT_FOUND_TASK_DOCUMENT`、`NOT_FOUND_EXPORT`、`NOT_FOUND_SNAPSHOT`、`NOT_FOUND_UNIQUE_SET`
- 409×17：`CONFLICT_STATE_NOT_RELATION_ADJUDICATING`、`CONFLICT_STATE_NOT_PROPOSITION_ADJUDICATING`、`CONFLICT_STATE_DOCUMENT_LOCKED`、`CONFLICT_STATE_TRANSITION_NOT_ALLOWED`、`CONFLICT_DRAFT_NOT_FOUND`、`CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`、`CONFLICT_PENDING_ITEMS`、`CONFLICT_VERSION_STALE`、`CONFLICT_NEW_VERSION_ARRIVED`、`CONFLICT_IDEMPOTENCY_KEY_REUSED`、`CONFLICT_EXPORT_TASK_NOT_READY`、`CONFLICT_RESULT_NOT_AVAILABLE`、`CONFLICT_EXPERT_REFERRAL_DISABLED`、`CONFLICT_REFERRAL_STATE`、`CONFLICT_OWNER_LOCKED`、`CONFLICT_DOCUMENT_HASH_EXISTS`、`CONFLICT_GUIDELINE_VERSION_EXISTS`
- 410×4：`GONE_USE_PHASED_ADJUDICATION`、`GONE_USE_TASK_EXPORT_API`、`GONE_LABELS_MANAGED_BY_GUIDE`、`GONE_TASK_LEVEL_ASSIGNMENT`
- 422×22：`VALIDATION_IDEMPOTENCY_KEY_REQUIRED`、`VALIDATION_REQUIRED_FIELD_MISSING`、`VALIDATION_ITEMS_INCOMPLETE`、`VALIDATION_REASON_TOO_SHORT`、`VALIDATION_ACTION_NOT_ALLOWED`、`VALIDATION_TARGET_UNKNOWN`、`VALIDATION_EMPTY_RELATION_NOT_DECLARED`、`VALIDATION_RELATION_TYPE_NOT_ALLOWED`、`VALIDATION_ARITY_INVALID`、`VALIDATION_NESTING_INCONSISTENT`、`VALIDATION_ENDPOINT_INVALID`、`VALIDATION_DUPLICATE_RELATION_KEY`、`VALIDATION_JM_AMBIGUOUS`、`VALIDATION_DIAGRAM_INCONSISTENT`、`VALIDATION_ROLE_GRAPH_INVALID`、`VALIDATION_OVERLAP`、`VALIDATION_OUT_OF_RANGE`、`VALIDATION_NOT_VERBATIM`、`VALIDATION_ELEMENT_TYPE_NOT_ALLOWED`、`VALIDATION_TYPE_MISSING`、`VALIDATION_PROPOSITION_NOT_FOUND`、`VALIDATION_UNSUPPORTED_FORMAT`
- 500×1：`INTERNAL_ERROR`

`httpStatusOf(bizCode)` 只读查询上述冻结表；未知码抛 `Error`（编程错误）。不得新增码（旧 `annotations` 410 的 bizCode 待 lead/backend 定，不在本表内）。

**http 导出与落位**

| 文件 | 导出 |
|---|---|
| `server/kernel/http/errors.js` | `BIZ_CODE_HTTP`（冻结对象：bizCode→HTTP）、`httpStatusOf`、`DomainError`、`ServiceResult`、`newTraceId` |
| `server/kernel/http/response.js` | `send` |
| `server/kernel/http/handlers.js` | `traceMiddleware`、`runWithTrace`、`getCurrentTraceId`、`notFoundHandler`（404，`bizCode:'NOT_FOUND_TASK'`、`data:{method,path}`，复用 404 码不新增码）、`errorHandler`（`(err, req, res, next)`：`headersSent` 交还 `next(err)`，否则 `send(res, err, req.traceId)`） |
| `server/kernel/http/index.js` | 以上全部 |

### 1.2 `kernel/tx`：`createTxKernel(pool)`、`withTransaction`、`IdempotencyStore`、`assertIdempotencyKey`、`requestHash`、`assertVersion`

**`createTxKernel(pool)`（冻结）**

```js
const kernel = createTxKernel(pool);
// kernel = {
//   withTransaction(fn),
//   idempotencyStore: { find(tx, {scope, scopeKey, idemKey}), save(tx, {scope, scopeKey, idemKey, requestHash, resultJson}) }
// }
```

- `pool` 为 mysql2 promise 连接池（`pool.getConnection()` 返回带 `beginTransaction/commit/rollback/release/query` 的连接）。`kernel` 不暴露 `pool`。
- `server/kernel/tx/index.js` 另导出与 pool 无关的纯函数：`assertIdempotencyKey`、`requestHash`、`canonicalStringify`、`assertVersion`、`IDEMPOTENCY_SCOPES`；`tx/{transaction,idempotency,hash,version}.js` 为实现文件，`index.js` 为其门面。

**`withTransaction(fn)`（冻结）**

- 签名：`withTransaction(fn: (tx) => Promise<T>) -> Promise<T>`。
- 流程：`tx = await pool.getConnection()` → `await tx.beginTransaction()` → `const result = await fn(tx)`；判定：
  - 回调抛错（含 `DomainError`）→ `ROLLBACK` 并**原样重抛**；
  - 返回值是对象且 `result.ok === false`（失败 `ServiceResult` 或 `{ok:false}` 兼容形状）→ `ROLLBACK`，返回该 `result`（不抛）；
  - 其余（含 `undefined`、成功 `ServiceResult`、普通值）→ `COMMIT`，返回 `result`。
  - `finally` 必定 `tx.release()`；`beginTransaction`/`commit`/`rollback` 自身失败不吞。
- 不支持嵌套事务/保存点；回调内不得自行 commit/rollback（repo 只接收 `tx`）。

**`IdempotencyStore`（冻结）**

- `find(tx, {scope, scopeKey, idemKey}) -> Promise<IdempotencyRecord|null>`
  - 只 SELECT：`WHERE scope=? AND scope_key=? AND idem_key=? LIMIT 1`；`scope` 必须属于 7 个冻结值，否则抛 `Error`（编程错误）。
  - `IdempotencyRecord = { id:number, scope:string, scopeKey:string, idemKey:string, requestHash:string, resultJson:object, createdAt:string|null }`（DB 列 `scope_key/idem_key/request_hash/result_json` 映射为 camelCase；`result_json` 若为字符串则 `JSON.parse`；`createdAt` 为 ISO 字符串或 `null`）。
  - 调用方必须保证 `find` 在锁行之后、状态/版本守卫之前（伪代码 6-1）。命中且 `hit.requestHash === requestHash` → service 返回首次 `resultJson` 并置 `replayed:true`；不同 → `throw new DomainError(409,'CONFLICT_IDEMPOTENCY_KEY_REUSED')`。
- `save(tx, {scope, scopeKey, idemKey, requestHash, resultJson}) -> Promise<void>`
  - 前置校验：`assertIdempotencyKey(idemKey)`（失败 422）；`scope` 属 7 值；`requestHash` 为 64 位小写 hex（否则抛 `Error`）；`scopeKey` 为字符串（非空）。
  - SQL 仅 `INSERT INTO idempotency_records (scope, scope_key, idem_key, request_hash, result_json) VALUES (?,?,?,?,?)`（`result_json` 以 `JSON.stringify(resultJson)` 绑定）。
  - 唯一键冲突（mysql2 `ER_DUP_ENTRY` / errno `1062`）：回读该 `(scope,scope_key,idem_key)` 行；若 `request_hash` 相同 → 直接 resolve（不覆盖首条，正常流程前置 `find` 已拦截，此为并发/防御分支）；若不同 → `throw new DomainError(409,'CONFLICT_IDEMPOTENCY_KEY_REUSED')`；其他 DB 错误原样抛出。
- `IDEMPOTENCY_SCOPES`（7 值）与 `scopeKey` 默认映射（冻结）：

| `scope` | `scopeKey` |
|---|---|
| `RELATION_ADJUDICATION` | `String(taskDocumentId)` |
| `PROPOSITION_ADJUDICATION` | `String(taskDocumentId)` |
| `RELATION_VERSION_SUBMIT` | `String(taskDocumentId)` |
| `PROPOSITION_FINALIZE` | `String(taskDocumentId)` |
| `EXPORT` | `String(taskId)` |
| `GUIDE_PUBLISH` | `String(guidelineVersionId)` |
| `PRACTICE_PUBLISH` | `String(practiceId)` |

**`assertIdempotencyKey(value) -> void`（冻结）**

- 通过条件：`typeof value === 'string' && value.trim().length > 0 && value.length <= 64`。
- 否则 `throw new DomainError(422, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED', { field: 'idempotencyKey' })`。通过返回 `undefined`（无返回值）。

**`canonicalStringify(value) -> string` 与 `requestHash(input) -> string`（冻结）**

- `canonicalStringify`：对普通对象递归按 key 升序（JS 默认字符串排序）重建后 `JSON.stringify`；数组保持原顺序；对象中值为 `undefined` 的键省略；无空白；标量沿用 `JSON.stringify` 语义。`Date`/非 plain 对象不在输入范围（cmd 为 JSON 请求体）。
- `requestHash({operatorId, taskId, documentId, cmd}) -> string`：`sha256(canonicalStringify({operatorId, taskId, documentId, cmd}))`，返回 64 位小写 hex（`node:crypto`）。
- 口径按伪代码 6-1（`sha256(canonical({operatorId, taskId, documentId, cmd}))`）：`cmd` **原样整体**纳入（包含 `idempotencyKey`，不裁剪字段、不重排数组）；`operatorId` 由服务端会话派生，不得取请求体。
- backend 调用方必须**复用该函数**（不得自写 sha256/canonical），同一请求在 `find` 比对与 `save` 写入使用同一 `requestHash`。

**`assertVersion(field, expected, current) -> void`（冻结）**

- 签名：`assertVersion(field: string, expected: number, current: number)`；`expected !== current` 时 `throw new DomainError(409, 'CONFLICT_VERSION_STALE', { expected, current, field })`；相等返回 `undefined`。
- 仅在调用方提供了 `expected`（非 `null/undefined`）时调用；`basedOnVersionIds` 指纹失配另抛 `DomainError(409,'CONFLICT_NEW_VERSION_ARRIVED')`（不封装在本函数内）。

### 1.3 `kernel/identity`：`PermissionService` 7 方法、`TaskAccessPort`、`AccessAction`/`reason`

**构造与公共规则（冻结）**

- `createPermissionService({ pool, taskAccessPort }) -> PermissionService`（`server/kernel/identity/permissionService.js`；`index.js` 另导出 `ACCESS_ACTIONS`、`ACCESS_REASONS`）。
- `pool.query` 只读 `users`：`SELECT id, roles, status, can_export FROM users WHERE id = ? LIMIT 1`；`roles` 兼容 JSON 数组或 JSON 字符串（解析失败按 `[]`）；`can_export` 以 `Number(row.can_export) === 1` 判定。kernel **不直读** `tasks`/`task_documents`/`task_document_members` 等业务表。
- 账号校验顺序：用户不存在 → 401 `AUTH_REQUIRED`；`status !== 1` → 401 `ACCOUNT_DISABLED`。
- **返回/抛错策略（统一）**：7 个方法均返回 `Promise<ServiceResult<T>>`；成功一律 resolve 成功 `ServiceResult`；权限失败时：
  - `inTx !== true`（缺省/false，预检或查询路径）：resolve **失败 `ServiceResult`**（不抛）；
  - `inTx === true`（事务内复检）：**reject/throw `DomainError(status, bizCode, data)`**（由 `withTransaction` 回滚、API catch 后 `send` 并写审计）。
  - 失败 `data` 统一为 `{ reason: AccessReason|null, conflictRole: 'ANNOTATOR'|null }`（无则两字段为 `null`）；401/404 可为 `null`。
  - 伪代码 6-1 预检 `try { await assertCanAdjudicate(...) } catch (DomainError)` 的等价写法：`const p = await assertCanAdjudicate({...}); if (!p.ok) throw new DomainError(p.httpStatus, p.bizCode, p.data);`（或 API 直接 `if (!p.ok) return send(res, p, traceId)`）；事务内复检直接传 `inTx:true`。
- `stage`/`action` 传入非法枚举属编程错误抛 `TypeError`（内部调用，不走 422）。

**`TaskAccessPort`（声明在 `server/kernel/identity/taskAccessPort.js`，JSDoc 契约，无实现；由 task 模块实现并注入）**

```text
resolveTaskDocumentId(taskId: number, documentId: number) -> Promise<number|null>
check(userId: number, taskDocumentId: number, action: AccessAction) -> Promise<AccessDecision>
```

- `resolveTaskDocumentId`：按 `(task_id, document_id)` 返回 `task_documents.id`；无对应文书/任务不存在返回 `null`（`PermissionService` 映射为 404 `NOT_FOUND_TASK_DOCUMENT`）。只读，预检与事务内复检共用同一实现（可走注入的 pool/只读连接）。
- `AccessAction`（**8 值冻结**）：`'OPEN' | 'SAVE_DRAFT' | 'SUBMIT' | 'REVISE_PROPOSITION_SET' | 'ANNOTATE' | 'MANAGE' | 'EXPORT' | 'VIEW'`；`ACCESS_ACTIONS` 常量按此顺序导出。
- `AccessReason`（**5 值冻结**）：`'NOT_MEMBER' | 'NOT_ADJUDICATOR' | 'NOT_ANNOTATOR' | 'INDEPENDENCE' | 'NOT_CREATOR'`；`ACCESS_REASONS` 常量按此顺序导出。
- `AccessDecision`（冻结，**含新增补充字段 `taskStatus`**）：
  `{ allowed: boolean; reason: AccessReason|null; conflictRole: 'ANNOTATOR'|null; docState: DocState(11 值); docVersion: number; taskStatus: TaskStatus(9 态); roundNo: number }`。
  `allowed:true` 时 `reason:null, conflictRole:null`。**`taskStatus` 为补充**：表 6-4 草案只列到 `roundNo`，但冻结的 `PermissionGrant` 含 `taskStatus`，kernel 不直读 `tasks`，故由 task 模块在 `check` 中返回（task 模块按 `task_documents.task_id` 读取 `tasks.status` 一并返回）。

**7 个方法最终签名（冻结）**

| 方法 | 入参（对象，均含可选 `inTx?:boolean`） | 成功 `data`（`ServiceResult<T>`） | 失败（HTTP / bizCode） |
|---|---|---|---|
| `assertCanAdjudicate(input)` | `{ userId:number; taskId:number; documentId:number; stage:'PROPOSITION'\|'RELATION'; action?:'OPEN'\|'SAVE_DRAFT'\|'SUBMIT'\|'REVISE_PROPOSITION_SET'; inTx?:boolean }`；`action` 缺省 `'OPEN'` | `PermissionGrant`（9 字段，见下） | 401 `AUTH_REQUIRED` / `ACCOUNT_DISABLED`；404 `NOT_FOUND_TASK_DOCUMENT`；403 `FORBIDDEN_NOT_MEMBER` / `FORBIDDEN_NOT_ADJUDICATOR` / `FORBIDDEN_INDEPENDENCE` |
| `assertCanAnnotate(input)` | `{ userId:number; taskId:number; documentId:number; action?:'ANNOTATE'\|'OPEN'\|'SAVE_DRAFT'\|'SUBMIT'; inTx?:boolean }`；缺省 `'ANNOTATE'` | `AnnotatorGrant`（见下，9 字段） | 401 同上；404 `NOT_FOUND_TASK_DOCUMENT`；403 `FORBIDDEN_NOT_MEMBER` / `FORBIDDEN_NOT_ANNOTATOR` / `FORBIDDEN_INDEPENDENCE` |
| `assertTaskMember(input)` | `{ userId:number; taskId:number; documentId:number; action?:'VIEW'; inTx?:boolean }`；缺省 `'VIEW'` | `TaskMemberGrant`（见下，8 字段） | 401 同上；404 `NOT_FOUND_TASK_DOCUMENT`；403 `FORBIDDEN_NOT_MEMBER` |
| `assertCanManageTask(input)` | `{ userId:number; taskId:number; inTx?:boolean }` | `{ userId:number; taskId:number }` | 401 同上；403 `FORBIDDEN_NOT_CREATOR` |
| `assertCanCreateTask(input)` | `{ userId:number; inTx?:boolean }` | `{ userId:number }` | 401 同上；403 `FORBIDDEN_NOT_CREATOR` |
| `assertCanExport(input)` | `{ userId:number; taskId:number; inTx?:boolean }` | `{ userId:number; taskId:number }` | 401 同上；403 `FORBIDDEN_CANNOT_EXPORT` |
| `assertGuideAdmin(input)` | `{ userId:number; inTx?:boolean }` | `{ userId:number }` | 401 同上；403 `FORBIDDEN_NOT_GUIDE_ADMIN` |

- `PermissionGrant`（9 字段，冻结）：`{ userId:number; taskId:number; documentId:number; taskDocumentId:number; role:'ADJUDICATOR'; docState:string; docVersion:number; taskStatus:string; roundNo:number }`。
- `AnnotatorGrant`（9 字段，补充定义，与 `PermissionGrant` 同构仅角色不同）：`{ userId, taskId, documentId, taskDocumentId, role:'ANNOTATOR', docState, docVersion, taskStatus, roundNo }`。
- `TaskMemberGrant`（8 字段，补充定义）：`{ userId, taskId, documentId, taskDocumentId, docState, docVersion, taskStatus, roundNo }`。

**各方法判定口径（冻结）**

1. `assertCanAdjudicate`：① 读 users（401）；② `resolveTaskDocumentId`，`null` → 404 `NOT_FOUND_TASK_DOCUMENT`；③ `decision = check(userId, taskDocumentId, action)`；④ `!decision.allowed` 按 `reason` 映射：`NOT_MEMBER`→403 `FORBIDDEN_NOT_MEMBER`；`NOT_ADJUDICATOR`→403 `FORBIDDEN_NOT_ADJUDICATOR`；`INDEPENDENCE`→403 `FORBIDDEN_INDEPENDENCE`（`conflictRole:'ANNOTATOR'`）；其他/缺失→403 `FORBIDDEN_NOT_ADJUDICATOR`（兜底）；⑤ 端口通过后仍校验 `users.roles` 含 `'adjudicator'`（不含则 403 `FORBIDDEN_NOT_ADJUDICATOR`，保证非成员仍先报 `NOT_MEMBER`）；⑥ 返回 grant（各字段取输入与 `decision`，`role:'ADJUDICATOR'`）。**只判身份/成员/独立性/角色，不判 `docState`/状态/版本**。
2. `assertCanAnnotate`：同 ①～④；reason 映射：`NOT_MEMBER`→`FORBIDDEN_NOT_MEMBER`；`NOT_ANNOTATOR`→`FORBIDDEN_NOT_ANNOTATOR`；`INDEPENDENCE`→`FORBIDDEN_INDEPENDENCE`；其他→`FORBIDDEN_NOT_ANNOTATOR`；端口通过后校验 `users.roles` 含 `'annotator'`（不含则 403 `FORBIDDEN_NOT_ANNOTATOR`）。
3. `assertTaskMember`：① 读 users；② `resolveTaskDocumentId`（`null`→404）；③ `check(userId, taskDocumentId, action||'VIEW')`；`!allowed` 一律 403 `FORBIDDEN_NOT_MEMBER`（`data.reason = decision.reason ?? 'NOT_MEMBER'`）；通过返回 grant。
4. `assertCanCreateTask` / `assertCanManageTask`：仅账号级；`users.roles` 含 `'creator'` 或 `'admin'` 通过；否则 403 `FORBIDDEN_NOT_CREATOR`（`data.reason='NOT_CREATOR'`）。`taskId` 仅透传/回显，不查表（与现状 `creatorRequired` 一致）。
5. `assertCanExport`：仅账号级；`can_export === 1` 或 `users.roles` 含 `'creator'` 通过；否则 403 `FORBIDDEN_CANNOT_EXPORT`（`data.reason='NOT_CREATOR'`）。**口径说明**："任务创建者"按角色 `creator` 判定（用例中 `任务创建者` 即 `creator` 角色；admin 不额外豁免，`admin` 无 `creator` 且 `can_export=0` 时拒绝；旧库 admin 种子含 `['admin','creator']` 故默认可用）。
6. `assertGuideAdmin`：仅账号级；`users.roles` 含 `'admin'` 通过；否则 403 `FORBIDDEN_NOT_GUIDE_ADMIN`。

**identity 导出与落位**：`server/kernel/identity/permissionService.js` 导出 `createPermissionService`；`taskAccessPort.js` 仅 JSDoc `@typedef` + 导出 `ACCESS_ACTIONS`、`ACCESS_REASONS`；`index.js` 导出 `{ createPermissionService, ACCESS_ACTIONS, ACCESS_REASONS }`。

### 1.4 `kernel/audit`：`createAuditService`、`AuditEvent`、`AuditEventType`

**`createAuditService({ pool })`（冻结）**

```text
{ record(tx, event) -> Promise<{auditId:number}>,
  recordDeniedOutsideTx(conn, event) -> Promise<void>,
  recordOutsideTx(conn, event) -> Promise<void> }
```

- 方法签名与 I-10 逐字一致：`record(tx, event)` 用调用方 `tx`（与业务同事务）；`recordDeniedOutsideTx(conn, event)`、`recordOutsideTx(conn, event)` 的 `conn` 为 `Pool|Tx|Connection`，传入 `null/undefined` 时回退工厂注入的 `pool`，内部用 `conn.query` 独立写入（mysql2 pool 可直接 `.query`）。
- `record`：返回 `{ auditId }`；DB 异常**向上冒泡**（不 catch、不吞；随事务回滚→500 `INTERNAL_ERROR`）。
- `recordDeniedOutsideTx` / `recordOutsideTx`：返回 `undefined`；内部 `try/catch` 捕获后仅 `console.error` 运行日志（不重抛、不阻塞主响应）。
- `AuditRepo`：`createAuditRepo()` → `{ append(tx, row) -> Promise<{auditId:number}>, appendDetached(conn, row) -> Promise<{auditId:number}> }`；仅 `INSERT INTO audit_logs (event_type, action, operator_id, operator_role, task_id, task_document_id, entity_type, entity_id, before_json, after_json, result, trace_id, ip) VALUES (...)`；`before/after` 以 `JSON.stringify` 绑定（`null` 存 `NULL`）；无 UPDATE/DELETE 导出。

**`AuditEvent` 最终字段（13 字段，冻结；`traceId` 由必填调整为可选+上下文兜底）**

```text
{
  eventType: AuditEventType,
  action: string,                         // 调用方传入，如 'relation.adjudication.submit' / 'access.denied'，≤64 字符
  operatorId: number|null,
  operatorRole?: string|null,             // ≤32 字符，可空
  taskId?: number|null,
  taskDocumentId?: number|null,
  entityType: string,                     // 事件必填；DB 列 entity_type 可空（按传入写入，≤32 字符）
  entityId?: number|null,
  before?: object|null,
  after?: object|null,
  result: 'SUCCESS'|'FAILED'|'DENIED'|'REJECTED',
  traceId?: string,                       // 事件可省略；归一化规则见下
  ip?: string|null                        // ≤45 字符
}
```

- `traceId` 兜底顺序（统一写入 `trace_id`，恒为 32 位小写 hex）：`event.traceId`（合法 32 hex，大小写归一为小写）→ `getCurrentTraceId()`（http 中间件 `AsyncLocalStorage`）→ `newTraceId()`。即使 DDL `trace_id` 可空，kernel 也总是写满 32 hex。
- `AuditEventType`（**10 值冻结**，与 DDL ENUM 逐字）：`GUIDELINE`、`MEMBER_PERMISSION`、`TASK_TERMINATE`、`PROPOSITION_FINALIZE`、`PROPOSITION_ADJUDICATION`、`RELATION_ADJUDICATION`、`EXPERT_BACKFILL`、`EXPORT`、`RESULT_VIEW`、`ACCESS_DENIED`。
- `result` 语义（与 6-1 一致）：`SUCCESS` 业务成功；`REJECTED` 仅 409 `CONFLICT_PENDING_ITEMS`；`FAILED` 422/500；`DENIED` 401/403 及其他 409（状态/版本/草稿缺失/未形成/幂等异 hash）。401/403 的事件类型恒为 `ACCESS_DENIED`（`action:'access.denied'`）；其余记对应业务事件。
- 列映射 13 列：`eventType→event_type`、`action→action`、`operatorId→operator_id`、`operatorRole→operator_role`、`taskId→task_id`、`taskDocumentId→task_document_id`、`entityType→entity_type`、`entityId→entity_id`、`before→before_json`、`after→after_json`、`result→result`、`traceId→trace_id`、`ip→ip`。
- 导出：`server/kernel/audit/index.js` → `{ createAuditService, createAuditRepo, AUDIT_EVENT_TYPES, AUDIT_RESULTS }`；`AUDIT_EVENT_TYPES` = 上述 10 值常量数组；`AUDIT_RESULTS = ['SUCCESS','FAILED','DENIED','REJECTED']`。

### 1.5 `kernel/snapshot`：`createSnapshotService`、`SnapshotSource`、`SnapshotVO`

**`createSnapshotService({ pool })`（冻结）**

```text
{ freeze(tx, source) -> Promise<SnapshotVO>,
  loadByUniqueRelationSet(conn, uniqueRelationSetId) -> Promise<SnapshotVO|null>,
  findActiveByDocument(conn, taskDocumentId) -> Promise<SnapshotVO|null> }
```

- `freeze(tx, source)`：**只用调用方 `tx`，不自行开/提交/回滚事务**；只 INSERT/SELECT。
  1. 前置：`source` 缺失/非对象或 `uniqueRelationSetId` 不是正整数 → `throw new DomainError(404,'NOT_FOUND_UNIQUE_SET',{ uniqueRelationSetId: source?.uniqueRelationSetId ?? null })`；`frozenBy` 非正整数、`contentHash`/`diagramHash` 非 64 位小写 hex、`taskId/taskDocumentId/uniquePropositionSetId/guidelineVersionId` 缺失 → 抛 `TypeError`（编程错误）。
  2. `findByUniqueRelationSet(tx, uniqueRelationSetId)` 命中 → 返回 `VO` 且 `reused:true`（不新增行、不覆盖）。
  3. 未命中 → INSERT（列见 KD-Q4）；插入成功返回 `VO` 且 `reused:false`、`frozenAt` 为写入后的 ISO 字符串（`frozen_at` 用 DB 默认 `CURRENT_TIMESTAMP`，返回时 `new Date(...).toISOString()`，或取回读值）。
  4. 插入遇唯一键冲突（`ER_DUP_ENTRY`/1062）→ 回读该行返回 `VO` 且 `reused:true`（并发幂等）。
  5. 插入遇外键失败（`ER_NO_REFERENCED_ROW_2`/1452，目标唯一关系集不存在）→ `throw new DomainError(404,'NOT_FOUND_UNIQUE_SET',{ uniqueRelationSetId })`；其余 DB 错误原样抛出。
  6. 持久化 `snapshot_json` = `{ ...source.snapshotJson, diagramHash: source.diagramHash }`（确保 `diagramHash` 恒在此 JSON 中，以 `source.diagramHash` 为准）；`content_hash` 直接存 `source.contentHash`（kernel 不重算；调用方 `buildFinalSnapshotSource` 计算 `contentHash` 时必须把 `diagramHash` 纳入输入）。`frozen_by` = `source.frozenBy`。
- `loadByUniqueRelationSet(conn, uniqueRelationSetId)`：按 `unique_relation_set_id` 查，无则 `null`；返回的 `SnapshotVO.reused` 恒为 `true`（读取既有快照）。
- `findActiveByDocument(conn, taskDocumentId)`：`WHERE task_document_id = ? ORDER BY id DESC LIMIT 1`（每文书最新快照即当前生效快照），无则 `null`；`reused:true`。
- `SnapshotVO`（10 字段，冻结）：`{ snapshotId:number; taskId:number; taskDocumentId:number; uniquePropositionSetId:number; uniqueRelationSetId:number; guidelineVersionId:number; contentHash:string; frozenAt:string(ISO 8601); snapshotJson:object; reused:boolean }`，其中 `snapshotId = export_snapshots.id`。
- `SnapshotSource`（**9 字段冻结**，在表 6-4b 8 字段基础上按 B5 补 `frozenBy`）：

```text
{ taskId:number; taskDocumentId:number; guidelineVersionId:number;
  uniquePropositionSetId:number; uniqueRelationSetId:number;
  snapshotJson:object; contentHash:string(64 hex); diagramHash:string(64 hex);
  frozenBy:number }   // 由 buildFinalSnapshotSource 按 operatorId 填入
```

- `SnapshotRepo`（`server/kernel/snapshot/snapshotRepo.js`，内部）：`insert(tx, row) -> Promise<{id:number}>`、`findByUniqueRelationSet(conn, uniqueRelationSetId) -> Promise<SnapshotVO|null>`、`findActiveByDocument(conn, taskDocumentId) -> Promise<SnapshotVO|null>`；SQL 列 `id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id, guideline_version_id, snapshot_json, content_hash, frozen_by, frozen_at`。
- 导出：`server/kernel/snapshot/index.js` → `{ createSnapshotService }`。

### 1.6 计划文件落位（`server/` 与测试）

| 目录/文件 | 说明 |
|---|---|
| `server/kernel/http/{errors,response,handlers,index}.js` | T1 |
| `server/kernel/tx/{index,transaction,idempotency,hash,version}.js` | T2；`index.js` 为门面 |
| `server/kernel/identity/{permissionService,taskAccessPort,index}.js` | T7 |
| `server/kernel/audit/{auditService,auditRepo,index}.js` | T8 |
| `server/kernel/snapshot/{snapshotService,snapshotRepo,index}.js` | T9 |
| `server/domain/types.js` | 仅 JSDoc `@typedef`（无运行时逻辑）：`CharRange`、`PropositionCandidate`、`Proposition`、`PropositionRef`、`UniquePropositionRef`、`TaskDocumentContext`、`ConflictResult`、`MappingResult`、`ValidationIssue`、`ValidationReport`、`RelationGraph`、`EndpointRef`、`GuidelineTypesDTO`、`DiagramLayoutDTO`、`DiagramCheckReport`、`RoleReport`、`GranularityReport` 等 |
| `server/domain/proposition/{charRange,overlapPolicy,mappingPolicy,index}.js` | T3 |
| `server/domain/relation/{relationKeyPolicy,relationValidator,index}.js` | T4 |
| `server/domain/diagram/{deriveRoles,diagramConsistencyChecker,index}.js` | T5 |
| `server/domain/granularity/{index,proposition,relationStructure,dp}.js` | T6；CommonJS + JSDoc（不建 `.ts`） |
| `tests/unit/domain/*.test.js`、`tests/unit/kernel/*.test.js` | 见 KD-Q3（12 个文件，由 kernel-domain 落位） |

- **不实现/不新增**：`server/kernel/files/`、`server/kernel/notify/` 本轮不实现（默认不做的 B/A 口径）；不新增 `export_snapshots.diagram_hash` 列、不改 `server/package.json`、不写 DDL、不写 `tests/package.json`。
- 测试文件清单位于 KD-Q3；`server/domain/**` 不得 `require('mysql2'|'express'|'../db')`，仅可 `node:crypto`（供 `diagramHash`）。

---

## KD-Q2 前端约定：`charIndex`、`DiagramLayoutDTO`、`failedChecks` 与 422 定位

### 2.1 `charIndex` 函数名/参数/返回与 UTF-16 语义

**通用语义（两端唯一契约，冻结）**

- 所有偏移量都是 JS 字符串的 **UTF-16 码元**下标，0 起始，闭开区间 `[start, end)`：`start`、`end` 为 `Number.isInteger`，满足 `0 <= start < end <= textLength`；空区间/负区间非法。`textLength` 即 `source_text.length`（后端 `documents.text_length_utf16`，`/documents/parse` 返回同值）。
- 切片：`sourceText.slice(start, end)`；原句校验严格按码元相等：`sourceText.slice(start, end) === text`。禁止用 `Array.from(...).length`/码点数或 SQL `CHAR_LENGTH/SUBSTRING` 计算/校验索引。
- 重叠：`a.start < b.end && b.start < a.end`；**端点相接不算重叠**（`[0,5)` 与 `[5,10)` 不重叠）；交叉、包含、相同区间算重叠（`[0,5)` 与 `[0,5)` 重叠）。
- 代理对/emoji：按码元计数，`"😀".length === 2`、`"a😀b".length === 4`；`"😀"` 区间 `[0,2)`，`"a😀b"` 里的 emoji 为 `[1,3)`；`slice` 用同一套码元下标即可自然对齐。若边界落在代理对中间，`slice(start,end)===text` 会自然失败（按严格相等判定），**不单设"拆分代理对"错误码**；前端选区建议按码元边界落点，但不用为此新增校验码。

**后端 `server/domain/proposition/charRange.js`（导出 `CharRange` 对象及同名方法）**

| 函数 | 参数 → 返回 | 说明 |
|---|---|---|
| `CharRange.utf16Length(text)` | `(text:string) -> number` | 返回 `text.length`（UTF-16 码元数） |
| `CharRange.isValidRange(range, bounds)` | `({start,end}, textLength:number \| {minStart?:number; maxEnd:number}) -> boolean` | 整数、`0<=start<end<=maxEnd`；给 `minStart` 时还要求 `start>=minStart`（用于 `reason_start` 下界） |
| `CharRange.overlaps(a, b)` | `({start,end}, {start,end}) -> boolean` | `a.start < b.end && b.start < a.end`；相接 `false` |
| `CharRange.slice(text, range)` | `(text:string, {start,end}) -> string` | `text.slice(start, end)`（纯码元切片） |
| `CharRange.matchesSource(sourceText, range, text)` | `(string, {start,end}, string) -> boolean` | `sourceText.slice(start,end) === text` |

**前端 `frontend/domain/charIndex.js`（原生 ESM，独立实现；函数名对齐前端 spec，冻结）**

| 函数 | 参数 → 返回 | 说明 |
|---|---|---|
| `utf16Length(str)` | `(str:string) -> number` | `str.length` |
| `sliceByRange(text, range)` | `(text:string, {start,end}) -> string` | `text.slice(start, end)` |
| `isValidRange(range, textLength)` | `({start,end}, number) -> boolean` | 整数且 `0 <= start < end <= textLength` |
| `rangesOverlap(a, b)` | `({start,end}, {start,end}) -> boolean` | 同后端 `a.start < b.end && b.start < a.end`；相邻不重叠 |
| `clampRange(range, textLength)` | `({start,end}, number) -> {start,end}` | 钳制到 `[0, textLength]` 且保证 `start <= end`（用于容错展示，不改变码元语义；校验仍走 `isValidRange`） |
| `selectionToOffset(container, selection)` | DOM 适配（保留前端既有 `getSelectionRange` 规则，产出 UTF-16 偏移） | P1 抽取时保持现有 DOM 偏移规则，只集中实现；`<p>` 间 `+1` 等既有漂移待真实文书验证后再修 |
| `offsetToRange(start, end, textLength)` | `(number, number, number) -> {start,end} \| null` | 合法返回 `{start,end}`，非法返回 `null` |

**是否独立实现：是。** 前端应独立实现 `frontend/domain/charIndex.js`（纯函数、零依赖、可 `node --test`），**禁止 `require('../../../server/domain/...')` 或跨端引用 `server/`**（浏览器静态托管与测试目录隔离、设计表 3-4 已把 `domain/charIndex` 列为前端自有模块）。两端共享的不是代码而是**数据契约**：`start`/`end`/`text` 字段与 `textLengthUtf16`；后端 `CharRange` 与前端 `charIndex` 的测试向量保持一致（`"😀".length===2`、`[0,5)+[5,10)` 不重叠、`slice` 回环）。无需另建跨端共享 JSON 文件；若需要对外说明，以本文件 2.1 为唯一约定。

### 2.2 `DiagramLayoutDTO` 字段（冻结值）

```text
DiagramLayoutDTO = {
  ownerType: 'ANNOTATION_VERSION' | 'UNIQUE_RELATION_SET' | 'ADJUDICATION_DRAFT',
  ownerId: number,
  layoutJson: {
    nodes: { key: string, x: number, y: number }[],
    edges: { from: string, to: string, type: string }[],
    canvasW?: number,   // 缺省 1000（DDL diagram_layouts.canvas_w 默认 1000）
    canvasH?: number,   // 缺省 720（DDL canvas_h 默认 720）
    zoom?: number       // 缺省 1.00；画布交互范围 0.25–4.0（25%–400%）
  },
  layoutVersion: number,
  renderedJson?: object | null,   // 服务端存证 DiagramCheckReport 摘要
  diagramHash?: string | null     // 64 位小写 hex（无 'sha256:' 前缀），与 diagram_layouts.diagram_hash CHAR(64) 对齐
}
```

- **节点 key 约定（domain/前端生成布局的共同约定，冻结）**：命题节点 `key = propCode`（如 `p1`、`p2`），关系节点 `key = relCode`（如 `r1`）；同一 layout 内 `key` 唯一。`x`、`y` 为画布像素坐标（number）。节点分类：key 以 `p` 开头计命题节点（ghost 命题节点如 `p6` 也按命题计），以 `r` 开头计关系节点；不符合前缀时按 `relations[].relCode` 判定关系节点，否则视为命题节点。
- **边约定（冻结）**：每条关系的每个端点生成且仅生成一条期望边：`{ from: relationKey, to: endpointKey, type: relation.typeCode }`，其中 `relationKey = relCode`（缺省合成 `r{index+1}`），`endpointKey = PROPOSITION ? propCode : 子关系 relCode`，`type ∈ 'S'|'A'|'M'|'J'|'I'`。因此 `edgeCount = Σ relations[i].endpoints.length`。空关系时 `edges: []`、`nodes` 仅命题节点。
- 前端只负责生成/保存布局，不自行判定图示是否合格；校验结果以服务端 `DiagramCheckReport` 为准。布局保存接口返回 `WorkbenchDiagramVO{adjudicationId, layoutVersion, diagramHash, savedAt}` / `AnnotationDiagramVO{layoutJson, layoutVersion, diagramHash?, savedAt}`。

### 2.3 `DiagramCheckReport.failedChecks` 6 个 check id 与 422 定位

**6 个冻结 check id（固定顺序输出于 `checks[]`）**

| # | `checks[].id` | 判定（`passed:false` 条件） | 备注 |
|---|---|---|---|
| 1 | `BR-56.PROP_NODE_COUNT` | `layoutPropNodeCount !== propositionNodeCount` | 恒校验（空关系也校验） |
| 2 | `BR-56.REL_NODE_COUNT` | `layoutRelNodeCount !== relationNodeCount`（`relationNodeCount = relations.length`） | 每条 S/A/J/M/I 恰一个关系节点；嵌套独立计数；空关系时须为 0 |
| 3 | `BR-56.EDGE_MATCH` | `edgeCount !== Σ endpoints` 或 `missingEdges.length > 0` 或 `dangling.length > 0`（与 layout 比对；`layout=null` 时按输入关系判定，恒过） | `missingEdges`/`dangling` 为 `"from->to"` 字符串数组 |
| 4 | `BR-56.NO_ISOLATED` | 关系非空时存在不在任何关系端点闭包（直接或经嵌套可达）中的命题节点 → `isolated[]` 非空 | 空关系且声明有效时 `skipped:true`（`passed:true`） |
| 5 | `BR-87.ROLE_GRAPH` | `roots.length !== 1 || cycles.length > 0`（关系非空时） | 空关系且声明有效时 `skipped:true`（`passed:true`）；仅此项失败 → `VALIDATION_ROLE_GRAPH_INVALID` |
| 6 | `BR-56.EMPTY_DECLARATION` | `relations.length === 0` 且不满足 `declareNoRelation===true && noRelationReason.trim().length >= 10` | 关系非空时 `skipped:true`（`passed:true`）；失败 → `VALIDATION_EMPTY_RELATION_NOT_DECLARED` |

- `checks[]` 每项 `{ id:string, passed:boolean, skipped?:boolean, detail?:string }`；不可用项输出 `{passed:true, skipped:true}`，保证 `checks` 恒为 6 项。
- `failedChecks = checks.filter(c => c.passed === false).map(c => c.id)`（保持上表顺序，不含 `skipped` 项）。
- `consistent = (failedChecks.length === 0)`（等价于所有 `checks` 的 `passed !== false`，`skipped=true` 视为通过）。
- `bizCode` 唯一出口与优先级（冻结）：① 空关系未声明 → `VALIDATION_EMPTY_RELATION_NOT_DECLARED`；② 否则**仅** `BR-87.ROLE_GRAPH` 失败 → `VALIDATION_ROLE_GRAPH_INVALID`；③ 否则任一失败 → `VALIDATION_DIAGRAM_INCONSISTENT`；全通过 → `null`。多失败时（含 ROLE + 其他）`bizCode` 取③，但 `failedChecks` 仍列出所有失败 id。
- 空关系声明通过时：仍校验 `BR-56.PROP_NODE_COUNT`（以及 `REL_NODE_COUNT`/`EDGE_MATCH`，空关系下恒真）；跳过 `NO_ISOLATED` 与 `ROLE_GRAPH`；`isolated:[]`、`roleGraph:{roles:{}, roots:[], cycles:[]}`。
- `diagramHash`：`sha256(canonical({ propositionNodeCount, relationNodeCount, edges, layoutNodeCoords, roleGraph.roots }))` 的 **64 位小写 hex（无 `sha256:` 前缀）**；`edges` 为期望边按 `from,to` 升序规范化；`layoutNodeCoords` 为 `layout.layoutJson.nodes` 的 `[{key,x,y}]` 按 key 升序（`layout=null` 时为 `[]`）；同输入同值、坐标变化变值。

**`DiagramCheckReport` 完整字段（14 字段，冻结）**

`{ consistent:boolean, propositionNodeCount:number, relationNodeCount:number, edgeCount:number, layoutPropNodeCount:number, layoutRelNodeCount:number, isolated:string[], missingEdges:string[], dangling:string[], roleGraph:{roles:Record<string,'CONCLUSION'|'PREMISE'|'SUB_CONCLUSION'|'UNDETERMINED'>, roots:string[], cycles:string[][]}, checks:{id:string,passed:boolean,skipped?:boolean,detail?:string}[], failedChecks:string[], diagramHash:string, bizCode:string|null }`

**前端 422 定位映射（冻结）**

后端 `DiagramConsistencyChecker` 失败时抛 `DomainError(422, report.bizCode, report)`，响应信封 `bizCode = report.bizCode`，`data = DiagramCheckReport`（含 `failedChecks`/`checks`/`isolated`/`missingEdges`/`dangling`/`roleGraph`）。

| 顶层 `bizCode` / 失败项 | 前端定位动作 |
|---|---|
| `VALIDATION_EMPTY_RELATION_NOT_DECLARED`（`failedChecks` 含 `BR-56.EMPTY_DECLARATION`） | 聚焦"无关系声明"复选框与理由输入框（`declareNoRelation`/`noRelationReason`，提示去空白 ≥10 字）；不要求标注图元 |
| `VALIDATION_ROLE_GRAPH_INVALID`（`failedChecks` 恰为 `['BR-87.ROLE_GRAPH']`） | 高亮角色图问题：按 `roleGraph.roots`（0/多个根）与 `roleGraph.cycles` 高亮对应命题节点/环，提示"角色图需唯一结论根且无环"；用 `roles[propCode]` 展示 结论/前提/子结论/未定 |
| `VALIDATION_DIAGRAM_INCONSISTENT`（其余失败或混合失败） | 遍历 `failedChecks` 逐项定位：`BR-56.PROP_NODE_COUNT` → 对照 `layoutPropNodeCount` 与 `propositionNodeCount` 提示增删命题图元（含 ghost 节点）；`BR-56.REL_NODE_COUNT` → 对照关系图元数；`BR-56.EDGE_MATCH` → 按 `missingEdges`/`dangling` 的 `"from->to"` 高亮缺边/悬空边；`BR-56.NO_ISOLATED` → 按 `isolated[]` 高亮孤立命题节点；若同时含 `BR-87.ROLE_GRAPH` 也一并展示角色图问题（但顶层码仍为 `VALIDATION_DIAGRAM_INCONSISTENT`） |
| 其他 422（`VALIDATION_OVERLAP`/`OUT_OF_RANGE`/`NOT_VERBATIM`/`RELATION_*` 等） | 不读 `failedChecks`；按 `ValidationIssue{bizCode,path,targetKey,itemKey,field,detail}` 定位到条目/字段；`RelationValidator` 的 `issues[0].bizCode` 为顶层码，`data = ValidationReport`（含全部 `issues`） |

- F3（`stage:'F3'`）：`DiagramConsistencyChecker.check` 仍返回同一 `DiagramCheckReport`，由 service 降级为 `WorkspaceWarning`/提示，不阻断保存；F4（`stage:'F4'`）失败即 422 硬阻断。
- `layout === null` 时：`layoutPropNodeCount = propositionNodeCount`、`layoutRelNodeCount = relationNodeCount`、`missingEdges = []`、`dangling = []`（跳过布局比对；仍校验角色图/孤立/空关系声明），`diagramHash` 的 `layoutNodeCoords = []`。

---

## KD-Q3 L1 单测约定与导出符号（qa）

### 3.1 落位文件清单（kernel-domain 负责，12 个，冻结）

```text
tests/unit/domain/charRange.test.js
tests/unit/domain/overlapPolicy.test.js
tests/unit/domain/mappingPolicy.test.js
tests/unit/domain/relationKey.test.js
tests/unit/domain/relationValidator.test.js
tests/unit/domain/diagram.test.js
tests/unit/domain/granularity.test.js
tests/unit/kernel/http.test.js
tests/unit/kernel/tx.test.js
tests/unit/kernel/identity.test.js
tests/unit/kernel/audit.test.js
tests/unit/kernel/snapshot.test.js
```

- 全部 CommonJS + `node:test` + `node:assert/strict`，零外部依赖、不连库；fake tx/conn/pool/port 在测试文件内联构造（不依赖 `tests/helpers`、不 require `mysql2`/`express`）。
- 测试内 require 路径从仓库根写相对路径，例如 `tests/unit/domain/x.test.js` → `require('../../../server/domain/relation')`；`tests/unit/kernel/x.test.js` → `require('../../../server/kernel/tx')`。
- **分工确认**：确认。`tests/package.json` 与 `test:unit` 脚本由 qa-verify 提供；kernel-domain 只落上述 12 个测试文件与 `server/` 实现，不修改/不新建 `tests/package.json`、不写 helpers、不写 `tests/db|fixtures|integration`。qa 建议脚本（cwd=`tests/`）：`"test:unit": "node --test unit/domain unit/kernel"`；未就绪时我用 `node --test tests/unit/domain tests/unit/kernel`（仓库根）直接跑。

### 3.2 导出符号名（供 import）

| 测试文件 require 目标 | 导出符号（解构） | 关键成员/签名 |
|---|---|---|
| `server/domain/proposition`（或各子文件） | `CharRange`、`OverlapPolicy`、`PropositionMappingPolicy` | 见下 |
| `server/domain/relation` | `RelationValidator`、`RelationKeyPolicy`、`computeKey` | `RelationValidator = { validate, validateType, validateNestingAndLogic, detectDuplicates, detectJmConflicts, computeKey }`；`RelationKeyPolicy = { keyOf }`；`computeKey` 与 `RelationKeyPolicy.keyOf` 同物（`computeKey(typeCode, endpoints, guideline)` 委托 `keyOf`） |
| `server/domain/diagram` | `deriveRoles`、`DiagramConsistencyChecker`、`DIAGRAM_CHECK_IDS` | `DiagramConsistencyChecker = { check }`；`DIAGRAM_CHECK_IDS` 为 6 个 check id 常量对象 |
| `server/domain/granularity` | `computePropositionGranularity`、`computeRelationStructureGranularity`、`DEFAULT_GRANULARITY_CONFIG`、`GRANULARITY_STAGE`、`GRANULARITY_HINT_CODE` | 函数及常量见下 |
| `server/kernel/http` | `BIZ_CODE_HTTP`、`httpStatusOf`、`DomainError`、`ServiceResult`、`newTraceId`、`send`、`traceMiddleware`、`runWithTrace`、`getCurrentTraceId`、`notFoundHandler`、`errorHandler` | — |
| `server/kernel/tx` | `createTxKernel`、`assertIdempotencyKey`、`requestHash`、`canonicalStringify`、`assertVersion`、`IDEMPOTENCY_SCOPES` | 见 KD-Q1 |
| `server/kernel/identity` | `createPermissionService`、`ACCESS_ACTIONS`、`ACCESS_REASONS` | 见 KD-Q1 |
| `server/kernel/audit` | `createAuditService`、`createAuditRepo`、`AUDIT_EVENT_TYPES`、`AUDIT_RESULTS` | 见 KD-Q1 |
| `server/kernel/snapshot` | `createSnapshotService` | 见 KD-Q1 |

- `CharRange = { utf16Length, isValidRange, overlaps, slice, matchesSource }`（详见 KD-Q2）。
- `OverlapPolicy = { checkCandidate(candidate, doc, existing = []) -> ConflictResult, assertValidForLock(props, doc) -> ConflictResult, isOverlapping(a,b) -> boolean, conflicts(candidate, existing) -> number[] }`；`conflicts` 返回与候选重叠的 `existing` 下标数组（升序）。`assertValidForLock` 不抛错、返回 `ConflictResult`，只校验区间/原句/命题间重叠，不做类型校验（`VALIDATION_TYPE_MISSING`/`VALIDATION_ELEMENT_TYPE_NOT_ALLOWED` 归 annotation service/FinalSetBuilder）。
- `PropositionMappingPolicy = { mapBySpan(personal, unique) -> MappingResult[], recheckAfterRevision(oldUnique, newUnique, mappings) -> MappingResult[] }`。
- `deriveRoles(input{relations}) -> RoleReport`；`DiagramConsistencyChecker.check(input{propositions, relations, layout, stage, declareNoRelation, noRelationReason?}) -> DiagramCheckReport`。
- 领域 `typedef` 集中在 `server/domain/types.js`（JSDoc 注释，无运行时代码）：`CharRange={start,end}`；`PropositionCandidate={start,end,text,primaryTypeId?,secondaryTypeId?,propCode?}`；`Proposition={id?,propCode,start,end,text,primaryTypeId?,secondaryTypeId?}`；`TaskDocumentContext={sourceText,reasonStart,reasonEnd,textLengthUtf16}`；`PropositionRef={id,start,end,text?}`；`UniquePropositionRef={id?,propCode,start,end,text?,primaryTypeId?,secondaryTypeId?}`；`RelationGraph={relCode?,typeCode:'S'|'A'|'M'|'J'|'I',endpoints:EndpointRef[],expression?,status?:'ACTIVE'|'PENDING_RELABEL'|'PENDING_TIE'|'REJECTED',dedupKey?}`（`status` 缺省按 `'ACTIVE'`；`REJECTED` 不参与角色推导）；`EndpointRef={kind:'PROPOSITION'|'RELATION',ref:string}`；`GuidelineTypesDTO={relationTypes:{code,minArity,maxArity,ordered}[] , ...}`（缺省关系元数据 S/A 2 元有序、J/M/I ≥2 元无序）。

### 3.3 断言口径要点（冻结）

**A. BR-87 角色推导（`deriveRoles` / B3 默认算法）**

- 顶点：命题（`propCode`）；仅取 `status` 为 `ACTIVE`（或缺省）的关系；`PENDING_RELABEL`/`PENDING_TIE` 关系不建立有效边，`REJECTED` 忽略。
- 方向：`S(endpoints[0]→endpoints[1])` 表示 `endpoints[0]` 支持 `endpoints[1]`；`A(endpoints[0]→endpoints[1])` 表示 `endpoints[0]` 反对 `endpoints[1]`。`J/M/I` 不定义支持/反对方向，不改变角色；`I` 只合并节点不改角色。
- 角色（按有效 `S` 边）：
  - 仅被 S 指向、无出向 S → `CONCLUSION`；
  - 有出向 S、未被 S 指向 → `PREMISE`；
  - 既被 S 指向又有出向 S → `SUB_CONCLUSION`；
  - 不参与任何有效 S 路径，或仅与 `PENDING_*` 关系相连 → `UNDETERMINED`。
- `roots` = 所有 `CONCLUSION` 命题 key，按字典序升序；`cycles` = 由 `S` 与 `A` 有向边构成的有向环列表（每个环为命题 key 数组，按起点/字典序规范化，去重）；`RoleReport = {roles:Record<propCode,Role>, roots:string[], cycles:string[][]}`。
- 无根/多根/成环 → `BR-87.ROLE_GRAPH` 失败（F3 提示、F4 阻断）；成环示例 `p1 -S-> p2 -S-> p1` 时 `cycles` 非空；空关系 → `{roles:{}, roots:[], cycles:[]}`。
- 嵌套关系节点不作为角色图顶点；端点 `kind:'RELATION'` 的 ref 递归展开为其子关系的命题端点（仅用于 S/A 路径传播时按子关系类型；简化口径：嵌套关系不额外增加角色顶点，不产生额外 S 传播）。测试以简单 S/A 命题级关系为主。

**B. granularity（设计 6-2 逐字 + B1 CommonJS；默认参数冻结）**

```text
GranularityStage = 'PROPOSITION_STRUCTURE' | 'RELATION_STRUCTURE'
DEFAULT_GRANULARITY_CONFIG = {
  weights: { boundary: 0.4, label: 0.3, relationStructure: 0.3 },
  subWeights: { type: 0.4, direction: 0.3, arity: 0.15, nesting: 0.15 },
  thresholdPercent: 10,
  thetaMatch: 0.5,
  algorithmVersion: 'g1'
}
GRANULARITY_HINT_CODE = 'HINT_GRANULARITY_DIVERGENCE'
```

- 函数名/入参/返回逐字同设计 6-2：`computePropositionGranularity({versions, config?}) -> GranularityReport`（`stage:'PROPOSITION_STRUCTURE'`）；`computeRelationStructureGranularity({versions, baselinePropSetId, config?}) -> GranularityReport`（`stage:'RELATION_STRUCTURE'`）；`config?:Partial<GranularityConfig>` 局部覆盖（`weights`/`subWeights` 可部分覆盖并按默认补齐）。
- 有效权重：命题阶段 `weights={boundary: wb/(wb+wl), label: wl/(wb+wl), relationStructure: 0}`（默认 `0.4/0.7≈0.5714…`、`0.3/0.7≈0.4286…`、`0`），`R=0` 且满量程 100；关系阶段 `weights={boundary:0,label:0,relationStructure:1}`，`subWeights` 按 `type/direction/arity/nesting` 之和归一（默认和恰为 1 → 不变）。`sourceWeights` 始终保留配置原值（默认 `{0.4,0.3,0.3}`）；`weightsNormalized` 为 `weights` 与 `sourceWeights` 任一数值差 `>1e-9` 时为 `true`，否则 `false`。
- `pairs`：`base = versions[0]`（按调用方传入顺序，不重排），其余每个版本与 `base` 组成一对（`pairs.length = max(0, versions.length - 1)`；单版本/空版本 `pairs:[]`、顶层 `diffPercent:0`、`exceeded:false`、`hintCode:null`）；顶层 `diffPercent = pairs.length ? max(pairs[].diffPercent) : 0`，`exceeded = pairs.some(p => p.exceeded)`；`hintCode = exceeded ? 'HINT_GRANULARITY_DIVERGENCE' : null`；`exceeded = diffPercent > thresholdPercent`（严格大于；`10` 不超、`10.01` 超）；`diffPercent` 不做隐式四舍五入；`blocking` 恒为 `false`（字面量）；结果只提示、不进入 `RelationValidator/DiagramConsistencyChecker`。
- 两个版本完全相同（同边界、同标签）→ `diffPercent = 0`、`exceeded:false`、`hintCode:null`；交换两个版本作为 base/other → 同一对 `diffPercent` 对称（`|diff(A,B) - diff(B,A)| = 0`）；边界对齐按 `start` 升序做保序 DP，匹配条件 `IoU >= thetaMatch`（`IoU = overlapLen/unionLen`，`thetaMatch=0.5`，`=0.5` 算匹配）、匹配成本 `1 - IoU`；标签匹配成本：主/次类型全同 `0`，仅主类型同 `0.5`，其余 `1`（缺类型按不等处理）；`components.boundary/label/relationStructure` 各自为本阶段该维度差异值（范围 0–100；不适用维度为 `null`；命题阶段 `relationStructure:null`，关系阶段 `boundary:null,label:null`）；`detail:{matchedCount, unmatchedBase, unmatchedOther}` 按主对齐 DP 输出。
- `algorithmVersion` 透传（默认 `'g1'`，`config.algorithmVersion` 覆盖时透传到 report）；`GranularityReport` 字段逐字同 6-2（`algorithmVersion, stage, diffPercent, thresholdPercent, exceeded, blocking:false, hintCode, weights, sourceWeights, weightsNormalized, pairs[...], detail?`）。

**C. `validateType` 与 `RelationValidator`**

- `validateType(relation, guideline) -> ValidationIssue[]`：检查 ① `relation.typeCode` ∈ `S/A/M/J/I` 且存在于 `guideline.relationTypes[].code`，否则 issue `{bizCode:'VALIDATION_RELATION_TYPE_NOT_ALLOWED', detail}`；② 端点元数满足该类型 `minArity <= endpoints.length <= (maxArity ?? Infinity)`，否则 `{bizCode:'VALIDATION_ARITY_INVALID', detail}`；通过返回 `[]`。不新增 bizCode（同时导出 `validateType` 与 `computeKey/detectDuplicates/detectJmConflicts/validateNestingAndLogic`；`validate` 内部调用这些子函数）。
- `RelationValidator.validate(input)`：`input{relations, propositions, guideline, stage:'F3'|'F4', mode:'SAVE'|'SUBMIT', options?:{maxDepth?:number}}`，`maxDepth` 默认 `5`；`propositions` 提供合法端点域（`PropRef` 可用 `propCode` 字符串或 `{propCode}`；`EndpointRef{kind,ref}`）；返回 `ValidationReport{ok, issues, warnings, normalizedRelations}`，`normalizedRelations[i] = {...relations[i], dedupKey}`；`ValidationIssue` 字段 `{bizCode, path?, targetKey?, detail?, itemKey?, field?, minLength?, actualLength?}`（统一 `bizCode`，不用 `.code`）。
- 分级：`stage:'F3'` 结构问题（类型/元数/嵌套/端点/重复键）进 `issues` 且 `ok=false`，J/M 冲突**只进 `warnings`**、不影响 `ok`；`stage:'F4'` 全部问题（含 J/M）进 `issues`（`ok = issues.length === 0`），`warnings: []`；`mode` 不改变分级。6 个码：`VALIDATION_RELATION_TYPE_NOT_ALLOWED`、`VALIDATION_ARITY_INVALID`、`VALIDATION_NESTING_INCONSISTENT`（自引用/环/超 `maxDepth`）、`VALIDATION_ENDPOINT_INVALID`（端点不在 `propositions`）、`VALIDATION_DUPLICATE_RELATION_KEY`、`VALIDATION_JM_AMBIGUOUS`。**空关系 `relations:[]` 时 `validate` 返回 `{ok:true, issues:[], warnings:[], normalizedRelations:[]}`，绝不产 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`（该码只属图示检查）**。
- `detectDuplicates(relations) -> Conflict[]`（同 `computeKey` 分组 >1）；`detectJmConflicts(relations) -> Conflict[]`（同元数同端点集同时存在 J 与 M）；`Conflict = {bizCode, targetKey:string, relCodes:string[], detail:string}`；`detectDuplicates` 的 `bizCode='VALIDATION_DUPLICATE_RELATION_KEY'`、`targetKey`=重复键；`detectJmConflicts` 的 `bizCode='VALIDATION_JM_AMBIGUOUS'`、`targetKey`=J 形式键（`J|p2|p4|p5`）。
- 键格式（冻结）：`typeCode + '|' + refs.join('|')`；`S/A` 按输入端点顺序（有序，`S|p1|p2 !== S|p2|p1`）；`J/M/I` 端点 ref 按 JS 字符串升序排序后拼接（无序，`J|p2|p4|p5 === J|p5|p4|p2`）；嵌套关系端点用 `relCode`（如 `A|p3|r1`）；`computeKey`/`keyOf` 在 `guideline` 缺该类型时回退内置元数据（S/A 有序 2 元、J/M/I 无序 ≥2）；`I` 的"片段对多重集"不进入 `dedupKey`（键只含类型+无序命题对）。

**D. `OverlapPolicy` / `ConflictResult` 与 `MappingResult`**

- `ConflictResult = { ok:boolean; conflictPropCodes:string[]; reason:string|null; range:{start:number,end:number}|null }`；成功 `{ok:true, conflictPropCodes:[], reason:null, range:null}`；失败 `reason` 为对应 bizCode、`range` 为候选/违规命题区间、`conflictPropCodes` 为冲突的既有命题 `propCode` 列表（仅重叠时非空）。
- `checkCandidate(candidate, doc, existing=[])` 判定顺序：区间非法（非整数、`start>=end`、`start<0`、`start<doc.reasonStart`、`end>doc.reasonEnd`、`end>doc.textLengthUtf16`）→ `VALIDATION_OUT_OF_RANGE`；`doc.sourceText.slice(start,end) !== candidate.text` → `VALIDATION_NOT_VERBATIM`；与 `existing` 任一区间重叠（`start < e.end && e.start < end`，相接不算）→ `VALIDATION_OVERLAP`，`conflictPropCodes` 列出全部重叠命题 `propCode`。
- 典型边界：`[0,5)` 与 `[5,10)` 通过；交叉/包含/相同区间拒绝；`start === reasonStart`、`end === reasonEnd` 通过；emoji 文本按码元切片通过。
- `PropositionMappingPolicy.mapBySpan(personal, unique)`：`personal: {id:number,start,end,text?}[]`，`unique: {id:number,propCode?,start,end,text?}[]`；返回与 `personal` 等长、同序的 `MappingResult[]`；`MappingResult = { personalId:number; uniqueId:number|null; status:'MAPPED'|'PENDING_REMAP' }`。匹配规则（冻结）：候选 = 与 personal 交集长度 > 0 的 unique；完全相等（`start` 与 `end` 均相等）优先 `MAPPED`；否则取交集长度严格最大者 `MAPPED`；无候选或最大交集并列 → `PENDING_REMAP`（`uniqueId:null`）。`PENDING_REMAP` 仅产 warning 状态（`WorkspaceWarning.code = 'WARN_PENDING_REMAP'`），不抛异常、不阻断。
- `recheckAfterRevision(oldUnique, newUnique, mappings)`：先用同一区间匹配规则计算 `oldUnique → newUnique` 映射；对每个既有 mapping：`uniqueId` 指向旧 unique 且旧 unique 映射到新 unique → `{personalId, uniqueId:newId, status:'MAPPED'}`；旧 unique 无对应或原为 `PENDING_REMAP` → `{personalId, uniqueId:null, status:'PENDING_REMAP'}`；输出与 `mappings` 同序等长。

**E. 空关系与图示检查（`diagram.test.js` 要点）**

- `relations.length === 0` 且 `declareNoRelation !== true` 或 `noRelationReason.trim().length < 10` → `BR-56.EMPTY_DECLARATION` 失败，`bizCode='VALIDATION_EMPTY_RELATION_NOT_DECLARED'`；声明有效时：`BR-56.EMPTY_DECLARATION` `passed:true`、`NO_ISOLATED` 与 `ROLE_GRAPH` `skipped:true`，`BR-56.PROP_NODE_COUNT`、`BR-56.REL_NODE_COUNT`、`BR-56.EDGE_MATCH` 仍校验（空关系时 REL/EDGE 恒真，若 layout 有多余关系图元/边则相应 check 失败）。
- ghost 命题节点（layout 6 个命题节点 vs 命题 5）→ `failedChecks:['BR-56.PROP_NODE_COUNT']`、`bizCode:'VALIDATION_DIAGRAM_INCONSISTENT'`；缺关系图元 → `BR-56.REL_NODE_COUNT`；缺边/悬空 → `BR-56.EDGE_MATCH`（`missingEdges`/`dangling` 精确值按 2.2 边约定）；孤立 `p4,p5` → `BR-56.NO_ISOLATED` 且 `isolated:['p4','p5']`；成环/多根/无根 → 仅 `BR-87.ROLE_GRAPH` 失败 → `VALIDATION_ROLE_GRAPH_INVALID`；ROLE + 其他同时失败 → `VALIDATION_DIAGRAM_INCONSISTENT`。
- `stage:'F3'` 返回同一 report，service 降级 warning 不阻断（domain 不抛错）；`diagramHash` 同输入同值、坐标变化变值、格式 64 位小写 hex。
- `Layout=null`：按 KD-Q2 2.3 规则（layout counts 回退输入计数、跳过布局比对）。
- 角色推导输入带 `status:'PENDING_RELABEL'`/`'PENDING_TIE'` 关系所连命题 → `UNDETERMINED`（除非另有有效 S 路径）；`I` 不改角色。

**F. kernel 单测（`http/tx/identity/audit/snapshot.test.js` 要点）**

- `http.test.js`：遍历全部 59 bizCode 断言 `httpStatusOf` 与分组一致、未知码抛 `Error`；`ServiceResult.ok/fail` 字段与 `code` 规则；`DomainError` 字段与不匹配状态构造抛错；`send` 四分支（ok/失败/DomainError/普通 Error→500 必带 32-hex traceId）；`newTraceId` 32 hex；`traceMiddleware` 入站 `X-Trace-Id` 复用/非法重生成 + 响应头。
- `tx.test.js`：fake `pool/conn` 断言 `begin/commit/rollback/release` 次数（成功 commit；抛错 rollback+重抛；返回 `{ok:false}` rollback 不抛；finally release）；幂等键 1/64 通过、`undefined`/`''`/全空白/65 字符 → 422；`requestHash` 固定向量（键序无关、payload/operatorId 变则变、64 位 hex、`cmd` 内数组序敏感）；`assertVersion` 失配 → 409 `CONFLICT_VERSION_STALE{expected,current,field}`；`IdempotencyStore.find/save` 用 fake conn（命中/未命中；save 正常 INSERT、1062 同 hash 不抛、异 hash 409）。
- `identity.test.js`：用 fake `pool`（返回 users 行）+ fake `TaskAccessPort`（计数断言 kernel 只经端口）：`assertCanAdjudicate` 四类失败（403 三分支 + 404）、禁用账号 401、`inTx:true` 抛 `DomainError`/默认返回失败 `ServiceResult`、成功 `PermissionGrant` 9 字段、不直读业务表；`assertCanAnnotate`/`assertTaskMember`/`assertCanExport`（can_export=1 / creator / 拒绝）/`assertGuideAdmin`/`assertCanCreateTask`/`assertCanManageTask` 正反分支；`resolveTaskDocumentId` 返回 null → 404。
- `audit.test.js`：`record` 用传入 tx、返回 `{auditId}`、repo 抛错冒泡；`recordDeniedOutsideTx/recordOutsideTx` 用 pool/conn 且内部异常不外抛；10 个 eventType 与 4 个 result 均可映射；13 列 snake_case 映射；`traceId` 省略时按 `event.traceId → getCurrentTraceId() → 32-hex` 兜底；无 UPDATE/DELETE 导出。
- `snapshot.test.js`：`freeze` 首次 `reused:false` 且 INSERT；同 `unique_relation_set_id` 再次 `reused:true` 且不 INSERT；1062 并发回读 `reused:true`；缺唯一集/外键 1452 → 404 `NOT_FOUND_UNIQUE_SET`；`loadByUniqueRelationSet`/`findActiveByDocument` 的 `null` 与命中分支；`frozen_by = source.frozenBy`；`snapshot_json` 含 `diagramHash`；`SnapshotVO` 10 字段与 `frozenAt` ISO；只 INSERT/SELECT。

---

## KD-Q4 db 依赖列确认（db-migration）

### 4.1 `idempotency_records`（与附录 B DDL 逐字一致，无需额外列）

| 列 | 类型/约束 |
|---|---|
| `id` | `BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY` |
| `scope` | `VARCHAR(32) NOT NULL`（7 值：`RELATION_ADJUDICATION`、`PROPOSITION_ADJUDICATION`、`RELATION_VERSION_SUBMIT`、`EXPORT`、`PROPOSITION_FINALIZE`、`GUIDE_PUBLISH`、`PRACTICE_PUBLISH`；最长 24 字符，32 足够） |
| `scope_key` | `VARCHAR(128) NOT NULL`（`taskDocumentId`/`taskId`/`guidelineVersionId`/`practiceId` 的 `String(...)`） |
| `idem_key` | `VARCHAR(64) NOT NULL`（1–64 字符，service 前置 `assertIdempotencyKey` 校验） |
| `request_hash` | `CHAR(64) NOT NULL`（`sha256(canonical({operatorId,taskId,documentId,cmd}))` 64 位小写 hex） |
| `result_json` | `JSON NOT NULL`（首次成功 `data`） |
| `created_at` | `DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| 唯一键 | `UNIQUE KEY uk_idem_scope (scope, scope_key, idem_key)` |

- 确认：kernel 只读写上述列，**不需要任何额外列**（无 payload/route/operator 列；`request_hash` 单列足够）。

### 4.2 `audit_logs`（与附录 B DDL 逐字一致，无需额外列）

| 列 | 类型/约束 |
|---|---|
| `id` | `BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY` |
| `event_type` | `ENUM('GUIDELINE','MEMBER_PERMISSION','TASK_TERMINATE','PROPOSITION_FINALIZE','PROPOSITION_ADJUDICATION','RELATION_ADJUDICATION','EXPERT_BACKFILL','EXPORT','RESULT_VIEW','ACCESS_DENIED') NOT NULL`（10 值） |
| `action` | `VARCHAR(64) NOT NULL` |
| `operator_id` | `BIGINT UNSIGNED NULL` |
| `operator_role` | `VARCHAR(32) NULL` |
| `task_id` | `BIGINT UNSIGNED NULL` |
| `task_document_id` | `BIGINT UNSIGNED NULL` |
| `entity_type` | `VARCHAR(32) NULL`（事件层必填、列可空） |
| `entity_id` | `BIGINT UNSIGNED NULL` |
| `before_json` | `JSON NULL` |
| `after_json` | `JSON NULL`（替代旧 `payload`） |
| `result` | `ENUM('SUCCESS','FAILED','DENIED','REJECTED') NOT NULL DEFAULT 'SUCCESS'`（4 值） |
| `trace_id` | `CHAR(32) NULL`（列可空；kernel 恒写 32 位 hex 非空） |
| `ip` | `VARCHAR(45) NULL` |
| `created_at` | `DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| 索引 | `idx_audit_task_time(task_id,created_at)`、`idx_audit_event_time(event_type,created_at)`、`idx_audit_entity(entity_type,entity_id)`、`idx_audit_trace(trace_id)`、`idx_audit_user(operator_id,created_at)`、`idx_audit_td(task_document_id)`（保持 DDL 6 个 idx） |

- 确认：kernel 只 INSERT 上述 13 个业务列（id/created_at 由 DB 生成），**不需要任何额外列**；不要求 `UPDATE/DELETE` 权限。
- **旧 `audit_logs` 路由改造依赖（确认必须 backend-modules 同批）**：旧 `server/routes/admin.js:94`、`:206`、`server/routes/tasks.js:446` 按旧列 `(user_id, action, entity_type, entity_id, payload)` 写 `audit_logs`；`admin.js:129-135` 的 `GET /admin/audit-logs` 仍 `SELECT a.user_id ... a.payload ... LEFT JOIN users u ON u.id = a.user_id`。db-migration 把 `user_id→operator_id`、`payload→after_json` 并加 `event_type NOT NULL` 之后，这些旧路由若不改会直接 500 / 查询报错。**须由 backend-modules 与 db-migration 新 `audit_logs` 切表同批改造**（改走 `AuditService`/新列查询，并补 `event_type` 映射），kernel-domain 不修改 `server/routes/**`；在此之前请勿先切旧列（或保留旧列过渡，由 db-migration 与 backend 约定过渡窗口）。

### 4.3 `export_snapshots`（与附录 B DDL 逐字一致；`diagram_hash` 加列已否决）

| 列 | 类型/约束 |
|---|---|
| `id` | `BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY` |
| `task_id` | `BIGINT UNSIGNED NOT NULL` |
| `task_document_id` | `BIGINT UNSIGNED NOT NULL` |
| `unique_proposition_set_id` | `BIGINT UNSIGNED NOT NULL` |
| `unique_relation_set_id` | `BIGINT UNSIGNED NOT NULL`，**`UNIQUE KEY uk_snap_urs (unique_relation_set_id)`** |
| `guideline_version_id` | `BIGINT UNSIGNED NOT NULL` |
| `snapshot_json` | `JSON NOT NULL`（kernel 持久化时恒含 `diagramHash` 字段） |
| `content_hash` | `CHAR(64) NOT NULL` |
| `frozen_by` | `BIGINT UNSIGNED NOT NULL`（FK→users.id；取 `source.frozenBy`） |
| `frozen_at` | `DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP` |
| 索引/外键 | `idx_snap_td(task_document_id)`、`idx_snap_task(task_id)`；外键 `fk_snap_task/fk_snap_td/fk_snap_ups/fk_snap_urs/fk_snap_gv/fk_snap_frozen_by` 同 DDL |

- 确认：**不新增 `diagram_hash` 列**（附录 B DDL 无该列；设计表 5-5 行 15 提到的 `diagram_hash` 以 DDL 为准，`diagramHash` 进 `snapshot_json` 并作为 `content_hash` 输入，见 B5）。kernel 只 `INSERT`/`SELECT`，不需要额外列。
- 注意：`frozen_by NOT NULL` 要求调用方 `buildFinalSnapshotSource` 在 `SnapshotSource.frozenBy` 传入合法 `users.id`（即 `operatorId`）；旧数据回填由 db-migration 按 Q/DB G5 回退 admin id。

### 4.4 `users.can_export` 与其余列

- `users.can_export TINYINT(1) NOT NULL DEFAULT 0`（附录 B DDL 774-779；`PUT /admin/users/:id/can-export` 由 admin 写并记 `MEMBER_PERMISSION` 审计）。kernel 读 `status`、`roles`（JSON 数组，兼容字符串）、`can_export`；**不需要额外列**。`roles` 取值 `admin/creator/annotator/adjudicator`；`teaching_role` 本周 kernel 不使用。
- kernel 依赖的列汇总（全部按附录 B 逐字，无需增删）：`users(id, roles, status, can_export)`；`idempotency_records(scope, scope_key, idem_key, request_hash, result_json, ...)`；`audit_logs(13 业务列)`；`export_snapshots(10 列)`。

---

## KD-Q5 应由 docs 登记的设计口径补全/新增项（docs-acceptance）

### 5.1 对设计文档的补充 / 消歧 / 偏差登记（需 docs 写入口径表）

| 编号 | 事项 | 最终口径（已冻结） | 性质 | docs 动作 |
|---|---|---|---|---|
| D-01 | `ServiceResult<T>` 字段 | 成功 `{ok:true, code:0, bizCode:'OK', message, data, traceId}`；失败 `{ok:false, httpStatus, code(=HTTP), bizCode, message, data:object\|null, traceId}` | **补充**（正文 `:406` 仅写返回 `ServiceResult<T>`，字段取自 R3 草案并冻结；envelope 5 字段/成功 200+code0/失败 code=HTTP 与 `:401` 一致） | 在"实现口径/默认口径"登记 `ServiceResult` 形状，注明 R3 注册表 §2.5 已被采纳 |
| D-02 | `DomainError(status, bizCode, data?)` 与 `send(res, result, traceId)` 兜底 | `DomainError` 字段 `status/bizCode/data/message`；`status===httpStatusOf(bizCode)` 否则编程错误；`send` 对 `DomainError`/普通 `Error`（→500 `INTERNAL_ERROR`）兜底、500 必带 traceId、成功恒 200 | **补充**（伪代码 `:529-597` 使用 `DomainError`，正文未给类定义；`send(res, ServiceResult, traceId)` 为 `:168` 原文） | 登记 `DomainError` 字段与 `send` 兜底规则；注明 `utils/response.js` 新代码禁用 |
| D-03 | `traceId` 格式、响应头与上下文兜底 | 32 位小写 hex（`crypto.randomUUID().replace(/-/g,'')`）；响应头 `X-Trace-Id`；入站同头合法则复用；`req.traceId` + `AsyncLocalStorage` 供 `AuditService` 兜底；`AuditEvent.traceId` 可省略、恒写 32 hex | **补充**（`trace_id CHAR(32)` 与 envelope `traceId` 与设计一致；生成格式/头名/兜底顺序为新增口径） | 登记 traceId 生成与 `X-Trace-Id` 头；注明 `AuditEvent.traceId` 必填改为可选+上下文兜底（消解 I-10 与伪代码 6-1 调用未传 traceId 的不一致） |
| D-04 | `requestHash` 口径 | `sha256(canonicalStringify({operatorId, taskId, documentId, cmd}))`，64 位小写 hex；canonical=对象键递归升序、数组保序、无空白、省略 undefined；`cmd` 整体纳入（含 `idempotencyKey`） | **消歧 + 补充**（按伪代码 `:537`；与 DDL 注释 `:945` "operatorId + route + body" 不一致） | 回写统一：将附录 B `idempotency_records.request_hash` 注释改为伪代码 6-1 口径，登记两者差异已裁决；要求 backend 复用 `requestHash` 单点 |
| D-05 | BR-87 角色推导默认算法 | 命题为顶点；`S(src→dst)`=支持、`A`=反对；仅被 S 指向→`CONCLUSION`（=roots）、仅 S 指向他者→`PREMISE`、两者→`SUB_CONCLUSION`、不参与有效 S 路径或仅经 `PENDING_RELABEL/PENDING_TIE` 相连→`UNDETERMINED`；A/J/M/I 不改角色（I 只合并节点，A 参与环检测）；`cycles` 取 S/A 有向环；仅 ACTIVE 关系参与 | **补充**（设计仅有角色语义与 `roots.length===1 && cycles.length===0` 判据，无算法） | 在 BR-87 条目/默认口径表登记算法（B3），标"由领域实现冻结" |
| D-06 | 空关系豁免后仍校验的检查项 | 空关系声明有效时：仍校验 `BR-56.PROP_NODE_COUNT`、`BR-56.REL_NODE_COUNT`、`BR-56.EDGE_MATCH`（空关系下后两项恒真）；跳过 `BR-56.NO_ISOLATED` 与 `BR-87.ROLE_GRAPH`；`BR-56.EMPTY_DECLARATION` 要求 `declareNoRelation=true` 且 `noRelationReason.trim().length>=10` | **与设计一致 + 消歧**（与表 6-8 `:503` 一致；消解 R3 "仍校验前三" 的歧义） | 以表 6-8 为准，删除/备注 R3 残留表述 |
| D-07 | `PermissionService` 7 方法统一签名/失败码/抛错策略 | 7 方法均 `({userId, ... , inTx?}) -> Promise<ServiceResult<T>>`；默认返回失败 `ServiceResult`、`inTx:true` 抛 `DomainError`；失败码按 KD-Q1 1.3 表；`assertCanAnnotate` 失败含 `FORBIDDEN_NOT_ANNOTATOR`、`assertCanManageTask/assertCanCreateTask`→`FORBIDDEN_NOT_CREATOR`、`assertCanExport`→`FORBIDDEN_CANNOT_EXPORT`、`assertGuideAdmin`→`FORBIDDEN_NOT_GUIDE_ADMIN`、`assertTaskMember`→`FORBIDDEN_NOT_MEMBER` | **补充**（设计 3.3 `:164`、6.8.1 `:601` 仅给名称；`assertCanAdjudicate` 签名与 I-1 一致） | 登记 7 方法完整签名与失败码表（B2/S-02） |
| D-08 | `TaskAccessPort` 增 `resolveTaskDocumentId` 与 `AccessDecision.taskStatus` | 端口方法 `{ resolveTaskDocumentId(taskId, documentId) -> number\|null, check(userId, taskDocumentId, action) }`；`AccessDecision` 增 `taskStatus:TaskStatus`（其余 `allowed, reason, conflictRole, docState, docVersion, roundNo` 同表 6-4）；`AccessAction` 8 值、`AccessReason` 5 值冻结 | **补充/新增**（`resolveTaskDocumentId` 为 B2 默认口径；`check` 签名不变；`taskStatus` 为表 6-4 草案所缺但 `PermissionGrant` 必需） | 在表 6-4 `TaskAccessPort` 行补充 `resolveTaskDocumentId` 与 `AccessDecision.taskStatus`，标注"实现口径补全" |
| D-09 | `createTxKernel(pool)` 工厂注入与幂等 scopeKey 映射 | `createTxKernel(pool) -> { withTransaction(fn), idempotencyStore:{find,save} }`；`withTransaction` 回调抛错或返回 `ok:false` 回滚；`scope` 7 值；`scopeKey` 映射 `RELATION_ADJUDICATION/PROPOSITION_ADJUDICATION/RELATION_VERSION_SUBMIT/PROPOSITION_FINALIZE→taskDocumentId`、`EXPORT→taskId`、`GUIDE_PUBLISH→guidelineVersionId`、`PRACTICE_PUBLISH→practiceId`；`find` 先于状态/版本守卫 | **补充**（`withTransaction(fn)`/`IdempotencyStore` 签名与 `:167/:482` 一致；无 pool 参数与"依赖注入"表述的落地方式为新增；DDL 注释只列 scope 值，未给映射） | 登记工厂注入方式与 scopeKey 映射表（S-06） |
| D-10 | 快照归属、`frozen_by`、`diagramHash` 落点、`NOT_FOUND_UNIQUE_SET` 状态码 | `server/kernel/snapshot` 归 kernel-domain；`frozen_by = source.frozenBy`（`SnapshotSource` 增 `frozenBy:number`）；`diagramHash` 进 `snapshot_json` 并作 `content_hash` 输入，**不新增 `export_snapshots.diagram_hash` 列**；`freeze` 缺唯一集/外键 1452 → 404 `NOT_FOUND_UNIQUE_SET` | **与 DDL 一致 + 消歧/偏差登记**（表 6-8 `:507` 为 404，纠正 R3 注册表 I-9 的 409；表 5-5 行 15 写 `diagram_hash` 但附录 B DDL 无此列，以 DDL 为准；`SnapshotSource.frozenBy` 为 B5 补充） | 登记 R3 I-9 的 409 为笔误、以 404 为准；登记 `export_snapshots` 以 DDL 为准不建 `diagram_hash` 列；补 `SnapshotSource.frozenBy` |
| D-11 | granularity 实现语言/路径/默认配置 | CommonJS `server/domain/granularity/index.js` + JSDoc（非 `.ts`）；函数名/字段/枚举/默认值与设计 6-2 逐字一致：`weights 0.4/0.3/0.3`、`subWeights 0.4/0.3/0.15/0.15`、`thresholdPercent 10`、`thetaMatch 0.5`、`algorithmVersion 'g1'`；`blocking` 恒 `false`；`hintCode` 仅 `HINT_GRANULARITY_DIVERGENCE\|null` | **偏差登记 + 补充**（设计 6.8.4 `:613` 写 `index.ts`、代码 6-2 用 TS 声明；仓库为纯 CommonJS JS 无构建链） | 登记 B1：以 CommonJS JS + JSDoc 落地、路径改 `index.js`；默认配置与 TBD-02 可配置口径不变 |
| D-12 | `validateType` 导出与 `computeKey`/`RelationKeyPolicy.keyOf` 关系 | `RelationValidator` 暴露 `validate/computeKey/detectDuplicates/detectJmConflicts/validateNestingAndLogic/validateType`；`computeKey` 与 `RelationKeyPolicy.keyOf` 同物（委托）；`validateType` 校验类型码 + 元数（不新增码） | **补充/消歧**（I-6 列 5 子函数未列 `validateType`，5.4.2 `:361` 提及 `validateType`；`RelationKeyPolicy` 与 `computeKey` 关系未写明） | 登记 `validateType` 属 I-6 导出集合；注明 `computeKey` 委托 `RelationKeyPolicy.keyOf` |
| D-13 | 领域类型与 `RelationGraph.status` 等 typedef | 领域输入输出统一 `server/domain/types.js` JSDoc：`PropositionCandidate/ConflictResult/MappingResult/ValidationIssue/ValidationReport/DiagramCheckReport/RoleReport/RelationGraph`（增可选 `status`、`relCode`、`dedupKey`）；`ConflictResult{ok,conflictPropCodes,reason,range}`；`MappingResult{personalId,uniqueId,status}`；`Layout=null` 时 layout 计数回退输入（见 Q2 2.3） | **补充**（设计未给字段/子函数参数；`ConflictResult` 仅 `:354` 提字段） | 登记 `server/domain/types.js` 为领域契约唯一说明；补 `layout=null` 口径 |
| D-14 | `kernel/files`、`kernel/notify` 本期范围 | 本轮不实现 `server/kernel/files/`、`server/kernel/notify/`（默认口径；待 lead 指派才排期） | **范围说明**（设计表 3-2 列出了这两个子包） | 在范围/交付说明登记"本期未实现，非验收范围"，避免答辩/文档误判 |
| D-15 | 审计事件与旧路由切换 | 10 类事件+4 种 result 与 DDL/6.8.2 一致；`AuditEvent` 13 字段中 `traceId` 可选（上下文兜底）、`entityType` 必填；旧 `admin.js:94,206,129-135`、`tasks.js:446` 的旧列读写须由 backend-modules 与 db-migration 新 `audit_logs` 同批改造 | **与设计一致 + 实施补充**（事件/result/列与 DDL `:940-943` 一致；traceId 兜底与旧路由同批要求为实施口径） | 登记"旧 audit_logs 路由与新表同批切换"的实施约束；文档中注明 6-1 审计 result 映射为唯一口径 |

### 5.2 与设计原文逐字一致（docs 仅核对登记，无需改设计）

- 响应信封 5 字段 `{code, bizCode, message, data, traceId}`、成功 HTTP 200 + `code:0` + `bizCode:'OK'`、失败 `code`=HTTP、500 `INTERNAL_ERROR` 必回填 traceId（`:401`）；59 个 bizCode 与 HTTP 分组（表 6-8 `:507`）。
- `Idempotency-Key` 必填、≤64 字符、缺失/超长 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`；同 key 同 hash→200 `replayed:true`（即使已裁定），异 hash→409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；失败整体回滚不写记录；草稿/修订/布局不走幂等（`:403`、`:537-543`、`:608`）。
- 校验次序（认证→权限预检→幂等键→事务/锁→权限复检→幂等 find→状态/版本→阻断→条目/结构→图示→落库/审计）与伪代码 6-1 一致（`:405`）。
- `PermissionService.assertCanAdjudicate(input)` 入参/`PermissionGrant` 9 字段/失败码（I-1 `:425`）；403 三分支次序 `NOT_MEMBER → NOT_ADJUDICATOR → INDEPENDENCE`；账号级读 `users.roles/can_export`、不直读业务表。
- `withTransaction(fn)`、`IdempotencyStore.find/save`、`AuditService.record/recordDeniedOutsideTx/recordOutsideTx`、`SnapshotService.freeze/loadByUniqueRelationSet/findActiveByDocument`、`AuditRepo.append/appendDetached`、`SnapshotRepo.insert/findByUniqueRelationSet/findActiveByDocument` 方法名与签名（`:167`、`:433-434`、`:482-484`）。
- 审计 10 个 `eventType`、4 个 `result` 及语义（401/403→`ACCESS_DENIED/DENIED`；409 `CONFLICT_PENDING_ITEMS`→`REJECTED`；其他 409→`DENIED`；422/500→`FAILED`）（`:434`、`:606`、代码 6-1 `:588-597`）。
- 图示一致性 6 个 check id、`DiagramCheckReport` 字段、`bizCode` 三级优先级、`diagramHash` 公式（表 6-8 `:497-506`）；`RelationValidator.validate` 6 个 `VALIDATION_*` 码与 F3/F4 分级、空关系不产 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`（I-6 `:430`）。
- `export_snapshots` `UNIQUE(unique_relation_set_id)`、`snapshot_json/content_hash/frozen_by/frozen_at` 与 `audit_logs` 13 业务列、`idempotency_records` 7 列、`users.can_export TINYINT(1) NOT NULL DEFAULT 0`（附录 B `:774-779`、`:916-947`）。
- 字符索引 UTF-16 码元闭开区间 `[start,end)`、与 JS 字符串索引一致、禁 SQL `CHAR_LENGTH/SUBSTRING` 算索引（`:612`、D-11）。
- 10% 差异度：`server/domain/granularity` 纯函数、只提示不阻断、默认权重/阈值/θ/`g1`、权重归一化、IoU≥θ 保序 DP、标签成本 0/0.5/1、`exceeded = D% > thresholdPercent` 时 `hintCode='HINT_GRANULARITY_DIVERGENCE'`（`:613-629`）。
- `PENDING_REMAP` 仅 warning 不阻断（C-06 `:113`）；`WARN_PENDING_REMAP`、`HINT_GRANULARITY_DIVERGENCE`（表 6-4b `:472`）。
