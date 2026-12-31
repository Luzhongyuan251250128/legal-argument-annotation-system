/**
 * RelationEditor（P2 T10）：关系编辑（含嵌套端点 = 关系可作为端点，UC-08/UC-09）
 *
 * 口径：
 * - 关系类型 `S/A/M/J/I`（`RelationGraph.typeCode`），端点 `EndpointRef{kind:'PROPOSITION'|'RELATION', ref}`；
 * - 端点可选命题（`p*`）或已有关系（`r*`，嵌套子关系，最多两层由服务端校验 `VALIDATION_NESTING_INCONSISTENT`）；
 * - 同一对端点只允许一种关系（服务端 `VALIDATION_DUPLICATE_RELATION_KEY`；此处仅提示）；
 * - 空关系须显式声明（`declareNoRelation` + 理由去空白 ≥10 字，BR-56）——由父视图渲染声明区。
 *
 * `data-testid`：`rel-item-<relCode>`、`rel-remove-<relCode>`、`rel-type`、`rel-connect`、`rel-endpoint-<key>`。
 */
import { computed, ref } from './vue.js';

export const RELATION_TYPE_OPTIONS = [
  { code: 'S', name: '支持' },
  { code: 'A', name: '反对' },
  { code: 'M', name: '匹配' },
  { code: 'J', name: '组合' },
  { code: 'I', name: '同一' }
];

export default {
  name: 'RelationEditor',
  props: {
    propositions: { type: Array, default: () => [] },
    relations: { type: Array, default: () => [] },
    readonly: { type: Boolean, default: false },
    selectedKey: { type: String, default: '' }
  },
  emits: ['create', 'remove', 'select'],
  setup(props, { emit }) {
    const typeCode = ref('S');
    const picked = ref([]);
    const hint = ref('');

    const propKeys = computed(() => props.propositions.map((p, i) => (p && p.propCode) || 'p' + (i + 1)));
    const relKeys = computed(() => props.relations.map((r, i) => (r && r.relCode) || 'r' + (i + 1)));

    function isPicked(kind, ref2) {
      return picked.value.some(e => e.kind === kind && e.ref === ref2);
    }

    function toggle(kind, ref2) {
      if (props.readonly) return;
      hint.value = '';
      const index = picked.value.findIndex(e => e.kind === kind && e.ref === ref2);
      if (index >= 0) picked.value.splice(index, 1);
      else picked.value.push({ kind, ref: ref2 });
    }

    /** 关系表达式（用于列表展示）：`S(p1, p2)`、`J(r1, p3)` */
    function expression(relation) {
      const endpoints = Array.isArray(relation.endpoints) ? relation.endpoints : [];
      return (relation.typeCode || '?') + '(' + endpoints.map(e => (e && e.ref) || '?').join(', ') + ')';
    }

    function connect() {
      if (props.readonly) return;
      if (picked.value.length < 2) { hint.value = '请至少选择两个端点（命题或已有关系）。'; return; }
      const pairKey = list => list.map(e => e.kind + ':' + e.ref).sort().join('|');
      const target = pairKey(picked.value);
      const duplicated = props.relations.some(r => {
        const endpoints = Array.isArray(r.endpoints) ? r.endpoints : [];
        return pairKey(endpoints) === target;
      });
      if (duplicated) { hint.value = '同一对端点已存在关系；同一对端点只允许一种关系。'; return; }
      emit('create', { typeCode: typeCode.value, endpoints: picked.value.map(e => ({ kind: e.kind, ref: e.ref })) });
      picked.value = [];
      hint.value = '';
    }

    function reset() { picked.value = []; hint.value = ''; }

    return { typeCode, picked, hint, propKeys, relKeys, isPicked, toggle, expression, connect, reset, emit, RELATION_TYPE_OPTIONS };
  },
  template: `
    <article class="panel">
      <div class="panel-head">
        <div>
          <h3>关系列表</h3>
          <span class="tag">{{ relations.length }} 条关系</span>
        </div>
        <span class="tag" :class="readonly ? 'green' : 'blue'">{{ readonly ? '只读' : '可编辑' }}</span>
      </div>
      <div class="panel-body">
        <div class="relation-list" data-testid="rel-list">
          <div v-if="!relations.length" class="task-status-empty" data-testid="empty-state">尚未建立关系。</div>
          <div v-for="r in relations" :key="r.relCode" class="relation-item"
            :class="{selected: selectedKey === r.relCode}"
            :data-testid="'rel-item-' + r.relCode" :data-rel-code="r.relCode"
            @click="emit('select', r.relCode)">
            <button style="flex:1;border:0;background:transparent;text-align:left;padding:2px;cursor:pointer;font:inherit"
              @click.stop="emit('select', r.relCode)">
              <span class="relation-id">{{ r.relCode }}</span> {{ expression(r) }}
            </button>
            <button v-if="!readonly" class="relation-remove" :data-testid="'rel-remove-' + r.relCode"
              @click.stop="emit('remove', r.relCode)">×</button>
          </div>
        </div>

        <template v-if="!readonly">
          <div class="muted" style="font-size:11px;margin:10px 0 6px">
            选择两个或多个端点（命题或已有关系可作端点，嵌套最多两层），再选择关系类型建立关系。
          </div>
          <div class="relation-list" style="margin-bottom:8px">
            <button v-for="key in propKeys" :key="'p-' + key" class="btn small"
              :class="{primary: isPicked('PROPOSITION', key)}"
              :data-testid="'rel-endpoint-' + key" @click="toggle('PROPOSITION', key)">{{ key }}</button>
            <button v-for="key in relKeys" :key="'r-' + key" class="btn small"
              :class="{primary: isPicked('RELATION', key)}"
              :data-testid="'rel-endpoint-' + key" @click="toggle('RELATION', key)">{{ key }}（关系）</button>
          </div>
          <div style="display:flex;gap:8px;align-items:center">
            <select class="label-select" v-model="typeCode" data-testid="rel-type">
              <option v-for="t in RELATION_TYPE_OPTIONS" :key="t.code" :value="t.code">{{ t.code }} · {{ t.name }}</option>
            </select>
            <button class="btn small" data-testid="rel-connect" @click="connect">建立关系</button>
            <button class="btn small" @click="reset">清空选择</button>
          </div>
          <div v-if="hint" class="muted" style="color:#b42318;font-size:11px;margin-top:6px">{{ hint }}</div>
        </template>
      </div>
    </article>
  `
};
