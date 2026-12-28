# qa-verify 答复（QA-Q1 ～ QA-Q5）

> 角色：`qa-verify`；日期：2026-12-28；唯一产物：本文件（未改其他文件、未写测试代码、未执行 git）。
> 已固化口径：审计 result 映射按 I-10 + 代码 6-1；TC-UC12-16 主判据 `422 VALIDATION_ACTION_NOT_ALLOWED + itemKey`；测试库统一 `argument_annotator_v2_test`（`TEST_DB_NAME` 默认此名）；CI 用 GitHub Actions + 本地 npm scripts；P2 起 `server/app.js` 导出 app 且 import 不 listen（之前子进程探活）；DDL 以实现方最终 `database/schema_v2.sql` 为准。
> 通用约定：命令默认在仓库根执行；`npm --prefix tests run <script>` 的 cwd 为 `tests/`，故 `tests/package.json` 内路径相对 `tests/` 书写。

## QA-Q1（kernel）`tests/package.json` 与 L1 单测分工

1. **所有权**：qa 唯一拥有 `tests/package.json`、`tests/README.md`、`tests/GAPS.md`、`tests/config/`、`tests/helpers/`、`tests/db/`、`tests/fixtures/`、`tests/integration/`、`tests/contract/`、`tests/e2e/`、根级 `eslint.config.js`、`.dependency-cruiser.cjs`、`.github/workflows/ci.yml`，以及 `tests/unit/kernel/`、`tests/unit/domain/` 的目录骨架（仅 `.gitkeep`）。kernel-domain 唯一拥有 `tests/unit/kernel/*.test.js`、`tests/unit/domain/*.test.js` 的测试文件（文件名与断言点以其 `docs/specs/kernel-domain.md` 为准，已见 `charRange.test.js`、`mappingPolicy.test.js`、`relationKey.test.js`、`http.test.js`、`audit.test.js`、`snapshot.test.js` 等）。qa 只运行、报告失败（`file:line + 断言 + 预期口径`）与在其确认后补缺（新增文件，不改其文件与断言）。
2. **P1 先建骨架：是**。qa 在 P1 首项（T1）交付 `tests/package.json` + 目录骨架 + `tests/unit/` 两个子目录，不等 kernel 单测文件；kernel P1 即可把 `server/domain/*` 纯函数单测落到 `tests/unit/domain/`，L1 零依赖、无需等 `npm install`。kernel 不新增 `tests/unit/package.json` 或自建 runner；如需共享向量/helper，向 qa 提需后放 `tests/helpers/`。
3. **运行环境 / 模块格式**：统一 Node ≥ 22（本机 Node v24.18.0；CI 用 `actions/setup-node` node-version 24），CommonJS（测试用 `require('node:test')`、`require('node:assert/strict')`，被测模块 `require('../../../server/domain/...')`、`require('../../../server/kernel/...')`；不引入 `.mjs`/ESM，不用 Jest/Vitest）。L1 只允许依赖 Node 内置模块与 `server/domain/**`、`server/kernel/**`，不连库、不读 `TEST_DB_*`、不依赖 `supertest`/`mysql2`；mock 仅限纯函数单测（如时钟/布局注入）。
4. **`tests/package.json` 脚本（P1 建）**：`node --test` 传目录递归发现 `*.test.js`（不用 `**` glob，避免 Windows cmd 不展开）：
   - `"test:unit": "node --test --test-concurrency=1 unit/"`
   - `"test:db": "node --test --test-concurrency=1 db/"`
   - `"test:integration": "node --test --test-concurrency=1 integration/"`
   - `"test:contract": "node --test --test-concurrency=1 contract/"`
   - `"test:e2e": "node --test --test-concurrency=1 e2e/"`
   - `"test": "npm run test:unit && npm run test:db && npm run test:integration && npm run test:contract && npm run test:e2e"`
   - `"db:bootstrap": "node db/bootstrap.js"`、`"db:reset": "node db/bootstrap.js --reset"`
   - `"lint": "eslint --config ../eslint.config.js . ../server"`、`"depcruise": "depcruise --config ../.dependency-cruiser.cjs ../server"`
   - devDependencies：`supertest`、`mysql2`、`bcryptjs`、`eslint`、`dependency-cruiser`（L1 不依赖其中任何一项）。
5. **给 kernel 的最终调用命令**：全量 `npm --prefix tests run test:unit`；未装依赖时等价 `node --test --test-concurrency=1 tests/unit/`；按文件 `node --test tests/unit/domain/relationKey.test.js`、`node --test tests/unit/kernel/http.test.js`；按用例名过滤 `node --test --test-name-pattern "VALIDATION_TARGET_UNKNOWN" tests/unit/kernel/http.test.js`。
6. **门禁约定**：`node:test` 失败必须非零退出；`skip`/`todo`/未导入不计通过；失败证据回传 `文件:行 + 断言 + 预期口径（设计行号）`，qa 不改断言迁就实现。

## QA-Q2（backend）实现与测试契约

1. **app 导出方式与时点（P2）**：`server/app.js` 需 `module.exports = app; module.exports.createApp = createApp;`（或至少 `module.exports = app`），**require 时不 `listen`**；仅 `require.main === module` 时 `app.listen(process.env.PORT || 3000)`，并让 `server/db.js` 从 `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME` 读配置。qa 在 require 前注入 `process.env.DB_NAME = process.env.TEST_DB_NAME`（=`argument_annotator_v2_test`）、`JWT_SECRET`，再 `require('../../server/app')` + `supertest(app)`，不占端口。**P2 之前**：子进程 `PORT=<随机> DB_NAME=$TEST_DB_NAME node server/app.js` + `fetch`，仅用于 `/health` 探活与旧路由 410 探测。
2. **`/health`**：qa 固定断言 HTTP 200 + `code === 0`；当前实现为 `{code:0,message:"ok",data:{ts}}`。`/health` 是否接入统一信封（`bizCode:'OK'`/`traceId`）请 backend 在接口冻结清单中明示；未明示前只断言 HTTP 200 + `code:0`，其余记 `tests/GAPS.md`（`PENDING-CONTRACT`）。
3. **登录与请求约定**：测试账号 `#8/#11/#12/#21/#99` 由 `tests/fixtures/users.js` 用 `bcryptjs` 生成真实 hash 写入 `users.password_hash`（统一测试口令常量，仅测试配置），经 `POST /auth/login` 取 JWT，后续带 `Authorization: Bearer <token>`；写接口按设计带 `Idempotency-Key`。请 backend 保持 `/auth/login` 路径与入参兼容，变更提前通知 qa。
4. **统一信封断言**（`tests/helpers/assert.js` 单点封装）：成功 `HTTP 200` + `code:0` + `bizCode:'OK'` + `data` 关键字段子集；失败 `code === HTTP` + `bizCode` 精确字符串 + `data` 关键字段；500 必带 `traceId`；bizCode→HTTP 以表 6-8 与 `kernel/http/errors` 为唯一来源。
5. **审计 result 映射（按 I-10 + 代码 6-1，已接受）**：
   - 成功：`RELATION_ADJUDICATION / SUCCESS`，`action='relation.adjudication.submit'`。
   - 401/403：`ACCESS_DENIED / DENIED`，`action='access.denied'`（服务内 403 预检同样经 `recordDeniedOutsideTx` 落 `ACCESS_DENIED/DENIED`）。
   - 422/500：`RELATION_ADJUDICATION / FAILED`；409 `CONFLICT_PENDING_ITEMS`：`RELATION_ADJUDICATION / REJECTED`，`action='relation.adjudication.rejected'`；其余 409：`RELATION_ADJUDICATION / DENIED`。
   - 逐 TC：04a/04b/04c/05a/11/16/17→FAILED；07a/07b/08→ACCESS_DENIED/DENIED；01/10a/14a/14b/15②→DENIED；06、09 首次、10b②、13②→REJECTED；02/03/05b/09 后、10b⑤、12、13④→SUCCESS。
   - `action` 仅对 6-1 已定名的 `relation.adjudication.submit`、`relation.adjudication.rejected`、`access.denied` 精确断言；其余端点（expert-referrals、proposition-revisions、draft、export、download、result 查询等）按 `(event_type, result)` 增量 + `COUNT(*) +1` 断言。请 backend 在 P2/P3 交付时给出冻结的 `端点 → (event_type, action, result)` 清单（含 10a/10b①④、UC-14 导出/下载、UC-11 命题裁定），qa 只改 `tests/helpers/assert.js` 单点映射。
6. **旧接口 410**：
   - 精确断言 4 个已登记：`GONE_USE_PHASED_ADJUDICATION`（旧 `POST /tasks/:id/adjudicate`，且 `data.replacementEndpoints` 非空并含新 `…/relation-adjudication/*`、`…/proposition-adjudication/*`）、`GONE_USE_TASK_EXPORT_API`、`GONE_LABELS_MANAGED_BY_GUIDE`、`GONE_TASK_LEVEL_ASSIGNMENT`；均 HTTP 410 + `code:410` + 统一失败信封。
   - 旧 annotations 路径（`/:id/annotations*`、`/:id/final`、`/:id/review` 等，P2 起 410）：**只断言 HTTP 410 + `code:410` + 失败信封**；`bizCode` 不猜，等 backend 冻结（G-02，建议新增如 `GONE_USE_VERSIONED_ANNOTATION_API` 或复用现有码），冻结前在 `tests/contract/legacy-410.test.js` 以 `bizCode: null` 占位并记 `tests/GAPS.md`（`PENDING-CONTRACT`），不 skip、不计“全部通过”。
   - 请 backend 冻结一份 `LEGACY_410` 清单：`{method, path, status:410, bizCode|null, replacementEndpoints?, 启用阶段(P2/P3)}`（`POST /exports` 随 P3 新导出端点同批 410）；qa 按清单逐行同步测试表；P3 路由删除后改断言 404 并在 GAPS 注明下线里程碑。
7. **TC-16 主判据（已接受 B2）**：`HTTP 422` + `code:422` + `bizCode='VALIDATION_ACTION_NOT_ALLOWED'` + `data.issues[0].itemKey === 'A|p3|r1'`（与请求 item 的 targetKey 一致）+ 事务回滚 DB 断言 + 审计 `RELATION_ADJUDICATION/FAILED`；`issues[0].action/reason` 不在表 6-4b `ValidationIssue` 字段内，不纳入主判据，实现若输出则记 GAPS 跟踪。DB `chk_item_autopass`（3819）兜底放 L0 `tests/db/constraints.test.js` N7 断言，不在 E2E 经 HTTP 触发。
8. **`ValidationIssue` 精确断言（TC-11 / TC-17 等）**：按表 6-4b 已定义字段（`itemKey/field/minLength/actualLength` 等）精确断言；TC-17 子例 `/a`–`/g` 各自独立 key、独立基线、整体回滚、审计 FAILED，`bizCode` 取表 7-1 精确值。
9. **`PropositionAdjudicationResultVO`（TC-UC11-10）**：仅按表 7-1 字段断言：`uniquePropositionSetId`（与库内新 FORM `unique_proposition_sets.id` 回查相等；基线清空复位自增后应为 `#3`，不写死）、`mappingPendingCount`（数字，等于库内 `proposition_mappings.map_status='PENDING_REMAP'` 行数，不假设 0）、`docStatus:'RELATION_ANNOTATING'`；不依赖表 6-4b 未列字段（K12）。同时断言 `doc_state='RELATION_ANNOTATING'`、`active_unique_prop_set_id`、`tasks.status` 投影与 `PROPOSITION_ADJUDICATION` 审计行。
10. **测试只走 HTTP**：qa 的 L2 集成与 L3 E2E 不 `require` `server/modules/**`、`server/routes/**` 及任何 service/repo 内部名，只经 HTTP 调用 + SQL 读写测试库断言；中间状态（TC-13 前置、TC-15/UC14-12 承接 TC-UC12-03 终态）用夹具 SQL 或串行 HTTP 步骤显式重建，不复用其他用例连接与状态。接口分批就绪请通知 qa 启用对应测试；qa 不迁就实现改断言。

## QA-Q3（db）测试库与 DDL/夹具协作

1. **测试库命名（已接受，覆盖原 `laas_test`）**：统一 `argument_annotator_v2_test`；`tests/config/env.js` 的 `TEST_DB_NAME` 默认即该名（可被环境变量覆盖）。强校验：库名含 `test` 且 ≠ `DB_NAME`、≠ `argument_annotator`、≠ `argument_annotator_v2`，否则非 0 退出并中止；所有 `CREATE/DROP DATABASE`、TRUNCATE 仅作用于通过校验的测试库。
2. **DDL 源**：`tests/db/ddl-source.js` 优先读 `database/schema_v2.sql`（存在即唯一正式源，库名替换为 `${TEST_DB_NAME}`）；**仅当 `database/schema_v2.sql` 尚不存在时**，P1 过渡读设计文档 `docs/requirements/requirements-from-past-group-homework-and-class-sumarries/设计文档/_gen/_ddl_check.sql` 并替换 `laas_check`→`${TEST_DB_NAME}`；不手工维护第二份 DDL。每次 bootstrap 首行输出 `DDL source: <path> sha256=<hash>` 并写 `tests/GAPS.md` 过渡状态行；`schema_v2.sql` 落地后删过渡分支。种子（指南 `#1`、关系类型 1–5、要素类型 1–6 等）按 db 最终 `database/README.md` 的交付形态与顺序执行（若种子单独成文件则按 README 顺序），qa 只执行不改内容。
3. **分工（避免重复维护）**：
   - **db 写 SQL 夹具**：`database/fixtures/*.sql`——基线 A/A′/B 与 C 参数化变体（`c_tc_uc12_*.sql`）、BR-82 修订正向夹具等全部基线行数据（固定 ID 与表 7-0 一致、单文件可独立加载）+ `database/fixtures/run_constraint_tests.py`（db 侧 Python 自检，供 db 自身交付验收）+ `database/grants/` + 对账脚本。
   - **qa 写测试适配与断言 runner**：`tests/fixtures/baseline-{A,Aprime,B,C}.js` 定位为 **loader + 适配**，不另写一份基线 SQL 行数据：读取并执行 `database/fixtures/` 对应 SQL（按 `;` 拆分、库名参数化、`mysql2/promise`），随后用 `bcryptjs` 覆盖 `users #8/#11/#12/#21/#99` 的 `password_hash` 为真实测试口令 hash，返回固定 ID 映射对象；`cleanup()` 按 FK 逆序 TRUNCATE + 重置 `AUTO_INCREMENT` 后重载种子。C 类按 `variant` 参数选 db 的 `c_tc_uc12_<variant>.sql`；TC 专有请求差异（ghost 图元 `layout_json`、特定 items 等）由 qa 在测试内追加参数化 SQL，不要求 db 为每条 TC 建文件。
   - **断言 runner**：`tests/db/constraints.test.js` 归 qa（`node:test` + `mysql2`，断言 errno 1062/1452/3819/1265；覆盖 22 正向 + N1～N13 含 N7b/N11b/N11c + db 新增 ①–⑫）；**qa 不调用 `database/fixtures/run_constraint_tests.py`**——两套 runner 各自独立（db 的 python 版在 db 验收时跑，CI 只跑 qa 的 node 版），共用同一预期错误码表与同一基线 ID。若 db 最终夹具文件名/拆分不同，以 db 最终 `database/README.md` 为准并由 db 交付时通知 qa，qa 只改 loader。P1 期间若 db 夹具尚未交付，qa 可暂以 `_ddl_fixture_test.py:19-59` 行数据在 `tests/fixtures/` 内临时过渡并标 GAPS，db 夹具落地后删除，终态不留两份。
4. **基线夹具加载入口（仓库根执行）**：
   - `node tests/db/bootstrap.js`：校验 `TEST_DB_*` 与库名 → 校验 MySQL 版本/sql_mode → 建库 → 执行 DDL + 种子 → 校验表存在，输出表数与 `DDL source`。
   - `npm --prefix tests run db:reset`（= `node db/bootstrap.js --reset`，仅测试库 DROP + 重建）。
   - `node tests/fixtures/baseline-A.js`（`baseline-Aprime.js` / `baseline-B.js` / `baseline-C.js <variant>` 同）：加载基线并打印 ID 映射（`{taskDocumentId:42, taskId:88, ...}`）；`--cleanup` 仅清理。
   - 测试内：`const fx = require('../fixtures/baseline-B'); const ids = await fx.setup(pool); ... await fx.cleanup(pool);`；每条 TC 独立从基线重建。
5. **MySQL 版本与模式校验**：bootstrap 执行 `SELECT VERSION(), @@sql_mode, @@version_comment`，在 JS 比较：版本 ≥ `8.0.16`（拒绝 MariaDB、拒绝 <8.0.16 并报“CHECK/STORED 生成列不生效，不能作为验收结果”）；`@@sql_mode` 需含 `STRICT_TRANS_TABLES`（缺失则中止或会话级设置并记录）。连接只用 `mysql2/promise` TCP，不 shell 调 `mysql.exe`，不硬编码 `mysql.exe` 路径与 3399 端口。
6. **凭据缺失时的暂停/GAPS 策略**：`TEST_DB_HOST/PORT/USER/PASSWORD` 未配置或连接被拒时，DB 相关脚本（bootstrap、`test:db`、`test:integration`、`test:e2e`、fixtures）**立即非 0 退出**并打印固定文案（缺哪些变量、暂停范围、GAPS 编号）；禁止 `skip`/空跑充通过；qa 在 `tests/GAPS.md` 记 `GAP-001 状态 BLOCKED-CREDENTIALS，owner=team-lead/用户`，恢复后解封并记录实跑 `SELECT VERSION()` 原文。CI 用 GitHub Actions `services: mysql:8.4`（CI-only 账密来自 Secrets，不提交本地凭据）。P1 过渡期可先完成骨架、lint、depcruise、L1 单测；DB 断言类交付标“已写未跑”逐项列 GAPS，不写“已通过”。
7. **联动**：db 变更 `schema_v2.sql` 列/约束/夹具文件名须通知 qa；qa 收到后重跑 `test:db` 并把失败证据回给 db owner；qa 不改 `database/**`。

## QA-Q4（frontend）前端测试协作

1. **所有权**：`frontend/package.json`、`frontend/tests/**` 与测试脚本归 frontend-dev；qa 不修改 `frontend/` 任何文件，只执行 `npm --prefix frontend test`（P4 另执行 `npm --prefix frontend run build` 并探测产物）。请 frontend 提供并通知 qa：`"test"` 脚本（`node --test`，退出码可靠）、`domain/charIndex` 导出路径（默认 `frontend/domain/charIndex.js`）、P4 构建命令与产物目录。
2. **CI 分别执行**：`.github/workflows/ci.yml` 中后端/测试与前端为独立 step/job：`npm --prefix tests run test:unit | test:db | test:integration | test:contract | test:e2e | lint | depcruise`；`npm --prefix frontend test`（需 `npm --prefix frontend install` 时单独一步）；P4 起加 `npm --prefix frontend run build`。P1–P3 若 `frontend/package.json` 尚无 `test` 脚本，CI 该步记“未启用”并写入 `tests/GAPS.md`（不写通过）；P4 起 frontend test 失败即门禁失败。
3. **`?mock=1` 开关**：默认关闭；仅 URL 查询参数 `?mock=1` 或 `localStorage.laas_mock=1` 显式开启，mock 适配器返回统一信封 + 表 6-4b DTO。qa 的 TC E2E、契约测试、手测验收一律 mock 关闭、走真实后端 + 测试库；mock 仅作后端接口未就绪时的演示兜底，走查结论不记 TC 通过，只在 `tests/GAPS.md` 写“mock 走查（不计通过）”；qa 不在 `tests/` 注入或启用 mock、不写 `localStorage.laas_mock`。
4. **`data-testid` 命名约定（P2 新工作台统一加，旧 `index.html` 视图不强制）**：
   - kebab-case，区域前缀 + 语义：`login-*`、`task-*`、`prop-*`、`rel-*`、`adj-*`、`exp-*`、`teach-*`。
   - 固定关键值示例：`login-username`、`login-password`、`login-submit`、`adj-workspace`、`adj-columns`、`adj-blocking-list`、`adj-warning-list`、`adj-draft-save`、`adj-submit`、`adj-doc-state`、`adj-readonly-banner`、`adj-error-banner`（附 `data-biz-code`、`data-trace-id`）、`export-create`、`export-list`、`result-view`。
   - 列表项用重复 testid（如 `adj-item`）+ 稳定属性 `data-target-key="A|p3|r1"`、`data-action`，不把 `|` 写进 testid；422 定位项 `adj-failed-check` + `data-check-code="BR-56.NO_ISOLATED"`。
   - 每阶段结束 frontend 给出实际 testid 清单（写入其 spec/README），qa 据此写手测步骤；变更提前通知（Playwright 类前端自动化 E2E 不在本期门禁，可选）。
5. **`charIndex` 单测落位**：
   - frontend 自测落 `frontend/tests/charIndex.test.mjs`（`npm --prefix frontend test`），覆盖 UTF-16 码元 `[start,end)`、代理对（emoji/生僻字）、`rangesOverlap` 端点相接不重叠、空/越界、`sliceByRange` 回环 `source.slice(start,end)===text`、`selectionToOffset/offsetToRange`；该层断言归 frontend-dev，qa 不重复写同一组断言。
   - qa 的 `tests/frontend/charIndex.test.js`（P4，待导出路径稳定）只做 **FE↔BE 共享向量对齐**：复用 `tests/unit/domain/charRange.test.js` 同一组向量，`require('../../frontend/domain/charIndex')` 与 server `CharRange` 逐向量比对一致；若 frontend 自测已直接消费同一向量并等价覆盖，双方确认后收敛为“导出存在 + 向量回环”冒烟并在 GAPS 注明不重复，P4 以确认记录为准。
6. **手测路径转验收步骤与证据**：frontend spec §6 的 P1–P4 手测路径由 qa 转成 `tests/acceptance/manual-checklist.md`（qa 新建，P4 前建立）：每条 `MT-P{阶段}-{序号}`，列 `步骤 / 前置（测试库 + 基线或造数命令）/ 预期（对齐 frontend spec §6 原文）/ 实际 / 结果(PASS|FAIL|N/A) / 证据路径 / 执行人 / 日期`。执行环境：`node tests/db/bootstrap.js` 后 `DB_NAME=$TEST_DB_NAME PORT=<随机> node server/app.js`（mock 关闭）；证据写 `tests/acceptance/evidence-P{阶段}.md`（命令、关键输出、截图相对路径；截图二进制不入库则写外部位置）。手测仅作阶段验收补充证据，不替代 TC 自动化的 pass 声明。

## QA-Q5（docs）追溯矩阵与缺口回填

1. **测试名保留 TC 编号**：测试文件与 `test()`/`describe()` 名以 TC 原编号开头，如 `tests/e2e/uc12/TC-UC12-04a.test.js` 内 `test('TC-UC12-04a 图元数不一致 → 422 VALIDATION_DIAGRAM_INCONSISTENT', ...)`；一 TC 一文件或一 describe；子例独立（04a/b/c、05a/b、07a/b、10a/b、14a/b）；参数化 `TC-UC12-17` 子测试名 `TC-UC12-17/a` … `/g` 并在汇总逐项列出；UC-11/UC-14 为 `TC-UC11-10`、`TC-UC14-12`、`TC-UC14-13`。spec reporter 输出可 grep 到 TC 编号。
2. **`tests/GAPS.md` 由 qa 唯一维护（docs 只读）**：表列 `编号 | 缺口 | 受影响 TC/层 | 依赖 owner | 发现日期 | 状态 | 关闭日期/依据`；状态词固定 `OPEN`、`BLOCKED-CREDENTIALS`、`BLOCKED-BACKEND`、`BLOCKED-DB`、`PENDING-CONTRACT`、`CLOSED`；每阶段结束同步主 Agent 与 owner；`skip`/`todo`/未运行一律在 GAPS 体现，不写成通过。
3. **docs 回填 `用例/06_追溯矩阵.md`**（路径 `docs/requirements/requirements-from-past-group-homework-and-class-sumarries/用例/06_追溯矩阵.md`）：
   - 模块列由 docs 按 §7.1 包名（`guide/task/annotation/adjudication/export/teaching`）回填；测试列按 06 §一 规则填 TC 编号（如 `TC-UC12-01`）；qa 测试未落地前写 `待测试落地（TC-UC12-01）`，落地并执行后改为 TC 编号（是否加“通过”注记由 docs 定格式）。qa 不编辑 06 或任何 docs 文件。
   - qa 每次阶段收尾给 docs 一份映射清单：`TC 编号 | 测试文件相对路径 | 层级(L0/L1/L2/L3/L4) | 当前结果 pass/fail/未落地(GAP-xxx)`；docs 可把文件路径补在 06 §7.1 或备注列。
   - 只回填有真实执行证据的 TC；未落地/阻塞保持“待测试落地”或指向 GAPS，不放宽为“已覆盖”。
4. **qa 给 docs 的执行证据格式**（每阶段收尾一次性提供纯文本）：

```text
阶段：P3 | 日期：2026-12-28
环境：Node v24.18.0；MySQL <SELECT VERSION() 实值>；测试库 argument_annotator_v2_test；DDL 源 database/schema_v2.sql（sha256 前 8 位）
命令与结果：
- npm --prefix tests run test:unit        → pass 42 / fail 0 / skip 0
- npm --prefix tests run test:db          → pass 34 / fail 0 / skip 0
- npm --prefix tests run test:integration → pass 12 / fail 0 / skip 0
- npm --prefix tests run test:contract    → pass 8  / fail 0 / skip 0
- npm --prefix tests run test:e2e         → pass 23 / fail 0 / skip 0
- npm --prefix tests run lint             → 0 error / 0 warning
- npm --prefix tests run depcruise        → 0 violation
- npm --prefix frontend test              → pass N / fail 0（或“未启用，GAP-00x”）
TC 覆盖：TC-UC12-01 → tests/e2e/uc12/TC-UC12-01.test.js（HTTP+DB）；…（逐条）
GAPS 摘要：OPEN 0；BLOCKED-CREDENTIALS 0；PENDING-CONTRACT 2（GAP-003 TC-UC12-16 issues.action/reason；GAP-007 旧 annotations 410 bizCode）
未执行/失败项：无 / <命令 + 失败断言 file:line + owner + 预期口径>
```

5. **证据纪律**：命令未实际执行或凭据缺失时不提供“通过”数字，写“未运行 + GAPS 编号 + 阻塞原因”；版本号、库名、DDL 源以脚本输出原文为准，docs 引用保持同字；失败证据按 `TC编号 | 命令 | HTTP 实际 vs 预期(status/code/bizCode/data) | DB 断言(SQL、期望/实际) | file:line | owner | 建议口径` 报送。
