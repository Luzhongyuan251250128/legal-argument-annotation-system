'use strict';

/**
 * kernel/audit 门面（见 docs/specs/kernel-domain.md §3.4、KD-Q3 §3.2）。
 * 导出 `{ createAuditService, createAuditRepo, AUDIT_EVENT_TYPES, AUDIT_RESULTS }`。
 */

const { createAuditService } = require('./auditService');
const { createAuditRepo, AUDIT_EVENT_TYPES, AUDIT_RESULTS } = require('./auditRepo');

module.exports = { createAuditService, createAuditRepo, AUDIT_EVENT_TYPES, AUDIT_RESULTS };
