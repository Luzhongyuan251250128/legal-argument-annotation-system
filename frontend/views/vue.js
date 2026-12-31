/**
 * views 侧 Vue API 取用（P3 修正：补齐 P2 视图 `import ... from './vue.js'` 缺失的模块）
 *
 * 背景：P2 所有视图（`views/*.js`）统一写 `from './vue.js'`，但当时只创建了
 * `components/vue.js`，浏览器加载 `views/vue.js` 会 404，导致 `index.html` 的
 * `<script type="module">` 整体启动失败（`node --check` 只做语法检查、单测不 import 视图，故未暴露）。
 * 处理：新增本文件做统一转发，保留各视图既有相对导入写法（不改 P2 文件），保证零构建 ESM 可解析。
 *
 * 语义与 `components/vue.js` 完全一致：浏览器读 `globalThis.Vue`；Node 侧退化为最小桩实现。
 */
export {
  hasVue, ref, reactive, computed, watch, nextTick, onMounted, onBeforeUnmount
} from '../components/vue.js';
