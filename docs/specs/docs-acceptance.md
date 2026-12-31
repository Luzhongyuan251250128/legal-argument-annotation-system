# docs-acceptance 工作 spec（文档与验收口径）

> 修订记录（2026-12-31，第 8 版）：**P3 收尾实值回写**——① `docs/setup.md`/`README.md` 按已落盘实值与 qa P3 复核改写：`database/grants/app_account_grants.sql` 已交付并实测（27 表逐表授权：24 常规表 `SELECT/INSERT/UPDATE/DELETE`、`audit_logs`/`export_snapshots`/`exports` 仅 `SELECT/INSERT`、`laas_app@localhost/@127.0.0.1`、口令占位 `__APP_DB_PASSWORD__`（真实口令不入库/不提交，给出脱敏执行命令）、`idempotency_records` 保持常规表权限、`*_legacy` 零权限）；backend P3 实值（`/health` 与保留路由统一信封已生效、旧 `POST /tasks/:id/adjudicate` 已删除（404）、`/exports` 静态目录与 `LEGACY_STATIC_EXPORTS` 已移除、`LEGACY_410_BATCHES` 代码默认空 / `.env.example` 为 P3 六批、导出/结果/下载端点已实现并验证）；CORS 按代码实值仍为 `cors({ origin: process.env.CORS_ORIGIN \|\| '*' })`（白名单为目标口径/待改进，**未写成已收窄**）；两文档新增「八、分期交付状态」（P1/P2/P3 已交付、P4 未交付与待改进清单）；② `<用例>/06_追溯矩阵.md` 按 qa 已落地的 26 条 TC 回填——§二 7 行 `待测试落地` 占位清零（改为 `无 TC（…，见 §五）`）、6 行已落地 TC 标“（已落地）”、§一 规则 2/6 与 §7.2 规则 4 与 §7.4 更新、`tests/GAPS.md GAP-009` 引用按 CLOSED 实情改写；③ `<需求>/_src/04` A.1 第 7 条测试落地口径更新；`<用例>/README.md` 尚未完成项同步；按既有脚本重建 **SRS v1.2 docx**（Word 统计 49 页）与 **用例 v1.1 docx**（60 页）并在脚本修订记录行补记；④ GAP-016②/GAP-018 口径核对：设计源表 7-1（07b 子例 1 `FORBIDDEN_NOT_MEMBER`、14a `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`）、`<需求>/_src/01` 2.7 与 `02` RID-F1-01/F2-15、`<用例>/01`/`02`/`03` 均已对齐冻结口径（本轮无需再改）；剩 `docs/specs/backend-modules.md` §2.2(c)/§3.2 为他人文档，回报 team-lead；⑤ `docs/decisions/decided-baseline.md` §2/§4/§5 与 §8 补 P3 交付实值与变更记录；映射表仍 **21/23**（C-05、C-22 留 P4/T9），C-1/C-7/D-04/D-10 偏离仍登记留 P4/T9。P4（T9/T11）未提前执行。
>
> 修订记录（2026-12-31，第 7 版）：**P3（T8）回写 + T10 重建完成**——① 权限矩阵 6 角色 × 18 UC 在 `<需求>/_src/01` 2.7 与 `<用例>/07` §2.7 统一并逐格一致（UC-02 教师/学生 ○、UC-11/12 标注人员 ○ 仅裁定完成后只读查看、UC-03.1 任务创建者 ● 并改写 SRS 01 原注）；② 导出与下载按 U-10 写入（`can_export=1` 或 `roles` 含 `creator`、`/auth/me.canExport`、`PUT /admin/users/:id/can-export`、403 `FORBIDDEN_CANNOT_EXPORT`、`RESULT_VIEW` 审计、`GET /exports/:exportId/download`、旧 `/exports` 静态目录下线、成员只读下载不开放）；③ 硬校验与空关系（6 个 check id、`declareNoRelation` + 理由去空白≥10 字、`PENDING_REMAP` 不阻断、`PENDING_RELABEL`/`PENDING_TIE` 阻断、`REJECTED` 不计阻断）；④ 快照与导出（同事务冻结、不新增 `diagram_hash` 列、`manifest_json.snapshot_ids[]`、`guideline_version` 文本快照、部分未裁定 409 `CONFLICT_EXPORT_TASK_NOT_READY`、`NOT_FOUND_UNIQUE_SET`→404）；⑤ 专家裁决开关创建时设定并快照 + `expert_referrals` 4 状态；⑥ 安全与接口（字符索引 UTF-16 闭开区间、CORS 白名单、审计 9 类 + `ACCESS_DENIED`（10 个 `event_type`）与 `result` 4 值、`traceId`/`requestHash`、404/422 口径、`admin` 403 `FORBIDDEN_NOT_GUIDE_ADMIN`、保留路由 P3 统一信封、`PUT /admin/users/:id/can-export`）；⑦ P3 读与导出批 410；⑧ `SM-C` 归并修订说明；⑨ P2 遗留文案同步（403 次序 `NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR`、TC-UC12-07b 子例 1 `FORBIDDEN_NOT_MEMBER`、TC-UC12-14a `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`、TC-UC12-14b `RELATION_ADJUDICATION`+`DENIED`、E01 失败不写业务审计、`POST /guides` 的 `parsed.versionNo` 必填）；⑩ 设计正文回写 5 项（表 6-8 第 60 码、表 6-4b `PropositionAdjudicationResultVO`、表 7-1 三处 TC、7.1 S2 403 次序、1.4/7.5/附录 C 回写状态）经 `_gen` 与 `build_design.py`/`export_pdf.py` 重建；SRS v1.2 docx、用例 v1.1 docx、设计 v1.1 docx/pdf 重建；`docs/setup.md`/`README.md` 补安全与接口口径；`docs/trace/appendix-c-mapping.md` 回写 21/23（C-05、C-22 待 P4）、B-10 销项；T12 自检通过。P4（T9/T11）未提前执行。
>
> 修订记录（2026-12-31，第 6 版）：**P0.5（T1～T4）与 P2（T7）执行完成**——新建 `docs/trace/appendix-c-mapping.md`（附录 C 23 行映射 + 表外登记 4 项 + 设计偏离/补充登记：BE-Q6 B 表 15 项、C 表 15 项、KD-Q5 D-01～D-15、P2 摘要 4 项 + 三处对齐偏差 A-1～A-7）、`docs/trace/round7-recheck.md`（N1/N2/N3 与 PDF 第 41/53 页目检）；`<用例>/06_追溯矩阵.md` 回填 §二 34 行模块/测试列、§三/§四/§五 缺口去向与 §7.1/§7.4；`<需求>/_src/04` A.1（模块列枚举、两套 TC 口径、待测试落地）、A.3 说明、A.5 方法名注；按 C-04/C-06/C-07/C-08/C-09/C-12 回写 `<用例>/00～03`（四阶段、任务 9 态/文书 11 态、15 个 DocEvent、唯一命题集基线、多文书任务与文书级成员、指南 v1.2 关 TBD-01、P2 写批 410 注记）、`<需求>/_src/01～04`（RID-F1-03、F2-07/08/09/11/13/14/17、F3-07/08/09/16/17、F4-02/05/06/07/08/09/11；3.1.4 旧接口 410 行；Q-01 结项、TBD-01 关闭），补 `00_SRS决策记录.md` §六与 `用例/README.md`；`make_srs.py` 补 v1.2 修订行、`make_docx.py` 补 v1.1 修订行与附录 B（状态词表/DocEvent）、`load_maps` 只取 R-01～R-34 作 R-xx 来源；重建 **SRS v1.2 docx** 与 **用例 v1.1 docx**；T12 自检通过（100 RID / 85 BR / 18 UC、引用 0 断链、“8 态”“两阶段”0 命中、9 态/11 态/15 事件逐字一致）。P3（T8）/P4（T9）未提前执行。
>
> 修订记录（2026-12-31，第 5 版）：P1 续作——**T6 已完成**（依据 db-migration P1 交付说明与 `database/README.md`/`reports/reconciliation.md`）：重写 `docs/setup.md`（目标库 `argument_annotator_v2` + `schema_v2.sql` 默认 27 表/可选缓存 28 表 + 迁移/夹具/测试库/预检备份对账命令 + 种子 `admin`/初始口令 `123456`/`can_export=0`/指南 v1.2 + 登录口径“初始账号密码登录、首次登录改密” + `DB_NAME=argument_annotator_v2`/`DB_USER=laas_app`（授权脚本属 P3 未落盘）+ P1/P2 切库时序 + 旧 `schema.sql`/`reset.sql` 标历史 + 受控下载取代 `/exports/<文件名>`）；更新 `README.md` 文档索引（SRS v1.1/用例 v1.0/设计 v1.1、`decided-baseline.md`、`database/README.md`、`reports/reconciliation.md`，旧需求基线标“历史参考”）、快速启动、目录结构；`docs/requirements/requirements-by-phase.md` 加文首历史行；G-07 回写 `<需求>/_src` 三处（`01` 2.4 约束 1、`02` I-DB-01、`04` 3.4 技术栈行 → Vue 3 + Node.js 18 + Express 4（mysql2 连接池）+ MySQL 8.0.16+，SRS 内 Spring Boot/JDBC 零残留）。**T5 已完成**（见第 4 版记录）。
>
> 修订记录（2026-12-31，第 4 版）：P1 执行记录——**T5 文档版本治理已完成**：三套构建脚本版本号改为单一常量（SRS `需求/_build/make_srs.py` `VERSION=v1.2`/`DOC_NO=SRS-LAAS-56-v1.2`、用例 `用例/_build/make_docx.py` `VERSION=v1.1`、设计 `设计文档/_gen/doc_helpers.py` `DOC_VERSION=v1.1` 并由 `build_design.py`/`content_a.py` 引用），默认输出名/封面/编号/页眉与文件名一致；新增 `<设计>/_gen/export_pdf.py`（Word COM 更新目录域后导出 PDF），设计 docx/pdf 已按 v1.1 重建（PDF 62 页；抽查表 6-8、附录 B 首表 `CREATE TABLE users`（28 表）、附录 C 23 行与 `D` 一致）；`_gen/content_a.py` 封面恢复成员行（与原提交件一致，脚本外手工改动归位到设计源）；旧 `..._第56组_v1.0.pdf` 保留为历史件。**T6 暂停**：`database/` 尚无 P1 最终交付说明（缺 `database/README.md`、`reports/reconciliation.md`、`migrations/`、`grants/`），按 DOC-Q3 不按草案路径预写。**P0.5（T1～T4）未在本轮执行**（`docs/trace/` 尚不存在）。同步更新 §2.1、§2.2。
>
> 修订记录（2026-12-28，第 3 版）：按用户追加两项决策（2026-12-28）更新——① **允许回写设计正文**：撤掉“不改设计正文 / 仅登记待回写偏离 / 是否回写设计正文另行裁决”的限制，`GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码）可写入设计表 6-8、附录 C 回写状态与相关偏离条目，设计源（`_gen/content_a.py`/`content_b.py` 等）与重建设计 docx/pdf 按既有脚本执行，不再另行裁决；② **预先授权**：T5 及之后所有基线文档与构建脚本修改（`_src/*`、`<用例>/*`、`<基线>` 下设计/需求/用例源与三套构建脚本、`docs/setup.md`、`README.md`、旧 `requirements-by-phase.md` 历史标注）已由用户预先授权，不再逐项申请；同步修订 §1/§2.1/§2.2/§4/§6/§7 中相关表述。
>
> 修订记录（2026-12-28，第 2 版）：按已裁决口径（U-01～U-12、BL-1～BL-5、Q-A1～Q-A7，2026-12-28）与跨智能体答复（backend BE-Q1/Q2/Q6、kernel KD-Q1～Q5、db DB-Q1～Q5、frontend FE-Q5、qa QA-Q5、docs DOC-Q1～Q6）更新并复核——Q-A1～Q-A7 改“已裁决”、BL-1～BL-5 改“已确认/已授权”；补 DOC-Q1 回写流程与归属、DOC-Q3 P1 依赖与 P1/P2 切库时序、BE-Q6/KD-Q5 新增与偏离项登记、BE-Q2 的 410 分批、U-10/KD-Q5 D-07 下载与账号级权限、DOC-Q6 `decided-baseline.md` 维护规则；订正“审计 9 类事件”表述为“9 类事件 + ACCESS_DENIED（10 个 `event_type`）”；同步交付路径与验收标准。
>
> 修订记录（2026-12-28，第 1 版）：复核修订——澄清表 1-2 与附录 C 的 C 编号引用；订正 G-06 说明出处、G-07/G-08/G-09/G-04 归属与 P0.5/P1 任务归属；修正 6.9、_src 文件名、课堂要求条目等引用；补齐交付物与计划对齐。

> 角色：项目级智能体 `docs-acceptance`；约束来源：`.codebuddy/agents/docs-acceptance.md`；日期：2026-12-31（第 8 版）。
> 本轮（第 8 版）范围：P3 收尾实值回写——`docs/setup.md`、`README.md`（grants 已交付并实测、backend P3 实值、CORS 未收窄、分期交付状态）、`<用例>/06_追溯矩阵.md`（26 条 TC 落地回填、占位清零）、`<用例>/README.md`、`<需求>/_src/04` A.1 第 7 条与 `00_SRS决策记录.md` §七、`<需求>/_build/make_srs.py` 与 `<用例>/_build/make_docx.py` 修订记录行 + 重建 **SRS v1.2 docx** / **用例 v1.1 docx**、`docs/decisions/decided-baseline.md`；只读 `database/`、`server/`、`frontend/`、`tests/`，不改运行代码；不改其他角色 spec/plan；不执行 git。
> 已裁决口径速查：`docs/decisions/decided-baseline.md`（本角色唯一维护的“最终值与索引”入口）；问答过程与依据见 `docs/decisions/answers/*.md`（只读引用，不复制全文）。
> 路径缩写：`<基线>` = `docs/requirements/requirements-from-past-group-homework-and-class-sumarries`；`<设计>` = `<基线>/设计文档`；`<用例>` = `<基线>/用例`；`<需求>` = `<基线>/需求`；`D` = `<设计>/_debate/final_doc_text.txt`。

## 1. 角色与职责边界

**能改（唯一写入范围）**
- `docs/specs/docs-acceptance.md`（本文件）与配套 `docs/plans/docs-acceptance.md`。
- 已授权（BL-1，2026-12-28）：改 `<用例>/06_追溯矩阵.md`；新建 `docs/trace/appendix-c-mapping.md`、`docs/trace/round7-recheck.md`。
- 已授权（Q-A6/BL-5）：P4 新建用户手册、安装部署文档、过程证据索引（拟 `docs/user-manual.md`、`docs/deployment.md` 或并入 `docs/setup.md`、`docs/evidence-index.md`；路径以 T11 落盘为准）。
- 已预先授权（2026-12-28，第 3 版，用户追加决策）：T5 及之后所有基线文档与构建脚本修改——`<需求>/_src/*.md`、`<需求>/00_SRS决策记录.md`、`<用例>/*.md`（00–07）、`<基线>` 下设计/需求/用例源与三套构建脚本、`docs/setup.md`、`README.md`、`docs/requirements/requirements-by-phase.md`（仅文首历史标注）；不再逐项申请。
- 版本/输出名治理与设计正文回写（BL-4/T5；**2026-12-28 第 3 版已授权**）：`<需求>/_build/make_srs.py`、`<用例>/_build/make_docx.py`、`<设计>/_gen/build_design.py`（默认输出名/封面/编号等版本治理项并重建）；**允许回写设计正文**：`GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码）可写入设计表 6-8、附录 C 回写状态与相关偏离条目，设计源（`_gen/content_a.py`/`content_b.py` 等）与重建设计 docx/pdf 按既有脚本执行，不再另行裁决。
- `docs/decisions/decided-baseline.md`：由本角色唯一维护的“最终值与索引”；`docs/decisions/answers/*.md` 保留问答原貌，只读引用、不修改。
- `docx/pdf` 只由脚本重建，不反向手改二进制；新建文档均落在 `docs/` 下。

**不能改（只读，发现问题只报告）**
- `server/`、`frontend/`、`database/`、`prototype/`、`tests/`；`.codebuddy/agents/*.md` 与其他 agent 的 `docs/specs/*`、`docs/plans/*`。
- `<设计>` 正文：**已允许回写（2026-12-28 第 3 版）**，回写只经设计源（`_gen/content_a.py`/`content_b.py` 等）与既有构建脚本重建设计 docx/pdf；`D` 与 docx/pdf 不手改（随设计源经脚本重建同步）。
- **实现方不改基线文档**（DOC-Q1）：`<需求>/_src/*`、`<需求>/00_SRS决策记录.md`、`<用例>/00～07`、`docs/trace/*`、`docs/setup.md`、`README.md`、`docs/requirements/requirements-by-phase.md` 由本角色按授权回写；实现方的新增/偏离项按其交付清单交本角色登记进 `docs/trace/appendix-c-mapping.md`（文末“设计偏离/补充登记（待回写项）”节）。
- 不执行数据库、构建、部署；不执行任何 git 写操作（commit/push/切换分支由主 Agent 统一处理）；不改业务规则；未经 team-lead 裁决的实现偏差只登记、不改文档、不写成已确认（已裁决口径按 `decided-baseline.md` 回写）；设计正文回写与 T5 起基线文档/构建脚本修改已预先授权（2026-12-28 第 3 版），不再逐项申请。

**交接面**

| 对象 | 我提供 | 我需要 |
|---|---|---|
| team-lead | 冲突清单 + 建议口径（含未裁决偏差单列）、回写后的改动文件/章节/依据、未覆盖检查、T12 闸门结果 | 已裁决口径（已接受）；T5 起基线文档/构建脚本修改与设计正文回写已预先授权（2026-12-28 第 3 版）；P1/P2 切库窗口排期；统一提交 |
| db-migration | 附录 B 28 表口径对照；`docs/setup.md`/`README.md` 写 `argument_annotator_v2`/`database/schema_v2.sql`（默认 27 表，可选缓存 28 表）/测试库 `argument_annotator_v2_test`/MySQL ≥8.0.16 与 P1/P2 切库时序 | P1 交付说明（最终文件与路径、可复制命令、输出摘要、种子与账号、已知限制，DOC-Q3）；`database/reports/reconciliation.md`、`database/README.md` 路径 |
| kernel-domain | 内核契约口径（`ServiceResult`/`DomainError`/`traceId`/`requestHash`/权限 7 方法/审计/快照）与 KD-Q5 登记项 | KD-Q1 最终契约、KD-Q5 D-01～D-15 登记清单；§6.8 表 6-8 的 404/422 口径 |
| backend-modules | B1 未注册 HTTP 契约冻结清单（BE-Q1）、410 分批（BE-Q2）、BE-Q6 新增/变更清单（A/B/C 表）的回写与登记 | 每批交付附 DOC-Q1 格式清单；实际落地与契约偏差（有偏差先报告，改文档还是改契约由 team-lead 定） |
| frontend-dev | §3.5 前端目标结构、UTF-16 `[start, end)` 口径、FE-Q5 术语/文案/用户可见变化 | 拆分后实际目录与构建命令；`docs/specs/frontend-dev.md` §6 手测路径引用（引用写法固定，执行结果以 qa/前端正式报告为准）；T19/T20 交付 |
| qa-verify | 用例验收标准、TC 编号规则与模块列；06 §二/§三/§四/§五 回填口径；SRS 附录 A.3 自动汇总口径 | 每阶段 TC 映射清单 + 执行证据 + `tests/GAPS.md` 摘要（QA-Q5/DOC-Q5）；实际 TC 落地用于替换“待测试落地（TC-…）”占位 |
| demo-defense | 现行口径与“现状可演示 vs 设计规划”区分说明（映射表状态列参考） | 本轮暂停；恢复后演示脚本/PPT 与文档口径冲突处反馈给本角色登记 |

## 2. 任务要求与依据

### 2.1 现行基线（写作以此为准）

| 材料 | 位置与规模 | 用途 |
|---|---|---|
| 设计文档 v1.1 | `<设计>/法律论证标注与教学支持系统_设计文档_第56组_v1.1.docx`（T5 由 `_gen/build_design.py` 重建，封面/页眉 v1.1）；PDF `..._第56组_v1.1.pdf`（62 页，T5 由 `_gen/export_pdf.py` 经 Word 更新目录域后导出；旧 `..._v1.0.pdf` 保留为历史件、不改不删）；可检索全文 `<设计>/_debate/final_doc_text.txt`（1000 行，00:46） | 唯一技术口径与“设计已登记”清单：§1.4 表 1-2（C-01～C-09）、§2.2 现状差距、§3 模块与依赖 DAG、§4 ADR-01～08、§5 状态机/规则归属（表 5-1 任务 9 态/文书 11 态、表 5-2 DocEvent 15 个）、§6 接口/DDL、§7 验证与红线、§8.1 表 8-1 P1–P4、§8.3 表 8-3 遗留事项、附录 B 28 表（默认 27 + 可选缓存 1）、附录 C 表 C-1（C-01～C-23）；表 1-2 与附录 C 均用 C-xx 但编号不同，本文引用分别注明“表 1-2 C-xx”与“附 C-xx”。**设计正文允许回写**（2026-12-28 第 3 版已授权：表 6-8 第 60 码、附录 C 回写状态与偏离条目经设计源与既有脚本重建设计 docx/pdf）；与设计表述不同的已裁决口径登记在 `appendix-c-mapping.md`“设计偏离/补充登记（待回写项）”节（可回写设计正文），并按分期回写 |
| 已裁决口径与术语速查 | `docs/decisions/decided-baseline.md`（新建，本角色维护）；依据问答 `docs/decisions/answers/*.md`（6 份，只读） | 所有“最终值”的唯一入口：U-01～U-12、BL-1～BL-5、Q-A1～Q-A7、跨 agent 口径（BE-Q1/Q2/Q6、KD-Q5 D-01～D-15、DB-Q1～Q5、FE-Q5、QA-Q5、DOC-Q1～Q6） |
| 用例 v1.0（现行提交件，回写目标 = 用例 v1.1） | `<用例>/00`～`07`；18 个 UC 编号（16 主 + UC-03.1、UC-10；UC-04 废弃不复用）、BR-01～BR-87（BR-85/86 保留空号） | 用例模板与状态词（00 §三/§四）、硬口径（00 §六）、编号规则（00 §五）、冲突与默认口径（05：Q-01～Q-06、D-01～D-10）、追溯矩阵（06）、边界与权限矩阵（07 §2.2/§2.7） |
| SRS v1.1 评审修订（唯一基线，回写目标 = SRS v1.2） | `<需求>/_src/01`～`05`（775 行，Markdown 真源）；docx `..._v1.1_评审修订.docx`（Q-A4 指定的唯一基线）；`_build/make_srs.py` 与 `{{RID_MATRIX}}` 自动汇总；`..._v1.0.docx`、`第五十六组_..._v1.0.docx` 归档不改 | 100 条 RID（F1 12、F2 17、F3 17、F4 14、F5 12、F6 20、G 8）；`00_SRS决策记录.md` D1–D12；附录 A 追溯、C.1–C.4（Q-01～Q-06、D-01～D-15、范围外 7 条、TBD-01～TBD-10；TBD-01 关闭、TBD-02 保留） |
| 大作业要求 | `<基线>/大作业要求与demo/作业要求.md`（第一次小作业：用例图 + 3 个用例表，旧编号 UC-01/02/03）；`<基线>/课堂录音大作业要求部分ai整理归纳.md`（四阶段、四类角色、过程证据、追踪链、不对成品“只交一次”）；`<设计>/大作业设计文档评分要求.md/` 目录内 HTML（5 项各 20 分；“图中的方法名和参数应与接口定义一致”） | 交付物与验收标准的来源；不得把目标设计写成已实现 |
| 旧基线 | `docs/requirements/requirements-by-phase.md`（v1.1，残留“本阶段待确认问题”） | 只作历史来源需求 `R-01…R-34` 的出处；不再作为现行需求基线（README 已标“历史参考”、文首历史行已加，T6，2026-12-31） |

### 2.2 已裁决与仍“未回写 / 待治理”的部分（截至 2026-12-28）

- **设计对需求基线的联动修订：回写按分期执行，设计正文已允许回写（2026-12-28 第 3 版）**：`D:104-116` 与附录 C（`D:959-985`）自述“需求源文件回写状态：待下一版同步（未回写前以本清单与正文为准）”；§7.5 红线（`D:723`）要求不得表述为已完成回写。回写完成后在 `docs/trace/appendix-c-mapping.md` 对应行标“已回写至 用例 v1.1 / SRS v1.2”（P2～P4）；设计正文（附录 C 回写状态、表 6-8 第 60 码、相关偏离条目）已授权回写，经设计源（`_gen/content_a.py`/`content_b.py` 等）与既有脚本重建设计 docx/pdf，不再另行裁决。**执行状态（2026-12-31，第 7 版）**：`docs/trace/appendix-c-mapping.md` 已落盘（23/23 行有落点）；C-01～C-03 已回写 SRS v1.2（T6/G-07）；C-04、C-06～C-09、C-12 已回写 用例 v1.1 / SRS v1.2（T7）；C-10、C-11、C-13～C-21、C-23 已回写 用例 v1.1 / SRS v1.2（T8）→ 合计 **21/23 已回写**；C-05、C-22 待 P4/T9；**设计正文已回写 5 项（T8）**：表 6-8 的 410 组新增第 60 码、表 6-4b 新增 `PropositionAdjudicationResultVO`、表 7-1 三处 TC 文案（07b/14a/14b）、7.1 S2 的 403 次序、1.4/7.5/附录 C 的“需求源文件回写状态”；**未回写设计正文**：C-1（下载权限收窄，设计 6.8.3 与导出端点口径仍不一致）、C-7（设计表 6-7 仍写“旧路径 P2 起 410”）、D-04/D-10 等偏离条目（保留在映射表登记，留 P4/T9）。
- **设计遗留默认冻结项：已全部冻结（U-09，2026-12-28）**：表 8-3（`D:746-750`）U-R3-01 每文书恰 1 名裁定人、U-R3-02 需求基线按设计口径改写（`PENDING_REMAP` 不阻断记 warnings、裁定中可修订命题集、空关系显式豁免、关系状态增 `REJECTED`）、U-R3-03 10% 差异度默认参数（按设计实现，见 Q-A2）。
- **指南版本与差异度：已裁决（Q-A1/Q-A2）**：统一 v1.2 并关闭 TBD-01；10% 差异度按设计实现 `server/domain/granularity/index.js`（只提示不阻断、参数可配置），覆盖 D-10“不自动计算”，TBD-02 保留为参数依据。
- **SRS 文档实体：已裁决（Q-A4/BL-4）**：唯一基线 `..._v1.1_评审修订.docx`（真源 `<需求>/_src/01～05`）；`..._v1.0.docx`（99 RID，缺 RID-F6-20）与 `第五十六组_..._v1.0.docx`（100 RID，编号却写 `SRS-LAAS-56-v1.3`、无修订记录）归档、不改不重建；`make_srs.py` 默认输出名/编号随 T5 治理到 SRS v1.2。**T5 已执行（2026-12-31）**：`make_srs.py` 的 `VERSION=v1.2`、`DOC_NO=SRS-LAAS-56-v1.2` 统一驱动默认输出名（`..._软件需求规格说明书_v1.2.docx`）、封面版本、文档信息、页眉，并补 v1.1 评审修订记录行（依据 `00_SRS决策记录.md` §五）；v1.2 修订行与日期在回写内容冻结出正式件时补（D-7），SRS v1.2 docx 本阶段**未**重建（内容回写在 T7～T9）。`用例/_build/make_docx.py` 同步治理为 `VERSION=v1.1`（封面/默认输出名 `..._用例文档_v1.1.docx`，支持 `UC_OUT` 覆盖；v1.1 修订行同待回写批次）。
- **设计构建入口与提交件命名：已确认（Q-A4/BL-4）**：`<设计>/_gen/build_design.py` 原默认输出 `..._第56组_v1.0.docx`，**T5 已执行（2026-12-31）**：版本常量集中于 `<设计>/_gen/doc_helpers.py` 的 `DOC_VERSION=v1.1`，由 `build_design.py` 默认输出名（`..._第56组_v1.1.docx`）、`content_a.py` 封面「文档版本 v1.1（完整版）」与 `doc_helpers.py` 页眉共同引用（设计文档无“文档编号”字段，未新增）；原提交件封面被手工加过的成员行（`卢忠源，陈浩申，李鑫科，于恒`）回流到 `content_a.py` 封面行，脚本外手工改动清零；PDF 由新增的 `<设计>/_gen/export_pdf.py` 在 Word 中更新目录域后保存 docx 并导出（无 Word 即失败，不伪造）；设计 docx/pdf 已按 v1.1 重建，与重建前 docx 逐段 diff 仅“文档版本 v1.0→v1.1”一行差异（页眉、封面、目录同步），PDF 62 页；**设计正文允许回写**（2026-12-28 第 3 版）：`GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码）写入设计表 6-8、附录 C 回写状态与相关偏离条目仍待 T7～T9 回写（本轮未改动设计正文条款）。
- **`round7_R5_复核.md` 残余项**（00:40 快审，N1 审计 result 映射、N2 表 6-8、N3 枚举/字段/方法名）：抽查 `D` 00:46 版与 PDF 文本已见修复（`表 6-8` 定义在 `497`；`EXPERT_RESOLVED` 在 `464`；`ValidationIssue` 扩展字段在 `471`；`importDocument` 在 `449`；`saveRelationDraft` 已注册在 `448`；`D-13/D-14` 入表 1-1 在 `101`；catch 审计分流在 `586-593`），但需逐条复核签名与表 7-1 断言的一致性；PDF 仍 62 页，第 41、53 页版式问题需目检——落在 T4（BL-1 已授权，新建 `docs/trace/round7-recheck.md`）。**T4 已执行（2026-12-31）**：逐条结论见 `docs/trace/round7-recheck.md`——N1 已修复（`D:524-593` 审计分流）、N2 已修复（表 6-8 在 `D:497-506`，5 处引用闭合）、N3 已修复（R-01～R-11；**残 1 项**：`PropositionAdjudicationResultVO` 在 `D:441`/`D:691` 被引用但表 6-4b 未列，登记交 T8）；PDF 第 41 页（§7.1 S2～S3）与第 53 页（附录 A 表 A-1）在 v1.1 重建后均非空白。
- **已裁决口径未回写 / 待登记项**（均以 `decided-baseline.md` 为准）：
  - 流程与状态、唯一命题集基线、多文书任务、指南 v1.2：P2 回写（用例 v1.1、SRS v1.2）。
  - 权限矩阵格表、下载权限（U-10）、`SM-C` 归并说明（U-06）、`traceId`/`requestHash`、第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`、404/422 口径、`admin` 403 `FORBIDDEN_NOT_GUIDE_ADMIN`、保留路由 P3 统一信封、`deactivate`/`reset` 新语义、账号级权限口径（KD-Q5 D-07）：P3 回写。
  - 410 分批（BE-Q2）：写路径 P2 批、读路径与导出 P3 批、教学 P4；设计 6.9 字面“旧 annotations 路径 P2 起 410”的读路径顺延登记为“设计偏离/补充（待回写项）”（可回写设计正文，2026-12-28 第 3 版已授权）。
  - 10% 差异度（D-10 改口径）、悬空引用新 Q/D 条目（BR-31、BR-39⑥）：P4 回写。
  - KD-Q5 D-01～D-15 与 BE-Q6 A/B/C 表：A 表随对应 C 行回写；B 表入映射表“未注册补充”；C 表入“设计偏离/补充登记（待回写项）”；设计正文已允许回写（2026-12-28 第 3 版），C 表偏离项与第 60 码、附录 C 回写状态可按既有脚本回写设计表 6-8/附录 C，不再另行裁决。

## 3. 我理解的项目当前状态与关键风险

### 3.1 现状与基线关系

- 可运行代码仍是早期版本（`git` 主提交 `5550cc8`；本角色不执行 git 命令）：`server/routes/` 10 个路由文件（约 2900 行，route 内直写 SQL、直接 `UPDATE tasks`）、`database/schema.sql` 12 张表、`frontend/index.html` 7405 行单文件、`prototype/index.html` 静态稿、无测试/lint/CI；与 `<设计>` §2.1 表 2-1、§2.2 表 2-2 一致。
- 新基线（SRS v1.1、用例 v1.0、设计 v1.1、评分要求、课堂录音）均晚于代码，设计已给出目标架构与 P1–P4 路线；代码尚处 P1 之前。
- 因此同一事实存在两套表述：**需求/用例（未回写）** = 两阶段（命题+关系标完→裁定命题→裁定关系）、任务 8 态、一任务一文书、关系基线为本人已定版命题、指南默认 v1.1；**设计（已登记）** = 四阶段、任务 9 态/文书 11 态、多文书任务、关系基线为唯一命题集、指南默认 v1.2。课堂录音 §一第 3 项“标注流程：应细分为四阶段”与 §4.1 第 3 项（用例描述表格式细节“标注/裁定流程要体现四阶段细分”）一致 → 设计方向与课堂要求一致，**用例/SRS 是回写对象**（已裁决 Q-A3/BL-2：用例 v1.1、SRS v1.2）。
- **回写进展（2026-12-31，第 7 版）**：需求/用例侧已按 P2 回写为四阶段、任务 9 态/文书 11 态、15 个 DocEvent、唯一命题集基线、多文书任务、指南 v1.2（T7），并按 P3 回写权限矩阵统一、导出/下载 U-10、空关系显式豁免与 6 个 check id、`PENDING_REMAP` 不阻断、快照导出、`SM-C` 归并、字符索引、审计 10 个 `event_type` 与 `result` 4 值、`traceId`/`requestHash`/404·422、保留路由 P3 信封、`admin` 403、P3 读与导出批 410、403 次序（T8）；`docs/trace/` 两文件与 `<用例>/06` 已落盘（T1～T4）。**尚未回写**：10% 差异度（D-10 改口径）、教学边界与教学导出隔离、Q-07/D-11 新条目（P4/T9）；**未回写设计正文**的偏离项（C-1 下载权限收窄、C-7 读路径顺延、D-04/D-10 等）保留在映射表登记，留 P4/T9。
- 代码目标口径已按 `decided-baseline.md` 冻结：目标库 `argument_annotator_v2` + `database/schema_v2.sql`（默认 27 表，可选缓存 28 表）、测试库 `argument_annotator_v2_test`、MySQL ≥8.0.16；`DB_NAME` 切 v2 不得先于 backend P2 路由切换（BE-Q6 附 1；窗口由 team-lead 排期）——**第 8 版核对（2026-12-31）**：P2/P3 交付落盘后该前置条件已满足（`server/app.js` 装配 6 个模块 router、`server/db.js` 默认与 `.env.example` 均为 `DB_NAME=argument_annotator_v2`），旧库 `argument_annotator` 仍只读保留；setup/README 已按此改写，不再写“P1 期间仍连旧库”。
- **T6 已更新（2026-12-31）**：`docs/setup.md`、`README.md` 已按 db P1 交付改写（`argument_annotator_v2`/`schema_v2.sql` 27 表/可选缓存 28 表/迁移/夹具/测试库/预检备份对账/种子账号/P1-P2 切库时序/旧库历史标注/受控下载），`docs/requirements/requirements-by-phase.md` 已加文首历史行，`<需求>/_src` G-07 三处已回写。**T8 已补齐（2026-12-31）**：README 第一节“项目简介”改写为“已含 P1/P2 交付 + 目标口径（含 P3 口径）”并统一 `SM-C`；README 新增“六、接口与安全口径（现行）”表（信封/权限/导出下载/幂等/审计/口令与跨域/410），`docs/setup.md` 新增“3.1 安全口径（P3）”表与 `.env` 示例（`CORS_ORIGIN` 白名单占位、`LEGACY_410_BATCHES`、`LEGACY_STATIC_EXPORTS`），两文档目录结构按仓库实际改写（`server/kernel|domain|modules|container.js`、`frontend/` 原生 ESM 拆分）。**仍未销项/待其他角色实值**：`<用例>/README.md`“尚未完成”2 项（PDF 通读、原型回归）；`database/grants/app_account_grants.sql` 落笔时未落盘（setup 已按“属 db P3 交付、以实际落盘为准”表述）；CORS 白名单、`/health` 与保留路由统一信封在 setup 中标为“目标口径 / backend P3 待落地”，不写成已生效。**第 8 版（P3 收尾，2026-12-31）按已落盘实值销项**：`database/grants/app_account_grants.sql` 已交付并实测（`database/README.md` §11.1、`reports/p3_grants_fixtures.md`）→ setup/README 改为“已交付并实测 + 脱敏执行命令 + 口令不入库”；`/health` 与保留路由统一信封、导出/结果/下载端点、旧裁定路由删除（404）、`/exports` 静态目录与 `LEGACY_STATIC_EXPORTS` 移除、`LEGACY_410_BATCHES` P3 六批（`.env.example`）/代码默认空 → 按实值写入；**CORS 仍未收窄**（`server/app.js` 为 `cors({ origin: process.env.CORS_ORIGIN \|\| '*' })`、`.env.example` 仍 `CORS_ORIGIN=*`），只写成安全待改进项；`<用例>/README.md` 尚未完成第 3 项改为“P4 回写（P3 回写已于 T8 完成）”。
- demo-defense 本轮暂停；其“现状可演示 vs 设计规划”区分说明恢复后再用于映射表状态列与答辩材料口径核对。

### 3.2 文档间已知不一致（登记 + 裁决状态；已裁决项按分期回写，未回写的保持“待下一版同步”表述）

| # | 冲突点 | 位置 | 裁决/处置状态（2026-12-28） |
|---|---|---|---|
| G-01 | 流程与状态：两阶段/8 态 vs 四阶段/9 态（11 文书态） | `<用例>/00:63-77`、`RID-F2-11` vs 表 1-2 C-04、附 C-06、附 C-12（`D:111、968、974`） | 已裁决（U-03/BL-2）→ P2 回写（T7） |
| G-02 | 关系标注基线：个人定版命题 vs 唯一命题集 | `<用例>/00 §六-6`、`<用例>/02` BR-30、BR-35 vs 表 1-2 C-05、附 C-08、附 C-09（`D:112、970-971`） | 已裁决（U-03/U-09）→ P2 回写（T7） |
| G-03 | 粒度：一任务一文书/任务级分配 vs 独立数据池+多文书+文书级成员 | `<用例>` UC-03/05/06/10–12/14、BR-13/50/62 vs 表 1-2 C-08、附 C-07（`D:115、969`） | 已裁决（U-03/U-09）→ P2 回写（T7） |
| G-04 | 指南版本号：以内页 v1.1 为默认 vs 统一 v1.2（导入时人工选定并记录依据） | `<需求>/_src/01:158`、`04:170`（Q-01）、`04:213`（TBD-01）；`<用例>/05:9` vs 表 1-2 C-02、附 C-04（`D:109、966`） | 已裁决（Q-A1/BL-2）：统一 v1.2、关闭 TBD-01 → P2 回写（T7） |
| G-05 | 10% 差异度：只提示不阻断“不自动计算” vs 实现 `domain/granularity`（参数 TBD-02） | `<用例>/05:29`（D-10）、`<需求>/_src/04:190` vs 表 1-2 C-03、附 C-05（`D:110、967`）、表 8-3 U-R3-03（`D:750`） | 已裁决（Q-A2/BL-5）：按设计实现、只提示不阻断、参数可配置，TBD-02 保留 → P4 回写（T9） |
| G-06 | 权限矩阵两处不一致 | `<需求>/_src/01:173-200`（2.7）vs `<用例>/07:94-119`（2.7）：UC-02 教师/学生（SRS ○ / 用例 —）、UC-03.1 任务创建者（SRS —，01:198 注“UC-03.1 由 UC-03 触发，不单独授权” / 用例 ●）、UC-11/12 标注人员（SRS 01:189-190 ○，01:200 说明“仅指裁定完成后的只读查看” / 用例 07 表 — 且无此说明） | 已裁决（Q-A5/BL-3）：UC-02 教师/学生 ○、UC-11/12 标注人员 ○（仅裁定完成后只读查看）、UC-03.1 任务创建者 ●；SRS 2.7 与用例 07 §2.7 统一为同一 6 角色 × 18 UC 格表 → **已回写（P3/T8，2026-12-31）**：两表 18 行逐格一致（脚本比对 0 差异），SRS 原注已改写 |
| G-07 | 技术栈：Vue 3+Spring Boot+MySQL/JDBC vs Vue 3+Node.js 18+Express 4+mysql2+MySQL 8.0.16+ | `<需求>/_src/01:141`（2.4 约束 1）、`04:26`、`02:37`（I-DB-01）vs 附 C-01～C-03（`D:963-965`）、ADR-01 | 已确认（设计 D1 保留现有技术栈；非用户裁决项）→ P1 回写（T6） |
| G-08 | 命题二级标签：原型 GM-C 与指南 v1.2 的 SM-C 归并 | `<用例>/01` BR-03、`<用例>/02` BR-24、`<需求>/_src/02:94`（RID-F1-09）已用 `GM-L/I/M/U/O、SM-C` vs 附 C-14（`D:976`：原型 GM-C 以 SM-C 归并，登记为修改） | 已裁决（U-06）：统一 `SM-C` → **已回写（P3/T8）**：RID-F1-09、用例 01 BR-03、用例 02 BR-24 与用例 00 §六/§七 补归并修订说明（`GM-C` 以 `SM-C` 归并，系统内不出现 `GM-C`） |
| G-09 | 待重映射/待重标阻断：同列阻断清单 vs PENDING_REMAP 不阻断 | `<用例>/02` BR-39⑥⑦、BR-82/84 vs 表 1-2 C-06、附 C-10（`D:113、972`） | 已裁决（U-09）：`PENDING_REMAP` 仅 warning 不阻断；`PENDING_RELABEL`/`PENDING_TIE` 阻断 → **已回写（P3/T8）**：SRS RID-F4-12/13、用例 02 BR-39、用例 03 BR-82/BR-84、用例 00 §六 19 |
| G-10 | 空关系/图示一致性：图元数=命题数 vs 命题=命题数、关系=关系条数、显式空关系豁免 | `<用例>/02` BR-56/87 vs 表 1-2 C-07、附 C-11、附 C-23（`D:114、973、985`） | 已裁决（U-09）：按设计（空关系显式豁免 + `declareNoRelation` + 理由 ≥10 字）→ **已回写（P3/T8）**：SRS RID-F4-07、用例 02 BR-87、用例 03 BR-56（6 个 check id 与失败码优先级） |
| G-11 | 快照与导出：导出前临时快照/任务级单快照 vs UC-12 提交事务内按文书冻结、任务导出聚合 `manifest_json.snapshot_ids[]` | `<用例>/03` BR-62/64/65、UC-14 vs 附 C-13、附 C-18（`D:975、980`） | 设计已登记，按 P3 回写（T8）；下载权限按 U-10 → **已回写（P3/T8）**：SRS RID-F4-08、RID-F5-01/02/05/06/07/08、用例 03 UC-14/UC-15（含受控下载与 `RESULT_VIEW`）；设计正文 C-1（下载权限收窄）未回写、保留登记 |
| G-12 | 专家裁决开关：UC-13 前置“已开启”但 UC-03 无配置项 | `<用例>/03` UC-13 vs 附 C-15（`D:977`；创建时设定并快照，D-13 见表 1-1 `D:101`） | 设计已登记，按 P3 回写（T8） → **已回写（P3/T8）**：SRS RID-F2-12/RID-F4-10、用例 01 UC-03（创建时设定并快照、裁定开始前可补开留痕）、用例 03 UC-13（开关 + `expert_referrals` 4 状态） |
| G-13 | 用例内交叉引用悬空 | `<用例>/02:43` BR-31“重开授权角色见 8.2”（`<用例>/05` 8.2 D-01～D-10 无此条）；`<用例>/02:65` BR-39⑥“细则待甲方确认”（8.1 Q-01～Q-06 无对应项） | 已裁决（Q-A7/BL-5）：各新增一条 Q/D 条目（拟 8.2 新增 D-11、8.1 新增 Q-07；编号以回写落盘为准）→ P4 回写（T9） |
| G-14 | 文档实体/版本号 | 见 §2.2（三份 SRS docx；`build_design.py` 默认 v1.0 vs 提交 v1.1；封面版本） | 已裁决（Q-A4/BL-4）→ P1 版本治理（T5）/T10 重建 |
| G-15 | 追溯矩阵待回填 | `<用例>/06` §二 34 行（18–51 行）模块/测试列空；设计仅表 7-2（`D:695-719`）覆盖 F4 全部 + 部分 F3/F5/G；SRS 附录 A.3 为自动汇总 | 本角色 P0.5 首项（T2/T3；BL-1 已授权）→ 已回填（P0.5/T2，模块 34/34、测试列 0 空值）；**P3 收尾（第 8 版，2026-12-31）**：测试列 `待测试落地` 占位清零（7 行缺口/转设计/冲突改 `无 TC（…）`）、已落地的 26 条 P3 TC 标“（已落地）”、`GAP-009` 引用按 CLOSED 实情改写 |

## 4. 工作范围与分期计划（对齐 `<设计>` §8.1 表 8-1 与 DOC-Q1 §4）

| 阶段 | docs-acceptance 工作 | 可核验的验收标志 |
|---|---|---|
| **P0（第 1 版，已完成）** | 交付本 spec 与配套 plan | `docs/specs/docs-acceptance.md`、`docs/plans/docs-acceptance.md` 存在、可评审 |
| **P0 第 2 版** | 按已裁决口径与跨 agent 答复更新本 spec/plan；新建 `docs/decisions/decided-baseline.md`；只改/新建这三个文件 | 三文件存在；Q-A/BL 全部标“已裁决/已确认/已授权”；口径与 answers、`decided-baseline.md` 一致；引用可检索 |
| **P0 第 3 版（本轮）** | 按用户追加两项决策（2026-12-28）更新三个文件：允许回写设计正文、T5 起预先授权 | 三文件文首有第 3 版修订记录；“待 lead 处理/逐项授权/设计正文不改/另行裁决”改为“已授权（2026-12-28）”且前后一致 |
| **P0.5 近期可立即做**（BL-1 已授权 2026-12-28，不等代码） | ① 以设计附录 C 23 行为底稿做“回写映射表”：每行定位到 `<需求>/_src` 文件:行 与 `<用例>` UC/BR，标注状态（已确认/已裁决/设计登记/延后）与依据编号；文末增设“表外登记”（指南管理仅原型有、登录页免密文案矛盾、教学系统占位）与“设计偏离/补充登记（待回写项）”两节（承接 BE-Q6 B/C 表、KD-Q5 D-01～D-15、BE-Q2 读路径顺延/保留路由 P3 信封、U-10 下载与账号级权限、`deactivate`/`reset` 等）；② 回填 `<用例>/06` §二 34 行模块列（按 §7.1 包名 `guide/task/annotation/adjudication/export/teaching`）与测试列（按设计表 7-2 已有 TC 回填，未落地写 `待测试落地（TC-…）` 或 `待测试落地`；不写手测路径、不写计划性描述），§三/§四与 §五 10 项缺口标承接 UC 或缺口去向（`tests/GAPS.md` 条目/登记），对齐 SRS 附录 A.3、设计表 7-2、`<用例>/06` 的模块名与 TC 编号；③ `round7_R5` 残余项复核登记（N1/N2/N3 + PDF 第 41、53 页目检）；④ 新建 `docs/decisions/decided-baseline.md`（本轮完成） | 映射表 23/23 行有落点且有表外/偏离登记两节；`<用例>/06` §二 34 行模块列 100% 非空且 ∈ 6 个包名、测试列 0 空值（TC 编号或 `待测试落地（…）`）；任一抽题链（`<用例>/06 §六`、§7.3 5 条）在 06 与 SRS 附录 A 闭合；复核登记每条有结论与行号证据；编号集合不变、引用 0 断链 |
| **P1 数据模型与基础设施** | 更新 `docs/setup.md`、`README.md`（以 db 实际 P1 交付为准，不按草案路径预写，DOC-Q3）：新装口径固定为 `argument_annotator_v2` + `database/schema_v2.sql`（默认 27 表；可选缓存 `database/schema_v2_optional_cache.sql` 启用后 28 表）+ 迁移 `database/migrations/` + 夹具 `database/fixtures/` + 测试库 `argument_annotator_v2_test` + MySQL ≥8.0.16（8.4.9 已实测）+ `server/.env` 的 `DB_NAME=argument_annotator_v2`/`DB_USER=laas_app`（P3 授权）；旧 `database/schema.sql`（12 表）与 `database/reset.sql` 不改内容，标“旧库 `argument_annotator` 历史基线，仅迁移对照用，不再用于新装”；**写清 P1/P2 切库时序**：`DB_NAME` 切 v2 不得先于 backend P2 路由切换，P1 期间 `server` 仍连旧库 `argument_annotator`（旧页面可运行），v2 仅用于新模块与 qa 测试库，切换窗口由 team-lead 统一排期（与 `database/migrations/checks_p2.sql` 同里程碑）；README 登记 `database/reports/reconciliation.md`、`database/README.md` 路径；回写 G-07（附 C-01～C-03：SRS 2.4 约束 1、3.4 技术栈行、I-DB-01 → Vue 3 + Node.js 18 + Express 4 + mysql2 连接池 + MySQL 8.0.16+）；旧 `requirements-by-phase.md` 文首加历史行（与 T6 同批，已预先授权，2026-12-28 第 3 版；README 先标“历史参考”）；`setup.md`/README 登录口径写“初始账号密码登录、首次登录改密”，不写免密；办文档版本治理（T5：SRS 以 `..._v1.1_评审修订.docx` 为唯一基线、另两份归档；`make_srs.py`→SRS v1.2、`make_docx.py`→用例 v1.1、`build_design.py`→设计 v1.1，默认输出名/封面/编号与提交件一致后重建） | 两文档不再出现“12 表为最终结构”、不再写 MySQL 5.7 可用/`DB_NAME=argument_annotator` 为新装默认/`/exports/<文件名>` 下载；DDL 表清单与附录 B 一致（默认 27 表 + 可选缓存表 28 表说明与 db 交付一致）；启动命令、环境变量、初始账号、测试库、`laas_app`（P3 授权）与仓库实际一致；明示“P1 连旧库、切库不先于 P2，窗口待 lead 排期”；旧库与旧脚本标历史；SRS 不再残留 Spring Boot/JDBC 旧技术栈（历史说明除外）；三套构建脚本默认输出名/封面/编号与提交件一致 |
| **P2 四阶段状态机与服务层** | 回写 G-01/G-02/G-03/G-04（附 C-06、C-07、C-08、C-09、C-12；任务 9 态/文书 11 态/15 个 DocEvent、四阶段、唯一命题集基线、个人定版重开状态、多文书任务、指南统一 v1.2 并关闭 TBD-01）到 `<用例>/00` 状态词表与 `01/02/03` 相关 UC（含 UC-03/05/06/10–12/14 粒度改“任务-文书”）、BR-29/30/35/49 等与 `<需求>/_src/02` RID-F2/F3 相关条、`<需求>/_src/01` 2.5-6；按 BE-Q2 把 **P2 写批 410** 写入用例 UC（路径如下）：4 个任务级分配（`PUT /tasks/:id/assignees`、`PUT /tasks/:id/adjudicators`、`POST /tasks/bulk-assign`、`POST /tasks/bulk-adjudicators` → `GONE_TASK_LEVEL_ASSIGNMENT`，替换 `PUT /tasks/:taskId/documents/:documentId/members`）、旧 annotations 写路径（`PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit` → 新登记第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`，替换版本化端点）、旧裁定（`POST /tasks/:id/adjudicate` → `GONE_USE_PHASED_ADJUDICATION`，`replacementEndpoints` 10 条）、旧标签写（`POST /labels`、`DELETE /labels/:code` → `GONE_LABELS_MANAGED_BY_GUIDE`，标注页内嵌写按钮 T8 移除优先、否则按前端 T19 P4 清零后启用；不列入 410：任务 reset、`PUT /tasks/:id`、documents parse/extract-reason、`GET /labels`、`GET /tasks/:id/labels`、`POST /tasks`）；并在 SRS 相关 RID 注记“旧接口 410 分批、统一 410 响应形状（`{code:410,bizCode:'GONE_*',message,data:{replacementEndpoints:[...]},traceId}`）”；登记未注册 HTTP 契约按 backend BE-Q1 冻结清单（任务 CRUD/E01/E14、members、guide 只读 GET、documents、annotation-diagram、review、`/auth/me`、`/tasks` 与 `/my-tasks`）；更新 deactivate/reset 新语义与 `PUT /tasks/:taskId`/`PUT …/reason` 状态约束、任务级权限为账号级（KD-Q5 D-07）；映射表对应行标“已回写至 用例 v1.1 / SRS v1.2”（设计正文已允许回写，2026-12-28 第 3 版） | 全文检索：“8 态”/“两阶段”0 命中；任务状态词 9 个、文书状态词 11 个、`RELATION_ANNOTATING` 等与设计表 5-1 逐字一致；15 个 DocEvent 与设计表 5-2 逐字一致；P2 写批 410 各路径与 `GONE_*` 对照 BE-Q2 无遗漏、不误列“不列入 410”路径；`GONE_USE_VERSIONED_ANNOTATION_API` 标第 60 码且注明“设计表 6-8 未含，可回写（2026-12-28 第 3 版已授权）”；指南版本 v1.2、TBD-01 关闭；映射表对应行标“已回写至 用例 v1.1 / SRS v1.2”；引用 0 断链 |
| **P3 裁定硬校验/权限/快照/导出（已完成，2026-12-31 第 7 版）** | 回写 G-06/G-08/G-09/G-10/G-11/G-12 与附 C-10、C-13～C-21（含 G-08→附 C-14 二级标签 `SM-C` 归并修订说明）：SRS 3.3/3.4/3.5/3.6、2.7、附录 C；用例 BR-39/56/62/64/65/82/84/87 与 UC-11/12/13/14；权限矩阵按 Q-A5/BL-3 统一为同一 6 角色 × 18 UC 格表（UC-02 教师/学生 ○、UC-11/12 标注人员 ○ 并补“仅裁定完成后只读查看”说明、UC-03.1 任务创建者 ● 并改写 SRS 01:198 注）；下载权限按 U-10（仅 `can_export=1` 或 `roles` 含 `creator` 可调用 `POST /tasks/:taskId/exports` 与 `GET /exports/:exportId/download`；成员只读下载不开放；403 `FORBIDDEN_CANNOT_EXPORT`；成功下载审计 `RESULT_VIEW`；`/auth/me.canExport` 同口径；旧 `/exports` 静态目录下线）；按 BE-Q2 写入 **P3 导出与读批 410**（`POST /exports` → `GONE_USE_TASK_EXPORT_API`；`GET /tasks/:id/annotations`、`GET /tasks/:id/final`、`GET /tasks/:id/review` → `GONE_USE_VERSIONED_ANNOTATION_API`，设计 6.9 字面 P2 起 410 的读路径顺延为 P3，登记偏离）；写入 KD-Q5 D-01～D-15 与 BE-Q6 C 表口径到口径表/默认口径（`ServiceResult`、`DomainError`/`send`、`traceId` 32 hex + `X-Trace-Id`、`requestHash` 伪代码 6-1、`PermissionService` 7 方法、`TaskAccessPort`、`createTxKernel` scopeKey、`NOT_FOUND_UNIQUE_SET`→404、`export_snapshots` 不建 `diagram_hash` 列、`snapshot.frozenBy`、`granularity` CommonJS、`validateType`、`server/domain/types.js`、`kernel/files`/`kernel/notify` 本期不实现、审计“9 类事件 + ACCESS_DENIED（10 个 `event_type`）”与 result 4 值）；写入 404/422 口径（不新增 404 码：读不存在资源 404 复用 `NOT_FOUND_TASK`；写目标不存在 422 `VALIDATION_TARGET_UNKNOWN`；以表 6-8 为准）；`admin` 403 `FORBIDDEN_NOT_GUIDE_ADMIN`；保留路由 P3 统一信封（`auth/users/admin`、`GET /labels`、`GET /tasks/:id/labels`、`/health`）；BR-87 角色推导默认算法与空关系豁免后仍校验项（KD-Q5 D-05/D-06）；更新 `docs/setup.md`（默认密码策略、CORS 白名单、`/exports` 下线后受控下载、`DB_USER=laas_app` 与授权脚本）与 README 的接口/安全说明 | 权限矩阵 SRS 2.7 与用例 07 §2.7 逐格一致（6 角色 × 18 UC）；`canExport`/`can_export`/`PUT /admin/users/:id/can-export` 描述一致且与“仅 `can_export=1` 或 `roles` 含 `creator`”一致；审计“9 类 + ACCESS_DENIED = 10 个 eventType”与 result 4 值在 SRS/用例/设计三处同名同数；字符索引口径全部为“UTF-16 码元、闭开区间 `[start, end)`”，`CHAR_LENGTH` 只出现在禁用说明；P3 导出/读批 410 路径与 `GONE_*` 对照 BE-Q2 无遗漏；旧 `/exports` 静态下载描述清零 |
| **P4 教学支持与前端收尾** | 回写附 C-22、SRS D-12/D-14/D-15 与 G-05（按 Q-A2：10% 差异度按设计实现，`<用例>/05:29` D-10 改“已实现、只提示不阻断、不预选”，TBD-02 保留为参数依据），并按 Q-A7 新增条目补 G-13（用例 05 §8.1 拟增 Q-07 对应 BR-39⑥ 细则；§8.2 拟增 D-11 对应 BR-31 重开授权角色；编号以落盘为准）；SRS 3.2.6/2.6/附录 C、用例 UC-16～18 与 BR-69～80；补“教学表 `teaching_*` 独立物理表、P4 落地，两套角色/两套数据，机器只列差异不判对错，教学导出 CSV/PDF 不进生产导出入口”的说明；旧 `teaching/practice` 端点 P4 定为 410 或 404（不套用现有 4 个 `GONE_*`）并写入说明；同步 README/setup 的前端结构与构建说明（P4 前端 T20 产物 `frontend/dist`、`npm --prefix frontend run build` 生效后才写，不提前写）；用户手册写“草稿保存在服务器、按版本保存”、登录“初始账号密码登录、首登改密”、四阶段操作，不写 `?mock=1`、不写 70%/30% 正确率文案；P4 编写用户手册/安装部署/过程证据索引（Q-A6 已确认归本角色） | 教学/生产“两套角色、两套数据、机器只列差异不判对错、教学导出不进生产导出入口”表述在 SRS/用例/设计一致；D-10 旧口径改写且 TBD-02 保留；BR-31、BR-39⑥ 的 Q/D 新条目已落入用例 05 且被引用；映射表 23/23 行状态为“已回写至 用例 v1.1 / SRS v1.2”（或经 team-lead 同意的延后项），“待下一版同步”在映射表中清零并给出新版本号与变更记录；设计正文（附录 C 回写状态与相关偏离条目）已授权同步回写（2026-12-28 第 3 版），经设计源与既有脚本重建 docx/pdf；手册/部署/证据索引三件均有落点且与现行口径一致 |

## 5. 交付物清单与验收标准（可核验）

| # | 交付物 | 路径 | 验收标准 |
|---|---|---|---|
| D-1 | 本工作 spec | `docs/specs/docs-acceptance.md` | 存在；引用文件/章节/编号真实可检索；已裁决项写最终口径，未裁决偏差只登记 |
| D-2 | 联动修订回写映射表（P0.5；**BL-1 已授权**） | `docs/trace/appendix-c-mapping.md`（新建） | 设计附录 C 23 行 100% 有“目标文件:章节/行 + UC/BR/RID”落点；每行标状态（已确认/已裁决/设计登记/延后）与依据编号（Q-A/BL/U、BE-Q6 A 行、KD-Q5 D-xx 等）；文末“表外登记”与“设计偏离/补充登记（待回写项）”两节存在，覆盖 BE-Q6 B/C 表、KD-Q5 D-01～D-15、BE-Q2 读路径顺延/保留路由信封、U-10 下载与账号级权限、`deactivate`/`reset` 等；未裁决偏差只登记、不写成已确认 |
| D-3 | 追溯矩阵回填（P0.5/P2/P3/P4） | `<用例>/06_追溯矩阵.md` §二（模块/测试列）、§三/§四/§五、§7.1；SRS 附录 A.3（真源 `<需求>/_src/04`，`{{RID_MATRIX}}` 自动汇总） | §二 34 行模块列 100% 非空且 ∈ {guide, task, annotation, adjudication, export, teaching}、测试列 0 空值（TC 编号——已落地者标“（已落地）”，或缺口/转设计/冲突行写 `无 TC（…）`；不写手测路径、不写计划性描述；“待测试落地”占位在 P3 收尾后清零）；§三/§四条目与 §五 10 项缺口均标承接 UC 或缺口去向（`tests/GAPS.md` 条目/登记），不增删编号；TC 编号符合 `TC-UC{编号}-{两位序号}`（子用例 `TC-UC03.1-01`）；抽 3 条答辩链可闭合到 模块→接口/函数→TC；06、设计表 7-2、SRS 附录 A.3 三处模块名/TC 一致 |
| D-4 | 回写后的需求/用例源文件 | `<需求>/_src/01～05`、`<用例>/00～07`、`<需求>/00_SRS决策记录.md`（T5 起已预先授权，2026-12-28 第 3 版） | 无新增/删除 RID、BR、UC 编号（100 RID、BR-01～BR-87 去 BR-85/86、18 个 UC 编号不变；BR-31、BR-39⑥ 只补用例 05 的 Q/D 条目，不新造 BR/RID）；所有 `RID-Fx-nn`/`BR-xx`/`UC-xx` 引用均存在（脚本核验 0 断链）；术语与状态词全库同一词表（以 `decided-baseline.md` §3 为准）；版本号为用例 v1.1、SRS v1.2，修订记录/变更记录已更新 |
| D-5 | 重建后的 docx/pdf | `<需求>/法律论证标注与教学支持系统_软件需求规格说明书_v1.2...docx`、`<用例>/...用例文档_v1.1.docx`、`<设计>/...设计文档_第56组_v1.1.docx`（含对应 PDF） | 由脚本生成（`_build/make_srs.py`、`_build/make_docx.py`、`_gen/build_design.py`），封面版本/文档编号与文件名一致；页数/目录/图号连续；`docx` 与 `final_doc_text.txt`（设计）、`_src/*.md`（SRS）、`<用例>/*.md`（用例）对应版本一致（抽查 3 个关键节：表 6-8、附录 B 首表、附录 C 行数）；设计 docx/pdf 由设计源（`_gen/content_a.py`/`content_b.py` 等）经 `build_design.py` 重建（版本治理 + 允许回写的设计正文），不反向手改 |
| D-6 | 项目入口文档更新（P1/P3/P4） | `README.md`、`docs/setup.md` | 文档索引指向现行基线（SRS v1.2、用例 v1.1、设计 v1.1、`decided-baseline.md`、`docs/trace/*`）；新装口径 `argument_annotator_v2`/`database/schema_v2.sql`（默认 27 表，可选缓存 28 表）/测试库 `argument_annotator_v2_test`/MySQL ≥8.0.16/`DB_NAME=argument_annotator_v2`/`DB_USER=laas_app`（P3）；明示 P1/P2 切库时序；旧库 `argument_annotator` 与旧 `schema.sql`/`reset.sql` 标历史；登录“初始账号密码登录、首登改密”；目录结构、启动命令、环境变量、初始账号、导出受控下载路径与落地代码/db-migration 交付一致（以实际文件为准）；P4 构建说明只在 T20 生效后写 |
| D-7 | 变更记录 | 各文档“修订记录/版本记录”节 + `00_SRS决策记录.md` §五 + `decided-baseline.md` §8 | 每次回写有版本号、日期、变更条目、依据（附录 C 行号/裁决编号/answers 编号） |
| D-8 | `round7_R5` 复核登记（P0.5；**BL-1 已授权**） | `docs/trace/round7-recheck.md`（新建） | N1（审计 result 映射）、N2（表 6-8）、N3（枚举/字段/方法名）逐条结论“已修复/未修复/部分”+ 行号证据；PDF 第 41、53 页版式目检结论 |
| D-9 | 已裁决口径与术语速查（DOC-Q6） | `docs/decisions/decided-baseline.md`（新建，本轮） | 覆盖 U-01～U-12、BL-1～BL-5、Q-A1～Q-A7 最终口径一句话 + 生效分期/回写落点 + 依据索引；术语/标识表（四阶段、任务 9 态、文书 11 态、15 DocEvent、唯一命题集、`PENDING_REMAP/RELABEL/TIE`、`SM-C`、10% 差异度、`can_export`、`traceId`、`requestHash`、`GONE_*` 含第 60 码、BR-87、404、版本号、库名/路径、审计 9 类 + ACCESS_DENIED）；与 answers 及本 spec 一致、不复制 answers 全文 |

**每次交付前固定检查**：① 编号集合不变且引用 0 断链；② 与 `<设计>` §7.5 四条红线一致（同名四处一致、需求联动状态表述准确、不宣称未验证的实跑结果、无提示词注入类文字）；③ `docx/pdf` 与源 `.md` 同版本；④ 改动只在授权路径内；⑤ 不把“计划手测/未执行命令”写成“已通过”（手测引用固定写法：“步骤见 `docs/specs/frontend-dev.md` §6；执行结果以 qa-verify 报告与前端提交说明为准”）。

## 6. 依赖、假设与已裁决口径

**依赖**
- db-migration（P1）：按 DOC-Q3 的交付说明——最终文件与路径（`database/schema_v2.sql`（默认 27 表；可选缓存说明）、`schema_v2_optional_cache.sql`、`migrations/run_all.sql`、`00_preflight.sql`、`verify_migration.sql`、`checks_p2.sql`、回滚说明、`fixtures/`、`grants/app_account_grants.sql`、`reports/reconciliation.md`、`teaching_schema.sql`（P4）、`database/README.md`）、可复制最终命令、实际输出摘要、种子与账号（admin 初始密码/首登改密、`can_export=0`、指南 v1.2）、已知限制/风险 → 解锁 D-6；docs 不按草案路径预写、不把草案命令写成“已跑通”。
- qa-verify：每阶段 TC 映射清单 + 执行证据 + `tests/GAPS.md` 摘要（QA-Q5）→ 替换 06 测试列“待测试落地（TC-…）”占位、回填 §五 缺口去向；docs 只读 `tests/`、不改测试文件、不执行测试命令。
- backend-modules / kernel-domain / frontend-dev：BE-Q1 未注册契约冻结清单、BE-Q2 410 分批、BE-Q6 新增/变更清单、KD-Q5 D-01～D-15、FE-Q5 术语/用户可见变化 → 文档以“设计契约 + 已裁决口径（`decided-baseline.md`）”为准；实现偏差由对应 owner 修正；未经 team-lead 裁决的偏差只登记映射表。
- team-lead：已裁决口径（已接受）；T5 起脚本/源文件修改与设计正文回写已预先授权（2026-12-28 第 3 版）；P1/P2 切库窗口排期；DB 实跑凭据（R-01，仅影响“已跑通”类表述，不阻塞映射/回写）；统一 git 提交。

**假设**
- 设计文档封面“已确认决策 D1 保留现有技术栈、D2 四阶段、D3 数据池与多文书任务、D4 现状基线→目标架构+分期路线”、已裁决口径（`decided-baseline.md`）及课堂录音为准；设计 1.4 与附录 C 是已评审的设计阶段口径，只是“未回写”（已裁决回写，不再“待重新讨论”）。
- `docx/pdf` 不手改；`_src/*.md` 为 SRS 真源，`<用例>/*.md` 为用例真源，`D`（`final_doc_text.txt`）为设计真源。
- 旧 `docs/requirements/requirements-by-phase.md` 只作来源追溯（`R-01…R-34`），不再修订其内容，只在文首加“历史版本”标注（与 T6 同批；已预先授权，2026-12-28 第 3 版；README 先标“历史参考”）。
- `docs/decisions/answers/*.md` 是过程与依据来源，保持原貌；口径变更只更新 `decided-baseline.md` + 对应 spec/answers 索引（DOC-Q6）。

**已裁决（2026-12-28，用户已接受全部建议默认口径；本表为索引，最终值见 `docs/decisions/decided-baseline.md`）**

| 编号 | 事项 | 已裁决口径 | 生效/落点 |
|---|---|---|---|
| Q-A1（U-01/BL-2） | 指南版本号 | 统一 v1.2，导入时人工选定并记录依据；关闭 TBD-01；TBD-02 保留为差异度参数依据 | P2（T7） |
| Q-A2（U-02/BL-5） | 10% 差异度 | 按设计实现（纯函数 `server/domain/granularity/index.js`、只提示不阻断、不预选；默认权重 0.4/0.3/0.3、阈值 10、θ=0.5，可配置）；覆盖 D-10“不自动计算”，TBD-02 保留 | P4（T9） |
| Q-A3（U-03/BL-2） | 回写版本策略 | 是：回写并升版（用例 v1.1、SRS v1.2） | P2～P4 |
| Q-A4（U-04/BL-4） | SRS 实体与构建入口 | 唯一基线 `..._v1.1_评审修订.docx`（真源 `_src/01～05`），另两份归档；设计统一 v1.1（`build_design.py` 默认输出改 v1.1、封面/编号统一后重建）；设计正文允许回写（2026-12-28 第 3 版） | P1（T5）/T10 |
| Q-A5（U-05/BL-3） | 权限矩阵 | UC-02 教师/学生 ○；UC-11/12 标注人员 ○（仅裁定完成后只读查看）；UC-03.1 任务创建者 ●；SRS 2.7 与用例 07 §2.7 统一为同一 6 角色 × 18 UC 格表 | P3（T8） |
| Q-A6（U-07/BL-5） | 文档范围 | 用户手册/安装部署/过程证据索引归 docs-acceptance 在 P4 编写；demo-defense 只做 PPT/演示脚本（本轮暂停） | P4（T11） |
| Q-A7（U-08/BL-5） | 悬空引用 | BR-31“重开授权角色见 8.2”→ 用例 05 §8.2 新增 D 条目（拟 D-11）；BR-39⑥“细则待甲方确认”→ §8.1 新增 Q 条目（拟 Q-07）；编号以回写落盘为准，不新造 RID/BR/UC | P4（T9） |
| BL-1（U-12） | 回写授权与落点 | **已授权（2026-12-28）**：可改 `<用例>/06_追溯矩阵.md`，新建 `docs/trace/appendix-c-mapping.md`、`docs/trace/round7-recheck.md`；T5 起基线文档/构建脚本修改与设计正文回写已预先授权（2026-12-28 第 3 版），不再逐项申请 | T1～T4 立即 |
| BL-2 | 回写版本 + 指南版本 | 已确认（= Q-A3 + Q-A1） | T7 |
| BL-3 | 权限矩阵 | 已确认（= Q-A5） | T8 |
| BL-4 | 文档实体与构建入口 | 已确认（= Q-A4） | T5、T10 |
| BL-5 | 延后项打包 | 已确认（= Q-A2 + Q-A6 + Q-A7） | T9、T11 |

**其他已裁决/已确认的跨 agent 口径（要点；最终值见 `decided-baseline.md`）**
- U-06：二级标签统一 `SM-C`（`GM-C` 以 `SM-C` 归并）。
- U-09：U-R3-01/02/03 默认项全部冻结（每文书恰 1 名裁定人；`PENDING_REMAP` 不阻断、裁定中可修订命题集、空关系显式豁免、关系状态含 `REJECTED`；差异度默认参数如 Q-A2）。
- U-10：下载权限仅 `can_export=1` 或任务创建者可下载（KD-Q1 把“任务创建者”按 `roles` 含 `creator` 解释）；成员只读下载暂不开放；403 `FORBIDDEN_CANNOT_EXPORT`；成功下载审计 `RESULT_VIEW`；下载走 `GET /exports/:exportId/download`，旧 `/exports` 静态目录下线。
- U-11：未注册 HTTP 契约按 backend B1 冻结清单（BE-Q1）；新增第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`（HTTP 410），设计表 6-8 未含，登记为“设计偏离/补充（待回写项）”；**已授权回写设计正文（2026-12-28 第 3 版）**：第 60 码可写入设计表 6-8、附录 C 回写状态与相关偏离条目，设计源（`_gen/content_a.py`/`content_b.py` 等）与重建设计 docx/pdf 按既有脚本执行，不再另行裁决。
- 数据库：目标库 `argument_annotator_v2`、`database/schema_v2.sql`（默认 27 表，可选缓存启用后 28 表）、测试库 `argument_annotator_v2_test`、MySQL ≥8.0.16；旧 `schema.sql`/`reset.sql` 不改内容、标历史；P1 期间 `server` 连旧库 `argument_annotator`，`DB_NAME` 切 v2 不得先于 backend P2 路由切换（窗口由 team-lead 排期）。
- 归属与流程（DOC-Q1）：实现方不改基线文档；新增/变更契约按清单交付 → docs 登记进 `docs/trace/appendix-c-mapping.md`（已注册项入对应 C 行；未注册补充与偏离入文末“设计偏离/补充登记（待回写项）”节，不新造 RID/BR）；回写只改授权路径、编号集合不变；设计正文经设计源与既有脚本回写/重建；docx/pdf 只在内容冻结后由脚本重建。
- 审计口径：设计“9 类事件 + ACCESS_DENIED”，共 10 个 `event_type` 枚举值；`result` 4 值。

**已授权（2026-12-28，第 3 版，用户追加决策）**
- T5 及之后所有基线文档与构建脚本修改（`_src/*`、`<用例>/*`、`<基线>` 下设计/需求/用例源与三套构建脚本、`docs/setup.md`、`README.md`、旧 `requirements-by-phase.md` 历史标注）已由用户预先授权，不再逐项申请。
- 允许回写设计正文：`GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码）可写入设计表 6-8、附录 C 回写状态与相关偏离条目；设计源（`_gen/content_a.py`/`content_b.py` 等）与重建设计 docx/pdf 按既有脚本执行，不再另行裁决。

**待 lead 处理（非阻塞，无未决口径问题）**
- P1/P2 切库窗口排期；db 实跑凭据（R-01）到位后由 db/qa 提供正式报告，用于替换“待验证/待跑通”表述。

## 7. 明确不做的事

- 不改 `server/`、`frontend/`、`database/`、`prototype/`、`tests/`；不写代码、DDL、迁移脚本、测试、前端页面。
- 不执行数据库连接/初始化/构建/部署；不执行任何 git 命令（含只读以外的全部操作）；提交由主 Agent 统一完成。
- 不擅自改业务规则或设计决策；不新造 UC/BR/RID/TC/表/字段编号；不把“设计登记”写成“已回写”，不把“计划手测/未执行命令”写成“已通过”；不修改 `docs/decisions/answers/*.md` 问答原貌。
- 不反向编辑 `docx/pdf`，不手改别人的 spec/plan 与 `.codebuddy/agents/*.md`；`<设计>` 正文允许回写（2026-12-28 第 3 版），但只经设计源（`_gen/content_a.py`/`content_b.py` 等）与既有脚本重建设计 docx/pdf，不手改二进制。
- 不负责原型/演示脚本/PPT（demo-defense）、不负责 DDL/迁移（db-migration）、不负责测试实现（qa-verify）、不负责业务代码（backend-modules/kernel-domain/frontend-dev）。
- 第 3 版曾限定“除 spec/plan/`decided-baseline.md` 外不写不改任何文件”；自第 3 版起已由用户追加授权（T5 起基线文档与构建脚本修改、设计正文回写），本轮（第 8 版）实际改动范围以文首“本轮范围”与 `docs/plans/docs-acceptance.md` 修订记录为准，仍限于 `docs/`、`<基线>`（需求/用例/设计源与构建脚本）与 `README.md`。
