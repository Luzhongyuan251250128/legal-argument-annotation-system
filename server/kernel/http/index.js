'use strict';

/**
 * kernel/http 门面：统一信封与错误码映射的全部导出（见 docs/specs/kernel-domain.md §3.1）。
 */

const errors = require('./errors');
const { send } = require('./response');
const handlers = require('./handlers');

module.exports = {
  BIZ_CODE_HTTP: errors.BIZ_CODE_HTTP,
  httpStatusOf: errors.httpStatusOf,
  DomainError: errors.DomainError,
  ServiceResult: errors.ServiceResult,
  ok: errors.ok,
  fail: errors.fail,
  newTraceId: errors.newTraceId,
  send,
  traceMiddleware: handlers.traceMiddleware,
  runWithTrace: handlers.runWithTrace,
  getCurrentTraceId: handlers.getCurrentTraceId,
  notFoundHandler: handlers.notFoundHandler,
  errorHandler: handlers.errorHandler,
};
