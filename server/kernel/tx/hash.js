'use strict';

/**
 * 幂等请求哈希（B4 已裁决：按伪代码 6-1）。
 *
 * `requestHash({ operatorId, taskId, documentId, cmd })` = sha256(canonicalStringify(整包)) 的 64 位小写 hex；
 * `cmd` 整体纳入（含 `idempotencyKey`，不裁剪字段、不重排数组）；`operatorId` 由会话派生，不得取请求体。
 */

const { createHash } = require('node:crypto');

/**
 * 规范化序列化：纯对象递归按 key 字典序（JS 默认字符串排序）、数组保序、
 * 省略值为 `undefined` 的对象键、无多余空白、标量沿用 `JSON.stringify` 语义。
 * 不处理 Date / 类实例（调用方传普通 JSON 值）。
 * @param {any} value
 * @returns {string}
 */
function canonicalStringify(value) {
  if (value === null) return 'null';
  const type = typeof value;

  if (type === 'number' || type === 'boolean' || type === 'string') {
    const json = JSON.stringify(value);
    return json === undefined ? 'null' : json;
  }
  if (type === 'bigint') return JSON.stringify(value.toString());
  if (type === 'undefined' || type === 'function' || type === 'symbol') return 'null';

  if (Array.isArray(value)) {
    const items = value.map((item) => canonicalStringify(item === undefined ? null : item));
    return `[${items.join(',')}]`;
  }

  // 纯对象（含无原型对象）：key 升序、省略 undefined 值
  const keys = Object.keys(value).sort();
  const parts = [];
  for (const key of keys) {
    const item = value[key];
    if (item === undefined) continue;
    if (typeof item === 'function' || typeof item === 'symbol') continue;
    parts.push(`${JSON.stringify(key)}:${canonicalStringify(item)}`);
  }
  return `{${parts.join(',')}}`;
}

/**
 * 计算幂等请求哈希（伪代码 6-1）。
 * @param {{ operatorId?: number|string|null, taskId?: number|string|null, documentId?: number|string|null, cmd?: any }} input
 * @returns {string} 64 位小写 hex
 */
function requestHash(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('requestHash(input) requires a plain object { operatorId, taskId, documentId, cmd }');
  }
  const payload = {
    operatorId: input.operatorId,
    taskId: input.taskId,
    documentId: input.documentId,
    cmd: input.cmd,
  };
  return createHash('sha256').update(canonicalStringify(payload), 'utf8').digest('hex');
}

module.exports = { canonicalStringify, requestHash };
