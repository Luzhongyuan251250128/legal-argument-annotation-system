# -*- coding: utf-8 -*-
"""生成用例图：总图 1 张 + 局部图 6 张（PIL 绘制）"""
import os
from PIL import Image, ImageDraw, ImageFont

S = 1
FONT = r"C:\Windows\Fonts\msyh.ttc"
FONTB = r"C:\Windows\Fonts\msyhbd.ttc"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "图")
os.makedirs(OUT, exist_ok=True)

INK = (30, 34, 42)
GREY = (96, 104, 118)
BLUE = (38, 84, 150)
BAND = (245, 248, 253)
BAND2 = (250, 247, 240)
LINK = (176, 184, 196)


def F(sz, bold=False):
    return ImageFont.truetype(FONTB if bold else FONT, int(sz * S))


def wrap(d, text, f, maxw):
    lines, cur = [], ""
    for ch in text:
        if d.textlength(cur + ch, font=f) / S <= maxw or not cur:
            cur += ch
        else:
            lines.append(cur)
            cur = ch
    if cur:
        lines.append(cur)
    return lines


def draw_actor(d, x, y, name, f):
    d.ellipse([x - 12, y - 52, x + 12, y - 28], outline=INK, width=S * 2, fill="white")
    d.line([x, y - 28, x, y + 2], fill=INK, width=S * 2)
    d.line([x - 19, y - 16, x + 19, y - 16], fill=INK, width=S * 2)
    d.line([x, y + 2, x - 15, y + 28], fill=INK, width=S * 2)
    d.line([x, y + 2, x + 15, y + 28], fill=INK, width=S * 2)
    d.text((x, y + 38), name, font=f, fill=INK, anchor="ma")


def dashed(d, p1, p2, fill=GREY, w=2, dash=10, gap=7):
    x1, y1 = p1
    x2, y2 = p2
    ln = ((x2 - x1) ** 2 + (y2 - y1) ** 2) ** 0.5
    if ln == 0:
        return
    ux, uy = (x2 - x1) / ln, (y2 - y1) / ln
    t = 0.0
    while t < ln:
        t2 = min(t + dash, ln)
        d.line([x1 + ux * t, y1 + uy * t, x1 + ux * t2, y1 + uy * t2], fill=fill, width=S * w)
        t += dash + gap


def arrow(d, p1, p2, label, fill=GREY):
    dashed(d, p1, p2, fill=fill)
    x1, y1 = p1
    x2, y2 = p2
    ln = max(((x2 - x1) ** 2 + (y2 - y1) ** 2) ** 0.5, 1)
    ux, uy = (x2 - x1) / ln, (y2 - y1) / ln
    px, py = -uy, ux
    d.polygon([(x2, y2),
               (x2 - ux * 15 + px * 6, y2 - uy * 15 + py * 6),
               (x2 - ux * 15 - px * 6, y2 - uy * 15 - py * 6)], fill=fill)
    mx, my = (x1 + x2) / 2, (y1 + y2) / 2
    f = F(14)
    tw = d.textlength(label, font=f) / S
    d.rectangle([mx - tw / 2 - 4, my - 11, mx + tw / 2 + 4, my + 11], fill="white")
    d.text((mx, my), label, font=f, fill=fill, anchor="mm")


def draw_uc(d, cx, cy, text, w=310, h=86):
    d.ellipse([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2],
              fill="white", outline=BLUE, width=S * 2)
    f = F(16)
    lines = wrap(d, text, f, w - 36)
    if len(lines) > 3:
        lines = lines[:3]
        lines[-1] = lines[-1][:-2] + "…"
    lh = 23
    ty = cy - (len(lines) - 1) * lh / 2
    for ln in lines:
        d.text((cx, ty), ln, font=f, fill=INK, anchor="mm")
        ty += lh


def build(spec):
    groups = spec["groups"]
    W = spec["W"]
    LEFT = 320          # 系统边界左沿
    RIGHT = W - 80
    TOP = 96
    cols = spec.get("cols", 3)
    band_pad_top = 64
    row_h = 104
    heights = [band_pad_top + ((len(g["ucs"]) + cols - 1) // cols) * row_h + 26 for g in groups]
    H = TOP + sum(heights) + 80

    img = Image.new("RGB", (W * S, H * S), "white")
    d = ImageDraw.Draw(img)
    d.text((W / 2, 40), spec["title"], font=F(24, True), fill=INK, anchor="ma")

    d.rectangle([LEFT, TOP, RIGHT, H - 56], outline=BLUE, width=S * 3)
    d.text((RIGHT - 16, TOP + 12), "法律论证标注与教学支持系统", font=F(16, True),
           fill=BLUE, anchor="ra")

    pos = {}
    y0 = TOP
    for gi, g in enumerate(groups):
        h = heights[gi]
        fill = BAND if gi % 2 == 0 else BAND2
        d.rectangle([LEFT + 14, y0, RIGHT - 14, y0 + h - 10], fill=fill,
                    outline=(214, 222, 234), width=S)
        d.text((LEFT + 30, y0 + 12), g["name"], font=F(16, True), fill=BLUE)
        n = len(g["ucs"])
        for i, u in enumerate(g["ucs"]):
            r, c = divmod(i, cols)
            cx = LEFT + 160 + (c + 0.5) * ((RIGHT - LEFT - 200) / cols)
            cy = y0 + band_pad_top + 34 + r * row_h
            draw_uc(d, cx, cy, u[1])
            pos[u[0]] = (cx, cy)
        y0 += h

    # 参与者
    actors = spec["actors"]
    ys = []
    for a in actors:
        ys.append(sum(pos[x][1] for x in a["to"]) / len(a["to"]) if a["to"] else H / 2)
    order = sorted(range(len(actors)), key=lambda i: ys[i])
    last = 100
    for i in order:
        ys[i] = max(ys[i], last + 170)
        last = ys[i]
    if ys[order[-1]] > H - 80:
        shift = ys[order[-1]] - (H - 80)
        for i in order:
            ys[i] -= shift
    for a, y in zip(actors, ys):
        draw_actor(d, 150, y, a["name"], F(14, True))
        a["y"] = y

    for a in actors:
        for uid in a["to"]:
            x, y = pos[uid]
            d.line([196, a["y"] - 6, x - 156, y], fill=LINK, width=S)

    for s, t, kind in spec.get("rels", []):
        x1, y1 = pos[s]
        x2, y2 = pos[t]
        dx, dy = x2 - x1, y2 - y1
        ln = max((dx * dx + dy * dy) ** 0.5, 1)
        ox, oy = dx / ln * 158, dy / ln * 46
        arrow(d, (x1 + ox, y1 + oy), (x2 - ox, y2 - oy), kind)

    if spec.get("note"):
        d.text((W / 2, H - 30), spec["note"], font=F(14), fill=GREY, anchor="ma")

    img.resize((W, H), Image.LANCZOS).save(os.path.join(OUT, spec["file"]))
    print("saved", spec["file"], W, H)


TOTAL = {
    "file": "图3-1_系统用例总图.png",
    "title": "图 3-1　法律论证标注与教学支持系统 用例总图",
    "W": 2300, "cols": 3,
    "note": "注：用例之间的 «include» / «extend» 关系见第 5 章各局部图与第 6 章关系总览；UC-02 为系统管理员/任务创建者/标注人员/裁定人员共用的只读用例，连线从略。",
    "groups": [
        {"name": "F1 指南管理", "ucs": [("UC-01", "UC-01 导入标注指南"), ("UC-02", "UC-02 查阅指南类型定义")]},
        {"name": "F2 任务管理", "ucs": [("UC-03", "UC-03 创建标注任务"), ("UC-03.1", "UC-03.1 导入待标注文书"), ("UC-05", "UC-05 查看与调整任务")]},
        {"name": "F3 标注执行", "ucs": [("UC-06", "UC-06 命题标注"), ("UC-07", "UC-07 命题定版"), ("UC-08", "UC-08 关系标注"), ("UC-09", "UC-09 生成校验与浏览图示")]},
        {"name": "F4 冲突解决与裁定", "ucs": [("UC-10", "UC-10 并排展示版本标注"), ("UC-11", "UC-11 裁定命题标注"), ("UC-12", "UC-12 裁定关系标注"), ("UC-13", "UC-13 提交专家裁决")]},
        {"name": "F5 结果输出", "ucs": [("UC-14", "UC-14 导出任务结果"), ("UC-15", "UC-15 只读查阅定版结果")]},
        {"name": "F6 教学支持", "ucs": [("UC-16", "UC-16 设计并发布练习"), ("UC-17", "UC-17 完成练习并提交"), ("UC-18", "UC-18 评阅与学情统计")]},
    ],
    "actors": [
        {"name": "系统管理员", "to": ["UC-01"]},
        {"name": "任务创建者", "to": ["UC-03", "UC-05", "UC-14"]},
        {"name": "标注人员", "to": ["UC-06", "UC-07", "UC-08", "UC-09", "UC-15"]},
        {"name": "裁定人员", "to": ["UC-11", "UC-12", "UC-13", "UC-15"]},
        {"name": "教师", "to": ["UC-16", "UC-18"]},
        {"name": "学生", "to": ["UC-17"]},
    ],
    "rels": [],
}

LOCALS = [
    {"file": "图5-1_F1_指南管理.png", "title": "图 5-1　F1 指南管理 局部用例图", "W": 1500, "cols": 2,
     "groups": [{"name": "F1 指南管理", "ucs": [("UC-01", "UC-01 导入标注指南"), ("UC-02", "UC-02 查阅指南类型定义")]}],
     "actors": [{"name": "系统管理员", "to": ["UC-01"]}, {"name": "任务创建者", "to": ["UC-02"]}, {"name": "标注人员", "to": ["UC-02"]}, {"name": "裁定人员", "to": ["UC-02"]}],
     "rels": []},
    {"file": "图5-2_F2_任务管理.png", "title": "图 5-2　F2 任务管理 局部用例图", "W": 1600, "cols": 3,
     "groups": [{"name": "F2 任务管理", "ucs": [("UC-03", "UC-03 创建标注任务"), ("UC-03.1", "UC-03.1 导入待标注文书"), ("UC-05", "UC-05 查看与调整任务")]}],
     "actors": [{"name": "任务创建者", "to": ["UC-03", "UC-05"]}],
     "rels": [("UC-03", "UC-03.1", "include")]},
    {"file": "图5-3_F3_标注执行.png", "title": "图 5-3　F3 标注执行 局部用例图", "W": 1700, "cols": 2,
     "groups": [{"name": "F3 标注执行", "ucs": [("UC-06", "UC-06 命题标注"), ("UC-07", "UC-07 命题定版"), ("UC-08", "UC-08 关系标注"), ("UC-09", "UC-09 生成校验与浏览图示")]}],
     "actors": [{"name": "标注人员", "to": ["UC-06", "UC-07", "UC-08", "UC-09"]}],
     "rels": [("UC-07", "UC-06", "include"), ("UC-08", "UC-09", "include")]},
    {"file": "图5-4_F4_冲突解决与裁定.png", "title": "图 5-4　F4 冲突解决与裁定 局部用例图", "W": 1700, "cols": 2,
     "groups": [{"name": "F4 冲突解决与裁定", "ucs": [("UC-10", "UC-10 并排展示版本标注"), ("UC-11", "UC-11 裁定命题标注"), ("UC-12", "UC-12 裁定关系标注"), ("UC-13", "UC-13 提交专家裁决")]}],
     "actors": [{"name": "裁定人员", "to": ["UC-11", "UC-12", "UC-13"]}],
     "rels": [("UC-11", "UC-10", "include"), ("UC-12", "UC-10", "include"), ("UC-13", "UC-12", "extend")]},
    {"file": "图5-5_F5_结果输出.png", "title": "图 5-5　F5 结果输出 局部用例图", "W": 1600, "cols": 2,
     "groups": [{"name": "F5 结果输出", "ucs": [("UC-14", "UC-14 导出任务结果"), ("UC-15", "UC-15 只读查阅定版结果")]}],
     "actors": [{"name": "任务创建者", "to": ["UC-14"]}, {"name": "标注人员", "to": ["UC-15"]}, {"name": "裁定人员", "to": ["UC-15"]}],
     "rels": []},
    {"file": "图5-6_F6_教学支持.png", "title": "图 5-6　F6 教学支持 局部用例图", "W": 1600, "cols": 3,
     "groups": [{"name": "F6 教学支持（与标注系统身份隔离）", "ucs": [("UC-16", "UC-16 设计并发布练习"), ("UC-17", "UC-17 完成练习并提交"), ("UC-18", "UC-18 评阅与学情统计")]}],
     "actors": [{"name": "教师", "to": ["UC-16", "UC-18"]}, {"name": "学生", "to": ["UC-17"]}],
     "rels": []},
]

if __name__ == "__main__":
    build(TOTAL)
    for s in LOCALS:
        build(s)
