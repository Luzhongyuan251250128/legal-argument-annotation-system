# backend-modules 工作 Spec

> 修订记录（2026-12-31，P4/T13 本版，backend-modules）：按 lead P4 裁决与 db `database/teaching_schema.sql`（15 表）落盘教学模块——① §2.2(g) 由「P4 细化」改为**已冻结契约**（14 个端点 + DTO + bizCode 映射 + 只写 `teaching_*` + 审计 action）；② §2.3 #14 旧 `GET/POST /teaching/practice` 定为 **404**（删除旧路由，kernel `notFoundHandler`），不套用 4 个 `GONE_*` 与第 60 码；③ §2 表中 `teaching.js` 行、§4 P4 行改为已完成/交付；④ 新增 §10 P4 实现说明（数据模型、端点与 DTO、错误码映射、裁剪口径、验证命令与结果）。未改任何 P1–P3 冻结路径/bizCode/kernel/domain/frontend。
>
> 修订记录（2026-12-31，本版，backend-modules）：按 lead 裁决与 qa `tests/GAPS.md` 回写 P2 缺陷修复口径——① GAP-020：`POST /guides` 冻结为 `parsed.versionNo` 必填（parsed 至少含 versionNo，缺失 422 `VALIDATION_REQUIRED_FIELD_MISSING` `issues[0].field='parsed.versionNo'`，§2.2(c)）；② GAP-016③：`TaskAccessPort.check` 裁定类 action 优先级改为 **NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR**（成员为 ANNOTATOR 且有本文书标注历史且 `users.roles` 含 `adjudicator` → `INDEPENDENCE`；纯标注账号仍 `NOT_ADJUDICATOR`，§2.6）；③ GAP-019：`POST /tasks/:taskId/submit`（E01）失败不写业务审计，仅 401/403 写 `ACCESS_DENIED`（§3.6 已一致）；④ GAP-021：`unique_relation_endpoints` 按 DDL 列写（`baseline_prop_set_id`、`endpoint_type∈{UNIQUE_PROPOSITION,UNIQUE_RELATION}`，无 `guideline_version_id`）；⑤ GAP-022：关系侧 `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED` 统一带 `data{taskDocumentId, requiredUseCase:'UC-11'}`；⑥ GAP-023：`commitUniqueRelationSet` 对 `ADOPT`/`AUTO_PASS` 未带 `valueJson.relation` 时由 `adoptedVersionId`/候选关系解析终态关系；⑦ 关系版本 DTO 增加 `propositions`（当前唯一命题集端点候选）且 `relations` 为 `RelationGraph[]`，workspace `columns[]` 增 `versionId`/`versionNo`/`status`（见 §8.6）。未改任何冻结路径/bizCode/kernel/domain/db/frontend。
> 修订记录（2026-12-28，本版）：按已裁决口径与跨智能体答复（`docs/decisions/answers/{backend-modules,kernel-domain,db-migration,frontend-dev,qa-verify,docs-acceptance}.md`，下称"答案"）正式落盘并复核——B1–B5、G-01～G-11 改为"已裁决（2026-12-28）/已确认"；冻结 HTTP 路径/DTO/字段/错误码/权限口径/410 批次/旧 reset 与 deactivate 语义/测试库与切库时序（P1 仍连旧库 `argument_annotator`，P2/P3 切 `argument_annotator_v2`）；同步 kernel 最终口径（`TaskAccessPort.resolveTaskDocumentId` + `check`、`AccessDecision.taskStatus`、`WorkflowPort.resetToDraft`、账号级 `assertCanManageTask/assertCanExport`、`GONE_USE_VERSIONED_ANNOTATION_API` 第 60 码）与旧 `audit_logs`/deactivate 改造同批约束；已完整复核编号、引用、依赖、里程碑与验收标准。
> 修订记录（2026-12-28，前版）：修正过期/错误引用与口径——§2 表设计交叉引用与 exports 410 时机、§4 阶段范围与 TC 验收、§5.2 路径精确化、§6 G-01/G-03/G-05/G-11、R-01/R-06，与设计第 5/6/7/8 章及现有代码核对一致。

> 角色：`backend-modules`（后端业务模块助手）。依据：设计文档 v1.1 `final_doc_text.txt`（下称"设计"，行号 `D:n`）§3.2–3.4、§3.6、§4 ADR-01/02/03/04/05/08、§5.1、§6.1–6.9、§7.3、§8.1、§8.3；用例 UC-01～UC-18；已裁决口径（2026-12-28）与六份答案；现状 `server/` 代码。
> 状态：契约与默认口径已按"已裁决（2026-12-28）"冻结；实现以本文件与答案为准，设计未回写项由 docs 登记（答案 BE-Q6、KD-Q5）。本文件标"已裁决/已确认"的条目不再待确认。

## 1. 角色与职责边界

### 1.1 负责范围
- `server/modules/guide/`：`GuideService`（`importVersion` / `publish` / `upsertElementType` / `disable`）、`GuideQueryPort`（`getVersionWithTypes` / `findPublishedVersion`）、`GuidelineRepo`。
- `server/modules/task/`：`DocumentService`（`importDocument` / `correctReason` / `findByHash`）、`AssignmentPolicy.checkExclusive`、`WorkflowPort.apply` 与 `WorkflowPort.resetToDraft`、`TaskAccessPort`（`check` + `resolveTaskDocumentId`）、`TaskDocumentQueryPort`（`getTaskDocument` / `lockTaskDocument` / `switchActivePropositionSet` / `switchActiveRelationSet` / `listSubmittedVersionIds`）、`TaskDocumentRepo` / `TaskMemberRepo`。
- `server/modules/annotation/`：`AnnotationService`（`getPropositionVersion` / `savePropositionDraft` / `finalizePropositionVersion` / `getRelationVersion` / `saveRelationDraft` / `submitRelationVersion` / `saveAnnotationDiagram`）、`AnnotationQueryPort`、`AnnotationReadPort`、`AnnotationResultPort`（6 个写方法，内部 `FinalSetBuilder` 实现）、`AnnotationRepo` 族。
- `server/modules/adjudication/`：`AdjudicationService`（`getRelationWorkspace` / `saveRelationDecisions` / `submitRelationAdjudication` / `revisePropositionSet` / `saveWorkbenchDiagram` + `getPropositionWorkspace` / `savePropositionDecisions` / `submitPropositionAdjudication` / `reopenPersonalFinalization`）、`ExpertReferralService`、`PendingBlockChecker.collect`、`AdjudicationRepo` / `AdjudicationItemRepo`。
- `server/modules/export/`：`ExportService`（`export` / `listExports` / `download`）、`ResultQueryService.getFinalResult`、`ExportRepo`。
- `server/modules/teaching/`：`TeachingService`（P4，UC-16～18），只读写 `teaching_*`。
- 装配与旧接口过渡：`server/container.js`（新增，唯一装配点）、`server/app.js`（`createApp(deps?)` 工厂）、`server/db.js`（1 行默认库名）、`server/.env.example` 示例、`server/routes/*.js` 的薄控制器化/410 过渡与旧 `audit_logs`/deactivate 改造；`server/utils/finalVersion.js` P3 随旧裁定路由删除；`server/utils/response.js` P3 引用清零后删除；`server/utils/extract.js` 保留供 documents 模块调用。

### 1.2 模块内部分层（ADR-02）
- `api/`：取参、鉴权中间件、调本模块 service、用 kernel/http `send(res, resultOrError, req.traceId)` 映射；**不写 SQL、不开事务、不判业务**。
- `service/`：编排、`withTransaction(fn)`、调端口与共享 domain；返回 `ServiceResult<T>`。
- `repo/`：唯一 SQL 位置，只接收 `tx/conn`，不 commit/rollback、不返回业务码，只访问本模块拥有的表（表归属见设计表 3-1、附录 A）。
- `index.js`：仅导出本模块端口给其他模块；跨模块禁止 import 对方 repo、禁止直接读写对方表（依赖边 E-01～E-11、E-31～E-37）。
- 不设 `/api/v1` 前缀（沿用现有根路径）；不迁 Spring Boot、不拆微服务（ADR-01）。

### 1.3 明确不碰
- 不改 `database/`（含 `schema_v2.sql`、`schema.sql`、DDL、迁移脚本、夹具、种子数据）；不改 `frontend/`；不改 `server/domain/`、`server/kernel/`（含 `kernel/identity`、`kernel/audit`、`kernel/snapshot`、`kernel/tx`、`kernel/http`）；不改 `docs/`（除本 spec 与本角色 plan）；不执行 git 命令（由主 Agent 统一提交）。
- 不在路由/服务中复制领域规则：命题重叠与映射用 `domain/proposition`（`OverlapPolicy`、`PropositionMappingPolicy`、`CharRange`），关系校验/判重/嵌套/J-M 用 `domain/relation`（`RelationValidator.validate`、`RelationKeyPolicy`），图示与角色用 `domain/diagram`（`DiagramConsistencyChecker.check` / `deriveRoles`），差异度用 `domain/granularity`（`computePropositionGranularity` / `computeRelationStructureGranularity`）。
- 不实现权限/审计/幂等/快照/事务/响应信封等公共能力本体，只按接口调用；`kernel/files`、`kernel/notify` 本期不实现（默认口径，文档解析沿用现有 `unpdf/mammoth/multer`）。

## 2. 现状接口与目标模块映射（已裁决，2026-12-28）

现状：`server/app.js` 挂载 10 个路由（auth/users/labels/tasks/annotations/adjudications/documents/exports/teaching/admin），路由内直连 `pool`、直接 `UPDATE tasks`（`tasks.js:546/633/743/836`、`annotations.js:250`、`adjudications.js:125`、`documents.js:64`）。

| 旧文件（现状端点） | 目标模块 | 冻结过渡/新增端点与口径（已裁决 2026-12-28） |
| --- | --- | --- |
| `auth.js`：POST /auth/login、/auth/logout、GET /auth/me、POST /auth/register | kernel+auth（保留） | 不迁入六模块。`/auth/me` 增 `canExport`（= `can_export===1 \|\| roles` 含 `'creator'`，与 kernel `assertCanExport` 一致）；`POST /auth/login` 的 `data.user`、`PUT /users/me` 的 `data` 同形；`POST /auth/register` 的 `data` 为 `{id, username, displayName, roles:[], teachingRole, canExport:false}`；`canExport` P1/P2 随旧响应追加，P3 随 auth/users/admin 切统一信封；401 由 `authRequired` 统一（P3 起 `AUTH_REQUIRED`/`AUTH_EXPIRED`/`ACCOUNT_DISABLED`） |
| `users.js`：GET /users、PUT /users/me、PUT /users/me/password、POST /users/me/deactivate | kernel+users（保留） | **已裁决（B5/G-07）**：`POST /users/me/deactivate` 仅 `UPDATE users SET status=0 WHERE id=?`，不物理删任何任务/标注/裁定/导出数据、不改 username；审计 `MEMBER_PERMISSION` / `user.deactivate.self`；管理端 `POST /admin/users/:id/deactivate` 同语义（`user.deactivate`）；管理员不可被注销（422 `VALIDATION_ACTION_NOT_ALLOWED`）；与旧 audit 改造/db 切表同批（v2 无旧表名） |
| `labels.js`：GET /labels；POST /labels、DELETE /labels/:code | guide | **已裁决（B1）**：`GET /labels` 保留只读、**不 410**，旧四数组形态，数据源改为最新 PUBLISHED v1.2 版本 `annotation_enabled=1` 行（P2 起经 `GuideQueryPort` 读取，不读 `labels` 表）；`POST /labels`、`DELETE /labels/:code` → 410 `GONE_LABELS_MANAGED_BY_GUIDE`（P2 写批，T8 清零后；若 T8 未移除标注页内嵌写按钮则顺延 T19/P4）；新增 `GET /guides`、`GET /guides/:versionId` 与指南 4 写端点（§2.2(c)） |
| `tasks.js`：GET /tasks、GET /tasks/:id/labels、GET /tasks/my（app.js 另有 `/my-tasks` 别名）、POST /tasks、PUT /tasks/:id、POST /tasks/:id/reset、PUT /tasks/:id/assignees、PUT /tasks/:id/adjudicators、POST /tasks/bulk-assign、POST /tasks/bulk-adjudicators | task | **已裁决（B1/B5）**：任务仅容器；`GET /tasks`、`GET /tasks/:taskId`、`GET /tasks/:taskId/documents/:documentId`、`POST /tasks`（不收 `sourceText`、废止 `{tasks:[...]}` 批量）、`PUT /tasks/:taskId`、`POST /tasks/:taskId/submit`（E01）、`POST /tasks/:taskId/terminate`（E14）、`POST /tasks/:taskId/reset`（收紧语义）、`GET /tasks/my`（含 `/my-tasks` 别名）、`PUT /tasks/:taskId/documents/:documentId/members`（替换式、硬删除 + 清理 DRAFT 个人版本 + 审计）、`GET /tasks/:taskId/labels`（只读保留、不 410、不删）；4 个任务级分配接口 P2 起 410 `GONE_TASK_LEVEL_ASSIGNMENT`；**不新增 `DELETE /tasks/:taskId`**；`reset` 仅 `DRAFT`/`PENDING_ANNOTATION` 且无 FROZEN/SUBMITTED/裁定/导出快照数据，只删配置行，状态回 `DRAFT` 经 `WorkflowPort.resetToDraft`（§2.2(a)/(b)） |
| `annotations.js`：GET/PUT /tasks/:id/annotations、POST /tasks/:id/annotations/submit、GET /tasks/:id/final、GET /tasks/:id/review | annotation | 新端点：`GET/PUT /tasks/:taskId/documents/:documentId/proposition-versions/current`、`POST …/proposition-versions/finalize`、`GET/PUT …/relation-versions/current`、`POST …/relation-versions/submit`、`PUT …/annotation-diagram`、`GET …/review`（只读保留，§2.2(e)/(f)）；旧写路径 `PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit` → 410 `GONE_USE_VERSIONED_ANNOTATION_API`（**P2 写批**，T8+T10 清零后）；旧读路径 `GET /tasks/:id/annotations`、`GET /tasks/:id/final`、`GET /tasks/:id/review` → 同码 410（**P3 读路径批**：分别 T8+T16、T16、T8+T9 清零后，不早于 P3；P1–P2 保留旧实现旧 DTO） |
| `adjudications.js`：POST /tasks/:id/adjudicate | adjudication | 无适配器；P2 起 410 `GONE_USE_PHASED_ADJUDICATION` + `data.replacementEndpoints` 10 条（T9/T14 清零后；关系裁定视图 T11 在 P3 接入，旧接口无等价物）；P3 删除路由与 `utils/finalVersion.js`；新端点：`/tasks/:taskId/documents/:documentId/relation-adjudication/{workspace\|draft\|submit\|proposition-revisions\|diagram\|expert-referrals}`、`…/proposition-adjudication/{workspace\|draft\|submit\|reopen-personal-finalization}`（方法见设计 §6.2 表 6-1） |
| `documents.js`：POST /documents/parse、POST /documents/extract-reason | task | **已裁决（B1）**：`POST /documents/parse` 保留改造（增 `textLengthUtf16`）；新增 `POST /documents`、`GET /documents`、`GET /documents/:documentId`、`PUT /tasks/:taskId/documents/:documentId/reason`（correctReason 最终路径）；`POST /documents/extract-reason` 保留改造（传 `taskId+documentId` 时以库内 `source_text` 为准，经 `DocumentService.correctReason` 写 `documents.reason_start/end`，不再 `UPDATE tasks`）；详见 §2.2(d) |
| `exports.js`：POST /exports；`app.js:32` 静态 `/exports` | export | `POST /exports` → 410 `GONE_USE_TASK_EXPORT_API`，handler 先就绪，**P3 与 T11 新导出端点同批启用**；同批移除静态 `/exports` 目录（`GET /exports/*` 走 kernel 404 处理器）；新增 `POST/GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`（受控下载，审计 `RESULT_VIEW`）、`GET /tasks/:taskId/documents/:documentId/result`；下载仅账号级导出资格（§2.2/§3.4） |
| `teaching.js`：GET /teaching/practice、POST /teaching/practice | teaching | **P4 已完成（T13）**：旧路由 `server/routes/teaching.js` **已删除**，`GET/POST /teaching/practice` 走 kernel 404 `NOT_FOUND_TASK`（lead P4 裁决：404，不套用 `GONE_*` 既有码与第 60 码）；教学端点全部由 teaching 模块 router 承接（§2.2(g) 冻结）；只写 `teaching_*`（db `teaching_schema.sql` 15 表），teacher/student 角色 + `class_id` 校验；旧 `teaching_practices` 归档 `teaching_practices_legacy` 不读不写 |
| `admin.js`：GET /admin/users、PUT /admin/users/:id/creator、GET /admin/audit-logs、POST /admin/users/:id/deactivate | kernel+admin（保留） | 新增 `PUT /admin/users/:id/can-export`（body `{grant:boolean}`，响应 `{ok,userId,canExport}`，写 `users.can_export` 并审计 `MEMBER_PERMISSION` / `user.can-export.grant\|revoke`）；`PUT /admin/users/:id/creator` 审计 `user.creator.grant\|revoke`；`POST /admin/users/:id/deactivate` 审计 `user.deactivate`；`GET /admin/audit-logs` 改查新列（§2.5）；P3 统一切统一信封，非管理员与指南写统一 403 `FORBIDDEN_NOT_GUIDE_ADMIN`（表 6-8 唯一 admin 拒绝码，语义扩为"非系统管理员"）；旧 `audit_logs` 读写改造与 db 切表同批 |
| `server/app.js`（装配） | backend-modules | `createApp(deps?)` 工厂，`module.exports = app; module.exports.createApp = createApp;`，仅 `require.main === module` 时 `app.listen`（import 不 listen；`npm start` 仍 `node app.js`）；`trust proxy`、`cors`、`express.json/urlencoded`；kernel `traceMiddleware`（路由前，写 `req.traceId` 并回 `X-Trace-Id`，对旧路由也生效）；`/health`；`express.static(frontend)`；`/exports` 静态目录 P1 暂留、P3 移除；按批次挂载 10 个旧路由 + 6 个模块 router；`/my-tasks` 兼容重写；末尾 kernel `notFoundHandler` + `errorHandler`（P2 起未知路由 404/500 走 kernel/http；旧保留路由 P3 前仍旧信封） |

### 2.1 已冻结公共约定（已裁决，2026-12-28）

- 路径无 `/api/v1`；新端点成功一律 HTTP 200 + `{code:0, bizCode:'OK', message, data, traceId}`；失败 `code` = HTTP 状态码、`bizCode` 取表 6-8 冻结码（仅新增已裁决的 `GONE_USE_VERSIONED_ANNOTATION_API`，第 60 码）；`data` 为 `null` 或各条所述对象。
- 字段 camelCase；用户 ID 一律数值型 `userId`（新端点不再用旧 `"u<数字>"` 字符串）；时间 ISO 8601 字符串；列表统一 `data:{items:[...]}`。
- **权限口径（kernel KD-Q1 冻结，直接采用）**：`assertCanCreateTask`/`assertCanManageTask` 为账号级（`users.roles` 含 `'creator'` 或 `'admin'`；否则 403 `FORBIDDEN_NOT_CREATOR`；`taskId` 仅透传/回显，**不按 `tasks.created_by` 逐任务校验归属**）；本文各处"任务创建者或 admin / 创建者或 admin / 非创建者"即此账号级口径。`assertCanExport` 为账号级：`users.can_export===1` 或 `users.roles` 含 `'creator'`（否则 403 `FORBIDDEN_CANNOT_EXPORT`；"任务创建者"按角色 `creator` 解释；admin 不额外豁免，admin 无 `creator` 且 `can_export=0` 时导出/下载被拒；`assertCanManageTask` 仍因 `roles` 含 `'admin'` 通过；旧 admin 种子含 `['admin','creator']` 故默认可用）；与 `/auth/me.canExport` 同口径。文书级成员/角色/独立性经 `resolveTaskDocumentId + TaskAccessPort.check`。
- 新模块端点处理顺序：鉴权 401 → 权限预检 403 → 幂等键格式 422（仅提交类）→ 事务/锁 `task_documents` FOR UPDATE → 权限复检 403 → 幂等查找 → 状态/版本 409 → 阻断 409 → 条目/结构 422 → 图示 422 → 落库/快照/状态/审计 → 提交（D:405）。
- 路径参数 `:taskId`、`:documentId` 为业务 ID；内部一律先经 `TaskAccessPort.resolveTaskDocumentId(taskId, documentId)` 解析为 `taskDocumentId`（不存在 → 404 `NOT_FOUND_TASK_DOCUMENT`）。
- **404/422 口径（kernel KD-Q1 冻结，59 码表不新增 404 码）**：写接口引用目标不存在（document/guideline/element type）统一 422 `VALIDATION_TARGET_UNKNOWN`（`data.issues` 指出字段与目标）；按 id 读取不存在的 guide/document 用 404 + `NOT_FOUND_TASK` 通用复用（`data:{resource:'GUIDELINE_VERSION' 或 'DOCUMENT', id}`），与 kernel `notFoundHandler` 同口径；后续若 lead/kernel 同意新增更语义化 404 码再替换。
- 审计 `action` 为小写点分串、≤64 字符（`audit_logs.action VARCHAR(64)`）；成功 `record(tx, event)` 同事务、失败/拒绝用独立连接、只读查阅用 `recordOutsideTx`；`traceId=req.traceId`、`ip=req.ip` 由 api 层传入 service；端点→审计事件映射见 §3.6。
- 统一信封切点：保留路由（`auth/users/admin`、`GET /labels`、`GET /tasks/:id/labels`、`/health`）在 **P3**（T12）切 `{code,bizCode,message,data,traceId}`；P1–P2 保持旧 `{code,message,data}`（成功 `code:0`；失败 `fail()` 默认 HTTP 200 + `code:1` 仍存在）；`/health` P1–P2 保持 `{code:0,message:'ok',data:{ts}}` HTTP 200，P3 切 `{code:0,bizCode:'OK',message:'ok',data:{ts},traceId}` HTTP 200；未知路由 404/500 自 P2 起走 kernel/http 处理器（`notFoundHandler` 复用 `NOT_FOUND_TASK`）；旧 `utils/response.js` 引用清零后删除。
- 410 统一响应：HTTP 410、`{code:410, bizCode:'GONE_*', message, data:{replacementEndpoints:[...]}, traceId}`；`replacementEndpoints` 为 `string[]`，元素格式 `"METHOD /path"`（模板保留 `:taskId`、`:documentId`）；不进入业务写逻辑、不写业务审计；handler 先就绪，按前端页面旧调用清零确认后分批启用（路由装配开关按批次切换）。

### 2.2 已冻结新端点契约（BE-Q1，已裁决）

#### (a) 任务 CRUD / 提交（E01）/ 终止（E14）/ reset

```text
TaskDTO = {
  id, taskCode, name, status,                // status ∈ 任务 9 态
  guidelineVersionId, guidelineVersionNo,
  expertReferralEnabled, expertBackfillDays,
  createdBy, createdAt, updatedAt, version,
  taskDocuments: [TaskDocumentItem]
}
TaskDocumentItem = {
  taskDocumentId, documentId, sequenceNo, docState, currentRound, docVersion,
  activeUniquePropSetId, activeUniqueRelSetId,
  docCode, title, docType, caseType, detail, textLengthUtf16, reasonStart, reasonEnd, reasonStatus,
  myRoles: ('ANNOTATOR'|'ADJUDICATOR')[],     // 当前用户在该文书的成员角色，非成员 []
  members: { annotators: [{userId, displayName}], adjudicator: {userId, displayName}|null }
}
```

| 端点 | 请求（body/query） | 响应 data | 权限与错误码 |
| --- | --- | --- | --- |
| `GET /tasks` | query: `status?`（9 态，逗号多值可选） | `{items: TaskDTO[]}`（`updated_at DESC`，含全部任务，与现状同范围） | 任意登录用户；401。兼容字段见 (i) |
| `GET /tasks/:taskId` | — | `TaskDTO` | 任意登录用户；404 `NOT_FOUND_TASK` |
| `GET /tasks/:taskId/documents/:documentId` | — | `TaskDocumentDetailDTO`：`{taskId, taskDocumentId, documentId, docState, docVersion, currentRound, guidelineVersionId, guidelineVersionNo, activeUniquePropSetId, activeUniqueRelSetId, myRoles[], document:{id, docCode, title, docType, caseType, detail, textLengthUtf16, reasonStart, reasonEnd, reasonStatus, sourceText, reasonText(由 source_text.slice(reason_start, reason_end) 派生，不落库)}, members:{annotators, adjudicator}}` | 本文书成员或账号级 `creator`/`admin`（`assertCanManageTask` 通过）；否则 403 `FORBIDDEN_NOT_MEMBER`；404 `NOT_FOUND_TASK_DOCUMENT` |
| `POST /tasks` | `{name: string(必填,≤255), guidelineVersionId?: number(默认当前 PUBLISHED，通常 #1 v1.2；显式给出须 PUBLISHED), expertReferralEnabled?: boolean(默认 false), expertBackfillDays?: number(默认 7), documentIds?: number[](按序写 task_documents，sequence_no 从 1 递增)}`；**旧批量 `{tasks:[...]}` 形态废止**，不收 `sourceText` | `TaskDTO`（`status:'DRAFT'`）；`INSERT tasks(status='DRAFT')` 是 WorkflowPort 唯一状态写入口的显式例外（仅 INSERT） | `assertCanCreateTask` → 403 `FORBIDDEN_NOT_CREATOR`；422 `VALIDATION_TARGET_UNKNOWN`（`guidelineVersionId` 或 `documentIds` 中某 id 不存在，`data.issues` 指明字段/目标）、`VALIDATION_REQUIRED_FIELD_MISSING`（缺/超长 name）、`VALIDATION_ACTION_NOT_ALLOWED`（documentIds 重复）；409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`（指南非 PUBLISHED） |
| `PUT /tasks/:taskId` | `{name?, guidelineVersionId?, expertReferralEnabled?, expertBackfillDays?, documentIds?}`；`documentIds` 给定时整体替换该任务配置行（删旧 `task_document_members`/`task_documents` 后重建，不删 `documents` 池数据）；`guidelineVersionId` 仅 DRAFT 可改且须 PUBLISHED；专家开关/期限变更写审计（`MEMBER_PERMISSION`，action `task.expert-switch.update`，before/after，D-13） | `TaskDTO` | 仅 `status='DRAFT'`；`assertCanManageTask` → 403 `FORBIDDEN_NOT_CREATOR`；非 DRAFT → 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；404 `NOT_FOUND_TASK`；其余同 POST。旧 `PUT /tasks/:id`"重命名未创建文书"语义废止 |
| `POST /tasks/:taskId/submit` | 无 body（`{}`） | `TaskDTO`（`status:'PENDING_ANNOTATION'`，全部 `docState:'PENDING_ANNOTATION'`） | `assertCanManageTask` → 403 `FORBIDDEN_NOT_CREATOR`；**E01 守卫**：DRAFT；≥1 份文书；每文书 ≥1 ANNOTATOR 且恰 1 ADJUDICATOR；无兼任；指南 PUBLISHED。任一不满足：409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`（非 DRAFT/无文书/指南未发布）；422 `VALIDATION_REQUIRED_FIELD_MISSING`（data `{issues:[{field:'taskDocuments'\|'annotatorIds'\|'adjudicatorId', detail}]}`）；脏数据兼任 403 `FORBIDDEN_INDEPENDENCE` `{userId, conflictRole:'ANNOTATOR'}`；404 `NOT_FOUND_TASK`。逐文书 `WorkflowPort.apply(tx, tdId, 'TASK_SUBMITTED', actor)`；**不带幂等键** |
| `POST /tasks/:taskId/terminate` | `{confirm: true}`（必须为 true，服务端二次确认表达；缺失/false → 422 `VALIDATION_REQUIRED_FIELD_MISSING` `{field:'confirm'}`） | `TaskDTO`（`status:'TERMINATED'`，各 `docState:'TERMINATED'`） | `assertCanManageTask` → 403 `FORBIDDEN_NOT_CREATOR`；**E14 守卫**：`status ∈ {DRAFT, PENDING_ANNOTATION}` 且无 FROZEN/SUBMITTED 版本、无裁定行、无导出/快照数据，否则 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；404 `NOT_FOUND_TASK`。逐文书 `WorkflowPort.apply(…,'TASK_TERMINATED',actor)`（DRAFT 无文书任务由 WorkflowPort 直接写 `tasks.status='TERMINATED'`）；审计 `TASK_TERMINATE` SUCCESS（action `task.terminate`，entityType `task`，entityId taskId，before/after status） |
| `POST /tasks/:taskId/reset` | `{}` | `{ok:true, id: taskId, status:'DRAFT'}`（或 `TaskDTO`） | `assertCanManageTask` → 403 `FORBIDDEN_NOT_CREATOR`；**收紧语义**：仅 `status ∈ {DRAFT, PENDING_ANNOTATION}` 且无 FROZEN/SUBMITTED 版本、无裁定、无导出/快照数据，否则 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；404 `NOT_FOUND_TASK`。仅删 `task_document_members`/`task_documents` 配置行，保留 pool 文书与一切结果表；状态回/保持 `DRAFT` 由 task 模块 `WorkflowPort.resetToDraft(tx, taskId, actor)` 写入（仍属唯一状态写入口，**不新增 DocEvent**）；审计 `MEMBER_PERMISSION` SUCCESS（action `task.reset`，before/after status 与删除计数） |

- 不新增 `DELETE /tasks/:taskId`：不可逆终止用 `terminate`（E14，保留行），草稿重配用 `reset`；旧 `/reset` 曾物理删 `exports/adjudications/annotation_versions` 的逻辑全部去除。
- 任务创建（DRAFT）、`PUT /tasks/:taskId`、`reset`、`terminate`、`submit` 均不写幂等表（幂等只作用于设计 D:608 列出的提交类接口）。
- 旧 `PUT /tasks/:id` 重命名未创建文书的语义废止：数据池文书标题在 `POST /documents` 定名；如 T13 确认需要改名再冻结 `PATCH /documents/:documentId`（本轮不新增）。

#### (b) 文书级成员 `…/members`

- 路径：**`PUT /tasks/:taskId/documents/:documentId/members`**（替换式；旧 4 个任务级分配接口 410，见 §2.3）。
- 权限：`assertCanManageTask`（账号级）：`roles` 含 `creator` 或 `admin`，入口与事务内各一次 → 403 `FORBIDDEN_NOT_CREATOR`。
- 请求：`{annotatorIds: number[], adjudicatorId: number}`（数值 userId）。同一 userId 不得同时为两角色；重复 id 去重。
- 校验与错误：
  - 缺 `annotatorIds`/`adjudicatorId` 或类型错 → 422 `VALIDATION_REQUIRED_FIELD_MISSING`；
  - `taskId+documentId` 解析不到 → 404 `NOT_FOUND_TASK_DOCUMENT`；
  - 目标用户 `status≠1` 或不具备对应账号角色（annotator / adjudicator）→ 422 `VALIDATION_ACTION_NOT_ALLOWED`（data `{userId, requiredRole}`）；目标用户不存在同码；
  - 兼任（同一 userId 同时出现在 annotatorIds 与 adjudicatorId，或脏数据已双角色）→ 403 `FORBIDDEN_INDEPENDENCE`（data `{userId, conflictRole:'ANNOTATOR'}`）；
  - 已提交任务（`task.status ≠ 'DRAFT'`）时 `annotatorIds` 为空 → 422 `VALIDATION_REQUIRED_FIELD_MISSING`；`adjudicatorId` 恒必填（每文书恰 1 名裁定人，U-R3-01 冻结）；
  - 允许状态：`doc_state ∈ {PENDING_ANNOTATION, PROPOSITION_ANNOTATING, PENDING_PROPOSITION_ADJUDICATION, PROP_ADJ_SUSPENDED}` 且 `task.status ≠ 'TERMINATED'`；进入 `PROPOSITION_ADJUDICATING / RELATION_ANNOTATING / PENDING_RELATION_ADJUDICATION / RELATION_ADJUDICATING` → 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；`ADJUDICATED / EXPORTED / TERMINATED` → 409 `CONFLICT_STATE_DOCUMENT_LOCKED`；
  - 被移除/替换成员在本文书拥有 FROZEN/SUBMITTED `annotation_versions`（任一 stage）→ 409 `CONFLICT_OWNER_LOCKED`（data `{userId, taskDocumentId, versionIds:[...]}`）；仅有 DRAFT 版本 → 硬删除成员行 + 级联删除其本文书 DRAFT 个人版本（含 propositions/relations/relation_endpoints/对应 diagram_layouts，B5/G-08 默认）；
  - 结构性兜底：`UNIQUE(task_document_id, user_id)`、`adjudicator_slot` 唯一键；并发冲突不返回 500（唯一键冲突回读后返回 409 `CONFLICT_VERSION_STALE` 或 `CONFLICT_OWNER_LOCKED`）。
- 事务与写：`withTransaction` → `SELECT … FOR UPDATE task_documents` → 删插 `task_document_members` → `task_documents.version+1`（成员变更计入并发版本）→ 审计 `MEMBER_PERMISSION` SUCCESS（action `member.update`，entityType `task_document`，entityId taskDocumentId，before/after 成员集与清理的草稿版本）。
- 响应 data：`{taskDocumentId, documentId, docState, docVersion, members:{annotators:[{userId, displayName}], adjudicator:{userId, displayName}|null}, removedUserIds:number[], cleanedDraftVersionIds:number[]}`。
- 错误汇总：401；403 `FORBIDDEN_NOT_CREATOR` / `FORBIDDEN_INDEPENDENCE`；404 `NOT_FOUND_TASK_DOCUMENT`；409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED` / `CONFLICT_STATE_DOCUMENT_LOCKED` / `CONFLICT_OWNER_LOCKED` / `CONFLICT_VERSION_STALE`；422 `VALIDATION_REQUIRED_FIELD_MISSING` / `VALIDATION_ACTION_NOT_ALLOWED`。

#### (c) guide 只读 GET、指南写端点与旧 `GET /tasks/:taskId/labels`

| 端点 | 请求 | 响应 data | 权限/错误码 |
| --- | --- | --- | --- |
| `GET /guides` | query `status?`（`PARSING\|PENDING_CONFIRM\|PUBLISHED\|DISABLED`） | `{items:[{id, versionNo, status, sourceFileName, notes, importedBy, importedAt, publishedBy, publishedAt}]}`；非 admin 仅返回 `PUBLISHED` 条目（其它状态过滤掉，不报 403） | 401；登录即可读 |
| `GET /guides/:versionId` | — | `GuidelineVersionDTO`：`{id, versionNo, status, sourceFileName, notes, importedBy, importedAt, publishedBy, publishedAt, elementTypes:[ElementTypeDTO], relationTypes:[RelationTypeDTO]}`；`ElementTypeDTO={id, code, name, parentCode, level:'primary'\|'secondary'\|'non_proposition', annotationEnabled:boolean, definition, markerExpression, sortOrder}`；`RelationTypeDTO={id, code:'S'\|'A'\|'M'\|'J'\|'I', name, minArity, maxArity, ordered}` | 401；非 admin 读非 PUBLISHED 版本 → 403 `FORBIDDEN_NOT_GUIDE_ADMIN`；404 `NOT_FOUND_TASK` 通用复用（`data:{resource:'GUIDELINE_VERSION', id:versionId}`） |
| `GET /labels`（保留只读过渡，**不 410**） | — | 旧形态原样：`{primary:[{code,name,parentCode}], secondary:[{code,name,parentCode}], primaryCatalog:[...], secondaryCatalog:[...]}`；数据源为最新 PUBLISHED 版本（v1.2 #1）`guideline_element_types` 中 `annotation_enabled=1` 行（primary=level `primary`，secondary=level `secondary`；不含 IS/Non）；P2 起经 `GuideQueryPort` 读取，不再读 `labels` 表 | 401 |
| `GET /tasks/:taskId/labels`（保留只读兼容，**不 410、不删**） | — | 按 `tasks.guideline_version_id` 读该版本已发布类型（`annotation_enabled=1`），返回 `{primary:[{code,name,parentCode}], secondary:[{code,name,parentCode}], locked:true, guidelineVersionId, versionNo}`（保留旧 3 字段并追加 2 字段） | 404 `NOT_FOUND_TASK`；401 |

指南写接口（设计表 6-1/6-3 已注册，P2 落地，`assertGuideAdmin` → 403 `FORBIDDEN_NOT_GUIDE_ADMIN`）：

- `POST /guides`：body `{fileName, sourceHash, parsed:{versionNo, elementTypes?, relationTypes?, notes?}}`（**`fileName`、`sourceHash`、`parsed.versionNo` 必填**，`parsed` 至少含 `versionNo`；GAP-020 已冻结）→ `GuidelineVersionDTO`（初始 `PENDING_CONFIRM`）；409 `CONFLICT_GUIDELINE_VERSION_EXISTS`（同 versionNo）；422 `VALIDATION_REQUIRED_FIELD_MISSING`（`data.issues[]`：缺 `fileName` / `sourceHash` / `parsed.versionNo`，后者 `field='parsed.versionNo'`）；审计 `GUIDELINE` / `guideline.import`。
- `POST /guides/:versionId/publish`：body `{versionNo?, confirmConflicts?:{chosenVersion}}`；`Idempotency-Key` 可选（提供则按 scope `GUIDE_PUBLISH`、scopeKey `String(versionId)` 校验/重放；未提供正常执行）→ `GuidelineVersionDTO`（`PUBLISHED`，回填 `published_by/published_at`）；409 `CONFLICT_GUIDELINE_VERSION_EXISTS`（versionNo 冲突）/`CONFLICT_STATE_TRANSITION_NOT_ALLOWED`（非 PENDING_CONFIRM）；审计 `GUIDELINE` / `guideline.publish`。
- `PATCH /guides/:versionId/element-types/:typeId`：body `{code?, name?, parentCode?, level?, annotationEnabled?, definition?, markerExpression?, sortOrder?}`；`:typeId` 为现有要素类型 id，传 `0` 表示新增（返回新 id）；仅非 PUBLISHED 版本可改（BR-02）→ 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；`:versionId` 或非 0 `:typeId` 不存在 → 422 `VALIDATION_TARGET_UNKNOWN`；→ `ElementTypeDTO`；422 `VALIDATION_REQUIRED_FIELD_MISSING`；审计 `GUIDELINE` / `guideline.element-type.update`。
- `POST /guides/:versionId/disable`：body `{}`；仅 `PUBLISHED→DISABLED`（否则 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`）；仅影响新任务选用，已绑定任务不受影响 → `GuidelineVersionDTO`；审计 `GUIDELINE` / `guideline.disable`。

#### (d) documents：数据池与 correctReason 路径

| 端点 | 请求 | 响应 data | 权限与错误码 |
| --- | --- | --- | --- |
| `POST /documents/parse`（保留改造） | multipart `file`（pdf/docx/txt，≤20MB） | `{text, filename, textLengthUtf16}`（`textLengthUtf16=text.length`；旧 `text/filename` 保留；文本清洗：CRLF→LF、≥3 连续空行压为 2、首尾 trim，与旧一致） | 仅登录（不写库）；422 `VALIDATION_UNSUPPORTED_FORMAT`（不支持扩展名/旧 .doc/空文本）、`VALIDATION_REQUIRED_FIELD_MISSING`（无文件） |
| `POST /documents`（importDocument 新入口） | `{fileName: string(必填), contentBase64?: string, text?: string, caseType?: 'ordinary'\|'guiding'\|'reference'(默认 ordinary), title?: string(默认 fileName 去扩展名), docType?: string(默认 'TXT')}`；`contentBase64`/`text` 二选一（都有以 contentBase64 解析结果为准，都无 → 422 `VALIDATION_REQUIRED_FIELD_MISSING`） | `DocumentDTO`：`{id, docCode, title, docType, caseType, detail, sourceHash, textLengthUtf16, reasonStart, reasonEnd, reasonStatus, uploadedBy, createdAt}`；写 `documents`：`doc_code` 自动唯一生成、`source_text`、`text_length_utf16=source_text.length`、`source_hash=sha256(source_text)`（utf8 hex）、`reason_start/end=NULL`、`reason_status='AUTO'`、`uploaded_by=operatorId`、`version=1`；文件解析沿用现有 `unpdf/mammoth`（.doc 不支持） | `assertCanCreateTask` → 403 `FORBIDDEN_NOT_CREATOR`；409 `CONFLICT_DOCUMENT_HASH_EXISTS`（data `{existingDocumentId}`，不新建行）；422 `VALIDATION_UNSUPPORTED_FORMAT` / `VALIDATION_REQUIRED_FIELD_MISSING` |
| `GET /documents`（数据池列表） | query `caseType?`, `q?`（标题模糊） | `{items: DocumentDTO[]}`（`created_at DESC`；不含 source_text 全文，含 `title/docCode/caseType/docType/detail/textLengthUtf16/reasonStart/reasonEnd/reasonStatus/uploadedBy/createdAt`） | `assertCanCreateTask` → 403 `FORBIDDEN_NOT_CREATOR` |
| `GET /documents/:documentId` | — | `DocumentDTO` + `sourceText`、`reasonText`（JS slice 派生） | `assertCanCreateTask` → 403 `FORBIDDEN_NOT_CREATOR`；404 `NOT_FOUND_TASK` 通用复用（`data:{resource:'DOCUMENT', id:documentId}`） |
| `PUT /tasks/:taskId/documents/:documentId/reason`（correctReason 最终路径，设计签名带 taskId） | `{reasonStart: number, reasonEnd: number, expectedVersion?: number}` | `DocumentDTO` | `assertCanManageTask` → 403 `FORBIDDEN_NOT_CREATOR`；404 `NOT_FOUND_TASK`/`NOT_FOUND_TASK_DOCUMENT`；范围校验 `0 ≤ reasonStart < reasonEnd ≤ text_length_utf16` 且 `source_text.slice(reasonStart,reasonEnd)` 去空白非空，不满足 422 `VALIDATION_OUT_OF_RANGE`；缺字段/类型错 422 `VALIDATION_REQUIRED_FIELD_MISSING`；`expectedVersion` 与 `documents.version` 不符 409 `CONFLICT_VERSION_STALE` `{expected,current,field:'version'}`；**仅 `doc_state='PENDING_ANNOTATION'` 且 `task.status ∈ {DRAFT,PENDING_ANNOTATION}` 可改**，否则 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`（ADJUDICATED/EXPORTED/TERMINATED → `CONFLICT_STATE_DOCUMENT_LOCKED`）。写 `reason_start/reason_end`、`reason_status='MANUAL'`、`documents.version+1`（不改 `task_documents.version`） |
| `POST /documents/extract-reason`（保留改造，不再直接 `UPDATE tasks`） | `{text?: string, strategy?, caseType?, taskId?: number, documentId?: number}` | 旧形 `{start, end, text, method}`（`start/end` 为基于 `source_text` 的 UTF-16 码元闭开区间；`text=source.slice(start,end).trim()`；未命中 `{start:0,end:0,text:'',method:'未匹配'}`） | 未传 `taskId/documentId`：仅登录、纯计算不写库；传 `taskId+documentId`：权限/状态同 reason 接口（403 `FORBIDDEN_NOT_CREATOR`、404 `NOT_FOUND_TASK_DOCUMENT`、409 状态同），**以库内 `documents.source_text` 为准（忽略请求 `text`）**，命中（`start<end`）经 `DocumentService.correctReason` 写 `reason_start/reason_end`、`reason_status='AUTO'`；未命中不写库 |

- 数据池文书可被多个任务引用（`task_documents` 唯一键为 `(task_id, document_id)`）；`reason_text` 不落库，一律由 `source_text.slice(reason_start, reason_end)` 派生。

#### (e) 标注布局保存 `saveAnnotationDiagram`

- 路径：**`PUT /tasks/:taskId/documents/:documentId/annotation-diagram`**（采用 frontend B1 建议并冻结）。
- 权限：本文书 ANNOTATOR 成员（`check(...'ANNOTATE')`），入口与事务内各一次 → 403 `FORBIDDEN_NOT_MEMBER` / `FORBIDDEN_NOT_ANNOTATOR`。
- 请求：`{layoutJson:{nodes:[{key,x,y}], edges:[{from,to,type}], canvasW?, canvasH?, zoom?}, layoutVersion?: number}`；`layoutJson` 必填。
- 阶段与 owner：按 `task_documents.doc_state` 判定当前编辑阶段：`PROPOSITION_ANNOTATING` → 当前用户本轮 PROPOSITION 草稿版本；`RELATION_ANNOTATING` → 当前用户本轮 RELATION 草稿版本；写 `diagram_layouts(owner_type='ANNOTATION_VERSION', owner_id=annotationVersionId)`；当前用户该阶段草稿版本不存在 → 409 `CONFLICT_DRAFT_NOT_FOUND`（先保存对应草稿）；`PENDING_ANNOTATION` → `CONFLICT_DRAFT_NOT_FOUND`；`PENDING_*`/`*_ADJUDICATING`/`ADJUDICATED`/`EXPORTED`/`TERMINATED` → 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`（已裁定/已导出/已终止用 `CONFLICT_STATE_DOCUMENT_LOCKED`）。
- 乐观锁：`layoutVersion` 首次不传或传 0（写 `layout_version=1`）；后续须等于当前 `layout_version`，失配 409 `CONFLICT_VERSION_STALE` `{expected,current,field:'layoutVersion'}`；成功 `layout_version+1`。
- 校验：`layoutJson` 缺失/非对象 → 422 `VALIDATION_REQUIRED_FIELD_MISSING`；`nodes/edges` 非数组或节点缺 `key` → 422 `VALIDATION_UNSUPPORTED_FORMAT`。F3 不因图元数/孤立/角色失败拒存（仅提示；可将 `DiagramConsistencyChecker.check(stage:'F3')` 结果写 `rendered_json`，不阻断）。
- 响应 `AnnotationDiagramVO{layoutJson, layoutVersion, diagramHash?, savedAt}`；不写幂等表；不写审计（仅 401/403 记 `ACCESS_DENIED`）。
- 错误汇总：401；403 `FORBIDDEN_NOT_MEMBER`/`FORBIDDEN_NOT_ANNOTATOR`；404 `NOT_FOUND_TASK_DOCUMENT`；409 `CONFLICT_DRAFT_NOT_FOUND`/`CONFLICT_STATE_TRANSITION_NOT_ALLOWED`/`CONFLICT_STATE_DOCUMENT_LOCKED`/`CONFLICT_VERSION_STALE`；422 `VALIDATION_REQUIRED_FIELD_MISSING`/`VALIDATION_UNSUPPORTED_FORMAT`。

#### (f) 并排评审 `GET …/review`

- **按设计 6.9 保留新路径**：`GET /tasks/:taskId/documents/:documentId/review`（只读；旧 `GET /tasks/:id/review` 归 P3 读路径批 410 `GONE_USE_VERSIONED_ANNOTATION_API`）；前端 FE-Q1 明确"并排数据统一用 workspace columns、不调用单独 `/review`"，本接口仍按设计 D:210/D:634 提供只读复用，不阻塞前端（前端可不用）。
- 定位：canonical 并排数据是 `…/proposition-adjudication/workspace.columns` 与 `…/relation-adjudication/workspace.columns`；`/review` 供只读场景（含非裁定人成员）复用同一 columns 结构，不返回旧 `cutComparison/diffRatio/threshold` 结构（10% 差异度只由 workspace 的 `granularityHint` 提供）。
- 权限：本文书任一角色成员（`assertTaskMember`）或账号级 `creator`/`admin` → 否则 403 `FORBIDDEN_NOT_MEMBER`；404 `NOT_FOUND_TASK_DOCUMENT`。
- 阶段判定：`doc_state ∈ {PENDING_PROPOSITION_ADJUDICATION, PROPOSITION_ADJUDICATING, PROP_ADJ_SUSPENDED}` → `stage:'PROPOSITION'`，返回本轮全部 FROZEN 个人命题版本列；`doc_state ∈ {RELATION_ANNOTATING, PENDING_RELATION_ADJUDICATION, RELATION_ADJUDICATING, ADJUDICATED, EXPORTED}` → `stage:'RELATION'`，返回本轮全部 SUBMITTED 个人关系版本列；`PENDING_ANNOTATION/PROPOSITION_ANNOTATING` → `stage:'PROPOSITION'`, `columns:[]`。
- 响应 data：`{taskId, taskDocumentId, documentId, stage:'PROPOSITION'|'RELATION', docState, docVersion, currentRound, guidelineVersionId, guidelineVersionNo, singleVersionFlag:boolean, columns:[...与对应 workspace columns 同构...]}`。
- 只读：不改状态、不写审计、无幂等键。

#### (g) P4 教学端点最小集（**已冻结，T13 交付**）

- 结论：**已冻结**（不再"P4 细化"）。路径均以 `/teaching` 为前缀（根路径，无 `/api/v1`），全部 `authRequired`；
  旧 `GET/POST /teaching/practice` 单数路径**已下线为 404**（旧路由文件删除）。实现落 `server/modules/teaching/**`
  （api 薄控制器 → service → repo），只读写 `teaching_*`（db `database/teaching_schema.sql` 15 表），
  与生产结果表（tasks/task_documents/annotation_*/unique_*/exports/audit_logs）**零交叉写**；
  唯一非 `teaching_*` 读取是 `users.teaching_role`（角色校验，只读）与经端口只读指南/已形成唯一集（去标注人标识）。
- 端点（14 个，冻结）：
  | # | method + path | 角色 | 说明/成功 DTO |
  | --- | --- | --- | --- |
  | 1 | `GET /teaching/classes` | 教师/学生 | 只读班级镜像（外部班级数据只读引用，不建班/加人/分组）：`{items:[{classId, externalClassId, className, term, memberRole}], total}` |
  | 2 | `GET /teaching/practices?classId=&status=` | 教师/学生 | 教师=所授班级全部练习；学生=本班 `PUBLISHED` + 本人已作答历史（下架后 `entryEnabled:false` 只读可见）；`{items: TeachingPracticeDTO[], total}` |
  | 3 | `POST /teaching/practices` | 教师 | 建练习草稿（`DRAFT`）：`TeachingPracticeDetailDTO`（见下） |
  | 4 | `GET /teaching/practices/:practiceId` | 教师/学生 | 详情 + 题目（临时副本原文）+ 标准答案版本 + （学生）本人作答；学生标准答案按 `answerPolicy` 可见性下发 |
  | 5 | `POST /teaching/practices/:practiceId/answer-versions` | 教师 | 确认标准答案版本（`TEACHER_NEW` / `REUSED_RESULT`），每题生成 `status='LOCKED'` 的 `STANDARD_ANSWER` 版本；`TeachingAnswerVersionDTO` |
  | 6 | `POST /teaching/practices/:practiceId/publish` | 教师 | 发布（`Idempotency-Key` **必填**，scope `PRACTICE_PUBLISH`/scopeKey `String(practiceId)`）；写 `teaching_publications` 快照；DTO + `replayed` |
  | 7 | `POST /teaching/practices/:practiceId/unpublish` | 教师 | 下架（`PUBLISHED → UNPUBLISHED`），学生端入口置灰、历史作答只读保留 |
  | 8 | `POST /teaching/practices/:practiceId/archive` | 教师 | 归档（`DRAFT/UNPUBLISHED → ARCHIVED`），归档后全部写操作阻断 |
  | 9 | `POST /teaching/practices/:practiceId/submissions` | 学生 | 作答提交（**一次一道题**：`itemId` 必填，单题练习可缺省）；返回 `TeachingSubmissionDTO`（含 `machineDiff`/`granularity`，`replayed`） |
  | 10 | `GET /teaching/practices/:practiceId/submissions` | 教师/学生 | 教师=全部；学生=仅本人；`{items: TeachingSubmissionDTO[], total}` |
  | 11 | `POST /teaching/submissions/:submissionId/reviews` | 教师 | 复评（`submissionId` = `teaching_comparisons.id`）；机器结论与人工结论双轨留存；`TeachingReviewDTO` |
  | 12 | `GET /teaching/practices/:practiceId/stats` | 教师 | 四维统计 + 典型错误 + 10% 差异度提示（`blocking:false`）+ 口径回显 |
  | 13 | `GET /teaching/practices/:practiceId/stats/export?format=CSV\|PDF` | 教师 | 教学导出（**不进生产导出入口**、不写 `server/exports`）；`CSV` → `text/csv; charset=utf-8`（UTF-8 BOM）；`PDF` → `application/pdf`（单页 base14，英文标签 + 数值） |
  | 14 | `POST /teaching/practices/:practiceId/targeted-practices` | 教师 | 针对性练习（薄弱知识点 → 新练习草稿）：同班级/同指南/同口径，返回草稿 DTO + `sourcePracticeId` + `targetedKnowledgePointIds` |

- DTO（冻结字段）：
  - `TeachingPracticeDTO`（列表项，`teaching_exercises` 行）：`{id, classId, title, description, guidelineVersionId, standardSource:'TEACHER_NEW'|'REUSED_RESULT', status:'DRAFT'|'PUBLISHED'|'UNPUBLISHED'|'EXPIRED'|'ARCHIVED', answerPolicy:'NEVER'|'AFTER_SUBMIT'|'AFTER_DEADLINE', deadlineAt, attemptLimit, allowLateSubmit, passScore, statsConfig:{bestAttemptOnly,weakThresholdPercent}, createdBy, publishedBy, publishedAt, createdAt, updatedAt, version, entryEnabled}`。
  - `TeachingPracticeDetailDTO` = 上面 + `items:[{id, exerciseId, seqNo, itemType:'FULL'|'PROPOSITION_ONLY', sourceDocumentId, copyText, textLengthUtf16, rangeStart, rangeEnd, difficulty, score, suggestedSeconds, version}]` + `standardAnswers:[{id, itemId, versionNo, source, status, reusedFromTaskDocumentId, confirmedBy, confirmedAt, propositions:[{propCode,start,end,text,primaryTypeId,secondaryTypeId}], relations:[{relCode,typeCode,endpoints:[{kind:'PROPOSITION'|'RELATION',ref}]}]}]` + `viewerRole` +（学生）`mySubmissions[]`（= `TeachingSubmissionDTO[]`，含 `latestReview`，学生视图按 `toStudentReviewView` 去 `reviewerId`，与 `GET …/submissions` 侧回显一致）。
  - `POST /teaching/practices` 入参：`{classId|externalClassId（二选一必填；两者均缺/空串/null → 422 VALIDATION_REQUIRED_FIELD_MISSING，field:'classId'；给出值但班级不存在 → 404 NOT_FOUND_TASK）, title(必填,≤128), description?, guidelineVersionId?(缺省取最新 PUBLISHED), items:[{sourceText(必填,临时副本原文), itemType?, rangeStart?, rangeEnd?, difficulty?, score?, suggestedSeconds?, sourceDocumentId?, knowledgePointIds?, knowledgePointCodes?}] | sourceText(单题简写), deadlineAt?(须晚于当前), maxAttempts(1–9), allowLateSubmit?, passScore?(0–100), answerPolicy?, statsConfig?}`。
  - `POST …/answer-versions` 入参：`{source:'TEACHER_NEW'|'REUSED_RESULT', items:[{itemId, propositions, relations?, declareNoRelation?, noRelationReason?}] | 单题简写, uniqueRelationSetId?(REUSED_RESULT 必填，取定版结果 DTO 的 `uniqueRelationSet.id`)}`；成功 `{practiceId, versionNo, source, sourceRef:{uniqueRelationSetId, uniquePropositionSetId, taskDocumentId}, items:[{itemId, resultSetId, versionNo, propositionCount, relationCount}]}`（`sourceRef` 不含任何标注人字段）。
  - `POST …/submissions` 入参：`{itemId?, propositions:[{propCode?, start, end, text?, primaryTypeId?, secondaryTypeId?}], relations?:[{relCode?, typeCode, endpoints:[{kind:'PROPOSITION'|'RELATION', ref}]}], declareNoRelation?, noRelationReason?, timeSpentSeconds?}`。
  - `TeachingSubmissionDTO`：`{id(=comparisonId), comparisonId, resultSetId, practiceId, classId, itemId, studentId, attemptNo, status:'SUBMITTED', resultKind:'STUDENT_ANSWER', propositions, relations, machineDiff:{blocking:false, judged:false, summary:{proposition:{standard,student,matched,missing,extra}, relation:{...}}, items:[{id, comparisonId, diffType, objectKind:'PROPOSITION'|'RELATION', standardObjectId, studentObjectId, knowledgePointId, suggestion, knowledgePoint, pattern, detail, standardCode, studentCode}], knowledgePoints, alignment:{thetaMatch, matchedPropositions}}, granularity:{blocking:false, thresholdPercent:10, proposition:GranularityReport, relation:GranularityReport|null}, reviewStatus:'PENDING'|'REVIEWED', teacherScore, teacherGrade, teacherComment, reviewedAt, latestReview, submittedAt, replayed}`。
  - `POST …/reviews` 入参：`{verdict:'CORRECT'|'PARTIAL'|'INCORRECT'(必填), score?(0–100), comment?, itemVerdicts?:[{itemKey, verdict:'CORRECT'|'INCORRECT', knowledgePoint?}]}`；成功 `TeachingReviewDTO` = `{id, comparisonId, submissionId, practiceId, itemId, studentId, reviewerId, score, grade, comment, adjustments:{itemVerdicts, machineItemCount, machineItemKeys, granularity, blocking:false, judged:false}, machineConclusion:{blocking:false, judged:false, diffCount, summary, knowledgePoints, granularity}, reviewStatus:'REVIEWED', createdAt}`。
  - `GET …/stats` 响应：`{practiceId, classId, guidelineVersionId, declaredConfig:{bestAttemptOnly, weakThresholdPercent}, dimensions:{participation:{expectedStudentCount, denominatorSource:'CLASS_ROSTER', classStudentCount, submittedStudentCount, submittedAttemptCount, participationRate}, scoreDistribution:{reviewedCount, unreviewedCount, scoredCount, unscoredCount, scoreDerivedCount, averageScore, minScore, maxScore, buckets[5]{label,min,max,count}}, itemAccuracy:[{itemId, seqNo, itemType, attempts, effectiveAttempts, reviewedCount, correctCount, accuracy, averageScore}], knowledgePoints:[{knowledgePointId, knowledgePoint(kp_code), name, elementTypeCode, attempts, diffCount, inaccurateCount, accuracy, level:'WEAK'|'OK'}]}, typicalErrors:[{pattern, count, diffTypes, knowledgePoints, suggestions}], granularityHints:{blocking:false, thresholdPercent:10, submittedCount, exceededCount, averageDiffPercent, comparisons[]}, generatedAt}`。
- bizCode 映射（**不新增码**，全部取既有 60 码表；新增业务语义走 `data.reason`）：
  | 场景 | HTTP / bizCode | `data` |
  | --- | --- | --- |
  | 教师端点非教师角色 | 403 `FORBIDDEN_NOT_CREATOR` | `{reason:'NOT_TEACHER'}` |
  | 学生端点非学生角色 | 403 `FORBIDDEN_NOT_ANNOTATOR` | `{reason:'NOT_STUDENT'}` |
  | 非本班（教师/学生）跨班访问 | 403 `FORBIDDEN_NOT_MEMBER` | `{reason:'NOT_CLASS_TEACHER'\|'NOT_IN_CLASS', classId}` |
  | 练习/班级/题目不存在 | 404 `NOT_FOUND_TASK` | `{resource:'TEACHING_PRACTICE'\|'TEACHING_CLASS'\|'TEACHING_SUBMISSION', id}` |
  | 状态迁移非法（发布已发布/归档/下架、下架后提交、超时、超次数、答案冻结、指南停用等） | 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED` | `{reason:'ALREADY_PUBLISHED'\|'PRACTICE_ARCHIVED'\|'PRACTICE_PUBLISHED_FROZEN'\|'NOT_PUBLISHED'\|'MUST_UNPUBLISH_FIRST'\|'PRACTICE_NOT_PUBLISHED'\|'PAST_DEADLINE'\|'MAX_ATTEMPTS_REACHED'\|'GUIDELINE_VERSION_NOT_PUBLISHED'\|'GUIDELINE_VERSION_DISABLED'\|'DEADLINE_PASSED', ...}` |
  | 未确认标准答案/无题目/无发布快照 | 409 `CONFLICT_DRAFT_NOT_FOUND` | `{reason:'ANSWER_VERSION_NOT_CONFIRMED'\|'ITEMS_MISSING'\|'PUBLICATION_MISSING'}` |
  | 幂等键复用（同 key 异 hash） | 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED` | `null` |
  | 必填缺失（含发布缺 `deadlineAt`、空答案 `propositions`、多题缺 `itemId`、幂等键缺失） | 422 `VALIDATION_REQUIRED_FIELD_MISSING` / `VALIDATION_IDEMPOTENCY_KEY_REQUIRED` | `{issues:[{bizCode, field, detail}]}` |
  | 命题区间/原句/重叠/类型 | 422 `VALIDATION_OUT_OF_RANGE` / `VALIDATION_NOT_VERBATIM` / `VALIDATION_OVERLAP` / `VALIDATION_TYPE_MISSING` / `VALIDATION_ELEMENT_TYPE_NOT_ALLOWED` | `{issues:[...]}`（`bizCode` = `issues[0].bizCode`） |
  | 关系结构（类型/元数/嵌套/端点/判重） | 422 `VALIDATION_RELATION_TYPE_NOT_ALLOWED` / `VALIDATION_ARITY_INVALID` / `VALIDATION_NESTING_INCONSISTENT` / `VALIDATION_ENDPOINT_INVALID` / `VALIDATION_DUPLICATE_RELATION_KEY` | `{issues, warnings}` |
  | 空关系未声明 / 理由过短 | 422 `VALIDATION_EMPTY_RELATION_NOT_DECLARED` / `VALIDATION_REASON_TOO_SHORT` | `{issues:[{bizCode, field, minLength?, actualLength?}]}` |
  | 动作/枚举非法（状态过滤、题型、难度、答案策略、来源、复评结论、itemVerdicts） | 422 `VALIDATION_ACTION_NOT_ALLOWED` | `{issues:[{bizCode, field, detail, action?}]}` |
  | 引用目标不存在（指南版本/唯一关系集/知识点/题目） | 422 `VALIDATION_TARGET_UNKNOWN` | `{issues:[{bizCode, field, detail, reason?}]}` |
  | 导出格式非 CSV/PDF | 422 `VALIDATION_UNSUPPORTED_FORMAT` | `{issues:[{bizCode, field:'format', detail}]}` |
- 幂等：`POST …/publish` 必带 `Idempotency-Key`（同 key 同 hash → 200 `replayed:true`；异 hash → 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；失败回滚不写记录）；学生作答按「同题 + 同学生 + 规范化内容哈希」幂等（同内容重复提交 → 200 `replayed:true` 且不新增结果集）。
- 审计（复用既有 10 类事件，无 `TEACHING` 类）：写操作成功 `MEMBER_PERMISSION` + action
  `teaching.practice.create`、`teaching.answer-version.create`、`teaching.practice.publish`、
  `teaching.practice.unpublish`、`teaching.practice.archive`、`teaching.submission.submit`、
  `teaching.review.submit`、`teaching.targeted-practice.create`（`result:'SUCCESS'`，同事务）；
  统计导出成功 `RESULT_VIEW` / `teaching.stats.export`（`recordOutsideTx`）；
  401/403 → `ACCESS_DENIED` / `access.denied` / `DENIED`；其余 409 → 业务 action + `DENIED`、422 → `FAILED`（外置连接）。
  只读端点（`GET /teaching/classes|practices|…`）成功不写业务审计。
- 裁剪与口径（如实记录，T13）：
  - 一次学生提交 = **一道题**（`teaching_result_sets` 按 `item_id` 维度建模）；多题练习按题逐次提交；
  - `REUSED_RESULT`（复用已裁定/已导出结果）**仅支持单题练习**，且题目临时副本须与来源文书理由区间一致（区间/原句按 BR-75 校验）；只落 `reused_from_task_document_id` 逻辑引用，不写生产表、不存标注人信息；
  - 针对性练习的来源练习 id 记入新练习 `description`（`teaching_exercises` 无来源列），目标知识点落 `teaching_item_knowledge_points`；
  - 统计口径 `bestAttemptOnly`/`weakThresholdPercent` 入 `teaching_exercises.stats_scope_json` 并在 `GET …/stats` 回显（BR-80）；超时补交由 `allow_late_submit` 在提交时判定；
  - 教学 PDF 使用 base14 字体（不含 CJK 字形），文本为英文标签 + 数值，中文内容以 CSV 为准。

#### (h) `GET /auth/me` 最终字段

```text
{ id, username, displayName, email, phone, organization,
  roles: string[],            // admin/creator/annotator/adjudicator，数组
  teachingRole: 'teacher'|'student',
  canExport: boolean }        // = (users.can_export === 1) || roles.includes('creator')
```

- `canExport` 与 kernel 最终 `assertCanExport` 口径一致（账号级：`users.can_export===1` 或 `users.roles` 含 `'creator'`；admin 无 creator 且 `can_export=0` 时为 `false`）；**不含**逐任务 `tasks.created_by` 派生；终以服务端 `assertCanExport` 403 `FORBIDDEN_CANNOT_EXPORT` 为准。
- 同形返回：`POST /auth/login` 的 `data.user`、`PUT /users/me` 的 `data`；`POST /auth/register` 的 `data` 为 `{id, username, displayName, roles:[], teachingRole, canExport:false}`。
- 新字段 `canExport` 在 P1/P2 即可随旧响应追加（向后兼容）；P3 随 auth/users/admin 切统一信封（`toUser` 复用）。

#### (i) `GET /tasks` 与 `GET /tasks/my` 最终结构

- `GET /tasks`：`data:{items: TaskDTO[]}`（全部任务，`updated_at DESC`）。
- `GET /tasks/my`（`GET /my-tasks` 为 app.js 重写别名，保留）：`data:{items: TaskDTO[]}`，仅返回当前用户是成员的任务，且**每条任务的 `taskDocuments[]` 只保留该用户有成员角色的文书（`myRoles.length > 0`）**（指定文书标注员只看到被分配文书）；无成员关系的任务不出现；`updated_at DESC`。
- 结构确认：**含 `taskDocuments[]`**（JSON 字段为 camelCase `taskDocuments`，不是 `task_documents`）；元素为 `TaskDocumentItem`（见 (a)）。
- 过渡兼容字段（P2 起在同一 item 顶层附带，供 T13/T19 切换前旧页面只读，**不进入新契约断言**；P3/T19 后移除）：`created`（=status≠'DRAFT'）、`annotationSubmitted`（=status∈{PENDING_PROPOSITION_ADJUDICATION, RELATION_ANNOTATING, PENDING_RELATION_ADJUDICATION, ADJUDICATED, EXPORTED}）、`adjudicated`（=status∈{ADJUDICATED, EXPORTED}）、`assignees`（首文书标注员 `'u'+userId` 数组）、`adjudicatorIds`（首文书裁定人 `'u'+userId` 数组或 `[]`）、`caseType`、`docType`、`detail`、`sourceText`（首文书 source_text）、`reasonText`、`reasonStart`、`reasonEnd`、`labelsJson:null`；多文书时上述旧字段以 `sequenceNo=1` 的文书为准。
- 错误：401；`GET /tasks/:taskId` 404 `NOT_FOUND_TASK`；列表接口无其它业务错误。

### 2.3 旧接口 410 清单与分批启用（BE-Q2 已裁决，冻结为 `LEGACY_410`）

统一 410 响应见 §2.1。本表逐路径展开，与 frontend FE-Q1 对齐：**写路径 P2 批、读路径（`GET annotations/final/review`）与 `POST /exports` P3 批**。

| # | method + path | bizCode（`code:410`）与 `data.replacementEndpoints` | 前端清零任务（清零后通知后端启用） | 启用阶段/时点 |
| --- | --- | --- | --- | --- |
| 1 | `PUT /tasks/:id/assignees` | `GONE_TASK_LEVEL_ASSIGNMENT`；`['PUT /tasks/:taskId/documents/:documentId/members']` | T13 | P2（T13 清零后） |
| 2 | `PUT /tasks/:id/adjudicators` | 同上 | T13 | P2 |
| 3 | `POST /tasks/bulk-assign` | 同上（按文书逐份调用成员接口） | T13 | P2 |
| 4 | `POST /tasks/bulk-adjudicators` | 同上（按文书逐份调用成员接口） | T13 | P2 |
| 5 | `PUT /tasks/:id/annotations` | `GONE_USE_VERSIONED_ANNOTATION_API`；`['GET/PUT /tasks/:taskId/documents/:documentId/proposition-versions/current','PUT …/relation-versions/current']` | T8 / T10 | P2（T8+T10 清零后） |
| 6 | `POST /tasks/:id/annotations/submit` | 同上；`['POST /tasks/:taskId/documents/:documentId/proposition-versions/finalize','POST …/relation-versions/submit']` | T8 / T10 | P2 |
| 7 | `POST /tasks/:id/adjudicate` | `GONE_USE_PHASED_ADJUDICATION`；`replacementEndpoints` 10 条：`GET/PUT/POST …/proposition-adjudication/{workspace\|draft\|submit}`、`POST …/proposition-adjudication/reopen-personal-finalization`、`GET/PUT/POST …/relation-adjudication/{workspace\|draft\|submit}`、`POST …/relation-adjudication/proposition-revisions`、`PUT …/relation-adjudication/diagram`、`POST …/relation-adjudication/expert-referrals` | T9 / T14 | P2（T9 命题裁定切换、旧裁定页入口退场后；关系裁定视图 T11 在 P3 接入，旧接口无等价物） |
| 8 | `POST /labels` | `GONE_LABELS_MANAGED_BY_GUIDE`；`['POST /guides','PATCH /guides/:versionId/element-types/:typeId','POST /guides/:versionId/disable']` | T8（优先：移除标注页内嵌写按钮）/ 保底 T19 | P2（T8 清零后）；若 T8 未移除则顺延 T19（P4） |
| 9 | `DELETE /labels/:code` | 同上 | 同 #8 | 同 #8 |
| 10 | `POST /exports` | `GONE_USE_TASK_EXPORT_API`；`['POST /tasks/:taskId/exports','GET /tasks/:taskId/exports','GET /exports/:exportId/download']` | T15 | **P3（与后端 T11 新导出端点同批启用）**；同批移除 `/exports` 静态目录（`GET /exports/*` 走 kernel 404 处理器） |
| 11 | `GET /tasks/:id/annotations` | `GONE_USE_VERSIONED_ANNOTATION_API`；`['GET /tasks/:taskId/documents/:documentId/proposition-versions/current','GET …/relation-versions/current','GET /tasks/:taskId/documents/:documentId/result']` | T8 / T16 | **P3 读路径批（T8+T16 清零后，不早于 P3）**——P1–P2 旧标注页/结果页"我的标注结果"仍需读 |
| 12 | `GET /tasks/:id/final` | 同上；`['GET /tasks/:taskId/documents/:documentId/result']` | T16 | **P3 读路径批（T16 清零后，与 T15/后端 T11 同批）** |
| 13 | `GET /tasks/:id/review` | 同上；`['GET /tasks/:taskId/documents/:documentId/review','…/proposition-adjudication/workspace.columns','…/relation-adjudication/workspace.columns']` | T8 / T9 | **P3 读路径批（T8+T9 清零后；若提前清零可提前，不早于清零）** |
| 14 | `GET /teaching/practice`、`POST /teaching/practice` | **lead P4 裁决：下线为 404**（旧路由 `server/routes/teaching.js` 已删除，走 kernel `notFoundHandler` → 404 `NOT_FOUND_TASK`；**不套用 4 个 `GONE_*` 与第 60 码**，不登记为 410 清单行；旧表已归档 `teaching_practices_legacy`） | T18 | P4（已完成，T13） |

- 新 bizCode `GONE_USE_VERSIONED_ANNOTATION_API`（HTTP 410）为**已裁决新增第 60 码**（B2）：须由 kernel 写入 `server/kernel/http/errors.js` 的 `BIZ_CODE_HTTP` 410 组并同步 `tests/unit/kernel/http.test.js`，由 docs 回写设计表 6-8 口径；kernel KD-Q1 59 码冻结表尚未含此码，**补登记前旧 annotations 410 批不启用**（handler 无法构造合法 `ServiceResult`）。
- 不列入 410 的旧路径：`POST /tasks/:id/reset`、`PUT /tasks/:id`（改新语义，见 §2.2(a)）、`POST /tasks`（仅入参收紧，不 410）、`POST /documents/parse`、`POST /documents/extract-reason`（保留改造，§2.2(d)）、`GET /labels`、`GET /tasks/:id/labels`（只读保留，§2.2(c)）。
- 批次顺序：P2 写操作批（#1–4 T13；#5–6 T8+T10；#7 T9/T14；#8–9 T8 优先/顺延 T19）→ P3 导出与读路径批（#10 T15；#11 T8+T16；#12 T16；#13 T8+T9）→ P4 #14（T18）。批开关可回退；每批启用前用旧路径回归确认不误伤未切换页面。
- 旧 `POST /tasks/:id/adjudicate` 在 P3 旧裁定路由删除后由 410 改为 404（T12；qa 同步更新断言并记 GAPS）；其余 410 路径在对应实现保留期间持续返回 410。
- 保留路由统一信封切 P3（T12）：`auth/users/admin` 非管理员与指南写统一 403 `FORBIDDEN_NOT_GUIDE_ADMIN`；旧 `utils/response.js` 引用清零后删除。

### 2.4 `PropositionAdjudicationResultVO` 与 422 `data.issues` 形状（BE-Q3 已裁决）

`PropositionAdjudicationResultVO`（最终冻结；表 7-1 只列 3 字段，表 6-4b 未列该 DTO，按 `RelationAdjudicationResultVO` 对称补齐）：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `ok` | `true` | 与 `RelationAdjudicationResultVO` 一致 |
| `taskId` | `number` | 任务 ID |
| `taskDocumentId` | `number` | 文书内部 ID（`task_documents.id`） |
| `adjudicationId` | `number` | 命题裁定会话 ID（`adjudications.id`，`stage='PROPOSITION'`） |
| `uniquePropositionSetId` | `number` | 形成的唯一命题集 ID（如 #3；`unique_proposition_sets.id`） |
| `revisionNo` | `number` | 唯一命题集修订号（`revision_no`，首次为 1） |
| `propositionCount` | `number` | 唯一命题集内 `unique_propositions` 行数 |
| `mappingCount` | `number` | `proposition_mappings` 总行数 |
| `mappingPendingCount` | `number` | `proposition_mappings.map_status='PENDING_REMAP'` 行数（表 7-1 显式断言字段；PENDING_REMAP 不阻断，仅进 warnings） |
| `docStatus` | `'RELATION_ANNOTATING'` | 本文书经 E07 后的 `doc_state` |
| `taskStatus` | TaskStatus（9 态字符串） | 同事务投影后的任务态（单文书时 `'RELATION_ANNOTATING'`；多文书取最落后阶段） |
| `docVersion` | `number` | 迁移后 `task_documents.version` |
| `replayed` | `boolean` | 幂等重放为 true（首次 false；同 key 同 hash 重放时 data 其余字段与首次完全一致） |
| `adjudicatedAt` | `string` | ISO 8601 提交时间 |

- 提交成功同时落库：`unique_proposition_sets(FORMED, revision_no=1, based_on_version_ids=…)`、`unique_propositions`、`proposition_mappings`、`adjudications(stage='PROPOSITION', SUBMITTED, unique_proposition_set_id)`、`task_documents.active_unique_prop_set_id=新集 id`、`doc_state='RELATION_ANNOTATING'`、任务投影；审计 `PROPOSITION_ADJUDICATION` SUCCESS；幂等 scope `PROPOSITION_ADJUDICATION`、scopeKey `String(taskDocumentId)`。
- 无 `snapshotId/snapshotHash`（命题裁定不冻结快照；快照仅在 E12 关系裁定提交时生成）。

422 校验失败 `data` 形状（统一约定）：

- 条目/动作/理由/命题区间类（`AdjudicationService.validateItems` 等）：`data = { issues: ValidationIssue[] }`，顶层 `bizCode = issues[0].bizCode`。`ValidationIssue` 基字段（表 6-4b）：`{bizCode(必填), itemKey?, targetKey?, path?, field?, detail?, minLength?, actualLength?}`；动作类 issue 允许附加 `action?: string`。`itemKey` = 请求条目里的 `targetKey`；`targetKey` = 被判定/引用的候选键（可与 itemKey 不同，如 RESOLVE_RELABEL 引用的键）。
- 关系结构类（`RelationValidator.validate(stage:'F4', mode:'SUBMIT')` 失败）：`data = ValidationReport{ok:false, issues: ValidationIssue[], warnings, normalizedRelations}`（顶层 `bizCode = issues[0].bizCode`）。
- 图示/角色类（`DiagramConsistencyChecker.check(stage:'F4')` 失败）：`data = DiagramCheckReport{consistent:false, failedChecks:[...], isolated, missingEdges, dangling, roleGraph, checks, diagramHash, bizCode, ...}`；顶层 `bizCode = report.bizCode`（优先级 `VALIDATION_EMPTY_RELATION_NOT_DECLARED` > `VALIDATION_ROLE_GRAPH_INVALID` > `VALIDATION_DIAGRAM_INCONSISTENT`）。
- 例：TC-UC12-11（理由过短）→ `422 VALIDATION_REASON_TOO_SHORT`，`data.issues[0] = {bizCode:'VALIDATION_REASON_TOO_SHORT', itemKey, field:'reason', minLength:10, actualLength:2, detail?}`。
- TC-UC12-16（AUTO_PASS 携带 reason → `422 VALIDATION_ACTION_NOT_ALLOWED`）：`data.issues[0] = {bizCode:'VALIDATION_ACTION_NOT_ALLOWED', itemKey:<请求条目 targetKey>, targetKey:<同上>, field:'reason', detail:'AUTO_PASS 不允许携带 reason', action:'AUTO_PASS', reason:'must be empty'}`；顶层 `bizCode='VALIDATION_ACTION_NOT_ALLOWED'`、HTTP 422、`code:422`；`action`/`reason` 为动作类 issue 可选扩展键（非表 6-4b `ValidationIssue` 基字段），qa 记 `tests/GAPS.md`（GAP-003）跟踪，主判据为 `HTTP 422 + code:422 + bizCode + issues[0].itemKey` + 回滚 DB 断言 + 审计 `RELATION_ADJUDICATION/FAILED`。
- 其余动作非法（TC-UC12-17g：PROPOSITION 条目用 `RESOLVE_RELABEL`）：`{bizCode:'VALIDATION_ACTION_NOT_ALLOWED', itemKey, targetKey, field:'action', action:'RESOLVE_RELABEL', detail}`（不带 `reason` 固定键）；整个事务回滚、无幂等记录、审计 `RELATION_ADJUDICATION/FAILED`。

### 2.5 `GET /admin/audit-logs` 新返回（已确认）

- 查询新列：`SELECT a.id, a.event_type, a.action, a.operator_id, u.display_name AS operator_name, a.operator_role, a.task_id, a.task_document_id, a.entity_type, a.entity_id, a.before_json, a.after_json, a.result, a.trace_id, a.ip, a.created_at FROM audit_logs a LEFT JOIN users u ON u.id=a.operator_id ORDER BY a.id DESC LIMIT ? OFFSET ?`。
- items 新形：`{id, eventType, action, operatorId, operatorName, operatorRole, taskId, taskDocumentId, entityType, entityId, before, after, result, traceId, ip, createdAt}`（JSON 解析 before_json/after_json），保留 `{items,total,page,pageSize}`；可选过滤 `eventType/result/taskId/operatorId`；与 db 切表/写入同批切换。

### 2.6 与 kernel 的最终接口对齐（KD-Q1 已冻结）

- `kernel/http`：`BIZ_CODE_HTTP`（59 码冻结 + 待补第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`→410）、`httpStatusOf(bizCode)`（未知码抛 `Error`）、`DomainError(status, bizCode, data?)`（class；构造校验 `status===httpStatusOf(bizCode)`）、`ServiceResult.ok(data, traceId?)` / `ServiceResult.fail(httpStatus, bizCode, message?, data?, traceId?)`、`newTraceId()`（32 位小写 hex）、`send(res, resultOrError, traceId)`（ok/失败/DomainError/普通 Error→500 四分支）、`traceMiddleware`（入站 `X-Trace-Id` 合法 32 hex 则复用）、`runWithTrace`/`getCurrentTraceId`、`notFoundHandler`（404 `bizCode:'NOT_FOUND_TASK'`、`data:{method,path}`）、`errorHandler`。`ServiceResult` 成功 `{ok:true, code:0, bizCode:'OK', message, data, traceId}`，失败 `{ok:false, httpStatus, code(=httpStatus), bizCode, message, data, traceId}`。
- `kernel/tx`：`createTxKernel(pool)` → `{withTransaction(fn), idempotencyStore:{find(tx,{scope,scopeKey,idemKey}), save(tx,{scope,scopeKey,idemKey,requestHash,resultJson})}}`；`withTransaction` 回调抛错（含 `DomainError`）回滚并重抛、返回 `ok:false` 回滚不抛、否则提交；`assertIdempotencyKey`（1–64 字符，否则 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED` `{field:'idempotencyKey'}`）；`requestHash({operatorId, taskId, documentId, cmd})` = `sha256(canonicalStringify({operatorId,taskId,documentId,cmd}))`（64 位小写 hex，`cmd` 整体含 `idempotencyKey`；必须复用 kernel 函数，`find` 比对与 `save` 写入同一 hash；`find` 先于状态/版本守卫）；`assertVersion(field, expected, current)`（失配抛 409 `CONFLICT_VERSION_STALE{expected,current,field}`）；`IDEMPOTENCY_SCOPES` 7 值，scopeKey 映射：`PROPOSITION_FINALIZE/RELATION_VERSION_SUBMIT/PROPOSITION_ADJUDICATION/RELATION_ADJUDICATION → String(taskDocumentId)`、`EXPORT → String(taskId)`、`GUIDE_PUBLISH → String(guidelineVersionId)`、`PRACTICE_PUBLISH → String(practiceId)`；`save` 唯一键 1062 同 hash 直接 resolve、异 hash 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`。
- `kernel/identity`：`createPermissionService({pool, taskAccessPort})`、`ACCESS_ACTIONS`（8 值：`OPEN, SAVE_DRAFT, SUBMIT, REVISE_PROPOSITION_SET, ANNOTATE, MANAGE, EXPORT, VIEW`）、`ACCESS_REASONS`（5 值：`NOT_MEMBER, NOT_ADJUDICATOR, NOT_ANNOTATOR, INDEPENDENCE, NOT_CREATOR`）；7 方法 `assertCanAdjudicate/assertCanAnnotate/assertTaskMember/assertCanManageTask/assertCanCreateTask/assertCanExport/assertGuideAdmin`，入参统一 `({userId, taskId?, documentId?, ... , inTx?})`（`assertCanAnnotate` 的 `action` 缺省 `'ANNOTATE'`；`assertTaskMember` 的 `action` 缺省 `'VIEW'`）；预检返回 `Promise<ServiceResult<T>>`（失败 resolve 失败对象），`inTx:true` 失败抛 `DomainError`；失败 `data={reason, conflictRole}`（无则 null）；权限口径见 §2.1。
- `TaskAccessPort`（声明在 `server/kernel/identity/taskAccessPort.js`，由 task 模块实现并在 `server/container.js` 注入）：仅两方法，无 `isTaskCreator`：
  - `resolveTaskDocumentId(taskId, documentId) → Promise<number|null>`：`SELECT id FROM task_documents WHERE task_id=? AND document_id=?`；null 由 `PermissionService` 映射 404 `NOT_FOUND_TASK_DOCUMENT`（kernel 调 `check` 前先解析；`check` 仍做防御性兜底）。
  - `check(userId, taskDocumentId, action) → Promise<AccessDecision>`：`AccessDecision = {allowed, reason: AccessReason|null, conflictRole:'ANNOTATOR'|null, docState, docVersion, taskStatus, roundNo}`，`taskStatus` 由 task 模块按 `task_documents.task_id` 查 `tasks.status` 返回；`allowed:true` 时 `reason:null, conflictRole:null`。
  - `action` 语义：`'VIEW'`（成员 ANNOTATOR/ADJUDICATOR → allowed，否则 `NOT_MEMBER`）；`'ANNOTATE'`（成员且 `member_role='ANNOTATOR'`，否则 `NOT_MEMBER`/`NOT_ANNOTATOR`）；`'OPEN'|'SAVE_DRAFT'|'SUBMIT'|'REVISE_PROPOSITION_SET'`（成员且 `member_role='ADJUDICATOR'` → allowed；否则按 **`NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR`** 判定（GAP-016③，lead 2026-12-31 裁决，见 §8.6）：① 非成员一律 `NOT_MEMBER`（A′ #31 / #99 仍 `FORBIDDEN_NOT_MEMBER`）；② 成员且该用户曾/正在本文书任 ANNOTATOR（`annotation_versions.annotator_id=userId` 有记录或脏数据成员行）且 `users.roles` 含 `'adjudicator'`（以裁定人身份触发）→ `allowed:false, reason:'INDEPENDENCE', conflictRole:'ANNOTATOR'`（TC-UC12-08 优先于 `NOT_ADJUDICATOR`）；③ 其余非 ADJUDICATOR 成员（含纯标注账号 #12，`roles` 无 `adjudicator`）→ `NOT_ADJUDICATOR`）；`'MANAGE'`/`'EXPORT'`（kernel 7 方法均账号级不调用 `check` 这两 action；`check` 仍实现文档级防御：`allowed` 仅当 `userId===tasks.created_by`，否则 `NOT_CREATOR`，不决定授权结果）。
- `kernel/audit`：`createAuditService({pool})` → `{record(tx,event)→{auditId}, recordDeniedOutsideTx(conn,event), recordOutsideTx(conn,event)}`、`createAuditRepo()`、`AUDIT_EVENT_TYPES`（10 值）、`AUDIT_RESULTS`（4 值）；`record` DB 异常上抛不吞；`recordDeniedOutsideTx/recordOutsideTx` 内部 catch 仅 `console.error` 不阻断；`AuditEvent` 13 字段（`traceId` 可选、`entityType` 必填 ≤32、`action` ≤64；`traceId` 兜底顺序 `event.traceId → getCurrentTraceId() → 32-hex`）；列映射 `eventType→event_type … traceId→trace_id`。
- `kernel/snapshot`：`createSnapshotService({pool})` → `{freeze(tx, source), loadByUniqueRelationSet(conn, id), findActiveByDocument(conn, taskDocumentId)}`；`SnapshotSource` 9 字段（含 `frozenBy:number`）；`freeze` 只 INSERT/SELECT，`UNIQUE(unique_relation_set_id)` 命中/1062 → `reused:true`，缺唯一集/1452 → 404 `NOT_FOUND_UNIQUE_SET`；`snapshot_json` 恒含 `diagramHash`、`contentHash` 输入含 `diagramHash`；`SnapshotVO` 10 字段。
- `server/domain/{proposition,relation,diagram,granularity}`：`OverlapPolicy/PropositionMappingPolicy/CharRange`、`RelationValidator.validate/computeKey/detectDuplicates/detectJmConflicts/validateNestingAndLogic/validateType`、`RelationKeyPolicy`、`DiagramConsistencyChecker.check/deriveRoles`、`computePropositionGranularity/computeRelationStructureGranularity`；按 kernel KD-Q1/KD-Q2 的 JSDoc 字段（`ValidationIssue.bizCode`、`DiagramCheckReport.failedChecks/bizCode`、`GranularityReport`、`ConflictResult`、`MappingResult`）调用；F3/F4 失败均返回报告由 service 转 422/警告。
- **唯一需 kernel 补的缺口**：`BIZ_CODE_HTTP` 加入 `GONE_USE_VERSIONED_ANNOTATION_API`（→410，第 60 码，B2 已裁决）并加入 `http.test.js`；补登记前旧 annotations 410 批不启用。

## 3. 核心流程与状态机约束

### 3.1 四阶段与事件（设计 §5.1、表 5-1/5-2）
- 主链：命题标注（E02 `PROPOSITION_DRAFT_SAVED`、E03 `PROPOSITION_FINALIZED`）→ 命题裁定（E04 `PROPOSITION_ADJUDICATION_OPENED`、E05 `PROPOSITION_FINALIZE_REOPENED`、E06 `PROPOSITION_FINALIZE_RELOCKED`、E07 `PROPOSITION_ADJUDICATION_SUBMITTED`）→ 关系标注（E09 `RELATION_ANNOTATION_STARTED`、E10 `RELATION_VERSION_SUBMITTED`、E15 `RELATION_DRAFT_SAVED`）→ 关系裁定（E11 `RELATION_ADJUDICATION_OPENED`、E12 `RELATION_ADJUDICATION_SUBMITTED`）；另 E01 `TASK_SUBMITTED`、E08 `PROPOSITION_SET_REVISED`、E13 `TASK_EXPORTED`、E14 `TASK_TERMINATED`。
- 任务 9 态 `tasks.status`：DRAFT、PENDING_ANNOTATION、ANNOTATING、PENDING_PROPOSITION_ADJUDICATION、RELATION_ANNOTATING、PENDING_RELATION_ADJUDICATION、ADJUDICATED、EXPORTED、TERMINATED。
- 文书 11 态 `task_documents.doc_state`：PENDING_ANNOTATION、PROPOSITION_ANNOTATING、PENDING_PROPOSITION_ADJUDICATION、PROPOSITION_ADJUDICATING、PROP_ADJ_SUSPENDED、RELATION_ANNOTATING、PENDING_RELATION_ADJUDICATION、RELATION_ADJUDICATING、ADJUDICATED、EXPORTED、TERMINATED；任务态由文书态按表 5-1 映射规则同事务投影（最落后阶段；DRAFT 仅 E01 前存在，`INSERT tasks(status='DRAFT')` 为例外）。
- 子状态：`relations.status ∈ {ACTIVE, PENDING_RELABEL, PENDING_TIE, REJECTED}`；`expert_referrals.status ∈ {PENDING, SUSPENDED, RESOLVED, WITHDRAWN}`；`annotation_versions.status ∈ {DRAFT, SUBMITTED, FROZEN, SUPERSEDED}`；`adjudications.status ∈ {DRAFT, SUBMITTED, SUSPENDED, SUPERSEDED}`；`unique_*_sets.status ∈ {FORMED, SUPERSEDED}`。

### 3.2 状态唯一写入口
- 仅 `task` 模块 `WorkflowPort.apply(tx, taskDocumentId, event, actor, payload?:{setId?}) → {taskDocumentId, docStatus, taskStatus, docVersion}` 可写 `tasks.status` / `task_documents.doc_state`；非法迁移 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`。`WorkflowPort.resetToDraft(tx, taskId, actor)` 为 reset 专用辅助（**不新增 DocEvent**，仍只命中 WorkflowPort）；任务创建 `INSERT tasks(status='DRAFT')` 为唯一显式例外（仅 INSERT）。
- annotation / adjudication / export 在各自业务事务内调用 `WorkflowPort.apply`；除 task 模块 WorkflowPort 实现外，全仓库不得出现 `UPDATE tasks/task_documents` 的状态赋值（T6 删除 `routes/tasks.js:446` reset 旧实现）。
- 守卫要点：E01 需 DRAFT、≥1 文书、每文书 ≥1 ANNOTATOR 且恰 1 ADJUDICATOR、无兼任、指南 PUBLISHED（FAILED 码见 §2.2(a)）；E03/E10 全部标注版本 FROZEN/SUBMITTED（单版本视为已齐）；E11 首存草稿触发，`submit` 无草稿 409 `CONFLICT_DRAFT_NOT_FOUND`；关系裁定阶段迟到版本一律 409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`；打开工作台只读不触发 OPENED；E13 逐文书推 `EXPORTED`；E14 仅 DRAFT/PENDING_ANNOTATION 且无 FROZEN/SUBMITTED 版本、无裁定行、无导出/快照数据；`reset` 同 E14 守卫，只删配置行不删结果表。
- `TaskDocumentQueryPort.switchActivePropositionSet/switchActiveRelationSet` 只切指针不改 `doc_state`；E08 `PROPOSITION_SET_REVISED` 只切活动唯一命题集指针。

### 3.3 结果集所有权与 AnnotationResultPort（ADR-05/07）
- `annotation` 拥有 `annotation_versions`、`propositions`、`unique_proposition_sets`、`unique_propositions`、`proposition_mappings`、`unique_proposition_revisions`、`relations`、`relation_endpoints`、`unique_relation_sets`、`unique_relations`、`unique_relation_endpoints`、`diagram_layouts`。
- `adjudication` 只写 `adjudications`、`adjudication_items`、`expert_referrals` 与草稿布局（经端口）；结果集写入只能调 `AnnotationResultPort` 六方法：`commitUniquePropositionSet`、`commitUniqueRelationSet`、`reviseUniquePropositionSet`、`buildFinalSnapshotSource`、`applyRelationRemediation`、`saveWorkbenchDiagram`。端口只用调用方 `tx`，绝不 commit/rollback。
- `export` 只读 `export_snapshots`（`SnapshotService.findActiveByDocument`）生成任务级导出并聚合 `manifest_json.snapshot_ids[]`，不读活表、不接受客户端 `positions` 覆盖；`ResultQueryService.getFinalResult` 可只读 `AnnotationQueryPort.getFinalGraph` 等；不依赖 adjudication。
- `RelationValidator.validate` 按 `stage` 切档：F3（`stage:'F3'`）结构错拒、J/M 仅 warnings；F4（`stage:'F4'`，mode `SUBMIT`）全部 422 硬阻断；`DiagramConsistencyChecker.check` 失败码优先级：`VALIDATION_EMPTY_RELATION_NOT_DECLARED` > `VALIDATION_ROLE_GRAPH_INVALID` > `VALIDATION_DIAGRAM_INCONSISTENT`。

### 3.4 幂等、乐观锁、权限、审计、响应（ADR-06、§6.1/6.8）
- 校验次序固定：认证 401 → 权限预检 403 → 幂等键格式 422 → 开事务/锁 `task_documents` FOR UPDATE → 权限复检 403 → 幂等查找（先于状态/版本）→ 状态/版本 409 → 阻断集合 409 → 条目/结构校验 422 → 图示/角色硬校验 422 → 落库/快照/状态迁移/审计 → 提交。
- 幂等：提交类（`submitRelationVersion`、`finalizePropositionVersion`、`submitPropositionAdjudication`、`submitRelationAdjudication`、`ExportService.export`）必带 `Idempotency-Key`（≤64，缺失/超长 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`）；同 key 同 hash → 200 `replayed:true`（即使已裁定）；异 hash → 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；失败回滚不写记录；草稿/修订/布局用 `baseVersion` / `baseRevisionNo` / `expectedDocVersion` / `basedOnVersionIds` 乐观锁，失配 409 `CONFLICT_VERSION_STALE`，版本集合变化 409 `CONFLICT_NEW_VERSION_ARRIVED`。`GUIDE_PUBLISH` 可选幂等键；任务 CRUD/submit/terminate/reset、members、documents、annotation diagram 不写幂等表。
- 权限：入口预检与事务内复检各一次 `PermissionService`（kernel，注入 `TaskAccessPort`）；403 `FORBIDDEN_NOT_MEMBER` / `FORBIDDEN_NOT_ADJUDICATOR` / `FORBIDDEN_INDEPENDENCE` / `FORBIDDEN_NOT_ANNOTATOR` / `FORBIDDEN_NOT_CREATOR` / `FORBIDDEN_CANNOT_EXPORT` / `FORBIDDEN_NOT_GUIDE_ADMIN`；账号级口径见 §2.1（`assertCanManageTask/assertCanExport` 不按 `tasks.created_by` 逐任务校验）；成员唯一键与 `adjudicator_slot` 兜底；拥有 FROZEN/SUBMITTED 数据成员改派 409 `CONFLICT_OWNER_LOCKED`。
- 审计：成功事件同事务 `AuditService.record(tx, event)`；失败/拒绝用 `recordDeniedOutsideTx(pool, event)`；只读查阅（`GET …/result`、`GET /exports/:exportId/download`）用 `recordOutsideTx(pool, event)`；10 类事件 `GUIDELINE、MEMBER_PERMISSION、TASK_TERMINATE、PROPOSITION_FINALIZE、PROPOSITION_ADJUDICATION、RELATION_ADJUDICATION、EXPERT_BACKFILL、EXPORT、RESULT_VIEW` + `ACCESS_DENIED`；`result`：SUCCESS / REJECTED（仅 409 `CONFLICT_PENDING_ITEMS`）/ FAILED（422、500）/ DENIED（401、403、其余 409）；401/403 用 `ACCESS_DENIED` / `action:'access.denied'` / `DENIED`；`traceId=req.traceId`、`ip=req.ip`。
- 响应信封：`{code, bizCode, message, data, traceId}`；成功一律 HTTP 200 + `code:0` + `bizCode:'OK'`；失败 `code` = HTTP 状态码；错误映射唯一出口 `kernel/http/errors.js`；旧 `utils/response.js` 的 `fail()` 默认 200 不用于新模块；保留路由 P3 切统一信封（§2.1）。
- 字符索引：UTF-16 码元闭开区间 `[start,end)`，以 `documents.text_length_utf16` 为基准；SQL 中禁止 `CHAR_LENGTH/SUBSTRING` 计算索引。
- 事务：mysql2 连接上的 `withTransaction(fn)`；repo 只收 `tx`；关键写路径先 `SELECT … FOR UPDATE` 锁 `task_documents`。

### 3.5 旧路由 `audit_logs` 读写与 `users` 注销改造（已确认，与 db 切表同批）

| 位置（现状） | 改造（归属 backend-modules） | 事件/动作 | 时点 |
| --- | --- | --- | --- |
| `server/routes/admin.js:94`（`PUT /admin/users/:id/creator`） | `withTransaction` 包 roles 更新 + `auditService.record(tx, {eventType:'MEMBER_PERMISSION', action: grant?'user.creator.grant':'user.creator.revoke', operatorId, operatorRole:'admin', entityType:'user', entityId:targetId, before:{roles:oldRoles}, after:{roles}, result:'SUCCESS', traceId, ip})`；按 I-10 同事务不吞（失败回滚→500 `INTERNAL_ERROR`） | `MEMBER_PERMISSION` / `user.creator.grant\|revoke` | 与 db 新 `audit_logs` 列生效/`DB_NAME` 切 v2 同批（P2 入口；不晚于切表）。切表前仍连旧库则保留旧实现 |
| `server/routes/admin.js:206`（`POST /admin/users/:id/deactivate`） | 改 `auditService.record(tx, {eventType:'MEMBER_PERMISSION', action:'user.deactivate', …, before:{username, status}, after:{status:0}, …})`；移除旧列 SQL；管理员不可注销（422 `VALIDATION_ACTION_NOT_ALLOWED`）；仅 `UPDATE users SET status=0` | `MEMBER_PERMISSION` / `user.deactivate` | 同上 |
| `server/routes/admin.js:129-135`（`GET /admin/audit-logs`） | 改查新列（§2.5），保留 `{items,total,page,pageSize}`，可选过滤 | 只读查询 | 同上（与写入同批，避免新行查不出/旧列报错） |
| `server/routes/tasks.js:446`（`POST /tasks/:id/reset`） | T6 迁入 task 模块并删除旧实现；新实现 `auditService.record(tx, {eventType:'MEMBER_PERMISSION', action:'task.reset', operatorId, operatorRole, taskId, entityType:'task', entityId:taskId, before:{status, docCount}, after:{status:'DRAFT'}, result:'SUCCESS', traceId, ip})` | `MEMBER_PERMISSION` / `task.reset` | 与 T6 同批；不得晚于 db 切表 |
| `server/routes/users.js` `deactivateUserAccount`（:107-208） | 改为仅 `UPDATE users SET status=0 WHERE id=?`（不删任何业务数据、不改 username）；本人注销审计 `MEMBER_PERMISSION` / `user.deactivate.self` | `MEMBER_PERMISSION` / `user.deactivate.self` | 与旧 audit 改造/db 切表同批（旧表名在 v2 不存在） |
| `PUT /admin/users/:id/can-export`（新增） | body `{grant:boolean}`；`UPDATE users SET can_export=?` 与审计同事务；响应 `{ok, userId, canExport}` | `MEMBER_PERMISSION` / `user.can-export.grant\|revoke` | P2/P3（随 admin 改造同批） |

- 归属：`routes/admin.js`、`routes/tasks.js`、`routes/users.js` 的过渡改造由 backend-modules 执行；`kernel/audit` 只提供 `AuditService`/`AuditRepo`，不碰路由文件。**在 `DB_NAME` 仍为旧库 `argument_annotator` 期间保留旧列实现**。
- 旧路由还引用 v2 库不存在的旧结构（`tasks.source_text/is_created/annotation_submitted/adjudicated/final_annotation_version_id/labels_json`、`labels`、`task_assignees`、`task_adjudicators`、`exports.download_url`、`teaching_practices`、`audit_logs` 旧列）；**`DB_NAME` 切 v2 必须与 backend P2 模块路由切换、本表改造同批**，否则旧路由将 500（见 §6.2 R-08）。

### 3.6 端点 → 审计事件映射（冻结，供 qa/文档）

统一规则（I-10 + 代码 6-1 + KD-Q1）：401/403 → `ACCESS_DENIED` / `action:'access.denied'` / `result:'DENIED'`（外置）；业务事件 409 `CONFLICT_PENDING_ITEMS` → `REJECTED`；422/500 → 业务事件类型 + `FAILED`；其余 409（状态/版本/草稿缺失/未形成/幂等异 hash 等）→ 业务事件类型 + `DENIED`。成功 `record(tx)` 同事务；失败/拒绝 `recordDeniedOutsideTx(pool)`；只读查阅 `recordOutsideTx(pool)`。业务事件类型仅取 10 个枚举；**标注类（命题/关系草稿保存、关系版本提交、标注布局）除 401/403 外不写审计**。

| 端点/操作 | 成功（eventType / action） | 业务失败/拒绝（eventType / result） | 备注 |
| --- | --- | --- | --- |
| `POST /guides`、`POST /guides/:versionId/publish`、`PATCH /guides/:versionId/element-types/:typeId`、`POST /guides/:versionId/disable` | `GUIDELINE` / `guideline.import`、`guideline.publish`、`guideline.element-type.update`、`guideline.disable` | `GUIDELINE`（409 `DENIED`、422 `FAILED`） | 401/403 → ACCESS_DENIED |
| `PUT /tasks/:taskId/documents/:documentId/members` | `MEMBER_PERMISSION` / `member.update` | `MEMBER_PERMISSION`（409 `DENIED`、422 `FAILED`） | 同上 |
| `PUT /tasks/:taskId`（专家开关/期限变更）、`POST /tasks/:taskId/reset` | `MEMBER_PERMISSION` / `task.expert-switch.update`、`task.reset` | `MEMBER_PERMISSION`（409 `DENIED`、422 `FAILED`） | 仅确有字段变更时写 |
| `POST /tasks/:taskId/terminate` | `TASK_TERMINATE` / `task.terminate` | `TASK_TERMINATE`（409 `DENIED`、422 `FAILED`） | — |
| `PUT /admin/users/:id/creator`、`PUT /admin/users/:id/can-export`、`POST /admin/users/:id/deactivate`、`POST /users/me/deactivate` | `MEMBER_PERMISSION` / `user.creator.grant\|revoke`、`user.can-export.grant\|revoke`、`user.deactivate`、`user.deactivate.self` | `MEMBER_PERMISSION`（409/422 按映射） | 审计改造见 §3.5 |
| `POST …/proposition-versions/finalize` | `PROPOSITION_FINALIZE` / `proposition.finalize` | `PROPOSITION_FINALIZE`（409 `DENIED`、422 `FAILED`） | 401/403 → ACCESS_DENIED |
| `POST …/proposition-adjudication/reopen-personal-finalization` | `PROPOSITION_FINALIZE` / `proposition.adjudication.reopen` | `PROPOSITION_FINALIZE`（409 `DENIED`、422 `FAILED`） | — |
| `PUT …/proposition-adjudication/draft`、`POST …/proposition-adjudication/submit` | `PROPOSITION_ADJUDICATION` / `proposition.adjudication.draft`、`proposition.adjudication.submit` | `PROPOSITION_ADJUDICATION`（409 pending → `REJECTED`；其它 409 → `DENIED`；422/500 → `FAILED`） | `GET …/workspace` 只读不写审计 |
| `PUT …/relation-adjudication/draft`、`POST …/relation-adjudication/proposition-revisions`、`PUT …/relation-adjudication/diagram` | `RELATION_ADJUDICATION` / `relation.adjudication.draft`、`relation.adjudication.revise-propositions`、`relation.adjudication.diagram` | `RELATION_ADJUDICATION`（409 pending → `REJECTED`；其它 409 → `DENIED`；422/500 → `FAILED`） | `GET …/workspace` 只读不写审计 |
| `POST …/relation-adjudication/submit` | `RELATION_ADJUDICATION` / `relation.adjudication.submit`（`SUCCESS`） | `RELATION_ADJUDICATION` / `relation.adjudication.rejected`（409 pending → `REJECTED`；其它 409 → `DENIED`；422/500 → `FAILED`）；401/403 → `ACCESS_DENIED` / `access.denied` / `DENIED` | action 名与代码 6-1 一致，qa 可精确断言 |
| `POST …/relation-adjudication/expert-referrals` | `EXPERT_BACKFILL` / `expert.referral.create\|backfill\|withdraw` | `EXPERT_BACKFILL`（409 `DENIED`、422 `FAILED`） | — |
| `POST /tasks/:taskId/exports` | `EXPORT` / `export.create` | `EXPORT`（409 `DENIED`（含 `CONFLICT_EXPORT_TASK_NOT_READY`）、422 `FAILED`） | — |
| `GET /exports/:exportId/download` | `RESULT_VIEW` / `export.download`（`recordOutsideTx`） | `RESULT_VIEW`（403 → ACCESS_DENIED/DENIED；404/409 → `RESULT_VIEW`/`DENIED`，外置） | 下载受控，不读静态目录 |
| `GET /tasks/:taskId/documents/:documentId/result` | `RESULT_VIEW` / `result.view`（`recordOutsideTx`） | `RESULT_VIEW`（409 `CONFLICT_RESULT_NOT_AVAILABLE` → `DENIED`，外置）；403 → ACCESS_DENIED | — |
| 标注类（`GET/PUT …/proposition-versions/current`、`GET/PUT …/relation-versions/current`、`POST …/relation-versions/submit`、`PUT …/annotation-diagram`） | 不写业务审计 | 不写业务审计（仅 401/403 → `ACCESS_DENIED` / `access.denied` / `DENIED`） | 幂等/状态机自守 |
| 任务 CRUD / E01（`POST /tasks`、`GET/PUT /tasks/:taskId`、`POST /tasks/:taskId/submit`）、`GET /tasks`、`GET /tasks/my`、文档解析/导入/更正 reason、`GET …/review`、`GET /guides*`、`GET /labels`、`GET /tasks/:taskId/labels` | 不写业务审计 | 不写业务审计（仅 401/403 → `ACCESS_DENIED` / `access.denied` / `DENIED`） | 10 类事件无对应 |

## 4. 分期实施计划（P1–P4）

> P1 主角为 db-migration / kernel-domain，本模块以"保持可启动、旧查询可读、路由挂载不破"为主；P2–P3 为本模块主战场；P4 为教学。

| 阶段 | 本模块工作 | 对应 RID / UC / TC | 依赖与已裁决前置 |
| --- | --- | --- | --- |
| P1 数据模型与基础设施 | 不动业务写逻辑；`server/db.js` 默认库名改 `argument_annotator_v2`（1 行）；`server/.env.example` 示例更新（`DB_NAME=argument_annotator_v2`、`DB_USER=laas_app`）；**P1 运行期 `server/.env` 仍 `DB_NAME=argument_annotator`（旧库只读，旧页面可运行）**；v2 库仅用于新模块/qa `argument_annotator_v2_test`；`app.js` 在旧库连接下可启动核对；v2 表由 db/qa 在 `argument_annotator_v2_test` 引导验证，旧 `/exports` 静态目录暂留（P3 移除）；`GET /labels` 可直接读 v2 种子验证（正式切 `GuideQueryPort` 在 P2 T4） | 设计 §8.1 P1 验收：`/health`、登录、任务列表、旧标注只读显示、v1.2 种子可查；BR-01～04 种子 | 已裁决：P1 app 连旧库 `argument_annotator`，不依赖 db 在目标库保留旧表/兼容视图；db `schema_v2.sql`（27 表 + 种子 `#1` v1.2）与 kernel `db` 约定 |
| P2 四阶段状态机与服务层 | ① task：`WorkflowPort.apply` + 15 DocEvent + 9 态/11 态投影、`WorkflowPort.resetToDraft`；`TaskDocumentQueryPort`、`TaskAccessPort`（`resolveTaskDocumentId` + `check`，含 `taskStatus`）、`AssignmentPolicy`、`DocumentService`、成员接口 `PUT …/members`、任务容器端点（§2.2(a)/(b)）、`GET /tasks/:taskId/labels`（经 `GuideQueryPort`）；② guide：`GuideService` 4 方法 + `GuideQueryPort`、`GET /guides`、`GET /guides/:versionId`、`GET /labels` 切 `GuideQueryPort`、`POST/DELETE /labels` 410；③ annotation：命题/关系版本 current/finalize/submit、`AnnotationRepo` 族、`AnnotationResultPort` 骨架、`PUT …/annotation-diagram`、新 `GET …/review`；④ adjudication：`api→service→repo` 拆分、命题裁定 workspace/draft/submit（形成唯一命题集，§2.4）、`reopen-personal-finalization`；旧裁定路由 410 + `replacementEndpoints`；⑤ 旧任务级分配接口 410、旧任务 reset 收紧（迁入 task 模块、`WorkflowPort.resetToDraft`）、旧 annotations **写路径** 410（`GONE_USE_VERSIONED_ANNOTATION_API`）；**旧 annotations 读路径与 `POST /exports` 不 410，继续供 P2 旧页使用**；⑥ 装配收口：`server/container.js`、`server/app.js` `createApp` 工厂与 kernel trace/404/500 挂载、旧 `audit_logs` 读写/`admin.js`/`users.js` deactivate 改造；**`DB_NAME` 切 `argument_annotator_v2` 与本项模块路由切换/审计改造同部署窗口（P2 入口）** | F1（RID-F1-01～12，UC-01/02，BR-01～04）；F2（RID-F2-01～17，UC-03/03.1/05，BR-08～20/50）；F3（RID-F3-01～17，UC-06～09）；UC-11 前置；TC-UC11-10（命题裁定主链）、TC-UC12-01/07a/07b/08/14a/14b/15（状态与权限守卫） | 依赖 db-migration `schema_v2.sql`（27 表 + 种子）+ 夹具 A/A′/B（`database/fixtures/`，固定 id）与 `checks_p2.sql`；依赖 kernel `withTransaction`/`IdempotencyStore`/`PermissionService`+`TaskAccessPort`/`AuditService`/`domain/*`/`http/errors`（含第 60 码）；前端同步切换新接口（T8/T9/T10/T13/T14/T19 清零后按 §2.3 启用对应 410）；§2.2 路径/DTO 已冻结 |
| P3 裁定硬校验、权限、快照与导出 | ① task：`TaskAccessPort`/`AssignmentPolicy` 全量接入、`TaskMemberRepo` 硬删除 + 审计；② adjudication：`getRelationWorkspace`/`saveRelationDecisions`/`submitRelationAdjudication` 全套（`PendingBlockChecker`、`validateItems`、F4 硬校验、`commitUniqueRelationSet`、`DiagramConsistencyChecker`、`buildFinalSnapshotSource`、`SnapshotService.freeze`、`IdempotencyStore`、`AuditService`）、`revisePropositionSet` + `RESOLVE_RELABEL` 清零、`saveWorkbenchDiagram`、`ExpertReferralService`；③ export：`ExportService.export/listExports/download`（只读快照、任务级、幂等、`CONFLICT_EXPORT_TASK_NOT_READY`）、`ResultQueryService.getFinalResult`（`RESULT_VIEW`）、启用旧 `POST /exports` 410（与 T11 新导出端点同批）；④ 移除 `app.js` 静态 `/exports` 与 `utils/finalVersion.js`，清理 `utils/response.js` 引用后删除；⑤ 全路由接 `PermissionService` 与 `kernel/http` 统一信封/错误码（保留路由 P3 切信封；`/health` 切新形；admin 403 `FORBIDDEN_NOT_GUIDE_ADMIN`）；⑥ **启用旧 annotations 读路径 410（`GET annotations/final/review`，P3 读路径批）**；⑦ 联动 db `grants/app_account_grants.sql` 切换应用账号 `laas_app`（`audit_logs`/`export_snapshots`/`exports` 仅 `SELECT,INSERT`；`exports` 无 UPDATE 需求已确认） | F4（RID-F4-01～14，UC-10～13，BR-44～60/81～84）；F5（RID-F5-01～12，UC-14/15，BR-61～68）；F3 相关（RID-F3-14/15）；TC-UC12-01～17 全部、TC-UC11-10、TC-UC14-12/13、TC-UC09-01 | 依赖 kernel `PermissionService`、`AuditService`、`SnapshotService`、`IdempotencyStore`、`domain/relation`、`domain/diagram`、`domain/proposition`、`domain/granularity`；依赖 db `export_snapshots/idempotency_records/adjudications/adjudication_items/expert_referrals`、C 类夹具 `database/fixtures/c_tc_uc12_*.sql`、`app_account_grants.sql`；下载权限已裁决（仅账号级导出资格） |
| P4 教学支持（**已完成，T13**，见 §10） | ① `server/modules/teaching/`：练习设计/标准答案版本/发布下架归档/临时副本、学生作答（复用共享 domain 规则与 `AnnotationQueryPort` 只读去标识）、机器差异只列不判、教师复评双轨、四维统计、10% 差异度提示、CSV/PDF 导出、针对性练习；② 仅写 `teaching_*` 独立表（15 张），加 teacher/student 与 `class_id` 校验；③ 旧 `teaching_practices` 归档 legacy 只读；旧 `GET/POST /teaching/practice` 已下线为 **404**（旧路由删除） | F6（RID-F6-01～20，UC-16～18，BR-69～80） | 依赖 db-migration P4 `teaching_schema.sql`（已交付 15 表）；§2.2(g) 已冻结；依赖 kernel `domain/granularity` 与 `domain/*`；依赖外部班级数据只读（`teaching_classes`/`teaching_class_members` 镜像）；裁剪口径见 §2.2(g)/§10.4 |

### 4.1 测试库与切库时序（已裁决，2026-12-28）

- 目标库 `argument_annotator_v2`；唯一 DDL `database/schema_v2.sql`（默认 27 表；启用 `database/schema_v2_optional_cache.sql` 为 28 表，P4 才用）；种子写入 `schema_v2.sql` 末段（admin `#1` `['admin','creator']` `can_export=0`、指南 `#1` v1.2 PUBLISHED、关系类型 1–5、要素类型 1–12 含 `SM-C`）；旧表仅 `*_legacy`，backend 不读。
- 测试库统一 **`argument_annotator_v2_test`**（db `TEST_DB_NAME` 默认、qa `TEST_DB_NAME` 默认同名）；库名必须以 `_test` 结尾且不得等于 `argument_annotator`/`argument_annotator_v2`；qa 在 require `server/app.js` 前注入 `process.env.DB_NAME=TEST_DB_NAME` 与 `JWT_SECRET`；backend/qa 不连旧库与非 `_test` 库（除 P1 运行期按裁决仍连旧库 `argument_annotator` 供旧页面只读）。
- **切库时序**：P1 运行期 app 连旧库 `argument_annotator`（旧页面只读/可运行，旧库不写入/不删表）；`DB_NAME` 切 `argument_annotator_v2` **不得先于 backend P2 模块路由切换与旧 `audit_logs`/deactivate/reset 改造**（db 目标库无旧结构/兼容视图，否则旧路由 500）；建议 P2 入口与 db `checks_p2.sql` 同一里程碑联合验证；P3 联调 db `app_account_grants.sql` + C 类夹具并切应用账号 `laas_app`。
- `database/fixtures/` 归 db 唯一所有：`00_seed_base.sql`（夹具用户 `#8` creator `can_export=1`、`#11/#12` annotator、`#21/#99` adjudicator，口令明文 `test123456`）、`a.sql`（`tasks #88`、`task_documents #42`、`members`、`annotation_versions #30/#31/#32`、`unique_proposition_sets #3`、`unique_propositions #101..#105`、`relations #301–#303`）、`a_prime.sql`（+ `adjudications #55`、`doc_state='RELATION_ADJUDICATING'`、`documents #2`/`propositions #1002`）、`b.sql`（+ `diagram_layouts(ADJUDICATION_DRAFT,#55)`）、`c_base.sql`（`tasks #87/#89`、`expert_referrals #71–#74`、脏数据组合）；qa 不重复维护夹具数据；backend 自检与 qa HTTP 测试复用上述固定 id 与账号。

## 5. 交付物与验收标准

### 5.1 本模块交付物
- `server/modules/<6 模块>/{api,service,repo,index}.js`（repo 承载本模块 SQL；service 返回 `ServiceResult<T>`；index 暴露表 6-4 端口，跨模块只注入对方 index 端口）。
- `server/container.js`（唯一装配点：`pool`、`txKernel`、`taskAccessPort`、`permissionService`、`auditService`、`snapshotService`、`requestHash`/`assertIdempotencyKey`/`assertVersion`、`send`/`ServiceResult`/`DomainError`；构造 6 模块 repo→service→port→router；`createApp({pool?, container?})` 接受测试注入）。
- `server/app.js`（`createApp` 工厂、无 `/api/v1`、无静态 `/exports`（P3 起）、kernel trace/404/500、旧路由 410 批次开关、`/my-tasks` 兼容）、`server/db.js`（1 行默认库名）、`server/.env.example`（示例）。
- `server/routes/*.js` 薄控制器/410 过渡/旧 `audit_logs` 与 deactivate 改造（只保留旧 auth/users/admin 与过渡只读；`GET /labels`、`GET /tasks/:id/labels` 只读保留）。
- 与 kernel-domain、db-migration 联调所需的最小适配（不做其内部实现）；`node --test`/可复跑 curl/脚本自检结果随阶段交付。

### 5.2 可验证端点与 TC
- 任务/文书/成员：`GET /tasks`、`GET /tasks/my`（`/my-tasks` 别名）、`GET /tasks/:taskId`、`GET /tasks/:taskId/documents/:documentId`、`POST /tasks`、`PUT /tasks/:taskId`、`POST /tasks/:taskId/submit`、`POST /tasks/:taskId/terminate`、`POST /tasks/:taskId/reset`、`PUT /tasks/:taskId/documents/:documentId/members`、`GET /tasks/:taskId/labels`。
- 指南/文档：`GET /guides`、`GET /guides/:versionId`、`POST /guides`、`POST /guides/:versionId/publish`、`PATCH /guides/:versionId/element-types/:typeId`、`POST /guides/:versionId/disable`、`GET /labels`（只读保留）；`POST /documents/parse`、`POST /documents`、`GET /documents`、`GET /documents/:documentId`、`PUT /tasks/:taskId/documents/:documentId/reason`、`POST /documents/extract-reason`。
- 标注：`GET/PUT …/proposition-versions/current`、`POST …/proposition-versions/finalize`、`GET/PUT …/relation-versions/current`、`POST …/relation-versions/submit`、`PUT …/annotation-diagram`、`GET …/review`。
- 工作台/草稿/提交/修订/图示/专家：`GET …/relation-adjudication/workspace`（只读不改状态，已裁定 200 `editable=false`）、`PUT …/draft`（首存 `baseVersion:0` 建 DRAFT version=1 并触发 E11；草稿不写幂等表）、`POST …/submit`（`Idempotency-Key` 必填；无草稿 409 `CONFLICT_DRAFT_NOT_FOUND`；成功返回 `RelationAdjudicationResultVO`）、`POST …/proposition-revisions`（仅 `RELATION_ADJUDICATING`，`baseVersion` + `baseRevisionNo`，`changeReason` ≥10 字）、`PUT …/relation-adjudication/diagram`、`POST …/expert-referrals`；命题裁定：`GET …/proposition-adjudication/workspace`、`PUT …/draft`、`POST …/submit`、`POST …/reopen-personal-finalization`。
- 导出/查阅：`POST /tasks/:taskId/exports`、`GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`、`GET /tasks/:taskId/documents/:documentId/result`。
- TC 验收基线（设计表 7-1）：P2 先过 TC-UC11-10、TC-UC12-01/07a/07b/08/14a/14b/15；P3 全量 TC-UC12-01～17（含 TC-16：`HTTP 422` + `code:422` + `bizCode='VALIDATION_ACTION_NOT_ALLOWED'` + `issues[0].itemKey`；TC-11/17 按 `ValidationIssue` 基字段）、TC-UC14-12/13；F3 的 TC-UC09-01；F6 的 UC-16～18 验收标准（用例文档，TC 编号待确认）。
- 行为验收：`audit_logs` 按 §3.4/§3.6 落 `eventType/action/result`（`event_type` 显式提供，无默认）；失败请求整体回滚且不写幂等记录；同 key 重放 200 `replayed:true` 且不新增业务行；同 key 异 hash 409；`grep "UPDATE tasks\|UPDATE task_documents"` 仅命中 task 模块 WorkflowPort 实现；api 文件 0 条 SQL；旧接口按 §2.3 分批返回 410（旧裁定接口 `data.replacementEndpoints` 10 条正确；410 不写业务审计）；新端点 404 复用 `NOT_FOUND_TASK`、写接口目标缺失 422 `VALIDATION_TARGET_UNKNOWN`；`GET /auth/me.canExport` 与 `assertCanExport` 一致；`POST /tasks/:taskId/reset` 仅删 `task_document_members`/`task_documents` 配置行；`POST /users/me/deactivate` 仅置 `status=0`；`server/app.js` require 不 listen；`/health` P1–P2 `{code:0,message:'ok',data:{ts}}` HTTP 200、P3 `{code:0,bizCode:'OK',message:'ok',data:{ts},traceId}`；保留路由 P3 前旧信封、P3 统一切新信封。

### 5.3 依赖 db-migration 的具体接口（DB-Q1～DB-Q5 已确认）
- 唯一表结构来源 `database/schema_v2.sql`（附录 B 全量 DDL，默认 **27 表**；追加 `database/schema_v2_optional_cache.sql` 为 28 表，P4 启用）；backend 不在 `server/` 内建表/改表/加列；不依赖旧 `database/schema.sql`/`reset.sql`/`_ddl_check.sql`，不读 `*_legacy` 表。表/列/约束/枚举以 `schema_v2.sql` 为唯一真源。
- 重点表/列：`documents`、`tasks`、`task_documents`、`task_document_members`、`guideline_versions`、`guideline_element_types`（`SM-C`）、`guideline_relation_types`、`annotation_versions`、`propositions`、`unique_proposition_sets`、`unique_propositions`、`proposition_mappings`、`unique_proposition_revisions`、`relations`、`relation_endpoints`、`unique_relation_sets`、`unique_relations`、`unique_relation_endpoints`、`diagram_layouts`、`adjudications`、`adjudication_items`、`expert_referrals`、`exports`、`export_snapshots`、`idempotency_records`、`audit_logs`（13 业务列，无旧 `user_id/payload`；`event_type` 无默认、无 `UNKNOWN/OTHER`；无外键）、`users.can_export`（`TINYINT(1) NOT NULL DEFAULT 0`）。
- 种子（`schema_v2.sql` 末段，唯一一份）：admin `#1`（`['admin','creator']`、`can_export=0`、明文 `123456`）、`guideline_versions #1` v1.2 PUBLISHED、关系类型 `1=S,2=A,3=J,4=M,5=I`、要素类型 `1=GF,2=GM,3=SM,4=GM-M,5=IS,6=Non,7=SF,8=GM-L,9=GM-I,10=GM-U,11=GM-O,12=SM-C`（`annotation_enabled=1` 除 5/6；IS/Non `level='non_proposition'`）。
- 生成列/唯一索引/复合外键兜底：`formed_flag`、`adjudicator_slot`、`relations.active_dedup_key`、`unique_relation_endpoints` 复合外键、`adjudications UNIQUE(task_document_id, stage, round_no)`、`export_snapshots UNIQUE(unique_relation_set_id)`、`idempotency_records UNIQUE(scope, scope_key, idem_key)`；`export_snapshots` 无 `diagram_hash` 列（`diagramHash` 进 `snapshot_json` 并作 `content_hash` 输入）。
- 夹具/授权/迁移：`database/fixtures/`（db 唯一所有，§4.1）；`database/grants/app_account_grants.sql`（P3，账号 `laas_app` 同时建 `'laas_app'@'localhost'` 与 `'laas_app'@'127.0.0.1'`，口令 `__APP_DB_PASSWORD__` 占位不入仓）；`database/migrations/`（仅迁移/对账参考，backend 不执行）；`database/README.md`（命令/固定 id/测试口令）。
- 应用账号权限（P3）：`laas_app` 对 `argument_annotator_v2.*` `SELECT,INSERT,UPDATE,DELETE`，收回 `audit_logs`/`export_snapshots`/`exports` 的 `UPDATE,DELETE`（仅 `SELECT,INSERT`；`exports` 按 BR-64 只增不改不删，backend 已确认无 UPDATE 需求，故 `exports` 收回 UPDATE/DELETE 不会触发 1142；`idempotency_records` kernel 侧只 INSERT/SELECT，不要求额外收回）；不授 DDL/GRANT/FILE/SUPER、不授旧库权限；测试库 `argument_annotator_v2_test` 不使用 `laas_app`。
- `server/db.js` 改动仅 1 行：`database: process.env.DB_NAME || 'argument_annotator_v2'`；`DB_HOST/DB_PORT/DB_USER/DB_PASSWORD`、`charset:'utf8mb4'`、`timezone:'Z'`、连接池参数不动；`server/.env.example` 示例改 `DB_NAME=argument_annotator_v2`、`DB_USER=laas_app`。
- 旧 `audit_logs` 路由改造与 db 切表同批（§3.5）；db 交付 `migrations/checks_p2.sql`（P2）、`app_account_grants.sql` + C 类夹具（P3）与 backend 同里程碑合入；backend 不改 `database/`。

### 5.4 依赖 kernel-domain 的具体接口（KD-Q1/KD-Q2 已冻结）
- `kernel/http`：`send(res, resultOrError, traceId)`、`ServiceResult.ok/fail`、`DomainError(status, bizCode, data?)`、`newTraceId()`、`BIZ_CODE_HTTP`/`httpStatusOf`（59 码 + 待补 `GONE_USE_VERSIONED_ANNOTATION_API` 第 60 码）、`traceMiddleware`/`notFoundHandler`/`errorHandler`（§2.6）。
- `kernel/tx`：`createTxKernel(pool)`、`withTransaction(fn)`、`idempotencyStore.find/save`、`assertIdempotencyKey`、`requestHash`（`cmd` 整体含 `idempotencyKey`）、`assertVersion`（§2.6）。
- `kernel/identity`：`createPermissionService({pool, taskAccessPort})`、7 方法签名与抛错策略、`ACCESS_ACTIONS`/`ACCESS_REASONS`；`TaskAccessPort` 两方法由本模块 task 实现并注入（§2.6）。
- `kernel/audit`：`createAuditService({pool})` 的 `record`/`recordDeniedOutsideTx`/`recordOutsideTx`、`AuditEvent` 13 字段、`AUDIT_EVENT_TYPES`/`AUDIT_RESULTS`（§2.6）。
- `kernel/snapshot`：`SnapshotService.freeze/loadByUniqueRelationSet/findActiveByDocument`、`SnapshotSource` 9 字段含 `frozenBy`、`SnapshotVO` 10 字段（§2.6）。
- `server/domain`：`OverlapPolicy`、`PropositionMappingPolicy.mapBySpan/recheckAfterRevision`、`CharRange`、`RelationValidator.validate(input{relations, propositions, guideline, stage, mode, options?})` 及 `computeKey/detectDuplicates/detectJmConflicts/validateNestingAndLogic/validateType`、`RelationKeyPolicy`、`DiagramConsistencyChecker.check/deriveRoles`、`computePropositionGranularity`/`computeRelationStructureGranularity`；CommonJS JS + JSDoc（不建 `.ts`）。
- `kernel/files`、`kernel/notify` 本期不实现；文档解析沿用现有 `unpdf/mammoth/multer`。

## 6. 契约缺口 / 不一致项与风险

### 6.1 已裁决/已确认（2026-12-28，不再待确认）

| 编号 | 议题 | 裁决（2026-12-28）与落点 |
| --- | --- | --- |
| G-01 | 未注册的 HTTP 契约（任务 CRUD/E01/E14、`…/members`、`…/review`、guide 只读 GET、`importDocument`/`correctReason` 路径、P4 教学端点与 DTO） | **已裁决（B1，按 backend 默认清单冻结）**：全部端点/路径/DTO/错误码见 §2.2（BE-Q1）；教学 P4 按 RID 最小集细化（§2.2(g)）；旧 `GET /tasks/:id/labels` 保留只读不 410 |
| G-02 | 旧 annotations 410 的 bizCode 未命名 | **已裁决（B2）**：新增 `GONE_USE_VERSIONED_ANNOTATION_API`（HTTP 410，第 60 码，待 kernel 补登记 `BIZ_CODE_HTTP` 与 `http.test.js`）；旧 annotations **写路径 P2 批、读路径 P3 批**；`POST /exports` 归 P3 与 T11 新导出同批；完整清单见 §2.3 |
| G-03 | 指南版本号 v1.1 vs v1.2 | **已裁决（B3）**：统一 v1.2（`guideline_versions #1` PUBLISHED；TBD-01 关闭）；导出 `guideline_version` 文本快照取实际版本号 |
| G-04 | U-R3-01/02/03 默认口径与 10% 差异度参数 | **已裁决（冻结默认）**：每文书恰 1 名裁定人；`PENDING_REMAP` 不阻断（warnings）、`PENDING_RELABEL`/`PENDING_TIE` 阻断 409；裁定中可修订唯一命题集（`changeReason≥10`、`RESOLVE_RELABEL` 清零）；空关系显式声明 + 理由 ≥10 字；关系状态含 `REJECTED`；差异度默认权重 `0.4/0.3/0.3`、阈值 `10`、θ=`0.5`、`g1`、`blocking:false`，只提示不阻断/不预选 |
| G-05 | 下载/成员权限口径（`can_export=1` 或任务创建者；成员只读下载是否开放） | **已裁决（B4 + kernel KD-Q1）**：下载与导出仅账号级导出资格（`users.can_export=1` 或 `users.roles` 含 `creator`；"任务创建者"按角色 `creator` 解释；admin 不额外豁免，admin 无 `creator` 且 `can_export=0` 时导出/下载被拒）；403 `FORBIDDEN_CANNOT_EXPORT`；任务成员只读下载不开放；成功下载审计 `RESULT_VIEW`；`/auth/me.canExport` 同口径（§2.1、§2.2(h)） |
| G-06 | 保留接口错误信封切换时点 | **已裁决（B2）**：保留路由（`auth/users/admin`、`GET /labels`、`GET /tasks/:id/labels`、`/health`）**P3** 切统一信封；P1–P2 旧 `{code,message,data}`（失败 `fail()` 默认 HTTP 200 + `code:1`），`canExport` 可先追加；未知路由 404/500 自 P2 走 kernel/http；前端以 `code===0` 判成功；admin/指南写 P3 统一 403 `FORBIDDEN_NOT_GUIDE_ADMIN` |
| G-07 | 用户注销/任务 reset 的删除语义 | **已裁决（B5）**：deactivate 仅 `users.status=0`（不物理删任何数据、不改 username；管理员不可注销 422 `VALIDATION_ACTION_NOT_ALLOWED`；审计 `MEMBER_PERMISSION`）；reset 仅 `DRAFT`/`PENDING_ANNOTATION` 且无 FROZEN/SUBMITTED/裁定/导出快照数据，否则 409，只删 `task_document_members`/`task_documents` 配置行、状态回 DRAFT 经 `WorkflowPort.resetToDraft`（不新增 DocEvent）、审计 `MEMBER_PERMISSION/task.reset`；不可逆终止用 `terminate`（E14） |
| G-08 | 成员改派后草稿归属 | **已裁决（B5）**：硬删除成员行 + 级联删除其本文书 DRAFT 个人版本（含 propositions/relations/relation_endpoints/对应 diagram_layouts）；拥有 FROZEN/SUBMITTED 数据成员不可移除/改派（409 `CONFLICT_OWNER_LOCKED`）；审计 `member.update` |
| G-09 | 任务创建 DRAFT 初始态写入 | **已裁决（B5）**：`INSERT tasks(status='DRAFT')` 是 WorkflowPort 唯一状态写入口的显式例外（仅 INSERT）；其余状态写入只经 `WorkflowPort.apply`/`resetToDraft` |
| G-10 | P4 教学表结构与 BC 边界 | **已裁决（默认，P4 细化）**：`teaching_*` 独立表（db P4 `teaching_schema.sql`），旧 `teaching_practices` 归档 legacy；仅依赖 `guide/annotation` 只读端口与 `domain/*`；端点最小集见 §2.2(g)，字段/bizCode P4 冻结 |
| G-11 | `taskId+documentId → taskDocumentId` 解析责任 | **已裁决（kernel KD-Q1 §1.3）**：`TaskAccessPort.resolveTaskDocumentId(taskId, documentId) → number\|null`（null → 404 `NOT_FOUND_TASK_DOCUMENT`）与 `check(userId, taskDocumentId, action) → AccessDecision`（含 `taskStatus`）；无 `isTaskCreator`；由 task 模块实现并经 `server/container.js` 注入 |

补充已裁决口径（同批）：账号级 `assertCanManageTask/assertCanCreateTask` 允许 `roles` 含 `creator`/`admin`（不按 `tasks.created_by` 逐任务归属）；`assertCanExport` 按 `can_export=1` 或 `roles` 含 `creator`；新端点 404 复用 `NOT_FOUND_TASK`、写接口目标缺失 422 `VALIDATION_TARGET_UNKNOWN`（不新增 404 码）；`requestHash` 按伪代码 6-1（`cmd` 含 `idempotencyKey`）；`/health` P3 切新形。

### 6.2 风险
- **R-01 前端并行联调与 410 批次**：旧写接口 P2 批（T8/T10、T9/T14、T13、T8 优先/T19）、读路径与 `POST /exports` P3 批；handler 先就绪但不提前启用，按前端清零确认逐批切换（§2.3）；若 frontend-dev 未同步切新接口，页面会报 410/不可用；每批切换前跑旧路径回归并支持开关回退。
- **R-01a `GONE_USE_VERSIONED_ANNOTATION_API` 第 60 码未入 kernel 59 码表**：旧 annotations 410 批在 kernel 补登记 `errors.js`（与 `http.test.js`）前不可启用（handler 无法构造合法 `ServiceResult`/`DomainError`）；已列为本轮唯一 kernel 补口（§2.6），需 lead/kernel 优先补齐。
- **R-02 依赖未就绪/漂移**：本模块 P2/P3 强依赖 db `schema_v2.sql` 与 kernel tx/identity/audit/snapshot/http/domain；任一签名漂移会导致大面积返工。以 §2.6/§5.3/§5.4 与 kernel KD-Q1/KD-Q2 冻结契约为准，先做接口桩/内存 fake 测试；发现变更当日回报。
- **R-03 规则分叉**：F3 与 F4、教学必须共用 domain 纯函数（BR-23/39/56/82/87）；若在 service 内复制校验，会出现"同非法关系 F3 warning / F4 422"不一致（TC-UC12-13、TC-UC09-01 暴露）。
- **R-04 状态绕过与旧 SQL 残留**：历史路由直接 `UPDATE tasks` 的残留（`tasks.js:546/633/743/836`、`annotations.js:250`、`adjudications.js:125`、`documents.js:64`、`users.js:139-205`）必须在 P2 清除（`routes/tasks.js:446` reset 旧实现随 T6 删除），并用 grep/lint 守卫；否则任务投影与文书态不一致。
- **R-05 迁移旧数据只读**：旧 `final` 任务不可续裁/重开（Q-04/BR-68），旧裁定 `decisions_json` 无理由条目不能伪造进 `adjudication_items`；本模块不得为旧数据提供写入口；legacy 识别用 `export_snapshots.snapshot_json->>'$.legacy'=true` 或 `adjudications.legacy_decisions_json IS NOT NULL`。
- **R-06 设计稿小口径残余**：`buildFinalSnapshotSource(tx, ctx)` 的 `ctx` 字段仅见伪代码对象字面量（设计伪代码 6-1），表 6-4 未单列字段表；实现按表 6-8、伪代码 6-1、KD-Q1 §1.5（`SnapshotSource` 9 字段含 `frozenBy`）为准并回报；`diagramHash` 进 `snapshot_json` 并作 `content_hash` 输入。
- **R-07 性能与锁**：工作台/提交均在事务内 `SELECT … FOR UPDATE task_documents`，多文书并发导出/裁定可能串行化；按设计仅锁单文书行，避免跨文书长事务。
- **R-08 `DB_NAME` 切库时序**：db 目标库无旧 `tasks/labels/task_assignees/audit_logs` 旧列等结构；旧路由在 v2 上会 500（`admin.js` 审计写/查、`users.js` deactivate、`tasks.js` reset 等）。`DB_NAME` 切 `argument_annotator_v2` 必须与 backend P2 模块路由切换、§3.5 改造同批，且不早于 P2；P1 运行期仍连旧库 `argument_annotator`（只读）。建议 lead 在 P2 入口组织"db `schema_v2.sql` + backend 路由/审计改造"联合验证，qa 在 `argument_annotator_v2_test` 复核列与只增约束。
- **R-09 测试库/凭据**：qa 在 require `server/app.js` 前注入 `DB_NAME=TEST_DB_NAME`（=`argument_annotator_v2_test`）与 `JWT_SECRET`；后端/qa 不连旧库 `argument_annotator`（P1 运行期除外）与非 `_test` 库；测试库凭据缺失时按 qa QA-Q3⑥ 暂停并记 GAPS，不用 skip 充通过。

## 7. 明确不做的事
- 不改 `database/`、`frontend/`、`server/domain/`、`server/kernel/`、`docs/`（本 spec 与本角色 plan 除外）；不执行任何 git 命令；不写入/删表旧库 `argument_annotator`。
- 不实现公共内核（权限、审计、快照、幂等、事务、HTTP 信封/错误码映射）与共享领域规则本体；只调用；`kernel/files`、`kernel/notify` 本期不实现。
- 不做旧接口兼容适配器/双写（ADR-08 选 C：直接 410 + 列替代端点；仅保留 `GET /labels`、`GET /tasks/:id/labels` 只读、`POST /documents/parse`/`extract-reason` 改造保留、旧页读路径至 P3 清零）；不保留 `/api/v1`；不迁 Spring Boot；不拆微服务。
- 不做自动差异判定/自动选优/评分（BR-44 人工比对，系统只并排展示）；不建专家账号（专家线下，无角色/账号）；不做班级管理/统一身份认证/短信邮件通知（范围外）；不做生产数据与教学数据回流。
- 不物理删除结果集/历史数据（`unique_*` 旧集仅 SUPERSEDED 保留；旧 `final` 任务只读）；不伪造迁移期旧裁定条目与理由；不新增 `DELETE /tasks/:taskId`；不新增 `DELETE /exports`（BR-64 只增不改不删）。
- 不做 P4 之外的前端重构、部署脚本与迁移脚本编写（分别归 frontend-dev、主 Agent/db-migration）。

## 8. P2 实现说明与契约缺口回报（backend-modules，2026-12-31）

> 本节记录 P2（T15/T3/T4/T5/T6/T7/T8/T9/T10-P2 边界）落地时对**冻结契约的 additive 补充**、
> 依赖倒置实现方式与仍待确认项；均**未修改**任何已冻结 DTO/路径/bizCode，也未改 kernel/domain/db/frontend。

### 8.1 additive 端口方法（不改变表 6-4 已冻结方法签名）

| 端口 | 新增方法 | 原因 | 消费方 |
| --- | --- | --- | --- |
| `TaskDocumentQueryPort` | `getDocumentContext(conn, taskId, documentId)` | 命题/关系校验需 `documents.source_text` + `reason_start/reason_end/text_length_utf16`；`documents` 归 task，annotation/adjudication 不得直读 | annotation（T7/T8）、adjudication（T9/T10） |
| `AnnotationQueryPort`（内部只读扩展） | `listSubmittedVersionIds` / `listLatestVersionStatuses` / `hasAnnotatorVersion` / `listLockedVersionIds` / `deleteDraftVersions` | task 的 E03/E10 守卫、`TaskAccessPort.check` 独立性、成员改派级联清理都需要 `annotation_versions` 数据（该表归 annotation） | task（经 container 懒加载代理注入，非跨模块 import） |
| `AnnotationResultPort` | `reopenPersonalPropositionVersion(tx, {taskDocumentId, annotatorId, roundNo})` | E05「重开个人定版」需把旧 FROZEN 命题版置 SUPERSEDED 并新建 DRAFT 版；`annotation_versions` 归 annotation，adjudication 不得直写 | adjudication（T9 `reopenPersonalFinalization`） |

### 8.2 依赖倒置与守卫实现（无跨模块 import、无越权写）

- `server/container.js` 以**懒加载代理**把 annotation 只读查询注入 task（`annotationVersionQuery` /
  `taskDocumentQueryBridge`），task 不 require annotation 模块（DAG 保持）。
- E14 / `reset` 守卫需统计「FROZEN/SUBMITTED 版本、裁定行、导出/快照数据」：新增
  `server/modules/task/repo/taskGuardRepo.js`（**仅 `SELECT COUNT(*)`**，无写操作），
  因 adjudication 按设计不提供跨模块端口、export 只读端口在 P3 才落地；后续如 lead/kernel
  提供统一端口可整体替换本文件。
- 状态列赋值 SQL 唯一位置：`server/modules/task/repo/workflowRepo.js`（由 `WorkflowPort` 独占调用；
  文件名符合 eslint 豁免约定 `server/modules/task/**/workflow*.js`）。全仓库其余位置无
  `UPDATE tasks/task_documents ... status|doc_state` 赋值。

### 8.3 过渡期实现约定（P3 清理）

- **410 批次开关**：`LEGACY_410_BATCHES`（逗号分隔，默认**空 = 全部未启用**，旧页面继续走旧实现）。
  清单与替代端点见 `server/routes/legacy410.js`（14 行与 §2.3 逐行一致，`POST /tasks/:id/adjudicate`
  的 `replacementEndpoints` 为 10 条）。P2 写批（`task-assign` / `annotations-write` / `adjudicate` /
  `labels`）待 frontend-dev 清零通知或 lead 指定后启用；P3 批（`exports` / `annotations-read`）不早于 P3。
- **保留路由审计/注销改造**（`routes/admin.js`、`routes/users.js`）：新列写入/查询优先；若 `audit_logs`
  仍是旧列（`DB_NAME` 尚未切 v2 的窗口）捕获 `ER_BAD_FIELD_ERROR(1054)` 回退旧列实现，切库完成后删除。
  保留路由在 P3 前维持旧 `{code,message,data}` 信封，失败响应附加 `bizCode`（additive）。
- **`/health`**：P1–P2 旧形 `{code:0,message:'ok',data:{ts}}`；`/exports` 静态目录由
  `LEGACY_STATIC_EXPORTS`（默认开）控制，P3 与 `POST /exports` 410 同批移除。
- **`require.main === module`**：`require('./server/app')` 不 listen；`module.exports = app` 且
  `module.exports.createApp = createApp`。

### 8.4 P2 边界内未完成 / 留待 P3（T10 收尾、T11、T12）

- `export` 模块（`ExportService.export/listExports/download`、`ResultQueryService.getFinalResult`、
  `GET /tasks/:taskId/documents/:documentId/result`、`GET /tasks/:taskId/exports`）仍为骨架（T11/P3）。
- 关系裁定 F4 的**图示/角色硬校验**：`buildFinalSnapshotSource` 已调 `DiagramConsistencyChecker.check(stage:'F4')`
  并写入 `snapshot_json`，但「校验失败即 422 阻断」的判定与 `data = DiagramCheckReport` 形状待 T10 收尾（P3）补齐。
- `applyRelationRemediation` 目前只做 targetKey 归类（未更新 `relations.status/dedup_key`）；
  `reviseUniquePropositionSet` 只切集与写修订行（`affectedRelationIds` / `dedupKeyChanges` /
  `PENDING_RELABEL` 计数留空）；`getRelationWorkspace` 的 `granularityHint` 未计算（`includeGranularityHint` 仅回显）。
- `ExpertReferralService` 已实现 CREATE/BACKFILL/WITHDRAW 与 `EXPERT_BACKFILL` 审计，
  但「超时只置 SUSPENDED」的定时/惰性判定与 `CONFLICT_EXPERT_REFERRAL_DISABLED`（任务开关）待 P3 补。

### 8.5 验证命令与结果（P2 自检）

- 四阶段主链（E01→E02/E03→E04/E07→E09/E10→E11/E12）端到端自检通过：任务态 `DRAFT → PENDING_ANNOTATION →
  ANNOTATING → PENDING_PROPOSITION_ADJUDICATION → RELATION_ANNOTATING → PENDING_RELATION_ADJUDICATION → ADJUDICATED`，
  `audit_logs` 落 `MEMBER_PERMISSION/PROPOSITION_FINALIZE/PROPOSITION_ADJUDICATION/RELATION_ADJUDICATION/ACCESS_DENIED`，
  `idempotency_records` 落 5 类提交 scope。
- 错误分支自检：422 `VALIDATION_NOT_VERBATIM`、422 `VALIDATION_ACTION_NOT_ALLOWED`（AUTO_PASS 带 reason，
  含 `action`/`reason` 扩展键）、403 `FORBIDDEN_INDEPENDENCE`、403 `FORBIDDEN_NOT_MEMBER` /
  `FORBIDDEN_NOT_ADJUDICATOR`、409 `CONFLICT_DOCUMENT_HASH_EXISTS` / `CONFLICT_VERSION_STALE` /
  `CONFLICT_GUIDELINE_VERSION_EXISTS`、404 `NOT_FOUND_TASK` / `NOT_FOUND_TASK_DOCUMENT`。
- 静态门：`eslint server` 0 error；`depcruise server` 仅 1 条既有 info（`server/domain/types.js` orphan）；
  `node --test tests/unit`（kernel/domain）146 通过。

### 8.6 P2 缺陷修复与口径回写（2026-12-31，backend-modules，按 lead 裁决与 `tests/GAPS.md`）

| GAP | 受影响 TC/UC | 修复 |
| --- | --- | --- |
| GAP-021 | TC-UC12-03/15、L2 幂等 3 项 | `annotation/repo.insertUniqueRelationEndpoint` 改按 DDL 实际列写入：`unique_relation_id, unique_relation_set_id, baseline_prop_set_id(=uniquePropositionSetId), ordinal, endpoint_role, endpoint_type(UNIQUE_PROPOSITION/UNIQUE_RELATION), unique_proposition_id, child_unique_relation_id`；去掉不存在的 `guideline_version_id`；`commitUniqueRelationSet` 传 `baselinePropSetId` 与 DDL 枚举值。关系裁定提交不再 500 |
| GAP-022 | TC-UC12-01 | 关系侧 `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED` 全部带 `data:{taskDocumentId, requiredUseCase:'UC-11'}`（adjudication workspace/draft/submit 3 处 + annotation 关系草稿/提交/修订 3 处） |
| GAP-016③ | TC-UC12-07a/07b/08 | `TaskAccessPort.check` 裁定类 action 优先级改为 `NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR`（见 §2.6）；独立性判定经 `taskMemberRepo.findUserAuth` 只读 `users.roles` 判断是否以裁定人身份触发；`#31`（C 基线 ANNOTATOR 成员 + roles 含 adjudicator + 历史版本）返回 `403 FORBIDDEN_INDEPENDENCE {reason:'INDEPENDENCE', conflictRole:'ANNOTATOR'}`；`#31`（A′ 非成员）仍 `FORBIDDEN_NOT_MEMBER`；`#12`（roles 无 adjudicator）仍 `FORBIDDEN_NOT_ADJUDICATOR`。kernel 侧 reason→bizCode 映射不变 |
| GAP-019 | L2 E01 审计 2 项 | `POST /tasks/:taskId/submit` 的 `DomainError` 仅在 401/403 写 `ACCESS_DENIED / access.denied / DENIED`；409/422 不写任何业务审计（不再写 `MEMBER_PERMISSION/task.submit`） |
| GAP-023 | TC-UC12-02/03/09 | `commitUniqueRelationSet` 对 `ADOPT`/`AUTO_PASS` 未带 `valueJson.relation` 的条目，按 `targetKey`（关系 `dedupKey`）+ `adoptedVersionId`（缺省首个候选）从 `basedOnVersionIds` 的关系版本解析终态关系（命题端点取唯一命题 `propCode`，嵌套子关系按目标键重绑到本次 `relCode`），再走 F4 校验/唯一关系集落库；带 `valueJson.relation` 的现有路径保持不变 |
| GAP-020 | L2 `GUIDELINE/guideline.import` | `POST /guides` 冻结 `parsed.versionNo` 必填（§2.2(c) 已回写）；实现与 JSDoc 一致 |
| GAP-017 | 410 契约 | 代码默认 `LEGACY_410_BATCHES` 保持空（可回退/测试）；`server/.env.example` 写入 P2 运行建议值 `LEGACY_410_BATCHES=task-assign,annotations-write,adjudicate,labels` 并注释；P3 读/导出批保持未启用 |
| frontend §7.5 | 联调确认 | ① `PropositionVersionDTO` 已含 `baseVersion`（= `annotation_versions.version`，乐观锁口径）；`versionNo` 是版本号（`annotation_versions.version_no`，草稿多次保存不递增），**前端应以 `baseVersion` 作为写入/定版的 `baseVersion`**（frontend `stores/annotation.js` 现取 `versionNo`，首次保存后第二次写入将 409，待 frontend-dev 改 1 行）；② `GET/PUT …/relation-versions/current` 已返回 `propositions`（当前唯一命题集端点候选，`ref` 取 `propCode`）且 `relations` 为 `RelationGraph[]`（`{relCode, typeCode, endpoints:[{kind:'PROPOSITION'|'RELATION', ref}]}`）；③ workspace `columns[]` 已补 `versionId`、`versionNo`、`status` 与 `annotatorId`（`annotatorName` 暂为 `null`，前端按 `'标注人 N'` 降级）；④ `/users` 形态未改（P3 再评估）；⑤ `GET /guides`、`GET /guides/:versionId`、`GET /tasks/:taskId/labels` 均可用；⑥ 410 批次按 §8.3（`LEGACY_410_BATCHES` 默认空，`.env.example` 给 P2 建议值） |

## 9. P3 实现说明（T10 收尾 / T11 导出 / T12 收尾 / T15 P3，2026-12-31，backend-modules）

> 本节记录 P3 落地内容、additive 端口方法、对旧契约的预期行为变化与验证结果；未改 kernel/domain/db/frontend/tests。

### 9.1 T10 关系裁定收尾（adjudication + annotation 结果端口）

- **F4 图示/角色硬校验**：`submitRelationAdjudication` 在 `commitUniqueRelationSet` 后调用新增 additive 端口方法
  `AnnotationResultPort.validateRelationSetDiagram(tx, {uniqueRelationSetId, uniquePropositionSetId, adjudicationId,
  declareNoRelation, noRelationReason})`；`DiagramConsistencyChecker.check(stage:'F4')` 失败 →
  `DomainError(422, report.bizCode, report)`（`data = DiagramCheckReport` 14 字段，`bizCode` 优先级
  `VALIDATION_EMPTY_RELATION_NOT_DECLARED` > `VALIDATION_ROLE_GRAPH_INVALID` > `VALIDATION_DIAGRAM_INCONSISTENT`），事务回滚。
  空关系未声明不再在 S7 提前抛 `data.issues`，统一走 S9（TC-UC12-05a 期望 `data = DiagramCheckReport`）；
  `declareNoRelation=true` 且理由去空白 <10 字仍返回 422 `VALIDATION_REASON_TOO_SHORT`（`data.issues`）。
- **布局归一（service 侧适配，不改 domain 规则）**：`normalizeLayoutForCheck` 把持久化 `layout_json` 归一为
  `DiagramLayoutDTO`（节点 `id→key`；剔除终态不存在的关系节点如被 REJECT 的 `r*`；边统一为 `关系节点→端点`），
  与 `diagram_layouts(ADJUDICATION_DRAFT,#55)` 的种子形态（节点 `id`、无向边）兼容。
  `buildFinalSnapshotSource` 修正终态关系端点映射（命题端点 `ref=propCode`、嵌套端点 `ref=子关系 relCode`），
  并把终态布局 upsert 到 `diagram_layouts(owner_type='UNIQUE_RELATION_SET', owner_id=uniqueRelationSetId)`（`rendered_json` 存
  `{consistent, propositionNodeCount, relationNodeCount, edgeCount, isolated, failedChecks, checks}`、`diagram_hash`）。
- **`applyRelationRemediation`**（annotation ResultPort）：按 `targetKey`（个人 `relations.dedup_key`）定位本轮已提交关系版本，
  更新个人 `relations.status / status_reason / dedup_key`（`RESOLVE_RELABEL`/`ADOPT`/`AUTO_PASS`/`EXPERT_RESOLVED` → `ACTIVE`；
  `REJECT` → `REJECTED`）；`valueJson.relation` 提供 `typeCode+endpoints` 时经 `RelationValidator.computeKey` 重算 `dedup_key`。
  `saveRelationDecisions` 传入 `roundNo`。
- **`reviseUniquePropositionSet`**（annotation ResultPort）：修订/移除唯一命题后，把直接引用被变更 `unique_proposition_id` 的
  本轮提交个人关系置 `PENDING_RELABEL`（`status_reason='UNIQUE_PROPOSITION_REVISED'`），返回
  `affectedRelationIds` / `affectedTargetKeys` / `pending{PENDING_RELABEL, PENDING_TIE}` / `dedupKeyChanges`（`propCode` 不变 → `[]`）。
- **`granularityHint`**：`GET …/proposition-adjudication/workspace?includeGranularityHint=true` 与
  `GET …/relation-adjudication/workspace?includeGranularityHint=true` 分别调用
  `domain.granularity.computePropositionGranularity` / `computeRelationStructureGranularity`，响应新增
  `granularityHint` 字段（`blocking:false`，仅提示；未请求/无版本时为 `null`）。
- **`ExpertReferralService`**：新增任务专家开关判定（经 additive `TaskDocumentQueryPort.getTask`；`expert_referral_enabled≠1`
  → 409 `CONFLICT_EXPERT_REFERRAL_DISABLED`，不写任何数据）；提交关系裁定前惰性把超时 `PENDING` 置 `SUSPENDED`
  （`suspendOverdueReferrals`，不自动流转）；`PendingBlockChecker` 归并同 `(kind,targetKey)` 的待重标项（`relationIds[]` 聚合，
  含多版本）并把 `SUSPENDED` 专家争议纳入阻断（`kind='PENDING_EXPERT'`, `status` 保留 PENDING/SUSPENDED）；
  `CONFLICT_PENDING_ITEMS` 的 `data` 增加 `warnings`（`PENDING_REMAP`）；`CREATE`/`BACKFILL` 写
  `adjudication_items(EXPERT_REF / EXPERT_RESOLVED)`（`adjudicationItemRepo.upsertReferralItem`，唯一键命中即更新动作）；
  `validateItems` 接受 `EXPERT_REF`/`EXPERT_RESOLVED` 关系条目，`commitUniqueRelationSet` 把 `EXPERT_RESOLVED` 按 `ADOPT` 语义解析终态关系。

### 9.2 T11 导出与结果查阅（export）

- `ExportService.export/listExports/download`、`ResultQueryService.getFinalResult`、`ExportRepo`（仅 INSERT/SELECT，符合
  `laas_app` 对 `exports` 的 `SELECT,INSERT` 授权）；端点 `POST/GET /tasks/:taskId/exports`、
  `GET /exports/:exportId/download`（受控下载，成功后 api 层 `res.sendFile` 流式回写并写 `RESULT_VIEW/export.download` 审计）、
  `GET /tasks/:taskId/documents/:documentId/result`（`RESULT_VIEW/result.view`，`recordOutsideTx`）。
- 导出只读 `export_snapshots`（`SnapshotService.findActiveByDocument`）、`TaskDocumentQueryPort.getTask/listTaskDocuments`（additive）；
  任务级导出写 `exports(task_document_id=NULL, snapshot_id=NULL, manifest_json={snapshot_ids[], hashes{}}, guideline_version_id, guideline_version 文本)`；
  部分文书未裁定或无快照 → 409 `CONFLICT_EXPORT_TASK_NOT_READY` `data:{taskId, notReadyDocumentIds:[taskDocumentId…]}`；
  `TASK_EXPORTED`（E13）逐文书迁移；重复导出（新 key）新增记录且 `replayed:true`（复用快照）；同 key 同 hash 重放原记录 `replayed:true`；
  导出/下载仅账号级 `assertCanExport`（403 `FORBIDDEN_CANNOT_EXPORT`）；不接受客户端 `positions`。
- `server/app.js` 移除 `/exports` 静态目录托管（`LEGACY_STATIC_EXPORTS` 变量随静态目录一起删除）。
- `server/.env.example` 更新为 **P3 建议值** `LEGACY_410_BATCHES=task-assign,annotations-write,adjudicate,labels,exports,annotations-read`
  （代码默认仍为空批次；P3 批与前端 T15/T16 清零同窗启用）。

### 9.3 T12 P3 收尾与全局守卫

- 删除 `server/utils/finalVersion.js`、`server/routes/adjudications.js`（旧 `POST /tasks/:id/adjudicate` 路由删除后返回 kernel 404；
  对应旧 410 契约断言需由 qa 同步，见 §2.3）、`server/utils/response.js`（引用清零）；旧 tasks/annotations/exports 路由仅保留
  410 批次 gate（旧实现在 v2 已不可用，清理后未启用批次落到 kernel 404）。
- 保留路由（`auth/users/admin`、`GET /labels`、`GET /tasks/:id/labels`、`/health`）与 `middleware/auth.js` 统一 kernel/http 信封
  （`/health` → `{code:0,bizCode:'OK',message:'ok',data:{ts},traceId}`；`authRequired` 401
  `AUTH_REQUIRED/AUTH_EXPIRED/ACCOUNT_DISABLED`；`creatorRequired` 403 `FORBIDDEN_NOT_CREATOR`）；
  `admin.js` 经 `PermissionService.assertGuideAdmin`（缺失时回退 roles 检查）非管理员 403 `FORBIDDEN_NOT_GUIDE_ADMIN` 并写
  `ACCESS_DENIED/access.denied/DENIED` 外部审计；删除 `admin.js` 对旧 `audit_logs` 列（`user_id/payload`）的 P2 过渡回退分支；
  `routes/teaching.js` 同步改 kernel 信封（P4 下线）。
- 守卫结果：`server/modules/**/api` 0 条 SQL；`grep "UPDATE tasks\|UPDATE task_documents" server/` 仅命中
  `server/modules/task/repo/workflowRepo.js`（WorkflowPort 状态写入）与 `server/modules/task/repo/index.js`
  （配置/乐观锁/活动集指针的非状态更新）及注释，路由与其他模块 0 命中。

### 9.4 验证结果（2026-12-31，P3 自检）

- `npm --prefix tests run test:unit` → 146 pass / 0 fail；`test:integration` → 38/38；`test:e2e` → 11/11；
  `test:contract` → 36/38（2 项为 P3 预期变化，待 qa 更新断言：① `POST /tasks/:id/adjudicate` 现 404（§2.3 既定）；
  ② `.env.example` 已是 P3 建议批 6 个批次，旧断言仍按 P2 四批）；`lint` → 0 errors / 32 warnings；`depcruise` → 0 errors / 0 warnings / 1 info。
- P3 场景自检（`argument_annotator_v2_test`，夹具 A/B/C）：图元数不一致 → 422 `VALIDATION_DIAGRAM_INCONSISTENT`
  `failedChecks:['BR-56.PROP_NODE_COUNT']`（`layoutPropNodeCount:6, propositionNodeCount:5`）+ 回滚无结果集/快照；
  空关系未声明 → 422 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`（`data=DiagramCheckReport`）；空关系显式声明 → 200 `relationCount:0`；
  修订 → `affectedRelationIds/ pending.PENDING_RELABEL` 正确且相关 `relations.status` 置 `PENDING_RELABEL`、其余保持 `ACTIVE` 且 `dedup_key` 不变；
  `RESOLVE_RELABEL` 后清零回 `ACTIVE`；`granularityHint`（`blocking:false`）可返回；专家开关关闭 409、PENDING/SUSPENDED 阻断、
  回填 `EXPERT_RESOLVED` 提交 200；导出 200（`snapshotIds`、`manifest_json.snapshot_ids`、`guideline_version_id=1`、`guideline_version='v1.2'`）、
  重复导出 `replayed:true` 且新增 `exports` 行、同 key 重放、下载 200 + `RESULT_VIEW/export.download`、`/result` 成员/creator 200、
  非成员 403 `FORBIDDEN_NOT_MEMBER`、无导出权 403 `FORBIDDEN_CANNOT_EXPORT`、`task_documents.doc_state='EXPORTED'`、`tasks.status='EXPORTED'`；
  任务 #89 部分文书未裁定 → 409 `CONFLICT_EXPORT_TASK_NOT_READY` `data{taskId:89, notReadyDocumentIds:[44]}`。
- 未跑/仍待：`c_tc_uc12_*.sql` 夹具与 P3 全量 TC 文件（qa/db，GAP-014/BLOCKED-DB）；`laas_app` 最小权限联调（db `app_account_grants.sql`）；
  旧 annotations 读路径批 410 需 frontend T16 清零后由 lead 启用（批次默认空）。

### 9.5 P3 收尾修复（2026-12-31，按 qa 实跑 GAP-024 / GAP-025）

- **GAP-024（E06 `PROPOSITION_FINALIZE_RELOCKED` 不可达）**：
  - `annotation/service` 的 `PROPOSITION_EDITABLE_STATES` 增加 `PROP_ADJ_SUSPENDED`：E05 重开后标注人可
    `PUT …/proposition-versions/current` 保存草稿（不触发 E02、不改变挂起态，标注类不写业务审计）。
  - `finalizePropositionVersion` 在 `docCtx.docState === 'PROP_ADJ_SUSPENDED'` 时 apply
    `PROPOSITION_FINALIZE_RELOCKED`（E06）而非 `PROPOSITION_FINALIZED`（E03 在 `PROP_ADJ_SUSPENDED` 为非法迁移）：
    全员最新命题版本重新 FROZEN 时 `WorkflowPort` 把文书 `PROP_ADJ_SUSPENDED → PENDING_PROPOSITION_ADJUDICATION`
    （文书 version+1、任务投影 `PENDING_PROPOSITION_ADJUDICATION`）；尚未全员 FROZEN 时保持 `PROP_ADJ_SUSPENDED` 不写状态列。
    成功的 `finalize` 仍写 `PROPOSITION_FINALIZE / proposition.finalize / SUCCESS` 审计（`after.docStatus` 反映 E06 结果）并按
    `PROPOSITION_FINALIZE` scope 落幂等记录（同 key 重放 200 `replayed:true`；已 FROZEN 后新 key → 409
    `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`，不重复触发 E06；`PENDING_PROPOSITION_ADJUDICATION` 下 finalize 仍 409）。
  - **续裁闭环（E05→E06→E04/E07）**：E05 把命题裁定草稿置 `SUSPENDED`；E06 回到 `PENDING_PROPOSITION_ADJUDICATION` 后
    裁定人 `PUT …/proposition-adjudication/draft` 时 `adjudicationRepo.resumeSuspendedDraft` 允许
    `SUSPENDED → DRAFT`（乐观锁 `baseVersion`、草稿条目保留、`basedOnVersionIds` 指纹按新 FROZEN 版本集合刷新），
    并照常由 E04 迁入 `PROPOSITION_ADJUDICATING`；随后 `POST …/proposition-adjudication/submit`（E07）可正常提交。
    `basedOnVersionIds` 若仍传旧版本 id → 409 `CONFLICT_NEW_VERSION_ARRIVED`（"指纹失效"口径）。
- **GAP-025（修订唯一命题集后 ADOPT-only 终态关系解析）**：`annotation/commitUniqueRelationSet` 解析候选关系端点时，
  先按新唯一命题集 `id → propCode` 映射；映射不到时回退按关系行基线集（`relations.unique_proposition_set_id`，如旧集 `#3`）
  的 `id → propCode` 映射（`propCode` 跨修订稳定）→ 修订后 `ADOPT`/`AUTO_PASS`/`EXPERT_RESOLVED` 无 `valueJson.relation` 也可解析
  终态关系，端点落到新基线集的 `unique_proposition_id`，`baseline_prop_set_id` = 新命题集；带 `valueJson.relation` 的既有路径不变。
  自检：B 基线修订 `#102` 边界 → RESOLVE_RELABEL 清零 → ADOPT-only 提交 200 `relationCount:3`、
  `unique_relation_endpoints` 解析到新命题集（`baseline_prop_set_id=4`）。
- 验证（2026-12-31，qa P3 测试文件已在工作区）：`test:unit` 146 pass、`test:integration` 43 pass、`test:e2e` 41 pass、
  `test:contract` 51 pass（0 fail / 0 skip）；`lint` 0 errors / 33 warnings；`depcruise` 0 errors / 0 warnings / 1 info。
  另以等价的 HTTP 内联自检覆盖 E05→重开草稿→E06→续存草稿→E07、E06 幂等重放/重复 finalize 409 与 GAP-025 场景。

## 10. P4 实现说明（T13 教学模块，2026-12-31，backend-modules）

### 10.1 交付文件

- `server/modules/teaching/repo/index.js`：`TeachingRepo`（唯一 SQL 位置）——`teaching_classes`/`teaching_class_members`（只读镜像）、
  `teaching_knowledge_points`/`teaching_item_knowledge_points`、`teaching_exercises`、`teaching_exercise_items`、
  `teaching_publications`、`teaching_result_sets`、`teaching_propositions`、`teaching_relations`、`teaching_relation_endpoints`、
  `teaching_comparisons`、`teaching_diff_items`、`teaching_reviews`；唯一非 `teaching_*` 读取为 `users.teaching_role`（只读）。
- `server/modules/teaching/service/index.js`：`TeachingService`（14 个方法，见 §2.2(g)）。
- `server/modules/teaching/service/machineDiff.js`：机器差异**只列不判**（7 类 `diff_type`、`pattern:'S/M_CONFUSION'`、`blocking:false`）
  与 `domain/granularity` 入参映射（纯函数）。
- `server/modules/teaching/service/stats.js`：四维统计（参与率 / 分数分布 / 逐题正确率 / 知识点掌握）+ 典型错误 + 差异度提示（纯函数）。
- `server/modules/teaching/service/render.js`：CSV（UTF-8 BOM）/ PDF（单页 base14）渲染（纯函数）。
- `server/modules/teaching/api/index.js`：14 个端点（薄控制器；`stats/export` 原样回写文件字节与 `Content-Disposition`）。
- `server/app.js`：移除旧 `routes/teaching.js` 挂载；新增 `resolveFrontendStaticRoot()`——`frontend/dist/index.html` 存在则
  优先托管 `frontend/dist`（Vite 产物），否则回退 `frontend/`；导出 `module.exports.resolveFrontendStaticRoot` 便于验证两分支。
- 删除：`server/routes/teaching.js`（旧 `GET/POST /teaching/practice` → kernel 404）、`server/modules/shared/notImplemented.js`
  （骨架占位工具，引用已清零，depcruise 的 no-orphans info 随之收敛为 1 条）。

### 10.2 复用与边界

- 规则复用：命题区间/原句/重叠 `domain/proposition.OverlapPolicy`；关系结构 `domain/relation.RelationValidator`（`stage:'F3'`）；
  10% 差异度 `domain/granularity`（`computePropositionGranularity`/`computeRelationStructureGranularity`，`blocking:false`）。
  服务层不复制任何校验规则（`R-03`）。
- 只读端口：`GuideQueryPort.getVersionWithTypes`/`findPublishedVersion`（指南版本与类型目录）；
  `AnnotationQueryPort.getFinalGraph`（复用已裁定结果，去标注人标识）；不依赖 adjudication/export 模块。
- 生产隔离：只写 `teaching_*`；自检断言 `tasks/task_documents/annotation_versions/propositions/relations/unique_*_sets/export_snapshots/exports`
  零新增行；复用路径前后生产表计数不变。
- 审计事件类型复用既有 10 枚举（无 `TEACHING` 类），action 见 §2.2(g)；401/403、409、422 均外置写入并保持统一信封。

### 10.3 验证命令与结果（2026-12-31，本机 MySQL 26.7.0 / 测试库 `argument_annotator_v2_test`）

- 教学自检（临时脚本，已删除，不提交）：加载 `database/teaching_schema.sql`（15 表）+ 造教学最小数据后用
  `supertest` 打全部 14 个端点 —— **71/71 通过**（含旧 `GET/POST /teaching/practice` → 404 `NOT_FOUND_TASK`、
  角色/跨班 403、发布幂等与重放、命题/关系 422（OVERLAP/OUT_OF_RANGE/ELEMENT_TYPE/ARITY/EMPTY_RELATION）、
  机器差异 7 类与 `S/M_CONFUSION`、`blocking:false`、同内容重提 `replayed:true`、复评双轨、四维统计、
  CSV/PDF 导出与 422 格式、针对性练习、下架/归档阻断、生产表零写入、审计 action 命中）。
- 复用自检（第二个临时脚本，已删除）：`00_seed_base.sql` + `c_tc_uc12_final.sql`（唯一命题文本按文书原文切片回填）→
  `REUSED_RESULT` 以 `uniqueRelationSetId=701` 生成标准答案（5 命题 / 3 关系 / 7 端点含 1 嵌套端点、
  `source='REUSED_RESULT'`、`reused_from_task_document_id=42`、响应无标注人字段）—— **16/16 通过**
  （另含多题练习复用 422、空答案 422、`MAX_ATTEMPTS_REACHED` 409、同班第二学生独立次数）。
- 回归：`test:unit` **146 pass**、`test:integration` **44 pass**、`test:contract` **51 pass**、`test:e2e` **42 pass**（0 fail / 0 skip）；
  `lint` **0 errors / 31 warnings**（较 P3 33 条下降，删旧教学路由后无新增 warning）；`depcruise` **0 errors / 0 warnings / 1 info**。
- 静态托管两分支：`resolveFrontendStaticRoot()` 在 `frontend/dist/index.html` 存在时返回 `frontend/dist`（本机实测），
  无 `dist/index.html`（或 `dist` 无 index）时回退前端根目录（临时目录验证）；`GET /` 200 且返回 `index.html`。
- 测试库状态：两个临时脚本均以 `db:bootstrap` 重建前后收尾，最终已恢复 bootstrap 态（27 表、仅种子）。

### 10.4 遗留问题 / 需协调项

- `teaching_*` 15 表内**无**「针对性练习来源列」与「提交内容哈希列」：来源练习记 `description`、学生作答幂等用
  「最近一次作答内容哈希比对」实现（见 §2.2(g) 裁剪口径）；如需列级留痕请 db-migration 在后续迁移追加（不在本角色范围）。
- `teaching_comparisons.machine_stats_json` 承载机器差异明细（含 `pattern`/`knowledgePoint`），`teaching_diff_items`
  落 7 类差异对象；如后续需要 `S/M_CONFUSION` 可直接查询，需 db 增列（现状经 `machine_stats_json` 可读）。
- 教学 PDF 受 base14 字体限制不含 CJK（英文标签 + 数值）；若需中文 PDF 需引入字体/渲染依赖（当前不在依赖白名单）。
- `laas_app` 授权脚本已由 db P4 补齐：`database/grants/app_account_grants.sql` §4 含 15 张 `teaching_*` 的 `SELECT,INSERT,UPDATE,DELETE` 逐表授权（2026-12-31 实测，见 `database/reports/p4_teaching_schema.md` §6）；原“未含 teaching_*”记录作废。
- 前端教学页面（frontend-dev T18 已按冻结契约对齐）与 qa 教学 TC（`tests/e2e/teaching/` 15 文件 46 项全绿，`tests/GAPS.md` §5、`tests/acceptance/evidence-P4.md`）均已落地；本角色契约与端到端自检证据已对齐。

### 10.5 P4 收尾修复（GAP-027 / GAP-028 / GAP-029，2027-01-01，backend-modules）

| GAP | 结论 | 改动（`server/modules/teaching/service/`） | 可验证口径 |
| --- | --- | --- | --- |
| GAP-028 | **已修复** | `index.js` `createPractice`：班级归属必填判定改为「`classId` 与 `externalClassId` 都未给出（缺失/`null`/`''`）」→ 422 `VALIDATION_REQUIRED_FIELD_MISSING`，`data.issues[0] = {bizCode:'VALIDATION_REQUIRED_FIELD_MISSING', field:'classId', detail:'缺少必填字段 classId'}`（与其余 422 issues 同形，含 `detail`）；替换原恒 false 条件 | 缺两者 → 422（不再落 404）；`classId:''`/`null` → 422；仅给 `externalClassId` → 仍可解析（200）；给 `classId` 但不存在 → 仍 404 `NOT_FOUND_TASK`（`resource:'TEACHING_CLASS'`）；均不落库、审计 FAILED 1 行 |
| GAP-029 | **已修复** | `index.js` `getPractice`：学生分支按 `teachingRepo.listReviews(pool,{exerciseId})` 取该练习全部复评、按 `comparisonId` 取最新（`ORDER BY id ASC` 覆盖式取最大 id），再经 `toStudentReviewView` 回填 `mySubmissions[].latestReview`（去 `reviewerId`，与 `GET …/submissions` 学生侧同源同形）；教师详情/列表视图不变（保留 `reviewerId`） | 学生详情 `mySubmissions[0].latestReview` 非空且 = 最新一次复评（二次复评后 `grade/score/comment` 取最新）；无复评仍为 `null`；教师端不受影响 |
| GAP-027 | **已修复（`RELATION_NESTING` 可达）** | `machineDiff.js`：新增 `sharedEndpointCount`（`kind:ref` 多重集交集基数）；`RELATION_NESTING` 判定不再用「`multisetKey` 相等 + `kindKey` 不等」（`multisetKey` 已含 `kind` → 恒互斥的死分支），改为**同关系类型 + `kindKey` 多重集不同 + 至少 1 个 `kind:ref` 完全一致的端点**，按共有端点数降序（并列取 `stdIdx`/`stuIdx` 升序）贪心配对；位置在 `RELATION_TYPE`、`RELATION_DIRECTION` 之后、`MISSING/EXTRA` 之前 | 触发样例：标准 `r2=J(p3,p4,RELATION:r1)`，作答 `r2=J(p3,p4,p5)`（无嵌套端点）→ 1 条 `RELATION_NESTING`（`standardCode:'r2'`、`studentCode:'r2'`、`objectKind:'RELATION'`、`knowledgePoint:'J'`、`detail='端点类型标准 PROPOSITION|PROPOSITION|RELATION，作答 PROPOSITION|PROPOSITION|PROPOSITION'`）；`teaching_diff_items` 落 1 行且两侧对象 id 非空；`machineDiff.summary.relation` 由 `{matched:2,missing:1,extra:1}` 变为 `{standard:3,student:3,matched:2,missing:0,extra:0}`（该关系不再计入 MISSING/EXTRA），命题侧 `EXTRA`（p5）不变；7 类 `diff_type` 经 HTTP 全部可达 |

- 既有 6 类语义**未变**：#8 差异样例（`PROPOSITION_BOUNDARY/LABEL/MISSING/EXTRA/RELATION_DIRECTION`，`summary.proposition={4,3,2,2,1}`、
  `summary.relation={3,2,0,2,1}`）与 #11 S/M 混淆样例（`RELATION_TYPE`+`pattern:'S/M_CONFUSION'`）逐项不变（已用纯函数与 E2E 双向核对）。
  边界说明：同类型但**无任何共有端点**的作答关系不判为嵌套，仍落 `MISSING`+`EXTRA`（保守口径，避免把不相关关系误配为嵌套差异）。
- 验证（2027-01-01，本机测试库 `argument_annotator_v2_test`，`tests/.env` 注入凭据，串行）：
  - 定向：`TC-UC17-08` 3/3 pass（`/3` 转绿）、`TC-UC16-03` 5/6 —— `/3` 已由 404 变 422
    （`issues[0]={bizCode,field:'classId',detail}`），仅余测试侧断言以 `deepEqual` 精确比对 `issues` 数组（缺 `detail` 键）不匹配，需 qa 放宽为子集断言；
  - 教学 E2E 全量 15 文件：46 tests / 44 pass / 2 fail（除上条外，`TC-UC17-04/1` 仍断言「6 类可达 + 无 `RELATION_NESTING` + 计数 0」，
    需 qa 改为 7 类：`DISTINCT diff_type` 含 `RELATION_NESTING`、`diff_type='RELATION_NESTING'` 计数 1、#12 `types` 含 `RELATION_NESTING`；
    失败点均在测试断言侧，业务断言全通过）；
  - `test:unit` 150 pass、`test:contract` 53 pass、`lint` 0 errors / 31 warnings、`depcruise` 0 errors / 0 warnings / 1 info。
  - 测试库收尾：E2E 每例自建/清理教学表；最终已 `db:bootstrap` 回 27 表 + 种子态。
