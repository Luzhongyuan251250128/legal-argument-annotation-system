# backend-modules 工作计划

> 修订记录（2026-12-31，P4/T13 本版，backend-modules）：新增 §8 P4 交付记录——T13 教学模块全部端点落地（`TeachingService`/`TeachingRepo`/机器差异/统计/CSV·PDF 渲染），适配 db `database/teaching_schema.sql` 15 表；旧 `GET/POST /teaching/practice` 按 lead 裁决下线为 404（删除 `server/routes/teaching.js`）；`server/app.js` 静态托管改为 `frontend/dist` 优先、回退 `frontend/`；删除已零引用的 `modules/shared/notImplemented.js`；T13 状态改为已完成（裁剪口径见 spec §2.2(g)/§10.4）；验证数字更新。
>
> 修订记录（2026-12-28，本版）：按已裁决口径与六份答案更新——原 §4 B1–B5 全部转为"已裁决（2026-12-28）/冻结默认"；T1–T14 补入冻结路径/DTO/错误码/410 批次/旧 reset 与 deactivate 语义/账号级权限/`TaskAccessPort` 两方法/`resetToDraft`/审计 action 映射/测试库与切库时序；新增 T15（容器装配、切库窗口与旧 `audit_logs`/deactivate/新增 `can-export` 同批改造）；§2 顺序、§3 里程碑、§5 交接物、§6 风险已完整复核。
> 修订记录（2026-12-28，前版）：修正任务可执行性与一致性——T3 替代端点数量、T4 文件清单、T5/T6 端口方法/action 数、T8 乐观锁断言归属、T9 前置依赖、T10 验收 TC 映射、T11 旧 exports 410 启用时机、T12 admin.js 边界、B1/B2 口径与 410 切换顺序。

> 依据：`docs/specs/backend-modules.md`（契约、bizCode、DTO、验收基线以该文件与设计文档为准，本计划不复述）与 `docs/decisions/answers/{backend-modules,kernel-domain,db-migration,frontend-dev,qa-verify,docs-acceptance}.md`（下称"答案"）。
> 范围：只改 `server/modules/**`、`server/routes/**` 过渡、`server/app.js`、`server/container.js`（新增）、`server/db.js`（1 行默认库名）、`server/.env.example`、`server/utils/response.js`（P3 引用清零后删除）与 `server/utils/finalVersion.js`（P3 删除）；不改 `database/`、`frontend/`、`server/domain/`、`server/kernel/`、`docs/`（本角色 spec/plan 除外）。不执行 git 命令，由主 Agent 统一按 `backend-modules: <摘要>` 提交。

## 1. 可执行任务清单

### T1 六模块骨架与端口桩（P1，可立即开工）
- 目标：建立 `server/modules/{guide,task,annotation,adjudication,export,teaching}/{api,service,repo,index}.js` 目录骨架；`index.js` 只登记本模块端口（表 6-4 签名 JSDoc；task 的 `TaskAccessPort` 登记 `resolveTaskDocumentId` + `check` 两方法，`WorkflowPort` 登记 `apply` + `resetToDraft`）；`api` 仅取参+`send`，`service` 返回 `ServiceResult`，`repo` 只收 `tx`。`server/container.js` 可先建空壳（T15 完整装配）。
- 文件：`server/modules/*/{api,service,repo,index}.js`（新增）、`server/container.js`（骨架，可并入 T15）。
- 前置：无（签名引用 `docs/specs/backend-modules.md` §2.6 与 kernel KD-Q1，不 require 尚未存在的模块）。
- 完成：`node -e "require('./server/modules/...')"` 全部可加载；app.js 不改仍可启动；api 目录 0 条 SQL（grep 自检）。

### T2 P1 启动守护与旧读适配（P1）
- 目标：在新旧库并存期核对 `/health`、登录、任务列表、旧标注只读显示、v1.2 种子可查；`server/db.js` 改 1 行 `database: process.env.DB_NAME || 'argument_annotator_v2'`，`server/.env.example` 示例改 `DB_NAME=argument_annotator_v2`、`DB_USER=laas_app`；**P1 运行期 `server/.env` 仍 `DB_NAME=argument_annotator`（旧库只读，旧页面可运行）**，v2 库仅用于新模块/qa `argument_annotator_v2_test`；旧 `/exports` 静态目录 P1 暂留（P3 移除）；`GET /labels` 只读核验 v1.2 `annotation_enabled=1` 行（正式切 `GuideQueryPort` 在 P2 T4）。
- 文件：`server/db.js`（1 行）、`server/.env.example`、`server/routes/labels.js`（如做 P1 只读）、`server/app.js`（必要时仅做挂载顺序调整）。
- 前置：db-migration `database/schema_v2.sql`（27 表 + 种子）；kernel `db` 约定；**已裁决不要求在目标库保留旧表/兼容视图**（P1 app 连旧库）。
- 完成：P1 验收 4 项（8.1）可复现；不新增业务写逻辑；不引入新 bizCode；测试库 `argument_annotator_v2_test` 种子可查（指南 `#1` v1.2、要素类型 1–12 含 `SM-C`、关系类型 1–5、admin `#1`）。

### T3 旧接口 410 过渡层（P2→P3；handler P2 可立即编码，按前端清零分批启用）
- 目标：建统一 410 handler：HTTP 410、`code:410`、`{code:410,bizCode,message,data:{replacementEndpoints:[...]},traceId}`，逐路径按 `docs/specs/backend-modules.md` §2.3（`LEGACY_410` 14 行）注册；用 app.js 路由装配开关按批次启用/回退；不进入业务写逻辑、不写业务审计。
  - P2 写批：`PUT /tasks/:id/assignees`、`PUT /tasks/:id/adjudicators`、`POST /tasks/bulk-assign`、`POST /tasks/bulk-adjudicators` → `GONE_TASK_LEVEL_ASSIGNMENT`（代表端点 `['PUT /tasks/:taskId/documents/:documentId/members']`）；`PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit` → `GONE_USE_VERSIONED_ANNOTATION_API`（新第 60 码）；`POST /tasks/:id/adjudicate` → `GONE_USE_PHASED_ADJUDICATION`，`replacementEndpoints` 10 条（4 命题裁定 + 6 关系裁定）；`POST /labels`、`DELETE /labels/:code` → `GONE_LABELS_MANAGED_BY_GUIDE`（T8 优先清零，否则顺延 T19/P4）。
  - P3 导出/读批：`POST /exports` → `GONE_USE_TASK_EXPORT_API`（与 T11 新导出端点同批启用，避免导出空窗）；`GET /tasks/:id/annotations`、`GET /tasks/:id/final`、`GET /tasks/:id/review` → `GONE_USE_VERSIONED_ANNOTATION_API`（P3 读路径批，T8+T16 / T16 / T8+T9 清零后，不早于 P3）。
  - P4：`GET/POST /teaching/practice` 在教学模块上线时定为 410 或 404（T13）。
- 文件：`server/routes/{labels,tasks,exports,adjudications,annotations}.js`、`server/app.js`（批次开关与 410 装配）。
- 前置：kernel `kernel/http/errors.js`（`send`+映射，含第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API` 补登记）；frontend-dev 对应页面旧调用清零通知（FE-Q1 清零点）；T3 的 P3 批依赖 T11。
- 完成：curl 清单逐条 410 且 `replacementEndpoints` 正确（10 条裁定替代端点逐条核对）；`grep` 旧路径不再进入写逻辑；410 断言不产生业务审计行；每批启用前旧路径回归通过且可回退。

### T4 guide 模块（P2）
- 目标：`GuideService`（`importVersion`/`publish`/`upsertElementType`/`disable`）+ `GuideQueryPort`（`getVersionWithTypes`/`findPublishedVersion`）+ `GuidelineRepo`；端点 `GET /guides`（非 admin 仅 PUBLISHED）、`GET /guides/:versionId`（`GuidelineVersionDTO`；非 admin 读非 PUBLISHED → 403 `FORBIDDEN_NOT_GUIDE_ADMIN`；不存在 → 404 `NOT_FOUND_TASK` `data:{resource:'GUIDELINE_VERSION',id}`）、`POST /guides`、`POST /guides/:versionId/publish`、`PATCH /guides/:versionId/element-types/:typeId`、`POST /guides/:versionId/disable`；`GET /labels` 切 `GuideQueryPort`（旧四数组形态、v1.2 `annotation_enabled=1`）；`GuideQueryPort.getVersionWithTypes` 供 T6 的 `GET /tasks/:taskId/labels` 复用。
- 文件：`server/modules/guide/**`、`server/routes/labels.js`（GET 切 `GuideQueryPort`；POST/DELETE 接 T3 410）。
- 前置：db `guideline_versions`/`guideline_element_types`/`guideline_relation_types` 与种子 `#1`；kernel `withTransaction`、`PermissionService.assertGuideAdmin`、`AuditService(GUIDELINE)`、`AuditService` action `guideline.*`、`IdempotencyStore(GUIDE_PUBLISH)`。
- 完成：RID-F1/UC-02；非 admin 403 `FORBIDDEN_NOT_GUIDE_ADMIN`（读非 PUBLISHED 与全部写）；重名 409 `CONFLICT_GUIDELINE_VERSION_EXISTS`；`publish` 幂等键可选，提供时同 key 200 `replayed:true`、异 hash 409；`PATCH` `:typeId=0` 新增；IS/Non `annotation_enabled=0` 不可标注（BR-01～04）；`SM-C` 命名正确。

### T5 task 状态机与 `WorkflowPort`（P2，核心）
- 目标：实现 `WorkflowPort.apply(tx, taskDocumentId, event, actor, payload?)`，覆盖 E01～E15 全部 15 个事件、任务 9 态/文书 11 态投影（表 5-1 最落后阶段规则）、全部守卫；实现 `WorkflowPort.resetToDraft(tx, taskId, actor)`（不新增 DocEvent，仅 reset 使用）；实现 `TaskDocumentQueryPort`（5 方法，表 6-4）、`TaskDocumentRepo`/`TaskMemberRepo`；全仓库 `UPDATE tasks/task_documents` 状态赋值唯一出口；`INSERT tasks(status='DRAFT')` 作为唯一显式例外（仅 INSERT，由 task repo 创建任务使用）。
- 文件：`server/modules/task/{service/workflow*, repo/taskDocumentRepo.js, repo/taskMemberRepo.js, index.js}`。
- 前置：db `tasks`/`task_documents`/`task_document_members`/`documents`（唯一键、`adjudicator_slot`）；kernel `withTransaction`、`DomainError`；B5/G-09 已裁决。
- 完成：非法迁移 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；E01 守卫（DRAFT、≥1 文书、每文书 ≥1 ANNOTATOR 恰 1 ADJUDICATOR、无兼任、指南 PUBLISHED；错误码按 spec §2.2(a)）；E11 首存触发、裁定中迟到版本 409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`、E13 逐文书 EXPORTED、E14 收紧（DRAFT/PENDING_ANNOTATION 且无 FROZEN/SUBMITTED/裁定/导出快照数据）；`resetToDraft` 只被 reset 调用；TC-UC12-01/07a/07b/08/14a/14b/15（状态迁移与守卫部分）。

### T6 task 文档、成员、任务容器与 `TaskAccessPort`（P2）
- 目标：
  - `TaskAccessPort`（`server/modules/task/service/taskAccessPort.js`，经 task `index.js` 导出并在 `server/container.js` 注入）：`resolveTaskDocumentId(taskId, documentId)`（`SELECT id FROM task_documents WHERE task_id=? AND document_id=?`）与 `check(userId, taskDocumentId, action)`（8 action，`AccessDecision` 含 `docState/docVersion/taskStatus/roundNo`，`taskStatus` 按 `task_documents.task_id` 查 `tasks.status`；`INDEPENDENCE` 检查 `annotation_versions.annotator_id`；`MANAGE`/`EXPORT` 仅文档级防御，不决定授权）。
  - `DocumentService`（`importDocument`/`correctReason`/`findByHash`）、`AssignmentPolicy.checkExclusive`；端点 `POST /documents/parse`（增 `textLengthUtf16`）、`POST /documents`、`GET /documents`、`GET /documents/:documentId`、`PUT /tasks/:taskId/documents/:documentId/reason`、`POST /documents/extract-reason`（传 `taskId+documentId` 时以库内 `source_text` 为准经 `DocumentService.correctReason` 写 `documents.reason_start/end`，不再 `UPDATE tasks`）。
  - 成员接口 `PUT /tasks/:taskId/documents/:documentId/members`（替换式、硬删除 + 级联删除 DRAFT 个人版本 + `task_documents.version+1` + 审计 `MEMBER_PERMISSION/member.update`）。
  - 任务容器端点：`GET /tasks`、`GET /tasks/:taskId`、`GET /tasks/:taskId/documents/:documentId`、`POST /tasks`（`TaskDTO`，`status:'DRAFT'`，不收 `sourceText`/批量）、`PUT /tasks/:taskId`（仅 DRAFT；`documentIds` 整体替换配置行；专家开关/期限变更审计 `task.expert-switch.update`）、`POST /tasks/:taskId/submit`（E01）、`POST /tasks/:taskId/terminate`（E14 + `confirm:true` + 审计 `TASK_TERMINATE/task.terminate`）、`POST /tasks/:taskId/reset`（收紧语义；`WorkflowPort.resetToDraft`；审计 `MEMBER_PERMISSION/task.reset`）、`GET /tasks/my` 与 `/my-tasks` 别名（仅成员任务，`taskDocuments[]` 过滤为 `myRoles.length>0`；过渡兼容字段按 spec §2.2(i)）、`GET /tasks/:taskId/labels`（按 `tasks.guideline_version_id` 经 T4 `GuideQueryPort` 返回 `{primary,secondary,locked:true,guidelineVersionId,versionNo}`，不 410）；删除 `routes/tasks.js:446` 旧 reset 实现。
- 文件：`server/modules/task/{api,service,repo}/**`、`server/modules/task/service/taskAccessPort.js`、`server/routes/documents.js`、`server/routes/tasks.js`。
- 前置：T5、T4（`GuideQueryPort`，用于 `GET /tasks/:taskId/labels`）；db `documents`/`tasks`/`task_document_members`；kernel `PermissionService`、`AuditService`、`requestHash`/`assertVersion`；B1/B5/G-01/G-07/G-08/G-09 已裁决（路径/DTO/错误码见 spec §2.2(a)/(b)/(d)）。
- 完成：历史直接 SQL 点（`tasks.js:546/633/743/836`、`documents.js:64`）清零；有 FROZEN/SUBMITTED 数据成员改派 409 `CONFLICT_OWNER_LOCKED`；reset 仅 `DRAFT`/`PENDING_ANNOTATION` 且无定版/提交/裁定/导出快照数据，只删配置行；`POST /documents` 同 hash 409 `CONFLICT_DOCUMENT_HASH_EXISTS`；`extract-reason` 写 `documents` 不写 `tasks`；TC-UC12 权限三分支前置、RID-F2 文档用例、`TaskAccessPort` 单测（fake pool）。

### T7 annotation 命题标注（P2）
- 目标：`AnnotationService`（`getPropositionVersion`/`savePropositionDraft`/`finalizePropositionVersion`）+ 端点 `GET/PUT /tasks/:taskId/documents/:documentId/proposition-versions/current`、`POST …/proposition-versions/finalize`；repo 落 `annotation_versions`/`propositions`；调 `domain/proposition`（`OverlapPolicy`/`CharRange`）与 UTF-16 闭开区间；`finalize` 幂等键必填 + 幂等 scope `PROPOSITION_FINALIZE`/scopeKey `String(taskDocumentId)` + E03；审计 `PROPOSITION_FINALIZE/proposition.finalize`（成功同事务）/失败映射（spec §3.6）。
- 文件：`server/modules/annotation/{api,service,repo}/**`（命题部分）。
- 前置：T5；kernel `domain/proposition`、`IdempotencyStore(PROPOSITION_FINALIZE)`、`assertIdempotencyKey`、`requestHash`、`AuditService(PROPOSITION_FINALIZE)`；db `annotation_versions`/`propositions`；T6 的 `TaskAccessPort`。
- 完成：422 `VALIDATION_OVERLAP`/`OUT_OF_RANGE`/`NOT_VERBATIM` 正确（按 `ValidationIssue` 字段）；`baseVersion` 失配 409 `CONFLICT_VERSION_STALE`；`Idempotency-Key` 缺失 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`；E01 前不可标注；TC-UC06/07/08 对应 F3 验收标准（如 TC-UC06-03、TC-UC06-05、TC-UC08-01）。

### T8 annotation 关系标注、标注布局、`AnnotationResultPort` 与 `GET …/review`（P2→P3）
- 目标：`saveRelationDraft`/`submitRelationVersion`/`getRelationVersion`/`saveAnnotationDiagram`；端点 `GET/PUT …/relation-versions/current`、`POST …/relation-versions/submit`；F3 调 `RelationValidator.validate(stage:'F3')` 与 `DiagramConsistencyChecker.check(stage:'F3')`（结构错 422，J/M 仅 warning）；`AnnotationResultPort` 六方法落地（本阶段先 `commitUniquePropositionSet`、`buildFinalSnapshotSource`、`saveWorkbenchDiagram`，余下随 T10/T11 完整）；`AnnotationQueryPort`/`AnnotationReadPort`；`PUT /tasks/:taskId/documents/:documentId/annotation-diagram`（阶段 owner、`layoutVersion` 乐观锁、F3 不阻断、响应 `AnnotationDiagramVO`；不写幂等/审计）；新只读 `GET /tasks/:taskId/documents/:documentId/review`（按 spec §2.2(f)，返回 workspace 同构 columns，不返回旧 `cutComparison`；不改状态/不写审计）。
- 文件：`server/modules/annotation/{api,service,repo}/**`（关系、布局与结果集部分；review 只读服务）。
- 前置：T5、T7；kernel `domain/relation`、`domain/diagram`、`IdempotencyStore(RELATION_VERSION_SUBMIT)`；db `relations`/`relation_endpoints`/`unique_*`/`diagram_layouts`；T6 `TaskAccessPort`；kernel 领域输入已冻结（KD-Q2：`DiagramLayoutDTO`、`failedChecks` 6 id、`ValidationIssue`）。
- 完成：E09/E10/E15 迁移正确；`expectedDocVersion`/`baseVersion` 失配 409 `CONFLICT_VERSION_STALE`（`CONFLICT_NEW_VERSION_ARRIVED` 属裁定侧 `basedOnVersionIds`，见 T10）；`active_dedup_key` 唯一索引兜底；`annotation-diagram` 首存 `layoutVersion` 0/缺省写 1、失配 409 且 `field:'layoutVersion'`、无草稿 409 `CONFLICT_DRAFT_NOT_FOUND`；TC-UC09-01。

### T9 adjudication 命题裁定（P2）
- 目标：把 `adjudications.js` 拆为 `api→service→repo` 薄控制器；实现 `getPropositionWorkspace`/`savePropositionDecisions`/`submitPropositionAdjudication`/`reopenPersonalFinalization`（+ `validateItems`）；`AdjudicationRepo`/`AdjudicationItemRepo`/`PendingBlockChecker.collect`；提交调 `AnnotationResultPort.commitUniquePropositionSet` + `WorkflowPort.apply(E07)` + `AuditService(PROPOSITION_ADJUDICATION)`；返回 `PropositionAdjudicationResultVO`（spec §2.4，含 `ok, taskId, taskDocumentId, adjudicationId, uniquePropositionSetId, revisionNo, propositionCount, mappingCount, mappingPendingCount, docStatus:'RELATION_ANNOTATING', taskStatus, docVersion, replayed, adjudicatedAt`）；`reopen-personal-finalization` 审计 `PROPOSITION_FINALIZE/proposition.adjudication.reopen`；422 `data.issues` 形状按 spec §2.4（TC-16 `action:'AUTO_PASS'`、`reason:'must be empty'`）。
- 文件：`server/modules/adjudication/{api,service,repo,index}.js`、`server/routes/adjudications.js`（仅保留 T3 410 过渡）。
- 前置：T5、T6、T7；db `adjudications`/`adjudication_items`/`unique_proposition_sets`/`proposition_mappings`；kernel `PermissionService.assertCanAdjudicate`、`IdempotencyStore(PROPOSITION_ADJUDICATION)`、`AuditService`。
- 完成：TC-UC11-10（命题裁定主链：`uniquePropositionSetId` 回查、`mappingPendingCount` 等于库内 `PENDING_REMAP` 行数、`docStatus='RELATION_ANNOTATING'`、`task_documents` 指针与 `tasks.status` 投影、`PROPOSITION_ADJUDICATION` 审计）；403 `FORBIDDEN_NOT_MEMBER`/`FORBIDDEN_NOT_ADJUDICATOR`/`FORBIDDEN_INDEPENDENCE`；阻塞集 409 `CONFLICT_PENDING_ITEMS`（`REJECTED`）；E05/E06/E07；只读工作台不改状态、不写审计；`data.issues` 结构与回滚断言。

### T10 adjudication 关系裁定全套（P2→P3）
- 目标：`getRelationWorkspace`（只读，已裁定 200 `editable=false`）、`saveRelationDecisions`（`baseVersion:0` 建 DRAFT v1 并触发 E11；草稿不写幂等表）、`submitRelationAdjudication`（`Idempotency-Key` 必填、无草稿 409 `CONFLICT_DRAFT_NOT_FOUND`、`RelationValidator(stage:'F4', mode:'SUBMIT')` 422 硬阻断、`DiagramConsistencyChecker` 校验与码优先级、`commitUniqueRelationSet`、`buildFinalSnapshotSource`、`SnapshotService.freeze`、E12、`AuditService(RELATION_ADJUDICATION)`）；`revisePropositionSet`（仅 `RELATION_ADJUDICATING`，`changeReason`≥10 字，`reviseUniquePropositionSet`，`RESOLVE_RELABEL` 清零，E08）；`saveWorkbenchDiagram`；`ExpertReferralService`（`EXPERT_BACKFILL`，成功 action `expert.referral.create|backfill|withdraw`）；审计事件/action 严格按 spec §3.6（成功 `relation.adjudication.submit`、pending 409 `relation.adjudication.rejected`、401/403 `access.denied`）。
- 文件：`server/modules/adjudication/**`、`server/modules/annotation/service/annotationResultPort.js`（被调侧）。
- 前置：T5、T8（端口）、T9；db `unique_relation_sets`/`unique_relations`/`unique_relation_endpoints`/`diagram_layouts`/`unique_proposition_revisions`/`expert_referrals`/`export_snapshots`；kernel `SnapshotService.freeze`、`domain/granularity`（`granularityHint`）、`IdempotencyStore(RELATION_ADJUDICATION)`。
- 完成：TC-UC12-01～17 全量（含 04a/b/c、05a/b、07a/b、09、10a/b 专家开关与阻断、11、12、13、14a/b、15、16、17；工作台/草稿/提交/修订/图示/专家/幂等/并发/F4 422）；TC-16 主判据 `422 VALIDATION_ACTION_NOT_ALLOWED + issues[0].itemKey` + 回滚 + 审计 `RELATION_ADJUDICATION/FAILED`；`RelationAdjudicationResultVO` 字段与设计表 6-3/6-4b 一致；审计逐 TC 结果符合 spec §3.6 与 qa QA-Q2⑤。

### T11 export 与结果查阅（P3）
- 目标：`ExportService`（`export`/`listExports`/`download`）+ `ResultQueryService.getFinalResult` + `ExportRepo`；端点 `POST/GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`（受控下载，不暴露静态目录）、`GET /tasks/:taskId/documents/:documentId/result`；启用旧 `POST /exports` 410（对接 T3 handler，同批移除 `app.js` 静态 `/exports`）；只读 `export_snapshots`（`SnapshotService.findActiveByDocument`）、`manifest_json.snapshot_ids[]` 任务级聚合、`IdempotencyStore(EXPORT)`（scopeKey `String(taskId)`）、`AuditService(EXPORT/export.create)`、只读查阅/下载 `RESULT_VIEW`（`result.view`/`export.download`，`recordOutsideTx`）；下载/导出仅 `assertCanExport`（账号级 `can_export=1` 或 `roles` 含 `creator`；403 `FORBIDDEN_CANNOT_EXPORT`）；`exports` 只增不改不删（应用账号仅 `SELECT,INSERT`）；导出格式 `JSON/EXCEL/SVG/PNG/JPG`；`guideline_version` 文本快照取实际版本号（v1.2）；不接受客户端 `positions`。
- 文件：`server/modules/export/**`、`server/routes/exports.js`（410）、`server/app.js`（移除静态 `/exports`）。
- 前置：T3、T5、T10；db `exports`/`export_snapshots`/`idempotency_records`、`app_account_grants.sql`（`laas_app` 仅 `SELECT,INSERT` 于 `exports/export_snapshots/audit_logs`）；kernel `assertCanExport`、`SnapshotService`、`AuditService`；G-05 已裁决。
- 完成：TC-UC14-12/13；RID-F5；未就绪 409 `CONFLICT_EXPORT_TASK_NOT_READY`（`EXPORT/DENIED`）；不读活表、不接受客户端 `positions`；下载写审计且无权限 403 `FORBIDDEN_CANNOT_EXPORT`；静态目录已移除，旧 `GET /exports/*` 走 kernel 404。

### T12 P3 收尾与全局守卫（P3）
- 目标：删除 `utils/finalVersion.js` 与旧裁定路由（T10 完成后）；保留路由（`auth/users/admin`、`GET /labels`、`GET /tasks/:id/labels`）与 `/health` 切统一信封（`/health` → `{code:0,bizCode:'OK',message:'ok',data:{ts},traceId}` HTTP 200）；`admin.js` 非管理员与 guide 写接口统一 403 `FORBIDDEN_NOT_GUIDE_ADMIN`；全路由接入 `PermissionService` 与 `kernel/http` 统一错误码；启用旧 annotations 读路径 410（`GET annotations/final/review`，P3 读路径批，对接 T3）；`utils/response.js` 引用清零后删除；清理剩余直接 `UPDATE tasks` 与旧回退路径；联调 `laas_app` 最小权限（越权 UPDATE/DELETE `audit_logs`/`export_snapshots`/`exports` 应 1142）。
- 文件：`server/app.js`、`server/routes/{admin,users,annotations,adjudications,exports}.js`、`server/utils/finalVersion.js`（删除）、`server/utils/response.js`（引用清零后删除）。
- 前置：T3、T10、T11、T15（P3 收尾）、T4；kernel http/identity/audit 完整；frontend-dev P3 页面完成并清零 T15/T16。
- 完成：`grep "UPDATE tasks\|UPDATE task_documents" server/` 仅命中 task 模块 WorkflowPort 实现；`server/modules/**/api` 0 条 SQL；TC-UC12-01～17 全量通过；旧写路径 P2 批、旧读/导出路径 P3 批 410；旧裁定路由删除后 404（qa 更新断言并记 GAPS）。

### T13 teaching 模块（P4）——**已完成（2026-12-31，见 §8）**
- 目标：`server/modules/teaching/`：`TeachingService`，仅读写 `teaching_*`；教师/学生角色与 `class_id` 校验；按 spec §2.2(g) 最小集端点（练习/标准答案版本/发布下架归档/临时副本/学生作答/机器差异只列不判/教师复评/四维统计/10% 差异度提示/CSV·PDF 导出/针对性练习），字段/bizCode P4 冻结；复用 `domain/granularity` 与 `AnnotationQueryPort` 只读去标识；旧 `teaching_practices` 归档 legacy 只读；旧 `GET/POST /teaching/practice` P4 下线（410 或 404）。
- 文件：`server/modules/teaching/**`、`server/routes/teaching.js`。
- 前置：db-migration P4 `teaching_schema.sql`；G-01/G-10 已裁决（P4 细化最小集）；kernel `domain/granularity`；工期不足按 RID 优先级裁剪，保 P1–P3。
- 完成：RID-F6/UC-16～18 验收；差异只提示不阻断（`blocking:false`）；与生产结果表零交叉写；`teaching_*` 之外 0 写入。

### T14 阶段自检与联调回归（贯穿 P1–P4）
- 目标：每任务提交前跑可复跑的 curl/`node --test` 自检（无框架时给出脚本步骤），核对错误码/审计/幂等/回滚；配合 qa-verify 跑 TC 并修缺陷；按 `database/fixtures/` 固定 id（`#88/#42/#3/#55` 等）与夹具账号 `#8/#11/#12/#21/#99`（口令 `test123456`）做自检，不另维护夹具。
- 文件：不改测试归属外的代码；自检命令记录在阶段回复中。
- 前置：对应阶段任务完成；qa-verify 夹具/测试基线（`argument_annotator_v2_test`）；db `database/fixtures/`。
- 完成：阶段验收命令与结果、遗留问题清单随最终回复交付；无未解释 500。

### T15 容器装配、切库窗口与旧 `audit_logs`/deactivate/新增 admin 端点改造（P2 入口→P3）
- 目标：
  - `server/container.js`（新增，唯一装配点）：`pool = require('./db')`；`txKernel = createTxKernel(pool)`；`taskAccessPort`（task 模块实现）；`permissionService = createPermissionService({pool, taskAccessPort})`；`auditService = createAuditService({pool})`；`snapshotService = createSnapshotService({pool})`；`requestHash`/`assertIdempotencyKey`/`assertVersion`；`send`/`ServiceResult`/`DomainError`/`httpStatusOf`/`newTraceId`；构造 6 模块 repo→service→port→router（跨模块只注入对方 index 端口：`GuideQueryPort`、`TaskDocumentQueryPort`、`WorkflowPort`、`AnnotationQueryPort/ReadPort/ResultPort`）；`createApp({pool?, container?})` 接受测试注入的 pool/container。
  - `server/app.js`：改为 `createApp(deps?)` 工厂并导出 `module.exports = app; module.exports.createApp = createApp;`，仅 `require.main === module` 时 `app.listen`（qa QA-Q2①：import 不 listen；`npm start` 仍 `node app.js`）；挂 `traceMiddleware`（路由前，写 `req.traceId` 并回 `X-Trace-Id`，旧路由也生效）；`/health`；`express.static(frontend)`；`/exports` 静态目录 P1 暂留、P3（T11/T12）移除；按批次挂载 10 个旧路由 + 6 个模块 router；`/my-tasks` 兼容重写；未知路由 404/500 用 kernel `notFoundHandler`/`errorHandler`（P2 起；旧保留路由 P3 前仍走旧 `response.js`）。
  - 旧路由审计/注销改造（与 db 新 `audit_logs` 列生效/`DB_NAME` 切 v2 同批）：`admin.js:94`（`PUT /admin/users/:id/creator` → `withTransaction` + `AuditService.record(tx, MEMBER_PERMISSION/user.creator.grant|revoke, before/after roles)`，不吞错）；`admin.js:206`（`POST /admin/users/:id/deactivate` → `MEMBER_PERMISSION/user.deactivate`，仅 `status=0`，管理员不可注销 422 `VALIDATION_ACTION_NOT_ALLOWED`）；`admin.js:129-135`（`GET /admin/audit-logs` 改查新列，items 新形见 spec §2.5）；`routes/users.js` `deactivateUserAccount`（:107-208 → 仅 `UPDATE users SET status=0`，本人注销 `user.deactivate.self`，不删任何业务数据、不改 username）；新增 `PUT /admin/users/:id/can-export`（body `{grant:boolean}`，响应 `{ok,userId,canExport}`，审计 `MEMBER_PERMISSION/user.can-export.grant|revoke`）。
  - 切库组织：P1 运行期 `DB_NAME=argument_annotator`（旧库只读）；P2 入口把 `DB_NAME` 改 `argument_annotator_v2`，**必须与 backend P2 模块路由切换、上述 `audit_logs`/deactivate/reset 改造、db `checks_p2.sql` 同一部署窗口**；P3 切 `DB_USER=laas_app` 并验证最小权限（db `app_account_grants.sql`）。
- 文件：`server/container.js`、`server/app.js`、`server/db.js`、`server/.env.example`、`server/routes/admin.js`、`server/routes/users.js`、`server/routes/tasks.js`（与 T6 协同删除 reset 旧实现）。
- 前置：kernel `http/tx`（P1）、`identity/audit/snapshot`（P2/P3）；db `schema_v2.sql`（`audit_logs` 新列）、`migrations/checks_p2.sql`、`grants/app_account_grants.sql`（P3）；T3–T11 的 router 就绪后装配。
- 完成：`require('./server/app')` 不 listen 且 `createApp` 可注入测试 pool/container；`/health` P1–P2 旧形、P3 新形；所有 `audit_logs` 写入显式带 `event_type/action/result`，路由中无旧列 SQL 残留（`grep "user_id\|payload"` 不复现于审计读写）；`POST /users/me/deactivate` 后任务/标注/裁定/导出数据仍在；管理员注销 422；`PUT /admin/users/:id/can-export` 生效并审计；`GET /admin/audit-logs` 返回新 items；切库联合验证记录（db `checks_p2.sql` + 旧路由 500 清零）。

## 2. 分期与顺序

- **P1（T1、T2）**：只做骨架与只读保障，不改业务写逻辑；T1 可立即开工；T2 等 db `schema_v2.sql`+种子与 kernel `db` 约定；运行期仍连旧库 `argument_annotator`。
- **P2（T15 P2 部分、T3～T10）**：主战场。顺序 T15（container/app 工厂/trace/切库与旧审计改造；可与 T3/T4 并行准备）→ T3（410 开关先就绪，先启用写批）→ T5（WorkflowPort）→ T6 → T4（可与 T5 并行）→ T7 → T8 → T9 → T10。T3 的 410 实际启用排在 frontend-dev 对应页面切换之后，按页面分批：labels 写入 → 任务分配 → 命题/关系标注 → 裁定；**旧 annotations 读路径与 `POST /exports` 在 P2 不 410**（读路径保留旧实现旧 DTO，`POST /exports` 旧实现保留到 P3）。**`DB_NAME` 切 `argument_annotator_v2` 不得先于 T6/T15 路由与审计改造**，与 db `checks_p2.sql` 同里程碑联合验证。
- **P3（T10 收尾、T11、T12、T15 P3 部分）**：硬校验/快照/导出落地；启用 `POST /exports` 410 并与 T11 新导出端点同批移除静态 `/exports`；启用旧 annotations 读路径 410（T8+T16/T16/T8+T9 清零后）；保留路由与 `/health` 切统一信封、admin 403 统一码；清理 `finalVersion.js`（旧裁定路由删除）与 `utils/response.js`；切 `laas_app` 最小权限。
- **P4（T13）**：教学独立模块，仅在 P1–P3 验收通过后投入；工期不足按 RID 裁剪。
- **现在即可开工（不等新表/新裁决）**：T1（骨架）、T15（container/app 工厂与 kernel http/tx 接入，依赖 kernel P1 产物）、T3（4+1 个 `GONE_*` handler 与替代端点清单，第 60 码按 B2 已裁决；待 kernel/http 落地即接）、T4（guide 编码可依附录 B 表名与冻结 DTO 先行，联调等迁移）。T5/T7/T8 的纯规则接入与 fake 桩测试可并行准备。
- **联调顺序**：db `schema_v2.sql`+种子+夹具 → kernel P1 `http/tx`、domain → 后端 T15/T4/T5 接测试库 `argument_annotator_v2_test` → kernel P2 `identity/audit` → T6～T10 → frontend 逐页联调 → 开 P2 写批 410 → P2 入口切 `DB_NAME=argument_annotator_v2`（与 db `checks_p2.sql` 联合验证）→ P3 export/snapshot/收尾 → `laas_app`。

## 3. 里程碑与提交节奏

| 里程碑 | 任务 | 标志/验收 | 提交点（主 Agent 提交） |
| --- | --- | --- | --- |
| M1 P1 底座 | T1、T2 | 服务可启动、旧库旧页面只读可显、v2 种子可查、测试库 `argument_annotator_v2_test` 可引导 | 骨架 1 次、P1 适配 1 次 |
| M2 P2 前半 | T15（P2 装配/切库/旧审计）、T3（写批 handler + 可启写批）、T4、T5、T6 | 状态机/权限/成员/指南/任务容器/文档可跑；TC-UC12-01/07a/07b/08/14a/14b/15 状态部分；`audit_logs` 新列写入/查询可用；`DB_NAME` 切 v2 联合验证 | 每任务完成后 1 次 |
| M3 P2 后半 | T7、T8、T9、T10 | TC-UC11-10、TC-UC09-01；四阶段链路贯通；写批 410 启用 | 每任务完成后 1 次 |
| M4 P3 | T10 收尾、T11、T12、T15（P3 收尾） | TC-UC12-01～17 全量、TC-UC14-12/13；静态目录、旧裁定路由、`finalVersion.js`、`response.js` 清理；读/导出 410；统一信封；`laas_app` | export 1 次、收尾 1 次 |
| M5 P4 | T13 | RID-F6/UC-16～18 验收（可裁剪） | 按子功能 1～2 次 |

- 提交信息：`backend-modules: <动词+范围+摘要>`，例：`backend-modules: 实现 task 模块 WorkflowPort 与状态投影`。
- 每次提交只含本模块文件（显式 `git add <path>`），提交前完成自检并确认改动未越过 `server/modules/**`、`server/routes/**`、`server/app.js`、`server/container.js`、`server/db.js`、`server/.env.example`、`server/utils/{response,finalVersion}.js`；不 amend、不 push、不执行 git（由主 Agent 统一提交）。

## 4. 已裁决口径与冻结默认（2026-12-28，用户已接受；原 B1–B5）

| # | 对应 spec | 裁决（冻结默认） | 影响任务 |
| --- | --- | --- | --- |
| B1 | G-01 未注册契约 | **已裁决**：按 `docs/specs/backend-modules.md` §2.2 冻结清单（答案 BE-Q1）——任务容器 `GET /tasks`、`GET /tasks/:taskId`、`GET /tasks/:taskId/documents/:documentId`、`POST /tasks`、`PUT /tasks/:taskId`、`POST /tasks/:taskId/submit`、`POST /tasks/:taskId/terminate`、`POST /tasks/:taskId/reset`；成员 `PUT /tasks/:taskId/documents/:documentId/members`；文档 `POST /documents`、`GET /documents`、`GET /documents/:documentId`、`PUT /tasks/:taskId/documents/:documentId/reason`，`POST /documents/parse`/`extract-reason` 保留改造；布局 `PUT /tasks/:taskId/documents/:documentId/annotation-diagram`；并排评审新路径 `GET /tasks/:taskId/documents/:documentId/review` 只读保留；guide 只读 `GET /guides`、`GET /guides/:versionId`；`GET /labels`、`GET /tasks/:taskId/labels` 只读保留不 410；P4 教学按 RID 最小集（§2.2(g)）P4 细化 | T4、T6、T8、T13、T15 |
| B2 | G-02 + G-06 | **已裁决**：新增登记 `GONE_USE_VERSIONED_ANNOTATION_API`（HTTP 410，第 60 码；须同步 `kernel/http/errors.js` 与设计表 6-8 口径，待 docs 回写）；旧 annotations 写路径 P2 批、读路径 P3 批；`POST /exports` 随 P3 T11 新导出同批 410；保留路由（auth/users/admin、`GET /labels`、`GET /tasks/:id/labels`、`/health`）在 P3 切 `{code,bizCode,message,data,traceId}`；P1–P2 旧 `{code,message,data}`（`fail()` 默认 HTTP 200 + `code:1`），前端以 `code===0` 兼容 | T3、T12、T15 |
| B3 | G-03 指南版本号 | **已裁决**：按设计统一 v1.2（`guideline_versions #1` PUBLISHED，TBD-01 关闭）；导出 `guideline_version` 文本快照取实际版本号；`SM-C` 统一命名 | T2、T4、T11 |
| B4 | G-04 + G-05 | **已裁决**：U-R3-01/02/03 默认冻结（每文书恰 1 裁定人；`PENDING_REMAP` 不阻断/`PENDING_RELABEL`/`PENDING_TIE` 阻断；裁定中可修订唯一命题集；空关系显式声明+理由≥10 字；`REJECTED` 状态）；10% 差异度默认 `0.4/0.3/0.3`、阈值 `10`、θ=`0.5`、`blocking:false`；下载/导出仅账号级导出资格（`can_export=1` 或 `roles` 含 `creator`；"任务创建者"= 角色 `creator`；admin 无 `creator` 且 `can_export=0` 时导出/下载被拒，`assertCanManageTask` 仍因 `admin` 通过），403 `FORBIDDEN_CANNOT_EXPORT`，成员只读下载不开放，成功下载审计 `RESULT_VIEW`；`/auth/me.canExport` 同口径 | T5、T10、T11 |
| B5 | G-07 + G-08 + G-09 | **已裁决**：deactivate 仅置 `users.status=0`（不物理删结果数据、不改 username；管理员不可注销 422 `VALIDATION_ACTION_NOT_ALLOWED`；审计 `MEMBER_PERMISSION`）；reset 仅 `DRAFT`/`PENDING_ANNOTATION` 且无 FROZEN/SUBMITTED/裁定/导出快照数据，否则 409，只删 `task_document_members`/`task_documents` 配置行，状态经 `WorkflowPort.resetToDraft`（不新增 DocEvent），审计 `MEMBER_PERMISSION/task.reset`；改派硬删除成员行 + 级联删其本文书 DRAFT 个人版本 + 审计 `member.update`，有 FROZEN/SUBMITTED 409 `CONFLICT_OWNER_LOCKED`；`INSERT tasks(status='DRAFT')` 为 WorkflowPort 唯一写入口的显式例外（仅 INSERT）；不可逆终止用 `terminate`（E14） | T5、T6、T15 |

补充冻结（同批，答案 BE-Q4/KD-Q1）：`assertCanCreateTask`/`assertCanManageTask` 账号级（`roles` 含 `creator` 或 `admin`，不按 `tasks.created_by` 逐任务归属）；新端点 404 复用 `NOT_FOUND_TASK`、写接口引用目标缺失 422 `VALIDATION_TARGET_UNKNOWN`（不新增 404 码）；`TaskAccessPort` 两方法 `resolveTaskDocumentId`/`check`（`AccessDecision` 含 `taskStatus`，无 `isTaskCreator`）；`requestHash` 按伪代码 6-1（`cmd` 含 `idempotencyKey`）；审计 10 类事件+4 结果，`event_type` 显式提供，端点→事件映射见 spec §3.6。

## 5. 与其他 agent 的交接物

- **给 kernel-domain**：本模块实现 `TaskAccessPort`（`server/modules/task/service/taskAccessPort.js`，两方法 `resolveTaskDocumentId(taskId, documentId)`、`check(userId, taskDocumentId, action)`；`AccessDecision={allowed,reason,conflictRole,docState,docVersion,taskStatus,roundNo}`）供注入 `createPermissionService({pool, taskAccessPort})`；调用方式按 KD-Q1：`withTransaction(fn)`、`idempotencyStore.find/save`、`assertIdempotencyKey`、`requestHash({operatorId,taskId,documentId,cmd})`（整体含 `idempotencyKey`，单点调用）、`assertVersion(field,expected,current)`、`send(res,resultOrError,req.traceId)`、`AuditService.record/recordDeniedOutsideTx/recordOutsideTx`（13 字段、`traceId=req.traceId`、`ip=req.ip`）、`SnapshotService.freeze/findActiveByDocument/loadByUniqueRelationSet`、`domain/{proposition,relation,diagram,granularity}`；`ServiceResult`/`DomainError` 分支与 422/409 数据形状按 spec §2.4/§2.6；**请补登记 `GONE_USE_VERSIONED_ANNOTATION_API`（410，第 60 码）入 `BIZ_CODE_HTTP` 410 组与 `http.test.js`**（否则 T3 旧 annotations 410 批不可启用）；发现签名/字段漂移立即回报。
- **给 db-migration**：依赖 `database/schema_v2.sql`（27 表默认 + 可选 28；附录 B 逐列一致）与种子（admin `#1`、指南 `#1` v1.2、关系类型 1–5、要素类型 1–12 含 `SM-C`）；重点表 `documents`、`tasks`、`task_documents`、`task_document_members`、`guideline_*`、`annotation_versions`、`relations`、`unique_*`、`diagram_layouts`、`adjudications`/`adjudication_items`/`expert_referrals`、`exports`/`export_snapshots`、`idempotency_records`、`audit_logs`（13 列、无旧列、无外键）、`users.can_export`；依赖 `database/fixtures/`（db 唯一所有，固定 id 与 qa 共享；qa 不重复维护）；`server/db.js` 仅改 1 行默认库名、`.env.example` 示例；**`audit_logs` 旧列读写/`users.js` deactivate/`tasks.js` reset 改造与 db 新列生效/`DB_NAME` 切 v2 同批（P2 入口，配 `checks_p2.sql`）**；P3 配 `app_account_grants.sql`（`laas_app` 仅 `SELECT,INSERT` 于 `audit_logs/export_snapshots/exports`）与 C 类夹具 `c_tc_uc12_*.sql`；P4 `teaching_schema.sql`；backend 不写迁移脚本、不改 `database/`。
- **给 frontend-dev**：冻结新端点请求/响应 DTO（spec §2.2：`TaskDTO`/`TaskDocumentItem`/`TaskDocumentDetailDTO`/`DocumentDTO`/`GuidelineVersionDTO`/`AnnotationDiagramVO`/`getFinalResult` 等）、成功信封 `{code:0,bizCode:'OK',...}` 与 `replayed:true`、`/auth/me.canExport`（`can_export===1 || roles` 含 `creator`）、`GET/PUT …/members` 数值 `userId`、`GET /tasks/my` 仅返回成员文书；旧路径 410 清单与 `data.replacementEndpoints` 及启用顺序（写 P2 / 读+`POST /exports` P3；清零任务 T8/T10/T13/T14/T15/T16/T19 按 spec §2.3）；P1–P2 旧 `GET annotations/final/review` 仍可用（不早于 P3 410）；过渡兼容字段在 `TaskDTO` item 顶层（P3/T19 移除）。
- **给 qa-verify**：冻结 `LEGACY_410` 清单（spec §2.3 14 行：`method/path/bizCode/replacementEndpoints/启用阶段`；4 个既有 `GONE_*` + 新增 `GONE_USE_VERSIONED_ANNOTATION_API`）；`POST /exports` 随 P3 新导出同批；审计 `端点 → (eventType, action, result)` 清单（spec §3.6，含 `relation.adjudication.submit/rejected`、`access.denied`、`proposition.adjudication.*`、`relation.adjudication.*`、`export.create`、`export.download`、`result.view`、`guideline.*`、`member.update`、`task.reset`、`task.terminate`、`task.expert-switch.update`、`user.*`、`expert.referral.*`）；TC-16 `data.issues` 形状（spec §2.4）；`PropositionAdjudicationResultVO` 字段；统一信封时点（P3 保留路由、`/health` 新形）；`server/app.js` `module.exports=app` + `createApp`、import 不 listen；测试库 `argument_annotator_v2_test`、夹具账号 `#8/#11/#12/#21/#99`（口令 `test123456`，来自 db `database/fixtures/00_seed_base.sql`，qa 不重复维护）；`grep` 静态守卫（api 0 SQL、`UPDATE tasks` 仅 WorkflowPort）；联调缺陷修复回执。
- **给 team-lead**：阶段验收结果、契约缺口与阻塞回报（当前仅 kernel 第 60 码补登记、`DB_NAME` 切库窗口与 db `checks_p2.sql` 联合验证）、每次提交涉及文件与验证命令；`GONE_USE_VERSIONED_ANNOTATION_API` 已在 B2 裁决但需 kernel 补入 `errors.js`/`http.test.js` 后才能启用旧 annotations 410 批。

## 6. 风险与应对

- **R-01 前端未切就 410**：410 分 P2 写批 / P3 读与导出批启用；handler 先就绪不提前启用，旧路径保留到 frontend-dev 清零确认（FE-Q1 清零点）；每批切换前跑旧路径回归，开关可回退；P2 旧结果页/标注页读依赖 `GET annotations/final/review` 保留。
- **R-01a 第 60 码未入 kernel 59 码表**：`GONE_USE_VERSIONED_ANNOTATION_API` 待 kernel 补入 `BIZ_CODE_HTTP` 与单测；补登记前旧 annotations 410 批（写 P2、读 P3）不启用；已裁决新增，不是待议事项。
- **R-02 依赖漂移（db/kernel 签名、表列）**：以 spec §2.6/§5.3/§5.4 与 KD-Q1/KD-Q2 冻结契约为准；先用 fake 端口/内存桩写单测，真库联调后置；发现变更当日回报主 Agent。
- **R-03 规则分叉（F3/F4/教学）**：只在 service 调 `server/domain` 同一函数，不在路由/服务重写校验；写前对照 TC-UC09-01、TC-UC12-13。
- **R-04 状态绕过与旧 SQL 残留**：历史直接 `UPDATE tasks` 点（`tasks.js:546/633/743/836`、`annotations.js:250`、`adjudications.js:125`、`documents.js:64`、`users.js:139-205`）按任务分步清零（`tasks.js:446` reset 随 T6 删除、`users.js` 随 T15），T12 前持续 grep 守卫。
- **R-05 旧数据只读**：旧 `final` 任务不提供写入口，不给旧裁定 `decisions_json` 伪造 `adjudication_items`；旧 `final` 不可续裁/重开（Q-04/BR-68）。
- **R-06 工期与裁剪**：P2/P3 优先保四阶段主链与 TC-UC11/UC12/UC14；P4 教学按 RID 裁剪；大文件 `exports.js`(719 行)/`tasks.js`(848 行)/`annotations.js`(429 行) 按端点分组迁移，避免一次性重写。
- **R-07 锁与并发**：只在单文书事务内 `SELECT … FOR UPDATE task_documents`，避免跨文书长事务；幂等并发依赖唯一索引冲突后回读；`task_documents.version` 由成员变更与提交递增。
- **R-08 切库时序**：`DB_NAME` 切 `argument_annotator_v2` 不得早于 backend P2 模块路由切换与旧 `audit_logs`/deactivate/reset 改造；P1 运行期仍连旧库 `argument_annotator`（只读）；P2 入口与 db `checks_p2.sql` 联合验证；否则旧路由在 v2 上 500（缺旧列/旧表）。
- **R-09 测试数据安全与凭据**：联调用 `argument_annotator_v2_test` 与 `database/fixtures/` 固定 id，不碰旧库 `argument_annotator`（P1 运行期只读除外），不连接生产库；qa 在 require `server/app.js` 前注入 `DB_NAME=TEST_DB_NAME` 与 `JWT_SECRET`；凭据缺失按 qa QA-Q3⑥ 暂停并记 GAPS，不用 skip 充通过。

## 7. P3 交付记录（2026-12-31，T10 收尾 / T11 / T12 / T15 P3）

- **T10 收尾**：`submitRelationAdjudication` F4 图示/角色硬校验（`AnnotationResultPort.validateRelationSetDiagram` →
  `DomainError(422, report.bizCode, report)`，`data=DiagramCheckReport`）；`buildFinalSnapshotSource` 终态端点映射修正 + 终态布局
  `UNIQUE_RELATION_SET` upsert；`applyRelationRemediation` 更新 `relations.status/status_reason/dedup_key`；
  `reviseUniquePropositionSet` 置相关个人关系 `PENDING_RELABEL` 并返回 `affectedRelationIds/affectedTargetKeys/pending/dedupKeyChanges`；
  两个 workspace 的 `granularityHint` 接入 `domain/granularity`（`blocking:false`）；`ExpertReferralService` 专家开关 409
  `CONFLICT_EXPERT_REFERRAL_DISABLED`、超时惰性置 `SUSPENDED`（仍阻断，`PendingBlockChecker` 归并 `relationIds[]` 并纳入 SUSPENDED）、
  `adjudication_items(EXPERT_REF/EXPERT_RESOLVED)`；`validateItems`/`commitUniqueRelationSet` 接受 `EXPERT_RESOLVED`。
- **T11 导出与结果**：`ExportService`（export/listExports/download）与 `ResultQueryService.getFinalResult`、`ExportRepo`（仅 INSERT/SELECT）
  与 4 个端点落地；只读快照、任务级 `manifest_json.snapshot_ids[]`、`guideline_version_id`+文本、`EXPORT` 幂等（scope EXPORT/scopeKey taskId）、
  `EXPORT/export.create` 与 `RESULT_VIEW/export.download|result.view` 审计、409 `CONFLICT_EXPORT_TASK_NOT_READY`
  （`data.notReadyDocumentIds`）、403 `FORBIDDEN_CANNOT_EXPORT`；`app.js` 移除 `/exports` 静态目录；
  `.env.example` 更新为 P3 建议值（P2 四批 + `exports,annotations-read`）。
- **T12 收尾**：删除 `utils/finalVersion.js`、`routes/adjudications.js`、`utils/response.js`；旧 tasks/annotations/exports 路由清为 410 gate 壳
  （未启用批次落 kernel 404）；保留路由与 `/health` 切 kernel 统一信封；`admin.js` 经 `PermissionService.assertGuideAdmin` 统一 403
  `FORBIDDEN_NOT_GUIDE_ADMIN` + `ACCESS_DENIED` 审计并删除旧 `audit_logs` 列回退；`middleware/auth.js` 401
  `AUTH_REQUIRED/AUTH_EXPIRED/ACCOUNT_DISABLED`；`grep "UPDATE tasks\|UPDATE task_documents" server/` 仅命中 task 模块
  （`workflowRepo.js` 状态写入 + `repo/index.js` 非状态更新），`server/modules/**/api` 0 SQL。
- **T15 P3**：container 装配已覆盖 export/snapshot/diagram/result 依赖（`snapshotService`、`taskDocumentQueryPort`、`guideQueryPort`、
  `annotationQueryPort`、`auditService`、`txKernel`），`createApp({pool|container})` 可注入测试 deps。
- **验证**：`test:unit` 146 pass、`test:integration` 38 pass、`test:e2e` 11 pass、`test:contract` 36/38（2 项为 P3 预期变化：
  `POST /tasks/:id/adjudicate` 现 404、`.env.example` P3 批次值；待 qa 更新断言）、`lint` 0 error / 32 warn、
  `depcruise` 0 error / 0 warn / 1 info；P3 场景自检见 spec §9.4。

### 7.1 P3 收尾修复（2026-12-31，GAP-024 / GAP-025）

- **GAP-024**：`PROPOSITION_EDITABLE_STATES` 增加 `PROP_ADJ_SUSPENDED`（重开后标注人可存草稿，不触发 E02）；
  `finalizePropositionVersion` 在 `PROP_ADJ_SUSPENDED` 下 apply `PROPOSITION_FINALIZE_RELOCKED`（E06，全员 FROZEN 回
  `PENDING_PROPOSITION_ADJUDICATION`，否则保持挂起）；补 `adjudicationRepo.resumeSuspendedDraft` 使 E06 后裁定人续存草稿
  `SUSPENDED→DRAFT`（乐观锁/草稿保留/指纹刷新），续裁可提交（E07）。审计/幂等/守卫口径见 spec §9.5。
- **GAP-025**：`commitUniqueRelationSet` 候选端点 `id→propCode` 映射支持按关系行基线命题集回退（跨修订 `propCode` 稳定），
  修订后 ADOPT-only/AUTO_PASS-only 可解析终态关系并落到新基线集端点。
- **验证（qa P3 测试工作区）**：`test:unit` 146 pass、`test:integration` 43 pass、`test:e2e` 41 pass、`test:contract` 51 pass；
  `lint` 0 errors / 33 warnings；`depcruise` 0 errors / 0 warnings / 1 info。

## 8. P4 交付记录（2026-12-31，T13 教学模块）

### 8.1 交付文件（均在本角色授权路径内）

- `server/modules/teaching/repo/index.js`：`TeachingRepo`（`teaching_*` 15 表；唯一 SQL 位置；只读 `users.teaching_role` 校验角色）。
- `server/modules/teaching/service/index.js`：`TeachingService`（14 方法：`listClasses`/`listPractices`/`createPractice`/`getPractice`/
  `createAnswerVersion`/`publishPractice`/`unpublishPractice`/`archivePractice`/`submitPractice`/`listSubmissions`/`reviewSubmission`/
  `getPracticeStats`/`exportPracticeStats`/`createTargetedPractice`）。
- `server/modules/teaching/service/machineDiff.js`：机器差异只列不判（7 类 `diff_type` + `S/M_CONFUSION` + `blocking:false`）。
- `server/modules/teaching/service/stats.js`：四维统计 + 典型错误 + 差异度提示汇总。
- `server/modules/teaching/service/render.js`：CSV（UTF-8 BOM）/ PDF（单页 base14）。
- `server/modules/teaching/api/index.js`：14 个端点（`/teaching/classes`、`/teaching/practices*`、`/teaching/submissions/:id/reviews`）。
- `server/app.js`：移除旧 `/teaching` 路由挂载；新增 `resolveFrontendStaticRoot()`（`frontend/dist/index.html` 存在则托管
  `frontend/dist`，否则回退 `frontend/`）并导出供自检；不影响 `/api` 与同源业务路由。
- 删除：`server/routes/teaching.js`（旧 `GET/POST /teaching/practice` → 404）、`server/modules/shared/notImplemented.js`（引用清零）。

### 8.2 契约与口径

- 端点/DTO/bizCode 映射/审计 action/裁剪口径**全部冻结在 spec §2.2(g)**（本计划不复述）；实现说明与验证证据见 spec §10。
- 适配 db `database/teaching_schema.sql`（15 表、零生产 FK 交叉）：练习=`teaching_exercises`、题目+临时副本=`teaching_exercise_items`、
  发布快照=`teaching_publications`、标准答案/学生作答=`teaching_result_sets`（`result_kind` 区分）、
  内容=`teaching_propositions`/`teaching_relations`/`teaching_relation_endpoints`、
  比对/差异/复评=`teaching_comparisons`/`teaching_diff_items`/`teaching_reviews`。
- 与设计库约束对齐的要点：`chk_tex_published`（发布须有 `deadline_at`，缺则 422 `VALIDATION_REQUIRED_FIELD_MISSING`）；
  `chk_trs_locked`（`LOCKED`/`SUBMITTED` 须 `submitted_at`，标准答案取确认时间）；`chk_trs_reused`（`REUSED_RESULT` 须
  `reused_from_task_document_id`）；`chk_tdi_objects`（MISSING/EXTRA 单侧非空、其余双侧非空）；
  `uk_trs_item_effective`（生成列唯一 → 新标准答案前先 `SUPERSEDED` 旧 `LOCKED`）；`uk_tpub_exercise_class`（再发布 upsert 同一快照行）；
  `chk_trev_actor`（复评至少一项非空，本实现恒带 `grade`）。
- 不新增 bizCode（复用 60 码表 + `data.reason` 细分），不新增表、不改 `database/`、不改 kernel/domain/frontend。

### 8.3 验证（2026-12-31 实跑）

| 项目 | 结果 |
| --- | --- |
| 教学自检（临时脚本，71 项断言，含 14 端点正/负向） | **71/71 pass**（已删除脚本，不提交） |
| 复用标准答案自检（临时脚本，16 项断言，`c_tc_uc12_final.sql` 夹具） | **16/16 pass**（已删除脚本，不提交） |
| `npm --prefix tests run test:unit` | 146 pass / 0 fail / 0 skip |
| `npm --prefix tests run test:integration` | 44 pass / 0 fail / 0 skip |
| `npm --prefix tests run test:contract` | 51 pass / 0 fail / 0 skip |
| `npm --prefix tests run test:e2e` | 42 pass / 0 fail / 0 skip |
| `npm --prefix tests run lint` | 0 errors / 31 warnings（较 P3 33 条下降） |
| `npm --prefix tests run depcruise` | 0 errors / 0 warnings / 1 info（no-orphans 仅 `server/domain/types.js`） |
| `npm --prefix tests run db:bootstrap`（收尾） | exit 0；`tables=27/27`（测试库已恢复 bootstrap 态） |
| 静态托管两分支 | `frontend/dist/index.html` 存在 → 托管 dist（实测 `GET /` 200）；无 dist → 回退 `frontend/`（临时目录验证） |

### 8.4 遗留 / 需协调

- ~~`laas_app` 授权未含 `teaching_*`~~ 已解决（db P4 已在 `database/grants/app_account_grants.sql` §4 补齐 15 张 `teaching_*` CRUD 并实测）；前端 T18/qa 教学 TC 均已落地。
- `teaching_*` 无「针对性练习来源列」「作答内容哈希列」：分别以 `description` 与内容哈希比对替代（如需列级留痕请 db 追加迁移）。
- 教学 PDF 无 CJK（base14 字体限制），中文内容以 CSV 为准。
- 前端教学页面（frontend-dev T20 范围）与 qa 教学 TC（`tests/e2e/teaching/`）未落地；本角色已冻结契约 + 自检证据供对齐。

### 8.5 P4 收尾修复（2027-01-01，backend-modules；对应 tests/GAPS.md GAP-027/028/029）

- 改动文件（仅 `server/**` 与本角色 docs）：`server/modules/teaching/service/index.js`（GAP-028 班级归属必填二选一判定、
  GAP-029 学生详情 `mySubmissions[].latestReview` 回填最新复评并按学生视图去 `reviewerId`）、
  `server/modules/teaching/service/machineDiff.js`（GAP-027 `RELATION_NESTING` 判定口径修复：同类型 + `kindKey` 不同 + 至少 1 个共有端点，
  共有端点数降序贪心；新增 `sharedEndpointCount`）、`docs/specs/backend-modules.md`（§2.2(g) 入参/`mySubmissions` 口径、§10.5）、
  `docs/plans/backend-modules.md`（本节）。
- 不变量：既有 6 类 `diff_type` 语义与 #8/#11 样例逐项不变；`machineDiff` 仍只列不判（`blocking:false`/`judged:false`）；
  `teaching_diff_items` 的 `chk_tdi_objects` 不触碰（嵌套项两侧对象 id 均可解析）；不改 `database/`、`frontend/`、`tests/`、kernel/domain。
- 验证（本机测试库 `argument_annotator_v2_test`，凭据由 `tests/.env` 注入，串行）：

| 项目 | 结果 |
| --- | --- |
| 定向 E2E `TC-UC16-03` + `TC-UC17-08` | 9 tests / 8 pass；`TC-UC17-08/3` 转绿；`TC-UC16-03/3` 已 404→422（仅余测试侧 `issues` 精确 deepEqual 少了 `detail` 键，需 qa 放宽为子集断言） |
| 教学 E2E 全量（15 文件） | 46 tests / 44 pass / 2 fail（两项均测试侧旧断言：`TC-UC16-03/3` 同上；`TC-UC17-04/1` 仍断言「6 类可达 + 无 `RELATION_NESTING` + 计数 0」，需 qa 改 7/7） |
| 非教学 E2E（uc11/uc12/uc14） | 42 tests / 42 pass |
| `test:unit` | 150 pass / 0 fail |
| `test:contract` | 53 pass / 0 fail |
| `lint` | 0 errors / 31 warnings（与 P4 基线一致） |
| `depcruise` | 0 errors / 0 warnings / 1 info（92 modules / 146 deps） |
| `db:bootstrap`（收尾） | exit 0；测试库恢复 bootstrap 态（27 表 + 种子） |

- `RELATION_NESTING` 触发条件/样例（供 qa 7/7 断言）：标准 `r2 = J(p3,p4,RELATION:r1)`、作答 `r2 = J(p3,p4,p5)`（同类型、`kindKey` 不同、
  共有端点 `p3`/`p4`）→ 1 条 `RELATION_NESTING`（`standardCode/studentCode = 'r2'`、`objectKind:'RELATION'`、`knowledgePoint:'J'`），
  `teaching_diff_items` 1 行、两侧对象 id 非空；该次提交 `summary.relation` 变为 `{standard:3,student:3,matched:2,missing:0,extra:0}`，
  命题侧 `EXTRA`（p5）保留；三份样例合并 `DISTINCT diff_type` = 7 类。
- 遗留/待协调：`tests/e2e/teaching/TC-UC16-03.test.js:193`、`TC-UC17-04.test.js:165-182` 的断言更新属 qa-verify 范围（本角色不改 tests/）；
  其余无新增遗留；`laas_app` 授权已由 db P4 补齐（原遗留仅保留 `teaching_*` 无来源列/哈希列、PDF 无 CJK）。
