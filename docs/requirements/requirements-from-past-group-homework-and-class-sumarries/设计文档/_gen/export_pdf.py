# -*- coding: utf-8 -*-
"""把设计文档 docx 在 Word 中更新目录/域后保存，并导出同名 PDF（T5/T10 文档重建用）。

用法（在任意目录执行均可）：
    python export_pdf.py [docx 路径] [pdf 路径]
默认：设计文档目录下的 `法律论证标注与教学支持系统_设计文档_第56组_{DOC_VERSION}.docx`
     → 同名 `.pdf`（版本号取自 doc_helpers.DOC_VERSION）。
依赖：Windows + Microsoft Word（COM / pywin32）；无 Word 时本步骤直接失败，不生成 PDF，
     不得手改或伪造产物。docx 由 build_design.py 生成，本脚本只更新域（目录、页码）与导出 PDF。
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from doc_helpers import DOC_VERSION  # noqa: E402

WD_EXPORT_FORMAT_PDF = 17


def main():
    docx = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
        ROOT, "法律论证标注与教学支持系统_设计文档_第56组_%s.docx" % DOC_VERSION)
    pdf = sys.argv[2] if len(sys.argv) > 2 else os.path.splitext(docx)[0] + ".pdf"
    docx, pdf = os.path.abspath(docx), os.path.abspath(pdf)
    if not os.path.exists(docx):
        raise SystemExit("docx not found: " + docx)

    import win32com.client as win32
    word = win32.DispatchEx("Word.Application")
    word.Visible = False
    word.DisplayAlerts = 0
    doc = None
    try:
        doc = word.Documents.Open(docx)
        try:
            doc.Fields.Update()
        except Exception as e:  # 无域或域不可更新时仅告警
            print("fields update warning:", e)
        try:
            for i in range(1, doc.TablesOfContents.Count + 1):
                doc.TablesOfContents(i).Update()
        except Exception as e:
            print("toc update warning:", e)
        doc.Save()
        doc.ExportAsFixedFormat(OutputFileName=pdf, ExportFormat=WD_EXPORT_FORMAT_PDF)
        print("saved docx:", docx)
        print("exported pdf:", pdf, os.path.getsize(pdf), "bytes")
    finally:
        if doc is not None:
            doc.Close(False)
        word.Quit()


if __name__ == "__main__":
    main()
