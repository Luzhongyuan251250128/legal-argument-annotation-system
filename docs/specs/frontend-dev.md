# frontend-dev 工作 Spec

> 角色：项目级智能体 `frontend-dev`（见 `.codebuddy/agents/frontend-dev.md`）。只改 `frontend/`（以及本 spec/plan 文件）。
> 基线：设计文档 v1.1 `docs/requirements/requirements-from-past-group-homework-and-class-sumarries/设计文档/_debate/final_doc_text.txt`（下称“设计”）、SRS 决策记录、用例 01–03 与口径 05、已裁决答复 `docs/decisions/answers/*.md`（2026-12-28）、现有 `frontend/index.html`（7405 行）。
> 本文引用格式：`index.html:N` 指 `frontend/index.html` 行号；`设计 §x` 指上述 `final_doc_text.txt` 章节；`BE-Qx`/`KD-Qx`/`DB-Qx`/`QA-Qx`/`FE-Qx`/`DOC-Qx` 指 `docs/decisions/answers/<agent>.md` 对应条目。
> 修订记录（2026-12-28）：按设计 §8.1 将关系裁定视图/`relation-adjudication/*` 收口到 P3（P2 止于关系提交→待关系裁定），统一 PLAN 阶段与文件命名口径；修正 `normalizeDiffText`、结果页本地布局行号与原型路径；补充旧接口 410 分批启用的前置条件。
> 修订记录（2026-12-28，已裁决口径落地与复核）：按 `docs/decisions/answers/*.md` 将 B1–B5 与 §7 待确认全部改为“已裁决（2026-12-28）/已确认”；写入 BE-Q1 冻结清单（任务容器/成员/`PUT /tasks/:taskId/documents/:documentId/annotation-diagram`/`GET …/review` 保留/guide 读写/documents/教学最小集/`/auth/me` 与 `taskDocuments[]`）、BE-Q2 410 分批（P2 写批、P3 读与导出批；旧 annotations 统一 `GONE_USE_VERSIONED_ANNOTATION_API`）、BE-Q3 422 `data` 形状、KD-Q2（charIndex 冻结签名/`DiagramLayoutDTO`/`failedChecks` 6 项/422 定位）、DB-Q4·FE-Q4 旧数据回归夹具、FE-Q2·QA-Q4 测试分工与 `data-testid` 约定；复核修正：`sliceByRange(text, range)` 签名、旧 annotations 读路径 410 顺延 P3、`blockingItems` 字段名 `kind`（非 `blockingType`）、前端/qa `data-testid` 命名并集、`/auth/me.canExport` 账号级口径与 403 一致性；与 backend/kernel/db/qa/docs answers 逐条核对一致，残留见 §7.3。
> 修订记录（P1 落地，frontend-dev）：`api/mock/` 增加 `helpers.js`（公共信封/issue/幂等键构造）；`package.json` 的 `test` 脚本取 `node --test tests/*.test.mjs`（Node 24 + Windows 下目录参数不可用）；§6 增加 P1 旧页 `data-testid` 实际清单（`login-username/password/submit/error/register-toggle/register-submit/register-error/login-toggle`、`task-create-submit`、`prop-submit`、`adj-save`、`export-submit`、`mock-banner`）；`index.html` 改 `<script type="module">`，内联 `API_BASE/resolveDownloadUrl/http/api` 已删除改由 `./api/*` 引入（原 `4257-4316` 与 `4321-4379` 段落退出，后续行号引用整体上移约 116 行）。
> 修订记录（夹具接入，frontend-dev）：db-migration 于 2026-12-31 交付 `database/fixtures/legacy-docs.sample.json`（3 类样例 + `_meta.knownDrift`，命题字段 `startIndex/endIndex`）；`frontend/tests/charIndex-regression.test.mjs` 已按实际结构重写并接入（8 项通过、0 切片漂移、2 项 `test.todo`：DOM 渲染偏移真机手测、P3 只读查阅缺口），不再 skip；夹具中部分命题落在 `reasonStart/reasonEnd` 之外属旧数据形态，故不断言“命题∈理由区间”。
> 修订记录（P2 落地，frontend-dev）：新增 `stores/{auth,task,annotation,adjudication,notify,reactive}.js`、`components/{SourcePane,PropositionList,RelationEditor,GraphCanvas,VersionCompare,MemberEditor,ErrorBanner,EmptyState,Dialog,vue}.js`、`views/{CreateTask,TaskManage,MyTasks,PropositionAnnotate,RelationAnnotate,PropositionAdjudicate}.js`、`domain/{diagramLayout,errorText,sourceRender}.js`；`api/{annotation,adjudication,tasks,documents,guides,index}.js` 切版本化标注、命题裁定、任务容器 + 文书级成员、标注布局，并按 §4.4 删除 P2 写批旧方法；`index.html` 新视图接线（`<create-task>`/`<task-manage>`/`<my-tasks>`/`<proposition-annotate>`/`<relation-annotate>`/`<proposition-adjudicate>`），旧标注/裁定写入口退场；新增 `tests/{diagramLayout,stores,errorText}.test.mjs`，`api.test.mjs` 改为 P2 方法集合。新增 §7.5 联调确认项与 §6 实际 `data-testid` 清单；P3 读/导出批（`getAnnotations`/`getFinalAnnotations`/`exportPrepare`）保留未清零。
> 修订记录（P2 联调收尾，frontend-dev）：backend 确认 §7.5 六项并回写；`stores/annotation.js` 的 `baseVersion` 改取 DTO `baseVersion` 字段（不再取 `versionNo`，修复首次保存后二次保存 409），视图版本展示改用 `versionNo` 并保留 `baseVersion` tag；`api/mock/proposition.js` 补 `baseVersion`，`api/mock/adjudication.js` 的 `columns[]` 补 `annotationVersionId` 并对齐字段说明；`VersionCompare`/`PropositionAdjudicate` 补 `annotatorName=null` 与 `annotationVersionId` 降级；`tests/stores.test.mjs` 增补二次保存 `baseVersion` 递增用例与关系 DTO 候选命题用例。
> 修订记录（P3 落地，frontend-dev）：T11/T12/T15/T16/T17/T19 落地。新增 `views/{RelationAdjudicate,Export,ResultView,GuideManage}.js`、`stores/relationAdjudication.js`、`components/{RevisionPanel,GranularityHint}.js`、`domain/{exportFormats,resultView}.js`、`views/vue.js`（**修 P2 缺陷**：P2 视图 `import './vue.js'` 但该文件缺失，浏览器加载会 404 导致 `index.html` 模块脚本整体启动失败；`node --check`/单测不 import 视图故未暴露）。`api/adjudication.js` 增关系裁定 6 条端点（`relation-adjudication/{workspace,draft,submit,proposition-revisions,diagram,expert-referrals}`）；`api/exports.js` 切 `POST/GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`、`GET /tasks/:taskId/documents/:documentId/result` 并删除 `exportPrepare`；`api/annotation.js` 删除 `getAnnotations`/`getFinalAnnotations`；`api/guides.js` 增 `createGuide`/`publishGuide`/`upsertElementType`/`disableGuide`；`api/admin.js` 增 `adminSetCanExport`；`api/index.js` 改为 `...guidesApi` 展开（方法集合 **60 个**，`tests/api.test.mjs` 同步为 P3 集合）。`stores/task.js` 的 `resolveDocumentEntry` 将 `PENDING_RELATION_ADJUDICATION`/`RELATION_ADJUDICATING` 对裁定人指向 `rel-adjudicate`（不再提示“P3 提供”）。`components/VersionCompare.js` 扩展支持关系列（`relations[]` + `declareNoRelation`）。`index.html` 新增 `relation-adjudicate`/`export-view`/`result-view`/`guide-manage`/全局 `error-banner` 注册与 `rel-adjudicate` 分段、`allowedViews`（`canAdjudicate`）与 `go()` 允许列表，`permissions.canExport` 改为仅 `/auth/me.canExport`，nav 增 `export`（按 `canExport`）与 `guide-manage`，登录页文案改为初始账号密码登录（密码必填），用户管理增导出资格授权、审计日志按新 items 形状（`eventType/operatorName/result/before/after/traceId`）；旧导出页/结果页双模式/`resultExportDialog`/本地 `positions` 布局脚本与模板退场（旧模板置 `v-if="false"` 不可达）。`api/mock/export.js` 增 `GET …/result` 与 `positions` 拒绝；新增 `tests/{relationAdjudication,exportFormats,resultView}.test.mjs`，`errorText`/`mock`/`stores`（`resolveDocumentEntry`）测试增补 P3 项。`npm --prefix frontend test` 150 项（148 通过、2 `test.todo`、0 失败）、`run check` 55 文件 0 失败。字段待 backend 确认项见 §7.6。

## 1. 角色与职责边界

- 只修改 `frontend/` 与本 spec/plan 文档；不改 `server/`、`database/`、`prototype/`、`docs/` 其他文件，不执行 git 命令。
- 保留技术栈：Vue 3 + axios（CDN global，P1–P3 零构建）；保留后端静态托管：`server/app.js:40` 已将整个 `frontend/` 目录挂在 `/`，新增子目录/文件可直接访问，无需改后端；不设 `/api/v1` 前缀（设计 §6.1，:400）；P4 切 Vite 产物 `frontend/dist`（B2 已裁决）。
- 接口契约以设计第 6 章冻结表（表 6-1 / 6-3 / 6-4b，:407-475）+ `backend-modules` BE-Q1 未注册契约冻结清单 + BE-Q2 旧接口 410 清单为准（2026-12-28 已裁决）；设计未单列的仅 P4 教学字段/bizCode 待 P4 冻结；后端未就绪时按契约做 mock 并行开发；需要变更接口时报主 Agent / `backend-modules`，不私自改后端。
- 口径：四阶段（命题标注→命题裁定→关系标注→关系裁定）、任务 9 态/文书 11 态/DocEvent 15 个、唯一命题集与多文书任务（每文书恰 1 名裁定人）、指南 `v1.2`、二级标签 `SM-C`；字符索引 UTF-16 码元闭开区间 `[start,end)`，与 JS 字符串索引一致（SRS D10，`00_SRS决策记录.md:19`；设计 §6.8.4，:612）；前端不判定裁定结果、不做自动差异比对（BR-44/BR-48）；10% 差异度只展示服务端 `granularityHint`，不阻断（D-10、TBD-02）。
- 权限口径（KD-Q1/BE-Q4 §4.1）：任务创建/管理为账号级（`users.roles` 含 `creator` 或 `admin`，不逐任务校验 `tasks.created_by`）；导出为账号级（`users.can_export===1` 或 `roles` 含 `creator`）；文书级成员/角色/独立性经服务端 `resolveTaskDocumentId + check` 校验，前端入口显隐仅为体验，以服务端 403 为准。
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
2. **接口层旧契约**：一任务一文、任务级分配、两阶段（标注→裁定）；旧 `POST /tasks/:id/adjudicate`、`/tasks/:id/assignees`、`/tasks/:id/adjudicators`、`POST/DELETE /labels` 归 P2 写批 410，`POST /exports` 与读路径 `GET /tasks/:id/annotations`、`/final`、`/review` 归 P3 读/导出批 410（设计 §3.6 表 3-5，:209-214；§6.9 :633-637；BE-Q2；见 §4.4）。
3. **接口层缺统一错误码/幂等**：拦截器只取 `message`（4307-4314），无 `bizCode`/`data`/`traceId` 处理；提交类接口不带 `Idempotency-Key`（设计 §6.1，:403）；P1–P2 旧保留路由仍为旧信封 `{code,message,data}`（失败 `fail()` 默认 HTTP 200 + `code:1`），P3 起切统一信封，拦截器须双形态兼容。
4. **权限粗粒度**：`canAnnotate/canAdjudicate` 来自前端派生（4464-4465），无文书级成员/独立性、无 `users.can_export`（设计 §6.8.1，:601-603）。
5. **字符索引无封装且可能漂移**：`getSelectionRange` 按 DOM 文本节点遍历并在 `<p>` 间 `index += 1`（6432-6440），与后端 `source_text` 不一定一致；越界/闭开区间/UTF-16 代理对未统一校验。
6. **图示能力差异**：缩放上限 50%–250% 而要求 25%–400%（表 3-4，:200）；布局为百分比坐标而非 `DiagramLayoutDTO{nodes:{key,x,y},edges:{from,to,type}}`（表 6-4b，:475）；无 `diagramHash`；结果页布局只在 localStorage 且导出时随 `positions` 上传（7132-7139，新契约明确不接受 positions，§6.8.3 :610）。
7. **教学页为静态演示**，无练习/标准答案/差异/复评/统计接口调用；页面“正确率 = 标签一致率 × 70% + 关系一致率 × 30%”文案与“机器只出差异不判对错”矛盾，P4 删除。
8. **导出格式仅 JSON/Excel/SVG**（7109-7113），缺 PNG/JPG；下载用 `window.open`（7141）。
9. **本地草稿与服务器状态双轨**（`annotate_draft_*`/`adjudicate_draft_*`/`ui_state`），与乐观锁 `baseVersion` 不匹配。
10. **登录页文案矛盾**：`:2786` “演示版 · 免密登录”、`:2793` “任意密码或留空”与 bcrypt 校验不一致（T19 修正，见 §7.4 表外登记）。

## 3. 目标前端结构与文件清单

设计已定（表 3-4，:196-204）：`views/`、`components/`、`api/`、`stores/`、`domain/charIndex`，P1 先抽 `api/`、`domain/charIndex`、测试与工程底座，P2 标注/裁定工作台，P3 关系裁定/导出/查阅，P4 教学与其余页面，完成后 Vite 构建并保持同一 API 契约与后端静态托管。以下文件名为**建议**（设计只定目录职责），实施时可微调但需在本文件更新。

| 路径（建议） | 职责 | 依据 | P 阶段 |
| --- | --- | --- | --- |
| `frontend/api/http.js` | axios 实例、JWT 注入、双形态信封解包（统一信封与旧 `{code,message,data}`；`code===0` 判成功）、错误映射（`e.bizCode/data/status/traceId` + 保留 `message`）、`Idempotency-Key` 生成/重试复用（`data.replayed`） | 表 3-4；§6.1 :401-405；FE-Q1 #6；BE-Q2 #4 | P1 |
| `frontend/api/{auth,users,admin,guides,tasks,documents,annotation,adjudication,exports,teaching}.js` | 按模块封装，1:1 对应第 6 章路由 + BE-Q1 冻结清单；保留旧 `api` 同名方法直至对应页面切换完成，切换后按 §4.4 删除旧方法 | 表 3-4；表 6-1/6-3；BE-Q1 | P1（旧）→P2/P3/P4（新） |
| `frontend/api/mock/*.js` | 契约同形的 mock 适配器（统一信封 + 表 6-4b DTO）；默认关闭；仅 `?mock=1` 或 `localStorage.laas_mock=1` 显式开启，仅拦截后端未就绪流程（见 §4.5）。文件：`index.js`（开关 + 路由表 + `resolveMockRequest`）、`helpers.js`（信封/`issue`/幂等键/理由校验构造）、`proposition.js`、`adjudication.js`、`export.js`、`teaching.js` | 角色职责 2；§6.1 :401；FE-Q1 #5 | P1–P4 |
| `frontend/domain/charIndex.js` | UTF-16 码元 `[start,end)` 纯函数：`utf16Length`、`sliceByRange(text, range)`、`isValidRange(range, textLength)`、`rangesOverlap`（端点相接不算重叠）、`clampRange(range, textLength)`、`selectionToOffset(container, selection)`（DOM 适配）、`offsetToRange(start, end, textLength)`；独立实现，不引用 `server/` | 表 3-4；SRS D10；BR-23；§6.8.4；KD-Q2 2.1 | P1 |
| `frontend/domain/diagramLayout.js`（建议新增） | `DiagramLayoutDTO.layoutJson` ↔ 画布坐标换算、默认布局（`canvasW=1000/canvasH=720/zoom=1.00`）、图元计数与一致性提示（仅提示，不替代服务端校验） | 表 3-4；BR-40/41/56；§6.6 表 6-8；KD-Q2 2.2 | P2 |
| `frontend/views/*.js` | 登录/系统选择、指南管理、创建任务、我的任务、命题标注、关系标注、命题裁定、关系裁定、结果查阅、导出、教学（教师/学生）、用户管理、审计日志 | 表 3-4；§8.1 表 8-1；BE-Q1 | P2 命题/关系标注与命题裁定；P3 关系裁定/导出/查阅；P4 其余与教学 |
| `frontend/components/*.js` | `SourcePane`（原文高亮+检索+定位）、`PropositionList`、`RelationEditor`、`GraphCanvas`（25%–400%、拖拽、双向定位）、`VersionCompare`（并排只读，单版本也展示）、`EmptyState`/`ErrorBanner`/`Dialog` | 表 3-4；UC-09/UC-10；BR-45/46 | P2 |
| `frontend/stores/*.js` | `auth`（登录态/角色/`canExport`）、`task`（任务/`taskDocuments[]`/文书上下文）、`annotation`（命题与关系草稿、`baseVersion`）、`adjudication`（工作台状态、草稿版本）、`notify` | 表 3-4；BE-Q1(a)(i) | P2–P4 |
| `frontend/index.html` | 保留为入口与外壳（P1–P3 原生 ESM `<script type="module">`）；P4 切 Vite 后由构建产物 `frontend/dist` 接管 | 表 3-4；§8.1 :733；B2 | P1–P4 |
| `frontend/package.json`、`frontend/tests/*.test.mjs`、`frontend/scripts/check.mjs` | `"type":"module"`，`test`：`node --test tests/*.test.mjs`（P1 实测：`node --test tests/` 的目录参数在 Node 24 + Windows 被当模块解析而失败，glob 在 POSIX sh 与 Node ≥21 自扩展下均可用；口径见 §6 自动检查），`check`：`node scripts/check.mjs`；单测含 `http/api/charIndex/mock/charIndex-regression.test.mjs`；P4 追加 `build`/`preview`/`devDependencies.vite` 与 `package-lock.json` | FE-Q2；QA-Q4；B2 | P1（P4 扩展） |

- 加载方式（已裁决 B2）：P1–P3 原生 ESM（`<script type="module">`，Vue 3 global CDN + axios global，零构建），`frontend/index.html` 为唯一入口；P4 切 Vite 产物 `frontend/dist`，托管目录由 team-lead 协调后端调整。不引入 Vue 之外的框架，不加 TypeScript 强制迁移。
- 视觉基线：保留现有页面版式与配色（`index.html` 样式区）；新增页面（命题/关系裁定工作台、教学、指南管理）延续同一视觉体系；原型参考 `prototype/index.html`（4903 行，早期静态稿）与 `docs/requirements/requirements-from-past-group-homework-and-class-sumarries/大作业要求与demo/原型_最终页面_2.html`（4934 行，最新页面稿，含“指南管理”与四阶段定位）。
- **P2 实际落地文件（2026-12-31，frontend-dev）**：
  - `domain/`：`charIndex.js`（P1）、`diagramLayout.js`（布局换算/缩放钳制/图元计数/F3 提示）、`errorText.js`（错误分类文案、422 `issues`/`failedChecks`、`blockingItems` 读取）、`sourceRender.js`（原文 `<p>` + `<mark>` 渲染）；
  - `stores/`：`reactive.js`（Vue reactive 兜底，Node 退化为普通对象）、`notify.js`、`auth.js`、`task.js`（文书 11 态/任务 9 态、`resolveDocumentEntry` 入口分流）、`annotation.js`（命题/关系草稿、`baseVersion`、布局 `layoutVersion`、本地预检）、`adjudication.js`（命题裁定工作台状态与 `AdjudicationItemInput` 构造）；
  - `components/`：`vue.js`（Vue API 取用兜底）、`SourcePane.js`、`PropositionList.js`、`RelationEditor.js`、`GraphCanvas.js`（25%–400%、拖拽/平移/复位、SVG 渲染、只读禁拖）、`VersionCompare.js`（并排只读，单版本也展示）、`MemberEditor.js`、`ErrorBanner.js`、`EmptyState.js`、`Dialog.js`；
  - `views/`：`PropositionAnnotate.js`（T8）、`RelationAnnotate.js`（T10）、`PropositionAdjudicate.js`（T9）、`CreateTask.js`/`TaskManage.js`/`MyTasks.js`（T13；`TaskManage` 为“已创建任务”新实现，替代旧批量分配页）；
  - `tests/`：`diagramLayout.test.mjs`、`stores.test.mjs`、`errorText.test.mjs`（新增），`api.test.mjs` 改为 P2 方法集合（48 个）。
  - `index.html`：注册 6 个新视图组件（`app.component(...)`，kebab-case 标签），新增 `activeWorkbench` 上下文与 `openTaskDocument`（按 `docState` + `myRoles` 分流）；旧 `annotate`/`arbitrate`/`reannotate` 入口从 `allowedViews` 移除，`annotate`/`arbitrate`/`reannotate` 旧模板置 `v-if="false"`（见 §7.5 第 6 项）。
- **P3 实际落地文件（2026-12-31，frontend-dev）**：
  - `domain/`：`exportFormats.js`（冻结格式集 `JSON/EXCEL/SVG/PNG/JPG`、显示名与提交枚举区分、文件名安全化与默认文件名、`ExportResultVO` → 记录行）、`resultView.js`（`FinalResultDTO` → 只读视图模型：原文/命题集/关系集/空关系声明/存证布局/指南版本 `v1.2`/`diagramHash`/`snapshotHash`，缺失降级不推断）；`errorText.js` 增 `granularityLines`/`warningLines` 与 P3 新增 409 文案；
  - `stores/`：`relationAdjudication.js`（关系裁定 store：`RELATION_ADJUDICATION_ACTIONS`/`CLEARING_ACTIONS`/`REVISION_KINDS`/`EXPERT_REFERRAL_OPS`、`collectRelationTargetKeys`/`collectBlockingItems`/`isBlockingCleared`/`pendingBlockers`/`buildResolveRelabelValue`/`validateEmptyDeclaration`/`validateRevisionInput`、workspace 加载与草稿回填、草稿/提交 payload、布局 `layoutVersion`、修订、专家裁决）；`task.js` 的 `resolveDocumentEntry` 增 `rel-adjudicate` 入口；
  - `components/`：`RevisionPanel.js`（唯一命题集修订，五 `kind` + `changeReason≥10` + `baseRevisionNo`，展示 `RevisionResultVO` 的 `pending`/受影响关系）、`GranularityHint.js`（`granularityHint`/`warnings` 统一提示位，`PropositionAdjudicate` 已改用，`testid` 仍为 `adj-granularity-hint`）、`VersionCompare.js`（P3 扩展：支持关系列 `relations[]`/`declareNoRelation`）；
  - `views/`：`RelationAdjudicate.js`（T11/T12）、`Export.js`（T15）、`ResultView.js`（T16）、`GuideManage.js`（T19）、`vue.js`（**P3 修正**：转发 `../components/vue.js`，补齐 P2 视图 `from './vue.js'` 缺失模块，浏览器加载不再 404）；
  - `api/`：`adjudication.js`（增 `getRelationWorkspace`/`saveRelationDraft`/`submitRelationAdjudication`/`reviseUniquePropositionSet`/`saveRelationAdjudicationDiagram`/`submitExpertReferral`）、`exports.js`（`createTaskExport`/`listTaskExports`/`downloadExport`/`getFinalResult`，删除 `exportPrepare`）、`annotation.js`（删除 `getAnnotations`/`getFinalAnnotations`）、`guides.js`（增 `createGuide`/`publishGuide`/`upsertElementType`/`disableGuide`）、`admin.js`（增 `adminSetCanExport`）、`index.js`（`...guidesApi` 全量展开，方法集合 60 个）；`api/mock/export.js` 增 `GET …/result` 与 `positions` 拒绝、`buildFinalResultDTO`；
  - `tests/`：新增 `relationAdjudication.test.mjs`、`exportFormats.test.mjs`、`resultView.test.mjs`；`api.test.mjs` 改 P3 集合（60 个，含 `getAnnotations`/`getFinalAnnotations`/`exportPrepare` 已清零回归）；`errorText.test.mjs` 增 409 文案与 `granularityHint`/`warnings`；`mock.test.mjs` 增结果只读与 `positions` 拒绝；`stores.test.mjs` 更新 `resolveDocumentEntry` 的 `rel-adjudicate` 分流；
  - `index.html`：`permissions.canExport` 改为仅取 `/auth/me.canExport`（缺失 `false`）；`navItems` 增 `export`（`canExport` 时）与 `guide-manage`（放最后，保证标注/裁定角色仍先落“我的任务”）；`allowedViews`/`go()` 增 `rel-adjudicate`（`canAdjudicate`）；新增 `relation-adjudicate` 分段（入口仍由「我的任务」文书卡片进入）；`activeResultTarget`（`taskId`+`documentId`+`documentTitle`）替代旧 `activeResultDocumentId`/`resultViewMode`；注册 `relation-adjudicate`/`export-view`/`result-view`/`guide-manage` 与全局 `error-banner`；登录文案改初始账号密码登录 + 密码必填 + `data-biz-code`/`data-trace-id`；用户管理增 `PUT /admin/users/:id/can-export` 授权/收回与用户行 `data-testid`；审计日志改新 items 形状（列：时间/操作人/事件类型/动作/关联对象含 `taskId`/`taskDocumentId`/结果/变更前后+`traceId`）；旧导出页与结果页双模式、`resultExportDialog`、本地 `positions` 布局函数删除，旧标注/结果模板置 `v-if="false"` 不可达。

## 4. 接口对接清单

状态图例：**已冻结**＝设计第 6 章或 BE-Q1 冻结清单有唯一路由/DTO/错误码（2026-12-28 裁决）；**已确认**＝跨智能体口径已冻结但请求/响应细节以所列答复为准；**P4 待细化**＝仅教学字段/bizCode 待 P4 冻结。路径无 `/api/v1`；下文 `…` 表示 `/tasks/:taskId/documents/:documentId`（与 `:taskId`/`:documentId` 同义的旧写法 `:id` 仅出现在旧接口/410 清单）。

| 页面 / 操作 | 接口（无 `/api/v1`） | DTO / 入参 | 状态 |
| --- | --- | --- | --- |
| 登录、注册、`/auth/me`、改资料/密码、注销 | `POST /auth/login`、`/auth/register`、`/auth/logout`、`GET /auth/me`、`PUT /users/me` 等沿用 | 同形 `{id, username, displayName, email, phone, organization, roles:string[], teachingRole, canExport}`；`canExport = (users.can_export===1) \|\| roles.includes('creator')`（账号级；admin 无 creator 且 `can_export=0` 为 `false`，以服务端 403 `FORBIDDEN_CANNOT_EXPORT` 为准）；`login.data.user`、`PUT /users/me.data` 同形，register.data 为 `{id, username, displayName, roles:[], teachingRole, canExport:false}`；`canExport` 可先随旧响应追加（P1/P2），P3 随 auth/users/admin 切统一信封 | 已确认（BE-Q1(h)） |
| 命题标注：读/存草稿 | `GET/PUT …/proposition-versions/current` | `PropositionVersionDTO`（后端已确认含 `versionNo` 与 `baseVersion`；`baseVersion` 为乐观锁列 `annotation_versions.version`，无版本时为 0）；入参 `{baseVersion, expectedDocVersion?, propositions:[{propCode?,text?,start,end,primaryTypeId?,secondaryTypeId?}]}`，其中 `baseVersion` 一律取上次 DTO 的 `baseVersion`（§7.5 #1） | 已冻结（表 6-1 :417，表 6-3 :448） |
| 命题定版 | `POST …/proposition-versions/finalize`（`Idempotency-Key` 必填） | `{idempotencyKey, baseVersion}`；409/422 见 :448；422 `data` 形状见 §4.3 | 已冻结 |
| 保存标注布局 | `PUT /tasks/:taskId/documents/:documentId/annotation-diagram` | 请求 `{layoutJson:{nodes:[{key,x,y}], edges:[{from,to,type}], canvasW?, canvasH?, zoom?}, layoutVersion?}`；响应 `AnnotationDiagramVO{layoutJson, layoutVersion, diagramHash?, savedAt}`；按 `doc_state` 判定阶段 owner（`PROPOSITION_ANNOTATING`→当前用户本轮 PROPOSITION 草稿；`RELATION_ANNOTATING`→当前用户本轮 RELATION 草稿；`owner_type='ANNOTATION_VERSION'`）；`layoutVersion` 首次不传或 0 写 1，后续须等于当前值，失配 409 `CONFLICT_VERSION_STALE{expected,current,field:'layoutVersion'}`；草稿不存在 409 `CONFLICT_DRAFT_NOT_FOUND`；非可编辑态 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`（已裁定/导出/终止为 `CONFLICT_STATE_DOCUMENT_LOCKED`）；结构非法 422 `VALIDATION_REQUIRED_FIELD_MISSING`/`VALIDATION_UNSUPPORTED_FORMAT`；不写幂等表/审计；F3 不因图元/角色失败拒存 | 已冻结（BE-Q1(e)） |
| 关系标注：读/存草稿、提交 | `GET/PUT …/relation-versions/current`、`POST …/relation-versions/submit`（`Idempotency-Key` 必填） | `GET` 响应含 `{…, versionNo, baseVersion, uniquePropositionSetId, propositions（唯一命题集端点候选，端点 ref=propCode）, relations:RelationGraph[]}`（后端已确认，§7.5 #2）；入参 `{idempotencyKey, baseVersion, expectedDocVersion?, relations:RelationGraph[], declareNoRelation, noRelationReason?}` → `RelationVersionSubmitVO{annotationVersionId, versionNo, status:'SUBMITTED', relationCount, docStatus, docVersion, replayed, submittedAt}` | 已冻结（:443、:448） |
| 命题裁定（UC-11） | `GET …/proposition-adjudication/workspace`、`PUT …/draft`、`POST …/submit`（`Idempotency-Key` 必填）、`POST …/reopen-personal-finalization` | `PropositionWorkspaceDTO`（`columns/blockingItems/warnings/draft/editable/docVersion/granularityHint?`）；`columns[]` 元素后端已确认 `{versionId, annotationVersionId（同值）, annotatorId, annotatorName（可能为 null，前端降级展示）, versionNo, status, propositions[]}`（§7.5 #3）；`AdjudicationItemInput`；重开 `{annotatorId, reason}` → `ReopenResultVO`；提交 → `PropositionAdjudicationResultVO{ok, taskId, taskDocumentId, adjudicationId, uniquePropositionSetId, revisionNo, propositionCount, mappingCount, mappingPendingCount, docStatus, taskStatus, docVersion, replayed, adjudicatedAt}` | 已冻结（表 6-1 :416，表 6-3 :439-442；BE-Q3） |
| 关系裁定（UC-12）工作台/草稿 | `GET …/relation-adjudication/workspace`、`PUT …/draft` | `RelationWorkspaceDTO`（`columns/uniquePropositionSet/blockingItems/warnings/draft/editable/docVersion/singleVersionFlag/granularityHint?`）；草稿 `{baseVersion, basedOnVersionIds?, expectedDocVersion?, items, declareNoRelation?, noRelationReason?}` → `DraftSaveVO`；`blockingItems[]` 字段 `{kind:'PENDING_RELABEL'\|'PENDING_TIE'\|'PENDING_EXPERT', targetKey, relationIds:number[], versionIds?:number[], referralId?:number, status?:string, deadlineAt?:string, reason}`（表 6-4b，字段名是 `kind`） | 已冻结（表 6-1 :410-411，I-2/I-3，表 6-4b :472） |
| 关系裁定提交 | `POST …/relation-adjudication/submit`（`Idempotency-Key` 必填） | → `RelationAdjudicationResultVO`（`replayed`）；409 `CONFLICT_PENDING_ITEMS` 带 `data.blockingItems`；422 见 §4.3 | 已冻结（I-4；BE-Q3） |
| 修订唯一命题集（BR-82） | `POST …/relation-adjudication/proposition-revisions` | `{baseVersion, baseRevisionNo, kind, payload, changeReason≥10 字}` → `RevisionResultVO`；`PENDING_REMAP` 仅 warning | 已冻结（I-5；KD-Q2 2.3） |
| 工作台草稿布局 | `PUT …/relation-adjudication/diagram` | `{layoutJson:{nodes,edges,canvasW?,canvasH?,zoom?}, layoutVersion?}` → `WorkbenchDiagramVO{adjudicationId, layoutVersion, diagramHash, savedAt}` | 已冻结（表 6-3 :446；KD-Q2 2.2） |
| 专家裁决登记/回填/撤回（UC-13） | `POST …/relation-adjudication/expert-referrals` | `{op:'CREATE'\|'BACKFILL'\|'WITHDRAW', …}` → `ExpertReferralVO`；409 `CONFLICT_EXPERT_REFERRAL_DISABLED`/`CONFLICT_REFERRAL_STATE` | 已冻结（:415、:447） |
| 结果只读查阅（UC-15） | `GET /tasks/:taskId/documents/:documentId/result` | → `FinalResultDTO`（设计表 6-4b :473：`{taskId, taskDocumentId, docState, guidelineVersion, uniquePropositionSet, uniqueRelationSet, diagramLayout, snapshotId}`）；前端展示字段：原文、最终命题集/关系集、空关系声明、布局 `diagramLayout.layoutJson`、指南版本文本 `v1.2`、`diagramHash`/`snapshotHash`（仅展示，缺失为 `null`）。**原文兜底**：DTO 无 `sourceText` 时用 `GET /tasks/:taskId/documents/:documentId` 的 `document.sourceText`（不新增接口）；布局缺失时用 `buildLayoutJson` 确定性布局并提示“无存证布局”，不读 localStorage；仅已裁定/已导出、任务成员或账号级 creator/admin；409 `CONFLICT_RESULT_NOT_AVAILABLE`；只读且服务端记 `RESULT_VIEW`；无任何编辑/提交入口（BR-66） | 已冻结（:419、:445、:473；BE-Q4 §4.6）；展示字段细节待 §7.6 确认 |
| 并排评审数据 | canonical：`…/proposition-adjudication/workspace.columns`、`…/relation-adjudication/workspace.columns`（前端数据源）；`GET /tasks/:taskId/documents/:documentId/review` 按设计 6.9 保留只读（本文书任一成员或账号级 creator/admin；返回 `{taskId, taskDocumentId, documentId, stage:'PROPOSITION'\|'RELATION', docState, docVersion, currentRound, guidelineVersionId, guidelineVersionNo, singleVersionFlag, columns}`，不返回旧 `cutComparison/diffRatio/threshold`） | 前端 FE-Q1 明确并排统一用 workspace `columns`、**不调用**单独 `/review`；旧 `GET /tasks/:id/review` 归 P3 读批 410 | 已确认（BE-Q1(f)；FE-Q1） |
| 任务级导出 / 记录 / 下载（UC-14） | `POST /tasks/:taskId/exports`（`Idempotency-Key` 必填，scope `EXPORT`/scopeKey `String(taskId)`）、`GET /tasks/:taskId/exports`、`GET /exports/:exportId/download` | `{idempotencyKey, format:'JSON'\|'EXCEL'\|'SVG'\|'PNG'\|'JPG', filename?}` → `ExportResultVO`/`ExportListVO`/`ExportDownloadVO`；布局取服务端快照、不接受 `positions`；导出 `guideline_version` 文本快照与 `manifest_json.snapshot_ids[]`；409 `CONFLICT_EXPORT_TASK_NOT_READY`；下载/创建需账号级导出资格，否则 403 `FORBIDDEN_CANNOT_EXPORT`；成功下载审计 `RESULT_VIEW`；`/exports` 静态目录 P3 下线 | 已冻结（:418、:444；BE-Q2 #10；BE-Q4 §4.6） |
| 指南管理写（F1，管理员） | `POST /guides`、`POST /guides/:versionId/publish`、`PATCH /guides/:versionId/element-types/:typeId`、`POST /guides/:versionId/disable` | `POST /guides` body `{fileName, sourceHash, parsed?:{versionNo, elementTypes, relationTypes, notes}}`（初始 `PENDING_CONFIRM`）→ `GuidelineVersionDTO`；publish `{versionNo?, confirmConflicts?}`（`Idempotency-Key` 可选，scope `GUIDE_PUBLISH`）；PATCH `{code?, name?, parentCode?, level?, annotationEnabled?, definition?, markerExpression?, sortOrder?}`（`:typeId=0` 表示新增；仅非 PUBLISHED 版本可改）；disable `{}`（仅 PUBLISHED→DISABLED）；非 admin 403 `FORBIDDEN_NOT_GUIDE_ADMIN`；版本冲突 409 `CONFLICT_GUIDELINE_VERSION_EXISTS`；未知目标 422 `VALIDATION_TARGET_UNKNOWN` | 已冻结（BE-Q1(c)） |
| 指南只读（F1/UC-02） | `GET /guides`（query `status?`）、`GET /guides/:versionId` | `GET /guides` → `{items:[{id, versionNo, status, sourceFileName, notes, importedBy, importedAt, publishedBy, publishedAt}]}`，非 admin 仅返回 `PUBLISHED`；`GET /guides/:versionId` → `GuidelineVersionDTO{id, versionNo, status, sourceFileName, notes, importedBy, importedAt, publishedBy, publishedAt, elementTypes:ElementTypeDTO[], relationTypes:RelationTypeDTO[]}`；`ElementTypeDTO={id, code, name, parentCode, level:'primary'\|'secondary'\|'non_proposition', annotationEnabled, definition, markerExpression, sortOrder}`；`RelationTypeDTO={id, code:'S'\|'A'\|'M'\|'J'\|'I', name, minArity, maxArity, ordered}`；非 admin 读非 PUBLISHED → 403 `FORBIDDEN_NOT_GUIDE_ADMIN`；不存在 → 404 `NOT_FOUND_TASK` 通用复用（`data:{resource:'GUIDELINE_VERSION', id}`） | 已冻结（BE-Q1(c)） |
| 标签只读过渡 | `GET /labels`（保留只读，**不 410**）；`GET /tasks/:taskId/labels`（保留只读兼容，**不 410、不删**） | `GET /labels` 旧四数组形态 `{primary, secondary, primaryCatalog, secondaryCatalog}`，数据源为最新 PUBLISHED 版本（v1.2 #1）`guideline_element_types` 中 `annotation_enabled=1` 行；`GET /tasks/:taskId/labels` → `{primary:[{code,name,parentCode}], secondary:[{code,name,parentCode}], locked:true, guidelineVersionId, versionNo}`；新前端改用 `GET /guides/:versionId` | 已确认（BE-Q1(c)；FE-Q1 #2） |
| 任务容器 CRUD / 提交（E01）/ 终止（E14）/ 重置 | `GET /tasks`、`GET /tasks/:taskId`、`GET /tasks/:taskId/documents/:documentId`、`POST /tasks`、`PUT /tasks/:taskId`、`POST /tasks/:taskId/submit`、`POST /tasks/:taskId/terminate`、`POST /tasks/:taskId/reset`（不新增 `DELETE /tasks/:taskId`） | `TaskDTO={id, taskCode, name, status, guidelineVersionId, guidelineVersionNo, expertReferralEnabled, expertBackfillDays, createdBy, createdAt, updatedAt, version, taskDocuments:[TaskDocumentItem]}`；`TaskDocumentItem={taskDocumentId, documentId, sequenceNo, docState, currentRound, docVersion, activeUniquePropSetId, activeUniqueRelSetId, docCode, title, docType, caseType, detail, textLengthUtf16, reasonStart, reasonEnd, reasonStatus, myRoles[], members{annotators[], adjudicator}}`；`POST /tasks` body `{name(必填≤255), guidelineVersionId?, expertReferralEnabled?, expertBackfillDays?, documentIds?:number[]}`（旧批量 `{tasks:[...]}` 废止、不收 `sourceText`）；`PUT /tasks/:taskId` 仅 `DRAFT`（`documentIds` 给定整体替换配置行）；`POST submit` 校验 ≥1 文书、每文书 ≥1 ANNOTATOR 且恰 1 ADJUDICATOR、无兼任、指南 PUBLISHED；`terminate` body `{confirm:true}`（E14 仅 DRAFT/PENDING_ANNOTATION 且无冻结/裁定/导出数据）；`reset` 仅 DRAFT/PENDING_ANNOTATION 且无结果数据、只删配置行、曾用于删除/重置的物理删结果表逻辑去除；创建者或 admin（账号级）否则 403 `FORBIDDEN_NOT_CREATOR`；`GET /tasks` 任意登录用户 | 已冻结（BE-Q1(a)） |
| 我的任务 | `GET /tasks/my`（`GET /my-tasks` 为 `app.js` 重写别名，保留） | `data:{items: TaskDTO[]}`，仅当前用户为成员的任务，且每条任务 `taskDocuments[]` 只保留 `myRoles.length>0` 的文书；字段 camelCase `taskDocuments`（非 `task_documents`）；过渡兼容字段（`created/annotationSubmitted/adjudicated/assignees/adjudicatorIds/caseType/docType/detail/sourceText/reasonText/reasonStart/reasonEnd/labelsJson`）P2 起临时附带、P3/T19 后移除，**不进入新契约断言** | 已确认（BE-Q1(i)） |
| 数据池 documents | `POST /documents/parse`（增 `textLengthUtf16`）、`POST /documents`（importDocument）、`GET /documents`、`GET /documents/:documentId`、`PUT /tasks/:taskId/documents/:documentId/reason`（correctReason 最终路径）、`POST /documents/extract-reason` | `POST /documents` body `{fileName(必填), contentBase64?, text?, caseType?:'ordinary'\|'guiding'\|'reference'(默认 ordinary), title?, docType?:'TXT'}`（`contentBase64`/`text` 二选一）→ `DocumentDTO{id, docCode, title, docType, caseType, detail, sourceHash, textLengthUtf16, reasonStart, reasonEnd, reasonStatus, uploadedBy, createdAt}`；`GET /documents` 列表 -> `{items: DocumentDTO[]}`；`GET /documents/:documentId` 加 `sourceText`/`reasonText`（后者由 `source_text.slice(reason_start, reason_end)` 派生，不落库）；`reason` body `{reasonStart, reasonEnd, expectedVersion?}`，仅 `doc_state='PENDING_ANNOTATION'` 且任务 `DRAFT/PENDING_ANNOTATION` 可改，越界 422 `VALIDATION_OUT_OF_RANGE`，版本失配 409 `CONFLICT_VERSION_STALE`；`extract-reason` 未传 `taskId/documentId` 纯计算不写库，传入时以库内 `source_text` 为准且命中经 `correctReason` 写 `reason_status='AUTO'`；importDocument/correctReason/数据池读取需创建者或 admin（账号级）否则 403 `FORBIDDEN_NOT_CREATOR`；哈希重复 409 `CONFLICT_DOCUMENT_HASH_EXISTS{existingDocumentId}`；按 id 读取不存在资源 404 `NOT_FOUND_TASK` 通用复用（`data:{resource:'DOCUMENT', id}`） | 已冻结（BE-Q1(d)） |
| 文书级成员（F2） | `PUT /tasks/:taskId/documents/:documentId/members`（替换式） | 请求 `{annotatorIds:number[], adjudicatorId:number}`（数值 `userId`；不得兼任）；响应 `{taskDocumentId, documentId, docState, docVersion, members:{annotators:[{userId,displayName}], adjudicator}, removedUserIds:number[], cleanedDraftVersionIds:number[]}`；创建者或 admin（账号级）否则 403 `FORBIDDEN_NOT_CREATOR`；兼任 403 `FORBIDDEN_INDEPENDENCE{userId, conflictRole:'ANNOTATOR'}`；目标用户角色不符/不存在 422 `VALIDATION_ACTION_NOT_ALLOWED{userId, requiredRole}`；被移除者有 FROZEN/SUBMITTED 版本 409 `CONFLICT_OWNER_LOCKED`；锁定/非法状态 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`/`CONFLICT_STATE_DOCUMENT_LOCKED`；成员行硬删并级联清理其 DRAFT 个人版本；仅 DRAFT 任务时允许 `annotatorIds` 为空，已提交任务须 ≥1；`adjudicatorId` 恒必填（每文书恰 1 名裁定人） | 已冻结（BE-Q1(b)） |
| 管理员：授权导出/用户/审计 | `PUT /admin/users/:id/can-export`（新增）；`GET /admin/users`、`POST /admin/users/:id/deactivate`、`GET /admin/audit-logs` 等沿用改造 | `PUT /admin/users/:id/can-export` body `{grant:boolean}` → `{ok, userId, canExport}`；审计 `MEMBER_PERMISSION` action `user.can-export.grant\|revoke`；用户注销仅置 `status=0`、不物理删业务数据、管理员不可注销（422 `VALIDATION_ACTION_NOT_ALLOWED`）；`GET /admin/audit-logs` items 新形 `{id, eventType, action, operatorId, operatorName, operatorRole, taskId, taskDocumentId, entityType, entityId, before, after, result, traceId, ip, createdAt}`（保留 `{items,total,page,pageSize}`）；`/admin/*` 非管理员与指南写 P3 起统一 403 `FORBIDDEN_NOT_GUIDE_ADMIN` | 已确认（BE-Q4 §4.4、§4.6；BE-Q2 #4） |
| 教学（F6，P4） | P4 最小集候选（均 `/teaching/…`）：`GET/POST /teaching/practices`、`POST /teaching/practices/:practiceId/publish`（scope `PRACTICE_PUBLISH`）、`GET /teaching/practices/:practiceId`、`POST/GET /teaching/practices/:practiceId/submissions`、`POST /teaching/submissions/:submissionId/reviews`、`GET /teaching/practices/:practiceId/stats`、`GET /teaching/practices/:practiceId/stats/export?format=CSV\|PDF`；旧 `GET/POST /teaching/practice` P4 下线（410 或 404 P4 定） | 教师练习管理（组卷/标准答案来源与版本/发布下架）、学生作答与差异查看、教师复评双轨、四维统计导出；角色 `teacher`/`student` + `classId` 数据归属；差异度只提示 `blocking:false`；字段与 bizCode P4 冻结 | P4 待细化（BE-Q1(g)） |

- **`GET /tasks` 任务列表**（`data:{items: TaskDTO[]}`，`updated_at DESC`，含全部任务）与 `/tasks/my` 字段见上；前端 T13 按 `taskDocuments[]` 与 `docState` 展示入口，过渡兼容字段仅作旧页临时只读兜底。
- **错误处理约定**（统一信封成功/失败字段见 §4.1；422 `data` 形状见 §4.3）：409 `CONFLICT_PENDING_ITEMS` 展示 `data.blockingItems` 清单并按 `targetKey` 跳转清零；409 `CONFLICT_VERSION_STALE`/`CONFLICT_NEW_VERSION_ARRIVED` 提示刷新重载；422 `VALIDATION_*` 按 `ValidationIssue`/`ValidationReport`/`DiagramCheckReport.failedChecks` 定位；410 `GONE_*` 统一提示“功能已升级，请刷新页面重试”（不向用户暴露旧路径，展示 `traceId`）；403（含 `FORBIDDEN_NOT_MEMBER`/`FORBIDDEN_NOT_ANNOTATOR`/`FORBIDDEN_NOT_ADJUDICATOR`/`FORBIDDEN_INDEPENDENCE`/`FORBIDDEN_NOT_CREATOR`/`FORBIDDEN_CANNOT_EXPORT`/`FORBIDDEN_NOT_GUIDE_ADMIN`）提示无权限并停止重试；401 清 `auth_token` + 派发 `auth:unauthorized`；404 `NOT_FOUND_TASK`/`NOT_FOUND_TASK_DOCUMENT`/`NOT_FOUND_EXPORT`/`NOT_FOUND_SNAPSHOT`/`NOT_FOUND_UNIQUE_SET` 提示资源不存在。

### 4.1 统一信封兼容期策略（P1–P4 收口）

- 新端点/统一信封：成功 `HTTP 200 {code:0, bizCode:'OK', message, data, traceId}`；失败 `code`=HTTP 状态码、`bizCode` 为冻结码、`message/data/traceId`，响应头 `X-Trace-Id` 与 `traceId` 同值（32 位小写 hex）；500 为 `INTERNAL_ERROR` 且必带 `traceId`（BE-Q2 #4、KD-Q1 1.1）。
- 过渡期（BE-Q2 #4）：`auth/users/admin` 等保留路由及 `GET /labels`、`GET /tasks/:taskId/labels`、`/health` 在 P1–P2 仍用旧 `{code,message,data}`（成功 `code:0`；失败 `fail()` 默认 HTTP 200 + `code:1`），**P3 切统一信封**；未知路由/500 自 P2 走 kernel/http（404 复用 `NOT_FOUND_TASK`）；前端 `http.js` 双形态兼容至 P4。
- `api/http.js` 响应拦截（FE-Q1 #6）：
  - 响应体为对象且含 `code`：`code===0`（`bizCode` 为 `'OK'` 或缺省）→ 返回 `data`；非 0 → 抛 `Error(message)` 并挂 `bizCode/data/status/traceId`；不含 `code` 的旧响应原样返回（兼容未迁移旧路由与文件/下载类响应）。
  - 错误分支：HTTP 非 2xx 若响应体是统一信封，取 `message/bizCode/data/traceId`（`status` 取 HTTP 状态）；旧 `utils/response.js` 的“HTTP 200 + 非 0 `code`”同样按非 0 抛错；`401` 保持清 `auth_token` + 派发 `auth:unauthorized` 不变。
  - 消费者兼容：旧页面只读 `e.message`（行为不变）；P2 起新页面使用 `e.bizCode/e.data/e.status/e.traceId`；`response.data` 透传为业务 DTO（下载类接口不拆信封，另按 `content-type`/blob 处理）。
  - mock 的错误信封与真实信封同形：`{code:<HTTP 状态>, bizCode, message, data, traceId(32 hex)}`。

### 4.2 权限与账号数据

- 账号级权限：`assertCanCreateTask/assertCanManageTask` 仅 `users.roles` 含 `creator` 或 `admin`（`taskId` 仅透传，不按 `tasks.created_by` 逐任务校验）；`assertCanExport` 仅 `users.can_export===1` 或 `roles` 含 `creator`（“任务创建者”按角色 `creator` 解释，admin 无 `creator` 且 `can_export=0` 时拒绝导出/管理）；`/auth/me.canExport` 必须同口径下发（`can_export===1 || roles 含 'creator'`），缺失按 `false`；导出入口按 `canExport` 显隐，服务端 403 `FORBIDDEN_CANNOT_EXPORT` 为准；下载仅账号级导出资格可调用，任务成员只读下载不开放（B4；BE-Q4 §4.1）。
- 文书级权限：`canAnnotate/canAdjudicate` 不再由前端本地派生，按 `TaskDocumentItem.myRoles`、`TaskDocumentDetailDTO.myRoles/members` 与服务端 `PermissionService`（`assertCanAdjudicate/assertCanAnnotate/assertTaskMember` → 401/404 `NOT_FOUND_TASK_DOCUMENT`/403 `FORBIDDEN_NOT_MEMBER`/`FORBIDDEN_NOT_ADJUDICATOR`/`FORBIDDEN_NOT_ANNOTATOR`/`FORBIDDEN_INDEPENDENCE`）为准；裁定人曾/正在本文书任 ANNOTATOR → `FORBIDDEN_INDEPENDENCE`（`data.conflictRole:'ANNOTATOR'`）。
- 权限预检失败返回失败 `ServiceResult`（前端按失败信封处理）；`inTx:true` 事务内复检抛 `DomainError`；网络错误不自动重试写请求，仅幂等提交类可按同一 `Idempotency-Key` 重试（5 个提交类 scope：`PROPOSITION_FINALIZE`、`RELATION_VERSION_SUBMIT`、`PROPOSITION_ADJUDICATION`、`RELATION_ADJUDICATION`、`EXPORT`，`Idempotency-Key` 1–64 字符、缺失/超长 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`；同 key 同 hash 重放 `replayed:true` 即使已裁定，异 hash 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；草稿/修订/布局不走幂等）。

### 4.3 字符索引、布局与图示校验（KD-Q2 / BE-Q3）

**charIndex（`frontend/domain/charIndex.js`，原生 ESM 独立实现，不 import `server/`；KD-Q2 2.1 冻结）**

| 函数 | 参数 → 返回 | 说明 |
| --- | --- | --- |
| `utf16Length(str)` | `(string) -> number` | `str.length`（UTF-16 码元数） |
| `sliceByRange(text, range)` | `(string, {start,end}) -> string` | `text.slice(start, end)` |
| `isValidRange(range, textLength)` | `({start,end}, number) -> boolean` | 整数且 `0 <= start < end <= textLength` |
| `rangesOverlap(a, b)` | `({start,end}, {start,end}) -> boolean` | `a.start < b.end && b.start < a.end`；相接不算重叠 |
| `clampRange(range, textLength)` | `({start,end}, number) -> {start,end}` | 钳制到 `[0,textLength]` 且 `start <= end`（容错展示；校验仍走 `isValidRange`） |
| `selectionToOffset(container, selection)` | DOM 适配 | P1 抽取保持现有 `getSelectionRange`（`6423-6443`）DOM 偏移规则，`<p>` 间 `+1` 等既有漂移待真实文书验证后再修 |
| `offsetToRange(start, end, textLength)` | `(number, number, number) -> {start,end}\|null` | 合法返回区间，非法返回 `null` |

- 契约：偏移量为 JS 字符串 UTF-16 码元下标、0 起始闭开区间 `[start,end)`；`sourceText.slice(start,end) === text` 严格按码元相等；禁 `Array.from(...).length`/码点或 SQL `CHAR_LENGTH/SUBSTRING`；代理对按码元计数（`"😀".length === 2`、`"a😀b"` 中 emoji 为 `[1,3)`），边界落在代理对中间由 `slice` 严格相等自然判失败，不新增错误码；两端共享测试向量而非代码（`[0,5)+[5,10)` 不重叠、`slice` 回环、`"😀"`）。
- 前端单测落 `frontend/tests/charIndex.test.mjs`（T3 起随 `npm --prefix frontend test` 执行）；kernel `tests/unit/domain/charRange.test.js` 独立；qa L5 放 `tests/frontend/` 只做 FE↔BE 共享向量对齐/旧数据回归。

**DiagramLayoutDTO（KD-Q2 2.2 冻结）**

```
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
  renderedJson?: object | null,   // 服务端存证 DiagramCheckReport / 摘要
  diagramHash?: string | null     // 64 位小写 hex（无 'sha256:' 前缀）
}
```

- 前端只消费 `layoutJson` 与 `layoutVersion/diagramHash`，不构造外层字段；写布局只传 `{layoutJson:{nodes, edges, canvasW?, canvasH?, zoom?}, layoutVersion?}`。
- 节点 key：命题节点 `key = propCode`（如 `p1`），关系节点 `key = relCode`（如 `r1`，缺省合成 `r{index+1}`）；`x/y` 为画布像素坐标（number，左上原点）；同一 layout 内 `key` 唯一；key 以 `p` 开头计命题节点（ghost 命题节点如 `p6` 也按命题计），以 `r` 开头计关系节点，否则按 `relations[].relCode` 判定，再否则视为命题。
- 边：每条关系的每个端点生成且仅生成一条期望边 `{from: relationKey, to: endpointKey, type: relation.typeCode}`（`relationKey = relCode`，`endpointKey = PROPOSITION ? propCode : 子关系 relCode`，`type ∈ 'S'|'A'|'M'|'J'|'I'`）；`edgeCount = Σ relations[i].endpoints.length`；空关系 `edges:[]`、`nodes` 仅命题节点。
- 缩放：前端在 `[0.25, 4.0]` 内钳制（25%–400%，滚轮/按钮/复位）；服务端布局保存只校验结构（`layoutJson` 必填/对象、`nodes/edges` 数组、节点含 `key`），未单列 zoom 越界 422（见 §7.3 残留）。
- 保存响应：`AnnotationDiagramVO{layoutJson, layoutVersion, diagramHash?, savedAt}`、`WorkbenchDiagramVO{adjudicationId, layoutVersion, diagramHash, savedAt}`；`layoutVersion` 缺省 0/不传首次写 1，之后乐观锁失配 409 `CONFLICT_VERSION_STALE{expected,current,field:'layoutVersion'}`（BE-Q1(e)）。

**DiagramCheckReport 与 `failedChecks`（KD-Q2 2.3 冻结，6 个 check id 取自表 6-8 `:497-506`，前端不改名、不新增）**

- 完整字段（14）：`{consistent, propositionNodeCount, relationNodeCount, edgeCount, layoutPropNodeCount, layoutRelNodeCount, isolated:string[], missingEdges:string[], dangling:string[], roleGraph:{roles:Record<string,'CONCLUSION'|'PREMISE'|'SUB_CONCLUSION'|'UNDETERMINED'>, roots:string[], cycles:string[][]}, checks:{id:string,passed:boolean,skipped?:boolean,detail?:string}[], failedChecks:string[], diagramHash:string, bizCode:string|null}`。
- 6 个冻结 id（固定顺序输出于 `checks[]`）：`BR-56.PROP_NODE_COUNT`（`layoutPropNodeCount !== propositionNodeCount`）、`BR-56.REL_NODE_COUNT`（`layoutRelNodeCount !== relationNodeCount`，空关系须为 0）、`BR-56.EDGE_MATCH`（`edgeCount !== Σ endpoints` 或 `missingEdges/dangling` 非空；`missingEdges/dangling` 为 `"from->to"` 字符串数组）、`BR-56.NO_ISOLATED`（`isolated[]` 非空；空关系声明有效时 skipped）、`BR-87.ROLE_GRAPH`（`roots.length !== 1 || cycles.length > 0`；空关系声明有效时 skipped）、`BR-56.EMPTY_DECLARATION`（`relations.length===0` 且不满足 `declareNoRelation===true && noRelationReason.trim().length >= 10`；关系非空时 skipped）。
- `failedChecks = checks.filter(c => c.passed === false).map(c => c.id)`（保持上表顺序，不含 `skipped`）；`consistent = failedChecks.length === 0`；`checks` 恒为 6 项（不可用项 `{passed:true, skipped:true}`）；`isolated[]` 为命题 key 字符串数组。
- `bizCode` 优先级（冻结）：① 空关系未声明 → `VALIDATION_EMPTY_RELATION_NOT_DECLARED`；② 否则仅 `BR-87.ROLE_GRAPH` 失败 → `VALIDATION_ROLE_GRAPH_INVALID`；③ 否则任一失败 → `VALIDATION_DIAGRAM_INCONSISTENT`；全通过 → `null`。多失败（含 ROLE + 其他）顶层码取③，`failedChecks` 仍列全部失败 id。
- 前端 422 定位（`error.data` 为 `DiagramCheckReport` 时；F4 提交 422，F3 来自 workspace warnings / `DiagramCheckReport` 只提示不阻断）：

| 顶层 `bizCode` / `failedChecks` | 前端提示与定位 |
| --- | --- |
| `VALIDATION_EMPTY_RELATION_NOT_DECLARED`（含 `BR-56.EMPTY_DECLARATION`） | 聚焦“无关系声明”复选框与理由输入框（提示去空白 ≥10 字）；不要求标注图元 |
| `VALIDATION_ROLE_GRAPH_INVALID`（`failedChecks` 恰为 `['BR-87.ROLE_GRAPH']`） | 按 `roleGraph.roots[]`（0/多根）与 `roleGraph.cycles[][]` 高亮对应命题节点/环，提示“角色图需唯一结论根且无环”；用 `roleGraph.roles[propCode]` 展示 结论/前提/子结论/未定 |
| `VALIDATION_DIAGRAM_INCONSISTENT`（其余/混合失败） | 遍历 `failedChecks` 逐项定位：`BR-56.PROP_NODE_COUNT` 高亮 `GraphCanvas` 并显示 `layoutPropNodeCount` vs `propositionNodeCount`（含 ghost 节点）；`BR-56.REL_NODE_COUNT` 定位 `RelationEditor`/关系列表显示关系图元数与 `relationNodeCount`；`BR-56.EDGE_MATCH` 列出 `missingEdges[]`/`dangling[]` 逐条点选定位节点/端点；`BR-56.NO_ISOLATED` 列出 `isolated[]` 命题 key，点击定位该命题并高亮原文与图元；若同时含 `BR-87.ROLE_GRAPH` 一并展示角色图问题 |
| 其他 422（`VALIDATION_OVERLAP`/`OUT_OF_RANGE`/`NOT_VERBATIM`/`RELATION_*` 等） | 不读 `failedChecks`；按 `ValidationIssue` 定位条目/字段 |

- 展示顺序：先按服务端 `bizCode` 显示总提示（`VALIDATION_EMPTY_RELATION_NOT_DECLARED` > `VALIDATION_ROLE_GRAPH_INVALID` > `VALIDATION_DIAGRAM_INCONSISTENT`），再按 `failedChecks` 逐项列出；字段缺失时降级为只显示总提示 + `traceId`，不自行推断；`layout === null` 时服务端按 KD-Q2 2.3 回退计数并跳过布局比对（前端不重复实现）。

**422 `data` 形状（BE-Q3，冻结）**

- 条目/动作/理由/命题区间类：`data = {issues: ValidationIssue[]}`，顶层 `bizCode = issues[0].bizCode`；`ValidationIssue` 基字段 `{bizCode(必填), itemKey?, targetKey?, path?, field?, detail?, minLength?, actualLength?}`；动作类 issue 可附 `action?: string`；`itemKey` = 请求条目的 `targetKey`，`targetKey` = 被判定/引用的候选键（可与 `itemKey` 不同，如 `RESOLVE_RELABEL` 引用的键）。例：TC-UC12-11 理由过短 → `422 VALIDATION_REASON_TOO_SHORT`，`data.issues[0] = {bizCode:'VALIDATION_REASON_TOO_SHORT', itemKey, field:'reason', minLength:10, actualLength:2, detail?}`。
- TC-UC12-16（`AUTO_PASS` 附带 reason）：`422 VALIDATION_ACTION_NOT_ALLOWED`，`data.issues[0] = {bizCode, itemKey, targetKey, field:'reason', detail, action:'AUTO_PASS', reason:'must be empty'}`；`action`/`reason` 为本类稳定输出（非表 6-4b `ValidationIssue` 基字段，qa 以 `tests/GAPS.md` GAP-003 跟踪）；其余动作非法（如 PROPOSITION 条目用 `RESOLVE_RELABEL`）为同族 `{bizCode, itemKey, targetKey, field:'action', action}`（不带 `reason`）；`issues` 只列违规条目，整体回滚、无幂等记录、审计 `RELATION_ADJUDICATION/FAILED`。前端展示按 `bizCode/itemKey/field/detail`，不依赖 `action/reason` 必存在。
- 关系结构类（`RelationValidator.validate(stage:'F4')` 失败）：`data = ValidationReport{ok:false, issues: ValidationIssue[], warnings, normalizedRelations}`（顶层 `bizCode = issues[0].bizCode`）。
- 图示/角色类：`data = DiagramCheckReport`（14 字段，顶层 `bizCode = report.bizCode`，优先级见上）。
- F3（保存阶段）：关系结构问题进 `issues`（J/M 冲突仅 `warnings`），图示/角色/空关系检查降级为 `WorkspaceWarning` 不阻断保存；F4（提交）全部硬阻断。`WorkspaceWarning = {code:'WARN_PENDING_REMAP'|'HINT_GRANULARITY_DIVERGENCE'|..., message}`（表 6-4b）；`granularityHint?: GranularityReport`（`diffPercent/thresholdPercent/exceeded/blocking:false/hintCode:'HINT_GRANULARITY_DIVERGENCE'|null/...`，仅提示、不预选、不阻断、不影响排序；`PENDING_REMAP` 仅 warning 不阻断）；阻断项仅 `PENDING_RELABEL`/`PENDING_TIE`/`PENDING_EXPERT`（`PENDING_EXPERT` 含 `PENDING`/`SUSPENDED` 状态与 `deadlineAt`）。

### 4.4 旧接口 410 清单与启用批次（BE-Q2 / FE-Q1，已裁决）

- **统一 410 响应**：HTTP 410、`{code:410, bizCode:'GONE_*', message, data:{replacementEndpoints:string[]}, traceId}`（`replacementEndpoints` 元素格式 `"METHOD /path"`，模板保留 `:taskId`/`:documentId`）；旧 annotations 路径统一 bizCode **`GONE_USE_VERSIONED_ANNOTATION_API`**（B2 裁决；kernel 需在 `BIZ_CODE_HTTP` 410 组补登记为第 60 码后该批 handler 才能构造合法响应，见 §7.3 跨组待办）。
- **P2 写批（前端清零后通知后端启用）**：

| 旧接口 | bizCode | 替代 | 前端清零任务 |
| --- | --- | --- | --- |
| `PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit` | `GONE_USE_VERSIONED_ANNOTATION_API` | `PUT …/proposition-versions/current`/`finalize`、`PUT …/relation-versions/current`/`submit` | T8 / T10 |
| `POST /tasks/:id/adjudicate` | `GONE_USE_PHASED_ADJUDICATION`（`data.replacementEndpoints` 10 条：命题裁定 4 条 + 关系裁定 6 条） | `…/proposition-adjudication/{workspace,draft,submit,reopen-personal-finalization}`、`…/relation-adjudication/{workspace,draft,submit,proposition-revisions,diagram,expert-referrals}` | T9 / T14（旧裁定页入口退场；关系裁定 T11 在 P3 接入） |
| `PUT /tasks/:id/assignees`、`PUT /tasks/:id/adjudicators`、`POST /tasks/bulk-assign`、`POST /tasks/bulk-adjudicators` | `GONE_TASK_LEVEL_ASSIGNMENT` | `PUT /tasks/:taskId/documents/:documentId/members`（按文书逐份调用） | T13 |
| `POST /labels`、`DELETE /labels/:code` | `GONE_LABELS_MANAGED_BY_GUIDE` | `POST /guides`、`PATCH /guides/:versionId/element-types/:typeId`、`POST /guides/:versionId/disable` | T8 优先（移除标注页内嵌写按钮改只读展示 v1.2 类型）；若未移除顺延 T19（P4），未清零不 410 |

- **P3 读/导出批**：

| 旧接口 | bizCode | 替代 | 前端清零任务 |
| --- | --- | --- | --- |
| `POST /exports`（旧 `positions` 入参） | `GONE_USE_TASK_EXPORT_API` | `POST/GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`；同批移除 `/exports` 静态目录 | T15（与后端新导出端点同批，新端点先可用） |
| `GET /tasks/:id/annotations` | `GONE_USE_VERSIONED_ANNOTATION_API` | `GET …/proposition-versions/current`、`GET …/relation-versions/current`、`GET …/result` | T8 / T16（P1–P2 旧标注页/结果页“我的标注结果”仍需读，不早于 P3） |
| `GET /tasks/:id/final` | 同上 | `GET …/result` | T16（与 T15 同批） |
| `GET /tasks/:id/review` | 同上 | 并排用 workspace `columns`（新路径 `GET …/review` 保留只读，前端不调用） | T8 / T9（清零后，不早于清零） |
| `GET/POST /teaching/practice` | P4 教学上线时定为 410 或 404（不套用现有 4 个 `GONE_*`） | P4 `teaching/*` 最小集 | T18（当前前端未调用，无阻塞） |

- **不 410 / 保留项**：`GET /labels`、`GET /tasks/:taskId/labels`、`PUT /tasks/:taskId`（新语义）、`POST /tasks`（仅入参收紧）、`POST /tasks/:taskId/reset`（新语义）、`POST /documents/parse`、`POST /documents/extract-reason`、`/auth/*`、`/users*`、`/admin/*`（含 `PUT /admin/users/:id/can-export`）。
- **前端清零验收证据**（每批交付前执行，结果写入交付说明）：
  ```bash
  grep -rnE 'tasks/\$\{[^}]+\}/(annotations|adjudicate|assignees|adjudicators|final|review)|tasks/bulk-(assign|adjudicators)|/exports|/labels' frontend/index.html frontend/views frontend/api
  ```
  人工筛除新路径与保留项（`…/proposition-versions/…`、`…/relation-versions/…`、`…/proposition-adjudication/…`、`…/relation-adjudication/…`、`…/result`、`/tasks/:taskId/exports`、`/exports/:exportId/download`、`GET /labels`、`GET /tasks/:taskId/labels`）；同时删除 `frontend/api/*.js` 中对应旧方法（`getAnnotations/saveAnnotations/submitAnnotations/getFinalAnnotations/getReview/adjudicate/updateAssignees/updateAdjudicators/bulkAssign/bulkAdjudicators/exportPrepare/addLabel/deleteLabel`），防止页面遗漏调用；由 backend 依据前端交付说明的 grep 结果 + 联调确认启用对应 410。

### 4.5 `?mock=1` 开关策略（FE-Q1 #5）

- **默认关闭**：未显式开启时 `http.js` 不进入 mock 分支、对旧页面零影响。
- **开启/关闭**：开启 `?mock=1`（如 `http://localhost:3000/?mock=1`）或 `localStorage.setItem('laas_mock','1')` 后刷新；关闭 `?mock=0` 或 `localStorage.removeItem('laas_mock')` 后刷新；URL 参数优先于 localStorage。
- **范围**：仅拦截被后端阻塞的流程——命题定版（`finalize`）、命题裁定、关系裁定（workspace/draft/submit/修订/专家/布局）、任务级导出、教学；其余请求直通真实后端。**不拦截 `/auth/*`、`/auth/me` 与保留接口**；mock 不是离线模式，`?mock=1` 用例仍需可登录后端与测试库种子。
- **标记与纪律**：开启时页面顶部固定条提示“MOCK 模式（仅联调/演示）”，可加 `data-testid="mock-banner"`；不写死进 `index.html` 默认逻辑；接口冻结后逐项收窄 mock 覆盖，契约变更时同步更新 mock 与单测；演示/联调可记录 mock 结果，但**不得作为后端验收证据**，qa 报告须区分“真实接口”与“mock”。

## 5. 分期实施计划

### P1 抽 `api/`、`domain/charIndex`、测试底座与 ESM 入口（保持现有页面行为不变）

1. 新建 `api/http.js`：迁移 `4257-4316`（`API_BASE`、`resolveDownloadUrl`、axios 实例与拦截器）；保留 `auth_token` 键与 `auth:unauthorized` 事件名；按 §4.1 实现双形态解包与错误挂载（`bizCode/data/status/traceId` + 保留 `message`）；新增 `newIdempotencyKey()`（≤64 字符）与 `withIdempotency` 占位（暂不启用新接口）。
2. 新建 `api/*.js`：按 `4321-4379` 现有方法迁移到按域模块并汇总导出；`index.html` 改为引用同一实现（行为、返回值一致）；新增 `api/mock/` 注册位（默认关闭）。
3. 新建 `domain/charIndex.js`：按 §4.3 冻结签名实现（`sliceByRange(text, range)` 等 7 个函数），包装 `showExtraction`（`5397-5409`）、`getSelectionRange`（`6423-6443`）、`doSourceSearch`（`6400`）三处偏移换算；保持现有 DOM 偏移规则不变（`<p>` 间 `+1` 漂移待真实文书验证后再修）。
4. ESM 入口（B2 已裁决）：`index.html` 内联脚本改原生 `<script type="module">`，`import` 上述模块（Vue 3 / axios 仍走 CDN global；零构建），修正模块延迟执行带来的挂载时序；必要时建 `frontend/main.js`。
5. mock 适配器：按 §4.5 建 `api/mock/*.js`（统一信封 + 表 6-4b/已冻结 DTO），覆盖命题定版、命题裁定、关系裁定、导出、教学；开启时页面顶部渲染 `mock-banner`。
6. 工程与测试底座（FE-Q2/QA-Q4）：`frontend/package.json`（`name: laas-frontend`、`private:true`、`type:module`、`scripts.test: "node --test tests/*.test.mjs"`（实际值；原因见 §3 文件表与 §6 自动检查）、`scripts.check: "node scripts/check.mjs"`；P1–P3 零依赖、无需 `npm install`）；`frontend/tests/{http,api,charIndex,mock}.test.mjs`；`frontend/scripts/check.mjs` 对 `frontend/api|domain|components|stores|views|scripts` 与 `frontend/main.js` 逐文件 `node --check`；P4 追加 `build`/`preview`/`devDependencies.vite` 与 `package-lock.json`。旧数据回归：`frontend/tests/charIndex-regression.test.mjs` 读取 db 已交付的 `database/fixtures/legacy-docs.sample.json`（字段名 `propositions[].startIndex/endIndex`、`relations[].endpoints[]`、`_meta.knownDrift` 与每文书 `knownDrift`；纯 Node 读 JSON、不连库、不写 SQL），断言 `utf16Length===textLengthUtf16`、理由区间与原样空白切片、每条旧命题 `slice(startIndex,endIndex)===text`、命题两两不重叠、关系端点（含嵌套 RELATION）与 `dedupKey` 可解析；**P1 落地结果：8 项断言全通过、0 切片漂移**；仍需真机验证的 DOM 渲染偏移与 P3 只读查阅缺口用 `test.todo` 登记，不用 skip 充通过。
7. 验证：手测现有主流程（登录→创建任务→标注→保存/提交→裁定→导出→结果查阅）页面与改动前一致；仓库根执行 `npm --prefix frontend test`、`npm --prefix frontend run check` 通过；P1 交付说明写入执行过的 §6 条目与结果。

### P2 四阶段标注/命题裁定工作台、多文书与文书级成员（对应后端 P2）

1. 新增 `views/`：命题标注、关系标注、命题裁定；`components/`：`SourcePane`、`PropositionList`、`RelationEditor`、`GraphCanvas`、`VersionCompare`、`ErrorBanner`/`EmptyState`/`Dialog`；`stores/`：`auth`、`task`、`annotation`、`adjudication`、`notify`。关系裁定视图在 P3 新增（见 P3 第 3 条）。
2. 切新接口：`proposition-versions/current`+`finalize`（`Idempotency-Key`）、`proposition-adjudication/workspace|draft|submit|reopen-personal-finalization`、`relation-versions/current`+`submit`（`Idempotency-Key`）；`replayed:true` 按成功展示；422 按 §4.3 定位（`issues`/`failedChecks`），409 按 §4 顶部错误约定展示。按 §4.4 清零旧写调用 `PUT /tasks/:id/annotations`、`POST …/annotations/submit`、`POST /tasks/:id/adjudicate`；`GET /tasks/:id/annotations` 读路径仍保留（归 P3 读批）；旧裁定页入口随 T9 退场。
3. 图示：以 `renderGraph`（`6619-6941`）为蓝本抽为 `GraphCanvas`，缩放 25%–400%（`0.25`–`4.0`），布局按 `DiagramLayoutDTO`（§4.3）保存到 `PUT /tasks/:taskId/documents/:documentId/annotation-diagram`（带 `layoutVersion` 乐观锁；响应 `AnnotationDiagramVO`）；图元语义统一（矩形=命题、●=S、○=A、+圆=J/M、框内/=I，BR-40）；点击图元定位原文、点击命题高亮图元（BR-41）；图元数≠命题数仅提示（F3），硬校验以服务端 422 为准并定位 6 个 `failedChecks`。
4. 多文书/文书级成员/数据池（F2 冻结，BE-Q1(a)(b)(i)）：创建任务（`POST /tasks` 仅容器 + `GET /documents` 数据池选文书 + `PUT …/members` 文书级成员/角色）、我的任务按 `GET /tasks/my` 的 `taskDocuments[]` 与 `docState` 展示入口、`GET /tasks/:taskId/documents/:documentId` 取文书详情；旧单文书任务兼容打开；清理 4 个任务级分配旧调用（`updateAssignees/updateAdjudicators/bulkAssign/bulkAdjudicators`），旧批量 `{tasks:[...]}` 与 `sourceText` 入参随 T13 退场；旧 `PUT /tasks/:id` 重命名语义废止（标题在 `POST /documents` 定名）。
5. 标签只读与切割比对移除（T8）：移除标注页内嵌标签启用/删除按钮（`6594/6609`），只读展示 v1.2 已发布类型（过渡 `GET /labels` 或 `GET /tasks/:taskId/labels`，T19 切 `GET /guides/:versionId`）；删除 `getReview` 双人切割比对请求与“阶段一明细”UI；旧 `POST/DELETE /labels` 清零后 P2 批可启用 410。
6. 旧界面降级保留：指南管理、用户管理、审计日志、导出页沿用现有实现保证可运行；与 `backend-modules` 对齐 §4.4 分批 410 顺序（P2 写批在对应前端页面切换确认后启用，P3 读/导出批保留旧 handler 至 P3）。
7. P2 联调退场（T14）：与后端 P2 上线同窗删除旧标注/裁定提交调用与旧方法，工作台入口按文书阶段分流；`grep` 验收证据写入交付说明；旧 410 不触发。

### P3 关系裁定、导出、只读查阅、权限与校验体验（对应后端 P3）

1. 导出页改调 `POST/GET /tasks/:taskId/exports` 与 `GET /exports/:exportId/download`；格式 JSON/EXCEL/SVG/PNG/JPG；移除 `positions` 上传与本地布局覆盖（`7132-7139`）；展示导出记录与指南版本 `v1.2`；按 `/auth/me.canExport`（缺失按 `false`）显隐入口；无权限 403 `FORBIDDEN_CANNOT_EXPORT` 展示；清零旧 `POST /exports` 后 P3 批启用 410 `GONE_USE_TASK_EXPORT_API`。
2. 结果查阅页调 `GET /tasks/:taskId/documents/:documentId/result`，只读复用 `GraphCanvas`；无任何编辑/提交入口（BR-66）；布局缺失时用确定性布局并提示“无存证布局”，不读 localStorage `positions`；查阅由服务端写 `RESULT_VIEW`；清零旧 `GET /tasks/:id/final` 与旧结果页 `GET /tasks/:id/annotations` 调用（P3 读批启用 410）。
3. 新增关系裁定视图并接入 `relation-adjudication/*`（workspace/draft/submit）：`blockingItems`（`kind:'PENDING_RELABEL'|'PENDING_TIE'|'PENDING_EXPERT'`、`targetKey`、`relationIds`、`status`/`deadlineAt`/`reason`）清单与清零动作（`RESOLVE_RELABEL`/`REJECT`）、空关系声明（`declareNoRelation` + 理由去空白≥10 字，BR-56）、专家裁决登记/回填/撤回、`granularityHint` 提示（只提示不预选）、`PENDING_REMAP` 仅作 warning；提交成功回显 `replayed`。
4. 修订唯一命题集面板（`proposition-revisions`）：新建/删除/合并/改边界/改类型（`kind` 五值，`changeReason≥10 字`，`baseRevisionNo`），展示 `pending` 与受影响关系；工作台布局 `PUT …/relation-adjudication/diagram`（`WorkbenchDiagramVO`）。
5. 错误与权限提示统一（T17）：403（含 `FORBIDDEN_INDEPENDENCE`/`FORBIDDEN_CANNOT_EXPORT`/`FORBIDDEN_NOT_GUIDE_ADMIN`/`FORBIDDEN_NOT_MEMBER`/`FORBIDDEN_NOT_ADJUDICATOR`/`FORBIDDEN_NOT_ANNOTATOR`/`FORBIDDEN_NOT_CREATOR`）、404、409（含 `CONFLICT_PENDING_ITEMS`→`blockingItems`、`CONFLICT_VERSION_STALE`/`CONFLICT_NEW_VERSION_ARRIVED`→刷新重载）、410（“功能已升级，请刷新页面重试”）、422（§4.3 定位）分别呈现；入口隐藏仅是体验，服务端为准（§6.8.1）。错误提示元素附 `data-biz-code`、`data-trace-id` 便于排查。

### P4 教学、其余页面拆分与 Vite 构建（对应后端 P4）

1. 教学系统：按 BE-Q1(g) P4 最小集（`/teaching/practices…`，字段/bizCode P4 冻结）实现教师练习管理（组卷、标准答案来源与版本、截止/重做次数、发布/下架）、学生练习列表/作答/差异查看（不判对错）、教师复评（机器差异与人工结论双轨）与统计导出（CSV/PDF）；角色 `teacher`/`student` 与生产四角色隔离，学生端不展示生产入口（D-11/D-12；BR-69/77）；旧 `GET/POST /teaching/practice` P4 下线；删除“70%/30%”文案。
2. 拆分其余页面：登录/系统选择（修正登录页“免密/任意密码”文案为初始账号密码登录、密码必填）、指南管理（`GET /guides`、`GET /guides/:versionId` + 写 `POST /guides…`/`PATCH …/element-types/:typeId`/`POST …/disable`，替代 `addLabel/deleteLabel` `4342-4343`、`6594-6609`；清零 `POST/DELETE /labels` 若 P2 未清零）、创建任务/我的任务终态、用户管理（`PUT /admin/users/:id/can-export`、审计日志新 items 形状与 `FORBIDDEN_NOT_GUIDE_ADMIN`）、审计日志。
3. Vite 工程化（T20）：`frontend/package.json` 追加 `"build":"vite build"`、`"preview":"vite preview"`、`devDependencies.vite` 并提交 `frontend/package-lock.json`（供 `npm ci`）；新增 `frontend/vite.config.js`、`frontend/main.js`；产物 `frontend/dist` 与 `server/app.js:40` 静态目录约定由 team-lead 协调（前端不改 `server/`）；构建产物保持同一 API 契约、`API_BASE=''` 同域部署。
4. 全量回归与验收（T21）：四类角色 + 教学角色、全部错误分支、图示验收点（§6 逐项打勾），并在 §6 末尾附归档小节。

## 6. 验收标准

- **手测路径**（每阶段结束执行；唯一来源为本节，引用写法按 DOC-Q2：“步骤见 `docs/specs/frontend-dev.md` §6；执行结果以 qa-verify 报告与前端提交说明为准”，不得写成已通过）：
  - P1：`npm start` → `http://localhost:3000/` 登录 → 创建任务/文书 → 标注 → 保存/提交 → 裁定 → 导出 → 结果查阅，全部与改动前一致，浏览器控制台无新报错；`?mock=1` 默认关闭时页面零影响、显式开启时出现 `mock-banner`。
  - P2：命题框选→命题草稿（`baseVersion`）→定版（`Idempotency-Key`）→（第二标注人）→命题裁定并提交→唯一命题集→关系标注（含嵌套端点）→关系提交→文书态流转为待关系裁定；单版本也可走通；迟到提交收到 409 并展示原因；布局保存/重开一致；标注页标签只读展示 `v1.2`/`SM-C` 类型、无内嵌启用/删除按钮；多文书任务按 `taskDocuments[]` 与 `docState` 展示（T13）；旧写接口清零 grep 通过后 P2 写批 410 不误伤保留页。
  - P3：关系裁定工作台草稿→（阻断项清零）→提交→文书态流转为已裁定（单版本也可走通，`PENDING_RELABEL`/`PENDING_TIE`/`PENDING_EXPERT` 未清零时提交被 409 拦截并列出 `blockingItems`）；修订唯一命题集（`changeReason≥10`）与专家登记/回填/撤回可走通；无导出权账号看不到导出入口且直接请求被 403 `FORBIDDEN_CANNOT_EXPORT`；未全部裁定导出提示 409；重复导出复用快照并新增记录；只读查阅无编辑入口；旧读路径与旧 `POST /exports` 清零后 P3 批 410 不触发旧报错。
  - P4：教师发布练习→学生提交→生成差异（不判对错）→教师复评→统计导出（CSV/PDF）闭环；登录页无“免密/任意密码”文案；独立指南管理页可用；`npm --prefix frontend run build` 成功且 `frontend/dist` 可部署；全量回归手测清单逐项打勾并写入交付说明。
- **字符索引验证点**：
  1. 框选原文片段保存后 `source.slice(start, end) === text`（UTF-16 `[start,end)`），含 emoji/生僻字（代理对）文本时长度与后端 `textLengthUtf16`、`/documents/parse` 返回一致；`"😀".length === 2`、`"a😀b"` 中 emoji 为 `[1,3)`。
  2. 相邻区间 `[a,b)` 与 `[b,c)` 允许；重叠、空区间、越出裁判理由区间（`start < reasonStart` 或 `end > reasonEnd`）、`end = reasonStart`、`end = reasonEnd + 1` 被拒绝并定位到具体命题（BR-21/23；越界 422 `data.issues` 含 `bizCode`/区间相关字段按 §4.3）。
  3. 旧标注数据（`start/end` 已存）在标注页/结果页高亮位置正确（回归 `loadFinalAnnotations` 5743、`loadAnnotations` 5760、`normalizeDiffText` 5788 相关逻辑）；用 db 已交付的 `database/fixtures/legacy-docs.sample.json` 做纯 Node 回归（`frontend/tests/charIndex-regression.test.mjs`，已接入并通过、0 切片漂移）；浏览器侧高亮位置仍按本条手测，DOM 渲染偏移以 `test.todo` 登记并在交付说明注明。
  4. 全文检索（`doSourceSearch` 6400）与图示定位使用同一偏移换算，无 ±1 漂移；手工在旧页面核对高亮位置。
- **图示交互验证点**：
  1. 图元语义固定（矩形命题、●S、○A、+圆 J/M、框内/ I）；关系节点可作端点且嵌套呈两层（UC-08/UC-09 验收标准）；节点 key = `propCode`/`relCode`（缺省 `r{index+1}`）。
  2. 缩放范围 25%–400%（`0.25`–`4.0`）、滚轮/按钮/复位可用；平移与节点拖拽后布局回写（`PUT …/annotation-diagram` 或 `PUT …/relation-adjudication/diagram`），刷新重开保持一致（BR-43）；`layoutVersion` 失配 409 提示刷新重载。
  3. 点击图元定位到对应命题与原文位置，点击命题高亮图元（BR-41）。
  4. 图元数≠命题数仅作提示（F3）；F4 提交被 422 `VALIDATION_DIAGRAM_INCONSISTENT` / `VALIDATION_ROLE_GRAPH_INVALID` / `VALIDATION_EMPTY_RELATION_NOT_DECLARED` 拦截时，页面按 §4.3 表定位 6 个 `failedChecks`（`BR-56.PROP_NODE_COUNT`/`BR-56.REL_NODE_COUNT`/`BR-56.EDGE_MATCH`/`BR-56.NO_ISOLATED`/`BR-87.ROLE_GRAPH`/`BR-56.EMPTY_DECLARATION`）并展示 `traceId`。
  5. 只读/无编辑权者不可拖拽布局、不可保存（UC-09 非功能需求）。
- **视觉与角色权限**：
  - 四类生产角色（admin/creator/annotator/adjudicator）与教学角色（teacher/student）：导航入口与 `allowedViews` 一致；越权由服务端 403 兜底并展示明确提示；导出入口按 `/auth/me.canExport`（账号级：`can_export===1 || roles 含 'creator'`）显隐。
  - 裁定工作台不出现“当前用户同时为本文书标注者”的可用入口；独立性冲突时展示服务端 `FORBIDDEN_INDEPENDENCE`。
  - 三栏工作台列宽可调（保留 `startResize`）、空态/错误态/只读态齐全；打印样式不破坏工作台关键内容；P2 新工作台统一 `data-testid`。
- **自动检查与测试分工（FE-Q2 / QA-Q4）**：
  - **前端自有**（frontend-dev 维护）：`frontend/package.json`、`frontend/package-lock.json`（P4）、`frontend/tests/*.test.mjs`、`frontend/scripts/check.mjs`、P4 `frontend/vite.config.js`/`frontend/main.js`。P1–P3 零依赖、无需 `npm install`：仓库根执行 `npm --prefix frontend test`（= `node --test tests/*.test.mjs`；P1 实测的 Node 24 + Windows 下 `node --test tests/` 目录参数不可用，故取 glob 形式，POSIX sh 会自动展开、Node ≥21 亦可自扩展；若 qa CI 用 Node 20 且无 shell 展开，需改为 `node --test tests/`）、`npm --prefix frontend run check`（逐文件 `node --check`）。单测文件 `http.test.mjs`、`api.test.mjs`、`charIndex.test.mjs`、`mock.test.mjs`、`charIndex-regression.test.mjs`（随 T1–T5 增加）；charIndex 覆盖 UTF-16 长度、代理对/emoji、空区间、负区间、越界、相接/重叠/包含、DOM 选区↔偏移纯函数。
  - **qa 自有**：根 `tests/`（含 `tests/frontend/` L5、`tests/GAPS.md`）、`.github/workflows/ci.yml`、ESLint/dependency-cruiser；`tests/frontend/` 只做 FE↔BE 共享向量对齐/迁移旧数据黑盒回归，不复制前端单测、不另立第二套语义；前端不写根 `tests/`，qa 不写 `frontend/tests/`，前端单测不依赖数据库/`mysql2`/`supertest`。
  - **CI**：`frontend` 独立 job（不连 MySQL、P1–P3 无需 install）：`actions/setup-node`（建议与 qa CI 统一 Node 20/24；`node --test <dir>` 需 ≥18.13）→ `npm --prefix frontend test` → `npm --prefix frontend run check`；P4 起加 `npm --prefix frontend ci` 与 `npm --prefix frontend run build`（需 `frontend/package-lock.json`）。后端/测试库 job 归 qa（测试库 `argument_annotator_v2_test`），互不修改对方目录。
  - **P4 起**：`vite build` 无错误；每次交付在说明中列出执行的 §6 条目与结果、旧调用清零 grep 结果及实际 `data-testid` 清单。
- **`data-testid` 命名约定（FE-Q2 + QA-Q4 并集，P2 新视图必加，旧页按需补）**：
  - 格式 kebab-case，区域前缀固定：`login-*`、`nav-<view>`、`task-*`、`prop-*`、`rel-*`、`adj-*`（命题裁定）、`reladj-*`（关系裁定）、`graph-*`、`export-*`、`result-*`、`teach-*`、`dialog-*`、`error-banner`、`empty-state`、`toast`、`mock-banner`。
  - qa 固定关键值（冻结）：`login-username`、`login-password`、`login-submit`、`login-register-toggle`、`login-error`；`adj-workspace`、`adj-columns`、`adj-blocking-list`、`adj-warning-list`、`adj-draft-save`、`adj-submit`、`adj-doc-state`、`adj-readonly-banner`、`adj-error-banner`（附 `data-biz-code`、`data-trace-id`）；`export-create`、`export-list`；`result-view`；`graph-canvas`、`graph-zoom-in`、`graph-zoom-out`、`graph-zoom-reset`；`prop-pane`、`prop-list`、`prop-finalize`；`rel-pane`、`rel-submit`、`rel-no-relation`、`rel-no-relation-reason`；`mock-banner`。
  - 列表项用重复 testid（如 `adj-item`）+ 稳定属性 `data-target-key="A|p3|r1"`、`data-action`（不把 `|` 写进 testid）；422 定位项 `adj-failed-check` + `data-check-code="BR-56.NO_ISOLATED"`；其他动态项可用业务 id 后缀（`task-row-<taskDocumentId>`、`prop-item-<propCode>`、`rel-item-<relCode>`、`graph-node-<key>`）；值稳定，不随文案/样式类变化。
  - 覆盖节奏：P2（T8–T10）命题/关系标注与命题裁定工作台；P3（T11/T12/T15/T16）关系裁定、导出、结果只读；P4（T18）教学；旧页（P1–P2 保留区）在 T6 前按 qa 点名关键入口补加（登录、创建任务提交、提交标注、保存裁定、导出按钮）。每阶段交付说明给出实际 testid 清单，变更提前通知 qa。
  - P1 实际已加（旧页保留区，均加在 `frontend/index.html`）：`login-username`、`login-password`、`login-error`、`login-submit`、`login-register-toggle`、`login-register-submit`、`login-register-error`、`login-login-toggle`、`task-create-submit`（“创建并分配任务”）、`prop-submit`（旧标注页“提交标注/导出裁定结果”按钮位，`v-if="!isResultView"`）、`adj-save`（旧裁定页“保存裁定结果”）、`export-submit`（导出页“生成并下载”）、`mock-banner`（顶部 MOCK 提示条，仅 `?mock=1`/`localStorage.laas_mock=1` 显示）。新工作台（P2 起）改用 `prop-finalize`/`adj-submit`/`export-create` 等冻结值，不与上列旧页值重名；上述旧页值随 T8/T9/T14/T15 退场。
  - **P2 实际已加（新工作台；`prop-submit`/`adj-save` 已随 T8/T9 退场，`task-create-submit` 迁移到 `views/CreateTask.js`）**：
    - `views/PropositionAnnotate.js`：`prop-pane`、`prop-readonly-banner`、`prop-status`、`prop-base-version`、`prop-save-draft`、`prop-finalize`、`prop-layout-save`、`prop-error-banner`、`prop-local-issues`、`prop-layout-hints`、`prop-add`；子组件：`prop-source`、`source-search-input`、`source-search-count`、`prop-list`、`prop-item-<propCode>`、`prop-remove-<propCode>`、`prop-type-primary`、`prop-type-secondary`、`graph-canvas`、`graph-zoom-in/out/reset`、`graph-zoom-value`、`graph-node-<key>`、`empty-state`、`error-banner`。
    - `views/RelationAnnotate.js`：`rel-pane`、`rel-readonly-banner`、`rel-status`、`rel-save-draft`、`rel-submit`、`rel-layout-save`、`rel-error-banner`、`rel-submit-result`、`rel-local-issues`、`rel-hints`、`rel-no-relation`、`rel-no-relation-reason`；`RelationEditor`：`rel-list`、`rel-item-<relCode>`、`rel-remove-<relCode>`、`rel-endpoint-<key>`、`rel-type`、`rel-connect`。
    - `views/PropositionAdjudicate.js`：`adj-workspace`、`adj-doc-state`、`adj-draft-save`、`adj-submit`、`adj-readonly-banner`、`adj-error-banner`（含 `data-biz-code`/`data-trace-id`）、`adj-blocking-list`、`adj-warning-list`、`adj-granularity-hint`、`adj-item`（+ `data-target-key`/`data-action`/`data-kind`）、`adj-failed-check`（+ `data-check-code`，来自 `ErrorBanner`）、`adj-reopen-annotator`/`adj-reopen-reason`/`adj-reopen-submit`、`adj-result`；`VersionCompare`：`adj-columns`、`adj-column-<annotatorId>`。
    - `views/CreateTask.js`：`task-create`、`task-create-error-banner`、`task-name`、`task-guideline`、`task-expert-enabled`、`task-expert-days`、`task-doc-<documentId>`、`task-import-name`、`task-import-casetype`、`task-import-text`、`task-import-submit`、`task-create-submit`、`task-member-row-<taskDocumentId>`、`task-reason-start`、`task-reason-end`、`task-reason-save`、`task-submit`；`MemberEditor`：`member-editor`、`member-annotator-<userId>`、`member-adjudicator`、`member-save`。
    - `views/TaskManage.js`：`task-manage`、`task-manage-row-<taskId>`、`task-manage-doc-<taskDocumentId>`、`task-manage-submit-<taskId>`、`task-manage-reset-<taskId>`、`task-manage-terminate-<taskId>`、`dialog`/`dialog-confirm`/`dialog-cancel`。
    - `views/MyTasks.js`：`my-tasks`、`task-row-<taskDocumentId>`（+ `data-task-id`/`data-document-id`/`data-doc-state`）、`task-row-entry-<taskDocumentId>`、`my-tasks-error-banner`。
    - `ErrorBanner`：`error-banner`（默认）、`error-reload`、`error-dismiss`，并附 `data-biz-code`、`data-trace-id`。
  - **P3 实际已加（T15/T16/T17/T19）**：
    - `views/RelationAdjudicate.js`：`reladj-workspace`、`reladj-doc-state`、`reladj-draft-save`、`reladj-submit`、`reladj-layout-save`、`reladj-readonly-banner`、`reladj-error-banner`、`reladj-error-blockers`、`reladj-blocking-list`、`reladj-blocking-item`（+ `data-target-key`/`data-kind`）、`reladj-clear-resolve`、`reladj-clear-reject`、`reladj-warning-list`、`reladj-granularity-hint`、`reladj-item`（+ `data-target-key`/`data-action`）、`reladj-no-relation`、`reladj-no-relation-reason`、`reladj-resolve-panel`、`reladj-resolve-target`、`reladj-resolve-relation-id`、`reladj-resolve-type`、`reladj-resolve-props`、`reladj-resolve-children`、`reladj-resolve-reason`、`reladj-resolve-apply`、`reladj-expert-panel`、`reladj-expert-op`、`reladj-expert-target`/`-dispute`/`-question`/`-referral-id`/`-conclusion`/`-attachment`/`-submit`/`-result`、`reladj-graph`、`reladj-result`；并排容器仍为 `adj-columns`/`adj-column-<annotatorId>`/`adj-item`（关系条目附 `data-kind="relation"`、`data-type-code`）。
    - `components/RevisionPanel.js`：`revision-panel`、`revision-kind`、`revision-target`、`revision-targets`、`revision-text`/`-start`/`-end`、`revision-primary-type`/`-secondary-type`、`revision-new-text`/`-start`/`-end`/`-primary-type`/`-secondary-type`、`revision-reason`、`revision-submit`、`revision-result`、`revision-pending`。
    - `views/Export.js`：`export-pane`、`export-no-permission`、`export-error-banner`、`export-task-select`、`export-task-doc-summary`、`export-format-JSON|EXCEL|SVG|PNG|JPG`（+ `data-format`）、`export-filename`、`export-guideline-version`、`export-create`、`export-result`、`export-list`、`export-list-count`、`export-item-<exportId>`（+ `data-export-id`/`data-format`）、`export-download-<exportId>`；旧 `export-submit` 随 T15 退场。
    - `views/ResultView.js`：`result-view`、`result-error-banner`、`result-doc-state`、`result-guideline-version`、`result-diagram-hash`（+ `data-hash`）、`result-snapshot-hash`（+ `data-hash`）、`result-layout-missing`、`result-source`、`result-props`、`result-prop-<propCode>`、`result-rels`、`result-rel-<relCode>`、`result-empty-declaration`、`result-graph`；复用 `SourcePane`（`prop-source`/`source-search-*`）与 `GraphCanvas`（`graph-canvas`/`graph-zoom-*`/`graph-node-<key>`）。
    - `views/GuideManage.js`：`guide-manage`、`guide-error-banner`、`guide-status-filter`、`guide-refresh`、`guide-list`、`guide-item-<versionId>`（+ `data-status`）、`guide-detail`、`guide-publish`、`guide-disable`、`guide-element-list`、`guide-element-<typeId>`（+ `data-code`/`data-level`）、`guide-element-save-<typeId>`、`guide-element-new-code`/`-name`/`-level`/`-parent`/`-submit`、`guide-import-filename`/`-hash`/`-version`/`-notes`/`-submit`。
    - `index.html` 旧页补加：`admin-error-banner`、`admin-user-row-<userId>`、`admin-user-export-flag-<userId>`、`admin-user-export-grant-<userId>`、`admin-user-export-revoke-<userId>`、`audit-error-banner`、`audit-table`、`audit-row-<id>`（+ `data-event-type`/`data-result`）；登录页 `login-error` 增 `data-biz-code`/`data-trace-id`（初始账号密码登录，无“免密/任意密码”文案）。
- **交付与手测清单归档**：每里程碑前端交付说明列出改动视图/模块、接口状态、执行的 §6 条目与结果（通过/未通过/未执行）、未完成项、旧调用清零 grep 结果；T21 全量回归逐项打勾写入交付说明并在本节末尾附归档小节（不新建文件）。若实际界面/入口与本节不一致，frontend-dev 同一交付窗口更新 spec §3–§6。

### 6.1 归档清单（T21 填写）

- 待 T21 全量回归后逐项打勾归档（P1–P4 手测条目、自动检查命令与结果、`data-testid` 实际清单）。

## 7. 风险、依赖与已裁决事项

### 7.1 已裁决事项（2026-12-28，替代原“待确认/建议默认口径”）

| # | 事项 | 最终裁决（2026-12-28） | 依据 |
| --- | --- | --- | --- |
| B1 | 未冻结接口与 `/review` | backend BE-Q1 冻结清单：任务 CRUD/提交/终止/重置、`PUT /tasks/:taskId/documents/:documentId/members`、guide 读写、documents/parse/extract-reason/`PUT …/reason`、布局保存 `PUT /tasks/:taskId/documents/:documentId/annotation-diagram`、并排 `GET /tasks/:taskId/documents/:documentId/review` 保留只读（前端并排数据用 workspace `columns`、不调用）、`/auth/me` 与任务列表 `taskDocuments[]`、教学最小集；旧接口分批 410 见 BE-Q2 | BE-Q1、BE-Q2、FE-Q1、FE-Q3 |
| B2 | 模块化路线 | P1–P3 原生 ESM（`index.html` 唯一入口，CDN Vue 3 + axios global，零构建）；P4 切 Vite 产物 `frontend/dist`，托管由 team-lead 协调后端调整 | B2 口径；FE-Q1 背景 |
| B3 | `/auth/me` 与任务列表结构 | `/auth/me` 返回 `{id, username, displayName, email, phone, organization, roles:string[], teachingRole, canExport}`，`canExport = can_export===1 \|\| roles 含 'creator'`（账号级）；`GET /tasks`/`GET /tasks/my`（`/my-tasks` 别名）返回 `{items: TaskDTO[]}` 含 `taskDocuments[]`（`TaskDocumentItem`，`myRoles[]`；`/my-tasks` 仅留有角色文书）；过渡兼容旧字段 P2–P3 临时保留、不进新契约断言 | BE-Q1(h)(i) |
| B4 | 多文书与旧“任务=文书”页面 | F2 接口已冻结（BE-Q1(a)(b)(i)）：`POST /tasks` 仅容器 + 数据池 `GET /documents` + 文书成员 `PUT …/members`；旧创建/我的任务单文书形态保留到 T13 切换（双轨）；T13 后旧任务级分配旧调用清零，P2 批 410 同步启用 | BE-Q1、BE-Q2、FE-Q1 |
| B5 | 旧 localStorage 草稿 | 不迁移草稿内容；仅保留 `auth_token` 与 UI 偏好（列宽/折叠）；新工作台改用服务端草稿 + 版本（`baseVersion`）；首次进入可提示“已改用服务器草稿”；旧草稿不再读取 | 已接受 B5；FE-Q5 |
| F1 | `/review` 与布局保存 | `PUT /tasks/:taskId/documents/:documentId/annotation-diagram` 已冻结（阶段 owner/`layoutVersion`/错误码见 BE-Q1(e)）；新 `GET …/review` 保留只读但前端不调用；旧 `/review` 归 P3 读批 410 | BE-Q1(e)(f)；FE-Q1 |
| F2 | 410 分批与旧 annotations bizCode | P2 写批（`PUT …/annotations`、`POST …/annotations/submit`、`POST …/adjudicate`、4 个任务级分配、`POST/DELETE /labels` 待 T8 或 T19）；P3 读/导出批（`GET …/annotations`、`GET …/final`、`GET …/review`、`POST /exports`）；旧 annotations 410 bizCode 为新增 `GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码）；未清零不 410；`GET /labels`、`GET /tasks/:taskId/labels` 保留不 410 | BE-Q2；FE-Q1 |
| F3 | 前端测试与分工 | `frontend/package.json` + `frontend/tests/` + `npm --prefix frontend test`（`node --test tests/`）+ `npm --prefix frontend run check` 归 frontend-dev；charIndex 单测落 `frontend/tests/charIndex.test.mjs`；qa L5 放 `tests/frontend/`；根 `tests/`、CI 归 qa；`data-testid` 并集约定见 §6 | FE-Q2；QA-Q4 |
| F4 | 旧数据回归夹具 | db 提供脱敏 `legacy-docs.sample.json`（`documentId/docCode/title/sourceText/textLengthUtf16/reasonStart/reasonEnd/propositions/relations/taskId/taskDocumentId/docState`，覆盖普通多段、含 emoji/生僻字、含连续空行/空格 3 类；已知漂移说明）；另 DB-Q4 用 `a.sql` `documents #1`/`a_prime.sql` `documents #2` 断言回环；前端 `frontend/tests/charIndex-regression.test.mjs`（纯 Node，不连库）——**db 已于 2026-12-31 交付 `database/fixtures/legacy-docs.sample.json`（含 `_meta.knownDrift`、每文书 `knownDrift`，命题字段为 `startIndex/endIndex`），前端回归已接入并全通过（0 切片漂移）** | DB-Q4；FE-Q4 |
| F5 | `?mock=1` | 默认关闭；`?mock=1` 或 `localStorage.laas_mock=1` 开启，`?mock=0`/remove 关闭，URL 参数优先；仅拦截未就绪流程（命题定版、命题裁定、关系裁定、导出、教学）；不拦截 `/auth/*`、`/auth/me` 与保留接口；顶部 `mock-banner`；mock 结果不作验收证据 | FE-Q1 #5；QA-Q4 #3 |
| F6 | 统一信封兼容期 | 新端点/统一信封与旧 `{code,message,data}` 双形态由 `http.js` 兼容（`code===0` 判成功；非 0 抛错带 `bizCode/data/status/traceId`）；保留路由 P3 切统一信封；401/403/404/409/410/422 展示映射见 §4/§4.1 | BE-Q2 #4；FE-Q1 #6；KD-Q1 1.1 |

### 7.2 风险与依赖

- **风险**
  1. 后端接口冻结滞后：BE-Q1 已冻结，但 P1–P2 过渡期保留路由仍旧信封且 `auth/users/admin` 在 P3 前不改；前端 `http.js` 须双形态兼容并逐页验证，避免 P3 切信封时回归。应对：§4.1 回归用例覆盖旧/新信封；保留页在 P3 窗口重测。
  2. 旧接口 410 切换窗口：§4.4 分批（P2 写批、P3 读/导出批）依赖前端清零 grep 与后端开关；若后端提前启用或前端未清零，页面不可用。应对：每批交付前执行 §4.4 grep 并写交付说明；`?mock=1` 仅作演示兜底，真实读路径保持可用；旧 annotations 410 需 kernel 补登记 `GONE_USE_VERSIONED_ANNOTATION_API` 后才启用。
  3. 字符索引漂移：`getSelectionRange` 的 `<p>` 间 `+1`（`6435`）依赖原文渲染结构，含换行/空白时可能与 `source_text` 不一致；P1 用真实裁判文书与 db `legacy-docs.sample.json` 验证并集中修复；夹具回归已接入并通过（切片口径 0 漂移，含连续空行/连续空格与代理对样例），但浏览器 `<p>` 渲染会折叠空白，DOM 侧一致性仍需真机手测（以 `test.todo` 登记，未计通过）。
  4. 多文书任务改变“任务=文书”假设（`uploadedDocuments` 及 `d.assignees/d.adjudicatorIds` 遍布 `2928-3363`），改动面大；双轨到 T13，旧单文书任务兼容打开，新界面只读 `taskDocuments[]`。
  5. Vite 产物目录与 `express.static(frontend)` 的约定（P4）需 team-lead 协调后端（产物 `frontend/dist`，前端不改 `server/`）。
  6. mock 与真实契约漂移；mock 严格按表 6-4b/已冻结字段（KD-Q2 布局/`failedChecks`、BE-Q3 422）构造并用单测锁定，契约变更同提交更新 `frontend/api/mock/` 与 `tests/mock.test.mjs`。
  7. P3 切统一信封/鉴权禁用码（`AUTH_REQUIRED`/`AUTH_EXPIRED`/`ACCOUNT_DISABLED`）与旧 401 行为并存期：`http.js` 401 清 token 逻辑不变，错误展示区分禁用账号。
- **依赖**：`backend-modules`（BE-Q1 冻结清单实现与 410 批次开关、保留路由 P3 切信封）、`kernel-domain`（KD-Q2 冻结口径；补登记 `GONE_USE_VERSIONED_ANNOTATION_API`）、`db-migration`（`legacy-docs.sample.json` 与 DB-Q4 夹具/迁移后真实旧文书）、`qa-verify`（`tests/frontend/` L5、CI frontend job、`tests/GAPS.md` GAP-003）、`docs-acceptance`（口径回写/引用写法）、`team-lead`（Vite 与静态托管目录、联调窗口）。

### 7.3 FE-Q3 六项对 kernel 依赖的覆盖核对（KD-Q2 / BE-Q3 / 设计表 6-4b）

| FE-Q3 项 | 覆盖结论 | 依据 | 残留/归属 |
| --- | --- | --- | --- |
| 1 区间边界（`[start,end)`、`reasonStart/reasonEnd`、越界 422 `data`） | 已覆盖：kernel `CharRange.isValidRange` 支持 `minStart`/`maxEnd`；`start = reasonStart`、`end = reasonEnd` 合法、`end = reasonEnd + 1`/`reasonStart` 外拒绝；越界走 `VALIDATION_OUT_OF_RANGE` + `data.issues`（`ValidationIssue`，含 `bizCode/field/targetKey/detail` 等，无独立 `range` 字段） | KD-Q2 2.1；KD-Q3 §3.3 D；BE-Q3 | 无 |
| 2 `layoutJson` 细节（key/x/y/edges/type/zoom/画布缺省/layoutVersion） | 已覆盖：key=`propCode`/`relCode`（缺省 `r{index+1}`）、像素坐标、边 `{from:relationKey, to:endpointKey, type}`、`type∈S/A/M/J/I`、`canvasW/H` 缺省 1000/720、`zoom` 缺省 1.00 交互 0.25–4.0、`layoutVersion` 首次 0/不传写 1 后乐观锁 409 | KD-Q2 2.2；BE-Q1(e) | `zoom` 越界服务端未单列 422（保存仅结构校验）；前端在 `[0.25,4.0]` 钳制，不依赖服务端校验（若 P2 联调出现 422 再登记） |
| 3 `DiagramCheckReport` 子结构 | 已覆盖：14 字段；`isolated:string[]` 为命题 key；`missingEdges/dangling` 为 `"from->to"` 字符串数组；`roleGraph{roles,roots[],cycles[][]}`；`checks[{id,passed,skipped?,detail?:string}]`；`failedChecks`=未通过且非 skipped 的 `checks[].id` | KD-Q2 2.3；设计表 6-8 | 无 |
| 4 422 `data` 形状（命题 `finalize`/关系提交/图示） | 已覆盖：条目/动作/理由/区间类 `{issues: ValidationIssue[]}`（顶层 `bizCode=issues[0].bizCode`；`action` 可选附加）；关系结构 `ValidationReport`；图示/角色 `DiagramCheckReport`；TC-16 附 `action/reason`（GAP-003 跟踪） | BE-Q3；KD-Q2 2.3 | 无 |
| 5 阻断/警告结构（`blockingItems`/`WARN_PENDING_REMAP`/`granularityHint`） | 已覆盖：`BlockingItem={kind:'PENDING_RELABEL'\|'PENDING_TIE'\|'PENDING_EXPERT', targetKey, relationIds[], versionIds?, referralId?, status?, deadlineAt?, reason}`（**字段名 `kind` 非 `blockingType`**，已在 §4/§4.3 修正）；`WorkspaceWarning={code, message}`（`WARN_PENDING_REMAP`/`HINT_GRANULARITY_DIVERGENCE`）；`granularityHint: GranularityReport`（`blocking:false`、`hintCode`） | 设计表 6-4b :465-472；KD-Q2 2.3/KD-Q3 §3.3 B/D；BE-Q3 | 无（BE 未逐字段重复，以表 6-4b 冻结字段为准） |
| 6 key 对齐（`EndpointRef.ref` 与 layout key、`relCode` 与草稿临时 key） | 已覆盖：`EndpointRef.ref`、`layoutJson.nodes[].key`、`relations[].relCode` 同一命名口径（`propCode`/`relCode`；关系 `relCode` 缺省合成 `r{index+1}`）；嵌套端点用子关系 `relCode` | KD-Q2 2.2；KD-Q3 §3.3 C | 服务端对“个人草稿临时 key → 提交后 `relCode`”的映射细节未单列；前端以服务端响应 `relCode` 为准、不假设稳定，归属 backend/kernel（P2 联调确认，不阻塞） |

- **跨组待办（非前端阻塞，供 lead 跟踪）**：① kernel 需把 `GONE_USE_VERSIONED_ANNOTATION_API` 补进 `server/kernel/http/errors.js` 的 `BIZ_CODE_HTTP` 410 组（第 60 码）并加单测，之后 P2 写批 410 才能启用（BE-Q4 §4.3/§4.5）；② qa QA-Q2 #6 撰写时按“旧 annotations P2 起 410”，最终口径以 BE-Q2/本 spec §4.4 为准（P2 写批、P3 读路径批），待 qa 按其 `LEGACY_410` 清单同步；③ db/backend `audit_logs` 新列与 `DB_NAME` 切 v2 必须同批（BE-Q4 §4.4、BE-Q5），影响 P2/P3 联调窗口但不改前端接口。

### 7.4 表外登记（DOC-Q2 已确认，最终随 P4 处理）

- 登录页“免密/任意密码”文案矛盾（现状前端缺陷，P4 T19 修正文案为初始账号密码登录、首登改密；`docs/setup.md`/用户手册不写免密）。
- 指南管理“仅原型有”（P2 T8 移除标注页内嵌写按钮改只读；P4 T19 新增独立指南管理页按实际实现写手册）。
- 教学系统当前占位/演示（P4 实现；手册此前标“规划/占位”；70%/30% 文案不入手册）。
- `v1.2`、`SM-C`、四阶段、多文书、权限与导出按已裁决口径回写由 docs 负责，前端不直接修改其他 `docs/` 文件。

### 7.5 P2 联调确认项（backend-modules 已确认并回写；前端按确认结果收尾）

1. **`baseVersion` 取值（已确认，前端已修正）**：`GET/PUT …/proposition-versions/current` 等返回的 DTO 同时含 `versionNo`（业务版本号，`annotation_versions.version_no`，草稿保存不变）与 `baseVersion`（乐观锁列 `annotation_versions.version`，每次写入/定版递增；无版本时返回 `0`，首次保存建行 `version=1`）。`stores/annotation.js` 的 `applyVersion` 一律取 DTO 的 `baseVersion` 作为下一次 `PUT …/current`/`POST …/finalize`/`PUT …/relation-versions/current`/`POST …/relation-versions/submit` 的 `baseVersion`；`versionNo` 仅用于页面展示/回显，不得当乐观锁（误用会导致二次保存 409 `CONFLICT_VERSION_STALE`）。DTO 缺失 `baseVersion` 时降级 `0`（不猜测）；失配仍由服务端 409 兜底提示刷新重载。
2. **关系阶段的命题来源（已确认）**：`GET …/relation-versions/current` 已返回 `propositions`（当前生效唯一命题集端点候选，`ref=propCode`）与 `relations`（`RelationGraph[]`，`{relCode, typeCode, endpoints:[{kind, ref}]}`），另含 `uniquePropositionSetId`；前端 `applyVersion` 已按此映射，无需另取 `uniquePropositionSet` 字段。
3. **workspace `columns[]` 字段（已确认，前端已对齐）**：`columns[]` 元素含 `{versionId, annotationVersionId（与 versionId 同值）, annotatorId, annotatorName（当前可能为 null）, versionNo, status, propositions[]}`（命题列；关系列为 `relations[]`）。前端 `ADOPT` 的 `adoptedVersionId` 取 `versionId`（缺失时降级 `annotationVersionId`，仍缺失为 `null`）；`annotatorName` 为 `null` 时降级显示“标注人 <annotatorId>”（`VersionCompare` 与 `PropositionAdjudicate` 一致）；`api/mock/adjudication.js` 已同步补 `annotationVersionId`。
4. **`/users` 返回形态（已确认）**：仍返回 `{items, annotators, adjudicators}`；`annotators` 项（非 admin）`{id:'u<id>', userId, name, shortName}`，`adjudicators` 项（含 admin）同形。`views/CreateTask.js`/`views/TaskManage.js` 按 `u.userId ?? u.id` 与 `u.displayName || u.name || u.shortName` 读取，兼容现状；若 P3 改形再同步。
5. **`GET /guides` 可读性（已确认）**：`GET /guides?status=PUBLISHED` 返回 `{items:[{id, versionNo, status, sourceFileName, notes, importedBy, importedAt, publishedBy, publishedAt}]}`（非 admin 仅返回 PUBLISHED）；`GET /guides/:versionId` 返回 `GuidelineVersionDTO`（含 `elementTypes[]`/`relationTypes[]`）；`GET /tasks/:taskId/labels` 仍返回 `{primary, secondary, locked:true, guidelineVersionId, versionNo}`。`views/PropositionAnnotate.js` 取要素类型的顺序为 `GET /tasks/:taskId/labels`（`guidelineVersionId`）→ `GET /guides/:versionId`；失败再退化 `GET /guides?status=PUBLISHED`；全失败时类型列表为空但页面仍可打开（不阻断标注）。
6. **旧模板残留（P3 已部分清理）**：旧“标注结果比对与裁定”“裁定者重标工作台”两段模板已置 `v-if="false"`（不可达，入口已退场）；P3 T16 将旧“标注/结果”整段亦置 `v-if="false"` 并删除其结果/导出脚本（`loadAnnotations`/`loadFinalAnnotations`/`resultExportDialog`/`doExport`/本地 `positions` 布局）。模板本身保留为避免破坏历史样式，随终态（T21/P4 收口）清理，不计入 P2/P3 验收；旧结果只读页与导出页已由 P3 `views/ResultView.js`/`views/Export.js` 替换。

### 7.6 P3 联调确认项（待 backend-modules 确认）

1. **`GET /tasks/:taskId/documents/:documentId/result` 的 `FinalResultDTO` 展示字段**：设计表 6-4b :473 给 `{taskId, taskDocumentId, docState, guidelineVersion, uniquePropositionSet, uniqueRelationSet, diagramLayout, snapshotId}`；FE-Q4 §3 还需展示 **原文 `sourceText`** 与 **`diagramHash`/`snapshotHash`**。前端当前做法：`sourceText` 缺省回落 `GET /tasks/:taskId/documents/:documentId` 的 `document.sourceText`（不新增接口）；`diagramHash` 取 `diagramLayout.diagramHash` → 顶层 `diagramHash` → `snapshot.snapshotJson.diagramHash`；`snapshotHash` 取顶层 `snapshotHash`/`contentHash` → `snapshot.contentHash` → `uniqueRelationSet.contentHash`；缺失显示 `—`，不推断。**请确认**：该端点是否直接下发 `sourceText`/`diagramHash`/`snapshotHash`，以及 `contentHash`/`snapshotJson` 的落点字段名。
2. **`uniquePropositionSet`/`uniqueRelationSet` 元素字段**：前端按 `propositions[]`（`propCode/text/start/end/primaryType|primaryTypeId/secondaryType|secondaryTypeId`）与 `relations[]`（`relCode/typeCode/endpoints[{kind,ref}]`）读取，`declareNoRelation`/`noRelationReason` 取 `uniqueRelationSet` 或顶层；若实际为 `items[]` 或命名不同请告知（前端归一化在 `domain/resultView.js`，改动成本低）。
3. **`diagramLayout` 形状**：前端按 `DiagramLayoutDTO{layoutJson, layoutVersion, diagramHash}` 读取（兼容直接给 `layoutJson`/`layout`）；请确认 `UNIQUE_RELATION_SET` 的存证布局随 result 下发（缺失时前端用确定性布局并提示“无存证布局”）。
4. **`GET /exports/:exportId/download` 响应形态**：前端以 `responseType:'blob'` 接收（成功=文件流）。若失败分支返回 JSON 错误体，blob 下前端仅能拿到 HTTP 状态与 `X-Trace-Id`（`data-biz-code` 为空，文案按状态分类）；如需保留 `bizCode`，建议失败时返回 `application/json` 且前端按 `Content-Type` 区分（请确认是否接受现状）。
5. **指南写端点（后端已实现，请复核调用形状）**：`POST /guides`（`{fileName, sourceHash, parsed?}`）、`POST /guides/:versionId/publish`（`{versionNo?, confirmConflicts?}`，`Idempotency-Key` 可选）、`PATCH /guides/:versionId/element-types/:typeId`（`:typeId=0` 新增；body `{name?, annotationEnabled?, sortOrder?, definition?, code?, parentCode?, level?}`）、`POST /guides/:versionId/disable`（`{}`）；请确认写端点响应即 `GuidelineVersionDTO`、`GET /guides` 非 admin 仅返回 `PUBLISHED`、非 admin 写 403 `FORBIDDEN_NOT_GUIDE_ADMIN`。
6. **`PUT /admin/users/:id/can-export`**：前端按 `{grant:boolean}` → `{ok, userId, canExport}` 读取并就地更新用户行；`GET /admin/users` 需含 `canExport`（现后端返回 `can_export===1 || roles 含 creator`，与 `/auth/me.canExport` 同口径）。
7. **`RelationWorkspaceDTO` 的草稿与布局**：设计表 6-4b :465 列出 `columns/uniquePropositionSet/blockingItems/warnings/draft/editable/singleVersionFlag/docVersion/granularityHint?`，未单列 `draft` 内部字段与布局字段。前端读取口径（`stores/relationAdjudication.js`）：`workspace.draft` 取 `{items[], declareNoRelation?, noRelationReason?, layout?}` 回填草稿；布局取 `workspace.layout`（或 `draft.layout`）的 `{layoutJson, layoutVersion}`，缺失时 `layoutVersion=0`（首次保存**不传** `layoutVersion`，取响应 `WorkbenchDiagramVO.layoutVersion` 后续携带乐观锁）。**请确认**：`draft` 内的 `items`/`declareNoRelation`/`noRelationReason` 是否在此层级，以及工作台布局是否随 workspace 下发（否则刷新后只能落确定性布局）。
8. **`RelationVersionColumnDTO` 的关系列字段**：前端按 `{annotatorId, annotatorName(可 null，降级“标注人 <id>”), versionId, annotationVersionId, versionNo, status, declareNoRelation?, relations[]{relCode,typeCode,endpoints[{kind,ref}]}}` 渲染并排视图（`VersionCompare` 已扩展）。请确认 `declareNoRelation` 是否在列内（缺失则并排只显示“该版本无关系”）。
9. **`RESOLVE_RELABEL` 的 `valueJson` 端点键名**：前端按表 6-4b :464 构造 `{relationId, typeCode, endpoints:[{kind:'PROPOSITION', uniquePropositionId}|{kind:'RELATION', childTargetKey}]}`（`components/RevisionPanel.js` 无关，构造在 `stores/relationAdjudication.js` 的 `buildResolveRelabelValue`）。请确认 `childTargetKey` 即个人关系的 `targetKey`/`relCode`，以及 `relationId` 取 `blockingItems[].relationIds[]` 中的个人关系 id。

## 8. 明确不做的事

- 不修改 `server/`、`database/`、`prototype/`、`docs/` 其他文件；不修改根 `tests/`、`.github/`、ESLint/dependency-cruiser 配置（归 qa）；不执行 git 命令、不建分支、不提交。
- 不引入 Vue 3 + axios 之外的框架，不强迁 TypeScript，不加 `/api/v1` 前缀，不改响应信封格式（统一信封按 §4.1 由后端提供、前端双形态兼容）。
- 不在前端判定裁定结果、不自动比对差异、不预选版本、不计算 10% 差异度（仅展示 `granularityHint`/warnings）；图示一致性不替代服务端硬校验。
- 不实现账号注册以外的组织架构、统一身份认证对接、班级管理、短信/邮件/IM 推送（范围外，SRS 8.3 / D-14）。
- 不实现撤销/重做栈（按 Q-03 删除—重建）；不做离线缓存/PWA/国际化/服务端渲染。
- 不自行修改后端错误码或新增业务码（`GONE_USE_VERSIONED_ANNOTATION_API` 为已裁决新增，由 backend/kernel/docs 登记）；接口未冻结（仅 P4 教学字段与 §7.3 残留）时用 mock 并在本文件登记，不编造接口。
- 不删除旧页面/旧本地草稿逻辑直到新接口联调通过；不在 P1 一次性重写 `index.html`；不清零旧调用前不要求后端启用对应 410。
