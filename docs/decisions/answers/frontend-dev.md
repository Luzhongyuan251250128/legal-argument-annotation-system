# frontend-dev 答复（FE-Q1～FE-Q5）

> 角色：`frontend-dev`；日期：2026-12-28；状态：口径答复（供全组引用）。
> 依据：已接受的建议默认口径（含 frontend 线 B1–B5）、`docs/specs/frontend-dev.md`、`docs/plans/frontend-dev.md`、`frontend/index.html`（7406 行）、`docs/specs/backend-modules.md` §2/§4、设计文档 `final_doc_text.txt` 第 6 章（表 6-1/6-3/6-4b/6-8）。
> 既定背景：P1–P3 原生 ESM（`frontend/index.html` 为唯一入口，CDN Vue 3 + axios global，零构建），P4 切 Vite 产物 `frontend/dist`；`/auth/me` 返回 `roles[]`/`teachingRole`/`canExport`；任务/我的任务返回 `task_documents[]`；旧 localStorage 草稿不迁移；未冻结接口先用 mock；测试库 `argument_annotator_v2_test`。
> 本轮只写本文件，不改其他文件，不写实现代码，不执行任何 git 命令。

---

## FE-Q1 旧接口旧调用清零与 410 启用顺序（致 backend）

**结论：前端支持按页分批切换，不要求后端一次性全 410。每类旧调用的清零点与 410 启用前置条件如下；旧写接口在对应前端页面确认清零后启用 410，旧读接口（`GET /tasks/:id/annotations`、`/final`、`/review`）必须保留到 P3 结果查阅/工作台切换完成后再 410（backend spec 现写“旧 annotations 路径 P2 起 410”，其中读路径请按本表顺延）。**

1. **旧调用 → 页面/任务 → 旧接口 → 410 启用前置**

| # | 旧前端调用（`index.html` 行） | 所属页面 | 清零任务 | 旧接口（拟 410） | 清零后替代 | 410 启用前置 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `api.getAnnotations` 5762（`loadAnnotations` 5760；标注页 5530/7267/7292、结果页 `mine` 模式 5614） | 命题与关系标注页、结果只读页“我的标注结果” | T8 切标注页；T16 切结果页 | `GET /tasks/:id/annotations` | `GET …/proposition-versions/current`（T8）+ `GET …/relation-versions/current`（T10）；结果页走 `GET …/result`（T16） | T8+T16 确认清零后；**不早于 P3**（P1–P2 旧页仍需读） |
| 2 | `api.saveAnnotations` 7040（`submitAnnotation` 7003） | 标注页“提交标注” | T8 / T10 | `PUT /tasks/:id/annotations` | `PUT …/proposition-versions/current`（T8 命题草稿）、`PUT …/relation-versions/current`（T10 关系草稿） | T8+T10 确认清零后（P2） |
| 3 | `api.submitAnnotations` 7041（`submitAnnotation` 7003） | 标注页“提交标注” | T8 / T10 | `POST /tasks/:id/annotations/submit` | `POST …/proposition-versions/finalize`（T8，带 `Idempotency-Key`）、`POST …/relation-versions/submit`（T10） | T8+T10 确认清零后（P2） |
| 4 | `api.adjudicate` 7089（`finishReview` 7056） | 标注结果比对与裁定页“保存裁定结果”、裁定者重标工作台 | T9 / T11 / T14 | `POST /tasks/:id/adjudicate` | `POST …/proposition-adjudication/submit`（T9，P2）、`POST …/relation-adjudication/submit`（T11，P3） | T9 切命题裁定 + 旧裁定页入口退场后（P2；关系裁定分支以 T11 为准）；`GONE_USE_PHASED_ADJUDICATION` + `data.replacementEndpoints` |
| 5 | `api.getReview` 5457（`loadCutComparison` 5455，标注页 5530 触发）、5781（`loadReview` 5779，裁定页 5555 触发） | 标注页“阶段一明细·双人切割比对”、旧并排裁定页 | T8（移除双人切割比对 UI）；T9/T11（并排改 workspace `columns`） | `GET /tasks/:id/review` | T8 起删除切割比对请求；并排数据用 `proposition-adjudication/workspace.columns`、`relation-adjudication/workspace.columns`（B1 默认口径，不保留单独 `/review`） | T8+T9 清零后（P2）；该路径设计未注册新替代路由，**清零前勿 410** |
| 6 | `api.getFinalAnnotations` 5745（`loadFinalAnnotations` 5743，结果页 `final` 模式 5523/5611/7295） | 结果只读查阅页 | T16 | `GET /tasks/:id/final` | `GET /tasks/:taskId/documents/:documentId/result`（T16） | T16 确认清零后（P3） |
| 7 | `api.updateAssignees` 4919、`api.updateAdjudicators` 4914（`saveTaskPeople` 4880 起） | 已创建任务·改派/人员配置 | T13 | `PUT /tasks/:id/assignees`、`PUT /tasks/:id/adjudicators` | `PUT /tasks/:taskId/documents/:documentId/members`（替换式，文书级角色） | T13 确认清零后（F2 冻结后；顺延则 410 同步顺延）；`GONE_TASK_LEVEL_ASSIGNMENT` |
| 8 | `api.bulkAssign` 5096、`api.bulkAdjudicators` 5112 | 已创建任务·批量分配 | T13 | `POST /tasks/bulk-assign`、`POST /tasks/bulk-adjudicators` | 同上，按文书批量调用成员接口 | 同 #7 |
| 9 | `api.createTasks` 5229/5273/5357 携带 `assigneeIds/adjudicatorIds`（以及 `sourceText`） | 创建标注任务（上传/解析/手动录入） | T13 / T19 | `POST /tasks` 旧入参形态 | `POST /tasks`（仅容器，不收 `sourceText`/任务级分配）+ 数据池选文书 + `…/members` | 与 T13 同批切换；`POST /tasks` 本身不 410，仅入参收紧 |
| 10 | `api.exportPrepare` 5721（`doResultExport`，结果页导出弹窗）、7133（`doExport` 7122 起，导出页） | 结果页导出弹窗、导出页 | T15 | `POST /exports`（旧 `positions` 入参） | `POST/GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`（T15，P3） | 与 P3 新导出端点同批启用 410（`GONE_USE_TASK_EXPORT_API`）；新端点先可用再启用，避免导出空窗 |
| 11 | `api.addLabel` 6609、`api.deleteLabel` 6594（标注页内嵌标签启用/删除按钮） | 标注页·标签管理内嵌区 | T8 优先（移除/改只读）；保底 T19 | `POST /labels`、`DELETE /labels/:code` | 标注页只读展示 v1.2 已发布类型（`GET /labels` 过渡）；写操作归 P4 T19 指南管理（`POST /guides`、`POST /guides/:versionId/publish`、`PATCH …/element-types/:typeId`、`POST …/disable`） | **建议口径：T8（P2）移除内嵌写按钮后即可清零并启用 410**；若 T8 未移除，则顺延到 T19（P4）闭环，未清零不 410；`GONE_LABELS_MANAGED_BY_GUIDE` |

2. **不 410 / 非旧接口清单（避免误伤）**
   - 保留：`GET /labels`（过渡只读，T19 切指南读接口后退役，不 410）；`PUT /tasks/:id`（重命名 4961）、`POST /tasks/:id/reset`（删除/重置 5049，语义收紧但保留，T13/T19 适配）；`/auth/*`、`/users*`、`/admin/*`（含新增 `PUT /admin/users/:id/can-export`）；`/documents/parse`（5340）、`/documents/extract-reason`（5414）。
   - 待 backend 明确：`GET /tasks/:id/labels`（`api.taskLabels` 4541；backend G-01 “去留待确认”）；`importDocument`/`correctReason` 路径。前端在冻结前不改为新路径。
   - 教学 `GET/POST /teaching/practice`（4377-4378 声明）：现教学页为静态占位、**未调用**；P4 重建教学接口时随 T18 同步切换，不存在前端旧调用阻塞。

3. **建议的 410 启用批次（与切换窗口对齐）**
   - **P2 批次（写操作，T8–T10/T13/T14 清零后）**：`PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit`、`POST /tasks/:id/adjudicate`、4 个任务级分配接口（`GONE_TASK_LEVEL_ASSIGNMENT`）、`POST /labels` + `DELETE /labels/:code`（`GONE_LABELS_MANAGED_BY_GUIDE`，按第 1 条第 11 行前置）。旧 annotations 的 410 bizCode 用已登记新码 `GONE_USE_VERSIONED_ANNOTATION_API`（请 backend 与 docs 对齐最终名）。
   - **P3 批次（导出与读路径）**：`POST /exports`（与 P3 新导出端点同批，`GONE_USE_TASK_EXPORT_API`）；`GET /tasks/:id/annotations`、`GET /tasks/:id/final`（T16 清零后）、`GET /tasks/:id/review`（T8/T9 清零后）。读路径的 410 不强求与 P2 写路径同批；请 backend 在其 spec/plan 中登记“读路径 P2 保留、T16 确认后 P3 启用”，否则 P2 起旧结果页/导出前置浏览会直接报错。
   - 若后端窗口不可移：前端以 `?mock=1` 保证工作台/导出/演示路径可走，但旧页真实数据仍依赖读路径可用；请优先保读路径。

4. **清零验收证据（每批交付前执行，结果写入交付说明）**
   ```bash
   grep -rnE 'tasks/\$\{[^}]+\}/(annotations|adjudicate|assignees|adjudicators|final|review)|tasks/bulk-(assign|adjudicators)|/exports|/labels' frontend/index.html frontend/views frontend/api
   ```
   - 人工筛除新路径与保留项：`…/proposition-versions/…`、`…/relation-versions/…`、`…/proposition-adjudication/…`、`…/relation-adjudication/…`、`…/result`、`/tasks/:taskId/exports`、`/exports/:exportId/download`、`GET /labels`。
   - 代码层同时删除 `frontend/api/*.js` 中对应旧方法（`getAnnotations/saveAnnotations/submitAnnotations/getFinalAnnotations/getReview/adjudicate/updateAssignees/updateAdjudicators/bulkAssign/bulkAdjudicators/exportPrepare/addLabel/deleteLabel`），防止页面遗漏调用；由 backend 依据前端交付说明的 grep 结果 + 联调确认启用对应 410。

5. **`?mock=1` 开关策略**
   - 开启：URL 查询参数 `?mock=1`（如 `http://localhost:3000/?mock=1`），或 `localStorage.setItem('laas_mock','1')` 后刷新；关闭：`?mock=0` 或 `localStorage.removeItem('laas_mock')` 后刷新。URL 参数优先于 localStorage；默认关闭，未显式开启时 `http.js` 不进入 mock 分支、对旧页面零影响。
   - 范围：仅拦截被后端阻塞的流程——命题定版（`finalize`）、命题裁定、关系裁定（workspace/draft/submit/修订/专家/布局）、任务级导出、教学；其余请求直通真实后端。**不拦截 `/auth/*`、`/auth/me` 与保留接口**，mock 不是离线模式。
   - 标记：开启时页面顶部固定条提示“MOCK 模式（仅联调/演示）”；不写死进 `index.html` 默认逻辑；接口冻结后逐项缩窄 mock 覆盖，契约变更时同步更新 mock 与单测。
   - 演示/联调可记录 mock 结果，但不得作为后端验收证据；qa 报告须区分“真实接口”与“mock”。

6. **统一信封兼容期前端策略（P1–P4 收口）**
   - `api/http.js` 响应拦截：响应体为对象且含 `code` → `code===0`（`bizCode` 为 `'OK'` 或缺省）返回 `data`；非 0 抛 `Error(message)` 并挂 `bizCode/data/status/traceId`；不含 `code` 的旧响应原样返回（兼容未迁移旧路由与文件/下载类响应）。
   - 错误分支：HTTP 非 2xx 若响应体是统一信封，取 `message/bizCode/data/traceId`（`status` 取 HTTP 状态）；旧 `utils/response.js` 的“HTTP 200 + 非 0 `code`”同样按非 0 抛错；`401` 保持清 `auth_token` + 派发 `auth:unauthorized` 事件不变。
   - 消费者兼容：旧页面只读 `e.message`（行为不变）；P2 起新页面使用 `e.bizCode`/`e.data`/`e.status`/`e.traceId`；`409 CONFLICT_PENDING_ITEMS` 展示 `data.blockingItems`，`409 CONFLICT_VERSION_STALE`/`CONFLICT_NEW_VERSION_ARRIVED` 提示刷新重载，`422` 按 `ValidationIssue`/`failedChecks` 定位，`410 GONE_*` 统一提示“功能已升级，请刷新页面重试”，`403`（含 `FORBIDDEN_INDEPENDENCE`）提示无权限并停止重试。
   - 过渡期不要求保留接口一次性切统一信封；`http.js` 双形态兼容至 P4。mock 的错误信封与真实信封同形（`code`=HTTP 状态、`bizCode`、`message`、`data`、`traceId` 32 位 hex）。

---

## FE-Q2 测试协作约定（致 qa）

**结论：`frontend/package.json`、`frontend/tests/`、`node --test` 前端命令归 frontend-dev（计划 T6，P1 交付）；仓库根 `tests/`、CI 工作流归 qa；`npm --prefix frontend test` 由 frontend-dev 提供；charIndex 单测落 `frontend/tests/charIndex.test.mjs`（不进根 `tests/unit/`）；`docs/specs/frontend-dev.md §6` 足够作为手测路径来源，不另建文件。**

1. **归属边界**
   - frontend-dev：`frontend/package.json`、`frontend/package-lock.json`（P4）、`frontend/tests/*.test.mjs`、`frontend/scripts/check.mjs`、P4 的 `frontend/vite.config.js`、`frontend/main.js`。
   - qa：根 `tests/`（`tests/package.json`、`tests/{db,unit,integration,e2e,contract,frontend}/`、`tests/GAPS.md`）、`.github/workflows/ci.yml`、ESLint/dependency-cruiser 配置。根 `tests/unit/domain/charRange.test.js` 归 kernel-domain 落位；frontend-dev 不写根 `tests/`。
   - 前端不修改 `server/`，单测不依赖数据库、不依赖 `mysql2`/`supertest`；qa 的根 `tests/` 也不写 `frontend/tests/`。

2. **`frontend/package.json` 与命令（T6，P1）**
   ```json
   {
     "name": "laas-frontend",
     "private": true,
     "type": "module",
     "scripts": {
       "test": "node --test tests/",
       "check": "node scripts/check.mjs"
     }
   }
   ```
   - P1–P3 零依赖、无需 `npm install` 即可执行；`npm --prefix frontend test` 在 `frontend/` 下运行 `node --test tests/`，覆盖 `http.test.mjs`、`api.test.mjs`、`charIndex.test.mjs`、`mock.test.mjs`（随 T1–T5 递增）；`check` 由 `frontend/scripts/check.mjs` 遍历 `frontend/api`、`frontend/domain`、`frontend/components`、`frontend/stores`、`frontend/views`、`frontend/scripts`、`frontend/main.js` 逐文件 `node --check`，任一失败非 0 退出。
   - P4（T20）追加 `"build": "vite build"`、`"preview": "vite preview"` 与 `devDependencies.vite`；届时提交 `frontend/package-lock.json` 供 `npm ci`。
   - 仓库根执行：`npm --prefix frontend test`、`npm --prefix frontend run check`（跨平台，勿用 `cd`）。T6 落地前可临时 `node --test frontend/tests/`（`.mjs` 扩展名不依赖 package.json）。

3. **CI 调用方式（供 qa 写 `.github/workflows/ci.yml`）**
   - 独立 job `frontend`（不连 MySQL、无需安装依赖，P1–P3）：
     1. `actions/setup-node@v4`（`node-version: 20`；最低 18.13，`node --test <dir>` 需要）；
     2. `npm --prefix frontend test`；
     3. `npm --prefix frontend run check`。
   - P4 起同一 job 改为：`npm --prefix frontend ci` → `npm --prefix frontend test` → `npm --prefix frontend run check` → `npm --prefix frontend run build`（需要 `frontend/package-lock.json`）。
   - 后端/测试库 job 归 qa：`npm --prefix tests test`（或 qa 拆分 `test:unit|db|integration|e2e`），使用测试库 `argument_annotator_v2_test`；与 `frontend` job 无产物依赖、互不修改对方目录。
   - 根 `tests/` 的 `node --test tests/` 只扫根目录，不会误扫 `frontend/tests/`。

4. **`?mock=1` 用法（qa 侧）**
   - 启动 `npm start` 后访问 `http://localhost:3000/?mock=1`；或无 URL 参数时在 DevTools 执行 `localStorage.setItem('laas_mock','1')` 并刷新；关闭用 `?mock=0` 或 `localStorage.removeItem('laas_mock')` 后刷新。默认关闭。
   - 仅拦截 P1–P4 中后端未就绪流程（命题定版、命题裁定、关系裁定、导出、教学）；登录/`/auth/me`、任务/文书、指南读仍走真实后端，因此 `?mock=1` 用例仍需可登录后端 + 测试库种子，不能替代真实后端联调。报告须分列“真实接口”与“mock 联调”，mock 结果不作后端验收证据。
   - 开启时页面顶部有“MOCK 模式（仅联调/演示）”固定提示条，可加 `data-testid="mock-banner"` 供 qa 判定状态。

5. **charIndex 单测落位**
   - 前端单测：`frontend/tests/charIndex.test.mjs`（T3 起，随 `npm --prefix frontend test` 执行），覆盖 UTF-16 长度（`"😀".length===2`）、proxies/emoji、空区间、负区间、越界、相接/重叠/包含、DOM 选区偏移换算纯函数。
   - 根 `tests/unit/domain/charRange.test.js` 是 kernel `server/domain` 的 L1 单测；两套实现独立、共用同一 `[start,end)` 契约，不互相 import。
   - qa 若需独立 L5 门禁，放 `tests/frontend/charIndex.test.mjs`（用 `.mjs`；可 `import '../../frontend/domain/charIndex.js'`，因 `frontend/package.json` 声明 `"type":"module"`），只写黑盒契约/迁移旧数据回归（配合 db 的旧文书 JSON 快照），不复制前端单测、不另立第二套语义；或 CI 直接调用 `npm --prefix frontend test` 作为 L5 部分结果。

6. **`data-testid` 命名约定（P2 新视图必加，旧页按需补）**
   - 格式：`data-testid="<区域>-<元素>"`，全小写 kebab-case；值稳定，不随文案/样式类变化；动态项以业务 id 作后缀：`task-row-<taskDocumentId>`、`prop-item-<propCode>`、`rel-item-<relCode>`、`adj-item-<key>`、`graph-node-<key>`。
   - 区域前缀固定：`login-*`（`login-username`、`login-password`、`login-submit`、`login-register-toggle`、`login-error`）、`nav-<view>`、`task-*`、`prop-*`（`prop-pane`、`prop-list`、`prop-finalize`）、`rel-*`（`rel-pane`、`rel-submit`、`rel-no-relation`、`rel-no-relation-reason`）、`adj-*`（命题裁定）、`reladj-*`（关系裁定）、`graph-*`（`graph-canvas`、`graph-zoom-in`、`graph-zoom-out`、`graph-zoom-reset`）、`export-*`、`result-*`、`teach-*`、`dialog-*`、`error-banner`、`empty-state`、`toast`、`mock-banner`。
   - 覆盖节奏：P2（T8–T10）新命题/关系标注与命题裁定工作台；P3（T11/T12/T15/T16）关系裁定、导出、结果只读页；P4（T18）教学页。旧页（P1–P2 保留区）在 T6 前按 qa 点名的关键入口补加（登录、创建任务提交、提交标注、保存裁定、导出按钮）；替换后新视图统一命名。qa 若需新增可提清单，前端不依赖文本/CSS 类定位。

7. **手测路径交付位置**
   - `docs/specs/frontend-dev.md §6` 为唯一来源，足够；不另建手测文件。每个里程碑在前端交付说明（经 team-lead 汇总给 qa/docs）写：改动视图/模块、执行的 §6 条目、结果（通过/未通过/未执行）、未完成项、旧调用清零 grep 结果。
   - 若实际界面/入口与 §6 不一致，frontend-dev 在同一交付窗口更新 spec（§3–§6）；docs/qa 引用写法按 DOC-Q2：“步骤见 `docs/specs/frontend-dev.md` §6；执行结果以 qa-verify 报告与前端提交说明为准”。qa 需要可复制的分步清单可自行在 `tests/` 维护引用清单，不改前端文件。
   - T21（P4）全量回归的手测清单逐项打勾写入交付说明，并在 spec §6 末尾附归档小节，不新建文件。

---

## FE-Q3 前端对 kernel 的依赖确认（致 kernel）

**结论：`charIndex` 前端独立实现（`frontend/domain/charIndex.js`），不 require/import `server/` 任何模块，只按 UTF-16 `[start,end)` 契约；`DiagramLayoutDTO` 字段取自设计表 6-4b/表 6-3，`DiagramCheckReport.failedChecks` 的 6 个 id 取自设计表 6-8，前端只消费、不定义。以下 6 项请 kernel 最终确认。**

1. **charIndex 独立实现与契约**
   - 文件 `frontend/domain/charIndex.js`（P1 T3）；不跨端引用 `server/domain/*`；双方只遵守：输入 JS 字符串，`start/end` 为 UTF-16 码元、闭开区间 `[start,end)`，`source.slice(start,end) === text`，代理对计 2 个码元；`[a,b)` 与 `[b,c)` 相接不算重叠；零长、负区间、越界非法。
   - 前端导出：`utf16Length(text)`、`sliceByRange(text,start,end)`、`clampRange(range,textLength)`、`isValidRange(range,textLength)`、`rangesOverlap(a,b)`、`selectionToOffset(...)`、`offsetToRange(...)`（后两者为 DOM 选区→偏移适配，纯函数化后 Node 可测）。与 kernel `CharRange`（`length/isValidRange/overlaps/slice`）语义逐项对应，不共享代码。
   - 一致性保障：两套单测共用公开边界向量——`"😀".length === 2`、`"a😀b"` 切片、`[0,1)` 与 `[1,2)` 相接、零长、`start = reasonStart`、`end = reasonEnd`、`end = reasonEnd + 1`、全角/生僻字。建议 kernel 把 `charRange.test.js` 的输入-输出向量表同步给前端，各自断言。

2. **`DiagramLayoutDTO` 字段来源与前端用法**
   - 来源：设计表 6-4b（`final_doc_text.txt:475`）、表 6-3 I-7 与 `AnnotationService.saveAnnotationDiagram`（`:446`、`:448`）、`diagram_layouts` DDL（`:928`）。
   - 读（`PropositionVersionDTO.layout`、`FinalResultDTO` 布局、workspace 布局）：`DiagramLayoutDTO{ownerType, ownerId, layoutJson:{ nodes:{key,x,y}[], edges:{from,to,type}[], canvasW?, canvasH?, zoom? }, layoutVersion, renderedJson?, diagramHash? }`，前端只消费 `layoutJson` 与 `layoutVersion/diagramHash`，不构造外层字段。
   - 写（布局保存）：只传 `{ layoutJson:{ nodes, edges, canvasW?, canvasH?, zoom? }, layoutVersion? }`；响应按 `AnnotationDiagramVO{layoutJson,layoutVersion,diagramHash?,savedAt}`、`WorkbenchDiagramVO{adjudicationId,layoutVersion,diagramHash,savedAt}`。
   - 前端约定：`zoom ∈ [0.25, 4.0]`（25%–400%）；`canvasW/canvasH` 缺省取 `1000×720`（DB 默认）；图元语义固定（矩形=命题、●=S、○=A、+圆=J/M、框内/=I，BR-40）。坐标单位与 `key` 口径见确认项 2。

3. **`DiagramCheckReport.failedChecks` 6 个 id 来源与前端定位映射**
   - 来源：设计 §6.6 表 6-8（`:497-506`）与 kernel spec §3.8；前端不改名、不新增。
   - 6 个（冻结）：`BR-56.PROP_NODE_COUNT`、`BR-56.REL_NODE_COUNT`、`BR-56.EDGE_MATCH`、`BR-56.NO_ISOLATED`、`BR-87.ROLE_GRAPH`、`BR-56.EMPTY_DECLARATION`。
   - 前端 422 定位（`error.data` 为 `DiagramCheckReport` 时）：

| `failedChecks` id | 页面提示与定位 |
| --- | --- |
| `BR-56.PROP_NODE_COUNT` | “图中命题图元数（`layoutPropNodeCount`）≠命题数（`propositionNodeCount`）”，高亮 `GraphCanvas` 画布并显示双方计数，指引补画/删除图元 |
| `BR-56.REL_NODE_COUNT` | “关系图元数（`layoutRelNodeCount`）≠关系条数（`relationNodeCount`）”，定位 `RelationEditor`/关系列表 |
| `BR-56.EDGE_MATCH` | 列出 `missingEdges[]`/`dangling[]`，逐条点选定位节点/端点 |
| `BR-56.NO_ISOLATED` | 列出 `isolated[]` 命题 key，点击定位该命题并高亮原文与图元 |
| `BR-87.ROLE_GRAPH` | 展示 `roleGraph.roots[]`/`cycles[][]`（无根/多根/成环）说明，定位关系区调整支持/反对关系 |
| `BR-56.EMPTY_DECLARATION` | 定位空关系声明区（`declareNoRelation` + `noRelationReason` 去空白≥10 字），聚焦理由输入框 |

   - 展示顺序：先按服务端 `bizCode` 显示总提示（`VALIDATION_EMPTY_RELATION_NOT_DECLARED` > `VALIDATION_ROLE_GRAPH_INVALID` > `VALIDATION_DIAGRAM_INCONSISTENT`），再按 `failedChecks` 逐项列出；字段缺失时降级为只显示总提示 + `traceId`，不自行推断。
   - `failedChecks` 取处：F4 提交 422 的 `error.data`（设计 `:651`、TC-UC12-04a/b/c）；F3 来自 workspace warnings / `DiagramCheckReport`，只提示不阻断（T7/T11）。

4. **请 kernel 最终确认项（逐条答复即可）**
   1. **区间边界**：命题 `[start,end)` 须满足 `reasonStart <= start < end <= reasonEnd` 且 `reasonEnd` 为开区间（`end === reasonEnd` 允许、`+1` 拒绝）；越出理由区间 422 的 `data` 是否带 `issues`/`range`？
   2. **`layoutJson` 细节**：`nodes[].key` 命名空间（命题 key 用 `p1` 还是 `propCode`？关系节点 key 形态）；`x/y` 为画布像素（左上原点）还是归一化值；`edges[].from/to` 使用节点 key 且方向约定（`S(src→dst)` 的 from 为支持端）；`edges[].type` 取 `S|A|M|J|I`；`zoom` 越界服务端 422 还是裁剪；`canvasW/H` 缺省值是否 `1000×720`；`layoutVersion` 缺省值（0/1）与并发语义（失配 409？）。
   3. **`DiagramCheckReport` 子结构**：`isolated[]` 元素为命题 key 字符串还是对象；`missingEdges[]`/`dangling[]` 元素字段；`roleGraph.roles` 键、`roots[]`/`cycles[][]` 元素类型；`checks[].detail` 类型（string/object）；确认 `failedChecks` = 未通过且未 `skipped` 的 `checks[].id` 列表。
   4. **422 `data` 形状**：命题版本 `finalize`、关系提交的 422 是否统一 `data={issues:[{bizCode, propCode?, start?, end?, field?, message?}]}`（或 `ValidationReport`），字段名需能定位命题与区间；`VALIDATION_DIAGRAM_INCONSISTENT`/`VALIDATION_ROLE_GRAPH_INVALID` 时 `data` 是否为完整 `DiagramCheckReport`。
   5. **阻断/警告结构**：F3 `WorkspaceWarning` 字段（`code/message/target` 类型）；409 `CONFLICT_PENDING_ITEMS` 的 `data.blockingItems[]` 字段（阻断类型 `PENDING_RELABEL/PENDING_TIE/PENDING_EXPERT`、`targetKey` 是命题 key 还是关系 key/relCode，前端需 `targetKey` 做跳转清零）；`granularityHint` 字段名与结构（只展示不预选）。
   6. **key 对齐**：`EndpointRef{kind:'PROPOSITION'|'RELATION', ref}` 的 `ref` 与 `layoutJson.nodes[].key`、`relations[].relCode` 是否同一命名口径；关系提交后 `relCode` 与个人草稿临时 key 的对应规则。

5. **确认后的落地**：kernel 答复后由 frontend-dev 把最终字段/口径写入 `docs/specs/frontend-dev.md §4`；未确认前 mock 严格按表 6-4b/表 6-8 现有字段构造并用单测锁定，不新增字段。

---

## FE-Q4 旧标注数据回归分工（致 db）

**结论：db 提供迁移后夹具/数据（建议 1 份脱敏 JSON 快照）与只读兼容视图（如需，供 backend 过渡）；frontend 只负责用真实旧文书验证 `charIndex`/`getSelectionRange` 回环（T3）并消费 HTTP DTO；前端不写 migration/fixture/SQL，也不直接依赖 DB 视图。P1 旧页面依赖 backend 的旧只读适配，不等 db 视图结构。**

1. **分工**
   - db-migration：`database/schema_v2.sql`、`migrations/`、`fixtures/`、旧表迁移/归档、旧只读兼容视图（若 backend P1 需要）、对账报告；测试库 `argument_annotator_v2_test` 的种子/夹具。
   - frontend-dev：`frontend/domain/charIndex.js` 与 `frontend/tests/charIndex.test.mjs`；用迁移后真实旧文书（经运行后端页面 + db 提供的 JSON 快照）验证框选/高亮/检索/图示定位无漂移；不写 SQL、不改 `database/`。
   - qa：测试库自动化断言与 L5 回归（`tests/frontend/`）；与前端手测互相独立。

2. **需要 db 提供的迁移后旧文书数据（只读快照，前端不连库）**
   - 建议 db 在 `database/fixtures/` 或交付附件给一份 `legacy-docs.sample.json`（放交付说明附件路径亦可），每份含：
     - `documentId`、`docCode`、`title`；
     - `sourceText`（原样，保留 `\n` 与空行；至少 1 份含 emoji/生僻字代理对）；
     - `textLengthUtf16`（与 `documents.text_length_utf16`、`/documents/parse` 返回一致）；
     - `reasonStart`、`reasonEnd`（迁移后值）；
     - 旧标注：`propositions[{propCode?, text, start, end, primaryType?, secondaryType?}]`、`relations[{relCode?, typeCode, endpoints}]`，标注来源表（旧表或迁移目标表）；
     - 对照说明：每条命题是否 `sourceText.slice(start,end) === text`，已知漂移清单及原因；
     - 旧任务→`task_documents` 映射：`taskId`、`taskDocumentId`、迁移后 `docState`。
   - 建议覆盖 3 类文书：① 普通多段裁判理由（含换行/空行）；② 含 emoji 或生僻字（代理对）；③ 含连续空行/空格（检验旧 `getSelectionRange` `<p>` 间 `+1` 漂移，`index.html:6435`）。
   - 敏感信息请脱敏，或使用项目已有的公开裁判文书；前端只在本地测试读取该 JSON，不提交新数据入库。
   - 前端收到后：写 `frontend/tests/charIndex-regression.test.mjs`（纯 Node 读 JSON，不连库），断言 `utf16Length` 与每条旧 `start/end` 切片回环；db 确认存在的漂移记为 `test.todo` 并在交付说明注明；手工在旧页面核对高亮位置。若 db 无法给 JSON，退而用测试库经运行后端页面手测，前端不写数据库连接代码。

3. **只读展示需要的字段 / 是否等 db 迁移视图**
   - **不等视图结构**：前端永远只通过 HTTP DTO 取数。P1 旧页面仍走旧 `GET` 路由（`/tasks/:id/annotations`、`/final`、`/review` 等），由 backend 通过其兼容适配/视图提供原 DTO 形状（`sourceText`、`propositions`、`relations`、标签）；若 backend P1 需要 db 的旧表只读或兼容视图（backend spec §4 P1 待确认项），属 db↔backend 接口，前端只验收 JSON 形状不变。
   - **P3 结果只读查阅（T16，`GET /tasks/:taskId/documents/:documentId/result` → `FinalResultDTO`）前端所需展示字段**：
     - 原文：`sourceText`（原样，保留换行/空行）及文书元信息（`docCode/title`）；
     - 最终命题集：每个命题 `propCode`/`text`/`start`/`end`/类型码或类型名；
     - 最终关系集：`relCode`/`typeCode`/`endpoints`，空关系声明标志 `declareNoRelation` 与 `noRelationReason`；
     - 布局：`layoutJson{nodes,edges,canvasW,canvasH,zoom}`（优先存证布局；缺失时用确定性布局并提示“无存证布局”，不读 localStorage `positions`）；
     - 指南版本文本快照（`v1.2`）、`diagramHash`/`snapshotHash`（展示用）；
     - 只读状态与查阅不产生任何编辑/提交入口（BR-66）。
   - DB 侧只需保证迁移后可查（backend 查询职责，前端只按 DTO 验收）：`documents.source_text` 不裁剪、`documents.reason_start/reason_end`、迁移后的 `propositions`/`relations`（旧数据行可读）、`unique_proposition_sets`/`unique_relations`（裁定后）、`diagram_layouts`（`owner_type='UNIQUE_RELATION_SET'`，含 `layout_json/canvas_w/canvas_h/zoom`）。
   - 旧标注数据回归点：标注页/结果页高亮位置正确（回归 `loadFinalAnnotations` 5743、`loadAnnotations` 5760、`normalizeDiffText` 5788 相关逻辑）；全文检索与图示定位使用同一偏移换算无 ±1 漂移（`doSourceSearch` 6400）。

4. **协作节奏**
   - db 在 P1 交付迁移与夹具后，将 JSON 快照 + 已知漂移说明经 team-lead 转 `frontend-dev`；前端 T3 在一个工作批次内完成回归并在交付说明写结果（通过/漂移项）。
   - 测试库 `argument_annotator_v2_test` 的自动化由 qa 维护；前端不连测试库，手测用运行后端指向的演示/开发库（`argument_annotator_v2` 或团队约定演示实例），不要求前端建库或执行迁移命令。

---

## FE-Q5 术语/文案/口径交接（致 docs）

**结论：需 docs 登记/回写的项与前沿期见下表；`docs/specs/frontend-dev.md §6` 可作为手测路径来源（引用写法按 DOC-Q2），不另建手测文件；P2–P4 用户可见变化已列在第 2 条，供用户手册与文档验收引用。**

1. **术语/文案/口径变化交 docs（登记或回写）**

| 项 | 现状/旧口径 | 前端 P2–P4 实现口径 | docs 动作/落点 | 分期 |
| --- | --- | --- | --- | --- |
| 二级标签 `SM-C` | 历史文档/对照中与 `GM-C` 混用 | 指南类型、标签目录、命题标签选择一律显示 `SM-C`（不出现 `GM-C`） | 回写 `<需求>/_src/02`（RID-F1-09）与用例相关 BR 归并说明；测试/前端/手册一律 `SM-C` | P3（T8 起） |
| 指南版本 `v1.2` | 文档/用例中 v1.1 与 v1.2 混用 | 创建页“标注指南 v1.2”、导出默认文件名 `…_论证标注_v1.2`、导出记录展示指南版本；不再使用 v1.1 | 回写 SRS/用例（关 TBD-01）；软件/手册按 v1.2 | P2（T7/T8） |
| 指南管理入口“仅原型有” | 原型有独立指南管理，现状仅标注页内嵌标签启用/删除按钮（`index.html:6594/6609`） | P2 T8 移除标注页内嵌写按钮（改只读展示已发布 v1.2 类型）；独立指南管理页 T19（P4，`POST /guides…`）管理员可见 | **只登记**（表外登记：现状/原型差异）；用户手册 P4 按实际实现写入口，不提前写未上线页面 | P2 移除内嵌；P4 新增页 |
| 登录页免密文案矛盾 | `index.html:2786` “演示版 · 免密登录”、`:2793` “任意密码或留空”，与 bcrypt 校验矛盾 | T19 改为“初始账号/密码登录、首次登录请修改密码”，密码必填；示例账号快捷登录仍调 `POST /auth/login` 用初始密码 | **只登记**，不回写基线；文案修正归 frontend；`docs/setup.md`/用户手册一律写“初始账号密码登录、首登改密”，不写免密 | 登记 P0.5；修正 P4（T19） |
| 四阶段替代两阶段 | 旧页两阶段语义（“裁定结果/保存裁定结果”“阶段一明细·双人切割比对（指南 §3 步骤一）”，`index.html:3445`） | T8–T12 改为四阶段（命题标注→命题裁定→关系标注→关系裁定），移除双人切割比对/阶段一 UI 与 `getReview` 切割请求 | 回写用例 v1.1、SRS v1.2（P2）；用户手册按四阶段重写操作步骤 | P2–P3 |
| 多文书/任务容器界面 | 旧“一任务一文书”、任务级分配 `assignees/adjudicatorIds` | T13：文书入池（数据池选文书）→创建任务（容器）→“我的任务”按 `task_documents[]` 与 `docState` 展示；成员/角色到文书级（ANNOTATOR/ADJUDICATOR，每文书恰 1 裁定员）；旧单文书任务兼容打开 | 回写四阶段/9 态/11 态/多文书（P2）；用户手册更新任务创建与“我的任务”说明 | P2（T13，F2 冻结后） |
| 权限与导出入口 | 现 `canExport = isCreator` 前端派生（`index.html:4466` 附近） | T15 起按 `/auth/me` 的 `canExport`（缺失按 `false`）显隐导出入口；管理员“用户管理”新增“授权导出”（`PUT /admin/users/:id/can-export`）；下载仅 `canExport=1` 或任务创建者，无权限 403 `FORBIDDEN_CANNOT_EXPORT`；旧 `/exports` 静态目录下线 | 回写权限矩阵/下载权限（P3）；用户手册写“授权导出”操作与受控下载 | P3–P4 |
| 导出能力与格式 | 仅 JSON/Excel/SVG（`index.html:7109-7113` 附近），上传本地 `positions`，`window.open` 下载 | T15：JSON/EXCEL/SVG/PNG/JPG、任务级导出与导出记录/受控下载、布局取服务端快照（不接受 `positions`）；界面显示“Excel/PNG/JPG”对应代码值 `EXCEL/PNG/JPG` | 回写 UC-14/表 6-3；用户手册更新导出格式与记录说明 | P3（T15） |
| 图示能力与图元语义 | 缩放 50%–250%（`index.html:6949/6967` 附近）、图元语义无用户说明 | T7/T11：25%–400%（滚轮/按钮/复位）、图元语义“矩形=命题、●=S、○=A、+圆=J/M、框内/=I”、点击图元定位原文/点击命题高亮图元、图元数≠命题数仅提示、只读态禁拖拽/保存 | 回写/用户手册图示操作与语义说明（表 3-4、BR-40/41） | P2–P3 |
| 草稿与恢复 | `annotate_draft_*`/`adjudicate_draft_*`/`ui_state` 存 localStorage | B5：新工作台不迁移旧草稿内容，改用服务端草稿+版本（`baseVersion` 乐观锁）；仅保留 `auth_token` 与 UI 偏好（列宽/折叠）；首次进入可提示“已改用服务器草稿” | docs 登记（用户手册写“草稿保存在服务器、按版本保存”） | P2 |
| 旧接口 410 提示 | 旧页无统一 410 处理 | 旧调用清零后后端启用 410；新页面统一 `ErrorBanner`“功能已升级，请刷新页面重试”，不向用户暴露旧路径；写入 `traceId` 便于排查 | 回写旧接口 410 说明（P2/P3）；用户手册不列旧接口 | P2–P3 |
| 裁定口径（用户可见） | 旧页“并排比对+逐项裁定”、阶段一差异比例 | 前端不自动判定/不自动比对/不预选版本/不计算 10% 差异度，仅展示 `granularityHint`/warnings；单版本也走通；关系裁定阻断项（`PENDING_RELABEL`/`PENDING_TIE`）未清零 409 列 `blockingItems`，`PENDING_REMAP` 仅 warning；空关系须 `declareNoRelation` + 理由≥10 字 | 按设计回写（P2–P3）；用户手册按此描述（BR-44/48/56） | P2–P3 |
| 教学系统现状与文案 | 静态占位；“发布练习”仅 `notify('练习已发布（演示）。')`（`index.html:4062`）；页面写“正确率 = 标签一致率 × 70% + 关系一致率 × 30%”，与“机器只出差异不判对错、教师复评双轨、10% 差异度只提示”矛盾；`listPractice/publishPractice` 仅声明未调用 | T18（P4）实现教师练习管理（组卷、标准答案版本、发布/下架）、学生作答与差异查看（不判对错）、教师复评（机器差异与人工结论双轨）、统计导出（CSV/PDF）；teacher/student 与生产四角色隔离，学生端不展示生产入口；删除 70%/30% 文案 | P4 前文档/手册一律标“教学系统为规划/占位”；P4 按实际实现写并回写教学口径；70%/30% 文案不进入手册 | P4（T18） |
| 部署/模块化（用户不可见，setup 需同步） | 单文件 `frontend/index.html` 由 `server/app.js:40` 静态托管 | P1–P3 原生 ESM，`npm start` 托管方式不变；P4 T20 `npm --prefix frontend run build` 产物 `frontend/dist`，托管目录由 team-lead 协调后端调整，`API_BASE=''` 同域部署 | docs 在 P4 更新 `docs/setup.md`/`README.md` 的运行方式；不提前写构建步骤已生效 | P4（T20） |
| `?mock=1` | 无 | 仅开发/联调/演示开关（`?mock=1` 或 `localStorage.laas_mock=1`），默认关闭，非用户功能 | 不入用户手册/基线；仅 qa 报告与联调说明标注 | P1–P4 |
| API 字段口径（与 backend 清单合并去重） | — | `/auth/me` 含 `roles[]`/`teachingRole`/`canExport`；任务/我的任务含 `task_documents[]`（`documentId, docState, myRoles`）；旧 `GONE_*` 含新登记 `GONE_USE_VERSIONED_ANNOTATION_API`（设计补充/待回写）；旧接口 410 分批见 FE-Q1 | docs 按 backend 清单与本文 FE-Q1 回写/登记，不重复登记两份 | P2–P3 |

2. **P2–P4 用户可见变化（供用户手册/验收引用）**
   - **P2**：四阶段工作台（命题标注→命题裁定→关系标注）；命题框选→草稿自动保存（`baseVersion`）→定版（`Idempotency-Key`）；命题裁定并排只读比对（单版本也展示）、不预选版本/不自动判定；图示 25%–400%、拖拽平移回写、点击图元定位原文/点击命题高亮图元；旧标注页“阶段一明细·双人切割比对”和“标签启用/删除”按钮移除，标签只读展示 v1.2 类型；多文书任务/我的任务按文书 `docState` 展示（T13 解锁后）；错误提示统一（409 刷新重载、422 定位到命题/图元/校验项、403 无权限、410 已升级）；旧 localStorage 草稿不再恢复，改服务器草稿。
   - **P3**：新增关系裁定工作台（阻断清单清零、空关系显式声明+理由≥10 字、专家裁决登记/回填/撤回、唯一命题集修订面板（新建/删除/合并/改边界/改类型，`changeReason≥10` 字）、`granularityHint`/warning 仅提示）；导出页切任务级导出（5 格式、导出记录、指南版本、按 `canExport` 显隐、无本地 `positions`）；结果只读查阅页（只读复用图示，无任何编辑/提交入口）；旧导出页/旧裁定页/旧结果页退场。
   - **P4**：教学系统可操作（教师组卷/标准答案版本/发布下架、学生作答与差异查看、教师复评双轨、统计导出 CSV/PDF；学生端无生产入口）；登录文案去除“免密/任意密码”（初始账号密码登录、首登改密）；独立指南管理页（`POST /guides…`，旧 `POST /labels`、`DELETE /labels/:code` 退场）；用户管理“授权导出”；Vite 构建产物 `frontend/dist` 部署（`npm start` 运行形态不变）；全量回归与手测清单归档（T21）。

3. **手测路径来源与交付**
   - **确认**：`docs/specs/frontend-dev.md §6` 足够作为手测路径唯一来源，不另建手测文件；当前 §6 已含 P1–P4 手测路径、字符索引验证点、图示交互验证点、角色权限与自动检查。P2–P4 若实际文件名/入口/视图有微调，frontend-dev 在同一交付窗口更新 spec（§3–§6），docs 无需维护第二份步骤。
   - **引用写法**（按 DOC-Q2 固定）：“步骤见 `docs/specs/frontend-dev.md` §6；执行结果以 qa-verify 报告与前端提交说明为准”。不要把“计划手测”写成“已通过”。
   - **交付节奏**：每里程碑前端交付说明含改动视图/模块、接口状态、执行的 §6 条目与结果、未完成项、旧调用清零 grep 结果；T21 全量手测清单逐项打勾写入交付说明，并在 §6 末尾附“归档清单”小节（不新建文件）。
   - **需 docs 先登记的表外项（摘要）**：登录页免密文案矛盾（现状前端缺陷，T19 修正）；指南管理仅原型有（P2 移除内嵌写、P4 新增独立页，按实际实现写手册）；教学系统当前占位/演示（P4 实现）；v1.2 / `SM-C` / 四阶段 / 多文书 / 权限与导出按已裁决口径回写，不改设计正文。frontend-dev 不直接修改任何 `docs/` 其他文件。
