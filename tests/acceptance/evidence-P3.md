# QA 证据包 · P3（裁定硬校验 / 权限 / 快照 / 导出；按 DOC-Q5 字段）

> 归档：qa-verify，2027-01-01（按 `tests/GAPS.md` §4 的 P3 实跑记录归档；本文件只记录实际执行过的命令与结果）。
> 当前状态列取 **2027-01-01 最终全量复跑**（P4 收尾门禁，见 `tests/acceptance/evidence-P4.md`）：P3 的 26 个 TC 文件全部 pass。

## 1. 批次标题

- 日期：2026-12-31（P3 实跑与最终复核）；2027-01-01 归档。
- 对应分期 / UC：P3（裁定硬校验/权限/快照/导出；T9 全量 UC-12 23 条 TC、T10 UC-11/UC-14 3 条 TC、T8 P3 导出/读路径批 410、T7 剩余 L2）。
- 代码版本 / 提交说明：P3 交付提交 `qa-verify: P3 全量26条TC与门禁收尾`；GAP-024/025 由 backend 修复后 qa 最终复核关闭。

## 2. 执行环境

| 项 | 实值 |
|---|---|
| Node / npm | `v24.18.0` / `12.2.1` |
| MySQL | `26.7.0`（`MySQL Community Server - GPL`），`@@sql_mode` 含 `STRICT_TRANS_TABLES`（CI `mysql:8.4`） |
| 测试库 | `argument_annotator_v2_test` |
| DDL 源 | `database/schema_v2.sql`（sha256 前 8 位 `5f53fc12`） |
| 夹具 | 基线 A/A′/B/C + P3 自包含变体 `c_tc_uc12_{final,revision,role_cycle,empty_relations}.sql`（`00_seed_base.sql` + 单个变体，不叠加基线） |
| 环境变量（仅名称） | `TEST_DB_HOST / TEST_DB_PORT / TEST_DB_USER / TEST_DB_PASSWORD / TEST_DB_NAME / JWT_SECRET`（本地 `tests/.env`，不打印） |
| 执行方式 | 全部串行；每条 TC 独立重建基线/变体，结束 `cleanup()`；并发子例 `TC-UC12-12⑤` 单独运行、不自动重试 |

## 3. 命令与结果（P3 最终复核 2026-12-31，来自 `tests/GAPS.md` §4.2）

| 命令 | 结果 | 退出码 | 备注 |
|---|---|---|---|
| `npm --prefix tests run db:bootstrap` | `tables=27/27`，种子完好 | 0 | `DDL source: database/schema_v2.sql sha256=5f53fc12…` |
| `npm --prefix tests run test:unit` | **146 pass / 0 fail / 0 skip** | 0 | L1 12 文件 |
| `npm --prefix tests run test:db` | **41 pass / 0 fail / 0 skip** | 0 | bootstrap-guard 12 + constraints 6 + ddl 10 + fixtures 13（基线 7 + P3 变体 6） |
| `npm --prefix tests run test:integration` | **44 pass / 0 fail / 0 skip** | 0 | audit 6 + idempotency 8 + permission 11 + workflow 19（含 E06 重锁回归） |
| `npm --prefix tests run test:contract` | **51 pass / 0 fail / 0 skip** | 0 | static-rules 7 + http-probe 11 + legacy-410 33 |
| `npm --prefix tests run test:e2e` | **42 pass / 0 fail / 0 skip** | 0 | 26 个 TC 文件（UC-12 23 + UC-11-10 + UC-14-12/13；含 `TC-UC12-13⑤` 回归） |
| `npm --prefix tests run lint` | `0 errors / 33 warnings` | 0 | `tests/` 0 problems；warnings 全为 `server/` 旧路由基线 |
| `npm --prefix tests run depcruise` | `0 errors / 0 warnings / 1 info`（91 modules / 143 deps） | 0 | info = `server/domain/types.js` no-orphans |
| `npm --prefix frontend test` | 148 pass / 2 todo / 0 fail | 0 | 2 个 todo 不计通过 |
| `npm --prefix frontend run check` | 55 文件 / 0 失败 | 0 | — |

## 4. TC 映射表（26 条；当前状态取 2027-01-01 复跑：全部 PASS，0 skip）

| TC 编号 | UC | RID-Fx-nn / BR-xx | 测试文件:行 | 状态 | 备注 |
|---|---|---|---|---|---|
| TC-UC12-01 | UC-12 | RID-F4-07 / BR-57 | `tests/e2e/uc12/TC-UC12-01.test.js:34` | PASS | `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED` + `data{taskDocumentId, requiredUseCase:'UC-11'}` |
| TC-UC12-02 | UC-12 | RID-F4-02/08 / BR-45/49/62 | `tests/e2e/uc12/TC-UC12-02.test.js:39` | PASS | `#701/#901`、3 关系/7 端点、doc v9 ADJUDICATED |
| TC-UC12-03 | UC-12 | RID-F4-02/03/07/08 / BR-44/46/55 | `tests/e2e/uc12/TC-UC12-03.test.js:35` | PASS | 嵌套 `r2=A(p3,r1)`、端点 `#712→#711` |
| TC-UC12-04a | UC-12 | RID-F4-07 / BR-56 | `tests/e2e/uc12/TC-UC12-04a.test.js:59` | PASS | `failedChecks:['BR-56.PROP_NODE_COUNT']` + 回滚 |
| TC-UC12-04b | UC-12 | RID-F4-07 / BR-56 | `tests/e2e/uc12/TC-UC12-04b.test.js:36` | PASS | `failedChecks:['BR-56.NO_ISOLATED']`、`isolated:['p4','p5']` |
| TC-UC12-04c | UC-12 | RID-F4-07 / BR-87 | `tests/e2e/uc12/TC-UC12-04c.test.js:40` | PASS | `VALIDATION_ROLE_GRAPH_INVALID` + `roleGraph.cycles` |
| TC-UC12-05a | UC-12 | RID-F4-07/12 / BR-56 | `tests/e2e/uc12/TC-UC12-05a.test.js:34` | PASS | `VALIDATION_EMPTY_RELATION_NOT_DECLARED` |
| TC-UC12-05b | UC-12 | RID-F4-07/12 / BR-56 | `tests/e2e/uc12/TC-UC12-05b.test.js:35` | PASS | `relationCount:0` + `declare_no_relation=1` |
| TC-UC12-06 | UC-12 | RID-F4-12 / BR-59/82/84 | `tests/e2e/uc12/TC-UC12-06.test.js:44` | PASS | `CONFLICT_PENDING_ITEMS`（`PENDING_RELABEL` + `PENDING_TIE`）→ REJECTED 审计 |
| TC-UC12-07a | UC-12 | RID-G-01、RID-F4-01 / BR-50 | `tests/e2e/uc12/TC-UC12-07a.test.js:31` | PASS | `FORBIDDEN_NOT_MEMBER`（`NOT_MEMBER`） |
| TC-UC12-07b | UC-12 | RID-F4-01 / BR-50 | `tests/e2e/uc12/TC-UC12-07b.test.js:59` | PASS | 子例 1 `#31`→`NOT_MEMBER`；子例 2 `#12`→`NOT_ADJUDICATOR` |
| TC-UC12-08 | UC-12 | RID-F2-08、RID-F4-01 / BR-50 | `tests/e2e/uc12/TC-UC12-08.test.js:31` | PASS | `FORBIDDEN_INDEPENDENCE` + `conflictRole:'ANNOTATOR'` |
| TC-UC12-09 | UC-12 | RID-F4-13 / BR-39 | `tests/e2e/uc12/TC-UC12-09.test.js:45` | PASS | 先 409 `PENDING_TIE`；draft 选定后 200（J ACTIVE / M REJECTED） |
| TC-UC12-10a | UC-12 | RID-F4-10 / BR-58 | `tests/e2e/uc12/TC-UC12-10a.test.js:30` | PASS | `CONFLICT_EXPERT_REFERRAL_DISABLED` + `EXPERT_BACKFILL/DENIED` |
| TC-UC12-10b | UC-12 | RID-F4-10 / BR-58/59/60 | `tests/e2e/uc12/TC-UC12-10b.test.js:43` | PASS | 五步状态推进（PENDING→SUSPENDED→RESOLVED→ADJUDICATED） |
| TC-UC12-11 | UC-12 | RID-F4-04 / BR-52 | `tests/e2e/uc12/TC-UC12-11.test.js:36` | PASS | `VALIDATION_REASON_TOO_SHORT`（`minLength:10, actualLength:2`） |
| TC-UC12-12 | UC-12 | RID-F4-08、RID-G-04 / BR-62/65 | `tests/e2e/uc12/TC-UC12-12.test.js:46` | PASS | 重放 / 异 hash / 文档锁 / ⑤ 并发同 key（恰一 `replayed:false`） |
| TC-UC12-13 | UC-12 | RID-F4-12/07 / BR-82/84/55 | `tests/e2e/uc12/TC-UC12-13.test.js:57` | PASS | ①–⑤（含 ⑤ 修订后 ADOPT-only 回归，GAP-025 关闭依据） |
| TC-UC12-14a | UC-12 | RID-F4-09、RID-F3-16 / BR-12/49 | `tests/e2e/uc12/TC-UC12-14a.test.js:31` | PASS | `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`；标注类零业务审计 |
| TC-UC12-14b | UC-12 | RID-F4-09、RID-F3-16 / BR-12/49 | `tests/e2e/uc12/TC-UC12-14b.test.js:73` | PASS | 三子例 A/B/C；失败写 `RELATION_ADJUDICATION` + `DENIED` |
| TC-UC12-15 | UC-12 | RID-F4-08、RID-F5-02 / BR-62/66 | `tests/e2e/uc12/TC-UC12-15.test.js:58` | PASS | 自包含夹具 `#701/#901/#711`；重放 `replayed:true` |
| TC-UC12-16 | UC-12 | RID-F4-04 / BR-52 | `tests/e2e/uc12/TC-UC12-16.test.js:40` | PASS | `VALIDATION_ACTION_NOT_ALLOWED` + BE-Q3 扩展键（GAP-003 关闭依据） |
| TC-UC12-17 | UC-12 | RID-F4-07/13 / BR-37/39/55 | `tests/e2e/uc12/TC-UC12-17.test.js:94` | PASS | 子例 a–g（独立 key/基线；各回滚 + FAILED 审计） |
| TC-UC11-10 | UC-11 | RID-F4-05/06、RID-F3-07/08 / BR-29/30/84 | `tests/e2e/uc11/TC-UC11-10.test.js:49` | PASS | `PropositionAdjudicationResultVO` 14 字段 + 指针 + 幂等 + 审计 |
| TC-UC14-12 | UC-14 | RID-F5-01/02/05/06 / BR-61/62/64/65 | `tests/e2e/uc14/TC-UC14-12.test.js:43` | PASS | 导出/重复导出 `replayed:true`/受控下载 `RESULT_VIEW` |
| TC-UC14-13 | UC-14 | RID-F5-01/02 / BR-61/62 | `tests/e2e/uc14/TC-UC14-13.test.js:38` | PASS | `CONFLICT_EXPORT_TASK_NOT_READY` + `notReadyDocumentIds:[44]`；结果查阅未就绪 |

## 5. GAPS 摘要（`tests/GAPS.md`，P3 最终复核后）

| GAPS 编号（行） | 缺口说明 | 影响 | 原因 | 状态/依据 |
|---|---|---|---|---|
| GAP-003/004/008/009/014/015/017/026 | 见 `tests/GAPS.md` §1 对应行 | P2/P3 | 交付/口径 | **CLOSED**（P3 实跑与证据见各行） |
| GAP-024（:36） | E06 `PROPOSITION_FINALIZE_RELOCKED` 经 HTTP 不可达 | UC-11/UC-12 重开 | backend 缺陷 | **CLOSED**（backend 修复：`PROP_ADJ_SUSPENDED` 可编辑 + finalize apply E06 + `SUSPENDED→DRAFT`；回归 `workflow.test.js`「E06 重锁」） |
| GAP-025（:37） | 修订唯一命题集后 ADOPT-only 候选解析空 | TC-UC12-13 ④ | backend 行为 | **CLOSED**（按 `propCode` 跨修订回退映射；回归 `TC-UC12-13` ⑤） |
| GAP-010（:21） | 共享测试库并发重建（1049/重复建表） | 运行环境 | 共享库 | P3 时 OPEN（全串行、无 1049；建议 lead 裁决串行窗口/库名分片）→ P4 收尾结论见 P4 证据 |
| GAP-016②/GAP-018 | 设计表 7-1 与 backend spec 文案 | 文档 | docs 回写 | **CLOSED**（docs 已回写，lead 收尾） |

## 6. 口径变化（经 lead 指示/已裁决，不是放宽断言）

| 项 | P2 断言 | P3 断言 | 依据 |
|---|---|---|---|
| `POST /tasks/:id/adjudicate`（#7） | 410 `GONE_USE_PHASED_ADJUDICATION` | **404 `NOT_FOUND_TASK`**（旧路由删除；10 条替代端点静态留档） | P3 T12 |
| `POST /exports`、`GET annotations/final/review`（#10–#13） | 「不 410」 | 启用六批 → 410 + 精确 `bizCode`；未启用 → 404 | BE-Q2 + P3 清理 |
| `.env.example` `LEGACY_410_BATCHES` | P2 四批 | **P3 六批**（不含 `teaching`） | GAP-017 |
| `/health`、保留路由信封 | 旧信封 | **统一信封**（GAP-004） | P3 切信封 |
| `/exports/*` 静态目录 | P2 保留 | **下线**（无 token 401、带 token 404） | P3 T12 |

## 7. 未验证 / 未覆盖（P3 时点；P4 收尾已补的另注）

- P4 范围（教学、`tests/frontend/`、`npm --prefix frontend run build`、验收/手测包）在 P3 时未落地 → 已在 P4 完成（见 `tests/acceptance/evidence-P4.md`）。
- 浏览器真机手测：`docs/specs/frontend-dev.md` §6 P1–P4 条目**未执行**（见 `tests/acceptance/manual-checklist.md`）。
- CI 远端未触发（需 Secret `CI_MYSQL_ROOT_PASSWORD`）。
