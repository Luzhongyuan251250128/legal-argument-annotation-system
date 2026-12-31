# -*- coding: utf-8 -*-
"""把设计文档 docx 导出为可检索全文 `_debate/final_doc_text.txt`（T10 文档重建用）。

用法（在任意目录执行均可）：
    python export_text.py [docx 路径] [txt 路径]
默认：设计文档目录下的 `法律论证标注与教学支持系统_设计文档_第56组_{DOC_VERSION}.docx`
     → `_debate/final_doc_text.txt`（版本号取自 doc_helpers.DOC_VERSION）。
依赖：python-docx（只读 docx，不改 docx）。

导出规则（与既有 `final_doc_text.txt` 格式一致，便于按行号检索引用）：
- 正文段落：按文档顺序输出，空段落跳过；
- 表格：每行输出为 `单元格 | 单元格 | …`（单元格内多段落按 `\\n` 保留，如代码块与 DDL）；
- 每个表格后补一个空行（与既有全文一致）。
本脚本只做“docx → 文本”的镜像，不修改任何内容；docx 由 build_design.py 生成，
PDF 由 export_pdf.py 导出，本文件不与二者互相手改。
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                      # <设计>/
DEBATE = os.path.join(ROOT, "_debate")
sys.path.insert(0, HERE)
from doc_helpers import DOC_VERSION  # noqa: E402


def export(docx_path, txt_path):
    import docx
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    d = docx.Document(docx_path)
    out = []
    for child in d.element.body.iterchildren():
        tag = child.tag.split("}")[1]
        if tag == "p":
            text = Paragraph(child, d).text.strip()
            if text:
                out.append(text)
        elif tag == "tbl":
            tb = Table(child, d)
            for row in tb.rows:
                out.append(" | ".join(c.text.strip() for c in row.cells))
            out.append("")
    with open(txt_path, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
    return len(out)


def main():
    docx_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
        ROOT, "法律论证标注与教学支持系统_设计文档_第56组_%s.docx" % DOC_VERSION)
    txt_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(DEBATE, "final_doc_text.txt")
    docx_path, txt_path = os.path.abspath(docx_path), os.path.abspath(txt_path)
    if not os.path.exists(docx_path):
        raise SystemExit("docx not found: " + docx_path)
    n = export(docx_path, txt_path)
    print("exported text:", txt_path, "| lines:", n)


if __name__ == "__main__":
    main()
