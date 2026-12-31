'use strict';

const { notImplemented } = require('../../shared/notImplemented');

/**
 * guide 模块应用服务层：GuideService（写）与 GuideQueryPort（只读端口，表 6-4）。
 *
 * 分层约束（ADR-02 / spec §1.2）：
 * - service 负责编排、withTransaction(fn)、调本模块 repo 与 kernel/domain 能力，返回 ServiceResult<T>；
 * - 不写 SQL（SQL 只在 repo）；不直接写 audit_logs（经 kernel AuditService）；
 * - 指南类型目录是 task / annotation / adjudication / export / teaching 的唯一来源（BR-24、RID-F1-07），
 *   跨模块只经 GuideQueryPort（表 3-3 依赖边 E-01/E-03/E-06/E-09/E-10）。
 *
 * 契约依据：设计表 6-3（GuideService 4 方法）、表 6-4（GuideQueryPort 2 方法）、
 * spec §2.2(c)（端点与 DTO）、§3.6（审计事件 GUIDELINE / guideline.import|publish|element-type.update|disable）。
 * 落地任务：T4（P2）。
 */

/**
 * 构造 GuideService。
 *
 * T4 落地时从 deps 取用：
 * `{ pool, txKernel, permissionService, auditService, guidelineRepo, guideQueryPort, http }`
 * （`http` 提供 ServiceResult / DomainError；均由 server/container.js 注入）。
 *
 * @param {object} [deps]
 * @returns {object} GuideService
 */
function createGuideService(deps = {}) {
  void deps; // 骨架期占位：T4 落地时使用

  return {
    /**
     * POST /guides —— 导入指南版本（初始 PENDING_CONFIRM）。
     *
     * @param {number} operatorId 操作人 userId（数值）
     * @param {{fileName:string, sourceHash:string, parsed?:{versionNo:string, elementTypes:object[], relationTypes:object[], notes?:string}}} cmd
     * @returns {Promise<object>} ServiceResult&lt;GuidelineVersionDTO&gt;
     *   权限 403 FORBIDDEN_NOT_GUIDE_ADMIN；409 CONFLICT_GUIDELINE_VERSION_EXISTS；
     *   422 VALIDATION_REQUIRED_FIELD_MISSING；审计 GUIDELINE / guideline.import。
     */
    async importVersion(operatorId, cmd) {
      return notImplemented('guide.GuideService.importVersion', 'T4');
    },

    /**
     * POST /guides/:versionId/publish —— 发布（PENDING_CONFIRM→PUBLISHED，BR-02 发布后不可改）。
     *
     * @param {number} versionId
     * @param {number} operatorId
     * @param {{versionNo?:string, confirmConflicts?:{chosenVersion:string}, idempotencyKey?:string}} cmd
     *   `Idempotency-Key` 可选；提供时按 scope GUIDE_PUBLISH、scopeKey String(versionId) 校验/重放。
     * @returns {Promise<object>} ServiceResult&lt;GuidelineVersionDTO&gt;
     *   权限 403 FORBIDDEN_NOT_GUIDE_ADMIN；409 CONFLICT_GUIDELINE_VERSION_EXISTS /
     *   CONFLICT_STATE_TRANSITION_NOT_ALLOWED / CONFLICT_IDEMPOTENCY_KEY_REUSED；
     *   审计 GUIDELINE / guideline.publish。
     */
    async publish(versionId, operatorId, cmd) {
      return notImplemented('guide.GuideService.publish', 'T4');
    },

    /**
     * PATCH /guides/:versionId/element-types/:typeId —— 新增/修改要素类型。
     *
     * `typeId` 为现有要素类型 id，传 0 表示新增（返回新 id）；仅非 PUBLISHED 版本可改（BR-02）。
     *
     * @param {number} versionId
     * @param {number} typeId
     * @param {number} operatorId
     * @param {{code?:string, name?:string, parentCode?:string|null, level?:'primary'|'secondary'|'non_proposition',
     *   annotationEnabled?:boolean, definition?:string, markerExpression?:string, sortOrder?:number}} cmd
     * @returns {Promise<object>} ServiceResult&lt;ElementTypeDTO&gt;
     *   权限 403 FORBIDDEN_NOT_GUIDE_ADMIN；409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED；
     *   422 VALIDATION_TARGET_UNKNOWN / VALIDATION_REQUIRED_FIELD_MISSING；
     *   审计 GUIDELINE / guideline.element-type.update。
     */
    async upsertElementType(versionId, typeId, operatorId, cmd) {
      return notImplemented('guide.GuideService.upsertElementType', 'T4');
    },

    /**
     * POST /guides/:versionId/disable —— 停用（仅 PUBLISHED→DISABLED；只影响新任务选用）。
     *
     * @param {number} versionId
     * @param {number} operatorId
     * @param {object} [cmd]
     * @returns {Promise<object>} ServiceResult&lt;GuidelineVersionDTO&gt;
     *   权限 403 FORBIDDEN_NOT_GUIDE_ADMIN；409 CONFLICT_STATE_TRANSITION_NOT_ALLOWED；
     *   审计 GUIDELINE / guideline.disable。
     */
    async disable(versionId, operatorId, cmd) {
      return notImplemented('guide.GuideService.disable', 'T4');
    },

    /**
     * GET /guides —— 版本列表（spec §2.2(c)；非 admin 仅返回 PUBLISHED 条目，不报 403）。
     * 读辅助方法（非跨模块端口，仅本模块 api 调用）。
     *
     * @param {{userId:number, isAdmin:boolean}} operator
     * @param {{status?:'PARSING'|'PENDING_CONFIRM'|'PUBLISHED'|'DISABLED'}} [query]
     * @returns {Promise<object>} ServiceResult&lt;{items:object[]}&gt;
     */
    async listVersions(operator, query) {
      return notImplemented('guide.GuideService.listVersions', 'T4');
    },

    /**
     * GET /guides/:versionId —— 版本详情（GuidelineVersionDTO，含 elementTypes / relationTypes）。
     * 读辅助方法（非跨模块端口，仅本模块 api 调用）；非 admin 读非 PUBLISHED →
     * 403 FORBIDDEN_NOT_GUIDE_ADMIN；不存在 → 404 NOT_FOUND_TASK，data:{resource:'GUIDELINE_VERSION', id}。
     *
     * @param {{userId:number, isAdmin:boolean}} operator
     * @param {number} versionId
     * @returns {Promise<object>} ServiceResult&lt;GuidelineVersionDTO&gt;
     */
    async getVersionDetail(operator, versionId) {
      return notImplemented('guide.GuideService.getVersionDetail', 'T4');
    },
  };
}

/**
 * 构造 GuideQueryPort（表 6-4，只读端口）。
 *
 * 供 task / annotation / adjudication / export / teaching 只读调用；实现落 T4。
 * 只读、只用调用方传入的 conn（可来自独立连接或业务事务），不开启事务、不写审计。
 *
 * @param {object} [deps] T4 落地时取用 `{ guidelineRepo }`
 * @returns {{getVersionWithTypes: Function, findPublishedVersion: Function}} GuideQueryPort
 */
function createGuideQueryPort(deps = {}) {
  void deps; // 骨架期占位：T4 落地时使用

  return {
    /**
     * 读取某指南版本的要素类型与关系类型目录。
     *
     * @param {object} conn pool 或事务连接
     * @param {number} guidelineVersionId
     * @returns {Promise<object|null>} GuidelineTypesDTO
     *   `{id, versionNo, status, notes?, elementTypes:ElementTypeDTO[], relationTypes:RelationTypeDTO[]}`
     *   （ElementTypeDTO={id, code, name, parentCode, level, annotationEnabled, definition,
     *   markerExpression, sortOrder}；RelationTypeDTO={id, code:'S'|'A'|'M'|'J'|'I', name, minArity,
     *   maxArity, ordered}）；不存在返回 null（设计表 6-4）。
     */
    async getVersionWithTypes(conn, guidelineVersionId) {
      return notImplemented('guide.GuideQueryPort.getVersionWithTypes', 'T4');
    },

    /**
     * 查找已发布版本（默认当前 PUBLISHED，通常 #1 v1.2）。
     *
     * @param {object} conn
     * @param {string} [versionNo] 省略时取最新 PUBLISHED
     * @returns {Promise<object|null>} GuidelineVersionDTO；无已发布版本返回 null
     */
    async findPublishedVersion(conn, versionNo) {
      return notImplemented('guide.GuideQueryPort.findPublishedVersion', 'T4');
    },
  };
}

module.exports = { createGuideService, createGuideQueryPort };
