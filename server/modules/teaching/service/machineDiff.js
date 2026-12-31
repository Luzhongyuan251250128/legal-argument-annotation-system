'use strict';

/**
 * teaching 模块机器差异计算（**只列不判**，BR-77 / UC-17 步骤 6～7、UC-18 步骤 2～3）。
 *
 * 语义：
 * - **只列出差异条目并定位知识点，不判对错、不给分数、不阻断**（返回 `judged:false`、`blocking:false`）；
 * - 差异类型取 `teaching_diff_items.diff_type` 的 7 个枚举值（db `teaching_schema.sql` A4）：
 *   `MISSING`（标准有学生缺）/ `EXTRA`（学生多标）/ `PROPOSITION_BOUNDARY` / `PROPOSITION_LABEL` /
 *   `RELATION_TYPE` / `RELATION_DIRECTION` / `RELATION_NESTING`；
 * - 命题对齐用区间 IoU（阈值 0.5，与 `domain/granularity` 默认 `thetaMatch` 一致）贪心匹配；关系按
 *   「类型码 + 映射后的端点引用」对齐；
 * - 校验规则（重叠/越界/原句/类型/元数/嵌套）**不在此处重复实现**，由 service 调
 *   `domain/proposition.OverlapPolicy` 与 `domain/relation.RelationValidator`；本文件只做差异比对；
 * - 知识点取要素类型码（命题）/ 关系类型码（关系）；`S`↔`M` 关系类型互换额外标记
 *   `pattern:'S/M_CONFUSION'`，供典型错误统计（UC-18「典型错误如 S/M 混淆」）。
 *
 * 纯函数，无 SQL、无 IO。
 */

const MATCH_THETA = 0.5;
const ORDERED_RELATION_TYPES = new Set(['S', 'A']);
const SM_CONFUSION_PAIR = new Set(['S', 'M']);

/** 区间 IoU（`[start,end)`；仅差异比对用，非校验规则）。 */
function iou(a, b) {
  const overlap = Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
  if (overlap <= 0) return 0;
  const span = Math.max(a.end, b.end) - Math.min(a.start, b.start);
  if (span <= 0) return 0;
  return overlap / span;
}

/** 要素类型 id → code（未知返回 null）。 */
function buildElementCodeMap(guideline) {
  const map = new Map();
  const list = guideline && Array.isArray(guideline.elementTypes) ? guideline.elementTypes : [];
  for (const item of list) {
    if (item && item.id !== undefined && typeof item.code === 'string') map.set(Number(item.id), item.code);
  }
  return map;
}

function typeCodeOf(map, typeId) {
  if (typeId === undefined || typeId === null) return null;
  return map.get(Number(typeId)) || null;
}

/** 命题对齐（贪心：IoU 降序，阈值 0.5）。 */
function alignPropositions(standardList, studentList) {
  const pairs = [];
  for (let i = 0; i < standardList.length; i += 1) {
    for (let j = 0; j < studentList.length; j += 1) {
      const score = iou(standardList[i], studentList[j]);
      if (score >= MATCH_THETA) pairs.push({ i, j, score });
    }
  }
  pairs.sort((x, y) => y.score - x.score || x.i - y.i || x.j - y.j);
  const usedStd = new Set();
  const usedStu = new Set();
  const matched = [];
  for (const pair of pairs) {
    if (usedStd.has(pair.i) || usedStu.has(pair.j)) continue;
    usedStd.add(pair.i);
    usedStu.add(pair.j);
    matched.push(pair);
  }
  return {
    matched,
    unmatchedStandard: standardList.map((_v, i) => i).filter((i) => !usedStd.has(i)),
    unmatchedStudent: studentList.map((_v, j) => j).filter((j) => !usedStu.has(j)),
  };
}

function normalizeEndpoints(relation, refMapper) {
  const endpoints = relation && Array.isArray(relation.endpoints) ? relation.endpoints : [];
  return endpoints.map((ep) => {
    if (typeof ep === 'string') return { kind: 'PROPOSITION', ref: refMapper(ep) };
    const kind = ep && ep.kind === 'RELATION' ? 'RELATION' : 'PROPOSITION';
    const ref = ep && typeof ep.ref === 'string' ? ep.ref : '';
    return { kind, ref: kind === 'PROPOSITION' ? refMapper(ref) : ref };
  });
}

/** 关系键：S/A 有序，其余端点排序后比较（与 `domain/relation.RelationKeyPolicy` 同口径）。 */
function relationEndpointKey(typeCode, endpoints) {
  const refs = endpoints.map((ep) => `${ep.kind}:${ep.ref}`);
  const ordered = ORDERED_RELATION_TYPES.has(typeCode);
  const keyed = ordered ? refs : refs.slice().sort();
  return keyed.join('|');
}

function relationKey(typeCode, endpoints) {
  return `${typeCode}#${relationEndpointKey(typeCode, endpoints)}`;
}

/** 端点多重集键（忽略顺序，用于判定 RELATION_DIRECTION / RELATION_NESTING）。 */
function endpointMultisetKey(endpoints) {
  return endpoints
    .map((ep) => `${ep.kind}:${ep.ref}`)
    .slice()
    .sort()
    .join('|');
}

function endpointKindKey(endpoints) {
  return endpoints
    .map((ep) => ep.kind)
    .slice()
    .sort()
    .join('|');
}

/** 两侧 `kind:ref` 完全一致的端点数（多重集交集基数；用于嵌套差异配对择优）。 */
function sharedEndpointCount(stdEndpoints, stuEndpoints) {
  const counts = new Map();
  for (const ep of stdEndpoints) {
    const key = `${ep.kind}:${ep.ref}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let shared = 0;
  for (const ep of stuEndpoints) {
    const key = `${ep.kind}:${ep.ref}`;
    const left = counts.get(key) || 0;
    if (left > 0) {
      shared += 1;
      counts.set(key, left - 1);
    }
  }
  return shared;
}

/**
 * 计算机器差异（只列不判）。
 *
 * @param {object} input
 * @param {{propositions:any[], relations:any[]}} input.standard 标准答案内容
 * @param {{propositions:any[], relations:any[]}} input.student 学生作答内容
 * @param {any} [input.guideline] `GuidelineTypesDTO`（要素类型 id → 码）
 * @returns {{blocking:false, judged:false, summary:object, items:any[], knowledgePoints:any[], alignment:object}}
 */
function buildMachineDiff(input) {
  const standard = input && input.standard ? input.standard : {};
  const student = input && input.student ? input.student : {};
  const guideline = input ? input.guideline : null;

  const standardProps = Array.isArray(standard.propositions) ? standard.propositions : [];
  const studentProps = Array.isArray(student.propositions) ? student.propositions : [];
  const standardRels = Array.isArray(standard.relations) ? standard.relations : [];
  const studentRels = Array.isArray(student.relations) ? student.relations : [];

  const elementCodeMap = buildElementCodeMap(guideline);
  const items = [];

  const codeOf = (entity, fallbackPrefix, index) => {
    if (entity && entity.propCode !== undefined && entity.propCode !== null) return String(entity.propCode);
    if (entity && entity.relCode !== undefined && entity.relCode !== null) return String(entity.relCode);
    return `${fallbackPrefix}${index + 1}`;
  };

  /* ---------- 命题差异 ---------- */
  const { matched, unmatchedStandard, unmatchedStudent } = alignPropositions(standardProps, studentProps);
  const studentPropToStandardCode = new Map();

  for (const pair of matched) {
    const std = standardProps[pair.i];
    const stu = studentProps[pair.j];
    const stdCode = codeOf(std, 'p', pair.i);
    const stuCode = codeOf(stu, 'p', pair.j);
    studentPropToStandardCode.set(stuCode, stdCode);

    const stdPrimary = typeCodeOf(elementCodeMap, std.primaryTypeId);
    const stuPrimary = typeCodeOf(elementCodeMap, stu.primaryTypeId);
    if (pair.score < 1 - 1e-9) {
      items.push({
        diffType: 'PROPOSITION_BOUNDARY',
        objectKind: 'PROPOSITION',
        standardCode: stdCode,
        studentCode: stuCode,
        knowledgePoint: stdPrimary || stuPrimary,
        pattern: null,
        suggestion: `命题区间不一致（IoU=${pair.score.toFixed(3)}），请对照原文校准起止字符索引`,
        detail: `区间 [${std.start},${std.end}) vs [${stu.start},${stu.end})（IoU=${pair.score.toFixed(3)}）`,
      });
    }
    const samePrimary = Number(std.primaryTypeId || 0) === Number(stu.primaryTypeId || 0);
    const sameSecondary = Number(std.secondaryTypeId || 0) === Number(stu.secondaryTypeId || 0);
    if (!samePrimary || !sameSecondary) {
      items.push({
        diffType: 'PROPOSITION_LABEL',
        objectKind: 'PROPOSITION',
        standardCode: stdCode,
        studentCode: stuCode,
        knowledgePoint: stdPrimary || stuPrimary,
        pattern: null,
        suggestion: `要素类型不一致（标准 ${stdPrimary || '∅'}，作答 ${stuPrimary || '∅'}），请核对要素类型判定`,
        detail: `标准 ${stdPrimary || '∅'}/${typeCodeOf(elementCodeMap, std.secondaryTypeId) || '∅'}，作答 ${
          stuPrimary || '∅'
        }/${typeCodeOf(elementCodeMap, stu.secondaryTypeId) || '∅'}`,
      });
    }
  }

  for (const index of unmatchedStandard) {
    const std = standardProps[index];
    const stdCode = codeOf(std, 'p', index);
    items.push({
      diffType: 'MISSING',
      objectKind: 'PROPOSITION',
      standardCode: stdCode,
      studentCode: null,
      knowledgePoint: typeCodeOf(elementCodeMap, std.primaryTypeId),
      pattern: null,
      suggestion: '标准答案标出的命题未在作答中标注',
      detail: `标准命题 ${stdCode} [${std.start},${std.end}) 未被标注`,
    });
  }

  for (const index of unmatchedStudent) {
    const stu = studentProps[index];
    const stuCode = codeOf(stu, 'p', index);
    items.push({
      diffType: 'EXTRA',
      objectKind: 'PROPOSITION',
      standardCode: null,
      studentCode: stuCode,
      knowledgePoint: typeCodeOf(elementCodeMap, stu.primaryTypeId),
      pattern: null,
      suggestion: '作答多出的命题（标准答案中无对应），请复核是否重复或误标',
      detail: `作答命题 ${stuCode} [${stu.start},${stu.end}) 无标准对应`,
    });
  }

  /* ---------- 关系差异 ---------- */
  const stdRefMapper = (ref) => String(ref);
  const stuRefMapper = (ref) => {
    const mapped = studentPropToStandardCode.get(String(ref));
    return mapped === undefined ? `unmatched:${String(ref)}` : mapped;
  };

  const toRelationRecords = (relations, mapper, fallbackPrefix) =>
    relations.map((rel, idx) => {
      const typeCode = String(rel.typeCode || '');
      const endpoints = normalizeEndpoints(rel, mapper);
      return {
        idx,
        code: rel.relCode !== undefined && rel.relCode !== null ? String(rel.relCode) : `${fallbackPrefix}${idx + 1}`,
        typeCode,
        endpoints,
        key: relationKey(typeCode, endpoints),
        endpointKey: relationEndpointKey(typeCode, endpoints),
        multisetKey: endpointMultisetKey(endpoints),
        kindKey: endpointKindKey(endpoints),
      };
    });

  const stdRelations = toRelationRecords(standardRels, stdRefMapper, 'r');
  const stuRelations = toRelationRecords(studentRels, stuRefMapper, 'r');

  const stuByKey = new Map();
  for (const rel of stuRelations) {
    if (!stuByKey.has(rel.key)) stuByKey.set(rel.key, []);
    stuByKey.get(rel.key).push(rel);
  }

  const matchedStdRel = new Set();
  const matchedStuRel = new Set();
  let relationMatchedCount = 0;

  for (const stdRel of stdRelations) {
    const hit = (stuByKey.get(stdRel.key) || []).find((rel) => !matchedStuRel.has(rel.idx));
    if (hit) {
      matchedStuRel.add(hit.idx);
      matchedStdRel.add(stdRel.idx);
      relationMatchedCount += 1;
    }
  }

  // 成对但类型不同 → RELATION_TYPE（含 S/M 混淆）
  for (const stdRel of stdRelations) {
    if (matchedStdRel.has(stdRel.idx)) continue;
    const hit = stuRelations.find(
      (rel) =>
        !matchedStuRel.has(rel.idx) && rel.endpointKey === stdRel.endpointKey && rel.typeCode !== stdRel.typeCode,
    );
    if (!hit) continue;
    matchedStuRel.add(hit.idx);
    matchedStdRel.add(stdRel.idx);
    const smConfusion = SM_CONFUSION_PAIR.has(stdRel.typeCode) && SM_CONFUSION_PAIR.has(hit.typeCode);
    items.push({
      diffType: 'RELATION_TYPE',
      objectKind: 'RELATION',
      standardCode: stdRel.code,
      studentCode: hit.code,
      knowledgePoint: stdRel.typeCode,
      pattern: smConfusion ? 'S/M_CONFUSION' : null,
      suggestion: smConfusion
        ? '关系类型疑似 S（支持）/M（匹配）混淆，请复核论证关系性质'
        : `关系类型不一致（标准 ${stdRel.typeCode}，作答 ${hit.typeCode}）`,
      detail: `标准 ${stdRel.typeCode}，作答 ${hit.typeCode}`,
    });
  }

  // 端点集合相同但方向不同 → RELATION_DIRECTION（仅有序类型 S/A）
  for (const stdRel of stdRelations) {
    if (matchedStdRel.has(stdRel.idx)) continue;
    const hit = stuRelations.find(
      (rel) =>
        !matchedStuRel.has(rel.idx) &&
        rel.typeCode === stdRel.typeCode &&
        ORDERED_RELATION_TYPES.has(stdRel.typeCode) &&
        rel.multisetKey === stdRel.multisetKey &&
        rel.endpointKey !== stdRel.endpointKey,
    );
    if (!hit) continue;
    matchedStuRel.add(hit.idx);
    matchedStdRel.add(stdRel.idx);
    items.push({
      diffType: 'RELATION_DIRECTION',
      objectKind: 'RELATION',
      standardCode: stdRel.code,
      studentCode: hit.code,
      knowledgePoint: stdRel.typeCode,
      pattern: null,
      suggestion: `${stdRel.typeCode} 为有序关系，端点顺序（支持者→被支持者）与标准答案相反`,
      detail: `标准端点 ${stdRel.endpointKey}，作答端点 ${hit.endpointKey}`,
    });
  }

  // 端点类型（命题 / 嵌套子关系）不同 → RELATION_NESTING
  // 判定口径：同关系类型 + 端点 `kind` 多重集不同（一侧含嵌套子关系端点、另一侧为命题端点）
  //   + 至少有一个 `kind:ref` 完全一致的端点；按共有端点数降序贪心配对（避免把不相关的关系误配为嵌套差异）。
  // 说明：`RELATION_DIRECTION` 用 `multisetKey`（含 kind）判「同端点集合、顺序相反」；嵌套差异不能再用
  //   `multisetKey` 相等（其已含 kind，与 `kindKey` 不等互斥 → 死分支），改用 `kindKey` 差集 + 共有端点（GAP-027）。
  const nestingCandidates = [];
  for (const stdRel of stdRelations) {
    if (matchedStdRel.has(stdRel.idx)) continue;
    for (const rel of stuRelations) {
      if (matchedStuRel.has(rel.idx)) continue;
      if (rel.typeCode !== stdRel.typeCode) continue;
      if (rel.kindKey === stdRel.kindKey) continue;
      const shared = sharedEndpointCount(stdRel.endpoints, rel.endpoints);
      if (shared <= 0) continue;
      nestingCandidates.push({ stdRel, rel, shared });
    }
  }
  nestingCandidates.sort((a, b) => b.shared - a.shared || a.stdRel.idx - b.stdRel.idx || a.rel.idx - b.rel.idx);
  for (const candidate of nestingCandidates) {
    const { stdRel, rel } = candidate;
    if (matchedStdRel.has(stdRel.idx) || matchedStuRel.has(rel.idx)) continue;
    matchedStuRel.add(rel.idx);
    matchedStdRel.add(stdRel.idx);
    items.push({
      diffType: 'RELATION_NESTING',
      objectKind: 'RELATION',
      standardCode: stdRel.code,
      studentCode: rel.code,
      knowledgePoint: stdRel.typeCode,
      pattern: null,
      suggestion: '关系嵌套结构不一致（端点应引用子关系而非命题，或相反）',
      detail: `端点类型标准 ${stdRel.kindKey}，作答 ${rel.kindKey}`,
    });
  }

  for (const stdRel of stdRelations) {
    if (matchedStdRel.has(stdRel.idx)) continue;
    items.push({
      diffType: 'MISSING',
      objectKind: 'RELATION',
      standardCode: stdRel.code,
      studentCode: null,
      knowledgePoint: stdRel.typeCode,
      pattern: null,
      suggestion: '标准答案标出的关系未在作答中标注',
      detail: `标准关系 ${stdRel.code}（${stdRel.typeCode}）未被标注`,
    });
  }

  for (const stuRel of stuRelations) {
    if (matchedStuRel.has(stuRel.idx)) continue;
    items.push({
      diffType: 'EXTRA',
      objectKind: 'RELATION',
      standardCode: null,
      studentCode: stuRel.code,
      knowledgePoint: stuRel.typeCode,
      pattern: null,
      suggestion: '作答多出的关系（标准答案中无对应），请复核是否误标',
      detail: `作答关系 ${stuRel.code}（${stuRel.typeCode}）无标准对应`,
    });
  }

  /* ---------- 知识点汇总 ---------- */
  const knowledgeMap = new Map();
  for (const item of items) {
    const point = item.knowledgePoint === null || item.knowledgePoint === undefined ? 'UNCLASSIFIED' : item.knowledgePoint;
    if (!knowledgeMap.has(point)) {
      knowledgeMap.set(point, {
        knowledgePoint: point,
        kind: item.objectKind === 'RELATION' ? 'RELATION_TYPE' : 'ELEMENT_TYPE',
        count: 0,
        diffTypes: {},
      });
    }
    const entry = knowledgeMap.get(point);
    entry.count += 1;
    entry.diffTypes[item.diffType] = (entry.diffTypes[item.diffType] || 0) + 1;
  }

  return {
    blocking: false,
    judged: false,
    summary: {
      proposition: {
        standard: standardProps.length,
        student: studentProps.length,
        matched: matched.length,
        missing: unmatchedStandard.length,
        extra: unmatchedStudent.length,
      },
      relation: {
        standard: stdRelations.length,
        student: stuRelations.length,
        matched: relationMatchedCount,
        missing: items.filter((it) => it.objectKind === 'RELATION' && it.diffType === 'MISSING').length,
        extra: items.filter((it) => it.objectKind === 'RELATION' && it.diffType === 'EXTRA').length,
      },
    },
    items,
    knowledgePoints: Array.from(knowledgeMap.values()),
    alignment: {
      thetaMatch: MATCH_THETA,
      matchedPropositions: matched.map((pair) => ({
        standardCode: codeOf(standardProps[pair.i], 'p', pair.i),
        studentCode: codeOf(studentProps[pair.j], 'p', pair.j),
        iou: Number(pair.score.toFixed(4)),
      })),
    },
  };
}

/**
 * 把标准答案与作答映射为 `domain/granularity` 需要的版本注解形状（10% 差异度提示用）。
 * 作答侧关系端点 ref 映射到标准侧命题编号，便于结构对齐。
 *
 * @param {{propositions:any[], relations:any[]}} answer
 * @param {{propositions:any[], relations:any[]}} submission
 * @returns {{propositionVersions:any[], relationVersions:any[]|null}}
 */
function toGranularityVersions(answer, submission) {
  const toAnnotations = (list) =>
    (Array.isArray(list) ? list : [])
      .filter((p) => p && Number.isFinite(p.start) && Number.isFinite(p.end))
      .map((p) => ({
        start: p.start,
        end: p.end,
        primaryTypeId: p.primaryTypeId === undefined ? null : p.primaryTypeId,
        secondaryTypeId: p.secondaryTypeId === undefined ? null : p.secondaryTypeId,
      }));

  const stdProps = Array.isArray(answer && answer.propositions) ? answer.propositions : [];
  const stuProps = Array.isArray(submission && submission.propositions) ? submission.propositions : [];

  const { matched } = alignPropositions(stdProps, stuProps);
  const stuToStd = new Map();
  for (const pair of matched) {
    const stdCode =
      stdProps[pair.i].propCode === undefined || stdProps[pair.i].propCode === null
        ? `#${pair.i + 1}`
        : String(stdProps[pair.i].propCode);
    const stuCode =
      stuProps[pair.j].propCode === undefined || stuProps[pair.j].propCode === null
        ? `#${pair.j + 1}`
        : String(stuProps[pair.j].propCode);
    stuToStd.set(stuCode, stdCode);
  }

  const toRelationList = (relations, mapper) =>
    (Array.isArray(relations) ? relations : [])
      .filter((rel) => rel && typeof rel.typeCode === 'string')
      .map((rel, idx) => ({
        relCode: rel.relCode === undefined || rel.relCode === null ? `r${idx + 1}` : String(rel.relCode),
        typeCode: rel.typeCode,
        endpoints: normalizeEndpoints(rel, mapper),
      }));

  const stdRelations = toRelationList(answer && answer.relations, (ref) => String(ref));
  const stuRelations = toRelationList(submission && submission.relations, (ref) => {
    const mapped = stuToStd.get(String(ref));
    return mapped === undefined ? `unmatched:${String(ref)}` : mapped;
  });

  return {
    propositionVersions: [
      { versionId: 'standard', annotations: toAnnotations(stdProps) },
      { versionId: 'submission', annotations: toAnnotations(stuProps) },
    ],
    relationVersions:
      stdRelations.length === 0 && stuRelations.length === 0
        ? null
        : [
            { versionId: 'standard', relations: stdRelations },
            { versionId: 'submission', relations: stuRelations },
          ],
  };
}

module.exports = {
  buildMachineDiff,
  toGranularityVersions,
  MATCH_THETA,
  relationKey,
  relationEndpointKey,
};
