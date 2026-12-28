# Round 6 · DDL 实跑与核心约束验证记录

> 对应 R5 必改清单 #15 与第 5 节最小修补第 1 步：“在 MySQL 8.0.16+ 实跑 DDL 与 TC-UC12-03/13 相关 INSERT，留下执行记录”。
> 本记录为真实执行结果，不是静态推断。

## 一、环境与执行方式

| 项 | 值 |
|---|---|
| 数据库 | MySQL 8.4.9（MySQL Community Server，本地临时实例，端口 3399，独立 datadir，不影响既有库） |
| 字符集 | utf8mb4；默认 sql_mode 含 STRICT_TRANS_TABLES |
| 被测 DDL | `_debate/round5_R3_定稿注册表.md` §4.2 主文 15 张 + 附录 B 其余 13 张（共 28 张，含 1 张可选缓存表） |
| 执行顺序 | 脚本按 `REFERENCES` 依赖自动拓扑排序（users → documents/guideline_* → tasks → task_documents → … → 其余导出/审计/幂等表），生成 `_gen/_ddl_check.sql`；未使用 `SET FOREIGN_KEY_CHECKS=0` 绕过 |
| 夹具与脚本 | `_gen/_ddl_fixture_test.py`（逐条语句单独执行并断言返回码/错误码） |

## 二、建表结果

- **28 张表全部创建成功**，0 语法错误、0 外键定义错误；`information_schema.tables` 数量 = 28：
  `users, guideline_versions, guideline_element_types, guideline_relation_types, documents, tasks, task_documents, task_document_members, annotation_versions, propositions, unique_proposition_sets, unique_propositions, relations, relation_endpoints, unique_relation_sets, unique_relations, unique_relation_endpoints, unique_proposition_revisions, adjudications, adjudication_items, export_snapshots, proposition_mappings, diagram_layouts, expert_referrals, exports, audit_logs, idempotency_records, granularity_comparisons`。
- 发现并修正 1 处夹具笔误（任务状态误写成 `RELATION_ADJUDICATING`，正确为 `PENDING_RELATION_ADJUDICATION`），属于测试数据问题，不是 DDL 缺陷。

## 三、正向夹具（UC-11 产出唯一命题集 → UC-12 关系裁定 → 快照）

全部 22 条 INSERT 成功（PASS），构造出：
- 用户 8/11/12/21/99；指南版本 `#1`（PUBLISHED, v1.2）与 5 种关系类型、6 种要素类型（含 IS/Non `annotation_enabled=0`）；
- 文书 `#1`、任务 `#88`、`task_documents #42`（`RELATION_ADJUDICATING`, version=8）、3 名文书成员（11/12 标注人，21 裁定人）；
- 个人命题版 `#30`（PROPOSITION FROZEN + 个人命题 `#1001`）、`unique_proposition_sets #3`（FORMED）与 `unique_propositions #101..#105`；
- 个人关系版本 `#31/#32`（RELATION SUBMITTED，基线 `#3`）：`relations #301 S(p1,p2)`、`#302 A(p3,r1)`（嵌套端点指向子关系 `#301`）、`#303 J(p2,p4,p5)` 与对应 7 条 `relation_endpoints`——个人关系端点命题外键指向 `unique_propositions`；
- 裁定草稿 `adjudications #55`、唯一关系集 `#701` 与 `unique_relations #711..#713`、`unique_relation_endpoints`（含嵌套端点 `child_unique_relation_id=711`、`baseline_prop_set_id=3` 复合外键全部通过）；
- `export_snapshots #901`（`unique_relation_set_id=701`）、合法 `adjudication_items`（ADOPT + 理由≥10 字）。

## 四、约束负向 / 边界验证（均按预期返回）

| 编号 | 测试语句（要点） | 预期 | 实际结果 |
|---|---|---|---|
| N1 | 同 `annotation_version_id` 插入重复 `ACTIVE` `dedup_key='S\|p1\|p2'` | 1062 | **1062** `Duplicate entry '31-S\|p1\|p2' for key 'relations.uk_rel_active_dedup'` |
| N11 | 同 `dedup_key` 但 `status='PENDING_RELABEL'` | 成功 | **rc=0**（待重标行可暂存，不占用 ACTIVE 唯一键） |
| N11b | 将 N11 行 `UPDATE status='ACTIVE'` | 1062 | **1062** `uk_rel_active_dedup`（`active_dedup_key` 生成列随状态变化） |
| N2 | `relation_endpoints.proposition_id=1001`（个人命题表 `propositions` 中的行） | 1452 | **1452** `fk_re_prop`（证明端点不能指向个人命题，只能指向 `unique_propositions`） |
| N3 | 同一文书插入第二个 `FORMED` 唯一命题集 | 1062 | **1062** `Duplicate entry '42-1' for key 'unique_proposition_sets.uk_ups_formed'` |
| N4 | 同一 `unique_relation_set_id=701` 插入第二个快照 | 1062 | **1062** `Duplicate entry '701' for key 'export_snapshots.uk_snap_urs'` |
| N5 | 同一文书再插入第二名 `ADJUDICATOR`（用户 99） | 1062 | **1062** `Duplicate entry '42-1' for key 'task_document_members.uk_tdm_one_adjudicator'` |
| N6 | `adjudication_items` 动作 `ADOPT` 且 reason=`同意`（去空白 2 字） | 3819 | **3819** `Check constraint 'chk_item_reason' is violated` |
| N7 | `AUTO_PASS` 附带 reason | 3819 | **3819** `Check constraint 'chk_item_autopass' is violated` |
| N7b | `AUTO_PASS` 无 reason | 成功 | **rc=0** |
| N8 | 同版本另插 `M(p2,p4,p5)`（`dedup_key='M\|p2\|p4\|p5'`，与 J 键不同） | 成功 | **rc=0**（J/M 并存进入应用层 `RelationValidator.detectJmConflicts` 处理） |
| N9 | 同一文书插入第二个 `FORMED` 唯一关系集 | 1062 | **1062** `Duplicate entry '42-1' for key 'unique_relation_sets.uk_urs_formed'` |
| N10 | `declare_no_relation=1` 且 `no_relation_reason='无关系'`（<10 字） | 3819 | **3819** `Check constraint 'chk_urs_empty_reason' is violated` |
| N11c | `unique_relation_endpoints` 以 `baseline_prop_set_id=4` 引用 set 3 的命题 `#101` | 1452 | **1452** `fk_ure_parent_base`（复合外键阻止跨基线集端点） |
| N12 | `task_documents.doc_state='BAD'` | 1265 | **1265** `Data truncated for column 'doc_state'` |
| N13 | 把待重标行置 `REJECTED` 并 `version+1`（清零路径） | 成功 | **rc=0**；最终 `relations` 状态统计 `ACTIVE=4, REJECTED=1` |

## 五、结论与遗留

1. **DDL 可执行**：28 张表在 MySQL 8.4.9 顺序建表通过；核心外键、生成列唯一索引、CHECK 约束均按设计生效。
2. **BR-82 无外键冲突的物理前提成立**：个人关系端点可保留旧基线；新唯一关系集端点可用 `baseline_prop_set_id` 复合外键校验同属新集。
3. **不影响数据库层的业务规则仍需服务层 + TC 覆盖**：例如 J/M 二选一、图元数/角色推导、条目全覆盖、幂等事务次序等，已分别写入接口/顺序图/验证场景设计。
4. **部署提示**：附录 B 已改为按外键依赖自动拓扑排序的**单段全量 DDL 脚本**（28 张表，顺序执行即可），与实跑脚本 `_gen/_ddl_check.sql` 拓扑顺序一致；MySQL 8.4.9 实测通过，目标 MySQL 8.0.16+（CHECK/STORED 生成列/复合外键均为向下兼容特性）。
5. **F3 非核心方法已在正式设计文档表 6-3 补登记**（`getPropositionVersion/savePropositionDraft/finalizePropositionVersion/saveAnnotationDiagram`、`DocumentService.*`、`GuideService.*`），表 7-2 同步更新，原 4 个 `TBD（说明）` 已清零。
6. **补充：BR-82 修订后新基线正向写入验证（PASS）**：在 `laas_check` 中把 `unique_proposition_sets #3` 置 `SUPERSEDED`、新建 `#4`（FORMED, revision_no=2）与 5 条 `unique_proposition_revisions`（KEPT/RELABELED），新建 `unique_relation_sets #702`（基线 `#4`）、`unique_relations #721..#723`、7 条 `unique_relation_endpoints`（`baseline_prop_set_id=4`，其中 `#722` 嵌套指向 `#721`）全部插入成功，0 外键错误；验证了“修订 → 新集 → 新唯一关系集端点”闭环的物理可行性。
