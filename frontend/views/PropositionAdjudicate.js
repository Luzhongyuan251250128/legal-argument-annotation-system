/**
 * 命题裁定视图（P2 T9；UC-11 命题裁定工作台）
 *
 * 接口（表 6-1 :416、表 6-3 :439-442、BE-Q3）：
 * - `GET …/proposition-adjudication/workspace` → `PropositionWorkspaceDTO`；
 * - `PUT …/proposition-adjudication/draft` → `DraftSaveVO`；
 * - `POST …/proposition-adjudication/submit`（`Idempotency-Key`）→ `PropositionAdjudicationResultVO`；
 * - `POST …/proposition-adjudication/reopen-personal-finalization` → `ReopenResultVO`。
 *
 * 口径：
 * - 并排数据只用 workspace `columns`（**不调用** `GET …/review`）；单版本也展示；
 * - **不预选版本、不自动判定**：每条命题由裁定人显式选择 `ADOPT`/`RELABEL`/`MERGE`/`NEW`/`REJECT`；
 * - `blockingItems`（字段名 `kind`）/`warnings`/`granularityHint` 仅提示；`replayed:true` 按成功展示；
 * - 422 按 `data.issues` 定位（`itemKey` = 命题 key）；409 `CONFLICT_VERSION_STALE` 提示刷新重载。
 *
 * `data-testid`：`adj-workspace`、`adj-columns`（`VersionCompare`）、`adj-blocking-list`、`adj-warning-list`、
 * `adj-draft-save`、`adj-submit`、`adj-doc-state`、`adj-readonly-banner`、`adj-error-banner`、
 * `adj-item`（+ `data-target-key`/`data-action`）、`adj-failed-check`（+ `data-check-code`）。
 */
import { computed, ref, onMounted } from './vue.js';
import { api } from '../api/index.js';
import { newIdempotencyKey } from '../api/http.js';
import { createAdjudicationStore, PROPOSITION_ACTIONS } from '../stores/adjudication.js';
import { docStateText } from '../stores/task.js';
import { describeError, BLOCKING_KIND_TEXT } from '../domain/errorText.js';
import VersionCompare from '../components/VersionCompare.js';
import ErrorBanner from '../components/ErrorBanner.js';

const ACTION_TEXT = {
  ADOPT: '采用该版本',
  RELABEL: '改标签',
  MERGE: '合并',
  NEW: '新建命题',
  REJECT: '驳回'
};

export default {
  name: 'PropositionAdjudicate',
  components: { VersionCompare, ErrorBanner },
  props: {
    taskId: { type: [String, Number], required: true },
    documentId: { type: [String, Number], required: true },
    documentTitle: { type: String, default: '' }
  },
  emits: ['notify', 'submitted', 'state-changed'],
  setup(props, { emit }) {
    const store = createAdjudicationStore();
    const loading = ref(true);
    const error = ref(null);
    const selectedKey = ref('');
    const reopenTarget = ref('');
    const reopenReason = ref('');
    const lastKey = ref('');
    const submitting = ref(false);

    const workspace = computed(() => store.state.workspace);
    const editable = computed(() => store.state.editable === true && !store.state.submitting);
    const docState = computed(() => docStateText(workspace.value ? workspace.value.docState : ''));
    const targetKeys = computed(() => store.targetKeys());
    const blockingItems = computed(() => (workspace.value && Array.isArray(workspace.value.blockingItems) ? workspace.value.blockingItems : []));
    const warnings = computed(() => (workspace.value && Array.isArray(workspace.value.warnings) ? workspace.value.warnings : []));
    const granularity = computed(() => (workspace.value ? workspace.value.granularityHint : null));
    const decisions = computed(() => store.state.items);
    const decisionProgress = computed(() => {
      const keys = targetKeys.value;
      const done = keys.filter(k => store.state.items[k] && store.state.items[k].action).length;
      return { done, total: keys.length };
    });
    const localCheck = computed(() => store.validateDecisions());
    const errorInfo = computed(() => (error.value ? describeError(error.value) : null));
    const result = computed(() => store.state.result);

    async function load() {
      loading.value = true;
      error.value = null;
      try {
        await store.load(api, props.taskId, props.documentId);
      } catch (e) {
        error.value = e;
      } finally {
        loading.value = false;
      }
    }

    function columnVersionIdOf(key) {
      // 取并排列中该命题所属版本的 versionId（作为 ADOPT 的 adoptedVersionId）
      const columns = workspace.value && Array.isArray(workspace.value.columns) ? workspace.value.columns : [];
      for (let i = 0; i < columns.length; i += 1) {
        const props2 = Array.isArray(columns[i].propositions) ? columns[i].propositions : [];
        const hit = props2.find((p, index) => ((p && p.propCode) || 'p' + (index + 1)) === key);
        if (hit) {
          // 服务端 columns[] 同时给 `versionId` 与 `annotationVersionId`（同值），缺失时降级为 null
          const column = columns[i];
          if (column.versionId !== undefined && column.versionId !== null) return column.versionId;
          if (column.annotationVersionId !== undefined && column.annotationVersionId !== null) return column.annotationVersionId;
          return null;
        }
      }
      return null;
    }

    /** 显式选择动作（不自动预选；不判定结果） */
    function decide(targetKey, action) {
      if (!editable.value) return;
      const versionId = action === 'ADOPT' ? columnVersionIdOf(targetKey) : null;
      const existing = store.state.items[targetKey] || {};
      store.setDecision(targetKey, {
        action,
        adoptedVersionId: versionId,
        valueJson: existing.valueJson || null,
        reason: existing.reason || null
      });
      selectedKey.value = targetKey;
    }

    function setReason(targetKey, value) {
      const existing = store.state.items[targetKey];
      if (!existing) { emit('notify', '请先为该命题选择动作，再填写理由。'); return; }
      store.setDecision(targetKey, { ...existing, reason: value });
    }

    function clearDecision(targetKey) {
      store.clearDecision(targetKey);
    }

    async function saveDraft() {
      if (!editable.value) return;
      error.value = null;
      try {
        const res = await store.saveDraft(api);
        emit('notify', '裁定草稿已保存（草稿版本 v' + (res && res.version !== undefined ? res.version : store.state.draftVersion) + '）。');
        emit('state-changed');
      } catch (e) {
        error.value = e;
      }
    }

    async function submit() {
      if (!editable.value) return;
      error.value = null;
      if (localCheck.value.blocking.length) {
        emit('notify', '还有 ' + localCheck.value.blocking.length + ' 条命题未选择动作，无法提交。');
        return;
      }
      const key = lastKey.value || newIdempotencyKey('padj');
      lastKey.value = key;
      submitting.value = true;
      try {
        const res = await store.submit(api, key);
        lastKey.value = '';
        const replayed = !!(res && res.replayed === true);
        emit('notify', replayed ? '命题裁定已提交（幂等重放，按成功处理）。' : '命题裁定已提交，文书进入关系标注。');
        emit('submitted', res || null);
        emit('state-changed');
      } catch (e) {
        error.value = e;
        if (e && e.bizCode === 'CONFLICT_IDEMPOTENCY_KEY_REUSED') lastKey.value = '';
      } finally {
        submitting.value = false;
      }
    }

    async function reopen() {
      error.value = null;
      const annotatorId = Number(reopenTarget.value);
      if (!annotatorId) { emit('notify', '请选择要重开个人定版的标注人。'); return; }
      if (reopenReason.value.trim().length < 10) { emit('notify', '重开理由去空白后至少 10 字。'); return; }
      try {
        await store.reopen(api, { annotatorId, reason: reopenReason.value.trim() });
        emit('notify', '已重开该标注人的个人定版（文书进入 PROP_ADJ_SUSPENDED）。');
        reopenReason.value = '';
        await load();
        emit('state-changed');
      } catch (e) {
        error.value = e;
      }
    }

    function blockingText(item) {
      return (BLOCKING_KIND_TEXT[item && item.kind] || item.kind || '阻断项')
        + '：' + ((item && item.targetKey) || '-');
    }

    onMounted(load);

    return {
      store, loading, error, selectedKey, reopenTarget, reopenReason, submitting,
      workspace, editable, docState, targetKeys, blockingItems, warnings, granularity,
      decisions, decisionProgress, localCheck, errorInfo, result, lastKey,
      load, decide, setReason, clearDecision, saveDraft, submit, reopen, blockingText,
      PROPOSITION_ACTIONS, ACTION_TEXT, emit
    };
  },
  template: `
    <div data-testid="adj-workspace">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
        <span class="tag" :class="docState.cls" data-testid="adj-doc-state">{{ docState.label }}</span>
        <span v-if="workspace" class="tag">指南 {{ workspace.guidelineVersion }}</span>
        <span v-if="workspace" class="tag">草稿版本 v{{ store.state.draftVersion }}</span>
        <span class="tag">已选 {{ decisionProgress.done }}/{{ decisionProgress.total }}</span>
        <button class="btn small" data-testid="adj-draft-save" :disabled="!editable || store.state.saving" @click="saveDraft">
          {{ store.state.saving ? '保存中…' : '保存草稿' }}
        </button>
        <button class="btn small primary" data-testid="adj-submit" :disabled="!editable || submitting" @click="submit">
          {{ submitting ? '提交中…' : '提交命题裁定' }}
        </button>
        <button class="btn small" @click="load" :disabled="loading">重新加载</button>
      </div>

      <div v-if="!editable && !loading" class="readonly-banner" data-testid="adj-readonly-banner">
        <span>🔒</span>
        <span><strong>只读：</strong>当前文书不在命题裁定可编辑状态（或你不是本文书裁定人），不可保存或提交。</span>
      </div>

      <error-banner :error="error" testid="adj-error-banner" @dismiss="error = null"></error-banner>

      <div v-if="loading" class="task-status-empty">正在加载命题裁定工作台…</div>

      <template v-else-if="workspace">
        <article class="panel" style="margin-bottom:14px" data-testid="adj-blocking-list">
          <div class="panel-head"><h3>阻断项</h3><span class="tag" :class="blockingItems.length ? 'red' : 'green'">{{ blockingItems.length }} 项</span></div>
          <div class="panel-body">
            <div v-if="!blockingItems.length" class="muted" style="font-size:12px">无阻断项。</div>
            <div v-for="(it, i) in blockingItems" :key="i" class="relation-item" data-testid="adj-item"
              :data-target-key="it.targetKey" :data-kind="it.kind" @click="selectedKey = it.targetKey">
              <span>{{ blockingText(it) }}<template v-if="it.reason"> · {{ it.reason }}</template></span>
              <span class="tag">{{ it.kind }}</span>
            </div>
          </div>
        </article>

        <article class="panel" style="margin-bottom:14px" data-testid="adj-warning-list">
          <div class="panel-head"><h3>提示与警告（仅提示，不阻断）</h3><span class="tag">{{ warnings.length }} 项</span></div>
          <div class="panel-body">
            <div v-if="!warnings.length && !granularity" class="muted" style="font-size:12px">无警告。</div>
            <div v-for="(w, i) in warnings" :key="i" class="muted" style="font-size:12px" :data-warning-code="w.code">
              {{ w.code }} · {{ w.message }}
            </div>
            <div v-if="granularity" class="muted" style="font-size:12px;margin-top:6px" data-testid="adj-granularity-hint">
              粒度差异 {{ granularity.diffPercent }}% / 阈值 {{ granularity.thresholdPercent }}%（不阻断、不预选、不影响排序）
              <template v-if="granularity.exceeded"> · 提示码 {{ granularity.hintCode }}</template>
            </div>
          </div>
        </article>

        <article class="panel" style="margin-bottom:14px">
          <div class="panel-head">
            <h3>并排比较（只读，不自动判定）</h3>
            <span class="tag">{{ workspace.columns.length }} 个标注版本</span>
          </div>
          <div class="panel-body">
            <version-compare
              :columns="workspace.columns"
              :readonly="true"
              :selected-key="selectedKey"
              :decisions="decisions"
              @select="selectedKey = $event"></version-compare>
          </div>
        </article>

        <article class="panel" style="margin-bottom:14px">
          <div class="panel-head"><h3>逐条裁定（由你显式选择，不预选）</h3></div>
          <div class="panel-body">
            <div v-if="!targetKeys.length" class="task-status-empty" data-testid="empty-state">暂无可裁定命题。</div>
            <div v-for="key in targetKeys" :key="key" class="prop-item"
              :class="{selected: selectedKey === key}" :data-target-key="key" data-testid="adj-item">
              <div class="prop-top">
                <span class="prop-id">{{ key }}</span>
                <span class="tag" v-if="decisions[key] && decisions[key].action">{{ decisions[key].action }}</span>
                <button v-if="editable && decisions[key]" class="btn small" @click="clearDecision(key)">清除选择</button>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">
                <button v-for="act in PROPOSITION_ACTIONS" :key="act" class="btn small"
                  :class="{primary: decisions[key] && decisions[key].action === act}"
                  data-testid="adj-item" :data-target-key="key" :data-action="act"
                  :disabled="!editable" @click="decide(key, act)">{{ act }} · {{ ACTION_TEXT[act] }}</button>
              </div>
              <textarea v-if="editable && decisions[key]" rows="2" style="width:100%;margin-top:6px"
                :value="decisions[key].reason || ''"
                placeholder="理由（RELABEL/REJECT 需去空白后不少于 10 字）"
                @input="setReason(key, $event.target.value)"></textarea>
              <div v-for="(it, i) in localCheck.warnings.filter(w => w.itemKey === key)" :key="i"
                class="muted" style="color:#b42318;font-size:11px;margin-top:4px">
                {{ it.bizCode }} · 理由去空白 {{ it.actualLength }} 字（最少 {{ it.minLength }} 字）
              </div>
              <div v-for="(it, i) in localCheck.blocking.filter(w => w.itemKey === key)" :key="'b' + i"
                class="muted" style="color:#b42318;font-size:11px;margin-top:4px">
                {{ it.bizCode }} · 尚未选择动作
              </div>
            </div>
          </div>
        </article>

        <article class="panel" style="margin-bottom:14px">
          <div class="panel-head"><h3>重开个人定版（命题裁定期间）</h3></div>
          <div class="panel-body">
            <div class="muted" style="font-size:12px;margin-bottom:8px">
              重开后该标注人需重新定版，文书进入 PROP_ADJ_SUSPENDED；理由去空白后不少于 10 字。
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              <select class="label-select" data-testid="adj-reopen-annotator" v-model="reopenTarget" :disabled="!editable">
                <option value="">选择标注人</option>
                <option v-for="c in workspace.columns" :key="c.annotatorId" :value="String(c.annotatorId)">
                  {{ c.annotatorName || ('标注人 ' + c.annotatorId) }}
                </option>
              </select>
              <input type="text" data-testid="adj-reopen-reason" v-model="reopenReason" :disabled="!editable"
                placeholder="重开理由（去空白 ≥10 字）" style="min-width:260px">
              <button class="btn small" data-testid="adj-reopen-submit" :disabled="!editable" @click="reopen">重开个人定版</button>
            </div>
          </div>
        </article>

        <article v-if="result" class="panel" data-testid="adj-result">
          <div class="panel-head"><h3>提交结果</h3><span class="tag green">{{ result.replayed ? '幂等重放' : '已提交' }}</span></div>
          <div class="panel-body" style="font-size:12px;line-height:1.9">
            <div>唯一命题集 #{{ result.uniquePropositionSetId }} · revisionNo {{ result.revisionNo }}</div>
            <div>命题 {{ result.propositionCount }} 个 · 映射 {{ result.mappingCount }} 条（待重映射 {{ result.mappingPendingCount }}）</div>
            <div>文书态 {{ result.docStatus }} · 任务态 {{ result.taskStatus }} · docVersion {{ result.docVersion }}</div>
            <div>adjudicatedAt {{ result.adjudicatedAt }} · replayed {{ result.replayed }}</div>
          </div>
        </article>
      </template>
    </div>
  `
};
