'use strict';

const { notImplemented } = require('../../shared/notImplemented');

/**
 * teaching 模块数据访问层（TeachingRepo）。
 *
 * 归属表（spec §1.1 / §4 P4、G-10）：仅 `teaching_*` 独立物理表
 * （db-migration P4 的 `database/teaching_schema.sql` 落地；本阶段表结构未冻结，
 * 方法名与列在 P4 T13 细化冻结）。
 * 旧 `teaching_practices` 已归档为 `teaching_practices_legacy`，只读不写；本模块不读它。
 * 分层约束（ADR-02 / spec §1.2）：本模块唯一 SQL 位置；只收 tx / conn；不 commit / rollback；
 * 不返回业务码；**不得读写生产结果表**（与生产数据零交叉写）。
 *
 * 落地任务：T13（P4）。
 */

/**
 * @returns {object} TeachingRepo（骨架，P4 落地）
 */
function createTeachingRepo() {
  return {
    /** 练习列表（按 classId / 角色过滤；P4 冻结字段）。 */
    async listPractices(conn, filter) {
      return notImplemented('teaching.TeachingRepo.listPractices', 'T13');
    },

    async findPracticeById(conn, practiceId) {
      return notImplemented('teaching.TeachingRepo.findPracticeById', 'T13');
    },

    async insertPractice(tx, row) {
      return notImplemented('teaching.TeachingRepo.insertPractice', 'T13');
    },

    async updatePracticeStatus(tx, practiceId, patch) {
      return notImplemented('teaching.TeachingRepo.updatePracticeStatus', 'T13');
    },

    async insertSubmission(tx, row) {
      return notImplemented('teaching.TeachingRepo.insertSubmission', 'T13');
    },

    async listSubmissions(conn, practiceId) {
      return notImplemented('teaching.TeachingRepo.listSubmissions', 'T13');
    },

    async insertReview(tx, row) {
      return notImplemented('teaching.TeachingRepo.insertReview', 'T13');
    },
  };
}

module.exports = { createTeachingRepo };
