'use strict';

/**
 * domain/diagram 门面（见 docs/specs/kernel-domain.md §3.8、KD-Q3 §3.2）。
 */

const { deriveRoles } = require('./deriveRoles');
const { DiagramConsistencyChecker, DIAGRAM_CHECK_IDS } = require('./diagramConsistencyChecker');

module.exports = { deriveRoles, DiagramConsistencyChecker, DIAGRAM_CHECK_IDS };
