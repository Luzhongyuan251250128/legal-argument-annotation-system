# Round 0 事实基线简报（所有角色共用，只读）

> 用途：供 R1–R5 子智能体在同一事实基础上开展对抗式讨论，避免重复通读与口径漂移。
> 本文件由主控（组长视角）整理，禁止各角色修改；引用外部材料时必须给路径+行号或编号。

---

## 一、任务与评分标准

第 56 组大作业设计文档（P2 体系结构设计 + P3 详细设计），按刘钦老师要求：

> 先用一张图说明系统全貌，再选本组项目中一条核心业务流程展开详细设计。读者应能顺着这条流程看懂系统如何分工、一次请求如何完成，以及为什么这样设计。

评分 5 项，每项 20 分（档案路径：`C:\Users\lenovo\Desktop\资料\大二上\软工二\作业\设计文档\大作业设计文档评分要求.md\大作业设计文档评分要求（含图示）.html`，实际文件名可能为转码乱码，目录内只有一个 `.html`）：

| # | 评分项 | 评分时看什么 |
|---|---|---|
| 1 | 体系结构与模块划分 | 一张架构图说明系统边界、模块职责与外部依赖；可用 UML 包图展示分层、包划分和依赖方向 |
| 2 | 架构选择与理由 | 选一个实际架构决策，结合项目约束或质量目标，说明考虑过什么替代方案、为什么这样选、接受了什么代价；几句话或简短 ADR 即可 |
| 3 | 对象职责与信息隐藏 | 简要类图或职责表列核心对象及关系；选一条业务规则，说明为什么由这个对象负责，规则变化时哪里要改、哪些调用方可以保持不变 |
| 4 | 接口与数据设计 | 沿一条核心流程写出用到的业务层和数据层接口；写清方法名、参数名、参数类型、返回类型，举例说明如何调用、成功和失败各返回什么、读写哪些数据 |
| 5 | 对象协作与验证 | 顺序图或编号步骤走通一次正常流程，再补一种异常或边界情况；说明系统如何处理，以及通过什么返回值、数据或状态判断处理正确 |

给分办法：20 分结合本组项目讲清设计且前后一致；16 分主要内容清楚、少量细节缺失；10 分有图表/文字但看不出关键设计如何用于本项目；0 分未涉及。
明确说明：不要求画齐 C4 或 4+1，不要求列所有类、接口和数据库表；不按篇幅、绘图工具或架构复杂度加减分；使用 UML 时按图类型正确表示依赖/实现/关联/消息；图中方法名与参数应与接口定义一致。
课堂示例：书店退款申请（`assets/refund-case/` 下 4 个 `.puml` + `.svg` + `RefundApplicationDemo.java`），可作为写法参照（ADR-01 格式、职责表、接口签名与 HTTP 响应表、7 个验证场景）。

课堂录音整理（`C:\Users\lenovo\Desktop\课堂录音大作业要求部分ai整理归纳.md`）中与设计相关的要求：
- 设计文档须说明设计决策及其理由；设计元素与 SRS 对应（术语、内容一致），维护需求追踪关系；详细设计可用伪代码说明流程。
- 标注流程应细分为四阶段（录音 §一.3）：标注命题 → 裁定命题 → 标注关系 → 裁定关系，不能只做“标注—裁定”两阶段。
- 数据管理：独立的数据池/数据库；上传文书数据；创建任务时从数据池选择数据。
- 教学辅助系统、AI 辅助标注是可能的后续新增/变更需求，设计应留扩展点。
- 过程证据很重要：需求追踪链（需求→模块/类→代码→测试）、设计决策理由、AI 使用记录都要保留。

---

## 二、已确认决策（用户已拍板，不得推翻）

| 编号 | 决策 | 说明 / 需要联动修改的地方 |
|---|---|---|
| D1 | 保留现有 Node + Express + MySQL + Vue 3 技术栈，不迁 Spring Boot | 同步修改 SRS 2.4/3.4 中的“Spring Boot”，写 ADR 说明替代方案与代价 |
| D2 | 采用四阶段流程：标注命题 → 裁定命题 → 标注关系 → 裁定关系 | 现有用例 v1.0 与 SRS v1.1 写的是“命题、关系都标注完再裁定命题→裁定关系”；关系标注的基线将从“个人定版命题”改为“唯一命题集”，需列出对 UC-06～UC-12、SRS 状态机与状态词的连锁改动 |
| D3 | 任务-文书粒度与需求/ERD 一致：独立数据池（documents），任务可含多份文书，每份文书独立分配标注/裁定人员并有独立状态 | 现有数据库 `tasks` 一表兼任任务+文书、一任务一文，需拆分与迁移 |
| D4 | 设计文档定位为“现状基线 → 目标架构 + 分期改造路线” | 覆盖评分五节，附现状迁移清单与需求追溯；文档不能只描述旧代码，也不能脱离代码空谈 |

用户已同意的口径（讨论中按此推进，不再列为开放问题）：
- 指南版本默认以 **v1.2** 为准（文件名 v1.2 / 内页 v1.1 冲突按 v1.2 处理；旧文档里的 v1.1 写法在设计文档统一改为 v1.2 并注明依据）。
- 10% 颗粒度差异度：**实现**，给出算法与判定主体方案，具体参数可标 TBD。
- 讨论过程落盘保存，作为课程要求的 AI 使用过程证据。
- 保留独立红队评审 R5（模拟老师/助教）。

---

## 三、证据基线索引（所有角色自行读取核实）

### 3.1 现有仓库（架构基础）
根目录：`C:\Users\lenovo\Desktop\legal-argument-annotation-system`
- 提交记录：`666711a Initial commit`、`a630b8e docs: 初始化需求文档、标注指南与原型`、`5550cc8 feat: 导入论证标注工作台前后端源码与数据库脚本`（三个提交都在 2026-10-18，之后无提交）。
- 技术栈：Node 18+、Express 4、MySQL（mysql2 连接池，10 连接）、JWT（7d）、bcryptjs、multer、mammoth（docx）、unpdf（pdf）、exceljs、cors。前端 `frontend/index.html` 单文件（Vue 3 CDN + axios，7405 行）；`prototype/index.html` 为早期静态稿（4903 行）。
- 目录：`database/{schema.sql,reset.sql}`、`server/{app.js,db.js,middleware/auth.js,routes/*.js,utils/*.js}`、`docs/{setup.md,requirements/requirements-by-phase.md,reference/annotation-guideline-v1.2.pdf}`、`frontend/`、`prototype/`。
- 后端路由（10 个文件）：
  - `auth.js`：POST `/auth/login`、`/auth/logout`、`/auth/register`；GET `/auth/me`
  - `users.js`：GET `/users`；PUT `/users/me`、`/users/me/password`；POST `/users/me/deactivate`
  - `labels.js`：GET/POST `/labels`；DELETE `/labels/:code`
  - `tasks.js`：GET `/tasks`、`/tasks/:id/labels`、`/my-tasks`（内部转 `/tasks/my`）；POST `/tasks`、`/tasks/:id/reset`、`/tasks/bulk-assign`、`/tasks/bulk-adjudicators`；PUT `/tasks/:id`、`/:id/assignees`、`/:id/adjudicators`
  - `annotations.js`：GET/PUT `/tasks/:id/annotations`；POST `/tasks/:id/annotations/submit`；GET `/tasks/:id/final`、`/tasks/:id/review`
  - `adjudications.js`：POST `/tasks/:id/adjudicate`（模式 version/reject/relabel/expert，事务内调用 `utils/finalVersion.js` 重建最终版并回写 `tasks.adjudicated/final_annotation_version_id`）
  - `documents.js`：POST `/documents/parse`（multer 上传解析）、`/documents/extract-reason`
  - `exports.js`：POST `/exports`（JSON/Excel/SVG 生成并写 `exports` 表）；静态目录 `/exports` 下载
  - `teaching.js`：GET/POST `/teaching/practice`
  - `admin.js`：GET `/admin/users`、`/admin/audit-logs`；PUT `/admin/users/:id/creator`；POST `/admin/...`（约第 170 行，权限授予类）
- 中间件：`authRequired`（JWT 校验 + users.status=1）、`creatorRequired`（roles 含 creator 或 admin）；`admin.js` 内部有 `requireAdmin`。**注意：annotations/adjudications/labels/exports 等路由目前只挂 `authRequired`，未见细分的标注/裁定/指南管理员校验**。
- 数据库 12 张表（`database/schema.sql`）：`users`（roles JSON：admin/creator/annotator/adjudicator；teaching_role ENUM teacher/student；同一账号表）、`tasks`（一表含任务+文书：source_text/reason_text/reason_start/reason_end/labels_json/is_created/annotation_submitted/adjudicated/final_annotation_version_id）、`task_assignees`（task_id+user_id，无文书维度）、`task_adjudicators`（**每任务至多 1 名裁定者** unique task_id）、`labels`（全局标签表 code 唯一，含 GM-L/I/U/M/O、SM-C 等 10 行）、`annotation_versions`（task_id+annotator_id+version_no，status draft/submitted/final/rejected）、`propositions`（annotation_version_id、prop_code、text、primary/secondary_label、start_index/end_index、pos_x/pos_y、sort_order）、`relations`（annotation_version_id、rel_code、type CHAR(1) CHECK S/A/M/J/I、endpoints JSON、expression VARCHAR）、`adjudications`（task_id+adjudicator_id 唯一、decisions_json、final_annotation_version_id）、`exports`（filename、format、guideline_version、download_url、created_by）、`teaching_practices`（title/description/source_text/standard_annotation_json/published_by/published_at）、`audit_logs`（user_id/action/entity_type/entity_id/payload/created_at）。
- 现有实现特征（讨论时作为“现状”，不要误当目标）：
  - `utils/extract.js`：按案例类型（guiding/reference/ordinary）定位“本院认为”到“判决如下/裁定如下/综上”等标记，返回 start/end（JS 字符串索引即 UTF-16 码元）。
  - `utils/finalVersion.js`：把 `decisions` 逐项应用重建最终版本；`parseRelationValue` 仅解析 `S/A/J/M/I(p数字,...)` 形式的命题端点，**不支持嵌套关系节点作为端点、不支持关系端点表、无判重键**。
  - 审计日志只在极少数位置写入（如 `admin.js` 权限变更约 94/206 行、`tasks.js` 约 446 行任务重置）。
  - CORS 默认 `*`；`express.json({limit:"10mb"})`；初始管理员 `admin/123456`。
  - 无任何测试、无 CI、无 lint 配置；`frontend/index.html` 单文件 7405 行。
  - 后端代码量：`routes/` 共约 2900 行，`utils/` 600 行，其余 ~200 行。

### 3.2 需求阶段材料（设计必须与其对齐，冲突要显式列出并说明处理）
根目录：`C:\Users\lenovo\Desktop\资料\大二上\软工二\作业`
- 用例文档源（`用例/`）：
  - `00_编写规范与术语约定.md`：模板 17 字段；状态词表（任务 8 态：草稿/待标注/标注中/待命题裁定/待关系裁定/已裁定/已导出/已终止；命题个人 未提交/已个人定版；命题裁定 未裁定/采纳/未采纳/裁定人补充；唯一命题集 未形成/已形成；关系个人 未提交/已提交/待重标；关系唯一 未形成/已形成）；12 条硬口径；编号规则（UC-01…UC-18 含 UC-03.1，UC-04 废弃；BR-01…BR-87，BR-85/86 空号；TC-UC{编号}-{两位序号}）。
  - `07_第2章_系统概述与边界.md`：两子系统定位、范围外（账号/班级管理/文书来源/模型训练/消息渠道/审计后台）、6 角色定义、角色×用例权限矩阵。
  - `01_F1-F2_指南管理与任务管理.md`：UC-01、UC-02、UC-03、UC-03.1、UC-05（BR-01～BR-20）。
  - `02_F3-F4_命题关系标注与版本对照.md`：UC-06、UC-07、UC-08、UC-09、UC-10（BR-21～BR-47、BR-83、BR-87）。
  - `03_F4-F6_裁定输出与教学支持.md`：UC-11～UC-18（BR-48～BR-80、BR-81、BR-82、BR-84）。
  - `04_结构部分_用例图与用例列表.md`：总图+6 局部图、用例列表、关系总览。
  - `05_需求冲突与默认口径.md`：Q-01～Q-06、D-01～D-10、范围外 6 条。
  - `06_追溯矩阵.md`：来源需求 34+7+18 条、覆盖缺口 10 项、用例→模块建议包名（`guide / task / annotation / adjudication / export / teaching`）与测试编号前缀、答辩抽题示例。
  - 交付物：`法律论证标注与教学支持系统_用例文档_v1.0.docx`（最新，443KB）。
- SRS 源（`需求/`）：
  - `00_SRS决策记录.md`：D1–D12（RID 主键、BR 不重编、第 8 章入附录 C、班级管理外部提供、教学只列差异不判对错、导出格式分列、字符索引 UTF-16 码元闭开区间 `[start,end)`、教学权限 teacher/student + class_id、标注/裁定不得兼任等）。
  - `_src/01_引言与总体描述.md`：LAAS 定位、范围、外部实体、约束（2.4 写 Vue3+Spring Boot+MySQL，与现有代码冲突，按 D1 改）、权限矩阵 2.7。
  - `_src/02_功能需求_F1-F3.md`：3.1 接口清单（I-AUTH-01、I-CLASS-01、I-FILE-IN-01/02、I-DB-01、I-EXPORT-PROD-01、I-EXPORT-TEACH-01、I-NOTIFY-01、I-LOG-01）、通信约束（REST+JSON、HTTPS、幂等、错误码 401/403/409/422）；F1 12 条 RID、F2 17 条、F3 17 条。
  - `_src/03_功能需求_F4-F6.md`：F4 14 条、F5 12 条、F6 20 条（三小节）。
  - `_src/04_非功能与附录ABC.md`：3.3 性能指标（导入解析≤30s、单文书≤5s、批量20份≤60s、框选高亮≤300ms、关系提交≤2s、图示首帧≤3s、并排裁定首屏≤3s、导出≤60s、班级统计≤5s、200 并发、字符索引一致性 100%）、3.4 约束、3.5 质量属性、3.6 全局 RID-G-01～08（含 9 类审计事件）、附录 A 追溯矩阵（100 条 RID）、附录 B 数据字典（17 个概念实体：用户/角色/班级/裁判文书/指南版本/要素类型/关系类型/知识点/练习/练习题/标注结果/命题/关系/关系端点/图示布局/比对结果/差异项）、附录 C（Q、D-01～D-15、范围外 7 条、TBD-01～10）。
  - `_src/05_附录D_图示.md`：用例图、顺序图、ERD 引用与说明。
  - 交付物：`第五十六组_法律论证标注与教学支持系统_软件需求规格说明书_v1.0.docx`（最新，42 页、100 条 RID）、`..._v1.1_评审修订.docx`。
- 个人作业（`第一次作业/`）：
  - 顺序图：`个人作业/法律论证标注系统_顺序图_卢忠源.docx`（3 张：标注主流程系统顺序图、关系标注详细顺序图、任务创建详细顺序图）+ `个人作业/图/*.png`。
  - ERD：`第二次个人作业/法律论证模型教学辅助模块_ERD_卢忠源.docx`（16 实体、21 联系，含 5 步构建、3NF 检查、设计决策 D1–D7）+ `图/ERD图1_全局ERD.png`、`ERD图2_核心子域.png`。
- 总览：`作业/00_作业总览与修订方案.md`（作业全景、P0/P1/P2 问题、修订方案、答辩检查清单）。

### 3.3 关键业务规则（设计必须能落到对象/接口，不要只抄）
- BR-01/02：仅系统管理员管理指南；已发布版本不可改，只能新增版本，被引用随任务锁定。
- BR-09/10/50：一份文书多人独立标注互不可见；成员须具备角色、拒绝重复分配；同一任务同一文书不得既标注又裁定。
- BR-14/15/21/22/23/24：标注范围限裁判理由；只截取不改写；命题不重叠（端点相接不算）；类型来自所绑指南版本。
- BR-29/30/31：个人定版快照只读；先定版再标注关系；重开需授权。
- BR-37/38/39/40/41：关系可嵌套、关系节点可作为端点；实时图示、双向联动；唯一性按版本内判重（S/A 有序源+目标+类型；J/M/I 元数+无序端点集+类型；J/M 并存人工二选一）；图元语义固定。
- BR-44/45/47：只并排展示，系统不判定差异；单版本也走裁定；全程只读。
- BR-50/51/52：独立性；裁定人可采纳/重标/合并/新建；裁定记录人/时间/版本/理由，动作驱动理由≥10 字。
- BR-82/84/87：裁定中命题变更只重校验涉及关系；唯一命题集形成后按字符区间映射个人命题，失败标“待重映射/待重标”，范围内未清零阻断整单；命题角色由关系推导，F3 提示、F4 硬阻断。
- BR-58/59/60：专家是线下角色，不配置账号权限；争议条目“待回填”；超时只挂起不自动流转。
- BR-61～65：仅“已裁定”可导出；只读快照；格式 PNG/JPG/SVG + Excel/JSON（JSON 必含字符索引）；导出记录只增不删；重复导出复用快照。
- BR-69～80：教学两角色隔离；标准答案来源与版本化；临时副本；机器只列差异不判对错；教师复评双轨；统计口径可配置并明示。
- 用户已定：10% 差异度要实现（给出算法与判定主体方案，参数可 TBD）；指南版本默认 v1.2。

---

## 四、本次讨论的产出目标

1. 形成经得起 5 项评分标准与需求追溯检验的设计方案：
   - 目标架构图（前端/接口/服务/数据层 + 6 业务模块 + 公共 kernel + 外部依赖）与现状路由映射；
   - 核心 ADR（至少覆盖：保留 Express 不迁 Spring Boot、模块化单体、任务/文书分离与数据池、四阶段状态机、指南版本化、关系与图示、权限与职责分离、快照与幂等；可增删）；
   - 核心对象职责与信息隐藏（含 2 条业务规则归属分析）；
   - 目标实体模型与核心表 DDL（保留/改造/新增）；
   - 沿选定核心流程的业务层/数据层接口签名、调用示例、成功/失败返回、读写表；
   - 设计级顺序图/编号步骤 + 正常/异常验证场景表；
   - RID/UC/BR → 模块 → 接口 → TC 追溯矩阵片段；
   - 分期改造路线与风险。
2. 显式列出 D2 / D3 / D1 对现有用例 v1.0、SRS v1.1 的联动修改清单（条目级）。
3. 每条意见必须带证据（路径+行号或编号），冲突要列选项与影响，禁止空话。

## 五、讨论纪律

- 所有子智能体只读原始材料；只在 `作业\设计文档\_debate\` 下写自己的轮次文件，不修改仓库与既有作业文件。
- 不写任何提示词注入内容；不编造未读到的文件内容；不确定的标“待核实”。
- 每份产物用中文、结构化 Markdown、多用表格；控制篇幅，重点是可执行的决策而非散文。
- 主动自曝本方案最薄弱的 3 个假设，供对手攻击。
