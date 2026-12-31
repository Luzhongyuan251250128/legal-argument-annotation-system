'use strict';

/**
 * 旧接口 410 过渡层（spec §2.3 `LEGACY_410`、plans T3）。
 *
 * 统一响应：HTTP 410、`{code:410, bizCode:'GONE_*', message, data:{replacementEndpoints:[...]}, traceId}`；
 * `replacementEndpoints` 为 `string[]`，元素格式 `"METHOD /path"`（模板保留 `:taskId` / `:documentId`）。
 * 不进入业务写逻辑、不写业务审计。
 *
 * 分批启用（`LEGACY_410_BATCHES` 环境变量，逗号分隔；**默认空 = 全部未启用**，旧实现继续服务，
 * 保证 P1–P2 旧页面可运行）：
 * - `task-assign`（P2 写批，T13 清零后）：PUT /tasks/:id/assignees、PUT /tasks/:id/adjudicators、
 *   POST /tasks/bulk-assign、POST /tasks/bulk-adjudicators；
 * - `annotations-write`（P2 写批，T8+T10 清零后）：PUT /tasks/:id/annotations、
 *   POST /tasks/:id/annotations/submit；
 * - `adjudicate`（P2 写批，T9/T14 清零后）：POST /tasks/:id/adjudicate；
 * - `labels`（P2 写批，T8 优先 / T19 保底）：POST /labels、DELETE /labels/:code；
 * - `exports`（P3 批，与 T11 新导出端点同批）：POST /exports；
 * - `annotations-read`（P3 读路径批）：GET /tasks/:id/annotations、GET /tasks/:id/final、
 *   GET /tasks/:id/review。
 *
 * 启用/回退只需改环境变量并重启（批次互不影响）；每批启用前应跑旧路径回归确认不误伤未切换页面。
 */

/** 命题裁定 4 条 + 关系裁定 6 条替代端点（spec §2.3 第 7 行，共 10 条）。 */
const PHASED_ADJUDICATION_ENDPOINTS = Object.freeze([
  'GET /tasks/:taskId/documents/:documentId/proposition-adjudication/workspace',
  'PUT /tasks/:taskId/documents/:documentId/proposition-adjudication/draft',
  'POST /tasks/:taskId/documents/:documentId/proposition-adjudication/submit',
  'POST /tasks/:taskId/documents/:documentId/proposition-adjudication/reopen-personal-finalization',
  'GET /tasks/:taskId/documents/:documentId/relation-adjudication/workspace',
  'PUT /tasks/:taskId/documents/:documentId/relation-adjudication/draft',
  'POST /tasks/:taskId/documents/:documentId/relation-adjudication/submit',
  'POST /tasks/:taskId/documents/:documentId/relation-adjudication/proposition-revisions',
  'PUT /tasks/:taskId/documents/:documentId/relation-adjudication/diagram',
  'POST /tasks/:taskId/documents/:documentId/relation-adjudication/expert-referrals',
]);

const MEMBER_ENDPOINT = Object.freeze(['PUT /tasks/:taskId/documents/:documentId/members']);

/** 冻结的 `LEGACY_410` 清单（14 行，spec §2.3）。 */
const LEGACY_410 = Object.freeze([
  {
    id: 1,
    method: 'PUT',
    path: '/tasks/:id/assignees',
    batch: 'task-assign',
    bizCode: 'GONE_TASK_LEVEL_ASSIGNMENT',
    replacementEndpoints: MEMBER_ENDPOINT,
    message: '任务级分配接口已下线，请改用文书级成员接口',
  },
  {
    id: 2,
    method: 'PUT',
    path: '/tasks/:id/adjudicators',
    batch: 'task-assign',
    bizCode: 'GONE_TASK_LEVEL_ASSIGNMENT',
    replacementEndpoints: MEMBER_ENDPOINT,
    message: '任务级裁定人分配接口已下线，请改用文书级成员接口',
  },
  {
    id: 3,
    method: 'POST',
    path: '/tasks/bulk-assign',
    batch: 'task-assign',
    bizCode: 'GONE_TASK_LEVEL_ASSIGNMENT',
    replacementEndpoints: MEMBER_ENDPOINT,
    message: '批量分配接口已下线，请按文书逐份调用成员接口',
  },
  {
    id: 4,
    method: 'POST',
    path: '/tasks/bulk-adjudicators',
    batch: 'task-assign',
    bizCode: 'GONE_TASK_LEVEL_ASSIGNMENT',
    replacementEndpoints: MEMBER_ENDPOINT,
    message: '批量裁定人分配接口已下线，请按文书逐份调用成员接口',
  },
  {
    id: 5,
    method: 'PUT',
    path: '/tasks/:id/annotations',
    batch: 'annotations-write',
    bizCode: 'GONE_USE_VERSIONED_ANNOTATION_API',
    replacementEndpoints: Object.freeze([
      'GET/PUT /tasks/:taskId/documents/:documentId/proposition-versions/current',
      'PUT /tasks/:taskId/documents/:documentId/relation-versions/current',
    ]),
    message: '旧标注保存接口已下线，请改用版本化标注接口',
  },
  {
    id: 6,
    method: 'POST',
    path: '/tasks/:id/annotations/submit',
    batch: 'annotations-write',
    bizCode: 'GONE_USE_VERSIONED_ANNOTATION_API',
    replacementEndpoints: Object.freeze([
      'POST /tasks/:taskId/documents/:documentId/proposition-versions/finalize',
      'POST /tasks/:taskId/documents/:documentId/relation-versions/submit',
    ]),
    message: '旧标注提交接口已下线，请改用版本化标注接口',
  },
  {
    id: 7,
    method: 'POST',
    path: '/tasks/:id/adjudicate',
    batch: 'adjudicate',
    bizCode: 'GONE_USE_PHASED_ADJUDICATION',
    replacementEndpoints: PHASED_ADJUDICATION_ENDPOINTS,
    message: '旧裁定接口已下线，请改用分阶段裁定接口',
  },
  {
    id: 8,
    method: 'POST',
    path: '/labels',
    batch: 'labels',
    bizCode: 'GONE_LABELS_MANAGED_BY_GUIDE',
    replacementEndpoints: Object.freeze([
      'POST /guides',
      'PATCH /guides/:versionId/element-types/:typeId',
      'POST /guides/:versionId/disable',
    ]),
    message: '标签由指南版本管理，请改用指南接口',
  },
  {
    id: 9,
    method: 'DELETE',
    path: '/labels/:code',
    batch: 'labels',
    bizCode: 'GONE_LABELS_MANAGED_BY_GUIDE',
    replacementEndpoints: Object.freeze([
      'POST /guides',
      'PATCH /guides/:versionId/element-types/:typeId',
      'POST /guides/:versionId/disable',
    ]),
    message: '标签由指南版本管理，请改用指南接口',
  },
  {
    id: 10,
    method: 'POST',
    path: '/exports',
    batch: 'exports',
    bizCode: 'GONE_USE_TASK_EXPORT_API',
    replacementEndpoints: Object.freeze([
      'POST /tasks/:taskId/exports',
      'GET /tasks/:taskId/exports',
      'GET /exports/:exportId/download',
    ]),
    message: '旧导出接口已下线，请改用任务级导出接口',
  },
  {
    id: 11,
    method: 'GET',
    path: '/tasks/:id/annotations',
    batch: 'annotations-read',
    bizCode: 'GONE_USE_VERSIONED_ANNOTATION_API',
    replacementEndpoints: Object.freeze([
      'GET /tasks/:taskId/documents/:documentId/proposition-versions/current',
      'GET /tasks/:taskId/documents/:documentId/relation-versions/current',
      'GET /tasks/:taskId/documents/:documentId/result',
    ]),
    message: '旧标注读取接口已下线，请改用版本化标注接口',
  },
  {
    id: 12,
    method: 'GET',
    path: '/tasks/:id/final',
    batch: 'annotations-read',
    bizCode: 'GONE_USE_VERSIONED_ANNOTATION_API',
    replacementEndpoints: Object.freeze(['GET /tasks/:taskId/documents/:documentId/result']),
    message: '旧结果读取接口已下线，请改用结果查阅接口',
  },
  {
    id: 13,
    method: 'GET',
    path: '/tasks/:id/review',
    batch: 'annotations-read',
    bizCode: 'GONE_USE_VERSIONED_ANNOTATION_API',
    replacementEndpoints: Object.freeze([
      'GET /tasks/:taskId/documents/:documentId/review',
      'GET /tasks/:taskId/documents/:documentId/proposition-adjudication/workspace',
      'GET /tasks/:taskId/documents/:documentId/relation-adjudication/workspace',
    ]),
    message: '旧并排评审接口已下线，请改用新只读评审/工作台接口',
  },
  {
    id: 14,
    method: 'GET/POST',
    path: '/teaching/practice',
    batch: 'teaching',
    bizCode: null,
    replacementEndpoints: Object.freeze([]),
    message: 'P4 教学模块上线时下线（不套用既有 GONE_* 码）',
  },
]);

/** 已知批次名（顺序即冻结顺序）。 */
const LEGACY_410_BATCHES = Object.freeze([
  'task-assign',
  'annotations-write',
  'adjudicate',
  'labels',
  'exports',
  'annotations-read',
  'teaching',
]);

/**
 * 解析批次开关：`LEGACY_410_BATCHES='adjudicate,labels'`；空/未设 = 全部未启用。
 * @param {string|undefined} raw
 * @returns {Set<string>}
 */
function resolveBatches(raw) {
  const value = raw === undefined || raw === null ? '' : String(raw);
  const set = new Set();
  for (const token of value.split(',')) {
    const name = token.trim();
    if (name && LEGACY_410_BATCHES.includes(name)) set.add(name);
  }
  return set;
}

/**
 * 取某条 410 清单项。
 * @param {number} id
 */
function entryOf(id) {
  return LEGACY_410.find((entry) => entry.id === id) || null;
}

/**
 * 构造 410 handler 与批次判定。
 *
 * @param {{ send: Function, ServiceResult: object, batches?: Set<string>|string[] }} deps
 * @returns {{isEnabled: (batch:string)=>boolean, handlerFor: (id:number)=>Function,
 *   handler: (entry:object)=>Function, entries: ReadonlyArray<object>}}
 */
function createLegacy410(deps = {}) {
  const { send, ServiceResult } = deps;
  if (typeof send !== 'function') throw new TypeError('createLegacy410 requires send');
  if (!ServiceResult || typeof ServiceResult.fail !== 'function') {
    throw new TypeError('createLegacy410 requires kernel ServiceResult');
  }
  const enabled =
    deps.batches instanceof Set
      ? deps.batches
      : new Set(Array.isArray(deps.batches) ? deps.batches : resolveBatches(deps.batches));

  /**
   * 生成某条清单项的 410 handler（不进入业务逻辑、不写业务审计）。
   * @param {object} entry
   */
  function handler(entry) {
    return (req, res) => {
      const traceId = req && typeof req.traceId === 'string' ? req.traceId : '';
      const result = ServiceResult.fail(
        410,
        entry.bizCode,
        entry.message,
        { replacementEndpoints: Array.from(entry.replacementEndpoints || []) },
        traceId,
      );
      return send(res, result, traceId);
    };
  }

  return {
    entries: LEGACY_410,
    isEnabled(batch) {
      return enabled.has(batch);
    },
    /**
     * 取某条清单项的 handler；未启用该批次时返回 null（调用方继续走旧实现）。
     * @param {number} id
     */
    handlerFor(id) {
      const entry = entryOf(id);
      if (!entry) throw new Error(`Unknown LEGACY_410 entry: ${String(id)}`);
      if (!enabled.has(entry.batch)) return null;
      return handler(entry);
    },
    handler,
  };
}

module.exports = {
  LEGACY_410,
  LEGACY_410_BATCHES,
  PHASED_ADJUDICATION_ENDPOINTS,
  resolveBatches,
  entryOf,
  createLegacy410,
};
