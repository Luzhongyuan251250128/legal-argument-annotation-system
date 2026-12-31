'use strict';

/**
 * domain/proposition 门面（见 docs/specs/kernel-domain.md §3.6）。
 */

const { CharRange } = require('./charRange');
const { OverlapPolicy } = require('./overlapPolicy');
const { PropositionMappingPolicy } = require('./mappingPolicy');

module.exports = { CharRange, OverlapPolicy, PropositionMappingPolicy };
