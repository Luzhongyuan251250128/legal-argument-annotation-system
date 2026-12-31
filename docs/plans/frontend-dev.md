# frontend-dev 工作计划

> 角色：`frontend-dev`（`.codebuddy/agents/frontend-dev.md`）。依据：`docs/specs/frontend-dev.md`（下称 spec，§ 引用其章节）、`docs/decisions/answers/*.md`（2026-12-28 已裁决口径），不重复抄录盘点与接口表。
> 范围：只改 `frontend/` 与本 spec/plan；本轮仅写文档，不执行 git；提交由主 Agent 统一按 `frontend-dev: <摘要>` 执行。
> 修订记录（2026-12-28）：T11/T12（关系裁定视图）按 spec §5 与设计 §8.1 移到 P3；`api/` 分域文件命名与 spec §3 对齐；修正 T1 行号与 §2 章节引用；同步里程碑与联调顺序措辞。
> 修订记录（2026-12-28，已裁决口径落地与复核）：按 `docs/decisions/answers/*.md` 将 §6 B1–B5 改为“已决议（2026-12-28）”；落地 BE-Q1 冻结清单与 BE-Q2 410 分批（P2 写批 / P3 读与导出批，旧 annotations 为 `GONE_USE_VERSIONED_ANNOTATION_API`）、BE-Q3 422 `data` 形状、KD-Q2（`sliceByRange(text, range)` 等冻结签名/`DiagramLayoutDTO`/`failedChecks` 6 项/422 定位）、DB-Q4·FE-Q4 旧数据夹具、FE-Q2·QA-Q4 测试分工与 `data-testid` 约定；复核修正 T3/T8/T9/T13/T14/T15/T16/T17 的前置依赖与完成标准（T13 不再标 `[待冻结]`、T8 含标签只读与切割比对移除、T6 含 `scripts/check.mjs`、410 验收 grep 写入 T14/T17）；残留见 spec §7.3 与本文 §6。
> 修订记录（P1 落地，frontend-dev）：`scripts.test` 取 `node --test tests/*.test.mjs`（Node 24 + Windows 下 `tests/` 目录参数不可用）；`api/mock/` 增加 `helpers.js`；P1 旧页 `data-testid` 实际清单见 spec §6。
> 修订记录（夹具接入，frontend-dev）：db 交付 `database/fixtures/legacy-docs.sample.json` 后，`frontend/tests/charIndex-regression.test.mjs` 已按实际结构（`startIndex/endIndex`、`relations[].endpoints[]`、`_meta.knownDrift`）重写并接入：8 项通过、0 切片漂移、2 项 `test.todo`、0 skip。
> 修订记录（P2 落地，frontend-dev）：T7（stores + GraphCanvas + `domain/diagramLayout`）、T8（命题标注视图）、T9（命题裁定视图）、T10（关系标注视图）、T13（多文书与文书级成员，新增 `views/TaskManage.js` 承担“已创建任务”）、T14 的**离线可完成部分**（旧写调用清零 + 旧入口退场）已完成；**P2 写批 410 的启用未执行**（需 backend 确认后按其窗口启用，见 §3 P2 执行结果）。P3 读/导出批（`getAnnotations`/`getFinalAnnotations`/`exportPrepare`）按要求保留未清零。`api.test.mjs` 改为 P2 方法集合（48 个），新增 `diagramLayout.test.mjs`/`stores.test.mjs`/`errorText.test.mjs`；`npm --prefix frontend test` 120 项（118 通过、2 `test.todo`、0 失败）、`npm --prefix frontend run check` 45 文件 0 失败。
> 修订记录（P2 联调收尾，frontend-dev）：backend 确认 spec §7.5 六项；(1) `stores/annotation.js` 的 `baseVersion` 改取 DTO `baseVersion`（乐观锁列 `annotation_versions.version`），不再取 `versionNo`——修复首次保存后 `versionNo` 不变导致二次保存 409 的问题；视图版本展示改取 `versionNo` 并保留 `baseVersion` tag；(2) 核对 `relation-versions/current` 的 `propositions`/`relations`、workspace `columns[]`（`versionId/annotationVersionId/annotatorId/annotatorName(null 降级)/versionNo/status`）、`/users`、`/guides`、`/tasks/:taskId/labels` 读取口径，`VersionCompare`/`PropositionAdjudicate` 补 `annotatorName=null` 与 `annotationVersionId` 降级；(3) mock 同步 `baseVersion` 与 `annotationVersionId`，单测补二次保存与关系 DTO 候选命题用例。T14 仍保留：P2 写批 410 启用窗口、真实后端手测与旧模板清理（随 P3 T17）。
> 修订记录（P3 落地，frontend-dev）：T11/T12（关系裁定工作台 + 唯一命题集修订/专家裁决/工作台布局、`rel-adjudicate` 入口）、T15（导出页改任务级导出 + 受控下载、移除 `positions` 与本地布局、按 `canExport` 显隐）、T16（结果只读查阅 `GET …/result`，只读复用 `GraphCanvas`，清零 `getAnnotations`/`getFinalAnnotations`）、T17（错误/权限/409/410/422 提示统一 + `GranularityHint` + 全局 `ErrorBanner`）、T19（登录文案与密码必填、指南管理页 `/guides*` 读写、用户管理 `can-export`、审计日志新 items 形状）均完成（离线验证）。另修复 P2 缺陷：新增 `frontend/views/vue.js`（P2 视图 `from './vue.js'` 缺模块，浏览器会 404 导致入口脚本整体失败）。详见下方“P3 执行结果”、spec §7.6 待确认项。

## 1. 总体策略

- **先可开工的、后等冻结的**：P1 只做“行为不变”的抽取（`api/`、`domain/charIndex`、ESM 入口、mock 骨架、测试与工程底座），不依赖新接口；P2 起切已冻结流程（设计第 6 章 + BE-Q1 冻结清单，含命题/关系标注、命题裁定、任务容器与文书级成员）；P3 关系裁定/导出/结果查阅；P4 教学（字段/bizCode 待 P4 冻结）与页面收尾、Vite。
- **单文件渐进退场**：`frontend/index.html` 始终是可打开入口；每切一个视图才删对应旧代码，未切换部分保持现状可运行；旧接口清零按 §4 批次通知后端启用 410。
- **口径不变**：字符索引 UTF-16 `[start,end)`；不判定裁定结果、不自动比对、不预选版本、不计算差异度；图示一致性仅提示，硬校验以服务端为准（spec §8）；权限/导出按账号级口径，服务端 403 为准。
- **测试与归属**：frontend-dev 拥有 `frontend/package.json`、`frontend/tests/*.test.mjs`、`frontend/scripts/check.mjs`、P4 的 `frontend/vite.config.js`/`frontend/main.js`；qa 拥有根 `tests/`（含 `tests/frontend/` L5）、CI 与 lint 配置；前后端互不写对方目录。

## 2. 背景约束（执行时须记住）

- 加载方式（B2 已裁决）：现状为 Vue 3 global CDN + axios CDN + 内联 `setup()`（`index.html:8-9`、`4250-7404`）；P1–P3 原生 ESM（`<script type="module">`，零构建，`frontend/index.html` 为唯一入口）；`server/app.js:40` 静态托管整个 `frontend/`，新增子目录直接可访问，不改后端；P4 切 Vite 产物 `frontend/dist`。
- `frontend/package.json`（P1 T6 新建）：`"type":"module"`、`test`：`node --test tests/*.test.mjs`（P1 实测取 glob；`tests/` 目录参数在 Node 24 + Windows 被当模块解析而失败）、`check`：`node scripts/check.mjs`，零依赖（无需 `npm install`）；P4 追加 `build`/`preview`/`devDependencies.vite` 与 `frontend/package-lock.json`。
- 浏览器模块内不裸 `import 'axios'`，从全局 `axios`/`localStorage` 注入，便于 Node 单测；`auth_token` 键名与 `auth:unauthorized` 事件名保持不变。
- 统一信封兼容（FE-Q1 #6、BE-Q2 #4）：新端点/统一信封成功 `HTTP 200 {code:0,bizCode:'OK',message,data,traceId}`、失败 `code`=HTTP、`traceId` 32 位 hex；P1–P2 保留路由（auth/users/admin、`GET /labels`、`GET /tasks/:taskId/labels`、`/health`）仍旧 `{code,message,data}`（失败 `fail()` 默认 HTTP 200 + `code:1`），P3 切统一信封；`http.js` 兼容两者，以 `code===0` 判成功。仓库根 `tests/` 只扫根目录，不误扫 `frontend/tests/`；前端单测不连库。
- `/auth/me` 返回 `{id, username, displayName, email, phone, organization, roles:string[], teachingRole, canExport}`；`canExport = (users.can_export===1) || roles.includes('creator')`（账号级）；`GET /tasks`/`GET /tasks/my`（`/my-tasks` 别名）返回 `{items: TaskDTO[]}` 含 `taskDocuments[]`（`TaskDocumentItem`，`/my-tasks` 仅留有 `myRoles` 的文书）；过渡兼容旧字段 P2–P3 临时保留、不进新契约断言（BE-Q1(h)(i)）。
- 旧接口 410 分批（BE-Q2，替代旧“P2 起全部 410”）：
  - **P2 写批**：`PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit`（`GONE_USE_VERSIONED_ANNOTATION_API`，T8/T10 清零）；`POST /tasks/:id/adjudicate`（`GONE_USE_PHASED_ADJUDICATION`，T9/T14）；`PUT /tasks/:id/assignees`、`PUT /tasks/:id/adjudicators`、`POST /tasks/bulk-assign`、`POST /tasks/bulk-adjudicators`（`GONE_TASK_LEVEL_ASSIGNMENT`，T13）；`POST /labels`、`DELETE /labels/:code`（`GONE_LABELS_MANAGED_BY_GUIDE`，T8 优先移除内嵌写按钮，未移除顺延 T19）。
  - **P3 读/导出批**：`POST /exports`（`GONE_USE_TASK_EXPORT_API`，T15，与后端新导出同批）；`GET /tasks/:id/annotations`（T8+T16）、`GET /tasks/:id/final`（T16）、`GET /tasks/:id/review`（T8+T9），均 `GONE_USE_VERSIONED_ANNOTATION_API`；P1–P2 读路径保留供旧标注页/结果页使用。
  - **P4**：`GET/POST /teaching/practice`（T18，现未调用）。
  - 保留不 410：`GET /labels`、`GET /tasks/:taskId/labels`、`PUT /tasks/:taskId`（新语义）、`POST /tasks`（仅入参收紧）、`POST /tasks/:taskId/reset`、`POST /documents/parse`、`POST /documents/extract-reason`、`/auth/*`、`/users*`、`/admin/*`。
- 旧 annotations 的 410 bizCode `GONE_USE_VERSIONED_ANNOTATION_API` 已裁决（第 60 码）；kernel 补登记进 `BIZ_CODE_HTTP` 410 组后才启用该批 handler（跨组待办，见 §6 残留）。
- `?mock=1` 默认关闭；仅 URL `?mock=1` 或 `localStorage.laas_mock=1` 开启（URL 优先），`?mock=0` 或 remove 关闭；仅拦截未就绪流程（命题定版、命题裁定、关系裁定、导出、教学），不拦截 `/auth/*`、`/auth/me` 与保留接口；开启时顶部 `mock-banner`；mock 结果不作验收证据。
- 测试库统一 `argument_annotator_v2_test`（前端不连测试库、不写 DB 代码）；`?mock=1` 用例仍需可登录后端 + 测试库种子；前端手测用团队约定的运行后端实例。

## 3. 任务清单

> 状态：`[现在]` 可立即开工；`[已冻结]` 接口/口径已冻结可按契约施工；`[P4 待冻结]` 仅 P4 教学字段/bizCode。

### P1 抽取与工程底座（对应 spec §5 P1，全部 `[现在]`）

| 编号 | 目标 | 涉及文件 | 前置依赖 | 完成标准 |
| --- | --- | --- | --- | --- |
| T1 | 抽 `api/http.js`：迁移 `4257-4316`（`API_BASE`、`resolveDownloadUrl`、axios 实例与拦截器）；双形态信封解包（统一信封/旧 `{code,message,data}`，`code===0` 判成功），非 0 抛错带 `bizCode/data/status/traceId` 且保留 `message`；401 清 `auth_token` + 派发 `auth:unauthorized`；新增 `newIdempotencyKey()`（≤64 字符，先不启用）与 `withIdempotency(method)` 占位 | `frontend/api/http.js` | 无 | 页面登录后请求头、401 跳转与改动前一致；`npm --prefix frontend test` 中 `http.test.mjs` 通过（旧/新信封、非 0 code、HTTP 错误信封、401 分支） |
| T2 | 抽旧 `api` 对象（`4321-4379`，约 35 方法）到按域模块并汇总导出，`index.html` 改引用同一实现；新增 `api/mock/` 注册位（默认关闭） | `frontend/api/{auth,users,admin,guides,tasks,documents,annotation,adjudication,exports,teaching}.js`、`frontend/api/index.js` | T1 | 新旧方法名、返回值、错误形态逐一对照无差异；`api.test.mjs` 通过 |
| T3 | 抽 `domain/charIndex.js`：按 spec §4.3/KD-Q2 冻结签名 `utf16Length`、`sliceByRange(text, range)`、`clampRange(range, textLength)`、`isValidRange(range, textLength)`、`rangesOverlap`（相接不算重叠）、`selectionToOffset(container, selection)`、`offsetToRange(start, end, textLength)`；接管 `showExtraction`（`5397-5409`）、`getSelectionRange`（`6423-6443`）、`doSourceSearch`（`6400`）的偏移换算，DOM 偏移规则维持现状；旧数据回归：`frontend/tests/charIndex-regression.test.mjs` 已接入 db 交付的 `database/fixtures/legacy-docs.sample.json`（`propositions[].startIndex/endIndex`、`_meta.knownDrift`；纯 Node 读 JSON，断言 `utf16Length`、理由切片、每条旧命题切片回环、不重叠、关系端点与 `dedupKey` 可解析；**已通过、0 切片漂移**；DOM 渲染偏移与 P3 只读缺口 `test.todo` 注明） | `frontend/domain/charIndex.js`、`index.html` 三处改调用、`frontend/tests/charIndex*.test.mjs` | 无（夹具已由 db 于 2026-12-31 交付至 `database/fixtures/legacy-docs.sample.json`） | `charIndex.test.mjs` 覆盖 UTF-16 代理对/emoji（`"😀".length===2`、`"a😀b"` emoji `[1,3)`）、空/负区间、越界、相接/重叠/包含、`slice` 回环、DOM 选区↔偏移纯函数；旧页手工标注含 emoji 理由 `source.slice(start,end)===选中文本`；回归脚本通过或漂移项列明 |
| T4 | `index.html` 内联脚本改原生 ES Module 入口（`<script type="module">`），仅 `import` 上述模块，其余代码不动；修正模块延迟执行带来的挂载时序 | `frontend/index.html`、`frontend/main.js`（如需要） | T1–T3；B2 已裁决 | 页面无控制台报错；P1 手测路径（spec §6）全通过；不改业务行为 |
| T5 | 建 mock 适配器（spec §4.5）：统一信封（错误信封 `code`=HTTP 状态，`traceId` 32 hex）+ 表 6-4b/已冻结 DTO（含 KD-Q2 布局/`failedChecks`、BE-Q3 422），覆盖被阻塞流程（命题定版、命题裁定、关系裁定、导出、教学）；默认关闭，`?mock=1` 或 `localStorage.laas_mock=1` 开启（URL 优先，`?mock=0`/remove 关闭）；不拦截 `/auth/*`、`/auth/me` 与保留接口；开启时顶部 `mock-banner` | `frontend/api/mock/{index,proposition,adjudication,export,teaching}.js`、`frontend/tests/mock.test.mjs` | T2；DTO 以 spec §4/§4.3 冻结字段为准，可先行 | mock 响应字段逐项断言；默认关闭时页面零影响；`?mock=1` 出现 `mock-banner` |
| T6 | P1 收口：`frontend/package.json`（`test`: `node --test tests/*.test.mjs`；`check`: `node scripts/check.mjs`）、`frontend/scripts/check.mjs`（遍历 `api/domain/components/stores/views/scripts` 与 `main.js` 逐文件 `node --check`，任一失败非 0）；P1 回归与交付说明 | `frontend/package.json`、`frontend/scripts/check.mjs`、`frontend/tests/*.test.mjs` | T1–T5 | 仓库根 `npm --prefix frontend test`、`npm --prefix frontend run check` 通过；旧页关键入口补 `data-testid`（登录、创建任务提交、提交标注、保存裁定、导出按钮）；P1 手测条目与结果写入交付说明 |

### P2 四阶段标注/命题裁定工作台、多文书与文书级成员（对应 spec §5 P2）

| 编号 | 目标 | 涉及文件 | 前置依赖 | 完成标准 |
| --- | --- | --- | --- | --- |
| T7 | `stores/`（auth/task/annotation/adjudication/notify）与 `GraphCanvas`：以 `renderGraph`（`6619-6941`）为蓝本，缩放 25%–400%（`0.25`–`4.0`），布局转 `{nodes,edges,canvasW?,canvasH?,zoom?}`（key=`propCode`/`relCode`、像素坐标、边 `{from:relationKey,to:endpointKey,type}`、缺省 `1000×720/1.00`），图元语义按 BR-40，点击图元定位原文、点击命题高亮图元（BR-41），只读态禁拖拽/保存；布局保存调 `PUT /tasks/:taskId/documents/:documentId/annotation-diagram`（`AnnotationDiagramVO`，`layoutVersion` 乐观锁，失配 409 提示重载） | `frontend/stores/*.js`、`frontend/components/GraphCanvas.js`、`frontend/domain/diagramLayout.js` | `[已冻结]` BE-Q1(e)；KD-Q2 2.2 | 缩放/拖拽/平移/复位后重新打开布局一致；图元数≠命题数仅提示；组件单测（布局换算）通过；`data-testid`：`graph-canvas/zoom-in/zoom-out/zoom-reset` |
| T8 | 命题标注视图：`SourcePane`+`PropositionList`，框选→草稿（自动保存 `PUT proposition-versions/current`，带 `baseVersion`）→定版（`POST …/finalize` + `Idempotency-Key`，`replayed:true` 按成功）；409/422 按 spec §4.3 定位；移除标注页内嵌标签启用/删除按钮（`6594/6609`），标签只读展示 v1.2 已发布类型（过渡 `GET /labels` 或 `GET /tasks/:taskId/labels`，`SM-C`）；移除“阶段一明细·双人切割比对”UI 与 `getReview` 切割请求；从该视图与 `api/annotation.js` 移除旧 `PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit` 及 `addLabel/deleteLabel` 调用 | `frontend/views/PropositionAnnotate.js`、`frontend/components/{SourcePane,PropositionList,ErrorBanner,EmptyState}.js`、`frontend/api/annotation.js` | `[已冻结]` 表 6-1 :417/表 6-3 :448；BE-Q1(c)(e) | spec §6 P2：框选→定版→第二标注人可见；单版本可走通；标签只读无写按钮；旧 `saveAnnotations/submitAnnotations/addLabel/deleteLabel` 调用清零（grep 无旧写匹配）；`data-testid`：`prop-pane/prop-list/prop-finalize` |
| T9 | 命题裁定视图：`workspace` 加载、`PUT draft`、`POST submit`（`Idempotency-Key`，展示 `PropositionAdjudicationResultVO` 关键字段与 `replayed`）、`reopen-personal-finalization`；`VersionCompare` 并排只读（单版本也展示），数据源为 workspace `columns`（不调用 `/review`）；不预选版本、不自动判定；`blockingItems`（`kind`/`targetKey`/`relationIds`/`reason`）与 warnings/`granularityHint` 仅提示；旧裁定页入口随 T9 退场，删除旧 `api.adjudicate` 调用 | `frontend/views/PropositionAdjudicate.js`、`frontend/components/VersionCompare.js`、`frontend/api/adjudication.js` | T8；`[已冻结]` 表 6-1 :416、表 6-3 :439-442、BE-Q3 | 两标注人不同结论可并排查看并提交；重复提交 `replayed:true` 按成功处理；422 `issues` 定位；`data-testid`：`adj-workspace/adj-columns/adj-blocking-list/adj-warning-list/adj-draft-save/adj-submit/adj-doc-state/adj-readonly-banner/adj-error-banner`（附 `data-biz-code`、`data-trace-id`）；列表项 `adj-item`+`data-target-key`/`data-action` |
| T10 | 关系标注视图：`relation-versions/current` 草稿、`RelationEditor` 嵌套端点与关系编辑、`submit`（`declareNoRelation`+理由去空白≥10 字，空关系声明无效服务端 422 `VALIDATION_EMPTY_RELATION_NOT_DECLARED` 展示）；复用 `GraphCanvas` 与标注布局保存；旧关系标注相关 `saveAnnotations/submitAnnotations` 调用清零 | `frontend/views/RelationAnnotate.js`、`frontend/components/RelationEditor.js` | T7、T8；`[已冻结]` 表 6-3 :443、:448 | 含嵌套端点的关系提交成功；空关系不填理由被前端先拦、服务端 422 可定位；`data-testid`：`rel-pane/rel-submit/rel-no-relation/rel-no-relation-reason`、`rel-item-<relCode>` |
| T13 | 多文书与文书级成员（F2 已冻结）：创建任务（`POST /tasks` 仅容器：`name/guidelineVersionId?/expertReferralEnabled?/expertBackfillDays?/documentIds?`，数据池 `GET /documents` 选文书、`PUT /tasks/:taskId/documents/:documentId/members` 文书级成员/角色 `{annotatorIds, adjudicatorId}`）、我的任务按 `GET /tasks/my` 的 `taskDocuments[]` 与 `docState` 展示入口；`GET /tasks/:taskId/documents/:documentId` 取详情；旧单文书任务兼容打开；清除旧 `updateAssignees/updateAdjudicators/bulkAssign/bulkAdjudicators` 与旧 `{tasks:[...]}`/`sourceText` 入参调用；旧 `PUT /tasks/:id` 重命名语义废止 | `frontend/views/{CreateTask,MyTasks}.js`、`frontend/api/{tasks,documents}.js` 或旧区域改造 | `[已冻结]` BE-Q1(a)(b)(d)(i)；B4 已裁决 | 旧单文书任务仍可打开；指定文书标注员在“我的任务”只看到被分配文书（`myRoles.length>0`）；4 个任务级分配旧调用清零；成员冲突/兼任提示对应服务端错误码；`data-testid`：`task-row-<taskDocumentId>` 等 |
| T14 | P2 联调与旧写接口退场：与 `backend-modules` P2 上线同窗，确认 T7–T10/T13 新流程全绿；删除旧标注/裁定提交调用与 `api/*` 对应旧方法；按 spec §4.4 执行清零 grep 并将结果写入交付说明，通知 backend 启用 P2 写批 410；旧裁定页入口/旧批量分配入口退场；保留 P3 读路径不 410 | `index.html`、`frontend/views/*`、`frontend/api/*` | T7–T10、T13 且后端 P2 就绪 | P2 范围新流程全绿；旧 `PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit`、`POST /tasks/:id/adjudicate`、任务级分配、`POST/DELETE /labels`（T8 已清）请求数为 0；P2 写批 410 不触发未切换页面；grep 证据入交付说明 |

**P2 执行结果（2026-12-31，frontend-dev）**

| 任务 | 状态 | 说明 |
| --- | --- | --- |
| T7 | 已完成（离线） | `stores/{auth,task,annotation,adjudication,notify,reactive}.js`、`components/GraphCanvas.js`（25%–400%、拖拽/平移/复位、只读禁拖、SVG 渲染）、`domain/diagramLayout.js`（布局换算/图元计数/F3 提示）；布局保存 `PUT …/annotation-diagram`（`layoutVersion` 乐观锁，失配 409 由 `ErrorBanner` 提示刷新重载）；`data-testid` 见 spec §6 |
| T8 | 已完成（离线） | `views/PropositionAnnotate.js` + `components/{SourcePane,PropositionList,ErrorBanner,EmptyState}.js`；`proposition-versions/current` + `finalize`（`Idempotency-Key`，`replayed` 按成功）；要素类型只读展示（`GET /tasks/:taskId/labels` → `GET /guides/:versionId`），无写按钮；旧“阶段一明细·双人切割比对”UI 与 `getReview` 请求已移除 |
| T9 | 已完成（离线） | `views/PropositionAdjudicate.js` + `components/VersionCompare.js`；`proposition-adjudication/{workspace,draft,submit,reopen-personal-finalization}`；并排只用 workspace `columns`（不调用 `/review`）；不预选版本、不自动判定；`blockingItems`（`kind`）/`warnings`/`granularityHint` 仅提示；旧裁定页入口退场 |
| T10 | 已完成（离线） | `views/RelationAnnotate.js` + `components/RelationEditor.js`；`relation-versions/current` + `submit`（`Idempotency-Key`）；嵌套端点（关系作端点）、空关系声明前端先拦（去空白 ≥10 字）、服务端 422 可定位 |
| T13 | 已完成（离线） | `views/{CreateTask,TaskManage,MyTasks}.js` + `components/MemberEditor.js`；`POST /tasks` 仅容器 + `GET/POST /documents` 数据池 + `PUT …/members` 文书级成员 + `POST /tasks/:taskId/submit`（E01）/`reset`/`terminate`；`GET /tasks/my` 按 `taskDocuments[]` 与 `docState` 分流入口；旧 `{tasks:[...]}`/`sourceText` 入参与 4 个任务级分配调用清零 |
| T14 | **部分完成（联调项已收尾）** | 离线部分已做：旧写调用清零（grep 见下）+ 旧写方法删除 + 旧入口退场（`annotate`/`arbitrate`/`reannotate` 从 `allowedViews` 移除，模板置 `v-if="false"`）。后端已确认 spec §7.5 六项：前端已修正 `baseVersion` 取 DTO `baseVersion`（不再取 `versionNo`）、workflow 读取字段与 mock 对齐并补测。**待办**：通知 backend 启用 P2 写批 410（等 team-lead 决策与 backend 窗口）、真实后端手测复核、旧模板/旧 computed 清理（随 P3 T17） |

- **清零 grep 结果**（`grep -rnE 'tasks/\$\{[^}]+\}/(annotations|adjudicate|assignees|adjudicators|final|review)|tasks/bulk-(assign|adjudicators)|/exports|/labels' frontend/index.html frontend/views frontend/api`）：仅剩注释，以及 P3 读/导出批保留项 `api/annotation.js` 的 `getAnnotations`（`GET /tasks/:id/annotations`）、`getFinalAnnotations`（`GET /tasks/:id/final`）、`api/exports.js` 的 `exportPrepare`（`POST /exports`）、只读保留的 `api/guides.js`（`GET /labels`、`GET /tasks/:taskId/labels`）与 mock 新导出端点（`/tasks/:taskId/exports`、`/exports/:exportId/download`）；**P2 写批（`PUT …/annotations`、`POST …/annotations/submit`、`POST …/adjudicate`、`PUT …/assignees`、`PUT …/adjudicators`、`POST /tasks/bulk-assign`、`POST /tasks/bulk-adjudicators`、`POST /labels`、`DELETE /labels/:code`）与 `GET /tasks/:id/review` 调用数为 0**。`index.html` 现存 `api.*` 调用集合：`me/logout/login/register/updateProfile/changePassword/deactivateMe/listUsers/listLabels/taskLabels/listTasks/resetTask/extractReason/getDocument/getAnnotations/getFinalAnnotations/exportPrepare/adminListUsers/adminSetCreator/adminAuditLogs/adminDeactivateUser`（均在 P2 方法集合内）。

### P3 关系裁定、导出、只读查阅与校验体验（对应 spec §5 P3）

| 编号 | 目标 | 涉及文件 | 前置依赖 | 完成标准 |
| --- | --- | --- | --- | --- |
| T11 | 关系裁定视图：`relation-adjudication/workspace`/`draft`/`submit`；`blockingItems`（`kind:'PENDING_RELABEL'\|'PENDING_TIE'\|'PENDING_EXPERT'`、`targetKey`、`relationIds`、`status`/`deadlineAt`/`reason`）清单与清零动作（`RESOLVE_RELABEL`/`REJECT`）；空关系声明（`declareNoRelation`+理由≥10 字）；`granularityHint` 仅提示、warnings（`WARN_PENDING_REMAP`）展示、`PENDING_REMAP` 不阻断；按 `Idempotency-Key` 重试复用 | `frontend/views/RelationAdjudicate.js`、`frontend/api/adjudication.js` | T10；`[已冻结]` 表 6-1 :410-411、I-2/I-4、BE-Q3 | 409 `CONFLICT_PENDING_ITEMS` 列 `data.blockingItems` 且可按 `targetKey` 跳转处理；阻断项清零后可提交并回显 `replayed`；`data-testid`：`reladj-*`、`adj-blocking-list` 等价结构 |
| T12 | 关系裁定补齐：唯一命题集修订面板（`proposition-revisions` 五 `kind`、`changeReason≥10` 字、`baseRevisionNo`、`PENDING_REMAP` 仅 warning）、专家裁决登记/回填/撤回（`CREATE`/`BACKFILL`/`WITHDRAW`）、工作台布局 `PUT …/relation-adjudication/diagram`（`WorkbenchDiagramVO`） | 同上 + `frontend/components/RevisionPanel.js` | T11 | 修订后展示 `pending` 与受影响关系；撤回/回填后列表状态正确；布局 `layoutVersion` 失配 409 提示重载 |
| T15 | 导出页改调 `POST/GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`（`Idempotency-Key` 必填，format `JSON/EXCEL/SVG/PNG/JPG`，界面显示 Excel/PNG/JPG）；移除 `positions` 上传（`7132-7139`）与本地布局覆盖，布局取服务端快照；展示导出记录、指南版本 `v1.2` 与 `manifest_json.snapshot_ids`；按 `/auth/me.canExport`（缺失按 `false`）显隐入口；删除旧 `exportPrepare`/`doExport` 旧调用；清零旧 `POST /exports` 后通知 backend 启用 P3 批 410（`GONE_USE_TASK_EXPORT_API`；`/exports` 静态目录下线） | `frontend/views/Export.js`（或旧区域）、`frontend/api/exports.js` | `[已冻结]` 表 6-1 :418、:444；BE-Q1(h)、BE-Q2 #10 | 无导出权账号看不到入口且直调 403 `FORBIDDEN_CANNOT_EXPORT` 有提示；未全部裁定 409 `CONFLICT_EXPORT_TASK_NOT_READY` 提示；重复导出新增记录并复用快照；`data-testid`：`export-create/export-list` |
| T16 | 结果只读查阅：`GET /tasks/:taskId/documents/:documentId/result`，只读复用 `GraphCanvas`；展示原文、最终命题集/关系集、空关系声明、布局（缺失用确定性布局并提示“无存证布局”）、指南版本 `v1.2`、`diagramHash`/`snapshotHash`；无任何编辑/提交入口（BR-66）；清除旧 `GET /tasks/:id/final` 与旧结果页 `GET /tasks/:id/annotations`（`mine` 模式）调用（通知 backend P3 读批启用 410） | `frontend/views/ResultView.js`、`frontend/api/documents.js` | T15（或并行）；`[已冻结]` 表 6-1 :419、:445、:473 | 浏览记录由服务端 `RESULT_VIEW` 产生；DOM 中无提交类按钮；409 `CONFLICT_RESULT_NOT_AVAILABLE` 有提示；`data-testid="result-view"`；旧读路径调用清零（T8+T16） |
| T17 | 错误与权限提示统一：`api/http.js` 映射 401/403（含 `FORBIDDEN_INDEPENDENCE`/`FORBIDDEN_CANNOT_EXPORT`/`FORBIDDEN_NOT_GUIDE_ADMIN`/`FORBIDDEN_NOT_MEMBER`/`FORBIDDEN_NOT_ADJUDICATOR`/`FORBIDDEN_NOT_ANNOTATOR`/`FORBIDDEN_NOT_CREATOR`）/404/409（`CONFLICT_PENDING_ITEMS`→`blockingItems`、`CONFLICT_VERSION_STALE`/`CONFLICT_NEW_VERSION_ARRIVED`→刷新重载）/410（“功能已升级，请刷新页面重试”）/422 到统一 `ErrorBanner`/弹窗；422 按 `ValidationIssue`/`failedChecks` 定位（6 个 check id 映射见 spec §4.3，定位项 `adj-failed-check`+`data-check-code`）；`granularityHint`/warnings 提示位统一；错误元素附 `data-biz-code`、`data-trace-id`；清除旧 `GET /tasks/:id/review` 残留（T8+T9 清零） | `frontend/api/http.js`、`frontend/components/ErrorBanner.js`、各视图 | T8–T12、T15–T16 | 五类错误各有可视提示与恢复动作（重载/重试/跳转）；独立性/导出无权限提示明确；P3 读批清零 grep 结果入交付说明；`data-testid="error-banner"` |

**P3 执行结果（2026-12-31，frontend-dev；T11/T12 已按 team-lead 补做指令完成）**

| 任务 | 状态 | 说明 |
| --- | --- | --- |
| T15 | 已完成（离线） | `views/Export.js` + `api/exports.js`（`POST/GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`，`Idempotency-Key` 复用重试）+ `domain/exportFormats.js`；格式 `JSON/EXCEL/SVG/PNG/JPG`（界面显示 Excel/PNG/JPG）；**移除 `positions` 上传与本地布局覆盖**，布局取服务端快照；展示导出记录（`snapshotIds`）/`replayed`/指南版本文本 `v1.2`；入口按 `/auth/me.canExport` 显隐（`permissions.canExport` 改为仅取账号级 `canExport`，缺失 `false`）；403 `FORBIDDEN_CANNOT_EXPORT`、409 `CONFLICT_EXPORT_TASK_NOT_READY` 由 `ErrorBanner` 展示；删除 `exportPrepare` 与旧 `doExport`/`gotoExport`/`exportHistory`/`resultExportDialog`/`doResultExport`；`data-testid`：`export-create`、`export-list` 等见 spec §6 |
| T16 | 已完成（离线） | `views/ResultView.js` + `domain/resultView.js`；`GET /tasks/:taskId/documents/:documentId/result`，只读复用 `SourcePane` + `GraphCanvas`，**无任何编辑/提交/导出入口**（BR-66）；展示原文（DTO 缺 `sourceText` 时回落 `GET …/documents/:documentId` 的 `document.sourceText`）、最终命题集/关系集、空关系声明、存证布局（缺失用 `buildLayoutJson` 确定性布局并提示“无存证布局”，不读 localStorage）、指南版本 `v1.2`、`diagramHash`/`snapshotHash`、`docState`/`snapshotId`；删除 `getAnnotations`/`getFinalAnnotations` 与旧结果页双模式（`switchResultMode`/`resultViewMode`/本地布局）|
| T17 | 已完成（离线） | `domain/errorText.js` 增 `granularityLines`/`warningLines` 与 P3 409 文案（`CONFLICT_RESULT_NOT_AVAILABLE`/`CONFLICT_STATE_TRANSITION_NOT_ALLOWED`/`CONFLICT_GUIDELINE_VERSION_EXISTS`）；新增 `components/GranularityHint.js`（命题裁定工作台改用，`testid` 仍 `adj-granularity-hint`）；新页面与旧页（登录/用户管理/审计日志）统一 `ErrorBanner`（`error-banner` + `data-biz-code`/`data-trace-id`），登录错误亦带 `data-biz-code`/`data-trace-id`；410 统一文案沿用 `GONE_MESSAGE`（不暴露旧路径），409 版本失配带“刷新重载”按钮 |
| T19 | 已完成（离线） | 登录页文案改“账号密码登录”（密码必填，删除“免密/任意密码”，快捷登录标注初始密码）；新增 `views/GuideManage.js`（`GET /guides`、`GET /guides/:versionId` + `POST /guides`、`POST …/publish`、`PATCH …/element-types/:typeId`、`POST …/disable`，`v1.2`，非 admin 只读、403 `FORBIDDEN_NOT_GUIDE_ADMIN` 由 `ErrorBanner` 展示）；用户管理增 `PUT /admin/users/:id/can-export`（`adminSetCanExport`）与用户行 `canExport` 标签/按钮；审计日志按新 items 形状（`eventType/action/operatorName/operatorRole/taskId/taskDocumentId/entity/result/before/after/traceId/ip`，兼容旧 `username/payload` 行）；nav 增 `export`（按 `canExport`）与 `guide-manage`（置末，标注/裁定角色仍先落“我的任务”） |
| T11 | 已完成（离线） | `views/RelationAdjudicate.js` + `stores/relationAdjudication.js` + `api/adjudication.js` 6 条关系裁定端点（`relation-adjudication/{workspace,draft,submit,proposition-revisions,diagram,expert-referrals}`）；`blockingItems`（`kind`/`targetKey`/`relationIds`/`status`/`deadlineAt`/`reason`）清单 + 清零动作 `RESOLVE_RELABEL`（重绑载荷 `valueJson={relationId,typeCode,endpoints[]}`）与 `REJECT`；409 `CONFLICT_PENDING_ITEMS` 的 `data.blockingItems` 在 `reladj-error-blockers` 逐条列出并可点击 `targetKey` 跳转；空关系声明 `declareNoRelation` + 理由去空白 ≥10 字（前端先拦，服务端 422 仍可定位）；`granularityHint`/`warnings` 仅提示（`<granularity-hint testid="reladj-granularity-hint">`）；提交 `Idempotency-Key` 重试复用、`replayed:true` 按成功展示；并排只用 workspace `columns`（`VersionCompare` 扩展支持 `relations[]` 与 `declareNoRelation`）；只读态禁保存/提交/布局/修订/专家裁决 |
| T12 | 已完成（离线） | `components/RevisionPanel.js`（`proposition-revisions` 五 `kind`：`ADD`/`REMOVE`/`MERGE`/`UPDATE_BOUNDARY`/`RELABEL_TYPE`，`changeReason≥10`、`baseRevisionNo` 取 `workspace.uniquePropositionSet.revisionNo`、`baseVersion` 取草稿版本；展示 `RevisionResultVO` 的 `pending{PENDING_RELABEL,PENDING_TIE}`/`affectedRelationIds`/`affectedTargetKeys`，`PENDING_REMAP` 仅 warning）；专家裁决面板 `CREATE`/`BACKFILL`/`WITHDRAW`（`ExpertReferralVO` 回显）；工作台布局 `PUT …/relation-adjudication/diagram`（`WorkbenchDiagramVO`，首存不传 `layoutVersion`、续存携带乐观锁，失配 409 由 `ErrorBanner` 提示刷新重载）；`GraphCanvas` 只读/可拖拽随 `editable` |
| T11/T12 入口 | 已完成 | `stores/task.js` `resolveDocumentEntry`：`PENDING_RELATION_ADJUDICATION`/`RELATION_ADJUDICATING` 对裁定人返回 `view:'rel-adjudicate'`（标注者与无角色成员仍只读等待，不再出现“P3 提供”旧提示）；`index.html` 新增 `rel-adjudicate` 视图注册/分段、`allowedViews`（`canAdjudicate`）与 `go()` 允许列表；入口仍由「我的任务」文书卡片进入 |

- **P3 清零 grep 结果**（同 spec §4.4 命令）：匹配项仅剩注释、白名单新路径（`/tasks/:taskId/exports`、`/exports/:exportId/download`、`…/result`）与只读保留项（`GET /labels`、`GET /tasks/:taskId/labels`）与 mock 新导出端点；**旧 `exportPrepare`（`POST /exports`）、`getAnnotations`（`GET /tasks/:id/annotations`）、`getFinalAnnotations`（`GET /tasks/:id/final`）调用与 api 方法均已清零删除**（`tests/api.test.mjs` 增清零回归）。`index.html` 现存 `api.*` 调用：`me/logout/login/register/updateProfile/changePassword/deactivateMe/listUsers/listLabels/taskLabels/listTasks/resetTask/extractReason/getDocument/adminListUsers/adminSetCreator/adminSetCanExport/adminAuditLogs/adminDeactivateUser`（全部在 P3 方法集合内）。
- **测试与检查**：`npm --prefix frontend test` 150 项（148 通过、2 `test.todo`、0 失败；含新增 `relationAdjudication.test.mjs` 与 `api.test.mjs` 方法集合 60 个）；`npm --prefix frontend run check` 55 文件 0 失败；另用 Node 逐个 import `api|api/mock|components|domain|stores|views` 模块均成功（不含 `index.html` 内联脚本，另以 `node --check` 单独验证其语法）。
- **P3 修掉的 P2 缺陷**：P2 全部 `views/*.js` 写 `import ... from './vue.js'`，但当时只存在 `components/vue.js`；浏览器加载 `views/vue.js` 会 404 并使 `index.html` 的 `<script type="module">` 整体启动失败（`node --check` 与单测都不 import 视图，故 P2 未暴露）。P3 新增 `frontend/views/vue.js`（转发 `../components/vue.js`）修复，不改 P2 文件。
- **未完成/待跨智能体输入**：① 真实后端手测（导出/结果/指南读写/导出授权需后端 P3 端点实现后联调，后端 `export` 模块 api/service 目前仍为骨架 `notImplemented`；关系裁定 6 条端点后端实现情况待 `backend-modules` 确认）；② spec §7.6 六项字段待 `backend-modules` 确认（`FinalResultDTO` 的 `sourceText`/`diagramHash`/`snapshotHash` 落点、`uniquePropositionSet/uniqueRelationSet` 元素命名、`diagramLayout` 形状、`download` 失败分支响应形态、指南写响应、`admin/users.canExport`）；③ 关系裁定工作台待确认项（见 spec §7.6 第 7–9 项：`workspace` 是否下发 `draft`/`layout`、`RelationVersionColumnDTO` 是否含 `declareNoRelation`、`RESOLVE_RELABEL` 载荷 `valueJson` 的端点键名）；④ P3 读/导出批 410（`GONE_USE_TASK_EXPORT_API`、`GONE_USE_VERSIONED_ANNOTATION_API`）的**启用窗口**需 backend 依据本 grep 结果决定，前端不自行通知启用（`GET …/review` 已由 P2 清零，`/exports` 静态目录下线同批）。

### P4 教学、其余页面与 Vite（对应 spec §5 P4）

| 编号 | 目标 | 涉及文件 | 前置依赖 | 完成标准 |
| --- | --- | --- | --- | --- |
| T18 | 教学系统：按 BE-Q1(g) 最小集（`GET/POST /teaching/practices`、`POST …/:practiceId/publish`、`GET …/:practiceId`、`POST/GET …/:practiceId/submissions`、`POST /teaching/submissions/:submissionId/reviews`、`GET …/:practiceId/stats`、`GET …/stats/export?format=CSV\|PDF`；字段/bizCode P4 冻结）实现教师练习管理（组卷、标准答案版本、发布/下架）、学生作答与差异查看（不判对错）、教师复评（机器差异与人工结论双轨）、统计导出（CSV/PDF）；删除 70%/30% 文案；教学角色与生产入口隔离 | `frontend/views/Teaching*.js`、`frontend/api/teaching.js` | `[P4 待冻结]` 教学字段/bizCode（BE-Q1(g)）；mock 可先 | spec §6 P4 手测闭环；学生端无生产入口；旧 `GET/POST /teaching/practice` 不调用；`data-testid="teach-*"` |
| T19 | 其余页面拆分：登录/系统选择（修正“免密/任意密码”文案为初始账号密码登录、密码必填）；指南管理（读 `GET /guides`、`GET /guides/:versionId`，写 `POST /guides`、`POST /guides/:versionId/publish`、`PATCH …/element-types/:typeId`、`POST …/disable`，替代 `addLabel/deleteLabel`，清零 `POST/DELETE /labels` 若 T8 未清）；创建任务/我的任务终态；用户管理（`PUT /admin/users/:id/can-export` body `{grant}`、`/admin/*` 403 `FORBIDDEN_NOT_GUIDE_ADMIN`）；审计日志按新 items 形状 | `frontend/views/*.js`、`frontend/api/{auth,guides,users,admin}.js` | `[已冻结]` BE-Q1(c)、BE-Q4 §4.4 | 指南读写可用、非管理员 403 提示正确；旧 `POST /labels`、`/tasks/:id/assignees` 等旧 410 接口调用清零（grep）；登录文案无“免密” |
| T20 | Vite 工程化：`frontend/package.json` 追加 `"build":"vite build"`、`"preview":"vite preview"`、`devDependencies.vite` 并提交 `frontend/package-lock.json`；`frontend/vite.config.js`、`frontend/main.js`；产物 `frontend/dist`，托管目录调整由 team-lead 协调（前端不改 `server/`） | `frontend/package.json`、`frontend/package-lock.json`、`frontend/vite.config.js`、`frontend/main.js` | B2 已决议 | `npm --prefix frontend ci`、`test`、`run check`、`run build` 均通过；构建产物同域 `API_BASE=''` 走通主流程 |
| T21 | 全量回归与手测清单归档：四类角色 + 教学角色、全部错误分支、图示验收点（spec §6）、`?mock=1` 默认关闭验证 | `frontend/` 全量 | T14、T17、T18、T19、T20 | spec §6 手测清单逐项打勾写入交付说明并在 §6.1 归档；无控制台报错；`data-testid` 实际清单入交付说明 |

## 4. 分期顺序与开工安排

- **现在即可开工（P1 顺序）**：`T1`（api/http 抽取）→ `T2`（旧 api 分域迁移，可与 T3 并行）→ `T3`（charIndex 抽取与旧数据回归）→ `T4`（ESM 入口，B2 已裁决）→ `T5`（mock）→ `T6`（P1 收口）。B1–B5/F1–F6 均已裁决（spec §7.1），P2 起 T7–T10、T13 可按 BE-Q1 冻结清单施工；仅 T18 教学字段/bizCode P4 待冻结。
- **410 启用与前端任务对应（与 backend BE-Q2 对齐）**：

| 批次 | 旧接口 | 前端清零任务 | 备注 |
| --- | --- | --- | --- |
| P2 写批 | `PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit` | T8 / T10 | `GONE_USE_VERSIONED_ANNOTATION_API`；需 kernel 补登记第 60 码后启用 |
| P2 写批 | `POST /tasks/:id/adjudicate` | T9 / T14 | `GONE_USE_PHASED_ADJUDICATION`，`data.replacementEndpoints` 10 条 |
| P2 写批 | `PUT /tasks/:id/assignees`、`PUT /tasks/:id/adjudicators`、`POST /tasks/bulk-assign`、`POST /tasks/bulk-adjudicators` | T13 | `GONE_TASK_LEVEL_ASSIGNMENT` |
| P2 写批 | `POST /labels`、`DELETE /labels/:code` | T8 优先 / 保底 T19 | `GONE_LABELS_MANAGED_BY_GUIDE`；T8 未移除则顺延 T19，不提前 410 |
| P3 读/导出批 | `POST /exports`（旧 `positions` 入参） | T15 | `GONE_USE_TASK_EXPORT_API`，与后端新导出同批（新端点先可用）；同批移除 `/exports` 静态目录 |
| P3 读/导出批 | `GET /tasks/:id/annotations` | T8 / T16 | `GONE_USE_VERSIONED_ANNOTATION_API`；T8+T16 清零后，不早于 P3 |
| P3 读/导出批 | `GET /tasks/:id/final` | T16 | 同上；T16 清零后 |
| P3 读/导出批 | `GET /tasks/:id/review` | T8 / T9 | 同上；读路径 P2 保留，清零后（不早于清零） |
| P4 | `GET/POST /teaching/practice` | T18 | P4 教学上线时定 410 或 404；前端现未调用 |

- **清零验收证据（每批交付前执行，结果写入交付说明）**：
  ```bash
  grep -rnE 'tasks/\$\{[^}]+\}/(annotations|adjudicate|assignees|adjudicators|final|review)|tasks/bulk-(assign|adjudicators)|/exports|/labels' frontend/index.html frontend/views frontend/api
  ```
  人工筛除新路径与保留项（`…/proposition-versions/…`、`…/relation-versions/…`、`…/proposition-adjudication/…`、`…/relation-adjudication/…`、`…/result`、`/tasks/:taskId/exports`、`/exports/:exportId/download`、`GET /labels`、`GET /tasks/:taskId/labels`）；同时删除 `frontend/api/*.js` 中对应旧方法（`getAnnotations/saveAnnotations/submitAnnotations/getFinalAnnotations/getReview/adjudicate/updateAssignees/updateAdjudicators/bulkAssign/bulkAdjudicators/exportPrepare/addLabel/deleteLabel`），防止页面遗漏调用；由 backend 依据前端交付说明的 grep 结果 + 联调确认启用对应 410。未清零前不得通知启用；若后端窗口不可移，前端以 `?mock=1` 保证演示路径可走，但 mock 结果不作验收证据。
- **测试与 CI 协作（FE-Q2/QA-Q4）**：前端 `npm --prefix frontend test`（`node --test tests/*.test.mjs`；`tests/` 目录参数在 Node 24 + Windows 不可用）、`npm --prefix frontend run check`；P4 追加 `npm --prefix frontend ci`、`npm --prefix frontend run build`；CI `frontend` 独立 job（不连 MySQL，P1–P3 无需 install；建议与 qa CI 统一 Node 20/24，`node --test <dir>` 需 ≥18.13）；qa 的 L5 放 `tests/frontend/`，不写 `frontend/tests/`；前端不写根 `tests/`。测试库统一 `argument_annotator_v2_test`（仅 qa/后端使用）。
- **旧数据回归节奏（FE-Q4/DB-Q4）**：db 在 P1 交付迁移与夹具后将 `legacy-docs.sample.json`（含 `documentId/docCode/title/sourceText/textLengthUtf16/reasonStart/reasonEnd/propositions/relations/taskId/taskDocumentId/docState` 与已知漂移说明；覆盖普通多段、含 emoji/生僻字、含连续空行/空格 3 类；DB-Q4 另有 `a.sql` `documents #1`、`a_prime.sql` `documents #2` 回环样例）经 team-lead 转 `frontend-dev`；T3 在一个工作批次内完成 `charIndex-regression.test.mjs` 并在交付说明写结果（通过/漂移项）；**夹具已交付并接入：8 项断言通过、0 切片漂移；剩余 DOM 渲染偏移真机手测待 lead 安排**；前端不连测试库、不写 SQL。

## 5. 里程碑与提交节奏

| 里程碑 | 内容 | 提交点（消息格式 `frontend-dev: <摘要>`） |
| --- | --- | --- |
| M1（P1） | 抽取完成、ESM 入口、mock 骨架、测试通过、行为不变 | 建议拆 4 次：`frontend-dev: 抽取 api/http 与旧接口模块`、`frontend-dev: 抽取 domain/charIndex 并接管偏移计算`、`frontend-dev: ESM 入口与 mock 骨架及单测`、`frontend-dev: frontend 工程脚本与旧数据回归` |
| M2（P2a） | 命题标注（含标签只读/切割比对移除）+ 命题裁定 + GraphCanvas/布局保存 | `frontend-dev: 命题标注与裁定工作台接入新接口` |
| M3（P2b） | 关系标注（含嵌套端点与空关系声明） | `frontend-dev: 关系标注工作台接入新接口` |
| M4（P2c） | 多文书/文书级成员 + P2 旧写接口退场 | `frontend-dev: 多文书任务入口并移除旧标注裁定调用` |
| M5（P3） | 关系裁定（含修订/专家裁决）、导出、只读查阅、错误体验、P3 旧读路径退场 | `frontend-dev: 关系裁定工作台与导出版本化及结果只读查阅` |
| M6（P4） | 教学、其余页面、Vite、全量回归 | `frontend-dev: 教学系统与页面拆分及 Vite 构建` |

- 每个里程碑完成后由 `team-lead` 统一提交（本线不执行 git）；提交/交付说明附：改动视图/模块、接口状态、执行的 `npm --prefix frontend test`/`npm --prefix frontend run check` 结果、执行的 spec §6 条目与结果（通过/未通过/未执行）、旧调用清零 grep 结果、实际 `data-testid` 清单、未完成项。

## 6. 已决议事项（2026-12-28，替代原阻塞项 B1–B5）

| # | 事项 | 决议（2026-12-28） | 影响任务 |
| --- | --- | --- | --- |
| B1 | 未冻结接口与 `/review` | backend BE-Q1 冻结清单（任务/成员/guide 读/documents/布局保存 `PUT /tasks/:taskId/documents/:documentId/annotation-diagram`/并排 `GET …/review` 保留只读、前端用 workspace `columns` 不调用）；P4 教学最小集见 BE-Q1(g)；旧接口 410 见 BE-Q2 分批 | T7、T9、T13、T18、T19 |
| B2 | 模块化路线 | P1–P3 原生 ESM（`index.html` 唯一入口，CDN Vue 3 + axios global，零构建）；P4 切 Vite，产物 `frontend/dist`，静态托管路径调整由 team-lead 协调后端 | T4、T20 |
| B3 | `/auth/me`、`GET /tasks`、`GET /tasks/my` | `/auth/me` 返回 `roles[]`/`teachingRole`/`canExport`（`canExport = can_export===1 \|\| roles 含 'creator'`，账号级；缺失按 `false`，以服务端 403 `FORBIDDEN_CANNOT_EXPORT` 为准）；任务列表/我的任务返回 `{items: TaskDTO[]}` 含 `taskDocuments[]`（`TaskDocumentItem`：`taskDocumentId, documentId, sequenceNo, docState, currentRound, docVersion, activeUniquePropSetId, activeUniqueRelSetId, docCode, title, docType, caseType, detail, textLengthUtf16, reasonStart, reasonEnd, reasonStatus, myRoles[], members{annotators[], adjudicator}`）；`/tasks/my`（`/my-tasks` 别名）仅留有角色文书；过渡兼容旧字段 P2–P3 临时保留、不进新契约断言 | T13、T15、T19 |
| B4 | 多文书与旧“任务=文书”页面 | F2 已冻结（BE-Q1(a)(b)(i)）：`POST /tasks` 仅容器（不收 `sourceText`/旧批量 `{tasks:[...]}` 废止）+ 数据池 `GET /documents` + `PUT …/members`；旧创建/我的任务单文书形态保留到 T13 切换（双轨）；T13 后 4 个任务级分配旧调用清零，P2 批 410 同步启用 | T13、T14 |
| B5 | 旧 `localStorage` 草稿 | 不迁移草稿内容；只保留 `auth_token` 与 UI 偏好（列宽/折叠）；新工作台改用服务端草稿 + `baseVersion` 乐观锁；首次进入可提示“已改用服务器草稿”；旧草稿不再读取 | T8–T11、T15 |

- **已固定口径摘要（不再标“建议默认口径”）**：`?mock=1` 默认关闭（§2）；`frontend/package.json`/`npm --prefix frontend test`/`scripts/check.mjs` 归 frontend（§1/§2）；charIndex 冻结签名与 `DiagramLayoutDTO`/`failedChecks` 6 项/422 定位见 spec §4.3（KD-Q2/BE-Q3）；`blockingItems` 字段名 `kind`（非 `blockingType`）；`data-testid` 并集约定见 spec §6（含 `adj-error-banner` 附 `data-biz-code`/`data-trace-id`、列表项 `adj-item`+`data-target-key`/`data-action`、422 定位 `adj-failed-check`+`data-check-code`、`export-create/export-list`、`result-view`、`mock-banner`）。
- **残留/待确认（少量，不阻塞开工）**：
  1. `zoom` 越界服务端未单列 422（BE-Q1(e) 仅结构校验）；前端在 `[0.25,4.0]` 钳制，不依赖服务端；若 P2 联调出现 422 再登记（归属 backend/kernel）。
  2. 个人草稿临时 key → 提交后正式 `relCode` 的映射细节未单列；前端以服务端返回 `relCode` 为准、不假设稳定（KD-Q2 缺省 `r{index+1}`；归属 backend/kernel，P2 联调确认）。
  3. 教学端点字段/bizCode 与旧 `teaching/practice` 下线形态（410/404）待 P4 冻结（BE-Q1(g)）。
  4. 跨组待办（非前端阻塞）：kernel 需把 `GONE_USE_VERSIONED_ANNOTATION_API` 补进 `BIZ_CODE_HTTP` 410 组（第 60 码）+ 单测后 P2 写批 410 才能启用；qa 的 `LEGACY_410` 清单按 BE-Q2 最终口径（P2 写批 / P3 读与导出批）同步其早前“P2 起 410”表述；db/backend `audit_logs` 新列与 `DB_NAME` 切 v2 同批（影响 P2/P3 联调窗口）。

## 7. 交接物

- **给 `backend-modules`**：(1) 前端按 BE-Q1 冻结清单施工（spec §4 表）；(2) mock 契约位置 `frontend/api/mock/`（统一信封 `{code,bizCode,message,data,traceId}`，DTO 取表 6-4b/已冻结字段），仅 `?mock=1` 开启、不作验收证据；(3) 410 切换前置条件：每批以前端 §4 清零 grep 结果 + 联调确认为准——P2 写批对应 T8/T10、T9/T14、T13、T8/T19；P3 读/导出批对应 T15、T16、T8+T9/T16；未清零不启用；(4) 排查/展示用 `traceId` 与 `X-Trace-Id` 对齐；P3 保留路由切统一信封窗口与前端 T17/T19 联调；前端不改 `server/`。
- **给 `kernel-domain`**：FE-Q3 6 项已由 KD-Q2/KD-Q3/BE-Q3/设计表 6-4b 覆盖（核对表见 spec §7.3）；前端独立实现 `charIndex`、只消费 `DiagramCheckReport`/`failedChecks`；请补登记 `GONE_USE_VERSIONED_ANNOTATION_API` → 410（第 60 码）并加单测；残留为 `zoom` 越界服务端校验与草稿临时 key→`relCode` 映射细节。
- **给 `db-migration`**：已收到 `database/fixtures/legacy-docs.sample.json`（2026-12-31，3 类样例 + `_meta.knownDrift`/每文书 `knownDrift`，命题字段 `startIndex/endIndex`），`frontend/tests/charIndex-regression.test.mjs` 已接入并全通过（0 切片漂移、区间不重叠、关系端点含嵌套 RELATION 与 `dedupKey` 可解析）。**一处请确认**：夹具中部分命题落在 `reasonStart/reasonEnd` 之外（SAMPLE-A p4 `[40,56)` vs 理由 `[0,33)`；SAMPLE-C p3/p4 同样在外），前端按旧数据形态处理、未断言“命题∈理由区间”（该约束只适用新标注流程 E03）；如与你的本意不符请更新夹具或 `_meta` 说明。
- **给 `qa-verify`**：手测路径唯一来源 `docs/specs/frontend-dev.md §6`（P1–P4 路径、字符索引/图示/角色权限/自动检查；归档小节 §6.1 待 T21）；`npm --prefix frontend test` / `npm --prefix frontend run check`（P4 加 `ci`/`build`）；`?mock=1` 默认关闭、开启有 `mock-banner`（`data-testid`）；`data-testid` 实际清单每阶段写入交付说明；charIndex 单测落 `frontend/tests/charIndex.test.mjs`，qa L5 放 `tests/frontend/`；`LEGACY_410` 以 BE-Q2 为准（P2 写批 / P3 读与导出批），旧 annotations bizCode 为 `GONE_USE_VERSIONED_ANNOTATION_API`；TC-UC12-16 的 `issues[0].action/reason` 为非基字段（GAP-003，前端不依赖其必存在）。
- **给 `docs-acceptance`**：P2–P4 用户可见变化、术语（`SM-C`/`v1.2`/四阶段/多文书/权限与导出/410 提示/草稿切换/教学占位/部署）见 `docs/decisions/answers/frontend-dev.md` FE-Q5；表外登记（登录文案矛盾、指南管理仅原型有、教学占位）见 spec §7.4；手测路径引用写法按 DOC-Q2 固定；前端不直接修改其他 `docs/` 文件。
- **给 `demo-defense`**（当前暂停）：如恢复，演示主路径按四阶段（登录→命题标注→命题裁定→关系标注→关系裁定→导出→结果查阅→教学）与单版本/迟到提交 409 节点；mock 仅演示兜底。
- **给 `team-lead`**：每里程碑交付摘要（改动视图/模块、接口状态、执行的 §6 条目与结果、`npm --prefix frontend test`/`check` 结果、旧调用清零 grep、实际 `data-testid` 清单、未完成项）；需协调 Vite 产物 `frontend/dist` 托管目录；跟踪 §6 跨组待办（kernel 第 60 码、qa `LEGACY_410` 同步、db/backend 同批切表窗口）与 §6 残留 1–3 项。

## 8. 风险与应对

| 风险 | 应对 |
| --- | --- |
| P1–P2 旧信封与 P3 统一信封并存导致回归 | T1 双形态拦截器单测覆盖旧/新信封与 HTTP 200 非 0 `code`；保留路由 P3 切换窗口与 T17/T19 联调重测；旧页面只读 `e.message` 兼容不变 |
| 后端先上线 410、前端未切（或旧 annotations 读路径误提前 410） | 按 §4 批次表与清零 grep 证据通知启用；P2 只启用写批，读路径 `GET annotations/final/review` 保留至 P3；旧 annotations 410 需 kernel 补登记第 60 码后启用；应急以 `?mock=1` 保演示路径（不作验收证据），真实读路径保持可用 |
| 字符索引漂移（`<p>` 间 `+1`，`6435`） | T3 用真实裁判理由、含 emoji 文本与 db `legacy-docs.sample.json` 校验 `slice` 回环（**已接入、0 切片漂移**）；不改 DOM 规则，只在 `charIndex` 集中修正并留单测；DOM 渲染偏移（空白折叠）仍以 `test.todo` 注明待真机手测 |
| ESM 改动引入全局作用域/挂载时序问题 | T4 单独提交、可回退；`index.html` 仅替换脚本入口，不改业务代码；CDN Vue/axios global 仍可用 |
| 多文书改动面大 | 双轨到 T13，旧页保留；新页面只读 `taskDocuments[]`，不触碰旧数组结构；F2 已冻结（BE-Q1(a)(b)(i)）降低返工 |
| mock 与真实契约漂移 | mock 单测逐字段对齐表 6-4b/KD-Q2/BE-Q3；契约变更同提交更新 `frontend/api/mock/` 与 `frontend/tests/mock.test.mjs`；mock 结果不作验收证据 |
| 布局保存/乐观锁与并发（`layoutVersion`/`baseVersion`） | 保存失败 409 `CONFLICT_VERSION_STALE` 提示刷新重载；提交类统一 `Idempotency-Key` 重试复用，展示 `replayed`；不自动重试非幂等写请求 |
| Vite 产物与静态托管不一致 | P4 前以 B2 口径小步验证，不先重构目录；产物 `frontend/dist` 由 team-lead 协调后端调整，构建失败不阻塞 P1–P3 |
| P3 鉴权错误码变化（`AUTH_REQUIRED`/`AUTH_EXPIRED`/`ACCOUNT_DISABLED`） | `http.js` 401 清 token/事件名不变；错误展示区分禁用账号；T17 统一处理 |
