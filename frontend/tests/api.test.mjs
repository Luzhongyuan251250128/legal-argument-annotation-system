/**
 * api/* 单测（T2 验收）：逐方法对照抽取前后 index.html:4321-4379 的调用形状
 * （方法名、HTTP 方法、路径、请求体/参数），并锁定方法集合无增无减。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { api, API_METHODS, authApi, usersApi, adminApi, guidesApi, tasksApi, documentsApi, annotationApi, adjudicationApi, exportsApi, teachingApi } from '../api/index.js';
import { configureHttp, resetHttpClient } from '../api/http.js';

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

/** 抽取前 index.html 的 35 个方法（顺序即 index.html 声明顺序） */
const LEGACY_METHODS = [
  'login', 'logout', 'me', 'register',
  'listUsers', 'updateProfile', 'changePassword', 'deactivateMe',
  'adminListUsers', 'adminSetCreator', 'adminAuditLogs', 'adminDeactivateUser',
  'listLabels', 'addLabel', 'deleteLabel',
  'listTasks', 'createTasks', 'renameTask', 'resetTask',
  'updateAssignees', 'updateAdjudicators', 'bulkAssign', 'bulkAdjudicators',
  'getAnnotations', 'saveAnnotations', 'submitAnnotations', 'getFinalAnnotations',
  'getReview', 'adjudicate',
  'taskLabels', 'extractReason', 'parseDocument',
  'exportPrepare',
  'listPractice', 'publishPractice'
];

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
  ['adminAuditLogs', [{ page: 2 }], { method: 'GET', url: '/admin/audit-logs', params: { page: 2 } }],
  ['adminDeactivateUser', [7], { method: 'POST', url: '/admin/users/7/deactivate' }],

  ['listLabels', [], { method: 'GET', url: '/labels' }],
  ['addLabel', [{ code: 'X' }], { method: 'POST', url: '/labels', data: { code: 'X' } }],
  ['deleteLabel', ['X'], { method: 'DELETE', url: '/labels/X' }],

  ['listTasks', [{ page: 1 }], { method: 'GET', url: '/tasks', params: { page: 1 } }],
  ['createTasks', [{ tasks: [] }], { method: 'POST', url: '/tasks', data: { tasks: [] } }],
  ['renameTask', [3, '新名称'], { method: 'PUT', url: '/tasks/3', data: { name: '新名称' } }],
  ['resetTask', [3], { method: 'POST', url: '/tasks/3/reset' }],
  ['updateAssignees', [3, [11, 12]], { method: 'PUT', url: '/tasks/3/assignees', data: { assigneeIds: [11, 12] } }],
  ['updateAdjudicators', [3, [13]], { method: 'PUT', url: '/tasks/3/adjudicators', data: { adjudicatorIds: [13] } }],
  ['bulkAssign', [[1, 2], [11]], { method: 'POST', url: '/tasks/bulk-assign', data: { taskIds: [1, 2], assigneeIds: [11] } }],
  ['bulkAdjudicators', [[1, 2], [13]], { method: 'POST', url: '/tasks/bulk-adjudicators', data: { taskIds: [1, 2], adjudicatorIds: [13] } }],

  ['getAnnotations', [3], { method: 'GET', url: '/tasks/3/annotations' }],
  ['saveAnnotations', [3, { propositions: [] }], { method: 'PUT', url: '/tasks/3/annotations', data: { propositions: [] } }],
  ['submitAnnotations', [3], { method: 'POST', url: '/tasks/3/annotations/submit' }],
  ['getFinalAnnotations', [3], { method: 'GET', url: '/tasks/3/final' }],

  ['getReview', [3], { method: 'GET', url: '/tasks/3/review' }],
  ['adjudicate', [3, { items: [] }], { method: 'POST', url: '/tasks/3/adjudicate', data: { items: [] } }],

  ['taskLabels', [3], { method: 'GET', url: '/tasks/3/labels' }],
  ['extractReason', [{ text: 'x' }], { method: 'POST', url: '/documents/extract-reason', data: { text: 'x' } }],
  ['parseDocument', ['FORM'], { method: 'POST', url: '/documents/parse', data: 'FORM', headers: { 'Content-Type': 'multipart/form-data' } }],

  ['exportPrepare', [{ taskId: 3 }], { method: 'POST', url: '/exports', data: { taskId: 3 } }],

  ['listPractice', [], { method: 'GET', url: '/teaching/practice' }],
  ['publishPractice', [{ title: 't' }], { method: 'POST', url: '/teaching/practice', data: { title: 't' } }]
];

test('api 方法集合与抽取前一致（35 个，无增无减、顺序相同）', () => {
  assert.equal(API_METHODS.length, 35);
  assert.deepEqual(API_METHODS, LEGACY_METHODS);
  LEGACY_METHODS.forEach(name => assert.equal(typeof api[name], 'function', `${name} 应为函数`));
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
  assert.deepEqual([...grouped].sort(), [...LEGACY_METHODS].sort());
  assert.equal(new Set(grouped).size, grouped.length, '同一方法名不应出现在两个模块');
});

test('逐方法调用形状与抽取前一致（method/url/body/params/headers）', async () => {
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
  }
});

test('返回值原样透传（解包由 http.js 负责，api 层不加工）', async () => {
  const axios = withFakeHttp();
  const payload = { items: [{ id: 1 }] };
  axios.calls.length = 0;
  const original = axios.calls;
  assert.ok(Array.isArray(original));
  const result = await api.me();
  // fake axios 的 get 返回 body（未走拦截器），api 层不得改写
  assert.equal(result, null);
});

test('回归：旧调用仍指向旧路径（410 清零前不得误改，供 T8/T9/T10/T13/T15/T16 对照删除）', () => {
  const legacyPaths = {
    saveAnnotations: '/tasks/1/annotations',
    submitAnnotations: '/tasks/1/annotations/submit',
    adjudicate: '/tasks/1/adjudicate',
    updateAssignees: '/tasks/1/assignees',
    updateAdjudicators: '/tasks/1/adjudicators',
    bulkAssign: '/tasks/bulk-assign',
    bulkAdjudicators: '/tasks/bulk-adjudicators',
    addLabel: '/labels',
    exportPrepare: '/exports'
  };
  return Promise.all(Object.entries(legacyPaths).map(async ([name, expectedUrl]) => {
    const axios = withFakeHttp();
    const argsByMethod = {
      saveAnnotations: [1, {}],
      submitAnnotations: [1],
      adjudicate: [1, {}],
      updateAssignees: [1, []],
      updateAdjudicators: [1, []],
      bulkAssign: [[1], []],
      bulkAdjudicators: [[1], []],
      addLabel: [{}],
      exportPrepare: [{}]
    };
    await api[name](...argsByMethod[name]);
    assert.equal(axios.calls[0].url, expectedUrl, `${name} 应仍为旧路径`);
  }));
});
