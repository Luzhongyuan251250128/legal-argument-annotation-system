/**
 * mock 公共构造器（`?mock=1` 显式开启时才生效，默认关闭：见 ./index.js）
 *
 * 信封与真实统一信封同形（spec §4.1、FE-Q1 #6）：
 * - 成功：`{code:0, bizCode:'OK', message, data, traceId}`
 * - 失败：`{code:<HTTP 状态>, bizCode, message, data, traceId}`
 * - `traceId` 恒为 32 位小写 hex。
 */

/**
 * 随机小写 hex 串（32 位 = 16 字节）。
 * @param {number} [length]
 * @returns {string}
 */
export function randomHex(length = 32) {
  const n = Math.max(1, Math.floor(length));
  const cryptoLib = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  if (cryptoLib && typeof cryptoLib.getRandomValues === 'function') {
    const bytes = new Uint8Array(Math.ceil(n / 2));
    cryptoLib.getRandomValues(bytes);
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, n);
  }
  let out = '';
  while (out.length < n) out += Math.floor(Math.random() * 16).toString(16);
  return out.slice(0, n);
}

/** 32 位小写 hex traceId */
export function mockTraceId() {
  return randomHex(32);
}

/**
 * 成功信封。
 * @param {*} data
 * @param {string} [message]
 */
export function ok(data, message = 'OK') {
  return { code: 0, bizCode: 'OK', message, data, traceId: mockTraceId() };
}

/**
 * 失败信封（`code` 取 HTTP 状态）。
 * @param {number} status
 * @param {string} bizCode
 * @param {string} message
 * @param {*} [data]
 */
export function fail(status, bizCode, message, data = null) {
  const code = typeof status === 'number' ? status : 400;
  return { code, bizCode, message, data, traceId: mockTraceId() };
}

/**
 * mock 响应包装：`{status, body}`。
 * @param {number} status
 * @param {object} body
 */
export function reply(status, body) {
  return { status, body };
}

/**
 * 路由声明。
 * @param {string} method
 * @param {RegExp} pattern
 * @param {(ctx:{args:string[],data:*,headers:Record<string,string>,params:*,url:string})=>{status:number,body:object}} handler
 */
export function route(method, pattern, handler) {
  return { method: String(method).toUpperCase(), pattern, handler };
}

/**
 * 422 `ValidationIssue` 基字段（表 6-4b / BE-Q3）。
 * @param {string} bizCode
 * @param {Record<string,*>} [extra]
 */
export function issue(bizCode, extra = {}) {
  return { bizCode, ...extra };
}

/** 字符串字段去空白取值（非字符串返回 ''） */
export function trimmed(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * 从请求体或请求头取幂等键（`Idempotency-Key`）。
 * @param {*} data
 * @param {Record<string,string>} [headers] 已小写化的请求头
 * @returns {string}
 */
export function idempotencyKeyOf(data, headers) {
  const fromBody = data && typeof data === 'object' && typeof data.idempotencyKey === 'string'
    ? data.idempotencyKey
    : '';
  const fromHeader = headers ? (headers['idempotency-key'] || '') : '';
  return String(fromBody || fromHeader || '').trim();
}

/**
 * 提交类接口的幂等键校验（缺失/超长 → 422 `VALIDATION_IDEMPOTENCY_KEY_REQUIRED`）。
 * @param {*} data
 * @param {Record<string,string>} [headers]
 * @returns {{key:string|null, error:{status:number,body:object}|null}}
 */
export function requireIdempotencyKey(data, headers) {
  const key = idempotencyKeyOf(data, headers);
  if (!key || key.length > 64) {
    return {
      key: null,
      error: reply(422, fail(422, 'VALIDATION_IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key 缺失或超长（1–64 字符）', {
        issues: [issue('VALIDATION_IDEMPOTENCY_KEY_REQUIRED', { field: 'Idempotency-Key', detail: '1–64 字符' })]
      }))
    };
  }
  return { key, error: null };
}

/**
 * 理由类校验（去空白长度 < minLength → 422 `VALIDATION_REASON_TOO_SHORT`，含 minLength/actualLength）。
 * @param {string} reason
 * @param {Record<string,*>} [extra] 附加到 issue 的字段（itemKey/field/detail 等）
 * @returns {{status:number,body:object}|null}
 */
export function reasonTooShortError(reason, extra = {}) {
  const actualLength = trimmed(reason).length;
  if (actualLength >= 10) return null;
  return reply(422, fail(422, 'VALIDATION_REASON_TOO_SHORT', '理由去空白后至少 10 字', {
    issues: [issue('VALIDATION_REASON_TOO_SHORT', { field: 'reason', minLength: 10, actualLength, ...extra })]
  }));
}

/** ISO 8601 时间戳（mock 固定以当前时间生成） */
export function nowIso() {
  return new Date().toISOString();
}
