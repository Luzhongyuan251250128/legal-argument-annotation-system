/**
 * mock：命题标注定版（`POST /tasks/:taskId/documents/:documentId/proposition-versions/finalize`）
 *
 * 冻结依据：表 6-1 :417、表 6-3 :448（`finalizePropositionVersion`）、BE-Q3。
 * 响应 `PropositionVersionDTO` 字段取自表 6-4b：
 * `{annotationVersionId, stage, roundNo, versionNo, status, propositions, relations?, layout?}`。
 * 幂等备注：提交类 scope `PROPOSITION_FINALIZE` 的重放标记 `replayed` 未在冻结 DTO 中，
 * 故此处不返回该字段（P2 联调以服务端实际响应为准，见交付说明遗留项）。
 */
import { ok, fail, reply, route, issue, requireIdempotencyKey } from './helpers.js';

/** mock 用示例原文：所有样例命题的 `start/end` 均由它按 UTF-16 码元下标导出，保证 `slice` 回环 */
export const MOCK_SOURCE_SAMPLE = '张三以非法占有为目的，秘密窃取他人财物，数额较大。';

function spanOf(needle) {
  const start = MOCK_SOURCE_SAMPLE.indexOf(needle);
  return { text: needle, start, end: start + needle.length };
}

const SPAN_PREMISE = spanOf('张三以非法占有为目的');
const SPAN_ACT = spanOf('秘密窃取他人财物');

const SAMPLE_PROPOSITIONS = [
  {
    propCode: 'p1',
    text: SPAN_PREMISE.text,
    start: SPAN_PREMISE.start,
    end: SPAN_PREMISE.end,
    primaryTypeId: 3,
    secondaryTypeId: null
  },
  {
    propCode: 'p2',
    text: SPAN_ACT.text,
    start: SPAN_ACT.start,
    end: SPAN_ACT.end,
    primaryTypeId: 3,
    secondaryTypeId: null
  }
];

/** 样例命题（只读副本，供 mock 与单测共用） */
export function samplePropositions() {
  return SAMPLE_PROPOSITIONS.map(p => ({ ...p }));
}

/**
 * 构造 `PropositionVersionDTO`（表 6-4b）。
 * @param {Record<string,*>} [overrides]
 */
export function buildPropositionVersionDTO(overrides = {}) {
  return {
    annotationVersionId: 9001,
    stage: 'PROPOSITION',
    roundNo: 1,
    versionNo: 2,
    status: 'FROZEN',
    propositions: samplePropositions(),
    relations: [],
    layout: null,
    ...overrides
  };
}

export const propositionRoutes = [
  route('POST', /^\/tasks\/([^/]+)\/documents\/([^/]+)\/proposition-versions\/finalize$/, ({ data, headers }) => {
    const idem = requireIdempotencyKey(data, headers);
    if (idem.error) return idem.error;

    const body = data && typeof data === 'object' ? data : {};
    if (typeof body.baseVersion !== 'number' || !Number.isInteger(body.baseVersion)) {
      return reply(422, fail(422, 'VALIDATION_REQUIRED_FIELD_MISSING', 'baseVersion 必填（整数）', {
        issues: [issue('VALIDATION_REQUIRED_FIELD_MISSING', { field: 'baseVersion', itemKey: 'baseVersion' })]
      }));
    }

    const missingType = samplePropositions().find(p => !p.primaryTypeId);
    if (missingType) {
      return reply(422, fail(422, 'VALIDATION_TYPE_MISSING', '命题缺少必选要素类型', {
        issues: [issue('VALIDATION_TYPE_MISSING', { itemKey: missingType.propCode, field: 'primaryTypeId' })]
      }));
    }

    return reply(200, ok(buildPropositionVersionDTO({
      status: 'FROZEN',
      versionNo: Math.max(1, body.baseVersion) + 1
    })));
  })
];
