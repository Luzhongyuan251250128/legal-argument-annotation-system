# qa-verify 工作 spec（测试与质量保障）

> 修订记录（2027-01-01，**P4 最终复核（GAP-027/028/029 修复后）**；team-lead 授权 qa-verify 仅修订本角色 spec/plan）：backend-modules 修复 GAP-027（`RELATION_NESTING` 可达）/GAP-028（缺 classId → 422）/GAP-029（详情 `mySubmissions[].latestReview` 回显），qa 只更新测试断言与文档（未改业务代码、未放宽）：`TC-UC16-03/3` 断言完整 issue `{bizCode,field:'classId',detail:'缺少必填字段 classId'}`；`TC-UC17-04/1` 改为 **7 类 diff 全部可达**（#12 产出 1 条 `RELATION_NESTING`、`summary.relation {3,3,2,0,0}`、`DISTINCT diff_type`=7 类、DB 1 行两侧对象 id 非空）；`TC-UC17-08/3` 通过。**最终全量门禁（严格串行）全绿**：`db:bootstrap` exit 0（`tables=27/27`）、`test:unit` **150**、`test:db` **48**、`test:integration` **44**、`test:contract` **53**、`test:e2e` **88 tests / 88 pass / 0 fail / 0 skip（exit 0）**、`test:frontend` **6**、`lint` 0 error/31 warnings、`depcruise` 0/0/1（92 modules/146 deps）、`frontend ci` exit 0、`frontend test` 174 pass/2 todo/0 fail、`frontend check` 59 文件 0 失败、`frontend build` exit 0；收尾 `db:bootstrap` 确认 27/27。**GAPS 最终**：GAP-001～029 全部 CLOSED（GAP-027/028/029 本轮关闭；GAP-010 已于 P4 收尾关闭）；仍开放的非缺口项：浏览器真机手测未执行/待补（`manual-checklist.md`）、`frontend test` 2 todo、CI 远端未触发。只改本角色 spec/plan 与 `tests/**`，不执行 git。
> 修订记录（2027-01-01，**P4 收尾**；team-lead 授权 qa-verify 仅修订本角色 spec/plan）：按 P4 实际交付与最终全量门禁回写。要点：①**P4 交付**：`tests/db/teaching-fixtures.js`（教学 loader：bootstrap → `teaching_schema.sql`（token 替换）→ `00_seed_base.sql` → 可选生产夹具 → `teaching_demo.sql`；`cleanupTeaching()` 回 27 表）；`tests/db/teaching-ddl.test.js` **7 项**（15 张 teaching 表/总 42/附录 B 27、零跨表 FK（内部 22 FK/13 表）、幂等、可选缓存 28+15=43、`teaching_demo.sql` 纯数据/固定 id/跨班布局/只写教学表）；`tests/helpers/teaching.js` + `tests/e2e/teaching/` **15 文件 / 46 项**（TC-UC16-03/04/05/06/07、TC-UC17-01/02/04/07/08、TC-UC18-01/02/03/04、teaching-boundary）；`tests/frontend/charIndex.test.mjs` **6 项**（ESM，FE↔BE 共享向量逐项一致 + legacy-docs 旧文书 11 命题 0 漂移）；`tests/acceptance/manual-checklist.md` + `evidence-P1..P4.md`（DOC-Q5 字段；浏览器手测**未执行**如实标注）；`legacy-410` #14 增补 **404** 精确断言、`http-probe` 增补静态托管 2 项（dist 优先/回退 + `GET /` 200 html）；②**最终全量门禁（2027-01-01，严格串行）**：`db:bootstrap` exit 0（`tables=27/27`）、`test:unit` **150**、`test:db` **48**、`test:integration` **44**、`test:contract` **53**、`test:e2e` **88 tests / 86 pass / 2 fail / 0 skip**（P3 26 文件 42 项全 pass；教学 46 项中 44 pass，失败 2 项为 backend 缺陷 GAP-028/GAP-029）、`test:frontend` **6**、`lint` 0 error/**31** warnings、`depcruise` 0 error/0 warning/1 info（92 modules/146 deps）、`frontend ci` exit 0 / `test` **174 pass / 2 todo** / `check` **59 文件 0 失败** / `build` exit 0（`dist/index.html` + `assets/index-CYxVQSby.js`）；③**缺口**：新增 **GAP-027**（`RELATION_NESTING` 不可达，可达 6/7 类 diff，OPEN）、**GAP-028**（缺 classId 必填校验失效 → 404 非 422，OPEN/BLOCKED-BACKEND）、**GAP-029**（学生详情 `mySubmissions[].latestReview` 恒 null，OPEN/BLOCKED-BACKEND）；**GAP-010 CLOSED**（P4 独占 + 串行 0 次 1049 + CI 单 job）；GAP-001～009/011～026 均 CLOSED；④未执行/待补：浏览器真机手测（`frontend-dev.md` §6 全部，见 `manual-checklist.md`）、`frontend test` 2 个 todo、CI 远端未触发；⑤只改本角色 spec/plan 与 `tests/**`，不改业务代码，不执行 git。
> 修订记录（2026-12-31，**P3 最终复核**；team-lead 授权 qa-verify 仅修订本角色 spec/plan）：backend 完成 GAP-024/025 修复后补回归并复跑全部门禁，**GAP-024、GAP-025 关闭（K15 关闭）**。要点：①**GAP-024（E06）**：`PROP_ADJ_SUSPENDED` 纳入命题可编辑态（挂起态保存草稿不触发 E02、不改挂起态），`finalizePropositionVersion` 在挂起态 apply `PROPOSITION_FINALIZE_RELOCKED`，裁定人续存草稿允许 `SUSPENDED→DRAFT`；新增回归 `tests/integration/workflow.test.js`「E06 重锁」（E05 → 挂起态保存草稿（态不变/无审计）→ finalize 回 `PENDING_PROPOSITION_ADJUDICATION` → 同 key 重放 `replayed:true` / 新 key 409 → 续存 `SUSPENDED→DRAFT`（E04）→ 提交（E07）`RELATION_ANNOTATING`），**15/15 DocEvent 全部经端点可达**；②**GAP-025**：`commitUniqueRelationSet` 按跨修订稳定的 `propCode` 回退映射候选端点；新增回归 `tests/e2e/uc12/TC-UC12-13.test.js` ⑤（修订 → `RESOLVE_RELABEL` 清零 → **不带 `valueJson.relation` 的 ADOPT-only 提交** → 200 `relationCount:3`/`ADJUDICATED`，7 端点落新集 `#4`、`baseline_prop_set_id=4`、含嵌套）；③**P3 最终数字（全串行复跑）**：`db:bootstrap` exit 0（`tables=27/27`）、`test:unit` 146 pass、`test:db` 41 pass、`test:integration` **44 pass**（workflow 19）、`test:contract` 51 pass、`test:e2e` **42 pass（26 个 TC 文件，0 skip）**、`lint` 0 error / **33 warnings**、`depcruise` 0 error/0 warning/1 info（91 modules/143 deps）、`frontend test` 148 pass/2 todo、`frontend run check` 55 文件 0 失败；④**仍开放**：GAP-010（并发测试库）、GAP-016②/GAP-018（docs 文案）、CI 远端未触发、P4（T11/T12）；⑤只改本角色 spec/plan 与 `tests/**`，不改业务代码，不执行 git。
> 修订记录（2026-12-31，**P3 收尾回写**；team-lead 授权 qa-verify 仅修订本角色 spec/plan）：按 P3 实交付与全量实跑回写，关闭 GAP-003/004/008/009/014/015/017/026，新增 GAP-024/025。要点：①**P3 夹具自包含**——`database/fixtures/c_tc_uc12_{final,revision,role_cycle,empty_relations}.sql` 已交付（db `database/README.md` §11.2），`tests/db/fixtures.js` 改为「`00_seed_base.sql` + 单个变体、**不叠加基线**」（`setupVariant()`/`setup(baseline,{variant})`，未知变体名抛 `ConfigError`）；`TC-UC12-15` 恢复 `#701/#901/#711` 精确 id，`TC-UC12-02/03/13` 增补 `c_tc_uc12_*` 终态断言；②**`#7 POST /tasks/:id/adjudicate` P3 已随 T12 删除路由 → 一律 404 `NOT_FOUND_TASK`**（10 条替代端点仍留档于 `server/routes/legacy410.js` 冻结清单，契约测试静态核对）；**#10–#13 P3 批**：启用（六批）→ 410 + 精确 `bizCode` + `replacementEndpoints`；未启用（仅 P2 四批）→ **404 而非 410**（旧实现已清理）；`server/.env.example` 改 **P3 六批**（不含 `teaching`）；③**`/health` 与保留路由统一信封**（GAP-004 CLOSED；含 `/labels`、`/admin/users`、`/auth/login`、未登录 401）；`/exports/*` 静态目录已下线（无 token 401、带 token kernel 404）；非管理员 `/admin/*` 403 `FORBIDDEN_NOT_GUIDE_ADMIN`；④**TC-16/17g 扩展字段口径确认**（GAP-003 CLOSED）：`TC-UC12-16` 断言 `{field:'reason', action:'AUTO_PASS', reason:'must be empty'}`；`TC-UC12-17/g` 断言 `{field:'action', action:'RESOLVE_RELABEL'}` 且**无 `reason` 固定键**（该形状只在命题裁定阶段成立，故 g 以「基线 A + 参数化 SQL 置定版态 → PUT 命题草稿 → POST 命题提交」执行）；⑤**`TC-UC12-13`** 在基线 B 的 ① 为 `affectedRelationIds:[301,303]`/`PENDING_RELABEL:2`（表 7-1 示例 `#311` 属 `c_tc_uc12_revision.sql` 夹具终态），夹具终态另用例断言；④ 需以 `valueJson.relation` 显式重绑（GAP-025 观察项）；⑥**P3 全量实跑（2026-12-31 收尾，本机 MySQL `26.7.0`，全串行）**：`db:bootstrap` exit 0（`tables=27/27`）、`test:unit` 146 pass、`test:db` **41 pass**、`test:integration` **43 pass**、`test:contract` **51 pass**、`test:e2e` **41 pass（26 个 TC 文件，0 skip）**、`lint` 0 error/32 warnings、`depcruise` 0 error/0 warning/1 info（91 modules/143 deps）、`frontend test` 148 pass/2 todo、`frontend run check` 55 文件 0 失败；⑦**仍未关闭**：GAP-024（E06 经 HTTP 不可达，见 §7 K15）、GAP-025（修订后 ADOPT-only 候选解析）、GAP-010（并发测试库）、GAP-016②/GAP-018（docs 文案）、CI 远端未触发、P4（T11/T12）；⑧只改本文件与 PLAN 及 `tests/**`，不改业务代码，不执行 git。
> 修订记录（2026-12-31，P2 收尾回写；team-lead 授权 qa-verify 仅修订本角色 spec/plan）：按 lead 对 GAP-016/017/018/019/020/023 的裁决与 P2 实跑结果回写本文件三处口径、同步 `tests/GAPS.md`。要点：①**TC-UC12-07b 子例 1 改按 BE-Q4 4.1/KD-Q1**——`#31`（有 adjudicator 角色但非本文书成员）→ `403 FORBIDDEN_NOT_MEMBER`（`data{reason:'NOT_MEMBER', conflictRole:null}`）；子例 2（`#12` 本文书 ANNOTATOR 成员、无裁定角色）仍 `403 FORBIDDEN_NOT_ADJUDICATOR`（§2.3 行与 §2.5-B 已改）；②**TC-UC12-08 口径维持设计表 7-1**（lead 裁决改实现）：`TaskAccessPort.check` 优先级为 `NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR`，`#31`（c_base 成员行 `ANNOTATOR` + 角色含 adjudicator）→ `403 FORBIDDEN_INDEPENDENCE`（`data{reason:'INDEPENDENCE', conflictRole:'ANNOTATOR'}`），实跑通过；③**TC-UC12-14b 审计口径改按 QA-Q2 5/设计表 7-1**——该行写的是 relation-adjudication 路（业务审计端点），失败写 `RELATION_ADJUDICATION` + `result:'DENIED'`（不断 action），**修订前「同 14a：标注类无业务审计新增」作废**（14a 仍为标注类零审计增量）；④**`CONFLICT_STATE_NOT_RELATION_ADJUDICATING` 为唯一口径**（60 码表已注册；`CONFLICT_STATE_NOT_RELATION_ANNOTATING` 未注册、废弃，表 7-1/backend spec §3.2 文案待 docs 同步，GAP-018）；⑤**`POST /guides` 冻结为 `parsed.versionNo` 必填**（`parsed` 至少含 `versionNo`；缺失 → 422 `VALIDATION_REQUIRED_FIELD_MISSING` + `issues[0].field='parsed.versionNo'`，GAP-020）；⑥**E01 失败不写业务审计**（`POST /tasks/:taskId/submit` 仅 401/403 写 `ACCESS_DENIED`，GAP-019）；⑦**ADOPT/AUTO_PASS 不带 `valueJson.relation` 由 `adoptedVersionId`/候选解析终态关系**（GAP-023）；⑧**P2 实跑（2026-12-31 收尾，本机 MySQL `26.7.0`、测试库 `argument_annotator_v2_test`，全串行）**：`db:bootstrap` exit 0（`tables=27/27`）、`test:unit` 146 pass、`test:db` 35 pass、`test:integration` **38/38 pass**、`test:e2e` **11/11 pass**（P2 范围 7 个 TC 文件）、`test:contract` **38/38 pass**、`lint` 0 error/98 warnings、`depcruise` 0 error/0 warning/1 info（94 modules/158 deps）、`frontend test` 119 pass/2 todo、`frontend run check` 45 文件 0 失败；**P3 全量 26 条 TC、UC-11/UC-14 E2E、P3 批次与 DocEvent E04–E09/E13/E15 仍未落地（GAP-009/014/015）**；⑨只改本文件与 PLAN，不改其他角色文档与业务代码，不执行 git。
> 修订记录（2026-12-31，P1 落地回写；team-lead 授权 qa-verify 仅修订本角色 spec/plan）：按 P1 实际交付与已裁决口径回写，关闭 GAP-011/GAP-012/GAP-002。要点：①**R-DB-01 已裁**——`propositions #1001` 固定 **`[4,13)`**（`slice(4,13)==='，被告应当支付欠款'`），`[4,12)`（8 码元）废弃（本文件 2026-12-28 记录中的 `[4,12)` 表述以此为准）；`documents #1` `text_length_utf16=33`、`documents #2` 16 码元、`#1002 [5,15)`；②**约束边界测试按 db 交付为 55 例**（正向夹具 8 + N1–N13 16 + ①–⑫ 23 + `REF-*` 4 + `JSON-0..JSON-3` 4），errno 集合 `{0,1048,1062,1265,1364,1452,3819,1142}`，`legacy-docs.sample.json` 已交付（其 `documentId` 9001–9003 与 DB 夹具 id 不通用）；③**套件脚本实际写法**：`"<dir>/**/*.test.js"` 引号 glob + `--test-concurrency=1`（`node --test <目录>` 在 Node 24/Windows 报 `Cannot find module`），每个套件前置 `scripts/require-tests.js` 空套件守卫（0 文件 → 非 0 退出，不假绿），`lint`/`depcruise` 先 `cd ..` 置于仓库根；④**P1 实跑**（2026-12-31，本机 MySQL `26.7.0` / CI `mysql:8.4`）：`db:bootstrap` 27 表 + 种子、`test:unit` 12 文件 146 pass、`test:db` 35 项、`test:contract` 7 项、lint 0 error/134 warnings 基线、depcruise 0 error/0 warning/1 info、`frontend test` 81 pass 与 `run check` 0 失败；`test:integration`/`test:e2e` **未启用**（0 文件，GAP-009，不计通过）；L1 12 文件已齐（GAP-012 关闭）、第 60 码已入 kernel（GAP-002 关闭）；⑤本文件与 PLAN 只改 qa 角色文档，不改其他角色文档、不改业务代码、不执行 git。
> 修订记录（2026-12-28，补充）：db-migration 已在其 `docs/specs/db-migration.md §6.3` / `docs/plans/db-migration.md T5` 落定夹具修正——`00_seed_base.sql` 固定补 user #31（roles `['annotator','adjudicator']`、can_export=0、口令 `test123456`；A/A′/B 无成员行，`c_base.sql` 写 #31 `member_role='ANNOTATOR'`）与 `documents #1` 的 `text_length_utf16=33`（原答复 27 为笔误；此处原写“`propositions #1001 [4,12)` slice 不变”，已由 2026-12-31 R-DB-01 裁决覆盖为 `[4,13)`）；本 spec 同步关闭 K13/GAP-006 并更新夹具说明与 TC-07b/08；K14/GAP-008（`documents/500` 示例路径）仍待确认。
> 修订记录（2026-12-28，本轮）：按已裁决口径（B1–B5、K1–K12）与跨智能体答复（`docs/decisions/answers/{backend-modules,kernel-domain,db-migration,frontend-dev,qa-verify,docs-acceptance}.md`）更新并复核：测试库统一 `argument_annotator_v2_test`；DDL 源 `database/schema_v2.sql`（默认 27 表、P4 可选缓存 28 表）；夹具与约束脚本唯一归属 `database/fixtures/`（含 `run_constraint_tests.py`），取消 `tests/fixtures/baseline-*.js` 复制方案；`tests/db/` 只做门禁/适配与测试库生命周期；补 `tests/package.json` 脚本与 kernel 12 个 L1 文件落位；落实 `createApp`/`module.exports` 契约、统一信封、审计 10 事件映射、410 分批、`PropositionAdjudicationResultVO`/TC-16 形状、账号级权限；前端 L5 落 `tests/frontend/charIndex.test.mjs`、CI 独立 `frontend` job、手测路径以 `docs/specs/frontend-dev.md §6` 为准；补 `tests/GAPS.md` 与 docs 证据接口。复核修正：表数 27/28、事件数（9 类业务 + `ACCESS_DENIED`）、TC-14a/14b 无业务审计、TC-16/17g 形状、`tests/helpers` 与夹具职责、user #31 夹具缺口、TC-14a 路径 `documents/500` 与夹具 `documents #1` 不一致。只改本文件与 PLAN，未写测试代码、未执行 git。
> 修订记录（前次，2026-12-28）：按现行设计文档（final_doc_text.txt 1001 行）更新 round7 N1–N3 复核状态与残留；修正 DDL 落点（`database/schema_v2.sql`）、L1 单测归属、`/exports` 下线阶段、MySQL 实例事实与若干条引用。
> 角色：项目级智能体 `qa-verify`；约束来源：`.codebuddy/agents/qa-verify.md`；日期：2026-12-28（2026-12-31 按 P1 落地回写）。
> 本轮范围（2026-12-31）：仅修订本角色 `docs/specs/qa-verify.md`、`docs/plans/qa-verify.md`（team-lead 授权，对齐 P1 实际落地）；不修改业务源码、`database/`、`frontend/`、其他角色文档，不执行 git。

## 1. 角色与职责边界

**负责（唯一写入范围）**
- `tests/`：`tests/package.json`、`tests/README.md`、`tests/GAPS.md`、`tests/config/`、`tests/helpers/`、`tests/db/`（`bootstrap.js`、`ddl-source.js`、`ddl.test.js`、`constraints.test.js`、`fixtures.js`）、`tests/fixtures/ids.js`（仅期望常量）、`tests/integration/`、`tests/contract/`、`tests/e2e/`、`tests/frontend/`、`tests/acceptance/`，以及 `tests/unit/{domain,kernel}/` 目录骨架（仅 `.gitkeep`）。
- L1 单测文件（12 个，见 §5）由 kernel-domain 唯一落位；qa 负责统一运行、报告失败与在其确认后补缺（新增文件，不改其文件与断言）。
- 质量配置：根级 `eslint.config.js`、`.dependency-cruiser.cjs`、`.github/workflows/ci.yml`（已确认 GitHub Actions）。
- 运行测试/静态检查，输出最小失败证据：命令、关键输出、失败断言、文件:行、预期口径；每阶段向 docs 提供证据包（见 §6.2）。

**不负责（只报告，不修改）**
- `server/`、`frontend/`、`database/`、`docs/` 的任何文件。`database/fixtures/**`（含 `run_constraint_tests.py`）归 db-migration 唯一所有；`frontend/package.json`、`frontend/tests/**`、`frontend/scripts/check.mjs` 归 frontend-dev；qa 不改不复制。
- 不擅自放宽断言、不改预期以迁就实现；不把 `skip`/`todo`/未导入/未运行当通过；mock 走查不作验收证据。
- 本轮不写测试代码、不执行 git。

## 2. 测试对象与依据

### 2.1 权威依据

| 材料 | 用途 |
|---|---|
| `设计文档/_debate/final_doc_text.txt` §6.1（信封/错误码/幂等/校验次序）、§6.3–6.4（表 6-2～6-4b）、§6.5、§6.6、§6.8（权限/审计/幂等/字符索引）、§7.1 S1–S12、§7.3 表 7-0/7-1、§7.4 表 7-2、§7.5、§8.1 表 8-1、附录 B/C | 接口与 DB 断言的设计口径 |
| `docs/decisions/answers/{backend-modules,kernel-domain,db-migration,frontend-dev,qa-verify,docs-acceptance}.md`（2026-12-28） | 已裁决/冻结口径与跨角色约定的直接引用源（与设计冲突处以已裁决口径为准并记 GAPS/交 docs 登记） |
| `database/schema_v2.sql`（默认 27 表；P4 追加 `database/schema_v2_optional_cache.sql` → 28 表）、`database/fixtures/*.sql`、`database/fixtures/run_constraint_tests.py`、`database/README.md`（db 交付） | 目标 DDL/种子/夹具/约束边界测试的唯一真源；`_gen/_ddl_check.sql`、`_ddl_fixture_test.py` 仅为底稿/历史，运行与测试均不读取 |
| `设计文档/_debate/round6_ddl_execution.md` | 8.4.9 实跑记录（22 正向 + N1～N13 现状基线，仅作历史对照；当前以 db 交付的 55 例为准，见 §3 L0 行） |
| `docs/specs/frontend-dev.md §6` | 手测路径唯一来源（引用写法按 DOC-Q2） |
| `用例/06_追溯矩阵.md`（§7.1 模块/测试前缀、回填规则）、`用例/05_需求冲突与默认口径.md`、`用例/00_编写规范与术语约定.md`、`需求/00_SRS决策记录.md` | TC 编号、口径与范围外事项 |

### 2.2 现状事实（影响测试设计；**2026-12-31 P1 收尾实况已更新，原 2026-12-28 描述见括号内**）

- ~~仓库暂无测试、lint、CI 配置~~ → **P1 已交付**：`tests/`（骨架/门禁/loader/规则自检）、根级 `eslint.config.js`、`.dependency-cruiser.cjs`、`.github/workflows/ci.yml`；`server/package.json` 仍仅 `start`/`dev`（不改业务文件）；`server/app.js` 当前仍在 require 时直接 `app.listen`、未导出 `app`（`createApp`/导出契约已由 B5 冻结，P2 落地）。
- `server/utils/response.js` 当前信封仅 `{code,message,data}`，无 `bizCode/traceId`；新内核 `kernel/http` 统一信封已由 KD-Q1 冻结（**2026-12-31 实况：`server/kernel/http/errors.js` 已含 60 码（59 + `GONE_USE_VERSIONED_ANNOTATION_API`），并有 `tests/unit/kernel/http.test.js` 断言**），P2/P3 分步落地；P1–P2 旧保留路由仍旧信封，P3 切统一信封。
- 旧路由：`server/routes/adjudications.js:10` `POST /:id/adjudicate`；`server/routes/annotations.js:29,99,177` `:id/annotations*`、`:265` `:id/final`、`:331` `:id/review`；`server/app.js:32` 静态 `/exports` 挂载在鉴权之前；`audit_logs` 仅 `server/routes/admin.js:94,206`、`server/routes/tasks.js:446` 三处写入（旧列）。（**P3 收尾实况**：`POST /tasks/:id/adjudicate` 路由与旧实现已删除 → 404（410 清单仍留档，静态核对 10 条替代端点）；`server/app.js` 的 `/exports` 静态挂载已移除（`GET /exports/*` 带 token → kernel 404、无 token → 401）；`server/routes/exports.js` 仅保留 `POST /exports` 的 410 门；保留路由与 `/health` 已切 kernel 统一信封；`LEGACY_410_BATCHES` 建议值为 P3 六批、代码默认仍空。）
- 当前 `database/schema.sql` 为旧 12 表（库 `argument_annotator`，全程只读保留）；目标 DDL `database/schema_v2.sql`（库 `argument_annotator_v2`，默认 27 表；`granularity_comparisons` 在 `schema_v2_optional_cache.sql` 启用后为 28 表，P4 才用）；`database/fixtures/`（`00_seed_base`/`a`/`a_prime`/`b`/`c_base`、`run_constraint_tests.py` 55 例、`legacy-docs.sample.json`）**已交付并实跑**（**P3 收尾：`c_tc_uc12_{final,revision,role_cycle,empty_relations}.sql` 已交付**，自包含终态、不叠加基线）；`database/README.md` 为夹具命名真源。
- 运行环境：Node v24.18.0 / npm 12.2.1；qa/backend CI 用 Node 24，frontend job 用 Node 20；目标 MySQL ≥ 8.0.16（CHECK/STORED 生成列/复合外键生效）；**本机 `127.0.0.1:3306` 实为 MySQL `26.7.0`（`MySQL Community Server - GPL`，已通过引导校验与实跑；原记“`MySQL267`（26.7.0）未验证”与“8.4.9 已安装”并存，实际以 `SELECT VERSION()` 原文为准）；CI 用 `mysql:8.4`**；MySQL 测试凭据已提供并实跑（GAP-001 CLOSED；凭据只走环境变量/本地被忽略的 `tests/.env`，不落盘）。
- `frontend/` 为原生 ESM 结构（`api/`、`domain/`、`scripts/`、`tests/`、`index.html`，零构建）；`frontend/package.json`（`type: module`、`test`/`check`）**已交付并实跑**（`test` 81 pass/2 todo、`check` 20 文件 0 失败，GAP-007 CLOSED）；P4 切 Vite `frontend/dist`。

### 2.3 验收 TC 清单（表 7-1 定稿 26 行，一 TC 一场景）

| TC | 基线 | 核心判据（HTTP / bizCode / data） | 关键 DB 与审计断言（摘自表 7-1 + 已冻结口径） | RID / BR |
|---|---|---|---|---|
| TC-UC12-01 | C（无 FORM 集） | 409 `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`，data 含 `taskDocumentId, requiredUseCase:'UC-11'` | 无关系集/快照/幂等行；doc 仍 `RELATION_ADJUDICATING` v8；审计 `RELATION_ADJUDICATION/DENIED` +1（`recordDeniedOutsideTx`） | RID-F4-07 / BR-57 |
| TC-UC12-02 | A′ 单版本（仅 #31）+ P3 `c_tc_uc12_*` 正例夹具 | 200 OK，`RelationAdjudicationResultVO{uniqueRelationSetId:#701, snapshotId:#901, relationCount:3, docStatus:'ADJUDICATED', replayed:false}` | 唯一关系集 FORM；`unique_relations` 3、`unique_relation_endpoints` 7；doc v9/ADJUDICATED；`tasks.status='ADJUDICATED'`；快照 1、幂等 1；审计 `RELATION_ADJUDICATION/SUCCESS` +1（`relation.adjudication.submit`） | RID-F4-02/08 / BR-45/49/62 |
| TC-UC12-03 | B 多版本（#31/#32）+ P3 `c_tc_uc12_*` | 200 OK，同上（含嵌套 r2=A(p3,r1)） | 端点 `unique_proposition_id ∈ #101..#105`、`child_unique_relation_id=#711` 属 #701；`adjudications #55.status='SUBMITTED'`；审计 `RELATION_ADJUDICATION/SUCCESS` 1（`relation.adjudication.submit`） | RID-F4-02/03/07/08 / BR-44/46/55 |
| TC-UC12-04a | B + ghost 命题图元 | 422 `VALIDATION_DIAGRAM_INCONSISTENT`；`data=DiagramCheckReport{failedChecks:['BR-56.PROP_NODE_COUNT'], layoutPropNodeCount:6, propositionNodeCount:5, bizCode:...}` | 整体回滚：无唯一集/快照/幂等行；doc 仍 RELATION_ADJUDICATING v8；草稿仍 DRAFT v1；审计 `RELATION_ADJUDICATION/FAILED` +1 | RID-F4-07 / BR-56 |
| TC-UC12-04b | B，REJECT #303 | 422 `VALIDATION_DIAGRAM_INCONSISTENT`，`failedChecks:['BR-56.NO_ISOLATED']`，`isolated:['p4','p5']` | 同 04a 回滚；审计 `RELATION_ADJUDICATION/FAILED` +1 | RID-F4-07 / BR-56 |
| TC-UC12-04c | C，关系成环 | 422 `VALIDATION_ROLE_GRAPH_INVALID`，`failedChecks:['BR-87.ROLE_GRAPH']`，`roleGraph.cycles` 非空 | 回滚无落库；审计 `RELATION_ADJUDICATION/FAILED` +1 | RID-F4-07 / BR-87 |
| TC-UC12-05a | B，空关系未声明 | 422 `VALIDATION_EMPTY_RELATION_NOT_DECLARED`；`data=DiagramCheckReport{failedChecks:['BR-56.EMPTY_DECLARATION'], bizCode:...}` | 无唯一集/快照/幂等行；文书/草稿不变；审计 `RELATION_ADJUDICATION/FAILED` +1 | RID-F4-07/12 / BR-56 |
| TC-UC12-05b | B，全 REJECT + 声明 | 200 OK，`relationCount:0, declareNoRelation:true, uniqueRelationSetId:#701, snapshotId:#901` | `unique_relation_sets.declare_no_relation=1` 且理由非空；`unique_relations` 0 行；快照存在；审计 `RELATION_ADJUDICATION/SUCCESS` +1 | RID-F4-07/12 / BR-56 |
| TC-UC12-06 | C，#301 PENDING_RELABEL、#303 PENDING_TIE | 409 `CONFLICT_PENDING_ITEMS`，`data.blockingItems` 含两类 | 无新增；#301/#303 状态不变；审计 `RELATION_ADJUDICATION/REJECTED` +1（`relation.adjudication.rejected`）；PENDING_REMAP 仅 warnings | RID-F4-12 / BR-59/82/84 |
| TC-UC12-07a | A′，userId=99 非成员 | 403 `FORBIDDEN_NOT_MEMBER`（`data.reason:'NOT_MEMBER'`, `conflictRole:null`） | 未入业务事务；审计 `ACCESS_DENIED/DENIED` +1（`access.denied`，外置）；业务表无变化 | RID-G-01、RID-F4-01 / BR-50 |
| TC-UC12-07b | A′，userId=31（adjudicator 非成员）/ 12（ANNOTATOR 成员无裁定角色） | 子例 1（#31）：403 `FORBIDDEN_NOT_MEMBER`（`data.reason:'NOT_MEMBER'`, `conflictRole:null`）——按 BE-Q4 4.1/KD-Q1「非成员先 `NOT_MEMBER`」（lead 2026-12-31 裁定，GAP-016②）；子例 2（#12）：403 `FORBIDDEN_NOT_ADJUDICATOR`（`data.reason:'NOT_ADJUDICATOR'`） | 同 07a；#31 由 `00_seed_base.sql` 固定提供（roles `['annotator','adjudicator']`，A/A′/B 不建成员行，故 07b 子例 1 为“有角色非成员”）；不得换成其他用户 | RID-F4-01 / BR-50 |
| TC-UC12-08 | C，成员兼任/脏数据（user #31） | 403 `FORBIDDEN_INDEPENDENCE`（`data.reason:'INDEPENDENCE'`, `conflictRole:'ANNOTATOR'`） | 0 业务写入；审计 `ACCESS_DENIED/DENIED` +1；`c_base.sql` 为 #31 写 `member_role='ANNOTATOR'` 成员行（不写同文书双角色行，遵守 `uk_tdm_td_user`） | RID-F2-08、RID-F4-01 / BR-50 |
| TC-UC12-09 | C，J/M 并存 PENDING_TIE | 先 409 `CONFLICT_PENDING_ITEMS`（`kind:'PENDING_TIE'`）；draft 选定后 200（不再 422 `VALIDATION_JM_AMBIGUOUS`） | 首次无写入、审计 `RELATION_ADJUDICATION/REJECTED` +1；处理后 J 行 ACTIVE、M 行 REJECTED（`active_dedup_key=NULL`）；唯一关系集同端点集仅 1 条 J；幂等 K8；审计 `RELATION_ADJUDICATION/SUCCESS` +1 | RID-F4-13 / BR-39 |
| TC-UC12-10a | 任务 #87 专家开关=0（基线 A′ + task #87） | 409 `CONFLICT_EXPERT_REFERRAL_DISABLED` | `expert_referrals` 0 行；无新 item；审计 `EXPERT_BACKFILL/DENIED` +1 | RID-F4-10 / BR-58 |
| TC-UC12-10b | B，任务 #88 开关=1 | ①200 ②409 `CONFLICT_PENDING_ITEMS`(`PENDING_EXPERT`,`status:'PENDING'`) ③仍 409（`status:'SUSPENDED'`）④200 ⑤200 ADJUDICATED | ①#71 PENDING + item `EXPERT_REF`，审计 `EXPERT_BACKFILL/SUCCESS` +1（`expert.referral.create`）；②无写入、`RELATION_ADJUDICATION/REJECTED` +1；③SUSPENDED 不流转、`RELATION_ADJUDICATION/REJECTED` +1；④`resolved_by=21, resolved_at` 非空，`EXPERT_BACKFILL/SUCCESS` +1（`expert.referral.backfill`）；⑤终态同 TC-03、`RELATION_ADJUDICATION/SUCCESS` +1 | RID-F4-10 / BR-58/59/60 |
| TC-UC12-11 | B，理由“同意” | 422 `VALIDATION_REASON_TOO_SHORT`（`data.issues[0]` 含 `bizCode,itemKey,field:'reason',minLength:10,actualLength:2`） | 回滚；doc/草稿不变；审计 `RELATION_ADJUDICATION/FAILED` +1 | RID-F4-04 / BR-52 |
| TC-UC12-12 | B，幂等/重放/并发 | ①200 ②200 `replayed:true` 逐字段相同 ③409 `CONFLICT_IDEMPOTENCY_KEY_REUSED` ④409 `CONFLICT_STATE_DOCUMENT_LOCKED` ⑤并发仅一个 `replayed:false`、另一个 `replayed:true` | 唯一关系集/快照/幂等各 1 行；`request_hash` 固定 64 hex；①④间无新增业务行；审计：① `RELATION_ADJUDICATION/SUCCESS` +1，③④ `RELATION_ADJUDICATION/DENIED`，②重放不新增审计 | RID-F4-08、RID-G-04 / BR-62/65 |
| TC-UC12-13 | B，BR-82 修订重绑 | ①200 `RevisionResultVO{uniquePropositionSetId:4, revisionNo:2, supersededSetId:3, affectedRelationIds:[301,303,311], pending.PENDING_RELABEL:3}` ②409 `CONFLICT_PENDING_ITEMS` ③200 `DraftSaveVO{version:2}` ④200 ADJUDICATED | #3→SUPERSEDED 保留、#4 FORM、修订映射行；个人端点仍指 #101..#105；仅 #301/#303/#311 PENDING_RELABEL，#302/#312 ACTIVE 且键不变；④唯一关系集基线 #4、端点 `baseline_prop_set_id=#4` 复合 FK 满足；审计 ①SUCCESS(`relation.adjudication.revise-propositions`) ②REJECTED ③SUCCESS(`relation.adjudication.draft`) ④SUCCESS(`relation.adjudication.submit`) | RID-F4-12/07 / BR-82/84/55 |
| TC-UC12-14a | A，无草稿，标注者 #12 提交版本 | 409 `CONFLICT_STATE_NOT_RELATION_ADJUDICATING`（60 码表已注册的唯一口径；`CONFLICT_STATE_NOT_RELATION_ANNOTATING` 未注册、废弃，GAP-018） | 不新增个人关系版本/关系/端点；doc 不变；**标注类 `relation-versions/submit` 不写业务审计**（仅 401/403 记 `ACCESS_DENIED`，本路径无审计增量） | RID-F4-09、RID-F3-16 / BR-12/49 |
| TC-UC12-14b | B，乐观锁三子例 | baseVersion 过期 / expectedDocVersion 过期 → 409 `CONFLICT_VERSION_STALE`（`data{expected,current,field}`）；basedOnVersionIds 不符 → 409 `CONFLICT_NEW_VERSION_ARRIVED` | `#55.version`、doc、唯一集、快照均不变；草稿项保留；**本 TC 走 relation-adjudication（业务审计端点），失败按 BE-Q4 4.6 写 `RELATION_ADJUDICATION` + `result:'DENIED'`（每子例 +1，不断 action）**——按 QA-Q2 5 与设计表 7-1「audit DENIED」；旧写「同 14a：标注类无审计增量」已于 2026-12-31 作废（GAP-016①） | RID-F4-09、RID-F3-16 / BR-12/49 |
| TC-UC12-15 | 承接 TC-UC12-03 终态 | ①200 `editable:false, snapshotId:#901` ②409 `CONFLICT_STATE_DOCUMENT_LOCKED` ③200 `replayed:true` | ①只读无写入、不写审计/幂等 ②无写入、`RELATION_ADJUDICATION/DENIED` +1 ③无新增行（唯一集/快照/幂等各仍 1 行）、不新增审计 | RID-F4-08、RID-F5-02 / BR-62/66 |
| TC-UC12-16 | B，AUTO_PASS 带 reason | 422 `VALIDATION_ACTION_NOT_ALLOWED`；`issues[0].itemKey==='A\|p3\|r1'`、`targetKey` 同、`bizCode` 同、`field:'reason'`；BE-Q3 扩展 `action:'AUTO_PASS'`,`reason:'must be empty'`（GAP-003 跟踪） | 回滚；审计 `RELATION_ADJUDICATION/FAILED` +1；DB `chk_item_autopass`（3819）兜底放 L0 约束测试 N7，不在 E2E 经 HTTP 触发 | RID-F4-04 / BR-52 |
| TC-UC12-17 | B，参数化 a–g（独立 key/独立基线） | a/b/d/e → `VALIDATION_RELATION_TYPE_NOT_ALLOWED`/`VALIDATION_ARITY_INVALID`/`VALIDATION_ENDPOINT_INVALID`/`VALIDATION_DUPLICATE_RELATION_KEY`；c → `VALIDATION_NESTING_INCONSISTENT`；f → `VALIDATION_TARGET_UNKNOWN`；g → `VALIDATION_ACTION_NOT_ALLOWED`（`field:'action'`, `action:'RESOLVE_RELABEL'`，无 `reason` 固定键） | 每子例独立回滚：无结果集/快照/幂等行；doc/草稿不变；审计 `RELATION_ADJUDICATION/FAILED`（每子例 +1）；子测试名 `TC-UC12-17/a`…`/g` | RID-F4-07/13 / BR-37/39/55 |
| TC-UC11-10 | 命题裁定形成唯一命题集（承接 UC-11 定版态；草稿 baseVersion 0 → submit baseVersion 1） | 200 OK；`PropositionAdjudicationResultVO` 14 字段（§2.5-D） | `unique_proposition_sets` FORM（revision_no 1）+ `unique_propositions` + `proposition_mappings`（PENDING_REMAP 不阻断）；doc→RELATION_ANNOTATING、`active_unique_prop_set_id` 等于回查集 id、任务态投影；审计 `PROPOSITION_ADJUDICATION/SUCCESS` +1（`proposition.adjudication.submit`）；幂等 1 行（scope `PROPOSITION_ADJUDICATION`） | RID-F4-05/06、RID-F3-07/08 / BR-29/30/84 |
| TC-UC14-12 | 承接 TC-UC12-03 任务 #88 | 200 `ExportResultVO{exportId, snapshotIds:[901], replayed:false, downloadUrl}`；重复导出 `replayed:true` 且新增 exports 记录 | `exports` 含 `guideline_version_id=#1` + 版本文本快照 + `manifest_json.snapshot_ids`；快照不新增；doc/task→EXPORTED；每次成功导出审计 `EXPORT/SUCCESS`（`export.create`）；下载写 `RESULT_VIEW/SUCCESS`（`export.download`，`recordOutsideTx`） | RID-F5-01/02/05/06 / BR-61/62/64/65 |
| TC-UC14-13 | 任务 #89 两份文书一未裁定（#43/#44） | 409 `CONFLICT_EXPORT_TASK_NOT_READY`，`data{taskId:89, notReadyDocumentIds:[44]}` | 无新增 exports/快照；#43 不变；审计 `EXPORT/DENIED` +1 | RID-F5-01/02 / BR-61/62 |

### 2.4 断言结构（每条 TC 必须同时命中 HTTP 与 DB）

1. **HTTP 层**：`status` 精确相等；`code`（成功 0 / 失败等于 HTTP）；`bizCode` 精确字符串；`data` 关键字段子集（ID、计数、状态、`replayed`、`failedChecks`、`blockingItems.kind` 等）；统一信封带 `traceId`（32 位小写 hex）且响应头 `X-Trace-Id` 同值；500 必 `bizCode:'INTERNAL_ERROR'` + traceId。旧保留路由在 P3 前仍旧信封，不按统一信封断言。
2. **DB 层**：跨 TC 未提及的表保持基线行数；核心表精确计数（`unique_relation_sets/unique_relations/unique_relation_endpoints/export_snapshots/idempotency_records`）；状态与版本列（`task_documents.doc_state/version`、`tasks.status`、`adjudications.status/version`、`relations.status/dedup_key/version`）；审计行按 §2.5-C 的 `(event_type, action, result)` 映射核对增量（映射集中 `tests/helpers/assert.js` 单点维护）；`audit_logs` 只增、无 UPDATE/DELETE。
3. **校验次序**：按设计 §6.1 固定次序（认证→权限预检→幂等键格式→事务/锁行→权限复检→幂等 find→状态/版本→阻断→条目/结构→图示/角色→落库/审计）设计负例，确保 403 先于幂等键、幂等先于状态守卫（TC-12/15）。
4. **独立性**：每条 TC 从 `database/fixtures/` 的 A/A′/B/C 基线独立重建，不依赖执行顺序；TC-15/UC14-12 明确写“承接 TC-UC12-03 终态”，实现上以 `c_tc_uc12_*` 夹具或串行 HTTP 前置步骤显式重建；不复用其他用例连接与状态。TC-UC11-10 前置先 PUT draft `baseVersion:0` 再 submit `baseVersion:1`。
5. **清理**：每例结束后 `tests/db/fixtures.js` 的 `cleanup()` 按 FK 逆序清空/重建，仅作用于通过校验的 `*_test` 库；绝不触碰 `argument_annotator`、`argument_annotator_v2`。
6. **只走 HTTP**：L2 集成与 L3 E2E 不 `require` `server/modules/**`、`server/routes/**` 及任何 service/repo 内部名，只经 HTTP 调用 + SQL 读写测试库断言；TC 专有请求差异（ghost 图元 `layout_json`、特定 items、路径参数）由 qa 在测试内追加参数化 SQL 或按夹具映射取值，不要求 db 为每条 TC 建文件。
7. **路径参数**：`:taskId/:documentId` 以 `tests/db/fixtures.js` 暴露的固定 ID 映射为准（A/A′/B：task #88、task_document #42、document #1；设计 TC-14a 示例路径 `documents/500` 与 db 夹具 `documents #1` 不一致，见 K14，不据此硬编码 500）。

### 2.5 冻结契约与断言口径（2026-12-28 已裁决）

**A. 信封与 traceId（KD-Q1 1.1 / BE-Q2 4）**
- 新端点成功：HTTP 200 + `{code:0, bizCode:'OK', message:'OK', data, traceId}`；失败：`code` = HTTP 状态码 + `bizCode`（冻结表）+ `message` + `data`（对象或 null）+ `traceId`；`ok` 仅 ServiceResult 内部判别，不要求出现在 HTTP 信封。
- `traceId` 恒为 32 位小写 hex；`X-Trace-Id` 响应头同值；入站合法 `X-Trace-Id`（32 hex）复用，否则重生成。旧保留路由 P3 切统一信封（含 `/health`、`admin.js` 403 统一为 `FORBIDDEN_NOT_GUIDE_ADMIN`）。
- `/health`：P1–P2 断言 HTTP 200 + `code===0` + `data.ts`（不写死 bizCode/traceId，记 GAP-004）；P3 起断言统一信封 `{code:0,bizCode:'OK',traceId}`。
- 未知路由 404 自 P2 起走 kernel `notFoundHandler`：`code:404`、`bizCode:'NOT_FOUND_TASK'`（复用）、`data:{method,path}`；资源级 404 复用既有 404 码（`NOT_FOUND_TASK`/`NOT_FOUND_TASK_DOCUMENT`/`NOT_FOUND_EXPORT`/`NOT_FOUND_SNAPSHOT`/`NOT_FOUND_UNIQUE_SET`），`data:{resource,id}`；写目标不存在 422 `VALIDATION_TARGET_UNKNOWN`。

**B. 错误 `data` 形状**
- 401/403 权限预检（KD-Q1 1.3）：`data = {reason: AccessReason|null, conflictRole:'ANNOTATOR'|null}`；TC-07a `reason:'NOT_MEMBER'`；TC-07b 子例 1（#31 非成员）`reason:'NOT_MEMBER'`、子例 2（#12 成员无裁定角色）`reason:'NOT_ADJUDICATOR'`；TC-08 `reason:'INDEPENDENCE'` + `conflictRole:'ANNOTATOR'`。状态码/码：`403 FORBIDDEN_NOT_MEMBER/FORBIDDEN_NOT_ADJUDICATOR/FORBIDDEN_INDEPENDENCE`；401 `AUTH_REQUIRED`/`AUTH_EXPIRED`/`ACCOUNT_DISABLED`；404 `NOT_FOUND_TASK_DOCUMENT`。**判定次序（lead 2026-12-31 裁定，GAP-016③）：`NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR`**——非成员永远先 `NOT_MEMBER`；成员且在本文书曾任/正任 `ANNOTATOR`（成员行或 `annotation_versions` 历史）且账号具备 `adjudicator` 角色 → `INDEPENDENCE`（优先于 `NOT_ADJUDICATOR`）；纯标注账号（roles 不含 adjudicator）→ `NOT_ADJUDICATOR`。
- 权限为**账号级**（BE-Q4 4.1 / KD-Q1）：`assertCanCreateTask/assertCanManageTask` 需 `roles` 含 `creator` 或 `admin`；`assertCanExport` 需 `can_export=1` 或 `roles` 含 `creator`（“任务创建者”即 `creator` 角色；admin 无 creator 且 `can_export=0` 时拒绝，403 `FORBIDDEN_CANNOT_EXPORT`）；不按 `tasks.created_by` 逐任务校验。文书级成员/角色/独立性走 `resolveTaskDocumentId + TaskAccessPort.check`。
- 409 `CONFLICT_PENDING_ITEMS`：`data.blockingItems[]`；TC-06 含 `{kind:'PENDING_RELABEL', targetKey, relationIds}` 与 `{kind:'PENDING_TIE', ...}`；TC-09 `kind:'PENDING_TIE'`；TC-10b② `{kind:'PENDING_EXPERT', status:'PENDING'}`、③ `status:'SUSPENDED'`；TC-13② 含 `PENDING_RELABEL` 聚合项（`targetKey/relationIds/versionIds/reason`）。`kind`/`status` 为主判据，其余字段按设计值与实现对比，差异报 backend/GAPS，不擅自放宽。
- 409 版本：`CONFLICT_VERSION_STALE` 带 `data{expected,current,field}`；`CONFLICT_NEW_VERSION_ARRIVED` 按设计。
- 条目/动作/理由/命题区间类 422（BE-Q3）：`data = {issues: ValidationIssue[]}`，顶层 `bizCode = issues[0].bizCode`；`ValidationIssue` 基字段 `{bizCode(必填), itemKey?, targetKey?, path?, field?, detail?, minLength?, actualLength?}`，动作类可加 `action?`；`itemKey` = 请求条目 `targetKey`；TC-11 `issues[0] = {bizCode:'VALIDATION_REASON_TOO_SHORT', itemKey, field:'reason', minLength:10, actualLength:2}`。
- TC-16（BE-Q3 冻结）：422 + `code:422` + `bizCode:'VALIDATION_ACTION_NOT_ALLOWED'` + `issues[0] = {bizCode:'VALIDATION_ACTION_NOT_ALLOWED', itemKey:'A|p3|r1', targetKey:'A|p3|r1', field:'reason', action:'AUTO_PASS', reason:'must be empty', detail?}`；`action/reason` 为 BE-Q3 冻结的服务层扩展字段（非表 6-4b `ValidationIssue` 基字段），断言集中 `helpers/assert.js`，GAP-003 跟踪，实跑通过后 CLOSED。TC-17g 同族：`{bizCode:'VALIDATION_ACTION_NOT_ALLOWED', itemKey, targetKey, field:'action', action:'RESOLVE_RELABEL', detail?}`。
- 关系结构类 422（F4）：`data = ValidationReport{ok:false, issues: ValidationIssue[], warnings, normalizedRelations}`，顶层 `bizCode = issues[0].bizCode`（6 个码见 KD-Q3 C）。
- 图示/角色类 422（F4）：`data = DiagramCheckReport` 14 字段（`consistent, propositionNodeCount, relationNodeCount, edgeCount, layoutPropNodeCount, layoutRelNodeCount, isolated, missingEdges, dangling, roleGraph, checks, failedChecks, diagramHash, bizCode`）；顶层 `bizCode = report.bizCode`（优先级 `VALIDATION_EMPTY_RELATION_NOT_DECLARED` > 仅 `BR-87.ROLE_GRAPH` 失败 → `VALIDATION_ROLE_GRAPH_INVALID` > 其余 → `VALIDATION_DIAGRAM_INCONSISTENT`）；`failedChecks` 6 个冻结 id；`isolated` 为命题 key 数组，`missingEdges/dangling` 为 `"from->to"` 字符串数组；`diagramHash` 64 位小写 hex。
- 409 `CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED`：`data` 需含 `taskDocumentId` 与 `requiredUseCase:'UC-11'`（TC-01 设计值；GAP-022 已修并实跑通过）；409 `CONFLICT_EXPORT_TASK_NOT_READY`：`data{taskId, notReadyDocumentIds}`（TC-UC14-13）。
- `POST /guides`（**GAP-020 冻结契约**）：`body {fileName, sourceHash, parsed:{versionNo, elementTypes?, relationTypes?, notes?}}`——`fileName`、`sourceHash`、**`parsed.versionNo` 三者必填**（`parsed` 至少含 `versionNo`）；缺失 → 422 `VALIDATION_REQUIRED_FIELD_MISSING`，`data.issues[0].field ∈ {fileName, sourceHash, parsed.versionNo}`；校验失败写 `GUIDELINE`/`guideline.import`/`FAILED` 审计且不建版本行（已落 `tests/integration/audit.test.js` 负例）；成功 → `PENDING_CONFIRM` + `GUIDELINE`/`guideline.import`/`SUCCESS`。

**C. 审计事件与 action（BE-Q4 4.6，唯一口径；I-10 + 6-1 + KD-Q1 1.4）**
- 统一规则：401/403 → `ACCESS_DENIED` / `action:'access.denied'` / `result:'DENIED'`（外置）；业务事件 409 `CONFLICT_PENDING_ITEMS` → `result:'REJECTED'`；422/500 → 业务事件 + `FAILED`；其余 409 → 业务事件 + `DENIED`；成功事件 `record(tx)` 同事务；失败/拒绝 `recordDeniedOutsideTx(pool)`；只读查阅 `recordOutsideTx(pool)`。`event_type` 枚举 10 值（9 类业务事件 + `ACCESS_DENIED`）。**标注类（`GET/PUT …/proposition-versions/current`、`GET/PUT …/relation-versions/current`、`POST …/relation-versions/submit`、`PUT …/annotation-diagram`）除 401/403 → `ACCESS_DENIED` 外不写业务审计**（TC-14a 无审计增量；**TC-14b 走 relation-adjudication 业务审计端点 → 失败写 `RELATION_ADJUDICATION` + `result:'DENIED'`，见 2026-12-31 修订记录④**）；任务 CRUD 与 E01（`POST /tasks/:taskId/submit`）不写业务审计（409/422 也不写，仅 401/403 → `ACCESS_DENIED`，GAP-019 已按此修复并实跑通过）。
- 关键映射（`tests/helpers/assert.js` 单点表，逐项以 BE-Q4 4.6 为准）：

| 端点/操作 | 成功 `event_type` / `action` | 失败/拒绝（`event_type` / result） |
|---|---|---|
| `relation-adjudication` draft / proposition-revisions / diagram | `RELATION_ADJUDICATION` / `relation.adjudication.draft`、`relation.adjudication.revise-propositions`、`relation.adjudication.diagram` | `RELATION_ADJUDICATION`（pending→`REJECTED`；其它 409→`DENIED`；422/500→`FAILED`） |
| `POST …/relation-adjudication/submit` | `RELATION_ADJUDICATION` / `relation.adjudication.submit`（`SUCCESS`） | `RELATION_ADJUDICATION` / `relation.adjudication.rejected`（pending→`REJECTED`；其它 409→`DENIED`；422/500→`FAILED`）；401/403→`ACCESS_DENIED`/`access.denied`/`DENIED` |
| `POST …/relation-adjudication/expert-referrals` | `EXPERT_BACKFILL` / `expert.referral.create\|backfill\|withdraw` | `EXPERT_BACKFILL`（409→`DENIED`；422→`FAILED`） |
| `proposition-adjudication` draft / submit | `PROPOSITION_ADJUDICATION` / `proposition.adjudication.draft`、`proposition.adjudication.submit` | `PROPOSITION_ADJUDICATION`（pending→`REJECTED`；其它 409→`DENIED`；422/500→`FAILED`） |
| `POST …/proposition-versions/finalize`、`…/reopen-personal-finalization` | `PROPOSITION_FINALIZE` / `proposition.finalize`、`proposition.adjudication.reopen` | `PROPOSITION_FINALIZE`（409→`DENIED`；422→`FAILED`） |
| `POST /tasks/:taskId/exports` | `EXPORT` / `export.create` | `EXPORT`（409→`DENIED`；422→`FAILED`） |
| `GET /exports/:exportId/download` | `RESULT_VIEW` / `export.download`（`recordOutsideTx`） | 403→`ACCESS_DENIED`；404/409→`RESULT_VIEW`/`DENIED`（外置） |
| `GET /tasks/:taskId/documents/:documentId/result` | `RESULT_VIEW` / `result.view`（`recordOutsideTx`） | 409→`RESULT_VIEW`/`DENIED`；403→`ACCESS_DENIED` |
| `GET …/workspace`（命题/关系） | 只读不写审计 | 401/403→`ACCESS_DENIED` |
| 标注类（见上）、任务 CRUD/E01、`GET /tasks`、`GET /tasks/my`、文档解析/导入/更正、指南只读 GET、`GET /labels`、`GET /tasks/:taskId/labels` | 不写业务审计 | 不写业务审计（仅 401/403→`ACCESS_DENIED`） |
| 其余端点（指南写、成员、terminate、reset、admin/user 等） | 见 BE-Q4 4.6 表（`GUIDELINE`、`MEMBER_PERMISSION`、`TASK_TERMINATE`） | 同规则 |

**D. 成功 VO 字段**
- `RelationAdjudicationResultVO`（代码 6-1 伪代码字段）：`{ok, taskId, taskDocumentId, adjudicationId, uniqueRelationSetId, snapshotId, snapshotHash, relationCount, declareNoRelation, docStatus, taskStatus, docVersion, replayed, adjudicatedAt}`；TC-02/03/05b/13④ 至少精确断言 `uniqueRelationSetId/snapshotId/relationCount/docStatus/replayed` 与关键状态列，其余按 6-1/实现冻结清单，不臆造字段名。`relationCount` 等于落库终态关系条数；**条目 `ADOPT`/`AUTO_PASS` 不带 `valueJson.relation` 时，由 `adoptedVersionId`（缺省取本轮 `basedOnVersionIds` 中同 `dedupKey` 候选的首个版本）解析终态关系并重绑嵌套端点**（GAP-023 已修；冻结用例 `tests/integration/workflow.test.js` E12 ADOPT-only）；`AUTO_PASS` 条目不得携带 `reason`（422，TC-16）。
- `PropositionAdjudicationResultVO`（BE-Q3 最终冻结，14 字段）：`{ok:true, taskId, taskDocumentId, adjudicationId, uniquePropositionSetId, revisionNo, propositionCount, mappingCount, mappingPendingCount, docStatus:'RELATION_ANNOTATING', taskStatus, docVersion, replayed, adjudicatedAt(ISO 8601)}`；无 `snapshotId/snapshotHash`；`uniquePropositionSetId` 与库内新 FORM `unique_proposition_sets.id` 回查相等（不写死 #3），`mappingPendingCount` 等于库内 `proposition_mappings.map_status='PENDING_REMAP'` 行数（不假设 0）。
- `ExportResultVO`：`{exportId, snapshotIds:[901], replayed, downloadUrl}`；重复导出 `replayed:true` 但 `exports` 新增记录（快照复用），与设计 6.8.3 一致。
- `GET /auth/me`（BE-Q1 h）：`{id, username, displayName, email, phone, organization, roles:string[], teachingRole:'teacher'|'student', canExport:boolean}`；`canExport = (can_export===1) || roles.includes('creator')`；同形用于 `POST /auth/login` 的 `data.user`、`PUT /users/me` 的 `data`；`POST /auth/register` data 为 `{id, username, displayName, roles:[], teachingRole, canExport:false}`。
- `GET /tasks`、`GET /tasks/my`（`GET /my-tasks` 为别名，BE-Q1 i）：`data:{items: TaskDTO[]}`；`TaskDTO` 含 `taskDocuments: TaskDocumentItem[]`（camelCase，非 `task_documents`），元素含 `taskDocumentId, documentId, sequenceNo, docState, currentRound, docVersion, activeUniquePropSetId, activeUniqueRelSetId, docCode, title, docType, caseType, detail, textLengthUtf16, reasonStart, reasonEnd, reasonStatus, myRoles[], members{annotators[],adjudicator}`；`GET /tasks/my` 仅返回当前用户为成员的任务且 `taskDocuments[]` 仅保留 `myRoles.length>0` 的文书；过渡兼容字段不进入新契约断言。

**E. 幂等与 410**
- 幂等：7 个 scope（`RELATION_ADJUDICATION`、`PROPOSITION_ADJUDICATION`、`RELATION_VERSION_SUBMIT`、`PROPOSITION_FINALIZE`、`EXPORT`、`GUIDE_PUBLISH`、`PRACTICE_PUBLISH`）；scopeKey = `String(taskDocumentId)`（前四者）/`String(taskId)`（EXPORT）/`String(guidelineVersionId)`/`String(practiceId)`；`Idempotency-Key` 1–64 字符、非空白，否则 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED` `{field:'idempotencyKey'}`；`requestHash = sha256(canonicalStringify({operatorId,taskId,documentId,cmd}))`（`cmd` 原样整体含 `idempotencyKey`）64 位小写 hex；`idempotency_records` 7 列 + `uk_idem_scope(scope,scope_key,idem_key)`；草稿/修订/布局不走幂等。
- 旧接口 410（BE-Q2 冻结 14 行；统一 HTTP 410 + `{code:410, bizCode, message, data:{replacementEndpoints:string[]}, traceId}`，`replacementEndpoints` 元素 `"METHOD /path"`，不进业务写逻辑、不写业务审计）：

| # | 旧路径 | bizCode | 启用批次（前置） |
|---|---|---|---|
| 1–4 | `PUT /tasks/:id/assignees`、`PUT /tasks/:id/adjudicators`、`POST /tasks/bulk-assign`、`POST /tasks/bulk-adjudicators` | `GONE_TASK_LEVEL_ASSIGNMENT` | P2（前端 T13 清零后） |
| 5–6 | `PUT /tasks/:id/annotations`、`POST /tasks/:id/annotations/submit` | `GONE_USE_VERSIONED_ANNOTATION_API`（第 60 码，**kernel 已补入并单测通过**；GAP-002 CLOSED） | P2（前端 T8+T10 清零后；契约行直接精确断言该 `bizCode`） |
| 7 | `POST /tasks/:id/adjudicate` | `GONE_USE_PHASED_ADJUDICATION`（`replacementEndpoints` 10 条） | P2（T9 切命题裁定、旧裁定页入口退场后）→ **P3 T12 删除旧路由与旧实现：一律 404 `NOT_FOUND_TASK`**（410 清单留档，`tests/contract/legacy-410.test.js` 静态核对 10 条替代端点） |
| 8–9 | `POST /labels`、`DELETE /labels/:code` | `GONE_LABELS_MANAGED_BY_GUIDE` | P2（T8 优先）；未清零顺延 P4/T19 |
| 10 | `POST /exports` | `GONE_USE_TASK_EXPORT_API` | P3（与新建导出端点同批；同批移除 `/exports` 静态目录）→ **P3 已交付：启用 `exports` 批 → 410；未启用 → 404（旧实现已清理）** |
| 11–13 | `GET /tasks/:id/annotations`、`GET /tasks/:id/final`、`GET /tasks/:id/review` | `GONE_USE_VERSIONED_ANNOTATION_API` | **P3 读路径批**（T8/T16/T9 清零后，不早于 P3；P1–P2 旧页仍需读，不得提前 410）→ **P3 已交付：启用 `annotations-read` 批 → 410；未启用 → 404（旧实现已清理）** |
| 14 | `GET/POST /teaching/practice` | P4 定为 410 或 404（不套用现有 4 个 `GONE_*`） | P4（T18） |

- 不列入 410（保留）：`GET /labels`、`GET /tasks/:id/labels`、`PUT /tasks/:id`、`POST /tasks/:id/reset`、`POST /tasks`（仅入参收紧）、`/auth/*`、`/users*`、`/admin/*`、`POST /documents/parse`、`POST /documents/extract-reason`。
- **第 60 码状态（2026-12-31 已关闭）**：B2 已裁决新增 `GONE_USE_VERSIONED_ANNOTATION_API` → 410；kernel 已补入 `server/kernel/http/errors.js` 410 组并同步 `tests/unit/kernel/http.test.js`（`assert.equal(BIZ_CODE_HTTP.GONE_USE_VERSIONED_ANNOTATION_API, 410)`，60 码分组计数 401×3/403×7/404×5/409×17/410×5/422×22/500×1），`test:unit` 146 pass → **GAP-002 CLOSED**。故 #5/#6/#11–13 的 410 契约行在对应批次启用时可直接精确断言该 `bizCode`（不再需要 `bizCode:null` 占位）；契约测试文件本身仍属 P2/T8 交付（GAP-009）。

## 3. 测试分层与框架选型

| 层 | 对象 | 工具 | 位置 | 落地阶段 |
|---|---|---|---|---|
| L0 约束/DDL | 27 表（P4 可选 28 表）建表、唯一键/生成列/CHECK/复合 FK；约束边界唯一实现 `database/fixtures/run_constraint_tests.py`（**db 交付 55 例**：正向夹具 8 + N1–N13 16 + ①–⑫ 23 + 参考 `REF-*` 4 + `JSON-0..JSON-3` 4；`JSON-*` 校验 `database/fixtures/legacy-docs.sample.json`，纯 JSON 不写库；⑬ 悬空指针归 db `verify_migration.sql`） | qa 门禁：`node:test` + `child_process` 调 python 脚本（传 `MYSQL_*`/`TEST_DB_NAME`），按退出码与输出判定（退出码 0、末行 `ALL_PASS`、合计行 `PASS==总数/FAIL==0`、无 `[FAIL]`/`SOME_FAILED`、`[PASS]` 项数 ≥ 55、errno 集合 `{0,1048,1062,1265,1364,1452,3819,1142}` 且 1062/1452/3819/1265 必现、输出 `target db : argument_annotator_v2_test`）；`tests/db/ddl.test.js` 用 `mysql2/promise` 读 `database/schema_v2.sql`（token 替换库名）建库并断表数 | `tests/db/`（`ddl-source.js`、`ddl.test.js`、`constraints.test.js`、`fixtures.js`、`bootstrap.js`、`bootstrap-guard.test.js`、`fixtures.test.js`） | P1 已实跑通过（2026-12-31：55/55 `ALL_PASS`，`test:db` 35 项全绿） |
| L1 单元 | `server/domain/*` 纯函数与 `kernel/*`：12 个冻结文件（见 §5）由 kernel-domain 落位 | `node:test` + `node:assert/strict`，CommonJS，零外部依赖、不连库、fake 内联 | `tests/unit/{domain,kernel}/`（qa 建目录骨架 + `.gitkeep`） | kernel 模块落地即跑；P2 全量验收 |
| L2 服务集成 | 15 个 DocEvent 守卫与 9/11 态投影、成员独立性、乐观锁、账号级权限、AuditService、IdempotencyStore（经 HTTP 端点 + SQL 断言，不 require 内部模块） | `node:test` + `supertest(createApp({pool}))` 或导出 `app` + `mysql2/promise` + `tests/db/fixtures.js` | `tests/integration/` | P2–P3 |
| L3 HTTP+DB 验收 | 表 7-1 的 26 条 TC，同时断言响应与 DB | `supertest`（P2 起 `app` 可导出，require 不 listen）或 `createApp({pool})`；P2 前仅子进程 `PORT=<随机>` + `fetch` 探活 `/health` | `tests/e2e/` | P2–P3 |
| L4 契约/静态 | 旧接口 410 分批、`/exports` 静态下线、`/health`、未知路由 404、保留路由统一信封、无 SQL 于 api 层、依赖 DAG、旧名/旧列残留 | `dependency-cruiser`、ESLint、HTTP 探测、`node:test` | `tests/contract/` | P1 起增量 |
| L5 前端/教学 | `charIndex` FE↔BE 共享向量对齐（`tests/frontend/charIndex.test.mjs`，ESM）、`npm --prefix frontend test`、`npm --prefix frontend run check`、P4 构建冒烟、教学隔离/越权/双轨复评 | `node:test`（`.mjs`）；frontend 自测由 frontend-dev 维护；Playwright 类前端 E2E 不在本期门禁（可选） | `tests/frontend/`、`tests/e2e/teaching/`、`frontend/tests/`（frontend 所有） | P4 |

**选型与运行约定**
- 统一 Node ≥ 22（本机 v24.18.0；qa/后端 CI job 用 Node 24）；CommonJS（`require('node:test')`、`require('node:assert/strict')`，被测模块 `require('../../../server/domain/...')`、`require('../../../server/kernel/...')`），不引入 `.mjs`/ESM（`tests/frontend/*.mjs` 例外，因 `frontend/package.json` 为 `type:module`），不用 Jest/Vitest。
- L1 只允许依赖 Node 内置模块与 `server/domain/**`、`server/kernel/**`，不连库、不读 `TEST_DB_*`、不依赖 `supertest`/`mysql2`；kernel 测试不 require `tests/helpers`、不 require `mysql2/express`。
- `tests/package.json` 由 qa 在 P1 T1 交付；devDependencies：`supertest`、`mysql2`、`bcryptjs`（可选；夹具用户哈希已由 `00_seed_base.sql` 提供，不用于基线）、`eslint`、`dependency-cruiser`；L1 不依赖其中任何一项。
- **独立测试库**：`TEST_DB_NAME` 默认 `argument_annotator_v2_test`（可环境变量覆盖）；强校验：库名必须以 `_test` 结尾且 ≠ `argument_annotator`、≠ `argument_annotator_v2`、≠ `DB_NAME`，否则非 0 退出并中止；所有 `CREATE/DROP DATABASE`、TRUNCATE 仅作用于通过校验的测试库。连接仅用 `mysql2/promise` TCP；不 shell 调 `mysql.exe`、不硬编码 `3399`；qa 使用 `TEST_DB_HOST/PORT/USER/PASSWORD/NAME`，调 db Python 脚本时映射为 `MYSQL_HOST/PORT/USER/PASSWORD` + `TEST_DB_NAME`。
- **DDL 源**：`database/schema_v2.sql` 为唯一正式源（字面 token `argument_annotator_v2` 全文替换为 `${TEST_DB_NAME}`）；默认 27 表（P1–P3），P4 追加 `database/schema_v2_optional_cache.sql` 后 28 表。**仅当 `schema_v2.sql` 尚未交付时**，P1 过渡读 `设计文档/_gen/_ddl_check.sql`（替换 `laas_check`→`${TEST_DB_NAME}`）并在 `tests/GAPS.md` 标过渡；`schema_v2.sql` 落地后删除过渡分支。每次 bootstrap 输出 `DDL source: <path> sha256=<hash>`；不手工维护第二份 DDL。种子（admin #1、指南 #1 v1.2、关系类型 1–5、要素类型 1–12）随 `schema_v2.sql` 末段加载；夹具不重插种子。
- **MySQL 版本与模式校验**：bootstrap 执行 `SELECT VERSION(), @@sql_mode, @@version_comment`；版本 ≥ `8.0.16`（拒绝 MariaDB、拒绝 <8.0.16，报“CHECK/STORED 生成列不生效，不能作为验收结果”）；`@@sql_mode` 须含 `STRICT_TRANS_TABLES`（缺失则中止或会话级设置并记录）；strict 缺无默认 NOT NULL 列报 1364；连接 `charset:'utf8mb4'`。目标 8.4.9 有 round6 实跑记录；不把“8.0.16 实测”写进结论。
- **凭据缺失策略**：`TEST_DB_HOST/PORT/USER/PASSWORD` 未配置或连接被拒时，DB 相关脚本（bootstrap、`test:db`、`test:integration`、`test:e2e`、fixtures loader）**立即非 0 退出**并打印固定文案（缺哪些变量、暂停范围、GAP-001）；禁止 `skip`/空跑充通过；`tests/GAPS.md` 记 `GAP-001 BLOCKED-CREDENTIALS`，owner=team-lead/用户。CI 用 `services: mysql:8.4`（账密来自 Secrets）；本地不提交凭据。
- **夹具（唯一归属 `database/fixtures/`）**：`00_seed_base.sql`（夹具用户 `#8/#11/#12/#21/#99` + `#31`（roles `['annotator','adjudicator']`、`can_export=0`、A/A′/B 不建成员行；`c_base.sql` 写 #31 `member_role='ANNOTATOR'` 行供 TC-08），真实 bcrypt hash，明文 `test123456`；admin 种子 `123456`）、`a.sql`、`a_prime.sql`、`b.sql`、`c_base.sql`、`legacy-docs.sample.json`（**已交付**，旧文书回归样例 3 份：`documentId` 9001–9003、`propCode` `p1..p4`、`relCode` `r1/r2`，与 DB 夹具 `#101..#105`/`#301..#303` **不是同一套 id，不得混用**）、P3 `c_tc_uc12_*.sql`（**已交付，P3：自包含终态、不叠加基线，`tests/db/fixtures.js#setupVariant()` 加载**）；纯数据 INSERT，不含 DDL/种子/`USE`/`CREATE DATABASE`，整文件可执行；固定 id/长度以 db `docs/specs/db-migration.md §6.3`、`docs/plans/db-migration.md T5` 与 `database/README.md` 为准。旧文书 charIndex 回归（**R-DB-01 已裁**）：`documents #1` `text_length_utf16=33`（db 修正，原 27 为笔误）；`propositions #1001` 区间为 **`[4,13)`**（`slice(4,13)==='，被告应当支付欠款'`；原记 `[4,12)` 只有 8 码元、与 9 字期望串不可能同时成立，已废弃）；`a_prime.sql` 的 `documents #2`（`text_length_utf16=16`）+ `propositions #1002 [5,15)` → `slice(5,15)==='被告😀应当支付欠款'`（代理对占 2 码元）。`tests/db/fixtures.js` 仅做“重建 `argument_annotator_v2_test` → 加载 `00_seed_base.sql` + 指定基线 SQL → 暴露固定 ID 映射（并从测试库 `users` 回读 `id→username`，避免用户名硬编码）→ `cleanup()`”，不另写一份夹具 SQL；`tests/fixtures/baseline-{A,Aprime,B,C}.js`、`tests/fixtures/users.js` 取消（不留两份）。C 参数化按 `variant` 选 `c_tc_uc12_<variant>.sql`（P1 未交付时以 `c_base.sql` 追加）；TC 专有请求差异由 qa 在测试内追加参数化 SQL。**基线 A′/B 为自包含全量行**（不叠加 `a.sql`），单/多版本变体 #31/#32 同文件按 TC 取用；A′/B 另含独立链 `tasks #90`/`task_documents #45`/`documents #2`/`propositions #1002`/`annotation_versions #33`。夹具行数快照（P1 实测，用于回归）：A = documents 1 / tasks 1 / task_documents 1 / members 3 / unique_proposition_sets 1 / unique_propositions 5 / annotation_versions 3 / propositions 1 / relations 3 / relation_endpoints 7 / 其余 0；A′ = documents 2 / tasks 2 / task_documents 2 / annotation_versions 4 / propositions 2 / adjudications 1（#55）；B = A′ + `diagram_layouts` 1；C = documents 4 / tasks 3（#87/#88/#89）/ task_documents 4（#41/#42/#43/#44）/ members 11 / unique_proposition_sets 3 / annotation_versions 8 / relations 6 / relation_endpoints 14 / unique_relation_sets 1（#704）/ adjudications 4 / expert_referrals 4（#71–#74）/ export_snapshots 1（#902）。
- **并发**：TC-UC12-12 ⑤ 需同 key 两个并发请求（同一 app/连接池或等价并发），断言恰一个 `replayed:false`、另一个 `replayed:true`、幂等/唯一集/快照各 1 行；并发子例单独运行、带超时，失败不得自动重试掩盖竞态。
- **lint/依赖规则**：根级 `eslint.config.js`（flat config）覆盖 `tests/` 与 `server/`（`eslint --config ../eslint.config.js . ../server`，只读执行，不改业务文件）；`dependency-cruiser` 按设计 §3.4 表 3-3 与 ADR-02/05/06：DAG `kernel/domain ← guide ← task ← annotation ← adjudication ← export`、`teaching` 仅 `guide/domain/annotation` 只读端口、`adjudication` 不直接 import `annotation/repo` 或不写 `unique_*/relations/propositions` SQL、`api` 层 0 条 SQL、仅 WorkflowPort 写 `tasks/task_documents` 状态列、domain 不依赖 `mysql2/express/db`。P1 仅对既有 `server/routes` 出报告（warning），P2 模块目录建立后转 error。
- 覆盖率不设硬阈值；质量门 = “26 条 TC 全部执行且 0 skip + 依赖规则 0 违规 + lint 0 error + 有实跑证据（含 MySQL 版本/DDL 源原文）”。

## 4. 分期计划与验收标志（对齐设计 §8.1 表 8-1）

| 阶段 | qa-verify 交付 | 阶段验收标志 |
|---|---|---|
| **P1 数据模型与基础设施** | `tests/package.json` + 目录骨架 + `tests/README.md`/`GAPS.md`；测试库引导（`argument_annotator_v2_test`、`schema_v2.sql` 27 表、版本/库名/模式校验）；`tests/db/{ddl.test.js,constraints.test.js}`（门禁调用 db 脚本）；`tests/db/fixtures.js` loader；`/health` 探活（子进程）；ESLint/dependency-cruiser 基线；CI 双 job 骨架（`backend-test` + `frontend`） | 有凭据时 `node tests/db/bootstrap.js` 建 27 表成功并输出 `DDL source`；`npm --prefix tests run test:db` 全绿（db 交付 55 例：正向夹具 8 + N1–N13 16 + ①–⑫ 23 + `REF-*` 4 + `JSON-0..JSON-3` 4，errno 对齐 db 清单）；错误库名/MySQL<8.0.16/MariaDB/sql_mode 缺 STRICT 中止；确认未触碰 `argument_annotator`/`argument_annotator_v2`；lint/depcruise 出报告；CI 可跑。**无凭据时：GAP-001 BLOCKED-CREDENTIALS，交付标“已写未跑”，不写通过**。**2026-12-31 P1 实跑（已达成，本机 MySQL 26.7.0）**：`db:bootstrap` exit 0 `tables=27/27`（`DDL source: database/schema_v2.sql sha256=5f53fc12…`）；`test:db` 35 项全绿（guard 12 / constraints 6＝db 脚本 55/55 `ALL_PASS` / ddl 10 / fixtures 7）；`test:unit` 12 文件 **146 pass**；`test:contract` 7 项（ESLint/depcruise 规则自检）；`lint` 0 error / 134 warnings（旧代码基线）；`depcruise` 0 error / 0 warning / 1 info（93 modules / 163 deps）；`npm --prefix frontend test` 81 pass / 2 todo、`run check` 0 失败。**未启用（不计通过）**：`test:integration`、`test:e2e`（0 文件，GAP-009）；`test:frontend`（P4）；CI 远端待 push + 配置 Secret `CI_MYSQL_ROOT_PASSWORD` |
| **P2 状态机与服务层** | L1 单测验收（kernel 12 文件，`npm --prefix tests run test:unit`）；`tests/integration/{workflow,permission,idempotency,audit}.test.js`（HTTP+SQL）；旧接口 410 **P2 写路径批**契约测试；`/health` 旧信封断言；未知路由 404 kernel 处理器断言 | L1 全绿（**12 文件 146 pass 已于 2026-12-31 达成；60 码含 `GONE_USE_VERSIONED_ANNOTATION_API` 已入 kernel + `http.test.js`**）；15 个 DocEvent 正/负向经端点覆盖；9 态/11 态投影、账号级权限、审计 10 事件映射、幂等/乐观锁断言通过；P2 写路径 410 批次按前端清零就绪启用（4 个 `GONE_*` + 旧 annotations 写路径新码，`bizCode` 直接精确断言）；未启用批记 GAPS（GAP-009），不 skip；depcruise 对 modules/kernel/domain 转 error |
| **P3 裁定硬校验/权限/快照/导出** | `tests/e2e/uc12/TC-UC12-01…17.test.js`（23 条含子例与 /a–/g）、`tests/e2e/uc11/TC-UC11-10.test.js`、`tests/e2e/uc14/TC-UC14-12/13.test.js`；权限/审计/幂等/并发/修订重绑专项；契约测试补 P3 批（`POST /exports`、`GET annotations/final/review` 410、`/exports` 静态不可访问、保留路由统一信封、未知路由 404）；SQL 与依赖规则检查 | 26 条 TC 全部执行通过（0 skip）；每条均有 HTTP+DB 断言；权限 403、审计 10 事件映射、幂等重放/异 hash、BR-82 重绑、导出一致性、TC-16/17g 形状通过；P3 410 批全部命中且读路径不在 P2 提前 410；`/health` 切统一信封；`/exports` 静态不可访问；dependency-cruiser 0 违规、api 0 SQL；`finalVersion.js`/`utils/response.js` 移除后无引用 |
| **P4 教学与前端收尾** | `tests/e2e/teaching/`（UC-16～18 关键判据：机器只出差异不判对错、跨班隔离、双轨复评、生产/教学表隔离）；`tests/frontend/charIndex.test.mjs`（ESM 共享向量对齐）；执行 `npm --prefix frontend test`/`check`/`build`；P4 可选缓存 28 表校验；补齐 `tests/GAPS.md` 与最终证据包 | 教学数据不进入生产表；student/teacher 越权 403 且有 `ACCESS_DENIED` 审计；前端自测与 L5 向量对齐通过；`npm --prefix frontend run build` 产物 `frontend/dist` 可访问；可选缓存启用后 28 表通过；GAPS 最终状态清零或全部有 owner 结论；手测按 `docs/specs/frontend-dev.md §6` 逐项登记，不写“计划手测=通过” |

### 4.1 P3 实跑记录（2026-12-31 收尾，已达成）

- 环境：Node `v24.18.0`；MySQL `26.7.0`（`MySQL Community Server - GPL`，`@@sql_mode` 含 `STRICT_TRANS_TABLES`）；测试库 `argument_annotator_v2_test`；
  DDL 源 `database/schema_v2.sql` sha256 前 8 位 `5f53fc12`；凭据仅走本地被忽略的 `tests/.env`（不打印、不提交）；全串行。
- `npm --prefix tests run db:bootstrap` → exit 0，`tables=27/27`。
- `npm --prefix tests run test:unit` → **146 pass / 0 fail / 0 skip**（L1 12 文件未回退）。
- `npm --prefix tests run test:db` → **41 pass**（bootstrap-guard 12 + constraints 6（db 脚本 55/55 `ALL_PASS`）+ ddl 10 + fixtures **13**（基线 7 + P3 变体 6））。
- `npm --prefix tests run test:integration` → **44 pass**（audit 6 + idempotency 8 + permission 11 + workflow **19**；P3 新增 E11/E09/E15/E04/E05/E06 重锁/多文书投影/EXPORT 幂等）。
- `npm --prefix tests run test:contract` → **51 pass**（static-rules 7 + http-probe 11 + legacy-410 33）。
- `npm --prefix tests run test:e2e` → **42 pass / 0 skip**（26 个 TC 文件：UC-12 01/02/03/04a/04b/04c/05a/05b/06/07a/07b/08/09/10a/10b/11/12/13/14a/14b/15/16/17 + UC-11-10 + UC-14-12/13；含 TC-UC12-12⑤ 并发同 key 单跑、TC-UC12-13 ⑤ 修订后 ADOPT-only 回归）。
- `npm --prefix tests run lint` → **0 errors / 33 warnings**（warnings 全为 `server/` 旧路由基线）；`depcruise` → **0 errors / 0 warnings / 1 info**（91 modules / 143 deps）。
- `npm --prefix frontend test` → **148 pass / 2 todo**；`npm --prefix frontend run check` → **55 文件 / 0 失败**。
- 未达成/未覆盖：GAP-010（并发测试库风险）、GAP-016②/GAP-018（文档文案）、CI 远端未触发、P4（T11/T12）；
  **GAP-024/GAP-025 已在最终复核关闭**（E06 回归 + TC-UC12-13 ⑤ 回归，见上文修订记录）；明细见 `tests/GAPS.md` §4。

## 5. 交付物清单与文件组织

```text
tests/
├─ package.json                 # 脚本（见下；devDependencies 见 §3 选型与运行约定）
├─ README.md                    # 运行前提、环境变量、测试库/DDL 源说明、命令
├─ GAPS.md                      # 缺口清单（qa 唯一维护，列与状态见 §6.3）
├─ config/env.js                # 读 TEST_DB_* / TEST_BASE_URL；TEST_DB_NAME 默认 argument_annotator_v2_test；库名/连接强校验 + 版本/sql_mode 判定
├─ scripts/require-tests.js     # 空套件守卫：0 匹配文件 → 打印「未启用 / 不计通过」并非 0 退出（避免 node --test 0 文件的假绿）
├─ helpers/db.js                # 连接池、truncateBusinessTables、只读测试库断言工具、受保护库元数据快照（只读 information_schema）
├─ helpers/http.js              # 子进程探活（P2 前）/ 进程内 loadApp() + supertest(createApp({pool}))（P2 起，需 B5 导出契约）、登录取 token
├─ helpers/assert.js            # 统一信封 + traceId 断言、审计 (event_type, action, result) 映射单点、VO/ValidationIssue/DiagramCheckReport 断言
├─ db/bootstrap.js              # 校验版本/sql_mode/库名 → 重建库 → 执行 schema_v2.sql（+--with-cache 可选缓存）→ 输出表数与 DDL source；CLI db:bootstrap / db:reset
├─ db/ddl-source.js             # 读 database/schema_v2.sql（唯一真源，无过渡源）并替换库名 token；解析表名/哈希
├─ db/ddl.test.js               # 表数 27（P4 可选 28）、DDL 与库内 CHECK/FK/UNIQUE/STORED 生成列双向比对、种子
├─ db/constraints.test.js       # 门禁：python database/fixtures/run_constraint_tests.py（env 传 MYSQL_* + TEST_DB_NAME），按退出码/ALL_PASS/合计行/项数≥55/errno 集合判定
├─ db/bootstrap-guard.test.js   # 库名强校验 / 版本与 sql_mode / 缺凭据与非法库名的 CLI 非 0 退出（不连库）
├─ db/fixtures.js               # 重建测试库 → 00_seed_base.sql + a/a_prime/b/c_base(+ variant/extra) → 固定 ID 映射 + users 回读 → cleanup()
├─ db/fixtures.test.js          # 基线 A/A′/B/C 表 7-0 固定 ID 与行数 + cleanup 回 schema+seed + 两次 setup 互不影响
├─ fixtures/ids.js              # 期望常量（ID、口令常量、期望计数、基线文件名；不含 SQL 行数据）
├─ unit/domain/{charRange,overlapPolicy,mappingPolicy,relationKey,relationValidator,diagram,granularity}.test.js  # kernel-domain 落位
├─ unit/kernel/{http,tx,identity,audit,snapshot}.test.js  # kernel-domain 落位
├─ integration/{workflow,permission,idempotency,audit}.test.js   # P2 起（当前 0 文件 → 守卫非 0，GAP-009）
├─ contract/static-rules.test.js # P1 已交付：ESLint/depcruise 规则自检（api 0 SQL、domain 纯规则层、非 WorkflowPort 写状态列、跨模块端口）
├─ contract/legacy-410.test.js  # BE-Q2 14 行清单、分批、replacementEndpoints、保留路由不 410（P2 起）
├─ contract/http-probe.test.js  # /health（P1–P2 旧信封 / P3 统一信封）、未知路由 404、/exports 静态下线（P3）（P2 起）
├─ e2e/uc12/TC-UC12-01.test.js … TC-UC12-17.test.js（23 条，含 04a/b/c、05a/b、07a/b、10a/b、14a/b）
├─ e2e/uc11/TC-UC11-10.test.js
├─ e2e/uc14/TC-UC14-12.test.js、TC-UC14-13.test.js
├─ e2e/teaching/                # P4：TC-UC16-03/04/05/06/07、TC-UC17-01/02/04/07/08、TC-UC18-01/02/03/04、teaching-boundary（15 文件/46 项）
├─ frontend/charIndex.test.mjs  # P4，ESM，import '../../frontend/domain/charIndex.js'；与 tests/unit/domain/charRange.test.js 同源共享向量 + BE CharRange 逐项比对 + legacy-docs 旧文书回归（6 项）
└─ acceptance/manual-checklist.md、evidence-P{1..4}.md  # 手测检查表（步骤引用 frontend spec §6；浏览器真机手测未执行如实标注）与阶段证据（P4 已交付）
eslint.config.js                # 根级 flat config（tests + server 只读）
.dependency-cruiser.cjs         # 根级依赖规则
.github/workflows/ci.yml        # 双 job：backend-test（Node 24 + MySQL service）与 frontend（Node 20）
```

- 命名规则：测试文件与 `test()`/`describe()` 名称必须包含 TC 原编号（如 `TC-UC12-04a`、`TC-UC14-13`），一 TC 一文件或一 describe 块；子例（04a/b/c、05a/b、07a/b、10a/b、14a/b）独立成条、不合并；参数化子例 `TC-UC12-17` 用子测试名 `TC-UC12-17/a` … `/g` 并在汇总中逐项列出；spec reporter 输出可 grep 到 TC 编号。
- `tests/package.json` 脚本（cwd=`tests/`；**2026-12-31 P1 实跑修正**：Node 24/Windows 下 `node --test <目录>` 会报 `Cannot find module ...\tests\unit`，故改用引号包裹的 `**` glob；`node --test` 传 glob 在 0 个匹配文件时退出码为 0（会假绿），故每个套件脚本前置 `scripts/require-tests.js` 空套件守卫：0 文件 → 打印「未启用 / 不计通过」并**非 0 退出**；`lint`/`depcruise` 先 `cd ..` 把 basePath 设为仓库根）：

```json
{
  "scripts": {
    "test:unit": "node scripts/require-tests.js test:unit \"unit/**/*.test.js\" && node --test --test-concurrency=1 \"unit/**/*.test.js\"",
    "test:db": "node scripts/require-tests.js test:db \"db/**/*.test.js\" && node --test --test-concurrency=1 \"db/**/*.test.js\"",
    "test:integration": "node scripts/require-tests.js test:integration \"integration/**/*.test.js\" && node --test --test-concurrency=1 \"integration/**/*.test.js\"",
    "test:contract": "node scripts/require-tests.js test:contract \"contract/**/*.test.js\" && node --test --test-concurrency=1 \"contract/**/*.test.js\"",
    "test:e2e": "node scripts/require-tests.js test:e2e \"e2e/**/*.test.js\" && node --test --test-concurrency=1 \"e2e/**/*.test.js\"",
    "test:frontend": "node scripts/require-tests.js test:frontend \"frontend/**/*.test.mjs\" && node --test --test-concurrency=1 \"frontend/**/*.test.mjs\"",
    "test": "npm run test:unit && npm run test:db && npm run test:integration && npm run test:contract && npm run test:e2e",
    "db:bootstrap": "node db/bootstrap.js",
    "db:reset": "node db/bootstrap.js --reset",
    "lint": "cd .. && eslint --config eslint.config.js tests server",
    "depcruise": "cd .. && depcruise --config .dependency-cruiser.cjs server"
  }
}
```

  `test:frontend` 于 P4 启用（不并入 `test` 默认链，避免 P1–P3 空目录/跨包依赖误报）；`npm --prefix tests run <script>` 均可从仓库根执行。未安装依赖时 L1 可等价 `node --test --test-concurrency=1 "tests/unit/**/*.test.js"`（仓库根；**不要**用 `node --test tests/unit/`，目录参数在当前 Node/Windows 报 `Cannot find module`）。`npm test` 链在 P1 会停在 `test:integration`（无文件 → 守卫非 0 退出），属有意行为，不把未启用写成通过。

## 6. 现状下可立即编写 vs 需等实现（缺口清单）

### 6.1 现状

**现在就能写（无凭据可写但部分需凭据才可跑）** —— **P1 已全部交付并实跑（2026-12-31）；P2 追加项见下**：
- **P3 已交付并实跑（2026-12-31 收尾）**：T8 P3 批（#10–#13 在六批下 410、未启用 404、#7 旧裁定路由 404、`/health` 与保留路由统一信封、`/exports` 静态下线、admin 403、`.env.example` 六批）、T7 剩余 L2（E09/E15/E11/E04/E05、多文书 9/11 态投影、EXPORT 幂等）、T9 全量 23 条 UC-12 TC、T10（`TC-UC11-10` 14 字段 VO、`TC-UC14-12/13` 导出/下载/权限/未就绪）、`tests/helpers/adjudication.js`、夹具 loader 自包含变体与 4 个 P3 变体断言；**P3 实跑：`db:bootstrap` exit 0、`test:db` 41、`test:unit` 146、`test:integration` 43、`test:contract` 51、`test:e2e` 41（0 skip）、`lint` 0 error/32 warnings、`depcruise` 0 error/0 warning/1 info、`frontend test` 148 pass/2 todo、`frontend check` 55 文件 0 失败**；关闭 GAP-003/004/008/009/014/015/017/026，新增 GAP-024/025。
- **P2 已交付并实跑（2026-12-31 收尾）**：`tests/helpers/case.js`（L2/L3 用例夹具外壳）、`tests/integration/{workflow,permission,idempotency,audit}.test.js`（38 项）、`tests/contract/{legacy-410,http-probe}.test.js`（31 项，含 `static-rules` 共 38 项）、`tests/e2e/uc12/` 的 P2 范围 7 个 TC 文件（11 项）；`test:integration` 38/38、`test:e2e` 11/11、`test:contract` 38/38 全通过（详见 `tests/GAPS.md` §3）。P3 全量 TC 与 UC-11/UC-14 E2E 仍待夹具与接口（GAP-009/014）。
- 测试工程骨架：`tests/package.json`、`tests/README.md`、`tests/GAPS.md`、`tests/config/env.js`、`tests/scripts/require-tests.js`、`tests/helpers/{db,http,assert}.js`、`tests/db/{bootstrap,ddl-source,fixtures}.js`、`tests/db/{bootstrap-guard,ddl,constraints,fixtures}.test.js`、`tests/fixtures/ids.js`、`tests/contract/static-rules.test.js`（`tests/unit/{domain,kernel}/.gitkeep` 未建：kernel 的 12 个 L1 文件已先落位）。
- 测试库生命周期与 DDL 门禁：`tests/db/ddl-source.js`/`bootstrap.js`/`ddl.test.js`（27 表双向比对）；`tests/db/constraints.test.js` 门禁适配（调用 `database/fixtures/run_constraint_tests.py`，55/55 `ALL_PASS`）。
- 静态质量门：根级 `eslint.config.js` / `.dependency-cruiser.cjs` / `.github/workflows/ci.yml` 双 job 骨架（P1 仅报告，`tests/contract/static-rules.test.js` 自检规则能检出违规样本）。
- L1 运行入口：`test:unit`（kernel 12 文件已齐，146 pass；零依赖无需 `npm install`）。
- `/health` 子进程探活（仅确认服务可启动；旧信封只断言 HTTP 200 + `code===0`，`helpers/http.js#probeHealth`）。
- 前端 L5（P4）与手测检查表模板：等 `frontend/domain/charIndex.js` 导出稳定后写 `tests/frontend/charIndex.test.mjs`；`tests/acceptance/manual-checklist.md` 按 `docs/specs/frontend-dev.md §6` 列条。

**需等实现/交付（记入 `tests/GAPS.md`）**
1. ~~`database/schema_v2.sql` 与 `database/fixtures/`（含 `run_constraint_tests.py`）~~ **已交付**（2026-12-31 实跑，GAP-005 CLOSED；过渡源 `_gen/_ddl_check.sql` 按本 spec 不再使用）。
2. ~~MySQL 测试凭据与环境~~ **已提供并实跑**（本机 `127.0.0.1:3306` = MySQL `26.7.0`，`@@version_comment="MySQL Community Server - GPL"`，`@@sql_mode` 含 `STRICT_TRANS_TABLES`；GAP-001 CLOSED；CI 用 `mysql:8.4`，需 Secret `CI_MYSQL_ROOT_PASSWORD`）。
3. `server/app.js` 导出 `app`/`createApp` 且 require 不 listen（B5 已冻结，P2 落地）；`server/db.js` 默认 `DB_NAME='argument_annotator_v2'`；`DB_HOST/PORT/USER/PASSWORD` 沿用。
4. ~~kernel `GONE_USE_VERSIONED_ANNOTATION_API` 第 60 码~~ **已补入**（`server/kernel/http/errors.js` 410 组 + `tests/unit/kernel/http.test.js` 断 410；GAP-002 CLOSED）；`X-Trace-Id`、`notFoundHandler`/`errorHandler` 与 `kernel/http` 已落地，P2 起未知路由 404/500；P3 保留路由统一信封、`/health` 统一信封（GAP-004）。
5. `server/modules/*/{api,service,repo,domain}`、`kernel/*`、`domain/*` 落地（kernel 5 子包与 domain 已到位，`modules/*/api` 骨架已出现）；**kernel 12 个 L1 文件已齐**（GAP-012 CLOSED）。
6. 表 7-1 涉及的全部接口（BE-Q1 已冻结清单）：任务 CRUD/E01/terminate/reset、`…/members`、`proposition-versions/*`、`relation-versions/*`、`proposition-adjudication/*`、`relation-adjudication/*`（含 expert-referrals/proposition-revisions/diagram）、`/tasks/:taskId/exports`、`/exports/:exportId/download`、`/tasks/:taskId/documents/:documentId/result`、`PUT /admin/users/:id/can-export`、指南写/读、教学 P4 等。
7. 旧接口 410 分批启用（BE-Q2 14 行；P2 写路径批、P3 导出/读路径批、P4 教学）；P3 `/exports` 静态目录移除、`utils/response.js`/`finalVersion.js` 清除。（第 60 码已就绪，旧 annotations 410 批的 `bizCode` 可从 `null` 占位切到 `GONE_USE_VERSIONED_ANNOTATION_API`。）
8. 审计 10 事件（9 类业务 + `ACCESS_DENIED`）写入点（现仅 3 处旧列）、`audit_logs` 新列路由改造与 db 切表同批；幂等表/只读快照机制（`kernel/audit`/`kernel/snapshot`/`kernel/identity` 已落地，待 service/端点接线）。
9. `teaching_*`（P4）与前端 `api/domain/charIndex/views/components` 拆分、Vite 构建；`database/fixtures/legacy-docs.sample.json` **已交付**（3 份旧文书回归样例，`documentId` 9001–9003；其 id 与 DB 夹具 `#101..#105`/`#301..#303` 不通用）。
10. 夹具与字符索引已落（db 2026-12-31 交付并实跑）：`00_seed_base.sql` 固定补 user #31（roles `['annotator','adjudicator']`、`can_export=0`、口令 `test123456`；A/A′/B 无成员行；`c_base.sql` 写 #31 `member_role='ANNOTATOR'`）→ K13/GAP-006 CLOSED；`documents #1` `text_length_utf16=33`（原 27 为笔误）；**R-DB-01 已裁：`propositions #1001` `[4,13)`（`slice(4,13)==='，被告应当支付欠款'`），原 `[4,12)` 废弃**；`documents #2` `text_length_utf16=16`、`propositions #1002 [5,15)`；TC-14a 设计示例路径 `documents/500` 仍按夹具映射 `documentId`（#1）调用（K14/GAP-008 待确认）。

### 6.2 与 docs 的接口（证据包与手测）

- **qa 不编辑任何 docs 文件**；docs 只读 `tests/`、不执行测试命令；docs 负责回填 `<用例>/06_追溯矩阵.md`（测试列填 TC 编号，未落地写“待测试落地”，不填手测路径）。
- **每阶段/每批证据包（按 DOC-Q5，Markdown 表格，纯文本给出；命令/版本/库名/DDL 源保持脚本输出原文）**：
  - 批次标题：日期、对应分期/UC、代码版本或提交说明；
  - 执行环境：Node 版本；MySQL `SELECT VERSION()` 实值；测试库 `argument_annotator_v2_test`；DDL 源与 sha256 前 8 位；环境变量只写名称不写凭据；
  - 命令：实际完整命令（如 `npm --prefix tests run test:unit|test:db|test:integration|test:contract|test:e2e|lint|depcruise`、`npm --prefix frontend test|run check|run build`）；
  - 结果：pass/fail/skip 数、退出码、失败 TC 编号与错误码、报告/日志/截图路径；
  - TC 映射表：`TC 编号 | UC | RID-Fx-nn / BR-xx | 测试文件:行 | 状态（PASS/FAIL/SKIP/未落地） | 备注`；
  - GAPS 摘要：`GAPS 编号（tests/GAPS.md:行） | 缺口说明 | 影响 UC/TC/RID | 原因（环境/未实现/待确认） | 计划与是否阻断`；
  - 明确“未验证/未覆盖”范围；未实跑不提供“通过”数字，写“未运行 + GAPS 编号 + 阻塞原因”；不把带 FAIL/SKIP 的环境说成通过。
- **手测**：唯一来源 `docs/specs/frontend-dev.md §6`（P1–P4 手测路径、字符索引/图示/角色权限验证点）；引用写法固定为“步骤见 `docs/specs/frontend-dev.md` §6；执行结果以 qa-verify 报告与前端提交说明为准”。qa 可在 `tests/acceptance/manual-checklist.md` 维护逐项检查表（`步骤 / 前置（测试库 + 基线/造数）/ 预期（对齐 §6 原文）/ 实际 / 结果(PASS|FAIL|N/A) / 证据路径 / 执行人 / 日期`），但不作为第二来源、不改写 §6；证据写 `tests/acceptance/evidence-P{阶段}.md`。手测仅作阶段验收补充，不替代 TC 自动化 pass 声明，不把“计划手测”写成“已通过”。
- **前端协作边界**：`frontend/package.json`、`frontend/tests/*.test.mjs`（含 `charIndex.test.mjs`、`http.test.mjs`、`api.test.mjs`、`mock.test.mjs`）、`frontend/scripts/check.mjs` 归 frontend-dev；qa 只执行 `npm --prefix frontend test`、`npm --prefix frontend run check`、P4 `npm --prefix frontend run build`；L5 的 `tests/frontend/charIndex.test.mjs` 只做 FE↔BE 共享向量对齐与旧文书回归，不复制前端单测。`?mock=1`（URL 或 `localStorage.laas_mock=1`，`?mock=0` 关闭，默认关）仅作演示兜底；qa 的 E2E/契约/手测一律 mock 关闭、走真实后端 + 测试库；mock 走查结论不记 TC 通过，只在 GAPS 写“mock 走查（不计通过）”。`data-testid` 以 `docs/decisions/answers/frontend-dev.md` FE-Q2 §6 与前端每阶段交付清单为准（区域前缀 `login-*`、`nav-<view>`、`task-*`、`prop-*`、`rel-*`、`adj-*`（命题裁定）、`reladj-*`（关系裁定）、`graph-*`、`export-*`、`result-*`、`teach-*`、`dialog-*`、`error-banner`、`empty-state`、`toast`、`mock-banner`；动态项 `task-row-<taskDocumentId>`、`prop-item-<propCode>`、`rel-item-<relCode>`、`adj-item-<key>`、`graph-node-<key>`）；qa 如需额外定位属性（如 `data-biz-code`/`data-trace-id`/`data-target-key`）提清单由 frontend 落。

### 6.3 `tests/GAPS.md` 约定（qa 唯一维护，docs 只读）

- 表列：`编号 | 缺口说明（含受影响 TC/UC/RID 与层级） | 依赖 owner | 发现日期 | 状态 | 关闭日期/依据`。
- 状态词固定：`OPEN`、`BLOCKED-CREDENTIALS`、`BLOCKED-BACKEND`、`BLOCKED-DB`、`PENDING-CONTRACT`、`CLOSED`；`skip`/`todo`/未运行一律在 GAPS 体现，不写成通过；每阶段结束同步 team-lead 与 owner。
- 初始种子（P1 T1 建文件时写入；**2026-12-31 P1 收尾状态见 `tests/GAPS.md`**：GAP-001/002/005/006/007/011/012 **CLOSED**，GAP-003/004/008 PENDING-CONTRACT，新增 GAP-009（integration/e2e 无测试文件）与 GAP-010（共享测试库并发重建）为 OPEN）：
  - `GAP-001 | MySQL 测试实例凭据未提供（TEST_DB_*；≥8.0.16）；阻塞 bootstrap/test:db/test:integration/test:e2e/fixtures 运行 | team-lead/用户 | 2026-12-28 | CLOSED（2026-12-31） | 凭据到位并实跑（本机 26.7.0 / `STRICT_TRANS_TABLES`）`
  - `GAP-002 | GONE_USE_VERSIONED_ANNOTATION_API 未入 kernel BIZ_CODE_HTTP（59 码表）与 http.test.js；阻塞旧 annotations 410 批 #5/#6/#11–13 启用与精确断言 | kernel-domain | 2026-12-28 | CLOSED（2026-12-31） | kernel 已补第 60 码（410）并同步 `http.test.js`，`test:unit` 146 pass`
  - `GAP-003 | TC-16 issues[0].action/reason 为 BE-Q3 冻结的服务层扩展字段（非表 6-4b ValidationIssue 基字段）；主判据不依赖，扩展字段断言集中 helpers/assert.js | backend-modules | 2026-12-28 | PENDING-CONTRACT | P3 实跑通过后关闭`
  - `GAP-004 | /health 与旧保留路由 P1–P2 仍旧信封（仅断言 HTTP 200 + code===0）；P3 切统一信封后再补 bizCode/traceId 断言 | backend-modules | 2026-12-28 | PENDING-CONTRACT | P3 切统一信封并实跑后关闭`
  - `GAP-005 | database/schema_v2.sql 尚未交付时 P1 过渡读 _gen/_ddl_check.sql（并替换库名）；与正式源 27/28 表口径可能偏差 | db-migration | 2026-12-28 | CLOSED（2026-12-31） | 正式源与夹具已交付并实跑（27 表 / 55 例 `ALL_PASS`），过渡分支按本 spec 废除`
  - `GAP-006 | 00_seed_base.sql 仅含 #8/#11/#12/#21/#99，缺 user #31（TC-07b/08 需要） | db-migration | 2026-12-28 | CLOSED | 2026-12-31 实跑确认 00_seed_base 补 user #31（roles ['annotator','adjudicator']，A/A′/B 无成员行，c_base 写 #31 ANNOTATOR 成员行）`
  - `GAP-007 | frontend/package.json test/check 脚本未交付前（应 P1 T6 交付），CI frontend job 记“未启用” | frontend-dev | 2026-12-28 | CLOSED（2026-12-31） | 脚本已交付并实跑（`test` 81 pass/2 todo、`check` 20 文件 0 失败），CI `frontend` job 已启用`
  - `GAP-008 | TC-14a 设计示例路径 documents/500 与 db 夹具 documents #1 不一致；qa 以夹具映射 documentId 调用 | db-migration/team-lead | 2026-12-28 | PENDING-CONTRACT | 口径确认后关闭（不影响 409 状态守卫断言）`
  - 其余（`database/fixtures/` 文件名/拆分最终以 db 交付说明为准、P2/P3 接口分批未就绪、读路径 410 在 P3 前保留、TC 专有夹具追加等）按实际发现动态登记（P1 新增 GAP-009/010/011/012，其中 GAP-011/012 于 2026-12-31 关闭）。

## 7. 风险、假设与已裁决/待确认

| # | 状态 | 内容 | 断言/处置 |
|---|---|---|---|
| K1 | 已裁决（2026-12-28） | 审计 `result` 映射：按 I-10 + 代码 6-1 + BE-Q4 4.6（401/403→`ACCESS_DENIED/DENIED`；`CONFLICT_PENDING_ITEMS`→`REJECTED`；422/500→业务事件/`FAILED`；其余 409→业务事件/`DENIED`；成功同事务 `SUCCESS`；标注类不写业务审计）；残留 §7.1 S2/S12 文案由 docs 回写 | 按 §2.5-C 与 TC 表逐项断言；`action` 精确断言（`relation.adjudication.submit/rejected/draft/revise-propositions/diagram`、`access.denied`、`expert.referral.*`、`export.create/download`、`result.view`、`proposition.adjudication.*` 等）集中在 `helpers/assert.js` 单点映射；不迁就实现 |
| K2 | 已裁决（2026-12-28） | `ValidationIssue` 已含 `itemKey/field/minLength/actualLength`；`VALIDATION_TARGET_UNKNOWN` 已注册 422；TC-16 `issues[0]` 的 `action/reason` 为 BE-Q3 冻结扩展（固定值 `'AUTO_PASS'`/`'must be empty'`）；TC-17g `field:'action'`,`action:'RESOLVE_RELABEL'` | TC-11/17 按 `ValidationIssue` 精确断言；TC-16 主判据 `422 + VALIDATION_ACTION_NOT_ALLOWED + itemKey`，扩展字段按 BE-Q3 断言并 GAP-003 跟踪；DB `chk_item_autopass` 3819 作 L0 兜底 |
| K3 | 已确认（2026-12-28） | `AdjudicationItemInput.action` 含 `EXPERT_RESOLVED`（表 6-4b 与 DDL 一致） | TC-10b ⑤ 可按含 `EXPERT_RESOLVED` 项执行 |
| K4 | 已确认（2026-12-28） | TC-UC11-10 固定 `baseVersion:1` 且草稿规则同 UC-12（首次 PUT draft `baseVersion:0`，提交要求已有草稿）；多步用例（09/10b/15/UC14-12）为状态推进 | 多步用例写显式前置步骤；TC-15/UC14-12 用 `c_tc_uc12_*` 或串行 HTTP 重建 TC-03 终态，不跨用例共享状态 |
| K5 | 环境阻塞（保留；其余已裁决） | MySQL ≥8.0.16 实例与凭据待用户提供（本机 8.4.9 已安装有 round6 记录；3306 `MySQL267` 26.7.0 未验证）；测试库 `argument_annotator_v2_test`；db 脚本 `MYSQL_*` 默认 `127.0.0.1/3306`，qa `TEST_DB_*`；CI `mysql:8.4` | 凭据走环境变量/Secrets，不提交；缺失时 DB 类脚本非 0 退出 + GAP-001；引导脚本校验版本/模式/库名并中止；不把低版本/旧库结果写通过 |
| K6 | 已确认（2026-12-28） | `tests/package.json` 新增 devDependencies（`supertest`/`mysql2`/`bcryptjs`/`eslint`/`dependency-cruiser`），需 npm 网络；L1 零依赖；夹具用户哈希由 `00_seed_base.sql` 提供（`test123456`），不依赖 qa 生成 | 联网 `npm --prefix tests install`；离线时以本地 `node_modules` 为准并记 GAPS；CI `backend-test` job 安装，`frontend` job P1–P3 零依赖不安装 |
| K7 | 已确认（2026-12-28） | L4/L5 依赖 backend/frontend 的模块拆分、`createApp` 导出（B5）与 P4 页面结构；BE-Q1～BE-Q4/KD-Q1 已冻结接口与目录 | P1 不阻塞；P2 起用 `createApp({pool})`/导出 `app`；目录/端口名以设计 §3.2、表 3-3 与 BE-Q4 2 为准 |
| K8 | 已确认（2026-12-28） | 命名已统一（`importDocument`/`correctReason`、`saveRelationDraft`、`DiagramLayoutRepo` 归 annotation）；kernel 导出名按 KD-Q3 3.2 | L2/L3 只走 HTTP，不依赖内部名；L1 import 以 KD-Q3 为准，qa 不改 kernel 测试 |
| K9 | 已确认（2026-12-28） | TC-UC12-12 ⑤ 双并发同 key 依赖 `lockTaskDocument` 行锁 + 唯一索引 | 并发子例单独运行、带超时、不自动重试；断言“恰一个 `replayed:false`、另一个 `replayed:true`、幂等/唯一集/快照各 1 行” |
| K10 | 已确认（2026-12-28） | 目标 MySQL 8.0.16+（CHECK/STORED 生成列自 8.0.16 强制生效；实跑记录仅 8.4.9） | bootstrap 启动校验版本并拒绝 MariaDB/<8.0.16；sql_mode 需含 `STRICT_TRANS_TABLES`（缺列 1364）；不写“8.0.16 实测” |
| K11 | 已确认（2026-12-28） | CI 平台默认 GitHub Actions；本地 npm scripts 为唯一入口 | `.github/workflows/ci.yml` 双 job：`backend-test`（Node 24 + `mysql:8.4` service，Secrets，bootstrap + 各 test + lint + depcruise）与 `frontend`（Node 20；P1–P3 `npm --prefix frontend test` + `run check` 无安装；P4 `npm --prefix frontend ci` + test + check + build）；CI 仅作壳，本地命令等价 |
| K12 | 已裁决（2026-12-28）；**第 60 码已落（2026-12-31）** | `PropositionAdjudicationResultVO` 14 字段（BE-Q3）取代表 6-4b 未列字段；旧 annotations 410 bizCode 已裁决为第 60 码 `GONE_USE_VERSIONED_ANNOTATION_API`（410），**kernel 已补入 `BIZ_CODE_HTTP` 410 组并同步 `http.test.js`（GAP-002 CLOSED）**；4 个既有 `GONE_*` 与 14 行清单/批次见 BE-Q2 | TC-UC11-10 按 14 字段 + DB 回查断言；410 按 §2.5-E 分批与精确 `bizCode`（第 60 码可直接精确断言，不再占位）；不 skip/不计通过 |
| K13 | 已确认并关闭（2026-12-28，db 已落） | 夹具缺 user #31（TC-07b/08 需要）：db 已确定 `00_seed_base.sql` 固定补 user #31（roles `['annotator','adjudicator']`、`can_export=0`、口令 `test123456`；A/A′/B 不建成员行，A′ 下为 adjudicator 非成员供 07b；`c_base.sql` 写 #31 `member_role='ANNOTATOR'` 成员行供 08，不写双角色行） | 按 db `docs/specs/db-migration.md §6.3` / `docs/plans/db-migration.md T5` 与 `database/README.md` 落 loader/断言；GAP-006 关闭；TC-07b/08 可按 #31 执行，不得换用户 |
| K14 | 待确认（2026-12-28 复核新发现） | 设计 TC-14a 示例路径 `POST /tasks/88/documents/500/relation-versions/submit` 与 db 夹具 A 的 `documents #1` 不一致 | qa 以 `tests/db/fixtures.js` 的 documentId（#1）调用；GAP-008 跟踪，待 db/lead 确认（不影响 409 状态守卫断言） |

| K15 | **已关闭**（2026-12-31，backend 修复 + qa 最终复核；GAP-024） | E06 `PROPOSITION_FINALIZE_RELOCKED` 经 HTTP 不可达：E05 重开后文书为 `PROP_ADJ_SUSPENDED`，标注人 `PUT proposition-versions/current` 与 `POST proposition-versions/finalize` 曾均 409 | backend 已修：`PROPOSITION_EDITABLE_STATES` 增补 `PROP_ADJ_SUSPENDED`（挂起态存草稿不触发 E02）、`finalizePropositionVersion` 在挂起态 apply E06、`WorkflowPort` 按全员 FROZEN 决定回 `PENDING_PROPOSITION_ADJUDICATION`、裁定人续存草稿允许 `SUSPENDED→DRAFT`。qa 回归 `tests/integration/workflow.test.js`「E06 重锁」实跑通过（`test:integration` 44/44）；15/15 DocEvent 均经端点可达 |

## 8. 明确不做的事

- 不修改 `server/`、`frontend/`、`database/`、`docs/`、`prototype/`（含 `server/package.json`、`frontend/package.json`、`frontend/tests/`、`database/fixtures/`）；不改业务逻辑、不替实现方补接口；不复制 db 夹具/约束脚本（`run_constraint_tests.py` 仅以门禁方式调用）。
- 不运行或连接生产/开发库 `argument_annotator`、`argument_annotator_v2`；不执行 `database/reset.sql`；不写 `DROP DATABASE argument_annotator*`（仅允许对通过 `_test` 校验的库操作）。
- 不放宽或改写 TC 预期判据；不把失败/未实现用例标 `skip`/`todo` 计入通过；不吞并发/幂等测试失败；不把 mock 走查当后端验收证据。
- 不自造 TC/BR/RID/表/字段编号；引用以设计文档第 7 章、附录 B、用例追溯矩阵与 `docs/decisions/answers/*` 已裁决口径为准；不一致处记 GAPS 并报 team-lead/owner，不自行改口径。
- 本轮不写任何测试代码、不执行 git、不提交。
- 不负责性能压测（如 200 并发会话的基准，SRS 决策记录列为待甲方确认）、安全渗透、浏览器兼容性矩阵与视觉验收；Playwright 类前端自动化 E2E 不在本期门禁。

## 9. P4 实跑记录（2027-01-01，qa-verify；最终全量门禁）

- 环境：Node `v24.18.0` / npm `12.2.1`；MySQL `26.7.0`（`MySQL Community Server - GPL`，`@@sql_mode` 含 `STRICT_TRANS_TABLES`）；测试库 `argument_annotator_v2_test`（本轮 qa 独占）；
  DDL 源 `database/schema_v2.sql` sha256 前 8 位 `5f53fc12`；P4 教学 DDL `database/teaching_schema.sql`（15 张 `teaching_*`，与生产表零 FK 交叉）
  + 夹具 `database/fixtures/teaching_demo.sql`（纯数据 `INSERT IGNORE`：班级 #1/#2、成员 #1–#8、知识点 #1–#5）；凭据只走本地被忽略的 `tests/.env`（不打印、不提交）；**全部命令严格串行**。
- 实跑结果（退出码）：`db:bootstrap` **0**（`tables=27/27`）；`test:unit` **0**（150 pass）；`test:db` **0**（48 pass = P3 41 + P4 7）；
  `test:integration` **0**（44 pass）；`test:contract` **0**（53 pass = static-rules 7 + http-probe 13 + legacy-410 33）；
  `test:e2e` **1**（88 tests / **86 pass / 2 fail / 0 skip**；P3 26 文件 42 项全 pass，P4 教学 15 文件 46 项中 44 pass）；
  `test:frontend` **0**（6 pass）；`lint` **0**（0 errors / 31 warnings，`tests/` 0 problems）；`depcruise` **0**（0 errors / 0 warnings / 1 info，92 modules / 146 deps）；
  `npm --prefix frontend ci --no-audit --no-fund` **0**；`test` **0**（174 pass / 2 todo / 0 fail）；`run check` **0**（59 文件 / 0 失败）；`run build` **0**（`dist/index.html` 132.28 kB + `dist/assets/index-CYxVQSby.js` 412.70 kB）。
- P4 教学用例覆盖（HTTP + DB 双断言；每条独立 `setupTeaching()` → `cleanup()`）：
  - **TC-UC16-03/04/05/06/07**（组卷/标准答案 `TEACHER_NEW`+`REUSED_RESULT`/发布幂等/发布快照与班级隔离/下架归档）；
  - **TC-UC17-01/02/04/07/08**（角色与 class_id 越权矩阵/命题关系作答校验/机器差异只列不判 + 重放 + 次数上限/差异知识点定位与薄弱知识点/answerPolicy 可见性与复评反馈）；
  - **TC-UC18-01/02/03/04**（10% 差异度提示不阻断/复评双轨与统计口径/四维统计 + CSV·PDF 导出 + 422 + 越权/针对性练习）；
  - `teaching-boundary`：旧 `GET/POST /teaching/practice` → 未登录 401、带 token **404 `NOT_FOUND_TASK`**（非 410）；完整闭环**只写 `teaching_*`**（生产业务/结果表 0 变化、种子表不变、幂等仅 `PRACTICE_PUBLISH`、审计全为 `teaching_*` 实体且无 `task_id`/`task_document_id`）。
- 未通过（2 项，保留最小失败证据并暂停待 owner 修复；未改业务代码、未放宽断言、未 skip）：
  - **TC-UC16-03/3（GAP-028）**：`POST /teaching/practices` 无 `classId`/`externalClassId` → 实际 404 `NOT_FOUND_TASK` vs 期望 422 `VALIDATION_REQUIRED_FIELD_MISSING` `data.issues[0].field='classId'`；
    定位 `server/modules/teaching/service/index.js:942-948`（`&&` 恒 false 条件），owner backend-modules。
  - **TC-UC17-08/3（GAP-029）**：`GET /teaching/practices/:id` 学生 `mySubmissions[0].latestReview` 实际 `null` vs 期望最新复评对象；
    定位 `server/modules/teaching/service/index.js:1147`（`buildSubmissionDto(..., null)`），owner backend-modules；`GET …/submissions` 侧回显正确（`TC-UC17-08/2` 通过）。
- 观察（OPEN，不阻断）：**GAP-027** `RELATION_NESTING` 差异类型不可达（`machineDiff.js:97-111`/`:311-331` 判定条件互斥）；7 类 `diff_type` 经 HTTP 可达 6 类；`TC-UC17-04/1` 显式断言该集合并断言 `RELATION_NESTING` 0 行。
- 未执行 / 不计通过：浏览器真机手测（`docs/specs/frontend-dev.md` §6 P1–P4、字符索引 1–4 浏览器侧、图示交互 1–5、四类角色+教学角色）→ `tests/acceptance/manual-checklist.md` 全部标「未执行（待补）」；
  `frontend test` 2 个 `test.todo`；CI 远端未触发（`.github/workflows/ci.yml` 未改，需 Secret `CI_MYSQL_ROOT_PASSWORD`）。
- 证据包：`tests/acceptance/evidence-P{1..4}.md`；细目见 `tests/GAPS.md` §1/§5 与 `tests/acceptance/evidence-P4.md`。

### 9.1 GAP-027/028/029 修复后最终复核（2027-01-01，qa-verify；本节覆盖 §9 中“未通过/观察”两项的历史记录）

- backend-modules 修复后，qa 仅更新测试断言与文档（未改业务代码、未放宽、未 skip）：
  - `TC-UC16-03/3`（GAP-028）：`data.issues` 断言完整 `[{bizCode:'VALIDATION_REQUIRED_FIELD_MISSING', field:'classId', detail:'缺少必填字段 classId'}]`（与 `invalidWith` 422 同形）→ **PASS**；
  - `TC-UC17-04/1`（GAP-027）：`#12` 嵌套探针断言产出 1 条 `RELATION_NESTING`（`objectKind:'RELATION'`、`standardCode:'r2'`、`studentCode:'r2'`、`knowledgePoint:'J'`、`pattern:null`、detail 端点类型描述、无判定字段）；
    `summary.proposition {standard:4,student:5,matched:4,missing:0,extra:1}`、`summary.relation {standard:3,student:3,matched:2,missing:0,extra:0}`；
    DB `teaching_diff_items` 落 1 行且两侧对象 id 非空、`knowledge_point_id=NULL`；三作答合并 `DISTINCT diff_type` = **7 类**、`RELATION_NESTING` 行数 `= 1` → **PASS**；
  - `TC-UC17-08/3`（GAP-029）：`mySubmissions[0].latestReview` 非空、`grade:'PARTIAL'`、学生视图不含 `reviewerId` → **PASS**。
- **最终全量门禁（严格串行，仓库根）**：`db:bootstrap` exit 0（`tables=27/27`）；`test:unit` **150 pass**（exit 0）；`test:db` **48 pass**（exit 0）；
  `test:integration` **44 pass**（exit 0）；`test:contract` **53 pass**（exit 0）；`test:e2e` **88 tests / 88 pass / 0 fail / 0 skip（exit 0）**；`test:frontend` **6 pass**（exit 0）；
  `lint` 0 errors / 31 warnings（exit 0）；`depcruise` 0 errors / 0 warnings / 1 info（92 modules / 146 deps，exit 0）；
  `frontend ci` exit 0；`frontend test` 174 pass / 2 todo / 0 fail；`frontend check` 59 文件 0 失败；`frontend build` exit 0（`dist/index.html` + `assets/index-CYxVQSby.js`）；
  收尾 `db:bootstrap` 确认测试库为 bootstrap 态 27/27。
- **GAPS 最终状态**：GAP-001～029 全部 **CLOSED**（GAP-027/028/029 本轮关闭；GAP-010 已于 P4 收尾关闭）；
  非缺口开放项：浏览器真机手测**未执行/待补**（`tests/acceptance/manual-checklist.md`）、`frontend test` 2 个 `test.todo`、CI 远端未触发（需 Secret `CI_MYSQL_ROOT_PASSWORD`）。
- 证据：`tests/acceptance/evidence-P4.md`、`tests/GAPS.md` §5（§5.0 修复后复核 / §5.2 数字 / §5.3 缺口最终状态）。
