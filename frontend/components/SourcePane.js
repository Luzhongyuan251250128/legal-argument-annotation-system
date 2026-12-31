/**
 * SourcePane（P2 T8/T10）：原文高亮 + 全文检索 + 定位
 *
 * - 原文按 `\n` 拆行渲染为 `<p>`（与 `domain/charIndex.js` 的 `selectionToOffset` `<p>` 间 +1 规则一致）；
 * - 拖选原文 → `selectionToOffset` → 发出 `select-range`（UTF-16 `[start,end)`，不自行改写偏移）；
 * - 检索命中/定位使用同一 UTF-16 偏移换算（`findAllRanges`）；
 * - 点击命题高亮项联动（父组件传 `highlightedKeys`）。
 *
 * `data-testid`：`prop-source`（原文容器）、`source-search-input`、`source-search-count`、`prop-add`（由父组件渲染）。
 */
import { computed, ref, nextTick, watch } from './vue.js';
import { selectionToOffset, utf16Length, sliceByRange } from '../domain/charIndex.js';
import { buildSourceHtml } from '../domain/sourceRender.js';

export default {
  name: 'SourcePane',
  props: {
    title: { type: String, default: '裁判理由原文' },
    sourceText: { type: String, default: '' },
    propositions: { type: Array, default: () => [] },
    highlightedKeys: { type: Array, default: () => [] },
    searchable: { type: Boolean, default: true },
    /** 只读态不显示“添加所选命题”按钮（按钮由父组件渲染时用 `readonly`） */
    readonly: { type: Boolean, default: false },
    hint: { type: String, default: '' }
  },
  emits: ['select-range', 'clear-selection'],
  setup(props, { emit }) {
    const container = ref(null);
    const query = ref('');
    const activeIndex = ref(-1);
    const matches = ref([]);

    const html = computed(() => buildSourceHtml({
      sourceText: props.sourceText,
      propositions: props.propositions,
      highlightedKeys: props.highlightedKeys,
      query: query.value,
      activeIndex: activeIndex.value
    }));

    const countText = computed(() => (matches.value.length
      ? (activeIndex.value + 1) + '/' + matches.value.length
      : '0/0'));

    function runSearch() {
      const q = query.value.trim();
      if (!q) { matches.value = []; activeIndex.value = -1; return; }
      // 与图示定位共用同一偏移换算：命中区间由 buildSourceHtml 内部用 findAllRanges 计算
      const found = [];
      const lower = props.sourceText.toLowerCase();
      const lq = q.toLowerCase();
      let pos = lower.indexOf(lq, 0);
      while (pos > -1) {
        found.push({ start: pos, end: pos + utf16Length(q) });
        pos = lower.indexOf(lq, pos + utf16Length(q));
      }
      matches.value = found;
      activeIndex.value = found.length ? 0 : -1;
    }

    function navigate(dir) {
      if (!matches.value.length) return;
      activeIndex.value = (activeIndex.value + dir + matches.value.length) % matches.value.length;
      nextTick(() => {
        const el = container.value;
        if (!el) return;
        const active = el.querySelector('mark.keyword-match.current');
        if (active && active.scrollIntoView) active.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
    }

    /** 拖选结束：DOM 选区 → UTF-16 偏移区间（规则集中在 domain/charIndex.js） */
    function onMouseUp() {
      if (props.readonly) return;
      const sel = typeof window !== 'undefined' && window.getSelection ? window.getSelection() : null;
      if (!sel || sel.isCollapsed || !container.value) return;
      const range = selectionToOffset(container.value, sel);
      if (!range) return;
      const text = sliceByRange(props.sourceText, range);
      if (!text) return;
      emit('select-range', { start: range.start, end: range.end, text });
    }

    /** 点击已标记命题 → 通知父组件高亮 */
    function onSourceClick(event) {
      const el = event && event.target && event.target.closest ? event.target.closest('mark.source-mark') : null;
      if (!el) return;
      const key = el.getAttribute('data-prop-code');
      if (key) emit('select-range', null);
      const prop = props.propositions.find((p, i) => ((p && p.propCode) || 'p' + (i + 1)) === key);
      if (prop) emit('select-prop', key);
    }

    watch(() => props.sourceText, () => { matches.value = []; activeIndex.value = -1; });

    return { container, query, html, countText, runSearch, navigate, onMouseUp, onSourceClick };
  },
  template: `
    <article class="panel">
      <div class="panel-head">
        <h3>{{ title }}</h3>
        <span class="tag">字符定位已启用</span>
      </div>
      <div v-if="searchable" class="source-search">
        <input type="search" v-model="query" data-testid="source-search-input"
          @input="runSearch" placeholder="搜索原文关键词">
        <button @click="navigate(-1)">↑</button>
        <button @click="navigate(1)">↓</button>
        <span class="source-search-count" data-testid="source-search-count">{{ countText }}</span>
      </div>
      <div class="document-text" ref="container" data-testid="prop-source"
        v-html="html" @mouseup="onMouseUp" @click="onSourceClick"></div>
      <div v-if="hint" class="selection-tip">{{ hint }}</div>
    </article>
  `
};
