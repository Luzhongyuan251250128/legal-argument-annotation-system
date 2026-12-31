/**
 * 轻量响应式工具（stores 共用）
 *
 * 浏览器内 `Vue` 为 CDN global，`Vue.reactive` 可用；Node 单测无 Vue 时退化为普通对象，
 * 保证 stores 与视图逻辑可离线单测（零依赖、零构建）。
 */

/**
 * 把普通对象包装为响应式对象（无 Vue 时原样返回）。
 * @template T
 * @param {T} obj
 * @returns {T}
 */
export function reactiveState(obj) {
  const Vue = typeof globalThis !== 'undefined' ? globalThis.Vue : null;
  return Vue && typeof Vue.reactive === 'function' ? Vue.reactive(obj) : obj;
}
