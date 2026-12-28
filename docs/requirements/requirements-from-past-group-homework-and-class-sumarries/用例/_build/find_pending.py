# -*- coding: utf-8 -*-
import os
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
tot = 0
for fn in sorted(os.listdir(BASE)):
    if not fn.endswith(".md"):
        continue
    p = os.path.join(BASE, fn)
    for i, ln in enumerate(open(p, encoding="utf-8-sig").read().splitlines(), 1):
        if "待确认" in ln:
            tot += ln.count("待确认")
            j = ln.find("待确认")
            print(f"{fn[:2]}:{i}: ...{ln[max(0,j-35):j+35]}...")
print("TOTAL", tot)
