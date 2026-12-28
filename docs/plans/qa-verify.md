# qa-verify 工作计划（测试与质量保障）

> 修订记录（2026-12-28，补充）：db-migration 已在其 `docs/specs/db-migration.md §6.3`/`docs/plans/db-migration.md T5` 落定：`00_seed_base.sql` 固定补 user #31（roles `['annotator','adjudicator']`、`can_export=0`、口令 `test123456`；A/A′/B 无成员行，`c_base.sql` 写 #31 `member_role='ANNOTATOR'`）→ B6/GAP-006 关闭；`documents #1` `text_length_utf16=33`（原 27 为笔误，`propositions #1001 [4,12)` slice 不变）；B7/GAP-008（`documents/500` 示例路径）仍待确认。
> 修订记录（2026-12-28，本轮）：按已裁决口径（B1–B5、K1–K12）与 6 份跨智能体答复（`docs/decisions/answers/*`）更新并复核：测试库统一 `argument_annotator_v2_test`；DDL 源 `database/schema_v2.sql`（默认 27 表、P4 可选 28 表）；夹具/约束脚本唯一归属 `database/fixtures/`（`run_constraint_tests.py` 为唯一约束实现），取消 `tests/fixtures/baseline-*.js` 复制方案并由 `tests/db/fixtures.js` 做 loader/生命周期；T1–T5 全面改写（脚本、门禁、CI 双 job、凭据策略）；T6 按 kernel 12 个 L1 文件与 `npm --prefix tests run test:unit` 运行方式；T7–T10 按 BE-Q1～BE-Q4/KD-Q1 更新接口/字段/410 分批/审计映射；T11 按 frontend 答复更新 L5（`tests/frontend/charIndex.test.mjs`）、CI 独立 `frontend` job 与手测路径来源；B1–B5 改为已裁决/已确认，新增复核发现的 user #31 与 `documents/500` 两项待确认。只改本文件与 SPEC，未写测试代码、未执行 git。
> 依据：`docs/specs/qa-verify.md`（角色、TC 清单、断言结构、§2.5 冻结契约、文件布局与口径均以该 spec 为准，本文不重复抄录）；日期：2026-12-28。
> 写入范围：`tests/`、根级 `eslint.config.js`、`.dependency-cruiser.cjs`、`.github/workflows/ci.yml`；不改业务源码、`database/`、`frontend/`、`docs/` 其他文件。本轮仅修订本计划，不执行 git（由主 Agent 按 `qa-verify: <摘要>` 统一提交）。

## 1. 可执行任务清单

| 编号 | 目标 | 涉及文件/目录 | 前置依赖 | 完成标准（命令 → 期望） |
|---|---|---|---|---|
| T1 | 测试工程骨架 + 测试库生命周期与引导（`argument_annotator_v2_test`、`database/schema_v2.sql`、版本/库名/模式校验） | `tests/package.json`、`tests/README.md`、`tests/GAPS.md`、`tests/config/env.js`、`tests/helpers/{db,http,assert}.js`、`tests/db/{bootstrap,ddl-source}.js`、`tests/unit/{domain,kernel}/.gitkeep`、`tests/fixtures/ids.js` | 无（Node ≥22，本地 v24.18.0 / CI 24）；DDL 源 `database/schema_v2.sql`（db 交付；仅缺失时过渡 `_gen/_ddl_check.sql` 并记 GAP-005）；MySQL 凭据待用户（GAP-001） | `npm --prefix tests install` 成功；`TEST_DB_NAME=argument_annotator_v2_test node tests/db/bootstrap.js` 输出 `DDL source: <path> sha256=<hash>` 并建 27 表成功；`TEST_DB_NAME` 非 `*_test` 后缀或等于 `argument_annotator`/`argument_annotator_v2`/`DB_NAME`、MySQL<8.0.16/MariaDB、`@@sql_mode` 缺 `STRICT_TRANS_TABLES` → 非 0 退出并报错；缺凭据 → 非 0 退出 + 固定文案 + GAP-001（不 skip）；L1 零依赖可直接 `node --test --test-concurrency=1 tests/unit/`（仓库根） |
| T2 | DDL/约束门禁：唯一实现 `database/fixtures/run_constraint_tests.py`（22 正向 + N1–N13 含 N7b/N11b/N11c + 新增 ①–⑫；⑬ 悬空指针归 db `verify_migration.sql`） | `tests/db/ddl.test.js`、`tests/db/constraints.test.js`（qa 只做门禁/适配，不复制数据或约束 SQL） | T1；`database/schema_v2.sql` + `database/fixtures/`（db 交付）；MySQL 凭据 | `npm --prefix tests run test:db` 全绿；`ddl.test.js` 读 `schema_v2.sql`（token 替换 `${TEST_DB_NAME}`）断 27 表（P4 加 `schema_v2_optional_cache.sql` 断 28 表）；`constraints.test.js` spawn `python database/fixtures/run_constraint_tests.py`（cwd 仓库根，env 传 `MYSQL_HOST/PORT/USER/PASSWORD` ← `TEST_DB_*` + `TEST_DB_NAME`，`MYSQL_BIN` 可选），断言退出码 0、输出 `ALL_PASS`、`[PASS]` 项数与 db 清单一致且无 `[FAIL]`/`SOME_FAILED`；errno 对齐 db 清单（1062/1452/3819/1265/0；1142/1364 按 db 脚本与 P3 授权）；`argument_annotator`/`argument_annotator_v2` 行数不变 |
| T3 | 基线夹具 loader（不复制数据）：重建测试库 → `00_seed_base.sql` + 指定基线 SQL → 固定 ID 映射 → `cleanup()`；`tests/fixtures/ids.js` 仅期望常量 | `tests/db/fixtures.js`、`tests/fixtures/ids.js` | T1/T2；db `database/fixtures/`（`00_seed_base.sql`、`a.sql`、`a_prime.sql`、`b.sql`、`c_base.sql`、`c_tc_uc12_*.sql`）与 `database/README.md`（文件名/拆分/变体以 db 交付为准） | 各基线 `setup()` 后核心表计数等于表 7-0 期望快照；`cleanup()` 后仅余 schema+seed；固定 ID：指南 #1、task #88、task_document #42、成员 #11/#12/#21、#8/#99、**#31**（`00_seed_base.sql` 固定：roles `['annotator','adjudicator']`、`can_export=0`、口令 `test123456`；A/A′/B 无成员行；`c_base.sql` 写 #31 `member_role='ANNOTATOR'` 供 TC-08）；A′ 草稿 #55；C：task #87/#89、task_document #43/#44、expert_referrals #71–#74；P3 `c_tc_uc12_*`：#701/#711–#713/#901/#4/#702；用户名从测试库 `users` 回读（夹具口令 `test123456`，admin `123456`）；`documents #1` `text_length_utf16=33`（db 修正，原 27 为笔误；`propositions #1001 [4,12)` slice 不变）；无 `tests/fixtures/baseline-*.js`/`users.js`；C 参数化覆盖 TC-01/04c/06/08/09/10a 与 UC14-13；每条 TC 独立重建；B6/GAP-006 已关闭 |
| T4 | 静态质量门：ESLint（tests + server 只读）+ dependency-cruiser（DAG、teaching 只读端口、跨模块禁止、api 0 SQL、WorkflowPort 唯一状态写入口、domain 不依赖 `mysql2`/`express`/`db`） | `eslint.config.js`、`.dependency-cruiser.cjs`、`tests/package.json` scripts | 无（P1 对现状仅报告）；P2 转 error 需 kernel/domain/modules 目录落地 | `npm --prefix tests run lint` → `tests/` 0 error（server 旧代码 P1 为 warning 基线）；`npm --prefix tests run depcruise` → P1 输出报告不卡门禁，P2 起 0 violation；规则可检出 api 层 SQL、domain 越界依赖与非 WorkflowPort 状态列写入；执行只读，不改业务文件 |
| T5 | CI 工作流：双独立 job — `backend-test`（Node 24 + `mysql:8.4` service：安装依赖 → bootstrap 测试库 → test:unit/db/integration/contract/e2e → lint → depcruise）与 `frontend`（Node 20：P1–P3 无安装 `npm --prefix frontend test` + `npm --prefix frontend run check`；P4 `npm --prefix frontend ci` → test → check → build） | `.github/workflows/ci.yml` | T1/T2/T4；`frontend/package.json`（frontend-dev T6，P1 交付）；凭据仅来自 Secrets/环境变量 | workflow YAML 可解析；`backend-test` 使用 `services: mysql:8.4` 与 `TEST_DB_NAME=argument_annotator_v2_test` + Secrets；本地等价命令链全绿；`frontend` job 不连 MySQL、P1–P3 零依赖；若前端脚本未交付则该步记“未启用”并写 GAPS（GAP-007，不写通过）；P4 起 `frontend test`/`check`/`build` 任一失败即门禁失败；不提交凭据 |
| T6 | L1 单测验收（12 个冻结文件由 kernel-domain 落位；qa 只运行、报告失败、经其确认后补缺） | `tests/unit/domain/{charRange,overlapPolicy,mappingPolicy,relationKey,relationValidator,diagram,granularity}.test.js`、`tests/unit/kernel/{http,tx,identity,audit,snapshot}.test.js`（kernel owner）；qa：`tests/package.json`、`tests/unit/` 目录骨架 | kernel 导出落地（KD-Q1～KD-Q3）；`tests/package.json`（T1） | `npm --prefix tests run test:unit`（等价 `node --test --test-concurrency=1 tests/unit/`，仓库根）全绿；零外部依赖、不连库；表 6-8 全量 bizCode→HTTP（现 59 码；B2 补入 `GONE_USE_VERSIONED_ANNOTATION_API` 后 60 码，由 kernel 同步 `http.test.js`）、S/A 有序与 J/M/I 排序、图示 6 check/优先级、UTF-16 边界、审计 10 事件/4 result、snapshot 幂等覆盖；失败回传 `file:line + 断言 + 预期口径`；qa 不改 kernel 文件与断言 |
| T7 | L2 集成（HTTP + SQL，不 require 内部模块）：15 个 DocEvent 守卫与 9 态/11 态投影、成员独立性与角色、账号级权限、乐观锁、审计 10 事件映射、幂等 | `tests/integration/{workflow,permission,idempotency,audit}.test.js` | T3/T4/T6；backend/kernel P2（`createApp`/导出 `app`、WorkflowPort 路由、PermissionService、AuditService、IdempotencyStore、BE-Q1 端点） | `npm --prefix tests run test:integration` 全绿；`supertest(createApp({pool}))` 或导出 `app`（require 前注入 `DB_NAME=TEST_DB_NAME`、`JWT_SECRET`，不占端口）；非法迁移 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；`assertCanManageTask`（creator/admin）与 `assertCanExport`（`can_export=1` 或 creator；403 `FORBIDDEN_CANNOT_EXPORT`）；同 key 同 hash `replayed:true`、异 hash 409 `CONFLICT_IDEMPOTENCY_KEY_REUSED`；审计按 BE-Q4 4.6 的 `(event_type, action, result)` 单点映射；不 require `server/modules/**`/`routes/**`/service/repo |
| T8 | L4 契约：旧接口 410 分批（BE-Q2 冻结 14 行）与 `replacementEndpoints`、`/exports` 静态下线（P3）、`/health`、未知路由 404、保留路由统一信封（P3）、保留路由不 410 | `tests/contract/legacy-410.test.js`、`tests/contract/http-probe.test.js` | backend P2 写路径批、P3 导出/读路径批；kernel 第 60 码（GAP-002）；frontend 各批清零确认 | `npm --prefix tests run test:contract` 全绿（就绪批）；P2 批：`GONE_TASK_LEVEL_ASSIGNMENT`（4 接口）、旧 annotations 写（`GONE_USE_VERSIONED_ANNOTATION_API`）、`GONE_USE_PHASED_ADJUDICATION`（10 条替换端）、`GONE_LABELS_MANAGED_BY_GUIDE`；P3 批：`POST /exports`（`GONE_USE_TASK_EXPORT_API`）+ 读路径 `GET annotations/final/review`（P3 前不得 410）；均 HTTP 410 + `code:410` + 统一失败信封 + `bizCode` 精确 + `data.replacementEndpoints` 非空且为 `"METHOD /path"`；第 60 码未补入前对应行 `bizCode:null` 占位 + GAP-002（不 skip、不计通过）；`/health` P1–P2 断 200+`code===0`、P3 断统一信封；`/exports/*` P3 后 404 kernel `NOT_FOUND_TASK`；`GET /labels`、`GET /tasks/:taskId/labels`、`PUT /tasks/:id`、`POST /tasks/:id/reset`、`POST /tasks` 不 410；未知路由 P2+ 404 `NOT_FOUND_TASK` `data{method,path}` |
| T9 | L3 UC-12 裁定 E2E：TC-UC12-01～17 全部子例（23 条，含参数化 /a–/g；并发单跑） | `tests/e2e/uc12/TC-UC12-*.test.js` | T3/T4/T6 + backend P2（01/07a/07b/08/14a/14b/15）+ P3 其余 + kernel 信封/审计/快照 + db P3 `c_tc_uc12_*` | `npm --prefix tests run test:e2e` → UC-12 23 条 TC 全部执行 pass、0 skip；每条同时断言 HTTP（status/code/bizCode/data 形状）与 DB（计数/状态/审计增量）；TC-14a/14b 断言无业务审计新增；TC-16 按 BE-Q3 形状（GAP-003）；TC-07b/08 使用 #31（`00_seed_base.sql` 固定；A′ 下为非成员、C 下成员行 `ANNOTATOR`→`FORBIDDEN_INDEPENDENCE`；GAP-006 已关闭）；TC-12⑤ 并发单跑、不自动重试；TC-15 以 `c_tc_uc12_*` 或串行 HTTP 重建 TC-03 终态；T10 再覆盖 3 条，合计 26 条 |
| T10 | L3 UC-11/UC-14 E2E：命题裁定唯一命题集（14 字段 VO）、导出快照/幂等/受控下载审计、任务未就绪 409 | `tests/e2e/uc11/TC-UC11-10.test.js`、`tests/e2e/uc14/TC-UC14-12.test.js`、`TC-UC14-13.test.js` | backend P3 对应接口 + 夹具 C（#43/#44/#89）+ `c_tc_uc12_*` | 3 条 TC pass；TC-UC11-10 断言 `PropositionAdjudicationResultVO` 14 字段、`uniquePropositionSetId`/`mappingPendingCount` 与库内回查相等、`PROPOSITION_ADJUDICATION/SUCCESS`；TC-UC14-12 `EXPORT/SUCCESS`（每次成功导出，`export.create`）+ `RESULT_VIEW/SUCCESS`（`export.download`，`recordOutsideTx`），快照不新增、重复导出 `replayed:true` 且新增 `exports` 记录；TC-UC14-13 `EXPORT/DENIED`、`notReadyDocumentIds:[44]` |
| T11 | P4 教学与前端收尾：教学隔离/越权/双轨复评、`tests/frontend/charIndex.test.mjs`（ESM 共享向量）、执行前端 `test`/`check`/`build`、可选缓存 28 表 | `tests/e2e/teaching/`、`tests/frontend/charIndex.test.mjs`、`tests/db/ddl.test.js`（28 表） | backend teaching、frontend 拆分与 Vite 构建、db `teaching_schema.sql` 与 `schema_v2_optional_cache.sql` | 教学测试 pass 且生产表 0 写入、student/teacher 越权 403 且有 `ACCESS_DENIED`；`tests/frontend/charIndex.test.mjs` 以 ESM `import '../../frontend/domain/charIndex.js'` 与 `tests/unit/domain/charRange.test.js` 共享向量逐项一致；`npm --prefix frontend test`、`npm --prefix frontend run check` pass；`npm --prefix frontend run build` 产物 `frontend/dist` 可访问；启用可选缓存后 `test:db` 断 28 表通过 |
| T12 | 缺口清单与质量门收尾：GAPS 逐阶段更新、按 DOC-Q5 向 docs 提供证据包、最终验收记录 | `tests/GAPS.md`、`tests/acceptance/manual-checklist.md`、`tests/acceptance/evidence-P{1..4}.md` | 持续；依赖 T1–T11 | 质量门：26 条 TC 全执行 0 skip + depcruise 0 violation + lint 0 error；GAPS 每项有 owner/状态/关闭依据（GAP-001～008 清零或全部有结论）；docs 收到每阶段 Markdown 证据包（字段按 DOC-Q5）；手测按 `docs/specs/frontend-dev.md §6` 登记，引用写法按 DOC-Q2，不把“计划手测”写成“已通过” |

## 2. 分期与顺序（对齐 P1–P4）

- **P1（现在即可开工）**：T1（骨架与可写脚本）→ T2（DDL/约束门禁适配）→ T3（loader）→ T4/T5（静态门与 CI 双 job）。凭据未到前 T1 骨架、T4、T5 骨架、L1 运行入口可完成；T2/T3 的 DB 实跑与 `bootstrap` 运行需 `database/schema_v2.sql` + `database/fixtures/` 交付及 MySQL 凭据（GAP-001），未到位时交付标“已写未跑”并记 GAPS。
  - 阶段验收：有凭据时 `test:db` 全绿且 errno 与 db 清单一致；测试库为独立 `argument_annotator_v2_test`；lint/depcruise 产出报告；CI 双 job 骨架可跑（`frontend` job 按 frontend-dev 的 T6 交付状态启用）；无凭据不写通过。
- **P2**：T6 单测验收（kernel 12 文件）→ T7 集成 → T8 P2 写路径批契约 → T9 中状态/权限类子集（TC-01/07a/07b/08/14a/14b/15）；depcruise 对 modules/kernel/domain 转 error。
  - 阶段验收：`test:unit`、`test:integration`、`test:contract`（就绪批）全绿；15 个 DocEvent 正负向经端点覆盖；旧接口 P2 写路径 410 就绪批命中（第 60 码补入后旧 annotations 写批启用）；未知路由 404 kernel 处理器生效；新模块依赖规则 0 违规；未启用批与 GAP-002 明示，不 skip。
- **P3**：T9 全量（硬校验/快照/幂等/并发/修订重绑）→ T10（UC-11/UC-14）→ T8 P3 批（导出/读路径 410、`/exports` 静态下线、保留路由统一信封、`/health` 统一信封）；api 层 0 SQL 与 domain 依赖检查转 error。
  - 阶段验收：26 条 TC 全执行 pass、0 skip、HTTP+DB 双断言；权限/审计 10 事件映射/幂等/修订重绑/导出/下载断言全过；P3 410 批与读路径不在 P2 提前 410；`utils/response.js`/`finalVersion.js` 清除后无引用；depcruise 0 violation。
- **P4**：T11 → T12 收尾（教学、L5 `.mjs`、前端 test/check/build、可选缓存 28 表、GAPS 与 docs 证据包）。
  - 阶段验收：教学隔离与越权断言通过；`tests/frontend/charIndex.test.mjs`、`npm --prefix frontend test`/`check`/`build` 通过；可选缓存 28 表；GAPS 最终状态清零或全部有 owner 结论；手测引用规范。

**现在即可开工的前 3 项**：T1 测试工程骨架与测试库引导脚本（骨架/校验/脚本可先写，运行待凭据与 DDL 交付）；T4 ESLint/dependency-cruiser 基线配置；T5 CI 双 job 骨架（含 `frontend` job 接线）。T6 运行入口随 T1 就绪，kernel 12 个文件落地即跑。

**需等待实现的缺口（详见 spec §6，逐项记入 `tests/GAPS.md`）**：MySQL 测试凭据（GAP-001）；`database/schema_v2.sql` 与 `database/fixtures/` 交付（GAP-005）；`app` 可导出且 require 不 listen（B5 已冻结，P2）；统一信封与 `kernel/http/errors` 60 码（GAP-002）；modules/kernel/domain 目录与 12 个 L1 文件；表 7-1 全部接口（BE-Q1 冻结清单）；旧接口 410 分批与静态 `/exports` 移除；审计 10 事件写入点与幂等/快照；`teaching_*`/frontend 拆分/Vite；`documents/500` 示例路径（GAP-008）；frontend 脚本交付前 CI 记“未启用”（GAP-007）。（夹具 user #31 已由 db 补齐，GAP-006 关闭；`documents #1` 长度以 db 修正 33 为准。）

## 3. 里程碑与提交节奏

| 里程碑 | 阶段 | 产出（任务） | 提交点 / 提交信息 |
|---|---|---|---|
| M0 | P1-1 | 骨架 + 包脚本 + 库引导 + DDL/约束门禁（T1/T2，DB 实跑视凭据与 db 交付） | 验证通过后主 Agent 提交 `qa-verify: 测试骨架与 DDL 约束门禁` |
| M1 | P1-2 | 夹具 loader + ESLint/depcruise + CI 双 job 骨架（T3/T4/T5） | `qa-verify: 基线夹具 loader 与静态质量门/CI 骨架` |
| M2 | P2 | 单测验收、状态机/权限/审计/幂等集成、旧接口 410 P2 批契约、状态类 TC（T6/T7/T8 P2/T9 部分） | `qa-verify: 状态机与权限集成测试及 410 契约` |
| M3 | P3 | 26 条 TC 全量 E2E + 导出/快照/并发/修订重绑 + 410 P3 批（T9/T10/T8 P3） | `qa-verify: TC 验收测试与导出断言` |
| M4 | P4 | 教学/前端测试与 GAPS 收尾（T11/T12） | `qa-verify: 教学与前端测试及最终质量门` |

- 每个里程碑一次提交，只 stage 明确路径（`tests/**`、根级质量配置、CI 工作流）；不带入他人改动，不提交 `.env`、`node_modules`、测试库导出物与运行日志。
- 验证未通过不提交；提交信息以 `qa-verify:` 开头；是否由主 Agent 代提交以团队约定为准（本角色不执行 amend/rebase/push）。

## 4. 已裁决口径落地与剩余事项（B1–B5 → 已裁决/已确认）

| # | 状态（2026-12-28） | 最终口径与落点 |
|---|---|---|
| B1 | **已裁决** | 审计 `result` 按 I-10 + 代码 6-1 + BE-Q4 4.6：401/403→`ACCESS_DENIED`/`access.denied`/`DENIED`（外置）；`CONFLICT_PENDING_ITEMS`→业务事件/`REJECTED`；422/500→业务事件/`FAILED`；其余 409→业务事件/`DENIED`；成功同事务 `SUCCESS`；标注类（含 `relation-versions/submit`）除 401/403 外不写业务审计（TC-14a/14b 无审计增量）。`action` 映射集中 `tests/helpers/assert.js`，逐项按 BE-Q4 4.6；§7.1 S2/S12 文案由 docs 回写 |
| B2 | **已裁决** | `ValidationIssue` 按表 6-4b（`itemKey/field/minLength/actualLength` 等）；`VALIDATION_TARGET_UNKNOWN` 422；`AdjudicationItemInput.action` 含 `EXPERT_RESOLVED`；TC-16 `issues[0]` 按 BE-Q3（含 `bizCode/itemKey/targetKey/field/action:'AUTO_PASS'/reason:'must be empty'`，GAP-003）；TC-17g 同族 `field:'action'`/`action:'RESOLVE_RELABEL'`；旧 annotations 410 新码 `GONE_USE_VERSIONED_ANNOTATION_API` 作为第 60 码（410），待 kernel 补入 `BIZ_CODE_HTTP` 与 `http.test.js`（GAP-002） |
| B3 | **已裁决（环境阻塞保留）** | 测试库统一 `argument_annotator_v2_test`（`TEST_DB_NAME` 默认）；强校验 `_test` 后缀且 ≠ `argument_annotator`/`argument_annotator_v2`/`DB_NAME`；凭据 `TEST_DB_HOST/PORT/USER/PASSWORD` 由用户/team-lead 提供（db Python 用 `MYSQL_*` 默认 `127.0.0.1:3306` + `TEST_DB_NAME`）；目标 MySQL ≥8.0.16（本机 8.4.9 有实跑记录，3306 `MySQL267` 未验证）；CI `mysql:8.4`；缺失时非 0 退出 + GAP-001，不 skip；凭据仅走环境变量/Secrets |
| B4 | **已确认** | CI 用 GitHub Actions + 本地 npm scripts 为唯一入口；`tests/package.json` devDependencies（`supertest`/`mysql2`/`bcryptjs`/`eslint`/`dependency-cruiser`）需联网 `npm install`（离线以本地 `node_modules` 为准并记 GAPS）；L1 零依赖；CI 两个独立 job：`backend-test`（Node 24 + MySQL 8.4 service）与 `frontend`（Node 20，P1–P3 零依赖 `test`+`check`，P4 `ci`+`test`+`check`+`build`） |
| B5 | **已确认** | `server/app.js`：`module.exports = app; module.exports.createApp = createApp;`（或至少 `module.exports = app`），require 不 listen，`require.main === module` 时 listen；`createApp({pool?, container?})` 支持测试注入；`server/db.js` 读 `DB_HOST/PORT/USER/PASSWORD` 且默认 `DB_NAME='argument_annotator_v2'`；qa 在 require 前注入 `DB_NAME=TEST_DB_NAME` + `JWT_SECRET`，用 `supertest(createApp({pool}))`/导出 app，不占端口；P2 前仅子进程随机 `PORT` + `fetch` 探活 `/health` |

**剩余阻塞/待确认（新发现与外部依赖，需 lead/owner 处理）**

| # | 状态 | 问题 | 建议/请求 |
|---|---|---|---|
| B3-ENV | 环境阻塞 | MySQL 测试凭据未提供（GAP-001） | 请用户/team-lead 提供 `TEST_DB_*`（≥8.0.16 实例，建议 8.4.9）；本地不可用则 CI `mysql:8.4`；未提供前 DB 类交付标“已写未跑” |
| B6 | **已确认并关闭**（2026-12-28，db 已落） | 夹具缺 user #31（TC-07b/08 需要）：db 已确定 `00_seed_base.sql` 固定补 user #31（roles `['annotator','adjudicator']`、`can_export=0`、口令 `test123456`；A/A′/B 不建成员行，`c_base.sql` 写 #31 `member_role='ANNOTATOR'` 成员行，不写同文书双角色行） | 按 db `docs/specs/db-migration.md §6.3`/`docs/plans/db-migration.md T5` 落 loader 与断言；GAP-006 关闭；TC-07b/08 可按 #31 执行，不换用户 |
| B7 | 待 db/lead 确认（2026-12-28 复核新发现） | 设计 TC-14a 示例路径 `POST /tasks/88/documents/500/relation-versions/submit` 与 db 夹具 A 的 `documents #1` 不一致 | qa 以 `tests/db/fixtures.js` 的 `documentId`（#1）调用，记 GAP-008；请 db/lead 确认示例口径（不影响 409 状态守卫断言） |
| B8 | 待 kernel 处理 | `GONE_USE_VERSIONED_ANNOTATION_API` 第 60 码未入 kernel 59 码表与 `http.test.js`（GAP-002） | 请 kernel 补入 `errors.js` 410 组并更新单测；补入前旧 annotations 410 批（#5/#6/#11–13）不启用，契约测试 `bizCode:null` 占位 |

## 5. 与其他 agent 的交接物

- **统一测试入口**：`npm --prefix tests run test:unit | test:db | test:integration | test:contract | test:e2e | test:frontend（P4）| lint | depcruise`；`npm --prefix tests run db:bootstrap | db:reset`；环境变量 `TEST_DB_HOST/PORT/USER/PASSWORD/NAME`（默认库 `argument_annotator_v2_test`）、`TEST_BASE_URL`（子进程探活模式）、`JWT_SECRET`（qa 注入测试环境）；测试口令来自 `database/fixtures/00_seed_base.sql`（夹具用户 `test123456`，admin `123456`），不写入生产配置。
- **对 db-migration**：
  - DDL 源唯一 `database/schema_v2.sql`（默认 27 表；P4 `schema_v2_optional_cache.sql` → 28 表）；`tests/db/ddl-source.js` 读其文本并 token 替换 `${TEST_DB_NAME}`，不维护第二份；`_gen/_ddl_check.sql` 仅缺失时过渡并标 GAP-005。
  - 夹具/约束唯一归属 `database/fixtures/`：`tests/db/constraints.test.js` 仅 spawn `python database/fixtures/run_constraint_tests.py` 按退出码/`ALL_PASS` 判定；`tests/db/fixtures.js` 仅做重建→加载 `00_seed_base.sql` + 基线 SQL→固定 ID 映射→`cleanup()`；qa 不复制夹具 SQL、不调用 db 的其他脚本；夹具文件名/拆分/变体以 db `database/README.md` 交付为准，变更需通知 qa 更新 loader。
  - 固定 ID 与 `database/fixtures/`、`database/README.md` 保持一致（指南 #1、task #88、task_document #42、成员 #11/#12/#21、#8/#99、#31（`00_seed_base` 固定，A/A′/B 无成员行，`c_base` 为其写 `ANNOTATOR` 成员行）、A′ #55、C task #87/#89、#43/#44、#71–#74、P3 #701/#711–#713/#901/#4/#702）；`documents #1` `text_length_utf16=33`（db 修正，原 27 为笔误）；user #31 已落（B6 关闭）；`documents/500`（B7/GAP-008）仍请 db/lead 确认。
  - db 变更 `schema_v2.sql` 列/约束/夹具名需通知 qa；qa 发现覆盖缺口反馈 db 增补，不自行复制修正；qa 不改 `database/**`。
- **对 kernel-domain**：
  - L1 单测 12 个文件（`tests/unit/domain/{charRange,overlapPolicy,mappingPolicy,relationKey,relationValidator,diagram,granularity}.test.js`、`tests/unit/kernel/{http,tx,identity,audit,snapshot}.test.js`）由 kernel 落位；`tests/package.json` 与 `tests/unit/` 目录骨架由 qa 提供；kernel 不新增 `tests/unit/package.json` 或自建 runner，不写 helpers/tests/db/fixtures/integration。
  - 运行方式：全量 `npm --prefix tests run test:unit`（未安装依赖时等价 `node --test --test-concurrency=1 tests/unit/` 从仓库根）；按文件 `node --test tests/unit/domain/relationKey.test.js`、`node --test tests/unit/kernel/http.test.js`；按用例 `node --test --test-name-pattern "..." tests/unit/kernel/http.test.js`。
  - 测试零外部依赖、CommonJS、fake tx/conn/pool/port 内联；qa 只运行/报告 `file:line + 断言 + 预期口径`，经 kernel 确认后补缺（新增文件，不改其文件/断言）；gate 规则 `skip`/`todo`/未导入不计通过。
  - 请 kernel 将 `GONE_USE_VERSIONED_ANNOTATION_API`（→410）补入 `BIZ_CODE_HTTP` 与 `http.test.js`（第 60 码，B2/B8）；`errors.js` 的 `httpStatusOf`、`traceMiddleware`/`X-Trace-Id`、`AuditEvent` 13 字段与 `AuditService` 方法按 KD-Q1 冻结实现，导出名/路径变化提前通知 qa。
- **对 backend-modules**：
  - `app.js` 按 B5 导出 `app`/`createApp` 且 require 不 listen；`createApp({pool?, container?})` 支持注入；`server/db.js` 默认 `DB_NAME='argument_annotator_v2'`；每批接口就绪（P2/P3）通知 qa 启用对应 T7/T8/T9/T10。
  - BE-Q1 冻结清单（新端点、`GET /auth/me` 字段、`GET /tasks`/`GET /tasks/my` 的 `taskDocuments[]` 结构、任务/成员/指南/documents/布局/并排 review 响应）；BE-Q2 冻结 14 行 410 清单与批次开关（写 P2、读 P3、导出 P3、教学 P4；每批启用前通知 qa）；BE-Q3 `PropositionAdjudicationResultVO` 14 字段、TC-16/17g `issues` 形状与 422 `data` 形状；BE-Q4 4.6 端点→`(event_type, action, result)` 映射与旧 `audit_logs` 路由改造同批（admin/tasks/users）。
  - `/health` P1–P2 旧信封、P3 统一信封；未知路由 404 自 P2 走 kernel 处理器；保留路由 P3 切统一信封并删 `utils/response.js`。
  - 接口/DTO 字段以设计 + BE/KD 冻结清单为准，qa 不迁就实现改断言；变更或偏差提前通知（qa 只改 `helpers/assert.js` 单点映射并同步 GAPS）。
- **对 frontend-dev**：
  - `frontend/package.json`（`type:module`、`test: node --test tests/`、`check: node scripts/check.mjs`）与 `frontend/tests/*.test.mjs`（`charIndex.test.mjs` 等）归 frontend；qa 不修改 `frontend/`，只执行 `npm --prefix frontend test`、`npm --prefix frontend run check`、P4 `npm --prefix frontend run build`。
  - qa 的 L5 落 `tests/frontend/charIndex.test.mjs`（ESM，`import '../../frontend/domain/charIndex.js'`），只做 FE↔BE 共享向量对齐与旧文书回归，不复制前端单测；前端自测 `frontend/tests/charIndex.test.mjs` 归 frontend-dev；`tests/unit/domain/charRange.test.js` 归 kernel-domain；共用向量以 KD-Q2 2.1 为准。
  - CI 独立 `frontend` job（Node 20，P1–P3 零依赖 test+check；P4 ci+test+check+build）；若 `frontend/package.json` 尚无 `test` 脚本，CI 该步记“未启用”+ GAP-007（不写通过）。
  - `?mock=1` 默认关闭（URL 或 `localStorage.laas_mock=1` 开启，`?mock=0` 关闭；仅拦截未就绪流程，不拦截 `/auth/*`；顶部 `mock-banner`）；qa 的 E2E/契约/手测一律 mock 关闭，报告区分“真实接口”与“mock”（mock 不计通过）。
  - 手测路径唯一来源 `docs/specs/frontend-dev.md §6`，引用写法按 DOC-Q2；qa 在 `tests/acceptance/` 维护检查表模板/结果与证据，不改写 §6；`data-testid` 以 FE-Q2 §6 与前端每阶段清单为准（含 `mock-banner`），qa 如需额外定位属性提清单由 frontend 落。
  - 夹具 `legacy-docs.sample.json` 由 db 提供、前端消费（qa 的 L5 可复用其 JSON 做回归，不连库）。
- **对 docs-acceptance**：
  - qa 只读不编辑 docs；`tests/GAPS.md` 为 qa 唯一维护（列与状态见 spec §6.3），docs 只读引用；docs 回填 `<用例>/06_追溯矩阵.md` 测试列（填写 TC 编号或“待测试落地”，不填手测路径）。
  - 每阶段/每批按 DOC-Q5 提供 Markdown 证据包（批次标题/环境/命令/结果/TC 映射表/GAPS 摘要/未验证范围）；命令、MySQL 版本、库名、DDL 源保持脚本输出原文；未实跑不提供通过数字；失败证据按 `TC编号 | 命令 | HTTP 实际 vs 预期 | DB 断言 | file:line | owner | 建议口径`。
  - 手测引用固定为“步骤见 `docs/specs/frontend-dev.md §6；执行结果以 qa-verify 报告与前端提交说明为准”；不把计划手测写成已通过。
  - 需 docs 登记的 qa 侧口径变化：测试库 `argument_annotator_v2_test`、DDL 27/28 表、旧 annotations 410 第 60 码、`/health` 分阶段信封、证据格式；并入 docs 映射表/偏差登记。
- **夹具与清理约定**：固定 ID 映射由 `tests/db/fixtures.js` 返回（命名对齐表 7-0/`database/README.md`）；`cleanup()` 按 FK 逆序或重建测试库并重置 `AUTO_INCREMENT`；TC 独立重建基线；TC-15/UC14-12 以 `c_tc_uc12_*` 或显式串行 HTTP 重建 TC-03 终态；TC-12 在基线 B 上串行执行①→⑤；TC-UC11-10 先 PUT draft `baseVersion:0` 再 submit `baseVersion:1`；不跨用例共享连接/状态。
- **失败证据格式**：`TC编号 | 命令 | HTTP 实际 vs 预期（status/code/bizCode/data）| DB 断言（SQL、期望/实际行或值）| 最小定位 file:line | 归属 owner | 建议口径`；写入 `tests/GAPS.md` 并报 team-lead/owner；qa 不改断言迁就实现。
- **缺口反馈**：`tests/GAPS.md` 表列与状态词按 spec §6.3；每阶段结束同步 team-lead 与 owner；`skip`/`todo`/未运行不计通过。

## 6. 风险与应对

| 风险 | 应对 |
|---|---|
| 审计映射/TC-16 曾待确认导致断言返工（B1/B2 已裁决） | 映射集中 `tests/helpers/assert.js` 单点维护；按 BE-Q4 4.6 精确断言 `(event_type, action, result)`；TC-14a/14b 不写业务审计；TC-16 扩展键 GAP-003 跟踪，主判据不依赖扩展键；变更只改一处 |
| 旧 annotations 410 第 60 码未入 kernel 表（GAP-002） | 补入前该批不启用，契约行 `bizCode:null` 占位 + GAP-002；不 skip、不计通过；kernel 补码并更新 `http.test.js` 后启用精确断言 |
| `documents/500` 示例路径与夹具 `documents #1` 不一致（GAP-008；user #31 已由 db 补齐，GAP-006 关闭） | TC-14a 以夹具映射 `documentId`（#1）调用；请 db/lead 确认示例口径；不换用户、不放宽断言 |
| MySQL 实例凭据未提供或版本 <8.0.16 致 CHECK 不生效、负例误过 | 引导脚本校验版本/模式/库名并中止；无凭据时 DB 脚本非 0 退出 + GAP-001，交付标“已写未跑”；本地不可用跑 CI `mysql:8.4`；不以旧库/低版本结果宣称通过 |
| 27/28 表口径混淆（可选缓存 P4） | `schema_v2.sql` 默认断 27 表；P4 追加 `schema_v2_optional_cache.sql` 后断 28；每次 bootstrap 输出 DDL 源与表数；GAPS 记录过渡源（GAP-005） |
| `app.js` 仍直接 listen、无法进程内注入（B5 已确认） | P2 前子进程 + 随机端口 + `fetch` 仅探活 `/health`；P2 起 `createApp({pool})`/导出 app + `supertest`；require 前注入 `DB_NAME=TEST_DB_NAME`、`JWT_SECRET`；接口未就绪记 GAPS |
| 并发/幂等测试（TC-UC12-12⑤）flaky | 并发子例单独运行、带超时、不自动重试；断言“恰一 `replayed:false`、另一 `replayed:true`、总幂等行 1”；失败保留请求/审计日志 |
| 过渡期旧路由与新内核并存导致 lint/depcruise 误报 | P1 仅报告 + server 旧代码 warning 基线；P2 起按模块目录 scope 转 error，旧路由过渡文件仅在 P2 后纳入 error |
| 测试误碰开发/目标库 `argument_annotator`、`argument_annotator_v2` | `config/env.js` 强制 `_test` 后缀且 ≠ `argument_annotator`/`argument_annotator_v2`/`DB_NAME`；拒绝 `database/reset.sql`；所有 bootstrap/cleanup/fixtures 仅作用于 `argument_annotator_v2_test`（或环境覆盖的 `*_test`） |
| 读路径 410（P3）被提前启用致 P1–P2 旧页报错 | 契约测试按批次窗口断言；P2 仅验写路径批；读路径 `GET annotations/final/review` 在 P3 前不断言 410，记计划/GAPS；启用前以旧路径回归确认 |
| frontend 脚本未交付或 CI 前端 job 未启用 | `frontend/package.json` 由 frontend-dev 的 T6（P1）交付；未交付前 CI 该步记“未启用”+ GAP-007（不写通过）；`tests/frontend/*.mjs` 为 ESM，避免与 CJS 测试混用；`test:frontend` 不并入默认 `test` 链 |
| ID/接口契约漂移致夹具与断言重写 | 固定 ID 与期望值集中 `tests/fixtures/ids.js`、`tests/helpers/assert.js`；db/kernel/backend/frontend 变更先通知，qa 单点更新后重跑；`database/README.md` 为夹具命名真源 |
| 依赖 P2/P3 的 TC 无法提前跑，进度被阻塞 | 先落骨架、loader、断言 helper 与 L1 入口；仅登记 GAPS；接口/批次落地即接线运行，避免到最后阶段集中暴露缺口 |
