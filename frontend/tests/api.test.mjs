/**
 * api/* 单测（T2 验收 + P2 T8/T9/T10/T13 更新 + P3 T15/T16/T19 更新 + P4 T18 教学更新）
 *
 * - 锁定 `api` 对象的方法集合（P2 已按 spec §4.4 清零旧写方法；P3 清零 P3 读/导出批旧方法并接入
 *   任务级导出、结果只读查阅、指南读写与导出资格授权；P4 清零旧 `GET/POST /teaching/practice`
 *   并接入教学最小集 10 个方法）；
 * - 逐方法对照调用形状（方法名、HTTP 方法、路径、请求体/参数/请求头）；
 * - 回归：P2 写批、P3 读/导出批与 P4 旧教学单数路径已清零的方法必须**不存在**。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { api, API_METHODS, authApi, usersApi, adminApi, guidesApi, tasksApi, documentsApi, annotationApi, adjudicationApi, exportsApi, teachingApi } from '../api/index.js';
import { configureHttp, resetHttpClient, IDEMPOTENCY_HEADER } from '../api/http.js';

function makeFakeAxios() {
  const calls = [];
  return {
    calls,
    create() {
      return {
        interceptors: {
          request: { use: () => {} },
          response: { use: () => {} }
        },
        get: (url, cfg) => { calls.push({ method: 'GET', url, config: cfg }); return Promise.resolve(null); },
        delete: (url, cfg) => { calls.push({ method: 'DELETE', url, config: cfg }); return Promise.resolve(null); },
        request: cfg => { calls.push(cfg); return Promise.resolve(null); }
      };
    }
  };
}

function withFakeHttp() {
  const axios = makeFakeAxios();
  const storage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {}
  };
  resetHttpClient();
  configureHttp({ axios, storage, eventTarget: { dispatchEvent: () => true }, search: '' });
  return axios;
}

/** 当前方法集合（P3 集合 60 个 − 旧教学 2 个 + P4 冻结教学 14 个 = 72；顺序与 `api/index.js` 汇总顺序一致） */
const CURRENT_METHODS = [
  'login', 'logout', 'me', 'register',
  'listUsers', 'updateProfile', 'changePassword', 'deactivateMe',
  'adminListUsers', 'adminSetCreator', 'adminSetCanExport', 'adminAuditLogs', 'adminDeactivateUser',
  'listLabels', 'taskLabels', 'listGuides', 'getGuide',
  'createGuide', 'publishGuide', 'upsertElementType', 'disableGuide',
  'listTasks', 'listMyTasks', 'createTask', 'getTask', 'updateTask', 'submitTask', 'terminateTask', 'resetTask',
  'getTaskDocument', 'updateTaskDocumentMembers',
  'getPropositionVersionCurrent', 'savePropositionVersionCurrent', 'finalizePropositionVersion',
  'getRelationVersionCurrent', 'saveRelationVersionCurrent', 'submitRelationVersion', 'saveAnnotationDiagram',
  'getPropositionWorkspace', 'savePropositionDraft', 'submitPropositionAdjudication', 'reopenPersonalFinalization',
  'getRelationWorkspace', 'saveRelationDraft', 'submitRelationAdjudication',
  'reviseUniquePropositionSet', 'saveRelationAdjudicationDiagram', 'submitExpertReferral',
  'extractReason', 'parseDocument', 'createDocument', 'listDocuments', 'getDocument', 'correctReason',
  'createTaskExport', 'listTaskExports', 'downloadExport', 'getFinalResult',
  'listClasses', 'listPractices', 'createPractice', 'getPractice', 'createAnswerVersion',
  'publishPractice', 'unpublishPractice', 'archivePractice', 'submitPractice', 'listSubmissions',
  'reviewSubmission', 'getPracticeStats', 'exportPracticeStats', 'createTargetedPractice'
];

/** P2 写批已清零并删除的旧方法（spec §4.4） */
const CLEARED_METHODS = [
  'saveAnnotations', 'submitAnnotations', 'adjudicate', 'getReview',
  'updateAssignees', 'updateAdjudicators', 'bulkAssign', 'bulkAdjudicators',
  'addLabel', 'deleteLabel', 'createTasks', 'renameTask'
];

/** P3 读/导出批已清零并删除的旧方法（spec §4.4；T15/T16） */
const CLEARED_P3_METHODS = ['getAnnotations', 'getFinalAnnotations', 'exportPrepare'];

/** name → [args, 期望调用]；期望调用 {method, url, data?, params?, headers?} */
const CASES = [
  ['login', ['u', 'p'], { method: 'POST', url: '/auth/login', data: { username: 'u', password: 'p' } }],
  ['logout', [], { method: 'POST', url: '/auth/logout' }],
  ['me', [], { method: 'GET', url: '/auth/me' }],
  ['register', [{ username: 'a' }], { method: 'POST', url: '/auth/register', data: { username: 'a' } }],

  ['listUsers', [], { method: 'GET', url: '/users' }],
  ['updateProfile', [{ displayName: 'n' }], { method: 'PUT', url: '/users/me', data: { displayName: 'n' } }],
  ['changePassword', ['o1', 'n1'], { method: 'PUT', url: '/users/me/password', data: { currentPassword: 'o1', newPassword: 'n1' } }],
  ['deactivateMe', [], { method: 'POST', url: '/users/me/deactivate' }],

  ['adminListUsers', [], { method: 'GET', url: '/admin/users' }],
  ['adminSetCreator', [7, true], { method: 'PUT', url: '/admin/users/7/creator', data: { grant: true } }],
  ['adminSetCanExport', [7, false], { method: 'PUT', url: '/admin/users/7/can-export', data: { grant: false } }],
  ['adminAuditLogs', [{ page: 2 }], { method: 'GET', url: '/admin/audit-logs', params: { page: 2 } }],
  ['adminDeactivateUser', [7], { method: 'POST', url: '/admin/users/7/deactivate' }],

  ['listLabels', [], { method: 'GET', url: '/labels' }],
  ['taskLabels', [3], { method: 'GET', url: '/tasks/3/labels' }],
  ['listGuides', [{ status: 'PUBLISHED' }], { method: 'GET', url: '/guides', params: { status: 'PUBLISHED' } }],
  ['getGuide', [2], { method: 'GET', url: '/guides/2' }],
  ['createGuide', [{ fileName: 'v1.2.md', sourceHash: 'h1' }],
    { method: 'POST', url: '/guides', data: { fileName: 'v1.2.md', sourceHash: 'h1' } }],
  ['publishGuide', [2, { versionNo: 'v1.2' }, 'K9'],
    {
      method: 'POST',
      url: '/guides/2/publish',
      data: { versionNo: 'v1.2', idempotencyKey: 'K9' },
      headers: { [IDEMPOTENCY_HEADER]: 'K9' }
    }],
  ['upsertElementType', [2, 0, { code: 'SM-C', name: '子结论' }],
    { method: 'PATCH', url: '/guides/2/element-types/0', data: { code: 'SM-C', name: '子结论' } }],
  ['disableGuide', [2], { method: 'POST', url: '/guides/2/disable', data: {} }],

  ['listTasks', [{ page: 1 }], { method: 'GET', url: '/tasks', params: { page: 1 } }],
  ['listMyTasks', [], { method: 'GET', url: '/tasks/my' }],
  ['createTask', [{ name: 'T', documentIds: [1, 2] }], { method: 'POST', url: '/tasks', data: { name: 'T', documentIds: [1, 2] } }],
  ['getTask', [3], { method: 'GET', url: '/tasks/3' }],
  ['updateTask', [3, { documentIds: [1] }], { method: 'PUT', url: '/tasks/3', data: { documentIds: [1] } }],
  ['submitTask', [3], { method: 'POST', url: '/tasks/3/submit' }],
  ['terminateTask', [3], { method: 'POST', url: '/tasks/3/terminate', data: { confirm: true } }],
  ['resetTask', [3], { method: 'POST', url: '/tasks/3/reset' }],
  ['getTaskDocument', [3, 9], { method: 'GET', url: '/tasks/3/documents/9' }],
  ['updateTaskDocumentMembers', [3, 9, { annotatorIds: [11], adjudicatorId: 13 }],
    { method: 'PUT', url: '/tasks/3/documents/9/members', data: { annotatorIds: [11], adjudicatorId: 13 } }],

  ['getPropositionVersionCurrent', [3, 9], { method: 'GET', url: '/tasks/3/documents/9/proposition-versions/current' }],
  ['savePropositionVersionCurrent', [3, 9, { baseVersion: 1, propositions: [] }],
    { method: 'PUT', url: '/tasks/3/documents/9/proposition-versions/current', data: { baseVersion: 1, propositions: [] } }],
  ['finalizePropositionVersion', [3, 9, { baseVersion: 1 }, 'K1'],
    {
      method: 'POST',
      url: '/tasks/3/documents/9/proposition-versions/finalize',
      data: { baseVersion: 1, idempotencyKey: 'K1' },
      headers: { [IDEMPOTENCY_HEADER]: 'K1' }
    }],
  ['getRelationVersionCurrent', [3, 9], { method: 'GET', url: '/tasks/3/documents/9/relation-versions/current' }],
  ['saveRelationVersionCurrent', [3, 9, { baseVersion: 1, relations: [], declareNoRelation: false }],
    { method: 'PUT', url: '/tasks/3/documents/9/relation-versions/current', data: { baseVersion: 1, relations: [], declareNoRelation: false } }],
  ['submitRelationVersion', [3, 9, { baseVersion: 1, relations: [], declareNoRelation: true, noRelationReason: '理由理由理由理由理由' }, 'K2'],
    {
      method: 'POST',
      url: '/tasks/3/documents/9/relation-versions/submit',
      data: { baseVersion: 1, relations: [], declareNoRelation: true, noRelationReason: '理由理由理由理由理由', idempotencyKey: 'K2' },
      headers: { [IDEMPOTENCY_HEADER]: 'K2' }
    }],
  ['saveAnnotationDiagram', [3, 9, { layoutJson: { nodes: [], edges: [] }, layoutVersion: 1 }],
    { method: 'PUT', url: '/tasks/3/documents/9/annotation-diagram', data: { layoutJson: { nodes: [], edges: [] }, layoutVersion: 1 } }],

  ['getPropositionWorkspace', [3, 9], { method: 'GET', url: '/tasks/3/documents/9/proposition-adjudication/workspace' }],
  ['savePropositionDraft', [3, 9, { baseVersion: 1, items: [] }],
    { method: 'PUT', url: '/tasks/3/documents/9/proposition-adjudication/draft', data: { baseVersion: 1, items: [] } }],
  ['submitPropositionAdjudication', [3, 9, { baseVersion: 1, items: [] }, 'K3'],
    {
      method: 'POST',
      url: '/tasks/3/documents/9/proposition-adjudication/submit',
      data: { baseVersion: 1, items: [], idempotencyKey: 'K3' },
      headers: { [IDEMPOTENCY_HEADER]: 'K3' }
    }],
  ['reopenPersonalFinalization', [3, 9, { annotatorId: 11, reason: '理由理由理由理由理由' }],
    { method: 'POST', url: '/tasks/3/documents/9/proposition-adjudication/reopen-personal-finalization', data: { annotatorId: 11, reason: '理由理由理由理由理由' } }],

  ['getRelationWorkspace', [3, 9], { method: 'GET', url: '/tasks/3/documents/9/relation-adjudication/workspace' }],
  ['saveRelationDraft', [3, 9, { baseVersion: 1, items: [], declareNoRelation: false }],
    { method: 'PUT', url: '/tasks/3/documents/9/relation-adjudication/draft', data: { baseVersion: 1, items: [], declareNoRelation: false } }],
  ['submitRelationAdjudication', [3, 9, { baseVersion: 1, items: [], declareNoRelation: true, noRelationReason: '理由理由理由理由理由' }, 'K7'],
    {
      method: 'POST',
      url: '/tasks/3/documents/9/relation-adjudication/submit',
      data: { baseVersion: 1, items: [], declareNoRelation: true, noRelationReason: '理由理由理由理由理由', idempotencyKey: 'K7' },
      headers: { [IDEMPOTENCY_HEADER]: 'K7' }
    }],
  ['reviseUniquePropositionSet', [3, 9, { baseVersion: 1, baseRevisionNo: 1, kind: 'UPDATE_BOUNDARY', payload: { uniquePropositionId: 102 }, changeReason: '理由理由理由理由理由' }],
    {
      method: 'POST',
      url: '/tasks/3/documents/9/relation-adjudication/proposition-revisions',
      data: { baseVersion: 1, baseRevisionNo: 1, kind: 'UPDATE_BOUNDARY', payload: { uniquePropositionId: 102 }, changeReason: '理由理由理由理由理由' }
    }],
  ['saveRelationAdjudicationDiagram', [3, 9, { layoutJson: { nodes: [], edges: [] }, layoutVersion: 2 }],
    { method: 'PUT', url: '/tasks/3/documents/9/relation-adjudication/diagram', data: { layoutJson: { nodes: [], edges: [] }, layoutVersion: 2 } }],
  ['submitExpertReferral', [3, 9, { op: 'CREATE', targetKey: 'r1', disputePoint: '争议', question: '问题' }],
    {
      method: 'POST',
      url: '/tasks/3/documents/9/relation-adjudication/expert-referrals',
      data: { op: 'CREATE', targetKey: 'r1', disputePoint: '争议', question: '问题' }
    }],

  ['extractReason', [{ text: 'x' }], { method: 'POST', url: '/documents/extract-reason', data: { text: 'x' } }],
  ['parseDocument', ['FORM'], { method: 'POST', url: '/documents/parse', data: 'FORM', headers: { 'Content-Type': 'multipart/form-data' } }],
  ['createDocument', [{ fileName: 'a.txt', text: 'x' }], { method: 'POST', url: '/documents', data: { fileName: 'a.txt', text: 'x' } }],
  ['listDocuments', [{ caseType: 'ordinary' }], { method: 'GET', url: '/documents', params: { caseType: 'ordinary' } }],
  ['getDocument', [5], { method: 'GET', url: '/documents/5' }],
  ['correctReason', [3, 9, { reasonStart: 0, reasonEnd: 5 }],
    { method: 'PUT', url: '/tasks/3/documents/9/reason', data: { reasonStart: 0, reasonEnd: 5 } }],

  ['createTaskExport', [3, { format: 'EXCEL' }, 'K5'],
    {
      method: 'POST',
      url: '/tasks/3/exports',
      data: { format: 'EXCEL', idempotencyKey: 'K5' },
      headers: { [IDEMPOTENCY_HEADER]: 'K5' }
    }],
  ['listTaskExports', [3], { method: 'GET', url: '/tasks/3/exports' }],
  ['downloadExport', [7001], { method: 'GET', url: '/exports/7001/download', config: { responseType: 'blob' } }],
  ['getFinalResult', [3, 9], { method: 'GET', url: '/tasks/3/documents/9/result' }],

  ['listClasses', [], { method: 'GET', url: '/teaching/classes' }],
  ['listPractices', [{ classId: 101, status: 'PUBLISHED' }],
    { method: 'GET', url: '/teaching/practices', config: { params: { classId: 101, status: 'PUBLISHED' } } }],
  ['createPractice', [{ classId: 101, title: '练习一', items: [{ sourceText: '原文' }], maxAttempts: 1 }],
    {
      method: 'POST',
      url: '/teaching/practices',
      data: { classId: 101, title: '练习一', items: [{ sourceText: '原文' }], maxAttempts: 1 }
    }],
  ['getPractice', [3001], { method: 'GET', url: '/teaching/practices/3001' }],
  ['createAnswerVersion', [3001, { source: 'TEACHER_NEW', items: [{ itemId: 501, propositions: [] }] }],
    {
      method: 'POST',
      url: '/teaching/practices/3001/answer-versions',
      data: { source: 'TEACHER_NEW', items: [{ itemId: 501, propositions: [] }] }
    }],
  ['publishPractice', [3001, {}, 'K9'],
    {
      method: 'POST',
      url: '/teaching/practices/3001/publish',
      data: { idempotencyKey: 'K9' },
      headers: { [IDEMPOTENCY_HEADER]: 'K9' }
    }],
  ['unpublishPractice', [3001], { method: 'POST', url: '/teaching/practices/3001/unpublish', data: {} }],
  ['archivePractice', [3001], { method: 'POST', url: '/teaching/practices/3001/archive', data: {} }],
  ['submitPractice', [3001, { itemId: 501, propositions: [{ propCode: 'p1', start: 0, end: 2, primaryTypeId: 1 }], relations: [], declareNoRelation: true, noRelationReason: '理由理由理由理由理由' }],
    {
      method: 'POST',
      url: '/teaching/practices/3001/submissions',
      data: {
        itemId: 501,
        propositions: [{ propCode: 'p1', start: 0, end: 2, primaryTypeId: 1 }],
        relations: [],
        declareNoRelation: true,
        noRelationReason: '理由理由理由理由理由'
      }
    }],
  ['listSubmissions', [3001], { method: 'GET', url: '/teaching/practices/3001/submissions' }],
  ['reviewSubmission', [4001, { verdict: 'PARTIAL', score: 80, comment: '机器差异部分成立', itemVerdicts: [{ itemKey: 'PROPOSITION:p1', verdict: 'INCORRECT' }] }],
    {
      method: 'POST',
      url: '/teaching/submissions/4001/reviews',
      data: { verdict: 'PARTIAL', score: 80, comment: '机器差异部分成立', itemVerdicts: [{ itemKey: 'PROPOSITION:p1', verdict: 'INCORRECT' }] }
    }],
  ['getPracticeStats', [3001], { method: 'GET', url: '/teaching/practices/3001/stats' }],
  ['exportPracticeStats', [3001, 'CSV'],
    {
      method: 'GET',
      url: '/teaching/practices/3001/stats/export',
      config: { params: { format: 'CSV' }, responseType: 'blob' }
    }],
  ['createTargetedPractice', [3001, { title: '针对性练习', sourceText: '原文' }],
    {
      method: 'POST',
      url: '/teaching/practices/3001/targeted-practices',
      data: { title: '针对性练习', sourceText: '原文' }
    }]
];

test('api 方法集合为当前集合（P3 60 个 - 旧教学 2 个 + P4 冻结教学 14 个 = 72；无遗漏、顺序与汇总一致）', () => {
  assert.equal(API_METHODS.length, CURRENT_METHODS.length);
  assert.equal(CURRENT_METHODS.length, 72, '当前方法集合应为 72 个');
  assert.deepEqual(API_METHODS, CURRENT_METHODS);
  CURRENT_METHODS.forEach(name => assert.equal(typeof api[name], 'function', `${name} 应为函数`));
});

test('分域模块覆盖全部方法（各模块汇入 api 后无遗漏/覆盖冲突）', () => {
  const grouped = [
    ...Object.keys(authApi),
    ...Object.keys(usersApi),
    ...Object.keys(adminApi),
    ...Object.keys(guidesApi),
    ...Object.keys(tasksApi),
    ...Object.keys(documentsApi),
    ...Object.keys(annotationApi),
    ...Object.keys(adjudicationApi),
    ...Object.keys(exportsApi),
    ...Object.keys(teachingApi)
  ];
  assert.deepEqual([...grouped].sort(), [...CURRENT_METHODS].sort());
  assert.equal(new Set(grouped).size, grouped.length, '同一方法名不应出现在两个模块');
});

test('逐方法调用形状与契约一致（method/url/body/params/headers）', async () => {
  for (const [name, args, expected] of CASES) {
    const axios = withFakeHttp();
    await api[name](...args);
    assert.equal(axios.calls.length, 1, `${name} 应恰好发起 1 次请求`);
    const call = axios.calls[0];
    assert.equal(call.method, expected.method, `${name} HTTP 方法`);
    assert.equal(call.url, expected.url, `${name} 路径`);
    if (expected.data !== undefined) {
      assert.deepEqual(call.data, expected.data, `${name} 请求体`);
    } else if (expected.method !== 'GET' && expected.method !== 'DELETE') {
      assert.equal(call.data, undefined, `${name} 不应带请求体`);
    }
    if (expected.params !== undefined) {
      assert.deepEqual(call.config.params, expected.params, `${name} 查询参数`);
    }
    if (expected.headers !== undefined) {
      assert.deepEqual(call.headers, expected.headers, `${name} 请求头`);
    }
    if (expected.config !== undefined) {
      assert.deepEqual(call.config, expected.config, `${name} axios 配置`);
    }
  }
});

test('CASES 覆盖全部方法（新增方法必须补调用形状断言）', () => {
  const covered = CASES.map(([name]) => name).sort();
  assert.deepEqual(covered, [...CURRENT_METHODS].sort());
});

test('返回值原样透传（解包由 http.js 负责，api 层不加工）', async () => {
  withFakeHttp();
  const result = await api.me();
  // fake axios 的 get 返回 body（未走拦截器），api 层不得改写
  assert.equal(result, null);
});

test('回归：P2 写批已清零的旧方法不得存在（spec §4.4）', () => {
  CLEARED_METHODS.forEach(name => {
    assert.equal(api[name], undefined, `${name} 已随 P2 写批清零并删除`);
  });
});

test('回归：P3 读/导出批已清零的旧方法不得存在（T15/T16，spec §4.4）', () => {
  CLEARED_P3_METHODS.forEach(name => {
    assert.equal(api[name], undefined, `${name} 已随 P3 读/导出批清零并删除`);
  });
});

test('回归：旧教学单数路径方法已清零（T18；`GET/POST /teaching/practice` P4 下线，不再调用）', () => {
  // 旧 `listPractice`（GET /teaching/practice）已删除；`publishPractice` 方法名保留但改为
  // `POST /teaching/practices/:practiceId/publish`（形状见 CASES），不得再出现旧单数路径。
  assert.equal(api.listPractice, undefined, 'listPractice 已随旧 /teaching/practice 下线并删除');
  const urls = CASES.map(([, , expected]) => expected.url);
  assert.equal(urls.indexOf('/teaching/practice'), -1, '不得再请求 /teaching/practice');
  assert.equal(urls.some(url => /\/teaching\/practice(\/|$)/.test(url)), false, '不得请求教学单数路径');
});

test('回归：导出/结果/指南/授权的新路径在 api 层可用（P3 T15/T16/T19）', () => {
  ['createTaskExport', 'listTaskExports', 'downloadExport', 'getFinalResult',
    'createGuide', 'publishGuide', 'upsertElementType', 'disableGuide', 'adminSetCanExport']
    .forEach(name => assert.equal(typeof api[name], 'function', `${name} 应为函数`));
});

test('回归：教学冻结 14 端点在 api 层可用（P4 T18；backend-modules §2.2(g)/§10）', () => {
  ['listClasses', 'listPractices', 'createPractice', 'getPractice', 'createAnswerVersion',
    'publishPractice', 'unpublishPractice', 'archivePractice', 'submitPractice', 'listSubmissions',
    'reviewSubmission', 'getPracticeStats', 'exportPracticeStats', 'createTargetedPractice']
    .forEach(name => assert.equal(typeof api[name], 'function', `${name} 应为函数`));
});

test('回归：教学契约口径（publish 带幂等键；submit 不带；reviews 载荷用 verdict/itemVerdicts）', () => {
  const byName = new Map(CASES.map(([name, , expected]) => [name, expected]));
  assert.equal(byName.get('publishPractice').headers[IDEMPOTENCY_HEADER], 'K9', '发布必须带 Idempotency-Key');
  assert.equal('idempotencyKey' in byName.get('submitPractice').data, false,
    '学生作答幂等按内容哈希，不发送 idempotencyKey');
  assert.equal('headers' in byName.get('submitPractice'), false, '学生作答不带 Idempotency-Key 头');
  assert.deepEqual(Object.keys(byName.get('reviewSubmission').data).sort(),
    ['comment', 'itemVerdicts', 'score', 'verdict'], '复评载荷冻结为 verdict/score/comment/itemVerdicts');
  assert.equal('conclusion' in byName.get('reviewSubmission').data, false, '不再使用旧 conclusion/items 载荷');
  assert.equal(byName.get('createAnswerVersion').url, '/teaching/practices/3001/answer-versions');
  assert.equal(byName.get('listClasses').url, '/teaching/classes');
  assert.equal(byName.get('archivePractice').url, '/teaching/practices/3001/archive');
  assert.equal(byName.get('createTargetedPractice').url, '/teaching/practices/3001/targeted-practices');
});
