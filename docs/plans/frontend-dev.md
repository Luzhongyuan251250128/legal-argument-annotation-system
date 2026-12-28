# frontend-dev 工作计划

> 角色：`frontend-dev`（`.codebuddy/agents/frontend-dev.md`）。依据：`docs/specs/frontend-dev.md`（下称 spec，§ 引用其章节），不重复抄录盘点与接口表。
> 范围：只改 `frontend/`。本轮仅写本文件，不执行 git；提交由主 Agent 统一按 `frontend-dev: <摘要>` 执行。
> 修订记录（2026-12-28）：T11/T12（关系裁定视图）按 spec §5 与设计 §8.1 移到 P3；`api/` 分域文件命名与 spec §3 对齐；修正 T1 行号与 §2 章节引用；同步里程碑与联调顺序措辞。

## 1. 总体策略

- **先可开工的、后等冻结的**：P1 只做“行为不变”的抽取（`api/`、`domain/charIndex`、测试与 mock 骨架），不依赖任何新接口；P2 起只切已冻结的 6 条核心流程（spec §4 标“冻结”），未冻结页面（任务/文书/成员/指南读/教学）留在旧实现兜底。
- **单文件渐进退场**：`frontend/index.html` 始终是可打开入口；每切一个视图才删对应旧代码，未切换部分保持现状可运行。
- **口径不变**：字符索引 UTF-16 `[start,end)`；不判定裁定结果、不自动比对、不预选版本、不计算差异度；图示一致性仅提示，硬校验以服务端为准（spec §8）。

## 2. 背景约束（执行时须记住）

- 加载方式：现状为 Vue 3 global CDN + axios CDN + 内联 `setup()`（`index.html:8-9`、`4250-7404`）；`server/app.js:40` 静态托管整个 `frontend/`，新增子目录直接可访问，不改后端。
- `frontend/` 现无 `package.json`；P1 新建 `frontend/package.json`（`"type":"module"`，仅放 `test`/`check` 脚本，零运行时依赖），使 `node --test` 与浏览器原生 ESM 共用同一批 `.js`。
- 浏览器模块内不裸 `import 'axios'`，从全局 `axios`/`localStorage` 注入，便于 Node 单测；`auth_token` 键名与 `auth:unauthorized` 事件名保持不变。
- 旧接口在 P2 起 410（spec §2.2）：`/tasks/:id/annotations`、`/tasks/:id/adjudicate`、`/tasks/:id/assignees`、`/tasks/:id/adjudicators`、`POST /exports`；**切换顺序必须与 `backend-modules` 对齐**（见 §4）。

## 3. 任务清单

> 状态：`[现在]` 可立即开工；`[待冻结]` 依赖后端接口/裁决。

### P1 抽取与工程底座（对应 spec §5 P1，全部 `[现在]`）

| 编号 | 目标 | 涉及文件 | 前置依赖 | 完成标准 |
| --- | --- | --- | --- | --- |
| T1 | 抽 `api/http.js`：迁移 `4257-4316`（`API_BASE`、`resolveDownloadUrl`、axios 实例与拦截器）；统一信封解包，非 0 抛错带 `bizCode/data/status/traceId` 且保留 `message`；新增 `newIdempotencyKey()`（≤64 字符，先不启用）与 `withIdempotency(method)` 占位 | `frontend/api/http.js` | 无 | 页面登录后请求头、401 跳转与改动前一致；`node --test frontend/tests/http.test.mjs` 通过（拦截器纯函数化测试） |
| T2 | 抽旧 `api` 对象（`4321-4379`，约 35 方法）到按域模块并汇总导出，`index.html` 改引用同一实现；新增 `api/mock/` 注册位（默认关闭） | `frontend/api/{auth,users,admin,guides,tasks,documents,annotation,adjudication,exports,teaching}.js`、`frontend/api/index.js` | T1 | 新旧方法名、返回值、错误形态逐一对照无差异；`node --test frontend/tests/api.test.mjs` 通过 |
| T3 | 抽 `domain/charIndex.js`：`utf16Length`、`sliceByRange`、`clampRange`、`isValidRange`、`rangesOverlap`（相接不算重叠）、`selectionToOffset`、`offsetToRange`；接管 `showExtraction`（`5397-5409`）、`getSelectionRange`（`6423-6443`）、`doSourceSearch`（`6400`）的偏移换算，DOM 偏移规则维持现状 | `frontend/domain/charIndex.js`、`index.html` 三处改调用 | 无 | 单测覆盖代理对/emoji/空区间/越界/相接与重叠；手工标注一段含 emoji 的理由，保存的 `start/end` 满足 `source.slice(start,end)===选中文本` |
| T4 | 把 `index.html` 的内联脚本改为原生 ES Module 入口（`<script type="module">`），仅 `import` 上述模块，其余代码不动；修正模块延迟执行带来的挂载时序 | `frontend/index.html`、`frontend/main.js`（如需要） | T1–T3；口径见阻塞项 B2 | 页面无控制台报错；P1 手测路径（spec §6）全通过 |
| T5 | 建 mock 适配器：统一信封 + 表 6-4b DTO，覆盖被阻塞流程（命题定版、命题裁定、关系裁定、导出、教学）；默认关闭，`?mock=1` 或 `localStorage.laas_mock=1` 显式开启 | `frontend/api/mock/{index,proposition,adjudication,export,teaching}.js`、`frontend/tests/mock.test.mjs` | T2；DTO 以 spec §4 冻结字段为准，可先行 | mock 响应字段与表 6-4b 逐项断言；未开启时页面零影响 |
| T6 | P1 收口：`frontend/package.json`（`test`: `node --test tests/`；`check`: `node --check` 遍历 `.js`）、P1 回归 | `frontend/package.json`、`frontend/tests/*.test.mjs` | T1–T5 | `npm --prefix frontend test` 与 `npm --prefix frontend run check` 通过；P1 手测清单写入提交说明 |

### P2 四阶段工作台（对应 spec §5 P2）

| 编号 | 目标 | 涉及文件 | 前置依赖 | 完成标准 |
| --- | --- | --- | --- | --- |
| T7 | `stores/`（auth/task/annotation/adjudication/notify）与 `GraphCanvas`：以 `renderGraph`（`6619-6941`）为蓝本，缩放 25%–400%，布局转 `{nodes,edges,canvasW?,canvasH?,zoom?}`，图元语义按 BR-40，点击图元定位原文、点击命题高亮图元（BR-41），只读态禁拖拽/保存 | `frontend/stores/*.js`、`frontend/components/GraphCanvas.js`、`frontend/domain/diagramLayout.js` | 布局保存路径冻结（B1）；图示口径可先按 spec §6 | 三类缩放/拖拽/平移/复位后重新打开布局一致；图元数≠命题数仅提示；组件单测（布局换算）通过 |
| T8 | 命题标注视图：框选→草稿（自动保存 `PUT proposition-versions/current`，带 `baseVersion`）→定版（`POST …/finalize` + `Idempotency-Key`）；409/422 展示对应提示 | `frontend/views/PropositionAnnotate.js`、`frontend/components/{SourcePane,PropositionList,ErrorBanner,EmptyState}.js`、`frontend/api/annotation.js` | 仅用冻结接口，可对 mock 先做 | spec §6 P2 路径：框选→定版→第二标注人可见；单版本可走通；旧 `PUT /tasks/:id/annotations` 调用从该视图移除 |
| T9 | 命题裁定视图：`workspace` 加载、`PUT draft`、`POST submit`、`reopen-personal-finalization`；`VersionCompare` 并排只读（单版本也展示）；不预选版本、不自动判定 | `frontend/views/PropositionAdjudicate.js`、`frontend/components/VersionCompare.js`、`frontend/api/adjudication.js` | T8；`columns` 数据源以 workspace 为准（B1 `/review`） | 两标注人不同结论可并排查看并提交；重复提交 `replayed:true` 按成功处理 |
| T10 | 关系标注视图：`relation-versions/current` 草稿、嵌套端点与关系编辑（`RelationEditor`）、`submit`（`declareNoRelation`+理由≥10 字）；复用 `GraphCanvas` | `frontend/views/RelationAnnotate.js`、`frontend/components/RelationEditor.js` | T7、T8 | 含嵌套端点的关系提交成功；空关系不填理由被前端先拦、服务端 422 可展示 |
| T13 | 多文书与文书级成员：创建任务（数据池选文书 + 文书成员）、我的任务按文书记录与 `docState` 展示入口；权限由文书级角色驱动 | `frontend/views/{CreateTask,MyTasks}.js` 或旧区域改造 | `[待冻结]` F2 接口（B3、B4） | 旧单文书任务仍可打开；指定文书标注员在“我的任务”只看到被分配文书 |
| T14 | P2 联调与旧接口退场：与 `backend-modules` P2 上线同窗，删除旧标注/裁定提交调用，工作台入口按任务阶段分流 | `index.html`、`frontend/views/*` | T7–T10 且后端 P2 就绪 | P2 范围新流程全绿；旧 `/tasks/:id/annotations` 与 `/tasks/:id/adjudicate` 请求数为 0；旧 410 不触发 |

### P3 关系裁定、导出、只读查阅与校验体验（对应 spec §5 P3）

| 编号 | 目标 | 涉及文件 | 前置依赖 | 完成标准 |
| --- | --- | --- | --- | --- |
| T11 | 关系裁定视图：`workspace`/`draft`/`submit`；`blockingItems` 清单与清零、`granularityHint` 仅提示、warning 展示；按 `Idempotency-Key` 重试复用 | `frontend/views/RelationAdjudicate.js`、`frontend/api/adjudication.js` | T10；mock 可先 | 409 `CONFLICT_PENDING_ITEMS` 列清单且可跳转处理；阻断项清零后可提交并回显 `replayed` |
| T12 | 关系裁定补齐：唯一命题集修订面板（`proposition-revisions` 五 `kind`、`changeReason≥10` 字、`baseRevisionNo`）、专家裁决登记/回填/撤回、工作台布局 `PUT …/diagram` | 同上 + `frontend/components/RevisionPanel.js` | T11 | 修订后展示 `pending` 与受影响关系；撤回/回填后列表状态正确 |
| T15 | 导出页改调 `POST/GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`；格式 JSON/EXCEL/SVG/PNG/JPG；移除 `positions` 上传（`7132-7139`）与本地布局覆盖；展示导出记录与指南版本；按 `canExport` 显隐入口 | `frontend/views/Export.js`（或旧区域）、`frontend/api/exports.js` | 导出接口已冻结（`backend-modules` 落地） | 无导出权账号看不到入口且直调 403 有提示；未全部裁定 409 提示；重复导出新增记录 |
| T16 | 结果只读查阅：`GET …/documents/:documentId/result`，只读复用 `GraphCanvas`；无任何编辑/提交入口；历史版本切换只读 | `frontend/views/ResultView.js`、`frontend/api/documents.js` | T15（或并行） | 浏览记录由服务端 `RESULT_VIEW` 产生；DOM 中无提交类按钮 |
| T17 | 错误与权限提示统一：`api/http.js` 映射 403（含 `FORBIDDEN_INDEPENDENCE`）/404/409/410/422 到统一 `ErrorBanner`/弹窗；422 定位 `ValidationIssue`/`failedChecks`；`granularityHint`/warning 提示位统一 | `frontend/api/http.js`、`frontend/components/ErrorBanner.js`、各视图 | T8–T12 | 五类错误各有可视提示与恢复动作（重载/重试/跳转）；独立性冲突提示明确 |

### P4 教学、其余页面与 Vite（对应 spec §5 P4）

| 编号 | 目标 | 涉及文件 | 前置依赖 | 完成标准 |
| --- | --- | --- | --- | --- |
| T18 | 教学系统：教师练习管理（组卷、标准答案版本、发布/下架）、学生作答与差异查看（不判对错）、教师复评（机器差异与人工结论双轨）、统计导出；教学角色与生产入口隔离 | `frontend/views/Teaching*.js`、`frontend/api/teaching.js` | `[待冻结]` 教学接口（P4） | spec §6 P4 手测闭环；学生端无生产入口 |
| T19 | 其余页面拆分：登录/系统选择、指南管理（写改 `POST /guides…`，替代 `addLabel/deleteLabel`）、创建任务/我的任务终态、用户管理（`can-export`）、审计日志 | `frontend/views/*.js`、`frontend/api/{auth,guides,users,admin}.js` | 对应接口冻结（B1、B3） | 旧 `POST /labels`、`/tasks/:id/assignees` 等 410 接口调用清零 |
| T20 | Vite 工程化：`frontend/package.json`/`vite.config.js`，`npm run build` 产物与 `server/app.js:40` 静态目录约定对齐（由主 Agent 协调，不改 `server/` 由本线自行改） | `frontend/package.json`、`frontend/vite.config.js`、`frontend/main.js` | 阻塞项 B2 裁决；建议产物落 `frontend/dist` 并在构建后由主 Agent 调整托管 | `npm --prefix frontend run build` 成功；构建产物同域 `API_BASE=''` 走通主流程 |
| T21 | 全量回归与手测清单归档：四类角色 + 教学角色、全部错误分支、图示验收点（spec §6） | `frontend/` 全量 | T14、T17、T18、T19、T20 | 手测清单逐项打勾并入交付说明；无控制台报错 |

## 4. 分期顺序与开工安排

- **现在即可开工（前 3 项）**：`T1`（api/http 抽取）→ `T2`（旧 api 分域迁移）→ `T3`（charIndex 抽取，可与 T1/T2 并行）；随后 `T4`（ESM 入口，若 B2 未即拍板则按建议默认口径执行）、`T5`（mock）、`T6`（P1 收口）。
- **需等决断**：`T4` 受 B2；`T7`/`T9` 在 B1 未拍板时按 §6 建议默认口径执行；`T13` 受 B3/B4；`T18` 受 P4 教学接口；`T19` 受 B1/B3；`T20` 受 B2。
- **与后端 410 切换的联调顺序**（建议写入与 `backend-modules` 的交接）：
  1. 前端 P1 完成并保留旧接口调用；
  2. 后端新接口在 P2 窗口内先“新老并存”实现；前端 T8–T10 逐个切到新接口（命题/关系标注与命题裁定），关系裁定（T11–T12）在 P3 接入；
  3. 按页面确认旧调用清零后再由后端启用对应旧接口 410：标注/裁定看 T14、导出看 T15、任务级分配看 T13、指南写入看 T19（与 `backend-modules` 的分批顺序对齐）；
  4. 若后端窗口不可移，则启用 mock（`?mock=1`）保证演示路径可走，并在 1 个会话日内补齐联调。

## 5. 里程碑与提交节奏

| 里程碑 | 内容 | 提交点（消息格式 `frontend-dev: <摘要>`） |
| --- | --- | --- |
| M1（P1） | 抽取完成、测试通过、行为不变 | 建议拆 3 次：`frontend-dev: 抽取 api/http 与旧接口模块`、`frontend-dev: 抽取 domain/charIndex 并接管偏移计算`、`frontend-dev: ESM 入口与 mock 骨架及单测` |
| M2（P2a） | 命题标注 + 命题裁定 + GraphCanvas | `frontend-dev: 命题标注与裁定工作台接入新接口` |
| M3（P2b） | 关系标注（含嵌套端点与空关系声明） | `frontend-dev: 关系标注工作台接入新接口` |
| M4（P2c） | 多文书/文书级成员 + 旧接口退场 | `frontend-dev: 多文书任务入口并移除旧标注裁定调用` |
| M5（P3） | 关系裁定（含修订/专家裁决）、导出、只读查阅、错误体验 | `frontend-dev: 关系裁定工作台与导出版本化及结果只读查阅` |
| M6（P4） | 教学、其余页面、Vite、回归 | `frontend-dev: 教学系统与页面拆分及 Vite 构建` |

- 每个里程碑完成后由 `team-lead` 统一提交（本线不执行 git）；提交说明附本次执行过的 `npm --prefix frontend test` 与手测路径。

## 6. 阻塞项与待拍板（最多 5 条，附建议默认口径）

| # | 问题 | 影响任务 | 建议默认口径（未拍板即按此执行） |
| --- | --- | --- | --- |
| B1 | 未冻结接口：任务/文书/成员/指南读/标注布局保存路径/`/review` 是否保留 | T7、T9、T13、T19 | 请 `backend-modules` 出一页冻结清单；标注布局保存建议 `PUT /tasks/:taskId/documents/:documentId/annotation-diagram`；并排数据统一用 `relation-adjudication/workspace.columns`。未冻结期间这些页面维持旧实现并通过 mock 联调 |
| B2 | 模块化路线：原生 ES Module / `window.LAAS` / 何时 Vite；Vite 产物目录 | T4、T20 | P1–P3 用原生 ESM（`<script type="module">`，继续 CDN Vue global + axios global，零构建）；P4 切 Vite，产物 `frontend/dist`，静态托管路径调整由主 Agent 协调 |
| B3 | `/auth/me`、`GET /tasks`、`GET /my-tasks` 返回结构 | T13、T19、T15 | `/auth/me` 返回 `roles[]`、`teachingRole`、`canExport`；任务列表与我的任务返回 `task_documents[]`（`documentId, docState, myRoles`）；`canExport` 缺失时前端按 `false` 处理，以服务端 403 为准 |
| B4 | 多文书对旧“任务=文书”页面的冲击（`uploadedDocuments`、`assignees/adjudicatorIds` 遍布 `2928-3363`） | T13、T14 | F2 冻结前保留旧创建/我的任务单文书形态可运行；新工作台按文书入口，双轨到 T13 切换；不提前重写旧页 |
| B5 | 旧 `localStorage` 草稿（`annotate_draft_*`/`adjudicate_draft_*`/`ui_state`）去留 | T8–T11、T15 | 不迁移草稿内容，只保留 `auth_token` 与 UI 偏好（列宽/折叠）；切新接口后旧草稿不再读取，以服务端 `baseVersion` 为准，必要时提示“已改用服务器草稿” |

## 7. 交接物

- **给 `backend-modules`**：(1) 本计划 §6 B1/B3 的接口需求清单（路径 + 字段 + 期望错误码，直接引用 spec §4 表）；(2) mock 契约位置 `frontend/api/mock/`（统一信封 `{code,bizCode,message,data,traceId}`，DTO 严格取表 6-4b）；(3) 410 切换前置条件：按页确认旧调用清零（T14 标注/裁定、T15 导出、T13 任务分配、T19 指南写入）后再启用对应旧接口 410；(4) 前端不修改 `server/`，静态托管约定如需变动由主 Agent 统一处理。
- **给 `kernel-domain`**：`charIndex` 函数签名与单测口径（`[start,end)`、相邻不重叠、UTF-16 长度）；图示语义与 `DiagramLayoutDTO` 字段取值（`nodes/edges/canvasW/canvasH/zoom`）需其确认；422 校验项与前端 `failedChecks` 定位映射。
- **给 `db-migration`**：迁移后旧标注数据的 `start/end` 回归用例（T3 完成标准第 3 条，spec §6）；旧数据只读展示时的字段依赖。
- **给 `qa-verify`**：各里程碑手测路径（spec §6）、`?mock=1` 开关方式、`npm --prefix frontend test` 命令、关键元素的 `data-testid` 约定（P2 新工作台统一加 `data-testid`）。
- **给 `demo-defense`**：演示主路径（登录→命题标注→命题裁定→关系标注→关系裁定→导出→结果查阅→教学），以及单版本/迟到提交 409 的演示脚本节点。
- **给 `team-lead`**：每里程碑交付摘要（改动视图/模块、接口状态、手测路径、未完成项）与 §6 阻塞项确认请求。

## 8. 风险与应对

| 风险 | 应对 |
| --- | --- |
| 后端接口冻结滞后导致返工 | 先做 T1–T6 与 6 条冻结流程；未冻结页面不先写死新字段，mock 单独可替换 |
| 后端先上线 410、前端未切 | 按 §4 联调顺序排期；应急以 `?mock=1` 保演示路径，并在会话内补齐 |
| 字符索引漂移（`<p>` 间 `+1`，`6435`） | T3 用真实裁判理由与含 emoji 文本校验 `slice` 回环；不改 DOM 规则，只在 `charIndex` 集中修正并留单测 |
| ESM 改动引入全局作用域/挂载时序问题 | T4 单独提交、可回退；`index.html` 仅替换脚本入口，不改业务代码 |
| 多文书改动面大 | 双轨到 T13，旧页保留；新页面只读 `task_documents[]`，不触碰旧数组结构 |
| mock 与真实契约漂移 | mock 单测逐字段对齐表 6-4b；契约变更时同提交更新 `frontend/api/mock/` 与 `frontend/tests/mock.test.mjs` |
| Vite 产物与静态托管不一致 | P4 前以 B2 默认口径小步验证，不先重构目录；构建失败不阻塞 P1–P3 |
