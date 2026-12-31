'use strict';

/**
 * domain/relation 门面（见 docs/specs/kernel-domain.md §3.7）。
 */

const { RelationKeyPolicy, keyOf } = require('./relationKeyPolicy');
const { RelationValidator, computeKey } = require('./relationValidator');

module.exports = { RelationValidator, RelationKeyPolicy, computeKey, keyOf };
