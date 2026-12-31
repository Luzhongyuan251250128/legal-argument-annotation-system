/**
 * VersionCompare（P2 T9）：并排只读比较（单版本也展示）
 *
 * 口径：
 * - 数据源为 workspace 的 `columns`（`…/proposition-adjudication/workspace`），**不调用** `GET …/review`（FE-Q1）；
 * - 只并排展示各标注人版本，**不自动比对、不判定对错、不预选版本**；由裁定人显式选择动作；
 * - 可点击命题条目定位（`data-target-key`），当前项高亮。
 *
 * `data-testid`：`adj-columns`（并排列容器）、`adj-column-<annotatorId>`、`adj-item`（每条命题）+ `data-target-key`。
 */
export default {
  name: 'VersionCompare',
  props: {
    columns: { type: Array, default: () => [] },
    readonly: { type: Boolean, default: false },
    selectedKey: { type: String, default: '' },
    /** 每条命题的裁定选择（用于展示当前选择，不参与判定） */
    decisions: { type: Object, default: () => ({}) }
  },
  emits: ['select'],
  setup(props, { emit }) {
    function keyOf(prop, index) {
      return (prop && prop.propCode) || 'p' + (index + 1);
    }
    function decisionOf(key) {
      const item = props.decisions ? props.decisions[key] : null;
      return item && item.action ? item.action : '';
    }
    return { keyOf, decisionOf, emit };
  },
  template: `
    <div class="cut-compare" data-testid="adj-columns">
      <div v-if="!columns.length" class="task-status-empty" data-testid="empty-state">暂无可比较的标注版本。</div>
      <div v-for="(col, ci) in columns" :key="ci" class="cut-card"
        :data-testid="'adj-column-' + (col.annotatorId || ci)">
        <div class="cut-card-head">
          <span>{{ col.annotatorName || ('标注人 ' + (col.annotatorId || (ci + 1))) }}</span>
          <span class="tag">{{ (col.propositions || []).length }} 个命题<template v-if="col.versionNo"> · v{{ col.versionNo }}</template><template v-if="col.status"> · {{ col.status }}</template></span>
        </div>
        <div class="cut-body">
          <div v-if="!(col.propositions || []).length" class="muted" style="font-size:12px">该版本无命题。</div>
          <div v-for="(p, pi) in (col.propositions || [])" :key="pi" class="cut-seg"
            data-testid="adj-item" :data-target-key="keyOf(p, pi)" :data-column="col.annotatorId || ci"
            :class="{selected: selectedKey === keyOf(p, pi)}"
            style="cursor:pointer" @click="emit('select', keyOf(p, pi))">
            <div><strong>{{ keyOf(p, pi) }}</strong> {{ p.text }}</div>
            <div class="muted" style="font-size:10px">
              [{{ p.start }}, {{ p.end }})<template v-if="decisionOf(keyOf(p, pi))"> · 已选 {{ decisionOf(keyOf(p, pi)) }}</template>
            </div>
          </div>
        </div>
      </div>
    </div>
  `
};
