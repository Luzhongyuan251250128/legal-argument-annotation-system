# -*- coding: utf-8 -*-
"""把 SRS Markdown 分片装配成 Word 文档（IEEE 830 + 版本 5）。"""
import os
import re

from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.section import WD_ORIENT, WD_SECTION
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(BASE, "_src")
# 版本治理（BL-4/Q-A4，T5）：版本号与文档编号只在此处维护；
# 默认输出文件名、封面「版本」、文档信息、页眉统一引用，保证与提交件文件名一致。
# 当前提交基线为《…_v1.1_评审修订.docx》；回写后的下一版为 v1.2（真源 `_src/01～05`）。
VERSION = "v1.2"
DOC_NO = "SRS-LAAS-56-" + VERSION
OUT = os.environ.get("SRS_OUT", os.path.join(BASE, "法律论证标注与教学支持系统_软件需求规格说明书_%s.docx" % VERSION))
IMG_UC = os.path.join(os.path.dirname(BASE), "用例", "图")
IMG_SEQ = os.path.join(os.path.dirname(BASE), "第一次作业", "个人作业", "图")
IMG_ERD = os.path.join(os.path.dirname(BASE), "第一次作业", "第二次个人作业", "图")

SONG, HEI, KAI = "宋体", "黑体", "楷体"
BLUE = RGBColor(0x1A, 0x46, 0x80)
GREY = RGBColor(0x59, 0x59, 0x59)
HDR_FILL = "E8EEF7"
BORDER = "BFC7D2"

doc = Document()

# ---------------- 基础样式 ----------------
normal = doc.styles["Normal"]
normal.font.name = SONG
normal.font.size = Pt(10.5)
normal.element.rPr.rFonts.set(qn("w:eastAsia"), SONG)
normal.paragraph_format.line_spacing = 1.42
normal.paragraph_format.space_after = Pt(4)

for name, size in (("Heading 1", 16), ("Heading 2", 13.5), ("Heading 3", 11.5), ("Heading 4", 10.5)):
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


def para(text="", size=10.5, bold=False, font=SONG, align=None, first=0.74,
         before=0, after=4, line=1.42, color=None):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = line
    if first:
        pf.first_line_indent = Cm(first)
    if align is not None:
        p.alignment = align
    if text:
        add_inline(p, text, size, bold, font, color)
    return p


def add_inline(p, text, size=10.5, bold=False, font=SONG, color=None):
    text = text.replace("`", "")
    for i, seg in enumerate(text.split("**")):
        if not seg:
            continue
        parts = seg.split("\n")
        for j, part in enumerate(parts):
            if j:
                p.add_run().add_break()
            if part:
                run_font(p.add_run(part), size, bold=(bold or i % 2 == 1), font=font, color=color)


def shade(cell, fill=HDR_FILL):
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


DEFAULT_W = {
    2: [3.8, 12.0],
    3: [3.4, 7.4, 5.0],
    4: [1.7, 8.0, 3.1, 3.0],
    5: [1.5, 7.3, 2.4, 2.4, 2.2],
    6: [2.2, 6.9, 1.4, 1.4, 2.0, 1.9],
    7: [1.5, 1.5, 1.5, 2.8, 2.7, 2.9, 1.9],
}


def add_table(rows, widths=None, size=8.3, header=True, align_center=()):
    if not rows:
        return
    ncol = max(len(r) for r in rows)
    t = doc.add_table(rows=0, cols=ncol)
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = True
    if widths is None:
        widths = DEFAULT_W.get(ncol)
    for ri, row in enumerate(rows):
        cells = t.add_row().cells
        no_split(t.rows[-1])
        for ci in range(ncol):
            txt = row[ci] if ci < len(row) else ""
            cell = cells[ci]
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = Pt(1)
            p.paragraph_format.space_after = Pt(1)
            p.paragraph_format.line_spacing = 1.1
            add_inline(p, str(txt), size)
            if ci in align_center:
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            if ri == 0 and header:
                for r in p.runs:
                    r.bold = True
                shade(cell)
    if header and rows:
        repeat_header(t.rows[0])
    if widths:
        for row in t.rows:
            for ci, w in enumerate(widths):
                if ci < len(row.cells):
                    row.cells[ci].width = Cm(w)
    para("", after=3, first=0)
    return t


def add_image(path, width=15.4, caption=None):
    if not os.path.exists(path):
        para(f"[缺图：{path}]", 9, False, SONG, color=GREY)
        return
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(5)
    p.paragraph_format.space_after = Pt(3)
    p.add_run().add_picture(path, width=Cm(width))
    if caption:
        para(caption, 9, False, SONG, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8, color=GREY)


def page_break():
    doc.add_page_break()


def new_landscape():
    s = doc.add_section(WD_SECTION.NEW_PAGE)
    s.orientation = WD_ORIENT.LANDSCAPE
    s.page_width, s.page_height = Cm(29.7), Cm(21.0)
    s.left_margin = s.right_margin = Cm(2.0)
    s.top_margin = s.bottom_margin = Cm(2.0)
    return s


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


def add_md(lines, min_level=1):
    i = 0
    while i < len(lines):
        s = lines[i].strip()
        if not s:
            i += 1
            continue
        if s == "<!-- pagebreak -->":
            page_break()
            i += 1
            continue
        m = re.match(r"^\{\{IMG:(.+?)\|(.+?)\}\}$", s)
        if m:
            add_image(m.group(1).strip(), 15.3 if doc.sections[-1].page_width < Cm(25) else 21.5, m.group(2).strip())
            i += 1
            continue
        if s == "{{RID_MATRIX}}":
            add_table([["RID", "R-xx", "UC", "BR", "模块", "测试", "覆盖"]] + RID_ROWS,
                      widths=[1.7, 2.0, 1.5, 2.5, 1.7, 3.1, 1.3], size=7.2,
                      align_center=(0, 1, 4, 6))
            i += 1
            continue
        if s.startswith("|"):
            rows, i = parse_table(lines, i)
            if rows:
                add_table(rows)
            continue
        m = re.match(r"^(#{1,4})\s+(.*)$", s)
        if m:
            lvl = min(4, max(min_level, len(m.group(1))))
            doc.add_heading(m.group(2).strip(), level=lvl)
            i += 1
            continue
        if s.startswith(">"):
            p = para("", first=0, after=3)
            run_font(p.add_run(s.lstrip("> ").strip()), 9, False, SONG, GREY, True)
            i += 1
            continue
        if re.match(r"^[-*]\s+", s):
            p = doc.add_paragraph(style="List Bullet")
            p.paragraph_format.space_after = Pt(2)
            add_inline(p, re.sub(r"^[-*]\s+", "", s), 10)
            i += 1
            continue
        if re.match(r"^\d+[.、]\s+", s):
            p = doc.add_paragraph()
            p.paragraph_format.space_after = Pt(2)
            p.paragraph_format.left_indent = Cm(0.75)
            p.paragraph_format.first_line_indent = Cm(-0.75)
            add_inline(p, s, 10)
            i += 1
            continue
        p = para("", first=0.74, after=4)
        add_inline(p, s, 10.5)
        i += 1


def read(name):
    path = os.path.join(SRC, name)
    with open(path, encoding="utf-8-sig") as f:
        return f.read().splitlines()


def _expand_br(text):
    out = []
    for m in re.finditer(r"BR-(\d+)((?:/\d+)*)", text):
        out.append("BR-" + m.group(1))
        for n in re.findall(r"/(\d+)", m.group(2)):
            out.append("BR-" + n)
    return list(dict.fromkeys(out))


def load_maps():
    path = os.path.join(os.path.dirname(BASE), "用例", "06_追溯矩阵.md")
    uc_to_r, uc_br_to_r = {}, {}
    if not os.path.exists(path):
        return uc_to_r, uc_br_to_r
    with open(path, encoding="utf-8-sig") as f:
        for line in f:
            s = line.strip()
            if not s.startswith("|"):
                continue
            cells = [c.strip() for c in s.strip("|").split("|")]
            if len(cells) < 4 or not re.fullmatch(r"\d+", cells[0]):
                continue
            # 来源需求号仅 R-01…R-34（06 附录 §二，对应需求文档 34 条来源需求）；
            # 06 §三/§四（#35～#59）为指南与教学追溯行，不作为 R-xx 来源号参与映射。
            if not 1 <= int(cells[0]) <= 34:
                continue
            rid = "R-" + str(int(cells[0])).zfill(2)
            ucs = re.findall(r"UC-[\d.]+", cells[3])
            brs = _expand_br(cells[4])
            for uc in ucs:
                uc_to_r.setdefault(uc, []).append(rid)
                for br in brs:
                    uc_br_to_r.setdefault((uc, br), []).append(rid)
    return uc_to_r, uc_br_to_r


def load_rids():
    module = {"F1": "guide", "F2": "task", "F3": "annotation",
              "F4": "adjudication", "F5": "export", "F6": "teaching", "G": "横切"}
    order = {"F1": 1, "F2": 2, "F3": 3, "F4": 4, "F5": 5, "F6": 6, "G": 7}
    uc_to_r, uc_br_to_r = load_maps()
    rows = []
    for fname in ("02_功能需求_F1-F3.md", "03_功能需求_F4-F6.md", "04_非功能与附录ABC.md"):
        for line in read(fname):
            s = line.strip()
            if not s.startswith("| RID-"):
                continue
            cells = [c.strip() for c in s.strip("|").split("|")]
            if len(cells) < 6:
                continue
            rid = cells[0]
            if not re.fullmatch(r"RID-[A-Z0-9]+-\d+", rid):
                continue
            feature = rid.split("-")[1]
            source = cells[4]
            test = cells[5]
            stability = cells[3]
            ucs = list(dict.fromkeys(re.findall(r"UC-[\d.]+", source)))
            brs = _expand_br(source)
            rxx = []
            for uc in ucs:
                for br in brs:
                    rxx += uc_br_to_r.get((uc, br), [])
            if not rxx:
                for uc in ucs:
                    vals = uc_to_r.get(uc, [])
                    if vals:
                        rxx.append(vals[0])
            rxx = list(dict.fromkeys(rxx))
            rows.append([
                rid,
                "、".join(rxx) if rxx else "—",
                "、".join(ucs) if ucs else "全局",
                "、".join(brs) if brs else "—",
                module.get(feature, "横切"),
                test,
                "TBD" if "TBD" in stability else ("已覆盖" if test.startswith("TC-") else "缺口"),
                order.get(feature, 9),
                int(rid.split("-")[-1]),
            ])
    rows.sort(key=lambda r: (r[7], r[8]))
    return [r[:7] for r in rows]


UC_TO_R, UC_BR_TO_R = load_maps()
RID_ROWS = load_rids()


# ---------------- 页眉页脚 ----------------
def setup_header_footer(section):
    hp = section.header.paragraphs[0]
    hp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = hp.add_run("法律论证标注与教学支持系统　软件需求规格说明书 %s" % VERSION)
    run_font(r, 8.5, False, SONG, GREY)

    fp = section.footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = fp.add_run()
    f1 = OxmlElement("w:fldChar"); f1.set(qn("w:fldCharType"), "begin")
    it = OxmlElement("w:instrText"); it.set(qn("xml:space"), "preserve"); it.text = " PAGE "
    f2 = OxmlElement("w:fldChar"); f2.set(qn("w:fldCharType"), "end")
    r._r.append(f1); r._r.append(it); r._r.append(f2)
    run_font(r, 9, False, SONG, GREY)


setup_header_footer(sec)

# ---------------- 封面 ----------------
for _ in range(3):
    para("", after=0)
para("《软件工程与计算Ⅱ》大作业", 14, True, HEI, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=12)
para("法律论证标注与教学支持系统", 24, True, HEI, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8)
para("软件需求规格说明书", 20, True, HEI, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=10)
para("（IEEE 830 软件需求规格说明 + 版本 5：按系统特性组织）", 10.5, False, KAI, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=70)
para("团队：第五十六组", 12, False, SONG, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8)
para("提交人：卢忠源", 12, False, SONG, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8)
para("成员：____________________________", 12, False, SONG, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8)
para("版本：%s" % VERSION, 12, False, SONG, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8)
para("2026 年 12 月 31 日", 12, False, SONG, WD_ALIGN_PARAGRAPH.CENTER, first=0, after=8)
page_break()

# ---------------- 文档信息 ----------------
doc.add_heading("文档信息", level=1)
add_table([
    ["项目", "内容"],
    ["文档名称", "法律论证标注与教学支持系统 软件需求规格说明书"],
    ["文档编号", DOC_NO],
    ["版本", VERSION],
    ["状态", "评审稿"],
    ["模板", "IEEE 830-1998 软件需求规格说明；第 3 章采用版本 5（按系统特性组织）"],
    ["编制", "第五十六组"],
    ["提交人", "卢忠源"],
    ["日期", "2026-12-31"],
    ["依据", "需求文档（按阶段组织）、完整用例文档 v1.1、原型、标注指南 v1.2（导入时人工选定）、课堂口径"],
], widths=[3.4, 12.4], size=9.5)
doc.add_heading("修订记录", level=2)
# 修订记录：v1.0 首版；v1.1 评审修订（依据 `../../00_SRS决策记录.md` §五，提交件
# `…_v1.1_评审修订.docx`）；v1.2 行按 D-7 补入（版本号、日期、变更条目、依据），
# 后续 P3/P4 回写在同一 v1.2 内累积条目并在重建前更新本行，不得预写未完成的回写内容。
add_table([
    ["版本", "日期", "修订内容", "作者"],
    ["v1.0", "2026-11-22", "首版：按 IEEE 830 版本 5 组织 F1–F6 功能需求，补 3.1/3.3–3.6、附录 A–D", "第五十六组"],
    ["v1.1", "2026-11-22", "评审修订：新增 A.3 全量 RID 追溯（100 条 RID）；补 RID-F2-17、RID-F4-13/14、RID-F3-17、RID-F5-12、RID-F6-19；D 编号统一 D-01…D-15；附录 D 改二级标题；测试编号与 `06_追溯矩阵` 对齐（依据 `00_SRS决策记录.md` §五）", "第五十六组"],
    ["v1.2", "2026-12-31", "P2 回写（按设计联动修订，C-04/C-06/C-07/C-08/C-12）：四阶段流程与任务 9 态/文书 11 态（RID-F2-11、F2-17）；多文书任务与文书级成员/恰 1 名裁定人（F2-07/08/09/13/14）；唯一命题集为关系基线（F3-08/09/16/17、F4-05/06/07/08/11）；裁定工作台与快照（F4 刺激/响应序列）；指南版本统一 v1.2、Q-01 结项、TBD-01 关闭（F1-03、2.5、附录 C）；3.1.4 增“旧接口 410 分批（P2 写批）”；A.1 模块列/TC 口径与 A.3 汇总说明。**P3 回写**：权限矩阵 6 角色 × 18 UC 与用例 07 §2.7 统一（2.7，UC-02 教师/学生 ○、UC-11/12 标注人员 ○ 仅裁定完成后只读查看、UC-03.1 任务创建者 ●）；导出与下载按 U-10（账号级 `can_export=1` 或 `roles` 含 `creator`、`PUT /admin/users/:id/can-export`、403 `FORBIDDEN_CANNOT_EXPORT`、`RESULT_VIEW` 审计、`GET /exports/:exportId/download`、旧 `/exports` 下线）；空关系显式豁免与 6 个图示检查项、`PENDING_REMAP` 不阻断（F4-07/12/13、F3-14/15）；快照同事务冻结、不新增 `diagram_hash` 列（F4-08、F5-02/05/06）；专家裁决开关创建时设定并快照（F2-12、F4-10）；`SM-C` 归并（F1-09）；字符索引 UTF-16 闭开区间（2.4、3.4）；审计 9 类事件 + `ACCESS_DENIED`（10 个 `event_type`）与 `result` 4 值（G-02）；`traceId`/`requestHash`/404·422/保留路由 P3 信封/`admin` 403（3.1.4）；P3 读与导出批 410；403 次序 `NOT_MEMBER → INDEPENDENCE → NOT_ADJUDICATOR`（2.7、F4-01）；E01 失败不写业务审计、`POST /guides` 的 `parsed.versionNo` 必填（F2-15、F1-01）；3.4/3.5/附录 B.2/C.1 Q-05/C.2 D-01（依据 `00_SRS决策记录.md` §六、`docs/trace/appendix-c-mapping.md`）。**P3 收尾（2026-12-31）**：A.1 第 7 条测试落地口径更新——P3 的 26 条 TC 全部落地并实跑通过（`test:e2e` 42 pass / 0 skip、`test:integration` 44 pass、`test:contract` 51 pass），`tests/GAPS.md` GAP-009/014/015/024/025 已 CLOSED，教学 F6 与手测属 P4（依据 `tests/GAPS.md` §4、`docs/specs/qa-verify.md`）。**P4 回写（2026-12-31）**：教学与生产隔离四句口径（两套角色、两套数据 `teaching_*` 独立物理表、机器只列差异不判对错、教学导出 CSV/PDF 不进生产导出入口；1.2.3、2.1.3、2.6、3.2.6、RID-F6-01/F6-11/F6-14，C-22）；10% 差异度改“已实现（只提示不阻断、不预选）”，默认参数 0.4/0.3/0.3、阈值 10、θ=0.5，TBD-02 保留（C.2 D-10、A.4、C.4 TBD-02，C-05）；附录 C C.1 新增 Q-07（待重标/待裁细则，6→7 条）；A.1 第 7 条补“P4 教学实现与 TC 仍待交付”（依据 `00_SRS决策记录.md` §八、`docs/trace/appendix-c-mapping.md`、`docs/decisions/decided-baseline.md`）。**P4 收尾（2027-01-01，按 qa P4 最终复核）**：A.1 第 7 条更新为“教学 F6 的 14 条 TC 已落地并复核全绿”——`tests/e2e/teaching` 15 文件 46 项、0 skip，`test:e2e` 88/88，`tests/GAPS.md` GAP-001～029 全部 CLOSED（证据包 `tests/acceptance/evidence-P4.md`、`tests/GAPS.md` §5）；浏览器真机手测仍未执行（`tests/acceptance/manual-checklist.md`）、2 个 `test.todo` 不计通过、CI 远端未触发；版本号不变（依据 `00_SRS决策记录.md` §8.1）", "第五十六组"],
], widths=[2.0, 3.0, 9.0, 2.2], size=9)
page_break()

# ---------------- 目录 ----------------
doc.add_heading("目　录", level=1)
p = doc.add_paragraph()
run = p.add_run()
fld = OxmlElement("w:fldSimple")
fld.set(qn("w:instr"), r'TOC \o "1-3" \h \z \u')
inner = OxmlElement("w:r")
t = OxmlElement("w:t")
t.text = "右键此处 → 更新域，生成目录"
inner.append(t)
fld.append(inner)
run._r.addnext(fld)
page_break()

# ---------------- 正文 ----------------
for fname in ("01_引言与总体描述.md", "02_功能需求_F1-F3.md",
              "03_功能需求_F4-F6.md", "04_非功能与附录ABC.md"):
    add_md(read(fname), min_level=1)

# 附录 D 横排
new_landscape()
add_md(read("05_附录D_图示.md"), min_level=1)

doc.save(OUT)
print("saved", OUT, os.path.getsize(OUT))
