/**
 * domain/errorText.js 与 domain/sourceRender.js 单测（P2 T8–T10 错误展示与原文渲染）
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  describeError, readError, validationIssuesOf, failedChecksOf, blockingItemsOf,
  granularityLines, warningLines,
  GONE_MESSAGE, FAILED_CHECK_TEXT, BLOCKING_KIND_TEXT
} from '../domain/errorText.js';
import { buildSourceHtml, escapeHtml } from '../domain/sourceRender.js';

function httpError(overrides = {}) {
  const err = new Error(overrides.message || '失败');
  Object.assign(err, { bizCode: null, data: null, status: null, traceId: null }, overrides);
  return err;
}

test('describeError：403 分类文案（含独立性/导出/管理员/成员/角色）', () => {
  assert.equal(describeError(httpError({ status: 403, bizCode: 'FORBIDDEN_INDEPENDENCE' })).title, '无权限');
  assert.match(describeError(httpError({ status: 403, bizCode: 'FORBIDDEN_INDEPENDENCE' })).message, /独立性冲突/);
  assert.match(describeError(httpError({ status: 403, bizCode: 'FORBIDDEN_CANNOT_EXPORT' })).message, /无导出权限/);
  assert.match(describeError(httpError({ status: 403, bizCode: 'FORBIDDEN_NOT_GUIDE_ADMIN' })).message, /仅系统管理员/);
  assert.match(describeError(httpError({ status: 403, bizCode: 'FORBIDDEN_NOT_MEMBER' })).message, /任务成员/);
  assert.match(describeError(httpError({ status: 403, bizCode: 'FORBIDDEN_NOT_ADJUDICATOR' })).message, /裁定人/);
  assert.match(describeError(httpError({ status: 403, bizCode: 'FORBIDDEN_NOT_CREATOR' })).message, /创建者或管理员/);
});

test('describeError：409 刷新重载 / 阻断项 / 幂等冲突；410 统一文案不暴露旧路径', () => {
  const stale = describeError(httpError({ status: 409, bizCode: 'CONFLICT_VERSION_STALE' }));
  assert.equal(stale.reload, true);
  assert.match(stale.hint, /刷新/);
  assert.equal(describeError(httpError({ status: 409, bizCode: 'CONFLICT_NEW_VERSION_ARRIVED' })).reload, true);
  assert.match(describeError(httpError({ status: 409, bizCode: 'CONFLICT_PENDING_ITEMS' })).message, /阻断项/);
  assert.match(describeError(httpError({ status: 409, bizCode: 'CONFLICT_IDEMPOTENCY_KEY_REUSED' })).message, /幂等键/);
  assert.match(describeError(httpError({ status: 409, bizCode: 'CONFLICT_OWNER_LOCKED' })).message, /冻结/);

  const gone = describeError(httpError({ status: 410, bizCode: 'GONE_USE_VERSIONED_ANNOTATION_API', message: '旧路径 /tasks/1/annotations 已下线' }));
  assert.equal(gone.message, GONE_MESSAGE);
  assert.equal(gone.title, '功能已升级');
  assert.ok(!gone.message.includes('/tasks/'), '不向用户暴露旧路径');
});

test('describeError：401/404/422/500/网络错误与 traceId 保留', () => {
  assert.equal(describeError(httpError({ status: 401 })).title, '登录状态失效');
  assert.equal(describeError(httpError({ status: 404, bizCode: 'NOT_FOUND_TASK_DOCUMENT' })).title, '资源不存在');
  assert.equal(describeError(httpError({ status: 422, bizCode: 'VALIDATION_OVERLAP' })).title, '校验未通过');
  const server = describeError(httpError({ status: 500, bizCode: 'INTERNAL_ERROR', traceId: 'a'.repeat(32) }));
  assert.equal(server.title, '服务器错误');
  assert.equal(server.traceId, 'a'.repeat(32));
  assert.match(server.hint, /traceId/);
  assert.equal(describeError(httpError({ status: null })).title, '网络异常');
});

test('readError 容错：非 Error 入参也能给出默认值', () => {
  assert.deepEqual(readError(null), { message: '请求失败', bizCode: null, traceId: null, status: null, data: null });
  assert.equal(readError({ message: 'x' }).message, 'x');
});

test('422 定位：issues 与 failedChecks 分别读取，字段缺失降级为空', () => {
  const issueErr = httpError({
    status: 422,
    bizCode: 'VALIDATION_REASON_TOO_SHORT',
    data: { issues: [{ bizCode: 'VALIDATION_REASON_TOO_SHORT', itemKey: 'r1', field: 'reason', minLength: 10, actualLength: 2 }] }
  });
  assert.equal(validationIssuesOf(issueErr).length, 1);
  assert.equal(validationIssuesOf(issueErr)[0].itemKey, 'r1');
  assert.deepEqual(failedChecksOf(issueErr).failedChecks, [], '非图示 422 不读 failedChecks');

  const diagramErr = httpError({
    status: 422,
    bizCode: 'VALIDATION_DIAGRAM_INCONSISTENT',
    data: { failedChecks: ['BR-56.PROP_NODE_COUNT', 'BR-56.NO_ISOLATED'], isolated: ['p3'] }
  });
  const failed = failedChecksOf(diagramErr);
  assert.deepEqual(failed.failedChecks, ['BR-56.PROP_NODE_COUNT', 'BR-56.NO_ISOLATED']);
  assert.deepEqual(failed.report.isolated, ['p3']);
  assert.equal(validationIssuesOf(diagramErr).length, 0);

  assert.deepEqual(failedChecksOf(httpError({ status: 422, data: null })).failedChecks, []);
});

test('6 个冻结 check id 与阻断项 kind 文案齐备（前端不改名、不新增）', () => {
  assert.deepEqual(Object.keys(FAILED_CHECK_TEXT).sort(), [
    'BR-56.EDGE_MATCH', 'BR-56.EMPTY_DECLARATION', 'BR-56.NO_ISOLATED',
    'BR-56.PROP_NODE_COUNT', 'BR-56.REL_NODE_COUNT', 'BR-87.ROLE_GRAPH'
  ]);
  assert.deepEqual(Object.keys(BLOCKING_KIND_TEXT).sort(), ['PENDING_EXPERT', 'PENDING_RELABEL', 'PENDING_TIE']);
});

test('blockingItemsOf 读取 409 CONFLICT_PENDING_ITEMS 的 data.blockingItems（字段名 kind）', () => {
  const err = httpError({
    status: 409,
    bizCode: 'CONFLICT_PENDING_ITEMS',
    data: { blockingItems: [{ kind: 'PENDING_RELABEL', targetKey: 'r1', relationIds: [31], reason: '待重标' }] }
  });
  const items = blockingItemsOf(err);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'PENDING_RELABEL');
  assert.equal(items[0].blockingType, undefined, '字段名是 kind 而非 blockingType');
  assert.deepEqual(blockingItemsOf(null), []);
});

test('P3 新增 409 文案：结果不可查阅 / 导出未就绪 / 状态与指南版本冲突', () => {
  const notAvailable = describeError(httpError({ status: 409, bizCode: 'CONFLICT_RESULT_NOT_AVAILABLE' }));
  assert.equal(notAvailable.title, '操作冲突');
  assert.match(notAvailable.message, /结果暂不可查阅/);
  assert.match(describeError(httpError({ status: 409, bizCode: 'CONFLICT_EXPORT_TASK_NOT_READY' })).message, /尚未全部裁定/);
  assert.match(describeError(httpError({ status: 409, bizCode: 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED' })).message, /当前状态不允许/);
  assert.match(describeError(httpError({ status: 409, bizCode: 'CONFLICT_GUIDELINE_VERSION_EXISTS' })).message, /版本号已存在/);
  // 409 版本失配仍是唯一的“刷新重载”类
  assert.equal(notAvailable.reload, false);
});

test('T17 granularityHint/warnings 统一提示行（只提示、不阻断、不预选）', () => {
  const lines = granularityLines({
    diffPercent: 12.5,
    thresholdPercent: 10,
    exceeded: true,
    blocking: false,
    hintCode: 'HINT_GRANULARITY_DIVERGENCE'
  });
  assert.equal(lines.length, 2);
  assert.match(lines[0], /12\.5%/);
  assert.match(lines[0], /10%/);
  assert.match(lines[0], /不阻断、不预选、不影响排序/);
  assert.match(lines[1], /HINT_GRANULARITY_DIVERGENCE/);

  assert.deepEqual(granularityLines(null), []);
  assert.deepEqual(granularityLines({}), []);
  // 服务端若返回 blocking=true，前端仍只展示提示（不阻断）
  const blocked = granularityLines({ diffPercent: 20, thresholdPercent: 10, blocking: true });
  assert.equal(blocked.length, 2);
  assert.match(blocked[1], /前端仍不阻断/);

  const warns = warningLines([{ code: 'WARN_PENDING_REMAP', message: '存在待重映射命题' }, null, { code: '' }]);
  assert.equal(warns.length, 2);
  assert.equal(warns[0].code, 'WARN_PENDING_REMAP');
  assert.deepEqual(warningLines(null), []);
});

test('sourceRender：每行一个 <p>，命题与检索命中用 <mark>，HTML 已转义', () => {
  const sourceText = '第一行<a>\n第二行';
  const html = buildSourceHtml({
    sourceText,
    propositions: [{ propCode: 'p1', start: 0, end: 3 }],
    highlightedKeys: ['p1'],
    query: '第二',
    activeIndex: 0
  });
  assert.ok(html.includes('<p>'));
  assert.ok(html.includes('source-mark selected'));
  assert.ok(html.includes('data-prop-code="p1"'));
  assert.ok(html.includes('keyword-match current'));
  assert.ok(html.includes('&lt;a&gt;'), '尖括号被转义');
  assert.equal(html.split('</p>').length - 1, 2, '按 \\n 拆为两行');

  assert.equal(buildSourceHtml({ sourceText: '' }), '');
  assert.equal(escapeHtml('<b>&"'), '&lt;b&gt;&amp;&quot;');
});

test('sourceRender：无命题区间时按纯文本渲染；越界/空区间标记被忽略', () => {
  const html = buildSourceHtml({
    sourceText: '甲。乙。',
    propositions: [{ propCode: 'p1', start: 5, end: 99 }, { propCode: 'p2', start: 2, end: 2 }]
  });
  assert.equal(html, '<p>甲。乙。</p>');
});

test('sourceRender：命题缺少 start/end 时按文本定位（旧数据形态）', () => {
  const html = buildSourceHtml({ sourceText: '甲乙丙', propositions: [{ propCode: 'p1', text: '乙丙' }] });
  assert.ok(html.includes('data-prop-code="p1"'));
  assert.ok(html.includes('>乙丙</mark>'));
});
