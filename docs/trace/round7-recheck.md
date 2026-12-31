# round7_R5 复核残余项复核登记（N1/N2/N3 + PDF 版面目检）

> 角色：`docs-acceptance`；授权：BL-1/U-12（2026-12-28）；落盘：2026-12-31（P0.5 · T4）。
> 复核对象：`<设计>/_debate/final_doc_text.txt`（`D`，复核时为 1001 行的 00:46 版）与 `<设计>/法律论证标注与教学支持系统_设计文档_第56组_v1.1.pdf`（62 页，T5 由 `_gen/build_design.py` + `_gen/export_pdf.py` 重建）。
> **行号说明（2026-12-31，P4/T9）**：设计正文在 T8/T9 回写并重建设计 v1.1 docx/pdf 后，`D` 已由 `_gen/export_text.py` 重新镜像为 **1003 行**版；本文中的 `D:行号` 已按新版统一平移（原 1–476 行 +1、477 行起 +2），复核结论与对应内容未变。
> 来源：（1）`<设计>/_debate/round7_R5_复核.md` §3 的 3 条新矛盾（N1、N2、N3）与 §2 的 P2-01～P2-08 残余；（2）`docs/specs/docs-acceptance.md` §2.2 的 00:40 快审待复核项。
> 纪律：本登记**只读** `D` 与 PDF、只在本文件写结论；**不改设计正文**（第 60 码/表 6-8/附录 C 回写状态的同步留 T8/T9，已授权）；结论只用“已修复/未修复/部分”，不把“计划修改”写成已通过。
> 行号记法：`D:<行>`。

## 1. N1 审计 result 映射（401/403→`ACCESS_DENIED`/`DENIED`；409 `CONFLICT_PENDING_ITEMS`→`REJECTED`；其他 409→`DENIED`；422/500→`FAILED`）

**结论：已修复。** 三方（伪代码 6-1、I-10、§6.8.2）与验证场景（表 7-1）现已互认。

| 核对点 | 结论 | 证据（D 行号） | 说明 |
|---|---|---|---|
| 403 权限预检写审计 | 已修复 | `D:526`（函数入口）、`D:527`（`resolvedTaskDocumentId` 初值）、`D:529-530`（预检移入 `try`，注释“失败同样写 ACCESS_DENIED 审计”）、`D:587-595`（catch 分支） | 预检 403 抛 `DomainError` 后进入 catch，按 401/403→`ACCESS_DENIED` 写独立连接审计（round7 所指“预检在 try 外、不写审计”已消除） |
| catch 结果分流 | 已修复 | `D:591`（`eventType = (401\|\|403) ? 'ACCESS_DENIED' : 'RELATION_ADJUDICATION'`）、`D:592-594`（`>=500→FAILED`；`422→FAILED`；`409 && CONFLICT_PENDING_ITEMS→REJECTED`；其余→`DENIED`）、`D:595`（`recordDeniedOutsideTx(pool, {… taskDocumentId: resolvedTaskDocumentId, result, after:{bizCode}})`） | 与 00:40 快审要求逐条一致；`taskDocumentId` 在 `D:534` 锁定行后赋值，事务外拒绝时可能为 `null`（见 R-06） |
| 与 I-10 语义一致 | 已修复 | `D:435`（I-10 `result` 语义：SUCCESS/REJECTED(409 待清零)/FAILED(422/500)/DENIED(401/403/状态/版本/幂等异内容)） | 与 `D:591-594` 一致 |
| 与 §6.8.2 一致 | 已修复 | `D:607-608`（审计 9 类+ACCESS_DENIED；事件类型与 result 分流说明） | 与代码 6-1 一致 |
| 与表 7-1 断言一致 | 已修复 | `D:673、673`（04a/04c 422→`audit_logs(FAILED)`）、`D:678`（06 409 待清零→`REJECTED`）、`D:679、679`（07a/08 403→`ACCESS_DENIED, DENIED`）、`D:685、689、690`（11/16/17 422→`FAILED`）、`D:688、687`（14a/14b 状态/版本 409→`DENIED`）、`D:690`（15 已裁定后 409→`DENIED`） | 与 catch 分流一一对应；`D:649`（S5）亦写明守卫拒绝写 `DENIED` |

## 2. N2 表 6-8 与“bizCode 总表”

**结论：已修复。** 表 6-8 已存在且引用闭合。

| 核对点 | 结论 | 证据（D 行号） | 说明 |
|---|---|---|---|
| 表 6-8 定义 | 已修复 | `D:499-508`（表 6-8 标题 + 6 个 check id：`BR-56.PROP_NODE_COUNT`、`REL_NODE_COUNT`、`EDGE_MATCH`、`NO_ISOLATED`、`EMPTY_DECLARATION`、`BR-87.ROLE_GRAPH`；`DiagramCheckReport` 字段；`bizCode` 判定优先级；按 HTTP 分组的核心 bizCode 总表） | 与 round7 请求的“五谓词 + DiagramCheckReport + bizCode 总表”一致（谓词实际 6 个 check id，含 `EMPTY_DECLARATION`） |
| 引用处闭合 | 已修复 | `D:373`（表 5-4“谓词（表 6-8）”）、`D:403`（6.1 “核心错误码总表与图示一致性校验见表 6-8”）、`D:472`（表 6-4b `DiagramCheckReport` 行“见 6.6 表 6-8”）、`D:975`（C-11）、`D:987`（C-23） | 5 处引用均可解析到 `D:499` |
| 设计表 6-8 缺第 60 码 | 未修复（**已授权待回写，T8**） | `D:499-508` 的 bizCode 总表按 HTTP 分组列出 401×3/403×7/404×5/409×17/410×4/422×22/500×1，**未含 `GONE_USE_VERSIONED_ANNOTATION_API`** | 第 60 码已由 kernel 落地（`server/kernel/http/errors.js:50`，见 `tests/GAPS.md` GAP-002）；设计表 6-8 回写经 `_gen/content_*.py` 与 `build_design.py` 重建，**留 T8/T9**（2026-12-28 第 3 版授权），本阶段不手改设计正文 |

## 3. N3 枚举/字段/方法名

**结论：已修复（1 项残留：`PropositionAdjudicationResultVO` 未入表 6-4b，见 R-05）。**

| # | 核对点 | 结论 | 证据（D 行号） | 说明 |
|---|---|---|---|---|
| R-01 | `AdjudicationItemInput.action` 补 `EXPERT_RESOLVED` | 已修复 | `D:465`（action 含 `EXPERT_REF`、`EXPERT_RESOLVED`）；`D:911`（`adjudication_items.action` ENUM 同 9 值）；`D:684`（TC-UC12-10b ⑤） | DTO 与 DDL、TC 三方一致 |
| R-02 | `ValidationIssue` 字段对齐 TC-11/16 | 已修复 | `D:471`（`ValidationIssue={bizCode; path?; targetKey?; detail?; itemKey?; field?; minLength?; actualLength?}`）；`D:685`（TC-11 `data.issues[{itemKey, field:'reason', minLength:10, actualLength:2}]`）、`D:691`（TC-16 `{itemKey, action:'AUTO_PASS', reason:'must be empty'}`）；`D:692`（TC-17 各子例） | 扩展字段已在表 6-4b 定义，TC 断言不再悬空（BE-Q3 接受口径；`tests/GAPS.md` GAP-003 记 PENDING-CONTRACT） |
| R-03 | `DocumentService.import` → `importDocument` | 已修复 | `D:327`（表 5-3 `DocumentService.importDocument/correctReason`）、`D:450`（表 6-3 `importDocument`）；全文 `DocumentService.import\b` 0 命中 | 表 5-3 与 6-3 逐字一致 |
| R-04 | `AnnotationService.saveRelationDraft` 注册 | 已修复 | `D:449`（表 6-3 方法清单含 `saveRelationDraft`）；`D:715`、`D:718`（表 7-2 引用） | 表 7-2 引用已可解析 |
| R-05 | 6-4b 未定义返回/值类型 | **部分** | 已补：`D:476`（`AnnotationDiagramVO`、`WorkbenchDiagramVO`、`SnapshotSource`、`RelationVersionSubmitVO`、`ExpertReferralVO`、`ReopenResultVO`、`DocumentDTO`、`GuidelineVersionDTO`、`ExportListVO`、`ExportDownloadVO`、`RelationGraph`、`EndpointRef`、`DiagramLayoutDTO`）；**仍缺**：`PropositionAdjudicationResultVO` 在 `D:442`（I-3 返回类型）与 `D:693`（TC-UC11-10 data）被引用，但表 6-4b（`D:463-476`）未列 | BE-Q3 已冻结其 15 字段（`ok, taskId, taskDocumentId, adjudicationId, uniquePropositionSetId, revisionNo, propositionCount, mappingCount, mappingPendingCount, docStatus, taskStatus, docVersion, replayed, adjudicatedAt`），已在 `appendix-c-mapping.md` B-10 登记；**设计正文回写留 T8**（不本阶段手改） |
| R-06 | `DiagramLayoutRepo` 归属重复 | 已修复 | `D:488`（仅 annotation 族）；`D:489`（`GuidelineRepo / ExportRepo`，无 `DiagramLayoutRepo`） | 00:40 快审的 D:489 重复已消除 |
| R-07 | 图 7-1 消息 9 `cmdInline` | 已修复 | `_gen/design_figs.py` 中 `cmdInline` 0 命中（`D` 正文亦 0 命中）；图 7-1 PNG 已随设计 v1.1 重建 | 图内参数名与 `D:526`（`cmd`）一致 |
| R-08 | `TC-UC11-10` `baseVersion` 二选一未定 | 已修复 | `D:693`（“K20，baseVersion:1；草稿规则同 UC-12：首次保存草稿 baseVersion:0，提交要求已有草稿”） | 已定为“有草稿 baseVersion=1” |
| R-09 | DDL 双分号 `;;` | 已修复 | 全文 `;{2,}` 0 命中（原 `granularity_comparisons` 行现为 `D:952-954`，语句以单 `;` 结束） | — |
| R-10 | `D:498` 与 `D:755` 旧两段式文案 | 已修复 | `D:498`（“附录 B 为单段全量可执行脚本（28 张表按外键依赖自动拓扑排序，顺序执行即可，无需分段）”）、`D:755`（8.4 结论段） | 与 `D:754`（附录 B 标题）及实跑一致 |
| R-11 | 表 1-1 补 `D-13`/`D-14` | 已修复 | `D:103`（`TBD-02 / D-11～D-14` 一行给全四值定义） | 附录 C-15/C-22 依据可解析 |

## 4. PDF 版式目检（第 41、53 页）

**结论：两处已修复（非空白页、有正文内容）。** 用 `pdftotext -f/-l` 按页提取文本核验（`法律论证标注与教学支持系统_设计文档_第56组_v1.1.pdf`，62 页）。

| 页 | 00:40 快审问题 | 现版（v1.1，62 页）目检 | 结论 |
|---|---|---|---|
| 第 41 页 | 整页空白（仅页眉页脚） | 有正文：§7.1 协作步骤 S2～S3（`PermissionService.assertCanAdjudicate`、`Idempotency-Key 422 VALIDATION_IDEMPOTENCY_KEY_REQUIRED`、`TaskDocumentQueryPort.lockTaskDocument`、`findByRound … 409 CONFLICT_DRAFT_NOT_FOUND`） | 已修复 |
| 第 53 页 | 仅 `B.1` 标题后转横向页 | 有正文：附录 A 表 A-1（`users`/`guideline_versions` 行，含 `can_export`、`PUT /admin/users/:id/can-export` 说明） | 已修复 |
| 相邻页抽查 | — | 第 40 页：§6.9 表 6-7（旧接口与迁移）；第 42 页：§7.1 S9～S10（`DiagramCheckReport`、`buildFinalSnapshotSource`、`SnapshotService.freeze`）；第 52 页：附录 D 结论段；第 54 页：`B.1 全量 DDL（28 张表）` + `CREATE TABLE users` | 连续、无空白页、无半页残表 |

> 限制说明：本角色只做**文本层**目检（页内容非空、章节连续、表头与首个 DDL 同页）；图文重叠/视觉留白等需渲染图核对，本阶段未做图像级检查（工具仅用 `pdftotext`，未做逐页截图比对）。

## 5. 结论与待跟踪

1. **N1 已修复、N2 已修复（第 60 码缺项属已授权待回写，T8）、N3 已修复（R-05 残 1 项）**；PDF 第 41、53 页版式问题在 v1.1 重建后已修复。
2. 待跟踪残项（不改设计正文，登记交 T8/T9）：
   - **X-1** `PropositionAdjudicationResultVO` 入表 6-4b（BE-Q3 已冻结字段；`appendix-c-mapping.md` B-10）。
   - **X-2** 表 6-8 增第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`（`appendix-c-mapping.md` B-01）。
   - **X-3** `taskDocumentId` 在预检 403 时可能为 `null`（`D:527`、`D:534`、`D:595`）：建议设计在预检前解析或注明“事务外拒绝 `taskDocumentId:null`”，属实现层细节，登记不阻塞。
   - **X-4** `D:403` 仍写“唯一映射由 `kernel/http/errors.js` 维护”，第 60 码回写后需同步该表述是否仍准确（`kernel/http/errors.js` 已含 60 码，表述成立）。
3. **未覆盖检查**（如实记录）：未做图像级渲染目检；未复核 round6 的 22+16 项 DDL 实跑记录（属 db/kernel 证据，只读未重跑）；未重跑 `_gen/_ddl_fixture_test.py`（本角色不执行数据库/构建）。

## 6. 更新记录

| 日期 | 变更 | 依据 |
|---|---|---|
| 2026-12-31 | 新建本文件：N1/N2/N3 逐条复核（R-01～R-11）、PDF 第 41/53 页目检、残项 X-1～X-4 与未覆盖检查 | BL-1/U-12；`round7_R5_复核.md` §3；`D`（1001 行）；设计 v1.1 PDF（62 页） |
