# -*- coding: utf-8 -*-
"""把 Markdown 分片装配成 Word 用例文档"""
import os
import re
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.section import WD_ORIENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG = os.path.join(BASE, "图")
# 版本治理（BL-4/T5）：版本号只在此处维护；默认输出文件名与封面「版本」统一引用，保证与提交件文件名一致。
# 当前提交基线为 v1.0；回写后的下一版为 v1.1（真源为本目录 00～07 Markdown）。
VERSION = "v1.1"
OUT = os.environ.get("UC_OUT", os.path.join(BASE, "法律论证标注与教学支持系统_用例文档_%s.docx" % VERSION))

SONG, HEI, KAI = "宋体", "黑体", "楷体"
BLUE = RGBColor(0x1A, 0x46, 0x80)
GREY = RGBColor(0x59, 0x59, 0x59)

doc = Document()

# ---------------- 基础样式 ----------------
normal = doc.styles["Normal"]
normal.font.name = SONG
normal.font.size = Pt(10.5)
normal.element.rPr.rFonts.set(qn("w:eastAsia"), SONG)
normal.paragraph_format.line_spacing = 1.4
normal.paragraph_format.space_after = Pt(4)

for name, size in (("Heading 1", 16), ("Heading 2", 13.5), ("Heading 3", 11.5)):
    st = doc.styles[name]
    st.font.name = HEI
    st.font.size = Pt(size)
    st.font.bold = True
    st.font.color.rgb = RGBColor(0x1F, 0x2A, 0x3A)
    st.element.rPr.rFonts.set(qn("w:eastAsia"), HEI)
    st.paragraph_format.space_before = Pt(14 if name == "Heading 1" else 10)
    st.paragraph_format.space_after = Pt(8 if name == "Heading 1" else 5)

sec = doc.sections[0]
sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
sec.left_margin = sec.right_margin = Cm(2.6)
sec.top_margin = sec.bottom_margin = Cm(2.4)
CONTENT_W = 15.8


def run_font(run, size=10.5, bold=False, font=SONG, color=None, italic=False):
    run.font.size = Pt(size)
    run.bold = bold
    run.italic = italic
    run.font.name = font
    run._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), font)
    if color is not None:
        run.font.color.rgb = color


# 页脚页码
_fp = sec.footer.paragraphs[0]
_fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
_r = _fp.add_run()
_f1 = OxmlElement("w:fldChar")
_f1.set(qn("w:fldCharType"), "begin")
_it = OxmlElement("w:instrText")
_it.set(qn("xml:space"), "preserve")
_it.text = " PAGE "
_f2 = OxmlElement("w:fldChar")
_f2.set(qn("w:fldCharType"), "end")
_r._r.append(_f1)
_r._r.append(_it)
_r._r.append(_f2)
_r.font.size = Pt(9)
_r.font.name = SONG
_r._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), SONG)


def para(text="", size=10.5, bold=False, font=SONG, align=None, first=0.74,
         before=0, after=4, line=1.4, color=None, style=None):
    p = doc.add_paragraph(style=style) if style else doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = line
    if first:
        pf.first_line_indent = Cm(first)
    if align is not None:
        p.alignment = align
    if text:
        run_font(p.add_run(text), size, bold, font, color)
    return p


def add_inline(p, text, size=10.5):
    text = text.replace("`", "")
    for i, seg in enumerate(text.split("**")):
        if not seg:
            continue
        run_font(p.add_run(seg), size, bold=(i % 2 == 1))


def shade(cell, fill="DCE6F4"):
    tcPr = cell._tc.get_or_add_tcPr()
    el = OxmlElement("w:shd")
    el.set(qn("w:val"), "clear")
    el.set(qn("w:color"), "auto")
    el.set(qn("w:fill"), fill)
    tcPr.append(el)


def repeat_header(row):
    trPr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:tblHeader")
    el.set(qn("w:val"), "true")
    trPr.append(el)


def no_split(row):
    trPr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:cantSplit")
    el.set(qn("w:val"), "true")
    trPr.append(el)


def add_table(rows, widths=None, size=8.5):
    ncol = max(len(r) for r in rows)
    t = doc.add_table(rows=0, cols=ncol)
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = True
    if widths is None:
        widths = {2: [3.2, 12.6], 3: [2.0, 11.4, 2.4],
                  6: [0.9, 4.2, 4.2, 2.0, 3.2, 1.3]}.get(ncol)
    for ri, row in enumerate(rows):
        cells = t.add_row().cells
        no_split(t.rows[-1])
        for ci in range(ncol):
            txt = row[ci] if ci < len(row) else ""
            cell = cells[ci]
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = Pt(1)
            p.paragraph_format.space_after = Pt(1)
            p.paragraph_format.line_spacing = 1.12
            add_inline(p, txt, size)
            if ri == 0:
                for r in p.runs:
                    r.bold = True
                shade(cell)
    if rows:
        repeat_header(t.rows[0])
    if widths:
        for row in t.rows:
            for ci, w in enumerate(widths):
                if ci < len(row.cells):
                    row.cells[ci].width = Cm(w)
    para("", after=4, first=0)
    return t


def add_image(path, width=15.4, caption=None):
    if not os.path.exists(path):
        return
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(4)
    p.add_run().add_picture(path, width=Cm(width))
    if caption:
        para(caption, 9, False, SONG, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8, color=GREY)


# ---------------- Markdown 解析 ----------------
def parse_table(lines, i):
    rows = []
    while i < len(lines) and lines[i].strip().startswith("|"):
        line = lines[i].strip().strip("|")
        cells = [c.strip() for c in line.split("|")]
        if not all(re.fullmatch(r":?-{2,}:?", c.replace(" ", "")) for c in cells if c):
            rows.append(cells)
        i += 1
    return rows, i


def add_md(lines, img_queue=None, min_level=1, img_map=None):
    img_queue = list(img_queue or [])
    i = 0
    while i < len(lines):
        raw = lines[i]
        s = raw.strip()
            # 代码块
        if s.startswith("```"):
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("```"):
                i += 1
            i += 1
            if img_queue:
                add_image(img_queue.pop(0))
            continue
        if not s:
            i += 1
            continue
        if s.startswith("|"):
            rows, i = parse_table(lines, i)
            if rows:
                add_table(rows)
            continue
        m = re.match(r"^(#{1,4})\s+(.*)$", s)
        if m:
            title = m.group(2).strip()
            if img_map:
                mm = re.match(r"^(UC-[\d.]+)", title)
                if mm and mm.group(1) in img_map:
                    add_image(os.path.join(IMG, img_map[mm.group(1)]))
            lvl = len(m.group(1))
            lvl = min(3, max(min_level, lvl))
            doc.add_heading(title, level=lvl)
            i += 1
            continue
        if s.startswith(">"):
            p = para("", first=0, after=4)
            run_font(p.add_run(s.lstrip("> ").strip()), 9.5, False, SONG, GREY, True)
            i += 1
            continue
        m = re.match(r"^[-*]\s+\[( |x)\]\s+(.*)$", s)
        if m:
            para("☐ " + m.group(2), first=0, after=2, size=10)
            i += 1
            continue
        if re.match(r"^[-*]\s+", s):
            p = doc.add_paragraph(style="List Bullet")
            p.paragraph_format.space_after = Pt(2)
            add_inline(p, re.sub(r"^[-*]\s+", "", s), 10)
            i += 1
            continue
        if re.match(r"^\d+[.、]\s+", s):
            p = doc.add_paragraph(style="List Number")
            p.paragraph_format.space_after = Pt(2)
            add_inline(p, re.sub(r"^\d+[.、]\s+", "", s), 10)
            i += 1
            continue
        p = para("", first=0.74, after=4)
        add_inline(p, s, 10.5)
        i += 1


def read(name):
    with open(os.path.join(BASE, name), encoding="utf-8-sig") as f:
        return f.read().splitlines()


def cut(lines, start_kw, end_kw=None):
    out, on = [], False
    for ln in lines:
        if ln.startswith("## ") and start_kw in ln:
            on = True
            continue
        if on and end_kw and ln.startswith("## ") and end_kw in ln:
            break
        if on:
            out.append(ln)
    return out


# ---------------- 封面 ----------------
for _ in range(3):
    para("", after=0)
para("《软件工程与计算Ⅱ》大作业", 14, True, HEI, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=10)
para("法律论证标注与教学支持系统", 26, True, HEI, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=6)
para("完整用例文档", 20, True, HEI, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=26)
para("（含系统用例图、用例列表、用例描述与用例关系）", 11, False, KAI, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=60)
para("团队：____________________", 12, False, SONG, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8)
para("成员：____________________", 12, False, SONG, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8)
para("版本：%s" % VERSION, 12, False, SONG, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8)
para("2026 年 12 月", 12, False, SONG, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8)
doc.add_page_break()

# ---------------- 目录 ----------------
doc.add_heading("目　录", level=1)
p = doc.add_paragraph()
run = p.add_run()
fld = OxmlElement("w:fldSimple")
fld.set(qn("w:instr"), r'TOC \o "1-2" \h \z \u')
inner = OxmlElement("w:r")
t = OxmlElement("w:t")
t.text = "右键此处 → 更新域，生成目录"
inner.append(t)
fld.append(inner)
run._r.addnext(fld)
para("（在 Word 中右键上方区域选择“更新域”，即可生成带页码的目录）", 9, False, KAI, first=0, after=10, color=GREY)
doc.add_page_break()

# ---------------- 第 1 章 ----------------
doc.add_heading("第 1 章　文档说明", level=1)
doc.add_heading("1.1　编写目的", level=2)
para("本文档给出“法律论证标注与教学支持系统”的完整用例模型，作为需求规格说明与后续设计、测试的依据。")
doc.add_heading("1.2　读者对象", level=2)
para("课程指导教师、甲方（法学院）、团队开发成员、后续维护者。")
doc.add_heading("1.3　文档范围", level=2)
para("覆盖标注系统（指南管理、任务管理、标注执行、冲突解决、结果输出）与教学支持（出题、作答、评阅与学情）两部分；系统边界、范围外内容与角色定义见第 2 章。")
doc.add_heading("1.4　术语约定", level=2)
para("命题、关系、个人定版、唯一命题集、唯一关系集、指南版本、标注版本、标准答案版本等术语的定义见 2.5；全文一词一义。")
doc.add_heading("1.5　修订记录", level=2)
# 修订记录：v1.0 首版；v1.1 行按 D-7 补入（版本号、日期、变更条目、依据）；
# 后续 P3/P4 回写在同一 v1.1 内累积条目并在重建前更新本行，不得预写未完成的回写内容。
add_table([["版本", "日期", "修订内容", "作者"],
           ["v1.0", "2026-11", "首版：16 个主用例 + 2 个被包含/子用例，BR-01～BR-87", "项目组"],
           ["v1.1", "2026-12", "P2 回写：四阶段流程、任务 9 态/文书 11 态、15 个 DocEvent、唯一命题集基线、多文书任务与文书级成员、指南版本 v1.2（TBD-01 关闭）；按分期更新 UC-03/03.1/05/06/07/08/09/10/11/12/13/14 相关字段与 BR-29/30/35/39/49/52/53/56/57/82 等口径；补“批次接口注记（P2 写批 410）”；回填附录 A 追溯矩阵模块/测试列。**P3 回写**：权限矩阵 07 §2.7 与 SRS 2.7 逐格一致（UC-02 教师/学生 ○、UC-11/12 标注人员 ○ 仅裁定完成后只读查看）；导出与下载按 U-10（账号级资格、403 `FORBIDDEN_CANNOT_EXPORT`、`RESULT_VIEW` 审计、受控下载、旧 `/exports` 下线）；空关系显式豁免与 6 个检查项、`PENDING_REMAP` 不阻断、`REJECTED` 不计阻断；快照同事务冻结与导出聚合；专家裁决开关创建时设定；`SM-C` 归并；403 次序 `NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR`；P3 读与导出批 410；追溯矩阵测试落地状态更新。依据：设计表 5-1/5-2、表 6-1/6-4b/6-7/6-8、C-10/C-11/C-13～C-21/C-23、U-05/U-06/U-10/U-11、BE-Q2、KD-Q5 D-05/D-06/D-07/D-10/D-15。**P3 收尾（2026-12-31）**：附录 A（`06_追溯矩阵.md`）按 qa P3 已落地的 26 条 TC 回填——测试列 `待测试落地` 占位清零（7 行缺口/转设计/冲突行改为 `无 TC（…，见 §五）`）、已落地 TC 标“（已落地）”、`tests/GAPS.md` GAP-009 引用按 CLOSED 实情改写；不增删编号、不新造 TC（依据 `tests/GAPS.md` §4、`docs/specs/qa-verify.md`）；UC-03 非功能需求补“任务 CRUD 与 E01 提交不写业务审计（仅 401/403 写 `ACCESS_DENIED`）”（GAP-019 冻结口径，依据 `docs/decisions/decided-baseline.md` §5）**P4 回写（2026-12-31）**：`00` §六 新增 20 条（教学与生产隔离四句口径）、§七 补三条已裁决项；`02` BR-31 → `<用例>/05` §8.2 D-11、BR-39⑥ → §8.1 Q-07、BR-34 按 D-10 改“已实现”；`03` UC-16～UC-18 与 BR-69/73/76/77/80 补隔离四项并新增“教学接口注记（P4）”（旧 `GET/POST /teaching/practice` 定为 404）；`05` D-10 改写、新增 Q-07（8.1 由 6→7 条）与 D-11（8.2 由 10→11 条）；`07` §2.3 补隔离四句（依据设计附录 C-22/C-05、D-12/D-14/D-15、Q-A2/U-02、Q-A7/U-08、U-09、BE-Q1(g)）。**P4 收尾（2027-01-01，按 qa P4 最终复核）**：`06_追溯矩阵.md` 教学 14 条 TC 标“（已落地）”、§一 规则 2/6 与 §7.4 补 P4 门禁实值（`test:e2e` 88/88、0 skip；`tests/GAPS.md` GAP-001～029 全部 CLOSED）、§四/§五 去掉“教学 TC 属 P4 未落地”、§7.1 设计表 7-2 行号引用更正为 `D:697-721`；手测仍未执行（`tests/acceptance/manual-checklist.md`）；编号集合不变（依据 `tests/acceptance/evidence-P4.md`、`tests/GAPS.md` §5）", "第五十六组"]],
          widths=[2.2, 3.0, 8.4, 2.2], size=9)
doc.add_page_break()

# ---------------- 第 2 章 ----------------
add_md(read("07_第2章_系统概述与边界.md"), min_level=1)
doc.add_page_break()

# ---------------- 第 3 章 ----------------
doc.add_heading("第 3 章　系统用例图与特性清单", level=1)
add_md(cut(read("04_结构部分_用例图与用例列表.md"), "一、系统用例总图", "二、局部用例图"),
       img_queue=[os.path.join(IMG, "图3-1_系统用例总图.png")])
doc.add_page_break()

# ---------------- 第 4 章 ----------------
doc.add_heading("第 4 章　用例列表", level=1)
para("下表按系统特性列出全部用例。编号只作标识，不代表阅读顺序；UC-03.1 与 UC-10 为被包含/子用例，不计入 16 个主用例。")
add_md(cut(read("04_结构部分_用例图与用例列表.md"), "三、用例列表", "四、用例关系总览"))
doc.add_page_break()

# ---------------- 第 5 章 ----------------
doc.add_heading("第 5 章　分特性用例详述", level=1)
para("每个用例按“信息表—流程表—验收表”三段给出；前置条件与后置条件只描述状态，异常流程按主事件流步骤号挂接。")
IMG_MAP = {"UC-01": "图5-1_F1_指南管理.png", "UC-03": "图5-2_F2_任务管理.png",
           "UC-06": "图5-3_F3_标注执行.png", "UC-10": "图5-4_F4_冲突解决与裁定.png",
           "UC-14": "图5-5_F5_结果输出.png", "UC-16": "图5-6_F6_教学支持.png"}

for fname in ("01_F1-F2_指南管理与任务管理.md", "02_F3-F4_命题关系标注与版本对照.md",
              "03_F4-F6_裁定输出与教学支持.md"):
    lines = [l for l in read(fname) if not l.startswith("# ")]
    add_md(lines, min_level=2, img_map=IMG_MAP)
doc.add_page_break()

# ---------------- 第 6 章 ----------------
doc.add_heading("第 6 章　用例关系总览", level=1)
add_md(cut(read("04_结构部分_用例图与用例列表.md"), "四、用例关系总览", "五、画图与检查规范"))
doc.add_page_break()

# ---------------- 第 7 章 ----------------
doc.add_heading("第 7 章　业务规则汇总", level=1)
para("下表由各用例的业务规则字段汇总而成，编号全局唯一；每条规则至少被一个用例引用。")
rules = []
for fname in ("01_F1-F2_指南管理与任务管理.md", "02_F3-F4_命题关系标注与版本对照.md",
              "03_F4-F6_裁定输出与教学支持.md"):
    cur = ""
    for ln in read(fname):
        m = re.match(r"^##\s+(UC-[\d.]+)", ln.strip())
        if m:
            cur = m.group(1)
        if ln.strip().startswith("| 业务规则 |"):
            body = ln.split("|")[2]
            for part in re.split(r"[；;]\s*(?=BR-)", body):
                mm = re.search(r"BR-(\d+)", part)
                if mm:
                    txt = re.sub(r"^BR-\d+\s*", "", part.strip())
                    rules.append(["BR-" + mm.group(1), txt, cur])
rules.sort(key=lambda x: int(x[0].split("-")[1]))
add_table([["编号", "规则内容", "所属用例"]] + rules, widths=[2.0, 11.4, 2.4], size=8)
doc.add_page_break()

# ---------------- 第 8 章 ----------------
add_md(read("05_需求冲突与默认口径.md"), min_level=1)
doc.add_page_break()

# ---------------- 附录 A ----------------
add_md(read("06_追溯矩阵.md"), min_level=1)

# ---------------- 附录 B（状态词表与 DocEvent；v1.1 新增，取自 00 编写规范 §四） ----------------
doc.add_page_break()
doc.add_heading("附录 B　状态词表与状态迁移事件（与设计表 5-1/5-2 对齐）", level=1)
para("本附录摘自《00 编写规范与术语约定》§四，供评审对照；状态枚举与迁移事件为冻结口径（四阶段、任务 9 态、文书 11 态、15 个 DocEvent）。")
add_md(cut(read("00_编写规范与术语约定.md"), "四、状态词表", "五、编号规则"), min_level=2)

doc.save(OUT)
print("saved", OUT, os.path.getsize(OUT))
