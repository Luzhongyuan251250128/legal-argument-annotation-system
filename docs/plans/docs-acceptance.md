# docs-acceptance 工作计划（文档与验收口径）

> 修订记录（2026-12-31，第 6 版）：**P0.5（T1～T4）与 P2（T7）完成**——新建 `docs/trace/appendix-c-mapping.md`、`docs/trace/round7-recheck.md`；回填 `<用例>/06_追溯矩阵.md`；`<需求>/_src/04` 对齐；回写 `<用例>/00～03` 与 `<需求>/_src/01～04`（C-04/C-06/C-07/C-08/C-09/C-12、指南 v1.2、P2 写批 410 注记）；`make_srs.py`/`make_docx.py` 补 v1.2/v1.1 修订行与附录 B、`load_maps` 只取 R-01～R-34；重建 SRS v1.2 与 用例 v1.1 docx；T12 自检通过。P3（T8）、P4（T9）未提前执行；设计正文（表 6-8 第 60 码、附录 C 回写状态）仍待 T8/T9。同步 §2 的 P0.5/P2 状态。
>
> 修订记录（2026-12-31，第 5 版）：P1 收尾——**T6 完成**（db-migration P1 交付到位后按其 `database/README.md`/`reports/reconciliation.md` 实值改写 `docs/setup.md` 与 `README.md`，`requirements-by-phase.md` 加文首历史行，`_src` 回写 G-07 三处）；P1（T5+T6）全部完成；下一步为 P0.5（T1～T4）与 P2（T7）。
>
> 修订记录（2026-12-31，第 4 版）：P1 执行记录——**T5 完成**（三套构建脚本版本常量统一、默认输出名/封面/编号/页眉与文件名一致；新增 `<设计>/_gen/export_pdf.py`；设计 docx/pdf v1.1 重建并抽查表 6-8、附录 B 首表（28 表，首表 `users`）、附录 C 23 行与 `D` 一致；SRS/用例仅改脚本未重建，重建留给 T7～T10）；**T6 暂停**（`database/` 尚无 P1 最终交付说明：缺 `database/README.md`、`database/reports/reconciliation.md`、`database/migrations/`、`database/grants/`；不按草案路径预写）；P0.5（T1～T4）尚未执行（`docs/trace/` 未建）；同步 §2 的 P1 状态。
>
> 修订记录（2026-12-28，第 3 版）：按用户追加两项决策（2026-12-28）更新——① **允许回写设计正文**：撤掉“不改设计正文 / 仅登记待回写偏离 / 另行裁决”，`GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码）可写入设计表 6-8、附录 C 回写状态与相关偏离条目，设计源（`_gen/content_a.py`/`content_b.py` 等）与重建设计 docx/pdf 按既有脚本执行；② **预先授权**：T5 及之后所有基线文档与构建脚本修改（`_src/*`、`<用例>/*`、`<基线>` 下设计/需求/用例源与三套构建脚本、`docs/setup.md`、`README.md`、旧 `requirements-by-phase.md` 历史标注）不再逐项申请；同步修订 T1/T5/T6/T7/T8/T9/T10 与 §2/§3/§4/§5/§6 相关表述。
>
> 修订记录（2026-12-28，第 2 版）：按已裁决口径（U-01～U-12、BL-1～BL-5、Q-A1～Q-A7）与跨智能体答复更新并复核——BL-1 标“已授权”、BL-2～BL-5 标“已确认”并写入最终口径；T1 补“表外登记/设计偏离与补充登记（待回写项）”；T2 补 §三/§四/§五 与 `tests/GAPS.md` 去向、`待测试落地（TC-…）` 口径；T4/T8 同步 BL-1；T5 以 `..._v1.1_评审修订.docx` 为唯一 SRS 基线、设计统一 v1.1；T6 补 `argument_annotator_v2`/`schema_v2.sql`（默认 27 表、可选缓存 28 表）/测试库 `argument_annotator_v2_test`/MySQL ≥8.0.16/P1–P2 切库时序/旧库历史标注/登录文案；T7 按 BE-Q2 写 P2 写批 410 与第 60 码；T8 补下载与账号级权限、`traceId`/`requestHash`、404/422、`SM-C`、admin 403、保留路由 P3 信封、审计 9 类 + ACCESS_DENIED；T9 落 10% 差异度与 Q-07/D-11；T11 归属本角色已确认；T12 补手测引用与审计事件数口径；新增 `docs/decisions/decided-baseline.md` 作为引用入口。
>
> 修订记录（2026-12-28，第 1 版）：复核修订——对齐 spec：T3 引用改为 `_src/04`；T6 补 G-07 回写；T7 改 G-04、移出 G-09；T8 补 G-08/G-09 与附 C-10、C-13～C-21；T9 补 G-13；T1/T2/T4/T11 的落点、覆盖口径与引用订正。

> 角色：项目级智能体 `docs-acceptance`；依据：`.codebuddy/agents/docs-acceptance.md`、`docs/specs/docs-acceptance.md`、`docs/decisions/decided-baseline.md`；日期：2026-12-31（第 5 版）。
> 本轮（第 5 版）执行 P1 的 T6（setup/README、旧需求基线历史行、SRS G-07 回写），P1 收尾；改动限于 `docs/plans/docs-acceptance.md`、`docs/specs/docs-acceptance.md`、`docs/setup.md`、`README.md`、`docs/requirements/requirements-by-phase.md`、`<需求>/_src/01`/`02`/`04`；只读 `database/`；不执行 git。
> 路径缩写与 spec 一致：`<基线>` = `docs/requirements/requirements-from-past-group-homework-and-class-sumarries`；`<设计>` = `<基线>/设计文档`；`<用例>` = `<基线>/用例`；`<需求>` = `<基线>/需求`；`D` = `<设计>/_debate/final_doc_text.txt`。
> 原则：先落映射、再改文本；同一变更小批提交；已裁决口径按 `docs/decisions/decided-baseline.md` 回写，未裁决的实现偏差只登记不自行裁决；**实现方不改基线文档**（新增/偏离按清单交 docs 登记进 `docs/trace/appendix-c-mapping.md`）；T5 起基线文档/构建脚本修改与设计正文回写已预先授权（2026-12-28 第 3 版）；`docx/pdf` 只由脚本重建。

## 1. 可执行任务清单

| ID | 任务 | 涉及文件/目录 | 前置依赖 | 完成标准（可核验） |
|---|---|---|---|---|
| T1 | 联动修订回写映射表：设计附录 C 23 行逐行定位 + 表外/偏离登记两节 | 新建 `docs/trace/appendix-c-mapping.md`（**BL-1 已授权**）；只读 `D:959-985`、`<用例>/00～07`、`<需求>/_src/*`、`00_SRS决策记录.md` | BL-1（已授权 2026-12-28） | 23/23 行各行含 C 编号、设计行号、目标文件:行/章节、对应 UC/BR/RID、状态（已确认/已裁决/设计登记/延后）与依据编号（Q-A/BL/U、BE-Q6 A 行、KD-Q5 D-xx）；文末“表外登记”覆盖：指南管理“仅原型有”、登录页免密文案矛盾、教学系统占位/演示；“设计偏离/补充登记（待回写项）”（已授权可回写设计正文，2026-12-28 第 3 版）覆盖 BE-Q6 B/C 表、KD-Q5 D-01～D-15、BE-Q2 读路径顺延/保留路由 P3 信封、U-10 下载与账号级权限、`deactivate`/`reset`、第 60 码等（第 60 码可写入设计表 6-8、附录 C 回写状态与相关偏离条目）；未裁决偏差只登记、不写成已确认 |
| T2 | 追溯矩阵回填 | `<用例>/06_追溯矩阵.md` §二（模块/测试列）、§三/§四/§五、§7.1 | BL-1 已授权；参考设计表 7-2（`D:695-719`） | §二 34 行模块列 100% 非空且 ∈ {guide, task, annotation, adjudication, export, teaching}、测试列 0 空值（填 TC 编号或 `待测试落地（TC-…）`/`待测试落地`；不写手测路径、不写计划性描述）；§三/§四条目与 §五 10 项缺口均标承接 UC 或缺口去向（`tests/GAPS.md` 条目/登记），不增删编号；§7.1 18 个 UC 映射与 §二 一致；TC 列符合 `TC-UC{编号}-{两位序号}`（子用例 `TC-UC03.1-01`） |
| T3 | 模块名/TC 编号三处对齐 | `<需求>/_src/04`（附录 A.3 自动汇总口径，`{{RID_MATRIX}}`）、`<用例>/06`、只读设计表 7-1/7-2 | T2 | 同一 UC 在 SRS 附录 A、用例 06、设计表 7-2 的模块名一致；TC 引用 0 断链；偏差列清单交主 Agent；docs 只改 `_src/04` 真源口径并重建，不手改 docx |
| T4 | `round7_R5` 残余项复核登记 | 新建 `docs/trace/round7-recheck.md`（**BL-1 已授权**）；只读 `D`、`<设计>/*.pdf` | BL-1（已授权；PDF 目检用现成 62 页文件） | N1（审计 result 映射：401/403→`ACCESS_DENIED/DENIED`；409 `CONFLICT_PENDING_ITEMS`→`REJECTED`；其他 409→`DENIED`；422/500→`FAILED`）、N2（表 6-8）、N3（枚举/字段/方法名）逐条结论“已修复/未修复/部分”+ 行号证据；PDF 第 41、53 页版式目检结论 |
| T5 | 文档版本治理（G-14；BL-4 已确认；**T5 起修改已预先授权 2026-12-28 第 3 版**） | `<需求>/_build/make_srs.py`、`<用例>/_build/make_docx.py`、`<设计>/_gen/build_design.py`、`<设计>/_gen/content_a.py`/`content_b.py` 等设计源、`<需求>`/`<用例>`/`<设计>` 封面与修订记录节 | BL-4 已确认；T5 起修改已预先授权（2026-12-28 第 3 版），不再逐项申请 | SRS 唯一基线 `..._v1.1_评审修订.docx`（另两份 SRS docx 归档、不改不重建）；三脚本默认输出名 = 实际提交件名（SRS v1.2、用例 v1.1、设计 v1.1）；封面版本号、文档编号与文件名一致；设计正文允许回写（2026-12-28 第 3 版）：`GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码）可写入设计表 6-8、附录 C 回写状态与相关偏离条目，设计源与重建设计 docx/pdf 按既有脚本执行，不再另行裁决；重建后抽查表 6-8、附录 B 首表、附录 C 行数通过 |
| T6 | P1 入口文档同步与 G-07 回写 | `docs/setup.md`、`README.md`；`<需求>/_src/01`（2.4）、`02`（I-DB-01）、`04`（3.4）；`docs/requirements/requirements-by-phase.md`（仅文首历史行）；只读 `database/` | db-migration P1 交付说明（DOC-Q3：最终文件/命令/输出摘要/种子/限制）；T5；`_src` 修改已预先授权（2026-12-28 第 3 版） | 两文档不再出现“12 表为最终结构”、MySQL 5.7 可用、`DB_NAME=argument_annotator` 为新装默认、`/exports/<文件名>` 下载；写清 `argument_annotator_v2`、`database/schema_v2.sql`（默认 27 表；`schema_v2_optional_cache.sql` 启用后 28 表）、`database/migrations/`、`database/fixtures/`、`argument_annotator_v2_test`、MySQL ≥8.0.16（8.4.9 实测）、`DB_NAME=argument_annotator_v2`、`DB_USER=laas_app`（P3 授权）、`database/reports/reconciliation.md` 与 `database/README.md` 路径；写清 **P1/P2 切库时序**（`DB_NAME` 切 v2 不先于 backend P2 路由切换；P1 期间 `server` 连旧库 `argument_annotator`，v2 仅新模块与测试库；切换窗口 team-lead 排期）；旧 `schema.sql`/`reset.sql` 标“历史基线，不再用于新装”；登录口径“初始账号密码登录、首登改密”；README 旧需求基线标“历史参考”（文首历史行同批加，已预先授权 2026-12-28 第 3 版）；SRS 不再残留 Spring Boot/JDBC 旧技术栈（历史说明除外） |
| T7 | P2 回写：四阶段/9 态/11 态/唯一命题集/多文书/指南版本/P2 写批 410（G-01、G-02、G-03、G-04；附 C-06～C-09、C-12） | `<用例>/00`（状态词表、§六）、`<用例>/01～03`（UC-03/05/06/10–14，BR-29/30/35/49 等）、`<需求>/_src/01～03`（2.3/2.5、RID-F2/F3）、版本记录 | BL-2 已确认（2026-12-28）；`_src`/`<用例>` 修改已预先授权（2026-12-28 第 3 版） | 全文检索“8 态”“两阶段”0 命中；任务 9 态、文书 11 态与设计表 5-1 逐字一致，15 个 DocEvent 与表 5-2 逐字一致；指南版本统一 v1.2、TBD-01 关闭（记“已裁决：v1.2”）、TBD-02 保留；**P2 写批 410** 按 BE-Q2 入用例/SRS 注记：4 个任务级分配→`GONE_TASK_LEVEL_ASSIGNMENT`；`PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit`→`GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码，注明设计表 6-8 未含、可回写设计正文 2026-12-28 第 3 版）；`POST /tasks/:id/adjudicate`→`GONE_USE_PHASED_ADJUDICATION`（`replacementEndpoints` 10 条）；`POST /labels`、`DELETE /labels/:code`→`GONE_LABELS_MANAGED_BY_GUIDE`（T8 优先/T19 保底）；不列入 410 的路径不误写（任务 reset、`PUT /tasks/:id`、documents parse/extract-reason、`GET /labels`、`GET /tasks/:id/labels`、`POST /tasks`）；未注册 HTTP 契约引用 backend BE-Q1 冻结清单；deactivate/reset 新语义、`PUT /tasks/:taskId`/`PUT …/reason` 状态约束、账号级权限（KD-Q5 D-07）；映射表对应行改“已回写至 用例 v1.1 / SRS v1.2”（设计正文已允许回写，2026-12-28 第 3 版）；引用 0 断链 |
| T8 | P3 回写：权限/下载/硬校验/快照/导出/专家裁决/安全口径/接口细节（G-06、G-08、G-09、G-10、G-11、G-12；附 C-10、C-13～C-21） | `<需求>/_src/01`（2.7、3.3～3.6）、`02`（RID-F1-09、3.1.4）、`03`（RID-F4）、`04`（附录 C）、`<用例>/02～03`、`<用例>/07` §2.7、`docs/setup.md`、`README.md` | BL-3 已确认；T6；BE-Q6/KD-Q5 已答复；backend/qa/db 落地实值核对 | 权限矩阵 6 角色 × 18 UC 在 SRS 2.7 与用例 07 §2.7 逐格一致（UC-02 教师/学生 ○；UC-11/12 标注人员 ○ + “仅裁定完成后只读查看”；UC-03.1 任务创建者 ● 并改写 SRS 01:198 注）；`canExport`/`can_export`/`PUT /admin/users/:id/can-export` 描述一致且与“仅 `can_export=1` 或 `roles` 含 `creator`”一致；下载权限按 U-10 写入（成员只读下载不开放；403 `FORBIDDEN_CANNOT_EXPORT`；审计 `RESULT_VIEW`；`GET /exports/:exportId/download`；旧 `/exports` 静态目录下线）；审计“9 类 + ACCESS_DENIED（10 个 `event_type`）”与 result 4 值在 SRS/用例/设计三处同名同数；字符索引全库统一为“UTF-16 码元、闭开区间 `[start, end)`”，`CHAR_LENGTH` 仅出现在禁用说明；KD-Q5 D-01～D-15 与 BE-Q6 C 表口径写入（`ServiceResult`/`DomainError`/`send`、`traceId` 32 hex + `X-Trace-Id`、`requestHash` 伪代码 6-1、`PermissionService` 7 方法、`TaskAccessPort`、`createTxKernel` scopeKey、`NOT_FOUND_UNIQUE_SET`→404、无 `diagram_hash` 列、`snapshot.frozenBy`、`granularity` CommonJS、`validateType`、`server/domain/types.js`、`kernel/files`/`kernel/notify` 本期不实现、BR-87 角色推导、空关系豁免后校验项）；404/422 口径（读不存在 404 复用 `NOT_FOUND_TASK`；写目标不存在 422 `VALIDATION_TARGET_UNKNOWN`；以表 6-8 为准）；`admin` 403 `FORBIDDEN_NOT_GUIDE_ADMIN`；保留路由 P3 统一信封（`auth/users/admin`、`GET /labels`、`GET /tasks/:id/labels`、`/health`）；P3 导出/读批 410（`POST /exports`→`GONE_USE_TASK_EXPORT_API`；`GET /tasks/:id/annotations`、`/final`、`/review`→`GONE_USE_VERSIONED_ANNOTATION_API`，设计 6.9 读路径 P2 起 410 的顺延登记为偏离，可回写设计正文 2026-12-28 第 3 版）；`SM-C` 归并修订说明入 SRS/用例；密码策略/CORS/受控下载/`DB_USER=laas_app` 写入 setup/README |
| T9 | P4 回写：教学支持与差异度/附录 C 回写映射清零/悬空引用条目（附 C-22、G-05、G-13） | `<需求>/_src` 2.6/3.2.6/附录 C、`<用例>` UC-16～18 与 BR-69～80、`<用例>/05`（新增 Q/D 条目）、`<用例>/02`（BR-31、BR-39⑥ 引用改为对应新条目）、`00_SRS决策记录.md` §五 | T7、T8；BL-5 已确认（2026-12-28） | D-10 改“已实现（只提示不阻断、不预选），按设计 `domain/granularity`”，10% 差异度默认参数（0.4/0.3/0.3、阈值 10、θ=0.5）写入且 TBD-02 保留；教学/生产“两套角色、两套数据、机器只列差异不判对错、教学导出 CSV/PDF 不进生产导出入口”三处一致；旧 `teaching/practice` P4 定为 410 或 404（不套用 4 个 `GONE_*`）；用例 05 §8.1 新增 Q 条目（拟 Q-07：待重标细则）与 §8.2 新增 D 条目（拟 D-11：重开授权角色），BR-31、BR-39⑥ 引用闭合，不新造 BR/RID/UC；映射表 23/23 行标“已回写至 用例 v1.1 / SRS v1.2”（或经 lead 同意的延后项），“待下一版同步”在映射表中清零并给出新版本号与变更记录；设计正文（附录 C 回写状态与相关偏离条目）已授权同步回写（2026-12-28 第 3 版），经设计源与既有脚本重建 docx/pdf |
| T10 | 文档重建与版本冻结（D-5） | 三套 `_build/`/`_gen/` 入口及生成的 docx/pdf | T5；T7～T9 内容冻结 | docx/pdf 由脚本生成且版本号与源一致（用例 v1.1、SRS v1.2、设计 v1.1）；封面/编号与文件名一致；页数/目录/图号连续；抽查表 6-8、附录 B 首表、附录 C 行数与 `D` 一致；设计正文回写按既有脚本（设计源 → `build_design.py` → docx/pdf → `D`），不手改 |
| T11 | 收尾文档：用户手册/安装部署/过程证据索引（**Q-A6 已确认归本角色**） | 新建 `docs/user-manual.md`、`docs/deployment.md`（或并入 `docs/setup.md`）、`docs/evidence-index.md`（路径以 T11 落盘为准） | T6、T8、T9；BL-5 已确认 | 安装部署步骤可按仓库实际执行核验（不写未生效的 T20 构建）；手册与现行口径一致（四阶段、多文书、服务器草稿、登录“初始账号密码登录、首登改密”、导出受控下载、“授权导出”操作、教学系统 P4 按实际实现写、不写 `?mock=1`、不写 70%/30% 文案）；课堂要求 §4.3 第 3、4 项（安装部署与用户手册 / 过程证据）均有索引落点；手测路径引用写法固定为“步骤见 `docs/specs/frontend-dev.md` §6；执行结果以 qa-verify 报告与前端提交说明为准” |
| T12 | 交付闸门（每个里程碑执行一次，常设） | 只读全库；不新增文件（除授权的 trace/decisions 落盘） | 各里程碑改动完成 | ① RID=100、BR-01～87（去 85/86）、UC 18 个（含 UC-03.1、UC-10；UC-04 不复用），集合不变；② 编号引用 0 断链；③ 符合设计 §7.5 四条红线（不把“登记”写成“已回写”、不宣称未验证实跑）；④ docx 与 md 同版本；⑤ 改动仅在授权路径；⑥ 不把“计划手测/未执行命令”写成“已通过”；审计事件口径统一为“9 类 + ACCESS_DENIED（10 个 `event_type`）” |

## 2. 分期与顺序（对齐设计 §8.1 表 8-1 与 DOC-Q1 §4）

| 分期 | 任务 | 现在可动手 / 等待 |
|---|---|---|
| **P0 第 2 版** | 本计划、spec 更新与 `docs/decisions/decided-baseline.md` | 已完成 |
| **P0 第 3 版** | 按用户追加两项决策（2026-12-28）更新三个文件：允许回写设计正文、T5 起预先授权 | 已完成 |
| **P0.5 文档基线整理** | T1、T2、T3、T4 | **已完成（2026-12-31）**：`docs/trace/appendix-c-mapping.md`（23/23 行 + 表外 4 项 + 偏离/补充登记 + 对齐偏差 A-1～A-7）、`docs/trace/round7-recheck.md`（N1/N2/N3 + PDF 41/53 页）、`<用例>/06_追溯矩阵.md`（§二 34 行模块/测试列、§三/§四/§五 去向、§7.1/§7.4）、`<需求>/_src/04`（A.1/A.3/A.5）。偏差清单 A-1～A-7 中的 A-7（示例方法名与设计注册名不一致）与 A-1/A-2/A-3（设计侧子域/场景 TC 表述差异）待 lead 确认，未擅改 06 示例；不依赖其他裁决与代码 |
| **P1 数据模型与基础设施** | T5、T6 | **已完成（2026-12-31）**。T5：三套构建脚本版本常量统一（SRS v1.2 / 用例 v1.1 / 设计 v1.1）、默认输出名与封面/编号/页眉一致；新增 `<设计>/_gen/export_pdf.py`；设计 docx/pdf v1.1 重建并抽查通过（表 6-8、附录 B 首表 `users`+28 表、附录 C 23 行，PDF 62 页）；SRS/用例仅治理脚本、未重建（内容回写在 T7～T9）。T6：db-migration P1 交付到位后（`database/README.md`、`reports/reconciliation.md`、`migrations/`、`fixtures/`、`schema_v2.sql` 27 表、可选缓存 28 表）改写 `docs/setup.md` 与 `README.md`、`requirements-by-phase.md` 文首历史行、`_src` 回写 G-07 三处。遗留：README 流程/标签与接口安全说明待 T7/T8；`database/grants/app_account_grants.sql` 属 P3 |
| **P2 四阶段状态机与服务层** | T7（+T10 的 SRS/用例重建） | **已完成（2026-12-31）**：已回写 C-04/C-06/C-07/C-08/C-09/C-12 到 `<用例>/00～03` 与 `<需求>/_src/01～04`（四阶段、任务 9 态/文书 11 态、15 个 DocEvent、唯一命题集基线、多文书任务、指南 v1.2 关 TBD-01、P2 写批 410 注记）；SRS v1.2 与用例 v1.1 docx 重建；映射表对应行改“已回写至 用例 v1.1 / SRS v1.2”；P3（T8）/P4（T9）未提前做；设计正文回写（表 6-8 第 60 码、附录 C 回写状态）仍待 T8/T9 |
| **P3 裁定硬校验/权限/快照/导出** | T8（+T10 重建） | BL-3 已确认；安全/下载/权限实值与 backend-modules、qa-verify、db-migration 交付核对（`laas_app` 授权、审计新列同批、P3 统一信封同窗）；P3 读/导出批 410 依据 BE-Q2 |
| **P4 教学支持与收尾** | T9、T11、T10 终版、T12 终检 | BL-5 已确认（10% 差异度按设计实现、手册/部署/证据索引归本角色、BR-31/BR-39⑥ 各增 Q/D 条目）；教学按实际落地写；其余保持“待下一版同步”标注直到 P4 执行 |

顺序固定为 **映射 → 对齐 → 回写 → 重建**：T1 先于一切文本改动；T2/T3 先于 T7/T8 的引用核对；T10 只在内容冻结后运行。

## 3. 里程碑与提交节奏

| 里程碑 | 包含任务 | 阶段产出 | 提交点与提交信息格式（由主 Agent 执行，仅 stage 本角色文件） |
|---|---|---|---|
| M0 | —（第 1 版） | 本计划初版 | `docs-acceptance: 新增工作计划`（已由主 Agent 统一处理） |
| M0-2（第 2 版） | spec/plan 更新 + `decided-baseline.md` | 已裁决口径落盘与速查索引 | `docs-acceptance: 落地已裁决口径并新增decided-baseline` |
| M0-3（第 3 版） | spec/plan/`decided-baseline.md` 更新 | 允许回写设计正文与 T5 起预先授权落盘 | `docs-acceptance: 更新设计正文回写授权与T5预先授权口径` |
| M1（P0.5） | T1→T4 | 映射表（含表外/偏离两节）、06 回填、对齐偏差清单、复核登记 | ① `docs-acceptance: 新增附录C回写映射表与round7复核登记`；② `docs-acceptance: 回填追溯矩阵模块列与TC列` |
| M2（P1） | T5、T6 | 授权脚本/封面修正、setup/README 同步（schema_v2、测试库、MySQL≥8.0.16、P1/P2 切库时序） | ③ `docs-acceptance: 治理文档版本并同步P1数据模型口径` |
| M3（P2） | T7（+T10 快建） | 用例 v1.1、SRS v1.2 四阶段回写；P2 写批 410 说明 | ④ `docs-acceptance: 回写四阶段状态机与多文书任务口径` |
| M4（P3） | T8（+T10 重建） | 权限矩阵/下载/硬校验/导出安全/接口细节口径一致 | ⑤ `docs-acceptance: 回写裁定权限快照导出与安全口径` |
| M5（P4） | T9、T11、T10 终版、T12 | 教学口径、Q-07/D-11、手册/部署/证据索引、docx/pdf 终版、映射表“待下一版同步”清零 | ⑥ `docs-acceptance: 完成P4教学口径与回写映射清零`；⑦（如分次）`docs-acceptance: 补用户手册与部署文档` |

每次提交前必做 T12 闸门；任一失败不提交并回报主 Agent；不 amend、不 push、不带入他人改动。

## 4. 已裁决项与待 lead 处理事项

**已裁决/已确认（2026-12-28，用户已接受全部建议默认口径；最终值见 `docs/decisions/decided-baseline.md`）**

| 编号 | 事项 | 状态与最终口径 | 落点/范围 |
|---|---|---|---|
| BL-1（U-12） | 回写授权与落点 | **已授权（2026-12-28）**：可改 `<用例>/06_追溯矩阵.md`，新建 `docs/trace/appendix-c-mapping.md`、`docs/trace/round7-recheck.md`；T5 起基线文档/构建脚本修改与设计正文回写已预先授权（2026-12-28 第 3 版），不再逐项申请 | T1～T4（P0.5 即可开工） |
| BL-2 | 回写版本策略 + 指南版本（Q-A3 + Q-A1） | 已确认：按设计回写并升版（用例 v1.1、SRS v1.2）；指南统一 v1.2（导入时人工选定并记录依据），关闭 TBD-01，TBD-02 保留为差异度参数依据 | T7 起 |
| BL-3 | 权限矩阵（Q-A5） | 已确认：UC-02 教师/学生 ○、UC-11/12 标注人员 ○（仅裁定完成后只读查看，用例 07 同步补说明）、UC-03.1 任务创建者 ●（SRS 01:198 注同步改写）；SRS 2.7 与用例 07 §2.7 统一为同一 6 角色 × 18 UC 格表 | T8 |
| BL-4 | 文档实体与构建入口（Q-A4） | 已确认：SRS 唯一基线 `..._v1.1_评审修订.docx`（真源 `_src/01～05`），另两份归档；`build_design.py` 默认输出改 v1.1 并统一封面/编号后重建；设计正文允许回写（2026-12-28 第 3 版） | T5、T10 |
| BL-5 | 延后项打包（Q-A2 + Q-A6 + Q-A7） | 已确认：10% 差异度按设计实现（只提示不阻断、参数可配置，TBD-02 保留，覆盖 D-10）；用户手册/安装部署/过程证据索引归本角色（demo-defense 只做 PPT/演示脚本，本轮暂停）；BR-31、BR-39⑥ 各新增一条 Q/D 条目（拟 D-11、Q-07） | T8 局部、T9、T11 |
| U-06 / U-09 / U-10 / U-11 | 二级标签 / U-R3 默认项 / 下载权限 / 未注册 HTTP 契约 | 已裁决/已确认：统一 `SM-C`；U-R3-01/02/03 全部冻结；下载仅 `can_export=1` 或 `roles` 含 `creator`，403 `FORBIDDEN_CANNOT_EXPORT`，审计 `RESULT_VIEW`，旧 `/exports` 静态目录下线；未注册 HTTP 按 backend BE-Q1 冻结清单，新增第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`（登记为待回写偏离；已授权回写设计正文 2026-12-28 第 3 版：可写入设计表 6-8、附录 C 回写状态与相关偏离条目） | T7、T8、映射表 |

**已授权（2026-12-28，第 3 版，用户追加决策）**

| 事项 | 影响 | 状态 |
|---|---|---|
| T5 及之后所有基线文档与构建脚本修改（`_src/*`、`<用例>/*`、`<基线>` 下设计/需求/用例源与三套构建脚本、`docs/setup.md`、`README.md`、旧 `requirements-by-phase.md` 历史标注） | T5～T11 落笔 | 已由用户预先授权，不再逐项申请 |
| 允许回写设计正文：`GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码）写入设计表 6-8、附录 C 回写状态与相关偏离条目；设计源（`_gen/content_a.py`/`content_b.py` 等）与重建设计 docx/pdf 按既有脚本执行 | T5/T7/T8/T9/T10 与映射表偏离登记 | 已授权（2026-12-28），不再另行裁决 |

**待 lead 处理（非阻塞，无未决口径问题）**

| 事项 | 影响 | 需要 lead |
|---|---|---|
| P1/P2 切库窗口（`DB_NAME` 切 `argument_annotator_v2` 不得先于 backend P2 路由切换） | T6 表述、联调/回归顺序 | 与 db `checks_p2.sql` 同里程碑排期 |
| DB 实跑凭据（R-01） | 仅影响“已跑通/已验证”类表述；不阻塞映射与回写 | 由用户提供后引用 db/qa 正式报告 |

## 5. 与其他 agent 的交接物

| 对象 | 我提供 | 我需要（不等则不阻塞，用于对齐） |
|---|---|---|
| team-lead |（每里程碑）改动文件/章节/依据、冲突清单与建议口径、未裁决偏差单列、T12 闸门结果 | 已裁决口径；T5 起修改与设计正文回写已预先授权（2026-12-28 第 3 版）；切库窗口排期；统一提交 |
| db-migration | 附录 B 28 表口径对照（T6 用）；`decided-baseline.md` §2 库/路径/时序索引；文档中 DDL 表清单与对账报告路径登记 | P1 交付说明：最终文件与路径（`schema_v2.sql`（默认 27 表；可选缓存说明）、`schema_v2_optional_cache.sql`、`migrations/`、`fixtures/`、`grants/app_account_grants.sql`、`reports/reconciliation.md`、`database/README.md`）、可复制命令、输出摘要（表数/对账 0 差异/MySQL 版本实测）、种子账号（admin 初始密码/首登改密、`can_export=0`、指南 v1.2）、已知限制 |
| kernel-domain / backend-modules | 设计 §3 模块包名、§6 接口/错误码/审计口径；KD-Q5/BE-Q6 登记项的映射表落点 | 实际目录名、BE-Q1 冻结清单、BE-Q2 410 分批、BE-Q6 A/B/C 表、KD-Q5 D-01～D-15、接口/错误码落地偏差（有偏差先报告，改文档还是改契约由 lead 定） |
| frontend-dev | FE-Q5 术语/用户可见变化的回写落点；手测路径引用写法 | 拆分后实际目录与构建命令（P4 T20）、`docs/specs/frontend-dev.md` §6 更新、T19/T20 交付说明（含 §6 条目执行结果与旧调用清零 grep） |
| qa-verify | 用例验收标准、TC 前缀规则、06 §二/§三/§四/§五 回填与“待测试落地（TC-…）”口径 | 每阶段 TC 映射清单（`TC 编号 \| 测试文件相对路径 \| 层级 \| 结果`）、执行证据（QA-Q5/DOC-Q5 格式）、`tests/GAPS.md` 摘要，用于替换占位与回填缺口去向 |
| demo-defense | 现行口径、`decided-baseline.md`、“现状可演示 vs 设计规划”区分要求（映射表状态列） | 本轮暂停；恢复后演示脚本/PPT 中与文档口径冲突之处（反馈给我登记） |
| 全部实现方 | 基线文档口径、已裁决最终值、新增/偏离登记入口 | 按 DOC-Q1 清单格式（`变更项 \| 类型 \| 契约值 \| 依据 \| 影响 UC/RID/BR \| 期望回写分期`）随每批交付提供；不改基线文档 |

## 6. 风险与应对

| 风险 | 影响 | 应对 |
|---|---|---|
| R1 回写波及面大，编号/引用断链 | T7/T8 返工 | T1 先建映射；按 UC/BR 小批改；每次提交跑 T12 编号集合与断链核验 |
| R2 未裁决偏差混入已裁决口径 | 口径越权/返工 | 映射表区分“已确认/已裁决/设计登记/延后”；未裁决偏差只在“设计偏离/补充登记（待回写项）”登记并单列回报；不写成已确认 |
| R3 docx/pdf 与 md 漂移、提交错版本 | 验收材料版本不一致 | T5 先治理脚本与封面（SRS 唯一基线 `..._v1.1_评审修订.docx`）；只在内容冻结后重建；抽查三关键节；不手改二进制 |
| R4 实现与设计契约偏差（目录名/接口/错误码） | 文档与代码对不上 | 文档以“设计契约 + `decided-baseline.md`”为准；偏差登记交对应 owner，由 lead 决定改契约后再回写 |
| R5 依赖方交付迟到（db P1 交付、qa TC） | M2/M4 延后 | 不等待：T1/T4 及未依赖部分照常推进；依赖项先留 `待测试落地（TC-…）` / “待 db 交付说明”占位，交付后一次性回填；不按草案预写 |
| R6 把“设计登记”写成“已回写”、把“计划手测”写成“已通过”或宣称未验证实跑结果 | 触碰设计 §7.5 红线与证据纪律 | T12 固定红线检查；术语按“设计已登记/已回写至 vX”区分；手测引用固定写法；实跑结论只引用 db/qa 正式报告 |
| R7 旧基线与新基线混用 | 索引指向过期口径 | T6 在 README 将 `requirements-by-phase.md` 标“历史参考”、旧库/旧脚本标历史；新文档只引用现行基线路径与 `decided-baseline.md` |
| R8 文档把 P1 写成“已切 v2/新库已上线” | 与切库时序矛盾、误导部署 | T6 明确“P1 连旧库 `argument_annotator`；`DB_NAME` 切 v2 不先于 backend P2；窗口待 lead 排期”；T12 口径检查 |
| R9 审计事件数混写（9 类 vs 10 个 eventType） | 三处同名同数校验失败 | 统一表述“9 类事件 + ACCESS_DENIED（10 个 `event_type` 枚举值）”；映射表/决定速查与 spec/plan 同步订正 |
| R10 把新增第 60 码写成“已入设计表 6-8”但设计源未实际回写 | 文档与设计正文不一致 | 设计正文已允许回写（2026-12-28 第 3 版）：以 `decided-baseline.md` 标注“设计表 6-8 未含，已授权回写”；回写须经设计源（`_gen/content_a.py`/`content_b.py` 等）与 `build_design.py` 重建设计 docx/pdf 并经 T12 抽查确认，未重建前仍按“待回写偏离”表述 |
