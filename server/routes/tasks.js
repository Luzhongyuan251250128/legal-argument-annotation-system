'use strict';

/**
 * 旧任务级分配接口（过渡保留，spec §2.3 第 1–4 行；plans T3）。
 *
 * 这 4 个端点在 P2 写批启用后返回 410 GONE_TASK_LEVEL_ASSIGNMENT（替代端点：
 * PUT /tasks/:taskId/documents/:documentId/members）；批次 task-assign 未启用时
 * 继续走旧实现（旧库连接期旧页面可用）。
 *
 * 其余旧端点（GET /tasks、GET /tasks/my、GET /tasks/:id/labels、POST /tasks、PUT /tasks/:id、
 * POST /tasks/:id/reset）已由 task 模块接管（server/modules/task/api），本文件不再注册。
 *
 * @param {{legacy410?: {handlerFor: Function}}} [deps]
 * @returns {object} express.Router
 */
function createLegacyTasksRouter(deps = {}) {
  const legacy410 = deps.legacy410;
  /** 410 批次开关：启用时直接返回 410，未启用时放行到旧实现。 */
  const gate = (entryId) => (req, res, next) => {
    const handler = legacy410 && typeof legacy410.handlerFor === 'function' ? legacy410.handlerFor(entryId) : null;
    if (handler) return handler(req, res);
    return next();
  };

  const express = require('express');
  const pool = require('../db');
  const { ok, fail } = require('../utils/response');
  const { authRequired } = require('../middleware/auth');

const router = express.Router();

function parseRoles(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") {
    try {
      return JSON.parse(v);
    } catch {
      return [];
    }
  }
  return [];
}

// 找出给定用户 ID 中拥有 admin 角色的人
async function findAdminUids(conn, uids) {
  const list = (uids || []).filter(Boolean);
  if (!list.length) return [];
  const [rows] = await conn.query(
    "SELECT id, roles FROM users WHERE id IN (?)",
    [list],
  );
  const adminIds = [];
  rows.forEach((r) => {
    let roles = r.roles;
    if (typeof roles === "string") {
      try {
        roles = JSON.parse(roles);
      } catch {
        roles = [];
      }
    }
    if (Array.isArray(roles) && roles.includes("admin")) adminIds.push(r.id);
  });
  return adminIds;
}

// 按“当前实际标注者集合”重算是否全部已提交；total > 0 且 submitted >= total 时置 annotation_submitted = 1
async function recalcAnnotationSubmitted(conn, taskId) {
  const [countRows] = await conn.query(
    `SELECT
       (SELECT COUNT(*) FROM task_assignees WHERE task_id = ?) AS total,
       (SELECT COUNT(DISTINCT av.annotator_id)
          FROM annotation_versions av
          JOIN task_assignees ta
            ON ta.task_id = av.task_id AND ta.user_id = av.annotator_id
         WHERE av.task_id = ? AND av.status IN ('submitted','final')) AS submitted`,
    [taskId, taskId],
  );
  const total = Number(countRows[0].total) || 0;
  const submitted = Number(countRows[0].submitted) || 0;
  const allSubmitted = total > 0 && submitted >= total;
  await conn.query("UPDATE tasks SET annotation_submitted = ? WHERE id = ?", [
    allSubmitted ? 1 : 0,
    taskId,
  ]);
  return { total, submitted, allSubmitted };
}

router.put("/:id/assignees", gate(1), authRequired, async (req, res) => {
  const taskId = Number(req.params.id);
  const ids = (req.body && req.body.assigneeIds) || [];
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [taskRows] = await conn.query(
      "SELECT is_created, annotation_submitted, adjudicated FROM tasks WHERE id = ? LIMIT 1",
      [taskId],
    );
    if (
      taskRows[0] &&
      (taskRows[0].annotation_submitted === 1 || taskRows[0].adjudicated === 1)
    ) {
      await conn.rollback();
      return fail(res, "任务已进入裁定阶段，不可修改标注人员");
    }
    // 查出原标注者，计算被移除者，删除其标注记录
    const [oldRows] = await conn.query(
      "SELECT user_id FROM task_assignees WHERE task_id = ?",
      [taskId],
    );
    const oldUids = oldRows.map((r) => r.user_id);

    const newUids = [];
    for (const aid of ids) {
      const uid = Number(String(aid).replace(/^u/, ""));
      if (!uid) continue;
      if (!newUids.includes(uid)) newUids.push(uid);
    }

    const adminUids = await findAdminUids(conn, newUids);
    if (adminUids.length) {
      await conn.rollback();
      return fail(
        res,
        "管理员不可被选为标注者（用户 ID：" + adminUids.join("、") + "）",
      );
    }

    if (!newUids.length && taskRows[0] && taskRows[0].is_created === 1) {
      await conn.rollback();
      return fail(res, "已创建任务至少需要保留一名标注人员");
    }

    const removedUids = oldUids.filter((u) => !newUids.includes(u));
    if (removedUids.length) {
      await conn.query(
        `DELETE FROM annotation_versions WHERE task_id = ? AND annotator_id IN (${removedUids
          .map(() => "?")
          .join(",")})`,
        [taskId, ...removedUids],
      );
    }

    await conn.query("DELETE FROM task_assignees WHERE task_id = ?", [taskId]);
    for (const uid of newUids) {
      await conn.query(
        "INSERT INTO task_assignees (task_id, user_id) VALUES (?, ?)",
        [taskId, uid],
      );
    }
    if (newUids.length) {
      await conn.query(
        `DELETE FROM task_adjudicators WHERE task_id = ? AND user_id IN (${newUids
          .map(() => "?")
          .join(",")})`,
        [taskId, ...newUids],
      );
    }

    const recalc = await recalcAnnotationSubmitted(conn, taskId);
    await conn.query("UPDATE tasks SET adjudicated = 0 WHERE id = ?", [taskId]);
    await conn.commit();
    ok(res, {
      ok: true,
      assigneeIds: ids,
      removedAnnotatorIds: removedUids,
      ...recalc,
    });
  } catch (e) {
    await conn.rollback();
    fail(res, "更新失败：" + e.message);
  } finally {
    conn.release();
  }
});

// 更新任务的裁定者（替换式）
router.put("/:id/adjudicators", gate(2), authRequired, async (req, res) => {
  const taskId = Number(req.params.id);
  const ids = (req.body && req.body.adjudicatorIds) || [];
  if (!Array.isArray(ids)) return fail(res, "裁定者数据格式错误");
  if (ids.length > 1) return fail(res, "每个任务只允许一个裁定者");
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [taskRows] = await conn.query(
      "SELECT is_created, adjudicated FROM tasks WHERE id = ? LIMIT 1",
      [taskId],
    );
    if (taskRows[0] && taskRows[0].adjudicated === 1) {
      await conn.rollback();
      return fail(res, "任务已裁定，不可修改裁定者");
    }
    const newAdjUids = [];
    for (const rid of ids) {
      const uid = Number(String(rid).replace(/^u/, ""));
      if (!uid) continue;
      if (!newAdjUids.includes(uid)) newAdjUids.push(uid);
    }

    // 这些裁定者若当前是标注者，会从标注者中移除，需删除其标注记录
    const [oldAssigneeRows] = await conn.query(
      "SELECT user_id FROM task_assignees WHERE task_id = ?",
      [taskId],
    );
    const oldAssigneeUids = oldAssigneeRows.map((r) => r.user_id);
    const removedUids = oldAssigneeUids.filter((u) => newAdjUids.includes(u));
    if (
      removedUids.length &&
      taskRows[0] &&
      taskRows[0].is_created === 1 &&
      oldAssigneeUids.length - removedUids.length === 0
    ) {
      await conn.rollback();
      return fail(
        res,
        "已创建任务至少需要保留一名标注人员；请先添加替代标注者，再将原标注者设为裁定者",
      );
    }
    if (removedUids.length) {
      await conn.query(
        `DELETE FROM annotation_versions WHERE task_id = ? AND annotator_id IN (${removedUids
          .map(() => "?")
          .join(",")})`,
        [taskId, ...removedUids],
      );
    }

    await conn.query("DELETE FROM task_adjudicators WHERE task_id = ?", [
      taskId,
    ]);
    for (const uid of newAdjUids) {
      await conn.query(
        "INSERT INTO task_adjudicators (task_id, user_id) VALUES (?, ?)",
        [taskId, uid],
      );
    }
    if (newAdjUids.length) {
      await conn.query(
        `DELETE FROM task_assignees WHERE task_id = ? AND user_id IN (${newAdjUids
          .map(() => "?")
          .join(",")})`,
        [taskId, ...newAdjUids],
      );
    }

    const recalc = await recalcAnnotationSubmitted(conn, taskId);
    await conn.query("UPDATE tasks SET adjudicated = 0 WHERE id = ?", [taskId]);
    await conn.commit();
    ok(res, {
      ok: true,
      adjudicatorIds: ids,
      removedAnnotatorIds: removedUids,
      ...recalc,
    });
  } catch (e) {
    await conn.rollback();
    fail(res, "更新失败：" + e.message);
  } finally {
    conn.release();
  }
});

// 批量分配标注人员
router.post("/bulk-assign", gate(3), authRequired, async (req, res) => {
  const { taskIds, assigneeIds } = req.body || {};
  if (!Array.isArray(taskIds) || !taskIds.length)
    return fail(res, "缺少任务列表");
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [lockedRows] = await conn.query(
      "SELECT id FROM tasks WHERE id IN (?) AND (annotation_submitted = 1 OR adjudicated = 1)",
      [taskIds],
    );
    if (lockedRows.length) {
      await conn.rollback();
      return fail(
        res,
        "任务 " +
          lockedRows.map((r) => r.id).join("、") +
          " 已进入裁定阶段，不可修改标注人员",
      );
    }

    const bulkUids = [];
    for (const aid of assigneeIds || []) {
      const uid = Number(String(aid).replace(/^u/, ""));
      if (!uid) continue;
      if (!bulkUids.includes(uid)) bulkUids.push(uid);
    }
    const bulkAdminUids = await findAdminUids(conn, bulkUids);
    if (bulkAdminUids.length) {
      await conn.rollback();
      return fail(
        res,
        "管理员不可被选为标注者（用户 ID：" + bulkAdminUids.join("、") + "）",
      );
    }

    if (!bulkUids.length) {
      const [createdRows] = await conn.query(
        "SELECT id FROM tasks WHERE id IN (?) AND is_created = 1",
        [taskIds],
      );
      if (createdRows.length) {
        await conn.rollback();
        return fail(
          res,
          "任务 " +
            createdRows.map((r) => r.id).join("、") +
            " 已创建，至少需要保留一名标注人员",
        );
      }
    }

    for (const tid of taskIds) {
      const [oldRows] = await conn.query(
        "SELECT user_id FROM task_assignees WHERE task_id = ?",
        [tid],
      );
      const oldUids = oldRows.map((r) => r.user_id);

      const newUids = [];
      for (const aid of assigneeIds || []) {
        const uid = Number(String(aid).replace(/^u/, ""));
        if (!uid) continue;
        if (!newUids.includes(uid)) newUids.push(uid);
      }

      const removedUids = oldUids.filter((u) => !newUids.includes(u));
      if (removedUids.length) {
        await conn.query(
          `DELETE FROM annotation_versions WHERE task_id = ? AND annotator_id IN (${removedUids
            .map(() => "?")
            .join(",")})`,
          [tid, ...removedUids],
        );
      }

      await conn.query("DELETE FROM task_assignees WHERE task_id = ?", [tid]);
      for (const uid of newUids) {
        await conn.query(
          "INSERT INTO task_assignees (task_id, user_id) VALUES (?, ?)",
          [tid, uid],
        );
      }
      if (newUids.length) {
        await conn.query(
          `DELETE FROM task_adjudicators WHERE task_id = ? AND user_id IN (${newUids
            .map(() => "?")
            .join(",")})`,
          [tid, ...newUids],
        );
      }

      await recalcAnnotationSubmitted(conn, tid);
      await conn.query("UPDATE tasks SET adjudicated = 0 WHERE id = ?", [tid]);
    }
    await conn.commit();
    ok(res, { updated: taskIds.length });
  } catch (e) {
    await conn.rollback();
    fail(res, "批量分配失败：" + e.message);
  } finally {
    conn.release();
  }
});

// 批量分配裁定者
router.post("/bulk-adjudicators", gate(4), authRequired, async (req, res) => {
  const { taskIds, adjudicatorIds } = req.body || {};
  if (!Array.isArray(taskIds) || !taskIds.length)
    return fail(res, "缺少任务列表");
  if (!Array.isArray(adjudicatorIds)) return fail(res, "裁定者数据格式错误");
  if (adjudicatorIds.length > 1) return fail(res, "每个任务只允许一个裁定者");
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [lockedRows] = await conn.query(
      "SELECT id FROM tasks WHERE id IN (?) AND adjudicated = 1",
      [taskIds],
    );
    if (lockedRows.length) {
      await conn.rollback();
      return fail(
        res,
        "任务 " +
          lockedRows.map((r) => r.id).join("、") +
          " 已裁定，不可修改裁定者",
      );
    }
    for (const tid of taskIds) {
      const newAdjUids = [];
      for (const rid of adjudicatorIds || []) {
        const uid = Number(String(rid).replace(/^u/, ""));
        if (!uid) continue;
        if (!newAdjUids.includes(uid)) newAdjUids.push(uid);
      }

      const [oldAssigneeRows] = await conn.query(
        "SELECT user_id FROM task_assignees WHERE task_id = ?",
        [tid],
      );
      const oldAssigneeUids = oldAssigneeRows.map((r) => r.user_id);
      const removedUids = oldAssigneeUids.filter((u) => newAdjUids.includes(u));
      if (removedUids.length) {
        const [createdRows] = await conn.query(
          "SELECT id FROM tasks WHERE id = ? AND is_created = 1 LIMIT 1",
          [tid],
        );
        if (
          createdRows.length &&
          oldAssigneeUids.length - removedUids.length === 0
        ) {
          await conn.rollback();
          return fail(
            res,
            "任务 " +
              tid +
              " 已创建，至少需要保留一名标注人员；请先添加替代标注者，再将原标注者设为裁定者",
          );
        }
        await conn.query(
          `DELETE FROM annotation_versions WHERE task_id = ? AND annotator_id IN (${removedUids
            .map(() => "?")
            .join(",")})`,
          [tid, ...removedUids],
        );
      }

      await conn.query("DELETE FROM task_adjudicators WHERE task_id = ?", [
        tid,
      ]);
      for (const uid of newAdjUids) {
        await conn.query(
          "INSERT INTO task_adjudicators (task_id, user_id) VALUES (?, ?)",
          [tid, uid],
        );
      }
      if (newAdjUids.length) {
        await conn.query(
          `DELETE FROM task_assignees WHERE task_id = ? AND user_id IN (${newAdjUids
            .map(() => "?")
            .join(",")})`,
          [tid, ...newAdjUids],
        );
      }

      await recalcAnnotationSubmitted(conn, tid);
      await conn.query("UPDATE tasks SET adjudicated = 0 WHERE id = ?", [tid]);
    }
    await conn.commit();
    ok(res, { updated: taskIds.length });
  } catch (e) {
    await conn.rollback();
    fail(res, "批量分配失败：" + e.message);
  } finally {
    conn.release();
  }
});

  return router;
}

module.exports = createLegacyTasksRouter;

