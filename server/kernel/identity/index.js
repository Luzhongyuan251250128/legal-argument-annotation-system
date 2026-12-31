'use strict';

/**
 * kernel/identity 门面（见 docs/specs/kernel-domain.md §3.3、KD-Q3 §3.2）。
 * 导出 `{ createPermissionService, ACCESS_ACTIONS, ACCESS_REASONS }`。
 */

const { createPermissionService } = require('./permissionService');
const { ACCESS_ACTIONS, ACCESS_REASONS } = require('./taskAccessPort');

module.exports = { createPermissionService, ACCESS_ACTIONS, ACCESS_REASONS };
