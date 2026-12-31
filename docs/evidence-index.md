# 过程证据索引（LAAS · 第 56 组）

> 角色：`docs-acceptance`（Q-A6/U-07 已确认收尾文档归本角色）；版本：v1.0（2026-12-31，P4/T11 落盘）。
> 用途：对应课堂要求“过程证据（非常重要）”（`<基线>/课堂录音大作业要求部分ai整理归纳.md` §4.3 第 4 项），为评审/答辩提供**一处可查的入口**：每条证据只给路径与核验方法，不复述内容、不替代原始记录。
> 规则：本索引只指向仓库内**已存在**的文件；证据的通过/失败结论一律引用原始记录（`tests/GAPS.md`、`docs/specs/qa-verify.md`、各报告），本索引不写“已通过”的自评结论。
> 相邻交付物：安装部署与用户手册（课堂 §4.3 第 3 项）→ `docs/deployment.md`、`docs/user-manual.md`；环境与启动 → `docs/setup.md`。
> 路径缩写：`<基线>` = `docs/requirements/requirements-from-past-group-homework-and-class-sumarries`；`<设计>` = `<基线>/设计文档`；`<用例>` = `<基线>/用例`；`<需求>` = `<基线>/需求`。

---

## 一、交付物总览（对应课堂 §4.3 的四项）

| 课堂 §4.3 项 | 交付物 | 路径 |
|---|---|---|
| 1 系统源码 | 后端（kernel/domain/modules/routes）+ 前端（views/components/stores/api/domain）+ 数据库脚本 | `server/`、`frontend/`、`database/`（`database/schema_v2.sql` 27 表、`database/teaching_schema.sql` 15 张 `teaching_*` 表、`database/migrations/`、`database/fixtures/`、`database/grants/`） |
| 2 测试与质量/安全 | 测试套件与门禁 | `tests/`（`unit`/`db`/`integration`/`contract`/`e2e`）、`tests/GAPS.md`、`tests/README.md`、CI 配置随 `tests/`/仓库根（见 §六） |
| 3 安装部署与用户手册 | 部署文档、用户手册、环境文档 | `docs/deployment.md`、`docs/user-manual.md`、`docs/setup.md` |
| 4 过程证据 | 本索引 + 需求/用例/设计文档族 + 决策与问答记录 + 讨论过程记录 | 本文件；`docs/requirements/requirements-from-past-group-homework-and-class-sumarries/`（需求 / 用例 / 设计 / 大作业要求与demo）；`docs/decisions/`；`docs/trace/`；`docs/specs/`、`docs/plans/` |

---

## 二、需求追踪链（§4.3 第 4 项 · 重点）

**链条写法**（与 SRS 附录 A.1 第 5 条的“RID → UC/R → 模块 → 代码 → TC”一致，可现场抽查任一条走通）：

> 需求条目（SRS `RID-…`）→ 用例/业务规则（`<用例>` UC-xx / BR-xx）→ 模块（`guide/task/annotation/adjudication/export/teaching`）→ 代码文件与函数 → 测试用例（`TC-UCxx-yy`，文件路径）

**示例链 1（关系裁定同事务冻结快照）**

| 环节 | 位置 |
|---|---|
| 需求 | SRS `RID-F4-08`（`<需求>/_src/03_功能需求_F4-F6.md`，3.2.4 表） |
| 用例/规则 | UC-12（`<用例>/03_F4-F6_裁定输出与教学支持.md`）+ BR-62 |
| 模块 | `adjudication`（提交链路）+ `kernel/snapshot`（快照机制） |
| 代码 | `server/modules/adjudication/service/index.js` → `submitRelationAdjudication`（同一事务内 `annotationResultPort.commitUniqueRelationSet` → `SnapshotService.freeze`）；`server/kernel/snapshot/`（`freeze`/`loadByUniqueRelationSet`/`findActiveByDocument`） |
| 测试 | `tests/e2e/uc12/TC-UC12-03.test.js`（正常多版本裁定并冻结快照）、`tests/e2e/uc12/TC-UC12-15.test.js`（终态夹具 `#701/#901/#711`）、集成 `tests/integration/workflow.test.js` |

**示例链 2（裁定入口权限与 403 次序）**

| 环节 | 位置 |
|---|---|
| 需求 | SRS `RID-F4-01`、`RID-G-01`（`<需求>/_src/03_…`、`04_非功能与附录ABC.md` 3.6） |
| 用例/规则 | UC-12 备选流程 1a（`<用例>/03_…`）+ `<用例>/00` §六 15 + `<用例>/07` §2.7 权限矩阵 |
| 模块 | `kernel/identity`（`PermissionService`，7 方法；经 `TaskAccessPort` 判成员与独立性） |
| 代码 | `server/kernel/identity/permissionService.js`（`assertCanAdjudicate`，403 次序 `NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR`）、`server/kernel/identity/taskAccessPort.js` |
| 测试 | `tests/e2e/uc12/TC-UC12-07a.test.js`、`TC-UC12-07b.test.js`（子例 1 `FORBIDDEN_NOT_MEMBER`、子例 2 `FORBIDDEN_NOT_ADJUDICATOR`）、`tests/integration/permission.test.js`、`tests/unit/kernel/identity.test.js` |

**示例链 3（10% 颗粒度差异度只提示不阻断）**

| 环节 | 位置 |
|---|---|
| 需求 | SRS `RID-F6-11`（教学侧）与 SRS 附录 C C.2 `D-10`（`<需求>/_src/04_非功能与附录ABC.md`） |
| 用例/规则 | `<用例>/05` §8.2 D-10；BR-34（`<用例>/02_…`）、BR-77（`<用例>/03_…`） |
| 模块 | `domain/granularity`（共享纯函数，生产与教学复用） |
| 代码 | `server/domain/granularity/index.js`（`computePropositionGranularity` / `computeRelationStructureGranularity`，默认权重 0.4/0.3/0.3、阈值 10、θ=0.5，`blocking` 恒 `false`）；`server/modules/teaching/service/`（教学侧复用） |
| 测试 | `tests/unit/domain/granularity.test.js`（单测）；生产侧工作台 `granularityHint` 覆盖见 `tests/e2e/uc12/`；教学侧复用见 `tests/e2e/teaching/TC-UC17-04.test.js`、`TC-UC18-01.test.js`（**已落地，P4 复核全绿**，`tests/GAPS.md` §5） |

**全量追踪矩阵（抽查用的底表）**

- SRS 附录 A（`<需求>/_src/04_非功能与附录ABC.md` A.1～A.5；A.3 由 `_build/make_srs.py` 的 `{{RID_MATRIX}}` 自动汇总，100 条 RID）
- 用例追溯矩阵 `<用例>/06_追溯矩阵.md`（§二 34 行：需求 → 用例 → 模块 → 测试；§三/§四/§五 缺口去向；§7.1 18 个 UC 映射）
- 设计与需求的联动修订台账 `docs/trace/appendix-c-mapping.md`（设计附录 C 23 行 ↔ 需求/用例落点，**23/23 已回写**）与 `docs/trace/round7-recheck.md`

---

## 三、设计决策理由

| 证据 | 位置 |
|---|---|
| 架构决策记录 ADR-01～ADR-08（备选方案/决策/代价/如何检验） | 设计 v1.1 第 4 章（docx/pdf：`<设计>/法律论证标注与教学支持系统_设计文档_第56组_v1.1.docx`/`.pdf`；可检索全文 `<设计>/_debate/final_doc_text.txt`，1003 行） |
| 分期路线与风险（表 8-1/8-3） | 同上第 8 章；`docs/plans/*.md` 各角色计划 |
| 讨论过程与取舍（多轮红队评审/仲裁稿） | `<设计>/_debate/round0_brief.md`、`round1_R1～R4`、`round2_*`、`round3_*`、`round4_R5_红队评审.md`、`round5_*`、`round6_R5_终审.md`、`round7_R5_复核.md`、`round2.5_arbitration_draft.md` |
| 需求阶段决策（D1–D12、评审修订、P2/P3/P4 回写记录） | `<需求>/00_SRS决策记录.md`（§一～§八），以及 `_SRS讨论_第一轮背景.md`、`_SRS讨论_第一轮汇总与决策表.md` |
| 已裁决口径与“最终值”入口 | `docs/decisions/decided-baseline.md`；问答依据 `docs/decisions/answers/*.md`（backend/kernel/db/frontend/qa/docs 六份，只读保留原貌） |
| 需求冲突与默认口径 | `<用例>/05_需求冲突与默认口径.md`（7 条需甲方裁决 + 11 条团队默认口径 + 6 条范围外） |

---

## 四、Git 提交记录、版本号与依赖锁定

| 项 | 位置与核验方法 |
|---|---|
| 提交历史（**分阶段多次提交**，非最后一次性提交） | `git log --oneline`；提交信息以角色前缀开头（`db-migration:`/`kernel-domain:`/`backend-modules:`/`frontend-dev:`/`qa-verify:`/`docs-acceptance:`），如近期：`445c38e docs-acceptance: P3 实值回写与最终文档重建`、`a3f0137 qa-verify: P3 全量26条TC与门禁收尾`、`4100d5a frontend-dev: P3 关系裁定、导出与结果查阅及指南管理`、`40bdd07 backend-modules: P3 硬校验、导出与统一信封收尾`、`1619ead db-migration: 增加应用账号授权与P3夹具` |
| 早期基线提交 | 仓库初版 3 个提交，主提交 `5550cc8`（设计文档 §2.1 现状基线） |
| 变更范围（每角色只改自己授权路径） | `.codebuddy/agents/*.md`（角色边界）、`docs/specs/*.md` §1（写入范围）、`git show --stat <commit>` 逐次核对 |
| 依赖锁定 | `server/package-lock.json`、`frontend/package-lock.json`、`tests/package-lock.json`（部署用 `npm ci` 可复现） |
| 版本号 | SRS **v1.2**（`<需求>/…_软件需求规格说明书_v1.2.docx`，真源 `_src/01～05`）、用例 **v1.1**（`<用例>/…_用例文档_v1.1.docx`，真源 `00～07`）、设计 **v1.1**（`<设计>/…_第56组_v1.1.docx`/`.pdf`，源 `_gen/content_a.py`/`content_b.py` + `build_design.py`/`export_pdf.py`/`export_text.py`）、指南 **v1.2**；历史件 `…_v1.0.docx`/`…_v1.0.pdf` 保留对照 |
| 提交件与源一致性 | 三套文档由脚本生成，不手改二进制；`docx/pdf` 与真源同版本（T10/T12 抽查：表 6-8、附录 B 首表 `users`、附录 C 23 行） |

---

## 五、部署记录

| 证据 | 位置 |
|---|---|
| 部署/安装步骤与可复现清单 | `docs/deployment.md`（§五 干净环境 8 步）、`docs/setup.md` |
| 数据库初始化/迁移/对账报告 | `database/reports/reconciliation.md`（P1 迁移对账 46 项 `diff=0`）、`database/reports/p3_grants_fixtures.md`、`database/reports/p4_teaching_schema.md`（P4 教学表 15 张与授权更新实跑） |
| 应用账号授权与最小权限 | `database/grants/app_account_grants.sql`（42 表逐表授权：39 张 CRUD + `audit_logs`/`export_snapshots`/`exports` 仅 `SELECT,INSERT`；`*_legacy` 零权限），实跑见上述报告 |
| 备份与回滚 | `database/migrations/00_backup.sh`、`database/migrations/99_rollback.md` |
| 环境变量与端口 | `server/.env.example`（模板，`.env` 不入库）；`docs/setup.md` §三 |
| 前端构建 | `frontend/vite.config.js` + `frontend/package.json`（`npm --prefix frontend run build` → `frontend/dist`，属 `.gitignore` 运行产物） |

---

## 六、测试记录与质量门

| 证据 | 位置 | 说明 |
|---|---|---|
| 用例级结果与缺口状态 | `tests/GAPS.md`（§2～§5 各阶段实跑数字、GAP-001～029 清单与状态；qa 唯一维护） | 本索引不复制通过数，以该文件与 qa 报告为准 |
| QA 证据包（DOC-Q5 字段） | `tests/acceptance/evidence-P1.md`～`evidence-P4.md` | 每阶段只记实际执行过的命令与结果（环境、命令、通过/失败/跳过数、退出码、TC 映射、GAPS 摘要、未覆盖范围）；**`evidence-P4.md`** 为 P4 最终复核（2027-01-01，GAP-027/028/029 修复后） |
| 手测清单与执行状态 | `tests/acceptance/manual-checklist.md` | 浏览器真机手测逐项状态；**全部“未执行（待补）”**，`?mock=1` 走查不作验收证据 |
| qa 工作 spec（阶段结论与命令） | `docs/specs/qa-verify.md`、`docs/plans/qa-verify.md` | P1–P4 复核记录；**P4 教学 15 文件 46 项与前端 ci/test/check/build 已落盘并复核**（P4 最终门禁全绿，GAP-001～029 全部 CLOSED）；手测仍未执行 |
| 需求侧 TC 口径 | SRS 附录 A.1 第 7 条、`<用例>/06_追溯矩阵.md` 规则 6 与 §7.1 | TC 编号 `TC-UC{编号}-{两位序号}`；已落地/未落地分别标注（P4 收尾后本表所列 TC 均已落地，通过状态以 qa 报告为准） |
| 后端自测 | `tests/unit`（L1 单测）、`tests/db`（DDL/约束/夹具）、`tests/integration`（审计/幂等/权限/工作流）、`tests/contract`（静态规则/HTTP 探针/410 批次/静态托管） | 详见 `tests/README.md` 与 `tests/GAPS.md` §2～§5 |
| 端到端 | `tests/e2e/uc12`（23 个 TC 文件）、`tests/e2e/uc11/TC-UC11-10`、`tests/e2e/uc14/TC-UC14-12`、`TC-UC14-13`（P3 26 文件 42 项）+ `tests/e2e/teaching`（P4 15 文件 46 项：`TC-UC16-03/04/05/06/07`、`TC-UC17-01/02/04/07/08`、`TC-UC18-01/02/03/04`、`teaching-boundary`） | P4 最终复核 `test:e2e` **88/88、0 skip**（`tests/acceptance/evidence-P4.md` §4） |
| 前端自测 | `frontend/tests/*.test.mjs`（`npm --prefix frontend test`）、`frontend/scripts/check.mjs`（`npm --prefix frontend run check`）、`frontend/vite.config.js`（`run build`） | qa P4 最终复核实跑：`test` 174 pass / 2 todo / 0 fail、`check` 59 文件 0 失败、`build` exit 0；2 个 `test.todo` 不计通过（`tests/acceptance/evidence-P4.md` §3） |
| 静态质量门 | ESLint（`eslint.config.js`）、依赖规则（`depcruise` 配置随 `tests/`）、CI 配置 | qa P4 最终复核：`lint` 0 error / 31 warning、`depcruise` 0 error / 0 warning / 1 info；CI 远端未触发（push 前需配置 Secret `CI_MYSQL_ROOT_PASSWORD`） |
| 手动测试 | 步骤唯一来源 `docs/specs/frontend-dev.md` §6；清单 `tests/acceptance/manual-checklist.md` | **引用固定写法**：“步骤见 `docs/specs/frontend-dev.md` §6；执行结果以 qa-verify 报告与前端提交说明为准”；**当前全部未执行（待补）**，不得写成已通过 |

> 证据纪律：只回填有真实执行证据的用例；`skip`/`todo`/未运行一律在 `tests/GAPS.md` 体现，不写成通过；未执行或凭据缺失时写“未运行 + GAPS 编号 + 阻塞原因”（`docs/decisions/decided-baseline.md` §6）。

---

## 七、协作、会议与 AI 使用记录

| 证据 | 位置 |
|---|---|
| 课堂要求整理（四阶段、过程证据、AI 使用要求） | `<基线>/课堂录音大作业要求部分ai整理归纳.md`；评分要求 `<设计>/大作业设计文档评分要求.md`（含“图中的方法名和参数应与接口定义一致”） |
| 分角色工作 spec 与计划（切任务、完成标准、依赖） | `docs/specs/*.md`、`docs/plans/*.md`（7 个角色：docs-acceptance / kernel-domain / backend-modules / frontend-dev / db-migration / qa-verify / demo-defense） |
| 跨角色问答与拍板依据 | `docs/decisions/answers/*.md`（BE-Q1～Q6、KD-Q1～Q5、DB-Q1～Q5、FE-Q1～Q5、QA-Q1～Q5、DOC-Q1～Q6）；`docs/decisions/decided-baseline.md` §8 变更记录 |
| AI 使用记录（多轮、可追溯） | 设计阶段 7 轮讨论记录 `<设计>/_debate/round*.md`（含红队评审与仲裁稿）；设计第 8 章“AI 使用记录（节选）”见设计 v1.1 附录 D；需求阶段 `_SRS讨论_第一轮背景.md`/`汇总与决策表.md` |
| AI 输出的验证方式 | 各角色 spec 的“完成标准/自检”、`docs/trace/round7-recheck.md`（对红队评审 N1/N2/N3 逐条复核结论 + 行号证据）、`tests/` 门禁、`docs/specs/docs-acceptance.md` §5 固定检查（编号集合/断链/红线/docx 同步/授权路径/不宣称未验证结果） |
| 贡献与分工 | 设计文档封面“编写单位”与各角色提交前缀；`docs/plans/*.md` 任务归属；`<需求>/00_SRS决策记录.md` §三 章节分工（v1.0 记录） |
| 原型与评审材料 | `prototype/index.html`、`<基线>/大作业要求与demo/`（作业要求、用例图与用例描述 docx、原型 HTML、指南 PDF） |

---

## 八、当前未覆盖 / 待补证据（如实登记）

| # | 项 | 现状 | 补齐方式 |
|---|---|---|---|
| 1 | **浏览器真机手测**（`docs/specs/frontend-dev.md` §6 P1–P4、字符索引 1–4 浏览器侧、图示交互 1–5、四类角色 + 教学角色） | **未执行（待补）**；逐项状态见 `tests/acceptance/manual-checklist.md`；`?mock=1` 走查不作验收证据 | 由 qa/前端在有后端 + 数据库 + 浏览器的环境按 §6 步骤执行并回填清单与本文件 §六 |
| 2 | `npm --prefix frontend test` 的 2 个 `test.todo`（DOM 渲染偏移、P3 只读查阅缺口） | 存在且**不计通过**（`tests/acceptance/evidence-P4.md` §7） | 需要浏览器环境补齐；不写成通过 |
| 3 | CI 远端首次运行 | **未触发**（`.github/workflows/ci.yml` 未改；push 前需配置 Secret `CI_MYSQL_ROOT_PASSWORD`） | 由 lead 在首次 push 时配置并触发 |
| 4 | `CORS_ORIGIN` 白名单 | 未实现（`cors({ origin: process.env.CORS_ORIGIN \|\| '*' })`），已在 `docs/deployment.md` §七 与 `docs/setup.md` §3.1 标为待改进 | 由 lead 决定是否在收尾窗口修 `server/app.js` |
| 5 | 审计日志保留期/备份策略、200 并发测试依据、可用性目标等 | SRS 附录 C TBD（TBD-04/05/07 等） | 属甲方/课程待定项，不擅自定值 |

> **已收口（2027-01-01，不再列为未覆盖）**：① 教学支持（P4）用例级验证——`tests/e2e/teaching` 15 文件 46 项与 `tests/db/teaching-ddl.test.js` 7 项已落地并复核全绿，`tests/GAPS.md` GAP-001～029 全部 CLOSED（`tests/acceptance/evidence-P4.md`、`tests/GAPS.md` §5）；② `docs/specs/backend-modules.md` §2.2(c)（GAP-020）与 §3.2（GAP-018）文案已由 backend owner 回写（2027-01-01 核对：`parsed.versionNo` 必填在 §2.2(c)、`CONFLICT_STATE_NOT_RELATION_ANNOTATING` 在 backend spec/plan 0 命中）。

---

## 九、版本记录

- v1.0（2026-12-31，P4/T11 落盘）：新建过程证据索引——映射课堂 §4.3 四项交付物；给出 3 条可现场抽查的需求追踪链（快照冻结 / 403 次序 / 差异度）；索引设计决策理由（ADR、决策记录、7 轮讨论记录）、Git 提交与依赖/版本、部署与对账报告、测试与门禁（含 P3 26 条 TC 与前端自测）、协作/AI 使用记录；并如实列出 5 项未覆盖证据（教学 P4 用例与手测待落盘等）。依据：`docs/setup.md`、`docs/trace/appendix-c-mapping.md`、`<用例>/06_追溯矩阵.md`、`<需求>/_src/04` 附录 A、`tests/GAPS.md`、`database/README.md`。
- v1.0 补记（2027-01-01，P4 收尾实值）：按 qa P4 最终复核（`tests/acceptance/evidence-P4.md`、`tests/GAPS.md` §5）更新——§六 新增 QA 证据包（`tests/acceptance/evidence-P1..P4.md`）与手测清单（`tests/acceptance/manual-checklist.md`）两行，端到端补 P4 教学 15 文件 46 项（`test:e2e` 88/88、0 skip），前端自测/静态门补实跑数字（`test` 174 pass/2 todo、`check` 59 文件 0 失败、`build` exit 0、`lint` 0 error/31 warning、`depcruise` 0 error/0 warning/1 info）；§二 示例链 3 教学侧 TC 由“尚未落盘”改为已落地（`TC-UC17-04`/`TC-UC18-01`）；§八 改为 5 项仍开放项（浏览器真机手测未执行、2 个 `test.todo` 不计通过、CI 远端未触发、`CORS_ORIGIN` 未收窄、TBD 待甲方），并把“教学 P4 用例级验证”与“backend spec §2.2(c)/§3.2 文案”移入“已收口”。
