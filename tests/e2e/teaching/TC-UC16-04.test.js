'use strict';

/**
 * tests/e2e/teaching/TC-UC16-04.test.js —— TC-UC16-04 标准答案制定（TEACHER_NEW / REUSED_RESULT 版本化）
 *
 * 依据：设计 F6 / UC-16（标准答案制定，RID-F6-04/D-07）、BR-70/71/72/75、SRS B.1（标准答案/学生作答同构）、
 *      docs/specs/backend-modules.md §2.2(g)（POST …/answer-versions 入参/成功 DTO/bizCode 映射/裁剪口径：
 *      REUSED_RESULT 仅单题练习且区间原句按 BR-75 校验、只落 reused_from_task_document_id、不暴露标注人）、
 *      database/README.md §13（教学底座）、tests/helpers/teaching.js。
 *
 * 覆盖判据（HTTP + DB 双断言）：
 *   /1 TEACHER_NEW 确认标准答案：LOCKED 版本、命题/关系/端点（含 1 嵌套）落 teaching_*；再次确认 → versionNo 2、
 *      旧版本 SUPERSEDED、每题仅 1 个生效标准答案（uk_trs_item_effective）；审计 SUCCESS；
 *   /2 422 校验（空答案/越界/非原句/重叠/缺类型/类型不可标/空关系未声明/理由过短/关系类型非法/元数不符）
 *      → 不新增结果集/命题/关系 + 失败审计 FAILED；
 *   /3 REUSED_RESULT：复用生产已形成唯一关系集 #701（c_tc_uc12_final.sql）→ 5 命题/3 关系/7 端点（1 嵌套）、
 *      `source='REUSED_RESULT'`、`reused_from_task_document_id=42`、`sourceRef` 无标注人字段、生产表零变化；
 *   /4 REUSED_RESULT 边界 422（多题练习不支持/缺 uniqueRelationSetId/唯一关系集不存在）；
 *   /5 已发布/已归档练习不可再生成标准答案 → 409 `PRACTICE_PUBLISHED_FROZEN` / `PRACTICE_ARCHIVED`；
 *   /6 空关系声明（declareNoRelation + 理由 ≥10 字）→ 200 relationCount 0、teaching_relations 0 行。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createCaseHarness } = require('../../helpers/case');
const T = require('../../helpers/teaching');

const h = createCaseHarness();
const { A, ids } = h;

const P3_FINAL = ids.FIXTURE_FILES.P3_FINAL;

function sqlLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

before(() => h.start());
after(() => h.stop());

test('TC-UC16-04/1 TEACHER_NEW 标准答案版本：命题/关系/嵌套端点落库、再次确认 supersede、审计 SUCCESS', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const created = await T.createPractice(h, teacher);
    const practiceId = A.assertOkEnvelope(created.res).id;
    const itemId = created.data.items[0].id;

    let auditBase = await h.auditMaxId();
    const answer = await T.confirmStandardAnswer(h, teacher, practiceId, itemId);
    const data = A.assertOkEnvelope(answer.res);
    assert.equal(data.practiceId, practiceId);
    assert.equal(data.versionNo, 1);
    assert.equal(data.source, 'TEACHER_NEW');
    assert.equal(data.sourceRef, null);
    assert.equal(data.items.length, 1);
    assert.equal(data.items[0].itemId, itemId);
    assert.equal(data.items[0].versionNo, 1);
    assert.equal(data.items[0].propositionCount, 4);
    assert.equal(data.items[0].relationCount, 3);
    assert.equal(typeof data.items[0].resultSetId, 'number');

    // DB：结果集（LOCKED 生效标准答案）+ 命题 4 + 关系 3 + 端点 7（1 嵌套）
    const rs = await h.rows(
      'SELECT id, class_id, exercise_id, publication_id, item_id, result_kind, source, student_id, ' +
        'reused_from_task_document_id, version_no, attempt_no, status, confirmed_by, confirmed_at, submitted_at ' +
        'FROM teaching_result_sets WHERE exercise_id = ?',
      [practiceId],
    );
    assert.equal(rs.length, 1);
    assert.equal(Number(rs[0].id), data.items[0].resultSetId);
    assert.equal(Number(rs[0].class_id), ids.TEACHING.CLASS_A_ID);
    assert.equal(Number(rs[0].item_id), itemId);
    assert.equal(rs[0].result_kind, 'STANDARD_ANSWER');
    assert.equal(rs[0].source, 'TEACHER_NEW');
    assert.equal(rs[0].student_id, null);
    assert.equal(rs[0].reused_from_task_document_id, null);
    assert.equal(Number(rs[0].version_no), 1);
    assert.equal(rs[0].attempt_no, null);
    assert.equal(rs[0].status, 'LOCKED');
    assert.equal(Number(rs[0].confirmed_by), ids.TEACHING.TEACHER_A);
    assert.ok(rs[0].confirmed_at instanceof Date);
    assert.ok(rs[0].submitted_at instanceof Date, 'chk_trs_locked：LOCKED 须有 submitted_at');

    const props = await h.rows(
      'SELECT id, prop_code, text, primary_type_id, secondary_type_id, primary_code, secondary_code, start_index, end_index, source ' +
        'FROM teaching_propositions WHERE result_set_id = ? ORDER BY sort_order',
      [data.items[0].resultSetId],
    );
    assert.deepEqual(
      props.map((p) => [p.prop_code, Number(p.start_index), Number(p.end_index), Number(p.primary_type_id), p.source]),
      [
        ['p1', T.S1.start, T.S1.end, T.ELEMENT_TYPE.GF, 'TEACHER'],
        ['p2', T.S2.start, T.S2.end, T.ELEMENT_TYPE.GF, 'TEACHER'],
        ['p3', T.S3.start, T.S3.end, T.ELEMENT_TYPE.GM, 'TEACHER'],
        ['p4', T.S4.start, T.S4.end, T.ELEMENT_TYPE.SM, 'TEACHER'],
      ],
      '标准答案命题（propCode/区间/主类型/来源）应与入参一致',
    );
    assert.equal(props[0].text, T.S1.text, '命题文本应取临时副本原文切片');
    assert.equal(props[2].primary_code, 'GM');
    assert.equal(props[2].secondary_code, 'GM-L');
    assert.equal(props[3].secondary_code, 'SM-C');

    const rels = await h.rows(
      'SELECT id, rel_code, type_code, dedup_key, status, relation_type_id FROM teaching_relations WHERE result_set_id = ? ORDER BY id',
      [data.items[0].resultSetId],
    );
    assert.deepEqual(
      rels.map((r) => [r.rel_code, r.type_code, r.dedup_key, r.status]),
      [
        ['r1', 'S', 'S|PROPOSITION:p1|PROPOSITION:p2', 'ACTIVE'],
        ['r2', 'J', 'J|PROPOSITION:p3|PROPOSITION:p4|RELATION:r1', 'ACTIVE'],
        ['r3', 'M', 'M|PROPOSITION:p1|PROPOSITION:p4', 'ACTIVE'],
      ],
    );
    const relIdByCode = new Map(rels.map((r) => [r.rel_code, Number(r.id)]));

    const eps = await h.rows(
      'SELECT relation_id, ordinal, endpoint_role, endpoint_type, proposition_id, child_relation_id ' +
        'FROM teaching_relation_endpoints WHERE result_set_id = ? ORDER BY relation_id, ordinal',
      [data.items[0].resultSetId],
    );
    assert.equal(eps.length, 7, '标准答案端点应为 7 条（r1:2 + r2:3 + r3:2）');
    const nested = eps.filter((ep) => ep.endpoint_type === 'RELATION');
    assert.equal(nested.length, 1, '应恰有 1 条嵌套端点（r2 的第三端点 → 子关系 r1）');
    assert.equal(Number(nested[0].relation_id), relIdByCode.get('r2'));
    assert.equal(Number(nested[0].child_relation_id), relIdByCode.get('r1'));
    assert.equal(Number(nested[0].ordinal), 2);
    assert.equal(nested[0].endpoint_role, 'MEMBER');
    const propEndpoints = eps.filter((ep) => ep.endpoint_type === 'PROPOSITION');
    assert.equal(propEndpoints.length, 6);
    for (const ep of propEndpoints) assert.ok(ep.proposition_id !== null && ep.child_relation_id === null);
    // 有序关系 S 的端点角色 SOURCE/TARGET
    const r1Eps = eps.filter((ep) => Number(ep.relation_id) === relIdByCode.get('r1'));
    assert.deepEqual(
      r1Eps.map((ep) => [Number(ep.ordinal), ep.endpoint_role]),
      [
        [0, 'SOURCE'],
        [1, 'TARGET'],
      ],
    );

    const audits = await h.expectAuditDelta(auditBase, 1, '标准答案版本成功审计');
    A.assertAuditRow(audits[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.answer-version.create',
      result: 'SUCCESS',
    });
    assert.equal(audits[0].entity_type, 'teaching_answer_version');
    assert.equal(Number(audits[0].entity_id), data.items[0].resultSetId);

    // 再次确认 → versionNo 2；旧版本 SUPERSEDED；每题仅 1 个 LOCKED（effective_flag 生成列）
    auditBase = await h.auditMaxId();
    const second = await T.confirmStandardAnswer(h, teacher, practiceId, itemId);
    const data2 = A.assertOkEnvelope(second.res);
    assert.equal(data2.versionNo, 2);
    assert.equal(data2.items[0].versionNo, 2);
    const rsAll = await h.rows(
      'SELECT id, version_no, status FROM teaching_result_sets WHERE item_id = ? ORDER BY version_no',
      [itemId],
    );
    assert.deepEqual(
      rsAll.map((r) => [Number(r.version_no), r.status]),
      [
        [1, 'SUPERSEDED'],
        [2, 'LOCKED'],
      ],
      '重新确认标准答案应旧版本 SUPERSEDED + 新版本 LOCKED',
    );
    const lockedCount = await h.count('teaching_result_sets', "item_id = ? AND status = 'LOCKED'", [itemId]);
    assert.equal(lockedCount, 1, '每题仅允许 1 个生效标准答案（uk_trs_item_effective 兜底）');
    assert.equal(await h.count('teaching_propositions'), 8, '两版标准答案命题 4×2');
    assert.equal(await h.count('teaching_relations'), 6, '两版标准答案关系 3×2');
    await h.expectAuditDelta(auditBase, 1, '第二次标准答案版本审计');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-04/2 标准答案校验 422：空答案/越界/非原句/重叠/类型/空关系声明/关系结构 → 不落库 + FAILED 审计', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const created = await T.createPractice(h, teacher);
    const practiceId = A.assertOkEnvelope(created.res).id;
    const itemId = created.data.items[0].id;

    const goodProps = T.standardPropositions();
    const caseList = [
      {
        label: '空答案（propositions 为空）',
        body: { source: 'TEACHER_NEW', items: [{ itemId, propositions: [], relations: [] }] },
        bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
      },
      {
        label: '命题越界（end > textLengthUtf16）',
        body: {
          source: 'TEACHER_NEW',
          items: [{ itemId, propositions: [{ propCode: 'p1', start: 60, end: T.TEXT.length + 5, primaryTypeId: T.ELEMENT_TYPE.GF }] }],
        },
        bizCode: 'VALIDATION_OUT_OF_RANGE',
      },
      {
        label: '命题非原句（text 与切片不一致）',
        body: {
          source: 'TEACHER_NEW',
          items: [
            {
              itemId,
              propositions: [{ propCode: 'p1', start: T.S1.start, end: T.S1.end, text: '伪造的命题文本', primaryTypeId: T.ELEMENT_TYPE.GF }],
            },
          ],
        },
        bizCode: 'VALIDATION_NOT_VERBATIM',
      },
      {
        label: '命题区间重叠',
        body: {
          source: 'TEACHER_NEW',
          items: [
            {
              itemId,
              propositions: [
                { propCode: 'p1', start: T.S1.start, end: T.S1.end, primaryTypeId: T.ELEMENT_TYPE.GF },
                { propCode: 'p2', start: T.S1.start + 2, end: T.S1.end + 2, primaryTypeId: T.ELEMENT_TYPE.GF },
              ],
            },
          ],
        },
        bizCode: 'VALIDATION_OVERLAP',
      },
      {
        label: '缺主类型',
        body: {
          source: 'TEACHER_NEW',
          items: [{ itemId, propositions: [{ propCode: 'p1', start: T.S1.start, end: T.S1.end }] }],
        },
        bizCode: 'VALIDATION_TYPE_MISSING',
      },
      {
        label: '主类型不可标注（IS 非命题要素）',
        body: {
          source: 'TEACHER_NEW',
          items: [
            {
              itemId,
              propositions: [{ propCode: 'p1', start: T.S1.start, end: T.S1.end, primaryTypeId: T.ELEMENT_TYPE.NON_ANNOTATABLE_IS }],
            },
          ],
        },
        bizCode: 'VALIDATION_ELEMENT_TYPE_NOT_ALLOWED',
      },
      {
        label: '空关系未声明',
        body: {
          source: 'TEACHER_NEW',
          items: [{ itemId, propositions: goodProps, relations: [] }],
        },
        bizCode: 'VALIDATION_EMPTY_RELATION_NOT_DECLARED',
      },
      {
        label: '空关系声明理由过短',
        body: {
          source: 'TEACHER_NEW',
          items: [{ itemId, propositions: goodProps, relations: [], declareNoRelation: true, noRelationReason: '太短' }],
        },
        bizCode: 'VALIDATION_REASON_TOO_SHORT',
      },
      {
        label: '关系类型码不属指南版本',
        body: {
          source: 'TEACHER_NEW',
          items: [
            {
              itemId,
              propositions: goodProps,
              relations: [
                {
                  relCode: 'r1',
                  typeCode: 'X',
                  endpoints: [
                    { kind: 'PROPOSITION', ref: 'p1' },
                    { kind: 'PROPOSITION', ref: 'p2' },
                  ],
                },
              ],
            },
          ],
        },
        bizCode: 'VALIDATION_RELATION_TYPE_NOT_ALLOWED',
      },
      {
        label: '关系元数不符（S 元数应为 2）',
        body: {
          source: 'TEACHER_NEW',
          items: [
            {
              itemId,
              propositions: goodProps,
              relations: [
                {
                  relCode: 'r1',
                  typeCode: 'S',
                  endpoints: [
                    { kind: 'PROPOSITION', ref: 'p1' },
                    { kind: 'PROPOSITION', ref: 'p2' },
                    { kind: 'PROPOSITION', ref: 'p3' },
                  ],
                },
              ],
            },
          ],
        },
        bizCode: 'VALIDATION_ARITY_INVALID',
      },
      {
        label: '关系端点引用不存在的命题',
        body: {
          source: 'TEACHER_NEW',
          items: [
            {
              itemId,
              propositions: goodProps,
              relations: [
                {
                  relCode: 'r1',
                  typeCode: 'S',
                  endpoints: [
                    { kind: 'PROPOSITION', ref: 'p1' },
                    { kind: 'PROPOSITION', ref: 'pX' },
                  ],
                },
              ],
            },
          ],
        },
        bizCode: 'VALIDATION_ENDPOINT_INVALID',
      },
    ];

    for (const c of caseList) {
      const auditBase = await h.auditMaxId();
      const res = await h.request({
        method: 'POST',
        path: `/teaching/practices/${practiceId}/answer-versions`,
        token: teacher,
        body: c.body,
      });
      const data = A.assertErrorEnvelope(res, { status: 422, bizCode: c.bizCode });
      assert.ok(Array.isArray(data.issues) && data.issues.length > 0, `${c.label}：422 data 应含 issues[]`);
      assert.equal(data.issues[0].bizCode, c.bizCode, `${c.label}：顶层 bizCode 应等于 issues[0].bizCode`);
      const rows = await h.expectAuditDelta(auditBase, 1, `${c.label} 失败审计`);
      A.assertAuditRow(rows[0], {
        eventType: 'MEMBER_PERMISSION',
        action: 'teaching.answer-version.create',
        result: 'FAILED',
      });
      assert.equal(await h.count('teaching_result_sets'), 0, `${c.label}：校验失败不得落结果集`);
      assert.equal(await h.count('teaching_propositions'), 0, `${c.label}：校验失败不得落命题`);
      assert.equal(await h.count('teaching_relations'), 0, `${c.label}：校验失败不得落关系`);
    }
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-04/3 REUSED_RESULT：复用生产已形成唯一关系集 #701（5 命题/3 关系/7 端点含 1 嵌套）、生产表零变化', async () => {
  await h.setupTeaching({ productionFixtures: [P3_FINAL] });
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);

    // 夹具口径：c_tc_uc12_final.sql 的 unique_propositions.text 为占位「命题一…五」，与 documents #1 原文切片不一致；
    // 按 BR-75（区间/原句一致）以 TC 专有参数化 SQL 把 5 条唯一命题文本回填为文书原文切片（与 backend §10.3 自检同口径）。
    const [doc] = await h.rows('SELECT id, source_text, text_length_utf16 FROM documents WHERE id = ?', [ids.MAIN.DOCUMENT_ID]);
    assert.equal(doc.source_text.length, ids.LEGACY_TEXT.TEXT_LENGTH_UTF16);
    assert.equal(Number(doc.text_length_utf16), ids.LEGACY_TEXT.TEXT_LENGTH_UTF16);
    const upRows = await h.rows(
      'SELECT id, prop_code, start_index, end_index FROM unique_propositions WHERE unique_proposition_set_id = ? ORDER BY sort_order',
      [ids.MAIN.PROPOSITION_SET_ID],
    );
    assert.equal(upRows.length, 5);
    for (const row of upRows) {
      const slice = doc.source_text.slice(Number(row.start_index), Number(row.end_index));
      await h.applySql(`UPDATE unique_propositions SET text = ${sqlLiteral(slice)} WHERE id = ${Number(row.id)}`);
    }

    // 记录生产表快照（复用前后不得变化；夹具终态已含幂等行 K1 1 条）
    const productionBefore = await T.productionTableCounts(h);
    const idemBefore = await h.count('idempotency_records');
    assert.equal(idemBefore, 1, 'c_tc_uc12_final 夹具应含幂等终态 K1 1 行');

    // 单题练习：临时副本原文 = documents #1 source_text（33 码元）
    const created = await T.createPractice(h, teacher, {
      title: '复用生产结果的单题练习',
      items: [{ sourceText: doc.source_text, itemType: 'FULL', suggestedSeconds: 600 }],
    });
    const createdData = A.assertOkEnvelope(created.res);
    const practiceId = createdData.id;
    const itemId = createdData.items[0].id;
    assert.equal(createdData.items[0].textLengthUtf16, doc.source_text.length);

    const auditBase = await h.auditMaxId();
    const answer = await h.request({
      method: 'POST',
      path: `/teaching/practices/${practiceId}/answer-versions`,
      token: teacher,
      body: { source: 'REUSED_RESULT', uniqueRelationSetId: ids.P3.UNIQUE_RELATION_SET_ID },
    });
    const data = A.assertOkEnvelope(answer);
    assert.equal(data.practiceId, practiceId);
    assert.equal(data.versionNo, 1);
    assert.equal(data.source, 'REUSED_RESULT');
    assert.deepEqual(Object.keys(data.sourceRef).sort(), ['taskDocumentId', 'uniquePropositionSetId', 'uniqueRelationSetId']);
    assert.deepEqual(data.sourceRef, {
      uniqueRelationSetId: ids.P3.UNIQUE_RELATION_SET_ID,
      uniquePropositionSetId: ids.MAIN.PROPOSITION_SET_ID,
      taskDocumentId: ids.MAIN.TASK_DOCUMENT_ID,
    });
    assert.equal(data.items.length, 1);
    assert.equal(data.items[0].itemId, itemId);
    assert.equal(data.items[0].versionNo, 1);
    assert.equal(data.items[0].propositionCount, 5);
    assert.equal(data.items[0].relationCount, 3);
    const serialized = JSON.stringify(answer.body);
    assert.ok(!/annotator/i.test(serialized), 'REUSED_RESULT 响应不得暴露标注人信息（RID-F6-04）');

    // DB：教学结果集（REUSED_RESULT + reused_from_task_document_id=42）
    const rs = await h.rows(
      'SELECT id, result_kind, source, reused_from_task_document_id, version_no, status, confirmed_by, confirmed_at ' +
        'FROM teaching_result_sets WHERE exercise_id = ?',
      [practiceId],
    );
    assert.equal(rs.length, 1);
    assert.equal(Number(rs[0].id), data.items[0].resultSetId);
    assert.equal(rs[0].result_kind, 'STANDARD_ANSWER');
    assert.equal(rs[0].source, 'REUSED_RESULT');
    assert.equal(Number(rs[0].reused_from_task_document_id), ids.MAIN.TASK_DOCUMENT_ID);
    assert.equal(Number(rs[0].version_no), 1);
    assert.equal(rs[0].status, 'LOCKED');
    assert.equal(Number(rs[0].confirmed_by), ids.TEACHING.TEACHER_A);
    assert.ok(rs[0].confirmed_at instanceof Date);

    // 教学命题 5（文本=文书切片，来源 REUSED_RESULT）
    const props = await h.rows(
      'SELECT id, prop_code, text, primary_type_id, secondary_type_id, start_index, end_index, source ' +
        'FROM teaching_propositions WHERE result_set_id = ? ORDER BY sort_order',
      [data.items[0].resultSetId],
    );
    assert.deepEqual(
      props.map((p) => [p.prop_code, Number(p.start_index), Number(p.end_index), p.source]),
      [
        ['p1', 0, 5, 'REUSED_RESULT'],
        ['p2', 5, 10, 'REUSED_RESULT'],
        ['p3', 10, 15, 'REUSED_RESULT'],
        ['p4', 15, 20, 'REUSED_RESULT'],
        ['p5', 20, 25, 'REUSED_RESULT'],
      ],
    );
    for (const p of props) {
      assert.equal(p.text, doc.source_text.slice(Number(p.start_index), Number(p.end_index)));
    }
    assert.deepEqual(
      props.map((p) => Number(p.primary_type_id)),
      [1, 1, 2, 1, 3],
    );

    // 教学关系 3（r1 S / r2 A 嵌套 / r3 J）+ 端点 7（1 嵌套）
    const rels = await h.rows(
      'SELECT id, rel_code, type_code, dedup_key FROM teaching_relations WHERE result_set_id = ? ORDER BY id',
      [data.items[0].resultSetId],
    );
    assert.deepEqual(
      rels.map((r) => [r.rel_code, r.type_code, r.dedup_key]),
      [
        ['r1', 'S', 'S|PROPOSITION:p1|PROPOSITION:p2'],
        ['r2', 'A', 'A|PROPOSITION:p3|RELATION:r1'],
        ['r3', 'J', 'J|PROPOSITION:p2|PROPOSITION:p4|PROPOSITION:p5'],
      ],
    );
    const relIdByCode = new Map(rels.map((r) => [r.rel_code, Number(r.id)]));
    const eps = await h.rows(
      'SELECT relation_id, ordinal, endpoint_role, endpoint_type, proposition_id, child_relation_id ' +
        'FROM teaching_relation_endpoints WHERE result_set_id = ? ORDER BY relation_id, ordinal',
      [data.items[0].resultSetId],
    );
    assert.equal(eps.length, 7, '复用终态端点应为 7 条');
    const nested = eps.filter((ep) => ep.endpoint_type === 'RELATION');
    assert.equal(nested.length, 1);
    assert.equal(Number(nested[0].relation_id), relIdByCode.get('r2'));
    assert.equal(Number(nested[0].child_relation_id), relIdByCode.get('r1'));
    assert.equal(Number(nested[0].ordinal), 1);

    // 生产表零变化（复用只读生产结果、只写 teaching_*）
    const productionAfter = await T.productionTableCounts(h);
    assert.deepEqual(
      productionAfter,
      productionBefore,
      `复用生产结果不应改写任何生产表（before=${JSON.stringify(productionBefore)}）`,
    );
    assert.equal(await h.count('unique_relation_sets'), 1, '唯一关系集应仍只有 #701 一行');
    assert.equal(await h.count('unique_relations'), 3);
    assert.equal(await h.count('unique_relation_endpoints'), 7);
    assert.equal(await h.count('idempotency_records'), idemBefore, '标准答案版本不走幂等表（复用前后幂等行数不变）');

    const audits = await h.expectAuditDelta(auditBase, 1, 'REUSED_RESULT 标准答案版本审计');
    A.assertAuditRow(audits[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.answer-version.create',
      result: 'SUCCESS',
    });

    // 教师详情：standardAnswers 可见（5 命题 / 3 关系 / reusedFromTaskDocumentId 42），无标注人字段
    const detail = await h.request({ method: 'GET', path: `/teaching/practices/${practiceId}`, token: teacher });
    const detailData = A.assertOkEnvelope(detail);
    assert.equal(detailData.standardAnswers.length, 1);
    assert.equal(detailData.standardAnswers[0].source, 'REUSED_RESULT');
    assert.equal(detailData.standardAnswers[0].status, 'LOCKED');
    assert.equal(detailData.standardAnswers[0].reusedFromTaskDocumentId, ids.MAIN.TASK_DOCUMENT_ID);
    assert.equal(detailData.standardAnswers[0].propositions.length, 5);
    assert.equal(detailData.standardAnswers[0].relations.length, 3);
    assert.ok(!/annotator/i.test(JSON.stringify(detail.body)), '详情不得暴露复用结果的标注人信息');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-04/4 REUSED_RESULT 边界 422：多题不支持 / 缺 uniqueRelationSetId / 关系集不存在', async () => {
  await h.setupTeaching({ productionFixtures: [P3_FINAL] });
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);

    // 多题练习 → 422 VALIDATION_ACTION_NOT_ALLOWED（复用仅支持单题）
    const multi = await T.createPractice(h, teacher, {
      title: '多题练习（复用应被拒）',
      items: [T.itemInput(), { sourceText: T.SEGMENTS.S1.text }],
    });
    const multiData = A.assertOkEnvelope(multi.res);
    let auditBase = await h.auditMaxId();
    const multiRes = await h.request({
      method: 'POST',
      path: `/teaching/practices/${multiData.id}/answer-versions`,
      token: teacher,
      body: { source: 'REUSED_RESULT', uniqueRelationSetId: ids.P3.UNIQUE_RELATION_SET_ID },
    });
    const multiErr = A.assertErrorEnvelope(multiRes, { status: 422, bizCode: 'VALIDATION_ACTION_NOT_ALLOWED' });
    assert.equal(multiErr.issues[0].field, 'source');
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.answer-version.create',
      result: 'FAILED',
    });
    assert.equal(await h.count('teaching_result_sets'), 0);

    // 单题练习但缺 uniqueRelationSetId → 422 VALIDATION_REQUIRED_FIELD_MISSING
    const single = await T.createPractice(h, teacher, { title: '单题练习（缺关系集 id）' });
    const singleData = A.assertOkEnvelope(single.res);
    auditBase = await h.auditMaxId();
    const missingId = await h.request({
      method: 'POST',
      path: `/teaching/practices/${singleData.id}/answer-versions`,
      token: teacher,
      body: { source: 'REUSED_RESULT' },
    });
    const missingErr = A.assertErrorEnvelope(missingId, {
      status: 422,
      bizCode: 'VALIDATION_REQUIRED_FIELD_MISSING',
    });
    assert.equal(missingErr.issues[0].field, 'uniqueRelationSetId');
    await h.expectAuditDelta(auditBase, 1);
    assert.equal(await h.count('teaching_result_sets'), 0);

    // 唯一关系集不存在 → 422 VALIDATION_TARGET_UNKNOWN
    auditBase = await h.auditMaxId();
    const unknown = await h.request({
      method: 'POST',
      path: `/teaching/practices/${singleData.id}/answer-versions`,
      token: teacher,
      body: { source: 'REUSED_RESULT', uniqueRelationSetId: 999999 },
    });
    const unknownErr = A.assertErrorEnvelope(unknown, { status: 422, bizCode: 'VALIDATION_TARGET_UNKNOWN' });
    assert.equal(unknownErr.issues[0].field, 'uniqueRelationSetId');
    await h.expectAuditDelta(auditBase, 1);
    assert.equal(await h.count('teaching_result_sets'), 0);

    // 仅使用 FORMED 结果集：已被取代（SUPERSEDED）的唯一关系集不可复用 → 422 VALIDATION_TARGET_UNKNOWN
    await h.applySql("UPDATE unique_relation_sets SET status = 'SUPERSEDED' WHERE id = 701");
    auditBase = await h.auditMaxId();
    const superseded = await h.request({
      method: 'POST',
      path: `/teaching/practices/${singleData.id}/answer-versions`,
      token: teacher,
      body: { source: 'REUSED_RESULT', uniqueRelationSetId: ids.P3.UNIQUE_RELATION_SET_ID },
    });
    const supersededErr = A.assertErrorEnvelope(superseded, { status: 422, bizCode: 'VALIDATION_TARGET_UNKNOWN' });
    assert.equal(supersededErr.issues[0].reason, 'RESULT_NOT_ADJUDICATED');
    await h.expectAuditDelta(auditBase, 1);
    assert.equal(await h.count('teaching_result_sets'), 0);
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-04/5 已发布 / 已归档练习不可再生成标准答案 → 409 PRACTICE_PUBLISHED_FROZEN / PRACTICE_ARCHIVED', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);

    // 已发布（PUBLISHED）→ 409 PRACTICE_PUBLISHED_FROZEN（改题须先下架）
    const published = await T.setupPublishedPractice(h, teacher, { title: '已发布练习（标准答案冻结）' }, 'PUB-FREEZE-1');
    let auditBase = await h.auditMaxId();
    const frozen = await T.confirmStandardAnswer(h, teacher, published.practiceId, published.itemId);
    A.assertErrorEnvelope(frozen.res, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'PRACTICE_PUBLISHED_FROZEN', status: 'PUBLISHED' },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.answer-version.create',
      result: 'DENIED',
    });
    assert.equal(await h.count('teaching_result_sets'), 1, '已发布练习的标准答案不得新增版本');

    // 已归档（ARCHIVED）→ 409 PRACTICE_ARCHIVED（归档后全部写操作阻断）
    const draft = await T.createPractice(h, teacher, { title: '归档练习（标准答案阻断）' });
    const draftData = A.assertOkEnvelope(draft.res);
    const archive = await h.request({
      method: 'POST',
      path: `/teaching/practices/${draftData.id}/archive`,
      token: teacher,
    });
    const archiveData = A.assertOkEnvelope(archive);
    assert.equal(archiveData.status, 'ARCHIVED');
    auditBase = await h.auditMaxId();
    const archived = await T.confirmStandardAnswer(h, teacher, draftData.id, draftData.items[0].id);
    A.assertErrorEnvelope(archived.res, {
      status: 409,
      bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED',
      dataIncludes: { reason: 'PRACTICE_ARCHIVED', status: 'ARCHIVED' },
    });
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.answer-version.create',
      result: 'DENIED',
    });
    assert.equal(await h.count('teaching_result_sets'), 1, '归档练习不得落标准答案');
  } finally {
    await h.cleanup();
  }
});

test('TC-UC16-04/6 空关系声明：declareNoRelation + 理由 ≥10 字 → 200 relationCount 0、teaching_relations 0 行', async () => {
  await h.setupTeaching();
  try {
    const teacher = await h.loginAs(ids.TEACHING.TEACHER_A);
    const created = await T.createPractice(h, teacher, {
      title: '仅命题题型练习（空关系声明）',
      items: [T.itemInput({ itemType: 'PROPOSITION_ONLY' })],
    });
    const createdData = A.assertOkEnvelope(created.res);
    const practiceId = createdData.id;
    const itemId = createdData.items[0].id;

    const reason = '本题仅要求识别命题，不设关系标注';
    const auditBase = await h.auditMaxId();
    const answer = await h.request({
      method: 'POST',
      path: `/teaching/practices/${practiceId}/answer-versions`,
      token: teacher,
      body: {
        source: 'TEACHER_NEW',
        items: [
          {
            itemId,
            propositions: [
              { propCode: 'p1', start: T.S1.start, end: T.S1.end, primaryTypeId: T.ELEMENT_TYPE.GF },
              { propCode: 'p2', start: T.S2.start, end: T.S2.end, primaryTypeId: T.ELEMENT_TYPE.GF },
            ],
            relations: [],
            declareNoRelation: true,
            noRelationReason: reason,
          },
        ],
      },
    });
    const data = A.assertOkEnvelope(answer);
    assert.equal(data.items[0].propositionCount, 2);
    assert.equal(data.items[0].relationCount, 0);

    const rs = await h.rows('SELECT id FROM teaching_result_sets WHERE exercise_id = ?', [practiceId]);
    assert.equal(rs.length, 1);
    assert.equal(await h.count('teaching_propositions', 'result_set_id = ?', [rs[0].id]), 2);
    assert.equal(await h.count('teaching_relations', 'result_set_id = ?', [rs[0].id]), 0, '空关系声明不应落 teaching_relations');
    assert.equal(await h.count('teaching_relation_endpoints', 'result_set_id = ?', [rs[0].id]), 0);
    A.assertAuditRow((await h.expectAuditDelta(auditBase, 1))[0], {
      eventType: 'MEMBER_PERMISSION',
      action: 'teaching.answer-version.create',
      result: 'SUCCESS',
    });
  } finally {
    await h.cleanup();
  }
});
