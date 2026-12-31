# -*- coding: utf-8 -*-
"""通用 Word 排版助手（设计文档构建用）"""
import re
from docx import Document
from docx.shared import Pt, Cm, RGBColor, Emu
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING, WD_BREAK
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

SONG, HEI, KAI, MONO = "宋体", "黑体", "楷体", "Consolas"
# 文档版本：封面「文档版本」、页眉与 build_design.py 默认输出文件名统一引用本常量（BL-4/Q-A4；T5 版本治理）
DOC_VERSION = "v1.1"
BLUE = RGBColor(0x1A, 0x46, 0x7F)
GREY = RGBColor(0x59, 0x62, 0x73)
INK = RGBColor(0x1F, 0x24, 0x30)
HDR_FILL = "E8EEF7"
ALT_FILL = "F7F9FC"
CODE_FILL = "F4F6F9"


def set_cn_font(run, name=SONG, size=None, bold=None, color=None, mono=False):
    fname = MONO if mono else name
    run.font.name = fname
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    rfonts.set(qn("w:ascii"), fname)
    rfonts.set(qn("w:hAnsi"), fname)
    rfonts.set(qn("w:eastAsia"), name if not mono else SONG)
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.font.bold = bold
    if color is not None:
        run.font.color.rgb = color


def shade(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    tcPr.append(shd)


def para_shade(paragraph, fill):
    pPr = paragraph._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    pPr.append(shd)


def set_cell_margins(cell, top=40, bottom=40, left=70, right=70):
    tcPr = cell._tc.get_or_add_tcPr()
    mar = OxmlElement("w:tcMar")
    for k, v in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        el = OxmlElement(f"w:{k}")
        el.set(qn("w:w"), str(v))
        el.set(qn("w:type"), "dxa")
        mar.append(el)
    tcPr.append(mar)


def set_repeat_header(row):
    trPr = row._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    th.set(qn("w:val"), "true")
    trPr.append(th)
    cs = OxmlElement("w:cantSplit")
    cs.set(qn("w:val"), "true")
    trPr.append(cs)


def set_row_cant_split(row):
    trPr = row._tr.get_or_add_trPr()
    cs = OxmlElement("w:cantSplit")
    cs.set(qn("w:val"), "true")
    trPr.append(cs)


def add_field(paragraph, instr, placeholder=""):
    r = paragraph.add_run()
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    r._r.append(fld_begin)
    r2 = paragraph.add_run()
    it = OxmlElement("w:instrText")
    it.set(qn("xml:space"), "preserve")
    it.text = instr
    r2._r.append(it)
    r3 = paragraph.add_run()
    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    r3._r.append(fld_sep)
    r4 = paragraph.add_run(placeholder)
    r5 = paragraph.add_run()
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    r5._r.append(fld_end)
    return paragraph


class Doc:
    def __init__(self):
        self.doc = Document()
        self._setup()

    def _setup(self):
        doc = self.doc
        sec = doc.sections[0]
        sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
        sec.top_margin, sec.bottom_margin = Cm(2.1), Cm(2.0)
        sec.left_margin, sec.right_margin = Cm(1.9), Cm(1.9)
        sec.header_distance, sec.footer_distance = Cm(1.0), Cm(0.9)
        sec.different_first_page_header_footer = True
        st = doc.styles["Normal"]
        st.font.name = SONG
        st.font.size = Pt(10.5)
        st.font.color.rgb = INK
        st._element.rPr.rFonts.set(qn("w:eastAsia"), SONG)
        pf = st.paragraph_format
        pf.line_spacing = 1.32
        pf.space_after = Pt(3)
        for name, size, color in (("Heading 1", 16, BLUE), ("Heading 2", 13, BLUE), ("Heading 3", 11, BLUE)):
            hs = doc.styles[name]
            hs.font.name = HEI
            hs.font.size = Pt(size)
            hs.font.bold = True
            hs.font.color.rgb = color
            hs._element.rPr.rFonts.set(qn("w:eastAsia"), HEI)
            hs.paragraph_format.space_before = Pt(10 if name != "Heading 3" else 7)
            hs.paragraph_format.space_after = Pt(4)
            hs.paragraph_format.keep_with_next = True
        # header
        hp = sec.header.paragraphs[0]
        hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        r = hp.add_run("法律论证标注与教学支持系统 · 设计文档 %s（第 56 组）" % DOC_VERSION)
        set_cn_font(r, KAI, 8.5, color=GREY)
        # footer with page field
        fp = sec.footer.paragraphs[0]
        fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r1 = fp.add_run("第 ")
        set_cn_font(r1, SONG, 8.5, color=GREY)
        add_field(fp, " PAGE ", "1")
        for rr in fp.runs:
            set_cn_font(rr, SONG, 8.5, color=GREY)
        r2 = fp.add_run(" 页 / 共 ")
        set_cn_font(r2, SONG, 8.5, color=GREY)
        add_field(fp, " NUMPAGES ", "1")
        for rr in fp.runs:
            if rr.font.size is None or rr.font.size.pt > 9:
                set_cn_font(rr, SONG, 8.5, color=GREY)

    # ---------- rich text ----------
    def _add_rich(self, paragraph, text, size=10.5, color=INK, base_bold=False, font=SONG):
        # split by `code` and **bold**
        tokens = re.split(r"(`[^`]+`|\*\*[^*]+\*\*)", text)
        for tok in tokens:
            if not tok:
                continue
            if tok.startswith("`") and tok.endswith("`") and len(tok) >= 2:
                r = paragraph.add_run(tok[1:-1])
                set_cn_font(r, SONG, size - 0.5, bold=base_bold, color=color, mono=True)
            elif tok.startswith("**") and tok.endswith("**") and len(tok) >= 4:
                r = paragraph.add_run(tok[2:-2].replace("`", ""))
                set_cn_font(r, font, size, bold=True, color=color)
            else:
                r = paragraph.add_run(tok.replace("`", ""))
                set_cn_font(r, font, size, bold=base_bold, color=color)

    # ---------- blocks ----------
    def cover(self, title, subtitle, lines, info_rows):
        doc = self.doc
        for _ in range(4):
            doc.add_paragraph()
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = p.add_run("《软件工程与计算Ⅱ》课程大作业")
        set_cn_font(r, KAI, 14, color=GREY)
        p.paragraph_format.space_after = Pt(26)
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = p.add_run(title)
        set_cn_font(r, HEI, 26, bold=True, color=BLUE)
        p.paragraph_format.space_after = Pt(12)
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = p.add_run(subtitle)
        set_cn_font(r, HEI, 15, color=INK)
        p.paragraph_format.space_after = Pt(40)
        for line in lines:
            p = doc.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            r = p.add_run(line)
            set_cn_font(r, KAI, 11.5, color=GREY)
            p.paragraph_format.space_after = Pt(5)
        doc.add_paragraph()
        t = doc.add_table(rows=0, cols=2)
        t.style = "Table Grid"
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        for k, v in info_rows:
            row = t.add_row().cells
            shade(row[0], HDR_FILL)
            row[0].width, row[1].width = Cm(4.2), Cm(10.8)
            p0 = row[0].paragraphs[0]
            r = p0.add_run(k)
            set_cn_font(r, HEI, 9.5, bold=True, color=BLUE)
            p1 = row[1].paragraphs[0]
            self._add_rich(p1, v, size=9.5)
            for c in row:
                set_cell_margins(c, 50, 50, 90, 90)
        self.pagebreak()

    def h1(self, text):
        p = self.doc.add_heading(text.replace("`", ""), level=1)
        pf = p.paragraph_format
        pf.page_break_before = False
        # bottom border
        pPr = p._p.get_or_add_pPr()
        pbdr = OxmlElement("w:pBdr")
        bottom = OxmlElement("w:bottom")
        bottom.set(qn("w:val"), "single")
        bottom.set(qn("w:sz"), "8")
        bottom.set(qn("w:space"), "2")
        bottom.set(qn("w:color"), "1A467F")
        pbdr.append(bottom)
        pPr.append(pbdr)
        return p

    def h2(self, text):
        return self.doc.add_heading(text.replace("`", ""), level=2)

    def h3(self, text):
        return self.doc.add_heading(text.replace("`", ""), level=3)

    def p(self, text, size=10.5, align=None, space_after=3, indent=False, color=INK, italic=False):
        para = self.doc.add_paragraph()
        if align == "center":
            para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        elif align == "justify":
            para.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        if indent:
            para.paragraph_format.first_line_indent = Cm(0.74)
        para.paragraph_format.space_after = Pt(space_after)
        self._add_rich(para, text, size=size, color=color)
        if italic:
            for r in para.runs:
                r.font.italic = True
        return para

    def bullets(self, items, size=10.5, style="List Bullet"):
        for it in items:
            para = self.doc.add_paragraph(style=style)
            para.paragraph_format.space_after = Pt(2)
            self._add_rich(para, it, size=size)

    def note(self, text, size=9.0):
        para = self.doc.add_paragraph()
        para.paragraph_format.space_after = Pt(4)
        para.paragraph_format.left_indent = Cm(0.2)
        self._add_rich(para, text, size=size, color=GREY, font=KAI)
        return para

    def caption(self, text, before=False):
        para = self.doc.add_paragraph()
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        para.paragraph_format.space_before = Pt(2 if not before else 4)
        para.paragraph_format.space_after = Pt(8 if not before else 2)
        r = para.add_run(text)
        set_cn_font(r, HEI, 9, bold=True, color=GREY)

    def table(self, headers, rows, widths=None, fs=8.3, header_fs=8.5, center_cols=None, caption=None):
        if caption:
            self.caption(caption, before=True)
        doc = self.doc
        ncol = len(headers)
        t = doc.add_table(rows=1, cols=ncol)
        t.style = "Table Grid"
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        t.autofit = False
        hdr = t.rows[0]
        set_repeat_header(hdr)
        for i, h in enumerate(headers):
            c = hdr.cells[i]
            shade(c, HDR_FILL)
            set_cell_margins(c)
            p = c.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.12
            if center_cols and i in center_cols:
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            r = p.add_run(str(h).replace("`", ""))
            set_cn_font(r, HEI, header_fs, bold=True, color=BLUE)
        for ri, row in enumerate(rows):
            cells = t.add_row().cells
            set_row_cant_split(t.rows[-1])
            for ci, val in enumerate(row):
                c = cells[ci]
                set_cell_margins(c)
                if ri % 2 == 1:
                    shade(c, ALT_FILL)
                texts = str(val).split("\n")
                for ti, tx in enumerate(texts):
                    p = c.paragraphs[0] if ti == 0 else c.add_paragraph()
                    p.paragraph_format.space_after = Pt(1 if ti < len(texts) - 1 else 0)
                    p.paragraph_format.line_spacing = 1.14
                    if center_cols and ci in center_cols:
                        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    self._add_rich(p, tx, size=fs)
        if widths:
            for row in t.rows:
                for i, w in enumerate(widths):
                    row.cells[i].width = Cm(w)
        # paragraph after table
        sp = doc.add_paragraph()
        sp.paragraph_format.space_after = Pt(2)
        sp.paragraph_format.line_spacing = 0.8
        return t

    def code(self, text, size=7.4, caption=None):
        if caption:
            self.caption(caption, before=True)
        lines = text.rstrip("\n").split("\n")
        for i, line in enumerate(lines):
            para = self.doc.add_paragraph()
            pf = para.paragraph_format
            pf.space_before = Pt(0)
            pf.space_after = Pt(0)
            pf.line_spacing = 1.05
            pf.left_indent = Cm(0.15)
            para_shade(para, CODE_FILL)
            r = para.add_run(line if line else " ")
            r.font.name = MONO
            r._element.get_or_add_rPr()
            rPr = r._element.rPr
            rfonts = rPr.find(qn("w:rFonts"))
            if rfonts is None:
                rfonts = OxmlElement("w:rFonts")
                rPr.append(rfonts)
            rfonts.set(qn("w:ascii"), MONO)
            rfonts.set(qn("w:hAnsi"), MONO)
            rfonts.set(qn("w:eastAsia"), SONG)
            r.font.size = Pt(size)
            r.font.color.rgb = RGBColor(0x22, 0x29, 0x36)
        sp = self.doc.add_paragraph()
        sp.paragraph_format.space_after = Pt(4)
        sp.paragraph_format.line_spacing = 0.8

    def figure(self, path, caption, width_cm=17.0):
        para = self.doc.add_paragraph()
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        para.paragraph_format.space_before = Pt(4)
        para.paragraph_format.space_after = Pt(2)
        para.add_run().add_picture(path, width=Cm(width_cm))
        self.caption(caption)

    def toc(self):
        p = self.doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = p.add_run("目　录")
        set_cn_font(r, HEI, 16, bold=True, color=BLUE)
        p.paragraph_format.space_after = Pt(10)
        para = self.doc.add_paragraph()
        add_field(para, ' TOC \\o "1-3" \\h \\z \\u ',
                  "（此处为目录域：在 Word 中右键 → 更新域 → 更新整个目录）")
        for rr in para.runs:
            set_cn_font(rr, SONG, 10, color=INK)
        self.pagebreak()

    def pagebreak(self):
        self.doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)

    def _new_section(self, landscape=False):
        from docx.enum.section import WD_ORIENT, WD_SECTION
        sec = self.doc.add_section(WD_SECTION.NEW_PAGE)
        if landscape:
            sec.orientation = WD_ORIENT.LANDSCAPE
            sec.page_width, sec.page_height = Cm(29.7), Cm(21.0)
            sec.top_margin, sec.bottom_margin = Cm(1.6), Cm(1.6)
            sec.left_margin, sec.right_margin = Cm(1.6), Cm(1.6)
        else:
            sec.orientation = WD_ORIENT.PORTRAIT
            sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
            sec.top_margin, sec.bottom_margin = Cm(2.1), Cm(2.0)
            sec.left_margin, sec.right_margin = Cm(1.9), Cm(1.9)
        # keep header/footer linked to previous (same header/footer); disable inherited different-first-page
        try:
            sec.different_first_page_header_footer = False
            sec.header.is_linked_to_previous = True
            sec.footer.is_linked_to_previous = True
        except Exception:
            pass
        return sec

    def figure_landscape(self, path, caption, width_cm=24.5, height_cm=None):
        self._new_section(landscape=True)
        para = self.doc.add_paragraph()
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        para.paragraph_format.space_before = Pt(2)
        para.paragraph_format.space_after = Pt(2)
        run = para.add_run()
        if height_cm:
            from docx.shared import Cm as _Cm
            run.add_picture(path, height=_Cm(height_cm))
        else:
            run.add_picture(path, width=Cm(width_cm))
        self.caption(caption)
        self._new_section(landscape=False)

    def code_landscape(self, text, size=7.4, caption=None):
        self._new_section(landscape=True)
        if caption:
            self.caption(caption, before=True)
        lines = text.rstrip("\n").split("\n")
        for line in lines:
            para = self.doc.add_paragraph()
            pf = para.paragraph_format
            pf.space_before = Pt(0)
            pf.space_after = Pt(0)
            pf.line_spacing = 1.02
            para_shade(para, CODE_FILL)
            r = para.add_run(line if line else " ")
            r.font.name = MONO
            rPr = r._element.get_or_add_rPr()
            rfonts = rPr.find(qn("w:rFonts"))
            if rfonts is None:
                rfonts = OxmlElement("w:rFonts")
                rPr.append(rfonts)
            rfonts.set(qn("w:ascii"), MONO)
            rfonts.set(qn("w:hAnsi"), MONO)
            rfonts.set(qn("w:eastAsia"), SONG)
            r.font.size = Pt(size)
            r.font.color.rgb = RGBColor(0x22, 0x29, 0x36)
        self._new_section(landscape=False)

    def save(self, path):
        self.doc.save(path)
