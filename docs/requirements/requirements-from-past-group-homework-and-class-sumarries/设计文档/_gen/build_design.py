# -*- coding: utf-8 -*-
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEBATE = os.path.join(ROOT, "_debate")
FIGDIR = os.path.join(ROOT, "图")
sys.path.insert(0, HERE)
from doc_helpers import Doc, DOC_VERSION
import content_a
import content_b

OUT = os.path.join(ROOT, "法律论证标注与教学支持系统_设计文档_第56组_%s.docx" % DOC_VERSION)


def extract_blocks(path):
    lines = open(path, encoding="utf-8").read().splitlines()
    blocks = {}
    inb = False
    start = 0
    for i, l in enumerate(lines, 1):
        if l.strip().startswith("```"):
            if not inb:
                inb = True
                start = i
            else:
                blocks[start] = "\n".join(lines[start:i - 1])
                inb = False
    return blocks


def clean_sql(st):
    repl = [
        ("每文书恰 1 名裁定人（A-08）；生成列只读", "每文书恰 1 名裁定人；生成列只读"),
        ("个人关系端点（A-04：FK→unique_propositions；修订不修改本表，重绑覆盖存 adjudication_items）", "个人关系端点（FK→unique_propositions；修订不修改本表，重绑覆盖存 adjudication_items）"),
        ("唯一关系集头（A-03/A-07；无 DRAFT；空关系显式声明）", "唯一关系集头（无 DRAFT；空关系需显式声明）"),
        ("A-16 旧 decisions_json 只读存档", "旧 decisions_json 只读存档"),
        ("主键，文档记号 #rev；即 R5 建议的 revision_id", "主键，文档记号 #rev"),
        ("导出快照（每文书每生效唯一关系集一份；提交事务内冻结；R4 断言本表而非 task_documents.snapshot_id）", "导出快照（每文书每生效唯一关系集一份；提交事务内冻结）"),
        ("Export，写 MEMBER_PERMISSION 审计（P2-05）", "Export，写 MEMBER_PERMISSION 审计"),
        ("指南版本（A-09、BR-02）", "指南版本（BR-02）"),
        ("图示布局（P0-05：新增 ADJUDICATION_DRAFT、rendered_json、diagram_hash；多态 owner 无 FK）", "图示布局（owner_type 含 ADJUDICATION_DRAFT；rendered_json/diagram_hash；多态 owner 无 FK）"),
        ("专家裁决争议条目（A-12/BR-58-60；线下角色不建账号）", "专家裁决争议条目（BR-58~60；线下角色不建账号）"),
        ("NULL=任务级汇总导出（A-07）", "NULL=任务级汇总导出"),
        ("导出记录（A-07/BR-64；只增不改不删；guideline_version_id 与文本快照并存）", "导出记录（BR-64；只增不改不删；guideline_version_id 与文本快照并存）"),
        ("'P0-05 方案①：REJECTED=业务规则阻断'", "'REJECTED=业务规则阻断'"),
        ("幂等记录（A-13；成功与业务同事务写入，失败/阻断整体回滚不留记录；长度 32/128/64 冻结", "幂等记录（成功与业务同事务写入，失败/阻断整体回滚不留记录；长度 32/128/64"),
        ("示例见 §5.2", "示例：S|p1|p2（关系键格式见第 6.4 节 I-6）"),
        # P4/T9 回写（D-04）：idempotency_records.request_hash 注释由“operatorId + route + body”
        # 统一为伪代码 6-1 的 requestHash 口径，与 SRS/用例/实现一致。
        ("COMMENT 'sha256(canonical(server-derived operatorId + route + body))'",
         "COMMENT 'sha256(canonicalStringify({operatorId, taskId, documentId, cmd}))，以伪代码 6-1 为准（requestHash）'"),
    ]
    for a, b in repl:
        st = st.replace(a, b)
    st = re.sub(r"（(?:A|P)\d-\d\d[^）]*）", "", st)
    return st


def topo_ddl(main_sql, app_sql):
    sql = main_sql + "\n" + app_sql
    stmts = [x.strip() for x in re.split(r";\s*\n", sql) if x.strip()]
    tables = {}
    for st in stmts:
        m = re.search(r"CREATE TABLE\s+(\w+)", st)
        if not m:
            continue
        name = m.group(1)
        refs = set(re.findall(r"REFERENCES\s+(\w+)", st)) - {name}
        tables[name] = (st, refs)
    order, done, visiting = [], set(), set()

    def visit(n):
        if n in done:
            return
        if n in visiting:
            raise RuntimeError("cyclic FK at " + n)
        visiting.add(n)
        for r in sorted(tables[n][1]):
            if r in tables:
                visit(r)
        visiting.remove(n)
        done.add(n)
        order.append(n)

    for n in tables:
        visit(n)
    return "\n".join(clean_sql(tables[n][0]).rstrip().rstrip(";") + ";" for n in order), order


def main():
    reg = os.path.join(DEBATE, "round5_R3_定稿注册表.md")
    blocks = extract_blocks(reg)
    keys = sorted(blocks)
    main_sql = blocks[[k for k in keys if 235 <= k <= 245][0]]
    app_sql = blocks[[k for k in keys if 575 <= k <= 582][0]]
    ts_block = blocks[[k for k in keys if 505 <= k <= 512][0]]
    ddl_all, order = topo_ddl(main_sql, app_sql)
    code_js = open(os.path.join(HERE, "code_6_1.txt"), encoding="utf-8").read()
    d = Doc()
    content_a.build(d, lambda name: os.path.join(FIGDIR, name))
    d.pagebreak()
    content_b.build(d, lambda name: os.path.join(FIGDIR, name), ddl_all, code_js, ts_block)
    d.save(OUT)
    print("saved:", OUT)
    print("tables:", len(order), "| size KB:", round(os.path.getsize(OUT) / 1024, 1))
    for pat in [r"A-\d\d", r"P\d-\d\d", r"\bR[1-5]\b"]:
        print("ddl residual", pat, len(re.findall(pat, ddl_all)))


if __name__ == "__main__":
    main()
