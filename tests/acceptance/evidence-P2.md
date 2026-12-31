# QA 证据包 · P2（状态机与服务层；按 DOC-Q5 字段）

> 归档：qa-verify，2027-01-01（按 `tests/GAPS.md` §3 的 P2 实跑记录归档；只记录实际执行过的命令与结果，未运行项如实标注）。

## 1. 批次标题

- 日期：2026-12-31（P2 实跑与收尾复跑）；2027-01-01 归档。
- 对应分期 / UC：P2（状态机与服务层；T6 单测验收、T7 L2 集成、T8 P2 写路径批 410 契约、T9 P2 子集 7 个 TC 文件）。
  UC-12 子集（01/07a/07b/08/14a/14b/15）、15 个 DocEvent 守卫（P2 覆盖 7/15，其余 P3 补齐）。
- 代码版本 / 提交说明：P2 交付提交 `qa-verify: 状态机与权限集成测试及 410 契约`；其后由 GAP-016③/019/021/022 的修复转绿。

## 2. 执行环境

| 项 | 实值 |
|---|---|
| Node / npm | `v24.18.0` / `12.2.1` |
| MySQL | `26.7.0`（`MySQL Community Server - GPL`），`@@sql_mode` 含 `STRICT_TRANS_TABLES`（CI `mysql:8.4`） |
| 测试库 | `argument_annotator_v2_test` |
| DDL 源 | `database/schema_v2.sql`（sha256 前 8 位 `5f53fc12`） |
| 进程内 app | `createApp({pool})` + `supertest`（B5：`server/app.js` 导出 `app`/`createApp` 且 require 不 listen）；可重绑定连接池 |
| 环境变量（仅名称） | `TEST_DB_HOST / TEST_DB_PORT / TEST_DB_USER / TEST_DB_PASSWORD / TEST_DB_NAME / JWT_SECRET`（本地 `tests/.env`，不打印） |
| 执行方式 | 全部命令**串行**（遵循 GAP-010 约定）；每条用例独立重建基线/变体、结束 `cleanup()` |

## 3. 命令与结果（P2 收尾复跑，来自 `tests/GAPS.md` §3.2）

| 命令 | 结果 | 退出码 | 备注 |
|---|---|---|---|
| `npm --prefix tests run db:bootstrap` | `tables=27/27`，种子完好 | 0 | `DDL source: database/schema_v2.sql sha256=5f53fc12…` |
| `npm --prefix tests run test:unit` | **146 pass / 0 fail / 0 skip** | 0 | P1 基线未回退 |
| `npm --prefix tests run test:db` | **35 pass / 0 fail / 0 skip** | 0 | bootstrap-guard 12 + constraints 6（55/55 `ALL_PASS`）+ ddl 10 + fixtures 7 |
| `npm --prefix tests run test:integration` | **38 pass / 0 fail / 0 skip** | 0 | audit 6 + idempotency 7 + permission 11 + workflow 14；初跑 31/36 的 5 项失败（GAP-019/021）转绿 |
| `npm --prefix tests run test:e2e` | **11 pass / 0 fail / 0 skip** | 0 | P2 范围 7 个 TC 文件（初跑 8/11 的 3 项失败 GAP-022/016③/021 转绿） |
| `npm --prefix tests run test:contract` | **38 pass / 0 fail / 0 skip** | 0 | static-rules 7 + http-probe 4 + legacy-410 27 |
| `npm --prefix tests run lint` | `0 errors / 98 warnings` | 0 | `tests/` 0 problems；warnings 全为 `server/` 旧代码基线 |
| `npm --prefix tests run depcruise` | `0 errors / 0 warnings / 1 info`（94 modules / 158 deps） | 0 | info = `server/domain/types.js` no-orphans |
| `npm --prefix frontend test` | 119 pass / 2 todo / 0 fail | 0 | 2 个 todo 不计通过 |
| `npm --prefix frontend run check` | 45 文件 / 0 失败 | 0 | — |

### 3.1 P2 初跑失败闭环（2026-12-31 20:1x → 收尾复跑转绿；断言未放宽）

| 初跑失败项 | 初跑实际 vs 期望 | 归属 / 修复位点 | 复跑结果 |
|---|---|---|---|
| integration 幂等重放 / 异 hash / 已裁定后新 key（3） | 首次 submit → HTTP 500 `INTERNAL_ERROR` | GAP-021；`server/modules/annotation/repo/index.js:869-893` | 3 项通过 |
| e2e TC-UC12-15（1） | 前置 submit 500 | GAP-021 | 通过 |
| integration E01 非 DRAFT 409 / 无成员 422（2） | 审计多 1 行 | GAP-019；`server/modules/task/service/index.js:970-984` | 2 项通过 |
| e2e TC-UC12-01（1） | 409 但 `data:null` | GAP-022；`server/modules/adjudication/service/index.js:1023-1029` | 通过 |
| e2e TC-UC12-08（1） | 403 `FORBIDDEN_NOT_ADJUDICATOR` | GAP-016③；`server/modules/task/service/taskAccessPort.js:142-163` | 通过（`FORBIDDEN_INDEPENDENCE` + `conflictRole:'ANNOTATOR'`） |

## 4. TC 映射表（P2 范围；当前状态取 2027-01-01 最终全量复跑）

| TC 编号 | UC | RID-Fx-nn / BR-xx | 测试文件:行 | 状态 | 备注 |
|---|---|---|---|---|---|
| TC-UC12-01 | UC-12 | RID-F4-07 / BR-57 | `tests/e2e/uc12/TC-UC12-01.test.js:34` | PASS | 409 `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED` + `data{taskDocumentId,requiredUseCase:'UC-11'}` |
| TC-UC12-07a | UC-12 | RID-G-01、RID-F4-01 / BR-50 | `tests/e2e/uc12/TC-UC12-07a.test.js:31` | PASS | `FORBIDDEN_NOT_MEMBER`（`reason:'NOT_MEMBER'`）；权限预检先于幂等键 |
| TC-UC12-07b | UC-12 | RID-F4-01 / BR-50 | `tests/e2e/uc12/TC-UC12-07b.test.js:59` | PASS | #31 → `FORBIDDEN_NOT_MEMBER`（BE-Q4 4.1）；#12 → `FORBIDDEN_NOT_ADJUDICATOR` |
| TC-UC12-08 | UC-12 | RID-F2-08、RID-F4-01 / BR-50 | `tests/e2e/uc12/TC-UC12-08.test.js:31` | PASS | `FORBIDDEN_INDEPENDENCE` + `data{reason:'INDEPENDENCE', conflictRole:'ANNOTATOR'}` |
| TC-UC12-14a | UC-12 | RID-F4-09、RID-F3-16 / BR-12/49 | `tests/e2e/uc12/TC-UC12-14a.test.js:31` | PASS | 409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`；标注类零业务审计 |
| TC-UC12-14b | UC-12 | RID-F4-09、RID-F3-16 / BR-12/49 | `tests/e2e/uc12/TC-UC12-14b.test.js:73` | PASS | 三子例 A/B/C；失败写 `RELATION_ADJUDICATION` + `result:'DENIED'` |
| TC-UC12-15 | UC-12 | RID-F4-08、RID-F5-02 / BR-62/66 | `tests/e2e/uc12/TC-UC12-15.test.js:58` | PASS | P3 起改用自包含 `c_tc_uc12_final.sql`（见 P3 证据） |
| —（L2 集成） | 15 DocEvent / 9 态 11 态投影 / 权限 / 幂等 / 审计 | BE-Q4 4.6 / KD-Q1 | `tests/integration/{workflow,permission,idempotency,audit}.test.js` | PASS（P2：38 项；P3 扩至 44 项；最终复跑 44 pass） | E01/E02/E03/E10/E11/E12/E14 等；P3 补齐 E04–E09/E13/E15 |
| —（L4 契约 P2 写批） | — | BE-Q2 #1–#9 | `tests/contract/legacy-410.test.js` | PASS（P2：27 项；P4 最终 33 项） | P2 写批逐行 410 + `replacementEndpoints`；不写业务审计 |
| —（L4 HTTP 探针） | — | §2.5-A | `tests/contract/http-probe.test.js` | PASS（P2：4 项；P4 最终 13 项） | `/health` 旧信封（P2）→ P3 统一信封；未知路由 404 |

## 5. GAPS 摘要（`tests/GAPS.md`，P2 收尾时点）

| GAPS 编号（行） | 缺口说明 | 影响 | 原因 | 计划/是否阻断 |
|---|---|---|---|---|
| GAP-003（:14） | TC-16/17g 扩展字段（`action`/`reason`） | TC-UC12-16、17g | 服务层扩展 | P3 实跑通过后 CLOSED |
| GAP-004（:15） | `/health` 与保留路由旧信封 | T8/T12 | 分阶段切信封 | P3 切统一信封后 CLOSED |
| GAP-008（:19） | TC-14a 示例路径 `documents/500` 与夹具 `documents #1` 不一致 | TC-UC12-14a | 口径 | 已 CLOSED（以夹具 `documentId=#1` 调用） |
| GAP-009（:20） | P3 全量 TC 未落地（P2 已落 38+11+38 项并全绿） | L2/L3 | 依赖 P3 | P3 关闭 |
| GAP-014（:25） | P3 夹具 `c_tc_uc12_*.sql` 未交付 | L3 | db | P3 关闭 |
| GAP-015（:26） | 15 DocEvent 覆盖 7/15 | L2 | P2 仅部分事件 | P3 关闭（15/15） |
| GAP-016（:27） | TC 口径冲突（①②③） | TC-07b/08/14b | lead 裁决 | ①③ 关闭；② 设计表 7-1 文案已由 docs 回写（CLOSED） |
| GAP-017（:28） | 410 批次默认空 + `.env.example` 建议值 | T8 | 裁决 | 已 CLOSED（P3：`.env.example` 六批） |
| GAP-018（:29） | bizCode 文案（`CONFLICT_STATE_NOT_RELATION_ADJUDICATING`） | TC-14a | docs 文案 | 已 CLOSED（lead 收尾，文案统一） |
| GAP-019（:30） | E01 失败路径审计口径冲突 | E01 | 裁决 | 已 CLOSED（E01 失败不写业务审计） |
| GAP-020（:31） | `POST /guides` `parsed.versionNo` 必填 | 契约 | 裁决 | 已 CLOSED（`tests/integration/audit.test.js` 冻结负例） |
| GAP-021（:32） | 关系裁定提交 500（INSERT 列/枚举） | 幂等 3 项 + TC-15 | backend 缺陷 | 已 CLOSED（修复 + 复跑转绿） |
| GAP-022（:33） | TC-UC12-01 `data` 为空 | TC-01 | backend 缺陷 | 已 CLOSED（`data{taskDocumentId,requiredUseCase:'UC-11'}`） |
| GAP-023（:34） | ADOPT/AUTO_PASS 无 `valueJson.relation` 候选解析 | TC-02/03/09 | backend 缺陷 | 已 CLOSED（E12 ADOPT-only 冻结用例） |

## 6. 未验证 / 未覆盖（P2 时点）

- UC-12 其余 10 个 TC、`TC-UC11-10`、`TC-UC14-12/13`：P2 时未落地（GAP-014/GAP-009）→ P3 关闭。
- DocEvent E04–E09/E13/E15：P2 时未覆盖 → P3 补齐 15/15。
- 并发子例 `TC-UC12-12⑤`、`test:frontend`、手测：P2 时未落地（P3/P4）。
- P3/P4 批 410（`exports`/`annotations-read`/`teaching`）按计划未启用（P2 只断言未提前 410）。
- CI 远端未触发（需 Secret `CI_MYSQL_ROOT_PASSWORD`）。
