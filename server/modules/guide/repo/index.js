'use strict';

const { notImplemented } = require('../../shared/notImplemented');

/**
 * guide 模块数据访问层（GuidelineRepo）。
 *
 * 归属表（设计表 3-1 / 附录 A）：guideline_versions、guideline_element_types、guideline_relation_types。
 * 分层约束（ADR-02 / spec §1.2）：
 * - 本模块唯一 SQL 位置（api 层 0 条 SQL）；
 * - 每个方法显式接收 tx / conn，不持有 pool，不 commit / rollback；
 * - 不返回业务码（失败直接抛出驱动异常，由 service 决定是否转 DomainError）；
 * - 不访问其他模块拥有的表（跨模块数据一律经端口，表 6-4）。
 *
 * 列名以 db-migration 的 `database/schema_v2.sql`（附录 B）为唯一真源；
 * 方法签名属模块内部接口，T4 落地时可按需要调整（跨模块调用方看不到 repo）。
 *
 * @returns {object} GuidelineRepo
 */
function createGuidelineRepo() {
  return {
    /* ---------------- guideline_versions ---------------- */

    /**
     * @param {object} conn pool 或事务连接
     * @param {{status?: string}} [filter]
     * @returns {Promise<object[]>} 版本表行（不含类型子表）
     */
    async listVersions(conn, filter) {
      return notImplemented('guide.GuidelineRepo.listVersions', 'T4');
    },

    /**
     * @param {object} conn
     * @param {number} versionId
     * @returns {Promise<object|null>}
     */
    async findVersionById(conn, versionId) {
      return notImplemented('guide.GuidelineRepo.findVersionById', 'T4');
    },

    /**
     * @param {object} conn
     * @param {string} versionNo
     * @returns {Promise<object|null>}
     */
    async findVersionByNo(conn, versionNo) {
      return notImplemented('guide.GuidelineRepo.findVersionByNo', 'T4');
    },

    /**
     * 最新 PUBLISHED 版本（spec §2.2(c)：`GET /labels` 数据源，v1.2 #1）。
     * @param {object} conn
     * @returns {Promise<object|null>}
     */
    async findLatestPublished(conn) {
      return notImplemented('guide.GuidelineRepo.findLatestPublished', 'T4');
    },

    /**
     * @param {object} tx
     * @param {{versionNo:string, status:string, sourceFileName:string, sourceHash:string, notes?:string, importedBy:number}} row
     * @returns {Promise<number>} 新版本 id
     */
    async insertVersion(tx, row) {
      return notImplemented('guide.GuidelineRepo.insertVersion', 'T4');
    },

    /**
     * 状态/发布信息更新（PENDING_CONFIRM→PUBLISHED、PUBLISHED→DISABLED）。
     * @param {object} tx
     * @param {number} versionId
     * @param {object} patch 例：{status, versionNo?, publishedBy?, publishedAt?}
     * @returns {Promise<number>} 受影响行数
     */
    async updateVersion(tx, versionId, patch) {
      return notImplemented('guide.GuidelineRepo.updateVersion', 'T4');
    },

    /* ---------------- guideline_element_types ---------------- */

    /**
     * @param {object} conn
     * @param {number} versionId
     * @returns {Promise<object[]>} ElementType 行（含 annotation_enabled / level / sort_order）
     */
    async listElementTypes(conn, versionId) {
      return notImplemented('guide.GuidelineRepo.listElementTypes', 'T4');
    },

    /**
     * @param {object} conn
     * @param {number} versionId
     * @param {number} typeId
     * @returns {Promise<object|null>}
     */
    async findElementTypeById(conn, versionId, typeId) {
      return notImplemented('guide.GuidelineRepo.findElementTypeById', 'T4');
    },

    /**
     * @param {object} tx
     * @param {object} row
     * @returns {Promise<number>} 新要素类型 id
     */
    async insertElementType(tx, row) {
      return notImplemented('guide.GuidelineRepo.insertElementType', 'T4');
    },

    /**
     * @param {object} tx
     * @param {number} versionId
     * @param {number} typeId
     * @param {object} patch
     * @returns {Promise<number>} 受影响行数
     */
    async updateElementType(tx, versionId, typeId, patch) {
      return notImplemented('guide.GuidelineRepo.updateElementType', 'T4');
    },

    /* ---------------- guideline_relation_types ---------------- */

    /**
     * @param {object} conn
     * @param {number} versionId
     * @returns {Promise<object[]>} 关系类型行（code ∈ S/A/M/J/I；min_arity / max_arity / ordered）
     */
    async listRelationTypes(conn, versionId) {
      return notImplemented('guide.GuidelineRepo.listRelationTypes', 'T4');
    },

    /**
     * @param {object} tx
     * @param {object} row
     * @returns {Promise<number>} 新关系类型 id
     */
    async insertRelationType(tx, row) {
      return notImplemented('guide.GuidelineRepo.insertRelationType', 'T4');
    },
  };
}

module.exports = { createGuidelineRepo };
