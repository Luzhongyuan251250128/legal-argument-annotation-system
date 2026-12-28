# frontend-dev 工作 Spec

> 角色：项目级智能体 `frontend-dev`（见 `.codebuddy/agents/frontend-dev.md`）。只改 `frontend/`。
> 基线：设计文档 `docs/requirements/requirements-from-past-group-homework-and-class-sumarries/设计文档/_debate/final_doc_text.txt`（v1.0）、SRS 决策记录、用例 01–03 与口径 05、现有 `frontend/index.html`（7405 行）。
> 本文引用格式：`index.html:N` 指 `frontend/index.html` 行号；`设计 §x` 指上述 `final_doc_text.txt` 章节。
> 修订记录（2026-12-28）：按设计 §8.1 将关系裁定视图/`relation-adjudication/*` 收口到 P3（P2 止于关系提交→待关系裁定），统一 PLAN 阶段与文件命名口径；修正 `normalizeDiffText`、结果页本地布局行号与原型路径；补充旧接口 410 分批启用的前置条件。

## 1. 角色与职责边界

- 只修改 `frontend/`（含本轮唯一产物 `docs/specs/frontend-dev.md`）；不改 `server/`、`database/`、`prototype/`、`docs/` 其他文件，不执行 git 命令。
- 保留技术栈：Vue 3 + axios；保留后端静态托管：`server/app.js:40` 已将整个 `frontend/` 目录挂在 `/`，新增子目录/文件可直接访问，无需改后端；不设 `/api/v1` 前缀（设计 §6.1，final_doc_text.txt:400）。
- 接口契约以设计第 6 章冻结表为准（表 6-1 / 6-3 / 6-4b，:407-475）；后端未就绪时按契约做 mock 并行开发；需要变更接口时报主 Agent / `backend-modules`，不私自改后端。
- 口径：字符索引 UTF-16 码元闭开区间 `[start,end)`，与 JS 字符串索引一致（SRS D10，`00_SRS决策记录.md:19`；设计 §6.8.4，:612）；前端不判定裁定结果、不做自动差异比对（BR-44/BR-48）；10% 差异度只展示服务端 `granularityHint`，不阻断（D-10、TBD-02）。
- 每步改动保持页面可打开、主流程可走通；抽模块时行为与现状一致。

## 2. 现状盘点（frontend/index.html）

### 2.1 结构与视图

| 区域 | 行号 | 说明 |
| --- | --- | --- |
| 样式 | 1-2764 | 全部内联 CSS |
| 模板 | 2767-4248 | 单文件 `#app` 内全部视图 |
| 脚本 | 4250-7404 | 单 `setup()`，约 3150 行 |
| 登录/注册 | 2771-2835 | `handleLogin` 4586、`quickLogin` 4607、`handleRegister` 4615 |
| 系统选择 | 2838-2871 | 进入标注系统 / 教学系统（`enterAnnotationSystem` 4640、`enterTeachingSystem` 4646） |
| 创建标注任务 | 2928-3160 | 上传/解析/手动录入、裁判理由提取（`runExtraction` 5412、`useExtractionSelection` 5430）、分配人员 |
| 已创建任务 | 3163-3216 | 批量分配、改派、重置、删除 |
| 用户管理 / 审计日志 | 3219-3261 / 3264-3323 | 管理员视图 |
| 我的任务 | 3326-3363 | `openMyTask` 5516 |
| 命题与关系标注（含结果只读） | 3366-3625 | `isResultView` 5578、`switchResultMode` 5603、`loadAnnotations` 5760、`isReadonlyView` 5584 |
| 标注结果比对与裁定 | 3628-3843 | `loadReview` 5779，旧“并排比对+逐项裁定” |
| 裁定者重标工作台 | 3846-3987 | `openReannotate` 6004、`saveReannotate` 6144 |
| 结果确认与导出 | 3990-4038 | `doExport` 7121 |
| 教学系统 | 4043-4106 | 纯静态占位（教师/学生各一卡片） |

- 会话/权限：`screen` 4388；角色 `myRoles` 4404、`roleLabel` 4408；`permissions` 4454-4469（`canAnnotate/canAdjudicate` 由本地 `uploadedDocuments` 是否被分配派生；`canExport = isCreator`）；`allowedViews` 4472-4484；`navItems` 4487-4496；`go` 4502-4514。
- API 封装：`API_BASE` 4257、`http` axios 实例 4283-4316（`auth_token` 注入、`code===0` 解包、401 派发 `auth:unauthorized`）、`api` 对象 4321-4379（auth/users/admin/labels/tasks/annotations/裁定/标签快照/documents/exports/teaching 共约 35 个方法）；`resolveDownloadUrl` 4263。
- 标注工作台：三栏可拖宽（`startResize` 约 6970）；`stageSteps` 5688（颗粒度对齐/要素标注/关系标注/图示生成）、`annotationStage` 6296；命题框选 `getSelectionRange` 6423-6443、`addProposition` 6445-6461、合并 6495、删除 6485、关系 `connectNodes` 6560、嵌套端点 6512-6544；原文检索 `doSourceSearch` 6400；`showExtraction` 5397-5409 用 `text.slice(start,end)` 与 textarea `selectionStart/End`（5433）。
- 论证图示：`renderGraph` 6619-6941 手写 DOM+SVG 渲染（I 组合并 6644-6674、J 组合 6685、嵌套端点几何 6691-6708、节点拖拽 6866-6936、滚轮缩放 6943、平移 6955）；缩放范围 0.5–2.5（6949、6967，即 50%–250%）；布局为 `p.x/p.y` 百分比。
- 提交/保存：标注 `submitAnnotation` 7003-7053（`PUT /tasks/:id/annotations` + `POST …/submit`，payload 含 start/end/x/y）；裁定 `finishReview` 7056-7099（`POST /tasks/:id/adjudicate`）；导出 `doExport` 7121-7154（`POST /exports`，含 `positions`）；结果页本地布局 5629-5678；草稿/UI 状态存 localStorage（5533、5562、7186-7245）。
- 教学：仅 `isTeacher` 4406 与 `api.listPractice/publishPractice` 声明（4377-4378），页面未调用；“发布练习”按钮仅 `notify`（4062）。

### 2.2 技术债

1. **单文件 7405 行**：视图/逻辑/样式/接口全耦合，无构建、无 lint、无测试（设计 §2.1，:126-127）。
2. **接口层旧契约**：一任务一文、任务级分配、两阶段（标注→裁定）；旧 `POST /tasks/:id/adjudicate`、`/tasks/:id/assignees`、`/tasks/:id/adjudicators`、`POST /exports`、`POST /labels` 在 P2 起 410（设计 §3.6 表 3-5，:209-214；§6.9 :633-637）。
3. **接口层缺统一错误码/幂等**：拦截器只取 `message`（4307-4314），无 `bizCode`/`data`/`traceId` 处理；提交类接口不带 `Idempotency-Key`（设计 §6.1，:403）。
4. **权限粗粒度**：`canAnnotate/canAdjudicate` 来自前端派生（4464-4465），无文书级成员/独立性、无 `users.can_export`（设计 §6.8.1，:601-603）。
5. **字符索引无封装且可能漂移**：`getSelectionRange` 按 DOM 文本节点遍历并在 `<p>` 间 `index += 1`（6432-6440），与后端 `source_text` 不一定一致；越界/闭开区间/UTF-16 代理对未统一校验。
6. **图示能力差异**：缩放上限 50%–250% 而要求 25%–400%（表 3-4，:200）；布局为百分比坐标而非 `DiagramLayoutDTO{nodes:{key,x,y},edges:{from,to,type}}`（表 6-4b，:475）；无 `diagramHash`；结果页布局只在 localStorage 且导出时随 `positions` 上传（7132-7139，新契约明确不接受 positions，§6.8.3 :610）。
7. **教学页为静态演示**，无练习/标准答案/差异/复评/统计接口调用。
8. **导出格式仅 JSON/Excel/SVG**（7109-7113），缺 PNG/JPG；下载用 `window.open`（7141）。
9. **本地草稿与服务器状态双轨**（`annotate_draft_*`/`adjudicate_draft_*`/`ui_state`），与乐观锁 `baseVersion` 不匹配。

## 3. 目标前端结构与文件清单

设计已定（表 3-4，:196-204）：`views/`、`components/`、`api/`、`stores/`、`domain/charIndex`，P1 先抽 `api/` 与 `domain/charIndex`，P2 标注/裁定工作台，P4 教学与其余页面，完成后 Vite 构建并保持同一 API 契约与后端静态托管。以下文件名为**建议**（设计只定目录职责），实施时可微调但需在本文件更新。

| 路径（建议） | 职责 | 依据 | P 阶段 |
| --- | --- | --- | --- |
| `frontend/api/http.js` | axios 实例、JWT 注入、`{code,bizCode,message,data,traceId}` 解包、错误码映射、`Idempotency-Key` 生成/重放（`data.replayed`） | 表 3-4；§6.1 :401-405 | P1 |
| `frontend/api/{auth,users,admin,guides,tasks,documents,annotation,adjudication,exports,teaching}.js` | 按模块封装，1:1 对应第 6 章路由；兼容导出旧 `api` 同名方法直至切换完成 | 表 3-4；表 6-1/6-3 | P1（旧）→P2/P3/P4（新） |
| `frontend/api/mock/*.js` | 契约同形的 mock 适配器（返回统一信封 + 表 6-4b DTO）；默认关闭，仅在后端未就绪时显式开启 | 角色职责 2；§6.1 :401 | P1–P4 |
| `frontend/domain/charIndex.js` | UTF-16 码元 `[start,end)`：`utf16Length`、`sliceByRange`、`clampRange`、`isValidRange`、`rangesOverlap`（端点相接不算重叠）、`selectionToOffset`、`offsetToRange` | 表 3-4；SRS D10；BR-23；§6.8.4 | P1 |
| `frontend/domain/diagramLayout.js`（建议新增） | `layoutJson` ↔ 画布坐标换算、默认布局、图元计数与一致性提示（仅提示，不替代服务端校验） | 表 3-4；BR-40/41/56；§6.6 表 6-8 | P2 |
| `frontend/views/*.js` | 登录/系统选择、指南管理、创建任务、我的任务、命题标注、关系标注、命题裁定、关系裁定、结果查阅、导出、教学（教师/学生）、用户管理、审计日志 | 表 3-4；§8.1 表 8-1 | P2 命题/关系标注与命题裁定；P3 关系裁定/导出/查阅；P4 其余与教学 |
| `frontend/components/*.js` | `SourcePane`（原文高亮+检索+定位）、`PropositionList`、`RelationEditor`、`GraphCanvas`（25%–400%、拖拽、双向定位）、`VersionCompare`（并排只读，单版本也展示）、`EmptyState`/`ErrorBanner`/`Dialog` | 表 3-4；UC-09/UC-10；BR-45/46 | P2 |
| `frontend/stores/*.js` | `auth`（登录态/角色/`canExport`）、`task`（任务/文书上下文）、`annotation`（命题与关系草稿、`baseVersion`）、`adjudication`（工作台状态、草稿版本）、`notify` | 表 3-4 | P2–P4 |
| `frontend/index.html` | 保留为入口与外壳；P1–P3 仍由 `server/app.js:40` 静态托管，P4 切 Vite 后由构建产物接管 | 表 3-4；§8.1 :733 | P1–P4 |

- 构建前加载方式（建议）：`index.html` 内联脚本改为 `import`（原生 ES Module）或由 `api`/`domain` 挂到 `window.LAAS` 命名空间，二选一；不引入 Vue 之外的框架，不加 TypeScript 强迁移。
- 视觉基线：保留现有页面版式与配色（`index.html` 样式区）；新增页面（命题/关系裁定工作台、教学、指南管理）延续同一视觉体系；原型参考 `prototype/index.html`（4903 行，早期静态稿）与 `docs/requirements/requirements-from-past-group-homework-and-class-sumarries/大作业要求与demo/原型_最终页面_2.html`（4934 行，最新页面稿，含“指南管理”与四阶段定位）。

## 4. 接口对接清单

状态图例：**冻结**＝设计第 6 章有唯一路由与 DTO；**待确认**＝设计只给原则/路径前缀，路径或字段需后端冻结（依赖 `backend-modules` / 主 Agent）。

| 页面 / 操作 | 接口（无 `/api/v1`） | DTO / 入参 | 状态 |
| --- | --- | --- | --- |
| 登录、注册、`/auth/me`、改资料/密码、注销 | 沿用 `POST /auth/login`、`/auth/register`、`/auth/logout`、`GET /auth/me`、`PUT /users/me` 等（§3.6 :214 “auth/users 保留”） | 需返回 `roles[]`、`teachingRole`、`canExport` | 待确认（字段扩展） |
| 命题标注：读/存草稿 | `GET/PUT /tasks/:taskId/documents/:documentId/proposition-versions/current` | `PropositionVersionDTO`；入参 `{baseVersion, expectedDocVersion?, propositions:[{propCode?,text?,start,end,primaryTypeId?,secondaryTypeId?}]}` | 冻结（表 6-1 :417，表 6-3 :448） |
| 命题定版 | `POST …/proposition-versions/finalize` | `{idempotencyKey, baseVersion}`；409/422 见 :448 | 冻结 |
| 保存标注布局 | `AnnotationService.saveAnnotationDiagram`（表 6-3 :448） | `{layoutJson:{nodes,edges,canvasW?,canvasH?,zoom?}, layoutVersion?}` → `AnnotationDiagramVO` | 路径待确认 |
| 关系标注：读/存草稿、提交 | `GET/PUT …/relation-versions/current`、`POST …/relation-versions/submit` | `{idempotencyKey, baseVersion, expectedDocVersion?, relations:RelationGraph[], declareNoRelation, noRelationReason?}` → `RelationVersionSubmitVO` | 冻结（:443、:448） |
| 命题裁定（UC-11） | `GET …/proposition-adjudication/workspace`、`PUT …/draft`、`POST …/submit`、`POST …/reopen-personal-finalization` | `PropositionWorkspaceDTO`；`AdjudicationItemInput`；重开 `{annotatorId, reason}` → `ReopenResultVO` | 冻结（表 6-1 :416，表 6-3 :439-442） |
| 关系裁定（UC-12）工作台/草稿 | `GET …/relation-adjudication/workspace`、`PUT …/draft` | `RelationWorkspaceDTO`（`columns/uniquePropositionSet/blockingItems/warnings/draft/editable/docVersion/granularityHint?`）；草稿 `{baseVersion, basedOnVersionIds?, expectedDocVersion?, items, declareNoRelation?, noRelationReason?}` → `DraftSaveVO` | 冻结（表 6-1 :410-411，I-2/I-3） |
| 关系裁定提交 | `POST …/relation-adjudication/submit`（`Idempotency-Key` 必填） | → `RelationAdjudicationResultVO`（`replayed`）；`CONFLICT_PENDING_ITEMS` 带 `blockingItems` | 冻结（I-4） |
| 修订唯一命题集（BR-82） | `POST …/relation-adjudication/proposition-revisions` | `{baseVersion, baseRevisionNo, kind, payload, changeReason≥10 字}` → `RevisionResultVO` | 冻结（I-5） |
| 工作台草稿布局 | `PUT …/relation-adjudication/diagram` | `{layoutJson:{nodes,edges,canvasW?,canvasH?,zoom?}, layoutVersion?}` → `WorkbenchDiagramVO` | 冻结（表 6-3 :446） |
| 专家裁决登记/回填/撤回（UC-13） | `POST …/relation-adjudication/expert-referrals` | `{op:'CREATE'|'BACKFILL'|'WITHDRAW', …}` → `ExpertReferralVO` | 冻结（:415、:447） |
| 结果只读查阅（UC-15） | `GET …/documents/:documentId/result` | → `FinalResultDTO`；仅已裁定/已导出、任务成员只读 | 冻结（:419、:445、:473） |
| 并排评审数据 | `…/review`（§6.9 :634 提及） | DTO 未列；可优先用 workspace 的 `columns` | 待确认 |
| 任务级导出 / 记录 / 下载（UC-14） | `POST /tasks/:taskId/exports`、`GET /tasks/:taskId/exports`、`GET /exports/:exportId/download` | `{idempotencyKey, format:'JSON'|'EXCEL'|'SVG'|'PNG'|'JPG', filename?}` → `ExportResultVO`/`ExportListVO`/`ExportDownloadVO` | 冻结（:418、:444） |
| 指南管理（F1） | `POST /guides`、`POST /guides/:versionId/publish`、`PATCH /guides/:versionId/element-types/:typeId`、`POST /guides/:versionId/disable` | `GuidelineVersionDTO`；读版本/类型目录路径未冻结（过渡 `GET /labels`，写接口 410 `GONE_LABELS_MANAGED_BY_GUIDE`） | 写冻结、读待确认 |
| 任务容器/数据池/文书成员（F2） | `POST /tasks`（不收 `sourceText`）、`/tasks/:taskId/documents/:documentId/members`（替换式）；旧任务级分配 410 `GONE_TASK_LEVEL_ASSIGNMENT` | `DocumentDTO`、`TaskDocumentDTO`；任务列表/我的任务按文书记录的字段待冻结 | 待确认（原则见 §3.6 :211、:214、:635） |
| 管理员：授权导出/用户/审计 | `PUT /admin/users/:id/can-export`；`GET /admin/users`、`GET /admin/audit-logs` 等沿用 | `can_export` 写审计 `MEMBER_PERMISSION` | 增补冻结，其余待确认 |
| 教学（F6，P4） | 现有 `GET/POST /teaching/practice` 将重建为 `teaching_*` 接口 | 练习/标准答案版本/作答/比对/复评/统计 | 待确认（P4） |

- **mock 范围与方式**：P1 后由 `api/mock` 提供契约同形响应（统一信封 `{code,bizCode,message,data,traceId}`，DTO 字段严格取表 6-4b）；仅覆盖被后端阻塞的流程（命题定版、命题裁定、关系裁定、导出、教学），默认关闭（构建变量或查询参数显式开启），不写进 `frontend/index.html` 默认逻辑；契约变更时同步更新，不新造字段。
- 错误处理约定：409 `CONFLICT_PENDING_ITEMS` 展示 `blockingItems` 清单；409 `CONFLICT_VERSION_STALE`/`CONFLICT_NEW_VERSION_ARRIVED` 提示刷新重载；422 `VALIDATION_*` 按 `ValidationIssue`/`DiagramCheckReport.failedChecks` 定位；410 `GONE_*` 提示接口已下线；403 提示无权限并停止重试。

## 5. 分期实施计划

### P1 抽 `api/` 与 `domain/charIndex`（保持现有页面行为不变）

1. 新建 `api/http.js`：迁移 4283-4316 的 axios 实例与拦截器；保留 `auth_token` 键与 `auth:unauthorized` 事件名；拦截器解包逻辑兼容 `code===0`，遇非 0 `bizCode` 抛出带 `bizCode/data/status` 的错误对象，同时保留 `message` 以兼容旧页面 `e.message`。
2. 新建 `api/*.js`：按 4321-4379 现有方法迁移；`index.html` 改为引用同一实现（行为、返回值完全一致）。`Idempotency-Key` 生成函数先就位、暂不启用新接口。
3. 新建 `domain/charIndex.js`：先包装 5397-5409（`showExtraction`）与 6423-6443（`getSelectionRange`）两处；补 `rangesOverlap`（`[a,b)` 与 `[b,c)` 不重叠）与 UTF-16 长度校验；不改现有 DOM 偏移规则，只在函数内集中实现，待用真实文书验证后再修漂移。
4. 验证：手测现有主流程（登录→创建任务→标注→保存/提交→裁定→导出→结果查阅），页面与改动前一致；用 `node --test` 对 `charIndex` 纯函数与 mock 适配器做单测（脚本放 `frontend/`，不改 `server/`）。

### P2 四阶段标注/裁定工作台（对应后端 P2）

1. 新增 `views/`：命题标注、关系标注、命题裁定；`components/`：`SourcePane`、`PropositionList`、`RelationEditor`、`GraphCanvas`、`VersionCompare`、`EmptyState`/`ErrorBanner`；`stores/`：`auth`、`task`、`annotation`、`adjudication`、`notify`。关系裁定视图在 P3 新增（见 P3 第 3 条）。
2. 切新接口：`proposition-versions/current`+`finalize`、`proposition-adjudication/*`、`relation-versions/current`+`submit`；同步删除旧 `/tasks/:id/annotations`、`/tasks/:id/adjudicate` 调用（后端 P2 起 410，按与 `backend-modules` 约定的分批顺序在页面切换确认后启用）。`relation-adjudication/*` 的界面与联调放在 P3。
3. 图示：以 `renderGraph`（6619-6941）为蓝本抽为 `GraphCanvas`，改缩放为 25%–400%（`0.25`–`4.0`），布局存为 `DiagramLayoutDTO` 并调用布局保存接口（路径待确认）；图元语义统一（矩形=命题、●=S、○=A、+圆=J/M、框内/=I，BR-40）；支持点击图元定位原文、点击命题高亮图元（BR-41）；图元数≠命题数仅提示（F3），硬校验以服务端 422 为准。
4. 多文书/文书级成员：待任务与文书接口冻结后接入“我的任务”与“创建任务”中的文书列表；文书级角色（`ANNOTATOR`/`ADJUDICATOR`）驱动入口显示。
5. 幂等：finalize、关系提交、两类裁定提交（命题裁定 P2、关系裁定 P3）由 `api/http.js` 自动生成 `Idempotency-Key`（≤64 字符，同一用户操作重试复用）；展示 `replayed:true` 为成功。
6. 旧界面降级保留：指南管理、用户管理、审计日志、导出页沿用现有实现，保证可运行；前提是与 `backend-modules` 对齐分批 410 顺序（旧写接口在其对应前端页面切换确认后再启用 410，期间后端保留旧 handler）。

### P3 关系裁定、导出、只读查阅、权限与校验体验（对应后端 P3）

1. 导出页改调 `POST/GET /tasks/:taskId/exports` 与 `GET /exports/:exportId/download`；格式 JSON/EXCEL/SVG/PNG/JPG；移除 `positions` 上传与本地布局覆盖（7132-7139）；展示导出记录与指南版本；按 `canExport` 显示入口。
2. 结果查阅页调 `GET …/result`，只读复用 `GraphCanvas`；无任何编辑/提交入口（BR-66）；记录查阅由服务端写 `RESULT_VIEW`。
3. 新增关系裁定视图并接入 `relation-adjudication/*`（workspace/draft/submit）工作台：`blockingItems`（`PENDING_RELABEL`/`PENDING_TIE`/`PENDING_EXPERT`）清单与清零动作（`RESOLVE_RELABEL`/`REJECT`）、空关系声明（`declareNoRelation` + 理由≥10 字，BR-56）、专家裁决登记/回填/撤回、`granularityHint` 提示（只提示不预选）、`PENDING_REMAP` 仅作 warning；提交成功回显 `replayed`。
4. 修订唯一命题集面板：新建/删除/合并/改边界/改类型（`kind` 五值，`changeReason≥10 字`），展示 `pending` 与受影响关系。
5. 错误与权限提示统一：403（含 `FORBIDDEN_INDEPENDENCE`）、404、409、410、422 分别呈现；入口隐藏仅是体验，服务端为准（§6.8.1）。

### P4 教学、其余页面拆分与 Vite 构建（对应后端 P4）

1. 教学系统：教师练习管理（组卷、标准答案来源与版本、截止/重做次数、发布/下架）、学生练习列表/作答/差异查看、教师复评（机器差异与人工结论双轨）与统计导出（CSV/PDF）；角色 `teacher`/`student` 与生产四角色隔离，学生端不展示生产入口（D-11/D-12；BR-69/77）；接口待 P4 冻结。
2. 拆分其余页面：登录/系统选择、指南管理（`POST /guides…` 替代 `addLabel/deleteLabel` 4342-4343、6594-6609）、创建任务（数据池选文书 + 多文书 + 文书级成员）、我的任务、用户管理（`can-export`）、审计日志。
3. Vite 工程化：在 `frontend/` 增加 `package.json`/`vite.config`，输出目录与 `server/app.js:40` 的静态目录约定需与主 Agent/后端确认（不改 `server/` 前提下由主 Agent 统一调整）；构建产物保持同一 API 契约、`API_BASE=''` 同域部署。
4. 全量回归与验收，归档手测清单。

## 6. 验收标准

- **手测路径**（每阶段结束执行）：
  - P1：`npm start` → `http://localhost:3000/` 登录 → 创建任务/文书 → 标注 → 保存/提交 → 裁定 → 导出 → 结果查阅，全部与改动前一致，浏览器控制台无新报错。
  - P2：命题框选→命题草稿→定版→（第二标注人）→命题裁定并提交→唯一命题集→关系标注（含嵌套端点）→关系提交→文书态流转为待关系裁定；单版本也可走通；迟到提交收到 409 并展示原因。
  - P3：关系裁定工作台草稿→（阻断项清零）→提交→文书态流转为已裁定（单版本也可走通，`PENDING_RELABEL` 未清零时提交被 409 拦截并列出清单）；无导出权账号看不到导出入口且直接请求被 403；未全部裁定导出提示 409；重复导出复用快照并新增记录；只读查阅无编辑入口。
  - P4：教师发布练习→学生提交→生成差异（不判对错）→教师复评→统计导出闭环；`npm run build` 成功且页面可部署。
- **字符索引验证点**：
  1. 框选原文片段保存后 `source.slice(start, end) === text`（UTF-16 `[start,end)`），含 emoji/生僻字（代理对）文本时长度与后端 `textLengthUtf16`、`/documents/parse` 返回一致。
  2. 相邻区间 `[a,b)` 与 `[b,c)` 允许；重叠、空区间、越出裁判理由区间、跨段被拒绝并定位到具体命题（BR-21/23）。
  3. 旧标注数据（`start/end` 已存）在标注页/结果页高亮位置正确（回归 `loadFinalAnnotations` 5743、`normalizeDiffText` 5788 相关逻辑）。
  4. 全文检索（`doSourceSearch` 6400）与图示定位使用同一偏移换算，无 ±1 漂移。
- **图示交互验证点**：
  1. 图元语义固定（矩形命题、●S、○A、+圆 J/M、框内/ I）；关系节点可作端点且嵌套呈两层（UC-08/UC-09 验收标准）。
  2. 缩放范围 25%–400%、滚轮/按钮/复位可用；平移与节点拖拽后布局回写，刷新重开保持一致（BR-43）。
  3. 点击图元定位到对应命题与原文位置，点击命题高亮图元（BR-41）。
  4. 图元数≠命题数仅作提示（F3）；F4 提交被 422 `VALIDATION_DIAGRAM_INCONSISTENT` / `VALIDATION_ROLE_GRAPH_INVALID` / `VALIDATION_EMPTY_RELATION_NOT_DECLARED` 拦截时，页面定位 `failedChecks`。
  5. 只读/无编辑权者不可拖拽布局、不可保存（UC-09 非功能需求）。
- **视觉与角色权限**：
  - 四类生产角色（admin/creator/annotator/adjudicator）与教学角色（teacher/student）：导航入口与 `allowedViews` 一致；越权由服务端 403 兜底并展示明确提示。
  - 裁定工作台不出现“当前用户同时为本文书标注者”的可用入口；独立性冲突时展示服务端 `FORBIDDEN_INDEPENDENCE`。
  - 三栏工作台列宽可调（保留 `startResize`）、空态/错误态/只读态齐全；打印样式不破坏工作台关键内容。
- **自动检查**（P1 起在 `frontend/` 内建设，不改 `server/`）：`domain/charIndex` 与 `api` 封装的 `node --test` 单测；ESLint（或等价语法检查）；P4 起 `vite build` 无错误；每次提交在说明中列出执行过的手测路径。

## 7. 风险、依赖与待确认问题

- **风险**
  1. 后端接口冻结滞后：任务/文书/成员/指南读取/教学/标注布局保存的路由与 DTO 未在表 6-1/6-3 列出，前端可能返工；应对：这些页面最后切换，先做已冻结的 6 个核心流程。
  2. 旧接口 410 切换窗口：后端 P2 起旧 `/tasks/:id/annotations`、`/tasks/:id/adjudicate`、`/tasks/:id/assignees`、`/tasks/:id/adjudicators`、`POST /exports` 410；若后端先上线而前端未切，页面不可用。应对：与 `backend-modules` 约定联调顺序，必要时前端 mock 先行。
  3. 字符索引漂移：`getSelectionRange` 的 `<p>` 间 `+1`（6435）依赖原文渲染结构，含换行/空白时可能与 `source_text` 不一致；P1 用真实裁判文书验证并集中修复。
  4. 多文书任务改变“任务=文书”假设（`uploadedDocuments` 及 `d.assignees/d.adjudicatorIds` 遍布 2928-3363），改动面大。
  5. Vite 产物目录与 `express.static(frontend)` 的约定（P4）需与后端协调。
  6. mock 与真实契约漂移；须严格按表 6-4b 字段并随契约更新。
- **依赖**：`backend-modules`（路由/DTO 冻结与上线节奏）、`kernel-domain`（图示/命题/关系规则口径与错误码）、`db-migration`（旧数据迁移后前端只读展示）、`team-lead`（Vite 与静态托管目录决策）。
- **待确认问题**（不阻塞 P1）：
  1. 任务/文书/成员/指南读取/教学接口的最终路径与 DTO 何时冻结、由谁给出（建议 `backend-modules` 提供一页接口清单）。
  2. `GET /auth/me` 是否返回 `canExport`（或 `users.can_export`）；`/tasks` 与 `/my-tasks` 新返回结构（是否含 `task_documents[]` 与 `docState`）。
  3. 标注布局保存的路由路径（表 6-3 仅有方法 `saveAnnotationDiagram`，表 6-1 未列路径）。
  4. `/review` 并排评审接口是否保留，或由 `relation-adjudication/workspace` 的 `columns` 统一承载。
  5. P1–P3 是否接受原生 ES Module 拆分（不引构建）、P4 再切 Vite；Vite 产物目录由谁调整 `server/app.js:40`。

## 8. 明确不做的事

- 不修改 `server/`、`database/`、`prototype/`、`docs/`（除本 spec）；不执行 git 命令、不建分支、不提交。
- 不引入 Vue 3 + axios 之外的框架，不强迁 TypeScript，不加 `/api/v1` 前缀，不改响应信封格式。
- 不在前端判定裁定结果、不自动比对差异、不预选版本、不计算 10% 差异度（仅展示 `granularityHint`/warnings）；图示一致性不替代服务端硬校验。
- 不实现账号注册以外的组织架构、统一身份认证对接、班级管理、短信/邮件/IM 推送（范围外，SRS 8.3 / D-14）。
- 不实现撤销/重做栈（按 Q-03 删除—重建）；不做离线缓存/PWA/国际化/服务端渲染。
- 不自行修改后端错误码或新增业务码；接口缺失时用 mock 并在本文件登记，不编造接口。
- 不删除旧页面/旧本地草稿逻辑直到新接口联调通过；不在 P1 一次性重写 `index.html`。
