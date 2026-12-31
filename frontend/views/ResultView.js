/**
 * 结果只读查阅视图（P3 T16；UC-15；表 6-1 :419、表 6-3 :445、表 6-4b :473、BE-Q4 §4.6）
 *
 * 数据源：`GET /tasks/:taskId/documents/:documentId/result` → `FinalResultDTO`
 * （原文、最终命题集/关系集、空关系声明、存证布局、指南版本文本 `v1.2`、`diagramHash`/`snapshotHash`）。
 *
 * 口径：
 * - **只读**：无任何编辑/提交入口（BR-66），不提供保存/提交/导出按钮；浏览由服务端记 `RESULT_VIEW`；
 * - 复用 `GraphCanvas` 与 `SourcePane`（只读态禁拖拽、禁框选）；
 * - 布局优先用存证布局；缺失时用 `domain/diagramLayout.buildLayoutJson` 生成**确定性布局**并提示
 *   “无存证布局”，**不读** `localStorage` 的旧 `positions`（§6.8.3）；
 * - 前端不判定裁定结果、不比对差异（BR-44/BR-48）；`diagramHash`/`snapshotHash` 仅展示；
 * - 409 `CONFLICT_RESULT_NOT_AVAILABLE`、403 `FORBIDDEN_NOT_MEMBER` 等由 `ErrorBanner` 统一展示。
 *
 * `data-testid`：`result-view`、`result-error-banner`、`result-source`、`result-props`、
 * `result-prop-<propCode>`、`result-rels`、`result-rel-<relCode>`、`result-empty-declaration`、
 * `result-guideline-version`、`result-diagram-hash`、`result-snapshot-hash`、`result-layout-missing`、
 * `result-doc-state`、`result-graph`。
 */
import { computed, ref, onMounted } from './vue.js';
import { api } from '../api/index.js';
import { toResultViewModel, showsEmptyDeclaration, shortHash } from '../domain/resultView.js';
import { buildLayoutJson } from '../domain/diagramLayout.js';
import { docStateText } from '../stores/task.js';
import SourcePane from '../components/SourcePane.js';
import GraphCanvas from '../components/GraphCanvas.js';
import ErrorBanner from '../components/ErrorBanner.js';

export default {
  name: 'ResultView',
  components: { SourcePane, GraphCanvas, ErrorBanner },
  props: {
    taskId: { type: [String, Number], required: true },
    documentId: { type: [String, Number], required: true },
    documentTitle: { type: String, default: '' }
  },
  emits: ['notify'],
  setup(props, { emit }) {
    const loading = ref(true);
    const error = ref(null);
    const model = ref(null);
    const selectedKey = ref('');

    const propositions = computed(() => (model.value ? model.value.propositions : []));
    const relations = computed(() => (model.value ? model.value.relations : []));
    const docState = computed(() => docStateText(model.value ? model.value.docState : ''));
    const showDeclaration = computed(() => showsEmptyDeclaration(model.value));
    /** 存证布局缺失时使用确定性布局（同输入同输出；不读 localStorage） */
    const storedLayout = computed(() => (model.value ? model.value.layoutJson : null));
    const layoutMissing = computed(() => !!model.value && !model.value.hasStoredLayout);
    const layoutJson = computed(() => {
      if (storedLayout.value) return storedLayout.value;
      return buildLayoutJson({ propositions: propositions.value, relations: relations.value });
    });
    const diagramHashShort = computed(() => shortHash(model.value && model.value.diagramHash));
    const snapshotHashShort = computed(() => shortHash(model.value && model.value.snapshotHash));

    async function load() {
      loading.value = true;
      error.value = null;
      try {
        const dto = await api.getFinalResult(props.taskId, props.documentId);
        let sourceText = dto && typeof dto.sourceText === 'string' ? dto.sourceText : '';
        if (!sourceText) {
          // FinalResultDTO 未带原文时，用文书详情（GET /tasks/:taskId/documents/:documentId）的 sourceText 兜底
          try {
            const detail = await api.getTaskDocument(props.taskId, props.documentId);
            const doc = detail && detail.document ? detail.document : detail;
            sourceText = (doc && typeof doc.sourceText === 'string' ? doc.sourceText : '') || '';
          } catch (e) {
            sourceText = '';
          }
        }
        model.value = toResultViewModel(dto || {}, { sourceText });
      } catch (e) {
        model.value = null;
        error.value = e;
      } finally {
        loading.value = false;
      }
    }

    function selectKey(key) {
      if (!key) return;
      selectedKey.value = selectedKey.value === key ? '' : String(key);
    }

    onMounted(load);

    return {
      loading, error, model, selectedKey, propositions, relations, docState, showDeclaration,
      layoutJson, layoutMissing, diagramHashShort, snapshotHashShort,
      load, selectKey, emit
    };
  },
  template: `
    <div data-testid="result-view">
      <error-banner :error="error" testid="result-error-banner" @dismiss="error = null"></error-banner>

      <div v-if="loading" class="task-status-empty">正在加载只读结果…</div>

      <template v-else-if="model">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
          <span class="tag" :class="docState.cls" data-testid="result-doc-state">{{ docState.label }}</span>
          <span class="tag" data-testid="result-guideline-version">指南版本 {{ model.guidelineVersion }}</span>
          <span class="tag">命题 {{ propositions.length }}</span>
          <span class="tag">关系 {{ relations.length }}</span>
          <span class="tag" :class="model.hasStoredLayout ? 'green' : 'amber'">
            {{ model.hasStoredLayout ? '存证布局' : '无存证布局（确定性布局）' }}
          </span>
          <span class="muted" style="font-size:11px" data-testid="result-diagram-hash"
            :data-hash="model.diagramHash || ''">
            diagramHash：{{ diagramHashShort || '—' }}
          </span>
          <span class="muted" style="font-size:11px" data-testid="result-snapshot-hash"
            :data-hash="model.snapshotHash || ''">
            snapshotHash：{{ snapshotHashShort || '—' }}
          </span>
          <span v-if="model.snapshotId !== null" class="muted" style="font-size:11px">snapshotId：{{ model.snapshotId }}</span>
          <button class="btn small" @click="load" :disabled="loading">重新加载</button>
        </div>

        <div class="readonly-banner">
          <span>🔒</span>
          <span><strong>只读查阅：</strong>本页无任何编辑或提交入口（BR-66）；内容来自最终命题集与只读快照，仅供查看，
            浏览由服务端记录 <code>RESULT_VIEW</code> 审计。</span>
        </div>

        <div v-if="layoutMissing" class="readonly-banner" data-testid="result-layout-missing"
          style="border-color:#e8d9a8;background:#fffaf0">
          <span>ℹ️</span>
          <span>无存证布局：当前按确定性布局展示（不读取本机旧坐标），如需存证布局请以服务端裁定提交时的图示为准。</span>
        </div>

        <div class="workbench" style="grid-template-columns: minmax(300px,1.1fr) minmax(240px,0.8fr) minmax(300px,1fr)">
          <div style="min-width:0" data-testid="result-source">
            <source-pane
              :title="documentTitle ? '裁判理由原文 · ' + documentTitle : '裁判理由原文'"
              :source-text="model.sourceText"
              :propositions="propositions"
              :highlighted-keys="selectedKey ? [selectedKey] : []"
              :readonly="true"
              hint="只读：可检索与点选命题查看区间，不可框选新增。"
              @select-prop="selectKey"></source-pane>
          </div>

          <div style="min-width:0">
            <article class="panel" style="margin-bottom:14px">
              <div class="panel-head">
                <h3>最终命题集</h3><span class="tag green">只读</span>
              </div>
              <div class="panel-body">
                <div class="prop-list" data-testid="result-props">
                  <div v-if="!propositions.length" class="task-status-empty">该结果没有命题。</div>
                  <div v-for="p in propositions" :key="p.propCode" class="prop-item"
                    :class="{selected: selectedKey === p.propCode}"
                    :data-testid="'result-prop-' + p.propCode" :data-prop-code="p.propCode"
                    @click="selectKey(p.propCode)">
                    <div class="prop-top"><span class="prop-id">{{ p.propCode }}</span></div>
                    <div class="prop-text">{{ p.text }}</div>
                    <div class="muted" style="font-size:11px">
                      <template v-if="p.primaryTypeName">类型：{{ p.primaryTypeName }}</template>
                      <template v-if="p.secondaryTypeName"> / {{ p.secondaryTypeName }}</template>
                      <template v-if="p.start !== null && p.end !== null"> · 字符 [{{ p.start }}, {{ p.end }})</template>
                    </div>
                  </div>
                </div>
              </div>
            </article>

            <article class="panel">
              <div class="panel-head">
                <h3>最终关系集</h3><span class="tag green">只读</span>
              </div>
              <div class="panel-body">
                <div data-testid="result-rels">
                  <div v-if="!relations.length" class="task-status-empty">无关系（见下方空关系声明）。</div>
                  <div v-for="r in relations" :key="r.relCode" class="relation-item"
                    :class="{selected: selectedKey === r.relCode}"
                    :data-testid="'result-rel-' + r.relCode" :data-rel-code="r.relCode"
                    :data-type-code="r.typeCode" @click="selectKey(r.relCode)">
                    <span class="relation-id">{{ r.relCode }}</span>
                    <span>{{ r.typeCode }}（{{ r.endpointText }}）</span>
                  </div>
                </div>
                <div v-if="showDeclaration" data-testid="result-empty-declaration"
                  style="margin-top:10px;padding:10px;border:1px dashed var(--line);border-radius:8px">
                  <div><strong>空关系声明：</strong>{{ model.declareNoRelation ? '已声明无关系' : '未声明' }}</div>
                  <div v-if="model.noRelationReason" class="muted" style="font-size:12px;margin-top:4px">
                    理由：{{ model.noRelationReason }}
                  </div>
                </div>
              </div>
            </article>
          </div>

          <div style="min-width:0">
            <article class="panel">
              <div class="panel-head">
                <h3>论证图示（只读）</h3>
                <span class="tag green">{{ model.hasStoredLayout ? '存证布局' : '确定性布局' }}</span>
              </div>
              <div class="panel-body" style="padding:12px" data-testid="result-graph">
                <graph-canvas
                  :propositions="propositions"
                  :relations="relations"
                  :layout-json="layoutJson"
                  :readonly="true"
                  :zoom="layoutJson && layoutJson.zoom ? layoutJson.zoom : 1"
                  :selected-key="selectedKey"
                  @select-node="selectKey"></graph-canvas>
                <div class="graph-legend">
                  <span class="graph-legend-item">● S · ○ A · + J/M · 框内 = I</span>
                  <span class="graph-legend-item">只读：不可拖拽节点、不可保存布局；缩放 25%–400%</span>
                </div>
              </div>
            </article>
          </div>
        </div>
      </template>

      <div v-else class="task-status-empty">未获取到结果数据，请确认文书已裁定/已导出后重试。</div>
    </div>
  `
};
