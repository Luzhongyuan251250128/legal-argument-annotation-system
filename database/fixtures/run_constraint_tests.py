#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""LAAS 约束边界测试唯一实现（db-migration owner）。

覆盖：正向夹具（22 条，含种子/夹具已覆盖部分 + 行内补充）+ N1-N13 + spec §6.4 新增 12 项 ①-⑫
      + 参考用例 REF-1364（strict 模式缺无默认 NOT NULL 列）。
      （⑬ 悬空 active 指针不由 FK 兜底，归 migrations/verify_migration.sql）

用法（仓库根执行）：
    set -a; . ./database/.env; set +a
    python database/fixtures/run_constraint_tests.py

环境变量：MYSQL_HOST(127.0.0.1) MYSQL_PORT(3306) MYSQL_USER MYSQL_PASSWORD
          TEST_DB_NAME(argument_annotator_v2_test) MYSQL_BIN(可选)
退出码：全部 PASS = 0；任一 FAIL 或环境/连接失败 = 非 0。
输出：逐例 [PASS]/[FAIL]；末行 ALL_PASS / SOME_FAILED。

生命周期：运行期重建 TEST_DB_NAME（仅该库）→ 载入 schema_v2.sql + 种子 + 00_seed_base.sql
          + a_prime.sql + 行内正向夹具 → 每用例在事务内执行并回滚（或连接断开回滚）
          → 结束重建为 schema+seed only（不留业务数据）。
"""
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
DB_DIR = os.path.dirname(HERE)
SCHEMA_V2 = os.path.join(DB_DIR, "schema_v2.sql")
SEED_BASE = os.path.join(HERE, "00_seed_base.sql")
BASELINE = os.path.join(HERE, "a_prime.sql")
LEGACY_DOCS = os.path.join(HERE, "legacy-docs.sample.json")

FORBIDDEN_DB = ("argument_annotator", "argument_annotator_v2")
FALLBACK_BIN = "C:/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe"


def die(msg):
    print("FATAL: " + msg)
    print("SOME_FAILED")
    sys.exit(2)


def env(name, default=None):
    v = os.environ.get(name)
    if v is None or v == "":
        return default
    return v


HOST = env("MYSQL_HOST", "127.0.0.1")
PORT = env("MYSQL_PORT", "3306")
USER = env("MYSQL_USER")
PASSWORD = env("MYSQL_PASSWORD")
TEST_DB = env("TEST_DB_NAME", "argument_annotator_v2_test")

if not USER or PASSWORD is None:
    die("缺少 MYSQL_USER / MYSQL_PASSWORD（请在仓库根 `set -a; . ./database/.env; set +a` 后重跑；"
        "阻断范围：约束边界测试无法实跑，GAPS 记 BLOCKED-CREDENTIALS）")

if not TEST_DB.endswith("_test") or TEST_DB in FORBIDDEN_DB:
    die("TEST_DB_NAME=%r 不合规：必须以 `_test` 结尾且不得等于 %s" % (TEST_DB, "/".join(FORBIDDEN_DB)))

MYSQL_BIN = env("MYSQL_BIN") or shutil.which("mysql") or FALLBACK_BIN
if not os.path.exists(MYSQL_BIN) and not shutil.which(MYSQL_BIN):
    die("找不到 mysql 客户端：%r（设置 MYSQL_BIN 或把 mysql 加入 PATH）" % MYSQL_BIN)

BASE_ARGS = [MYSQL_BIN, "-h", HOST, "-P", PORT, "-u", USER,
             "--default-character-set=utf8mb4", "--protocol=TCP"]


def _args(db=None):
    a = list(BASE_ARGS)
    a.append("--password=" + PASSWORD)
    if db:
        a.append(db)
    return a


def run_sql(sql=None, db=None, sql_input=None):
    """执行 SQL（sql 字符串或 stdin 文件内容）；返回 (rc, stderr)。"""
    if sql_input is not None:
        p = subprocess.run(_args(db), input=sql_input, capture_output=True, text=True,
                           encoding="utf-8", errors="replace")
    else:
        p = subprocess.run(_args(db) + ["-e", sql], capture_output=True, text=True,
                           encoding="utf-8", errors="replace")
    return p.returncode, (p.stderr or "")


def run_query(sql, db):
    p = subprocess.run(_args(db) + ["-N", "-B", "-e", sql], capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    return p.returncode, (p.stdout or "").strip(), (p.stderr or "")


def run_file(path, db):
    with io.open(path, "r", encoding="utf-8") as f:
        return run_sql(None, db=db, sql_input=f.read())


class Transient(Exception):
    """与 qa tests/db 共用 TEST_DB_NAME 时的并发冲突（另一进程 DROP/CREATE 同名库）。"""


TRANSIENT_MARKERS = ("already exists", "Unknown database", "doesn't exist",
                     "Deadlock", "Lock wait timeout")


def is_transient(text):
    return any(m in (text or "") for m in TRANSIENT_MARKERS)


def bootstrap():
    """重建 TEST_DB_NAME（仅该库）：schema_v2.sql（库名 token 替换）+ 种子。

    TEST_DB_NAME 默认与 qa tests/db 引导共用（argument_annotator_v2_test）。若两端并发，
    另一端可能在本函数 DROP 之后重建同名库（already exists）或 DROP 掉正在建的库
    （Unknown database）。故最多重试 3 次，仍失败抛 Transient 由 main() 决定是否整轮重跑。
    """
    with io.open(SCHEMA_V2, "r", encoding="utf-8") as f:
        ddl = f.read()
    ddl = ddl.replace("argument_annotator_v2", TEST_DB)
    last = ""
    for attempt in (1, 2, 3):
        rc, err = run_sql("DROP DATABASE IF EXISTS `%s`;" % TEST_DB)
        if rc != 0 and not is_transient(err):
            raise Transient("DROP DATABASE %s 失败：%s" % (TEST_DB, err.strip()))
        rc, err = run_sql(None, sql_input=ddl)
        if rc == 0:
            return hashlib.sha256(ddl.encode("utf-8")).hexdigest()
        last = err.strip()
        if not is_transient(last):
            raise Transient("schema_v2.sql 执行失败：%s" % last)
        sys.stderr.write("bootstrap 第 %d 次尝试冲突（%s），重试…\n"
                         % (attempt, last.splitlines()[-1] if last else ""))
        time.sleep(2)
    raise Transient("schema_v2.sql 执行失败：%s" % last)


def load_fixture(path):
    rc, err = run_file(path, TEST_DB)
    return rc, err.strip()


# --------------------------------------------------------------------------------------
# legacy-docs.sample.json 校验（FE-Q4/DB-Q4 旧文书回归夹具；纯 JSON，不依赖数据库）
# --------------------------------------------------------------------------------------
def validate_legacy_docs():
    """校验 JSON 可解析、textLengthUtf16 一致、每个 proposition 的 [start,end) 在 UTF-16 下 slice 回环一致、
    关系 dedupKey 与端点一致、索引不越界。返回 [(ok, tag, label, detail), ...]。"""
    try:
        with io.open(LEGACY_DOCS, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception as exc:  # noqa: BLE001
        return [(False, "JSON-0", "legacy-docs.sample.json 可解析", str(exc)[:200])]

    out = [(True, "JSON-0",
            "legacy-docs.sample.json 可解析（_meta + %d 份文书）" % len(data.get("documents", [])),
            "knownDrift=%d 条" % len(data.get("_meta", {}).get("knownDrift", [])))]
    required = ("documentId", "docCode", "title", "sourceText", "textLengthUtf16", "reasonStart",
                "reasonEnd", "propositions", "relations", "taskId", "taskDocumentId", "docState")
    for i, d in enumerate(data.get("documents", []), start=1):
        errs = []
        missing = [k for k in required if k not in d]
        if missing:
            errs.append("缺字段 %s" % ",".join(missing))
        src = d.get("sourceText", "")
        b = src.encode("utf-16-le")
        u16len = len(b) // 2
        if u16len != d.get("textLengthUtf16"):
            errs.append("textLengthUtf16=%s 实测 %d" % (d.get("textLengthUtf16"), u16len))
        rs, re_ = d.get("reasonStart"), d.get("reasonEnd")
        if not (isinstance(rs, int) and isinstance(re_, int) and 0 <= rs < re_ <= u16len):
            errs.append("reason 区间非法 [%s,%s)" % (rs, re_))
        codes = [p.get("propCode") for p in d.get("propositions", [])]
        if len(codes) != len(set(codes)):
            errs.append("propCode 重复")
        for pr in d.get("propositions", []):
            st, en = pr.get("startIndex"), pr.get("endIndex")
            if not (isinstance(st, int) and isinstance(en, int) and 0 <= st < en <= u16len):
                errs.append("%s 索引非法 [%s,%s)" % (pr.get("propCode"), st, en))
                continue
            sl = b[st * 2:en * 2].decode("utf-16-le")
            if sl != pr.get("text"):
                errs.append("%s slice=%r != text=%r" % (pr.get("propCode"), sl, pr.get("text")))
        rel_codes = [r.get("relCode") for r in d.get("relations", [])]
        refs_allowed = set(codes) | set(rel_codes)
        for rel in d.get("relations", []):
            eps = sorted(rel.get("endpoints", []), key=lambda e: e.get("ordinal", -1))
            if [e.get("ordinal") for e in eps] != list(range(len(eps))):
                errs.append("%s ordinal 非 0..n-1" % rel.get("relCode"))
            refs = [e.get("ref") for e in eps]
            if any(r not in refs_allowed for r in refs):
                errs.append("%s 端点 ref 未知" % rel.get("relCode"))
            if rel.get("typeCode") in ("S", "A"):
                for e in eps:
                    want = "SOURCE" if e.get("ordinal") == 0 else "TARGET"
                    if e.get("endpointRole") != want:
                        errs.append("%s ordinal %s 角色应为 %s"
                                    % (rel.get("relCode"), e.get("ordinal"), want))
                key_refs = refs
            else:
                key_refs = sorted(refs)
            want_key = "%s|%s" % (rel.get("typeCode"), "|".join(key_refs))
            if rel.get("dedupKey") != want_key:
                errs.append("%s dedupKey=%s 应为 %s"
                            % (rel.get("relCode"), rel.get("dedupKey"), want_key))
        out.append((not errs, "JSON-%d" % i,
                    "文书 #%s %s（%d 命题 / %d 关系 / %d 码元）"
                    % (d.get("documentId"), d.get("docCode"), len(d.get("propositions", [])),
                       len(d.get("relations", [])), u16len),
                    "; ".join(errs)[:300] or "slice 回环一致"))
    return out


# --------------------------------------------------------------------------------------
# 行内正向夹具（a_prime.sql 未含；后续约束用例依赖）
# --------------------------------------------------------------------------------------
POSITIVE = [
    ("P1 unique_relation_sets #701（FORMED，基线 #3）",
     "INSERT INTO unique_relation_sets (id, task_document_id, guideline_version_id, round_no, revision_no,"
     " unique_proposition_set_id, status, declare_no_relation, based_on_version_ids, formed_by, formed_at, version)"
     " VALUES (701, 42, 1, 1, 1, 3, 'FORMED', 0, JSON_ARRAY(31, 32), 21, '2026-01-03 09:00:00', 1)"),
    ("P2 unique_relations #711/#712/#713（S(p1,p2) / A(p3,r1) / J(p2,p4,p5)）",
     "INSERT INTO unique_relations (id, unique_relation_set_id, guideline_version_id, unique_proposition_set_id,"
     " rel_code, relation_type_id, type_code, dedup_key) VALUES"
     " (711, 701, 1, 3, 'r1', 1, 'S', 'S|p1|p2'),"
     " (712, 701, 1, 3, 'r2', 2, 'A', 'A|p3|r1'),"
     " (713, 701, 1, 3, 'r3', 3, 'J', 'J|p2|p4|p5')"),
    ("P3 unique_relation_endpoints 7 条（含嵌套 child_unique_relation_id=711）",
     "INSERT INTO unique_relation_endpoints (unique_relation_id, unique_relation_set_id, baseline_prop_set_id,"
     " ordinal, endpoint_role, endpoint_type, unique_proposition_id, child_unique_relation_id) VALUES"
     " (711, 701, 3, 0, 'SOURCE', 'UNIQUE_PROPOSITION', 101, NULL),"
     " (711, 701, 3, 1, 'TARGET', 'UNIQUE_PROPOSITION', 102, NULL),"
     " (712, 701, 3, 0, 'SOURCE', 'UNIQUE_PROPOSITION', 103, NULL),"
     " (712, 701, 3, 1, 'TARGET', 'UNIQUE_RELATION', NULL, 711),"
     " (713, 701, 3, 0, 'MEMBER', 'UNIQUE_PROPOSITION', 102, NULL),"
     " (713, 701, 3, 1, 'MEMBER', 'UNIQUE_PROPOSITION', 104, NULL),"
     " (713, 701, 3, 2, 'MEMBER', 'UNIQUE_PROPOSITION', 105, NULL)"),
    ("P4 export_snapshots #901（unique_relation_set_id=701）",
     "INSERT INTO export_snapshots (id, task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id,"
     " guideline_version_id, snapshot_json, content_hash, frozen_by)"
     " VALUES (901, 88, 42, 3, 701, 1, JSON_OBJECT('ok', TRUE, 'guidelineVersion', 'v1.2'), REPEAT('c', 64), 21)"),
    ("P5 adjudication_items 合法 ADOPT + 理由≥10 字",
     "INSERT INTO adjudication_items (adjudication_id, item_type, target_key, action, adopted_version_id, reason,"
     " created_by) VALUES (55, 'RELATION', 'S|p1|p2', 'ADOPT', 31, '采纳版本31的这一条裁定理由说明', 21)"),
    ("P6 unique_proposition_sets #4（SUPERSEDED，供 ⑦ 修订映射用例引用）",
     "INSERT INTO unique_proposition_sets (id, task_document_id, guideline_version_id, round_no, revision_no, status,"
     " supersedes_set_id, based_on_version_ids, formed_by, formed_at, version)"
     " VALUES (4, 42, 1, 1, 2, 'SUPERSEDED', 3, JSON_ARRAY(31, 32), 21, '2026-01-03 10:00:00', 1)"),
]

# --------------------------------------------------------------------------------------
# 约束边界用例：(id, 说明, SQL, 期望, isolate)
#   expect = "ok" 或 mysql 错误码字符串；isolate=True 时事务内执行并回滚
# --------------------------------------------------------------------------------------
CASES = [
    # ---- N1-N13（round6_ddl_execution.md:36-51）----
    ("N1", "同 annotation_version 重复 ACTIVE dedup_key → 1062",
     "INSERT INTO relations (annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code,"
     " relation_type_id, type_code, dedup_key, status) VALUES (31, 1, 3, 'r9', 1, 'S', 'S|p1|p2', 'ACTIVE')",
     "1062", True),
    ("N11", "同 dedup_key 但 PENDING_RELABEL 允许暂存 → 0",
     "INSERT INTO relations (annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code,"
     " relation_type_id, type_code, dedup_key, status) VALUES (31, 1, 3, 'r8', 1, 'S', 'S|p1|p2', 'PENDING_RELABEL')",
     "ok", False),
    ("N11b", "N11 行改回 ACTIVE → 1062（active_dedup_key 生成列）",
     "UPDATE relations SET status='ACTIVE' WHERE annotation_version_id=31 AND rel_code='r8'",
     "1062", True),
    ("N2", "relation_endpoints 指向个人命题 propositions(#1001) → 1452",
     "INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal,"
     " endpoint_role, endpoint_type, proposition_id) VALUES (303, 31, 3, 3, 'MEMBER', 'PROPOSITION', 1001)",
     "1452", True),
    ("N3", "同一文书第二个 FORM 唯一命题集 → 1062",
     "INSERT INTO unique_proposition_sets (task_document_id, guideline_version_id, round_no, revision_no, status,"
     " based_on_version_ids, formed_by) VALUES (42, 1, 1, 2, 'FORMED', JSON_ARRAY(31, 32), 21)",
     "1062", True),
    ("N4", "同一唯一关系集第二个快照 → 1062",
     "INSERT INTO export_snapshots (task_id, task_document_id, unique_proposition_set_id, unique_relation_set_id,"
     " guideline_version_id, snapshot_json, content_hash, frozen_by)"
     " VALUES (88, 42, 3, 701, 1, JSON_OBJECT('ok', TRUE), REPEAT('d', 64), 21)",
     "1062", True),
    ("N5", "同一文书第二名裁定人员 → 1062（adjudicator_slot）",
     "INSERT INTO task_document_members (task_document_id, user_id, member_role, assigned_by)"
     " VALUES (42, 99, 'ADJUDICATOR', 8)",
     "1062", True),
    ("N6", "动作驱动理由去空白<10 字 → 3819",
     "INSERT INTO adjudication_items (adjudication_id, item_type, target_key, action, adopted_version_id, reason,"
     " created_by) VALUES (55, 'RELATION', 'S|p1|p3', 'ADOPT', 31, '同意', 21)",
     "3819", True),
    ("N7", "AUTO_PASS 附带 reason → 3819",
     "INSERT INTO adjudication_items (adjudication_id, item_type, target_key, action, reason, created_by)"
     " VALUES (55, 'RELATION', 'A|p3|r1', 'AUTO_PASS', 'aaaaaaaaaaaa', 21)",
     "3819", True),
    ("N7b", "AUTO_PASS 无 reason → 0",
     "INSERT INTO adjudication_items (adjudication_id, item_type, target_key, action, created_by)"
     " VALUES (55, 'RELATION', 'A|p3|r1', 'AUTO_PASS', 21)",
     "ok", True),
    ("N8", "同端点集另插 M（与 J 键不同）→ 0（J/M 并存交应用层判定）",
     "INSERT INTO relations (annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code,"
     " relation_type_id, type_code, dedup_key, status) VALUES (31, 1, 3, 'r4', 4, 'M', 'M|p2|p4|p5', 'ACTIVE')",
     "ok", True),
    ("N9", "同一文书第二个 FORM 唯一关系集 → 1062",
     "INSERT INTO unique_relation_sets (task_document_id, guideline_version_id, round_no, revision_no,"
     " unique_proposition_set_id, status, declare_no_relation, based_on_version_ids, formed_by)"
     " VALUES (42, 1, 1, 2, 3, 'FORMED', 0, JSON_ARRAY(31, 32), 21)",
     "1062", True),
    ("N10", "空关系声明理由去空白<10 字 → 3819",
     "UPDATE unique_relation_sets SET declare_no_relation=1, no_relation_reason='无关系' WHERE id=701",
     "3819", True),
    ("N11c", "唯一关系集端点跨基线集（baseline=4 而命题 #103 属 set 3；避开 #101 的 (relation,prop) 唯一键以稳定命中 FK）→ 1452",
     "INSERT INTO unique_relation_endpoints (unique_relation_id, unique_relation_set_id, baseline_prop_set_id,"
     " ordinal, endpoint_role, endpoint_type, unique_proposition_id)"
     " VALUES (711, 701, 4, 2, 'MEMBER', 'UNIQUE_PROPOSITION', 103)",
     "1452", True),
    ("N12", "非法 doc_state 枚举值 → 1265",
     "UPDATE task_documents SET doc_state='BAD' WHERE id=42",
     "1265", True),
    ("N13", "待重标行置 REJECTED + version+1（清零路径）→ 0",
     "UPDATE relations SET status='REJECTED', status_reason='REJECTED_BY_ADJUDICATOR', version=version+1"
     " WHERE annotation_version_id=31 AND rel_code='r8'",
     "ok", True),

    # ---- spec §6.4 新增 ①-⑫ ----
    ("①a", "chk_documents_reason：reason_end<=reason_start → 3819",
     "INSERT INTO documents (doc_code, title, source_text, text_length_utf16, source_hash, reason_start, reason_end)"
     " VALUES ('DX1', '负例文书1', '短文本', 10, REPEAT('e', 64), 10, 5)",
     "3819", True),
    ("①b", "chk_documents_reason：reason_end>text_length_utf16 → 3819",
     "INSERT INTO documents (doc_code, title, source_text, text_length_utf16, source_hash, reason_start, reason_end)"
     " VALUES ('DX2', '负例文书2', '短文本', 10, REPEAT('f', 64), 0, 99)",
     "3819", True),
    ("②a", "chk_av_relation_ups：PROPOSITION 阶段带 unique_proposition_set_id → 3819",
     "INSERT INTO annotation_versions (task_document_id, guideline_version_id, annotator_id, stage, round_no,"
     " version_no, status, unique_proposition_set_id) VALUES (42, 1, 11, 'PROPOSITION', 1, 2, 'DRAFT', 3)",
     "3819", True),
    ("②b", "chk_av_relation_ups：RELATION 阶段缺 unique_proposition_set_id → 3819",
     "INSERT INTO annotation_versions (task_document_id, guideline_version_id, annotator_id, stage, round_no,"
     " version_no, status, unique_proposition_set_id) VALUES (42, 1, 12, 'RELATION', 1, 2, 'DRAFT', NULL)",
     "3819", True),
    ("③", "uk_av_version：同 (td, annotator, stage, round, version) 重复 → 1062",
     "INSERT INTO annotation_versions (task_document_id, guideline_version_id, annotator_id, stage, round_no,"
     " version_no, status) VALUES (42, 1, 11, 'PROPOSITION', 1, 1, 'DRAFT')",
     "1062", True),
    ("④a", "chk_prop_range：propositions end<=start → 3819",
     "INSERT INTO propositions (annotation_version_id, guideline_version_id, prop_code, text, start_index, end_index)"
     " VALUES (30, 1, 'p9', '负例命题', 10, 5)",
     "3819", True),
    ("④b", "chk_up_range：unique_propositions end<=start → 3819",
     "INSERT INTO unique_propositions (unique_proposition_set_id, guideline_version_id, prop_code, text,"
     " start_index, end_index, sort_order) VALUES (3, 1, 'p9', '负例唯一命题', 10, 5, 9)",
     "3819", True),
    ("⑤a", "chk_re_kind：端点同时给 proposition_id 与 child_relation_id → 3819",
     "INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal,"
     " endpoint_role, endpoint_type, proposition_id, child_relation_id)"
     " VALUES (302, 31, 3, 2, 'MEMBER', 'PROPOSITION', 104, 301)",
     "3819", True),
    ("⑤b", "chk_re_kind：端点两个引用都为空 → 3819",
     "INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal,"
     " endpoint_role, endpoint_type, proposition_id, child_relation_id)"
     " VALUES (302, 31, 3, 3, 'MEMBER', 'PROPOSITION', NULL, NULL)",
     "3819", True),
    ("⑤c", "chk_re_noself：嵌套子关系指向自身 → 3819",
     "INSERT INTO relation_endpoints (relation_id, annotation_version_id, unique_proposition_set_id, ordinal,"
     " endpoint_role, endpoint_type, proposition_id, child_relation_id)"
     " VALUES (302, 31, 3, 4, 'MEMBER', 'RELATION', NULL, 302)",
     "3819", True),
    ("⑥a", "chk_pm_status：MAPPED 但 unique_proposition_id 为空 → 3819",
     "INSERT INTO proposition_mappings (task_document_id, unique_proposition_set_id, unique_proposition_id,"
     " personal_proposition_id, map_status) VALUES (42, 3, NULL, 1001, 'MAPPED')",
     "3819", True),
    ("⑥b", "chk_pm_status：PENDING_REMAP 但带 unique_proposition_id → 3819",
     "INSERT INTO proposition_mappings (task_document_id, unique_proposition_set_id, unique_proposition_id,"
     " personal_proposition_id, map_status) VALUES (42, 3, 101, 1001, 'PENDING_REMAP')",
     "3819", True),
    ("⑦a", "chk_upr_action：REMOVED 却带 to_proposition_id → 3819",
     "INSERT INTO unique_proposition_revisions (task_document_id, from_prop_set_id, to_prop_set_id,"
     " from_proposition_id, to_proposition_id, action)"
     " VALUES (42, 3, 4, 101, 102, 'REMOVED')",
     "3819", True),
    ("⑦b", "chk_upr_action：KEPT 却缺 to_proposition_id → 3819",
     "INSERT INTO unique_proposition_revisions (task_document_id, from_prop_set_id, to_prop_set_id,"
     " from_proposition_id, to_proposition_id, action)"
     " VALUES (42, 3, 4, 101, NULL, 'KEPT')",
     "3819", True),
    ("⑦c", "chk_upr_set：from_prop_set_id = to_prop_set_id → 3819",
     "INSERT INTO unique_proposition_revisions (task_document_id, from_prop_set_id, to_prop_set_id,"
     " from_proposition_id, to_proposition_id, action)"
     " VALUES (42, 4, 4, 101, 102, 'KEPT')",
     "3819", True),
    ("⑧", "chk_adj_submitted：SUBMITTED 的 PROPOSITION 裁定缺唯一命题集 → 3819",
     "INSERT INTO adjudications (task_document_id, stage, round_no, adjudicator_id, status,"
     " unique_proposition_set_id) VALUES (42, 'PROPOSITION', 1, 21, 'SUBMITTED', NULL)",
     "3819", True),
    ("⑨", "chk_er_resolved：RESOLVED 但缺 conclusion/resolved_at → 3819",
     "INSERT INTO expert_referrals (task_document_id, adjudication_id, target_key, dispute_point, question,"
     " status, created_by) VALUES (42, 55, 'S|p1|p2', '负例争议点', '负例问题', 'RESOLVED', 21)",
     "3819", True),
    ("⑩a", "chk_exp_kind：task_document_id 非空但 snapshot_id 为空 → 3819",
     "INSERT INTO exports (task_id, task_document_id, snapshot_id, manifest_json, filename, format,"
     " guideline_version_id, guideline_version, file_path, created_by)"
     " VALUES (88, 42, NULL, NULL, 'x.json', 'JSON', 1, 'v1.2', 'legacy/x', 8)",
     "3819", True),
    ("⑩b", "chk_exp_kind：task_document_id/snapshot_id/manifest_json 全空 → 3819",
     "INSERT INTO exports (task_id, task_document_id, snapshot_id, manifest_json, filename, format,"
     " guideline_version_id, guideline_version, file_path, created_by)"
     " VALUES (88, NULL, NULL, NULL, 'x.json', 'JSON', 1, 'v1.2', 'legacy/x', 8)",
     "3819", True),
    ("⑩c", "chk_exp_kind：单文书形又同时带 manifest_json → 3819",
     "INSERT INTO exports (task_id, task_document_id, snapshot_id, manifest_json, filename, format,"
     " guideline_version_id, guideline_version, file_path, created_by)"
     " VALUES (88, 42, 901, JSON_OBJECT('snapshot_ids', JSON_ARRAY(901)), 'x.json', 'JSON', 1, 'v1.2', 'legacy/x', 8)",
     "3819", True),
    ("⑪a", "chk_rel_type_code：relations.type_code 非法（'X'）→ 3819",
     "INSERT INTO relations (annotation_version_id, guideline_version_id, unique_proposition_set_id, rel_code,"
     " relation_type_id, type_code, dedup_key, status) VALUES (31, 1, 3, 'r9', 1, 'X', 'X|p1|p2', 'ACTIVE')",
     "3819", True),
    ("⑪b", "chk_grt_code：guideline_relation_types.code 非法（'X'）→ 3819",
     "INSERT INTO guideline_relation_types (guideline_version_id, code, name, min_arity, ordered)"
     " VALUES (1, 'X', '负例关系类型', 2, 0)",
     "3819", True),
    ("⑫", "uk_tdm_td_user：同人同文书双角色成员行 → 1062",
     "INSERT INTO task_document_members (task_document_id, user_id, member_role, assigned_by)"
     " VALUES (42, 11, 'ADJUDICATOR', 8)",
     "1062", True),

    # ---- 参考用例（非 ①-⑫ 范围：strict 缺列 1364 / NULL 1048 / ENUM 隐式首值，供迁移与 G3 参考）----
    ("REF-1364", "非 ENUM 的 NOT NULL 无默认列缺失 → 1364（strict）",
     "INSERT INTO idempotency_records (scope) VALUES ('EXPORT')",
     "1364", True),
    ("REF-1364b", "ENUM NOT NULL 无默认列缺失（audit_logs.event_type）→ MySQL 8.4 strict 报 1364 / 本机 26.7.0 取首值 GUIDELINE（两种行为均接受）",
     "INSERT INTO audit_logs (action) VALUES ('task.reset')",
     "ok_or_1364", True),
    ("REF-1048", "audit_logs.event_type 显式 NULL → 1048",
     "INSERT INTO audit_logs (event_type, action) VALUES (NULL, 'task.reset')",
     "1048", True),
    ("REF-1265", "audit_logs.event_type 非法枚举值 → 1265",
     "INSERT INTO audit_logs (event_type, action) VALUES ('UNKNOWN', 'task.reset')",
     "1265", True),
]


def exec_case(sql, isolate):
    if isolate:
        stmt = "START TRANSACTION;\n" + sql + ";\nROLLBACK;"
    else:
        stmt = sql + ";"
    return run_sql(stmt, db=TEST_DB)


def _run_suite():
    """跑一轮完整套件；返回 (results, lines, collided)。"""
    lines = []
    results = []

    def emit(s):
        lines.append(s)

    emit("== LAAS 约束边界测试（database/fixtures/run_constraint_tests.py）==")
    emit("mysql client : %s" % MYSQL_BIN)
    emit("target db    : %s (host=%s port=%s user=%s)" % (TEST_DB, HOST, PORT, USER))

    ddl_hash = bootstrap()
    emit("DDL source   : database/schema_v2.sql sha256=%s" % ddl_hash)

    rc, out, err = run_query("SELECT VERSION(), @@sql_mode;", TEST_DB)
    if rc != 0:
        raise Transient("无法连接 MySQL：%s" % err.strip())
    cols = out.splitlines()[0].split("\t") if out else ["", ""]
    ver = cols[0]
    mode = cols[1] if len(cols) > 1 else ""
    emit("MySQL version: %s" % ver)
    emit("sql_mode     : %s" % mode)
    if "STRICT_TRANS_TABLES" not in mode:
        die("sql_mode 缺 STRICT_TRANS_TABLES，结果不可作为验收依据")
    try:
        vnum = tuple(int(x) for x in ver.split("-")[0].split(".")[:3])
    except ValueError:
        die("无法解析 MySQL 版本：%r" % ver)
    if vnum < (8, 0, 16):
        die("MySQL 版本需 ≥ 8.0.16（当前 %s）：CHECK/STORED 生成列不生效" % ver)

    def first_line(text):
        for ln in (text or "").splitlines():
            s = ln.strip()
            if s and "Using a password" not in s:
                return s[:200]
        return ""

    def record(ok, tag, label, detail):
        results.append((ok, detail))
        emit("[%s] %s %s%s" % ("PASS" if ok else "FAIL", tag, label, (" | " + detail) if detail else ""))

    # 1) legacy-docs.sample.json 校验（FE-Q4/DB-Q4；纯 JSON，不依赖数据库）
    for ok, tag, label, detail in validate_legacy_docs():
        record(ok, tag, label, detail)

    # 2) 夹具加载（种子在 schema_v2.sql；00_seed_base.sql；基线 A′）
    for tag, path in (("FIX1", SEED_BASE), ("FIX2", BASELINE)):
        rc, err = load_fixture(path)
        record(rc == 0, tag, "载入夹具 %s" % os.path.basename(path), first_line(err))

    # 3) 行内正向夹具（22 条正向夹具中 a_prime/种子未覆盖的部分）
    for label, sql in POSITIVE:
        rc, err = exec_case(sql, False)
        record(rc == 0, "POS", label, first_line(err))

    # 4) 约束边界用例
    for cid, label, sql, expect, isolate in CASES:
        rc, err = exec_case(sql, isolate)
        first = first_line(err)
        if expect == "ok":
            ok = (rc == 0)
            detail = first if first else "rc=0"
        elif expect == "ok_or_1364":
            # MySQL 8.4 标准 strict 行为报 1364；本机 26.7.0 对 ENUM NOT NULL 无默认列取首值返回 rc=0。
            ok = (rc == 0) or (rc != 0 and "1364" in err)
            detail = first if rc != 0 else "rc=0"
        else:
            ok = (rc != 0) and (expect in err)
            detail = first
        record(ok, cid, label, detail)

    # 5) 收尾：重建为 schema + seed only（不留业务数据）
    bootstrap()
    rc, out, _ = run_query(
        "SELECT CONCAT_WS(',', "
        "(SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='%s'),"
        "(SELECT COUNT(*) FROM users), (SELECT COUNT(*) FROM tasks), (SELECT COUNT(*) FROM documents));" % TEST_DB,
        TEST_DB)
    emit("== 收尾状态（表数,users,tasks,documents）：%s ==" % out.replace("\t", ","))

    collided = any((not ok) and is_transient(detail) for ok, detail in results)
    return results, lines, collided


def main():
    """整轮最多重跑 3 次（应对与 qa tests/db 共用 TEST_DB_NAME 时的并发冲突）。"""
    results = lines = None
    for attempt in (1, 2, 3):
        try:
            results, lines, collided = _run_suite()
        except Transient as exc:
            if attempt < 3:
                sys.stderr.write("第 %d 轮遇并发/环境冲突（%s），整轮重跑…\n"
                                 % (attempt, str(exc).splitlines()[-1][:160]))
                time.sleep(3)
                continue
            print("FATAL: %s" % exc)
            print("（若为并发冲突，请与 qa tests/db 串行执行，或用 TEST_DB_NAME=<另一 _test 库> 隔离）")
            print("SOME_FAILED")
            return 2
        if not collided or attempt == 3:
            break
        sys.stderr.write("第 %d 轮出现并发冲突（%s），整轮重跑…\n" % (attempt, "TEST_DB_NAME 被并发 DROP/CREATE"))
        time.sleep(3)

    print("\n".join(lines))
    passed = sum(1 for ok, _ in results if ok)
    total = len(results)
    print("== 合计 %d 例：PASS %d / FAIL %d ==" % (total, passed, total - passed))
    print("ALL_PASS" if passed == total else "SOME_FAILED")
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
