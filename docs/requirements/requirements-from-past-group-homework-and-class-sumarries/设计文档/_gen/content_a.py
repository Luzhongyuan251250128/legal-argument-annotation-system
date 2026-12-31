# -*- coding: utf-8 -*-
"""设计文档正文第 1–4 章"""
from docx.shared import Cm
from doc_helpers import DOC_VERSION


def build(d, FIG):
    d.cover(
        "法律论证标注与教学支持系统\n设计文档",
        "体系结构设计（P2）与详细设计（P3）",
        [
            "第 56 组",
            "卢忠源，陈浩申，李鑫科，于恒",
            "2026 年 12 月 20 日",
            "核心业务流程：UC-12 裁定关系标注",
        ],
        [
            ("文档版本", "%s（完整版）" % DOC_VERSION),
            ("课程与项目", "《软件工程与计算Ⅱ》大作业 · 法律论证标注与教学支持系统（LAAS）"),
            ("需求基线", "《完整用例文档》v1.0（UC-01…UC-18，BR-01…BR-87）；《软件需求规格说明书》v1.1 评审修订（100 条 RID）"),
            ("架构基线", "现有仓库 legal-argument-annotation-system（commit 5550cc8；Node 18 + Express 4 + MySQL + Vue 3 单文件前端）"),
            ("设计依据", "刘钦老师大作业设计文档评分要求（P2/P3，5 项各 20 分）；课堂录音整理；课堂示例“书店退款申请”"),
            ("已确认决策", "D1 保留现有技术栈；D2 四阶段流程；D3 数据池与多文书任务；D4 现状基线 → 目标架构 + 分期改造路线；指南版本 v1.2；10% 差异度实现"),
            ("编写单位", "第五十六组（统稿：卢忠源 251250128）"),
        ],
    )
    d.toc()

    # =============================== 第 1 章 ===============================
    d.h1("1　引言")
    d.h2("1.1　目的与读者")
    d.p("本文档是“法律论证标注与教学支持系统（LAAS）”的概要设计与详细设计文档，按课程要求“先用一张图说明系统全貌，再选一条核心业务流程展开详细设计”。预期读者为课程指导教师、助教、第五十六组开发成员及后续维护者。")
    d.p("文档回答三个问题：① 系统整体如何分工（体系结构与模块划分、架构决策及理由）；② 一条核心业务流程中的一次请求如何完成（对象职责与信息隐藏、业务层与数据层接口、数据库表）；③ 通过什么返回值、数据状态和测试场景判断处理正确（对象协作与验证、需求追踪链）。")
    d.h2("1.2　设计范围与定位")
    d.bullets([
        "**现状基线 → 目标架构 + 分期改造路线**：以组内已有的可运行仓库 `legal-argument-annotation-system`（提交 `5550cc8`，10 个路由文件、12 张表、单文件 Vue 3 前端）为演进基础，不推倒重写；本文档给出目标架构，并在第 8 章给出 P1–P4 分期落地路线与验收标志。",
        "**核心业务流程：UC-12 裁定关系标注**（含前置 UC-11 命题裁定形成的唯一命题集，以及后续 UC-14 导出对快照的复用）。该流程覆盖四阶段状态机、多版本并排只读、结果集所有权、硬校验（图元/角色/关系结构）、职责分离、幂等与只读快照、BR-82 修订重校验等本项目最有代表性的设计难点。",
        "**覆盖范围**：标注系统 F1–F6（重点 F3/F4/F5）的体系结构、领域模型、接口、数据库与核心流程验证；教学支持 F6 在架构与模块边界中说明，其详细表结构（`teaching_*` 独立物理表）列入 P4，不在本文主表 DDL 展开。",
    ])
    d.h2("1.3　设计依据、编号与术语")
    d.p("设计元素与需求基线保持双向可追溯：用例编号 `UC-xx`（子用例 `UC-03.1`）、业务规则 `BR-xx`、需求编号 `RID-Fx-nn` / `RID-G-nn`、测试用例 `TC-UCxx-yy`，业务模块包名 `guide / task / annotation / adjudication / export / teaching`。本文引用的代码证据均来自现有仓库。")
    d.table(
        ["术语 / 记号", "定义与说明"],
        [
            ["个人定版（FROZEN）", "标注人员冻结本人的命题集；在四阶段流程中，它是命题裁定的输入，不是关系标注的基线。"],
            ["唯一命题集（FORMED）", "命题裁定提交后形成的全任务唯一命题基线，是关系标注与关系裁定的唯一输入（BR-57）。"],
            ["唯一关系集（FORMED）", "关系裁定提交后形成的全任务唯一关系结果；随提交事务生成只读快照，是导出的唯一数据来源。"],
            ["个人关系版本（SUBMITTED）", "标注人员基于唯一命题集建立的个人关系集与图示；端点外键指向 `unique_propositions`（唯一命题集），不指向个人命题版本。"],
            ["归一化字符索引", "UTF-16 码元、闭开区间 `[start, end)`，与 JavaScript 字符串索引一致；前端与后端（Node.js）天然一致，禁止用 MySQL `CHAR_LENGTH/SUBSTRING` 计算。"],
            ["待重标 / 待裁 / 待回填", "关系裁定阶段阻断提交的三类事项：`relations.status ∈ {PENDING_RELABEL, PENDING_TIE}` 与 `expert_referrals.status ∈ {PENDING, SUSPENDED}`。"],
            ["待重映射（PENDING_REMAP）", "命题裁定时个人命题按字符区间在唯一命题集中无对应项的追溯标记；在四阶段流程下不阻断关系标注/裁定，仅进入 `warnings` 与 10% 差异度输入。"],
            ["I-x / E-xx / ADR-xx", "核心业务接口编号（第 6.3 节）/ 跨模块依赖边编号（第 3.4 节）/ 架构决策记录编号（第 4 章）。"],
            ["TBD-02 / D-11～D-14", "SRS 附录 C 的编号与默认口径：TBD-02＝10% 颗粒度差异度算法默认参数（权重 0.4/0.3/0.3 等，可配置）；D-11＝字符索引 UTF-16 码元、闭开区间 [start,end)；D-12＝生产与教学身份、权限、数据严格隔离；D-13＝专家裁决开关创建时快照、裁定开始前创建者可补开并留痕；D-14＝班级管理由外部教学平台提供、本系统只读引用。"],
            ["表记号与 ID", "数据库主键/外键一律 `BIGINT UNSIGNED`；文档与测试夹具使用 `#数字` 记号（如 `#42`、`#701`），不使用字符串 ID。"],
        ],
        widths=[4.2, 12.8], fs=8.6, caption="表 1-1　术语与记号",
    )
    d.h2("1.4　对需求基线的联动修订（摘要）")
    d.p("以下修订为设计阶段对用例 v1.0 / SRS v1.1 的**联动修订登记**。需求源文件回写状态：**C-01～C-04、C-06～C-21、C-23 已回写至用例 v1.1 / SRS v1.2（P1–P3）**；**C-05、C-22 待下一版同步（P4）**，未回写前以本表与附录 C 为准（回写台账见仓库 `docs/trace/appendix-c-mapping.md`）。")
    d.table(
        ["编号", "涉及需求基线位置", "原口径", "修订后口径（依据）"],
        [
            ["C-01", "SRS 2.4 约束 1、3.4 技术栈行、I-DB-01（`需求/_src/01:141`、`04:26`、`02:37`）", "Vue 3 + Spring Boot + MySQL；JDBC", "Vue 3 + Node.js 18 + Express 4 + MySQL 8.0.16+（mysql2 连接池）；保留现有技术栈（D1 / ADR-01）"],
            ["C-02", "指南版本号（`需求/_src/01:158`、`04:170`、`用例/05:9`）", "文件名 v1.2 / 内页 v1.1，默认以内页 v1.1", "统一以 **v1.2** 为准，冲突裁决依据写入 `guideline_versions.notes`；导入同一版本号拒绝覆盖"],
            ["C-03", "10% 颗粒度差异度（`需求/_src/04:190`、`用例/05:29`）", "只提示不阻断、不自动计算", "**实现**（`domain/granularity` 纯函数，可配置参数标 TBD-02）；只提示、不预选、不阻断、不进校验"],
            ["C-04", "流程与状态词（`用例/00:67`、RID-F2-11）", "两阶段（命题+关系标完 → 裁定命题 → 裁定关系）；任务 8 态", "**四阶段**：标注命题 → 裁定命题 → 标注关系 → 裁定关系（D2）；任务 9 态（增“关系标注中”），文书 11 态，任务状态为文书状态投影"],
            ["C-05", "关系端点与基线（BR-35、RID-F3-09，`用例/02:61,65`）", "端点仅限本人已个人定版命题", "关系标注基于唯一命题集；个人关系端点的命题外键指向 `unique_propositions`"],
            ["C-06", "BR-82 / BR-84 / RID-F4-12", "裁定中命题变更重校验；待重映射与待重标同列阻断清单", "允许关系裁定中修订唯一命题集（`revision_no+1`），仅重校验受影响关系产生 `PENDING_RELABEL/PENDING_TIE`；`PENDING_REMAP` 移出阻断，仅作追溯与差异度输入"],
            ["C-07", "BR-56 / BR-87 / RID-F4-07", "“图元数=命题数”；空关系与孤立节点字面冲突", "命题图元数=命题数、关系图元数=关系条数、边与端点一一对应；关系集非空时无孤立节点且角色图唯一根无环；显式空关系声明（理由≥10 字）豁免孤立/角色检查"],
            ["C-08", "任务/文书粒度（UC-03、UC-05、UC-06、UC-10～12、UC-14、BR-13/50/62、RID-F2-07/08/12/17）", "任务即文书（一任务一文）；任务级人员分配；每任务 1 裁定者", "独立数据池 `documents`；任务含多份文书（`task_documents`）；每份文书独立分配标注/裁定人员（每文书恰 1 名裁定人员）并独立流转状态（D3）"],
            ["C-09", "旧接口与导出（BR-63/64、UC-14）", "`POST /tasks/:id/adjudicate` 一次裁定；`/exports` 静态目录直接下载", "分批裁定接口；旧接口 P2 起 410 并 P3 删除；导出改为任务级受控接口与 `/exports/:exportId/download`，只读快照聚合"],
        ],
        widths=[1.1, 4.2, 4.0, 7.7], fs=8.1, caption="表 1-2　对需求基线的联动修订摘要",
    )

    # =============================== 第 2 章 ===============================
    d.h1("2　现状基线与演进原则")
    d.h2("2.1　现有实现盘点")
    d.p("组内现有仓库为 2026-10-18 一次性导入的可运行初版（3 个提交，主提交 `5550cc8`），已打通登录、任务、标注、裁定、导出主链路，是本次架构演进的代码基础。")
    d.table(
        ["项", "现状（证据）", "对设计的含义"],
        [
            ["后端技术栈", "Node 18+、Express 4、MySQL（mysql2 连接池，10 连接）、JWT 7d、bcryptjs、multer、mammoth（docx）、unpdf（pdf）、exceljs（`server/package.json`、`server/db.js`、`server/middleware/auth.js`）", "保留（D1）；补齐 TypeScript/领域层/服务层/仓库层与统一错误码（ADR-01/02）"],
            ["路由与分层", "10 个路由文件（auth/users/labels/tasks/annotations/adjudications/documents/exports/teaching/admin），约 2900 行；route 内直接拼 SQL、直接 `UPDATE tasks`（如 `tasks.js:546`、`annotations.js:250`、`adjudications.js:125`）", "路由退化为薄控制器；业务逻辑下沉 service，SQL 收敛到 repo；状态只经 `WorkflowPort.apply` 写入"],
            ["数据库", "12 张表（`database/schema.sql:27-253`）：users、tasks、task_assignees、task_adjudicators、labels、annotation_versions、propositions、relations、adjudications、exports、teaching_practices、audit_logs", "拆分为目标 15 张主文核心表 + 附录 12 张业务表（另有 1 张可选缓存表）；迁移规则见 6.9"],
            ["前端", "`frontend/index.html` 单文件 7405 行（Vue 3 CDN + axios，含系统管理员/指南管理/标注/裁定/导出/教学练习等视图）", "目标拆分为 views / components / stores / api / domain(charIndex)（3.5 节），分期进行；`prototype/index.html` 仅静态原型"],
            ["测试与质量", "无任何测试、无 CI、无 lint 配置；`prototype/` 为早期静态稿", "P1 建立测试/静态检查/依赖规则校验；验收标准以 TC 编号纳入追踪"],
            ["需求附件", "`docs/requirements/requirements-by-phase.md` v1.1、指南 v1.2 PDF、`docs/setup.md`", "需求基线以用例 v1.0 / SRS v1.1 为准，按第 1.4 节联动修订"],
        ],
        widths=[2.2, 8.6, 6.2], fs=8.3, caption="表 2-1　现有仓库盘点",
    )
    d.h2("2.2　与目标设计的主要差距")
    d.table(
        ["维度", "现状", "目标设计", "证据 / 依据"],
        [
            ["任务-文书粒度", "`tasks` 一表兼任任务与文书（source_text、reason_start/end、is_created 等），一任务一文；`task_assignees/task_adjudicators` 为任务级", "`documents` 数据池 + `tasks` 任务容器 + `task_documents` 关联与文书级状态 + `task_document_members` 文书级成员（每文书恰 1 名裁定人员）", "`schema.sql:48-105`；D3；UC-03/05"],
            ["指南版本管理", "只有全局 `labels` 表 + `tasks.labels_json` 快照；`labels.js` 仅挂 `authRequired`，无管理员校验；无版本/导入/发布锁定/停用", "`guideline_versions`（PARSING/PENDING_CONFIRM/PUBLISHED/DISABLED）+ `guideline_element_types` + `guideline_relation_types`；仅系统管理员发布；被引用即锁定；默认 v1.2", "`schema.sql:110-123`、`labels.js`；BR-01/02/04；RID-F1"],
            ["流程与状态", "只有 `annotation_submitted`、`adjudicated` 布尔标志与版本状态 draft/submitted/final/rejected；无四阶段状态机；裁定只有单接口 `POST /tasks/:id/adjudicate`", "任务 9 态 / 文书 11 态（同事务投影）；15 个冻结 DocEvent；`WorkflowPort.apply` 唯一状态写入口；命题裁定与关系裁定分阶段", "`routes/adjudications.js:10`；D2；表 5-1/5-2"],
            ["关系模型", "`relations.endpoints` 存 JSON 数字数组、`expression` 冗余字符串；`finalVersion.js` 只解析 `p数字` 命题端点，不支持嵌套关系节点、无判重键、无端点表", "`relations` + `relation_endpoints` 拆表；个人端点外键指向 `unique_propositions`；支持 S/A 有序双端点、J/M/I 多端点、关系节点作为端点（嵌套）；`active_dedup_key` 唯一索引 + `RelationValidator` 硬校验", "`schema.sql:170-183`、`utils/finalVersion.js:20-39,282-291`；BR-37/39/55/83"],
            ["权限与职责分离", "annotations/adjudications/exports/labels/teaching 多路由仅挂 `authRequired`；`tasks.js` 分配时“标注者优先”静默跳过、改派时删除 `annotation_versions`，违反独立性要求", "两层权限：`kernel/identity.PermissionService`（账号级角色/`can_export`，注入 `TaskAccessPort`）+ `task` 模块成员/独立性校验；`task_document_members UNIQUE(task_document_id,user_id)` + `adjudicator_slot` 结构兜底；禁止删除已定版/已提交数据所有者", "`server/app.js:46-64`、`middleware/auth.js`、`routes/tasks.js:303-322,586-612`；BR-50；RID-F2-08"],
            ["快照与导出", "导出 JSON/Excel/SVG（缺 PNG/JPG），无快照表，直接读活表且接受客户端 positions 覆盖；`/exports` 静态目录先于认证挂载（`app.js:32` vs `:63`）；`exports` 无 `guideline_version_id`", "UC-12 提交事务内冻结 `export_snapshots`（每 `unique_relation_set_id` 唯一）；任务级导出只读快照并聚合 `manifest_json.snapshot_ids[]`；受控下载端点", "`routes/exports.js:559-717`、`app.js:32`；BR-62/63/64；第 6.8.3 节"],
            ["裁定与独立性", "`adjudicate` 仅 `authRequired`，不校验 `canAdjudicate`/成员/独立性；`finalVersion.js` 写最终版本时把裁定人充当 `annotator_id`；`adjudications` 唯一键 `(task_id, adjudicator_id)` 无阶段/轮次", "阶段化裁定（PROPOSITION/RELATION）+ 轮次；`adjudications UNIQUE(task_document_id, stage, round_no)`；`adjudication_items` 动作驱动理由 CHECK ≥10 字；独立性 403；唯一集由 annotation 端口落库", "`routes/adjudications.js:10-141`、`utils/finalVersion.js:122-399`、`schema.sql:188-203`；BR-50/51/52"],
            ["教学支持 F6 / 横切", "`teaching_practices` 单 JSON + 2 个接口；审计日志仅少数位置写入；无幂等/乐观锁；CORS 默认 `*`；初始密码 `123456`", "P4 建 `teaching_*` 独立物理表（与生产数据隔离，D-12）；`audit_logs` 9 类事件只增不改；`idempotency_records` + 乐观锁；统一响应信封与 bizCode", "`routes/teaching.js`、`utils/response.js`、`schema.sql:226-253`；RID-G-01/02/04；BR-69"],
        ],
        widths=[1.9, 4.9, 5.5, 4.7], fs=8.0, caption="表 2-2　现状与目标设计差距",
    )
    d.h2("2.3　架构演进原则")
    d.bullets([
        "**保留可运行性**：不推倒重写，按模块与表逐步演进；每个阶段完成后系统必须可启动、主流程可演示。",
        "**先数据模型、后服务与界面**：P1 完成数据池、指南版本、四阶段结果集与基础内核表；P2 再拆服务层与状态机；P3 完成权限/快照/导出；P4 完成教学与前端拆分。",
        "**规则单份实现**：命题重叠、关系判重、图示一致、角色推导、差异度等业务规则只在共享 `server/domain/` 实现一份，生产（F3/F4）与教学（F6）按 `stage` 复用。",
        "**契约可验证**：方法名、参数、返回类型、DTO、bizCode、表名列名与枚举由第 5/6 章唯一注册表冻结；文档、接口、顺序图、测试场景四处逐字一致，需求追踪链 RID → UC → BR → 模块 → 接口 → TC 可逐条核对。",
    ])

    # =============================== 第 3 章 ===============================
    d.h1("3　体系结构与模块划分")
    d.h2("3.1　架构总览")
    d.p("系统采用**模块化单体**（单进程部署、单 MySQL 库），按“前端视图层 → REST 接口层 → 应用服务层（六业务模块 + 公共内核 + 共享规则）→ 数据访问层 → MySQL”分层。后端按业务模块组织目录，每个模块内部再分 `api / service / domain / repo`，跨模块只能经对方 `index.js` 暴露的端口调用；业务规则集中在 `server/domain/` 纯函数，数据库访问只出现在各模块 `repo/` 与内核 `repo/`。")
    d.figure(FIG("图3-1_目标体系结构.png"), "图 3-1　目标体系结构（分层、业务模块、公共内核/共享规则与外部依赖）", 17.0)
    d.h2("3.2　分层规则与模块职责")
    d.table(
        ["模块", "职责", "负责 F / UC", "允许调用（端口）", "禁止事项", "对应现有路由"],
        [
            ["guide", "指南版本导入/解析/人工校正/发布锁定/停用；要素类型（GM/SM/GF/SF 及 GM-L/I/M/U/O、SM-C；IS/Non 仅登记 `annotation_enabled=0`）与关系类型（S/A/M/J/I，元数/有序）；按版本只读类型目录；默认 v1.2，`notes` 记冲突裁决依据", "F1；UC-01/02；RID-F1-01～12；BR-01/02/03/04", "无其他业务模块（仅 kernel/domain）", "不得被任务侧写入或修改；已发布版本不可改（BR-02）", "labels.js（写接口下线，迁 GuideService）"],
            ["task", "独立数据池 `documents`（导入/解析/裁判理由区间/UTF-16 文本长度/`source_hash UNIQUE` 查重）；任务容器 `tasks`（`guideline_version_id` 绑定锁定、专家裁决开关、9 态投影）；`task_documents`（`doc_state` 11 态、`current_round`、active 集指针、`version` 乐观锁）；`task_document_members` 单表成员与独立性；`WorkflowPort` 与 `TaskAccessPort` 实现", "F2；UC-03/03.1/05；RID-F2-01～17；BR-08～20/50", "guide（只读 `GuideQueryPort`）；kernel", "不得直接改结果集表；成员/状态变更必须经 `AssignmentPolicy`/`WorkflowPort` 并写审计", "tasks.js、documents.js、auth/users 相关"],
            ["annotation", "结果集所有者：个人命题版本 `annotation_versions(stage='PROPOSITION')`+`propositions`；唯一命题集 `unique_proposition_sets/unique_propositions` 及 `proposition_mappings`、`unique_proposition_revisions`；个人关系版本 `annotation_versions(stage='RELATION')`+`relations`+`relation_endpoints`；唯一关系集 `unique_relation_sets/unique_relations/unique_relation_endpoints`；图示布局 `diagram_layouts`；对外提供 `AnnotationQueryPort`、`AnnotationReadPort`、`AnnotationResultPort`", "F3；UC-06/07/08/09；RID-F3-01～17；BR-21～47/82～87；RID-F4-05/06/14", "task（`TaskDocumentQueryPort`、`WorkflowPort`、状态端口）；guide（只读类型）；domain 纯规则；kernel", "不得裁定/导出；唯一集只能由 `AnnotationResultPort` 在调用方事务内写入，不得自行开启/提交事务", "annotations.js（改造并拆分命题/关系版本）"],
            ["adjudication", "裁定过程所有者：`AdjudicationService`（`getRelationWorkspace`、`saveRelationDecisions`、`submitRelationAdjudication`、`revisePropositionSet`、`saveWorkbenchDiagram` + UC-11 四个方法）；只写 `adjudications`、`adjudication_items`、`expert_referrals`、草稿布局（经端口）；专家裁决登记/回填；`PendingBlockChecker` 只读聚合阻断项", "F4；UC-10/11/12/13；RID-F4-01～14；BR-44～60/81～84", "annotation 端口（`AnnotationQueryPort`/`AnnotationReadPort`/`AnnotationResultPort`）；task 端口（`TaskDocumentQueryPort`/`WorkflowPort`）；guide 只读；domain；kernel", "不得直写 `propositions/relations/unique_* /proposition_mappings/annotation_versions`；不做自动差异判定（BR-44）；不建专家账号", "adjudications.js（旧接口 P2 起 410）"],
            ["export", "导出与只读结果：`ExportService.export`（任务级、幂等键、只读快照、不接受 positions）、`listExports`、`download`（受控下载）；`ResultQueryService.getFinalResult` 只读查阅；`exports` 与 `manifest_json.snapshot_ids[]`", "F5；UC-14/15；RID-F5-01～12；BR-61～68", "task（判定全部文书已裁定/已导出、`TASK_EXPORTED`）；annotation（仅 `getFinalResult` 只读端口）；guide（版本号文本）；kernel（snapshot/files/audit/tx）", "不读活表生成导出（只读 `export_snapshots`）；不依赖 adjudication；不接受客户端布局坐标覆盖快照", "exports.js（重构，旧接口 410，静态目录下线）"],
            ["teaching", "教学支持（P4）：练习设计/标准答案版本/发布下架归档/临时副本；学生作答复用共享 `domain` 规则；机器只列差异不判对错；教师复评双轨；四维统计；10% 差异度提示；CSV/PDF 导出；针对性练习", "F6；UC-16～18；RID-F6-01～20；BR-69～80", "guide（只读）；annotation（只读端口，去标注人标识）；domain 规则；kernel", "不得读写生产结果集表；教学数据默认不回流（D-12）；班级管理外部提供", "teaching.js（改造为 teaching 模块 api，表迁 `teaching_*`）"],
        ],
        widths=[1.55, 4.5, 2.5, 3.1, 3.1, 2.25], fs=7.7, caption="表 3-1　业务模块职责与边界",
    )
    d.h2("3.3　公共内核与共享规则")
    d.table(
        ["子包 / 目录", "职责与关键成员", "归属表 / 说明"],
        [
            ["kernel/identity", "`PermissionService`：`assertCanAdjudicate(input)`、`assertCanAnnotate`、`assertCanManageTask`、`assertCanExport`、`assertGuideAdmin`、`assertTaskMember`；账号级角色/`users.can_export` 由本包读 `users`，成员/独立性/归属经构造注入的 `TaskAccessPort`（实现在 task 模块）读取，不直读业务表。返回 `ServiceResult<PermissionGrant>`", "读 `users`（+ 经端口读 task_documents/task_document_members）"],
            ["kernel/audit", "`AuditService.record(tx, event)`（同事务写，异常随事务回滚→500）；`recordDeniedOutsideTx(pool, event)` / `recordOutsideTx(pool, event)`（拒绝、失败、只读查阅用独立连接）；9 类事件：GUIDELINE、MEMBER_PERMISSION、TASK_TERMINATE、PROPOSITION_FINALIZE、PROPOSITION_ADJUDICATION、RELATION_ADJUDICATION、EXPERT_BACKFILL、EXPORT、RESULT_VIEW + ACCESS_DENIED", "只写 `audit_logs`（只增不改）"],
            ["kernel/snapshot", "`SnapshotService.freeze(tx, source)`、`loadByUniqueRelationSet(conn, id)`、`findActiveByDocument(conn, taskDocumentId)`；只做不可变记录、去重（`UNIQUE(unique_relation_set_id)`）、哈希与读取，不含业务字段；快照内容由 annotation 装配", "`export_snapshots`"],
            ["kernel/tx", "`withTransaction(fn)`（回调返回 `!ok` 或抛错一律 ROLLBACK）；`IdempotencyStore.find(tx, {scope, scopeKey, idemKey})` / `save(tx, {…requestHash, resultJson})`；乐观锁工具（`version` 列、行锁 `SELECT … FOR UPDATE`）", "`idempotency_records`"],
            ["kernel/http", "统一响应 `{code, bizCode, message, data, traceId}`；`send(res, ServiceResult, traceId)` 映射表；`errors.js` bizCode → HTTP 状态码唯一映射；成功一律 HTTP 200 + `code:0` + `bizCode:'OK'`（`data.replayed` 区分首次/重放）", "唯一错误码出口，替代现有 `utils/response.js` 的 `fail()` 默认 200 路径"],
            ["kernel/files", "受控文件上传/解析（PDF/Word/纯文本/粘贴，单文件≤20MB、批量≤20 份）、受控下载（服务端固定存储根，不接受客户端路径）、解析结果与安全文件名；移除 `/exports` 静态目录", "文件存储 + `documents`/`exports.file_path`"],
            ["kernel/notify", "站内通知（P4 扩展）：任务分配、裁定待办、专家回填超时、练习发布/临近截止/评阅完成；失败重试不阻塞主流程；本期不接短信/邮件（RID-G-03）", "P4 增设消息表，不进主文 DDL"],
            ["domain/proposition", "`OverlapPolicy`（BR-23 重叠/端点相接/区间/原句）、`PropositionMappingPolicy.mapBySpan` / `recheckAfterRevision`、`CharRange` 工具（UTF-16 码元）", "纯函数，无 I/O"],
            ["domain/relation", "`RelationValidator.validate(input{relations, propositions, guideline, stage, mode, options?})`、`computeKey`、`detectDuplicates`、`detectJmConflicts`、`validateNestingAndLogic`、`RelationKeyPolicy`（S/A 有序源+目标+类型；J/M/I 元数+无序端点集+类型；`dedup_key` 与 `targetKey` 同构）", "纯函数，无 I/O；F3 提示/结构拒、F4 硬校验"],
            ["domain/diagram", "`DiagramConsistencyChecker.check(input{propositions, relations, layout, stage, declareNoRelation, noRelationReason})` 与 `deriveRoles(input{relations})`；谓词：命题图元数=命题数、关系图元数=关系条数、边与端点对应、非空无孤立且角色图唯一根无环、显式空关系豁免孤立/角色检查", "纯函数；产出 `DiagramCheckReport`"],
            ["domain/granularity", "`computePropositionGranularity`（UC-11 主输入）、`computeRelationStructureGranularity`（UC-12 可选子指标）；权重归一化、阈值比较；只提示不阻断", "纯函数，无 I/O；缓存表可选（附录）"],
        ],
        widths=[2.4, 9.6, 5.0], fs=7.9, caption="表 3-2　公共内核子包与共享领域规则",
    )
    d.h2("3.4　依赖规则与依赖边清单")
    d.p("依赖方向为有向无环图（DAG）：`kernel/*` 与 `server/domain/*`（第 0 层）← `guide`（1）← `task`（2）← `annotation`（3）← `adjudication`（4）← `export`（5）；`teaching` 仅依赖 `guide`、`domain` 与 `annotation` 只读端口。跨模块调用只能经端口（表 3-3），禁止 import 对方 `repo` 或直接读写对方拥有的表；`task` 对 `kernel` 的 `TaskAccessPort` 为依赖倒置。依赖规则用 dependency-cruiser 做 CI 检查，图 3-1 与表 3-3 同源。")
    d.table(
        ["边号", "来源 → 目标", "允许的接口 / 端口（唯一注册名）", "理由"],
        [
            ["E-01", "task → guide", "`GuideQueryPort.getVersionWithTypes`、`findPublishedVersion`（只读）", "任务绑定已发布指南版本并锁定（RID-F2-02、BR-08）"],
            ["E-02", "annotation → task", "`TaskDocumentQueryPort`（`getTaskDocument`、`listSubmittedVersionIds`）；`WorkflowPort.apply(tx, taskDocumentId, event, actor, payload?)`", "文书读取与状态迁移唯一写入口（D2 / 表 5-2）"],
            ["E-03", "annotation → guide", "`GuideQueryPort.getVersionWithTypes`", "命题/关系类型只能来自所绑版本（BR-24、RID-F1-07）"],
            ["E-04", "adjudication → annotation", "`AnnotationQueryPort`（`getFormedPropositionSet`、`listSubmittedRelationVersions`、`listUniqueRelationSet`、`listPendingRemap`、`getFinalGraph`、`getWorkbenchOrComputedLayout`）；`AnnotationReadPort`（`collectPendingRelations`、`listRelationCandidates`）；`AnnotationResultPort`（6 个写方法，见 6.4）", "结果集唯一所有者；裁定过程只经端口读写结果集，跨模块同一事务"],
            ["E-05", "adjudication → task", "`TaskDocumentQueryPort`（`getTaskDocument`、`lockTaskDocument`、`switchActivePropositionSet`、`switchActiveRelationSet`、`listSubmittedVersionIds`）；`WorkflowPort.apply`", "锁行、候选版本、切集指针与状态迁移（I-3/I-4/I-5）"],
            ["E-06", "adjudication → guide", "`GuideQueryPort.getVersionWithTypes`", "工作台展示所绑版本类型定义（RID-F1-07）"],
            ["E-07", "export → task", "`TaskDocumentQueryPort.getTaskDocument`；`WorkflowPort.apply(…,'TASK_EXPORTED',actor)`", "判定全部文书已裁定/已导出；导出后状态迁移（RID-F5-01/02）"],
            ["E-08", "export → annotation", "`AnnotationQueryPort`（仅 `ResultQueryService.getFinalResult` 只读）；`ExportService.export` 只读 `export_snapshots`，不读活表", "只读已定版结果（UC-15）；导出不复用活表"],
            ["E-09", "export → guide", "`GuideQueryPort.getVersionWithTypes`", "导出记录与只读结果展示指南版本号（RID-F5-04、BR-64）"],
            ["E-10", "teaching → guide", "`GuideQueryPort`（只读已发布版本与类型）", "教学组卷绑定已发布版本（RID-F6-03）"],
            ["E-11", "teaching → annotation", "`AnnotationQueryPort`（只读唯一集/最终图，去标注人标识）", "复用已裁定/已导出结果作标准答案（RID-F6-04、D-07）"],
            ["E-12～E-17", "annotation / adjudication → domain", "`domain/proposition`、`domain/relation`、`domain/diagram`、`domain/granularity` 的纯函数（见 3.3）", "规则单份实现；F3 提示级 / F4 硬校验按 `stage` 切档（BR-23/39/56/87/84）"],
            ["E-18～E-21", "teaching → domain", "`OverlapPolicy`、`PropositionMappingPolicy`、`RelationValidator`、`DiagramConsistencyChecker`、`domain/granularity`", "教学与生产同一套规则口径（BR-70/71/77）"],
            ["E-22～E-30", "各业务模块 → kernel", "`PermissionService`（identity）、`AuditService`（audit）、`SnapshotService`（snapshot）、`withTransaction`/`IdempotencyStore`（tx）、`send`（http）、`files`；`task` 提供 `TaskAccessPort` 实现", "横切能力统一，避免每模块重复实现（ADR-06）"],
            ["E-31～E-37", "业务模块 → 本模块 repo / 端口实现", "`modules/<module>/repo`（唯一 SQL 位置）、`AnnotationResultPort` 实现（annotation 内部 `FinalSetBuilder`）", "数据访问隔离；`api` 仅调用本模块 service；lint 强制"],
        ],
        widths=[1.3, 2.9, 7.4, 5.4], fs=7.9, caption="表 3-3　跨模块依赖边（节选，聚合自 E-01～E-37；完整边清单由依赖检查脚本维护）",
    )
    d.h2("3.5　前端目标结构与拆分策略")
    d.table(
        ["目标目录", "职责", "拆分节奏"],
        [
            ["views/", "登录、工作台、指南管理、创建任务、我的任务、命题标注、关系标注、冲突裁定、结果导出/查阅、教学练习等页面（按角色路由与权限隐藏入口）", "P2 先拆标注与裁定工作台；P4 拆教学与其余页面"],
            ["components/", "原文区、命题列表、关系编辑区、图示画布（25%–400% 缩放、拖拽、双向定位）、版本并排区、弹窗与空态/错误组件", "P2 抽取共用组件；图示先复用现有渲染逻辑并统一图元语义"],
            ["api/", "axios 实例、JWT 注入、统一响应/错误码拦截、按模块拆分的 API 封装（与第 6 章路由一致）、幂等键生成与重放处理", "P1 先抽出 api 与 domain/charIndex（风险最低、后续页面可复用）"],
            ["stores/", "登录态与角色、任务/文书上下文、标注草稿、裁定工作台状态、通知", "P2–P4 渐进迁移；状态以服务端返回为准"],
            ["domain/charIndex", "UTF-16 码元闭开区间 `[start,end)` 的框选、偏移换算、切片校验；与后端 `textLengthUtf16` 对齐", "P1 现抽出（现单文件内已使用 JS 索引，正是 D-11 口径）"],
            ["单文件技术债", "现状 `frontend/index.html` 7405 行，无法一次性重写；采用“按功能切片抽取 + 保持后端静态托管”的渐进重构；拆分完成后由 Vite 构建并保留同一 API 契约", "P1 抽 api/charIndex；P2 命题/关系/裁定；P4 教学"],
        ],
        widths=[2.6, 9.0, 5.4], fs=8.2, caption="表 3-4　前端拆分与节奏",
    )
    d.h2("3.6　现有路由与数据表的演进映射")
    d.table(
        ["现有文件 / 对象", "目标处置", "目标归属"],
        [
            ["routes/adjudications.js（`POST /tasks/:id/adjudicate`）", "废弃；P2 起 410 `GONE_USE_PHASED_ADJUDICATION`，P3 删除路由与 `utils/finalVersion.js`", "adjudication（新分阶段接口）"],
            ["routes/annotations.js（GET/PUT annotations、submit、final、review）", "拆为命题版本（/proposition-versions/current + /finalize）与关系版本（/relation-versions/current + /submit）及结果查阅（/result）、并排评审数据（/review）", "annotation"],
            ["routes/tasks.js（任务 CRUD、分配、批量分配、reset）", "任务仅容器 CRUD；新增文书级成员与文档池引用；/reset 仅限草稿/待标注且无定版/提交/裁定/导出数据，不物理删结果表；旧任务级分配 410 `GONE_TASK_LEVEL_ASSIGNMENT`", "task"],
            ["routes/labels.js", "GET 只读过渡（读 v1.2 类型）；POST/DELETE 下线 410 `GONE_LABELS_MANAGED_BY_GUIDE`；写走 `GuideService`（admin）", "guide"],
            ["routes/exports.js + `app.js:32` 静态目录", "`POST /exports` 废弃 410 `GONE_USE_TASK_EXPORT_API`；改 `POST/GET /tasks/:taskId/exports` 与 `GET /exports/:exportId/download`；移除静态目录", "export"],
            ["routes/documents.js / teaching.js / auth.js / users.js / admin.js", "documents 解析保留并落 `documents`；teaching 加角色与 `class_id` 校验（P4 迁 teaching_*）；auth/users 保留；admin 增 `PUT /admin/users/:id/can-export` 写 `users.can_export`", "task / teaching / kernel+admin"],
            ["现有 12 张表", "`users` 保留 + `can_export`；`tasks` 拆 1:1:1 为 `documents` + `tasks` + `task_documents`；`task_assignees/task_adjudicators` 合并为 `task_document_members`；`labels` 10 行迁 v1.2 种子；`annotation_versions/propositions/relations` 迁移并拆分；`adjudications` 迁为阶段化 + `adjudication_items`；`exports` 回填 `snapshot_id`；`teaching_practices` 暂归档 legacy，P4 重建；`audit_logs` 扩列。其余新增表见 6.6", "见 6.9 迁移规则与附录 B DDL"],
        ],
        widths=[4.1, 9.9, 3.0], fs=7.9, caption="表 3-5　现有路由/表到目标模块的演进映射",
    )
    d.h2("3.7　外部依赖与系统边界")
    d.bullets([
        "**外部依赖**：学校统一身份认证（只读账号/角色/登录态，不写入，协议暂定 OIDC/SSO）；外部教学平台（只读班级与成员，按 `class_id` 过滤，不建班/加人/分组）；浏览器与文件存储；站内通知为系统内部能力。",
        "**系统边界**：账号注册与组织架构、班级管理、法院文书来源接口、论证模型训练与推理、短信/邮件/IM 推送、审计后台与运维监控、教学数据回流正式数据集（本期不提供入口）均在范围外（SRS 1.2.3、C.3）。",
    ])

    # =============================== 第 4 章 ===============================
    d.h1("4　架构决策记录（ADR）")
    d.p("每条 ADR 采用统一格式：约束与目标 / 备选方案 / 决策 / 接受的代价 / 如何检验 / 关联需求与代码证据。ADR-01～ADR-08 均列于本章（ADR-08 侧重旧接口 410 与历史数据迁移策略，对应实现细节见第 6.9 节）。")
    adrs = [
        ("ADR-01　保留 Node/Express 现有技术栈，不迁 Spring Boot", [
            ("约束与目标", "仓库已有 3400 行可运行后端（10 路由、12 表）与前端；SRS 2.4/3.4 原写 Vue 3 + Spring Boot + MySQL；4 人课程项目，需在有限工期内同时完成架构重构、四阶段流程、裁定硬校验、导出快照与教学模块。"),
            ("备选方案", "A. 按 SRS 原文以 Spring Boot 重写后端；B. 保留 Node/Express 迁移补齐（team 已熟悉 JS 全栈）；C. 双栈并行。"),
            ("决策", "选 B：Vue 3（渐进拆分为 Vite 工程）+ Node.js 18 + Express 4 + mysql2 + MySQL 8.0.16+；不引入 Spring Boot。"),
            ("接受的代价", "与需求基线旧约束不一致：必须同步修订 SRS 2.4/3.4 与 I-DB-01（JDBC→mysql2），并在本文档留痕；放弃 Spring 生态（事务注解、Bean 校验等），由自建 `withTransaction`、手写校验与类型化 JSDoc/TS 补足。"),
            ("如何检验", "现有 `npm start` 启动链路与 `/health` 保持可用；SRS 修订记录与 ADR 编号可查；P1–P4 每期集成测试通过；答辩可解释“保留可运行资产、避免重写风险”的取舍。"),
            ("关联需求 / 证据", "D1；RID-G-08、SRS 2.4/3.4；`server/package.json`、`server/app.js`、`server/db.js`；`需求/_src/01:141`、`04:26`、`02:37`。"),
        ]),
        ("ADR-02　模块化单体：按业务模块分目录，模块内分层，禁止跨模块直写", [
            ("约束与目标", "现有 10 个 `routes/*.js` 全部直连 `../db` 并直接 `UPDATE tasks`，无业务层；评分要求“一张图说明边界、模块职责与依赖方向”；项目需可维护、可测试、可演化，但 4 人团队不具备运维微服务基础设施的收益。"),
            ("备选方案", "A. 保持 routes 平铺、按技术职责分层（controllers/services/dao）；B. 拆微服务（按模块独立部署，接口+消息）；C. 模块化单体：`server/modules/<module>/{api,service,domain,repo,index}` + `server/kernel` + `server/domain`。"),
            ("决策", "选 C。`api` 只做取参/鉴权/响应映射，不写 SQL、不开事务、不判业务；`service` 编排、开事务、调端口；`repo` 只接收 `tx/conn`，不 commit/rollback、不返回业务码；跨模块只经对方 `index.js` 端口；用 dependency-cruiser 校验禁止规则；不设 `/api/v1` 前缀（沿用现有根路径，网关可另加）。"),
            ("接受的代价", "需要额外维护端口定义与依赖规则配置；单体进程内跨模块事务简单但模块间耦合需纪律约束；前端单文件短期内仍存在，拆分分阶段进行。"),
            ("如何检验", "`dependency-cruiser` 检查 0 违规；任意 `api/route` 文件 0 条 SQL；表 3-3 中每条依赖都有唯一对应端口；集成测试可单独替换端口实现（如内存 fake）。"),
            ("关联需求 / 证据", "RID-G-05；评分项 1；现有 `server/app.js:43-64`、`routes/*.js`。"),
        ]),
        ("ADR-03　任务与文书分离：独立数据池 + 多文书任务 + 文书级分配", [
            ("约束与目标", "课堂录音要求独立数据池、创建任务时从数据池选择文书；需求规定每份文书独立分配标注/裁定人员并独立流转；现有 `tasks` 一表兼任任务与文书、`task_assignees/task_adjudicators` 为任务级，无法支撑多文书任务与单文书裁定。"),
            ("备选方案", "A. 保持一任务一文，在文档中声明缩减范围；B. 拆 `documents`（数据池）+ `tasks`（任务容器）+ `task_documents`（任务-文书、`doc_state`、`current_round`、active 集指针）+ `task_document_members`（单表成员）+ `task_document_members` 生成列唯一约束保证每文书恰 1 名裁定人员。"),
            ("决策", "选 B 且与需求一致（D3）；旧 `tasks` 数据按 1:1:1 迁移；`documents.source_hash` 全局唯一判重（BR-16）；文书原件只读，人工校正只改 `reason_start/reason_end` 区间（BR-15）。"),
            ("接受的代价", "旧路由参数从 `taskId` 扩展为 `(taskId, documentId)`，前端/旧脚本需同步改造；旧接口不设兼容适配器，直接 410 并记录替代接口；多文书使任务状态必须由文书状态投影，增加一致性约束。"),
            ("如何检验", "迁移对账：旧 `tasks` 行数 = 新 `documents` = 新 `task_documents` = 新 `tasks`；同一文书分配给两人时工作台互不可见（TC-UC03 系列）；部分文书未裁定时任务级导出返回 409。"),
            ("关联需求 / 证据", "D3；RID-F2-03～11、RID-F2-15、RID-F5-01；`schema.sql:48-105`；课堂录音 §一.3“数据池”。"),
        ]),
        ("ADR-04　四阶段流程与状态机：`WorkflowPort.apply` 唯一状态写入口", [
            ("约束与目标", "课堂口径要求四阶段：标注命题 → 裁定命题 → 标注关系 → 裁定关系；关系标注必须基于唯一命题集；文书级状态与任务级状态需一致；现状只有两个布尔标志与多处直接 `UPDATE tasks`。"),
            ("备选方案", "A. 保留现有布尔标志与“全部标完再裁定”两阶段；B. 为每个模块各自维护任务状态字段；C. 任务 9 态 + 文书 11 态，任务状态为文书状态同事务投影缓存，唯一写入口 `WorkflowPort.apply(tx, taskDocumentId, event, actor, payload?)`，事件为 15 个冻结 `DocEvent`。"),
            ("决策", "选 C（D2）。四阶段映射：命题标注（个人命题版本 DRAFT→FROZEN）→ 命题裁定（UC-11，表单提交形成唯一命题集）→ 关系标注（基于唯一命题集，个人关系版本 SUBMITTED）→ 关系裁定（UC-12，形成唯一关系集并冻结快照）。投影规则按阶段序取未终止文书中最落后阶段；全部导出→已导出；仅草稿/待标注可终止（BR-19）。其他模块禁止直接更新 `tasks/task_documents`。"),
            ("接受的代价", "需同步修订用例状态词表（8→9 态）与 RID-F2-11、RID-F3-08/09/16、RID-F4 系列；旧两阶段数据需迁移；状态校验分散在守卫中，必须统一走 `WorkflowPort.apply`，否则会绕过。"),
            ("如何检验", "状态迁移表（表 5-1/5-2）逐行可对应事件名与守卫；非法迁移返回 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；单版本在 `PROPOSITION_FINALIZED`/`RELATION_VERSION_SUBMITTED` 后同样进入待裁定态；任何模块 grep `UPDATE tasks` 仅命中 task 模块 `WorkflowPort` 实现。"),
            ("关联需求 / 证据", "D2；UC-06～UC-12；`用例/00:67`、`schema.sql:61-63`、`routes/tasks.js:546`、`routes/annotations.js:250`、`routes/adjudications.js:125`。"),
        ]),
        ("ADR-05　结果集归 annotation，裁定过程归 adjudication（端口 + 共享领域规则）", [
            ("约束与目标", "裁定人员需要并排查看个人版本、在草稿中逐条裁定并在提交时一次性形成唯一集与快照；关系标注与关系裁定都需要同一套命题/关系/图示规则；不能出现 `annotation ⇄ adjudication` 循环依赖，也不能让裁定模块直接写结果集表导致规则分叉。"),
            ("备选方案", "A. 唯一集/唯一关系集归 adjudication 管理；B. 结果集表由 adjudication 直接写入；C. 过程（`adjudications/adjudication_items/expert_referrals`）归 adjudication，结果集（个人版、唯一命题集、唯一关系集、映射、修订映射）归 annotation；adjudication 经 `AnnotationResultPort` 在同一事务内提交唯一集，纯规则放共享 `server/domain/`。"),
            ("决策", "选 C。`AnnotationResultPort` 六方法：`commitUniquePropositionSet`、`commitUniqueRelationSet`、`reviseUniquePropositionSet`、`buildFinalSnapshotSource`、`applyRelationRemediation`、`saveWorkbenchDiagram`；规则实现单份（`OverlapPolicy`、`RelationValidator`、`RelationKeyPolicy`、`DiagramConsistencyChecker`、`PropositionMappingPolicy`、`granularity`），F3 用 `stage='F3'` 降级提示，F4 用 `stage='F4'` 硬阻断；`FinalSetBuilder` 为 annotation 内部实现。"),
            ("接受的代价", "结果集与过程表之间存在一次端口调用与 DTO 映射；裁定服务不能直接 SQL 化简；需要维护端口签名与事务传播约定（只用调用方 `tx`，绝不 commit）。"),
            ("如何检验", "依赖图无环（annotation 不依赖 adjudication）；adjudication 代码无任何写 `unique_* /propositions/relations/annotation_versions` 的 SQL；同一校验函数在 UC-08 与 UC-12 对同一非法关系分别产生 warning 与 422；事务失败后无残留唯一集（TC-UC12-07/12）。"),
            ("关联需求 / 证据", "BR-39/55/56/57/82/87；RID-F4-05～08、RID-F4-12/13；`utils/finalVersion.js`（现状把合并逻辑与写库耦合在一个工具函数内，P3 移除）。"),
        ]),
        ("ADR-06　公共内核：两层权限、9 类审计、幂等与乐观锁、只读快照、统一信封", [
            ("约束与目标", "需求要求服务端强制权限与职责分离（BR-50、RID-G-01）、关键操作可审计（RID-G-02）、写操作幂等（RID-G-04）、导出前只读快照（BR-62）；现状仅 `authRequired/creatorRequired`，多路由未校验角色/成员/独立性，`response.js` 的 `fail()` 默认 HTTP 200，且 `audit_logs` 仅 3 处写入。"),
            ("备选方案", "A. 每个模块各写权限/审计/幂等逻辑；B. 仅用全局中间件做角色判断，不校验数据归属；C. 建 `kernel` 公共子包：`identity` 账号级角色 + 策略组合、经 `TaskAccessPort` 获取成员/独立性；`audit` 9 类事件只增不改；`tx` 通用 `idempotency_records` 与 `withTransaction`；`snapshot` 只读快照机制；`http` 统一信封与 bizCode。"),
            ("决策", "选 C。鉴权次序固定为：认证（401）→ 权限预检（403）→ `Idempotency-Key` 格式校验（422）→ 开启事务/锁行 → 权限复检（403）→ 幂等查找（同 hash 重放 200 `replayed:true`，异 hash 409，**先于状态/版本守卫**）→ 状态/版本（409）→ 阻断集合（409）→ 内容校验（422）→ 落库/快照/状态迁移/审计 → 提交。成功一律 HTTP 200 + `code:0` + `bizCode:'OK'`；失败 `code` = HTTP 状态码，`bizCode` 稳定字符串。"),
            ("接受的代价", "改动横切层会影响所有接口与前端错误处理；旧 `response.js` 与前端 `code===0` 兼容，但前端需适配 `bizCode` 与新错误码；幂等记录需额外存储与清理策略（保留期由运维策略确定）。"),
            ("如何检验", "无权限/非成员/兼任均返回 403 且审计 `DENIED`；同 key 重放在已裁定后仍返回 200 `replayed:true` 且不新增任何业务行；同 key 异 hash 返回 409；失败请求整体回滚且不写幂等记录；9 类事件均有 `audit_logs` 写入点；`/exports` 静态目录已移除。"),
            ("关联需求 / 证据", "RID-G-01/02/04、SRS 3.1.4、BR-50/52/62/64；`server/middleware/auth.js`、`server/routes/tasks.js:303-322,586-612`、`server/app.js:32,46-64`、`server/utils/response.js`。"),
        ]),
        ("ADR-07　结果集物理分表，而非单一 `annotation_sets` 结果容器表", [
            ("约束与目标", "四阶段下存在四类结构相近但生命周期不同的结果集（个人命题版本、唯一命题集、个人关系版本、唯一关系集）；关系端点必须用数据库外键保证“属于基线的唯一命题集”（BR-83、BR-39⑥）；严格隔离生产数据与教学数据（D-12/BR-69）；每文书同一类型只允许一个 `FORMED` 集，修订版本需保留旧集只读。"),
            ("备选方案", "A. 单一 `annotation_sets` 容器表 + `set_type` 区分六类结果 + 共享命题/关系/端点表（少表、复用度高，但端点跨容器很难用真实 FK 约束，状态枚举混用，生产与教学同表隔离弱）；B. 生产结果集物理分表：`annotation_versions/propositions`（个人命题）、`unique_proposition_sets/unique_propositions`（唯一命题）、`annotation_versions(stage='RELATION')/relations/relation_endpoints`（个人关系）、`unique_relation_sets/unique_relations/unique_relation_endpoints`（唯一关系）+ `unique_proposition_revisions`；`AnnotationSet` 仅作领域抽象；教学在 P4 建独立 `teaching_*` 同构表。"),
            ("决策", "选 B（主文 15 张核心表 = 14 张核心 + `unique_proposition_revisions`；其余 12 张业务表 + 1 张可选缓存表入附录）。用 `formed_flag` 生成列 + 唯一索引兜底“每文书至多一个 FORM/一个 FORM 唯一关系集”；用复合外键约束端点与基线集、类型与指南版本一致；共享 `domain` 规则实现单份，F3/F4/教学复用，消除镜像表的双份逻辑风险。"),
            ("接受的代价", "表数量与 DAO 投影略多（个人版与唯一集各一套）；同构结构需要 mapper 与 lint 约束避免漂移；教学表需在 P4 另建（不共享物理表），但复用同一套领域规则与 DTO 载荷。"),
            ("如何检验", "每个 `formed_flag` 唯一索引在每文书仅允许一行 `FORMED`（TC-UC11/12）；`unique_relation_endpoints` 复合外键强制端点属于同一新唯一命题集与唯一关系集（TC-UC12-13 修订后通过）；生产与教学表无交叉读写；`domain` 规则在 F3/F4 行为一致（F3 仅告警、F4 阻断）。"),
            ("关联需求 / 证据", "D2/D3；BR-39/56/82/83/84；RID-F4-12/13；SRS 1.2.3/附录 B；`schema.sql:128-183`（现状仅一套个人版本，无唯一集/修订映射）。"),
        ]),
        ("ADR-08　旧接口 410 与历史数据迁移策略", [
            ("约束与目标", "旧接口 `POST /tasks/:id/adjudicate` 是一次性合并裁定且无成员/独立性校验，与四阶段模型不可无损映射；历史数据（旧任务、标注版本、裁定、导出）需完整保留可追溯（流程不可逆，Q-04/BR-68）；旧代码在 P2 过渡期间不能静默返回错误数据。"),
            ("备选方案", "A. 为旧接口写兼容适配器映射到新分阶段接口；B. 双写；C. 旧接口 P2 起返回 HTTP 410 + `bizCode:'GONE_USE_PHASED_ADJUDICATION'` 并在 `data.replacementEndpoints` 列出新路径，P3 删除旧路由与 `utils/finalVersion.js`；历史数据按 6.9 规则迁移，无法回填的旧裁定 JSON 以 `legacy_decisions_json` 只读存档。"),
            ("决策", "选 C。旧 `labels` 写入、旧任务级成员分配、旧 `/exports` 接口与静态目录同步按下线表返回 410 或移除。"),
            ("接受的代价", "前端旧页面在 P2 期间需同步切换新接口；一次性迁移脚本需严格对账；旧数据中无理由的裁定条目不能伪造迁入 `adjudication_items`（保持审计真实）。"),
            ("如何检验", "迁移对账报告（行数/实体数/哈希/版本文本）；旧接口调用返回 410 且 `replacementEndpoints` 正确；迁移后旧任务可只读查阅，新任务可走完四阶段；旧附件/导出文件经受控下载可访问。"),
            ("关联需求 / 证据", "Q-04、BR-12/64/68、RID-F5-12；`routes/adjudications.js`、`routes/exports.js`、`routes/tasks.js`、`utils/finalVersion.js`。"),
        ]),
    ]
    for title, rows in adrs:
        d.h2(title)
        d.table(["要素", "内容"], rows, widths=[2.6, 14.4], fs=8.5)
