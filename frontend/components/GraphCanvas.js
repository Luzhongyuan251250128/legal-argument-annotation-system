/**
 * GraphCanvas（P2 T7；以旧 `renderGraph` 为蓝本，布局改为 `DiagramLayoutDTO.layoutJson`）
 *
 * 口径（spec §4.3、KD-Q2 2.2、BR-40/41/43）：
 * - 图元语义固定：矩形 = 命题、● = S、○ = A、+ 圆 = J/M、框内 = I；
 * - 节点 key = `propCode` / `relCode`（缺省 `r{index+1}`）；`x/y` 为画布像素坐标；
 * - 缩放 25%–400%（`0.25`–`4.0`），滚轮/按钮/复位均可；平移与节点拖拽后回写布局；
 * - 只读态（已定版/已裁定/无编辑权）禁拖拽、不可保存（UC-09 非功能需求）；
 * - 点击图元定位原文/高亮命题（BR-41）：由父组件监听 `select-node`。
 *
 * 本组件只渲染与交互，不落库：`layout-change` 交给父组件调用
 * `PUT …/annotation-diagram`（带 `layoutVersion` 乐观锁，失配 409 提示重载）。
 *
 * `data-testid`：`graph-canvas`、`graph-zoom-in`、`graph-zoom-out`、`graph-zoom-reset`、`graph-node-<key>`。
 */
import { computed, ref, reactive, watch, onMounted, onBeforeUnmount } from './vue.js';
import {
  normalizeLayoutJson, buildLayoutJson, clampZoom, clampNodePosition,
  keyKind, MIN_ZOOM, MAX_ZOOM, PROP_NODE_W, PROP_NODE_H, REL_NODE_R
} from '../domain/diagramLayout.js';

export default {
  name: 'GraphCanvas',
  props: {
    propositions: { type: Array, default: () => [] },
    relations: { type: Array, default: () => [] },
    layoutJson: { type: Object, default: null },
    readonly: { type: Boolean, default: false },
    zoom: { type: Number, default: 1 },
    selectedKey: { type: String, default: '' }
  },
  emits: ['select-node', 'layout-change', 'zoom-change'],
  setup(props, { emit }) {
    const wrap = ref(null);
    const zoomLevel = ref(clampZoom(props.zoom));
    const overrides = reactive({});
    const dragging = ref(null);

    const layout = computed(() => {
      const normalized = normalizeLayoutJson(props.layoutJson);
      if (normalized) return normalized;
      return buildLayoutJson({ propositions: props.propositions, relations: props.relations });
    });

    const canvasW = computed(() => layout.value.canvasW);
    const canvasH = computed(() => layout.value.canvasH);

    const relationByKey = computed(() => {
      const map = {};
      props.relations.forEach((r, index) => {
        map[(r && r.relCode) || 'r' + (index + 1)] = r;
      });
      return map;
    });

    const nodeViews = computed(() => layout.value.nodes.map(node => {
      const saved = overrides[node.key];
      const x = saved ? saved.x : node.x;
      const y = saved ? saved.y : node.y;
      const kind = keyKind(node.key) === false ? 'relation' : 'proposition';
      const relation = kind === 'relation' ? (relationByKey.value[node.key] || null) : null;
      return {
        key: node.key,
        kind,
        typeCode: relation ? relation.typeCode : '',
        x,
        y,
        selected: props.selectedKey === node.key
      };
    }));

    const positionMap = computed(() => {
      const map = {};
      nodeViews.value.forEach(n => { map[n.key] = { x: n.x, y: n.y }; });
      return map;
    });

    const edgeViews = computed(() => layout.value.edges.map((edge, index) => {
      const from = positionMap.value[edge.from];
      const to = positionMap.value[edge.to];
      if (!from || !to) return null;
      return { id: edge.from + '->' + edge.to + '#' + index, from, to, type: edge.type };
    }).filter(Boolean));

    const zoomPercent = computed(() => Math.round(zoomLevel.value * 100));
    const svgW = computed(() => Math.round(canvasW.value * zoomLevel.value));
    const svgH = computed(() => Math.round(canvasH.value * zoomLevel.value));

    watch(() => props.zoom, value => { zoomLevel.value = clampZoom(value); });
    watch(() => props.layoutJson, () => {
      Object.keys(overrides).forEach(key => { delete overrides[key]; });
    }, { deep: true });

    function setZoom(next) {
      const clamped = clampZoom(next);
      zoomLevel.value = clamped;
      emit('zoom-change', clamped);
    }
    function zoomBy(delta) { setZoom(zoomLevel.value + delta); }
    function resetZoom() { setZoom(1); }

    function onWheel(event) {
      const delta = event.deltaY < 0 ? 0.1 : -0.1;
      setZoom(zoomLevel.value + delta);
    }

    function emitLayout() {
      const nodes = nodeViews.value.map(n => ({ key: n.key, x: n.x, y: n.y }));
      emit('layout-change', {
        nodes,
        edges: layout.value.edges.map(e => ({ from: e.from, to: e.to, type: e.type })),
        canvasW: canvasW.value,
        canvasH: canvasH.value,
        zoom: zoomLevel.value
      });
    }

    function selectNode(key) {
      emit('select-node', key);
    }

    /** 节点拖拽（只读态禁用；拖拽结束回写布局） */
    function startDrag(node, event) {
      if (props.readonly) return;
      if (event && event.button !== undefined && event.button !== 0) return;
      if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
      const startX = event.clientX;
      const startY = event.clientY;
      const originX = node.x;
      const originY = node.y;
      const scale = zoomLevel.value || 1;
      let moved = false;
      dragging.value = node.key;

      function move(ev) {
        const dx = (ev.clientX - startX) / scale;
        const dy = (ev.clientY - startY) / scale;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) moved = true;
        const next = clampNodePosition({ x: originX + dx, y: originY + dy }, { canvasW: canvasW.value, canvasH: canvasH.value });
        overrides[node.key] = next;
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        dragging.value = null;
        if (moved) emitLayout();
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    }

    /** 空白处拖拽 = 平移（滚动画布容器） */
    function startPan(event) {
      const el = wrap.value;
      if (!el) return;
      if (event && event.target && event.target.closest && event.target.closest('[data-testid^="graph-node-"]')) return;
      const startX = event.clientX;
      const startY = event.clientY;
      const left = el.scrollLeft;
      const top = el.scrollTop;
      function move(ev) {
        el.scrollLeft = left - (ev.clientX - startX);
        el.scrollTop = top - (ev.clientY - startY);
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    }

    onMounted(() => { zoomLevel.value = clampZoom(props.zoom); });
    onBeforeUnmount(() => { dragging.value = null; });

    return {
      wrap, layout, canvasW, canvasH, nodeViews, edgeViews, zoomLevel, zoomPercent, svgW, svgH,
      zoomBy, resetZoom, onWheel, startDrag, startPan, selectNode,
      PROP_NODE_W, PROP_NODE_H, REL_NODE_R, MIN_ZOOM, MAX_ZOOM
    };
  },
  template: `
    <div class="graph-wrap graph-canvas" ref="wrap" data-testid="graph-canvas" @wheel.prevent="onWheel" @pointerdown="startPan">
      <svg class="graph-svg" :width="svgW" :height="svgH" :viewBox="'0 0 ' + canvasW + ' ' + canvasH"
        xmlns="http://www.w3.org/2000/svg">
        <defs>
          <marker id="laas-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 z" fill="#17233b"></path>
          </marker>
        </defs>

        <g class="graph-edges">
          <line v-for="e in edgeViews" :key="e.id"
            :x1="e.from.x" :y1="e.from.y" :x2="e.to.x" :y2="e.to.y"
            stroke="#17233b" stroke-width="1.6" marker-end="url(#laas-arrow)"></line>
        </g>

        <g v-for="n in nodeViews" :key="n.key"
          :data-testid="'graph-node-' + n.key" :data-node-key="n.key" :data-node-kind="n.kind"
          :transform="'translate(' + n.x + ',' + n.y + ')'"
          :class="['graph-node-g', n.selected ? 'chosen' : '', readonly ? 'readonly' : '']"
          style="cursor:pointer"
          @pointerdown="startDrag(n, $event)" @click.stop="selectNode(n.key)">
          <template v-if="n.kind === 'proposition'">
            <rect :x="-PROP_NODE_W / 2" :y="-PROP_NODE_H / 2" :width="PROP_NODE_W" :height="PROP_NODE_H" rx="8"
              :fill="n.selected ? '#e8f0ff' : '#ffffff'" stroke="#2f4b7c" stroke-width="1.5"></rect>
            <text x="0" y="4" text-anchor="middle" font-size="13" fill="#1d4ed8" font-weight="700">{{ n.key }}</text>
          </template>
          <template v-else>
            <template v-if="n.typeCode === 'I'">
              <rect x="-16" y="-11" width="32" height="22" rx="4" fill="#ffffff" stroke="#40516e" stroke-width="1.4"></rect>
              <text x="0" y="4" text-anchor="middle" font-size="12" fill="#40516e" font-weight="700">=</text>
            </template>
            <template v-else>
              <circle :r="REL_NODE_R" :fill="n.typeCode === 'S' ? '#17233b' : '#ffffff'" stroke="#17233b" stroke-width="1.5"></circle>
              <text v-if="n.typeCode === 'J' || n.typeCode === 'M'" x="0" y="4" text-anchor="middle" font-size="11" fill="#40516e" font-weight="700">+</text>
              <text v-if="n.typeCode === 'A'" x="0" y="4" text-anchor="middle" font-size="9" fill="#17233b">A</text>
              <text v-if="n.typeCode === 'S'" x="0" y="4" text-anchor="middle" font-size="9" fill="#ffffff">S</text>
            </template>
          </template>
        </g>
      </svg>

      <div class="graph-nav">
        <button data-testid="graph-zoom-out" @click.stop="zoomBy(-0.15)">−</button>
        <span class="graph-zoom" data-testid="graph-zoom-value">{{ zoomPercent }}%</span>
        <button data-testid="graph-zoom-in" @click.stop="zoomBy(0.15)">＋</button>
        <button data-testid="graph-zoom-reset" @click.stop="resetZoom">⤢</button>
      </div>
    </div>
  `
};
