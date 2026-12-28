# Round 2 · R2 领域建模者：交叉质询与立场收敛

> 已读：`round1_R1_架构师.md`、`round1_R3_接口与数据设计者.md`、`round1_R4_验证与挑战者.md`，对照本人 `round1_R2_领域建模者.md`。
> 证据约定：`R1:Lxx` / `R3:Lxx` / `R4:Lxx` 指对应 Round 1 文件行号；`R2§x` 指本人 Round 1 草案；`REPO:` 指 `legal-argument-annotation-system` 仓库；UC/BR/RID 沿用用例 v1.0 / SRS v1.1 编号。未核实处标“待核实”。

---

## 1. 对每份草案的评价

### 1.1 对 R1（架构师）

- **真正有价值的主张**：① §1.4 L162-167 用“过程归 `adjudication`、结果集归 `annotation`”切 D2，`adjudication` 经 `AnnotationResultPort.commitUniquePropositionSet/commitUniqueRelationSet(tx,…)` 在同一事务内让 `annotation` 落唯一集，`annotation` 读自己拥有的唯一命题集做关系基线，环被打断且不新增第 7 模块（L165-167）——这是本轮最关键的架构判断，比“按阶段拆模块”稳；② §1.4 L168 状态机唯一所有者 `task.WorkflowPort.apply(tx, taskDocumentId, event, actor)`，并点出 `tasks.js:546,633,743`、`annotations.js:250`、`adjudications.js:125` 到处 `UPDATE tasks` 的现状反例；③ ADR-01/02/03/04/06/07 每条都有备选方案、接受代价与可检验判据，且把快照下沉到 `kernel/files/snapshot`（L246 ④），提前化解了 R3 Q-R1-1 的 `adjudication → export` 潜在环；④ §6 A1/A2 自曝“`annotation` 可能膨胀”和“8 态是否够用”，为 Round 2 留了明确靶子。
- **最大问题**：**任务/文书状态词在 R1 里悬空且与 R3 已经写出的 DDL 不一致**：§1.4 L169 只说“需在‘待命题裁定’之后表达‘关系标注中 / 待关系裁定’子阶段（命名待 R2 确认）”，A2（L336）仍押“可落在现有 8 态”；而 R3 `tasks.status`（R3:L325）与 `task_documents.status`（R3:L332）枚举里既无“关系标注中”，也无“待命题裁定/待关系裁定”，R4 场景却统一用“待关系裁定”（R4:L67、L254）。其次，R1 §2 `export` 职责写“导出前冻结只读快照”（R1:L197），与 R3 §5.5（R3:L519）“提交关系裁定事务内冻结，保证 ADJUDICATED 必有快照”及 R4 步骤 24（R4:L93）冲突；R1 §4.2 粗粒度表名（`guide_versions`/`snapshots`/`task_document_assignments`/`expert_escalations` 等，R1:L314）与 R3 正式 DDL 表名全面漂移，会直接撞上 R4 检查项 11。

### 1.2 对 R3（接口与数据设计者）

- **真正有价值的主张**：① §2.1、§2.2-2.10 给出 10 个业务接口的完整类型签名 + `ServiceResult<T>` + bizCode→HTTP 映射表（R3:L54-55、L174-191），首次把“失败返回什么”写成可执行契约；② §2.6 `RelationValidator` 以 `stage:'F3'|'F4'`、`mode:'SAVE'|'SUBMIT'` 参数**同一实现两档呈现**（R3:L195-198），与本人 BR-23/BR-39 的“F3 提示级、F4 硬校验复用”完全同构；③ 判重键集中在 `RelationKeyPolicy`（S/A 有序 `type:P{src}>P{dst}`，J/M/I `type:{arity}:[sorted refs]`，R3:L199），并落到 `dedup_key` + `UNIQUE(annotation_version_id, dedup_key)`、`UNIQUE(unique_relation_set_id, dedup_key)`（R3:L377、L404）由 DB 兜底；④ `adjudication_items` 行级 CHECK 强制动作驱动理由 ≥10 字、`AUTO_PASS` 不得带理由（R3:L433），把 BR-52 从“服务层自觉”变成“不变量”；⑤ §4.1 对“为什么端点/映射/裁定项必须拆表、布局/快照/审计可 JSON”给了可证伪的理由（R3:L281-284）；⑥ `proposition_mappings` 独立承载 BR-84（R3:L387-392），`expert_referrals` 独立承载 UC-13（R3:L435-441），`adjudications.uk_adj_round(task_document_id, stage, round_no)` 修正了现状 `(task_id, adjudicator_id)` 唯一（R3:L422 vs `REPO:database/schema.sql:198`）。
- **最大问题**：**D2 落地有三处结构性缺口**。(a) **端点外键指向错域**：`relation_endpoints.fk_re_prop → propositions(id)`（R3:L384），而 `propositions` 注明“仅命题阶段个人版行”（R3:L367）；D2 下 `annotation_versions.stage='RELATION'` 的端点必须指向 `unique_propositions`（R3 自己在 L359 要求 RELATION 版必填 `unique_proposition_set_id`），个人关系版本的合法端点无表可落；(b) **文书状态枚举缺“待裁定”两态与挂起表达**：`task_documents.status` 9 个值（R3:L332）没有 `PENDING_PROPOSITION_ADJUDICATION`/`PENDING_RELATION_ADJUDICATION`，提交校验直接用 `RELATION_ADJUDICATING`（R3:L133），与 UC-11/UC-12 前置“待命题裁定/待关系裁定”（`03_F4-F6_裁定输出与教学支持.md:16,38`/R2§2.2）及 R4 夹具“待关系裁定”（R4:L254）两套口径；(c) **“待重标/待裁”在 DDL 里没有存储**：`relations`/`unique_relations` 均无 `status` 列（R3:L374-379、L401-406），`PendingBlockChecker.collect(tx,…)` 被 I-4 第 140 行调用（R3:L140、R3:L234 行 7）却无表可查；另外 `unique_proposition_sets` 的 `uk_ups_round(task_document_id, round_no)` + `uk_ups_formed`（R3:L348）使 BR-82 式的“关系裁定中修订唯一命题集”同轮无法插新修订行。其余为轻度过度设计：`relation_endpoints` 与 `unique_relation_endpoints` 结构镜像但 `endpoint_type` 枚举名不同（R3:L381 vs L408），DAO/校验器需两份投影；`granularity_comparisons` 缓存表（R3:L462-466）在“只提示不阻断”定位下可接受，但应标为 P4 可选。

### 1.3 对 R4（验证与挑战者）

- **真正有价值的主张**：① L-01/L-02/L-03/L-04（R4:L365-368）把 D2 与旧文的**正面冲突**逐条钉到行号，尤其 L-04 指出“待重映射/待重标在 D2 下无产生者，要么 UC-12 阻断是死代码，要么缺‘唯一命题集重开/换版’触发规则”——这正是本人 R2§2.4 必须先回答的问题；② L-12（R4:L376）指出 BR-56 字面“图元数=命题数”与关系节点圆形、UC-12 6b 空关系与“无孤立节点”的必然冲突，并给出推荐谓词方向；③ §2.2 十五个场景 + 三个完整细节（S01/S06/S11）带“返回值 + 表.字段 + 状态”三证（R4:L258-315），S13 空关系、S14 无根/多根/成环、S12 并发新版本、S11 并发幂等，覆盖度高于 R3 的接口异常表；④ L-10（R4:L374）揭示现状“标注者优先静默跳过 + 设裁定者时删除标注版本”（`REPO:server/routes/tasks.js:303-322,586-612`）与 RID-F2-08“拒绝并高亮”相反，提前暴露迁移雷；⑤ L-09 TC 编号一处三义（`00_作业总览:262`、`06_追溯矩阵:150`、`03_功能需求_F4-F6.md:32-38`），统一编号表是交付前硬任务。
- **最大问题**：**R4 的断言对象是自拟表名/码名，与 R3 正式 DDL 尚未对齐，且 S06 夹具是“前 D2 遗留物”**：R4 使用 `pending_flags`、`relations(owner_type=UNIQUE_SET)`、`relation_versions`、`final_snapshots`、`diagram_snapshots`、`document_assignments`、`expert_requests`、`relation_adjudication_decisions`、`idempotency_records`（R4:L58、L294），R3 对应为 `annotation_versions`、`export_snapshots`、`diagram_layouts`、`task_document_members`、`expert_referrals`、`adjudication_items`、`adjudications.idempotency_key/result_json`（R3:L357-466）；错误码上 R4 S06 断言 `422 PENDING_FLAGS_NOT_CLEARED`（R4:L232、L265）、S09 `409 JM_CONFLICT_PENDING_CHOICE`（R4:L268）、S01 `200`（R4:L260），而 R3 对应 `409 CONFLICT_PENDING_ITEMS`（R3:L182）、`422 VALIDATION_JM_AMBIGUOUS`（R3:L187）、首次 `201`（R3:L176）。更关键的是 S06 的 `WAIT_RELABEL（关联 rv#31.r3，based_on_prop_set_id=2≠3）`（R4:L265、L301）是旧两阶段模型“个人关系基于旧命题集”的产物，D2 下关系版本一律基于已形成的唯一命题集，此造数路径不存在——R4 自认的 A1（R4:L432）必须在本轮由 R2 给出真实触发源后改写 S06。

---

## 2. 反对/修正意见表

| 编号 | 针对（角色/节/原文短引） | 问题 | 证据（路径:行号或 UC/BR/RID） | 建议修改 | 优先级 |
|---|---|---|---|---|---|
| O-01 | R3 §4.2 DDL `relation_endpoints`：`CONSTRAINT fk_re_prop FOREIGN KEY (proposition_id) REFERENCES propositions(id)`；`propositions` 注释“仅命题阶段个人版行” | D2 下个人关系版本端点必须指向唯一命题集，FK 却指向个人命题表；`listSubmittedVersions`（R3:L249）经 `relation_endpoints` 装配个人关系版本时与 `I-5 validate({propositions: ups})` 口径不一致，个人关系版本端点无表可落 | R3:L359、L365、L367、L384；R3:L249；R3:L151；R2§4.3；BR-35 改写（R2§3 C8）；RID-F3-09 | `relation_endpoints` 命题外键改指 `unique_propositions(id)`，并冗余 `unique_proposition_set_id` 建复合 FK `(unique_proposition_set_id, proposition_id) → unique_propositions(unique_proposition_set_id, id)`；同时端点表冗余 `annotation_version_id`，建 `(annotation_version_id, child_relation_id) → relations(annotation_version_id, id)` 让嵌套同版约束也是结构性的 | **P0** |
| O-02 | R3 `task_documents.status`：`ENUM('DRAFT','PENDING_ANNOTATION','PROPOSITION_ANNOTATING','PROPOSITION_ADJUDICATING','RELATION_ANNOTATING','RELATION_ADJUDICATING','ADJUDICATED','EXPORTED','TERMINATED')` + 代码 `if (td.status !== 'RELATION_ADJUDICATING') return err(409,…)` | 枚举无“待命题裁定/待关系裁定”，(a) UC-11/UC-12 前置条件“任务状态为待命题裁定/待关系裁定”无法落表；(b) 待裁定与裁定中不可区分，R4 夹具用“待关系裁定”（R4:L254）与 R3 判定两套；(c) RID-F4-09 新版本挂起无承载 | R3:L332、L133；`03_F4-F6_裁定输出与教学支持.md:16,38`；`00_编写规范:67`；R4:L254；RID-F4-09/F4-07；R2§2.2 | 补 `PENDING_PROPOSITION_ADJUDICATION`、`PENDING_RELATION_ADJUDICATION` 两值（共 11 值），提交/打开前置按“待→中”迁移；挂起不新增状态：`adjudications.based_on_version_ids` 失配→409 `CONFLICT_NEW_VERSION_ARRIVED` + 草稿保留（R3:L111 已有），工作台 `blockers` 展示 | **P0** |
| O-03 | R3 §2.5 第 140 行 `const blocking = await pendingBlockChecker.collect(tx, td.id, td.current_round)`；R3 DDL `relations`/`unique_relations` 无 `status`；R4 假设表 `pending_flags` | “待重标/待裁”无存储列，`PendingBlockChecker` 无表可查，RID-F4-12 阻断清单与 R4 S06/S09 断言悬空；且 R4 S06 的 `WAIT_RELABEL(based_on_prop_set_id=2≠3)` 造数路径在 D2 下不存在 | R3:L140、L234（行 7）、L374-379、L401-406；R4:L58、L265、L268、L301、L368（L-04）、L432（A1）；RID-F4-12/BR-59/82/84 | ① `relations` 增 `status ENUM('ACTIVE','PENDING_RELABEL','PENDING_ADJUDICATION') NOT NULL DEFAULT 'ACTIVE'` 与 `status_reason`；② 待重标唯一产生者＝关系裁定中修订唯一命题集（见 O-04）；待裁＝重算键后 J/M 并存或同键不可归并（BR-39⑤⑦）；③ 不建通用 `pending_flags` 表：阻断清单由 `relations.status` + `proposition_mappings.map_status` + `expert_referrals.status IN ('PENDING','SUSPENDED')` 现算，`PendingBlockChecker` 只做聚合查询；R4 S06 改为“先修订唯一命题集再断言待重标” | **P0** |
| O-04 | R3 `unique_proposition_sets`：`UNIQUE KEY uk_ups_round (task_document_id, round_no), UNIQUE KEY uk_ups_formed (task_document_id, formed_flag)`；`unique_relation_sets` 同名设计 | 关系裁定中修订唯一命题集（BR-82 原文“裁定过程中增删、合并命题或改变命题类型后”）在同轮无法插新修订行；若改用 `round_no+1`，又与 `adjudications UNIQUE(task_document_id, stage, round_no)`、`unique_relation_sets.unique_proposition_set_id`、`annotation_versions.round_no` 的轮次语义分叉 | R3:L348、L397、L422；`03_F4-F6_裁定输出与教学支持.md:42`（BR-82）；RID-F4-12；R2§2.2 D11 | `unique_proposition_sets` 增 `revision_no INT DEFAULT 1`，`uk_ups_round` 改 `(task_document_id, round_no, revision_no)`，保留 `uk_ups_formed(task_document_id, formed_flag)` 保证每文书仅一个现行 FORM（旧修订→`SUPERSEDED` 只读保留）；修订时经 `relation_endpoints.proposition_id` 索引只重校验涉及关系 | P1 |
| O-05 | R3 `relation_endpoints`：`UNIQUE KEY uk_re_ordinal (relation_id, ordinal)`；无 `UNIQUE(relation_id, proposition_id)`、无 `endpoint_role`、无自引用 CHECK；`unique_relation_endpoints` 同构（R3:L407-412） | 同一关系挂两个相同命题/相同子关系（仅 ordinal 不同）可入库；`r1` 以自身为端点 DB 不拒；S/A 源/目标方向只靠 `ordinal` 0/1 隐式约定，导出矩阵与 BR-87 角色推导要二次推断；两表 `endpoint_type` 枚举名不同造成漂移 | R3:L380-386、L407-412；`finalVersion.js:282-291`（现状把 S/A 也排序）；R2§4.3；BR-37/39/87；`exports.js:308-335` | 两表统一：`UNIQUE(relation_id, proposition_id)`、`UNIQUE(relation_id, child_relation_id)`、`CHECK (child_relation_id IS NULL OR child_relation_id <> relation_id)`、增 `endpoint_role ENUM('SOURCE','TARGET','MEMBER') NOT NULL` 并约束 `member` 仅用于 J/M/I；enum 名称统一为 `('PROPOSITION','RELATION')`；`ordinal` 保留（0-based，S/A：0=SOURCE、1=TARGET）；**语义口径**：source=支持/反对者（前提或子论证节点），target=被支持/被反对的结论或主张，与 `exports.js:184-210` 箭头 `eps[0]→eps[1]` 及 BR-87“结论为最外层被支持端”一致（指南原文逐字待核实） | P1 |
| O-06 | R1 §2 `export` 职责“导出前冻结只读快照”（R1:L197）vs R3 §5.5 “I-4 提交关系裁定事务内…`SnapshotService.freeze`、再 `status→ADJUDICATED`，保证「ADJUDICATED 必有快照」”（R3:L519）vs R4 步骤 24（R4:L93） | 冻结时点/调用者两说；若导出前才冻结，“已裁定未导出”无快照，UC-15 只读查阅与 BR-62 语义落空，并发导出会并发 freeze | R1:L197、L246④；R3:L159-161、L519；R4:L93；BR-62/65；RID-F5-02/06；UC-12 后置（`03_F4-F6:39`） | 冻结归 `kernel/files/snapshot`（R1 ADR-04 已如此），由关系裁定提交（D15）事务内调用、导出仅 `loadByUniqueRelationSet` 复用；R1 §2 `export` 职责改为“复用已冻结快照，不新建版本”；`export_snapshots` 唯一键按 `(task_document_id, unique_relation_set_id)` 与 R3:L445 `uk_snap_urs(unique_relation_set_id)` 统一 | P1 |
| O-07 | R4 S06 断言 `422 PENDING_FLAGS_NOT_CLEARED`、S09 `409 JM_CONFLICT_PENDING_CHOICE`、S01 `200`，及 R4:L58 一串自拟表名 vs R3 I-4 表 `409 CONFLICT_PENDING_ITEMS`、`422 VALIDATION_JM_AMBIGUOUS`、首次 `201` | 同一规则两个 HTTP 码/两套表名；R4 场景的“数据库断言（表.字段）”按字面无法在 R3 DDL 上执行，R4 检查项 11 自身不通过 | R4:L232、L260、L265、L268、L294、L58；R3:L176、L182、L187、L445；`_src/02_功能需求_F1-F3.md:55`（错误码分类语义） | 以 R3 DDL 与 bizCode 为唯一真源：前置/状态/并发/阻断类＝409；输入/规则校验失败类（理由<10、类型、嵌套、判重键、J/M 未二选一、图元/孤立、角色图、空关系未声明、缺幂等键）＝422；首次 201、重放 200 `replayed:true`；R4 全部场景表名/码名按 R3 批量替换后重新冻结 | P1 |
| O-08 | R4 §1.1 把 `RelationValidator`/`DiagramConsistencyChecker` 放 `adjudication.domain`（R4:L27-28）、R3 Q-R1-2 已质疑；R1 依赖图 `DM` 只连 `MG/MTE`（R1:L79、L86） | F3 `annotation` 标注关系时要调同一校验（BR-39/55/56/87，RID-F3-11/14/15），若规则对象属 `adjudication` 则 `annotation → adjudication` 反向依赖破环 | R4:L27-28、L568；R1:L58、L79-86；RID-F3-11/14/15；R2§5 | `RelationValidator`、`RelationKeyPolicy`、`DiagramConsistencyChecker`、`OverlapPolicy`/命题边界规则归共享 `domain/`（纯规则、无 I/O、以 `RelationGraph` DTO 为输入），传 `stage:'F3'\|'F4'`（R3 口径）切提示/硬阻断；R1 依赖图补 `MJ --> DM`；`FinalSetBuilder` 归 `annotation`（见 §3 S2） | P1 |
| O-09 | R1 §4.2 表名 `guide_versions`/`guide_proposition_types`/`snapshots`/`practices`/`task_document_assignments`/`adjudication_decisions`/`expert_escalations`（R1:L305-314、L273）vs R3 `guideline_versions`/`element_types`/`export_snapshots`/`task_document_members`/`adjudication_items`/`expert_referrals` | 同一张表两套名，R4 检查项 11 要求“以 R3 定稿 DDL 为唯一真源”；粗粒度和细粒度并存会被抽题判“孤表” | R1:L273、L305-314；R3:L293-466；R4:L416 | R1 §4.2 统一改用 R3 表名（或该列加注“定稿名以 R3 §4.2 为准，此处为逻辑名”）；设计文档正文只出现 R3 表名 | P1 |
| O-10 | R1 §1.4 第 4 点“task 状态机需在‘待命题裁定’之后表达‘关系标注中 / 待关系裁定’子阶段（命名待 R2 确认）”、A2 “D2 四阶段可落在现有 8 态状态词表…（以子阶段字段或新增 2 个状态表达）”（R1:L169、L336）；R3 `tasks.status` 仍 8 值（R3:L325） | 任务状态无法区分“关系标注中”与“待关系裁定”，任务列表/`tasks.status` 不能投影四阶段；R4 L-01 已判“待关系裁定在 8 态词表下不可达”；若用“子阶段字段”则 RID-F2-11“8 状态”与任务状态词表需隐藏子状态，与 UC-11/UC-12 前置状态词冲突 | R1:L169、L336；R3:L325、L332；R4:L365（L-01）；`00_编写规范:67`；`02_功能需求_F1-F3.md:133`（RID-F2-11）；R2§2.1 | 任务状态新增第 9 态 **关系标注中**（`RELATION_ANNOTATING`）；`tasks.status` 只做 `task_documents` 聚合投影（同事务 `TaskStateDao.rollupStatus`，R3:L268 已留位），投影规则见 §3 S3；RID-F2-11、状态词表 L67、R1 状态机图、R3 DTO、R4 场景四处同名；UC-11 后置改写为“文书转关系标注中，全部文书后任务转关系标注中” | **P0** |
| O-11 | R3 四阶段拆表：`propositions`（个人）+ `unique_propositions`（唯一）+ `relations` + `unique_relations` + `relation_endpoints` + `unique_relation_endpoints`（R3:L350-412） | 结构与 DAO 双份镜像、`endpoint_type` 枚举名漂移（O-05 已列）；且 R3 §4.2 末“教学子域各表”未展开（R3:L469），若教学再起一套 JSON/表，BR-23/BR-39 将写两份 | R3:L350-412、L469；`REPO:database/schema.sql:226-236`（`standard_annotation_json`）；BR-70/74；ERD D1（`build_doc.py:977-978`） | 接受 R3 生产分表（§3 S1），但加两条约束：(a) `RelationValidator`/`OverlapPolicy` 只写一份，以 `RelationGraph`/`PropositionRef` DTO 为输入，两套 DAO 各自装配；(b) 教学标准答案/学生作答在 P4 复用同构 payload（`propositions`/`relations`/`relation_endpoints` 同 DDL、头表改挂 `exercise_item_id`），不得再引入 `standard_annotation_json` 类大字段 | P2 |

---

## 3. 关键争议的明确立场

### S1 `annotation_sets` 单表统一六类 `set_type`：**修正——放弃单表，接受 R3 分表，但坚持“概念统一 + 规则实现单份”**

- 本人 Round 1 的六类 `set_type` 单容器 + 共享 payload（R2§4.2 C 组）在“真实 FK 只能指向单一 owner 表”“BR-82 按命题反查需要 `KEY(proposition_id)`”这两点上确实弱于 R3 的 `unique_proposition_sets/unique_propositions` 与 `unique_relation_sets/unique_relations/unique_relation_endpoints`（R3:L281-283、L344-412）：个人关系版本的基线是唯一命题集而非本 set 的命题，“端点必须属于同 set”本就不能做成单表自约束。故**接受 R3 生产四阶段分表**。
- 坚持两条不可让：(a) **规则代码单份**——`OverlapPolicy`（BR-23）、`RelationValidator`（BR-39/55/82/87）以 DTO 为输入，F3 个人版、F4 唯一集、教学调同一实现，只在 `stage` 切档；(b) **教学载荷同构**——P4 的标准答案/学生作答必须复用命题/关系/端点同构结构（`standard_annotation_json`、`teaching_practices.source_text` 现状走不通，`REPO:database/schema.sql:231-232`），头表 `exercise_result_sets` + `exercise_items` 由 R3 在 P4 补 DDL，本轮不塞进核心 DDL。

### S2 唯一命题集/唯一关系集归谁：**归 `annotation`（接受 R1 切法），`adjudication` 只经 `AnnotationResultPort` 写**

- 回应 R1 Q-R2-1（R1:L347）：**接受**。理由不是“表少”，而是依赖方向：`annotation` 在关系标注阶段必须以唯一命题集为只读基线（R2§2.2 D7），若唯一集归 `adjudication`，则 `annotation → adjudication` 与 `adjudication → annotation` 成环，只能新增 ports 模块，撞 `06_追溯矩阵:117-119` 固定 6 包名；归 `annotation` 后 `annotation` 读自己拥有的唯一命题集，无环。
- 落位：R3 的 `FinalSetBuilder.buildUniquePropositionSet/buildUniqueRelationSet` 及 DAO（`UniqueSetDao`、`unique_relations`、`unique_relation_endpoints` 等）归 `annotation` 仓储与端口实现，由 `AdjudicationService`（`adjudication`）在同一事务内调用 `AnnotationResultPort.commitUniquePropositionSet(tx, …)` / `commitUniqueRelationSet(tx, …)` 触发（R1:L166）；`adjudication` 仍禁止直写 `unique_*`/`propositions`/`relations`（R1:L196）。`SnapshotService` 归 `kernel/files/snapshot`（R1:L246 ④），由关系裁定提交事务内调用（O-06）。

### S3 任务 9 态 + 文书 11 态聚合 vs R1/R3：**取舍见下**

- **任务级：9 态**（沿用 `00_编写规范:67` 8 词 + 新增 **关系标注中**）。`tasks.status` 为 `task_documents.status` 的聚合投影（同事务 `TaskStateDao.rollupStatus`，R3:L268），规则同 R2§2.1：

| 优先级 | 存在任一文书处于 | 任务投影态 |
|---|---|---|
| 1 | 全部 `DRAFT`/`PENDING_ANNOTATION` | 待标注（任务草稿为 `DRAFT`） |
| 2 | `PENDING_ANNOTATION` 或 `PROPOSITION_ANNOTATING` | 标注中 |
| 3 | `PENDING_PROPOSITION_ADJUDICATION` 或 `PROPOSITION_ADJUDICATING` | 待命题裁定 |
| 4 | `RELATION_ANNOTATING` | 关系标注中（第 9 态） |
| 5 | `PENDING_RELATION_ADJUDICATION` 或 `RELATION_ADJUDICATING` | 待关系裁定 |
| 6 | 全部 `ADJUDICATED`/`EXPORTED`（无 EXPORTED 则已裁定，任一 EXPORTED 且全部已导出→已导出，见下） | 已裁定 / 已导出 |
| 7 | `TERMINATED` | 已终止（仅全部文书/任务在草稿、待标注时可终止，BR-19） |

  “已导出”：任务内全部文书均已导出→`已导出`，否则 `已裁定`（保留 R3 `task_documents.EXPORTED` 值，但任务级已导出以“全部已导出”为准，避免一文书导出就把整任务标已导出）。
- **文书级：11 态**＝R3 9 值（R3:L332）＋ `PENDING_PROPOSITION_ADJUDICATION`、`PENDING_RELATION_ADJUDICATION`（O-02）。**不新增“挂起”态**：新版本到达用 `adjudications.based_on_version_ids` 失配→409 `CONFLICT_NEW_VERSION_ARRIVED`（R3:L111）+草稿保留+工作台 `blockers` 展示（R3 I-3/I-4、R4 S12），RID-F4-09 的“挂起”落为“会话被拒收、草稿保留、待新版本定版后刷新指纹再提交”，该取舍删去我 Round 1 的 `DOC_PROP_ADJ_SUSPENDED`（见 §4 M3）。
- **状态词表联动**：`00_编写规范:67` 增补“关系标注中”并补“文书级状态”一列；其余 8 词不动。

### S4 `relation_endpoints` 结构与 R3 差异如何合并

**合并结果**（两表 `relation_endpoints` / `unique_relation_endpoints` 同构）：

| 列 / 约束 | 定稿口径 | 来源合并 |
|---|---|---|
| `ordinal TINYINT UNSIGNED` | 0-based：S/A `0=SOURCE`、`1=TARGET`；J/M/I `0..n-1` 无序位次 | 用 R3 列名 `ordinal`（R3:L382）；R4 的 `seq_no` 改名对齐 |
| `endpoint_type` | 统一 `ENUM('PROPOSITION','RELATION')`（两表同名同义） | R3 两表枚举名不同（R3:L381 vs L408），统一 |
| 引用列 | personal 表：`proposition_id → unique_propositions(id)`、`child_relation_id → relations(id)`；unique 表：→ `unique_propositions` / `unique_relations` | **修正 R3 O-01**（FK 域） |
| `endpoint_role ENUM('SOURCE','TARGET','MEMBER') NOT NULL` | S/A 行取 SOURCE/TARGET，J/M/I 取 MEMBER；S/A 语义：source=支持/反对者，target=被支持/被反对的结论/主张 | 新增（我 R2§4.3），服务层 + CHECK `(endpoint_role<>'MEMBER' OR …)` 与类型一致性服务校验 |
| `UNIQUE(relation_id, ordinal)` | 保留 | R3:L383 |
| `UNIQUE(relation_id, proposition_id)`、`UNIQUE(relation_id, child_relation_id)` | 新增（MySQL 唯一索引对 NULL 不比较，可分别约束两类端点） | 我 R2§4.3；O-05 |
| `CHECK` 恰一引用 + `CHECK (child_relation_id <> relation_id)` | 采用 | R3 `chk_re_kind`（L385）沿用 + 自引用 CHECK 新增 |
| 同版/同基线集结构约束 | 端点表冗余 `annotation_version_id`/`unique_relation_set_id`（关系图 owner）与基线 `unique_proposition_set_id`，建复合 FK 保证“嵌套子关系与父关系同版、命题端点属于该版基线唯一命题集” | O-01 新增；跨集一致性从“仅服务层”升级为结构 + 服务双层 |
| `endpoint_role`/方向与导出 | 导出矩阵、BR-87 角色推导只读 `endpoint_role`，不再从 `type+ordinal` 二次推断 | `exports.js:308-335` 现状矩阵无方向概念，需按 SOURCE/TARGET 重写 |

### S5 待重映射/待重标在 D2 下的触发源（回应 R4 L-04/A1）

| 标记 | D2 下唯一触发源 | 存储（按 S1/O-03 合并后） | 是否阻断 | 清零 | 是否保留在 RID-F4-12 阻断清单 |
|---|---|---|---|---|---|
| 待重映射 | 命题裁定（D6）成立唯一命题集时，个人命题按字符区间在唯一集中无对应（RID-F4-05/06） | `proposition_mappings.map_status='PENDING_REMAP'`（R3:L387-392） | **不阻断**关系标注/关系裁定（D2 下关系建在唯一命题集上，不依赖个人命题映射；仅作追溯与 10% 差异度输入） | 裁定人人工补映射/归档 | **建议移出**（待甲方拍板 A-1）；UC-11 后置改写（R2§3 C11） |
| 待重标 | **关系裁定中裁定人修订唯一命题集**（增/删/合并/改类型，BR-82 原文）→ 仅重校验涉及关系（经端点表 `proposition_id` 索引反查）→ 端点失效/元数不足 | `relations.status='PENDING_RELABEL'`（O-03） | 阻断关系裁定提交（RID-F4-12） | 裁定人重选端点或删除该关系并重算键 | 保留 |
| 待裁 | 关系裁定键重算/合并多版本后 J/M 同端点集并存或同键不可归并（BR-39⑤⑦、RID-F4-13） | `relations.status='PENDING_ADJUDICATION'`（O-03） | 阻断提交 | 裁定人二选一/归并，记 `adjudication_items` | 保留 |
| 待回填 | UC-13 专家争议条目（D13） | `expert_referrals.status IN ('PENDING','SUSPENDED')`（R3:L437） | 阻断提交 | 裁定人回填 `RESOLVED` 或撤回 `WITHDRAWN`，触发重校验 | 保留 |

- 诚实结论：若裁定人在关系裁定中**不**修订唯一命题集，则待重标恒为零；R4 质疑“死代码”成立一半——本轮把 BR-82 原文理由作为唯一合法产生者（需 A-2 拍板），并要求 R4 的 S06 把 `WAIT_RELABEL` 造数改成“在关系裁定中先修订唯一命题集（如合并 p2、p3），断言仅涉及该命题的关系变 PENDING_RELABEL、其余 `ACTIVE` 且 `canonical_key` 不变”。

### S6 BR-56“图元数=命题数”与关系节点/空关系的口径（回应 R4 Q-R2-03、L-12；R3 §2.7）

**可执行谓词**（`DiagramConsistencyChecker.check`，`F4` 提交硬阻断、`F3` 降级告警）：

1. `propositionNodeCount === uniquePropSet.propositions.length`（恒校验，空关系集不豁免）；
2. `relationNodeCount === relationGraph.relations.length`（每条 S/A/J/M/I 关系恰一个关系图元，嵌套关系作为端点仍是独立图元，不重复计数）；
3. `edgeCount === Σ relation.endpoints.length`，且每条关系端点与图元边一一对应；
4. `isolated`：仅当 `relations.length > 0` 时校验——不存在“未出现在任何关系端点闭包（直接或经嵌套关系可达）中的命题”；
5. **空关系豁免**：`relations.length === 0` 且显式声明 `declareNoRelation=true` 且 `noRelationReason` 去空白 ≥10 字（R3 `chk_urs_empty_reason` L399、`chk_adj_empty_reason` L426）时，跳过规则 3/4，仅保留规则 1、2；未声明返回 422 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`（UC-12 6b）；
6. BR-87 角色图（无根/多根/成环）在 F3 只提示、F4 硬阻断（`VALIDATION_ROLE_GRAPH_INVALID`，R3:L188）。

**需求文本修订建议**（交统稿，非甲方）：BR-56 改写为“命题图元数=唯一命题集命题数；关系图元数=唯一关系集关系数；关系集非空时不得存在孤立命题节点；空关系须显式声明并豁免孤立节点校验”。R4 S13、R3 §2.7 结论与之一致；R2§5.2 原“图元数=命题数”表述按此修正。

### S7 专家裁决承载：**采用 R3 `expert_referrals` + `adjudication_items`，拒绝通用 `pending_flags` 表**

- 争议条目生命周期（PENDING/SUSPENDED/RESOLVED/WITHDRAWN + 时限 + 附件 + 回填人/时间 + `chk_er_resolved`）与 `pending_flags` 的通用 JSON/多态引用相比，R3 独立表有真实 CHECK/FK（R3:L435-441），R4 的 `expert_requests` 改名对齐为 `expert_referrals`；`adjudication_items.action ∈ {EXPERT_REF, EXPERT_RESOLVED}`（R3:L430）记裁定动作链，`expert_referrals` 记争议本体，不重复。
- 不建 `pending_flags` 表（理由：同一事实不存两处，待回填＝`expert_referrals.status`、待重映射＝`proposition_mappings.map_status`、待重标/待裁＝`relations.status`，`PendingBlockChecker` 只聚合 + 判提交门）。专家不建账号/角色/权限位（BR-58，R3 §5.6 已正确）。

### S8 补充立场：BR-50/独立性 owner（回应 R4 Q-R2-02、L-10）

- **owner**：`task` 模块 `TaskDocument` 的成员不变量，方法 `AssignmentPolicy.checkExclusive(docId, annotatorIds, adjudicatorIds): RoleConflict[]`（分配时调用，冲突即 422 `FORBIDDEN_INDEPENDENCE` 并高亮，**拒绝而非“标注者优先”静默跳过**）；结构兜底＝`task_document_members UNIQUE(task_document_id,user_id)`（R3:L341）；请求时复检＝`kernel/identity.PermissionService` 调同一 `checkExclusive` 判当前成员（R3:L486）。
- **迁移规则**（对应现状 `REPO:server/routes/tasks.js:303-322,586-612`）：已存在 `locked` 个人命题 / `submitted` 关系版本的所有者不得被移除或改派为裁定人（BR-18/19“已提交内容归属不变”），请求方先移除未定版人员或另加替代者，否则 409；删除 `annotation_versions` 的现状逻辑下线（违反快照只增不改）。
- 裁定人数（R1 Q-R2-4 / R3 Q-R2-2）：**暂定每文书恰 1 名裁定人**（沿用现状 `schema.sql:101` 语义、R3 `adjudicator_slot` 生成列唯一键 L339、R4 夹具“唯一裁定人” L252），RID-F2-07“至少 1 名”由服务层校验；多名扩展路径：去掉 `uk_tdm_one_adjudicator` 且 `uk_adj_round` 加 `adjudicator_id`。

### S9 规则 owner 一页表（回应 R4 Q-R2-01）

| 规则 | owner 对象 | 方法签名（与 R3 对齐） | 变化时只改 | 调用方不变 |
|---|---|---|---|---|
| BR-23 命题不重叠/区间/只截取 | `domain/OverlapPolicy` + `PropositionSet`/`PropositionDao` | `checkCandidate(c, doc): ConflictResult`；`assertNonOverlapping(props, doc)` | `isOverlapping()`/`CharRange` 值对象 | UC-06 保存、UC-07 定版、UC-11 提交、UC-16/17（R2§5.1） |
| BR-39/55/83 判重键、嵌套、J/M | `domain/RelationValidator` + `RelationKeyPolicy` | `validate(input{stage,mode})`；`computeKey(r: RelationGraph): string`；`detectDuplicates(draft)`；`detectJmConflicts(draft)`（R3:L195-199） | `RelationKeyPolicy` 键公式、`RelationValidator` 规则表 | UC-08 保存/提交、UC-12 草稿/提交、UC-17（R2§5.2） |
| BR-82 影响域最小化 | `RelationSet`/`RelationDao` + `PendingBlockChecker` | `revalidateFor(revisedPropSet): RelabelReport`（经端点表 `proposition_id` 索引反查，O-03） | 标记策略与反查范围 | UC-12 命题修订回调、提交阻断 |
| BR-56 图示一致 | `domain/DiagramConsistencyChecker` | `check(input{stage,declareNoRelation}): DiagramCheckReport`；`deriveRoles(draft): RoleReport`（R3:L201-207） | 谓词 §3 S6 | F3 图示保存（告警）、F4 提交（阻断）、导出快照 |
| BR-87 角色推导 | 同上 `deriveRoles` + `RelationValidator.roleGraph` | 同上 | 根/环判定算法 | F3 提示、F4 硬阻断、快照 |
| BR-50 独立性 | `task.AssignmentPolicy` + `task_document_members` + `PermissionService` 复检 | `checkExclusive(docId, annotatorIds, adjudicatorIds)` | 成员规则 | 创建任务、改派、裁定入口/提交（S8） |
| BR-52 理由≥10 字 | `adjudication_items` CHECK + `AdjudicationService.decide` | `chk_item_reason`（R3:L433）+ `validateItems` | CHECK 阈值/动作清单 | 命题裁定与关系裁定共用 |

---

## 4. 对自己草案的修正

| # | 接受的意见 / 触发 | 具体修正（改我 Round 1 哪节） | 理由 |
|---|---|---|---|
| M1 | R3 §4.1-4.2（真实 FK、BR-82 反查索引）；R1 Q-R2-1 | **§1 O5–O9、§4.2 C 组、§4.3、§4.4**：撤回“`annotation_sets` 六类 `set_type` 单表 + 共享 `propositions/relations/relation_endpoints`”物理方案，改为“概念统一（AnnotationSet 聚合族）+ 生产按 R3 分表”；保留 `OverlapPolicy`/`RelationValidator` 单份实现与教学载荷同构（S1）。§7.1 假设 3 撤回重写 | 单表方案在“关系端点跨基线集”“真实 FK 限定 owner 表”“BR-82 索引”上不如 R3 分表；收敛成本低于坚持 |
| M2 | R3 I-3/I-4/I-7（裁定草稿在 `adjudications`+`adjudication_items`，提交事务内一次性物化唯一集与快照） | **§2.2 D3/D6/D7/D9/D10/D15**：删去我草案“会话打开即建 `unique_prop`/`unique_rel` draft 工作副本（`working_set_id`）”设定，改为“草稿在裁定会话与条目表，提交时同事务建 `FORMED` 唯一集”；`adjudication_sessions` 字段改为 R3 `adjudications`（task_document_id, stage, round_no, status DRAFT/SUBMITTED/SUPERSEDED, based_on_version_ids, idempotency_key, result_json, version） | R3 的草稿/提交分离更少表、与接口 I-3/I-4 一致；避免两处草稿状态 |
| M3 | R3 I-3 L111（`CONFLICT_NEW_VERSION_ARRIVED` 草稿保留）；R4 S12 | **§2.2 D4/D5、§2.4、§2.1**：删 `DOC_PROP_ADJ_SUSPENDED` 独立文书态与“session.status='suspended'”；新版本到达＝基于版本指纹失配 409 + 草稿保留 + blockers 展示；文书状态取 S3 的 11 值；任务 9 态保留 | 少一个状态且与 R3 版本指纹/乐观锁机制复用；RID-F4-09 改写为“拒收+保留草稿+刷新后重提” |
| M4 | R3 `expert_referrals`（L435-441） | **§1 O11、§2.2 D13/D14、§4.2 `adjudication_entries`**：专家字段从 `adjudication_entries` 拆出，改用 `expert_referrals` + `adjudication_items.action=EXPERT_REF/EXPERT_RESOLVED`；阻断清单不建 `pending_flags` 表 | S7；单一事实源 |
| M5 | R1 ADR-03（“是否允许多名裁定人由 R2 定”）、R3 `adjudicator_slot`（L339）、R4 夹具（L252） | **§1 O3/O4、§4.2 新增表**：由“每文书 ≥1 名裁定人（放宽）”改为“暂定每文书恰 1 名裁定人”，`task_document_members` 采用 R3 `adjudicator_slot` 生成列唯一键；多名扩展路径写明（S8） | 三方夹具与现状一致；扩展只拆一个唯一键 |
| M6 | R4 检查项 5/11（三处方法名、表名一致）；R3 §2 接口名 | **§1 职责表 O6/O8/O9/O10/O13、§5**：对外命名改对齐 R3——`RelationValidator.validate/computeKey/detectDuplicates/detectJmConflicts`、`DiagramConsistencyChecker.check/deriveRoles`、`FinalSetBuilder.buildUnique*`（归 `annotation` 端口实现）、`AdjudicationService.*`（R3 I-1～I-10）；端点 `seq`→`ordinal`（0-based）；`DiagramRenderer` 不再作为对外对象名，图示规则归 `DiagramConsistencyChecker`，布局存取归 `diagram_layouts`（§4.2 改 `set_layouts`→`diagram_layouts`，owner_type=ANNOTATION_VERSION\|UNIQUE_RELATION_SET） | R4 将逐方法核对三处一致；我的命名不另起第四套 |
| M7 | R4 L-04/A1、Q-R2-03；R1 Q-R2-1 | **§2.4、§3 C11/C23/C27、§5.2、§7.1 假设 1/2**：待重标给唯一产生者（关系裁定中修订唯一命题集，需 R3 `revision_no`，O-04）；BR-56 口径按 S6 谓词改写；唯一集归属按 S2 写死；§5.2 `RelationSet` 对外改为 `RelationValidator`+`RelationSet` 聚合内部 | 回应 R4 的“死代码”质疑并闭合 R1 Q-R2-1 |
| M8 | R3 `formed_flag` 唯一索引（L348、L346、L397） | **§4.2 `task_documents`**：去掉我草案的 `prop_set_id`/`rel_set_id` 指针列，改用 `findFormedPropositionSet(td, round)`/`findFormedRelationSet(td)`（R3:L260） | 避免两处“现行唯一集”指涉 |
| 保留 | — | **§1 O3/O4/O6/O8/O13/O14、§2.1 任务 9 态、§2.2 迁移表骨架、§3 C1–C32、§5 两条 BR 归属方向、§6 v1.2/GM 子类/IS-Non** | 未受反驳且被 R1/R3/R4 引用（R1 Q-R2-2/Q-R2-3、R4 L-01/L-04/A1） |

---

## 5. 需甲方拍板事项（附推荐选项）

| 编号 | 事项 | 选项 | 推荐 | 若另定的影响 |
|---|---|---|---|---|
| A-1 | 待重映射是否仍列入 RID-F4-12“未清零阻断整单”清单 | ① 移出，降为非阻断告警（仅追溯与差异度） ② 保留阻断 | **① 移出**：D2 下关系建在唯一命题集上，个人命题映射失败不波及关系；保留阻断只会卡死流程且无对象可清 | 若②：需在关系标注前强制“映射清零”门禁并改写 UC-11 后置、RID-F4-06/12 |
| A-2 | 关系裁定中是否允许裁定人修订唯一命题集（BR-82“裁定过程中增删、合并命题或改变命题类型后”） | ① 允许，产生 `revision_no+1` 修订（旧版只读、影响域重校验、待重标/待裁可产生） ② 不允许，命题集冻结；待重标在 D2 下恒为零，BR-82/UC-12 6c 标为“迁移/异常遗留” | **① 允许**，取最小影响域：仅重校验端点涉及被改命题的关系，其余 `ACTIVE` 且 `canonical_key` 不变 | 若②：删 BR-82 在 F4 的表述、RID-F4-12 阻断项去掉待重标、R4 S06 改成迁移遗留造数 |
| A-3 | S/A 方向语义与 M 的元数（指南 v1.2 PDF 原文逐字核对） | ① source=支持/反对者、target=被支持/被反对结论；M 默认 2..2、数据化到 `relation_types.max_arity` ② 指南定义相反或 M 多端点 | **①**（与 `exports.js:184-210` 箭头、BR-87“被支持端”一致）；M 元数**参数化**避免重写 DDL | S/A 反向则 `canonical_key` 源/目标顺序、导出矩阵、BR-87 角色推导与测试断言同步翻转；M 元数由 `min_arity/max_arity` 数据改，不改表结构（`待核实`） |
| A-4 | 每份文书是否允许多名裁定人（RID-F2-07 只写“至少 1 名”，现状每任务 1 名） | ① 每文书恰 1 名 ② 允许多名（`uk_adj_round` 加 `adjudicator_id`、去 `adjudicator_slot`） | **① 暂定 1 名**（`schema.sql:101` 现状、R3 L339、R4 L252 三方一致） | 若②：裁定并发语义（先提交者形成唯一集、后提交者 409）与 `adjudications` 唯一键需改，属局部改造 |

> 交统稿的文本修订（非甲方）：BR-56 按 §3 S6 改写；BR-82/BR-84/BR-39⑥⑦/BR-35/BR-53 按 R2§3 C1–C32 改写；`00_编写规范:67` 任务 8 态补“关系标注中”并增文书级状态表；RID-F2-11/F3-05/F3-08/F3-09/F3-11/F3-16/F4-05～07/F4-09/F4-11～13 按 C16–C28 重写；R3/R4 按 O-01～O-10 统一 DDL 表名、状态枚举、bizCode 与 TC 编号表。
