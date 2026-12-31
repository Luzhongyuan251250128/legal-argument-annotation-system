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
| GAP-003 | TC-16 `issues[0].action='AUTO_PASS'` / `reason='must be empty'` 与 TC-17g `field:'action'`/`action:'RESOLVE_RELABEL'` 为 BE-Q3 冻结的服务层扩展字段（非表 6-4b `ValidationIssue` 基字段）；主判据不依赖扩展键，扩展断言集中 `tests/helpers/assert.js`（L3：TC-UC12-16、TC-UC12-17g） | backend-modules | 2026-12-28 | PENDING-CONTRACT | P3 实跑通过后关闭 |
| GAP-004 | `/health` 与旧保留路由在 P1–P2 仍旧信封（无 `bizCode`/`traceId`），只能断 HTTP 200 + `code===0`；P3 切统一信封后才补 `bizCode/traceId` 断言（L4：`/health`、保留路由，T8/T12） | backend-modules | 2026-12-28 | PENDING-CONTRACT | P3 切统一信封并实跑后关闭 |
| GAP-005 | `database/schema_v2.sql` 与 `database/fixtures/`（含 `run_constraint_tests.py`、`legacy-docs.sample.json`）交付前阻塞 L0 实跑；qa 过渡源 `_gen/_ddl_check.sql` 方案已按 spec 废除 | db-migration | 2026-12-28 | CLOSED | 2026-12-31 db 已交付并实跑：`schema_v2.sql`（27 表，P4 可选缓存 `schema_v2_optional_cache.sql` 建第 28 表已实测）、`fixtures/{00_seed_base,a,a_prime,b,c_base}.sql`、`run_constraint_tests.py`（55 例 `ALL_PASS`）；`tests/db/constraints.test.js` 实跑 55/55、`ddl.test.js` 27/27、`fixtures.test.js` A/A′/B/C 全通过 |
| GAP-006 | `00_seed_base.sql` 缺 user #31（TC-UC12-07b/08 需要） | db-migration | 2026-12-28 | CLOSED | 2026-12-31 实跑确认：`00_seed_base.sql` 含 `#31`（roles `['annotator','adjudicator']`、`can_export=0`、口令 `test123456`）；A/A′/B 无成员行（`fixtures.test.js` 断 `task_document_members` 无 `#31`），`c_base.sql` 写 `#31 member_role='ANNOTATOR'` 成员行；`annotation_versions #34 (annotator=#31)` 存在 |
| GAP-007 | `frontend/package.json` 缺 `test`/`check` 脚本时 CI `frontend` job 无法执行 | frontend-dev | 2026-12-28 | CLOSED | 2026-12-31 实跑：`npm --prefix frontend test` 81 pass / 2 todo / 0 fail，`npm --prefix frontend run check` 20 文件 0 失败；`build` 脚本尚未交付（P4 起 CI 条件启用，届时自动生效，不作为缺口计数） |
| GAP-008 | TC-UC12-14a 设计示例路径 `POST /tasks/88/documents/500/relation-versions/submit` 与夹具 `documents #1` 不一致；qa 以夹具映射 `documentId=#1` 调用（L3：TC-UC12-14a） | db-migration / team-lead | 2026-12-28 | PENDING-CONTRACT | 口径确认后关闭（不影响 409 状态守卫断言）；断言取值一律来自 `tests/fixtures/ids.js` |
| GAP-009 | `tests/integration/`、`tests/e2e/` 尚无测试文件（L2/L3）；套件脚本以「未启用」非 0 退出、CI 条件步骤标「未启用」，均不计通过（L2/L3：15 个 DocEvent 守卫、9/11 态投影、26 条 TC） | backend-modules / kernel-domain / qa-verify | 2026-12-31 | OPEN | P2 批次（T7 集成、T8 P2 写路径 410 契约、T9 状态/权限子集）交付后按批次关闭；P3 全量 26 条 TC 关闭本项 |
| GAP-010 | 共享测试库 `argument_annotator_v2_test` 被 `tests/db/*`（qa）与 `database/fixtures/run_constraint_tests.py`（db）同时重建，并发会互相 `DROP/CREATE`，出现偶发 `ER_BAD_DB_ERROR 1049` / `Table already exists`（L0/L2/L3 运行环境） | qa-verify / db-migration | 2026-12-31 | OPEN | 缓解：qa 侧 `--test-concurrency=1` + 对 1049/1046 退避重试（`LAAS_BOOTSTRAP_ATTEMPTS`，默认 5）；db 侧整轮最多重跑 3 次；约定同一时刻只允许一方重建该库（db 已回「DB 空闲」后 qa 取干净证据）。根治：串行独占窗口或测试库名分片（若后续并行执行成为常态，需 lead 裁决改库名分片） |
| GAP-011 | `docs/specs/qa-verify.md` 与 `docs/plans/qa-verify.md` 仍写 `propositions #1001 [4,12)`、约束清单 51/47 例、目录形式套件脚本等已被裁决/交付覆盖的内容 | docs-acceptance（2026-12-31 起由 team-lead 授权 qa-verify 直接回写自己两份文档） | 2026-12-31 | CLOSED | 2026-12-31 已回写：`docs/specs/qa-verify.md`（文首修订记录、§2.1 依据、§3 L0 行与运行约定、§4 P1 行、§5 脚本与目录、§6.1 第 10 项）与 `docs/plans/qa-verify.md`（文首修订记录、T1/T2/T3/T6、§2 P1 阶段验收与里程碑、§5 交接）均已对齐 R-DB-01 裁决 `[4,13)`、约束 55 例（含 `REF-*`/`JSON-0..JSON-3`）、`legacy-docs.sample.json` 已交付、glob+守卫脚本写法与 P1 实跑数字 |
| GAP-012 | L1 冻结 12 个文件只到位 9 个：`tests/unit/kernel/{identity,audit,snapshot}.test.js` 未交付（L1：kernel 12 文件验收，T6） | kernel-domain | 2026-12-31 | CLOSED | 2026-12-31 kernel 补齐 3 文件并实跑核验：`npm --prefix tests run test:unit` → 守卫打印「12 个测试文件」，**146 pass / 0 fail / 0 skip**（`tests/unit/domain/*` 7 个 + `tests/unit/kernel/{http,tx,identity,audit,snapshot}` 5 个）；`lint` 0 error、`depcruise` 0 error / 0 warning。L1 12 文件验收在「执行 + 0 skip」口径下通过；B2 第 60 码断言已含在 `http.test.js`（见 GAP-002） |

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
  `services.mysql.image=mysql:8.4`，后端 job 11 步、前端 job 7 步；远端运行待 push 后由 lead 确认（需配置 Secret `CI_MYSQL_ROOT_PASSWORD`）。
