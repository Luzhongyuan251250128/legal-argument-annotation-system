# qa-verify 工作 spec（测试与质量保障）

> 修订记录（2026-12-28）：按现行设计文档（final_doc_text.txt 1001 行）更新 round7 N1–N3 复核状态与残留；修正 DDL 落点（`database/schema_v2.sql`）、L1 单测归属、`/exports` 下线阶段、MySQL 实例事实与若干条引用。
> 角色：项目级智能体 `qa-verify`；约束来源：`.codebuddy/agents/qa-verify.md`；日期：2026-12-28。
> 本轮范围：只定义本角色工作 spec，不写测试代码、不修改业务源码、不执行 git。

## 1. 角色与职责边界

**负责（唯一写入范围）**
- `tests/`：测试代码、基线夹具构造/清理脚本、测试库引导脚本、测试专用 `package.json`、`tests/GAPS.md`（覆盖缺口清单）；其中 `tests/unit/{domain,kernel}/` 的 L1 单测由 kernel-domain 落位（见其 spec），本角色负责统一运行、补缺与门禁。
- 质量配置：ESLint 配置、`dependency-cruiser` 依赖规则配置、CI 工作流（`.github/workflows/ci.yml`，位置待确认）。
- 运行测试/静态检查，输出最小失败证据：命令、关键输出、失败断言、文件:行、预期口径。

**不负责（只报告，不修改）**
- `server/`、`frontend/`、`database/`、`docs/` 的任何文件；业务缺陷、DDL 缺陷、契约不一致只报给主 Agent / 对应 owner。
- 不擅自放宽断言、不改预期以迁就实现；不把 skip / 未导入当通过。
- 本轮不写测试代码、不执行 git。

## 2. 测试对象与依据

### 2.1 权威依据

| 材料 | 用途 |
|---|---|
| `设计文档/_debate/final_doc_text.txt` §6.1（信封/错误码/幂等/校验次序）、§6.3–6.4（表 6-2～6-4b）、§6.5、§6.6、§6.8（权限/审计/幂等/字符索引）、§7.1 S1–S12、§7.3 表 7-0/7-1、§7.4 表 7-2、§7.5、§8.1 表 8-1、附录 B/C | 接口与 DB 断言唯一口径 |
| `设计文档/_gen/_ddl_check.sql`、`_ddl_fixture_test.py`、`_debate/round6_ddl_execution.md` | 目标 28 表 DDL 与 22 条正向夹具 + 16 条约束边界（N1～N13，含 N7b/N11b/N11c）现状基线 |
| `设计文档/_debate/round6_R5_终审.md`、`round7_R5_复核.md`、现行 `final_doc_text.txt`（1001 行，round7 后重建） | round7 指出的 N1–N3 已在现行 final_doc_text.txt 修正：6-1 catch 按 I-10 分流、补表 6-8、ValidationIssue 增 `itemKey/field/minLength/actualLength`、`action` 增 `EXPERT_RESOLVED`、注册 `VALIDATION_TARGET_UNKNOWN`；残留见 §7 的 K1/K2/K12 |
| `用例/06_追溯矩阵.md`（§7.1 模块/测试前缀、回填规则）、`用例/05_需求冲突与默认口径.md`（Q-01～Q-06、D-01～D-10）、`用例/00_编写规范与术语约定.md`、`需求/00_SRS决策记录.md`（D1–D12） | TC 编号、口径与范围外事项 |

### 2.2 现状事实（影响测试设计）

- 无任何测试、lint、CI 配置；`server/package.json:14-17` 仅 `start`/`dev` 脚本，无 `test`、无 devDependencies。
- `server/app.js:77-80` 在 require 时直接 `app.listen`，未导出 `app`，进程内注入 HTTP 测试暂不可行。
- `server/utils/response.js:1-12` 信封仅 `{code,message,data}`，无 `bizCode/traceId`；`fail()` 默认 HTTP 200、code 1，与 §6.1 目标信封不同。
- 旧路由：`server/routes/adjudications.js:10` `POST /:id/adjudicate`；`server/routes/annotations.js:29,99,177` 为 `:id/annotations*`（含 submit）、`:265` 为 `:id/final`、`:331` 为 `:id/review`；`server/app.js:32` 静态 `/exports` 挂载在鉴权之前；`audit_logs` 仅 `server/routes/admin.js:94,206`、`server/routes/tasks.js:446` 三处写入。
- 当前 `database/schema.sql` 为旧 12 表（库 `argument_annotator`）；目标 28 表仅存在于 `_gen/_ddl_check.sql`（库 `laas_check`）。
- 运行环境：Node v24.18.0 / npm 12.2.1；DDL 实跑记录为 MySQL 8.4.9（`127.0.0.1:3399`），目标基线 MySQL 8.0.16+。

### 2.3 验收 TC 清单（表 7-1 定稿 26 行，一 TC 一场景）

| TC | 基线 | 核心判据（HTTP / bizCode） | 关键 DB 断言（摘自表 7-1） | RID / BR |
|---|---|---|---|---|
| TC-UC12-01 | C（无 FORM 集） | 409 `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`，data 含 `requiredUseCase:'UC-11'` | 无关系集/快照/幂等行；`task_documents` 不变；审计 `RELATION_ADJUDICATION/DENIED` +1 | RID-F4-07 / BR-57 |
| TC-UC12-02 | A′ 单版本（#31） | 200 `OK`，`uniqueRelationSetId:#701, snapshotId:#901, relationCount:3, replayed:false` | 唯一关系集 FORM；`unique_relations` 3、`unique_relation_endpoints` 7；doc v9/ADJUDICATED；`tasks.status='ADJUDICATED'`；快照 1、幂等 1 | RID-F4-02/08 / BR-45/49/62 |
| TC-UC12-03 | B 多版本（#31/#32） | 200 `OK`，同上（含嵌套 r2=A(p3,r1)） | 端点 `unique_proposition_id ∈ #101..#105`、`child_unique_relation_id=#711` 属 #701；`adjudications #55.status='SUBMITTED'`；审计 SUCCESS 1 | RID-F4-02/03/07/08 / BR-44/46/55 |
| TC-UC12-04a | B + ghost 命题图元 | 422 `VALIDATION_DIAGRAM_INCONSISTENT`，`failedChecks:['BR-56.PROP_NODE_COUNT']` | 整体回滚：无唯一集/快照/幂等行；doc 仍 RELATION_ADJUDICATING v8；草稿仍 DRAFT v1 | RID-F4-07 / BR-56 |
| TC-UC12-04b | B，REJECT #303 | 422 `VALIDATION_DIAGRAM_INCONSISTENT`，`failedChecks:['BR-56.NO_ISOLATED']`，`isolated:['p4','p5']` | 同 04a，回滚 | RID-F4-07 / BR-56 |
| TC-UC12-04c | C，关系成环 | 422 `VALIDATION_ROLE_GRAPH_INVALID`，`failedChecks:['BR-87.ROLE_GRAPH']` | 回滚无落库；审计 FAILED | RID-F4-07 / BR-87 |
| TC-UC12-05a | B，空关系未声明 | 422 `VALIDATION_EMPTY_RELATION_NOT_DECLARED` | 无唯一集/快照/幂等行；文书/草稿不变 | RID-F4-07/12 / BR-56 |
| TC-UC12-05b | B，全 REJECT + 声明 | 200 `OK`，`relationCount:0, declareNoRelation:true` | `unique_relation_sets.declare_no_relation=1` 且理由非空；`unique_relations` 0 行；快照存在 | RID-F4-07/12 / BR-56 |
| TC-UC12-06 | C，#301 PENDING_RELABEL、#303 PENDING_TIE | 409 `CONFLICT_PENDING_ITEMS`，`blockingItems` 含两类 | 无新增；#301/#303 状态不变；审计 `REJECTED` +1；PENDING_REMAP 仅 warnings | RID-F4-12 / BR-59/82/84 |
| TC-UC12-07a | A′，userId=99 非成员 | 403 `FORBIDDEN_NOT_MEMBER` | 未入业务事务；审计 `ACCESS_DENIED/DENIED`；业务表无变化 | RID-G-01、RID-F4-01 / BR-50 |
| TC-UC12-07b | A′，userId=31 / 12 | 403 `FORBIDDEN_NOT_ADJUDICATOR`（两子例） | 同 07a | RID-F4-01 / BR-50 |
| TC-UC12-08 | C，成员兼任/脏数据 | 403 `FORBIDDEN_INDEPENDENCE`，`conflictRole:'ANNOTATOR'` | 0 业务写入；审计 `ACCESS_DENIED/DENIED` | RID-F2-08、RID-F4-01 / BR-50 |
| TC-UC12-09 | C，J/M 并存 PENDING_TIE | 先 409 `CONFLICT_PENDING_ITEMS`；draft 选定后 200（不再 422 `VALIDATION_JM_AMBIGUOUS`） | 首次无写入；处理后 J 行 ACTIVE、M 行 REJECTED（`active_dedup_key=NULL`）；唯一关系集同端点集仅 1 条 J；幂等 K8 | RID-F4-13 / BR-39 |
| TC-UC12-10a | 任务 #87 专家开关=0 | 409 `CONFLICT_EXPERT_REFERRAL_DISABLED` | `expert_referrals` 0 行；无新 item；审计 DENIED | RID-F4-10 / BR-58 |
| TC-UC12-10b | B，任务 #88 开关=1 | ①200 ②409 ③仍 409 ④200 ⑤200 ADJUDICATED | ①#71 PENDING + item EXPERT_REF；②无写入/REJECTED；③SUSPENDED 不流转；④`resolved_by=21, resolved_at` 非空；⑤终态同 TC-03 | RID-F4-10 / BR-58/59/60 |
| TC-UC12-11 | B，理由“同意” | 422 `VALIDATION_REASON_TOO_SHORT`（issues 含 `minLength:10, actualLength:2`） | 回滚；doc/草稿不变；审计 FAILED | RID-F4-04 / BR-52 |
| TC-UC12-12 | B，幂等/重放/并发 | ①200 ②200 `replayed:true` 逐字段相同 ③409 `CONFLICT_IDEMPOTENCY_KEY_REUSED` ④409 `CONFLICT_STATE_DOCUMENT_LOCKED` ⑤并发仅一个 `replayed:false` | 唯一关系集/快照/幂等各 1 行；request_hash 固定；①④间无新增业务行 | RID-F4-08、RID-G-04 / BR-62/65 |
| TC-UC12-13 | B，BR-82 修订重绑 | ①200 RevisionResultVO（`#4, rev2, supersededSetId:#3, affectedRelationIds:[301,303,311]`）②409 ③200 `DraftSaveVO{version:2}` ④200 ADJUDICATED | #3→SUPERSEDED 保留、#4 FORM、修订映射行；个人端点仍指 #101..#105；仅 #301/#303/#311 PENDING_RELABEL，#302/#312 ACTIVE 且键不变；④唯一关系集基线 #4、端点 `baseline_prop_set_id=#4` 复合 FK 满足 | RID-F4-12/07 / BR-82/84/55 |
| TC-UC12-14a | A，无草稿，标注者 #12 提交版本 | 409 `CONFLICT_STATE_NOT_RELATION_ANNOTATING` | 不新增个人关系版本/关系/端点；doc 不变；审计 DENIED | RID-F4-09、RID-F3-16 / BR-12/49 |
| TC-UC12-14b | B，乐观锁三子例 | baseVersion 过期 / expectedDocVersion 过期 → 409 `CONFLICT_VERSION_STALE`；basedOnVersionIds 不符 → 409 `CONFLICT_NEW_VERSION_ARRIVED` | `#55.version`、doc、唯一集、快照均不变；草稿项保留；审计 DENIED | RID-F4-09、RID-F3-16 / BR-12/49 |
| TC-UC12-15 | 承接 TC-UC12-03 终态 | ①200 `editable:false, snapshotId:#901` ②409 `CONFLICT_STATE_DOCUMENT_LOCKED` ③200 `replayed:true` | ①只读无写入 ②无写入/DENIED ③无新增行（各仍 1 行） | RID-F4-08、RID-F5-02 / BR-62/66 |
| TC-UC12-16 | B，AUTO_PASS 带 reason | 422 `VALIDATION_ACTION_NOT_ALLOWED` | 回滚；DB `chk_item_autopass`（3819）兜底 | RID-F4-04 / BR-52 |
| TC-UC12-17 | B，参数化 a–g | a/b/d/e → `VALIDATION_RELATION_TYPE_NOT_ALLOWED`/`VALIDATION_ARITY_INVALID`/`VALIDATION_ENDPOINT_INVALID`/`VALIDATION_DUPLICATE_RELATION_KEY`；c → `VALIDATION_NESTING_INCONSISTENT`；f → `VALIDATION_TARGET_UNKNOWN`；g → `VALIDATION_ACTION_NOT_ALLOWED` | 每子例独立 key、整体回滚；审计 FAILED | RID-F4-07/13 / BR-37/39/55 |
| TC-UC11-10 | 命题裁定形成唯一命题集 | 200 `PropositionAdjudicationResultVO{uniquePropositionSetId:#3, mappingPendingCount, docStatus:'RELATION_ANNOTATING'}` | 唯一命题集 #3 rev1 + `unique_propositions` + `proposition_mappings`（PENDING_REMAP 不阻断）；doc→RELATION_ANNOTATING、`active_unique_prop_set_id=#3`、任务投影；审计 PROPOSITION_ADJUDICATION | RID-F4-05/06、RID-F3-07/08 / BR-29/30/84 |
| TC-UC14-12 | 承接 TC-UC12-03 任务 #88 | 200 ExportResultVO `snapshotIds:[901], replayed:false`；重复导出 `replayed:true` 且新增记录 | `exports` 含 `guideline_version_id=#1` + 版本文本快照 + `manifest_json.snapshot_ids`；快照不新增；doc/task→EXPORTED；下载写 `RESULT_VIEW` | RID-F5-01/02/05/06 / BR-61/62/64/65 |
| TC-UC14-13 | 任务 #89 两份文书一未裁定 | 409 `CONFLICT_EXPORT_TASK_NOT_READY`，`notReadyDocumentIds:[44]` | 无新增 exports/快照；#43 不变；审计 DENIED | RID-F5-01/02 / BR-61/62 |

### 2.4 断言结构（每条 TC 必须同时命中 HTTP 与 DB）

1. **HTTP 层**：`status` 精确相等；`code`（成功 0 / 失败等于 HTTP）；`bizCode` 精确字符串；`data` 关键字段子集（ID、计数、状态、`replayed`、`failedChecks`、`blockingItems.kind` 等）；失败路径 `traceId` 回填（500 必填）。
2. **DB 层**：跨 TC 未提及的表保持基线行数；核心表精确计数（`unique_relation_sets/unique_relations/unique_relation_endpoints/export_snapshots/idempotency_records`）；状态与版本列（`task_documents.doc_state/version`、`tasks.status`、`adjudications.status/version`、`relations.status/dedup_key/version`）；审计行按 `(event_type, result)` 核对增量（`action` 仅对代码 6-1 已定名的 `relation.adjudication.submit`、`relation.adjudication.rejected`、`access.denied` 精确断言，其余按实现约定弱断言）；`audit_logs` 只增、无 UPDATE/DELETE。
3. **校验次序**：按 §6.1 固定次序（认证→权限预检→幂等键格式→锁行→权限复检→幂等查找→状态/版本→阻断→条目/结构→图示/角色→落库）设计负例，确保 403 先于幂等键、幂等先于状态守卫（TC-12/15）。
4. **独立性**：每条 TC 从表 7-0 的 A/A′/B/C 基线独立构造，不依赖执行顺序；TC-15/UC14-12 明确写“承接 TC-UC12-03 终态”（TC-12 在基线 B 上串行执行①→⑤自行构造终态），实现上以该终态的种子/前置步骤显式重建，不复用上一条测试连接。
5. **清理**：每例结束后按 FK 逆序清空业务表或整库重建；绝不触碰开发库 `argument_annotator`。

## 3. 测试分层与框架选型建议

| 层 | 对象 | 工具 | 位置 | 落地阶段 |
|---|---|---|---|---|
| L0 约束/DDL | 28 表建表、唯一键/生成列/CHECK/复合 FK（正向 22 条 + N1～N13） | Node `mysql2/promise` 逐条执行并断言 errno（1062/1452/3819/1265）或 `mysql` CLI | `tests/db/` | P1 可立即写 |
| L1 单元 | `server/domain/*` 纯函数与 `kernel/http/errors` 映射：OverlapPolicy、PropositionMappingPolicy、RelationKeyPolicy/RelationValidator、DiagramConsistencyChecker、granularity、CharRange（单测文件由 kernel-domain 落位，qa 负责统一运行与补缺） | `node:test` + `node:assert/strict` | `tests/unit/` | 模块落地后 |
| L2 服务集成 | WorkflowPort 15 个 DocEvent 守卫与 9/11 态投影、成员独立性、乐观锁、PermissionService + TaskAccessPort、AuditService、IdempotencyStore | `node:test` + 测试库 | `tests/integration/` | P2–P3 |
| L3 HTTP+DB 验收 | 表 7-1 的 26 条 TC，同时断言响应与 DB | `supertest`（app 可导出后）或子进程 `node app.js` + `fetch`（当前形态的过渡方案） | `tests/e2e/` | P2–P3 |
| L4 契约/静态 | 旧接口 410、`/exports` 静态下线、无 SQL 于 api 层、依赖 DAG、旧名/旧列残留 | `dependency-cruiser`、ESLint、HTTP 探测 | `tests/contract/` | P1 起增量 |
| L5 前端/教学 | `domain/charIndex` UTF-16 `[start,end)` 单测、构建产物冒烟、关键页面 E2E（可选） | `node:test` / Playwright（可选） | `tests/frontend/`、`tests/e2e/teaching/` | P4 |

**选型与运行约定**
- 测试框架取 Node 24 内置 `node:test`（零额外运行时），避免引入 Jest/Vitest；HTTP 辅助优先 `supertest`，DB 用 `mysql2/promise`（与 `server/db.js` 同客户端）。
- 依赖独立存放：新建 `tests/package.json`（devDependencies：`supertest`、`mysql2`、`bcryptjs`、`eslint`、`dependency-cruiser`），不修改 `server/package.json`；脚本 `npm --prefix tests test` 或根级说明。
- **独立测试库**：`TEST_DB_NAME` 默认 `laas_test`，`TEST_DB_HOST/PORT/USER/PASSWORD` 来自环境变量；启动时强校验库名含 `test` 且 ≠ `DB_NAME`、≠ `argument_annotator`，否则中止。
- **建库来源**：以目标 28 表 DDL 为唯一来源（附录 B；由 db-migration 落到 `database/schema_v2.sql`，旧 `database/schema.sql` 保持历史基线不改）；过渡期引导脚本可读取 `_gen/_ddl_check.sql` 并替换库名，不得手工维护第二份 DDL。P1 开始时优先用 `database/schema_v2.sql`（若已交付），否则用 `_gen/_ddl_check.sql`，在 `tests/README.md` 或 `GAPS.md` 标注。
- **夹具**：`tests/fixtures/baseline-{A,Aprime,B,C}.js` 以 SQL 参数化构造并返回 `{taskDocumentId:42, taskId:88, ...}` 固定 ID 映射；HTTP 测试用户使用真实 bcrypt 哈希（统一测试口令，预生成常量或 tests devDependencies 的 `bcryptjs` 生成）而非 `_ddl_fixture_test.py` 的占位 hash；`cleanup()` 按 FK 逆序 + 重置 `AUTO_INCREMENT`。
- **并发**：TC-UC12-12 ⑤ 需要独立 HTTP 进程/连接池并发两个同 key 请求，断言恰一个 `replayed:false`；单独运行、带超时，失败不得自动重试掩盖竞态。
- **lint/依赖规则**：ESLint flat config 覆盖 `tests/` 与 `server/`（只读执行，不改业务文件）；`dependency-cruiser` 按 §3.4 表 3-3 与 ADR-02/05/06 配置：DAG `kernel/domain ← guide ← task ← annotation ← adjudication ← export`、`teaching` 仅 `guide/domain/annotation` 只读端口、禁止 `adjudication` 直接 import `annotation/repo` 或写 `unique_*/relations/propositions` SQL、`api` 层 0 条 SQL、仅 WorkflowPort 写 `tasks/task_documents` 状态列。P1 仅对既有 `server/routes` 出报告（warning），P2 模块目录建立后转 error。
- 覆盖率不设硬阈值作为门禁；以“26 条 TC 全部执行且无 skip + 依赖规则 0 违规 + lint 0 error”为质量门。

## 4. 分期计划与验收标志（对齐 §8.1 表 8-1）

| 阶段 | qa-verify 交付 | 阶段验收标志 |
|---|---|---|
| **P1 数据模型与基础设施** | `tests/package.json`、测试库引导脚本（28 表）、`tests/db/constraints.test.js`（22 正向 + N1～N13）、`/health` 冒烟、ESLint 与 dependency-cruiser 基线配置、CI 工作流骨架 | 在独立测试库上 `npm test` 全绿；N1～N13 errno 与 `round6_ddl_execution.md` 一致；CI 可一键跑通；确认测试未触碰 `argument_annotator`；lint/depcruise 能出报告 |
| **P2 状态机与服务层** | L1 单测验收（kernel-domain 落位 `tests/unit/`）、`tests/integration/workflow.test.js`（E01–E15 合法迁移与非法 409）、旧接口 410 契约测试 | L1 单测全绿；15 个 DocEvent 正/负向覆盖；任务 9 态投影与文书 11 态断言通过；旧 `POST /tasks/:id/adjudicate` 等返回 410 且 `data.replacementEndpoints` 存在（旧 annotations 路径 410 的 bizCode 未注册，记 GAPS） |
| **P3 裁定硬校验/权限/快照/导出** | `tests/e2e/uc12/TC-UC12-01…17.test.js`、`TC-UC11-10.test.js`、`TC-UC14-12/13.test.js`；权限/审计/幂等/并发/修订重绑专项；`tests/contract/` 检查 `/exports` 静态不可访问、SQL 与依赖规则 | 26 条 TC 全部执行通过（0 skip）；每条均有 HTTP+DB 断言；权限 403、审计 9 类事件、幂等重放/异 hash、BR-82 重绑、导出一致性通过；dependency-cruiser 0 违规、api 0 SQL；`finalVersion.js` 移除后无引用 |
| **P4 教学与前端收尾** | `tests/e2e/teaching/`（UC-16～18 关键判据：机器只出差异不判对错、跨班隔离、双轨复评、生产/教学表隔离）、`tests/frontend/charIndex.test.js`、构建产物冒烟 | 教学数据不进入生产表；student/teacher 越权 403 且有 `ACCESS_DENIED` 审计；前端 `charIndex` 单测通过；`npm run build` 产物可访问；补齐 `tests/GAPS.md` 最终状态 |

## 5. 交付物清单与文件组织

```text
tests/
├─ package.json                 # 测试专用依赖与 npm scripts（test / test:db / test:e2e / lint / depcruise）
├─ README.md                    # 运行前提、环境变量、库隔离说明
├─ GAPS.md                      # 覆盖缺口清单（接口/表/规则未落地项，逐阶段更新）
├─ config/env.js                # 读取 TEST_DB_* / TEST_BASE_URL，库名安全校验
├─ helpers/db.js                # 连接池、bootstrapSchema、truncateBusinessTables
├─ db/bootstrap.js              # 建独立测试库 + 校验版本/库名 + 执行 28 表 DDL
├─ db/ddl-source.js             # 读取 schema_v2.sql / _ddl_check.sql 并替换库名
├─ helpers/http.js              # supertest 或子进程+fetch 的统一请求封装、登录取 token
├─ helpers/assert.js            # 信封断言、DB 行断言、审计增量断言、幂等行断言
├─ fixtures/baseline-A.js       # 表 7-0 基线 A/A′/B/C 构造与清理（一对函数）
├─ fixtures/baseline-Aprime.js
├─ fixtures/baseline-B.js
├─ fixtures/baseline-C.js
├─ fixtures/ids.js              # 固定 ID 与期望值常量（表 7-0）
├─ fixtures/users.js            # #8/#11/#12/#21/#31/#99 测试账号（bcrypt 真实 hash）
├─ db/constraints.test.js       # 22 正向 + N1～N13 约束边界（断言 errno）
├─ unit/domain/*.test.js        # proposition / mapping / relation / diagram / granularity（kernel-domain 落位）
├─ unit/kernel/*.test.js        # errors 映射、幂等键/事务/权限/审计/快照（kernel-domain 落位）
├─ integration/{workflow,permission,idempotency,audit}.test.js  # E01–E15 + 状态投影 + 权限/独立性 + 幂等 + 审计
├─ contract/legacy-410.test.js  # 旧路由 410、替代端点
├─ contract/http-probe.test.js  # /health 冒烟、静态 /exports 下线（P3）
├─ e2e/uc12/TC-UC12-01.test.js … TC-UC12-17.test.js
├─ e2e/uc11/TC-UC11-10.test.js
├─ e2e/uc14/TC-UC14-12.test.js、TC-UC14-13.test.js
├─ e2e/teaching/                # P4
└─ frontend/charIndex.test.js   # P4
eslint.config.js                # 根级（仅质量配置，不改源码）
.dependency-cruiser.cjs         # 根级依赖规则
.github/workflows/ci.yml        # CI：安装依赖 → 建测试库 → test → lint → depcruise
```

命名规则：测试文件与 `test()`/`describe()` 名称必须包含 TC 原编号（如 `TC-UC12-04a`、`TC-UC14-13`），一 TC 一文件或一 describe 块；子例（04a/b/c、05a/b、07a/b、10a/b、14a/b）独立成条、不合并；参数化子例 `TC-UC12-17` 用子测试名 `TC-UC12-17/a` … `/g` 并在汇总中逐项列出。

## 6. 现状下可立即编写 vs 需等实现（缺口清单）

**现在就能写并能跑**
- 测试库引导 + 28 表 DDL 建表校验（依赖 `_gen/_ddl_check.sql` 或 db-migration 交付的 `database/schema_v2.sql`）。
- 约束/边界测试（`_ddl_fixture_test.py` 迁移为 `node:test`，含 22 正向 + N1～N13；注意 N8 的 J/M 并存由应用层处理、N13 清零路径）。
- 基线夹具 A/A′/B/C 的构造与清理脚本（纯 SQL，可先与 `_ddl_fixture_test.py` 行数据对齐）。
- ESLint / dependency-cruiser / CI 工作流骨架（depcruise 对现状仅报告，不卡门禁）。
- `/health` 与旧路由 404 形状探测（仅确认服务可启动；信封断言待目标内核落地）。

**需等实现落地才能写/跑（记入 `tests/GAPS.md`）**
1. `server/app.js` 需导出可注入的 `app`（或 `createApp()`）且不在 import 时 listen；否则 L3 只能子进程 + `fetch`，建议由 backend/kernel 在 P2 提供。
2. 目标 28 表 DDL 落入 `database/schema_v2.sql`（当前仅 `_gen/_ddl_check.sql`，库名 `laas_check` 需可参数化）。
3. 统一信封 `{code,bizCode,message,data,traceId}` 与错误码映射（`kernel/http/errors`）；当前 `response.js` 无 `bizCode`。
4. `server/modules/*/{api,service,repo,domain}` 目录与 `kernel/*`、`domain/*` 模块落地后，L1/L2 单测与 depcruise 门禁才可启用。
5. 表 7-1 涉及的全部接口：`relation-adjudication/workspace|draft|submit|proposition-revisions|diagram|expert-referrals`、`proposition-adjudication/*`、`proposition-versions/*`、`relation-versions/*`、`/tasks/:taskId/exports`、`/exports/:exportId/download`、`/tasks/:taskId/documents/:documentId/result`、`/admin/users/:id/can-export` 等。
6. P2 的旧接口 410 处置、P3 的 `/exports` 静态目录移除与 `utils/finalVersion.js` 删除（对齐表 8-1）。
7. 9 类审计事件的写入点（现仅 3 处）与幂等表/只读快照机制。
8. `teaching_*`（P4）与前端 `api/domain/charIndex/views/components` 拆分、Vite 构建。
9. 原权威口径待确认项（见 §7 的 K1–K3）已在现行设计文档基本闭环：审计 result 映射（6-1 伪代码已按 I-10 修正）、`ValidationIssue` 字段、`AdjudicationItemInput.action` 含 `EXPERT_RESOLVED`；残留仅 §7.1 S2/S12 文案、TC-16 `issues` 键与未定义的 `PropositionAdjudicationResultVO` 字段（K1/K2/K12）。

## 7. 风险、假设与待确认

| # | 类型 | 内容 | 影响 / 建议 |
|---|---|---|---|
| K1 | 已核对（原口径冲突，基本闭环） | round7 N1 所指“代码 6-1 catch 对 422 写 `DENIED`、403 预检不写审计”已在现行 final_doc_text.txt 修正：代码 6-1（527、587-593 行）对 401/403→`ACCESS_DENIED/DENIED`、422/500→`RELATION_ADJUDICATION/FAILED`、409 `CONFLICT_PENDING_ITEMS`→`REJECTED`、其余 409→`DENIED`，与 I-10（434 行）/§6.8.2（606 行）一致。残留：§7.1 S2（644 行）未提 403 写审计、S12（654 行）仍写“其余拒绝 → DENIED” | 断言以 I-10 + 代码 6-1 + 表 7-1 为准：TC-04a/04b/04c/11/16/17→`RELATION_ADJUDICATION/FAILED`；07a/07b/08→`ACCESS_DENIED/DENIED`；06、09 首次、10b②、13②→`REJECTED`；01、10a、14a、14b、15②→`DENIED`。请 backend/kernel 按 6-1 实现，主 Agent 可将 S2/S12 文案与 6-1 对齐 |
| K2 | 已核对（基本闭环） | round7 N3 所指已修：表 6-4b（470 行）`ValidationIssue` 含 `itemKey/field/minLength/actualLength`；表 6-8（507 行）bizCode 总表已注册 `VALIDATION_TARGET_UNKNOWN`（422）。残留：TC-16（689 行）`data.issues[{itemKey, action:'AUTO_PASS', reason:'must be empty'}]` 的 `action/reason` 键不在 `ValidationIssue` 字段表内 | TC-11/17 按 `ValidationIssue` 精确断言；TC-16 以 `422 VALIDATION_ACTION_NOT_ALLOWED` + `issues[0].itemKey` 为主判据，`action/reason` 是否落 issue 待实现确认，记 GAPS 不放宽主判据 |
| K3 | 已核对（已闭环） | round7 N3 所指已修：表 6-4b `AdjudicationItemInput.action` 已含 `EXPERT_RESOLVED`（464 行），与 DDL 枚举（909 行）及 TC-UC12-10b ⑤（682 行）一致 | TC-10b ⑤ 可按含 `EXPERT_RESOLVED` 项执行；无待确认 |
| K4 | 歧义（已消解） | 现行设计 TC-UC11-10（691 行）已定死 `baseVersion:1` 且“草稿规则同 UC-12：首次保存草稿 baseVersion:0，提交要求已有草稿”；剩余为多步状态推进：TC-UC12-09/10b、TC-UC12-15/UC14-12 承接 TC-UC12-03 终态 | 多步用例写显式前置步骤（TC-UC11-10 先 PUT draft baseVersion:0，再 POST submit baseVersion:1）；测试用独立种子重建 TC-UC12-03 终态，不跨用例共享状态 |
| K5 | 环境假设 | 需可用的独立 MySQL 8.0.16+ 测试实例。实查本机：3306 由 `MySQL267` 服务（mysqld 26.7.0）监听，root 无密码直连被拒（凭据未验证）；8.4.9 已安装（`C:/Program Files/MySQL/MySQL Server 8.4`）但 3399 未监听；`_ddl_fixture_test.py` 曾用 `127.0.0.1:3399` 的 8.4.9 且 `mysql.exe` 路径硬编码 | 请用户/主 Agent 提供可用实例凭据（默认在本机 3306 实例新建独立库 `laas_test`）；优先 8.4.9 以与实跑记录一致，门槛 ≥8.0.16；CI 用 service 容器；不可用则暂停 T2 并记 GAPS；凭据仅走环境变量/Secrets，不提交 |
| K6 | 依赖 | `server/package.json` 无测试依赖；测试侧拟新增 `tests/package.json` 并安装 `supertest`/`mysql2`/`bcryptjs`/`eslint`/`dependency-cruiser`（需 npm 网络） | 若离线，改用 Node 内置 `node:test` + `http` 探活、夹具口令哈希用预生成常量、以本地 node_modules 为准；请确认可联网安装 |
| K7 | 依赖 | L4/L5 依赖 backend/frontend 的模块拆分与 `app` 可导出、P4 页面结构 | 当前不阻塞 P1；P2 进度需与 backend-modules/kernel-domain 的 `app.js` 导出、模块目录约定对齐（端口/目录名以设计文档 §3.2、表 3-3 为准） |
| K8 | 已核对（命名一致） | 现行 final_doc_text.txt 已统一：表 5-3/6-3 均为 `DocumentService.importDocument`/`correctReason`（326/449 行）；`AnnotationService.saveRelationDraft` 已注册表 6-3（448 行）；`DiagramLayoutRepo` 仅归 annotation（486 行） | 测试只通过 HTTP 路径断言 TC，不直接依赖服务内部名；单测 import 以现行 6-3 注册名为准 |
| K9 | 并发测试稳定性 | TC-UC12-12 ⑤ 双并发同 key 请求依赖 `lockTaskDocument` 行锁 + 唯一索引 | 单测进程串行、并发子例单起；断言“恰一个 `replayed:false`、另一个 `replayed:true`、总行数 1”，不自动重试 |
| K10 | 环境/版本 | 目标 MySQL 8.0.16+（CHECK 与 STORED 生成列自 8.0.16 起强制生效；实跑仅 8.4.9，8.0.16+ 为向下兼容推断） | 若测试实例低于 8.0.16，CHECK 不生效会导致 N6/N7/N10 等负例误过；引导脚本启动时校验版本并中止；不把“8.0.16 实测”写进结论 |
| K11 | CI 平台 | 仓库当前无 `.github/`、无 remote 信息 | 默认产 GitHub Actions 工作流；若课程交付要求本地脚本即可，保留 `tests/package.json` 的 `test`/`lint`/`depcruise` 命令为唯一入口，CI 仅作壳 |
| K12 | 设计小口（已核对） | TC-UC11-10（691 行）断言 `PropositionAdjudicationResultVO{uniquePropositionSetId, mappingPendingCount, docStatus}`，但表 6-4b 未列该 DTO 字段；4 个 `GONE_*` 未覆盖旧 annotations 路径 410 的 bizCode（backend spec 亦记为待确认） | TC-UC11-10 以表 7-1 给定字段断言，不依赖未定义字段；旧 annotations 410 只断言 HTTP 410，bizCode 记 GAPS 待 backend 确认 |

## 8. 明确不做的事

- 不修改 `server/`、`frontend/`、`database/`、`docs/`、`prototype/`（含 `server/package.json`）；不改业务逻辑、不替实现方补接口。
- 不运行或连接生产库/开发库 `argument_annotator`；不执行 `database/reset.sql`；不在测试中写 `DROP DATABASE argument_annotator`。
- 不放宽或改写 TC 预期判据；不把失败/未实现用例标 `skip`/`todo` 计入通过；不吞并发/幂等测试失败。
- 不在验收层用 mock 替代真实 HTTP+DB；mock 仅允许出现在 L1 纯函数单测（如布局/时钟注入）。
- 不自造 TC/BR/RID/表/字段编号；引用以设计文档第 7 章、附录 B 与用例追溯矩阵为准。
- 本轮不写任何测试代码、不执行 git、不提交。
- 不负责性能压测（如 200 并发会话的基准，SRS 决策记录列为待甲方确认）、安全渗透、浏览器兼容性矩阵与视觉验收。
