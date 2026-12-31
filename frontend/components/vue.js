/**
 * Vue API 取用（P2 组件共用）
 *
 * P2–P3 为零构建：Vue 3 由 `index.html` 的 CDN global 提供，组件模块在浏览器里读 `globalThis.Vue`；
 * Node 侧（`scripts/check.mjs` 仅 `node --check`）import 本模块不会抛错，退化为最小桩实现。
 */
const Vue = (typeof globalThis !== 'undefined' && globalThis.Vue) ? globalThis.Vue : null;

/** 浏览器内是否取到了 Vue（Node 单测为 `false`） */
export const hasVue = !!Vue;

export const ref = Vue && Vue.ref ? Vue.ref.bind(Vue) : (value => ({ value }));
export const reactive = Vue && Vue.reactive ? Vue.reactive.bind(Vue) : (obj => obj);
export const computed = Vue && Vue.computed
  ? Vue.computed.bind(Vue)
  : (fn => ({ get value() { return fn(); } }));
export const watch = Vue && Vue.watch ? Vue.watch.bind(Vue) : (() => {});
export const nextTick = Vue && Vue.nextTick ? Vue.nextTick.bind(Vue) : (fn => (typeof fn === 'function' ? fn() : Promise.resolve()));
export const onMounted = Vue && Vue.onMounted ? Vue.onMounted.bind(Vue) : (() => {});
export const onBeforeUnmount = Vue && Vue.onBeforeUnmount ? Vue.onBeforeUnmount.bind(Vue) : (() => {});
