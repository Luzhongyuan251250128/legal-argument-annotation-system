/**
 * 关系标注视图（P2 T10；UC-09/UC-10 关系标注与提交）
 *
 * 流程：`GET …/relation-versions/current` 草稿 → `RelationEditor` 编辑（含嵌套端点）→
 * `PUT …/relation-versions/current` 保存 → `POST …/relation-versions/submit`（`Idempotency-Key` 必填）
 * → 文书态流转为待关系裁定（`PENDING_RELATION_ADJUDICATION`）。
 *
 * 口径：
 * - 空关系须显式声明：`declareNoRelation=true` 且 `noRelationReason.trim().length >= 10`（BR-56）；
 *   不满足时**前端先拦**（不发请求），服务端 422 `VALIDATION_EMPTY_RELATION_NOT_DECLARED` 仍可定位；
 * - 关系结构问题（类型/元数/嵌套/端点/重复/J-M 歧义）以服务端 422 `data.issues` 为准；
 * - `GET …/relation-versions/current` 返回 `{…, versionNo, baseVersion, propositions, relations}`：
 *   `propositions` 为唯一命题集端点候选（`ref=propCode`），`relations` 为 `RelationGraph[]`；
 *   写入 `baseVersion` 取 DTO 的 `baseVersion` 字段，`versionNo` 仅展示；
 * - 布局保存复用 `PUT …/annotation-diagram`（标注阶段 owner 由 `doc_state` 判定）；
 * - 前端不判定裁定结果，不预选版本。
 *
 * `data-testid`：`rel-pane`、`rel-submit`、`rel-save-draft`、`rel-no-relation`、`rel-no-relation-reason`、
 * `rel-status`、`rel-item-<relCode>`（在 `RelationEditor` 内）。
 */
import { computed, ref, reactive, onMounted } from './vue.js';
import { api } from '../api/index.js';
import { newIdempotencyKey } from '../api/http.js';
import { createAnnotationStore, validateRelationRefs, validateEmptyRelationDeclaration } from '../stores/annotation.js';
import { layoutHints } from '../domain/diagramLayout.js';
import { docStateText } from '../stores/task.js';
import RelationEditor from '../components/RelationEditor.js';
import GraphCanvas from '../components/GraphCanvas.js';
import ErrorBanner from '../components/ErrorBanner.js';

export default {
  name: 'RelationAnnotate',
  components: { RelationEditor, GraphCanvas, ErrorBanner },
  props: {
    taskId: { type: [String, Number], required: true },
    documentId: { type: [String, Number], required: true },
    documentTitle: { type: String, default: '' },
    sourceText: { type: String, default: '' },
    docVersion: { type: [Number, null], default: null },
    readonly: { type: Boolean, default: false }
  },
  emits: ['notify', 'submitted', 'state-changed'],
  setup(props, { emit }) {
    const store = createAnnotationStore();
    const loading = ref(true);
    const error = ref(null);
    const selectedKey = ref('');
    const localIssues = ref([]);
    const lastKey = ref('');
    const submitResult = ref(null);
    const columnWidths = reactive([1.05, 0.95, 1.05]);

    const editable = computed(() => !props.readonly && store.state.stage === 'RELATION');
    const propositions = computed(() => store.state.propositions);
    const relations = computed(() => store.state.relations);
    /** 业务版本号（`versionNo`，仅展示）；乐观锁 `baseVersion` 单独展示/tag */
    const versionNo = computed(() => {
      const v = store.state.version;
      return v && v.versionNo !== undefined && v.versionNo !== null && Number.isFinite(Number(v.versionNo))
        ? Number(v.versionNo)
        : 0;
    });
    const hints = computed(() => layoutHints({
      propositions: propositions.value,
      relations: relations.value,
      layoutJson: store.state.layoutJson,
      declareNoRelation: store.state.declareNoRelation,
      noRelationReason: store.state.noRelationReason
    }));
    const workbenchStyle = computed(() => ({
      gridTemplateColumns: 'minmax(300px,' + columnWidths[0] + 'fr) 8px minmax(260px,' + columnWidths[1] + 'fr) 8px minmax(320px,' + columnWidths[2] + 'fr)'
    }));
    const submitStatus = computed(() => {
      const res = submitResult.value;
      if (!res) return '';
      return '关系已提交：versionNo v' + res.versionNo + ' · 关系数 ' + res.relationCount
        + ' · 文书态 ' + docStateText(res.docStatus).label;
    });

    async function load() {
      loading.value = true;
      error.value = null;
      try {
        await store.loadRelation(api, props.taskId, props.documentId);
        if (props.docVersion !== null && props.docVersion !== undefined) store.state.docVersion = props.docVersion;
      } catch (e) {
        error.value = e;
      } finally {
        loading.value = false;
      }
    }

    function precheckRelations() {
      const issues = validateRelationRefs(store.state.relations, store.state.propositions);
      localIssues.value = issues;
      return issues;
    }

    function createRelation(payload) {
      if (props.readonly) return;
      store.addRelation(payload);
      precheckRelations();
    }

    function removeRelation(relCode) {
      if (props.readonly) return;
      store.removeRelation(relCode);
      if (selectedKey.value === relCode) selectedKey.value = '';
      precheckRelations();
    }

    function onDeclarationToggle(event) {
      if (props.readonly) return;
      store.setDeclaration(!!(event && event.target && event.target.checked), store.state.noRelationReason);
    }

    function onReasonInput(event) {
      if (props.readonly) return;
      store.setDeclaration(store.state.declareNoRelation, event && event.target ? event.target.value : '');
    }

    async function saveDraft() {
      if (props.readonly) return;
      error.value = null;
      if (precheckRelations().length) { emit('notify', '关系校验未通过，请先修正后再保存。'); return; }
      try {
        const saved = await store.saveRelation(api);
        const savedNo = saved && saved.versionNo !== undefined && saved.versionNo !== null ? saved.versionNo : versionNo.value;
        emit('notify', '关系草稿已保存（版本 v' + savedNo + '）。');
        emit('state-changed');
      } catch (e) {
        error.value = e;
      }
    }

    async function submit() {
      if (props.readonly) return;
      error.value = null;
      if (precheckRelations().length) { emit('notify', '关系校验未通过，请先修正后再提交。'); return; }
      const declarationError = validateEmptyRelationDeclaration(
        store.state.relations, store.state.declareNoRelation, store.state.noRelationReason);
      if (declarationError) {
        error.value = Object.assign(new Error(declarationError.message), {
          bizCode: declarationError.bizCode,
          data: { issues: [{ bizCode: declarationError.bizCode, field: 'noRelationReason', ...declarationError.detail }] },
          status: 422
        });
        emit('notify', declarationError.message);
        return;
      }
      const key = lastKey.value || newIdempotencyKey('rel');
      lastKey.value = key;
      try {
        const res = await store.submitRelation(api, key);
        submitResult.value = res || null;
        lastKey.value = '';
        emit('notify', '关系已提交，等待关系裁定。');
        emit('submitted', res || null);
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
        await store.saveLayout(api);
        emit('notify', '布局已保存（layoutVersion v' + store.state.layoutVersion + '）。');
      } catch (e) {
        error.value = e;
      }
    }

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

    onMounted(load);

    return {
      store, loading, error, selectedKey, localIssues, editable, propositions, relations, versionNo, hints,
      workbenchStyle, submitStatus, submitResult,
      load, createRelation, removeRelation, onDeclarationToggle, onReasonInput,
      saveDraft, submit, onLayoutChange, saveLayout, startResize, emit
    };
  },
  template: `
    <div data-testid="rel-pane">
      <div class="readonly-banner" v-if="readonly" data-testid="rel-readonly-banner">
        <span>🔒</span>
        <span><strong>只读：</strong>关系已提交或文书已锁定，不可修改关系。</span>
      </div>

      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
        <span class="tag" data-testid="rel-status">关系标注 · 版本 v{{ versionNo }}
          <template v-if="store.state.version && store.state.version.status"> · {{ store.state.version.status }}</template>
        </span>
        <span class="tag">baseVersion {{ store.state.baseVersion }}</span>
        <span class="tag">关系 {{ relations.length }} 条</span>
        <button class="btn small" data-testid="rel-save-draft" :disabled="readonly || store.state.saving" @click="saveDraft">
          {{ store.state.saving ? '保存中…' : '保存草稿' }}
        </button>
        <button class="btn small primary" data-testid="rel-submit" :disabled="readonly || store.state.submitting" @click="submit">
          {{ store.state.submitting ? '提交中…' : '提交关系' }}
        </button>
        <button class="btn small" data-testid="rel-layout-save" :disabled="readonly" @click="saveLayout">保存布局</button>
        <button class="btn small" @click="load" :disabled="loading">重新加载</button>
      </div>

      <error-banner :error="error" testid="rel-error-banner" @dismiss="error = null"></error-banner>

      <div v-if="submitResult" class="readonly-banner" data-testid="rel-submit-result" style="border-color:#b7e0c4;background:#f1fbf4">
        <span>✅</span><span>{{ submitStatus }}</span>
      </div>

      <div v-if="loading" class="task-status-empty">正在加载关系草稿…</div>

      <template v-else>
        <div v-if="localIssues.length" class="readonly-banner" data-testid="rel-local-issues"
          style="border-color:#e3b1b1;background:#fdf2f2">
          <span>⚠️</span>
          <div>
            <strong>本地校验提示（服务端仍会复检）：</strong>
            <ul style="margin:6px 0 0 18px;padding:0;font-size:12px">
              <li v-for="(it, i) in localIssues" :key="i">{{ it.bizCode }} · {{ it.itemKey }} · {{ it.detail }}</li>
            </ul>
          </div>
        </div>

        <div v-if="hints.length" class="readonly-banner" data-testid="rel-hints" style="border-color:#e8d9a8;background:#fffaf0">
          <span>ℹ️</span>
          <div>
            <strong>图示/声明提示（仅提示，不阻断保存；提交以服务端校验为准）：</strong>
            <ul style="margin:6px 0 0 18px;padding:0;font-size:12px">
              <li v-for="(h, i) in hints" :key="i" :data-check-code="h.code">{{ h.code }} · {{ h.message }}</li>
            </ul>
          </div>
        </div>

        <article class="panel" style="margin-bottom:14px">
          <div class="panel-head"><h3>无关系声明（空关系时必填）</h3></div>
          <div class="panel-body">
            <label style="display:flex;gap:8px;align-items:center">
              <input type="checkbox" data-testid="rel-no-relation" :checked="store.state.declareNoRelation"
                :disabled="readonly" @change="onDeclarationToggle">
              <span>本文书不存在需要标注的关系（勾选后须填写不少于 10 字的理由）</span>
            </label>
            <textarea data-testid="rel-no-relation-reason" :value="store.state.noRelationReason"
              :disabled="readonly" rows="2" style="width:100%;margin-top:8px"
              placeholder="请说明无关系的理由（去空白后不少于 10 字）"
              @input="onReasonInput"></textarea>
            <div class="muted" style="font-size:11px;margin-top:4px">
              当前理由去空白长度：{{ (store.state.noRelationReason || '').trim().length }} 字（最少 10 字）
            </div>
          </div>
        </article>

        <div class="workbench" :style="workbenchStyle">
          <div style="min-width:0">
            <article class="panel">
              <div class="panel-head"><h3>唯一命题集（关系端点候选）</h3><span class="tag">{{ propositions.length }} 个命题</span></div>
              <div class="panel-body">
                <div v-if="!propositions.length" class="task-status-empty">暂无可作为端点的命题（需命题裁定形成唯一命题集）。</div>
                <div v-for="p in propositions" :key="p.propCode" class="prop-item" :data-prop-code="p.propCode">
                  <div class="prop-top"><span class="prop-id">{{ p.propCode }}</span></div>
                  <div class="prop-text">{{ p.text }}</div>
                </div>
              </div>
            </article>
          </div>

          <div class="resize-handle" @pointerdown="startResize(0, $event)"></div>

          <div style="min-width:0">
            <relation-editor
              :propositions="propositions"
              :relations="relations"
              :readonly="readonly"
              :selected-key="selectedKey"
              @create="createRelation"
              @remove="removeRelation"
              @select="selectedKey = $event"></relation-editor>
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
                  :relations="relations"
                  :layout-json="store.state.layoutJson"
                  :readonly="readonly"
                  :zoom="store.state.layoutJson ? store.state.layoutJson.zoom : 1"
                  :selected-key="selectedKey"
                  @select-node="selectedKey = $event"
                  @layout-change="onLayoutChange"></graph-canvas>
                <div class="graph-legend">
                  <span class="graph-legend-item">● S · ○ A · + J/M · 框内 = I</span>
                  <span class="graph-legend-item">关系节点可作端点（嵌套最多两层）；缩放 25%–400%</span>
                </div>
              </div>
            </article>
          </div>
        </div>
      </template>
    </div>
  `
};
