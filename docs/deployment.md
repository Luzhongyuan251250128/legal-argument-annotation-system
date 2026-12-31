# 安装部署文档（LAAS · 法律论证标注与教学支持系统）

> 角色：`docs-acceptance`（Q-A6/U-07 已确认收尾文档归本角色）；版本：v1.0（2026-12-31，P4/T11 落盘）。
> 用途：对应课堂要求“安装部署与用户手册”（`<基线>/课堂录音大作业要求部分ai整理归纳.md` §4.3 第 3 项）：说明环境、依赖、版本、数据库、端口与可复现步骤。
> 配套：日常启动与常见问题见 `docs/setup.md`；数据库细节见 `database/README.md`；用户操作见 `docs/user-manual.md`；过程证据见 `docs/evidence-index.md`。
> **口径**：本文件只写**已落盘且可核验**的部署事实；`frontend/dist`（Vite 构建产物，T20）已由 qa P4 最终门禁实测构建成功（`npm --prefix frontend run build` exit 0：`dist/index.html` 132.28 kB + `dist/assets/index-CYxVQSby.js` 412.70 kB；`GET /` 200 `text/html`，静态托管优先分支实测生效），但它属 `.gitignore` 忽略的运行产物、不入库，**部署时需在目标机器自行执行构建命令**。未验证项在 §七 单列，不写成已生效。
> 路径缩写：`<基线>` = `docs/requirements/requirements-from-past-group-homework-and-class-sumarries`。

---

## 一、目标环境与版本

| 项 | 要求 | 本机实测/说明 |
|---|---|---|
| 操作系统 | Windows 10/11 或 Linux | 开发与验证在 Windows（Git Bash）完成；脚本以 POSIX shell 写法给出，Linux 同样适用 |
| Node.js | **≥ 18**（后端 `node app.js`、前端构建 `vite`） | 本机 `v24.18.0` |
| MySQL | **≥ 8.0.16**（CHECK、生成列、复合外键、函数生成唯一键） | 本机服务端 `26.7.0`（127.0.0.1:3306）、客户端 `mysql Ver 8.4.9`；`sql_mode` 含 `STRICT_TRANS_TABLES`（见 `database/reports/reconciliation.md`） |
| 数据库字符集 | `utf8mb4` / `utf8mb4_unicode_ci` | 连接与脚本均带 `--default-character-set=utf8mb4` |
| 端口 | 后端 HTTP `3000`（`PORT` 可改）、MySQL `3306` | 前端页面由后端**同域**托管，默认不再单独起前端服务 |
| 浏览器 | Chrome / Edge 最近两个大版本 | 不支持 IE |
| 磁盘 | 应用 + 依赖 + 上传文书与导出文件（`server/exports/` 等运行时目录） | 运行产物不入 git |

**依赖与版本锁定**

| 组件 | 清单 | 说明 |
|---|---|---|
| 后端 | `server/package.json` + `server/package-lock.json`（`npm ci` 可复现） | `express@^4.19.2`、`mysql2@^3.9.7`、`bcryptjs@^2.4.3`、`jsonwebtoken@^9.0.2`、`cors@^2.8.5`、`dotenv@^16.4.5`、`multer@^2.4.0`、`mammoth@^1.13.0`、`unpdf@^1.9.0`、`exceljs@^4.4.0` |
| 前端构建 | `frontend/package.json` + `frontend/package-lock.json` | 仅 `devDependencies.vite@^6.4.6`；Vue 3 与 axios 由 `frontend/index.html` 的 CDN 脚本提供（构建时仍走 CDN，请确保部署网络可访问） |
| 测试（可选） | `tests/package.json`、`tests/package-lock.json` | 仅验收/自测用，生产部署不需要 |

---

## 二、数据库准备（目标库 `argument_annotator_v2`）

按顺序执行（**先加载结构、再授权**；口令请自行填写，不入库、不提交）：

```bash
# 1) 附录 B 主结构 + 唯一一份种子（默认 27 表；管理员 admin/初始口令 123456、指南 v1.2、关系/要素类型种子）
mysql -u <有建库权限的账号> -p --default-character-set=utf8mb4 < database/schema_v2.sql

# 2) （可选）第 28 张缓存表 granularity_comparisons（默认不建）
mysql -u <有建库权限的账号> -p --default-character-set=utf8mb4 argument_annotator_v2 < database/schema_v2_optional_cache.sql

# 3) P4 教学物理表（15 张 teaching_* 独立表；IF NOT EXISTS 幂等；与生产表零 FK 交叉）
mysql -u <有建库权限的账号> -p --default-character-set=utf8mb4 < database/teaching_schema.sql

# 4) 应用账号授权（管理员/root 执行；脚本内口令为占位 __APP_DB_PASSWORD__，执行前替换为真实口令）
#    27 张附录 B 表 + 15 张 teaching_*：24+15 张常规表 CRUD；audit_logs/export_snapshots/exports 仅 SELECT,INSERT
mysql -u root -p < database/grants/app_account_grants.sql
```

- 表数核对：`schema_v2.sql` 后应为 **27**；执行可选缓存后 **28**；再加 `teaching_schema.sql` 共 **42** 张（27+15）/可选缓存后 **43** 张；**经迁移建成的目标库另含 5 张 `*_legacy` 归档表 → 47 张**（启用可选缓存 48）。统计教学表时须排除 `%_legacy`（`teaching_practices_legacy` 也以 `teaching_` 开头）。核对 SQL 见 `database/README.md` §12 与 §三，实跑见 `database/reports/p4_teaching_schema.md`。
- 从旧库（`argument_annotator`）升级：先 `database/migrations/00_preflight.sql`（`expect=ZERO` 项必须为 0）→ `VERIFY=1 bash database/migrations/00_backup.sh` → `run_all.sql` → `verify_migration.sql`（全项 `diff=0`），再执行上面第 3、4 步；回滚见 `database/migrations/99_rollback.md`。旧 `database/schema.sql`（12 表）与 `reset.sql` 是历史基线，**不再用于新装**。
- 测试库（仅自测/验收）：`argument_annotator_v2_test`（库名必须以 `_test` 结尾）；加载方式见 `database/README.md` §3.10 与 `docs/setup.md` §2.3。
- 实跑证据：`database/reports/reconciliation.md`（P1 迁移对账）、`database/reports/p3_grants_fixtures.md`（P3 授权与夹具）、`database/reports/p4_teaching_schema.md`（P4 教学表与授权更新）。

---

## 三、后端配置与启动

```bash
cd server
cp .env.example .env          # 通常只需改 DB_PASSWORD 与 JWT_SECRET
npm ci                        # 按 package-lock.json 安装依赖
npm start                     # 输出：论证标注工作台后端已启动: http://localhost:3000
```

`server/.env` 关键项（`server/.env.example` 为模板，`.env` 被 `.gitignore` 忽略）：

| 变量 | 默认/建议值 | 说明 |
|---|---|---|
| `PORT` | `3000` | 后端 HTTP 端口 |
| `DB_HOST` / `DB_PORT` | `127.0.0.1` / `3306` | MySQL 地址 |
| `DB_USER` / `DB_PASSWORD` | `laas_app` / 你的口令 | 应用账号（最小权限，见 §二 第 4 步） |
| `DB_NAME` | `argument_annotator_v2` | 目标库（`server/db.js` 默认即此值） |
| `JWT_SECRET` / `JWT_EXPIRES` | 随机字符串 / `7d` | 正式部署前必须替换示例值 |
| `CORS_ORIGIN` | 目标口径为来源白名单（禁止 `*`） | **当前代码仍为 `cors({ origin: process.env.CORS_ORIGIN \|\| '*' })`，白名单未实现**，属安全待改进项（见 §7）；同域部署时可不改 |
| `LEGACY_410_BATCHES` | `.env.example` = `task-assign,annotations-write,adjudicate,labels,exports,annotations-read` | 旧接口 410 批次开关；**代码默认空**（未启用批次落到 kernel 404，可回退）；`teaching` 批次不启用（旧教学单数路径已删除 → 404） |

健康检查（统一信封，含 `traceId` 与响应头 `X-Trace-Id`）：

```bash
curl http://localhost:3000/health
# {"code":0,"bizCode":"OK","message":"ok","data":{"ts":...},"traceId":"<32 位小写 hex>"}
```

---

## 四、前端部署（Vite 构建产物 `frontend/dist`）

后端在 `frontend/dist/index.html` 存在时**优先托管 `frontend/dist`**，否则回退托管 `frontend/` 源码目录（`server/app.js` 的 `resolveFrontendStaticRoot`）。

```bash
# 构建（在仓库根或任意目录，使用 --prefix）
npm --prefix frontend ci          # 安装 vite（仅 devDependencies）
npm --prefix frontend run build   # 产物：frontend/dist（index.html + assets/*）

# 再启动后端（或重启），访问 http://localhost:3000/ 即加载 dist 产物
```

- 开发/调试：`npm --prefix frontend run dev`（Vite 开发服务器，代理 `/auth`、`/users`、`/admin`、`/labels`、`/guides`、`/documents`、`/tasks` 等前缀到 `http://localhost:3000`，可用 `LAAS_API_TARGET` 覆盖）或 `run preview`。
- `frontend/dist` 属 `.gitignore` 忽略的构建产物，**不入库**；干净环境复现时请重新执行上述构建命令。
- 前端自测（可选）：`npm --prefix frontend test`、`npm --prefix frontend run check`；qa P4 最终复核实跑为 `test` 174 pass / 2 todo / 0 fail、`check` 59 文件 0 失败（2 个 `test.todo` 不计通过），结论以 qa 报告与前端提交说明为准。

---

## 五、干净环境部署步骤（可复现清单）

1. 安装 Node.js ≥18、MySQL ≥8.0.16（`sql_mode` 含 `STRICT_TRANS_TABLES`）。
2. 拉取仓库并检出目标版本：`git checkout <commit>`（版本号/提交 ID 记录方式见 `docs/evidence-index.md`）。
3. 按 §二 初始化数据库（`schema_v2.sql` → 可选缓存 → `teaching_schema.sql` → 授权脚本），核对表数 27/28 与 42/43。
4. 配置 `server/.env`（§三），`npm ci`，`npm start`，`curl /health` 返回统一信封。
5. `npm --prefix frontend ci && npm --prefix frontend run build` 生成 `frontend/dist`。
6. 浏览器打开 <http://localhost:3000/>，用 `admin` / 初始口令 `123456` 登录并**立即改密**。
7. 冒烟：登录 → 系统选择（标注系统/教学支持系统）→ 指南管理可见（admin）→ 个人中心可改密 → `/health` 正常。
8. 需要跑测试时（可选）：按 `tests/README.md` 配置 `tests/.env` 与测试库，串行执行 `npm --prefix tests run test:*`（见 `tests/GAPS.md` §5）。

---

## 六、运维与回滚

| 场景 | 做法 |
|---|---|
| 备份 | `database/migrations/00_backup.sh`（`VERIFY=1` 同时做还原演练）；审计与导出记录只增不改，备份策略与保留期仍为 TBD（SRS 附录 C TBD-04） |
| 回滚（数据库） | `database/migrations/99_rollback.md`（分段与整体回滚步骤）；旧库 `argument_annotator` 只读保留，不写入、不删表 |
| 回滚（应用） | 以 Git 版本为单位回退并重启；旧接口 410 批次可用 `LEGACY_410_BATCHES` 关闭（未启用批次走 kernel 404） |
| 升级指南版本 | 只新增 `guideline_versions`（发布后不可改），不改历史版本；任务只能选用已发布版本 |
| 日志与排障 | 运行日志按级别与 `traceId` 检索（响应头 `X-Trace-Id` 同值）；不提供审计后台界面（只写日志） |
| 账号与权限 | 应用账号 `laas_app` 最小权限（`audit_logs`/`export_snapshots`/`exports` 仅 `SELECT,INSERT`；`*_legacy` 零权限）；越权预期 1142 |

---

## 七、已知限制与未验证项（不得写成已生效）

| # | 项 | 现状 | 影响/处理 |
|---|---|---|---|
| 1 | `CORS_ORIGIN` 白名单 | **未实现**：`server/app.js` 仍为 `cors({ origin: process.env.CORS_ORIGIN \|\| '*' })`、`.env.example` 仍 `CORS_ORIGIN=*` | 公网部署前须收窄；同源部署可用。目标口径见 SRS 3.4 与设计附录 C-17 |
| 2 | 可选缓存表 | 默认不建（第 28 表需手动执行 `schema_v2_optional_cache.sql`） | 验收默认断言 27 表（+教学 15 表） |
| 3 | `frontend/dist` | 属构建产物，不入库（qa P4 已实测构建成功、`GET /` 走 dist 分支返回 200 `text/html`） | 部署时须自行 `npm --prefix frontend run build` |
| 4 | 教学支持（P4） | **已交付并经 qa 用例级复核（2027-01-01 最终门禁全绿）**：`server/modules/teaching` **14 个 `/teaching/*` 端点**（`docs/specs/backend-modules.md` §2.2(g)）、`frontend/views/TeachingTeacher.js`/`TeachingStudent.js`、`database/teaching_schema.sql` 15 表；`test:e2e` 88/88（0 skip，含 P4 教学 15 文件 46 项）、`test:db` 48、`frontend test` 174 pass/2 todo、`run check` 59 文件 0 失败、`run build` exit 0；GAP-001～029 全部 CLOSED（`tests/acceptance/evidence-P4.md`、`tests/GAPS.md` §5） | **浏览器真机手测仍未执行（待补）**（`tests/acceptance/manual-checklist.md`）；2 个 `test.todo` 不计通过；CI 远端在 push 前未触发 |
| 5 | 高可用/集群 | 本期不做（标准服务器 + HTTPS 单机/双机） | 见 SRS 3.4 部署约束 |
| 6 | 站内通知文件/邮件投递（`kernel/files`、`kernel/notify`） | 本期不实现（非验收范围，KD-Q5 D-14） | 站内通知为系统内部能力；短信/邮件/IM 本期不接 |
| 7 | 学校统一身份认证与外部教学平台协议 | 暂定（OIDC/SSO、REST/JSON），见 SRS 附录 C TBD-06 | 本期以本地账号密码登录，班级数据由 `teaching_classes`/`teaching_class_members` 承接（只读缓存） |

---

## 八、版本记录

- v1.0（2026-12-31，P4/T11 落盘）：新建安装部署文档——环境与版本（Node ≥18、MySQL ≥8.0.16、端口 3000/3306）、依赖锁定（`server/package-lock.json`、`frontend/package-lock.json`）、数据库准备顺序（`schema_v2.sql` 27 表 → 可选缓存 28 表 → `teaching_schema.sql` 15 表 → 授权脚本；合计 42/43 表）、后端配置与健康检查、前端 Vite 构建（`frontend/dist` 优先托管）、干净环境复现清单、运维与回滚、已知限制与未验证项（CORS 未收窄、`frontend/dist` 不入库、教学 qa 验证待补等）。依据：`docs/setup.md`、`database/README.md`、`database/reports/*`、`server/app.js`/`.env.example`、`frontend/package.json`/`vite.config.js`、`docs/decisions/decided-baseline.md`。
- v1.0 补记（2027-01-01，P4 收尾实值）：按 qa P4 最终复核结果更新 §七 第 3/4 项——教学支持改为“已交付并经 qa 用例级复核”（端点数按代码与 `docs/specs/backend-modules.md` §2.2(g) 更正为 **14**；`test:e2e` 88/88、0 skip；GAP-001～029 全部 CLOSED；证据 `tests/acceptance/evidence-P4.md`、`tests/GAPS.md` §5）；`frontend/dist` 改为“已实测构建成功（exit 0，`dist/index.html` 132.28 kB + `dist/assets/index-CYxVQSby.js` 412.70 kB），`GET /` 走 dist 分支返回 200 `text/html`”，仍标注属 `.gitignore` 运行产物、部署时须自行构建；**浏览器真机手测仍未执行（待补）**、2 个 `test.todo` 不计通过、CI 远端未触发、`CORS_ORIGIN` 白名单仍未收窄（§七 第 1 项保留）。
