/**
 * 旧标注数据回归（T3 验收 / FE-Q4、DB-Q4、spec §6 字符索引验证点 3）
 *
 * 夹具：db-migration 交付的脱敏合成样例 `database/fixtures/legacy-docs.sample.json`
 * （owner=db，前端只读，不连库、不写 SQL、不依赖 DB 视图结构）。
 * 结构：`{_meta, documents[]}`；文书字段 `documentId/docCode/title/taskId/taskDocumentId/docState/
 * sourceText/textLengthUtf16/reasonStart/reasonEnd/propositions[]/relations[]/knownDrift[]`；
 * 命题 `{propCode,text,primaryCode,secondaryCode,startIndex,endIndex,sortOrder}`；
 * 关系 `{relCode,typeCode,dedupKey,endpoints[{ordinal,endpointRole,endpointType,ref}]}`。
 * 覆盖 3 类：普通多段 / 含 emoji 与增补平面字符 / 连续空行与连续空格。
 *
 * 断言口径（UTF-16 码元闭开区间 [start,end)）：
 * - `utf16Length(sourceText) === textLengthUtf16`；含代理对时码元数 > 码点数；
 * - 裁判理由区间合法且切片原样保留空白（不做 trim / 空白压缩）；
 * - 每条旧命题 `sourceText.slice(startIndex,endIndex) === text`（含 emoji 跨代理对）、
 *   `endIndex - startIndex === text.length`、两两不重叠、propCode 唯一、sortOrder 升序；
 * - 关系结构可读：relCode 唯一、端点 ref 可在同文书 propCode/relCode 中解析（含嵌套 RELATION 端点）、
 *   dedupKey 首段与 typeCode 一致且各段与端点 ref 集合一致。
 *
 * 已知漂移：`_meta.knownDrift` 与各文书 `knownDrift` 为夹具维护方（db-migration）的说明项
 * （R-DB-01 已裁决 [4,13)、reason_text 不落库、旧 final 只读、dedupKey 格式、嵌套端点、空白原样保留）；
 * 其中切片类项已在本文件硬断言通过（当前 0 漂移）；仍需真机验证的 DOM 渲染偏移漂移以 `test.todo` 登记
 * （未修、未验证，不写成通过）。
 *
 * 注意：**不断言“命题区间落在裁判理由区间内”**——本夹具部分命题（如 SAMPLE-A p4 [40,56)、
 * SAMPLE-C p3/p4）落在 reasonStart/reasonEnd 之外（旧数据结构形态）；该约束只适用于新标注流程（E03 校验）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { utf16Length, sliceByRange, isValidRange, rangesOverlap } from '../domain/charIndex.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/** 夹具查找顺序：db 交付位置优先，其次 frontend 内转入的副本 */
export const FIXTURE_CANDIDATES = [
  path.resolve(here, '..', '..', 'database', 'fixtures', 'legacy-docs.sample.json'),
  path.join(here, 'fixtures', 'legacy-docs.sample.json'),
  path.join(here, 'legacy-docs.sample.json')
];

export const fixturePath = FIXTURE_CANDIDATES.find(candidate => fs.existsSync(candidate)) || null;

const fixture = fixturePath ? JSON.parse(fs.readFileSync(fixturePath, 'utf8')) : null;
const meta = (fixture && fixture._meta) || {};
const documents = fixture && Array.isArray(fixture.documents) ? fixture.documents : [];

/** 代理对（增补平面字符，占 2 个 UTF-16 码元） */
const SURROGATE_PAIR = /[\uD800-\uDBFF][\uDC00-\uDFFF]/;

function labelOf(doc, index) {
  return doc.docCode || doc.title || `document#${doc.documentId === undefined ? index + 1 : doc.documentId}`;
}

/** 兼容 `startIndex/endIndex`（本次夹具字段名）与 `start/end` 两种写法 */
function rangeOf(proposition) {
  const start = typeof proposition.startIndex === 'number' ? proposition.startIndex : proposition.start;
  const end = typeof proposition.endIndex === 'number' ? proposition.endIndex : proposition.end;
  return { start, end };
}

function reasonRangeOf(doc) {
  return { start: doc.reasonStart, end: doc.reasonEnd };
}

/* ------------------------------------------------------------------ 夹具可用性 */

test('夹具可读且字段结构完整（database/fixtures/legacy-docs.sample.json）', () => {
  assert.ok(
    fixturePath,
    `夹具缺失，已查找：${FIXTURE_CANDIDATES.join('、')}；应由 db-migration 交付（DB-Q4/FE-Q4）`
  );
  assert.ok(fixture && typeof fixture === 'object', '夹具应为 JSON 对象');
  assert.ok(Array.isArray(meta.knownDrift) && meta.knownDrift.length > 0, '_meta.knownDrift 应列出已知漂移说明');
  assert.ok(documents.length >= 3, `应覆盖 3 类样例，实际 ${documents.length} 份`);

  documents.forEach((doc, index) => {
    const label = labelOf(doc, index);
    assert.equal(typeof doc.docCode, 'string', `${label} 缺 docCode`);
    assert.equal(typeof doc.sourceText, 'string', `${label} 缺 sourceText`);
    assert.equal(typeof doc.textLengthUtf16, 'number', `${label} 缺 textLengthUtf16`);
    assert.ok(Array.isArray(doc.propositions) && doc.propositions.length > 0, `${label} 应至少含 1 条旧命题`);
    assert.ok(Array.isArray(doc.relations), `${label} 的 relations 应为数组`);
    assert.ok(Array.isArray(doc.knownDrift), `${label} 的 knownDrift 应为数组（可为空）`);
  });
});

test('夹具覆盖 3 类文书：普通多段 / 含代理对 / 含连续空行与连续空格', () => {
  const withSurrogate = documents.filter(doc => SURROGATE_PAIR.test(doc.sourceText));
  const withBlankRun = documents.filter(doc => /\n{3,}| {2,}/.test(doc.sourceText));
  const plain = documents.filter(doc => !SURROGATE_PAIR.test(doc.sourceText) && !/\n{3,}| {2,}/.test(doc.sourceText));

  assert.ok(withSurrogate.length >= 1, '应含至少 1 份含 emoji/增补平面字符的文书');
  assert.ok(withBlankRun.length >= 1, '应含至少 1 份含连续空行/连续空格的文书');
  assert.ok(plain.length >= 1, '应含至少 1 份普通多段文书');
});

/* ------------------------------------------------------------------ UTF-16 长度 */

test('utf16Length 与 textLengthUtf16 一致；含代理对时码元数多于码点数', () => {
  documents.forEach((doc, index) => {
    const label = labelOf(doc, index);
    const sourceText = doc.sourceText;
    assert.equal(utf16Length(sourceText), sourceText.length, `${label} utf16Length 应等于 String.length`);
    assert.equal(
      utf16Length(sourceText),
      doc.textLengthUtf16,
      `${label} sourceText 的 UTF-16 码元数应等于 textLengthUtf16`
    );

    const codePointLength = Array.from(sourceText).length; // 仅用于证明两者差异，不用于索引换算
    if (SURROGATE_PAIR.test(sourceText)) {
      assert.ok(
        utf16Length(sourceText) > codePointLength,
        `${label} 含代理对时码元数应大于码点数（实际 ${utf16Length(sourceText)} vs ${codePointLength}）`
      );
    } else {
      assert.equal(utf16Length(sourceText), codePointLength, `${label} 无代理对时码元数应等于码点数`);
    }
  });
});

/* ------------------------------------------------------------------ 裁判理由区间 */

test('裁判理由区间合法，切片与 sourceText.slice 严格一致且原样保留空白', () => {
  documents.forEach((doc, index) => {
    const label = labelOf(doc, index);
    const textLength = utf16Length(doc.sourceText);
    const reasonRange = reasonRangeOf(doc);

    assert.equal(
      isValidRange(reasonRange, textLength),
      true,
      `${label} 裁判理由区间 ${JSON.stringify(reasonRange)} 应在 [0,${textLength}) 内且 start<end`
    );

    const derived = sliceByRange(doc.sourceText, reasonRange);
    assert.equal(
      derived,
      doc.sourceText.slice(reasonRange.start, reasonRange.end),
      `${label} 理由切片应与原生 slice 一致（reason_text 不落库、由 slice 派生）`
    );
    assert.equal(utf16Length(derived), reasonRange.end - reasonRange.start, `${label} 理由切片码元数应等于区间长度`);
    // 不得 trim 或折叠空白（连续空行/连续空格原样保留）
    assert.equal(
      derived,
      doc.sourceText.substring(reasonRange.start, reasonRange.end),
      `${label} 理由切片不得做 trim/空白压缩`
    );
  });
});

/* ------------------------------------------------------------------ 命题切片回环 */

test('每条旧命题：区间合法、slice 回环一致、码元数一致、互不重叠、propCode 唯一、sortOrder 升序', () => {
  const mismatches = [];
  let checked = 0;

  documents.forEach((doc, index) => {
    const label = labelOf(doc, index);
    const textLength = utf16Length(doc.sourceText);
    const propositions = doc.propositions;

    const codes = propositions.map(p => p.propCode);
    assert.equal(new Set(codes).size, codes.length, `${label} propCode 应唯一：${codes.join(',')}`);

    const sortOrders = propositions.map(p => p.sortOrder).filter(n => typeof n === 'number');
    if (sortOrders.length === propositions.length) {
      const sorted = [...sortOrders].sort((a, b) => a - b);
      assert.deepEqual(sortOrders, sorted, `${label} sortOrder 应升序：${sortOrders.join(',')}`);
    }

    propositions.forEach(proposition => {
      const range = rangeOf(proposition);
      const propLabel = `${label} 命题 ${proposition.propCode}`;
      assert.equal(
        isValidRange(range, textLength),
        true,
        `${propLabel} 区间 ${JSON.stringify(range)} 应满足 0<=start<end<=${textLength}`
      );

      const actual = sliceByRange(doc.sourceText, range);
      assert.equal(utf16Length(actual), range.end - range.start, `${propLabel} 切片码元数应等于区间长度`);
      assert.equal(
        utf16Length(proposition.text),
        range.end - range.start,
        `${propLabel} text 码元数应等于区间长度`
      );
      if (actual !== proposition.text) {
        mismatches.push({ label: propLabel, range, expected: proposition.text, actual });
      }
      checked += 1;
    });

    for (let i = 0; i < propositions.length; i += 1) {
      for (let j = i + 1; j < propositions.length; j += 1) {
        const a = rangeOf(propositions[i]);
        const b = rangeOf(propositions[j]);
        assert.equal(
          rangesOverlap(a, b),
          false,
          `${label} 命题 ${propositions[i].propCode} 与 ${propositions[j].propCode} 区间重叠：${JSON.stringify([a, b])}`
        );
      }
    }
  });

  assert.ok(checked > 0, '夹具应至少含 1 条旧命题');
  assert.deepEqual(
    mismatches,
    [],
    `旧命题切片回环失败（与夹具 text 不一致，需按 _meta.knownDrift 登记并改 test.todo）：${JSON.stringify(mismatches)}`
  );
});

test('含 emoji/增补平面字符的命题按 UTF-16 码元正确切片（跨代理对）', () => {
  const docsWithSurrogate = documents.filter(doc => doc.propositions.some(p => SURROGATE_PAIR.test(p.text || '')));
  assert.ok(docsWithSurrogate.length >= 1, '夹具应含至少 1 条含代理对的旧命题');

  docsWithSurrogate.forEach((doc, index) => {
    const label = labelOf(doc, index);
    doc.propositions
      .filter(p => SURROGATE_PAIR.test(p.text || ''))
      .forEach(proposition => {
        const range = rangeOf(proposition);
        const actual = sliceByRange(doc.sourceText, range);
        assert.equal(actual, proposition.text, `${label} 命题 ${proposition.propCode} 应跨代理对精确切片`);
        assert.ok(
          utf16Length(proposition.text) > Array.from(proposition.text).length,
          `${label} 命题 ${proposition.propCode} 的码元数应大于码点数（证明按 UTF-16 计数）`
        );
      });
  });
});

/* ------------------------------------------------------------------ 关系结构可读性 */

test('关系结构可读：relCode 唯一、端点 ref 可解析（含嵌套 RELATION 端点）、dedupKey 与 typeCode/端点一致', () => {
  const ENDPOINT_TYPES = ['PROPOSITION', 'RELATION'];
  const ENDPOINT_ROLES = ['SOURCE', 'TARGET', 'MEMBER'];
  let checkedRelations = 0;
  let checkedNested = 0;

  documents.forEach((doc, index) => {
    const label = labelOf(doc, index);
    const propCodes = new Set(doc.propositions.map(p => p.propCode));
    const relations = doc.relations || [];
    const relCodes = relations.map(r => r.relCode);
    assert.equal(new Set(relCodes).size, relCodes.length, `${label} relCode 应唯一：${relCodes.join(',')}`);
    const relCodeSet = new Set(relCodes);

    relations.forEach(relation => {
      const relLabel = `${label} 关系 ${relation.relCode}`;
      assert.equal(typeof relation.typeCode, 'string', `${relLabel} 缺 typeCode`);
      assert.ok(['S', 'A', 'M', 'J', 'I'].includes(relation.typeCode), `${relLabel} typeCode 非法：${relation.typeCode}`);
      assert.ok(
        Array.isArray(relation.endpoints) && relation.endpoints.length >= 2,
        `${relLabel} 应至少 2 个端点`
      );

      const endpointRefs = [];
      relation.endpoints.forEach(endpoint => {
        assert.ok(ENDPOINT_TYPES.includes(endpoint.endpointType), `${relLabel} endpointType 非法：${endpoint.endpointType}`);
        assert.ok(ENDPOINT_ROLES.includes(endpoint.endpointRole), `${relLabel} endpointRole 非法：${endpoint.endpointRole}`);
        assert.equal(typeof endpoint.ordinal, 'number', `${relLabel} 端点缺 ordinal`);
        assert.equal(typeof endpoint.ref, 'string', `${relLabel} 端点缺 ref`);
        endpointRefs.push(endpoint.ref);

        if (endpoint.endpointType === 'PROPOSITION') {
          assert.ok(
            propCodes.has(endpoint.ref),
            `${relLabel} 的命题端点 ref=${endpoint.ref} 应能在同文书 propCode 中解析`
          );
        } else {
          checkedNested += 1;
          assert.ok(
            relCodeSet.has(endpoint.ref),
            `${relLabel} 的嵌套关系端点 ref=${endpoint.ref} 应能在同文书 relCode 中解析（child_relation_id）`
          );
          assert.notEqual(endpoint.ref, relation.relCode, `${relLabel} 不应自引用（自引用禁止）`);
        }
      });

      const ordinals = relation.endpoints.map(e => e.ordinal);
      assert.equal(new Set(ordinals).size, ordinals.length, `${relLabel} 端点 ordinal 应唯一`);
      assert.equal(new Set(endpointRefs).size, endpointRefs.length, `${relLabel} 端点 ref 不应重复`);

      if (typeof relation.dedupKey === 'string') {
        const segments = relation.dedupKey.split('|');
        assert.equal(segments[0], relation.typeCode, `${relLabel} dedupKey 首段应与 typeCode 一致：${relation.dedupKey}`);
        assert.deepEqual(
          [...segments.slice(1)].sort(),
          [...endpointRefs].sort(),
          `${relLabel} dedupKey 各段应与端点 ref 集合一致：${relation.dedupKey} vs ${endpointRefs.join(',')}`
        );
      }
      checkedRelations += 1;
    });
  });

  assert.ok(checkedRelations > 0, '夹具应至少含 1 条旧关系');
  assert.ok(checkedNested > 0, '夹具应至少含 1 个嵌套关系端点（SAMPLE-A r2=A(p1,r1)）');
});

/* ------------------------------------------------------------------ 已知漂移登记 */

test('夹具已知漂移说明已被读入（_meta.knownDrift 与各文书 knownDrift）', () => {
  assert.ok(Array.isArray(meta.knownDrift) && meta.knownDrift.length > 0, '_meta.knownDrift 非空');
  const docsWithNotes = documents.filter(doc => Array.isArray(doc.knownDrift) && doc.knownDrift.length > 0);
  assert.ok(docsWithNotes.length >= 1, '至少 1 份文书带 knownDrift 说明');
  // 说明项只作文档登记，不做文本断言（夹具维护方 db 调整措辞不应导致前端测试失败）
  assert.ok(meta.knownDrift.every(item => typeof item === 'string'), '_meta.knownDrift 元素应为字符串');
});

test.todo('DOM 渲染偏移漂移：夹具文本原样保留连续空行/连续空格，浏览器 <p> 渲染会折叠空白，'
  + 'selectionToOffset 的「<p> 间 +1」规则与 source_text 是否仍一致需真机手测（P1 未修、未验证，不计通过）');

test.todo('旧 final 只读数据（docState=ADJUDICATED/EXPORTED）不可续裁、不可改标注：'
  + '对应只读查阅视图与入口收口在 P3 T16，P1 仅做 charIndex/切片回归');
