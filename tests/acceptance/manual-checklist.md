# tests/acceptance/manual-checklist.md —— 手测检查表（P1–P4；步骤唯一来源 `docs/specs/frontend-dev.md` §6）

> 角色：qa-verify 维护（`tests/acceptance/` 归本角色）。**本文件不是 §6 的第二来源**，不改写 §6 原文；
> 步骤引用固定写法（DOC-Q2）：“步骤见 `docs/specs/frontend-dev.md` §6；执行结果以 qa-verify 报告与前端提交说明为准”。
> 结论口径：`skip` / 计划手测 / mock 走查 **一律不计通过**；浏览器真机手测**未执行**的条目在“实际/结果”列如实标
> `未执行（待补）`，不写“通过”。
> 记录环境：Node v24.18.0 / npm 12.2.1；MySQL `26.7.0`（`MySQL Community Server - GPL`），测试库 `argument_annotator_v2_test`；
> 本文件登记日期 2027-01-01（P4 收尾，qa-verify）；**本轮未启动后端/浏览器做真机手测**。

## 0. 前置与造数（手测执行前）

| 项 | 命令 / 造数 | 备注 |
|---|---|---|
| 测试库引导 | `npm --prefix tests run db:bootstrap`（27 表 + 种子：admin #1 / 指南 v1.2 #1） | 输出 `DDL source: database/schema_v2.sql sha256=5f53fc12…` |
| 生产基线夹具 | `node -e` 调 `tests/db/fixtures.js` 的 `setup('A'|'Aprime'|'B'|'C')`（或 `setupVariant('final')` 等） | 固定 id 见 `tests/fixtures/ids.js` |
| 教学底座 | 同上执行 `tests/db/teaching-fixtures.js#setupTeaching()`（bootstrap → `teaching_schema.sql` → `00_seed_base.sql` → `teaching_demo.sql`） | 班级 #1/#2、成员 #1–#8（教师 #21/#1；学生 #8/#11/#12 在 class1，#31/#99 在 class2）、知识点 #1–#5 |
| 后端启动 | 仓库根 `node server/app.js`（→ `http://localhost:3000`）；`.env` 指向测试库（`DB_NAME=argument_annotator_v2_test`，`JWT_SECRET` 非空） | 前端静态托管：`frontend/dist/index.html` 存在 → 托管 `frontend/dist`，否则回退 `frontend/` |
| 前端 | `npm --prefix frontend ci --no-audit --no-fund` → `npm --prefix frontend run build`（产物 `frontend/dist`）或 `npm --prefix frontend run dev`（Vite dev/proxy） | 手测一律 **mock 关闭**（默认关；`?mock=0` 显式关闭），`mock` 走查不作验收证据 |
| 账号 | admin `admin/123456`；夹具用户（`00_seed_base.sql`）口令明文 `test123456`：`creator`(#8)、`annotator11`(#11)、`annotator12`(#12)、`adjudicator21`(#21，教师)、`dual31`(#31，class2 学生)、`adjudicator99`(#99，class2 学生) | 教学角色由 `users.teaching_role` 决定（#21/#1=teacher；其余=student） |

## 1. 手测条目（对齐 `docs/specs/frontend-dev.md` §6 原文；结果列均为未执行，待补）

| 阶段 | 条目（步骤见 `docs/specs/frontend-dev.md` §6；执行结果以 qa-verify 报告与前端提交说明为准） | 前置（测试库 + 基线/造数） | 预期（对齐 §6 原文） | 实际 | 结果 | 证据路径 | 执行人 | 日期 |
|---|---|---|---|---|---|---|---|---|
| P1 | 登录 → 创建任务/文书 → 标注 → 保存/提交 → 裁定 → 导出 → 结果查阅，与改动前一致，控制台无新报错；`?mock=1` 默认关闭零影响、显式开启出现 `mock-banner` | bootstrap 种子 + 夹具 A（旧链路）；admin/creator/annotator/adjudicator 账号；后端 `node server/app.js` + 浏览器 | 全链路可走通、控制台无新报错；mock 默认关闭无 `mock-banner`、`?mock=1` 出现 `mock-banner` | — | 未执行（待补） | 自动侧：`tests/e2e/uc12/*`、`tests/unit/kernel/*`、`frontend/tests/*`；真机证据：无 | 待执行（qa/lead） | 2027-01-01 登记 |
| P2 | 命题框选 → 草稿（`baseVersion`）→ 定版（`Idempotency-Key`）→ 第二标注人 → 命题裁定并提交 → 唯一命题集 → 关系标注（含嵌套端点）→ 关系提交 → 文书态流转为待关系裁定；单版本可走通；迟到提交 409 展示原因；布局保存/重开一致；标签只读 `v1.2`/`SM-C` 无内嵌写按钮；多文书任务按 `taskDocuments[]`/`docState` 展示；旧写接口清零后 P2 写批 410 不误伤保留页 | 夹具 A/A′/B（`tests/db/fixtures.js#setup`）或按 §6 造数；两标注人 #11/#12 + 裁定人 #21 | 见上述条目；旧写批 410、保留页不报错 | — | 未执行（待补） | 自动侧：`tests/integration/*`、`tests/e2e/uc12/*`、`tests/contract/legacy-410.test.js`；真机证据：无 | 待执行（qa/lead） | 2027-01-01 登记 |
| P3 | 关系裁定工作台草稿 →（阻断项清零）→ 提交 → 文书态流转为已裁定；`PENDING_RELABEL`/`PENDING_TIE`/`PENDING_EXPERT` 未清零 409 并列出 `blockingItems`；修订唯一命题集（`changeReason≥10`）与专家登记/回填/撤回可走通；无导出权看不到导出入口且直接请求 403 `FORBIDDEN_CANNOT_EXPORT`；未全部裁定导出 409；重复导出复用快照并新增记录；只读查阅无编辑入口；P3 读/导出批 410 不触发旧报错 | 夹具 B/C 或 `setupVariant('final'|'revision')`；账号 #21/#31/#99/#12 等 | 见上述条目 | — | 未执行（待补） | 自动侧：`tests/e2e/uc12/*`、`tests/e2e/uc11/TC-UC11-10`、`tests/e2e/uc14/TC-UC14-12/13`、`tests/contract/http-probe.test.js`；真机证据：无 | 待执行（qa/lead） | 2027-01-01 登记 |
| P4 | 教师端：进入「教学支持系统」→ 新建练习草稿（标题/说明/标准答案来源/指南版本/截止/重做次数/classId）→ 打开详情确认标准答案版本（命题/关系/空关系声明）→ 发布（`Idempotency-Key`，重复发布 `replayed:true`） | 教学底座（`setupTeaching()`，教师 #21 → class1）；后端 `node server/app.js` + 浏览器（mock 关闭） | 见上述流程；机器差异**无对错/得分**；重复发布 `replayed:true` | — | 未执行（待补）；自动等价断言已覆盖：`tests/e2e/teaching/TC-UC16-03/04/05/06/07.test.js`（6 文件 22 项全通过） | 自动：`tests/e2e/teaching/`；真机证据：无 | 待执行（qa/lead） | 2027-01-01 登记 |
| P4 | 学生端（无生产角色学生）：仅见「教学支持系统」入口 → 打开已发布练习 → 原文框选取区间新增命题 + 关系编辑（含嵌套端点）+ 无关系声明（理由去空白 ≥10 字）→ 提交（差异条目列出，**无对错/得分**） | 教学底座；教师先发布 class1 练习；学生 #8/#11/#12（class1）或 #31/#99（class2） | 无生产入口与 `guide-manage`；提交成功并列出差异，无对错/得分 | — | 未执行（待补）；自动等价断言已覆盖：`tests/e2e/teaching/TC-UC17-01/02/04/07/08`、`TC-UC16-06/2`（学生不可见他班练习） | 自动：`tests/e2e/teaching/`；真机证据：无 | 待执行（qa/lead） | 2027-01-01 登记 |
| P4 | 教师端“作答与复评”查看机器差异（只列差异不判对错）并保存复评（人工结论与机器差异双轨并存） | 已发布练习 + 学生提交（同上） | 双轨留存；复评后学生可见反馈 | — | 未执行（待补）；自动等价断言：`TC-UC17-08/2`、`TC-UC18-02`（`TC-UC17-08/3` 通过：详情 `mySubmissions[].latestReview` 已回显且不含 `reviewerId`） | 自动：`tests/e2e/teaching/`；真机证据：无 | 待执行（qa/lead） | 2027-01-01 登记 |
| P4 | 教师端“统计与导出”查看四维统计与口径声明并导出 CSV/PDF | 已发布练习 + 提交 + 复评 | 四维统计 + 口径回显；CSV（UTF-8 BOM，中文）/PDF（英文 base14）可下载 | — | 未执行（待补）；自动等价断言：`TC-UC18-03/1/2`（CSV/PDF 字节与审计在 `tests/e2e/teaching/TC-UC18-03.test.js`） | 自动：`tests/e2e/teaching/`；真机证据：无 | 待执行（qa/lead） | 2027-01-01 登记 |
| P4 | 下架练习后学生端入口置灰、历史提交只读；登录页无“免密/任意密码”文案；独立指南管理页可用；`npm --prefix frontend run build` 成功且 `frontend/dist` 可部署（同域 `API_BASE=''`） | 同 P4 流程 | 入口置灰 + 历史只读；无免密文案；build 产物可部署 | — | 未执行（待补）；自动/构建侧：`TC-UC16-07`、`frontend run build`（60 modules → `dist/index.html` 132.28 kB + `dist/assets/index-CYxVQSby.js` 412.70 kB） | 自动：`tests/e2e/teaching/TC-UC16-07.test.js`、`tests/acceptance/evidence-P4.md` | 待执行（qa/lead） | 2027-01-01 登记 |
| 字符索引 1 | 框选原文片段保存后 `source.slice(start,end) === text`（UTF-16 `[start,end)`），含 emoji/生僻字文本时长度与 `textLengthUtf16`、`/documents/parse` 一致；`"😀".length===2`、`"a😀b"` emoji 为 `[1,3)` | 夹具 A（documents #1 33 码元）+ 浏览器框选 | 切片严格相等；长度一致 | — | 未执行（待补）；自动等价：`tests/frontend/charIndex.test.mjs`（L5-01～06，含旧文书 11 命题 0 切片漂移）、`tests/unit/domain/charRange.test.js`、`frontend/tests/charIndex.test.mjs` | 自动：`tests/frontend/charIndex.test.mjs`；真机证据：无 | 待执行（qa/lead） | 2027-01-01 登记 |
| 字符索引 2 | 相邻区间 `[a,b)`+`[b,c)` 允许；重叠/空区间/越出理由区间（`start<reasonStart`、`end>reasonEnd`、`end=reasonStart`、`end=reasonEnd+1`）被拒并定位命题（BR-21/23；422 `data.issues`） | 夹具 A 或教学练习 | 被拒并定位；422 形状按 §4.3 | — | 未执行（待补）；自动等价：`tests/e2e/teaching/TC-UC17-02/2`、`tests/e2e/uc12/*`（422 形状） | 自动：`tests/e2e/teaching/TC-UC17-02.test.js`；真机证据：无 | 待执行（qa/lead） | 2027-01-01 登记 |
| 字符索引 3 | 旧标注数据在标注页/结果页高亮位置正确（浏览器侧）；纯 Node 回归 `database/fixtures/legacy-docs.sample.json` 0 切片漂移 | `legacy-docs.sample.json`（documentId 9001–9003）+ 夹具 A | 高亮位置正确（浏览器）；0 切片漂移（Node） | — | 未执行（待补，浏览器侧）；Node 回归已自动覆盖（0 切片漂移） | 自动：`tests/frontend/charIndex.test.mjs#L5-06`、`frontend/tests/charIndex-regression.test.mjs`；真机证据：无 | 待执行（qa/lead） | 2027-01-01 登记 |
| 字符索引 4 | 全文检索（`doSourceSearch`）与图示定位同一偏移换算，无 ±1 漂移；旧页高亮手工核对 | 夹具 A/C + 浏览器 | 无 ±1 漂移 | — | 未执行（待补） | 自动侧：`L5-05 findAllRanges`；真机证据：无 | 待执行（qa/lead） | 2027-01-01 登记 |
| 图示交互 1–5 | 图元语义固定；缩放 25%–400%；平移/拖拽回写后刷新一致、`layoutVersion` 失配 409；点击图元定位；F4 失败按 6 个 `failedChecks` 定位并展示 `traceId`；只读/无编辑权不可拖拽保存 | 夹具 B/C 或 `c_tc_uc12_*` 变体；浏览器 | 见 §6「图示交互验证点 1–5」原文 | — | 未执行（待补） | 自动侧：`tests/unit/domain/diagram.test.js`、`tests/e2e/uc12/TC-UC12-04a/04b/04c/16/17`、`frontend/tests/diagramLayout.test.mjs`；真机证据：无 | 待执行（qa/lead） | 2027-01-01 登记 |
| 视觉与角色权限 | 四类生产角色 + 教学角色导航入口与 `allowedViews` 一致；越权服务端 403 兜底并展示明确提示；导出入口按 `/auth/me.canExport` 显隐；裁定工作台不出现独立冲突可用入口（403 `FORBIDDEN_INDEPENDENCE`）；三栏列宽可调、空/错误/只读态齐全 | 全部夹具用户（口令 `test123456`）+ admin；浏览器 | 见 §6「视觉与角色权限」原文 | — | 未执行（待补） | 自动侧：`tests/e2e/teaching/TC-UC17-01`（角色/跨班 403 矩阵）、`tests/e2e/uc12/TC-UC12-08`；真机证据：无 | 待执行（qa/lead） | 2027-01-01 登记 |

## 2. 四类角色 + 教学角色手测清单（供 lead/qa 执行；本轮未执行）

| 账号形态 | 入口与视图（预期） | 关键 `data-testid` | 预期（对齐 `frontend-dev.md` §6.1 C） | 实际/结果 |
|---|---|---|---|---|
| 管理员 admin（`roles=['admin','creator']`、`teaching_role='teacher'`） | 两套系统入口均在；标注系统可写指南/用户管理/审计；教学端教师 | `choice-annotation-system`、`choice-teaching-system`、`teach-teacher` | 指南写可用；导出受 `canExport` 控制；教学端可建/发布/下架、复评、导出统计 | 未执行（待补） |
| 创建者 creator（#8，`roles=['creator']`、`teaching_role='student'`） | 标注系统：创建任务/已创建任务/导出/指南只读；教学端学生（class1） | `task-create-submit`、`teach-student` | 成员按文书维护；导出按 `/auth/me.canExport`；只见本班已发布练习 | 未执行（待补） |
| 标注员 annotator（#11/#12） | 标注系统：我的任务→命题/关系标注；教学端学生（class1） | `my-tasks`、`task-row-<taskDocumentId>`、`prop-pane`、`rel-pane` | 只看到被分配文书；无导出入口；教学作答提交可见差异（无对错/得分） | 未执行（待补） |
| 裁定员 adjudicator（#21，`teaching_role='teacher'`；#99 `teaching_role='student'`） | #21 标注系统裁定 + 教学端教师（class1）；#99 教学端学生（class2） | `adj-workspace`、`teach-teacher`、`teach-student` | 独立性冲突 403 `FORBIDDEN_INDEPENDENCE`；#21 仅见 class1 教学练习 | 未执行（待补） |
| 学生（`roles=[]`、`teaching_role='student'`，如 #31） | 仅教学系统入口；无标注系统入口与 `guide-manage` | `choice-teaching-system`、`choice-student-only-hint`、`teach-student-no-production` | 只见 class2 已发布练习；差异无对错/得分；可见教师复评结论 | 未执行（待补） |

## 3. 结论

- **全部浏览器真机手测条目：未执行（待补）**（本轮无后端常驻进程 + 浏览器环境；自动等价断言与 L5/前端构建结果见 `tests/acceptance/evidence-P4.md`）。
- 本表只作阶段验收补充，不替代自动化 TC 通过声明；`未执行` 不计通过；`mock` 走查（`?mock=1`）不计验收证据。
