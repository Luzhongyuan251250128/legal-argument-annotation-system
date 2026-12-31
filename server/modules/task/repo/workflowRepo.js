'use strict';

/**
 * task 模块状态列写入口（**唯一**；ADR-04、spec §3.2、R-04）。
 *
 * 本文件是 `task_documents.doc_state` 与 `tasks.status` 赋值 SQL 的唯一位置，
 * 仅由 `service/workflowPort.js`（WorkflowPort.apply / resetToDraft）调用。
 * 其它任何 repo / service / 路由都不得出现状态列赋值 SQL（`INSERT tasks(status='DRAFT')` 为
 * 唯一显式例外，位于 `repo/index.js` 的 TaskRepo.insertDraftTask）。
 *
 * 文件名遵循 `server/modules/task 下的 workflow*.js 文件` 约定（eslint 静态规则豁免位）。
 */

/** 归一化 mysql2 query 返回（`[rows, fields]` 或纯 rows）。 */
function rowsOf(raw) {
  if (Array.isArray(raw)) {
    if (raw.length === 0) return [];
    if (Array.isArray(raw[0])) return raw[0];
    return raw;
  }
  return [];
}

/** 取 UPDATE 结果包。 */
function packetOf(raw) {
  const packet = Array.isArray(raw) ? raw[0] : raw;
  return packet && typeof packet === 'object' ? packet : {};
}

/**
 * @returns {object} WorkflowRepo（状态列唯一写入口）
 */
function createWorkflowRepo() {
  return {
    /**
     * 事务内按内部 id 锁 task_documents 行（WorkflowPort.apply 第一步）。
     * @param {object} tx
     * @param {number} taskDocumentId
     * @returns {Promise<object|null>} 文书行（含 doc_state / version / task_id / current_round）
     */
    async lockTaskDocumentById(tx, taskDocumentId) {
      const raw = await tx.query(
        'SELECT id, task_id, document_id, guideline_version_id, sequence_no, current_round, doc_state, ' +
          'active_unique_prop_set_id, active_unique_rel_set_id, version ' +
          'FROM task_documents WHERE id = ? FOR UPDATE',
        [taskDocumentId],
      );
      const row = rowsOf(raw)[0];
      if (!row) return null;
      return {
        id: Number(row.id),
        taskId: Number(row.task_id),
        documentId: Number(row.document_id),
        guidelineVersionId: Number(row.guideline_version_id),
        sequenceNo: Number(row.sequence_no),
        currentRound: Number(row.current_round),
        docState: row.doc_state,
        activeUniquePropSetId:
          row.active_unique_prop_set_id === null || row.active_unique_prop_set_id === undefined
            ? null
            : Number(row.active_unique_prop_set_id),
        activeUniqueRelSetId:
          row.active_unique_rel_set_id === null || row.active_unique_rel_set_id === undefined
            ? null
            : Number(row.active_unique_rel_set_id),
        version: Number(row.version),
      };
    },

    /**
     * 事务内锁 tasks 行。
     * @param {object} tx
     * @param {number} taskId
     * @returns {Promise<object|null>}
     */
    async lockTaskById(tx, taskId) {
      const raw = await tx.query(
        'SELECT id, task_code, name, guideline_version_id, status, version, created_by FROM tasks WHERE id = ? FOR UPDATE',
        [taskId],
      );
      const row = rowsOf(raw)[0];
      if (!row) return null;
      return {
        id: Number(row.id),
        taskCode: row.task_code,
        name: row.name,
        guidelineVersionId: Number(row.guideline_version_id),
        status: row.status,
        version: Number(row.version),
        createdBy: row.created_by === null || row.created_by === undefined ? null : Number(row.created_by),
      };
    },

    /**
     * **状态列唯一写入方法**：写 `task_documents.doc_state` 并递增 version（乐观锁）。
     * @param {object} tx
     * @param {number} taskDocumentId
     * @param {number} expectedVersion
     * @param {string} toState 文书 11 态之一
     * @param {{activeUniquePropSetId?:number|null, activeUniqueRelSetId?:number|null}} [pointerPatch]
     * @returns {Promise<number>} 受影响行数（0 → 版本失配 409）
     */
    async writeDocState(tx, taskDocumentId, expectedVersion, toState, pointerPatch) {
      const sets = ['doc_state = ?', 'version = version + 1'];
      const params = [toState];
      const patch = pointerPatch || {};
      if (patch.activeUniquePropSetId !== undefined) {
        sets.push('active_unique_prop_set_id = ?');
        params.push(patch.activeUniquePropSetId);
      }
      if (patch.activeUniqueRelSetId !== undefined) {
        sets.push('active_unique_rel_set_id = ?');
        params.push(patch.activeUniqueRelSetId);
      }
      params.push(taskDocumentId, expectedVersion);
      const raw = await tx.query(
        `UPDATE task_documents SET ${sets.join(', ')} WHERE id = ? AND version = ?`,
        params,
      );
      return Number(packetOf(raw).affectedRows || 0);
    },

    /**
     * 仅切活动唯一命题集指针（不改 doc_state；E08 语义）。
     * @param {object} tx
     * @param {number} taskDocumentId
     * @param {number} setId
     */
    async writeActivePropositionSetPointer(tx, taskDocumentId, setId) {
      await tx.query('UPDATE task_documents SET active_unique_prop_set_id = ? WHERE id = ?', [setId, taskDocumentId]);
    },

    /**
     * **任务态投影唯一写入方法**（同事务 rollupStatus，表 5-1 最落后阶段规则）。
     * @param {object} tx
     * @param {number} taskId
     * @param {string} toStatus 任务 9 态之一
     * @returns {Promise<number>} 受影响行数
     */
    async writeTaskStatus(tx, taskId, toStatus) {
      const raw = await tx.query('UPDATE tasks SET status = ? WHERE id = ?', [toStatus, taskId]);
      return Number(packetOf(raw).affectedRows || 0);
    },

    /**
     * 读取任务下全部文书态（投影输入）。
     * @param {object} conn
     * @param {number} taskId
     * @returns {Promise<Array<{id:number, docState:string}>>}
     */
    async listDocStatesByTask(conn, taskId) {
      const raw = await conn.query('SELECT id, doc_state FROM task_documents WHERE task_id = ?', [taskId]);
      return rowsOf(raw).map((row) => ({ id: Number(row.id), docState: row.doc_state }));
    },

    /**
     * 读取任务当前状态（投影前比对用）。
     * @param {object} conn
     * @param {number} taskId
     * @returns {Promise<string|null>}
     */
    async findTaskStatus(conn, taskId) {
      const raw = await conn.query('SELECT status FROM tasks WHERE id = ? LIMIT 1', [taskId]);
      const row = rowsOf(raw)[0];
      return row ? row.status : null;
    },

    /**
     * reset 专用：任务态回退为 DRAFT（**仅** `WorkflowPort.resetToDraft` 调用，不新增 DocEvent）。
     * @param {object} tx
     * @param {number} taskId
     * @returns {Promise<number>} 受影响行数
     */
    async resetTaskStatusToDraft(tx, taskId) {
      const raw = await tx.query("UPDATE tasks SET status = 'DRAFT' WHERE id = ?", [taskId]);
      return Number(packetOf(raw).affectedRows || 0);
    },
  };
}

module.exports = { createWorkflowRepo, rowsOf, packetOf };
