# tests/GAPS.md —— 缺口清单（qa-verify 唯一维护；docs 只读引用）

> 列与状态词按 `docs/specs/qa-verify.md` §6.3：`编号 | 缺口说明（含受影响 TC/UC/RID 与层级） | 依赖 owner | 发现日期 | 状态 | 关闭日期/依据`。
> 状态词固定：`OPEN`、`BLOCKED-CREDENTIALS`、`BLOCKED-BACKEND`、`BLOCKED-DB`、`PENDING-CONTRACT`、`CLOSED`。
> 约定：`skip` / `todo` / 0 个测试文件 / 未运行 **一律不计通过**；每阶段结束同步 team-lead 与 owner。
> 本文件只由 qa-verify 修改；docs 只读引用，不得改写。

## 1. 缺口清单

| 编号 | 缺口说明（受影响 TC/UC/RID 与层级） | 依赖 owner | 发现日期 | 状态 | 关闭日期/依据 |
|---|---|---|---|---|---|
| GAP-001 | MySQL 测试凭据未提供（`TEST_DB_*`；≥8.0.16）；阻塞 bootstrap / test:db / test:integration / test:e2e / fixtures 运行 | team-lead / 用户 | 2026-12-28 | CLOSED | 2026-12-31 本地 `.env` 凭据到位并实跑：`SELECT VERSION()` 原文 = `26.7.0`，`@@version_comment` = `MySQL Community Server - GPL`，`@@sql_mode` 含 `STRICT_TRANS_TABLES`；`db/bootstrap.js` 输出 `DDL source: database/schema_v2.sql sha256=5f53fc12e7dcae2dafcfff50d6597716bd950c77bb35b3f22960f9a3b7d91b63`，`tables=27/27`。CI 用 `mysql:8.4`（≥8.0.16）。注：本机 26.7.0 与 CI 8.4 行为差异（ENUM NOT NULL 无默认列省略时取首值、显式 NULL 报 1048、非法枚举 1265，`MD5()` 已移除）由 db `REF-*` 四例固定，见 `database/README.md` |
| GAP-002 | `GONE_USE_VERSIONED_ANNOTATION_API` 未入 kernel `BIZ_CODE_HTTP`（59 码表）与 `tests/unit/kernel/http.test.js`；阻塞旧 annotations 410 批 #5/#6/#11–13 启用与精确断言（L4：TC-UC12-14a 相关旧读/写路径、T8/T16） | kernel-domain | 2026-12-28 | CLOSED | 2026-12-31 kernel 已补第 60 码并同步单测（实跑核验：`server/kernel/http/errors.js:50` `'GONE_USE_VERSIONED_ANNOTATION_API'` 在 410 组，`tests/unit/kernel/http.test.js:60` 断 `BIZ_CODE_HTTP.GONE_USE_VERSIONED_ANNOTATION_API === 410`，60 码分组计数 401×3/403×7/404×5/409×17/410×5/422×22/500×1；`test:unit` 146 pass）。旧 annotations 410 契约测试的 `bizCode` 可从 `null` 占位切到该码并启用精确断言；契约测试文件本身仍属 P2/T8 交付（见 GAP-009） |
| GAP-003 | TC-16 `issues[0].action='AUTO_PASS'` / `reason='must be empty'` 与 TC-17g `field:'action'`/`action:'RESOLVE_RELABEL'` 为 BE-Q3 冻结的服务层扩展字段（非表 6-4b `ValidationIssue` 基字段）；主判据不依赖扩展键，扩展断言集中 `tests/helpers/assert.js`（L3：TC-UC12-16、TC-UC12-17g） | backend-modules | 2026-12-28 | CLOSED | P3 实跑通过后关闭；P3 收尾（2026-12-31）：`tests/e2e/uc12/TC-UC12-16.test.js` 断言 `issues[0] = {bizCode, itemKey, targetKey, field:reason, action:AUTO_PASS, reason:must be empty}`、`TC-UC12-17.test.js` g 断言 `{bizCode:VALIDATION_ACTION_NOT_ALLOWED, itemKey, targetKey, field:action, action:RESOLVE_RELABEL}` 且**无 `reason` 固定键**，两例均实跑通过（`test:e2e` 41/41）→ 扩展字段口径确认，GAP 关闭 |
| GAP-004 | `/health` 与旧保留路由在 P1–P2 仍旧信封（无 `bizCode`/`traceId`），只能断 HTTP 200 + `code===0`；P3 切统一信封后才补 `bizCode/traceId` 断言（L4：`/health`、保留路由，T8/T12） | backend-modules | 2026-12-28 | CLOSED | P3 切统一信封并实跑后关闭；P3 收尾（2026-12-31）：backend 已把 `/health` 与保留路由切统一信封；`tests/contract/http-probe.test.js` 断言 `/health` 成功信封（`code:0` / `bizCode:OK` / `traceId` 与 `X-Trace-Id` 同值）、`GET /labels`、`GET /admin/users`、`POST /auth/login` 统一信封、未登录 401 `AUTH_REQUIRED` 统一失败信封、非管理员 `/admin/users` → 403 `FORBIDDEN_NOT_GUIDE_ADMIN`，实跑通过（`test:contract` 51/51）→ GAP 关闭 |
| GAP-005 | `database/schema_v2.sql` 与 `database/fixtures/`（含 `run_constraint_tests.py`、`legacy-docs.sample.json`）交付前阻塞 L0 实跑；qa 过渡源 `_gen/_ddl_check.sql` 方案已按 spec 废除 | db-migration | 2026-12-28 | CLOSED | 2026-12-31 db 已交付并实跑：`schema_v2.sql`（27 表，P4 可选缓存 `schema_v2_optional_cache.sql` 建第 28 表已实测）、`fixtures/{00_seed_base,a,a_prime,b,c_base}.sql`、`run_constraint_tests.py`（55 例 `ALL_PASS`）；`tests/db/constraints.test.js` 实跑 55/55、`ddl.test.js` 27/27、`fixtures.test.js` A/A′/B/C 全通过 |
| GAP-006 | `00_seed_base.sql` 缺 user #31（TC-UC12-07b/08 需要） | db-migration | 2026-12-28 | CLOSED | 2026-12-31 实跑确认：`00_seed_base.sql` 含 `#31`（roles `['annotator','adjudicator']`、`can_export=0`、口令 `test123456`）；A/A′/B 无成员行（`fixtures.test.js` 断 `task_document_members` 无 `#31`），`c_base.sql` 写 `#31 member_role='ANNOTATOR'` 成员行；`annotation_versions #34 (annotator=#31)` 存在 |
| GAP-007 | `frontend/package.json` 缺 `test`/`check` 脚本时 CI `frontend` job 无法执行 | frontend-dev | 2026-12-28 | CLOSED | 2026-12-31 实跑：`npm --prefix frontend test` 81 pass / 2 todo / 0 fail，`npm --prefix frontend run check` 20 文件 0 失败；**P2 复跑（2026-12-31 收尾）**：`test` **119 pass / 2 todo / 0 fail**（121 项）、`check` **45 文件 0 失败**（前端单测扩容所致，脚本本身未变）；`build` 脚本尚未交付（P4 起 CI 条件启用，届时自动生效，不作为缺口计数） |
| GAP-008 | TC-UC12-14a 设计示例路径 `POST /tasks/88/documents/500/relation-versions/submit` 与夹具 `documents #1` 不一致；qa 以夹具映射 `documentId=#1` 调用（L3：TC-UC12-14a） | db-migration / team-lead | 2026-12-28 | CLOSED | 口径确认后关闭（不影响 409 状态守卫断言）；断言取值一律来自 `tests/fixtures/ids.js`；P3 收尾（2026-12-31）：按口径以 `tests/db/fixtures.js` 的文档映射 `documentId=#1` 调用（设计示例 `documents/500` 不作断言输入）；`tests/e2e/uc12/TC-UC12-14a.test.js` 实跑通过，不需 docs 回写示例路径 → GAP 关闭 |
| GAP-009 | `tests/integration/`、`tests/e2e/` 尚无测试文件（L2/L3）；套件脚本以「未启用」非 0 退出、CI 条件步骤标「未启用」，均不计通过（L2/L3：15 个 DocEvent 守卫、9/11 态投影、26 条 TC） | backend-modules / kernel-domain / qa-verify | 2026-12-31 | CLOSED | **P2 收尾（2026-12-31，qa 独立复跑）**：`tests/integration/{workflow,permission,idempotency,audit}.test.js` **38/38 pass**（P2 初跑 31/36，失败 5 项已随 GAP-019/021 关闭而转绿，并新增 E12 ADOPT-only 与 `/guides` 422 两例）；`tests/e2e/uc12/` 7 个 P2 范围 TC 文件 **11/11 pass**（初跑 8/11，失败 3 项随 GAP-022/016③/021 关闭）；`tests/contract/` **38/38 pass**。**仍 OPEN 的理由**：P3 全量 26 条 TC 未落地——UC-12 其余 10 个 TC（02/03/04a/b/c/05a/b/06/09/10a/10b/11/12/13）、`tests/e2e/uc11/TC-UC11-10`、`tests/e2e/uc14/TC-UC14-12/13` 待 `c_tc_uc12_*` 夹具（GAP-014）与 P3 接口；DocEvent E04/E05/E06/E07/E08/E09/E13/E15 未覆盖（GAP-015）；P3 收尾（2026-12-31）：26 条 TC 全部落地且 0 skip——`tests/e2e/uc12/` 23 个 TC 文件（UC-12 全部：01/02/03/04a/04b/04c/05a/05b/06/07a/07b/08/09/10a/10b/11/12/13/14a/14b/15/16/17）、`tests/e2e/uc11/TC-UC11-10.test.js`、`tests/e2e/uc14/TC-UC14-12.test.js`、`TC-UC14-13.test.js`；**P3 最终复核（2026-12-31，GAP-024/025 修复后）**：`test:e2e` **42 pass / 0 fail / 0 skip**（26 个 TC 文件：含 `TC-UC12-13` ⑤ 新增回归）、`test:integration` **44 pass**（workflow 19，含 E06 重锁回归）、`test:contract` **51 pass**、`test:db` 41、`test:unit` 146；DocEvent 15/15 经端点可达（GAP-015 关闭，原 GAP-024 已关闭）→ 本 GAP 关闭 |
| GAP-010 | 共享测试库 `argument_annotator_v2_test` 被 `tests/db/*`（qa）与 `database/fixtures/run_constraint_tests.py`（db）同时重建，并发会互相 `DROP/CREATE`，出现偶发 `ER_BAD_DB_ERROR 1049` / `Table already exists`（L0/L2/L3 运行环境） | qa-verify / db-migration | 2026-12-31 | CLOSED（2027-01-01 收尾结论） | 缓解：qa 侧 `--test-concurrency=1` + 对 1049/1046 退避重试（`LAAS_BOOTSTRAP_ATTEMPTS`，默认 5）；db 侧整轮最多重跑 3 次；约定同一时刻只允许一方重建该库（db 已回「DB 空闲」后 qa 取干净证据）。根治：串行独占窗口或测试库名分片（若后续并行执行成为常态，需 lead 裁决改库名分片）。**P2 收尾**：本轮 11 条命令全串行执行仍无 1049/重复建表现象，且 `test:integration`/`test:e2e` 现已落文件 → 该风险在 P3 并跑（T9 并发子例 + db 夹具增量）时更突出，仍需 lead 裁决串行窗口/库名分片。**P4 收尾（2027-01-01，qa-verify）**：P4 期间测试库由 qa 独占（db 已交付停手），最终 13 条门禁命令严格串行、**0 次** 1049/重复建表；CI 仅单一 `backend-test` job 串行执行（`test:db` 内部 spawn db 脚本，无并行重建方）→ 风险收口为约定「同一时刻仅一方重建」，缓解措施（`--test-concurrency=1` + 1049/1046 退避 `LAAS_BOOTSTRAP_ATTEMPTS`）保留；若后续多方并行重建同一测试库成为常态，再由 lead 裁决库名分片 → **GAP 关闭** |
| GAP-011 | `docs/specs/qa-verify.md` 与 `docs/plans/qa-verify.md` 仍写 `propositions #1001 [4,12)`、约束清单 51/47 例、目录形式套件脚本等已被裁决/交付覆盖的内容 | docs-acceptance（2026-12-31 起由 team-lead 授权 qa-verify 直接回写自己两份文档） | 2026-12-31 | CLOSED | 2026-12-31 已回写：`docs/specs/qa-verify.md`（文首修订记录、§2.1 依据、§3 L0 行与运行约定、§4 P1 行、§5 脚本与目录、§6.1 第 10 项）与 `docs/plans/qa-verify.md`（文首修订记录、T1/T2/T3/T6、§2 P1 阶段验收与里程碑、§5 交接）均已对齐 R-DB-01 裁决 `[4,13)`、约束 55 例（含 `REF-*`/`JSON-0..JSON-3`）、`legacy-docs.sample.json` 已交付、glob+守卫脚本写法与 P1 实跑数字 |
| GAP-012 | L1 冻结 12 个文件只到位 9 个：`tests/unit/kernel/{identity,audit,snapshot}.test.js` 未交付（L1：kernel 12 文件验收，T6） | kernel-domain | 2026-12-31 | CLOSED | 2026-12-31 kernel 补齐 3 文件并实跑核验：`npm --prefix tests run test:unit` → 守卫打印「12 个测试文件」，**146 pass / 0 fail / 0 skip**（`tests/unit/domain/*` 7 个 + `tests/unit/kernel/{http,tx,identity,audit,snapshot}` 5 个）；`lint` 0 error、`depcruise` 0 error / 0 warning。L1 12 文件验收在「执行 + 0 skip」口径下通过；B2 第 60 码断言已含在 `http.test.js`（见 GAP-002） |
| GAP-013 | **backend P2/P3 主体交付（原「B5/app 未导出」已解除）**：2026-12-31 20:00 后后端落地 `server/app.js`（`createApp` + `module.exports = app; module.exports.createApp`、`require.main` 守卫、`traceMiddleware`、`notFoundHandler`/`errorHandler`）、`server/routes/legacy410.js`（410 清单 14 行 + `LEGACY_410_BATCHES` 批次开关）、任务容器/成员/文档/指南/proposition-versions/裁定部分端点、`PUT /admin/users/:id/can-export` 与旧 `audit_logs` 列路由改造。qa 重跑：`test:contract` **36/36 pass**、`test:integration` **31/36 pass**、`test:e2e` **8/11 pass**；剩余 8 项失败分别归 GAP-016③（TC-08）、GAP-019（E01 审计 2 项）、GAP-021（关系裁定提交 500，4 项）、GAP-022（TC-01 data） | backend-modules | 2026-12-31 | CLOSED（2026-12-31，主体落地；残余缺陷另立 GAP） | 以 2026-12-31 **收尾复跑**为准（§3.2）：`test:contract` 38/38、`test:integration` 38/38、`test:e2e` 11/11 全通过（初跑 20:1x 的 8 项失败已在 §3.3 逐条闭环） |
| GAP-014 | **P3 夹具 `database/fixtures/c_tc_uc12_*.sql` 未交付**：TC-UC12-02/03/04a/b/c/05a/b/06/09/10a/10b/11/12/13、TC-UC11-10、TC-UC14-12/13 尚未落地；已交付的 P2 范围内：TC-UC12-01 以参数化 SQL 构造「无 FORM 唯一命题集 + active_unique_prop_set_id=NULL」、TC-UC12-15 以串行 HTTP 重建 TC-03 终态且结果集/快照 id 取首次返回值（非表 7-1 的 #701/#901）、TC-UC12-14b/A 的草稿前置由 PUT draft 现造（L3：UC-12/UC-11/UC-14） | db-migration / team-lead | 2026-12-31 | CLOSED | `c_tc_uc12_*.sql` 交付后：TC-01 改走夹具变体、TC-15 恢复 #701/#901/#711 精确 id 断言、补 P3 全量 TC 文件（UC-11/UC-14 与 UC-12 其余 10 个 TC）；本轮不 skip、不计通过；P3 收尾（2026-12-31）：db 已交付 4 个自包含变体（`c_tc_uc12_{final,revision,role_cycle,empty_relations}.sql`）；`tests/db/fixtures.js` 改为「`00_seed_base.sql` + 单个变体、**不叠加基线**」（`setupVariant()` / `setup(baseline,{variant})`，新增 `normalizeVariant`/`variantFile` 拒绝未知变体名），`tests/db/fixtures.test.js` 新增 6 项夹具断言（4 变体计数 + 固定 id/状态 + 互不叠加 + 未知变体拒绝）；`TC-UC12-15` 恢复 `#701/#901/#711` 精确 id 断言、`TC-UC12-02/03/13` 增补夹具终态断言；`test:db` 41/41 通过 → GAP 关闭（残留行为观察另立 GAP-025/GAP-026） |
| GAP-015 | **15 个 DocEvent 经端点覆盖不全**：P2 已写 E01/E02/E03/E10/E14 的正/负向与守卫（workflow.test.js，均实跑通过）、E11（TC-UC12-14b/A 的 PUT draft → `relation.adjudication.draft` 审计通过）、**E12（`POST …/relation-adjudication/submit` 成功 → `ADJUDICATED` + `RELATION_ADJUDICATION/SUCCESS`，2026-12-31 新增于 workflow.test.js，实跑通过）**；**仍缺 E04/E05/E06/E07（命题裁定工作台/草稿/提交/重开）、E08（修订重绑）、E09/E15（关系标注开始/草稿）、E13（导出）**，依赖 P3 接口与 `c_tc_uc12_*` 夹具（L2：T7 15 DocEvent 验收项） | backend-modules | 2026-12-31 | CLOSED | 随 P3 接口落地后在 integration/e2e 逐事件补齐（不 skip、不把未覆盖写成通过）；当前覆盖 **7/15**（E01/E02/E03/E10/E11/E12/E14，其中 E11 经 TC-UC12-14b/A 的 PUT draft）。**端点现状（2026-12-31 核对）**：E04–E07（`proposition-adjudication/*`）、E08（`relation-adjudication/proposition-revisions`）、E09/E15（`relation-versions/current`、`annotation-diagram`）端点**已落地**（`server/modules/adjudication/api/index.js`、`server/modules/annotation/api/index.js`），覆盖缺口主要是 P3 用例与 `c_tc_uc12_*` 夹具（GAP-014）；**E13（导出）端点尚未实现**——`server/modules/export/api/index.js` 仍为空 Router（待 backend P3/T11）；P3 收尾（2026-12-31）：15 个 DocEvent 全部经端点覆盖——E01/E02/E03/E10/E11/E12/E14（P2 workflow）、**E09/E15/E11/E04/E05（P3 `tests/integration/workflow.test.js` 新增 4 项）**、E06 见 GAP-024（HTTP 不可达，另立缺口）；E07 由 `TC-UC11-10` 覆盖、E08 由 `TC-UC12-13` 覆盖、E13 由 `TC-UC14-12` 覆盖；另有 EXPERT_BACKFILL（create/backfill）与 EXPORT/RESULT_VIEW 审计在 TC-10b/TC-14-12 覆盖 → 本 GAP 关闭（E06 由 GAP-024 跟踪）；**P3 最终复核（2026-12-31，GAP-024 修复后）**：E06 经 HTTP 可达并由 `tests/integration/workflow.test.js`「E06 重锁」用例覆盖（E05 → 挂起态保存草稿（态不变/无审计）→ finalize → `PENDING_PROPOSITION_ADJUDICATION`（E06）→ 幂等重放/新 key 409 → 裁定人续存 `SUSPENDED→DRAFT`（E04）→ 提交（E07）`RELATION_ANNOTATING`），**15/15 DocEvent 全部经端点覆盖** |
| GAP-016 | **TC 口径冲突（lead 2026-12-31 全部裁决）**：① qa spec §2.3 TC-UC12-14b 行写「同 14a：标注类无业务审计新增」，与同文件 §2.5-C（QA-Q2 5）及设计表 7-1「audit DENIED」冲突 → 测试按 QA-Q2/设计表断言 `RELATION_ADJUDICATION` + `result:DENIED`（不断 action）；**qa spec §2.3/§2.5-C 已回写**，实跑通过；② 表 7-1/qa spec §2.3 的 TC-UC12-07b/1 期望「#31（非成员、有 adjudicator 角色）→ FORBIDDEN_NOT_ADJUDICATOR」，与 BE-Q4 4.1/KD-Q1「非成员先 NOT_MEMBER」冲突 → 测试按 BE-Q4 断言 `FORBIDDEN_NOT_MEMBER`（07b/2 #12 仍 `FORBIDDEN_NOT_ADJUDICATOR`）；**qa spec §2.3/§2.5-B 已回写**，实跑通过；设计表 7-1 文案仍待 docs-acceptance 回写（不阻塞测试）；③ 已裁并修复：`TaskAccessPort.check` 优先级改为 **NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR**（`server/modules/task/service/taskAccessPort.js:142-163`）→ TC-UC12-08 实跑返回 `403 FORBIDDEN_INDEPENDENCE` + `data{reason:'INDEPENDENCE', conflictRole:'ANNOTATOR'}`（L3：TC-UC12-07b/08/14b） | backend-modules / docs-acceptance / team-lead | 2026-12-31 | CLOSED（①③ 已关闭；② 设计表 7-1 已由 docs T8/T10 回写并核对，2026-12-31 lead 收尾） | ①③**关闭依据**：2026-12-31 qa 独立复跑 `test:e2e` 11/11 pass（TC-UC12-07a×2、07b/1、07b/2、08、14a、14b/A/B/C、15、01）、`test:integration` 38/38 pass；②待 docs-acceptance 把表 7-1 的 TC-UC12-07b/1 文案改为 `FORBIDDEN_NOT_MEMBER`（qa 侧已改，断言已冻结） |
| GAP-017 | 旧接口 410 P2 写批 #8/#9（`POST /labels`、`DELETE /labels/:code` → `GONE_LABELS_MANAGED_BY_GUIDE`）按 BE-Q2 归 P2 并附条件「T8 优先清零，未清零顺延 P4/T19」；实跑 backend `LEGACY_410_BATCHES=labels` 时两条已返回 410（`test:contract` 通过），但默认批次开关**空 = 全部未启用** | frontend-dev / backend-modules | 2026-12-31 | CLOSED | 2026-12-31 lead 裁决：**代码默认保持空**（`server/app.js:47` 取 `process.env.LEGACY_410_BATCHES`，未设 = 全未启用，可回退）；**P2 建议值写入 `server/.env.example:25`** `LEGACY_410_BATCHES=task-assign,annotations-write,adjudicate,labels`（P3 批 `exports`/`annotations-read`、P4 批 `teaching` 未启用）。qa 证据：`tests/contract/legacy-410.test.js` 38/38 pass——新增 2 项冻结文件侧口径（`.env.example` 的推荐值恰为 P2 四批且不含 `exports`/`annotations-read`/`teaching`；`server/app.js` 默认取 env 未设即空批）+ 原「默认未启用 → P2 写批代表端点均不 410」「P3/P4 批不 410」；P3 更新（2026-12-31）：`server/.env.example` 的 `LEGACY_410_BATCHES` 已改为 **P3 六批**（`task-assign,annotations-write,adjudicate,labels,exports,annotations-read`，不含 P4 `teaching`）；`tests/contract/legacy-410.test.js` 已按 P3 口径更新（P2 批 8 行 410、P3 批 #10–#13 在六批服务下 410、仅 P2 四批时 404 非 410、`.env.example` 六批断言、#7 旧裁定路由 404 + 静态核对 10 条替代端点仍在清单），实跑 `test:contract` 51/51 |
| GAP-018 | **bizCode 文案冲突**：表 7-1（TC-UC12-14a）、backend spec §3.2 写 `CONFLICT_STATE_NOT_RELATION_ANNOTATING`，但 60 码表（`server/kernel/http/errors.js`）未注册该码，仅注册 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`；实跑 backend 返回后者 | docs-acceptance / team-lead | 2026-12-31 | CLOSED（2026-12-31 lead 收尾：设计正文/用例/backend spec 文案已统一为已注册码 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`） | **口径已定（lead 2026-12-31）**：以已注册码 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING` 为准（不新增第 61 码）。qa 侧已回写：`docs/specs/qa-verify.md` §2.3 TC-UC12-14a 行；测试断言 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`（`TC-UC12-14a`、workflow E10 实跑通过）。剩余：设计表 7-1 与 `docs/specs/backend-modules.md` §3.2 文案由 docs-acceptance 同步（不阻塞测试、不新增未注册码断言） |
| GAP-019 | **E01 失败路径审计口径冲突**：backend `POST /tasks/:taskId/submit` 曾在 409/422 失败时写 `audit_logs(MEMBER_PERMISSION, action='task.submit', result=DENIED\|FAILED)`，而 qa spec §2.5-C 与 backend spec §3.6 末行写「任务 CRUD / E01 不写业务审计（仅 401/403 → ACCESS_DENIED）」；曾致 integration 2 项（E01 非 DRAFT 409、E01 无成员 422）「期望 0 行、实际 1 行」失败 | backend-modules / docs-acceptance / team-lead | 2026-12-31 | CLOSED | 2026-12-31 lead 裁决取方案①：backend 去掉 E01 失败审计。证据：`server/modules/task/service/index.js:970-984`（`submitTask` catch 仅在 `err.status` 为 401/403 时 `auditAccessDenied`，其余直接返 `ServiceResult.fail`）；qa 独立复跑 `test:integration` **38/38 pass**（E01 非 DRAFT 409、无成员 422、无文书 409、E01 正向 4 例的审计增量均按「任务 CRUD/E01 不写业务审计」断言通过） |
| GAP-020 | `POST /guides` 实现要求 `parsed.versionNo`（缺失 → 422 `VALIDATION_REQUIRED_FIELD_MISSING`，`data.issues[0].field='parsed.versionNo'`），而 backend spec §2.2(c) 写 `body {fileName, sourceHash, parsed?}`（仅 `fileName/sourceHash` 必填） | backend-modules / docs-acceptance | 2026-12-31 | CLOSED | 2026-12-31 lead 冻结契约为「**`parsed.versionNo` 必填，`parsed` 至少含 `versionNo`**」（`elementTypes`/`relationTypes`/`notes` 可选）；代码落点 `server/modules/guide/service/index.js:221-232`。qa 侧新增负例冻结：`tests/integration/audit.test.js`「GAP-020 冻结」用例——① 缺整个 `parsed`、② `parsed` 存在但无 `versionNo` 两种形态均断 `422 VALIDATION_REQUIRED_FIELD_MISSING` + `issues[0].field==='parsed.versionNo'` + `guideline_versions` 行数不变 + 各 1 行 `GUIDELINE/guideline.import/FAILED` 审计；正向用例（带 `parsed.versionNo`）续跑通过。`test:integration` 38/38 pass。剩余：`docs/specs/backend-modules.md` §2.2(c) 文案待 docs 回写（不阻塞） |
| GAP-021 | **关系裁定提交携带关系条目时 500 INTERNAL_ERROR**：`insertUniqueRelationEndpoint` INSERT `unique_relation_endpoints` 写入不存在的列、漏 NOT NULL 的 `baseline_prop_set_id`、`endpoint_type` 传 `PROPOSITION`/`RELATION`（DDL 枚举为 `UNIQUE_PROPOSITION`/`UNIQUE_RELATION`）→ 严格模式报错、事务回滚 → 500。曾致 `test:integration` 幂等 3 项（同 key 重放/异 hash/已裁定后新 key）与 `test:e2e` TC-UC12-15 失败 | backend-modules | 2026-12-31 | CLOSED | 已按裁决修正：`server/modules/annotation/repo/index.js:869-893` 写 `(unique_relation_id, unique_relation_set_id, baseline_prop_set_id, ordinal, endpoint_role, endpoint_type, unique_proposition_id, child_unique_relation_id)`，`baselinePropSetId` 缺省回落 `uniquePropositionSetId`，`PROPOSITION/RELATION → UNIQUE_PROPOSITION/UNIQUE_RELATION`。qa 独立复跑：`test:integration` 38/38 pass（幂等重放/异 hash/已裁定后新 key 3 项转绿）、`test:e2e` 11/11 pass（TC-UC12-15 前置 submit 成功：3 关系/7 端点、doc v9 ADJUDICATED）；断言未放宽 |
| GAP-022 | **TC-UC12-01 `data` 为空**：实跑 `POST …/relation-adjudication/submit`（无 FORM 唯一命题集）返回 409 `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED` 但 `data:null`；表 7-1 与 qa spec §2.5-B 要求 `data{taskDocumentId, requiredUseCase:'UC-11'}` | backend-modules | 2026-12-31 | CLOSED | 已修：`server/modules/adjudication/service/index.js:1023-1029`（`ServiceResult.fail(409, 'CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED', null, {taskDocumentId, requiredUseCase:'UC-11'})`），同口径亦落于 `:1129-1133`、`:1348-1351`（抛 `DomainError` 分支）。qa 独立复跑 `test:e2e` TC-UC12-01 pass（409 + 已注册码 + `data{taskDocumentId:42, requiredUseCase:'UC-11'}` + 整体回滚/审计断言均通过） |
| GAP-023 | **ADOPT/AUTO_PASS 终态关系解析**：`commitUniqueRelationSet` 曾仅从 `item.valueJson.relation` 取终态关系；表 7-1 的 TC-02/03/09 写法是 `ADOPT`+`adoptedVersionId:31`（或 `AUTO_PASS`）不带 `valueJson.relation` → 曾实跑 relationCount 0 | backend-modules | 2026-12-31 | CLOSED | 已修：`server/modules/annotation/service/index.js:1866-1946` 由 `basedOnVersionIds` 的 SUBMITTED 关系版本按 `dedupKey` 建候选集，`ADOPT`/`AUTO_PASS` 无 `valueJson.relation` 时按 `adoptedVersionId`（缺省取 `candidates[0]`）解析终态关系并重绑嵌套端点。qa 侧新增冻结用例：`tests/integration/workflow.test.js`「E12 关系裁定提交：ADOPT/AUTO_PASS 无 valueJson.relation」——3 条条目仅带 `targetKey/action/adoptedVersionId/reason`（`AUTO_PASS` 不带 `reason`，遵 TC-UC12-16 规则）→ `200 relationCount:3`、`unique_relation_sets=1`、`unique_relations=3`（`S/A/J`）、`unique_relation_endpoints=7`（含 1 行 `child_unique_relation_id` 非空的嵌套端点）、doc v9 `ADJUDICATED`、`RELATION_ADJUDICATION/relation.adjudication.submit/SUCCESS` 审计 1 行；`test:integration` 38/38 pass。TC-02/03/09 的 ADOPT-only 断言在 P3 夹具就绪后按同口径落地 |

| GAP-024 | **E06 `PROPOSITION_FINALIZE_RELOCKED` 经 HTTP 不可达**：`POST …/proposition-adjudication/reopen-personal-finalization`（E05）把文书置 `PROP_ADJ_SUSPENDED` 后，标注人既不能 `PUT …/proposition-versions/current`（`annotation/service/index.js:612` 的 `PROPOSITION_EDITABLE_STATES=['PENDING_ANNOTATION','PROPOSITION_ANNOTATING']` 不含 `PROP_ADJ_SUSPENDED`）也不能 `POST …/proposition-versions/finalize`（`savePropositionDraft`/`finalizePropositionVersion` 均对该状态返回 `409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED`）；且 `finalizePropositionVersion` 只 apply `PROPOSITION_FINALIZED`，`WorkflowPort` 的 `PROPOSITION_FINALIZE_RELOCKED` 分支（`workflowPort.js:340`）**无任何调用点** → 「重开后重新定版」链路走不通（L2：T7 15 DocEvent 覆盖；UC-11/UC-12 重开场景） | backend-modules | 2026-12-31 | CLOSED | 实跑证据（探针，与 `tests/integration/workflow.test.js`「E04/E05」用例同流程）：E05 返回 200 `docStatus:'PROP_ADJ_SUSPENDED'`、`annotation_versions` 旧 FROZEN→SUPERSEDED + 新 DRAFT v2、`adjudications`（PROPOSITION）→`SUSPENDED`；随后 `PUT proposition-versions/current` → `409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED {docState:'PROP_ADJ_SUSPENDED'}`、`POST proposition-versions/finalize` → 同 409。E05 侧已在 L2 断言通过；E06 未以 skip 充通过，待 backend 放开 `PROP_ADJ_SUSPENDED` 可编辑并在全员 FROZEN 后 apply `PROPOSITION_FINALIZE_RELOCKED`；**P3 最终复核关闭（2026-12-31，backend 修复后）**：① `PROPOSITION_EDITABLE_STATES` 增补 `PROP_ADJ_SUSPENDED`（`server/modules/annotation/service/index.js:23-28`），挂起态保存草稿**不触发 E02**、不改挂起态（`:673-676`）；② `finalizePropositionVersion` 在 `docState==='PROP_ADJ_SUSPENDED'` 时 apply **`PROPOSITION_FINALIZE_RELOCKED`**（`:837`），`WorkflowPort` 按全员 FROZEN 决定回 `PENDING_PROPOSITION_ADJUDICATION` 或保持挂起（`workflowPort.js:340-346`）；③ 裁定人续存草稿允许 `SUSPENDED → DRAFT`（`server/modules/adjudication/service/index.js:717-733` + `adjudication/repo/index.js:206-223` `resumeSuspendedDraft`）。qa 新增回归：`tests/integration/workflow.test.js`「E06 重锁」——实测 ④ 挂起态 `PUT proposition-versions/current` → 200（DB 仍 `PROP_ADJ_SUSPENDED`、文书 version 不变、审计增量 0）；⑤ `POST …/finalize`（K-RL1）→ 200 `docStatus:'PENDING_PROPOSITION_ADJUDICATION'`、新版本 FROZEN、文书 version +1、任务投影 `PENDING_PROPOSITION_ADJUDICATION`、审计 `PROPOSITION_FINALIZE/proposition.finalize/SUCCESS` +1；⑥ 同 key 重放 → 200 `replayed:true`（0 审计/版本不变）、新 key → 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED` + 审计 `PROPOSITION_FINALIZE/DENIED`；⑦ 裁定人 PUT 命题草稿 → 200 `DRAFT`（v2→v3）、`docStatus:'PROPOSITION_ADJUDICATING'`、`based_on_version_ids` 刷新为新 FROZEN 版本；⑧ 提交 → 200 14 字段 VO `docStatus/taskStatus:'RELATION_ANNOTATING'`、`unique_proposition_sets` FORM、活动命题集指针切换。`test:integration` **44/44 pass** → GAP 关闭 |
| GAP-025 | **修订唯一命题集后 ADOPT-only 条目无法解析终态关系**（行为观察，不阻断）：`reviseUniquePropositionSet` 生成的新唯一命题集（`#4`）有新 id，而个人 `relation_endpoints` 仍指向旧集（`#101–#105`）；`commitUniqueRelationSet` 用 `propCodeById`（新集）映射个人端点 → 全部 `null` → 候选被丢弃 → `ADOPT`/`AUTO_PASS` 无 `valueJson.relation` 时终态关系数 0，最终报 `422 VALIDATION_EMPTY_RELATION_NOT_DECLARED`（错误码指示不直观，实为候选解析空） | backend-modules | 2026-12-31 | CLOSED | `tests/e2e/uc12/TC-UC12-13.test.js` ④ 以 `valueJson.relation` 显式重绑（端点用稳定 `propCode p1..p5`）后 200 ADJUDICATED、终态唯一关系集基线 = 新命题集、端点 `baseline_prop_set_id=#4` 复合 FK 满足；表 7-1 未规定 TC-13 ④ 的条目写法，故不构成判据冲突。建议 backend 在修订后以 `propCode` 回退映射候选端点，或对「解析出 0 条关系且未声明空关系」给出更贴切的校验码；**P3 最终复核关闭（2026-12-31，backend 修复后）**：`commitUniqueRelationSet` 改为按「`propCode` 跨修订稳定」回退映射候选端点（`server/modules/annotation/service/index.js:2030-2078` 的 `propCodeForEndpoint`：新集 id 映射不到时用基线集 id → `propCode`）。qa 新增回归：`tests/e2e/uc12/TC-UC12-13.test.js`「⑤ 修订后 ADOPT-only」——基线 B 修订 #102 → 新集 `#4`（`#3` SUPERSEDED、`propCode` 仍 p1..p5、新集命题 id 为新值）→ PUT draft 以 `RESOLVE_RELABEL` 清零 #301/#303 → **不带 `valueJson.relation` 的 `ADOPT`-only 提交** → 200 `relationCount:3`、`docStatus:'ADJUDICATED'`、`docVersion:10`；DB：唯一关系集基线 `#4`、`unique_relations` 3（`r1:S|p1|p2` / `r2:A|p3|r1` / `r3:J|p2|p4|p5`）、`unique_relation_endpoints` **7 行**（`baseline_prop_set_id=4`、`unique_proposition_id` 全部属 `#4` 的唯一命题、嵌套端点 1 行 child 属同结果集）、快照记 `#4`、任务 `ADJUDICATED`、审计 `RELATION_ADJUDICATION/relation.adjudication.submit/SUCCESS` +1。`test:e2e` **42/42 pass** → GAP 关闭（原「错误码指向不直观」的文案建议仍可作为后续优化，不构成缺口） |
| GAP-026 | **`c_tc_uc12_final.sql` 的幂等 `result_json` 仅 6 字段**（`uniqueRelationSetId/snapshotId/relationCount/docStatus/taskStatus/replayed`），短于 `RelationAdjudicationResultVO` 14 字段；且 `request_hash` 为占位 64 hex | db-migration | 2026-12-31 | CLOSED（按口径处理，不阻断） | `database/reports/p3_grants_fixtures.md` §4 第 6 条已裁决「占位哈希口径保留，qa 以 `applySql` 覆写或以串行 HTTP 前置处理同键重放」；`tests/e2e/uc12/TC-UC12-15.test.js` 以 `applySql` 把 `request_hash` 覆写为本次请求的 `sha256(canonicalStringify({operatorId,taskId,documentId,cmd}))`（公式复述在 `tests/helpers/adjudication.js`，不 require server 模块），重放 200 `replayed:true` 且按夹具提供的 6 字段断言（不对夹具未提供的字段臆造断言）；完整 14 字段 VO 由 TC-UC12-02（HTTP 提交）与 TC-UC12-03 覆盖 |
| GAP-027 | **`RELATION_NESTING` 差异类型经 HTTP 不可达（死分支）**：`machineDiff` 的 `relationEndpointMultisetKey`（`kind:ref` 排序串）已含 `kind`，故判定 `rel.multisetKey === stdRel.multisetKey && rel.kindKey !== stdRel.kindKey` 恒不可能同时成立；`teaching_diff_items.diff_type` 7 值中经 HTTP 仅可达 6 类（`MISSING`/`EXTRA`/`PROPOSITION_BOUNDARY`/`PROPOSITION_LABEL`/`RELATION_TYPE`/`RELATION_DIRECTION`）（L3：TC-UC17-04；RID-F6-10/BR-77） | backend-modules | 2027-01-01 | CLOSED | 2027-01-01 修复后复核通过：backend 改为「同关系类型 + 端点 `kind` 多重集不同（`kindKey` 差集）+ 至少 1 个 `kind:ref` 共有端点」判定，按共有端点数降序贪心配对（`server/modules/teaching/service/machineDiff.js:97-125` `sharedEndpointCount`、`:330-360` `nestingCandidates`）；`TC-UC17-04/1` 更新为 **7 类 diff 全部可达**（#12 嵌套探针 1 条 `RELATION_NESTING`：`objectKind:RELATION/standardCode:r2/studentCode:r2/knowledgePoint:J/pattern:null`、detail 为端点类型描述；`summary.relation {standard:3,student:3,matched:2,missing:0,extra:0}`；DB 落 1 行两侧对象 id 非空、`knowledge_point_id=NULL`；三作答合并 `DISTINCT diff_type` = 7 类）并实跑通过。原最小证据（保留历史）：`server/modules/teaching/service/machineDiff.js:97-111`（`endpointMultisetKey`/`endpointKindKey`）、`:311-331`（`RELATION_NESTING` 判定）；`tests/e2e/teaching/TC-UC17-04.test.js:54` 实测三份作答（含嵌套探针 #12）合并 `teaching_diff_items` 的 `DISTINCT diff_type` = 6 类、`RELATION_NESTING` 0 行（测试显式断言该集合，不写 7/7 已覆盖）。不阻断教学流程（机器差异仍只列不判/`blocking:false`），待 backend 修比对口径或增列嵌套判定后补测；**不 skip、不改测试迁就实现** |
| GAP-028 | **`POST /teaching/practices` 缺班级归属必填校验失效**：`body.classId === undefined && body.classId === null` 恒 false → 缺 `classId`/`externalClassId` 时落到 `resolveClass` 返回 **404** `NOT_FOUND_TASK`（`data.resource` 为 `TEACHING_CLASS`），与 §2.2(g)「必填缺失 → 422 `VALIDATION_REQUIRED_FIELD_MISSING`」及实现原意不符（L3：TC-UC16-03/3） | backend-modules | 2027-01-01 | CLOSED | 2027-01-01 修复后复核通过：`service/index.js:940-953` 改为 `hasClassId`/`hasExternalClassId` 二选一必填（缺失/空串均视为未给出）→ `invalidWith` 422 `issues[0]={bizCode:'VALIDATION_REQUIRED_FIELD_MISSING', field:'classId', detail:'缺少必填字段 classId'}`；`TC-UC16-03/3` 按冻结规格断言完整 issue 对象（含 `detail`）并实跑通过（`npm --prefix tests run test:e2e` 88/88）。原失败证据（保留历史）：`server/modules/teaching/service/index.js:942-948`（恒 false 条件）；`npm --prefix tests run test:e2e` → `TC-UC16-03/3` 失败（实际 404 `NOT_FOUND_TASK` vs 期望 422 `VALIDATION_REQUIRED_FIELD_MISSING`、`data.issues[0].field` 为 `classId`；未落库、审计 1 行）。建议：条件改 `(body.classId == null && body.externalClassId == null)` → 422 `{issues:[{bizCode:`VALIDATION_REQUIRED_FIELD_MISSING`, field:`classId`}]}`；测试保留 422 期望，不放宽 |
| GAP-029 | **学生练习详情 `mySubmissions[].latestReview` 恒 null**：`getPractice` 组装学生 `mySubmissions` 时传 `review=null`，与 §2.2(g)「`TeachingPracticeDetailDTO` 的（学生）`mySubmissions[]` 为 `TeachingSubmissionDTO`（含 `latestReview`）」不符；复评反馈仅在 `GET /teaching/practices/:id/submissions` 可见（L3：TC-UC17-08/3） | backend-modules | 2027-01-01 | CLOSED | 2027-01-01 修复后复核通过：`getPractice` 学生 `mySubmissions` 取该 comparison 最新 review 并经 `toStudentReviewView` 去 `reviewerId`（`service/index.js:1138-1156`）；`TC-UC17-08/3` 断言 `mySubmissions[0].latestReview` 非空、`grade='PARTIAL'`、无 `reviewerId` 并实跑通过（`npm --prefix tests run test:e2e` 88/88）。原失败证据（保留历史）：`server/modules/teaching/service/index.js:1147`（`buildSubmissionDto(resultSet, comparison, contentToDto(content), diffItems, null)`）；`TC-UC17-08/3` 失败（`mySubmissions[0].latestReview` 实际 `null` vs 期望最新复评对象；`TC-UC17-08/2` 已证明 `GET …/submissions` 侧回显正确且学生视图不含 `reviewerId`）。建议：详情按 comparison 取最新 review 并按 `toStudentReviewView` 去 `reviewerId`；测试保留非空期望，不放宽 |

## 2. 阶段实跑记录（P1，2026-12-31）

- 环境：Node `v24.18.0`；MySQL `26.7.0`（`MySQL Community Server - GPL`）；测试库 `argument_annotator_v2_test`；
  DDL 源 `database/schema_v2.sql`，sha256 前 8 位 `5f53fc12`（全量见 `db/bootstrap.js` 输出）。
- 命令与结果（仓库根，凭据由本地被忽略的 `tests/.env` 注入，凭据值不落盘）：
  - `npm --prefix tests run db:bootstrap` → 退出码 0，`tables=27/27`，种子 `users=1 admin#1 guideline#1(v1.2/PUBLISHED) element_types=12 relation_types=5`。
  - `npm --prefix tests run test:unit` → 守卫打印 12 个测试文件，**146 pass / 0 fail / 0 skip**（kernel-domain 的 L1 冻结 12 文件：domain 7 + kernel 5；其中 9 文件/107 项先落、`identity/audit/snapshot` 3 文件同日补齐后合计 146）。
  - `npm --prefix tests run test:db` → 4 文件 35 项全通过（`bootstrap-guard` 12 项、`constraints` 6 项、`ddl` 10 项、`fixtures` 7 项）；`constraints.test.js` 实跑 db 脚本 55/55 `ALL_PASS`（exit 0）。
  - `npm --prefix tests run test:contract` → 7 项全通过（ESLint 5 + depcruise 2，含「违规样本必被检出」自检）。
  - `npm --prefix tests run lint` → `0 errors, 134 warnings`（warnings 全部来自既有 `server/routes`、`server/utils`、`server/app.js`、`server/container.js` 旧代码，P1 报告基线；`tests/` 单独 lint 为 0 problems）。
  - `npm --prefix tests run depcruise` → `0 errors, 0 warnings, 1 info`（93 modules / 163 dependencies，随 kernel/backend 模块落地增长；info 为 `server/domain/types.js` 的 no-orphans 报告）。
  - `npm --prefix frontend test` / `npm --prefix frontend run check` → 81 pass / 2 todo / 0 fail；20 文件 0 失败（GAP-007 关闭依据）。
- **未运行/未覆盖（如实记录，不计通过）**：`test:integration`、`test:e2e`（无文件，见 GAP-009）；`test:frontend`（`tests/frontend/*.mjs` 属 P4）；
  26 条 TC 的 HTTP+DB 断言（P2/P3，见 GAP-003/004/008/009；GAP-002 已由 kernel 补第 60 码关闭，契约测试文件本身仍属 P2/T8）；CI 远端未实际触发（工作流 YAML 已本地解析校验，见下）。
- CI 工作流本地校验：`python -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml'))"` 可解析，jobs=`backend-test`/`frontend`，
  `services.mysql.image=mysql:8.4`，后端 job 13 步（含 server 依赖安装与 MySQL 客户端/Python 准备步）、前端 job 7 步；远端运行待 push 后由 lead 确认（需配置 Secret `CI_MYSQL_ROOT_PASSWORD`）。

## 3. 阶段实跑记录（P2，2026-12-31，qa-verify）

> 环境：Node `v24.18.0`；MySQL `26.7.0`（`MySQL Community Server - GPL`，`@@sql_mode` 含 `STRICT_TRANS_TABLES`）；
> 测试库 `argument_annotator_v2_test`；DDL 源 `database/schema_v2.sql` sha256 前 8 位 `5f53fc12`；
> 凭据由本地被忽略的 `tests/.env` 注入（`set -a; . ./tests/.env; set +a`，不打印、不提交）。
> 全部命令**串行**执行（遵循 GAP-010 约定），测试库每例由 `tests/db/fixtures.js` 独立重建。
> **结论先行（2026-12-31 qa 独立复跑，backend 按裁决修复后）：全部门禁绿——**
> **`db:bootstrap` exit 0（`tables=27/27`）；`test:unit` 146 pass；`test:db` 35 pass；`test:integration` 38 pass；
> `test:e2e` 11 pass；`test:contract` 38 pass；`lint` 0 errors / 98 warnings；`depcruise` 0 errors / 0 warnings / 1 info；
> `frontend test` 119 pass / 2 todo；`frontend run check` 45 文件 0 失败。0 fail / 0 skip。**
> P2 初跑（同日 20:1x）的 8 项失败已全部随 GAP-016③/019/021/022 的裁决与修复转绿，断言未放宽。

### 3.1 交付（本轮新增/修改，均在本角色授权路径 `tests/**`）

- 新增 `tests/integration/workflow.test.js`（**14 项**：E01 正/负/无成员/无文书、E14 正/负/缺 confirm、reset 正/负、
  TaskDTO/详情读取与 `reasonText` 派生、`GET /tasks/my` 过滤、E10 迟到关系版本、E02/E03 命题草稿→定版+幂等+审计、
  **E12 关系裁定提交 ADOPT/AUTO_PASS 无 `valueJson.relation` → 候选解析终态关系（GAP-023 关闭依据）**）；
- 新增 `tests/integration/permission.test.js`（11 项：账号级 `assertCanCreateTask`/`assertCanManageTask`、403 先于状态、
  `PUT …/members` 403/兼任 403/角色不符 422/正向 200+`td.version+1`+`member.update` 审计/状态守卫 409/`CONFLICT_OWNER_LOCKED`、
  文书详情非成员 403）；
- 新增 `tests/integration/idempotency.test.js`（7 项：缺失/65 字符/纯空白 key → 422、403 先于 422、同 key 重放 `replayed:true`、
  同 key 异 payload 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`、已裁定后新 key 409 `CONFLICT_STATE_DOCUMENT_LOCKED`）；
- 新增 `tests/integration/audit.test.js`（**6 项**：审计映射单点自检、`ACCESS_DENIED` 含 `trace_id==traceId`、`GUIDELINE/guideline.import`、
  **`POST /guides` 缺 `parsed.versionNo` → 422 + `GUIDELINE/FAILED` 审计（GAP-020 冻结依据）**、
  `MEMBER_PERMISSION/user.can-export.grant`、只读 GET 不写审计）；
- 新增 `tests/contract/legacy-410.test.js`（**27 项**：BE-Q2 冻结 14 行——P2 写批 #1–#9 在 `LEGACY_410_BATCHES=task-assign,annotations-write,adjudicate,labels`
  下逐行断言 410 + 精确 `bizCode` + `replacementEndpoints` 形状（#7 恰 10 条）+ 不写业务审计；P3/P4 批 #10–#14 / 保留路由断言「非 410」；
  另断言批次开关默认空时不 410（可回退）；**新增 `server/.env.example` P2 建议值恰为四批且不含 `exports`/`annotations-read`/`teaching`、
  `server/app.js` 默认取 env（未设即空批）（GAP-017 关闭依据）**）；
- 新增 `tests/contract/http-probe.test.js`（4 项：`/health` P1–P2 旧信封、未知路由 404 kernel `NOT_FOUND_TASK`+`data{method,path}`+`traceId`、
  入站 `X-Trace-Id` 复用、`/exports/*` P2 仍保留）；
- 新增 `tests/e2e/uc12/{TC-UC12-01,TC-UC12-07a,TC-UC12-07b,TC-UC12-08,TC-UC12-14a,TC-UC12-14b,TC-UC12-15}.test.js`（7 个 TC 文件 11 项）；
- 新增 `tests/helpers/case.js`（用例夹具外壳：进程内 app + supertest + 可重绑定连接池 + 基线重建 + 审计增量断言）；
- 修改 `tests/helpers/http.js`（B5 静态预检 `inspectAppExport/assertInProcessAppReady`、`DB_*` 强制映射自 `TEST_DB_*` 且
  require 后恢复 `DB_NAME`（避免误触 `DB_NAME_EQUALS_DEV_DB_NAME`）、默认 `server/db` 单例池跟踪/释放（避免 1049 与 node --test 挂起）、
  `createSupertestClient`、`startTestServer` 子进程兜底、`normalizeResponse` 支持 fetch `Headers`）；
- 修改 `tests/helpers/db.js`（`createResettablePool`）、`tests/helpers/assert.js`（`AUDIT_ACTIONS/AUDIT_MAP` 补 `member.update`、
  `guideline.*`、`task.expert-switch.update`、`user.can-export.*` 端点键；`expectedAuditOutcome` 按 QA-Q2 5 仅对
  `access.denied`/成功 action/`CONFLICT_PENDING_ITEMS→relation.adjudication.rejected` 精确断言 action，其余失败只断 event_type+result）；
- 修改 `tests/GAPS.md`、`tests/README.md`（本文件 §3 与套件说明）。

### 3.2 实跑命令与结果（2026-12-31 收尾复跑，仓库根，全部串行）

| 命令 | 结果 | 说明 |
|---|---|---|
| `npm --prefix tests run db:bootstrap` | **exit 0**，`tables=27/27` | `DDL source: database/schema_v2.sql sha256=5f53fc12…`；种子 `users=1 admin#1 guideline#1(v1.2/PUBLISHED) element_types=12 relation_types=5`；MySQL `26.7.0` + `STRICT_TRANS_TABLES` |
| `npm --prefix tests run test:unit` | **146 pass / 0 fail / 0 skip** | P1 基线未回退（12 个 kernel/domain 文件） |
| `npm --prefix tests run test:db` | **35 pass / 0 fail / 0 skip**（exit 0） | bootstrap-guard 12 + constraints 6（db 脚本 55/55 `ALL_PASS`）+ ddl 10 + fixtures 7 |
| `npm --prefix tests run test:integration` | **38 pass / 0 fail / 0 skip**（exit 0） | audit 6 + idempotency 7 + permission 11 + workflow 14；初跑 31/36 的 5 项失败（GAP-019/021）已转绿，另新增 2 项冻结用例 |
| `npm --prefix tests run test:e2e` | **11 pass / 0 fail / 0 skip**（exit 0） | 7 个 TC 文件全绿（初跑 8/11 的 3 项失败 GAP-022/016③/021 已转绿） |
| `npm --prefix tests run test:contract` | **38 pass / 0 fail / 0 skip**（exit 0） | 静态规则 7 + http-probe 4 + legacy-410 27 |
| `npm --prefix tests run lint` | **0 errors / 98 warnings**（exit 0） | `tests/` 单独 0 problems；warnings 全为 `server/` 既有旧代码基线（routes/utils 等） |
| `npm --prefix tests run depcruise` | **0 errors / 0 warnings / 1 info**（exit 0） | 94 modules / 158 dependencies；info = `server/domain/types.js` no-orphans |
| `npm --prefix frontend test` | **119 pass / 2 todo / 0 fail** | 121 项（含 2 个 todo，不计通过） |
| `npm --prefix frontend run check` | **45 文件 / 0 失败** | 无跳过 |

E2E 通过明细（11/11）：`TC-UC12-01`、`TC-UC12-07a`×2（含权限预检先于幂等键）、`TC-UC12-07b/1`（#31 → `FORBIDDEN_NOT_MEMBER`）、
`TC-UC12-07b/2`（#12 → `FORBIDDEN_NOT_ADJUDICATOR`）、`TC-UC12-08`（`FORBIDDEN_INDEPENDENCE` + `conflictRole:'ANNOTATOR'`）、
`TC-UC12-14a`、`TC-UC12-14b/A`、`TC-UC12-14b/B`、`TC-UC12-14b/C`、`TC-UC12-15`。
说明：`TC-UC12-14a` 使用已注册码 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`（GAP-018 口径已定）；
`TC-UC12-07b/1` 按 BE-Q4 4.1 断言 `FORBIDDEN_NOT_MEMBER`（GAP-016②，qa spec 已回写、设计表 7-1 文案待 docs）。

### 3.3 初跑失败的闭环证据（2026-12-31 20:1x 失败 → 收尾复跑转绿）

| 初跑失败项 | 初跑实际 vs 期望 | 归属/修复位点 | 收尾复跑结果 |
|---|---|---|---|
| integration 幂等重放 / 异 hash / 已裁定后新 key（3） | 首次 `POST …/relation-adjudication/submit` → HTTP 500 `INTERNAL_ERROR` | GAP-021；`server/modules/annotation/repo/index.js:869-893`（列/枚举修正） | **3 项通过**（200 `replayed:true` / 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED` / 409 `CONFLICT_STATE_DOCUMENT_LOCKED`） |
| e2e TC-UC12-15（1） | 前置 submit 500 | GAP-021（同上） | **通过**（3 关系/7 端点、doc v9 `ADJUDICATED`、workspace 只读、新 key 409、原 key 重放 `replayed:true`） |
| integration E01 非 DRAFT 409 / E01 无成员 422（2） | 实际审计 1 行 `MEMBER_PERMISSION/task.submit/DENIED\|FAILED`，期望 0 行 | GAP-019；`server/modules/task/service/index.js:970-984`（仅 401/403 写 `ACCESS_DENIED`） | **2 项通过**（审计增量 0 行） |
| e2e TC-UC12-01（1） | 409 ✓ 但 `data:null`；期望 `{taskDocumentId, requiredUseCase:'UC-11'}` | GAP-022；`server/modules/adjudication/service/index.js:1023-1029`（`data` 补齐） | **通过**（409 + 已注册码 + `data{taskDocumentId:42, requiredUseCase:'UC-11'}` + 整体回滚） |
| e2e TC-UC12-08（1） | 403 `FORBIDDEN_NOT_ADJUDICATOR`；期望 `FORBIDDEN_INDEPENDENCE`（`conflictRole:'ANNOTATOR'`） | GAP-016③；`server/modules/task/service/taskAccessPort.js:142-163`（优先级 `NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR`） | **通过**（403 `FORBIDDEN_INDEPENDENCE` + `data{reason:'INDEPENDENCE', conflictRole:'ANNOTATOR'}` + 0 业务写入） |

初跑新增冻结（本轮补写、已通过）：`workflow.test.js` E12 ADOPT-only（GAP-023）、`audit.test.js` `/guides` 422（GAP-020）、
`legacy-410.test.js` `.env.example`/`app.js` 默认批（GAP-017）。

### 3.4 未运行/未覆盖（不计通过；P2 不能关闭的项）

- 未落地 TC（GAP-014/GAP-009）：UC-12 其余 10 个 TC（02/03/04a/b/c/05a/b/06/09/10a/10b/11/12/13）、
  `tests/e2e/uc11/TC-UC11-10.test.js`、`tests/e2e/uc14/TC-UC14-12/13.test.js`（待 `c_tc_uc12_*` 夹具与 P3 接口）→ **P3 才能关闭**；
  `TC-UC12-15` 仍以串行 HTTP 重建 TC-03 终态（非 `c_tc_uc12_*` 的 #701/#901 精确 id），夹具交付后恢复精确 id 断言；
- 未覆盖 DocEvent（GAP-015）：E04/E05/E06/E07（命题裁定工作台/草稿/提交/重开）、E08（修订重绑）、E09/E15（关系标注开始/草稿）、
  E13（导出）→ 已覆盖 7/15（E01/E02/E03/E10/E11/E12/E14）；
- 并发子例（`TC-UC12-12⑤`，P3）、`test:frontend`（`tests/frontend/*.mjs`，P4）、手测（`tests/acceptance/`，P4）未落地；
- P3/P4 批 410（`exports`/`annotations-read`/`teaching`）按计划未启用，本轮只断言「未提前 410」；
- `TC-16/17g` 的服务层扩展字段（GAP-003）、`/health` 与保留路由统一信封（GAP-004）、`documents/500` 示例路径（GAP-008）
  仍按 P3/P4 计划跟踪；
- **并发测试库风险（GAP-010）未根治**：`argument_annotator_v2_test` 仍被 qa（`tests/db/*`、fixtures 重建）与
  db（`run_constraint_tests.py`）共享，需串行独占窗口或库名分片（P3 并跑时风险升高，待 lead 裁决）；
- 文档文案待回写（不阻塞测试，非 qa 写入范围）：设计表 7-1 的 TC-UC12-07b/1 与 TC-UC12-14a 文案（GAP-016②/GAP-018）、
  `docs/specs/backend-modules.md` §2.2(c)（GAP-020）与 §3.2（GAP-018）；
- CI 远端未实际触发（工作流 YAML 已在 P1 本地解析校验；push 前需配置 Secret `CI_MYSQL_ROOT_PASSWORD`）。

## 4. 阶段实跑记录（P3，2026-12-31，qa-verify）

> 环境：Node `v24.18.0`；MySQL `26.7.0`（`MySQL Community Server - GPL`，`@@sql_mode` 含 `STRICT_TRANS_TABLES`）；
> 测试库 `argument_annotator_v2_test`；DDL 源 `database/schema_v2.sql` sha256 前 8 位 `5f53fc12`；
> 凭据由本地被忽略的 `tests/.env` 注入（`set -a; . ./tests/.env; set +a`，不打印、不提交）。
> 全部命令**串行**执行（遵循 GAP-010 约定），每条 TC 独立由 `tests/db/fixtures.js` 重建基线/变体，结束 `cleanup()`。
> **结论先行（2026-12-31 qa 独立复跑，P3 全量）：全部门禁绿——**
> **`db:bootstrap` exit 0（`tables=27/27`）；`test:unit` 146 pass；`test:db` 41 pass；`test:integration` 44 pass；
> `test:contract` 51 pass；`test:e2e` 42 pass（26 个 TC 文件）；`lint` 0 errors / 33 warnings；
> `depcruise` 0 errors / 0 warnings / 1 info（91 modules / 143 deps）；`frontend test` 148 pass / 2 todo；
> `frontend run check` 55 文件 0 失败。0 fail / 0 skip。**

### 4.1 交付（本轮新增/修改，均在本角色授权路径 `tests/**`）

- 修改 `tests/db/fixtures.js`：P3 变体改为**自包含**加载（`00_seed_base.sql` + 单个 `c_tc_uc12_<variant>.sql`，
  不叠加基线），新增 `P3_VARIANTS` / `normalizeVariant` / `variantFile` / `setupVariant`；`setup(baseline,{variant})`
  仍可用（忽略基线，返回 `{variant, selfContained:true, files}`）；未知变体名抛 `ConfigError`（不静默回落基线）。
- 修改 `tests/fixtures/ids.js`：新增 `P3_VARIANTS`、`FIXTURE_FILES.P3_*` 与 P3 期望常量（`#201–#205`、`K1/K7`、
  审计行数、`adjudication_items` 动作序列、角色图成环键等）。
- 修改 `tests/db/fixtures.test.js`：新增「P3 自包含变体夹具」describe 6 项（4 变体计数/固定 id/状态 +
  与基线互不叠加 + 未知变体拒绝）；`test:db` 35 → **41 项**。
- 新增 `tests/helpers/adjudication.js`：裁定路径/条目载荷/`propositionTargetKey` 与幂等 `requestHash` 公式**复述**
  （不 require server 模块）。
- 修改 `tests/helpers/case.js`：新增 `setupVariant(variant, opts)`。
- 修改 `tests/contract/legacy-410.test.js`（27 → **33 项**）：P2 写批改为 #1–#6/#8–#9；**#7 旧裁定路由 P3 已删 → 404
  `NOT_FOUND_TASK`**（含批次开关关闭同 404 + 静态核对 10 条替代端点仍在 410 清单）；新增 **P3 读/导出批 #10–#13**
  在「六批」服务下逐行 410 + 精确 `bizCode` + `replacementEndpoints` + 不写审计；仅 P2 四批时 #10–#13 → 404（非 410）；
  P4 教学批不 410；`.env.example` 断言改为 **P3 六批**且不含 `teaching`。
- 修改 `tests/contract/http-probe.test.js`（4 → **11 项**）：`/health` 切统一信封；`/exports/*` 静态目录下线
  （无 token → 401 `AUTH_REQUIRED`；带 token → 404 `NOT_FOUND_TASK`；`/exports/:exportId/download` 未被静态截获）；
  保留路由统一信封（`GET /labels`、`GET /admin/users`、`POST /auth/login`、未登录 401）；非管理员 `/admin/users`
  → 403 `FORBIDDEN_NOT_GUIDE_ADMIN`。
- 修改 `tests/integration/workflow.test.js`（14 → **18 项**）：新增 E11（关系裁定草稿首存）、E09/E15（关系标注草稿
  首存/续存）、E04/E05（命题裁定草稿 + 重开个人定版）、多文书任务 9 态/11 态投影。
- 修改 `tests/integration/idempotency.test.js`（7 → **8 项**）：EXPORT scope 幂等（同 key 重放 `replayed:true`
  且**不新增** exports 行；同 key 异 payload → 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`）。
- 新增/重写 E2E 13 个 UC-12 TC 文件（02/03/04a/04b/04c/05a/05b/06/09/10a/10b/11/12/13/16/17）+ 重写
  `TC-UC12-15`（改用 `final` 夹具 `#701/#901/#711` 精确 id）+ 新增 `tests/e2e/uc11/TC-UC11-10.test.js`、
  `tests/e2e/uc14/TC-UC14-12.test.js`、`tests/e2e/uc14/TC-UC14-13.test.js`（含未裁定文书结果查阅补充用例）。
- 修改 `tests/GAPS.md`（本文件）、`tests/README.md`、`docs/specs/qa-verify.md`、`docs/plans/qa-verify.md` 的 P3 状态与实跑记录。
- **最终复核追加（2026-12-31，GAP-024/025 修复后）**：`tests/integration/workflow.test.js` 新增「E06 重锁」回归（workflow 18 → **19**、integration 43 → **44**）；`tests/e2e/uc12/TC-UC12-13.test.js` 新增「⑤ 修订后 ADOPT-only」回归（e2e 41 → **42**）；GAP-024/025 关闭。

### 4.2 实跑命令与结果（2026-12-31 P3 最终复核，仓库根，全部串行；GAP-024/025 修复后复跑）

| 命令 | 结果 | 说明 |
|---|---|---|
| `npm --prefix tests run db:bootstrap` | **exit 0**，`tables=27/27` | `DDL source: database/schema_v2.sql sha256=5f53fc12…`；种子完好；MySQL `26.7.0` + `STRICT_TRANS_TABLES` |
| `npm --prefix tests run test:unit` | **146 pass / 0 fail / 0 skip** | L1 12 文件未回退 |
| `npm --prefix tests run test:db` | **41 pass / 0 fail / 0 skip** | bootstrap-guard 12 + constraints 6（db 脚本 55/55 `ALL_PASS`）+ ddl 10 + fixtures **13**（基线 7 + P3 变体 6） |
| `npm --prefix tests run test:integration` | **44 pass / 0 fail / 0 skip** | audit 6 + idempotency 8 + permission 11 + workflow **19**（含 E06 重锁回归） |
| `npm --prefix tests run test:contract` | **51 pass / 0 fail / 0 skip** | static-rules 7 + http-probe 11 + legacy-410 33 |
| `npm --prefix tests run test:e2e` | **42 pass / 0 fail / 0 skip** | 26 个 TC 文件全部执行（UC-12 23 条 + UC-11-10 + UC-14-12 + UC-14-13；含 `TC-UC12-13` ⑤ 回归） |
| `npm --prefix tests run lint` | **0 errors / 33 warnings** | `tests/` 0 problems；warnings 全为 `server/` 旧路由基线（P3 清理后由 98 降至 32；GAP-024/025 修复后 33） |
| `npm --prefix tests run depcruise` | **0 errors / 0 warnings / 1 info** | 91 modules / 143 dependencies；info = `server/domain/types.js` no-orphans |
| `npm --prefix frontend test` | **148 pass / 2 todo / 0 fail** | 150 项（2 个 todo 不计通过） |
| `npm --prefix frontend run check` | **55 文件 / 0 失败** | 无跳过 |

E2E 通过明细（41/41，按 TC 编号）：`TC-UC12-01`、`02`×2、`03`×2、`04a`、`04b`、`04c`、`05a`、`05b`、`06`、`07a`×2、`07b`×2、
`08`、`09`、`10a`、`10b`、`11`、`12`×2（含 ⑤ 并发同 key）、`13`×2、`14a`、`14b`×3、`15`、`16`、`17/a`–`17/g`（7 项）、
`TC-UC11-10`、`TC-UC14-12`、`TC-UC14-13`×2。

### 4.3 P3 口径变化与经确认的断言调整（均由 lead 指示 / 已裁决，不是放宽）

| 项 | P2 断言 | P3 断言 | 依据 |
|---|---|---|---|
| `POST /tasks/:id/adjudicate`（#7） | 410 `GONE_USE_PHASED_ADJUDICATION` | **404 `NOT_FOUND_TASK`**（批次开关关闭同 404；10 条替代端点仍在 410 清单，静态核对） | lead 指示：P3 T12 已删除旧路由与旧实现；`server/routes/*` 无该路由接线 |
| `POST /exports`（#10）、`GET annotations/final/review`（#11–13） | 「不 410」 | **未启用 → 404 `NOT_FOUND_TASK`（旧实现已清理）；启用（P3 批）→ 410 + 精确 `bizCode` + `replacementEndpoints`** | BE-Q2 批次表 + P3 T12 清理 |
| `server/.env.example` `LEGACY_410_BATCHES` | P2 四批 | **P3 六批**（+`exports,annotations-read`，仍不含 `teaching`） | GAP-017 + P3 建议值 |
| `/health` | 旧信封（仅 200 + `code===0`） | **统一信封**（`code:0`/`bizCode:OK`/`traceId` 与 `X-Trace-Id` 同值） | GAP-004 关闭 |
| `/exports/*` 静态目录 | P2 仍保留 | **P3 已下线**（无 token 401、带 token kernel 404） | P3 T12 |
| 保留路由信封 | 旧信封 | **统一信封**；`/admin/*` 非管理员 403 `FORBIDDEN_NOT_GUIDE_ADMIN` | GAP-004 + admin 403 统一 |
| `TC-UC12-15` | 串行 HTTP 重建 TC-03 终态（结果集/快照 id 取返回值） | **`c_tc_uc12_final.sql` 自包含夹具**，`#701/#901/#711` 精确 id；重放前以 `applySql` 覆写幂等 `request_hash` | GAP-014 关闭 + GAP-026 |
| P3 变体夹具加载 | 追加在基线之后 | **自包含**：`00_seed_base.sql` + 单个变体，**不叠加基线** | `database/README.md` §11.2 + db 报告 §4 |

### 4.4 未覆盖 / 仍开放（不计通过；P3 最终复核后）

- **GAP-024 / GAP-025 已关闭**（2026-12-31 P3 最终复核，backend 修复后）：E06 经 HTTP 可达（`tests/integration/workflow.test.js`「E06 重锁」）、
  修订后 ADOPT-only 候选回退（`tests/e2e/uc12/TC-UC12-13.test.js` ⑤）；证据与断言位点见 §1 对应行。
- **GAP-010（仍 OPEN）**：共享测试库并发重建风险未根治（本轮 10 条命令全串行、无 1049/重复建表；仍建议 lead 裁决
  串行窗口或库名分片）。
- **GAP-016② / GAP-018（PENDING-CONTRACT，仅文档文案）**：设计表 7-1 的 TC-UC12-07b/1 与 TC-UC12-14a 文案、
  `docs/specs/backend-modules.md` §3.2 由 docs-acceptance 回写（不阻塞测试）。
- **CI 远端未触发**：`.github/workflows/ci.yml` 未改；push 前需配置 Secret `CI_MYSQL_ROOT_PASSWORD`。
- **P4 范围（T11/T12 未做）**：`tests/e2e/teaching/`、`tests/frontend/charIndex.test.mjs`、`test:frontend`、
  `npm --prefix frontend run build`、可选缓存 28 表、`tests/acceptance/`（手测检查表与证据包）。
- 运行时产物：`tests/e2e/uc14/*` 的导出会在 `server/exports/task-88/…` 写文件（`.gitignore` 已忽略
  `server/exports/*`，本轮未提交、未删除他人产物）；`TC-UC12-13`/`TC-UC12-17g`/`TC-UC11-10` 等以 TC 专有参数化
  SQL 构造前置（`applySql`），不复制夹具文件。
- 其他口径注记（不构成缺口）：`TC-UC12-13` ① 在基线 B 的 `affectedRelationIds` 为 `[301,303]`、`PENDING_RELABEL=2`
  （表 7-1 示例 `#311`/3 属 `c_tc_uc12_revision.sql` 夹具终态，B 基线无 `#311`），夹具终态已另用例逐条断言；
  `TC-UC12-17/g` 的 `issues[0]` 形状只在命题裁定阶段成立（关系阶段 `RESOLVE_RELABEL` 为合法动作），故该子例
  以「基线 A + 参数化 SQL 置定版态 → PUT 命题草稿 → POST 命题提交」执行。


## 5. 阶段实跑记录（P4，2027-01-01，qa-verify；GAP-027/028/029 修复后最终复核）

> 环境：Node `v24.18.0` / npm `12.2.1`；MySQL `26.7.0`（`MySQL Community Server - GPL`，`@@sql_mode` 含 `STRICT_TRANS_TABLES`）；
> 测试库 `argument_annotator_v2_test`（本轮 qa 独占；db/backend 已停手）；DDL 源 `database/schema_v2.sql` sha256 前 8 位 `5f53fc12`；
> P4 教学 DDL/夹具：`database/teaching_schema.sql`（15 张 `teaching_*`，与生产表零 FK）+ `database/fixtures/teaching_demo.sql`
> （纯数据 `INSERT IGNORE`：班级 #1/#2、成员 #1–#8、知识点 #1–#5；加载顺序 bootstrap → teaching_schema → 00_seed_base → demo）；
> 凭据由本地被忽略的 `tests/.env` 注入（不打印、不提交）。**全部命令严格串行**；每条教学用例独立 `setupTeaching()` 重建
> （含教学表）→ `cleanup()` 重新 bootstrap 回 27 表；收尾再执行一次 `db:bootstrap` 确认测试库为 bootstrap 态（27/27）。
> **结论先行（2027-01-01 最终复核，全部串行）：全部门禁绿——`db:bootstrap` exit 0（`tables=27/27`）；`test:unit` 150 pass；
> `test:db` 48 pass；`test:integration` 44 pass；`test:contract` 53 pass；`test:e2e` **88 tests / 88 pass / 0 fail / 0 skip（exit 0）**；
> `test:frontend` 6 pass；`lint` 0 errors / 31 warnings（exit 0）；`depcruise` 0 errors / 0 warnings / 1 info（92 modules / 146 deps）；
> `frontend ci` exit 0；`frontend test` 174 pass / 2 todo / 0 fail；`frontend run check` 59 文件 0 失败；
> `frontend run build` exit 0（`dist/index.html` 132.28 kB + `dist/assets/index-CYxVQSby.js` 412.70 kB）。**

### 5.0 GAP-027/028/029 修复后复核（backend-modules 修复；qa 只更新测试断言与文档，未改业务代码）

| GAP | 修复摘要（backend-modules） | 测试断言更新（qa；按冻结规格，不放宽） | 复核结果 |
|---|---|---|---|
| GAP-027 | `RELATION_NESTING` 改为「同关系类型 + 端点 `kind` 多重集不同 + ≥1 个 `kind:ref` 共有端点 + 共有端点数降序贪心配对」（`machineDiff.js:97-125`、`:330-360`） | `TC-UC17-04/1`：#12 嵌套探针断言产出 1 条 `RELATION_NESTING`（`objectKind:RELATION/standardCode:r2/studentCode:r2/knowledgePoint:J/pattern:null`、detail 端点类型描述、无判定字段）；`summary.proposition {4,5,4,0,1}`、`summary.relation {3,3,2,0,0}`；DB 落 1 行（两侧对象 id 非空、`knowledge_point_id=NULL`）；三作答合并 `DISTINCT diff_type` = **7 类**；`RELATION_NESTING` 行数 `=== 1` | PASS |
| GAP-028 | `POST /teaching/practices` 必有 `classId` 或 `externalClassId`（缺失/空串视为未给出）→ 422 `VALIDATION_REQUIRED_FIELD_MISSING`（`service/index.js:940-953`） | `TC-UC16-03/3`：`data.issues` 断言完整 `[{bizCode:'VALIDATION_REQUIRED_FIELD_MISSING', field:'classId', detail:'缺少必填字段 classId'}]`（与 `invalidWith` 全量 422 同形） | PASS |
| GAP-029 | 学生练习详情 `mySubmissions` 取最新复评并经 `toStudentReviewView` 去 `reviewerId`（`service/index.js:1138-1156`） | `TC-UC17-08/3`：`mySubmissions[0].latestReview` 非空、`grade='PARTIAL'`、学生视图不含 `reviewerId` | PASS |

### 5.1 交付（本轮新增/修改，均在本角色授权路径 `tests/**` 与本角色 spec/plan）

- 新增 `tests/db/teaching-fixtures.js`：P4 教学 loader（`readTeachingSchema`/`loadTeachingSchema`/`listTeachingTables`/
  `countAppendixBTables`/`setupTeaching`/`cleanupTeaching`）；库名 token 替换后整文件执行 db 交付 DDL，夹具为纯数据（复用
  `fixtures.assertPureDataFixture` 校验）；`cleanupTeaching()` 重新 bootstrap 并断言回到 27 表且 `teaching_*` 0 张。
- 新增 `tests/db/teaching-ddl.test.js`（**7 项**）：P4-DDL-01（15 教学表 / 总 42 / 附录 B 27 / 表名集合）、
  P4-DDL-02（零跨表 FK 双向 0 行；内部 FK 22 个 / 13 表）、P4-DDL-03（InnoDB + utf8mb4_unicode_ci；无视图/触发器/过程；
  STORED 生成列；15 条 `chk_t*`）、P4-DDL-04（`teaching_schema.sql` 幂等 + 无破坏性语句 + 既有数据不变）、
  P4-DDL-05（可选缓存 + teaching = 43 / 附录 B 28 / 教学 15；恢复 27）、P4-FIX-01（`teaching_demo.sql` 纯数据/固定 id/
  跨班布局/名册 3+2/知识点映射/下游 0 行）、P4-FIX-02（只写教学表、重复加载幂等不覆盖、AUTO_INCREMENT 推进）。
- 修改 `tests/fixtures/ids.js`：新增 `TEACHING`（班级 #1/#2、成员 #1–#8 行、教师 21/1、学生 8/11/12 与 31/99、
  名册 3/2、知识点 #1–#5 与 element_type_code 映射、15 张教学表名、内部 FK 22/13、总表 42/43、`ELEMENT_TYPE`/
  `SECONDARY_ELEMENT_TYPE` 常量）、`FIXTURE_FILES.TEACHING_DEMO`。
- 修改 `tests/config/env.js`：新增 `DDL_TEACHING_SOURCE_RELPATH`、`EXPECTED_TEACHING_TABLE_COUNT=15`。
- 修改 `tests/helpers/case.js`：新增 `setupTeaching(options)`；新增 `tests/helpers/teaching.js`（教学临时副本 `TEXT`/5 段区间、
  标准答案命题/关系、4 类作答样例、HTTP 流程 helper、生产表快照与隔离表清单）。
- 修改 `tests/helpers/http.js`：`createSupertestClient` 支持 `binary:true`（`buffer(true)` + 原样 Buffer）并回传 `text`。
- 新增 `tests/e2e/teaching/`（**15 文件 / 46 项**）：`TC-UC16-03/04/05/06/07`、`TC-UC17-01/02/04/07/08`、
  `TC-UC18-01/02/03/04`、`teaching-boundary`（旧 `/teaching/practice` 404 + 教学/生产表隔离闭环）。
- 修改 `tests/contract/legacy-410.test.js`：`#14 GET/POST /teaching/practice` 增补 **404 `NOT_FOUND_TASK`** 精确断言（仍断言非 410）。
- 修改 `tests/contract/http-probe.test.js`（11 → **13 项**）：P4 静态托管 2 项（`resolveFrontendStaticRoot` 两分支 + 仓库现状；
  `GET /` 200 `text/html` + `id="app"`）。
- 新增 `tests/frontend/charIndex.test.mjs`（**6 项**，ESM）：`import '../../frontend/domain/charIndex.js'` + 与
  `tests/unit/domain/charRange.test.js` 同源共享向量并与 BE `server/domain/proposition.CharRange` 逐项比对；
  旧文书回归（`legacy-docs.sample.json` 3 份 11 命题 0 切片漂移）。
- 新增 `tests/acceptance/manual-checklist.md` 与 `evidence-P1.md`～`evidence-P4.md`（DOC-Q5 字段；浏览器手测**未执行**如实标注）。
- 修改 `tests/README.md`、`docs/specs/qa-verify.md`、`docs/plans/qa-verify.md` 的 P4 最终状态与实跑数字。
- GAP 修复后断言更新（本轮）：`TC-UC16-03/3`（完整 issue 含 `detail`）、`TC-UC17-04/1`（7 类 diff 含 `RELATION_NESTING`）、
  `TC-UC17-08/3`（标题/断言说明更新；断言本身通过）。

### 5.2 实跑命令与结果（2027-01-01 最终复核，仓库根，严格串行）

| 命令 | 结果 | 说明 |
|---|---|---|
| `npm --prefix tests run db:bootstrap` | **exit 0**，`tables=27/27` | `DDL source: database/schema_v2.sql sha256=5f53fc12…`；种子完好 |
| `npm --prefix tests run test:unit` | **150 pass / 0 fail / 0 skip**（exit 0） | 12 文件（P4 kernel `granularity` +4） |
| `npm --prefix tests run test:db` | **48 pass / 0 fail / 0 skip**（exit 0） | P3 41 + P4 7（`teaching-ddl.test.js`） |
| `npm --prefix tests run test:integration` | **44 pass / 0 fail / 0 skip**（exit 0） | 未回退 |
| `npm --prefix tests run test:contract` | **53 pass / 0 fail / 0 skip**（exit 0） | static-rules 7 + http-probe 13 + legacy-410 33 |
| `npm --prefix tests run test:e2e` | **88 tests / 88 pass / 0 fail / 0 skip**（**exit 0**） | P3 26 文件 42 项全 pass；P4 教学 15 文件 46 项全 pass（GAP 修复后） |
| `npm --prefix tests run test:frontend` | **6 pass / 0 fail / 0 skip**（exit 0） | 1 文件 `frontend/charIndex.test.mjs` |
| `npm --prefix tests run lint` | **0 errors / 31 warnings**（exit 0） | `tests/` 0 problems；warnings 全为 `server/` 旧路由/工具基线 |
| `npm --prefix tests run depcruise` | **0 errors / 0 warnings / 1 info**（exit 0） | 92 modules / 146 dependencies；info = `server/domain/types.js` no-orphans |
| `npm --prefix frontend ci --no-audit --no-fund` | **exit 0** | `added 14 packages`（esbuild postinstall 被 npm allowScripts 拦截，build 正常） |
| `npm --prefix frontend test` | **174 pass / 2 todo / 0 fail**（exit 0） | 176 项；2 个 `test.todo` 不计通过 |
| `npm --prefix frontend run check` | **59 文件 / 0 失败**（exit 0） | — |
| `npm --prefix frontend run build` | **exit 0** | `vite v6.4.6`，60 modules → `dist/index.html` 132.28 kB + `dist/assets/index-CYxVQSby.js` 412.70 kB |
| （收尾确认）`npm --prefix tests run db:bootstrap` | **exit 0**，`tables=27/27` | 测试库收尾为 bootstrap 态（27 表 + 种子） |

### 5.3 缺口最终状态（GAP-001～029）

- **全部有结论/已关闭**：GAP-001～026 与 GAP-027/028/029 均为 **CLOSED**（逐项依据见 §1 对应行；
  其中 P4 新增三条见 §5.0 修复后复核）；**GAP-010 CLOSED**（2027-01-01 收尾结论：qa 独占 + 严格串行 0 次 1049 + CI 单 `backend-test` job；缓解措施保留）。
- 非 GAP 登记项（仍开放、不属缺口）：浏览器真机手测**未执行/待补**（`tests/acceptance/manual-checklist.md`）；
  `frontend test` 2 个 `test.todo` 不计通过；CI 远端未触发（需 push + Secret `CI_MYSQL_ROOT_PASSWORD`）。

### 5.4 未覆盖 / 待补（最终）

- **浏览器真机手测**：`docs/specs/frontend-dev.md` §6 P1–P4、字符索引 1–4 浏览器侧、图示交互 1–5、四类角色+教学角色
  —— 全部**未执行（待补）**；`?mock=1` 走查不作验收证据。
- **`frontend test` 2 个 `test.todo`**（DOM 渲染偏移、P3 只读查阅缺口）：不计通过。
- **CI 远端未触发**：`.github/workflows/ci.yml` 未改；push 前需配置 Secret `CI_MYSQL_ROOT_PASSWORD`。
- **运行产物**：`frontend/dist`、`frontend/node_modules`、`tests/.env` 均被忽略未提交；教学导出不写 `server/exports`（由 `TC-UC18-03/2` 断言）。
- 教学按 §2.2(g) 裁剪口径（不改）：学生一次提交=一道题；`REUSED_RESULT` 仅单题练习；针对性练习来源记 `description`；
  教学 PDF 用 base14（不含 CJK，中文以 CSV 为准）；`teaching_*` 无提交内容哈希列（幂等以「最近一次作答内容哈希比对」实现）。
