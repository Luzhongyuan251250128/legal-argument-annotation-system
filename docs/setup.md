# 本地启动与环境配置

本文档说明如何从零启动「论证标注工作台」（`server/` + `frontend/`），以及目标库 `argument_annotator_v2` 的初始化、迁移、测试库与对账。

> 现行口径：目标库 `argument_annotator_v2`（`database/schema_v2.sql` 默认 **27 表**，启用可选缓存后 **28 表**）；测试库 `argument_annotator_v2_test`；旧库 `argument_annotator`（`database/schema.sql`，12 表）为**历史基线**，仅迁移对照用、**不再用于新装**。数据库命令、环境变量与已知限制以 [`database/README.md`](../database/README.md) 为准；P1 迁移对账实跑结论见 [`database/reports/reconciliation.md`](../database/reports/reconciliation.md)，P3 应用账号授权与夹具实跑结论见 [`database/reports/p3_grants_fixtures.md`](../database/reports/p3_grants_fixtures.md)。
>
> 交付状态（2027-01-01，P4 收尾）：**P1–P4 均已交付并经 qa 复核**——P4（教学模块 14 个 `/teaching/*` 端点、15 张 `teaching_*` 表、前端 Vite 构建与静态托管）的 qa 用例级验证已落盘并全绿（`tests/e2e/teaching` 15 文件 / 46 项、0 skip；`tests/GAPS.md` GAP-001～029 全部 CLOSED；证据包 `tests/acceptance/evidence-P4.md`）；**浏览器真机手测仍未执行（待补）**（`tests/acceptance/manual-checklist.md`），`frontend test` 的 2 个 `test.todo` 不计通过，CI 远端在 push 前未触发。逐期范围与待改进项见 §八；测试通过/缺口数字只引用 qa-verify 的 `docs/specs/qa-verify.md`、`tests/GAPS.md` 与正式报告。

## 一、环境要求

| 依赖 | 版本 | 检查命令 |
| --- | --- | --- |
| Node.js | 18+ | `node -v` |
| npm | 8+ | `npm -v` |
| MySQL | **≥ 8.0.16**（CHECK / STORED 生成列 / 复合外键 / 生成列唯一键自 8.0.16 起生效） | `mysql --version` |

- 本机实跑环境：MySQL 服务端 `26.7.0`、客户端 `mysql Ver 8.4.9`（见 `database/README.md`；8.0.16+ 特性向下兼容，8.0.16 / 8.4.x 未单独实跑）。
- `sql_mode` 必须含 `STRICT_TRANS_TABLES`，可用 `SELECT @@sql_mode;` 自检。
- 命令行连接一律带 `--default-character-set=utf8mb4`。
- 本地数据库凭据放 `database/.env`（已被 `database/.gitignore` 忽略，勿提交）：`set -a; . ./database/.env; set +a`；下文命令中的 `...` 代指 `-h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" -p"$MYSQL_PASSWORD"`。

## 二、初始化目标库（`argument_annotator_v2`）

`database/schema_v2.sql` 是目标库**唯一**的建库建表脚本 + 唯一一份种子（默认 **27 张表**），不含演示数据（任务、标注、裁定、导出、审计为空表）。

```bash
mysql ... --default-character-set=utf8mb4 < database/schema_v2.sql
```

验证：

```bash
mysql ... argument_annotator_v2 -e "SELECT COUNT(*) AS tables_cnt FROM information_schema.tables WHERE table_schema='argument_annotator_v2';"
# 应为 27（执行 2.1 可选缓存后为 28）

mysql ... argument_annotator_v2 -e "SELECT id, username, roles, can_export FROM users;"
# 应返回 1 行 admin
```

### 2.1 可选缓存表（27 → 28，P4 启用）

```bash
mysql ... --default-character-set=utf8mb4 argument_annotator_v2 < database/schema_v2_optional_cache.sql
```

只在需要 `granularity_comparisons`（10% 差异度结果缓存，仅参考、不参与校验）时执行；`schema_v2.sql` 默认不建该表，P1–P3 可不执行。

### 2.2 种子与账号

- 管理员：`id=1`、`username=admin`、**初始口令 `123456`**（`schema_v2.sql` 末段种子的 bcrypt 常量，沿用旧 `schema.sql` 的哈希值）、`roles=["admin","creator"]`、`teaching_role='teacher'`、`can_export=0`。
- 登录口径：**初始账号密码登录，首次登录后请立即改密**（「个人信息 → 修改密码」）。如需在初始化前更换口令，先生成哈希再替换 `schema_v2.sql` 末段的 bcrypt 常量：

```bash
node -e "console.log(require('bcryptjs').hashSync('你的强密码', 10))"
```

- 指南：`guideline_versions #1`（`version_no='v1.2'`、`PUBLISHED`）；要素类型 12 个（`1=GF…12=SM-C`，其中 `IS` / `Non` 只登记、不参与标注，可标注 10 个）；关系类型 5 个（S 支持 / A 反对 / J 组合 / M 匹配 / I 同一）。

### 2.3 测试库与夹具（`argument_annotator_v2_test`）

```bash
# 引导测试库（把 schema_v2.sql 中的库名替换为测试库名）
sed 's/argument_annotator_v2/argument_annotator_v2_test/g' database/schema_v2.sql \
  | mysql ... --default-character-set=utf8mb4

# 夹具：先公共前置，再“只”加载 a / a_prime / b / c_base 之一
mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/fixtures/00_seed_base.sql
mysql ... --default-character-set=utf8mb4 argument_annotator_v2_test < database/fixtures/a_prime.sql   # 或 a / b / c_base

# 约束边界测试（55 例；自带库重建与收尾，末行 ALL_PASS，退出码 0）
python database/fixtures/run_constraint_tests.py
```

夹具账号明文口令统一为 `test123456`，**仅测试用，不要写进用户手册或生产数据**。`fixtures/legacy-docs.sample.json` 是旧文书回归样例（3 份纯 JSON，不写库；供前端 charIndex/切片/图示渲染回归，期望切片以 `database/README.md` §6 为准）。**P3 变体夹具** `database/fixtures/c_tc_uc12_{final,revision,role_cycle,empty_relations}.sql` 为自包含终态，只接在 `00_seed_base.sql` 之后（**不可叠加** `a`/`a_prime`/`b`/`c_base`），覆盖 TC-UC12-02/03/05a/05b/12/13/15 与 TC-UC14-12 前置，见 `database/README.md` §11.2。`argument_annotator_v2_test` 与 qa 的 `tests/db` 共用，并发会互相 DROP/CREATE，请**串行执行**（可用 `TEST_DB_NAME=<另一个 _test 库>` 隔离，需账号有建库/建表权限）。

### 2.4 迁移与对账（旧库 `argument_annotator` 只读）

```bash
# 预检（只读）：真实旧库迁移前必须先跑；其中 expect=ZERO 的项必须为 0
mysql ... -t --default-character-set=utf8mb4 < database/migrations/00_preflight.sql > database/reports/preflight_$(date +%Y%m%d_%H%M%S).txt

# 备份（加 VERIFY=1 同时做还原演练）
VERIFY=1 bash database/migrations/00_backup.sh

# 分段迁移（01～10 段，各自可重入；二次执行 0 新增）与对账（46 项，应全 OK）
mysql ... --default-character-set=utf8mb4 argument_annotator_v2 < database/migrations/run_all.sql
mysql ... --default-character-set=utf8mb4 argument_annotator_v2 < database/migrations/verify_migration.sql
```

- P1 实跑结论：27 表与设计附录 B 逐项 0 差异（唯一预期差异为显式 `COLLATE=utf8mb4_unicode_ci`）、对账 46 项 `diff=0`、约束边界测试 55 例全 PASS（含 `fixtures/legacy-docs.sample.json` 的 `JSON-0..JSON-3` 校验），见 `database/reports/reconciliation.md`。
- 迁移后会多出 5 张 `*_legacy` 表（`labels_legacy`、`teaching_practices_legacy`、`relations_legacy`、`adjudications_legacy`、`audit_logs_legacy`），它们**不属**附录 B 的 28 表；回滚与演练步骤见 `database/migrations/99_rollback.md`。
- `database/migrations/sample_old_data.sql` 仅本地演练用的旧库合成样例，**不是**生产交付数据。

### 2.5 旧库（历史基线，不再用于新装）

`database/schema.sql`（12 表）与 `database/reset.sql`：旧库 `argument_annotator` 的**历史基线**，仅作迁移对照与只读查询用，内容不再修改，**不再用于新装**。

## 三、配置后端与切库时序

```bash
cd server
cp .env.example .env
```

编辑 `server/.env`（模板 `server/.env.example` 的示例值即 P3 运行建议值；P4 到位项与仍待补项见 §八）：

```ini
PORT=3000
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=laas_app
DB_PASSWORD=你的MySQL密码
DB_NAME=argument_annotator_v2
JWT_SECRET=change-me-to-a-random-string
JWT_EXPIRES=7d
CORS_ORIGIN=*
# 旧接口 410 批次开关（逗号分隔）
# - 代码默认：变量未设或留空 = 全部未启用，未启用批次落到 kernel 404（旧实现已在 P3 清理），可回退；
# - .env.example 示例值 = P3 运行建议值（P2 写批 4 批 + P3 读/导出批 2 批，共 6 批）：
LEGACY_410_BATCHES=task-assign,annotations-write,adjudicate,labels,exports,annotations-read
# 可用批次：task-assign、annotations-write、adjudicate、labels（P2 写批）；exports、annotations-read（P3 读/导出批）；
#           teaching（P4，未启用）
```

- 已无 `LEGACY_STATIC_EXPORTS`：旧 `/exports` 静态目录在 P3 已从 `server/app.js` 移除（`GET /exports/*` 未命中走 kernel 404），开关变量与 `.env.example` 中同名行一并删除。
- `CORS_ORIGIN` 的目标口径是允许来源列表（禁止 `*`），**当前代码仍是 `cors({ origin: process.env.CORS_ORIGIN || '*' })`（未收窄，`.env.example` 示例值仍为 `*`）**，见 §3.1「CORS」行与 §八「仍待补（不得写成已通过）」。
- **切库时序（`DB_NAME`）**：口径为“`DB_NAME` 切 `argument_annotator_v2` 不得先于 backend P2 路由切换（与旧 `audit_logs` 读写改造同一窗口），窗口由 team-lead 排期（与 `database/migrations/checks_p2.sql` 同里程碑）”。**P2/P3 交付落盘后该前置条件已满足**：`server/app.js` 已装配 6 个模块 router、旧路由已按 410 批次退场，`server/db.js` 默认与 `server/.env.example` 均为 `DB_NAME=argument_annotator_v2`；旧库 `argument_annotator` 仍只读保留一阶段。实际切库窗口以 team-lead 排期为准；本地把 `DB_NAME` 指向 v2 前请先按 `database/README.md` §6/§7 完成迁移与对账，并执行下方授权脚本。
- `DB_USER=laas_app` 为应用最小权限账号（脚本已交付并实测）：`database/grants/app_account_grants.sql` 为 27 表逐表授权——**24 张常规表 `SELECT/INSERT/UPDATE/DELETE`**，`audit_logs`、`export_snapshots`、`exports` **仅 `SELECT/INSERT`**（越权 `UPDATE`/`DELETE` 实测返回 1142），不授 schema 级通配与任何 DDL/GRANT/FILE/SUPER、不授旧库 `argument_annotator` 权限；建 `'laas_app'@'localhost'` 与 `'laas_app'@'127.0.0.1'` 两个 host。脚本文件内保留口令占位 **`__APP_DB_PASSWORD__`**——**真实口令不入库、不提交**，执行前在本地做替换（替换后的临时文件不入 git，执行命令见下）。
- `idempotency_records` 保持常规表权限（R-2 收紧留作后续可选项，脚本 §4.2 注释块）；`*_legacy` 归档表保持零权限（脚本 §4.3 注释块）。已裁决口径见 `database/README.md` §11.1 与 `docs/decisions/decided-baseline.md` §2。

授权脚本执行为脱敏命令（仓库根；`<admin_user>` 为具备 `CREATE USER` 与 `GRANT OPTION` 的管理员账号，不是应用运行凭据；库凭据从被忽略的 `database/.env` 注入）：

```bash
set -a; . ./database/.env; set +a
sed "s/__APP_DB_PASSWORD__/${APP_DB_PASSWORD}/g" database/grants/app_account_grants.sql \
  | mysql -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u <admin_user> -p --default-character-set=utf8mb4
```

- `server/.env` 已被 `.gitignore` 忽略，切勿提交真实配置；不要把替换后的授权脚本、`database/.env`、`server/.env` 提交入库。

### 3.1 安全口径（P3 交付后实值）

| 项 | 口径 | 当前仓库状态（以代码/实测为准） |
| --- | --- | --- |
| 登录与口令 | 初始账号密码登录（bcrypt 校验），首次登录后立即改密；修改口令要求新口令 **≥8 位**且不得与当前口令相同（`PUT /users/me/password`） | 已生效（`server/routes/users.js`） |
| CORS | `CORS_ORIGIN` 配置为允许来源列表（逗号分隔），**禁止 `*`**；HTTPS 部署 | `server/app.js` 仍为 `cors({ origin: process.env.CORS_ORIGIN \|\| '*' })`、`.env.example` 仍 `CORS_ORIGIN=*`，**白名单未实现（安全待改进项，未收窄）**；落地前请勿把服务暴露到公网 |
| 受控下载 | 仅 `can_export=1` 或 `roles` 含 `creator` 可调用 `POST /tasks/:taskId/exports` 与 `GET /exports/:exportId/download`；无资格 403 `FORBIDDEN_CANNOT_EXPORT`；成功下载记 `RESULT_VIEW` 审计；旧 `/exports` 静态目录下线 | **P3 已交付并验证**：导出/结果/下载端点已实现（`server/modules/export`）；`/exports` 静态目录已从 `server/app.js` 移除（带 token 访问 `GET /exports/*` 走 kernel 404）；P3 读/导出批 410 按 `LEGACY_410_BATCHES`（`.env.example` 六批）启用 |
| 数据库账号 | 应用账号 `laas_app` 最小权限；`audit_logs`/`export_snapshots`/`exports` 仅 `SELECT/INSERT` | **已交付并实测**：`database/grants/app_account_grants.sql`（见上；实跑结论与逐项验证见 `database/README.md` §11.1、`database/reports/p3_grants_fixtures.md`） |
| 审计 | 9 类事件 + `ACCESS_DENIED`（10 个 `event_type`）、`result` 4 值；只增不改 | `schema_v2.sql` 已含新列与约束；旧路由 `admin/users/tasks` 的审计读写已按新列改造（P2）；应用账号对 `audit_logs` 仅 `SELECT/INSERT` |
| 响应信封 | `{code, bizCode, message, data, traceId}`；`traceId` 32 位小写 hex 并回写 `X-Trace-Id` | **P3 已生效**：新模块端点与保留路由（`auth`/`users`/`admin`、`GET /labels`、`GET /tasks/:taskId/labels`）、`/health` 均已切统一信封（qa 契约测试 `tests/contract/http-probe.test.js` 实跑通过） |
| 旧静态导出目录 | `/exports` 静态目录下线，下载统一走受控端点 | **已下线（P3）**：无 token → 401 `AUTH_REQUIRED`；带 token → kernel 404；`GET /exports/:exportId/download` 由受控端点承载 |

## 四、安装依赖并启动

```bash
cd server
npm install
npm start
```

启动成功后输出：

```text
论证标注工作台后端已启动: http://localhost:3000
```

健康检查：

```bash
curl http://localhost:3000/health
```

返回统一信封即正常（P3 起 `server/app.js` 已切 kernel/http 信封，qa 契约测试实跑断言）：

```json
{"code":0,"bizCode":"OK","message":"ok","data":{"ts":1767…},"traceId":"<32 位小写 hex>"}
```

响应头同时带 `X-Trace-Id`（与 `traceId` 同值）；以实际响应为准。开发时可用 `npm run dev` 开启文件监听热重启。

## 五、打开页面

浏览器访问 <http://localhost:3000/>。前端由后端静态托管：`frontend/dist/index.html` 存在时**优先托管 `frontend/dist`**（P4 Vite 产物，qa 已实测 `GET /` 200 `text/html`），否则回退托管 `frontend/` 源码目录（`server/app.js` 的 `resolveFrontendStaticRoot`），无需单独启动。

## 六、目录结构

```text
.
├─ database/                       # 数据库脚本、迁移与报告（说明见 database/README.md）
│  ├─ schema_v2.sql                # 目标库 argument_annotator_v2 唯一 DDL + 种子（默认 27 表）
│  ├─ schema_v2_optional_cache.sql # 可选缓存表 granularity_comparisons（→28 表，P4 启用）
│  ├─ teaching_schema.sql          # P4：15 张 teaching_* 独立物理表（附录 B 28 表之外；与生产表零 FK 交叉）
│  ├─ migrations/                  # 00_preflight / 00_backup.sh / 01_users…10_legacy_tables /
│  │                               # run_all / verify_migration / 99_rollback.md / sample_old_data.sql（演练用）
│  ├─ fixtures/                    # 00_seed_base + a / a_prime / b / c_base + c_tc_uc12_*（P3 变体）+ legacy-docs.sample.json + run_constraint_tests.py
│  ├─ grants/app_account_grants.sql # P3 应用账号 laas_app 授权脚本（占位 __APP_DB_PASSWORD__，口令不入库）
│  ├─ reports/                     # reconciliation.md（P1 对账）、p3_grants_fixtures.md（P3 授权/夹具实跑）；其余为运行产物不进 git
│  ├─ schema.sql、reset.sql        # 旧库 argument_annotator 历史基线（12 表），仅迁移对照、不再用于新装
│  └─ README.md                    # 数据库文件清单、环境变量、命令与已知限制
├─ frontend/                       # 前端（views/components/stores/api/domain 原生 ESM；P4 起 Vite 构建）
│  ├─ index.html                   # 页面入口（由后端静态托管）
│  ├─ vite.config.js               # P4 Vite 构建配置（base './'、outDir dist、dev/preview 代理后端 API 前缀）
│  ├─ dist/                        # Vite 构建产物（.gitignore 忽略；存在时后端优先托管，否则回退 frontend/）
│  ├─ api/ components/ domain/ stores/ views/ scripts/ tests/  # 接口层、组件、纯函数、状态、视图与自检脚本
│  └─ package.json                 # `test` / `check` / `dev` / `build` / `preview`（Vite 为唯一 devDependency）
├─ server/                         # 后端（Node.js 18 + Express 4 + mysql2 + MySQL 8.0.16+）
│  ├─ app.js                       # 应用工厂 createApp（trace 中间件、静态托管、路由装配、404/500 处理器；P3 起不再托管 /exports 静态目录）
│  ├─ container.js                 # 依赖装配（pool / txKernel / permission / audit / snapshot / 六模块）
│  ├─ db.js                        # mysql2 连接池（DB_NAME 默认 argument_annotator_v2）
│  ├─ kernel/                      # http（信封/错误码/trace/处理器）、tx（幂等/乐观锁）、identity（7 方法权限）、
│  │                               # audit（10 个 event_type）、snapshot（只读快照）
│  ├─ domain/                      # 纯函数：proposition / relation / diagram / granularity
│  ├─ modules/                     # 六业务模块 api→service→repo：guide / task / annotation / adjudication / export / teaching（+ shared 共享件）
│  ├─ middleware/auth.js           # JWT 签发与校验
│  ├─ routes/                      # 保留路由：auth / users / admin / labels（P4 已删除 teaching.js）；旧过渡路由：tasks / annotations /
│  │                               # exports（均按 410 批次开关）；legacy410（410 批次与清单，P3 起旧裁定路由已删除 → 404）
│  ├─ utils/                       # 仅剩 extract.js（裁判理由抽取）；旧统一响应与最终版本合并已在 P3 清理
│  ├─ exports/                     # 导出产物目录（运行时生成，已忽略；P3 起不经 HTTP 静态暴露）
│  └─ .env.example                 # 环境变量模板（含 LEGACY_410_BATCHES=P3 六批；无 LEGACY_STATIC_EXPORTS）
├─ docs/                           # 需求/用例/设计基线、已裁决口径、部署文档（deployment.md / user-manual.md / evidence-index.md）
└─ prototype/                      # 界面原型（静态，不参与运行）
```

## 七、常见问题

- **端口被占用**：修改 `.env` 中的 `PORT`。
- **上传文书解析失败**：支持 `.pdf` / `.docx` / `.txt`，旧版 `.doc` 需另存为 `.docx`；单文件上限 20MB。
- **导出文件怎么下载**：导出只读快照、由 `exports` 记录管理。**P3 已交付**：旧的 `/exports` 静态导出目录已从 `server/app.js` 移除（`GET /exports/*` 走 kernel 404），下载统一走受控端点 `GET /exports/:exportId/download`；导出与下载仅 `can_export=1` 或 `roles` 含 `creator` 的账号可用（否则 403 `FORBIDDEN_CANNOT_EXPORT`），成功下载记 `RESULT_VIEW` 审计，任务成员的只读下载不开放。新端点为 `POST /tasks/:taskId/exports`（创建导出）、`GET /tasks/:taskId/exports`（列表）、`GET /tasks/:taskId/documents/:documentId/result`（结果查阅）、`GET /exports/:exportId/download`（下载）；旧 `POST /exports` 走 410 `GONE_USE_TASK_EXPORT_API`（需启用 `exports` 批次，见 `.env.example`）。
- **旧接口 410 批次**：`LEGACY_410_BATCHES` 代码默认空（全部未启用，未启用批次落到 kernel 404，可回退）；`.env.example` 的示例值为 P3 六批 `task-assign,annotations-write,adjudicate,labels,exports,annotations-read`（不含 P4 `teaching`：旧教学单数路径已删除，定为 **404**，不套用 `GONE_*`、不设 410 批次）。
- **教学（P4）报 404**：`GET /teaching/practice`、`POST /teaching/practice`（单数路径）已随 `server/routes/teaching.js` 删除而下线 → 走 kernel 404；请改用模块端点 `/teaching/practices…`（见 `server/modules/teaching/api`）。教学表需先加载 `database/teaching_schema.sql`（15 张），否则应用账号会报 1146/1142（授权脚本 §4 需在表加载后执行）。
- **前端要不要构建**：`frontend/dist/index.html` 存在时后端优先托管 Vite 产物，否则回退 `frontend/` 源码目录，两种方式都能打开页面。需要构建产物模式时执行 `npm --prefix frontend ci && npm --prefix frontend run build`（产物 `frontend/dist` 已在 `.gitignore`）；本地调试可用 `npm --prefix frontend run dev`（Vite 开发服务器，代理后端 API 前缀到 `http://localhost:3000`，可用 `LAAS_API_TARGET` 覆盖）。
- **口令策略**：初始口令 `123456` 仅用于首次登录，登录后请在「个人信息 → 修改密码」改密（新口令 ≥8 位、不得与当前口令相同）；口令以 bcrypt 存储，不写明文、不写“免密/任意密码”。
- **跨域报错**：目标口径为 `CORS_ORIGIN` 白名单（禁止 `*`）；当前代码仍为 `cors({ origin: process.env.CORS_ORIGIN || '*' })`（未实现列表解析/未收窄，属安全待改进项），仅把单一来源字符串写入 `CORS_ORIGIN` 时该来源可用；部署到公网前请先完成收窄。
- **数据库账号报 1142（UPDATE/DELETE command denied）**：这是 `audit_logs`/`export_snapshots`/`exports` 的预期行为（应用账号仅 `SELECT/INSERT`）；建号/授权按 §三 的脱敏命令执行 `database/grants/app_account_grants.sql`。
- **MySQL 版本或严格模式不满足**：低于 8.0.16 时 CHECK 与生成列不生效 —— 按第一节升级到 8.0.16+，并确认 `sql_mode` 含 `STRICT_TRANS_TABLES`。
- **测试库报 `Table 'users' already exists`**：`argument_annotator_v2_test` 与 qa 的 `tests/db` 共用，并发会互相 DROP/CREATE —— 串行执行，或给 `run_constraint_tests.py` 传 `TEST_DB_NAME=<另一个 _test 库>`。
- **迁移前必做**：先 `database/migrations/00_preflight.sql`（`expect=ZERO` 项必须为 0）与 `VERIFY=1 bash database/migrations/00_backup.sh`；详见 `database/README.md` §7/§9 与 `database/migrations/99_rollback.md`。

## 八、分期交付状态（2027-01-01，P4 收尾实值）

| 分期 | 状态 | 本仓库已落盘范围（可核验） |
| --- | --- | --- |
| P1 数据模型与基础设施 | 已交付 | `database/schema_v2.sql`（27 表 + 唯一一份种子）、`migrations/`、`fixtures/`、`reports/reconciliation.md`；`server/kernel`、`server/domain`；单测 `tests/unit` 与库测 `tests/db` |
| P2 四阶段状态机与服务层 | 已交付 | 六模块 `server/modules/*`（四阶段、任务 9 态/文书 11 态、15 个 DocEvent）；旧接口 410 P2 写批（`server/routes/legacy410.js`）；集成 `tests/integration`、契约 `tests/contract` |
| P3 裁定硬校验/权限/快照/导出 | 已交付 | 权限（账号级 + 文书级 `TaskAccessPort`）、空关系显式豁免与 6 个图示检查项、快照与导出（`POST/GET /tasks/:taskId/exports`、`GET /tasks/:taskId/documents/:documentId/result`、`GET /exports/:exportId/download`）、保留路由与 `/health` 统一信封、旧裁定路由删除、`/exports` 静态目录下线；`database/grants/app_account_grants.sql`、`fixtures/c_tc_uc12_*`、`reports/p3_grants_fixtures.md`；qa 复核：`tests/e2e` 26 个 TC 文件全绿（42 项、0 skip；P4 收尾时为 88 项，见下一行） |
| P4 教学支持与前端收尾 | **已交付并经 qa 复核（2027-01-01 最终门禁全绿）** | `database/teaching_schema.sql`（15 张 `teaching_*` 独立物理表）+ 授权脚本 §4 教学表授权 + `database/reports/p4_teaching_schema.md`；`server/modules/teaching`（**14 个 `/teaching/*` 端点**，含教师端/学生端，见 `docs/specs/backend-modules.md` §2.2(g)）；旧 `server/routes/teaching.js` 已删除 → 旧 `GET/POST /teaching/practice` 走 kernel 404；`frontend/views/TeachingTeacher.js`/`TeachingStudent.js`、`frontend/vite.config.js`（`npm --prefix frontend run dev\|build\|preview`，产物 `frontend/dist`，后端存在 `dist/index.html` 时优先托管）；qa 实跑：`test:e2e` **88/88（0 skip）**（P3 26 文件 42 项 + P4 教学 15 文件 46 项）、`test:db` 48、`test:unit` 150、`test:integration` 44、`test:contract` 53、`test:frontend` 6、`lint` 0 error/31 warning、`depcruise` 0 error/0 warning/1 info、`frontend ci`/`test`(174 pass/2 todo)/`run check`(59 文件 0 失败)/`run build`(exit 0，`dist/index.html` 132.28 kB + `dist/assets/index-CYxVQSby.js` 412.70 kB)；GAP-001～029 全部 CLOSED；证据包 `tests/acceptance/evidence-P4.md`；文档侧 P4 已回写（教学/生产隔离四句、10% 差异度“已实现（只提示不阻断、不预选）”、`<用例>/05` 新增 Q-07/D-11、映射表 23/23 清零）并新建 `docs/user-manual.md`、`docs/deployment.md`、`docs/evidence-index.md` |

**仍待补（不得写成已通过）**：**浏览器真机手测**（`docs/specs/frontend-dev.md` §6 P1–P4、字符索引 1–4 浏览器侧、图示交互 1–5、四类角色 + 教学角色；逐项见 `tests/acceptance/manual-checklist.md`，全部未执行）；`npm --prefix frontend test` 的 2 个 `test.todo`（DOM 渲染偏移、P3 只读查阅缺口）不计通过；CI 远端首次运行（push 前未触发，需配置 Secret `CI_MYSQL_ROOT_PASSWORD`）；`CORS_ORIGIN` 白名单（当前仍 `CORS_ORIGIN || '*'`，属安全待改进项）；可选缓存表默认启用。**已收口**：`docs/specs/backend-modules.md` §2.2(c)/§3.2 文案已由 backend owner 回写（`parsed.versionNo` 必填、`CONFLICT_STATE_NOT_RELATION_ADJUDICATING`；2027-01-01 核对 `CONFLICT_STATE_NOT_RELATION_ANNOTATING` 在 backend spec/plan 0 命中）；E-08（设计表 6-1 重开授权角色）已由 lead 裁决为“仅本文书裁定人员”并回写设计源。

> 各套件的通过/失败/跳过数（`test:unit` **150**、`test:db` **48**、`test:integration` **44**、`test:contract` **53**、`test:e2e` **88/88（0 skip）**、`test:frontend` **6**、`npm --prefix frontend test` **174 pass / 2 todo**、`run check` **59 文件 0 失败**）为 2027-01-01 P4 最终复核时的点数，只引自 qa-verify 的 `docs/specs/qa-verify.md`、`tests/GAPS.md` §5 与 `tests/acceptance/evidence-P4.md`；需要最新数字时以 qa 报告为准，本文件不复述未执行的运行结果。
