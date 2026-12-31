# QA 证据包 · P1（数据模型与基础设施；按 DOC-Q5 字段）

> 归档：qa-verify，2027-01-01（P4 收尾时按 `tests/GAPS.md` §2 的 P1 实跑记录归档；本文件只记录实际执行过的命令与结果，
> 未运行/未启用项如实标注，不写“通过”）。

## 1. 批次标题

- 日期：2026-12-31（P1 实跑）；2027-01-01 归档。
- 对应分期 / UC：P1（数据模型与基础设施；T1–T5 骨架、测试库引导、L0 DDL/约束门禁、基线夹具 loader、ESLint/depcruise 基线、CI 双 job 骨架）；不含业务 TC（P2/P3 的 26 条 TC 见 P2/P3 证据）。
- 代码版本 / 提交说明：P1 交付由主 Agent 提交（`qa-verify: 测试骨架与 DDL 约束门禁`、`qa-verify: 基线夹具 loader 与静态质量门/CI 骨架`）；本证据包记录的是**实际执行过的结果**。

## 2. 执行环境

| 项 | 实值（脚本输出原文口径） |
|---|---|
| Node / npm | `v24.18.0` / `12.2.1` |
| MySQL | `SELECT VERSION()` = `26.7.0`；`@@version_comment` = `MySQL Community Server - GPL`；`@@sql_mode` 含 `STRICT_TRANS_TABLES`（CI 用 `mysql:8.4`） |
| 测试库 | `argument_annotator_v2_test`（`TEST_DB_NAME`；强校验 `_test` 后缀且 ≠ 受保护库） |
| DDL 源 | `database/schema_v2.sql`，`sha256=5f53fc12e7dcae2dafcfff50d6597716bd950c77bb35b3f22960f9a3b7d91b63`（默认 27 表；P4 可选缓存 → 28 表） |
| 夹具 | `database/fixtures/{00_seed_base.sql, a.sql, a_prime.sql, b.sql, c_base.sql}`、`run_constraint_tests.py`（55 例）、`legacy-docs.sample.json` |
| 环境变量（仅名称） | `TEST_DB_HOST / TEST_DB_PORT / TEST_DB_USER / TEST_DB_PASSWORD / TEST_DB_NAME / JWT_SECRET`（来自本地被忽略的 `tests/.env`，不打印凭据） |

## 3. 命令与结果（P1 实跑记录，来自 `tests/GAPS.md` §2）

| 命令 | 结果（P1 实跑） | 退出码 | 备注 |
|---|---|---|---|
| `npm --prefix tests run db:bootstrap` | `bootstrap OK database=argument_annotator_v2_test tables=27/27 seed: users=1 admin#1 guideline#1(v1.2/PUBLISHED) element_types=12 relation_types=5` | 0 | `DDL source: database/schema_v2.sql sha256=5f53fc12…` |
| `npm --prefix tests run test:unit` | 12 个测试文件，**146 pass / 0 fail / 0 skip** | 0 | L1 零依赖，不连库 |
| `npm --prefix tests run test:db` | **35 pass / 0 fail / 0 skip** | 0 | `bootstrap-guard` 12 + `constraints` 6（db 脚本 55/55 `ALL_PASS`）+ `ddl` 10 + `fixtures` 7 |
| `npm --prefix tests run test:contract` | **7 pass / 0 fail** | 0 | ESLint 5 + depcruise 2（含违规样本自检） |
| `npm --prefix tests run lint` | `0 errors, 134 warnings` | 0 | `tests/` 单独 0 problems；warnings 全为 `server/` 既有旧代码基线 |
| `npm --prefix tests run depcruise` | `0 errors, 0 warnings, 1 info`（93 modules / 163 dependencies） | 0 | info = `server/domain/types.js` no-orphans |
| `npm --prefix frontend test` | 81 pass / 2 todo / 0 fail | 0 | P1 时前端自测规模 |
| `npm --prefix frontend run check` | 20 文件 / 0 失败 | 0 | — |
| **未启用（不计通过）** | `test:integration`、`test:e2e`（当时 0 文件 → 套件守卫非 0 退出）、`test:frontend`（P4） | — | 记 `tests/GAPS.md` GAP-009 |

## 4. TC 映射表（P1 为基础设施阶段，无业务 TC）

| TC 编号 | UC | RID-Fx-nn / BR-xx | 测试文件:行 | 状态（PASS/FAIL/SKIP/未落地） | 备注 |
|---|---|---|---|---|---|
| —（L0 DDL 门禁） | — | 附录 B 27 表 / 表 6-8 约束口径 | `tests/db/ddl.test.js:95`（L0-01～L0-10） | PASS（P1：10 项；P4 追加 P4 教学 DDL 门禁见 P4 证据） | 27/28 表双向比对 CHECK/FK/UNIQUE/STORED 生成列 |
| —（L0 约束边界） | — | 55 例（正向 8 + N1–N13 16 + ①–⑫ 23 + `REF-*` 4 + `JSON-0..JSON-3` 4） | `tests/db/constraints.test.js`（spawn `database/fixtures/run_constraint_tests.py`） | PASS（db 脚本 55/55 `ALL_PASS`） | qa 不复制约束 SQL |
| —（L1 单测） | — | 表 6-8 全量 60 码 / CharRange / RelationValidator / Diagram / Audit / Snapshot | `tests/unit/domain/*`、`tests/unit/kernel/*`（12 文件，kernel-domain 落位） | PASS（146 pass） | L1 零外部依赖 |
| —（夹具 loader） | — | 表 7-0 基线 A/A′/B/C | `tests/db/fixtures.test.js:162` 起（P1 7 项） | PASS | 固定 id 与行数快照 |

## 5. GAPS 摘要（`tests/GAPS.md`，P1 结束时点）

| GAPS 编号（行） | 缺口说明 | 影响 UC/TC/RID | 原因 | 计划与是否阻断 |
|---|---|---|---|---|
| GAP-001（GAPS.md:12） | MySQL 测试凭据未提供 | L0/L2/L3 全部 DB 门禁 | 环境 | 已 CLOSED（2026-12-31 凭据到位并实跑，`SELECT VERSION()` 原文 `26.7.0`） |
| GAP-002（GAPS.md:13） | `GONE_USE_VERSIONED_ANNOTATION_API` 未入 kernel 59 码表 | 旧 annotations 410 批 | kernel 待补 | 已 CLOSED（kernel 补第 60 码 + `http.test.js`） |
| GAP-005（GAPS.md:16） | `schema_v2.sql` 与夹具交付前阻塞 L0 | L0 | db 交付 | 已 CLOSED（27 表 + 55 例 `ALL_PASS`） |
| GAP-006（GAPS.md:17） | `00_seed_base.sql` 缺 user #31 | TC-UC12-07b/08 | db | 已 CLOSED（db 补齐 #31） |
| GAP-007（GAPS.md:18） | frontend 缺 `test`/`check` 脚本 | CI frontend job | frontend | 已 CLOSED（脚本已交付并实跑） |
| GAP-011（GAPS.md:22） | qa spec/plan 旧口径 | 文档 | qa | 已 CLOSED（2026-12-31 回写） |
| GAP-012（GAPS.md:23） | L1 冻结 12 文件只到位 9 个 | L1 验收 | kernel | 已 CLOSED（12/12，146 pass） |
| GAP-009（GAPS.md:20） | `tests/integration/`、`tests/e2e/` 尚无文件 | L2/L3 | 依赖 P2/P3 | P1 时 OPEN → P2/P3 关闭（见 P2/P3 证据） |
| GAP-010（GAPS.md:21） | 共享测试库被并发重建（1049/重复建表） | 运行环境 | 共享库 | 已缓解（串行 + 重试）；P4 收尾结论见 P4 证据 |

## 6. 未验证 / 未覆盖（P1 时点，如实登记）

- `test:integration`、`test:e2e`、`test:frontend` 未启用（P1 时无文件 / 属 P4）——**不计通过**。
- 26 条业务 TC（P2/P3）未落地（GAP-009）。
- 手测：`docs/specs/frontend-dev.md` §6 P1 浏览器真机手测**未执行**（见 `tests/acceptance/manual-checklist.md`）。
- CI 远端未触发（工作流 YAML 本地 `yaml.safe_load` 校验通过；push 前需配置 Secret `CI_MYSQL_ROOT_PASSWORD`）。
- 本轮（2027-01-01 P4 收尾）全量复跑覆盖了 P1 交付套件的当前状态（`db:bootstrap` 27/27、`test:unit` **150**、`test:db` **48**、`test:contract` **53**、`lint` 0 error/31 warnings、`depcruise` 0/0/1（92 modules/146 deps）、`frontend test` 174 pass/2 todo、`check` 59 文件 0 失败）——明细与退出码见 `tests/acceptance/evidence-P4.md`。
