# 法律论证标注系统

> 《软件工程与计算Ⅱ》课程小组大作业 · 第 56 组 · 南京大学 · 2026 秋

面向法学研究场景，对**裁判文书（尤其是"裁判理由"部分）**的论证结构进行结构化标注与可视化展示，
为后续自动化论证挖掘模型的训练沉淀可复用的数据集。

## 一、项目简介

系统围绕"**学生更快、更好地掌握论证框架**"这一业务需求，提供一条从数据导入到结果导出的完整标注链路。

**现行可运行代码（P1 之前基线）仍按下列四步链路**（一任务一文、两阶段裁定，`server/routes/` 直写 SQL）：

| 阶段 | 执行角色 | 主要工作 |
| --- | --- | --- |
| 一、创建标注任务 | 特权用户 / 管理员 | 上传裁判文书、配置标签体系、分配标注任务 |
| 二、标注 | 标注员 | 命题标注、关系标注、论证图示实时生成 |
| 三、冲突解决 | 裁定者 | 人工比对多份标注结果，裁定最终版本 |
| 四、结果输出 | 特权用户 / 管理员 | 导出标注数据（Excel / JSON）与论证图示（PNG / JPG / SVG） |

流程按阶段顺序执行且不可逆。

**目标口径（设计 v1.1，需求/用例已回写）**：标注流程细分为**四阶段**——标注命题 → 裁定命题 → 标注关系 → 裁定关系；任务为容器、可含多份文书（人员与状态到文书级，每文书恰 1 名裁定人）；任务 **9 态**、文书 **11 态**（任务态由文书态投影）、15 个 DocEvent；关系基线为**唯一命题集**；指南版本统一 **v1.2**；旧任务级分配/旧 annotations 写/旧裁定/旧标签写接口按 **P2 写批 410**。代码按 P2–P4 分期落地，详见设计文档 §8.1 与 `docs/decisions/decided-baseline.md`。

标签体系（一级标签 SF / GF / SM / GM、二级标签 GM-L / GM-I / SM-C / GM-U / GM-O，以及 GM-M）与关系类型（S 支持 / A 反对 / J 组合 / M 匹配 / I 同一）详见需求文档；原型中的 `GM-C` 以 `SM-C` 归并（设计附录 C-14 / U-06）。

## 二、文档索引

现行基线目录：`docs/requirements/requirements-from-past-group-homework-and-class-sumarries/`（下称“基线目录”）。

| 文档 | 说明 | 位置 |
| --- | --- | --- |
| 软件需求规格说明书 **v1.2** | 现行需求基线（100 条 RID；P2 已回写四阶段/9 态/11 态/唯一命题集/多文书/指南 v1.2；P3/P4 待回写见 `docs/plans/docs-acceptance.md`）；真源 `需求/_src/01～05`；`..._v1.1_评审修订.docx` 为上一版基线，另两份归档 | [`基线目录/需求/`](docs/requirements/requirements-from-past-group-homework-and-class-sumarries/需求/) |
| 完整用例文档 **v1.1** | 现行用例基线：18 个 UC 编号、BR-01～BR-87（BR-85/86 空号），四阶段与唯一命题集基线已回写；真源 `用例/00～07`；`v1.0` 保留对照 | [`基线目录/用例/`](docs/requirements/requirements-from-past-group-homework-and-class-sumarries/用例/) |
| 设计文档 v1.1 | 体系结构设计（P2）+ 详细设计（P3），含接口/DDL/附录 B 全量 DDL（docx 与 pdf 同名文件） | [`基线目录/设计文档/`](docs/requirements/requirements-from-past-group-homework-and-class-sumarries/设计文档/) |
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

完整步骤见 [`docs/setup.md`](docs/setup.md)，最短路径（前置：Node.js 18+、MySQL ≥ 8.0.16 且 `sql_mode` 含 `STRICT_TRANS_TABLES`；测试库 `argument_annotator_v2_test`，后端环境变量目标口径 `DB_NAME=argument_annotator_v2`、`DB_USER=laas_app` —— 其授权脚本 `database/grants/app_account_grants.sql` 属 P3 交付，P3 前本地可用有权限账号，详见 `docs/setup.md` §三）：

```bash
# 目标库 argument_annotator_v2：27 表 + 唯一一份种子（初始账号密码登录：admin / 初始口令 123456，首次登录后请改密）
mysql -u <有建库权限的账号> -p --default-character-set=utf8mb4 < database/schema_v2.sql

cd server
cp .env.example .env                     # 通常只需改 DB_PASSWORD
npm install
npm start
```

> **⚠ 切库时序（P1/P2）**：P1 阶段现有 `server/` 路由**仍连旧库** `argument_annotator`（旧 `database/schema.sql`，历史基线）；把 `DB_NAME` 切到 `argument_annotator_v2` **不得先于 backend P2 路由切换**（与 P2 路由、旧 `audit_logs` 读写改造同一窗口，窗口由 team-lead 排期）。P1 期间 `argument_annotator_v2` 仅用于新模块与 qa 测试库 `argument_annotator_v2_test`；旧库只读保留一阶段用于迁移对照。

随后访问 <http://localhost:3000/>，前端由后端托管。

## 四、当前目录结构

```text
.
├─ database/                # 数据库脚本、迁移与报告（详见 database/README.md）
│  ├─ schema_v2.sql         # 目标库 argument_annotator_v2 唯一 DDL + 种子（默认 27 表）
│  ├─ schema_v2_optional_cache.sql  # 可选缓存表（→28 表，P4 启用）
│  ├─ migrations/           # 预检/备份/01～10 分段迁移/run_all/verify_migration/99_rollback
│  ├─ fixtures/             # 夹具（00_seed_base + a / a_prime / b / c_base、legacy-docs.sample.json）与约束边界测试
│  ├─ reports/              # reconciliation.md（P1 对账实跑）；运行产物不入库
│  └─ schema.sql、reset.sql # 旧库 argument_annotator 历史基线（12 表），仅迁移对照、不再用于新装
├─ frontend/
│  └─ index.html            # 可运行前端（Vue 3 + axios，单文件）
├─ server/                  # 后端（Express + mysql2 + MySQL）
│  ├─ app.js                # 入口与路由挂载
│  ├─ db.js                 # mysql2 连接池
│  ├─ middleware/           # JWT 鉴权
│  ├─ routes/               # auth / users / labels / tasks / annotations /
│  │                        # adjudications / documents / exports / teaching / admin
│  ├─ utils/                # 统一响应、裁判理由抽取、最终版本合并
│  ├─ exports/              # 导出产物（运行时生成，已忽略）
│  └─ .env.example          # 环境变量模板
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

## 六、约定

- 文档一律使用 **Markdown** 维护，便于评审与版本对比；需要提交 Word 版本时另行导出，不反向修改。
- 团队协作走 `main` + `dev` 分支，功能开发在 `dev` 上提交，稳定后合并回 `main`。
- 提交信息使用简洁的祈使句，例如：`docs: 补充冲突解决阶段的待确认问题`。


