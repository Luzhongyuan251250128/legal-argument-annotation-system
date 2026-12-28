# -*- coding: utf-8 -*-
import os
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for fn in ["00_编写规范与术语约定.md", "01_F1-F2_指南管理与任务管理.md",
           "02_F3-F4_命题关系标注与版本对照.md", "03_F4-F6_裁定输出与教学支持.md",
           "06_追溯矩阵.md"]:
    p = os.path.join(BASE, fn)
    for i, ln in enumerate(open(p, encoding="utf-8-sig").read().splitlines(), 1):
        start = 0
        while True:
            j = ln.find("按默认口径", start)
            if j < 0:
                break
            print(f"{fn[:2]}:{i}: ...{ln[max(0,j-28):j+18]}...")
            start = j + 1
