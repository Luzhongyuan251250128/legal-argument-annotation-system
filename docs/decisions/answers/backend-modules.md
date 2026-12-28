# backend-modules 答复（BE-Q1～BE-Q6）

> 角色：`backend-modules`（本文件由 backend-answers 代写）；日期：2026-12-28；状态：冻结口径答复（供全组实现/测试/文档直接引用）。
> 依据：已接受的全部建议默认口径（backend PLAN §4 B1–B5、G-01～G-11；U-01～U-12）、`docs/specs/backend-modules.md`、`docs/plans/backend-modules.md`、设计文档 `docs/requirements/.../设计文档/_debate/final_doc_text.txt`（下称"设计"，行号记作 `D:n`）、`docs/decisions/answers/docs-acceptance.md`（DOC-Q1～DOC-Q6）、kernel/qa/db/frontend 的 spec 与 plan。本轮只写本文件，不改其他文件，不写实现代码，不执行 git。

**通用约定（未单列时一律适用）**

- 路径无 `/api/v1`；新端点成功一律 HTTP 200 + `{code:0, bizCode:'OK', message, data, traceId}`；失败 `code`＝HTTP 状态码，`bizCode` 取表 6-8 冻结码（仅新增已裁决的 `GONE_USE_VERSIONED_ANNOTATION_API`；404 复用 `NOT_FOUND_TASK`，见下条）；`data` 为 null 或各条所述对象。
- 权限口径按 kernel 最终答复（`docs/decisions/answers/kernel-domain.md` KD-Q1，详见 BE-Q4 §4.1）：`assertCanCreateTask/assertCanManageTask` 为账号级（`roles` 含 `creator` 或 `admin`），**本文各处"任务创建者或 admin / 创建者或 admin"即此账号级口径**（不按 `tasks.created_by` 逐任务校验归属）；`assertCanExport` 为账号级（`can_export=1` 或 `roles` 含 `creator`，"任务创建者"按角色 `creator` 解释）；文书级成员/角色/独立性经 `resolveTaskDocumentId + TaskAccessPort.check`。
- 字段 camelCase；用户 ID 一律数值型 `userId`（新端点不再用旧 `"u<数字>"` 字符串）；时间 ISO 8601 字符串；列表统一 `data:{items:[...]}`。
- 新模块端点：鉴权 401 → 权限预检 403 → 幂等键格式 422（仅提交类）→ 事务/锁 `task_documents` FOR UPDATE → 权限复检 403 → 幂等查找 → 状态/版本 409 → 阻断 409 → 条目/结构 422 → 图示 422 → 落库/快照/状态/审计 → 提交（设计 D:405）。
- 路径参数 `:taskId`、`:documentId` 为业务 ID；内部一律先经 `task` 模块 `resolveTaskDocumentId(taskId, documentId)` 解析为 `taskDocumentId`（不存在 → 404 `NOT_FOUND_TASK_DOCUMENT`）。
- 404 口径（按 kernel 最终答复 `docs/decisions/answers/kernel-domain.md`：`BIZ_CODE_HTTP` 59 码冻结、不新增码；`notFoundHandler` 复用 `NOT_FOUND_TASK`）：本清单**不依赖新增 404 码**——写接口引用目标不存在（document/guideline/element type）统一 422 `VALIDATION_TARGET_UNKNOWN`（`data.issues` 指出字段与目标）；按 id 读取不存在的 guide/document 用 404 + `NOT_FOUND_TASK` 通用复用（`data:{resource:'GUIDELINE_VERSION'|'DOCUMENT', id}`），与 kernel `notFoundHandler` 同口径。若后续 lead/kernel 同意新增更语义化的 404 码再替换（BE-Q6 列为可选）。
- 审计 `action` 为小写点分串，≤64 字符（`audit_logs.action VARCHAR(64)`）；成功 `record` 同事务、失败/拒绝/只读用独立连接；`traceId=req.traceId`、`ip=req.ip` 由 api 层传入 service；端点→审计事件映射见 BE-Q4 §4.6。

---

## BE-Q1 未注册 HTTP 契约冻结清单（B1 默认清单落地）

> 总说明：下列清单与 BE-Q2 的 410 清单共同构成"旧路径退场 + 新路径冻结"的一页清单；设计第 6 章已注册的路径不在本清单重复展开，仅注记交叉关系。P1 起新增端点可直接落 `server/modules/<module>/api`，旧保留路由在 P3 前仍用旧 `utils/response.js`。

### (a) 任务 CRUD / 提交（E01）/ 终止（E14）

**公共 DTO（新契约，任务列表/详情/写操作统一返回）**

```
TaskDTO = {
  id, taskCode, name, status,                // status ∈ 9 态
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
| `GET /tasks/:taskId/documents/:documentId` | — | `TaskDocumentDetailDTO`：`{taskId, taskDocumentId, documentId, docState, docVersion, currentRound, guidelineVersionId, guidelineVersionNo, activeUniquePropSetId, activeUniqueRelSetId, myRoles[], document:{id, docCode, title, docType, caseType, detail, textLengthUtf16, reasonStart, reasonEnd, reasonStatus, sourceText, reasonText(由 source_text.slice(reason_start, reason_end) 派生，不落库)}, members:{annotators, adjudicator}}` | 本文书成员、任务创建者或 admin；403 `FORBIDDEN_NOT_MEMBER`（非成员、非创建者）；404 `NOT_FOUND_TASK_DOCUMENT` |
| `POST /tasks` | `{name: string(必填,≤255), guidelineVersionId?: number(默认当前 PUBLISHED，通常 #1 v1.2；显式给出须 PUBLISHED), expertReferralEnabled?: boolean(默认 false), expertBackfillDays?: number(默认 7), documentIds?: number[](按序写 task_documents，sequence_no 从 1 递增)}`；**旧批量 `{tasks:[...]}` 形态废止**，不收 `sourceText` | `TaskDTO`（`status:'DRAFT'`）；`INSERT tasks(status='DRAFT')` 是 WorkflowPort 唯一状态写入口的显式例外（仅 INSERT） | `assertCanCreateTask` → 403 `FORBIDDEN_NOT_CREATOR`；422 `VALIDATION_TARGET_UNKNOWN`（`guidelineVersionId` 或 `documentIds` 中某 id 不存在，data.issues 指明字段/目标）、`VALIDATION_REQUIRED_FIELD_MISSING`（缺/超长 name）、`VALIDATION_ACTION_NOT_ALLOWED`（documentIds 重复）；409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`（指南非 PUBLISHED） |
| `PUT /tasks/:taskId` | `{name?, guidelineVersionId?, expertReferralEnabled?, expertBackfillDays?, documentIds?}`；`documentIds` 给定时整体替换该任务配置行（删旧 `task_document_members`/`task_documents` 后重建，不删 `documents` 池数据）；`guidelineVersionId` 仅 DRAFT 可改且须 PUBLISHED；专家开关/期限变更写审计（`MEMBER_PERMISSION`，action `task.expert-switch.update`，before/after，D-13） | `TaskDTO` | 仅 `status='DRAFT'`；创建者或 admin → 403 `FORBIDDEN_NOT_CREATOR`；非 DRAFT → 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；404 `NOT_FOUND_TASK`；其余同 POST。旧 `PUT /tasks/:id`"重命名未创建文书"语义废止 |
| `POST /tasks/:taskId/submit` | 无 body（`{}`） | `TaskDTO`（`status:'PENDING_ANNOTATION'`，全部 `docState:'PENDING_ANNOTATION'`） | 创建者或 admin → 403 `FORBIDDEN_NOT_CREATOR`；**E01 守卫**：DRAFT；≥1 份文书；每文书 ≥1 ANNOTATOR 且恰 1 ADJUDICATOR；无兼任；指南 PUBLISHED。任一不满足：409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`（非 DRAFT/无文书/指南未发布）；422 `VALIDATION_REQUIRED_FIELD_MISSING`（data `{issues:[{field:'taskDocuments'\|'annotatorIds'\|'adjudicatorId', detail}]}`）；脏数据兼任 403 `FORBIDDEN_INDEPENDENCE` `{userId, conflictRole:'ANNOTATOR'}`；404 `NOT_FOUND_TASK`。逐文书 `WorkflowPort.apply(tx, tdId, 'TASK_SUBMITTED', actor)`；**不带幂等键** |
| `POST /tasks/:taskId/terminate` | `{confirm: true}`（必须为 true，服务端二次确认表达；缺失/false → 422 `VALIDATION_REQUIRED_FIELD_MISSING` `{field:'confirm'}`） | `TaskDTO`（`status:'TERMINATED'`，各 `docState:'TERMINATED'`） | 创建者或 admin → 403 `FORBIDDEN_NOT_CREATOR`；**E14 守卫**：`status ∈ {DRAFT, PENDING_ANNOTATION}` 且无 FROZEN/SUBMITTED 版本、无裁定行、无导出/快照数据，否则 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；404 `NOT_FOUND_TASK`。逐文书 `WorkflowPort.apply(…,'TASK_TERMINATED',actor)`（DRAFT 无文书任务由 WorkflowPort 直接写 `tasks.status='TERMINATED'`）；审计 `TASK_TERMINATE` SUCCESS（action `task.terminate`，entityType `task`，entityId taskId，before/after status） |
| `POST /tasks/:taskId/reset` | `{}` | `{ok:true, id: taskId, status:'DRAFT'}`（或 `TaskDTO`） | 创建者或 admin → 403 `FORBIDDEN_NOT_CREATOR`；**收紧语义**：仅 `status ∈ {DRAFT, PENDING_ANNOTATION}` 且无 FROZEN/SUBMITTED 版本、无裁定、无导出/快照数据，否则 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；404 `NOT_FOUND_TASK`。仅删 `task_document_members`/`task_documents` 配置行，保留 pool 文书与一切结果表；状态回/保持 `DRAFT` 由 task 模块 `WorkflowPort.resetToDraft(tx, taskId, actor)` 写入（仍属唯一状态写入口，**不新增 DocEvent**）；审计 `MEMBER_PERMISSION` SUCCESS（action `task.reset`，before/after status 与删除计数） |

- 不新增 `DELETE /tasks/:taskId`：不可逆终止用 `terminate`（E14，保留行），草稿重配用 `reset`；旧 `/reset` 曾物理删 `exports/adjudications/annotation_versions` 的逻辑全部去除。
- 任务创建（DRAFT）、`PUT /tasks/:taskId`、`reset`、`terminate`、`submit` 均不写幂等表（幂等只作用于设计 D:608 列出的提交类接口）。

### (b) 文书级成员 `…/members`

- 路径：**`PUT /tasks/:taskId/documents/:documentId/members`**（替换式；旧 4 个任务级分配接口 410，见 BE-Q2）。
- 权限：任务创建者或 admin（`assertCanManageTask`），入口与事务内各一次 → 403 `FORBIDDEN_NOT_CREATOR`。
- 请求：`{annotatorIds: number[], adjudicatorId: number}`（数值 userId）。同一 userId 不得同时为两角色；重复 id 去重。
- 校验与错误：
  - 缺 `annotatorIds`/`adjudicatorId` 或类型错 → 422 `VALIDATION_REQUIRED_FIELD_MISSING`；
  - `taskId+documentId` 解析不到 → 404 `NOT_FOUND_TASK_DOCUMENT`；
  - 目标用户 `status≠1` 或不具备对应账号角色（annotator / adjudicator）→ 422 `VALIDATION_ACTION_NOT_ALLOWED`（data `{userId, requiredRole}`）；目标用户不存在同码；
  - 兼任（同一 userId 同时出现在 annotatorIds 与 adjudicatorId，或脏数据已双角色）→ 403 `FORBIDDEN_INDEPENDENCE`（data `{userId, conflictRole:'ANNOTATOR'}`）；
  - 已提交任务（`task.status ≠ 'DRAFT'`）时 `annotatorIds` 为空 → 422 `VALIDATION_REQUIRED_FIELD_MISSING`；`adjudicatorId` 恒必填（每文书恰 1 名裁定人，U-R3-01 冻结）；
  - 允许状态：`doc_state ∈ {PENDING_ANNOTATION, PROPOSITION_ANNOTATING, PENDING_PROPOSITION_ADJUDICATION, PROP_ADJ_SUSPENDED}` 且 `task.status ≠ 'TERMINATED'`；进入 `PROPOSITION_ADJUDICATING / RELATION_ANNOTATING / PENDING_RELATION_ADJUDICATION / RELATION_ADJUDICATING` → 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；`ADJUDICATED / EXPORTED / TERMINATED` → 409 `CONFLICT_STATE_DOCUMENT_LOCKED`；
  - 被移除/替换成员在本文书拥有 FROZEN/SUBMITTED `annotation_versions`（任一 stage）→ 409 `CONFLICT_OWNER_LOCKED`（data `{userId, taskDocumentId, versionIds:[...]}`）；仅有 DRAFT 版本 → 硬删除成员行 + 级联删除其本文书 DRAFT 个人版本（含 propositions/relations/relation_endpoints/对应 diagram_layouts，B5 G-08 默认）；
  - 结构性兜底：`UNIQUE(task_document_id, user_id)`、`adjudicator_slot` 唯一键；并发冲突不返回 500（唯一键冲突回读后返回 409 `CONFLICT_VERSION_STALE` 或 `CONFLICT_OWNER_LOCKED`）。
- 事务与写：`withTransaction` → `SELECT … FOR UPDATE task_documents` → 删插 `task_document_members` → `task_documents.version+1`（成员变更计入并发版本）→ 审计 `MEMBER_PERMISSION` SUCCESS（action `member.update`，entityType `task_document`，entityId taskDocumentId，before/after 成员集与清理的草稿版本）。
- 响应 data：`{taskDocumentId, documentId, docState, docVersion, members:{annotators:[{userId, displayName}], adjudicator:{userId, displayName}|null}, removedUserIds:number[], cleanedDraftVersionIds:number[]}`。
- 错误汇总：401；403 `FORBIDDEN_NOT_CREATOR` / `FORBIDDEN_INDEPENDENCE`；404 `NOT_FOUND_TASK_DOCUMENT`；409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED` / `CONFLICT_STATE_DOCUMENT_LOCKED` / `CONFLICT_OWNER_LOCKED` / `CONFLICT_VERSION_STALE`；422 `VALIDATION_REQUIRED_FIELD_MISSING` / `VALIDATION_ACTION_NOT_ALLOWED`。

### (c) guide 只读 GET 与旧 `GET /tasks/:taskId/labels`

**只读（新增，登录即可读已发布；写仍仅 admin）**

| 端点 | 请求 | 响应 data | 错误码 |
| --- | --- | --- | --- |
| `GET /guides` | query `status?`（`PARSING\|PENDING_CONFIRM\|PUBLISHED\|DISABLED`） | `{items:[{id, versionNo, status, sourceFileName, notes, importedBy, importedAt, publishedBy, publishedAt}]}`；非 admin 仅返回 `PUBLISHED` 条目（其它状态过滤掉，不报 403） | 401 |
| `GET /guides/:versionId` | — | `GuidelineVersionDTO`：`{id, versionNo, status, sourceFileName, notes, importedBy, importedAt, publishedBy, publishedAt, elementTypes:[ElementTypeDTO], relationTypes:[RelationTypeDTO]}`；`ElementTypeDTO={id, code, name, parentCode, level:'primary'\|'secondary'\|'non_proposition', annotationEnabled:boolean, definition, markerExpression, sortOrder}`；`RelationTypeDTO={id, code:'S'\|'A'\|'M'\|'J'\|'I', name, minArity, maxArity, ordered}` | 非 admin 读非 PUBLISHED 版本 → 403 `FORBIDDEN_NOT_GUIDE_ADMIN`；404 `NOT_FOUND_TASK` 通用复用（`data:{resource:'GUIDELINE_VERSION', id:versionId}`）；401 |
| `GET /labels`（保留只读过渡，**不 410**） | — | 旧形态原样：`{primary:[{code,name,parentCode}], secondary:[{code,name,parentCode}], primaryCatalog:[...], secondaryCatalog:[...]}`；数据源改为最新 PUBLISHED 版本（v1.2 #1）`guideline_element_types` 中 `annotation_enabled=1` 行（primary=level `primary`，secondary=level `secondary`；不含 IS/Non）；P2 起经 `GuideQueryPort` 读取，不再读 `labels` 表 | 401 |
| `GET /tasks/:taskId/labels`（保留只读兼容，**不 410、不删**） | — | 按 `tasks.guideline_version_id` 读该版本已发布类型（annotation_enabled=1），返回 `{primary:[{code,name,parentCode}], secondary:[{code,name,parentCode}], locked:true, guidelineVersionId, versionNo}`（保留旧 3 字段并追加 2 字段） | 404 `NOT_FOUND_TASK`；401。新前端改用 `GET /guides/:versionId`，本接口 P3 后仍保留只读兼容 |

**指南写接口（设计表 6-1/6-3 已注册，P2 落地，`assertGuideAdmin` → 403 `FORBIDDEN_NOT_GUIDE_ADMIN`）**

- `POST /guides`：body `{fileName, sourceHash, parsed?:{versionNo, elementTypes, relationTypes, notes}}`（`fileName`、`sourceHash` 必填）→ `GuidelineVersionDTO`（初始 `PENDING_CONFIRM`）；409 `CONFLICT_GUIDELINE_VERSION_EXISTS`（同 versionNo）；422 `VALIDATION_REQUIRED_FIELD_MISSING`；审计 `GUIDELINE` action `guideline.import`。
- `POST /guides/:versionId/publish`：body `{versionNo?, confirmConflicts?:{chosenVersion}}`；`Idempotency-Key` 可选（提供则按 scope `GUIDE_PUBLISH`、scopeKey `String(versionId)` 校验/重放；未提供正常执行）→ `GuidelineVersionDTO`（`PUBLISHED`，回填 `published_by/published_at`）；409 `CONFLICT_GUIDELINE_VERSION_EXISTS`（versionNo 冲突）/`CONFLICT_STATE_TRANSITION_NOT_ALLOWED`（非 PENDING_CONFIRM）；审计 `GUIDELINE` `guideline.publish`。
- `PATCH /guides/:versionId/element-types/:typeId`：body `{code?, name?, parentCode?, level?, annotationEnabled?, definition?, markerExpression?, sortOrder?}`；`:typeId` 为现有要素类型 id，传 `0` 表示新增（返回新 id）；仅非 PUBLISHED 版本可改（BR-02）→ 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；`:versionId` 或非 0 `:typeId` 不存在 → 422 `VALIDATION_TARGET_UNKNOWN`；→ `ElementTypeDTO`；422 `VALIDATION_REQUIRED_FIELD_MISSING`；审计 `GUIDELINE` `guideline.element-type.update`。
- `POST /guides/:versionId/disable`：body `{}`；仅 `PUBLISHED→DISABLED`（否则 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`）；仅影响新任务选用，已绑定任务不受影响 → `GuidelineVersionDTO`；审计 `GUIDELINE` `guideline.disable`。

### (d) documents：`POST /documents`（importDocument）与 correctReason 路径

| 端点 | 请求 | 响应 data | 权限与错误码 |
| --- | --- | --- | --- |
| `POST /documents/parse`（保留改造） | multipart `file`（pdf/docx/txt，≤20MB） | `{text, filename, textLengthUtf16}`（`textLengthUtf16=text.length`；旧 `text/filename` 保留；文本清洗：CRLF→LF、≥3 连续空行压为 2、首尾 trim，与旧一致） | 仅登录（不写库）；422 `VALIDATION_UNSUPPORTED_FORMAT`（不支持扩展名/旧 .doc/空文本）、`VALIDATION_REQUIRED_FIELD_MISSING`（无文件） |
| `POST /documents`（importDocument 新入口） | `{fileName: string(必填), contentBase64?: string, text?: string, caseType?: 'ordinary'\|'guiding'\|'reference'(默认 ordinary), title?: string(默认 fileName 去扩展名), docType?: string(默认 'TXT')}`；`contentBase64`/`text` 二选一（都有以 contentBase64 解析结果为准，都无 → 422 `VALIDATION_REQUIRED_FIELD_MISSING`） | `DocumentDTO`：`{id, docCode, title, docType, caseType, detail, sourceHash, textLengthUtf16, reasonStart, reasonEnd, reasonStatus, uploadedBy, createdAt}`；写 `documents`：`doc_code` 自动唯一生成、`source_text`、`text_length_utf16=source_text.length`、`source_hash=sha256(source_text)`（utf8 hex）、`reason_start/end=NULL`、`reason_status='AUTO'`、`uploaded_by=operatorId`、`version=1`；文件解析沿用现有 `unpdf/mammoth`（.doc 不支持） | `assertCanCreateTask` → 403 `FORBIDDEN_NOT_CREATOR`；409 `CONFLICT_DOCUMENT_HASH_EXISTS`（data `{existingDocumentId}`，不新建行）；422 `VALIDATION_UNSUPPORTED_FORMAT` / `VALIDATION_REQUIRED_FIELD_MISSING` |
| `GET /documents`（数据池列表） | query `caseType?`, `q?`（标题模糊） | `{items: DocumentDTO[]}`（`created_at DESC`；不含 source_text 全文，含 `title/docCode/caseType/docType/detail/textLengthUtf16/reasonStart/reasonEnd/reasonStatus/uploadedBy/createdAt`） | `assertCanCreateTask` → 403 `FORBIDDEN_NOT_CREATOR` |
| `GET /documents/:documentId` | — | `DocumentDTO` + `sourceText`、`reasonText`（JS slice 派生） | `assertCanCreateTask` → 403 `FORBIDDEN_NOT_CREATOR`；404 `NOT_FOUND_TASK` 通用复用（`data:{resource:'DOCUMENT', id:documentId}`） |
| `PUT /tasks/:taskId/documents/:documentId/reason`（correctReason 最终路径，设计签名带 taskId） | `{reasonStart: number, reasonEnd: number, expectedVersion?: number}` | `DocumentDTO` | `assertCanManageTask` → 403 `FORBIDDEN_NOT_CREATOR`；404 `NOT_FOUND_TASK`/`NOT_FOUND_TASK_DOCUMENT`；范围校验 `0 ≤ reasonStart < reasonEnd ≤ text_length_utf16` 且 `source_text.slice(reasonStart,reasonEnd)` 去空白非空，不满足 422 `VALIDATION_OUT_OF_RANGE`；缺字段/类型错 422 `VALIDATION_REQUIRED_FIELD_MISSING`；`expectedVersion` 与 `documents.version` 不符 409 `CONFLICT_VERSION_STALE` `{expected,current,field:'version'}`；**仅 `doc_state='PENDING_ANNOTATION'` 且 `task.status ∈ {DRAFT,PENDING_ANNOTATION}` 可改**，否则 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`（ADJUDICATED/EXPORTED/TERMINATED → `CONFLICT_STATE_DOCUMENT_LOCKED`）。写 `reason_start/reason_end`、`reason_status='MANUAL'`、`documents.version+1`（不改 `task_documents.version`） |
| `POST /documents/extract-reason`（保留改造，不再直接 `UPDATE tasks`） | `{text?: string, strategy?, caseType?, taskId?: number, documentId?: number}` | 旧形 `{start, end, text, method}`（`start/end` 为基于 `source_text` 的 UTF-16 码元闭开区间；`text=source.slice(start,end).trim()`；未命中 `{start:0,end:0,text:'',method:'未匹配'}`） | 未传 `taskId/documentId`：仅登录、纯计算不写库；传 `taskId+documentId`：权限/状态同 reason 接口（403 `FORBIDDEN_NOT_CREATOR`、404 `NOT_FOUND_TASK_DOCUMENT`、409 状态同），**以库内 `documents.source_text` 为准（忽略请求 `text`）**，命中（`start<end`）经 `DocumentService.correctReason` 写 `reason_start/reason_end`、`reason_status='AUTO'`；未命中不写库 |

- 数据池文书标题在 `POST /documents` 定名；如 T13 确认需要改名再冻结 `PATCH /documents/:documentId`（本轮不新增）。数据池文书可被多个任务引用（`task_documents` 唯一键为 `(task_id, document_id)`）。

### (e) 标注布局保存 `saveAnnotationDiagram`

- 路径：**`PUT /tasks/:taskId/documents/:documentId/annotation-diagram`**（采用 frontend B1 建议并冻结）。
- 权限：本文书 ANNOTATOR 成员（`check(...'ANNOTATE')`），入口与事务内各一次 → 403 `FORBIDDEN_NOT_MEMBER` / `FORBIDDEN_NOT_ANNOTATOR`。
- 请求：`{layoutJson:{nodes:[{key,x,y}], edges:[{from,to,type}], canvasW?, canvasH?, zoom?}, layoutVersion?: number}`；`layoutJson` 必填。
- 阶段与 owner：按 `task_documents.doc_state` 判定当前编辑阶段：`PROPOSITION_ANNOTATING` → 当前用户本轮 PROPOSITION 草稿版本；`RELATION_ANNOTATING` → 当前用户本轮 RELATION 草稿版本；写 `diagram_layouts(owner_type='ANNOTATION_VERSION', owner_id=annotationVersionId)`；当前用户该阶段草稿版本不存在 → 409 `CONFLICT_DRAFT_NOT_FOUND`（先保存对应草稿）；`PENDING_ANNOTATION` → `CONFLICT_DRAFT_NOT_FOUND`；`PENDING_*`/`*_ADJUDICATING`/`ADJUDICATED`/`EXPORTED`/`TERMINATED` → 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`（已裁定/已导出/已终止用 `CONFLICT_STATE_DOCUMENT_LOCKED`）。
- 乐观锁：`layoutVersion` 首次不传或传 0（写 `layout_version=1`）；后续须等于当前 `layout_version`，失配 409 `CONFLICT_VERSION_STALE` `{expected,current,field:'layoutVersion'}`；成功 `layout_version+1`。
- 校验：`layoutJson` 缺失/非对象 → 422 `VALIDATION_REQUIRED_FIELD_MISSING`；`nodes/edges` 非数组或节点缺 `key` → 422 `VALIDATION_UNSUPPORTED_FORMAT`。F3 不因图元数/孤立/角色失败拒存（仅提示；可将 `DiagramConsistencyChecker.check(stage:'F3')` 结果写 `rendered_json`，不阻断）。
- 响应 `AnnotationDiagramVO{layoutJson, layoutVersion, diagramHash?, savedAt}`；不写幂等表；不写审计。
- 错误汇总：401；403 `FORBIDDEN_NOT_MEMBER`/`FORBIDDEN_NOT_ANNOTATOR`；404 `NOT_FOUND_TASK_DOCUMENT`；409 `CONFLICT_DRAFT_NOT_FOUND`/`CONFLICT_STATE_TRANSITION_NOT_ALLOWED`/`CONFLICT_STATE_DOCUMENT_LOCKED`/`CONFLICT_VERSION_STALE`；422 `VALIDATION_REQUIRED_FIELD_MISSING`/`VALIDATION_UNSUPPORTED_FORMAT`。

### (f) 并排评审 `GET …/review` 是否保留

- **按设计 6.9 保留新路径**：`GET /tasks/:taskId/documents/:documentId/review`（只读；旧 `GET /tasks/:id/review` 410 `GONE_USE_VERSIONED_ANNOTATION_API`，启用时点见 BE-Q2：归读路径批，待前端 T8+T9 清零后）；前端 FE-Q1 明确"并排数据统一用 workspace columns、不调用单独 `/review`"，本接口仍按设计 D:210/D:634 提供只读复用，不阻塞前端（前端可不用）。
- 定位：canonical 并排数据是 `…/proposition-adjudication/workspace.columns` 与 `…/relation-adjudication/workspace.columns`；`/review` 供只读场景（含非裁定人成员）复用同一 columns 结构，不返回旧 `cutComparison/diffRatio/threshold` 结构（10% 差异度只由 workspace 的 `granularityHint` 提供）。
- 权限：本文书任一角色成员（`assertTaskMember`）或账号级 creator/admin → 否则 403 `FORBIDDEN_NOT_MEMBER`；404 `NOT_FOUND_TASK_DOCUMENT`。
- 阶段判定：`doc_state ∈ {PENDING_PROPOSITION_ADJUDICATION, PROPOSITION_ADJUDICATING, PROP_ADJ_SUSPENDED}` → `stage:'PROPOSITION'`，返回本轮全部 FROZEN 个人命题版本列；`doc_state ∈ {RELATION_ANNOTATING, PENDING_RELATION_ADJUDICATION, RELATION_ADJUDICATING, ADJUDICATED, EXPORTED}` → `stage:'RELATION'`，返回本轮全部 SUBMITTED 个人关系版本列；`PENDING_ANNOTATION/PROPOSITION_ANNOTATING` → `stage:'PROPOSITION'`, `columns:[]`。
- 响应 data：`{taskId, taskDocumentId, documentId, stage:'PROPOSITION'|'RELATION', docState, docVersion, currentRound, guidelineVersionId, guidelineVersionNo, singleVersionFlag:boolean, columns:[...与对应 workspace columns 同构...]}`。
- 只读：不改状态、不写审计、无幂等键。

### (g) P4 教学端点最小集（P4 细化，先按 RID 最小集）

> 结论：**P4 细化，先按 RID 最小集**；以下为 P4 开工时冻结字段的候选路径（均 `/teaching/…`，旧 `GET/POST /teaching/practice` 单数路径 P4 下线；bizCode 与字段 P4 定；角色 `teacher`/`student` + `classId` 数据归属校验；仅写 `teaching_*` 表，复用 `server/domain/*` 与 `annotation` 只读端口去标识；差异度只提示不阻断 `blocking:false`）：
- `GET /teaching/practices`（按 classId/角色列练习）、`POST /teaching/practices`（教师建练习草稿：标题/说明/标准答案来源与版本/截止/重做次数/classId）、
- `POST /teaching/practices/:practiceId/publish`（发布，scope `PRACTICE_PUBLISH` 幂等；下架/归档 `POST …/unpublish` 或 `…/archive` P4 定）、`GET /teaching/practices/:practiceId`（详情 + 标准答案版本）、
- `POST /teaching/practices/:practiceId/submissions`（学生作答提交，复用共享 domain 规则）、`GET /teaching/practices/:practiceId/submissions`（教师看作答/机器差异）、
- `POST /teaching/submissions/:submissionId/reviews`（教师复评双轨）、`GET /teaching/practices/:practiceId/stats` 与 `GET /teaching/practices/:practiceId/stats/export?format=CSV|PDF`（四维统计 + 导出）。

### (h) `GET /auth/me` 最终字段

```
{ id, username, displayName, email, phone, organization,
  roles: string[],            // admin/creator/annotator/adjudicator，数组
  teachingRole: 'teacher'|'student',
  canExport: boolean }        // = (users.can_export === 1) || roles.includes('creator')
```

- `canExport` 与 kernel 最终 `assertCanExport` 口径一致（账号级：`users.can_export===1` 或 `users.roles` 含 `'creator'`；admin 无 creator 且 `can_export=0` 时为 `false`）；**不含**逐任务 `tasks.created_by` 派生（见 BE-Q4 §4.1 账号级权限说明）；终以服务端 `assertCanExport` 403 `FORBIDDEN_CANNOT_EXPORT` 为准。
- 同形返回：`POST /auth/login` 的 `data.user`、`PUT /users/me` 的 `data`；`POST /auth/register` 的 `data` 为 `{id, username, displayName, roles:[], teachingRole, canExport:false}`。
- 新字段 `canExport` 在 P1/P2 即可随旧响应追加（向后兼容）；P3 随 auth/users/admin 切统一信封（`toUser` 复用）。
- 无 403/404 业务分支；401 由 `authRequired` 统一（P3 起 401 `AUTH_REQUIRED`/`AUTH_EXPIRED`/`ACCOUNT_DISABLED`）。

### (i) `GET /tasks` 与 `GET /my-tasks` 最终结构

- `GET /tasks`：`data:{items: TaskDTO[]}`（全部任务，`updated_at DESC`；`TaskDTO` 见 (a)）。
- `GET /tasks/my`（`GET /my-tasks` 为 app.js 重写别名，保留）：`data:{items: TaskDTO[]}`，仅返回当前用户是成员的任务，且**每条任务的 `taskDocuments[]` 只保留该用户有成员角色的文书（`myRoles.length > 0`）**（指定文书标注员只看到被分配文书）；无成员关系的任务不出现；`updated_at DESC`。
- 结构确认：**含 `taskDocuments[]`**（JSON 字段为 camelCase `taskDocuments`，不是 `task_documents`）；元素为 `TaskDocumentItem`，含 `taskDocumentId, documentId, sequenceNo, docState, currentRound, docVersion, activeUniquePropSetId, activeUniqueRelSetId, docCode, title, docType, caseType, detail, textLengthUtf16, reasonStart, reasonEnd, reasonStatus, myRoles[], members{annotators[], adjudicator}`。
- 过渡兼容字段（P2 起在同一 item 顶层附带，供 T13/T19 切换前旧页面只读，**不进入新契约断言**；P3/T19 后移除）：`created`(=status≠'DRAFT')、`annotationSubmitted`(=status∈{PENDING_PROPOSITION_ADJUDICATION, RELATION_ANNOTATING, PENDING_RELATION_ADJUDICATION, ADJUDICATED, EXPORTED})、`adjudicated`(=status∈{ADJUDICATED, EXPORTED})、`assignees`(首文书标注员 `'u'+userId` 数组)、`adjudicatorIds`(首文书裁定人 `'u'+userId` 数组或 `[]`)、`caseType`、`docType`、`detail`、`sourceText`(首文书 source_text)、`reasonText`、`reasonStart`、`reasonEnd`、`labelsJson:null`；多文书时上述旧字段以 `sequenceNo=1` 的文书为准。
- 错误：401；`GET /tasks/:taskId` 404 `NOT_FOUND_TASK`；列表接口无其它业务错误。

---

## BE-Q2 旧接口 410 清单与分批启用顺序

**统一 410 响应**：HTTP 410、`{code:410, bizCode:'GONE_*', message, data:{replacementEndpoints:[...]}, traceId}`；`replacementEndpoints` 为 `string[]`，元素格式 `"METHOD /path"`（模板保留 `:taskId`、`:documentId`）；不进入业务写逻辑、不写业务审计。后端每个旧 handler 先就绪，按前端页面旧调用清零确认后分批启用（用路由装配开关按批次切换，见 `docs/plans/backend-modules.md` T3）。

> 本表即 qa 要求的冻结 `LEGACY_410` 清单（逐路径展开），与 frontend FE-Q1 对齐：**写路径 P2 批、读路径（`GET annotations/final/review`）P3 批**。

| # | method + path | bizCode（`code:410`）与 `data.replacementEndpoints` | 前端清零任务（清零后通知后端启用） | 启用阶段/时点 |
| --- | --- | --- | --- | --- |
| 1 | `PUT /tasks/:id/assignees` | `GONE_TASK_LEVEL_ASSIGNMENT`；`['PUT /tasks/:taskId/documents/:documentId/members']` | T13 | P2（T13 清零后） |
| 2 | `PUT /tasks/:id/adjudicators` | 同上 | T13 | P2 |
| 3 | `POST /tasks/bulk-assign` | 同上（按文书逐份调用成员接口） | T13 | P2 |
| 4 | `POST /tasks/bulk-adjudicators` | 同上（按文书逐份调用成员接口） | T13 | P2 |
| 5 | `PUT /tasks/:id/annotations` | `GONE_USE_VERSIONED_ANNOTATION_API`；`['GET/PUT /tasks/:taskId/documents/:documentId/proposition-versions/current','PUT …/relation-versions/current']`（……同前缀） | T8 / T10 | P2（T8+T10 清零后） |
| 6 | `POST /tasks/:id/annotations/submit` | 同上；`['POST /tasks/:taskId/documents/:documentId/proposition-versions/finalize','POST …/relation-versions/submit']` | T8 / T10 | P2 |
| 7 | `POST /tasks/:id/adjudicate` | `GONE_USE_PHASED_ADJUDICATION`；`replacementEndpoints` 10 条：`GET/PUT/POST …/proposition-adjudication/{workspace\|draft\|submit}`、`POST …/proposition-adjudication/reopen-personal-finalization`、`GET/PUT/POST …/relation-adjudication/{workspace\|draft\|submit}`、`POST …/relation-adjudication/proposition-revisions`、`PUT …/relation-adjudication/diagram`、`POST …/relation-adjudication/expert-referrals` | T9 / T14 | P2（T9 命题裁定切换、旧裁定页入口退场后；关系裁定视图 T11 在 P3 接入，旧接口无等价物） |
| 8 | `POST /labels` | `GONE_LABELS_MANAGED_BY_GUIDE`；`['POST /guides','PATCH /guides/:versionId/element-types/:typeId','POST /guides/:versionId/disable']` | T8（优先：移除标注页内嵌写按钮）/ 保底 T19 | P2（T8 清零后）；若 T8 未移除则顺延 T19（P4） |
| 9 | `DELETE /labels/:code` | 同上 | 同 #8 | 同 #8 |
| 10 | `POST /exports` | `GONE_USE_TASK_EXPORT_API`；`['POST /tasks/:taskId/exports','GET /tasks/:taskId/exports','GET /exports/:exportId/download']` | T15 | **P3（与后端 T11 新导出端点同批启用）**；同批移除 `/exports` 静态目录（`GET /exports/*` 走 kernel 404 处理器） |
| 11 | `GET /tasks/:id/annotations` | `GONE_USE_VERSIONED_ANNOTATION_API`；`['GET /tasks/:taskId/documents/:documentId/proposition-versions/current','GET …/relation-versions/current','GET /tasks/:taskId/documents/:documentId/result']` | T8 / T16 | **P3 读路径批（T8+T16 清零后，不早于 P3）**——P1–P2 旧标注页/结果页"我的标注结果"仍需读 |
| 12 | `GET /tasks/:id/final` | 同上；`['GET /tasks/:taskId/documents/:documentId/result']` | T16 | **P3 读路径批（T16 清零后，与 T15/后端 T11 同批）** |
| 13 | `GET /tasks/:id/review` | 同上；`['GET /tasks/:taskId/documents/:documentId/review','…/proposition-adjudication/workspace.columns','…/relation-adjudication/workspace.columns']` | T8 / T9 | **P3 读路径批（T8+T9 清零后；若提前完成可提前，不早于清零）** |
| 14 | `GET /teaching/practice`、`POST /teaching/practice` | P4 教学模块上线时定为 410 或 404（不套用现有 4 个 `GONE_*`；前端现未调用，旧表已归档 `teaching_practices_legacy`） | T18 | P4 |

**确认项**

1. **确认旧 annotations 410 使用新登记 `GONE_USE_VERSIONED_ANNOTATION_API`**：是（B2 已接受）。需写入 `server/kernel/http/errors.js` 的 `BIZ_CODE_HTTP` 410 组（kernel 最终答复的 59 码表尚未含此码，标注"待 lead/backend 定"；按 B2 登记为第 60 码，HTTP 410）并同步设计表 6-8/docs 回写；`code:410`、`data.replacementEndpoints` 按上表 #5/#6/#11/#12/#13。
2. **`POST /exports` 与 P3 新导出同批**：确认（#10；与后端 T11/前端 T15 同批，handler 先就绪、旧实现保留到该批）。
3. **批次顺序**：P2 写操作批（#1–4 T13；#5–6 T8+T10；#7 T9/T14；#8–9 T8 优先/顺延 T19）→ P3 导出与读路径批（#10 T15；#11 T8+T16；#12 T16；#13 T8+T9）→ P4 #14（T18）。批开关可回退；每批启用前用旧路径回归确认不误伤未切换页面。
4. **保留路由切统一信封时点 P3（后端 T12）**，与前端 T17/T19 同窗；此前 P1–P2 保持旧 `{code,message,data}`（成功 `code:0`；失败 `fail()` 默认 HTTP 200 + `code:1` 仍存在）。`/health`：P1–P2 保持 `{code:0,message:'ok',data:{ts}}` HTTP 200（`code===0` 不变），P3 切 `{code:0,bizCode:'OK',message:'ok',data:{ts},traceId}` HTTP 200（答 qa QA-Q2②）。P3 同时：`admin.js` 非管理员/指南写 403 统一 `FORBIDDEN_NOT_GUIDE_ADMIN`（表 6-8 唯一 admin 拒绝码，语义扩为"非系统管理员"，docs 注记）；`admin.js` 审计写/查改 `AuditService`/新列（与 db 切表同批，见 BE-Q4/Q5）；旧 `utils/response.js` 引用清零后删除。未知路由 404/500 自 P2 起走 kernel/http 处理器（旧保留路由在 P3 前仍旧信封）。前端 T1 拦截器已兼容 `code===0` 且可解析 `bizCode/traceId`。
5. **不列入 410 的旧路径**：`POST /tasks/:id/reset`、`PUT /tasks/:id`（改新语义，见 BE-Q1(a)）、`POST /documents/parse`、`POST /documents/extract-reason`（保留改造，见 BE-Q1(d)）、`GET /labels`、`GET /tasks/:id/labels`（只读保留，见 BE-Q1(c)）、`POST /tasks`（仅入参收紧，不 410）。
6. **读路径顺延**：`GET /tasks/:id/annotations`、`GET /tasks/:id/final`、`GET /tasks/:id/review` 归 P3 读路径批（与 frontend FE-Q1 对齐；P1–P2 旧实现继续提供旧 DTO，旧库连接期）；登记为对设计 6.9（D:634）"旧 annotations 路径 P2 起 410"的时序细化（BE-Q6 C 表）。

---

## BE-Q3 `PropositionAdjudicationResultVO` 最终字段与 TC-16 `data.issues` 形状

### `PropositionAdjudicationResultVO`（最终冻结；设计表 7-1 只列 3 字段，表 6-4b 未列该 DTO，按 `RelationAdjudicationResultVO` 对称补齐并经 lead 按 B1 默认口径接受）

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

### 422 校验失败 `data` 形状（统一约定）

- 条目/动作/理由/命题区间类（`AdjudicationService.validateItems` 等）：`data = { issues: ValidationIssue[] }`，顶层 `bizCode = issues[0].bizCode`。`ValidationIssue` 基字段（表 6-4b）：`{bizCode(必填), itemKey?, targetKey?, path?, field?, detail?, minLength?, actualLength?}`；动作类 issue 允许附加 `action?: string`。`itemKey` = 请求条目里的 `targetKey`；`targetKey` = 被判定/引用的候选键（可与 itemKey 不同，如 RESOLVE_RELABEL 引用的键）。
- 关系结构类（`RelationValidator.validate(stage:'F4', mode:'SUBMIT')` 失败）：`data = ValidationReport{ok:false, issues: ValidationIssue[], warnings, normalizedRelations}`（顶层 `bizCode = issues[0].bizCode`）。
- 图示/角色类（`DiagramConsistencyChecker.check(stage:'F4')` 失败）：`data = DiagramCheckReport{consistent:false, failedChecks:[...], isolated, missingEdges, dangling, roleGraph, checks, diagramHash, bizCode, ...}`；顶层 `bizCode = report.bizCode`（优先级 `VALIDATION_EMPTY_RELATION_NOT_DECLARED` > `VALIDATION_ROLE_GRAPH_INVALID` > `VALIDATION_DIAGRAM_INCONSISTENT`）。
- 例：TC-UC12-11（理由过短）→ `422 VALIDATION_REASON_TOO_SHORT`，`data.issues[0] = {bizCode:'VALIDATION_REASON_TOO_SHORT', itemKey, field:'reason', minLength:10, actualLength:2, detail?}`。

### TC-UC12-16 `data.issues` 形状约定（AUTO_PASS 携带 reason → `422 VALIDATION_ACTION_NOT_ALLOWED`）

```json
{
  "issues": [{
    "bizCode": "VALIDATION_ACTION_NOT_ALLOWED",
    "itemKey": "<请求条目的 targetKey>",
    "targetKey": "<同上>",
    "field": "reason",
    "detail": "AUTO_PASS 不允许携带 reason",
    "action": "AUTO_PASS",
    "reason": "must be empty"
  }]
}
```

- 顶层 `bizCode='VALIDATION_ACTION_NOT_ALLOWED'`、HTTP 422、`code:422`；`issues[0].bizCode` 与顶层一致；`issues[0].itemKey` 为请求条目 `targetKey`。
- 在 `ValidationIssue` 基字段之上，仅本类校验附加 `action:'AUTO_PASS'` 与固定字符串 `reason:'must be empty'`（满足表 7-1 TC-16 断言且不破坏 `ValidationIssue` 基字段）；`action` 字段为动作类 issue 通用可选键。`issues` 只列出违规条目（其余合法条目不产生 issue）；整个事务回滚、无幂等记录、审计 `RELATION_ADJUDICATION/FAILED`。
- 其余动作非法（TC-UC12-17g：PROPOSITION 条目用 `RESOLVE_RELABEL`）用同族形状：`{bizCode:'VALIDATION_ACTION_NOT_ALLOWED', itemKey, targetKey, field:'action', action:'RESOLVE_RELABEL', detail}`（不带 `reason` 固定键）。
- qa 断言建议（对应 qa QA-Q2⑥ 口径）：TC-11/17 按 `ValidationIssue` 字段精确断言；TC-16 主判据为 `HTTP 422` + `code:422` + `bizCode='VALIDATION_ACTION_NOT_ALLOWED'` + `data.issues[0].itemKey === 请求条目 targetKey` + 回滚 DB 断言 + 审计 `RELATION_ADJUDICATION/FAILED`；上述 `action/reason` 为我方稳定输出（非表 6-4b `ValidationIssue` 基字段），供 qa 记 `tests/GAPS.md`（GAP-003）跟踪，确认后可直接加断言。

---

## BE-Q4 与 kernel 的接口确认、app.js 装配与旧审计改造

> kernel 最终答复已发布：`docs/decisions/answers/kernel-domain.md`（KD-Q1，冻结）。以下按该最终口径确认；我方此前设想的"`isTaskCreator` / `check` 文书不存在返回 null"**不再需要**（kernel 以账号级角色 + `resolveTaskDocumentId → null` 解决）；唯一需 kernel 补登记的是 `GONE_USE_VERSIONED_ANNOTATION_API` 进 410 组（见 4.5）。

### 4.1 task 模块实现 `TaskAccessPort`

- 在 `server/modules/task/service/taskAccessPort.js` 实现，经 `server/modules/task/index.js` 导出，在 `server/container.js` 注入 `createPermissionService({pool, taskAccessPort})`。
- 端口仅两个方法（kernel KD-Q1 §1.3 冻结）：
  - `resolveTaskDocumentId(taskId, documentId) → Promise<number|null>`：`SELECT id FROM task_documents WHERE task_id=? AND document_id=?`；null 由 `PermissionService` 映射 404 `NOT_FOUND_TASK_DOCUMENT`。
  - `check(userId, taskDocumentId, action) → Promise<AccessDecision>`：`AccessDecision = {allowed, reason: AccessReason|null, conflictRole:'ANNOTATOR'|null, docState, docVersion, taskStatus, roundNo}`（`taskStatus` 已由 kernel 确认增补：按 `task_documents.task_id` 查 `tasks.status` 一并返回；`allowed:true` 时 `reason:null, conflictRole:null`）。读 `task_documents` + `task_document_members`（独立性判定另查 `annotation_versions`）。kernel 调 `check` 前已先 `resolveTaskDocumentId`（文书存在）；`check` 仍做防御性兜底。
  - `action` 语义（`AccessAction` 8 值）：
    - `'VIEW'`：本文书成员（ANNOTATOR/ADJUDICATOR）→ allowed；否则 `NOT_MEMBER`。
    - `'ANNOTATE'`：成员且 `member_role='ANNOTATOR'` → allowed；非成员 `NOT_MEMBER`；成员角色不符 → `NOT_ANNOTATOR`。
    - `'OPEN'|'SAVE_DRAFT'|'SUBMIT'|'REVISE_PROPOSITION_SET'`：成员且 `member_role='ADJUDICATOR'` → allowed；非成员 `NOT_MEMBER`；成员非 ADJUDICATOR → `NOT_ADJUDICATOR`；该用户曾/正在本文书任 ANNOTATOR（`annotation_versions.annotator_id=userId` 在本文件书有记录，或脏数据成员行）→ `allowed:false, reason:'INDEPENDENCE', conflictRole:'ANNOTATOR'`。优先级 `NOT_MEMBER → NOT_ADJUDICATOR → INDEPENDENCE`（对应 TC-UC12-07a/07b/08；账号级 `users.roles` 含 `'adjudicator'/'annotator'` 的校验由 kernel 在端口通过后追加）。
    - `'MANAGE'` / `'EXPORT'`：kernel 7 方法均为**账号级**，不调用 `check` 的这两个 action；`check` 仍实现（文档级防御）：`allowed` 仅当 `userId===tasks.created_by`，否则 `NOT_CREATOR`（不决定授权结果）。
- **账号级权限口径（kernel KD-Q1 冻结，直接采用）**：
  - `assertCanCreateTask` / `assertCanManageTask`：`users.roles` 含 `'creator'` 或 `'admin'` → 通过，否则 403 `FORBIDDEN_NOT_CREATOR`；`taskId` 仅透传/回显，**不按 `tasks.created_by` 逐任务归属校验**（下文各端点"创建者或 admin"即此账号级口径）。
  - `assertCanExport`：`users.can_export===1` 或 `users.roles` 含 `'creator'` → 通过，否则 403 `FORBIDDEN_CANNOT_EXPORT`；"任务创建者"按角色 `creator` 解释（admin 无 `creator` 且 `can_export=0` 时拒绝；旧 admin 种子含 `['admin','creator']` 故默认可用）→ 与 `/auth/me.canExport` 一致（BE-Q1(h)）；登记为口径（BE-Q6 C 表）。
  - `assertCanAdjudicate` / `assertCanAnnotate` / `assertTaskMember` 经 `resolveTaskDocumentId + check`；`assertGuideAdmin` 仅 `admin`。7 方法均 `Promise<ServiceResult<T>>`：非 `inTx` 失败 resolve 失败 `ServiceResult`（不抛），`inTx:true` 失败抛 `DomainError`；失败 `data={reason, conflictRole}`（无则 null）。
- 事务内复检：`inTx:true` 时在 `withTransaction` 内再次调用 `assertCanAdjudicate({...,inTx:true})`（`try/catch DomainError`），我方不缓存结果。

### 4.2 app.js 挂载与 kernel 装配（文件归属）

| 文件 | 归属 | 职责/写法 |
| --- | --- | --- |
| `server/app.js` | backend-modules | 入口：`trust proxy`、`cors`、`express.json/urlencoded`；**kernel trace 中间件**（在路由前，写 `req.traceId`、回 `X-Trace-Id`，对旧路由也生效）；`/health`；`express.static(frontend)`；`/exports` 静态目录 P1 暂留、**P3 T11/T12 移除**；按批次挂载 10 个旧路由 + 6 个模块 router factory；`/my-tasks` 兼容重写；未知路由与异常用 **kernel/http 404/500 处理器**（P2 起新路径已就位；旧保留路由 auth/users/admin 在 P3 前仍走旧 `response.js`）。改为 `createApp(deps?)` 工厂并导出 `module.exports = app; module.exports.createApp = createApp;`，仅 `require.main === module` 时 `app.listen`（qa B5：import 不 listen；`npm start` 仍为 `node app.js`） |
| `server/container.js`（新增） | backend-modules | 唯一装配点：`pool = require('./db')`；`txKernel = createTxKernel(pool)`；`taskAccessPort`（task 模块实现）；`permissionService = createPermissionService({pool, taskAccessPort})`；`auditService = createAuditService({pool})`；`snapshotService = createSnapshotService({pool})`；`requestHash`/`assertIdempotencyKey`/`assertVersion`；`send`/`ServiceResult`/`DomainError`/`httpStatusOf`/`newTraceId`；构造 6 模块 repo→service→port→router（跨模块只注入对方 index 端口：`GuideQueryPort`、`TaskDocumentQueryPort`、`WorkflowPort`、`AnnotationQueryPort/ReadPort/ResultPort`）；`createApp({pool?, container?})` 接受测试注入的 pool/container |
| `server/db.js` | backend-modules（1 行小改） | `database: process.env.DB_NAME || 'argument_annotator_v2'`（db DB-Q3 要求 backend 补默认值）；其余 `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD`、`charset:'utf8mb4'`、`timezone:'Z'`、连接池参数不动；供 `createTxKernel(pool)` 接收；`server/.env.example` 示例改 `DB_NAME=argument_annotator_v2`、`DB_USER=laas_app` 由 backend/主 Agent 执行 |
| `server/routes/*.js` | backend-modules | `auth/users/admin` 过渡保留（P3 切信封/改造）；`labels` 留 GET；`tasks/documents` 过渡到新模块；`annotations/adjudications/exports` 仅剩 410 过渡；`teaching` 过渡到 P4；`routes/tasks.js:446` reset 旧实现随 T6 删除 |
| `server/kernel/**`、`server/domain/**` | kernel-domain | 只 `require`，不修改；`server/utils/finalVersion.js` P3 随旧裁定路由删除；`utils/response.js` P3 引用清零后删除；`server/utils/extract.js` 保留供 documents 模块调用 |

- 调用方式（按 kernel KD-Q1 最终导出名）：
  - `createTxKernel(pool)` → `{withTransaction(fn), idempotencyStore:{find(tx,{scope,scopeKey,idemKey}), save(tx,{scope,scopeKey,idemKey,requestHash,resultJson})}}`；service 一律 `withTransaction(async tx => {...})`，回调抛错或返回 `ok:false` 由内核 ROLLBACK；repo 只接收 `tx`，不 commit/rollback。
  - `requestHash({operatorId, taskId, documentId, cmd})` 在 service 内单点调用（必须复用 kernel 函数，不自写 hash）；`cmd` **整体纳入（含 `idempotencyKey`）**，`find` 比对与 `save` 写入用同一 `requestHash`；`find` 必须在状态/版本守卫之前；scopeKey 按 kernel 映射（`PROPOSITION_FINALIZE/RELATION_VERSION_SUBMIT/PROPOSITION_ADJUDICATION/RELATION_ADJUDICATION→String(taskDocumentId)`、`EXPORT→String(taskId)`、`GUIDE_PUBLISH→String(guidelineVersionId)`、`PRACTICE_PUBLISH→String(practiceId)`）。5 个提交类 scope 必带幂等键：`finalizePropositionVersion`、`submitRelationVersion`、`submitPropositionAdjudication`、`submitRelationAdjudication`、`ExportService.export`；`GUIDE_PUBLISH` 可选。
  - `AuditService`：成功 `record(tx, event)` 同事务（DB 异常上抛随事务回滚→500，不吞）；失败/拒绝在 service `catch(DomainError)` 调 `recordDeniedOutsideTx(pool, event)`；只读查阅（`GET …/result`、`GET /exports/:exportId/download`）调 `recordOutsideTx(pool, event)`（`conn` 可传 Pool 或 null，kernel 回退工厂 `pool`）；`AuditEvent` 13 字段，`entityType` 必填 ≤32、`action` ≤64、`traceId=req.traceId`、`ip=req.ip`；`traceId` 虽可省（kernel 用 AsyncLocalStorage 兜底），我方显式传。
  - `SnapshotService.freeze(tx, source)` 仅在 `submitRelationAdjudication` 事务内、`AnnotationResultPort.buildFinalSnapshotSource(tx, ctx)` 之后调用（`SnapshotSource` 9 字段含 `frozenBy:operatorId`，`contentHash`/`diagramHash` 64 位小写 hex，`diagramHash` 须计入 `contentHash` 输入）；`findActiveByDocument(conn, taskDocumentId)` 由 export 调用（传 `pool` 或事务连接）；`loadByUniqueRelationSet(conn, id)` 供查阅/复核。
  - api 层：`send(res, await service.xxx(...), req.traceId)`；预检返回失败 `ServiceResult` 时直接 `if (!p.ok) return send(res, p, req.traceId)`；`catch (err)` 时 `DomainError` 直接 `send(res, err, req.traceId)`（kernel `send` 支持 `DomainError` 分支），其它 `Error` 亦由 `send` 归 500 `INTERNAL_ERROR`（不泄露 err.message）。

### 4.3 kernel 最终接口（KD-Q1 已冻结，backend 对齐清单；缺口仅 1 项）

- `server/kernel/http`（`errors.js`/`response.js`/`handlers.js` 经 index 导出）：`BIZ_CODE_HTTP`、`httpStatusOf(bizCode)`、`DomainError(status, bizCode, data?)`（class；构造时校验 `status===httpStatusOf(bizCode)`）、`ServiceResult.ok(data, traceId?)` / `ServiceResult.fail(httpStatus, bizCode, message?, data?, traceId?)`、`newTraceId()`（32 位小写 hex）、`send(res, resultOrError, traceId)`（支持 ok/失败/DomainError/普通 Error→500 四分支）、`traceMiddleware`、`runWithTrace`、`getCurrentTraceId`、`notFoundHandler`（404，`bizCode:'NOT_FOUND_TASK'`，`data:{method,path}`）、`errorHandler`。app.js 挂载：`app.use(traceMiddleware)` + 末尾 `notFoundHandler` + `errorHandler`。
- `server/kernel/tx/index.js`：`createTxKernel(pool)` → `{withTransaction, idempotencyStore:{find, save}}`；`assertIdempotencyKey`、`requestHash`（`sha256(canonicalStringify({operatorId,taskId,documentId,cmd}))`，`cmd` 含 `idempotencyKey`）、`canonicalStringify`、`assertVersion`（抛 409 `CONFLICT_VERSION_STALE{expected,current,field}`）、`IDEMPOTENCY_SCOPES`（7 值）；`find`/`save` scope 与 scopeKey 映射见 4.2。
- `server/kernel/identity/index.js`：`createPermissionService({pool, taskAccessPort})`、`ACCESS_ACTIONS`（8 值）、`ACCESS_REASONS`（5 值）；7 方法 `assertCanAdjudicate/assertCanAnnotate/assertTaskMember/assertCanManageTask/assertCanCreateTask/assertCanExport/assertGuideAdmin`，入参统一 `({userId, taskId?, documentId?, ... , inTx?})`（`assertCanAnnotate` 的 `action` 缺省 `'ANNOTATE'`；`assertTaskMember` 的 `action` 缺省 `'VIEW'`）；预检返回 `ServiceResult`，`inTx:true` 抛 `DomainError`；口径见 4.1（`assertCanManageTask/assertCanExport` 账号级）。
- `server/kernel/audit/index.js`：`createAuditService({pool})` → `{record(tx,event), recordDeniedOutsideTx(conn,event), recordOutsideTx(conn,event)}`、`createAuditRepo`、`AUDIT_EVENT_TYPES`（10 值）、`AUDIT_RESULTS`（4 值）；`record` 返回 `{auditId}` 且 DB 异常上抛；`recordDeniedOutsideTx/recordOutsideTx` 内部 catch 仅 `console.error` 不阻断；`AuditEvent` 13 字段（`traceId` 可选、`entityType` 必填）。
- `server/kernel/snapshot/index.js`：`createSnapshotService({pool})` → `{freeze(tx, source), loadByUniqueRelationSet(conn, id), findActiveByDocument(conn, taskDocumentId)}`；`SnapshotSource` 9 字段含 `frozenBy`；`freeze` 只 INSERT、`UNIQUE(unique_relation_set_id)` 命中/1062 → `reused:true`；缺失唯一集/1452 → 404 `NOT_FOUND_UNIQUE_SET`；`SnapshotVO` 10 字段。
- `server/domain/{proposition,relation,diagram,granularity}`：`OverlapPolicy/PropositionMappingPolicy/CharRange`、`RelationValidator.validate/computeKey/detectDuplicates/detectJmConflicts/validateNestingAndLogic/validateType`、`RelationKeyPolicy`、`DiagramConsistencyChecker.check/deriveRoles`、`computePropositionGranularity/computeRelationStructureGranularity`；按 kernel KD-Q1 §1.7 的 JSDoc 字段（`ValidationIssue.bizCode`、`DiagramCheckReport.failedChecks/bizCode`、`GranularityReport`）调用，可在 P2 前用 fake 桩先行（spec §5.4 依赖清单一致）。
- **唯一需 kernel 补的缺口**：`BIZ_CODE_HTTP` 加入 **`GONE_USE_VERSIONED_ANNOTATION_API` → 410**（第 60 码，B2 已裁决；kernel 答复写作时尚标注"待 lead/backend 定"）。补登记前旧 annotations 410 handler 无法构造合法 `ServiceResult`（`DomainError`/`fail` 会抛未知码 `Error`）；请 kernel 在下一步列入 `errors.js` 410 组与 `http.test.js`。

### 4.4 旧路由 `audit_logs` 改造：归属、写法与时点

| 位置（现状） | 现状问题 | 改造（归属 backend-modules） | 事件/动作 | 时点 |
| --- | --- | --- | --- | --- |
| `server/routes/admin.js:94`（`PUT /admin/users/:id/creator`） | 按旧列 `(user_id, action, entity_type, entity_id, payload)` 写，`try/catch` 吞错；未包事务 | 用 `withTransaction` 包 roles 更新 + `auditService.record(tx, {eventType:'MEMBER_PERMISSION', action: grant?'user.creator.grant':'user.creator.revoke', operatorId:req.user.id, operatorRole:'admin', entityType:'user', entityId:targetId, before:{roles:oldRoles}, after:{roles}, result:'SUCCESS', traceId:req.traceId, ip:req.ip})`；按 I-10 同事务不吞（失败回滚 → 500 `INTERNAL_ERROR`） | `MEMBER_PERMISSION` / `user.creator.grant\|revoke` | 与 db 新 `audit_logs` 列生效/`DB_NAME` 切 v2 同批（P2 前/入口；不晚于切表）。切表前仍连旧库则保留旧实现 |
| `server/routes/admin.js:206`（`POST /admin/users/:id/deactivate`） | 旧列 INSERT，位于事务内；失败会中断事务（表已切则必 500） | 改 `auditService.record(tx, {eventType:'MEMBER_PERMISSION', action:'user.deactivate', operatorId:req.user.id, operatorRole:'admin', entityType:'user', entityId:targetId, before:{username, status}, after:{status:0}, result:'SUCCESS', traceId, ip})`；移除旧列 SQL | `MEMBER_PERMISSION` / `user.deactivate` | 同上 |
| `server/routes/admin.js:129-135`（`GET /admin/audit-logs`） | 查询旧列 `a.user_id, a.payload` 等 | 改查新列：`SELECT a.id, a.event_type, a.action, a.operator_id, u.display_name AS operator_name, a.operator_role, a.task_id, a.task_document_id, a.entity_type, a.entity_id, a.before_json, a.after_json, a.result, a.trace_id, a.ip, a.created_at FROM audit_logs a LEFT JOIN users u ON u.id=a.operator_id ORDER BY a.id DESC LIMIT ? OFFSET ?`；items 新形 `{id, eventType, action, operatorId, operatorName, operatorRole, taskId, taskDocumentId, entityType, entityId, before, after, result, traceId, ip, createdAt}`（JSON 解析 before_json/after_json），保留 `{items,total,page,pageSize}`；可选过滤 `eventType/result/taskId/operatorId`（不改旧响应外层的 `data` 结构） | 只读查询 | 同上（与写入同批切，避免新行查不出/旧列报错） |
| `server/routes/tasks.js:446`（`POST /tasks/:id/reset`） | 旧列 INSERT，`try/catch` 吞错 | T6 将 reset 迁入 task 模块并删除旧实现；新实现用 `auditService.record(tx, {eventType:'MEMBER_PERMISSION', action:'task.reset', operatorId, operatorRole, taskId, entityType:'task', entityId:taskId, before:{status, docCount}, after:{status:'DRAFT'}, result:'SUCCESS', traceId, ip})` | `MEMBER_PERMISSION` / `task.reset` | 与 T6 同批；不得晚于 db 切表 |
| `server/routes/users.js` `deactivateUserAccount`（:107-208） | 直接删 `exports/adjudications/annotation_versions/task_assignees/task_adjudicators` 及旧表 | 按 B5 改为仅 `UPDATE users SET status=0 WHERE id=?`（不删任何业务数据、不改 username；管理员不可注销，422 `VALIDATION_ACTION_NOT_ALLOWED`）；管理端注销写 `MEMBER_PERMISSION/user.deactivate`，本人注销写 `MEMBER_PERMISSION/user.deactivate.self` | `MEMBER_PERMISSION` | 与旧 audit 改造/db 切表同批（旧表名在 v2 不存在，必须同批替换） |

- 归属说明：`routes/admin.js`、`routes/tasks.js`、`routes/users.js` 的过渡改造由 backend-modules 执行（spec §1.1 路由过渡 + 本处协同约定）；`kernel/audit` 只提供 `AuditService`/`AuditRepo`，不碰路由文件。`db` 切表与上述改写必须同一部署窗口（见 BE-Q5）；在 `DB_NAME` 仍为旧库 `argument_annotator` 期间保留旧列实现。
- 另提醒：`routes/users.js` 等旧路由还引用旧表/旧列（`tasks.source_text/is_created/annotation_submitted/adjudicated/final_annotation_version_id/labels_json`、`labels`、`task_assignees`、`task_adjudicators`、`exports.download_url`、`teaching_practices`），v2 库无这些结构；**`DB_NAME` 切 v2 必须与 backend P2 模块路由切换同批**，否则旧路由将 500（见 BE-Q5 风险）。

### 4.5 对 kernel 最终答复（KD-Q1）的确认/剩余事项

- **全部确认并按此实现**：§1.1 http（`BIZ_CODE_HTTP`、`ServiceResult`/`DomainError`/`send`/`traceMiddleware`/`notFoundHandler`/`errorHandler`）；§1.2 tx（`createTxKernel(pool)`、`requestHash` 含 `idempotencyKey`、scopeKey 映射、`find` 先于状态/版本）；§1.3 identity（7 方法签名与抛错策略、账号级 `assertCanManageTask`/`assertCanExport`、`TaskAccessPort` 两方法、`AccessDecision.taskStatus`，**无 `isTaskCreator`**）；§1.4 audit（13 字段、`traceId` 上下文兜底、`record` 上抛、外置记录不阻断、`action` ≤64）；§1.5 snapshot（9 字段 `SnapshotSource`、`reused`、404 `NOT_FOUND_UNIQUE_SET`、`diagramHash` 入 `snapshot_json` 与 `content_hash`）；§1.7 domain 导出与字段（`ValidationIssue.bizCode`、`DiagramCheckReport.failedChecks/bizCode`）。
- **唯一待 kernel 补**：`GONE_USE_VERSIONED_ANNOTATION_API`（→ 410）加入 `BIZ_CODE_HTTP` 410 组与单测（B2 已裁决；kernel 答复 59 码表尚未含）。补登记前旧 annotations 410 批不启用（handler 无法构造合法 `ServiceResult`）。
- **需 docs 登记的 kernel 口径变化**（并入 BE-Q6 C 表）：① "任务创建者"按角色 `creator` 解释，`assertCanExport`/`assertCanManageTask` 为账号级（不逐任务校验 `tasks.created_by`；`admin` 无 `creator` 且 `can_export=0` 时拒绝导出/管理）；② `notFoundHandler` 复用 `NOT_FOUND_TASK`（本答复新端点 404 同口径）；③ 预检失败 resolve 失败 `ServiceResult`、`inTx:true` 复检抛 `DomainError`。

### 4.6 端点 → 审计事件映射（供 qa/文档冻结）

统一规则（I-10 + 代码 6-1 + kernel KD-Q1）：401/403 → `ACCESS_DENIED` / `action:'access.denied'` / `result:'DENIED'`（外置）；业务事件 409 `CONFLICT_PENDING_ITEMS` → `REJECTED`；422/500 → 业务事件类型 + `FAILED`；其余 409（状态/版本/草稿缺失/未形成/幂等异 hash 等）→ 业务事件类型 + `DENIED`。成功 `record(tx)` 同事务；失败/拒绝 `recordDeniedOutsideTx(pool)`；只读查阅 `recordOutsideTx(pool)`。业务事件类型仅取 10 个枚举；**标注类（命题/关系草稿保存、关系版本提交、标注布局）除 401/403 外不写审计**（9 类事件不含标注）。

| 端点/操作 | 成功（eventType / action） | 业务失败/拒绝（eventType / result） | 备注 |
| --- | --- | --- | --- |
| `POST /guides`、`POST /guides/:versionId/publish`、`PATCH /guides/:versionId/element-types/:typeId`、`POST /guides/:versionId/disable` | `GUIDELINE` / `guideline.import`、`guideline.publish`、`guideline.element-type.update`、`guideline.disable` | `GUIDELINE`（409 `DENIED`、422 `FAILED`） | 401/403 → ACCESS_DENIED |
| `PUT /tasks/:taskId/documents/:documentId/members` | `MEMBER_PERMISSION` / `member.update` | `MEMBER_PERMISSION`（409 `DENIED`、422 `FAILED`） | 同上 |
| `PUT /tasks/:taskId`（专家开关/期限变更）、`POST /tasks/:taskId/reset` | `MEMBER_PERMISSION` / `task.expert-switch.update`、`task.reset` | `MEMBER_PERMISSION`（409 `DENIED`、422 `FAILED`） | 仅确有字段变更时写 |
| `POST /tasks/:taskId/terminate` | `TASK_TERMINATE` / `task.terminate` | `TASK_TERMINATE`（409 `DENIED`、422 `FAILED`） | — |
| `PUT /admin/users/:id/creator`、`PUT /admin/users/:id/can-export`、`POST /admin/users/:id/deactivate`、`POST /users/me/deactivate` | `MEMBER_PERMISSION` / `user.creator.grant\|revoke`、`user.can-export.grant\|revoke`、`user.deactivate`、`user.deactivate.self` | `MEMBER_PERMISSION`（409/422 按映射） | 审计改造见 4.4 |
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
| 任务 CRUD / E01（`POST /tasks`、`GET/PUT /tasks/:taskId`、`POST /tasks/:taskId/submit`）、`GET /tasks`、`GET /tasks/my`、文档解析/导入/更正 reason、`GET …/review`、`GET /guides*`、`GET /labels`、`GET /tasks/:taskId/labels` | 不写业务审计 | 不写业务审计（仅 401/403 → `ACCESS_DENIED` / `access.denied` / `DENIED`） | 9 类事件无对应 |

---

## BE-Q5 与 db 的依赖确认

1. **backend 依赖面确认（与 db DB-Q3 一致）**：运行期与测试只依赖 `database/schema_v2.sql`（设计附录 B 全量 DDL，**默认 27 表**；`granularity_comparisons` 在 `database/schema_v2_optional_cache.sql` 启用后为 28 表，P4 才用，backend P1–P3 按 27 表；含唯一一份种子：`guideline_versions #1 PUBLISHED` v1.2、`guideline_element_types`（GF/GM/SM/GM-M/IS/Non=1–6，其余 7–12，含 `SM-C`）、`guideline_relation_types` S/A/J/M/I=1–5、admin 账号 `#1` 含 `['admin','creator']`、`can_export=0`）+ `database/migrations/`（仅迁移/对账参考，backend 不执行）+ `database/fixtures/*.sql`（基线 A/A′/B/C 与 C 类，固定 id 与 qa 一致）+ `database/grants/app_account_grants.sql`（P3）+（P4）`teaching_schema.sql`。不依赖旧 `database/schema.sql`/`reset.sql`/`_ddl_check.sql`，不读 `*_legacy` 表；不在 `server/` 内建表/改表/加列。表/列/约束/枚举以 `schema_v2.sql` 为唯一真源。
2. **库名不硬编码**：`server/db.js` 改动**仅 1 行**：`database: process.env.DB_NAME || 'argument_annotator_v2'`（db DB-Q3 要求 backend 补默认值）；`DB_HOST/DB_PORT/DB_USER/DB_PASSWORD`、`charset:'utf8mb4'`、`timezone:'Z'`、连接池参数不动；`server/.env.example` 示例改 `DB_NAME=argument_annotator_v2`、`DB_USER=laas_app`（backend/主 Agent 执行）。切换由主 Agent 改 `server/.env`：`DB_NAME=argument_annotator_v2`；测试库统一 `argument_annotator_v2_test`（qa `TEST_DB_*`、db `MYSQL_*` + `TEST_DB_NAME`；qa 在 require `server/app.js` 前注入 `process.env.DB_NAME=TEST_DB_NAME` + `JWT_SECRET`）；backend/qa 不连旧库 `argument_annotator`、不连非 `_test` 库。
3. **目标库无旧表/兼容视图（db DB-Q3/DB-Q4 已定）**：db 不在目标库建视图/触发器/存储过程，也不保留旧 `tasks/labels/task_assignees/...` 结构（仅 `*_legacy` 归档表，两者均不被 backend 读取）。因此：现有旧路由引用旧表/旧列（`tasks.source_text/is_created/annotation_submitted/adjudicated/final_annotation_version_id/labels_json`、`labels`、`task_assignees`、`task_adjudicators`、`audit_logs` 旧列、`exports.download_url`、`teaching_practices` 等），**`DB_NAME` 切 v2 必须与 backend P2 模块路由切换同一部署窗口**；P1 期间 app 连旧库 `argument_annotator` 保旧页面可运行（旧库只读），v2 库仅用于新模块/qa 夹具验证；若必须在 P1 于 v2 上跑旧页面需另议（当前不作为依赖）。
4. **P3 应用数据库账号（与 db DB-Q3 一致，确认）**：账号 `laas_app`（迁移/运维 root 分离），同时建 `'laas_app'@'localhost'` 与 `'laas_app'@'127.0.0.1'`（`.`env` 的 `DB_HOST=127.0.0.1`，避免 host 匹配 1045）；口令占位 `__APP_DB_PASSWORD__` 不入仓，由用户/主 Agent 设置；backend 只消费 `server/.env DB_USER/DB_PASSWORD/DB_NAME`，改名不改代码。授权：`database/grants/app_account_grants.sql`（db P3 T12 交付，root 执行）授予 `argument_annotator_v2.*` `SELECT, INSERT, UPDATE, DELETE` 后收回：**`audit_logs`、`export_snapshots`、`exports` 仅 `SELECT, INSERT`**（确认 `exports` 无需 UPDATE——BR-64 只增不查改不删）；另建议**收回 `idempotency_records` 的 `UPDATE, DELETE`**（仅 `SELECT, INSERT`，backend 不执行更新/删除；可选）；`export_snapshots`/`audit_logs` 无 UPDATE/DELETE（实测越权 1142）。backend 确有 DELETE 的：`task_document_members`、`task_documents`(reset)、`adjudication_items`(草稿整体替换)、`propositions`、`relations`、`relation_endpoints`、`annotation_versions`(改派清理 DRAFT 草稿)；其余表 UPDATE/INSERT/SELECT；不授 DDL/GRANT/FILE/SUPER，不授旧库权限。测试库 `argument_annotator_v2_test` 不使用 `laas_app`（qa 用 `TEST_DB_*` 账号）。`teaching_*` P4 另授。
5. **与 db 同批改旧 `audit_logs` 读写：确认**（db DB-Q3 5 / DB-Q5 6）。清单与写法见 BE-Q4 §4.4（`admin.js:94`、`:206`、`:129-135`、`tasks.js:446` + `users.js` deactivate 同批）；时点：新 `audit_logs` 列自 P1 `schema_v2.sql` 生效，旧行映射由迁移段 `09_audit_logs.sql` 完成；`server/` 写入/查询改造、旧 `tasks/annotations/adjudications` 路由 410，按里程碑与 db 的 `checks_p2.sql`（P2）、`app_account_grants.sql` + C 类夹具（P3）同批合入；**不可单方面先切表/先切 `DB_NAME`**（否则旧 `admin deactivate` 事务内写旧列 500、审计查询报错）。所有 `audit_logs` 写入显式带 `event_type`（无默认，strict 缺列报 1364）、`action`、`result`；应用账号不能 UPDATE/DELETE。建议 lead 在 P2 入口组织"db schema_v2 + backend 路由/审计改造"联合验证，qa 在 `argument_annotator_v2_test` 复核列与只增约束。
6. **其它确认**：文件导出/受控下载路径由 backend export 模块管理（复用现有 `server/exports` 受控目录逻辑，但不再静态暴露；`exports.file_path` 存受控相对路径含 exportId、不覆盖同名；旧 `exports.download_url` 由 export 模块按受控路由重算或置 NULL，旧静态路径不前端拼接）；`kernel/files`、`kernel/notify` kernel 未实现（默认不做），文档解析仍用现有 `unpdf/mammoth/multer`；db 无需存储过程/触发器；夹具/引导/约束测试命令以 `database/README.md` 与 db 答复为准；backend 不改 `database/`。

---

## BE-Q6 应由 docs 登记的"新增/变更契约与口径"清单

> 按 `docs-acceptance.md` DOC-Q1 的登记格式（变更项 | 类型 | 契约值 | 依据 | 影响 UC/RID/BR | 期望回写分期）。类型分三种：**已注册**＝设计已逐字/表 3-5/6.9/附录 B 登记，按分期回写（不算偏离）；**未注册补充**＝设计未给出但已按默认口径（B1–B5 等）冻结；**偏离/待回写项**＝与设计表述不同或时序调整，统一落 `docs/trace/appendix-c-mapping.md` 文末"设计偏离/补充登记（待回写项）"节，不直接改设计正文。

### A. 设计已注册（按分期回写，不属偏离）

| 项 | 契约值/落点 | 依据 | 分期 |
| --- | --- | --- | --- |
| 指南版本统一 v1.2 | `guideline_versions.version_no='v1.2'`；导出 `guideline_version` 文本快照取实际版本号 | D:109 C-02；U-01/B3 | P2 |
| 四阶段/任务 9 态/文书 11 态/15 DocEvent | 表 5-1/5-2 逐字；任务态由文书态投影 | D:298-320 C-04 | P2 |
| 多文书任务/文书级成员/数据池 | `tasks` 容器 + `task_documents` + `task_document_members` + `documents`；每文书恰 1 裁定人（`adjudicator_slot`） | D:240-247 C-08；U-R3-01 | P2 |
| 唯一命题集基线/个人关系版本端点/待重映射不阻断 | `unique_proposition_sets` FORM；关系端点指 `unique_propositions`；`PENDING_REMAP` 仅 warnings | D:112-113 C-05/C-06 | P2 |
| 空关系显式声明/BR-87 角色图/`DiagramCheckReport` 优先级 | 表 6-8 逐字 | D:497-506 C-07 | P2/P3 |
| 410 四个 `GONE_*` 与旧路径清单 | `GONE_USE_PHASED_ADJUDICATION`、`GONE_USE_TASK_EXPORT_API`、`GONE_LABELS_MANAGED_BY_GUIDE`、`GONE_TASK_LEVEL_ASSIGNMENT`；旧路径见 BE-Q2 | D:209-214、D:632-637 | P2/P3 |
| `POST /tasks/:id/adjudicate` 410 + `replacementEndpoints` | 新增 `data.replacementEndpoints` 10 条（4 命题裁定 + 6 关系裁定）；见 BE-Q2 | D:633；ADR-08 | P2 |
| 任务级导出 3 端点 + `GET …/result` + 下载写 `RESULT_VIEW` | `POST/GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`、`GET /tasks/:taskId/documents/:documentId/result` | D:418-419、D:444-445、D:610 | P3 |
| 指南 4 写端点 + `PUT /admin/users/:id/can-export` | 路径已注册；请求/响应补充见下 | D:214、D:420、D:450；表 A-1 | P2/P3 |
| 导出 `guideline_version` 文本快照、`manifest_json.snapshot_ids[]` | 只读快照、不接受 `positions` | D:610、D:637 | P3 |

### B. 设计未注册补充（已按 B1–B5 默认口径冻结）

| 项 | 契约值 | 依据 | 影响 | 分期 |
| --- | --- | --- | --- | --- |
| 新 bizCode `GONE_USE_VERSIONED_ANNOTATION_API`（410） | 旧 annotations 写路径（`PUT …/annotations`、`POST …/annotations/submit`）P2 批、读路径（`GET …/annotations`、`GET …/final`、`GET …/review`）P3 批统一 410、`code:410`；需 kernel 在 `BIZ_CODE_HTTP` 410 组登记为第 60 码（现 59 码表未含）并同步表 6-8 | B2/G-02、U-11；kernel KD-Q1 待补 | RID-F3/F4 旧路径；UC-06～09/15 | P2/P3 |
| 404/422 资源缺失口径（kernel 最终） | 不新增 404 码：写接口引用目标不存在（document/guideline/element type）用 422 `VALIDATION_TARGET_UNKNOWN`；按 id 读取不存在资源（`GET /guides/:versionId`、`GET /documents/:documentId`）用 404 + `NOT_FOUND_TASK` 通用复用（`data:{resource,id}`，与 kernel `notFoundHandler` 同口径）；若后续 lead/kernel 同意新增更语义化 404 码再替换 | kernel KD-Q1（59 码冻结、`notFoundHandler` 复用） | guide/documents/tasks 端点 | P2 |
| 任务 CRUD/E01/E14/reset 端点与字段 | `GET /tasks`、`GET /tasks/:taskId`、`POST /tasks`（不收 sourceText、不收批量）、`PUT /tasks/:taskId`、`POST /tasks/:taskId/submit`、`POST /tasks/:taskId/terminate`、`POST /tasks/:taskId/reset`、`GET /tasks/:taskId/documents/:documentId`；DTO/错误码见 BE-Q1(a) | B1/G-01、U-11 | UC-03/03.1/05；RID-F2 | P2 |
| 文书级成员端点字段 | `PUT /tasks/:taskId/documents/:documentId/members`，body `{annotatorIds, adjudicatorId}`，响应/错误见 BE-Q1(b) | B1；D:635 已注册路径 | UC-03.1/05；RID-F2-08 | P2 |
| 文档端点与改造 | `POST /documents`（body/响应）、`GET /documents`、`GET /documents/:documentId`、`PUT /tasks/:taskId/documents/:documentId/reason`、`POST /documents/parse` 增 `textLengthUtf16`、`POST /documents/extract-reason` 新 body/持久化规则（见 BE-Q1(d)） | B1；表 6-3 服务方法无 HTTP | UC-03；RID-F2-01～07 | P2 |
| guide 只读 GET DTO | `GET /guides`、`GET /guides/:versionId`（`ElementTypeDTO/RelationTypeDTO` 字段见 BE-Q1(c)）；指南写接口 body | B1/G-01 | UC-01/02；RID-F1 | P2 |
| `GET /labels` 与 `GET /tasks/:taskId/labels` 保留形态 | 均只读保留不 410；`GET /labels` 旧四数组形态；`GET /tasks/:taskId/labels` `{primary, secondary, locked:true, guidelineVersionId, versionNo}` | B1；D:212/636 | UC-02/旧页面过渡 | P2 |
| 标注布局保存路径与 DTO | `PUT /tasks/:taskId/documents/:documentId/annotation-diagram`；`AnnotationDiagramVO`；`layoutVersion` 乐观锁；阶段 owner 规则见 BE-Q1(e) | B1（frontend 建议） | UC-08/09；RID-F3-09～12 | P2 |
| `GET …/review` 保留路径/形态 | 按设计 6.9 保留新路径 `GET /tasks/:taskId/documents/:documentId/review`（返回 `{stage, columns, singleVersionFlag, ...}`，不返回旧 `cutComparison`）；前端 FE-Q1 明确并排数据统一用 workspace `columns`、不调用 `/review`，本接口仅作只读复用保留；旧 `/review` 410 归 P3 读路径批 | D:210/634；frontend B1 | UC-10/12 | P2 定义 / P3 旧路径 410 |
| `PropositionAdjudicationResultVO` 字段 | `{ok, taskId, taskDocumentId, adjudicationId, uniquePropositionSetId, revisionNo, propositionCount, mappingCount, mappingPendingCount, docStatus, taskStatus, docVersion, replayed, adjudicatedAt}` | 表 7-1 TC-UC11-10 未定义字段；B1/K12 | UC-11 TC-UC11-10 | P2 |
| 422 `data.issues` 形状与 TC-16 键 | `{issues: ValidationIssue[]}`；TC-16 issue 增 `action:'AUTO_PASS'` 与 `reason:'must be empty'`（见 BE-Q3） | K2/表 7-1 TC-16 | UC-12 TC-11/16/17 | P2 |
| `GET /auth/me` 及 auth 响应字段 | 增 `canExport`（= `users.can_export===1 || roles 含 'creator'`，与 kernel `assertCanExport` 账号级口径一致）；登录/注册/`PUT /users/me` 同形 | frontend B3；kernel KD-Q1 | T13/T15/T19 | P2 |
| 任务列表/我的任务结构 | `data:{items: TaskDTO[]}`，含 `taskDocuments[]`（`taskDocumentId, documentId, docState, myRoles, members, ...`）；`/my-tasks` 过滤为当前用户成员文书；兼容旧字段 P2–P3 临时保留（窗口见 BE-Q1(i)） | frontend B3；D:635 | T13/T19 | P2 |
| 新审计 action 命名、端点→审计事件映射与 `GET /admin/audit-logs` 新返回 | 映射表见 BE-Q4 §4.6；items `{id, eventType, action, operatorId, operatorName, operatorRole, taskId, taskDocumentId, entityType, entityId, before, after, result, traceId, ip, createdAt}`；`PUT /admin/users/:id/can-export` body `{grant: boolean}`、响应 `{ok, userId, canExport}` | 设计 §3.6/表 A-1 路径已注册，字段补充 | RID-G-02 | P2/P3 |
| P4 教学端点最小集 | 见 BE-Q1(g)；P4 细化时冻结字段/bizCode | G-10/B1 | UC-16～18 | P4 |
| 旧 `teaching/practice` 下线 | P4 教学模块上线同批；bizCode P4 定 | G-10 | UC-16～18 | P4 |

### C. 与设计偏离 / 口径变化（统一登记为"待回写项"）

| 项 | 偏离/新增口径 | 依据 | 影响 | 分期 |
| --- | --- | --- | --- | --- |
| 下载权限收窄 | 仅账号级导出资格（`users.can_export=1` 或 `users.roles` 含 `creator`；kernel KD-Q1 把"任务创建者"按角色 `creator` 解释；admin 无 creator 且 `can_export=0` 时拒绝）可调用 `POST /tasks/:taskId/exports` 与 `GET /exports/:exportId/download`；403 `FORBIDDEN_CANNOT_EXPORT`；成功下载审计 `RESULT_VIEW`；任务成员只读下载不开放；`/auth/me.canExport` 同口径 | D:418 与 D:444 不一致；B4/G-05、U-10；kernel KD-Q1 | UC-14/15；RID-F5 | P3 |
| 管理与导出为账号级权限口径 | `assertCanManageTask`/`assertCanCreateTask`：`roles` 含 `creator`/`admin`；`assertCanExport`：`can_export=1` 或 `roles` 含 `creator`；`taskId` 仅透传，不按 `tasks.created_by` 逐任务校验归属（设计"任务创建者"→ 角色 `creator`）；"非创建者改派 403"按该口径实现 | kernel KD-Q1 1.3（D-07/口径说明）；设计 D:601、D:444、D:635 | RID-F2-15、RID-F4-01、RID-F5 | P2 |
| 用户注销新语义 | `POST /users/me/deactivate`、`POST /admin/users/:id/deactivate` 仅置 `users.status=0`；不物理删任何任务/标注/裁定/导出数据、不改 username；管理员不可被注销（422 `VALIDATION_ACTION_NOT_ALLOWED`）；审计 `MEMBER_PERMISSION` | B5/G-07（现状 `users.js:107-208` 违背） | RID-G-01；UC-03 | P2/P3 |
| 任务 reset 新语义 | 仅 `DRAFT`/`PENDING_ANNOTATION` 且无 FROZEN/SUBMITTED/裁定/导出数据；否则 409；只删 `task_document_members`/`task_documents` 配置行，不物理删结果表；状态回 `DRAFT` 经 `WorkflowPort.resetToDraft`（不新增 DocEvent）；审计 `MEMBER_PERMISSION/task.reset` | B5/G-07；D:211/635 | RID-F2-11 | P2 |
| 任务 `INSERT status='DRAFT'` 写入口例外 | 仅 INSERT 视为 WorkflowPort 唯一状态写入口的显式例外；其余状态变更仍只经 `WorkflowPort.apply`/`resetToDraft` | B5/G-09 | 架构约束 ADR-04 | P2 |
| 改派与草稿归属 | 成员硬删除 + 清理其 DRAFT 个人版本 + 审计 `MEMBER_PERMISSION/member.update`；拥有 FROZEN/SUBMITTED 数据成员不可移除/改派（409 `CONFLICT_OWNER_LOCKED`）；兼任 403 `FORBIDDEN_INDEPENDENCE`；目标用户角色不符 422 `VALIDATION_ACTION_NOT_ALLOWED` | B5/G-08；D:603、D:124 | RID-F2-08；BR-50 | P2 |
| 旧 annotations 读/写路径 410 时点 | 写路径（`PUT …/annotations`、`POST …/annotations/submit`）P2 批（T8/T10 清零后）；读路径 `GET /tasks/:id/annotations`、`GET /tasks/:id/final`、`GET /tasks/:id/review` 由设计 6.9 字面"P2 起 410"调整为 **P3 读路径批**（分别随 T8+T16、T16、T8+T9 清零后；P1–P2 旧页/结果页仍依赖）；旧 `POST /exports` 与新导出同批（P3） | 分批启用时序（设计 D:634 字面 vs ADR-08 分批；frontend FE-Q1） | UC-06～09/15；前端 T8/T16 | P3 |
| 410 启用依赖前端清零 | 写路径：T8/T10（标注）、T9/T14（旧命题裁定）、T13（4 个任务级分配）、T8 优先/T19 保底（`POST/DELETE /labels`，T8 移除标注页内嵌写按钮即可清零，否则顺延 T19 P4）；读/导出：T15（`/exports`）、T16（`/final`）、T8+T9（`/review`）；T18（教学 P4） | B1/B2；frontend FE-Q1；frontend plan §4 | 旧路径过渡 | P2–P4 |
| 保留路由统一信封时点 | `auth/users/admin`、`GET /labels`、`GET /tasks/:id/labels`、`/health` 在 **P3** 切 `{code,bizCode,message,data,traceId}`；P1–P2 旧 `{code,message,data}`（`/health` 保持 `{code:0,message:'ok',data:{ts}}`；失败 `fail()` 默认 HTTP 200 code 1）；过渡期双信封，前端以 `code===0` 判成功；未知路由 404/500 自 P2 走 kernel/http（`notFoundHandler` 复用 `NOT_FOUND_TASK`） | B2/G-06；kernel KD-Q1 | 全接口 | P3 |
| admin 专属接口 403 码 | `/admin/*` 非管理员与指南写统一 403 `FORBIDDEN_NOT_GUIDE_ADMIN`（表 6-8 唯一 admin 拒绝码，语义扩为"非系统管理员"） | 表 6-8 无独立 admin 码 | RID-G-01 | P3 |
| `PUT /tasks/:taskId` 与 reason 修改状态约束 | `PUT /tasks/:taskId` 仅 `DRAFT`；`PUT …/reason` 仅 `doc_state='PENDING_ANNOTATION'` 且任务 `DRAFT/PENDING_ANNOTATION` | 保护命题/FROZEN 基线（BR-15/BR-24） | UC-03/06 | P2 |
| 旧 `PUT /tasks/:id` 重命名未创建文书语义废止 | 文书标题在数据池 `POST /documents` 定名；如需改名 T13 前再评估 `PATCH /documents/:documentId` | B1/D3 | UC-03 | P2 |
| `TaskAccessPort` 端口补充（kernel 已冻结） | 端口两方法：`resolveTaskDocumentId(taskId, documentId) → number|null`、`check(userId, taskDocumentId, action) → AccessDecision`；`AccessDecision` 增 `taskStatus:TaskStatus`（PermissionGrant 9 字段所需）；不含 `isTaskCreator`；`check` 文书不存在约定由 kernel 先 `resolveTaskDocumentId → null → 404 NOT_FOUND_TASK_DOCUMENT` 解决 | G-11/B2；kernel KD-Q1 §1.3、D-08 | RID-F4-01/07；TC-UC12-07/08 | P2 |
| `WorkflowPort.resetToDraft` 辅助 | 仅 task 模块内部使用，不新增冻结 DocEvent 枚举；保持 `UPDATE tasks/task_documents` 仅命中 WorkflowPort | B5/G-07/B2 | ADR-04 守卫 grep | P2 |
| 旧 `GET /tasks/:id/labels` 保留、旧 `GET /labels` 保留 | 不 410、不删；数据源改 v1.2 PUBLISHED 类型（annotation_enabled=1） | B1；D:212/636 | 旧页面过渡 | P2–P3 |

**回写说明**：A 表按设计分期直接回写需求/用例对应 C-02/C-04/C-05/C-06/C-07/C-08/C-09 行；B 表进入映射表"未注册补充"；C 表逐条进入 `docs/trace/appendix-c-mapping.md` 的"设计偏离/补充登记（待回写项）"并由 team-lead 确认是否回写设计 v1.1 正文（当前按约定不改设计正文，仅登记）。本答复中的 RID/UC/TC 与 `docs/specs/qa-verify.md` §2.3、kernel/backend spec 一致。

---

## 附：其他 agent 需特别注意的 3 个结论/风险

1. **`DB_NAME` 切 `argument_annotator_v2` 不能先于 backend P2 路由切换**：db 目标库不保留旧 `tasks/labels/task_assignees/audit_logs` 旧列等结构（无兼容视图），旧路由（含 `users.js` deactivate、`admin.js` 审计、`tasks.js` reset）在 v2 上会 500；`audit_logs` 旧列读写改造（`admin.js:94/206/129-135`、`tasks.js:446`）必须与 db 切表/切库同批。P1 期间 app 连旧库 `argument_annotator`（旧页面只读/可运行），v2 仅用于新模块与 qa `argument_annotator_v2_test`；切换窗口由 lead 统一排（建议与 db `checks_p2.sql` 同里程碑联合验证）。
2. **旧接口 410 与前端分批强耦合（写 P2 / 读 P3）**：各批 handler 先就绪但不提前启用；按前端清零分批——`PUT tasks/:id/annotations`、`POST …/annotations/submit`、`POST …/adjudicate`、4 个任务级分配、`POST/DELETE /labels`（T8 优先，否则 T19）在 P2 写批；`POST /exports`（T15）、`GET tasks/:id/annotations`（T8+T16）、`GET …/final`（T16）、`GET …/review`（T8+T9）在 P3 读/导出批；`GET teaching/practice` P4。与设计 6.9 字面"旧 annotations P2 起 410"的差异（读路径顺延）已登记待回写（BE-Q6 C 表）。
3. **kernel 最终口径带来的两项全组必须对齐的变化**：① `assertCanExport`/`assertCanManageTask` 为**账号级**（`can_export=1` 或 `roles` 含 `creator`；admin 无 creator 且 `can_export=0` 时拒绝导出/管理；不按 `tasks.created_by` 逐任务归属校验），`/auth/me.canExport` 必须同口径下发（`can_export===1 || roles 含 creator`），否则前端入口与 403 不一致；② kernel 59 码表尚未含 `GONE_USE_VERSIONED_ANNOTATION_API`，需按 B2 补登记为第 60 码（410 组）后旧 annotations 410 批才能启用；另新端点 404 复用 `NOT_FOUND_TASK`、写接口目标缺失用 422 `VALIDATION_TARGET_UNKNOWN`（不新增 404 码）。
