# -*- coding: utf-8 -*-
import os
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def fix(fn, pairs):
    p = os.path.join(BASE, fn)
    t = open(p, encoding="utf-8-sig").read()
    for a, b in pairs:
        t = t.replace(a, b)
    open(p, "w", encoding="utf-8").write(t)
    print(fn, "ok")

fix("00_编写规范与术语约定.md", [
    ("8 待确认问题清单（按用例归类）", "8 需求冲突、默认口径与范围外事项"),
    ("验收表（验收标准｜待确认问题）", "验收表（验收标准｜假设与口径）"),
    ("未定标“待确认”", "未定标“见 8.1”"),
    ("细分的写“待确认”", "细分的写“见 8.2”"),
    ("已终止（待确认）", "已终止"),
    ("待确认", "按默认口径"),
])

for fn in ["01_F1-F2_指南管理与任务管理.md", "02_F3-F4_命题关系标注与版本对照.md",
           "03_F4-F6_裁定输出与教学支持.md"]:
    fix(fn, [("见待确认", "见 8.2"), ("待确认", "按默认口径")])

fix("06_追溯矩阵.md", [("待确认", "见 8.1")])
fix("07_第2章_系统概述与边界.md", [("待确认", "待定")])
fix("README.md", [("8 条待确认冲突", "8 条需求冲突"), ("标“待确认”", "标“按默认口径”"),
                  ("六项已定默认值 + 40 条待确认", "六项已定默认值 + 需求冲突与默认口径")])
print("done")
