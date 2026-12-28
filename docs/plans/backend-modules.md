# backend-modules 工作计划

> 修订记录（2026-12-28）：修正任务可执行性与一致性——T3 替代端点数量、T4 文件清单、T5/T6 端口方法/action 数、T8 乐观锁断言归属、T9 前置依赖、T10 验收 TC 映射、T11 旧 exports 410 启用时机、T12 admin.js 边界、B1/B2 口径与 410 切换顺序。

> 依据：`docs/specs/backend-modules.md`（契约、bizCode、DTO、验收基线以该文件与设计文档为准，本计划不复述）。
> 范围：只改 `server/modules/**`、`server/routes/**` 过渡、`server/app.js` 挂载；不改 `database/`、`frontend/`、`server/domain/`、`server/kernel/`、`docs/`。不执行 git 命令，由主 Agent 统一按 `backend-modules: <摘要>` 提交。

## 1. 可执行任务清单

### T1 六模块骨架与端口桩（P1，可立即开工）
- 目标：建立 `server/modules/{guide,task,annotation,adjudication,export,teaching}/{api,service,repo,index}.js` 目录骨架；`index.js` 只登记本模块端口（表 6-4 签名 JSDoc）；`api` 仅取参+`send`，`service` 返回 `ServiceResult`，`repo` 只收 `tx`。
- 文件：`server/modules/*/{api,service,repo,index}.js`（新增）。
- 前置：无（签名引用 kernel-domain spec §3，不 require 尚未存在的模块）。
- 完成：`node -e "require('./server/modules/...')"` 全部可加载；app.js 不改仍可启动；api 目录 0 条 SQL（grep 自检）。

### T2 P1 启动守护与旧读适配（P1）
- 目标：在新表结构下核对 `/health`、登录、任务列表、旧标注只读显示、v1.2 种子可查；`GET /labels` 以只读方式读 v1.2 已发布要素类型（数据形态按 G-01 裁决）；`/exports` 静态目录 P1 暂留。
- 文件：`server/routes/labels.js`、`server/modules/guide/{api,repo}`、`server/app.js`（必要时只做挂载顺序调整）。
- 前置：db-migration P1 28 表 + v1.2 种子、旧表只读保留答复（spec §5.3 末条）；kernel 未就绪前沿用旧 `utils/response.js` 过渡。
- 完成：P1 验收 4 项（8.1）可复现；不新增业务写逻辑；不引入新 bizCode。

### T3 旧接口 410 过渡层（P2，可立即编码，切换看前端）
- 目标：为 4 个已命名 `GONE_*` 建统一 410 handler（HTTP 410、`code:410`、`data.replacementEndpoints`）；旧 annotations 路径 410 留待 G-02 裁决后接入。
  - `POST/DELETE /labels` → `GONE_LABELS_MANAGED_BY_GUIDE`；`POST /exports` → `GONE_USE_TASK_EXPORT_API`（handler 先建，实际启用随 P3 T11 新导出端点上线，避免导出空窗）；
  - 4 个任务级分配接口（PUT assignees/adjudicators、bulk-assign、bulk-adjudicators）→ `GONE_TASK_LEVEL_ASSIGNMENT`；
  - `POST /tasks/:id/adjudicate` → `GONE_USE_PHASED_ADJUDICATION`，`replacementEndpoints` 列裁定新路径（设计表 6-1：relation-adjudication 6 条 + proposition-adjudication 4 条，共 10 条）。
- 文件：`server/routes/{labels,tasks,exports,adjudications,annotations}.js`、`server/app.js`。
- 前置：kernel-domain `kernel/http/errors.js`（`send`+全量映射）；frontend-dev 对应页面已切新接口；G-02。
- 完成：curl 清单逐条 410 且 `replacementEndpoints` 正确；`grep` 旧路径不再进入写逻辑；页面无 410 回归（TC-UC12 相关旧路径断言）。

### T4 guide 模块（P2）
- 目标：`GuideService`（`importVersion`/`publish`/`upsertElementType`/`disable`）+ `GuideQueryPort`（`getVersionWithTypes`/`findPublishedVersion`）+ `GuidelineRepo`；端点 `POST /guides`、`POST /guides/:versionId/publish`、`PATCH /guides/:versionId/element-types/:typeId`、`POST /guides/:versionId/disable`；`GET /labels` 切 GuideQueryPort。
- 文件：`server/modules/guide/**`、`server/routes/labels.js`（GET 切 GuideQueryPort）。
- 前置：db-migration `guideline_versions`/`guideline_element_types`/`guideline_relation_types`；kernel `withTransaction`、`PermissionService.assertGuideAdmin`、`AuditService(GUIDELINE)`、`IdempotencyStore(GUIDE_PUBLISH)`。
- 完成：RID-F1/UC-02；非 admin 403 `FORBIDDEN_NOT_GUIDE_ADMIN`；重名 409 `CONFLICT_GUIDELINE_VERSION_EXISTS`；publish 幂等同 key 200 `replayed:true`；IS/Non `annotation_enabled=0` 不可标注（BR-01～04）。

### T5 task 状态机与 `WorkflowPort`（P2，核心）
- 目标：实现 `WorkflowPort.apply(tx, taskDocumentId, event, actor, payload?)`，覆盖 E01～E15 全部 15 个事件、任务 9 态/文书 11 态投影（表 5-1 最落后阶段规则）、全部守卫；实现 `TaskDocumentQueryPort`（5 方法，表 6-4）、`TaskDocumentRepo`/`TaskMemberRepo`；全仓库 `UPDATE tasks/task_documents` 状态赋值唯一出口。
- 文件：`server/modules/task/{service/workflow*, repo/taskDocumentRepo.js, repo/taskMemberRepo.js, index.js}`。
- 前置：db-migration `tasks`/`task_documents`/`task_document_members`/`documents`（唯一键、`adjudicator_slot`）；kernel `withTransaction`、`DomainError`。
- 完成：非法迁移 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；E01 守卫（≥1 文书、每文书 ≥1 ANNOTATOR 恰 1 ADJUDICATOR、无兼任、指南 PUBLISHED）、E11 首存触发、裁定中迟到版本 409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`、E13 逐文书 EXPORTED、E14 收紧；TC-UC12-01/07a/07b/08/14a/14b/15（状态迁移与守卫部分）。

### T6 task 文档、成员与任务容器（P2）
- 目标：`DocumentService`（`importDocument`/`correctReason`/`findByHash`）、`AssignmentPolicy.checkExclusive`、`TaskAccessPort.check(userId, taskDocumentId, action)`（8 个 action，表 6-4；`taskId+documentId → taskDocumentId` 解析方式待与 kernel-domain 确认，见内核 spec §6.2②）、成员接口 `/tasks/:taskId/documents/:documentId/members`（替换式、硬删除+审计）；任务 CRUD/提交/终止/reset 收紧（E01/E14 守卫）；`POST /documents/parse` 保留、`extract-reason` 改为写 `documents.reason_start/end`。
- 文件：`server/modules/task/{api,service,repo}/**`、`server/routes/documents.js`、`server/routes/tasks.js`。
- 前置：T5；db-migration `documents`/`tasks`/`task_document_members`；kernel `PermissionService`、`AuditService`、`kernel/files`；G-01/G-07/G-08/G-09 裁决。
- 完成：历史直接 SQL 点（`tasks.js:546/633/743/836`、`documents.js:64`）清零；有 FROZEN/SUBMITTED 数据成员改派 409 `CONFLICT_OWNER_LOCKED`；reset 仅 `DRAFT`/`PENDING_ANNOTATION` 且无定版/提交/裁定/导出数据；TC-UC12 权限三分支前置、RID-F2 文档用例。

### T7 annotation 命题标注（P2）
- 目标：`AnnotationService`（`getPropositionVersion`/`savePropositionDraft`/`finalizePropositionVersion`）+ 端点 `GET/PUT …/proposition-versions/current`、`POST …/finalize`；repo 落 `annotation_versions`/`propositions`；调 `domain/proposition`（`OverlapPolicy`/`CharRange`）与 UTF-16 闭开区间；`finalize` 幂等 + E03。
- 文件：`server/modules/annotation/{api,service,repo}/**`（命题部分）。
- 前置：T5；kernel `domain/proposition`、`IdempotencyStore(PROPOSITION_FINALIZE)`、`AuditService(PROPOSITION_FINALIZE)`；db `annotation_versions`/`propositions`；T6 的 `TaskAccessPort`。
- 完成：422 `VALIDATION_OVERLAP`/`OUT_OF_RANGE`/`NOT_VERBATIM` 正确；`baseVersion` 失配 409 `CONFLICT_VERSION_STALE`；`Idempotency-Key` 缺失 422；E01 前不可标注；TC-UC06/07/08 对应 F3 验收标准（用例文档/SRS，如 TC-UC06-03、TC-UC06-05、TC-UC08-01）。

### T8 annotation 关系标注与 `AnnotationResultPort`（P2→P3）
- 目标：`saveRelationDraft`/`submitRelationVersion`/`getRelationVersion`/`saveAnnotationDiagram`；端点 `GET/PUT …/relation-versions/current`、`POST …/relation-versions/submit`；F3 调 `RelationValidator.validate(stage:'F3')` 与 `DiagramConsistencyChecker.check(stage:'F3')`（结构错 422，J/M 仅 warning）；`AnnotationResultPort` 六方法落地（本阶段先 `commitUniquePropositionSet`、`buildFinalSnapshotSource`、`saveWorkbenchDiagram`，余下随 T10/T11 完整）；`AnnotationQueryPort`/`AnnotationReadPort`。
- 文件：`server/modules/annotation/{api,service,repo}/**`（关系与结果集部分）。
- 前置：T5、T7；kernel `domain/relation`、`domain/diagram`、`IdempotencyStore(RELATION_VERSION_SUBMIT)`；db `relations`/`relation_endpoints`/`unique_*`；kernel 领域输入冻结（kernel spec §6.2③）。
- 完成：E09/E10/E15 迁移正确；`expectedDocVersion`/`baseVersion` 失配 409 `CONFLICT_VERSION_STALE`（`CONFLICT_NEW_VERSION_ARRIVED` 属裁定侧 `basedOnVersionIds`，见 T10）；`active_dedup_key` 唯一索引兜底；TC-UC09-01。

### T9 adjudication 命题裁定（P2）
- 目标：把 `adjudications.js` 拆为 `api→service→repo` 薄控制器；实现 `getPropositionWorkspace`/`savePropositionDecisions`/`submitPropositionAdjudication`/`reopenPersonalFinalization`；`AdjudicationRepo`/`AdjudicationItemRepo`/`PendingBlockChecker.collect`；提交调 `AnnotationResultPort.commitUniquePropositionSet` + `WorkflowPort.apply(E07)` + `AuditService(PROPOSITION_ADJUDICATION)`。
- 文件：`server/modules/adjudication/{api,service,repo,index}.js`、`server/routes/adjudications.js`（仅保留 410）。
- 前置：T5、T6、T7；db `adjudications`/`adjudication_items`/`unique_proposition_sets`/`proposition_mappings`；kernel `PermissionService.assertCanAdjudicate`、`IdempotencyStore(PROPOSITION_ADJUDICATION)`。
- 完成：TC-UC11-10（命题裁定主链）；403 `FORBIDDEN_NOT_MEMBER`/`FORBIDDEN_NOT_ADJUDICATOR`/`FORBIDDEN_INDEPENDENCE`；阻塞集 409 `CONFLICT_PENDING_ITEMS`；E05/E06/E07；只读工作台不改状态。

### T10 adjudication 关系裁定全套（P2→P3）
- 目标：`getRelationWorkspace`（只读，已裁定 200 `editable=false`）、`saveRelationDecisions`（`baseVersion:0` 建 DRAFT v1 并触发 E11；草稿不写幂等表）、`submitRelationAdjudication`（`Idempotency-Key` 必填、无草稿 409 `CONFLICT_DRAFT_NOT_FOUND`、`RelationValidator(stage:'F4', mode:'SUBMIT')` 422 硬阻断、`DiagramConsistencyChecker` 校验与码优先级、`commitUniqueRelationSet`、`buildFinalSnapshotSource`、`SnapshotService.freeze`、E12、`AuditService(RELATION_ADJUDICATION)`）；`revisePropositionSet`（仅 `RELATION_ADJUDICATING`，`changeReason`≥10 字，`reviseUniquePropositionSet`，`RESOLVE_RELABEL` 清零，E08）；`saveWorkbenchDiagram`；`ExpertReferralService`（`EXPERT_BACKFILL`）。
- 文件：`server/modules/adjudication/**`、`server/modules/annotation/service/annotationResultPort.js`（被调侧）。
- 前置：T5、T8（端口）、T9；db `unique_relation_sets`/`unique_relations`/`unique_relation_endpoints`/`diagram_layouts`/`unique_proposition_revisions`/`expert_referrals`/`export_snapshots`；kernel `SnapshotService.freeze`、`domain/granularity`（`granularityHint`）、`IdempotencyStore(RELATION_ADJUDICATION)`。
- 完成：TC-UC12-01～17 全量（含 04a/b/c、05a/b、07a/b、09、10a/b 专家开关与阻断、11、12、13、14a/b、15、16、17；工作台/草稿/提交/修订/图示/专家/幂等/并发/F4 422）；`RelationAdjudicationResultVO` 字段与设计表 6-3/6-4b 一致。

### T11 export 与结果查阅（P3）
- 目标：`ExportService`（`export`/`listExports`/`download`）+ `ResultQueryService.getFinalResult` + `ExportRepo`；端点 `POST/GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`（受控下载，不暴露静态目录）、`GET /tasks/:taskId/documents/:documentId/result`；启用旧 `POST /exports` 410（对接 T3 handler）；只读 `export_snapshots`（`SnapshotService.findActiveByDocument`）、`manifest_json.snapshot_ids[]` 任务级聚合、`IdempotencyStore(EXPORT)`、`AuditService(EXPORT)`、只读查阅 `RESULT_VIEW`（`recordOutsideTx`）。
- 文件：`server/modules/export/**`、`server/routes/exports.js`（410）、`server/app.js`。
- 前置：T3、T5、T10；db `exports`/`export_snapshots`/`idempotency_records`；kernel `assertCanExport`、`SnapshotService`、`kernel/files`；G-05。
- 完成：TC-UC14-12/13；RID-F5；未就绪 409 `CONFLICT_EXPORT_TASK_NOT_READY`；不读活表、不接受客户端 `positions`；下载写审计且无权限 403 `FORBIDDEN_CANNOT_EXPORT`。

### T12 P3 收尾与全局守卫（P3）
- 目标：移除 `app.js` 静态 `/exports` 与 `POST /exports` 旧实现；删除 `utils/finalVersion.js` 与旧裁定路由；`admin.js` 审计查询按新 `audit_logs` 列做请求适配（归属待确认：若归 kernel+admin 则仅联调不改）；全路由接入 `PermissionService` 与 `kernel/http` 统一信封（按 G-06）；清理剩余直接 `UPDATE tasks` 与旧回退路径。
- 文件：`server/app.js`、`server/routes/{admin,users,annotations,adjudications,exports}.js`、`server/utils/finalVersion.js`（删除）。
- 前置：T3、T10、T11；kernel http/identity/audit 完整；frontend-dev P3 页面完成；G-06。
- 完成：`grep "UPDATE tasks\|UPDATE task_documents" server/` 仅命中 task 模块 WorkflowPort 实现；`server/modules/**/api` 0 条 SQL；TC-UC12-01～17 全量通过；旧路径 410。

### T13 teaching 模块（P4）
- 目标：`server/modules/teaching/`：`TeachingService`，仅读写 `teaching_*`；教师/学生角色与 `class_id` 校验；练习/标准答案版本/发布下架归档/临时副本/学生作答/机器差异只列不判/教师复评/四维统计/10% 差异度提示/CSV·PDF 导出/针对性练习；复用 `domain/granularity` 与 `AnnotationQueryPort` 只读去标识；旧 `teaching_practices` 归档只读。
- 文件：`server/modules/teaching/**`、`server/routes/teaching.js`。
- 前置：db-migration P4 `teaching_*` DDL；G-01/G-10 教学端点与 DTO 裁决；kernel `domain/granularity`；工期不足按 RID 优先级裁剪，保 P1–P3。
- 完成：RID-F6/UC-16～18 验收；差异只提示不阻断（`blocking:false`）；与生产结果表零交叉写；`teaching_*` 之外 0 写入。

### T14 阶段自检与联调回归（贯穿 P1–P4）
- 目标：每任务提交前跑可复跑的 curl/`node --test` 自检（无框架时给出脚本步骤），核对错误码/审计/幂等/回滚；配合 qa-verify 跑 TC 并修缺陷。
- 文件：不改测试归属外的代码；自检命令记录在阶段回复中。
- 前置：对应阶段任务完成；qa-verify 夹具/测试基线；db-migration 夹具 A/A′/B/C。
- 完成：阶段验收命令与结果、遗留问题清单随最终回复交付；无未解释 500。

## 2. 分期与顺序

- **P1（T1、T2）**：只做骨架与只读保障，不改业务写逻辑；T1 可立即开工，T2 等 db-migration P1 迁移与旧表保留答复。
- **P2（T3～T10）**：主战场。顺序 T3（410 开关先就绪）→ T5（WorkflowPort 状态机）→ T6 → T4（可与 T5 并行）→ T7 → T8 → T9 → T10。T3 的 410 实际启用排在 frontend-dev 对应页面切换之后，按页面分批：labels 写入 → 任务分配 → 命题/关系标注 → 裁定 → 导出（导出批即旧 `POST /exports` 410，随 P3 T11 新导出端点同批启用）。
- **P3（T10 收尾、T11、T12）**：硬校验/快照/导出落地 + 静态 `/exports`、`finalVersion.js` 清理 + 全路由统一信封；老裁定路由 P3 删除。
- **P4（T13）**：教学独立模块，仅在 P1–P3 验收通过后投入；工期不足按 RID 裁剪。
- **现在即可开工（不等新表/裁决）**：T1（骨架）、T3（4 个已冻结 `GONE_*` 的 handler 与替代端点清单，待 kernel/http 落地即接）、T4（guide 编码可依附录 B 表名与设计 DTO 先行，联调等迁移）。T5/T7/T8 的纯规则接入与 fake 桩测试可并行准备。
- **联调顺序**：db-migration 迁移通过 → kernel P1 `http/tx`、domain → 后端 T4/T5 接真库 → kernel P2 identity/audit → T6～T10 → frontend 逐页联调 → 开 410 → P3 export/收尾。

## 3. 里程碑与提交节奏

| 里程碑 | 任务 | 标志/验收 | 提交点（主 Agent 提交） |
| --- | --- | --- | --- |
| M1 P1 底座 | T1、T2 | 服务可启动、旧查询只读可显、v1.2 种子可查 | 骨架 1 次、P1 适配 1 次 |
| M2 P2 前半 | T3、T4、T5、T6 | 状态机/权限/成员/指南可跑；TC-UC12-01/07a/07b/08/14a/14b/15 状态部分 | 每任务完成后 1 次 |
| M3 P2 后半 | T7、T8、T9、T10 | TC-UC11-10、TC-UC09-01；四阶段链路贯通 | 每任务完成后 1 次 |
| M4 P3 | T10 收尾、T11、T12 | TC-UC12-01～17 全量、TC-UC14-12/13；静态目录与旧裁定移除 | export 1 次、收尾 1 次 |
| M5 P4 | T13 | RID-F6/UC-16～18 验收（可裁剪） | 按子功能 1～2 次 |

- 提交信息：`backend-modules: <动词+范围+摘要>`，例：`backend-modules: 实现 task 模块 WorkflowPort 与状态投影`。
- 每次提交只含本模块文件（显式 `git add <path>`），提交前完成自检并确认改动未越过 `server/modules/**`、`server/routes/**`、`server/app.js`；不 amend、不 push。

## 4. 阻塞项与建议默认口径（需主 Agent/用户拍板）

| # | 问题（对应 spec） | 建议默认口径 | 影响任务 |
| --- | --- | --- | --- |
| B1 | **G-01 未注册契约**：任务 CRUD/E01/E14、`…/members`、`…/review`、guide 只读 GET、`importDocument`/`correctReason` 路径、P4 教学端点与 DTO | 任务动作沿用 `POST /tasks/:taskId/submit`、`POST /tasks/:taskId/terminate`（或沿用旧 `/reset` 收紧）；成员用 spec §2 路径；文档沿用 `POST /documents/parse`、`POST /documents/extract-reason`，`importDocument` 创建文书入口建议新增 `POST /documents`（待确认）；并排评审沿用 `GET …/review`；教学按 RID 最小集出契约后实现 | T6、T4、T13 |
| B2 | **G-02 + G-06**：旧 annotations 410 的 bizCode 未命名；保留的 auth/users/admin 何时切统一信封 | 新增登记 `GONE_USE_VERSIONED_ANNOTATION_API`（同步登记到 `kernel/http/errors.js` 与设计表 6-8 口径，待设计回写）；保留路由在 P3 与前端同步切 `{code,bizCode,message,data,traceId}`，过渡期前端兼容 `code===0` | T3、T12 |
| B3 | **G-03**：指南版本号 v1.1（用例默认）vs v1.2（设计冻结） | 按设计冻结 v1.2（与 db-migration 种子一致），导出 `guideline_version` 文本快照取实际版本号 | T2、T4、T11 |
| B4 | **G-04 + G-05**：U-R3 默认口径（每文书 1 裁定人、10% 差异参数 0.4/0.3/0.3、阈值 10、θ=0.5）；下载权限与成员只读审计事件 | 全部按默认冻结值实现；下载仅 `can_export=1` 或任务创建者（403 `FORBIDDEN_CANNOT_EXPORT`），成员只读下载暂不开放，若开放则审计记 `RESULT_VIEW` | T5、T10、T11 |
| B5 | **G-07 + G-08 + G-09**：`users/me/deactivate` 与 `tasks/:id/reset` 物理删结果表；成员改派后草稿归属；任务创建 DRAFT 写入口例外 | deactivate 改为仅置 `users.status=0`（归 kernel+admin）；reset 仅 `DRAFT`/`PENDING_ANNOTATION` 且无定版/提交/裁定/导出数据，否则 409，不物理删结果表；改派硬删除成员行 + 清理其 DRAFT 个人版本 + 审计；任务 `INSERT` 写 `DRAFT` 作为 WorkflowPort 唯一写入口的显式例外（仅 INSERT） | T6、T11 |

## 5. 与其他 agent 的交接物

- **给 kernel-domain**：实现 `TaskAccessPort.check` 供 kernel 注入 `PermissionService`（`taskId+documentId → taskDocumentId` 解析方式按 kernel spec §6.2② 裁决）；依赖清单 `withTransaction`、`IdempotencyStore.find/save`、`assertIdempotencyKey`、`requestHash`、`assertVersion`、`send`、`AuditService.record/recordOutsideTx/recordDeniedOutsideTx`、`SnapshotService.freeze/findActiveByDocument`、`domain/{proposition,relation,diagram,granularity}`；`TaskAccessPort` 的 `AccessAction`/`AccessDecision` 字段以 kernel spec §3.3 为准；发现签名/字段漂移立即回报。
- **给 db-migration**：依赖 28 表 DDL 与附录 B 逐列一致，重点 `documents`、`tasks`、`task_documents`、`task_document_members`、`guideline_*`、`annotation_versions`、`relations`、`unique_*`、`diagram_layouts`、`adjudications`/`adjudication_items`/`expert_referrals`、`exports`/`export_snapshots`、`idempotency_records`、`audit_logs`、`users.can_export`；需要 v1.2 种子、旧表只读保留答复、夹具 A/A′/B/C、P4 `teaching_*` DDL；不写迁移脚本、不改 `server/db.js` 连接名以外配置（切换由主 Agent 执行）。
- **给 frontend-dev**：新端点清单与请求/响应 DTO（表 6-4b、`RelationAdjudicationResultVO` 等）、成功信封 `{code:0,bizCode:'OK',...}` 与 `replayed:true`、各旧路径 410 与 `data.replacementEndpoints` 对应表、错误码枚举；四阶段页面与 410 启用次序；B1/B2 裁决后回传最终路径。
- **给 qa-verify**：TC 对应端点、夹具需求、curl/脚本步骤、错误码断言（409/410/422 清单）、审计 `eventType/result` 断言、`grep` 静态守卫（api 0 SQL、`UPDATE tasks` 仅 WorkflowPort）；联调缺陷修复回执。
- **给 team-lead**：阶段验收结果、契约缺口与阻塞回报、每次提交涉及文件与验证命令。

## 6. 风险与应对

- **R-01 前端未切就 410**：410 分页面启用，旧 handler 保留到 frontend-dev 确认；每批切换前跑旧路径回归。
- **R-02 依赖漂移（db/kernel 签名、表列）**：以 spec §5.3/§5.4 与 kernel spec §3 冻结契约为准；先用 fake 端口/内存桩写单测，真库联调后置；发现变更当日回报主 Agent。
- **R-03 规则分叉（F3/F4/教学）**：只在 service 调 `server/domain` 同一函数，不在路由/服务重写校验；写前对照 TC-UC09-01、TC-UC12-13。
- **R-04 状态绕过**：历史直接 `UPDATE tasks` 点（`tasks.js:546/633/743/836`、`annotations.js:250`、`adjudications.js:125`、`documents.js:64`、`users.js:139-205`）按任务分步清零，T12 前持续 grep 守卫。
- **R-05 旧数据只读**：旧 `final` 任务不提供写入口，不给旧裁定 `decisions_json` 伪造 `adjudication_items`。
- **R-06 工期与裁剪**：P2/P3 优先保四阶段主链与 TC-UC11/UC12/UC14；P4 教学按 RID 裁剪；大文件 `exports.js`(719 行)/`tasks.js`(848 行)/`annotations.js`(429 行) 按端点分组迁移，避免一次性重写。
- **R-07 锁与并发**：只在单文书事务内 `SELECT … FOR UPDATE task_documents`，避免跨文书长事务；幂等并发依赖唯一索引冲突后回读。
- **R-08 测试数据安全**：联调用独立测试库/夹具，不碰旧库 `argument_annotator`，不连接生产库。
