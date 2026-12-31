# 已裁决口径与术语速查（Decided Baseline）

> 维护者：docs-acceptance（唯一维护）；首次落盘：2026-12-28；状态：截至 2026-12-28 的最终值与索引（配套第 3 版 `docs/specs/docs-acceptance.md` / `docs/plans/docs-acceptance.md`）。
> 修订记录（2026-12-28，第 3 版）：按用户追加两项决策（2026-12-28）更新——① **允许回写设计正文**：撤掉“不改设计正文 / 仅登记待回写偏离 / 另行裁决”，`GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码）可写入设计表 6-8、附录 C 回写状态与相关偏离条目，设计源（`_gen/content_a.py`/`content_b.py` 等）与重建设计 docx/pdf 按既有脚本执行；② **预先授权**：T5 及之后所有基线文档与构建脚本修改（`_src/*`、`<用例>/*`、`<基线>` 下设计/需求/用例源与三套构建脚本、`docs/setup.md`、`README.md`、旧 `requirements-by-phase.md` 历史标注）不再逐项申请；同步修订 U-04、U-11、U-12、BL-1、§2、§5、§6、§8。
> 依据：用户已接受的全部建议默认口径（`docs/OPEN-QUESTIONS.md` §0 的 U-01～U-12、BL-1～BL-5、Q-A1～Q-A7；2026-12-28）与跨智能体答复 `docs/decisions/answers/*.md`（backend BE-Q1～BE-Q6、kernel KD-Q1～KD-Q5、db DB-Q1～DB-Q5、frontend FE-Q1～FE-Q5、qa QA-Q1～QA-Q5、docs DOC-Q1～DOC-Q6）。
> 定位（DOC-Q6）：只放**最终值与索引**，不复制 answers 的长解释；问答过程与依据以 `docs/decisions/answers/*.md` 为准。本文件未列出的临时口径以 `docs/OPEN-QUESTIONS.md` 的“建议默认口径”为参考，不得写成已裁决；`docs/OPEN-QUESTIONS.md` 为本地未入库汇总，不作为引用依据。
> 路径缩写：`<基线>` = `docs/requirements/requirements-from-past-group-homework-and-class-sumarries`；`<设计>` = `<基线>/设计文档`；`<用例>` = `<基线>/用例`；`<需求>` = `<基线>/需求`；`D` = `<设计>/_debate/final_doc_text.txt`。
> 变更规则：任何口径变更由 team-lead 裁决后，由 docs-acceptance 更新本文件并登记 §8、同步对应 answers/spec；其他 agent 的 spec/plan 只引用本文件，不各自维护副本。

## 1. 裁决条目总表（U / BL / Q-A）

| 编号 | 事项 | 最终口径（一句话） | 生效分期 / 回写落点 | 依据索引 |
|---|---|---|---|---|
| U-01（Q-A1） | 指南默认版本 | 统一 **v1.2**，导入时人工选定并记录依据；**TBD-01 关闭**（记“已裁决：v1.2”）；TBD-02 保留为差异度参数依据 | P2：`<需求>/_src/01`（2.5-6）、`04`（Q-01、TBD-01）、`<用例>/05` Q-01 | answers/docs-acceptance DOC-Q2/Q4 |
| U-02（Q-A2） | 10% 差异度 | **按设计实现** `server/domain/granularity/index.js`（CommonJS + JSDoc；纯函数、只提示不阻断、不预选）；默认权重 `0.4/0.3/0.3`、subWeights `0.4/0.3/0.15/0.15`、`thresholdPercent=10`、`thetaMatch=0.5`、`algorithmVersion='g1'`，可配置；`blocking` 恒 `false`；`hintCode` 仅 `HINT_GRANULARITY_DIVERGENCE\|null`；覆盖 D-10“不自动计算” | P4：`<用例>/05` D-10、`<需求>/_src/04`、UC-16～18/BR-69～80 | answers/docs-acceptance DOC-Q2/Q4；kernel KD-Q5 D-11 |
| U-03（Q-A3） | 回写并升版 | 按设计回写四阶段/9 态/11 态/唯一命题集基线/多文书任务等并升版：**用例 v1.1、SRS v1.2** | P2～P4 | answers/docs-acceptance DOC-Q2/Q4 |
| U-04（Q-A4） | SRS 实体与构建入口 | SRS 唯一基线 `..._v1.1_评审修订.docx`（真源 `<需求>/_src/01～05`），`..._v1.0.docx` 与 `第五十六组_..._v1.0.docx` 归档不改；设计统一 **v1.1**：`_gen/build_design.py` 默认输出改 v1.1、封面/编号统一后重建 docx/pdf；**设计正文允许回写**（2026-12-28 第 3 版） | P1（T5）、T10 | answers/docs-acceptance DOC-Q4；用户追加决策（2026-12-28 第 3 版） |
| U-05（Q-A5） | 权限矩阵 | **UC-02 教师/学生 ○；UC-11/12 标注人员 ○（仅裁定完成后只读查看）；UC-03.1 任务创建者 ●**；其余按建议格表，SRS 2.7 与 `<用例>/07` §2.7 统一为同一 6 角色 × 18 UC 格表；SRS `01:198` 注同步改写、用例 07 同步补说明 | P3（T8） | answers/docs-acceptance DOC-Q4 |
| U-06 | 二级标签 | 统一 **`SM-C`**（`GM-C` 以 `SM-C` 归并，附 C-14）；`GF/GM/SM/GM-M/IS/Non/SF`、`GM-L/I/M/U/O` 不变（12 个要素类型中标注可用 10 个，IS/Non 不可标注）；实现/测试/前端/手册一律 `SM-C` | P3：`<需求>/_src/02`（RID-F1-09）、`<用例>` BR-03/BR-24 补归并修订说明 | answers/docs-acceptance DOC-Q2/Q4；frontend FE-Q5 |
| U-07（Q-A6） | 收尾文档归属 | **用户手册、安装部署文档、过程证据索引归 docs-acceptance**（P4，T11）；demo-defense 只做 PPT/演示脚本（本轮暂停） | P4（T11） | answers/docs-acceptance DOC-Q4 |
| U-08（Q-A7） | 悬空引用 | BR-31“重开授权角色见 8.2”→ `<用例>/05` §8.2 新增 D 条目（拟 D-11；§8.2 现为 D-01～D-10）；BR-39⑥“细则待甲方确认”→ §8.1 新增 Q 条目（拟 Q-07）；编号以回写落盘为准，不新造 RID/BR/UC | P4（T9） | answers/docs-acceptance DOC-Q4；spec G-13 |
| U-09 | U-R3 默认项 | 全部冻结：U-R3-01 每文书恰 1 名裁定人；U-R3-02 需求基线按设计口径改写（`PENDING_REMAP` 不阻断记 warnings、裁定中可修订命题集、空关系显式豁免、关系状态增 `REJECTED`）；U-R3-03 差异度默认参数同 U-02 | P2/P4 回写 | answers/docs-acceptance DOC-Q4 |
| U-10 | 下载权限 | **仅 `can_export=1` 或任务创建者（`roles` 含 `creator`）可下载**；成员只读下载暂不开放；无权限 403 `FORBIDDEN_CANNOT_EXPORT`；成功下载审计 `RESULT_VIEW`；下载走 `GET /exports/:exportId/download`，旧 `/exports` 静态目录下线 | P3（T8） | answers/docs-acceptance DOC-Q4；backend BE-Q6 C |
| U-11 | 未注册 HTTP 契约 | 按 **backend B1 冻结清单（BE-Q1）** 实现；新增第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`（HTTP 410）；**设计正文允许回写**（2026-12-28 第 3 版）：第 60 码可写入设计表 6-8、附录 C 回写状态与相关偏离条目，设计源与重建设计 docx/pdf 按既有脚本执行 | P2/P3 回写 + 映射表偏离登记 + 设计正文回写（T5/T7/T8） | answers/backend BE-Q1/Q2/Q6；用户追加决策（2026-12-28 第 3 版） |
| U-12 | 回写授权（BL-1） | **已授权（2026-12-28）**：可改 `<用例>/06_追溯矩阵.md`，新建 `docs/trace/appendix-c-mapping.md`、`docs/trace/round7-recheck.md`；**T5 及之后所有基线文档与构建脚本修改已预先授权（2026-12-28 第 3 版），不再逐项申请** | T1～T4（P0.5 即可开工）+ T5～T11 | answers/docs-acceptance DOC-Q4；用户追加决策（2026-12-28 第 3 版） |
| BL-1 | 回写授权与落点 | 同上（= U-12，含 2026-12-28 第 3 版 T5 起预先授权） | T1～T4、T5～T11 | spec §6 |
| BL-2 | 回写版本 + 指南版本 | 已确认（= U-03 + U-01） | T7 | spec §6 |
| BL-3 | 权限矩阵 | 已确认（= U-05） | T8 | spec §6 |
| BL-4 | 文档实体与构建入口 | 已确认（= U-04） | T5、T10 | spec §6 |
| BL-5 | 延后项打包 | 已确认（= U-02 + U-07 + U-08） | T9、T11 | spec §6 |

> Q-A1～Q-A7 与 U 的对应：Q-A1=U-01、Q-A2=U-02、Q-A3=U-03、Q-A4=U-04、Q-A5=U-05、Q-A6=U-07、Q-A7=U-08。

## 2. 版本、文件与数据库

| 项 | 最终值 |
|---|---|
| 版本号 | 用例 **v1.1**；SRS **v1.2**；设计 **v1.1**（统一重建，正文允许回写，2026-12-28 第 3 版）；指南 **v1.2** |
| 文档实体 | SRS 唯一基线 `..._v1.1_评审修订.docx`，真源 `<需求>/_src/01～05`（`make_srs.py` 的 `{{RID_MATRIX}}` 自动汇总附录 A.3）；另两份 SRS docx 归档不改；用例真源 `<用例>/00～07`；设计源 `<设计>/_gen/content_a.py`/`content_b.py` 等（`D` 为可检索全文）；`docx/pdf` 只由脚本重建、不手改 |
| 构建脚本 | `<需求>/_build/make_srs.py`→SRS v1.2；`<用例>/_build/make_docx.py`→用例 v1.1；`<设计>/_gen/build_design.py`→设计 v1.1；默认输出名/封面/编号统一到提交件（T5 治理，已预先授权 2026-12-28 第 3 版）；设计正文回写经 `_gen/content_a.py`/`content_b.py` 等设计源与 `build_design.py` 重建 docx/pdf。**T5 已执行（2026-12-31）**：版本常量 `doc_helpers.DOC_VERSION=v1.1`、`make_srs.VERSION=v1.2`/`DOC_NO=SRS-LAAS-56-v1.2`、`make_docx.VERSION=v1.1`；设计 PDF 由新增 `<设计>/_gen/export_pdf.py` 在 Word 中更新目录域后保存 docx 并导出（无 Word 即失败、不伪造）；旧 `..._第56组_v1.0.pdf` 保留为历史件 |
| 目标库 | `argument_annotator_v2`（新建；`utf8mb4` / `utf8mb4_unicode_ci`，显式 COLLATE）；旧库 `argument_annotator` 全程只读保留一阶段，不写入、不删表 |
| 初始化 DDL | `database/schema_v2.sql`（DDL + 唯一一份种子；**默认 27 表**；`granularity_comparisons` 以注释块保留，P4 启用可选缓存时追加 `database/schema_v2_optional_cache.sql` → **28 表**；验收默认断言 27 表，启用后断言 28 表）；不使用 `SET FOREIGN_KEY_CHECKS=0`，不含 `DROP DATABASE` |
| 迁移/预检/对账/回滚 | `database/migrations/run_all.sql`（分段 `01_users.sql`～`10_legacy_tables.sql`，每段可重入）、`00_preflight.sql`、`00_backup.sh`、`verify_migration.sql`（全项 diff=0）、`checks_p2.sql`（P2 对账）、`99_rollback.md`；结论报告 `database/reports/reconciliation.md`；`backup/`、`reports/` 为运行产物不进 git |
| 夹具/约束测试 | `database/fixtures/`（db 唯一 owner）：`00_seed_base.sql`、`a.sql`、`a_prime.sql`、`b.sql`、`c_base.sql`、P3 `c_tc_uc12_*.sql`、`run_constraint_tests.py`；夹具用户 `#8/#11/#12/#21/#99`，明文 `test123456`（仅记 `database/README.md` 与夹具头注释）；`tests/db/` 仅门禁/适配，不维护第二份数据 |
| 种子（`schema_v2.sql` 末段） | admin `id=1`（`username='admin'`、`roles=['admin','creator']`、`teaching_role='teacher'`、`can_export=0`、密码 `123456`）；指南 `id=1`（`version_no='v1.2'`、PUBLISHED）；关系类型 `1–5 = S/A/J/M/I`；要素类型 `1–12`（`12=SM-C`；`5=IS`、`6=Non` 不标注；标注可用 10 行） |
| 测试库 | **`argument_annotator_v2_test`**（`TEST_DB_NAME` 默认值；库名必须 `_test` 结尾，不得等于 `argument_annotator`/`argument_annotator_v2`）；qa/Node 侧 `TEST_DB_HOST/PORT/USER/PASSWORD`，db Python 侧 `MYSQL_*` + `TEST_DB_NAME`；测试库不用 `laas_app` |
| MySQL | **≥ 8.0.16**（CHECK、生成列、复合外键、函数生成唯一键）；本机 P1 实跑：服务端 `26.7.0`（127.0.0.1:3306）、客户端 `mysql Ver 8.4.9`（见 `database/reports/reconciliation.md`；8.0.16/8.4.x 未单独实跑）；`sql_mode` 含 `STRICT_TRANS_TABLES`；`--default-character-set=utf8mb4`；所有表 `ENGINE=InnoDB` |
| 应用账号（P3） | `laas_app`（`'laas_app'@'localhost'` 与 `'laas_app'@'127.0.0.1'` 同口令，占位 `__APP_DB_PASSWORD__`）；`GRANT SELECT, INSERT, UPDATE, DELETE ON argument_annotator_v2.*`，但 `audit_logs`、`export_snapshots`、`exports` 仅 `SELECT, INSERT`（越权应 `1142`）；无 DDL/GRANT/FILE/SUPER，无旧库权限；脚本 `database/grants/app_account_grants.sql`（db 编写、root 执行） |
| `server` 配置 | `server/db.js` 读 `process.env.DB_NAME \|\| 'argument_annotator_v2'`；`DB_HOST/DB_PORT/DB_USER/DB_PASSWORD` 沿用，`charset:'utf8mb4'`、`timezone:'Z'`；P3 起 `DB_USER=laas_app`、`DB_NAME=argument_annotator_v2`；`.env.example` 同步（backend 执行） |
| 旧库/旧脚本 | `database/schema.sql`（12 表）/`database/reset.sql` 不改内容，标“旧库 `argument_annotator` 历史基线，仅迁移对照用，不再用于新装”；`labels_legacy`、`teaching_practices_legacy`、`*_legacy` 不属附录 B 28 表，仅由迁移/归档逻辑在目标库创建；旧 `teaching_practices` 暂更名 legacy |
| P1/P2 切库时序 | **`DB_NAME` 切 `argument_annotator_v2` 不得先于 backend P2 路由切换**（v2 不保留旧 `tasks/labels/task_assignees/audit_logs` 旧列结构）；P1 期间 `server` 仍连旧库 `argument_annotator`（旧页面可运行），v2 仅用于新模块与 qa 测试库；切换窗口由 team-lead 统一排期（与 `database/migrations/checks_p2.sql` 同里程碑联合验证）；文档不得把 P1 写成“已切 v2/新库已上线” |
| P1 文档口径（setup/README） | 以 db P1 交付说明为准（DOC-Q3）：不按草案路径预写；登录一律“初始账号密码登录、首次登录改密”，不写“免密/任意密码”；旧需求基线 README 标“历史参考”。**T6 已按此改写 `docs/setup.md`/`README.md` 并补 `requirements-by-phase.md` 文首历史行（2026-12-31）** |

## 3. 流程、状态与领域口径

| 项 | 最终值 |
|---|---|
| 四阶段 | 命题标注 → 命题裁定 → 关系标注 → 关系裁定；两阶段/8 态表述废弃 |
| 任务 9 态（`tasks.status`，投影缓存） | `DRAFT`、`PENDING_ANNOTATION`、`ANNOTATING`、`PENDING_PROPOSITION_ADJUDICATION`、`RELATION_ANNOTATING`、`PENDING_RELATION_ADJUDICATION`、`ADJUDICATED`、`EXPORTED`、`TERMINATED`；按阶段序取未终止文书中最落后阶段；`DRAFT` 仅在 E01 前存在 |
| 文书 11 态（`task_documents.doc_state`，唯一事实源） | `PENDING_ANNOTATION`、`PROPOSITION_ANNOTATING`、`PENDING_PROPOSITION_ADJUDICATION`、`PROPOSITION_ADJUDICATING`、`PROP_ADJ_SUSPENDED`、`RELATION_ANNOTATING`、`PENDING_RELATION_ADJUDICATION`、`RELATION_ADJUDICATING`、`ADJUDICATED`、`EXPORTED`、`TERMINATED` |
| DocEvent（15 个，表 5-2 逐字） | E01 `TASK_SUBMITTED`、E02 `PROPOSITION_DRAFT_SAVED`、E03 `PROPOSITION_FINALIZED`、E04 `PROPOSITION_ADJUDICATION_OPENED`、E05 `PROPOSITION_FINALIZE_REOPENED`、E06 `PROPOSITION_FINALIZE_RELOCKED`、E07 `PROPOSITION_ADJUDICATION_SUBMITTED`、E08 `PROPOSITION_SET_REVISED`、E09 `RELATION_ANNOTATION_STARTED`、E10 `RELATION_VERSION_SUBMITTED`、E11 `RELATION_ADJUDICATION_OPENED`、E12 `RELATION_ADJUDICATION_SUBMITTED`、E13 `TASK_EXPORTED`、E14 `TASK_TERMINATED`、E15 `RELATION_DRAFT_SAVED` |
| 状态写入口 | 状态迁移只经 `WorkflowPort.apply(tx, taskDocumentId, event, actor, payload?)` 同事务完成并回写任务投影；`INSERT tasks status='DRAFT'` 为显式例外；任务 reset 走 `WorkflowPort.resetToDraft`（仅 task 模块内部，不新增 DocEvent）；`resetToDraft` 后状态回 `DRAFT` |
| 粒度 | 多文书任务：`tasks` 为容器，文书经 `task_documents`，成员/角色在 `task_document_members`（到文书级），数据池 `documents` 独立；每文书恰 1 名裁定人；无兼任 |
| 唯一命题集基线 | `unique_proposition_sets`（`FORM`，命题裁定提交时形成）；关系端点指 `unique_propositions`；`proposition_mappings.map_status` 含 `MAPPED`/`PENDING_REMAP`（仅 warnings 不阻断）；`relations.status ∈ {ACTIVE, PENDING_RELABEL, PENDING_TIE, REJECTED}`（`PENDING_RELABEL`/`PENDING_TIE` 阻断 409，`REJECTED` 不计阻断）；`expert_referrals.status ∈ {PENDING, SUSPENDED, RESOLVED, WITHDRAWN}`；`annotation_versions.status ∈ {DRAFT, SUBMITTED, FROZEN, SUPERSEDED}`；`adjudications.status ∈ {DRAFT, SUBMITTED, SUSPENDED, SUPERSEDED}` |
| 个人定版重开 | 命题裁定期间可重开：`PROP_ADJ_SUSPENDED`（旧版 SUPERSEDED、新 DRAFT、裁定草稿保留/指纹失效），全部标注人重新 FROZEN 后回 `PENDING_PROPOSITION_ADJUDICATION`；关系裁定阶段迟到版本一律 409 不改状态 |
| 空关系显式豁免 | 须 `declareNoRelation=true` 且 `noRelationReason.trim().length≥10`；有效声明下仍校验 `BR-56.PROP_NODE_COUNT`、`BR-56.REL_NODE_COUNT`、`BR-56.EDGE_MATCH`（空关系下后两项恒真），跳过 `BR-56.NO_ISOLATED` 与 `BR-87.ROLE_GRAPH`；`BR-56.EMPTY_DECLARATION` 校验声明与理由 |
| BR-87 角色推导默认算法 | 命题为顶点；`S(src→dst)`=支持、`A`=反对；仅被 S 指向→`CONCLUSION`（=roots）、仅 S 指向他者→`PREMISE`、两者→`SUB_CONCLUSION`、不参与有效 S 路径或仅经 `PENDING_RELABEL/PENDING_TIE` 相连→`UNDETERMINED`；A/J/M/I 不改角色（I 只合并节点，A 参与环检测）；`cycles` 取 S/A 有向环；仅 ACTIVE 关系参与 |
| 二级标签 | 统一 `SM-C`（`GM-C` 以 `SM-C` 归并）；12 个要素类型：`GF、GM、SM、GM-M、IS、Non、SF、GM-L、GM-I、GM-U、GM-O、SM-C`（1–12 号种子）；标注可用 10 个（除 `IS`/`Non`，`annotation_enabled=0`）；`IS/Non` 不设标注入口；一级 `GF/GM/SM/GM-M/SF/IS/Non`，二级 `GM-L/I/M/U/O` + `SM-C` |
| 10% 差异度 | 见 U-02；`exceeded = D% > thresholdPercent` 时 `hintCode='HINT_GRANULARITY_DIVERGENCE'`；权重归一化、IoU≥θ 保序 DP、标签成本 0/0.5/1；P4 前文档标“规划/未实现”，P4 回写后按已实现口径（只提示不阻断） |
| 字符索引 | UTF-16 码元闭开区间 `[start, end)`，与 JS `source_text.slice(start,end)`、`source_text.length===documents.text_length_utf16` 严格一致；增补平面字符占 2 码元；禁用 `CHAR_LENGTH`/`SUBSTRING`/码点下标/`Array.from` 下标换算 |
| 图示/布局 | 图示一致性 6 个 check id：`BR-56.PROP_NODE_COUNT`、`BR-56.REL_NODE_COUNT`、`BR-56.EDGE_MATCH`、`BR-56.NO_ISOLATED`、`BR-87.ROLE_GRAPH`、`BR-56.EMPTY_DECLARATION`；`DiagramLayoutDTO` 字段按 KD-Q2 §2.2；`AnnotationDiagramVO`（`PUT /tasks/:taskId/documents/:documentId/annotation-diagram`，`layoutVersion` 乐观锁）；缩放 25%–400% |
| 教学/生产隔离 | 两套角色、两套数据（`teaching_*` 独立物理表，P4 落地）；机器只列差异不判对错；教师复评与机器差异双轨；教学导出 CSV/PDF 不进生产导出入口；P4 前标“规划/占位” |
| 差异度/文档口径 | U-R3 默认项全部冻结；未裁决/未实现项文档不得写成已实现；`docx/pdf` 版本与源一致 |

## 4. 权限、下载、安全与审计

| 项 | 最终值 |
|---|---|
| 权限矩阵格表 | UC-02 教师/学生 ○；UC-11/12 标注人员 ○（仅裁定完成后只读查看）；UC-03.1 任务创建者 ●；其余 6 角色 × 18 UC 按建议格表统一（SRS 2.7 与 `<用例>/07` §2.7 逐格一致） |
| 账号级权限 | `assertCanManageTask`/`assertCanCreateTask`：`users.roles` 含 `creator`/`admin`；`assertCanExport`：`users.can_export=1` 或 `roles` 含 `creator`；**不按 `tasks.created_by` 逐任务校验归属**（设计“任务创建者”→ 账号角色 `creator`）；admin 无 `creator` 且 `can_export=0` 时拒绝导出/管理；“非创建者改派 403”按此口径 |
| 下载权限（U-10） | 仅 `can_export=1` 或 `roles` 含 `creator` 可调用 `POST /tasks/:taskId/exports` 与 `GET /exports/:exportId/download`；任务成员只读下载不开放；无权限 403 `FORBIDDEN_CANNOT_EXPORT`；成功下载审计 `RESULT_VIEW`；`/auth/me.canExport = (users.can_export===1 \|\| roles 含 'creator')`；旧 `/exports` 静态目录下线（`GET /exports/*` 走 kernel 404 处理器） |
| 授权导出端点 | `PUT /admin/users/:id/can-export`：body `{grant: boolean}`，响应 `{ok, userId, canExport}`；写 `users.can_export` 并记 `MEMBER_PERMISSION` 审计 |
| admin 专属接口 403 | `/admin/*` 非管理员与指南写统一 403 `FORBIDDEN_NOT_GUIDE_ADMIN`（表 6-8 唯一 admin 拒绝码，语义扩为“非系统管理员”） |
| 权限 7 方法与 403 次序 | `PermissionService` 7 方法 `({userId, ..., inTx?}) -> Promise<ServiceResult<T>>`，默认返回失败 `ServiceResult`，`inTx:true` 抛 `DomainError`；失败码 `FORBIDDEN_NOT_ANNOTATOR`/`FORBIDDEN_NOT_CREATOR`/`FORBIDDEN_CANNOT_EXPORT`/`FORBIDDEN_NOT_GUIDE_ADMIN`/`FORBIDDEN_NOT_MEMBER`；403 三分支次序 `NOT_MEMBER → NOT_ADJUDICATOR → INDEPENDENCE`；`TaskAccessPort` 两方法 `resolveTaskDocumentId(taskId, documentId)`、`check(userId, taskDocumentId, action)`，`AccessDecision` 增 `taskStatus`（共 9 字段），`AccessAction` 8 值、`AccessReason` 5 值 |
| 密码/登录/CORS | 初始账号密码登录、首次登录改密；不写“免密/任意密码”；CORS 名单化；admin 初始 `admin`/`123456`（`can_export=0`，`roles` 含 `admin`、`creator`） |
| 审计事件（设计口径） | **“9 类事件 + ACCESS_DENIED”，共 10 个 `event_type` 枚举值**：`GUIDELINE`、`MEMBER_PERMISSION`、`TASK_TERMINATE`、`PROPOSITION_FINALIZE`、`PROPOSITION_ADJUDICATION`、`RELATION_ADJUDICATION`、`EXPERT_BACKFILL`、`EXPORT`、`RESULT_VIEW`、`ACCESS_DENIED`；三处（SRS/用例/设计）同名同数 |
| 审计 result 映射 | `result ∈ {SUCCESS, FAILED, DENIED, REJECTED}`；401/403→`ACCESS_DENIED` + `DENIED`；409 `CONFLICT_PENDING_ITEMS`→`REJECTED`；其他 409→`DENIED`；422/500→`FAILED`；成功事件同事务写入，拒绝/失败/只读查阅走独立连接；`audit_logs` 只增不改，`event_type` 无默认必填，应用账号仅 `SELECT/INSERT`；旧审计路由与新列同批（P2/P3）；`AuditEvent.traceId` 可省略、恒写 32 hex，`entityType` 必填 |
| 安全口径 | 默认密码策略、CORS 白名单、`/exports` 下线后受控下载；`utils/response.js` 新代码禁用，P3 旧保留路由切统一信封后引用清零删除 |

## 5. 接口、错误码、信封与 410 批次

| 项 | 最终值 |
|---|---|
| 响应信封 | `{code, bizCode, message, data, traceId}`；成功 HTTP 200 + `code:0` + `bizCode:'OK'`；失败 `code`=HTTP；500 `INTERNAL_ERROR` 必带 traceId |
| `ServiceResult` / `DomainError` / `send` | 成功 `{ok:true, code:0, bizCode:'OK', message, data, traceId}`；失败 `{ok:false, httpStatus, code(=HTTP), bizCode, message, data:object\|null, traceId}`；`DomainError(status, bizCode, data?)` 字段 `status/bizCode/data/message`，`status===httpStatusOf(bizCode)` 否则编程错误；`send(res, result, traceId)` 兜底 `DomainError`/普通 `Error`（→500 `INTERNAL_ERROR`，必带 traceId），成功恒 200 |
| `traceId` | 32 位小写 hex（`crypto.randomUUID().replace(/-/g,'')`）；响应头 `X-Trace-Id`；入站同头合法则复用；`req.traceId` + `AsyncLocalStorage` 供 `AuditService` 兜底；`AuditEvent.traceId` 可省略、恒写 32 hex |
| `requestHash` | `sha256(canonicalStringify({operatorId, taskId, documentId, cmd}))`，64 位小写 hex；canonical = 对象键递归升序、数组保序、无空白、省略 undefined；`cmd` 整体纳入（含 `idempotencyKey`）；**以伪代码 6-1 为准**（附录 B `idempotency_records.request_hash` 注释“operatorId + route + body”不采用，差异已裁决）；backend 复用单点 |
| 幂等/事务/scopeKey | `createTxKernel(pool) → {withTransaction(fn), idempotencyStore:{find,save}}`；scope 7 值；scopeKey 映射：`RELATION_ADJUDICATION/PROPOSITION_ADJUDICATION/RELATION_VERSION_SUBMIT/PROPOSITION_FINALIZE→taskDocumentId`、`EXPORT→taskId`、`GUIDE_PUBLISH→guidelineVersionId`、`PRACTICE_PUBLISH→practiceId`；`find` 先于状态/版本守卫；`Idempotency-Key` 必填 ≤64 字符（缺失/超长 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`）；同 key 同 hash→200 `replayed:true`（含已裁定），异 hash→409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；失败整体回滚不写记录；草稿/修订/布局不走幂等；校验次序：认证→权限预检→幂等键→事务/锁→权限复检→幂等 find→状态/版本→阻断→条目/结构→图示→落库/审计 |
| 404/422 | 不新增 404 码；按 id 读取不存在资源（如 `GET /guides/:versionId`、`GET /documents/:documentId`）用 404 复用 `NOT_FOUND_TASK`（`data:{resource,id}`，与 `notFoundHandler` 同口径）；写接口引用目标不存在（document/guideline/element type）用 422 `VALIDATION_TARGET_UNKNOWN`；状态码以表 6-8 为准（`NOT_FOUND_UNIQUE_SET`→404，R3 注册表 409 为笔误；`freeze` 缺唯一集/外键 1452→404 `NOT_FOUND_UNIQUE_SET`）；422 `data` 形状 `{issues: ValidationIssue[]}`；TC-UC12-16 增 `action:'AUTO_PASS'` 与 `reason:'must be empty'` |
| 快照/导出 | `export_snapshots` 以附录 B DDL 为准，**不新增 `diagram_hash` 列**（`diagramHash` 进 `snapshot_json` 并作 `content_hash` 输入）；`SnapshotSource.frozenBy`；`server/kernel/snapshot` 归 kernel-domain；冻结按文书在 UC-12 提交事务内完成，任务导出聚合 `manifest_json.snapshot_ids[]`；任务级导出 `POST/GET /tasks/:taskId/exports`、`GET /exports/:exportId/download`、`GET /tasks/:taskId/documents/:documentId/result`；导出只读快照、不接受 `positions`；`guideline_version` 文本快照取实际版本号；重复导出复用、部分未裁定 409；导出格式 JSON/EXCEL/SVG/PNG/JPG；下载写 `RESULT_VIEW`；`exports` 只增不改不删 |
| 部署改造（P2） | `deactivate`（`POST /users/me/deactivate`、`POST /admin/users/:id/deactivate`）仅置 `users.status=0`、不物理删数据、不改 username；管理员不可注销（422 `VALIDATION_ACTION_NOT_ALLOWED`）；审计 `MEMBER_PERMISSION`；`reset` 仅 `DRAFT`/`PENDING_ANNOTATION` 且无 FROZEN/SUBMITTED/裁定/导出数据（否则 409），只删 `task_document_members`/`task_documents` 配置行、不物理删结果表，审计 `MEMBER_PERMISSION/task.reset`；`PUT /tasks/:taskId` 仅 `DRAFT`；`PUT …/reason` 仅 `doc_state='PENDING_ANNOTATION'` 且任务 `DRAFT/PENDING_ANNOTATION`；成员硬删除并清理其 DRAFT 个人版本，拥有 FROZEN/SUBMITTED 数据成员不可移除/改派（409 `CONFLICT_OWNER_LOCKED`），兼任 403 `FORBIDDEN_INDEPENDENCE`，目标用户角色不符 422 `VALIDATION_ACTION_NOT_ALLOWED` |
| 未注册 HTTP 契约（BE-Q1 冻结清单） | 任务 CRUD/E01/E14/reset（`GET /tasks`、`GET /tasks/:taskId`、`POST /tasks` 不收 sourceText/批量、`PUT /tasks/:taskId`、`POST /tasks/:taskId/submit`、`POST /tasks/:taskId/terminate`、`POST /tasks/:taskId/reset`、`GET /tasks/:taskId/documents/:documentId`）；`PUT /tasks/:taskId/documents/:documentId/members`（body `{annotatorIds, adjudicatorId}`）；guide 只读 GET（`GET /guides`、`GET /guides/:versionId`）与指南写 body；documents（`POST /documents`、`GET /documents`、`GET /documents/:documentId`、`PUT /tasks/:taskId/documents/:documentId/reason`、`POST /documents/parse` 增 `textLengthUtf16`、`POST /documents/extract-reason`）；`PUT /tasks/:taskId/documents/:documentId/annotation-diagram`；`GET /tasks/:taskId/documents/:documentId/review`（保留只读复用，不返回旧 `cutComparison`）；`GET /auth/me` 含 `canExport` 等字段；`GET /tasks`/`GET /my-tasks` 结构 `data:{items: TaskDTO[]}` 含 `taskDocuments[]`；`PropositionAdjudicationResultVO`（BE-Q3）；`GET /admin/audit-logs` 新字段（BE-Q4 §4.6）；P4 教学端点最小集（P4 细化）。逐字段以 `answers/backend-modules.md` BE-Q1～BE-Q4 为准 |
| 旧接口 410 统一形状 | HTTP 410、`{code:410, bizCode:'GONE_*', message, data:{replacementEndpoints:[...]}, traceId}`；`replacementEndpoints` 为 `string[]`，元素 `"METHOD /path"`（模板保留 `:taskId`/`:documentId`）；不进业务写逻辑、不写业务审计；handler 先就绪、按前端页面旧调用清零确认后分批启用（路由装配开关可回退） |
| 410 bizCode（4 个已注册 + 第 60 码） | `GONE_TASK_LEVEL_ASSIGNMENT`、`GONE_USE_VERSIONED_ANNOTATION_API`（**新登记第 60 码**，HTTP 410）、`GONE_USE_PHASED_ADJUDICATION`、`GONE_USE_TASK_EXPORT_API`、`GONE_LABELS_MANAGED_BY_GUIDE` |
| 410 批次（BE-Q2 表为准） | **P2 写批**：① `PUT /tasks/:id/assignees`、`PUT /tasks/:id/adjudicators`、`POST /tasks/bulk-assign`、`POST /tasks/bulk-adjudicators` → `GONE_TASK_LEVEL_ASSIGNMENT`（替换成员接口）；② `PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit` → `GONE_USE_VERSIONED_ANNOTATION_API`；③ `POST /tasks/:id/adjudicate` → `GONE_USE_PHASED_ADJUDICATION`（`replacementEndpoints` 10 条：命题裁定 4 条 = workspace/draft/submit + reopen-personal-finalization；关系裁定 6 条 = workspace/draft/submit + proposition-revisions + diagram + expert-referrals）；④ `POST /labels`、`DELETE /labels/:code` → `GONE_LABELS_MANAGED_BY_GUIDE`（T8 移除标注页内嵌写按钮优先，否则顺延 P4 T19 清零后启用）。**P3 导出与读批**：⑤ `POST /exports` → `GONE_USE_TASK_EXPORT_API`（与后端 T11 新导出端点同批，同批移除 `/exports` 静态目录）；⑥ `GET /tasks/:id/annotations`、`GET /tasks/:id/final`、`GET /tasks/:id/review` → `GONE_USE_VERSIONED_ANNOTATION_API`（**设计 6.9 字面“P2 起 410”顺延为 P3 读路径批**，登记为设计偏离/补充待回写，可回写设计正文 2026-12-28 第 3 版；P1–P2 旧页仍依赖）。**P4**：⑦ `GET/POST /teaching/practice` 定为 410 或 404（不套用现有 4 个 `GONE_*`）。**不列入 410**：`POST /tasks/:id/reset`、`PUT /tasks/:id`（改新语义）、`POST /documents/parse`、`POST /documents/extract-reason`、`GET /labels`、`GET /tasks/:id/labels`、`POST /tasks` |
| `GONE_USE_VERSIONED_ANNOTATION_API` 登记 | 第 60 个 bizCode（`BIZ_CODE_HTTP` 410 组）；**设计表 6-8 原文未含**——先登记为“设计偏离/补充（待回写项）”；**已授权回写设计正文（2026-12-28 第 3 版）**：可写入设计表 6-8、附录 C 回写状态与相关偏离条目，经设计源（`_gen/content_a.py`/`content_b.py` 等）与 `build_design.py` 重建设计 docx/pdf；SRS/用例 P3 回写时同步写入 |
| 保留路由信封时点 | `auth/users/admin`、`GET /labels`、`GET /tasks/:id/labels`、`/health` 在 **P3** 切 `{code,bizCode,message,data,traceId}`；P1–P2 旧 `{code,message,data}`（`/health` 保持 `{code:0,message:'ok',data:{ts}}`；失败 `fail()` 默认 HTTP 200 code 1）；未知路由 404/500 自 P2 走 kernel/http（`notFoundHandler` 复用 `NOT_FOUND_TASK`）；过渡期双信封，前端以 `code===0` 判成功；`/health` P3 起 `{code:0,bizCode:'OK',message:'ok',data:{ts},traceId}` |
| 指南只读过渡 | `GET /labels` 旧四数组形态只读保留；`GET /tasks/:taskId/labels` 返回 `{primary, secondary, locked:true, guidelineVersionId, versionNo}`，数据源为 v1.2 PUBLISHED 类型（`annotation_enabled=1`）；`POST/DELETE /labels` 走 410 |

## 6. 文档治理与归属（DOC-Q1～DOC-Q6）

| 项 | 规则 |
|---|---|
| 谁能改哪些文件 | 实现方（kernel/backend/frontend/db/qa）只改自己的代码、DDL、测试与 `docs/specs/<agent>.md`、`docs/plans/<agent>.md`；**不得直接改** `<需求>/_src/*`、`<需求>/00_SRS决策记录.md`、`<用例>/00～07`、`docs/trace/*`、`docs/setup.md`、`README.md`、`docs/requirements/requirements-by-phase.md`。docs 按授权负责这些文件 + `docs/decisions/*` + P4 手册/部署/证据索引 + 三套构建脚本版本治理。T5 起所有基线文档与构建脚本修改已预先授权（2026-12-28 第 3 版），不再逐项申请；**`<设计>` 正文允许回写**（设计源 `_gen/content_a.py`/`content_b.py` 等与 `build_design.py` 重建设计 docx/pdf），`D` 与 docx/pdf 仍不手改 |
| 实现方交付清单格式 | 每条一行：`变更项 \| 类型（设计已注册 / 设计未注册补充 / 与设计偏离） \| 契约值（bizCode、DTO 字段、方法、路由、状态码、枚举、权限格） \| 依据（D 行号或裁决编号） \| 影响 UC/RID/BR \| 期望回写分期（P1/P2/P3/P4）`；至少覆盖新增/变更 bizCode（含第 60 码）、DTO 字段、新端点（BE-Q1）、旧接口 410 及业务码、`deactivate`/`reset`、`traceId`、`requestHash`、BR-87、404 判定、权限矩阵格表、下载权限、指南 v1.2、`SM-C` |
| 新增/偏离登记 | 设计已注册 → 映射表对应 C 行按分期回写（不算偏离）；设计未注册补充（BE-Q6 B 表、KD-Q5 补充项）→ 映射表“未注册补充”；与设计偏离/口径变化（BE-Q6 C 表、KD-Q5 偏差项、读路径顺延、保留路由 P3 信封、下载/账号级权限等）→ `docs/trace/appendix-c-mapping.md` 文末“设计偏离/补充登记（待回写项）”节，编号沿用 Q/D 或 BL/裁决编号，不新造 RID/BR，回报 team-lead 时单列；**设计正文已允许回写（2026-12-28 第 3 版）**：偏离项与第 60 码、附录 C 回写状态可写入设计表 6-8/附录 C，经设计源与既有脚本重建设计 docx/pdf，不再另行裁决 |
| 未裁决偏差 | 只登记、不改文档、不写成已确认；由 team-lead 决定改实现还是改契约 |
| 节奏 | 实现方按已裁决口径先行，不等 docs；每批交付附清单；docs 在下一工作批次内登记映射表并回报 team-lead（不逐条打断实现）；回写只改授权路径，编号集合不变（100 RID、18 UC、BR-01～BR-87 去 85/86）；docx/pdf 只在内容冻结后由脚本重建 |
| 回写分期（docs 侧） | P0.5：映射表 23/23 + 表外/偏离登记 + 06 回填 + round7 复核；P1：setup/README（新库/新 DDL/测试库/MySQL/切库时序）、G-07 技术栈、版本治理；P2：四阶段/9 态/11 态/唯一命题集/多文书/指南 v1.2 关 TBD-01/P2 写批 410；P3：权限矩阵/下载/硬校验 BR-87/快照导出/`traceId`/`requestHash`/第 60 码/404/422/SM-C/安全（含 P3 读与导出批 410）；P4：10% 差异度/教学/新 Q/D 条目/附录 C 回写映射清零（设计正文附录 C 回写状态同步回写，2026-12-28 第 3 版）/终版重建/手册/部署/证据索引 |
| 06 追溯矩阵与 TC（DOC-Q5/QA-Q5） | TC 编号沿用 `TC-UC{编号}-{两位序号}`（子用例 `TC-UC03.1-01`）；无测试一律标 `待测试落地（TC-…）`/`待测试落地`，不留空、不写手测路径、不写计划性描述；§二 34 行模块列 ∈ `{guide, task, annotation, adjudication, export, teaching}`；§三/§四与 §五 10 项缺口标承接 UC 或缺口去向（`tests/GAPS.md` 条目/登记）；qa 唯一维护 `tests/GAPS.md`（状态词 `OPEN`/`BLOCKED-CREDENTIALS`/`BLOCKED-BACKEND`/`BLOCKED-DB`/`PENDING-CONTRACT`/`CLOSED`）；docs 只读 `tests/`、不改测试文件、不执行测试命令；SRS 附录 A.3 由 `{{RID_MATRIX}}` 自动汇总，docs 只改 `_src/04` 真源并重建；06、设计表 7-2、SRS 附录 A.3 三处一致 |
| 证据纪律（QA-Q5/DOC-Q5） | 只回填有真实执行证据的 TC；`skip`/`todo`/未运行一律在 GAPS 体现，不写成通过；命令未实际执行或凭据缺失时不提供“通过”数字，写“未运行 + GAPS 编号 + 阻塞原因”；版本号、库名、DDL 源以脚本输出原文为准；执行证据含环境（如 `argument_annotator_v2_test`、MySQL 版本）、命令、通过/失败/跳过数、退出码、TC 映射、GAPS 摘要、未覆盖范围 |
| 手测路径与自动检查 | `docs/specs/frontend-dev.md` §6 作为手测路径唯一来源（不另建手测文件），引用写法固定：“步骤见 `docs/specs/frontend-dev.md` §6；执行结果以 qa-verify 报告与前端提交说明为准”；不把“计划手测”写成“已通过”；自动检查（`node --test`、ESLint、`vite build`）同口径，结论只引用实际执行记录 |
| 表外登记（非需求口径，只登记不回写） | 指南管理“仅原型有”（P2 移除标注页内嵌写按钮、P4 T19 新增独立页）；登录页“免密/任意密码”文案与 bcrypt 校验矛盾（现状前端缺陷，T19 修正文案，setup/手册一律写“初始账号密码登录、首登改密”）；教学系统当前占位/演示（P4 实现；70%/30% 正确率文案不进入手册）；`?mock=1` 仅开发/联调开关，不入用户手册/基线 |
| 本文件维护 | docs-acceptance 唯一维护；任何口径变更由 team-lead 裁决后由 docs 更新本文件并广播变更点；未列入项以 `docs/OPEN-QUESTIONS.md` 建议默认口径为参考，不得写成已裁决 |
| 设计正文与回写状态 | **设计正文允许回写（2026-12-28 第 3 版已授权）**：`GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码）可写入设计表 6-8，附录 C“待下一版同步”回写状态与相关偏离条目可同步回写，设计源（`_gen/content_a.py`/`content_b.py` 等）与重建设计 docx/pdf 按既有脚本执行，不再另行裁决；回写状态仍以 `docs/trace/appendix-c-mapping.md` 登记为准（“已回写至 用例 v1.1 / SRS v1.2”），销项以映射表 23/23 为准 |

## 7. 跨智能体关键答复索引（`docs/decisions/answers/*.md`）

| 来源 | 主题 | 关键结论 / 本文件落点 |
|---|---|---|
| backend BE-Q1 | 未注册 HTTP 契约冻结清单（B1 默认清单） | 任务 CRUD/E01/E14、members、guide 只读、documents、annotation-diagram、review、P4 教学、`/auth/me`、`/tasks`/`/my-tasks` → §5“未注册 HTTP 契约” |
| backend BE-Q2 | 旧接口 410 清单与分批 | 14 行逐路径表；写 P2 批 / 读与导出 P3 批 / 教学 P4；第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`；保留路由 P3 信封；不列入 410 路径 → §5“410 批次” |
| backend BE-Q3 | `PropositionAdjudicationResultVO` 字段与 422 `data.issues` | 字段冻结、422 `{issues: ValidationIssue[]}`、TC-UC12-16 增 `action:'AUTO_PASS'`/`reason:'must be empty'` → §5 |
| backend BE-Q4 | 与 kernel 接口确认、`app.js` 装配、旧审计改造 | `TaskAccessPort` 由 task 模块实现；审计写入/读取改新列与 db 同批；端点→审计事件映射（供 qa/文档冻结） → §4、§5 |
| backend BE-Q5 | 与 db 依赖确认 | `DB_NAME` 默认值、`laas_app`、DDL 以 `schema_v2.sql` 为唯一来源 → §2 |
| backend BE-Q6 | 应由 docs 登记的新增/变更契约清单 | A 已注册（按 C-02/04/05/06/07/08/09 回写）；B 未注册补充（入映射表“未注册补充”）；C 偏离/待回写（入文末“设计偏离/补充登记”）→ §6 |
| backend 附 | 全组需对齐的 3 个结论 | 切库不先于 P2 路由切换；410 写 P2/读 P3；账号级权限 `/auth/me.canExport` 同口径；第 60 码待登记 → §2/§4/§5 |
| kernel KD-Q1 | 最终冻结内核契约 | `ServiceResult`/`DomainError`/`send`、`createTxKernel`、`PermissionService` 7 方法、`TaskAccessPort`、`AuditService`、`SnapshotService`；59 码表 + 第 60 码待补 → §5 |
| kernel KD-Q2 | 前端约定 | `charIndex` UTF-16 语义、`DiagramLayoutDTO` 字段、`failedChecks` 6 个 check id 与 422 定位 → §3 |
| kernel KD-Q3 | L1 单测约定与导出符号 | 12 个落位文件、导出符号与断言口径（qa 引用）→ §7 索引 |
| kernel KD-Q4 | db 依赖列确认 | `idempotency_records`、`audit_logs`、`export_snapshots` 与附录 B 逐字一致；`diagram_hash` 加列已否决；`users.can_export` → §2/§5 |
| kernel KD-Q5 | 应由 docs 登记的设计口径补全/新增项 | D-01 `ServiceResult`；D-02 `DomainError`/`send`；D-03 `traceId`/`X-Trace-Id`/上下文兜底；D-04 `requestHash`（伪代码 6-1）；D-05 BR-87 角色推导算法；D-06 空关系豁免后校验项；D-07 `PermissionService` 7 方法签名/失败码；D-08 `TaskAccessPort.resolveTaskDocumentId`/`taskStatus`；D-09 `createTxKernel` 与 scopeKey 映射；D-10 快照归属/`frozenBy`/无 `diagram_hash` 列/`NOT_FOUND_UNIQUE_SET`→404；D-11 `granularity` CommonJS `index.js`；D-12 `validateType`/`computeKey`；D-13 `server/domain/types.js` 领域契约；D-14 `kernel/files`、`kernel/notify` 本期不实现（非验收范围）；D-15 审计事件与旧路由同批切换 → §3/§4/§5 |
| db DB-Q1 | 最终库/文件/测试库与脚本布局 | `argument_annotator_v2`、`schema_v2.sql` 默认 27 表 + 可选缓存 28 表、迁移/夹具/授权/种子/测试库/MySQL≥8.0.16 → §2 |
| db DB-Q2 | qa 测试与 db 夹具/约束测试分工 | `database/fixtures/` db 唯一 owner；`tests/db/` 仅门禁/适配；测试库生命周期分工；期望 errno 清单 → §2/§6 |
| db DB-Q3 | 确认 backend 依赖契约 | `schema_v2.sql` 唯一表结构来源；`server/db.js` 默认库名；P3 `laas_app` 权限；`audit_logs` 新列同批 → §2/§4 |
| db DB-Q4 | 旧标注数据迁移后前端只读展示依赖 | 旧任务 1:1:1 拆表、`reason_text` 不落库由 `slice` 派生、字符索引 UTF-16、`legacy` 识别、旧 final 只读不可续裁 → §2/§3 |
| db DB-Q5 | 确认 kernel 所需列与附录 B 逐字一致 | 无额外自定义列；`users.can_export` 默认 0；`idempotency_records`/`audit_logs` 列与键 → §2/§4 |
| frontend FE-Q5 | 术语/文案/口径交接 | `SM-C`、v1.2、四阶段、多文书、权限与导出入口、导出格式、图示能力与语义、服务器草稿、410 提示、裁定口径、教学占位、前端构建（P4 T20）、`?mock=1` → §3/§4/§6 |
| qa QA-Q5 | 追溯矩阵与缺口回填 | TC 编号保留、`tests/GAPS.md`、06 回填口径、执行证据格式、证据纪律 → §6 |
| docs DOC-Q1～Q6 | 回写流程/术语/依赖/最终值/矩阵/速查清单 | DOC-Q1 流程与归属；DOC-Q2 术语处置与手测引用；DOC-Q3 P1 依赖与旧文件历史标注；DOC-Q4 最终值表（本文件 §1～§5 底稿）；DOC-Q5 06 与证据约定；DOC-Q6 本文件 — → §6/§7 |

## 8. 口径变更记录

| 日期 | 变更项 | 依据 | 影响文件 |
|---|---|---|---|
| 2026-12-28 | 首次落盘：汇总 U-01～U-12、BL-1～BL-5、Q-A1～Q-A7 与跨 agent 最终口径（版本/库/权限/下载/接口/410 批次/文档治理） | 用户接受全部建议默认口径；`docs/decisions/answers/*`；DOC-Q6 | 本文件；`docs/specs/docs-acceptance.md`、`docs/plans/docs-acceptance.md`（第 2 版） |
| 2026-12-28 | 审计事件表述统一为“9 类事件 + ACCESS_DENIED（10 个 `event_type`）” | 设计 6.8.2 / 表 6-8、KD-Q5 D-15、DB-Q5 | 本文件 §4；spec/plan 同步订正 |
| 2026-12-28 | 410 读路径（`GET annotations/final/review`）定为 P3 批；`GONE_USE_VERSIONED_ANNOTATION_API` 登记为第 60 码并标“设计表 6-8 未含、待回写偏离” | BE-Q2、BE-Q6 B/C 表；DOC-Q1（不改设计正文） | 本文件 §5；映射表（待建）偏离登记节 |
| 2026-12-28 | 下载权限收窄为仅 `can_export=1` 或 `roles` 含 `creator`；账号级权限口径（不按 `tasks.created_by`） | U-10、KD-Q1 §1.3、BE-Q6 C 表 | 本文件 §4；P3 回写（T8） |
| 2026-12-28 | P1/P2 切库时序：`DB_NAME` 切 v2 不先于 backend P2 路由切换；P1 连旧库 `argument_annotator` | BE-Q6 附 1、DOC-Q3、DB-Q1/Q3 | 本文件 §2；P1 setup/README（T6） |
| 2026-12-28 | 第 3 版：允许回写设计正文——撤掉“不改设计正文/仅登记待回写偏离/另行裁决”，`GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码）可写入设计表 6-8、附录 C 回写状态与相关偏离条目；设计源（`_gen/content_a.py`/`content_b.py` 等）与重建设计 docx/pdf 按既有脚本执行 | 用户追加决策（2026-12-28 第 3 版） | 本文件 §1/§2/§5/§6；spec/plan 第 3 版；映射表偏离登记节（T1） |
| 2026-12-28 | 第 3 版：T5 及之后所有基线文档与构建脚本修改预先授权（`_src/*`、`<用例>/*`、`<基线>` 下设计/需求/用例源与三套构建脚本、`docs/setup.md`、`README.md`、旧 `requirements-by-phase.md` 历史标注），不再逐项申请 | 用户追加决策（2026-12-28 第 3 版） | 本文件 §1/§6；spec/plan 第 3 版 |
| 2026-12-31 | P0.5（T1～T4）落地：`docs/trace/appendix-c-mapping.md`（附录 C 23 行映射、表外登记 4 项、偏离/补充登记含 BE-Q6 B/C 表、KD-Q5 D-01～D-15、第 60 码、设计偏离、对齐偏差 A-1～A-7）、`docs/trace/round7-recheck.md`、`<用例>/06_追溯矩阵.md` 回填、`<需求>/_src/04` A.1/A.3/A.5 对齐 | BL-1/U-12；spec T1～T4 | 本文件（引用入口）；`docs/trace/*`；`<用例>/06`；`<需求>/_src/04` |
| 2026-12-31 | P2（T7）回写：C-04/C-06/C-07/C-08/C-09/C-12 → 用例 v1.1 / SRS v1.2（四阶段、任务 9 态/文书 11 态、15 个 DocEvent、唯一命题集基线、多文书任务与文书级成员、指南 v1.2 且 TBD-01 关闭、P2 写批 410 注记）；SRS v1.2 与用例 v1.1 docx 重建；映射表 9 行标“已回写”、其余 14 行待 P3/P4；**设计正文（表 6-8 第 60 码、附录 C 回写状态）未回写** | U-01/U-03/U-09、BL-2、BE-Q1/BE-Q2；spec T7 | 本文件（状态不变）；`<用例>/00～03`；`<需求>/_src/01～04`；`docs/trace/appendix-c-mapping.md` §5.1 |
