# QA 证据包 · P4（教学与前端收尾 / 最终质量门；按 DOC-Q5 字段）

> 归档：qa-verify，2027-01-01（P4 最终复核：GAP-027/028/029 修复后）。本文件只记录**实际执行过的命令与结果**；
> `skip` / 未执行 / mock 走查不计通过。
> **结论先行：最终全量门禁（严格串行）全部绿** —— `db:bootstrap` exit 0（`tables=27/27`）；`test:unit` **150 pass**；`test:db` **48 pass**；
> `test:integration` **44 pass**；`test:contract` **53 pass**；`test:e2e` **88 tests / 88 pass / 0 fail / 0 skip（exit 0）**；
> `test:frontend` **6 pass**；`lint` 0 errors / 31 warnings（exit 0）；`depcruise` 0 errors / 0 warnings / 1 info（92 modules / 146 deps，exit 0）；
> `npm --prefix frontend ci` exit 0；`test` **174 pass / 2 todo / 0 fail**；`run check` **59 文件 0 失败**；`run build` exit 0；
> 收尾 `db:bootstrap` 确认测试库为 bootstrap 态（27/27）。**GAPS：GAP-001～029 全部 CLOSED**（GAP-027/028/029 本轮经 backend 修复后复核关闭；GAP-010 P4 收尾关闭）。

## 1. 批次标题

- 日期：2027-01-01（P4 实跑；GAP-027/028/029 修复后最终复核）。
- 代码基线：HEAD `445c38e` + P4 工作区改动（db/backend/frontend/kernel/docs 已交付）；qa 本轮只改 `tests/**` 与 `docs/specs|plans/qa-verify.md`。
- 对应分期 / UC：P4（T11 教学 E2E + L5 `.mjs` + 前端 ci/test/check/build + 可选缓存 28 表；T12 GAPS 收尾与验收证据包）。
  UC-16（练习设计与发布：TC-UC16-03/04/05/06/07）、UC-17（完成标注练习并提交：TC-UC17-01/02/04/07/08）、
  UC-18（评阅练习与学情统计：TC-UC18-01/02/03/04）；另含 P4 路由/隔离边界（旧 `/teaching/practice` 404）与静态托管。

## 2. 执行环境

| 项 | 实值（脚本输出原文口径） |
|---|---|
| Node / npm | `v24.18.0` / `12.2.1`（Windows，Git Bash） |
| MySQL | `SELECT VERSION()` = `26.7.0`；`@@version_comment` = `MySQL Community Server - GPL`；`@@sql_mode` 含 `STRICT_TRANS_TABLES`（CI `mysql:8.4`） |
| 测试库 | `argument_annotator_v2_test`（本轮由 qa 独占、db/backend 已停手；全部命令**严格串行**；收尾回到 bootstrap 态 27 表） |
| DDL 源 | `database/schema_v2.sql`，`sha256=5f53fc12e7dcae2dafcfff50d6597716bd950c77bb35b3f22960f9a3b7d91b63`（附录 B 27 表；可选缓存 `database/schema_v2_optional_cache.sql` → 28 表） |
| 教学 DDL / 夹具（P4 新增） | `database/teaching_schema.sql`（15 张 `teaching_*`；与生产表零 FK 交叉；`CREATE TABLE IF NOT EXISTS` 幂等）、`database/fixtures/teaching_demo.sql`（纯数据 `INSERT IGNORE`：班级 #1/#2、成员 #1–#8、知识点 #1–#5） |
| 加载顺序（教学底座） | bootstrap（`schema_v2.sql`，27 表 + 种子）→ `teaching_schema.sql`（库名 token 替换 → +15 = 42 表）→ `00_seed_base.sql` → `teaching_demo.sql`；`cleanupTeaching()` 重新 bootstrap 回到 27 表（无 `teaching_*`） |
| 环境变量（仅名称） | `TEST_DB_HOST / TEST_DB_PORT / TEST_DB_USER / TEST_DB_PASSWORD / TEST_DB_NAME / JWT_SECRET`（本地被忽略的 `tests/.env`；不打印凭据） |
| 前端构建 | Vite `6.4.6`（`npm --prefix frontend ci --no-audit --no-fund` 装 14 包） |

## 3. 命令与结果（2027-01-01 最终全量门禁，仓库根，严格串行）

| # | 命令 | 结果 | 退出码 | 备注 |
|---|---|---|---|---|
| 1 | `npm --prefix tests run db:bootstrap` | `bootstrap OK database=argument_annotator_v2_test tables=27/27 seed: users=1 admin#1 guideline#1(v1.2/PUBLISHED) element_types=12 relation_types=5` | 0 | `DDL source: database/schema_v2.sql sha256=5f53fc12…` |
| 2 | `npm --prefix tests run test:unit` | **150 pass / 0 fail / 0 skip** | 0 | L1 12 文件（P4 kernel `granularity` +4：146 → 150） |
| 3 | `npm --prefix tests run test:db` | **48 pass / 0 fail / 0 skip** | 0 | P3 41 + P4 新增 `db/teaching-ddl.test.js` 7 项 |
| 4 | `npm --prefix tests run test:integration` | **44 pass / 0 fail / 0 skip** | 0 | P3 基线未回退 |
| 5 | `npm --prefix tests run test:contract` | **53 pass / 0 fail / 0 skip** | 0 | static-rules 7 + http-probe 13（+2 静态托管）+ legacy-410 33（#14 增补 404 精确断言） |
| 6 | `npm --prefix tests run test:e2e` | **88 tests / 88 pass / 0 fail / 0 skip** | **0** | P3 26 个 TC 文件 42 项 + P4 教学 15 个文件 46 项**全部 pass**（GAP 修复后） |
| 7 | `npm --prefix tests run test:frontend` | **6 pass / 0 fail / 0 skip** | 0 | 1 个文件 `tests/frontend/charIndex.test.mjs`（L5：FE↔BE 共享向量 + 旧文书回归 11 命题 0 切片漂移） |
| 8 | `npm --prefix tests run lint` | `0 errors / 31 warnings` | 0 | `tests/` 0 problems；warnings 全为 `server/` 旧路由/工具基线 |
| 9 | `npm --prefix tests run depcruise` | `0 errors / 0 warnings / 1 info`（92 modules / 146 dependencies） | 0 | info = `server/domain/types.js` no-orphans |
| 10 | `npm --prefix frontend ci --no-audit --no-fund` | `added 14 packages`（esbuild postinstall 被 npm allowScripts 拦截，`@esbuild/win32-x64` 已落地） | 0 | 锁文件生效 |
| 11 | `npm --prefix frontend test` | **174 pass / 2 todo / 0 fail / 0 skipped**（tests 176） | 0 | 2 个 `test.todo`（P1 DOM 渲染偏移、P3 只读查阅缺口）**不计通过** |
| 12 | `npm --prefix frontend run check` | `共检查 59 个文件，失败 0 个` | 0 | — |
| 13 | `npm --prefix frontend run build` | `✓ 60 modules transformed` → `dist/index.html 132.28 kB` + `dist/assets/index-CYxVQSby.js 412.70 kB` | 0 | 静态托管优先分支实测生效（`resolveFrontendStaticRoot()` → `frontend/dist`；`GET /` 200 html） |
| 14 | （收尾确认）`npm --prefix tests run db:bootstrap` | `tables=27/27` | 0 | 测试库收尾为 bootstrap 态（27 表 + 种子） |

### 3.1 P4 新增 db 门禁明细（`test:db` 48 项中新增 7 项，全部 PASS）

| 用例 | 结果 | 关键断言（实跑通过） |
|---|---|---|
| P4-DDL-01 | PASS | 15 张教学表（表名与 `teaching_schema.sql` 表清单一致）；库内总表 **42**（27+15）；附录 B 口径（排除 `teaching_%`/`%_legacy`）仍 **27**；无 `teaching_practices_legacy` |
| P4-DDL-02 | PASS | 教学↔生产 **零跨表 FK**（双向 0 行）；教学内部 FK **22** 个 / **13** 张表带 FK（含 `fk_tre_relation`/`fk_tcmp_student`/`fk_tpub_exercise`/`fk_trs_*` 等复合 FK） |
| P4-DDL-03 | PASS | 15 表 InnoDB + utf8mb4_unicode_ci；视图/触发器/存储过程 0/0/0；生成列 `effective_flag`/`active_dedup_key` 为 STORED；15 条 `chk_t*` CHECK 生效 |
| P4-DDL-04 | PASS | 重复加载 `teaching_schema.sql` rc=0（幂等）；15 条 `CREATE TABLE IF NOT EXISTS`；去注释后无 DROP/TRUNCATE/`SET FOREIGN_KEY_CHECKS`/视图/触发器/过程/写语句；既有行重载后保留 |
| P4-DDL-05 | PASS | 可选缓存 `schema_v2_optional_cache.sql` + teaching → **43** 表（附录 B **28** / 教学 **15**），随后恢复 27 表（教学表 0） |
| P4-FIX-01 | PASS | `teaching_demo.sql` 纯数据（仅 `INSERT IGNORE`、仅写 `teaching_*`、无 DDL/`SET FOREIGN_KEY_CHECKS`）；classes 2 / members 8 / kps 5；固定 id 与跨班布局（class1 教师 21/1、学生 8/11/12；class2 教师 1、学生 31/99；名册学生数 3/2）；成员 `user_id` 全部存在于 users 且 `users.teaching_role = member_role`；知识点 5 条命中指南 v1.2 要素 code；下游 0 行 |
| P4-FIX-02 | PASS | 重复加载幂等且**不覆盖既有行**（改名后重载保留修改值）；生产表 0 变化；`users=7`；AUTO_INCREMENT 已推进 |

### 3.2 GAP-027/028/029 修复后复核（backend-modules 修复；qa 只更新断言/文档）

| GAP | 修复摘要 | qa 断言更新（按冻结规格，不放宽） | 复核 |
|---|---|---|---|
| GAP-027 | `RELATION_NESTING` 改为「同关系类型 + 端点 `kind` 多重集不同（`kindKey` 差集）+ ≥1 个 `kind:ref` 共有端点 + 共有端点数降序贪心配对」（`machineDiff.js:97-125`、`:330-360`） | `TC-UC17-04/1`：#12 嵌套探针产出 1 条 `RELATION_NESTING`（`objectKind:'RELATION'`、`standardCode:'r2'`、`studentCode:'r2'`、`knowledgePoint:'J'`、`pattern:null`、detail 端点类型描述、无判定字段）；`summary.proposition {standard:4,student:5,matched:4,missing:0,extra:1}`；`summary.relation {standard:3,student:3,matched:2,missing:0,extra:0}`；DB `teaching_diff_items` 落 1 行（两侧对象 id 非空、`knowledge_point_id=NULL`）；三作答合并 `DISTINCT diff_type` = **7 类**；`RELATION_NESTING` 行数 `= 1` | PASS |
| GAP-028 | `POST /teaching/practices` 必有 `classId` 或 `externalClassId`（缺失/空串均未给出）→ 422 `VALIDATION_REQUIRED_FIELD_MISSING`（`service/index.js:940-953`） | `TC-UC16-03/3`（`tests/e2e/teaching/TC-UC16-03.test.js:173`）：`data.issues` 断言完整 `[{bizCode:'VALIDATION_REQUIRED_FIELD_MISSING', field:'classId', detail:'缺少必填字段 classId'}]` | PASS |
| GAP-029 | 学生练习详情 `mySubmissions` 取最新复评并经 `toStudentReviewView` 去 `reviewerId`（`service/index.js:1138-1156`） | `TC-UC17-08/3`：`mySubmissions[0].latestReview` 非空、`grade:'PARTIAL'`、无 `reviewerId` | PASS |

> 修复前的失败证据保留如下（已随修复关闭，仅作历史记录）：
> ① `TC-UC16-03/3`：无 `classId`/`externalClassId` 时曾实际 404 `NOT_FOUND_TASK`（`data.resource:'TEACHING_CLASS'`）vs 期望 422；
> ② `TC-UC17-08/3`：详情 `mySubmissions[0].latestReview` 曾为 `null`（`GET …/submissions` 侧已正确）；
> ③ `TC-UC17-04/1`：`RELATION_NESTING` 曾为死分支（可达 6/7 类）。

## 4. TC 映射表（P4 教学 UC-16～18：15 个文件 / 46 项；最终复核全部 PASS）

| TC 编号 | UC | RID-Fx-nn / BR-xx | 测试文件:行 | 状态（2027-01-01 最终） | 备注 |
|---|---|---|---|---|---|
| TC-UC16-03 | UC-16 | RID-F6-03 / BR-72/75 | `tests/e2e/teaching/TC-UC16-03.test.js:34`（/1）、`:74`（/2）、`:173`（/3）、`:203`（/4）、`:305`（/5）、`:355`（/6） | **PASS（6/6）** | /3 已按规格断言 422 `issues[0]={bizCode,field:'classId',detail:'缺少必填字段 classId'}`（GAP-028 关闭）；其余：越权 403+`ACCESS_DENIED`、入参 422/404、组卷成功（临时副本/UTF-16/固化区间/知识点/审计 SUCCESS）、只读不写审计与可见范围、多题组卷 |
| TC-UC16-04 | UC-16 | RID-F6-04、D-07 / BR-70/71/72/75 | `tests/e2e/teaching/TC-UC16-04.test.js:41`（/1）、`:181`（/2）、`:368`（/3）、`:528`（/4）、`:604`（/5）、`:653`（/6） | **PASS（6/6）** | /1 `TEACHER_NEW` v1→v2 supersede（4 命题/3 关系/7 端点含 1 嵌套）；/2 11 类 422 回滚；/3 `REUSED_RESULT` 复用生产 `#701`（5 命题/3 关系/7 端点、`reused_from_task_document_id=42`、无标注人、生产表零变化）；/4 REUSED 边界 422；/5 发布/归档冻结 409；/6 空关系声明 |
| TC-UC16-05 | UC-16 | RID-F6-05/06 / BR-69 | `tests/e2e/teaching/TC-UC16-05.test.js:37`（/1）、`:78`（/2）、`:223`（/3）、`:306`（/4） | **PASS（4/4）** | /1 Idempotency-Key 必填/非法 422；/2 发布成功 + 同键重放 `replayed:true` 无新增 + 异 payload 409 + `ALREADY_PUBLISHED`；/3 缺 deadlineAt 422、未确认答案 409、已归档 409；/4 越权 403/404 |
| TC-UC16-06 | UC-16 | RID-F6-05/06/07/09 / BR-78 | `tests/e2e/teaching/TC-UC16-06.test.js:32`（/1）、`:103`（/2） | **PASS（2/2）** | /1 publication 唯一键 upsert 与快照刷新；/2 班级隔离、跨班 403 + `ACCESS_DENIED`、学生未提交不下发答案 |
| TC-UC16-07 | UC-16 | RID-F6-16 / BR-69 | `tests/e2e/teaching/TC-UC16-07.test.js:34`（/1）、`:163`（/2）、`:268`（/3） | **PASS（3/3）** | /1 下架/归档生命周期（学生历史只读、下架后可改题、重新发布、归档）；/2 归档守卫与全写阻断；/3 越权 403/404 + 审计 |
| TC-UC17-01 | UC-17 | RID-F6-07/09 / BR-78 | `tests/e2e/teaching/TC-UC17-01.test.js:38`（/1）、`:207`（/2） | **PASS（2/2）** | /1 角色/class_id 越权矩阵 + `ACCESS_DENIED` 各 1 行、业务/生产表零变化；/2 401/404、只读不写审计、classes 列表 |
| TC-UC17-02 | UC-17 | RID-F6-08 / BR-72/74/75 | `tests/e2e/teaching/TC-UC17-02.test.js:38`（/1）、`:189`（/2）、`:370`（/3）、`:455`（/4） | **PASS（4/4）** | /1 提交落库（结果集/命题/关系/端点/比对 + 审计）；/2 12 类 422 回滚；/3 DRAFT 409、`PAST_DEADLINE`/`allowLateSubmit`、空答案 422；/4 多题 `itemId` |
| TC-UC17-04 | UC-17 | RID-F6-10/11 / BR-77 / D-10 | `tests/e2e/teaching/TC-UC17-04.test.js:54`（/1）、`:192`（/2） | **PASS（2/2）** | /1 差异只列不判（`blocking:false`/`judged:false`、无判定/分数字段、S/M_CONFUSION、**7 类可达 diff 全部覆盖含 `RELATION_NESTING`**、granularity `blocking:false`）；/2 同内容 `replayed:true`、异内容新 attempt、达上限 409（含 attemptLimit 先于重放） |
| TC-UC17-07 | UC-17 | RID-F6-10/14/19 / BR-77/80 | `tests/e2e/teaching/TC-UC17-07.test.js:34`（/1）、`:129`（/2） | **PASS（2/2）** | /1 差异知识点定位（`knowledge_point_id` 回填、`machine_stats_json.items[].knowledgePointId`）；/2 薄弱知识点 WEAK 与未分类桶 |
| TC-UC17-08 | UC-17 | RID-F6-20 / RID-F6-13 / BR-79 | `tests/e2e/teaching/TC-UC17-08.test.js:35`（/1）、`:127`（/2）、`:414`（/3） | **PASS（3/3）** | /1 answerPolicy 三策略可见性；/2 列表范围、复评双轨、二级复评 append-only、机器差异不被改写、422/404/403/跨班 403；/3 详情 `mySubmissions[].latestReview` 回显且无 `reviewerId`（GAP-029 关闭） |
| TC-UC18-01 | UC-18 | RID-F6-10/11 / BR-77 / TBD-02 | `tests/e2e/teaching/TC-UC18-01.test.js:61`（/1）、`:107`（/2） | **PASS（2/2）** | /1 一致作答差异度 0；/2 大差异 `exceeded`/`hintCode='HINT_GRANULARITY_DIVERGENCE'`/`blocking:false` 且提交 200 不阻断；DB 与 `stats.granularityHints` 同源 |
| TC-UC18-02 | UC-18 | RID-F6-13 / BR-79 / BR-80 | `tests/e2e/teaching/TC-UC18-02.test.js:38` | **PASS（1/1）** | 未复评不计入正确率 → 复评后分数分布/逐题正确率 → 无分 `PARTIAL` 派生 60 分；机器数据不被改写 |
| TC-UC18-03 | UC-18 | RID-F6-14 / BR-80 | `tests/e2e/teaching/TC-UC18-03.test.js:46`（/1）、`:141`（/2）、`:257`（/3）、`:286`（/4） | **PASS（4/4）** | /1 四维统计 + typicalErrors + granularityHints + 口径；/2 CSV（`text/csv; charset=utf-8` + UTF-8 BOM + 中文内容 + 附件头 + 审计 `RESULT_VIEW/teaching.stats.export/SUCCESS`）与 PDF（`%PDF-1.4`…`%%EOF`、`/BaseFont /Helvetica`、英文标签），不写 `server/exports` 与生产 exports/export_snapshots；/3 格式非法 422；/4 越权 403/404 |
| TC-UC18-04 | UC-18 | RID-F6-15 / BR-80 | `tests/e2e/teaching/TC-UC18-04.test.js:35`（/1）、`:165`（/2）、`:202`（/3） | **PASS（3/3）** | /1 薄弱知识点 #1–#4 → 新草稿（同班/同指南/同口径 + `sourcePracticeId` + 4 条知识点映射 + description 记来源 + 审计）；/2 显式 codes [3,5]；/3 422/403/404 |
| —（P4 路由/隔离边界） | UC-16～18 | RID-F6-01；lead P4 裁决（旧 #14 下线 404） | `tests/e2e/teaching/teaching-boundary.test.js:36`（-1）、`:82`（-2） | **PASS（2/2）** | -1 旧 `GET/POST /teaching/practice` → 未登录 401、带 token **404 `NOT_FOUND_TASK` `data{method,path}`**、非 410；-2 完整闭环只写 `teaching_*`（生产表 0 变化、种子表不变、幂等仅 `PRACTICE_PUBLISH`、审计全为 `teaching_*` 实体且无 task 关联、无 `teaching_practices_legacy`） |

> 关联非 TC 门禁：`tests/db/teaching-ddl.test.js`（7 项 PASS）、`tests/contract/http-probe.test.js` 静态托管 2 项（PASS）、
> `tests/contract/legacy-410.test.js` #14 404（PASS）、`tests/frontend/charIndex.test.mjs`（6 项 PASS）。

## 5. 失败/异常记录（最终全量门禁：0 失败）

- 最终复跑 `test:e2e` = **88 tests / 88 pass / 0 fail / 0 skip（exit 0）**；无失败 TC。
- 首轮（同日稍早）曾失败 2 项（`TC-UC16-03/3`=GAP-028、`TC-UC17-08/3`=GAP-029）并有 1 项观察（GAP-027）：已由 backend-modules 修复；
  qa 仅按冻结规格更新断言/文档（未改业务代码、未放宽、未 skip），修复摘要与复核见 §3.2；历史最小证据保留于 §3.2 注。

## 6. GAPS 摘要（P4 最终；完整清单与依据见 `tests/GAPS.md` §1/§5）

| GAPS 编号 | 缺口说明 | 最终状态 | 关闭依据（最终） |
|---|---|---|---|
| GAP-001～009、GAP-011～026 | 见 `tests/GAPS.md` §1 | **CLOSED** | 各行关闭依据（P1–P3 逐项复核；GAP-016②/GAP-018 已由 docs 回写） |
| GAP-010 | 共享测试库并发重建风险 | **CLOSED**（2027-01-01 P4 收尾结论） | qa 独占 + 13 条门禁严格串行 0 次 1049/重复建表 + CI 单一 `backend-test` job 串行；缓解措施保留 |
| GAP-027 | `RELATION_NESTING` 不可达（7 类 diff 仅 6 类可达） | **CLOSED**（2027-01-01 复核） | backend 改判定口径（同类型 + `kindKey` 差集 + 共有端点贪心配对，`machineDiff.js:97-125`/`:330-360`）；`TC-UC17-04/1` 断言 7 类全可达并实跑通过 |
| GAP-028 | 缺 `classId`/`externalClassId` 必填校验失效 → 404 非 422 | **CLOSED**（2027-01-01 复核） | backend 改二选一必填校验（`service/index.js:940-953`）；`TC-UC16-03/3` 断言完整 issue 并实跑通过 |
| GAP-029 | 学生详情 `mySubmissions[].latestReview` 恒 null | **CLOSED**（2027-01-01 复核） | backend 详情取最新复评并 `toStudentReviewView`（`service/index.js:1138-1156`）；`TC-UC17-08/3` 实跑通过 |
| —（非 GAP 登记项） | 浏览器真机手测**未执行（待补）**；`frontend test` 2 个 `test.todo` 不计通过；CI 远端未触发 | 开放（非缺口） | 见 §7 与 `tests/acceptance/manual-checklist.md` |

## 7. 未验证 / 未覆盖（如实登记，不计通过）

- **浏览器真机手测**（`docs/specs/frontend-dev.md` §6 P1–P4、字符索引 1–4 浏览器侧、图示交互 1–5、四类角色+教学角色）：**未执行（待补）**；
  逐项见 `tests/acceptance/manual-checklist.md`；`?mock=1` 走查不计证据。
- **`frontend test` 的 2 个 `test.todo`**（DOM 渲染偏移、P3 只读查阅缺口）：`todo` 不计通过。
- **CI 远端未触发**（`.github/workflows/ci.yml` 未改；push 前需配置 Secret `CI_MYSQL_ROOT_PASSWORD`）。
- 教学按 §2.2(g) 裁剪口径（不改）：学生一次提交=一道题；`REUSED_RESULT` 仅单题练习；针对性练习来源记 `description`；
  教学 PDF 用 base14（不含 CJK，中文以 CSV 为准）；`teaching_*` 无提交内容哈希列（幂等以「最近一次作答内容哈希比对」实现）。
- 运行环境：本机 MySQL `26.7.0` 实跑；CI 为 `mysql:8.4`（差异点由 db `REF-*` 与 kernel/domain 单测固定，不写“8.0.16 实测”）。
