'use strict';

/**
 * teaching 模块应用服务层：TeachingService（P4 T13，UC-16～UC-18 / RID-F6-01～20 / BR-69～BR-80）。
 *
 * 数据模型（db-migration `database/teaching_schema.sql`，15 张 `teaching_*` 独立物理表）：
 * - 练习 = `teaching_exercises`（API 称 practice）；练习的每道题 = `teaching_exercise_items`
 *   （含**临时副本原文** `copy_text` 与 UTF-16 长度、可选固化区间）；知识点 = `teaching_knowledge_points`
 *   与 `teaching_item_knowledge_points`；
 * - 发布快照 = `teaching_publications`（`UNIQUE(exercise_id,class_id)`，发布/再发布 upsert）；
 * - 标准答案与学生作答共用 `teaching_result_sets`（`result_kind` 区分：`STANDARD_ANSWER` /
 *   `STUDENT_ANSWER`），内容落 `teaching_propositions` / `teaching_relations` /
 *   `teaching_relation_endpoints`（与生产 payload 同构但物理隔离）；
 * - 机器比对 = `teaching_comparisons`（+ 差异项 `teaching_diff_items`，7 类 `diff_type`），
 *   教师复评留痕 = `teaching_reviews`（append-only，机器结论与人工结论双轨并存）。
 *
 * 分层与硬约束（ADR-02 / spec §1.2 / §2.2(g) / G-10）：
 * - 只读写 `teaching_*`（repo 层）；唯一非 `teaching_*` 读取是 `users.teaching_role`（角色校验）与
 *   经端口只读已发布指南 / 已形成唯一集（`GuideQueryPort` / `AnnotationQueryPort`，去标注人标识）；
 *   与生产结果表（tasks、task_documents、annotation_*、unique_*、exports、audit_logs）**零交叉写**；
 * - 规则复用：命题区间/重叠/原句 = `domain/proposition.OverlapPolicy`；关系结构 =
 *   `domain/relation.RelationValidator`（`stage:'F3'`）；10% 差异度 = `domain/granularity`
 *   （`computePropositionGranularity` / `computeRelationStructureGranularity`，`blocking:false`）；
 *   教学与生产同一套规则口径（BR-70/71/74/77），本文件不复制校验规则；
 * - 机器差异**只列不判**（`machineDiff.js`）；教师复评与机器结论双轨留存（BR-79）；
 * - 两套角色与两套数据严格隔离：教学角色取 `users.teaching_role`（`teacher`/`student`），
 *   数据归属按 `teaching_class_members`（外部班级只读镜像）+ `class_id` 校验（BR-73/BR-78）；
 * - 教学导出（CSV/PDF）只走教学端点（`/teaching/practices/:practiceId/stats/export`），
 *   不进生产导出入口（`POST /tasks/:taskId/exports`），也不写 `server/exports`。
 *
 * 最小闭环裁剪（如实记录，见 spec §10）：
 * - 一次学生提交 = **一道题**的作答（`itemId` 必填；练习只有 1 题时缺省取该题）。多题练习按题逐次提交；
 * - 复用已裁定结果作标准答案（`source='REUSED_RESULT'`）仅支持单题练习，且题目临时副本须与来源
 *   文书的理由区间一致（区间/原句校验按 BR-75 执行）；
 * - 「针对性练习」的来源练习 id 记入新练习 `description`（`teaching_exercises` 无来源列），
 *   目标知识点落 `teaching_item_knowledge_points`。
 *
 * 状态与审计（spec §2.2(g)/§3.6 教学口径）：
 * - 练习状态：`DRAFT → PUBLISHED → UNPUBLISHED → ARCHIVED`（下架后学生端入口置灰、历史作答只读保留）；
 * - 幂等：`POST …/publish` 必带 `Idempotency-Key`（scope `PRACTICE_PUBLISH`、scopeKey `String(practiceId)`）；
 *   学生作答按「同一题 + 同一学生 + 内容哈希」幂等（同内容重复提交返回 `replayed:true`，不新增作答）；
 * - 审计事件类型复用既有 10 类枚举（无 `TEACHING` 类）：写操作成功 `MEMBER_PERMISSION` +
 *   `teaching.*` action；统计导出成功 `RESULT_VIEW / teaching.stats.export`（外置连接）；
 *   401/403 → `ACCESS_DENIED / access.denied / DENIED`；409 → DENIED、422 → FAILED（外置连接）。
 *
 * 负责 RID/UC：RID-F6（UC-16～UC-18）、BR-69～BR-80；落地任务：T13（P4）。
 */

const { createHash } = require('node:crypto');
const { normalizeOperator, auditAccessDenied, auditBusinessFailure } = require('../../shared/audit');
const { buildMachineDiff, toGranularityVersions } = require('./machineDiff');
const { computePracticeStats, normalizeStatsConfig } = require('./stats');
const { renderStatsCsv, renderStatsPdf } = require('./render');

const EXERCISE_STATUSES = Object.freeze(['DRAFT', 'PUBLISHED', 'UNPUBLISHED', 'EXPIRED', 'ARCHIVED']);
const ANSWER_SOURCES = Object.freeze(['TEACHER_NEW', 'REUSED_RESULT']);
const ITEM_TYPES = Object.freeze(['FULL', 'PROPOSITION_ONLY']);
const DIFFICULTIES = Object.freeze(['EASY', 'MEDIUM', 'HARD']);
const ANSWER_POLICIES = Object.freeze(['NEVER', 'AFTER_SUBMIT', 'AFTER_DEADLINE']);
const REVIEW_VERDICTS = Object.freeze(['CORRECT', 'PARTIAL', 'INCORRECT']);
const ITEM_VERDICTS = Object.freeze(['CORRECT', 'INCORRECT']);
const EXPORT_FORMATS = Object.freeze(['CSV', 'PDF']);
const MIN_REASON_LENGTH = 10;
const MAX_ATTEMPTS_LIMIT = 9;
const TITLE_MAX_LENGTH = 128;

/* -------------------------------------------------------------------------- */
/* 共享小工具                                                                  */
/* -------------------------------------------------------------------------- */

function resolveDomain(deps) {
  if (deps && deps.domain && deps.domain.proposition && deps.domain.relation && deps.domain.granularity) {
    return deps.domain;
  }
  return {
    proposition: require('../../../domain/proposition'),
    relation: require('../../../domain/relation'),
    granularity: require('../../../domain/granularity'),
  };
}

function sha256Hex(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function toIntOrNull(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function charLengthUtf16(text) {
  return typeof text === 'string' ? text.length : 0;
}

/** 时间入参归一：字符串/Date → Date（落库用；`null` 原样）。 */
function toDateOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 内容规范化哈希（用于学生作答幂等比对；入参与落库回读两侧都归一到本形状）。 */
function canonicalContentHash(propositions, relations) {
  const props = (Array.isArray(propositions) ? propositions : [])
    .map((p) => ({
      propCode: String(p.propCode),
      start: Number(p.start),
      end: Number(p.end),
      text: p.text === undefined || p.text === null ? null : String(p.text),
      primaryTypeId: p.primaryTypeId === undefined || p.primaryTypeId === null ? null : Number(p.primaryTypeId),
      secondaryTypeId: p.secondaryTypeId === undefined || p.secondaryTypeId === null ? null : Number(p.secondaryTypeId),
    }))
    .sort((a, b) => (a.propCode < b.propCode ? -1 : a.propCode > b.propCode ? 1 : 0));
  const rels = (Array.isArray(relations) ? relations : [])
    .map((r) => ({
      relCode: String(r.relCode),
      typeCode: String(r.typeCode),
      endpoints: (Array.isArray(r.endpoints) ? r.endpoints : []).map((ep) =>
        typeof ep === 'string' ? `PROPOSITION:${ep}` : `${ep.kind}:${ep.ref}`,
      ),
    }))
    .sort((a, b) => (a.relCode < b.relCode ? -1 : a.relCode > b.relCode ? 1 : 0));
  return sha256Hex(JSON.stringify({ props, rels }));
}

/**
 * 构造 TeachingService。
 *
 * @param {object} deps `{ pool, http, txKernel, auditService, guideQueryPort, annotationQueryPort,
 *   teachingRepo, domain }`
 * @returns {object} TeachingService
 */
function createTeachingService(deps = {}) {
  const { pool, txKernel, auditService, guideQueryPort, annotationQueryPort, teachingRepo } = deps;
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('createTeachingService requires a pool with query()');
  }
  if (!teachingRepo) throw new TypeError('createTeachingService requires teachingRepo');
  if (!txKernel || typeof txKernel.withTransaction !== 'function') {
    throw new TypeError('createTeachingService requires txKernel.withTransaction');
  }
  const httpKernel = deps.http && deps.http.ServiceResult ? deps.http : require('../../../kernel/http');
  const { ServiceResult } = httpKernel;
  const domain = resolveDomain(deps);
  const { OverlapPolicy } = domain.proposition;
  const { RelationValidator } = domain.relation;
  const { computePropositionGranularity, computeRelationStructureGranularity } = domain.granularity;
  const idempotencyStore = txKernel.idempotencyStore;

  /* ------------------------------ 结果与审计 ------------------------------ */

  const ok = (data, traceId) => ServiceResult.ok(data, traceId);
  const fail = (status, bizCode, message, data, traceId) =>
    ServiceResult.fail(status, bizCode, message || '', data === undefined ? null : data, traceId);

  /**
   * 失败审计（外置连接；401/403 → ACCESS_DENIED，其余 409 → DENIED、422 → FAILED）。
   * @param {object} op 归一化 operator
   * @param {{eventType:string, action:string, status:number, bizCode:string, entityType:string,
   *   entityId?:number|null, after?:any}} event
   */
  async function auditFailure(op, event) {
    const isAccessDenied = event.status === 401 || event.status === 403;
    if (isAccessDenied) {
      await auditAccessDenied(auditService, pool, {
        operatorId: op.userId,
        taskId: null,
        taskDocumentId: null,
        entityType: event.entityType,
        entityId: event.entityId === undefined ? null : event.entityId,
        after: { bizCode: event.bizCode },
        traceId: op.traceId,
        ip: op.ip,
      });
      return;
    }
    await auditBusinessFailure(auditService, pool, {
      status: event.status,
      eventType: event.eventType,
      action: event.action,
      operatorId: op.userId,
      operatorRole: null,
      taskId: null,
      taskDocumentId: null,
      entityType: event.entityType,
      entityId: event.entityId === undefined ? null : event.entityId,
      before: null,
      after: event.after === undefined ? { bizCode: event.bizCode } : event.after,
      result: event.status === 409 ? 'DENIED' : 'FAILED',
      traceId: op.traceId,
      ip: op.ip,
    });
  }

  /** 成功审计事件体（同事务写入；`MEMBER_PERMISSION` + `teaching.*` action）。 */
  function auditEvent(op, { action, entityType, entityId, before, after }) {
    return {
      eventType: 'MEMBER_PERMISSION',
      action,
      operatorId: op.userId,
      operatorRole: null,
      taskId: null,
      taskDocumentId: null,
      entityType,
      entityId: entityId === undefined ? null : entityId,
      before: before === undefined ? null : before,
      after: after === undefined ? null : after,
      result: 'SUCCESS',
      traceId: op.traceId,
      ip: op.ip,
    };
  }

  /**
   * 业务失败出口：先外置写审计，再返回统一失败信封。
   * @param {object} op
   * @param {{action:string, entityType:string, entityId?:number|null, eventType?:string}} meta
   */
  async function failWith(op, meta, status, bizCode, data, message) {
    await auditFailure(op, {
      eventType: meta.eventType || 'MEMBER_PERMISSION',
      action: meta.action,
      status,
      bizCode,
      entityType: meta.entityType,
      entityId: meta.entityId === undefined ? null : meta.entityId,
      after: data,
    });
    return fail(status, bizCode, message || '', data, op.traceId);
  }

  /** 422 校验失败出口（`data = {issues}`，顶层 `bizCode = issues[0].bizCode`）。 */
  async function invalidWith(op, meta, issues) {
    return failWith(op, meta, 422, issues[0].bizCode, { issues });
  }

  /* ------------------------------ 角色与班级校验 ------------------------------ */

  /**
   * 教学角色校验：`users.teaching_role` 必须等于 `role`。
   * 403 映射（复用 60 码表既有 403 码，不新增码）：
   * - 教师端点非教师 → `FORBIDDEN_NOT_CREATOR`（`data.reason='NOT_TEACHER'`）；
   * - 学生端点非学生 → `FORBIDDEN_NOT_ANNOTATOR`（`data.reason='NOT_STUDENT'`）。
   */
  async function requireTeachingRole(op, role, action) {
    const meta = { action, entityType: 'teaching_practice', entityId: null };
    const user = await teachingRepo.findTeachingUser(pool, op.userId);
    if (!user) return { failure: await failWith(op, meta, 401, 'AUTH_REQUIRED', null) };
    if (user.status !== 1) return { failure: await failWith(op, meta, 401, 'ACCOUNT_DISABLED', null) };
    if (role === 'teacher' && user.teachingRole !== 'teacher') {
      return { failure: await failWith(op, meta, 403, 'FORBIDDEN_NOT_CREATOR', { reason: 'NOT_TEACHER' }) };
    }
    if (role === 'student' && user.teachingRole !== 'student') {
      return { failure: await failWith(op, meta, 403, 'FORBIDDEN_NOT_ANNOTATOR', { reason: 'NOT_STUDENT' }) };
    }
    return { user };
  }

  /** 班级归属校验（教师须为该班教师；学生须为该班学生）——403 `FORBIDDEN_NOT_MEMBER`。 */
  async function assertClassRole(op, classId, memberRole, action, entityId) {
    const allowed = await teachingRepo.isClassMember(pool, classId, op.userId, memberRole);
    if (allowed) return null;
    return failWith(
      op,
      { action, entityType: 'teaching_practice', entityId: entityId === undefined ? null : entityId },
      403,
      'FORBIDDEN_NOT_MEMBER',
      { reason: memberRole === 'teacher' ? 'NOT_CLASS_TEACHER' : 'NOT_IN_CLASS', classId },
    );
  }

  /* ------------------------------ 领域输入校验（复用 domain） ------------------------------ */

  /** 指南要素类型码映射（id → code / level / annotationEnabled）。 */
  function buildGuidelineMaps(guideline) {
    const elementById = new Map();
    const elementTypes = guideline && Array.isArray(guideline.elementTypes) ? guideline.elementTypes : [];
    for (const type of elementTypes) {
      if (!type || type.id === undefined) continue;
      elementById.set(Number(type.id), type);
    }
    const relationTypeByCode = new Map();
    const relationTypes = guideline && Array.isArray(guideline.relationTypes) ? guideline.relationTypes : [];
    for (const type of relationTypes) {
      if (type && typeof type.code === 'string') relationTypeByCode.set(type.code, type);
    }
    return { elementById, relationTypeByCode };
  }

  /**
   * 校验命题候选集合（区间/原句/重叠走 `domain/proposition.OverlapPolicy`；类型走所绑指南版本）。
   *
   * @param {{propositions:any[], copyText:string, textLengthUtf16:number, guideline:any}} input
   * @returns {{ok:boolean, issues:any[], normalized:any[]}}
   */
  function validatePropositions(input) {
    const list = Array.isArray(input.propositions) ? input.propositions : [];
    const copyText = input.copyText;
    const textLengthUtf16 = Number(input.textLengthUtf16 || 0);
    const guideline = input.guideline || null;
    const docCtx = { sourceText: copyText, reasonStart: 0, reasonEnd: textLengthUtf16, textLengthUtf16 };

    const elementTypes = guideline && Array.isArray(guideline.elementTypes) ? guideline.elementTypes : [];
    const primaryIds = new Set();
    const secondaryIds = new Set();
    for (const type of elementTypes) {
      if (!type || type.annotationEnabled === false || Number(type.annotationEnabled) === 0) continue;
      if (type.level === 'primary') primaryIds.add(Number(type.id));
      if (type.level === 'secondary') secondaryIds.add(Number(type.id));
    }

    const issues = [];
    const normalized = [];
    const seenCodes = new Set();

    list.forEach((raw, index) => {
      const fieldBase = `propositions[${index}]`;
      const prop = isPlainObject(raw) ? raw : {};
      const start = prop.start;
      const end = prop.end;
      const propCode =
        typeof prop.propCode === 'string' && prop.propCode.trim() !== '' ? prop.propCode.trim() : `p${index + 1}`;

      if (seenCodes.has(propCode)) {
        issues.push({
          bizCode: 'VALIDATION_DUPLICATE_RELATION_KEY',
          itemKey: propCode,
          field: `${fieldBase}.propCode`,
          detail: `命题编号重复：${propCode}`,
        });
      }
      seenCodes.add(propCode);

      const slice =
        Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end <= copyText.length
          ? copyText.slice(start, end)
          : null;

      if (typeof prop.text === 'string' && slice !== null && prop.text !== slice) {
        issues.push({
          bizCode: 'VALIDATION_NOT_VERBATIM',
          itemKey: propCode,
          field: `${fieldBase}.text`,
          detail: '命题文本与临时副本原文切片不一致',
          range: { start, end },
        });
      }

      const candidate = { start, end, text: slice === null ? '' : slice, propCode };
      const conflict = OverlapPolicy.checkCandidate(candidate, docCtx, normalized);
      if (!conflict.ok) {
        issues.push({
          bizCode: conflict.reason,
          itemKey: propCode,
          field: `${fieldBase}.start`,
          detail: `命题区间校验失败：${conflict.reason}`,
          range: conflict.range === undefined ? null : conflict.range,
          conflictPropCodes: conflict.conflictPropCodes || [],
        });
      }

      if (prop.primaryTypeId === undefined || prop.primaryTypeId === null) {
        issues.push({
          bizCode: 'VALIDATION_TYPE_MISSING',
          itemKey: propCode,
          field: `${fieldBase}.primaryTypeId`,
          detail: '缺少主类型（要素类型）',
        });
      } else if (!primaryIds.has(Number(prop.primaryTypeId))) {
        issues.push({
          bizCode: 'VALIDATION_ELEMENT_TYPE_NOT_ALLOWED',
          itemKey: propCode,
          field: `${fieldBase}.primaryTypeId`,
          detail: `主类型 ${prop.primaryTypeId} 不属所绑指南版本的可标注一级类型`,
        });
      }
      if (prop.secondaryTypeId !== undefined && prop.secondaryTypeId !== null) {
        if (!secondaryIds.has(Number(prop.secondaryTypeId))) {
          issues.push({
            bizCode: 'VALIDATION_ELEMENT_TYPE_NOT_ALLOWED',
            itemKey: propCode,
            field: `${fieldBase}.secondaryTypeId`,
            detail: `次类型 ${prop.secondaryTypeId} 不属所绑指南版本的可标注二级类型`,
          });
        }
      }

      if (conflict.ok && slice !== null) {
        normalized.push({
          propCode,
          start,
          end,
          text: slice,
          primaryTypeId: prop.primaryTypeId === undefined ? null : prop.primaryTypeId,
          secondaryTypeId: prop.secondaryTypeId === undefined ? null : prop.secondaryTypeId,
        });
      }
    });

    return { ok: issues.length === 0, issues, normalized };
  }

  /**
   * 校验关系集合（结构/类型/元数/嵌套/判重用 `domain/relation.RelationValidator`，`stage:'F3'`：
   * 结构问题入 issues → 422；J/M 歧义仅 warnings，不阻断）。
   *
   * @param {{relations:any[], propositions:any[], guideline:any}} input
   * @returns {{ok:boolean, issues:any[], warnings:any[], normalized:any[]}}
   */
  function validateRelations(input) {
    const relations = Array.isArray(input.relations) ? input.relations : [];
    const propositions = Array.isArray(input.propositions) ? input.propositions : [];
    const guideline = input.guideline || null;
    const relationTypes = guideline && Array.isArray(guideline.relationTypes) ? guideline.relationTypes : [];
    const { relationTypeByCode } = buildGuidelineMaps(guideline);

    const issues = [];
    // 同一关系内端点重复会让 `uk_tre_prop` / `uk_tre_child` 冲突，先行拦截
    relations.forEach((rel, index) => {
      const endpoints = rel && Array.isArray(rel.endpoints) ? rel.endpoints : [];
      const seen = new Set();
      for (const ep of endpoints) {
        const key = typeof ep === 'string' ? `PROPOSITION:${ep}` : `${ep && ep.kind ? ep.kind : 'PROPOSITION'}:${ep && ep.ref}`;
        if (seen.has(key)) {
          issues.push({
            bizCode: 'VALIDATION_ENDPOINT_INVALID',
            field: `relations[${index}].endpoints`,
            detail: `关系端点重复：${key}`,
          });
          break;
        }
        seen.add(key);
      }
      const typeCode = rel && typeof rel.typeCode === 'string' ? rel.typeCode : '';
      if (typeCode && !relationTypeByCode.has(typeCode)) {
        issues.push({
          bizCode: 'VALIDATION_RELATION_TYPE_NOT_ALLOWED',
          field: `relations[${index}].typeCode`,
          detail: `关系类型码 ${typeCode} 不属所绑指南版本`,
        });
      }
    });

    const report = RelationValidator.validate({
      relations,
      propositions,
      guideline: { relationTypes },
      stage: 'F3',
      mode: 'SUBMIT',
    });
    const reportIssues = Array.isArray(report.issues) ? report.issues : [];
    const warnings = Array.isArray(report.warnings) ? report.warnings : [];
    const normalized = Array.isArray(report.normalizedRelations) ? report.normalizedRelations : [];
    const allIssues = [...issues, ...reportIssues];
    return { ok: allIssues.length === 0, issues: allIssues, warnings, normalized };
  }

  /** 关系输入归一（保留 relCode/typeCode/endpoints）。 */
  function normalizeRelationInputs(relations) {
    const list = Array.isArray(relations) ? relations : [];
    return list.map((rel, index) => {
      const relCode =
        rel && typeof rel.relCode === 'string' && rel.relCode.trim() !== '' ? rel.relCode.trim() : `r${index + 1}`;
      const endpoints = (rel && Array.isArray(rel.endpoints) ? rel.endpoints : []).map((ep) =>
        typeof ep === 'string'
          ? { kind: 'PROPOSITION', ref: ep }
          : {
              kind: ep && ep.kind === 'RELATION' ? 'RELATION' : 'PROPOSITION',
              ref: ep && ep.ref !== undefined ? String(ep.ref) : '',
            },
      );
      return { relCode, typeCode: rel && typeof rel.typeCode === 'string' ? rel.typeCode : '', endpoints };
    });
  }

  /* ------------------------------ 资源加载 ------------------------------ */

  /** 解析班级（`externalClassId` 或数字 `classId`；均不存在 → 404）。 */
  async function resolveClass(op, action, body) {
    const meta = { action, entityType: 'teaching_practice', entityId: null };
    let found = null;
    if (typeof body.externalClassId === 'string' && body.externalClassId !== '') {
      found = await teachingRepo.findClassByExternalId(pool, body.externalClassId);
    } else if (body.classId !== undefined && body.classId !== null && body.classId !== '') {
      const numeric = Number(body.classId);
      found = Number.isInteger(numeric)
        ? await teachingRepo.findClassById(pool, numeric)
        : await teachingRepo.findClassByExternalId(pool, String(body.classId));
    }
    if (!found) {
      return {
        failure: await failWith(op, meta, 404, 'NOT_FOUND_TASK', {
          resource: 'TEACHING_CLASS',
          classId: body.classId === undefined ? null : body.classId,
          externalClassId: body.externalClassId === undefined ? null : body.externalClassId,
        }),
      };
    }
    return { klass: found };
  }

  async function loadExercise(exerciseId, op, action) {
    const exercise = await teachingRepo.findExerciseById(pool, exerciseId);
    if (!exercise) {
      return {
        failure: await failWith(
          op,
          { action, entityType: 'teaching_practice', entityId: exerciseId },
          404,
          'NOT_FOUND_TASK',
          { resource: 'TEACHING_PRACTICE', id: exerciseId },
        ),
      };
    }
    return { exercise };
  }

  async function loadGuideline(guidelineVersionId) {
    if (!guideQueryPort || typeof guideQueryPort.getVersionWithTypes !== 'function') return null;
    return guideQueryPort.getVersionWithTypes(pool, guidelineVersionId);
  }

  /** 解析练习绑定的指南版本（缺省取最新 PUBLISHED 版本）。 */
  async function resolveGuideline(op, meta, requested) {
    if (requested !== undefined && requested !== null) {
      const guideline = await loadGuideline(requested);
      if (!guideline) {
        return {
          failure: await invalidWith(op, meta, [
            { bizCode: 'VALIDATION_TARGET_UNKNOWN', field: 'guidelineVersionId', detail: `指南版本 ${requested} 不存在` },
          ]),
        };
      }
      return { guideline, guidelineVersionId: Number(requested) };
    }
    const published =
      guideQueryPort && typeof guideQueryPort.findPublishedVersion === 'function'
        ? await guideQueryPort.findPublishedVersion(pool)
        : null;
    if (!published) {
      return {
        failure: await invalidWith(op, meta, [
          {
            bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
            field: 'guidelineVersionId',
            detail: '缺少可用指南版本（无已发布版本）',
          },
        ]),
      };
    }
    const guideline = await loadGuideline(published.id);
    return { guideline: guideline || published, guidelineVersionId: Number(published.id) };
  }

  /** 练习详情 DTO 组装（含题目、标准答案版本、学生作答、可见性）。 */
  function buildDetail(exercise, items, standardAnswers, options = {}) {
    const teacherView = options.teacherView === true;
    const mySubmissions = options.mySubmissions || [];
    const activeStandards = standardAnswers.filter((rs) => rs.status === 'LOCKED');
    const visibleStandards = teacherView ? standardAnswers : activeStandards;
    return {
      ...exercise,
      entryEnabled: exercise.status === 'PUBLISHED',
      items: items.map((item) => ({
        ...item,
        copyText: teacherView || options.allowCopyText === true ? item.copyText : item.copyText,
      })),
      standardAnswers: visibleStandards.map((rs) => ({
        id: rs.id,
        itemId: rs.itemId,
        versionNo: rs.versionNo,
        source: rs.source,
        status: rs.status,
        reusedFromTaskDocumentId: rs.reusedFromTaskDocumentId,
        confirmedBy: rs.confirmedBy,
        confirmedAt: rs.confirmedAt,
        propositions: Array.isArray(rs.content.propositions)
          ? rs.content.propositions.map((p) => ({
              propCode: p.propCode,
              start: p.start,
              end: p.end,
              text: p.text,
              primaryTypeId: p.primaryTypeId,
              secondaryTypeId: p.secondaryTypeId,
            }))
          : [],
        relations: Array.isArray(rs.content.relations)
          ? rs.content.relations.map((r) => ({
              relCode: r.relCode,
              typeCode: r.typeCode,
              endpoints: r.endpoints,
            }))
          : [],
      })),
      mySubmissions,
    };
  }

  /** 工具：把落库结果集内容转成 DTO 形状（端点 ref 用 propCode / relCode）。 */
  function contentToDto(content) {
    const propCodeById = new Map();
    for (const prop of content.propositions || []) propCodeById.set(prop.id, prop.propCode);
    const relCodeById = new Map();
    for (const rel of content.relations || []) relCodeById.set(rel.id, rel.relCode);
    return {
      propositions: (content.propositions || []).map((p) => ({
        propCode: p.propCode,
        start: p.start,
        end: p.end,
        text: p.text,
        primaryTypeId: p.primaryTypeId,
        secondaryTypeId: p.secondaryTypeId,
      })),
      relations: (content.relations || []).map((r) => ({
        relCode: r.relCode,
        typeCode: r.typeCode,
        dedupKey: r.dedupKey,
        endpoints: (r.endpoints || []).map((ep) => ({
          kind: ep.endpointType === 'RELATION' ? 'RELATION' : 'PROPOSITION',
          ref:
            ep.endpointType === 'RELATION'
              ? relCodeById.get(ep.childRelationId) || null
              : propCodeById.get(ep.propositionId) || null,
        })),
      })),
    };
  }

  /**
   * 落库结果集内容（命题 → 关系 → 端点；嵌套子关系按深度后序插入）。
   * 规则校验已在 service 前置完成，本方法只负责写库与 id 映射。
   */
  async function persistResultSetContent(tx, options) {
    const { resultSetId, propositions, relations, guideline, source } = options;
    const { elementById, relationTypeByCode } = buildGuidelineMaps(guideline);
    const propIdByCode = new Map();

    let sortOrder = 0;
    for (const prop of propositions) {
      const primaryType = prop.primaryTypeId === null || prop.primaryTypeId === undefined
        ? null
        : elementById.get(Number(prop.primaryTypeId));
      const secondaryType = prop.secondaryTypeId === null || prop.secondaryTypeId === undefined
        ? null
        : elementById.get(Number(prop.secondaryTypeId));
      const id = await teachingRepo.insertProposition(tx, {
        resultSetId,
        propCode: prop.propCode,
        text: prop.text,
        primaryTypeId: prop.primaryTypeId,
        secondaryTypeId: prop.secondaryTypeId,
        primaryCode: primaryType ? primaryType.code : null,
        secondaryCode: secondaryType ? secondaryType.code : null,
        start: prop.start,
        end: prop.end,
        sortOrder,
        source,
      });
      sortOrder += 1;
      propIdByCode.set(prop.propCode, id);
    }

    const relIdByCode = new Map();
    const pending = new Map();
    for (const rel of relations) pending.set(rel.relCode, rel);

    const insertRelation = async (rel, stack) => {
      if (relIdByCode.has(rel.relCode)) return relIdByCode.get(rel.relCode);
      if (stack.has(rel.relCode)) {
        throw new Error(`teaching 关系嵌套成环：${rel.relCode}`);
      }
      stack.add(rel.relCode);
      const relationType = relationTypeByCode.get(rel.typeCode);
      if (!relationType) throw new Error(`teaching 关系类型码缺少指南定义：${rel.typeCode}`);
      const endpointKeys = rel.endpoints.map((ep) => `${ep.kind}:${ep.ref}`);
      const ordered = rel.typeCode === 'S' || rel.typeCode === 'A';
      const dedupRefs = ordered ? endpointKeys : endpointKeys.slice().sort();
      const dedupKey = `${rel.typeCode}|${dedupRefs.join('|')}`;
      const relationId = await teachingRepo.insertRelation(tx, {
        resultSetId,
        relCode: rel.relCode,
        relationTypeId: relationType.id,
        typeCode: rel.typeCode,
        dedupKey,
      });
      relIdByCode.set(rel.relCode, relationId);

      for (let ordinal = 0; ordinal < rel.endpoints.length; ordinal += 1) {
        const ep = rel.endpoints[ordinal];
        let endpointRole = 'MEMBER';
        if (rel.typeCode === 'S' || rel.typeCode === 'A') endpointRole = ordinal === 0 ? 'SOURCE' : 'TARGET';
        if (ep.kind === 'RELATION') {
          const child = pending.get(ep.ref);
          if (!child) throw new Error(`teaching 嵌套端点引用不存在：${ep.ref}`);
          const childId = await insertRelation(child, stack);
          await teachingRepo.insertRelationEndpoint(tx, {
            relationId,
            resultSetId,
            ordinal,
            endpointRole,
            endpointType: 'RELATION',
            childRelationId: childId,
          });
        } else {
          const propId = propIdByCode.get(ep.ref);
          if (!propId) throw new Error(`teaching 关系端点引用不存在：${ep.ref}`);
          await teachingRepo.insertRelationEndpoint(tx, {
            relationId,
            resultSetId,
            ordinal,
            endpointRole,
            endpointType: 'PROPOSITION',
            propositionId: propId,
          });
        }
      }
      stack.delete(rel.relCode);
      return relationId;
    };

    for (const rel of relations) await insertRelation(rel, new Set());

    return { propIdByCode, relIdByCode };
  }

  /**
   * 把机器差异条目映射为 `teaching_diff_items` 行（对象 id 按 code → id 映射；知识点按 KPs 目录定位）。
   * 约束：MISSING 须 standard 非空 / EXTRA 须 student 非空 / 其余须两侧均非空（`chk_tdi_objects`）。
   */
  function toDiffItemRows(items, options) {
    const { standardPropIdByCode, standardRelIdByCode, studentPropIdByCode, studentRelIdByCode, kpIdByElementCode } =
      options;
    const rows = [];
    for (const item of items) {
      const isRelation = item.objectKind === 'RELATION';
      const standardId = isRelation
        ? standardRelIdByCode.get(item.standardCode)
        : standardPropIdByCode.get(item.standardCode);
      const studentId = isRelation
        ? studentRelIdByCode.get(item.studentCode)
        : studentPropIdByCode.get(item.studentCode);
      let normalizedStandard = standardId === undefined ? null : standardId;
      let normalizedStudent = studentId === undefined ? null : studentId;

      if (item.diffType === 'MISSING') normalizedStudent = null;
      if (item.diffType === 'EXTRA') normalizedStandard = null;
      // 对象 id 无法配对时（如 EXTRA 未落到标准侧）按约束降级为 MISSING/EXTRA 之外的合法组合无法满足，
      // 故此类条目跳过落库但保留在 machineStats 中（机器差异只列不判，不阻断提交）。
      if (item.diffType === 'MISSING' && normalizedStandard === null) continue;
      if (item.diffType === 'EXTRA' && normalizedStudent === null) continue;
      if (item.diffType !== 'MISSING' && item.diffType !== 'EXTRA' && (normalizedStandard === null || normalizedStudent === null)) {
        continue;
      }
      const kpId = item.knowledgePoint ? kpIdByElementCode.get(item.knowledgePoint) || null : null;
      rows.push({
        diffType: item.diffType,
        objectKind: item.objectKind,
        standardObjectId: normalizedStandard,
        studentObjectId: normalizedStudent,
        knowledgePointId: kpId,
        suggestion: item.suggestion ? String(item.suggestion).slice(0, 255) : null,
        knowledgePoint: item.knowledgePoint || null,
        pattern: item.pattern || null,
      });
    }
    return rows;
  }

  /* ======================================================================== */
  /* 0. 教学班级列表（只读镜像，供前端取得 classId）                              */
  /* ======================================================================== */

  async function listClasses(operator) {
    const op = normalizeOperator(operator);
    const action = 'teaching.class.list';
    const user = await teachingRepo.findTeachingUser(pool, op.userId);
    if (!user) return failWith(op, { action, entityType: 'teaching_practice', entityId: null }, 401, 'AUTH_REQUIRED', null);
    if (user.status !== 1) {
      return failWith(op, { action, entityType: 'teaching_practice', entityId: null }, 401, 'ACCOUNT_DISABLED', null);
    }
    const items = await teachingRepo.listClassesForUser(pool, op.userId);
    return ok({ items, total: items.length }, op.traceId);
  }

  /* ======================================================================== */
  /* 1. 练习列表                                                               */
  /* ======================================================================== */

  async function listPractices(operator, query = {}) {
    const op = normalizeOperator(operator);
    const action = 'teaching.practice.list';
    const meta = { action, entityType: 'teaching_practice', entityId: null };
    const user = await teachingRepo.findTeachingUser(pool, op.userId);
    if (!user) return failWith(op, meta, 401, 'AUTH_REQUIRED', null);
    if (user.status !== 1) return failWith(op, meta, 401, 'ACCOUNT_DISABLED', null);

    const status = query && typeof query.status === 'string' && query.status !== '' ? query.status : null;
    if (status && !EXERCISE_STATUSES.includes(status)) {
      return invalidWith(op, meta, [
        { bizCode: 'VALIDATION_ACTION_NOT_ALLOWED', field: 'status', detail: `不支持的练习状态：${status}` },
      ]);
    }

    if (user.teachingRole === 'teacher') {
      const classIds = await teachingRepo.listClassIdsForUser(pool, op.userId, 'teacher');
      const items = await teachingRepo.listExercises(pool, { classIds, status, publishedOnly: false });
      return ok(
        { items: items.map((p) => ({ ...p, entryEnabled: p.status === 'PUBLISHED' })), total: items.length },
        op.traceId,
      );
    }
    if (user.teachingRole === 'student') {
      const classIds = await teachingRepo.listClassIdsForUser(pool, op.userId, 'student');
      const items = await teachingRepo.listExercises(pool, {
        classIds,
        status: status === 'PUBLISHED' ? 'PUBLISHED' : null,
        publishedOnly: true,
        studentId: op.userId,
      });
      return ok(
        { items: items.map((p) => ({ ...p, entryEnabled: p.status === 'PUBLISHED' })), total: items.length },
        op.traceId,
      );
    }
    return failWith(op, meta, 403, 'FORBIDDEN_NOT_MEMBER', { reason: 'NOT_TEACHING_ROLE' });
  }

  /* ======================================================================== */
  /* 2. 新建练习草稿（UC-16 步骤 1～6）                                         */
  /* ======================================================================== */

  /** 归一化并校验题目输入（`items[]` 或单题简写 `sourceText`）。 */
  function normalizeItemInputs(body, meta, op) {
    const rawItems = Array.isArray(body.items)
      ? body.items
      : typeof body.sourceText === 'string' && body.sourceText !== ''
        ? [{ sourceText: body.sourceText }]
        : [];
    if (rawItems.length === 0) {
      return {
        issues: [{ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'items', detail: '至少需要 1 道题（含临时副本原文 sourceText）' }],
      };
    }
    if (rawItems.length > 20) {
      return {
        issues: [{ bizCode: 'VALIDATION_OUT_OF_RANGE', field: 'items', detail: '单次组卷题目数上限 20' }],
      };
    }
    const issues = [];
    const normalized = [];
    rawItems.forEach((raw, index) => {
      const prefix = `items[${index}]`;
      const item = isPlainObject(raw) ? raw : {};
      const copyText = typeof item.sourceText === 'string' ? item.sourceText : typeof item.copyText === 'string' ? item.copyText : '';
      if (copyText === '') {
        issues.push({ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: `${prefix}.sourceText`, detail: '缺少临时副本原文' });
        return;
      }
      const textLengthUtf16 = charLengthUtf16(copyText);
      const itemType = item.itemType === undefined || item.itemType === null ? 'FULL' : String(item.itemType);
      if (!ITEM_TYPES.includes(itemType)) {
        issues.push({ bizCode: 'VALIDATION_ACTION_NOT_ALLOWED', field: `${prefix}.itemType`, detail: `题型须为 ${ITEM_TYPES.join(' / ')}` });
      }
      const difficulty = item.difficulty === undefined || item.difficulty === null ? null : String(item.difficulty);
      if (difficulty !== null && !DIFFICULTIES.includes(difficulty)) {
        issues.push({ bizCode: 'VALIDATION_ACTION_NOT_ALLOWED', field: `${prefix}.difficulty`, detail: `难度须为 ${DIFFICULTIES.join(' / ')}` });
      }
      let rangeStart = toIntOrNull(item.rangeStart);
      let rangeEnd = toIntOrNull(item.rangeEnd);
      if ((rangeStart === null) !== (rangeEnd === null)) {
        issues.push({ bizCode: 'VALIDATION_OUT_OF_RANGE', field: `${prefix}.rangeEnd`, detail: '目标区间起止须同时提供' });
      } else if (rangeStart !== null) {
        if (rangeStart < 0 || rangeEnd <= rangeStart || rangeEnd > textLengthUtf16) {
          issues.push({
            bizCode: 'VALIDATION_OUT_OF_RANGE',
            field: `${prefix}.rangeEnd`,
            detail: `目标区间须满足 0 <= rangeStart < rangeEnd <= ${textLengthUtf16}`,
          });
          rangeStart = null;
          rangeEnd = null;
        }
      }
      let score = null;
      if (item.score !== undefined && item.score !== null) {
        const n = Number(item.score);
        if (!Number.isFinite(n) || n < 0) {
          issues.push({ bizCode: 'VALIDATION_OUT_OF_RANGE', field: `${prefix}.score`, detail: '题分须 >= 0' });
        } else {
          score = Math.round(n * 100) / 100;
        }
      }
      let suggestedSeconds = null;
      if (item.suggestedSeconds !== undefined && item.suggestedSeconds !== null) {
        const n = Number(item.suggestedSeconds);
        if (!Number.isInteger(n) || n < 1) {
          issues.push({ bizCode: 'VALIDATION_OUT_OF_RANGE', field: `${prefix}.suggestedSeconds`, detail: '建议用时须为 >= 1 的整数（秒）' });
        } else {
          suggestedSeconds = n;
        }
      }
      normalized.push({
        seqNo: index + 1,
        itemType,
        sourceDocumentId: toIntOrNull(item.sourceDocumentId),
        copyText,
        textLengthUtf16,
        rangeStart,
        rangeEnd,
        difficulty,
        score,
        suggestedSeconds,
        knowledgePointIds: Array.isArray(item.knowledgePointIds)
          ? item.knowledgePointIds.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0)
          : [],
        knowledgePointCodes: Array.isArray(item.knowledgePointCodes)
          ? item.knowledgePointCodes.filter((v) => typeof v === 'string' && v !== '')
          : [],
      });
    });
    if (issues.length > 0) return { issues };
    void meta;
    void op;
    return { items: normalized };
  }

  async function createPractice(operator, cmd = {}) {
    const op = normalizeOperator(operator);
    const action = 'teaching.practice.create';
    const roleCheck = await requireTeachingRole(op, 'teacher', action);
    if (roleCheck.failure) return roleCheck.failure;
    const meta = { action, entityType: 'teaching_practice', entityId: null };

    const body = isPlainObject(cmd) ? cmd : {};
    const missing = [];
    if (typeof body.title !== 'string' || body.title.trim() === '') missing.push('title');
    // 班级归属必填：`classId` 与 `externalClassId` 二选一（与 resolveClass 的取值口径一致，
    // 空串/缺失均视为未给出）；两者都缺 → 422 VALIDATION_REQUIRED_FIELD_MISSING（不落到 404）。
    const hasClassId = body.classId !== undefined && body.classId !== null && body.classId !== '';
    const hasExternalClassId =
      body.externalClassId !== undefined && body.externalClassId !== null && body.externalClassId !== '';
    if (!hasClassId && !hasExternalClassId) missing.push('classId');
    if (missing.length > 0) {
      return invalidWith(
        op,
        meta,
        missing.map((field) => ({ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field, detail: `缺少必填字段 ${field}` })),
      );
    }

    const itemResult = normalizeItemInputs(body, meta, op);
    if (itemResult.issues) return invalidWith(op, meta, itemResult.issues);
    const items = itemResult.items;

    const resolvedClass = await resolveClass(op, action, body);
    if (resolvedClass.failure) return resolvedClass.failure;
    const klass = resolvedClass.klass;

    const classFailure = await assertClassRole(op, klass.classId, 'teacher', action, null);
    if (classFailure) return classFailure;

    let deadlineAt = null;
    if (body.deadlineAt !== undefined && body.deadlineAt !== null && body.deadlineAt !== '') {
      const parsed = new Date(body.deadlineAt);
      if (Number.isNaN(parsed.getTime())) {
        return invalidWith(op, meta, [
          { bizCode: 'VALIDATION_OUT_OF_RANGE', field: 'deadlineAt', detail: '截止时间格式非法（需 ISO 8601）' },
        ]);
      }
      if (parsed.getTime() <= Date.now()) {
        return invalidWith(op, meta, [
          { bizCode: 'VALIDATION_OUT_OF_RANGE', field: 'deadlineAt', detail: '截止时间不得早于当前时间' },
        ]);
      }
      deadlineAt = parsed;
    }

    const attemptLimit =
      body.maxAttempts === undefined || body.maxAttempts === null ? 1 : Number(body.maxAttempts);
    if (!Number.isInteger(attemptLimit) || attemptLimit < 1 || attemptLimit > MAX_ATTEMPTS_LIMIT) {
      return invalidWith(op, meta, [
        { bizCode: 'VALIDATION_OUT_OF_RANGE', field: 'maxAttempts', detail: `可重做次数须为 1–${MAX_ATTEMPTS_LIMIT} 的整数` },
      ]);
    }

    let passScore = null;
    if (body.passScore !== undefined && body.passScore !== null) {
      const n = Number(body.passScore);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        return invalidWith(op, meta, [
          { bizCode: 'VALIDATION_OUT_OF_RANGE', field: 'passScore', detail: '及格分须为 0–100 的数值' },
        ]);
      }
      passScore = Math.round(n * 100) / 100;
    }

    const answerPolicy =
      body.answerPolicy === undefined || body.answerPolicy === null ? 'AFTER_DEADLINE' : String(body.answerPolicy);
    if (!ANSWER_POLICIES.includes(answerPolicy)) {
      return invalidWith(op, meta, [
        { bizCode: 'VALIDATION_ACTION_NOT_ALLOWED', field: 'answerPolicy', detail: `答案公开策略须为 ${ANSWER_POLICIES.join(' / ')}` },
      ]);
    }

    const statsConfig = normalizeStatsConfig(body.statsConfig);
    const resolvedGuideline = await resolveGuideline(op, meta, body.guidelineVersionId);
    if (resolvedGuideline.failure) return resolvedGuideline.failure;
    const { guideline, guidelineVersionId } = resolvedGuideline;
    if (!guideline || guideline.status !== 'PUBLISHED') {
      return failWith(op, meta, 409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
        reason: 'GUIDELINE_VERSION_NOT_PUBLISHED',
        guidelineVersionId,
        status: guideline ? guideline.status : null,
      });
    }

    // 知识点目录（校验 knowledgePointIds / knowledgePointCodes）
    const knowledgePoints = await teachingRepo.listKnowledgePoints(pool);
    const kpIdByCode = new Map();
    const kpIds = new Set();
    for (const kp of knowledgePoints) {
      kpIdByCode.set(kp.kpCode, kp.id);
      kpIds.add(kp.id);
    }
    const kpIssues = [];
    for (const item of items) {
      for (const id of item.knowledgePointIds) {
        if (!kpIds.has(id)) {
          kpIssues.push({
            bizCode: 'VALIDATION_TARGET_UNKNOWN',
            field: `items[${item.seqNo - 1}].knowledgePointIds`,
            detail: `知识点 ${id} 不存在`,
          });
        }
      }
      for (const code of item.knowledgePointCodes) {
        if (!kpIdByCode.has(code)) {
          kpIssues.push({
            bizCode: 'VALIDATION_TARGET_UNKNOWN',
            field: `items[${item.seqNo - 1}].knowledgePointCodes`,
            detail: `知识点代码 ${code} 不存在`,
          });
        }
      }
    }
    if (kpIssues.length > 0) return invalidWith(op, meta, kpIssues);

    const title = body.title.trim().slice(0, TITLE_MAX_LENGTH);
    const description = typeof body.description === 'string' ? body.description : null;
    const created = await txKernel.withTransaction(async (tx) => {
      const exerciseId = await teachingRepo.insertExercise(tx, {
        classId: klass.classId,
        title,
        description,
        guidelineVersionId,
        standardSource: 'TEACHER_NEW',
        status: 'DRAFT',
        answerPolicy,
        deadlineAt,
        attemptLimit,
        allowLateSubmit: body.allowLateSubmit === true,
        passScore,
        statsConfig,
        createdBy: op.userId,
      });
      for (const item of items) {
        const itemId = await teachingRepo.insertItem(tx, { exerciseId, ...item });
        const kpIdsForItem = new Set(item.knowledgePointIds);
        for (const code of item.knowledgePointCodes) kpIdsForItem.add(kpIdByCode.get(code));
        for (const knowledgePointId of kpIdsForItem) {
          await teachingRepo.insertItemKnowledgePoint(tx, { itemId, knowledgePointId });
        }
      }
      await auditService.record(
        tx,
        auditEvent(op, {
          action,
          entityType: 'teaching_practice',
          entityId: exerciseId,
          after: {
            classId: klass.classId,
            title,
            guidelineVersionId,
            status: 'DRAFT',
            itemCount: items.length,
          },
        }),
      );
      const exercise = await teachingRepo.findExerciseById(tx, exerciseId);
      const savedItems = await teachingRepo.listItems(tx, exerciseId);
      return buildDetail(exercise, savedItems, [], { teacherView: true });
    });

    return ok(created, op.traceId);
  }

  /* ======================================================================== */
  /* 3. 练习详情                                                               */
  /* ======================================================================== */

  async function getPractice(practiceId, operator) {
    const op = normalizeOperator(operator);
    const action = 'teaching.practice.view';
    const meta = { action, entityType: 'teaching_practice', entityId: practiceId };
    const user = await teachingRepo.findTeachingUser(pool, op.userId);
    if (!user) return fail(401, 'AUTH_REQUIRED', '', null, op.traceId);
    if (user.status !== 1) return fail(401, 'ACCOUNT_DISABLED', '', null, op.traceId);

    const loaded = await loadExercise(practiceId, op, action);
    if (loaded.failure) return loaded.failure;
    const exercise = loaded.exercise;

    const isTeacher =
      user.teachingRole === 'teacher' &&
      (await teachingRepo.isClassMember(pool, exercise.classId, op.userId, 'teacher'));
    const isStudent =
      user.teachingRole === 'student' &&
      (await teachingRepo.isClassMember(pool, exercise.classId, op.userId, 'student'));
    if (!isTeacher && !isStudent) {
      return failWith(op, meta, 403, 'FORBIDDEN_NOT_MEMBER', { reason: 'NOT_IN_CLASS', classId: exercise.classId });
    }

    const items = await teachingRepo.listItems(pool, practiceId);
    const standardResultSets = await teachingRepo.listStandardAnswers(pool, practiceId);
    const withContent = [];
    for (const rs of standardResultSets) {
      const content = await teachingRepo.loadResultSetContent(pool, rs.id);
      withContent.push({ ...rs, content });
    }

    let mySubmissions = [];
    let answerVisible = isTeacher;
    if (isStudent) {
      const comparisons = await teachingRepo.listComparisons(pool, practiceId, { studentId: op.userId });
      const reviews = await teachingRepo.listReviews(pool, { exerciseId: practiceId });
      const latestReviewByComparison = new Map();
      for (const review of reviews) latestReviewByComparison.set(review.comparisonId, review);
      mySubmissions = [];
      for (const comparison of comparisons) {
        const resultSet = await teachingRepo.findResultSetById(pool, comparison.studentResultSetId);
        if (!resultSet) continue;
        const content = await teachingRepo.loadResultSetContent(pool, resultSet.id);
        const diffItems = await teachingRepo.listDiffItems(pool, comparison.id);
        // 学生本人详情与 `GET …/submissions` 侧回显一致：以最新复评为准并按学生视图去 `reviewerId`
        const review = latestReviewByComparison.get(comparison.id) || null;
        mySubmissions.push(
          buildSubmissionDto(resultSet, comparison, contentToDto(content), diffItems, toStudentReviewView(review)),
        );
      }
      const hasSubmission = mySubmissions.length > 0;
      if (exercise.answerPolicy === 'AFTER_SUBMIT') answerVisible = hasSubmission;
      else if (exercise.answerPolicy === 'AFTER_DEADLINE') {
        answerVisible = hasSubmission || (Boolean(exercise.deadlineAt) && Date.now() > new Date(exercise.deadlineAt).getTime());
      } else answerVisible = false;
    }

    const detail = buildDetail(exercise, items, withContent, {
      teacherView: isTeacher || answerVisible,
      mySubmissions,
      allowCopyText: true,
    });
    if (!isTeacher && !answerVisible) detail.standardAnswers = [];

    return ok(
      {
        ...detail,
        viewerRole: isTeacher ? 'teacher' : 'student',
        mySubmissions: isStudent ? mySubmissions : undefined,
      },
      op.traceId,
    );
  }

  /* ======================================================================== */
  /* 4. 标准答案版本（教师确认后版本化，BR-69/BR-70）                            */
  /* ======================================================================== */

  async function createAnswerVersion(practiceId, operator, cmd = {}) {
    const op = normalizeOperator(operator);
    const action = 'teaching.answer-version.create';
    const roleCheck = await requireTeachingRole(op, 'teacher', action);
    if (roleCheck.failure) return roleCheck.failure;
    const meta = { action, entityType: 'teaching_practice', entityId: practiceId };

    const loaded = await loadExercise(practiceId, op, action);
    if (loaded.failure) return loaded.failure;
    const exercise = loaded.exercise;

    const classFailure = await assertClassRole(op, exercise.classId, 'teacher', action, practiceId);
    if (classFailure) return classFailure;

    if (exercise.status === 'ARCHIVED') {
      return failWith(op, meta, 409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
        reason: 'PRACTICE_ARCHIVED',
        status: exercise.status,
      });
    }
    if (exercise.status === 'PUBLISHED') {
      return failWith(op, meta, 409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
        reason: 'PRACTICE_PUBLISHED_FROZEN',
        hint: '发布后改题须先下架（unpublish）再生成新标准答案版本',
        status: exercise.status,
      });
    }

    const body = isPlainObject(cmd) ? cmd : {};
    const source = String(body.source || 'TEACHER_NEW');
    if (!ANSWER_SOURCES.includes(source)) {
      return invalidWith(op, meta, [
        { bizCode: 'VALIDATION_ACTION_NOT_ALLOWED', field: 'source', detail: `不支持的标准答案来源：${source}` },
      ]);
    }

    const guideline = await loadGuideline(exercise.guidelineVersionId);
    if (!guideline) {
      return invalidWith(op, meta, [
        { bizCode: 'VALIDATION_TARGET_UNKNOWN', field: 'guidelineVersionId', detail: '练习绑定的指南版本不存在' },
      ]);
    }

    const items = await teachingRepo.listItems(pool, practiceId);
    if (items.length === 0) {
      return invalidWith(op, meta, [
        { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'items', detail: '练习缺少题目，无法生成标准答案版本' },
      ]);
    }
    const itemById = new Map();
    for (const item of items) itemById.set(item.id, item);

    const inputByItemId = new Map();
    if (Array.isArray(body.items)) {
      for (const entry of body.items) {
        if (isPlainObject(entry) && entry.itemId !== undefined) inputByItemId.set(Number(entry.itemId), entry);
      }
    }
    if (inputByItemId.size === 0 && items.length === 1 && (body.propositions || body.relations || body.declareNoRelation)) {
      inputByItemId.set(items[0].id, body);
    }

    let reusedFromTaskDocumentId = null;
    const sourceRef = {};

    if (source === 'REUSED_RESULT') {
      if (items.length !== 1) {
        return invalidWith(op, meta, [
          {
            bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
            field: 'source',
            detail: '复用已裁定结果（REUSED_RESULT）仅支持单题练习',
          },
        ]);
      }
      const uniqueRelationSetId = toIntOrNull(body.uniqueRelationSetId);
      if (!uniqueRelationSetId) {
        return invalidWith(op, meta, [
          {
            bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
            field: 'uniqueRelationSetId',
            detail: '复用已裁定结果必须提供唯一关系集 id（定版结果 DTO 的 uniqueRelationSet.id）',
          },
        ]);
      }
      if (!annotationQueryPort || typeof annotationQueryPort.getFinalGraph !== 'function') {
        throw new Error('teaching 复用标准答案需要 annotationQueryPort.getFinalGraph');
      }
      const graph = await annotationQueryPort.getFinalGraph(pool, uniqueRelationSetId);
      if (!graph || !graph.uniqueRelationSet) {
        return invalidWith(op, meta, [
          {
            bizCode: 'VALIDATION_TARGET_UNKNOWN',
            field: 'uniqueRelationSetId',
            detail: `唯一关系集 ${uniqueRelationSetId} 不存在`,
          },
        ]);
      }
      if (graph.uniqueRelationSet.status !== 'FORMED') {
        return invalidWith(op, meta, [
          {
            bizCode: 'VALIDATION_TARGET_UNKNOWN',
            field: 'uniqueRelationSetId',
            detail: '复用范围仅限已裁定/已导出的形成结果集',
            reason: 'RESULT_NOT_ADJUDICATED',
          },
        ]);
      }
      reusedFromTaskDocumentId = toIntOrNull(graph.uniqueRelationSet.taskDocumentId);
      if (reusedFromTaskDocumentId === null) {
        return invalidWith(op, meta, [
          {
            bizCode: 'VALIDATION_TARGET_UNKNOWN',
            field: 'uniqueRelationSetId',
            detail: '唯一关系集缺少来源文书，无法标记复用来源',
          },
        ]);
      }
      sourceRef.uniqueRelationSetId = uniqueRelationSetId;
      sourceRef.uniquePropositionSetId = graph.uniqueRelationSet.uniquePropositionSetId;
      sourceRef.taskDocumentId = reusedFromTaskDocumentId;

      const propById = new Map();
      for (const prop of Array.isArray(graph.propositions) ? graph.propositions : []) {
        if (prop && prop.id !== undefined) propById.set(Number(prop.id), prop);
      }
      const relCodeById = new Map();
      for (const rel of Array.isArray(graph.relations) ? graph.relations : []) {
        if (rel && rel.id !== undefined) relCodeById.set(Number(rel.id), rel.relCode || `r${rel.id}`);
      }
      const unresolved = [];
      const propositions = (Array.isArray(graph.propositions) ? graph.propositions : []).map((prop) => ({
        propCode: prop.propCode,
        start: prop.start,
        end: prop.end,
        text: prop.text,
        primaryTypeId: prop.primaryTypeId,
        secondaryTypeId: prop.secondaryTypeId,
      }));
      const relations = (Array.isArray(graph.relations) ? graph.relations : []).map((rel) => {
        const endpoints = (Array.isArray(rel.endpoints) ? rel.endpoints : []).map((ep) => {
          if (ep.childUniqueRelationId !== null && ep.childUniqueRelationId !== undefined) {
            const ref = relCodeById.get(Number(ep.childUniqueRelationId));
            if (ref === undefined) unresolved.push({ relCode: rel.relCode, childUniqueRelationId: ep.childUniqueRelationId });
            return { kind: 'RELATION', ref: ref === undefined ? '' : ref };
          }
          const prop = propById.get(Number(ep.uniquePropositionId));
          if (!prop) unresolved.push({ relCode: rel.relCode, uniquePropositionId: ep.uniquePropositionId });
          return { kind: 'PROPOSITION', ref: prop ? prop.propCode : '' };
        });
        return { relCode: rel.relCode, typeCode: rel.typeCode, endpoints };
      });
      if (unresolved.length > 0) {
        return invalidWith(
          op,
          meta,
          unresolved.map((entry) => ({
            bizCode: 'VALIDATION_ENDPOINT_INVALID',
            field: 'uniqueRelationSetId',
            detail: `复用关系的端点无法解析：${JSON.stringify(entry)}`,
          })),
        );
      }
      inputByItemId.set(items[0].id, {
        itemId: items[0].id,
        propositions,
        relations,
        declareNoRelation: graph.uniqueRelationSet.declareNoRelation === true,
        noRelationReason: graph.uniqueRelationSet.noRelationReason || null,
      });
    }

    // 逐题校验与归一
    const prepared = [];
    const issues = [];
    for (const item of items) {
      const entry = inputByItemId.get(item.id);
      if (!entry) {
        issues.push({
          bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
          field: `items[itemId=${item.id}]`,
          detail: `题目 ${item.id} 缺少标准答案作答内容`,
        });
        continue;
      }
      const rawPropositions = Array.isArray(entry.propositions) ? entry.propositions : [];
      const rawRelations = Array.isArray(entry.relations) ? entry.relations : [];
      const declareNoRelation = entry.declareNoRelation === true;
      const noRelationReason = typeof entry.noRelationReason === 'string' ? entry.noRelationReason.trim() : null;

      if (rawPropositions.length === 0) {
        issues.push({
          bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
          field: `items[itemId=${item.id}].propositions`,
          detail: '每道题的标准答案至少包含 1 条命题',
        });
        continue;
      }

      const propCheck = validatePropositions({
        propositions: rawPropositions,
        copyText: item.copyText,
        textLengthUtf16: item.textLengthUtf16,
        guideline,
      });
      if (!propCheck.ok) {
        issues.push(...propCheck.issues);
        continue;
      }

      let relations = [];
      if (rawRelations.length > 0) {
        const relCheck = validateRelations({ relations: rawRelations, propositions: propCheck.normalized, guideline });
        if (!relCheck.ok) {
          issues.push(...relCheck.issues);
          continue;
        }
        relations = normalizeRelationInputs(rawRelations);
      } else if (!declareNoRelation) {
        issues.push({
          bizCode: 'VALIDATION_EMPTY_RELATION_NOT_DECLARED',
          field: `items[itemId=${item.id}].declareNoRelation`,
          detail: '无关系时须显式声明 declareNoRelation=true 并给出理由（≥10 字）',
        });
        continue;
      } else if (!noRelationReason || noRelationReason.length < MIN_REASON_LENGTH) {
        issues.push({
          bizCode: 'VALIDATION_REASON_TOO_SHORT',
          field: `items[itemId=${item.id}].noRelationReason`,
          minLength: MIN_REASON_LENGTH,
          actualLength: noRelationReason ? noRelationReason.length : 0,
          detail: `空关系理由至少 ${MIN_REASON_LENGTH} 字`,
        });
        continue;
      }

      prepared.push({ item, propositions: propCheck.normalized, relations });
    }
    if (issues.length > 0) return invalidWith(op, meta, issues);

    const contentSource = source === 'REUSED_RESULT' ? 'REUSED_RESULT' : 'TEACHER';
    const created = await txKernel.withTransaction(async (tx) => {
      const locked = await teachingRepo.lockExercise(tx, practiceId);
      if (!locked) {
        return fail(404, 'NOT_FOUND_TASK', '', { resource: 'TEACHING_PRACTICE', id: practiceId }, op.traceId);
      }
      const result = [];
      for (const entry of prepared) {
        const versionNo = (await teachingRepo.maxStandardVersionNo(tx, entry.item.id)) + 1;
        await teachingRepo.supersedeStandardAnswers(tx, entry.item.id);
        // `chk_trs_locked`：status ∈ (SUBMITTED, LOCKED) 时 submitted_at 必填（标准答案取确认时间）
        const confirmedAt = new Date();
        const resultSetId = await teachingRepo.insertResultSet(tx, {
          classId: exercise.classId,
          exerciseId: practiceId,
          publicationId: null,
          itemId: entry.item.id,
          resultKind: 'STANDARD_ANSWER',
          source,
          studentId: null,
          reusedFromTaskDocumentId: source === 'REUSED_RESULT' ? reusedFromTaskDocumentId : null,
          versionNo,
          attemptNo: null,
          status: 'LOCKED',
          confirmedBy: op.userId,
          confirmedAt,
          submittedAt: confirmedAt,
        });
        await persistResultSetContent(tx, {
          resultSetId,
          propositions: entry.propositions,
          relations: entry.relations,
          guideline,
          source: contentSource,
        });
        result.push({
          itemId: entry.item.id,
          resultSetId,
          versionNo,
          propositionCount: entry.propositions.length,
          relationCount: entry.relations.length,
        });
      }
      await teachingRepo.updateExerciseStandardSource(tx, practiceId, source);
      await auditService.record(
        tx,
        auditEvent(op, {
          action,
          entityType: 'teaching_answer_version',
          entityId: result[0] ? result[0].resultSetId : null,
          after: {
            practiceId,
            source,
            versionNos: result.map((r) => r.versionNo),
            itemCount: result.length,
            sourceRef: Object.keys(sourceRef).length > 0 ? sourceRef : null,
          },
        }),
      );
      return result;
    });

    if (created && created.ok === false) return created;
    const maxVersionNo = created.reduce((max, entry) => Math.max(max, entry.versionNo), 0);
    return ok(
      {
        practiceId: Number(practiceId),
        versionNo: maxVersionNo,
        source,
        sourceRef: Object.keys(sourceRef).length > 0 ? sourceRef : null,
        items: created,
      },
      op.traceId,
    );
  }

  /* ======================================================================== */
  /* 5. 发布 / 下架 / 归档（UC-16 步骤 6、异常 6b/7a/7b）                       */
  /* ======================================================================== */

  async function publishPractice(practiceId, operator, cmd = {}) {
    const op = normalizeOperator(operator);
    const action = 'teaching.practice.publish';
    const roleCheck = await requireTeachingRole(op, 'teacher', action);
    if (roleCheck.failure) return roleCheck.failure;
    const meta = { action, entityType: 'teaching_practice', entityId: practiceId };

    const body = isPlainObject(cmd) ? cmd : {};
    try {
      txKernel.assertIdempotencyKey(body.idempotencyKey);
    } catch (err) {
      const status = err && err.status ? err.status : 422;
      const bizCode = err && err.bizCode ? err.bizCode : 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED';
      const data = err && err.data ? err.data : { field: 'idempotencyKey' };
      return failWith(op, meta, status, bizCode, data);
    }
    const idemKey = body.idempotencyKey;
    const scopeKey = String(practiceId);
    const requestHash = txKernel.requestHash({
      operatorId: op.userId,
      taskId: null,
      documentId: null,
      cmd: { ...body, practiceId },
    });

    const outcome = await txKernel.withTransaction(async (tx) => {
      const locked = await teachingRepo.lockExercise(tx, practiceId);
      if (!locked) {
        return {
          failure: fail(404, 'NOT_FOUND_TASK', '', { resource: 'TEACHING_PRACTICE', id: practiceId }, op.traceId),
        };
      }
      if (!(await teachingRepo.isClassMember(tx, locked.classId, op.userId, 'teacher'))) {
        return {
          failure: fail(403, 'FORBIDDEN_NOT_MEMBER', '', { reason: 'NOT_CLASS_TEACHER', classId: locked.classId }, op.traceId),
        };
      }

      const existingIdem = await idempotencyStore.find(tx, { scope: 'PRACTICE_PUBLISH', scopeKey, idemKey });
      if (existingIdem) {
        if (existingIdem.requestHash !== requestHash) {
          return { failure: fail(409, 'CONFLICT_IDEMPOTENCY_KEY_REUSED', '', null, op.traceId) };
        }
        return { replayed: true, record: existingIdem.resultJson };
      }

      if (locked.status === 'PUBLISHED') {
        return {
          failure: fail(
            409,
            'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
            '',
            { reason: 'ALREADY_PUBLISHED', status: locked.status },
            op.traceId,
          ),
        };
      }
      if (locked.status === 'ARCHIVED') {
        return {
          failure: fail(
            409,
            'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
            '',
            { reason: 'PRACTICE_ARCHIVED', status: locked.status },
            op.traceId,
          ),
        };
      }

      const items = await teachingRepo.listItems(tx, practiceId);
      if (items.length === 0) {
        return {
          failure: fail(409, 'CONFLICT_DRAFT_NOT_FOUND', '', { reason: 'ITEMS_MISSING', practiceId }, op.traceId),
        };
      }
      const standardAnswers = await teachingRepo.listStandardAnswers(tx, practiceId);
      const lockedByItem = new Map();
      for (const rs of standardAnswers) {
        if (rs.status === 'LOCKED' && !lockedByItem.has(rs.itemId)) lockedByItem.set(rs.itemId, rs);
      }
      const missingItems = items.filter((item) => !lockedByItem.has(item.id)).map((item) => item.id);
      if (missingItems.length > 0) {
        return {
          failure: fail(
            409,
            'CONFLICT_DRAFT_NOT_FOUND',
            '',
            { reason: 'ANSWER_VERSION_NOT_CONFIRMED', practiceId, missingItemIds: missingItems },
            op.traceId,
          ),
        };
      }

      // `chk_tex_published`：PUBLISHED 必须具备 deadline_at（且 published_by/at 非空）
      if (!locked.deadlineAt) {
        return {
          failure: fail(
            422,
            'VALIDATION_REQUIRED_FIELD_MISSING',
            '',
            { issues: [{ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'deadlineAt', detail: '发布前须设置截止时间' }] },
            op.traceId,
          ),
        };
      }
      if (new Date(locked.deadlineAt).getTime() <= Date.now()) {
        return {
          failure: fail(
            409,
            'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
            '',
            { reason: 'DEADLINE_PASSED', deadlineAt: locked.deadlineAt },
            op.traceId,
          ),
        };
      }

      // 指南版本须仍为 PUBLISHED（UC-16 异常 7a：被停用则回滚为草稿并阻断）
      const guideline = await loadGuideline(locked.guidelineVersionId);
      if (!guideline || guideline.status !== 'PUBLISHED') {
        await teachingRepo.updateExerciseStatus(tx, practiceId, {
          status: 'DRAFT',
          publishedBy: null,
          publishedAt: null,
        });
        return {
          failure: fail(
            409,
            'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
            '',
            { reason: 'GUIDELINE_VERSION_DISABLED', guidelineVersionId: locked.guidelineVersionId },
            op.traceId,
          ),
        };
      }

      const publishedAt = new Date();
      const snapshotJson = {
        exerciseId: Number(practiceId),
        classId: locked.classId,
        title: locked.title,
        guidelineVersionId: locked.guidelineVersionId,
        guidelineVersionNo: guideline.versionNo || null,
        answerPolicy: locked.answerPolicy,
        deadlineAt: locked.deadlineAt,
        attemptLimit: locked.attemptLimit,
        items: items.map((item) => ({
          itemId: item.id,
          seqNo: item.seqNo,
          itemType: item.itemType,
          rangeStart: item.rangeStart,
          rangeEnd: item.rangeEnd,
          textLengthUtf16: item.textLengthUtf16,
          copyTextHash: sha256Hex(item.copyText),
          standardAnswerResultSetId: lockedByItem.get(item.id).id,
          standardAnswerVersionNo: lockedByItem.get(item.id).versionNo,
        })),
        publishedAt: publishedAt.toISOString(),
      };
      const snapshotHash = sha256Hex(JSON.stringify(snapshotJson));
      await teachingRepo.upsertPublication(tx, {
        exerciseId: practiceId,
        classId: locked.classId,
        publishedBy: op.userId,
        publishedAt,
        deadlineAt: toDateOrNull(locked.deadlineAt),
        snapshotJson,
        snapshotHash,
      });
      await teachingRepo.updateExerciseStatus(tx, practiceId, {
        status: 'PUBLISHED',
        publishedBy: op.userId,
        publishedAt,
      });
      await auditService.record(
        tx,
        auditEvent(op, {
          action,
          entityType: 'teaching_practice',
          entityId: practiceId,
          before: { status: locked.status },
          after: { status: 'PUBLISHED', publishedAt: publishedAt.toISOString(), snapshotHash },
        }),
      );
      const saved = await teachingRepo.findExerciseById(tx, practiceId);
      const dto = {
        ...saved,
        entryEnabled: true,
        replayed: false,
        snapshotHash,
        publicationId: await (async () => {
          const pub = await teachingRepo.findPublication(tx, practiceId, locked.classId);
          return pub ? pub.id : null;
        })(),
      };
      await idempotencyStore.save(tx, { scope: 'PRACTICE_PUBLISH', scopeKey, idemKey, requestHash, resultJson: dto });
      return { replayed: false, dto };
    });

    if (outcome && outcome.failure) {
      return failWith(op, meta, outcome.failure.httpStatus, outcome.failure.bizCode, outcome.failure.data);
    }
    if (outcome.replayed) return ok({ ...outcome.record, replayed: true }, op.traceId);
    return ok(outcome.dto, op.traceId);
  }

  /** 下架（PUBLISHED → UNPUBLISHED；学生端入口置灰，历史作答只读保留）。 */
  async function unpublishPractice(practiceId, operator) {
    return changePracticeStatus(practiceId, operator, {
      action: 'teaching.practice.unpublish',
      from: ['PUBLISHED'],
      to: 'UNPUBLISHED',
      reason: 'NOT_PUBLISHED',
    });
  }

  /** 归档（DRAFT/UNPUBLISHED → ARCHIVED；归档后全部写操作阻断）。 */
  async function archivePractice(practiceId, operator) {
    return changePracticeStatus(practiceId, operator, {
      action: 'teaching.practice.archive',
      from: ['DRAFT', 'UNPUBLISHED'],
      to: 'ARCHIVED',
      reason: 'MUST_UNPUBLISH_FIRST',
    });
  }

  async function changePracticeStatus(practiceId, operator, spec) {
    const op = normalizeOperator(operator);
    const action = spec.action;
    const roleCheck = await requireTeachingRole(op, 'teacher', action);
    if (roleCheck.failure) return roleCheck.failure;
    const meta = { action, entityType: 'teaching_practice', entityId: practiceId };

    const loaded = await loadExercise(practiceId, op, action);
    if (loaded.failure) return loaded.failure;
    const exercise = loaded.exercise;

    const classFailure = await assertClassRole(op, exercise.classId, 'teacher', action, practiceId);
    if (classFailure) return classFailure;

    if (!spec.from.includes(exercise.status)) {
      return failWith(op, meta, 409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
        reason: spec.reason,
        status: exercise.status,
        allowedFrom: spec.from,
      });
    }

    const saved = await txKernel.withTransaction(async (tx) => {
      await teachingRepo.updateExerciseStatus(tx, practiceId, {
        status: spec.to,
        publishedBy: spec.to === 'UNPUBLISHED' || spec.to === 'ARCHIVED' ? exercise.publishedBy : null,
        publishedAt: spec.to === 'UNPUBLISHED' || spec.to === 'ARCHIVED' ? toDateOrNull(exercise.publishedAt) : null,
      });
      await auditService.record(
        tx,
        auditEvent(op, {
          action,
          entityType: 'teaching_practice',
          entityId: practiceId,
          before: { status: exercise.status },
          after: { status: spec.to },
        }),
      );
      return teachingRepo.findExerciseById(tx, practiceId);
    });

    return ok({ ...saved, entryEnabled: saved.status === 'PUBLISHED' }, op.traceId);
  }

  /* ======================================================================== */
  /* 6. 学生作答提交（UC-17）                                                  */
  /* ======================================================================== */

  /**
   * 差异项 DTO：以 `teaching_diff_items` 落库行为准，并按「diffType + objectKind + suggestion」
   * 回填比对 `machine_stats_json` 中的 `pattern` / `knowledgePoint` / `detail` / 对象编号。
   */
  function buildDiffItemDtos(comparison, diffItems) {
    const statsItems =
      comparison && comparison.machineStats && Array.isArray(comparison.machineStats.items)
        ? comparison.machineStats.items
        : [];
    const used = new Set();
    return (Array.isArray(diffItems) ? diffItems : []).map((row) => {
      let matchIndex = -1;
      for (let i = 0; i < statsItems.length; i += 1) {
        if (used.has(i)) continue;
        const stat = statsItems[i];
        if (stat.diffType !== row.diffType || stat.objectKind !== row.objectKind) continue;
        if ((stat.suggestion || null) !== (row.suggestion || null)) continue;
        matchIndex = i;
        break;
      }
      if (matchIndex >= 0) used.add(matchIndex);
      const stat = matchIndex >= 0 ? statsItems[matchIndex] : {};
      return {
        ...row,
        knowledgePoint: stat.knowledgePoint === undefined ? null : stat.knowledgePoint,
        pattern: stat.pattern === undefined ? null : stat.pattern,
        detail: stat.detail === undefined ? null : stat.detail,
        standardCode: stat.standardCode === undefined ? null : stat.standardCode,
        studentCode: stat.studentCode === undefined ? null : stat.studentCode,
      };
    });
  }

  /** 组装「学生作答」DTO（`id` = comparisonId；`submissionId` 同值）。 */
  function buildSubmissionDto(resultSet, comparison, content, diffItems, review) {
    const diffItemDtos = buildDiffItemDtos(comparison, diffItems);
    return {
      id: comparison ? comparison.id : null,
      comparisonId: comparison ? comparison.id : null,
      resultSetId: resultSet.id,
      practiceId: resultSet.exerciseId,
      classId: resultSet.classId,
      itemId: resultSet.itemId,
      studentId: resultSet.studentId,
      attemptNo: resultSet.attemptNo,
      status: resultSet.status,
      resultKind: resultSet.resultKind,
      propositions: content.propositions,
      relations: content.relations,
      machineDiff: comparison
        ? {
            blocking: false,
            judged: false,
            summary: comparison.machineStats ? comparison.machineStats.summary || null : null,
            items: diffItemDtos,
            knowledgePoints: comparison.machineStats ? comparison.machineStats.knowledgePoints || [] : [],
            alignment: comparison.machineStats ? comparison.machineStats.alignment || null : null,
          }
        : null,
      granularity: comparison ? comparison.granularityHint : null,
      reviewStatus: comparison ? comparison.reviewStatus : null,
      teacherScore: comparison ? comparison.teacherScore : null,
      teacherGrade: comparison ? comparison.teacherGrade : null,
      teacherComment: comparison ? comparison.teacherComment : null,
      reviewedAt: comparison ? comparison.reviewedAt : null,
      latestReview: review || null,
      submittedAt: resultSet.submittedAt,
    };
  }

  async function submitPractice(practiceId, operator, cmd = {}) {
    const op = normalizeOperator(operator);
    const action = 'teaching.submission.submit';
    const roleCheck = await requireTeachingRole(op, 'student', action);
    if (roleCheck.failure) return roleCheck.failure;
    const meta = { action, entityType: 'teaching_practice', entityId: practiceId };

    const loaded = await loadExercise(practiceId, op, action);
    if (loaded.failure) return loaded.failure;
    const exercise = loaded.exercise;

    const classFailure = await assertClassRole(op, exercise.classId, 'student', action, practiceId);
    if (classFailure) return classFailure;

    if (exercise.status !== 'PUBLISHED') {
      return failWith(op, meta, 409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
        reason: 'PRACTICE_NOT_PUBLISHED',
        status: exercise.status,
      });
    }

    const late = Boolean(exercise.deadlineAt) && Date.now() > new Date(exercise.deadlineAt).getTime();
    if (late && exercise.allowLateSubmit !== true) {
      return failWith(op, meta, 409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
        reason: 'PAST_DEADLINE',
        deadlineAt: exercise.deadlineAt,
      });
    }

    const items = await teachingRepo.listItems(pool, practiceId);
    if (items.length === 0) {
      return failWith(op, meta, 409, 'CONFLICT_DRAFT_NOT_FOUND', { reason: 'ITEMS_MISSING', practiceId });
    }
    const body = isPlainObject(cmd) ? cmd : {};
    let item = null;
    if (body.itemId !== undefined && body.itemId !== null) {
      item = items.find((it) => it.id === Number(body.itemId)) || null;
      if (!item) {
        return invalidWith(op, meta, [
          { bizCode: 'VALIDATION_TARGET_UNKNOWN', field: 'itemId', detail: `题目 ${body.itemId} 不属本练习` },
        ]);
      }
    } else if (items.length === 1) {
      item = items[0];
    } else {
      return invalidWith(op, meta, [
        { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'itemId', detail: '多题练习须指定 itemId（一次提交一道题）' },
      ]);
    }

    const attemptCount = await teachingRepo.countStudentAttempts(pool, item.id, op.userId);
    if (attemptCount >= exercise.attemptLimit) {
      return failWith(op, meta, 409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
        reason: 'MAX_ATTEMPTS_REACHED',
        maxAttempts: exercise.attemptLimit,
        attempts: attemptCount,
        itemId: item.id,
      });
    }

    const publication = await teachingRepo.findPublication(pool, practiceId, exercise.classId);
    if (!publication) {
      return failWith(op, meta, 409, 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED', {
        reason: 'PUBLICATION_MISSING',
        practiceId,
      });
    }

    const standardAnswer = await teachingRepo.findLockedStandardAnswer(pool, item.id);
    if (!standardAnswer) {
      return failWith(op, meta, 409, 'CONFLICT_DRAFT_NOT_FOUND', {
        reason: 'ANSWER_VERSION_NOT_CONFIRMED',
        practiceId,
        itemId: item.id,
      });
    }

    const rawPropositions = Array.isArray(body.propositions) ? body.propositions : [];
    const rawRelations = Array.isArray(body.relations) ? body.relations : [];
    if (rawPropositions.length === 0) {
      return invalidWith(op, meta, [
        { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'propositions', detail: '空答案不可提交' },
      ]);
    }

    const guideline = await loadGuideline(exercise.guidelineVersionId);
    if (!guideline) {
      return invalidWith(op, meta, [
        { bizCode: 'VALIDATION_TARGET_UNKNOWN', field: 'guidelineVersionId', detail: '练习绑定的指南版本不存在' },
      ]);
    }

    // 临时副本字符索引一致（BR-75）：越界/非原句/重叠由 domain 判定
    const propCheck = validatePropositions({
      propositions: rawPropositions,
      copyText: item.copyText,
      textLengthUtf16: item.textLengthUtf16,
      guideline,
    });
    if (!propCheck.ok) return invalidWith(op, meta, propCheck.issues);

    const declareNoRelation = body.declareNoRelation === true;
    const noRelationReason = typeof body.noRelationReason === 'string' ? body.noRelationReason.trim() : null;
    let relations = [];
    if (rawRelations.length > 0) {
      const relCheck = validateRelations({ relations: rawRelations, propositions: propCheck.normalized, guideline });
      if (!relCheck.ok) {
        return failWith(op, meta, 422, relCheck.issues[0].bizCode, {
          issues: relCheck.issues,
          warnings: relCheck.warnings,
        });
      }
      relations = normalizeRelationInputs(rawRelations);
    } else if (!declareNoRelation) {
      return invalidWith(op, meta, [
        {
          bizCode: 'VALIDATION_EMPTY_RELATION_NOT_DECLARED',
          field: 'declareNoRelation',
          detail: '无关系时须显式声明 declareNoRelation=true 并给出理由（≥10 字）',
        },
      ]);
    } else if (!noRelationReason || noRelationReason.length < MIN_REASON_LENGTH) {
      return invalidWith(op, meta, [
        {
          bizCode: 'VALIDATION_REASON_TOO_SHORT',
          field: 'noRelationReason',
          minLength: MIN_REASON_LENGTH,
          actualLength: noRelationReason ? noRelationReason.length : 0,
          detail: `空关系理由至少 ${MIN_REASON_LENGTH} 字`,
        },
      ]);
    }

    const propositions = propCheck.normalized;
    const incomingHash = canonicalContentHash(propositions, relations);

    // 幂等：同题 + 同学生 + 同内容 → 返回既有作答（replayed:true，不新增行）
    const latest = await teachingRepo.findLatestStudentResultSet(pool, item.id, op.userId);
    if (latest) {
      const latestContent = await teachingRepo.loadResultSetContent(pool, latest.id);
      const latestDto = contentToDto(latestContent);
      if (canonicalContentHash(latestDto.propositions, latestDto.relations) === incomingHash) {
        const comparison =
          (await teachingRepo.listComparisons(pool, practiceId, { studentId: op.userId })).find(
            (c) => c.studentResultSetId === latest.id,
          ) || null;
        const diffItems = comparison ? await teachingRepo.listDiffItems(pool, comparison.id) : [];
        return ok(
          { ...buildSubmissionDto(latest, comparison, latestDto, diffItems, null), replayed: true },
          op.traceId,
        );
      }
    }

    // 标准答案内容（用于机器差异与差异度提示）
    const standardContent = await teachingRepo.loadResultSetContent(pool, standardAnswer.id);
    const standardDto = contentToDto(standardContent);
    const machineDiff = buildMachineDiff({ standard: standardDto, student: { propositions, relations }, guideline });
    const granularityVersions = toGranularityVersions(standardDto, { propositions, relations });
    const propositionReport = computePropositionGranularity({ versions: granularityVersions.propositionVersions });
    const relationReport = granularityVersions.relationVersions
      ? computeRelationStructureGranularity({ versions: granularityVersions.relationVersions })
      : null;
    const granularity = {
      blocking: false,
      thresholdPercent: 10,
      proposition: propositionReport,
      relation: relationReport,
    };

    const knowledgePoints = await teachingRepo.listKnowledgePoints(pool);
    const kpIdByElementCode = new Map();
    for (const kp of knowledgePoints) {
      if (kp.elementTypeCode) kpIdByElementCode.set(kp.elementTypeCode, kp.id);
    }

    const created = await txKernel.withTransaction(async (tx) => {
      const attemptNo = (await teachingRepo.countStudentAttempts(tx, item.id, op.userId)) + 1;
      const resultSetId = await teachingRepo.insertResultSet(tx, {
        classId: exercise.classId,
        exerciseId: practiceId,
        publicationId: publication.id,
        itemId: item.id,
        resultKind: 'STUDENT_ANSWER',
        source: 'STUDENT',
        studentId: op.userId,
        reusedFromTaskDocumentId: null,
        versionNo: attemptNo,
        attemptNo,
        status: 'SUBMITTED',
        confirmedBy: null,
        confirmedAt: null,
        timeSpentSeconds: toIntOrNull(body.timeSpentSeconds),
        submittedAt: new Date(),
      });
      const studentMaps = await persistResultSetContent(tx, {
        resultSetId,
        propositions,
        relations,
        guideline,
        source: 'ANNOTATOR',
      });

      const standardPropIdByCode = new Map();
      for (const prop of standardContent.propositions) standardPropIdByCode.set(prop.propCode, prop.id);
      const standardRelIdByCode = new Map();
      for (const rel of standardContent.relations) standardRelIdByCode.set(rel.relCode, rel.id);
      const studentPropIdByCode = new Map();
      for (const [code, id] of studentMaps.propIdByCode.entries()) studentPropIdByCode.set(code, id);
      const studentRelIdByCode = new Map();
      for (const [code, id] of studentMaps.relIdByCode.entries()) studentRelIdByCode.set(code, id);

      const diffRows = toDiffItemRows(machineDiff.items, {
        standardPropIdByCode,
        standardRelIdByCode,
        studentPropIdByCode,
        studentRelIdByCode,
        kpIdByElementCode,
      });

      // 比对记录的 machine_stats_json 保留完整机器差异（含知识点 id/类型码/建议，便于统计与学生反馈）
      const statsItems = machineDiff.items.map((item) => {
        const kpId = item.knowledgePoint ? kpIdByElementCode.get(item.knowledgePoint) || null : null;
        return { ...item, knowledgePointId: kpId };
      });
      const machineStats = {
        blocking: false,
        judged: false,
        summary: machineDiff.summary,
        items: statsItems,
        knowledgePoints: machineDiff.knowledgePoints,
        alignment: machineDiff.alignment,
      };

      const comparisonId = await teachingRepo.insertComparison(tx, {
        classId: exercise.classId,
        exerciseId: practiceId,
        studentResultSetId: resultSetId,
        standardResultSetId: standardAnswer.id,
        diffCount: diffRows.length,
        machineStats,
        granularityHint: granularity,
        reviewStatus: 'PENDING',
      });
      for (const row of diffRows) {
        await teachingRepo.insertDiffItem(tx, { comparisonId, ...row });
      }
      await auditService.record(
        tx,
        auditEvent(op, {
          action,
          entityType: 'teaching_submission',
          entityId: comparisonId,
          after: {
            practiceId,
            itemId: item.id,
            resultSetId,
            attemptNo,
            standardAnswerResultSetId: standardAnswer.id,
            propositionCount: propositions.length,
            relationCount: relations.length,
            late,
            diffCount: diffRows.length,
          },
        }),
      );
      const savedResultSet = await teachingRepo.findResultSetById(tx, resultSetId);
      const savedComparison = await teachingRepo.findComparisonById(tx, comparisonId);
      const savedDiffItems = await teachingRepo.listDiffItems(tx, comparisonId);
      return { savedResultSet, savedComparison, savedDiffItems };
    });

    return ok(
      {
        ...buildSubmissionDto(
          created.savedResultSet,
          created.savedComparison,
          { propositions, relations },
          created.savedDiffItems,
          null,
        ),
        replayed: false,
      },
      op.traceId,
    );
  }

  /* ======================================================================== */
  /* 7. 作答列表（教师全部 / 学生仅本人）                                        */
  /* ======================================================================== */

  async function listSubmissions(practiceId, operator) {
    const op = normalizeOperator(operator);
    const action = 'teaching.submission.list';
    const meta = { action, entityType: 'teaching_practice', entityId: practiceId };
    const user = await teachingRepo.findTeachingUser(pool, op.userId);
    if (!user) return fail(401, 'AUTH_REQUIRED', '', null, op.traceId);
    if (user.status !== 1) return fail(401, 'ACCOUNT_DISABLED', '', null, op.traceId);

    const loaded = await loadExercise(practiceId, op, action);
    if (loaded.failure) return loaded.failure;
    const exercise = loaded.exercise;

    const isTeacher =
      user.teachingRole === 'teacher' &&
      (await teachingRepo.isClassMember(pool, exercise.classId, op.userId, 'teacher'));
    const isStudent =
      user.teachingRole === 'student' &&
      (await teachingRepo.isClassMember(pool, exercise.classId, op.userId, 'student'));
    if (!isTeacher && !isStudent) {
      return failWith(op, meta, 403, 'FORBIDDEN_NOT_MEMBER', { reason: 'NOT_IN_CLASS', classId: exercise.classId });
    }

    const comparisons = await teachingRepo.listComparisons(pool, practiceId, isTeacher ? {} : { studentId: op.userId });
    const reviews = await teachingRepo.listReviews(pool, { exerciseId: practiceId });
    const latestReviewByComparison = new Map();
    for (const review of reviews) latestReviewByComparison.set(review.comparisonId, review);

    const items = [];
    for (const comparison of comparisons) {
      const resultSet = await teachingRepo.findResultSetById(pool, comparison.studentResultSetId);
      if (!resultSet) continue;
      const content = await teachingRepo.loadResultSetContent(pool, resultSet.id);
      const diffItems = await teachingRepo.listDiffItems(pool, comparison.id);
      const review = latestReviewByComparison.get(comparison.id) || null;
      items.push(
        buildSubmissionDto(resultSet, comparison, contentToDto(content), diffItems, isTeacher ? review : toStudentReviewView(review)),
      );
    }
    return ok({ items, total: items.length }, op.traceId);
  }

  /** 学生视图下的复评（只回显结论与评语，不回显教师 id）。 */
  function toStudentReviewView(review) {
    if (!review) return null;
    return {
      id: review.id,
      grade: review.grade,
      score: review.score,
      comment: review.comment,
      adjustments: review.adjustments,
      createdAt: review.createdAt,
    };
  }

  /* ======================================================================== */
  /* 8. 教师复评（双轨：机器结论留存 + 人工结论为准，BR-77/BR-79）                */
  /* ======================================================================== */

  async function reviewSubmission(submissionId, operator, cmd = {}) {
    const op = normalizeOperator(operator);
    const action = 'teaching.review.submit';
    const roleCheck = await requireTeachingRole(op, 'teacher', action);
    if (roleCheck.failure) return roleCheck.failure;
    const meta = { action, entityType: 'teaching_submission', entityId: submissionId };

    const comparison = await teachingRepo.findComparisonById(pool, submissionId);
    if (!comparison) {
      return failWith(op, meta, 404, 'NOT_FOUND_TASK', { resource: 'TEACHING_SUBMISSION', id: submissionId });
    }
    const resultSet = await teachingRepo.findResultSetById(pool, comparison.studentResultSetId);

    const classFailure = await assertClassRole(op, comparison.classId, 'teacher', action, comparison.exerciseId);
    if (classFailure) return classFailure;

    const body = isPlainObject(cmd) ? cmd : {};
    const verdict = body.verdict;
    if (!REVIEW_VERDICTS.includes(verdict)) {
      return invalidWith(op, meta, [
        {
          bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
          field: 'verdict',
          detail: `复评结论须为 ${REVIEW_VERDICTS.join(' / ')}`,
          action: verdict === undefined ? null : String(verdict),
        },
      ]);
    }

    let score = null;
    if (body.score !== undefined && body.score !== null) {
      const n = Number(body.score);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        return invalidWith(op, meta, [
          { bizCode: 'VALIDATION_OUT_OF_RANGE', field: 'score', detail: '分数须为 0–100 的数值' },
        ]);
      }
      score = Math.round(n * 100) / 100;
    }

    const itemVerdicts = [];
    if (body.itemVerdicts !== undefined && body.itemVerdicts !== null) {
      if (!Array.isArray(body.itemVerdicts)) {
        return invalidWith(op, meta, [
          { bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field: 'itemVerdicts', detail: 'itemVerdicts 须为数组' },
        ]);
      }
      const bad = body.itemVerdicts.findIndex(
        (entry) =>
          !isPlainObject(entry) ||
          typeof entry.itemKey !== 'string' ||
          entry.itemKey === '' ||
          !ITEM_VERDICTS.includes(entry.verdict),
      );
      if (bad >= 0) {
        return invalidWith(op, meta, [
          {
            bizCode: 'VALIDATION_ACTION_NOT_ALLOWED',
            field: `itemVerdicts[${bad}].verdict`,
            detail: `条目结论须为 ${ITEM_VERDICTS.join(' / ')} 且带 itemKey`,
          },
        ]);
      }
      for (const entry of body.itemVerdicts) {
        itemVerdicts.push({
          itemKey: entry.itemKey,
          verdict: entry.verdict,
          knowledgePoint: typeof entry.knowledgePoint === 'string' ? entry.knowledgePoint : null,
        });
      }
    }

    const comment = typeof body.comment === 'string' ? body.comment.slice(0, 2000) : null;
    // `chk_trev_actor`：score / grade / comment / adjustments 至少一项非空（grade 必给，故恒成立）
    const adjustments = {
      itemVerdicts,
      machineItemCount: comparison.machineStats && Array.isArray(comparison.machineStats.items)
        ? comparison.machineStats.items.length
        : 0,
      machineItemKeys: comparison.machineStats && Array.isArray(comparison.machineStats.items)
        ? comparison.machineStats.items.map((item) => `${item.objectKind}:${item.standardCode || item.studentCode}`)
        : [],
      granularity: comparison.granularityHint || null,
      blocking: false,
      judged: false,
    };

    const created = await txKernel.withTransaction(async (tx) => {
      const reviewedAt = new Date();
      const reviewId = await teachingRepo.insertReview(tx, {
        comparisonId: comparison.id,
        reviewerId: op.userId,
        score,
        grade: verdict,
        comment,
        adjustments,
      });
      await teachingRepo.updateComparisonReview(tx, comparison.id, {
        teacherScore: score,
        teacherGrade: verdict,
        teacherComment: comment,
        reviewedBy: op.userId,
        reviewedAt,
      });
      await auditService.record(
        tx,
        auditEvent(op, {
          action,
          entityType: 'teaching_review',
          entityId: reviewId,
          before: {
            reviewStatus: comparison.reviewStatus,
            teacherGrade: comparison.teacherGrade,
            teacherScore: comparison.teacherScore,
          },
          after: {
            comparisonId: comparison.id,
            studentResultSetId: comparison.studentResultSetId,
            teacherGrade: verdict,
            teacherScore: score,
            itemVerdictCount: itemVerdicts.length,
            machineItemCount: adjustments.machineItemCount,
          },
        }),
      );
      const reviews = await teachingRepo.listReviews(tx, { comparisonId: comparison.id });
      return {
        review: reviews[reviews.length - 1] || null,
        comparison: await teachingRepo.findComparisonById(tx, comparison.id),
        resultSet,
      };
    });

    return ok(
      {
        ...created.review,
        submissionId: comparison.id,
        practiceId: comparison.exerciseId,
        itemId: resultSet ? resultSet.itemId : null,
        studentId: resultSet ? resultSet.studentId : null,
        machineConclusion: {
          blocking: false,
          judged: false,
          diffCount: comparison.diffCount,
          summary: comparison.machineStats ? comparison.machineStats.summary || null : null,
          knowledgePoints: comparison.machineStats ? comparison.machineStats.knowledgePoints || [] : [],
          granularity: comparison.granularityHint || null,
        },
        reviewStatus: created.comparison ? created.comparison.reviewStatus : 'REVIEWED',
      },
      op.traceId,
    );
  }

  /* ======================================================================== */
  /* 9. 四维统计（UC-18 步骤 4）                                               */
  /* ======================================================================== */

  /** 组装统计上下文（教师权限 + 练习 + 题目 + 结果集 + 比对 + 复评 + 知识点 + 班级名册）。 */
  async function loadStatsContext(practiceId, op, action) {
    const roleCheck = await requireTeachingRole(op, 'teacher', action);
    if (roleCheck.failure) return { failure: roleCheck.failure };

    const loaded = await loadExercise(practiceId, op, action);
    if (loaded.failure) return { failure: loaded.failure };
    const exercise = loaded.exercise;

    const classFailure = await assertClassRole(op, exercise.classId, 'teacher', action, practiceId);
    if (classFailure) return { failure: classFailure };

    const items = await teachingRepo.listItems(pool, practiceId);
    const resultSets = await teachingRepo.listStudentResultSets(pool, practiceId, {});
    const comparisons = await teachingRepo.listComparisons(pool, practiceId, {});
    const reviews = await teachingRepo.listReviews(pool, { exerciseId: practiceId });
    const classStudentCount = await teachingRepo.countClassStudents(pool, exercise.classId);
    const knowledgePoints = await teachingRepo.listKnowledgePoints(pool);
    const itemKnowledgePoints = await teachingRepo.listItemKnowledgePoints(pool, practiceId);

    const stats = computePracticeStats({
      exercise,
      items,
      resultSets,
      comparisons,
      reviews,
      classStudentCount,
      knowledgePoints,
      itemKnowledgePoints,
    });
    return { exercise, stats };
  }

  async function getPracticeStats(practiceId, operator) {
    const op = normalizeOperator(operator);
    const context = await loadStatsContext(practiceId, op, 'teaching.stats.view');
    if (context.failure) return context.failure;
    return ok(context.stats, op.traceId);
  }

  /* ======================================================================== */
  /* 10. 统计导出（CSV / PDF；教学端点，不进生产导出入口）                        */
  /* ======================================================================== */

  async function exportPracticeStats(practiceId, operator, query = {}) {
    const op = normalizeOperator(operator);
    const action = 'teaching.stats.export';
    const rawFormat = query && query.format !== undefined && query.format !== null ? String(query.format) : '';
    const format = rawFormat.trim().toUpperCase();
    if (!EXPORT_FORMATS.includes(format)) {
      return failWith(
        op,
        { action, entityType: 'teaching_practice', entityId: practiceId, eventType: 'RESULT_VIEW' },
        422,
        'VALIDATION_UNSUPPORTED_FORMAT',
        {
          issues: [
            {
              bizCode: 'VALIDATION_UNSUPPORTED_FORMAT',
              field: 'format',
              detail: `导出格式仅支持 ${EXPORT_FORMATS.join(' / ')}`,
            },
          ],
        },
      );
    }

    const context = await loadStatsContext(practiceId, op, action);
    if (context.failure) return context.failure;

    const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
    const baseName = `teaching-practice-${practiceId}-stats-${stamp}`;
    const isCsv = format === 'CSV';
    const content = isCsv ? Buffer.from(`\ufeff${renderStatsCsv(context.stats)}`, 'utf8') : renderStatsPdf(context.stats);
    const contentType = isCsv ? 'text/csv; charset=utf-8' : 'application/pdf';
    const filename = `${baseName}.${isCsv ? 'csv' : 'pdf'}`;

    if (auditService && typeof auditService.recordOutsideTx === 'function') {
      await auditService.recordOutsideTx(pool, {
        eventType: 'RESULT_VIEW',
        action,
        operatorId: op.userId,
        operatorRole: 'teacher',
        taskId: null,
        taskDocumentId: null,
        entityType: 'teaching_practice',
        entityId: Number(practiceId),
        before: null,
        after: { format, bytes: content.length, classId: context.exercise.classId },
        result: 'SUCCESS',
        traceId: op.traceId,
        ip: op.ip,
      });
    }

    return ok(
      {
        practiceId: Number(practiceId),
        format,
        contentType,
        filename,
        bytes: content.length,
        content,
        stats: context.stats,
      },
      op.traceId,
    );
  }

  /* ======================================================================== */
  /* 11. 针对性练习（UC-18 步骤 5 → 转 UC-16，RID-F6-15）                       */
  /* ======================================================================== */

  async function createTargetedPractice(practiceId, operator, cmd = {}) {
    const op = normalizeOperator(operator);
    const action = 'teaching.targeted-practice.create';
    const body = isPlainObject(cmd) ? cmd : {};

    const context = await loadStatsContext(practiceId, op, action);
    if (context.failure) return context.failure;
    const sourceExercise = context.exercise;
    const meta = { action, entityType: 'teaching_practice', entityId: null };

    const missing = [];
    if (typeof body.title !== 'string' || body.title.trim() === '') missing.push('title');
    if (typeof body.sourceText !== 'string' || body.sourceText === '') missing.push('sourceText');
    if (missing.length > 0) {
      return invalidWith(
        op,
        meta,
        missing.map((field) => ({ bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING', field, detail: `缺少必填字段 ${field}` })),
      );
    }

    let deadlineAt = null;
    if (body.deadlineAt !== undefined && body.deadlineAt !== null && body.deadlineAt !== '') {
      const parsed = new Date(body.deadlineAt);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        return invalidWith(op, meta, [
          { bizCode: 'VALIDATION_OUT_OF_RANGE', field: 'deadlineAt', detail: '截止时间须晚于当前时间（ISO 8601）' },
        ]);
      }
      deadlineAt = parsed;
    }

    const attemptLimit =
      body.maxAttempts === undefined || body.maxAttempts === null ? sourceExercise.attemptLimit : Number(body.maxAttempts);
    if (!Number.isInteger(attemptLimit) || attemptLimit < 1 || attemptLimit > MAX_ATTEMPTS_LIMIT) {
      return invalidWith(op, meta, [
        {
          bizCode: 'VALIDATION_OUT_OF_RANGE',
          field: 'maxAttempts',
          detail: `可重做次数须为 1–${MAX_ATTEMPTS_LIMIT} 的整数`,
        },
      ]);
    }

    // 目标知识点：显式给出（id 或 code），否则取统计中的薄弱知识点（level='WEAK'）
    const knowledgePoints = await teachingRepo.listKnowledgePoints(pool);
    const kpByCode = new Map();
    const kpIds = new Set();
    for (const kp of knowledgePoints) {
      kpByCode.set(kp.kpCode, kp.id);
      kpIds.add(kp.id);
    }
    const targetKpIds = [];
    if (Array.isArray(body.knowledgePointIds)) {
      for (const value of body.knowledgePointIds) {
        const id = Number(value);
        if (kpIds.has(id)) targetKpIds.push(id);
      }
    }
    if (Array.isArray(body.knowledgePointCodes)) {
      for (const code of body.knowledgePointCodes) {
        const id = kpByCode.get(code);
        if (id !== undefined) targetKpIds.push(id);
      }
    }
    if (targetKpIds.length === 0) {
      for (const point of context.stats.dimensions.knowledgePoints || []) {
        if (point.level === 'WEAK' && point.knowledgePointId) targetKpIds.push(point.knowledgePointId);
      }
    }
    const uniqueKpIds = Array.from(new Set(targetKpIds));

    const copyText = body.sourceText;
    const textLengthUtf16 = charLengthUtf16(copyText);
    const created = await txKernel.withTransaction(async (tx) => {
      const exerciseId = await teachingRepo.insertExercise(tx, {
        classId: sourceExercise.classId,
        title: body.title.trim().slice(0, TITLE_MAX_LENGTH),
        description:
          typeof body.description === 'string' ? body.description : `针对性练习（来源练习 ${sourceExercise.id}）`,
        guidelineVersionId: sourceExercise.guidelineVersionId,
        standardSource: 'TEACHER_NEW',
        status: 'DRAFT',
        answerPolicy: sourceExercise.answerPolicy,
        deadlineAt,
        attemptLimit,
        allowLateSubmit: sourceExercise.allowLateSubmit,
        passScore: sourceExercise.passScore,
        statsConfig: sourceExercise.statsConfig,
        createdBy: op.userId,
      });
      const itemId = await teachingRepo.insertItem(tx, {
        exerciseId,
        seqNo: 1,
        itemType: 'FULL',
        sourceDocumentId: null,
        copyText,
        textLengthUtf16,
        rangeStart: null,
        rangeEnd: null,
        difficulty: null,
        score: null,
        suggestedSeconds: null,
      });
      for (const knowledgePointId of uniqueKpIds) {
        await teachingRepo.insertItemKnowledgePoint(tx, { itemId, knowledgePointId });
      }
      await auditService.record(
        tx,
        auditEvent(op, {
          action,
          entityType: 'teaching_practice',
          entityId: exerciseId,
          after: {
            sourcePracticeId: sourceExercise.id,
            classId: sourceExercise.classId,
            knowledgePointIds: uniqueKpIds,
            status: 'DRAFT',
          },
        }),
      );
      const exercise = await teachingRepo.findExerciseById(tx, exerciseId);
      const savedItems = await teachingRepo.listItems(tx, exerciseId);
      return { exercise, savedItems };
    });

    return ok(
      {
        ...buildDetail(created.exercise, created.savedItems, [], { teacherView: true }),
        sourcePracticeId: sourceExercise.id,
        targetedKnowledgePointIds: uniqueKpIds,
      },
      op.traceId,
    );
  }

  return {
    listClasses,
    listPractices,
    createPractice,
    getPractice,
    createAnswerVersion,
    publishPractice,
    unpublishPractice,
    archivePractice,
    submitPractice,
    listSubmissions,
    reviewSubmission,
    getPracticeStats,
    exportPracticeStats,
    createTargetedPractice,
    // 纯函数出口（供单测/自检直接调用，不改变 HTTP 契约）
    _internals: { validatePropositions, validateRelations, canonicalContentHash },
  };
}

module.exports = {
  createTeachingService,
  EXERCISE_STATUSES,
  ANSWER_SOURCES,
  ITEM_TYPES,
  ANSWER_POLICIES,
  REVIEW_VERDICTS,
  EXPORT_FORMATS,
};
