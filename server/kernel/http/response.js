'use strict';

/**
 * 统一响应发送（冻结契约，见 docs/specs/kernel-domain.md §3.1）。
 *
 * `send(res, resultOrError, traceId)` 四分支：
 *   1. DomainError → 失败信封（status / bizCode / message / data，code = status）
 *   2. 其他 Error → HTTP 500、bizCode 'INTERNAL_ERROR'、message '内部错误'、data null（不泄漏堆栈）
 *   3. result.ok === true → HTTP 200、{ code:0, bizCode:'OK', message, data, traceId }
 *   4. result.ok === false → HTTP result.httpStatus（非法/失配时按 httpStatusOf(bizCode) 回退，再回退 500）
 *
 * traceId 取值顺序：第 3 参非空字符串 → result.traceId 非空字符串 → newTraceId()；
 * 信封与响应头 `X-Trace-Id` 使用同一 traceId。`res.headersSent` 为真时不再二次写。
 */

const { BIZ_CODE_HTTP, DomainError, newTraceId } = require('./errors');

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isNonEmptyString = (value) => typeof value === 'string' && value !== '';

/**
 * @param {string} [traceId]
 * @param {any} resultOrError
 * @returns {string}
 */
function resolveTraceId(traceId, resultOrError) {
  if (isNonEmptyString(traceId)) return traceId;
  if (resultOrError && isNonEmptyString(resultOrError.traceId)) return resultOrError.traceId;
  return newTraceId();
}

/**
 * 构造失败信封（14 字段集合中的失败形状，见 ServiceResult.fail）。
 * @param {number} httpStatus
 * @param {string} bizCode
 * @param {string} message
 * @param {any} data
 * @param {string} traceId
 */
function failureEnvelope(httpStatus, bizCode, message, data, traceId) {
  return {
    ok: false,
    httpStatus,
    code: httpStatus,
    bizCode,
    message: typeof message === 'string' ? message : '',
    data: data === undefined ? null : data,
    traceId,
  };
}

/**
 * 把任意 resultOrError 归一成 `{ httpStatus, body }`。
 * @param {any} resultOrError
 * @param {string} [traceId]
 */
function toEnvelope(resultOrError, traceId) {
  const tid = resolveTraceId(traceId, resultOrError);

  // 分支 1：DomainError
  if (resultOrError instanceof DomainError) {
    const status = resultOrError.status;
    return {
      httpStatus: status,
      body: failureEnvelope(status, resultOrError.bizCode, resultOrError.message || resultOrError.bizCode, resultOrError.data, tid),
    };
  }

  // 分支 2：其他 Error（不泄漏 err.message / 堆栈）
  if (resultOrError instanceof Error) {
    return { httpStatus: 500, body: failureEnvelope(500, 'INTERNAL_ERROR', '内部错误', null, tid) };
  }

  // 分支 3：成功信封
  if (resultOrError && resultOrError.ok === true) {
    return {
      httpStatus: 200,
      body: {
        ok: true,
        code: 0,
        bizCode: 'OK',
        message: isNonEmptyString(resultOrError.message) ? resultOrError.message : 'OK',
        data: resultOrError.data === undefined ? null : resultOrError.data,
        traceId: tid,
      },
    };
  }

  // 分支 4：失败信封（含非规范入参兜底）
  if (resultOrError && resultOrError.ok === false) {
    const known = isNonEmptyString(resultOrError.bizCode) && hasOwn(BIZ_CODE_HTTP, resultOrError.bizCode);
    const bizCode = known ? resultOrError.bizCode : 'INTERNAL_ERROR';
    const implied = known ? BIZ_CODE_HTTP[bizCode] : 500;
    const raw = resultOrError.httpStatus;
    const httpStatus = Number.isInteger(raw) && raw === implied ? raw : implied;
    return {
      httpStatus,
      body: failureEnvelope(httpStatus, bizCode, resultOrError.message, resultOrError.data, tid),
    };
  }

  // 非规范入参（null / undefined / 缺 ok）→ 500 内部错误
  return { httpStatus: 500, body: failureEnvelope(500, 'INTERNAL_ERROR', '内部错误', null, tid) };
}

/**
 * 发送统一信封。
 * @param {any} res Express 响应对象（需有 status/json 或 statusCode/end；可选 setHeader）
 * @param {any} resultOrError ServiceResult | DomainError | Error
 * @param {string} [traceId]
 * @returns {any} 已发送信封对象；`res.headersSent` 为真时不写入并返回 null
 */
function send(res, resultOrError, traceId) {
  const { httpStatus, body } = toEnvelope(resultOrError, traceId);
  if (!res || res.headersSent) return null;

  if (typeof res.setHeader === 'function') {
    try {
      res.setHeader('X-Trace-Id', body.traceId);
    } catch (err) {
      /* 测试替身可能不支持 setHeader；忽略 */
    }
  }
  if (typeof res.status === 'function') {
    res.status(httpStatus);
  } else {
    res.statusCode = httpStatus;
  }
  if (typeof res.json === 'function') {
    res.json(body);
  } else if (typeof res.end === 'function') {
    res.end(JSON.stringify(body));
  }
  return body;
}

module.exports = { send };
