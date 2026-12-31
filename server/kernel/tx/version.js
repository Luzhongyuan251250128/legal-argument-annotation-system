'use strict';

/**
 * 乐观锁版本守卫（见 docs/specs/kernel-domain.md §3.2）。
 */

const { DomainError } = require('../http/errors');

/**
 * `expected === current` 通过；不等抛 409 `CONFLICT_VERSION_STALE{expected,current,field}`。
 * 只在调用方传入 `expected`（非 null/undefined）时调用。
 * @param {string} field 失配字段名（如 'docVersion' / 'baseVersion'）
 * @param {number} expected 客户端期望版本
 * @param {number} current 数据库当前版本
 * @returns {void}
 */
function assertVersion(field, expected, current) {
  if (expected === current) return;
  throw new DomainError(409, 'CONFLICT_VERSION_STALE', { expected, current, field });
}

module.exports = { assertVersion };
