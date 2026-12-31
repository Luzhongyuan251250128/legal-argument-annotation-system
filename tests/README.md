# tests/ —— 测试与质量门（qa-verify 所有）

> 依据：`docs/specs/qa-verify.md`（角色、分层、断言口径、§5 文件组织）与 `docs/plans/qa-verify.md`（T1–T12）。
> 只读边界：**本目录不改 `server/`、`frontend/`、`database/`、`docs/`**；夹具/约束 SQL 唯一归属 `database/fixtures/`（db-migration），
> 前端自测归属 `frontend/tests/`（frontend-dev）。本目录只做门禁、适配与用例。

## 1. 运行前提

| 项 | 要求 | 现状 |
|---|---|---|
| Node | ≥ 22（L1 零依赖；CI `backend-test` 用 Node 24） | 本机 v24.18.0 |
| MySQL | ≥ 8.0.16，拒绝 MariaDB；`@@sql_mode` 含 `STRICT_TRANS_TABLES`；`charset=utf8mb4` | 本机 `127.0.0.1:3306` = MySQL `26.7.0`（Community Server - GPL）；CI 用 `mysql:8.4` |
| 测试库 | `TEST_DB_NAME`，默认 `argument_annotator_v2_test`；**必须 `_test` 结尾**，且 ≠ `argument_annotator` / `argument_annotator_v2` / 开发者 `DB_NAME` | 已强校验（`config/env.js`） |
| DDL 源 | 唯一 `database/schema_v2.sql`（token `argument_annotator_v2` → 测试库名）；默认 27 表；P4 可选缓存 `database/schema_v2_optional_cache.sql` → 28 表 | 已交付 |
| 夹具 | `database/fixtures/{00_seed_base.sql, a.sql, a_prime.sql, b.sql, c_base.sql}` + `run_constraint_tests.py`（55 例）+ `legacy-docs.sample.json`；**P3** 自包含变体 `c_tc_uc12_{final,revision,role_cycle,empty_relations}.sql` | 已交付（**P3 变体按「`00_seed_base.sql` + 单个变体、不叠加基线」加载**，见 `database/README.md` §11.2） |
| 教学 DDL / 夹具（P4） | `database/teaching_schema.sql`（15 张 `teaching_*`，附录 B 27/28 表之外；与生产表零 FK 交叉；`CREATE TABLE IF NOT EXISTS` 幂等）+ `database/fixtures/teaching_demo.sql`（纯数据 `INSERT IGNORE`：班级 #1/#2、成员 #1–#8 跨班布局、知识点 #1–#5） | 已交付并实跑；**加载顺序**：bootstrap（`schema_v2.sql` 27 表+种子）→ `teaching_schema.sql`（库名 token 替换 → +15 = 42 表）→ `00_seed_base.sql` → `teaching_demo.sql`；清理回 27 表（`tests/db/teaching-fixtures.js#cleanupTeaching()`） |

### 环境变量（凭据只走环境变量或本地被忽略的 `tests/.env`，仓库内不提交）

| 变量 | 用途 | 默认/说明 |
|---|---|---|
| `TEST_DB_HOST` / `TEST_DB_PORT` / `TEST_DB_USER` / `TEST_DB_PASSWORD` | qa 侧测试库连接（mysql2） | 缺任一 → 非 0 退出 + `[GAP-001][BLOCKED-CREDENTIALS]` 固定文案，**不 skip、不空跑** |
| `TEST_DB_NAME` | 测试库名 | 默认 `argument_annotator_v2_test`；强校验见上 |
| `MYSQL_BIN` | 传给 db 的 `run_constraint_tests.py`（可选） | 不设则由该脚本自行探测 |
| `TEST_BASE_URL` | 子进程/外部服务模式的 HTTP 基址（P2 前仅 `/health` 探活） | 默认 `http://127.0.0.1:3000` |
| `JWT_SECRET` | 进程内加载 app 时使用；未设时注入测试常量（仅测试） | `helpers/http.js` 注入 |
| `LAAS_TEST_ENV` | 指定另一个 .env 文件（仅本地调试用） | 默认 `tests/.env`（已 `.gitignore`） |
| `LAAS_BOOTSTRAP_ATTEMPTS` | 引导脚本对「测试库被并发删除」类瞬时错误的尝试次数 | 默认 5 |

本地加载方式：`set -a; . ./tests/.env; set +a`（**不要**把 `.env` 提交进仓库）。

## 2. 命令（在仓库根执行）

```bash
npm --prefix tests install            # 首次：装 devDependencies（supertest/mysql2/bcryptjs/eslint/dependency-cruiser）
npm --prefix tests run db:bootstrap   # 校验服务端与库名 → 重建测试库 → schema_v2.sql（27 表 + 种子）；输出 DDL 源/sha256/MySQL 版本
npm --prefix tests run db:reset       # 同上（显式 reset 语义）

npm --prefix tests run test:unit        # L1 纯函数（零依赖、不连库；kernel-domain 的 12 个文件落到 tests/unit/**）
npm --prefix tests run test:db          # L0 DDL 门禁 + 约束边界门禁（spawn db 脚本）+ 基线/变体夹具 loader（串行；需要 MySQL）
npm --prefix tests run test:integration # L2（DocEvent 守卫 / 投影 / 权限 / 幂等 / 审计）
npm --prefix tests run test:contract    # L4 静态规则自检（ESLint/depcruise）+ 旧接口 410 分批 + /health 与保留路由信封
npm --prefix tests run test:e2e         # L3 26 条 P3 TC（UC-12 23 + UC-11-10 + UC-14-12/13）+ P4 教学（UC-16～18，15 文件）
npm --prefix tests run test:frontend    # L5（P4）：`tests/frontend/charIndex.test.mjs`（ESM，FE↔BE 共享向量 + 旧文书回归）
npm --prefix tests run test             # unit → db → integration → contract → e2e 链（缺套件会以「未启用」非 0 退出，不会假绿）

npm --prefix tests run lint            # eslint（tests/ 0 error；server 旧代码为 warning 基线）
npm --prefix tests run depcruise       # dependency-cruiser（P2 起对 modules/kernel/domain 为 error 门禁）
```

补充说明：

- **未安装依赖时的 L1 入口**（仓库根，等价 `test:unit` 且零依赖）：
  `node --test --test-concurrency=1 "tests/unit/**/*.test.js"`（**不要**用 `node --test tests/unit/`：目录参数在当前 Node/Windows 下会报 `Cannot find module`）。
- **空套件守卫**：`node --test` 传入的 glob 在 0 个匹配文件时退出码为 0（会被误读为通过），因此**每个套件脚本前**都跑
  `tests/scripts/require-tests.js`：0 文件 → 打印「未启用 / 不计通过」并**非 0 退出**。CI 对 `integration` / `e2e` 用条件步骤显式标「未启用」。
- **串行改并发**：`node --test` 传**目录参数**在本机 Node 24/Windows 会报 `Cannot find module`，所以脚本用引号包裹的 glob
  （`"unit/**/*.test.js"`），并在每个套件上加 `--test-concurrency=1`。不要改回目录参数。
- **测试库串行独占**：`argument_annotator_v2_test` 同时被 `tests/db/*` 与 db 的 `run_constraint_tests.py` 使用；**同一时刻只允许一个 DB 门禁/脚本重建该库**，
  否则会互相 `DROP DATABASE` 造成偶发 `ER_BAD_DB_ERROR 1049` / `Token already exists`。qa 侧已对 1049/1046 做退避重试（`LAAS_BOOTSTRAP_ATTEMPTS`），
  db 侧也整轮重跑；根治办法是串行（见 `GAPS.md` GAP-010）。
- **不改业务文件**：`lint`/`depcruise` 均只读执行；`cd ..` 只是为了把 ESLint/depcruise 的 basePath 设为仓库根（路径 glob/正则相对仓库根）。
- **P2 套件运行前提**：`test:integration`、`test:e2e` 走进程内 `createApp({pool})`（B5：`server/app.js` 导出 `app`/`createApp` 且 require 不 listen）；
  未落地时在 `before` 直接抛 `ConfigError [B5/P2][BLOCKED-BACKEND] APP_NOT_EXPORTED`（不 require 旧 app、不 listen、**不连库**）并让全部用例失败（不 skip）。
  每条用例独立 `fixtures.setup(基线)` → `cleanup()`，app 持可重绑定连接池（`helpers/db.js#createResettablePool`）在重建测试库后换绑。
  `test:contract` 的 HTTP 探针/410 用例优先进程内，B5 未落时自动退回独立子进程 `node server/app.js`（随机端口 + `DB_*` 指向测试库）。
- **P3 实跑现状（2026-12-31 P3 最终复核，GAP-024/025 修复后复跑，全部串行）**：`db:bootstrap` exit 0（`tables=27/27`）；
  `test:unit` 146 pass；`test:db` **41 pass**；`test:integration` **44 pass**（workflow 19，含 E06 重锁回归）；
  `test:contract` **51 pass**；`test:e2e` **42 pass（26 个 TC 文件，0 skip；含 TC-UC12-13 ⑤ 回归）**；
  `lint` 0 error / 33 warnings（server 旧代码基线）；`depcruise` 0 error / 0 warning / 1 info（91 modules / 143 deps）；
  `frontend test` 148 pass / 2 todo、`frontend run check` 55 文件 0 失败。P3 仍开放：GAP-010（并发测试库风险）、
  GAP-016②/GAP-018（仅文档文案待 docs 回写）；GAP-024（E06）/GAP-025（修订后 ADOPT-only）已随 backend 修复关闭——
  逐条证据见 `tests/GAPS.md` §4。
- **P4 实跑现状（2027-01-01 最终复核（GAP-027/028/029 修复后），全部串行；全部门禁绿）**：`db:bootstrap` exit 0（`tables=27/27`）；`test:unit` **150 pass**；`test:db` **48 pass**（P3 41 + P4 7：15 张 teaching 表/零跨表 FK/幂等/`teaching_demo.sql` 纯数据与固定 id/可选缓存 28+15=43）；`test:integration` **44 pass**；`test:contract` **53 pass**（static-rules 7 + http-probe 13（含 P4 静态托管 dist 优先/回退）+ legacy-410 33（#14 增补 404））；`test:e2e` **88 tests / 88 pass / 0 fail / 0 skip（exit 0）**（P3 26 文件 42 项 + P4 教学 15 文件 46 项全 pass）；`test:frontend` **6 pass**；`lint` 0 errors / **31** warnings（`tests/` 0 problems）；`depcruise` 0 errors / 0 warnings / 1 info（92 modules / 146 deps）；`npm --prefix frontend ci` exit 0；`test` **174 pass / 2 todo / 0 fail**；`run check` **59 文件 0 失败**；`run build` exit 0（`frontend/dist/index.html` + `assets/index-CYxVQSby.js`）；收尾 `db:bootstrap` 确认测试库为 bootstrap 态（27/27）。GAP-027（`RELATION_NESTING` 可达，7 类 diff）、GAP-028（缺 classId → 422）、GAP-029（详情 `latestReview` 回显）已 **CLOSED**；GAP-001～029 全部有结论/关闭。**未执行（不计通过）**：浏览器真机手测（`docs/specs/frontend-dev.md` §6 P1–P4，见 `tests/acceptance/manual-checklist.md`）；`frontend test` 2 个 `test.todo`；CI 远端未触发（需 Secret `CI_MYSQL_ROOT_PASSWORD`）。逐条证据见 `tests/GAPS.md` §5 与 `tests/acceptance/evidence-P4.md`。
- **P3 变体夹具（自包含）**：`tests/db/fixtures.js#setupVariant(variant)` 或 `setup('C', { variant })` 只加载
  `00_seed_base.sql` + 单个 `c_tc_uc12_<variant>.sql`（**不叠加 A/A′/B/C 基线**；未知变体名抛 `ConfigError`）。
  用例内 `h.setupVariant('final')` 即可（`tests/helpers/case.js`）。
- **`LEGACY_410_BATCHES`**：`server/app.js` 默认空 = 旧接口 410 全部未启用；`server/.env.example` 写入 **P3 建议值（六批）**
  `task-assign,annotations-write,adjudicate,labels,exports,annotations-read`（P4 `teaching` 未启用）；
  `legacy-410.test.js` 起两个服务：仅 P2 四批（断言 P3 批 #10–#13 → 404，不提前 410）与六批（断言 #10–#13 逐行 410 形状），
  另断言 `.env.example` 六批与代码默认（GAP-017）。**#7 `POST /tasks/:id/adjudicate` 已随 P3 删除路由 → 一律 404**
  （410 清单仍留档，静态核对 10 条替代端点）。

## 3. 目录与职责

```text
tests/
├─ package.json           脚本 + devDependencies（engines.node >= 22）
├─ config/env.js          读 TEST_DB_*；库名/凭据强校验；MySQL 版本与 sql_mode 判定；DDL/夹具路径常量
├─ scripts/require-tests.js 套件守卫（0 文件 → 非 0 退出，不把空跑当通过）
├─ helpers/db.js          测试库连接池 / 可重绑定连接池（`createResettablePool`）/ 计数与断言工具 / 受保护库元数据快照
├─ helpers/http.js        子进程 fetch 调用 / 进程内 `loadApp()`+`createSupertestClient`（P2 起，需 B5 导出契约）/
│                         `startTestServer()`（B5 未落时以子进程 `node server/app.js` 兜底给 L4 契约用）/ `assertInProcessAppReady`
├─ helpers/assert.js      断言单一事实源：统一信封 + traceId、审计 (event_type, action, result) 映射、VO/Issue/Report 形状
├─ helpers/case.js        L2/L3 用例夹具外壳：进程内 app + 可重绑定连接池 + 基线/变体重建 + 审计增量断言
├─ helpers/adjudication.js 裁定类用例的路径/条目载荷常量、`propositionTargetKey` 与幂等 `requestHash` 公式复述（不 require server 模块）
├─ db/bootstrap.js        测试库引导（重建 + 建表 + 断表数 + 输出 DDL 源/版本）；CLI：`db:bootstrap` / `db:reset`
├─ db/ddl-source.js       DDL 唯一真源读取 + 库名 token 替换 + 表名解析（不维护第二份 DDL）
├─ db/bootstrap-guard.test.js  护栏回归：库名强校验 / 服务端版本与 sql_mode / CLI 非 0 退出（不需要连库）
├─ db/ddl.test.js         L0：27 表（P4 28 表）与 DDL 双向比对（CHECK/FK/UNIQUE/STORED 生成列）、种子、兼容 token
├─ db/constraints.test.js L0 门禁：只 spawn `database/fixtures/run_constraint_tests.py`（不复制约束 SQL）
├─ db/fixtures.js         夹具 loader：重建 → 00_seed_base + 基线；`setupVariant(variant)` → 00_seed_base + 单个 `c_tc_uc12_<variant>.sql`（自包含，不叠加基线）→ 固定 ID + users 回读 → cleanup()
├─ db/fixtures.test.js    基线 A/A′/B/C（表 7-0 固定 ID 与行数）+ **P3 四变体夹具断言** + cleanup（schema + seed only）
├─ fixtures/ids.js        固定 ID / 口令常量 / 期望值 / P3 变体期望（唯一维护点；夹具变更由 db 通知后在此同步）
├─ unit/{domain,kernel}/  L1：12 个冻结文件由 kernel-domain 落位（qa 只运行/报告，不改其文件与断言）
├─ contract/              L4：`static-rules.test.js`（ESLint/depcruise 规则自检）+ `legacy-410.test.js`（BE-Q2 14 行分批与
│                         replacementEndpoints、P2 批 410、P3 批 410/404、#7 已删路由 404、.env.example 六批）+
│                         `http-probe.test.js`（/health 统一信封、未知路由 404、X-Trace-Id、/exports 静态下线、保留路由信封与 admin 403）
├─ integration/           L2：`workflow/permission/idempotency/audit.test.js`（HTTP + SQL；DocEvent E01–E15 守卫与投影（含 E06 重锁）、权限、幂等、审计）
├─ e2e/uc12/              L3：UC-12 全部 23 个 TC 文件（01/02/03/04a/04b/04c/05a/05b/06/07a/07b/08/09/10a/10b/11/12/13/14a/14b/15/16/17）
├─ e2e/uc11/              L3：`TC-UC11-10.test.js`（命题裁定 14 字段 VO + 映射/指针/幂等/审计）
├─ e2e/uc14/              L3：`TC-UC14-12.test.js`（导出/重复导出/受控下载/权限/审计）、`TC-UC14-13.test.js`（导出未就绪 + 结果查阅未就绪）
├─ db/teaching-fixtures.js  P4 教学 loader：teaching_schema.sql（token 替换）+ 00_seed_base + 可选生产夹具 + teaching_demo；listTeachingTables/countAppendixBTables；cleanupTeaching 回 27 表
├─ db/teaching-ddl.test.js  P4 L0：15 张 teaching 表/总 42/附录 B 27、零跨表 FK（内部 22 FK/13 表）、幂等、可选缓存 28+15=43、teaching_demo 纯数据/固定 id/跨班布局
├─ helpers/teaching.js     P4 教学 E2E 共用：临时副本 TEXT/5 段 UTF-16 区间、标准答案与 4 类学生作答样例、HTTP 流程 helper、生产表快照与隔离清单
├─ e2e/teaching/           P4 L3：TC-UC16-03/04/05/06/07、TC-UC17-01/02/04/07/08、TC-UC18-01/02/03/04、teaching-boundary（旧 /teaching/practice 404 + 教学/生产表隔离）
├─ frontend/charIndex.test.mjs  P4 L5（ESM）：import ../../frontend/domain/charIndex.js；与 tests/unit/domain/charRange.test.js 同源共享向量并与 BE CharRange 逐项比对 + legacy-docs.sample.json 旧文书回归
├─ acceptance/             P4 T12：manual-checklist.md（§6 逐项，浏览器手测标未执行）+ evidence-P1.md～evidence-P4.md（DOC-Q5 字段）
└─ GAPS.md                缺口清单与阶段实跑记录（qa 唯一维护，列与状态词见 docs/specs/qa-verify.md §6.3）
```

根级质量配置（本角色所有）：`eslint.config.js`、`.dependency-cruiser.cjs`、`.github/workflows/ci.yml`。

## 4. 断言口径要点（实现 vs 断言不一致时只改 `helpers/assert.js` 并记 GAPS，不放宽用例）

- **统一信封**：成功 `200 + {code:0, bizCode:'OK', message, data, traceId}`；失败 `code == HTTP 状态码` + `bizCode` + `message` + `data` + `traceId`；
  `traceId` 恒为 32 位小写 hex 且与响应头 `X-Trace-Id` 同值。**P3 起 `/health`、保留路由（`/labels`、`/admin/*`、`/auth/*`）也走统一信封**
  （GAP-004 已关闭）；未知路由与未启用 410 批次落 kernel 404 `NOT_FOUND_TASK` + `data{method,path}`；`/admin/*` 非管理员 403 `FORBIDDEN_NOT_GUIDE_ADMIN`；
  `/exports` 静态目录已下线（无 token 401、带 token 404）。
- **审计**：10 个 `event_type`（9 类业务 + `ACCESS_DENIED`）、4 个 `result`（`SUCCESS/FAILED/DENIED/REJECTED`）；
  统一规则由 `helpers/assert.js#expectedAuditOutcome` 单点实现（401/403→`ACCESS_DENIED/DENIED`；`CONFLICT_PENDING_ITEMS`→业务事件/`REJECTED`；
  422/500→业务事件/`FAILED`；其它 409→业务事件/`DENIED`；成功同事务 `SUCCESS`；标注类除 401/403 外不写业务审计）。
- **只走 HTTP**：L2/L3 不 `require` `server/modules/**`、`server/routes/**` 及任何 service/repo 内部名；只经 HTTP + SQL 断言测试库。
- **每条 TC 独立**：从 `database/fixtures/` 的 A/A′/B/C 基线或 P3 自包含变体重建（`db/fixtures.js#setup` / `setupVariant`），
  结束 `cleanup()` 回到 schema+seed；不跨用例共享连接/状态；TC 专有前置差异用 `h.applySql()`（`tests/db/fixtures.js#applySql`）
  追加参数化 SQL，不复制夹具文件。**P3 变体（`final`/`revision`/`role_cycle`/`empty_relations`）不与基线叠加**。
- **固定 ID**：以 `tests/fixtures/ids.js` 为唯一来源（`task #88`、`task_document #42`、`document #1`、成员 `#11/#12/#21`、`#31` 仅 C 有成员行、
  草稿 `#55`、C 的 `task #87/#89`、`td #43/#44`、`expert_referrals #71–#74`、P3 `#701/#711–#713/#901/#4/#702`）。
  **`documents #1` 的 `propositions #1001` 区间为 `[4,13)`**（`slice(4,13)==='，被告应当支付欠款'`；R-DB-01 已裁：原 `[4,12)` 只有 8 码元，废弃）。

## 5. 静态质量门（P1 基线，P2 起收紧）

| 工具 | 覆盖 | P1 口径 | P2 起 |
|---|---|---|---|
| ESLint（根 `eslint.config.js`） | `tests/**`、`server/**` | `tests/` **0 error**；`server` 新目录（api/domain/kernel）**error**，旧 `routes/utils` **warning 基线**（只报告） | P2 起：旧代码随迁移收敛，全部 error；**P3 实测 0 errors / 33 warnings**；**P4 实测 0 errors / 31 warnings**（warnings 全为 `server/` 旧路由/工具基线，`tests/` 0 problems） |
| dependency-cruiser（根 `.dependency-cruiser.cjs`） | `server` | 全部规则 `warn/info`（只报告；当前 0 违规） | 模块/kernel/domain 规则转 `error`；0 violation 才过门禁（**P3 实测 0 errors / 0 warnings / 1 info**，91 modules / 143 deps；**P4 实测 0 errors / 0 warnings / 1 info**，92 modules / 146 deps） |
| 规则自检（`tests/contract/static-rules.test.js`） | ESLint + depcruise | 用「虚拟路径 `--stdin`」与「临时违规依赖树」证明规则**能检出**：api 层 SQL、api/domain 依赖 `mysql2`、非 WorkflowPort 写 `tasks.status`、跨模块直连对方 repo、export→adjudication 越层 | 同（自检必须持续通过） |

> ESLint 各块 scope 互不重叠（flat config 后者覆盖同名规则）：api 层 error → domain/kernel error → 非 WorkflowPort 状态列 warn → 旧代码 warn → 配置文件自身。
> `server/modules/*/api` 允许 `require('express')`（组 Router 合法），禁止 `mysql2`/`server/db` 与任何 SQL 字面量。

## 6. CI（`.github/workflows/ci.yml`，双 job）

- **`backend-test`**（Node 24 + `services: mysql:8.4`）：`npm --prefix tests ci` → `db:bootstrap` → `test:unit` → `test:db` →
  （`test:integration` 有文件才跑，否则 `::notice` 标「未启用」）→ `test:contract` →（`test:e2e` 同理）→ `lint` → `depcruise`。
  凭据仅来自 Secrets：需配置 **`CI_MYSQL_ROOT_PASSWORD`**（测试库用 root 以便 DROP/CREATE 独立 `*_test` 库）。
- **`frontend`**（Node 20，不连 MySQL）：`npm --prefix frontend run check` + `npm --prefix frontend test`（零安装）；
  `build` 脚本存在时（P4）才 `npm ci && npm run build`，否则 `::notice` 标「未启用」。脚本缺失时记 GAP-007（当前已交付 → 已启用）。
- 本地等价命令链见 §2；CI 只作壳，判定口径与本地完全一致。

## 7. 证据与失败回报

- 本机实跑证据（命令原文、MySQL 版本原文、DDL 源与 sha256、pass/fail/skip 计数）由 qa 在阶段汇报中按 `docs/specs/qa-verify.md` §6.2 格式提供（不写“未实跑即通过”）。
- 失败最小证据格式：`TC编号 | 命令 | HTTP 实际 vs 预期（status/code/bizCode/data）| DB 断言（SQL、期望/实际）| file:line | owner | 建议口径`，同时登记 `tests/GAPS.md`。
- `skip` / `todo` / 0 文件 / 未运行 **一律不计通过**；mock 走查（`?mock=1`）不作验收证据。
- 阶段证据包按 DOC-Q5 字段归档于 `tests/acceptance/evidence-P{1..4}.md`；手测检查表在 `tests/acceptance/manual-checklist.md`
  （步骤唯一来源 `docs/specs/frontend-dev.md` §6；浏览器真机手测本轮**未执行**，如实标注）。
- P4 新增测试约定：教学用例一律 `await h.setupTeaching()`（bootstrap + 教学 DDL + 00_seed_base + teaching_demo）→ `finally { await h.cleanup() }`；
  REUSED_RESULT 用例传 `{ productionFixtures: ['c_tc_uc12_final.sql'] }` 并以 `applySql` 按 BR-75 回填 `unique_propositions.text` 为文书原文切片；
  导出（CSV/PDF）用 `h.request({ ..., binary: true })` 取原样 Buffer（BOM/`%PDF-` 断言）。
