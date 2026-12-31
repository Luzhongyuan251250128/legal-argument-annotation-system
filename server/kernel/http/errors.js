'use strict';

/**
 * kernel/http 错误码与统一信封（冻结契约，见 docs/specs/kernel-domain.md §3.1）。
 *
 * 唯一真源：`BIZ_CODE_HTTP` 为 60 个 bizCode → HTTP 状态码的只读表。
 * 分组：401×3、403×7、404×5、409×17、410×5（含第 60 码 GONE_USE_VERSIONED_ANNOTATION_API）、422×22、500×1。
 */

const { randomUUID } = require('node:crypto');

/** @type {Record<string, string[]>} HTTP 状态码分组（仅用于构造 BIZ_CODE_HTTP，不对外冻结） */
const BIZ_CODE_GROUPS = Object.freeze({
  401: ['AUTH_REQUIRED', 'AUTH_EXPIRED', 'ACCOUNT_DISABLED'],
  403: [
    'FORBIDDEN_NOT_MEMBER',
    'FORBIDDEN_NOT_ADJUDICATOR',
    'FORBIDDEN_INDEPENDENCE',
    'FORBIDDEN_NOT_ANNOTATOR',
    'FORBIDDEN_NOT_CREATOR',
    'FORBIDDEN_CANNOT_EXPORT',
    'FORBIDDEN_NOT_GUIDE_ADMIN',
  ],
  404: ['NOT_FOUND_TASK', 'NOT_FOUND_TASK_DOCUMENT', 'NOT_FOUND_EXPORT', 'NOT_FOUND_SNAPSHOT', 'NOT_FOUND_UNIQUE_SET'],
  409: [
    'CONFLICT_STATE_NOT_RELATION_ADJUDICATING',
    'CONFLICT_STATE_NOT_PROPOSITION_ADJUDICATING',
    'CONFLICT_STATE_DOCUMENT_LOCKED',
    'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
    'CONFLICT_DRAFT_NOT_FOUND',
    'CONFLICT_UNIQUE_PROPOSITION_SET_NOT_FORMED',
    'CONFLICT_PENDING_ITEMS',
    'CONFLICT_VERSION_STALE',
    'CONFLICT_NEW_VERSION_ARRIVED',
    'CONFLICT_IDEMPOTENCY_KEY_REUSED',
    'CONFLICT_EXPORT_TASK_NOT_READY',
    'CONFLICT_RESULT_NOT_AVAILABLE',
    'CONFLICT_EXPERT_REFERRAL_DISABLED',
    'CONFLICT_REFERRAL_STATE',
    'CONFLICT_OWNER_LOCKED',
    'CONFLICT_DOCUMENT_HASH_EXISTS',
    'CONFLICT_GUIDELINE_VERSION_EXISTS',
  ],
  410: [
    'GONE_USE_PHASED_ADJUDICATION',
    'GONE_USE_TASK_EXPORT_API',
    'GONE_LABELS_MANAGED_BY_GUIDE',
    'GONE_TASK_LEVEL_ASSIGNMENT',
    // 第 60 码（B2 补充登记）：旧 annotations* 路径 410 的冻结码
    'GONE_USE_VERSIONED_ANNOTATION_API',
  ],
  422: [
    'VALIDATION_IDEMPOTENCY_KEY_REQUIRED',
    'VALIDATION_REQUIRED_FIELD_MISSING',
    'VALIDATION_ITEMS_INCOMPLETE',
    'VALIDATION_REASON_TOO_SHORT',
    'VALIDATION_ACTION_NOT_ALLOWED',
    'VALIDATION_TARGET_UNKNOWN',
    'VALIDATION_EMPTY_RELATION_NOT_DECLARED',
    'VALIDATION_RELATION_TYPE_NOT_ALLOWED',
    'VALIDATION_ARITY_INVALID',
    'VALIDATION_NESTING_INCONSISTENT',
    'VALIDATION_ENDPOINT_INVALID',
    'VALIDATION_DUPLICATE_RELATION_KEY',
    'VALIDATION_JM_AMBIGUOUS',
    'VALIDATION_DIAGRAM_INCONSISTENT',
    'VALIDATION_ROLE_GRAPH_INVALID',
    'VALIDATION_OVERLAP',
    'VALIDATION_OUT_OF_RANGE',
    'VALIDATION_NOT_VERBATIM',
    'VALIDATION_ELEMENT_TYPE_NOT_ALLOWED',
    'VALIDATION_TYPE_MISSING',
    'VALIDATION_PROPOSITION_NOT_FOUND',
    'VALIDATION_UNSUPPORTED_FORMAT',
  ],
  500: ['INTERNAL_ERROR'],
});

/**
 * bizCode → HTTP 状态码冻结表（60 码）。
 * @type {Readonly<Record<string, number>>}
 */
const BIZ_CODE_HTTP = Object.freeze(
  Object.entries(BIZ_CODE_GROUPS).reduce((acc, [status, codes]) => {
    for (const code of codes) acc[code] = Number(status);
    return acc;
  }, {})
);

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

/**
 * 只读查询 bizCode 对应的 HTTP 状态码；未知码抛 Error（编程错误）。
 * @param {string} bizCode
 * @returns {number}
 */
function httpStatusOf(bizCode) {
  if (typeof bizCode !== 'string' || !hasOwn(BIZ_CODE_HTTP, bizCode)) {
    throw new Error(`Unknown bizCode: ${String(bizCode)}`);
  }
  return BIZ_CODE_HTTP[bizCode];
}

/**
 * 领域/服务层可抛的业务错误（冻结签名 `DomainError(status, bizCode, data = null)`）。
 *
 * - 构造时校验 `bizCode` 在 60 码表内且 `status === httpStatusOf(bizCode)`，否则抛 `Error`（编程错误）。
 * - `message` 默认取 `bizCode`（不另建 60 条文案表）；可传第 4 个可选参数覆盖（需保持枚举值可追溯）。
 */
class DomainError extends Error {
  /**
   * @param {number} status
   * @param {string} bizCode
   * @param {any} [data=null]
   * @param {string} [message] 可选覆盖文案（缺省取 bizCode）
   */
  constructor(status, bizCode, data = null, message) {
    const expected = httpStatusOf(bizCode); // 未知码 → Error
    if (status !== expected) {
      throw new Error(`DomainError status ${String(status)} does not match bizCode ${bizCode} (expected ${expected})`);
    }
    super(typeof message === 'string' && message !== '' ? message : bizCode);
    this.name = 'DomainError';
    this.status = status;
    this.bizCode = bizCode;
    this.data = data === undefined ? null : data;
  }
}

/**
 * `ServiceResult<T>` 构造辅助（冻结形状）。
 * 成功：`{ ok:true, code:0, bizCode:'OK', message, data, traceId }`
 * 失败：`{ ok:false, httpStatus, code, bizCode, message, data, traceId }`（`code === httpStatus`）
 * @type {{ ok: (data: any, traceId?: string) => any, fail: (httpStatus: number, bizCode: string, message?: string, data?: any, traceId?: string) => any }}
 */
const ServiceResult = Object.freeze({
  /**
   * @param {any} data 业务 DTO（原样承载）
   * @param {string} [traceId='']
   */
  ok(data, traceId = '') {
    return {
      ok: true,
      code: 0,
      bizCode: 'OK',
      message: 'OK',
      data: data === undefined ? null : data,
      traceId: typeof traceId === 'string' ? traceId : '',
    };
  },

  /**
   * @param {number} httpStatus 必须等于 `httpStatusOf(bizCode)`
   * @param {string} bizCode 必须在 60 码表内
   * @param {string} [message='']
   * @param {any} [data=null]
   * @param {string} [traceId='']
   */
  fail(httpStatus, bizCode, message = '', data = null, traceId = '') {
    const expected = httpStatusOf(bizCode); // 未知码 → Error
    if (httpStatus !== expected) {
      throw new Error(`ServiceResult.fail httpStatus ${String(httpStatus)} does not match bizCode ${bizCode} (expected ${expected})`);
    }
    return {
      ok: false,
      httpStatus,
      code: httpStatus,
      bizCode,
      message: typeof message === 'string' ? message : '',
      data: data === undefined ? null : data,
      traceId: typeof traceId === 'string' ? traceId : '',
    };
  },
});

/** 具名导出的构造辅助（挂在 ServiceResult 上并同时具名导出） */
const ok = ServiceResult.ok;
const fail = ServiceResult.fail;

/**
 * 生成 32 位小写 hex traceId（16 字节随机）。
 * @returns {string}
 */
function newTraceId() {
  return randomUUID().replace(/-/g, '').toLowerCase();
}

module.exports = {
  BIZ_CODE_HTTP,
  httpStatusOf,
  DomainError,
  ServiceResult,
  ok,
  fail,
  newTraceId,
};
