# -*- coding: utf-8 -*-
"""《软件工程与计算Ⅱ》大作业设计文档 插图生成
图3-1 目标体系结构（分层包图）
图5-1 四阶段状态机（文书 11 态 / 任务 9 态投影）
图7-1 UC-12 裁定关系标注 设计级顺序图
"""
import os
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch, Rectangle
from matplotlib.font_manager import FontProperties

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "图")
os.makedirs(OUT, exist_ok=True)

MSYH = r"C:\Windows\Fonts\msyh.ttc"
MSYHBD = r"C:\Windows\Fonts\msyhbd.ttc"
F = FontProperties(fname=MSYH)
FB = FontProperties(fname=MSYHBD)

INK = "#1f2430"
BLUE = "#1a467f"
BLUE_L = "#e8eef8"
GREEN = "#1f6b4a"
GREEN_L = "#e8f4ee"
ORANGE = "#9a5b13"
ORANGE_L = "#fbf1e3"
GREY = "#596273"
GREY_L = "#f2f4f7"
PURPLE = "#5a3e85"
PURPLE_L = "#f1ecf8"


def box(ax, x, y, w, h, title, sub=None, fc=BLUE_L, ec=BLUE, tc=INK,
        fs=9.5, fs_sub=8.0, bold=True, lw=1.2, style="round,pad=0.012,rounding_size=0.02"):
    p = FancyBboxPatch((x, y), w, h, boxstyle=style, linewidth=lw,
                       edgecolor=ec, facecolor=fc, zorder=2)
    ax.add_patch(p)
    if sub:
        ax.text(x + w / 2, y + h * 0.66, title, ha="center", va="center",
                fontproperties=FB if bold else F, fontsize=fs, color=tc, zorder=3)
        ax.text(x + w / 2, y + h * 0.28, sub, ha="center", va="center",
                fontproperties=F, fontsize=fs_sub, color=GREY, zorder=3, linespacing=1.35)
    else:
        ax.text(x + w / 2, y + h / 2, title, ha="center", va="center",
                fontproperties=FB if bold else F, fontsize=fs, color=tc, zorder=3, linespacing=1.35)


def arrow(ax, x1, y1, x2, y2, color=BLUE, lw=1.4, dashed=False, both=False,
          rad=0.0, style="-|>", ms=11):
    a = FancyArrowPatch((x1, y1), (x2, y2),
                        arrowstyle=("<|-|>" if both else style),
                        mutation_scale=ms, linewidth=lw, color=color,
                        linestyle=(0, (4, 3)) if dashed else "solid",
                        connectionstyle=f"arc3,rad={rad}", zorder=1,
                        shrinkA=1, shrinkB=1)
    ax.add_patch(a)


def fig_architecture():
    fig, ax = plt.subplots(figsize=(16.2, 10.4), dpi=180)
    ax.set_xlim(0, 16.2)
    ax.set_ylim(0, 10.4)
    ax.axis("off")

    ax.text(8.1, 10.15, "法律论证标注与教学支持系统 · 目标体系结构（模块化单体 · 单向依赖）",
            ha="center", va="center", fontproperties=FB, fontsize=14, color=INK)

    # 外部
    box(ax, 3.2, 9.15, 12.5, 0.72,
        "外部依赖：学校统一身份认证（只读身份） · 外部教学平台（班级只读引用） · 文件存储/导出文件 · 浏览器（Chrome/Edge）",
        fc=GREY_L, ec=GREY, fs=9.2, lw=1.0)
    # 前端
    box(ax, 1.0, 7.85, 14.2, 0.92,
        "前端视图层  frontend/ （Vue 3）",
        "views（标注/裁定/导出/教学） · components · stores · api（axios 封装） · domain/charIndex（UTF-16 索引工具）",
        fc="#eef3fb", ec=BLUE, fs=10.5, fs_sub=8.3)
    # REST 接口层
    box(ax, 1.0, 6.55, 14.2, 0.78,
        "REST 接口层  server/modules/*/api （薄控制器）",
        "鉴权 authRequired · 取参与响应映射 send(res, ServiceResult, traceId) · 不写 SQL、不开事务、不判业务",
        fc="#eef3fb", ec=BLUE, fs=10.5, fs_sub=8.3)
    arrow(ax, 8.1, 7.85, 8.1, 7.33, color=BLUE)

    # 应用服务层 6 模块
    mods = [
        ("guide", "指南管理 F1", "UC-01/02", GREEN_L, GREEN),
        ("task", "任务与数据池 F2", "UC-03/05 + Access/Workflow", "#e8eef8", BLUE),
        ("annotation", "标注与结果集 F3", "UC-06~09 + ResultPort", "#e8eef8", BLUE),
        ("adjudication", "冲突解决与裁定 F4", "UC-10~13", ORANGE_L, ORANGE),
        ("export", "结果输出 F5", "UC-14/15", PURPLE_L, PURPLE),
        ("teaching", "教学支持 F6（P4）", "UC-16~18", GREEN_L, GREEN),
    ]
    x0, w, gap = 0.5, 2.42, 0.18
    for i, (name, desc, uc, fc, ec) in enumerate(mods):
        x = x0 + i * (w + gap)
        box(ax, x, 4.95, w, 1.05, f"{name}", f"{desc}\n{uc}", fc=fc, ec=ec, fs=10.2, fs_sub=7.8)
        arrow(ax, x + w / 2, 6.55, x + w / 2, 6.0, color=BLUE, lw=1.2, ms=9)

    ax.text(0.06, 5.47, "应用服务层", rotation=90, ha="center", va="center",
            fontproperties=FB, fontsize=9.5, color=BLUE)
    ax.text(0.06, 3.75, "公共层", rotation=90, ha="center", va="center",
            fontproperties=FB, fontsize=9.5, color=GREY)

    # kernel / domain
    box(ax, 0.5, 3.18, 7.55, 1.12,
        "公共内核  server/kernel/",
        "identity（PermissionService / TaskAccessPort 接口） · audit（AuditService，9 类事件只增不改）\n"
        "snapshot（SnapshotService 只读快照） · tx（withTransaction / IdempotencyStore）\nhttp（响应信封 / errors bizCode 映射） · files（受控上传/下载） · notify（P4）",
        fc=GREY_L, ec=GREY, fs=10.0, fs_sub=7.6)
    box(ax, 8.2, 3.18, 7.5, 1.12,
        "共享规则  server/domain/ （纯函数，无 I/O）",
        "proposition：OverlapPolicy / PropositionMappingPolicy / 区间与原文校验\n"
        "relation：RelationValidator / RelationKeyPolicy（判重键、嵌套、J-M、角色）\n"
        "diagram：DiagramConsistencyChecker（图元/边/孤立/角色推导） · granularity（10% 差异度）",
        fc=GREY_L, ec=GREY, fs=10.0, fs_sub=7.6)
    for xm in (1.7, 5.2, 8.9, 12.2):
        arrow(ax, xm, 4.95, xm, 4.3, color=GREY, lw=1.0, dashed=True, style="-", ms=8)

    # repo
    box(ax, 1.0, 1.95, 14.2, 0.78,
        "数据访问层  server/modules/*/repo · server/kernel/*/repo （唯一出现 SQL 的位置）",
        "Repository 只接收 tx / conn，不 commit/rollback、不返回业务码；业务层开启事务与乐观锁",
        fc="#eef3fb", ec=BLUE, fs=10.2, fs_sub=8.2)
    arrow(ax, 8.1, 3.18, 8.1, 2.73, color=BLUE)
    # db
    box(ax, 4.1, 0.62, 8.0, 0.78,
        "MySQL 8.0.16+（单库 argument_annotator，utf8mb4，事务 InnoDB）",
        "主文 15 张核心表 · 附录 12 张业务表 + 1 张可选缓存表",
        fc="#eef3fb", ec=BLUE, fs=10.2, fs_sub=8.2)
    arrow(ax, 8.1, 1.95, 8.1, 1.40, color=BLUE, both=True)

    # 依赖方向注记
    ax.text(8.1, 0.18,
            "依赖方向（DAG）：kernel/domain（第 0 层）← guide ← task ← annotation ← adjudication ← export；teaching 仅依赖 guide/domain/annotation 只读端口。\n"
            "adjudication 经 AnnotationResultPort / AnnotationQueryPort / AnnotationReadPort 访问结果集；export 只读 export_snapshots，不依赖 adjudication。\n"
            "图例：实线箭头 = 层间调用/依赖；外部依赖经 kernel（identity/files）适配，不直接跨层连线。",
            ha="center", va="center", fontproperties=F, fontsize=8.2, color=GREY, linespacing=1.5)

    fig.savefig(os.path.join(OUT, "图3-1_目标体系结构.png"), bbox_inches="tight", facecolor="white")
    plt.close(fig)


def fig_state():
    fig, ax = plt.subplots(figsize=(16.8, 7.6), dpi=180)
    ax.set_xlim(0, 16.8)
    ax.set_ylim(0, 7.6)
    ax.axis("off")
    ax.text(8.1, 7.28, "四阶段状态机：文书 11 态（task_documents.doc_state）与任务 9 态投影（tasks.status）",
            ha="center", va="center", fontproperties=FB, fontsize=13.5, color=INK)

    # 四个阶段带
    phases = [
        (0.35, 0.05, "阶段一  标注命题（F3）", "#eef3fb"),
        (4.35, 0.03, "阶段二  裁定命题（F4 · UC-11）", ORANGE_L),
        (8.05, 0.02, "阶段三  标注关系（F3 · UC-08/09）", "#e9f3ee"),
        (10.65, 0.02, "阶段四  裁定关系（F4 · UC-12）", "#f4ecf8"),
        (14.35, 0.01, "输出", GREY_L),
    ]
    for x, w, label, fc in phases:
        rect = Rectangle((x, 5.22), max(w, 0.6), 0.28, facecolor=fc, edgecolor="none", zorder=1)
        ax.add_patch(rect)
        ax.text(x + max(w, 0.6) / 2, 5.36, label, ha="center", va="center",
                fontproperties=FB, fontsize=8.4, color=GREY, zorder=2)

    nodes = [
        ("PENDING_\nANNOTATION", 0.35, 1.15, BLUE_L, BLUE),
        ("PROPOSITION_\nANNOTATING", 1.95, 1.55, BLUE_L, BLUE),
        ("PENDING_PROPOSITION_\nADJUDICATION", 3.95, 1.95, ORANGE_L, ORANGE),
        ("PROPOSITION_\nADJUDICATING", 6.35, 1.55, ORANGE_L, ORANGE),
        ("RELATION_\nANNOTATING", 8.30, 1.45, GREEN_L, GREEN),
        ("PENDING_RELATION_\nADJUDICATION", 10.15, 1.95, "#f4ecf8", PURPLE),
        ("RELATION_\nADJUDICATING", 12.45, 1.55, "#f4ecf8", PURPLE),
        ("ADJUDICATED", 14.30, 1.15, GREY_L, GREY),
        ("EXPORTED", 15.82, 0.85, GREY_L, GREY),
    ]
    y = 3.55
    h = 1.22
    centers = []
    for i, (label, x, w, fc, ec) in enumerate(nodes):
        box(ax, x, y, w, h, label, fc=fc, ec=ec, fs=7.6, lw=1.2)
        centers.append((x + w / 2, y + h / 2))
    # 缩小小节点字号问题：对前几个宽度不够的节点单独覆盖文字（重新用较小字号绘制不易，因box已用7.6）
    # 主链箭头
    for i in range(len(nodes) - 1):
        x1 = nodes[i][1] + nodes[i][2]
        x2 = nodes[i + 1][1]
        if i == 6:
            x1 -= 0.0
        arrow(ax, x1, y + h / 2, x2, y + h / 2, color=INK, lw=1.3, ms=9)

    # 箭头编号与事件图例（避免长标签重叠）
    nums = ["1", "2", "3", "4", "5", "6", "7", "8"]
    for i, n in enumerate(nums):
        x1 = nodes[i][1] + nodes[i][2]
        x2 = nodes[i + 1][1]
        if i == 7:
            ax.text(15.64, y + h + 0.16, n, ha="center", va="bottom",
                    fontproperties=FB, fontsize=7.6, color=BLUE)
        else:
            ax.text((x1 + x2) / 2, y + h / 2 + 0.14, n, ha="center", va="bottom",
                    fontproperties=FB, fontsize=8.2, color=BLUE)
    ax.text(8.35, 2.34,
            "1 PROPOSITION_DRAFT_SAVED   2 PROPOSITION_FINALIZED\n"
            "3 PROPOSITION_ADJUDICATION_OPENED   4 PROPOSITION_ADJUDICATION_SUBMITTED\n"
            "5 RELATION_VERSION_SUBMITTED   6 RELATION_ADJUDICATION_OPENED\n"
            "7 RELATION_ADJUDICATION_SUBMITTED   8 TASK_EXPORTED（逐文书；全部导出→任务 EXPORTED）\n"
            "修订：PROPOSITION_SET_REVISED（BR-82，仅重校验受影响关系）",
            ha="left", va="center", fontproperties=F, fontsize=7.4, color=GREY, linespacing=1.55)

    # 挂起分支
    box(ax, 6.35, 1.95, 1.55, 0.85, "PROP_ADJ_\nSUSPENDED", fc="#fff7e6", ec=ORANGE, fs=7.2, lw=1.1)
    arrow(ax, 7.12, 3.55, 7.12, 2.8, color=ORANGE, lw=1.1, ms=8)
    arrow(ax, 6.95, 2.8, 6.95, 3.55, color=ORANGE, lw=1.1, ms=8, rad=-0.3)
    ax.text(7.2, 3.17, "REOPENED / RELOCKED", ha="left", va="center",
            fontproperties=F, fontsize=6.2, color=ORANGE)

    # 修订自环
    a = FancyArrowPatch((13.25, 4.0), (13.25, 4.78),
                        arrowstyle="-|>", mutation_scale=9, linewidth=1.2,
                        color=ORANGE, connectionstyle="arc3,rad=-1.25")
    # 简化：用文本+箭头示意


    # 终止与草稿说明
    box(ax, 0.35, 1.95, 1.55, 0.85, "DRAFT（任务）\n→ TASK_SUBMITTED", fc=GREY_L, ec=GREY, fs=6.9, lw=1.0)
    box(ax, 0.35, 0.95, 2.35, 0.72, "PENDING_ANNOTATION →\nTERMINATED（已终止）",
        fc=GREY_L, ec=GREY, fs=6.8, lw=1.0)

    # 任务投影带
    rect = Rectangle((0.35, 0.12), 16.1, 0.62, facecolor="#f7f8fa", edgecolor="#c9cfd8", lw=0.9, zorder=1)
    ax.add_patch(rect)
    ax.text(0.5, 0.43, "任务投影（9 态）：", ha="left", va="center",
            fontproperties=FB, fontsize=8.0, color=INK)
    proj = [
        ("草稿", 2.62), ("待标注", 3.32), ("标注中", 4.30), ("待命题裁定", 5.75),
        ("关系标注中", 7.85), ("待关系裁定", 9.95), ("已裁定", 12.05), ("已导出", 13.25), ("已终止", 14.25),
    ]
    for text, cx in proj:
        ax.text(cx, 0.43, text, ha="left", va="center", fontproperties=F, fontsize=7.6, color=BLUE)
    ax.text(8.1, 0.03,
            "投影规则：按阶段序取未终止文书中最落后阶段（文书 PROPOSITION_ANNOTATING→任务 ANNOTATING；其余映射见正文表 5-1）；全部 EXPORTED→已导出；全部 TERMINATED→已终止。"
            " 唯一写入口：WorkflowPort.apply(tx, taskDocumentId, event, actor, payload?)。",
            ha="center", va="center", fontproperties=F, fontsize=6.6, color=GREY)

    fig.savefig(os.path.join(OUT, "图5-1_四阶段状态机.png"), bbox_inches="tight", facecolor="white")
    plt.close(fig)


def fig_sequence():
    fig, ax = plt.subplots(figsize=(15.0, 12.2), dpi=190)
    ax.set_xlim(0, 15.0)
    ax.set_ylim(0, 12.2)
    ax.axis("off")
    ax.text(7.5, 11.9, "UC-12 裁定关系标注 · 设计级顺序图（提交已保存草稿的正常流程 + 幂等重放分支）",
            ha="center", va="center", fontproperties=FB, fontsize=12.5, color=INK)

    actors = [
        ("Controller\n(api)", 0.85, GREY_L, GREY),
        ("Permission\nService", 2.55, GREY_L, GREY),
        ("Adjudication\nService", 4.35, ORANGE_L, ORANGE),
        ("Idempotency\nStore", 6.15, GREY_L, GREY),
        ("PendingBlock\nChecker", 7.90, ORANGE_L, ORANGE),
        ("Annotation\nResultPort", 9.70, BLUE_L, BLUE),
        ("Diagram\nChecker", 11.45, BLUE_L, BLUE),
        ("Snapshot\nService", 13.05, GREY_L, GREY),
        ("WorkflowPort /\nAudit", 14.50, GREEN_L, GREEN),
    ]
    top = 11.20
    box_h = 0.62
    xs = []
    for name, x, fc, ec in actors:
        box(ax, x - 0.64, top, 1.28, box_h, name, fc=fc, ec=ec, fs=7.4)
        xs.append(x)
        ax.plot([x, x], [1.85, top], color="#9aa3b0", lw=0.8, linestyle=(0, (3, 3)), zorder=0)

    msgs = [
        (1, 0, 2, "submitRelationAdjudication(taskId, documentId, operatorId, cmd)", False, 0),
        (2, 2, 1, "assertCanAdjudicate(input)（权限预检 OPEN/SUBMIT）", False, 0),
        (3, 2, 2, "withTransaction() + lockTaskDocument(tx, taskId, documentId)", True, 0),
        (4, 2, 1, "assertCanAdjudicate(input, inTx:true)", False, 0),
        (5, 2, 3, "find(tx, {scope, scopeKey, idemKey})：先于状态/版本守卫；同 hash 重放 200；异 hash 409", False, 0),
        (6, 2, 2, "状态/版本守卫：doc_state、expectedDocVersion、baseVersion、basedOnVersionIds", True, 0),
        (7, 2, 4, "collect(tx, taskDocumentId, roundNo) → 非空 409 CONFLICT_PENDING_ITEMS", False, 0),
        (8, 2, 2, "validateItems(cmd, versions, upsSet) + RelationValidator.validate({…, stage:'F4', mode:'SUBMIT'})", True, 0),
        (9, 2, 5, "commitUniqueRelationSet(tx, cmd)", False, 0),
        (10, 5, 2, "{uniqueRelationSetId, uniqueRelations, relationCount}", True, 0),
        (11, 2, 6, "check({propositions, relations, layout, stage:'F4', declareNoRelation, noRelationReason})", False, 0),
        (12, 6, 2, "DiagramCheckReport{consistent, checks, diagramHash}（失败 422，事务回滚）", True, 0),
        (13, 2, 5, "buildFinalSnapshotSource(tx, ctx)（含终态布局写入 UNIQUE_RELATION_SET）", False, 0),
        (14, 5, 2, "SnapshotSource{snapshotJson, contentHash}", True, 0),
        (15, 2, 7, "freeze(tx, source) → SnapshotVO{snapshotId, reused}", False, 0),
        (16, 2, 8, "apply(tx, taskDocumentId, 'RELATION_ADJUDICATION_SUBMITTED', actor) → ADJUDICATED", False, 0),
        (17, 2, 2, "markSubmitted + replaceSubmittedItems + IdempotencyStore.save + AuditService.record(SUCCESS)", True, 0),
        (18, 2, 0, "COMMIT → 200 {code:0, bizCode:'OK', data:RelationAdjudicationResultVO}", True, 0),
    ]
    y = top - 0.62
    dy = 0.47
    for seq, src, dst, text, ret, _ in msgs:
        y -= dy
        if src == dst:
            x = xs[src]
            ax.plot([x, x + 0.42, x + 0.42, x], [y + 0.09, y + 0.09, y - 0.12, y - 0.12],
                    color=INK, lw=1.0, zorder=4)
            arrow(ax, x + 0.37, y - 0.12, x + 0.03, y - 0.12, color=INK, lw=1.0, ms=7.5)
            ax.text(x + 0.52, y - 0.01, f"{seq}: {text}", ha="left", va="center",
                    fontproperties=F, fontsize=7.6, color="#333a45",
                    bbox=dict(boxstyle="round,pad=0.16", fc="white", ec="none", alpha=0.94))
        else:
            x1, x2 = xs[src], xs[dst]
            arrow(ax, x1, y, x2, y, color=(GREY if ret else BLUE), lw=(0.95 if ret else 1.25),
                  dashed=ret, ms=8.0)
            mid = (x1 + x2) / 2
            ha = "center"
            if abs(x2 - x1) < 1.9:
                ha = "left" if x2 > x1 else "right"
                mid = max(x1, x2) + 0.10 if ha == "left" else min(x1, x2) - 0.10
            ax.text(mid, y + 0.10, f"{seq}: {text}", ha=ha, va="bottom",
                    fontproperties=F, fontsize=7.55, color=(GREY if ret else "#222936"),
                    bbox=dict(boxstyle="round,pad=0.13", fc="white", ec="none", alpha=0.92))

    ax.add_patch(Rectangle((0.35, 0.92), 14.3, 0.42, facecolor="#fff8e8", edgecolor=ORANGE,
                           lw=0.8, linestyle=(0, (4, 3)), zorder=0, alpha=0.62))
    ax.text(0.48, 1.13, "alt 幂等命中（[5] 先于状态/版本守卫）：同 key 同 request_hash → 直接 200 replayed:true（即使已 ADJUDICATED）；同 key 异 hash → 409 CONFLICT_IDEMPOTENCY_KEY_REUSED；失败回滚不留记录",
            ha="left", va="center", fontproperties=F, fontsize=7.3, color="#6b4b17")
    ax.text(0.35, 0.58,
            "前置：已有裁定草稿（首次 PUT …/relation-adjudication/draft 创建，baseVersion=0→1，并触发 RELATION_ADJUDICATION_OPENED 进入 RELATION_ADJUDICATING）；无草稿提交返回 409 CONFLICT_DRAFT_NOT_FOUND。",
            ha="left", va="center", fontproperties=F, fontsize=7.2, color=GREY)
    ax.text(0.35, 0.34,
            "事务：[3]–[17] 单事务；任一步抛 DomainError/失败一律 ROLLBACK（由 withTransaction 处理）。校验次序：权限(403)→幂等(200/409)→状态/版本(409)→阻断集合(409)→条目/结构(422)→图示/角色(422)。",
            ha="left", va="center", fontproperties=F, fontsize=7.2, color=GREY)
    ax.text(0.35, 0.11,
            "方法名、参数与 DTO 与第 6 章接口注册表逐字一致；validateItems 为 AdjudicationService 内部私有方法（5.4.1 / 6.3 说明，不对外暴露）。",
            ha="left", va="center", fontproperties=F, fontsize=7.2, color=GREY)

    fig.savefig(os.path.join(OUT, "图7-1_UC12_设计级顺序图.png"), bbox_inches="tight", facecolor="white")
    plt.close(fig)


if __name__ == "__main__":
    fig_architecture()
    fig_state()
    fig_sequence()
    print("figures done")
