/**
 * VersionCompare（P2 T9；P3 T11 扩展支持关系列）：并排只读比较（单版本也展示）
 *
 * 口径：
 * - 数据源为 workspace 的 `columns`（`…/proposition-adjudication/workspace` 或
 *   `…/relation-adjudication/workspace`），**不调用** `GET …/review`（FE-Q1）；
 * - 只并排展示各标注人版本，**不自动比对、不判定对错、不预选版本**；由裁定人显式选择动作；
 * - 命题列渲染 `propositions[]`（key=`propCode`）；关系列渲染 `relations[]`
 *   （key=`relCode`，端点 `kind/ref`），并展示该列的 `declareNoRelation` 标记；
 * - 可点击条目定位（`data-target-key`），当前项高亮。
 *
 * `data-testid`：`adj-columns`（并排列容器）、`adj-column-<annotatorId>`、`adj-item`（每条命题/关系）
 * + `data-target-key`（关系条目附 `data-kind="relation"`）。
 */
export default {
  name: 'VersionCompare',
  props: {
    columns: { type: Array, default: () => [] },
    readonly: { type: Boolean, default: false },
    selectedKey: { type: String, default: '' },
    /** 每条命题/关系的裁定选择（用于展示当前选择，不参与判定） */
    decisions: { type: Object, default: () => ({}) }
  },
  emits: ['select'],
  setup(props, { emit }) {
    function keyOf(prop, index) {
      return (prop && prop.propCode) || 'p' + (index + 1);
    }
    function relKeyOf(rel, index) {
      return (rel && rel.relCode) || 'r' + (index + 1);
    }
    function endpointText(rel) {
      const endpoints = rel && Array.isArray(rel.endpoints) ? rel.endpoints : [];
      return endpoints.map(e => (e && e.ref) || '?').join(' , ');
    }
    function decisionOf(key) {
      const item = props.decisions ? props.decisions[key] : null;
      return item && item.action ? item.action : '';
    }
    return { keyOf, relKeyOf, endpointText, decisionOf, emit };
  },
  template: `
    <div class="cut-compare" data-testid="adj-columns">
      <div v-if="!columns.length" class="task-status-empty" data-testid="empty-state">暂无可比较的标注版本。</div>
      <div v-for="(col, ci) in columns" :key="ci" class="cut-card"
        :data-testid="'adj-column-' + (col.annotatorId || ci)">
        <div class="cut-card-head">
          <span>{{ col.annotatorName || ('标注人 ' + (col.annotatorId || (ci + 1))) }}</span>
          <span class="tag">{{ (col.propositions || col.relations || []).length }} 个{{ col.relations ? '关系' : '命题' }}<template v-if="col.versionNo"> · v{{ col.versionNo }}</template><template v-if="col.status"> · {{ col.status }}</template></span>
        </div>
        <div class="cut-body">
          <template v-if="col.relations">
            <div v-if="col.declareNoRelation" class="muted" style="font-size:11px;margin-bottom:6px">
              该版本声明：本文书不存在需要标注的关系
            </div>
            <div v-if="!(col.relations || []).length" class="muted" style="font-size:12px">该版本无关系。</div>
            <div v-for="(r, ri) in (col.relations || [])" :key="ri" class="cut-seg"
              data-testid="adj-item" data-kind="relation" :data-target-key="relKeyOf(r, ri)"
              :data-column="col.annotatorId || ci" :data-type-code="r.typeCode"
              :class="{selected: selectedKey === relKeyOf(r, ri)}"
              style="cursor:pointer" @click="emit('select', relKeyOf(r, ri))">
              <div><strong>{{ relKeyOf(r, ri) }}</strong> {{ r.typeCode }}（{{ endpointText(r) }}）</div>
              <div class="muted" style="font-size:10px">
                <template v-if="decisionOf(relKeyOf(r, ri))">已选 {{ decisionOf(relKeyOf(r, ri)) }}</template>
                <template v-else>未选择动作</template>
              </div>
            </div>
          </template>
          <template v-else>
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
          </template>
        </div>
      </div>
    </div>
  `
};
