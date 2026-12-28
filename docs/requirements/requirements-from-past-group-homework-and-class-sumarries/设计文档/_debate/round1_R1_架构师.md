# Round 1 · R1 架构师独立草案：体系结构与模块划分、架构选择与理由

> 角色：R1 架构师（第 56 组《法律论证标注与教学支持系统》）。范围：仅架构方案（评分项 1、2），不写对象职责、接口签名、顺序图、ERD 细节（归 R2/R3/R4）。
> 已确认决策 D1–D4 按 `round0_brief.md:37-47` 执行，本文不推翻。指南版本按 v1.2（`round0_brief.md:47`）。证据格式：路径:行号 或 RID/UC/BR。未核实项标“待核实”。

## 0. 现状一句话（作为改造起点）

后端是 Express 4 单体：`server/app.js:9-18` 引入 10 个路由文件，`:43-64` 挂载；10 个路由文件全部直接 `require("../db")` 并内联 SQL（`routes/*.js` 中 `../db` 引用计数 10），业务规则散落在路由处理器与 `utils/finalVersion.js`、`utils/extract.js` 中；前端为 7405 行单文件 `frontend/index.html`（`wc -l`；`createApp` 在 `:4384`，视图以 `v-if="currentView === ..."` 切换于 `:2928-3990`）；数据库 12 张表（`database/schema.sql:27-253`），无测试、无 CI、无 lint（`round0_brief.md:79`）。

---

## 1. 目标体系结构

### 1.1 分层图（Mermaid）

```mermaid
flowchart TB
  subgraph EXT["外部依赖（系统边界外）"]
    IDP["学校统一身份认证 I-AUTH-01（只读身份）"]
    EDU["外部教学平台 I-CLASS-01（只读班级/成员）"]
    FS[("文件系统：原件只读留存 / 导出产物")]
    BR["浏览器 Chrome/Edge 最近两个大版本"]
  end

  subgraph FE["前端视图层 frontend/（Vue 3 SFC + Vite）"]
    V["views/ 视图"]
    C["components/ 原文区·命题列表·关系编辑·论证图示·裁定面板"]
    A["api/ client + 分模块客户端"]
    S["stores/ session·annotate·adjudication·teaching"]
    DF["domain/ charIndex·relationExpr·graphLayout"]
  end

  subgraph BE["后端 server/（Express 4 模块化单体，单进程/可 cluster）"]
    subgraph L1["REST 接口层 api/：薄控制器（参数校验、鉴权、HTTP 映射）"]
      R0["/api/v1/auth · users · admin"]
      R1["/api/v1/guides"]
      R2["/api/v1/tasks · documents"]
      R3["/api/v1/annotations · relations · graph"]
      R4["/api/v1/adjudications · expert"]
      R5["/api/v1/exports · results"]
      R6["/api/v1/teaching"]
    end
    subgraph L2["应用服务层 modules/"]
      MG["guide 指南版本"]
      MT["task 数据池·任务·分配·状态机"]
      MA["annotation 命题/关系标注与结果集"]
      MJ["adjudication 并排·命题裁定·关系裁定·专家"]
      ME["export 快照·导出·只读查阅"]
      MTE["teaching 练习·作答·比对·统计"]
      subgraph K["kernel/ 公共内核（不依赖任何业务模块）"]
        KI["identity 认证与权限策略"]
        KA["audit 审计 9 类事件"]
        KF["files 上传解析·只读快照"]
        KN["notify 站内通知"]
        KT["tx 事务·幂等键·乐观锁"]
        KH["http 响应包·错误码·traceId"]
      end
      DM["domain/ 纯领域规则：区间重叠·关系判重·嵌套端点·角色推导·区间映射"]
    end
    subgraph L3["数据访问层 infra/：每模块 repository（mysql2 参数化，仅此处写 SQL）"]
      RP["guide / task / annotation / adjudication / export / teaching / kernel repositories"]
    end
  end
  DB[("MySQL 8 · argument_annotator")]

  BR --> V
  V --> C
  V --> S
  S --> A
  C --> DF
  A -->|"REST + JSON / HTTPS"| L1
  R0 --> KI
  R1 --> MG
  R2 --> MT
  R3 --> MA
  R4 --> MJ
  R5 --> ME
  R6 --> MTE
  MG --> DM
  MT --> MG
  MA --> MT
  MJ --> MA
  ME --> MA
  ME --> MT
  MTE --> MG
  MTE --> DM
  MG --> RP
  MT --> RP
  MA --> RP
  MJ --> RP
  ME --> RP
  MTE --> RP
  K --> RP
  RP --> DB
  KI -.-> IDP
  MTE -.-> EDU
  KF --> FS
```

### 1.2 文字层次图（防渲染失败）

```text
[浏览器]
   │ HTTPS / REST+JSON
   ▼
┌──────────────────────────── 前端视图层 frontend/（Vue 3 SFC + Vite 构建）────────────────────────────┐
│ views/  components/  stores/  api/  domain/                                                         │
└───────────────────────────────────────────┬─────────────────────────────────────────────────────────┘
                                            ▼
┌──────────────────────── 后端 server/（Express 4，模块化单体）───────────────────────────────────────┐
│ REST 接口层 api/：路由 + 参数校验 + 鉴权挂载 + HTTP 响应映射（不含业务规则、不写 SQL）              │
│        │                                                                                            │
│ 应用服务层 modules/：guide │ task │ annotation │ adjudication │ export │ teaching                   │
│        │  + kernel/：identity · audit · files(解析/快照) · notify · tx(事务/幂等/乐观锁) · http      │
│        │  + domain/：纯函数规则（无 I/O，可单测）                                                    │
│        ▼                                                                                            │
│ 数据访问层 infra/：各模块 repository（唯一允许出现 SQL 的位置）                                     │
└───────────────────────────────────────────┬─────────────────────────────────────────────────────────┘
                                            ▼
                                     MySQL 8（单库，模块表所有权见 §2、§4）

外部：统一身份认证(I-AUTH-01) ◀── kernel.identity；外部教学平台(I-CLASS-01) ◀── teaching 适配器；
      文件系统 ◀── kernel.files（原件只读、导出产物、快照）；站内通知在 kernel.notify 内部实现（I-NOTIFY-01）。
```

### 1.3 外部依赖与系统边界

| 外部实体 | 方向 | 接口 ID | 承接位置 | 边界声明（不做什么） |
|---|---|---|---|---|
| 学校统一身份认证 | 入 | I-AUTH-01（`需求/_src/02_功能需求_F1-F3.md:33`） | `kernel/identity` 适配器 | 只读消费身份与角色，不存明文密码；本期未接通前保留本地 JWT 作为过渡适配器（现状 `routes/auth.js:35-100`） |
| 外部教学平台（班级/成员） | 入 | I-CLASS-01（`02_功能需求_F1-F3.md:34`） | `teaching` 外部适配器 | 只读引用 `class_id`，不建班、不加人、不分组（D-14，`04_非功能与附录ABC.md:194`） |
| 法院/法学院文书库 | 入 | I-FILE-IN-02（`02:36`） | `task` 文书导入 + `kernel.files` 解析 | 本期只做文件导入与粘贴，不接法院数据接口（`用例/07_第2章_系统概述与边界.md:35`） |
| 文件系统/对象存储 | 双向 | I-EXPORT-PROD-01 / I-EXPORT-TEACH-01（`02:38-39`） | `kernel.files`（原件、导出产物、快照） | 原件只读留存；导出记录只增不删 |
| 站内通知 | 内部 | I-NOTIFY-01（`02:40`） | `kernel/notify` | 不接短信/邮件/IM；失败重试不阻塞主流程（RID-G-03） |
| 审计后台/运维监控 | 出 | I-LOG-01（`02:41`） | `kernel/audit` 只写 + 管理员只读查询 | 不提供审计管理后台界面，只保留现有只读查询（`routes/admin.js:122`） |
| 论证模型训练 | 范围外 | — | — | 只产出数据（`用例/07:36`） |

### 1.4 模块依赖方向（DAG）与 D2 四阶段下的边界

```mermaid
flowchart LR
  K["kernel + domain（不含业务）"]
  G["guide"]
  T["task"]
  AN["annotation"]
  AJ["adjudication"]
  E["export"]
  TE["teaching"]
  G --> K
  T --> G
  AN --> T
  AJ --> AN
  E --> AN
  E --> T
  TE --> G
  TE --> AN
  TE --> K
```

箭头为“依赖/调用”方向。核心结论：

1. **依赖是 DAG，无环**：`kernel/domain ← guide ← task ← annotation ← adjudication`，`export` 只读 `annotation/task`，`teaching` 只读 `guide/annotation`。任何模块都不反向依赖 `adjudication` 或 `export`。
2. **D2（四阶段）的边界切法：按“过程 vs 结果集”切，而非按阶段切。**
   - `adjudication` 拥有“裁定过程”聚合：并排视图数据、裁定会话、逐条决策、理由、专家裁决登记与回填（UC-10～UC-13）。
   - `annotation` 拥有“结果集”聚合族：个人命题集、**唯一命题集**、个人关系集、**唯一关系集**，以及它们的结构不变量（不重叠、索引合法、判重键、嵌套端点、个人命题→唯一命题的区间映射与“待重映射”标记，BR-84/RID-F4-05/06）。
   - 流程：① 命题标注（annotation 写个人命题集）→ ② 命题裁定（adjudication 收集决策，经 `AnnotationResultPort.commitUniquePropositionSet(tx, …)` 让 annotation 在同一事务内落唯一命题集）→ ③ 关系标注（annotation 读**自己拥有的**唯一命题集作为基线）→ ④ 关系裁定（adjudication 硬校验后经 `commitUniqueRelationSet(tx, …)` 落唯一关系集）。
   - 因此 `annotation` 读取唯一命题集时**不需要依赖 `adjudication`**，环被打断；`adjudication` 不直接写 `propositions/relations/annotation_versions`（现状反例：`routes/adjudications.js:113-119` 在事务内调用 `utils/finalVersion.js` 重建最终版并回写 `tasks.adjudicated`，目标改为端口调用 + `task.WorkflowPort` 迁移状态）。
3. **状态机唯一所有者是 `task`**：文书级状态迁移只能经 `task.WorkflowPort.apply(tx, taskDocumentId, event, actor)`；`annotation/adjudication/export` 在完成里程碑时调用它，`task` 不反向 import 任何业务模块。现状反例：`routes/tasks.js:546,633,743`、`routes/annotations.js:250`、`routes/adjudications.js:125` 各自 `UPDATE tasks SET ...`。
4. **D2 的架构连锁点**（细节交 R2/R4 落条目）：关系标注基线由“个人定版命题集”改为“唯一命题集”，影响 UC-06～UC-12、RID-F3-08/F3-16（`02:172,180` 仍写“全部关系提交后转待命题裁定”）、RID-F4-07/F4-11（`03:32,36`）及 `用例/00:65-77` 的状态词表；`task` 状态机需在“待命题裁定”之后表达“关系标注中 / 待关系裁定”子阶段（命名待 R2 确认）。

### 1.5 前端单文件拆分目标与时机

现状：`frontend/index.html` 7405 行，Vue 3 CDN + axios，`setup()` 返回 300+ 符号（`:4278`、`:4384`、`:7340-7405`），视图按 `currentView` 切换（`task` `:2928`、`tasks` `:3163`、`user-admin` `:3219`、`audit-logs` `:3264`、`my-tasks` `:3327`、`annotate/result` `:3367`、`arbitrate` `:3628`、`reannotate` `:3846`、`export` `:3990`）；后端以静态目录托管（`server/app.js:40`、`docs/setup.md:92`）。

| 目标目录 | 内容 | 拆分时机 |
|---|---|---|
| `frontend/src/api/` | `client.js`（token、401 处理、traceId、统一错误映射）+ `auth/task/annotation/adjudication/export/teaching/guide.js` | **P1**：最先拆、零 UI 改动，单文件内改为引用外置模块（Vite 多入口或直接 ESM 引入），降低后续风险 |
| `frontend/src/domain/` | `charIndex.js`（UTF-16 `[start,end)`）、`relationExpr.js`（S/P 表达式与嵌套）、`graphLayout.js` | **P1**：与后端 `domain/` 共用测试向量，锁定字符索引契约 |
| `frontend/src/components/` | `SourceTextViewer`、`PropositionList`、`RelationEditor`、`ArgumentGraph`、`AdjudicationPanel`、`ExportDialog`、`AppShell` | **P2**：先拆标注工作台（命题+关系+图示，UC-06～UC-09），再拆裁定页（UC-10～UC-12） |
| `frontend/src/stores/` | `session`（用户/权限/导航）、`annotate`、`adjudication`、`teaching`（Pinia） | **P2 起**随组件迁移逐步抽出；**P4** 收口 |
| `frontend/src/views/` | 指南管理、创建任务、已创建任务、我的任务、命题标注、关系标注、冲突裁定、导出/查阅、教师练习管理、学生练习、评阅与学情、管理（对应 SRS 3.1.1 视图表 `02:9-21`） | **P4**：完成剩余视图与教学两视图 |

拆分纪律：不做一次性重写；每阶段保持 `npm run build` 产物由后端托管（过渡期 `app.js:40` 同时指向旧 `frontend/index.html` 与 `frontend/dist`），每拆一个视图附“行为对照清单”（路由、按钮、接口调用一致）作为验收。

---

## 2. 模块职责表

> “允许调用”仅列跨模块公开端口；`kernel/*`、`domain/*`、自身 repository 默认可用，不再逐格重复。“禁止”为硬约束，由依赖 lint 与评审检查。

| 模块 | 职责 | F / UC / RID 范围 | 对应现有 `routes/*.js`（文件:行） | 允许调用的其他模块 | 明确禁止 |
|---|---|---|---|---|---|
| `guide` | 指南版本导入/解析/人工校正/发布锁定/停用；维护命题类型（GM/SM/GF/SF 及子类，IS/Non 只登记）、关系类型 S/A/J/M/I、图示规范；对外提供按版本只读类型目录；默认版本 v1.2 | F1；UC-01、UC-02；RID-F1-01～12；BR-01～08 | `routes/labels.js:9,35,50`（GET/POST `/labels`、DELETE `/labels/:code`）；`routes/tasks.js:134`（GET `/tasks/:id/labels` 读 `labels_json` 快照）——现状仅全局 `labels` 表，**无版本管理** | 无业务模块（只依赖 kernel/domain） | 调用其他 5 个业务模块；修改已发布版本（RID-F1-04）；任务运行时增删类型；route 直写 SQL |
| `task` | 文书数据池 `documents`（导入/解析/理由区间提取与校正/哈希查重）；任务 `tasks`（绑定指南版本、案例信息、专家开关）；`task_documents` 与每文书独立分配（标注/裁定，拒绝兼任，BR-10/50）；文书级状态机（8 态 + D2 子阶段）；进度、变更日志、终止、我的任务 | F2；UC-03、UC-03.1、UC-05、UC-06 前置（RID-F2-17）；RID-F2-01～17；BR-09～20、BR-50 | `routes/tasks.js:119,134,162,185,366,389,474,563,650,756`（全部 10 条）；`routes/documents.js:20,53`（`/documents/parse`、`/documents/extract-reason`）；`utils/extract.js:159` | `guide`（只读已发布版本目录，创建时快照绑定） | 调用 `annotation/adjudication/export/teaching`；直接删改 `annotation_versions/propositions/relations/adjudications/exports`（现状反例 `routes/tasks.js:423-432`）；替其他模块改状态 |
| `annotation` | 命题标注（草稿、区间/重叠/类型校验、自动编号、删除合并重排）；个人命题定版只读快照（UC-07）；**唯一命题集**持久化与不变量（由 adjudication 经端口触发，含个人→唯一区间映射、待重映射/待重标标记）；关系标注（以唯一命题集为基线：端点、类型、嵌套、版本内判重、J/M 二选一、待重标）；关系提交；图示数据（布局回写、图元语义、角色推导提示级校验） | F3；UC-06～UC-09；RID-F3-01～17（F3-08/F3-16 随 D2 改写）；BR-21～43、82、84、87 | `routes/annotations.js:29,99,177`（GET/PUT `/tasks/:id/annotations`、POST `/:id/annotations/submit`）；`:265` GET `/:id/final`（迁 `export`）；`:331` GET `/:id/review`（迁 `adjudication`）；`utils/finalVersion.js:122`（迁 `domain`+端口实现） | `task`（成员/分配查询、`WorkflowPort`）；`guide`（只读类型目录） | **调用 `adjudication`**；直接写 `tasks` 状态列（经 `WorkflowPort`）；写 `adjudications/exports` 表；读取他人未定版标注（BR-09/27）；直接写他模块表 |
| `adjudication` | 并排展示（命题裁定/关系裁定两视图，只读、不判差异、单版本也走裁定）；命题裁定（采纳/重标/合并/新建，动作驱动理由≥10 字）→ 经端口提交唯一命题集；关系裁定硬校验（唯一命题集已形成、类型/嵌套/图元数/孤立/无根多根成环、空关系声明、判重键、未清零阻断）→ 经端口提交唯一关系集；专家裁决登记/回填/超时挂起；裁定记录（人/时间/对象/理由/结果） | F4；UC-10～UC-13；RID-F4-01～14；BR-44～60、82～84 | `routes/adjudications.js:10`（POST `/tasks/:id/adjudicate`，现状把命题与关系裁定混在一次 `decisions` 中 `:13-95`）；`routes/annotations.js:331`（GET `/:id/review`，含硬编码 `diffRatio: 0` 的 `cutComparison` `:390-414`） | `task`（`WorkflowPort`、成员查询）；`annotation`（`AnnotationQueryPort` 读候选版本与结果集、`AnnotationResultPort` 提交唯一集，**同一事务内**）；`guide`（只读目录） | 直接写 `propositions/relations/annotation_versions`（现状反例 `routes/adjudications.js:113-119`）；直接写 `tasks`；调用 `export/teaching`；自动判定差异或预选版本（BR-44/45） |
| `export` | 导出前冻结只读快照（唯一命题集/唯一关系集/指南版本/布局）；生成 SVG/PNG/JPG、Excel、JSON（必含字符索引与指南版本）；导出记录只增不改不删；重复导出复用快照；UC-15 只读查阅（成员校验、访问留痕）；`canExport` 校验 | F5；UC-14、UC-15；RID-F5-01～12；BR-61～68 | `routes/exports.js:559`（POST `/exports`，`:575` 校验已裁定，`:695-705` 写 `exports`，`:701` 硬编码默认 `v1.2`）；静态 `/exports`（`app.js:32`）；`routes/annotations.js:265`（GET `/:id/final` 迁入） | `task`（状态/成员、`WorkflowPort` 置“已导出”）；`annotation`（只读结果集端口）；`guide`（版本号） | 调用 `adjudication` 写路径；修改标注/任务数据；删除导出记录或产物；承载教学统计导出（D-15 归 `teaching`）；跳过快照直接读活数据 |
| `teaching` | 练习设计/标准答案版本（复用已裁定结果需去标注人信息或教师新标）/发布/下架归档/临时副本；学生作答（复用 `domain` 标注规则）；提交锁定、机器差异项（只列差异不判对错）、知识点定位、10% 颗粒度差异度（实现，参数 TBD）；教师复评双轨；四维统计、CSV/PDF 导出、针对性练习；教学通知 | F6；UC-16～UC-18；RID-F6-01～20；BR-69～80 | `routes/teaching.js:9,33`（GET/POST `/teaching/practice`，现状无角色/班级校验、无作答/比对/复评/统计） | `guide`（只读目录）；`annotation`（只读结果集端口，仅“复用已裁定结果”D-07）；`kernel.identity`（教学角色 + `class_id` 校验） | 读写生产 `tasks/task_documents/adjudications/exports`；回流正式数据集（本期无入口）；调用 `adjudication`；建班/加人（D-14） |

### 2.1 公共 kernel 子包职责（横切能力归属）

| kernel 子包 | 职责 | 对应现状 | 关联需求 |
|---|---|---|---|
| `kernel/identity` | 认证（JWT/统一身份适配器）、权限策略 `can(actor, action, resource)`：角色 + 任务/文书成员 + 归属 + `canExport`；`/auth`、`/users`、`/admin` 用户与授权 | `middleware/auth.js:13-61`、`routes/auth.js`、`routes/users.js`、`routes/admin.js:22-119` | RID-G-01；BR-10/50/73；D-12 |
| `kernel/audit` | `record(tx, {actor, action, entityType, entityId, before, after, result})`，9 类事件（RID-G-02），追加写；管理员只读查询 | 仅 3 处写入：`routes/admin.js:94,206`、`routes/tasks.js:446` | RID-G-02；BR-20/64/79 |
| `kernel/files` | 上传与解析（PDF/DOCX/TXT，multer 20MB，`unpdf`/`mammoth`）、原件只读留存、导出产物存储、**只读快照** `freeze()` | `routes/documents.js:20` 的解析段、`routes/exports.js:650-684` 写文件 | I-FILE-IN-01/02、RID-F5-02、BR-62/65 |
| `kernel/notify` | 站内通知（任务分配、裁定待办、专家回填超时、练习发布、临近截止、评阅完成），失败重试不阻塞 | 无（新增 `notifications` 表） | RID-G-03；I-NOTIFY-01 |
| `kernel/tx` | `withTransaction(fn)`、幂等键校验、乐观锁 `WHERE id=? AND version=?`、批量部分成功边界 | 各路由手写 `getConnection/beginTransaction/commit/rollback`（`routes/adjudications.js:97-140`、`routes/annotations.js:104-173`、`routes/tasks.js:394-470` 等） | RID-G-04；SRS 3.1.4 `02:54` |
| `kernel/http` | 统一响应包 `{code, message, data, traceId}`、错误码 401/403/409/422、参数校验中间件、全局错误处理 | `utils/response.js:1-11`（无 traceId，业务失败 HTTP 200+`code:1`）；`app.js:67-75` | SRS 3.1.4 `02:55` |

---

## 3. 架构决策记录（ADR）

### ADR-01　保留 Express 4，不迁移 Spring Boot

- **约束与目标**：D1 已拍板保留 Node/Express/MySQL/Vue3；现有后端 10 路由约 2900 行全部基于 Express（`server/package.json:23` `express ^4.19.2`，启动方式 `npm start` → `node app.js`，`README.md:36-43`）；目标是设计文档与代码一致、可分期落地。
- **备选方案**：(A) 重写为 Spring Boot，完全符合 SRS 原约束；(B) 双栈并存（新模块 Java、旧模块 Node）；(C) 保留 Express，按模块化单体重构。
- **决策**：选 C。技术栈口径统一为 Node 18+ / Express 4 / MySQL 8 / Vue 3；分层、DI（轻量手工注入）、校验、事务、OpenAPI 契约以 `kernel/*` 与 lint 补齐。
- **接受的代价**：没有 Spring 的 Bean 校验、声明式事务、成熟生态，需自建 `kernel/tx`、`kernel/http` 与边界 lint；团队要维护自研约定；Node 单进程并发模型需配合 cluster/连接池调优（现状 `server/db.js:10` `connectionLimit: 10`）。
- **如何检验**：部署清单只有 `npm start` 与 MySQL，无 JVM/Spring 构件；依赖 lint 禁止跨层/跨模块 import；SRS 一致性检查确认技术栈条目已改。
- **关联需求与现有代码证据**：SRS 需同步修改 `需求/_src/01_引言与总体描述.md:141`（2.4 约束 1 “Vue 3 + Spring Boot + MySQL”）、`需求/_src/04_非功能与附录ABC.md:26`（3.4 技术栈行）、`需求/_src/02_功能需求_F1-F3.md:37`（I-DB-01 协议“JDBC”改为 MySQL 协议/mysql2 连接池）；代码证据 `server/package.json:14-29`、`server/app.js:1-80`。

### ADR-02　模块化单体：按业务模块分目录，不按技术职责平铺，不拆微服务

- **约束与目标**：课程周期短、团队规模小、单机部署（SRS 2.4 `01:146` “本期不做高可用集群与容灾”）；但现状按技术职责平铺导致边界失守：`routes/tasks.js:423-432` 删除 `exports/adjudications/annotation_versions`，`routes/users.js:139-145` 同样跨表删除，`server/app.js:48-53` 三个路由器叠挂 `/tasks`，`routes/annotations.js:265,331` 把 export/adjudication 读模型混在标注路由。
- **备选方案**：(A) 维持 `routes/` 平铺只加 service 层；(B) 每模块独立微服务 + 独立库；(C) 模块化单体：`server/modules/<module>/{api,service,domain,repo,index.js}`，`index.js` 是唯一公开出口。
- **决策**：选 C。单可执行进程、单 MySQL 实例与单库；模块间只经对方 `index.js` 暴露的端口接口同步调用，共享同一数据库事务；用 ESLint `no-restricted-imports`/dependency-cruiser 强制：`api → service → repo`，禁止 `modules/A` 深层路径 import，禁止 `api` 与 `service` 直接 `require("../db")`，禁止跨模块 SQL 写表。
- **接受的代价**：不能独立扩缩容与独立发布；一个模块崩溃影响全进程；边界依赖人工约定 + 自动化检查，前期要多写端口与适配代码；`annotation` 聚合较重（见 §6）。
- **如何检验**：CI 中依赖检查通过（0 条违规 import）；抽查任一跨模块调用都经过 `index.js`；`server/routes/` 在 P2 结束后只剩薄控制器（单文件 <150 行，无 SQL 字符串）。
- **关联需求与现有代码证据**：评分标准“体系结构与模块划分”（`大作业设计文档评分要求.md` 目录内唯一 `.html` “评分标准”节）；模块名与 `用例/06_追溯矩阵.md:115-136`、SRS 附录 A.2（`04:90-96`）的 `guide/task/annotation/adjudication/export/teaching` 同名。

### ADR-03　任务与文书分离 + 独立数据池（D3）

- **约束与目标**：需求与 ERD 的粒度是“文书 × 指南版本 × 一组人员”（`用例/07:12`；SRS 数据字典“裁判文书”与“标注任务”分列 `04:149,135`）；RID-F2-07/08 要求**每份文书**至少 1 名标注、1 名裁定且不得兼任（`02:129-130`）；BR-50。现状 `tasks` 一表兼任任务与文书（`database/schema.sql:48-73` 含 `source_text/reason_text/reason_start/reason_end/labels_json/is_created/annotation_submitted/adjudicated/final_annotation_version_id`），`task_assignees`/`task_adjudicators` 无文书维度（`schema.sql:78-105`），且每任务至多 1 名裁定者（`schema.sql:101` `uk_task_adjudicators_task`），`routes/tasks.js:567` 直接拒绝 >1 名裁定者。
- **备选方案**：(A) 保持一表，仅加 `document_id` 冗余列；(B) 拆 `documents` 数据池 + `tasks` + `task_documents` + `task_document_assignments` 四表。
- **决策**：选 B。`documents` 独立于任务（全文、哈希、`reason_start/end`、解析元数据、来源、创建人）；`tasks` 只留任务属性（名称、`guide_version_id`、案例信息、专家开关、任务级状态、创建人、版本号）；`task_documents`（`task_id, document_id, seq, stage_state, version`）；`task_document_assignments`（`task_document_id, user_id, role=annotator|adjudicator, active, assigned_by, assigned_at`，唯一键 `(task_document_id, user_id)` + 服务端校验同一文书不得兼任，并约束每文书 1 名裁定者——是否允许多名裁定人由 R2 定，表结构按 1:N 设计）。标注版本、命题、关系全部改挂 `task_document_id`。现有 `tasks` 迁移：每行 → 1 条 `documents` + 1 条 `tasks` + 1 条 `task_documents`；`is_created=0` 映射为草稿文书池条目，`is_created=1` 映射为正式任务；`task_assignees`→标注分配、`task_adjudicators`→裁定分配；`labels_json` 迁移为合成指南版本 v1.2 的绑定。旧列保留一个阶段作只读兼容，P2 结束删除。
- **接受的代价**：迁移脚本与数据核对成本；查询多一层 join；前端“文档即任务”的心智与接口需改（`frontend/index.html` 任务/我的任务视图）；过渡期保留兼容视图。
- **如何检验**：迁移前后行数与人数对账（每任务标注人数、裁定人数不变）；同一任务挂 2 份文书、各自独立分配与独立状态（TC-UC03 新增场景）；同一人在同一文书上不能同时出现在两种分配中；DB 中 `tasks` 不再含 `source_text/reason_*`。
- **关联需求与现有代码证据**：`用例/07:12,34`；`需求/_src/02:129-130`；`database/schema.sql:48-105`；`routes/tasks.js:567,650-847`。

### ADR-04　公共 kernel 与横切能力下沉（服务端权限、审计、幂等/乐观锁、只读快照）

- **约束与目标**：RID-G-01 要求每个请求在服务端校验身份、角色、数据归属，越权一律拒绝并记审计；RID-G-02 要求 9 类审计事件（操作人、时间、对象、前后值、结果）；RID-G-04 要求提交/发布/导出/裁定等写操作使用幂等键与乐观锁；RID-F5-02 要求导出前生成只读快照（`04:63-66`；`03:65`）。现状：`annotations/adjudications/labels/exports/teaching/documents/tasks` 多数只挂 `authRequired`（`app.js:46-64`；`routes/labels.js:9,35,50`、`routes/annotations.js:29,99,177`、`routes/adjudications.js:10`、`routes/exports.js:559`、`routes/teaching.js:9,33`），无成员/归属校验；审计仅 3 处；无幂等与版本号；无快照概念（`exports.js:569-594` 直接读活数据）。
- **备选方案**：(A) 各模块自行实现权限/审计/事务；(B) 全部放 Express 全局中间件（只能管 URL 级角色，管不了资源归属）；(C) 下沉到 `kernel/*`，业务服务显式调用，路由只声明“需要哪些权限”。
- **决策**：选 C。① 权限：路由声明 `authz.require({role|membership|ownership|permission:"canExport"})`，策略实现集中在 `kernel/identity/policy.js`，业务服务内对资源归属再校验一次（防路由遗漏）；② 审计：业务服务在**同一事务**内调用 `kernel.audit.record(tx, …)`，9 类事件以枚举常量化，缺事件视为缺陷；③ 事务/幂等/乐观锁：`kernel/tx.withTransaction`，写接口要求 `Idempotency-Key` 头 + `idempotency_keys` 表，核心表带 `version` 列，更新带 `WHERE version=?`；④ 快照：`kernel/files/snapshot` 提供 `freeze(tx, {taskDocumentId, payload})`，返回不可变 `snapshot_id`，`export` 只读快照；⑤ 业务模块不得直接 `require("../db")`，由 lint 强制。
- **接受的代价**：kernel 成为公共依赖，接口变更影响面大，需版本化与评审；无 ORM 情况下 `tx` 连接对象要显式透传，代码略啰嗦；幂等表与快照表带来额外存储与清理策略（保留期 TBD-04）。
- **如何检验**：TC-G-01 越权直访 100% 返回 403 且产生审计记录；TC-G-02 9 类事件逐条造数可查到完整字段；TC-G-04 同一幂等键重放返回首次结果、并发双提交仅 1 条生效；TC-UC14-02 导出后修改被拒且重复导出 `snapshot_id` 相同。
- **关联需求与现有代码证据**：`需求/_src/04:63-66`；`02:54-55`；`server/middleware/auth.js:13-61`；`server/app.js:46-64`；`routes/admin.js:94,206`；`routes/tasks.js:446`；`routes/annotations.js:122-125`（整表删除重建，无版本控制）；`routes/exports.js:650-705`。

### ADR-05　前后端契约：REST + JSON + 统一响应/错误码；前端单文件分期拆分

- **约束与目标**：SRS 3.1.4 要求 HTTPS、REST+JSON、CORS 白名单禁 `*`、写操作幂等键、统一 `code/message/traceId`、错误码 401/403/409/422（`02:47-55`）；现状 `utils/response.js:1-11` 无 `traceId`、业务失败默认 HTTP 200 + `code:1`，`app.js:27` CORS 默认 `*`；前端 7405 行单文件（§1.5）。
- **备选方案**：契约：(A) 沿用 `{code:0|1,message,data}`；(B) GraphQL/RPC；(C) 保持 REST+JSON，响应包统一 `{code, message, data, traceId}`，HTTP 状态码与业务码分离，按模块版本化前缀 `/api/v1/...`。前端：(X) 一次性重写为多页/新框架；(Y) 保持单文件只做整理；(Z) 原地渐进拆分到 Vite + Vue SFC（`views/components/api/stores/domain`）。
- **决策**：契约选 C，前端选 Z。错误映射表集中定义在 `kernel/http/errors.js`（例：未认证 401、越权 403、状态冲突/重复分配/幂等重放 409、校验失败/重叠/未清零 422）；写接口统一 `Idempotency-Key`，响应回显 `traceId`。前端按 §1.5 的 P1→P4 节奏拆分，接口客户端与后端 `api/` 资源一一对应；字符索引工具与关系表达式工具作为前后端共享规范，用同一组测试向量验证。
- **接受的代价**：引入 Vite 构建链与 CI 构建步骤；过渡期单文件与 SFC 并存；错误码从“HTTP 200 + code=1”改为语义状态码，需同步改前端所有 axios 错误处理分支（现状 `frontend/index.html:4384` 起的 `setup()` 内多处依赖 `res.data.code`，具体行号待核实）；OpenAPI 文档需要人工维护与契约测试兜底。
- **如何检验**：契约测试覆盖每个端点的成功/401/403/409/422 五类响应且均含 `traceId`；CORS 配置检查非 `*`；前端 `npm run build` 通过且 `frontend/index.html` 不再作为唯一源码；同一字符索引测试向量前后端结果 100% 一致。
- **关联需求与现有代码证据**：`需求/_src/02:47-55`、`04:28`；`server/utils/response.js:1-11`；`server/app.js:27,67-75`；`frontend/index.html:4278,4384,7405`。

### ADR-06　字符索引 UTF-16 码元 `[start, end)` 作为跨层契约

- **约束与目标**：D-11 与 SRS 3.4 明确“字符索引 UTF-16 码元、`[start,end)`，前后端一致，禁用 `CHAR_LENGTH`”（`04:32`）；性能要求字符索引一致性 100%（`04:17`）；现状提取返回 JS 字符串索引（`utils/extract.js:159`，JS 字符串即 UTF-16 码元），`propositions.start_index/end_index` 为 `INT`（`schema.sql:155-156`），导出 JSON 直接输出 `start/end`（`routes/exports.js:596-606`）。
- **备选方案**：(A) Unicode 码点偏移；(B) UTF-8 字节偏移；(C) UTF-16 码元偏移 `[start,end)`。
- **决策**：选 C。三层统一：浏览器 `String.prototype.slice` 即 UTF-16 码元；Node 侧只用 `text.slice(start, end)` 与 JS `.length`，**禁止**用 MySQL `CHAR_LENGTH`/`SUBSTRING` 做索引计算与校验；DB 只存整数偏移，越界/重叠/原文一致性校验全部在 `domain` 纯函数中完成；导出 JSON 与教学临时副本固化均按同一语义；区间端点相接不算重叠（BR-23）。
- **接受的代价**：MySQL 无法直接对偏移做字符级校验，需应用层抽样/全量校验；含代理对的生僻字/emoji 占 2 个码元，测试数据需专门覆盖；教学临时副本改写原文后必须重固化偏移（RID-F6-08）。
- **如何检验**：构造含生僻字/代理对/换行差异的 100 条抽样（`04:17`），前端框选偏移、后端校验偏移、导出 JSON 偏移三者全等；`domain/charIndex` 单测覆盖越界、端点相接、嵌套、全角标点；代码扫描无 `CHAR_LENGTH`。
- **关联需求与现有代码证据**：`04:17,32,191`；`02:126`（RID-F2-04）；`server/utils/extract.js:159`；`database/schema.sql:155-156`；`routes/exports.js:587-606`。

### ADR-07　指南版本化与不可变类型定义（v1.2 为默认版本）

- **约束与目标**：BR-01/02、RID-F1-04/11：已发布版本不可修改，只能新增版本，被任务引用即锁定；RID-F1-09 要求登记命题类型与关系类型；任务创建时绑定版本（RID-F2-02）；现状 `labels` 是全局可变表（`schema.sql:110-123`，`routes/labels.js:35` 直接 upsert，`:50` 软删除），任务只快照一份 `labels_json`（`schema.sql:59`，`routes/tasks.js:340` 写入、`:134` 读取），无版本号、无发布状态、无关系类型/图示规范存储。
- **备选方案**：(A) 继续用全局 `labels` + 任务快照 JSON；(B) 新建 `guide_versions` + `guide_proposition_types` + `guide_relation_types`（+ 图示规范字段），发布后行级不可变。
- **决策**：选 B。`guide_versions(id, version_no, source_file, imported_by, imported_at, status=draft|published|retired, checksum)`；`guide_proposition_types(guide_version_id, code, name, parent_code, level, is_propositional, definition)`；`guide_relation_types(guide_version_id, code, name, arity, semantics, graphic_rule)`；发布后服务层禁止 UPDATE/DELETE（仅 `status` 可改为 retired）；任务存 `guide_version_id`，标注/裁定/导出/教学一律按绑定版本读取；默认版本 v1.2（文件名 v1.2 / 内页 v1.1 冲突按 v1.2，`round0_brief.md:47`），现有 `labels` 10 行（`schema.sql:259-269`）迁入 v1.2 版本作为初始数据，`labels_json` 仅过渡期兼容。
- **接受的代价**：旧任务需绑定到合成 v1.2 版本并回填；类型查询多一次按版本过滤；新增类型必须走“新版本”流程而非改表。
- **如何检验**：TC-UC01-04 发布后任何修改请求返回 409/422；同一版本号内容不同被拒（RID-F1-11）；任务内只读展示所绑版本而非最新版本（TC-UC02-01）；导出记录 `guideline_version` 取自绑定版本而非硬编码（现状 `routes/exports.js:701`）。
- **关联需求与现有代码证据**：`需求/_src/02:86-97`；`用例/00:90-91`；`database/schema.sql:59,110-123,259-269`；`routes/labels.js:9-58`；`routes/tasks.js:134-161,340`；`README.md:28`。

---

## 4. 现状 → 目标映射表

### 4.1 现有 10 个路由文件

| 现有文件 | 现有路由（行号） | 目标模块 / 层 | 处置 |
|---|---|---|---|
| `routes/auth.js` | POST `/auth/login`(:35)、`/auth/logout`(:55)、`/auth/register`(:71)；GET `/auth/me`(:58) | `kernel/identity` → `api/auth` | 改造：`login/logout/me` 保留；`register` 范围外（统一身份），降级为过渡本地适配器并默认关闭 |
| `routes/users.js` | GET `/users`(:11)；PUT `/users/me`(:55)、`/me/password`(:80)；POST `/me/deactivate`(:211) | `kernel/identity` → `api/users` | 改造：`GET /users` 仅返回分配候选最小字段并加鉴权；注销逻辑（`:107` 起 `deactivateUserAccount`，`:139-145` 跨表删 `exports/adjudications/annotation_versions/task_assignees`）改为调用 `task/annotation/export` 公开端口或事件，禁止 identity 直删业务表 |
| `routes/labels.js` | GET/POST `/labels`(:9,:35)；DELETE `/labels/:code`(:50) | `guide` → `api/guides` | 废弃（过渡只读）：替换为指南版本接口；`labels` 数据迁入 v1.2 指南版本 |
| `routes/tasks.js` | GET `/tasks`(:119)、`/tasks/:id/labels`(:134)、`/tasks/my`(:162)；POST `/tasks`(:185)、`/:id/reset`(:389)、`/bulk-assign`(:650)、`/bulk-adjudicators`(:756)；PUT `/:id`(:366)、`/:id/assignees`(:474)、`/:id/adjudicators`(:563) | `task` → `api/tasks`（`/my-tasks` 改为标准 `/tasks/my`，去掉 `app.js:57-60` 的 URL 改写）；`/:id/labels` 迁 `guide` 只读目录 | 改造：拆为任务 CRUD、数据池、分配、状态查询；删除跨模块级联删（`:423-432`）；状态字段写入改经状态机；拆分后单文件 >800 行问题消除 |
| `routes/annotations.js` | GET/PUT `/tasks/:id/annotations`(:29,:99)；POST `/:id/annotations/submit`(:177)；GET `/:id/final`(:265)、`/:id/review`(:331) | `annotation` → `api/annotations`；`:265` → `export`（UC-15 只读结果）；`:331` → `adjudication`（UC-10 并排） | 改造 + 拆出：命题标注/关系标注拆为独立资源（`/proposition-sets`、`/relation-sets`）；保存改增量或带版本号乐观锁；`cutComparison` 硬编码（`:390-414`）移除，差异由前端并排展示、系统不判定（BR-44） |
| `routes/adjudications.js` | POST `/tasks/:id/adjudicate`(:10) | `adjudication` → `api/adjudications` | 改造：拆为命题裁定与关系裁定两个阶段端点 + 专家裁决端点；`buildFinalVersion`（`utils/finalVersion.js:122`）重构为 `annotation` 端口实现，`parseRelationValue`（`:22-36`，不支持嵌套端点/端点表/判重键）由 `domain` 关系解析器替换；状态写入改经 `WorkflowPort` |
| `routes/documents.js` | POST `/documents/parse`(:20)、`/documents/extract-reason`(:53) | 解析引擎 → `kernel/files`；理由提取与区间回写 → `task` 文书服务 | 改造：`:62-67` 直接 `UPDATE tasks SET reason_*` 改为 `task.DocumentService.correctReasonRange(tx, docId, start, end, actor)` 并写审计（BR-15 原文哈希不变） |
| `routes/exports.js` | POST `/exports`(:559)；静态 `/exports`（`app.js:32`） | `export` → `api/exports`；产物存取 → `kernel/files` | 改造：导出前 `kernel.snapshot.freeze`，只读快照生成；`exports` 只增；`guideline_version` 取任务绑定版本（现 `:701` 硬编码）；PNG/JPG 生成缺失（现仅 JSON/EXCEL/SVG `:564`，待 P3 补齐，待核实是否已有前端渲染方案） |
| `routes/teaching.js` | GET/POST `/teaching/practice`(:9,:33) | `teaching` → `api/teaching` | 改造并大幅扩展：拆为练习/题目/标准答案/发布/作答/提交比对/复评/统计/导出；加教师/学生角色 + `class_id` 校验（D-12） |
| `routes/admin.js` | GET `/admin/users`(:39)；PUT `/admin/users/:id/creator`(:66)；GET `/admin/audit-logs`(:122)；POST `/admin/users/:id/deactivate`(:170) | 用户与授权 → `kernel/identity`；审计查询 → `kernel/audit` → `api/admin` | 保留改造：`requireAdmin`（`:22-36`）并入 `kernel/identity` 策略；`canExport` 授予/收回接口新增（RID-F5-07）；审计写入改 `kernel.audit.record` |

### 4.2 现有 12 张表（粗粒度，字段级由 R2/R3 负责）

| 现有表（`database/schema.sql`） | 目标归属模块 | 处置 | 说明 |
|---|---|---|---|
| `users`(:27-43) | `kernel/identity` | 改造 | 保留账号主体；加 `version`、外部身份映射、`can_export` 或统一权限位；`roles` JSON 保留（角色 4 种） |
| `tasks`(:48-73) | `task` | 改造 | 去文书列与 `labels_json/adjudicated/final_annotation_version_id/annotation_submitted`；加 `guide_version_id`、任务级 `state`、`expert_switch`、`version` |
| `task_assignees`(:78-88) | `task` | 改造 | → `task_document_assignments`（加 `task_document_id, role, active, assigned_by`） |
| `task_adjudicators`(:94-105) | `task` | 合并 | 并入 `task_document_assignments`；移除每任务唯一键（`:101`），改为每文书裁定人约束 |
| `labels`(:110-123) | `guide` | 迁移/废弃 | 数据迁入 `guide_versions`(v1.2) + `guide_proposition_types` + `guide_relation_types`；过渡期只读 |
| `annotation_versions`(:128-143) | `annotation` | 改造 | 挂 `task_document_id`；加 `stage=proposition|relation`、`set_kind=personal|unique`、`version`；D2 下关系集基线引用唯一命题集 |
| `propositions`(:148-165) | `annotation` | 改造 | 加 `source=annotator|adjudicator_supplement`（RID-F4-14）、`mapping_status`、`derived_role`；唯一键按结果集 |
| `relations`(:170-183) | `annotation` | 改造 | 加 `relation_endpoints` 子表（端点类型 命题/关系，支持嵌套，BR-37）、`dedup_key`（BR-39）、`relation_type_id` 指向指南版本；`expression` 保留为展示冗余 |
| `adjudications`(:188-203) | `adjudication` | 拆分改造 | → `adjudication_sessions`（文书、阶段、裁定人、状态）+ `adjudication_decisions`（对象、动作、理由≥10 字、采纳版本、前后值）+ `expert_escalations`（争议条目、回填结论、时限） |
| `exports`(:208-221) | `export` | 改造 | 加 `snapshot_id`、`status`、`created_by` 保留；只增不改不删（BR-64） |
| `teaching_practices`(:226-236) | `teaching` | 拆分改造 | → `practices`、`practice_questions`、`standard_answer_versions`、`practice_assignments`、`practice_attempts`、`comparison_results`、`diff_items`、`knowledge_points`（对应 SRS 数据字典 `04:149-162`） |
| `audit_logs`(:241-253) | `kernel/audit` | 保留改造 | 加 `trace_id, actor_role, before_json, after_json, result, ip`；仅 INSERT 权限 |

新增表（粗粒度）：`documents`、`task_documents`、`guide_versions`、`guide_proposition_types`、`guide_relation_types`、`relation_endpoints`、`adjudication_sessions`、`adjudication_decisions`、`expert_escalations`、`snapshots`、`notifications`、`idempotency_keys`、`classes`（外部班级只读引用）、教学子域各表。

---

## 5. 分期改造路线（P1–P4）

| 阶段 | 目标 | 改动范围 | 可运行的验收标志 | 风险与回滚 |
|---|---|---|---|---|
| **P1 基线、数据模型与契约骨架** | 把“可迁移的地基”先落地：Vite 壳 + `api/client` + `domain/charIndex`；`kernel/http`、`kernel/tx` 骨架；数据库迁移（指南版本 v1.2、`documents`/`tasks`/`task_documents`/`task_document_assignments` 拆分、分配回填）；`labels→guide` 数据迁移 | `database/migrations/*`、`server/kernel/{http,tx,identity}`、`server/modules/guide` 最小发布/查阅、`frontend/src/{api,domain}`；旧路由保留，经兼容视图读新表 | 迁移脚本在现有库快照上幂等执行 2 次结果一致；对账：任务数、每任务标注/裁定人数、标注版本数、命题/关系行数迁移前后相等；现有 10 组路由 smoke 全部通过；v1.2 指南版本 published 且可被新任务绑定；`/health` 与构建产物正常 | 风险：迁移丢数/字段语义错位、双写期读旧写新不一致。回滚：迁移前全量 `mysqldump`；旧表保留为 `*_legacy` 只读，特性开关切回旧路由；不删旧列直到 P2 验收 |
| **P2 四阶段状态机与服务层** | 把业务规则从路由抽到 `modules/*/service`，落地 D2 四阶段：命题标注 → 命题裁定（经端口形成唯一命题集）→ 关系标注（基线=唯一命题集）→ 关系裁定（唯一关系集）；关系端点表/嵌套/判重键；文书级状态机（`task.WorkflowPort`）；幂等键 + 乐观锁；跨模块端口化（`annotation` 公开 `AnnotationResultPort`/`AnnotationQueryPort`） | `modules/{guide,task,annotation,adjudication}`、`domain/*`（重叠、判重、嵌套、角色推导、区间映射）、`api/*` 薄控制器；前端标注/裁定组件拆分（§1.5） | TC-UC06～TC-UC12 主流程与关键异常（重叠拒绝、越界、嵌套端点、判重、未清零阻断、单版本裁定、映射失败标待重映射）端到端通过；并发双提交仅 1 条生效；依赖 lint 0 违规；`routes/*.js` 不再出现 SQL | 风险：D2 改变既有交互与状态语义、回归面大；性能（关系提交 ≤2s、图示首帧 ≤3s，`04:11-12`）。回滚：按文书粒度灰度开关切回旧裁定路径（旧表在 P2 末才计划删除，可延后）；保留旧 `buildFinalVersion` 一阶段；状态机迁移脚本可逆（状态映射表双向） |
| **P3 权限、审计、快照与导出** | 全端点服务端权限（角色 + 成员 + 归属 + `canExport`）；9 类审计事件全量；导出前只读快照与复用；导出记录只增；PNG/JPG/SVG + Excel/JSON 齐套且 JSON 含字符索引；CORS 白名单与 HTTPS 部署说明 | `kernel/{identity,audit,files/snapshot}`、`modules/export`、`modules/adjudication`（审计挂点）、`api/admin`（`canExport` 授予） | TC-G-01 越权直访 100% 拒绝且留痕；TC-G-02 9 类事件均可查；TC-G-04 幂等重放一致；TC-UC14/15 导出只读、重复导出复用同一 `snapshot_id`、未裁定拒绝；100 条字符索引抽样前后端全等；未授权导出 403 | 风险：权限收紧误伤既有角色（如 `routes/users.js:11` 候选列表）、审计写入失败是否阻断业务（RID-G-02/I-LOG-01 要求“不吞异常”，需明确事务策略）。回滚：权限策略按接口粒度开关（先审计模式仅记录不拒绝，观察后切强制）；快照为新增表，不影响旧导出路径 |
| **P4 教学支持与前端收口** | `teaching` 全量（练习/标准答案版本/临时副本/作答/机器差异项不判对错/10% 差异度实现/复评双轨/统计与 CSV·PDF 导出/针对性练习/通知）；前端 `views/stores` 收口为 Vite 构建产物并由后端托管；管理/审计视图迁入 | `modules/teaching` + 教学子域表、`kernel/notify`、`api/teaching`；`frontend/src/views/*`、`stores/*`；`app.js:40` 改指向 `frontend/dist` | TC-UC16～TC-UC18 主流程与异常（跨班隔离、超时/断网草稿、重复提交、复评双轨、统计口径）通过；`frontend/index.html` 不再为源码（仅构建产物或删除）；教学数据与生产表零交叉（权限 + 表归属检查）；通知失败不阻塞主流程 | 风险：教学需求面大且含 TBD（TBD-02 差异度参数、TBD-03 回流，`04:214-215`）；前端拆分回归。回滚：teaching 为独立模块与新表，可整模块关闭不影响生产；前端保留旧单文件静态入口一个发布周期 |

依赖关系：P1 → P2 → P3 串行（P3 的审计挂点依赖 P2 服务层）；P4 的教学后端可与 P3 并行（只依赖 `guide/annotation` 端口与 `kernel`），前端收口放最后。

---

## 6. 风险与最薄弱假设（自曝）

| # | 最薄弱假设 | 若不成立的后果 | 早期验证手段 |
|---|---|---|---|
| A1 | **“过程归 adjudication、结果集归 annotation”的所有权切分能被 R2 接受**，且 `annotation` 不会因此膨胀成“上帝模块”（同时管命题、关系、唯一集、映射、图示数据） | 若 R2 认为唯一命题集/唯一关系集应归 adjudication 或独立聚合，则 `annotation ⇄ adjudication` 出现环，只能增设 `contracts/ports` 包或第 7 模块，与 `用例/06:115-136` 的 6 模块映射冲突 | 在 Round 2 让 R2 先对“唯一命题集聚合根归属”表态（见 Q-R2-1）；用依赖 lint 原型验证 DAG 可强制 |
| A2 | **D2 四阶段可落在现有 8 态状态词表与单一 `task.WorkflowPort` 上**（以子阶段字段或新增 2 个状态表达“关系标注中/待关系裁定”），不推翻 `用例/00:65-77` | 若 R2/R4 判定必须新增状态词并改写任务状态机语义，则 `task` 状态机、`WorkflowPort` 事件枚举、所有模块的里程碑调用点、前端 `taskStatusFor` 均需返工 | Round 2 要求 R2/R4 给出 D2 状态迁移表；P2 前先用状态机单测覆盖全部迁移与非法迁移 |
| A3 | **现有数据可停机一次性迁移，且团队能长期维持模块边界与契约纪律**（依据：初始化脚本不含演示数据，`docs/setup.md:17-18`；现有库可能为空或仅少量测试数据——实际部署数据量**待核实**） | 若已有真实任务/标注数据，一次性迁移风险高，需要双写与兼容层，P1 工期显著拉长；若无 lint/评审纪律，模块化单体退化为“换了目录的平铺路由” | P1 前先在生产库跑只读统计（各表行数）；CI 首日即启用依赖检查与契约测试；P2 结束抽查 `routes/*.js` 是否残留 SQL |

其他次要风险：Node 单进程 + 连接池 10（`db.js:10`）对 200 并发（`04:16`）未验证；导出 PNG/JPG 现状未实现（`routes/exports.js:564` 仅 JSON/EXCEL/SVG），需在 P3 补渲染方案或声明降级；`app.js:27` CORS `*` 与 SRS 3.4 冲突，P3 修复前即为已知不符合项。

---

## 7. 向其他角色提出的质询问题

### 7.1 对 R2（领域建模）

- **Q-R2-1（P0）**：唯一命题集与唯一关系集的聚合根归谁？你是否接受“结果集归 `annotation`、裁定过程归 `adjudication`，`adjudication` 经端口在同一事务内写入结果集”？若不接受，请在不新增第 7 个业务模块（`用例/06:115-136` 固定 6 个包名）的前提下给出消除 `annotation ⇄ adjudication` 环的方案。
- **Q-R2-2（P0）**：D2 下“个人定版（UC-07）”的产物是否仍作为命题裁定的输入保留？关系标注基线改为唯一命题集后，RID-F3-08/F3-16（`需求/_src/02:172,180` 仍写“关系全部提交后转待命题裁定”）与 UC-07/UC-08 的状态与前置条件应如何改写？
- **Q-R2-3（P1）**：`用例/00:65-77` 的 8 态任务状态词表是否允许新增状态（如“待关系标注/关系标注中”）？还是保持 8 态、在 `task_documents` 上加 `stage` 子状态？请给出 D2 后的状态迁移表（含“命题裁定完成→关系标注中”“关系全部提交→待关系裁定”“关系裁定完成→已裁定”）。
- **Q-R2-4（P2）**：文书级分配是否允许多名裁定人？现状 `schema.sql:101` 与 `routes/tasks.js:567` 限制每任务 1 人，而 RID-F2-07（`02:129`）只要求“至少 1 名裁定人员”，请给出唯一性约束口径。

### 7.2 对 R3（接口与数据）

- **Q-R3-1（P0）**：`AnnotationResultPort.commitUniquePropositionSet(tx, taskDocumentId, decisions, actor)` 的事务边界由谁开启、失败如何表达？个人命题→唯一命题区间映射失败时（BR-84）是返回“待重映射清单”作为业务结果（部分成功），还是整体回滚？关系裁定的“未清零阻断”（RID-F4-12）返回 409 还是 422，响应体是否列出清单？
- **Q-R3-2（P0）**：`tasks` 拆分迁移中，`labels_json`、`annotation_versions.task_id`、`adjudications.task_id` 如何回填与兼容？是否保留 `tasks` 上的旧列/兼容视图一个阶段？`task_document_assignments` 的唯一约束与“同文书不得兼任”（BR-50）用 DB 约束还是服务端校验，或两者都要？
- **Q-R3-3（P1）**：统一响应包与错误码映射（`utils/response.js:5` 现状业务失败 HTTP 200 + `code:1`；目标 `{code,message,data,traceId}` 与 401/403/409/422，`需求/_src/02:55`）由谁定稿？现有前端大量分支依赖 `code` 字段，迁移期是否保留 `code:0` 成功语义以降低改动面？
- **Q-R3-4（P2）**：`relations.endpoints` 现为 JSON 数组（`schema.sql:175`），新增 `relation_endpoints` 表后，是否保留 `endpoints` 作为只读冗余用于导出/图示，还是彻底移除？判重键 `dedup_key` 的规范化算法放在 `domain` 还是 repo？

### 7.3 对 R4（验证与挑战）

- **Q-R4-1（P0）**：本方案把“`adjudication` 不得直接写 `propositions/relations/annotation_versions`”作为核心信息隐藏约束，你打算用哪种手段证明未被绕过：静态依赖检查、DB 账号按模块分权（MySQL 授权到表）、还是运行时 SQL 审计？仅靠代码评审是否足够？
- **Q-R4-2（P1）**：200 并发会话（`04:16`）与导出 ≤60s（`04:14`）在“单 Node 进程 + `connectionLimit: 10`（`server/db.js:10`）”下是否可信？你要求 P1 先做基准压测再定 cluster 方案，还是接受标 TBD 并在 P3 验证？若压测不达标，回退选项是什么（cluster / 连接池调大 / 导出转异步）？
- **Q-R4-3（P1）**：分期改造的“可运行验收标志”是否足以支撑回滚？你建议在 P1 固化哪些回归基线（现有 10 个路由文件的 smoke 用例、迁移对账脚本、字符索引抽样向量）作为每个阶段必须通过的守门条件？
- **Q-R4-4（P2）**：D2 四阶段下最容易被忽略的异常边界是什么？请从“关系标注期间命题裁定被重开（RID-F4-09 挂起/新轮次）”“唯一命题集形成后个别个人命题映射失败（待重映射→关系待重标）”“重复导出与再导入另立新任务（RID-F5-12）”中挑一条，判断本架构的端口与状态机设计能否处理。

---

## 8. 本文件未覆盖（移交其他角色，避免越界）

- 核心对象职责表与信息隐藏规则归属分析、业务规则变化影响分析：R2。
- 目标实体模型/核心表 DDL、业务层与数据层接口签名及调用示例、HTTP 响应表：R2/R3。
- 核心流程顺序图与编号步骤、正常/异常验证场景表：R3/R4。
- D1/D2/D3 对用例 v1.0 与 SRS v1.1 的逐条联动修改清单：本文仅在 ADR-01、§1.4、§5 标出架构相关条目，完整清单由 R2/R4 汇总。
