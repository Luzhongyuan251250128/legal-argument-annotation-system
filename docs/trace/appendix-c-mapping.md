# 附录 C 联动修订回写映射表（设计 ↔ 需求/用例基线）

> 角色：`docs-acceptance`；授权：BL-1/U-12（2026-12-28）；落盘：2026-12-31（P0.5 · T1）。
> 依据：设计附录 C（`D:959-985`，C-01～C-23）、表 1-2（`D:104-117`）、`docs/decisions/decided-baseline.md`、`docs/decisions/answers/*.md`（只读引用）。
> 路径缩写：`<基线>` = `docs/requirements/requirements-from-past-group-homework-and-class-sumarries`；`<设计>` = `<基线>/设计文档`；`<用例>` = `<基线>/用例`；`<需求>` = `<基线>/需求`；`D` = `<设计>/_debate/final_doc_text.txt`（1001 行）。
> 用法：本文件是附录 C 联动修订的**唯一回写台账**——每行给出设计行号、需求/用例落点、对应 UC/BR/RID、裁决状态与依据编号、回写状态；回写完成以“回写状态”列为准（“已回写至 用例 v1.1 / SRS v1.2”）。
> 术语纪律（设计 §7.5 红线）：`已确认/已裁决` 指口径已定；`设计登记` 指设计已给出但需回写；`回写状态` 只写实际已落笔的版本，未回写的不得写成“已回写”；未裁决偏差只登记、不写成已确认。
> 行号记法：`需求/_src/<文件>:<行>` 与 `<用例>/<文件>:<行>` 取本文件落盘时的源文件行号；P2 回写（T7）后已按回写后文本复核并刷新（见 §5 更新记录）。定位以“章节/UC/BR/RID”为准，行号仅作导航。

## 1. 附录 C 23 行回写映射（表 C-1）

状态列：**裁决状态** ∈ {已确认 / 已裁决 / 设计登记 / 延后}；**回写状态** ∈ {已回写至 用例 v1.1 / SRS v1.2、已回写至 SRS v1.2（T6，G-07）、已回写至 用例 v1.1 / SRS v1.2（P2/T7）、已回写至 用例 v1.1 / SRS v1.2（P3/T8）、待回写（P4/T9）、设计已登记-不回写}。

| C 编号 | 设计行号（D） | 设计要点（新口径） | 目标文件:章节/行 | 对应 UC/BR/RID | 裁决状态 | 依据编号 | 回写状态 |
|---|---|---|---|---|---|---|---|
| C-01 | D:963 | 技术栈：Vue 3 + Node.js 18 + Express 4（mysql2 连接池）+ MySQL 8.0.16+ | `<需求>/_src/01:143`（2.4 约束 1） | 全局约束（D1/ADR-01） | 已确认 | G-07；D1/ADR-01 | 已回写至 SRS v1.2（T6，2026-12-31） |
| C-02 | D:964 | 同上（3.4 技术栈行） | `<需求>/_src/04:26`（3.4 约束首行） | 全局约束（D1/ADR-01） | 已确认 | G-07；D1/ADR-01 | 已回写至 SRS v1.2（T6，2026-12-31） |
| C-03 | D:965 | I-DB-01 由 JDBC 改 mysql2 连接池（Node.js） | `<需求>/_src/02:37`（3.1.3 软件接口 I-DB-01） | I-DB-01 | 已确认 | G-07；D1/ADR-01 | 已回写至 SRS v1.2（T6，2026-12-31） |
| C-04 | D:966 | 指南版本统一 v1.2，导入时人工选定并记录依据；TBD-01 关闭 | `<需求>/_src/01:160`（2.5-6）、`04:174`（C.1 Q-01）、`04:217`（C.4 TBD-01）；`<用例>/00:138-146`（§七）、`<用例>/01:20`（UC-01 4a）、`<用例>/01:26`（UC-01 假设与口径）、`<用例>/05:9`（Q-01） | UC-01；BR-02；RID-F1-03 | 已裁决（U-01/BL-2） | Q-A1、BL-2 | 已回写至 用例 v1.1 / SRS v1.2（P2/T7） |
| C-05 | D:967 | 10% 差异度按设计实现（只提示不阻断、不预选、可配置，参数 TBD-02） | `<需求>/_src/04:194`（C.2 D-10）、`<用例>/05:29`（D-10）、`<用例>/02:44`（UC-07 BR-34） | UC-06、UC-07；BR-34；RID-F3-06 | 已裁决（U-02/BL-5） | Q-A2、BL-5、U-09 | 待回写（P4/T9） |
| C-06 | D:968 | 四阶段；任务 9 态（增 `RELATION_ANNOTATING`）；文书 11 态；关系基线为唯一命题集 | `<用例>/00:64-112`（§四 状态词表）、`<需求>/_src/02:134`（RID-F2-11） | UC-03/06/08/11/12；RID-F2-11；BR-45/49 | 已裁决（U-03/BL-2） | D2；表 5-1、表 5-2 | 已回写至 用例 v1.1 / SRS v1.2（P2/T7） |
| C-07 | D:969 | 独立数据池 + 多文书任务 + 文书级成员与状态；每文书恰 1 名裁定人 | `<需求>/_src/02:130-140`（RID-F2-07/08/12/17）、`<用例>/01:50-70`（UC-03）、`<用例>/01:94-111`（UC-05） | UC-03/05/06/10/11/12/14；RID-F2-07/08/12/17；BR-09/10/13/50/57/62 | 已裁决（U-03/U-09） | D3；U-R3-01 | 已回写至 用例 v1.1 / SRS v1.2（P2/T7） |
| C-08 | D:970 | 关系端点外键指向唯一命题集；`PROP_ADJ_SUSPENDED` + `reopenPersonalFinalization`；`PROPOSITION_FINALIZE_REOPENED/RELOCKED` | `<需求>/_src/02:167-183`（RID-F3-01～17，尤其 F3-05/07/08/09/16/17）、`<用例>/02:29-49`（UC-07）、`<用例>/02:51-71`（UC-08） | UC-07、UC-08；RID-F3-05/07/08/09/16/17；BR-29/30/31/33 | 已裁决（U-03/U-09） | D2；表 5-2、表 6-3 | 已回写至 用例 v1.1 / SRS v1.2（P2/T7） |
| C-09 | D:971 | 关系标注基于唯一命题集（FORMED）；端点命题外键 → `unique_propositions(id)` | `<需求>/_src/02:175`（RID-F3-09）、`<用例>/02:66`（UC-08 BR-35/BR-53） | UC-08、UC-12；RID-F3-09；BR-35、BR-53 | 已裁决（U-03） | D2；第 6.6 节 | 已回写至 用例 v1.1 / SRS v1.2（P2/T7） |
| C-10 | D:972 | 关系裁定中允许修订唯一命题集（`revision_no+1`），`PENDING_RELABEL/PENDING_TIE` 阻断；`PENDING_REMAP` 只作追溯与差异度输入 | `<用例>/02:66`（UC-08 BR-39⑥⑦）、`<用例>/03:43`（UC-12 BR-82/BR-84）、`<需求>/_src/03:39-40`（RID-F4-12/13） | UC-11、UC-12；BR-39、BR-82、BR-84；RID-F4-12/13 | 已裁决（U-09） | C-10；第 6.7 节、表 6-6 | 已回写至 用例 v1.1 / SRS v1.2（P3/T8） |
| C-11 | D:973 | 命题图元数=命题数、关系图元数=关系条数、边一一对应；非空关系无孤立且角色图唯一根无环；显式空关系声明（理由≥10 字）豁免；专家超时只置 `SUSPENDED` | `<用例>/02:88`（UC-09 BR-87）、`<用例>/03:43`（UC-12 BR-56）、`<需求>/_src/03:34`（RID-F4-07） | UC-09、UC-12；BR-56、BR-87；RID-F4-07 | 已裁决（U-09） | C-11；第 5.4.1～5.4.2 节、表 6-8 | 已回写至 用例 v1.1 / SRS v1.2（P3/T8） |
| C-12 | D:974 | UC-12 前置：`PENDING_RELATION_ADJUDICATION`（首次保存草稿后 `RELATION_ADJUDICATING`）、唯一命题集 FORM；后置：唯一关系集、快照、`ADJUDICATED` 只读 | `<用例>/03:39-40`（UC-12 前置/后置）、`<用例>/03:47`（UC-12 验收标准）、`<用例>/03:48`（假设与口径） | UC-12；BR-45、BR-49、BR-57 | 已裁决（U-03） | D2；表 5-1、表 5-2 | 已回写至 用例 v1.1 / SRS v1.2（P2/T7） |
| C-13 | D:975 | UC-12 提交事务内按文书冻结快照（`UNIQUE(unique_relation_set_id)`）；任务导出聚合 `manifest_json.snapshot_ids[]`；`exports` 同时存 `guideline_version_id` 与版本文本快照 | `<用例>/03:87`（UC-14 BR-62/64/65）、`<需求>/_src/03:66-71`（RID-F5-01/02/06） | UC-14；BR-62、BR-64、BR-65；RID-F5-01/02/06 | 设计登记 | ADR-06；第 6.8.3 节、表 6-6 | 已回写至 用例 v1.1 / SRS v1.2（P3/T8） |
| C-14 | D:976 | 仅系统管理员经 `guideline_versions` 发布；旧 `POST/DELETE /labels` 下线；`IS/Non` 只登记不设标注入口；`SM-C`（原型 `GM-C` 以 `SM-C` 归并） | `<用例>/01:21`（UC-01 BR-01/BR-04）、`<用例>/02:22`（UC-06 BR-24）、`<需求>/_src/02:95`（RID-F1-09） | UC-01、UC-06；BR-01、BR-04、BR-24；RID-F1-09 | 已裁决（U-06） | U-06；第 6.6 节、课堂口径 | 已回写至 用例 v1.1 / SRS v1.2（P3/T8） |
| C-15 | D:977 | 创建任务时设定 `expert_referral_enabled`/`expert_backfill_days` 并快照；裁定开始前创建者可补开并留痕（D-13） | `<需求>/_src/02:135`（RID-F2-12）、`<用例>/01:65`（UC-03 业务规则 BR-11 行）、`<用例>/01:70`（UC-03 假设与口径）、`<用例>/03:70`（UC-13 假设与口径） | UC-03、UC-13；RID-F2-12；BR-58 | 设计登记 | 表 6-3；第 6.4 节；D-13 | 已回写至 用例 v1.1 / SRS v1.2（P3/T8） |
| C-16 | D:978 | 字符索引 UTF-16 码元、闭开区间 `[start, end)`；数据库禁用 `CHAR_LENGTH`/`SUBSTRING` 计算索引 | `<需求>/_src/04:22-40`（3.4）、`<需求>/_src/04:32`（3.4 字符索引行）、`<需求>/_src/01:61`（1.3 字符索引术语） | 全局；D-11；RID-F2-04、RID-F3-02 | 已裁决（D-10/字符索引口径） | D-11；第 6.6 节 | 已回写至 用例 v1.1 / SRS v1.2（P3/T8） |
| C-17 | D:979 | CORS 白名单化、禁止 `*`；HTTPS；幂等键与统一错误码 | `<需求>/_src/02:45-59`（3.1.4 通信接口）、`<需求>/_src/04:28`（3.4 通信行） | 全局；RID-G-01、RID-G-04 | 设计登记 | RID-G-01/04；ADR-06 | 已回写至 用例 v1.1 / SRS v1.2（P3/T8） |
| C-18 | D:980 | 关系裁定提交同事务冻结 `export_snapshots` 并迁 `ADJUDICATED`；导出经 `TASK_EXPORTED` 迁 `EXPORTED` | `<需求>/_src/03:35`（RID-F4-08）、`<用例>/03:40`（UC-12 后置） | UC-12、UC-14；RID-F4-08；BR-62 | 设计登记 | 表 5-2；第 6.8.3 节 | 已回写至 用例 v1.1 / SRS v1.2（P3/T8） |
| C-19 | D:981 | 独立表 `expert_referrals`（PENDING/SUSPENDED/RESOLVED/WITHDRAWN）与 `adjudication_items(EXPERT_REF/EXPERT_RESOLVED)`；开关关闭 409 `CONFLICT_EXPERT_REFERRAL_DISABLED`；超时不自动流转 | `<需求>/_src/03:37`（RID-F4-10）、`<用例>/03:63-65`（UC-13 主事件流/异常/业务规则） | UC-13；RID-F4-10；BR-58、BR-59、BR-60 | 设计登记 | 第 6.4 节；附录 A | 已回写至 用例 v1.1 / SRS v1.2（P3/T8） |
| C-20 | D:982 | 集合取“已提交且 FROZEN 的版本”；集合大小为 1 按单版本流程继续；未定版列仅禁用展示、不进集合 | `<需求>/_src/03:38`（RID-F4-11） | UC-11；RID-F4-11；BR-49 | 设计登记 | 表 6-1；表 7-1 TC-UC12-02 | 已回写至 用例 v1.1 / SRS v1.2（P3/T8） |
| C-21 | D:983 | `unique_propositions.provenance='NEW_BY_ADJUDICATOR'`、绑定起止索引、不计入标注人员差异度统计；由 `commitUniquePropositionSet` 写入 | `<需求>/_src/03:41`（RID-F4-14）、`<用例>/03:21`（UC-11 BR-81） | UC-11；RID-F4-14；BR-81 | 设计登记 | 第 6.4 节；表 6-5 | 已回写至 用例 v1.1 / SRS v1.2（P3/T8） |
| C-22 | D:984 | 班级管理由外部教学平台提供（只读引用）；`teaching_*` 独立物理表放 P4、不与生产结果表共用；教学权限 `teacher/student` + `class_id` 服务端校验；教学数据默认不回流 | `<需求>/_src/01:31-41`（1.2.3 范围外）、`<需求>/_src/03:79-135`（3.2.6 F6）、`<用例>/03:116-180`（UC-16～UC-18）、`<用例>/05:36`（8.3 班级管理）、`<用例>/07:34`（2.2 范围外） | UC-16～UC-18；RID-F6-01/02/09；BR-69、BR-73 | 已裁决（Q-A2 打包） | D-12、D-14；第 3.2 节、第 5.3 节 | 待回写（P4/T9） |
| C-23 | D:985 | F3 只做告警不阻断（`WorkspaceWarning`），F4 硬校验（`VALIDATION_DIAGRAM_INCONSISTENT`/`VALIDATION_ROLE_GRAPH_INVALID`）；空关系显式声明豁免孤立与角色检查 | `<需求>/_src/02:179-181`（RID-F3-13/14/15）、`<用例>/02:88`（UC-09 BR-87）、`<用例>/03:43`（UC-12 BR-56） | UC-09、UC-12；RID-F3-13/14/15；BR-56、BR-87 | 已裁决（U-09） | 第 5.4.2 节；表 6-8 | 已回写至 用例 v1.1 / SRS v1.2（P3/T8） |

**小计**：23/23 行均有目标落点。
- 裁决状态：已确认 3（C-01～C-03）、已裁决 13（C-04～C-12、C-14、C-16、C-22、C-23）、设计登记 7（C-13、C-15、C-17～C-21；合计 3+13+7=23）。
- 回写状态：已回写 21（C-01～C-03 于 T6 回写 SRS v1.2 / G-07；C-04、C-06～C-09、C-12 于 P2/T7 回写 用例 v1.1 与 SRS v1.2；C-10、C-11、C-13～C-21、C-23 于 P3/T8 回写 用例 v1.1 与 SRS v1.2）、待回写 2（P4/T9：C-05、C-22；合计 21+2=23）。逐行核对见 §5.1；**“待下一版同步”在 P4（T9）完成前不得写成已清零**。

## 2. 表外登记（非需求口径，只登记不回写）

以下事项不属于附录 C 的需求联动修订，也不进入需求/用例基线文本，只在本表登记去向与责任方（依据 `decided-baseline.md` §6 “表外登记”）。

| # | 事项 | 位置/证据 | 现状与矛盾 | 处置与责任 |
|---|---|---|---|---|
| X-01 | 指南管理“仅原型有” | 原型 `原型_最终页面_2.html` 有指南管理页；现状代码 `server/routes/*` 无指南管理端点 | 需求/用例（UC-01/UC-02）已有指南管理，设计与 P2/P3 已冻结 guide 写/读端点（BE-Q1(c)），但可用界面仅在原型 | 不回写需求；P2 移除标注页内嵌写按钮、P4 T19 新增独立指南管理页（frontend-dev）；验收以原型与 T19 交付为准 |
| X-02 | 登录页“免密/任意密码”文案与 bcrypt 校验矛盾 | 现状前端登录页文案；`server/routes/auth.js`（bcrypt 校验） | 文案宣称免密，实际有账号密码校验 → 现状前端缺陷 | 不回写需求；`docs/setup.md`、README、用户手册一律写“初始账号密码登录、首次登录改密”；前端 T19 修正文案 |
| X-03 | 教学系统占位/演示（含 70%/30% 正确率文案） | 现状前端教学入口为占位页 | 教学支持为 P4 规划，未实现；占位页文案（70%/30%）不是需求口径 | 不回写需求；UC-16～18 按 `RID-F6` 与设计 P4 落地；`?mock=1` 仅开发/联调开关，不写入手册与基线 |
| X-04 | `?mock=1` 开发开关 | 现状前端 | 仅开发/联调用，非需求 | 不写入手册/基线；前端 T19/T20 按 `docs/specs/frontend-dev.md` 处理 |

## 3. 设计偏离/补充登记（待回写项）

> 用途：承接**设计表 6-8 未含的码/字段**、**BE-Q6 B/C 表**、**KD-Q5 D-01～D-15**，以及由裁决带来的口径变化。**设计正文已允许回写**（2026-12-28 第 3 版）：第 60 码可写入设计表 6-8、附录 C 回写状态与相关偏离条目，经设计源（`_gen/content_a.py`/`content_b.py` 等）与 `build_design.py` 重建设计 docx/pdf。**T8（2026-12-31）已实际回写设计正文的 5 项**：① 表 6-8 的 410 组新增第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`；② 表 6-4b 新增 `PropositionAdjudicationResultVO` 行（销 `round7-recheck.md` R-05）；③ 表 7-1 三处 TC 文案（TC-UC12-07b 子例 1 `FORBIDDEN_NOT_MEMBER`、TC-UC12-14a `CONFLICT_STATE_NOT_RELATION_ADJUDICATING` 且标注类不写业务审计、TC-UC12-14b `RELATION_ADJUDICATION`+`result:'DENIED'`）；④ 7.1 S2 的 403 次序 `NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR`；⑤ 1.4 / 7.5 / 附录 C 的“需求源文件回写状态”表述（改为 C-01～C-04、C-06～C-21、C-23 已回写、C-05/C-22 待 P4）。**未回写设计正文**：C-1（下载权限收窄，设计 6.8.3 与导出端点口径仍不一致）、C-7（6.9 表 6-7 仍写“旧路径 P2 起 410”）、D-04/D-10 等偏离条目，保留在本表登记，留 P4/T9 决定是否回写；未裁决偏差只登记、不写成已确认。

### 3.1 设计未注册补充（BE-Q6 B 表）

| # | 补充项 | 契约值 | 依据 | 影响 UC/RID/BR | 分期 | 设计回写状态 |
|---|---|---|---|---|---|---|
| B-01 | 新 bizCode `GONE_USE_VERSIONED_ANNOTATION_API`（HTTP 410）——**第 60 码** | `BIZ_CODE_HTTP` 410 组新增第 60 码；旧 annotations 写路径（`PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit`）P2 批、读路径（`GET /tasks/:id/annotations`、`/final`、`/review`）P3 批统一 410、`code:410` | B2/G-02、U-11；kernel KD-Q1（59 码表未含） | UC-06～UC-09、UC-15；RID-F3/F4 旧路径 | P2/P3 | **已回写设计 v1.1**：表 6-8 的 410 组新增 `GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码，T8） |
| B-02 | 404/422 资源缺失口径 | 不新增 404 码：写接口引用目标不存在（document/guideline/element type）→ 422 `VALIDATION_TARGET_UNKNOWN`；按 id 读取不存在资源（`GET /guides/:versionId`、`GET /documents/:documentId`）→ 404 复用 `NOT_FOUND_TASK`（`data:{resource,id}`，与 `notFoundHandler` 同口径） | kernel KD-Q1（59 码冻结、`notFoundHandler` 复用） | guide/documents/tasks 端点 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| B-03 | 任务 CRUD/E01/E14/reset 端点与字段 | `GET /tasks`、`GET /tasks/:taskId`、`POST /tasks`（不收 `sourceText`、不收批量）、`PUT /tasks/:taskId`、`POST /tasks/:taskId/submit`、`POST /tasks/:taskId/terminate`、`POST /tasks/:taskId/reset`、`GET /tasks/:taskId/documents/:documentId`；DTO/错误码见 BE-Q1(a) | B1/G-01、U-11 | UC-03、UC-03.1、UC-05；RID-F2 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| B-04 | 文书级成员端点字段 | `PUT /tasks/:taskId/documents/:documentId/members`，body `{annotatorIds, adjudicatorId}` | B1；D:635 已注册路径 | UC-03.1、UC-05；RID-F2-08 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| B-05 | 文档端点与改造 | `POST /documents`、`GET /documents`、`GET /documents/:documentId`、`PUT /tasks/:taskId/documents/:documentId/reason`、`POST /documents/parse` 增 `textLengthUtf16`、`POST /documents/extract-reason` 新 body | B1；表 6-3 服务方法无 HTTP | UC-03；RID-F2-01～07 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| B-06 | guide 只读 GET DTO 与写接口 body | `GET /guides`、`GET /guides/:versionId`（`ElementTypeDTO`/`RelationTypeDTO`） | B1/G-01 | UC-01、UC-02；RID-F1 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| B-07 | `GET /labels` 与 `GET /tasks/:taskId/labels` 保留形态 | 均只读保留、不 410；`GET /labels` 旧四数组形态；`GET /tasks/:taskId/labels` 返回 `{primary, secondary, locked:true, guidelineVersionId, versionNo}`（数据源 v1.2 PUBLISHED、`annotation_enabled=1`） | B1；D:212/636 | UC-02；旧页面过渡 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| B-08 | 标注布局保存路径与 DTO | `PUT /tasks/:taskId/documents/:documentId/annotation-diagram`；`AnnotationDiagramVO`；`layoutVersion` 乐观锁 | B1；frontend 建议 | UC-08、UC-09；RID-F3-09～12 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| B-09 | `GET …/review` 保留路径/形态 | 保留新路径 `GET /tasks/:taskId/documents/:documentId/review`（返回 `{stage, columns, singleVersionFlag, …}`，不返回旧 `cutComparison`）；旧 `/review` 410 归 P3 读路径批 | D:210/634；frontend B1 | UC-10、UC-12 | P2 定义 / P3 旧路径 410 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| B-10 | `PropositionAdjudicationResultVO` 字段 | `{ok, taskId, taskDocumentId, adjudicationId, uniquePropositionSetId, revisionNo, propositionCount, mappingCount, mappingPendingCount, docStatus, taskStatus, docVersion, replayed, adjudicatedAt}` | 表 7-1 TC-UC11-10 未列字段；BE-Q3；B1/K12 | UC-11；TC-UC11-10 | P2 | **已回写设计 v1.1**：表 6-4b 新增 `PropositionAdjudicationResultVO` 行（T8，销 `round7-recheck.md` R-05）；同时写入 SRS v1.2 / 用例 v1.1 |
| B-11 | 422 `data.issues` 形状与 TC-16 键 | `{issues: ValidationIssue[]}`；TC-UC12-16 增 `action:'AUTO_PASS'` 与 `reason:'must be empty'` | BE-Q3；K2；表 7-1 TC-16 | UC-12；TC-UC12-11/16/17 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| B-12 | `GET /auth/me` 及 auth 响应字段 | 增 `canExport`（=`users.can_export===1 \|\| roles` 含 `creator`）；登录/注册/`PUT /users/me` 同形 | frontend B3；kernel KD-Q1 | T13/T15/T19 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| B-13 | 任务列表/我的任务结构 | `data:{items: TaskDTO[]}`，含 `taskDocuments[]`（`taskDocumentId, documentId, docState, myRoles, members, …`）；`/my-tasks` 过滤为当前用户成员文书 | frontend B3；D:635 | T13/T19 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| B-14 | 新审计 action 命名、端点→审计事件映射与 `GET /admin/audit-logs` 新返回 | 映射表见 BE-Q4 §4.6；items `{id, eventType, action, operatorId, operatorName, operatorRole, taskId, taskDocumentId, entityType, entityId, before, after, result, traceId, ip, createdAt}`；`PUT /admin/users/:id/can-export` body `{grant:boolean}`、响应 `{ok, userId, canExport}` | 设计 §3.6/表 A-1 路径已注册，字段补充；RID-G-02 | `RID-G-02`/`RID-G-01` | P2/P3 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| B-15 | P4 教学端点最小集与旧 `teaching/practice` 下线 | 见 BE-Q1(g)；P4 细化时冻结字段/bizCode；旧端点 P4 定 410 或 404（不套用现有 4 个 `GONE_*`） | G-10/B1、Q-A2 | UC-16～UC-18 | P4 | 不入 P2/P3 |

### 3.2 与设计偏离 / 口径变化（BE-Q6 C 表）

| # | 偏离项 | 偏离/新增口径 | 依据 | 影响 UC/RID/BR | 分期 | 设计回写状态 |
|---|---|---|---|---|---|---|
| C-1 | 下载权限收窄（U-10） | 仅账号级导出资格（`users.can_export=1` 或 `users.roles` 含 `creator`）可调用 `POST /tasks/:taskId/exports` 与 `GET /exports/:exportId/download`；admin 无 `creator` 且 `can_export=0` 时拒绝；403 `FORBIDDEN_CANNOT_EXPORT`；成功下载审计 `RESULT_VIEW`；任务成员只读下载不开放；`/auth/me.canExport` 同口径；旧 `/exports` 静态目录下线 | D:418 与 D:444 不一致；U-10；kernel KD-Q1 | UC-14、UC-15；RID-F5 | P3 | **未回写设计正文**（设计 6.8.3 与导出端点口径仍不一致，保留登记，留 P4/T9）；SRS v1.2 / 用例 v1.1 已回写（T8） |
| C-2 | 管理与导出为账号级权限口径 | `assertCanManageTask`/`assertCanCreateTask`：`roles` 含 `creator`/`admin`；`assertCanExport`：`can_export=1` 或 `roles` 含 `creator`；不按 `tasks.created_by` 逐任务校验归属（“非创建者改派 403”按此口径） | KD-Q1 §1.3；D:601/444/635 | RID-F2-15、RID-F4-01、RID-F5 | P2/P3 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| C-3 | 用户注销新语义 | `POST /users/me/deactivate`、`POST /admin/users/:id/deactivate` 仅置 `users.status=0`；不物理删数据、不改 username；管理员不可注销（422 `VALIDATION_ACTION_NOT_ALLOWED`）；审计 `MEMBER_PERMISSION` | B5/G-07；U-11 | RID-G-01；UC-03 | P2/P3 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| C-4 | 任务 `reset` 新语义 | 仅 `DRAFT`/`PENDING_ANNOTATION` 且无 FROZEN/SUBMITTED/裁定/导出数据，否则 409；只删 `task_document_members`/`task_documents` 配置行、不物理删结果表；状态经 `WorkflowPort.resetToDraft` 回 `DRAFT`（不新增 DocEvent）；审计 `MEMBER_PERMISSION/task.reset` | B5/G-07；D:211/635 | RID-F2-11 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| C-5 | `INSERT tasks status='DRAFT'` 为状态写入口显式例外 | 仅 INSERT 例外；其余状态变更仍只经 `WorkflowPort.apply`/`resetToDraft` | B5/G-09 | ADR-04 守卫 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| C-6 | 改派与草稿归属 | 成员硬删除并清理其 DRAFT 个人版本 + 审计；拥有 FROZEN/SUBMITTED 数据成员不可移除/改派（409 `CONFLICT_OWNER_LOCKED`）；兼任 403 `FORBIDDEN_INDEPENDENCE`；目标用户角色不符 422 `VALIDATION_ACTION_NOT_ALLOWED` | B5/G-08；D:603/124 | RID-F2-08；BR-50 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| C-7 | 旧 annotations 读/写路径 410 时点（设计 6.9 顺延） | 写路径（`PUT …/annotations`、`POST …/annotations/submit`）P2 批；读路径（`GET /tasks/:id/annotations`、`/final`、`/review`）由设计 6.9 字面“P2 起 410”调整为 **P3 读路径批**（P1–P2 旧页/结果页仍依赖）；旧 `POST /exports` 与新导出同批（P3） | 设计 D:634 字面 vs ADR-08 分批；BE-Q2；frontend FE-Q1 | UC-06～UC-09、UC-15；前端 T8/T16/T9 | P3 | **未回写设计正文**（设计表 6-7 仍写“旧路径 P2 起 410”，保留登记，留 P4/T9）；SRS v1.2 / 用例 v1.1 已回写 P3 读路径批（T8） |
| C-8 | 410 启用依赖前端清零 | 写路径：T8/T10（标注）、T9/T14（旧命题裁定）、T13（4 个任务级分配）、`POST/DELETE /labels`（T8 移除标注页内嵌写按钮优先，否则顺延 T19 P4）；读/导出：T15（`/exports`）、T16（`/final`）、T8+T9（`/review`）；T18（教学 P4） | B1/B2；BE-Q2；frontend plan §4 | 旧路径过渡 | P2–P4 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| C-9 | 保留路由统一信封时点 | `auth`/`users`/`admin`、`GET /labels`、`GET /tasks/:id/labels`、`/health` 于 **P3** 切 `{code,bizCode,message,data,traceId}`；P1–P2 仍旧 `{code,message,data}`（`/health` 保持 `{code:0,message:'ok',data:{ts}}`）；过渡期双信封，前端以 `code===0` 判成功；未知路由 404/500 自 P2 走 kernel/http | B2/G-06；KD-Q1 | 全接口 | P3 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| C-10 | admin 专属接口 403 码 | `/admin/*` 非管理员与指南写统一 403 `FORBIDDEN_NOT_GUIDE_ADMIN`（表 6-8 唯一 admin 拒绝码，语义扩为“非系统管理员”） | 表 6-8 无独立 admin 码 | RID-G-01 | P3 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| C-11 | `PUT /tasks/:taskId` 与 reason 修改状态约束 | `PUT /tasks/:taskId` 仅 `DRAFT`；`PUT …/reason` 仅 `doc_state='PENDING_ANNOTATION'` 且任务 `DRAFT`/`PENDING_ANNOTATION` | 保护命题/FROZEN 基线（BR-15/BR-24） | UC-03、UC-06 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| C-12 | 旧 `PUT /tasks/:id` 重命名未创建文书语义废止 | 文书标题在数据池 `POST /documents` 定名；如需改名 T13 前再评估 `PATCH /documents/:documentId` | B1/D3 | UC-03 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| C-13 | `TaskAccessPort` 端口补充（kernel 已冻结） | 两方法：`resolveTaskDocumentId(taskId, documentId) → number\|null`、`check(userId, taskDocumentId, action) → AccessDecision`；`AccessDecision` 增 `taskStatus:TaskStatus`（共 9 字段）；不含 `isTaskCreator`；文书不存在约定 `resolveTaskDocumentId → null → 404 NOT_FOUND_TASK_DOCUMENT` | G-11/B2；KD-Q1 §1.3、D-08 | RID-F4-01/07；TC-UC12-07/08 | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| C-14 | `WorkflowPort.resetToDraft` 辅助 | 仅 task 模块内部使用，不新增冻结 DocEvent 枚举；保持 `UPDATE tasks/task_documents` 仅命中 WorkflowPort | B5/G-07 | ADR-04 守卫 grep | P2 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |
| C-15 | 旧 `GET /labels`、`GET /tasks/:id/labels` 保留 | 不 410、不删；数据源改 v1.2 PUBLISHED 类型（`annotation_enabled=1`） | B1；D:212/636 | 旧页面过渡 | P2–P3 | 已核对（T8）：已写入 SRS v1.2 / 用例 v1.1；设计正文未回写 |

### 3.3 KD-Q5 D-01～D-15 登记（设计口径补全/偏差项）

> 来源：`docs/decisions/answers/kernel-domain.md` KD-Q5；速查见 `decided-baseline.md` §7。归属：`kernel` 契约与设计口径的补全/偏差，随 P2/P3 回写进 SRS/用例口径表；`D-14` 为非验收范围（不写进需求文本）。

| 编号 | 事项 | 最终口径（一句话） | 影响 UC/RID | 分期 | 设计回写状态 |
|---|---|---|---|---|---|
| D-01 | `ServiceResult` | 成功 `{ok:true, code:0, bizCode:'OK', message, data, traceId}`；失败 `{ok:false, httpStatus, code(=HTTP), bizCode, message, data:object\|null, traceId}` | 全局接口口径 | P3 | 未回写设计正文；已写入 SRS v1.2 3.1.4 响应信封/错误码（T8） |
| D-02 | `DomainError`/`send` | `DomainError(status, bizCode, data?)` 字段 `status/bizCode/data/message`，`status===httpStatusOf(bizCode)`；`send(res, result, traceId)` 兜底 `DomainError`/普通 `Error`（→500 `INTERNAL_ERROR`，必带 traceId），成功恒 200 | 全局接口口径；`RID-G-01` | P3 | 未回写设计正文；已写入 SRS v1.2 3.1.4 响应信封（T8） |
| D-03 | `traceId` 与上下文 | 32 位小写 hex（`crypto.randomUUID().replace(/-/g,'')`）；响应头 `X-Trace-Id`；入站同头合法则复用；`req.traceId` + `AsyncLocalStorage` 供 `AuditService` 兜底；`AuditEvent.traceId` 可省略、恒写 | `RID-G-02` | P3 | 未回写设计正文；已写入 SRS v1.2 1.3/3.1.4 与 RID-G-07（T8） |
| D-04 | `requestHash` | `sha256(canonicalStringify({operatorId, taskId, documentId, cmd}))`，64 位小写 hex；canonical=对象键递归升序、数组保序、无空白、省略 undefined；`cmd` 整体纳入；**以伪代码 6-1 为准**（附录 B `idempotency_records.request_hash` 注释“operatorId + route + body”不采用） | `RID-G-04` | P3 | 未回写设计正文；已写入 SRS v1.2 3.1.4 幂等行（T8） |
| D-05 | BR-87 角色推导默认算法 | 命题为顶点；`S(src→dst)`=支持、`A`=反对；仅被 S 指向→`CONCLUSION`（=roots）、仅 S 指向他者→`PREMISE`、两者→`SUB_CONCLUSION`、不参与有效 S 路径或仅经 `PENDING_RELABEL`/`PENDING_TIE` 相连→`UNDETERMINED`；A/J/M/I 不改角色（I 只合并节点，A 参与环检测）；`cycles` 取 S/A 有向环；仅 ACTIVE 关系参与 | UC-09/UC-12；BR-87；RID-F4-07 | P3 | 设计 5.4.2/表 6-8 已含 `deriveRoles` 口径（未改）；算法已写入 SRS RID-F3-14 与用例 02 BR-87（T8） |
| D-06 | 空关系豁免后仍校验项 | 须 `declareNoRelation=true` 且 `noRelationReason.trim().length≥10`；有效声明下仍校验 `BR-56.PROP_NODE_COUNT`、`BR-56.REL_NODE_COUNT`、`BR-56.EDGE_MATCH`，跳过 `BR-56.NO_ISOLATED` 与 `BR-87.ROLE_GRAPH`；`BR-56.EMPTY_DECLARATION` 校验声明与理由 | UC-12；BR-56；RID-F4-07 | P3 | 设计表 6-8 `BR-56.EMPTY_DECLARATION` 已含该口径（未改）；已写入 SRS RID-F4-07 与用例 03 BR-56（T8） |
| D-07 | `PermissionService` 7 方法 | 7 方法 `({userId, …, inTx?}) -> Promise<ServiceResult<T>>`，默认返回失败 `ServiceResult`，`inTx:true` 抛 `DomainError`；失败码 `FORBIDDEN_NOT_ANNOTATOR`/`FORBIDDEN_NOT_CREATOR`/`FORBIDDEN_CANNOT_EXPORT`/`FORBIDDEN_NOT_GUIDE_ADMIN`/`FORBIDDEN_NOT_MEMBER`；403 三分支次序 `NOT_MEMBER → NOT_ADJUDICATOR → INDEPENDENCE` | RID-G-01、RID-F4-01、RID-F5-07 | P3 | 未回写设计正文；已写入 SRS 2.7/3.6 与用例 00 §六 15（T8） |
| D-08 | `TaskAccessPort` | 两方法 `resolveTaskDocumentId(taskId, documentId)`、`check(userId, taskDocumentId, action)`；`AccessDecision` 增 `taskStatus`（9 字段）；`AccessAction` 8 值、`AccessReason` 5 值 | RID-F4-01/07；TC-UC12-07/08 | P2/P3 | 未回写设计正文；已写入 SRS 2.7 权限实现口径（T8） |
| D-09 | `createTxKernel` 与 `scopeKey` | `createTxKernel(pool) → {withTransaction(fn), idempotencyStore:{find,save}}`；scope 7 值；scopeKey 映射：`RELATION_ADJUDICATION`/`PROPOSITION_ADJUDICATION`/`RELATION_VERSION_SUBMIT`/`PROPOSITION_FINALIZE`→`taskDocumentId`、`EXPORT`→`taskId`、`GUIDE_PUBLISH`→`guidelineVersionId`、`PRACTICE_PUBLISH`→`practiceId`；`find` 先于状态/版本守卫；`Idempotency-Key` 必填 ≤64 字符（缺失/超长 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`）；同 key 同 hash→200 `replayed:true`（含已裁定），异 hash→409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；失败整体回滚不写记录；草稿/修订/布局不走幂等 | RID-G-04；UC-11/UC-12/UC-14 | P2/P3 | 设计 6.8.3 已含幂等/scope 口径（未改）；已写入 SRS 3.1.4 幂等行（T8） |
| D-10 | 快照归属与 404 口径 | `export_snapshots` 以附录 B DDL 为准，**不新增 `diagram_hash` 列**（`diagramHash` 进 `snapshot_json` 并作 `content_hash` 输入）；`SnapshotSource.frozenBy`；`server/kernel/snapshot` 归 kernel-domain；`NOT_FOUND_UNIQUE_SET`→404（R3 注册表 409 为笔误）；`freeze` 缺唯一集/外键 1452→404 `NOT_FOUND_UNIQUE_SET` | RID-F4-08、RID-F5-02 | P3 | 未回写设计正文（保留偏离登记）；已写入 SRS RID-F4-08（不新增 `diagram_hash` 列、`NOT_FOUND_UNIQUE_SET`→404）（T8） |
| D-11 | `granularity` 模块形态 | CommonJS `server/domain/granularity/index.js` + JSDoc；纯函数、只提示不阻断、不预选；默认权重 `0.4/0.3/0.3`、subWeights `0.4/0.3/0.15/0.15`、`thresholdPercent=10`、`thetaMatch=0.5`、`algorithmVersion='g1'`；`blocking` 恒 `false`；`hintCode` 仅 `HINT_GRANULARITY_DIVERGENCE\|null` | UC-16～UC-18；BR-69～80；D-10（用例 05） | P4 | 覆盖 D-10 旧口径（待 T9） |
| D-12 | `validateType`/`computeKey` | 纯函数导出（`validateType` 校验类型属于指南版本；`computeKey` 生成判重键） | UC-08；RID-F3-11 | P3 | 未回写设计正文；已写入 SRS RID-F3-11 与用例 02 UC-08（T8） |
| D-13 | `server/domain/types.js` 领域契约 | 领域类型/枚举集中定义（CommonJS），前端/后端共享语义 | 全局 | P2 | 未回写设计正文；已写入 SRS 1.3 与用例 00 §六（T8） |
| D-14 | `kernel/files`、`kernel/notify` 本期不实现 | 非验收范围（不写进需求文本；`docs/specs/kernel-domain.md`/`docs/plans/kernel-domain.md` 已标注） | 无（非需求口径） | P2 | 不回写需求；仅本表登记 |
| D-15 | 审计事件与旧路由同批切换 | 审计 9 类事件 + `ACCESS_DENIED`（10 个 `event_type`）、`result` 4 值；旧审计路由（`admin.js` 等）与新列同批切换；`audit_logs` 仅 SELECT/INSERT | `RID-G-02`；`RID-G-07` | P3 | 未回写设计正文；已写入 SRS RID-G-02 与用例 00 §六 17（T8） |

### 3.4 其他已裁决、待回写/待核对项（P2 摘要）

| # | 事项 | 口径 | 落点 | 分期 |
|---|---|---|---|---|
| E-01 | 指南版本默认 v1.2、`guideline_version` 文本快照取实际版本号 | 见 C-04 | `<用例>/01`、`<用例>/05`、`<需求>/_src/01`/`04` | P2/T7（已回写） |
| E-02 | 四阶段/任务 9 态/文书 11 态/15 个 DocEvent | 表 5-1/5-2 逐字；任务态由文书态投影 | `<用例>/00` §四、`<需求>/_src/02`（RID-F2-11） | P2/T7（已回写） |
| E-03 | P2 写批 410（BE-Q2）：4 个任务级分配→`GONE_TASK_LEVEL_ASSIGNMENT`；`PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit`→`GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码）；`POST /tasks/:id/adjudicate`→`GONE_USE_PHASED_ADJUDICATION`（`replacementEndpoints` 10 条）；`POST /labels`、`DELETE /labels/:code`→`GONE_LABELS_MANAGED_BY_GUIDE` | 统一 410 形状 `{code:410, bizCode:'GONE_*', message, data:{replacementEndpoints:[…]}, traceId}`；不列入 410：任务 reset、`PUT /tasks/:id`、documents parse/extract-reason、`GET /labels`、`GET /tasks/:id/labels`、`POST /tasks` | `<用例>/01`（UC-03/05）、`<用例>/02`（UC-06～UC-09）、`<用例>/03`（UC-11/UC-12/UC-13）、`<需求>/_src/02`/`03` | P2/T7（已回写；P3 读与导出批见 §3.2 C-7） |
| E-04 | 账号级权限口径（D-07） | 见 §3.2 C-2 | `<用例>/05`（8.2 默认口径）、`<需求>/_src/01` 2.7 | P2 注记 / P3 完整回写（T8 已回写） |
| E-05 | P3 回写摘要（T8） | 权限矩阵 6 角色 × 18 UC 统一（SRS 2.7 与用例 07 §2.7 逐格一致；UC-02 教师/学生 ○、UC-11/12 标注人员 ○ 仅裁定完成后只读查看、UC-03.1 任务创建者 ●）；导出与下载按 U-10（`can_export=1` 或 `roles` 含 `creator`、403 `FORBIDDEN_CANNOT_EXPORT`、`RESULT_VIEW` 审计、`GET /exports/:exportId/download`、旧 `/exports` 下线、`PUT /admin/users/:id/can-export`）；空关系显式豁免与 6 个 check id、`PENDING_REMAP` 不阻断；快照同事务冻结、不新增 `diagram_hash` 列、`manifest_json.snapshot_ids[]`；字符索引 UTF-16 码元闭开区间；审计 9 类 + `ACCESS_DENIED`（10 个 `event_type`）与 `result` 4 值；`traceId`/`requestHash`/404·422/保留路由 P3 信封/`admin` 403；`SM-C` 归并；P3 读与导出批 410；403 次序 `NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR`（lead 2026-12-31 裁决，见 `tests/GAPS.md` GAP-016③） | `<需求>/_src/01`（2.7）、`02`（3.1.3/3.1.4、RID-F1-01/F1-09/F2-01/F2-15/F3-11/F3-14/F3-15）、`03`（RID-F4-01/07/08/10/12/13/14、RID-F5-01/02/05/06/07/08）、`04`（3.4/3.5、RID-G-01/02/04/07、附录 B.2、C.1 Q-05、C.2 D-01）；`<用例>/00` §六、`01`（UC-01/UC-03）、`02`（BR-24/39/87）、`03`（UC-11/12/13/14/15、BR-56/81/82/84）、`05`（Q-01/Q-05/D-01/D-05）、`07` §2.7；设计源 `_gen/content_a.py`/`content_b.py` 与重建 docx/pdf | P3/T8（已回写） |

## 4. 三处模块名 / TC 编号对齐偏差清单（T3 输出，交 team-lead）

核对对象：`<需求>/_src/04` 附录 A.2/A.3（`{{RID_MATRIX}}` 自动汇总）↔ `<用例>/06_追溯矩阵.md` §二/§7.1 ↔ 设计表 7-2（`D:695-719`）/表 7-1（`D:666-693`）。

| # | 偏差 | 位置 | 说明与处理建议 |
|---|---|---|---|
| A-1 | 设计表 7-2 模块列含非 6 包名 | 设计 `D:698、D:704、D:705、D:712～719`（`kernel.identity`、`domain.relation`、`domain.diagram`、`domain.proposition`、`kernel.snapshot`、`kernel.audit`、`kernel.tx`） | 设计表 7-2 是“模块 / 子域”两段式；SRS 附录 A 与 06 模块列固定 6 个业务保包名（`guide/task/annotation/adjudication/export/teaching`）。**口径**：需求侧只写 6 包名，设计侧保留子域；不属错误，不在需求侧补 kernel/domain 列（避免新造模块名）。建议 lead 确认按此维持 |
| A-2 | `TC-UC12-*` 双套编号 | SRS RID 表 `RID-F4-07→TC-UC12-01`、`F4-08→TC-UC12-02`、`F4-12→TC-UC12-03`、`F4-13→TC-UC12-04`（`<需求>/_src/03:32-38`）vs 设计表 7-1 `TC-UC12-01`～`TC-UC12-17`（26 行，含 04a/b/c、05a/b、07a/b、10a/b、14a/b） | 编号空间重叠但语义不同（SRS 为 RID 级验收，设计为单场景 TC）。**处理**：06 §二按 SRS/设计共有编号引用（`TC-UC12-02/03/06/13/14` 等），并在 §7.1 说明“设计表 7-1 为一 TC 一场景；SRS RID 表的 TC 为 RID 级验收，同名编号以设计表 7-1 场景为准”；**不新造编号**；q-verify 落测试文件时以设计表 7-1 场景行 TS 落地（qa 维护 `tests/GAPS.md`） |
| A-3 | `TC-UC11-10`/`TC-UC14-12`/`TC-UC14-13` 仅在设计表 7-1 | 设计 `D:691-693` | SRS `RID-F4-05/06` 用 `TC-UC11-04/05`、`RID-F5-01/02` 用 `TC-UC14-01/02`；设计多出 3 条跨 RID 场景 TC。**处理**：06 §二同时引用两套（RID 级 + 场景级），03（UC-11/UC-14 验收标准）不改编号；不新造 TC |
| A-4 | 设计表 7-2 引用的 `TC-UC08-01`、`TC-UC09-01`、`TC-UC06-05` 标注“见用例文档验收标准” | 设计 `D:713-715` | 三者均已在 SRS RID 表定义（`RID-F3-05→TC-UC06-05`、`RID-F3-09→TC-UC08-01`、`RID-F3-12→TC-UC09-01`），**无断链**；06 §二按此引用 |
| A-5 | 设计表 7-2 未覆盖 F1/F2/F6 全部 RID | 设计 `D:696` 题注（F4 全部 + 部分 F3/F5/G） | 属设计声明范围，不是缺口；F1/F2/F6 由 SRS A.3 + 06 §二承接 |
| A-6 | `06` §一“模块列”原无枚举约束 | `<用例>/06:9-14`（§一 规则 1） | T2 已补模块列枚举 `{guide, task, annotation, adjudication, export, teaching}`、多承接用 ` / ` 分隔、无承接用例的转设计条目按最近业务包归档（§二 #10→`annotation`、#20→`adjudication`）并保留覆盖列说明 |
| A-7 | 答辩示例方法名与设计注册名不一致 | `<用例>/06` §六（`validateNoOverlap()`、`adjudicateSingleVersion()`）、§7.3（`freezeSnapshot()`、`publishVersion()`、`submitExpertDecision()`）、`<需求>/_src/04` A.5（`validateNoOverlap()`、`renderSingleVersion()`、`freezeSnapshot()`、`publishVersion()`、`submitExpertDecision()`）vs 设计注册名（`D:330` `GuideService.publish…`、`D:348-357` `OverlapPolicy`/`PropositionSet.checkCandidate`/`assertValidForLock`、`D:652/705` `SnapshotService.freeze`、`D:699` `getRelationWorkspace（columns、singleVersionFlag）`） | 5 个示例方法名均**未在设计注册表出现**（`D` 全文 0 命中），与评分要求“图中的方法名和参数应与接口定义一致”存在落差。**处理（不擅自改内容）**：04 A.5 已补注“示例性写法，正式实现以设计注册表方法名为准”；06 示例表 T2 未改（非 T3 范围，避免越权改答辩口径）；**交 lead 裁决**是否在后续批次把示例方法名统一替换为设计注册名（或删除“代码/方法名”列只留模块与 TC） |

**结论**：模块名在需求侧统一 6 包名，SRS A.2/A.3 与 06 §7.1 一致（0 处不一致需改）；TC 引用 0 断链（A.3 全部 TC 均可在 06 §二/§7.1 或设计表 7-1/7-2 找到来源）；A-1/A-2/A-3 为“设计侧子域/场景 TC”表述差异，**已登记不改编号**，待 lead 确认。

## 5. 更新记录

| 日期 | 版本 | 变更 | 执行 |
|---|---|---|---|
| 2026-12-31 | v1（T1 落盘） | 新建本文件：附录 C 23 行映射（含裁决状态/依据/回写状态）、表外登记 4 项、设计偏离/补充登记（BE-Q6 B 表 15 项、C 表 15 项、KD-Q5 D-01～D-15、P2 摘要 4 项）、三处对齐偏差清单 6 项 | docs-acceptance |
| 2026-12-31 | v1.1（T7 回写后刷新） | 按 T7 回写结果更新回写状态（C-04、C-06～C-09、C-12 → 已回写至 用例 v1.1 / SRS v1.2）并刷新目标行号（`<用例>/00～03`、`<需求>/_src/01～04` 回写后行号，63 处引用已复核在范围内）；新增 §5.1 逐行核对；B-10 补记“设计表 6-4b 未列 `PropositionAdjudicationResultVO`”，见 `round7-recheck.md` R-05；并记 `make_srs.py` `load_maps` 只取 `#1～#34` 作 R-xx 来源（修正 06 §三/§四行溢出到 A.3 的 R-xx 列；A.3 中 F3-07/08/17、F6 全部、G 全部共 31 行 R-xx 呈“—”，属正确口径） | docs-acceptance |
| 2026-12-31 | v1.2（T8 回写后刷新） | 按 P3/T8 回写结果更新：C-10、C-11、C-13～C-21、C-23 → 已回写至 用例 v1.1 / SRS v1.2（P3/T8），已回写 21 / 待回写 2（C-05、C-22，P4/T9）；§3 设计回写状态列改为实际结论（B-01/B-10 已回写设计 v1.1；B-02～B-14 已核对写入 SRS/用例、设计正文未回写；C-1、C-7 与 D 表偏离项保留登记未回写设计正文）；§3 引言列出 T8 实际回写设计正文的 5 项；B-10 销项（表 6-4b 已补 `PropositionAdjudicationResultVO`） | docs-acceptance |

### 5.1 回写状态逐行核对（23 行）

| 回写状态 | 行 | 数量 |
|---|---|---|
| 已回写至 SRS v1.2（T6，G-07） | C-01、C-02、C-03 | 3 |
| 已回写至 用例 v1.1 / SRS v1.2（P2/T7） | C-04、C-06、C-07、C-08、C-09、C-12 | 6 |
| 已回写至 用例 v1.1 / SRS v1.2（P3/T8） | C-10、C-11、C-13、C-14、C-15、C-16、C-17、C-18、C-19、C-20、C-21、C-23 | 12 |
| 待回写（P4/T9） | C-05、C-22 | 2 |
| 合计 | — | 23 |

> T8 已完成（21/23 行回写，设计正文回写 5 项见 §3 引言）；T9（P4）完成后 23/23 清零（“待下一版同步”在映射表归零）。当前不得写成已清零。
