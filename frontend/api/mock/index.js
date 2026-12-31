/**
 * `?mock=1` 开关与 mock 路由表（spec §4.5、FE-Q1 #5、已裁决 F5）
 *
 * 纪律：
 * - **默认关闭**：未显式开启时 `http.js` 不进入 mock 分支，对旧页面零影响；
 * - 开启：URL 查询参数 `?mock=1`（如 `http://localhost:3000/?mock=1`），或
 *   `localStorage.setItem('laas_mock','1')` 后刷新；关闭：`?mock=0` 或 `removeItem('laas_mock')`；
 *   **URL 参数优先于 localStorage**；
 * - 范围：仅拦截被后端阻塞的流程——命题定版（finalize）、命题裁定、关系裁定（workspace/draft/submit/
 *   修订/专家/布局）、任务级导出、教学；其余（`/auth/*`、`/auth/me`、任务/文书、指南读、旧保留路由）
 *   直通真实后端，mock 不是离线模式；
 * - mock 结果只用于联调/演示，**不得作为后端验收证据**（qa 报告须区分真实接口与 mock）。
 */
import { propositionRoutes } from './proposition.js';
import { adjudicationRoutes } from './adjudication.js';
import { exportRoutes } from './export.js';
import { teachingRoutes } from './teaching.js';

/** `localStorage` 键名 */
export const MOCK_STORAGE_KEY = 'laas_mock';

/** 顶部提示条的 `data-testid`（spec §6） */
export const MOCK_BANNER_TESTID = 'mock-banner';

/** 提示条文案 */
export const MOCK_BANNER_TEXT = 'MOCK 模式（仅联调/演示）';

let runtimeEnv = null;

/**
 * 注入运行期环境（由 `api/http.js` 的 `configureHttp` 调用；传 `null` 复位）。
 * @param {{search?:string, storage?:Storage|null}|null} env
 */
export function configureMockEnv(env) {
  runtimeEnv = env || null;
}

function defaultEnv() {
  let search = '';
  try {
    search = typeof location !== 'undefined' && location && location.search ? location.search : '';
  } catch (e) {
    search = '';
  }
  let storage = null;
  try {
    storage = typeof localStorage !== 'undefined' ? localStorage : null;
  } catch (e) {
    storage = null;
  }
  return { search, storage };
}

/**
 * 解析 URL 上的 `mock` 开关。
 * @param {string} search 形如 `?mock=1`
 * @returns {true|false|null} `null` 表示未指定（继续看 localStorage）
 */
export function parseMockFlag(search) {
  const raw = String(search === undefined || search === null ? '' : search);
  const query = raw.charAt(0) === '?' ? raw.slice(1) : raw;
  if (!query) return null;
  const params = new URLSearchParams(query);
  if (!params.has('mock')) return null;
  const value = params.get('mock');
  if (value === null) return null;
  return !(value === '0' || value === 'false' || value === 'off');
}

/**
 * mock 是否开启（URL 优先，其次 localStorage；默认关闭）。
 * @param {{search?:string, storage?:Storage|null}} [env]
 * @returns {boolean}
 */
export function isMockEnabled(env) {
  const target = env || runtimeEnv || defaultEnv();
  const fromUrl = parseMockFlag(target.search);
  if (fromUrl !== null) return fromUrl;
  const storage = target.storage || null;
  if (!storage) return false;
  let raw = null;
  try {
    raw = storage.getItem(MOCK_STORAGE_KEY);
  } catch (e) {
    raw = null;
  }
  return raw === '1' || raw === 'true';
}

/** 全部 mock 路由（顺序即匹配顺序） */
export const MOCK_ROUTES = [
  ...propositionRoutes,
  ...adjudicationRoutes,
  ...exportRoutes,
  ...teachingRoutes
];

function normalizeHeaders(headers) {
  const out = {};
  if (!headers || typeof headers !== 'object') return out;
  Object.keys(headers).forEach(key => {
    out[String(key).toLowerCase()] = headers[key];
  });
  return out;
}

/**
 * 匹配并执行 mock 路由。
 * @param {{method:string,url:string,data?:*,params?:*,headers?:Record<string,string>}} request
 * @returns {{status:number, body:object}|null} 未命中返回 `null`（继续走真实后端）
 */
export function resolveMockRequest(request) {
  const method = String(request && request.method ? request.method : 'GET').toUpperCase();
  const rawUrl = String((request && request.url) || '');
  const url = rawUrl.split('?')[0];
  const headers = normalizeHeaders(request && request.headers);
  for (let i = 0; i < MOCK_ROUTES.length; i += 1) {
    const entry = MOCK_ROUTES[i];
    if (entry.method !== method) continue;
    const match = entry.pattern.exec(url);
    if (!match) continue;
    return entry.handler({
      args: match.slice(1),
      data: request ? request.data : undefined,
      params: request ? request.params : undefined,
      headers,
      url
    });
  }
  return null;
}
