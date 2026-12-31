/**
 * 命题标注视图（P2 T8；UC-09 命题标注）
 *
 * 流程：框选原文 → 命题草稿（`PUT …/proposition-versions/current`，带 `baseVersion`）→
 * 定版（`POST …/proposition-versions/finalize` + `Idempotency-Key`，`replayed:true` 按成功展示）。
 *
 * 口径：
 * - 要素类型只读展示 v1.2 已发布类型（`GET /guides/:guidelineVersionId`；过渡用
 *   `GET /tasks/:taskId/labels` 取 `guidelineVersionId`，再退化到 `GET /guides?status=PUBLISHED`）；
 * - **不提供**类型启用/删除按钮（旧 `POST/DELETE /labels` 已清零）；
 * - 不再有“阶段一明细·双人切割比对”（旧 `GET /tasks/:id/review` 调用已清零）；
 * - 布局保存走 `PUT …/annotation-diagram`（`layoutVersion` 乐观锁；失配 409 提示刷新重载）；
 * - `GET/PUT …/proposition-versions/current` 的 DTO 同时含 `versionNo`（业务版本号，仅展示）与
 *   `baseVersion`（乐观锁列 `annotation_versions.version`）；写入的 `baseVersion` 取 DTO 的 `baseVersion`；
 * - 只读态禁编辑/禁拖拽/禁保存；
 * - 422 按 `data.issues` 定位（`itemKey` 对应 `propCode`），409/403/410 由 `ErrorBanner` 统一展示。
 *
 * `data-testid`：`prop-pane`、`prop-list`、`prop-finalize`、`prop-save-draft`、`prop-add`、
 * `prop-layout-save`、`prop-base-version`、`prop-status`。
 */
import { computed, ref, reactive, onMounted } from './vue.js';
import { api } from '../api/index.js';
import { newIdempotencyKey } from '../api/http.js';
import { createAnnotationStore, validatePropositions } from '../stores/annotation.js';
import { utf16Length, sliceByRange, offsetToRange } from '../domain/charIndex.js';
import { layoutHints } from '../domain/diagramLayout.js';
import SourcePane from '../components/SourcePane.js';
import PropositionList from '../components/PropositionList.js';
import GraphCanvas from '../components/GraphCanvas.js';
import ErrorBanner from '../components/ErrorBanner.js';

export default {
  name: 'PropositionAnnotate',
  components: { SourcePane, PropositionList, GraphCanvas, ErrorBanner },
  props: {
    taskId: { type: [String, Number], required: true },
    documentId: { type: [String, Number], required: true },
    documentTitle: { type: String, default: '' },
    sourceText: { type: String, default: '' },
    reasonStart: { type: [Number, null], default: null },
    reasonEnd: { type: [Number, null], default: null },
    docVersion: { type: [Number, null], default: null },
    guidelineVersionId: { type: [Number, String, null], default: null },
    readonly: { type: Boolean, default: false }
  },
  emits: ['notify', 'submitted', 'state-changed'],
  setup(props, { emit }) {
    const store = createAnnotationStore();
    const loading = ref(true);
    const error = ref(null);
    const selection = ref(null);
    const selectedKey = ref('');
    const localIssues = ref([]);
    const elementTypes = ref([]);
    const lastKey = ref('');
    const replayed = ref(false);
    const columnWidths = reactive([1.14, 0.75, 1.15]);

    const editable = computed(() => !props.readonly && store.state.stage === 'PROPOSITION');
    const propositions = computed(() => store.state.propositions);
    /** 业务版本号（`versionNo`，仅展示）；乐观锁 `baseVersion` 单独展示/tag */
    const versionNo = computed(() => {
      const v = store.state.version;
      return v && v.versionNo !== undefined && v.versionNo !== null && Number.isFinite(Number(v.versionNo))
        ? Number(v.versionNo)
        : 0;
    });
    const primaryTypes = computed(() => elementTypes.value.filter(t => t.level === 'primary'));
    const secondaryTypes = computed(() => elementTypes.value.filter(t => t.level === 'secondary'));
    const hints = computed(() => layoutHints({
      propositions: propositions.value,
      relations: [],
      layoutJson: store.state.layoutJson
    }));
    const workbenchStyle = computed(() => ({
      gridTemplateColumns: 'minmax(300px,' + columnWidths[0] + 'fr) 8px minmax(220px,' + columnWidths[1] + 'fr) 8px minmax(320px,' + columnWidths[2] + 'fr)'
    }));
    const selectionHint = computed(() => (props.readonly
      ? '已定版/只读：内容锁定，可拖选原文查看位置，不可新增或修改命题。'
      : (selection.value
        ? '已选片段：字符 [' + selection.value.start + ', ' + selection.value.end + ') · ' + selection.value.text.length + ' 字，点击“添加所选命题”。'
        : '在原文中拖选命题片段后，点击“添加所选命题”。')));

    /** 加载要素类型（只读；不提供写入口） */
    async function loadTypes() {
      elementTypes.value = [];
      try {
        let versionId = props.guidelineVersionId;
        if (!versionId) {
          const labels = await api.taskLabels(props.taskId).catch(() => null);
          versionId = labels && labels.guidelineVersionId ? labels.guidelineVersionId : null;
        }
        if (!versionId) {
          const list = await api.listGuides({ status: 'PUBLISHED' }).catch(() => null);
          const first = list && Array.isArray(list.items) ? list.items[0] : null;
          versionId = first ? first.id : null;
        }
        if (!versionId) return;
        const guide = await api.getGuide(versionId);
        const types = guide && Array.isArray(guide.elementTypes) ? guide.elementTypes : [];
        elementTypes.value = types.filter(t => t && t.annotationEnabled !== false
          && (t.level === 'primary' || t.level === 'secondary'));
      } catch (e) {
        // 类型加载失败不阻断标注（只读展示为空）
        elementTypes.value = [];
      }
    }

    async function load() {
      loading.value = true;
      error.value = null;
      try {
        await store.loadProposition(api, props.taskId, props.documentId);
        if (props.docVersion !== null && props.docVersion !== undefined) store.state.docVersion = props.docVersion;
      } catch (e) {
        error.value = e;
      } finally {
        loading.value = false;
      }
    }

    function onSelectRange(range) {
      if (!range) { selection.value = null; return; }
      const total = utf16Length(props.sourceText);
      const valid = offsetToRange(range.start, range.end, total);
      if (!valid) {
        emit('notify', '所选片段区间非法（需为原文内的非空区间）。');
        selection.value = null;
        return;
      }
      selection.value = { start: valid.start, end: valid.end, text: sliceByRange(props.sourceText, valid) };
    }

    function onSelectProp(key) {
      selectedKey.value = key;
    }

    function addSelected() {
      if (props.readonly) { emit('notify', '已定版/只读，不能新增命题。'); return; }
      if (!selection.value) { emit('notify', '请先在原文中拖选文字。'); return; }
      const range = { start: selection.value.start, end: selection.value.end };
      const text = sliceByRange(props.sourceText, range);
      if (!text) { emit('notify', '所选片段为空，未添加命题。'); return; }
      const prop = store.addProposition({ text, start: range.start, end: range.end });
      localIssues.value = validatePropositions(store.state.propositions, {
        sourceText: props.sourceText,
        reasonStart: props.reasonStart,
        reasonEnd: props.reasonEnd
      });
      selection.value = null;
      selectedKey.value = prop.propCode;
      emit('notify', '已添加命题 ' + prop.propCode + '（字符 [' + range.start + ',' + range.end + ')）。');
    }

    function removeProp(propCode) {
      if (props.readonly) return;
      store.removeProposition(propCode);
      if (selectedKey.value === propCode) selectedKey.value = '';
      localIssues.value = validatePropositions(store.state.propositions, {
        sourceText: props.sourceText,
        reasonStart: props.reasonStart,
        reasonEnd: props.reasonEnd
      });
    }

    function changeType(payload) {
      if (props.readonly) return;
      const patch = {};
      if ('primaryTypeId' in payload) patch.primaryTypeId = payload.primaryTypeId;
      if ('secondaryTypeId' in payload) patch.secondaryTypeId = payload.secondaryTypeId;
      store.updateProposition(payload.propCode, patch);
    }

    function precheck() {
      const issues = validatePropositions(store.state.propositions, {
        sourceText: props.sourceText,
        reasonStart: props.reasonStart,
        reasonEnd: props.reasonEnd
      });
      localIssues.value = issues;
      return issues;
    }

    async function saveDraft() {
      if (props.readonly) return;
      error.value = null;
      if (precheck().length) { emit('notify', '命题校验未通过，请先修正后再保存。'); return; }
      try {
        const saved = await store.saveProposition(api);
        const savedNo = saved && saved.versionNo !== undefined && saved.versionNo !== null ? saved.versionNo : versionNo.value;
        emit('notify', '命题草稿已保存（版本 v' + savedNo + '）。');
        emit('state-changed');
      } catch (e) {
        error.value = e;
      }
    }

    async function finalize() {
      if (props.readonly) return;
      error.value = null;
      if (precheck().length) { emit('notify', '命题校验未通过，请先修正后再定版。'); return; }
      if (!store.state.propositions.length) { emit('notify', '至少需要 1 个命题才能定版。'); return; }
      const key = lastKey.value || newIdempotencyKey('prop');
      lastKey.value = key;
      try {
        const result = await store.finalizeProposition(api, key);
        replayed.value = !!(result && result.replayed === true);
        lastKey.value = '';
        emit('notify', replayed.value ? '命题已定版（幂等重放，按成功处理）。' : '命题已定版，等待命题裁定。');
        emit('submitted', result || null);
        emit('state-changed');
      } catch (e) {
        error.value = e;
        if (e && e.bizCode === 'CONFLICT_IDEMPOTENCY_KEY_REUSED') lastKey.value = '';
      }
    }

    function onLayoutChange(layoutJson) {
      if (props.readonly) return;
      store.syncLayout(layoutJson, layoutJson && layoutJson.zoom);
    }

    async function saveLayout() {
      if (props.readonly) return;
      error.value = null;
      try {
        const res = await store.saveLayout(api);
        emit('notify', '布局已保存（layoutVersion v' + store.state.layoutVersion
          + (res && res.diagramHash ? '，diagramHash ' + String(res.diagramHash).slice(0, 8) + '…' : '') + '）。');
      } catch (e) {
        error.value = e;
      }
    }

    /** 列宽拖拽（保留旧页 `startResize` 的可调三栏体验） */
    function startResize(index, event) {
      const startX = event.clientX;
      const start = columnWidths.slice();
      function move(ev) {
        const dx = (ev.clientX - startX) / 320;
        const next = start.slice();
        next[index] = Math.max(0.5, start[index] + dx);
        next[index + 1] = Math.max(0.4, start[index + 1] - dx);
        columnWidths.splice(0, columnWidths.length, ...next);
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    }

    onMounted(async () => {
      await Promise.all([load(), loadTypes()]);
    });

    return {
      store, loading, error, selection, selectedKey, localIssues, editable, propositions, versionNo,
      primaryTypes, secondaryTypes, hints, workbenchStyle, selectionHint, replayed,
      onSelectRange, onSelectProp, addSelected, removeProp, changeType, saveDraft, finalize,
      onLayoutChange, saveLayout, startResize, load, emit
    };
  },
  template: `
    <div data-testid="prop-pane">
      <div class="readonly-banner" v-if="readonly" data-testid="prop-readonly-banner">
        <span>🔒</span>
        <span><strong>只读：</strong>命题已定版或文书已锁定，不可新增、修改或删除命题。</span>
      </div>

      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
        <span class="tag" data-testid="prop-status">
          {{ store.state.stage === 'PROPOSITION' ? '命题标注' : store.state.stage }}
          · 版本 v{{ versionNo }}
          <template v-if="store.state.version && store.state.version.status"> · {{ store.state.version.status }}</template>
        </span>
        <span class="tag" data-testid="prop-base-version">baseVersion {{ store.state.baseVersion }}</span>
        <span v-if="store.state.lastSavedAt" class="muted" style="font-size:11px">最近保存：{{ store.state.lastSavedAt }}</span>
        <button class="btn small" data-testid="prop-save-draft" :disabled="readonly || store.state.saving" @click="saveDraft">
          {{ store.state.saving ? '保存中…' : '保存草稿' }}
        </button>
        <button class="btn small primary" data-testid="prop-finalize" :disabled="readonly || store.state.submitting" @click="finalize">
          {{ store.state.submitting ? '定版中…' : '命题定版' }}
        </button>
        <button class="btn small" data-testid="prop-layout-save" :disabled="readonly" @click="saveLayout">保存布局</button>
        <button class="btn small" @click="load" :disabled="loading">重新加载</button>
      </div>

      <error-banner :error="error" testid="prop-error-banner" @dismiss="error = null"></error-banner>

      <div v-if="loading" class="task-status-empty">正在加载命题草稿…</div>

      <template v-else>
        <div v-if="localIssues.length" class="readonly-banner" data-testid="prop-local-issues"
          style="border-color:#e3b1b1;background:#fdf2f2">
          <span>⚠️</span>
          <div>
            <strong>本地校验提示（服务端仍会复检）：</strong>
            <ul style="margin:6px 0 0 18px;padding:0;font-size:12px">
              <li v-for="(it, i) in localIssues" :key="i">{{ it.bizCode }} · {{ it.itemKey }} · {{ it.detail }}</li>
            </ul>
          </div>
        </div>

        <div v-if="hints.length" class="readonly-banner" data-testid="prop-layout-hints"
          style="border-color:#e8d9a8;background:#fffaf0">
          <span>ℹ️</span>
          <div>
            <strong>图示一致性提示（仅提示，不阻断；提交时以服务端校验为准）：</strong>
            <ul style="margin:6px 0 0 18px;padding:0;font-size:12px">
              <li v-for="(h, i) in hints" :key="i" :data-check-code="h.code">{{ h.code }} · {{ h.message }}</li>
            </ul>
          </div>
        </div>

        <div class="workbench" :style="workbenchStyle">
          <div style="min-width:0">
            <source-pane
              :title="documentTitle ? '裁判理由原文 · ' + documentTitle : '裁判理由原文'"
              :source-text="sourceText"
              :propositions="propositions"
              :highlighted-keys="selectedKey ? [selectedKey] : []"
              :readonly="readonly"
              :hint="selectionHint"
              @select-range="onSelectRange"
              @select-prop="onSelectProp"></source-pane>
            <div v-if="!readonly" style="padding:11px 15px">
              <button class="btn small primary" data-testid="prop-add" :disabled="!selection" @click="addSelected">＋ 添加所选命题</button>
            </div>
          </div>

          <div class="resize-handle" @pointerdown="startResize(0, $event)"></div>

          <div style="min-width:0">
            <proposition-list
              :propositions="propositions"
              :primary-types="primaryTypes"
              :secondary-types="secondaryTypes"
              :readonly="readonly"
              :selected-key="selectedKey"
              :issues="localIssues"
              @select="onSelectProp"
              @remove="removeProp"
              @change-type="changeType"></proposition-list>
          </div>

          <div class="resize-handle" @pointerdown="startResize(1, $event)"></div>

          <div style="min-width:0">
            <article class="panel">
              <div class="panel-head">
                <h3>论证图示</h3>
                <span class="tag" :class="readonly ? 'green' : 'blue'">{{ readonly ? '只读' : '可拖拽' }}</span>
              </div>
              <div class="panel-body" style="padding:12px">
                <graph-canvas
                  :propositions="propositions"
                  :relations="[]"
                  :layout-json="store.state.layoutJson"
                  :readonly="readonly"
                  :zoom="store.state.layoutJson ? store.state.layoutJson.zoom : 1"
                  :selected-key="selectedKey"
                  @select-node="onSelectProp"
                  @layout-change="onLayoutChange"></graph-canvas>
                <div class="graph-legend">
                  <span class="graph-legend-item"><i class="graph-symbol"></i>矩形 = 命题（key = propCode）</span>
                  <span class="graph-legend-item">缩放 25%–400%；拖拽后点击“保存布局”落库</span>
                </div>
              </div>
            </article>
          </div>
        </div>
      </template>
    </div>
  `
};
