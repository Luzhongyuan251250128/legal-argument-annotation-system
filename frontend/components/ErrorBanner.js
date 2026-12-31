/**
 * 错误提示条（P2 T8–T10；spec §4 错误约定、§4.3 422 定位、T17 统一展示）
 *
 * 展示内容：分类标题 + 服务端 `message` + 恢复动作提示 + `traceId`；元素附
 * `data-testid="error-banner"`、`data-biz-code`、`data-trace-id`（便于排查，qa 冻结值）。
 * 422 时按 `data.issues`（`ValidationIssue[]`）或 `data.failedChecks`（6 个 check id）逐项列出；
 * 字段缺失时降级为只显示总提示 + `traceId`，不自行推断。
 */
import { computed } from './vue.js';
import { describeError, validationIssuesOf, failedChecksOf, FAILED_CHECK_TEXT } from '../domain/errorText.js';

export default {
  name: 'ErrorBanner',
  props: {
    /** 错误对象（`http.js` 抛出的 `Error`，含 `bizCode/data/status/traceId`） */
    error: { type: Object, default: null },
    /** 元素 `data-testid`（默认 `error-banner`；裁定工作台用 `adj-error-banner`） */
    testid: { type: String, default: 'error-banner' },
    /** 是否显示“刷新页面”按钮（409 版本失配时） */
    showReload: { type: Boolean, default: true }
  },
  emits: ['reload', 'dismiss'],
  setup(props, { emit }) {
    const info = computed(() => describeError(props.error));
    const issues = computed(() => validationIssuesOf(props.error));
    const failed = computed(() => failedChecksOf(props.error));
    const failedList = computed(() => failed.value.failedChecks.map(id => ({
      id,
      label: (FAILED_CHECK_TEXT[id] && FAILED_CHECK_TEXT[id].label) || '图示校验未通过',
      area: (FAILED_CHECK_TEXT[id] && FAILED_CHECK_TEXT[id].area) || 'graph'
    })));
    function reload() {
      emit('reload');
      if (typeof window !== 'undefined' && window.location && typeof window.location.reload === 'function') {
        window.location.reload();
      }
    }
    return { info, issues, failedList, reload, emit };
  },
  template: `
    <div v-if="error" class="readonly-banner" role="alert"
      :data-testid="testid"
      :data-biz-code="info.bizCode || ''"
      :data-trace-id="info.traceId || ''"
      style="border-color:#e3b1b1;background:#fdf2f2">
      <span>⚠️</span>
      <div style="flex:1">
        <div><strong>{{ info.title }}</strong>：{{ info.message }}</div>
        <div v-if="info.hint" class="muted" style="font-size:12px;margin-top:4px">{{ info.hint }}</div>
        <div v-if="info.bizCode" class="muted" style="font-size:11px;margin-top:4px">
          bizCode：{{ info.bizCode }}<template v-if="info.traceId"> · traceId：{{ info.traceId }}</template>
        </div>
        <ul v-if="issues.length" style="margin:6px 0 0 18px;padding:0;font-size:12px">
          <li v-for="(it, i) in issues" :key="i">
            {{ it.bizCode }}<template v-if="it.itemKey"> · 条目 {{ it.itemKey }}</template><template v-if="it.targetKey"> · 目标 {{ it.targetKey }}</template><template v-if="it.field"> · 字段 {{ it.field }}</template><template v-if="it.detail"> · {{ it.detail }}</template>
          </li>
        </ul>
        <ul v-if="failedList.length" style="margin:6px 0 0 18px;padding:0;font-size:12px">
          <li v-for="f in failedList" :key="f.id" data-testid="adj-failed-check" :data-check-code="f.id">
            {{ f.id }} · {{ f.label }}
          </li>
        </ul>
        <div style="margin-top:8px;display:flex;gap:8px">
          <button v-if="info.reload && showReload" class="btn small" data-testid="error-reload" @click="reload">刷新重载</button>
          <button class="btn small" data-testid="error-dismiss" @click="emit('dismiss')">关闭</button>
        </div>
      </div>
    </div>
  `
};
