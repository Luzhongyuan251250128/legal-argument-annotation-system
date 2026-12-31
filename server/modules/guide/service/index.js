'use strict';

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

const { normalizeOperator: normalizeOp, auditAccessDenied } = require('../../shared/audit');

const GUIDE_STATUSES = Object.freeze(['PARSING', 'PENDING_CONFIRM', 'PUBLISHED', 'DISABLED']);
const ELEMENT_LEVELS = Object.freeze(['primary', 'secondary', 'non_proposition']);
const RELATION_CODES = Object.freeze(['S', 'A', 'M', 'J', 'I']);

/** operator 归一化：允许传 number（userId）或 `{userId, traceId, ip}`。 */
function normalizeOperator(operator) {
  if (typeof operator === 'number') return { userId: operator, traceId: '', ip: null };
  if (operator && typeof operator === 'object') {
    return {
      userId: operator.userId === undefined ? null : operator.userId,
      traceId: typeof operator.traceId === 'string' ? operator.traceId : '',
      ip: operator.ip === undefined ? null : operator.ip,
    };
  }
  return { userId: null, traceId: '', ip: null };
}

/** 时间列 → ISO 8601 字符串或 null。 */
function toIso(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return String(value);
}

/** guideline_element_types 行 → ElementTypeDTO（spec §2.2(c)）。 */
function toElementTypeDTO(row) {
  return {
    id: Number(row.id),
    code: row.code,
    name: row.name,
    parentCode: row.parent_code === undefined ? null : row.parent_code,
    level: row.level,
    annotationEnabled: Number(row.annotation_enabled) === 1,
    definition: row.definition === undefined ? null : row.definition,
    markerExpression: row.marker_expression === undefined ? null : row.marker_expression,
    sortOrder: Number(row.sort_order || 0),
  };
}

/** guideline_relation_types 行 → RelationTypeDTO（spec §2.2(c)）。 */
function toRelationTypeDTO(row) {
  return {
    id: Number(row.id),
    code: row.code,
    name: row.name,
    minArity: Number(row.min_arity === undefined || row.min_arity === null ? 2 : row.min_arity),
    maxArity: row.max_arity === undefined || row.max_arity === null ? null : Number(row.max_arity),
    ordered: Number(row.ordered) === 1,
  };
}

/** guideline_versions 行 → 列表项（spec §2.2(c) GET /guides items）。 */
function toVersionSummary(row) {
  return {
    id: Number(row.id),
    versionNo: row.version_no,
    status: row.status,
    sourceFileName: row.source_file_name,
    notes: row.notes === undefined ? null : row.notes,
    importedBy: row.imported_by === null || row.imported_by === undefined ? null : Number(row.imported_by),
    importedAt: toIso(row.imported_at),
    publishedBy: row.published_by === null || row.published_by === undefined ? null : Number(row.published_by),
    publishedAt: toIso(row.published_at),
  };
}

/** GuidelineVersionDTO（spec §2.2(c)）。 */
function toVersionDTO(row, elementTypes, relationTypes) {
  return {
    ...toVersionSummary(row),
    elementTypes: elementTypes.map(toElementTypeDTO),
    relationTypes: relationTypes.map(toRelationTypeDTO),
  };
}

/** 非空字符串判断 */
const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';

/**
 * 构造 GuideService。
 *
 * @param {object} [deps] 由 server/container.js 注入：
 *   `{ pool, http, txKernel, permissionService, auditService, guidelineRepo, guideQueryPort }`
 * @returns {object} GuideService
 */
function createGuideService(deps = {}) {
  const { pool, http, txKernel, permissionService, auditService, guidelineRepo } = deps;
  if (!guidelineRepo) throw new TypeError('createGuideService requires guidelineRepo');
  if (!http) throw new TypeError('createGuideService requires kernel http helpers');
  const { ServiceResult, DomainError } = http;

  /**
   * 失败外置审计（GUIDELINE / FAILED|DENIED）。
   * @param {{eventType?:string, action:string, operatorId:number|null, operatorRole?:string|null,
   *   entityId?:number|null, before?:any, after?:any, result:string, traceId?:string, ip?:string|null, detail?:any}} ev
   */
  async function auditFailure(ev) {
    if (!auditService || typeof auditService.recordDeniedOutsideTx !== 'function') return;
    await auditService.recordDeniedOutsideTx(pool, {
      eventType: 'GUIDELINE',
      action: ev.action,
      operatorId: ev.operatorId === undefined ? null : ev.operatorId,
      operatorRole: ev.operatorRole === undefined ? 'admin' : ev.operatorRole,
      entityType: 'guideline_version',
      entityId: ev.entityId === undefined ? null : ev.entityId,
      before: ev.before === undefined ? null : ev.before,
      after: ev.after === undefined ? null : ev.after,
      result: ev.result,
      traceId: ev.traceId,
      ip: ev.ip === undefined ? null : ev.ip,
    });
  }

  /** 失败结果映射：409 → DENIED，其余（422/500）→ FAILED。 */
  const failureResultOf = (err) => {
    if (err instanceof DomainError) return err.status === 409 ? 'DENIED' : 'FAILED';
    return 'FAILED';
  };

  /**
   * 统一错误出口：DomainError → 写外置审计并返回失败 ServiceResult；其它异常上抛（→ 500）。
   * @param {any} err
   * @param {{action:string, operatorId:number|null, operatorRole?:string|null, entityId?:number|null,
   *   before?:any, after?:any, traceId?:string, ip?:string|null}} ctx
   */
  async function failFrom(err, ctx) {
    if (!(err instanceof DomainError)) throw err;
    await auditFailure({
      action: ctx.action,
      operatorId: ctx.operatorId,
      operatorRole: ctx.operatorRole === undefined ? 'admin' : ctx.operatorRole,
      entityId: ctx.entityId,
      before: ctx.before,
      after: ctx.after === undefined ? { bizCode: err.bizCode, data: err.data } : ctx.after,
      result: failureResultOf(err),
      traceId: ctx.traceId,
      ip: ctx.ip,
    });
    return ServiceResult.fail(err.status, err.bizCode, err.message, err.data, ctx.traceId);
  }

  /** 管理端预检：非 admin → 403 FORBIDDEN_NOT_GUIDE_ADMIN（失败信封 + ACCESS_DENIED 审计）。 */
  async function requireGuideAdmin(op, traceId) {
    const res = await permissionService.assertGuideAdmin({ userId: op.userId });
    if (res && res.ok === false) {
      if (res.httpStatus === 403 || res.httpStatus === 401) {
        await auditAccessDenied(auditService, pool, {
          operatorId: op.userId,
          entityType: 'guideline_version',
          traceId,
          ip: op.ip,
          after: { bizCode: res.bizCode },
        });
      }
      return {
        failure: ServiceResult.fail(res.httpStatus, res.bizCode, res.message, res.data, traceId),
      };
    }
    return { grant: res && res.data };
  }

  return {
    /**
     * POST /guides —— 导入指南版本（初始 PENDING_CONFIRM）。
     *
     * 冻结契约（spec §2.2(c)，GAP-020）：`fileName`、`sourceHash`、`parsed.versionNo` 必填
     * （`parsed` 至少含 `versionNo`；`elementTypes`/`relationTypes`/`notes` 可选）。
     *
     * @param {number|{userId:number, traceId?:string, ip?:string|null}} operator
     * @param {{fileName:string, sourceHash:string, parsed:{versionNo:string, elementTypes?:object[],
     *   relationTypes?:object[], notes?:string}}} cmd
     * @returns {Promise<object>} ServiceResult<GuidelineVersionDTO>
     *   权限 403 FORBIDDEN_NOT_GUIDE_ADMIN；409 CONFLICT_GUIDELINE_VERSION_EXISTS；
     *   422 VALIDATION_REQUIRED_FIELD_MISSING（`data.issues[].field` ∈ fileName / sourceHash /
     *   parsed.versionNo）；审计 GUIDELINE / guideline.import。
     */
    async importVersion(operator, cmd) {
      const op = normalizeOperator(operator);
      const traceId = op.traceId;
      const action = 'guideline.import';
      const input = cmd || {};

      const pre = await requireGuideAdmin(op, traceId);
      if (pre.failure) return pre.failure;

      try {
        const fileName = input.fileName;
        const sourceHash = input.sourceHash;
        if (!isNonEmptyString(fileName) || !isNonEmptyString(sourceHash)) {
          throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
            issues: [
              !isNonEmptyString(fileName)
                ? { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'fileName', detail: 'fileName 必填' }
                : null,
              !isNonEmptyString(sourceHash)
                ? { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'sourceHash', detail: 'sourceHash 必填' }
                : null,
            ].filter(Boolean),
          });
        }
        const parsed = input.parsed && typeof input.parsed === 'object' ? input.parsed : {};
        const versionNo = isNonEmptyString(parsed.versionNo) ? parsed.versionNo.trim() : null;
        if (!versionNo) {
          throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
            issues: [
              {
                bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
                field: 'parsed.versionNo',
                detail: 'parsed.versionNo 必填',
              },
            ],
          });
        }
        const elementTypes = Array.isArray(parsed.elementTypes) ? parsed.elementTypes : [];
        const relationTypes = Array.isArray(parsed.relationTypes) ? parsed.relationTypes : [];

        const result = await txKernel.withTransaction(async (tx) => {
          const exists = await guidelineRepo.findVersionByNo(tx, versionNo);
          if (exists) {
            throw new DomainError(409, 'CONFLICT_GUIDELINE_VERSION_EXISTS', {
              versionNo,
              existingVersionId: Number(exists.id),
            });
          }
          const versionId = await guidelineRepo.insertVersion(tx, {
            versionNo,
            status: 'PENDING_CONFIRM',
            sourceFileName: fileName,
            sourceHash,
            notes: isNonEmptyString(parsed.notes) ? parsed.notes : null,
            importedBy: op.userId,
          });

          let sortOrder = 0;
          for (const et of elementTypes) {
            if (!et || !isNonEmptyString(et.code) || !isNonEmptyString(et.name)) continue;
            const level = ELEMENT_LEVELS.includes(et.level) ? et.level : 'primary';
            await guidelineRepo.insertElementType(tx, {
              guidelineVersionId: versionId,
              code: et.code,
              name: et.name,
              parentCode: isNonEmptyString(et.parentCode) ? et.parentCode : null,
              level,
              annotationEnabled: et.annotationEnabled === false ? 0 : 1,
              definition: isNonEmptyString(et.definition) ? et.definition : null,
              markerExpression: isNonEmptyString(et.markerExpression) ? et.markerExpression : null,
              sortOrder: Number.isFinite(Number(et.sortOrder)) ? Number(et.sortOrder) : sortOrder,
            });
            sortOrder += 1;
          }

          let relOrder = 0;
          for (const rt of relationTypes) {
            if (!rt || !RELATION_CODES.includes(rt.code) || !isNonEmptyString(rt.name)) continue;
            await guidelineRepo.insertRelationType(tx, {
              guidelineVersionId: versionId,
              code: rt.code,
              name: rt.name,
              minArity: Number.isFinite(Number(rt.minArity)) ? Number(rt.minArity) : 2,
              maxArity: rt.maxArity === null || rt.maxArity === undefined ? null : Number(rt.maxArity),
              ordered: rt.ordered ? 1 : 0,
              sortOrder: Number.isFinite(Number(rt.sortOrder)) ? Number(rt.sortOrder) : relOrder,
            });
            relOrder += 1;
          }

          const row = await guidelineRepo.findVersionById(tx, versionId);
          const etRows = await guidelineRepo.listElementTypes(tx, versionId);
          const rtRows = await guidelineRepo.listRelationTypes(tx, versionId);
          const dto = toVersionDTO(row, etRows, rtRows);

          await auditService.record(tx, {
            eventType: 'GUIDELINE',
            action,
            operatorId: op.userId,
            operatorRole: 'admin',
            entityType: 'guideline_version',
            entityId: versionId,
            before: null,
            after: { versionNo, status: 'PENDING_CONFIRM', sourceFileName: fileName },
            result: 'SUCCESS',
            traceId,
            ip: op.ip,
          });

          return ServiceResult.ok(dto, traceId);
        });
        return result;
      } catch (err) {
        return failFrom(err, { action, operatorId: op.userId, traceId, ip: op.ip });
      }
    },

    /**
     * POST /guides/:versionId/publish —— 发布（PENDING_CONFIRM→PUBLISHED，BR-02 发布后不可改）。
     *
     * @param {number} versionId
     * @param {number|{userId:number, traceId?:string, ip?:string|null}} operator
     * @param {{versionNo?:string, confirmConflicts?:{chosenVersion:string}, idempotencyKey?:string}} cmd
     * @returns {Promise<object>} ServiceResult<GuidelineVersionDTO>
     */
    async publish(versionId, operator, cmd) {
      const op = normalizeOperator(operator);
      const traceId = op.traceId;
      const action = 'guideline.publish';
      const input = cmd || {};
      const idemKey = input.idempotencyKey;

      const pre = await requireGuideAdmin(op, traceId);
      if (pre.failure) return pre.failure;

      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const version = await guidelineRepo.findVersionById(tx, versionId);
          if (!version) {
            throw new DomainError(404, 'NOT_FOUND_TASK', {
              resource: 'GUIDELINE_VERSION',
              id: versionId,
            });
          }

          // 可选幂等键（提供则按 scope GUIDE_PUBLISH、scopeKey String(versionId) 校验/重放）
          let reqHash = null;
          if (idemKey !== undefined && idemKey !== null && idemKey !== '') {
            txKernel.assertIdempotencyKey(idemKey);
            reqHash = txKernel.requestHash({
              operatorId: op.userId,
              taskId: null,
              documentId: null,
              cmd: { ...input, versionId },
            });
            const found = await txKernel.idempotencyStore.find(tx, {
              scope: 'GUIDE_PUBLISH',
              scopeKey: String(versionId),
              idemKey,
            });
            if (found) {
              if (found.requestHash === reqHash) {
                return ServiceResult.ok(found.resultJson, traceId);
              }
              throw new DomainError(409, 'CONFLICT_IDEMPOTENCY_KEY_REUSED', null);
            }
          }

          if (version.status !== 'PENDING_CONFIRM') {
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
              status: version.status,
              requiredStatus: 'PENDING_CONFIRM',
            });
          }

          const nextVersionNo = isNonEmptyString(input.versionNo) ? input.versionNo.trim() : version.version_no;
          if (nextVersionNo !== version.version_no) {
            const conflict = await guidelineRepo.findVersionByNo(tx, nextVersionNo);
            if (conflict && Number(conflict.id) !== Number(versionId)) {
              throw new DomainError(409, 'CONFLICT_GUIDELINE_VERSION_EXISTS', {
                versionNo: nextVersionNo,
                existingVersionId: Number(conflict.id),
              });
            }
          }

          const publishedAt = new Date();
          await guidelineRepo.updateVersion(tx, versionId, {
            status: 'PUBLISHED',
            versionNo: nextVersionNo,
            publishedBy: op.userId,
            publishedAt,
          });

          const row = await guidelineRepo.findVersionById(tx, versionId);
          const etRows = await guidelineRepo.listElementTypes(tx, versionId);
          const rtRows = await guidelineRepo.listRelationTypes(tx, versionId);
          const dto = toVersionDTO(row, etRows, rtRows);

          await auditService.record(tx, {
            eventType: 'GUIDELINE',
            action,
            operatorId: op.userId,
            operatorRole: 'admin',
            entityType: 'guideline_version',
            entityId: versionId,
            before: { versionNo: version.version_no, status: version.status },
            after: { versionNo: dto.versionNo, status: dto.status },
            result: 'SUCCESS',
            traceId,
            ip: op.ip,
          });

          if (reqHash) {
            await txKernel.idempotencyStore.save(tx, {
              scope: 'GUIDE_PUBLISH',
              scopeKey: String(versionId),
              idemKey,
              requestHash: reqHash,
              resultJson: dto,
            });
          }

          return ServiceResult.ok(dto, traceId);
        });
        return result;
      } catch (err) {
        return failFrom(err, { action, operatorId: op.userId, entityId: versionId, traceId, ip: op.ip });
      }
    },

    /**
     * PATCH /guides/:versionId/element-types/:typeId —— 新增/修改要素类型。
     *
     * `typeId` 为现有要素类型 id，传 0 表示新增（返回新 id）；仅非 PUBLISHED 版本可改（BR-02）。
     *
     * @param {number} versionId
     * @param {number} typeId
     * @param {number|{userId:number, traceId?:string, ip?:string|null}} operator
     * @param {object} cmd
     * @returns {Promise<object>} ServiceResult<ElementTypeDTO>
     */
    async upsertElementType(versionId, typeId, operator, cmd) {
      const op = normalizeOperator(operator);
      const traceId = op.traceId;
      const action = 'guideline.element-type.update';
      const input = cmd || {};
      const isCreate = Number(typeId) === 0;

      const pre = await requireGuideAdmin(op, traceId);
      if (pre.failure) return pre.failure;

      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const version = await guidelineRepo.findVersionById(tx, versionId);
          if (!version) {
            throw new DomainError(422, 'VALIDATION_TARGET_UNKNOWN', {
              issues: [
                {
                  bizCode: 'VALIDATION_TARGET_UNKNOWN',
                  field: 'versionId',
                  target: 'GUIDELINE_VERSION',
                  detail: `指南版本 ${versionId} 不存在`,
                },
              ],
            });
          }
          if (version.status === 'PUBLISHED') {
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
              status: version.status,
              detail: '已发布版本不可修改要素类型（BR-02）',
            });
          }

          const patch = {};
          if (input.code !== undefined) {
            if (!isNonEmptyString(input.code)) {
              throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
                issues: [{ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'code', detail: 'code 不能为空' }],
              });
            }
            patch.code = input.code.trim();
          }
          if (input.name !== undefined) {
            if (!isNonEmptyString(input.name)) {
              throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
                issues: [{ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'name', detail: 'name 不能为空' }],
              });
            }
            patch.name = input.name.trim();
          }
          if (input.parentCode !== undefined) {
            patch.parentCode = isNonEmptyString(input.parentCode) ? input.parentCode.trim() : null;
          }
          if (input.level !== undefined) {
            if (!ELEMENT_LEVELS.includes(input.level)) {
              throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
                issues: [
                  {
                    bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
                    field: 'level',
                    detail: `level 必须是 ${ELEMENT_LEVELS.join('/')}`,
                  },
                ],
              });
            }
            patch.level = input.level;
          }
          if (input.annotationEnabled !== undefined) patch.annotationEnabled = input.annotationEnabled ? 1 : 0;
          if (input.definition !== undefined) patch.definition = input.definition === null ? null : String(input.definition);
          if (input.markerExpression !== undefined) {
            patch.markerExpression = input.markerExpression === null ? null : String(input.markerExpression);
          }
          if (input.sortOrder !== undefined) patch.sortOrder = Number(input.sortOrder) || 0;

          let savedId = Number(typeId);
          let before = null;
          if (isCreate) {
            if (!patch.code || !patch.name || !patch.level) {
              throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
                issues: [
                  !patch.code
                    ? { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'code', detail: '新增要素类型必须提供 code' }
                    : null,
                  !patch.name
                    ? { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'name', detail: '新增要素类型必须提供 name' }
                    : null,
                  !patch.level
                    ? { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'level', detail: '新增要素类型必须提供 level' }
                    : null,
                ].filter(Boolean),
              });
            }
            savedId = await guidelineRepo.insertElementType(tx, {
              guidelineVersionId: versionId,
              code: patch.code,
              name: patch.name,
              parentCode: patch.parentCode === undefined ? null : patch.parentCode,
              level: patch.level,
              annotationEnabled: patch.annotationEnabled === undefined ? 1 : patch.annotationEnabled,
              definition: patch.definition === undefined ? null : patch.definition,
              markerExpression: patch.markerExpression === undefined ? null : patch.markerExpression,
              sortOrder: patch.sortOrder === undefined ? 0 : patch.sortOrder,
            });
          } else {
            const existing = await guidelineRepo.findElementTypeById(tx, versionId, typeId);
            if (!existing) {
              throw new DomainError(422, 'VALIDATION_TARGET_UNKNOWN', {
                issues: [
                  {
                    bizCode: 'VALIDATION_TARGET_UNKNOWN',
                    field: 'typeId',
                    target: 'ELEMENT_TYPE',
                    detail: `要素类型 ${typeId} 不属于指南版本 ${versionId}`,
                  },
                ],
              });
            }
            before = toElementTypeDTO(existing);
            await guidelineRepo.updateElementType(tx, versionId, typeId, patch);
          }

          const saved = await guidelineRepo.findElementTypeById(tx, versionId, savedId);
          const dto = toElementTypeDTO(saved);

          await auditService.record(tx, {
            eventType: 'GUIDELINE',
            action,
            operatorId: op.userId,
            operatorRole: 'admin',
            entityType: 'guideline_element_type',
            entityId: savedId,
            before,
            after: dto,
            result: 'SUCCESS',
            traceId,
            ip: op.ip,
          });

          return ServiceResult.ok(dto, traceId);
        });
        return result;
      } catch (err) {
        return failFrom(err, { action, operatorId: op.userId, entityId: Number(typeId) || null, traceId, ip: op.ip });
      }
    },

    /**
     * POST /guides/:versionId/disable —— 停用（仅 PUBLISHED→DISABLED；只影响新任务选用）。
     *
     * @param {number} versionId
     * @param {number|{userId:number, traceId?:string, ip?:string|null}} operator
     * @param {object} [cmd]
     * @returns {Promise<object>} ServiceResult<GuidelineVersionDTO>
     */
    async disable(versionId, operator, cmd) {
      const op = normalizeOperator(operator);
      const traceId = op.traceId;
      const action = 'guideline.disable';
      void cmd;

      const pre = await requireGuideAdmin(op, traceId);
      if (pre.failure) return pre.failure;

      try {
        const result = await txKernel.withTransaction(async (tx) => {
          const version = await guidelineRepo.findVersionById(tx, versionId);
          if (!version) {
            throw new DomainError(404, 'NOT_FOUND_TASK', {
              resource: 'GUIDELINE_VERSION',
              id: versionId,
            });
          }
          if (version.status !== 'PUBLISHED') {
            throw new DomainError(409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
              status: version.status,
              requiredStatus: 'PUBLISHED',
            });
          }
          await guidelineRepo.updateVersion(tx, versionId, { status: 'DISABLED' });
          const row = await guidelineRepo.findVersionById(tx, versionId);
          const etRows = await guidelineRepo.listElementTypes(tx, versionId);
          const rtRows = await guidelineRepo.listRelationTypes(tx, versionId);
          const dto = toVersionDTO(row, etRows, rtRows);

          await auditService.record(tx, {
            eventType: 'GUIDELINE',
            action,
            operatorId: op.userId,
            operatorRole: 'admin',
            entityType: 'guideline_version',
            entityId: versionId,
            before: { status: version.status },
            after: { status: dto.status },
            result: 'SUCCESS',
            traceId,
            ip: op.ip,
          });

          return ServiceResult.ok(dto, traceId);
        });
        return result;
      } catch (err) {
        return failFrom(err, { action, operatorId: op.userId, entityId: versionId, traceId, ip: op.ip });
      }
    },

    /**
     * GET /guides —— 版本列表（非 admin 仅返回 PUBLISHED 条目，不报 403）。
     *
     * @param {{userId:number, isAdmin?:boolean, traceId?:string}} operator
     * @param {{status?:string}} [query]
     * @returns {Promise<object>} ServiceResult<{items:object[]}>
     */
    async listVersions(operator, query) {
      const op = normalizeOperator(operator);
      const traceId = op.traceId;
      const q = query || {};
      try {
        const statusFilter = isNonEmptyString(q.status) ? q.status.trim() : null;
        if (statusFilter && !GUIDE_STATUSES.includes(statusFilter)) {
          throw new DomainError(422, 'VALIDATION_REQUIRED_FIELD_MISSING', {
            issues: [
              {
                bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
                field: 'status',
                detail: `status 必须是 ${GUIDE_STATUSES.join('/')}`,
              },
            ],
          });
        }

        // 判定 admin（不阻断）：401 直接返回失败
        const adminRes = await permissionService.assertGuideAdmin({ userId: op.userId });
        let isAdmin = true;
        if (adminRes && adminRes.ok === false) {
          if (adminRes.bizCode !== 'FORBIDDEN_NOT_GUIDE_ADMIN') {
            return ServiceResult.fail(adminRes.httpStatus, adminRes.bizCode, adminRes.message, adminRes.data, traceId);
          }
          isAdmin = false;
        }

        const effectiveStatus = isAdmin ? statusFilter : 'PUBLISHED';
        if (!isAdmin && statusFilter && statusFilter !== 'PUBLISHED') {
          return ServiceResult.ok({ items: [] }, traceId);
        }
        const rows = await guidelineRepo.listVersions(pool, { status: effectiveStatus || undefined });
        return ServiceResult.ok({ items: rows.map(toVersionSummary) }, traceId);
      } catch (err) {
        if (err instanceof DomainError) {
          return ServiceResult.fail(err.status, err.bizCode, err.message, err.data, traceId);
        }
        throw err;
      }
    },

    /**
     * GET /guides/:versionId —— 版本详情（GuidelineVersionDTO）。
     * 非 admin 读非 PUBLISHED → 403 FORBIDDEN_NOT_GUIDE_ADMIN；
     * 不存在 → 404 NOT_FOUND_TASK，data:{resource:'GUIDELINE_VERSION', id}。
     *
     * @param {{userId:number, traceId?:string}} operator
     * @param {number} versionId
     * @returns {Promise<object>} ServiceResult<GuidelineVersionDTO>
     */
    async getVersionDetail(operator, versionId) {
      const op = normalizeOperator(operator);
      const traceId = op.traceId;
      const adminRes = await permissionService.assertGuideAdmin({ userId: op.userId });
      let isAdmin = true;
      if (adminRes && adminRes.ok === false) {
        if (adminRes.bizCode !== 'FORBIDDEN_NOT_GUIDE_ADMIN') {
          return ServiceResult.fail(adminRes.httpStatus, adminRes.bizCode, adminRes.message, adminRes.data, traceId);
        }
        isAdmin = false;
      }
      const row = await guidelineRepo.findVersionById(pool, versionId);
      if (!row) {
        return ServiceResult.fail(404, 'NOT_FOUND_TASK', '未找到资源', {
          resource: 'GUIDELINE_VERSION',
          id: versionId,
        }, traceId);
      }
      if (!isAdmin && row.status !== 'PUBLISHED') {
        return ServiceResult.fail(403, 'FORBIDDEN_NOT_GUIDE_ADMIN', '', { reason: null, conflictRole: null }, traceId);
      }
      const etRows = await guidelineRepo.listElementTypes(pool, versionId);
      const rtRows = await guidelineRepo.listRelationTypes(pool, versionId);
      return ServiceResult.ok(toVersionDTO(row, etRows, rtRows), traceId);
    },
  };
}

/**
 * 构造 GuideQueryPort（表 6-4，只读端口）。
 *
 * 供 task / annotation / adjudication / export / teaching 只读调用；只读、只用调用方传入的 conn
 * （可来自独立连接或业务事务），不开启事务、不写审计。
 *
 * @param {object} [deps] `{ guidelineRepo }`
 * @returns {{getVersionWithTypes: Function, findPublishedVersion: Function}} GuideQueryPort
 */
function createGuideQueryPort(deps = {}) {
  const { guidelineRepo } = deps;
  if (!guidelineRepo) throw new TypeError('createGuideQueryPort requires guidelineRepo');

  return {
    /**
     * 读取某指南版本的要素类型与关系类型目录。
     *
     * @param {object} conn pool 或事务连接
     * @param {number} guidelineVersionId
     * @returns {Promise<object|null>} GuidelineTypesDTO
     *   `{id, versionNo, status, notes, elementTypes:ElementTypeDTO[], relationTypes:RelationTypeDTO[]}`；不存在返回 null
     */
    async getVersionWithTypes(conn, guidelineVersionId) {
      const row = await guidelineRepo.findVersionById(conn, guidelineVersionId);
      if (!row) return null;
      const etRows = await guidelineRepo.listElementTypes(conn, guidelineVersionId);
      const rtRows = await guidelineRepo.listRelationTypes(conn, guidelineVersionId);
      return {
        id: Number(row.id),
        versionNo: row.version_no,
        status: row.status,
        notes: row.notes === undefined ? null : row.notes,
        elementTypes: etRows.map(toElementTypeDTO),
        relationTypes: rtRows.map(toRelationTypeDTO),
      };
    },

    /**
     * 查找已发布版本（默认当前 PUBLISHED，通常 #1 v1.2）。
     *
     * @param {object} conn
     * @param {string} [versionNo] 省略时取最新 PUBLISHED
     * @returns {Promise<object|null>} GuidelineVersionDTO；无已发布版本返回 null
     */
    async findPublishedVersion(conn, versionNo) {
      let row = null;
      if (isNonEmptyString(versionNo)) {
        const candidate = await guidelineRepo.findVersionByNo(conn, versionNo.trim());
        row = candidate && candidate.status === 'PUBLISHED' ? candidate : null;
      } else {
        row = await guidelineRepo.findLatestPublished(conn);
      }
      if (!row) return null;
      const etRows = await guidelineRepo.listElementTypes(conn, row.id);
      const rtRows = await guidelineRepo.listRelationTypes(conn, row.id);
      return toVersionDTO(row, etRows, rtRows);
    },
  };
}

module.exports = {
  createGuideService,
  createGuideQueryPort,
  toElementTypeDTO,
  toRelationTypeDTO,
  toVersionSummary,
  toVersionDTO,
  GUIDE_STATUSES,
};
