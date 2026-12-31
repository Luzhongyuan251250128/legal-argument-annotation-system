'use strict';

/**
 * 事务内核（见 docs/specs/kernel-domain.md §3.2、KD-Q1 §1.2）。
 *
 * `createTxKernel(pool)` -> `{ withTransaction(fn), idempotencyStore: { find, save } }`；
 * `pool` 由调用方注入（mysql2/promise 连接池），kernel 不向外暴露 `pool`。
 */

const { createIdempotencyStore } = require('./idempotency');

/**
 * @param {any} pool 需提供 `getConnection()`；连接需提供 `beginTransaction/commit/rollback/release/query`
 * @returns {{ withTransaction: (fn: (tx: any) => Promise<any>) => Promise<any>, idempotencyStore: { find: Function, save: Function } }}
 */
function createTxKernel(pool) {
  if (!pool || typeof pool.getConnection !== 'function') {
    throw new TypeError('createTxKernel(pool) requires a pool with getConnection()');
  }

  /**
   * 在单个事务内执行 fn：
   * - fn 抛错（含 DomainError）→ ROLLBACK 并原样 rethrow；
   * - fn 返回对象且 `ok === false` → ROLLBACK 并返回该 result（不抛）；
   * - 其余 → COMMIT 并返回 result；
   * - `finally` 必 release；begin/commit/rollback 自身失败不吞。不支持嵌套/保存点。
   * @param {(tx: any) => Promise<any>} fn
   */
  async function withTransaction(fn) {
    if (typeof fn !== 'function') throw new TypeError('withTransaction(fn) requires a function');

    const tx = await pool.getConnection();
    try {
      await tx.beginTransaction();

      let result;
      try {
        result = await fn(tx);
      } catch (err) {
        try {
          await tx.rollback();
        } catch (rollbackErr) {
          // rollback 自身失败不吞：抛出回滚错误并保留原错误为 cause
          if (rollbackErr && typeof rollbackErr === 'object') rollbackErr.cause = err;
          throw rollbackErr;
        }
        throw err;
      }

      if (result && typeof result === 'object' && result.ok === false) {
        await tx.rollback();
        return result;
      }

      await tx.commit();
      return result;
    } finally {
      try {
        tx.release();
      } catch (releaseErr) {
        /* release 失败不覆盖主流程结果/异常 */
      }
    }
  }

  return {
    withTransaction,
    idempotencyStore: createIdempotencyStore(),
  };
}

module.exports = { createTxKernel };
