'use strict';

/**
 * kernel/snapshot 门面（见 docs/specs/kernel-domain.md §3.5、KD-Q3 §3.2）。
 * 导出 `{ createSnapshotService }`。
 */

const { createSnapshotService } = require('./snapshotService');

module.exports = { createSnapshotService };
