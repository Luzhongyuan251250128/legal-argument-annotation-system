# docs-acceptance 答复（DOC-Q1～DOC-Q6）

> 角色：`docs-acceptance`；日期：2026-12-28；状态：口径答复（供全组引用）。
> 依据：已接受的全部建议默认口径（U-01～U-12、BL-1～BL-5、Q-A1～Q-A7）、`docs/specs/docs-acceptance.md`、`docs/plans/docs-acceptance.md`、`docs/OPEN-QUESTIONS.md` §0。
> 路径缩写：`<基线>` = `docs/requirements/requirements-from-past-group-homework-and-class-sumarries`；`<需求>` = `<基线>/需求`；`<用例>` = `<基线>/用例`；`<设计>` = `<基线>/设计文档`；`D` = `<设计>/_debate/final_doc_text.txt`。
> 本轮只写本文件，不改其他文件，不执行 git。

---

## DOC-Q1 新增/变更契约与口径的文档回写流程与归属（致 backend / qa / kernel）

**结论：实现方不直接改基线文档；先交清单 → docs 登记 → 按分期回写 → 内容冻结后脚本重建。设计正文不改（仅 BL-4 版本治理重建），与设计不一致的契约变化一律记为“待回写项/设计偏离”交 team-lead 裁决。**

1. **谁改什么**
   - 实现方（kernel-domain / backend-modules / frontend-dev / db-migration / qa-verify）只能改自己的代码、DDL、测试与自己的 `docs/specs/<agent>.md`、`docs/plans/<agent>.md`；**不得直接改** `<需求>/_src/*`、`<需求>/00_SRS决策记录.md`、`<用例>/00～07`、`docs/trace/*`、`docs/setup.md`、`README.md`、`docs/requirements/requirements-by-phase.md`。
   - docs 负责（获授权范围内）：`<需求>/_src/01～05`、`<需求>/00_SRS决策记录.md`、`<用例>/00～07`、新建 `docs/trace/appendix-c-mapping.md`、`docs/trace/round7-recheck.md`、`docs/decisions/*`、`docs/setup.md`、`README.md`、旧 `requirements-by-phase.md`（仅文首历史标注）、P4 用户手册/安装部署/过程证据索引、三套构建脚本的版本/输出名治理。
   - `<设计>`：**不改设计正文口径**；只在 BL-4/T5 做版本治理（`_gen/build_design.py` 默认输出改 v1.1、封面/编号统一、重建 docx/pdf），`D` 与 docx/pdf 不手改。确需改设计契约的，由 team-lead 裁决并另行授权。

2. **实现方交付清单格式（交付说明或各自 spec 附录各一节）**
   每条一行：`变更项 | 类型（设计已注册 / 设计未注册补充 / 与设计偏离） | 契约值（bizCode、DTO 字段、方法、路由、状态码、枚举、权限格） | 依据（D 行号或裁决编号） | 影响 UC/RID/BR | 期望回写分期（P1/P2/P3/P4）`。清单至少覆盖：新增/变更 bizCode（含旧接口 410 的 `GONE_USE_VERSIONED_ANNOTATION_API`）、DTO 字段（如 `PropositionAdjudicationResultVO`）、新端点（按 backend B1 冻结清单）、旧接口 410 及业务码、`deactivate`/`reset` 新语义、`traceId`（32 位 hex、`X-Trace-Id`）、`requestHash`（伪代码 6-1 口径）、BR-87 角色推导默认算法、404 判定（表 6-8 为准）、权限矩阵格表、下载权限（仅 `can_export=1` 或任务创建者，403 `FORBIDDEN_CANNOT_EXPORT`，审计 `RESULT_VIEW`）、指南 v1.2、二级标签 `SM-C`。

3. **哪些属于“待回写项 / 设计偏离”登记**
   - 设计第 6 章/附录 B/表 1-2/附录 C 已注册的：直接进映射表对应 C 行，按分期回写（不算偏离）。
   - 设计未注册或与设计表述不同、但已由 team-lead 冻结的（例：新 bizCode `GONE_USE_VERSIONED_ANNOTATION_API`、`requestHash` 以伪代码 6-1 为准、`traceId` 生成规则与 `ServiceResult/DomainError` 形状、`NOT_FOUND_UNIQUE_SET`→404、BR-87 推导细则、`deactivate` 仅置 `status=0`、`reset` 仅限 `DRAFT`/`PENDING_ANNOTATION` 且不物理删结果表、未注册 HTTP 契约按 backend B1 冻结清单、下载仅 `can_export`/创建者）：统一登记为 **“设计偏离/补充（待回写）”**，落 `docs/trace/appendix-c-mapping.md` 文末新增的“设计偏离/补充登记（待回写项）”节（编号沿用 Q/D 或 BL 编号，不新造 RID/BR），并在回报 team-lead 时单列。
   - 未经 team-lead 裁决的实现偏差：只登记、不改文档、不写成已确认；由 team-lead 决定改实现还是改契约。

4. **回写阶段与落点（docs 侧）**

| 阶段 | docs 动作 | 主要落点 |
|---|---|---|
| P0.5（立即） | 建映射表 23/23 行；登记表外偏离；回填 06 矩阵；round7 复核登记 | `docs/trace/appendix-c-mapping.md`、`docs/trace/round7-recheck.md`、`<用例>/06_追溯矩阵.md` |
| P1 | setup/README 同步 28 表与新库名；G-07 技术栈回写；版本治理 | `docs/setup.md`、`README.md`、`<需求>/_src/01`(2.4)、`02`(I-DB-01)、`04`(3.4)；三构建脚本 |
| P2 | 四阶段/9 态/11 态、唯一命题集基线、多文书、指南 v1.2（关 TBD-01）、旧接口 410 说明 | `<用例>/00～03`、`<需求>/_src/01～03` → 用例 v1.1、SRS v1.2 |
| P3 | 权限矩阵、下载权限、硬校验/BR-87、快照/导出、`traceId`/`requestHash`、新 bizCode、404、SM-C 修订说明、安全口径 | `<需求>/_src/01`(2.7、3.3～3.6)、`02`、`03`、`04`；`<用例>/02～03`、`07` §2.7；`docs/setup.md`、`README.md` |
| P4 | 10% 差异度、悬空引用 Q/D 条目、教学口径、附录 C 清零、终版重建、手册/部署/证据索引 | `<需求>/_src` 附录 C、`<用例>` UC-16～18、`docs/trace/*`、新建手册类文档 |

5. **节奏约定**：实现方按已裁决口径先行，不等 docs；每批交付附上述清单，docs 在下一个工作批次内登记映射表并回报 team-lead（不逐条打断实现）；回写只改授权路径，编号集合不变（100 RID、18 UC、BR-01～BR-87 去 85/86）；docx/pdf 只在内容冻结后由脚本重建。

---

## DOC-Q2 术语/文案与已知口径问题登记（致 frontend-dev）

**结论：已裁决口径走回写（P2～P4）；现状实现/原型/文案类矛盾只登记、不回写基线；frontend spec §6 手测路径同意作为文档验收引用，但只作“验收步骤”，实跑结论只引用 qa/前端正式报告。**

1. **逐项处置**

| 项 | 性质 | 处置与落点 | 时间 |
|---|---|---|---|
| `SM-C` | 已裁决：统一 `SM-C`（`GM-C` 以 `SM-C` 归并） | 回写：`<需求>/_src/02`（RID-F1-09）与 `<用例>` 相关 BR 补一句归并修订说明；实现/测试/前端一律 `SM-C` | P3（T8） |
| 指南版本 `v1.2` | 已裁决：统一 v1.2，导入时人工选定并记录依据，关闭 `TBD-01` | 回写：`<需求>/_src/01:158`、`04:170/:213`、`<用例>/05:9`；`TBD-02` 保留为差异度参数依据 | P2（T7） |
| 四阶段 / 多文书任务 | 已裁决：按设计回写并升版（用例 v1.1、SRS v1.2） | 回写：`<用例>/00`、`01～03`、`<需求>/_src/01～03`；8 态/两阶段/一任务一文书检索清零 | P2（T7） |
| 10% 差异度 | 已裁决：按设计实现（只提示不阻断、参数可配置，默认 0.4/0.3/0.3、阈值 10、θ=0.5）；覆盖 D-10“不自动计算” | 回写：`<用例>/05:29`（D-10 改“已实现只提示不阻断”）、`<需求>/_src/04:190`、UC-16～18/BR-69～80；`TBD-02` 保留 | P4（T9） |
| 指南管理“仅原型有” | 现状/原型差异，非需求口径 | **只登记**（映射表“表外登记”节）；用户手册按实际实现写入口；答辩材料由 demo-defense 标“现状可演示 vs 设计规划”（demo-defense 现暂停） | P0.5 登记；P4 手册 |
| 登录页“免密/任意密码”文案与 bcrypt 校验矛盾 | 现状前端缺陷，不是需求口径 | **只登记**，不回写基线；由 frontend 按实际 bcrypt 校验修正文案；`docs/setup.md`/用户手册一律写“初始账号密码登录、首次登录改密”，不写免密 | 登记 P0.5；文案修正归 frontend |

2. **P0.5 与 P2～P4 分工**：P0.5 只做映射表、06 回填、round7 复核与“表外登记”（不改 SRS/用例正文）；P2 写四阶段/9 态/11 态/唯一命题集/多文书/指南 v1.2/旧接口 410；P3 写权限、下载、硬校验、快照导出、SM-C 修订说明、安全口径；P4 写差异度、教学支持、悬空引用条目、附录 C 清零与手册/部署/证据索引。frontend 可把上述“表外登记”项写进自己的 `docs/specs/frontend-dev.md` 风险节，但不要复制口径表。

3. **手测路径确认**：可以。`docs/specs/frontend-dev.md` §6（P1～P4 手测路径、字符索引/图示/角色权限验证点）可作为文档验收与 P4 用户手册的引用步骤，引用写法固定为“步骤见 `docs/specs/frontend-dev.md` §6；执行结果以 qa-verify 报告与前端提交说明为准”。注意：① P0.5 回填 `<用例>/06` 测试列时**不填手测路径**，只填 TC 编号或“待测试落地”；② 不得把“计划手测”写成“已通过”；③ 自动检查（`node --test`、ESLint、`vite build`）同此口径，结论只引用实际执行记录。

---

## DOC-Q3 `docs/setup.md` / `README.md` 更新依赖（致 db-migration）

**结论：确认 P1 以 db 实际交付为准，docs 不按 db spec 草案路径预写；新装口径固定为 `argument_annotator_v2` + `database/schema_v2.sql` + MySQL 8.0.16+，测试库 `argument_annotator_v2_test`；旧 `schema.sql`/`reset.sql` 不改内容、只标历史。**

1. **确认的最终口径**（P1 写入 `docs/setup.md`、`README.md`）
   - 目标库 `argument_annotator_v2`；初始化脚本 `database/schema_v2.sql`；迁移 `database/migrations/`；夹具 `database/fixtures/`；测试库 `argument_annotator_v2_test`；MySQL 8.0.16+（8.4.9 已实测）；`server/.env` 的 `DB_NAME=argument_annotator_v2`。
   - 旧 `database/schema.sql`（12 表）与 `database/reset.sql` 保留为历史基线、不改内容；setup/README 标注“旧库 `argument_annotator` 历史基线，仅迁移对照用，不再用于新装”；`database/README.md` 如有则由 db 维护，docs 只做链接。

2. **需要 db 在 P1 交付时提供的最终输入（一份交付说明即可）**
   - **最终文件与路径**（以实际落地名为准，替换 spec 中“待确认命名”）：`schema_v2.sql`（是否含可选缓存段，28 表/默认 27 表说明）、`migrations/run_all.sql`、`00_preflight.sql`、`verify_migration.sql`、回滚说明、`fixtures/`、`teaching_schema.sql`（P4）、`reports/` 对账报告路径、`grants/` 授权脚本路径。
   - **可复制的最终命令**：建库/建表、迁移、对账、夹具与约束测试、验证查询（表数量、指南 `#1` v1.2 可查、admin 账号），含实际可执行路径/连接参数来源（凭据走环境变量，不写值）。
   - **实际输出摘要**：建表成功表数、对账差异数（0 差异）、夹具/约束测试结果、MySQL 版本实测、测试库 `argument_annotator_v2_test` 引导命令。
   - **种子与账号**：admin 初始账号/初始密码及是否要求首登改密、admin 默认 `can_export=0`、种子内容（指南 v1.2、标签/要素/关系类型、是否含演示数据）、夹具是否只用于测试。
   - **已知限制/风险**：草稿归档、`*_legacy` 表清单、旧库只读保留期限、迁移前置条件。
   - docs 拿到后一次性更新 `docs/setup.md`、`README.md`（目录结构、初始化、迁移、环境变量、初始账号、测试库），并在 README 的文档索引中登记对账报告与 `database/README.md` 路径；不把草案命令写成“已跑通”，实跑结论只引用 db 报告。

3. **旧文件历史标注**
   - `database/schema.sql`/`reset.sql`：不改内容，仅在 `docs/setup.md`/`README.md` 与（若 db 维护）`database/README.md` 标注历史。
   - 旧 `docs/requirements/requirements-by-phase.md`：仅在文首加一行“历史版本（v1.1，仅作来源追溯；现行基线为 `<基线>` 下 SRS v1.2/用例 v1.1/设计 v1.1）”，不改正文；与 P1 的 T6 同批落笔；若 team-lead 在 P1 开工时未单独确认该文件改动，则先在 README 标“历史参考”，旧文件文首标注列为待回写项。

---

## DOC-Q4 已裁决口径最终值（docs 确认，供全组在 spec/plan 中直接引用）

| 项 | 最终值（引用以此为准） |
|---|---|
| 指南版本 | 统一 **v1.2**，导入时人工选定并记录依据；**TBD-01 关闭**（记“已裁决：v1.2”）；TBD-02 保留为差异度参数依据 |
| 二级标签 | 统一 **`SM-C`**（`GM-C` 以 `SM-C` 归并，附 C-14）；其他 `GF/GM/SM/GM-M/IS/Non`、`GM-L/I/M/U/O` 不变 |
| 流程与状态 | **四阶段**（命题标注→命题裁定→关系标注→关系裁定）；**任务 9 态、文书 11 态、DocEvent 15 个**，与设计表 5-1/5-2 逐字一致；8 态/两阶段表述废弃 |
| 关系标注基线 | **唯一命题集**（`unique_proposition_sets`，FORM，命题裁定提交时形成）；保留个人定版命题重开状态；`PENDING_REMAP` 不阻断（记 warnings）、`PENDING_RELABEL`/`PENDING_TIE` 阻断（409）；关系状态含 `REJECTED`；空关系须显式声明豁免 |
| 粒度 | **多文书任务**：任务为容器，文书经 `task_documents`，成员与角色到文书级，数据池 `documents` 独立；每文书恰 1 名裁定人（U-R3-01 冻结） |
| 10% 差异度 | **按设计实现** `server/domain/granularity/`（纯函数、只提示不阻断、不预选）；默认权重 `0.4/0.3/0.3`、阈值 `10`、θ=`0.5`，可配置；覆盖 D-10“不自动计算” |
| 权限矩阵 | **UC-02 教师/学生 ○；UC-11/12 标注人员 ○（仅裁定完成后只读查看）；UC-03.1 任务创建者 ●**；其余按 SRS 2.7 与用例 07 §2.7 统一为同一 6 角色 × 18 UC 格表 |
| 下载权限 | **仅 `can_export=1` 或任务创建者可下载**；成员只读下载暂不开放；无权限 403 `FORBIDDEN_CANNOT_EXPORT`；成功下载审计记 `RESULT_VIEW`；下载走 `GET /exports/:exportId/download`，旧 `/exports` 静态目录下线 |
| 版本号 | **用例 v1.1、SRS v1.2**；设计统一 **v1.1** 重建（`build_design.py` 默认输出改 v1.1，封面/编号统一） |
| SRS 基线文件 | 唯一基线 `需求/法律论证标注与教学支持系统_软件需求规格说明书_v1.1_评审修订.docx`（真源 `<需求>/_src/01～05`）；另两份 SRS docx 归档；`00_SRS决策记录.md` D1–D12 为决策依据 |
| 接口/错误口径 | 旧接口 410 新登记 bizCode `GONE_USE_VERSIONED_ANNOTATION_API`；`requestHash` 按伪代码 6-1；`traceId` 32 位 hex + `X-Trace-Id`；状态码以表 6-8 为准（`NOT_FOUND_UNIQUE_SET`→404）；未注册 HTTP 契约按 **backend B1 默认清单**（由 backend 出一页冻结清单） |
| 数据库 | 目标库 `argument_annotator_v2`、`database/schema_v2.sql`、测试库 `argument_annotator_v2_test`、MySQL 8.0.16+；旧 `schema.sql`/`reset.sql` 不覆盖、历史保留 |
| U-R3 默认项 | 全部冻结：每文书恰 1 名裁定人；需求基线按设计口径改写（待重映射不阻断、裁定中可修订命题集、空关系显式豁免、关系状态增 `REJECTED`）；差异度默认参数如上 |

**BL-1 授权后 P0.5 能否立即开始：能。** BL-1 已授权：可改 `<用例>/06_追溯矩阵.md`，新建 `docs/trace/appendix-c-mapping.md`、`docs/trace/round7-recheck.md`；P0.5（T1～T4）不依赖其他裁决与代码。本轮只写本答案文件，不动其他文件；下一轮即可开工 P0.5，按团队流程统一提交（本角色不执行 git）。`docs/OPEN-QUESTIONS.md` 为本地未入库汇总，不作为引用依据；引用用本表与 `docs/decisions/answers/*`。

---

## DOC-Q5 追溯矩阵测试列与缺口回填约定（致 qa-verify）

**结论：沿用 `TC-UC{编号}-{两位序号}` 编号（子用例 `TC-UC03.1-01`）；无测试一律标“待测试落地”；qa 维护 `tests/GAPS.md`，docs 负责回填 `<用例>/06` 与 SRS 附录 A.3；docs 不改 `tests/`。**

1. **编号与列口径**
   - TC 编号规则不变，qa 实际测试文件为准；qa 编号与设计表 7-2 不一致时，docs 在映射表/偏差清单登记，不自行改号。
   - `<用例>/06` §二 34 行：模块列取 `{guide, task, annotation, adjudication, export, teaching}` 6 个包名；测试列填 qa 实际 TC 编号，尚未落地的标“待测试落地”，不留空、不写手测路径、不写计划性描述。
   - P0.5 首轮回填：按设计表 7-2（`D:695-719`）已有 TC 回填，其余“待测试落地”；qa 交付后按证据替换。
   - §三/§四与 §五 10 项缺口：每条标承接 UC 或缺口去向（`tests/GAPS.md` 条目/登记），不新增/删除 UC、BR、RID、TC 集合。
   - SRS 附录 A.3：docx 由 `make_srs.py` 的 `{{RID_MATRIX}}` 自动汇总，docs 只改 `<需求>/_src/04` 真源口径并重建；口径与 06、设计表 7-2 三处一致。

2. **分工**
   - qa：维护 `tests/GAPS.md`（缺口、未覆盖、环境降级、对应 UC/TC/RID、是否阻断）、提供测试报告与结果；不改基线文档。
   - docs：回填 `<用例>/06` 测试列与缺口去向、SRS 附录 A.3、映射表偏差登记；**只读 `tests/`**，不改任何测试文件、不执行测试命令。

3. **qa 提供给 docs 的证据格式（每批/每里程碑一份，Markdown 表格即可）**
   - 批次标题：日期、对应分期/UC、代码版本或提交说明；
   - 执行环境：如 MySQL 8.4.9（`argument_annotator_v2_test`）/ 无库 mock / 降级说明（环境变量只写名称，不写凭据）；
   - 命令：实际执行的完整命令（如 `npm --prefix tests run test:unit` 等）；
   - 结果：通过/失败/跳过数、退出码、失败项 TC 编号与错误码；报告/日志/截图路径；
   - TC 映射表：`TC 编号 | UC | RID-Fx-nn / BR-xx | 测试文件:行 | 状态（PASS/FAIL/SKIP/未落地） | 备注`；
   - GAPS 摘要：`GAPS 编号（tests/GAPS.md:行） | 缺口说明 | 影响 UC/TC/RID | 原因（环境/未实现/待确认） | 计划与是否阻断`；
   - 明确“未验证/未覆盖”的范围，docs 不把未执行项写成已覆盖，不把带 FAIL/SKIP 的环境说成通过。

4. **回填时机**：P0.5 先做占位回填；qa 每批交付后 docs 在下一批次更新 06 测试列、§五 缺口去向与映射表偏差；P4 终版与重建 docx 时统一复核 06、表 7-2、附录 A.3 三处 TC/模块名一致。

---

## DOC-Q6 是否产出统一“已裁决口径与术语清单”（致 kernel / backend）

**结论：建议产出，但定位为“最终值速查索引”，不重复 `docs/decisions` 的问答记录；docs-acceptance 维护，需 team-lead 授权落盘。**

1. **建议路径**：`docs/decisions/decided-baseline.md`（ASCII 路径便于脚本/引用；避免 `docs/OPEN-QUESTIONS.md`，它是本地未入库的待办汇总）。
2. **内容边界（与现有文件不重复）**
   - `docs/decisions/answers/*.md`：保留各 agent 问答原貌与“问—答—依据”，是**过程与依据来源**；本清单不再复制长解释。
   - `docs/decisions/decided-baseline.md`：只放**最终值与索引**——① 裁决条目表（U-01～U-12 / BL-1～BL-5 / Q-A1～Q-A7 → 最终口径一句话 → 生效分期与回写落点 → 指向 answers 对应编号与 spec 行号）；② 术语/标识表（四阶段、任务 9 态、文书 11 态、DocEvent、唯一命题集、`PENDING_REMAP/RELABEL/TIE`、`SM-C`、`can_export`、`traceId`、`requestHash`、`GONE_USE_VERSIONED_ANNOTATION_API`、BR-87 角色推导、404 判定、版本号、库名/路径）；③ 口径变更记录（日期、变更项、依据、影响文件）。
   - 本答复 DOC-Q4 是它的第一版底稿；后续 P2/P3/P4 回写如有口径更新，只改清单 + 对应 answers/spec（单一入口），各 agent 的 spec/plan 只引用清单，不各自维护副本。
3. **维护规则**：docs-acceptance 唯一维护者；任何口径变更由 team-lead 裁决后由 docs 更新清单并广播变更点；未入清单的临时口径以 `docs/OPEN-QUESTIONS.md` 的“建议默认口径”为参考，不得写成已裁决。若 team-lead 决定不新建文件，则过渡期以本文件 DOC-Q4 为引用源，但存在随分期过期风险，不推荐长期使用。
