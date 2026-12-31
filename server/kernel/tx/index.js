'use strict';

/**
 * kernel/tx 门面：`createTxKernel(pool)` 与纯函数（见 docs/specs/kernel-domain.md §3.2）。
 */

const { createTxKernel } = require('./transaction');
const {
  IDEMPOTENCY_SCOPES,
  IDEMPOTENCY_SCOPE_KEY_FIELDS,
  assertIdempotencyKey,
  scopeKeyOf,
} = require('./idempotency');
const { requestHash, canonicalStringify } = require('./hash');
const { assertVersion } = require('./version');

module.exports = {
  createTxKernel,
  assertIdempotencyKey,
  requestHash,
  canonicalStringify,
  assertVersion,
  IDEMPOTENCY_SCOPES,
  // 以下两个为本角色补充的 scopeKey 映射辅助（spec §3.2 表；非设计冻结名，见交付报告）
  IDEMPOTENCY_SCOPE_KEY_FIELDS,
  scopeKeyOf,
};
