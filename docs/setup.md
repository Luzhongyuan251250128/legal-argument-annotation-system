# 本地启动与环境配置

本文档说明如何从零启动「论证标注工作台」（`server/` + `frontend/`），以及目标库 `argument_annotator_v2` 的初始化、迁移、测试库与对账。

> 现行口径：目标库 `argument_annotator_v2`（`database/schema_v2.sql` 默认 **27 表**，启用可选缓存后 **28 表**）；测试库 `argument_annotator_v2_test`；旧库 `argument_annotator`（`database/schema.sql`，12 表）为**历史基线**，仅迁移对照用、**不再用于新装**。数据库命令、环境变量与已知限制以 [`database/README.md`](../database/README.md) 为准；P1 迁移对账实跑结论见 [`database/reports/reconciliation.md`](../database/reports/reconciliation.md)。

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

夹具账号明文口令统一为 `test123456`，**仅测试用，不要写进用户手册或生产数据**。`fixtures/legacy-docs.sample.json` 是旧文书回归样例（3 份纯 JSON，不写库；供前端 charIndex/切片/图示渲染回归，期望切片以 `database/README.md` §6 为准）。`argument_annotator_v2_test` 与 qa 的 `tests/db` 共用，并发会互相 DROP/CREATE，请**串行执行**（可用 `TEST_DB_NAME=<另一个 _test 库>` 隔离，需账号有建库/建表权限）。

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

编辑 `server/.env`。下表是**目标口径**（切库窗口生效后的取值；P1 阶段仍连旧库时保留旧库 `argument_annotator` 配置，见下方切库时序）：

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
```

- **⚠ P1/P2 切库时序**：P1 阶段现有 `server/` 路由**仍连旧库 `argument_annotator`**；把 `DB_NAME` 切到 `argument_annotator_v2` **不得先于 backend P2 路由切换**（须与 P2 路由、旧 `audit_logs` 读写改造同一窗口），窗口由 team-lead 统一排期（与 `database/migrations/checks_p2.sql` 同里程碑）。P1 期间 `argument_annotator_v2` 只用于新模块与 qa 测试库，旧页面继续跑在旧库上（旧库只读保留一阶段）。
- `DB_USER=laas_app` 为应用最小权限账号，其授权脚本 `database/grants/app_account_grants.sql` 属 **P3** 交付（尚未落盘）；P3 之前本地可先用有权限的账号（如 `database/.env` 里的本地账号），切库前再换 `laas_app`。
- `server/.env` 已被 `.gitignore` 忽略，切勿提交真实配置。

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

返回 `{"code":0,"message":"ok",...}` 即正常。开发时可用 `npm run dev` 开启文件监听热重启。

## 五、打开页面

浏览器访问 <http://localhost:3000/>。前端由后端静态托管（`server/app.js` 指向上一级的 `frontend/`），无需单独启动。

## 六、目录结构

```text
.
├─ database/                       # 数据库脚本、迁移与报告（说明见 database/README.md）
│  ├─ schema_v2.sql                # 目标库 argument_annotator_v2 唯一 DDL + 种子（默认 27 表）
│  ├─ schema_v2_optional_cache.sql # 可选缓存表 granularity_comparisons（→28 表，P4 启用）
│  ├─ migrations/                  # 00_preflight / 00_backup.sh / 01_users…10_legacy_tables /
│  │                               # run_all / verify_migration / 99_rollback.md / sample_old_data.sql（演练用）
│  ├─ fixtures/                    # 00_seed_base + a / a_prime / b / c_base + legacy-docs.sample.json + run_constraint_tests.py
│  ├─ reports/                     # reconciliation.md（P1 对账实跑）；preflight_*/verify_* 为运行产物不进 git
│  ├─ schema.sql、reset.sql        # 旧库 argument_annotator 历史基线（12 表），仅迁移对照、不再用于新装
│  └─ README.md                    # 数据库文件清单、环境变量、命令与已知限制
├─ frontend/
│  └─ index.html                   # 单文件前端（Vue 3 + axios，CDN 引入）
├─ server/
│  ├─ app.js                       # Express 入口与路由挂载
│  ├─ db.js                        # mysql2 连接池
│  ├─ middleware/auth.js           # JWT 签发与校验
│  ├─ routes/                      # auth / users / labels / tasks / annotations /
│  │                               # adjudications / documents / exports / teaching / admin
│  ├─ utils/                       # 统一响应、裁判理由抽取、最终版本合并
│  ├─ exports/                     # 导出产物目录（运行时生成，已忽略）
│  └─ .env.example                 # 环境变量模板
├─ docs/                           # 需求/用例/设计基线、已裁决口径、部署文档
└─ prototype/                      # 界面原型（静态，不参与运行）
```

## 七、常见问题

- **端口被占用**：修改 `.env` 中的 `PORT`。
- **上传文书解析失败**：支持 `.pdf` / `.docx` / `.txt`，旧版 `.doc` 需另存为 `.docx`；单文件上限 20MB。
- **导出文件怎么下载**：生产导出只读快照、由 `exports` 记录管理。按设计（ADR-08 / U-10）旧的静态导出目录下线，下载统一走受控端点 `GET /exports/:exportId/download`，仅 `can_export=1` 或 `roles` 含 `creator` 的账号可导出/下载（否则 403 `FORBIDDEN_CANNOT_EXPORT`），成功下载记 `RESULT_VIEW` 审计；P3 同批切换，P1–P2 以现有路由行为为准。
- **MySQL 版本或严格模式不满足**：低于 8.0.16 时 CHECK 与生成列不生效 —— 按第一节升级到 8.0.16+，并确认 `sql_mode` 含 `STRICT_TRANS_TABLES`。
- **测试库报 `Table 'users' already exists`**：`argument_annotator_v2_test` 与 qa 的 `tests/db` 共用，并发会互相 DROP/CREATE —— 串行执行，或给 `run_constraint_tests.py` 传 `TEST_DB_NAME=<另一个 _test 库>`。
- **迁移前必做**：先 `database/migrations/00_preflight.sql`（`expect=ZERO` 项必须为 0）与 `VERIFY=1 bash database/migrations/00_backup.sh`；详见 `database/README.md` §7/§9 与 `database/migrations/99_rollback.md`。
