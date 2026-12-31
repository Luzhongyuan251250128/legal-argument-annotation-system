'use strict';

const { notImplemented } = require('../../shared/notImplemented');

/**
 * teaching 模块应用服务层（TeachingService，P4）。
 *
 * 职责（SRS F6 / UC-16～UC-18；spec §2.2(g) 最小集在 P4 细化冻结）：
 * 练习设计、标准答案版本、发布/下架/归档、学生作答、机器差异（只列不判）、教师复评双轨、
 * 四维统计、10% 差异度提示、CSV/PDF 导出、针对性练习。
 *
 * 分层约束（ADR-02 / spec §1.2 / G-10）：
 * - 只读写 `teaching_*` 表（repo 层）；与生产结果表零交叉写；
 * - 复用共享领域规则：`server/domain/*`（命题/关系/图示/差异度 `computePropositionGranularity` /
 *   `computeRelationStructureGranularity`），不在本模块重写校验（BR-82/BR-87、R-03）；
 * - 标准答案来源经 guide `GuideQueryPort` 与 annotation `AnnotationQueryPort` 只读（去标注人标识）；
 * - 教学角色 teacher / student 与 `classId` 数据归属校验（不做统一身份认证、不做班级管理本体）；
 * - 机器差异只列不判、教师复评与机器差异双轨；差异度 **只提示不阻断**（`blocking:false`）；
 * - 教学导出 CSV/PDF 不进生产导出入口（`POST /tasks/:taskId/exports`）。
 *
 * 落地任务：T13（P4），字段与 bizCode 在 P4 冻结（P4 前文档标“规划/占位”）。
 */

/**
 * 构造 TeachingService。
 *
 * P4 落地时从 deps 取用：`{ pool, http, txKernel, permissionService, auditService,
 *   guideQueryPort, annotationQueryPort, teachingRepo, domain }`
 *
 * @param {object} [deps]
 * @returns {object} TeachingService
 */
function createTeachingService(deps = {}) {
  void deps; // 骨架期占位：T13（P4）落地时使用

  return {
    /** GET /teaching/practices —— 按 classId / 角色列练习（P4 冻结字段）。 */
    async listPractices(operator, query) {
      return notImplemented('teaching.TeachingService.listPractices', 'T13');
    },

    /** POST /teaching/practices —— 教师建练习草稿（标题/说明/标准答案来源与版本/截止/重做次数/classId）。 */
    async createPractice(operator, cmd) {
      return notImplemented('teaching.TeachingService.createPractice', 'T13');
    },

    /** POST /teaching/practices/:practiceId/publish —— 发布（幂等 scope PRACTICE_PUBLISH、
     *  scopeKey String(practiceId)）；下架/归档路径 P4 冻结。 */
    async publishPractice(practiceId, operator, cmd) {
      return notImplemented('teaching.TeachingService.publishPractice', 'T13');
    },

    /** GET /teaching/practices/:practiceId —— 详情 + 标准答案版本。 */
    async getPractice(practiceId, operator) {
      return notImplemented('teaching.TeachingService.getPractice', 'T13');
    },

    /** POST /teaching/practices/:practiceId/submissions —— 学生作答提交（复用共享 domain 规则）。 */
    async submitPractice(practiceId, operator, cmd) {
      return notImplemented('teaching.TeachingService.submitPractice', 'T13');
    },

    /** POST /teaching/submissions/:submissionId/reviews —— 教师复评（双轨）。 */
    async reviewSubmission(submissionId, operator, cmd) {
      return notImplemented('teaching.TeachingService.reviewSubmission', 'T13');
    },

    /** GET /teaching/practices/:practiceId/stats —— 四维统计（含 10% 差异度提示，blocking:false）。 */
    async getPracticeStats(practiceId, operator) {
      return notImplemented('teaching.TeachingService.getPracticeStats', 'T13');
    },

    /** GET /teaching/practices/:practiceId/stats/export?format=CSV|PDF —— 教学导出（不进生产导出入口）。 */
    async exportPracticeStats(practiceId, operator, query) {
      return notImplemented('teaching.TeachingService.exportPracticeStats', 'T13');
    },
  };
}

module.exports = { createTeachingService };
