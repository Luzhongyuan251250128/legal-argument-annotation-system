# qa-verify 工作计划（测试与质量保障）

> 修订记录（2026-12-28）：同步现行设计文档与 spec 修订——更新 B1–B3 现状（N1–N3 已修及残留、MySQL 实例事实）；修正 T8（GONE_* 覆盖与 `/exports` 属 P3）、T9 计数（UC-12 为 23 条，累计 26 条）、T6 补 PropositionMappingPolicy、T3 的 C 类夹具覆盖与夹具承接表述。
> 依据：`docs/specs/qa-verify.md`（角色、TC 清单、断言结构、文件布局与口径均以该 spec 为准，本文不重复抄录）；日期：2026-12-28。
> 写入范围：`tests/`、根级 `eslint.config.js`、`.dependency-cruiser.cjs`、`.github/workflows/ci.yml`；不改业务源码与 `docs/`。本轮仅写本计划，不执行 git（由主 Agent 按 `qa-verify: <摘要>` 统一提交）。

## 1. 可执行任务清单

| 编号 | 目标 | 涉及文件/目录 | 前置依赖 | 完成标准（命令 → 期望） |
|---|---|---|---|---|
| T1 | 测试工程骨架 + 测试库引导（28 表、版本与库名安全校验） | `tests/package.json`、`tests/README.md`、`tests/config/env.js`、`tests/helpers/db.js`、`tests/db/bootstrap.js`、`tests/helpers/http.js`、`tests/helpers/assert.js` | 无（Node 24）；DDL 来源：db-migration 的 `database/schema_v2.sql`（旧 `database/schema.sql` 保持历史基线不改），过渡期用 `_gen/_ddl_check.sql` 替换库名 | `npm --prefix tests install` 成功；`TEST_DB_NAME=laas_test ... node tests/db/bootstrap.js` 建 28 表成功；`TEST_DB_NAME=argument_annotator` 或 MySQL<8.0.16 时脚本中止并报错 |
| T2 | DDL 约束测试：28 表建表 + 22 正向 + N1～N13（含 N7b/N11b/N11c） | `tests/db/ddl-source.js`、`tests/db/constraints.test.js` | T1；db-migration DDL（当前可针对 `_gen/_ddl_check.sql` 过渡） | `npm --prefix tests run test:db` → 全部 pass；errno 精确命中 1062/1452/3819/1265；`argument_annotator` 行数不变 |
| T3 | 基线夹具 A/A′/B/C 构造与清理（表 7-0 固定 ID，返回 ID 映射） | `tests/fixtures/{ids,users,baseline-A,baseline-Aprime,baseline-B,baseline-C}.js` | T2；B/C 完整变体需 db-migration P3 夹具与 backend 接口 ID 约定对齐 | 各夹具 `setup()` 后核心表计数等于表 7-0 期望快照；`cleanup()` 后业务表仅余种子；A/A′/B 先可跑，C 参数化覆盖 TC-01/04c/06/08/09/10a 与 TC-UC14-13（#43/#44/#89 双文书） |
| T4 | 静态质量门：ESLint（tests + server 只读）+ dependency-cruiser（DAG、teaching 端口、跨模块禁止、api 0 SQL、状态列唯一写入口） | `eslint.config.js`、`.dependency-cruiser.cjs`、`tests/package.json` scripts | 无（P1 对现状仅报告）；P2 转 error 需 kernel/domain/modules 目录落地 | `npm --prefix tests run lint` → tests/ 0 error；`npm --prefix tests run depcruise` → P1 输出报告不卡门禁，P2 起 0 violation |
| T5 | CI 工作流骨架：安装依赖 → 建测试库 → test → lint → depcruise | `.github/workflows/ci.yml` | T1/T2/T4；CI 平台待确认（见 B4） | 本地等价命令链全绿；workflow YAML 可解析；凭据仅来自 Secrets/环境变量 |
| T6 | L1 单测验收补缺：errors 全表映射、幂等键格式、OverlapPolicy、PropositionMappingPolicy、RelationKeyPolicy、DiagramConsistencyChecker、granularity、CharRange | `tests/unit/domain/*.test.js`、`tests/unit/kernel/*.test.js` | kernel-domain 导出落地（L1 单测归属见其 spec） | `npm --prefix tests run test:unit` 全绿；表 6-8 全部 bizCode→HTTP 逐项断言；S/A 有序与 J/M/I 排序、图示失败码优先级、UTF-16 边界覆盖 |
| T7 | L2 集成：15 个 DocEvent 合法/非法迁移、9 态/11 态投影、权限独立性、乐观锁、审计、幂等 | `tests/integration/{workflow,permission,idempotency,audit}.test.js` | backend/kernel P2 交付（WorkflowPort、PermissionService、AuditService、IdempotencyStore、app 可导出） | `npm --prefix tests run test:integration` 全绿；非法迁移 409 `CONFLICT_STATE_TRANSITION_NOT_ALLOWED`；幂等同 key 同 hash 重放/异 hash 409 |
| T8 | L4 契约：旧接口 410 + `replacementEndpoints`、`/exports` 静态下线（P3）、`/health` 冒烟 | `tests/contract/legacy-410.test.js`、`tests/contract/http-probe.test.js` | backend P2 旧接口 410 处置；backend P3 移除静态 `/exports` 与 `finalVersion.js` | `npm --prefix tests run test:contract` 全绿；4 个 `GONE_*`（旧裁定/任务级分配/labels/导出）逐一命中；旧 annotations 路径 410（bizCode 未注册，记 GAPS）；静态导出路径不再 200 |
| T9 | L3 UC-12 裁定 E2E：TC-UC12-01～17 全部子例（含参数化 /a–/g、并发单跑） | `tests/e2e/uc12/TC-UC12-*.test.js` | T3/T4/T6 + backend P2（01/07a/07b/08/14a/14b/15）+ P3 其余 + kernel 信封 + db P3 夹具 | `npm --prefix tests run test:e2e` → UC-12 23 条 TC（含子例与参数化 /a–/g）全部执行 pass、0 skip；每条同时断言 HTTP（status/code/bizCode/data）与 DB（T10 再覆盖 3 条，合计 26 条） |
| T10 | L3 UC-11/UC-14 E2E：命题裁定唯一命题集、导出快照/幂等/下载审计、任务未就绪 409 | `tests/e2e/uc11/TC-UC11-10.test.js`、`tests/e2e/uc14/TC-UC14-12.test.js`、`TC-UC14-13.test.js` | backend P3 对应接口 + 夹具 C（#43/#44/#89） | 3 条 TC pass；`exports/export_snapshots`、`RESULT_VIEW`、`CONFLICT_EXPORT_TASK_NOT_READY` 断言命中 |
| T11 | P4 教学与前端收尾：教学隔离/越权/双轨复评、charIndex UTF-16 单测、构建冒烟 | `tests/e2e/teaching/`、`tests/frontend/charIndex.test.js`、构建冒烟脚本 | backend teaching、frontend 拆分与 Vite 构建、db `teaching_*` DDL | 教学测试 pass 且生产表 0 写入；charIndex 单测 pass；`npm --prefix frontend run build` 产物可访问 |
| T12 | 缺口清单与质量门收尾：GAPS 逐阶段更新、最终验收执行记录 | `tests/GAPS.md` | 持续；依赖 T1–T11 | 质量门：26 条 TC 全执行 0 skip + depcruise 0 violation + lint 0 error；GAPS 每项有 owner 与状态 |

## 2. 分期与顺序（对齐 P1–P4）

- **P1（现在即可开工）**：T1 → T2 → T3（A/A′/B 部分）→ T4/T5 骨架。顺序：先骨架与库引导，再约束测试，再静态门与 CI，夹具并行补齐。
  - 阶段验收：`test:db` 全绿且 errno 与 `round6_ddl_execution.md` 一致；测试库为独立 `laas_test`；lint/depcruise 产出报告；CI 骨架可跑。
- **P2**：T6 单测验收（kernel/domain 落地后）→ T7 集成 → T8 契约 → T9 中状态/权限类子集（TC-01/07a/07b/08/14a/14b/15）；depcruise 对 modules/kernel/domain 转 error。
  - 阶段验收：`test:unit`、`test:integration`、`test:contract` 全绿；15 个 DocEvent 正负向覆盖；旧接口 410；新模块依赖规则 0 违规。
- **P3**：T9 全量（硬校验/快照/幂等/并发/修订重绑）→ T10（UC-11/UC-14）；api 层 0 SQL 检查转 error。
  - 阶段验收：26 条 TC 全执行 pass、0 skip、HTTP+DB 双断言；权限/审计/幂等/修订重绑/导出断言全过；depcruise 0 violation。
- **P4**：T11 → T12 收尾。
  - 阶段验收：教学隔离与越权断言通过；charIndex 与构建冒烟通过；GAPS 最终状态清零或全部有 owner 结论。

**现在即可开工的前 3 项**：T1 测试工程骨架与测试库引导；T2 基于 `_gen/_ddl_check.sql` 的 28 表 + 22 正向 + N1～N13 约束测试；T4 lint/depcruise 基线配置（T5 CI 骨架同步）。

**需等待实现的缺口（详见 spec §6）**：`app` 可导出且 import 不 listen；28 表 DDL 落入 `database/schema_v2.sql`；统一信封 `{code,bizCode,message,data,traceId}` 与 `kernel/http/errors`；modules/kernel/domain 目录；表 7-1 全部接口；旧接口 410 与静态 `/exports` 移除、`finalVersion.js` 删除；9 类审计与幂等/快照写入点；`teaching_*` 与前端拆分。逐项记入 `tests/GAPS.md`。

## 3. 里程碑与提交节奏

| 里程碑 | 阶段 | 产出（任务） | 提交点 / 提交信息 |
|---|---|---|---|
| M0 | P1-1 | 骨架 + 库引导 + DDL 约束测试（T1/T2） | 验证通过后主 Agent 提交 `qa-verify: 测试骨架与 DDL 约束测试` |
| M1 | P1-2 | 基线夹具 A/A′/B + ESLint/depcruise + CI 骨架（T3 部分/T4/T5） | `qa-verify: 基线夹具与静态质量门/CI 骨架` |
| M2 | P2 | 单测验收、状态机/权限/审计/幂等集成、旧接口 410 契约、状态类 TC（T6/T7/T8/T9 部分） | `qa-verify: 状态机与权限集成测试及 410 契约` |
| M3 | P3 | 26 条 TC 全量 E2E + 导出/快照/并发/修订重绑（T9/T10） | `qa-verify: TC 验收测试与导出断言` |
| M4 | P4 | 教学/前端测试与 GAPS 收尾（T11/T12） | `qa-verify: 教学与前端测试及最终质量门` |

- 每个里程碑一次提交，只 stage 明确路径（`tests/**`、根级质量配置、CI 工作流）；不带入他人改动，不提交 `.env`、`node_modules`、测试库导出物与运行日志。
- 验证未通过不提交；提交信息以 `qa-verify:` 开头；是否由主 Agent 代提交以团队约定为准（本角色不执行 amend/rebase/push）。

## 4. 阻塞项与待主 Agent/用户拍板（5 条，含建议默认口径）

| # | 问题 | 建议默认口径 |
|---|---|---|
| B1 | 审计 `result` 映射：round7 N1 已在现行设计 6-1 伪代码与 I-10/§6.8.2 修正；残留 §7.1 S2/S12 文案（S12 仍写“其余拒绝→DENIED”、S2 未提 403 写审计） | 按 I-10 + 代码 6-1：401/403→`ACCESS_DENIED/DENIED`、422/500→`RELATION_ADJUDICATION/FAILED`、409 `CONFLICT_PENDING_ITEMS`→`REJECTED`、其余 409→`DENIED`；请实现方严格照 6-1，主 Agent 可顺手对齐 S2/S12 文案 |
| B2 | round7 N3 已基本修正：`ValidationIssue` 已含 `itemKey/field/minLength/actualLength`、`VALIDATION_TARGET_UNKNOWN` 已注册（422）、`AdjudicationItemInput.action` 已含 `EXPERT_RESOLVED`；残留 TC-16 `issues[{itemKey, action, reason}]` 的 `action/reason` 键不在 `ValidationIssue` 定义 | 按表 7-1 + 表 6-4b/6-8：TC-11/17 精确断言 `ValidationIssue`；TC-16 主判据 `422 VALIDATION_ACTION_NOT_ALLOWED` + `itemKey`，`action/reason` 是否落 issue 待实现确认并记 GAPS |
| B3 | 测试 MySQL 实例与账号（实查：本机 3306 由 `MySQL267` 服务 26.7.0 监听、root 无密码直连被拒；8.4.9 已安装但 3399 未监听；round6 实跑用 3399 的 8.4.9） | 默认使用本机 `127.0.0.1:3306` 实例新建独立库 `laas_test`，凭据走 `TEST_DB_*` 且由用户/主 Agent 提供；优先使用 8.4.9 实例以与实跑记录一致（门槛 ≥8.0.16）；不可用时请用户提供账号或改用 CI service 容器（如 `mysql:8.4`） |
| B4 | CI 平台与依赖安装网络（无 `.github/`，需安装 supertest/mysql2/bcryptjs/eslint/dependency-cruiser） | 默认产 GitHub Actions 工作流，本地 `npm --prefix tests run *` 为唯一入口；需确认可联网 `npm install`，离线时以本地 `node_modules` 为准并注明 |
| B5 | `app` 导出方式与测试启动 | 默认 P2 由 backend/kernel 导出 `app`（或 `createApp()`）且 import 不 listen，L3 用 supertest；P2 前过渡用子进程 `node server/app.js` + `fetch`，仅做 `/health` 探活 |

## 5. 与其他 agent 的交接物

- **统一测试入口**：`npm --prefix tests run test:db | test:unit | test:integration | test:contract | test:e2e | lint | depcruise`；环境变量 `TEST_DB_HOST/PORT/USER/PASSWORD/NAME`、`TEST_BASE_URL`（子进程模式）；测试口令统一由夹具生成真实 bcrypt，不写入生产配置。
- **对 db-migration**：确认 DDL 落点与命名（与其 plan T1 对齐：`database/schema_v2.sql`，旧 `database/schema.sql` 不改），变动需通知 qa 更新 T2；`tests/db` 只读使用其 DDL 文本并替换库名，不共用 `run_constraint_tests.py` 的库；夹具固定 ID（指南 #1、task #88、task_document #42、成员 #11/#12/#21、#8、#99）与其 `database/fixtures/` 保持一致。
- **对 kernel-domain**：L1 单测文件落在 `tests/unit/{domain,kernel}/`，qa 负责运行与补缺；需提供 `errors.js` 的 `httpStatusOf(bizCode)` 供全表驱动断言、通知导出名/路径变化；`req.traceId` 与 `X-Trace-Id` 约定同步。
- **对 backend-modules**：需 `app` 可导出（B5）；每完成一批接口（P2/P3）通知 qa 启用对应 T7/T8/T9/T10；接口/DTO 字段以设计为准，qa 不迁就实现改断言。
- **对 frontend-dev**：提供 `domain/charIndex` 导出路径与 `npm run build` 命令/产物目录，P4 接 T11。
- **夹具约定**：夹具返回 ID 映射对象（同表 7-0 命名）；`cleanup()` 按 FK 逆序并重置自增；TC 独立重建基线（TC-15/UC14-12 以显式前置步骤重建 TC-UC12-03 终态；TC-12 在基线 B 上串行执行①→⑤；不跨用例共享连接）。
- **失败证据格式**：`TC编号 | 命令 | HTTP 实际 vs 预期（status/code/bizCode/data）| DB 断言（SQL、期望/实际行或值）| 最小定位 file:line | 归属 owner | 建议口径`；写入 `tests/GAPS.md` 并报主 Agent。
- **缺口反馈**：`tests/GAPS.md` 表列 `缺口/受影响 TC/依赖 owner/发现日期/状态`，每阶段结束同步主 Agent；skip/todo 不计通过。

## 6. 风险与应对

| 风险 | 应对 |
|---|---|
| 审计口径（B1 残留：§7.1 S2/S12 文案、TC-16 `issues` 键）导致个别 TC 断言返工 | 按 B1 口径（I-10 + 代码 6-1）实现断言；残留未确认项在 GAPS 标 `PENDING-CONTRACT`，不 skip、不计通过，确认后集中修改 |
| `ValidationIssue`/`EXPERT_RESOLVED`（B2，已基本闭环，残留 TC-16 `issues` 键） | 字段断言收敛在 `helpers/assert.js` 单点封装，确认后只改一处；受影响 TC 记 GAPS |
| MySQL 实例凭据未验证或版本 <8.0.16 致 CHECK 不生效、负例误过 | 引导脚本强制校验版本与库名并中止；本地不可用时跑 CI service 容器（如 `mysql:8.4`）或暂停 T2，不以旧库/低版本结果宣称通过 |
| `app.js` 仍直接 listen、无法进程内注入 | P2 前用子进程 + 随机端口 + `fetch` 过渡；P2 与 backend/kernel 对齐 `createApp()`；健康探活超时失败即报缺口 |
| 并发/幂等测试（TC-UC12-12⑤）flaky | 单测串行、并发子例单独进程/文件、带超时、不自动重试；断言“恰一 `replayed:false`、总幂等行 1”，失败保留请求/审计日志 |
| 过渡期旧路由与新内核并存导致 lint/depcruise 大量误报 | P1 仅报告 + ESLint 对旧代码 warning 基线；P2 起按模块目录 scope 转 error，旧路由过渡文件仅在 P2 后纳入 error |
| 测试误碰开发库 `argument_annotator` | `config/env.js` 强制库名含 `test` 且 ≠ `DB_NAME`/`argument_annotator`；拒绝 `database/reset.sql`；所有 bootstrap/cleanup 仅作用于 `laas_test` |
| ID/接口契约漂移致夹具与断言重写 | 固定 ID 与期望值集中 `fixtures/ids.js`、`helpers/assert.js`；db/kernel/backend 变更先通知，qa 单点更新后重跑 |
| 依赖 P2/P3 的 TC 无法提前跑，进度被阻塞 | 先落骨架、夹具与断言 helper，仅登记 GAPS；接口落地即接线运行，避免到最后阶段集中暴露缺口 |
