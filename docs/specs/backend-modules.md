# backend-modules 工作 Spec

> 修订记录（2026-12-28）：修正过期/错误引用与口径——§2 表设计交叉引用与 exports 410 时机、§4 阶段范围与 TC 验收、§5.2 路径精确化、§6 G-01/G-03/G-05/G-11、R-01/R-06，与设计第 5/6/7/8 章及现有代码核对一致。

> 角色：`backend-modules`（后端业务模块助手）。依据：设计文档 v1.0 `final_doc_text.txt`（下称"设计"）§3.2–3.4、§3.6、§4 ADR-01/02/03/04/05/08、§5.1、§6.1–6.9、§7.3、§8.1、§8.3；用例 UC-01～UC-18、需求冲突与默认口径（D-01～D-12、Q-01～Q-06）；现状 `server/` 代码。
> 说明：本文件为分期实施与验收依据；接口路径、方法名、bizCode、DTO 字段均逐字取自设计，设计未给出的标"待确认"，不自行发明。

## 1. 角色与职责边界

### 1.1 负责范围
- `server/modules/guide/`：`GuideService`（`importVersion` / `publish` / `upsertElementType` / `disable`）、`GuideQueryPort`（`getVersionWithTypes` / `findPublishedVersion`）、`GuidelineRepo`。
- `server/modules/task/`：`DocumentService`（`importDocument` / `correctReason` / `findByHash`）、`AssignmentPolicy.checkExclusive`、`WorkflowPort.apply`、`TaskAccessPort.check`、`TaskDocumentQueryPort`（`getTaskDocument` / `lockTaskDocument` / `switchActivePropositionSet` / `switchActiveRelationSet` / `listSubmittedVersionIds`）、`TaskDocumentRepo` / `TaskMemberRepo`。
- `server/modules/annotation/`：`AnnotationService`（`getPropositionVersion` / `savePropositionDraft` / `finalizePropositionVersion` / `getRelationVersion` / `saveRelationDraft` / `submitRelationVersion` / `saveAnnotationDiagram`）、`AnnotationQueryPort`、`AnnotationReadPort`、`AnnotationResultPort`（6 个写方法，内部 `FinalSetBuilder` 实现）、`AnnotationRepo` 族。
- `server/modules/adjudication/`：`AdjudicationService`（`getRelationWorkspace` / `saveRelationDecisions` / `submitRelationAdjudication` / `revisePropositionSet` / `saveWorkbenchDiagram` + `getPropositionWorkspace` / `savePropositionDecisions` / `submitPropositionAdjudication` / `reopenPersonalFinalization`）、`ExpertReferralService`、`PendingBlockChecker.collect`、`AdjudicationRepo` / `AdjudicationItemRepo`。
- `server/modules/export/`：`ExportService`（`export` / `listExports` / `download`）、`ResultQueryService.getFinalResult`、`ExportRepo`。
- `server/modules/teaching/`：`TeachingService`（P4，UC-16～18），只读写 `teaching_*`。
- 路由挂载与旧接口过渡：`server/app.js` 挂载、`server/routes/*.js` 的薄控制器化/410 过渡；`server/utils/finalVersion.js` 仅在 P3 随旧裁定路由一并删除。

### 1.2 模块内部分层（ADR-02）
- `api/`：取参、鉴权中间件、调本模块 service、用 kernel/http `send(res, ServiceResult, traceId)` 映射；**不写 SQL、不开事务、不判业务**。
- `service/`：编排、`withTransaction(fn)`、调端口与共享 domain；返回 `ServiceResult<T>`。
- `repo/`：唯一 SQL 位置，只接收 `tx/conn`，不 commit/rollback、不返回业务码，只访问本模块拥有的表（表归属见设计表 3-1、附录 A）。
- `index.js`：仅导出本模块端口给其他模块；跨模块禁止 import 对方 repo、禁止直接读写对方表（依赖边 E-01～E-11、E-31～E-37）。
- 不设 `/api/v1` 前缀（沿用现有根路径）；不迁 Spring Boot、不拆微服务（ADR-01）。

### 1.3 明确不碰
- 不改 `database/`（含 `schema.sql`、DDL、迁移脚本、种子数据）；不改 `frontend/`；不改 `server/domain/`、`server/kernel/`（含 `kernel/identity`、`kernel/audit`、`kernel/snapshot`、`kernel/tx`、`kernel/http`、`kernel/files`、`kernel/notify`）；不改 `docs/`（除本 spec）；不执行 git 命令（由主 Agent 统一提交）。
- 不在路由/服务中复制领域规则：命题重叠与映射用 `domain/proposition`（`OverlapPolicy`、`PropositionMappingPolicy`、`CharRange`），关系校验/判重/嵌套/J-M 用 `domain/relation`（`RelationValidator.validate`、`RelationKeyPolicy`），图示与角色用 `domain/diagram`（`DiagramConsistencyChecker.check` / `deriveRoles`），差异度用 `domain/granularity`（`computePropositionGranularity` / `computeRelationStructureGranularity`）。
- 不实现权限/审计/幂等/快照/事务/响应信封等公共能力本体，只按接口调用。

## 2. 现状接口与目标模块映射

现状：`server/app.js` 挂载 10 个路由（auth/users/labels/tasks/annotations/adjudications/documents/exports/teaching/admin），路由内直连 `pool`、直接 `UPDATE tasks`（`tasks.js:546/633/743/836`、`annotations.js:250`、`adjudications.js:125`、`documents.js:64`）。

| 旧文件（现状端点） | 目标模块 | P1/P2 过渡与新增端点 |
| --- | --- | --- |
| `auth.js`：POST /auth/login、/auth/logout、GET /auth/me、POST /auth/register | kernel+auth（保留） | 不迁入六模块；沿用现有挂载。是否切统一信封/新 bizCode 待确认（§6.1） |
| `users.js`：GET /users、PUT /users/me、PUT /users/me/password、POST /users/me/deactivate | kernel+users（保留） | 保留；`me/deactivate` 现直接删 `exports/adjudications/annotation_versions/task_assignees/task_adjudicators`（users.js:139-205），与"不物理删结果表"冲突，归属与改法待确认 |
| `labels.js`：GET /labels；POST /labels、DELETE /labels/:code | guide | GET 只读过渡（读 v1.2 已发布类型，数据形态沿用旧 `{primary, secondary, primaryCatalog, secondaryCatalog}` 还是 `GuidelineTypesDTO` 待确认）；POST/DELETE → 410 `GONE_LABELS_MANAGED_BY_GUIDE`；新增 POST /guides、POST /guides/:versionId/publish、PATCH /guides/:versionId/element-types/:typeId、POST /guides/:versionId/disable |
| `tasks.js`：GET /tasks、GET /tasks/:id/labels、GET /tasks/my（app.js 另有 /my-tasks 别名）、POST /tasks、PUT /tasks/:id、POST /tasks/:id/reset、PUT /tasks/:id/assignees、PUT /tasks/:id/adjudicators、POST /tasks/bulk-assign、POST /tasks/bulk-adjudicators | task | 任务仅容器 CRUD；POST /tasks 不收 `sourceText`（先入池）；新增 `/tasks/:taskId/documents/:documentId/members`（替换式、硬删除+审计）；4 个任务级分配接口 P2 起 410 `GONE_TASK_LEVEL_ASSIGNMENT`；`/reset` 仅 `DRAFT`/`PENDING_ANNOTATION` 且无 FROZEN/SUBMITTED/裁定/导出数据，不物理删结果表 |
| `annotations.js`：GET/PUT /tasks/:id/annotations、POST /tasks/:id/annotations/submit、GET /tasks/:id/final、GET /tasks/:id/review | annotation | 拆为 `…/proposition-versions/current`（GET/PUT）+ `…/finalize`（POST）、`…/relation-versions/current`（GET/PUT）+ `…/relation-versions/submit`（POST）、并排数据 `…/review`；结果查阅 `/tasks/:taskId/documents/:documentId/result` 归 export `ResultQueryService.getFinalResult`；旧路径 P2 起 410（旧 annotations 的 410 bizCode 设计未指定 → 待确认） |
| `adjudications.js`：POST /tasks/:id/adjudicate | adjudication | 无适配器；P2 起 410 + `data.replacementEndpoints`；P3 删除路由与 `utils/finalVersion.js`；新端点：`/tasks/:taskId/documents/:documentId/relation-adjudication/{workspace|draft|submit|proposition-revisions|diagram|expert-referrals}`、`…/proposition-adjudication/{workspace|draft|submit|reopen-personal-finalization}`（方法见设计 §6.2 表 6-1） |
| `documents.js`：POST /documents/parse、POST /documents/extract-reason | task | 解析保留（落 `documents`，`/documents/parse` 返回 `textLengthUtf16` 基准）；`extract-reason` 现直接 `UPDATE tasks`（documents.js:62-67）须改为 `DocumentService` 写 `documents.reason_start/end`；`importDocument` / `correctReason` 的 HTTP 路径设计第 6 章未注册 → 待确认 |
| `exports.js`：POST /exports；app.js:32 静态 `/exports` | export | POST /exports 下线 410 `GONE_USE_TASK_EXPORT_API`（handler 先就绪，实际启用随 P3 新导出端点同批上线，见 §4）；移除静态目录；新增 POST/GET `/tasks/:taskId/exports`、GET `/exports/:exportId/download`（受控下载） |
| `teaching.js`：GET /teaching/practice、POST /teaching/practice | teaching | P4 迁 `teaching_*` 独立表、加 teacher/student 角色与 `class_id` 校验；新教学端点/DTO 设计未注册 → 待确认 |
| `admin.js`：GET /admin/users、PUT /admin/users/:id/creator、GET /admin/audit-logs、POST /admin/users/:id/deactivate | kernel+admin（保留） | 新增 PUT `/admin/users/:id/can-export`（写 `users.can_export` 并审计 `MEMBER_PERMISSION`），归属 kernel+admin，本模块仅负责挂载/请求适配（待确认） |

旧接口 410 统一形态：HTTP 410、`code:410`、`bizCode` 取上表已登记 4 个 `GONE_*`，旧裁定接口 `data.replacementEndpoints` 列新路径。

## 3. 核心流程与状态机约束

### 3.1 四阶段与事件（设计 §5.1、表 5-1/5-2）
- 主链：命题标注（E02 `PROPOSITION_DRAFT_SAVED`、E03 `PROPOSITION_FINALIZED`）→ 命题裁定（E04 `PROPOSITION_ADJUDICATION_OPENED`、E05 `PROPOSITION_FINALIZE_REOPENED`、E06 `PROPOSITION_FINALIZE_RELOCKED`、E07 `PROPOSITION_ADJUDICATION_SUBMITTED`）→ 关系标注（E09 `RELATION_ANNOTATION_STARTED`、E10 `RELATION_VERSION_SUBMITTED`、E15 `RELATION_DRAFT_SAVED`）→ 关系裁定（E11 `RELATION_ADJUDICATION_OPENED`、E12 `RELATION_ADJUDICATION_SUBMITTED`）；另 E01 `TASK_SUBMITTED`、E08 `PROPOSITION_SET_REVISED`、E13 `TASK_EXPORTED`、E14 `TASK_TERMINATED`。
- 任务 9 态 `tasks.status`：DRAFT、PENDING_ANNOTATION、ANNOTATING、PENDING_PROPOSITION_ADJUDICATION、RELATION_ANNOTATING、PENDING_RELATION_ADJUDICATION、ADJUDICATED、EXPORTED、TERMINATED。
- 文书 11 态 `task_documents.doc_state`：PENDING_ANNOTATION、PROPOSITION_ANNOTATING、PENDING_PROPOSITION_ADJUDICATION、PROPOSITION_ADJUDICATING、PROP_ADJ_SUSPENDED、RELATION_ANNOTATING、PENDING_RELATION_ADJUDICATION、RELATION_ADJUDICATING、ADJUDICATED、EXPORTED、TERMINATED；任务态由文书态按表 5-1 映射规则同事务投影（最落后阶段；DRAFT 仅 E01 前存在）。
- 子状态：`relations.status ∈ {ACTIVE, PENDING_RELABEL, PENDING_TIE, REJECTED}`；`expert_referrals.status ∈ {PENDING, SUSPENDED, RESOLVED, WITHDRAWN}`；`annotation_versions.status ∈ {DRAFT, SUBMITTED, FROZEN, SUPERSEDED}`；`adjudications.status ∈ {DRAFT, SUBMITTED, SUSPENDED, SUPERSEDED}`；`unique_*_sets.status ∈ {FORMED, SUPERSEDED}`。

### 3.2 状态唯一写入口
- 仅 `task` 模块 `WorkflowPort.apply(tx, taskDocumentId, event, actor, payload?:{setId?}) → {taskDocumentId, docStatus, taskStatus, docVersion}` 可写 `tasks.status` / `task_documents.doc_state`；非法迁移 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`。
- annotation / adjudication / export 在各自业务事务内调用 `WorkflowPort.apply`；除 task 模块 WorkflowPort 实现外，全仓库不得出现 `UPDATE tasks/task_documents` 的状态赋值。
- 守卫要点：E01 需 ≥1 文书、每文书 ≥1 ANNOTATOR 且恰 1 ADJUDICATOR、无兼任、指南 PUBLISHED；E03/E10 全部标注版本 FROZEN/SUBMITTED（单版本视为已齐）；E11 首存草稿触发，`submit` 无草稿 409 `CONFLICT_DRAFT_NOT_FOUND`；关系裁定阶段迟到版本一律 409 `CONFLICT_STATE_NOT_RELATION_ANNOTATING`；打开工作台只读不触发 OPENED；E13 逐文书推 `EXPORTED`；E14 仅草稿/待标注且无定版/提交/裁定/导出数据。
- `TaskDocumentQueryPort.switchActivePropositionSet/switchActiveRelationSet` 只切指针不改 `doc_state`；E08 `PROPOSITION_SET_REVISED` 只切活动唯一命题集指针。

### 3.3 结果集所有权与 AnnotationResultPort（ADR-05/07）
- `annotation` 拥有 `annotation_versions`、`propositions`、`unique_proposition_sets`、`unique_propositions`、`proposition_mappings`、`unique_proposition_revisions`、`relations`、`relation_endpoints`、`unique_relation_sets`、`unique_relations`、`unique_relation_endpoints`、`diagram_layouts`。
- `adjudication` 只写 `adjudications`、`adjudication_items`、`expert_referrals` 与草稿布局（经端口）；结果集写入只能调 `AnnotationResultPort` 六方法：`commitUniquePropositionSet`、`commitUniqueRelationSet`、`reviseUniquePropositionSet`、`buildFinalSnapshotSource`、`applyRelationRemediation`、`saveWorkbenchDiagram`。端口只用调用方 `tx`，绝不 commit/rollback。
- `export` 只读 `export_snapshots`（`SnapshotService.findActiveByDocument`）生成任务级导出并聚合 `manifest_json.snapshot_ids[]`，不读活表、不接受客户端 `positions` 覆盖；`ResultQueryService.getFinalResult` 可只读 `AnnotationQueryPort.getFinalGraph` 等；不依赖 adjudication。
- `RelationValidator.validate` 按 `stage` 切档：F3（`stage:'F3'`）结构错拒、J/M 仅 warnings；F4（`stage:'F4'`，mode `SUBMIT`）全部 422 硬阻断；`DiagramConsistencyChecker.check` 失败码优先级：`VALIDATION_EMPTY_RELATION_NOT_DECLARED` > `VALIDATION_ROLE_GRAPH_INVALID` > `VALIDATION_DIAGRAM_INCONSISTENT`。

### 3.4 幂等、乐观锁、权限、审计、响应（ADR-06、§6.1/6.8）
- 校验次序固定：认证 401 → 权限预检 403 → 幂等键格式 422 → 开事务/锁 `task_documents` FOR UPDATE → 权限复检 403 → 幂等查找（先于状态/版本）→ 状态/版本 409 → 阻断集合 409 → 条目/结构校验 422 → 图示/角色硬校验 422 → 落库/快照/状态迁移/审计 → 提交。
- 幂等：提交类（`submitRelationVersion`、`finalizePropositionVersion`、`submitPropositionAdjudication`、`submitRelationAdjudication`、`ExportService.export`）必带 `Idempotency-Key`（≤64，缺失/超长 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`）；同 key 同 hash → 200 `replayed:true`（即使已裁定）；异 hash → 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；失败回滚不写记录；草稿/修订/布局用 `baseVersion` / `baseRevisionNo` / `expectedDocVersion` / `basedOnVersionIds` 乐观锁，失配 409 `CONFLICT_VERSION_STALE`，版本集合变化 409 `CONFLICT_NEW_VERSION_ARRIVED`。
- 权限：入口预检与事务内复检各一次 `PermissionService`（kernel，注入 `TaskAccessPort.check`）；403 `FORBIDDEN_NOT_MEMBER` / `FORBIDDEN_NOT_ADJUDICATOR` / `FORBIDDEN_INDEPENDENCE` / `FORBIDDEN_NOT_ANNOTATOR` / `FORBIDDEN_NOT_CREATOR` / `FORBIDDEN_CANNOT_EXPORT` / `FORBIDDEN_NOT_GUIDE_ADMIN`；成员唯一键与 `adjudicator_slot` 兜底；拥有 FROZEN/SUBMITTED 数据成员改派 409 `CONFLICT_OWNER_LOCKED`。
- 审计：成功事件同事务 `AuditService.record(tx, event)`；失败/拒绝/只读查阅用独立连接 `recordDeniedOutsideTx` / `recordOutsideTx(pool, event)`；9 类事件 `GUIDELINE、MEMBER_PERMISSION、TASK_TERMINATE、PROPOSITION_FINALIZE、PROPOSITION_ADJUDICATION、RELATION_ADJUDICATION、EXPERT_BACKFILL、EXPORT、RESULT_VIEW` + `ACCESS_DENIED`；`result`：SUCCESS / REJECTED（仅 409 `CONFLICT_PENDING_ITEMS`）/ FAILED（422、500）/ DENIED（401、403、其余 409）；401/403 用 `ACCESS_DENIED`。
- 响应信封：`{code, bizCode, message, data, traceId}`；成功一律 HTTP 200 + `code:0` + `bizCode:'OK'`；失败 `code` = HTTP 状态码；错误映射唯一出口 `kernel/http/errors.js`；旧 `utils/response.js` 的 `fail()` 默认 200 不用于新模块。
- 字符索引：UTF-16 码元闭开区间 `[start,end)`，以 `documents.text_length_utf16` 为基准；SQL 中禁止 `CHAR_LENGTH/SUBSTRING` 计算索引。
- 事务：mysql2 连接上的 `withTransaction(fn)`；repo 只收 `tx`；关键写路径先 `SELECT … FOR UPDATE` 锁 `task_documents`。

## 4. 分期实施计划（P1–P4）

> P1 主角为 db-migration / kernel-domain，本模块以"保持可启动、旧查询可读、路由挂载不破"为主；P2–P3 为本模块主战场；P4 为教学。

| 阶段 | 本模块工作 | 对应 RID / UC / TC | 依赖与未决 |
| --- | --- | --- | --- |
| P1 数据模型与基础设施 | 不动业务逻辑；核对 `app.js` 挂载在新表结构下仍可启动；为旧路由提供只读适配（若 db-migration 保留旧表/旧列只读或兼容视图）；确认 `labels` 10 行 → v1.2 `guideline_element_types` 种子可查询；旧 `/exports` 静态目录在 P1 暂留（P3 移除） | 设计 §8.1 P1 验收：`/health`、登录、任务列表、旧标注只读显示、v1.2 种子可查；BR-01～04 种子 | 依赖 db-migration 是否保留旧表只读/兼容视图（否则旧路由在 P1 即失效，待确认）；依赖 kernel-domain 的最小 `kernel/http` 与 `db` 连接约定 |
| P2 四阶段状态机与服务层 | ① task：`WorkflowPort.apply` + 15 个 DocEvent + 9 态/11 态投影；`TaskDocumentQueryPort`、`TaskAccessPort`、`AssignmentPolicy`、`DocumentService`、成员接口 `/tasks/:taskId/documents/:documentId/members`；② guide：`GuideService` 四个方法 + `GuideQueryPort`，`labels` 写接口 410；③ annotation：`AnnotationService` 命题/关系版本 current/finalize/submit、`AnnotationRepo` 族、`AnnotationResultPort` 骨架；④ adjudication：`api→service→repo` 拆分、工作台 GET 与草稿 PUT（UC-11/UC-12 workspace/draft）、命题裁定 submit 形成唯一命题集；旧裁定路由 410 + `replacementEndpoints`；⑤ 旧任务级分配接口 410、旧任务 reset 收紧、旧 annotations 路径 410（旧 `POST /exports` 410 随 P3 新导出端点同批启用，避免导出空窗） | F1（RID-F1-01～12，UC-01/02，BR-01～04）；F2（RID-F2-01～17，UC-03/03.1/05，BR-08～20/50）；F3（RID-F3-01～17，UC-06～09）；UC-11 前置；TC-UC11-10（命题裁定主链）、TC-UC12-01/07a/07b/08/14a/14b/15（状态与权限守卫） | 依赖 db-migration 全部 P1 表与 `documents/tasks/task_documents/task_document_members/guideline_*`；依赖 kernel-domain `withTransaction`、`IdempotencyStore`、`PermissionService/TaskAccessPort` 接口、`AuditService`、`domain/*`、`kernel/http/errors`；**前端同步切换新接口**（frontend-dev）否则 P2 页面不可用；旧 annotations 410 的 bizCode 待确认；任务 CRUD/terminate/成员接口路径与 DTO 未注册待确认 |
| P3 裁定硬校验、权限、快照与导出 | ① task：`TaskAccessPort`/`AssignmentPolicy` 全量接入、`TaskMemberRepo` 硬删除+审计；② adjudication：`getRelationWorkspace`/`saveRelationDecisions`/`submitRelationAdjudication` 全套（`PendingBlockChecker`、`validateItems`、`F4` 硬校验、`commitUniqueRelationSet`、`DiagramConsistencyChecker`、`buildFinalSnapshotSource`、`SnapshotService.freeze`、`IdempotencyStore`、`AuditService`）、`revisePropositionSet` + `RESOLVE_RELABEL` 清零、`saveWorkbenchDiagram`、`ExpertReferralService`；③ export：`ExportService.export/listExports/download`（只读快照、任务级、幂等、`CONFLICT_EXPORT_TASK_NOT_READY`）、`ResultQueryService.getFinalResult`（`RESULT_VIEW`）、启用旧 `POST /exports` 410；④ 移除 `app.js` 静态 `/exports` 与 `utils/finalVersion.js`；⑤ 全路由接 `PermissionService` 与 `kernel/http` 统一信封/错误码 | F4（RID-F4-01～14，UC-10～13，BR-44～60/81～84）；F5（RID-F5-01～12，UC-14/15，BR-61～68）；F3 相关（RID-F3-14/15）；TC-UC12-01～17 全部、TC-UC11-10、TC-UC14-12/13、TC-UC09-01 | 依赖 kernel-domain `PermissionService`、`AuditService`、`SnapshotService`、`IdempotencyStore`、`domain/relation`、`domain/diagram`、`domain/proposition`、`domain/granularity`、`kernel/files`；依赖 db-migration `export_snapshots/idempotency_records/adjudications/adjudication_items/expert_referrals`；`/exports/:exportId/download` 的成员只读权限与 `FORBIDDEN_CANNOT_EXPORT` 口径待统一 |
| P4 教学支持 | ① `server/modules/teaching/`：练习设计/标准答案版本/发布下架归档/临时副本、学生作答（复用共享 domain 规则与 `AnnotationQueryPort` 只读去标识）、机器差异只列不判、教师复评双轨、四维统计、10% 差异度提示、CSV/PDF 导出、针对性练习；② 仅写 `teaching_*` 独立表，加 teacher/student 与 `class_id` 校验；③ 旧 `teaching_practices` 归档 legacy | F6（RID-F6-01～20，UC-16～18，BR-69～80） | 依赖 db-migration P4 `teaching_*` DDL（设计主文未含表结构）；依赖 design 未注册的教学端点/DTO（待确认）；依赖 kernel-domain `domain/granularity` 与 `domain/*`；依赖外部班级数据只读（U-R3/范围外）；工期不足时按 RID 优先级裁剪，保 P1–P3 |

## 5. 交付物与验收标准

### 5.1 本模块交付物
- `server/modules/<6 模块>/{api,service,repo,index}.js`（repo 承载本模块 SQL；service 返回 `ServiceResult<T>`；index 暴露表 6-4 端口）。
- `server/app.js` 新挂载（无 `/api/v1`、无静态 `/exports`、旧路由 410 处理、`/my-tasks` 兼容到新任务列表）。
- `server/routes/*.js` 薄控制器/410 过渡（只保留旧 auth/users/admin 与过渡只读）。
- 与 kernel-domain、db-migration 联调所需的最小适配（不做其内部实现）。
- 每个阶段运行可用测试/自检（无测试框架时给出可复跑的 curl/脚本步骤与结果）。

### 5.2 可验证端点与 TC
- 工作台/草稿/提交/修订/图示/专家：`GET …/relation-adjudication/workspace`（只读不改状态，已裁定 200 `editable=false`）、`PUT …/draft`（首存 `baseVersion:0` 建 DRAFT version=1 并触发 E11；草稿不写幂等表）、`POST …/submit`（`Idempotency-Key` 必填；无草稿 409 `CONFLICT_DRAFT_NOT_FOUND`；成功返回 `RelationAdjudicationResultVO`）、`POST …/proposition-revisions`（仅 `RELATION_ADJUDICATING`，`baseVersion` + `baseRevisionNo`，`changeReason` ≥10 字）、`PUT …/diagram`、`POST …/expert-referrals`。
- 命题裁定：`GET …/proposition-adjudication/workspace`、`PUT …/draft`、`POST …/submit`、`POST …/reopen-personal-finalization`；标注：`GET/PUT …/proposition-versions/current`、`POST …/finalize`、`GET/PUT …/relation-versions/current`、`POST …/relation-versions/submit`。
- 导出/查阅：`POST /tasks/:taskId/exports`、`GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`、`GET /tasks/:taskId/documents/:documentId/result`。
- 指南：`POST /guides`、`POST /guides/:versionId/publish`、`PATCH /guides/:versionId/element-types/:typeId`、`POST /guides/:versionId/disable`、`GET /labels` 只读过渡。
- TC 验收基线（设计表 7-1）：P2 先过 TC-UC11-10、TC-UC12-01/07a/07b/08/14a/14b/15；P3 全量 TC-UC12-01～17、TC-UC14-12/13；F3 的 TC-UC09-01；F6 的 UC-16～18 验收标准（用例文档，TC 编号待确认）。
- 行为验收：`audit_logs` 按 §3.4 语义落 `eventType/result`；失败请求整体回滚且不写幂等记录；同 key 重放 200 `replayed:true` 且不新增业务行；同 key 异 hash 409；`grep "UPDATE tasks\|UPDATE task_documents"` 仅命中 task 模块 WorkflowPort 实现；api 文件 0 条 SQL；旧接口返回 410（旧裁定接口 `data.replacementEndpoints` 正确）。

### 5.3 依赖 db-migration 的具体接口
- 28 张表 DDL 与列名（以设计附录 B 为唯一真源，重点：`documents`、`tasks`、`task_documents`、`task_document_members`、`guideline_versions`、`guideline_element_types`、`guideline_relation_types`、`annotation_versions`、`propositions`、`unique_proposition_sets`、`unique_propositions`、`proposition_mappings`、`unique_proposition_revisions`、`relations`、`relation_endpoints`、`unique_relation_sets`、`unique_relations`、`unique_relation_endpoints`、`diagram_layouts`、`adjudications`、`adjudication_items`、`expert_referrals`、`exports`、`export_snapshots`、`idempotency_records`、`audit_logs`、`users.can_export`）。
- v1.2 指南种子（`guideline_versions` + element/relation types，IS/Non `annotation_enabled=0`）；旧表迁移/对账与 legacy 归档策略（`labels_legacy`、`relations_legacy`、`adjudications.legacy_decisions_json`、`teaching_practices` legacy）。
- 生成列/唯一索引/复合外键兜底：`formed_flag`、`adjudicator_slot`、`relations.active_dedup_key`、`unique_relation_endpoints` 复合外键、`adjudications UNIQUE(task_document_id, stage, round_no)`、`export_snapshots UNIQUE(unique_relation_set_id)`、`idempotency_records UNIQUE(scope, scope_key, idem_key)`。
- P1 是否保留旧表/只读兼容路径（供旧 GET 路由过渡）— 需要 db-migration 给出明确答复。

### 5.4 依赖 kernel-domain 的具体接口
- `kernel/tx`：`withTransaction(fn)`、`IdempotencyStore.find(tx, {scope, scopeKey, idemKey})` / `save(tx, {scope, scopeKey, idemKey, requestHash, resultJson})`。
- `kernel/identity`：`PermissionService.assertCanAdjudicate(input)`、`assertCanAnnotate`、`assertCanManageTask`、`assertCanExport`、`assertGuideAdmin`、`assertTaskMember`；`TaskAccessPort.check(userId, taskDocumentId, action) → AccessDecision`（由本模块 task 实现并注入）；`ServiceResult<T>` 与 `DomainError(status, bizCode, data?)` 类型约定。
- `kernel/audit`：`AuditService.record(tx, event)`、`recordDeniedOutsideTx(pool, event)`、`recordOutsideTx(pool, event)`，`AuditEvent` 字段按 I-10。
- `kernel/snapshot`：`SnapshotService.freeze(tx, source)`、`loadByUniqueRelationSet(conn, id)`、`findActiveByDocument(conn, taskDocumentId)`。
- `kernel/http`：`send(res, ServiceResult, traceId)`、`errors.js` bizCode → HTTP/`code` 唯一映射、`traceId` 生成。
- `kernel/files`：PDF/Word/纯文本解析、安全文件名与受控下载（`/documents/parse`、导出文件写出与 `download` 读取）。
- `server/domain`：`OverlapPolicy`、`PropositionMappingPolicy.mapBySpan/recheckAfterRevision`、`CharRange`、`RelationValidator.validate(input{relations, propositions, guideline, stage, mode, options?})` 及 `computeKey/detectDuplicates/detectJmConflicts/validateNestingAndLogic/validateType`、`RelationKeyPolicy`、`DiagramConsistencyChecker.check/deriveRoles`、`computePropositionGranularity`/`computeRelationStructureGranularity`。
- 模块格式约定（现状 CJS + JS；设计示例含 `.ts`）需与 kernel-domain 统一后再落代码。

## 6. 契约缺口 / 不一致项与风险

### 6.1 待裁决/待确认（单列，不自行发明）
1. **G-01 未注册的 HTTP 契约**：任务容器 CRUD/提交（E01）/终止（E14）与 `…/members` 的请求/响应 DTO、bizCode；旧 `GET /tasks/:id/labels` 去留；guide 只读查询 `GET`（UC-02 查阅类型定义）路径与 DTO；并排评审数据 `…/review` 的新路径、方法与 DTO；`DocumentService.importDocument/correctReason` 的 HTTP 路径（是否沿用 `/documents/*`）；P4 教学全部端点与 DTO。设计第 6 章只注册了表 6-1 核心流程路由。→ 需主 Agent/设计负责人裁决，或明确"沿用旧路径 + 新契约按设计 §6.3 方法名映射"。
2. **G-02 旧 annotations 410 的 bizCode**：§6.9 仅写"旧路径 P2 起 410"，未命名 `GONE_*`；`GONE_*` 总表只有 4 个。建议新增登记（如 `GONE_USE_VERSIONED_ANNOTATION_API`）或复用现有码，待确认。
3. **G-03 指南版本号冲突（Q-01）**：用例默认"以内页 v1.1 为准"，设计冻结默认 `v1.2`（设计首页已确认决策/§3.2/附录 A/附录 C-04）。影响 `guideline_versions.version_no` 种子、任务绑定与导出记录 `guideline_version` 文本快照；本模块按设计 v1.2 实现，需确认。
4. **G-04 U-R3-01/02/03 默认冻结口径**：每文书恰 1 名裁定人；待重映射不阻断/允许裁定中修订命题集/空关系显式豁免/`REJECTED`；10% 差异度默认参数（0.4/0.3/0.3，阈值 10，θ=0.5）。实现按默认值，若另定需改 `adjudicator_slot` 相关与 granularityHint。
5. **G-05 下载/成员权限口径**：设计 §6.2 下载"允许 canExport 或任务成员只读并写审计"，且表 6-3 已定"下载写 RESULT_VIEW"；但设计 §6.3 `ExportService.download` 与 §6.2 权限列只列 `assertCanExport`（`can_export=1` 或任务创建者）与失败码 `FORBIDDEN_CANNOT_EXPORT`，任务成员只读下载是否开放及其失败码待确认。
6. **G-06 旧接口错误信封切换时点**：保留的 auth/users/admin 等是否在 P3 统一切 `{code,bizCode,message,data,traceId}`（旧 `utils/response.js` `fail()` 默认 HTTP 200 + `code:1`），前端 `code===0` 兼容期如何过渡，待与 frontend-dev/kernel-domain 确认。
7. **G-07 用户注销/任务 reset 的删除语义**：`users.js` `POST /users/me/deactivate` 直接删任务/版本/裁定/导出数据（users.js:139-205），`tasks.js` `POST /tasks/:id/reset` 删 `exports/adjudications/annotation_versions`（tasks.js:423-430）；与"不物理删结果表、流程不可逆、改派保护"冲突。归属（users 在 kernel+admin，reset 在 task）与替代语义（仅 E14 终止，保留草稿？）需确认。
8. **G-08 成员改派后草稿归属**：硬删除无 FROZEN/SUBMITTED 数据成员时，其个人 `annotation_versions` 草稿是清理还是保留（现 tasks.js:522/607 删除）；设计只规定有定版/提交数据成员 409 `CONFLICT_OWNER_LOCKED`。
9. **G-09 任务创建 DRAFT 初始态写入**：`tasks.status=DRAFT` 无对应文书态与 DocEvent，创建任务行由 task repo 直接插入是否视为 WorkflowPort 唯一写入口的例外，待设计确认。
10. **G-10 P4 教学表结构与 BC 边界**：`teaching_*` DDL 不在主文/附录 B 主干（P4 DDL 待 db-migration 输出）；教学端仅依赖 `guide/annotation` 只读端口与 domain，需接口签名（设计仅写"见 SRS F6"）。
11. **G-11 `taskId+documentId → taskDocumentId` 解析责任**：`TaskAccessPort.check(userId, taskDocumentId, action)` 以 `taskDocumentId` 为键，而 `PermissionService.assertCanAdjudicate` 与路由入口以 `(taskId, documentId)` 为参（设计表 6-2 I-1、表 6-4）；解析由 task 模块新增方法提供还是由 kernel 注入 `TaskDocumentQueryPort` 尚未冻结（kernel spec §6.2②），T6 落地前需与 kernel-domain 确认。

### 6.2 风险
- **R-01 前端并行联调**：P2 起旧 annotations/adjudicate 路径 410（旧 `POST /exports` 随 P3 新导出端点同批 410），若 frontend-dev 未同步切新接口，页面直接不可用（§8.2 已登记）；需按页面分批切换并保可回退分支。
- **R-02 依赖未就绪**：本模块 P2/P3 强依赖 db-migration 的 28 表与 kernel-domain 的 tx/identity/audit/snapshot/http/domain；任一签名漂移会导致大面积返工。以表 6-4 端口签名与表 6-2～6-4b DTO 为冻结契约，先做接口桩/内存 fake 测试。
- **R-03 规则分叉**：F3 与 F4、教学必须共用 domain 纯函数（BR-23/39/56/82/87）；若在 service 内复制校验，会出现"同非法关系 F3 warning / F4 422"不一致（TC-UC12-13、TC-UC09-01 暴露）。
- **R-04 状态绕过**：历史路由直接 `UPDATE tasks` 的残留（tasks.js/annotations.js/adjudications.js/documents.js/users.js）必须在 P2/P3 清除，并用 grep/lint 守卫，否则任务投影与文书态不一致。
- **R-05 迁移旧数据只读**：旧 `final` 任务不可续裁/重开（Q-04/BR-68），旧裁定 `decisions_json` 无理由条目不能伪造进 `adjudication_items`；本模块不得为旧数据提供写入口。
- **R-06 设计稿小口径残余**：`buildFinalSnapshotSource(tx, ctx)` 的 `ctx` 字段仅见伪代码对象字面量（`taskId, taskDocumentId, uniqueRelationSetId, guidelineVersionId`，设计伪代码 6-1），表 6-4 未单列字段表；实现按表 6-8 与伪代码 6-1 为准并回报。
- **R-07 性能与锁**：工作台/提交均在事务内 `SELECT … FOR UPDATE task_documents`，多文书并发导出/裁定可能串行化；按设计仅锁单文书行，避免跨文书长事务。

## 7. 明确不做的事
- 不改 `database/`、`frontend/`、`server/domain/`、`server/kernel/`、`docs/`（本 spec 除外）；不执行任何 git 命令。
- 不实现公共内核（权限、审计、快照、幂等、事务、HTTP 信封/错误码映射、文件解析）与共享领域规则本体；只调用。
- 不做旧接口兼容适配器/双写（ADR-08 选 C：直接 410 + 列替代端点）；不保留 `/api/v1`；不迁 Spring Boot；不拆微服务。
- 不做自动差异判定/自动选优/评分（BR-44 人工比对，系统只并排展示）；不建专家账号（专家线下，无角色/账号）；不做班级管理/统一身份认证/短信邮件通知（范围外）；不做生产数据与教学数据回流。
- 不物理删除结果集/历史数据（`unique_*` 旧集仅 SUPERSEDED 保留；旧 `final` 任务只读）；不伪造迁移期旧裁定条目与理由。
- 不做 P4 之外的前端重构、部署脚本与迁移脚本编写（分别归 frontend-dev、主 Agent/db-migration）。
