/**
 * GranularityHint（P3 T17）：`granularityHint` / `warnings` 统一提示位
 *
 * 口径（D-10、TBD-02、表 6-4b）：
 * - `granularityHint`（`GranularityReport`）**只提示**：不预选版本、不阻断提交、不影响排序
 *   （`blocking:false`），文案由 `domain/errorText.js` 的 `granularityLines` 统一生成；
 * - `warnings`（`WorkspaceWarning{code, message}`）逐条列出并附 `data-warning-code`，如
 *   `WARN_PENDING_REMAP`（仅 warning，不阻断）；
 * - 字段缺失时不渲染（不推断、不补默认值）。
 *
 * `data-testid`：默认 `granularity-hint`；命题裁定工作台传 `adj-granularity-hint`（冻结值），
 * 关系裁定工作台传 `reladj-granularity-hint`。
 */
import { computed } from './vue.js';
import { granularityLines, warningLines } from '../domain/errorText.js';

export default {
  name: 'GranularityHint',
  props: {
    /** `GranularityReport`（可空） */
    hint: { type: Object, default: null },
    /** `WorkspaceWarning[]`（可空） */
    warnings: { type: Array, default: () => [] },
    /** 元素 `data-testid` */
    testid: { type: String, default: 'granularity-hint' },
    /** 是否显示 warnings 列表（默认显示） */
    showWarnings: { type: Boolean, default: true }
  },
  setup(props) {
    const lines = computed(() => granularityLines(props.hint));
    const warns = computed(() => (props.showWarnings ? warningLines(props.warnings) : []));
    const hintCode = computed(() => (props.hint && props.hint.hintCode ? String(props.hint.hintCode) : ''));
    return { lines, warns, hintCode };
  },
  template: `
    <div v-if="lines.length || warns.length" class="muted" :data-testid="testid"
      :data-hint-code="hintCode" style="font-size:12px;margin-top:6px">
      <div v-for="(line, i) in lines" :key="'g' + i">{{ line }}</div>
      <div v-for="(w, i) in warns" :key="'w' + i" :data-warning-code="w.code">
        {{ w.code }}<template v-if="w.message && w.message !== w.code"> · {{ w.message }}</template>
      </div>
    </div>
  `
};
