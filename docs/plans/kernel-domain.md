# kernel-domain 工作计划（公共内核与共享领域规则）

> 修订记录（2026-12-28）：修正 PermissionGrant 字段数（9）、AuditRepo 映射列数（13）、`frozen_by` 口径（`source.frozenBy`）、spec 引用行号；验收补全冻结 bizCode 与 check id；统一单测入口为 `npm --prefix tests run test:unit`。
> 依据：`docs/specs/kernel-domain.md`（下称 spec，`§x` 指 spec 章节）与 `.codebuddy/agents/kernel-domain.md`；设计依据同 spec 第 5 行（依据）（设计文档 v1.1、表 5/6 注册表、DDL 附录 B）。
> 范围：仅 `server/kernel/`、`server/domain/`、`tests/unit/kernel/`、`tests/unit/domain/`（+ JSDoc 类型文件 `server/domain/types.js`，为执行细化的纯注释文件）。本轮只写本计划，不改其他文件、不执行 git；提交由主 Agent 统一按 `kernel-domain: <摘要>` 执行。
> 运行环境：Node v24.18.0（`node --test <dir>` 可用），CommonJS + JSDoc，`node:test` + `node:assert/strict`，不新增依赖、不改 `server/package.json`。
> 标注：**【冻结】**＝设计第 5/6 章/DDL 逐字；**【默认】**＝spec §6 建议口径，未获裁决前按此开工，裁决后集中改单点（各任务标"决策点"）。

## 1. 可执行任务清单

| 编号 | 目标 | 文件/目录 | 前置 | 完成标准 |
|---|---|---|---|---|
| **T1** P1 kernel/http 信封与错误码 | `errors.js`：全量 bizCode→HTTP 表（59 码：401×3、403×7、404×5、409×17、410×4、422×22、500×1）、`httpStatusOf`、`DomainError(status,bizCode,data?)`、`ServiceResult.ok/fail`、`newTraceId`（32 位 hex）；`send(res, result, traceId)`；traceId/notFound/internalError 中间件工厂 | `server/kernel/http/{errors,response,handlers}.js` | 无（纯函数，立即开工） | 表驱动覆盖全 59 码且未知码抛编程错误；成功 HTTP 200 + `{code:0,bizCode:'OK',message,data,traceId}`；失败 `code===HTTP`；500 必回填 traceId；`tests/unit/kernel/http.test.js` 全绿 |
| **T2** P1 kernel/tx 事务/幂等/乐观锁 | `createTxKernel(pool)` → `withTransaction(fn)` + `idempotencyStore.find/save`；`assertIdempotencyKey`；`requestHash`；`assertVersion`；内部 canonical JSON；`IdempotencyStore.save` 唯一键冲突回读（同 hash 重放、异 hash 409） | `server/kernel/tx/{index,transaction,idempotency,hash,version}.js` | T1（`DomainError`）；真实 SQL 对齐需 db-migration 落 `idempotency_records` | fake conn：成功 COMMIT、抛错/返回 `!ok` ROLLBACK、`finally` release；键 1/64 通过，缺失/空/65→422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`；requestHash 恒 64 hex、键序无关、payload/operatorId 变则变（固定向量）；`assertVersion` 失配→409 `CONFLICT_VERSION_STALE{expected,current,field}`；SQL 列为 `scope, scope_key, idem_key, request_hash, result_json` |
| **T3** P1 domain/proposition | `CharRange`（`length/isValidRange/overlaps/slice`，UTF-16 码元）；`OverlapPolicy`（`checkCandidate/assertValidForLock/isOverlapping/conflicts`）；`PropositionMappingPolicy`（`mapBySpan/recheckAfterRevision`） | `server/domain/proposition/{charRange,overlapPolicy,mappingPolicy,index}.js`；typedef 入 `server/domain/types.js` | 无（立即开工） | 相接 `[0,5)+[5,10)` 通过；交叉/包含/相同→`VALIDATION_OVERLAP`；越界/零长/负区间→`VALIDATION_OUT_OF_RANGE`（`reason_start ≤ start < end ≤ reason_end`）；非原文切片→`VALIDATION_NOT_VERBATIM`；emoji 代理对 `"😀".length===2`；`ConflictResult{ok,conflictPropCodes,reason,range}`；`PENDING_REMAP` 不抛错；`overlapPolicy/mappingPolicy/charRange.test.js` 全绿 |
| **T4** P1 domain/relation | `RelationKeyPolicy`/`computeKey`；`RelationValidator.validate`（F3/F4 分级、默认 maxDepth=5 可配）及 `detectDuplicates/detectJmConflicts/validateNestingAndLogic/validateType` | `server/domain/relation/{relationKeyPolicy,relationValidator,index}.js` | 无（与 T3 并行，共享 typedef 对齐） | 键 `S\|p1\|p2`、`A\|p3\|r1`、`J\|p2\|p4\|p5`；S/A 顺序敏感、J/M/I 端点排序；6 码（`VALIDATION_RELATION_TYPE_NOT_ALLOWED`/`VALIDATION_ARITY_INVALID`/`VALIDATION_NESTING_INCONSISTENT`/`VALIDATION_ENDPOINT_INVALID`/`VALIDATION_DUPLICATE_RELATION_KEY`/`VALIDATION_JM_AMBIGUOUS`）均有断言；F3 仅 J/M 入 `warnings` 不阻断，F4 J/M 入 `issues` 且 `ok=false`；`issues[].bizCode`、`normalizedRelations[].dedupKey`；不产 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`；`relationKey/relationValidator.test.js` 全绿 |
| **T5** P1 domain/diagram | `deriveRoles`（BR-87 角色图）；`DiagramConsistencyChecker.check`（6 个冻结 check id、3 级 `bizCode` 优先级、显式空关系、`diagramHash`、F3/F4 分级） | `server/domain/diagram/{deriveRoles,diagramConsistencyChecker,index}.js` | T4 的类型约定（并行开发、联调对齐） | `failedChecks` 精确值（`BR-56.PROP_NODE_COUNT`/`BR-56.REL_NODE_COUNT`/`BR-56.EDGE_MATCH`/`BR-56.NO_ISOLATED`/`BR-87.ROLE_GRAPH`）；空关系未声明或理由去空白<10→`VALIDATION_EMPTY_RELATION_NOT_DECLARED`；声明通过时 skip 孤立/角色、仍检 PROP_NODE_COUNT；仅 ROLE 失败→`VALIDATION_ROLE_GRAPH_INVALID`，其余失败→`VALIDATION_DIAGRAM_INCONSISTENT`；`diagramHash` 同输入同值；`deriveRoles` 4 角色 + `PENDING_RELABEL/PENDING_TIE`→`UNDETERMINED`；`diagram.test.js` 全绿。**决策点 B3** |
| **T6** P1 domain/granularity | `computePropositionGranularity`、`computeRelationStructureGranularity`、默认配置（`b0.4/l0.3/r0.3`、子权重 `0.4/0.3/0.15/0.15`、threshold 10、thetaMatch 0.5、`g1`）、`GranularityReport` | `server/domain/granularity/{index,proposition,relationStructure,dp}.js` | 无（立即开工） | 字段/枚举逐字同设计 6-2；相同版本 `diffPercent=0/exceeded=false/hintCode=null/blocking:false`；版本对称；IoU≥0.5 匹配、保序 DP；标签全同/仅主同/其余=0/0.5/1；命题阶段 `weights` 归一（`0.4/0.7,0.3/0.7,0`）、`sourceWeights` 保留原值、`weightsNormalized`；关系阶段 B=L=0、子权重归一；`diffPercent=10` 不超、`10.01` 超并 `hintCode='HINT_GRANULARITY_DIVERGENCE'`；`config` 局部覆盖；`pairs` 逐对；`granularity.test.js` 全绿。**决策点 B1** |
| **T7** P2 kernel/identity | `createPermissionService({pool, taskAccessPort})`：`assertCanAdjudicate`（I-1 冻结）+ `assertCanAnnotate/assertCanManageTask/assertCanExport/assertGuideAdmin/assertTaskMember/assertCanCreateTask`；`TaskAccessPort` 端口声明（JSDoc 契约，无实现，`check` + 默认口径 `resolveTaskDocumentId`） | `server/kernel/identity/{permissionService,taskAccessPort,index}.js` | T1；`TaskAccessPort` 实现归 backend-modules；`users.can_export` DDL 归 db-migration；纯逻辑 + fake port 可先开工 | 403 三分支：`FORBIDDEN_NOT_MEMBER`→`FORBIDDEN_NOT_ADJUDICATOR`→`FORBIDDEN_INDEPENDENCE`（`conflictRole:'ANNOTATOR'`）；文书不存在→404 `NOT_FOUND_TASK_DOCUMENT`；禁用账号→401 `ACCOUNT_DISABLED`；`PermissionGrant` 9 字段齐全；`inTx:true` 复检；`assertCanExport` 三路径（`can_export=1`/创建者/拒绝 `FORBIDDEN_CANNOT_EXPORT`）；`assertGuideAdmin` 失败 `FORBIDDEN_NOT_GUIDE_ADMIN`；kernel 不直读业务表（fake port 计数断言）；`identity.test.js` 全绿。**决策点 B2** |
| **T8** P2 kernel/audit | `createAuditService({pool})`：`record(tx,event)`、`recordDeniedOutsideTx(pool,event)`、`recordOutsideTx(pool,event)`；`AuditRepo.append/appendDetached`；`AuditEventType`（10 值常量）、`result` 语义（SUCCESS/FAILED/DENIED/REJECTED）；事件选择辅助（401/403→`ACCESS_DENIED`） | `server/kernel/audit/{auditService,auditRepo,index}.js` | T1；新 `audit_logs` DDL（db-migration）；纯映射 + fake conn 可先开工 | `record` 用传入 tx、返回 `{auditId}`、repo 异常冒泡不吞；`recordDeniedOutsideTx/recordOutsideTx` 内部异常不外抛；10 个 `eventType` 与 4 个 `result` 均可映射；13 列 snake_case 映射（`operatorId→operator_id`、`taskDocumentId→task_document_id`、`before/after→before_json/after_json`、`traceId→trace_id`、`operatorRole→operator_role`）；无 UPDATE/DELETE 导出；`audit.test.js` 全绿 |
| **T9** P3 kernel/snapshot | `createSnapshotService({pool})`：`freeze(tx, source)`、`loadByUniqueRelationSet(conn,id)`、`findActiveByDocument(conn,tdId)`；`SnapshotRepo.insert/findByUniqueRelationSet/findActiveByDocument`；`SnapshotVO` 10 字段 | `server/kernel/snapshot/{snapshotService,snapshotRepo,index}.js` | T1；`export_snapshots` DDL；`SnapshotSource` 由 backend-modules `buildFinalSnapshotSource` 装配；fake conn 可先开工 | 首次 `reused:false`、同 `unique_relation_set_id` 再调 `reused:true` 不新增行；缺失唯一集→404 `NOT_FOUND_UNIQUE_SET`；`frozen_by = source.frozenBy`（由 `buildFinalSnapshotSource` 按 operatorId 填入，`freeze` 无 operatorId 参数）；`diagramHash` 进 `snapshot_json` 与 `content_hash` 输入；只 INSERT/SELECT；`snapshot.test.js` 全绿。**决策点 B5** |
| **T10** P3 联调缺陷修复 | 按 qa-verify 失败报告修 kernel/domain（TC-UC12-01～17 判据、TC-UC11-10、TC-UC12-12 并发同 key）；确认 `server/utils/finalVersion.js` 无引用（由 backend-modules 删除） | 仅 kernel/domain 相关文件 + 对应单测 | T1–T9 落地；backend-modules P2/P3 服务；qa-verify L2–L3 报告 | spec §5 集成判据涉及的 409/422 码、`ValidationReport`、`DiagramCheckReport`、`RevisionResultVO.pending`、`GranularityReport` 失败项清零；无跨目录改动 |
| **T11** P4 granularity 教学复用验收 | 验证 F3/F4/教学调用同一 `compute*` 函数与 `HINT_GRANULARITY_DIVERGENCE`；补回归单测（仅提示不阻断） | `server/domain/granularity/*`、`tests/unit/domain/granularity.test.js` | T6；教学模块（backend-modules/frontend） | 同输入在 F3/F4/教学输出逐字段一致；`blocking` 恒 `false`；不参与 `RelationValidator/DiagramConsistencyChecker` |
| **T12**（条件）kernel/notify | 仅 lead 指派时实现站内通知；默认不做 | `server/kernel/notify/` | lead 指派 | 指派时另行约定；本计划不含验收 |

任务总数 12（其中 T12 条件执行）。

## 2. 分期与顺序（对齐设计 8.1 P1–P4）

| 阶段 | 任务 | 开工条件 / 需等待 |
|---|---|---|
| **P1（M1）** | T1 → T2；T3、T4 → T5；T6（可与 T1 并行） | **现在即可开工**：T1、T3、T4、T6 零外部依赖；T2 仅需 T1 与 `DomainError`；T5 需 T4 的 `RelationGraph/EndpointRef` typedef（并行开发、联调前对齐）。需等待：T2 的 SQL 真实列对齐一次（db-migration 落 `idempotency_records` 后，L2 由 qa 覆盖）；测试目录由 qa-verify 建 `tests/package.json`（不阻塞，直接 `node --test` 文件即可） |
| **P2（M2）** | T7、T8 | 可先写纯逻辑（角色判定、事件映射）与 fake port/conn 单测；需等待：`users.can_export` 与新 `audit_logs` DDL（db-migration）、`TaskAccessPort` 实现（backend-modules task 模块）、B2 裁决（未决按默认口径） |
| **P3（M3）** | T9、T10 | T9 先写 fake；需等待：`export_snapshots` DDL、backend-modules `buildFinalSnapshotSource` 与 UC-12 提交事务接线、B5 裁决；T10 需 qa-verify 集成报告 |
| **P4（M4）** | T11；T12 条件 | 需等待：教学模块落地；T11 只做复用验证，不在 domain 新增教学专用分支 |

启动顺序建议：先做 **T1 → T3/T6/T4（并行）→ T5 → T2**，P1 闭环后再入 T7/T8/T9。

## 3. 里程碑、提交点与节奏

| 里程碑 | 验收标准 | 提交点（主 Agent 提交，格式 `kernel-domain: <摘要>`） |
|---|---|---|
| **M1 P1 内核与领域纯函数** | `node --test tests/unit/domain tests/unit/kernel` 全绿；`server/domain/**` 无 `require('mysql2'|'express'|'../db')`；59 个 bizCode 表驱动 100% 覆盖 | ① `kernel-domain: P1 kernel/http 统一信封与错误码映射`（T1）；② `kernel-domain: P1 kernel/tx 事务、幂等与乐观锁`（T2）；③ `kernel-domain: P1 domain proposition/relation/diagram 纯函数与单测`（T3–T5）；④ `kernel-domain: P1 domain granularity 差异度与单测`（T6） |
| **M2 P2 身份与审计** | 403 三分支/10 类审计事件/4 种 result 单测通过；repo 列映射与 DDL 对齐 | ⑤ `kernel-domain: P2 kernel/identity PermissionService 与 TaskAccessPort`（T7）；⑥ `kernel-domain: P2 kernel/audit AuditService 与 AuditRepo`（T8） |
| **M3 P3 快照与联调** | `SnapshotService` 单测通过；TC-UC12 涉及领域判据清零；`finalVersion.js` 无引用 | ⑦ `kernel-domain: P3 kernel/snapshot SnapshotService 与 SnapshotRepo`（T9）；⑧ `kernel-domain: P3 集成缺陷修复`（T10，按需可多次，摘要带 TC 编号） |
| **M4 P4 复用验收** | F3/F4/教学同一 domain 函数行为一致 | ⑨ `kernel-domain: P4 granularity 教学复用验收`（T11） |

节奏规则：每任务"实现 + 同批单测"一次交付，单测全绿且改动只在本角色目录才请求提交；失败或未完成不提交；不改写历史（不 amend/rebase/push）；每次交付附测试命令与结果、依据 BR/RID/TC 编号。单测命令：`node --test tests/unit/domain tests/unit/kernel`（qa 的 `tests/package.json` 就绪后统一入口 `npm --prefix tests run test:unit`）。

## 4. 阻塞项（≤5，待 lead/用户拍板；未决前按"默认"开工，裁决后只改单点）

| # | 待拍板事项 | 建议默认口径 | 影响/改动集中点 |
|---|---|---|---|
| **B1** | granularity 语言：设计 6-2 为 `export function`（TS，路径 `index.ts`），仓库为纯 CommonJS JS 无 TS 构建 | 采用 **CommonJS `server/domain/granularity/index.js` + JSDoc `@typedef`**，函数名/参数字段/枚举/默认值逐字对齐 6-2；不改 `server/package.json`、不加构建链 | T6；若改真 `.ts` 需 lead 决定构建链，改动集中在 `server/domain/granularity/` |
| **B2** | `PermissionService` 除 `assertCanAdjudicate` 外 6 个方法未冻结签名/返回类型；`assertCanAdjudicate(任务,文书)` 与 `TaskAccessPort.check(userId, taskDocumentId, action)` 之间 `taskDocumentId` 解析无归属 | 统一 `({userId, taskId?, documentId?, ...}) → Promise<ServiceResult<T>>`（写路径 `inTx:true` 复检抛 `DomainError`）；`TaskAccessPort` 增 `resolveTaskDocumentId(taskId, documentId)` 由 task 模块实现（不改冻结的 `check` 签名）；失败码按 spec §3.3 | T7 + backend-modules task 模块；解析调用封在 `PermissionService` 内部一个函数 |
| **B3** | BR-87 角色推导算法未冻结（S/A 边方向、根定义、A/J/M/I 与嵌套节点是否参与、`PENDING_*` 传播） | 以命题为顶点；`S(src→dst)`=src 支持 dst，`A(src→dst)`=src 反对 dst；仅被 S 指向→`CONCLUSION`（=roots）；仅 S 指向他者→`PREMISE`；既被 S 指向又 S 指向他者→`SUB_CONCLUSION`；不参与有效 S 路径或仅经 `PENDING_RELABEL/PENDING_TIE` 相连→`UNDETERMINED`；A/J/M/I 不改角色；`cycles` 取 S/A 有向环；`I` 只合并节点 | T5；算法封在 `deriveRoles` 单文件，改算法只改该文件 + `diagram.test.js` |
| **B4** | `request_hash` 口径不一致：伪代码 6-1 `sha256(canonical({operatorId,taskId,documentId,cmd}))` vs DDL 注释 `operatorId + route + body` | 按**伪代码 6-1**；`requestHash({operatorId, taskId, documentId, cmd})` 单点导出，canonical=递归键排序、无空白，固定测试向量；backend-modules 调 `save` 必须复用该函数 | T2 + backend-modules 调用方；改口径只改 `server/kernel/tx/hash.js` 及调用参数 |
| **B5** | `server/kernel/snapshot/` 是否归 kernel-domain；`NOT_FOUND_UNIQUE_SET` 状态码冲突（R3 注册表 409 vs 表 6-8 404）；`frozen_by`/`diagramHash` 落列 | snapshot 归 **kernel-domain**；码以表 6-8 为准 **404 `NOT_FOUND_UNIQUE_SET`**；`frozen_by = source.frozenBy`（随 `SnapshotSource` 传入，R3 SnapshotSource 含 `frozenBy:number`）；`diagramHash` 进 `snapshot_json` 并作 `content_hash` 输入；`freeze` 不自行开事务、用调用方传入 tx | T9；仓库/服务单点 |

补充默认口径（不单独阻塞，按 spec §3 执行，若反对请尽早提出）：`ServiceResult<T>`/`DomainError` 形状（spec §3.1/§3.2）、traceId=32 位 hex 由 app 中间件写入 `req.traceId` 并回 `X-Trace-Id`、`createTxKernel(pool)` 工厂注入、空关系豁免后仍校验 PROP/REL/EDGE 三项、`AuditEvent.traceId` 缺失时由调用上下文兜底、`kernel/files` 与 `kernel/notify` 默认不实现。

## 5. 与其他 agent 的交接物

**给 backend-modules（服务层接入，接口以本计划 + spec 为准）**
- kernel/http：`DomainError(status, bizCode, data?)`、`ServiceResult.ok(data, traceId?)` / `ServiceResult.fail(httpStatus, bizCode, message?, data?, traceId?)`、`send(res, result, req.traceId)`、`httpStatusOf(bizCode)`、`newTraceId()`、trace/notFound/internalError 中间件工厂（app.js 接入由 backend-modules 做）；新代码禁用 `utils/response.js`。
- kernel/tx：`createTxKernel(pool)` → `{ withTransaction(fn), idempotencyStore: { find(tx,{scope,scopeKey,idemKey}), save(tx,{scope,scopeKey,idemKey,requestHash,resultJson}) } }`；`assertIdempotencyKey(value)`；`requestHash({operatorId,taskId,documentId,cmd})`；`assertVersion(field, expected, current)`（失配抛 409 `CONFLICT_VERSION_STALE{expected,current,field}`）。scope 7 值及 scopeKey 默认表见 spec §3.2；`find` 必须在状态/版本守卫之前。
- kernel/identity：`createPermissionService({pool, taskAccessPort})`；task 模块需实现 `TaskAccessPort`：`check(userId, taskDocumentId, action: 'OPEN'|'SAVE_DRAFT'|'SUBMIT'|'REVISE_PROPOSITION_SET'|'ANNOTATE'|'MANAGE'|'EXPORT'|'VIEW') → AccessDecision{allowed, reason?, conflictRole?, docState, docVersion, roundNo}`，及（B2 默认）`resolveTaskDocumentId(taskId, documentId) → number|null`；`reason` 枚举 `NOT_MEMBER/NOT_ADJUDICATOR/NOT_ANNOTATOR/INDEPENDENCE/NOT_CREATOR`（以 spec §3.3 为准）。
- kernel/audit：`createAuditService({pool})` → `record(tx, event)`、`recordDeniedOutsideTx(pool, event)`、`recordOutsideTx(pool, event)`；`AuditEvent` 字段见 spec §3.4（调用方传 `eventType/action/operatorId/entityType/result/traceId/ip`；`action` 用设计/R3 已出现示例，如 `relation.adjudication.submit`）；409 `CONFLICT_PENDING_ITEMS`→`REJECTED`，401/403 及其他 409→`DENIED`，422/500→`FAILED`。
- kernel/snapshot：`createSnapshotService({pool})` → `freeze(tx, source)`、`loadByUniqueRelationSet(conn, id)`、`findActiveByDocument(conn, taskDocumentId)`；`SnapshotSource` 由 annotation 的 `buildFinalSnapshotSource` 装配（含 `uniquePropositionSetId/uniqueRelationSetId/snapshotJson/contentHash/diagramHash`；B5 默认补充 `frozenBy`）。
- domain：`RelationValidator.validate({relations, propositions, guideline, stage:'F3'|'F4', mode, options})` 与 `DiagramConsistencyChecker.check({..., stage})` 只在 F3 保存/提交（F3 仅 warning）与 F4 管制点（F4 硬阻断）调用，不得复制规则；`computePropositionGranularity`（UC-11）/`computeRelationStructureGranularity`（UC-12 可选/教学）直接调用；输入输出 typedef 见 `server/domain/types.js` 与各包 `index.js` JSDoc。
- 协同注意：旧 `POST /tasks/:id/adjudicate` 410、删除 `server/utils/finalVersion.js`、旧路由改走 `AuditService`（`routes/admin.js:94,206,129-135`、`routes/tasks.js:446` 旧列）由 backend-modules 执行，须与 db-migration 新 `audit_logs` 切表同批。

**给 qa-verify**
- L1 单测落位（我负责）：`tests/unit/domain/{charRange,overlapPolicy,mappingPolicy,relationKey,relationValidator,diagram,granularity}.test.js`；`tests/unit/kernel/{http,tx,identity,audit,snapshot}.test.js`。约定：CommonJS、`node:test`、`node:assert/strict`、零外部依赖、不连库（fake tx/conn/port 测试内联，不依赖 `tests/helpers`）；不修改 `tests/package.json`、不写 `tests/db|fixtures|integration`。
- 需 qa 提供：`tests/package.json` 的 `test:unit` 脚本与运行说明（未就绪时我用 `node --test <files>` 直接跑）；L2–L3 的 TC-UC12-01～17、TC-UC11-10、TC-UC12-12 集成/E2E 由 qa 主导；断言口径以 spec §5 边界与设计表 5/6 为准；失败先给报告（TC 编号 + 期望/实际码 + traceId），我只修 kernel/domain。

**给 db-migration**
- 我依赖的列（须与设计附录 B 逐字一致）：`idempotency_records(scope, scope_key, idem_key, request_hash CHAR(64), result_json, UNIQUE(scope,scope_key,idem_key))`；`audit_logs(event_type ENUM 10 值, action, operator_id, operator_role, task_id, task_document_id, entity_type, entity_id, before_json, after_json, result, trace_id CHAR(32), ip)`；`export_snapshots(id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id UNIQUE, guideline_version_id, snapshot_json, content_hash, frozen_by, frozen_at)`；`users.can_export`。我无需编写 DDL/迁移，列名以 DDL 为唯一来源，落地后我做一次 SQL 对齐核对。
- 风险提醒：新 `audit_logs` 列替换旧列前，须确认 backend-modules 已同步改造旧路由写入/查询，否则旧路由 500（见 §6 R3）。

## 6. 风险与应对

| # | 风险 | 应对 |
|---|---|---|
| R1 | B1–B5 未冻结导致返工 | 决策点各自封在单点文件/函数（`hash.js`、`deriveRoles.js`、`granularity/index.js`、`permissionService.js` 内部解析、`snapshotService.js`）；typedef 集中 JSDoc；裁决后只改单点 + 对应单测 |
| R2 | 旧 `audit_logs` 列切换打断旧路由（`admin.js`/`tasks.js` 500）或旧 `fail()` 路径残留 | 与 backend-modules/db-migration 约定同批切换；kernel 不碰旧文件；P3 旧路由清理后再评估删 `utils/response.js` |
| R3 | 与 backend 的 SQL 列/事件语义漂移（traceId/ip 缺传、scopeKey 口径、result 取值） | 交接清单固化字段；repo 用 fake conn 单测锁列映射；scopeKey 默认表写入交接口径，由 backend 按表传参 |
| R4 | DDL 未就绪阻塞 T2/T7/T8/T9 | 以 fake tx/conn/port 先完成逻辑与单测；DDL 落地后只补列名对齐，真实事务/并发由 qa L2 覆盖 |
| R5 | BR-87/映射/`request_hash` 等口径主观，TC 判据偏差 | 单点可替换；测试直接引用 spec §5 的 TC 边界（`TC-UC12-09/04/05/07/08`、`TC-UC06-03`、`TC-UC11-04`）；集成失败按 qa 报告修 |
| R6 | UTF-16 代理对/emoji、区间边界（相接、零长、reason 边界）出错 | `charRange.test.js` 专项覆盖代理对；所有索引只用 JS 码元；原文校验严格 `slice(start,end)===text` |
| R7 | 测试基础设施（`tests/package.json`、目录）未就绪 | 不依赖 npm 包，自建 `tests/unit/{kernel,domain}/` 文件并以 `node --test` 运行；目录/脚本由 qa 补齐后复用，不冲突 |
