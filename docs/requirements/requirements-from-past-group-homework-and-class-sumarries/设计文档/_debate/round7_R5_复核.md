# Round 7 · R5 修补复核（快审）

> 对象：新 `_debate/final_doc_text.txt`（980 行，62 页，00:35 重建）、`_debate/round6_ddl_execution.md`（60 行，00:32）、`图/图3-1、5-1、7-1`（00:28）、`_gen/_ddl_check.sql`、`_gen/design_figs.py` 与 PDF。
> 核对：① 附录 B 的 28 张 `CREATE TABLE` 与 `_ddl_check.sql` 逐表归一化比对（**表集合 28/28、顺序完全相同**；差异仅注释清理）；② 读图 7-1（横向整页、18 条消息，独立 PNG 清晰可读）；③ 抽查 6-2/6-3/6-4/6-4b/6-5/6-1/7-0/7-1/7-2 与 DDL；④ 用 fitz 读 62 页 PDF 的文本与页面类型，发现第 41 页全空白、第 53 页仅 B.1 标题（见新矛盾/版式）。
> 记号：`D:行` 指新 `final_doc_text.txt`。

---

## 1. P1-01～P1-08 复核表

| 编号 | 状态 | 证据（新文本行号/章节/表） | 备注（精确剩余差异） |
|---|---|---|---|
| P1-01 | **闭环** | 表 5-2 E11 D:317（首存 baseVersion=0 建草稿；无草稿 submit 409 `CONFLICT_DRAFT_NOT_FOUND`）；表 6-1 D:412-413；I-3 D:428（首次保存 INSERT + 触发 OPENED）；I-4 D:429（前置“已有 DRAFT 草稿”）+ 失败码新增 `CONFLICT_DRAFT_NOT_FOUND`；§7.1 D:622-626；代码 6-1 D:520-521；表 7-0 A′ D:642（#55 DRAFT v1）；TC-02 D:649（已有草稿、baseVersion:1、expectedDocVersion:8，200 后 doc v9） | 方案 B 全链一致；单版本正常动线可执行。附带小口：TC-UC11-10 D:671 写“baseVersion:0/1 按草稿规则”仍未定死（并入 P1-04） |
| P1-02 | **部分闭环** | 已对齐：图 7-1 重绘为 18 步（`design_figs.py:280-337`：消息 5 幂等先于 6 状态/版本守卫；9 端口 `commitUniqueRelationSet`；11 服务调 `check`；13 调端口 `buildFinalSnapshotSource`；16 `apply(SUBMITTED)` 在 17 保存/审计前）；代码 6-1 D:505-528 幂等先于 D:530-543 守卫；D:550-558 端口后由服务调 `check`；D:563-565 `markSubmitted` + `replaceSubmittedItems` + `WorkflowPort.apply`；§7.1 S8-S11 D:629-633 与代码一致；`validateItems(cmd, versions, upsSet)` 已统一 | **新引入的剩余差异**：① 代码 6-1 catch D:571-577 把 `audit_logs` 的 `eventType` 固定为 `RELATION_ADJUDICATION`、`result` 仅 409 待清零取 `REJECTED`、其余一律 `DENIED`，且 403 预检在 `try`（D:516）之外抛错**不写审计**、catch 里 `taskDocumentId: undefined`——与 I-10 D:435 语义、§6.8.2 D:586 及 TC-04a-c/11/16/17（`FAILED`）、TC-07a/07b/08（`ACCESS_DENIED`）冲突（见新矛盾 N1）；② 图消息 9 写 `commitUniqueRelationSet(tx, cmdInline)`（`cmdInline` 非注册参数名）；消息 7 写 `collect(conn,…)` 而代码 D:542 传 `tx`（正文 D:334/D:459 写 `conn`）；③ 端口 ④ `buildFinalSnapshotSource(tx, ctx)` 的 `ctx` 字段表未定义（见 P1-03）。 |
| P1-03 | **部分闭环** | 已补齐：表 6-4b D:463-475（11 行 DTO：AdjudicationItemInput/RelationWorkspaceDTO/PropositionWorkspaceDTO/DraftSaveVO/ResultVO/RevisionResultVO/ValidationReport/DiagramCheckReport/BlockingItem/ExportResultVO/FinalResultDTO/PropositionVersionDTO）；表 6-3 D:449-451 增 `AnnotationService.getPropositionVersion/savePropositionDraft/finalizePropositionVersion/saveAnnotationDiagram`、`DocumentService.*`、`GuideService.*`；6-5 D:481 增 `replaceSubmittedItems`，6-5 D:486/487 增 `DiagramLayoutRepo.upsert`；447/448/449-451 多数失败码为注册表码；`见 R4 注册表` 0 命中 | 精确残余：① D:327 表 5-3 仍写 **`DocumentService.import/correctReason`**，6-3 D:450 是 **`importDocument`**→“表 5-3 与 6 章逐字一致”不成立；② 表 7-2 D:693/696 引 **`AnnotationService.saveRelationDraft`**，表 6-3 D:449 未注册（路线 D:418 只写 `AnnotationService.*`）；③ 6-3 D:441/442/443/445/446 失败列仍是“422 条目/理由/…、403、422 格式/…、404”泛称，未落 `VALIDATION_*`；④ 6-3 返回类型只给 2 个（`PropositionVersionDTO / AnnotationDiagramVO`）对 4 个方法，且 `AnnotationDiagramVO`、`ExportListVO`、`ExportDownloadVO`、`WorkbenchDiagramVO`、`ExpertReferralVO`、`ReopenResultVO`、`RelationVersionSubmitVO`、`GuidelineVersionDTO`、`DocumentDTO`、`SnapshotSource` 均未在 6-4b 定义（标题自称“唯一字段表”）；⑤ D:465 `AdjudicationItemInput.action` 无 **`EXPERT_RESOLVED`**，而 DDL D:889 与 TC-10b D:662 使用；⑥ 6-5 D:487 把 `DiagramLayoutRepo.find/upsert` 又列在 `GuidelineRepo / ExportRepo（guide / export）` 行，与 D:486 归 annotation 重复矛盾。 |
| P1-04 | **部分闭环** | 表 7-1 已拆为 26 行单场景 TC（04a/b/c、05a/b、07a/b、10a/b、14a/b、UC11-10、UC14-12/13）；表 7-0 基线夹具 A/A′/B/C D:639-644；TC-01/06/09/11/12/15/16/17 单一预期码；TC-01 的 `audit_logs(RELATION_ADJUDICATION, DENIED)` 与代码对 409 non-pending 的 `DENIED` 一致；TC-06 的 `REJECTED` 与代码一致 | 残余：① TC-04a/b/c、11、16、17 断言 `audit_logs(FAILED)`，代码 catch D:573 对 422 写 `DENIED`；TC-07a/07b/08 断言 `audit_logs(ACCESS_DENIED, DENIED)`，代码对 403 预检不写审计、事务内 403 记 `RELATION_ADJUDICATION`（同 N1）；② TC-11/16 的 `data.issues[{itemKey, field, minLength, actualLength}]` 与 6-4b D:471 `ValidationIssue{bizCode, path?, targetKey?, detail?}` 不同；③ TC-UC11-10 D:671 “baseVersion:0/1 按草稿规则”二选一未定，且未写“UC-11 提交是否也要求已有草稿”。 |
| P1-05 | **部分闭环** | 核心已闭环：附录 B 单段 28 表，D:753 起，实际表序 = `_ddl_check.sql` 执行序（`users, documents, guideline_versions, tasks, …`），28/28 表结构仅注释差；D:752/704 与记录 D:58 一致“单段拓扑序”；`round6_ddl_execution.md:60` 新增 BR-82 修订后新基线正向写入 PASS（#3→SUPERSEDED、#4、#5 revisions、#702/#721-723/7 endpoints）；记录 22 正向 + 16 项边界测试 | 残余：① D:496 仍是旧两段式说明“附录 B 其余表（users 起 guideline_*→documents→tasks）→ 主文 15 张 → 其余…；主文 15 张完整 DDL 见附录 B 第 1 段”，与单段、无“第 1 段”矛盾；② D:753 B.1 标题“顺序执行：users → guideline_* / documents / tasks → 主文 15 表 → 其余业务表”与真实（交错、自动拓扑）序不符；③ D:932 末尾 `granularity_comparisons` 的 `COMMENT=…';;` 出现**双分号**（`mysql` 批处理可能报 empty query，Python 夹具按语句过滤才未暴露）；④ 实跑环境 MySQL 8.4.9，目标 8.0.16+ 为向下兼容推断（已注明，可接受但别写“8.0.16 实测”）。 |
| P1-06 | **闭环** | 附录 C D:941-965 共 23 行 C-01～C-23：C-18=RID-F4-08、C-19=F4-10、C-20=F4-11、C-21=F4-14、C-22=外部班级/教学 P4 边界、C-14 含原型 GM-C 更正；D:106/D:703/D:940 三处统一“仅登记、需求源文件未回写、未回写前以本表为准”；依据列不再含 `A-xx/R1/R2/R4`；1.4 摘要 D:107-117 同步 | 残余小口：C-11（D:953）与 C-23（D:965）引“表 6-8”不存在（N2）；C-15 依据 `D-13`、C-22 依据 `D-14` 在表 1-1 未定义（只定义了 D-11/D-12）；C-11 行把“专家超时挂起”与 BR-56/87 混在一条旧/新口径中（C-19 已单列），表述串行但不影响事实。 |
| P1-07 | **闭环** | 表 5-1 D:301 增“文书态→任务态唯一映射”全 11→9 映射（含 `PROPOSITION_ANNOTATING→ANNOTATING`、`ADJUDICATED/EXPORTED/TERMINATED`、`DRAFT` 仅 E01 前存在）、两级示例；图 5-1 重绘无裁切/溢出，底栏“任务投影（9 态）+ 投影规则”同步；E14 迁移 PENDING_ANNOTATION→TERMINATED 一致 | 无（残留仅“全部 EXPORTED→EXPORTED”未复述部分导出保持 ADJUDICATED，可由“最落后”规则推出） |
| P1-08 | **闭环** | 代码 6-1 D:508-578 无手动 `tx.rollback()`，`withTransaction` 回调抛错统一回滚；`pool` 在 catch D:573 有声明来源；终态布局写入在 D:559 注释、D:590、D:632 与端口 D:460⑥ 明确（`buildFinalSnapshotSource` 内 `DiagramLayoutRepo.upsert(owner_type='UNIQUE_RELATION_SET')`）；§6.6 D:490 改为“旧列名只可出现在 6.9 历史迁移说明”，全文 `task_documents.status`/`round_no`/`A-0x/P0-0/R4/_debate 正文` 0 命中 | 无（端口 ④ `ctx` 字段未列属 P1-03；`_debate/round6_ddl_execution.md` 仅在附录 B/D 作过程证据，可接受） |

**P1 小结：闭环 4/8（01、06、07、08），部分闭环 4/8（02、03、04、05），未闭环 0/8。** 与组员“8 项全部已做”相比：4 项做透，另 4 项做了主体但留下可由文档自身反证的矛盾（尤以 P1-02 的审计映射与 P1-04 的 TC 期望值联动为硬伤）。

---

## 2. P2-01～P2-08 复核表（合并）

| 编号 | 状态 | 证据与备注 |
|---|---|---|
| P2-01 内部语言 | **已改** | `A-0x/A-1x`、`P0-05`、`R4/R5`、`见 R4 注册表`、`DLL`、`_debate/round5…` 正文 0 命中（仅附录 D 过程索引 968-979 保留，属设计）；残留 `D-13/D-14` 未定义（N3 层面小口）；新增图消息 `cmdInline`（P1-02） |
| P2-02 TBD 定义 | **已改** | 表 1-1 D:102 增 `TBD-02 / D-11 / D-12` 定义；仅 `D-13/D-14`（C-15/C-22 依据）未入表 |
| P2-03 参数名 | **部分** | `loadByUniqueRelationSet(conn, uniqueRelationSetId)` D:434 已统一，`switchActive*` 全名 D:485 已统一；残余：图 7-1 消息 9 `cmdInline`、消息 7 `collect(conn,…)` vs 代码 D:542 `collect(tx,…)`、代码 D:520 `findByRound(tx,…)` vs 表 6-5 D:481 `findByRound(conn,…)`（tx/conn 混用小口） |
| P2-04 版式/图 | **部分** | 图 3-1 外部依赖框无遮挡、图例在（无系统边界线但可接受）；图 5-1 无裁切/溢出；图 7-1 横向整页 18 步清晰；表 6-2/6-4b 可读、DDL 54-59 页横向约 7pt 可读；**新问题**：PDF 第 41 页整页空白（仅页眉页脚）、第 53 页仅 B.1 标题后转横向页（横排节分页造成），62 页含 2 个近空白页，目录页码 52/60/62 已对齐 |
| P2-05 DDL 注释/ADR | **已改** | `relations.dedup_key` 注释改“示例：S\|p1\|p2（见第 6.4 节 I-6）”；DDL 注释中 `A-xx/P0-05/R4/BR 内部号`清为业务语义（与实跑 SQL 仅注释差）；D:222 改“ADR-01～08 均列于本章”与 D:286 实际一致；仅 D:496/D:753 文案旧（P1-05） |
| P2-06 追踪矩阵 | **部分** | 表 7-2 D:676-699 增 F3-05（694）、F3-14/15（695）、`见 R4` 删除；题注改“F3 非核心方法已登记于表 6-3”；残余：`saveRelationDraft`（D:693/696）未在 6-3；`TC-UC08-01/TC-UC09-01/TC-UC06-05` 后注“见用例文档验收标准”可接受（非内部文件）；`DiagramLayoutRepo` 归属重复 |
| P2-07 夹具列 | **已改** | 表 7-0 D:639-644 给 A/A′/B/C 四基线（doc_state/version、草稿、唯一集、关系/布局、脏数据）；表 7-1 每行标基线；小口：基线 A′ 对 04a 的“ghost 图元布局”依赖基线 B 的草稿布局种子，正文已写“可种子”，可接受 |
| P2-08 交付口吻 | **已改** | 附录 D 末段 D:981 改为陈述句且 `DLL`→`DDL`；§7.5 D:703 明确“待下一版同步”；仅保留“7.5 交付前检查红线”标题为自查清单（可接受）；D:981 末句仍有“正式提交前…保持同步”一句（轻微，建议改为“提交后如需求变更按变更记录同步”） |

---

## 3. 是否引入新矛盾（挑刺，3 条）

| 编号 | 新矛盾（精确到文本） | 判定/修复入口 |
|---|---|---|
| N1（最重要） | **审计结果映射与 I-10/TC 表互相否定**：代码 6-1 catch D:573 写 `result = e.status===409 && e.bizCode==='CONFLICT_PENDING_ITEMS' ? 'REJECTED' : 'DENIED'`，`eventType:'RELATION_ADJUDICATION'`，`taskDocumentId: undefined`；而 I-10 D:435 规定 `FAILED=422/500、DENIED=401/403/状态/版本/幂等异内容、REJECTED=待清零阻断`，§6.8.2 D:586 同义，且 TC-04a/b/c/11/16/17 断言 `audit_logs(FAILED)`、TC-07a/07b/08 断言 `audit_logs(ACCESS_DENIED, DENIED)`；D:514 的 403 预检在 `try`（D:516）之外，抛错根本不经 catch 写审计。 | **本轮修补新引入**（上一稿 catch 只对 403/422 泛写，本轮重写 catch + 新加 I-10 语义 + 新拆 TC 后三方互斥）。修：把预检包入/try 外单独补 `recordDeniedOutsideTx(eventType:'ACCESS_DENIED', result:'DENIED')`；catch 按状态码分流 `422→FAILED`、`409 PENDING_ITEMS→REJECTED`、`401/403/其余 409→DENIED`，eventType 对 401/403 用 `ACCESS_DENIED`、对 422/409 用 `RELATION_ADJUDICATION`，并尽量带 `taskDocumentId`（可在 try 前解析或 catch 查 `task_documents`）。 |
| N2 | **正文四处引用不存在的“表 6-8”及“完整 bizCode 总表”**：表 5-4 D:373“谓词（表 6-8）”、表 6-4b D:472“见 6.6 表 6-8”、附录 C-11 D:953、C-23 D:965 均指向表 6-8；但全文无表 6-8（表 6-x 只到 6-7 与 6-4b），6.6 也没有该表。D:403 写“完整总表见附录 B 前的代码/文字说明”，附录 B 前只有 D:751-753 三段说明、无总表。 | 大概率是修补时删/未迁入注册表的“BR-56/87 五谓词 + DiagramCheckReport + bizCode 全表”页。修：在 §6.6 后补“表 6-8 图示五谓词与 DiagramCheckReport 字段/错误码总表”（可从 `round5_R3` §3.1/3.2 复制），或删除所有 `表 6-8` 与 D:403 的“完整总表”指向并把谓词/码值直接写回表 5-4/6-6；二者必须一次性统一。 |
| N3 | **补丁字段/命名/枚举互相不认**：`AdjudicationItemInput.action`（D:465：ADOPT/RELABEL/MERGE/NEW/REJECT/AUTO_PASS/RESOLVE_RELABEL/EXPERT_REF）**缺 `EXPERT_RESOLVED`**，但 DDL D:889 与 TC-10b D:662 ⑤依赖它；TC-11/16 的 `data.issues[{itemKey, field, minLength, actualLength}]` 不在 `ValidationIssue` D:471 定义；`DocumentService.import`（D:327）≠`importDocument`（D:450）；`AnnotationService.saveRelationDraft`（D:693/696）未注册；6-4b 多个返回类型未定义；`DiagramLayoutRepo` 同时归 annotation（D:486）与 guide/export（D:487）。 | 均为交叉核对一眼可见；修：DTO 枚举补 EXPERT_RESOLVED（或 TC 改为 BACKFILL 不写 item）；ValidationIssue 补 `itemKey/field/minLength/actualLength` 或 TC 改 `bizCode/targetKey/detail`；统一 importDocument/saveRelationDraft；6-4b 补/删未定义类型；删 D:487 的 DiagramLayoutRepo。另：D:932 `;;` 与空白页 41/53 属版式打磨（可并入最小行动项）。 |

> 其余旧 P0/Round6 残留（列名、数字 ID、BR-82 机制、D1/D2/D3/v1.2/10% 口径、DocEvent/15 事件、DDL 实跑）复核后**未见回潮**；DDL 28 表与实跑 SQL 结构一致、BR-82 正向 PASS 已补。

---

## 4. 最终复评

| # | 评分项 | 复评 | 一句话理由 |
|---|---|---|---|
| 1 | 体系结构与模块划分 | **20** | 图 3-1（外部依赖无遮挡＋图例、六模块、DAG 注）＋表 3-1/3-2/3-3＋表 3-5＋§3.7 已完整，§7.5 仍与 DDL 一致；新空白页属排版（P2-04），不影响项 1 |
| 2 | 架构选择与理由 | **20** | 8 条 ADR 全要素（D:222 已修正“均列于本章”），备选/代价/检验/证据齐；无撤回或矛盾 |
| 3 | 对象职责与信息隐藏 | **20** | 表 5-3＋§5.4.1/5.4.2 四问＋表 5-4；仅 `DocumentService.import` 名与 6-3 的 `importDocument` 一字之差（P1-03 已单列，不降档） |
| 4 | 接口与数据设计 | **16** | 6-2/6-3/6-4/6-4b/6-5 齐、DTO 表补、28 表 DDL 可执行；仍缺：表 6-8/bizCode 总表（N2）、`EXPERT_RESOLVED` 等枚举/字段（N3）、返回类型未定义若干、6-3 部分失败码泛称、`saveRelationDraft/import` 不一致、端口 ctx 字段未列 |
| 5 | 对象协作与验证 | **16** | 代码 6-1＋图 7-1（18 步）+ 表 7-0/7-1（26 个单场景 TC、DB 断言）结构已达 20 档；但审计断言与代码 catch 互斥（N1）、ValidationIssue 字段与 TC-11/16 不符（N3）、图消息 `cmdInline`；一抽 TC-04/07/11 即暴露 |

**总分：20+20+20+16+16 = 92 分；区间 88–96（与 Round 6 持平；阻塞点从 8 项降到 3 项，但项 4/5 因 N1–N3 未升档）。** 若完成下述 5 条最小行动项，项 4/5 可升 20 → **96–100**；若原样交，严格评阅按 N1/N2 各扣“前后一致”，预估 86–90。Round 4→7 轨迹：80 → 92 → 92（本轮为“修补后沿用 92，剩余内容均为局部可 1 小时内修的交叉引用/审计映射问题”）。

**是否可以提交/汇报：小修后可提交/汇报（不建议原样交；无需返工）。**

**剩余最小行动项（≤5 条，按顺序）**：
1. **R3（0.5h）**：按 N1 改 6-1 的 `try/catch`（预检 403 补 `ACCESS_DENIED` 审计；catch 按 401/403/422/409-pending/409-other 分流 `DENIED/FAILED/REJECTED` 与 `eventType`，尽量带 `taskDocumentId`）；R4 复核 TC-04a-c/05a/07a-b/08/11/16/17 断言与代码一致。
2. **R3（0.5h）**：补“表 6-8”（BR-56 五谓词＋DiagramCheckReport 字段＋bizCode 总表，自 `round5_R3` §3.1/3.2 压缩），或统一删改 D:373/403/472/953/965 的引用；验收：全文 `表 6-8` 有定义、`bizCode` 总表可查。
3. **R2/R3/R4（0.5–1h）**：按 N3 对齐——`AdjudicationItemInput` 补 `EXPERT_RESOLVED`（或 TC-10b ⑤ 改为不带该项）；`ValidationIssue` 补 TC-11/16 的 `itemKey/field/minLength/actualLength`；`DocumentService.import`→`importDocument`；注册或删除 `saveRelationDraft`；6-4b 补未定义返回类型；删 D:487 的 `DiagramLayoutRepo` 重复；TC-UC11-10 固定 `baseVersion`（建议与 UC-12 同规则：有草稿 baseVersion=1）。图消息 9 `cmdInline`→`cmd`。
4. **R3/主控（0.3h）**：D:496 与 D:753 改成与真实单段拓扑序一致的文案（删除“第 1 段/先主文 15 表再其余”旧句）；D:932 `;;` 改 `;`；表 1-1 补 D-13/D-14 定义。
5. **主控（0.3h）**：PDF 重建去掉第 41 页空白与第 53 页仅标题的分页（图 7-1 横向节前合并分页、B.1 标题与首个 DDL 同页或同节），核对目录页码与总页数（现 62 页应≈60 页）。
