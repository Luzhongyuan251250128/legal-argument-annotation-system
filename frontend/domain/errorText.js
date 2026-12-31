/**
 * 错误展示映射（P2 T8–T10 共用；spec §4 顶部“错误处理约定”、§4.1、§4.3、FE-Q1 #6）
 *
 * `api/http.js` 已把失败统一成 `Error` 并挂 `bizCode/data/status/traceId`（保留 `message`）。
 * 本模块只做**展示文案**映射，不改变错误语义、不重试、不判定业务结果。
 *
 * 口径：
 * - 403（`FORBIDDEN_*`）：无权限，停止重试；`FORBIDDEN_INDEPENDENCE` 提示独立性冲突；
 * - 404 `NOT_FOUND_*`：资源不存在；
 * - 409：`CONFLICT_VERSION_STALE`/`CONFLICT_NEW_VERSION_ARRIVED` → 刷新重载；
 *   `CONFLICT_PENDING_ITEMS` → 展示 `data.blockingItems`；
 * - 410 `GONE_*`：功能已升级，请刷新页面重试（不向用户暴露旧路径，展示 `traceId`）；
 * - 422 `VALIDATION_*`：按 `ValidationIssue` / `DiagramCheckReport.failedChecks` 定位（见 `failedChecksOf`）。
 * 纯函数、零依赖。
 */

/** 410 统一提示（不向用户暴露旧路径） */
export const GONE_MESSAGE = '功能已升级，请刷新页面重试';

/** 需要刷新重载的 409 bizCode */
const RELOAD_BIZ_CODES = ['CONFLICT_VERSION_STALE', 'CONFLICT_NEW_VERSION_ARRIVED'];

/**
 * 从错误对象读取业务字段（容错：旧页面只传 `message` 也成立）。
 * @param {*} err
 * @returns {{message:string,bizCode:string|null,traceId:string|null,status:number|null,data:*}}
 */
export function readError(err) {
  const e = err && typeof err === 'object' ? err : {};
  return {
    message: typeof e.message === 'string' && e.message ? e.message : '请求失败',
    bizCode: e.bizCode === undefined || e.bizCode === null ? null : String(e.bizCode),
    traceId: e.traceId === undefined || e.traceId === null ? null : String(e.traceId),
    status: typeof e.status === 'number' ? e.status : null,
    data: e.data === undefined ? null : e.data
  };
}

/**
 * 展示文案（`title` 为分类标题，`hint` 为恢复动作提示）。
 * @param {*} err
 * @returns {{title:string,message:string,hint:string,bizCode:string|null,traceId:string|null,status:number|null,reload:boolean,data:*}}
 */
export function describeError(err) {
  const info = readError(err);
  const { message, bizCode, traceId, status, data } = info;
  let title = '请求失败';
  let hint = '';
  let text = message;
  let reload = false;

  if (status === 401 || bizCode === 'AUTH_REQUIRED' || bizCode === 'AUTH_EXPIRED' || bizCode === 'ACCOUNT_DISABLED') {
    title = '登录状态失效';
    hint = '请重新登录后再试。';
    if (bizCode === 'ACCOUNT_DISABLED') text = '账号已被禁用，请联系管理员。';
  } else if (status === 403 || (bizCode && bizCode.indexOf('FORBIDDEN_') === 0)) {
    title = '无权限';
    hint = '当前账号无此操作权限，请联系任务创建者或管理员。';
    if (bizCode === 'FORBIDDEN_INDEPENDENCE') {
      text = '独立性冲突：裁定人不得同时作为本文书的标注者。';
      hint = '请联系任务创建者调整本文书成员。';
    } else if (bizCode === 'FORBIDDEN_CANNOT_EXPORT') {
      text = '当前账号无导出权限。';
    } else if (bizCode === 'FORBIDDEN_NOT_GUIDE_ADMIN') {
      text = '该操作仅系统管理员可执行。';
    } else if (bizCode === 'FORBIDDEN_NOT_MEMBER') {
      text = '你不是本文书的任务成员。';
    } else if (bizCode === 'FORBIDDEN_NOT_ANNOTATOR') {
      text = '你不是本文书的标注者。';
    } else if (bizCode === 'FORBIDDEN_NOT_ADJUDICATOR') {
      text = '你不是本文书的裁定人。';
    } else if (bizCode === 'FORBIDDEN_NOT_CREATOR') {
      text = '该操作仅任务创建者或管理员可执行。';
    }
  } else if (status === 404 || (bizCode && bizCode.indexOf('NOT_FOUND_') === 0)) {
    title = '资源不存在';
    hint = '请刷新页面后重试。';
  } else if (status === 410 || (bizCode && bizCode.indexOf('GONE_') === 0)) {
    title = '功能已升级';
    text = GONE_MESSAGE;
    hint = '';
  } else if (status === 409 || (bizCode && bizCode.indexOf('CONFLICT_') === 0)) {
    title = '操作冲突';
    if (RELOAD_BIZ_CODES.indexOf(bizCode) >= 0) {
      hint = '数据已被更新，请刷新页面重载后重试。';
      reload = true;
    } else if (bizCode === 'CONFLICT_PENDING_ITEMS') {
      text = '仍有阻断项未清零，无法提交。';
      hint = '请先处理列表中的阻断项。';
    } else if (bizCode === 'CONFLICT_IDEMPOTENCY_KEY_REUSED') {
      text = '同一幂等键被用于不同请求。';
      hint = '请刷新页面后重新发起提交。';
    } else if (bizCode === 'CONFLICT_OWNER_LOCKED') {
      text = '该成员已有冻结/已提交版本，不可移除或改派。';
    } else if (bizCode === 'CONFLICT_STATE_DOCUMENT_LOCKED') {
      text = '文书已裁定/已导出/已终止，内容锁定。';
    } else if (bizCode === 'CONFLICT_DRAFT_NOT_FOUND') {
      text = '未找到草稿，请先保存草稿。';
    } else if (bizCode === 'CONFLICT_EXPORT_TASK_NOT_READY') {
      text = '任务尚未全部裁定，无法导出。';
    } else if (bizCode === 'CONFLICT_RESULT_NOT_AVAILABLE') {
      text = '文书尚未裁定或尚无只读快照，结果暂不可查阅。';
      hint = '请在文书状态变为“已裁定/已导出”后再查阅。';
    } else if (bizCode === 'CONFLICT_STATE_TRANSITION_NOT_ALLOWED') {
      text = '当前状态不允许该操作。';
      hint = '请刷新页面查看最新状态后重试。';
    } else if (bizCode === 'CONFLICT_GUIDELINE_VERSION_EXISTS') {
      text = '指南版本号已存在，不能重复发布。';
      hint = '请确认版本号或使用版本冲突确认参数。';
    }
  } else if (status === 422 || (bizCode && bizCode.indexOf('VALIDATION_') === 0)) {
    title = '校验未通过';
    hint = '请按下方条目提示修正后重试。';
  } else if (status === 500 || bizCode === 'INTERNAL_ERROR') {
    title = '服务器错误';
    hint = traceId ? '请将 traceId 提供给管理员排查。' : '';
  } else if (status === null) {
    title = '网络异常';
    hint = '请检查网络后重试（写请求不会自动重试）。';
  }

  return { title, message: text, hint, bizCode, traceId, status, reload, data };
}

/**
 * 取 422 的 `ValidationIssue[]`（`data.issues`；形状见 BE-Q3 / spec §4.3）。
 * @param {*} err
 * @returns {Array<{bizCode:string,itemKey?:string,targetKey?:string,field?:string,detail?:string}>}
 */
export function validationIssuesOf(err) {
  const data = err && typeof err === 'object' ? err.data : null;
  if (!data || typeof data !== 'object') return [];
  const issues = Array.isArray(data.issues) ? data.issues : [];
  return issues.filter(item => item && typeof item === 'object');
}

/**
 * 取图示/角色校验的 `failedChecks`（`data` 为 `DiagramCheckReport` 时；6 个冻结 check id 见 spec §4.3）。
 * 字段缺失时返回空数组，由调用方降级为“只显示总提示 + traceId”，不自行推断。
 * @param {*} err
 * @returns {{failedChecks:string[], report:object|null}}
 */
export function failedChecksOf(err) {
  const data = err && typeof err === 'object' ? err.data : null;
  if (!data || typeof data !== 'object') return { failedChecks: [], report: null };
  if (!Array.isArray(data.failedChecks)) return { failedChecks: [], report: null };
  const failedChecks = data.failedChecks.filter(id => typeof id === 'string');
  return { failedChecks, report: data };
}

/**
 * 6 个冻结 check id → 中文说明与定位区域（spec §4.3；前端不改名、不新增）。
 */
export const FAILED_CHECK_TEXT = {
  'BR-56.PROP_NODE_COUNT': { label: '命题图元数不一致', area: 'graph' },
  'BR-56.REL_NODE_COUNT': { label: '关系图元数不一致', area: 'relation' },
  'BR-56.EDGE_MATCH': { label: '边与关系端点不匹配', area: 'graph' },
  'BR-56.NO_ISOLATED': { label: '存在孤立命题', area: 'proposition' },
  'BR-87.ROLE_GRAPH': { label: '角色图需唯一结论根且无环', area: 'graph' },
  'BR-56.EMPTY_DECLARATION': { label: '无关系声明缺失或理由不足', area: 'declaration' }
};

/**
 * 阻断项文案（`BlockingItem.kind`，表 6-4b）。
 */
export const BLOCKING_KIND_TEXT = {
  PENDING_RELABEL: '关系待重标（PENDING_RELABEL）',
  PENDING_TIE: '关系待裁定（PENDING_TIE）',
  PENDING_EXPERT: '待专家裁决（PENDING_EXPERT）'
};

/**
 * 取 409 `CONFLICT_PENDING_ITEMS` 的 `data.blockingItems`。
 * @param {*} err
 * @returns {Array<object>}
 */
export function blockingItemsOf(err) {
  const data = err && typeof err === 'object' ? err.data : null;
  if (!data || typeof data !== 'object') return [];
  const items = Array.isArray(data.blockingItems) ? data.blockingItems : [];
  return items.filter(item => item && typeof item === 'object');
}

/**
 * `granularityHint`（`GranularityReport`，表 6-4b）展示行列：**只提示、不预选、不阻断、不影响排序**
 * （D-10、TBD-02）。字段缺失时返回 `[]`（不推断）。
 * @param {*} hint
 * @returns {string[]}
 */
export function granularityLines(hint) {
  if (!hint || typeof hint !== 'object') return [];
  const lines = [];
  const diff = hint.diffPercent === undefined || hint.diffPercent === null ? null : hint.diffPercent;
  const threshold = hint.thresholdPercent === undefined || hint.thresholdPercent === null ? null : hint.thresholdPercent;
  if (diff !== null || threshold !== null) {
    lines.push('粒度差异 ' + (diff === null ? '—' : diff) + '% / 阈值 '
      + (threshold === null ? '—' : threshold)
      + '%（仅提示，不阻断、不预选、不影响排序）');
  }
  if (hint.exceeded === true) {
    lines.push('已超过阈值提示码：' + (hint.hintCode || 'HINT_GRANULARITY_DIVERGENCE'));
  }
  if (hint.blocking === true) {
    // 冻结口径 blocking 恒为 false；若服务端返回 true 仅展示提示，前端仍不阻断
    lines.push('服务端标记 blocking=true（前端仍不阻断，以服务端校验为准）');
  }
  return lines;
}

/**
 * `WorkspaceWarning[]`（`{code, message}`）→ 展示行；缺失时返回 `[]`。
 * @param {*} warnings
 * @returns {Array<{code:string, message:string}>}
 */
export function warningLines(warnings) {
  if (!Array.isArray(warnings)) return [];
  return warnings
    .filter(w => w && typeof w === 'object')
    .map(w => ({
      code: w.code ? String(w.code) : '',
      message: w.message ? String(w.message) : (w.code ? String(w.code) : '')
    }));
}
