# 法律论证标注系统

> 《软件工程与计算Ⅱ》课程小组大作业 · 第 56 组 · 南京大学 · 2026 秋

面向法学研究场景，对**裁判文书（尤其是"裁判理由"部分）**的论证结构进行结构化标注与可视化展示，
为后续自动化论证挖掘模型的训练沉淀可复用的数据集。

## 一、项目简介

系统围绕"**学生更快、更好地掌握论证框架**"这一业务需求，提供一条从数据导入到结果导出的完整标注链路。

**当前仓库已含 P1/P2/P3 交付（P4 未交付）**：`server/kernel`（统一信封与错误码、幂等/乐观锁、两层权限、审计、只读快照）、`server/domain`（命题/关系/图示/差异度纯函数）、`server/modules`（guide/task/annotation/adjudication/export/teaching 六模块 api→service→repo + `shared`）、`server/app.js` 应用工厂（6 个模块 router + 保留路由 + 410 批次开关）与 `frontend/` 原生 ESM 拆分（零构建）；P3 起 `/health` 与保留路由统一 `{code,bizCode,message,data,traceId}` 信封、旧 `POST /tasks/:id/adjudicate` 路由与 `/exports` 静态目录已删除（走 kernel 404）、受控导出/结果/下载端点已实现。旧 `server/routes/` 保留为过渡路由，旧接口按批次走 HTTP 410（`LEGACY_410_BATCHES`，代码默认空、`.env.example` 为 P3 六批值，可回退）。早期（v1.0 需求）标注链路为下表，已被四阶段流程取代，仅作历史对照：

| 阶段 | 执行角色 | 主要工作 |
| --- | --- | --- |
| 一、创建标注任务 | 特权用户 / 管理员 | 上传裁判文书、配置标签体系、分配标注任务 |
| 二、标注 | 标注员 | 命题标注、关系标注、论证图示实时生成 |
| 三、冲突解决 | 裁定者 | 人工比对多份标注结果，裁定最终版本 |
| 四、结果输出 | 特权用户 / 管理员 | 导出标注数据（Excel / JSON）与论证图示（PNG / JPG / SVG） |

流程按阶段顺序执行且不可逆。

**现行口径（设计 v1.1，需求/用例已回写到 P3；P1–P3 代码已按此口径落地，P4 未交付）**：标注流程细分为**四阶段**——标注命题 → 裁定命题 → 标注关系 → 裁定关系；任务为容器、可含多份文书（人员与状态到文书级，每文书恰 1 名裁定人）；任务 **9 态**、文书 **11 态**（任务态由文书态投影）、15 个 DocEvent；关系基线为**唯一命题集**；指南版本统一 **v1.2**。P3 口径（已落地）：两层权限（账号级 + 文书级，403 次序 `NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR`）、导出与下载仅限 `can_export=1` 或 `roles` 含 `creator`（受控下载 `GET /exports/:exportId/download`、旧 `/exports` 静态目录已下线）、空关系显式豁免与 6 个图示检查项、`PENDING_REMAP` 不阻断、字符索引统一 UTF-16 码元闭开区间、审计 9 类事件 + `ACCESS_DENIED`（10 个 `event_type`）与 `result` 4 值、`traceId`/`requestHash` 口径。旧接口 410 分批：**P2 写批**（任务级分配、旧 annotations 写、旧裁定、旧标签写）+ **P3 读与导出批**（`POST /exports`、`GET /tasks/:id/annotations|final|review`）；代码默认空（未启用批次走 kernel 404，可回退），`.env.example` 的示例值为 P3 六批。代码按 P1–P4 分期落地：**P1/P2/P3 已交付，P4（教学支持、10% 差异度回写、Vite 构建、可选缓存 28 表）未交付**，逐期范围见 `docs/setup.md` §八、设计文档 §8.1 与 `docs/decisions/decided-baseline.md`。

标签体系（一级标签 SF / GF / SM / GM、二级标签 GM-L / GM-I / SM-C / GM-U / GM-O，以及 GM-M）与关系类型（S 支持 / A 反对 / J 组合 / M 匹配 / I 同一）详见需求文档；原型中的 `GM-C` 以 `SM-C` 归并（设计附录 C-14 / U-06）。

## 二、文档索引

现行基线目录：`docs/requirements/requirements-from-past-group-homework-and-class-sumarries/`（下称“基线目录”）。

| 文档 | 说明 | 位置 |
| --- | --- | --- |
| 软件需求规格说明书 **v1.2** | 现行需求基线（100 条 RID；P2 已回写四阶段/9 态/11 态/唯一命题集/多文书/指南 v1.2，P3 已回写权限矩阵/下载/空关系与硬校验/快照导出/审计/安全与接口口径；**P4（教学口径、10% 差异度）待回写**，见 `docs/plans/docs-acceptance.md`）；真源 `需求/_src/01～05`；`..._v1.1_评审修订.docx` 为上一版基线，另两份归档 | [`基线目录/需求/`](docs/requirements/requirements-from-past-group-homework-and-class-sumarries/需求/) |
| 完整用例文档 **v1.1** | 现行用例基线：18 个 UC 编号、BR-01～BR-87（BR-85/86 空号），四阶段与唯一命题集基线、权限矩阵（07 §2.7 与 SRS 2.7 逐格一致）已回写；真源 `用例/00～07`；`v1.0` 保留对照 | [`基线目录/用例/`](docs/requirements/requirements-from-past-group-homework-and-class-sumarries/用例/) |
| 设计文档 v1.1 | 体系结构设计（P2）+ 详细设计（P3），含接口/DDL/附录 B 全量 DDL（docx 与 pdf 同名文件）；P3 已回写表 6-8 第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`、表 6-4b `PropositionAdjudicationResultVO`、表 7-1 三处 TC 文案与附录 C 回写状态 | [`基线目录/设计文档/`](docs/requirements/requirements-from-past-group-homework-and-class-sumarries/设计文档/) |
| 已裁决口径与术语速查 | 口径“最终值”的唯一入口（库名/路径/切库时序、权限、接口与错误码、回写分期） | [`docs/decisions/decided-baseline.md`](docs/decisions/decided-baseline.md) |
| 附录 C 回写映射表 | 设计附录 C 23 行 ↔ 需求/用例落点、表外登记、设计偏离/补充登记、三处对齐偏差清单 | [`docs/trace/appendix-c-mapping.md`](docs/trace/appendix-c-mapping.md) |
| round7_R5 复核登记 | 设计 N1（审计 result 映射）/N2（表 6-8）/N3（枚举/字段/方法名）逐条复核与 PDF 版面目检 | [`docs/trace/round7-recheck.md`](docs/trace/round7-recheck.md) |
| 数据库说明 | 目标库 DDL、迁移、夹具、命令、种子账号与已知限制 | [`database/README.md`](database/README.md) |
| 数据库迁移对账报告（P1） | 迁移对账（46 项 `diff=0`）与幂等演练实跑结论 | [`database/reports/reconciliation.md`](database/reports/reconciliation.md) |
| 标注与图示指南 v1.2 | 领域规范：论证结构的标注与图示标准，只读参考资料 | [`docs/reference/annotation-guideline-v1.2.pdf`](docs/reference/annotation-guideline-v1.2.pdf) |
| 环境配置与启动文档 | 数据库初始化/迁移、后端配置、启动与常见问题 | [`docs/setup.md`](docs/setup.md) |
| 界面原型 | 标注主界面的 HTML 原型（静态，不参与运行） | [`prototype/index.html`](prototype/index.html) |
| 需求文档（按阶段组织，v1.1）——**历史参考** | 旧需求基线，只作来源需求 `R-01…R-34` 的历史出处，**不再作为现行需求基线** | [`docs/requirements/requirements-by-phase.md`](docs/requirements/requirements-by-phase.md) |

## 三、快速启动

完整步骤见 [`docs/setup.md`](docs/setup.md)，最短路径（前置：Node.js 18+、MySQL ≥ 8.0.16 且 `sql_mode` 含 `STRICT_TRANS_TABLES`；测试库 `argument_annotator_v2_test`，后端环境变量 `DB_NAME=argument_annotator_v2`、`DB_USER=laas_app`；应用账号授权脚本 `database/grants/app_account_grants.sql` 已交付并实测——**口令占位 `__APP_DB_PASSWORD__`，真实口令不入库、不提交**，脱敏执行命令见 `docs/setup.md` §三）：

```bash
# 目标库 argument_annotator_v2：27 表 + 唯一一份种子（初始账号密码登录：admin / 初始口令 123456，首次登录后请改密）
mysql -u <有建库权限的账号> -p --default-character-set=utf8mb4 < database/schema_v2.sql

cd server
cp .env.example .env                     # 通常只需改 DB_PASSWORD
npm install
npm start
```

> **切库时序（`DB_NAME`）**：口径是“切到 `argument_annotator_v2` 不得先于 backend P2 路由切换（与旧 `audit_logs` 读写改造同一窗口，由 team-lead 排期）”。**P2/P3 交付落盘后该前置条件已满足**：`server/app.js` 已装配 6 个模块 router、旧路由按 410 批次退场，`server/db.js` 默认与 `.env.example` 均为 `DB_NAME=argument_annotator_v2`；旧库 `argument_annotator` 仍只读保留一阶段用于迁移对照。实际切库窗口以 team-lead 排期为准；本地连 v2 前先完成 `database/migrations/` 迁移与对账（`database/migrations/run_all.sql` → `verify_migration.sql`，应全项 `diff=0`）并执行授权脚本，详见 `docs/setup.md` §三 与 `database/README.md`。

登录口径：**初始账号密码登录，首次登录后立即改密**（新口令 ≥8 位、不得与当前口令相同）；管理员种子 `admin`/`123456`（`can_export=0`、`roles=['admin','creator']`）。

随后访问 <http://localhost:3000/>，前端由后端托管。

## 四、当前目录结构

```text
.
├─ database/                # 数据库脚本、迁移与报告（详见 database/README.md）
│  ├─ schema_v2.sql         # 目标库 argument_annotator_v2 唯一 DDL + 种子（默认 27 表）
│  ├─ schema_v2_optional_cache.sql  # 可选缓存表（→28 表，P4 启用）
│  ├─ migrations/           # 预检/备份/01～10 分段迁移/run_all/verify_migration/99_rollback
│  ├─ fixtures/             # 夹具（00_seed_base + a / a_prime / b / c_base + P3 变体 c_tc_uc12_*、legacy-docs.sample.json）与约束边界测试
│  ├─ grants/               # app_account_grants.sql：P3 应用账号 laas_app 授权脚本（占位 __APP_DB_PASSWORD__）
│  ├─ reports/              # reconciliation.md（P1 对账）、p3_grants_fixtures.md（P3 授权/夹具实跑）；其余运行产物不入库
│  └─ schema.sql、reset.sql # 旧库 argument_annotator 历史基线（12 表），仅迁移对照、不再用于新装
├─ frontend/                # 原生 ESM 前端（P1–P3 零构建、CDN Vue 3；P4 切 Vite 构建）
│  ├─ index.html            # 页面入口（后端静态托管）
│  └─ api/ components/ domain/ stores/ views/ scripts/ tests/   # 接口层/组件/纯函数/状态/视图/自检脚本
├─ server/                  # 后端（Node.js 18 + Express 4 + mysql2 + MySQL 8.0.16+）
│  ├─ app.js                # 应用工厂 createApp（trace 中间件、静态托管、路由装配、404/500 处理器；P3 起不托管 /exports 静态目录）
│  ├─ container.js          # 依赖装配（pool / txKernel / permission / audit / snapshot / 六模块）
│  ├─ db.js                 # mysql2 连接池（DB_NAME 默认 argument_annotator_v2）
│  ├─ kernel/               # http（信封/错误码/trace/处理器）、tx（幂等/乐观锁）、identity（7 方法权限）、
│  │                        # audit（10 个 event_type）、snapshot（只读快照）
│  ├─ domain/               # 纯函数：proposition / relation / diagram / granularity
│  ├─ modules/              # 六业务模块 api→service→repo：guide / task / annotation / adjudication / export / teaching（+ shared）
│  ├─ middleware/           # JWT 鉴权
│  ├─ routes/               # 保留路由（auth / users / admin / labels / teaching）+ 旧过渡路由（tasks / annotations /
│  │                        # exports，按 410 批次开关）+ legacy410（410 批次与清单；旧裁定路由 P3 已删除 → 404）
│  ├─ utils/                # 仅剩 extract.js（裁判理由抽取）；旧统一响应与最终版本合并已在 P3 清理
│  ├─ exports/              # 导出产物（运行时生成，已忽略；P3 起不经 HTTP 静态暴露）
│  └─ .env.example          # 环境变量模板（LEGACY_410_BATCHES=P3 六批；无 LEGACY_STATIC_EXPORTS）
├─ docs/
│  ├─ requirements/         # 基线目录（需求/用例/设计）与历史参考 requirements-by-phase.md
│  ├─ decisions/            # 已裁决口径与术语速查（decided-baseline.md）
│  ├─ reference/            # 领域规范、只读参考资料
│  ├─ specs/、plans/        # 各角色工作 spec 与计划
│  └─ setup.md              # 环境配置与启动文档
└─ prototype/               # 界面原型
```

## 五、原型

原型为单文件 HTML，无需构建，直接用浏览器打开即可：

```bash
start prototype/index.html      # Windows
```

`prototype/index.html` 是早期的静态界面稿，仅用于评审演示；实际可交互的页面是 `frontend/index.html`，
需按上文启动后端后通过 <http://localhost:3000/> 访问。

## 六、接口与安全口径（现行）

| 项 | 口径 |
| --- | --- |
| 响应信封 | `{code, bizCode, message, data, traceId}`；成功 HTTP 200 + `code:0` + `bizCode:'OK'`；失败 `code`=HTTP 状态码；500 `INTERNAL_ERROR` 必带 `traceId`；`traceId` 为 32 位小写 hex 并回写响应头 `X-Trace-Id` |
| 权限 | 两层：账号级（`creator`/`admin` 建任务与管理；`can_export=1` 或 `roles` 含 `creator` 可导出/下载；仅 `admin` 管理指南）＋ 文书级成员与独立性（`TaskAccessPort`）；裁定入口 403 次序 `NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR`；`/admin/*` 非管理员与指南写统一 403 `FORBIDDEN_NOT_GUIDE_ADMIN`；矩阵见 SRS 2.7 与用例 07 §2.7 |
| 导出与下载 | 仅 `can_export=1` 或 `roles` 含 `creator` 可调用 `POST /tasks/:taskId/exports`（另有 `GET /tasks/:taskId/exports`、`GET /tasks/:taskId/documents/:documentId/result`）与 `GET /exports/:exportId/download`；任务成员只读下载不开放；无资格 403 `FORBIDDEN_CANNOT_EXPORT`；成功下载记 `RESULT_VIEW` 审计；旧 `/exports` 静态目录**已下线**（P3 已从 `server/app.js` 移除，`GET /exports/*` 走 kernel 404） |
| 幂等与并发 | 提交类请求 `Idempotency-Key` 必填（≤64 字符）；同 key 同 `requestHash` 重放 200 `replayed:true`，异 hash 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；乐观锁失配 409 `CONFLICT_VERSION_STALE` |
| 审计 | 9 类事件 + `ACCESS_DENIED`（10 个 `event_type`），`result` 4 值 `SUCCESS`/`FAILED`/`DENIED`/`REJECTED`；成功同事务、拒绝/失败/只读独立连接；`audit_logs` 只增不改，应用账号仅 `SELECT/INSERT`（`export_snapshots`/`exports` 同） |
| 口令与跨域 | 初始账号密码登录、首次登录改密（新口令 ≥8 位）；`CORS_ORIGIN` 目标为白名单、禁止 `*`，**当前代码仍为 `cors({ origin: process.env.CORS_ORIGIN \|\| '*' })`（白名单未实现，属安全待改进项）**；应用数据库账号 `laas_app` 最小权限，**授权脚本 `database/grants/app_account_grants.sql` 已交付并实测**（27 表逐表授权：24 张常规表 CRUD、`audit_logs`/`export_snapshots`/`exports` 仅 `SELECT/INSERT`；口令占位 `__APP_DB_PASSWORD__`，真实口令不入库、不提交；见 `database/README.md` §11.1） |
| 旧接口 410 | 统一形状 `{code:410, bizCode:'GONE_*', message, data:{replacementEndpoints:[...]}, traceId}`；P2 写批（`task-assign`、`annotations-write`、`adjudicate`、`labels`）与 P3 读/导出批（`exports`、`annotations-read`）由 `LEGACY_410_BATCHES` 分批启用；**代码默认空 = 全部未启用、未启用批次落到 kernel 404（旧实现已在 P3 清理），可回退**；`server/.env.example` 示例值为 P3 六批（不含 P4 `teaching`）；不列入 410：任务 `reset`、`PUT /tasks/:taskId`、`POST /documents/parse`、`POST /documents/extract-reason`、`GET /labels`、`GET /tasks/:taskId/labels`、`POST /tasks` |
| 已下线/已删除（P3） | 旧 `POST /tasks/:id/adjudicate` 路由已删除（404 `NOT_FOUND_TASK`）；`/exports` 静态目录与 `LEGACY_STATIC_EXPORTS` 变量已移除；旧 `server/utils` 统一响应与最终版本合并已清理 |

## 七、约定

- 文档一律使用 **Markdown** 维护，便于评审与版本对比；需要提交 Word 版本时另行导出，不反向修改。
- 团队协作走 `main` + `dev` 分支，功能开发在 `dev` 上提交，稳定后合并回 `main`。
- 提交信息使用简洁的祈使句，例如：`docs: 补充冲突解决阶段的待确认问题`。


